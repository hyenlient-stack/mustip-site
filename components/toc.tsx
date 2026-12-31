// components/toc.tsx
// Table of contents of a guide: a plain list of links to the h2 headings (h3 nested), built from the
// same ids the headings carry (lib/content/headings.ts). Server component, no JavaScript: it is a
// <details open>, so a reader can fold it, and it is part of the served HTML.
import type { HeadingInfo } from "@/lib/content/headings";

/** A guide gets contents when it has at least this many h2 headings. */
export const TOC_MIN_H2 = 3;

export function Toc({ headings, label, title }: { headings: HeadingInfo[]; label: string; title: string }) {
  if (headings.filter((h) => h.level === 2).length < TOC_MIN_H2) return null;
  // group each h2 with the h3 headings that follow it (an h3 before the first h2 is listed on its own)
  const groups: { h: HeadingInfo; kids: HeadingInfo[] }[] = [];
  for (const h of headings) {
    if (h.level === 2 || groups.length === 0) groups.push({ h, kids: [] });
    else groups[groups.length - 1].kids.push(h);
  }
  // below md every link and the summary are at least 44 px tall (touch)
  const link = "inline-block py-1 text-brand underline-offset-2 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center";
  return (
    <nav aria-label={label} className="mt-8 max-w-(--measure) rounded-lg bg-surface px-4 py-3 text-sm print:hidden">
      <details open>
        <summary className="cursor-pointer py-1 font-semibold text-ink max-md:flex max-md:min-h-11 max-md:items-center">{title}</summary>
        <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-ink-muted marker:text-ink-subtle">
          {groups.map(({ h, kids }) => (
            <li key={h.id}>
              <a href={`#${h.id}`} className={link}>
                {h.text}
              </a>
              {kids.length > 0 && (
                <ol className="list-[lower-alpha] space-y-0.5 pl-5">
                  {kids.map((k) => (
                    <li key={k.id}>
                      <a href={`#${k.id}`} className={link}>
                        {k.text}
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
      </details>
    </nav>
  );
}
