// e2e/contact-form.spec.ts
// The contact form's result states, driven with a mocked /api/contact (no mail is sent).
import { test, expect, type Page } from "@playwright/test";

test.setTimeout(90_000);

async function fillValidForm(page: Page) {
  await page.fill("#cf-name", "김영애");
  await page.fill("#cf-email", "test@example.com");
  await page.selectOption("#cf-category", { index: 1 });
  await page.fill("#cf-message", "특허 출원 관련 문의입니다. 자세한 내용은 회신 후 말씀드리겠습니다.");
  await page.check("input[type=checkbox]");
}

test("submit stays disabled until the form is valid and consent is given", async ({ page }) => {
  await page.goto("/ko/contact");
  const submit = page.locator("button[type=submit]");
  await expect(submit).toBeDisabled();
  await fillValidForm(page);
  await expect(submit).toBeEnabled();
});

test("a successful submission shows the success panel with the success tokens", async ({ page }) => {
  await page.route("**/api/contact", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }));
  await page.goto("/ko/contact");
  await fillValidForm(page);
  await page.click("button[type=submit]");
  const panel = page.locator(".bg-success-soft");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".text-success-ink").first()).toBeVisible();
});

test("a server error shows the error message in the danger style and keeps the form", async ({ page }) => {
  await page.route("**/api/contact", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "일시적인 오류가 발생했습니다." }) }),
  );
  await page.goto("/ko/contact");
  await fillValidForm(page);
  await page.click("button[type=submit]");
  const alert = page.locator('[role="alert"].bg-danger-soft');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("일시적인 오류가 발생했습니다.");
  await expect(page.locator("#cf-name")).toHaveValue("김영애"); // input is kept for a retry
});

test("an invalid e-mail address is reported next to the field", async ({ page }) => {
  await page.goto("/ko/contact");
  await page.fill("#cf-email", "not-an-email");
  await page.locator("#cf-email").blur();
  await expect(page.locator("#cf-email-error")).toBeVisible();
});
