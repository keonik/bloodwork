// The same 50 cases under the @playwright/test runner, which is how most suites run.
import { test, expect } from '@playwright/test';
for (let i = 0; i < 50; i++) {
  test(`case ${i}`, async ({ page }) => {
    await page.goto(`${process.env.BASE}/bench.html`);
    await page.fill('#email', `u${i}@example.com`);
    await page.selectOption('#plan', 'pro');
    await page.click('#go');
    await expect(page.locator('#welcome')).toContainText(`Welcome u${i}@example.com (pro)`);
  });
}
