// lib/content/schema.ts
// Frontmatter of a guide file: content/guides/<slug>/<lang>.md
import { z } from "zod";
import { INVISIBLE_CLASS } from "./chars.ts";

export const LANGS = ["ko", "en", "ja", "zh"] as const;
export type Lang = (typeof LANGS)[number];

/** True for a real calendar date written YYYY-MM-DD (rejects 2001-13-45 and 2026-02-30). */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** isoDate + n calendar months, the day clamped to the end of a shorter month. Pure date arithmetic (no time zone). */
export function addMonths(isoDate: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m || !isRealDate(isoDate)) throw new Error(`not a real date: ${isoDate}`);
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + n;
  const y = Math.floor(total / 12);
  const mo = total % 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const d = Math.min(Number(m[3]), last);
  return `${String(y).padStart(4, "0")}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** isoDate + n calendar days (n may be negative). Pure date arithmetic (no time zone). */
export function addDays(isoDate: string, n: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || !isRealDate(isoDate) || !Number.isInteger(n)) throw new Error(`not a real date: ${isoDate}`);
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The UPPER bound the gate accepts: `expires` at most this many months after `asOf` (older approvals stay valid). */
export const APPROVAL_MONTHS = 6;

/**
 * How long a NEW approval lasts (Wave E): the bot and `pnpm content approve` write expires = asOf + 90 days.
 * Shorter than the gate's bound on purpose: it limits how long an earlier signed approval could be revived
 * by truncating a ledger (see CLAUDE.md, Known limitations).
 */
export const APPROVAL_DAYS = 90;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD")
  .refine(isRealDate, "not a real calendar date");
// Whether the key exists in messages/ko.json is checked in the gate (loadAttorneys in load.ts, read by loadContext), not here.
const attorneyKey = z.string().regex(/^featured[1-9]\d*$/, 'attorney key such as "featured1"');
/**
 * The owner's byline decision: a public guide is credited to the FIRM only. `author: firm` is the
 * public byline; `reviewedBy` stays an attorney key (the internal record: approvals, signatures and
 * the ledger use it) and is never shown publicly. An attorney key as author still validates.
 */
export const FIRM_AUTHOR = "firm";
const authorKey = z.union([z.literal(FIRM_AUTHOR), attorneyKey], { error: 'author must be "firm" or an attorney key such as "featured1"' });
const httpsUrl = z.url().refine((u) => u.startsWith("https://"), "must be an https:// URL");

export const sourceSchema = z.object({ label: z.string().min(2), url: httpsUrl }).strict();

/** Line breaks, control and format characters (bidi controls, zero-width characters): never in a one-line quote. */
const HIDDEN_OR_BREAK = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
/** The renderer's invisible set (render-text.ts cleanText), one match, no global state. */
const INVISIBLE_ONE = new RegExp(INVISIBLE_CLASS, "u");
export const QUOTE_MAX = 300;
const quoteText = z
  .string()
  .refine((q) => q.trim().length >= 1, "quote is empty")
  .refine((q) => [...q.trim()].length <= QUOTE_MAX, `quote is longer than ${QUOTE_MAX} characters`)
  .refine((q) => !HIDDEN_OR_BREAK.test(q), "quote must be one line without control, bidi or zero-width characters")
  .refine((q) => !INVISIBLE_ONE.test(q), "quote contains an invisible character (the same set the renderer removes)");

/** One checkable statement of fact. Only the Korean master carries these. */
export const factSchema = z.object({
  id: z.string().min(1),
  claim: z.string().min(5),
  source: httpsUrl,
  // Informational only: no longer gates publishing and is excluded from the hash.
  verified: z.boolean().default(false),
  effectiveFrom: isoDate.optional(),
  effectiveUntil: isoDate.optional(),
  // Pass 3b: the exact words of the source that back the claim, and the day the source was read.
  // Both are hashed only when present (canon.ts), so files without them keep their hash.
  quote: quoteText.optional(),
  // not after today (KST): checked in checkDates, because the schema has no "today"
  retrievedOn: isoDate.optional(),
}).strict();

export const checksSchema = z.object({
  backTranslation: z.boolean(),
  glossary: z.boolean(),
  numbers: z.boolean(),
  crossModel: z.boolean(),
}).strict();

export const frontmatterSchema = z
  .object({
    title: z.string().min(5).max(110),
    description: z.string().min(20).max(260),
    // draft: work in progress; published: the owner asks for it to go live (the gate still needs an approval)
    status: z.enum(["draft", "published"]),
    datePublished: isoDate.optional(),
    dateModified: isoDate.optional(),
    lastVerified: isoDate.optional(),
    // Required for publishing; the gate checks it, the schema keeps it optional for drafts.
    reviewDue: isoDate.optional(),
    author: authorKey.optional(),
    reviewedBy: attorneyKey.optional(),
    sources: z.array(sourceSchema).default([]),
    facts: z.array(factSchema).default([]),
    translation: z
      .object({
        from: z.literal("ko"),
        // contentHash of the Korean master this translation was made from (gate.ts compares it).
        fromHash: z.string().min(8).optional(),
        checks: checksSchema,
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((fm, ctx) => {
    const ids = new Set<string>();
    fm.facts.forEach((f, i) => {
      if (ids.has(f.id)) ctx.addIssue({ code: "custom", path: ["facts", i, "id"], message: `duplicate fact id "${f.id}"` });
      ids.add(f.id);
      if (f.effectiveFrom && f.effectiveUntil && f.effectiveFrom > f.effectiveUntil) {
        ctx.addIssue({ code: "custom", path: ["facts", i, "effectiveUntil"], message: `fact "${f.id}" ends (${f.effectiveUntil}) before it takes effect (${f.effectiveFrom})` });
      }
    });
    if (fm.datePublished && fm.dateModified && fm.dateModified < fm.datePublished) {
      ctx.addIssue({ code: "custom", path: ["dateModified"], message: "dateModified is before datePublished" });
    }
  });

export type Frontmatter = z.infer<typeof frontmatterSchema>;
export type Fact = z.infer<typeof factSchema>;

/**
 * Date rules that need "today" (the KST date from todayKST()), so they live in the gate, not the schema.
 * Returns blocker strings; an empty list means the dates are fine.
 */
export function checkDates(fm: Frontmatter, today: string): string[] {
  const out: string[] = [];
  const fields: [string, string | undefined][] = [
    ["datePublished", fm.datePublished],
    ["dateModified", fm.dateModified],
    ["lastVerified", fm.lastVerified],
    ["reviewDue", fm.reviewDue],
    ...fm.facts.flatMap((f): [string, string | undefined][] => [
      [`facts.${f.id}.effectiveFrom`, f.effectiveFrom],
      [`facts.${f.id}.effectiveUntil`, f.effectiveUntil],
      [`facts.${f.id}.retrievedOn`, f.retrievedOn],
    ]),
  ];
  for (const [name, v] of fields) if (v !== undefined && !isRealDate(v)) out.push(`${name} "${v}" is not a real date`);
  if (fm.lastVerified && fm.lastVerified > today) out.push(`lastVerified ${fm.lastVerified} is after today (${today})`);
  if (fm.datePublished && fm.datePublished > today) out.push(`datePublished ${fm.datePublished} is after today (${today})`);
  if (fm.dateModified && fm.dateModified > today) out.push(`dateModified ${fm.dateModified} is after today (${today})`);
  for (const f of fm.facts) if (f.retrievedOn && f.retrievedOn > today) out.push(`facts.${f.id}.retrievedOn ${f.retrievedOn} is after today (${today})`);
  if (fm.datePublished && fm.dateModified && fm.dateModified < fm.datePublished) {
    out.push(`dateModified ${fm.dateModified} is before datePublished ${fm.datePublished}`);
  }
  return out;
}
