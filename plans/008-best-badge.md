# 008 — "BEST" badge on two nav items (REQUIRES-APPROVAL)

**Status:** DONE, merged as `b61b442` (desktop and mobile header). Original status: approved — **Route A (remove the badge)**, chosen by the owner 2026-12-28. Executable. · **Flags:** none; the fork is closed. Ignore Route B.
**Rules:** UR-1 (hard), DEC-5 (soft), LK-01 (soft), B-3 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · judgement

## Problem
`components/header.tsx:99-101` (desktop) and `:206-208` (mobile): the two featured nav items (`selfTrademark`, `filingInKorea`; condition at `:84` and `:187`) carry an amber pill:
`<span className="… bg-amber-400 … text-[10px] font-extrabold … text-amber-900">BEST</span>`
It is hardcoded English text, not in `messages/*.json`, and it is a superlative with no data or source behind it. UR-1: nothing a person sees ships unless requested or in the approved layout. DEC-5: a claim needs a source. The 10 px size is also an arbitrary value (B-3).

## Decision for the owner
- **Route A, remove the badge.** The items stay highlighted by the rounded blue pill they already have.
- **Route B, keep a factual label.** Replace "BEST" with a translated label that says what the item is (for example the existing nav label itself, or "무료 진단" only if that is true), stored in `messages/{ko,en,ja,zh}.json`.
Tradeoff: A is the simplest and adds no claim; B keeps a call-to-action cue but needs wording the firm can stand behind.

## Steps (after the decision)
Route A: delete the `<span>` at `header.tsx:99-101` and `:206-208`. Route B: replace the literal with `t("badge")`-style key per the repo's i18n pattern (`useTranslations`, see `components/header.tsx` top) and add the key to all four message files; keep size ≥ 12 px.
`pnpm exec tsc --noEmit`.

## Scope bounds
Do not change nav order, routes, or the pill colours.

## Verification
Screenshots of the header at 1280 and 390 px in `/ko` and `/en`.
