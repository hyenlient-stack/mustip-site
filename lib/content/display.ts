// lib/content/display.ts
// The labels a guide shows (author, lastVerified), shared by the guides index and the guide page so
// the two can never disagree. A translation is not reviewed itself: it shows the Korean MASTER's
// author and lastVerified (the gate also requires its author and reviewedBy to equal the master's).
// `author` is returned as stored ("firm" for the public byline); the reviewer is never displayed.
// Plain TS, types only: usable from the pages (webpack), Playwright and Node type-stripping.
import type { GuideEntry } from "./load.ts";

export type DisplayMeta = { author?: string; lastVerified?: string };

/** `master` is the published Korean master of the same slug (ignored for a Korean entry). */
export function displayMeta(entry: GuideEntry, master: GuideEntry | undefined): DisplayMeta {
  const f = entry.lang !== "ko" && master ? master.frontmatter : entry.frontmatter;
  return { author: f.author, lastVerified: f.lastVerified };
}
