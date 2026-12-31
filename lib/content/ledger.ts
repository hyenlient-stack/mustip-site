// lib/content/ledger.ts
// Append-only approval ledger: <contentRoot>/reviews/<slug>.jsonl, one JSON event per line.
// First version is tamper-evidence only (`sig` is optional and unused). Never put client details in `note`.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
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
}).strict();

export type LedgerEvent = {
  at: string; event: "requested" | "approved" | "corrections" | "rejected" | "revoked";
  slug: string; lang: Lang; hash: string; packHash?: string; asOf: string; expires?: string;
  by: string; ref?: string; note?: string; sig?: string;
};

export function parseLedger(text: string): { events: LedgerEvent[]; errors: string[] } {
  const events: LedgerEvent[] = [];
  const errors: string[] = [];
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    let j: unknown;
    try { j = JSON.parse(line); } catch { errors.push(`line ${i + 1}: not valid JSON`); return; }
    const r = ledgerEventSchema.safeParse(j);
    if (!r.success) { errors.push(`line ${i + 1}: ${r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`); return; }
    events.push(r.data as LedgerEvent);
  });
  return { events, errors };
}

/**
 * Events must already be filtered to one slug and language. Only events for `hash` count, the last one
 * decides, and `approved` needs an earlier `requested` for the same hash that carries a packHash.
 * The NEWEST approval decision of the language wins: an approval of `hash` stops counting once a later
 * `approved` or `revoked` event exists for a DIFFERENT hash, so reverting the file to a superseded
 * text does not republish it (the reverted text needs a new request and approval).
 * An `approved` event must carry `expires`, and when `reviewer` is given its `by` must equal it
 * (the file's reviewedBy). `by` is a convention a same-user process can forge; signatures come later.
 * The approval's dates must be within bounds, as the CLI writes them: `asOf` not after today and
 * `expires` at most six months (APPROVAL_MONTHS) after `asOf`. A hand-written line such as asOf
 * 2099-01-01 / expires 9999-12-31 does not count.
 */
export function approvalState(
  events: LedgerEvent[], hash: string, today: string, errors: string[] = [], reviewer?: string,
): { approved: boolean; reason: string } {
  if (errors.length > 0) return { approved: false, reason: `untrusted ledger: ${errors[0]}` };
  const want = hash.toLowerCase();
  const mine = events.filter((e) => e.hash.toLowerCase() === want);
  const last = mine[mine.length - 1];
  if (!last) return { approved: false, reason: "no ledger event for this text" };
  if (last.event !== "approved") return { approved: false, reason: `latest event is "${last.event}"` };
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
