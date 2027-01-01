// pnpm content:digest [--json]
// Prints, in Korean, what is about to expire among the PUBLISHED guides (reviewDue, the approval's
// `expires`, a fact's effectiveUntil), marked within 30/14/7 days or overdue, so the owner can renew
// before a rebuild withdraws a page. Then "기한 경과·내려갈 글": files with status published that are NOT
// served now (due, stale, approval expired or missing, withdrawn), with their past dates and reasons.
// Drafts are listed after it with their reviewDue. Last, "재확인 필요": facts (published files and drafts,
// labelled) whose source was read (retrievedOn) more than 90 days ago, or that quote a source without
// saying when it was read. --json prints the same rows as before with a new `recheck` key per row. A reporter only:
// the gate decides what is public. Exit 0 always; exit 1 only when a content file is malformed.
import { evaluateAll, malformedLines } from "../../lib/content/gate.ts";
import { loadLedgerFile } from "../../lib/content/load.ts";
import { RECHECK_DAYS, dueItems, recheckItems, type DueInput, type DueLevel } from "../../lib/content/due.ts";
import { todayKST } from "../../lib/content/kst.ts";

const json = process.argv.includes("--json");
const today = todayKST();
const run = evaluateAll(today);

const bad = malformedLines(run);
if (bad.length) {
  for (const l of bad) console.error(l);
  process.exit(1);
}

const ledgers = new Map<string, ReturnType<typeof loadLedgerFile>>();
const approvalExpires = (slug: string, lang: string, hash: string): string | undefined => {
  if (!ledgers.has(slug)) ledgers.set(slug, loadLedgerFile(slug));
  const ev = ledgers.get(slug)!.events.filter((e) => e.lang === lang && e.event === "approved" && e.hash.toLowerCase() === hash.toLowerCase());
  return ev[ev.length - 1]?.expires;
};

const toInput = ({ entry, result }: (typeof run.results)[number]): DueInput => ({
  file: entry.file,
  state: result.state,
  reviewDue: entry.frontmatter.reviewDue,
  approvalExpires: approvalExpires(entry.slug, entry.lang, result.hash),
  facts: entry.frontmatter.facts.map((f) => ({ id: f.id, effectiveUntil: f.effectiveUntil })),
});

const recheck = recheckItems(run.results.map(({ entry, result }) => ({
  file: entry.file,
  state: result.state,
  status: entry.frontmatter.status,
  facts: entry.frontmatter.facts.map((f) => ({ id: f.id, quote: f.quote, retrievedOn: f.retrievedOn })),
})), today);

const pub = dueItems(run.results.filter((r) => r.result.state === "published").map(toInput), today);
const drafts = dueItems(run.results.filter((r) => r.result.state === "draft").map(toInput), today);

if (json) {
  const notServed = dueItems(run.results.filter((r) => r.entry.frontmatter.status === "published" && r.result.state !== "published").map(toInput), today);
  console.log(JSON.stringify([...pub, ...notServed, ...drafts].map((r) => ({ ...r, today, recheck: recheck.filter((x) => x.file === r.file) })), null, 2));
  process.exit(0);
}

const MARK: Record<DueLevel, string> = { overdue: "기한 경과", d7: "7일 이내", d14: "14일 이내", d30: "30일 이내", none: "" };
const fmt = (d: number) => (d < 0 ? `${-d}일 지남` : d === 0 ? "오늘" : `${d}일 남음`);

console.log(`기준일 ${today} (KST)`);
console.log("\n공개된 글");
if (pub.length === 0) console.log("공개된 글이 없습니다");
else {
  for (const r of pub) {
    const n = r.nearest;
    console.log(`- ${r.file}  ${n ? `${n.label} ${n.date} (${fmt(n.days)})${MARK[n.level] ? `  [${MARK[n.level]}]` : ""}` : "날짜 정보 없음"}`);
    for (const i of r.items.slice(n ? 1 : 0)) console.log(`    ${i.label} ${i.date} (${fmt(i.days)})${MARK[i.level] ? `  [${MARK[i.level]}]` : ""}`);
  }
  const first = pub.find((r) => r.nearest)?.nearest;
  if (first) console.log(`\n다음 만료까지 ${first.days}일${first.days < 0 ? " (이미 기한이 지났습니다)" : ""}`);
}

// status: published (the owner wants them live) but NOT served now: due, stale, an expired or missing
// approval, withdrawn (a date or another rule). A rebuild has taken (or will take) them down.
const DOWN: Record<string, string> = { due: "재검토 기한 지남", stale: "원문 변경 또는 사실 기한 경과", in_review: "승인 없음·만료", withdrawn: "내려감" };
const down = run.results.filter((r) => r.entry.frontmatter.status === "published" && r.result.state !== "published");
console.log("\n기한 경과·내려갈 글");
if (down.length === 0) console.log("없습니다");
else {
  const dated = (b: string) => /expired|due|not in effect|stale|out of bounds|no ledger event|latest event/.test(b);
  for (const r of dueItems(down.map(toInput), today)) {
    const res = run.results.find((x) => x.entry.file === r.file)!.result;
    const why = res.blockers.filter(dated);
    console.log(`- ${r.file}  ${DOWN[res.state] ?? res.state} (${res.state})`);
    for (const i of r.items.filter((x) => x.days < 0)) console.log(`    ${i.label} ${i.date} (${fmt(i.days)})`);
    for (const b of (why.length ? why : res.blockers).slice(0, 3)) console.log(`    사유: ${b.replace(/[[\]]/g, "")}`);
  }
}

if (drafts.length) {
  console.log("\n초안");
  for (const r of drafts) {
    const rd = r.items.find((i) => i.kind === "reviewDue");
    console.log(`- ${r.file}  ${rd ? `검토 기한 ${rd.date} (${fmt(rd.days)})` : "검토 기한 없음"}`);
  }
}
console.log(`\n재확인 필요 (출처 확인일이 ${RECHECK_DAYS}일을 넘었거나 인용에 확인일이 없는 사실)`);
if (recheck.length === 0) console.log("없습니다");
else {
  for (const x of recheck) {
    console.log(`- [${x.label}] ${x.file}  사실 ${x.factId}  ${x.reason === "old" ? `확인일 ${x.retrievedOn} (${x.days}일 전)` : "확인일 없음"}`);
  }
}
process.exit(0);
