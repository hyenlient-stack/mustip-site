# 022 — Fail bad production builds, make lint meaningful, stop tracking generated files

**Status:** DONE, merged to main (commits "feat(build): fail hosted production builds without a valid NEXT_PUBLIC_SITE_URL" and "chore: make lint meaningful, remove dead code, stop tracking generated files") · **Flags:** none
**Origin:** the pre-push production build (plan 021) and the follow-up list the owner approved ("recommended order").

## Site URL guard
`next.config.ts` throws on `VERCEL`/`CI` production builds when `NEXT_PUBLIC_SITE_URL` is missing, is not an `https://` origin, or carries a path; local builds only warn. `lib/site.ts` and `next-sitemap.config.js` share one default (`http://localhost:3000`) and strip trailing slashes. Verified: the four guard cases; a full build with `https://www.example.com/` puts the origin (without the slash) in canonical, hreflang, JSON-LD, `og:image`, the sitemap and `robots.txt`, with no localhost, yourdomain or `//` left.
**The variable still has to be set in the hosting environment.**

## Lint and dead code
ESLint now ignores `.worktrees/**`, `playwright-report/**`, `test-results/**`; `pnpm lint` went from 7,717 problems to 0 errors and 5 warnings (all `<img>`). Removed the unused imports and the dead `initGoods` callback in `StartFlow.tsx` and an unused import in `language-switcher.tsx`. `tsconfig.json` excludes `.worktrees` so `tsc` only checks this project.

## Generated files
`public/sitemap.xml`, `public/sitemap-0.xml`, `public/robots.txt` are no longer tracked and are gitignored; `pnpm build` (postbuild) regenerates them. **Check that the host runs the package `build` script** (it runs the `postbuild` hook); a host that calls `next build` directly would deploy without a sitemap.

## Old worktrees (inspected, partly cleaned)
`feat-i18n-ja-zh` and `feat-og-updates`: fully merged and clean, worktree folders removed (branches kept). Kept: `feat-aeo-geo-seo` (1 commit not in main, present on the remote) and `feat-updates-archive` (11 commits that exist only locally; `git cherry` shows 7 of them are not in main as identical patches, although the features they describe are in main in other form). Nothing was deleted from them; push or archive that branch before ever removing it.
