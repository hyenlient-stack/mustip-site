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
import { evaluateAll, malformedLines, selfCheck } from "../../lib/content/gate.ts";
import { shortHash } from "../../lib/content/canon.ts";

const strict = process.argv.includes("--strict");
const { results, loadErrors, ledgerErrors, hold, holdReason } = evaluateAll();
let malformed = 0;
let withdrawn = 0;
let pending = 0;
const masterOf = (slug: string) => results.find((r) => r.entry.slug === slug && r.entry.lang === "ko");

console.log(hold
  ? `HOLD: ON  (${holdReason}): NOTHING is published, and this check never fails the build`
  : "HOLD: off");
for (const line of malformedLines({ loadErrors, ledgerErrors })) console.log(line);
malformed += loadErrors.length + ledgerErrors.length; // one per file

for (const { entry, result } of results) {
  const id = `${entry.file}  [${shortHash(result.hash)}]`;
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
