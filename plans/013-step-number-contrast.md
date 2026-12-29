# 013 — Inactive step numbers in the trademark flow are too faint

**Status:** DONE, merged to main (commit "fix(ui): darken step numbers, drop contact eyebrow, declare the icon tile"). Re-measured: 0 contrast failures on the step circles. Was: · **Flags:** none (no owner fork)
**Rules:** DEC-6 (hard), WCAG 1.4.3 · canon public-2026.11.06-1 / 2ff9cedd…ab78f (re-read and re-verified 2026-12-29) · measured in Chromium against `main` after plan 012

## Problem
Measured with a script (text colour vs resolved background, all visible text, 9 pages × 2 viewports): the future-step number circles on `/ko/self-trademark/start` (`2`…`7`, 12 px) are **2.40:1**; 4.5:1 is required. They are informational labels, not disabled controls, so the disabled-UI exemption does not apply. `app/[locale]/self-trademark/start/StepProgress.tsx:44`:
```
!isActive && !isDone && "bg-slate-100 text-slate-400"
```
Plan 006 left this line alone because it was read as a disabled state: that was a wrong call.

## Target
`text-slate-400` → `text-ink-muted` on that line (slate-600 on slate-100 = **6.92:1**; slate-500 would give only 4.35:1 and still fail).

## Steps
1. Edit `StepProgress.tsx:44` as above; nothing else.
2. `pnpm exec tsc --noEmit`; re-run the measurement for `/ko/self-trademark/start` (step circles ≥ 4.5:1).

## Scope bounds
Do not touch the active/done circles or the label row (line 58 already passes).

## Verification
Screenshot of the progress row at 1280 px before/after; only the numbers 2–7 get darker.
