import { test, expect } from '@playwright/test';

/**
 * Smoke test against the DEPLOYED Preview (run with E2E_BASE_URL=https://…/preview/).
 * Uses relative URLs so it works under a sub-path. Synthetic demo accounts only.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('hmos.intro.seen', '1'); } catch { /* ignore */ } });
});

test('الصفحة الرئيسية تُحمَّل مع شريط النسخة التجريبية', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByText(/نسخة تجريبية \(Preview\)/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('التنقل بين الصفحات العامة', async ({ page }) => {
  await page.goto('./');
  for (const hash of ['news', 'events', 'podcast', 'about']) {
    await page.goto(`./#/${hash}`);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  }
});

test('ملفات PWA والشعار متاحة', async ({ request, baseURL }) => {
  for (const f of ['manifest.webmanifest', 'sw.js', 'brand/logo.jpg']) {
    const r = await request.get(new URL(f, baseURL).toString());
    expect(r.status(), f).toBe(200);
  }
});

test('تسجيل الدخول التجريبي لأمين الإعلام يفتح لوحة التحكم', async ({ page }) => {
  await page.goto('./#/login');
  await page.getByLabel('البريد الإلكتروني').fill('u_mh@demo.invalid');
  await page.getByLabel('كلمة المرور').fill('Demo#2026');
  await page.getByRole('button', { name: /^دخول$/ }).click();
  await expect(page).toHaveURL(/#\/app/);
  await expect(page.getByRole('main')).toBeVisible();
});

test('الدخول ببيانات خاطئة مرفوض', async ({ page }) => {
  await page.goto('./#/login');
  await page.getByLabel('البريد الإلكتروني').fill('u_mh@demo.invalid');
  await page.getByLabel('كلمة المرور').fill('wrong');
  await page.getByRole('button', { name: /^دخول$/ }).click();
  await expect(page).toHaveURL(/#\/login/);
});
