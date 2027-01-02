// scripts/content/cli-lib.ts
// Pure helpers of the `content` CLI (kept out of cli.ts so tests can import them without running it).
// HARDENING, NOT A BOUNDARY: nothing here can stop a process running as the same user from appending
// to the ledger file. The real control is pass 3 (a second, non-AI approval bot and signed ledger
// lines). The attorney's checklist in the pack decides compliance (Patent Attorney Act art. 8-5).
import { APPROVAL_CODE_LENGTH, approvalCode, contentHash } from "../../lib/content/canon.ts";
import { findEntry, type GuideEntry } from "../../lib/content/load.ts";
import type { LedgerEvent } from "../../lib/content/ledger.ts";
import { APPROVAL_DAYS, LANGS, addDays, addMonths, isRealDate, type Lang } from "../../lib/content/schema.ts";
import { loadSigner, type Env, type Signer } from "../approver/config.ts";

/**
 * First line of defence of `approve`: both stdin and stdout must be a terminal, so a script, a pipe
 * or an agent's subprocess cannot approve. The CLI additionally checks the real file descriptors.
 */
export function requireTerminal(stdin: { isTTY?: boolean }, stdout: { isTTY?: boolean }): void {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("승인은 변리사님 본인의 터미널(terminal)에서만 할 수 있습니다: stdin과 stdout이 모두 터미널이어야 합니다 (approve must run in an interactive terminal; no pipes or redirects)");
  }
}

/** The ONLY node option the package.json scripts pass; anything else in execArgv is refused (Wave E allow-list). */
export const ALLOWED_EXEC_ARGV = "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON";

/**
 * Refuses when node was started with anything that could load code or fake a terminal: execArgv may
 * contain at most the single entry ALLOWED_EXEC_ARGV (a deny-list missed --experimental-config-file,
 * --experimental-default-config-file, --inspect-brk, abbreviations ...), and NODE_OPTIONS must be empty
 * (Node parses quoted flags there). Used by `approve`, `send` and a signing `revoke`. A pty wrapper
 * (winpty and the like) gives a real terminal to a scripted process and is NOT stopped by this: an
 * admitted bypass (CLAUDE.md).
 */
export function refuseInjectedCode(execArgv: readonly string[], env: Record<string, string | undefined>): void {
  if ((env.NODE_OPTIONS ?? "").trim() !== "") {
    throw new Error("NODE_OPTIONS가 설정된 상태에서는 실행할 수 없습니다: 이 터미널에서 NODE_OPTIONS를 지우고 다시 실행하세요 (refused: NODE_OPTIONS is set; its value is not shown)");
  }
  const ok = execArgv.length === 0 || (execArgv.length === 1 && execArgv[0] === ALLOWED_EXEC_ARGV);
  if (!ok) {
    const bad = execArgv.find((a) => a !== ALLOWED_EXEC_ARGV) ?? execArgv.join(" ");
    throw new Error(`node 옵션(${bad})과 함께 실행할 수 없습니다: pnpm 스크립트로만 실행하세요 (only ${ALLOWED_EXEC_ARGV} is allowed)`);
  }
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
  const expires = addDays(asOf, APPROVAL_DAYS);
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

/**
 * The key `approve` signs with: MUSTIP_APPROVER_KEY (a path to the Ed25519 private key; never printed).
 * null when it is not set and signatures are not required. When signatures are required (production
 * or CONTENT_REQUIRE_SIG) and no key is configured it refuses, because an unsigned approval would not
 * count. A key that is not the public half in <root>/approver.pub is refused too (loadSigner).
 */
export function approvalSigner(env: Env, root: string, required: boolean): Signer | null {
  const signer = loadSigner(env, root);
  if (!signer && required) {
    throw new Error(
      "서명이 필요한 모드(운영 배포 또는 CONTENT_REQUIRE_SIG)인데 서명 키가 없어 승인하지 않습니다. 운영 사이트는 content/approver.pub의 키로 서명된 승인만 인정하므로, " +
      "서명 없이 기록하면 글이 공개되지 않고 그대로 내려가 있게 됩니다. 승인 키가 있는 계정에서 MUSTIP_APPROVER_KEY(개인키 파일 경로)와 MUSTIP_APPROVER_ALIAS를 설정하고 다시 실행하거나, " +
      "텔레그램 승인 버튼(pnpm content:send)을 쓰세요 (signatures are required: set MUSTIP_APPROVER_KEY and MUSTIP_APPROVER_ALIAS)",
    );
  }
  return signer;
}

/**
 * The loud warning `approve` prints when it would write an UNSIGNED approval although content/approver.pub
 * exists (local mode): production ignores it, so the page stays down there. null when there is a signer
 * or no approver.pub.
 */
export function unsignedApprovalWarning(root: string, signer: Signer | null): string | null {
  if (signer) return null;
  const found = findEntry(root, "approver.pub");
  if (!found) return null;
  return "!! 경고: 서명 키(MUSTIP_APPROVER_KEY)가 없어 서명 없이 승인합니다. 서명 없이 승인하면 운영 배포에서는 무시됩니다 (이 글은 운영 사이트에 공개되지 않습니다). " +
    "운영에 쓰려면 승인 키로 다시 승인하거나 텔레그램 승인 버튼을 쓰세요. (unsigned approval: production ignores it)";
}

/** Why this signer must not sign for this file's reviewer (Korean), or null: the signer signs only for MUSTIP_APPROVER_ALIAS. */
export function signerReviewerProblem(signer: Signer, reviewer: string | undefined): string | null {
  if (reviewer === signer.alias) return null;
  return `이 파일의 검수 변리사(reviewedBy "${reviewer ?? ""}")가 서명 키에 설정된 변리사(MUSTIP_APPROVER_ALIAS=${signer.alias})와 다릅니다: 서명하지 않습니다 (reviewedBy is not MUSTIP_APPROVER_ALIAS)`;
}

export type CliArgs = { ok: true; slug: string; lang: Lang; rest: string[] } | { ok: false; reason: string };

/**
 * Arguments of `request`, `send`, `approve` and `revoke` (request's --no-pdf/--again are removed before).
 * The language is given ONLY as `--lang <ko|en|ja|zh>` (or `--lang=xx`), default ko; the first other
 * word is the slug and every word after it is `rest`: nothing for request and send, the 12-character code for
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
  if ((cmd === "request" || cmd === "send") && rest.length !== 0) return { ok: false, reason: `unexpected argument "${rest[0]}" (the language is given as --lang ${rest[0]})` };
  if (cmd === "approve" && rest.length !== 1) return { ok: false, reason: "approve needs exactly one confirmation code (the language is given as --lang xx)" };
  if (cmd === "revoke" && rest.length === 0) return { ok: false, reason: "no reason" };
  return { ok: true, slug, lang: lang ?? "ko", rest };
}

/**
 * null when the ledger parsed cleanly and has no integrity problem (duplicate signature, broken chain:
 * pass ledger.ts integrityProblems), otherwise the Korean refusal (any of them makes the file untrusted).
 */
export function ledgerUsable(errors: string[], integrity: string[] = []): string | null {
  const all = [...errors, ...integrity];
  return all.length === 0 ? null : `승인 기록(reviews/*.jsonl)에 오류가 있어 처리할 수 없습니다: ${all[0]}`;
}

// ---- `pnpm content:new` (authoring tool, pass 3b) ---------------------------------------------------
// A scaffold is ALWAYS `status: draft` and carries `[확인 필요: ...]` markers, so the gate can never publish
// it as generated. Nothing here touches the ledger, signatures or approvals. The attorney's checklist (not
// the advertising lint) decides compliance with the Patent Attorney Act art. 8-5.

export const NEW_USAGE = '사용법: pnpm content:new <slug> --title "<제목>" [--lang ko]   (slug: 영문 소문자·숫자·하이픈, 예: korea-patent-annual-fees)';
/** Days from today to the default `reviewDue` of a new draft. */
export const SCAFFOLD_REVIEW_DAYS = 90;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Longest slug `content:new` accepts (folder names and URLs stay short). */
export const SLUG_MAX = 64;
/** Windows reserved device names, with or without an extension (the slug pattern already forbids dots). */
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export type NewArgs = { ok: true; slug: string; title: string; lang: string } | { ok: false; reason: string };

/** Arguments of `content:new`: `<slug> --title <text> [--lang xx]` (`--title=text` works too). Korean messages. */
export function parseNewArgs(argv: readonly string[]): NewArgs {
  let title: string | undefined;
  let lang: string | undefined;
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const opt = /^(--title|--lang)(?:=([^]*))?$/.exec(a);
    if (opt) {
      const v = opt[2] !== undefined ? opt[2] : argv[++i];
      if (v === undefined) return { ok: false, reason: `${opt[1]} 뒤에 값이 필요합니다` };
      if (opt[1] === "--title") {
        if (title !== undefined) return { ok: false, reason: "--title을 두 번 적었습니다" };
        title = v;
      } else {
        if (lang !== undefined) return { ok: false, reason: "--lang을 두 번 적었습니다" };
        lang = v;
      }
    } else if (a.startsWith("-")) return { ok: false, reason: `알 수 없는 옵션입니다: ${a} (--title, --lang만 쓸 수 있습니다)` };
    else words.push(a);
  }
  if (words.length === 0) return { ok: false, reason: "slug가 없습니다" };
  if (words.length > 1) return { ok: false, reason: `여분의 인자가 있습니다: "${words[1]}" (언어는 --lang으로 적습니다; 제목은 --title "..."로 적고 공백이 있으면 따옴표로 묶으세요)` };
  if (title === undefined) return { ok: false, reason: "--title이 없습니다" };
  return { ok: true, slug: words[0], title, lang: lang ?? "ko" };
}

export type Scaffold = { ok: true; relPath: string; content: string } | { ok: false; reason: string };

/**
 * The text of a new Korean draft guide. Pure: the caller decides where to write it and never overwrites.
 * Frontmatter: draft, author firm (the public byline is the firm only), reviewedBy featured2 (internal record), reviewDue = today + 90 days, no lastVerified/datePublished/dateModified,
 * `sources: []`, `facts: []` with a commented example, a description with a marker, question headings with
 * answer-first placeholders and the closing general-information line. The markers keep it from ever publishing.
 */
export function scaffoldGuide(o: { slug: string; title: string; lang: string; today: string }): Scaffold {
  if (o.lang !== "ko") {
    return { ok: false, reason: `새 글은 한국어(ko) 원문만 만들 수 있습니다 (--lang ${o.lang}). 번역본은 한국어 원문을 쓴 뒤 \`pnpm content:translate-prep <slug> --lang ${o.lang}\`으로 만듭니다 (translate-prep)` };
  }
  if (!SLUG_PATTERN.test(o.slug)) return { ok: false, reason: `slug "${o.slug}"은(는) 쓸 수 없습니다: 영문 소문자·숫자를 하이픈 하나로 이은 형태여야 합니다 (예: korea-patent-annual-fees)` };
  if (o.slug.length > SLUG_MAX) return { ok: false, reason: `slug가 너무 깁니다 (${o.slug.length}자): ${SLUG_MAX}자 이하로 줄이세요` };
  if (WINDOWS_DEVICE.test(o.slug)) return { ok: false, reason: `slug "${o.slug}"은(는) Windows의 장치 이름(con, prn, aux, nul, com1~9, lpt1~9)이라 폴더 이름으로 쓸 수 없습니다` };
  const title = o.title.trim();
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(title)) return { ok: false, reason: "제목에 줄바꿈이나 보이지 않는 제어 문자가 있습니다" };
  const len = [...title].length;
  if (len < 5 || len > 110) return { ok: false, reason: `제목은 5자 이상 110자 이하여야 합니다 (지금 ${len}자)` };
  const reviewDue = addDays(o.today, SCAFFOLD_REVIEW_DAYS);
  const content = `---
title: ${JSON.stringify(title)}
description: ${JSON.stringify("[확인 필요: 설명 문장] 검색 결과에 보일 요약 문장을 여기에 쓰세요.")}
status: draft
# author: 공개 페이지의 작성자 표시는 사무소(firm)뿐입니다. reviewedBy: 검수 변리사(내부 기록, 공개되지 않음).
author: firm
reviewedBy: featured2
reviewDue: ${reviewDue}
# lastVerified, datePublished, dateModified: 출처를 확인하고 변리사 검수를 마친 뒤에 채웁니다 (지금은 비워 둡니다).
# 출처(sources)는 공식 사이트(국가법령정보센터, 지식재산처, 특허로 등)만 씁니다. 예:
#   - label: 국가법령정보센터 특허법 제79조
#     url: https://www.law.go.kr/법령/특허법/제79조
sources: []
# 본문의 숫자, 날짜, 조문, 법적 효과마다 사실(fact) 한 건이 필요합니다. 예 (verified는 AI가 true로 바꾸지 않습니다):
#  - id: f01
#    claim: 특허법 제79조제1항에 따라 ... 한다
#    source: https://www.law.go.kr/법령/특허법/제79조
#    verified: false
#    effectiveFrom: 2026-01-01   # 규정이 바뀌는 경우에만 (effectiveUntil도 같은 방식)
facts: []
---
## 이 글은 어떤 질문에 답하나요?

[확인 필요: 답을 한 문장으로]

## 기한이나 요건은 어떻게 되나요?

[확인 필요: 답을 한 문장으로]

## 확인하지 못한 부분은 무엇인가요?

[확인 필요: 답을 한 문장으로]

일반 정보입니다. 개별 사안의 판단이 아니며, 구체적인 사정은 변리사와 상의하세요. 기준일 [확인 필요: 기준일]
`;
  return { ok: true, relPath: `${o.slug}/ko.md`, content };
}

// ---- `pnpm content:translate-prep` (authoring tool, pass 3b) -----------------------------------------

export const PREP_USAGE = "사용법: pnpm content:translate-prep <slug> --lang en|ja|zh   (언어는 반드시 --lang으로 적습니다)";

export type PrepArgs = { ok: true; slug: string; lang: "en" | "ja" | "zh" } | { ok: false; reason: string };

/** Arguments of `content:translate-prep`: `<slug> --lang en|ja|zh` (`--lang=xx` works too). No default language; Korean messages. */
export function parseTranslatePrepArgs(argv: readonly string[]): PrepArgs {
  let lang: string | undefined;
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--lang" || a.startsWith("--lang=")) {
      const v = a === "--lang" ? argv[++i] : a.slice("--lang=".length);
      if (lang !== undefined) return { ok: false, reason: "--lang을 두 번 적었습니다" };
      if (v === undefined) return { ok: false, reason: "--lang 뒤에 언어(en, ja, zh)가 필요합니다" };
      lang = v;
    } else if (a.startsWith("-")) return { ok: false, reason: `알 수 없는 옵션입니다: ${a} (--lang만 쓸 수 있습니다)` };
    else words.push(a);
  }
  if (words.length === 0) return { ok: false, reason: "slug가 없습니다" };
  if (words.length > 1) return { ok: false, reason: `여분의 인자가 있습니다: "${words[1]}" (언어는 --lang ${words[1]} 처럼 --lang으로만 적습니다)` };
  if (!SLUG_PATTERN.test(words[0])) return { ok: false, reason: `slug "${words[0]}"은(는) 쓸 수 없습니다: 영문 소문자·숫자를 하이픈 하나로 이은 형태여야 합니다` };
  if (lang === undefined) return { ok: false, reason: "--lang이 없습니다: en, ja, zh 중 하나를 적으세요" };
  if (lang === "ko") return { ok: false, reason: "ko는 원문 언어입니다: 번역본은 en, ja, zh만 만들 수 있습니다 (새 한국어 글은 pnpm content:new)" };
  if (lang !== "en" && lang !== "ja" && lang !== "zh") return { ok: false, reason: `--lang "${lang}"은(는) 쓸 수 없습니다: en, ja, zh 중 하나여야 합니다` };
  return { ok: true, slug: words[0], lang };
}
