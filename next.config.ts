import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// The public origin ends up in canonical links, hreflang, JSON-LD, OG URLs and the sitemap.
// Without it those all point at http://localhost:3000, so a hosted production build must not
// succeed silently. Local builds only get a warning.
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
if (process.env.NODE_ENV === "production") {
  const problem = !siteUrl
    ? "NEXT_PUBLIC_SITE_URL is not set"
    : !/^https:\/\/[^/\s]+$/.test(siteUrl)
      ? `NEXT_PUBLIC_SITE_URL must be an https origin without a path (got "${siteUrl}")`
      : null;
  if (problem) {
    const message = `${problem}. Set it to the public origin, e.g. https://www.example.com.`;
    if (process.env.VERCEL || process.env.CI) throw new Error(message);
    console.warn(`\n⚠ ${message} Canonical and hreflang URLs will point at localhost.\n`);
  }
}

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/:locale(ko|en|ja|zh)/insights",
        destination: "/:locale/about",
        permanent: true,
      },
      {
        source: "/:locale(en|ja|zh)/self-trademark/:path*",
        destination: "/:locale/filing-in-korea",
        permanent: true,
      },
      {
        source: "/ko/filing-in-korea/:path*",
        destination: "/ko/self-trademark",
        permanent: true,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
