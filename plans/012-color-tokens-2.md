# 012 — Finish the neutral and brand colour scale (second pass)

**Status:** DONE, merged to main (commit "refactor(design): add ink-body/ink-hover tokens and migrate matching classes") · **Flags:** TOUCHES-DS (`app/globals.css`)
**Rules:** B-2, US-004 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Scope decision
280 raw palette classes remained after plan 001. Renaming every palette step to a token would only add aliases (the integrity reference says a new name is not a fix by itself), so only classes with a clear, repeated role were migrated. Values are unchanged.

| Classes | Count | Token |
|---|---|---|
| `text-slate-700` (+ `hover:`) | 48 | `ink-body` (new, slate-700) |
| `bg-slate-900`, `border-slate-900` | 14 | `ink` (existing) |
| `hover:bg-slate-800` | 7 | `ink-hover` (new, slate-800) |
| `text-blue-700`, `file:text-blue-700` | 14 | `brand-strong` (existing, blue-700) |
| `focus:ring-slate-200`, `divide-slate-200` | 7 | `line` (existing) |

## Verification result
`tsc` passes. A probe page containing both the old and the new class names was compiled: all 9 old/new pairs produce identical declarations. 20 before/after screenshots are pixel-identical (dev badge excluded). Detector B-2: 205 → 162.

## Deliberately NOT migrated (needs its own decision)
- Status colours: `emerald-*` (success), `rose-*`/`red-*` (error), `amber-*` (warning): ~25 uses, mostly in form result panels that cannot be screenshotted without submitting. A real status-colour set (soft / line / ink per status) is a design-system addition, not a rename.
- `indigo-*` (brand-reference panel): one component, one accent.
- `slate-100/300/400`, `blue-100/200/400/500/800/900`: fills, icons, focus rings and one-off tints; several (e.g. `border-slate-300` on inputs, 1.49:1) are below the 3:1 control-edge contrast that plan 011 introduced `--color-control` for. Fix those together with a decision on input edges, not by aliasing.
