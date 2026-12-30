// lib/content/schema.ts
// Frontmatter of a guide file: content/guides/<slug>/<lang>.md
import { z } from "zod";

export const LANGS = ["ko", "en", "ja", "zh"] as const;
export type Lang = (typeof LANGS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
const attorneyKey = z.string().regex(/^featured\d$/, 'attorney key such as "featured1"');

export const sourceSchema = z.object({ label: z.string().min(2), url: z.url() });

/** One checkable statement of fact. Only the Korean master carries these. */
export const factSchema = z.object({
  id: z.string().min(1),
  claim: z.string().min(5),
  source: z.url(),
  verified: z.boolean(),
});

export const checksSchema = z.object({
  backTranslation: z.boolean(),
  glossary: z.boolean(),
  numbers: z.boolean(),
  crossModel: z.boolean(),
});

export const frontmatterSchema = z.object({
  title: z.string().min(5).max(110),
  description: z.string().min(20).max(260),
  status: z.enum(["draft", "reviewed", "published"]),
  datePublished: isoDate.optional(),
  dateModified: isoDate.optional(),
  lastVerified: isoDate.optional(),
  reviewDue: isoDate.optional(),
  author: attorneyKey.optional(),
  reviewedBy: attorneyKey.optional(),
  sources: z.array(sourceSchema).default([]),
  facts: z.array(factSchema).default([]),
  translation: z
    .object({ from: z.literal("ko"), masterHash: z.string().min(8), checks: checksSchema })
    .optional(),
});

export type Frontmatter = z.infer<typeof frontmatterSchema>;
export type Fact = z.infer<typeof factSchema>;
