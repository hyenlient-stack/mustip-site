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
| `pnpm content:pack <slug> [--lang xx] [--no-pdf]` | Build a review pack (never touches the approval ledger) |
| `pnpm content request <slug> [--lang xx] [--again]` | Build the review pack and record a `requested` ledger event; prints the 12-character confirmation code. Refuses for text that is approved and live unless `--again` |
| `pnpm content approve <slug> [--lang xx] <code12>` | Attorney only, in their own interactive terminal |
| `pnpm content revoke <slug> [--lang xx] <reason>` | Withdraw a guide file (warns if any content file is malformed) |

## Guides

Guides live in `content/guides/<slug>/<lang>.md`; Korean is the master. `lib/content/gate.ts` is the only place that decides what is public, and approvals are recorded in `content/reviews/<slug>.jsonl`. A page that breaks a rule is withdrawn and the build continues; a malformed guide, glossary or ledger file fails the build (except while `content/HOLD` is present). Dates, revocations and HOLD take effect at the next deploy (see the known limitation in `CLAUDE.md`). The language of `pnpm content` and `content:pack` is given only as `--lang ko|en|ja|zh` (default `ko`); `pnpm content` always uses the real KST date (it ignores `CONTENT_TODAY`). Reverting a file to an older approved text does not republish it: the newest approval wins. Requires Node 22.18 or later (the scripts run as TypeScript through Node's type stripping).

## Documents

- [`CLAUDE.md`](CLAUDE.md): rules for AI assistants working in this repo
- [`docs/ops/correction-runbook.md`](docs/ops/correction-runbook.md): how to take content down (Korean)
- [`docs/superpowers/specs`](docs/superpowers/specs): design decisions, including the content pipeline
- [`docs/seo-geo-progress.md`](docs/seo-geo-progress.md): SEO/GEO progress
