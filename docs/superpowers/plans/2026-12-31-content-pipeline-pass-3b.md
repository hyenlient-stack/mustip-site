# Content Pipeline Pass 3b (writing tools) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. No pushes, deploys, Telegram sends, Vercel/system changes. Owner approved the plan on 2026-12-31 ("추천해주는 대로 가자").

**Goal:** Make the next guides reproducible at the quality of the pilots: sourced facts, number-lock clean, advertising-law compliant, with machine-readable rules that override SEO plugin advice, plus tools for scaffolds, translations, fee tables and source re-checks.

**Architecture:** Authoring-time tools only. The gate, ledger, signatures and rendering are not changed except fact metadata (`quote`, `retrievedOn`) that joins the hash and is shown in the review pack. Generated files are always drafts.

**Spec:** docs/superpowers/specs/2026-12-31-automation-pipeline-design.md sections 4, 6, 7, 10; approved plan file C:\Users\hyenl\.claude\plans\cheeky-conjuring-minsky-of-75925580-904e-4e3f-b5c6-382c503f87b6.md (sections 1-5).

## Global Constraints
- Pass 1-3a guarantees and tests stay green (unit 345, full e2e 475, build exit 0 / 24 URLs).
- Tools never overwrite an existing file, never write outside `content/` (and `.brief.md` beside the translation file), never set `verified: true`, `status: published`, or write ledger events.
- New frontmatter fields are optional and backward compatible; existing guides and fixtures keep working unchanged (hash of files without the new fields is unchanged).
- No new dependencies. Explicit `.ts` import extensions inside `lib/content` and `scripts/content`.
- Advertising law (변리사법 제8조의5) binds templates and the skill text too: no testimonials, results, rankings, comparisons, superlatives, word-count targets.

## Review Focus
- A scaffold or translation skeleton must not be publishable as generated (drafts with blocking markers).
- `translate-prep` must list EVERY number/unit, table, link and glossary term of the master in the brief, in order.
- The fee generator's table must equal the current hand-written fee tables in the three guides (numbers and structure) and must refuse stale data (effective dates).
- Adding `quote`/`retrievedOn` to the hash must not change the hash of any existing file without them.
- The skill text must state explicitly that SEO-plugin advice on testimonials, case results, USPs, comparisons and word counts is overridden.

---

### Task 1: Style guide, `write-guide` skill, `content:new` scaffold
**Files:** create `docs/content/style-guide.md`, `.claude/skills/write-guide/SKILL.md`, `scripts/content/new.ts`; modify `scripts/content/cli-lib.ts` (pure `scaffoldGuide(...)`), `package.json` (`content:new`), `CLAUDE.md`, `README.md`; tests in `e2e/content-rules.spec.ts` (`writing tools` group).
- Style guide per the approved plan section 1. Skill per section 1 (procedure, "AI does not" list, explicit override of SEO advice). Skill frontmatter: `name: write-guide`, `description:` one line that triggers on writing/drafting/translating a guide for the firm site.
- `content:new <slug> --title "..." [--lang ko]`: slug pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$`; refuses existing folder/file; writes `content/guides/<slug>/ko.md` (honours `CONTENT_DIR`) with `status: draft`, author/reviewedBy `featured2`, `reviewDue` = today(KST)+90 days, `lastVerified`/`datePublished`/`dateModified` omitted (the drafts' check prints them as missing), empty `sources`, one placeholder fact commented, 2-3 question headings with answer-first placeholders marked `[확인 필요: ...]` so it cannot publish; prints next steps. Returns nonzero with Korean messages on bad input.
- Tests: creates the expected file in a temp content root; refuses overwrite; invalid slug; the scaffold passes schema parse and `evaluateAll` reports it `draft`/never published even with `status` changed by hand while markers remain (blocker list contains the marker); the skill and style guide files exist and contain the override statement and the forbidden-items list (string assertions on key phrases so they cannot silently vanish).

### Task 2: Translation preparation `content translate-prep`
**Files:** create `scripts/content/translate-prep.ts` (+ pure functions in `scripts/content/cli-lib.ts` or `lib/content/translate-prep.ts`), `package.json` (`content:translate-prep`); tests.
- `translate-prep <slug> --lang en|ja|zh`: requires a Korean master that evaluates as `published` or at least loads; refuses if the target file exists. Writes `<slug>/<lang>.md` with frontmatter copied from the master (title/description marked `[번역 필요]`, same facts claims left in Korean? NO: facts/sources are copied verbatim (claims stay Korean; the master's facts back the numbers), `translation: { fromHash: <master hash>, checks: all false }`, `status: draft`), body = block skeleton: one `[번역 필요: <ko text of block>]`-style placeholder per block preserving block kinds (headings kept as headings with placeholder text, tables with header row and every cell value copied verbatim since numbers/units must match, lists). And `<slug>/<lang>.brief.md` (ignored by the loader; assert the loader ignores `*.brief.md`) with: number/unit list in order (from `extractQuantities`), link targets in order, table structure, glossary fixed renderings for this language (from `content/glossary.json`), rules reminder (Arabic digits, house units, no new claims, links identical), and the note that the translation is approved separately per language.
- Tests: skeleton has the master's block structure (count and kinds), all quantities present in the skeleton tables, refuses overwrite/invalid lang/missing master, the result is never published (marker blocker), the brief lists every quantity and link of the master and the glossary terms, the loader ignores `.brief.md`.

### Task 3: Fee table generator and fact `quote`/`retrievedOn`
**Files:** create `content/data/fees.json`, `scripts/content/fees.ts`, modify `lib/content/schema.ts`, `lib/content/canon.ts`, `lib/content/due.ts`, `scripts/content/pack-lib.ts`, `scripts/content/digest.ts`, `package.json` (`content:fees`); tests.
- `content/data/fees.json`: patent annual fees (year ranges, base fee, per-claim surcharge) and the surcharge rows currently hand-written in the three guides, each row with `source` URL, `effectiveFrom`, `effectiveUntil` (optional), `retrievedOn`. `pnpm content:fees <table-id> [--lang ko|en|ja|zh]` prints a Markdown table (headers per language from the file) to stdout; refuses a table whose effective dates do not cover today (KST) unless `--as-of`; prints the source line separately. It never edits guides.
- Fact fields: optional `quote` (<=300 chars) and `retrievedOn` (YYYY-MM-DD, not in the future); in the canonical hash ONLY when present (absent fields leave existing hashes unchanged: prove with a test that the hash of every existing fixture file is unchanged); shown in the pack's fact table; `content:digest` gets a section `재확인 필요` for facts whose `retrievedOn` is older than 90 days (published and drafts, labelled).
- Tests: generated tables equal the tables in the three real guides (parse both and compare rows/numbers; the real guides' tables stay as they are), stale data refused, `--as-of` works, hash unchanged for files without the fields and changed when added or edited, pack shows them, digest lists old `retrievedOn`.

### Task 4: Verification and independent review
- Evidence: tsc, lint, `PW_UNIT=1 ... content-rules.spec.ts`, `pnpm content:check` (3 drafts, 0 malformed), full `pnpm test:e2e`, production build last (port 3000 free; exit 0, 24 URLs, 0 guide URLs).
- Independent `fable` review (read-only, scoped): the skill/style guide text actually overrides SEO-plugin advice (simulate: read the skill and check that each banned item from the claude-seo plugin's typical advice is addressed), scaffold cannot be published as generated, translate-prep completeness, fee generator vs existing tables, hash compatibility, docs/CLAUDE.md accuracy. Fix Critical/Important; no further open-ended rounds.
- Update CLAUDE.md (<80 lines) and README; report; ask the owner before committing 3b (commit only, no push).
