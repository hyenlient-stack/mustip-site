/** @type {import('next-sitemap').IConfig} */
// Same default and normalisation as lib/site.ts, so the sitemap and the pages never disagree.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const LOCALES = ['ko', 'en', 'ja', 'zh'];

// Pages that do not exist in a locale (they redirect elsewhere); kept out of the sitemap and of hreflang.
const EXCLUDE = [
  ...LOCALES.map(l => `/${l}/insights`),
  ...['en', 'ja', 'zh'].flatMap(l => [`/${l}/self-trademark`, `/${l}/self-trademark/start`]),
  '/ko/filing-in-korea',
  // Not landing pages: a form step, and an updates index with no articles yet (noindex in both).
  '/ko/self-trademark/start',
  // Remove the `updates` line below together with the `noindex` in app/[locale]/updates/page.tsx once the first article is published.
  ...LOCALES.map(l => `/${l}/updates`),
];
const isExcluded = p => EXCLUDE.includes(p);

module.exports = {
  siteUrl: SITE,
  generateRobotsTxt: true,
  sitemapSize: 5000,
  changefreq: 'weekly',
  priority: 0.7,
  exclude: EXCLUDE,
  // Per-page hreflang alternates. A global `alternateRefs` list makes next-sitemap append the
  // page path (already locale-prefixed) to each locale URL, producing /ko/en/about.
  // Only locales where the page really exists are listed (see EXCLUDE).
  transform: async (config, path) => {
    const m = path.match(/^\/(ko|en|ja|zh)(\/.*)?$/);
    const rest = m ? (m[2] || '') : null;
    const alternateRefs = rest === null ? [] : [
      ...LOCALES.filter(l => !isExcluded(`/${l}${rest}`)).map(l => ({ href: `${SITE}/${l}${rest}`, hreflang: l, hrefIsAbsolute: true })),
      ...(isExcluded(`/en${rest}`) ? [] : [{ href: `${SITE}/en${rest}`, hreflang: 'x-default', hrefIsAbsolute: true }]),
    ];
    return {
      loc: path,
      changefreq: config.changefreq,
      priority: config.priority,
      // No lastmod: the build time says nothing about when a page changed, and a date that is
      // always "now" teaches search engines to ignore the field. Article dates return with the
      // content system (plan step 2).
      alternateRefs,
    };
  },
  robotsTxtOptions: {
    policies: [
      { userAgent: '*', allow: '/' },
      { userAgent: 'GPTBot', allow: '/' },
      { userAgent: 'OAI-SearchBot', allow: '/' },
      { userAgent: 'ChatGPT-User', allow: '/' },
      { userAgent: 'PerplexityBot', allow: '/' },
      { userAgent: 'ClaudeBot', allow: '/' },
      { userAgent: 'Claude-Web', allow: '/' },
      { userAgent: 'Google-Extended', allow: '/' },
      { userAgent: 'Applebot-Extended', allow: '/' },
    ],
    // No additionalSitemaps: sitemap.xml is itself the index, and listing it here made the
    // index point back at itself. robots.txt already lists the index automatically.
  },
};
