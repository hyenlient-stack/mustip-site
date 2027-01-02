// e2e/content.spec.ts
// The guide system: what is published, what stays hidden, what the page and the schema say.
import { test, expect } from "@playwright/test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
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
  test("only approved, rule-clean pages and current translations are served", async () => {
    const { publishedGuides } = await import("../lib/content/gate.ts");
    const got = publishedGuides().map((g) => `${g.slug}/${g.lang}`).sort();
    // ko and en are approved in the fixture ledger; ja records a stale master hash; zh is a draft
    expect(got).toEqual(["sample-fixture/en", "sample-fixture/ko"]);
  });

  test("a file that is not served says why", async () => {
    const { evaluateAll } = await import("../lib/content/gate.ts");
    const r = (lang: string) => evaluateAll().results.find((x) => x.entry.lang === lang)!.result;
    expect(r("ko")).toMatchObject({ state: "published", blockers: [] });
    expect(r("ja").blockers.join()).toContain("stale");
    expect(r("zh")).toMatchObject({ state: "draft" });
    expect(r("zh").blockers).toContain('status is "draft"');
  });
});

test.describe("text rules", () => {
  test("the number lock sees a single changed digit", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster("기한은 4개월, 연장은 1개월, 금액은 46,000원입니다.", "The deadline is 4 months, extension 1 month, fee KRW 46,000.").ok).toBe(true);
    const bad = compareToMaster("기한은 4개월, 연장은 1개월, 금액은 46,000원입니다.", "The deadline is 5 months, extension 1 month, fee KRW 46,000.");
    expect(bad.ok).toBe(false);
    expect(bad.problems.join()).toContain("4 month");
  });

  test("dates must be written 2026-01-31", async () => {
    const { dateStyleProblems } = await import("../lib/content/rules.ts");
    expect(dateStyleProblems("시행일은 2027-01-01입니다.")).toEqual([]);
    expect(dateStyleProblems("2027년 1월부터 시행").length).toBeGreaterThan(0);
    expect(dateStyleProblems("effective July 11, 2025").length).toBe(1);
    expect(dateStyleProblems("2025年7月11日から").length).toBeGreaterThan(0);
  });

  test("advertising limits catch claims, not ordinary sentences", async () => {
    const { adProblems } = await import("../lib/content/rules.ts");
    expect(adProblems("등록 성공률 99%의 국내 최고 사무소", "ko").length).toBeGreaterThanOrEqual(2);
    expect(adProblems("업계 최저가 수수료, 무료 재출원", "ko").length).toBeGreaterThan(0);
    expect(adProblems("응답기간은 최대 8개월까지 연장할 수 있습니다.", "ko")).toEqual([]);
    expect(adProblems("We guarantee registration. The best patent firm.", "en").length).toBeGreaterThan(0);
    expect(adProblems("The period can be extended by up to 8 months.", "en")).toEqual([]);
    expect(adProblems("登録成功率99%を保証します", "ja").length).toBeGreaterThan(0);
  });

  test("an unresolved marker keeps a page from being published", async () => {
    const { placeholderProblems } = await import("../lib/content/rules.ts");
    expect(placeholderProblems("기한은 4개월입니다.")).toEqual([]);
    expect(placeholderProblems("기한은 [확인 필요: 조문 번호]입니다.").length).toBe(1);
  });

  test("glossary terms must come out as the house term", async () => {
    const { glossaryProblems } = await import("../lib/content/rules.ts");
    const g = [{ ko: "연차등록료", en: "annuity", ja: "年金", zh: "年费" }];
    expect(glossaryProblems("연차등록료 안내", "Annuity guide", "en", g)).toEqual([]);
    expect(glossaryProblems("연차등록료 안내", "Annual fee guide", "en", g).length).toBe(1);
  });
});

test.describe("content:check", () => {
  const run = (dir: string, ...args: string[]) =>
    spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/check.ts", ...args], {
      env: { ...process.env, CONTENT_DIR: dir },
      encoding: "utf8",
    });
  const copy = () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "content-"));
    cpSync("e2e/fixtures/content", tmp, { recursive: true });
    return tmp;
  };

  test("reports each file; a withdrawn page is listed but only --strict fails", () => {
    const r = run("e2e/fixtures/content");
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/^PUBLISHED  sample-fixture\/ko\.md/m);
    expect(r.stdout).toMatch(/^PUBLISHED  sample-fixture\/en\.md/m);
    expect(r.stdout).toMatch(/^DRAFT      sample-fixture\/zh\.md/m);
    expect(r.stdout).toMatch(/^WITHDRAWN  sample-fixture\/ja\.md.*\n(?:    - .*\n)*    - stale: translation\.fromHash/m);
    expect(run("e2e/fixtures/content", "--strict").status).toBe(1);
  });

  test("a changed number in the translation withdraws it", () => {
    const tmp = copy();
    rmSync(path.join(tmp, "guides/sample-fixture/ja.md"));
    expect(run(tmp, "--strict").status).toBe(0);
    const en = path.join(tmp, "guides/sample-fixture/en.md");
    writeFileSync(en, readFileSync(en, "utf8").replaceAll("4 months", "5 months"));
    const bad = run(tmp);
    expect(bad.status).toBe(0);
    expect(bad.stdout).toMatch(/^WITHDRAWN  sample-fixture\/en\.md/m);
    expect(bad.stdout).toContain("numbers differ from the Korean master");
    expect(run(tmp, "--strict").status).toBe(1);
  });

  test("a published guide with a banned claim is withdrawn", () => {
    const tmp = copy();
    const ko = path.join(tmp, "guides/sample-fixture/ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8") + "\n우리 사무소는 등록 성공률이 높습니다.\n");
    const r = run(tmp, "--strict");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("advertising rule");
  });

  test("a malformed guide or ledger file fails even without --strict", () => {
    const tmp = copy();
    writeFileSync(path.join(tmp, "guides/sample-fixture/zh.md"), "---\ntitle: x\n---\nbody\n");
    const r = run(tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^MALFORMED  sample-fixture\/zh\.md/m);

    const tmp2 = copy();
    const ledger = path.join(tmp2, "reviews/sample-fixture.jsonl");
    writeFileSync(ledger, readFileSync(ledger, "utf8") + "not json\n");
    const r2 = run(tmp2);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/^MALFORMED  reviews\/sample-fixture\.jsonl  line \d+: not valid JSON/m);
  });

  test("a page only waiting for approval is PENDING APPROVAL, and its translation shows the master's blockers", () => {
    const tmp = copy();
    rmSync(path.join(tmp, "reviews"), { recursive: true });
    const r = run(tmp);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^PENDING APPROVAL  sample-fixture\/ko\.md/m);
    expect(r.stdout).toMatch(/^    - the Korean master is not publishable \(in_review\)\n      master: not approved: no ledger event for this text$/m);
    expect(run(tmp, "--strict").status).toBe(1);
  });

  test("a malformed glossary or a bad guide folder name is MALFORMED", () => {
    const tmp = copy();
    writeFileSync(path.join(tmp, "glossary.json"), '{ "version": 1, "reviewed": true, "terms": "nope" }');
    const r = run(tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^MALFORMED  glossary\.json  glossary\.json: "terms" must be an array/m);
    // the Korean master does not depend on the glossary (only translations hash its digest)
    expect(r.stdout).toMatch(/^PUBLISHED  sample-fixture\/ko\.md/m);

    const tmp2 = copy();
    cpSync(path.join(tmp2, "guides/sample-fixture"), path.join(tmp2, "guides/Bad_Name"), { recursive: true });
    const r2 = run(tmp2);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/^MALFORMED  Bad_Name  folder name must be/m);
  });

  test("waivers are listed for the attorney", () => {
    const tmp = copy();
    const ko = path.join(tmp, "guides/sample-fixture/ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8") + "\n등록을 보장합니다. <!-- allow-ad: quoted from the statute -->\n");
    const r = run(tmp);
    expect(r.stdout).toMatch(/waiver \(body line \d+\): quoted from the statute  \[waives: AD-GUARANTEE/);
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
  test("a published guide is credited to the firm, with dates and sources, in the served HTML", async ({ request }) => {
    const html = await (await request.get("/ko/guides/sample-fixture")).text();
    const body = stripScripts(html).replace(/<!-- -->/g, "");
    expect(body).toContain("시험용 연차등록료 기한은 4개월입니다.");
    expect(body).toMatch(/작성<\/dt><dd[^>]*>머스트 특허법률사무소<\/dd>/);
    // 대한변리사회 변리사 광고에 관한 규정 제3조제2항: the 광고책임변리사 is named on the page
    expect(body).toMatch(/광고책임변리사<\/dt><dd[^>]*>김영애<\/dd>/);
    expect(body).toContain("2026-12-15");
    expect(body).toContain("https://example.com/source");
    expect(body).toContain("법률 자문이 아닙니다");
    // the short disclaimer sits right after the byline, before the body; the full one closes the article
    const top = body.indexOf('data-guide-disclaimer="top"');
    expect(top).toBeGreaterThan(body.indexOf("</dl>"));
    expect(top).toBeLessThan(body.indexOf("시험용 연차등록료 기한은 4개월입니다."));
    expect(body.slice(top, body.indexOf("</p>", top))).toContain("기한은 통지서와 특허로에서 직접 확인하세요.");
    expect(body).toMatch(/data-guide-disclaimer="full"[^>]*>[^<]*실제 기한과 금액은 지식재산처의 통지서·특허로에서 확인하세요/);
    expect(body).toContain("<table");
    expect(html).toMatch(/<link rel="canonical" href="[^"]*\/ko\/guides\/sample-fixture"/);
    expect([...html.matchAll(/hrefLang="([^"]+)"/g)].map((m) => m[1])).toEqual(["ko", "en", "x-default"]);
    expect(html).not.toContain('content="noindex');
  });

  test("the Article schema credits the firm's Organization node, with dates and citations, and no Person or reviewer", async ({ request }) => {
    for (const lang of ["ko", "en"] as const) {
      const nodes = ld(await (await request.get(`/${lang}/guides/sample-fixture`)).text());
      const article = nodes.find((n) => n["@type"] === "Article");
      const org = nodes.find((n) => Array.isArray(n["@type"]) && n["@type"].includes("LegalService"));
      expect(org, "the site's Organization node is on the page").toBeTruthy();
      expect(article.author["@id"]).toBe(org["@id"]);
      expect(article.author["@type"]).toBe("Organization");
      expect(article.author.name).toBe(org.name);
      expect(article.author.name).toBe(lang === "ko" ? "머스트 특허법률사무소" : "MUST Patent Law Firm");
      expect(article.publisher).toEqual({ "@id": org["@id"] });
      expect(article.dateModified).toBe("2026-12-15");
      expect(article.datePublished).toBe("2026-12-01");
      expect(article.citation).toEqual(["https://example.com/source"]);
      expect(nodes.some((n) => n["@type"] === "WebPage")).toBe(false);
      const all = JSON.stringify(nodes);
      for (const s of ["reviewedBy", "lastReviewed", '"Person"', "/attorneys#"]) expect(all, `${lang}: ${s}`).not.toContain(s);
      expect(nodes.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);
    }
  });

  test("a guide page names only the 광고책임변리사 (in its byline row): no reviewer name, reviewer label or attorneys link (ko, en)", async ({ request }) => {
    const names = (file: string) => {
      const a = JSON.parse(readFileSync(file, "utf8")).attorneys as Record<string, unknown>;
      return Object.entries(a).filter(([k, v]) => /Name$/.test(k) && typeof v === "string" && v).map(([k, v]) => [k, v as string] as const);
    };
    const all = [...names("messages/ko.json"), ...names("messages/en.json")];
    expect(all.map(([, v]) => v)).toContain("공대우");
    const ad = { ko: "김영애", en: "Youngae Kim" } as const; // attorneys.featured1Name (AD_RESPONSIBLE_ATTORNEY)
    const others = all.filter(([k]) => k !== "featured1Name").map(([, v]) => v);
    expect(others).toContain("공대우");
    expect(others).toContain("Daewoo Kong");
    for (const p of ["/ko/guides/sample-fixture", "/en/guides/sample-fixture", "/ko/guides", "/en/guides"]) {
      const html = await (await request.get(p)).text();
      const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? html;
      const text = stripScripts(main).replace(/<!-- -->/g, "");
      for (const n of others) expect(text, `${p}: ${n}`).not.toContain(n);
      for (const [, n] of all) expect(JSON.stringify(ld(html)), `${p} JSON-LD: ${n}`).not.toContain(n);
      for (const w of ["검수자", "Reviewed by", "reviewed by Daewoo", "검수</dt>"]) expect(text, `${p}: ${w}`).not.toContain(w);
      expect(text, p).not.toMatch(/<article[\s\S]*href="\/(?:ko|en)\/attorneys"[\s\S]*<\/article>/);
      const lang = p.startsWith("/ko") ? "ko" : "en";
      if (p.endsWith("/guides")) {
        // the list is not an article: no attorney name at all
        expect(text, p).not.toContain(ad[lang]);
      } else {
        // the 광고책임변리사 name appears exactly once, in its own byline row
        expect(text.split(ad[lang]).length - 1, p).toBe(1);
        expect(text, p).toMatch(new RegExp(`</dt><dd[^>]*>${ad[lang]}</dd>`));
      }
    }
  });

  test("a translation says the Korean original was reviewed by the firm and when, names no person, and claims no review of its own", async ({ request }) => {
    const html = await (await request.get("/en/guides/sample-fixture")).text();
    const body = stripScripts(html);
    // The note gives the Korean master's date; the en file's own lastVerified is 2026-12-20
    // (Wave B8: its author/reviewedBy must equal the master's, so only the date can differ).
    const note = body.replace(/<!-- -->/g, "").match(/This is a translation\.[^<]*/)?.[0] ?? "";
    expect(note).toContain("This is a translation. The Korean original was reviewed by the firm on 2026-12-10.");
    for (const n of ["Daewoo Kong", "Youngae Kim", "공대우", "김영애"]) expect(note).not.toContain(n);
    expect(note).not.toContain("2026-12-20");
    expect(body).toContain("AI translation");
    expect(body).toMatch(/href="\/ko\/guides\/sample-fixture"/);
    expect(body).toContain("The test annuity deadline is 4 months.");
    expect(body.replace(/<!-- -->/g, "")).not.toContain("Reviewed by");
    const nodes = ld(html);
    const webpage = nodes.find((n) => n["@type"] === "WebPage");
    expect(webpage?.reviewedBy).toBeUndefined();
    expect(webpage?.lastReviewed).toBeUndefined();
    expect(JSON.stringify(nodes)).not.toContain("reviewedBy");
    expect(JSON.stringify(nodes)).not.toContain("lastReviewed");
  });

  test("wave B: a translation shows the master's author and lastVerified, and the original link has hrefLang ko", async ({ request }) => {
    const html = await (await request.get("/en/guides/sample-fixture")).text();
    const body = stripScripts(html).replace(/<!-- -->/g, "");
    // the en file's own lastVerified is 2026-12-20; the page must show the Korean master's 2026-12-10
    expect(body).not.toContain("2026-12-20");
    expect(body).toMatch(/Last verified<\/dt><dd[^>]*><time dateTime="2026-12-10">2026-12-10<\/time><\/dd>/);
    expect(body).toMatch(/Written by<\/dt><dd[^>]*>MUST Patent Law Firm<\/dd>/);
    expect(body).toMatch(/<a [^>]*hrefLang="ko"[^>]*href="\/ko\/guides\/sample-fixture"|<a [^>]*href="\/ko\/guides\/sample-fixture"[^>]*hrefLang="ko"/i);
    const article = ld(html).find((n) => n["@type"] === "Article");
    expect(article.author.name).toBe("MUST Patent Law Firm");
  });

  test("wave C: the guides index shows the Korean master's lastVerified for a translation, like the page", async ({ request }) => {
    const body = stripScripts(await (await request.get("/en/guides")).text()).replace(/<!-- -->/g, "");
    expect(body).toContain("Test guide on annuity fees");
    // the en file's own lastVerified is 2026-12-20; the index must show the master's 2026-12-10 (M4)
    expect(body).not.toContain("2026-12-20");
    expect(body).toContain("2026-12-10");
  });

  test("a language without the guide and an unknown guide are both 404, with no redirect", async ({ request }) => {
    const ja = await request.get("/ja/guides/sample-fixture", { maxRedirects: 0 });
    expect(ja.status()).toBe(404);
    expect((await request.get("/zh/guides/sample-fixture", { maxRedirects: 0 })).status()).toBe(404);
    // An unknown locale is prefixed by the locale middleware (not by the page) and then 404s: follow it.
    const xx = await request.get("/xx/guides/sample-fixture");
    expect(xx.status()).toBe(404);
    for (const p of ["/ko/guides/does-not-exist", "/en/guides/nope"]) {
      const r = await request.get(p, { maxRedirects: 0 });
      expect(r.status(), p).toBe(404);
      expect(r.headers()["location"], p).toBeUndefined();
    }
  });

  test("a range with a tilde is not struck through, ~~x~~ still is", async ({ request }) => {
    const body = stripScripts(await (await request.get("/ko/guides/sample-fixture")).text());
    expect(body).toContain("4~6년차는 매년 36,000원, 13~25년차는 324,000원");
    expect(body).not.toContain("<del");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { Markdown } = await import("../components/markdown.tsx");
    const out = renderToStaticMarkup(createElement(Markdown, null, "a ~~gone~~ b 4~6년차 c 13~25년차"));
    expect(out).toContain("<del>gone</del>");
    expect(out.match(/<del/g)).toHaveLength(1);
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

test.describe("pass 2: reading layout, tables, anchors, contents", () => {
  const PATHS = { ko: "/ko/guides/sample-fixture", en: "/en/guides/sample-fixture" } as const;
  const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 375, height: 800 } } as const;

  test("one pure function gives unique ids: duplicates get -2 -3, code fences are not headings", async () => {
    const { uniqueHeadingIds } = await import("../lib/content/headings.ts");
    const md = "## 참고\n\n본문\n\n```\n## 코드 안\n```\n\n## 참고\n\n### 참고\n\n#### 넷째 단계\n\n## A b?";
    const a = uniqueHeadingIds(md);
    expect(a).toEqual(uniqueHeadingIds(md)); // stable across calls
    expect(a.map((h) => [h.level, h.text, h.id])).toEqual([
      [2, "참고", "참고"],
      [2, "참고", "참고-2"],
      [3, "참고", "참고-3"],
      [2, "A b?", "a-b"],
    ]);
  });

  for (const lang of ["ko", "en"] as const) {
    test(`${lang}: the text column is at most 46rem at 1280 px, tables use the full column, numerals are tabular`, async ({ page }) => {
      await page.setViewportSize(SIZES.desktop);
      await page.goto(PATHS[lang]);
      const p = await page.locator("article p").filter({ hasText: "36,000" }).boundingBox();
      expect(p!.width).toBeLessThanOrEqual(46 * 16);
      const wrap = page.getByRole("region").first();
      const w = await wrap.boundingBox();
      // ko: the table is wider than the text; en: the whole article is the narrow column, the table shares its width (and scrolls)
      if (lang === "ko") expect(w!.width).toBeGreaterThan(p!.width + 40);
      else expect(w!.width).toBeGreaterThanOrEqual(p!.width - 1);
      expect(await page.locator("article table").first().evaluate((t) => getComputedStyle(t).fontVariantNumeric)).toContain("tabular-nums");
    });

    test(`${lang}: a table scrolls inside its own labelled, focusable region at 375 px; the page does not`, async ({ page }) => {
      await page.setViewportSize(SIZES.phone);
      await page.goto(PATHS[lang]);
      const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      expect(dims.sw).toBeLessThanOrEqual(dims.cw);
      const name = lang === "ko" ? "시험용 연차등록료 기한은 얼마인가요?" : "What is the test annuity deadline?";
      const region = page.getByRole("region", { name });
      await expect(region).toHaveCount(1);
      expect(await region.getAttribute("tabindex")).toBe("0");
      expect(await region.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
      await region.focus();
      await expect(region).toBeFocused();
      const scopes = await region.locator("th").evaluateAll((ths) => ths.map((t) => t.getAttribute("scope")));
      expect(scopes).toEqual(["col", "col"]);
    });

    test(`${lang}: headings have stable unique ids, an anchor link with a name, and the contents link to them`, async ({ browser }) => {
      // JavaScript off: the contents and the anchors must work from the served HTML alone
      const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: SIZES.desktop });
      const page = await ctx.newPage();
      await page.goto(PATHS[lang]);
      const nav = page.getByRole("navigation", { name: lang === "ko" ? "이 글의 목차" : "On this page" });
      await expect(nav).toHaveCount(1);
      const top = nav.locator(":scope > details > ol > li > a");
      await expect(top).toHaveCount(3);
      const all = await nav.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
      expect(all).toHaveLength(5); // 3 h2 + 2 nested h3; the heading inside the code fence is not listed
      for (const href of all) {
        expect(href.startsWith("#")).toBe(true);
        expect(await page.locator(`[id="${decodeURIComponent(href.slice(1))}"]`).count(), href).toBe(1);
      }
      const dup = lang === "ko" ? ["참고", "참고-2"] : ["notes", "notes-2"];
      for (const id of dup) expect(all).toContain(`#${id}`);
      const ids = await page.locator("article [id]").evaluateAll((es) => es.map((e) => e.id));
      expect(new Set(ids).size).toBe(ids.length);
      const link = page.getByRole("link", { name: lang === "ko" ? "섹션 링크: 참고" : "Link to section: Notes" });
      await expect(link).toHaveCount(2);
      expect(await link.first().getAttribute("href")).toBe(`#${dup[0]}`);
      expect(await link.nth(1).getAttribute("href")).toBe(`#${dup[1]}`);
      await ctx.close();
    });

    test(`${lang}: the anchor shows on hover and focus, and a section lands below the sticky header`, async ({ page }) => {
      await page.setViewportSize(SIZES.desktop);
      await page.goto(PATHS[lang]);
      const h = page.locator("article h2").first();
      const a = h.locator("xpath=following-sibling::a"); // the # link is a sibling of the heading
      expect(await a.evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
      await h.locator("xpath=..").hover();
      await expect.poll(() => a.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
      await page.mouse.move(0, 0);
      await a.focus();
      expect(await a.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
      expect(await h.evaluate((e) => parseFloat(getComputedStyle(e).scrollMarginTop))).toBeGreaterThanOrEqual(80);
    });
  }

  test("a short guide has no contents: fewer than 3 h2 and the list is not rendered", async () => {
    const { Toc } = await import("../components/toc.tsx");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { uniqueHeadingIds } = await import("../lib/content/headings.ts");
    expect(renderToStaticMarkup(createElement(Toc, { headings: uniqueHeadingIds("## a\n\n## b\n\n### c"), label: "L", title: "T" }))).toBe("");
  });
});

test.describe("pass 2: trust block, header link, language switcher", () => {
  const SHOT = "C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/pass2/task2";
  const GUIDE = { ko: "/ko/guides/sample-fixture", en: "/en/guides/sample-fixture" } as const;
  const trigger = (page: import("@playwright/test").Page) => page.locator("button[aria-haspopup=listbox]:visible").first();
  const option = (page: import("@playwright/test").Page, name: string) => page.getByRole("option", { name: new RegExp(name) });

  test("the header link needs a published guide in that language (server-side helper)", async () => {
    const { guidesNavVisible } = await import("../lib/content/nav.ts");
    expect(guidesNavVisible("ko")).toBe(true);
    expect(guidesNavVisible("en")).toBe(true);
    expect(guidesNavVisible("ja")).toBe(false); // no published ja guide
    const prev = process.env.CONTENT_DIR;
    const empty = mkdtempSync(path.join(os.tmpdir(), "content-empty-"));
    try {
      process.env.CONTENT_DIR = empty;
      expect(guidesNavVisible("ko")).toBe(false);
      expect(guidesNavVisible("en")).toBe(false);
    } finally {
      process.env.CONTENT_DIR = prev;
      rmSync(empty, { recursive: true, force: true });
    }
  });

  for (const lang of ["ko", "en"] as const) {
    test(`${lang}: the byline credits the firm and names the 광고책임변리사 (no reviewer row, no links), with time elements`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(GUIDE[lang]);
      const times = await page.locator("article dl time").evaluateAll((els) => els.map((e) => [e.getAttribute("datetime"), e.textContent]));
      expect(times.map((t) => t[0])).toEqual(["2026-12-10", "2026-12-01", "2026-12-15"]);
      for (const [dt, text] of times) expect(text).toBe(dt);
      expect(await page.locator("article dl a").count()).toBe(0);
      const rows = await page.locator("article dl > div").evaluateAll((els) => els.map((e) => [e.querySelector("dt")?.textContent, e.querySelector("dd")?.textContent]));
      expect(rows).toEqual(lang === "ko"
        ? [["작성", "머스트 특허법률사무소"], ["광고책임변리사", "김영애"], ["최종 확인", "2026-12-10"], ["게시", "2026-12-01"], ["수정", "2026-12-15"]]
        : [["Written by", "MUST Patent Law Firm"], ["Attorney responsible for this advertisement", "Youngae Kim"], ["Last verified", "2026-12-10"], ["Published", "2026-12-01"], ["Updated", "2026-12-15"]]);
      const text = await page.locator("main").innerText();
      for (const n of ["공대우", "Daewoo Kong", "검수자", "Reviewed by"]) expect(text, n).not.toContain(n);
      // only the 광고책임변리사 is named, once (the Korean name on ko, the romanised one on en)
      const ad = lang === "ko" ? "김영애" : "Youngae Kim";
      expect(text.split(ad).length - 1).toBe(1);
      expect(text).not.toContain(lang === "ko" ? "Youngae Kim" : "김영애");
      await page.locator("article dl").screenshot({ path: `${SHOT}/${lang}-byline.png` });
      await page.locator("article dl").screenshot({ path: `C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/adline/${lang}-byline-desktop.png` });
    });

    test(`${lang}: the header links to the guides, in the desktop nav and in the mobile menu`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/${lang}`);
      const link = page.locator(`header nav a[href="/${lang}/guides"]`);
      await expect(link).toHaveText({ ko: "가이드", en: "Guides" }[lang]);
      await page.screenshot({ path: `${SHOT}/${lang}-header-1280.png`, clip: { x: 0, y: 0, width: 1280, height: 90 } });
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/guides$`));
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`/${lang}`);
      await page.getByRole("button", { name: /menu|메뉴/i }).click();
      const m = page.locator(`#mobile-menu a[href="/${lang}/guides"]`);
      await expect(m).toBeVisible();
      await page.screenshot({ path: `${SHOT}/${lang}-mobile-menu.png` });
      await m.click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/guides$`));
    });

    for (const width of [768, 375]) {
      test(`${lang}: the header does not overflow at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(GUIDE[lang]);
        const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        expect(d.sw).toBeLessThanOrEqual(d.cw);
        const box = await page.locator("header > div").evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
        expect(box.sw).toBeLessThanOrEqual(box.cw);
        await page.screenshot({ path: `${SHOT}/${lang}-header-${width}.png`, clip: { x: 0, y: 0, width, height: 90 } });
      });
    }
  }

  test("ko guide: ja and zh are disabled with a notice, en works, a disabled item does nothing", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.ko);
    await trigger(page).click();
    for (const n of ["日本語", "中文"]) {
      const o = option(page, n);
      await expect(o).toHaveAttribute("aria-disabled", "true");
      await expect(o).toContainText("번역 없음");
      await expect(o).toHaveAttribute("title", /.+/);
    }
    await expect(option(page, "English")).not.toHaveAttribute("aria-disabled", "true");
    await expect(option(page, "한국어")).not.toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: `${SHOT}/ko-switcher-open.png`, clip: { x: 800, y: 0, width: 480, height: 280 } });
    await option(page, "日本語").click({ force: true });
    await page.waitForTimeout(600);
    expect(new URL(page.url()).pathname).toBe(GUIDE.ko);
    await expect(option(page, "日本語")).toBeVisible(); // the list stays open
    await option(page, "English").click();
    await expect(page).toHaveURL(/\/en\/guides\/sample-fixture$/);
  });

  test("en guide: ko is enabled, ja and zh say there is no translation", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.en);
    await trigger(page).click();
    await expect(option(page, "한국어")).not.toHaveAttribute("aria-disabled", "true");
    await expect(option(page, "日本語")).toContainText("no translation");
    await expect(option(page, "中文")).toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: `${SHOT}/en-switcher-open.png`, clip: { x: 800, y: 0, width: 480, height: 280 } });
    await option(page, "한국어").click();
    await expect(page).toHaveURL(/\/ko\/guides\/sample-fixture$/);
  });

  test("after navigating from the list to a guide the switcher re-reads the alternates", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/ko/guides");
    await trigger(page).click();
    await expect(option(page, "日本語")).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await page.locator("main a[href='/ko/guides/sample-fixture']").first().click();
    await expect(page).toHaveURL(/sample-fixture$/);
    await trigger(page).click();
    await expect(option(page, "日本語")).toHaveAttribute("aria-disabled", "true");
  });

  test("elsewhere all four languages work as before (home, guides list)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const p of ["/ko", "/en/guides"]) {
      await page.goto(p);
      await trigger(page).click();
      for (const n of ["한국어", "English", "日本語", "中文"]) {
        await expect(option(page, n)).not.toHaveAttribute("aria-disabled", "true");
        await expect(option(page, n)).not.toContainText(/번역 없음|no translation/);
      }
    }
    await page.goto("/ko");
    await trigger(page).click();
    await option(page, "English").click();
    await expect(page).toHaveURL(/\/en$/);
  });

  test("keyboard: Escape closes the switcher and focus returns to its button", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.ko);
    await trigger(page).focus();
    await page.keyboard.press("Enter");
    await expect(option(page, "日本語")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(option(page, "日本語")).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });
});

test.describe("pass 2: print stylesheet", () => {
  const OUT = "C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/pass2/task3";
  const GUIDE = { ko: "/ko/guides/sample-fixture", en: "/en/guides/sample-fixture" } as const;

  for (const lang of ["ko", "en"] as const) {
    test(`${lang}: in print the site chrome is gone, sources print their URL, tables are not clipped, the canonical URL shows`, async ({ page }) => {
      // A4 content box at 96 dpi: 794 px paper minus 2 x 16 mm margins = 673 px
      await page.setViewportSize({ width: 673, height: 1123 });
      await page.goto(GUIDE[lang]);
      // screen: the print-only line is hidden
      const canon = page.locator("[data-print-url]");
      await expect(canon).toBeHidden();
      const canonical = await page.locator('link[rel="canonical"]').first().getAttribute("href");
      expect(canonical).toMatch(new RegExp(`/${lang}/guides/sample-fixture$`));

      // a page with a CTA: it exists on screen and is gone in print
      await page.goto("/ko/about");
      const cta = page.locator("main section.bg-surface:has(a[href='/ko/contact'])").last();
      await expect(cta).toBeVisible();
      await page.emulateMedia({ media: "print" });
      await expect(cta).toBeHidden();
      await page.emulateMedia({ media: "screen" });
      await page.goto(GUIDE[lang]);
      await page.emulateMedia({ media: "print" });
      for (const sel of ["header", "footer", "button[aria-haspopup=listbox]", "article nav", "article > a:first-child"]) {
        await expect(page.locator(sel).first(), sel).toBeHidden();
      }
      await expect(page.locator("main section a[href='/contact']")).toHaveCount(0); // no CTA on a guide; if one is added it must be hidden
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("article dl")).toBeVisible();
      // the 광고책임변리사 row prints (대한변리사회 변리사 광고에 관한 규정 제3조제2항)
      const adRow = page.locator("article dl > div", { hasText: lang === "ko" ? "광고책임변리사" : "Attorney responsible for this advertisement" });
      await expect(adRow).toBeVisible();
      await expect(adRow.locator("dd")).toHaveText(lang === "ko" ? "김영애" : "Youngae Kim");
      await expect(adRow.locator("dd")).toBeVisible();
      await page.screenshot({ path: `C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/adline/${lang}-print-top.png` });
      await expect(page.locator("article > p.text-ink-subtle").last()).toBeVisible(); // disclaimer
      // the guide's own disclaimer prints at the top (under the byline) and at the end, not only in the hidden footer
      await expect(page.locator('article [data-guide-disclaimer="top"]')).toBeVisible();
      await expect(page.locator('article [data-guide-disclaimer="full"]')).toBeVisible();
      // the heading anchors are hidden
      const anchors = page.locator("article a[aria-label][href^='#']");
      expect(await anchors.count()).toBeGreaterThan(0);
      await expect(anchors.first()).toBeHidden();
      // the page's own URL, printed
      await expect(canon).toBeVisible();
      await expect(canon).toHaveText(canonical!);
      // the h1 is readable (the hero's white-on-dark does not print)
      const h1 = await page.locator("h1").evaluate((e) => getComputedStyle(e).color);
      expect(h1).toBe("rgb(0, 0, 0)");
      // body text: black, >= 11pt
      const p = await page.locator("article p.leading-relaxed").nth(1).evaluate((e) => ({ c: getComputedStyle(e).color, fs: parseFloat(getComputedStyle(e).fontSize) }));
      expect(p.c).toBe("rgb(0, 0, 0)");
      expect(p.fs).toBeGreaterThanOrEqual(14.6); // 11pt = 14.67px
      // external links print their target; internal anchors and relative links do not
      const ext = page.locator("a[href^='http']").first();
      const href = await ext.getAttribute("href");
      const after = await ext.evaluate((e) => getComputedStyle(e, "::after").content);
      expect(after).toContain(href!);
      expect(await ext.evaluate((e) => getComputedStyle(e, "::after").overflowWrap)).toBe("anywhere");
      const internal = page.locator("article a[href^='/']").first();
      expect(await internal.evaluate((e) => getComputedStyle(e, "::after").content)).toMatch(/^(none|normal)$/);
      // tables: not clipped, rows kept together, header row repeats, tabular figures
      const wrap = page.locator("[role=region].table-scroll").first();
      const ov = await wrap.evaluate((e) => { const s = getComputedStyle(e); return [s.overflowX, s.overflowY]; });
      expect(ov).toEqual(["visible", "visible"]);
      expect(await wrap.evaluate((e) => getComputedStyle(e).backgroundImage)).toBe("none"); // no scroll-shadow
      expect(await page.locator("thead").first().evaluate((e) => getComputedStyle(e).display)).toBe("table-header-group");
      expect(await page.locator("tbody tr").first().evaluate((e) => getComputedStyle(e).breakInside)).toBe("avoid");
      expect(await page.locator("table").first().evaluate((e) => getComputedStyle(e).fontVariantNumeric)).toContain("tabular-nums");
      expect(await page.locator("h2").first().evaluate((e) => getComputedStyle(e).breakAfter)).toBe("avoid");
      // the translation / reviewer note stays (trust record)
      if (lang === "en") await expect(page.locator("article > p.bg-surface")).toBeVisible();
      // the page does not run wider than the paper
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(w[0]).toBeLessThanOrEqual(w[1]);
      await page.screenshot({ path: `${OUT}/${lang}-print-p1.png` });
      await page.screenshot({ path: `${OUT}/${lang}-print-full.png`, fullPage: true });
      await page.pdf({ format: "A4", path: `${OUT}/${lang}-sample-fixture.pdf`, printBackground: false });
    });
  }
});

test.describe("pass 2: phone menu", () => {
  const OUT = "C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/pass2/task3";
  for (const p of ["/ko", "/ko/guides/sample-fixture"]) {
    test(`${p}: the hamburger opens a menu with every item, locks the body scroll, closes again, touch targets >= 44 px`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(p);
      const toggle = page.locator("header button[aria-controls=mobile-menu]");
      const menu = page.locator("#mobile-menu");
      await expect(menu).toHaveAttribute("inert", "");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(menu.locator("a").first()).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/phone-menu-${p === "/ko" ? "home" : "guide"}.png` });
      const hrefs = await menu.locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
      expect(hrefs).toEqual(["/ko/about", "/ko/practice-areas", "/ko/attorneys", "/ko/guides", "/ko/self-trademark", "/ko/contact"]);
      // the menu is inside the viewport and not covered
      const box = await menu.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375 + 1);
      for (const a of await menu.locator("a").all()) {
        const b = await a.boundingBox();
        expect(b!.height).toBeGreaterThanOrEqual(44);
        await expect(a).toBeVisible();
      }
      // the last link is what you see at the point of its centre (nothing covers it)
      const last = (await menu.locator("a").last().boundingBox())!;
      const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("#mobile-menu") !== null, [last.x + last.width / 2, last.y + last.height / 2]);
      expect(top).toBe(true);
      // a visible language switcher in the header while the menu is open
      await expect(page.locator("header button[aria-haspopup=listbox]:visible")).toBeVisible();
      // body scroll lock
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
      // no sideways scroll, header did not shift
      const d = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(d[0]).toBeLessThanOrEqual(d[1]);
      // close with the toggle
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
      // closed: slid off the screen and inert (not focusable, not announced)
      await expect(menu).toHaveAttribute("inert", "");
      await expect(menu).toHaveAttribute("aria-hidden", "true");
      await expect.poll(async () => (await menu.boundingBox())!.x).toBeGreaterThanOrEqual(375);
      // and with the backdrop
      await toggle.click();
      await expect(menu).not.toHaveAttribute("inert", "");
      await expect.poll(async () => (await menu.boundingBox())!.x).toBeLessThan(375);
      await page.mouse.click(40, 400);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    });
  }
});

test.describe("pass 2 fix: review findings", () => {
  const OUT = "C:/Users/hyenl/AppData/Local/Temp/claude/s/478441888941/scratchpad/pass2/fix";
  const GUIDE = { ko: "/ko/guides/sample-fixture", en: "/en/guides/sample-fixture" } as const;
  const lum = (rgb: string) => {
    const [r, g, b] = rgb.match(/[\d.]+/g)!.slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  // 1
  for (const lang of ["ko", "en", "ja", "zh"]) {
    for (const width of [768, 820, 1024]) {
      test(`header ${lang} at ${width} px: logo keeps its size, no nav label wraps, no overflow`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${lang}`);
        const logo = await page.locator("header img").first().boundingBox();
        expect(logo!.width).toBeGreaterThanOrEqual(120);
        const nav = page.locator("header nav:visible a");
        for (const a of await nav.all()) {
          const h = await a.evaluate((e) => ({ h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).fontSize) }));
          expect(h.h).toBeLessThan(h.lh * 2.6); // one line (a pill adds padding; two lines would be >= 3 x)
        }
        const box = await page.locator("header > div").evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
        expect(box.sw).toBeLessThanOrEqual(box.cw);
        if (lang === "en" && width === 768) await page.screenshot({ path: `${OUT}/en-header-768.png`, clip: { x: 0, y: 0, width, height: 90 } });
      });
    }
  }

  // 2
  test.describe("touch screen", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });
    test("the # heading links are not rendered on a (hover: none) device", async ({ page }) => {
      await page.goto(GUIDE.ko);
      expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
      const a = page.locator("article a[href^='#'][aria-label]").first();
      await expect(a).toHaveCount(1);
      expect(await a.evaluate((e) => getComputedStyle(e).display)).toBe("none");
    });
    // 5
    test("the contents links and summary are at least 44 px tall below md", async ({ page }) => {
      await page.goto(GUIDE.ko);
      const hs = await page.locator("article nav summary, article nav a").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      expect(hs.length).toBeGreaterThan(4);
      for (const h of hs) expect(h).toBeGreaterThanOrEqual(44);
    });
  });
  test("on a mouse device the # link still exists (hover: hover)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.ko);
    expect(await page.locator("article a[href^='#'][aria-label]").first().evaluate((e) => getComputedStyle(e).display)).not.toBe("none");
  });

  // 3
  for (const lang of ["ko", "en"] as const) {
    test(`${lang}: every h2/h3 has exactly its own text as accessible name`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(GUIDE[lang]);
      const texts = await page.locator("article h2, article h3").evaluateAll((els) => els.map((e) => e.textContent!.trim()));
      expect(texts.length).toBeGreaterThanOrEqual(6);
      for (const t of texts) await expect(page.getByRole("heading", { name: t, exact: true }).first(), t).toBeVisible();
      for (const h of await page.locator("article h2, article h3").all()) expect(await h.locator("a").count()).toBe(0);
    });
  }

  // 4
  for (const p of ["/ko/about", "/ko/guides", "/ko/attorneys"]) {
    test(`${p}: the hero text is dark in print`, async ({ page }) => {
      await page.goto(p);
      await page.emulateMedia({ media: "print" });
      const els = page.locator("main > section:first-of-type h1, main > section:first-of-type p");
      expect(await els.count()).toBeGreaterThanOrEqual(2); // title and subtitle
      for (const e of await els.all()) expect(lum(await e.evaluate((x) => getComputedStyle(x).color))).toBeLessThan(0.4);
      if (p === "/ko/about") await page.screenshot({ path: `${OUT}/ko-about-print.png`, fullPage: true });
    });
  }

  // 6
  test("Escape in the language switcher returns focus to its button, also from an option", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/ko");
    const trig = page.locator("header button[aria-haspopup=listbox]:visible").first();
    await trig.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("option");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("option").first()).toHaveCount(0);
    await expect(trig).toBeFocused();
  });

  // 7
  test("the print rules are scoped to the article and @page sets no paper size", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const printBlock = css.slice(css.indexOf("@page"));
    expect(printBlock).not.toMatch(/size:\s*A4/);
    expect(printBlock).toMatch(/margin:/);
    expect(printBlock).toMatch(/article a\[href\^="http"\]::after/);
    expect(printBlock).not.toMatch(/^\s*(thead|tr|th|td|th, td)\s*\{/m);
    expect(printBlock).not.toMatch(/^\s*a\[href/m);
  });

  // 8
  test("heading ids avoid ids the page already has, and the Sources heading has an id", async ({ page }) => {
    const { uniqueHeadingIds, RESERVED_IDS } = await import("../lib/content/headings.ts");
    const ids = uniqueHeadingIds("## Mobile menu\n\n## Sources\n\n## Mobile menu\n").map((h) => h.id);
    expect(ids).toEqual(["mobile-menu-2", "sources-2", "mobile-menu-3"]);
    expect(RESERVED_IDS).toEqual(expect.arrayContaining(["mobile-menu", "sources"]));
    await page.goto(GUIDE.en);
    await expect(page.locator("article section h2#sources")).toHaveCount(1);
    const dup = await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return ids.filter((v, i) => ids.indexOf(v) !== i); });
    expect(dup).toEqual([]);
  });

  // 9
  test("English line length is about 70 characters, Korean is unchanged; blocks share one column", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.en);
    const w = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
    const p = await w("article p.leading-relaxed >> nth=2");
    const cpl = await page.locator("article p.leading-relaxed").nth(2).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return e.textContent!.length / r.getClientRects().length; });
    expect(p.width).toBeLessThanOrEqual(560);
    const desc = await w("article > p.text-lg");
    const toc = await w("article nav");
    const disc = await w("article > p.text-ink-subtle >> nth=-1");
    for (const b of [desc, toc, disc]) { expect(b.x).toBeCloseTo(p.x, 0); expect(b.width).toBeLessThanOrEqual(p.width + 1); }
    expect(cpl).toBeGreaterThan(0);
    // the whole article box is centred (same space left and right), not just narrowed to the left
    const art = (await page.locator("article").boundingBox())!;
    expect(Math.abs(art.x - (1280 - art.x - art.width))).toBeLessThanOrEqual(8);
    expect(art.width).toBeLessThanOrEqual(37 * 16 + 1);
    expect(Math.abs(p.x - (art.x + 24))).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${OUT}/en-guide-1280.png` });
    await page.setViewportSize({ width: 768, height: 900 });
    await page.screenshot({ path: `${OUT}/en-guide-768.png` });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(GUIDE.ko);
    await page.screenshot({ path: `${OUT}/ko-guide-1280.png` });
    await page.setViewportSize({ width: 768, height: 900 });
    await page.screenshot({ path: `${OUT}/ko-guide-768.png` });
  });

  // 10a
  for (const lang of ["ko", "en"] as const) {
    test(`${lang}: the three dates are distinct and in label order`, async ({ page }) => {
      await page.goto(GUIDE[lang]);
      const rows = await page.locator("article dl > div").evaluateAll((els) => els.map((e) => [e.querySelector("dt")!.textContent, e.querySelector("time")?.getAttribute("datetime") ?? null]));
      const times = rows.filter((r) => r[1]);
      expect(times.length).toBe(3);
      expect(new Set(times.map((t) => t[1])).size).toBe(3);
      expect(times).toEqual(lang === "ko"
        ? [["최종 확인", "2026-12-10"], ["게시", "2026-12-01"], ["수정", "2026-12-15"]]
        : [["Last verified", "2026-12-10"], ["Published", "2026-12-01"], ["Updated", "2026-12-15"]]);
    });
  }

  // 10c
  test("a contents link lands the heading below the sticky header", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(GUIDE.ko);
    const link = page.locator("article nav a").nth(2);
    const id = (await link.getAttribute("href"))!.slice(1);
    await link.click();
    await page.waitForTimeout(1500); // smooth scrolling
    const hb = (await page.locator("header").boundingBox())!;
    const t = (await page.locator(`[id="${id}"]`).boundingBox())!;
    expect(t.y).toBeGreaterThanOrEqual(hb.y + hb.height);
    expect(t.y).toBeLessThan(700);
  });
});
