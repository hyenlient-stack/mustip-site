// lib/content/chars.ts
// Character classes shared by the renderer's cleaning (render-text.ts) and the schema (schema.ts), kept in
// a file with no dependencies so the schema does not pull in the Markdown pipeline.

/** Invisible characters: Unicode Cf (ZWSP, ZWJ, bidi controls, BOM, soft hyphen ...), variation selectors, Hangul fillers, CGJ, Braille blank, tag-like selectors. */
export const INVISIBLE_CLASS = "[\\p{Cf}\\uFE00-\\uFE0F\\u180B-\\u180F\\u115F\\u1160\\u3164\\uFFA0\\u034F\\u17B4\\u17B5\\u2800\\u{E0100}-\\u{E01EF}]";
