# mustip-site

Website of a Korean patent law firm (https://www.mustip.co.kr), in Korean, English, Japanese and Chinese, with a guide section whose pages are published only after the attorney's review.

**Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, next-intl, next-sitemap, Playwright. pnpm; Node 24 on Vercel (Cloudflare in front).

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server on port 3000 |
| `pnpm build` | Production build (`prebuild` runs `pnpm content:check`; `postbuild` generates the sitemap) |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint |
| `pnpm exec tsc --noEmit` | Type check (use this instead of `build` while a dev server runs) |
| `pnpm test:e2e` | Playwright end-to-end tests (use fixtures in `e2e/fixtures/content`, not `content/`) |
| `PW_UNIT=1 pnpm exec playwright test e2e/content-rules.spec.ts` | Unit specs, no server needed (PowerShell: `$env:PW_UNIT=1; pnpm exec playwright test e2e/content-rules.spec.ts`) |
| `pnpm content:check [--strict]` | Report which guide files are published, draft, pending approval or withdrawn (first line: HOLD state) |
| `pnpm content:new <slug> --title "<title>" [--lang ko]` | Create a draft guide scaffold at `content/guides/<slug>/ko.md` (never overwrites; `status: draft` with `[확인 필요]` markers, so it cannot publish as generated). Writing rules: `docs/content/style-guide.md`; project skill: `.claude/skills/write-guide` |
| `pnpm content:translate-prep <slug> --lang en\|ja\|zh` | Create a draft translation skeleton `content/guides/<slug>/<lang>.md` from the Korean master (same block structure; link targets kept; every table cell with a unit word or label becomes a `[번역 필요: <cell>]` marker that keeps the number, only pure-number cells are copied; `status: draft`) and a Korean translator brief `<lang>.brief.md` (the loader ignores exactly `en\|ja\|zh.brief.md`). Never overwrites; the language is given only with `--lang` |
| `pnpm content:fees <table-id> [--lang ko\|en\|ja\|zh] [--as-of YYYY-MM-DD]` | Print an official fee table from `content/data/fees.json` as Markdown on stdout (source line and note on stderr). Refuses (exit 2) an unknown id or a table whose effective dates do not cover the as-of date (default: today, KST). Tables whose legal start date is not verified carry only `checkedOn` and print `시행일 미확인` (never copy it into a fact's `effectiveFrom`). Never edits a guide or writes a file |
| `pnpm content:pack <slug> [--lang xx] [--no-pdf]` | Build a review pack (never touches the approval ledger) |
| `pnpm content request <slug> [--lang xx] [--again]` | Build the review pack and record a `requested` ledger event; prints the 12-character confirmation code. Refuses for text that is approved and live unless `--again` |
| `pnpm content approve <slug> [--lang xx] <code12>` | Attorney only, in their own interactive terminal |
| `pnpm content revoke <slug> [--lang xx] <reason>` | Withdraw a guide file (warns if any content file is malformed) |
| `pnpm content:send <slug> [--lang xx]` | Owner only (never an AI): request and send in one step. Builds the review pack of the current text, renders its PDF from those bytes, and after `yes` records `requested` and sends that PDF with the full content hash to the owner's Telegram through the approver bot (interactive terminal; refuses `NODE_OPTIONS`; run as the same account as `approver:run`) |
| `pnpm approver:keygen [--out <path>]` | Owner only, once: create the approver key pair (`content/approver.pub` plus a private key outside the repo) and print the fingerprint to pin as `APPROVER_KEY_FPR` |
| `pnpm approver:run` | Owner only: the approver bot loop; turns a button press in Telegram into a signed ledger event |
| `pnpm content:digest` | Read-only list of guides whose approval, `reviewDue` or facts expire soon, plus `재확인 필요`: facts whose `retrievedOn` is older than 90 days or that have a `quote` without `retrievedOn` (`--json`: a `recheck` key per row) |
| `pnpm ops:rebuild [-- --dry-run]` | Ask Vercel for a rebuild through the deploy hook (the daily task runs this) |

## Guides

Guides live in `content/guides/<slug>/<lang>.md`; Korean is the master. `lib/content/gate.ts` is the only place that decides what is public, and approvals are recorded in `content/reviews/<slug>.jsonl`. A page that breaks a rule is withdrawn and the build continues; a malformed guide, glossary or ledger file fails the build (except while `content/HOLD` is present). Dates, revocations and HOLD take effect at the next deploy (see the known limitation in `CLAUDE.md`). The language of `pnpm content` and `content:pack` is given only as `--lang ko|en|ja|zh` (default `ko`); `pnpm content` always uses the real KST date (it ignores `CONTENT_TODAY`). Reverting a file to an older approved text does not republish it: the newest approval wins. In production an approval counts only with a valid signature from the key in `content/approver.pub` whose fingerprint equals the Vercel variable `APPROVER_KEY_FPR` (set it in every Vercel environment, Production and Preview, and never in a `.env*` file: `content:check` fails on that); locally unsigned approvals work. Signed ledger lines form a chain per file (`prev`); a copied, moved, removed or edited signed line makes the file untrusted in production. Signing needs `MUSTIP_APPROVER_KEY` and `MUSTIP_APPROVER_ALIAS`. Requires Node 22.18 or later (the scripts run as TypeScript through Node's type stripping).

## Documents

- [`CLAUDE.md`](CLAUDE.md): rules for AI assistants working in this repo
- [`docs/ops/correction-runbook.md`](docs/ops/correction-runbook.md): how to take content down, corrections, signing-key handling and rotation (Korean)
- [`docs/ops/first-publish.md`](docs/ops/first-publish.md): checklist before the first guide goes live (Korean)
- [`docs/ops/daily-rebuild.md`](docs/ops/daily-rebuild.md): daily rebuild hook and scheduled task (Korean)
- [`docs/superpowers/specs`](docs/superpowers/specs): design decisions, including the content pipeline
- [`docs/seo-geo-progress.md`](docs/seo-geo-progress.md): SEO/GEO progress
