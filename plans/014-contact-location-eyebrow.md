# 014 — Remove the leftover "LOCATION" eyebrow on the contact page

**Status:** DONE, merged to main (same commit as 013). 4 `locationLabel` keys removed, contact renders in ko/en/ja/zh, page height −28 px. Was: · **Flags:** none; the owner already decided "remove" for eyebrows in plan 004 (Route A)
**Rules:** DEC-7 (hard), ST-5 (soft) · canon public-2026.11.06-1 / 2ff9cedd…ab78f (re-read and re-verified 2026-12-29) · measured in Chromium against `main` after plan 012

## Problem
Plan 004 removed the eyebrow above section headings but excluded `contact/page.tsx` because the label was thought not to sit above a heading. It does: `app/[locale]/contact/page.tsx` (≈ lines 60–68) shows `LOCATION` in tracked 12 px capitals directly above the `h2` "찾아오시는 길".
```
<span className="text-xs font-semibold tracking-widest text-ink-subtle">{t("locationLabel")}</span>
<h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{t("locationTitle")}</h2>
```
(`tracking-tight` is still on this `h2`: plan 002 did not remove it because the detector did not flag `font-semibold`; remove it here too for consistency.)

## Target
Delete the `<span>` and the heading's `mt-1`; remove `tracking-tight` from that `h2`. Then delete the now-unused `locationLabel` key from `messages/{ko,en,ja,zh}.json` (text edit of that line only, JSON must still parse; confirm with `grep -rn locationLabel app components` first).

## Steps / Verification
`tsc`; render `/{ko,en,ja,zh}/contact` (no missing-message error); screenshot of the location section before/after: the heading stays, 20 + 4 px of height disappear.
