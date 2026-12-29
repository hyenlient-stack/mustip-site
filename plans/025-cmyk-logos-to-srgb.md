# 025 — Convert the two CMYK client logos to sRGB

**Status:** DONE, merged to main (commit "assets: convert the two CMYK client logos to sRGB, drop the unoptimized exception") · **Flags:** replaces two client-supplied files (originals stay in git history). Executed after the owner agreed to the follow-up listed in plan 024.

## Problem
`public/clients/cellbion_logo.jpg` (706 KB) and `farmi_logo.jpg` (892 KB) are CMYK JPEGs with embedded print profiles (Japan Color 2001 Coated, FOGRA39). Browsers read them differently and the image optimiser drops the profile, so plan 024 had to serve them unoptimized (1.6 MB on the home page).

## Which colours are "right"?
There is no brand guide in the repo, so the target was fixed by the rule "no visible change on the site today": **Chromium's own rendering of the original files**. Candidates compared against that rendering (mean absolute difference per channel, 0–255; CellBion / Farmi):

| Conversion | CellBion | Farmi | Note |
|---|---|---|---|
| no profile (what the optimiser did) | 15.9 | 8.8 | CellBion's teal became black, Farmi's green neon |
| lcms colour-managed, perceptual / relative / BPC | 5.9–6.1 | 2.1–2.2 | CellBion's dark text turned warm brown |
| **Chromium render saved as sRGB JPEG q95 4:4:4** | **0.38** | **0.51** | JPEG noise only, max 22 on edges; ≤ 1 % of pixels off by more than 6 |

## Done
Both files replaced by sRGB JPEGs (no embedded profile): 111 KB and 99 KB, same pixel sizes (2362×489, 1689×455). `unoptimized` flag, type field and comment removed from `HomeClient.tsx`: the logos now go through `next/image` like the others. Originals: sha256 `3c1f14d821145205…` (CellBion) and `eb1587893ca54586…` (Farmi), recoverable from git history before this commit.

## Verification
On the page, fixed-size logo boxes (170×48 and 100×32) compared with the original CMYK file shown as a plain `<img>` in an identical box: visually the same (red and dark teal for CellBion; teal house, green circle and grey text for Farmi), mean diff 3.4–5.9 of 255 from resampling at the edges. 550 images on 6 pages × 2 viewports: 0 broken, 0 non-200. `tsc`, `pnpm lint` clean, e2e 42/42. Home page images on a phone: 268 KB (was 4,274 KB before plan 024).

## Caveat
Chrome's interpretation is now the colour of record. If a client supplies a brand colour specification that differs (for example CellBion's "Bion" in a warm dark grey instead of dark teal), replace the file with their official sRGB artwork instead.
