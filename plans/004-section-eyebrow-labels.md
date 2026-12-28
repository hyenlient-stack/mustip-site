# 004 — Section eyebrow labels: system or remove (REQUIRES-APPROVAL)

**Status:** DONE, merged as `b61b442` (together with plan 008). Also removed the now-pointless `mt-2`/`mt-3` on each heading that followed a label (verified: -28 px per label, -64 px on self-trademark). Left: `sectionLabel` keys in `messages/*.json` (now unused, safe to delete later); `SelfGuide` screen (StartFlow) not captured visually. Original status: approved — **Route A (remove)**, chosen by the owner 2026-12-28. Executable. · **Flags:** none; the fork is closed. Ignore Route B.
**Scope note:** remove the 7 section eyebrows (about:64, attorneys:217, practice-areas:85, self-trademark/page:41 and :88, updates:59, StartFlow:1937). Leave the step-flow labels (StartFlow:1630,1656,1673,1946) and contact/page:62 unless they sit above a section heading; they are covered by plan 006 for contrast.
**Rules:** DEC-7 (hard), C-4 (detector), ST-5 (soft), UR-1 · canon public-2026.11.06-1 / 2ff9cedd…ab78f · judgement + detector

## Problem
The same small label sits above the `h2` of almost every section, copied class-for-class: `text-sm font-semibold tracking-widest text-blue-600`.
- `app/[locale]/about/page.tsx:64`
- `app/[locale]/attorneys/AttorneysContent.tsx:217`
- `app/[locale]/practice-areas/page.tsx:85`
- `app/[locale]/self-trademark/page.tsx:41` and `:88` (these add `uppercase`)
- `app/[locale]/updates/page.tsx:59`
- `app/[locale]/self-trademark/start/StartFlow.tsx:1937`: `<p …uppercase>SELF GUIDE</p>`, text hardcoded in English, not in `messages/*.json`, so Korean/Japanese/Chinese visitors see English.
Also tracked-caps small labels inside the self-trademark flow: `StartFlow.tsx:1630, 1656, 1673, 1946` and `contact/page.tsx:62` (`text-xs … text-slate-400`; contrast handled in plan 006).
DEC-7: a label above every heading by default is a finding; it is allowed only as a deliberate brand-system element or for a real sequence.

## Decision for the owner
- **Route A, remove.** Delete the eyebrow `<p>` above each `h2` (about, attorneys, practice-areas, self-trademark ×2, updates, StartFlow:1937). Keep the labels in the step flow only where they name real steps. The `sectionLabel` translation keys become unused: leave them in `messages/*.json` and list them for a later cleanup.
- **Route B, keep as a defined system.** Create one `components/section-label.tsx` (tokens from plan 001, sentence case per ST-5 for Latin text, no `uppercase`), use it in the places above, and move the hardcoded `SELF GUIDE` into `messages/{ko,en,ja,zh}.json`. The pattern is then the design system's own, not a default.
Tradeoff: A is cleaner and shorter pages but removes visual rhythm the firm may like; B keeps the look with a single source.

## Steps
Blocked until the owner picks. Then apply A or B to exactly the files above, and `grep -rn "tracking-widest" app components` must return only intentional uses.

## Scope bounds
Do not edit `h2` text, spacing outside the removed `<p>`, or translations beyond the `SELF GUIDE` key under Route B.

## Verification
Screenshots of the seven affected pages (`/ko/about`, `/attorneys`, `/practice-areas`, `/self-trademark`, `/self-trademark/start`, `/updates`) before/after. Detector: C-4 and the DEC-7 signals gone.
