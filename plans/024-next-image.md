# 024 — Serve images through next/image

**Status:** DONE, merged to main (commits "perf: serve the hero, team, logo and banner images through next/image" and "test(e2e): run two workers so the dev server is not overloaded") · **Flags:** none
**Origin:** the 5 `@next/next/no-img-element` warnings left after plan 022; owner asked for the conversion on 2026-12-29.

## What changed
| Place | Before | After |
|---|---|---|
| Home hero slider (3 photos) | `<img>`, 1920 px JPEGs, 1.87 MB | `Image fill sizes="100vw"`, first one `priority` (preloaded), the others lazy |
| Client logos (31, marquee) | `<img max-w/max-h object-contain>` | `Image fill object-contain` in the existing fixed box, `sizes="(min-width:768px) 170px, 100px"` |
| Attorney photos | `<img>` | `Image fill sizes="(min-width:768px) 224px, 144px"` in a `relative` frame |
| `PageHero` background (team and practice-areas banners) | `<img>`, the team banner is 6000×4000 and 1.9 MB | `Image fill priority sizes="100vw"` |
| Trademark flow logo preview | `<img src={URL.createObjectURL(file)}>` created on **every render** | stays an `<img>` (a `blob:` URL of the file the visitor just picked has nothing to optimise), now in `LogoPreview`: one object URL per file, revoked on change/unmount; eslint exception documented in place |

## Measured (Chromium, every lazy image forced to load, images only)
| Page | Before | After |
|---|---|---|
| Home, phone | 4,274 KB | 1,825 KB with the two CMYK logos served as they are (268 KB in the first attempt, where those two were optimised too: see below) |
| Home, desktop | 4,109 KB | 842 KB in the first attempt (+ the same two files) |
| Team page, phone / desktop | 2,696 / 2,694 KB | 93 / 168 KB |
| Practice areas, phone / desktop | 922 / 920 KB | 22 / 53 KB |
In production (`next start`): team banner 1.9 MB → 171 KB at 1920 w; a hero photo 698 KB → 296 KB at 1920 w and 65 KB at 828 w; an attorney photo 11.7 KB; a logo 4 KB. Korean file names work. Browsers get WebP (the `curl` checks above sent no `Accept` header, so they show the original format).
*(The commit message of 3ddf639 puts the 1.8 MB and 0.27 MB figures in one sentence; the two numbers are different runs as described here.)*

## The exception: two CMYK logos
`cellbion_logo.jpg` (706 KB) and `farmi_logo.jpg` (871 KB) are CMYK JPEGs with embedded print profiles (Japan Color 2001, FOGRA39). Browsers apply the profile; the optimiser converts to RGB without it, which turned CellBion's teal into near-black in the first attempt. They carry `unoptimized: true` on their entry and are served unchanged; verified: Farmi identical to before (mean diff 0.00), CellBion identical once aligned to the pixel (0.00), darkest ink colour `(52, 69, 72)` as before. All other images have sRGB (or no) profiles.

## Checks
Non-logo image boxes identical to before; screenshot diffs 0.00–0.06 % strong pixels (compression noise); 550 images on 6 pages × 2 viewports: 0 broken, 0 non-200; `tsc`, `pnpm lint` (now 0 problems, no warnings), production build and `next start`; e2e 42/42.
Two e2e runs failed on `contact-form` with 4 workers (the dev server was resizing images while compiling pages). Alone they pass (3/3 repeats). `playwright.config.ts` now sets `workers: 2`; 42/42 in 2.4 min.

## Optional follow-up (needs the owner's OK)
Convert the two CMYK logos to sRGB **with colour management** and replace the files: saves about 1.5 MB on the home page. It changes two client-supplied files, so it should be checked against Chrome's rendering of the originals before it is committed, and the clients' brand colours must stay unaltered.
