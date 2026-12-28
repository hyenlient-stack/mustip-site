# 002 — Uncrush heading letter-spacing and stop forcing heading breaks

**Status:** DONE, merged as `cbb5e67`. 19 `tracking-tight` removed (detector C-6 = 0). KR-7: only `HomeClient.tsx` clients heading qualified (the other three `<br>` are inside `<p>` paragraphs, not headings): merged into one heading with `text-balance`. Side effect to know: English headings wrap one line more on narrow phones (e.g. `/en` home +60 px at 390 px). Not removed (not flagged by the detector): `contact/page.tsx:65`, `components/section.tsx:5`. Original status: **Status:** open · **Flags:** none (no owner fork, no DS source change)
**Rules:** C-6 (detector, 19 hits), KR-7 (judgement) · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Problem
**C-6:** large `font-extrabold` / `font-bold` headings carry `tracking-tight`, which crushes Hangul and Latin glyphs. Locations (class `tracking-tight` on an `h1`/`h2`):
`app/[locale]/about/page.tsx:52,67` · `attorneys/AttorneysContent.tsx:220` · `contact/page.tsx:43` · `error.tsx:18` · `filing-in-korea/page.tsx:96` · `HomeClient.tsx:132` · `not-found.tsx:10` · `page.tsx:40` · `practice-areas/page.tsx:88` · `self-trademark/page.tsx:44,91` · `self-trademark/start/StartFlow.tsx:1938,1949` · `updates/page.tsx:62` · `app/not-found.tsx:9` · `components/coming-soon.tsx:12` · `components/cta-contact.tsx:11` · `components/page-hero.tsx:27`.

**KR-7:** headings with a hard `<br />` break regardless of width: `app/[locale]/HomeClient.tsx:103` and `:134` (`{t("clientsTitle1")}<br />{t("clientsTitle2")}`), `contact/page.tsx:49`, `self-trademark/page.tsx:49`. (`ContactForm.tsx:107` and `components/footer.tsx:40` are not headings: leave them.)

## Target
- Remove the `tracking-tight` token from those class strings. Do not replace it with another tracking value.
- For each `<br />` listed: first confirm it sits inside an `h1`/`h2`; if not, skip it. Replace `A<br />B` with `A{" "}B` (a normal space) and add `text-balance` only if the heading is a single sentence; for two-sentence headings leave the wrap natural (`text-balance` is itself a KR-7 finding there).

## Repo conventions
Headings are plain `<h1>/<h2>` with Tailwind classes, e.g. `components/page-hero.tsx:27`. Translation keys `clientsTitle1`/`clientsTitle2` stay in `messages/*.json`: do not rename or merge keys.

## Steps
1. For each file:line above, delete `tracking-tight` from the `className`. Keep every other class.
2. For each `<br />` above, apply the Target rule.
3. `pnpm exec tsc --noEmit`.
4. Re-run the detector on `app` and `components`: C-6 must be 0.

## Scope bounds
Do not change font size, weight, copy or translation files. Do not touch `tracking-widest/wider` (see plan 004).

## Verification
Screenshots of `/ko`, `/ko/about`, `/ko/practice-areas` at 1280 and 390 px before/after; headings must still fit without overflow. Confirm the `/ko` clients heading still reads as one phrase at 1280 and wraps naturally at 390. Not covered: `/en`, `/ja`, `/zh` heading widths: check one.
