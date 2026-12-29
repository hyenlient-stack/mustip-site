# 017 — Pressed buttons give no feedback (REQUIRES-APPROVAL)

**Status:** DONE, merged to main (same commit as 015). Owner chose Route A on 2026-12-29: one `@media (prefers-reduced-motion: no-preference)` rule in `app/globals.css` (`button:not(:disabled):not(.no-press):active, [role=button], .press:active { scale: .96; transition: scale 80ms }`), `.press` on the CTA links, `.no-press` on the 8 FAQ rows and the full-screen menu backdrop. Verified by pressing: regular button and `.press` link → 0.96, disabled and reduced-motion → none, FAQ rows → none. Release snaps back instantly where the element already has its own `transition-*` utility (a utility on the element wins over the base transition); acceptable. · **Flags:** fork closed. Was: REQUIRES-APPROVAL, TOUCHES-DS
**Rules:** KR-10 (hard: a pressed button responds with `scale(0.96)`; no feedback is a finding) versus UR-1 (nothing visible ships unless requested) · canon public-2026.11.06-1 / 2ff9cedd…ab78f (re-read and re-verified 2026-12-29) · measured in Chromium against `main` after plan 012

## Problem
`grep -rn "active:" app components` returns nothing: no button, pill link or toggle changes on press. KR-10 asks for exactly `scale(0.96)`. It is a new visible behaviour, which UR-1 says needs the owner's request first.

## Decision for the owner
- **Route A, add it once at the source.** One rule in `app/globals.css`: `button:not(:disabled), [role="button"], .press { transition: transform 120ms; } … :active { transform: scale(0.96); }`, plus `.press` on the pill links that are `<a>`. Respect `prefers-reduced-motion`. All buttons feel the same.
- **Route B, decline.** Record KR-10 as an accepted exception for this site (a law firm's formal tone). Nothing changes.
Recommendation: A is cheap and invisible until pressed, but it is a taste choice; B is perfectly defensible.

## Steps
Blocked until the owner picks. Route A: implement the rule, exclude the `:disabled` state and drag handles, verify with a script that presses three buttons (`mousedown` then read `getComputedStyle(el).transform` = `matrix(0.96,…)`) and that `prefers-reduced-motion: reduce` disables it.

## Scope bounds
No change to size, colour or layout when not pressed.
