// lib/content/rules.ts
// Text rules for guides: house style, unresolved markers, numerals, advertising limits, glossary.
// Pure functions: no fs, no framework imports, plain Node ESM (explicit .ts imports only).
//
// ADVERTISING: the lint below is a TRIPWIRE, not the control. A regex cannot decide whether a
// sentence is an advertisement under the Korean Patent Attorney Act art. 8-5; the attorney's
// checklist (the review pack) is the control. A miss here is expected, and a hit can be waived
// in its sentence with `<!-- allow-ad: reason -->`. Every waiver is listed by `waivers()` so the
// reviewing attorney sees it. Never describe a green lint as "compliant".
//
// NUMERALS: the spelled-number check (numeralStyleProblems) is a TRIPWIRE too, with known gaps: it
// flags a conservative list of spelled-out forms (일백만 원, 석 달, 삼년, 1년 반, 十二万韩元, twice, a
// month, two-thirds ...) so the number lock can see digits, but it cannot know every way to write a
// quantity. The attorney's read of the pack is the control.
import type { Lang } from "./schema.ts";
import { LANGS } from "./schema.ts";
import { asRendered, cleanText, plainText, renderText, renderWaived, type TextInput } from "./render-text.ts";

export type { TextInput };

/** A house term. Only ko is required; a language without a rendering is not checked for that language. */
export type GlossaryEntry = { ko: string; en?: string; ja?: string; zh?: string; note?: string };

// ---- normalising ------------------------------------------------------------------------------
// Every rule reads the RENDERED text (lib/content/render-text.ts): what the site shows, parsed by
// the same Markdown pipeline, with invisible characters removed and NFKC applied. A string argument
// is a guide body (Markdown); a field shown as plain text (title, description, source label) is
// passed as plainText(field) by the gate.

/** The rendered text, one leaf block (paragraph, heading, cell, code block) per line. */
export function stripForLint(md: TextInput): string {
  return asRendered(md).segments.join("\n");
}

const URL_RE = /https?:\/\/[^\s)<>\]]+/g;

export function urlsIn(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => m[0].replace(/[.,;:]+$/, ""));
}

// ---- dates ------------------------------------------------------------------------------------
// Dates are written 2026-01-31 in every language so they can be compared mechanically.
const MONTHS =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATE_STYLE: { re: RegExp; msg: string }[] = [
  { re: /\b\d{4}\s*[./]\s*\d{1,2}\s*[./]\s*\d{1,2}\b/, msg: "write dates as YYYY-MM-DD, not 2026. 12. 31. or 2026/12/31" },
  { re: /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/, msg: "write dates as YYYY-MM-DD, not 12/31/2026" },
  { re: new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTHS}\\b\\.?(?:,?\\s*\\d{4})?`), msg: "write dates as YYYY-MM-DD, not '31 December 2026'" },
  { re: new RegExp(`\\b${MONTHS}\\b\\.?\\s*(?:\\d{1,2}(?:st|nd|rd|th)?\\b|,?\\s*\\d{4}\\b)`), msg: "write dates as YYYY-MM-DD, not month names" },
  { re: /\d{4}\s*년/, msg: "write dates as YYYY-MM-DD, not 'N년'" },
  { re: /\d{1,2}\s*월/, msg: "write dates as YYYY-MM-DD, not 'N월'" },
  { re: /(?:令和|平成|昭和)\s*(?:\d+|元)\s*年/, msg: "write dates as YYYY-MM-DD, not a Japanese era year" },
  { re: /\d{4}\s*年/, msg: "write dates as YYYY-MM-DD, not 'N年'" },
  { re: /\d{1,2}\s*月/, msg: "write dates as YYYY-MM-DD, not 'N月'" },
];

export function dateStyleProblems(text: TextInput): string[] {
  const segs = asRendered(text).segments.map((t) => t.replace(URL_RE, " "));
  return DATE_STYLE.filter((d) => segs.some((t) => d.re.test(t))).map((d) => d.msg);
}

// ---- unresolved markers -----------------------------------------------------------------------
// A marker is a BRACKET form: [확인 필요: ...], [verify: ...], [citation needed], ［要確認］, 【要確認】,
// [TBC], [미정], [추후 확인], [TODO ...]. Plain parentheses are ordinary prose in English ("(verify
// with the office)", "(confirm with KIPO)"), so in parentheses only the CJK marker words count:
// (확인 필요), （要確認）. Bare TODO/TBD/FIXME and a bare "확인 필요" (also "※ 확인 필요") always count.
// A guide body is scanned twice: the rendered text AND the raw source lines, so a reference-link
// definition cannot turn a marker into an invisible link target or label.
const OPEN_WORDS = "(?:번역\\s*필요|확인\\s*필요|검토\\s*필요|확인\\s*요망|추후\\s*확인|미정|要確認|要确认|待确认|待確認|TODO|TBD|TBC|FIXME|CONFIRM|citation\\s+needed|verify)";
const CJK_OPEN_WORDS = "(?:번역\\s*필요|확인\\s*필요|검토\\s*필요|확인\\s*요망|추후\\s*확인|要確認|要确认|待确认|待確認)";
const PLACEHOLDER: RegExp[] = [
  new RegExp(`[\\[［【〔]\\s*${OPEN_WORDS}[^\\]］】〕]*[\\]］】〕]`, "gi"),
  new RegExp(`[(（]\\s*${CJK_OPEN_WORDS}[^)）]*[)）]`, "g"),
];
const BARE_PLACEHOLDER: RegExp[] = [
  /\b(?:TODO|FIXME|TBD|TBC)\b\s*:?[^\n]{0,20}/g,
  /※\s*확인\s*필요|(?<![가-힣])확인\s*필요(?![가-힣])/g,
  // the skeleton of `content:translate-prep` marks untranslated text "[번역 필요: ...]"; a link label loses its brackets when rendered
  /(?<![가-힣])번역\s*필요(?![가-힣])/g,
];

/** A draft may carry an open marker where a fact is still open. A published page may not. */
export function placeholderProblems(text: TextInput): string[] {
  const seen = new Set<string>();
  const lines = [...asRendered(text).segments];
  if (typeof text === "string") lines.push(...cleanLines(text));
  for (let t of lines) {
    for (const re of PLACEHOLDER) {
      for (const m of t.matchAll(re)) seen.add(m[0].trim());
      t = t.replace(re, (x) => " ".repeat(x.length)); // a bare word inside a bracket marker is the same marker
    }
    for (const re of BARE_PLACEHOLDER) for (const m of t.matchAll(re)) seen.add(m[0].trim());
  }
  return [...seen].map((x) => `unresolved marker: ${x}`);
}
/** The raw source lines of a body, cleaned like the rendered text (invisible characters, NFKC). */
const cleanLines = (md: string) => cleanText(md.replace(/\r\n?/g, "\n")).split("\n");

// ---- numerals ---------------------------------------------------------------------------------
// Quantities are written with ASCII digits, so the number lock can see them. Spelled numbers in any
// of the four languages are flagged in every file (a Korean file can quote English, and so on).
// THIS IS A TRIPWIRE with known gaps: it is a conservative list of spelled-out forms (Sino-Korean and
// native Korean numbers with their counters, formal CJK numerals, English number words, fractions and
// "half"/"twice"-style words), not a parser of every way to write a number. The attorney's read of the
// pack is the control. Korean guards against words that only look like numbers: 이사회, 사건, 구분,
// 사회, 사원, 일원, 이번, 여러분, 반드시 ... are not flagged; "한 번에" is flagged on purpose.
// A decimal digit that is not ASCII after NFKC (Arabic-Indic ٣, Devanagari ३ ...) is flagged too.
const KO_PART = "간|이내|동안|의|이|가|은|는|을|를|에|에서|로|으로|부터|까지|만|만에|도|째|분|치|마다|씩|내|후|전|과|와|차|쯤|정도|가량|여|당|인|일|이상|이하|미만|초과|입니다|입니까";
const KO_END = `(?:(?![가-힣])|(?=(?:${KO_PART})(?![가-힣]))|(?=(?:입니|이었|였|이에|이지|이므|이라|이어|이니|이나|이면|이며|이고)))`;
const SINO_G = "(?:[일이삼사오육칠팔구]?천)?(?:[일이삼사오육칠팔구]?백)?(?:[이삼사오육칠팔구]?십)?[일이삼사오육칠팔구]?";
const SINO_OK = new RegExp(`^(?:${SINO_G}억)?(?:${SINO_G}만)?${SINO_G}$`);
const KO_SINO = new RegExp(`(?<![가-힣])([일이삼사오육칠팔구십백천만억]+)(여)?(\\s*)(개월|주일|시간|퍼센트|프로|원|일|년|월|주|건|회|개|명|배|분|달|번|%)${KO_END}`, "g");
const NATIVE = "(?:열|스물|서른|마흔|쉰|예순|일흔|여든|아흔)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)|두세|서너|세네|네다섯|대여섯|너덧|다섯|여섯|일곱|여덟|아홉|스무|스물|서른|마흔|쉰|예순|일흔|여든|아흔|열|한|두|세|네";
const KO_NATIVE = new RegExp(`(?<![가-힣])(?:${NATIVE})\\s*(?:달|해|주일|주|번|차례|배|개월|개|명|건|시간|분|날|살|권|장|통)${KO_END}`, "g");
const KO_NATIVE_MORE = new RegExp(`(?<![가-힣])(?:(?:석|넉)\\s*(?:달|자|냥|섬)|여러\\s*(?:번|차례|달|해|개월|명|건|날|시간|주))${KO_END}`, "g");
const KO_WORDS = new RegExp(`(?<![가-힣])(?:하루|이틀|사흘|나흘|닷새|엿새|이레|여드레|아흐레|열흘|보름|일주일|절반|반년|반나절|갑절|곱절)${KO_END}`, "g");
// fractions and vague magnitudes next to a unit or money; 반 ("half") after a unit, after 의, or as 반액/반값
const KO_FRACTION = new RegExp(`(?<![가-힣])[일이삼사오육칠팔구십백천]+\\s*분의\\s*[일이삼사오육칠팔구십백천]+${KO_END}|(?<![가-힣])수(?:십|백|천|만|억)+\\s*(?:원|개월|년|일|건|명|회|배|퍼센트|%|번|시간|분|개|달|주)${KO_END}|\\d\\s*(?:년|개월|시간|주|일|달)\\s*반${KO_END}|의\\s*반(?:만|으로|을|이|은|에|도)?(?![가-힣])|(?<![가-힣])반(?:액|값)${KO_END}`, "g");

/** May this Sino-Korean match be flagged? (guards against ordinary words: 사건, 구분, 이번 달, 사회 ...) */
const NOSPACE: Record<string, string> = {
  년: "일이삼사오육칠팔구", 개월: "일이삼사오육칠팔구", 주일: "일이삼사오육칠팔구", 퍼센트: "일이삼사오육칠팔구", "%": "일이삼사오육칠팔구",
  일: "삼사육칠팔구", 주: "삼오육칠팔", 달: "일삼사오육칠팔구", 번: "일삼오육칠팔구", 회: "일삼오칠팔", 건: "일삼오육칠팔구",
  원: "삼오육칠팔", 시간: "일삼사오육칠팔구", 분: "일삼사오육칠팔",
};
const WITH_SPACE_I = new Set(["개월", "년", "주일", "퍼센트", "%"]); // 이 (this) + 건/일/시간 is ordinary prose
function koSinoOk(num: string, yeo: string | undefined, space: string, unit: string): boolean {
  if (!SINO_OK.test(num)) return false; // 이사회 is not 2-4 meetings
  if (num.length >= 2) return true;
  if ("십백천만억".includes(num)) return space.length > 0 || !(unit === "분" || (num === "만" && unit === "일")); // 십분 (fully), 만일 (if)
  if (num === "이") return space.length > 0 && WITH_SPACE_I.has(unit);
  if (yeo || space.length > 0) return true;
  return (NOSPACE[unit] ?? "").includes(num);
}

const CJK_NUM = "[一二三四五六七八九十百千万萬億亿两兩廿卅壹壱贰貳弐叁參参肆伍陆陸柒捌玖拾佰仟〇零]";
const EN_NUM = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand";
const EN_ORD = "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth";
const NUMERAL: Record<Lang, RegExp[]> = {
  ko: [KO_NATIVE, KO_NATIVE_MORE, KO_WORDS, KO_FRACTION],
  ja: [
    new RegExp(`(?<![0-9０-９])${CJK_NUM}+\\s*(?:か月|ヶ月|ケ月|カ月|ヵ月|箇月|年|日|月|円|件|回|倍|週間|時間|韓国ウォン|ウォン)`, "g"),
    /半(?:年|月|日|額|減)|一両日/g,
  ],
  zh: [
    new RegExp(`(?<![0-9])${CJK_NUM}+\\s*(?:个月|個月|年|日|天|元|件|周|週|倍|次|小时|小時|分钟|分鐘|韩元|韓元|韩币|韓幣)`, "g"),
    /半(?:年|个月|個月|天|价|價|额|額)|[减減]半/g,
  ],
  en: [
    new RegExp(`\\b(?:${EN_NUM})\\b[-\\s]+(?:calendar\\s+|business\\s+|working\\s+)?(?:days?|weeks?|months?|years?|hours?|times|percent|dollars|won|yen|claims?)\\b`, "gi"),
    /\bhalf\b|\bhalves\b|\b(?:a\s+)?fortnights?\b|\ba\s+(?:year|month)\s+and\s+a\s+half\b|\band\s+a\s+half\b|\ba\s+dozen\b/gi,
    /\b(?:a|an|one|a\s+single|a\s+full)\s+(?:calendar\s+|business\s+|working\s+|full\s+)?(?:day|week|month|year|hour|decade)\b(?![-'’]\w)/gi,
    /\b(?:twice|thrice|doubled|tripled|quadrupled)\b|\b(?:double|triple|quadruple)\s+(?:the|its|their|that|this|your|our)\b/gi,
    new RegExp(`\\b(?:${EN_ORD})\\s+(?:calendar\\s+)?(?:days?|weeks?|months?|years?|anniversary)\\b`, "gi"),
    /\b(?:a|one|three)\s+quarters?\b|\b(?:one|two|three|four|five|six|seven|eight|nine)[-\s](?:halves|thirds?|quarters?|fourths?|fifths?|sixths?|eighths?|tenths?)\b/gi,
  ],
};
/** A decimal digit (Unicode Nd) that is not ASCII 0-9; the text is already NFKC (full-width digits are ASCII by then). */
const NON_ASCII_DIGIT = /[^\P{Nd}0-9]+/gu;

/** Quantities are written with ASCII digits (4 months, not four months; 2개월, not 두 달; 30, not ٣٠). */
export function numeralStyleProblems(text: TextInput, lang: Lang): string[] {
  const out = new Set<string>();
  const order = [lang, ...LANGS.filter((l) => l !== lang)];
  for (const t of asRendered(text).segments) {
    for (const m of t.matchAll(NON_ASCII_DIGIT)) out.add(`use ASCII digits: "${m[0]}"`);
    for (const m of t.matchAll(KO_SINO)) if (koSinoOk(m[1], m[2], m[3], m[4])) out.add(`use Arabic digits: "${m[0]}"`);
    for (const l of order) for (const re of NUMERAL[l]) for (const m of t.matchAll(re)) out.add(`use Arabic digits: "${m[0]}"`);
  }
  return [...out];
}

// ---- advertising (Patent Attorney Act art. 8-5) -----------------------------------------------
type AdRule = { rule: string; re: RegExp };
const AD_NUM = "\\d{1,3}(?:\\.\\d+)?\\s*%";

const AD: Record<Lang, AdRule[]> = {
  ko: [
    { rule: "AD-RATE", re: /(?:승소|등록|성공|인용|합격|허여|인정)\s*(?:[률율]|확[률율])(?!\s*통계)|\d{1,3}\s*%\s*(?:의\s*)?(?:등록|승소|성공|인용)\s*(?:률|확률|을|를|됩|하)/ },
    { rule: "AD-SUPERLATIVE", re: /(?:대한민국|국내|업계|세계|전국|아시아)\s*(?:최고|1\s*위|일등|제일|유일|최상|톱|탑|최대\s*(?:규모|사무소|법인))|최고\s*(?:의\s*)?(?:특허|변리|사무소|법인|전문|수준|품질|서비스|실력|명문)|No\.?\s*1\b|#\s*1(?!\d)|넘버\s*원|(?<![\d.,])1\s*위(?!원)|(?<![가-힣])일등(?!급)|압도적|독보적|최상급/ },
    { rule: "AD-GUARANTEE", re: /(?:등록|승소|성공|결과|합격|허여|권리)\s*(?:을|를|은|는|이|가)?\s*(?:100\s*%\s*)?(?:보장|확약|약속)|\d{1,3}\s*%\s*(?:를\s*|을\s*)?보장|전액\s*환불|환불\s*(?:보장|해\s*드)|100\s*%\s*환불/ },
    { rule: "AD-PRICE", re: /최저가|최저\s*(?:수수료|가격)|가장\s*(?:저렴|싼)|무료\s*재(?:출원|심사)|할인\s*(?:권|쿠폰|이벤트)|특가|파격/ },
    { rule: "AD-COMPARE", re: /(?:타|다른|여타|경쟁)\s*(?:특허\s*)?(?:사무소|변리사|법인|업체)|(?:사무소|변리사|법인|업체)\s*보다/ },
    { rule: "AD-EXPECT", re: /반드시\s*(?:등록|승소|받|성공|인정)|틀림없이|확실히\s*(?:등록|승소|성공)|100\s*%\s*(?:등록|승소|성공|인용)/ },
  ],
  en: [
    { rule: "AD-RATE", re: new RegExp(`\\b(?:success|grant|allowance|registration|win|approval)\\s+rate\\b(?!\\s+statistics)|${AD_NUM}\\s+of\\s+(?:our|my|the\\s+firm's)\\s+[^.]{0,40}\\b(?:granted|allowed|approved|registered|succe\\w+)`, "i") },
    { rule: "AD-SUPERLATIVE", re: /\b(?:best|top|leading|foremost|premier|top-ranked|highest[- ]rated|most\s+(?:experienced|trusted|successful))\s+(?:[\w-]+\s+){0,2}?(?:firms?|attorneys?|agency|agencies|lawyers?)\b|\bNo\.?\s*1\b|#1\b|\bnumber[- ]one\b|\btop-ranked\b/i },
    { rule: "AD-GUARANTEE", re: /\bguarantee[sd]?\b|\bno\s+(?:win|result|success)s?[,\s]+no\s+fee\b|\bmoney[- ]back\b|\bfull\s+refund\b/i },
    { rule: "AD-PRICE", re: /\blowest\s+(?:price|fee|cost)s?\b|\bcheapest\b|\bfree\s+re-?filing\b|\bdiscount\s+(?:coupon|code)\b|\bunbeatable\b/i },
    { rule: "AD-COMPARE", re: /\bcheaper\s+than\b|\bunlike\s+(?:other|most|many)\s+(?:(?:law|patent|IP)\s+)?(?:firms|attorneys|agencies|lawyers)\b|\b(?:better|faster|lower)\s+than\s+(?:other|competing|most)\b|\bcompared\s+(?:with|to)\s+(?:other|competing)\s+(?:\w+\s+)?(?:firms|attorneys)\b/i },
    { rule: "AD-EXPECT", re: /\b100\s*%\s+(?:success|registration|grant|win)|\b(?:certain|sure)\s+to\s+(?:be\s+)?(?:granted|registered|win)\b|\bwill\s+(?:definitely|certainly|surely)\s+(?:be\s+)?(?:granted|registered|win)\b|\bassured\b/i },
  ],
  ja: [
    { rule: "AD-RATE", re: /(?:登録|成功|勝訴|認容|許可|特許査定)\s*率(?!\s*統計)|\d{1,3}\s*%\s*(?:の)?(?:登録|成功|勝訴)/ },
    { rule: "AD-SUPERLATIVE", re: /(?:業界|国内|世界|日本)\s*(?:トップ|最高|一位|1位|最大手|最大|No\.?\s*1)|トップクラス|圧倒的|No\.?\s*1\b|ナンバー\s*(?:1|ワン)|最高水準|最高品質/ },
    { rule: "AD-GUARANTEE", re: /保証(?!金)|返金/ },
    { rule: "AD-PRICE", re: /最安|最低価格|無料再出願|格安|激安|割引(?:券|クーポン)|キャンペーン価格/ },
    { rule: "AD-COMPARE", re: /他の?(?:事務所|弁理士|法人)(?:と|より)(?:比べ|比較|安|も)|(?:事務所|弁理士)より(?:も)?(?:安|低|早)|競合事務所/ },
    { rule: "AD-EXPECT", re: /(?:100\s*%|必ず|確実に|間違いなく)\s*(?:の)?(?:登録|成功|勝訴|認められ|取得)/ },
  ],
  zh: [
    { rule: "AD-RATE", re: /(?:注册|授权|成功|胜诉|註冊|授權|勝訴|通过|通過)\s*率(?!\s*(?:统计|統計))|\d{1,3}\s*%\s*(?:的)?(?:成功|授权|授權|注册|註冊)/ },
    { rule: "AD-SUPERLATIVE", re: /(?:业界|業界|业内|業內|国内|國內|全球|行业|行業)\s*(?:第一|最好|最强|最強|领先|領先|首选|首選|龙头|龍頭|顶尖|頂尖)|No\.?\s*1\b|排名第一|最专业|最專業/ },
    { rule: "AD-GUARANTEE", re: /保[证證](?!金)|包(?:过|過|通过|通過|授权|授權|注册|註冊|成功)|全额退款|全額退款|退款/ },
    { rule: "AD-PRICE", re: /最低价|最低價|最便宜|最优惠|最優惠|免费重新申请|免費重新申請|折扣券|特价|特價/ },
    { rule: "AD-COMPARE", re: /(?:与|與)其他(?:事务所|事務所|律师|律師)(?:相比|比)|比其他(?:事务所|事務所|律师|律師)|(?:竞争|競爭)对手|競爭對手/ },
    { rule: "AD-EXPECT", re: /(?:一定|必定|肯定|百分之百|100\s*%)\s*(?:能|会|會)?\s*(?:注册|註冊|成功|胜诉|勝訴|授权|授權|通过|通過)/ },
  ],
};

// A disclaimer ("does not guarantee ...") must not trip the guarantee and expectation rules. The
// negation must be GRAMMATICALLY attached to the matched phrase: the same verb phrase, nothing but
// particles, auxiliaries and a few adverbs in between. A negation in another clause, or across a
// sentence end, dash, colon or semicolon, does not exempt ("등록 보장 – 불가능은 없습니다",
// "No risk: your grant is guaranteed" are flagged).
//   ko/ja: right after the match;  en/zh: right before it.
const NEGATED: Record<Lang, { before?: RegExp; after?: RegExp }> = {
  ko: {
    after: /^(?:\s*(?:을|를|은|는|이|가|도|만은))?\s*(?:(?:하|되|해\s*드리|해드리|드리|리)지\s*(?:는|도|를)?\s*(?:않|못)|(?:할|될|해\s*드릴|해드릴|드릴|릴|받을)\s*수\s*(?:는|도)?\s*없|(?:하는|되는|된|한|받는)\s*것(?:은|이)?\s*(?:아니|아닙)|아니|아닙|불가|없)/,
  },
  en: {
    before: /(?:\b(?:not|never|no|cannot|without)|n't)\s+(?:(?:be|been|being|a|an|any|necessarily|always|automatically|itself|by\s+itself|in\s+itself|legally|explicitly|expressly|implicitly)\s+){0,3}$/i,
  },
  ja: { after: /^(?:は|も|を)?(?:する|される|され|し|いたし|致し|でき|出来|でき(?:る|ます))?(?:ものでは|わけでは|ことは|では)?(?:ありません|ない|ません|かねます|しかねます)/ },
  // zh: a negation earlier in the same clause ("不构成对授权结果的保证"), except 不仅/不但/不只...;
  // a clause ends at any comma, stop, semicolon, colon or dash.
  zh: { before: /(?:不(?!仅|僅|但|只|论|論|管)|并不|並不|无法|無法|未|没有|沒有)[^,，。;；、!?！？:：—–]*$/ },
};
const NEGATABLE = new Set(["AD-GUARANTEE", "AD-EXPECT"]);

export type AdOptions = { includeWaived?: boolean };

type Hit = { rule: string; excerpt: string };

// What the ad rules match against (the lint only; the stored text, the hash and the number lock are
// untouched): quotes and brackets are removed ('국내 "최고"의' reads 국내 최고의), a hyphen, dash, dot,
// middle dot or underscore between two Hangul syllables is removed ('보-장' reads 보장), and for the
// English rules Cyrillic and Greek look-alikes of Latin letters are folded ('guаrantee' with a
// Cyrillic а reads guarantee). Still a tripwire: wording variants get past it, the attorney's checklist
// is the control.
const QUOTES = /["“”„‟«»‹›「」『』《》〈〉()（）[\]［］{}【】〔〕]|(?<![A-Za-z])['‘’]|['‘’](?![A-Za-z])/g; // an apostrophe inside a word (don't) stays
const HANGUL_JOIN = /(?<=[가-힣])[-‐‑‒–—_·ㆍ・.]+(?=[가-힣])/g;
const LOOKALIKE: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X",
  ο: "o", α: "a", Ο: "O", Α: "A",
};
const LOOKALIKE_RE = new RegExp(`[${Object.keys(LOOKALIKE).join("")}]`, "g");
const adView = (seg: string) => seg.replace(QUOTES, "").replace(HANGUL_JOIN, "");
const latinView = (seg: string) => seg.replace(LOOKALIKE_RE, (c) => LOOKALIKE[c]);

/**
 * Lint one rendered segment (a whole paragraph, heading, cell or code block, line breaks folded)
 * with the rules of ALL four languages. One hit per rule per segment.
 */
function lintSegment(raw: string): Hit[] {
  const out: Hit[] = [];
  const done = new Set<string>();
  const view = adView(raw);
  const latin = latinView(view);
  for (const lang of LANGS) {
    const seg = lang === "en" ? latin : view;
    for (const { rule, re } of AD[lang]) {
      if (done.has(rule)) continue;
      const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
      for (const m of seg.matchAll(g)) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        if (NEGATABLE.has(rule)) {
          const n = NEGATED[lang];
          if (n.before && n.before.test(seg.slice(Math.max(0, start - 60), start))) continue;
          if (n.after && n.after.test(seg.slice(end, end + 24))) continue;
        }
        out.push({ rule, excerpt: seg.slice(Math.max(0, start - 12), end + 12).trim() });
        done.add(rule);
        break;
      }
    }
  }
  return out;
}

function lintRendered(r: { segments: string[] }): Hit[] {
  return r.segments.flatMap(lintSegment);
}

// ---- waivers ----------------------------------------------------------------------------------
// `<!-- allow-ad: reason -->` waives the ad hits in ONE sentence of the block it sits in: the sentence
// the comment is in, or the one it directly follows. Other claims in the same paragraph stay flagged,
// and a sentence never crosses a line break, a table cell or a block (render-text.ts renderWaived:
// the scope is found in the RENDERED text, where the comment is a mark, so entities, escapes and
// inline code cannot move it). A comment alone on its own line is an HTML block and waives nothing.
// Only a real HTML node of the parsed body counts (not text inside code, not a comment sharing its
// HTML block with other text). The comment is never rendered (skipHtml). Its reason is itself linted
// and must be at least 8 characters (htmlProblems).
const WAIVER_ONE = /^<!--\s*allow-ad:\s*(\S[^]*?)\s*-->$/;
const MIN_REASON = 8;
const isWaiver = (v: string) => WAIVER_ONE.test(v.trim());

const lf = (s: string) => s.replace(/\r\n?/g, "\n");

/** Every waiver with its line, reason and the ad hits it suppresses (for the gate report and the review pack). */
export function waivers(text: string): { line: number; reason: string; suppressed: Hit[] }[] {
  const t = lf(text);
  const split = renderWaived(t, isWaiver);
  // renderText().html and renderWaived number the html nodes in the same document order
  return renderText(t).html.filter((h) => isWaiver(h.value)).map((h, i) => ({
    line: h.line,
    reason: WAIVER_ONE.exec(h.value.trim())![1].replace(/\s+/g, " "),
    suppressed: (split.waived[i] ?? []).flatMap(lintSegment),
  }));
}

/**
 * Raw HTML in a guide body. It is never rendered (skipHtml), so it could hide text from the reader
 * and from every check: any HTML node other than an exact waiver comment is a problem, and so is a
 * waiver whose reason is shorter than 8 characters or contains an advertising phrase.
 */
export function htmlProblems(text: string): string[] {
  const out: string[] = [];
  for (const h of renderText(lf(text)).html) {
    const m = WAIVER_ONE.exec(h.value.trim());
    if (!m) {
      out.push(`raw HTML is not allowed in a guide body (line ${h.line}; it is not rendered, so readers never see it; only an exact <!-- allow-ad: reason --> waiver comment is accepted): ${JSON.stringify(h.value.slice(0, 60))}`);
      continue;
    }
    const reason = m[1].replace(/\s+/g, " ");
    if ([...reason].length < MIN_REASON) out.push(`waiver reason must be at least ${MIN_REASON} characters (line ${h.line}): "${reason}"`);
    for (const x of lintRendered(plainText(reason))) out.push(`waiver reason contains an advertising phrase (line ${h.line}) ${x.rule}: ${x.excerpt}`);
  }
  return out;
}

/**
 * Tripwire for advertising claims (see the header). Returns one entry per rule per rendered block,
 * checking the rules of all four languages whatever `lang` is. In a body (string), sentences covered
 * by a waiver are skipped unless options.includeWaived is set; a plain field (RenderedText) has no waivers.
 */
export function adProblems(text: TextInput, _lang: Lang, options: AdOptions = {}): Hit[] {
  if (typeof text !== "string") return lintRendered(text);
  const t = lf(text);
  if (options.includeWaived) return lintRendered(renderText(t));
  // Lint the ORIGINAL parse with the waived sentences left out. The Markdown is never edited and
  // re-parsed: removing a sentence could turn the next line into a link definition, which readers see
  // as text (it was paragraph text) but a re-parse would hide.
  return renderWaived(t, isWaiver).kept.flatMap(lintSegment);
}

// ---- glossary ---------------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const KO_PARTICLE = "(?:으로서|으로써|에서|에게|까지|부터|보다|처럼|이란|이라|입니다|이며|이고|이다|로서|로써|와의|과의|은|는|이|가|을|를|의|에|와|과|로|도|만)";

/**
 * Occurrences of a term. Korean: spaces inside the term are tolerated; it must not continue a longer
 * word on the left, nor on the right unless a common particle follows (특허 does not match 특허청/특허권).
 * English: word-bounded, optional plural. Japanese and Chinese have no word boundaries, so a plain
 * substring match is used there (a house term inside a longer word still counts).
 */
function countTerm(text: string, term: string, lang: Lang): number {
  const t = term.normalize("NFKC").trim();
  if (!t) return 0;
  let re: RegExp;
  if (lang === "ko") {
    const body = [...t.replace(/\s+/g, "")].map(esc).join("\\s*");
    re = new RegExp(`(?<![가-힣])${body}(?:(?![가-힣])|${KO_PARTICLE}(?![가-힣]))`, "g");
  } else if (lang === "en") {
    re = new RegExp(`(?<![A-Za-z])${t.split(/\s+/).map(esc).join("\\s+")}(?:s|es)?(?![A-Za-z])`, "gi");
  } else {
    re = new RegExp(esc(t), "g");
  }
  return [...text.matchAll(re)].length;
}

/**
 * For every glossary term used in the Korean master, the translation must use the house term at
 * least as often as the master uses the Korean term. An entry with no rendering for the language is
 * skipped for that language (the glossary is reviewed as a whole; a missing rendering is shown as —
 * in the review pack).
 */
export function glossaryProblems(masterBody: TextInput, body: TextInput, lang: Exclude<Lang, "ko">, glossary: GlossaryEntry[]): string[] {
  const ko = stripForLint(masterBody);
  const tr = stripForLint(body);
  const out: string[] = [];
  for (const g of glossary) {
    if (!g?.ko) continue;
    const used = countTerm(ko, g.ko, "ko");
    if (!used) continue;
    const house = g[lang];
    if (!house || !house.trim()) continue;
    if (countTerm(tr, house, lang) < used) {
      out.push(`glossary: "${g.ko}" must be rendered as "${house}"`);
    }
  }
  return out;
}
