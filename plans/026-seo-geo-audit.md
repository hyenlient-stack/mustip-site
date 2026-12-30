# 026: SEO / GEO / AEO audit of the live site

Audit date 2026-12-30 · target `https://www.mustip.co.kr` · 29 URLs from the sitemap, each fetched once · method: checklist from the claude-seo plugin (v3.0.1) run by hand with `curl` and a stdlib parser (the plugin's own crawler needs ~40 Python packages and was not installed) · base commit `719a18e`

Not measured: Core Web Vitals (PageSpeed API quota exhausted), backlinks, rankings, real AI-citation tests. Search Console, Naver and Bing were only registered today, so there is no query data yet.

## What already passes
All 29 URLs return 200 · every page has a self-referencing canonical on `https://www.mustip.co.kr` · five hreflang entries per page · no `noindex` · JSON-LD parses on every page · og:image on every page · one `<h1>` on every page but one · descriptions are unique · robots.txt and sitemap are correct · AI crawlers are allowed · `llms.txt` is live.

## Findings, most important first

| # | Severity | Finding | Evidence | Fix |
|---|---|---|---|---|
| 1 | **High** | **FAQ answers are not in the server-rendered HTML.** `FilingFaq.tsx` mounts an answer only when its accordion is open (`{open && …}`), and only the active tab (patent, 11 questions) is rendered. Trademark and design questions and all answers appear only inside JSON-LD and the script payload. Crawlers that do not run JavaScript (most AI crawlers) see 11 bare questions. This is the page foreign agents are meant to find. | `/en/filing-in-korea`: "earliest priority date" appears 0 times outside `<script>`, 3 times inside | Render every category and every answer into the HTML and collapse with CSS or `<details>`; keep the JSON-LD. |
| 2 | **High** | **Two different `x-default` targets.** next-intl adds an HTTP `Link` header whose `x-default` is `https://www.mustip.co.kr/about` (and `/`), which redirects (307) by language, while the HTML says `/en/about`. | response header on `/en/about` | `alternateLinks: false` in `i18n/routing.ts` (hreflang already comes from `pageMetadata`). |
| 3 | **High** | **hreflang points at redirects on the two pages that exist in fewer languages.** `/ko/self-trademark` lists en/ja/zh `…/self-trademark` (308 to `/filing-in-korea`); `/{en,ja,zh}/filing-in-korea` list `ko/filing-in-korea` (308 to `/ko/self-trademark`). Google ignores invalid alternates and the reciprocity breaks. | page `<link rel=alternate>` | `pageMetadata` option `locales`, and pass it on those two pages (plan 021 fixed this for the sitemap only). |
| 4 | Medium | **Home page titles/descriptions carry no keywords or language.** en/ja/zh home title is the identical `MUST Patent Law Firm`; ja/zh/ko descriptions are 43-47 characters. The Korean home `<h1>` is the English tagline "IP is not a cost. It's valuation." | titles of `/en /ja /zh /ko` | Localised titles such as `MUST Patent Law Firm \| Korean patent, trademark and design attorneys in Seoul`, `머스트 특허법률사무소 \| 특허·상표·디자인`, and a Korean `<h1>` or a Korean line under it. Wording needs the firm's approval. |
| 5 | Medium | **Thin pages and no service-level pages.** Home about 200 words (en), practice areas about 360 words (en). There is no page per service (patent, trademark, design, PCT national phase, Madrid, Hague), which is where search and answer-engine questions land. | word counts | Phase 2 (content system). Biggest long-term opportunity. |
| 6 | Medium | **`/updates` is now empty** but is indexed, with an `ItemList` of zero items. | `/en/updates`: 126 words | `noindex` until the first real article, or hold it out of the sitemap. |
| 7 | Medium | **`/ko/self-trademark/start` is a form step** with no `<h1>`, listed in the sitemap. | page and sitemap | `noindex` and remove from the sitemap. |
| 8 | Low | Schema gaps: Organization has no `sameAs`, `foundingDate`; ja/zh use the English firm name; Person has no `image`, credentials; no `Service` schema per practice area. | JSON-LD | Waiting on firm facts (progress item j); `Service` comes with the per-service pages. |
| 9 | Low | Meta lengths: `/en/about` description 214 and `/en/filing-in-korea` 201 characters (truncated in results); filing title 69 characters. | page metadata | Shorten to about 155 and 60. |
| 10 | Low | Security headers: only `Strict-Transport-Security`. No `X-Content-Type-Options`, `Referrer-Policy`, frame protection. | response headers | `headers()` in `next.config.ts`. Not an SEO ranking factor. |
| 11 | Low | Redirects are temporary: apex to www and `/` to `/ko` are 307. | `curl -I` | Make the apex redirect permanent in Vercel domain settings. |
| 12 | Low | One image without `alt` on `/attorneys` and one on `/practice-areas`. | parser | Add `alt` or mark decorative. |

## Status of the fixes
Fixes 1, 2, 3, 6 and 7 are done in the working tree on 2026-12-30 (FAQ in markup, `alternateLinks: false`, `pageMetadata({ locales, noindex })`, noindex on `/updates` while it is empty and on the form step, both also out of the sitemap). Covered by 7 new tests in `e2e/seo.spec.ts`; the whole e2e suite (51) passes. After deploy, check on the live site: no `Link` header on `/en/about`, FAQ answers in `curl` output outside `<script>`, `/en/updates` and `/ko/self-trademark/start` carry `noindex`. Open: 4, 5, 8-12.

## Suggested order
1. Fix 1, 2, 3 together (code, one commit). They are the ones that change what crawlers and answer engines can read.
2. Fix 6 and 7 (a few lines).
3. Fix 4 and 9 once the firm approves the wording.
4. Fix 8 when the firm sends the facts. 10-12 whenever convenient.
5. Phase 2 for 5.

## Re-check
Re-run this audit after the fixes, and again after 4 weeks with Search Console data (queries, indexed pages, hreflang errors).
