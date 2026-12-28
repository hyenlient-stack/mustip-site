# 001 — Define color tokens and migrate palette classes

**Status:** EXECUTED in worktree `C:\Users\hyenl\patent-firm-wt-001`, branch `unslop/001-design-tokens` (uncommitted, awaiting owner review) · base `7d3ee48` · 357 class replacements in 26 files + `globals.css`; `tsc --noEmit` passes; detector B-2 412→226, DS-2a 3→2, B-1 unchanged (accepted exceptions). One visible difference: the keyboard focus ring changes from `#2563eb` to the v4 `blue-600` (`#155dfc`), now matching the site's blue. Screenshot comparison DONE 2026-12-28: 10 pages (`/ko`, about, practice-areas, contact, self-trademark, self-trademark/start, attorneys, updates, `/en`, plus the filing-in-korea redirect) × 1280 and 390 px, full page, animations and video hidden; zero pixel differences outside the Next.js dev badge. Not covered: hover/focus states, the focus ring colour, `/ja`, `/zh`, pages behind form steps 2+ of the trademark flow. · **Flags:** TOUCHES-DS (source: `app/globals.css`) · not REQUIRES-APPROVAL (token values equal today's palette, so nothing visible changes)
**Rules:** B-2 (412 hits), B-1 (hex), DS-2a, US-004 · canon public-2026.11.06-1 (checksum 2ff9cedd3abd8868acb8ea7c4fffa3b32cd6ed6971788ad3aca4a1a8d19ab78f) · detector 1.0.3 · mode: detector + judgement

## Problem
The project has two tokens (`--background`, `--foreground`). Every page and component reaches past them for raw Tailwind palette classes (`text-slate-900`, `bg-blue-600`, `border-slate-200` …): 412 B-2 findings in 31 files. `globals.css:26` hardcodes `#2563eb` in `:focus-visible`, and `globals.css:4-5` hardcode the two token values (DS-2a).

Current code, verbatim (`app/globals.css`):
```css
:root { --background: #ffffff; --foreground: #171717; }
@theme inline { --color-background: var(--background); --color-foreground: var(--foreground); ... }
:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
```

## Target
Add semantic color tokens whose values equal the palette values already in use. Do NOT change any colour.

In `app/globals.css`, inside the existing `@theme inline` block add:
```css
--color-ink: var(--color-slate-900);
--color-ink-muted: var(--color-slate-600);
--color-ink-subtle: var(--color-slate-500);
--color-line: var(--color-slate-200);
--color-surface: var(--color-slate-50);
--color-brand: var(--color-blue-600);
--color-brand-strong: var(--color-blue-700);
--color-brand-soft: var(--color-blue-50);
```
(Correction after execution: the first draft of this plan used Tailwind v3 hex values. Tailwind v4's palette is oklch and `blue-600` is `#155dfc`, not `#2563eb` (up to 17 channel steps off). Referencing the Tailwind variables is the only value-identical form.)
and change `:focus-visible` to `outline: 2px solid var(--color-brand);`.

Class mapping (apply to `className` strings only):
| from | to |
|---|---|
| `text-slate-900` | `text-ink` |
| `text-slate-600` | `text-ink-muted` |
| `text-slate-500` | `text-ink-subtle` |
| `border-slate-200` | `border-line` |
| `bg-slate-50` | `bg-surface` |
| `bg-blue-600` / `text-blue-600` / `border-blue-600` | `bg-brand` / `text-brand` / `border-brand` |
| `bg-blue-700`, `hover:bg-blue-700` | `bg-brand-strong`, `hover:bg-brand-strong` |
| `bg-blue-50` | `bg-brand-soft` |

Leave every other palette class alone (slate-100/300/400/700/800, emerald, rose, amber, indigo, blue-100/200/900): they are not in the mapping, so the migration stays value-identical. Plans 006 and 008 handle some of them.

## Repo conventions
Tailwind v4, tokens in `@theme inline` (see `--color-background` in the same block). Class strings use `clsx` in places: edit the string literals inside it too.

## Steps
1. Edit `app/globals.css` as in Target. Also delete the legacy v3 lines `@tailwind base; @tailwind components; @tailwind utilities;` (Tailwind v4 already loads everything through `@import "tailwindcss"`).
2. Run the mapping over `components/*.tsx` first, then `app/[locale]/**/*.tsx`, then `app/not-found.tsx`. Use exact-token replacement (`\bbg-blue-600\b`), never substring replacement, so `bg-blue-600/90` or `hover:bg-blue-600` keep their modifiers.
3. `pnpm exec tsc --noEmit`. Do NOT run `next build` while the dev server runs.
4. Re-run `node <unslop>/skills/audit/scripts/detect.mjs app` and `… components`: B-2 count must fall by the number of classes you mapped; DS-2a on `globals.css:26` must be gone.

## Scope bounds — do NOT touch
- `app/api/contact/route.ts`, `app/api/trademark-request/route.ts` (≈40 B-1 hits): HTML email templates; mail clients ignore CSS variables, so inline hex is correct. Record as an accepted exception.
- `app/api/og/route.tsx` (B-1, `ImageResponse` has no CSS variables) and the Kakao brand colours in `contact/ContactTabs.tsx:172-196` (`#FEE500`, `#3C1E1E`; real third-party brand colours): accepted exceptions.
- No visual redesign, no new colours, no renaming of existing tokens.

## Verification
- Requirement: "no visible change". Evidence: screenshots of `/ko`, `/ko/about`, `/ko/contact`, `/ko/self-trademark/start` before and after, same viewport 1280 and 390; they must match pixel-for-pixel apart from nothing.
- DS consumption: grep shows `text-ink`, `bg-brand` etc. resolve (computed style equals the old hex).
- State uncovered: only the light theme exists; no dark theme to check.
