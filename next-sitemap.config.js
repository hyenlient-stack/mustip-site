/** @type {import('next-sitemap').IConfig} */
// Same default and normalisation as lib/site.ts, so the sitemap and the pages never disagree.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const LOCALES = ['ko', 'en', 'ja', 'zh'];

// Published guides come from the same gate the site uses (lib/content/load.ts), asked through a script,
// so the sitemap can never list a page the site does not serve.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { execFileSync } = require('node:child_process');
const GUIDES = JSON.parse(
  execFileSync(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/content/manifest.ts'],
    { cwd: __dirname, env: process.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
  )
);
const guideLangs = slug => LOCALES.filter(l => GUIDES.some(g => g.slug === slug && g.lang === l));
const langsWithGuides = LOCALES.filter(l => GUIDES.some(g => g.lang === l));

// Pages that do not exist in a locale (they redirect elsewhere); kept out of the sitemap and of hreflang.
const EXCLUDE = [
  ...LOCALES.map(l => `/${l}/insights`),
  ...['en', 'ja', 'zh'].flatMap(l => [`/${l}/self-trademark`, `/${l}/self-trademark/start`]),
  '/ko/filing-in-korea',
  // Not landing pages: a form step, and an updates index with no articles yet (noindex in both).
  '/ko/self-trademark/start',
  // Remove the `updates` line below together with the `noindex` in app/[locale]/updates/page.tsx once the first article is published.
  ...LOCALES.map(l => `/${l}/updates`),
  // The guides index exists in every language but is noindex until that language has a guide.
  ...LOCALES.filter(l => !langsWithGuides.includes(l)).map(l => `/${l}/guides`),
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
    const gp = path.match(/^\/(ko|en|ja|zh)\/guides(?:\/([^/]+))?$/);
    if (gp) {
      const slug = gp[2];
      const langs = slug ? guideLangs(slug) : langsWithGuides;
      const entry = slug && GUIDES.find(g => g.slug === slug && g.lang === gp[1]);
      const tail = slug ? `/guides/${slug}` : '/guides';
      return {
        loc: path,
        changefreq: config.changefreq,
        priority: config.priority,
        ...(entry ? { lastmod: new Date(entry.dateModified).toISOString() } : {}),
        alternateRefs: [
          ...langs.map(l => ({ href: `${SITE}/${l}${tail}`, hreflang: l, hrefIsAbsolute: true })),
          ...(langs.length ? [{ href: `${SITE}/${langs.includes('en') ? 'en' : langs[0]}${tail}`, hreflang: 'x-default', hrefIsAbsolute: true }] : []),
        ],
      };
    }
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
