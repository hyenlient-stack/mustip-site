// lib/content/text.ts
// Pure text helpers shared by the site, the checker and the tests. No fs, no framework imports.
// (The old body-only masterHash and the digit-set number lock were replaced by canon.ts and quantities.ts.)

/** Split "---\nyaml\n---\nbody". Returns null when there is no frontmatter. */
export function splitFrontmatter(raw: string): { yaml: string; body: string } | null {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  return m ? { yaml: m[1], body: m[2] } : null;
}
