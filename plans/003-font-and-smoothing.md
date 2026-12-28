# 003 — Decide the site typeface (REQUIRES-APPROVAL)

**Status:** approved — **Route B (Pretendard self-hosted via `next/font/local`)**, chosen by the owner 2026-12-28. Executable. · **Flags:** TOUCHES-DS (`app/globals.css`, `app/[locale]/layout.tsx`); the fork is closed.
**EXECUTED 2026-12-28 in worktree `C:\Users\hyenl\patent-firm-wt-003`, branch `unslop/003-pretendard` (uncommitted, awaiting review).** Deviation from the written steps: instead of `next/font/local` with a self-made subset, the author's official **unmodified dynamic-subset files** are used (92 `woff2` in `public/fonts/pretendard/` + `LICENSE.txt`, wired by `app/pretendard.css`, imported in `app/layout.tsx`). Reason: Pretendard's OFL declares a Reserved Font Name, so a self-made subset could count as a Modified Version; the official subsets avoid that and the browser downloads only the pieces a page needs (`/ko` 8 files ≈ 50 KB, `/ko/attorneys` 12 ≈ 171 KB, `/en` 3 ≈ 61 KB). `--font-sans` now names Pretendard Variable with the system stack as fallback; body uses `var(--font-sans)`; Arial and the undefined Geist variables are gone; `antialiased` removed from both `<body>` tags. Checks: `tsc --noEmit` passes; fonts load (verified with `document.fonts`, ko/en/ja); no horizontal overflow on 16 page×viewport combinations; desktop page heights unchanged, mobile 20–134 px shorter (fewer wraps). Not covered: Windows vs macOS rendering, `/zh` visual review, print.
**Owner decision on `antialiased`:** not asked; keep `antialiased` removed per Target (KR-8 soft). Subset the font (Korean + Latin, variable or weights 400/600/700 only) to keep it small; verify the Pretendard licence file (OFL) is added next to the font files.
**Rules:** KR-8 (soft), DS-2a, US-001 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · judgement

## Problem
- `app/globals.css:15`: `body { font-family: Arial, Helvetica, sans-serif; }`. Arial has no Hangul, so Korean text falls back to the visitor's system font (Malgun Gothic on Windows, Apple SD Gothic Neo on macOS): the look differs per device.
- `globals.css:11-12` define `--font-sans: var(--font-geist-sans)` and `--font-mono: var(--font-geist-mono)`, but no file loads Geist: both variables are undefined, i.e. dead tokens that look like a font system.
- `app/[locale]/layout.tsx:89` and `app/not-found.tsx:6`: `<body className="… antialiased">` sets one smoothing value on the root for every typeface (KR-8).

## Decision for the owner (stop here until answered)
- **Route A, keep system fonts, make it deliberate.** Set `--font-sans` to an explicit stack (`"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif`), use it on `body`, delete the Geist variables. No download, no new dependency. Result: today's look, but defined.
- **Route B, self-host a Korean web font** (e.g. Pretendard, OFL licence) with `next/font/local`. Consistent look on every device and across `ko/en/ja/zh`; costs about 1–2 MB of font files (subset to cut it) and changes how every page looks.
The choice changes what ships, so the agent must not pick it.

## Target (after the decision)
Whichever route: one `--font-sans` token in `@theme inline`, `body` uses `font-sans`, no `Arial`, no undefined `--font-geist-*`. Remove `antialiased` from both `<body>` tags unless the owner chooses to keep it (KR-8 is a soft rule: keeping it is a legitimate decision; record it).

## Steps (mechanical, after approval)
1. Edit `app/globals.css`: replace the body `font-family` with `var(--font-sans)`; define `--font-sans` per the chosen route; delete `--font-mono` if no code block uses it (`grep -rn "font-mono" app components` currently returns nothing).
2. Route B only: add the font files under `public/fonts/` and load via `next/font/local` in `app/[locale]/layout.tsx`, applying its `variable` on `<html>`.
3. Remove or keep `antialiased` per the decision.
4. `pnpm exec tsc --noEmit`.

## Scope bounds
No size, weight or colour changes. No monospace type is used today; do not add any (KR-19).

## Verification
Before/after screenshots of `/ko`, `/en`, `/ja`, `/zh` home at 1280 px and one long Korean page (`/ko/attorneys`); report line-wrap changes. Not covered: Windows vs macOS rendering: only the current machine can be checked.
