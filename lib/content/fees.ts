// lib/content/fees.ts
// Official fee tables as data (content/data/fees.json) and a pure Markdown generator for them, used by
// `pnpm content:fees <table-id>`. An AUTHORING aid only: it prints a table for a writer to paste into a
// guide; it never edits a guide, never decides publishing, and the generated numbers still need a fact
// and the attorney's check like any other number (Patent Attorney Act art. 8-5: the attorney's
// checklist is the control, the tools are tripwires).
//
// A cell is one of
//   - an integer: an amount in KRW, printed 13,000원 / KRW 13,000 / 13,000ウォン / 13,000韩元 (the forms the
//     quantity lock in quantities.ts reads as KRW);
//   - { "percent": n }: printed n%;
//   - { "text": {ko,en,ja,zh}, "amounts": [..] }: a sentence per language with {0}, {1}, ... replaced by
//     the formatted amounts (for cells such as "1개월마다 240,000원").
import { readFileSync } from "node:fs";
import { z } from "zod";
import { LANGS, isRealDate, type Lang } from "./schema.ts";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").refine(isRealDate, "not a real calendar date");
const httpsUrl = z.url().refine((u) => u.startsWith("https://"), "must be an https:// URL");
/** One table cell of text: no pipes (they would split the Markdown cell), no line breaks or hidden characters. */
const cellText = z.string().trim().min(1).refine((t) => !/[|\p{Cc}\p{Cf}\u2028\u2029]/u.test(t), "no |, line breaks or hidden characters");
const langMap = z.object({ ko: cellText, en: cellText, ja: cellText, zh: cellText }).strict();
const amount = z.number().int().nonnegative();

const cellSchema = z.union([
  amount,
  z.object({ percent: z.number().nonnegative() }).strict(),
  z.object({ text: langMap, amounts: z.array(amount).min(1) }).strict(),
]);
export type FeeCell = z.infer<typeof cellSchema>;

const tableSchema = z
  .object({
    /** header row, first column included */
    columns: z.array(langMap).min(2),
    rows: z.array(z.object({ label: langMap, cells: z.array(cellSchema).min(1) }).strict()).min(1),
    currency: z.literal("KRW"),
    source: httpsUrl,
    // true: effectiveFrom is a legal start date taken from the guides' sources. false: the start date is
    // NOT known; the table carries only `checkedOn` (the day the amounts were checked), which is a lower
    // bound for --as-of and must never be written into a fact's effectiveFrom.
    effectiveFromVerified: z.boolean(),
    effectiveFrom: isoDate.optional(),
    checkedOn: isoDate.optional(),
    effectiveUntil: isoDate.optional(),
    retrievedOn: isoDate,
    note: z.string().trim().min(1),
  })
  .strict()
  .superRefine((t, ctx) => {
    if (t.effectiveFromVerified) {
      if (!t.effectiveFrom) ctx.addIssue({ code: "custom", path: ["effectiveFrom"], message: "effectiveFromVerified: true needs effectiveFrom" });
      if (t.checkedOn) ctx.addIssue({ code: "custom", path: ["checkedOn"], message: "checkedOn is only for tables whose start date is not verified" });
    } else {
      if (t.effectiveFrom) ctx.addIssue({ code: "custom", path: ["effectiveFrom"], message: "effectiveFromVerified: false must not state an effectiveFrom (use checkedOn)" });
      if (!t.checkedOn) ctx.addIssue({ code: "custom", path: ["checkedOn"], message: "effectiveFromVerified: false needs checkedOn" });
    }
    const from = t.effectiveFrom ?? t.checkedOn;
    if (from && t.effectiveUntil && t.effectiveUntil < from) {
      ctx.addIssue({ code: "custom", path: ["effectiveUntil"], message: `effectiveUntil ${t.effectiveUntil} is before ${from}` });
    }
    t.rows.forEach((r, i) => {
      if (r.cells.length !== t.columns.length - 1) {
        ctx.addIssue({ code: "custom", path: ["rows", i, "cells"], message: `row ${i + 1} has ${r.cells.length} cells, the header needs ${t.columns.length - 1}` });
      }
      r.cells.forEach((c, k) => {
        if (typeof c !== "object" || !("text" in c)) return;
        for (const lang of LANGS) {
          const used = [...c.text[lang].matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
          const want = c.amounts.map((_, n) => n);
          if (used.length !== want.length || want.some((n) => !used.includes(n))) {
            ctx.addIssue({ code: "custom", path: ["rows", i, "cells", k, "text", lang], message: `placeholders must be {0}..{${want.length - 1}}, each once` });
          }
        }
      });
    });
  });
export type FeeTable = z.infer<typeof tableSchema>;

export const feesSchema = z
  .object({
    version: z.literal(1),
    tables: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "table id: lowercase words joined by hyphens"), tableSchema),
  })
  .strict();
export type FeesData = z.infer<typeof feesSchema>;

export type FeesLoad = { ok: true; data: FeesData } | { ok: false; error: string };

export function parseFees(json: unknown): FeesLoad {
  const r = feesSchema.safeParse(json);
  if (r.success) return { ok: true, data: r.data };
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ") };
}

/** Reads and validates a fees file. Never throws. */
export function loadFeesFile(file: string): FeesLoad {
  let raw: string;
  try { raw = readFileSync(file, "utf8"); } catch (e) { return { ok: false, error: `${file}: ${e instanceof Error ? e.message : String(e)}` }; }
  try { return parseFees(JSON.parse(raw)); } catch (e) { return { ok: false, error: `${file}: ${e instanceof Error ? e.message : String(e)}` }; }
}

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** An amount in the house style of each language (the forms quantities.ts reads as KRW). */
export function formatKRW(n: number, lang: Lang): string {
  const v = thousands(n);
  if (lang === "ko") return `${v}원`;
  if (lang === "en") return `KRW ${v}`;
  if (lang === "ja") return `${v}ウォン`;
  return `${v}韩元`;
}

function cellOut(c: FeeCell, lang: Lang): string {
  if (typeof c === "number") return formatKRW(c, lang);
  if ("percent" in c) return `${c.percent}%`;
  return c.text[lang].replace(/\{(\d+)\}/g, (_, n: string) => formatKRW(c.amounts[Number(n)], lang));
}

/** The table as Markdown (header, delimiter row, one line per row), ending with a newline. */
export function renderFeeTable(t: FeeTable, lang: Lang): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [
    line(t.columns.map((c) => c[lang])),
    `|${t.columns.map(() => "---").join("|")}|`,
    ...t.rows.map((r) => line([r.label[lang], ...r.cells.map((c) => cellOut(c, lang))])),
  ].join("\n") + "\n";
}

export type FeeResult = { ok: true; markdown: string; table: FeeTable } | { ok: false; reason: string };

/** The Markdown table for `id`, refused (Korean reason) when the id is unknown or the table is not in effect on `asOf`. */
export function feeTableFor(data: FeesData, id: string, lang: Lang, asOf: string): FeeResult {
  const t = Object.hasOwn(data.tables, id) ? data.tables[id] : undefined;
  if (!t) return { ok: false, reason: `알 수 없는 표입니다: ${id} (있는 표: ${Object.keys(data.tables).join(", ")})` };
  const note = `\n참고: ${t.note}`;
  if (!t.effectiveFromVerified && t.checkedOn && asOf < t.checkedOn) {
    // never claim a legal start date that nobody verified
    return { ok: false, reason: `${id} 표: 시행일 미확인: ${t.checkedOn} 확인 기준 자료입니다. 그 이전 기준일은 지원하지 않습니다 (기준일 ${asOf})${note}` };
  }
  if (t.effectiveFromVerified && t.effectiveFrom && asOf < t.effectiveFrom) {
    return { ok: false, reason: `${id} 표는 ${t.effectiveFrom}부터 적용됩니다. 기준일 ${asOf}에는 아직 적용되지 않습니다 (--as-of로 적용일 이후 날짜를 주거나 현재 표를 확인하세요)${note}` };
  }
  if (t.effectiveUntil && asOf > t.effectiveUntil) {
    return { ok: false, reason: `${id} 표는 ${t.effectiveUntil}까지만 적용됩니다. 기준일 ${asOf}에는 지난 자료입니다 (공식 출처에서 새 금액을 확인해 content/data/fees.json을 고치세요)${note}` };
  }
  return { ok: true, markdown: renderFeeTable(t, lang), table: t };
}

export const FEES_USAGE = "사용법: pnpm content:fees <표 id> [--lang ko|en|ja|zh] [--as-of YYYY-MM-DD]   (표 id 예: patent-annual)";
export type FeesArgs = { ok: true; id: string; lang: Lang; asOf?: string } | { ok: false; reason: string };

/** Arguments of `content:fees`: one table id, optional --lang and --as-of (also --x=value), nothing else. */
export function parseFeesArgs(argv: readonly string[]): FeesArgs {
  const pos: string[] = [];
  const opts: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { pos.push(a); continue; }
    const eq = a.indexOf("=");
    const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
    if (name !== "lang" && name !== "as-of") return { ok: false, reason: `알 수 없는 옵션입니다: ${a}` };
    if (name in opts) return { ok: false, reason: `--${name}을(를) 두 번 적었습니다` };
    const v = eq >= 0 ? a.slice(eq + 1) : argv[++i];
    if (v === undefined || v === "" || v.startsWith("--")) return { ok: false, reason: `--${name} 뒤에 값이 없습니다` };
    opts[name] = v;
  }
  if (pos.length === 0) return { ok: false, reason: "표 id를 적으세요" };
  if (pos.length > 1) return { ok: false, reason: `인수가 너무 많습니다: ${pos.slice(1).join(" ")}` };
  const lang = opts.lang ?? "ko";
  if (!(LANGS as readonly string[]).includes(lang)) return { ok: false, reason: `언어는 ko, en, ja, zh 중 하나입니다: ${lang}` };
  const asOf = opts["as-of"];
  if (asOf !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(asOf) && isRealDate(asOf))) return { ok: false, reason: `--as-of는 실제 날짜(YYYY-MM-DD)여야 합니다: ${asOf}` };
  return { ok: true, id: pos[0], lang: lang as Lang, asOf };
}
