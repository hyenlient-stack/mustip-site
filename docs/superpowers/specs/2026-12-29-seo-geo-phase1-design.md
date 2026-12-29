# SEO / GEO / AEO, phase 1: technical foundation

Date: 2026-12-29 · Status: approved by the owner in conversation

## Why
The site (ko/en/ja/zh) is live. Korean clients should find the firm on Google and Naver; foreign
agents and applicants should find, and AI answer engines should cite, the firm's guidance on
entering Korea with patents, trademarks and designs.

## Roadmap agreed with the owner
1. **Technical SEO/GEO** (this document).
2. **Content system**: MDX blog, attorney author pages, AI draft then attorney review, four languages.
   KR content serves domestic clients; EN/JA/ZH content answers foreign agents' questions
   (deadlines, fees, Korea-specific refusals, PCT/Madrid/Hague entry).
3. **Naver blog**: not automatable. Claude prepares a Naver-adapted draft; a person posts it and
   links back to the site article (adapted, not a verbatim copy).
4. **Off-site signals**: Google Business Profile, Naver Place, international IP directories.

## Approach
Diagnose first (claude-seo audit of the live domain), fix known code issues alongside. Search
Console / Naver Search Advisor / Bing are not yet registered, so registration comes first and
Search Console MCP is revisited once data exists.

## Goals / non-goals
- Goals: honest, trustworthy structured data; no unverified content live; correct sitemap signals.
- Non-goals now: blog rendering, new KR guides, author pages, paid SEO tools.
- Anti-goal: anything that makes unverified legal content citable.

## Done in this step
- Placeholder article hidden (`draft` flag in `lib/updates.ts`); it 404s and is out of lists/sitemap.
- Sitemap no longer stamps every URL with the build time.
- Article JSON-LD: `dateModified`, `publisher` by `@id`, `mainEntityOfPage`, `image`, optional author.
- Attorney Person JSON-LD: stable `@id`, `url`, `knowsAbout` from existing specialties.
- `llms.txt` lists the ko/ja/zh entry pages.

## Still open (needs the firm)
Production domain; Naver blog / LinkedIn / Naver Place URLs; founding year; official ja/zh firm
names; attorney credentials. Fields stay omitted until provided.
