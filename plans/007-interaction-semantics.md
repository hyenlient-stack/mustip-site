# 007 — Clickable backdrop div and blanket transitions

**Status:** DONE, merged as `cbb5e67`. Backdrop is now a `<button tabIndex={-1} aria-label={t("menuToggle")}>` (verified: click closes, Tab skips it). `transition-all` replaced in 4 places by the real properties. ACCEPTED EXCEPTIONS: G-5 `duration-700` on the attorneys scroll-reveal (intentional entrance, KR-15); G-6 on the mobile progress bar (a `scaleX` rewrite squared its rounded end cap, so the width transition stays). Original status: **Status:** open · **Flags:** none
**Rules:** B-8a (detector, red), G-4 (red), G-5 (orange), KR-13 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Problem
- `components/header.tsx:166`: `<div className="fixed inset-0 z-40 md:hidden" onClick={() => se…` is the mobile-menu backdrop; a click handler on a non-semantic element is unreachable by keyboard and invisible to assistive tech.
- G-4 (`transition-all`, i.e. every property animates): `app/[locale]/attorneys/AttorneysContent.tsx:230` and `app/[locale]/self-trademark/start/StepProgress.tsx:25` (`h-full rounded-full bg-blue-600 transition-all durat…`). Two more `transition-all` exist in the codebase: find them with `grep -rn "transition-all" app components`.
- G-5: `AttorneysContent.tsx:230` has a UI duration over 300 ms (`duration-700` found in the codebase; confirm on that line before editing).

## Target
- Backdrop: render it as `<button type="button" aria-label="{closeLabel}" tabIndex={-1} className="fixed inset-0 z-40 md:hidden cursor-default" onClick={…same handler…} />`. Use the existing translation namespace for the label (add `closeMenu` to `messages/{ko,en,ja,zh}.json` only if no close label exists; search `header` keys first). Keep the Escape handling that exists.
- Replace `transition-all` with the properties that actually change: `StepProgress.tsx:25` animates width → `transition-[width]`; `AttorneysContent.tsx:230` → `transition-colors` or `transition-shadow` according to its `hover:` classes. Keep the existing `duration-*` unless > 300 ms on a hover/interaction, then use `duration-200`.

## Repo conventions
`transition-colors` appears 47 times (e.g. `components/header.tsx`); follow it.

## Steps
1. Read each listed line in full, apply Target, keep all other classes.
2. `pnpm exec tsc --noEmit`.
3. Re-run detector: B-8a and G-4 must be 0; G-5 0.

## Scope bounds
Do not change menu behaviour, z-index order or open/close animation (`duration-300` on the drawer is fine).

## Verification
In a 390 px viewport: open the menu, click the backdrop → closes; Tab never lands on the backdrop (tabIndex −1). Screenshot of the step progress bar mid-animation. Not covered: screen-reader output.
