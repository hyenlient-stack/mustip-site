# 019 — Status colour tokens (success / danger / warning)

**Status:** DONE, merged to main (same commit as 018) · **Flags:** TOUCHES-DS (`app/globals.css`). Decision taken inside the cleanup round the owner asked for; revert is one commit if the red/rose unification is not wanted.
**Rules:** B-2, US-004, DEC-6 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Problem
Status colours were scattered as raw palette classes (37 uses) and inconsistent: errors were `red` in the trademark flow and the newsletter but `rose` in the contact form. Several were below contrast: `text-red-500` (required asterisks, 3.81:1), `text-amber-600` (item count, 3.20:1), `text-emerald-500` icons (2.47:1, needs 3:1), `text-red-600` on `bg-red-50` (4.36:1).

## Done
Tokens in `app/globals.css`: `success` (emerald-600) / `success-soft` (50) / `success-ink` (800); `danger` (red-600) / `-soft` (50) / `-line` (200) / `-ink` (700); `warning` (amber-400) / `-soft` (50) / `-line` (200) / `-ink` (800). `-ink` is used for all text, plain tokens for icons and dots. Computed: ink on white 6.4–7.6:1, ink on soft 5.9–7.2:1, success icon 3.65:1. rose was unified into red. 37 classes migrated; no raw emerald/rose/red/amber classes remain.

## Verification
`tsc` passes. Rendered with mocked API responses: contact error panel, contact email error, contact success panel, newsletter success and error. Not rendered (conditions hard to reach): the trademark-flow warning panels (step 5 fee note, guide notes) and the step-7 send error; those use the same tokens and pass the contrast computation.
