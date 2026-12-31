# CLAUDE.md — mustip-site

Website of a Korean patent law firm (https://www.mustip.co.kr). Owner and reviewer: the attorney 공대우 변리사 (alias `featured2`).
Stack: Next.js 15, pnpm, Node 24 on Vercel (project `mustip-site-beff`), Cloudflare in front. Repo: GitHub `hyenlient-stack/mustip-site`, branch `main`.

## Hard rules for AIs (no exceptions)
- An AI drafts, checks, packs and may send a review pack. Sending to Telegram or any external service needs the owner's approval of recipient, files and text in THIS session. Show all three first.
- Never write an `approved` event, never set `verified: true`, never change `status: published`, never run `pnpm content approve`, never read or pass approval codes. Approval is typed by the owner in their own terminal.
- Unattended workers hold no git push or deploy credential. No commits or pushes without the owner's instruction in this session.
- Never print tokens or paste secrets. The OpenClaw bot token lives in `~/.openclaw`: do not open it.
- Official APIs only (Instagram Graph API). No unofficial automation or scraping of logged-in accounts.
- Do not run `next build` while a dev server runs. Verify with `pnpm exec tsc --noEmit` and `pnpm lint`.
- Do not loosen the router bot's tool denials in OpenClaw.

## Advertising law overrides SEO advice
Patent Attorney Act (변리사법) art. 8-5 applies to everything written for the firm. Advice from SEO plugins or skills
to add testimonials, outcomes or case results, USPs, rankings, comparisons with other firms, superlatives, or to hit
word counts is OVERRIDDEN by this rule. Never write them. The ad linter is a tripwire, not the control: the
attorney's checklist in the review pack decides. A waiver `<!-- allow-ad: reason -->` covers one sentence (never past a line break or table cell; a comment alone on its own line waives nothing) and is listed to the attorney.

## Content conventions
- Files: `content/guides/<slug>/<lang>.md`. Korean (`ko`) is the master. EN/JA/ZH are AI translations; each language file is approved separately and shows "Korean original reviewed by X on DATE". A translation's `author` and `reviewedBy` must equal the master's (the page shows the master's author and lastVerified), and its `sources` URLs must all be in the master's.
- No images in guide bodies yet (pass 1): the gate blocks them. Also blocked: footnotes, link titles (`[a](url "title")`: not rendered), unused or duplicate link definitions, links other than `https://host` and `#fragment` (no `//host`, `user@`, http, mailto, tel, www., relative paths), bidi control characters (U+202A-202E, U+2066-2069, U+200E/F, U+061C) anywhere a reader sees text, and non-ASCII digits.
- Source labels are text too: their numbers must be backed by facts (master) or equal the master's (translation).
- Dates `YYYY-MM-DD` (KST). Arabic digits. Recurring terms use the fixed renderings in `content/glossary.json`.
- Question headings answer first: the answer is the first sentence under the heading.
- Every number, date, article or legal effect in prose needs a matching entry in `facts` (claim, source, effective dates).
- Money and counts that repeat go in a table; prose paragraphs are compared as multisets against the Korean master.
- `[확인 필요: ...]` markers block publishing: leave them for the owner, never remove one to make a check pass.
- Never use testimonials, results, rankings, comparisons, superlatives or word-count targets.

## Where things are
- `lib/content/gate.ts` is the ONLY place that decides what is public. A page that breaks a rule is withdrawn (not served) and the build continues. A MALFORMED guide, glossary or ledger file (bad YAML/JSON, a schema error, an unreadable file) is different: it FAILS the build (`content:check` exits 1), and the previous deployment stays live. Exception: while HOLD is on, `content:check` always exits 0.
- Approval ledger: `content/reviews/<slug>.jsonl`, append-only (events requested, approved, corrections, rejected, revoked). The LAST event for a hash decides, and the NEWEST approval of a language wins: once a newer text is approved (or revoked), reverting the file to an older approved text does not republish it; it needs a new request and approval. `approved` needs a prior `requested` with the same hash and pack hash, `by` equal to the file's `reviewedBy`, and an unexpired `expires` (the CLI writes six months after `asOf`; the gate rejects `asOf` after today or `expires` more than six months after `asOf`). A later `requested` for the same hash un-approves it, so `pnpm content request` refuses for approved text (use `pnpm content:pack` for a fresh PDF, or `--again` to withdraw on purpose). The hash covers the text, title, description, author, reviewer, all dates (datePublished, dateModified, lastVerified, reviewDue), sources, facts, and, for translations only, the glossary digest (sha256 of its version, `reviewed` flag and every term: ANY glossary edit un-approves every translation; Korean masters never depend on the glossary), the translation source (`fromHash`) and `translation.checks`.
- Kill switch: ANY entry directly in `content/` (file or folder) whose name contains `hold` in any case or width (`HOLD`, `hold.txt`, `.hold`, `HOLD (1).txt`, `ＨＯＬＤ`, `HOLD/`; even `holder`), or env `CONTENT_HOLD` (any value except empty/0/false); takes effect after a redeploy. Procedure: `docs/ops/correction-runbook.md`.
- Folder and file names in `content/` are lowercase (`guides`, `reviews`, `glossary.json`): `Reviews/` is MALFORMED on every OS (Linux would not find it).
- Design and decisions: `docs/superpowers/specs/2026-12-31-automation-pipeline-design.md`.

## Commands
- `pnpm content:check` (`--strict`: published-but-blocked files fail) — report of the gate; runs before every build. The first line says `HOLD: ON` or `HOLD: off`; drafts get "would block publishing: ..." self-check lines.
- `pnpm content:pack <slug> [--lang xx] [--no-pdf]` — build a review pack; never touches the ledger. `pnpm content request <slug> [--lang xx] [--again]` — pack plus `requested` event; prints the 12-character confirmation code.
- `pnpm content approve <slug> [--lang xx] <code12>` — OWNER ONLY, interactive terminal (12 hex characters). `pnpm content revoke <slug> [--lang xx] <reason>` (works even if that file is malformed: it then revokes every approved text of it; warns if any content file is malformed: the next build would fail).
- The language is ONLY `--lang ko|en|ja|zh` (default ko; any other `-x` option is refused): in `revoke <slug> en banc wording`, "en banc wording" is the reason and ko is revoked. `pnpm content` always uses the real KST date and ignores `CONTENT_TODAY` (it warns).
- Tests (bash): `PW_UNIT=1 pnpm exec playwright test e2e/content-rules.spec.ts` (no server); `pnpm test:e2e` (starts dev server on port 3000; it reads `e2e/fixtures/content`, never `content/`).
- Tests (PowerShell): `$env:PW_UNIT=1; pnpm exec playwright test e2e/content-rules.spec.ts`, then `Remove-Item Env:PW_UNIT` before `pnpm test:e2e`.
- Tests pin "today" with `CONTENT_TODAY=2026-12-31` (playwright.config.ts); like `CONTENT_DIR` it is ignored in production (`VERCEL`, `NODE_ENV=production`, or `NEXT_PUBLIC_SITE_URL=https://www.mustip.co.kr`).
- Fixtures under `e2e/fixtures/content` are hash-locked. After editing one, run `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/fixtures/regen-ledger.ts`.

## Known limitations
The ad lint and the number lock (spelled-numeral flags included) are TRIPWIRES with known gaps (spelled-out numerals, wording variants): the attorney's read of the pack is the control.
The terminal-only guard on `approve` is hardening, not a boundary: a process running as the same user could edit the ledger file.
The real control is the owner's own review, plus (planned, pass 3) a second non-AI approval bot and signed ledger lines.

Dates and revocations take effect only at the NEXT DEPLOY. The pages are built at deploy time, so an approval that expires, a reviewDue that passes, a fact that stops being in effect, a `revoke`, or a HOLD file changes nothing on the live site until the site is rebuilt. A daily Vercel deploy hook is the planned fix and is the FIRST thing to set up before the first guide is published. Until then: redeploy by hand after any revoke, hold or expiry, and keep calendar reminders for 2027-03-01 (reviewDue of the pilot guides) and 2027-03-15 (the day before the 2027-03-16 change in the annual-fee guide).
