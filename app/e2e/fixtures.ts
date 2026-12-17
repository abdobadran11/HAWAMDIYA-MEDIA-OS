import { test as base, expect, type Page } from '@playwright/test';

export const PASSWORD = 'Demo#2026';
export const CODE_2FA = '123456';

/** Every test starts from a clean browser profile with the intro already seen (the intro has its own test). */
export const test = base.extend<{ skipIntro: void }>({
  skipIntro: [async ({ page }, use) => {
    await page.addInitScript(() => { try { sessionStorage.setItem('hmos.intro.seen', '1'); } catch { /* ignore */ } });
    await use();
  }, { auto: true }],
});
export { expect };

export async function loginAs(page: Page, id: string) {
  await page.goto('/#/login');
  await page.getByLabel('البريد الإلكتروني').fill(`${id}@demo.invalid`);
  await page.getByLabel('كلمة المرور').fill(PASSWORD);
  await page.getByRole('button', { name: /^دخول$/ }).click();
  if (id === 'u_sg' || id === 'u_sb') {
    await page.getByLabel(/رمز التحقق/).fill(CODE_2FA);
    await page.getByRole('button', { name: 'تحقق' }).click();
  }
  await expect(page).toHaveURL(/#\/app/);
}

export async function openMenuIfMobile(page: Page) {
  const burger = page.getByRole('button', { name: 'القائمة', exact: true });
  if (await burger.isVisible()) await burger.click();
}
