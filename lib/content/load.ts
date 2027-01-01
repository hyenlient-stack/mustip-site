// lib/content/load.ts
// Reads guide files, the glossary and the approval ledger from disk (server side and scripts only).
// What may go live is decided in gate.ts, not here. Loaders never throw on bad content: they return
// errors, which content:check reports as MALFORMED and the gate treats as "not publishable".
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { frontmatterSchema, type Frontmatter, type Lang } from "./schema.ts";
import { splitFrontmatter } from "./text.ts";
import type { GlossaryEntry } from "./rules.ts";
import { parseLedger, type LedgerEvent, type LedgerIntegrity } from "./ledger.ts";
import { isProductionRuntime } from "./env.ts";
import { glossaryDigest } from "./canon.ts";

export type GuideEntry = { slug: string; lang: Lang; frontmatter: Frontmatter; body: string; file: string };
export type LoadError = { file: string; message: string };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Tests point this at a fixture folder. In production (isProductionRuntime: VERCEL, NODE_ENV=production
 * or NEXT_PUBLIC_SITE_URL set to the production URL) CONTENT_DIR is ignored.
 */
export function contentRoot(): string {
  return path.resolve(!isProductionRuntime() && process.env.CONTENT_DIR ? process.env.CONTENT_DIR : "content");
}

/**
 * messages/ko.json, or null. Vercel and the pnpm scripts run at the repo root, so the working
 * directory comes first; then the directories above it, above the running script (process.argv[1])
 * and above this file where the runtime defines __dirname (CommonJS, e.g. the Playwright runner).
 * import.meta.url is not used: the Playwright runner compiles this file to CommonJS.
 */
export function messagesKoPath(): string | null {
  const starts = [process.cwd()];
  if (process.argv[1]) starts.push(path.dirname(path.resolve(process.argv[1])));
  if (typeof __dirname === "string") starts.push(__dirname);
  for (const start of starts) {
    let dir = start;
    for (;;) {
      const f = path.join(dir, "messages", "ko.json");
      if (existsSync(f)) return f;
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return null;
}

/**
 * Attorney keys (featuredN) that have a featuredNName entry in messages/ko.json. Never throws: a
 * missing or unreadable file gives an empty set (so every page fails the key check) and an error.
 */
export function loadAttorneys(file: string | null = messagesKoPath()): { keys: Set<string>; error?: string } {
  const keys = new Set<string>();
  if (!file) return { keys, error: "messages/ko.json not found" };
  try {
    const j = JSON.parse(readFileSync(file, "utf8"));
    const a = j?.attorneys;
    if (!a || typeof a !== "object") return { keys, error: `${file}: no "attorneys" object` };
    for (const k of Object.keys(a)) {
      const m = /^(featured[1-9]\d*)Name$/.exec(k);
      if (m && typeof a[k] === "string" && a[k].trim()) keys.add(m[1]);
    }
    return { keys };
  } catch (e) {
    return { keys, error: `${file}: ${msg(e)}` };
  }
}

/** Throwing variant for callers that want a hard failure. */
export function knownAttorneyKeys(): Set<string> {
  const r = loadAttorneys();
  if (r.error) throw new Error(r.error);
  return r.keys;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The entry `name` of `dir`, found by LISTING the folder and comparing names case-insensitively, so
 * Windows (case-insensitive) and Linux/Vercel (case-sensitive) see the same thing. `wrongCase` is the
 * real name when it differs from `name` (e.g. "Reviews"): the callers report it as malformed and use
 * nothing from it, on every OS. null when there is no such entry (or the folder cannot be listed).
 */
export function findEntry(dir: string, name: string): { path: string; wrongCase?: string } | null {
  let names: string[];
  try { names = readdirSync(dir); } catch { return null; }
  if (names.includes(name)) return { path: path.join(dir, name) };
  const other = names.find((n) => n.toLowerCase() === name.toLowerCase());
  return other === undefined ? null : { path: path.join(dir, other), wrongCase: other };
}
const renameMsg = (found: string, name: string) => `"${found}" must be lowercase: rename to ${name} (Linux, where the site is built, would not find it)`;

export function loadGuides(): { entries: GuideEntry[]; errors: LoadError[] } {
  const entries: GuideEntry[] = [];
  const errors: LoadError[] = [];
  const found = findEntry(contentRoot(), "guides");
  if (!found) return { entries, errors };
  if (found.wrongCase) return { entries, errors: [{ file: found.wrongCase, message: renameMsg(found.wrongCase, "guides") }] };
  const dir = found.path;
  let slugs: string[];
  try { slugs = readdirSync(dir); } catch (e) { return { entries, errors: [{ file: "guides", message: msg(e) }] }; }
  for (const slug of slugs) {
    const sdir = path.join(dir, slug);
    try {
      if (!statSync(sdir).isDirectory() || slug.startsWith("_")) continue;
    } catch (e) { errors.push({ file: slug, message: msg(e) }); continue; }
    if (!SLUG_RE.test(slug)) {
      errors.push({ file: slug, message: "folder name must be lowercase words joined by single hyphens (a-z, 0-9)" });
      continue;
    }
    let files: string[];
    try { files = readdirSync(sdir); } catch (e) { errors.push({ file: slug, message: msg(e) }); continue; }
    for (const f of files) {
      // `en|ja|zh.brief.md` is the translator's brief written by `content:translate-prep`: never a guide, never an
      // error. Only those exact names: `ko.brief.md` (there is no brief for the master), `x.brief.md`, `brief.md` are reported.
      if (/^(en|ja|zh)\.brief\.md$/.test(f)) continue;
      const m = /^(ko|en|ja|zh)\.md$/.exec(f);
      if (!m) {
        if (f.endsWith(".md")) errors.push({ file: `${slug}/${f}`, message: "file name must be ko|en|ja|zh.md" });
        continue;
      }
      const file = `${slug}/${f}`;
      let raw: string;
      try { raw = readFileSync(path.join(sdir, f), "utf8"); } catch (e) { errors.push({ file, message: `cannot read: ${msg(e)}` }); continue; }
      const parts = splitFrontmatter(raw);
      if (!parts) { errors.push({ file, message: "no frontmatter" }); continue; }
      let data: unknown;
      try { data = parseYaml(parts.yaml); } catch (e) { errors.push({ file, message: `yaml: ${msg(e)}` }); continue; }
      const r = frontmatterSchema.safeParse(data);
      if (!r.success) {
        errors.push({ file, message: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
        continue;
      }
      entries.push({ slug, lang: m[1] as Lang, frontmatter: r.data, body: parts.body, file });
    }
  }
  return { entries, errors };
}

/**
 * `error` set means the file is malformed: it then counts as unreviewed with no terms. `digest` is
 * glossaryDigest({version, reviewed, terms}) (canon.ts), the value hashed into every translation (not into Korean masters).
 */
export type Glossary = { version: number; reviewed: boolean; terms: GlossaryEntry[]; digest: string; error?: string };

const LANG_KEYS = ["ko", "en", "ja", "zh"] as const;

/**
 * A missing file is an unreviewed, empty glossary (version 0). Its digest (version, reviewed and every
 * term) is part of every contentHash. A malformed file is unreviewed with no terms (translations are
 * withdrawn) and reports an error, which fails the build (content:check: MALFORMED). Its digest is
 * that of the empty glossary, so every translation's hash changes too: what the attorney approved was a
 * different glossary.
 */
export function loadGlossary(): Glossary {
  const found = findEntry(contentRoot(), "glossary.json");
  if (!found) return withDigest({ version: 0, reviewed: false, terms: [] });
  if (found.wrongCase) return bad(0, renameMsg(found.wrongCase, "glossary.json"));
  const f = found.path;
  let text = "";
  try {
    text = readFileSync(f, "utf8");
    const j = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (!j || typeof j !== "object") throw new Error("not a JSON object");
    if (!Number.isInteger(j.version)) throw new Error('"version" must be an integer');
    const terms = j.terms ?? [];
    if (!Array.isArray(terms)) return bad(j.version, '"terms" must be an array');
    for (const [i, t] of terms.entries()) {
      if (!t || typeof t !== "object") return bad(j.version, `terms[${i}] is not an object`);
      for (const k of LANG_KEYS) if (t[k] !== undefined && typeof t[k] !== "string") return bad(j.version, `terms[${i}].${k} must be a string`);
      if (typeof t.ko !== "string" || !t.ko.trim()) return bad(j.version, `terms[${i}].ko is missing`);
    }
    return withDigest({ version: j.version, reviewed: j.reviewed === true, terms });
  } catch (e) {
    const v = /"version"\s*:\s*(\d+)/.exec(text);
    return bad(v ? Number(v[1]) : 0, msg(e));
  }
}
function withDigest(g: Omit<Glossary, "digest">): Glossary {
  return { ...g, digest: glossaryDigest(g) };
}
function bad(version: number, error: string): Glossary {
  return withDigest({ version, reviewed: false, terms: [], error: `glossary.json: ${error}` });
}

/**
 * All events of one guide's ledger file (every language, this slug only), in file order, plus errors
 * (any error makes the whole file untrusted). Read and parsed once; the gate partitions by language.
 */
export type LedgerFile = { events: LedgerEvent[]; errors: string[] } & LedgerIntegrity;

export function loadLedgerFile(slug: string): LedgerFile {
  const none = { duplicateSig: null, chain: null };
  const dir = findEntry(contentRoot(), "reviews");
  if (!dir) return { events: [], errors: [], ...none };
  if (dir.wrongCase) return { events: [], errors: [renameMsg(dir.wrongCase, "reviews")], ...none };
  const found = findEntry(dir.path, `${slug}.jsonl`);
  if (!found) return { events: [], errors: [], ...none };
  if (found.wrongCase) return { events: [], errors: [renameMsg(found.wrongCase, `${slug}.jsonl`)], ...none };
  const f = found.path;
  let text: string;
  try { text = readFileSync(f, "utf8"); } catch (e) { return { events: [], errors: [`cannot read: ${msg(e)}`], ...none }; }
  const r = parseLedger(text);
  return { events: r.events.filter((e) => e.slug === slug), errors: r.errors, duplicateSig: r.duplicateSig, chain: r.chain };
}

/** Events for one language of a guide, in file order, plus the file's errors and integrity (duplicate signature, chain). */
export function loadLedger(slug: string, lang: Lang): LedgerFile {
  const r = loadLedgerFile(slug);
  return { ...r, events: r.events.filter((e) => e.lang === lang) };
}
