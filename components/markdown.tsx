// components/markdown.tsx
// Renders a guide body. Server component: the HTML is in the page source, which is the point.
import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

function nodeText(n: ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(nodeText).join("");
  if (n && typeof n === "object" && "props" in n) return nodeText((n as { props: { children?: ReactNode } }).props.children);
  return "";
}

/** Anchor id that keeps Korean, Japanese and Chinese letters. */
export function headingId(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

const components: Components = {
  h2: ({ children }) => (
    <h2 id={headingId(nodeText(children))} className="mt-12 scroll-mt-24 text-xl font-bold text-ink md:text-2xl">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 id={headingId(nodeText(children))} className="mt-8 scroll-mt-24 text-lg font-bold text-ink">
      {children}
    </h3>
  ),
  p: ({ children }) => <p className="mt-4 leading-relaxed text-ink-muted">{children}</p>,
  ul: ({ children }) => <ul className="mt-4 list-disc space-y-1.5 pl-5 text-ink-muted">{children}</ul>,
  ol: ({ children }) => <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-ink-muted">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote className="mt-4 border-l-4 border-line pl-4 text-ink-muted">{children}</blockquote>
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
  table: ({ children }) => (
    <div className="mt-6 overflow-x-auto">
      <table className="w-full min-w-[28rem] border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-line bg-surface px-3 py-2 text-left font-semibold text-ink">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-line px-3 py-2 align-top text-ink-muted">{children}</td>,
};

export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
