// e2e/seo.spec.ts
import { test, expect } from "@playwright/test";

test.setTimeout(90_000);

// ---- sitemap configuration (no browser, no server needed) -------------------------------
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sitemapConfig = require("../next-sitemap.config.js");

type Ref = { href: string; hreflang: string; hrefIsAbsolute?: boolean };
const transform = async (path: string) => {
  const field = await sitemapConfig.transform({ changefreq: "weekly", priority: 0.7 }, path);
  return { loc: field.loc as string, alternates: field.alternateRefs as Ref[] };
};
const langs = (refs: Ref[]) => refs.map((r) => r.hreflang);
const SITE = sitemapConfig.siteUrl as string;

test.describe("sitemap hreflang alternates", () => {
  test("a page that exists in every language lists all four plus x-default", async () => {
    const { alternates } = await transform("/ko/about");
    expect(langs(alternates)).toEqual(["ko", "en", "ja", "zh", "x-default"]);
    expect(alternates.map((a) => a.href)).toEqual([
      `${SITE}/ko/about`,
      `${SITE}/en/about`,
      `${SITE}/ja/about`,
      `${SITE}/zh/about`,
      `${SITE}/en/about`,
    ]);
  });

  test("the home pages map to each other", async () => {
    const { alternates } = await transform("/ko");
    expect(alternates.find((a) => a.hreflang === "x-default")?.href).toBe(`${SITE}/en`);
  });

  test("a page that exists only in Korean lists only Korean", async () => {
    expect(langs((await transform("/ko/self-trademark")).alternates)).toEqual(["ko"]);
  });

  test("a page that is not in Korean lists the other three", async () => {
    expect(langs((await transform("/en/filing-in-korea")).alternates)).toEqual(["en", "ja", "zh", "x-default"]);
  });

  test("no alternate ever doubles the locale prefix", async () => {
    for (const p of ["/ko", "/en/about", "/ja/contact", "/zh/updates", "/ko/attorneys"]) {
      for (const a of (await transform(p)).alternates) expect(a.href).not.toMatch(/\/(ko|en|ja|zh)\/(ko|en|ja|zh)(\/|$)/);
    }
  });

  test("pages carry no build-time lastmod", async () => {
    const field = await sitemapConfig.transform({ changefreq: "weekly", priority: 0.7 }, "/en/about");
    expect(field.lastmod).toBeUndefined();
  });

  test("the sitemap index does not list itself", () => {
    expect(sitemapConfig.robotsTxtOptions.additionalSitemaps).toBeUndefined();
  });

  test("the redirect-only pages are excluded from the sitemap", () => {
    for (const p of ["/en/self-trademark", "/ja/self-trademark/start", "/zh/self-trademark", "/ko/filing-in-korea", "/en/insights"]) {
      expect(sitemapConfig.exclude).toContain(p);
    }
  });
});

// ---- what the pages themselves declare ---------------------------------------------------
for (const locale of ["ko", "en", "ja", "zh"]) {
  test(`/${locale}: html lang, canonical and hreflang agree`, async ({ page }) => {
    await page.goto(`/${locale}`);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).toMatch(new RegExp(`/${locale}$`));
    const alt = async (l: string) => page.locator(`link[rel="alternate"][hreflang="${l}"]`).getAttribute("href");
    for (const l of ["ko", "en", "ja", "zh"]) expect(await alt(l)).toMatch(new RegExp(`/${l}$`));
    expect(await alt("x-default")).toMatch(/\/en$/);
    // all of them share one origin
    const origins = new Set([canonical, await alt("ko"), await alt("en")].map((h) => new URL(h!).origin));
    expect(origins.size).toBe(1);
  });
}

test("the Naver Search Advisor ownership tag is in every language's head", async ({ page }) => {
  for (const locale of ["ko", "en", "ja", "zh"]) {
    await page.goto(`/${locale}`);
    const tag = page.locator('meta[name="naver-site-verification"]');
    await expect(tag).toHaveCount(1);
    expect(await tag.getAttribute("content")).toMatch(/^[0-9a-f]{40}$/);
  }
});
