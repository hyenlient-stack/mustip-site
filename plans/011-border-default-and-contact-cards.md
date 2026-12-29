# 011 — Restore a quiet default border colour; unify the contact cards

**Status:** DONE, merged to main (commit "fix(design): restore a quiet default border colour and unify contact cards"); owner approved the light-edge look 2026-12-29 · **Flags:** TOUCHES-DS (`app/globals.css`)
**Rules:** US-004 (fix systemic issues at the design-system source), DEC-2, DEC-3; WCAG 1.4.11 for form controls · canon public-2026.11.06-1 / 2ff9cedd…ab78f · judgement. Origin: the contact cards were left out of plan 005 because they used a bare `border`.

## Problem
Tailwind v4 draws a bare `border` in the text colour (v3 used gray-200). The contact page therefore showed near-black (`rgb(23,23,23)`) edges on its four cards, every input, the select, the textarea and the tab underline, unlike the light edges everywhere else. Measured with `getComputedStyle`. Only the contact page is affected: the other 8 captured pages already name a border colour wherever they use `border`.

## Target (done)
- `app/globals.css`: `@layer base { *, ::after, ::before, ::backdrop, ::file-selector-button { border-color: var(--color-line); } }` (the restore snippet Tailwind documents for the v3→v4 change). Explicit `border-*` colour utilities still win.
- New token `--color-control: var(--color-slate-500)` (4.76:1 on white). Used as `border-control` on the 6 inputs/select/textarea and on the unselected reply-method buttons in `contact/ContactForm.tsx`. Reason: the default line colour is 1.23:1 and form-control boundaries need 3:1 (WCAG 1.4.11). The selected button keeps `border-slate-900`.
- The four contact cards (`ContactTabs.tsx` ×3, `contact/page.tsx` map card) now use `card-surface` from plan 005.

## Verification result
`tsc` passes. 9 pages × 2 viewports compared: only `/ko/contact` changed, heights identical. Control borders measured at slate-500 in the browser; the only lighter `input` is the hidden honeypot (0×0). Not covered: `/en`, `/ja`, `/zh` contact (same markup), the success/error panels of the form (`emerald`/`rose` explicit colours), print.

## Noticed, not changed
Some other controls already use explicit light edges below 3:1 (`border-slate-300` on the trademark-flow and newsletter inputs, `border-line` on the option cards). They predate this plan and were not part of it.
