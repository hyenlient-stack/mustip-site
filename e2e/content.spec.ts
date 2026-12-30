// e2e/content.spec.ts
// The guide system: what is published, what stays hidden, what the page and the schema say.
import { test, expect } from "@playwright/test";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

process.env.CONTENT_DIR ??= "e2e/fixtures/content";
const stripScripts = (h: string) => h.replace(/<script[\s\S]*?<\/script>/g, "");
const ld = (h: string) =>
  [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
    const j = JSON.parse(m[1]);
    return Array.isArray(j) ? j : [j];
  });

test.describe("what is published (gate)", () => {
  test("only complete, reviewed pages and current translations are served", async () => {
    const { publishedGuides } = await import("../lib/content/load.ts");
    const got = publishedGuides().map((g) => `${g.slug}/${g.lang}`).sort();
    // ko and en are complete; ja records a stale master hash; zh is a draft
    expect(got).toEqual(["sample-fixture/en", "sample-fixture/ko"]);
  });

  test("a published file that breaks a rule is reported as the reason", async () => {
    const { loadGuides, publishProblems } = await import("../lib/content/load.ts");
    const { entries } = loadGuides();
    const ko = entries.find((e) => e.lang === "ko")!;
    const ja = entries.find((e) => e.lang === "ja")!;
    const zh = entries.find((e) => e.lang === "zh")!;
    expect(publishProblems(ko, undefined)).toEqual([]);
    expect(publishProblems(ja, ko).join()).toContain("stale");
    expect(publishProblems(zh, ko).join()).toContain('status is "draft"');
    // an unverified fact keeps the master private
    const open = { ...ko, frontmatter: { ...ko.frontmatter, facts: [{ ...ko.frontmatter.facts[0], verified: false }] } };
    expect(publishProblems(open, undefined).join()).toContain("unverified fact");
  });
});

test.describe("text rules", () => {
  test("the number lock sees a single changed digit", async () => {
    const { numbersIn, diffSets } = await import("../lib/content/text.ts");
    const a = numbersIn("기한은 4개월, 연장은 1개월, 금액은 46,000원입니다.\n\n1. 목록 번호는 세지 않는다");
    const b = numbersIn("The deadline is 5 months, extension 1 month, fee KRW 46,000.");
    expect([...a].sort()).toEqual(["1", "4", "46000"]);
    expect(diffSets(a, b)).toEqual({ missing: ["4"], extra: ["5"] });
  });

  test("dates must be written 2026-01-31", async () => {
    const { dateStyleProblems } = await import("../lib/content/text.ts");
    expect(dateStyleProblems("시행일은 2027-01-01입니다.")).toEqual([]);
    expect(dateStyleProblems("2027년 1월부터 시행").length).toBe(1);
    expect(dateStyleProblems("effective July 11, 2025").length).toBe(1);
    expect(dateStyleProblems("2025年7月11日から").length).toBeGreaterThan(0);
  });

  test("advertising limits catch claims, not ordinary sentences", async () => {
    const { adProblems } = await import("../lib/content/text.ts");
    expect(adProblems("등록 성공률 99%의 국내 최고 사무소", "ko").length).toBeGreaterThanOrEqual(2);
    expect(adProblems("업계 최저가 수수료, 무료 재출원", "ko").length).toBeGreaterThan(0);
    expect(adProblems("응답기간은 최대 8개월까지 연장할 수 있습니다.", "ko")).toEqual([]);
    expect(adProblems("We guarantee registration. The best patent firm.", "en").length).toBeGreaterThan(0);
    expect(adProblems("The period can be extended by up to 8 months.", "en")).toEqual([]);
    expect(adProblems("登録成功率99%を保証します", "ja").length).toBeGreaterThan(0);
  });

  test("an unresolved marker keeps a page from being published", async () => {
    const { placeholderProblems } = await import("../lib/content/text.ts");
    expect(placeholderProblems("기한은 4개월입니다.")).toEqual([]);
    expect(placeholderProblems("기한은 [확인 필요: 조문 번호]입니다.").length).toBe(1);
  });

  test("glossary terms must come out as the house term", async () => {
    const { glossaryProblems } = await import("../lib/content/text.ts");
    const g = [{ ko: "연차등록료", en: "annuity", ja: "年金", zh: "年费" }];
    expect(glossaryProblems("연차등록료 안내", "Annuity guide", "en", g)).toEqual([]);
    expect(glossaryProblems("연차등록료 안내", "Annual fee guide", "en", g).length).toBe(1);
  });
});

test.describe("content:check", () => {
  const run = (dir: string) =>
    spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/check.ts"], {
      env: { ...process.env, CONTENT_DIR: dir },
      encoding: "utf8",
    });

  test("passes a clean published pair, and fails when one number in the translation changes", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "content-"));
    cpSync("e2e/fixtures/content", tmp, { recursive: true });
    // keep only the clean pair
    for (const f of ["ja.md", "zh.md"]) execFileSync(process.execPath, ["-e", `require('fs').rmSync(${JSON.stringify(path.join(tmp, "guides/sample-fixture", f))})`]);
    const ok = run(tmp);
    expect(ok.status, ok.stdout).toBe(0);

    const en = path.join(tmp, "guides/sample-fixture/en.md");
    writeFileSync(en, readFileSync(en, "utf8").replaceAll("4 months", "5 months"));
    const bad = run(tmp);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain("numbers differ from the Korean master");
  });

  test("a published guide with a banned claim fails the build check", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "content-"));
    cpSync("e2e/fixtures/content", tmp, { recursive: true });
    for (const f of ["ja.md", "zh.md", "en.md"]) execFileSync(process.execPath, ["-e", `require('fs').rmSync(${JSON.stringify(path.join(tmp, "guides/sample-fixture", f))})`]);
    const ko = path.join(tmp, "guides/sample-fixture/ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8") + "\n우리 사무소는 등록 성공률이 높습니다.\n");
    const r = run(tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("advertising rule");
  });
});

test.describe("sitemap", () => {
  test("lists only published guides, with real alternates and the real modified date", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const cfg = require("../next-sitemap.config.js");
    const f = await cfg.transform({ changefreq: "weekly", priority: 0.7 }, "/ko/guides/sample-fixture");
    expect(f.alternateRefs.map((a: { hreflang: string }) => a.hreflang)).toEqual(["ko", "en", "x-default"]);
    expect(f.alternateRefs.at(-1).href).toMatch(/\/en\/guides\/sample-fixture$/);
    expect(f.lastmod).toBe("2026-12-15T00:00:00.000Z");
    expect(cfg.exclude).toContain("/ja/guides");
    expect(cfg.exclude).toContain("/zh/guides");
    expect(cfg.exclude).not.toContain("/ko/guides");
  });
});

test.describe("pages", () => {
  test("a published guide shows who wrote and reviewed it, when, and the sources, in the served HTML", async ({ request }) => {
    const html = await (await request.get("/ko/guides/sample-fixture")).text();
    const body = stripScripts(html);
    expect(body).toContain("시험용 연차등록료 기한은 4개월입니다.");
    expect(body).toContain("김영애"); // author featured1
    expect(body).toContain("공대우"); // reviewer featured2
    expect(body).toContain("2026-12-15");
    expect(body).toContain("https://example.com/source");
    expect(body).toContain("법률 자문이 아닙니다");
    expect(body).toContain("<table");
    expect(html).toMatch(/<link rel="canonical" href="[^"]*\/ko\/guides\/sample-fixture"/);
    expect([...html.matchAll(/hrefLang="([^"]+)"/g)].map((m) => m[1])).toEqual(["ko", "en", "x-default"]);
    expect(html).not.toContain('content="noindex');
  });

  test("the Article and WebPage schema carry author, reviewer, dates and citations", async ({ request }) => {
    const nodes = ld(await (await request.get("/ko/guides/sample-fixture")).text());
    const article = nodes.find((n) => n["@type"] === "Article");
    const webpage = nodes.find((n) => n["@type"] === "WebPage");
    expect(article.author.name).toBe("김영애");
    expect(article.dateModified).toBe("2026-12-15");
    expect(article.citation).toEqual(["https://example.com/source"]);
    expect(webpage.reviewedBy.name).toBe("공대우");
    expect(webpage.lastReviewed).toBe("2026-12-15");
    expect(article.mainEntityOfPage["@id"]).toBe(webpage["@id"]);
    expect(nodes.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);
  });

  test("a translation says it is an AI translation and links the Korean original", async ({ request }) => {
    const body = stripScripts(await (await request.get("/en/guides/sample-fixture")).text());
    expect(body).toContain("AI translation of the Korean original");
    expect(body).toMatch(/href="\/ko\/guides\/sample-fixture"/);
    expect(body).toContain("The test annuity deadline is 4 months.");
  });

  test("a language without the guide redirects to the list; an unknown guide is a 404", async ({ request }) => {
    const ja = await request.get("/ja/guides/sample-fixture", { maxRedirects: 0 });
    expect([307, 308]).toContain(ja.status());
    expect(ja.headers()["location"]).toMatch(/\/ja\/guides$/);
    expect((await request.get("/ko/guides/does-not-exist")).status()).toBe(404);
  });

  test("the list is indexable where guides exist and noindex where none do", async ({ request }) => {
    const robots = async (p: string) =>
      (await (await request.get(p)).text()).match(/<meta name="robots" content="([^"]*)"/)?.[1] ?? null;
    expect(await robots("/ko/guides")).toBeNull();
    expect(await robots("/ja/guides")).toContain("noindex");
    const list = stripScripts(await (await request.get("/ko/guides")).text());
    expect(list).toContain("테스트 가이드 연차등록료 시험용 문서");
  });

  test("the footer links to guides only in a language that has some", async ({ request }) => {
    const footerHas = async (l: string) => /<footer[\s\S]*href="\/[a-z]{2}\/guides"/.test(await (await request.get(`/${l}`)).text());
    expect(await footerHas("ko")).toBe(true);
    expect(await footerHas("ja")).toBe(false);
  });
});
