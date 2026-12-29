# 023 — End-to-end tests for the behaviour added in the unslop rounds

**Status:** DONE, merged to main (commit "test(e2e): cover the behaviour added in the unslop rounds") · **Flags:** none
**Result:** 42 tests pass (6 existing + 36 new), `pnpm exec playwright test` against `pnpm dev` (started automatically), about 2.5 minutes.

| File | What it protects |
|---|---|
| `e2e/interaction.spec.ts` | mobile menu backdrop is a button, skipped by Tab, closes the menu · 44×44 hit areas for the header logo, menu and language buttons, a footer link and a CTA pill (hit-tested at the four edges of the box) · contact fields and buttons ≥ 44 px high · press feedback (0.96 on a link and a button; none when disabled, on `.no-press`, or with reduced motion) · `word-break: keep-all` only on `/ko` · no horizontal overflow on 10 phone pages · an element with a bare `border` gets the quiet default colour |
| `e2e/contact-form.spec.ts` | submit disabled until valid + consent · success panel (success tokens) · server error panel (danger tokens, form kept) · invalid e-mail message (API mocked, no mail sent) |
| `e2e/seo.spec.ts` | sitemap alternates per page (all four + x-default, Korean-only, no-Korean, no doubled locale, redirect pages excluded) · html `lang`, canonical, hreflang and shared origin per locale |
| `e2e/helpers.ts` | phone viewport, motion/dev-badge silencer, hit-test helper (visible elements only: the header has desktop and drawer copies) |

## How good are they (mutation check)
Removing the footer `hit-area`, the `html:lang(ko)` rule, or the base border block each made the matching test fail. The first version of the border test did NOT fail (cards and inputs name their own colour), so it was rewritten to use the consent box, which has a bare `border`; it now fails without the base rule.

## Not covered
Visual appearance (colour, spacing) is not asserted; contrast was measured by script during the audit but is not a test. The trademark flow beyond step 1 and the newsletter states have no test.
