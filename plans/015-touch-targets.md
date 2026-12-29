# 015 — Touch targets under 44 px on phones (REQUIRES-APPROVAL)

**Status:** DONE, merged to main (commit "feat(ux): 44px touch targets and press feedback"). Owner chose the hybrid on 2026-12-29: `@utility hit-area` (centred ::before of at least 44×44, look unchanged) on the header logo/menu/language button, footer links, CTA pills, the update/restart text buttons and the newsletter consent label; visible `min-h-11` on contact fields, reply toggles, submit and the trademark-flow buttons; footer row gap 8→24 px so extended areas do not overlap. Verified for 56 small-looking targets at 390 px by sampling the four edge points of the 44×44 box with `elementFromPoint`: all resolve to the element; the only misses were the Next.js dev indicator (dev only). Not covered: desktop (KR-3d is soft and was not filed), landscape phones, a screen reader pass. Known side effect: header text anti-aliasing switches from greyscale to subpixel in headless screenshots (no position or colour change). · **Flags:** fork closed. Was: REQUIRES-APPROVAL (fork below); TOUCHES-DS
**Rules:** KR-3 (hard: 44×44 px hit area on touch screens, neighbours must not overlap); KR-3d is the soft desktop version and is not filed · canon public-2026.11.06-1 / 2ff9cedd…ab78f (re-read and re-verified 2026-12-29) · measured in Chromium against `main` after plan 012

## Problem (measured at 390 px, interactive elements, inline text links excluded: 9 of those are exempt under WCAG 2.5.8)
| Element | Size now | Where |
|---|---|---|
| Logo link | 100×32 | `components/header.tsx:63` |
| Menu button | 40×40 | `header.tsx:140` (`h-10 w-10`) |
| Language switcher button | 62×24 | `components/language-switcher.tsx:71` (`text-xs … py-1`) |
| Footer links | 64–80×20 | `components/footer.tsx:64,67` |
| Primary pill buttons ("문의하기", "상담 문의", "Contact Us") | 92–111×40 | `cta-contact.tsx`, `HomeClient.tsx` |
| "주요 고객사 보기" / "View Our Clients" | 134–148×42 | `HomeClient.tsx` |
| Contact form inputs / select / reply toggles | 316×36–38, 154×38 | `contact/ContactForm.tsx` |
| Privacy checkbox | 13×16 | `ContactForm.tsx` |
| Submit | 316×40 | `ContactForm.tsx` |
| Trademark flow option buttons, "이전" | 42 / 40 px high | `StartFlow.tsx` |
| "처음부터 다시 시작", "자세히 보기 →" | 34 / 20 px high | `StartFlow.tsx`, `updates/page.tsx` |

## Decision for the owner
- **Route A, grow the visible size** (e.g. `min-h-11`, `py-3`) on buttons, inputs and toggles: simple and honest, but pill buttons, inputs and the header get 2–8 px taller, so the look changes.
- **Route B, grow only the hit area, not the look**: keep sizes and add an invisible extension (`relative` + `before:absolute before:-inset-x-2 before:-inset-y-3`) to small links and the header controls; grow inputs and the submit button visibly (controls are the case where a taller field also helps typing). Fewer visible changes, a little more markup. Neighbours must not overlap, so the footer links need 12 px of gap.

Recommendation: B for links and header controls, A for form fields and the checkbox row (make its label the hit area).

## Steps
Blocked until the owner picks. After the decision: add one shared utility to `app/globals.css` (`@utility hit-area`) rather than editing each element separately, apply it, then re-run the measurement script (all non-inline targets ≥ 44×44 at 390 px).

## Verification
Re-measure at 390 px; screenshots of header, footer, contact form and the trademark flow before/after; tab through the page to confirm focus rings are not clipped by the extended areas.
