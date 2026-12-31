// lib/content/render-text.ts
// The text a reader actually sees, for the lint (rules.ts) and the number lock (quantities.ts).
//
// The body is parsed by the SAME pipeline as the site and the review pack: react-markdown with the
// shared options (lib/content/markdown-options.ts). A last remark plugin captures the Markdown syntax
// tree (mdast) after remark-parse + remark-gfm, so there is no second parser that could disagree.
// From that tree we keep what is rendered as text: text, inline code, code blocks, headings, list
// items (with the numbers of an ordered list), table cells, link labels and image alt. NOT kept in the
// text: a real link's destination, a link or image TITLE (the site's `a` component does not render
// it; the gate blocks titles), definitions, and raw HTML (skipHtml: it is never shown; html nodes are
// returned separately so the gate can block them and find waiver comments). Link and image
// destinations are returned separately too (`links`, with any title), for the review pack's link
// table and the gate's link and image rules; so are link reference definitions (`definitions`, with
// whether any reference uses them), the number of footnote nodes (`footnotes`, blocked in pass 1) and
// whether the text contains a bidi control character (`bidi`, blocked: it reorders what is shown).
// A "link" whose destination is not a valid URL, or a reference with no definition, is plain text
// to remark, so it is plain text here too, and linted.
//
// Cleaning (for matching only; the stored hash uses the original text):
//  - character references are decoded by remark itself (&zwnj; &#x200b; &shy; ...);
//  - format characters (Unicode Cf: ZWSP, ZWNJ, ZWJ, WJ, soft hyphen, BOM, bidi controls ...),
//    variation selectors, Hangul fillers, the combining grapheme joiner (U+034F), the Khmer inherent
//    vowels (U+17B4/5) and the braille blank (U+2800) are removed, so "1<ZWSP>6개월" is "16개월";
//  - NFKC (full-width digits and % become ASCII);
//  - in prose, every run of white space (soft line breaks included) becomes one space, so a claim
//    split over two source lines is one claim.
// Plain TS (no JSX): usable from Node type-stripping, Playwright (CJS) and webpack.
import Markdown, { type Options } from "react-markdown";
import { markdownOptions } from "./markdown-options.ts";

type Point = { line: number; offset?: number };
type MdNode = {
  type: string;
  value?: string;
  alt?: string | null;
  title?: string | null;
  children?: MdNode[];
  ordered?: boolean | null;
  start?: number | null;
  url?: string;
  identifier?: string;
  label?: string | null;
  position?: { start: Point; end: Point };
};

export type RenderedBlock = { kind: "prose"; text: string } | { kind: "table"; rows: string[][] };
/** A raw HTML node of the source: offsets into the (LF-normalised) source, line counted from 1. */
export type HtmlNode = { value: string; start: number; end: number; line: number };
/**
 * A link or image target of the body as the reader can follow or load it: inline links, GFM
 * autolinks, reference links resolved through their definitions, images. label is the visible text
 * (for an image its alt). The review pack lists every one so the attorney sees each destination.
 */
export type RenderedLink = { kind: "link" | "image"; url: string; label: string; title?: string };
/** A link reference definition ([id]: url "title") and whether any link or image reference uses it. */
export type RenderedDefinition = { label: string; url: string; title?: string; used: boolean; duplicate?: boolean };
/**
 * segments: one per rendered leaf block (paragraph, heading, table cell, code block), cleaned and
 *           folded to one line; what the lint matches against.
 * blocks:   top-level blocks for the number lock: prose (segments joined by "\n") or a table
 *           (cells by row; a table written inside a code fence is a table too).
 * html:     raw HTML nodes (never rendered).
 * links:    every link and image target (see RenderedLink).
 */
export type RenderedText = {
  segments: string[]; blocks: RenderedBlock[]; html: HtmlNode[]; links: RenderedLink[];
  definitions: RenderedDefinition[];
  /** footnote definitions plus footnote references (pass 1 blocks any) */
  footnotes: number;
  /** a bidi control character (U+061C, U+200E/F, U+202A-202E, U+2066-2069) in the source or the decoded text */
  bidi: boolean;
};
export type TextInput = string | RenderedText;

// ---- cleaning -----------------------------------------------------------------------------------
const INVISIBLE = /[\p{Cf}\uFE00-\uFE0F\u180B-\u180F\u115F\u1160\u3164\uFFA0\u034F\u17B4\u17B5\u2800\u{E0100}-\u{E01EF}]/gu;
/** Bidi controls: they reorder what a browser shows (a stored "13~25" can display as "31~52"). */
export const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

/** Invisible characters removed, then NFKC. Line breaks are kept. */
export function cleanText(s: string): string {
  return s.replace(INVISIBLE, "").normalize("NFKC").replace(INVISIBLE, "");
}
const fold = (s: string) => s.replace(/\s+/g, " ").trim();

// ---- parsing ------------------------------------------------------------------------------------
function parse(md: string): MdNode {
  let tree: MdNode | undefined;
  const capture = () => (t: MdNode) => {
    tree = t;
  };
  const remarkPlugins = [...markdownOptions.remarkPlugins, capture] as NonNullable<Options["remarkPlugins"]>;
  Markdown({ ...markdownOptions, remarkPlugins, children: md });
  if (!tree) throw new Error("render-text: the Markdown pipeline produced no tree");
  return tree;
}

/**
 * Waiver comments to mark in the text (renderWaived): each such html node is emitted as one private-use
 * sentinel character (U+E000 + its index), so the waiver's position is known IN THE RENDERED TEXT.
 * No source offsets and no source lengths are involved (entities, escapes and inline code cannot
 * shift anything).
 */
type Marks = Map<MdNode, number>;
const SENTINEL = 0xe000;
const PRIVATE_USE = /[\uE000-\uF8FF]/g;

/** Text of an inline subtree as rendered. A soft or hard line break becomes "\n" (folded later). */
function inline(n: MdNode, marks?: Marks): string {
  switch (n.type) {
    case "text":
    case "inlineCode":
      return n.value ?? "";
    case "break":
      return "\n";
    case "html":
      return marks?.has(n) ? String.fromCharCode(SENTINEL + marks.get(n)!) : "";
    case "image":
    case "imageReference":
      return n.alt ?? "";
    case "footnoteReference":
      return " ";
    default:
      // a link's title is not rendered (and is a gate blocker), so only its label is text
      return (n.children ?? []).map((c) => inline(c, marks)).join("");
  }
}

const SKIP = new Set(["html", "thematicBreak", "definition", "yaml", "toml"]);

function leafSegments(n: MdNode, out: string[], marks?: Marks): void {
  if (SKIP.has(n.type)) return;
  if (n.type === "paragraph" || n.type === "heading" || n.type === "tableCell") out.push(inline(n, marks));
  else if (n.type === "code") out.push(n.value ?? "");
  else if (n.type === "list" && n.ordered) {
    // an ordered list shows its numbers ("2026. 12. 31." at a line start is a nested list)
    (n.children ?? []).forEach((item, i) => {
      const segs: string[] = [];
      leafSegments(item, segs, marks);
      const mark = `${(n.start ?? 1) + i}.`;
      if (segs.length) segs[0] = `${mark} ${segs[0]}`;
      else segs.push(mark);
      out.push(...segs);
    });
  } else if (n.children) for (const c of n.children) leafSegments(c, out, marks);
  else if (typeof n.value === "string") out.push(n.value);
}

function collectHtml(n: MdNode, out: HtmlNode[]): void {
  if (n.type === "html") {
    out.push({ value: n.value ?? "", start: n.position?.start.offset ?? 0, end: n.position?.end.offset ?? 0, line: n.position?.start.line ?? 1 });
  }
  for (const c of n.children ?? []) collectHtml(c, out);
}

function collectLinks(root: MdNode): { links: RenderedLink[]; definitions: RenderedDefinition[]; footnotes: number } {
  const defs = new Map<string, { label: string; url: string; title?: string; used: boolean }>();
  // a second definition of the same label is ignored by remark (the first wins): listed as a duplicate
  const dups: RenderedDefinition[] = [];
  let footnotes = 0;
  const walkDefs = (n: MdNode) => {
    if (n.type === "definition" && n.identifier && n.url !== undefined) {
      const d = { label: n.label ?? n.identifier, url: n.url, ...(n.title ? { title: n.title } : {}), used: false };
      if (defs.has(n.identifier)) dups.push({ ...d, duplicate: true });
      else defs.set(n.identifier, d);
    }
    if (n.type === "footnoteDefinition" || n.type === "footnoteReference") footnotes++;
    for (const c of n.children ?? []) walkDefs(c);
  };
  walkDefs(root);
  const out: RenderedLink[] = [];
  const t = (title?: string | null) => (title ? { title } : {});
  const walk = (n: MdNode) => {
    const label = () => fold(cleanText(inline({ ...n, type: "group", title: null })));
    const def = n.identifier ? defs.get(n.identifier) : undefined;
    if (n.type === "link") out.push({ kind: "link", url: n.url ?? "", label: label(), ...t(n.title) });
    else if (n.type === "linkReference" && def) { def.used = true; out.push({ kind: "link", url: def.url, label: label(), ...t(def.title) }); }
    else if (n.type === "image") out.push({ kind: "image", url: n.url ?? "", label: fold(cleanText(n.alt ?? "")), ...t(n.title) });
    else if (n.type === "imageReference") { if (def) def.used = true; out.push({ kind: "image", url: def?.url ?? "", label: fold(cleanText(n.alt ?? "")), ...t(def?.title) }); }
    for (const c of n.children ?? []) walk(c);
  };
  walk(root);
  return { links: out, definitions: [...defs.values(), ...dups], footnotes };
}

// ---- tables written as plain lines (inside a code fence) ----------------------------------------
function cells(line: string): string[] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map((c) => fold(c));
}
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const isSep = (l: string | undefined) => l !== undefined && l.includes("|") && SEP.test(l);

/** Blank-line separated blocks of plain lines; a header line with `|` above a separator row starts a table. */
function lineBlocks(text: string): RenderedBlock[] {
  const lines = text.split("\n");
  const out: RenderedBlock[] = [];
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) out.push({ kind: "prose", text: prose.join("\n") });
    prose = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) flush();
    else if (line.includes("|") && isSep(lines[i + 1])) {
      flush();
      const rows = [cells(line)];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(cells(lines[i++]));
      i--;
      out.push({ kind: "table", rows });
    } else prose.push(line);
  }
  flush();
  return out;
}

function topBlocks(root: MdNode): RenderedBlock[] {
  const out: RenderedBlock[] = [];
  for (const n of root.children ?? []) {
    if (SKIP.has(n.type)) continue;
    if (n.type === "table") {
      out.push({ kind: "table", rows: (n.children ?? []).map((row) => (row.children ?? []).map((c) => fold(cleanText(inline(c))))) });
    } else if (n.type === "code") {
      out.push(...lineBlocks(cleanText(n.value ?? "")));
    } else {
      const segs: string[] = [];
      leafSegments(n, segs);
      const text = segs.map((s) => fold(cleanText(s))).filter(Boolean).join("\n");
      if (text) out.push({ kind: "prose", text });
    }
  }
  return out;
}

// ---- public -------------------------------------------------------------------------------------
const cache = new Map<string, RenderedText>();
const CACHE_MAX = 256;

const trees = new Map<string, MdNode>();
function tree(src: string): MdNode {
  let t = trees.get(src);
  if (!t) {
    t = parse(src);
    if (trees.size >= CACHE_MAX) trees.delete(trees.keys().next().value as string);
    trees.set(src, t);
  }
  return t;
}

/** A guide body (Markdown) as the reader sees it. CRLF is normalised first. Results are cached: treat as read-only. */
export function renderText(md: string): RenderedText {
  const src = md.replace(/\r\n?/g, "\n");
  const hit = cache.get(src);
  if (hit) return hit;
  const root = tree(src);
  const raw: string[] = [];
  leafSegments(root, raw);
  const html: HtmlNode[] = [];
  collectHtml(root, html);
  const { links, definitions, footnotes } = collectLinks(root);
  const r: RenderedText = {
    segments: raw.map((s) => fold(cleanText(s))).filter(Boolean), blocks: topBlocks(root), html, links, definitions, footnotes,
    bidi: BIDI.test(src) || raw.some((s) => BIDI.test(s)),
  };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(src, r);
  return r;
}

// A sentence end in rendered text: 。！？!? or a period followed by white space, a waiver mark or the end.
const isTerm = (t: string, i: number) => "。！？!?".includes(t[i]) || (t[i] === "." && (i + 1 >= t.length || /[\s\uE000-\uF8FF]/.test(t[i + 1])));

/**
 * Splits the rendered text of the SAME parse by waiver comments (html nodes for which isWaiver(value)
 * is true, numbered in document order like renderText().html). A waiver covers ONE sentence of the
 * leaf block it sits in (paragraph, heading, table cell): the sentence that contains it, or, when it
 * directly follows a sentence end, the sentence it follows. A sentence never extends past a line
 * break, so a waiver cannot reach a previous or next soft-wrapped line, a neighbouring cell or another
 * paragraph. Positions are found in the rendered text itself (the comment is a mark in it), so
 * entities, escapes and inline code around it cannot shift the scope. A waiver comment that is its own
 * HTML block (alone on a line) is inside no sentence and waives nothing (fail closed).
 * kept: every segment with the waived sentences removed; waived[i]: the sentences waiver i covers.
 * If the source itself contains private-use characters (the marks), no waiver applies at all.
 */
export function renderWaived(md: string, isWaiver: (value: string) => boolean): { kept: string[]; waived: string[][] } {
  const src = md.replace(/\r\n?/g, "\n");
  const root = tree(src);
  const marks: Marks = new Map();
  const walk = (n: MdNode) => {
    if (n.type === "html" && isWaiver(n.value ?? "")) marks.set(n, marks.size);
    for (const c of n.children ?? []) walk(c);
  };
  if (!/[\uE000-\uF8FF]/.test(src)) walk(root);
  const waived: string[][] = Array.from({ length: marks.size }, () => []);
  const clean = (x: string) => fold(cleanText(x.replace(PRIVATE_USE, " ")));
  const raw: string[] = [];
  leafSegments(root, raw, marks);
  const kept: string[] = [];
  for (const seg of raw) {
    const cut = new Array<boolean>(seg.length).fill(false);
    for (let p = 0; p < seg.length; p++) {
      const id = seg.charCodeAt(p) - SENTINEL;
      if (id < 0 || id >= marks.size) continue;
      let q = p;
      while (q > 0 && /[ \t\uE000-\uF8FF]/.test(seg[q - 1])) q--;
      const after = q > 0 && isTerm(seg, q - 1);
      let start = after ? q - 1 : p;
      while (start > 0 && seg[start - 1] !== "\n" && !isTerm(seg, start - 1)) start--;
      let end = p + 1;
      if (!after) {
        while (end < seg.length && seg[end] !== "\n" && !isTerm(seg, end)) end++;
        if (end < seg.length && seg[end] !== "\n") end++;
      }
      for (let i = start; i < end; i++) cut[i] = true;
      const text = clean(seg.slice(start, end));
      if (text) waived[id].push(text);
    }
    // cut boundaries are line breaks, sentence ends and marks (all single UTF-16 units), so no surrogate pair is split
    const rest = clean(seg.split("").filter((_, i) => !cut[i]).join(""));
    if (rest) kept.push(rest);
  }
  return { kept, waived };
}

/** A field shown as plain text (title, description, source label, fact claim): no Markdown, no HTML. */
export function plainText(s: string): RenderedText {
  const chunks = cleanText(s.replace(/\r\n?/g, "\n")).split(/\n[ \t]*\n/).map((c) => c.trim()).filter(Boolean);
  return { segments: chunks.map(fold), blocks: chunks.map((text) => ({ kind: "prose" as const, text })), html: [], links: [], definitions: [], footnotes: 0, bidi: BIDI.test(s) };
}

/** Strings are guide bodies (Markdown); a RenderedText passes through. */
export function asRendered(x: TextInput): RenderedText {
  return typeof x === "string" ? renderText(x) : x;
}

/** Several fields as one text (html offsets are only meaningful for a single body). */
export function concatRendered(...parts: RenderedText[]): RenderedText {
  return {
    segments: parts.flatMap((p) => p.segments), blocks: parts.flatMap((p) => p.blocks), html: parts.flatMap((p) => p.html), links: parts.flatMap((p) => p.links),
    definitions: parts.flatMap((p) => p.definitions), footnotes: parts.reduce((n, p) => n + p.footnotes, 0), bidi: parts.some((p) => p.bidi),
  };
}
