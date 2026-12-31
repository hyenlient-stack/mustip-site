// lib/content/markdown-options.ts
// THE Markdown configuration. The site component (components/markdown.tsx), the review pack
// (scripts/content/pack-lib.ts) and the lint/number-lock text extractor (lib/content/render-text.ts)
// all use this one object, so what the attorney reads, what the reader sees and what the rules check
// are parsed the same way.
//  - remark-gfm with singleTilde:false: "4~6년차 ... 13~25년차" is text, not strikethrough.
//  - skipHtml: raw HTML (including the `<!-- allow-ad: reason -->` waiver comment) is never shown.
//    Any raw HTML other than an exact waiver comment is a gate blocker (rules.ts htmlProblems).
// Plain TS, no React import: usable from Node type-stripping, Playwright (CJS) and webpack.
import remarkGfm from "remark-gfm";
import type { Options } from "react-markdown";

type PluggableList = NonNullable<Options["remarkPlugins"]>;
export type MarkdownOptions = { readonly remarkPlugins: PluggableList; readonly skipHtml: true };

const remarkPlugins: PluggableList = [[remarkGfm, { singleTilde: false }]];
export const markdownOptions: MarkdownOptions = Object.freeze({ remarkPlugins, skipHtml: true });
