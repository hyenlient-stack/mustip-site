// lib/content/gate.ts
// THE gate: the only place that decides whether a guide file may go live. The site pages, the
// footer, the sitemap manifest and `pnpm content:check` all ask `evaluate` (directly or through
// publishedGuides) and never re-implement a rule.
//
// The text rules composed here (advertising, markers, dates, numerals, quantities) are TRIPWIRES,
// not the control. Whether a sentence is an advertisement under the Korean Patent Attorney Act
// art. 8-5 is decided by the reviewing attorney's checklist in the review pack; a page that passes
// every rule here is "approved and lint-clean", never "compliant".
//
// APPROVAL: an `approved` ledger event counts only if its `by` equals the file's reviewedBy and it
// carries `expires`. `by` alone is a convention, not a proof: any process running as the same Windows
// user can write it. SIGNATURES (pass 3a): in production (isProductionRuntime) or with
// CONTENT_REQUIRE_SIG, the deciding `approved` event must also carry a valid Ed25519 signature
// (lib/content/sign.ts) by the key in content/approver.pub, AND that file's fingerprint must equal
// APPROVER_KEY_FPR, which is pinned outside the repository (Vercel env), so replacing the key file in
// git does not make forged lines valid. Without a matching pinned key nothing is published. The
// signature is a boundary only if the private key is out of reach of the AI sessions (another OS
// account or device); the attorney's checklist stays the legal control.
//
// FAIL CLOSED: loaders never throw on bad content; their errors are returned (content:check prints
// them as MALFORMED and exits 1) and the affected scope publishes nothing. The site-side helpers
// (publishedGuides and friends) also catch anything unexpected and publish nothing.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { FIRM_AUTHOR, LANGS, checkDates, type Lang } from "./schema.ts";
import {
  contentRoot, findEntry, loadAttorneys, loadGlossary, loadGuides, loadLedgerFile, messagesKoPath,
  type Glossary, type GuideEntry, type LoadError,
} from "./load.ts";
import { adProblems, dateStyleProblems, glossaryProblems, htmlProblems, numeralStyleProblems, placeholderProblems, waivers } from "./rules.ts";
import { asRendered, concatRendered, plainText, renderText, type TextInput } from "./render-text.ts";
import { compareToMaster, extractQuantities, unsourcedQuantities } from "./quantities.ts";
import { contentHash, shortHash } from "./canon.ts";
import { approvalState, integrityProblems, type LedgerEvent } from "./ledger.ts";
import { todayKST } from "./kst.ts";
import { envFileProblems, isProductionRuntime, pinnedKeyFingerprint, revokedHashPrefixes, signaturesRequired } from "./env.ts";
import { fingerprint as keyFingerprintOf, verifyEvent } from "./sign.ts";

export type GateState = "draft" | "in_review" | "published" | "stale" | "due" | "withdrawn";
export type Waiver = ReturnType<typeof waivers>[number];

export type GateContext = {
  /** KST date (todayKST()); every date rule compares against it. */
  today: string;
  /** All loaded guide files (translations find their Korean master here). */
  entries: GuideEntry[];
  glossary: Glossary;
  /** Attorney keys that have a name in messages/ko.json. */
  attorneys: Set<string>;
  /** Ledger events for one guide language. */
  events: (slug: string, lang: Lang) => LedgerEvent[];
  /** Parse errors of a guide's ledger file; any error makes the whole file untrusted. Optional for tests. */
  ledgerErrors?: (slug: string) => string[];
  /**
   * Integrity problems of a guide's ledger file that make it untrusted without being MALFORMED (the
   * build continues and the pages are withdrawn): a duplicate signature (every mode) and a broken
   * signature chain (only when signatures are required). See ledger.ts LedgerIntegrity.
   */
  ledgerIntegrity?: (slug: string) => string[];
  /** Repository problems that block EVERY page (production only): a .env* file pinning the key, a private key under content/. */
  blocked?: string[];
  /** REVOKED_HASHES prefixes (revokedHashPrefixes): a text whose hash starts with one is revoked in every mode. */
  revokedPrefixes?: string[];
  /** Kill switch: an entry named like HOLD in the content folder, or CONTENT_HOLD set (see holdReason). Decided once per load. */
  hold: boolean;
  /**
   * Signatures required (signaturesRequired()). loadContext always sets it; when a hand-built context
   * leaves it out, evaluate asks signaturesRequired() itself (fail closed in production).
   */
  requireSig?: boolean;
  /** content/approver.pub against APPROVER_KEY_FPR (signatureStatus). Left out = "absent". */
  keyFingerprint?: KeyStatus;
  /** The approver public key (PEM), set only when keyFingerprint is "ok". */
  publicKey?: string;
};

export type KeyStatus = "ok" | "mismatch" | "absent";
/** What content:check prints as "signatures: ..."; `detail` never contains a secret (fingerprints are public). */
export type SignatureStatus = { required: boolean; key: KeyStatus; publicKeyPem?: string; detail: string };

/** The public key file in the content root (PEM, Ed25519). Its fingerprint must equal APPROVER_KEY_FPR. */
export const APPROVER_PUB = "approver.pub";

/**
 * Signature policy of this run: whether signatures are required, and whether content/approver.pub
 * matches the pinned APPROVER_KEY_FPR ("ok"), does not match or is not an Ed25519 public key
 * ("mismatch"), or either of the two is missing ("absent"). Never throws.
 */
export function signatureStatus(root: string = contentRoot()): SignatureStatus {
  const required = signaturesRequired();
  const pin = pinnedKeyFingerprint();
  const missing: string[] = [];
  let pem: string | undefined;
  const found = findEntry(root, APPROVER_PUB);
  if (!found) missing.push(`content/${APPROVER_PUB} missing`);
  else if (found.wrongCase) missing.push(`"${found.wrongCase}" must be lowercase: ${APPROVER_PUB}`);
  else {
    try { pem = readFileSync(found.path, "utf8"); } catch { missing.push(`content/${APPROVER_PUB} unreadable`); }
  }
  if (!pin) missing.push(process.env.APPROVER_KEY_FPR ? "APPROVER_KEY_FPR is not 64 hex characters" : "APPROVER_KEY_FPR not set");
  if (missing.length) return { required, key: "absent", detail: missing.join("; ") };
  // exactly one PUBLIC KEY block and nothing else (no text before it, no second key, never a private key)
  const body = pem!.replace(/^\uFEFF/, "").trim();
  if (/PRIVATE KEY/.test(body)) return { required, key: "mismatch", detail: `content/${APPROVER_PUB} contains a PRIVATE KEY block: remove it at once and rotate the key (runbook section 8)` };
  if (!body.startsWith("-----BEGIN PUBLIC KEY-----") || !body.endsWith("-----END PUBLIC KEY-----") || (body.match(/-----BEGIN /g) ?? []).length !== 1) {
    return { required, key: "mismatch", detail: `content/${APPROVER_PUB} must hold exactly one -----BEGIN PUBLIC KEY----- block and nothing else` };
  }
  let fpr: string;
  try { fpr = keyFingerprintOf(pem!); } catch { return { required, key: "mismatch", detail: `content/${APPROVER_PUB} is not an Ed25519 public key` }; }
  if (fpr !== pin) return { required, key: "mismatch", detail: `content/${APPROVER_PUB} ${shortHash(fpr)}… is not the pinned APPROVER_KEY_FPR ${shortHash(pin!)}…` };
  return { required, key: "ok", publicKeyPem: pem, detail: `key ${shortHash(fpr)}…` };
}

/** The GateContext fields for a SignatureStatus. */
export function signatureContext(s: SignatureStatus): Pick<GateContext, "requireSig" | "keyFingerprint" | "publicKey"> {
  return { requireSig: s.required, keyFingerprint: s.key, publicKey: s.key === "ok" ? s.publicKeyPem : undefined };
}

/**
 * approvalState with this run's signature policy, exactly as `evaluate` applies it (and `pnpm content
 * request` asks it, so an unsigned approval is not mistaken for a live one when signatures are
 * required). Required and the key is not "ok": nothing counts (`noKey`). Required and ok: the deciding
 * `approved` event must verify with the pinned public key. Not required: no verification.
 */
export function approvalWithSignatures(
  events: LedgerEvent[], hash: string, today: string, errors: string[], reviewer: string,
  sig: Pick<GateContext, "requireSig" | "keyFingerprint" | "publicKey">,
): { approved: boolean; reason: string; noKey?: boolean } {
  const requireSig = sig.requireSig ?? signaturesRequired();
  const key = sig.keyFingerprint ?? "absent";
  if (requireSig && (key !== "ok" || !sig.publicKey)) {
    return { approved: false, noKey: true, reason: `signatures required but no pinned key (key fingerprint ${key === "ok" ? "absent" : key})` };
  }
  const pub = sig.publicKey;
  const opts = requireSig && pub ? { verify: (ev: LedgerEvent) => verifyEvent(ev, pub) } : {};
  return approvalState(events, hash, today, errors, reviewer, opts);
}

/** waivers: every ad-lint waiver in the body (line numbers count from the first body line), for the report and the pack. */
export type Evaluation = { state: GateState; blockers: string[]; hash: string; waivers: Waiver[] };

/**
 * Why the site is on hold, or null. On hold when CONTENT_HOLD is set to anything except "", "0" or
 * "false" (any case), or when ANY top-level entry of the content folder (file or folder) has a name
 * that contains "hold" after NFKC and lowercasing: HOLD, hold.txt, HOLD.md, .hold, _HOLD, HOLD~,
 * "HOLD (1).txt", ＨＯＬＤ, a folder HOLD/, even NOHOLD or holder. A kill switch must not fail because
 * of how a phone or the GitHub web editor spelled the name, so the match is deliberately loose. Only
 * the content root counts (guides/HOLD is not a hold; the loader reports it as a bad slug). The folder
 * is listed, so this works the same on Linux and Windows. While on hold nothing is published.
 */
export function holdReason(root: string = contentRoot()): string | null {
  const v = (process.env.CONTENT_HOLD ?? "").trim().toLowerCase();
  if (v !== "" && v !== "0" && v !== "false") return `CONTENT_HOLD=${JSON.stringify(process.env.CONTENT_HOLD)}`;
  try {
    const hit = readdirSync(root).find((n) => n.normalize("NFKC").toLowerCase().includes("hold"));
    return hit === undefined ? null : `"${hit}" in the content folder`;
  } catch {
    return null;
  }
}

export function isOnHold(root: string = contentRoot()): boolean {
  return holdReason(root) !== null;
}

// Blocker kinds, used only to derive the state.
type Kind = "hold" | "approval" | "stale" | "due" | "other";

/**
 * Decide one file. Every rule is evaluated (even for drafts) so the report can say what is missing.
 *
 * State precedence (the first that applies wins):
 *   1. `draft`      status is not "published" (the owner has not asked for it to go live)
 *   2. `published`  status is "published" and there are no blockers at all
 *   3. `withdrawn`  any blocker that is not one of the kinds below (a rule failed, hold is on,
 *                   the ledger is untrusted, a key is unknown, ...)
 *   4. `stale`      the remaining blockers include an upstream change: translation.fromHash no longer
 *                   matches the master, the master is not publishable, or a fact's effective dates
 *                   do not cover today
 *   5. `due`        the remaining blockers include reviewDue in the past
 *   6. `in_review`  the only blocker is the missing/invalid approval for this file's current hash
 * An approved file with every rule passing is `published`. Anything other than `published` is not served.
 */
export function evaluate(e: GuideEntry, ctx: GateContext): Evaluation {
  const f = e.frontmatter;
  const hash = contentHash(e, ctx.glossary.digest);
  const out: { kind: Kind; msg: string }[] = [];
  const add = (kind: Kind, msg: string) => {
    if (!out.some((x) => x.msg === msg)) out.push({ kind, msg });
  };

  if (ctx.hold) add("hold", "site is on hold");
  if (f.status !== "published") add("other", `status is "${f.status}"`);

  // dates and people
  for (const p of checkDates(f, ctx.today)) add("other", p);
  if (!f.author) add("other", "no author");
  // the public byline is the firm (owner's decision); an attorney-key author must be a known attorney
  else if (f.author !== FIRM_AUTHOR && !ctx.attorneys.has(f.author)) add("other", `author "${f.author}" is not a known attorney`);
  if (!f.reviewedBy) add("other", "no reviewing attorney");
  else if (!ctx.attorneys.has(f.reviewedBy)) add("other", `reviewer "${f.reviewedBy}" is not a known attorney`);
  if (!f.reviewDue) add("other", "no reviewDue");
  else if (f.reviewDue < ctx.today) add("due", `review due ${f.reviewDue} has passed (today ${ctx.today})`);
  if (f.sources.length < 1) add("other", "no sources");
  if (!f.lastVerified) add("other", "no lastVerified date");
  if (!f.datePublished) add("other", "no datePublished");
  if (!f.dateModified) add("other", "no dateModified");
  for (const x of f.facts) {
    if (x.effectiveFrom && x.effectiveFrom > ctx.today) add("stale", `fact ${x.id} is not in effect until ${x.effectiveFrom} (today ${ctx.today})`);
    if (x.effectiveUntil && x.effectiveUntil < ctx.today) add("stale", `fact ${x.id} expired on ${x.effectiveUntil} (today ${ctx.today})`);
  }

  // Text rules over everything a reader sees, one field at a time so a waiver in the body can never
  // reach into the description. The rules read the RENDERED text (render-text.ts): the body through
  // the site's Markdown pipeline, the other fields as the plain text they are shown as. Waivers are
  // honoured in the body only; a waiver comment anywhere else is itself a blocker and the field is
  // linted with every hit counted. Raw HTML in the body is never rendered, so it is a blocker
  // (except an exact waiver comment, whose reason is linted).
  const fields: [string, string, TextInput, boolean][] = [
    ["title", f.title, plainText(f.title), false],
    ["description", f.description, plainText(f.description), false],
    ["body", e.body, e.body, true],
    ...f.sources.map((s): [string, string, TextInput, boolean] => ["source label", s.label, plainText(s.label), false]),
  ];
  for (const [name, raw, text, waivable] of fields) {
    // bidi controls reorder what the browser shows (stored "13~25" displays "31~52"): blocked, not stripped
    if (asRendered(text).bidi) add("other", `bidi control characters are not allowed (${name})`);
    if (!waivable && /<!--\s*allow-ad:/.test(raw)) add("other", `waiver comments are only allowed in the body (${name})`);
    if (waivable) for (const p of htmlProblems(raw)) add("other", p);
    for (const p of placeholderProblems(text)) add("other", p);
    for (const p of dateStyleProblems(text)) add("other", `date style: ${p}`);
    for (const p of numeralStyleProblems(text, e.lang)) add("other", p);
    for (const h of adProblems(text, e.lang, { includeWaived: !waivable })) add("other", `advertising rule ${h.rule}: ${h.excerpt}`);
  }

  // Pass 1: no images at all (alt text, hosting, licences and what an image claims are not reviewed yet).
  const body = renderText(e.body);
  if (body.links.some((x) => x.kind === "image")) add("other", "images are not allowed in guides yet");
  // Things the site does not render, or renders somewhere the rules do not look: a link title (the
  // site's `a` drops it, so a number or claim could hide there), footnotes, unused definitions.
  if (body.links.some((x) => x.title)) add("other", "link titles are not shown to readers; remove");
  if (body.footnotes > 0) add("other", "footnotes are not supported yet");
  for (const d of body.definitions) {
    if (d.duplicate) add("other", `duplicate link definition: [${d.label}]`);
    else if (!d.used) add("other", `unused link reference definition: [${d.label}]`);
  }
  // Where a reader can be sent: https:// pages and #fragments of the same page only (no //host,
  // http:, mailto:, tel:, www. autolinks, relative paths or other schemes).
  for (const l of body.links) if (l.kind === "link" && !allowedLinkTarget(l.url)) add("other", `link target not allowed (only https:// links and #fragments): ${l.url}`);

  if (e.lang === "ko") {
    if (f.facts.length < 1) add("other", "no facts: a guide needs at least one sourced fact");
    // every quantity a reader sees in the title, description, a source label or the body must be stated by a fact
    const seen = concatRendered(plainText(f.title), plainText(f.description), ...f.sources.map((s) => plainText(s.label)), body);
    const un = unsourcedQuantities(seen, f.facts.map((x) => x.claim));
    if (un.length) add("other", `quantities not backed by any fact: ${un.join(", ")}`);
  } else {
    translationRules(e, ctx, add);
  }

  for (const b of ctx.blocked ?? []) add("other", `repository problem: ${b}`);
  // the durable out-of-repository revocation (Vercel env): wins over whatever the ledger says
  if ((ctx.revokedPrefixes ?? []).some((p) => hash.startsWith(p))) add("other", "revoked by REVOKED_HASHES");

  // approval: this language file's own current hash, through the ledger (a separate attorney decision per language).
  // Integrity problems (a duplicate signature; a broken chain when signatures are required) make the file untrusted.
  const ledgerProblems = [...(ctx.ledgerErrors?.(e.slug) ?? []), ...(ctx.ledgerIntegrity?.(e.slug) ?? [])];
  const a = approvalWithSignatures(ctx.events(e.slug, e.lang), hash, ctx.today, ledgerProblems, f.reviewedBy ?? "(none)", ctx);
  // no pinned key, an untrusted ledger or out-of-bounds approval dates: withdrawn, not merely pending
  if (!a.approved) add(a.noKey || /^(?:untrusted ledger|approval dates out of bounds)/.test(a.reason) ? "other" : "approval", `not approved: ${a.reason}`);

  return { state: stateOf(f.status, out.map((x) => x.kind)), blockers: out.map((x) => x.msg), hash, waivers: waivers(e.body) };
}

/**
 * The blockers that are about the text and its metadata, i.e. everything except the owner's intent
 * (status), the attorney's decision (approval), the kill switch, and "the master is not
 * publishable" (which for a draft master is only its status or approval). content:check prints
 * these for drafts ("would block publishing: ...") and `request` prints them as warnings, so a
 * draft can be fixed before it goes to the attorney.
 */
export function selfCheck(r: Evaluation): string[] {
  return r.blockers.filter((b) =>
    !b.startsWith("status is ") &&
    !b.startsWith("not approved: ") &&
    b !== "site is on hold" &&
    !b.startsWith("the Korean master is not publishable"));
}

/** https://host... (no user@ part) or a #fragment of the same page. */
export function allowedLinkTarget(url: string): boolean {
  return /^https:\/\/[^\s/?#\\@]+(?:[/?#]|$)/.test(url) || /^#\S*$/.test(url);
}

/** a minus b as multisets */
function minus(a: string[], b: string[]): string[] {
  const rest = [...b];
  return a.filter((x) => {
    const i = rest.indexOf(x);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

function translationRules(e: GuideEntry, ctx: GateContext, add: (kind: Kind, msg: string) => void) {
  const f = e.frontmatter;
  const lang = e.lang as Exclude<Lang, "ko">;
  const master = ctx.entries.find((x) => x.slug === e.slug && x.lang === "ko");
  if (!master) {
    add("other", "no Korean master");
    return;
  }
  // The Korean master must itself be publishable for any translation to be. (Hold is reported on
  // this file already, so the master is judged as if the site were not on hold.)
  const m = evaluate(master, { ...ctx, hold: false });
  if (m.state !== "published") add("stale", `the Korean master is not publishable (${m.state})`);
  // A translation page shows the MASTER's author (the firm) and lastVerified (it is not reviewed
  // itself); its own author and reviewedBy must not drift from the master's. Its approval is by its
  // reviewedBy, i.e. the master's reviewer (internal record, never shown publicly).
  const mf = master.frontmatter;
  if (f.author !== mf.author) add("other", `translation author must equal the Korean master's (${f.author ?? "none"} here, ${mf.author ?? "none"} in the master)`);
  if (f.reviewedBy !== mf.reviewedBy) add("other", `translation reviewedBy must equal the Korean master's (${f.reviewedBy ?? "none"} here, ${mf.reviewedBy ?? "none"} in the master)`);
  const t = f.translation;
  if (!t) add("other", "no translation record");
  else {
    if (!t.fromHash) add("other", "no translation.fromHash");
    else if (t.fromHash !== m.hash) {
      add("stale", `stale: translation.fromHash ${shortHash(t.fromHash)} is not the Korean master's current hash ${shortHash(m.hash)}`);
    }
    const failed = Object.entries(t.checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (failed.length) add("other", `translation checks not passed: ${failed.join(", ")}`);
  }
  for (const p of compareToMaster(master.body, e.body).problems) add("other", `numbers differ from the Korean master: ${p}`);
  // Title and description: a plain multiset of (value, unit) against the master's title and
  // description. Deliberately simpler than compareToMaster (no block pairing, no bare-number
  // leniency): a title rarely carries more than one or two quantities.
  const key = (s: string) => extractQuantities(plainText(s)).map((q) => `${q.value} ${q.unit}`).sort();
  const mq = key(`${master.frontmatter.title}\n\n${master.frontmatter.description}`);
  const tq = key(`${f.title}\n\n${f.description}`);
  if (mq.join("|") !== tq.join("|")) {
    add("other", `title/description numbers differ from the Korean master: master [${mq.join(", ")}], translation [${tq.join(", ")}]`);
  }
  // Source labels are shown as link text: the same (value, unit) multiset as the master's labels.
  const lq = (labels: string[]) => key(labels.join("\n\n"));
  const ml = lq(mf.sources.map((s) => s.label));
  const tl = lq(f.sources.map((s) => s.label));
  if (ml.join("|") !== tl.join("|")) add("other", `source label numbers differ from the Korean master: master [${ml.join(", ")}], translation [${tl.join(", ")}]`);
  // Link targets as the site renders them (inline, autolink, reference through its definition,
  // image), compared as a multiset of (kind, url): a translation sends readers exactly where the master does.
  const targets = (md: string) => renderText(md).links.map((l) => `${l.kind === "image" ? "image " : ""}${l.url}`);
  const mt = targets(master.body);
  const tt = targets(e.body);
  const missing = minus(mt, tt);
  const extra = minus(tt, mt);
  if (missing.length || extra.length) add("other", `links differ from the Korean master (missing: ${missing.join(", ") || "-"}; extra: ${extra.join(", ") || "-"})`);
  // Sources: every URL a translation cites must be one the master cites (labels may be translated).
  const ms = new Set(mf.sources.map((s) => s.url));
  for (const s of f.sources) if (!ms.has(s.url)) add("other", `source not in the Korean master's sources: ${s.url}`);
  for (const p of glossaryProblems(master.body, e.body, lang, ctx.glossary.terms)) add("other", p);
  if (!ctx.glossary.reviewed) add("other", "glossary not reviewed (glossary.json: reviewed is false)");
  if (ctx.glossary.error) add("other", `glossary.json is malformed: ${ctx.glossary.error}`);
}

function stateOf(status: string, kinds: Kind[]): GateState {
  if (status !== "published") return "draft";
  if (kinds.length === 0) return "published";
  if (kinds.some((k) => k === "other" || k === "hold")) return "withdrawn";
  if (kinds.includes("stale")) return "stale";
  if (kinds.includes("due")) return "due";
  return "in_review";
}

let loads = 0;
/** How many times the content tree was loaded in this process (for the memoisation test). */
export function loadCount(): number {
  return loads;
}

/** Load everything the gate needs from the content folder. Bad support files become load errors. */
/**
 * Files under the content root that contain a PEM private key block (any kind). A private key must
 * never be in the repository; content:check fails on it (and names the file, never the content).
 */
export function privateKeyFiles(root: string = contentRoot()): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    let names: string[];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      const full = path.join(dir, n);
      const r = rel ? `${rel}/${n}` : n;
      try {
        const st = statSync(full);
        if (st.isDirectory()) walk(full, r);
        else if (st.isFile() && st.size <= 5 * 1024 * 1024 && /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(readFileSync(full, "latin1"))) out.push(r);
      } catch { /* unreadable: other checks report it */ }
    }
  };
  walk(root, "");
  return out;
}

/**
 * Problems of the repository itself that content:check fails on (MALFORMED, exit 1; under HOLD they are
 * printed loudly but the check exits 0, so a kill-switch deploy never fails) and that block every page
 * in production: a `.env*` file at the repo root (the working directory) mentioning APPROVER_KEY_FPR,
 * CONTENT_REQUIRE_SIG, CONTENT_HOLD or REVOKED_HASHES (those come from the Vercel settings only), and a
 * PRIVATE KEY block in any file under the content root.
 */
export function securityProblems(root: string = contentRoot()): LoadError[] {
  return [
    ...envFileProblems(process.cwd()).map((p) => ({ file: p.file, message: `mentions ${p.key}: set it only in the Vercel project settings (every environment), never in a file in the repository, not even in a comment; remove every mention (no value is shown)` })),
    ...privateKeyFiles(root).map((f) => ({ file: f, message: "contains a PRIVATE KEY block: a private key must never be in the repository; remove the file and rotate the key (runbook section 8)" })),
  ];
}

/** Load everything the gate needs from the content folder. Bad support files become load errors. */
export function loadContext(today: string = todayKST()): {
  ctx: GateContext; loadErrors: LoadError[]; ledgerErrors: { slug: string; errors: string[] }[]; holdReason: string | null;
  signatures: SignatureStatus; securityErrors: LoadError[]; ledgerNotes: LedgerNote[]; revoked: { prefixes: number; invalid: number };
} {
  loads++;
  const { entries, errors } = loadGuides();
  const loadErrors = [...errors];
  const glossary = loadGlossary();
  if (glossary.error) loadErrors.push({ file: "glossary.json", message: glossary.error });
  const attorneys = loadAttorneys();
  if (attorneys.error) loadErrors.push({ file: "messages/ko.json", message: attorneys.error });
  const securityErrors = securityProblems();
  loadErrors.push(...securityErrors);
  const signatures = signatureStatus();
  const revoked = revokedHashPrefixes();
  const ledgers = new Map<string, { slug: string; byLang: Map<Lang, LedgerEvent[]>; errors: string[]; integrity: string[]; chain: string | null }>();
  const ledger = (slug: string) => {
    let l = ledgers.get(slug);
    if (!l) {
      // one read and parse per guide, partitioned by language
      const r = loadLedgerFile(slug);
      const byLang = new Map<Lang, LedgerEvent[]>(LANGS.map((lang) => [lang, r.events.filter((e) => e.lang === lang)]));
      l = { slug, byLang, errors: r.errors, integrity: integrityProblems(r, signatures.required), chain: r.chain };
      ledgers.set(slug, l);
    }
    return l;
  };
  for (const e of entries) ledger(e.slug);
  const reason = holdReason();
  const ctx: GateContext = {
    today,
    entries,
    glossary,
    attorneys: attorneys.keys,
    events: (slug, lang) => ledger(slug).byLang.get(lang) ?? [],
    ledgerErrors: (slug) => ledger(slug).errors,
    ledgerIntegrity: (slug) => ledger(slug).integrity,
    hold: reason !== null,
    blocked: isProductionRuntime() ? securityErrors.map((x) => `${x.file} ${x.message}`) : [],
    revokedPrefixes: revoked.prefixes,
    ...signatureContext(signatures),
  };
  const ledgerNotes: LedgerNote[] = [];
  for (const l of ledgers.values()) {
    for (const p of l.integrity) ledgerNotes.push({ slug: l.slug, problem: p, enforced: true });
    if (l.chain && !signatures.required) ledgerNotes.push({ slug: l.slug, problem: l.chain, enforced: false });
  }
  return {
    ctx,
    holdReason: reason,
    signatures,
    securityErrors,
    ledgerNotes,
    revoked: { prefixes: revoked.prefixes.length, invalid: revoked.invalid },
    loadErrors,
    ledgerErrors: [...ledgers.values()].filter((l) => l.errors.length).map((l) => ({ slug: l.slug, errors: l.errors })),
  };
}

/** A ledger integrity problem for content:check: enforced (the file is untrusted, its pages withdrawn) or only reported (chain, local mode). */
export type LedgerNote = { slug: string; problem: string; enforced: boolean };

/**
 * Cheap identity of everything the result depends on: today, the env switches (hold, content dir,
 * signature policy and pinned key), the content root, (path, mtime, size) of every file under it
 * (guides, reviews, glossary, HOLD, approver.pub) and of messages/ko.json, plus the sha256 of
 * approver.pub (a replaced key has the same size, so its content is read: one small file).
 */
function fingerprint(today: string): string {
  const root = contentRoot();
  const parts: string[] = [
    today, process.env.CONTENT_HOLD ?? "", process.env.CONTENT_DIR ?? "", root,
    `sig:${signaturesRequired()}`, `fpr:${process.env.APPROVER_KEY_FPR ?? ""}`, `revoked:${process.env.REVOKED_HASHES ?? ""}`,
  ];
  try {
    const found = findEntry(root, APPROVER_PUB);
    parts.push(found ? `pub:${found.path}:${createHash("sha256").update(readFileSync(found.path)).digest("hex")}` : "pub:none");
  } catch { parts.push("pub:unreadable"); }
  const walk = (dir: string) => {
    let names: string[];
    try { names = readdirSync(dir).sort(); } catch { parts.push(`${dir}:unreadable`); return; }
    for (const n of names) {
      const full = path.join(dir, n);
      try {
        const st = statSync(full);
        if (st.isDirectory()) { parts.push(`${full}/`); walk(full); }
        else parts.push(`${full}:${st.mtimeMs}:${st.size}`);
      } catch { parts.push(`${full}:unstatable`); }
    }
  };
  walk(root);
  const m = messagesKoPath();
  try {
    const st = m ? statSync(m) : null;
    parts.push(st ? `${m}:${st.mtimeMs}:${st.size}` : "messages:none");
  } catch { parts.push("messages:unstatable"); }
  // the .env* files at the repo root (securityProblems reads them)
  try {
    for (const n of readdirSync(process.cwd()).filter((x) => /^\.env/i.test(x)).sort()) {
      try { const st = statSync(n); parts.push(`env:${n}:${st.mtimeMs}:${st.size}`); } catch { parts.push(`env:${n}:unstatable`); }
    }
  } catch { parts.push("env:unlistable"); }
  parts.push(`prod:${isProductionRuntime()}`);
  return parts.join("\n");
}

export type GateRun = {
  results: { entry: GuideEntry; result: Evaluation }[];
  loadErrors: LoadError[];
  ledgerErrors: { slug: string; errors: string[] }[];
  hold: boolean;
  /** What put the site on hold (holdReason), or null. */
  holdReason: string | null;
  /** Signature policy and key check of this run (content:check prints it). */
  signatures: SignatureStatus;
  /** securityProblems(): also in loadErrors; content:check fails on them even under HOLD. */
  securityErrors: LoadError[];
  /** Ledger integrity problems (duplicate signature, chain), for content:check. */
  ledgerNotes: LedgerNote[];
  /** How many REVOKED_HASHES prefixes are in force, and how many entries were invalid. */
  revoked: { prefixes: number; invalid: number };
};
let memo: { key: string; run: GateRun } | undefined;

/**
 * The MALFORMED lines of a run, exactly as content:check prints them: guide files that do not load,
 * a bad glossary or messages file, and ledger files with parse errors. Without HOLD any of these
 * fails the build (and the previous deployment stays live). `revoke` prints them as a warning too.
 */
export function malformedLines(run: Pick<GateRun, "loadErrors" | "ledgerErrors">): string[] {
  return [
    ...run.loadErrors.map((e) => `MALFORMED  ${e.file}  ${e.message}`),
    ...run.ledgerErrors.flatMap((l) => l.errors.map((m) => `MALFORMED  reviews/${l.slug}.jsonl  ${m}`)),
  ];
}

/**
 * Every loaded file with its evaluation, sorted by file name, plus the files that failed to load.
 * Memoised per process until the fingerprint changes (a dev edit takes effect on the next call).
 * Callers must treat the result as read-only.
 */
export function evaluateAll(today: string = todayKST()): GateRun {
  const key = fingerprint(today);
  if (memo && memo.key === key) return memo.run;
  const { ctx, loadErrors, ledgerErrors, holdReason: why, signatures, securityErrors, ledgerNotes, revoked } = loadContext(today);
  const results = [...ctx.entries]
    .sort((a, b) => a.file.localeCompare(b.file))
    .map((entry) => ({ entry, result: evaluate(entry, ctx) }));
  const run = { results, loadErrors, ledgerErrors, hold: ctx.hold, holdReason: why, signatures, securityErrors, ledgerNotes, revoked };
  memo = { key, run };
  return run;
}

/**
 * What the site serves: files whose state is `published`, newest dateModified first. Nothing while on
 * hold. Never throws: anything unexpected publishes nothing (the pages and the footer must render).
 */
export function publishedGuides(lang?: Lang, today: string = todayKST()): GuideEntry[] {
  try {
    // hold is decided once, in loadContext (ctx.hold); the fingerprint covers CONTENT_HOLD and the HOLD file
    const run = evaluateAll(today);
    if (run.hold) return [];
    return run.results
      .filter(({ entry, result }) => result.state === "published" && (lang ? entry.lang === lang : true))
      .map(({ entry }) => entry)
      .sort((a, b) => (b.frontmatter.dateModified ?? "").localeCompare(a.frontmatter.dateModified ?? ""));
  } catch (e) {
    console.error("content gate failed; publishing nothing:", e);
    return [];
  }
}

export function getPublishedGuide(slug: string, lang: Lang): GuideEntry | undefined {
  return publishedGuides(lang).find((e) => e.slug === slug);
}

export function publishedLangs(slug: string): Lang[] {
  const all = publishedGuides().filter((e) => e.slug === slug).map((e) => e.lang);
  return LANGS.filter((l) => all.includes(l));
}

/** For next-sitemap (through scripts/content/manifest.ts): the same list the site serves. */
export function manifest(): { slug: string; lang: Lang; dateModified: string }[] {
  // dateModified is guaranteed by the gate for every published file
  return publishedGuides().map((e) => ({ slug: e.slug, lang: e.lang, dateModified: e.frontmatter.dateModified! }));
}
