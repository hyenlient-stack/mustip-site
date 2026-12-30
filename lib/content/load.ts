// lib/content/load.ts
// Reads guide files from disk (server side and scripts only) and decides what is publishable.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { LANGS, frontmatterSchema, type Frontmatter, type Lang } from "./schema.ts";
import { masterHash, splitFrontmatter, type GlossaryEntry } from "./text.ts";

export type GuideEntry = { slug: string; lang: Lang; frontmatter: Frontmatter; body: string; file: string };
export type LoadError = { file: string; message: string };

/** Tests point this at a fixture folder; production uses ./content. */
export function contentRoot(): string {
  return path.resolve(process.env.CONTENT_DIR ?? "content");
}

export function loadGuides(): { entries: GuideEntry[]; errors: LoadError[] } {
  const dir = path.join(contentRoot(), "guides");
  const entries: GuideEntry[] = [];
  const errors: LoadError[] = [];
  if (!existsSync(dir)) return { entries, errors };
  for (const slug of readdirSync(dir)) {
    const sdir = path.join(dir, slug);
    if (!statSync(sdir).isDirectory() || slug.startsWith("_")) continue;
    for (const f of readdirSync(sdir)) {
      const m = /^(ko|en|ja|zh)\.md$/.exec(f);
      if (!m) {
        if (f.endsWith(".md")) errors.push({ file: `${slug}/${f}`, message: "file name must be ko|en|ja|zh.md" });
        continue;
      }
      const file = `${slug}/${f}`;
      const parts = splitFrontmatter(readFileSync(path.join(sdir, f), "utf8"));
      if (!parts) { errors.push({ file, message: "no frontmatter" }); continue; }
      let data: unknown;
      try { data = parseYaml(parts.yaml); } catch (e) { errors.push({ file, message: `yaml: ${(e as Error).message}` }); continue; }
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

export function loadGlossary(): { reviewed: boolean; terms: GlossaryEntry[] } {
  const f = path.join(contentRoot(), "glossary.json");
  if (!existsSync(f)) return { reviewed: false, terms: [] };
  const j = JSON.parse(readFileSync(f, "utf8"));
  return { reviewed: j.reviewed === true, terms: j.terms ?? [] };
}

/** Why an entry may not go live. An empty list means it is publishable. */
export function publishProblems(e: GuideEntry, master: GuideEntry | undefined): string[] {
  const f = e.frontmatter;
  const p: string[] = [];
  if (f.status !== "published") p.push(`status is "${f.status}"`);
  if (!f.author) p.push("no author");
  if (!f.reviewedBy) p.push("no reviewing attorney");
  if (!f.lastVerified) p.push("no lastVerified date");
  if (!f.datePublished) p.push("no datePublished");
  if (!f.dateModified) p.push("no dateModified");
  if (f.sources.length < 1) p.push("no sources");
  if (e.lang === "ko") {
    if (f.facts.length < 1) p.push("no fact table");
    const open = f.facts.filter((x) => !x.verified);
    if (open.length) p.push(`${open.length} unverified fact(s): ${open.map((x) => x.id).join(", ")}`);
  } else {
    if (!master) p.push("no Korean master");
    else {
      if (publishProblems(master, undefined).length) p.push("the Korean master is not publishable");
      const t = f.translation;
      if (!t) p.push("no translation record");
      else {
        if (t.masterHash !== masterHash(master.body)) p.push("stale: the Korean master changed after this translation");
        const failed = Object.entries(t.checks).filter(([, ok]) => !ok).map(([k]) => k);
        if (failed.length) p.push(`translation checks not passed: ${failed.join(", ")}`);
      }
    }
  }
  return p;
}

function masterOf(entries: GuideEntry[], e: GuideEntry) {
  return e.lang === "ko" ? undefined : entries.find((x) => x.slug === e.slug && x.lang === "ko");
}

export function publishedGuides(lang?: Lang): GuideEntry[] {
  const { entries } = loadGuides();
  const gloss = loadGlossary();
  return entries
    .filter((e) => (lang ? e.lang === lang : true))
    .filter((e) => publishProblems(e, masterOf(entries, e)).length === 0)
    // translated pages also need the approved glossary
    .filter((e) => e.lang === "ko" || gloss.reviewed)
    .sort((a, b) => (b.frontmatter.dateModified ?? "").localeCompare(a.frontmatter.dateModified ?? ""));
}

export function getPublishedGuide(slug: string, lang: Lang): GuideEntry | undefined {
  return publishedGuides(lang).find((e) => e.slug === slug);
}

export function publishedLangs(slug: string): Lang[] {
  const all = publishedGuides().filter((e) => e.slug === slug).map((e) => e.lang);
  return LANGS.filter((l) => all.includes(l));
}

export function manifest() {
  return publishedGuides().map((e) => ({ slug: e.slug, lang: e.lang, dateModified: e.frontmatter.dateModified! }));
}
