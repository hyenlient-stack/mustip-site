// pnpm content:check [--strict]
// A thin reporter of the gate (lib/content/gate.ts): it decides nothing itself.
// Per file: PUBLISHED, DRAFT (with "would block publishing: ..." lines: every rule blocker except
// status and approval, as a self-check), PENDING APPROVAL (status published, only the approval is
// missing) or WITHDRAWN, with one blocker per indented line (a translation whose master fails also shows the
// master's blockers), plus every
// advertising-lint waiver so the attorney sees each waived claim (the lint is a tripwire; the
// attorney's checklist is the control, Patent Attorney Act art. 8-5).
// Exit 1 only for a malformed guide, glossary or ledger file, or with --strict when a
// `status: published` file has blockers. Default (prebuild): withdrawn pages are listed loudly and
// the build continues; the site simply does not serve them.
// KILL SWITCH FIRST: while HOLD is on the exit code is always 0. Hold already serves nothing, and a
// failed build would leave the OLD deployment (with its pages) live, which is the opposite of what
// the person pulling the switch wants. Malformed files are still printed.
// SECURITY (Wave D/E): a `.env*` file at the repo root that mentions APPROVER_KEY_FPR, CONTENT_REQUIRE_SIG,
// CONTENT_HOLD or REVOKED_HASHES anywhere, or a PRIVATE KEY block anywhere under content/, is MALFORMED
// and fails this check; under HOLD it is printed loudly and the check still exits 0 (a kill-switch
// deploy must never fail) (gate.ts securityProblems). REVOKED_HASHES (process env only) is reported as a
// count. Ledger integrity problems (a duplicate signature; a broken signature chain when signatures are
// required) withdraw the pages of that file and are printed as LEDGER lines (the build continues).
// For the REAL content root only (CONTENT_DIR not set), where git is available, each ledger must also be an
// append-only extension of its committed version: a hash chain cannot see its last signed line removed.
// A commit launders this check and Vercel skips it: the owner's diff review is the control.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { evaluateAll, malformedLines, selfCheck } from "../../lib/content/gate.ts";
import { contentRoot } from "../../lib/content/load.ts";
import { approvalCode } from "../../lib/content/canon.ts";

/**
 * Ledgers that are not an append-only extension of their version at git HEAD (lines removed or
 * changed). Runs only for the real content root (CONTENT_DIR not set). Skipped on Vercel (the checkout
 * IS HEAD) and for a ledger that is not committed yet; without git, or when git refuses the folder, it
 * prints one line "append-only check skipped: <reason>". A BOM, CR characters and trailing newlines are
 * ignored.
 */
function appendOnlyProblems(root: string): { file: string; message: string }[] {
  if (process.env.VERCEL || (process.env.CONTENT_DIR ?? "").trim()) return [];
  const dir = path.join(root, "reviews");
  if (!existsSync(dir)) return [];
  const inRepo = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: dir, encoding: "utf8" });
  if (inRepo.error || inRepo.status !== 0 || inRepo.stdout.trim() !== "true") {
    const why = inRepo.error ? `git is not available (${(inRepo.error as NodeJS.ErrnoException).code ?? "error"})` : (inRepo.stderr || inRepo.stdout || "git refused the folder").trim().split(/\r?\n/)[0].slice(0, 200);
    console.log(`append-only check skipped: ${why}`);
    return [];
  }
  const norm = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r/g, "").replace(/\n+$/, "");
  const out: { file: string; message: string }[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) {
    const r = spawnSync("git", ["show", `HEAD:./${f}`], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) continue; // not committed yet
    const committed = norm(r.stdout);
    let now = "";
    try { now = norm(readFileSync(path.join(dir, f), "utf8")); } catch { /* unreadable: the loader reports it */ }
    if (!(now === committed || committed === "" || now.startsWith(committed + "\n"))) {
      out.push({ file: `reviews/${f}`, message: "is not an append-only extension of its committed version (git HEAD): committed lines were removed or changed. A ledger may only grow; restore the lines (git diff shows them)" });
    }
  }
  return out;
}

const strict = process.argv.includes("--strict");
const { results, loadErrors, ledgerErrors, hold, holdReason, signatures, securityErrors, ledgerNotes, revoked } = evaluateAll();
const appendOnly = appendOnlyProblems(contentRoot());
let malformed = 0;
let withdrawn = 0;
let pending = 0;
const masterOf = (slug: string) => results.find((r) => r.entry.slug === slug && r.entry.lang === "ko");

console.log(hold
  ? `HOLD: ON  (${holdReason}): NOTHING is published, and this check never fails the build`
  : "HOLD: off");
// Signatures: required in production (and with CONTENT_REQUIRE_SIG); then approver.pub must match the
// pinned APPROVER_KEY_FPR or no approval counts. The detail names files and env vars, never a secret.
console.log(signatures.required
  ? `signatures: required, key fingerprint ${signatures.key}  (${signatures.detail})`
  : "signatures: optional");
if (revoked.prefixes || revoked.invalid) console.log(`REVOKED_HASHES: ${revoked.prefixes} text prefix(es) revoked; ${revoked.invalid} invalid entr${revoked.invalid === 1 ? "y" : "ies"} ignored (each must be 12-64 hex characters)`);
if (signatures.required && signatures.key !== "ok") console.log("!! signatures are required but no pinned key matches: NOTHING can be published (set APPROVER_KEY_FPR to the fingerprint of content/approver.pub)");
for (const line of malformedLines({ loadErrors, ledgerErrors })) console.log(line);
for (const a of appendOnly) console.log(`MALFORMED  ${a.file}  ${a.message}`);
malformed += loadErrors.length + ledgerErrors.length + appendOnly.length; // one per file
for (const n of ledgerNotes) {
  console.log(`LEDGER  reviews/${n.slug}.jsonl  ${n.problem}  ${n.enforced ? "(untrusted: every page of this file is withdrawn)" : "(not enforced: signatures are optional here; production withdraws this file)"}`);
}
if (securityErrors.length) console.log(`!! ${securityErrors.length} repository problem(s) above (a .env* file pinning signature settings, or a private key under content/): ${hold ? "fix them now; HOLD is on, so this check still exits 0 (a kill-switch deploy must not fail)" : "this check FAILS until they are removed"}.`);

for (const { entry, result } of results) {
  // the 12-character prefix of the content hash: what REVOKED_HASHES takes (and the confirmation code)
  const id = `${entry.file}  [${approvalCode(result.hash)}]`;
  if (result.state === "published") console.log(`PUBLISHED  ${id}`);
  else if (result.state === "draft") {
    console.log(`DRAFT      ${id}`);
    // self-check: what would still block this draft, apart from status and approval (exit code unchanged)
    for (const b of selfCheck(result)) console.log(`    would block publishing: ${b}`);
  }
  else {
    if (result.state === "in_review") {
      pending++;
      console.log(`PENDING APPROVAL  ${id}`);
    } else {
      withdrawn++;
      console.log(`WITHDRAWN  ${id}  (${result.state})`);
    }
    for (const b of result.blockers) {
      console.log(`    - ${b}`);
      const m = b.startsWith("the Korean master is not publishable") ? masterOf(entry.slug) : undefined;
      if (m) console.log(`      master: ${m.result.blockers.join("; ")}`);
    }
  }
  for (const w of result.waivers) {
    const hits = w.suppressed.map((h) => `${h.rule} "${h.excerpt}"`).join("; ") || "no hit";
    console.log(`    waiver (body line ${w.line}): ${w.reason}  [waives: ${hits}]`);
  }
}

const published = results.filter((r) => r.result.state === "published").length;
const drafts = results.filter((r) => r.result.state === "draft").length;
console.log(`\n${results.length} guide file(s): ${published} published, ${drafts} draft, ${pending} pending approval, ${withdrawn} withdrawn; ${malformed} malformed.`);
if (withdrawn + pending) console.log(`!! ${withdrawn + pending} file(s) marked published are NOT served (see WITHDRAWN / PENDING APPROVAL above).`);
if (hold) {
  if (malformed) console.log(`!! ${malformed} MALFORMED file(s) above: fix them before lifting the hold (without HOLD this check fails the build).`);
  console.log("HOLD: ON  nothing is published; exit 0 so the deployment that serves nothing can go live.");
  process.exit(0);
}
process.exit(malformed || (strict && withdrawn + pending) ? 1 : 0);
