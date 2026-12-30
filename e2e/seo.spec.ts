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

// ---- what a crawler that does not run JavaScript can read --------------------------------
const stripScripts = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "");

test("the FAQ answers of every category are in the served HTML, not only in scripts", async ({ request }) => {
  const html = stripScripts(await (await request.get("/en/filing-in-korea")).text());
  // one question and one answer from each of the three categories
  for (const needle of [
    "Must a foreign applicant appoint a Korean patent attorney?",
    "31 months from the earliest priority date",
    "Should I designate Korea through the Madrid Protocol or file directly with KIPO?",
    "Designating Korea through the Madrid Protocol is administratively convenient",
    "Can Korea be designated through the Hague System?",
    "Korea is a member of the Hague Agreement",
  ]) expect(html, needle).toContain(needle);
});

test("the FAQ still opens and closes, and only the active tab is shown", async ({ page }) => {
  await page.goto("/en/filing-in-korea");
  const q = page.locator('#tab-patent').locator("xpath=following::button[@aria-expanded][1]");
  await expect(q).toHaveAttribute("aria-expanded", "false");
  const panel = page.locator("#" + (await q.getAttribute("aria-controls")));
  await expect(panel).toBeHidden();
  await q.click();
  await expect(panel).toBeVisible();
  await expect(page.locator("#panel-trademark")).toBeHidden();
  await page.locator("#tab-trademark").click();
  await expect(page.locator("#panel-trademark")).toBeVisible();
  await expect(page.locator("#panel-patent")).toBeHidden();
});

test("there is no HTTP Link header with a second x-default", async ({ request }) => {
  for (const p of ["/en/about", "/ko", "/ja/attorneys"]) {
    const res = await request.get(p);
    expect(res.headers()["link"] ?? "", p).not.toContain("hreflang");
  }
});

test("hreflang lists only the languages a page really exists in", async ({ request }) => {
  const alternates = async (p: string) => {
    const html = await (await request.get(p)).text();
    return [...html.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  };
  const filing = await alternates("/en/filing-in-korea");
  expect(filing.map((a) => a[0])).toEqual(["en", "ja", "zh", "x-default"]);
  expect(filing.find((a) => a[0] === "x-default")![1]).toMatch(/\/en\/filing-in-korea$/);
  const self = await alternates("/ko/self-trademark");
  expect(self.map((a) => a[0])).toEqual(["ko", "x-default"]);
  expect(self.every((a) => /\/ko\/self-trademark$/.test(a[1]))).toBe(true);
});

test("form steps and the empty updates index are noindex; real pages are not", async ({ request }) => {
  const robots = async (p: string) =>
    (await (await request.get(p)).text()).match(/<meta name="robots" content="([^"]*)"/)?.[1] ?? null;
  expect(await robots("/ko/self-trademark/start")).toContain("noindex");
  expect(await robots("/en/updates")).toContain("noindex");
  for (const p of ["/ko", "/en/about", "/en/filing-in-korea", "/ko/self-trademark"]) {
    expect(await robots(p), p).toBeNull();
  }
});

test.describe("sitemap exclusions for noindex pages", () => {
  test("the form step and the empty updates index are not listed", () => {
    for (const p of ["/ko/self-trademark/start", "/ko/updates", "/en/updates", "/ja/updates", "/zh/updates"]) {
      expect(sitemapConfig.exclude).toContain(p);
    }
  });
});
