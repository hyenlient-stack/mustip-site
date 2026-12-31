// scripts/content/cli-lib.ts
// Pure helpers of the `content` CLI (kept out of cli.ts so tests can import them without running it).
// HARDENING, NOT A BOUNDARY: nothing here can stop a process running as the same user from appending
// to the ledger file. The real control is pass 3 (a second, non-AI approval bot and signed ledger
// lines). The attorney's checklist in the pack decides compliance (Patent Attorney Act art. 8-5).
import { APPROVAL_CODE_LENGTH, approvalCode, contentHash } from "../../lib/content/canon.ts";
import type { GuideEntry } from "../../lib/content/load.ts";
import type { LedgerEvent } from "../../lib/content/ledger.ts";
import { APPROVAL_MONTHS, LANGS, addMonths, isRealDate, type Lang } from "../../lib/content/schema.ts";

/**
 * First line of defence of `approve`: both stdin and stdout must be a terminal, so a script, a pipe
 * or an agent's subprocess cannot approve. The CLI additionally checks the real file descriptors.
 */
export function requireTerminal(stdin: { isTTY?: boolean }, stdout: { isTTY?: boolean }): void {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("승인은 변리사님 본인의 터미널(terminal)에서만 할 수 있습니다: stdin과 stdout이 모두 터미널이어야 합니다 (approve must run in an interactive terminal; no pipes or redirects)");
  }
}

const INJECT_FLAGS = ["--import", "--require", "-r", "--loader", "--experimental-loader", "--eval", "-e", "--print", "-p", "-pe", "--input-type"];
const isInject = (tok: string) => INJECT_FLAGS.some((f) => tok === f || tok.startsWith(`${f}=`));

/** Refuses when node was started with code that could fake a terminal (preloads, eval) via argv or NODE_OPTIONS. */
export function refuseInjectedCode(execArgv: readonly string[], env: Record<string, string | undefined>): void {
  const bad = execArgv.find(isInject) ?? (env.NODE_OPTIONS ?? "").split(/\s+/).filter(Boolean).find(isInject);
  if (bad) throw new Error(`승인은 추가 코드를 불러오는 옵션(${bad})과 함께 실행할 수 없습니다 (approve refuses preloads and eval)`);
}

// addMonths lives in lib/content/schema.ts (the gate checks the same bound); re-exported for callers and tests.
export { addMonths };

export type ApproveOk = { ok: true; hash: string; packHash: string; requestAsOf: string };
export type ApproveCheck = ApproveOk | { ok: false; reason: string };

/**
 * May the attorney approve this file now? `events` must already be filtered to this slug and language.
 * The 12 hex characters typed (the confirmation code `request` printed and the pack shows) must be
 * the start of the file's CURRENT hash, and the latest `requested`
 * event for that hash (after the last revoked/rejected/corrections) must exist and carry a packHash;
 * `approve` copies that packHash into the approved event (the gate matches the two).
 */
export function checkApproveInputs(
  entry: GuideEntry, events: LedgerEvent[], code: string, glossaryDigest: string, today: string,
): ApproveCheck {
  if (!new RegExp(`^[0-9a-fA-F]{${APPROVAL_CODE_LENGTH}}$`).test(code)) return { ok: false, reason: `확인번호는 \`request\`가 알려 준 16진수 ${APPROVAL_CODE_LENGTH}자리여야 합니다 (the confirmation code is ${APPROVAL_CODE_LENGTH} hex characters)` };
  const hash = contentHash(entry, glossaryDigest);
  if (!hash.startsWith(code.toLowerCase())) return { ok: false, reason: "검수 요청 이후 원고가 바뀌었습니다 (text changed since the pack was made): 새로 request 해야 합니다" };
  const mine = events.filter((e) => e.slug === entry.slug && e.lang === entry.lang && e.hash.toLowerCase() === hash);
  let from = 0;
  mine.forEach((e, i) => { if (e.event === "revoked" || e.event === "rejected" || e.event === "corrections") from = i + 1; });
  const req = mine.slice(from).filter((e) => e.event === "requested").pop();
  if (!req) return { ok: false, reason: "이 원고에 대한 검수 요청이 없습니다(또는 그 뒤에 취소·반려됨): 먼저 `pnpm content request`를 실행하세요 (no review request)" };
  if (!req.packHash) return { ok: false, reason: "검수 요청에 packHash가 없습니다: request를 다시 실행하세요" };
  if (req.asOf > today) return { ok: false, reason: `검수 요청 날짜(${req.asOf})가 오늘(${today})보다 늦습니다` };
  return { ok: true, hash, packHash: req.packHash, requestAsOf: req.asOf };
}

export type PromptResult = { ok: true; by: string; asOf: string; expires: string } | { ok: false; reason: string };

/**
 * The interactive part of `approve`, with the questions injected so it can be tested. Alias must be
 * the file's reviewedBy; the date must be real, not in the future and not before the request; only the
 * exact word `yes` approves.
 */
export async function runApprovePrompts(
  ask: (question: string) => Promise<string>, entry: GuideEntry, chk: ApproveOk, today: string, reviewerName?: string,
): Promise<PromptResult> {
  const reviewer = entry.frontmatter.reviewedBy;
  if (!reviewer) return { ok: false, reason: "이 파일에는 검수 변리사(reviewedBy)가 없습니다" };
  const alias = (await ask("변리사 별칭(alias, 이 파일의 검수자): ")).trim();
  if (alias !== reviewer) return { ok: false, reason: `"${alias}"은(는) 이 파일의 검수 변리사가 아닙니다` };
  const asOf = (await ask(`승인 날짜 [${today}]: `)).trim() || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !isRealDate(asOf)) return { ok: false, reason: `"${asOf}"은(는) 실제 날짜(YYYY-MM-DD)가 아닙니다` };
  if (asOf > today) return { ok: false, reason: `승인 날짜(${asOf})가 오늘(${today})보다 늦습니다` };
  if (asOf < chk.requestAsOf) return { ok: false, reason: `승인 날짜(${asOf})가 검수 요청일(${chk.requestAsOf})보다 이릅니다` };
  const expires = addMonths(asOf, APPROVAL_MONTHS);
  const summary = `\n${entry.frontmatter.title}\n  ${entry.slug}/${entry.lang} · 확인번호 ${approvalCode(chk.hash)} · 검수 자료 ${approvalCode(chk.packHash)} (작성일 ${chk.requestAsOf}) · 검수자 ${reviewerName ?? reviewer} 변리사 · 유효기간 ${expires}까지\n`;
  const yes = await ask(`${summary}승인하려면 yes 를 입력하세요: `);
  if (yes !== "yes") return { ok: false, reason: "승인되지 않았습니다" };
  return { ok: true, by: alias, asOf, expires };
}

/**
 * Hashes `revoke` must withdraw: the file's current hash (when the file loads), plus every other hash
 * whose latest event is `approved` (an approval of an earlier text would come back if the file were
 * reverted). With no current hash (the file is malformed or missing) only the approved hashes.
 * `events` must already be filtered to one slug and language, in file order.
 */
export function hashesToRevoke(events: LedgerEvent[], currentHash?: string): string[] {
  const latest = new Map<string, LedgerEvent["event"]>();
  for (const e of events) latest.set(e.hash.toLowerCase(), e.event);
  const out = currentHash ? [currentHash] : [];
  for (const [h, ev] of latest) if (ev === "approved" && h !== currentHash) out.push(h);
  return out;
}

export type CliArgs = { ok: true; slug: string; lang: Lang; rest: string[] } | { ok: false; reason: string };

/**
 * Arguments of `request`, `approve` and `revoke` (request's --no-pdf/--again are removed before).
 * The language is given ONLY as `--lang <ko|en|ja|zh>` (or `--lang=xx`), default ko; the first other
 * word is the slug and every word after it is `rest`: nothing for request, the 12-character code for
 * approve, the reason for revoke. A positional language is not recognised on purpose: in
 * `revoke <slug> en banc wording` the words "en banc wording" are the reason and ko is revoked.
 */
export function parseCliArgs(cmd: string, argv: readonly string[]): CliArgs {
  let lang: Lang | undefined;
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--lang" || a.startsWith("--lang=")) {
      const v = a === "--lang" ? argv[++i] : a.slice("--lang=".length);
      if (lang !== undefined) return { ok: false, reason: "--lang given twice" };
      if (v === undefined || !(LANGS as readonly string[]).includes(v)) return { ok: false, reason: `--lang needs one of ${LANGS.join(", ")} (got ${v === undefined ? "nothing" : `"${v}"`})` };
      lang = v as Lang;
    } else if (a.startsWith("-")) return { ok: false, reason: `unknown option ${a} (only --lang xx is accepted)` };
    else words.push(a);
  }
  const [slug, ...rest] = words;
  if (!slug) return { ok: false, reason: "no slug" };
  if (cmd === "request" && rest.length !== 0) return { ok: false, reason: `unexpected argument "${rest[0]}" (the language is given as --lang ${rest[0]})` };
  if (cmd === "approve" && rest.length !== 1) return { ok: false, reason: "approve needs exactly one confirmation code (the language is given as --lang xx)" };
  if (cmd === "revoke" && rest.length === 0) return { ok: false, reason: "no reason" };
  return { ok: true, slug, lang: lang ?? "ko", rest };
}

/** null when the ledger parsed cleanly, otherwise the Korean refusal `approve` prints (any parse error makes the file untrusted). */
export function ledgerUsable(errors: string[]): string | null {
  return errors.length === 0 ? null : `승인 기록(reviews/*.jsonl)에 오류가 있어 승인할 수 없습니다: ${errors[0]}`;
}
