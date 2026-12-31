// pnpm content:pack <slug> [--lang xx] [--no-pdf]   (default ko; `<slug> <lang>` also works here)
// Builds the review pack an attorney reads (buildPack in pack-lib.ts, the same function `request`
// uses) and writes review-packs/<slug>-<lang>-<date>.{html,pdf}.
// This NEVER touches the approval ledger: no `requested` event, so a page that is live stays live.
// Use it for a fresh PDF of approved text. `pnpm content request` records the request (and refuses
// for approved text unless --again).
import { buildPack, writePackFiles } from "./pack-lib.ts";
import { evaluateAll, selfCheck } from "../../lib/content/gate.ts";
import { approvalCode } from "../../lib/content/canon.ts";
import { LANGS, type Lang } from "../../lib/content/schema.ts";
import { todayKST } from "../../lib/content/kst.ts";
import { parseCliArgs } from "./cli-lib.ts";

const noPdf = process.argv.includes("--no-pdf");
const argv = process.argv.slice(2).filter((a) => a !== "--no-pdf");
// --lang xx like `pnpm content`; a second word is also read as the language here (pack takes no
// reason, so it cannot be ambiguous)
const parsed = parseCliArgs("request", argv);
const positional = !parsed.ok && argv.length === 2 && LANGS.includes(argv[1] as Lang) ? { slug: argv[0], lang: argv[1] as Lang } : null;
if (!parsed.ok && !positional) { console.error(`usage: pnpm content:pack <slug> [--lang ko|en|ja|zh] [--no-pdf]${parsed.ok ? "" : ` (${parsed.reason})`}`); process.exit(2); }
const { slug, lang } = parsed.ok ? parsed : positional!;
const today = todayKST();
let pack;
try { pack = buildPack(slug, lang, today); } catch (e) { console.error(e instanceof Error ? e.message : String(e)); process.exit(2); }
const base = await writePackFiles(pack, today, { pdf: !noPdf });
const gate = evaluateAll(today).results.find((r) => r.entry.slug === slug && r.entry.lang === lang)?.result;
console.log(`wrote ${base}.${noPdf ? "html" : "pdf"}`);
console.log(`confirmation code ${approvalCode(pack.hash)}`);
if (gate) {
  console.log(gate.state === "published" ? "published: all gate rules pass" : `gate: ${gate.state}${gate.blockers.length ? ` (${gate.blockers.join("; ")})` : ""}`);
  for (const b of selfCheck(gate)) console.log(`would block publishing: ${b}`);
  for (const w of gate.waivers) console.log(`waiver body line ${w.line}: ${w.reason}`);
}
console.log("This pack was NOT recorded as a review request (the ledger is unchanged).");
console.log(`send:  openclaw message send --channel telegram --target <attorney chat id or @name> --media "${base}.${noPdf ? "html" : "pdf"}" --message "검수 요청: ${pack.entry.frontmatter.title}"`);
