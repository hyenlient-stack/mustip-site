# SEO/GEO progress log (mustip.co.kr)

Last updated: 2026-12-30 (items a-i done). Newest status first inside each section. Design: `docs/superpowers/specs/2026-12-29-seo-geo-phase1-design.md`.

## Roadmap
1. Technical SEO/GEO: **in progress** (this file)
2. Content system (MDX blog, attorney authors, AI draft + attorney review): not started
3. Naver blog drafts (semi-automated, a person posts): not started
4. Off-site signals (Google Business Profile, Naver Place, IP directories): not started

## Phase 1 checklist
| # | Item | Status | Notes |
|---|---|---|---|
| a | Hide placeholder article, no build-time lastmod, Article + Person JSON-LD, llms.txt | DONE | commit `ffe1a5e`, pushed |
| b | Production canonical/sitemap/robots point at `https://www.mustip.co.kr` | DONE | Vercel env `NEXT_PUBLIC_SITE_URL` set on `mustip-site-beff` (Production), redeployed 2026-12-29; verified live |
| c | Sitemap index no longer lists itself | DONE | commit `6596730`, pushed, deployed, verified |
| d | Cloudflare AI-bot block off, robots.txt back to the site's own rules | DONE | owner set Search/Training/Agents to Allow in Cloudflare (Security > Settings > AI Crawler and Agent access policies); live robots.txt now has 0 `Disallow: /` lines and the site's own Allow rules; verified 2026-12-30 |
| e | Duplicate Vercel project `mustip-site` (only `mustip-site.vercel.app`, no env vars, failed every build) | DONE | owner chose to disconnect Git only; disconnected 2026-12-30, project and URL kept; reconnect in Vercel if ever needed. `mustip-site-beff` stays connected |
| f | Register Google Search Console (domain property), submit `https://www.mustip.co.kr/sitemap.xml`, request indexing of home pages | DONE (check back) | domain property verified and sitemap submitted 2026-12-30 (status 성공, discovered pages 0 right after submit: normal for a sitemap index; re-check in 1-2 days, expect ~29). Indexing requested 2026-12-30 for /ko /en /ja /zh. Google had crawled /en on 2026-12-29 07:21 (before the canonical fix): declared canonical 없음, Google-selected = the URL itself. After the recrawl the declared canonical should read https://www.mustip.co.kr/en |
| g | Register Naver Search Advisor, submit sitemap | DONE (check back) | site `https://www.mustip.co.kr` registered and ownership verified 2026-12-30 via the meta tag (commit `719a18e`); `sitemap.xml` submitted 2026-12-30 11:07. Optional: 요청 > 웹 페이지 수집 for /ko. Check the 리포트 menu in a few days |
| h | Register Bing Webmaster Tools | DONE (check back) | site imported from Google Search Console 2026-12-30 (Bing property is `https://mustip.co.kr/`); `https://www.mustip.co.kr/sitemap.xml` submitted manually, status Processing. Bing says reports take up to 48 h. Later: AI Performance (Beta) shows Copilot citations |
| i | Install claude-seo plugin and audit the live domain (4 locales) | DONE (audit), fixes TODO | plugin v3.0.1 installed at user scope 2026-12-30 (needs `/reload-plugins` to appear in a session); its full crawler was not used (needs ~40 Python packages), the checklist was run by hand. Report: `plans/026-seo-geo-audit.md`. Top fixes: FAQ answers missing from server HTML, conflicting x-default header, hreflang to redirect pages |
| k | Apply audit fixes 1-3 (FAQ in HTML, `alternateLinks:false`, hreflang `locales`) and 6-7 (noindex + sitemap) | DONE in working tree, NOT committed or deployed | tsc, lint and all 51 e2e tests pass. Next: commit, push, then verify on the live site (see `plans/026-seo-geo-audit.md`, "Status of the fixes"). Then item 4 (home titles, needs the firm's wording) |
| j | Add firm facts to schema: Naver blog / LinkedIn / Naver Place URLs, founding year, official ja/zh firm names | WAITING on owner | fields stay omitted until provided |

## Facts worth remembering
- Production project: Vercel team `hanadads-projects`, project `mustip-site-beff`, domain `www.mustip.co.kr` (apex 307-redirects to www). Behind Cloudflare.
- Vercel CLI is logged in as `hyenlient-7506` (2FA was reset 2026-12-29). Read logs: `npx vercel inspect <dpl_id> --logs --scope hanadads-projects`.
- The build fails by design when `NEXT_PUBLIC_SITE_URL` is missing (`next.config.ts`).
- Verified-live check: `curl https://www.mustip.co.kr/en | grep canonical`, `/sitemap.xml`, `/robots.txt`.
- Do not run `next build` while the dev server runs; use `tsc --noEmit`.
