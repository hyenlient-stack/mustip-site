# 018 — Form-control edges at 3:1 in the trademark flow and the newsletter

**Status:** DONE, merged to main (commit "refactor(design): status colour tokens, control edges, remove dead code") · **Flags:** none (extends the owner-approved plan 011)
**Rules:** DEC-2 (inputs keep a 3:1 boundary), WCAG 1.4.11 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Problem
Plan 011 introduced `--color-control` (slate-500, 4.76:1) for the contact form and noted that other controls were still below 3:1: `border-slate-300` (1.49:1) on the three contact-detail inputs of the trademark flow and the three newsletter inputs, the two option checkboxes, and `border-line` (1.23:1) on three text inputs.

## Done
12 sites changed to `border-control`: StartFlow 3 + 3 + 3, newsletter 3. Choice cards and chips (`border-line` when unselected) were left alone: they are selection cards with a brand edge when selected, a separate question.

## Verification
Screenshots: only input borders changed (trademark step 1, en footer). Existing e2e suite 6/6. Checkboxes toggled with real mouse clicks.
