// lib/content/nav.ts
// Server-side only (lib/content reads files with node:fs): whether the header and footer link to the
// guides. True only when at least one guide is published in the page's language, so a language
// without guides never gets a link to an empty list. The layout passes the boolean to the client Header.
import { publishedGuides } from "./gate.ts";
import { LANGS, type Lang } from "./schema.ts";

export function guidesNavVisible(locale: string): boolean {
  if (!(LANGS as readonly string[]).includes(locale)) return false;
  return publishedGuides(locale as Lang).length > 0;
}
