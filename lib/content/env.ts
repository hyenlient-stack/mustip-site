// lib/content/env.ts
// The one production guard of the content system. Test-only switches (CONTENT_DIR, CONTENT_TODAY)
// are ignored whenever this returns true, so a stray variable can never point the real site at the
// fixtures or freeze its clock.

/** The public URL of the real site (lib/site.ts and next-sitemap.config.js use the same value). */
export const PRODUCTION_SITE_URL = "https://www.mustip.co.kr";

/**
 * True on Vercel (VERCEL is set in its builds and functions), under NODE_ENV=production (next build,
 * next start), and when NEXT_PUBLIC_SITE_URL is the production URL. The last one covers the parts of
 * a production build that run outside Next: `prebuild` (content:check) and `postbuild` (next-sitemap,
 * which asks scripts/content/manifest.ts for the published guides) do not get NODE_ENV=production.
 */
export function isProductionRuntime(): boolean {
  if (process.env.VERCEL) return true;
  if (process.env.NODE_ENV === "production") return true;
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "") === PRODUCTION_SITE_URL;
}
