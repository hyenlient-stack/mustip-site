// lib/content/kst.ts
// "Today" for every content rule is the Korean date, never the server's local date.
import { isProductionRuntime } from "./env.ts";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date written YYYY-MM-DD (kept here so this file has no dependencies beyond env.ts). */
function realDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.toISOString().slice(0, 10) === s;
}

/**
 * YYYY-MM-DD in Asia/Seoul.
 * TEST-ONLY OVERRIDE: with no argument, a valid CONTENT_TODAY=YYYY-MM-DD is returned instead of the
 * clock, but only outside production (isProductionRuntime: VERCEL, NODE_ENV=production or the
 * production site URL), the same guard as CONTENT_DIR. Playwright pins it to 2026-12-31 so the
 * fixture approvals and review dates never expire. An explicit `now` always uses the clock.
 */
export function todayKST(now?: Date): string {
  if (now === undefined) {
    const pinned = (process.env.CONTENT_TODAY ?? "").trim();
    if (pinned && !isProductionRuntime() && realDay(pinned)) return pinned;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now ?? new Date());
}
