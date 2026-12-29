import { expect, test } from '@playwright/test';

/** The plain text written for search engines must never be what a person sees, whatever the server does. */
test('the site opens while the server is silent, and shows a loading screen until then', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1'));
  await page.route(`${process.env.TEAM_URL}/**`, () => undefined);
  await page.goto('/#/news', { waitUntil: 'commit' });
  await expect(page.getByText('جارٍ فتح الموقع…')).toBeVisible();
  await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 8_000 }); await expect(page.locator('.boot')).toHaveCount(0);
});

test('a browser that refuses storage still opens the site', async ({ page }) => {
  await page.addInitScript(() => { for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { get() { throw new DOMException('denied'); }, configurable: true }); });
  await page.goto('/#/news'); await expect(page.getByRole('navigation').first()).toBeVisible();
});

test('when the app cannot load, the visitor is told and can try again', async ({ page }) => {
  await page.route(/assets\/team-.*\.js/, (r) => r.abort());
  await page.goto('/'); await expect(page.getByText('تعذر فتح الموقع')).toBeVisible(); await expect(page.getByRole('button', { name: 'إعادة المحاولة' })).toBeVisible();
});
