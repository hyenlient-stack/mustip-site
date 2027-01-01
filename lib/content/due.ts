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
