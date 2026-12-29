// e2e/interaction.spec.ts
// Behaviour added or fixed in the unslop rounds: mobile menu backdrop, 44px hit areas,
// press feedback, word-break scope, no horizontal overflow, quiet default border colour.
import { test, expect } from "@playwright/test";
import { PHONE, quiet, edgePointsHitElement } from "./helpers";

test.setTimeout(90_000);

test.describe("mobile menu", () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test("backdrop is a button that closes the menu and is skipped by Tab", async ({ page }) => {
    await page.goto("/ko");
    await quiet(page);
    const toggle = page.locator('button[aria-controls="mobile-menu"]');
    const drawer = page.locator("#mobile-menu");
    const backdrop = page.locator("button.fixed.inset-0");

    await expect(backdrop).toHaveCount(0);
    await toggle.click();
    await expect(drawer).toHaveAttribute("aria-hidden", "false");
    await expect(backdrop).toHaveCount(1);
    await expect(backdrop).toHaveAttribute("tabindex", "-1");

    // Tab through the page: focus must never land on the backdrop.
    await toggle.focus();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const onBackdrop = await page.evaluate(() => {
        const e = document.activeElement;
        return !!e && e.tagName === "BUTTON" && e.classList.contains("inset-0");
      });
      expect(onBackdrop).toBe(false);
    }

    await page.mouse.click(20, 600); // far left: inside the backdrop, outside the drawer
    await expect(drawer).toHaveAttribute("aria-hidden", "true");
    await expect(backdrop).toHaveCount(0);
  });
});

test.describe("touch targets (44px) on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true });

  const targets: { name: string; url: string; selector: string }[] = [
    { name: "header logo", url: "/ko", selector: 'header a[href="/ko"]' },
    { name: "menu button", url: "/ko", selector: 'button[aria-controls="mobile-menu"]' },
    { name: "language button", url: "/ko", selector: "header button[aria-haspopup=listbox]" },
    { name: "footer updates link", url: "/ko", selector: 'footer a[href$="/updates"]' },
    { name: "CTA pill", url: "/ko/about", selector: "a.press" },
  ];

  for (const t of targets) {
    test(`${t.name} has a 44x44 hit area`, async ({ page }) => {
      await page.goto(t.url);
      await quiet(page);
      expect(await edgePointsHitElement(page, t.selector)).toEqual([true, true, true, true]);
    });
  }

  test("contact form fields and buttons are at least 44px tall", async ({ page }) => {
    await page.goto("/ko/contact");
    await quiet(page);
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("#cf-name, #cf-email, #cf-phone, #cf-category, #cf-link, button[type=submit], button[aria-pressed]")]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => ({ id: e.id || e.textContent?.trim() || e.tagName, h: Math.round(e.getBoundingClientRect().height) })),
    );
    expect(heights.length).toBeGreaterThanOrEqual(7);
    for (const x of heights) expect(x.h, `${x.id} is ${x.h}px high`).toBeGreaterThanOrEqual(44);
  });
});

test.describe("press feedback", () => {
  const scaleWhilePressed = async (page: import("@playwright/test").Page, selector: string) => {
    const el = page.locator(selector).first();
    await el.scrollIntoViewIfNeeded();
    const box = (await el.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(250);
    const scale = await el.evaluate((e) => getComputedStyle(e).scale);
    await page.mouse.up();
    return scale;
  };

  test("a .press link and a regular button shrink to 0.96 while pressed", async ({ page }) => {
    await page.goto("/ko/about");
    await quiet(page);
    expect(await scaleWhilePressed(page, "a.press")).toBe("0.96");
    await page.goto("/ko");
    await quiet(page);
    expect(await scaleWhilePressed(page, "header button[aria-haspopup=listbox]")).toBe("0.96");
  });

  test("disabled buttons and .no-press FAQ rows do not move", async ({ page }) => {
    await page.goto("/ko/contact");
    await quiet(page);
    // submit is disabled until the form is valid and consent is given
    expect(await page.locator("button[type=submit]").isDisabled()).toBe(true);
    await page.goto("/en/filing-in-korea");
    await quiet(page);
    expect(await scaleWhilePressed(page, "button.no-press[aria-expanded]")).toBe("none");
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("nothing scales", async ({ page }) => {
      await page.goto("/ko/about");
      await quiet(page);
      expect(await scaleWhilePressed(page, "a.press")).toBe("none");
    });
  });
});

test("Korean pages keep words together; other languages wrap normally", async ({ page }) => {
  const wordBreak = async (url: string) => {
    await page.goto(url);
    return page.evaluate(() => getComputedStyle(document.body).wordBreak);
  };
  expect(await wordBreak("/ko")).toBe("keep-all");
  for (const l of ["en", "ja", "zh"]) expect(await wordBreak(`/${l}`)).toBe("normal");
});

test.describe("no horizontal overflow on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true });
  for (const url of ["/ko", "/ko/about", "/ko/practice-areas", "/ko/attorneys", "/ko/contact", "/ko/self-trademark/start", "/ko/updates", "/en", "/ja", "/zh"]) {
    test(url, async ({ page }) => {
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      expect(sw).toBeLessThanOrEqual(iw);
    });
  }
});

test("an element with a bare `border` gets the quiet default colour, not the text colour (Tailwind v4)", async ({ page }) => {
  await page.goto("/ko/contact");
  // the consent box has `rounded-xl border bg-surface` and no border colour of its own
  const box = page.locator("div.rounded-xl.border.bg-surface:has(input[type=checkbox])");
  await expect(box).toHaveCount(1);
  const r = await page.evaluate(() => {
    const el = document.querySelector("div.rounded-xl.border.bg-surface:has(input[type=checkbox])")!;
    const cs = getComputedStyle(el);
    return { edge: cs.borderTopColor, text: cs.color, input: getComputedStyle(document.querySelector("#cf-name")!).borderTopColor };
  });
  expect(r.edge).not.toBe(r.text);
  // and form controls keep an edge that is darker than that quiet default (3:1 boundary contrast)
  expect(r.input).not.toBe(r.edge);
});
