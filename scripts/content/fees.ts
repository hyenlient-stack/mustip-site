// pnpm content:fees <table-id> [--lang ko|en|ja|zh] [--as-of YYYY-MM-DD]
// Prints one official fee table from content/data/fees.json as Markdown on stdout (nothing else goes to
// stdout, so it can be piped or pasted), and the source line `출처: <url> (확인일 <retrievedOn>)` plus the
// table's note on stderr. Refuses (exit 2, Korean message) an unknown id, bad arguments, or a table whose
// effective dates do not cover the as-of date (default: today, KST). Exit 1 when the data file is missing
// or malformed. It never edits a guide and writes no file: a writer pastes the table, and the numbers still
// need a fact and the attorney's check (Patent Attorney Act art. 8-5; the checklist is the control).
// CONTENT_DIR is honoured outside production (the data file is <content root>/data/fees.json).
import path from "node:path";
import { contentRoot } from "../../lib/content/load.ts";
import { todayKST } from "../../lib/content/kst.ts";
import { daysBetween, RECHECK_DAYS } from "../../lib/content/due.ts";
import { FEES_USAGE, feeTableFor, loadFeesFile, parseFeesArgs } from "../../lib/content/fees.ts";

const a = parseFeesArgs(process.argv.slice(2));
if (!a.ok) {
  console.error(`${a.reason}\n${FEES_USAGE}`);
  process.exit(2);
}
const file = path.join(contentRoot(), "data", "fees.json");
const loaded = loadFeesFile(file);
if (!loaded.ok) {
  console.error(`요금 자료 파일을 읽을 수 없습니다: ${loaded.error}`);
  process.exit(1);
}
const asOf = a.asOf ?? todayKST();
const r = feeTableFor(loaded.data, a.id, a.lang, asOf);
if (!r.ok) {
  console.error(r.reason);
  process.exit(2);
}
process.stdout.write(r.markdown);
console.error(`출처: ${r.table.source} (확인일 ${r.table.retrievedOn})`);
console.error(`참고: ${r.table.note}`);
if (!r.table.effectiveFromVerified) {
  console.error(`시행일 미확인: 이 표는 ${r.table.checkedOn} 확인 기준 자료이며 법령상 시행일은 확인되지 않았습니다. ${r.table.checkedOn}을(를) 사실(fact)의 effectiveFrom에 옮겨 적지 마세요.`);
}
const age = daysBetween(r.table.retrievedOn, todayKST());
if (age > RECHECK_DAYS) console.error(`주의: 확인일이 ${age}일 전입니다. 붙여 넣기 전에 공식 출처에서 금액을 다시 확인하세요.`);
