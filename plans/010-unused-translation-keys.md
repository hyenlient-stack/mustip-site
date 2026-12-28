# 010 — Remove the unused `sectionLabel` translation keys

**Status:** DONE, merged to main (commit "chore(i18n): remove unused sectionLabel translation keys") · **Flags:** none
**Rules:** housekeeping after plan 004 (not a canon finding) · origin: left over when the eyebrow labels were removed

## Problem
Plan 004 removed the eyebrow `<p>` elements, so five `sectionLabel` keys per language file are dead: `about`, `practiceAreas`, `insights`, `attorneys`, `updates` in `messages/{ko,en,ja,zh}.json` (20 lines). `grep -rn sectionLabel app components lib` returns nothing, and no code builds keys dynamically.

## Steps (done)
1. Delete only the `"sectionLabel": "…",` lines (text edit, no JSON re-formatting, so the diff is 20 pure deletions).
2. Parse each file with `json.loads` after the edit; `tsc --noEmit`.
3. Render `/`, about, practice-areas, attorneys, updates, contact, self-trademark in ko/en/ja/zh and check the dev log for `MISSING_MESSAGE`.

## Verification result
JSON valid in 4 files; `tsc` passes; 25 pages 200; the 3 `308` responses are the existing redirects of `/{en,ja,zh}/self-trademark` in `next.config.ts`; no missing-message errors in the server log.

## Not done, noticed
The whole `insights` namespace in `messages/*.json` looks orphaned (`grep '"insights"'` in code finds no use; `/insights` is redirected in `next.config.ts`). Not touched: it was not requested and deserves its own check.
