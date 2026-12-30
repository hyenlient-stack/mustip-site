// lib/content/text.ts
// Pure text helpers shared by the site, the checker and the tests. No fs, no framework imports.
import { createHash } from "node:crypto";
import type { Lang } from "./schema.ts";

/** Hash of the Korean master body; translations record it so a changed master marks them stale. */
export function masterHash(body: string): string {
  const norm = body.replace(/\r\n/g, "\n").trim();
  return createHash("sha256").update(norm).digest("hex").slice(0, 16);
}

/** Split "---\nyaml\n---\nbody". Returns null when there is no frontmatter. */
export function splitFrontmatter(raw: string): { yaml: string; body: string } | null {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  return m ? { yaml: m[1], body: m[2] } : null;
}

export function urlsIn(body: string): string[] {
  return [...body.matchAll(/https?:\/\/[^\s)<>\]]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ""));
}

/** Markdown with the structure removed, so only readable text is left. */
function plain(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/[^\s)<>\]]+/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, " ");
}

/** Every number written with Arabic digits (thousands separators removed): the set a translation must keep. */
export function numbersIn(body: string): Set<string> {
  const out = new Set<string>();
  for (const m of plain(body).matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    out.add(m[0].replace(/,/g, "").replace(/\.$/, ""));
  }
  return out;
}

export function diffSets(a: Set<string>, b: Set<string>) {
  return { missing: [...a].filter((x) => !b.has(x)), extra: [...b].filter((x) => !a.has(x)) };
}

// ---- house style ------------------------------------------------------------------------------
// Dates are written 2026-01-31 in every language so they can be compared mechanically.
const MONTH_NAME =
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}\b/;
const DATE_STYLE: { re: RegExp; msg: string }[] = [
  { re: /\d{4}\s*년\s*\d{1,2}\s*월/, msg: "write dates as YYYY-MM-DD, not 'N년 N월'" },
  { re: /\d{1,2}\s*월\s*\d{1,2}\s*일/, msg: "write dates as YYYY-MM-DD, not 'N월 N일'" },
  { re: /\d{4}\s*年\s*\d{1,2}\s*月/, msg: "write dates as YYYY-MM-DD, not 'N年N月'" },
  { re: /\d{1,2}\s*月\s*\d{1,2}\s*日/, msg: "write dates as YYYY-MM-DD, not 'N月N日'" },
  { re: MONTH_NAME, msg: "write dates as YYYY-MM-DD, not month names" },
];

export function dateStyleProblems(body: string): string[] {
  const t = plain(body);
  return DATE_STYLE.filter((d) => d.re.test(t)).map((d) => d.msg);
}

// ---- unresolved markers -----------------------------------------------------------------------
/** A draft may carry "[확인 필요: ...]" where a fact is still open. A published page may not. */
export function placeholderProblems(body: string): string[] {
  const m = body.match(/\[(?:확인 필요|TODO|TBD|CONFIRM)[^\]]*\]/gi);
  return m ? m.map((x) => `unresolved marker: ${x}`) : [];
}

// ---- advertising limits (Patent Attorney Act art. 8-5) ---------------------------------------------
// Deliberately narrow phrases, so ordinary sentences ("up to 8 months") do not trigger.
const AD_BANNED: Record<Lang, { re: RegExp; why: string }[]> = {
  ko: [
    { re: /(국내|업계|업계에서|세계)\s*(최고|1위|일등|최초)|최고\s*(의|수준)|압도적/, why: "superlative/ranking claim" },
    { re: /(등록|승소|성공|인용)\s*률|(등록|성공)\s*(보장|확실)|100\s*%|백\s*퍼센트/, why: "success rate or guarantee" },
    { re: /최저가|최저\s*수수료|가장\s*저렴|무료\s*재출원|환불\s*보장|할인\s*(권|쿠폰)/, why: "price claim or inducement" },
    { re: /(타|다른)\s*(사무소|변리사|법인)와?\s*(비교|달리)|경쟁\s*사무소/, why: "comparison with other attorneys" },
    { re: /반드시\s*(등록|승소|받을)|틀림없이|확실히\s*(등록|승소)/, why: "raises expectations about results" },
  ],
  en: [
    { re: /\b(?:best|leading|top|No\.?\s*1|number\s+one|#1|most\s+experienced)\s+(?:patent|IP|law|firm|attorney)/i, why: "superlative/ranking claim" },
    { re: /\b(?:success|registration|win|grant)\s+rate\b|\bguarantee[sd]?\b|\b100\s*%|\bassured\b/i, why: "success rate or guarantee" },
    { re: /\blowest\s+(?:price|fee|cost)|\bcheapest\b|\bfree\s+re-?filing\b|\bmoney[- ]back\b/i, why: "price claim or inducement" },
    { re: /\bunlike\s+other\s+(?:firms|attorneys)|\bcompared\s+(?:with|to)\s+(?:other|competing)\s+(?:firms|attorneys)/i, why: "comparison with other attorneys" },
  ],
  ja: [
    { re: /(業界|国内|世界)\s*(最高|一位|No\.?\s*1|最大手)|圧倒的/, why: "superlative/ranking claim" },
    { re: /(登録|成功|勝訴)\s*率|保証|100\s*%|必ず(登録|成功|勝)/, why: "success rate or guarantee" },
    { re: /最安|最低価格|無料再出願|返金保証/, why: "price claim or inducement" },
    { re: /他の(事務所|弁理士)と(比べ|比較)|競合事務所/, why: "comparison with other attorneys" },
  ],
  zh: [
    { re: /(业内|国内|全球)\s*(最好|第一|No\.?\s*1|领先)|压倒性/, why: "superlative/ranking claim" },
    { re: /(注册|成功|胜诉)\s*率|保证|100\s*%|一定(注册|成功|胜诉)/, why: "success rate or guarantee" },
    { re: /最低价|最便宜|免费重新申请|退款保证/, why: "price claim or inducement" },
    { re: /与其他(事务所|律师)相比|竞争对手事务所/, why: "comparison with other attorneys" },
  ],
};

export function adProblems(body: string, lang: Lang): string[] {
  const t = plain(body);
  return AD_BANNED[lang].filter((r) => r.re.test(t)).map((r) => r.why);
}

// ---- glossary ---------------------------------------------------------------------------------
export type GlossaryEntry = { ko: string; en: string; ja: string; zh: string; note?: string };

/** For every glossary term used in the Korean master, the translation must use the canonical term. */
export function glossaryProblems(koBody: string, body: string, lang: Exclude<Lang, "ko">, glossary: GlossaryEntry[]): string[] {
  const ko = plain(koBody);
  const tr = plain(body).toLowerCase();
  const out: string[] = [];
  for (const g of glossary) {
    if (g.ko && ko.includes(g.ko) && !tr.includes(g[lang].toLowerCase())) {
      out.push(`glossary: "${g.ko}" must be rendered as "${g[lang]}"`);
    }
  }
  return out;
}

/** Numbers in the body that no fact in the master mentions (a number nobody has sourced). */
export function unsourcedNumbers(body: string, factClaims: string[], extraAllowed: string[] = []): string[] {
  const sourced = new Set<string>(extraAllowed);
  for (const c of factClaims) for (const n of numbersIn(c)) sourced.add(n);
  return [...numbersIn(body)].filter((n) => !sourced.has(n));
}
