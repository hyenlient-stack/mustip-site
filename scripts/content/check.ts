// pnpm content:check
// Fails (exit 1) on a malformed file, or on a PUBLISHED guide that breaks a rule. Drafts only get warnings.
import { loadGuides, loadGlossary, publishProblems, type GuideEntry } from "../../lib/content/load.ts";
import { placeholderProblems, masterHash, numbersIn, diffSets, urlsIn, dateStyleProblems, adProblems, glossaryProblems, unsourcedNumbers } from "../../lib/content/text.ts";

const { entries, errors } = loadGuides();
const gloss = loadGlossary();
let failed = 0;
const say = (lvl: "FAIL" | "warn" | "ok  ", file: string, msg: string) => console.log(`${lvl}  ${file}  ${msg}`);

for (const e of errors) { say("FAIL", e.file, e.message); failed++; }

const kos = new Map(entries.filter((e) => e.lang === "ko").map((e) => [e.slug, e]));

function problems(e: GuideEntry): string[] {
  const out: string[] = [];
  const f = e.frontmatter;
  out.push(...dateStyleProblems(e.body));
  out.push(...placeholderProblems(e.body));
  out.push(...adProblems(e.body, e.lang).map((w) => `advertising rule: ${w}`));
  out.push(...adProblems(`${f.title}\n${f.description}`, e.lang).map((w) => `advertising rule (title/description): ${w}`));
  if (e.lang === "ko") {
    const un = unsourcedNumbers(e.body, f.facts.map((x) => x.claim));
    if (un.length) out.push(`numbers not backed by any fact: ${un.join(", ")}`);
    if (!f.sources.length) out.push("no sources");
  } else {
    const master = kos.get(e.slug);
    if (!master) { out.push("no Korean master"); return out; }
    const d = diffSets(numbersIn(master.body), numbersIn(e.body));
    if (d.missing.length || d.extra.length) out.push(`numbers differ from the Korean master (missing: ${d.missing.join(", ") || "-"}; extra: ${d.extra.join(", ") || "-"})`);
    const u = diffSets(new Set(urlsIn(master.body)), new Set(urlsIn(e.body)));
    if (u.missing.length || u.extra.length) out.push(`links differ from the Korean master (missing ${u.missing.length}, extra ${u.extra.length})`);
    out.push(...glossaryProblems(master.body, e.body, e.lang, gloss.terms));
    const t = f.translation;
    if (t && t.masterHash !== masterHash(master.body)) out.push("stale: the Korean master changed after this translation");
    if (f.status === "published" && !gloss.reviewed) out.push("glossary not reviewed (content/glossary.json: reviewed is false)");
  }
  return out;
}

for (const e of entries.sort((a, b) => a.file.localeCompare(b.file))) {
  const published = e.frontmatter.status === "published";
  const gate = publishProblems(e, e.lang === "ko" ? undefined : kos.get(e.slug));
  const probs = problems(e);
  if (published) {
    const all = [...new Set([...gate, ...probs])];
    if (all.length) { for (const m of all) say("FAIL", e.file, m); failed++; }
    else say("ok  ", e.file, "published, all checks pass");
  } else {
    for (const m of probs) say("warn", e.file, m);
    say("ok  ", e.file, `${e.frontmatter.status}; not yet publishable: ${gate.join("; ")}`);
  }
}

console.log(`\n${entries.length} guide file(s), ${errors.length} malformed, ${failed} failing.`);
process.exit(failed ? 1 : 0);
