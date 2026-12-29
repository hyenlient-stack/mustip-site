# unslop plans

Audit run 2026-12-28 · base commit `7d3ee48` · canon `public-2026.11.06-1` (checksum `2ff9cedd3abd8868acb8ea7c4fffa3b32cd6ed6971788ad3aca4a1a8d19ab78f`, remote, verified) · detector 1.0.3 · scope: `app/`, `components/`

Execute with: `unslop execute plans/NNN-slug.md` (one plan per isolated worktree). Plans marked REQUIRES-APPROVAL must not run until the owner closes the fork written in the plan.

| # | Plan | Rules | Flags | Status | Executed at |
|---|---|---|---|---|---|
| 001 | [Color tokens and palette migration](001-design-tokens.md) | B-2, B-1, DS-2a, US-004 | TOUCHES-DS | **done**, merged to main | `326532b` (base `7d3ee48`) |
| 002 | [Heading letter-spacing and forced breaks](002-heading-typography.md) | C-6, KR-7 | — | **done**, merged to main | `cbb5e67` (base `b61b442`) |
| 003 | [Site typeface: Pretendard](003-font-and-smoothing.md) | KR-8, DS-2a | TOUCHES-DS | **done**, merged to main | `18b155d` (base `326532b`) |
| 004 | [Section eyebrow labels: remove](004-section-eyebrow-labels.md) | DEC-7, C-4, ST-5 | — | **done**, merged to main | `b61b442` (base `18b155d`) |
| 005 | [Cards: declare as DS, dead hover](005-cards-shadows-hover.md) | KR-21, DEC-3/4/2, DEC-8/9 | TOUCHES-DS | **done**, merged to main | see `git log` (base `cbb5e67`) |
| 006 | [Low-contrast text](006-text-contrast.md) | DEC-6, XP-18 | — | **done**, merged to main | `cbb5e67` (base `b61b442`) |
| 007 | [Backdrop div and transition-all](007-interaction-semantics.md) | B-8a, G-4, G-5 | — | **done**, merged to main | `cbb5e67` (base `b61b442`) |
| 008 | ["BEST" badge: remove](008-best-badge.md) | UR-1, DEC-5, LK-01 | — | **done**, merged to main | `b61b442` (base `18b155d`) |
| 009 | [Korean word-break](009-korean-word-break.md) | owner request, KR-7 spirit | TOUCHES-DS | **done**, merged to main | see `git log` (base `067a250`) |
| 010 | [Unused translation keys](010-unused-translation-keys.md) | housekeeping | — | **done**, merged to main | see `git log` (base `8f1fb31`) |
| 011 | [Default border colour, contact cards](011-border-default-and-contact-cards.md) | US-004, DEC-2/3, WCAG 1.4.11 | TOUCHES-DS | **done**, merged to main | see `git log` (base `1ad3197`) |
| 012 | [Colour scale, second pass](012-color-tokens-2.md) | B-2, US-004 | TOUCHES-DS | **done**, merged to main | see `git log` (base `dde15eb`) |
| 013 | [Step-number contrast](013-step-number-contrast.md) | DEC-6 | — | **done**, merged to main | see `git log` |
| 014 | [Contact "LOCATION" eyebrow](014-contact-location-eyebrow.md) | DEC-7 (decided in 004) | — | **done**, merged to main | see `git log` |
| 015 | [Touch targets on phones](015-touch-targets.md) | KR-3 | REQUIRES-APPROVAL, TOUCHES-DS | blocked on owner | — |
| 016 | [Icon-tile grid](016-icon-tile-grid.md) | DEC-8 | REQUIRES-APPROVAL | **done**, merged to main (owner chose B) | see `git log` |
| 017 | [Press feedback](017-press-feedback.md) | KR-10 vs UR-1 | REQUIRES-APPROVAL, TOUCHES-DS | blocked on owner | — |

Plans 001–012 are done. Plans 013–017 come from the re-audit of 2026-12-29 (measured in Chromium after plan 012): 013, 014 and 016 are done; the owner decided 015 (hybrid: invisible hit areas for links/header, bigger visible fields) and 017 (add press feedback globally) on 2026-12-29, both being executed next.

## Execution order
1. 001 first (design-system source; 005 B2 uses its `border-line` token).
2. 003 (font), then 005 (card component, after 001).
3. 002, 004, 006, 007, 008: independent and mechanical; any order. 004 and 008 delete markup, so run them before 002/006 to avoid editing lines that disappear.

## Not planned
- B-1 in email HTML (`api/contact`, `api/trademark-request`), the OG image and the Kakao brand colours: accepted exceptions (see plan 001).
- B-6a (loading/error state), B-3 arbitrary values and E-3: detector heuristics, not verified by hand in this run.
- DEC-5 client logos on the home page (`HomeClient.tsx`, `public/clients/*`) and the "10년 이상" claims: not filed as fabricated; the owner should confirm each client agreed to display its logo.
- KR-3 touch targets, ST-3, ST-4, KR-4: need a rendered measurement; no screenshots were taken in this audit, so these are unknown, not passed.
