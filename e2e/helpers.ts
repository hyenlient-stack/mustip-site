// e2e/helpers.ts
import type { Page } from "@playwright/test";

/** Phone viewport used by the touch-target and mobile-menu specs. */
export const PHONE = { width: 390, height: 844 };

/**
 * Freeze motion and hide the Next.js dev indicator (a fixed bottom-left badge that would
 * otherwise sit on top of footer links and make hit-testing flaky in dev).
 */
export async function quiet(page: Page) {
  await page.addStyleTag({
    content:
      "*{animation:none!important;transition:none!important} html{scroll-behavior:auto!important} nextjs-portal{display:none!important}",
  });
}

/**
 * Returns, for the nth element matching `selector`, whether each of the four points just inside
 * the edges of a centred box of at least 44x44 CSS px resolves to that element (or a child).
 * This is how the `hit-area` utility (an invisible ::before) is verified: its size is not in
 * getBoundingClientRect().
 */
export async function edgePointsHitElement(page: Page, selector: string, nth = 0): Promise<boolean[]> {
  return page.evaluate(
    ({ selector, nth }) => {
      // the header has a desktop and a drawer copy of some controls: only visible ones count
      const visible = [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => e.getBoundingClientRect().width > 0);
      const el = visible[nth];
      if (!el) throw new Error(`no visible element for ${selector}`);
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      const w = Math.max(r.width, 44);
      const h = Math.max(r.height, 44);
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const points: [number, number][] = [
        [0, -(h / 2 - 2)],
        [0, h / 2 - 2],
        [-(w / 2 - 2), 0],
        [w / 2 - 2, 0],
      ];
      return points.map(([dx, dy]) => {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        return !!hit && (hit === el || el.contains(hit));
      });
    },
    { selector, nth },
  );
}
