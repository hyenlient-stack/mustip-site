// lib/content/canon.ts
// The canonical hash of one guide file. The approval ledger is keyed by this hash, so anything the
// attorney reads and signs off on must be in it, and anything cosmetic (CRLF, trailing spaces,
// the derived `verified` flags) must not be. This is a change detector, not a legal check:
// the attorney's checklist (Patent Attorney Act art. 8-5) is the control.
import { createHash } from "node:crypto";
import type { GuideEntry } from "./load.ts";

const nfc = (s: string) => s.normalize("NFC");

/** CRLF to LF, trailing whitespace trimmed per line, exactly one trailing newline. */
export function normalizeBody(body: string): string {
  const lines = nfc(body).replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t\f\v\u00a0]+$/, ""));
  return lines.join("\n").replace(/\n+$/, "") + "\n";
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

const s = (v: string | undefined) => (v === undefined ? null : nfc(v));

const deepNfc = (v: unknown): unknown =>
  typeof v === "string" ? nfc(v) : Array.isArray(v) ? v.map(deepNfc) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, deepNfc(x)])) : v;

/**
 * The glossary as it is hashed into every TRANSLATION: sha256 of the canonical JSON (keys sorted, NFC)
 * of {version, reviewed, terms}. Any change to a term, a note, the reviewed flag or the version changes
 * every translation's hash, so no translation approved against another glossary stays published. A
 * Korean master does not depend on the glossary (it governs translations only): contentHash ignores
 * the digest for lang "ko". (Before Wave C
 * only the hand-bumped "version" number was hashed: a changed term under the same number kept every
 * approval.)
 */
export function glossaryDigest(g: { version: number; reviewed: boolean; terms: readonly unknown[] }): string {
  const canonical = JSON.stringify(sortKeys(deepNfc({ version: g.version, reviewed: g.reviewed, terms: g.terms })));
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/** glossaryDigest is Glossary.digest from loadGlossary() (glossaryDigest above); ignored for a Korean master. */
export function contentHash(e: GuideEntry, glossaryDigest: string): string {
  const f = e.frontmatter;
  const obj = {
    title: s(f.title),
    description: s(f.description),
    body: normalizeBody(e.body),
    author: s(f.author),
    reviewedBy: s(f.reviewedBy),
    reviewDue: s(f.reviewDue),
    // shown to readers and as JSON-LD lastReviewed, so the attorney signs off on it
    lastVerified: s(f.lastVerified),
    // JSON-LD datePublished/dateModified and the sitemap lastmod: readers and search engines see them
    datePublished: s(f.datePublished),
    dateModified: s(f.dateModified),
    sources: f.sources.map((x) => ({ label: s(x.label), url: s(x.url) })),
    facts: f.facts.map((x) => ({
      claim: s(x.claim), source: s(x.source), effectiveFrom: s(x.effectiveFrom), effectiveUntil: s(x.effectiveUntil),
      // Pass 3b: present ONLY when set (never as null), so every file written before these fields
      // existed keeps its hash and its approval. Adding, changing or removing either changes the hash.
      ...(x.quote !== undefined ? { quote: nfc(x.quote) } : {}),
      ...(x.retrievedOn !== undefined ? { retrievedOn: nfc(x.retrievedOn) } : {}),
    })),
    // the glossary governs translations only: a Korean master never depends on it
    glossaryDigest: e.lang === "ko" ? null : glossaryDigest,
    fromHash: s(f.translation?.fromHash),
    // the translator's four self-checks are shown in the pack and approved with the text (keys sorted below)
    translationChecks: f.translation ? { ...f.translation.checks } : null,
  };
  return createHash("sha256").update(JSON.stringify(sortKeys(obj)), "utf8").digest("hex");
}

/** 8 characters: for reports and logs only. */
export function shortHash(h: string): string {
  return h.slice(0, 8);
}

/** The confirmation code the attorney types into `approve`: the first 12 hex characters of the hash. */
export const APPROVAL_CODE_LENGTH = 12;
export function approvalCode(h: string): string {
  return h.slice(0, APPROVAL_CODE_LENGTH);
}
