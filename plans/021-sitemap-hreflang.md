# 021 — Sitemap hreflang alternates were pointing at pages that do not exist

**Status:** DONE, merged to main (commit "fix(seo): build hreflang alternates per page in the sitemap") · **Flags:** none; found by the pre-push production build, not by the UI audit
**Rules:** not a canon rule (SEO correctness)

## Problem
`next-sitemap.config.js` used one global `alternateRefs` list (`{ href: SITE/ko }`, …). next-sitemap appends each page's path to those hrefs, and the paths are already locale-prefixed, so `/en/about` got alternates such as `https://…/ko/en/about`, `…/en/en/about`: addresses that do not exist. Search engines ignore or distrust hreflang clusters whose targets 404.

## Done
`transform` builds the alternates per page: every locale where the page exists plus `x-default` (→ en) when an English version exists. The pages that only exist in some locales are taken from the same `EXCLUDE` list the sitemap already used (`/{en,ja,zh}/self-trademark[/start]`, `/ko/filing-in-korea`, `/*/insights`), so `/ko/self-trademark` lists only `ko` and `/en/filing-in-korea` lists `en, ja, zh, x-default`.

## Verification
Regenerated from a production build: 33 URLs, 0 doubled locale paths, every alternate target is itself a sitemap URL, every page lists itself. The generated `public/sitemap*.xml` and `robots.txt` were restored afterwards (they carry the placeholder domain and are rewritten by every `pnpm build`).

## Not changed
`public/sitemap.xml`, `public/sitemap-0.xml`, `public/robots.txt` are tracked but regenerated on every build; the committed copies are stale. Consider untracking them.
