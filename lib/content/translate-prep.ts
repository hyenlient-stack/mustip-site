// lib/content/translate-prep.ts
// Pure parts of `pnpm content:translate-prep` (authoring tool, pass 3b): the draft translation file
// (frontmatter + a body skeleton that mirrors the Korean master's block structure) and the Korean
// brief for the translator. Nothing here reads or writes files and nothing can publish: the file is
// always `status: draft`, every untranslated piece is a `[번역 필요: ...]` marker that the gate reports
// (rules.ts placeholderProblems), and the four `translation.checks` start false.
// The lint and the number lock are tripwires; the attorney's checklist is the control (Patent Attorney Act art. 8-5).
// Plain TS: used from Node type-stripping, Playwright (CJS) and webpack, so no path aliases.
import Markdown, { type Options } from "react-markdown";
import { stringify as stringifyYaml, parse as parseYaml } from "yaml";
import { markdownOptions } from "./markdown-options.ts";
import { cleanText, renderText, type RenderedBlock } from "./render-text.ts";
import { extractQuantities, compareToMaster } from "./quantities.ts";
import { frontmatterSchema } from "./schema.ts";
import { waivers } from "./rules.ts";
import { splitFrontmatter } from "./text.ts";
import type { GuideEntry } from "./load.ts";

export const PREP_LANGS = ["en", "ja", "zh"] as const;
export type PrepLang = (typeof PREP_LANGS)[number];
const LANG_NAME: Record<PrepLang, string> = { en: "영어(en)", ja: "일본어(ja)", zh: "중국어(zh)" };

const MARK = "번역 필요";
const ph = (text: string) => `[${MARK}: ${text}]`;

// ---- Markdown tree (same pipeline as the site, render-text.ts and headings.ts) ---------------------
type MdNode = {
  type: string; value?: string; alt?: string | null; depth?: number; lang?: string | null; url?: string; identifier?: string;
  ordered?: boolean | null; start?: number | null; align?: (string | null)[] | null; children?: MdNode[];
};

function parseTree(md: string): MdNode {
  let root: MdNode | undefined;
  const capture = () => (t: MdNode) => { root = t; };
  const remarkPlugins = [...markdownOptions.remarkPlugins, capture] as NonNullable<Options["remarkPlugins"]>;
  Markdown({ ...markdownOptions, remarkPlugins, children: md });
  if (!root) throw new Error("translate-prep: the Markdown pipeline produced no tree");
  return root;
}

/** Characters that would be read as Markdown inside a placeholder. */
const esc = (s: string) => s.replace(/[\\`*_[\]<>|~&]/g, "\\$&");
const collapse = (s: string) => s.replace(/\s+/g, " ");

function codeSpan(v: string): string {
  const runs = v.match(/`+/g) ?? [];
  const n = Math.max(0, ...runs.map((r) => r.length)) + 1;
  const f = "`".repeat(n);
  return /^`|`$/.test(v) ? `${f} ${v} ${f}` : `${f}${v}${f}`;
}

/** Plain text of an inline subtree (no Markdown syntax), whitespace folded. */
function plain(n: MdNode): string {
  if (n.type === "text" || n.type === "inlineCode") return n.value ?? "";
  if (n.type === "image" || n.type === "imageReference") return n.alt ?? "";
  if (n.type === "break") return " ";
  if (n.type === "html") return "";
  return (n.children ?? []).map(plain).join("");
}

type Defs = Map<string, string>;
function collectDefs(n: MdNode, out: Defs): Defs {
  if (n.type === "definition" && n.identifier && n.url !== undefined && !out.has(n.identifier)) out.set(n.identifier, n.url);
  for (const c of n.children ?? []) collectDefs(c, out);
  return out;
}

const linkTarget = (url: string) => (/[\s()<>\\]/.test(url) || url === "" ? `<${url.replace(/[<>\\]/g, "\\$&")}>` : url);

/**
 * Inline content as placeholders: each run of text is one `[번역 필요: run]`, each link is
 * `[번역 필요: label](url)` with its real target, so link count and targets match the master.
 * Returns "" when there is nothing to translate (renderText skips such a block too).
 */
function inlineToPlaceholders(n: MdNode, defs: Defs): string {
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    const t = buf.trim();
    if (t) out.push(ph(t));
    buf = "";
  };
  const walk = (x: MdNode) => {
    switch (x.type) {
      case "text": buf += esc(collapse(x.value ?? "")); return;
      case "inlineCode": buf += codeSpan(collapse(x.value ?? "")); return;
      case "break": case "footnoteReference": buf += " "; return;
      case "html": return;
      case "image": case "imageReference": buf += esc(collapse(x.alt ?? "")); return;
      case "link": case "linkReference": {
        const url = x.type === "link" ? (x.url ?? "") : defs.get(x.identifier ?? "");
        if (url === undefined) { (x.children ?? []).forEach(walk); return; } // no definition: plain text, like the site
        flush();
        const label = collapse(plain(x)).trim();
        const text = label === "" || label === url ? "링크" : esc(label);
        out.push(`[${MARK}: ${text}](${linkTarget(url)})`);
        return;
      }
      default: (x.children ?? []).forEach(walk);
    }
  };
  (n.children ?? []).forEach(walk);
  flush();
  return out.join(" ");
}

const hasLink = (n: MdNode): boolean => n.type === "link" || n.type === "linkReference" || (n.children ?? []).some(hasLink);

/**
 * A table cell is copied verbatim ONLY when it has no letters at all (a pure number such as "36,000", "3%",
 * "2027-03-16"). Every cell with a unit word or a label ("4~6년차", "36,000원", "1개월", "제81조") becomes
 * `[번역 필요: <cell>]`: the number stays visible to the translator and the number lock still pairs it, and
 * "no markers left" then really means "every cell was translated".
 */
function cellText(cell: MdNode, defs: Defs): string {
  const text = collapse(plain(cell)).trim();
  if (!hasLink(cell) && !/\p{L}/u.test(cleanText(text))) return esc(text);
  return inlineToPlaceholders(cell, defs);
}

/**
 * A header cell keeps a unit named in it ("금액(원)", "기간 (개월)", "단위: 원") verbatim outside the placeholder:
 * the number lock reads a bare number's unit from its column header, and a placeholder would hide it.
 * The translator changes the unit to the language's own ("(KRW)").
 */
function headerCellText(cell: MdNode, defs: Defs): string {
  if (hasLink(cell)) return inlineToPlaceholders(cell, defs);
  const text = collapse(plain(cell)).trim();
  const re = /\([^)]{1,12}\)|（[^）]{1,12}）|단위\s*[:：]?\s*[^\s,)）]+/g;
  const out: string[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const before = text.slice(at, m.index).trim();
    if (before) out.push(ph(esc(before)));
    out.push(esc(m[0]));
    at = m.index! + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) out.push(ph(esc(rest)));
  return out.length ? out.join(" ") : inlineToPlaceholders(cell, defs);
}

function renderTable(n: MdNode, defs: Defs): string {
  const rows = (n.children ?? []).map((r, ri) => (r.children ?? []).map((c) => (ri === 0 ? headerCellText(c, defs) : cellText(c, defs))));
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const cols = rows[0]?.length ?? 0;
  const align = Array.from({ length: cols }, (_, i) => {
    const a = n.align?.[i];
    return a === "left" ? ":---" : a === "right" ? "---:" : a === "center" ? ":---:" : "---";
  });
  return [line(rows[0] ?? []), line(align), ...rows.slice(1).map(line)].join("\n");
}

function renderBlocks(nodes: MdNode[], defs: Defs): string[] {
  const out: string[] = [];
  let prevList: MdNode | undefined;
  let flip = 0;
  for (const n of nodes) {
    const s = renderBlock(n, defs, prevList && n.type === "list" && !!prevList.ordered === !!n.ordered ? ++flip : (flip = 0));
    prevList = n.type === "list" ? n : undefined;
    if (s) out.push(s);
  }
  return out;
}

function indentBlock(s: string, pad: string): string {
  return s.split("\n").map((l) => (l ? pad + l : l)).join("\n");
}

function renderBlock(n: MdNode, defs: Defs, listFlip = 0): string {
  switch (n.type) {
    case "heading": {
      const t = inlineToPlaceholders(n, defs);
      return t ? `${"#".repeat(Math.min(6, Math.max(1, n.depth ?? 2)))} ${t}` : "";
    }
    case "paragraph": return inlineToPlaceholders(n, defs);
    case "list": {
      const items: string[] = [];
      (n.children ?? []).forEach((item, i) => {
        const marker = n.ordered ? `${(n.start ?? 1) + i}${listFlip % 2 ? ")" : "."}` : listFlip % 2 ? "*" : "-";
        const parts = renderBlocks(item.children ?? [], defs);
        const body = parts.length ? parts.join("\n\n") : ph("빈 항목");
        const pad = " ".repeat(marker.length + 1);
        items.push(`${marker} ${indentBlock(body, pad).slice(pad.length)}`);
      });
      return items.join("\n");
    }
    case "blockquote": {
      const inner = renderBlocks(n.children ?? [], defs).join("\n\n");
      return inner ? inner.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n") : "";
    }
    case "table": return renderTable(n, defs);
    case "code": {
      const v = n.value ?? "";
      const runs = v.match(/`{3,}/g) ?? [];
      const fence = "`".repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
      const lang = (n.lang ?? "").replace(/[^\w+#.-]/g, "");
      return `${fence}${lang}\n${v}\n${fence}`;
    }
    case "thematicBreak": return "---";
    default: return ""; // html, definition, footnoteDefinition: not rendered text
  }
}

/** The body skeleton of a translation: the master's blocks with `[번역 필요: ...]` placeholders. */
export function buildSkeleton(masterBody: string): string {
  const src = masterBody.replace(/\r\n?/g, "\n");
  const root = parseTree(src);
  const defs = collectDefs(root, new Map());
  return renderBlocks(root.children ?? [], defs).join("\n\n") + "\n";
}

// ---- frontmatter ------------------------------------------------------------------------------------
/** `[번역 필요: text]` that fits the schema's length limit (the whole string, marker included). */
function fitPlaceholder(text: string, max: number): { value: string; cut: boolean } {
  const one = collapse(text).trim();
  const full = ph(one);
  if ([...full].length <= max) return { value: full, cut: false };
  const room = max - [...ph("…")].length;
  return { value: ph([...one].slice(0, room).join("").trimEnd() + "…"), cut: true };
}

export type Prepared =
  | { ok: true; content: string; masterHash: string; warnings: string[] }
  | { ok: false; reason: string };

/**
 * The text of `<lang>.md`: draft frontmatter copied from the master (author, reviewer, dates, sources,
 * facts), `translation.fromHash` = the master's current hash with all four checks false, placeholders for
 * title and description, and the body skeleton. Refuses (ok: false) when the result would not parse, or its
 * block structure or link targets differ from the master's: then nothing is written.
 */
export function buildTranslationFile(master: GuideEntry, lang: PrepLang, masterHash: string): Prepared {
  const mf = master.frontmatter;
  const warnings: string[] = [];
  const title = fitPlaceholder(mf.title, 110);
  const description = fitPlaceholder(mf.description, 260);
  if (title.cut) warnings.push("제목이 길어 자리표시자를 줄였습니다: 원문 제목은 brief에 있습니다");
  if (description.cut) warnings.push("설명이 길어 자리표시자를 줄였습니다: 원문 설명은 brief에 있습니다");
  const fm: Record<string, unknown> = {
    title: title.value,
    description: description.value,
    status: "draft",
    ...(mf.datePublished ? { datePublished: mf.datePublished } : {}),
    ...(mf.dateModified ? { dateModified: mf.dateModified } : {}),
    ...(mf.lastVerified ? { lastVerified: mf.lastVerified } : {}),
    ...(mf.reviewDue ? { reviewDue: mf.reviewDue } : {}),
    ...(mf.author ? { author: mf.author } : {}),
    ...(mf.reviewedBy ? { reviewedBy: mf.reviewedBy } : {}),
    sources: mf.sources.map((s) => ({ label: s.label, url: s.url })),
    // every fact field verbatim (quote and retrievedOn included); undefined keys dropped for YAML
    facts: mf.facts.map((f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined))),
    translation: { from: "ko", fromHash: masterHash, checks: { backTranslation: false, glossary: false, numbers: false, crossModel: false } },
  };
  const body = buildSkeleton(master.body);
  const content = `---\n# 번역 초안 (translate-prep): [번역 필요] 표시를 모두 번역으로 바꾸고, 숫자·단위·링크는 원문과 같게 둡니다.\n${stringifyYaml(fm, { lineWidth: 0 }).trimEnd()}\n---\n${body}`;

  // Validate what we are about to write (nothing is written when any of this fails).
  const parts = splitFrontmatter(content);
  if (!parts) return { ok: false, reason: "만든 파일의 머리말(frontmatter)을 읽을 수 없습니다" };
  let data: unknown;
  try { data = parseYaml(parts.yaml); } catch (e) { return { ok: false, reason: `만든 파일의 머리말이 올바른 YAML이 아닙니다: ${e instanceof Error ? e.message : String(e)}` }; }
  const r = frontmatterSchema.safeParse(data);
  if (!r.success) return { ok: false, reason: `만든 파일의 머리말이 규칙에 맞지 않습니다: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };
  const M = renderText(master.body);
  const T = renderText(parts.body);
  const shape = (b: RenderedBlock[]) => b.map((x) => x.kind).join(",");
  if (shape(M.blocks) !== shape(T.blocks)) return { ok: false, reason: `뼈대의 블록 구조가 원문과 다릅니다 (원문 ${M.blocks.length}개, 뼈대 ${T.blocks.length}개): 이 원문의 Markdown 모양은 자동으로 옮길 수 없습니다. 원문을 단순하게 고친 뒤 다시 하세요` };
  const urls = (x: typeof M) => x.links.map((l) => `${l.kind} ${l.url}`).sort().join("\n");
  if (urls(M) !== urls(T)) return { ok: false, reason: "뼈대의 링크가 원문과 다릅니다: 이 원문의 링크 모양은 자동으로 옮길 수 없습니다" };
  const cmp = compareToMaster(master.body, parts.body);
  for (const p of cmp.problems) warnings.push(`숫자 비교: ${p}`);
  return { ok: true, content, masterHash, warnings };
}

// ---- brief ------------------------------------------------------------------------------------------
export type BriefGlossary = { version: number; reviewed: boolean; error?: string; terms: { ko: string; en?: string; ja?: string; zh?: string; note?: string }[] };

/** The Korean brief for the translator AI and the owner (`<lang>.brief.md`; the loader ignores it). */
export function buildBrief(master: GuideEntry, lang: PrepLang, masterHash: string, glossary: BriefGlossary): string {
  const mf = master.frontmatter;
  const R = renderText(master.body);
  const L: string[] = [];
  const push = (...x: string[]) => L.push(...x);
  push(`# 번역 지침: ${master.slug} → ${LANG_NAME[lang]}`, "");
  push("이 파일은 번역 담당(AI 또는 사람)과 소유자를 위한 안내입니다. 사이트에 올라가지 않고(로더가 `en|ja|zh.brief.md`를 무시합니다) 승인 대상도 아닙니다.", "");
  push(`- 원문: \`${master.slug}/ko.md\` (원문 해시 앞 12자 ${masterHash.slice(0, 12)}; 원문이 바뀌면 이 번역은 stale이 되어 다시 맞춰야 합니다)`);
  push(`- 원문 제목: ${mf.title}`);
  push(`- 원문 설명: ${mf.description}`);
  push(`- 원문 검수 변리사: ${mf.reviewedBy ?? "(없음)"}${mf.lastVerified ? `, 기준일 ${mf.lastVerified}` : ""}`, "");

  push("## 1. 숫자와 단위 (원문 순서, 번역본에서 값과 단위가 모두 같아야 합니다)", "");
  const tq = extractQuantities(`${mf.title}\n\n${mf.description}`);
  if (tq.length) {
    push("제목·설명:");
    tq.forEach((q, i) => push(`${i + 1}. ${q.raw} → ${q.value} ${q.unit}`));
    push("");
  }
  const qs = extractQuantities(R);
  if (qs.length === 0) push("(본문에 숫자가 없습니다)");
  qs.forEach((q, i) => push(`${i + 1}. ${q.raw} → ${q.value} ${q.unit}`));
  push("");

  push("## 2. 링크 대상 (원문 순서, 번역본에 같은 주소가 같은 개수로 있어야 합니다)", "");
  if (R.links.length === 0) push("(링크가 없습니다)");
  R.links.forEach((l, i) => push(`${i + 1}. ${l.kind === "image" ? "[이미지] " : ""}${l.url}  (원문 라벨: ${l.label || "-"})`));
  push("");

  push("## 3. 표 구조", "");
  const tables = R.blocks.map((b, i) => ({ b, i })).filter((x): x is { b: Extract<RenderedBlock, { kind: "table" }>; i: number } => x.b.kind === "table");
  if (tables.length === 0) push("(표가 없습니다)");
  for (const { b, i } of tables) {
    push(`- 본문 ${i + 1}번째 블록의 표: 열 ${b.rows[0]?.length ?? 0}개, 행 ${b.rows.length}개(머리글 포함). 머리글: ${(b.rows[0] ?? []).join(" | ")}`);
  }
  push("", "### 표에서 특히 확인할 칸", "");
  push("단위나 말이 붙은 숫자 칸입니다. 뼈대에서는 `[번역 필요: 원문 칸]`으로 되어 있으니, 숫자는 그대로 두고 단위와 말만 그 언어 표기로 바꿉니다 (예: `36,000원` → `KRW 36,000`, `4~6년차` → `Years 4~6`).");
  const unitCells: string[] = [];
  for (const { b, i } of tables) {
    b.rows.forEach((row, r) => row.forEach((c, k) => {
      if (/\p{L}/u.test(c) && extractQuantities(c).some((q) => q.unit !== "none")) unitCells.push(`- 본문 ${i + 1}번째 블록 표, ${r === 0 ? "머리글" : `${r}행`} ${k + 1}열: ${c}`);
    }));
  }
  if (unitCells.length === 0) push("(해당하는 칸이 없습니다)");
  push(...unitCells);
  push("", `본문 블록은 모두 ${R.blocks.length}개입니다. 제목·문단·목록·표를 합치거나 나누거나 없애지 말고, 뼈대의 순서와 개수를 그대로 둡니다.`, "");

  push("### 뼈대가 옮기지 않는 것", "");
  push("- 굵게·기울임 같은 강조와 목록의 줄 간격(항목 사이 빈 줄)은 뼈대에 남지 않습니다. 원문을 보고 번역본에 다시 적용합니다.");
  const ws = waivers(master.body);
  if (ws.length) {
    push(`- 원문에 광고 검사 예외(waiver)가 있습니다 (${ws.length}건). 뼈대에는 옮기지 않았습니다. 번역본에도 필요한지 소유자에게 묻고, 필요하면 같은 문장에 \`<!-- allow-ad: 사유 -->\`를 직접 적습니다. 변리사가 언어마다 따로 판단합니다:`);
    for (const w of ws) push(`  - 원문 ${w.line}행: ${w.reason}`);
  }
  if (R.links.some((l) => l.kind === "image")) push("- 원문에 이미지가 있습니다. 뼈대에는 대체 텍스트만 옮겼습니다 (가이드에는 아직 이미지를 쓸 수 없어 게이트가 막습니다).");
  push("");

  push(`## 4. 용어집 (${LANG_NAME[lang]} 고정 표기)`, "");
  if (!glossary.reviewed) push("> 주의: 용어집(content/glossary.json)의 `reviewed`가 false입니다. 용어집을 검토해 true로 바꾸기 전에는 번역본이 공개될 수 없습니다.", "");
  if (glossary.error) push(`> 주의: 용어집을 읽을 수 없습니다: ${glossary.error}`, "");
  const terms = glossary.terms.filter((t) => t[lang]?.trim());
  if (terms.length === 0) push("(이 언어의 고정 표기가 없습니다)");
  for (const t of terms) push(`- ${t.ko} → ${t[lang]}${master.body.includes(t.ko) ? "  (이 원문에 나옵니다)" : ""}${t.note ? ` — ${t.note}` : ""}`);
  push("원문에서 쓴 용어는 번역본에서 위 표기로, 원문에 나온 횟수 이상 씁니다 (사이트의 점검이 확인합니다).", "");

  push("## 5. 번역 규칙", "");
  push(
    "- 숫자는 아라비아 숫자로 씁니다 (한글·한자 숫자 표기 금지). 단위는 사무소 표기를 따르고(docs/content/style-guide.md 2절) 값과 단위가 원문과 일치해야 합니다: 예) 13,000원 → KRW 13,000, 4개월 → 4 months.",
    "- 날짜는 YYYY-MM-DD 로 씁니다.",
    "- 원문에 없는 주장·효과·전망을 더하지 않습니다. 원문의 단서(\"~할 수 있습니다\", \"경우에 따라\", 예외 조건)를 빼지 않습니다.",
    "- 표 머리글의 단위(예: `금액(원)`의 `(원)`)는 원문 그대로 남겨 두었습니다. 숫자 칸의 단위를 머리글에서 읽으므로, 같은 단위를 그 언어 표기로 바꿔 머리글에 둡니다: 예) `(KRW)`.",
    "- 링크는 원문과 같은 주소, 같은 개수로 둡니다. 새 링크를 넣지 않습니다.",
    "- 블록 구조(제목 수준, 문단, 목록, 표의 행·열)를 원문과 같게 둡니다.",
    "- 광고로 읽힐 표현(최고, 유일, 성공 보장, 할인 등)을 쓰지 않습니다. 변리사법 제8조의5 준수는 변리사의 점검표가 판단합니다.",
    "- `[번역 필요: ...]` 표시는 번역으로 바꿔 모두 없앱니다. 표에서 단위나 말이 붙은 칸도 표시되어 있으니 숫자는 그대로 두고 단위와 말만 고칩니다. 숫자만 있는 칸(예: `36,000`, `3%`)은 그대로 복사되어 있습니다.",
    "- `facts`(사실 목록)와 `sources`(출처)는 원문 그대로 둡니다. 출처 라벨은 번역해도 되지만 주소와 숫자는 그대로입니다.",
    "- 코드 블록은 원문 그대로 복사되어 있으니 내용을 확인해 필요한 부분만 고칩니다.",
    "- `translation.checks`의 네 항목(역번역, 용어집, 숫자, 교차 모델)은 실제로 확인을 마친 사람이 true로 바꿉니다. AI는 확인하지 않고 true로 바꾸지 않습니다.",
    "",
  );

  push("## 6. 승인", "");
  push("이 번역본은 언어별로 변리사의 별도 승인이 필요합니다(한국어 승인이 번역본에 옮겨지지 않습니다). 공개되면 페이지에 \"한국어 원문 검수: X 변리사, 날짜\"가 자동으로 표시됩니다.", "");

  push("## 7. 다음 단계", "");
  push(
    `1. \`content/guides/${master.slug}/${lang}.md\` 의 자리표시자를 번역합니다.`,
    "2. `pnpm content:check` 를 실행해 숫자·링크·구조 불일치(`would block publishing` 줄)를 모두 없앱니다.",
    `3. 소유자가 \`pnpm content request ${master.slug} --lang ${lang}\` 로 검수를 요청합니다.`,
    "",
  );
  return L.join("\n");
}
