// lib/content/due.ts
// Pure date arithmetic for `pnpm content:digest`: which dates of a guide are close, and how close.
// It decides nothing about publishing (gate.ts does); it only tells the owner when something is
// about to be withdrawn at a rebuild. Days are whole calendar days between YYYY-MM-DD strings.

export type DueKind = "reviewDue" | "approvalExpires" | "factUntil";
/** overdue: the date is before today; d7/d14/d30: within that many days (today counts as 0 days); none: later. */
export type DueLevel = "overdue" | "d7" | "d14" | "d30" | "none";

export type DueInput = {
  file: string;
  state: string;
  reviewDue?: string;
  /** `expires` of the approved event for the current hash, when there is one. */
  approvalExpires?: string;
  facts: { id: string; effectiveUntil?: string }[];
};
export type DueItem = { kind: DueKind; label: string; date: string; days: number; level: DueLevel };
export type DueRow = { file: string; state: string; items: DueItem[]; nearest: DueItem | null };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const utcDay = (s: string): number => {
  const m = DAY.exec(s);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
};

/** Whole days from `today` to `date` (negative when the date has passed); NaN when either is not YYYY-MM-DD. */
export function daysBetween(today: string, date: string): number {
  return utcDay(date) - utcDay(today);
}

export function levelOf(days: number): DueLevel {
  if (days < 0) return "overdue";
  if (days <= 7) return "d7";
  if (days <= 14) return "d14";
  if (days <= 30) return "d30";
  return "none";
}

/** Every dated item of every guide with its distance from `today`, nearest first within a guide; rows sorted by their nearest date. */
export function dueItems(guides: DueInput[], today: string): DueRow[] {
  const rows = guides.map((g): DueRow => {
    const raw: { kind: DueKind; label: string; date?: string }[] = [
      { kind: "reviewDue", label: "검토 기한", date: g.reviewDue },
      { kind: "approvalExpires", label: "승인 만료", date: g.approvalExpires },
      ...g.facts.map((f) => ({ kind: "factUntil" as const, label: `사실 ${f.id} 종료`, date: f.effectiveUntil })),
    ];
    const items = raw
      .filter((x): x is { kind: DueKind; label: string; date: string } => !!x.date && !Number.isNaN(utcDay(x.date)))
      .map((x): DueItem => { const days = daysBetween(today, x.date); return { ...x, days, level: levelOf(days) }; })
      .sort((a, b) => a.days - b.days);
    return { file: g.file, state: g.state, items, nearest: items[0] ?? null };
  });
  return rows.sort((a, b) => (a.nearest?.days ?? Infinity) - (b.nearest?.days ?? Infinity) || a.file.localeCompare(b.file));
}

/** A fact whose source was read longer ago than this many days is listed under `재확인 필요`. */
export const RECHECK_DAYS = 90;

export type RecheckInput = {
  file: string;
  /** the gate's state for the file (published, draft, in_review, ...) */
  state: string;
  /** the frontmatter status (the owner's intent) */
  status: string;
  facts: { id: string; quote?: string; retrievedOn?: string }[];
};
/** old: retrievedOn more than RECHECK_DAYS days before today; missing: a quote without retrievedOn. */
export type RecheckItem = {
  file: string; state: string; label: string; factId: string; reason: "old" | "missing"; retrievedOn?: string; days?: number;
};

/** Korean label of where a file stands: 공개 (served), 초안 (status draft), 미공개(<state>) otherwise. */
export function recheckLabel(state: string, status: string): string {
  if (state === "published") return "공개";
  if (status === "draft") return "초안";
  return `미공개(${state})`;
}

/**
 * Facts to re-read at their source (`content:digest`, section 재확인 필요), published files and drafts alike.
 * A reminder only: it changes no gate decision. Files in input order, facts in file order.
 */
export function recheckItems(guides: RecheckInput[], today: string, maxDays = RECHECK_DAYS): RecheckItem[] {
  const out: RecheckItem[] = [];
  for (const g of guides) {
    const label = recheckLabel(g.state, g.status);
    for (const f of g.facts) {
      if (f.retrievedOn !== undefined) {
        const days = daysBetween(f.retrievedOn, today);
        if (!Number.isNaN(days) && days > maxDays) out.push({ file: g.file, state: g.state, label, factId: f.id, reason: "old", retrievedOn: f.retrievedOn, days });
      } else if (f.quote !== undefined) {
        out.push({ file: g.file, state: g.state, label, factId: f.id, reason: "missing" });
      }
    }
  }
  return out;
}
