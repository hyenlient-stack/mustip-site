# Content system and pilot guides (phase 2)

Date: 2026-12-30 · Status: approved by the owner in conversation (plan mode)

## Why
Phase 1 fixed the technical foundation. The site has almost no guidance pages, and the gap is
the main remaining SEO/AEO/GEO opportunity. Research (search autocomplete in EN/JA/ZH/KO, which
shows real typed queries but not volume) found that:
- foreign agents search short noun phrases, most firmly for annuity fees, official fees, search
  tools, the PCT deadline and patent term extension; Japanese queries go down to statute level;
- Korean clients search trademark cost/time/procedure and office-action (의견제출통지서) answers;
- competing pages are old or contradict each other, so a dated, sourced, attorney-verified page can stand out;
- laws and the office's name changed in 2025-26 (KIPO is now the Ministry of IP, MOIP).

## Decisions
- Content is AI-drafted and attorney-reviewed. The **Korean text is the master**; the attorney reviews Korean.
- EN/JA/ZH are AI translations of the Korean master: three automatic checks (back-translation diff,
  glossary check, numbers/dates/statute citations must match exactly) plus a cross-check by a different model.
  Each translated page says it is an AI translation and the Korean original prevails.
- Review requests go to the attorney through OpenClaw and Telegram (not connected yet).
- Pilot: (1) Korea patent annuity fees 2026, (2) Korean office action response (EN/JA/ZH), (3) 의견제출통지서 (KO).

## Approach
Markdown files in the repo (`content/guides/<slug>/<lang>.md`) with validated frontmatter, a small
renderer, and a publish gate: a page exists only if it is `published`, has a reviewing attorney, a
verification date and sources, and (for translations) a matching master hash and passed checks.
Rejected: a headless CMS (a new tool nobody uses), the TS array in `lib/updates.ts` (poor for long text
and translations), MDX components (not needed).

## Goals / non-goals / anti-goals
- Goals: sourced, dated, attorney-verified pages in four languages; one page per search phrase.
- Non-goals now: Naver blog adaptation, off-site signals, replacing the FAQ.
- Anti-goal: any unverified legal fact becoming publishable. Nothing here publishes automatically.

## Advertising limits
The Patent Attorney Act art. 8-5 restricts advertising (no raised expectations about results, no
comparison with other attorneys, no exaggeration; criminal penalty). A lint blocks the obvious phrases
and the review pack carries a checklist.

## Known limits
- JA/ZH text is not read by a person; numbers are locked to the Korean master and a spot check is advised.
- Search demand is inferred from autocomplete, not measured. Search Console and Bing data decide what comes next.
- Telegram is not connected, so review packs are delivered by hand until it is.
