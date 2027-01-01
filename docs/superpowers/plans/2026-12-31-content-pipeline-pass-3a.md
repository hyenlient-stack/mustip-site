# Content Pipeline Pass 3a (publishing prerequisites) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. No commits/pushes/deploys/Telegram sends/Vercel changes/system changes in this run: everything that touches an external service or the machine is prepared as code and a checklist; the owner does the setup steps.

**Goal:** An approval that the build trusts must be signed by a key the AI sessions do not hold; a daily rebuild can withdraw expired content without a push; withdrawal and correction are runbook-ready.

**Architecture:** Ed25519 signatures over a canonical string of an `approved` event, produced only by an approver component (a small non-AI Telegram bot handler, or the owner's terminal CLI with the key) and verified by the gate. The public key's fingerprint is pinned outside the repository (Vercel env) so replacing the key file in git does nothing. The rebuild trigger and the Windows Task Scheduler registration are scripts with dry-run; the hook itself is created later.

**Tech Stack:** Node 24 `node:crypto` (Ed25519), Telegram Bot API over HTTPS with `fetch` (no new dependency), Next.js build env, PowerShell for the scheduler script.

**Spec:** docs/superpowers/specs/2026-12-31-automation-pipeline-design.md sections 3, 5, 8, 10.

## Global Constraints
- Pass 1 and 2 guarantees and tests stay green (unit 246, full e2e 376; `pnpm content:check`; production build exit 0, 24 sitemap URLs, no guide URLs).
- An AI session never reads or prints a private key or a bot token; tests use throwaway keys generated in a temp folder and a local fake Telegram server; no network calls to api.telegram.org in tests or in this run.
- Honest limitation stays written: unless the approver runs as a different OS account or device, a same-user process can read the key. The signature is tamper-evidence plus a real boundary only with account separation (owner's choice at setup).
- No new npm dependencies.
- Messages and logs shown to the attorney are Korean.

## Rulings
- Production (`VERCEL` set or `NODE_ENV=production`) REQUIRES valid signatures on every `approved` event and a pinned key fingerprint `APPROVER_KEY_FPR` (sha256 of the raw public key, hex); if either is missing nothing is published (a blocker `signatures required but no pinned key`). Local runs and tests accept unsigned events unless `CONTENT_REQUIRE_SIG=1`.
- The public key lives in `content/approver.pub` (PEM). The gate verifies the file's fingerprint equals `APPROVER_KEY_FPR`, then verifies the event signature. Rotating a key = new file + new env value + re-sign not needed for old events unless the old key is revoked (an old-key signature is rejected after rotation, so approvals must be re-issued: acceptable).
- Signed string v1 (SUPERSEDED in Wave D by v2, which appends `\n<prev>`, the sha256 of the previous signed line of the file; only v2 verifies): `mustip-approval-v1\n<slug>\n<lang>\n<hash>\n<packHash>\n<by>\n<asOf>\n<expires>\n<at>` UTF-8; signature base64 in the event field `sig`; `sigAlg: "ed25519"`; the ledger schema already allows an optional `sig`.
- The approver handler records an audit trail that is not trusted for security: `ref: "telegram"` and `note: "from#<first 8 hex of sha256(from.id)> message_id=<n>"` (controller ruling in Task 2: the raw Telegram id is never written to the git-tracked ledger). The pack file name is in the `requested` event's `ref`, which must be `review-packs/<file>` (Wave D: the bot refuses any other ref).
- The deploy hook is NOT created in this run. The trigger script reads the hook URL from env `VERCEL_DEPLOY_HOOK_URL` or a file path in `MUSTIP_HOOK_FILE`, never prints it, and has `--dry-run`.

## Review Focus
- An unsigned, wrongly signed, wrongly keyed or replayed (different hash/pack/lang) `approved` line must not publish in production mode.
- Replacing `content/approver.pub` in git must not make forged approvals valid (fingerprint pin).
- A Telegram callback from any account but the owner, an old/stale hash, a revoked guide, or a replayed button press must not write an approval.
- The rebuild trigger never leaks the hook URL in logs or errors.

---

### Task 1: Signing and verification (lib + gate)
**Files:** create `lib/content/sign.ts`; modify `lib/content/ledger.ts` (event schema keeps `sig`, adds `sigAlg`), `lib/content/gate.ts`, `lib/content/env.ts`; tests in `e2e/content-rules.spec.ts` (`signatures` group).
**Produces:** `signingString(ev)`, `signEvent(ev, privateKeyPem)`, `verifyEvent(ev, publicKeyPem)`, `fingerprint(publicKeyPem)`, `generateKeyPair()` for tests/setup; gate option `ctx.requireSig` and `ctx.keyFingerprint`; `approvalState(events, hash, today, errors?, opts?: {verify?: (ev) => boolean})`.
- Gate: in production mode or `CONTENT_REQUIRE_SIG=1`: load `content/approver.pub`, require `APPROVER_KEY_FPR` equal to its fingerprint, verify each `approved` event (an invalid/missing signature = the event is ignored with reason `approval signature missing or invalid`). `content:check` prints "signatures: required/optional, key fingerprint ok/mismatch/absent".
- Tests (RED first): valid signature publishes; unsigned, tampered hash/pack/by/expires/at, wrong lang/slug, other key, replaced pubkey file with the old pinned fingerprint, missing env pin, in production mode (`VERCEL=1`) each do not; local mode unsigned still publishes; fingerprint pin mismatch message; signature does not validate for the same event moved to another language.

### Task 2: Approver component (signing handler, CLI integration, Telegram bot handler)
**Files:** create `scripts/approver/telegram.ts` (thin Bot API client with injectable `baseUrl`), `scripts/approver/handler.ts` (pure decision logic), `scripts/approver/run.ts` (poll loop), `scripts/approver/keygen.ts`; modify `scripts/content/cli.ts` (`approve` signs when `MUSTIP_APPROVER_KEY` points to a key file; refuses in required mode without it), `package.json` scripts `approver:keygen`, `approver:run`, `content:send` (sends the pack to the allowlisted chat after printing recipient/file/text and asking `yes` on a terminal); tests in `e2e/content-rules.spec.ts` (`approver` group) with a local fake Telegram server.
- `keygen`: writes `content/approver.pub` and the private key to a path given by `--out` (default outside the repo: `%LOCALAPPDATA%\mustip-approver\approver.key`), prints the fingerprint to pin in Vercel as `APPROVER_KEY_FPR`, never prints the private key, refuses to overwrite.
- `content:send <slug> [--lang xx]` (Wave D: REQUEST + SEND in one owner-run step: builds the pack in-process, records `requested` with the packHash of those html bytes after `yes`, sends the PDF rendered from the same bytes, never a pre-made file; the message carries the full 64-character hash): needs a TTY; prints recipient id, file names and message text, asks `yes`; sends the pack PDF and a message with inline buttons `승인` / `수정 요청` / `반려` (callback data `approve:<slug>:<lang>:<hash12>`, `corrections:...`, `reject:...`; keep each under 64 bytes: use short ids if needed: store a map file in the approver state folder) via the approver bot token from env `MUSTIP_APPROVER_BOT_TOKEN` (or a file path env); never prints the token.
- `run` poll loop (long polling `getUpdates`, offset persisted in the state folder): for a `callback_query` it checks `from.id` equals the allowlist `MUSTIP_APPROVER_ALLOW` (numeric id), the callback data matches a pending request (ledger has `requested` with that hash and packHash, no later negative event, current file hash equals), then appends the SIGNED event (`approved` with `by` = the file's `reviewedBy`, `asOf` today KST, `expires` +6 months; for corrections/reject a `corrections`/`rejected` event, signed too), answers the callback, edits the message to show the result, sends a Korean receipt. Unknown senders get no reply. A replayed button (already decided) answers "이미 처리됨". Everything on errors is logged without tokens.
- Tests: handler decisions with fake updates (owner/non-owner, stale hash, revoked, replay, wrong lang, expired request), the fake Telegram server end to end for `send` + one callback; the produced event verifies with the public key and the gate publishes it in required mode; no secrets in logs (assert).

### Task 3: Daily rebuild and due digest
**Files:** create `scripts/ops/trigger-rebuild.ts`, `scripts/ops/register-rebuild-task.ps1`, `scripts/content/digest.ts`; package.json `ops:rebuild`, `content:digest`; docs `docs/ops/daily-rebuild.md`; tests in `e2e/content-rules.spec.ts`.
- `trigger-rebuild.ts`: POST to the hook URL (from env or file), 10 s timeout, retry twice, exit code 0/1, `--dry-run` prints `would POST to <host only>`; never prints the URL path/token even on errors; tests with a local server (success, 500, timeout, URL never in output).
- `register-rebuild-task.ps1`: registers a Task Scheduler task `mustip-daily-rebuild` (daily 06:10 KST, run whether or not on battery, start when available if missed, do not start a second instance, hidden) calling `node scripts/ops/trigger-rebuild.ts`; supports `-WhatIf` and `-Unregister`; without `-Force` it only prints what it would do (as implemented: `-Force` registers or, with `-Unregister`, removes; there is no `-Confirm`/interactive prompt); NOT run in this task.
- `content:digest`: prints a Korean list of published guides with `reviewDue`, approval `expires` and fact `effectiveUntil` within 30/14/7 days or overdue, sorted by date (exit 0); used by the router bot later; test with fixtures and a temp copy.
- `docs/ops/daily-rebuild.md`: what the hook does, how the owner creates it in Vercel (Project Settings > Git > Deploy Hooks: label, branch main) and stores it (file under `%LOCALAPPDATA%\mustip\hook.url`, ACL), registers the task, tests it, and removes it; the Vercel environment variables to set (`APPROVER_KEY_FPR`); a checklist for "before the first publish".

### Task 4: Runbooks, CLAUDE.md, verification, independent attack
- Update `CLAUDE.md` (under 80 lines), `README.md`, `docs/ops/correction-runbook.md` for signatures, approver commands, key handling (revocation checklist: rotate key, update `APPROVER_KEY_FPR`, revoke in BotFather), the account-separation option and its honest limits, and a "first publish" checklist in `docs/ops/first-publish.md` (approve flow end to end, env pin, hook, Search Console sitemap submit, announcement checks).
- Full evidence (tsc, lint, unit, `pnpm content:check`, `pnpm test:e2e`, production build) and a fresh `fable` red-team on signatures/handler/trigger (forgery, replay, fingerprint pin bypass, token/URL leakage, TTY and prompt bypass, non-owner callbacks, malformed updates), fix Critical/Important, re-verify, report.
