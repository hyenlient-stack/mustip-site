# 020 — Remove dead code and the orphan `insights` translations

**Status:** DONE, merged to main (same commit as 018) · **Flags:** none
**Rules:** housekeeping · canon public-2026.11.06-1 / 2ff9cedd…ab78f · detector 1.0.3

## Done
- Deleted `components/coming-soon.tsx` (no importer; `grep` for `coming-soon`/`ComingSoon` found only the file itself).
- Removed the `insights` namespace (16 keys) from `messages/{ko,en,ja,zh}.json`: a scan of every `useTranslations`/`getTranslations` namespace argument showed it was the only one of 19 namespaces without a user; all four languages had identical namespaces. Text edit with brace matching; the remaining JSON equals the original minus `insights` (asserted per file).

## B-6a ("data-driven component with no loading / error / empty state"), checked by reading
- `contact/ContactForm.tsx`: `loading`, `status` (idle/success/error) and an error message: handled, detector false positive.
- `components/newsletter-signup.tsx`: status ok/error, error text, `!res.ok` handled: false positive.
- `StartFlow.tsx` step-7 submit: `sending` disables the button, `sendError` shows the message: handled, false positive.
