// lib/content/ledger.ts
// Append-only approval ledger: <contentRoot>/reviews/<slug>.jsonl, one JSON event per line.
// `sig`/`sigAlg` carry an Ed25519 signature (lib/content/sign.ts); the gate verifies them on `approved`
// events when signatures are required (production or CONTENT_REQUIRE_SIG). A bad or unknown `sigAlg`
// is not a parse error, only an invalid signature. Signed lines also carry `prev` (the chain, see
// LedgerIntegrity): write them only through appendSignedEvent. Never put client details in `note`.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { APPROVAL_MONTHS, LANGS, addMonths, isRealDate, type Lang } from "./schema.ts";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate, "not a real calendar date");

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex characters");

export const ledgerEventSchema = z.object({
  at: z.iso.datetime(),
  event: z.enum(["requested", "approved", "corrections", "rejected", "revoked"]),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "bad slug"),
  lang: z.enum(LANGS),
  hash: sha256,
  packHash: sha256.optional(),
  asOf: day,
  expires: day.optional(),
  by: z.string().min(1),
  ref: z.string().optional(),
  note: z.string().optional(),
  sig: z.string().optional(),
  sigAlg: z.string().optional(),
  /** Chain link of a signed line: sha256 hex of the previous signed line of this file, "" for the first. */
  prev: z.string().regex(/^(?:[0-9a-f]{64})?$/, "must be empty or 64 lowercase hex characters").optional(),
}).strict();

export type LedgerEvent = {
  at: string; event: "requested" | "approved" | "corrections" | "rejected" | "revoked";
  slug: string; lang: Lang; hash: string; packHash?: string; asOf: string; expires?: string;
  by: string; ref?: string; note?: string; sig?: string; sigAlg?: string; prev?: string;
};

/**
 * Integrity of a ledger FILE (Wave D), beside the parse errors:
 *   duplicateSig  the same signature bytes on two lines (a copied signed line: a replay). The whole
 *                 file is untrusted in EVERY mode (a legitimate ledger never repeats a signature).
 *   chain         the first signed line whose `prev` is not the sha256 of the exact previous signed line
 *                 of the file (a signed line was removed, moved, duplicated or edited). The gate
 *                 enforces it only when signatures are required; locally it is reported.
 * The chain runs over the whole FILE in file order, across languages (one file per slug), and only
 * over lines that carry `sig`: unsigned lines (requested, an unsigned revoke, local approvals) are not
 * links. LIMIT: a hash chain cannot see the removal of the LAST signed line(s); `content:check` compares
 * each ledger with its committed version (append-only) where git is available, and the owner's diff
 * review before every push is the control.
 */
export type LedgerIntegrity = { duplicateSig: string | null; chain: string | null };

const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const sigKey = (sig: string): string | null => {
  const b = Buffer.from(sig, "base64");
  return b.length ? b.toString("hex") : null;
};
/** The lines of a ledger text as stored (BOM removed, CR/LF split), with their 1-based line numbers; blank lines skipped. */
function rawLines(text: string): { n: number; line: string }[] {
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line, i) => ({ n: i + 1, line })).filter((x) => x.line.trim());
}
/** The `sig` field of a raw line when it is a JSON object with a string `sig`, else undefined. */
function lineSig(line: string): string | undefined {
  try {
    const j = JSON.parse(line) as { sig?: unknown };
    return j && typeof j === "object" && typeof j.sig === "string" ? j.sig : undefined;
  } catch {
    return undefined;
  }
}

/** The integrity problems that make a ledger file untrusted: a duplicate signature always, a broken chain when signatures are required. */
export function integrityProblems(i: LedgerIntegrity, required: boolean): string[] {
  return [i.duplicateSig, required ? i.chain : null].filter((x): x is string => x !== null);
}

/** sha256 hex of the exact last line of `text` that carries a `sig` ("" when there is none): the next signed line's `prev`. */
export function lastSignedLineHash(text: string): string {
  let last = "";
  for (const { line } of rawLines(text)) if (lineSig(line) !== undefined) last = sha256hex(line);
  return last;
}

export type ApprovalOptions = {
  /**
   * Signature check of the deciding `approved` event (the gate passes verifyEvent with the pinned
   * public key when signatures are required). Not called for any other event.
   */
  verify?: (ev: LedgerEvent) => boolean;
};

export function parseLedger(text: string): { events: LedgerEvent[]; errors: string[] } & LedgerIntegrity {
  const events: LedgerEvent[] = [];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  let duplicateSig: string | null = null;
  let chain: string | null = null;
  let prev = "";
  for (const { n, line } of rawLines(text)) {
    let j: unknown;
    try { j = JSON.parse(line); } catch { errors.push(`line ${n}: not valid JSON`); continue; }
    const r = ledgerEventSchema.safeParse(j);
    if (!r.success) { errors.push(`line ${n}: ${r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`); continue; }
    const ev = r.data as LedgerEvent;
    events.push(ev);
    if (typeof ev.sig !== "string") continue;
    // replay: the same signature bytes twice (decoded, so another base64 spelling of the bytes is the same)
    const k = sigKey(ev.sig);
    if (k !== null) {
      const first = seen.get(k);
      if (first !== undefined) duplicateSig ??= `line ${n}: duplicate signature (the same signature as line ${first}): a copied signed line`;
      else seen.set(k, n);
    }
    // chain: this signed line must name the exact previous signed line of the file
    if (ev.prev !== prev) chain ??= `line ${n}: signed line does not follow the previous signed line (chain broken: a signed line was removed, moved, duplicated or edited)`;
    prev = sha256hex(line);
  }
  return { events, errors, duplicateSig, chain };
}

/**
 * Append a SIGNED event: reads the file, sets `prev` to the sha256 of its last signed line (lastSignedLineHash),
 * lets `sign` sign the event WITH that prev, checks the prev was kept, appends, and returns the stored
 * event. Not locked: two signers appending at the same moment could both use the same prev (the chain
 * then breaks and the gate withdraws the file in required mode: fail closed; see the runbook).
 */
export function appendSignedEvent(root: string, ev: LedgerEvent, sign: (ev: LedgerEvent & { prev: string }) => LedgerEvent): LedgerEvent {
  const file = path.join(root, "reviews", `${ev.slug}.jsonl`);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const prev = lastSignedLineHash(text);
  const { sig: _sig, sigAlg: _alg, ...rest } = ev;
  void _sig; void _alg;
  const signed = sign({ ...rest, prev });
  if (signed.prev !== prev || typeof signed.sig !== "string") throw new Error("appendSignedEvent: the signer must keep `prev` and add `sig`");
  appendEvent(root, signed);
  return ledgerEventSchema.parse(signed) as LedgerEvent;
}

/**
 * Events must already be filtered to one slug and language. Only events for `hash` count, the last one
 * decides, and `approved` needs an earlier `requested` for the same hash that carries a packHash.
 * The NEWEST approval decision of the language wins: an approval of `hash` stops counting once a later
 * `approved` or `revoked` event exists for a DIFFERENT hash, so reverting the file to a superseded
 * text does not republish it (the reverted text needs a new request and approval).
 * An `approved` event must carry `expires`, and when `reviewer` is given its `by` must equal it
 * (the file's reviewedBy). `by` alone is a convention a same-user process can forge: with `opts.verify`
 * (required signatures) the deciding `approved` event must also carry a valid signature, or it is
 * ignored with the reason "approval signature missing or invalid". Every other rule is unchanged, and
 * an unverified approval of another hash still ends an older approval (fail closed).
 * The approval's dates must be within bounds, as the CLI writes them: `asOf` not after today and
 * `expires` at most six months (APPROVAL_MONTHS) after `asOf`. A hand-written line such as asOf
 * 2099-01-01 / expires 9999-12-31 does not count.
 */
export function approvalState(
  events: LedgerEvent[], hash: string, today: string, errors: string[] = [], reviewer?: string, opts: ApprovalOptions = {},
): { approved: boolean; reason: string } {
  if (errors.length > 0) return { approved: false, reason: `untrusted ledger: ${errors[0]}` };
  const want = hash.toLowerCase();
  const mine = events.filter((e) => e.hash.toLowerCase() === want);
  const last = mine[mine.length - 1];
  if (!last) return { approved: false, reason: "no ledger event for this text" };
  if (last.event !== "approved") return { approved: false, reason: `latest event is "${last.event}"` };
  if (opts.verify && !opts.verify(last)) return { approved: false, reason: "approval signature missing or invalid" };
  // the newest approval decision of this language wins: a later approval or revoke of another text ends this one
  const after = events.slice(events.lastIndexOf(last) + 1);
  if (after.some((e) => (e.event === "approved" || e.event === "revoked") && e.hash.toLowerCase() !== want)) {
    return { approved: false, reason: "a newer text was approved after this one (revert needs a new review)" };
  }
  // Only the latest request made after the latest revoked/rejected/corrections counts, and the approval must name its pack.
  let from = 0;
  mine.forEach((e, i) => { if (e.event === "revoked" || e.event === "rejected" || e.event === "corrections") from = i + 1; });
  const pack = last.packHash?.toLowerCase();
  const latestReq = mine.slice(from, -1).filter((e) => e.event === "requested").pop();
  const asked = pack !== undefined && latestReq?.packHash?.toLowerCase() === pack;
  if (!asked) return { approved: false, reason: "approved without a matching review request and pack" };
  if (reviewer !== undefined && last.by !== reviewer) return { approved: false, reason: `approval by ${last.by} is not the reviewing attorney ${reviewer}` };
  if (!last.expires) return { approved: false, reason: "approval has no expiry" };
  if (last.asOf > today || last.expires > addMonths(last.asOf, APPROVAL_MONTHS)) {
    return { approved: false, reason: `approval dates out of bounds (asOf ${last.asOf}, expires ${last.expires}, today ${today}: asOf may not be after today and expires at most ${APPROVAL_MONTHS} months after asOf)` };
  }
  if (last.expires < today) return { approved: false, reason: `approval expired ${last.expires}` };
  return { approved: true, reason: "approved" };
}

export function appendEvent(root: string, ev: LedgerEvent): void {
  const v = ledgerEventSchema.parse(ev);
  const dir = path.join(root, "reviews");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${v.slug}.jsonl`);
  // a last line without a newline would swallow the new event: start a fresh line first
  let prefix = "";
  if (existsSync(file)) {
    const cur = readFileSync(file);
    if (cur.length > 0 && cur[cur.length - 1] !== 0x0a) prefix = "\n";
  }
  appendFileSync(file, prefix + JSON.stringify(v) + "\n", "utf8");
}
