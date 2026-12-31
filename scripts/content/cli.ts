// pnpm content <command>
//   request <slug> [--lang xx] [--no-pdf] [--again]
//                                      build the review pack (html + pdf), record a `requested` ledger event,
//                                      print the 12-character confirmation code and what the attorney types next. Refuses
//                                      when the current text is approved (a request would withdraw the live
//                                      page): use `pnpm content:pack` for a fresh PDF, or --again to withdraw.
//   approve <slug> [--lang xx] <code12>
//                                      ATTORNEY ONLY, in their own interactive terminal: asks for the alias
//                                      (must be the file's reviewedBy) and the date, then `yes`; writes `approved`
//                                      (expires six months after the date). Refuses without a terminal, with
//                                      preloads/eval (--import, -r, NODE_OPTIONS ...) and on a damaged ledger.
//   revoke  <slug> [--lang xx] <reason...>
//                                      record `revoked` for the file's current text and for every earlier text that
//                                      is still approved (reason: 5+ characters), then warn if any content file is
//                                      malformed (the next build would fail and leave the old pages live).
// The language is given ONLY as --lang ko|en|ja|zh (default ko); every other word after the slug is the code or
// the reason (`revoke <slug> en banc wording` revokes ko with the reason "en banc wording"). Each language file
// is approved on its own hash.
// DATES: this command always uses the real KST date. CONTENT_TODAY (the tests' pinned "today" for the gate) is
// ignored here, with a warning, so an approval can never be back- or forward-dated through the environment.
// The hash, alias and confirmation are never read from env, argv (beyond the 12-char code) or piped input.
// HARDENING, NOT A BOUNDARY: a process running as the same user can still append to the jsonl file. The
// real control is pass 3 (a second, non-AI approval bot and signed ledger lines). The attorney's checklist
// in the pack is what decides compliance under the Patent Attorney Act art. 8-5.
import { createInterface } from "node:readline/promises";
import { isatty } from "node:tty";
import path from "node:path";
import { readFileSync } from "node:fs";
import { loadGuides, loadGlossary, loadLedger, contentRoot, loadAttorneys, messagesKoPath } from "../../lib/content/load.ts";
import { appendEvent, approvalState } from "../../lib/content/ledger.ts";
import { approvalCode, contentHash, shortHash } from "../../lib/content/canon.ts";
import type { Lang } from "../../lib/content/schema.ts";
import { todayKST } from "../../lib/content/kst.ts";
import { buildPack, writePackFiles } from "./pack-lib.ts";
import { evaluateAll, malformedLines, selfCheck } from "../../lib/content/gate.ts";
import { requireTerminal, refuseInjectedCode, checkApproveInputs, runApprovePrompts, hashesToRevoke, ledgerUsable, parseCliArgs } from "./cli-lib.ts";

const die = (msg: string, code = 2): never => { console.error(msg); process.exit(code); };
const USAGE = "usage: pnpm content request <slug> [--lang xx] [--no-pdf] [--again] | approve <slug> [--lang xx] <code12> | revoke <slug> [--lang xx] <reason...>   (xx: ko, en, ja, zh; default ko)";
const usage = (why?: string) => die(why ? `${why}\n${USAGE}` : USAGE);

const [cmd, ...argv] = process.argv.slice(2);
const noPdf = cmd === "request" && argv.includes("--no-pdf");
const again = cmd === "request" && argv.includes("--again");
const raw = cmd === "request" ? argv.filter((a) => a !== "--no-pdf" && a !== "--again") : argv;
const nowIso = () => new Date().toISOString();
/** The real KST date: an explicit clock reading, so CONTENT_TODAY never applies here. */
const realToday = () => todayKST(new Date());
if ((process.env.CONTENT_TODAY ?? "").trim()) {
  console.error("warning: CONTENT_TODAY is ignored by `pnpm content`: requests, approvals and revokes use the real KST date. (CONTENT_TODAY는 이 명령에서 무시됩니다)");
}

function args(): { slug: string; lang: Lang; rest: string[] } {
  const a = parseCliArgs(cmd, raw);
  if (!a.ok) return usage(a.reason);
  return a;
}

function find(slug: string, lang: Lang) {
  const { entries, errors } = loadGuides();
  const e = entries.find((x) => x.slug === slug && x.lang === lang);
  if (!e) {
    const bad = errors.find((x) => x.file === `${slug}/${lang}.md`);
    die(bad ? `${slug}/${lang}.md failed to load: ${bad.message}` : `no ${lang} file for "${slug}"`);
  }
  return e!;
}

async function request() {
  const { slug, lang } = args();
  const entry = find(slug, lang);
  const ledger = loadLedger(slug, lang);
  const warn = ledgerUsable(ledger.errors);
  if (warn) console.error(`warning: ${warn}`);
  const today = realToday();
  // A `requested` event becomes the latest event for this hash and un-approves it (ledger.ts), so a
  // request for text that is live right now would take the page down until it is approved again.
  const current = contentHash(entry, loadGlossary().digest);
  if (approvalState(ledger.events, current, today, ledger.errors, entry.frontmatter.reviewedBy ?? "(none)").approved) {
    if (!again) {
      return die(
        `${slug}/${lang}의 현재 원고는 이미 승인되어 공개 중입니다. 지금 검수 요청을 기록하면 다시 승인될 때까지 이 페이지가 내려갑니다.\n` +
        `검수 자료(PDF)만 새로 만들려면 \`pnpm content:pack ${slug} --lang ${lang}\`을 쓰세요 (승인 기록을 바꾸지 않습니다).\n` +
        `그래도 새로 요청하려면 --again 을 붙이세요. (refused: this text is approved and live; use pnpm content:pack for a fresh PDF, or --again)`,
      );
    }
    console.error(`warning: --again: ${slug}/${lang} is withdrawn (not served) until it is approved again. 이 페이지는 다시 승인될 때까지 비공개입니다.`);
  }
  // Self-check (warnings only; the request still goes ahead): rule blockers other than status and approval.
  const gate = evaluateAll(today).results.find((r) => r.entry.slug === slug && r.entry.lang === lang)?.result;
  for (const b of gate ? selfCheck(gate) : []) console.error(`warning: would block publishing: ${b}`);
  const pack = buildPack(slug, lang, today);
  const base = await writePackFiles(pack, today, { pdf: !noPdf });
  const ref = path.relative(process.cwd(), `${base}.${noPdf ? "html" : "pdf"}`).split(path.sep).join("/");
  appendEvent(contentRoot(), { at: nowIso(), event: "requested", slug, lang, hash: pack.hash, packHash: pack.packHash, asOf: today, by: "system", ref });
  const code = approvalCode(pack.hash);
  console.log(`requested review of ${slug}/${lang}  confirmation code ${code}`);
  console.log(`pack: ${ref}`);
  console.log(`Send the pack to ${pack.entry.frontmatter.reviewedBy ?? "the reviewing attorney"}. After they have checked it, THEY run in their own terminal:`);
  console.log(`  pnpm content approve ${slug} --lang ${lang} ${code}`);
}

async function approve() {
  refuseInjectedCode(process.execArgv, process.env);
  requireTerminal(process.stdin, process.stdout);
  // the real file descriptors too: a preload can fake the isTTY properties but not these
  if (!isatty(0) || !isatty(1)) throw new Error("승인은 변리사님 본인의 터미널(terminal)에서만 할 수 있습니다 (stdin/stdout must be real terminals)");
  const { slug, lang, rest } = args();
  const code = rest[0];
  const entry = find(slug, lang);
  const ledger = loadLedger(slug, lang);
  const bad = ledgerUsable(ledger.errors);
  if (bad) return die(bad);
  const today = realToday();
  const chk = checkApproveInputs(entry, ledger.events, code, loadGlossary().digest, today);
  if (!chk.ok) return die(chk.reason);
  const reviewer = entry.frontmatter.reviewedBy;
  if (!reviewer || !loadAttorneys().keys.has(reviewer)) return die(`검수 변리사(reviewedBy "${reviewer ?? ""}")가 올바르지 않습니다`);
  let name = reviewer;
  try {
    const f = messagesKoPath();
    if (f) name = (JSON.parse(readFileSync(f, "utf8")).attorneys?.[`${reviewer}Name`] as string | undefined) ?? reviewer;
  } catch { /* the alias is shown instead */ }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl-D / closed input: a pending question never settles, so race it against the close event.
  const closed = new Promise<never>((_, rej) => rl.once("close", () => rej(new Error("승인되지 않았습니다 (입력이 끝났습니다)"))));
  closed.catch(() => {});
  try {
    const r = await runApprovePrompts((q) => Promise.race([rl.question(q), closed]), entry, chk, today, name);
    if (!r.ok) return die(r.reason);
    appendEvent(contentRoot(), { at: nowIso(), event: "approved", slug, lang, hash: chk.hash, packHash: chk.packHash, asOf: r.asOf, expires: r.expires, by: r.by, ref: "cli" });
    console.log(`승인했습니다: ${slug}/${lang} ${approvalCode(chk.hash)} (${r.expires}까지)`);
  } finally {
    rl.close();
  }
}

function revoke() {
  const { slug, lang, rest } = args();
  const reason = rest.join(" ").trim();
  if (reason.length < 5) return die("give a reason of at least 5 characters (no client details)");
  const loaded = loadGuides();
  const entry = loaded.entries.find((x) => x.slug === slug && x.lang === lang);
  const loadError = entry ? undefined : loaded.errors.find((x) => x.file === `${slug}/${lang}.md`);
  const ledger = loadLedger(slug, lang);
  const warn = ledgerUsable(ledger.errors);
  if (warn) console.error(`warning: ${warn} (revoking anyway; revoke only withdraws)`);
  // Revoke must work exactly when something is broken: if the file does not load (malformed or
  // missing), there is no current hash, so every hash of this slug+language whose latest event is
  // `approved` is revoked from the ledger alone.
  const hashes = hashesToRevoke(ledger.events, entry ? contentHash(entry, loadGlossary().digest) : undefined);
  if (!hashes.length) {
    return die(loadError
      ? `${slug}/${lang}.md failed to load (${loadError.message}) and has no approved text to revoke`
      : `no ${lang} file for "${slug}" and no approved text to revoke`);
  }
  const today = realToday();
  for (const hash of hashes) appendEvent(contentRoot(), { at: nowIso(), event: "revoked", slug, lang, hash, asOf: today, by: "system", note: reason });
  console.log(`revoked ${slug}/${lang}: ${hashes.map(shortHash).join(", ")}${!entry ? " (every approved text: the file itself did not load)" : hashes.length > 1 ? " (current text first; the others were earlier approved texts)" : ""}`);
  // The same MALFORMED check as content:check: with any malformed file the next build FAILS, and a
  // failed build leaves the previous deployment (with the page just revoked) live.
  const run = evaluateAll(today);
  const bad = malformedLines(run);
  if (loadError && !bad.some((l) => l.includes(`${slug}/${lang}.md`))) bad.unshift(`MALFORMED  ${slug}/${lang}.md  ${loadError.message}`);
  if (bad.length) {
    if (run.hold) console.error("note: HOLD is on, so the next build will not fail, but fix these before lifting the hold:");
    else {
      console.error("!! WARNING: content files are MALFORMED. 다음 배포 빌드가 실패하고 기존 공개본이 그대로 남습니다. 먼저 형식 오류를 고치거나 content/HOLD를 만드세요.");
      console.error("!! (the next deploy build will FAIL and the old pages, including this one, stay live: fix these first or create content/HOLD)");
    }
    for (const l of bad) console.error(`   ${l}`);
  }
}

try {
  if (cmd === "request") await request();
  else if (cmd === "approve") await approve();
  else if (cmd === "revoke") revoke();
  else usage();
} catch (e) {
  die(e instanceof Error ? e.message : String(e));
}
