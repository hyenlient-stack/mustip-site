# 009 — Korean text breaks between words, not inside them

**Status:** DONE, merged to main (commit "feat(typography): keep Korean words together when wrapping"). Verified: `keep-all` only on `/ko`, `normal` on en/ja/zh; 0 overflows on 30 page×viewport combinations; page heights unchanged; en pixel-identical; 12 of 18 ko screenshots changed, as expected (orphaned word fragments such as `다.`, `니다.` now move with their word). Original status: · **Flags:** TOUCHES-DS (`app/globals.css`) · no owner fork (requested by the owner 2026-12-28)
**Rules:** not a finding of the pinned canon; it is in the spirit of KR-7 (line breaks follow the language) and an owner request. Origin: the owner asked for it after the Pretendard review (plan 003 note). canon public-2026.11.06-1 / 2ff9cedd…ab78f

## Problem
Without `word-break: keep-all`, browsers may break a Korean word anywhere, so card text such as `확보합니/다.`, `대응합/니다.`, `검/토합니다.` ends a line mid-word (visible at `/ko/practice-areas`, 1280 px). Nothing in the repo sets `word-break`, `overflow-wrap` or `text-wrap` except `text-balance` on one heading (`HomeClient.tsx:132`).

## Target
One rule in `app/globals.css`, scoped to Korean only:
```css
/* Korean breaks between words, not inside them. Scoped to ko: Japanese and
   Chinese have no spaces, so keep-all would stop them from wrapping at all. */
html:lang(ko) { word-break: keep-all; overflow-wrap: break-word; }
```
`overflow-wrap: break-word` keeps very long unbreakable tokens (e-mail addresses, URLs) from overflowing narrow screens. `<html lang>` is already `ko`/`en`/`ja`/`zh` in `app/[locale]/layout.tsx:85` and `ko` in `app/not-found.tsx:5`.

## Repo conventions
Global rules live in `app/globals.css` below `body {…}`; tokens are in `@theme inline` (no token needed here).

## Steps
1. Add the rule after the `body { … }` block in `app/globals.css`.
2. `pnpm exec tsc --noEmit`.

## Scope bounds
No class changes in components, no copy changes, no `<wbr>`/`&nbsp;` insertion. Do not apply to `en`, `ja`, `zh`.

## Verification
- `getComputedStyle(body).wordBreak` is `keep-all` on `/ko/*` and `normal` on `/en`, `/ja`, `/zh`.
- No horizontal overflow at 390 px and 1280 px on every `/ko` page, including the contact page (e-mail, link field) and the footer.
- Before/after screenshots of `/ko`, `/ko/practice-areas`, `/ko/about`, `/ko/attorneys`: no mid-word line ends in the changed paragraphs; report page-height changes.
