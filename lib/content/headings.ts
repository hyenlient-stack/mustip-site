// lib/content/headings.ts
// THE source of heading anchors. The guide page's table of contents and the heading components
// (components/markdown.tsx) both take their ids from uniqueHeadingIds(), so a link in the contents
// always lands on a real id. Pure: the same Markdown gives the same ids on every render.
//
// The headings come from the Markdown syntax tree built by the SAME pipeline as the site (react-markdown
// with lib/content/markdown-options.ts), not from a regex over the source: a "## x" inside a code fence
// or an indented block is not a heading here, just as it is not on the page.
// Plain TS (no JSX): usable from Node type-stripping, Playwright (CJS) and webpack.
import Markdown, { type Options } from "react-markdown";
import { markdownOptions } from "./markdown-options.ts";

export type HeadingInfo = {
  id: string;
  text: string;
  /** 2 or 3: the only levels that get an anchor and a place in the contents */
  level: 2 | 3;
  /** line of the heading in the (LF-normalised) body, from 1: lets the renderer find its heading */
  line: number;
};

/** Anchor id that keeps Korean, Japanese and Chinese letters. */
export function headingId(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

type MdNode = { type: string; value?: string; alt?: string | null; depth?: number; children?: MdNode[]; position?: { start: { line: number } } };

function plain(n: MdNode): string {
  if (n.type === "text" || n.type === "inlineCode") return n.value ?? "";
  if (n.type === "image" || n.type === "imageReference") return n.alt ?? "";
  return (n.children ?? []).map(plain).join("");
}

function tree(md: string): MdNode {
  let root: MdNode | undefined;
  const capture = () => (t: MdNode) => {
    root = t;
  };
  const remarkPlugins = [...markdownOptions.remarkPlugins, capture] as NonNullable<Options["remarkPlugins"]>;
  Markdown({ ...markdownOptions, remarkPlugins, children: md });
  if (!root) throw new Error("headings: the Markdown pipeline produced no tree");
  return root;
}

/**
 * Ids that the page around the body already uses (the mobile drawer, the newsletter form in the footer,
 * the home page section, the guide page's own Sources heading). A body heading that slugs to one of
 * these gets a "-2" suffix so the document never holds a duplicate id. Keep in step with `id="..."`
 * in app/ and components/ (a test compares the document for duplicates on the guide page).
 */
export const RESERVED_IDS: readonly string[] = ["mobile-menu", "sources", "clients", "main", "nl-email", "nl-name", "nl-org"];

/** h2 and h3 of a guide body in document order, each with an id unique within the page (-2, -3 for repeats). */
export function uniqueHeadingIds(markdown: string): HeadingInfo[] {
  const src = markdown.replace(/\r\n?/g, "\n");
  const used = new Set<string>(RESERVED_IDS);
  const out: HeadingInfo[] = [];
  const walk = (n: MdNode) => {
    if (n.type === "heading" && (n.depth === 2 || n.depth === 3)) {
      const text = plain(n).replace(/\s+/g, " ").trim();
      const base = headingId(text) || "section";
      let id = base;
      for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
      used.add(id);
      out.push({ id, text, level: n.depth, line: n.position?.start.line ?? 0 });
    }
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree(src));
  return out;
}
