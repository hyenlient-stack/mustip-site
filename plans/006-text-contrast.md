# 006 — Low-contrast text on white and on blue

**Status:** DONE, merged as `cbb5e67`. `text-slate-400` → `text-ink-subtle` on 12 text lines (contrast 2.56 → 4.76:1); `text-blue-200` → `text-white` on 3 banner lines. Deliberately left: icons, disabled controls, and the two `text-slate-400` "not included" feature rows in StartFlow (dimmed on purpose to mean unavailable; decide separately). Original status: **Status:** open · **Flags:** none
**Rules:** DEC-6 (hard), XP-18 (hard) · canon public-2026.11.06-1 / 2ff9cedd…ab78f · judgement; ratios computed by script from Tailwind v4 default hex values

## Problem
Computed contrast (WCAG): `slate-400` (#94a3b8) on white = **2.56:1**, on `slate-50` = **2.45:1** (needs 4.5:1 for small text). `blue-200` (#bfdbfe) on `blue-600` = **3.64:1** (on `blue-700` 4.72:1). `slate-500` on white = 4.76:1 (passes: leave it).

Small text in `text-slate-400` (all `text-xs` unless noted):
`contact/page.tsx:62` · `filing-in-korea/page.tsx:112,162` · `filing-in-korea/FilingFaq.tsx:200` · `self-trademark/start/StartFlow.tsx:960,1119,1232,1656,1673,1683,1728` · `StepProgress.tsx:58` (inactive step label).
Text on the blue banners: `StartFlow.tsx:1630` (`text-xs text-blue-200`, on a `blue-600→blue-700` gradient) and `:1946,:1952` (`text-blue-200` on the same gradient). XP-18: on a coloured fill, use white (or white at an opacity that still passes), never a tinted gray.

## Target
- `text-slate-400` → `text-slate-500` (or `text-ink-subtle` once plan 001 is applied) on the text lines above.
- `text-blue-200` → `text-white` on the three blue-banner lines.
- Leave icons (`svg … text-slate-400`), disabled controls (`StartFlow.tsx:473,648`, `StepProgress.tsx:44`) and `text-slate-300` icons unchanged: disabled UI is exempt from WCAG text contrast and decorative icons are out of scope for this plan.

## Repo conventions
Example of an already-passing secondary text: `components/footer.tsx:73` uses `text-slate-500`.

## Steps
1. Apply Target to each listed `file:line`. Open each line first; skip if it is an `svg` or a disabled state.
2. `pnpm exec tsc --noEmit`.

## Scope bounds
No size, weight or layout change; no other colours.

## Verification
Screenshots of `/ko/contact`, `/ko/filing-in-korea`, `/ko/self-trademark/start` (steps 1, 2, result) before/after. Re-compute the ratio for each changed pair: all ≥ 4.5:1. Not covered: contrast of text over the hero video/gradient in `page-hero.tsx` (needs a rendered measurement).
