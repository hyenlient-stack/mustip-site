# Content pipeline, first pass: the gate, hash-bound approval, locks and corrections

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make "nothing unverified is public" true in code: one gate, approval bound to a content hash, locks that catch changed numbers and units, a lint that catches advertising claims, and corrected draft guides.

**Architecture:** `lib/content/gate.ts` becomes the only decider (site, sitemap, footer, CLI, tests). Approval is an append-only ledger line `content/reviews/<slug>.jsonl` bound to a canonical hash; only a human typing in a terminal can add `approved`. Text rules move into `lib/content/rules.ts` and `lib/content/quantities.ts` and run inside the gate. `scripts/content/check.ts` only reports the gate's result.

**Tech Stack:** TypeScript on Node 24 (type stripping, `.ts` import extensions), zod 4, Playwright test runner for unit and e2e, Next.js 15, react-markdown 10.

**Spec:** `docs/superpowers/specs/2026-12-31-automation-pipeline-design.md` (v2). Also read `docs/superpowers/specs/2026-12-30-content-system-design.md` and the existing code in `lib/content/`, `scripts/content/`, `e2e/content.spec.ts`.

## Global Constraints
- **No commits, no pushes, no deploys, no Telegram sends** in this plan. Leave all changes uncommitted; the owner approves those separately.
- Code runs in two places: Windows (Node 26) and Vercel Linux (Node 24). Files import each other with explicit `.ts` extensions and no path aliases inside `lib/content/` and `scripts/content/` (the scripts run under plain Node).
- Dates are `YYYY-MM-DD`; "today" is the KST date. Use `todayKST()` everywhere, never `new Date()` for a rule decision.
- A published page needs both `status: published` (the owner's intent) and a valid approval for that language file's current hash. `verified` flags on facts no longer gate anything; they are excluded from the hash.
- The three real guides under `content/guides/` stay `status: draft` and must stay non-public.
- Tests never read `content/`; they use the fixture folder `e2e/fixtures/content` through `CONTENT_DIR`. In production (`VERCEL` set or `NODE_ENV=production`) `CONTENT_DIR` is ignored.
- Korean Patent Attorney Act art. 8-5 applies to everything written. The lint is a tripwire; the attorney's checklist is the control, and code comments must say so.
- Run `pnpm exec tsc --noEmit`, `pnpm lint` and the relevant tests after every task. Do not run `next build` while a dev server is running.

## Review Focus
Failure modes the spec implies but no obvious task test covers; each is pinned by a test in the task named in brackets.
1. A translation whose table values are swapped, whose unit changes ("4 months" to "4 years") or whose full-width digits differ must fail. [Task 3]
2. Editing a verified, approved guide in any hashed field (title, description, a fact claim, a source, reviewer) must take it offline at the next evaluation. [Task 4, 5]
3. A guide approved earlier must not come back when its text is reverted to an old hash after a `revoked` or newer event. [Task 4]
4. A fact whose `effectiveUntil` has passed, or whose `effectiveFrom` is still in the future, blocks the page (the 2027-03-16 patent restoration change). [Task 6]
5. A ledger line written without a terminal, or not matching a prior `requested` event, must not count. [Task 4, 7]

---

## File structure
| File | Responsibility |
|---|---|
| `lib/content/kst.ts` (new) | `todayKST()` |
| `lib/content/schema.ts` (modify) | Strict frontmatter: real dates, https URLs, unique fact ids, effective dates, attorney key pattern |
| `lib/content/load.ts` (modify) | File I/O only: `loadGuides`, `loadGlossary`, `loadLedger`, `knownAttorneyKeys`, `contentRoot` with production guard |
| `lib/content/rules.ts` (new, replaces most of `text.ts`) | Date style, markers, numerals style, advertising lint with waivers, glossary, URL extraction |
| `lib/content/quantities.ts` (new) | `(number, unit)` extraction, master-versus-translation comparison, unsourced-number check |
| `lib/content/canon.ts` (new) | `contentHash(entry)` |
| `lib/content/ledger.ts` (new) | Event schema, `approvalState(events, hash, today)`, `appendEvent` |
| `lib/content/gate.ts` (new) | `evaluate`, `publishedGuides`, `getPublishedGuide`, `publishedLangs`, `manifest` |
| `lib/content/text.ts` (shrink) | Keep only `splitFrontmatter`; everything else moves |
| `scripts/content/check.ts`, `manifest.ts`, `pack.ts` (modify), `cli.ts` (new) | Reporter, manifest, pack with hash, `request`/`approve`/`revoke` |
| `app/[locale]/guides/**`, `components/markdown.tsx`, `components/footer.tsx` (modify) | Use the gate, label translations honestly, `dynamicParams = false`, `singleTilde: false` |
| `content/guides/*/ko.md` (modify) | Corrections from the independent fact check |
| `CLAUDE.md`, `docs/ops/correction-runbook.md` (new) | Hard rules and the phone-usable withdrawal procedure |
| `e2e/content.spec.ts`, `e2e/content-rules.spec.ts` (new), fixtures (modify) | Tests that fail when each guarantee breaks |

---

### Task 1: Foundations (KST date, strict schema, safe loader)

**Files:** Create `lib/content/kst.ts`; modify `lib/content/schema.ts`, `lib/content/load.ts`; test `e2e/content-rules.spec.ts` (new file, no browser).

**Interfaces:**
- Produces: `todayKST(now?: Date): string` (`YYYY-MM-DD`, Asia/Seoul); `frontmatterSchema` now `.strict()`; `Fact` gains optional `effectiveFrom`, `effectiveUntil` (dates), `verified` becomes optional (default false); frontmatter gains `reviewDue` (required for publishing, checked by the gate) and `translation.fromHash` (replaces `masterHash`); `loadGuides(): {entries, errors}` unchanged in shape; `knownAttorneyKeys(): Set<string>` (keys `featuredN` whose `featuredNName` exists in `messages/ko.json`); `contentRoot()` ignores `CONTENT_DIR` when `process.env.VERCEL` or `NODE_ENV === "production"`; `loadLedger(slug, lang)` is added in Task 4.

- [ ] **Step 1: Write failing tests** in `e2e/content-rules.spec.ts` (import with `.ts` extensions, `import { test, expect } from "@playwright/test"`): `todayKST` returns the KST date at `2026-12-31T16:00:00Z` (`"2027-01-01"`) and at `2026-12-31T14:59:00Z` (`"2026-12-31"`); schema rejects `dateModified: "2001-13-45"`, `lastVerified` later than today, `dateModified` before `datePublished`, `author: "featured0"` (pattern is `featured[1-9]\d*` and the key must be in `knownAttorneyKeys()`, checked in the gate in Task 5, so here only the pattern), an `http://` or `javascript:` source URL, duplicate fact ids, an unknown frontmatter key (typo `reviewdue`); `contentRoot()` returns `./content` when `VERCEL=1` even if `CONTENT_DIR` is set.
- [ ] **Step 2: Run** `pnpm exec playwright test e2e/content-rules.spec.ts` (needs no server; if Playwright starts the dev server, stop it first, `webServer.reuseExistingServer` is true). Expected: FAIL.
- [ ] **Step 3: Implement** `todayKST` with `Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Seoul"})`; add `.superRefine` date-order and real-date checks in `schema.ts` (use `Date.UTC` round-trip to reject `2001-13-45`; "future" checks need a `today`, so export `checkDates(fm, today): string[]` used by the gate instead of the schema); make the object strict; https-only URL refinement; unique fact ids refinement; production guard in `contentRoot`.
- [ ] **Step 4: Run** the same test, `pnpm exec tsc --noEmit`, `pnpm lint`. Expected: all pass. Fix any import of the removed `masterHash` field in the repo (compile errors tell you where; they are resolved fully in Task 4 and 5, so for now keep a temporary alias and note it).

### Task 2: Text rules (`rules.ts`)

**Files:** Create `lib/content/rules.ts`; shrink `lib/content/text.ts` to `splitFrontmatter` only; test `e2e/content-rules.spec.ts`.

**Interfaces:**
- Produces: `stripForLint(md: string): string` (removes emphasis markers `** __ * _ ~~` and link syntax but keeps link labels, keeps code fences and inline code text, keeps image alt text, NFKC-normalises); `dateStyleProblems(text): string[]`; `placeholderProblems(text): string[]`; `numeralStyleProblems(text, lang): string[]`; `adProblems(text, lang, options?): {rule: string; excerpt: string}[]` where a line containing `<!-- allow-ad: <reason> -->` is skipped and reported by `waivers(text): {line: number; reason: string}[]`; `glossaryProblems(masterBody, body, lang, glossary): string[]`; `urlsIn(text): string[]`.
- Consumes: `GlossaryEntry` type from `lib/content/load.ts`.

- [ ] **Step 1: Write failing tests.** Table-driven. Must be caught (each returns ≥1 problem): ko `승소율이 높은 사무소`, `등록을 보장합니다`, `대한민국 최고 특허사무소`, `국내 **최고**의 변리사`, `타 사무소보다 저렴합니다`, `등록되지 않으면 전액 환불`, `No.1 특허법인`, `성공률 99%`; en `99% of our applications are granted`, `top-ranked firm`, `no win, no fee`, `cheaper than other firms`, `unlike other law firms`, `we guarantee registration`; ja `業界トップクラス`, `全額返金`, `１００％登録`; zh `业界第一`, `授权率高达98%`, `包过`, `保證註冊`. Must NOT be flagged: ko `수수료의 100%를 감면받습니다`, `최고의 효력`(催告), ko `최대 8개월까지 연장할 수 있습니다`; en `Filing does not guarantee registration.`, `top IP offices`; ja `結果を保証するものではありません`; zh `保证金`. A flagged line with a waiver comment passes and appears in `waivers`. Dates: `2026. 12. 31.`, `2026/12/31`, `12/31/2026`, `31 December 2026`, `July 2025`, `2027년부터`, `令和8年`, full-width `３月１６日` are flagged; `2027-01-01` is not. Markers: `[확인필요]`, `(확인 필요)`, `[검토 필요]`, `[要確認]`, `TODO: check`, `[citation needed]` flagged. Numerals: ko `삼십일 일`, `오만 원`, ja `三か月`, zh `四个月`, en `five months` flagged as "use Arabic digits"; ordinary words like `일반`, `一般`, `一括` not flagged. Glossary: whole-term match, an emptied `terms` list is fine, a term missing a language does not throw (it reports), `연차 등록료` (with a space) is detected, one occurrence of the house term in a negation ("not an annuity") still satisfies only if the Korean source term appears the same number of times, per block (keep it simple: count of Korean term occurrences must be less than or equal to count of house-term occurrences).
- [ ] **Step 2: Run** the spec. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the functions above in `rules.ts`. Pattern sets are per language and written as arrays of `{rule, re}`; keep rule ids stable (`AD-RATE`, `AD-SUPERLATIVE`, `AD-GUARANTEE`, `AD-PRICE`, `AD-COMPARE`, `AD-EXPECT`). A header comment states: tripwire only, the attorney checklist is the control.
- [ ] **Step 4: Run** tests, `tsc`, `lint`. Expected: pass. Update imports in `scripts/content/check.ts` and `lib/content/load.ts` only as far as needed to compile; the gate rewrite (Task 5) finishes it.

### Task 3: Quantity lock (`quantities.ts`)

**Files:** Create `lib/content/quantities.ts`; test `e2e/content-rules.spec.ts`.

**Interfaces:**
- Produces: `type Quantity = {value: string; unit: Unit; raw: string}` with `Unit = "month"|"year"|"day"|"krw"|"percent"|"claim"|"class"|"time"|"article"|"ratio"|"count"|"none"`; `extractQuantities(text: string): Quantity[]` (NFKC first so `９９` is 99; includes code fences and inline code; ranges like `4~6` yield two quantities; `1,000,000` is `1000000`; `100만원` is not accepted: flagged by Task 2's style rule); `compareToMaster(masterBody: string, body: string): {ok: boolean; problems: string[]}`; `unsourcedQuantities(body: string, claims: string[]): string[]`.
- Unit map (fixed): month = 개월, month(s), か月, ヶ月, 个月, 個月; year = 년(차), year(s), 年(目); day = 일, day(s), 日; krw = 원, KRW, won, 円(only after ₩ context is not assumed, treat 원/KRW/won/ウォン/韩元/韓国ウォン as krw); percent = %, percent, パーセント, 百分之; claim = 항, claim(s), 請求項, 权利要求; time = 회, time(s), 回, 次; article = 조, Article; ratio = 배, ×, 倍; class = 류, class(es), 類, 类.

- [ ] **Step 1: Write failing tests.** (a) identical Korean and English fee tables pass; (b) the same two tables with the 4~6 and 7~9 rows' amounts swapped in English fail with a problem naming the row; (c) `4개월` versus `4 years` fails; `1개월` versus `1 day` fails; (d) prose `five months` fails (style) while a table cell still has 4; (e) `2027-01-02` versus `2027-02-01` fails (compare dates as ordered tuples); (f) full-width `９９일` equals `99일`; (g) a number inside a code fence is extracted; (h) `3만 원` is flagged by the style rule, not parsed; (i) `제81조의3제1항` and `Article 81-3(1)` are treated as the same references (numbers 81, 3, 1 with unit `article`/`none` matching by value only for article references); (j) reordering words inside one prose sentence (`36,000원에 10개 곱하기 20,000원` versus `10 × KRW 20,000 plus KRW 36,000`) passes because prose blocks are compared as multisets; (k) `unsourcedQuantities`: a fact "청구항 10개, 4년차 36,000원" covers `10개`?? no: units differ, so a body `10%` is reported as unsourced because only `10 claim` is sourced.
- [ ] **Step 2: Run** to see failures. **Step 3: Implement.** Split a body into blocks by blank lines; a Markdown table row is split into cells; compare table rows cell by cell in order (a row count or cell count mismatch is a problem), compare prose blocks as multisets of `(value, unit)`. Where a unit cannot be recognised use `none` and compare value only. **Step 4: Run** tests, `tsc`, `lint`.

### Task 4: Canonical hash and the approval ledger

**Files:** Create `lib/content/canon.ts`, `lib/content/ledger.ts`; modify `lib/content/load.ts` (add `loadLedger`); test `e2e/content-rules.spec.ts`.

**Interfaces:**
- Produces: `contentHash(e: GuideEntry, glossaryVersion: number): string` (sha256 hex, 64 chars) over NFC title, description, body (CRLF to LF, trailing whitespace trimmed per line, ends with one newline), fact claims and sources (not `verified`), source labels and URLs, `author`, `reviewedBy`, `reviewDue`, each fact's `effectiveFrom` and `effectiveUntil`, `glossaryVersion`, and for translations `translation.fromHash`; the JSON of this object is key-sorted. `type LedgerEvent = {at: string; event: "requested"|"approved"|"corrections"|"rejected"|"revoked"; slug: string; lang: Lang; hash: string; packHash?: string; asOf: string; expires?: string; by: string; ref?: string; note?: string; sig?: string}`; `parseLedger(text: string): {events: LedgerEvent[]; errors: string[]}` (one JSON object per line); `approvalState(events: LedgerEvent[], hash: string, today: string): {approved: boolean; reason: string}`; `appendEvent(root: string, ev: LedgerEvent): void`; `loadLedger(slug: string, lang: Lang): LedgerEvent[]` in `load.ts` reads `content/reviews/<slug>.jsonl` and filters by lang.
- Rules for `approvalState`: consider only events with this `hash`, in file order; the **last** event decides: `approved` counts only if an earlier `requested` with the same hash and a `packHash` exists and `expires` (if present) is not before `today`; `revoked`, `rejected`, `corrections` make it false; an unparsable line makes the whole file untrusted (approved false, reason names the line).

- [ ] **Step 1: Write failing tests.** Hash is identical for CRLF vs LF, for trailing spaces, and when only `verified` flags change; differs when changing the title, description, a fact claim, a source URL, `reviewedBy`, `reviewDue`, an `effectiveUntil`, or the glossary version. `approvalState`: `requested` then `approved` for hash H is true; `approved` without a `requested` is false; `approved` then `revoked` is false; `approved(H1)`, text changes to H2 (state for H2 false), text reverts to H1 then state is true again only if no `revoked` for H1 exists (state for H1 after a `revoked` event stays false even though a stale `approved` line precedes it); expired `approved` is false; a garbage line makes it untrusted.
- [ ] **Step 2: Run** (fail). **Step 3: Implement** both modules. **Step 4: Run** tests, `tsc`, `lint`.

### Task 5: One gate (`gate.ts`) and its callers

**Files:** Create `lib/content/gate.ts`; modify `lib/content/load.ts` (remove `publishProblems`, `publishedGuides`, `getPublishedGuide`, `publishedLangs`, `manifest`), `scripts/content/check.ts`, `scripts/content/manifest.ts`, `app/[locale]/guides/page.tsx`, `app/[locale]/guides/[slug]/page.tsx`, `components/footer.tsx`, `next-sitemap.config.js` (only if imports change); test `e2e/content.spec.ts` (update) and `e2e/content-rules.spec.ts`.

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `evaluate(e: GuideEntry, ctx: {today: string; entries: GuideEntry[]; glossary: Glossary; attorneys: Set<string>; events: (slug: string, lang: Lang) => LedgerEvent[]; hold: boolean}): {state: "draft"|"in_review"|"approved"|"published"|"stale"|"due"|"withdrawn"; blockers: string[]; hash: string}`; `publishedGuides(lang?: Lang, today?: string): GuideEntry[]`; `getPublishedGuide(slug, lang)`; `publishedLangs(slug): Lang[]`; `manifest(): {slug; lang; dateModified}[]`.
- Gate rules (all must hold to be `published`): not on hold (`content/HOLD` exists or `CONTENT_HOLD=1`); `status: published`; schema valid and `checkDates` clean; `author` and `reviewedBy` in `attorneys`; `reviewDue` present and not before `today`; at least one source; `lastVerified`, `datePublished`, `dateModified` present; every fact: `effectiveFrom` not after `today`, `effectiveUntil` (if set) not before `today`; Korean body: no placeholder markers, no date/numeral style problems, no ad problems (title, description, body, source labels), every quantity covered by a fact; translations: master is `published`-evaluable, `translation.fromHash` equals the master's current `contentHash`, `compareToMaster` ok, glossary problems none, glossary `reviewed`; approval: `approvalState(events, hash, today).approved`. Title and description get the same date, marker, numeral and ad checks and the quantity check against fact claims (Korean) or master (translations).
- `check.ts` prints, per file, `PUBLISHED`, `DRAFT`, or `WITHDRAWN: <blockers>`, and exits 1 only when a file is malformed or when run with `--strict` and a `status: published` file has blockers. Default (prebuild) policy: withdrawn pages are listed loudly and the build continues.

- [ ] **Step 1: Write failing tests** (update `e2e/content.spec.ts`; fixtures get `reviewDue: 2027-06-30`, `effectiveFrom`, and a ledger `e2e/fixtures/content/reviews/sample-fixture.jsonl` produced by a helper `e2e/fixtures/regen-ledger.ts` that uses `appendEvent`, run once in this step): gate publishes `ko` and `en` fixtures; changing any hashed field in a temp copy withdraws it (loop over title, description, fact claim, source, reviewer); `revoked` withdraws; a missing ledger withdraws; `CONTENT_HOLD=1` publishes nothing; `reviewDue` in the past withdraws; a fact with `effectiveUntil` yesterday withdraws; a nonexistent reviewer key withdraws; translation with a stale `fromHash` withdraws; unreviewed glossary withdraws translations only; each blocker string is asserted. Keep the existing page-level tests green.
- [ ] **Step 2: Run** to see them fail. **Step 3: Implement** `gate.ts`; make every caller use it; delete the dead code in `load.ts` and `text.ts`. `check.ts` stays a thin reporter. **Step 4: Run** `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm content:check`, the two spec files, then the whole `pnpm test:e2e`. Expected: all pass.

### Task 6: Pages tell the truth about translations; rendering fixes

**Files:** Modify `app/[locale]/guides/[slug]/page.tsx`, `app/[locale]/guides/page.tsx`, `lib/structured-data.ts`, `messages/{ko,en,ja,zh}.json` (new keys `translationReviewedNote` and `reviewedOn`), `components/markdown.tsx`; test `e2e/content.spec.ts`.

**Interfaces:** Consumes `evaluate`, `getPublishedGuide`, `publishedLangs` from Task 5. Produces: translated pages show "Korean original reviewed by NAME on DATE" using the master's `reviewedBy` and `lastVerified`, never "reviewed by" for the translation; no `reviewedBy`/`lastReviewed` property on a translation's `WebPage` (use the master's person in the visible note only); `export const dynamicParams = false` in the guide page and no redirect branch (an unknown language or slug is a 404; the language-switcher notice is a second-pass item); `remarkGfm` configured with `singleTilde: false`.

- [ ] **Step 1: Write failing tests.** `4~6년차는 매년 36,000원, 13~25년차는 324,000원` renders with no `<del>` and the visible text contains `4~6년차`; `/en/guides/sample-fixture` contains the note with the master's attorney name and date and does not contain the string `Reviewed by` outside that note; its JSON-LD `WebPage` has no `reviewedBy`; `/ja/guides/sample-fixture` returns 404 (no redirect).
- [ ] **Step 2 to 4:** run (fail), implement, run `tsc`, `lint`, the content spec. Expected: pass.

### Task 7: `content` CLI (request, approve, revoke) and the pack

**Files:** Create `scripts/content/cli.ts`; modify `scripts/content/pack.ts`, `package.json` (`"content": "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/content/cli.ts"`); test `e2e/content.spec.ts`.

**Interfaces:** Consumes `contentHash`, `appendEvent`, `evaluate`. Produces: `pnpm content request <slug> [lang]` (builds the pack, prints the 8-character hash, records a `requested` event with `hash` and `packHash = sha256(pack html)`, `by: "system"`); `pnpm content approve <slug> [lang] <hash8>` which **refuses unless `process.stdin.isTTY && process.stdout.isTTY`**, refuses unless the current hash starts with `<hash8>` and a matching `requested` event exists, asks for the attorney alias (must be the item's `reviewedBy`) and the `asOf` date (default today KST), writes `approved` with `expires` six months out; `pnpm content revoke <slug> [lang] <reason>` writes `revoked`; the pack prints the full hash in a footer on every page and shows every hashed field (title, description, source labels, facts, author and reviewer).

- [ ] **Step 1: Write failing tests** (spawn the CLI with `child_process.spawnSync`, which has no TTY): `approve` exits non-zero with a message containing `terminal`; `approve` with a wrong hash prefix exits non-zero; `request` on a fixture copy writes a `requested` line whose hash equals `contentHash`; the generated pack HTML contains the full hash and the source labels; editing the fixture after `request` and then calling `approve` with the old prefix fails.
- [ ] **Step 2 to 4:** run (fail), implement, run tests. For the TTY path, add a note in the test file that it is verified manually in Task 10 because Playwright cannot allocate a TTY.

### Task 8: Corrections to the three draft guides

**Files:** Modify `content/guides/korea-patent-annual-fees/ko.md`, `korea-patent-office-action/ko.md`, `korea-trademark-office-action/ko.md`.

**Spec:** The independent fact check (agent report, 2026-12-31) and the primary texts saved in `C:\Users\hyenl\AppData\Local\Temp\claude\s\478441888941\scratchpad\` (`patent_act.txt`, `law1.txt`, `fee_rules.txt`, `tm_act.txt`, `tm_rules.txt`, `fee_page.txt`, `reviewD\pa_2027.txt`, `reviewD\k208.txt`; helper `art.py`). Every sentence that gives a number, date, article or legal effect must be supported by a fact in the same file; remove sentences that cannot be supported.

- [ ] **Step 1: Annual fees.** Replace the 2027 section with the text of amended 특허법 제81조의3 (법률 제21955호): restoration within 1 year from the later of the end of the 추가납부기간 or 보전기간, unless the failure was intentional; the "정당한 사유 2개월" route and the "3개월 2배 납부" route end; applies to cases whose periods expire on or after 2027-03-16 (부칙 제2조); fee = the patent fee plus 1,000,000 won (징수규칙 제6조①, effective 2027-03-16). State the current rules as in force until 2027-03-15 and mark them with `effectiveUntil: 2027-03-15` on their facts, and the new ones with `effectiveFrom: 2027-03-16`. Resolve the due-date marker with the KIPO page example (설정등록일 2015-02-04 gives the 4th-year due date 2018-02-04; add it as a fact with the KIPO source `menuCd=SCD0200208`). Fix f08 to "명하여야 한다" and say the surcharge percentage applies to "해당 특허료". Fix the current-restoration bullets: both routes apply after the right has lapsed; ① (정당한 사유) for applicant or holder, ③ (3 months, double fee) for the holder only. Drop "청년과 고령자" or add a sourced fact.
- [ ] **Step 2: Patent office action.** Add: 심사사무취급규정 제23조 (extensions are 1 month each; up to 4 months past the original expiry they are approved on receipt; beyond that the applicant must give reasons and the examiner decides) with its source; the retitle "응답기간 4개월 이내"; no 절차계속 provision exists in the Patent Act for this deadline (remedies come after refusal); 분할출원 may defer examination under the 2025-07-11 amendment (시행규칙 제40조의3③ lists only 분리출원, 변경출원, 정당한 권리자의 출원 as excluded); add 제47조①3호 (reexamination) and the 분리출원 exclusion in 제67조의2. Remove the sentence "연장 횟수의 상한이 적혀 있지 않습니다" or add the practice limit next to it.
- [ ] **Step 3: Trademark office action.** Delete the "왜 많을까요" framing and state only the rule; add "(도서ㆍ벽지 등 교통이 불편한 지역에 있는 자에 한함)" to the 시행규칙 제7조 extra extension; consent: "선출원 상표권자" becomes "선출원인", and replace "거절이유를 피할 수 있습니다" with "제34조제1항제7호와 제35조제1항의 거절이유는 적용되지 않습니다"; priority examination: "우선심사 대상(제53조제2항)에 해당하면 신청할 수 있습니다"; attribute 11.9개월 to the KIPO FAQ; add the 재심사 fee add-ons (5만2천원 per added class, 2천원 per item over 10); remove "이 기회까지 놓치면 심사관은 거절결정을 할 수 있습니다" or cite 제54조 ("하여야 한다").
- [ ] **Step 4: All three.** Add a one-line "일반 정보이며 개별 사건은 통지서와 등록원부를 기준으로 확인하세요. 기준일 2026-12-31." closing line with a matching fact; set `reviewDue: 2027-03-01` (before the 2027-03-16 change) and keep `status: draft`; no `[확인 필요]` marker may remain except where the fact check could not resolve it (trademark 4회 근거 and 4개월 초과 가능 여부), and each remaining marker names exactly what is open.
- [ ] **Step 5: Verify.** `pnpm content:check` shows only warnings for markers, zero failures. Dispatch one fresh reviewer (model `fable`, read-only) with the three files, the primary texts and no hints about what was wrong, to re-check every fact and sentence; address its findings.

### Task 9: Rules for AIs and the withdrawal runbook

**Files:** Create `CLAUDE.md`, `docs/ops/correction-runbook.md`; modify `README.md` (replace the create-next-app text with a short project description and the commands).

- [ ] **Step 1: `CLAUDE.md`** (under 80 lines): project one-liner; the hard rules (an AI drafts, checks, packs and sends; it never writes `approved`, never sets `verified`, never changes `status: published`, never runs `pnpm content approve`; unattended workers hold no push or deploy credential; no commits or pushes without the owner's instruction in this session; never print tokens; official APIs only; no `next build` while a dev server runs); the content conventions (Korean is the master, dates `YYYY-MM-DD`, Arabic digits, house units, answer-first question headings, every number backed by a fact, never use testimonials, results, rankings, comparisons or word-count targets); where things are (`lib/content/gate.ts` decides, `content/reviews/` ledger, `pnpm content:check`, `pnpm content request|approve|revoke`); and that SEO plugin advice on testimonials, outcomes, USPs and comparisons is overridden by art. 8-5.
- [ ] **Step 2: Runbook** (one page, phone-usable): withdraw everything (create `content/HOLD` by GitHub web UI edit, or set `CONTENT_HOLD=1` in Vercel settings, then Redeploy); roll back a deploy in Vercel; revoke one guide (`pnpm content revoke`); delete an Instagram post; request removal from Google and Naver; who to inform.
- [ ] **Step 3: Verify** the file renders, `README.md` commands exist in `package.json`.

### Task 10: Whole-pass verification and independent review

- [ ] **Step 1: Fresh evidence.** Run and read the full output of: `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm content:check` (real content: three drafts, zero failures), `CONTENT_DIR=e2e/fixtures/content pnpm content:check --strict` expecting only the deliberately stale `ja` fixture to fail, `pnpm test:e2e` (all pass, count them), and `NEXT_PUBLIC_SITE_URL=https://www.mustip.co.kr pnpm build` with no dev server running (expect exit 0, sitemap 24 URLs, no guide pages).
- [ ] **Step 2: Red-green proof.** For five guarantees (hash edit withdraws, revoke withdraws, swapped table cell fails, ad phrase fails, `approve` without a terminal refuses) temporarily break the code that enforces it, run its test and confirm it fails, then restore. Record the five outcomes in the report.
- [ ] **Step 3: Manual TTY check.** Ask the owner to run `pnpm content request korea-patent-annual-fees` is NOT required; instead run `pnpm content approve` through a pseudo-terminal only on a temp copy of the fixtures to confirm the happy path; do not create ledger lines in the real `content/reviews/`.
- [ ] **Step 4: Independent re-attack.** Dispatch two fresh read-only reviewers on model `fable`: (a) the red-team brief from the first review (gate and linter bypass attempts) pointed at the new code, without telling them what was fixed; (b) a code review of the uncommitted diff using the superpowers `code-reviewer.md` template (base is `400b142` plus the working tree). Fix Critical and Important findings and re-run Step 1.
- [ ] **Step 5: Report** to the owner with the evidence; do not commit, push, send the review PDFs or touch Telegram.

---

## Self-review (done)
- **Spec coverage (v2 first pass list):** gate with all rules and KST today (Tasks 1, 5); canonical hash, minimal ledger, request-bound approve, revoked (Tasks 4, 7); number/unit lock with house rules (Tasks 2, 3); broader lint with waivers (Task 2); title, description and fact checks (Tasks 3, 5); translation labelling and inheritance (Task 6, Task 5 for `fromHash`); key and date validation (Tasks 1, 5); `reviewDue` and effective dates (Tasks 1, 5); `dynamicParams = false` and `CONTENT_DIR` in production (Tasks 1, 6); `singleTilde: false` (Task 6); `HOLD` (Task 5, runbook Task 9); minimal `CLAUDE.md` (Task 9); corrections to the three drafts (Task 8); tests for every guarantee (each task, red-green in Task 10). Not in this pass by design: signatures, second bot, daily rebuild hook, queue, source drift, derived content.
- **Type consistency:** `contentHash` takes `(entry, glossaryVersion)` in Tasks 4, 5 and 7; `approvalState(events, hash, today)` in Tasks 4 and 5; `evaluate` returns `hash` used by Task 7; `translation.fromHash` replaces `masterHash` in Tasks 1, 4 and 5 and in the fixtures.
- **Proportion:** the plan states interfaces, test names and values; bodies are left to the implementer.
