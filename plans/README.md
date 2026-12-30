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
| 015 | [Touch targets on phones](015-touch-targets.md) | KR-3 | REQUIRES-APPROVAL, TOUCHES-DS | **done**, merged to main | see `git log` |
| 016 | [Icon-tile grid](016-icon-tile-grid.md) | DEC-8 | REQUIRES-APPROVAL | **done**, merged to main (owner chose B) | see `git log` |
| 017 | [Press feedback](017-press-feedback.md) | KR-10 vs UR-1 | REQUIRES-APPROVAL, TOUCHES-DS | **done**, merged to main | see `git log` |
| 018 | [Control edges](018-control-edges.md) | DEC-2, WCAG 1.4.11 | — | **done**, merged to main | `95144a3` |
| 019 | [Status colours](019-status-colours.md) | B-2, US-004, DEC-6 | TOUCHES-DS | **done**, merged to main | `95144a3` |
| 020 | [Dead code, orphan i18n, B-6a check](020-dead-code-and-i18n.md) | housekeeping | — | **done**, merged to main | `95144a3` |
| 021 | [Sitemap hreflang](021-sitemap-hreflang.md) | SEO correctness | — | **done**, merged to main | `6e81fb6` |
| 022 | [Site URL guard, lint, generated files](022-site-url-guard-and-repo-cleanup.md) | build safety | — | **done**, merged to main | see `git log` |
| 023 | [e2e coverage](023-e2e-coverage.md) | tests | — | **done**, merged to main | see `git log` |
| 024 | [next/image](024-next-image.md) | performance | — | **done**, merged to main | see `git log` |
| 025 | [CMYK logos to sRGB](025-cmyk-logos-to-srgb.md) | assets | replaces 2 client files | **done**, merged to main | see `git log` |
| 026 | [SEO/GEO/AEO audit](026-seo-geo-audit.md) | SEO correctness | findings only | **audited** 2026-12-30, fixes not yet applied | see `git log` |

Plans 001–012 are done. Plans 013–017 come from the re-audit of 2026-12-29 (measured in Chromium after plan 012): All of 013–017 are done (owner decisions on 2026-12-29: 015 hybrid hit areas, 016 keep and declare the icon tile, 017 global press feedback).

## Execution order
1. 001 first (design-system source; 005 B2 uses its `border-line` token).
2. 003 (font), then 005 (card component, after 001).
3. 002, 004, 006, 007, 008: independent and mechanical; any order. 004 and 008 delete markup, so run them before 002/006 to avoid editing lines that disappear.

## Where the audit stands (2026-12-29, after plan 020)
Detector findings 503 → 201 (B-2 412 → 132, C-6 19 → 0, G-4 2 → 0, B-8a 1 → 0, DS-2a 3 → 2). Measured in Chromium at 390 px: no contrast failure on non-image text except disabled controls; every non-inline touch target has a 44×44 hit area (sampled at its edges).

## Accepted, not planned
- B-1 (46) in email HTML (`api/contact`, `api/trademark-request`), the OG image and the Kakao brand colours: inline hex is required there.
- B-2 (132) is now one-off fills, icon greys, focus rings and pale edges (`slate-400` 29, `slate-100` 21, `blue-500` 21, `blue-100` 20 …); an alias per step would add names, not structure.
- `indigo-*` in the brand-reference panel: one component, one accent, left as is.
- DS-2a (2): `--background` and `--foreground` in `:root` are the token source itself.
- G-5 (1): `duration-700` on the attorneys scroll-reveal is an intentional entrance (KR-15). G-6 (1): the mobile progress bar animates `width`; a `scaleX` rewrite squared its rounded end cap.
- B-3 (10), B-7 (1), E-3 / E-5 / E-8: single-site arbitrary values and decorative gradients/shadows; the owner kept the card and gradient look (plan 005 B2).
- C-4 (1): the small uppercase kicker above the price in the self-guide banner (StartFlow); not above a section heading.
- Unchecked: ST-3 / ST-4 / KR-4 (need frame-by-frame rendering), ST-1 (whether inline SVG icons come from one set), DEC-5 (customer logos need the owner's confirmation that each client agreed).

## Before deploying (updated after plans 022 and 023)
- **Set `NEXT_PUBLIC_SITE_URL` (https origin, no path) in the hosting environment.** A hosted build (`VERCEL`/`CI`) now fails without it instead of shipping localhost URLs.
- The host must run the package `build` script (`pnpm build`), not `next build` directly: the sitemap and `robots.txt` come from the `postbuild` hook and are no longer committed.
- `pnpm build`, `pnpm exec tsc --noEmit`, `pnpm lint` (0 problems) and the e2e suite (42 tests, 2 workers) all pass.
- Images go through `next/image` (plans 024, 025); the two former CMYK client logos are now sRGB files (originals in git history).
- Two old branches are kept as they were: `feat/aeo-geo-seo` (on the remote) and `feat/updates-archive` (local only, 11 commits). Push or archive the second one before cleaning up.

## Branch and worktree cleanup (2026-12-29)
Removed on the owner's instruction after each tip was checked to be preserved elsewhere.
| Branch | Tip | Where the work lives now |
|---|---|---|
| `feat/i18n-ja-zh` | `3a2d35f` (remote tip `8a36dbe`) | merged into `main` (PR #2) |
| `feat/og-updates` | `6d7c733` | merged into `main` |
| `feat/aeo-geo-seo` | `4ed3108` | the same dynamic-OG-image change exists in `main` as `ec4f5ef`; the commit itself is in the tag below. **PR #1 was closed** by deleting its branch |
| `feat/updates-archive` | `7838115` (remote tip `c0585a6`) | remote tag `archive/updates-archive` (includes the flag + dropdown language switcher variant and the ja/zh work of 2026-06-28). **PR #3 was closed** by deleting its branch |

Restore a branch from the tag: `git fetch origin tag archive/updates-archive && git checkout -b feat/updates-archive archive/updates-archive`. The tag contains the tips of the three feature branches, so `git branch feat/aeo-geo-seo 4ed3108` also works. A closed PR can be reopened on GitHub after the branch is restored. The two worktrees under `.worktrees/` were removed; the folder is empty.
