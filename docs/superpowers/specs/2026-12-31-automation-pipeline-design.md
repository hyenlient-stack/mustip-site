# Content pipeline built for automation (guides, blog, Instagram)

Date: 2026-12-31 · Version 2 (revised after two independent reviews) · Status: owner decisions recorded, waiting for the go-ahead to start the 1st pass

## Why
An independent review of the first content system (commit `400b142`, five reviewers) found it not yet trustworthy enough to publish or to automate on: the text rules ran only in `prebuild`, approval was not bound to the text, the number lock compared sets, the advertising lint missed almost every phrase, translations claimed "reviewed by", and the review steps existed as documents instead of machine-readable state. The owner will run several automations on one always-on laptop (a router bot "마케티", Instagram, a homepage blog, maybe a third) with little memory (7.7 GB RAM, 1 GB free is the bot's own threshold) and wants the same discipline on all of them, with an attorney's approval that an AI cannot skip.

Two reviews of version 1 of this design (architecture/automation, and legal-risk/security) agreed on the core and changed the rest. This version records what they changed.

## Goals
1. One gate decides what is public, for every channel, and it is the same code on the site, in the sitemap, in the CLI and in tests.
2. Approval is recorded, bound to the exact text the attorney was shown, and withdrawn automatically when the text, a source or the law changes.
3. Facts trace to a dated source and carry the dates between which they are true.
4. Little memory: short-lived jobs, one at a time; no resident AI process per service.
5. A correction or withdrawal can be done from a phone, without the laptop.

## Non-goals
Replacing the attorney's judgement; a CMS; building the Instagram and blog posters (separate projects that plug into this); automatic statute monitoring in the first versions.

## Anti-goals
An AI session creating an approval, a `verified: true`, or a publication on its own. A public page that differs from what was approved. A number or a post nobody sourced. The bot answering the public.

## Constraints
- 8 GB laptop shared with daily work; OpenClaw refuses a new Claude session under 1,024 MiB free.
- The router bot is configured without file or shell access (`tools.deny` for fs/runtime/automation, `exec.security: deny`). That is a feature: it cannot edit content or write the ledger. Loosening it for convenience is the wrong direction.
- Telegram bots cannot read chat history; approval therefore comes from a button or a typed code handled by a non-AI program, not from scraping.
- Korean Patent Attorney Act art. 8-5 applies to every channel including Instagram. Only official APIs.
- The site is static on Vercel and is rebuilt on push; "today" must be evaluated in KST at build time.

## Approaches considered
| | Approach | Verdict |
|---|---|---|
| A | Harden what exists (wider regexes, checks inside the gate, `status` typed by hand) | Needed as a first step, not enough: approval stays a boolean anyone can set. |
| B | **One gate + hash-bound approval ledger + non-AI approval handler + short-lived jobs in plain folders** | Chosen. |
| C | Workflow engine or CMS | Resident service, too much RAM for this laptop, new tool for the attorney. Not now; B's files can move onto one later. |

## Design (approach B, v2)

### 1. One gate (`lib/content/gate.ts`)
`evaluate(item, today)` returns `{state, blockers[]}`; `today` is the KST date passed in. It composes: schema; author and reviewer keys exist (and if the same person, the page says "작성·검수"); the approval ledger; all text rules over title, description and body (dates, numbers and units, links, glossary, advertising, markers); translation integrity; fact effective dates; `reviewDue`. The site runtime, the sitemap manifest, the footer and `content:check` all call it. `content:check` only reports what the gate decided. States (`draft`, `in_review`, `approved`, `published`, plus `stale`, `due`) are derived, not typed. `status` stops being a field people edit.

### 2. Canonical hash
One hash per language file over: NFC-normalised title, description, body, fact claims and sources (not the `verified` flags, which are derived from the ledger), `author`, `reviewedBy`, `reviewDue`, each fact's effective dates, and the glossary version. Whitespace-only edits do not change it. A translation has its own hash and records the master's hash it was made from. Today's body-only 16-hex `masterHash` is replaced.

### 3. Approval ledger
`content/reviews/<slug>.jsonl`, append-only, one event per line: `requested | approved | corrections | rejected | revoked`, with `hash`, `packHash`, `asOf` (the date the law was checked), `expires`, `by` (alias, never a name with case details), `ref` (Telegram message id) and a signature.
- `approved` counts only if a `requested` event with the **same hash and packHash** exists; the latest event for a hash wins, so `revoked` and a later `rejected` beat an old `approved` (a revert can never revive old text silently).
- The review pack is rendered from a frozen snapshot and prints the hash on every page; everything that is hashed is shown in the pack (sources, alt text, captions, translations).
- Approval carries `asOf` and an expiry. A guide approved in December is not deployable unchanged after the law's effective date it depends on (fact effective dates, §4).
- **Who may write `approved`:** only a non-AI handler (§5). In the first version this is enforced as tamper-evidence, not tamper-proofing: the same Windows user runs everything, so the design says so honestly, signs the lines with a key kept outside the repo, and the Vercel build verifies them with the public key. An AI-written line without a valid signature simply does not count.
- The repository is private. Notes never carry client details.

### 4. Facts with sources and effective dates
Each fact has a quoted source text, the article, the retrieval date, and `effectiveFrom` / `effectiveUntil`. The gate flags a page whose "current" fact ends on a date that has passed or begins after today (for example the current patent-restoration rules end on 2027-03-16 and the amended rules begin). Statute drift is checked at first by hand: a dated quote and a monthly reminder to re-check. An automatic watcher can come later through the official statute Open API (versions are keyed by effective date) rather than by rendering law.go.kr, which is JavaScript-heavy and noisy.

### 5. Approval handler (non-AI)
A small script, no model, on a **second Telegram bot token** (a second poller on the router's token would conflict). It sends the pack with buttons (approve, corrections, reject) whose callback data is `approve:<slug>:<hash12>`, checks `from.id` against an allowlist, and writes the signed ledger line and a receipt to the attorney. If buttons are not workable, the pack prints a short code derived from the hash and a secret the AI never sees; the attorney types it. The router bot (an AI) never writes the ledger and never publishes; it can chat and send status.

### 6. Text rules that actually lock
- **Numbers and units:** NFKC-normalise (full-width digits), include numbers in code spans and fences, extract `(number, unit)` pairs. Compare per table cell in order and per prose block as a multiset. House rule so this is achievable: Arabic digits always, no 万 or "million", a fixed unit map (개월, month(s), か月, 个月; 년, year(s); 원, KRW; 제N조, Article N; 배, ×N), dates as YYYY-MM-DD. Every body number must be covered by a fact that names the same number and unit.
- **Fee tables are generated from structured data**, not translated, so a swapped row cannot happen in a translation.
- **Advertising and wording lint is a tripwire**, applied to emphasis-stripped text including title, description, source labels and image alt text, with a broad per-language pattern set and recorded per-line waivers for legitimate disclaimers. The attorney's checklist in the pack is the real control.
- Title and description get the same number, date and marker checks.

### 7. Translations
The Korean text is the approved text. A translation inherits author, reviewer and verification date from the master and says "Korean original reviewed by X on DATE"; it is never labelled as reviewed itself. `translation.checks` are computed by the gate from the rules above and from a stored check report; they are not typed. A back-translation or second-model report is kept as an aid but is not treated as proof: a second model shares the first's errors. A language is published only after an explicit attorney decision for machine translation in that language is in the ledger, and the glossary is reviewed.

### 8. Freshness, correction, withdrawal
- `reviewDue` is required to publish. A daily rebuild (a Vercel deploy hook called by Task Scheduler or a cron service) re-evaluates the gate with the KST date, so due, stale and effective-date changes take effect without a push. Overdue content is withdrawn, not just bannered (a fee table that may be wrong should not stay live).
- A failing page **drops out and an alert is sent**; the build does not fail for the whole site because one guide failed. Only a malformed file fails the build.
- **Kill switch:** a `content/HOLD` file (or `CONTENT_HOLD=1` in Vercel) makes the gate publish nothing. A written runbook lists: Vercel rollback, the HOLD switch, deleting the Instagram post, and requesting removal from Google and Naver. Withdrawn pages return 410 or a noindex tombstone with a dated correction notice; each guide shows a change log.

### 9. Jobs and workers
Jobs are JSON files in folders `pending/ running/ done/ failed/` under `%LOCALAPPDATA%` (outside git), moved by atomic rename. One runner started by Windows Task Scheduler (settings: do not start a new instance if running, run after a missed start, run on battery) takes a lock file with PID and start time, checks free memory and defers below the bot's threshold, retries three times, then moves to `failed` and sends a Telegram alert. The ledger stays in git. Job types: `review_request`, `apply_corrections`, `translate`, `publish_request`, `post_instagram`, `due_digest`. Fetching external text (statutes, pages) runs in a worker with no write access outside a quarantine folder; a script, not an AI, captures quotes and hashes; only official domains; Instagram comments and DMs are never read by an AI.

### 10. Roles and secrets
- `CLAUDE.md` and a content style guide state the hard rules (an AI drafts, checks, packs and sends; it never writes `approved`, `verified`, `published`).
- Unattended workers hold no git push or deploy credential. Pushes happen in an interactive session with the owner's instruction, or by a deploy script triggered by a valid signed approval.
- Secrets inventory: Telegram tokens, Instagram token (about 60-day lifetime, refresh job with expiry alert), signing key, git and Vercel sessions. Windows disk encryption on, the OpenClaw config backups (which hold the bot token in plain text) protected, and a revocation checklist (BotFather, Meta, GitHub, Vercel).
- The router bot keeps its no-file, no-shell configuration and an allowlist of numeric Telegram ids; private chats only; forwarded messages and attachments are data, not instructions.

### 11. Derived content (Instagram, Naver, news) — deferred until one guide is live
Rules recorded now so nothing is built against them later: derived items carry `from: {guide, hash}`; numbers, dates and terms must occur in the approved source; the item is approved as the **final rendered output** (images, caption, hashtags from an allowlist) with a mandatory "as of" date, a general-information line and the firm name; the source guide going stale withdraws the item; the bot never replies, comments, likes or sends DMs to the public; Instagram posts use only the official Graph API with an idempotency record so a crash cannot double-post. Naver blog automation is not promised (an official write API is not confirmed).

## Stage map
| Stage | Automated | Human gate |
|---|---|---|
| Topic intake | yes | owner picks |
| Research (quarantined fetch, scripted quotes) | yes | |
| Draft (ko) | yes (AI) | |
| Self-check (gate in draft mode) | yes | |
| Review request (pack + Telegram) | yes | |
| Corrections | assisted | attorney replies |
| **Approval (signed, hash-bound)** | non-AI handler only | **attorney** |
| Translate and check | yes | attorney's per-language decision |
| **Deploy** | triggered by valid approval | **owner confirms** |
| Derived posts | later | **attorney approves each rendered post** |
| Freshness and law changes | daily gate run | attorney re-approves |

## Phasing
- **1st pass (before any attorney review or publication):** `gate.ts` with every text rule and KST `today`; canonical hash and a minimal ledger with `requested`/`approved`/`revoked` and the request-bound approve command (signature and the non-AI handler come in the 3rd pass; until then the first guide is published only by an interactive session with the owner's explicit say-so); number/unit lock with house rules; broader lint with waivers; title, description and fact checks; translation labelling and inheritance; key and date validation; `reviewDue` and effective dates required; `dynamicParams = false`; ignore `CONTENT_DIR` in production; `singleTilde: false`; `HOLD` switch; minimal `CLAUDE.md`; corrections to the three drafts; a test for every guarantee that fails when the guarantee breaks.
- **2nd pass (screen quality):** header and in-context links, print stylesheet, table accessibility and phone cue, table of contents and heading anchors, trust block (linked names, `<time>`), line length, tabular numerals, language-switcher notice, 410/tombstone page and change log.
- **3rd pass (automation):** non-AI approval handler on the second bot with signatures verified in the build, job folders and runner, daily rebuild hook, translation tooling and structured fee tables, source quotes with effective dates and the reminder job, style guide and a `write-guide` skill that overrides the SEO plugins' advice on testimonials, outcomes, comparisons and word counts, runbooks (correction, withdrawal, secrets), then derived content.

## Decisions recorded (owner, 2026-12-31)
- A page that breaks a rule is withdrawn and an alert is sent; the site build does not fail for it.
- Approval in the 1st pass is typed by the owner in the owner's own PowerShell window (`pnpm content approve <slug> <first 8 characters of the hash printed in the pack>`); an AI session never runs it. The second-bot buttons replace this in the 3rd pass. A code printed in the PDF was considered and rejected as the primary control, because the AI builds the PDF and so knows the code.
- The daily-rebuild deploy hook on Vercel may be created; the owner is told once more right before it is created.
- Run on this laptop first; move or split later if it is not enough.

## Open questions (owner or attorney)
- Can OpenClaw route inline-button callbacks to a script, and can a second bot run next to it? (Test before building §5.)
- Is crediting the attorney as **author** of an AI-drafted guide acceptable under the attorney association's rules? (Attorney to confirm; the page can say "reviewed by" only.)
- Pre-screening or identification duties for social posts under art. 8-5; whether hashtags or DMs count as solicitation; PIPA duties for newsletter emails and stored Telegram ids; exposure from machine translations abroad.
- Who holds the git push credential, and can a Vercel deploy hook be created for the daily rebuild?
