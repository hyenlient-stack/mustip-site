# Content Pipeline Pass 2 (screen quality) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. No commits in this run (owner approves separately); snapshots replace commits (see `.superpowers/sdd/2026-12-31-content-pipeline-pass-2/`).

**Goal:** Make a published guide pleasant, accessible and trustworthy to read on a phone, on a desktop and on paper, without weakening anything the first pass locked.

**Architecture:** Presentation only. The gate, ledger, hash and lint (pass 1) are not touched except where a page needs data the gate already exposes. All changes live in `components/markdown.tsx`, the guide pages, `components/header.tsx`, `components/language-switcher.tsx`, `app/globals.css` (print + typography), messages, and `e2e/`.

**Spec:** `docs/superpowers/specs/2026-12-31-automation-pipeline-design.md` ("2nd pass (screen quality)": header and in-context links, print stylesheet, table accessibility and phone cue, table of contents and heading anchors, trust block, line length, tabular numerals, language-switcher notice, 410/tombstone and change log).

## Global Constraints
- Pass 1 guarantees stay intact: `pnpm content:check`, `PW_UNIT=1 ... content-rules.spec.ts` (246), `pnpm test:e2e` (321) must stay green; no `next build` while a dev server runs; scripts keep explicit `.ts` import extensions.
- Guides are server-rendered HTML (the HTML is the SEO/GEO surface): no content hidden behind client JS; headings keep a single `h1` (PageHero); the TOC and anchors work without JS.
- Four locales (ko/en/ja/zh): every new visible string is a message key in all four `messages/*.json` with natural wording.
- Reader-visible facts are only those the gate approved: the page may not show text that is not in the hash (no new hand-written claims on the page beyond UI labels).
- Accessibility: WCAG 2.2 AA targets: focus visible, name for every control, contrast per existing tokens (`text-ink-muted` on white etc.: do not use lighter), touch targets >= 44px for new controls (`hit-area` helper exists), reduced-motion respected.
- Advertising law (변리사법 제8조의5) applies to UI copy too: no superlatives or result claims in labels.

## Rulings (decided here; owner may overrule)
- **Tombstone / 410 / change log are NOT in this pass.** A withdrawn legal article needs wording the attorney must choose (what to say publicly about why it was withdrawn); static export also cannot return 410. Pass 2 keeps a plain 404 and shows `datePublished`/`dateModified`/`lastVerified` with `<time>`; the tombstone page and correction notice go to pass 3 together with the daily rebuild hook. Cost if wrong: withdrawn URLs 404 instead of showing a notice.
- **Language switcher on a guide page** disables languages that have no published translation (read from the page's own `<link rel="alternate" hreflang>` tags, which the gate already limits to published languages) and shows an inline note; it never navigates to a 404.
- **TOC** appears when a guide has 3 or more `h2` headings; below the byline, as a `<nav aria-label>` list of links, collapsed in a `<details>` on phones (open by default on `md` and above is not possible without JS: render `<details open>` on all sizes and let it be collapsed by the reader).
- **Header link** to guides appears only when at least one guide is published (same condition as the footer link).
- **No new dependencies** (axe is not installed): accessibility is checked with Playwright role/aria queries and the independent reviewer's manual audit.

## Review Focus
- A table wider than the phone viewport must scroll horizontally and say so, without the page itself scrolling sideways at 375 px.
- Korean/Japanese/Chinese headings must produce stable, unique anchor ids (duplicates get a numeric suffix) that survive in the TOC and in links.
- Printing a guide must not print navigation, the language switcher, the CTA or the TOC, and must show external link targets.
- A reader switching language on a guide that exists only in Korean must not land on a 404.
- Dates must be machine-readable (`<time datetime>`) and match what the gate approved.

---

### Task 1: Reading layout and tables (`components/markdown.tsx`, `app/globals.css`, guide page)
**Files:** modify `components/markdown.tsx`, `app/globals.css`, `app/[locale]/guides/[slug]/page.tsx`; test `e2e/content.spec.ts` (+ fixture additions if needed, re-run `e2e/fixtures/regen-ledger.ts`).
**Produces:** `headingId` stays exported; new `uniqueHeadingIds(markdown): {id, text, level}[]` in `lib/content/headings.ts` (pure; used by both the TOC and the heading components so ids match); `<Toc>` server component.
- Line length: article text column capped at about 65 characters of Korean/English (`max-w-prose`-class, test: computed width of a paragraph <= 46rem at 1280 px) while tables may use the full 3xl width.
- Tabular numerals: `font-variant-numeric: tabular-nums` on tables and on `.tabular` spans; numbers in tables right-aligned when the column is all numeric is NOT required (keep left alignment unless header says otherwise).
- Tables: wrapper `div role="region" aria-label="<nearest preceding heading or table label>" tabindex=0` with `overflow-x-auto`; a right-edge fade/scroll cue visible only while there is overflow (CSS-only scroll-driven shadow technique with `background-attachment: local, scroll`); `<caption>` is not available from Markdown: use the aria-label; `th scope="col"` (and `scope="row"` for the first-column header cell when the header cell of the first column is empty or the table has a row-header marker: keep simple: col only); `min-w` on the table remains; test at 375 px: page `scrollWidth <= clientWidth`, the table wrapper `scrollWidth > clientWidth` for the fixture table, and the wrapper is focusable and has an accessible name.
- Headings: `h2`/`h3` get ids from `uniqueHeadingIds` (duplicates suffixed `-2`), a visible-on-hover/focus anchor link (`#`) with an accessible name (`t("sectionLink", {title})`), `scroll-mt` matching the sticky header height.
- TOC: nav with links to h2 (and h3 nested) from the same function; test: 3 h2 fixture shows nav with 3 links whose hrefs resolve to existing ids; Korean heading ids are stable across renders; a fixture with two identical headings gets distinct ids.
**Tests (write first):** the five behaviours above, at 1280 px and 375 px viewports (Playwright `page.setViewportSize`).

### Task 2: Trust block, header link, language switcher notice
**Files:** modify guide page, `components/header.tsx`, `components/language-switcher.tsx`, `messages/*.json`; test `e2e/content.spec.ts`.
- Trust block: byline `dl` with `<time dateTime>` for last verified and published/modified dates; author/reviewer names link to the attorney's section of the attorneys page when an anchor exists (check `app/[locale]/attorneys/page.tsx`; if no anchor ids exist, link to `/attorneys`); translation note keeps its pass-1 wording; "lastVerified" label unchanged; JSON-LD unchanged.
- Header: add the guides link (label from `guides` namespace) to the primary navigation only when `publishedGuides().length > 0` (the header is a server/client mix: compute in the server layout part and pass a boolean prop; do not import `lib/content` in a client component).
- Language switcher on `/guides/<slug>`: read `link[rel=alternate][hreflang]` from `document.head` (client effect on pathname change), disable languages not listed (`aria-disabled`, not focus-trapped, with a visible "(no translation)" suffix and `title`), never call `router.replace` for a disabled item. Elsewhere unchanged. Tests: with the fixture (ko+en published, ja/zh not) the switcher on `/ko/guides/sample-fixture` shows ja and zh disabled and en enabled; clicking en navigates to `/en/guides/sample-fixture`; on `/en/guides` it behaves as before; header shows the guides link on `/ko` (fixture has published guides) and it navigates to the list.

### Task 3: Print stylesheet
**Files:** modify `app/globals.css` (a `@media print` block) and, where needed, add `print:hidden` classes to header/footer/switcher/CTA/TOC/anchor links; test `e2e/content.spec.ts` using `page.emulateMedia({ media: "print" })`.
- Hidden in print: header, footer, language switcher, CTA, TOC, anchor links, "back to list". Visible: title, byline with dates, body, sources, disclaimer, and the canonical URL line (add a print-only `<p>` with the page URL and the print date is NOT needed: use the canonical URL only).
- External links print their target after the text (`a[href^="http"]::after { content: " (" attr(href) ")" }`, word-break for long URLs); internal anchors do not.
- Tables: `break-inside: avoid` for rows, header row repeats (`thead { display: table-header-group }`); no scroll wrapper clipping (`overflow: visible`); black text on white, no shadows/backgrounds except table header light grey.
- Tests: in print media the header/footer/TOC are not visible, an external source link has an `::after` content containing its URL (assert via `getComputedStyle(el, "::after").content`), tables are not clipped (`overflow` visible). Also produce a PDF of the fixture guide with `page.pdf` into the scratchpad for the reviewer to read.

### Task 4: Verification and independent UI review
- [ ] Fresh evidence: `pnpm exec tsc --noEmit`, `pnpm lint`, `PW_UNIT=1 pnpm exec playwright test e2e/content-rules.spec.ts`, `pnpm content:check`, full `pnpm test:e2e` (port 3000 free; counts), `NEXT_PUBLIC_SITE_URL=https://www.mustip.co.kr pnpm build` last (no server).
- [ ] Screenshots of the fixture guide (ko and en; 1280 px, 768 px, 375 px; print PDF) saved in the scratchpad.
- [ ] Independent review by a fresh `fable` reviewer (read-only, reads the screenshots and code): visual hierarchy, line length, table behaviour on a phone, focus order and visible focus, keyboard use of the TOC/anchors/switcher, contrast, print result, i18n wording in ja/zh, regressions on other pages (home, header on every page, footer), and whether anything weakens pass 1. Fix Critical/Important findings, re-run the evidence.
- [ ] Report to the owner; no commit/push.
