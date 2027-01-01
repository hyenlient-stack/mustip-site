// lib/content/quantities.ts
// Quantity lock: a tripwire for transcription errors in numbers across translations. It is NOT a
// legal check; the attorney's checklist is the control (Korean Patent Attorney Act art. 8-5).
//
// INPUT: the RENDERED text (lib/content/render-text.ts), parsed by the same Markdown pipeline as
// the site: a link destination is not text, an invalid link is text, raw HTML is not text, and
// invisible characters are removed, so "1<ZWSP>6개월", "**1**6개월" and "1&#8203;6개월" are all 16개월.
// A string argument is a guide body (Markdown); fact claims are plain text.
//
// WHAT IS LOCKED
//  - Every Arabic-digit number (full-width folded by NFKC; code fences and inline code included)
//    with the unit word attached to it: month/year/day/week/hour/minute, krw/usd/jpy/cny/eur,
//    percent, claim, class, time (English digit ordinals 2nd/3rd/4th too), article, ratio, count. A word attached to a number that is not
//    in the unit map becomes its own unit `other:<word>` and never equals another unit.
//  - Magnitude words and suffixes belong to the number: 36,000 million, ₩324,000k, 3만, 3조 원,
//    5万円 are stored as mantissa-e-exponent ("36e9", "324e6"), which never equals a plain number,
//    so a magnitude in a translation that the master does not have is a mismatch. 조 after digits
//    is a magnitude (trillion); an article is 제N조.
//  - 100분의 50, 100分の50 and 百分之50 are 50 percent.
//  - Dates YYYY-MM-DD as one ordered tuple. Article references (제81조의3제1항, Article 81-3(1),
//    Art. 81-3(1), 第81条の3第1項, 第81条之3第1款) as `article` digits, compared by value.
//  - Tables (also written inside code fences) row by row, cell by cell, in order; row or cell count
//    mismatches are problems naming the row.
// WHAT IS NOT LOCKED
//  - Prose is compared as a multiset of (value, unit) per top-level block, so two fee figures
//    swapped between sentences of ONE paragraph pass. Put fee figures in tables.
//  - Spelled-out numerals (삼십일, 두 달, five months) are not parsed: numeralStyleProblems in
//    rules.ts rejects them.
// UNIT MATCHING: `none` means "no unit word attached at all". In a table cell a bare number takes
//  the unit named in its column header, in parentheses or after 단위 ("금액(원)", "Amount (KRW)").
//  Then units must be equal; a bare number matches only a bare number, except that a bare
//  translation number may stand for the master's `count`. `N times` is accepted for the master's
//  `배`. Pure functions, plain Node ESM.
import { asRendered, plainText, type RenderedBlock, type RenderedText, type TextInput } from "./render-text.ts";

export type Unit =
  | "month" | "year" | "day" | "krw" | "percent" | "claim" | "class"
  | "time" | "article" | "ratio" | "count" | "none"
  | "week" | "hour" | "minute" | "usd" | "jpy" | "cny" | "eur" | `other:${string}`;
export type Quantity = { value: string; unit: Unit; raw: string };

const NUM = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?";

function normValue(s: string): string {
  let t = s.replace(/,/g, "");
  if (t.includes(".")) t = t.replace(/0+$/, "").replace(/\.$/, "");
  return t.replace(/^0+(?=\d)/, "");
}

// ---- unit recognition (text immediately after a number) ----------------------------------------
// Korean units must end the word: followed by a non-Hangul character or a common particle, so that
// "10 일본" or "3일반" is not read as days.
const PARTICLE =
  "분|치|이내|이후|이전|이하|이상|이|가|은|는|을|를|의|에|와|과|로|으|도|만|씩|부터|까지|마다|간|째|차|내|인|입|임|짜리|당|쯤|정도|여|넘|초과|미만|기준|동안|뒤|전|후|및|또는";
const ko = (u: string) => `[ ]?(?:${u})(?:(?![가-힣])|(?=${PARTICLE}))`;
const en = (u: string) => `[ \\t]*-?[ \\t]*(?:${u})(?![A-Za-z])`;
const SUFFIX: { re: RegExp; unit: Unit }[] = [
  { re: new RegExp("^" + ko("개월"), "u"), unit: "month" },
  { re: /^[ ]?(?:か月|ヶ月|ケ月|カ月|ヵ月|个月|個月)/u, unit: "month" },
  { re: new RegExp("^" + en("months?"), "i"), unit: "month" },
  { re: new RegExp("^" + ko("년차|년"), "u"), unit: "year" },
  { re: /^[ ]?(?:年目|年間|年(?!度))/u, unit: "year" },
  { re: new RegExp("^" + en("years?"), "i"), unit: "year" },
  { re: new RegExp("^" + ko("일"), "u"), unit: "day" },
  { re: new RegExp("^" + ko("주"), "u"), unit: "week" },
  { re: /^[ ]?(?:週間|週|周)/u, unit: "week" },
  { re: new RegExp("^" + en("weeks?"), "i"), unit: "week" },
  { re: new RegExp("^" + ko("시간"), "u"), unit: "hour" },
  { re: /^[ ]?(?:時間|小时|小時)/u, unit: "hour" },
  { re: new RegExp("^" + en("hours?"), "i"), unit: "hour" },
  { re: new RegExp("^" + ko("분"), "u"), unit: "minute" },
  { re: /^[ ]?(?:分钟|分鐘)/u, unit: "minute" },
  { re: new RegExp("^" + en("minutes?"), "i"), unit: "minute" },
  { re: new RegExp("^" + en("USD|US dollars?|dollars?"), "i"), unit: "usd" },
  { re: new RegExp("^" + en("JPY|yen"), "i"), unit: "jpy" },
  { re: /^[ ]?円/u, unit: "jpy" },
  { re: new RegExp("^" + en("CNY|RMB|yuan"), "i"), unit: "cny" },
  { re: /^[ ]?元/u, unit: "cny" },
  { re: new RegExp("^" + en("EUR|euros?"), "i"), unit: "eur" },
  { re: /^[ ]?(?:日間|日(?!本)|天)/u, unit: "day" },
  { re: new RegExp("^" + en("days?"), "i"), unit: "day" },
  { re: /^[ ]?(?:韓国ウォン|ウォン|韩元|韓元)/u, unit: "krw" },
  { re: new RegExp("^" + ko("원"), "u"), unit: "krw" },
  { re: new RegExp("^" + en("KRW|won"), "i"), unit: "krw" },
  { re: /^[ \t]*%/u, unit: "percent" },
  { re: /^[ ]?(?:パーセント|퍼센트)/u, unit: "percent" },
  { re: new RegExp("^" + en("percent(?:age)?"), "i"), unit: "percent" },
  { re: new RegExp("^" + ko("항"), "u"), unit: "claim" },
  { re: new RegExp("^" + en("claims?"), "i"), unit: "claim" },
  { re: new RegExp("^" + ko("회"), "u"), unit: "time" },
  { re: /^[ ]?(?:回|次(?!第))/u, unit: "time" },
  { re: new RegExp("^" + en("times?"), "i"), unit: "time" },
  // English digit ordinals attached to the number (1st, 2nd, 3rd, 4th, 21st): the same `time` unit as
  // Korean N회째, Japanese N回目 and Chinese 第N次, so "(2nd extension)" pairs with "(2회째)". Attached only
  // (no space), so "4 the" stays a bare 4. Spelled ordinals (second, third) are not parsed, like every
  // spelled-out numeral. Korean itself reads 2회째 and 2회 alike, so an ordinal also pairs with "2 times".
  { re: /^(?:st|nd|rd|th)(?![A-Za-z])/i, unit: "time" },
  { re: /^[ ]?[条條]/u, unit: "article" },
  { re: new RegExp("^" + ko("배"), "u"), unit: "ratio" },
  { re: /^[ ]?倍/u, unit: "ratio" },
  { re: /^×(?![ \t]*(?:\d|₩|KRW|\$))/u, unit: "ratio" },
  { re: new RegExp("^" + ko("류"), "u"), unit: "class" },
  { re: /^[ ]?[類类]/u, unit: "class" },
  { re: new RegExp("^" + en("class(?:es)?"), "i"), unit: "class" },
  { re: new RegExp("^" + ko("개"), "u"), unit: "count" },
  { re: /^[ ]?[个個]/u, unit: "count" },
];
const STOP = new Set("of and or to in on at for the a an per is are be by with from than if as x plus minus times each every up within about over under after before between through".split(" "));
/** A word attached to a number that is not in the unit map: its own unit, never equal to another. */
function otherAt(rest: string): { unit: Unit; len: number } | null {
  let m = /^[ \t]?([A-Za-z]{1,20})(?![A-Za-z])/.exec(rest);
  if (m && !STOP.has(m[1].toLowerCase())) return { unit: `other:${m[1].toLowerCase()}`, len: m[0].length };
  m = new RegExp(`^([가-힣]+?)(?:${PARTICLE})?(?![가-힣])`, "u").exec(rest);
  if (m && !new RegExp(`^(?:${PARTICLE})`, "u").test(m[1])) return { unit: `other:${m[1]}`, len: m[0].length };
  return null;
}
function unitAt(rest: string): { unit: Unit; len: number } | null {
  for (const s of SUFFIX) {
    const m = s.re.exec(rest);
    if (m) return { unit: s.unit, len: m[0].length };
  }
  return null;
}

// ---- cleaning ---------------------------------------------------------------------------------
// The text is already rendered and NFKC-normalised. URLs (autolinks are text) and long hex strings
// (hashes) are not quantities; leftover list or heading markers at a line start are dropped.
const BLANK = "\u0001";
function clean(text: string): string {
  return text
    .replace(/https?:\/\/[^\s)<>\]]+|www\.[^\s)<>\]]+/g, " ")
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi, " ")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+/gm, "");
}

// ---- magnitudes -------------------------------------------------------------------------------
const KO_MAG: Record<string, number> = { 십: 1, 백: 2, 천: 3, 만: 4, 억: 8, 조: 12 };
const CJ_MAG: Record<string, number> = { 十: 1, 百: 2, 千: 3, 万: 4, 萬: 4, 亿: 8, 億: 8, 兆: 12 };
const EN_MAG: Record<string, number> = { hundred: 2, thousand: 3, k: 3, million: 6, mn: 6, m: 6, billion: 9, bn: 9, trillion: 12 };
/** A magnitude word or suffix right after a number: 36,000 million, 324,000k, 3천만, 5万. */
function magAt(rest: string): { exp: number; len: number } | null {
  let m = /^[ ]?([십백천])?([만억조])/u.exec(rest) ?? /^[ ]?([십백천])()/u.exec(rest);
  if (m) return { exp: (m[1] ? KO_MAG[m[1]] : 0) + (m[2] ? KO_MAG[m[2]] : 0), len: m[0].length };
  m = /^[ ]?([十百千])?([万萬亿億兆])/u.exec(rest) ?? /^[ ]?([十百千])()/u.exec(rest);
  if (m) return { exp: (m[1] ? CJ_MAG[m[1]] : 0) + (m[2] ? CJ_MAG[m[2]] : 0), len: m[0].length };
  m = /^[ \t]*-?[ \t]*(hundred|thousand|million|billion|trillion|bn|mn|k|m)(?![A-Za-z])/i.exec(rest);
  if (m) return { exp: EN_MAG[m[1].toLowerCase()], len: m[0].length };
  return null;
}
/** value x 10^exp as mantissa-e-exponent with no trailing zeros in the mantissa ("36000", 6 -> "36e9"). */
function sci(value: string, exp: number): string {
  const [i, f = ""] = value.split(".");
  let digits = (i + f).replace(/^0+(?=\d)/, "");
  let e = exp - f.length;
  while (digits.length > 1 && digits.endsWith("0")) {
    digits = digits.slice(0, -1);
    e++;
  }
  return `${digits}e${e}`;
}

type Hit = { at: number; q: Quantity };
function blank(w: string, a: number, b: number): string {
  return w.slice(0, a) + BLANK.repeat(b - a) + w.slice(b);
}

/** The rendered blocks as one text: prose as is, table rows as "cell | cell" lines. */
function blockText(b: RenderedBlock): string {
  return b.kind === "prose" ? b.text : b.rows.map((r) => r.join(" | ")).join("\n");
}
const allText = (r: RenderedText) => r.blocks.map(blockText).join("\n\n");

/** Every quantity in the rendered text, in reading order (code fences and inline code included). */
export function extractQuantities(text: TextInput): Quantity[] {
  return fromText(allText(asRendered(text)));
}

function fromText(text: string): Quantity[] {
  let w = clean(text);
  const hits: Hit[] = [];
  const take = (re: RegExp, f: (m: RegExpExecArray) => Hit[]) => {
    const found = [...w.matchAll(re)];
    for (const m of found) hits.push(...f(m as RegExpExecArray));
    for (const m of found) w = blank(w, m.index!, m.index! + m[0].length);
  };

  // 1. dates: one ordered tuple, never three loose numbers
  take(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g, (m) => [{ at: m.index!, q: { value: m[0], unit: "none", raw: m[0] } }]);

  // 2. a unit written before its number
  const PREFIX: [string, Unit][] = [
    [`(?:청구항(?:이|은|는|을|를|의|가)?|claims?|請求項|请求项|権利要求|权利要求)\\s*(?:제\\s*)?(${NUM})(?:\\s*(?:개|항|項|项|件))?`, "claim"],
    [`\\bclass(?:es)?\\s*(${NUM})`, "class"],
    [`百分之\\s*(${NUM})`, "percent"],
    [`100\\s*분의\\s*(${NUM})`, "percent"],
    [`100\\s*分の\\s*(${NUM})`, "percent"],
  ];
  for (const [src, unit] of PREFIX) {
    take(new RegExp(src, "giu"), (m) => [{ at: m.index!, q: { value: normValue(m[1]), unit, raw: m[0] } }]);
  }

  // "per claim" / "each claim" / 청구항마다 state one claim
  take(
    /청구항(?:마다|당|별)|매\s*청구항|請求項(?:ごと|毎|あたり|当たり)|每(?:项|個|个|項)?(?:权利要求|請求項)|\b(?:per|each|every)\s+claims?\b/giu,
    (m) => [{ at: m.index!, q: { value: "1", unit: "claim", raw: m[0] } }],
  );

  // 3. article references: digits compared by value whatever the wording (제81조의3제1항,
  //    Article 81-3(1), 第81条の3第1項, 第81条之3第1款)
  const ART = [
    /제\s*\d+\s*조(?:\s*의\s*\d+)*(?:\s*제\s*\d+\s*[항호목])*/gu,
    /제\s*\d+\s*[항호목]/gu,
    /\b(?:Articles?|Arts?\.)\s*\d+(?:\s*[-–]\s*\d+)*(?:\s*\(\d+\))*/giu,
    /§§?\s*\d+(?:\s*[-–]\s*\d+)*(?:\s*\(\d+\))*/gu,
    /\b(?:paragraphs?|para\.?)\s*\(?\d+\)?/giu,
    /第\s*\d+\s*[条條](?:\s*[のノ之]\s*\d+)*(?:\s*第\s*\d+\s*[項项款号號])*/gu,
    /第\s*\d+\s*[項项款号號]/gu,
  ];
  for (const re of ART) {
    take(re, (m) => {
      const out: Hit[] = [];
      for (const d of m[0].matchAll(/\d+/g)) {
        out.push({ at: m.index! + d.index!, q: { value: normValue(d[0]), unit: "article", raw: m[0] } });
      }
      return out;
    });
  }

  // 4. everything else: a number plus the unit right after it, else a currency / year-month-day
  //    word before it, else any other attached word (unit `other:<word>`), else `none`.
  const nums = [...w.matchAll(new RegExp(NUM, "g"))];
  // a magnitude word belongs to the number; the unit comes after it ("KRW 36,000 million", "3조 원")
  const mag = nums.map((m) => magAt(w.slice(m.index! + m[0].length, m.index! + m[0].length + 20)));
  const after = (i: number) => nums[i].index! + nums[i][0].length + (mag[i]?.len ?? 0);
  const suf = nums.map((_, i) => unitAt(w.slice(after(i), after(i) + 40)));
  const unit: (Unit | null)[] = suf.map((x) => x?.unit ?? null);
  const len: number[] = suf.map((x, i) => (mag[i]?.len ?? 0) + (x?.len ?? 0));
  const PRE: [RegExp, Unit][] = [
    [/(?:₩|KRW|\bwon|원)[ \t]*$/i, "krw"],
    [/(?:US\$|\$|USD)[ \t]*$/i, "usd"],
    [/(?:¥|JPY|円)[ \t]*$/i, "jpy"],
    [/(?:CNY|RMB)[ \t]*$/i, "cny"],
    [/(?:€|EUR)[ \t]*$/i, "eur"],
    [/(?:£|GBP)[ \t]*$/i, "other:gbp"],
    [/×$/, "ratio"],
    [/\byears?[ \t]+$/i, "year"],
    [/\bmonths?[ \t]+$/i, "month"],
    [/\bdays?[ \t]+$/i, "day"],
  ];
  nums.forEach((m, i) => {
    if (unit[i]) return;
    const before = w.slice(Math.max(0, m.index! - 10), m.index!);
    const p = PRE.find(([re]) => re.test(before));
    if (p) unit[i] = p[1];
  });
  const rangeGap = (i: number) =>
    !mag[i] && /^(?:[ \t]*[~〜–][ \t]*|-)$/.test(w.slice(nums[i].index! + nums[i][0].length, nums[i + 1].index!));
  for (let i = nums.length - 2; i >= 0; i--) if (!unit[i] && unit[i + 1] && rangeGap(i)) unit[i] = unit[i + 1];
  for (let i = 1; i < nums.length; i++) if (!unit[i] && unit[i - 1] && rangeGap(i - 1)) unit[i] = unit[i - 1];
  nums.forEach((m, i) => {
    if (unit[i]) return;
    const o = otherAt(w.slice(after(i), after(i) + 40));
    if (o) {
      unit[i] = o.unit;
      len[i] = (mag[i]?.len ?? 0) + o.len;
    }
  });
  nums.forEach((m, i) => {
    const start = m.index!;
    const end = start + m[0].length + len[i];
    const value = mag[i] ? sci(normValue(m[0]), mag[i]!.exp) : normValue(m[0]);
    hits.push({ at: start, q: { value, unit: unit[i] ?? "none", raw: w.slice(start, end).replace(/\u0001/g, "") } });
  });

  return hits.sort((a, b) => a.at - b.at).map((h) => h.q);
}

// ---- comparing --------------------------------------------------------------------------------
const show = (q: Quantity) => `${q.value} ${q.unit}`;

// A unit named in a table column header, in parentheses or after 단위: "금액(원)", "Amount (KRW)",
// "기간 (개월)", "Fee [USD, per claim]", "단위: 원".
const HEADER_UNITS: [RegExp, Unit][] = [
  [/^(?:원|KRW|₩|won|ウォン|韩元|韓元)$/i, "krw"],
  [/^(?:USD|US\$|\$|dollars?)$/i, "usd"],
  [/^(?:JPY|¥|円|yen)$/i, "jpy"],
  [/^(?:CNY|RMB|元|yuan)$/i, "cny"],
  [/^(?:EUR|€|euros?)$/i, "eur"],
  [/^(?:%|퍼센트|percent|パーセント)$/i, "percent"],
  [/^(?:개월|months?|か月|ヶ月|ケ月|个月|個月)$/i, "month"],
  [/^(?:년|years?|年)$/i, "year"],
  [/^(?:일|days?|日|天)$/i, "day"],
  [/^(?:주|weeks?|週|周)$/i, "week"],
  [/^(?:회|times?|回|次)$/i, "time"],
  [/^(?:항|claims?|請求項|权利要求)$/i, "claim"],
  [/^(?:류|class(?:es)?|類|类)$/i, "class"],
  [/^(?:개|건|count|件|个|個)$/i, "count"],
];
function headerUnit(header: string | undefined): Unit | null {
  if (!header) return null;
  const parts = [...header.matchAll(/[(（\[［]([^)）\]］]+)[)）\]］]/g)].map((m) => m[1]);
  const d = /단위\s*[:：]?\s*([^\s,)）]+)/.exec(header);
  if (d) parts.push(d[1]);
  for (const p of parts) {
    for (const tok of p.split(/[\s,，/、;·]+/)) {
      const hit = HEADER_UNITS.find(([re]) => re.test(tok.trim()));
      if (hit) return hit[1];
    }
  }
  return null;
}

/**
 * Multiset comparison on (value, unit). A bare number in a table cell first takes its own column
 * header's unit (master header for the master, translation header for the translation). Then equal
 * units pair (the master's `배` also takes `N times`), and a bare translation number may stand for a
 * master `count`. A bare master number pairs only with a bare translation number.
 */
function diff(a: Quantity[], b: Quantity[], mHeader?: string, tHeader?: string): { onlyA: Quantity[]; onlyB: Quantity[] } {
  const withHeader = (q: Quantity, u: Unit | null): Quantity => (u && q.unit === "none" && !q.value.includes("-") ? { ...q, unit: u } : q);
  const mu = headerUnit(mHeader);
  const tu = headerUnit(tHeader);
  const A = a.map((q) => withHeader(q, mu));
  const B = b.map((q) => withHeader(q, tu));
  const pair = (ok: (x: Quantity, y: Quantity) => boolean) => {
    for (let i = A.length - 1; i >= 0; i--) {
      const j = B.findIndex((y) => A[i].value === y.value && ok(A[i], y));
      if (j >= 0) {
        A.splice(i, 1);
        B.splice(j, 1);
      }
    }
  };
  pair((x, y) => x.unit === y.unit);
  pair((x, y) => x.unit === "ratio" && y.unit === "time");
  pair((x, y) => x.unit === "count" && y.unit === "none");
  return { onlyA: A, onlyB: B };
}

const snippet = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 30);
const list = (q: Quantity[]) => (q.length ? q.map((x) => `${show(x)} ("${x.raw}")`).join(", ") : "nothing");

function cmp(label: string, m: string, t: string, problems: string[], mHeader?: string, tHeader?: string) {
  const { onlyA, onlyB } = diff(fromText(m), fromText(t), mHeader, tHeader);
  if (onlyA.length || onlyB.length) {
    const hints = onlyA
      .filter((x) => onlyB.some((y) => y.value === x.value && y.unit === "none"))
      .map((x) => ` (unit missing in translation: "${x.raw}" -> bare ${x.value})`);
    problems.push(
      `${label}: master has ${list(onlyA)} that the translation lacks; translation has ${list(onlyB)} that the master lacks${hints.join("")}`,
    );
  }
}

/** Compare a translation with the master. Tables row by row and cell by cell, prose as multisets. */
export function compareToMaster(masterBody: TextInput, body: TextInput): { ok: boolean; problems: string[] } {
  const MR = asRendered(masterBody);
  const TR = asRendered(body);
  const M = MR.blocks;
  const T = TR.blocks;
  const problems: string[] = [];
  const shape = (b: RenderedBlock[]) => b.map((x) => x.kind).join(",");
  if (shape(M) !== shape(T)) {
    problems.push(`block structure differs: master has ${M.length} blocks (${shape(M)}), translation has ${T.length} (${shape(T)}); blocks cannot be paired`);
    cmp("whole document", allText(MR), allText(TR), problems);
    return { ok: false, problems };
  }
  M.forEach((mb, i) => {
    const tb = T[i];
    if (mb.kind === "prose" && tb.kind === "prose") {
      cmp(`block ${i + 1} ("${snippet(mb.text)}")`, mb.text, tb.text, problems);
    } else if (mb.kind === "table" && tb.kind === "table") {
      const name = `table in block ${i + 1}`;
      if (mb.rows.length !== tb.rows.length) {
        problems.push(`${name}: master has ${mb.rows.length} rows, translation has ${tb.rows.length}`);
      }
      for (let r = 0; r < Math.min(mb.rows.length, tb.rows.length); r++) {
        const mr = mb.rows[r];
        const tr = tb.rows[r];
        const rl = `${name}, row ${r + 1} ("${snippet(mr[0] ?? "")}")`;
        if (mr.length !== tr.length) {
          problems.push(`${rl}: master has ${mr.length} cells, translation has ${tr.length}`);
          continue;
        }
        mr.forEach((c, k) => cmp(`${rl}, column ${k + 1}`, c, tr[k], problems, r > 0 ? mb.rows[0][k] : undefined, r > 0 ? tb.rows[0][k] : undefined));
      }
    }
  });
  return { ok: problems.length === 0, problems };
}

/**
 * Body quantities that no fact claim states with the same value AND the same unit (`none` only
 * covers `none`). The body is a guide body (Markdown) or a RenderedText; claims are plain text.
 */
export function unsourcedQuantities(body: TextInput, claims: (string | RenderedText)[]): string[] {
  const sourced = claims.flatMap((c) => extractQuantities(typeof c === "string" ? plainText(c) : c));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of extractQuantities(body)) {
    const ok = sourced.some((s) => s.value === q.value && s.unit === q.unit);
    const key = show(q);
    if (!ok && !seen.has(key)) {
      seen.add(key);
      out.push(`${key} ("${q.raw}")`);
    }
  }
  return out;
}
