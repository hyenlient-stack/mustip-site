// components/markdown.tsx
// Renders a guide body. Server component: the HTML is in the page source, which is the point.
// Parsing options (GFM, singleTilde:false, skipHtml) come from the ONE shared module that the review
// pack and the lint extractor also use (lib/content/markdown-options.ts). Heading ids come from the ONE
// function that the table of contents uses too (lib/content/headings.ts), so a link always lands.
import ReactMarkdown, { type Components } from "react-markdown";
import { markdownOptions } from "@/lib/content/markdown-options";
import { headingId, uniqueHeadingIds, type HeadingInfo } from "@/lib/content/headings";

export { headingId };

/** UI strings the page passes in (the component itself has no translations). */
export type MarkdownLabels = {
  /** accessible name of the "#" link of a heading */
  section: (title: string) => string;
  /** accessible name of a table that has no heading above it */
  table: string;
};

type Node = { position?: { start: { line: number } } };
const lineOf = (node?: Node) => node?.position?.start.line ?? -1;

function buildComponents(headings: HeadingInfo[], labels?: MarkdownLabels): Components {
  const byLine = new Map(headings.map((h) => [h.line, h]));
  const heading = (level: 2 | 3, margin: string, cls: string): Components["h2"] =>
    function Heading({ node, children }) {
      const h = byLine.get(lineOf(node));
      const Tag = level === 2 ? "h2" : "h3";
      // The "#" link is a SIBLING of the heading, so the heading's accessible name is just its text.
      // It is hidden on touch screens (no hover there; the contents list is the touch route).
      return (
        <div className={`group flex items-baseline break-after-avoid ${margin}`}>
          <Tag id={h?.id} className={`scroll-mt-24 text-ink ${cls}`}>
            {children}
          </Tag>
          {h && labels && (
            <a
              href={`#${h.id}`}
              aria-label={labels.section(h.text)}
              className="hit-area ml-2 inline-block text-brand no-underline opacity-0 focus:opacity-100 group-hover:opacity-100 print:hidden [@media(hover:none)]:hidden"
            >
              #
            </a>
          )}
        </div>
      );
    };
  return {
    h2: heading(2, "mt-12", "text-xl font-bold md:text-2xl"),
    h3: heading(3, "mt-8", "text-lg font-bold"),
    p: ({ children }) => <p className="mt-4 max-w-(--measure,65ch) leading-relaxed text-ink-muted">{children}</p>,
    ul: ({ children }) => <ul className="mt-4 max-w-(--measure,65ch) list-disc space-y-1.5 pl-5 text-ink-muted">{children}</ul>,
    ol: ({ children }) => <ol className="mt-4 max-w-(--measure,65ch) list-decimal space-y-1.5 pl-5 text-ink-muted">{children}</ol>,
    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
    strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
    blockquote: ({ children }) => (
      <blockquote className="mt-4 max-w-(--measure,65ch) border-l-4 border-line pl-4 text-ink-muted">{children}</blockquote>
    ),
    // a code block scrolls inside itself (keyboard-focusable) instead of widening the page
    pre: ({ children }) => (
      <pre tabIndex={0} className="mt-4 overflow-x-auto rounded-lg bg-surface p-3 text-sm text-ink-muted">
        {children}
      </pre>
    ),
    a: ({ href, children }) => {
      const external = !!href && /^https?:\/\//.test(href);
      return (
        <a
          href={href}
          className="text-brand underline underline-offset-2 hover:no-underline"
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {children}
        </a>
      );
    },
    // A table scrolls inside its own region (keyboard-focusable, named after the heading above it) so the
    // page itself never scrolls sideways; table-scroll draws a shadow at the edge while there is more to see.
    table: ({ node, children }) => {
      const line = lineOf(node);
      const above = headings.filter((h) => h.line < line).at(-1);
      return (
        <div role="region" aria-label={above?.text ?? labels?.table} tabIndex={0} className="table-scroll mt-6 overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-sm tabular-nums">{children}</table>
        </div>
      );
    },
    th: ({ children }) => (
      <th scope="col" className="border-b-2 border-line px-3 py-2 text-left font-semibold text-ink">
        {children}
      </th>
    ),
    td: ({ children }) => <td className="border-b border-line px-3 py-2 align-top text-ink-muted">{children}</td>,
  };
}

export function Markdown({ children, labels }: { children: string; labels?: MarkdownLabels }) {
  const headings = uniqueHeadingIds(children);
  return (
    <ReactMarkdown {...markdownOptions} components={buildComponents(headings, labels)}>
      {children}
    </ReactMarkdown>
  );
}
