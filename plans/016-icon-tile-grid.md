# 016 — Practice-area cards are an identical icon-tile grid (REQUIRES-APPROVAL)

**Status:** DONE, merged to main (same commit as 013). Owner chose Route B on 2026-12-29: `@utility icon-tile` in `app/globals.css` and `className="icon-tile"` on the practice-area cards; practice-areas screenshots pixel-identical at 1280 and 390 px. · **Flags:** none; fork closed. Was: REQUIRES-APPROVAL
**Rules:** DEC-8 (hard), DEC-1 · canon public-2026.11.06-1 / 2ff9cedd…ab78f (re-read and re-verified 2026-12-29) · measured in Chromium against `main` after plan 012

## Problem
`app/[locale]/practice-areas/page.tsx:96`: six cards of the same structure: a 56 px icon in a tinted rounded tile (`h-14 w-14 rounded-xl bg-brand-soft text-brand`), a heading, an English subtitle, a description and four bullets. DEC-8: three or more identical icon-tile / heading / text blocks give everything the same weight and are a finding, unless they are truly equivalent options or iconography the design system defines and that carries meaning. Plan 005 declared the card surface itself as the design system; it did not decide the icon tile.

## Decision for the owner
- **Route A, remove the tiles.** Drop the icon tile (or show the icon small, inline with the heading, without a tinted square). The six areas read by their headings; the page gets shorter and calmer.
- **Route B, keep and declare.** Say the icon tile is part of the firm's design system (add a `icon-tile` utility next to `card-surface`) because the six practice areas are equivalent peers. The finding then closes as "defined by the design system".
Tradeoff: A changes the look of the page; B changes nothing visible and only documents it.

## Steps
Blocked until the owner picks. Route A: remove the `<div className="flex h-14 w-14 …">` wrapper at line 96 (keep `aria-hidden` on the icon if retained). Route B: add `@utility icon-tile` to `app/globals.css` with the same declarations and use it there.

## Verification
Screenshots of `/ko/practice-areas` at 1280 and 390 px; Route A: heights drop by about 70 px per card row.
