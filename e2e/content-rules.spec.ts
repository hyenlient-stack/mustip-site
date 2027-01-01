// Unit tests for the content rules (no browser, no server): PW_UNIT=1 pnpm exec playwright test e2e/content-rules.spec.ts
import { test, expect } from "@playwright/test";
import { todayKST } from "../lib/content/kst.ts";
import { frontmatterSchema, checkDates, addMonths } from "../lib/content/schema.ts";
import { contentRoot, knownAttorneyKeys, loadGuides, loadGlossary } from "../lib/content/load.ts";
import path from "node:path";
import { mkdtempSync, readFileSync, existsSync, rmSync, cpSync, writeFileSync, mkdirSync, appendFileSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import type { GuideEntry } from "../lib/content/load.ts";
import { approvalCode, contentHash, shortHash } from "../lib/content/canon.ts";
import { createHash, createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseLedger, approvalState, appendEvent, type LedgerEvent } from "../lib/content/ledger.ts";

const base = {
  title: "A valid guide title",
  description: "A valid description that is long enough to pass.",
  status: "draft",
};

test.describe("todayKST", () => {
  test("rolls over at 15:00 UTC", () => {
    expect(todayKST(new Date("2026-12-31T16:00:00Z"))).toBe("2027-01-01");
    expect(todayKST(new Date("2026-12-31T14:59:00Z"))).toBe("2026-12-31");
  });
});

test.describe("schema", () => {
  test("accepts a minimal valid file", () => {
    expect(frontmatterSchema.safeParse(base).success).toBe(true);
  });
  test("rejects a non-calendar date", () => {
    expect(frontmatterSchema.safeParse({ ...base, dateModified: "2001-13-45" }).success).toBe(false);
  });
  test("rejects dateModified before datePublished", () => {
    const r = frontmatterSchema.safeParse({ ...base, datePublished: "2026-05-02", dateModified: "2026-05-01" });
    expect(r.success).toBe(false);
  });
  test("rejects author featured0", () => {
    expect(frontmatterSchema.safeParse({ ...base, author: "featured0" }).success).toBe(false);
    expect(frontmatterSchema.safeParse({ ...base, author: "featured12" }).success).toBe(true);
  });
  test("rejects http and javascript source URLs", () => {
    for (const url of ["http://example.com/a", "javascript:alert(1)"]) {
      expect(frontmatterSchema.safeParse({ ...base, sources: [{ label: "src", url }] }).success).toBe(false);
      expect(
        frontmatterSchema.safeParse({ ...base, facts: [{ id: "f1", claim: "a claim here", source: url }] }).success,
      ).toBe(false);
    }
    expect(
      frontmatterSchema.safeParse({ ...base, sources: [{ label: "src", url: "https://example.com/a" }] }).success,
    ).toBe(true);
  });
  test("rejects duplicate fact ids", () => {
    const f = { id: "f1", claim: "a claim here", source: "https://example.com/a" };
    expect(frontmatterSchema.safeParse({ ...base, facts: [f, { ...f }] }).success).toBe(false);
  });
  test("fact verified is optional; effective dates are validated", () => {
    const f = { id: "f1", claim: "a claim here", source: "https://example.com/a" };
    const ok = frontmatterSchema.safeParse({ ...base, facts: [{ ...f, effectiveFrom: "2026-01-01", effectiveUntil: "2026-12-31" }] });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.facts[0].verified).toBe(false);
    expect(frontmatterSchema.safeParse({ ...base, facts: [{ ...f, effectiveFrom: "2026-02-30" }] }).success).toBe(false);
  });
  test("rejects an unknown key (typo reviewdue)", () => {
    expect(frontmatterSchema.safeParse({ ...base, reviewdue: "2027-01-01" }).success).toBe(false);
  });
  test("accepts translation.fromHash; the old masterHash key is gone", () => {
    const checks = { backTranslation: true, glossary: true, numbers: true, crossModel: true };
    expect(frontmatterSchema.safeParse({ ...base, translation: { from: "ko", fromHash: "abcdef123456", checks } }).success).toBe(true);
    expect(frontmatterSchema.safeParse({ ...base, translation: { from: "ko", masterHash: "abcdef123456", checks } }).success).toBe(false);
  });
});

test.describe("checkDates", () => {
  test("flags lastVerified in the future", () => {
    const fm = frontmatterSchema.parse({ ...base, lastVerified: "2027-01-02" });
    expect(checkDates(fm, "2027-01-01").length).toBeGreaterThan(0);
    expect(checkDates(fm, "2027-01-02")).toEqual([]);
  });
  test("flags dateModified or datePublished in the future", () => {
    const fm = frontmatterSchema.parse({ ...base, datePublished: "2027-01-02", dateModified: "2027-01-03" });
    expect(checkDates(fm, "2027-01-01").length).toBeGreaterThan(0);
  });
  test("flags dateModified before datePublished", () => {
    const fm = { ...frontmatterSchema.parse(base), datePublished: "2026-05-02", dateModified: "2026-05-01" };
    expect(checkDates(fm, "2027-01-01").length).toBeGreaterThan(0);
  });
  test("flags non-calendar dates", () => {
    const fm = { ...frontmatterSchema.parse(base), reviewDue: "2001-13-45" };
    expect(checkDates(fm, "2027-01-01").length).toBeGreaterThan(0);
  });
  test("passes sane dates", () => {
    const fm = frontmatterSchema.parse({ ...base, datePublished: "2026-05-01", dateModified: "2026-05-02", lastVerified: "2026-05-01" });
    expect(checkDates(fm, "2027-01-01")).toEqual([]);
  });
});

test.describe("loader", () => {
  const saved = { V: process.env.VERCEL, C: process.env.CONTENT_DIR, N: process.env.NODE_ENV };
  test.afterEach(() => {
    for (const [k, v] of [["VERCEL", saved.V], ["CONTENT_DIR", saved.C], ["NODE_ENV", saved.N]] as const) {
      const env = process.env as Record<string, string | undefined>;
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  });
  test("contentRoot ignores CONTENT_DIR on Vercel and in production", () => {
    process.env.CONTENT_DIR = "e2e/fixtures/content";
    delete process.env.VERCEL;
    expect(contentRoot()).toBe(path.resolve("e2e/fixtures/content"));
    process.env.VERCEL = "1";
    expect(contentRoot()).toBe(path.resolve("content"));
    delete process.env.VERCEL;
    Object.assign(process.env, { NODE_ENV: "production" });
    expect(contentRoot()).toBe(path.resolve("content"));
  });
  test("knownAttorneyKeys reads featuredN with a name", () => {
    const k = knownAttorneyKeys();
    expect(k.has("featured1")).toBe(true);
    expect(k.has("featured0")).toBe(false);
    expect(k.has("featured1Role")).toBe(false);
  });
});

test.describe("rules", () => {
  const caught: Record<string, string[]> = {
    ko: ["승소율이 높은 사무소", "등록을 보장합니다", "대한민국 최고 특허사무소", "국내 **최고**의 변리사", "타 사무소보다 저렴합니다", "등록되지 않으면 전액 환불", "No.1 특허법인", "성공률 99%"],
    en: ["99% of our applications are granted", "top-ranked firm", "no win, no fee", "cheaper than other firms", "unlike other law firms", "we guarantee registration"],
    ja: ["業界トップクラス", "全額返金", "１００％登録"],
    zh: ["业界第一", "授权率高达98%", "包过", "保證註冊"],
  };
  const clean: Record<string, string[]> = {
    ko: ["수수료의 100%를 감면받습니다", "최고의 효력", "최대 8개월까지 연장할 수 있습니다", "등록을 보장하지 않습니다"],
    en: ["Filing does not guarantee registration.", "top IP offices"],
    ja: ["結果を保証するものではありません"],
    zh: ["保证金", "我们不保证注册结果"],
  };
  for (const [lang, list] of Object.entries(caught)) {
    for (const s of list) {
      test(`ad rule catches ${lang}: ${s}`, async () => {
        const { adProblems } = await import("../lib/content/rules.ts");
        expect(adProblems(s, lang as "ko", {}).length).toBeGreaterThanOrEqual(1);
      });
    }
  }
  for (const [lang, list] of Object.entries(clean)) {
    for (const s of list) {
      test(`ad rule leaves ${lang}: ${s}`, async () => {
        const { adProblems } = await import("../lib/content/rules.ts");
        expect(adProblems(s, lang as "ko")).toEqual([]);
      });
    }
  }
  test("ad problems carry stable rule ids and an excerpt", async () => {
    const { adProblems } = await import("../lib/content/rules.ts");
    const r = adProblems("등록을 보장합니다", "ko");
    expect(r[0].rule).toBe("AD-GUARANTEE");
    expect(r[0].excerpt).toContain("보장");
  });
  test("a waiver covers its own sentence only and reports what it suppressed", async () => {
    const { adProblems, waivers } = await import("../lib/content/rules.ts");
    const t = "intro\nwe guarantee registration <!-- allow-ad: quoted statute -->\nthe best patent firm";
    expect(adProblems(t, "en").map((x) => x.rule)).toEqual(["AD-SUPERLATIVE"]);
    // Wave C follow-up: a waiver's sentence never reaches the previous soft-wrapped line ("intro")
    expect(waivers(t)).toEqual([{ line: 2, reason: "quoted statute", suppressed: [{ rule: "AD-GUARANTEE", excerpt: "we guarantee registratio" }] }]);
    expect(adProblems("we guarantee registration <!-- allow-ad: -->", "en").length).toBe(1);
  });
  test("a waiver after a sentence leaves the other claims in the paragraph flagged", async () => {
    const { adProblems, waivers } = await import("../lib/content/rules.ts");
    const t = "We guarantee registration. The best patent firm. <!-- allow-ad: reason -->";
    expect(adProblems(t, "en").map((x) => x.rule)).toEqual(["AD-GUARANTEE"]);
    expect(waivers(t)[0].suppressed.map((x) => x.rule)).toEqual(["AD-SUPERLATIVE"]);
  });
  test("a waiver in the middle of a sentence covers that sentence", async () => {
    const { adProblems } = await import("../lib/content/rules.ts");
    const t = "We guarantee <!-- allow-ad: statute --> registration. The best patent firm.";
    expect(adProblems(t, "en").map((x) => x.rule)).toEqual(["AD-SUPERLATIVE"]);
  });
  test("a multi-line waiver comment is supported", async () => {
    const { adProblems, waivers } = await import("../lib/content/rules.ts");
    const t = "we guarantee x <!-- allow-ad: a\nb -->";
    expect(adProblems(t, "en")).toEqual([]);
    expect(waivers(t).map((w) => [w.line, w.reason])).toEqual([[1, "a b"]]);
  });
  test("a waiver inside code is ignored", async () => {
    const { adProblems, waivers } = await import("../lib/content/rules.ts");
    expect(adProblems("`<!-- allow-ad: r -->` we guarantee registration", "en").length).toBe(1);
    expect(adProblems("```\n<!-- allow-ad: r -->\n```\nwe guarantee registration", "en").length).toBe(1);
    expect(waivers("`<!-- allow-ad: r -->`")).toEqual([]);
  });
  test("each ad rule is caught in each language with its own id", async () => {
    const { adProblems } = await import("../lib/content/rules.ts");
    const table: [string, "ko" | "en" | "ja" | "zh", string][] = [
      ["승소율이 높은 사무소", "ko", "AD-RATE"], ["99% of our applications are granted", "en", "AD-RATE"], ["登録率が高い", "ja", "AD-RATE"], ["授权率高达98%", "zh", "AD-RATE"],
      ["국내 최고 변리사", "ko", "AD-SUPERLATIVE"], ["the best patent firm", "en", "AD-SUPERLATIVE"], ["業界トップクラス", "ja", "AD-SUPERLATIVE"], ["业界第一", "zh", "AD-SUPERLATIVE"],
      ["등록을 보장합니다", "ko", "AD-GUARANTEE"], ["we guarantee registration", "en", "AD-GUARANTEE"], ["全額返金", "ja", "AD-GUARANTEE"], ["保證註冊", "zh", "AD-GUARANTEE"],
      ["업계 최저가", "ko", "AD-PRICE"], ["lowest price", "en", "AD-PRICE"], ["最安", "ja", "AD-PRICE"], ["最低价", "zh", "AD-PRICE"],
      ["타 사무소보다 저렴합니다", "ko", "AD-COMPARE"], ["cheaper than other firms", "en", "AD-COMPARE"], ["他の事務所より安い", "ja", "AD-COMPARE"], ["与其他事务所相比", "zh", "AD-COMPARE"],
      ["반드시 등록됩니다", "ko", "AD-EXPECT"], ["We are 100% success", "en", "AD-EXPECT"], ["必ず登録されます", "ja", "AD-EXPECT"], ["一定能注册", "zh", "AD-EXPECT"],
    ];
    for (const [s, l, rule] of table) expect(adProblems(s, l).map((x) => x.rule), s).toContain(rule);
  });
  test("disclaimers and statistics are not claims", async () => {
    const { adProblems } = await import("../lib/content/rules.ts");
    expect(adProblems("本文仅供一般参考,不构成对授权结果的保证。", "zh")).toEqual([]);
    expect(adProblems("Registration rate statistics are published annually by KIPO.", "en")).toEqual([]);
    expect(adProblems("특허청의 등록률 통계는 매년 발표됩니다.", "ko")).toEqual([]);
    expect(adProblems("성공률 99%", "ko").length).toBeGreaterThan(0);
    expect(adProblems("we guarantee registration", "en").length).toBeGreaterThan(0);
    expect(adProblems("授权率高达98%", "zh").length).toBeGreaterThan(0);
    expect(adProblems("我们不仅提供服务,而且保证注册", "zh").length).toBeGreaterThan(0);
  });
  test("glossary matches whole Korean terms", async () => {
    const { glossaryProblems } = await import("../lib/content/rules.ts");
    const g = [{ ko: "특허", en: "patent", ja: "特許", zh: "专利" }];
    expect(glossaryProblems("특허청 안내", "Guide to KIPO", "en", g)).toEqual([]);
    expect(glossaryProblems("특허권 안내", "Guide to rights", "en", g)).toEqual([]);
    expect(glossaryProblems("특허를 출원", "Guide", "en", g).length).toBe(1);
    expect(glossaryProblems("특허는 중요하다", "Guide", "en", g).length).toBe(1);
    expect(glossaryProblems("특허청과 특허는 다르다", "a patent", "en", g)).toEqual([]);
  });
  test("stripForLint keeps text, drops syntax, normalises width", async () => {
    const { stripForLint } = await import("../lib/content/rules.ts");
    // Wave A: the rendered text; code-span backticks are not shown to readers
    expect(stripForLint("**a** __b__ ~~c~~ [label](https://x.y) ![alt](i.png) `code_x` １００％")).toBe("a b c label alt code_x 100%");
  });
  test("dates", async () => {
    const { dateStyleProblems } = await import("../lib/content/rules.ts");
    for (const s of ["2026. 12. 31.", "2026/12/31", "12/31/2026", "31 December 2026", "July 2025", "2027년부터", "令和8年", "３月１６日"]) {
      expect(dateStyleProblems(s).length, s).toBeGreaterThan(0);
    }
    expect(dateStyleProblems("시행일은 2027-01-01입니다.")).toEqual([]);
    expect(dateStyleProblems("see https://example.com/2026/12/31/post")).toEqual([]);
  });
  test("markers", async () => {
    const { placeholderProblems } = await import("../lib/content/rules.ts");
    for (const s of ["[확인필요]", "(확인 필요)", "[검토 필요]", "[要確認]", "TODO: check", "[citation needed]"]) {
      expect(placeholderProblems(s).length, s).toBeGreaterThan(0);
    }
    expect(placeholderProblems("기한은 4개월입니다.")).toEqual([]);
  });
  test("numerals", async () => {
    const { numeralStyleProblems } = await import("../lib/content/rules.ts");
    const hit: [string, "ko" | "ja" | "zh" | "en"][] = [["삼십일 일", "ko"], ["오만 원", "ko"], ["三か月", "ja"], ["四个月", "zh"], ["five months", "en"]];
    for (const [s, l] of hit) {
      const r = numeralStyleProblems(s, l);
      expect(r.length, s).toBeGreaterThan(0);
      expect(r[0]).toContain("use Arabic digits");
    }
    for (const [s, l] of [["일반", "ko"], ["一般", "ja"], ["一括", "ja"], ["5万円", "ja"], ["4 months", "en"]] as const) {
      expect(numeralStyleProblems(s, l), s).toEqual([]);
    }
  });
  test("glossary", async () => {
    const { glossaryProblems } = await import("../lib/content/rules.ts");
    const g = [{ ko: "연차등록료", en: "annuity", ja: "年金", zh: "年费" }];
    expect(glossaryProblems("연차 등록료 안내", "Annuity guide", "en", g)).toEqual([]);
    expect(glossaryProblems("연차 등록료 안내", "Annual fee guide", "en", g).length).toBe(1);
    expect(glossaryProblems("연차등록료 안내", "an annuitykeeper", "en", g).length).toBe(1);
    expect(glossaryProblems("연차등록료 안내", "x", "en", [])).toEqual([]);
    // Wave B7: a term with no rendering for the language is skipped for that language (was: reported)
    expect(glossaryProblems("연차등록료 안내", "x", "ja", [{ ko: "연차등록료" }])).toEqual([]);
    expect(glossaryProblems("연차등록료 연차등록료", "an annuity, not an annuity", "en", g)).toEqual([]);
    expect(glossaryProblems("연차등록료 연차등록료 연차등록료", "an annuity, not an annuity", "en", g).length).toBe(1);
  });
  test("urlsIn", async () => {
    const { urlsIn } = await import("../lib/content/rules.ts");
    expect(urlsIn("see (https://a.b/c). and https://d.e")).toEqual(["https://a.b/c", "https://d.e"]);
  });
});

test.describe("quantities", () => {
  const KO = `# 수수료

| 구분 | 금액 |
|---|---|
| 1~3년차 | 36,000원 |
| 4~6년차 | 100,000원 |
| 7~9년차 | 200,000원 |

청구항 10개까지는 추가 비용이 없습니다.
`;
  const EN = `# Fees

| Period | Amount |
|---|---|
| Years 1~3 | KRW 36,000 |
| Years 4~6 | KRW 100,000 |
| Years 7~9 | KRW 200,000 |

Up to 10 claims carry no extra fee.
`;
  test("(a) identical tables pass", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster(KO, EN)).toEqual({ ok: true, problems: [] });
  });
  test("(b) swapped amounts fail naming the row", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    const bad = EN.replace("100,000", "@@").replace("200,000", "100,000").replace("@@", "200,000");
    const r = compareToMaster(KO, bad);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.includes("4~6년차"))).toBe(true);
    expect(r.problems.some((p) => p.includes("7~9년차"))).toBe(true);
  });
  test("(b2) row or cell count mismatch fails", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster(KO, EN.replace("| Years 7~9 | KRW 200,000 |\n", "")).ok).toBe(false);
    expect(compareToMaster(KO, EN.replace("| Years 7~9 | KRW 200,000 |", "| Years 7~9 | KRW 200,000 | x |")).ok).toBe(false);
  });
  test("(c) unit mismatch fails", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster("4개월", "4 months").ok).toBe(true);
    expect(compareToMaster("4개월", "4 years").ok).toBe(false);
    expect(compareToMaster("1개월", "1 day").ok).toBe(false);
    expect(compareToMaster("4개월", "4か月").ok).toBe(true);
    expect(compareToMaster("4개월", "4个月").ok).toBe(true);
  });
  test("(d) spelled-out numbers are a style problem, table digits still extracted", async () => {
    const { numeralStyleProblems } = await import("../lib/content/rules.ts");
    const { extractQuantities } = await import("../lib/content/quantities.ts");
    expect(numeralStyleProblems("five months", "en").length).toBe(1);
    expect(extractQuantities("five months")).toEqual([]);
    expect(extractQuantities("| Term | 4 |").map((q) => q.value)).toEqual(["4"]);
  });
  test("(e) dates compare as ordered tuples", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster("마감 2027-01-02", "Deadline 2027-01-02").ok).toBe(true);
    expect(compareToMaster("마감 2027-01-02", "Deadline 2027-02-01").ok).toBe(false);
  });
  test("(f) full-width digits", async () => {
    const { extractQuantities, compareToMaster } = await import("../lib/content/quantities.ts");
    expect(extractQuantities("９９일")).toEqual([{ value: "99", unit: "day", raw: "99일" }]);
    expect(compareToMaster("９９일", "99일").ok).toBe(true);
  });
  test("(g) code fences and inline code count", async () => {
    const { extractQuantities } = await import("../lib/content/quantities.ts");
    expect(extractQuantities("```\nfee = 36000\n```").map((q) => q.value)).toEqual(["36000"]);
    expect(extractQuantities("use `7` here").map((q) => q.value)).toEqual(["7"]);
  });
  test("(h) 3만 원 is a style problem, not parsed as 30000", async () => {
    const { numeralStyleProblems } = await import("../lib/content/rules.ts");
    const { extractQuantities } = await import("../lib/content/quantities.ts");
    expect(numeralStyleProblems("3만 원", "ko").length).toBeGreaterThan(0);
    expect(extractQuantities("3만 원").some((q) => q.value === "30000")).toBe(false);
  });
  test("(i) article references match across languages", async () => {
    const { extractQuantities, compareToMaster } = await import("../lib/content/quantities.ts");
    const ko = extractQuantities("제81조의3제1항");
    expect(ko.map((q) => q.value)).toEqual(["81", "3", "1"]);
    expect(ko.every((q) => q.unit === "article")).toBe(true);
    expect(compareToMaster("제81조의3제1항", "Article 81-3(1)").ok).toBe(true);
    expect(compareToMaster("제81조의3제1항", "第81条の3第1項").ok).toBe(true);
    expect(compareToMaster("제81조의3제1항", "第81条之3第1款").ok).toBe(true);
    expect(compareToMaster("제81조의3제1항", "Article 81-2(1)").ok).toBe(false);
  });
  test("(j) prose is a multiset", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    expect(compareToMaster("36,000원에 10개 곱하기 20,000원", "10 × KRW 20,000 plus KRW 36,000").ok).toBe(true);
    expect(compareToMaster("36,000원에 10개 곱하기 20,000원", "10 × KRW 20,000 plus KRW 30,000").ok).toBe(false);
  });
  test("(k) unsourcedQuantities respects units", async () => {
    const { unsourcedQuantities } = await import("../lib/content/quantities.ts");
    const facts = ["청구항 10개, 4년차 36,000원"];
    expect(unsourcedQuantities("10 claims, 36,000원, 4년차", facts)).toEqual([]);
    const r = unsourcedQuantities("수수료는 10%입니다", facts);
    expect(r.length).toBe(1);
    expect(r[0]).toContain("percent");
  });
  test("extras: ranges, thousands, urls, list markers, headings", async () => {
    const { extractQuantities } = await import("../lib/content/quantities.ts");
    expect(extractQuantities("4~6년차").map((q) => `${q.value}${q.unit}`)).toEqual(["4year", "6year"]);
    expect(extractQuantities("1,000,000원")[0]).toMatchObject({ value: "1000000", unit: "krw" });
    expect(extractQuantities("see https://a.b/c/12345?x=9 now")).toEqual([]);
    // Wave A: "  2) nested" directly under a paragraph line is paragraph text in CommonMark (readers see
    // "2)"), so the nested list needs its blank line to be a list
    expect(extractQuantities("## Title\n1. first\n- second\n\n  2) nested")).toEqual([]);
    expect(extractQuantities("[x](https://a.b/9) and a1b2c3d4e5f6")).toEqual([]);
  });
  test("fix: unrecognised or different unit words fail", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    const no = (a: string, b: string) => expect(compareToMaster(a, b).ok, `${a} vs ${b}`).toBe(false);
    no("6개월", "6 weeks"); no("6개월", "6 hours"); no("6개월", "6 mos");
    no("3년", "3 yrs");
    no("36,000원", "USD 36,000"); no("36,000원", "36,000 USD"); no("36,000원", "$36,000"); no("36,000원", "¥36,000");
    no("수수료 18%", "fee 18");
    no("3년분", "3 days");
    const tbl = (v: string, h: string) => `| Item | ${h} |\n|---|---|\n| Fee | ${v} |`;
    no("| 구분 | 금액 |\n|---|---|\n| 수수료 | 13,000원 |", tbl("13,000", "Amount"));
  });
  test("fix: faithful translations pass", async () => {
    const { compareToMaster, extractQuantities } = await import("../lib/content/quantities.ts");
    const yes = (a: string, b: string) => expect(compareToMaster(a, b), `${a} vs ${b}`).toEqual({ ok: true, problems: [] });
    yes("3년분", "3 years"); yes("1년분씩", "1 year"); yes("6개월분", "6 months"); yes("3개월치", "3 months"); yes("30일치", "30 days");
    expect(extractQuantities("3년분").map((q) => q.unit)).toEqual(["year"]);
    expect(extractQuantities("30일치").map((q) => q.unit)).toEqual(["day"]);
    yes("| 구분 | 금액 |\n|---|---|\n| 수수료 | 13,000원 |", "| Item | Amount (KRW) |\n|---|---|\n| Fee | 13,000 |");
    yes("청구항 1항당 13,000원", "KRW 13,000 per claim");
    yes("청구항마다 13,000원", "KRW 13,000 each claim");
    yes("청구항 1항당 13,000원", "KRW 13,000 per 1 claim");
    yes("청구항이 10개", "10 claims"); yes("청구항 10개", "10 claims");
    yes("2배", "2×"); yes("2배", "2 times"); yes("5회", "5 times");
    yes("제79조제1항", "Art. 79(1)"); yes("제79조제1항", "§79(1)");
    yes("4개월", "4-month"); yes("3년", "3-year");
  });
  test("fix: pipe-less and fenced tables are compared by row", async () => {
    const { compareToMaster } = await import("../lib/content/quantities.ts");
    const a = "구분 | 금액\n---|---\n1~3년차 | 36,000원\n4~6년차 | 100,000원";
    expect(compareToMaster(a, "Period | Amount\n---|---\nYears 1~3 | KRW 36,000\nYears 4~6 | KRW 100,000").ok).toBe(true);
    const swapped = compareToMaster(a, "Period | Amount\n---|---\nYears 1~3 | KRW 100,000\nYears 4~6 | KRW 36,000");
    expect(swapped.ok).toBe(false);
    expect(swapped.problems.some((p) => p.includes("row"))).toBe(true);
    const f = "```\n| 구분 | 금액 |\n|---|---|\n| 1~3년차 | 36,000원 |\n| 4~6년차 | 100,000원 |\n```";
    expect(compareToMaster(f, f).ok).toBe(true);
    const fs = f.replace("36,000", "@").replace("100,000", "36,000").replace("@", "100,000");
    const r = compareToMaster(f, fs);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.includes("row"))).toBe(true);
  });
  test("fix: unsourcedQuantities strict on none", async () => {
    const { unsourcedQuantities } = await import("../lib/content/quantities.ts");
    expect(unsourcedQuantities("10 claims", ["fact 10"]).length).toBe(1);
    expect(unsourcedQuantities("10", ["10 claims"]).length).toBe(1);
    expect(unsourcedQuantities("10", ["fact 10"])).toEqual([]);
  });
});

// ---- Wave A: lint and number lock see exactly what readers see -------------------------------------
test.describe("wave A: rendered text", () => {
  const rules = () => import("../lib/content/rules.ts");
  const qty = () => import("../lib/content/quantities.ts");
  const ruleIds = async (s: string, lang: "ko" | "en" | "ja" | "zh" = "ko") => (await rules()).adProblems(s, lang).map((h) => h.rule);

  test("A1: a link whose destination is not a URL is plain text, and is linted and locked", async () => {
    const { unsourcedQuantities } = await qty();
    const a = "[안내](국내 최고 특허사무소, 등록률 99% 보장, 수수료 50,000원)";
    expect(await ruleIds(a)).toEqual(expect.arrayContaining(["AD-SUPERLATIVE", "AD-RATE", "AD-GUARANTEE"]));
    const ua = unsourcedQuantities(a, []);
    expect(ua.some((x) => x.startsWith("99 percent"))).toBe(true);
    expect(ua.some((x) => x.startsWith("50000 krw"))).toBe(true);
    expect(await ruleIds("[안내][국내 최고 특허사무소 등록 보장]")).toEqual(expect.arrayContaining(["AD-SUPERLATIVE", "AD-GUARANTEE"]));
    const e = "[*](We are the best patent firm; success guaranteed; fee KRW 99,000)";
    expect(await ruleIds(e, "en")).toEqual(expect.arrayContaining(["AD-SUPERLATIVE", "AD-GUARANTEE"]));
    expect(unsourcedQuantities(e, []).some((x) => x.startsWith("99000 krw"))).toBe(true);
  });

  test("A1: a real link's destination is not text, its label is (Wave C I3: its title is not, the site does not render it)", async () => {
    const { renderText } = await import("../lib/content/render-text.ts");
    const r = renderText('보기: [안내 페이지](https://example.com/best-firm-99 "참고 자료") ![도표 설명](x.png)');
    expect(r.segments.join(" ")).toContain("안내 페이지");
    expect(r.segments.join(" ")).not.toContain("참고 자료");
    expect(r.links[0]).toMatchObject({ kind: "link", title: "참고 자료" });
    expect(r.segments.join(" ")).toContain("도표 설명");
    expect(r.segments.join(" ")).not.toContain("example.com");
  });

  test("A1/A2e: the waiver reason is linted and must be at least 8 characters", async () => {
    const { htmlProblems } = await rules();
    const bad = htmlProblems("안녕하세요. <!-- allow-ad: 국내 최고 특허사무소 등록률 99% 보장 -->");
    expect(bad.some((p) => p.includes("AD-SUPERLATIVE"))).toBe(true);
    expect(htmlProblems("등록을 보장합니다. <!-- allow-ad: 짧음 -->").some((p) => p.includes("at least 8"))).toBe(true);
    expect(htmlProblems("등록을 보장합니다. <!-- allow-ad: 법령 문구를 그대로 인용 -->")).toEqual([]);
  });

  test("A1: any other raw HTML in a body is a blocker", async () => {
    const { htmlProblems } = await rules();
    const p = htmlProblems("<!-- 수수료는 50,000원 -->");
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("raw HTML");
    expect(htmlProblems("글자 <b>굵게</b> 표시").length).toBe(2);
    // a waiver that shares its HTML block with hidden text is not a waiver
    expect(htmlProblems("<!-- allow-ad: 법령 문구를 그대로 인용 --> 등록을 보장합니다.")[0]).toContain("raw HTML");
    expect(htmlProblems("본문에는 HTML이 없습니다. `<!-- 코드 안 -->`")).toEqual([]);
  });

  test("A1: a waiver comment is not rendered by the site component or the pack (skipHtml)", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Markdown } = await import("../components/markdown.tsx");
    const s = "등록 안내입니다. <!-- allow-ad: 법령 문구를 그대로 인용 -->";
    const html = renderToStaticMarkup(createElement(Markdown, { children: s }));
    expect(html).toContain("등록 안내입니다.");
    expect(html).not.toContain("allow-ad");
    expect(html).not.toContain("&lt;!--");
  });

  test("A1: the site component, the pack and the extractor use the one shared options module", async () => {
    for (const f of ["components/markdown.tsx", "scripts/content/pack-lib.ts", "lib/content/render-text.ts"]) {
      const src = readFileSync(path.resolve(f), "utf8");
      expect(src, f).toMatch(/from "(?:\.\.\/)*(?:\.\/|lib\/content\/|@\/lib\/content\/)markdown-options(?:\.ts)?"/);
      expect(src, f).toContain("markdownOptions");
      expect(src, f).not.toMatch(/import remarkGfm/);
    }
    const { markdownOptions } = await import("../lib/content/markdown-options.ts");
    expect(markdownOptions.skipHtml).toBe(true);
  });

  test("A1: single tildes are not strikethrough on the site or in the pack", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Markdown } = await import("../components/markdown.tsx");
    const s = "4~6년차는 36,000원, 13~25년차는 324,000원";
    expect(renderToStaticMarkup(createElement(Markdown, { children: s }))).not.toContain("<del>");
    const saved = process.env.CONTENT_DIR;
    const d = mkdtempSync(path.join(tmpdir(), "packdel-"));
    try {
      cpSync(path.resolve("e2e/fixtures/content"), d, { recursive: true });
      process.env.CONTENT_DIR = d;
      const { buildPack } = await import("../scripts/content/pack-lib.ts");
      const p = buildPack("sample-fixture", "ko", "2026-12-31");
      expect(p.entry.body).toContain("4~6년차는 매년 36,000원, 13~25년차는 324,000원"); // the fixture's wording of s
      expect(p.html).not.toContain("<del>");
      // a waiver comment in the body is not shown in the pack's body either
      const f = path.join(d, "guides", "sample-fixture", "ko.md");
      writeFileSync(f, readFileSync(f, "utf8").replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. <!-- allow-ad: 법령 문구를 그대로 인용 -->"));
      const q = buildPack("sample-fixture", "ko", "2026-12-31");
      expect(q.html).not.toContain("allow-ad");
      expect(q.html).toContain("법령 문구를 그대로 인용"); // listed in the waiver section for the attorney
    } finally {
      if (saved === undefined) delete process.env.CONTENT_DIR;
      else process.env.CONTENT_DIR = saved;
      rmSync(d, { recursive: true, force: true });
    }
  });

  test("A2: invisible characters, entities and line breaks do not hide a claim", async () => {
    for (const s of ["국내 최\u200B고 특허사무소", "국내 최&zwnj;고 특허사무소", "국내 최&#x200b;고 특허사무소", "국내 최\u00AD고 특허사무소", "국내 최&shy;고 특허사무소", "등록을\n보장합니다", "승소\n률이 높습니다", "국내 최\uFE0F고 특허사무소", "국내 **최**고 특허사무소"]) {
      expect((await ruleIds(s)).length, JSON.stringify(s)).toBeGreaterThan(0);
    }
  });

  test("A2: the ad rules of all four languages run on every file", async () => {
    expect(await ruleIds("We are the best patent firm", "ko")).toContain("AD-SUPERLATIVE");
    expect(await ruleIds("국내 최고 특허사무소", "en")).toContain("AD-SUPERLATIVE");
    expect(await ruleIds("业界第一", "ja")).toContain("AD-SUPERLATIVE");
    expect(await ruleIds("業界トップクラス", "zh")).toContain("AD-SUPERLATIVE");
  });

  test("A2: a negation exempts only when attached to the same verb phrase", async () => {
    expect(await ruleIds("등록 보장 – 불가능은 없습니다")).toContain("AD-GUARANTEE");
    expect(await ruleIds("No risk: your grant is guaranteed", "en")).toContain("AD-GUARANTEE");
    expect(await ruleIds("Nothing is impossible. We guarantee registration.", "en")).toContain("AD-GUARANTEE");
    expect(await ruleIds("We never sleep; registration guaranteed", "en")).toContain("AD-GUARANTEE");
    for (const [s, l] of [["등록을 보장하지 않습니다", "ko"], ["등록을 보장할 수 없습니다", "ko"], ["등록이 보장되는 것은 아닙니다", "ko"], ["We do not guarantee registration", "en"], ["We cannot guarantee registration", "en"], ["There is no guarantee of registration", "en"], ["Registration is not guaranteed.", "en"], ["We don't guarantee a grant", "en"]] as const) {
      expect(await ruleIds(s, l), s).toEqual([]);
    }
  });

  test("A2: waiver scoping uses one index space (emoji before a waiver)", async () => {
    const { adProblems } = await rules();
    const t = "😀😀😀😀😀😀 등록을 보장합니다. <!-- allow-ad: 법령 문구를 그대로 인용 --> 국내 최고 특허사무소입니다.";
    expect(adProblems(t, "ko").map((h) => h.rule)).toEqual(["AD-SUPERLATIVE"]);
  });

  test("A3a: digits split by markup or invisible characters are one number", async () => {
    const { unsourcedQuantities } = await qty();
    for (const s of ["기간은 1\u200B6개월입니다", "기간은 **1**6개월입니다", "기간은 1&#8203;6개월입니다"]) {
      expect(unsourcedQuantities(s, ["기간 6개월"]), s).toEqual(['16 month ("16개월")']);
    }
  });

  test("A3b: a bare master number keeps its column unit", async () => {
    const { compareToMaster } = await qty();
    const ko = "| 구분 | 금액(원) |\n|---|---|\n| 기본 | 36,000 |";
    const en = (cell: string, h = "Amount") => `| Item | ${h} |\n|---|---|\n| Basic | ${cell} |`;
    expect(compareToMaster(ko, en("USD 36,000 per month")).ok).toBe(false);
    expect(compareToMaster(ko, en("36,000 USD")).ok).toBe(false);
    expect(compareToMaster(ko, en("KRW 36,000")).ok).toBe(true);
    expect(compareToMaster(ko, en("36,000", "Amount (KRW)")).ok).toBe(true);
    expect(compareToMaster(ko, en("36,000", "Amount (USD)")).ok).toBe(false);
    // no unit in the master header: a bare number matches only a bare number
    const bare = "| 구분 | 금액 |\n|---|---|\n| 기본 | 36,000 |";
    expect(compareToMaster(bare, en("USD 36,000 per month")).ok).toBe(false);
    expect(compareToMaster(bare, en("36,000")).ok).toBe(true);
    expect(compareToMaster("수수료 36,000", "fee USD 36,000").ok).toBe(false);
  });

  test("A3c: magnitude words are part of the quantity", async () => {
    const { compareToMaster, extractQuantities } = await qty();
    expect(compareToMaster("연 36,000원", "KRW 36,000 million per year").ok).toBe(false);
    expect(compareToMaster("연 324,000원", "₩324,000k per year").ok).toBe(false);
    expect(compareToMaster("연 36,000원", "KRW 36,000 thousand").ok).toBe(false);
    expect(compareToMaster("36,000원", "36,000万円").ok).toBe(false);
    expect(compareToMaster("KRW 36 million", "KRW 36,000 thousand").ok).toBe(true);
    const t = extractQuantities("3조 원");
    expect(t.some((q) => q.unit === "article")).toBe(false);
    expect(compareToMaster("제3조", "3조 원").ok).toBe(false);
    expect(extractQuantities("제3조").map((q) => q.unit)).toEqual(["article"]);
  });

  test("A3d: spelled numerals are numeral-style problems", async () => {
    const { numeralStyleProblems } = await rules();
    for (const [s, l] of [["두 달", "ko"], ["한 달 이내", "ko"], ["삼 개월", "ko"], ["육 개월", "ko"], ["보름 안에", "ko"], ["일주일 이내", "ko"], ["절반", "ko"], ["eighty-day period", "en"], ["seventy days", "en"], ["half a year", "en"], ["a half-year term", "en"], ["a fortnight", "en"], ["半年", "ja"]] as const) {
      const r = numeralStyleProblems(s, l);
      expect(r.length, s).toBeGreaterThan(0);
      expect(r[0], s).toContain("Arabic digits");
    }
    for (const s of ["이사회 결의", "이사회는", "이 건은 중요합니다", "사건 번호", "이번 달", "일반", "회사"]) {
      expect(numeralStyleProblems(s, "ko"), s).toEqual([]);
    }
  });

  test("A3e: 100분의 50 is 50 percent", async () => {
    const { compareToMaster, extractQuantities } = await qty();
    expect(extractQuantities("100분의 50")).toEqual([expect.objectContaining({ value: "50", unit: "percent" })]);
    expect(compareToMaster("100분의 50", "50%").ok).toBe(true);
    expect(compareToMaster("100분의 50", "百分之50").ok).toBe(true);
    expect(compareToMaster("100분의 50", "50 minutes").ok).toBe(false);
  });

  test("A1: the gate blocks raw HTML in a body and a short waiver reason", async () => {
    const saved = { C: process.env.CONTENT_DIR, H: process.env.CONTENT_HOLD };
    const d = mkdtempSync(path.join(tmpdir(), "gatehtml-"));
    try {
      cpSync(path.resolve("e2e/fixtures/content"), d, { recursive: true });
      process.env.CONTENT_DIR = d;
      delete process.env.CONTENT_HOLD;
      const f = path.join(d, "guides", "sample-fixture", "ko.md");
      writeFileSync(f, readFileSync(f, "utf8").replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요.\n\n<!-- 수수료는 50,000원 -->"));
      const g = await import("../lib/content/gate.ts");
      const r = g.evaluateAll("2026-12-31").results.find((x) => x.entry.lang === "ko")!.result;
      expect(r.blockers.some((b) => b.includes("raw HTML"))).toBe(true);
      writeFileSync(f, readFileSync(f, "utf8").replace("\n\n<!-- 수수료는 50,000원 -->", " 등록을 보장합니다. <!-- allow-ad: 인용 -->"));
      const r2 = g.evaluateAll("2026-12-31").results.find((x) => x.entry.lang === "ko")!.result;
      expect(r2.blockers.some((b) => b.includes("raw HTML"))).toBe(false);
      expect(r2.blockers.some((b) => b.startsWith("waiver reason must be at least 8 characters"))).toBe(true);
      expect(r2.blockers.some((b) => b.startsWith("advertising rule"))).toBe(false); // the waiver itself still applies
    } finally {
      if (saved.C === undefined) delete process.env.CONTENT_DIR; else process.env.CONTENT_DIR = saved.C;
      if (saved.H !== undefined) process.env.CONTENT_HOLD = saved.H;
      rmSync(d, { recursive: true, force: true });
    }
  });
});

test.describe("hash and ledger", () => {
  const mk = (over: Record<string, unknown> = {}, body = "Line one\nLine two\n"): GuideEntry => ({
    slug: "g", lang: "ko", file: "g/ko.md", body,
    frontmatter: {
      title: "A valid guide title", description: "A valid description that is long enough.", status: "draft",
      author: "featured1", reviewedBy: "featured2", reviewDue: "2027-06-01",
      sources: [{ label: "KIPO", url: "https://www.kipo.go.kr/a" }],
      facts: [{ id: "f1", claim: "The fee is 10 won.", source: "https://www.kipo.go.kr/a", verified: false, effectiveUntil: "2027-03-16" }],
      ...over,
    } as GuideEntry["frontmatter"],
  });
  const h = (e: GuideEntry, g = "glossary-1") => contentHash(e, g); // Wave C I5: a glossary digest string

  test("hash is 64 hex and shortHash is 8", () => {
    expect(h(mk())).toMatch(/^[0-9a-f]{64}$/);
    expect(shortHash(h(mk()))).toBe(h(mk()).slice(0, 8));
  });
  test("hash ignores CRLF, trailing spaces and verified flags", () => {
    const base = h(mk());
    expect(h(mk({}, "Line one\r\nLine two\r\n"))).toBe(base);
    expect(h(mk({}, "Line one  \nLine two\t\n\n\n"))).toBe(base);
    const f = mk().frontmatter.facts.map((x) => ({ ...x, verified: true }));
    expect(h(mk({ facts: f }))).toBe(base);
  });
  test("hash changes with each hashed field", () => {
    const base = h(mk());
    const fact = (o: object) => [{ ...mk().frontmatter.facts[0], ...o }];
    const variants: string[] = [
      h(mk({ title: "Another guide title" })),
      h(mk({ description: "Another description that is long enough." })),
      h(mk({}, "Line one\nLine 2\n")),
      h(mk({ facts: fact({ claim: "The fee is 11 won." }) })),
      h(mk({ sources: [{ label: "KIPO", url: "https://www.kipo.go.kr/b" }] })),
      h(mk({ reviewedBy: "featured3" })),
      h(mk({ author: "featured3" })),
      h(mk({ reviewDue: "2027-07-01" })),
      h(mk({ lastVerified: "2026-12-01" })),
      h(mk({ datePublished: "2026-12-01" })), // Wave B5: readers see both dates (JSON-LD, sitemap)
      h(mk({ dateModified: "2026-12-02" })),
      h(mk({ facts: fact({ effectiveUntil: "2027-03-17" }) })),
      h(mk({ facts: fact({ effectiveFrom: "2027-01-01" }) })),
      h({ ...mk(), lang: "en" }, "glossary-2"), // the glossary digest counts for translations only (coordinator ruling)
      h(mk({ translation: { from: "ko", fromHash: "abcdef1234", checks: { backTranslation: true, glossary: true, numbers: true, crossModel: true } } })),
      h(mk({ translation: { from: "ko", fromHash: "abcdef1234", checks: { backTranslation: true, glossary: true, numbers: false, crossModel: true } } })), // Wave C I5
    ];
    for (const v of variants) expect(v).not.toBe(base);
    expect(new Set(variants).size).toBe(variants.length);
    // a Korean master never depends on the glossary; a translation does
    expect(h(mk(), "glossary-2")).toBe(base);
    expect(h({ ...mk(), lang: "en" }, "glossary-2")).not.toBe(h({ ...mk(), lang: "en" }, "glossary-1"));
  });
  test("hash is NFC-stable", () => {
    expect(h(mk({ title: "A caf\u00e9 guide title" }))).toBe(h(mk({ title: "A cafe\u0301 guide title" })));
  });

  const ev = (event: LedgerEvent["event"], hash: string, o: Partial<LedgerEvent> = {}): LedgerEvent =>
    ({ at: "2026-12-30T01:00:00.000Z", event, slug: "g", lang: "ko", hash, packHash: "a".repeat(64), asOf: "2026-12-30", by: "a1", ...(event === "approved" ? { expires: "2027-06-30" } : {}), ...o });
  const req = (hash: string) => ev("requested", hash, { packHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
  const T = "2026-12-31";

  test("requested then approved is approved", () => {
    expect(approvalState([req("0000000000000000000000000000000000000000000000000000000000000000"), ev("approved", "0000000000000000000000000000000000000000000000000000000000000000")], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(true);
  });
  test("approved without requested is not", () => {
    expect(approvalState([ev("approved", "0000000000000000000000000000000000000000000000000000000000000000")], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(false);
    expect(approvalState([ev("requested", "0000000000000000000000000000000000000000000000000000000000000000", { packHash: undefined }), ev("approved", "0000000000000000000000000000000000000000000000000000000000000000")], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(false); // no packHash
  });
  test("revoked, rejected, corrections beat approved", () => {
    for (const k of ["revoked", "rejected", "corrections"] as const) {
      expect(approvalState([req("0000000000000000000000000000000000000000000000000000000000000000"), ev("approved", "0000000000000000000000000000000000000000000000000000000000000000"), ev(k, "0000000000000000000000000000000000000000000000000000000000000000")], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(false);
    }
  });
  test("a revert cannot revive revoked text", () => {
    const evs = [req("1111111111111111111111111111111111111111111111111111111111111111"), ev("approved", "1111111111111111111111111111111111111111111111111111111111111111"), ev("revoked", "1111111111111111111111111111111111111111111111111111111111111111"), req("2222222222222222222222222222222222222222222222222222222222222222"), ev("approved", "2222222222222222222222222222222222222222222222222222222222222222")];
    expect(approvalState(evs, "1111111111111111111111111111111111111111111111111111111111111111", T).approved).toBe(false);
    expect(approvalState(evs, "2222222222222222222222222222222222222222222222222222222222222222", T).approved).toBe(true);
    expect(approvalState([req("1111111111111111111111111111111111111111111111111111111111111111"), ev("approved", "1111111111111111111111111111111111111111111111111111111111111111")], "3333333333333333333333333333333333333333333333333333333333333333", T).approved).toBe(false);
    expect(approvalState([req("1111111111111111111111111111111111111111111111111111111111111111"), ev("approved", "1111111111111111111111111111111111111111111111111111111111111111"), req("2222222222222222222222222222222222222222222222222222222222222222"), ev("approved", "2222222222222222222222222222222222222222222222222222222222222222")], "1111111111111111111111111111111111111111111111111111111111111111", T).approved).toBe(false); // Wave C1: a newer approval of text 2 supersedes text 1
  });
  test("re-approval after revoked, rejected or corrections needs a new request", () => {
    const H = "0".repeat(64);
    expect(approvalState([req(H), ev("approved", H, { packHash: "a".repeat(64) }), ev("revoked", H), ev("approved", H, { packHash: "a".repeat(64) })], H, T).approved).toBe(false);
    for (const k of ["revoked", "rejected", "corrections"] as const) {
      expect(approvalState([req(H), ev(k, H), ev("approved", H, { packHash: "a".repeat(64) })], H, T).approved).toBe(false);
    }
    expect(approvalState([req(H), ev("approved", H, { packHash: "a".repeat(64) }), ev("revoked", H), req(H), ev("approved", H, { packHash: "a".repeat(64) })], H, T).approved).toBe(true);
  });
  test("approved must carry the request's packHash", () => {
    const H = "0".repeat(64);
    expect(approvalState([ev("requested", H, { packHash: "a".repeat(64) }), ev("approved", H, { packHash: "b".repeat(64) })], H, T).approved).toBe(false);
    expect(approvalState([ev("requested", H), ev("approved", H, { packHash: undefined })], H, T).approved).toBe(false);
    expect(approvalState([ev("requested", H, { packHash: "a".repeat(64) }), ev("approved", H, { packHash: "a".repeat(64) })], H, T).approved).toBe(true);
  });
  test("approved is checked against the latest request only", () => {
    const H = "0".repeat(64), A = "a".repeat(64), B = "b".repeat(64);
    const rq = (p: string) => ev("requested", H, { packHash: p });
    const ap = (p: string) => ev("approved", H, { packHash: p });
    expect(approvalState([rq(A), rq(B), ap(A)], H, T).approved).toBe(false);
    expect(approvalState([rq(A), rq(B), ap(B)], H, T).approved).toBe(true);
    expect(approvalState([rq(A), ap(A)], H, T).approved).toBe(true);
  });
  test("fromHash is hashed", () => {
    const t = (m: string) => ({ from: "ko", fromHash: m, checks: { backTranslation: true, glossary: true, numbers: true, crossModel: true } });
    expect(h(mk({ translation: t("abcdef1234") }))).not.toBe(h(mk({ translation: t("abcdef9999") })));
  });
  test("an approved event without expires is not approved", () => {
    const H = "0".repeat(64);
    const s = approvalState([req(H), ev("approved", H, { expires: undefined })], H, T);
    expect(s).toEqual({ approved: false, reason: "approval has no expiry" });
  });
  test("an approved event counts only when by is the reviewer", () => {
    const H = "0".repeat(64);
    expect(approvalState([req(H), ev("approved", H, { by: "claude-ai" })], H, T, [], "featured2"))
      .toEqual({ approved: false, reason: "approval by claude-ai is not the reviewing attorney featured2" });
    expect(approvalState([req(H), ev("approved", H, { by: "featured2" })], H, T, [], "featured2").approved).toBe(true);
  });
  test("ledger accepts a BOM and rejects non-sha256 hashes", () => {
    const H = "0".repeat(64);
    expect(parseLedger("\uFEFF" + JSON.stringify(req(H)) + "\n").errors).toEqual([]);
    expect(parseLedger(JSON.stringify(req("short-hash-1")) + "\n").errors.length).toBe(1);
    expect(parseLedger(JSON.stringify(req("A".repeat(64))) + "\n").errors.length).toBe(1);
  });
  test("expired approval is false, same-day is true", () => {
    expect(approvalState([req("0000000000000000000000000000000000000000000000000000000000000000"), ev("approved", "0000000000000000000000000000000000000000000000000000000000000000", { expires: "2026-12-30" })], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(false);
    expect(approvalState([req("0000000000000000000000000000000000000000000000000000000000000000"), ev("approved", "0000000000000000000000000000000000000000000000000000000000000000", { expires: T })], "0000000000000000000000000000000000000000000000000000000000000000", T).approved).toBe(true);
  });
  test("a garbage line makes the file untrusted", () => {
    const text = [JSON.stringify(req("0000000000000000000000000000000000000000000000000000000000000000")), "not json", JSON.stringify(ev("approved", "0000000000000000000000000000000000000000000000000000000000000000"))].join("\n") + "\n";
    const r = parseLedger(text);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toContain("line 2");
    expect(r.events.length).toBe(2);
    const s = approvalState(r.events, "0000000000000000000000000000000000000000000000000000000000000000", T, r.errors);
    expect(s.approved).toBe(false);
    expect(s.reason).toContain("untrusted ledger");
  });
  test("parseLedger rejects an event that fails the schema", () => {
    const r = parseLedger(JSON.stringify({ ...req("0000000000000000000000000000000000000000000000000000000000000000"), asOf: "2026-13-01" }) + "\n");
    expect(r.errors.length).toBe(1);
  });
  test("appendEvent appends one validated line", () => {
    const root = mkdtempSync(path.join(tmpdir(), "ledger-"));
    try {
      appendEvent(root, req("0000000000000000000000000000000000000000000000000000000000000000"));
      appendEvent(root, ev("approved", "0000000000000000000000000000000000000000000000000000000000000000"));
      const f = path.join(root, "reviews", "g.jsonl");
      const text = readFileSync(f, "utf8");
      expect(text.endsWith("\n")).toBe(true);
      expect(text.split("\n").filter(Boolean).length).toBe(2);
      const r = parseLedger(text);
      expect(r.errors).toEqual([]);
      expect(() => appendEvent(root, { ...req("0000000000000000000000000000000000000000000000000000000000000000"), asOf: "nope" })).toThrow();
      expect(() => appendEvent(root, { ...req("0000000000000000000000000000000000000000000000000000000000000000"), extra: 1 } as LedgerEvent)).toThrow();
      expect(readFileSync(f, "utf8")).toBe(text);
      expect(existsSync(path.join(root, "reviews", "x.jsonl"))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

// The one gate. Every scenario asserts the state and the exact blocker strings. Mutations run on
// temp copies of the fixture folder; CONTENT_DIR / CONTENT_HOLD are restored after each test.
test.describe("gate", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const NO_APPROVAL = "not approved: no ledger event for this text";
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = { CONTENT_DIR: process.env.CONTENT_DIR, CONTENT_HOLD: process.env.CONTENT_HOLD };
    process.env.CONTENT_DIR = FIX;
    delete process.env.CONTENT_HOLD;
  });
  test.afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const copy = () => {
    const d = mkdtempSync(path.join(tmpdir(), "gate-"));
    dirs.push(d);
    cpSync(FIX, d, { recursive: true });
    process.env.CONTENT_DIR = d;
    return d;
  };
  const file = (root: string, lang: string) => path.join(root, "guides", "sample-fixture", `${lang}.md`);
  const edit = (p: string, f: (s: string) => string) => {
    const before = readFileSync(p, "utf8");
    const after = f(before);
    expect(after, `edit of ${p} changed nothing`).not.toBe(before);
    writeFileSync(p, after);
  };
  const hashOf = (lang: string) => {
    const e = loadGuides().entries.find((x) => x.slug === "sample-fixture" && x.lang === lang)!;
    return contentHash(e, loadGlossary().digest);
  };
  // What the attorney's approval writes, for the file's CURRENT hash (requested + approved).
  // Wave B8: every fixture file (translations too) is reviewed by the master's reviewer, featured2.
  const approve = (root: string, lang: "ko" | "en" | "ja" | "zh", by = "featured2") => {
    const hash = hashOf(lang);
    const packHash = "c".repeat(64);
    const base = { slug: "sample-fixture", lang, hash, packHash, asOf: T, by } as const;
    appendEvent(root, { ...base, at: "2026-12-31T01:00:00.000Z", event: "requested" });
    appendEvent(root, { ...base, at: "2026-12-31T02:00:00.000Z", event: "approved", expires: "2027-06-30" });
  };
  const gate = async (today = T) => {
    const g = await import("../lib/content/gate.ts");
    const r = g.evaluateAll(today);
    return (lang: string) => {
      const x = r.results.find((y) => y.entry.slug === "sample-fixture" && y.entry.lang === lang);
      if (!x) throw new Error(`no ${lang} entry`);
      return x.result;
    };
  };

  test("publishes the ko and en fixtures; ja is stale, zh is a draft", async () => {
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "published", blockers: [] });
    expect(r("en")).toMatchObject({ state: "published", blockers: [] });
    expect(r("ko").hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r("ko").waivers).toEqual([]);
    expect(r("ja").state).toBe("withdrawn");
    expect(r("ja").blockers.some((b) => b.startsWith("stale: translation.fromHash"))).toBe(true);
    expect(r("zh").state).toBe("draft");
    expect(r("zh").blockers).toContain('status is "draft"');
    const { publishedGuides, publishedLangs, manifest, getPublishedGuide } = await import("../lib/content/gate.ts");
    expect(publishedGuides(undefined, T).map((g) => g.lang).sort()).toEqual(["en", "ko"]);
    expect(publishedGuides().map((g) => g.lang).sort()).toEqual(["en", "ko"]); // real KST today
    expect(publishedLangs("sample-fixture")).toEqual(["ko", "en"]);
    expect(getPublishedGuide("sample-fixture", "ja")).toBeUndefined();
    expect([...manifest()].sort((x, y) => x.lang.localeCompare(y.lang))).toEqual([
      { slug: "sample-fixture", lang: "en", dateModified: "2026-12-15" },
      { slug: "sample-fixture", lang: "ko", dateModified: "2026-12-15" },
    ]);
  });

  const hashedEdits: [string, (s: string) => string][] = [
    ["title", (s) => s.replace("title: 테스트 가이드 연차등록료 시험용 문서", "title: 테스트 가이드 연차등록료 시험용 문서 개정판")],
    ["description", (s) => s.replace("실제 법률 정보가 아닙니다.", "실제 법률 정보가 아닙니다. 개정판입니다.")],
    ["fact claim", (s) => s.replace("단위로 가능하다", "단위로 가능하다고 한다")],
    ["source", (s) => s.replace("url: https://example.com/source", "url: https://example.com/source-2")],
    ["reviewer", (s) => s.replace("reviewedBy: featured2", "reviewedBy: featured3")],
  ];
  for (const [name, change] of hashedEdits) {
    test(`changing the ${name} withdraws the page until it is approved again`, async () => {
      const root = copy();
      edit(file(root, "ko"), change);
      const r = await gate();
      expect(r("ko")).toMatchObject({ state: "in_review", blockers: [NO_APPROVAL] });
      // the translation was made from the old master: stale, and its master is not publishable
      // (Wave B8: a new master reviewer also differs from the translation's own reviewedBy; Wave B9: a
      // changed master source URL leaves the translation citing a URL the master no longer has: withdrawn)
      expect(r("en").state).toBe(name === "reviewer" || name === "source" ? "withdrawn" : "stale");
      if (name === "reviewer") expect(r("en").blockers.some((b) => b.startsWith("translation reviewedBy must equal the Korean master's"))).toBe(true);
      if (name === "source") expect(r("en").blockers).toContain("source not in the Korean master's sources: https://example.com/source");
      expect(r("en").blockers.some((b) => b.startsWith("stale: translation.fromHash"))).toBe(true);
      expect(r("en").blockers).toContain("the Korean master is not publishable (in_review)");
    });
  }

  test("revoked withdraws", async () => {
    const root = copy();
    const hash = hashOf("ko");
    appendEvent(root, { at: "2026-12-31T03:00:00.000Z", event: "revoked", slug: "sample-fixture", lang: "ko", hash, asOf: T, by: "featured2" });
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "in_review", blockers: ['not approved: latest event is "revoked"'] });
    expect(r("en").blockers).toEqual(["the Korean master is not publishable (in_review)"]);
  });

  test("a missing ledger withdraws every language", async () => {
    const root = copy();
    rmSync(path.join(root, "reviews"), { recursive: true });
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "in_review", blockers: [NO_APPROVAL] });
    expect(r("en").blockers).toEqual(["the Korean master is not publishable (in_review)", NO_APPROVAL]);
  });

  test("a garbage ledger line makes the ledger untrusted", async () => {
    const root = copy();
    writeFileSync(path.join(root, "reviews", "sample-fixture.jsonl"), readFileSync(path.join(root, "reviews", "sample-fixture.jsonl"), "utf8") + "not json\n");
    const r = await gate();
    expect(r("ko").state).toBe("withdrawn");
    expect(r("ko").blockers).toEqual([expect.stringMatching(/^not approved: untrusted ledger: line \d+: not valid JSON$/)]);
  });

  test("CONTENT_HOLD=1 publishes nothing", async () => {
    process.env.CONTENT_HOLD = "1";
    const { publishedGuides, manifest } = await import("../lib/content/gate.ts");
    expect(publishedGuides()).toEqual([]);
    expect(manifest()).toEqual([]);
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "withdrawn", blockers: ["site is on hold"] });
    expect(r("en")).toMatchObject({ state: "withdrawn", blockers: ["site is on hold"] });
  });

  test("a HOLD file publishes nothing", async () => {
    const root = copy();
    writeFileSync(path.join(root, "HOLD"), "");
    const { publishedGuides } = await import("../lib/content/gate.ts");
    expect(publishedGuides()).toEqual([]);
    expect((await gate())("ko").blockers).toEqual(["site is on hold"]);
  });

  test("a reviewDue in the past withdraws", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("reviewDue: 2027-06-30", "reviewDue: 2026-12-30"));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "due", blockers: ["review due 2026-12-30 has passed (today 2026-12-31)"] });
  });

  test("no reviewDue withdraws", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("reviewDue: 2027-06-30\n", ""));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "withdrawn", blockers: ["no reviewDue"] });
  });

  test("a fact whose effectiveUntil was yesterday withdraws", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("    effectiveFrom: 2026-01-01\n", "    effectiveFrom: 2026-01-01\n    effectiveUntil: 2026-12-30\n"));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "stale", blockers: ["fact f1 expired on 2026-12-30 (today 2026-12-31)"] });
  });

  test("a fact that takes effect tomorrow withdraws", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("    effectiveFrom: 2026-01-01\n", "    effectiveFrom: 2027-01-01\n"));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "stale", blockers: ["fact f1 is not in effect until 2027-01-01 (today 2026-12-31)"] });
  });

  test("a reviewer key with no attorney behind it withdraws", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("reviewedBy: featured2", "reviewedBy: featured99"));
    approve(root, "ko", "featured99");
    expect((await gate())("ko")).toMatchObject({ state: "withdrawn", blockers: ['reviewer "featured99" is not a known attorney'] });
  });

  test("a translation with a stale fromHash withdraws", async () => {
    const root = copy();
    edit(file(root, "en"), (s) => s.replace(/fromHash: "?[0-9a-f]+"?/, `fromHash: "${"0".repeat(64)}"`));
    approve(root, "en");
    const r = await gate();
    expect(r("ko").state).toBe("published");
    expect(r("en").state).toBe("stale");
    expect(r("en").blockers).toEqual([`stale: translation.fromHash 00000000 is not the Korean master's current hash ${r("ko").hash.slice(0, 8)}`]);
  });

  test("an unreviewed glossary withdraws translations only (the glossary digest is in translation hashes only)", async () => {
    const root = copy();
    edit(path.join(root, "glossary.json"), (s) => s.replace('"reviewed": true', '"reviewed": false'));
    let r = await gate();
    expect(r("ko")).toMatchObject({ state: "published", blockers: [] });
    // en's own hash changed (Wave C I5): it needs a new approval, and is still blocked by the unreviewed glossary
    expect(r("en").blockers).toEqual(["glossary not reviewed (glossary.json: reviewed is false)", NO_APPROVAL]);
    approve(root, "en");
    r = await gate();
    expect(r("en")).toMatchObject({ state: "withdrawn", blockers: ["glossary not reviewed (glossary.json: reviewed is false)"] });
  });

  test("a body quantity no fact backs withdraws the master", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. 심사는 7개월 걸립니다."));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "withdrawn", blockers: ['quantities not backed by any fact: 7 month ("7개월")'] });
  });

  test("the title gets the quantity and advertising checks", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("title: 테스트 가이드 연차등록료 시험용 문서", "title: 국내 최고 사무소의 연차등록료 9개월 안내"));
    approve(root, "ko");
    const b = (await gate())("ko").blockers;
    expect(b).toContain('quantities not backed by any fact: 9 month ("9개월")');
    expect(b.some((x) => x.startsWith("advertising rule AD-SUPERLATIVE:"))).toBe(true);
  });

  test("a source label gets the advertising check, and a waiver is reported", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("label: 시험용 출처", "label: 업계 최저가 안내"));
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. 등록을 보장합니다. <!-- allow-ad: fixture waiver -->"));
    approve(root, "ko");
    const r = (await gate())("ko");
    expect(r.blockers).toEqual([expect.stringMatching(/^advertising rule AD-PRICE: /)]);
    expect(r.waivers.map((w) => w.reason)).toEqual(["fixture waiver"]);
    expect(r.waivers[0].suppressed.map((h) => h.rule)).toContain("AD-GUARANTEE");
  });

  test("a translation title must keep the master's quantities", async () => {
    const root = copy();
    edit(file(root, "en"), (s) => s.replace("title: Test guide on annuity fees, test document", "title: Test guide on annuity fees, 5 months"));
    approve(root, "en");
    const r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toEqual([expect.stringMatching(/^title\/description numbers differ from the Korean master: /)]);
  });

  test("a translation body number change withdraws", async () => {
    const root = copy();
    edit(file(root, "en"), (s) => s.replaceAll("4 months", "5 months"));
    approve(root, "en");
    const r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers.length).toBeGreaterThan(0);
    expect(r.blockers.every((b) => b.startsWith("numbers differ from the Korean master: "))).toBe(true);
  });

  // ---- review fixes ------------------------------------------------------------------------------
  test("a body waiver does not reach into the description", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("description: 콘텐츠 시스템 시험에만 쓰는 문서입니다. 실제 법률 정보가 아닙니다.", "description: 업계 최고 수준의 특허 사무소가 쓴 시험용 문서입니다."));
    edit(file(root, "ko"), (s) => s.replace("---\n## 시험용", "---\n<!-- allow-ad: 면책 문구를 인용한 문장 -->\n## 시험용")); // Wave A: reasons need 8+ characters
    approve(root, "ko");
    const r = (await gate())("ko");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toEqual([expect.stringMatching(/^advertising rule AD-SUPERLATIVE: .*업계 최고/)]);
  });

  test("a body waiver still waives its own sentence", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. 등록을 보장합니다. <!-- allow-ad: 법령 문구를 그대로 인용 -->")); // Wave A: 8+ characters
    approve(root, "ko");
    const r = (await gate())("ko");
    expect(r).toMatchObject({ state: "published", blockers: [] });
    expect(r.waivers).toEqual([expect.objectContaining({ reason: "법령 문구를 그대로 인용", suppressed: [expect.objectContaining({ rule: "AD-GUARANTEE" })] })]);
  });

  test("a waiver comment outside the body is itself a blocker", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("label: 시험용 출처", 'label: "시험용 출처 <!-- allow-ad: x -->"'));
    approve(root, "ko");
    expect((await gate())("ko").blockers).toEqual(["waiver comments are only allowed in the body (source label)"]);
  });

  test("a Korean master with no facts is withdrawn, and so is its translation", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace(/facts:\n[\s\S]*effectiveFrom: 2026-01-01\n/, ""));
    approve(root, "ko");
    const r = await gate();
    expect(r("ko").state).toBe("withdrawn");
    expect(r("ko").blockers).toContain("no facts: a guide needs at least one sourced fact");
    expect(r("en").state).not.toBe("published");
    expect(r("en").blockers).toContain("the Korean master is not publishable (withdrawn)");
  });

  for (const v of ["1", "true", "TRUE", "yes"]) {
    test(`CONTENT_HOLD=${v} holds`, async () => {
      process.env.CONTENT_HOLD = v;
      const { publishedGuides } = await import("../lib/content/gate.ts");
      expect(publishedGuides()).toEqual([]);
    });
  }
  for (const v of ["0", "false", "False", ""]) {
    test(`CONTENT_HOLD="${v}" does not hold`, async () => {
      process.env.CONTENT_HOLD = v;
      const { publishedGuides } = await import("../lib/content/gate.ts");
      expect(publishedGuides().length).toBe(2);
    });
  }
  test("a lowercase hold file holds", async () => {
    const root = copy();
    writeFileSync(path.join(root, "hold"), "");
    const { publishedGuides } = await import("../lib/content/gate.ts");
    expect(publishedGuides()).toEqual([]);
  });

  test("an approval written by someone other than the reviewer does not count", async () => {
    const root = copy();
    rmSync(path.join(root, "reviews"), { recursive: true });
    const hash = hashOf("ko");
    const base = { slug: "sample-fixture", lang: "ko", hash, packHash: "c".repeat(64), asOf: T } as const;
    appendEvent(root, { ...base, at: "2026-12-31T01:00:00.000Z", event: "requested", by: "system" });
    appendEvent(root, { ...base, at: "2026-12-31T02:00:00.000Z", event: "approved", by: "claude-ai", expires: "2027-06-30" });
    expect((await gate())("ko")).toMatchObject({ state: "in_review", blockers: ["not approved: approval by claude-ai is not the reviewing attorney featured2"] });
  });

  test("an approval without an expiry does not count", async () => {
    const root = copy();
    rmSync(path.join(root, "reviews"), { recursive: true });
    const hash = hashOf("ko");
    const base = { slug: "sample-fixture", lang: "ko", hash, packHash: "c".repeat(64), asOf: T, by: "featured2" } as const;
    appendEvent(root, { ...base, at: "2026-12-31T01:00:00.000Z", event: "requested" });
    appendEvent(root, { ...base, at: "2026-12-31T02:00:00.000Z", event: "approved" });
    expect((await gate())("ko")).toMatchObject({ state: "in_review", blockers: ["not approved: approval has no expiry"] });
  });

  for (const [name, text] of [
    ["terms is not an array", '{ "version": 1, "reviewed": true, "terms": "nope" }'],
    ["broken JSON", '{ "version": 1, "reviewed": true, "terms": [ '],
  ] as const) {
    test(`a malformed glossary (${name}) withdraws translations only and is reported`, async () => {
      const root = copy();
      writeFileSync(path.join(root, "glossary.json"), text);
      const g = await import("../lib/content/gate.ts");
      const all = g.evaluateAll(T);
      expect(all.loadErrors.map((e) => e.file)).toContain("glossary.json");
      const r = await gate();
      // the Korean master does not depend on the glossary; translations are withdrawn (and the build
      // fails anyway: content:check reports glossary.json as MALFORMED)
      expect(r("ko")).toMatchObject({ state: "published", blockers: [] });
      expect(r("en").state).toBe("withdrawn");
      expect(r("en").blockers).toContain("glossary not reviewed (glossary.json: reviewed is false)");
      expect(r("en").blockers.some((b) => b.startsWith("glossary.json is malformed: "))).toBe(true);
      expect(g.publishedGuides().map((x) => x.lang)).toEqual(["ko"]);
    });
  }

  test("a directory where the ledger file should be untrusts that guide and does not throw", async () => {
    const root = copy();
    rmSync(path.join(root, "reviews", "sample-fixture.jsonl"));
    mkdirSync(path.join(root, "reviews", "sample-fixture.jsonl"));
    const g = await import("../lib/content/gate.ts");
    const all = g.evaluateAll(T);
    expect(all.ledgerErrors.map((l) => l.slug)).toEqual(["sample-fixture"]);
    expect((await gate())("ko").blockers).toEqual([expect.stringMatching(/^not approved: untrusted ledger: cannot read: /)]);
    expect(g.publishedGuides()).toEqual([]);
  });

  test("an unreadable messages/ko.json gives no attorneys and an error, never a throw", async () => {
    const { loadAttorneys } = await import("../lib/content/load.ts");
    const dir = mkdtempSync(path.join(tmpdir(), "msg-"));
    dirs.push(dir);
    const r = loadAttorneys(dir); // a directory: EISDIR
    expect(r.keys.size).toBe(0);
    expect(r.error).toBeTruthy();
    writeFileSync(path.join(dir, "ko.json"), "{ not json");
    expect(loadAttorneys(path.join(dir, "ko.json")).error).toBeTruthy();
    expect(loadAttorneys(null).error).toBe("messages/ko.json not found");
  });

  test("a bad guide folder name or an unreadable guide file is a load error", async () => {
    const root = copy();
    cpSync(path.join(root, "guides", "sample-fixture"), path.join(root, "guides", "Bad_Name"), { recursive: true });
    mkdirSync(path.join(root, "guides", "other-guide", "ko.md"), { recursive: true });
    const { evaluateAll } = await import("../lib/content/gate.ts");
    const errs = evaluateAll(T).loadErrors;
    expect(errs.map((e) => e.file)).toEqual(expect.arrayContaining(["Bad_Name", "other-guide/ko.md"]));
  });

  test("changing only lastVerified withdraws until approved again", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("lastVerified: 2026-12-10", "lastVerified: 2026-12-20"));
    expect((await gate())("ko")).toMatchObject({ state: "in_review", blockers: [NO_APPROVAL] });
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "published", blockers: [] });
  });

  test("the evaluation is memoised until a file changes", async () => {
    const root = copy();
    const g = await import("../lib/content/gate.ts");
    const a = g.evaluateAll(T);
    const loads = g.loadCount();
    const b = g.evaluateAll(T);
    expect(b).toBe(a);
    expect(g.publishedGuides(undefined, T).length).toBe(2);
    expect(g.loadCount()).toBe(loads);
    edit(file(root, "ko"), (s) => s.replace("lastVerified: 2026-12-10", "lastVerified: 2026-12-20"));
    const c = g.evaluateAll(T);
    expect(c).not.toBe(a);
    expect(g.loadCount()).toBe(loads + 1);
    expect(c.results.find((x) => x.entry.lang === "ko")!.result.state).toBe("in_review");
  });
});

// The real TTY path of `approve` (prompts, `yes`) is verified by hand in Task 10: Playwright cannot allocate a TTY.
test.describe("cli", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = { CONTENT_DIR: process.env.CONTENT_DIR, CONTENT_HOLD: process.env.CONTENT_HOLD };
    delete process.env.CONTENT_HOLD;
  });
  test.afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const copy = () => {
    const d = mkdtempSync(path.join(tmpdir(), "cli-"));
    dirs.push(d);
    cpSync(FIX, d, { recursive: true });
    rmSync(path.join(d, "reviews"), { recursive: true, force: true });
    process.env.CONTENT_DIR = d;
    return d;
  };
  const run = (root: string, ...args: string[]) => {
    const env: Record<string, string | undefined> = { ...process.env, CONTENT_DIR: root, PACK_DIR: path.join(root, "packs") };
    delete env.NODE_ENV;
    delete env.VERCEL;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/cli.ts", ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
  };
  const ledger = (root: string) =>
    readFileSync(path.join(root, "reviews", "sample-fixture.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as LedgerEvent);
  const koEntry = () => loadGuides().entries.find((e) => e.slug === "sample-fixture" && e.lang === "ko")!;
  const koHash = () => contentHash(koEntry(), loadGlossary().digest);

  test("approve without a terminal exits non-zero and says so", () => {
    const root = copy();
    const r = run(root, "approve", "sample-fixture", "--lang", "ko", "abcdef123456");
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toContain("terminal");
  });

  test("requireTerminal needs both streams to be a TTY", async () => {
    const { requireTerminal } = await import("../scripts/content/cli-lib.ts");
    expect(() => requireTerminal({ isTTY: true }, { isTTY: true })).not.toThrow();
    expect(() => requireTerminal({ isTTY: false }, { isTTY: true })).toThrow(/terminal/);
    expect(() => requireTerminal({ isTTY: true }, {})).toThrow(/terminal/);
    expect(() => requireTerminal({}, {})).toThrow(/terminal/);
  });

  test("request --no-pdf records a requested event for the current hash", () => {
    const root = copy();
    const r = run(root, "request", "sample-fixture", "--lang", "ko", "--no-pdf");
    expect(r.status, r.stderr).toBe(0);
    const ev = ledger(root);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ event: "requested", by: "system", slug: "sample-fixture", lang: "ko", hash: koHash() });
    expect(ev[0].packHash).toMatch(/^[0-9a-f]{64}$/);
    // Wave B11: the confirmation code is 12 characters
    expect(r.stdout).toContain(approvalCode(koHash()));
    expect(r.stdout).toContain(`pnpm content approve sample-fixture --lang ko ${approvalCode(koHash())}`); // Wave C M6
  });

  test("request refuses an unknown slug or language", () => {
    const root = copy();
    expect(run(root, "request", "nope", "--lang", "ko", "--no-pdf").status).toBe(2);
    expect(run(root, "request", "sample-fixture", "--lang", "fr", "--no-pdf").status).toBe(2);
  });

  test("the pack shows every hashed field and the full hash", async () => {
    copy();
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const p = buildPack("sample-fixture", "ko", T);
    const f = p.entry.frontmatter;
    expect(p.hash).toBe(koHash());
    expect(p.packHash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.html).toContain(p.hash);
    expect(p.html).toContain(shortHash(p.hash));
    for (const s of f.sources) { expect(p.html).toContain(s.label); expect(p.html).toContain(s.url); }
    for (const x of f.facts) { expect(p.html).toContain(x.claim); expect(p.html).toContain(x.source); }
    expect(p.html).toContain(f.title);
    expect(p.html).toContain(f.description);
    expect(p.html).toContain(f.reviewDue!);
    expect(p.html).toContain(f.lastVerified!);
    for (const k of [f.author!, f.reviewedBy!]) expect(p.html).toContain(`[${k}]`);
    expect(p.html).toContain("2026-01-01");
    // deterministic for unchanged input
    expect(buildPack("sample-fixture", "ko", T).packHash).toBe(p.packHash);
  });

  test("a translation's pack shows translation.fromHash", async () => {
    copy();
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const p = buildPack("sample-fixture", "en", T);
    expect(p.entry.frontmatter.translation?.fromHash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.html).toContain(p.entry.frontmatter.translation!.fromHash!);
  });

  test("the pack differs when a fact's effectiveFrom changes", async () => {
    const root = copy();
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const a = buildPack("sample-fixture", "ko", T);
    const p = path.join(root, "guides", "sample-fixture", "ko.md");
    writeFileSync(p, readFileSync(p, "utf8").replace("effectiveFrom: 2026-01-01", "effectiveFrom: 2026-02-02"));
    const b = buildPack("sample-fixture", "ko", T);
    expect(b.html).not.toBe(a.html);
    expect(b.packHash).not.toBe(a.packHash);
    expect(b.html).toContain("2026-02-02");
  });

  test("revoke appends revoked for the current hash and the gate withdraws the file", async () => {
    const root = copy();
    const g = await import("../lib/content/gate.ts");
    expect(g.evaluateAll(T).results.find((x) => x.entry.lang === "ko")!.result.state).toBe("in_review");
    // give it a valid approval first, so revoke has something to withdraw
    const hash = koHash();
    const b = { slug: "sample-fixture", lang: "ko", hash, packHash: "c".repeat(64), asOf: T } as const;
    appendEvent(root, { ...b, at: "2026-12-31T01:00:00.000Z", event: "requested", by: "system" });
    appendEvent(root, { ...b, at: "2026-12-31T02:00:00.000Z", event: "approved", by: "featured2", expires: "2027-06-30" });
    expect(g.evaluateAll(T).results.find((x) => x.entry.lang === "ko")!.result.state).toBe("published");
    expect(run(root, "revoke", "sample-fixture", "--lang", "ko", "bad").status).toBe(2); // reason too short
    const r = run(root, "revoke", "sample-fixture", "--lang", "ko", "wrong", "fee", "amount");
    expect(r.status, r.stderr).toBe(0);
    const last = ledger(root).pop()!;
    expect(last).toMatchObject({ event: "revoked", by: "system", hash, note: "wrong fee amount" });
    const res = g.evaluateAll(T).results.find((x) => x.entry.lang === "ko")!.result;
    expect(res.state).not.toBe("published");
    expect(res.blockers.join("|")).toContain('latest event is "revoked"');
  });

  test("an edit after request makes the old hash prefix fail (checkApproveInputs)", async () => {
    const root = copy();
    const { checkApproveInputs } = await import("../scripts/content/cli-lib.ts");
    expect(run(root, "request", "sample-fixture", "--lang", "ko", "--no-pdf").status).toBe(0);
    const old8 = approvalCode(koHash()); // Wave B11: 12 characters
    const ev = () => ledger(root);
    const T = todayKST(new Date()); // Wave C: the CLI wrote the request with the real KST date
    let r = checkApproveInputs(koEntry(), ev(), old8, loadGlossary().digest, T);
    expect(r).toMatchObject({ ok: true, hash: koHash(), packHash: ev()[0].packHash });
    expect(checkApproveInputs(koEntry(), ev(), old8.toUpperCase(), loadGlossary().digest, T).ok).toBe(true);
    const p = path.join(root, "guides", "sample-fixture", "ko.md");
    writeFileSync(p, readFileSync(p, "utf8").replace("시험용 출처", "시험용 출처 둘"));
    r = checkApproveInputs(koEntry(), ev(), old8, loadGlossary().digest, T);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("원고가 바뀌었습니다");
    // the same prefix against the unchanged text but without a request for the new text
    const fresh = approvalCode(koHash());
    r = checkApproveInputs(koEntry(), ev(), fresh, loadGlossary().digest, T);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("검수 요청");
  });

  test("checkApproveInputs refuses no request, a revoked request, and bad prefixes", () => {
    copy();
    return import("../scripts/content/cli-lib.ts").then(({ checkApproveInputs }) => {
      const e = koEntry();
      const v = loadGlossary().digest;
      const hash = contentHash(e, v);
      const h8 = approvalCode(hash); // Wave B11: 12 characters
      const ev = (event: LedgerEvent["event"], n: number): LedgerEvent => ({
        at: `2026-12-31T0${n}:00:00.000Z`, event, slug: "sample-fixture", lang: "ko", hash, packHash: "d".repeat(64), asOf: T, by: "system",
      });
      expect(checkApproveInputs(e, [], h8, v, T).ok).toBe(false);
      expect(checkApproveInputs(e, [ev("requested", 1)], h8, v, T).ok).toBe(true);
      const afterRevoke = checkApproveInputs(e, [ev("requested", 1), ev("revoked", 2)], h8, v, T);
      expect(afterRevoke.ok).toBe(false);
      expect(checkApproveInputs(e, [ev("requested", 1), ev("revoked", 2), ev("requested", 3)], h8, v, T).ok).toBe(true);
      for (const bad of ["", "abc", h8.slice(0, 8), h8.slice(0, 11), h8 + "0", "zzzzzzzzzzzz", ` ${h8}`]) {
        expect(checkApproveInputs(e, [ev("requested", 1)], bad, v, T).ok, `prefix "${bad}"`).toBe(false);
      }
    });
  });

  test("appendEvent starts a new line when the last line has no newline", () => {
    const root = copy();
    const mk = (n: number): LedgerEvent => ({ at: `2026-12-31T0${n}:00:00.000Z`, event: "requested", slug: "nl", lang: "ko", hash: "a".repeat(64), packHash: "b".repeat(64), asOf: T, by: "system" });
    appendEvent(root, mk(1));
    const f = path.join(root, "reviews", "nl.jsonl");
    writeFileSync(f, readFileSync(f, "utf8").trimEnd());
    appendEvent(root, mk(2));
    const r = parseLedger(readFileSync(f, "utf8"));
    expect(r.errors).toEqual([]);
    expect(r.events).toHaveLength(2);
  });

  test("refuseInjectedCode blocks preloads and eval in argv and NODE_OPTIONS", async () => {
    const { refuseInjectedCode } = await import("../scripts/content/cli-lib.ts");
    expect(() => refuseInjectedCode(["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"], {})).not.toThrow();
    // Wave D I3: ANY non-empty NODE_OPTIONS is refused now (quoted flags defeated a list)
    expect(() => refuseInjectedCode([], { NODE_OPTIONS: "--max-old-space-size=512" })).toThrow(/NODE_OPTIONS/);
    for (const bad of ["--import", "--import=x.mjs", "--require", "-r", "-r=x", "--loader=x", "--experimental-loader", "--eval", "-e", "--print", "-p", "--input-type=module"]) {
      expect(() => refuseInjectedCode([bad], {}), bad).toThrow();
      expect(() => refuseInjectedCode([], { NODE_OPTIONS: `--no-warnings ${bad}` }), bad).toThrow();
    }
  });

  test("a preload that fakes the TTY flags, with piped answers, cannot approve", () => {
    const root = copy();
    expect(run(root, "request", "sample-fixture", "--lang", "ko", "--no-pdf").status).toBe(0);
    const patch = path.join(root, "patch.mjs");
    writeFileSync(patch, "process.stdin.isTTY = true; process.stdout.isTTY = true;\n");
    const h8 = approvalCode(koHash());
    const env = { ...process.env, CONTENT_DIR: root, PACK_DIR: path.join(root, "packs"), NODE_OPTIONS: `--import=${pathToFileURL(patch).href}` } as Record<string, string | undefined>;
    delete env.NODE_ENV;
    const r = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/cli.ts", "approve", "sample-fixture", "--lang", "ko", h8], { encoding: "utf8", env: env as NodeJS.ProcessEnv, input: "featured2\n\nyes\n", cwd: path.resolve(".") });
    expect(r.status).not.toBe(0);
    expect(ledger(root).some((e) => e.event === "approved")).toBe(false);
  });

  test("the pack file hashes to the packHash the request recorded", () => {
    const root = copy();
    expect(run(root, "request", "sample-fixture", "--lang", "ko", "--no-pdf").status).toBe(0);
    const ev = ledger(root)[0];
    // ref is always review-packs/<file> (the approver bot accepts nothing else); PACK_DIR moved the file
    expect(ev.ref).toMatch(/^review-packs\/sample-fixture-ko-\d{4}-\d{2}-\d{2}\.html$/);
    const file = path.join(root, "packs", path.basename(ev.ref!));
    expect(createHash("sha256").update(readFileSync(file)).digest("hex")).toBe(ev.packHash);
  });

  test("the pack escapes markup in titles and claims", async () => {
    const root = copy();
    const p = path.join(root, "guides", "sample-fixture", "ko.md");
    let t = readFileSync(p, "utf8");
    t = t.replace(/^title: .*$/m, 'title: "제목 <script>alert(1)</script> & 끝"');
    t = t.replace(/^(\s+)claim: 시험용 연차등록료 납부.*$/m, '$1claim: "</td><img onerror=1> & 기한 4개월"');
    writeFileSync(p, t);
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const { html } = buildPack("sample-fixture", "ko", T);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; 끝");
    expect(html).toContain("&lt;/td&gt;&lt;img onerror=1&gt; &amp; 기한 4개월");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img onerror=1>");
    expect(html).not.toContain("</td><img");
  });

  test("a translation pack shows the Korean master and whether fromHash matches", async () => {
    const root = copy();
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const en = buildPack("sample-fixture", "en", T);
    const masterHash = koHash();
    expect(en.html).toContain(masterHash);
    expect(en.html).toContain("YES (같음)");
    expect(en.html).not.toContain("NO (다름");
    expect(en.html).toContain("featured2");
    const p = path.join(root, "guides", "sample-fixture", "en.md");
    writeFileSync(p, readFileSync(p, "utf8").replace(/fromHash: "?[0-9a-f]{64}"?/, `fromHash: "${"0".repeat(64)}"`));
    const stale = buildPack("sample-fixture", "en", T);
    expect(stale.html).toContain("NO (다름");
    expect(stale.html).not.toContain("YES (같음)");
    expect(stale.html).toContain(masterHash);
    expect(stale.html).not.toMatch(/approved|requested|ledger/);
  });

  test("revoke also withdraws an earlier approved text, so a revert does not revive it", async () => {
    const root = copy();
    const g = await import("../lib/content/gate.ts");
    const state = () => g.evaluateAll(T).results.find((x) => x.entry.lang === "ko")!.result.state;
    const p = path.join(root, "guides", "sample-fixture", "ko.md");
    const original = readFileSync(p, "utf8");
    const hash = koHash();
    const b = { slug: "sample-fixture", lang: "ko", hash, packHash: "c".repeat(64), asOf: T } as const;
    appendEvent(root, { ...b, at: "2026-12-31T01:00:00.000Z", event: "requested", by: "system" });
    appendEvent(root, { ...b, at: "2026-12-31T02:00:00.000Z", event: "approved", by: "featured2", expires: "2027-06-30" });
    expect(state()).toBe("published");
    writeFileSync(p, original.replace("시험용 출처", "시험용 출처 둘"));
    const r = run(root, "revoke", "sample-fixture", "--lang", "ko", "pulled", "for", "now");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(shortHash(hash));
    writeFileSync(p, original);
    expect(state()).not.toBe("published");
  });

  test("approve refuses when the ledger has parse errors (checkLedgerTrusted)", async () => {
    const { ledgerUsable } = await import("../scripts/content/cli-lib.ts");
    expect(ledgerUsable([])).toBeNull();
    expect(ledgerUsable(["line 3: not valid JSON"])).toContain("line 3");
  });

  test("extra arguments are refused", () => {
    const root = copy();
    expect(run(root, "request", "sample-fixture", "--lang", "ko", "extra", "--no-pdf").status).toBe(2);
    expect(run(root, "approve", "sample-fixture", "--lang", "ko", "abcdef123456", "extra").status).toBe(2);
  });

  test("runApprovePrompts guards", async () => {
    copy();
    const { runApprovePrompts } = await import("../scripts/content/cli-lib.ts");
    const e = koEntry();
    const chk = { ok: true as const, hash: koHash(), packHash: "e".repeat(64), requestAsOf: "2026-12-30" };
    const answers = (...a: string[]) => { const q = [...a]; return async () => q.shift() ?? ""; };
    const bad = async (a: string[]) => { const r = await runApprovePrompts(answers(...a), e, chk, T); expect(r.ok).toBe(false); return r; };
    await bad(["featured1", "", "yes"]); // wrong alias
    await bad(["featured2", "2027-01-01", "yes"]); // future
    await bad(["featured2", "2026-02-30", "yes"]); // not a date
    await bad(["featured2", "tomorrow", "yes"]);
    await bad(["featured2", "2026-12-29", "yes"]); // before the request
    for (const no of ["", "y", "Yes", "YES", "yes ", " yes", "no", "yes please"]) await bad(["featured2", "", no]);
    const asked: string[] = [];
    const ok = await runApprovePrompts(async (q) => { asked.push(q); return [ "featured2", "2026-12-31", "yes"][asked.length - 1]; }, e, chk, T, "홍길동");
    expect(ok).toEqual({ ok: true, by: "featured2", asOf: T, expires: "2027-03-31" }); // Wave E: 90 days
    expect(asked[2]).toContain("eeeeeeeeeeee");
    expect(asked[2]).toContain("2026-12-30");
    expect(asked[2]).toContain(approvalCode(koHash())); // Wave B11: the 12-character code
    const dflt = await runApprovePrompts(answers("featured2", "", "yes"), e, chk, T);
    expect(dflt).toMatchObject({ ok: true, asOf: T });
  });

  test("addMonths rejects dates that do not exist", async () => {
    const { addMonths } = await import("../scripts/content/cli-lib.ts");
    expect(() => addMonths("2026-02-30", 6)).toThrow();
    expect(() => addMonths("nonsense", 6)).toThrow();
  });

  test("addMonths clamps to the end of a shorter month", async () => {
    const { addMonths } = await import("../scripts/content/cli-lib.ts");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2026-12-31", 6)).toBe("2027-06-30");
    expect(addMonths("2026-01-15", 6)).toBe("2026-07-15");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
  });
});

// ---- Wave B (review and red-team fixes of 2026-12-31) ------------------------------------------
// Temp copies of the fixture folder; CONTENT_DIR / CONTENT_HOLD / VERCEL / NODE_ENV / CONTENT_TODAY
// are restored after each test.
test.describe("wave B", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const SLUG = "sample-fixture";
  const ENV_KEYS = ["CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "CONTENT_TODAY", "NEXT_PUBLIC_SITE_URL"] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.CONTENT_DIR = FIX;
    delete process.env.CONTENT_HOLD;
  });
  test.afterEach(() => {
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const copy = (opts: { ledger?: boolean } = {}) => {
    const d = mkdtempSync(path.join(tmpdir(), "waveb-"));
    dirs.push(d);
    cpSync(FIX, d, { recursive: true });
    if (opts.ledger === false) rmSync(path.join(d, "reviews"), { recursive: true, force: true });
    process.env.CONTENT_DIR = d;
    return d;
  };
  const file = (root: string, lang: string) => path.join(root, "guides", SLUG, `${lang}.md`);
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const edit = (p: string, f: (s: string) => string) => {
    const before = readFileSync(p, "utf8");
    const after = f(before);
    expect(after, `edit of ${p} changed nothing`).not.toBe(before);
    writeFileSync(p, after);
  };
  const entry = (lang: string) => loadGuides().entries.find((x) => x.slug === SLUG && x.lang === lang)!;
  const hashOf = (lang: string) => contentHash(entry(lang), loadGlossary().digest);
  const approve = (root: string, lang: "ko" | "en" | "ja" | "zh", o: { by?: string; asOf?: string; expires?: string } = {}) => {
    const base = { slug: SLUG, lang, hash: hashOf(lang), packHash: "c".repeat(64), asOf: o.asOf ?? T, by: o.by ?? "featured2" } as const;
    appendEvent(root, { ...base, asOf: T, at: "2026-12-31T01:00:00.000Z", event: "requested" });
    appendEvent(root, { ...base, at: "2026-12-31T02:00:00.000Z", event: "approved", expires: o.expires ?? "2027-06-30" });
  };
  const gate = async (today = T) => {
    const g = await import("../lib/content/gate.ts");
    const r = g.evaluateAll(today);
    return (lang: string) => r.results.find((y) => y.entry.slug === SLUG && y.entry.lang === lang)!.result;
  };
  const node = (script: string, root: string, args: string[], extra: Record<string, string> = {}) => {
    const env: Record<string, string | undefined> = { ...process.env, CONTENT_DIR: root, PACK_DIR: path.join(root, "packs"), ...extra };
    delete env.NODE_ENV;
    delete env.VERCEL;
    delete env.CONTENT_HOLD;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
  };
  const check = (root: string, ...args: string[]) => node("scripts/content/check.ts", root, args);
  const cli = (root: string, ...args: string[]) => node("scripts/content/cli.ts", root, args);
  const events = (root: string) => readFileSync(ledgerFile(root), "utf8").trim().split("\n").map((l) => JSON.parse(l) as LedgerEvent);

  // B1
  test("B1: a malformed ledger fails the build, unless HOLD is on (then exit 0 and nothing is published)", () => {
    const root = copy();
    appendFileSync(ledgerFile(root), "not json\n");
    const off = check(root);
    expect(off.status, off.stdout).toBe(1);
    expect(off.stdout.split("\n")[0]).toMatch(/^HOLD: off/);
    writeFileSync(path.join(root, "HOLD"), "hold\n");
    const on = check(root);
    expect(on.status, on.stdout).toBe(0);
    expect(on.stdout.split("\n")[0]).toMatch(/^HOLD: ON/);
    expect(on.stdout).toMatch(/^MALFORMED  reviews\/sample-fixture\.jsonl/m);
    expect(on.stdout).not.toMatch(/^PUBLISHED/m);
    expect(check(root, "--strict").status).toBe(0);
  });

  // B2
  for (const name of ["HOLD.txt", "hold.md", "Hold"]) {
    test(`B2: a file named ${name} in the content root holds`, async () => {
      const root = copy();
      writeFileSync(path.join(root, name), "hold\n");
      const g = await import("../lib/content/gate.ts");
      expect(g.isOnHold(root)).toBe(true);
      expect(g.publishedGuides()).toEqual([]);
    });
  }
  test("B2 (changed in Wave C I6): a folder named hold, a file named holder or HOLD-notes now hold too", async () => {
    const g = await import("../lib/content/gate.ts");
    for (const make of [(r: string) => mkdirSync(path.join(r, "hold")), (r: string) => writeFileSync(path.join(r, "holder"), "x"), (r: string) => writeFileSync(path.join(r, "HOLD-notes"), "x")]) {
      const root = copy();
      make(root);
      expect(g.isOnHold(root)).toBe(true);
    }
  });

  // B3
  test("B3: request refuses while the current text is approved; --again records it and warns", async () => {
    const root = copy({ ledger: false });
    // Wave C: the CLI always uses the real KST date, so this test approves and evaluates on that date
    // (reviewDue moved out of the way so the test does not depend on the calendar)
    const REAL = todayKST(new Date());
    edit(file(root, "ko"), (s) => s.replace("reviewDue: 2027-06-30", "reviewDue: 2099-12-31"));
    approve(root, "ko", { asOf: REAL, expires: addMonths(REAL, 6) });
    expect((await gate(REAL))("ko").state).toBe("published");
    const before = readFileSync(ledgerFile(root), "utf8");
    const r = cli(root, "request", SLUG, "--lang", "ko", "--no-pdf");
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.stderr).toContain("pnpm content:pack");
    expect(readFileSync(ledgerFile(root), "utf8")).toBe(before);
    const again = cli(root, "request", SLUG, "--lang", "ko", "--no-pdf", "--again");
    expect(again.status, again.stderr).toBe(0);
    expect(events(root).pop()).toMatchObject({ event: "requested", hash: hashOf("ko") });
    expect(again.stderr).toMatch(/withdrawn|비공개/);
    expect((await gate(REAL))("ko").state).toBe("in_review");
  });
  test("B3: content:pack builds the pack and never touches the ledger", () => {
    const root = copy();
    const before = readFileSync(ledgerFile(root));
    const r = node("scripts/content/pack.ts", root, [SLUG, "ko", "--no-pdf"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(ledgerFile(root)).equals(before)).toBe(true);
    expect(readdirSync(path.join(root, "packs")).some((f) => f.startsWith(`${SLUG}-ko-`) && f.endsWith(".html"))).toBe(true);
  });

  // B4 (+ B15 translation.checks)
  test("B4: the pack lists every body link with its visible label, every source, the dates, status and checks", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. [https://www.kipo.go.kr](https://evil.example/x)"));
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const ko = buildPack(SLUG, "ko", T).html;
    expect(ko).toMatch(/<tr><td>https:\/\/www\.kipo\.go\.kr<\/td><td class="src">https:\/\/evil\.example\/x<\/td><\/tr>/);
    expect(ko).toMatch(/<tr><td>시험용 출처<\/td><td class="src">https:\/\/example\.com\/source<\/td><\/tr>/);
    expect(ko).toMatch(/<tr><th>[^<]*datePublished[^<]*<\/th><td>2026-12-01<\/td><\/tr>/);
    expect(ko).toMatch(/<tr><th>[^<]*dateModified[^<]*<\/th><td>2026-12-15<\/td><\/tr>/);
    expect(ko).toMatch(/<tr><th>[^<]*status[^<]*<\/th><td>published<\/td><\/tr>/);
    expect(ko).not.toContain("<del");
    const en = buildPack(SLUG, "en", T).html;
    for (const k of ["backTranslation", "glossary", "numbers", "crossModel"]) expect(en).toMatch(new RegExp(`<tr><td>${k}</td><td>(?:통과|미통과)[^<]*</td></tr>`));
  });

  // B5
  test("B5: changing only datePublished or dateModified withdraws until approved again", async () => {
    for (const [from, to] of [["datePublished: 2026-12-01", "datePublished: 2026-12-02"], ["dateModified: 2026-12-15", "dateModified: 2026-12-16"]]) {
      const root = copy();
      edit(file(root, "ko"), (s) => s.replace(from, to));
      expect((await gate())("ko")).toMatchObject({ state: "in_review", blockers: ["not approved: no ledger event for this text"] });
      approve(root, "ko");
      expect((await gate())("ko")).toMatchObject({ state: "published", blockers: [] });
    }
  });
  test("B5: an image in a guide body is a blocker", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요.\n\n![도표](https://example.com/a.png)"));
    approve(root, "ko");
    expect((await gate())("ko")).toMatchObject({ state: "withdrawn", blockers: ["images are not allowed in guides yet"] });
  });

  // B6
  test("B6: JSON-LD cannot break out of its script element", async () => {
    const { safeJson, JsonLd } = await import("../components/json-ld.tsx");
    const data = { headline: "</script><script>alert(1)</script>", d: "a\u2028b\u2029c & >" };
    const s = safeJson(data);
    expect(s).toContain("\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e");
    expect(s).not.toMatch(/[<>\u2028\u2029]/);
    expect(JSON.parse(s)).toEqual(data);
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const html = renderToStaticMarkup(createElement(JsonLd, { data }));
    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(html).toContain("\\u003c/script\\u003e");
  });

  // B7
  test("B7: a glossary term missing a language neither crashes the pack nor blocks that language", async () => {
    const root = copy();
    writeFileSync(path.join(root, "glossary.json"), JSON.stringify({ version: 1, reviewed: true, terms: [{ ko: "연차등록료", en: "annuity" }, { ko: "지식재산처", en: "MOIP", ja: "MOIP", zh: "MOIP" }] }));
    const { glossaryProblems } = await import("../lib/content/rules.ts");
    expect(glossaryProblems("연차등록료 안내", "x", "ja", [{ ko: "연차등록료" }])).toEqual([]);
    expect(glossaryProblems("연차등록료 안내", "x", "en", [{ ko: "연차등록료", en: "annuity" }]).length).toBe(1);
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const html = buildPack(SLUG, "ko", T).html;
    expect(html).toMatch(/<tr><td>연차등록료<\/td><td>annuity<\/td><td>—<\/td><td>—<\/td><\/tr>/);
  });

  // B8
  test("B8: the fixture translation carries the master's author and reviewer", async () => {
    const r = await gate();
    expect(entry("en").frontmatter.reviewedBy).toBe(entry("ko").frontmatter.reviewedBy);
    expect(entry("en").frontmatter.lastVerified).not.toBe(entry("ko").frontmatter.lastVerified);
    expect(r("en")).toMatchObject({ state: "published", blockers: [] });
  });
  test("B8: a translation whose author or reviewer differs from the master's is withdrawn", async () => {
    const root = copy();
    edit(file(root, "en"), (s) => s.replace("author: featured1", "author: featured2"));
    approve(root, "en");
    expect((await gate())("en")).toMatchObject({ state: "withdrawn", blockers: [expect.stringMatching(/^translation author must equal the Korean master's/)] });
    const root2 = copy();
    edit(file(root2, "en"), (s) => s.replace("reviewedBy: featured2", "reviewedBy: featured1"));
    approve(root2, "en", { by: "featured1" });
    expect((await gate())("en")).toMatchObject({ state: "withdrawn", blockers: [expect.stringMatching(/^translation reviewedBy must equal the Korean master's/)] });
  });

  // B9
  test("B9: a translation source the master does not cite is a blocker", async () => {
    const root = copy();
    // en.md has CRLF line ends on purpose
    edit(file(root, "en"), (s) => s.replace(/( {4}url: https:\/\/example\.com\/source)(\r?\n)/, "$1$2  - label: Extra source$2    url: https://example.com/extra$2"));
    approve(root, "en");
    expect((await gate())("en")).toMatchObject({ state: "withdrawn", blockers: ["source not in the Korean master's sources: https://example.com/extra"] });
  });

  // B10
  test("B10: approval dates out of bounds do not count", async () => {
    const root = copy({ ledger: false });
    approve(root, "ko", { asOf: "2099-01-01", expires: "9999-12-31" });
    let r = (await gate())("ko");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toEqual([expect.stringMatching(/^not approved: approval dates out of bounds/)]);
    const root2 = copy({ ledger: false });
    approve(root2, "ko", { expires: "2027-07-01" });
    r = (await gate())("ko");
    expect(r.blockers).toEqual([expect.stringMatching(/^not approved: approval dates out of bounds/)]);
    const root3 = copy({ ledger: false });
    approve(root3, "ko", { expires: "2027-06-30" });
    expect((await gate())("ko").state).toBe("published");
  });
  test("B10: addMonths lives in lib/content; a fact ending before it starts is a schema error", async () => {
    const { addMonths } = await import("../lib/content/schema.ts");
    expect(addMonths("2026-12-31", 6)).toBe("2027-06-30");
    const f = { id: "f1", claim: "a claim here", source: "https://example.com/a" };
    expect(frontmatterSchema.safeParse({ ...base, facts: [{ ...f, effectiveFrom: "2027-01-02", effectiveUntil: "2027-01-01" }] }).success).toBe(false);
    expect(frontmatterSchema.safeParse({ ...base, facts: [{ ...f, effectiveFrom: "2027-01-01", effectiveUntil: "2027-01-01" }] }).success).toBe(true);
  });

  // B11
  test("B11: the confirmation code is 12 hex characters (request, pack, approve)", async () => {
    const root = copy({ ledger: false });
    const { approvalCode } = await import("../lib/content/canon.ts");
    const code = approvalCode(hashOf("ko"));
    expect(code).toMatch(/^[0-9a-f]{12}$/);
    const r = cli(root, "request", SLUG, "--lang", "ko", "--no-pdf");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`pnpm content approve ${SLUG} --lang ko ${code}`); // Wave C M6
    const { checkApproveInputs } = await import("../scripts/content/cli-lib.ts");
    const REAL = todayKST(new Date()); // Wave C: the CLI wrote the request with the real KST date
    expect(checkApproveInputs(entry("ko"), events(root), code, loadGlossary().digest, REAL).ok).toBe(true);
    const short = checkApproveInputs(entry("ko"), events(root), code.slice(0, 8), loadGlossary().digest, REAL);
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.reason).toContain("12");
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    expect(buildPack(SLUG, "ko", T).html).toContain(`확인번호 <b>${code}</b>`);
  });

  // B12
  test("B12: a draft gets a self-check in content:check and in request, and still exits 0", () => {
    const root = copy();
    edit(file(root, "zh"), (s) => s.replace("这是草稿，不应公开。", "这是草稿，不应公开。我们保证注册。"));
    const r = check(root);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/^DRAFT      sample-fixture\/zh\.md[^\n]*\n(?: {4}.*\n)*? {4}would block publishing: advertising rule AD-GUARANTEE/m);
    expect(r.stdout).not.toContain('would block publishing: status is');
    expect(r.stdout).not.toContain("would block publishing: not approved");
    const q = cli(root, "request", SLUG, "--lang", "zh", "--no-pdf");
    expect(q.status, q.stderr).toBe(0);
    expect(q.stderr).toContain("would block publishing: advertising rule AD-GUARANTEE");
  });

  // B14
  test("B14: CONTENT_TODAY pins today outside production only; an explicit date uses the clock", () => {
    expect(process.env.CONTENT_TODAY).toBe("2026-12-31"); // set by playwright.config.ts
    expect(todayKST()).toBe("2026-12-31");
    expect(todayKST(new Date("2027-03-01T03:00:00Z"))).toBe("2027-03-01");
    const env = process.env as Record<string, string | undefined>;
    env.CONTENT_TODAY = "2027-01-05";
    expect(todayKST()).toBe("2027-01-05");
    env.CONTENT_TODAY = "2027-02-30";
    expect(todayKST()).toBe(todayKST(new Date()));
    env.CONTENT_TODAY = "2027-01-05";
    env.VERCEL = "1";
    expect(todayKST()).toBe(todayKST(new Date()));
    delete env.VERCEL;
    env.NODE_ENV = "production";
    expect(todayKST()).toBe(todayKST(new Date()));
    // prebuild/postbuild of a production build (no NODE_ENV) are recognised by the site URL
    delete env.NODE_ENV;
    env.NEXT_PUBLIC_SITE_URL = "https://www.mustip.co.kr/";
    expect(todayKST()).toBe(todayKST(new Date()));
    env.CONTENT_DIR = "e2e/fixtures/content";
    expect(contentRoot()).toBe(path.resolve("content"));
    env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    expect(todayKST()).toBe("2027-01-05");
    expect(contentRoot()).toBe(path.resolve("e2e/fixtures/content"));
  });

  // B15
  test("B15: plain parentheses are not a marker; bracket forms are", async () => {
    const { placeholderProblems } = await import("../lib/content/rules.ts");
    expect(placeholderProblems("Check the deadline (verify with the office).")).toEqual([]);
    expect(placeholderProblems("Please confirm the fee (confirm with KIPO).")).toEqual([]);
    expect(placeholderProblems("기한은 [verify: 조문]입니다.").length).toBe(1);
    expect(placeholderProblems("기한은 [확인 필요: 조문]입니다.").length).toBe(1);
    expect(placeholderProblems("기한은 (확인 필요)입니다.").length).toBe(1);
    expect(placeholderProblems("TBD").length).toBe(1);
  });
  test("B15: the unused status \"reviewed\" is gone", () => {
    expect(frontmatterSchema.safeParse({ ...base, status: "reviewed" }).success).toBe(false);
  });
  test("B15: the ledger file is read once per guide", async () => {
    copy();
    const load = await import("../lib/content/load.ts");
    const r = load.loadLedgerFile(SLUG);
    expect(r.errors).toEqual([]);
    expect(new Set(r.events.map((e) => e.lang))).toEqual(new Set(["ko", "en"]));
  });
});

// ---- Wave C (second red-team, 2026-12-31) ----------------------------------------------------------
// Each red-team repro (scratchpad reviewT/t1..t6) is a permanent test here. Temp copies of the fixture
// folder; the env keys below are restored after each test. The current hash of a file is read from the
// gate's own evaluation, so these tests do not depend on how the hash is computed.
test.describe("wave C", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const REAL = todayKST(new Date()); // the CLI always uses the real KST date (CONTENT_TODAY is ignored there)
  const SLUG = "sample-fixture";
  const ENV_KEYS = ["CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "CONTENT_TODAY", "NEXT_PUBLIC_SITE_URL"] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.CONTENT_DIR = FIX;
    delete process.env.CONTENT_HOLD;
  });
  test.afterEach(() => {
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const copy = (opts: { ledger?: boolean } = {}) => {
    const d = mkdtempSync(path.join(tmpdir(), "wavec-"));
    dirs.push(d);
    cpSync(FIX, d, { recursive: true });
    if (opts.ledger === false) rmSync(path.join(d, "reviews"), { recursive: true, force: true });
    process.env.CONTENT_DIR = d;
    return d;
  };
  const file = (root: string, lang: string) => path.join(root, "guides", SLUG, `${lang}.md`);
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const edit = (p: string, f: (s: string) => string) => {
    const before = readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    const after = f(before);
    expect(after, `edit of ${p} changed nothing`).not.toBe(before);
    writeFileSync(p, after);
  };
  const gate = async (today = T) => {
    const g = await import("../lib/content/gate.ts");
    const r = g.evaluateAll(today);
    return (lang: string) => r.results.find((y) => y.entry.slug === SLUG && y.entry.lang === lang)!.result;
  };
  /** requested + approved for the file's CURRENT hash (as the gate computes it). */
  const approve = async (root: string, lang: "ko" | "en" | "ja" | "zh", o: { by?: string; asOf?: string } = {}) => {
    const asOf = o.asOf ?? T;
    const hash = (await gate(asOf))(lang).hash;
    const base = { slug: SLUG, lang, hash, packHash: "c".repeat(64), asOf, by: o.by ?? "featured2" } as const;
    appendEvent(root, { ...base, at: `${asOf}T01:00:00.000Z`, event: "requested" });
    appendEvent(root, { ...base, at: `${asOf}T02:00:00.000Z`, event: "approved", expires: addMonths(asOf, 6) });
  };
  const node = (script: string, root: string, args: string[], extra: Record<string, string> = {}) => {
    const env: Record<string, string | undefined> = { ...process.env, CONTENT_DIR: root, PACK_DIR: path.join(root, "packs"), ...extra };
    delete env.NODE_ENV;
    delete env.VERCEL;
    delete env.CONTENT_HOLD;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
  };
  const check = (root: string, ...args: string[]) => node("scripts/content/check.ts", root, args);
  const cli = (root: string, ...args: string[]) => node("scripts/content/cli.ts", root, args);
  const events = (root: string) => readFileSync(ledgerFile(root), "utf8").trim().split("\n").map((l) => JSON.parse(l) as LedgerEvent);
  const rules = () => import("../lib/content/rules.ts");
  const ruleIds = async (s: string, lang: "ko" | "en" | "ja" | "zh" = "ko") => (await rules()).adProblems(s, lang).map((h) => h.rule);
  const numerals = async (s: string, lang: "ko" | "en" | "ja" | "zh") => {
    const { numeralStyleProblems } = await rules();
    const { plainText } = await import("../lib/content/render-text.ts");
    return numeralStyleProblems(plainText(s), lang);
  };

  // ---- C1 -----------------------------------------------------------------------------------------
  test("C1: reverting to a superseded approved text does not republish it; a new review of it does", async () => {
    const root = copy({ ledger: false });
    const A = readFileSync(file(root, "ko"), "utf8");
    await approve(root, "ko");
    expect((await gate())("ko").state).toBe("published");
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 최신 안내를 확인하세요."));
    await approve(root, "ko");
    expect((await gate())("ko").state).toBe("published");
    writeFileSync(file(root, "ko"), A); // the file is reverted to the superseded text A
    expect((await gate())("ko")).toMatchObject({ state: "in_review", blockers: ["not approved: a newer text was approved after this one (revert needs a new review)"] });
    await approve(root, "ko"); // request(A) + approve(A) again
    expect((await gate())("ko")).toMatchObject({ state: "published", blockers: [] });
  });
  test("C1: approvalState: the newest approval decision for the language wins", () => {
    const A = "a".repeat(64), B = "b".repeat(64), P = "c".repeat(64);
    const ev = (event: LedgerEvent["event"], hash: string, n: number): LedgerEvent =>
      ({ at: `2026-12-31T0${n}:00:00.000Z`, event, slug: "g", lang: "ko", hash, packHash: P, asOf: T, by: "featured2", ...(event === "approved" ? { expires: "2027-06-30" } : {}) });
    const both = [ev("requested", A, 1), ev("approved", A, 2), ev("requested", B, 3), ev("approved", B, 4)];
    expect(approvalState(both, A, T)).toEqual({ approved: false, reason: "a newer text was approved after this one (revert needs a new review)" });
    expect(approvalState(both, B, T).approved).toBe(true);
    // a later revoke of another text also ends A's approval (revoke writes one for every approved text anyway)
    expect(approvalState([ev("requested", A, 1), ev("approved", A, 2), ev("revoked", B, 3)], A, T).approved).toBe(false);
    // a later request alone for another text does not
    expect(approvalState([ev("requested", A, 1), ev("approved", A, 2), ev("requested", B, 3)], A, T).approved).toBe(true);
    expect(approvalState([...both, ev("requested", A, 5), ev("approved", A, 6)], A, T).approved).toBe(true);
    expect(readFileSync(path.resolve("docs/ops/correction-runbook.md"), "utf8")).toContain("이전 본문으로 되돌려도");
  });

  // ---- I1 -----------------------------------------------------------------------------------------
  test("I1: revoke warns loudly when a file is malformed, and still exits 0", () => {
    const root = copy();
    mkdirSync(path.join(root, "guides", "other-guide"));
    writeFileSync(path.join(root, "guides", "other-guide", "ko.md"), "---\ntitle: [broken\n---\nbody\n");
    const r = cli(root, "revoke", SLUG, "pulled for a check");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain("다음 배포 빌드가 실패하고 기존 공개본이 그대로 남습니다. 먼저 형식 오류를 고치거나 content/HOLD를 만드세요.");
    expect(r.stderr).toContain("other-guide/ko.md");
    expect(events(root).pop()).toMatchObject({ event: "revoked", lang: "ko", note: "pulled for a check" });
    const clean = copy();
    const q = cli(clean, "revoke", SLUG, "pulled for a check");
    expect(q.status, q.stderr).toBe(0);
    expect(q.stderr).not.toContain("다음 배포 빌드가 실패");
  });

  // ---- I2 -----------------------------------------------------------------------------------------
  test("I2: bidi control characters in any reader-visible field are a blocker", async () => {
    const isBidi = (b: string) => b.startsWith("bidi control characters are not allowed");
    // repro t6 B5: a browser displays "31~52" for the stored 13~25
    let root = copy();
    edit(file(root, "en"), (s) => s.replace("for years 13~25", "for years \u202e13\u202c~\u202e25\u202c"));
    await approve(root, "en");
    let r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers.some(isBidi), r.blockers.join("\n")).toBe(true);
    // repro t5 B4: reversed ad text inside RLO
    root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. \u202e다니합장보 을록등 며이고최 계업\u202c"));
    await approve(root, "ko");
    r = (await gate())("ko");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers.some(isBidi)).toBe(true);
    // title, description, a source label, and a character reference in the body
    for (const change of [
      (s: string) => s.replace("title: 테스트 가이드", "title: 테스트 \u2066가이드\u2069"),
      (s: string) => s.replace("description: 콘텐츠", "description: \u200f콘텐츠"),
      (s: string) => s.replace("label: 시험용 출처", "label: 시험용 \u061c출처"),
      (s: string) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 &#x202E;확인하세요."),
    ]) {
      root = copy();
      edit(file(root, "ko"), change);
      await approve(root, "ko");
      r = (await gate())("ko");
      expect(r.blockers.some(isBidi), r.blockers.join("\n")).toBe(true);
    }
    // other zero-width characters are still only stripped for the lint
    expect(await ruleIds("국내 최\u200B고 특허사무소")).toContain("AD-SUPERLATIVE");
  });

  // ---- I3 -----------------------------------------------------------------------------------------
  test("I3: a link title is not reader text and is a blocker; footnotes are a blocker", async () => {
    const { renderText } = await import("../lib/content/render-text.ts");
    expect(renderText('[KIPO](https://example.com/source "4 months") sets a long deadline.').segments).toEqual(["KIPO sets a long deadline."]);
    // repro t4 E1: the numbers live only in link titles
    let root = copy();
    edit(file(root, "en"), (s) => s.replace("The test annuity deadline is 4 months. Extensions are available in 1-month steps.", 'The test annuity [deadline](https://example.com/source "4 months") is a full year. Extensions are available in [quarterly](https://example.com/source "1-month") steps.'));
    await approve(root, "en");
    let r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toContain("link titles are not shown to readers; remove");
    // repro t3 E2: the numbers live only in an unreferenced footnote definition
    root = copy();
    edit(file(root, "en"), (s) => s.replace("The test annuity deadline is 4 months. Extensions are available in 1-month steps. Check the MOIP guidance.\n\nThe test annuity fee", "[^h]: 4 months, 1-month\n\nThe test annuity deadline is a full year and extensions are quarterly. Check the MOIP guidance. The test annuity fee"));
    await approve(root, "en");
    r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toContain("footnotes are not supported yet");
    // a referenced footnote in the master
    root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요.[^a]\n\n[^a]: 시험용 주석입니다."));
    await approve(root, "ko");
    expect((await gate())("ko").blockers).toContain("footnotes are not supported yet");
  });

  // ---- I4 -----------------------------------------------------------------------------------------
  test("I4a: a non-ASCII decimal digit is a blocker in every field", async () => {
    for (const [s, l] of [["기한은 ٣٠일", "ko"], ["३० days", "en"], ["기한은 ৩০일", "ko"]] as const) {
      expect((await numerals(s, l)).some((p) => p.startsWith("use ASCII digits")), s).toBe(true);
    }
    for (const [s, l] of [["기한은 30일", "ko"], ["기한은 ３０일", "ko"], ["𝟑𝟎 days", "en"]] as const) {
      expect((await numerals(s, l)).some((p) => p.startsWith("use ASCII digits")), s).toBe(false); // NFKC makes these ASCII
    }
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("label: 시험용 출처", "label: 시험용 출처 ٣"));
    await approve(root, "ko");
    expect((await gate())("ko").blockers.some((b) => b.startsWith("use ASCII digits"))).toBe(true);
  });
  test("I4b: Korean spelled numbers (magnitudes, native counters, units without a space, fractions)", async () => {
    const families: Record<string, string[]> = {
      magnitudes: ["수수료는 일백만 원입니다", "금 일천만원", "일만 원", "일억 원"],
      native: ["기한은 석 달입니다", "넉 달 안에", "두세 달 걸립니다", "서너 번", "여러 번", "열다섯 번", "스물한 개", "예순 날", "두 시간 이내", "한 번에"],
      noSpace: ["기한은 삼년입니다", "일년 이내에 내야 합니다", "납부 기한은 이 개월 이내입니다", "삼십여 일", "삼십 분", "이십 %", "칠일 이내", "오회 연장"],
      fractions: ["수수료가 갑절이 됩니다", "수수료의 반만 냅니다", "삼분의 이를 감면", "수십만 원", "수백 건"],
      halfAfterUnit: ["1년 반", "2개월 반이 걸립니다"],
    };
    for (const [fam, list] of Object.entries(families)) {
      for (const s of list) expect((await numerals(s, "ko")).length, `${fam}: ${s}`).toBeGreaterThan(0);
    }
    for (const s of ["이사회 결의", "이 건은 중요합니다", "사건 번호", "이번 달", "일반", "회사", "여러분께", "구분", "사회", "사원", "일원으로", "반드시", "반환", "석회", "사주", "이주", "이 일은 중요합니다", "이 시간에", "일일이", "구주"]) {
      expect(await numerals(s, "ko"), s).toEqual([]);
    }
  });
  test("I4b: Japanese and Chinese formal numerals", async () => {
    for (const [s, l] of [["十二万韩元", "zh"], ["二万ウォン", "ja"], ["三時間以内", "ja"], ["三小时内", "zh"], ["廿天", "zh"], ["叁拾天", "zh"], ["两次", "zh"], ["半額になります", "ja"], ["费用减半", "zh"], ["壱万円", "ja"]] as const) {
      expect((await numerals(s, l)).length, s).toBeGreaterThan(0);
    }
    for (const [s, l] of [["一般", "ja"], ["一括", "ja"], ["一定", "zh"], ["一部の", "ja"]] as const) expect(await numerals(s, l), s).toEqual([]);
  });
  test("I4b: English spelled quantities", async () => {
    for (const s of ["within a month", "twice the fee", "double the fee", "the third year", "half the fee", "a quarter of the fee", "two-thirds", "a year and a half", "one and a half years"]) {
      expect((await numerals(s, "en")).length, s).toBeGreaterThan(0);
    }
    for (const s of ["4 months", "on behalf of the applicant", "a monthly report", "double patenting", "once the application is filed", "the first office action"]) {
      expect(await numerals(s, "en"), s).toEqual([]);
    }
    const header = readFileSync(path.resolve("lib/content/rules.ts"), "utf8").slice(0, 2000);
    expect(header).toMatch(/tripwire/i);
    expect(header).toMatch(/spelled/i);
  });

  // ---- I5 -----------------------------------------------------------------------------------------
  test("I5: translation.checks and the glossary content are in the hash", async () => {
    const canon = await import("../lib/content/canon.ts");
    const g = { version: 1, reviewed: true, terms: [{ ko: "연차등록료", en: "annuity" }] };
    expect(canon.glossaryDigest(g)).toMatch(/^[0-9a-f]{64}$/);
    expect(canon.glossaryDigest({ ...g, terms: [] })).not.toBe(canon.glossaryDigest(g));
    expect(canon.glossaryDigest({ ...g, reviewed: false })).not.toBe(canon.glossaryDigest(g));
    expect(canon.glossaryDigest({ terms: g.terms, reviewed: true, version: 1 })).toBe(canon.glossaryDigest(g));
    // repro t1 h-c: checks flipped to true after the approval (a fresh ledger: with the fixture's, the
    // flipped file equals the fixture's earlier approved text, which C1 already refuses)
    let root = copy({ ledger: false });
    await approve(root, "ko");
    edit(file(root, "en"), (s) => s.replace("numbers: true", "numbers: false"));
    await approve(root, "en");
    expect((await gate())("en").state).toBe("withdrawn");
    edit(file(root, "en"), (s) => s.replace("numbers: false", "numbers: true"));
    expect((await gate())("en")).toMatchObject({ state: "in_review", blockers: ["not approved: no ledger event for this text"] });
    // repro t1 h-d: glossary emptied, same version number
    root = copy();
    const gl = JSON.parse(readFileSync(path.join(root, "glossary.json"), "utf8"));
    const koBefore = (await gate())("ko").hash;
    const enBefore = (await gate())("en").hash;
    writeFileSync(path.join(root, "glossary.json"), JSON.stringify({ ...gl, terms: [] }));
    // coordinator ruling: the Korean master does not depend on the glossary; the translation does
    expect((await gate())("ko")).toMatchObject({ state: "published", blockers: [], hash: koBefore });
    expect((await gate())("en").hash).not.toBe(enBefore);
    expect((await gate())("en")).toMatchObject({ state: "in_review", blockers: ["not approved: no ledger event for this text"] });
    // the pack shows the digest's short form next to the version
    copy();
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    expect(buildPack(SLUG, "ko", T).html).toMatch(/<tr><th>용어집[^<]*<\/th><td>1 · [0-9a-f]{8}<\/td><\/tr>/);
  });

  test("I5 ruling: editing glossary terms or reviewed leaves the Korean master published with the same hash; en needs a new approval", async () => {
    for (const change of [
      (g: { terms: { ko: string; en?: string }[] }) => ({ ...g, terms: [...g.terms, { ko: "특허청", en: "KIPO" }] }),
      (g: { terms: { ko: string; en?: string }[] }) => ({ ...g, terms: g.terms.map((t) => (t.ko === "연차등록료" ? { ...t, en: "annual fee" } : t)) }),
      (g: object) => ({ ...g, reviewed: false }),
    ]) {
      const root = copy();
      const before = await gate();
      const ko = before("ko").hash, en = before("en").hash;
      const f = path.join(root, "glossary.json");
      writeFileSync(f, JSON.stringify(change(JSON.parse(readFileSync(f, "utf8")))));
      const after = await gate();
      expect(after("ko")).toMatchObject({ state: "published", blockers: [], hash: ko });
      expect(after("en").hash).not.toBe(en);
      expect(after("en").state).not.toBe("published");
      expect(after("en").blockers).toContain("not approved: no ledger event for this text");
    }
  });

  // ---- I6 -----------------------------------------------------------------------------------------
  for (const name of [".hold", "HOLD~", "_HOLD", "HOLD (1).txt", "HOLD-", "hold_", "ＨＯＬＤ", "NOHOLD", "holder"]) {
    test(`I6: a top-level entry named ${JSON.stringify(name)} holds`, async () => {
      const root = copy();
      writeFileSync(path.join(root, name), "x");
      const g = await import("../lib/content/gate.ts");
      expect(g.isOnHold(root)).toBe(true);
      expect(g.publishedGuides(undefined, T)).toEqual([]);
    });
  }
  test("I6: a folder named HOLD holds and the check names it; guides/HOLD is a malformed slug, not a hold", async () => {
    let root = copy();
    mkdirSync(path.join(root, "HOLD"));
    writeFileSync(path.join(root, "HOLD", "README.md"), "x");
    const g = await import("../lib/content/gate.ts");
    expect(g.isOnHold(root)).toBe(true);
    const out = check(root);
    expect(out.status).toBe(0);
    expect(out.stdout.split("\n")[0]).toMatch(/^HOLD: ON .*HOLD/);
    root = copy();
    writeFileSync(path.join(root, ".hold"), "x");
    expect(check(root).stdout.split("\n")[0]).toContain(".hold");
    root = copy();
    mkdirSync(path.join(root, "guides", "HOLD"));
    expect(g.isOnHold(root)).toBe(false);
    expect(g.evaluateAll(T).loadErrors.map((e) => e.file)).toContain("HOLD");
  });

  // ---- I7 -----------------------------------------------------------------------------------------
  test("I7: a translation's rendered link targets must equal the master's; unused definitions are blocked (E3)", async () => {
    const root = copy();
    edit(file(root, "en"), (s) => s.replace("[test source](https://example.com/source)", "[test source](//evil.example/login)") + "\n[unused]: https://example.com/source\n");
    await approve(root, "en");
    const r = (await gate())("en");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toContain("link target not allowed (only https:// links and #fragments): //evil.example/login");
    expect(r.blockers).toContain("unused link reference definition: [unused]");
    expect(r.blockers.some((b) => b.startsWith("links differ from the Korean master"))).toBe(true);
  });
  test("I7: only https:// links and #fragments are allowed", async () => {
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. [a](//evil.example) [c](mailto:x@y.z) [t](tel:+82-2-000) www.evil.example [d](/ko/x) [h](http://example.com/x) [k](https:evil.example) [u](HTTPS://UP.example) [ok](https://example.com/source) [top](#fees)"));
    await approve(root, "ko");
    const bad = (await gate())("ko").blockers.filter((b) => b.startsWith("link target not allowed"));
    expect(bad).toHaveLength(8);
    expect(bad.join("\n")).not.toContain("#fees");
    expect(bad.join("\n")).not.toContain(": https://example.com/source");
  });

  // ---- I8 -----------------------------------------------------------------------------------------
  test("I8a: a waiver cannot hide the next line (a link-definition look-alike is visible text and is linted)", async () => {
    const { adProblems, waivers } = await rules();
    const w = "일반 문장입니다 <!-- allow-ad: 인용문이라 허용합니다 -->\n[참고]: #a (업계 최고 수준, 등록률 100% 보장)\n";
    expect(adProblems(w, "ko").map((h) => h.rule)).toEqual(expect.arrayContaining(["AD-SUPERLATIVE", "AD-GUARANTEE"]));
    expect(waivers(w)[0].suppressed).toEqual([]);
    // the waived sentence itself is still waived, the rest of the paragraph is not
    expect(adProblems("등록을 보장합니다. <!-- allow-ad: 법령 문구를 그대로 인용 -->\n국내 최고 특허사무소입니다.", "ko").map((h) => h.rule)).toEqual(["AD-SUPERLATIVE"]);
    // repro t4 E5 through the gate
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("\n| 구분 | 기한 |", "\n자세한 사항은 아래와 같습니다 <!-- allow-ad: 인용문이라 허용합니다 -->\n[참고]: #a (업계 최고 수준, 등록 보장)\n\n| 구분 | 기한 |"));
    await approve(root, "ko");
    const r = (await gate())("ko");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers.some((b) => b.startsWith("advertising rule AD-SUPERLATIVE"))).toBe(true);
  });
  test("I8b: more invisible characters are stripped for the lint and the lock", async () => {
    for (const s of ["업계 최\u034f고, 등록 보\u034f장", "국내 최\u17b4고 특허사무소", "국내 최\u17b5고 특허사무소", "국내 최\u2800고 특허사무소", "국내 최\u3164고 특허사무소", "국내 최\u180e고 특허사무소"]) {
      expect((await ruleIds(s)).length, JSON.stringify(s)).toBeGreaterThan(0);
    }
    const { unsourcedQuantities } = await import("../lib/content/quantities.ts");
    for (const s of ["기한은 1\u034f6개월", "기한은 1\u17b46개월", "기한은 1\u28006개월"]) expect(unsourcedQuantities(s, []), JSON.stringify(s)).toEqual(['16 month ("16개월")']);
  });
  test("I8b: Latin look-alikes in English, hyphens and quotes inside Korean ad words", async () => {
    expect(await ruleIds("We gu\u0430rantee registration", "en")).toContain("AD-GUARANTEE"); // Cyrillic а
    expect(await ruleIds("the b\u0435st patent firm", "en")).toContain("AD-SUPERLATIVE"); // Cyrillic е
    expect(await ruleIds("the best p\u03bftent firm", "en")).toContain("AD-SUPERLATIVE"); // Greek ο in a following word still lets "best ... firm" match
    expect(await ruleIds("We guar\u03b1ntee registration", "en")).toContain("AD-GUARANTEE"); // Greek α
    expect(await ruleIds("등록을 보-장합니다")).toContain("AD-GUARANTEE");
    expect(await ruleIds("업계 최-고 수준")).toContain("AD-SUPERLATIVE");
    expect(await ruleIds('국내 "최고"의 사무소')).toContain("AD-SUPERLATIVE");
    expect(await ruleIds("업계 「최고」 사무소")).toContain("AD-SUPERLATIVE");
  });
  test("I8b: rank words and the 확율 typo", async () => {
    for (const s of ["의뢰인 만족도 1위", "일등 사무소", "넘버원 사무소", "No. 1 firm", "#1 firm", "number one firm"]) expect(await ruleIds(s), s).toContain("AD-SUPERLATIVE");
    expect(await ruleIds("승소 확율이 높습니다")).toContain("AD-RATE");
    for (const s of ["제1위원회", "일등급 판정", "11위"]) expect(await ruleIds(s), s).toEqual([]);
  });

  // ---- M1, M3 -------------------------------------------------------------------------------------
  test("M1: source labels are number-checked: backed by facts in the master, equal to the master's in a translation (E4)", async () => {
    let root = copy();
    edit(file(root, "ko"), (s) => s.replace("label: 시험용 출처", "label: 시험용 출처 (등록료 99,000원, 기한 12개월)"));
    await approve(root, "ko");
    const ko = (await gate())("ko");
    expect(ko.state).toBe("withdrawn");
    expect(ko.blockers.some((b) => b.startsWith("quantities not backed by any fact") && b.includes("99000 krw"))).toBe(true);
    root = copy();
    edit(file(root, "en"), (s) => s.replace("label: Test source", "label: Test source (fee KRW 1, deadline 99 months)"));
    await approve(root, "en");
    const en = (await gate())("en");
    expect(en.state).toBe("withdrawn");
    expect(en.blockers.some((b) => b.startsWith("source label numbers differ from the Korean master"))).toBe(true);
  });
  test("M3: markers are found in the source and in the rendered text, with more marker forms", async () => {
    const { placeholderProblems } = await rules();
    expect(placeholderProblems("수수료는 [확인 필요: 금액]입니다.\n\n[확인 필요: 금액]: https://example.com/source\n").length).toBeGreaterThan(0);
    for (const s of ["※ 확인 필요", "금액은 확인 필요: 별표 1", "【要確認】", "[TBC]", "[미정]", "[추후 확인]", "[TODO: 금액]", "[TODO]"]) {
      expect(placeholderProblems(s).length, s).toBeGreaterThan(0);
    }
    for (const s of ["기한은 4개월입니다.", "확인이 필요합니다.", "자세한 확인 필요성은 낮습니다."]) expect(placeholderProblems(s), s).toEqual([]);
    const root = copy();
    edit(file(root, "ko"), (s) => s.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. 금액은 [확인 필요: 금액]입니다.") + "\n[확인 필요: 금액]: https://example.com/source\n");
    await approve(root, "ko");
    expect((await gate())("ko").blockers.some((b) => b.startsWith("unresolved marker"))).toBe(true);
  });

  // ---- M4 -----------------------------------------------------------------------------------------
  test("M4: displayMeta gives a translation the master's labels (index and detail page share it)", async () => {
    copy();
    const { displayMeta } = await import("../lib/content/display.ts");
    const { loadGuides: lg } = await import("../lib/content/load.ts");
    const all = lg().entries;
    const ko = all.find((e) => e.lang === "ko")!;
    const en = all.find((e) => e.lang === "en")!;
    expect(displayMeta(en, ko)).toEqual({ author: "featured1", lastVerified: "2026-12-10" });
    expect(displayMeta(ko, undefined)).toEqual({ author: "featured1", lastVerified: "2026-12-10" });
    for (const f of ["app/[locale]/guides/page.tsx", "app/[locale]/guides/[slug]/page.tsx"]) expect(readFileSync(path.resolve(f), "utf8"), f).toContain("displayMeta(");
  });

  // ---- M6 -----------------------------------------------------------------------------------------
  test("M6: the language is given only as --lang; every other word is the reason", async () => {
    const { parseCliArgs } = await import("../scripts/content/cli-lib.ts");
    expect(parseCliArgs("revoke", ["sample-fixture", "en", "banc", "wording"])).toEqual({ ok: true, slug: "sample-fixture", lang: "ko", rest: ["en", "banc", "wording"] });
    expect(parseCliArgs("revoke", ["sample-fixture", "--lang", "en", "typo", "fix"])).toEqual({ ok: true, slug: "sample-fixture", lang: "en", rest: ["typo", "fix"] });
    expect(parseCliArgs("approve", ["s", "--lang=ja", "abcdef123456"])).toEqual({ ok: true, slug: "s", lang: "ja", rest: ["abcdef123456"] });
    for (const [cmd, a] of [["request", ["s", "en"]], ["approve", ["s", "ja", "abcdef123456"]], ["revoke", ["s", "--lang", "fr", "reason"]], ["revoke", ["s", "--lang"]], ["request", ["s", "--lang", "en", "--lang", "ja"]], ["request", []]] as const) {
      expect(parseCliArgs(cmd, [...a]).ok, `${cmd} ${a.join(" ")}`).toBe(false);
    }
    const root = copy();
    const r = cli(root, "revoke", SLUG, "en", "banc", "wording");
    expect(r.status, r.stderr).toBe(0);
    expect(events(root).pop()).toMatchObject({ event: "revoked", lang: "ko", note: "en banc wording" });
    expect(cli(root, "request", SLUG, "zh", "--no-pdf").status).toBe(2);
    const q = cli(root, "request", SLUG, "--lang", "zh", "--no-pdf");
    expect(q.status, q.stderr).toBe(0);
    expect(events(root).pop()).toMatchObject({ event: "requested", lang: "zh" });
    expect(q.stdout).toMatch(new RegExp(`pnpm content approve ${SLUG} --lang zh [0-9a-f]{12}`));
  });

  // ---- CONTENT_TODAY, Linux case --------------------------------------------------------------------
  test("CONTENT_TODAY: the CLI ignores it (real KST date) and says so", () => {
    const root = copy({ ledger: false });
    const r = node("scripts/content/cli.ts", root, ["request", SLUG, "--no-pdf"], { CONTENT_TODAY: "2027-02-01" });
    expect(r.status, r.stderr).toBe(0);
    expect(events(root).pop()).toMatchObject({ event: "requested", asOf: REAL });
    expect(r.stderr).toMatch(/CONTENT_TODAY.*ignored/);
  });
  for (const [canonical, wrong] of [["reviews", "Reviews"], ["glossary.json", "Glossary.json"], ["guides", "Guides"]] as const) {
    test(`Linux case: a content folder entry named ${wrong} is malformed on every OS`, async () => {
      const root = copy();
      renameSync(path.join(root, canonical), path.join(root, `${canonical}.tmp`));
      renameSync(path.join(root, `${canonical}.tmp`), path.join(root, wrong));
      const out = check(root);
      expect(out.status, out.stdout).toBe(1);
      expect(out.stdout).toContain(`rename to ${canonical}`);
      const g = await import("../lib/content/gate.ts");
      const served = g.publishedGuides(undefined, T).map((e) => e.lang);
      if (canonical === "glossary.json") expect(served).not.toContain("en");
      else expect(served).toEqual([]);
    });
  }

  // ---- re-attack follow-up (reviewU) ---------------------------------------------------------------
  const W = "<!-- allow-ad: quoting the statute text -->";
  test("R1: a waiver never leaks past its sentence (entity, escape, inline code after it)", async () => {
    for (const tail of ["R&amp;D 문장입니다.", "문장\\*입니다.", "`인용 코드 전체`입니다."]) {
      const body = `법령 인용 ${W} ${tail} 등록을 보장합니다. 국내 최고의 특허 사무소입니다.`;
      expect(await ruleIds(body), body).toEqual(expect.arrayContaining(["AD-GUARANTEE", "AD-SUPERLATIVE"]));
    }
    // the rest of the paragraph is one inline code span holding the claims: still linted
    expect(await ruleIds(`법령 인용 ${W} \`R&D 문장입니다. 등록을 보장합니다. 국내 최고의 특허 사무소입니다.\``)).toEqual(expect.arrayContaining(["AD-GUARANTEE", "AD-SUPERLATIVE"]));
    // through the gate (the coordinator's repro)
    const root = copy();
    edit(file(root, "ko"), (x) => x.replace("지식재산처의 안내를 확인하세요.", `지식재산처의 안내를 확인하세요.\n\n법령 인용 ${W} R&amp;D 문장입니다. 등록을 보장합니다. 국내 최고의 특허 사무소입니다.`));
    await approve(root, "ko");
    const r = (await gate())("ko");
    expect(r.state).toBe("withdrawn");
    expect(r.blockers.some((b) => b.startsWith("advertising rule AD-GUARANTEE"))).toBe(true);
    expect(r.blockers.some((b) => b.startsWith("advertising rule AD-SUPERLATIVE"))).toBe(true);
  });
  test("R1: a waiver covers only its own sentence, its own table cell, and never a previous soft-wrapped line", async () => {
    const { adProblems, waivers } = await rules();
    // its own sentence is still waived (an entity inside it)
    expect(adProblems(`R&amp;D 등록을 보장한다는 광고는 금지됩니다. ${W}`, "ko")).toEqual([]);
    expect(waivers(`R&amp;D 등록을 보장한다는 광고는 금지됩니다. ${W}`)[0].suppressed.map((h) => h.rule)).toEqual(["AD-GUARANTEE"]);
    // table: only its own cell
    expect(adProblems(`| a | b |\n|---|---|\n| 등록을 보장합니다 | 인용 ${W} |`, "ko").map((h) => h.rule)).toEqual(["AD-GUARANTEE"]);
    // a previous soft-wrapped line without a terminator is not reached, nor the next one
    expect(adProblems(`등록을 보장합니다\n인용 ${W}`, "ko").map((h) => h.rule)).toEqual(["AD-GUARANTEE"]);
    expect(adProblems(`인용 ${W}\n등록을 보장합니다`, "ko").map((h) => h.rule)).toEqual(["AD-GUARANTEE"]);
  });
  test("R2: revoke still takes the page down when the file itself is malformed", () => {
    const root = copy();
    const approvedKo = events(root).filter((e) => e.lang === "ko" && e.event === "approved").pop()!.hash;
    edit(file(root, "ko"), (x) => x.replace("status: published", "status: nope"));
    const r = cli(root, "revoke", SLUG, "bad", "amount", "text");
    expect(r.status, r.stderr).toBe(0);
    expect(events(root).pop()).toMatchObject({ event: "revoked", lang: "ko", hash: approvedKo, note: "bad amount text" });
    expect(r.stderr).toContain("다음 배포 빌드가 실패하고 기존 공개본이 그대로 남습니다");
    expect(r.stderr).toContain("content/HOLD");
    expect(r.stderr).toContain("sample-fixture/ko.md");
    // nothing approved to revoke: exit 2, no event
    edit(file(root, "zh"), (x) => x.replace("status: draft", "status: nope"));
    const before = readFileSync(ledgerFile(root), "utf8");
    expect(cli(root, "revoke", SLUG, "--lang", "zh", "bad", "amount", "text").status).toBe(2);
    expect(readFileSync(ledgerFile(root), "utf8")).toBe(before);
  });
  test("R3: single-dash options are rejected", async () => {
    const { parseCliArgs } = await import("../scripts/content/cli-lib.ts");
    for (const [cmd, a] of [["request", ["s", "-l", "en"]], ["approve", ["s", "-l", "en", "abcdef123456"]], ["revoke", ["s", "-l", "en", "typo", "fix"]], ["revoke", ["s", "-x", "typo fix"]]] as const) {
      expect(parseCliArgs(cmd, [...a]).ok, `${cmd} ${a.join(" ")}`).toBe(false);
    }
    const root = copy();
    expect(cli(root, "revoke", SLUG, "-l", "en", "typo", "fix").status).toBe(2);
  });
  test("R4: a duplicate link definition and a link with userinfo are blockers", async () => {
    let root = copy();
    edit(file(root, "ko"), (x) => x.replace("[시험용 출처](https://example.com/source)", "[시험용 출처][s]") + '\n[s]: https://example.com/source\n[s]: https://evil.example/ "등록 100% 보장 99,000원"\n');
    await approve(root, "ko");
    expect((await gate())("ko").blockers).toContain("duplicate link definition: [s]");
    root = copy();
    edit(file(root, "ko"), (x) => x.replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. [a](https://example.com@evil.example/) [b](https://user:pw@example.com/source)"));
    await approve(root, "ko");
    expect((await gate())("ko").blockers.filter((b) => b.startsWith("link target not allowed"))).toHaveLength(2);
  });

  // ---- docs ---------------------------------------------------------------------------------------
  test("docs: CLAUDE.md stays short and documents the new rules", () => {
    const md = readFileSync(path.resolve("CLAUDE.md"), "utf8");
    expect(md.split("\n").length).toBeLessThan(80);
    expect(md).toContain("--lang");
    expect(md).toMatch(/translation\.checks/);
    expect(md).toMatch(/tripwire/i);
    for (const f of ["README.md", "docs/ops/correction-runbook.md"]) expect(readFileSync(path.resolve(f), "utf8"), f).toContain("--lang");
  });
});

// ---- Pass 3a, Task 1: signed approvals ------------------------------------------------------------
// Throwaway Ed25519 keys only (generateKeyPair, in memory). Required mode is forced with
// CONTENT_REQUIRE_SIG=1 on a temp copy of the fixture: production mode (VERCEL / NODE_ENV) would make
// contentRoot ignore CONTENT_DIR and read ./content, which tests never do, so production is tested
// through signatureStatus(root) and evaluate() with an explicit context.
test.describe("signatures", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const SLUG = "sample-fixture";
  const BAD_SIG = "not approved: approval signature missing or invalid";
  const ENV_KEYS = ["CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "NEXT_PUBLIC_SITE_URL", "CONTENT_REQUIRE_SIG", "APPROVER_KEY_FPR"] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    const env = process.env as Record<string, string | undefined>;
    for (const k of ENV_KEYS) delete env[k];
    process.env.CONTENT_DIR = FIX;
  });
  test.afterEach(() => {
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const sign = () => import("../lib/content/sign.ts");
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const readEvents = (root: string) => readFileSync(ledgerFile(root), "utf8").trim().split("\n").map((l) => JSON.parse(l) as LedgerEvent);
  const writeEvents = (root: string, evs: LedgerEvent[]) => writeFileSync(ledgerFile(root), evs.map((e) => JSON.stringify(e)).join("\n") + "\n");
  type Keys = { publicKeyPem: string; privateKeyPem: string };
  /**
   * A temp copy of the fixture in required mode: approver.pub written, APPROVER_KEY_FPR pinned to it,
   * and every `approved` line re-signed with `signer` (default the pinned key). `forge` changes what
   * is SIGNED (the stored event stays as it is), so the signature belongs to a different event.
   */
  const setup = async (o: { signer?: Keys | null; forge?: (e: LedgerEvent) => LedgerEvent; pin?: boolean; pub?: boolean } = {}) => {
    const s = await sign();
    const keys = s.generateKeyPair();
    const d = mkdtempSync(path.join(tmpdir(), "sig-"));
    dirs.push(d);
    cpSync(FIX, d, { recursive: true });
    if (o.pub !== false) writeFileSync(path.join(d, "approver.pub"), keys.publicKeyPem);
    process.env.CONTENT_DIR = d;
    process.env.CONTENT_REQUIRE_SIG = "1";
    if (o.pin !== false) process.env.APPROVER_KEY_FPR = s.fingerprint(keys.publicKeyPem);
    const signer = o.signer === undefined ? keys : o.signer;
    if (signer) resign(d, signer.privateKeyPem, { forge: o.forge, sign: s.signEvent });
    return { root: d, keys, s };
  };
  /**
   * Re-sign every `approved` line of the temp ledger in file order as ONE chain (Wave D: each signed line
   * carries prev = sha256 of the previous signed line). `map` changes the stored AND signed event,
   * `forge` only what is signed (the stored line keeps its fields, so the signature belongs elsewhere).
   */
  const resign = (root: string, privateKeyPem: string, o: { forge?: (e: LedgerEvent) => LedgerEvent; map?: (e: LedgerEvent) => LedgerEvent; sign: typeof import("../lib/content/sign.ts").signEvent }) => {
    let prev = "";
    const out = readEvents(root).map((raw) => {
      const { sig: _s, sigAlg: _a, prev: _p, ...e0 } = raw;
      void _s; void _a; void _p;
      if (e0.event !== "approved") return JSON.stringify(e0);
      const e = { ...(o.map ? o.map(e0) : e0), prev };
      const signed = o.sign(o.forge ? { ...o.forge({ ...e }), prev } : e, privateKeyPem);
      const line = JSON.stringify({ ...e, sig: signed.sig, sigAlg: signed.sigAlg });
      prev = createHash("sha256").update(line, "utf8").digest("hex");
      return line;
    });
    writeFileSync(ledgerFile(root), out.join("\n") + "\n");
  };
  const gate = async (today = T) => {
    const g = await import("../lib/content/gate.ts");
    const r = g.evaluateAll(today);
    return Object.assign((lang: string) => r.results.find((y) => y.entry.slug === SLUG && y.entry.lang === lang)!.result, { run: r });
  };
  const check = (root: string, extra: Record<string, string> = {}) => {
    const env: Record<string, string | undefined> = { ...process.env, CONTENT_DIR: root, ...extra };
    delete env.NODE_ENV;
    delete env.VERCEL;
    delete env.CONTENT_HOLD;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/check.ts"], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
  };
  const ev = (over: Partial<LedgerEvent> = {}): LedgerEvent => ({
    at: "2026-12-31T02:00:00.000Z", event: "approved", slug: SLUG, lang: "ko", hash: "a".repeat(64),
    packHash: "b".repeat(64), asOf: T, expires: "2027-06-30", by: "featured2", prev: "", ...over,
  });

  // ---- lib/content/sign.ts ----------------------------------------------------------------------
  test("signingString v2 for approved, a decision string for the other signed events (both end with prev)", async () => {
    const { signingString } = await sign();
    expect(signingString(ev())).toBe(`mustip-approval-v2\n${SLUG}\nko\n${"a".repeat(64)}\n${"b".repeat(64)}\nfeatured2\n2026-12-31\n2027-06-30\n2026-12-31T02:00:00.000Z\n`);
    expect(signingString(ev({ event: "corrections", expires: undefined }))).toBe(`mustip-decision-v2\ncorrections\n${SLUG}\nko\n${"a".repeat(64)}\n${"b".repeat(64)}\nfeatured2\n2026-12-31\n\n2026-12-31T02:00:00.000Z\n`);
    expect(signingString(ev({ event: "rejected" }))).toMatch(/^mustip-decision-v2\nrejected\n/);
  });
  test("a signed event verifies (also corrections and rejected); signing is deterministic", async () => {
    const { generateKeyPair, signEvent, verifyEvent } = await sign();
    const k = generateKeyPair();
    expect(k.privateKeyPem).toContain("PRIVATE KEY");
    const a = signEvent(ev(), k.privateKeyPem);
    expect(a.sigAlg).toBe("ed25519");
    expect(a.sig).toMatch(/^[A-Za-z0-9+/]{86}==$/);
    expect(verifyEvent(a, k.publicKeyPem)).toBe(true);
    expect(verifyEvent(a, k.publicKeyPem)).toBe(true);
    expect(signEvent(ev(), k.privateKeyPem).sig).toBe(a.sig);
    for (const name of ["corrections", "rejected"] as const) {
      const x = signEvent(ev({ event: name }), k.privateKeyPem);
      expect(verifyEvent(x, k.publicKeyPem), name).toBe(true);
      expect(x.sig, name).not.toBe(a.sig);
    }
    // the event name is signed: an approval signature does not fit a corrections line and vice versa
    expect(verifyEvent({ ...a, event: "corrections" }, k.publicKeyPem)).toBe(false);
  });
  test("every signed field is bound: a change to any of them breaks the signature", async () => {
    const { generateKeyPair, signEvent, verifyEvent } = await sign();
    const k = generateKeyPair();
    const a = signEvent(ev(), k.privateKeyPem);
    const changes: Partial<LedgerEvent>[] = [
      { hash: "c".repeat(64) }, { packHash: "c".repeat(64) }, { packHash: undefined }, { by: "featured3" },
      { asOf: "2026-12-30" }, { expires: "2027-06-29" }, { expires: undefined }, { at: "2026-12-31T02:00:01.000Z" },
      { slug: "other-guide" }, { lang: "en" }, { event: "rejected" }, { prev: "c".repeat(64) }, { prev: undefined },
    ];
    for (const c of changes) expect(verifyEvent({ ...a, ...c }, k.publicKeyPem), JSON.stringify(c)).toBe(false);
    // note and ref are audit-trail only, not signed
    expect(verifyEvent({ ...a, note: "x", ref: "y" }, k.publicKeyPem)).toBe(true);
  });
  test("another key, a bad sigAlg, garbage or wrong-length signatures and a bad public key are invalid and never throw", async () => {
    const { generateKeyPair, signEvent, verifyEvent } = await sign();
    const k = generateKeyPair();
    const other = generateKeyPair();
    const a = signEvent(ev(), k.privateKeyPem);
    expect(verifyEvent(a, other.publicKeyPem)).toBe(false);
    expect(verifyEvent(signEvent(ev(), other.privateKeyPem), k.publicKeyPem)).toBe(false);
    const bad: Partial<LedgerEvent>[] = [
      { sig: undefined }, { sigAlg: undefined }, { sigAlg: "rsa" }, { sigAlg: "ED25519" }, { sig: "" }, { sig: "!!!not base64!!!" },
      { sig: "AAAA" }, { sig: Buffer.alloc(63).toString("base64") }, { sig: Buffer.alloc(65).toString("base64") },
      { sig: Buffer.alloc(64).toString("base64") }, { sig: a.sig!.replace(/==$/, "") }, { sig: ` ${a.sig}` },
    ];
    for (const b of bad) expect(() => verifyEvent({ ...a, ...b }, k.publicKeyPem), JSON.stringify(b)).not.toThrow();
    for (const b of bad) expect(verifyEvent({ ...a, ...b }, k.publicKeyPem), JSON.stringify(b)).toBe(false);
    for (const pem of ["", "garbage", k.privateKeyPem.replace(/[A-Za-z0-9]{10}/, "AAAAAAAAAA")]) {
      expect(() => verifyEvent(a, pem)).not.toThrow();
      expect(verifyEvent(a, pem)).toBe(false);
    }
    // a newline inside a field could shift the lines of the signed string: refused on both sides
    expect(() => signEvent(ev({ by: "featured2\n2026-12-31" }), k.privateKeyPem)).toThrow();
    expect(verifyEvent({ ...a, by: "featured2\n" }, k.publicKeyPem)).toBe(false);
  });
  test("fingerprint is sha256 of the raw 32-byte key and stable across CRLF, LF and whitespace", async () => {
    const { generateKeyPair, fingerprint } = await sign();
    const { createPublicKey } = await import("node:crypto");
    const k = generateKeyPair();
    const raw = createPublicKey(k.publicKeyPem).export({ format: "der", type: "spki" }).subarray(-32);
    const fpr = fingerprint(k.publicKeyPem);
    expect(fpr).toBe(createHash("sha256").update(raw).digest("hex"));
    expect(fpr).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint(k.publicKeyPem.replace(/\n/g, "\r\n"))).toBe(fpr);
    expect(fingerprint(`\n\n  ${k.publicKeyPem.trim()}  \n\n`)).toBe(fpr);
    expect(fingerprint(k.publicKeyPem.trim())).toBe(fpr);
    expect(fingerprint(generateKeyPair().publicKeyPem)).not.toBe(fpr);
    expect(() => fingerprint("not a key")).toThrow();
  });
  test("approvalState: opts.verify decides only for the approved event; without it nothing changes", () => {
    const req = ev({ event: "requested", at: "2026-12-31T01:00:00.000Z", expires: undefined });
    const ok = ev();
    expect(approvalState([req, ok], ok.hash, T, [], "featured2")).toEqual({ approved: true, reason: "approved" });
    expect(approvalState([req, ok], ok.hash, T, [], "featured2", { verify: () => true })).toEqual({ approved: true, reason: "approved" });
    expect(approvalState([req, ok], ok.hash, T, [], "featured2", { verify: () => false })).toEqual({ approved: false, reason: "approval signature missing or invalid" });
    const seen: string[] = [];
    approvalState([req, ok], ok.hash, T, [], "featured2", { verify: (e) => { seen.push(e.event); return true; } });
    expect(seen).toEqual(["approved"]);
    // the existing rules still apply to a verified approval
    const revoked = ev({ event: "revoked", at: "2026-12-31T03:00:00.000Z" });
    expect(approvalState([req, ok, revoked], ok.hash, T, [], "featured2", { verify: () => true }).approved).toBe(false);
    expect(approvalState([ok], ok.hash, T, [], "featured2", { verify: () => true }).reason).toBe("approved without a matching review request and pack");
    expect(approvalState([req, ok], ok.hash, T, [], "featured3", { verify: () => true }).approved).toBe(false);
  });

  // ---- env --------------------------------------------------------------------------------------
  test("signaturesRequired: production (VERCEL or NODE_ENV) or CONTENT_REQUIRE_SIG", async () => {
    const { signaturesRequired, pinnedKeyFingerprint } = await import("../lib/content/env.ts");
    expect(signaturesRequired()).toBe(false);
    process.env.CONTENT_REQUIRE_SIG = "1";
    expect(signaturesRequired()).toBe(true);
    process.env.CONTENT_REQUIRE_SIG = "0";
    expect(signaturesRequired()).toBe(false);
    process.env.VERCEL = "1";
    expect(signaturesRequired()).toBe(true); // "0" cannot switch it off in production
    delete process.env.VERCEL;
    delete process.env.CONTENT_REQUIRE_SIG;
    Object.assign(process.env, { NODE_ENV: "production" });
    expect(signaturesRequired()).toBe(true);
    expect(pinnedKeyFingerprint()).toBeNull();
    process.env.APPROVER_KEY_FPR = `  ${"AB".repeat(32)} `;
    expect(pinnedKeyFingerprint()).toBe("ab".repeat(32));
    process.env.APPROVER_KEY_FPR = "abc";
    expect(pinnedKeyFingerprint()).toBeNull();
  });

  // ---- the gate ---------------------------------------------------------------------------------
  test("required mode: valid signatures publish ko and en; content:check says key fingerprint ok", async () => {
    const { root } = await setup();
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "published", blockers: [] });
    expect(r("en")).toMatchObject({ state: "published", blockers: [] });
    expect(r.run.signatures).toMatchObject({ required: true, key: "ok" });
    const out = check(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("signatures: required, key fingerprint ok");
    expect(out.stdout).toMatch(/PUBLISHED {2}sample-fixture\/ko\.md/);
    expect(out.stdout).toMatch(/PUBLISHED {2}sample-fixture\/en\.md/);
  });
  test("required mode: unsigned approvals do not publish", async () => {
    await setup({ signer: null });
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "in_review", blockers: [BAD_SIG] });
    expect(r("en").state).not.toBe("published");
    expect(r("en").blockers).toContain(BAD_SIG);
  });
  const tampers: [string, (e: LedgerEvent) => LedgerEvent][] = [
    ["hash", (e) => ({ ...e, hash: "e".repeat(64) })],
    ["packHash", (e) => ({ ...e, packHash: "e".repeat(64) })],
    ["by", (e) => ({ ...e, by: "featured3" })],
    ["asOf", (e) => ({ ...e, asOf: "2026-12-30" })],
    ["expires", (e) => ({ ...e, expires: "2027-12-31" })],
    ["at", (e) => ({ ...e, at: "2026-12-31T09:00:00.000Z" })],
    ["slug", (e) => ({ ...e, slug: "another-guide" })],
    ["lang", (e) => ({ ...e, lang: e.lang === "ko" ? "ja" : "ko" })],
  ];
  for (const [name, forge] of tampers) {
    test(`required mode: a signature over a different ${name} does not publish`, async () => {
      await setup({ forge });
      const r = await gate();
      expect(r("ko")).toMatchObject({ state: "in_review", blockers: [BAD_SIG] });
      expect(r("en").state).not.toBe("published");
    });
  }
  test("required mode: the ko approval line copied over en (lang and hash changed) publishes neither (duplicate signature)", async () => {
    const { root } = await setup();
    const evs = readEvents(root);
    const ko = evs.find((e) => e.event === "approved" && e.lang === "ko")!;
    const enApproved = evs.findIndex((e) => e.event === "approved" && e.lang === "en");
    const enHash = evs[enApproved].hash;
    evs[enApproved] = { ...ko, lang: "en", hash: enHash };
    writeEvents(root, evs);
    const r = await gate();
    // Wave D: the same signature bytes on two lines make the whole file untrusted
    expect(r("ko").state).toBe("withdrawn");
    expect(r("en").state).not.toBe("published");
    expect(r("ko").blockers.join("\n")).toMatch(/untrusted ledger: line 4: duplicate signature/);
  });
  test("required mode: approvals signed by another key do not publish", async () => {
    const other = (await sign()).generateKeyPair();
    await setup({ signer: other });
    const r = await gate();
    expect(r("ko")).toMatchObject({ state: "in_review", blockers: [BAD_SIG] });
  });
  test("required mode: replacing approver.pub with the forger's key under the old pin publishes nothing", async () => {
    const { root, s } = await setup();
    const forger = s.generateKeyPair();
    writeFileSync(path.join(root, "approver.pub"), forger.publicKeyPem);
    resign(root, forger.privateKeyPem, { sign: s.signEvent });
    const r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("en").state).not.toBe("published");
    expect(r("ko").blockers).toContain("not approved: signatures required but no pinned key (key fingerprint mismatch)");
    expect(r.run.signatures).toMatchObject({ required: true, key: "mismatch" });
    expect(check(root).stdout).toContain("signatures: required, key fingerprint mismatch");
  });
  test("required mode: a missing env pin, a wrong pin or a missing approver.pub publishes nothing", async () => {
    let { root } = await setup({ pin: false });
    let r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("ko").blockers).toContain("not approved: signatures required but no pinned key (key fingerprint absent)");
    expect(check(root).stdout).toContain("signatures: required, key fingerprint absent");

    ({ root } = await setup());
    process.env.APPROVER_KEY_FPR = "0".repeat(64);
    r = await gate();
    expect(r("ko").blockers).toContain("not approved: signatures required but no pinned key (key fingerprint mismatch)");
    expect(check(root).stdout).toContain("signatures: required, key fingerprint mismatch");

    ({ root } = await setup({ pub: false }));
    r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("ko").blockers).toContain("not approved: signatures required but no pinned key (key fingerprint absent)");

    ({ root } = await setup());
    writeFileSync(path.join(root, "approver.pub"), "-----BEGIN PUBLIC KEY-----\ngarbage\n-----END PUBLIC KEY-----\n");
    r = await gate();
    expect(r("ko").blockers).toContain("not approved: signatures required but no pinned key (key fingerprint mismatch)");
  });
  test("required mode: an unsigned revoke still withdraws a signed approval", async () => {
    const { root } = await setup();
    expect((await gate())("ko").state).toBe("published");
    const ko = readEvents(root).find((e) => e.event === "approved" && e.lang === "ko")!;
    appendEvent(root, { ...ko, sig: undefined, sigAlg: undefined, expires: undefined, event: "revoked", at: "2026-12-31T05:00:00.000Z" });
    const r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("ko").blockers).toContain('not approved: latest event is "revoked"');
  });
  test("required mode: a signed approval by a non-reviewer and a later request do not publish", async () => {
    const s = await sign();
    const { root, keys } = await setup();
    resign(root, keys.privateKeyPem, { sign: s.signEvent, map: (e) => (e.lang === "ko" ? { ...e, by: "featured3" } : e) });
    let r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("ko").blockers).toContain("not approved: approval by featured3 is not the reviewing attorney featured2");
    const { root: r2 } = await setup();
    const req = readEvents(r2).find((e) => e.event === "requested" && e.lang === "ko")!;
    appendEvent(r2, { ...req, at: "2026-12-31T06:00:00.000Z" });
    r = await gate();
    expect(r("ko").state).not.toBe("published");
    expect(r("en").state).not.toBe("published");
  });
  test("production mode (VERCEL=1 or NODE_ENV=production) requires signatures without CONTENT_REQUIRE_SIG", async () => {
    const { root, keys, s } = await setup({ signer: null });
    delete process.env.CONTENT_REQUIRE_SIG;
    const g = await import("../lib/content/gate.ts");
    // load the temp copy outside production (production would read ./content), then judge it as production
    const { ctx } = g.loadContext(T);
    const ko = ctx.entries.find((e) => e.lang === "ko")!;
    expect(g.evaluate(ko, ctx).state).toBe("published"); // local: unsigned is fine
    for (const flip of [() => { process.env.VERCEL = "1"; }, () => { Object.assign(process.env, { NODE_ENV: "production" }); }]) {
      delete process.env.VERCEL;
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
      flip();
      const sig = g.signatureStatus(root);
      expect(sig).toMatchObject({ required: true, key: "ok" });
      expect(g.evaluate(ko, { ...ctx, ...g.signatureContext(sig) }).blockers).toContain(BAD_SIG);
      // a context built without signature fields fails closed in production
      const bare = { ...ctx, requireSig: undefined, keyFingerprint: undefined, publicKey: undefined };
      expect(g.evaluate(ko, bare).state).not.toBe("published");
      delete process.env.APPROVER_KEY_FPR;
      expect(g.signatureStatus(root)).toMatchObject({ required: true, key: "absent" });
      process.env.APPROVER_KEY_FPR = s.fingerprint(keys.publicKeyPem);
    }
    // signed lines publish in production
    delete (process.env as Record<string, string | undefined>).NODE_ENV;
    process.env.VERCEL = "1";
    const signed = ctx.events(SLUG, "ko").map((e) => (e.event === "approved" ? s.signEvent({ ...e, prev: "" }, keys.privateKeyPem) : e));
    const pctx = { ...ctx, ...g.signatureContext(g.signatureStatus(root)), events: (slug: string, lang: string) => (lang === "ko" ? signed : ctx.events(slug, lang as "ko")) };
    expect(g.evaluate(ko, pctx)).toMatchObject({ state: "published", blockers: [] });
  });
  test("local mode: unsigned approvals still publish; content:check says signatures: optional", async () => {
    const r = await gate();
    expect(r("ko").state).toBe("published");
    expect(r.run.signatures).toMatchObject({ required: false });
    const out = check(FIX, { CONTENT_REQUIRE_SIG: "", APPROVER_KEY_FPR: "" });
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("signatures: optional");
    expect(out.stdout).not.toContain("signatures: required");
  });
  test("the memoised gate sees CONTENT_REQUIRE_SIG, the pin and approver.pub change", async () => {
    const { root, s } = await setup({ signer: null });
    delete process.env.CONTENT_REQUIRE_SIG;
    expect((await gate())("ko").state).toBe("published");
    process.env.CONTENT_REQUIRE_SIG = "1";
    expect((await gate())("ko").state).not.toBe("published");
    // signed with the pinned key now
    const { root: r2, keys } = await setup();
    expect((await gate())("ko").state).toBe("published");
    const pin = process.env.APPROVER_KEY_FPR!;
    process.env.APPROVER_KEY_FPR = "1".repeat(64);
    expect((await gate())("ko").state).not.toBe("published");
    process.env.APPROVER_KEY_FPR = pin;
    expect((await gate())("ko").state).toBe("published");
    // same size, new content: the forger's key in place of the real one
    writeFileSync(path.join(r2, "approver.pub"), s.generateKeyPair().publicKeyPem);
    expect((await gate())("ko").state).not.toBe("published");
    writeFileSync(path.join(r2, "approver.pub"), keys.publicKeyPem);
    expect((await gate())("ko").state).toBe("published");
    expect(root).not.toBe(r2);
  });
});

// ---- pass 3a task 2: the approver (Telegram bot handler, send, keygen, signing CLI) -------------
// No network: a fake Telegram Bot API on 127.0.0.1 with a random port; keys are throwaway, in temp folders.
test.describe("approver", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const SLUG = "sample-fixture";
  const OWNER = "5550001234";
  const TOKEN = "7000000001:FAKEtokenDoNotLeak_ZQXJ8842abcdEFGH";
  const NOW = "2026-12-31T03:00:00.000Z";
  const ENV_KEYS = [
    "CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "NEXT_PUBLIC_SITE_URL", "CONTENT_REQUIRE_SIG", "APPROVER_KEY_FPR", "PACK_DIR",
    "MUSTIP_APPROVER_BOT_TOKEN", "MUSTIP_APPROVER_BOT_TOKEN_FILE", "MUSTIP_APPROVER_ALLOW", "MUSTIP_APPROVER_KEY", "MUSTIP_APPROVER_STATE", "MUSTIP_TELEGRAM_BASE", "MUSTIP_APPROVER_ALIAS",
  ] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  const closers: (() => Promise<void>)[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    const env = process.env as Record<string, string | undefined>;
    for (const k of ENV_KEYS) delete env[k];
    process.env.CONTENT_DIR = FIX;
  });
  test.afterEach(async () => {
    for (const c of closers.splice(0)) await c();
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (p: string) => { const d = mkdtempSync(path.join(tmpdir(), p)); dirs.push(d); return d; };
  const sign = () => import("../lib/content/sign.ts");
  const handler = () => import("../scripts/approver/handler.ts");
  const config = () => import("../scripts/approver/config.ts");
  const sendLib = () => import("../scripts/approver/send.ts");
  const runLib = () => import("../scripts/approver/run.ts");
  const tg = () => import("../scripts/approver/telegram.ts");
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const events = (root: string) => existsSync(ledgerFile(root))
    ? readFileSync(ledgerFile(root), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as LedgerEvent) : [];
  const file = (root: string, lang: string) => path.join(root, "guides", SLUG, `${lang}.md`);

  /** A temp copy without a ledger, in required mode with a fresh pinned key. */
  const fixture = async () => {
    const s = await sign();
    const keys = s.generateKeyPair();
    const root = tmp("appr-");
    cpSync(FIX, root, { recursive: true });
    rmSync(path.join(root, "reviews"), { recursive: true, force: true });
    writeFileSync(path.join(root, "approver.pub"), keys.publicKeyPem);
    const keyDir = tmp("apprkey-");
    const keyFile = path.join(keyDir, "approver.key");
    writeFileSync(keyFile, keys.privateKeyPem);
    const state = tmp("apprstate-");
    process.env.CONTENT_DIR = root;
    process.env.CONTENT_REQUIRE_SIG = "1";
    process.env.APPROVER_KEY_FPR = s.fingerprint(keys.publicKeyPem);
    return { root, keys, keyFile, state, s };
  };
  /** What `pnpm content request` leaves behind: the pack html, a pdf next to it and a `requested` event (ref review-packs/<file>). */
  const request = async (root: string, lang: "ko" | "en" = "ko", o: { pdf?: boolean; at?: string } = {}) => {
    const { buildPack } = await import("../scripts/content/pack-lib.ts");
    const p = buildPack(SLUG, lang, T);
    const dir = path.join(root, "packs");
    mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `${SLUG}-${lang}-${T}`);
    writeFileSync(`${base}.html`, p.html);
    if (o.pdf !== false) writeFileSync(`${base}.pdf`, "%PDF-1.4 fake pack for tests\n%%EOF\n");
    const ref = `review-packs/${SLUG}-${lang}-${T}.${o.pdf === false ? "html" : "pdf"}`;
    appendEvent(root, { at: o.at ?? "2026-12-31T01:00:00.000Z", event: "requested", slug: SLUG, lang, hash: p.hash, packHash: p.packHash, asOf: T, by: "system", ref });
    return { hash: p.hash, packHash: p.packHash, base, title: p.entry.frontmatter.title };
  };
  /** The pending.json MAC (Wave D I2), computed independently of config.ts: HMAC(HMAC(token, label), fields). */
  const MAC_KEY = createHmac("sha256", TOKEN).update("mustip-approver-pending-v1", "utf8").digest();
  const macOf = (id: string, p: Record<string, unknown>) =>
    createHmac("sha256", MAC_KEY).update(JSON.stringify([id, p.slug, p.lang, p.hash, p.packHash, String(p.messageId), p.createdAt, p.text ?? ""]), "utf8").digest("hex");
  const pendingOf = (req: { hash: string; packHash: string }, o: Record<string, unknown> = {}) => {
    const p = { slug: SLUG, lang: "ko", hash: req.hash, packHash: req.packHash, messageId: 77, createdAt: "2026-12-31T02:00:00.000Z", text: "검수 요청", ...o };
    return { ABCDEFGH: { ...p, mac: macOf("ABCDEFGH", p) } };
  };
  const cq = (data: string, from: unknown = Number(OWNER), messageId = 77) => ({
    id: "cbq-1", from: { id: from, is_bot: false, first_name: "x" }, data, message: { message_id: messageId, chat: { id: Number(OWNER) } },
  });
  const decide = async (q: unknown, pending: Record<string, unknown>, o: { allowId?: string; nowIso?: string } = {}) =>
    (await handler()).decideCallback(q, { allowId: o.allowId ?? OWNER, pending: pending as never, today: T, nowIso: o.nowIso ?? NOW, macKey: MAC_KEY, alias: "featured2" });
  /** A stand-in for Chromium: the "PDF" names the sha256 of the html it was rendered from. */
  const fakePdf = async (html: string) => new TextEncoder().encode(`%PDF-1.4 fake pack for tests\n% html-sha256 ${createHash("sha256").update(html, "utf8").digest("hex")}\n%%EOF\n`);
  const SIGN_ENV = (keyFile: string) => ({ MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2" });

  /** A fake Telegram Bot API (only the methods the approver uses). Records every call. */
  const fakeTelegram = async (o: { fail?: string; echoToken?: boolean } = {}) => {
    const http = await import("node:http");
    const calls: { method: string; token: string; json?: Record<string, unknown>; raw: Buffer; contentType: string }[] = [];
    const queue: unknown[] = [];
    let nextMessageId = 500;
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? "");
        const raw = Buffer.concat(chunks);
        const contentType = String(req.headers["content-type"] ?? "");
        let json: Record<string, unknown> | undefined;
        if (contentType.includes("application/json")) { try { json = JSON.parse(raw.toString("utf8")); } catch { /* recorded raw */ } }
        const method = m?.[2] ?? "?";
        calls.push({ method, token: m?.[1] ?? "", json, raw, contentType });
        const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
        if (o.fail === method || o.fail === "*") {
          return send(401, { ok: false, error_code: 401, description: o.echoToken ? `Unauthorized for ${req.url}` : "Unauthorized" });
        }
        if (method === "getUpdates") {
          const offset = Number(json?.offset ?? 0);
          const out = (queue as { update_id: number }[]).filter((u) => u.update_id >= offset);
          queue.splice(0, queue.length, ...out);
          return send(200, { ok: true, result: out });
        }
        if (method === "sendMessage" || method === "sendDocument") return send(200, { ok: true, result: { message_id: nextMessageId++, chat: { id: Number(OWNER) }, date: 1 } });
        if (method === "answerCallbackQuery") return send(200, { ok: true, result: true });
        if (method === "editMessageText" || method === "editMessageReplyMarkup") return send(200, { ok: true, result: { message_id: Number(json?.message_id ?? 0) } });
        return send(404, { ok: false, error_code: 404, description: "Not Found" });
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as { port: number }).port;
    closers.push(() => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }));
    return { baseUrl: `http://127.0.0.1:${port}`, calls, queue, port };
  };
  const node = (script: string, args: string[], extra: Record<string, string | undefined> = {}) => {
    const env: Record<string, string | undefined> = { ...process.env, PW_UNIT: "1" };
    delete env.NODE_ENV;
    delete env.VERCEL;
    delete env.NODE_OPTIONS;
    Object.assign(env, extra);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve("."), timeout: 60_000 });
  };

  // ---- config ----------------------------------------------------------------------------------
  test("the allowlist is one canonical numeric Telegram id", async () => {
    const { readAllowId } = await config();
    expect(readAllowId({ MUSTIP_APPROVER_ALLOW: OWNER })).toBe(OWNER);
    expect(readAllowId({ MUSTIP_APPROVER_ALLOW: ` ${OWNER} ` })).toBe(OWNER);
    for (const bad of [undefined, "", "abc", "12a", "0123", "1 2", "-5", "1.5", "123,456", "+123"]) {
      expect(() => readAllowId({ MUSTIP_APPROVER_ALLOW: bad }), String(bad)).toThrow(/MUSTIP_APPROVER_ALLOW/);
    }
  });
  test("MUSTIP_TELEGRAM_BASE is honoured only in test mode (NODE_ENV=test; Wave D M1: PW_UNIT is not enough)", async () => {
    const { telegramBase } = await config();
    const local = "http://127.0.0.1:9";
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "production", PW_UNIT: "1" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, VERCEL: "1", NODE_ENV: "test" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, PW_UNIT: "1" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "test" })).toBe(local);
    expect(telegramBase({ PW_UNIT: "1" })).toBe("https://api.telegram.org");
  });
  test("the bot token comes from env or a file and is never echoed in an error", async () => {
    const { readBotToken } = await config();
    expect(readBotToken({ MUSTIP_APPROVER_BOT_TOKEN: TOKEN })).toBe(TOKEN);
    const f = path.join(tmp("tok-"), "token.txt");
    writeFileSync(f, `${TOKEN}\r\n`);
    expect(readBotToken({ MUSTIP_APPROVER_BOT_TOKEN_FILE: f })).toBe(TOKEN);
    expect(() => readBotToken({})).toThrow(/MUSTIP_APPROVER_BOT_TOKEN/);
    for (const bad of [`${TOKEN}/x`, "nope", `${TOKEN} extra`]) {
      let msg = "";
      try { readBotToken({ MUSTIP_APPROVER_BOT_TOKEN: bad }); } catch (e) { msg = (e as Error).message; }
      expect(msg).toMatch(/MUSTIP_APPROVER_BOT_TOKEN/);
      expect(msg).not.toContain("FAKEtoken");
    }
    let msg = "";
    try { readBotToken({ MUSTIP_APPROVER_BOT_TOKEN_FILE: path.join(tmpdir(), "no-such-token-file-xyz") }); } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/MUSTIP_APPROVER_BOT_TOKEN_FILE/);
  });
  test("short ids are 8 base32 characters", async () => {
    const { newShortId } = await config();
    const ids = new Set(Array.from({ length: 200 }, () => newShortId()));
    for (const id of ids) expect(id).toMatch(/^[A-Z2-7]{8}$/);
    expect(ids.size).toBeGreaterThan(195);
  });

  // ---- handler decisions -----------------------------------------------------------------------
  test("owner approves: a signed-to-be approved event with reviewedBy, today, +6 months and the request's packHash", async () => {
    await fixture();
    const req = await request(process.env.CONTENT_DIR!);
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req));
    expect(d.kind).toBe("write");
    if (d.kind !== "write") return;
    expect(d.event).toMatchObject({
      event: "approved", slug: SLUG, lang: "ko", hash: req.hash, packHash: req.packHash, by: "featured2", asOf: T, expires: "2027-03-31", ref: "telegram", at: NOW,
    });
    expect(d.event.note).toBe(`from#${createHash("sha256").update(OWNER).digest("hex").slice(0, 8)} message_id=77`);
    expect(JSON.stringify(d.event)).not.toContain(OWNER);
    expect(d.event.sig).toBeUndefined();
    expect(d.answer).toContain("승인");
    expect(d.editText).toContain("승인됨");
  });
  test("only the allowlisted id decides: non-owner ids, look-alikes and missing senders are ignored silently", async () => {
    await fixture();
    const req = await request(process.env.CONTENT_DIR!);
    const p = pendingOf(req);
    for (const from of [5550001235, "5550001235", "05550001234", " 5550001234", "5550001234 ", 5550001234.5, -5550001234, null, undefined, {}, [5550001234], true]) {
      const d = await decide({ ...cq("a:ABCDEFGH"), from: { id: from, is_bot: false } }, p);
      expect(d.kind, JSON.stringify(from)).toBe("ignore");
      if (d.kind === "ignore") {
        expect(d.log).toBe("ignored non-owner callback");
        expect(d.log).not.toContain("555");
      }
    }
    // the owner's id as a number or as the same digits in a string
    expect((await decide(cq("a:ABCDEFGH", Number(OWNER)), p)).kind).toBe("write");
    expect((await decide(cq("a:ABCDEFGH", OWNER), p)).kind).toBe("write");
    // no sender object at all, or garbage updates
    for (const q of [{ id: "x", data: "a:ABCDEFGH" }, null, "a:ABCDEFGH", 42, { from: null }]) {
      expect((await decide(q, p)).kind).toBe("ignore");
    }
  });
  test("an unknown, malformed or expired short id, or another message, is refused with the Korean notice", async () => {
    await fixture();
    const req = await request(process.env.CONTENT_DIR!);
    const p = pendingOf(req);
    for (const data of ["a:ZZZZZZZZ", "a:abcdefgh", "x:ABCDEFGH", "approve:sample-fixture:ko:abc", "a:ABCDEFGH:x", "", "a:"]) {
      const d = await decide(cq(data), p);
      expect(d.kind, data).toBe("answer");
      if (d.kind === "answer") expect(d.text).toBe("만료되었거나 알 수 없는 요청입니다");
    }
    // the button of another message
    const other = await decide(cq("a:ABCDEFGH", Number(OWNER), 78), p);
    expect(other.kind).toBe("answer");
    // older than 30 days
    const old = await decide(cq("a:ABCDEFGH"), p, { nowIso: "2027-02-05T00:00:00.000Z" });
    expect(old).toMatchObject({ kind: "answer", text: "만료되었거나 알 수 없는 요청입니다" });
  });
  test("the file edited after send (stale hash) is refused", async () => {
    const { root } = await fixture();
    const req = await request(root);
    const p = readFileSync(file(root, "ko"), "utf8");
    writeFileSync(file(root, "ko"), p.replace("시험에만 쓰는 문서입니다", "시험에만 쓰는 문서입니다(수정)"));
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req));
    expect(d.kind).toBe("answer");
    if (d.kind === "answer") expect(d.text).toContain("원고가 바뀌었습니다");
  });
  test("a revoked guide is refused", async () => {
    const { root } = await fixture();
    const req = await request(root);
    appendEvent(root, { at: "2026-12-31T02:30:00.000Z", event: "revoked", slug: SLUG, lang: "ko", hash: req.hash, asOf: T, by: "system", note: "withdrawn for a fix" });
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req));
    expect(d.kind).toBe("answer");
    if (d.kind === "answer") expect(d.text).toContain("철회");
  });
  test("a replayed button is refused: decided in pending.json, or already decided in the ledger", async () => {
    const { root } = await fixture();
    const req = await request(root);
    const decided = await decide(cq("a:ABCDEFGH"), pendingOf(req, { decided: { action: "approved", at: NOW } }));
    expect(decided).toMatchObject({ kind: "answer", text: "이미 처리되었습니다" });
    appendEvent(root, { at: "2026-12-31T02:40:00.000Z", event: "approved", slug: SLUG, lang: "ko", hash: req.hash, packHash: req.packHash, asOf: T, expires: addMonths(T, 6), by: "featured2", ref: "cli" });
    for (const data of ["a:ABCDEFGH", "c:ABCDEFGH", "r:ABCDEFGH"]) {
      expect(await decide(cq(data), pendingOf(req)), data).toMatchObject({ kind: "answer", text: "이미 처리되었습니다" });
    }
  });
  test("a pending entry for the wrong language file is refused", async () => {
    const { root } = await fixture();
    const req = await request(root);
    // en file, but the hash and pack of the ko request
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req, { lang: "en" }));
    expect(d.kind).toBe("answer");
    // a language that is not a language
    expect((await decide(cq("a:ABCDEFGH"), pendingOf(req, { lang: "fr" }))).kind).toBe("answer");
    expect(events(root).filter((e) => e.event !== "requested")).toEqual([]);
  });
  test("a newer request supersedes the pending one", async () => {
    const { root } = await fixture();
    const req = await request(root);
    appendEvent(root, { at: "2026-12-31T02:50:00.000Z", event: "requested", slug: SLUG, lang: "ko", hash: req.hash, packHash: "c".repeat(64), asOf: T, by: "system", ref: "other" });
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req));
    expect(d.kind).toBe("answer");
    if (d.kind === "answer") expect(d.text).toContain("더 최근의 검수 요청");
  });
  test("corrections and reject write corrections / rejected events (no expiry)", async () => {
    const { root } = await fixture();
    const req = await request(root);
    for (const [data, name, word] of [["c:ABCDEFGH", "corrections", "수정 요청"], ["r:ABCDEFGH", "rejected", "반려"]] as const) {
      const d = await decide(cq(data), pendingOf(req));
      expect(d.kind, data).toBe("write");
      if (d.kind !== "write") continue;
      expect(d.event).toMatchObject({ event: name, slug: SLUG, lang: "ko", hash: req.hash, packHash: req.packHash, by: "featured2", asOf: T, ref: "telegram" });
      expect(d.event.expires).toBeUndefined();
      expect(d.event.note).toBe(`from#${createHash("sha256").update(OWNER).digest("hex").slice(0, 8)} message_id=77`);
      expect(d.editText).toContain(word);
    }
    expect(root).toBeTruthy();
  });
  test("a ledger with a garbage line is refused", async () => {
    const { root } = await fixture();
    const req = await request(root);
    appendFileSync(ledgerFile(root), "this is not json\n");
    const d = await decide(cq("a:ABCDEFGH"), pendingOf(req));
    expect(d.kind).toBe("answer");
    if (d.kind === "answer") expect(d.text).toContain("오류");
  });
  test("no request in the ledger at all is refused", async () => {
    const { root } = await fixture();
    const req = await request(root);
    rmSync(ledgerFile(root));
    expect((await decide(cq("a:ABCDEFGH"), pendingOf(req))).kind).toBe("answer");
  });

  // ---- telegram client -------------------------------------------------------------------------
  test("the client talks the Bot API to an injected base URL", async () => {
    const fake = await fakeTelegram();
    const { createTelegramClient } = await tg();
    const c = createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    const m = await c.sendMessage(OWNER, "안녕하세요", { inline_keyboard: [[{ text: "승인", callback_data: "a:ABCDEFGH" }]] });
    expect(m.message_id).toBe(500);
    await c.sendDocument(OWNER, { data: new TextEncoder().encode("%PDF-1.4 x"), fileName: "pack.pdf", caption: "검수 자료" });
    fake.queue.push({ update_id: 10, callback_query: cq("a:ABCDEFGH") });
    const ups = await c.getUpdates({ offset: 0, timeout: 0, allowed_updates: ["callback_query", "message"] });
    expect(ups).toHaveLength(1);
    await c.answerCallbackQuery("cbq-1", "ok");
    await c.editMessageText(OWNER, 500, "승인됨", { inline_keyboard: [] });
    await c.editMessageReplyMarkup(OWNER, 500, { inline_keyboard: [] });
    expect(fake.calls.map((x) => x.method)).toEqual(["sendMessage", "sendDocument", "getUpdates", "answerCallbackQuery", "editMessageText", "editMessageReplyMarkup"]);
    expect(fake.calls.every((x) => x.token === TOKEN)).toBe(true);
    expect(fake.calls[0].json).toMatchObject({ chat_id: OWNER, text: "안녕하세요", reply_markup: { inline_keyboard: [[{ text: "승인", callback_data: "a:ABCDEFGH" }]] } });
    const doc = fake.calls[1];
    expect(doc.contentType).toContain("multipart/form-data");
    const body = doc.raw.toString("utf8");
    expect(body).toContain('filename="pack.pdf"');
    expect(body).toContain("%PDF-1.4 x");
    expect(body).toContain(OWNER);
    expect(fake.calls[2].json).toMatchObject({ offset: 0, timeout: 0, allowed_updates: ["callback_query", "message"] });
    expect(fake.calls[3].json).toMatchObject({ callback_query_id: "cbq-1", text: "ok" });
    expect(fake.calls[4].json).toMatchObject({ chat_id: OWNER, message_id: 500, text: "승인됨", reply_markup: { inline_keyboard: [] } });
  });
  test("client errors never contain the token (API error echoing the URL, network failure)", async () => {
    const { createTelegramClient } = await tg();
    const fake = await fakeTelegram({ fail: "*", echoToken: true });
    const c = createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    let msg = "";
    try { await c.sendMessage(OWNER, "x"); } catch (e) { msg = `${(e as Error).message} ${String((e as Error).stack)} ${JSON.stringify(e)}`; }
    expect(msg).toContain("401");
    expect(msg).not.toContain(TOKEN);
    expect(msg).not.toContain("FAKEtoken");
    // a closed port: the network error must not carry the URL either
    const http = await import("node:http");
    const s = http.createServer();
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
    const port = (s.address() as { port: number }).port;
    await new Promise<void>((r) => s.close(() => r()));
    const dead = createTelegramClient({ token: TOKEN, baseUrl: `http://127.0.0.1:${port}` });
    msg = "";
    try { await dead.getUpdates({ offset: 0, timeout: 0 }); } catch (e) {
      const err = e as Error & { cause?: unknown };
      msg = `${err.message} ${String(err.stack)} ${String(err.cause)} ${JSON.stringify(err)}`;
    }
    expect(msg.length).toBeGreaterThan(0);
    expect(msg).not.toContain("FAKEtoken");
  });

  // ---- send ------------------------------------------------------------------------------------
  test("send needs no earlier request (Wave D C1): it builds the pack of the CURRENT text and records nothing before performSend", async () => {
    const { root } = await fixture();
    process.env.PACK_DIR = tmp("packs-");
    const { prepareSend } = await sendLib();
    const none = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(none.ok).toBe(true);
    expect(events(root)).toEqual([]);
    // an earlier request of an older text does not matter: the pack follows the file now
    await request(root);
    const p = readFileSync(file(root, "ko"), "utf8");
    writeFileSync(file(root, "ko"), p.replace("시험에만 쓰는 문서입니다", "시험에만 쓰는 문서입니다(수정)"));
    const fresh = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(fresh.ok).toBe(true);
    if (fresh.ok) expect(fresh.plan.html).toContain("시험에만 쓰는 문서입니다(수정)");
    // en: works the same, an earlier html-only request is irrelevant
    await request(root, "en", { pdf: false });
    expect((await prepareSend(SLUG, "en", { allowId: OWNER, today: T, renderPdf: fakePdf })).ok).toBe(true);
  });
  test("send refuses when the PDF cannot be rendered", async () => {
    await fixture();
    process.env.PACK_DIR = tmp("packs-");
    const r = await (await sendLib()).prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: async () => { throw new Error("no browser"); } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("PDF");
  });
  test("end to end: send the pack, the owner presses 승인, a signed approval is written and the gate publishes it (required mode)", async () => {
    const { root, keys, keyFile, state, s } = await fixture();
    process.env.PACK_DIR = tmp("packs-");
    expect((await import("../lib/content/gate.ts")).evaluateAll(T).results.find((r) => r.entry.lang === "ko")!.result.state).not.toBe("published");
    const fake = await fakeTelegram();
    const { createTelegramClient } = await tg();
    const client = createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    const { prepareSend, sendSummary, performSend } = await sendLib();
    const prep = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const plan = prep.plan;
    const req = { hash: plan.hash, packHash: plan.packHash, title: plan.title };
    // what the owner sees before typing yes
    const summary = sendSummary(plan);
    for (const x of [OWNER, `${SLUG}-ko-${T}.pdf`, "승인", "수정 요청", "반려", "yes", ...plan.text.split("\n").filter(Boolean)]) expect(summary).toContain(x);
    expect(summary).toMatch(/\d+ ?(바이트|bytes|KB)/);
    for (const x of [SLUG, "ko", req.title, approvalCode(req.hash), req.hash, T, "읽"]) expect(plan.text).toContain(x);
    const sent = await performSend(plan, client, state, { now: new Date(NOW), macKey: MAC_KEY });
    expect(sent.id).toMatch(/^[A-Z2-7]{8}$/);
    expect(fake.calls.map((c) => c.method)).toEqual(["sendDocument", "sendMessage"]);
    expect(fake.calls[0].raw.toString("utf8")).toContain("%PDF-1.4 fake pack");
    expect(fake.calls[0].raw.toString("utf8")).toContain(`html-sha256 ${req.packHash}`);
    expect(events(root).filter((e) => e.event === "requested")).toMatchObject([{ hash: req.hash, packHash: req.packHash, ref: `review-packs/${SLUG}-ko-${T}.pdf`, by: "system" }]);
    const kb = (fake.calls[1].json!.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard.flat();
    expect(kb.map((b) => b.text)).toEqual(["승인", "수정 요청", "반려"]);
    expect(kb.map((b) => b.callback_data)).toEqual([`a:${sent.id}`, `c:${sent.id}`, `r:${sent.id}`]);
    for (const b of kb) expect(Buffer.byteLength(b.callback_data)).toBeLessThan(64);
    expect(fake.calls[1].json!.chat_id).toBe(OWNER);
    const pending = JSON.parse(readFileSync(path.join(state, "pending.json"), "utf8"));
    expect(pending[sent.id]).toMatchObject({ slug: SLUG, lang: "ko", hash: req.hash, packHash: req.packHash, messageId: sent.messageId });
    expect(pending[sent.id].createdAt).toBe(NOW);
    expect(pending[sent.id].mac).toBe(macOf(sent.id, pending[sent.id]));

    // the owner presses 승인; a stranger presses it too
    fake.queue.push({ update_id: 900, callback_query: { ...cq(`a:${sent.id}`, 999, sent.messageId), id: "cb-stranger" } });
    fake.queue.push({ update_id: 901, callback_query: { ...cq(`a:${sent.id}`, Number(OWNER), sent.messageId), id: "cb-owner" } });
    fake.queue.push({ update_id: 902, message: { message_id: 3, from: { id: Number(OWNER) }, chat: { id: Number(OWNER) }, text: "hello" } });
    const logs: string[] = [];
    const { loadSigner } = await config();
    const signer = loadSigner(SIGN_ENV(keyFile), root)!;
    expect(signer).toBeTruthy();
    const { pollOnce } = await runLib();
    const deps = { client, allowId: OWNER, stateDir: state, signer, root, macKey: MAC_KEY, today: () => T, nowIso: () => "2026-12-31T04:00:00.000Z", log: (m: string) => logs.push(m), pollTimeout: 0 };
    fake.calls.length = 0;
    await pollOnce(deps);
    const evs = events(root);
    const approved = evs.filter((e) => e.event === "approved");
    expect(approved).toHaveLength(1);
    expect(approved[0]).toMatchObject({ by: "featured2", asOf: T, expires: "2027-03-31", hash: req.hash, packHash: req.packHash, ref: "telegram", sigAlg: "ed25519" });
    expect(approved[0].note).toBe(`from#${createHash("sha256").update(OWNER).digest("hex").slice(0, 8)} message_id=${sent.messageId}`);
    // the raw Telegram id is in neither the ledger file nor the logs
    expect(readFileSync(ledgerFile(root), "utf8")).not.toContain(OWNER);
    expect(logs.join("\n")).not.toContain(OWNER);
    expect(s.verifyEvent(approved[0], keys.publicKeyPem)).toBe(true);
    expect(approved[0].prev).toBe(""); // the first signed line of the file
    // the stranger got nothing: one answer only, for the owner's press
    const answers = fake.calls.filter((c) => c.method === "answerCallbackQuery");
    expect(answers.map((a) => a.json!.callback_query_id)).toEqual(["cb-owner"]);
    const edit = fake.calls.find((c) => c.method === "editMessageText")!;
    expect(edit.json).toMatchObject({ chat_id: OWNER, message_id: sent.messageId, reply_markup: { inline_keyboard: [] } });
    expect(String(edit.json!.text)).toContain("승인됨");
    expect(fake.calls.filter((c) => c.method === "sendMessage")).toHaveLength(1); // the receipt, nothing for "hello"
    expect(logs).toContain("ignored non-owner callback");
    expect(logs.join("\n")).not.toContain("999");
    expect(JSON.parse(readFileSync(path.join(state, "offset.json"), "utf8")).offset).toBe(903);
    expect(JSON.parse(readFileSync(path.join(state, "pending.json"), "utf8"))[sent.id].decided).toMatchObject({ action: "approved" });
    // the gate publishes it in required mode (CONTENT_REQUIRE_SIG=1 + APPROVER_KEY_FPR pin)
    const g = await import("../lib/content/gate.ts");
    const run = g.evaluateAll(T);
    expect(run.signatures).toMatchObject({ required: true, key: "ok" });
    expect(run.results.find((r) => r.entry.lang === "ko")!.result).toMatchObject({ state: "published", blockers: [] });

    // the same button again: "이미 처리되었습니다", the ledger unchanged
    fake.calls.length = 0;
    fake.queue.push({ update_id: 903, callback_query: { ...cq(`a:${sent.id}`, Number(OWNER), sent.messageId), id: "cb-again" } });
    await pollOnce(deps);
    expect(events(root)).toHaveLength(evs.length);
    expect(fake.calls.find((c) => c.method === "answerCallbackQuery")!.json).toMatchObject({ callback_query_id: "cb-again", text: "이미 처리되었습니다" });
    expect(logs.join("\n")).not.toContain(TOKEN);
  });
  test("a correction press writes a signed corrections event that un-publishes nothing else and verifies", async () => {
    const { root, keys, keyFile, state, s } = await fixture();
    process.env.PACK_DIR = tmp("packs-");
    const fake = await fakeTelegram();
    const client = (await tg()).createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    const { prepareSend, performSend } = await sendLib();
    const prep = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    if (!prep.ok) throw new Error(prep.reason);
    const req = { hash: prep.plan.hash, packHash: prep.plan.packHash };
    const sent = await performSend(prep.plan, client, state, { now: new Date(NOW), macKey: MAC_KEY });
    fake.queue.push({ update_id: 5, callback_query: cq(`c:${sent.id}`, Number(OWNER), sent.messageId) });
    const signer = (await config()).loadSigner(SIGN_ENV(keyFile), root)!;
    await (await runLib()).pollOnce({ client, allowId: OWNER, stateDir: state, signer, root, macKey: MAC_KEY, today: () => T, nowIso: () => NOW, log: () => {}, pollTimeout: 0 });
    const c = events(root).filter((e) => e.event === "corrections");
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ hash: req.hash, packHash: req.packHash, by: "featured2", sigAlg: "ed25519" });
    expect(s.verifyEvent(c[0], keys.publicKeyPem)).toBe(true);
    expect(s.signingString(c[0])).toMatch(/^mustip-decision-v2\ncorrections\n/);
    expect(c[0].note).toMatch(/^from#[0-9a-f]{8} message_id=\d+$/);
    expect(readFileSync(ledgerFile(root), "utf8")).not.toContain(OWNER);
  });

  // ---- signer (approve CLI and the bot) ---------------------------------------------------------
  test("loadSigner: none without MUSTIP_APPROVER_KEY; refuses garbage and a key that is not approver.pub's; never echoes the key", async () => {
    const { root, keyFile, keys, s } = await fixture();
    const { loadSigner } = await config();
    expect(loadSigner({}, root)).toBeNull();
    const sg = loadSigner(SIGN_ENV(keyFile), root)!;
    expect(sg.fingerprint).toBe(s.fingerprint(keys.publicKeyPem));
    const garbage = path.join(tmp("g-"), "bad.key");
    writeFileSync(garbage, "-----BEGIN PRIVATE KEY-----\nSECRETSECRETSECRET\n-----END PRIVATE KEY-----\n");
    let msg = "";
    try { loadSigner(SIGN_ENV(garbage), root); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("MUSTIP_APPROVER_KEY");
    expect(msg).not.toContain("SECRETSECRET");
    const other = path.join(tmp("o-"), "other.key");
    writeFileSync(other, s.generateKeyPair().privateKeyPem);
    expect(() => loadSigner(SIGN_ENV(other), root)).toThrow(/approver\.pub/);
    expect(() => loadSigner(SIGN_ENV(path.join(tmpdir(), "no-such-key-xyz.key")), root)).toThrow(/MUSTIP_APPROVER_KEY/);
  });
  test("approve signs when MUSTIP_APPROVER_KEY is set and refuses in required mode without it", async () => {
    const { root, keyFile, keys, s } = await fixture();
    const { approvalSigner } = await import("../scripts/content/cli-lib.ts");
    expect(() => approvalSigner({}, root, true)).toThrow(/MUSTIP_APPROVER_KEY/);
    expect(approvalSigner({}, root, false)).toBeNull();
    const sg = approvalSigner(SIGN_ENV(keyFile), root, true)!;
    const ev: LedgerEvent = { at: NOW, event: "approved", slug: SLUG, lang: "ko", hash: "a".repeat(64), packHash: "b".repeat(64), asOf: T, expires: addMonths(T, 6), by: "featured2", ref: "cli", prev: "" };
    expect(s.verifyEvent(s.signEvent(ev, sg.key), keys.publicKeyPem)).toBe(true);
  });
  test("request uses the signature-aware approval check: an unsigned approval is not live in required mode", async () => {
    const s = await sign();
    const keys = s.generateKeyPair();
    const root = tmp("req-");
    cpSync(FIX, root, { recursive: true });
    writeFileSync(path.join(root, "approver.pub"), keys.publicKeyPem);
    const env = { CONTENT_DIR: root, PACK_DIR: path.join(root, "packs"), CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: s.fingerprint(keys.publicKeyPem) };
    // local mode: the unsigned fixture approval is live, so request refuses
    expect(node("scripts/content/cli.ts", ["request", SLUG, "--lang", "ko", "--no-pdf"], { ...env, CONTENT_REQUIRE_SIG: undefined, APPROVER_KEY_FPR: undefined }).status).toBe(2);
    const before = events(root).length;
    const r = node("scripts/content/cli.ts", ["request", SLUG, "--lang", "ko", "--no-pdf"], env);
    expect(r.status, r.stderr).toBe(0);
    expect(events(root)).toHaveLength(before + 1);
    // signed approval of the new request: request refuses again (it is live)
    const evs = events(root);
    const last = evs[evs.length - 1];
    const ap = s.signEvent({ ...last, at: "2026-12-31T23:00:00.000Z", event: "approved" as const, by: "featured2", asOf: last.asOf, expires: addMonths(last.asOf, 6), ref: "cli", prev: "" }, keys.privateKeyPem);
    appendFileSync(ledgerFile(root), JSON.stringify(ap) + "\n");
    expect(node("scripts/content/cli.ts", ["request", SLUG, "--lang", "ko", "--no-pdf"], env).status).toBe(2);
  });
  test("content send needs a terminal and never reaches Telegram from a pipe", async () => {
    const { root, state } = await fixture();
    await request(root);
    const fake = await fakeTelegram();
    const r = node("scripts/content/cli.ts", ["send", SLUG, "--lang", "ko"], {
      CONTENT_DIR: root, MUSTIP_APPROVER_BOT_TOKEN: TOKEN, MUSTIP_APPROVER_ALLOW: OWNER, MUSTIP_APPROVER_STATE: state, MUSTIP_TELEGRAM_BASE: fake.baseUrl,
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toContain("terminal");
    expect(r.stderr + r.stdout).not.toContain("FAKEtoken");
    expect(fake.calls).toHaveLength(0);
  });

  // ---- approver:run ------------------------------------------------------------------------------
  test("approver:run refuses to start without a token, a numeric allowlist or a key", async () => {
    const { keyFile, state, root } = await fixture();
    const base = { CONTENT_DIR: root, MUSTIP_APPROVER_STATE: state, MUSTIP_TELEGRAM_BASE: "http://127.0.0.1:9" };
    const noTok = node("scripts/approver/run.ts", [], { ...base, MUSTIP_APPROVER_ALLOW: OWNER, MUSTIP_APPROVER_KEY: keyFile });
    expect(noTok.status).not.toBe(0);
    expect(noTok.stderr).toContain("MUSTIP_APPROVER_BOT_TOKEN");
    const badAllow = node("scripts/approver/run.ts", [], { ...base, MUSTIP_APPROVER_BOT_TOKEN: TOKEN, MUSTIP_APPROVER_ALLOW: "owner", MUSTIP_APPROVER_KEY: keyFile });
    expect(badAllow.status).not.toBe(0);
    expect(badAllow.stderr).toContain("MUSTIP_APPROVER_ALLOW");
    const noKey = node("scripts/approver/run.ts", [], { ...base, MUSTIP_APPROVER_BOT_TOKEN: TOKEN, MUSTIP_APPROVER_ALLOW: OWNER });
    expect(noKey.status).not.toBe(0);
    expect(noKey.stderr).toContain("MUSTIP_APPROVER_KEY");
    for (const r of [noTok, badAllow, noKey]) expect(r.stdout + r.stderr).not.toContain("FAKEtoken");
  });
  test("approver:run against a failing API logs without the token and keeps polling", async () => {
    const { keyFile, state, root } = await fixture();
    const fake = await fakeTelegram({ fail: "getUpdates", echoToken: true });
    const { spawn } = await import("node:child_process");
    // NODE_ENV=test: the only mode in which MUSTIP_TELEGRAM_BASE is honoured (Wave D M1); never the real API
    const env: Record<string, string | undefined> = {
      ...process.env, NODE_ENV: "test", CONTENT_DIR: root, MUSTIP_APPROVER_STATE: state, MUSTIP_TELEGRAM_BASE: fake.baseUrl,
      MUSTIP_APPROVER_BOT_TOKEN: TOKEN, MUSTIP_APPROVER_ALLOW: OWNER, MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2",
    };
    delete env.VERCEL;
    delete env.NODE_OPTIONS;
    const child = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/approver/run.ts"], { env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
    let out = "";
    child.stdout.on("data", (d) => { out += String(d); });
    child.stderr.on("data", (d) => { out += String(d); });
    const t0 = Date.now();
    while (fake.calls.filter((c) => c.method === "getUpdates").length < 2 && Date.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 100));
    child.kill();
    await new Promise((r) => child.once("exit", r));
    expect(fake.calls.filter((c) => c.method === "getUpdates").length).toBeGreaterThanOrEqual(2);
    expect(out).toContain("401");
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain("FAKEtoken");
    expect(out).not.toContain("PRIVATE KEY");
  });

  // ---- keygen --------------------------------------------------------------------------------------
  test("keygen writes approver.pub and the private key outside the repo, prints only the fingerprint, refuses to overwrite", async () => {
    const s = await sign();
    const root = tmp("kg-");
    const out = path.join(tmp("kgout-"), "sub", "approver.key");
    const r = node("scripts/approver/keygen.ts", ["--out", out], { CONTENT_DIR: root });
    expect(r.status, r.stderr).toBe(0);
    const pub = readFileSync(path.join(root, "approver.pub"), "utf8");
    const priv = readFileSync(out, "utf8");
    expect(priv).toContain("PRIVATE KEY");
    const fpr = s.fingerprint(pub);
    expect(r.stdout).toContain(fpr);
    expect(r.stdout).toContain("APPROVER_KEY_FPR");
    const all = r.stdout + r.stderr;
    expect(all).not.toContain("PRIVATE KEY");
    for (const line of priv.split(/\r?\n/).filter((l) => l && !l.startsWith("-----"))) expect(all).not.toContain(line);
    // the pair matches
    const ev = { at: NOW, event: "approved" as const, slug: SLUG, lang: "ko" as const, hash: "a".repeat(64), packHash: "b".repeat(64), asOf: T, expires: addMonths(T, 6), by: "featured2", prev: "" };
    expect(s.verifyEvent(s.signEvent(ev, priv), pub)).toBe(true);
    // a second run refuses and changes nothing
    const again = node("scripts/approver/keygen.ts", ["--out", out], { CONTENT_DIR: root });
    expect(again.status).not.toBe(0);
    expect(readFileSync(out, "utf8")).toBe(priv);
    expect(readFileSync(path.join(root, "approver.pub"), "utf8")).toBe(pub);
    // a new key path but the existing approver.pub: refuses, writes no key
    const out2 = path.join(tmp("kgout2-"), "approver.key");
    expect(node("scripts/approver/keygen.ts", ["--out", out2], { CONTENT_DIR: root }).status).not.toBe(0);
    expect(existsSync(out2)).toBe(false);
  });
  test("keygen refuses a private key path inside the repository and defaults to the state folder", async () => {
    const root = tmp("kg2-");
    const inRepo = path.resolve("e2e", "approver-test-should-not-exist.key");
    const r = node("scripts/approver/keygen.ts", ["--out", inRepo], { CONTENT_DIR: root });
    expect(r.status).not.toBe(0);
    expect(existsSync(inRepo)).toBe(false);
    expect(existsSync(path.join(root, "approver.pub"))).toBe(false);
    const rel = node("scripts/approver/keygen.ts", ["--out", "approver.key"], { CONTENT_DIR: root });
    expect(rel.status).not.toBe(0);
    expect(existsSync(path.resolve("approver.key"))).toBe(false);
    const state = tmp("kgstate-");
    const d = node("scripts/approver/keygen.ts", [], { CONTENT_DIR: root, MUSTIP_APPROVER_STATE: state });
    expect(d.status, d.stderr).toBe(0);
    expect(existsSync(path.join(state, "approver.key"))).toBe(true);
    expect(existsSync(path.join(root, "approver.pub"))).toBe(true);
  });
});

test.describe("ops", () => {
  const SECRET_PATH = "/v1/integrations/deploy/prj_SECRET123/TOKEN456";
  const dirs: string[] = [];
  const servers: import("node:http").Server[] = [];
  test.afterEach(async () => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  });
  const tmp = (p: string) => { const d = mkdtempSync(path.join(tmpdir(), p)); dirs.push(d); return d; };
  /** A local server answering with the given statuses in turn (the last repeats); "hang" never answers. */
  const serve = async (statuses: (number | "hang")[]) => {
    const { createServer } = await import("node:http");
    const state = { count: 0, methods: [] as string[], bodies: [] as number[], paths: [] as string[] };
    const srv = createServer((req, res) => {
      const i = Math.min(state.count++, statuses.length - 1);
      state.methods.push(req.method ?? "");
      state.paths.push(req.url ?? "");
      let n = 0;
      req.on("data", (c) => { n += c.length; });
      req.on("end", () => {
        state.bodies.push(n);
        const s = statuses[i];
        if (s === "hang") return;
        res.statusCode = s;
        res.end("{}");
      });
    });
    servers.push(srv);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as import("node:net").AddressInfo).port;
    return { state, url: `http://127.0.0.1:${port}${SECRET_PATH}?token=Q7`, port };
  };
  const trig = (args: string[], extra: Record<string, string | undefined>) => {
    const env: Record<string, string | undefined> = { ...process.env, PW_UNIT: "1", MUSTIP_HOOK_BACKOFF_MS: "20,20", ...extra };
    delete env.NODE_ENV;
    if (!("VERCEL_DEPLOY_HOOK_URL" in extra)) delete env.VERCEL_DEPLOY_HOOK_URL;
    if (!("MUSTIP_HOOK_FILE" in extra)) delete env.MUSTIP_HOOK_FILE;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/ops/trigger-rebuild.ts", ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve("."), timeout: 60_000 });
  };
  /** run asynchronously (the local server lives in this process, so a blocking spawnSync would hang it) */
  const trigAsync = async (args: string[], extra: Record<string, string | undefined>) => {
    const { spawn } = await import("node:child_process");
    const env: Record<string, string | undefined> = { ...process.env, PW_UNIT: "1", MUSTIP_HOOK_BACKOFF_MS: "20,20", ...extra };
    delete env.NODE_ENV;
    if (!("VERCEL_DEPLOY_HOOK_URL" in extra)) delete env.VERCEL_DEPLOY_HOOK_URL;
    if (!("MUSTIP_HOOK_FILE" in extra)) delete env.MUSTIP_HOOK_FILE;
    return await new Promise<{ status: number | null; stdout: string; stderr: string; log: string }>((resolve) => {
      const p = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/ops/trigger-rebuild.ts", ...args], { env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
      let stdout = "", stderr = "";
      p.stdout.on("data", (c) => (stdout += c));
      p.stderr.on("data", (c) => (stderr += c));
      p.on("close", (status) => {
        const f = path.join(extra.MUSTIP_LOG_DIR ?? "", "rebuild.log");
        resolve({ status, stdout, stderr, log: extra.MUSTIP_LOG_DIR && existsSync(f) ? readFileSync(f, "utf8") : "" });
      });
    });
  };
  const noLeak = (r: { stdout: string; stderr: string; log: string }) => {
    for (const s of [r.stdout, r.stderr, r.log]) {
      for (const bad of ["SECRET123", "TOKEN456", "/v1/", "Q7", "token=", "http://127.0.0.1:"]) expect(s).not.toContain(bad);
    }
  };

  test("200: exit 0, prints only the host, logs a line, no secret anywhere", async () => {
    const s = await serve([200]);
    const logDir = tmp("oplog-");
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_LOG_DIR: logDir });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("rebuild requested (host 127.0.0.1)");
    expect(s.state.count).toBe(1);
    expect(s.state.methods).toEqual(["POST"]);
    expect(s.state.bodies).toEqual([0]);
    expect(r.log.trim().split("\n")).toHaveLength(1);
    expect(r.log).toMatch(/^\d{4}-\d{2}-\d{2}T\S+ OK 200/);
    noLeak(r);
  });
  test("the hook URL may come from the first line of MUSTIP_HOOK_FILE", async () => {
    const s = await serve([204]);
    const d = tmp("ophook-");
    writeFileSync(path.join(d, "hook.url"), `${s.url}\r\nsecond line ignored\r\n`);
    const r = await trigAsync([], { MUSTIP_HOOK_FILE: path.join(d, "hook.url"), MUSTIP_LOG_DIR: d });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("rebuild requested (host 127.0.0.1)");
    noLeak(r);
  });
  test("500 twice then 200: retried, exit 0", async () => {
    const s = await serve([500, 500, 200]);
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(0);
    expect(s.state.count).toBe(3);
    noLeak(r);
  });
  test("always 500: three attempts, exit 1 with the status code and no secret", async () => {
    const s = await serve([500]);
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(1);
    expect(s.state.count).toBe(3);
    expect(r.stderr).toContain("HTTP 500");
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
    expect(r.log).toContain("FAIL");
    noLeak(r);
  });
  test("a 4xx is not retried and fails", async () => {
    const s = await serve([404]);
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(1);
    expect(s.state.count).toBe(1);
    expect(r.stderr).toContain("HTTP 404");
    noLeak(r);
  });
  test("a hanging server: timeout, retries, exit 1", async () => {
    const s = await serve(["hang"]);
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_HOOK_TIMEOUT_MS: "300", MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("timeout");
    expect(s.state.count).toBe(3);
    noLeak(r);
  });
  test("connection refused: exit 1, no secret", async () => {
    const s = await serve([200]);
    const url = s.url;
    const srv = servers.pop()!;
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
    const r = await trigAsync([], { VERCEL_DEPLOY_HOOK_URL: url, MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("rebuild failed: network error");
    noLeak(r);
  });
  test("--dry-run sends no request and prints only the host", async () => {
    const s = await serve([200]);
    const r = await trigAsync(["--dry-run"], { VERCEL_DEPLOY_HOOK_URL: s.url, MUSTIP_LOG_DIR: tmp("oplog-") });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("would POST to host 127.0.0.1");
    expect(s.state.count).toBe(0);
    noLeak(r);
  });
  test("a non-https remote URL is refused (and not printed); http on 127.0.0.1 needs PW_UNIT or NODE_ENV=test", () => {
    const logDir = tmp("oplog-");
    const r = trig([], { VERCEL_DEPLOY_HOOK_URL: `http://example.com${SECRET_PATH}`, MUSTIP_LOG_DIR: logDir });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("must be https");
    noLeak({ stdout: r.stdout, stderr: r.stderr, log: readFileSync(path.join(logDir, "rebuild.log"), "utf8") });
    const local = trig([], { VERCEL_DEPLOY_HOOK_URL: `http://127.0.0.1:9${SECRET_PATH}`, PW_UNIT: "", MUSTIP_LOG_DIR: logDir });
    expect(local.status).toBe(1);
    expect(local.stderr).toContain("must be https");
    const dry = trig(["--dry-run"], { VERCEL_DEPLOY_HOOK_URL: `https://api.vercel.com${SECRET_PATH}?x=1`, MUSTIP_LOG_DIR: logDir });
    expect(dry.status).toBe(0);
    expect(dry.stdout.trim()).toBe("would POST to host api.vercel.com");
    noLeak({ stdout: dry.stdout, stderr: dry.stderr, log: "" });
  });
  test("missing configuration, an unreadable file and a garbage URL: clear message, exit 1", () => {
    const logDir = tmp("oplog-");
    const none = trig([], { MUSTIP_LOG_DIR: logDir });
    expect(none.status).toBe(1);
    expect(none.stderr).toContain("MUSTIP_HOOK_FILE");
    const nofile = trig([], { MUSTIP_HOOK_FILE: path.join(logDir, "nope.url"), MUSTIP_LOG_DIR: logDir });
    expect(nofile.status).toBe(1);
    expect(nofile.stderr).toContain("cannot be read");
    expect(nofile.stderr).not.toContain("nope.url");
    const bad = trig([], { VERCEL_DEPLOY_HOOK_URL: "not a url TOKEN456", MUSTIP_LOG_DIR: logDir });
    expect(bad.status).toBe(1);
    expect(bad.stderr).not.toContain("TOKEN456");
  });

  // ---- register-rebuild-task.ps1 ----------------------------------------------------------------
  test("register-rebuild-task.ps1 parses and its -WhatIf changes nothing", () => {
    test.skip(process.platform !== "win32", "PowerShell parser check runs on Windows only");
    const file = path.resolve("scripts/ops/register-rebuild-task.ps1");
    const parse = spawnSync("powershell", ["-NoProfile", "-Command",
      `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile($env:PS1_FILE,[ref]$t,[ref]$e);if($e.Count){$e|%{$_.Message};exit 1}else{'ok'}`],
      { encoding: "utf8", env: { ...process.env, PS1_FILE: file } });
    expect(parse.status, parse.stdout + parse.stderr).toBe(0);
    const src = readFileSync(file, "utf8");
    for (const must of ["mustip-daily-rebuild", "06:10", "-StartWhenAvailable", "IgnoreNew", "-Hidden", "-Unregister", "-Force", "Interactive"]) expect(src).toContain(must);
    expect(src).not.toMatch(/Get-Content|hook\.url/);
    const what = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, "-WhatIf"], { encoding: "utf8" });
    expect(what.status, what.stderr).toBe(0);
    expect(what.stdout).toContain("nothing was registered");
    const bare = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], { encoding: "utf8" });
    expect(bare.status).toBe(0);
    expect(bare.stdout).toContain("Nothing changed");
  });

  // ---- due.ts and digest.ts ---------------------------------------------------------------------
  const TODAY = "2026-12-31";
  test("dueItems: levels, overdue, ordering and the nearest item", async () => {
    const { dueItems, daysBetween, levelOf } = await import("../lib/content/due.ts");
    expect(daysBetween("2026-12-31", "2027-01-05")).toBe(5);
    expect(daysBetween("2026-12-31", "2026-12-30")).toBe(-1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect([-1, 0, 7, 8, 14, 15, 30, 31].map(levelOf)).toEqual(["overdue", "d7", "d7", "d14", "d14", "d30", "d30", "none"]);
    const rows = dueItems([
      { file: "b/ko.md", state: "published", reviewDue: "2027-01-05", approvalExpires: "2027-01-20", facts: [{ id: "f1" }] },
      { file: "a/ko.md", state: "published", reviewDue: "2027-06-30", approvalExpires: "2027-06-30", facts: [{ id: "f1", effectiveUntil: "2026-12-30" }, { id: "f2", effectiveUntil: "2027-03-01" }] },
      { file: "c/ko.md", state: "published", facts: [] },
    ], TODAY);
    expect(rows.map((r) => r.file)).toEqual(["a/ko.md", "b/ko.md", "c/ko.md"]);
    expect(rows[0].nearest).toMatchObject({ kind: "factUntil", days: -1, level: "overdue", date: "2026-12-30" });
    expect(rows[1].nearest).toMatchObject({ kind: "reviewDue", days: 5, level: "d7" });
    expect(rows[1].items.map((i) => [i.kind, i.days, i.level])).toEqual([["reviewDue", 5, "d7"], ["approvalExpires", 20, "d30"]]);
    expect(rows[2].nearest).toBeNull();
    expect(dueItems([], TODAY)).toEqual([]);
  });

  const FIX = path.resolve("e2e/fixtures/content");
  const digest = (args: string[], env: Record<string, string | undefined>) => {
    const e: Record<string, string | undefined> = { ...process.env, ...env };
    delete e.NODE_ENV; delete e.VERCEL; delete e.CONTENT_HOLD;
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/content/digest.ts", ...args], { encoding: "utf8", env: e as NodeJS.ProcessEnv, cwd: path.resolve(".") });
  };
  test("digest on the fixture: published guides with their nearest dates, marks and the next-expiry line", () => {
    // fixture reviewDue and approval expiry are 2027-06-30: from 2027-06-25 they are 5 days away
    const r = digest([], { CONTENT_DIR: FIX, CONTENT_TODAY: "2027-06-25" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("sample-fixture/ko.md");
    expect(r.stdout).toContain("검토 기한 2027-06-30 (5일 남음)  [7일 이내]");
    expect(r.stdout).toContain("승인 만료 2027-06-30");
    expect(r.stdout).toContain("다음 만료까지 5일");
    const j = digest(["--json"], { CONTENT_DIR: FIX, CONTENT_TODAY: "2027-06-25" });
    expect(j.status).toBe(0);
    const rows = JSON.parse(j.stdout) as { file: string; state: string; nearest: { days: number; level: string } | null }[];
    expect(rows.length).toBeGreaterThan(0);
    const pubRows = rows.filter((x) => x.state === "published");
    expect(pubRows.length).toBeGreaterThan(0);
    expect(pubRows.every((x) => x.nearest?.days === 5 && x.nearest.level === "d7")).toBe(true);
    // far from every date: listed without a mark
    const far = digest([], { CONTENT_DIR: FIX, CONTENT_TODAY: "2026-12-31" });
    expect(far.stdout).toContain("다음 만료까지 181일");
    expect(far.stdout).not.toContain("[");
  });
  test("digest: a temp copy without published guides says so and lists the drafts", () => {
    const d = tmp("digest-");
    cpSync(FIX, d, { recursive: true });
    rmSync(path.join(d, "reviews"), { recursive: true, force: true }); // no approvals: status published but not public
    // turn the files into drafts
    for (const lang of ["ko", "en", "ja", "zh"]) {
      const f = path.join(d, "guides", "sample-fixture", `${lang}.md`);
      writeFileSync(f, readFileSync(f, "utf8").replace(/^status: published$/m, "status: draft"));
    }
    const r = digest([], { CONTENT_DIR: d, CONTENT_TODAY: TODAY });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("공개된 글이 없습니다");
    expect(r.stdout).toContain("초안");
    expect(r.stdout).toContain("sample-fixture/ko.md");
    expect(r.stdout).not.toContain("다음 만료까지");
    expect(JSON.parse(digest(["--json"], { CONTENT_DIR: d, CONTENT_TODAY: TODAY }).stdout).every((x: { state: string }) => x.state === "draft")).toBe(true);
  });
  test("digest: a malformed guide exits 1", () => {
    const d = tmp("digest-");
    cpSync(FIX, d, { recursive: true });
    writeFileSync(path.join(d, "guides", "sample-fixture", "ko.md"), "no frontmatter here\n");
    const r = digest([], { CONTENT_DIR: d, CONTENT_TODAY: TODAY });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("MALFORMED");
  });
});

// ---- Wave D: fixes after the red-team of the signing, approver and rebuild layer ----------------
// Each test turns a red-team repro (scratchpad reviewW/t1..t5) into a permanent case. Throwaway keys in
// temp folders, a fake Telegram on 127.0.0.1, no real network, no real key or token.
test.describe("wave D", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const SLUG = "sample-fixture";
  const OWNER = "5550001234";
  const TOKEN = "7000000001:FAKEtokenDoNotLeak_ZQXJ8842abcdEFGH";
  const NOW = "2026-12-31T03:00:00.000Z";
  const ENV_KEYS = [
    "CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "NEXT_PUBLIC_SITE_URL", "CONTENT_REQUIRE_SIG", "APPROVER_KEY_FPR", "PACK_DIR",
    "MUSTIP_APPROVER_BOT_TOKEN", "MUSTIP_APPROVER_BOT_TOKEN_FILE", "MUSTIP_APPROVER_ALLOW", "MUSTIP_APPROVER_KEY", "MUSTIP_APPROVER_STATE",
    "MUSTIP_APPROVER_ALIAS", "MUSTIP_TELEGRAM_BASE",
  ] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  const closers: (() => Promise<void>)[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    const env = process.env as Record<string, string | undefined>;
    for (const k of ENV_KEYS) delete env[k];
    process.env.CONTENT_DIR = FIX;
  });
  test.afterEach(async () => {
    for (const c of closers.splice(0)) await c();
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (p: string) => { const d = mkdtempSync(path.join(tmpdir(), p)); dirs.push(d); return d; };
  const sign = () => import("../lib/content/sign.ts");
  const ledgerLib = () => import("../lib/content/ledger.ts");
  const config = () => import("../scripts/approver/config.ts");
  const sendLib = () => import("../scripts/approver/send.ts");
  const handler = () => import("../scripts/approver/handler.ts");
  const tg = () => import("../scripts/approver/telegram.ts");
  const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const lines = (root: string) => (existsSync(ledgerFile(root)) ? readFileSync(ledgerFile(root), "utf8").split(/\r?\n/).filter(Boolean) : []);
  const setLines = (root: string, ls: string[]) => writeFileSync(ledgerFile(root), ls.length ? ls.join("\n") + "\n" : "");
  const hashOf = (lang: "ko" | "en" = "ko") => contentHash(loadGuides().entries.find((e) => e.slug === SLUG && e.lang === lang)!, loadGlossary().digest);
  const t = (n: number) => `2026-12-31T01:00:${String(n).padStart(2, "0")}.000Z`;
  type Keys = { publicKeyPem: string; privateKeyPem: string };

  /** A temp copy of the fixture with an EMPTY ledger and a fresh key in approver.pub, pinned; required mode unless told otherwise. */
  const fixture = async (o: { required?: boolean } = {}) => {
    const s = await sign();
    const keys = s.generateKeyPair();
    const root = tmp("wd-");
    cpSync(FIX, root, { recursive: true });
    writeFileSync(ledgerFile(root), "");
    writeFileSync(path.join(root, "approver.pub"), keys.publicKeyPem);
    const keyFile = path.join(tmp("wdkey-"), "approver.key");
    writeFileSync(keyFile, keys.privateKeyPem);
    process.env.CONTENT_DIR = root;
    if (o.required !== false) process.env.CONTENT_REQUIRE_SIG = "1";
    process.env.APPROVER_KEY_FPR = s.fingerprint(keys.publicKeyPem);
    return { root, keys, s, keyFile, state: tmp("wdstate-"), pin: s.fingerprint(keys.publicKeyPem) };
  };
  const reqEv = (n: number, o: Partial<LedgerEvent> = {}): LedgerEvent => ({ at: t(n), event: "requested", slug: SLUG, lang: "ko", hash: hashOf(), packHash: "b".repeat(64), asOf: T, by: "system", ref: "review-packs/p.pdf", ...o });
  const apEv = (n: number, o: Partial<LedgerEvent> = {}): LedgerEvent => ({ at: t(n), event: "approved", slug: SLUG, lang: "ko", hash: hashOf(), packHash: "b".repeat(64), asOf: T, expires: addMonths(T, 6), by: "featured2", ref: "telegram", ...o });
  const negEv = (event: "revoked" | "corrections" | "rejected", n: number, o: Partial<LedgerEvent> = {}): LedgerEvent => ({ at: t(n), event, slug: SLUG, lang: "ko", hash: hashOf(), asOf: T, by: "featured2", note: "wave D test", ...o });
  const signed = async (root: string, ev: LedgerEvent, keys: Keys) => {
    const s = await sign();
    return (await ledgerLib()).appendSignedEvent(root, ev, (e) => s.signEvent(e, keys.privateKeyPem));
  };
  const koState = async (lang: "ko" | "en" = "ko") => {
    const g = await import("../lib/content/gate.ts");
    return g.evaluateAll(T).results.find((r) => r.entry.slug === SLUG && r.entry.lang === lang)!.result;
  };
  /** Reset the ledger to: requested (unsigned) + approved (signed, first link of the chain). Returns the two lines. */
  const seed = async (root: string, keys: Keys) => {
    setLines(root, []);
    appendEvent(root, reqEv(1));
    await signed(root, apEv(2), keys);
    return lines(root);
  };
  const node = (script: string, args: string[], extra: Record<string, string | undefined> = {}, o: { cwd?: string; input?: string } = {}) => {
    const env: Record<string, string | undefined> = { ...process.env, PW_UNIT: "1" };
    delete env.NODE_ENV;
    delete env.VERCEL;
    delete env.NODE_OPTIONS;
    Object.assign(env, extra);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", path.resolve(script), ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: o.cwd ?? path.resolve("."), timeout: 60_000, input: o.input });
  };
  const check = (root: string, extra: Record<string, string | undefined> = {}, cwd?: string) => node("scripts/content/check.ts", [], { CONTENT_DIR: root, CONTENT_HOLD: undefined, ...extra }, { cwd });
  const fakeTelegram = async () => {
    const http = await import("node:http");
    const calls: { method: string; json?: Record<string, unknown>; raw: Buffer }[] = [];
    let mid = 500;
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const method = /^\/bot[^/]+\/(\w+)$/.exec(req.url ?? "")?.[1] ?? "?";
        const raw = Buffer.concat(chunks);
        let json: Record<string, unknown> | undefined;
        if (String(req.headers["content-type"]).includes("application/json")) { try { json = JSON.parse(raw.toString("utf8")); } catch { /* raw */ } }
        calls.push({ method, json, raw });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, result: method === "getUpdates" ? [] : method === "sendMessage" || method === "sendDocument" ? { message_id: mid++ } : true }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    closers.push(() => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }));
    return { baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, calls };
  };
  /** A stand-in PDF renderer: the "PDF" carries the sha256 of the html it was rendered from, and the html itself. */
  const fakePdf = async (html: string) => new TextEncoder().encode(`%PDF-1.4\n% html-sha256 ${sha(html)}\n${html}\n%%EOF\n`);

  // ---- C2: signing strings v2 with `prev`, canonical signatures ---------------------------------
  test("C2: signing strings are v2 and bind prev; an event without prev neither signs nor verifies; a non-canonical base64 signature is refused", async () => {
    const s = await sign();
    const k = s.generateKeyPair();
    const e: LedgerEvent = { at: NOW, event: "approved", slug: SLUG, lang: "ko", hash: "a".repeat(64), packHash: "b".repeat(64), asOf: T, expires: "2027-06-30", by: "featured2", prev: "" };
    expect(s.signingString(e)).toBe(`mustip-approval-v2\n${SLUG}\nko\n${"a".repeat(64)}\n${"b".repeat(64)}\nfeatured2\n${T}\n2027-06-30\n${NOW}\n`);
    expect(s.signingString({ ...e, event: "revoked", packHash: undefined, expires: undefined, prev: "c".repeat(64) })).toBe(`mustip-decision-v2\nrevoked\n${SLUG}\nko\n${"a".repeat(64)}\n\nfeatured2\n${T}\n\n${NOW}\n${"c".repeat(64)}`);
    const x = s.signEvent(e, k.privateKeyPem);
    expect(s.verifyEvent(x, k.publicKeyPem)).toBe(true);
    expect(s.verifyEvent({ ...x, prev: "c".repeat(64) }, k.publicKeyPem)).toBe(false);
    expect(s.verifyEvent({ ...x, prev: undefined }, k.publicKeyPem)).toBe(false);
    expect(() => s.signEvent({ ...e, prev: undefined }, k.privateKeyPem)).toThrow(/prev/);
    // t1: the same 64 bytes written with other unused trailing bits verified before; now refused
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const last = A.indexOf(x.sig![85]);
    const variant = x.sig!.slice(0, 85) + A[(last & ~0xf) | ((last & 0xf) ^ 1)] + "==";
    expect(Buffer.from(variant, "base64").equals(Buffer.from(x.sig!, "base64"))).toBe(true);
    expect(s.verifyEvent({ ...x, sig: variant }, k.publicKeyPem)).toBe(false);
  });

  test("C2: appendSignedEvent chains each signed line to the previous SIGNED line of the file (all languages); unsigned lines are not links", async () => {
    const { root, keys } = await fixture();
    const L = await ledgerLib();
    appendEvent(root, reqEv(1));
    const a = await signed(root, apEv(2), keys);
    expect(a.prev).toBe("");
    appendEvent(root, reqEv(3, { lang: "en", hash: hashOf("en") }));
    const b = await signed(root, apEv(4, { lang: "en", hash: hashOf("en") }), keys);
    const ls = lines(root);
    expect(b.prev).toBe(sha(ls[1]));
    const p = L.parseLedger(readFileSync(ledgerFile(root), "utf8"));
    expect(p.errors).toEqual([]);
    expect(p.chain).toBeNull();
    expect(p.duplicateSig).toBeNull();
    expect(L.lastSignedLineHash(readFileSync(ledgerFile(root), "utf8"))).toBe(sha(ls[3]));
    // CRLF line endings (git autocrlf) do not change the chain
    writeFileSync(ledgerFile(root), ls.join("\r\n") + "\r\n");
    expect(L.parseLedger(readFileSync(ledgerFile(root), "utf8")).chain).toBeNull();
    // two signed lines swapped: broken, and the reason names the line
    expect(L.parseLedger([ls[0], ls[3], ls[2], ls[1]].join("\n")).chain).toMatch(/^line 2: /);
    // the published state needs the chain in required mode: both languages publish here
    expect((await koState("ko")).state).toBe("published");
    expect((await koState("en")).state).toBe("published");
  });

  test("C2 (red-team t1): copied, moved, deleted or edited signed lines end in withdrawal in required mode", async () => {
    const { root, keys } = await fixture();
    const untrusted = async (label: string, re: RegExp) => {
      const r = await koState();
      expect(r.state, label).toBe("withdrawn");
      expect(r.blockers.join("\n"), label).toMatch(re);
    };
    let [, ap] = await seed(root, keys);
    expect((await koState()).state).toBe("published");

    // A: signed revoke, then the old signed approval copied after it
    await signed(root, negEv("revoked", 3), keys);
    expect((await koState()).state).toBe("in_review");
    appendFileSync(ledgerFile(root), ap + "\n");
    await untrusted("copy after a signed revoke", /untrusted ledger: line 4: duplicate signature \(the same signature as line 2\)/);

    // A2: unsigned revoke and a new unsigned request, then the copy
    [, ap] = await seed(root, keys);
    appendEvent(root, negEv("revoked", 3, { by: "system" }));
    appendEvent(root, reqEv(4));
    appendFileSync(ledgerFile(root), ap + "\n");
    await untrusted("copy after an unsigned revoke and request", /duplicate signature/);

    // B: the signed revoke deleted while a later signed line exists
    await seed(root, keys);
    await signed(root, negEv("revoked", 3), keys);
    appendEvent(root, reqEv(4));
    await signed(root, negEv("corrections", 5, { packHash: "b".repeat(64) }), keys);
    setLines(root, lines(root).filter((l) => !l.includes('"event":"revoked"')));
    await untrusted("revoked line deleted", /untrusted ledger: line \d+: .*chain/);

    // B2: the approval MOVED after the revoke (no duplicate left)
    [, ap] = await seed(root, keys);
    await signed(root, negEv("revoked", 3), keys);
    setLines(root, [lines(root)[0], lines(root)[2], ap]);
    await untrusted("approval moved after the revoke", /chain/);

    // C: supersession by a newer signed approval of another text, then the old approval copied
    [, ap] = await seed(root, keys);
    appendEvent(root, reqEv(3, { hash: "a".repeat(64) }));
    await signed(root, apEv(4, { hash: "a".repeat(64) }), keys);
    expect((await koState()).state).not.toBe("published");
    appendFileSync(ledgerFile(root), ap + "\n");
    await untrusted("copy after supersession", /duplicate signature/);

    // D: signed corrections, a new request, then the copy
    [, ap] = await seed(root, keys);
    await signed(root, negEv("corrections", 3, { packHash: "b".repeat(64) }), keys);
    appendEvent(root, reqEv(4));
    appendFileSync(ledgerFile(root), ap + "\n");
    await untrusted("copy after corrections", /duplicate signature/);

    // E: an earlier signed line edited (an unsigned field: note) breaks the link of the next signed line
    await seed(root, keys);
    appendEvent(root, negEv("revoked", 3, { by: "system" }));
    appendEvent(root, reqEv(4, { packHash: "c".repeat(64) }));
    await signed(root, apEv(5, { packHash: "c".repeat(64) }), keys);
    expect((await koState()).state).toBe("published");
    const ls = lines(root);
    ls[1] = ls[1].replace('"ref":"telegram"', '"ref":"telegram","note":"edited"');
    setLines(root, ls);
    await untrusted("earlier signed line edited", /chain/);
  });

  test("C2: request → approved → revoked → request → approved, all signed in one chain with unsigned lines between, publishes", async () => {
    const { root, keys } = await fixture();
    await seed(root, keys);
    await signed(root, negEv("revoked", 3), keys);
    appendEvent(root, reqEv(4, { lang: "en", hash: hashOf("en") })); // another language in the same file, unsigned
    appendEvent(root, reqEv(5, { packHash: "c".repeat(64) }));
    await signed(root, apEv(6, { packHash: "c".repeat(64) }), keys);
    expect(await koState()).toMatchObject({ state: "published", blockers: [] });
    const out = check(root, { CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: process.env.APPROVER_KEY_FPR });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toMatch(/PUBLISHED {2}sample-fixture\/ko\.md/);
    expect(out.stdout).not.toContain("LEDGER");
  });

  test("C2: local mode reports a broken chain without enforcing it; a duplicate signature is untrusted in every mode; content:check exits 0 (withdrawn, not malformed)", async () => {
    const { root, keys, pin } = await fixture({ required: false });
    const [rq, ap] = await seed(root, keys);
    await signed(root, negEv("revoked", 3), keys);
    const rv = lines(root)[2];
    setLines(root, [rq, rv, ap]); // reordered: chain broken
    appendEvent(root, reqEv(4, { packHash: "c".repeat(64) }));
    appendEvent(root, apEv(5, { packHash: "c".repeat(64) })); // unsigned approval: fine locally
    expect((await koState()).state).toBe("published");
    let out = check(root, { CONTENT_REQUIRE_SIG: undefined });
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/LEDGER {2}reviews\/sample-fixture\.jsonl {2}line 2: .*chain.*not enforced/);
    // required mode: the same ledger is untrusted, the page withdrawn, the build continues
    out = check(root, { CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin });
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/WITHDRAWN {2}sample-fixture\/ko\.md/);
    expect(out.stdout).toMatch(/LEDGER {2}reviews\/sample-fixture\.jsonl {2}line 2: /);
    // a duplicate signature withdraws even locally
    appendFileSync(ledgerFile(root), ap + "\n");
    expect((await koState()).state).toBe("withdrawn");
  });

  test("C2: removing the LAST signed line keeps a hash chain intact, so content:check (local, with git) requires each ledger to extend its committed version", async () => {
    const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-c", "user.name=wave-d", "-c", "user.email=wave-d@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });
    test.skip(git(".", "--version").status !== 0, "git not available");
    const { root, keys, pin } = await fixture();
    await seed(root, keys);
    await signed(root, negEv("revoked", 3), keys);
    expect(git(root, "init", "-q").status).toBe(0);
    expect(git(root, "add", "-A").status).toBe(0);
    expect(git(root, "commit", "-qm", "ledger").status).toBe(0);
    const env = { CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin };
    expect(check(root, env).status).toBe(0);
    const committed = readFileSync(ledgerFile(root), "utf8");
    // appending is fine
    appendEvent(root, reqEv(4));
    expect(check(root, env).status).toBe(0);
    // the attacker drops the trailing signed revoke: the chain cannot see it (documented residual). Wave E: with
    // CONTENT_DIR set (as here) the append-only check does not run at all; "wave E › E5" covers the real root.
    writeFileSync(ledgerFile(root), committed.split("\n").slice(0, 2).join("\n") + "\n");
    expect((await koState()).state).toBe("published");
    const out = check(root, env);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain("append-only");
  });

  test("C2: the owner's terminal revoke signs into the chain when MUSTIP_APPROVER_KEY and the alias are set (refusing NODE_OPTIONS then); without a key it stays unsigned", async () => {
    const { root, keys, keyFile, pin, s } = await fixture();
    await seed(root, keys);
    const env = { CONTENT_DIR: root, CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin, MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2" };
    // Wave E: an unusable key (here NODE_OPTIONS) falls back to an unsigned revoke with a warning
    const bad = node("scripts/content/cli.ts", ["revoke", SLUG, "--lang", "ko", "금액 오류 정정"], { ...env, NODE_OPTIONS: "--max-old-space-size=512" });
    expect(bad.status).toBe(0);
    expect(bad.stderr).toContain("NODE_OPTIONS");
    expect(JSON.parse(lines(root)[2]).sig).toBeUndefined();
    await seed(root, keys);
    const r = node("scripts/content/cli.ts", ["revoke", SLUG, "--lang", "ko", "금액 오류 정정"], env);
    expect(r.status, r.stderr).toBe(0);
    const ls = lines(root);
    const rv = JSON.parse(ls[2]) as LedgerEvent;
    expect(rv).toMatchObject({ event: "revoked", sigAlg: "ed25519", prev: sha(ls[1]), by: "featured2" });
    expect(s.verifyEvent(rv, keys.publicKeyPem)).toBe(true);
    expect((await ledgerLib()).parseLedger(readFileSync(ledgerFile(root), "utf8")).chain).toBeNull();
    expect(r.stdout + r.stderr).not.toContain("PRIVATE KEY");
    // no key: an unsigned revoke, still allowed and still withdrawing
    await seed(root, keys);
    const plain = node("scripts/content/cli.ts", ["revoke", SLUG, "--lang", "ko", "금액 오류 정정"], { CONTENT_DIR: root, CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin });
    expect(plain.status, plain.stderr).toBe(0);
    expect(JSON.parse(lines(root)[2]).sig).toBeUndefined();
    expect((await koState()).state).toBe("in_review");
  });

  // ---- C1: send builds, records and sends ONE pack -----------------------------------------------
  test("C1 (red-team t3 C): content:send renders the PDF from the CURRENT text it hashes, records `requested` with that packHash, and never sends a pre-made file", async () => {
    const { root, state } = await fixture();
    const packs = tmp("packs-");
    process.env.PACK_DIR = packs;
    const ko = path.join(root, "guides", SLUG, "ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8").replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. EVIL-UNREVIEWED-SENTENCE."));
    // a benign pack made earlier sits exactly where the old send looked for it, with a matching request
    writeFileSync(path.join(packs, `${SLUG}-ko-${T}.pdf`), "%PDF-1.4 BENIGN text the attorney reads");
    writeFileSync(path.join(packs, `${SLUG}-ko-${T}.html`), "<html>BENIGN</html>");
    appendEvent(root, reqEv(1, { packHash: sha("<html>BENIGN</html>"), ref: `review-packs/${SLUG}-ko-${T}.pdf` }));
    const fake = await fakeTelegram();
    const client = (await tg()).createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    const { prepareSend, performSend } = await sendLib();
    const { pendingMacKey } = await config();
    const prep = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(prep.ok, prep.ok ? "" : prep.reason).toBe(true);
    if (!prep.ok) return;
    const plan = prep.plan;
    expect(plan.packHash).toBe(sha(plan.html));
    expect(plan.html).toContain("EVIL-UNREVIEWED-SENTENCE");
    // the files on disk are the bytes that were hashed and rendered
    expect(sha(readFileSync(path.join(packs, `${SLUG}-ko-${T}.html`), "utf8"))).toBe(plan.packHash);
    expect(readFileSync(path.join(packs, `${SLUG}-ko-${T}.pdf`), "utf8")).toContain(`html-sha256 ${plan.packHash}`);
    expect(lines(root)).toHaveLength(1); // nothing recorded before the owner's yes
    const sent = await performSend(plan, client, state, { now: new Date(NOW), macKey: pendingMacKey(TOKEN), root });
    const req = JSON.parse(lines(root).at(-1)!) as LedgerEvent;
    expect(req).toMatchObject({ event: "requested", by: "system", hash: hashOf(), packHash: plan.packHash, ref: `review-packs/${SLUG}-ko-${T}.pdf`, asOf: T });
    const doc = fake.calls.find((c) => c.method === "sendDocument")!.raw.toString("utf8");
    expect(doc).toContain(`html-sha256 ${plan.packHash}`);
    expect(doc).toContain("EVIL-UNREVIEWED-SENTENCE");
    expect(doc).not.toContain("BENIGN");
    const msg = String(fake.calls.find((c) => c.method === "sendMessage")!.json!.text);
    expect(msg).toContain(hashOf()); // the full 64-character content hash
    expect(msg).toContain(approvalCode(hashOf()));
    expect(sent.id).toMatch(/^[A-Z2-7]{8}$/);
    const pending = JSON.parse(readFileSync(path.join(state, "pending.json"), "utf8"))[sent.id];
    expect(pending).toMatchObject({ hash: hashOf(), packHash: plan.packHash });
    expect(pending.mac).toMatch(/^[0-9a-f]{64}$/);
  });

  test("C1: send refuses a live (approved) text, a damaged ledger and a renderer that returns no PDF; performSend refuses a changed plan or text", async () => {
    const { root, keys, state } = await fixture();
    process.env.PACK_DIR = tmp("packs-");
    const { prepareSend, performSend } = await sendLib();
    const { pendingMacKey } = await config();
    await seed(root, keys);
    let r = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("공개 중");
    writeFileSync(ledgerFile(root), "garbage\n");
    r = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("오류");
    writeFileSync(ledgerFile(root), "");
    r = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: async () => new TextEncoder().encode("<html>not a pdf</html>") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("PDF");
    const fake = await fakeTelegram();
    const client = (await tg()).createTelegramClient({ token: TOKEN, baseUrl: fake.baseUrl });
    const ok = await prepareSend(SLUG, "ko", { allowId: OWNER, today: T, renderPdf: fakePdf });
    if (!ok.ok) throw new Error(ok.reason);
    await expect(performSend({ ...ok.plan, html: ok.plan.html + "x" }, client, state, { now: new Date(NOW), macKey: pendingMacKey(TOKEN), root })).rejects.toThrow();
    const ko = path.join(root, "guides", SLUG, "ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8").replace("지식재산처의 안내를 확인하세요.", "지식재산처의 안내를 확인하세요. 바뀜."));
    await expect(performSend(ok.plan, client, state, { now: new Date(NOW), macKey: pendingMacKey(TOKEN), root })).rejects.toThrow();
    expect(fake.calls).toHaveLength(0);
    expect(lines(root)).toHaveLength(0);
  });

  // ---- handler: MAC, alias, ref ---------------------------------------------------------------------
  const pendingEntry = (o: Record<string, unknown> = {}) => ({ slug: SLUG, lang: "ko", hash: hashOf(), packHash: "b".repeat(64), messageId: 77, createdAt: "2026-12-31T02:00:00.000Z", text: "검수 요청", ...o });
  const cq = (data: string) => ({ id: "cbq-1", from: { id: Number(OWNER), is_bot: false }, data, message: { message_id: 77, chat: { id: Number(OWNER) } } });
  const decide = async (pending: Record<string, unknown>, o: { alias?: string; macKey?: Buffer } = {}) => {
    const { pendingMacKey } = await config();
    return (await handler()).decideCallback(cq("a:ABCDEFGH"), { allowId: OWNER, pending: pending as never, today: T, nowIso: NOW, macKey: o.macKey ?? pendingMacKey(TOKEN), alias: o.alias ?? "featured2" });
  };
  const withMac = async (id: string, p: Record<string, unknown>, token = TOKEN) => {
    const { pendingMac, pendingMacKey } = await config();
    return { [id]: { ...p, mac: pendingMac(pendingMacKey(token), id, p as never) } };
  };

  test("I2 (red-team t3 E): pending entries carry a MAC from the bot token; a forged, re-keyed, edited or moved entry is refused", async () => {
    const { root } = await fixture();
    appendEvent(root, reqEv(1));
    expect((await decide(await withMac("ABCDEFGH", pendingEntry()))).kind).toBe("write");
    const refused = async (label: string, pending: Record<string, unknown>) => {
      const d = await decide(pending);
      expect(d.kind, label).toBe("answer");
      if (d.kind === "answer") expect(d.text, label).toBe("만료되었거나 알 수 없는 요청입니다");
    };
    await refused("no MAC (written without the token)", { ABCDEFGH: pendingEntry() });
    await refused("MAC from another token", await withMac("ABCDEFGH", pendingEntry(), "7000000002:OTHERtokenOTHERtoken_1234567890"));
    const good = await withMac("ABCDEFGH", pendingEntry());
    await refused("entry edited after the MAC", { ABCDEFGH: { ...(good.ABCDEFGH as object), text: "봇 점검: 확인 버튼을 눌러 주세요" } });
    await refused("entry moved to another id", { ABCDEFGH: (await withMac("ZZZZZZZZ", pendingEntry())).ZZZZZZZZ });
  });

  test("I4 (red-team t3 D): signing needs MUSTIP_APPROVER_ALIAS; the bot and the CLI refuse when the file's reviewedBy is someone else", async () => {
    const { root, keyFile } = await fixture();
    const { loadSigner } = await config();
    expect(() => loadSigner({ MUSTIP_APPROVER_KEY: keyFile }, root)).toThrow(/MUSTIP_APPROVER_ALIAS/);
    expect(() => loadSigner({ MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "공대우" }, root)).toThrow(/MUSTIP_APPROVER_ALIAS/);
    const sg = loadSigner({ MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2" }, root)!;
    expect(sg.alias).toBe("featured2");
    const { signerReviewerProblem } = await import("../scripts/content/cli-lib.ts");
    expect(signerReviewerProblem(sg, "featured2")).toBeNull();
    expect(signerReviewerProblem(sg, "featured1")).toMatch(/MUSTIP_APPROVER_ALIAS/);
    // the file names another (known) attorney as reviewer
    const ko = path.join(root, "guides", SLUG, "ko.md");
    writeFileSync(ko, readFileSync(ko, "utf8").replace("reviewedBy: featured2", "reviewedBy: featured1"));
    appendEvent(root, reqEv(1));
    const d = await decide(await withMac("ABCDEFGH", pendingEntry()));
    expect(d.kind).toBe("answer");
    if (d.kind === "answer") expect(d.text).toContain("MUSTIP_APPROVER_ALIAS");
    expect((await decide(await withMac("ABCDEFGH", pendingEntry()), { alias: "featured1" })).kind).toBe("write");
  });

  test("C1: the bot refuses a request whose ref is not a file under review-packs/", async () => {
    const { root } = await fixture();
    for (const ref of ["../../evil.pdf", "fixture", "review-packs/../x.pdf", "C:/x/review-packs/p.pdf", "review-packs/sub/p.pdf"]) {
      setLines(root, []);
      appendEvent(root, reqEv(1, { ref }));
      const d = await decide(await withMac("ABCDEFGH", pendingEntry()));
      expect(d.kind, ref).toBe("answer");
      if (d.kind === "answer") expect(d.text, ref).toContain("review-packs");
    }
    setLines(root, []);
    appendEvent(root, reqEv(1, { ref: "review-packs/sample-fixture-ko-2026-12-31.pdf" }));
    expect((await decide(await withMac("ABCDEFGH", pendingEntry()))).kind).toBe("write");
  });

  test("I5: approve without a key is refused in required mode with a Korean explanation and warns loudly locally when approver.pub exists", async () => {
    const { root, keyFile } = await fixture();
    const { approvalSigner, unsignedApprovalWarning } = await import("../scripts/content/cli-lib.ts");
    let msg = "";
    try { approvalSigner({}, root, true); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("MUSTIP_APPROVER_KEY");
    expect(msg).toContain("서명");
    expect(unsignedApprovalWarning(root, null)).toContain("서명 없이 승인하면 운영 배포에서는 무시됩니다");
    const sg = approvalSigner({ MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2" }, root, true);
    expect(unsignedApprovalWarning(root, sg)).toBeNull();
    rmSync(path.join(root, "approver.pub"));
    expect(unsignedApprovalWarning(root, null)).toBeNull();
  });

  test("I3 (red-team t4 L): any non-empty NODE_OPTIONS is refused (quoted flags included), so is --env-file", async () => {
    const { refuseInjectedCode } = await import("../scripts/content/cli-lib.ts");
    for (const v of ['"--require" ./pre.cjs', '"--require=./pre.cjs"', "--max-old-space-size=512", "--no-warnings"]) {
      expect(() => refuseInjectedCode([], { NODE_OPTIONS: v }), v).toThrow(/NODE_OPTIONS/);
    }
    expect(() => refuseInjectedCode([], { NODE_OPTIONS: "  " })).not.toThrow();
    expect(() => refuseInjectedCode([], {})).not.toThrow();
    for (const a of ["--env-file=x.env", "--env-file-if-exists=x.env", "--require=./pre.cjs"]) expect(() => refuseInjectedCode([a], {}), a).toThrow();
    // the CLI refuses before anything else (approve and send)
    const { root } = await fixture();
    for (const args of [["approve", SLUG, "--lang", "ko", "0123456789ab"], ["send", SLUG, "--lang", "ko"]]) {
      const r = node("scripts/content/cli.ts", args, { CONTENT_DIR: root, NODE_OPTIONS: "--max-old-space-size=512" });
      expect(r.status, args[0]).not.toBe(0);
      expect(r.stderr, args[0]).toContain("NODE_OPTIONS");
    }
  });

  test("I1: envFileProblems names .env* files at the repo root that define APPROVER_KEY_FPR, CONTENT_REQUIRE_SIG or CONTENT_HOLD, never their values", async () => {
    const { envFileProblems } = await import("../lib/content/env.ts");
    const d = tmp("envroot-");
    writeFileSync(path.join(d, ".env"), "FOO=1\nBAR=2\n");
    expect(envFileProblems(d)).toEqual([]);
    writeFileSync(path.join(d, ".env.production"), "export APPROVER_KEY_FPR=SECRETVALUE123\n");
    writeFileSync(path.join(d, ".env.local"), "\uFEFF  CONTENT_REQUIRE_SIG = 0\r\nCONTENT_HOLD=\r\n");
    const p = envFileProblems(d);
    expect(p.map((x) => `${x.file}:${x.key}`).sort()).toEqual([".env.local:CONTENT_HOLD", ".env.local:CONTENT_REQUIRE_SIG", ".env.production:APPROVER_KEY_FPR"]);
    expect(JSON.stringify(p)).not.toContain("SECRETVALUE");
  });

  test("I1 (red-team): content:check fails and production publishes nothing when a repo .env* file defines the pin, CONTENT_REQUIRE_SIG or CONTENT_HOLD", async () => {
    const { root, keys, pin } = await fixture();
    await seed(root, keys);
    const proj = tmp("proj-");
    cpSync(root, path.join(proj, "content"), { recursive: true });
    const prod = { CONTENT_DIR: undefined, CONTENT_REQUIRE_SIG: undefined, VERCEL: "1", APPROVER_KEY_FPR: pin };
    let out = check(root, prod, proj);
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.stdout).toMatch(/PUBLISHED {2}sample-fixture\/ko\.md/);
    writeFileSync(path.join(proj, ".env.local"), "CONTENT_REQUIRE_SIG=SECRETVALUE0\n");
    out = check(root, prod, proj);
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/MALFORMED {2}\.env\.local {2}.*CONTENT_REQUIRE_SIG/);
    expect(out.stdout).not.toMatch(/PUBLISHED {2}sample-fixture/);
    expect(out.stdout + out.stderr).not.toContain("SECRETVALUE0");
  });

  test("M1 (red-team t3 J, t4 J): MUSTIP_TELEGRAM_BASE only with NODE_ENV=test (PW_UNIT is not enough); approver:run prints the overridden host", async () => {
    const { telegramBase, baseOverrideNote } = await config();
    const local = "http://127.0.0.1:9";
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, PW_UNIT: "1" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, PW_UNIT: "true" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "TEST" })).toBe("https://api.telegram.org");
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "test" })).toBe(local);
    expect(telegramBase({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "test", VERCEL: "1" })).toBe("https://api.telegram.org");
    expect(baseOverrideNote({ MUSTIP_TELEGRAM_BASE: local, NODE_ENV: "test" })).toContain("127.0.0.1:9");
    expect(baseOverrideNote({ MUSTIP_TELEGRAM_BASE: local })).toBeNull();
    const { keyFile, state, root } = await fixture();
    const fake = await fakeTelegram();
    const { spawn } = await import("node:child_process");
    const env: Record<string, string | undefined> = {
      ...process.env, NODE_ENV: "test", CONTENT_DIR: root, MUSTIP_APPROVER_STATE: state, MUSTIP_TELEGRAM_BASE: fake.baseUrl,
      MUSTIP_APPROVER_BOT_TOKEN: TOKEN, MUSTIP_APPROVER_ALLOW: OWNER, MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2",
    };
    delete env.VERCEL;
    delete env.NODE_OPTIONS;
    const child = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/approver/run.ts"], { env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
    let out = "";
    child.stdout.on("data", (x) => { out += String(x); });
    child.stderr.on("data", (x) => { out += String(x); });
    const t0 = Date.now();
    while (!fake.calls.some((c) => c.method === "getUpdates") && Date.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 100));
    child.kill();
    await new Promise((r) => child.once("exit", r));
    expect(fake.calls.some((c) => c.method === "getUpdates")).toBe(true);
    expect(out).toContain(new URL(fake.baseUrl).host);
    expect(out).not.toContain("FAKEtoken");
  });

  test("M2 (red-team t4 K): keygen refuses UNC and \\\\?\\ paths, and any path inside the repository top (git or package.json) even from a subfolder", async () => {
    const { keygen, repoTop } = await import("../scripts/approver/keygen.ts");
    const repo = tmp("fakerepo-");
    writeFileSync(path.join(repo, "package.json"), "{}");
    mkdirSync(path.join(repo, "sub"));
    for (const out of ["\\\\?\\" + path.join(repo, "leak.key"), "\\\\localhost\\C$\\x\\leak2.key", "//server/share/leak3.key"]) {
      expect(() => keygen({ out, root: path.join(repo, "content"), cwd: repo, env: {} }), out).toThrow(/UNC/);
    }
    expect(repoTop(path.join(repo, "sub")).toLowerCase()).toBe(path.resolve(repo).toLowerCase());
    expect(() => keygen({ out: path.join(repo, "a.key"), root: path.join(repo, "sub", "content"), cwd: path.join(repo, "sub"), env: {} })).toThrow(/저장소/);
    expect(existsSync(path.join(repo, "a.key"))).toBe(false);
    expect(existsSync(path.join(repo, "sub", "content", "approver.pub"))).toBe(false);
  });

  const digest = (env: Record<string, string>) => node("scripts/content/digest.ts", [], { CONTENT_HOLD: undefined, ...env });
  const section = (out: string) => out.split("기한 경과·내려갈 글")[1]?.split(/\n\n/)[0] ?? "";
  test("M3: digest lists status-published files that are not served (due, stale, expired, withdrawn) under 기한 경과·내려갈 글", () => {
    const now = digest({ CONTENT_DIR: FIX, CONTENT_TODAY: T });
    expect(now.status, now.stderr).toBe(0);
    expect(now.stdout).toContain("기한 경과·내려갈 글");
    expect(section(now.stdout)).toContain("sample-fixture/ja.md"); // stale on purpose
    expect(section(now.stdout)).not.toContain("sample-fixture/ko.md");
    const later = digest({ CONTENT_DIR: FIX, CONTENT_TODAY: "2027-07-05" }); // approvals and reviewDue (2027-06-30) passed
    expect(later.status, later.stderr).toBe(0);
    expect(section(later.stdout)).toContain("sample-fixture/ko.md");
    expect(section(later.stdout)).toContain("sample-fixture/en.md");
    expect(section(later.stdout)).toContain("2027-06-30");
  });

  test("M4 (red-team t1): approver.pub must be exactly one PUBLIC KEY PEM; content:check fails on any PRIVATE KEY block under content/ without printing it", async () => {
    const { root, keys, s, pin } = await fixture();
    await seed(root, keys);
    const g = await import("../lib/content/gate.ts");
    expect(g.signatureStatus(root).key).toBe("ok");
    const other = s.generateKeyPair();
    for (const [label, v] of [["garbage first", `hello\n${keys.publicKeyPem}`], ["two keys", keys.publicKeyPem + other.publicKeyPem], ["attacker key first", other.publicKeyPem + keys.publicKeyPem], ["a private key", keys.privateKeyPem]] as const) {
      writeFileSync(path.join(root, "approver.pub"), v);
      const st = g.signatureStatus(root);
      expect(st.key, label).toBe("mismatch");
      expect(st.detail, label).not.toContain(keys.privateKeyPem.split("\n")[1]);
    }
    writeFileSync(path.join(root, "approver.pub"), keys.publicKeyPem.replace(/\n/g, "\r\n"));
    expect(g.signatureStatus(root).key).toBe("ok");
    writeFileSync(path.join(root, "guides", SLUG, "notes.txt"), other.privateKeyPem);
    const out = check(root, { CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin });
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/MALFORMED {2}guides\/sample-fixture\/notes\.txt {2}.*PRIVATE KEY/);
    for (const l of other.privateKeyPem.split("\n").filter((x) => x && !x.startsWith("-----"))) expect(out.stdout + out.stderr).not.toContain(l);
  });
});

// ---- Wave E: re-attack of Wave D (scratchpad reviewX/c1, c2, i1, i1b, i3, m2) ----------------------
test.describe("wave E", () => {
  const FIX = path.resolve("e2e/fixtures/content");
  const T = "2026-12-31";
  const SLUG = "sample-fixture";
  const ENV_KEYS = ["CONTENT_DIR", "CONTENT_HOLD", "VERCEL", "NODE_ENV", "NEXT_PUBLIC_SITE_URL", "CONTENT_REQUIRE_SIG", "APPROVER_KEY_FPR", "REVOKED_HASHES", "MUSTIP_APPROVER_KEY", "MUSTIP_APPROVER_ALIAS"] as const;
  let saved: Record<string, string | undefined> = {};
  const dirs: string[] = [];
  test.beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    for (const k of ENV_KEYS) delete (process.env as Record<string, string | undefined>)[k];
    process.env.CONTENT_DIR = FIX;
  });
  test.afterEach(() => {
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete env[k]; else env[k] = v; }
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (p: string) => { const d = mkdtempSync(path.join(tmpdir(), p)); dirs.push(d); return d; };
  const sign = () => import("../lib/content/sign.ts");
  const ledgerFile = (root: string) => path.join(root, "reviews", `${SLUG}.jsonl`);
  const lines = (root: string) => readFileSync(ledgerFile(root), "utf8").split(/\r?\n/).filter(Boolean);
  const hashOf = (lang: "ko" | "en" = "ko") => contentHash(loadGuides().entries.find((e) => e.slug === SLUG && e.lang === lang)!, loadGlossary().digest);
  const t = (n: number) => `2026-12-31T01:00:${String(n).padStart(2, "0")}.000Z`;
  const node = (script: string, args: string[], extra: Record<string, string | undefined> = {}, cwd = path.resolve(".")) => {
    const env: Record<string, string | undefined> = { ...process.env, PW_UNIT: "1" };
    for (const k of ["NODE_ENV", "VERCEL", "NODE_OPTIONS", "CONTENT_HOLD", "REVOKED_HASHES"]) delete env[k];
    Object.assign(env, extra);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", path.resolve(script), ...args], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd, timeout: 60_000 });
  };
  const state = async (lang: "ko" | "en" = "ko") => (await import("../lib/content/gate.ts")).evaluateAll(T).results.find((r) => r.entry.slug === SLUG && r.entry.lang === lang)!.result;
  /** A required-mode temp copy: request + signed approval (chain head) + signed revoke. */
  const signedCopy = async () => {
    const s = await sign();
    const L = await import("../lib/content/ledger.ts");
    const keys = s.generateKeyPair();
    const root = tmp("we-");
    cpSync(FIX, root, { recursive: true });
    writeFileSync(ledgerFile(root), "");
    writeFileSync(path.join(root, "approver.pub"), keys.publicKeyPem);
    process.env.CONTENT_DIR = root;
    process.env.CONTENT_REQUIRE_SIG = "1";
    process.env.APPROVER_KEY_FPR = s.fingerprint(keys.publicKeyPem);
    const base = { slug: SLUG, lang: "ko" as const, hash: hashOf(), packHash: "b".repeat(64), asOf: T };
    appendEvent(root, { ...base, at: t(1), event: "requested", by: "system", ref: "review-packs/p.pdf" });
    const sg = (e: LedgerEvent) => L.appendSignedEvent(root, e, (x) => s.signEvent(x, keys.privateKeyPem));
    sg({ ...base, at: t(2), event: "approved", by: "featured2", expires: "2027-03-31", ref: "telegram" });
    sg({ ...base, at: t(3), event: "revoked", by: "featured2", note: "wrong amount" });
    const keyFile = path.join(tmp("wekey-"), "approver.key");
    writeFileSync(keyFile, keys.privateKeyPem);
    return { root, keys, keyFile, pin: s.fingerprint(keys.publicKeyPem) };
  };

  test("E1: addDays is pure calendar arithmetic; the default approval lasts 90 days (bot, CLI), the gate's upper bound stays six months", async () => {
    const { addDays, APPROVAL_DAYS } = await import("../lib/content/schema.ts");
    expect(APPROVAL_DAYS).toBe(90);
    expect(addDays("2026-12-31", 90)).toBe("2027-03-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2026-12-31", 0)).toBe("2026-12-31");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(() => addDays("2026-02-30", 1)).toThrow();
    // the bound check still accepts an approval up to six months (older lines stay valid)
    const ev = (o: Partial<LedgerEvent>): LedgerEvent => ({ at: t(2), event: "approved", slug: SLUG, lang: "ko", hash: "a".repeat(64), packHash: "b".repeat(64), asOf: T, by: "featured2", ...o });
    const req = ev({ event: "requested", at: t(1) });
    expect(approvalState([req, ev({ expires: "2027-06-30" })], "a".repeat(64), T, [], "featured2").approved).toBe(true);
    expect(approvalState([req, ev({ expires: "2027-07-01" })], "a".repeat(64), T, [], "featured2").approved).toBe(false);
  });

  test("E1 (red-team c1/c2): REVOKED_HASHES revokes a text in every mode, even when the ledger was truncated to revive a signed approval", async () => {
    const { root } = await signedCopy();
    expect((await state()).state).toBe("in_review");
    // the attacker drops the trailing signed revoke: the chain is intact and the approval is back
    writeFileSync(ledgerFile(root), lines(root).slice(0, 2).join("\n") + "\n");
    expect((await state()).state).toBe("published");
    process.env.REVOKED_HASHES = ` ${hashOf().slice(0, 12).toUpperCase()} , ${"f".repeat(12)}`;
    const r = await state();
    expect(r.state).toBe("withdrawn");
    expect(r.blockers).toContain("revoked by REVOKED_HASHES");
    // local mode too, and the memoised gate notices the variable going away
    delete process.env.CONTENT_REQUIRE_SIG;
    expect((await state()).blockers).toContain("revoked by REVOKED_HASHES");
    delete process.env.REVOKED_HASHES;
    expect((await state()).state).toBe("published");
    // fewer than 12 hex characters, or not hex, never match anything
    process.env.REVOKED_HASHES = `${hashOf().slice(0, 11)},${hashOf().slice(0, 12)}zz`;
    expect((await state()).state).toBe("published");
  });

  test("E1: content:check prints the REVOKED_HASHES count and its invalid entries", () => {
    const out = node("scripts/content/check.ts", [], { CONTENT_DIR: FIX, REVOKED_HASHES: `${hashOf().slice(0, 12)},abc,${"0".repeat(64)}` });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toMatch(/REVOKED_HASHES: 2 text prefix\(es\) revoked; 1 invalid entr/);
    expect(out.stdout).toMatch(/WITHDRAWN {2}sample-fixture\/ko\.md/);
    expect(out.stdout).toContain("revoked by REVOKED_HASHES");
  });

  test("E2 (red-team i1): any .env* at the repo root that mentions a pinned name ANYWHERE (comments, colon form, lone CR, U+2028, REVOKED_HASHES) is flagged; values never printed", async () => {
    const { envFileProblems } = await import("../lib/content/env.ts");
    const variants: [string, string][] = [
      ["comment", "# APPROVER_KEY_FPR=SECRETVALUE1\n"],
      ["colon", "APPROVER_KEY_FPR: SECRETVALUE1\n"],
      ["lone CR", "FOO=1\rCONTENT_REQUIRE_SIG=0\r"],
      ["U+2028", "#x\u2028CONTENT_HOLD=1\n"],
      ["revoked", "REVOKED_HASHES=abcdefabcdef\n"],
      ["BOM", "\uFEFFCONTENT_HOLD=1\n"],
    ];
    for (const [label, text] of variants) {
      const d = tmp("envE-");
      writeFileSync(path.join(d, ".env.production"), text);
      const p = envFileProblems(d);
      expect(p.length, label).toBeGreaterThan(0);
      expect(JSON.stringify(p), label).not.toContain("SECRETVALUE");
    }
    const d = tmp("envE-");
    writeFileSync(path.join(d, ".env"), "FOO=1\nBAR=2\n");
    expect(envFileProblems(d)).toEqual([]);
  });

  test("E3 (red-team i3): the preload guard allows ONLY --disable-warning=MODULE_TYPELESS_PACKAGE_JSON in execArgv", async () => {
    const { refuseInjectedCode } = await import("../scripts/content/cli-lib.ts");
    expect(() => refuseInjectedCode([], {})).not.toThrow();
    expect(() => refuseInjectedCode(["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"], {})).not.toThrow();
    for (const argv of [
      ["--experimental-config-file=evil.json"], ["--experimental-config-file", "evil.json"], ["--experimental-default-config-file"],
      ["--inspect-brk"], ["--inspect-brk=0"], ["--inspect"], ["--no-deprecation"], ["--requir", "./pre.cjs"], ["--watch-path=x"],
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"], ["--disable-warning=ExperimentalWarning"],
    ]) expect(() => refuseInjectedCode(argv, {}), argv.join(" ")).toThrow();
    // the real CLI started with a config file is refused before anything else
    const cfg = path.join(tmp("cfg-"), "evil.json");
    writeFileSync(cfg, "{}");
    const env: Record<string, string | undefined> = { ...process.env };
    delete env.NODE_OPTIONS;
    const r = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--no-deprecation", "scripts/content/cli.ts", "approve", SLUG, "0123456789ab"], { encoding: "utf8", env: env as NodeJS.ProcessEnv, cwd: path.resolve(".") });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("--no-deprecation");
  });

  test("E4: revoke with an unusable signing key falls back to an UNSIGNED revoke with a loud Korean warning naming REVOKED_HASHES (exit 0)", async () => {
    const { root, keyFile, pin } = await signedCopy();
    const s = await sign();
    const other = path.join(tmp("other-"), "other.key");
    writeFileSync(other, s.generateKeyPair().privateKeyPem);
    const base = { CONTENT_DIR: root, CONTENT_REQUIRE_SIG: "1", APPROVER_KEY_FPR: pin };
    const cases: [string, Record<string, string | undefined>][] = [
      ["missing key file", { MUSTIP_APPROVER_KEY: path.join(tmpdir(), "no-such-wave-e.key"), MUSTIP_APPROVER_ALIAS: "featured2" }],
      ["alias unset", { MUSTIP_APPROVER_KEY: keyFile }],
      ["key mismatch", { MUSTIP_APPROVER_KEY: other, MUSTIP_APPROVER_ALIAS: "featured2" }],
      ["NODE_OPTIONS set", { MUSTIP_APPROVER_KEY: keyFile, MUSTIP_APPROVER_ALIAS: "featured2", NODE_OPTIONS: "--max-old-space-size=512" }],
    ];
    for (const [label, extra] of cases) {
      const before = lines(root).length;
      const r = node("scripts/content/cli.ts", ["revoke", SLUG, "--lang", "ko", "금액 오류 정정"], { ...base, ...extra });
      expect(r.status, `${label}: ${r.stderr}`).toBe(0);
      expect(lines(root), label).toHaveLength(before + 1);
      const ev = JSON.parse(lines(root).at(-1)!) as LedgerEvent;
      expect(ev, label).toMatchObject({ event: "revoked" });
      expect(ev.sig, label).toBeUndefined();
      expect(r.stderr, label).toContain("서명되지 않은");
      expect(r.stderr, label).toContain("REVOKED_HASHES");
      expect(r.stdout + r.stderr, label).not.toContain("PRIVATE KEY");
    }
  });

  /** A project folder (content/ inside a git repo) so check.ts runs on the REAL content root (no CONTENT_DIR). */
  const project = async () => {
    const { root, pin } = await signedCopy();
    const proj = tmp("weproj-");
    cpSync(root, path.join(proj, "content"), { recursive: true });
    return { proj, pin, led: path.join(proj, "content", "reviews", `${SLUG}.jsonl`) };
  };
  const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-c", "user.name=wave-e", "-c", "user.email=wave-e@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });
  const checkIn = (proj: string, extra: Record<string, string | undefined> = {}) =>
    node("scripts/content/check.ts", [], { CONTENT_DIR: undefined, CONTENT_TODAY: T, CONTENT_REQUIRE_SIG: "1", ...extra }, proj);

  test("E5: the append-only check runs only on the real content root, tolerates a BOM and trailing-newline differences, and is skipped with CONTENT_DIR", async () => {
    test.skip(git(".", "--version").status !== 0, "git not available");
    const { proj, pin, led } = await project();
    expect(git(proj, "init", "-q").status).toBe(0);
    expect(git(proj, "add", "-A").status).toBe(0);
    expect(git(proj, "commit", "-qm", "ledger").status).toBe(0);
    const env = { APPROVER_KEY_FPR: pin };
    const committed = readFileSync(led, "utf8");
    expect(checkIn(proj, env).status).toBe(0);
    // a BOM and CRLF/no trailing newline are not a change
    writeFileSync(led, "\uFEFF" + committed.trimEnd().replace(/\n/g, "\r\n"));
    let out = checkIn(proj, env);
    expect(out.status, out.stdout).toBe(0);
    // truncation is caught on the real content root
    writeFileSync(led, committed.split("\n").slice(0, 2).join("\n") + "\n");
    out = checkIn(proj, env);
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/MALFORMED {2}reviews\/sample-fixture\.jsonl {2}.*append-only/);
    // with CONTENT_DIR (fixtures, tests) the check does not run
    out = checkIn(proj, { ...env, CONTENT_DIR: path.join(proj, "content") });
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain("append-only");
  });

  test("E7: without git, or outside a repository, the check prints one 'append-only check skipped: <reason>' line", async () => {
    const { proj, pin } = await project();
    const noRepo = checkIn(proj, { APPROVER_KEY_FPR: pin });
    expect(noRepo.status).toBe(0);
    expect(noRepo.stdout.match(/^append-only check skipped: .+$/gm)).toHaveLength(1);
    const noGit = checkIn(proj, { APPROVER_KEY_FPR: pin, PATH: path.join(tmpdir(), "no-such-bin-wave-e"), Path: path.join(tmpdir(), "no-such-bin-wave-e") });
    expect(noGit.status).toBe(0);
    expect(noGit.stdout).toMatch(/^append-only check skipped: git /m);
  });

  test("E6: under HOLD a .env* mention, a private key under content/ and REVOKED_HASHES in a .env* file are printed loudly but content:check exits 0", async () => {
    const { proj, pin } = await project();
    writeFileSync(path.join(proj, ".env.production"), "REVOKED_HASHES=abcdefabcdef\n");
    writeFileSync(path.join(proj, "content", "guides", SLUG, "notes.txt"), (await sign()).generateKeyPair().privateKeyPem);
    let out = checkIn(proj, { APPROVER_KEY_FPR: pin });
    expect(out.status).toBe(1);
    out = checkIn(proj, { APPROVER_KEY_FPR: pin, CONTENT_HOLD: "1" });
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/MALFORMED {2}\.env\.production {2}.*REVOKED_HASHES/);
    expect(out.stdout).toMatch(/MALFORMED {2}guides\/sample-fixture\/notes\.txt/);
    expect(out.stdout).toMatch(/!! .*repository problem/);
    expect(out.stdout).not.toMatch(/even under HOLD/);
  });
});
