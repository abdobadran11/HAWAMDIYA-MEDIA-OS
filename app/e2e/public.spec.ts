import { test, expect } from './fixtures';
import { test as raw, expect as rawExpect } from '@playwright/test';

test.describe('الموقع العام', () => {
  test('الصفحة الرئيسية تعمل وتعرض علامة النسخة التجريبية', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('note').filter({ hasText: 'نسخة تجريبية' })).toBeVisible();
    await expect(page.getByRole('img', { name: /شعار حزب حماة الوطن/ }).first()).toBeVisible();
    await expect(page).toHaveTitle(/.+/);
  });

  test('التنقل بين الصفحات العامة', async ({ page }) => {
    for (const [path, heading] of [['about', /عن المنظومة/], ['privacy', /سياسة الخصوصية/], ['news', /الأخبار/], ['events', /الفعاليات/], ['gallery', /الصور/], ['videos', /الفيديو/], ['podcast', /صوت الأمانات/], ['org', /الهيكل/], ['directory', /دليل/], ['calendar', /التقويم/], ['stats', /إحصائيات|الإحصائيات/]] as const) {
      await page.goto(`/#/${path}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    }
  });

  test('لا يوجد قسم للشكاوى في الواجهة', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('الشكاوى', { exact: false })).toHaveCount(0);
    const links = await page.getByRole('link').allTextContents();
    expect(links.join(' ')).not.toMatch(/شكوى|شكاوى/);
  });

  test('الصفحات العامة لا تعرض بيانات داخلية', async ({ page }) => {
    await page.goto('/#/news');
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/@demo\.invalid|مسودة|قيد المراجعة/);
  });

  test('رابط غير موجود يعرض صفحة 404 عربية', async ({ page }) => {
    await page.goto('/#/no-such-page');
    await expect(page.getByText(/غير موجودة|404/)).toBeVisible();
  });

  test('الوصول للوحة الداخلية دون دخول يحول إلى تسجيل الدخول', async ({ page }) => {
    await page.goto('/#/app/finance');
    await expect(page).toHaveURL(/#\/login/);
  });
});

raw.describe('الافتتاحية', () => {
  raw('قابل للتخطي ولا يمنع الوصول للتطبيق', async ({ page }) => {
    await page.goto('/');
    const skip = page.getByRole('button', { name: 'تخطي الافتتاح' });
    await rawExpect(skip).toBeVisible();
    await skip.click();
    await rawExpect(skip).toHaveCount(0);
    await rawExpect(page.getByRole('link', { name: 'الصفحة الرئيسية' })).toBeVisible();
  });
  raw('لا يظهر مجددًا في نفس الجلسة', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'تخطي الافتتاح' }).click();
    await page.reload();
    await rawExpect(page.getByRole('button', { name: 'تخطي الافتتاح' })).toHaveCount(0);
  });
  raw('يمكن تخطيه بمفتاح Escape', async ({ page }) => {
    await page.goto('/');
    await rawExpect(page.getByRole('button', { name: 'تخطي الافتتاح' })).toBeVisible();
    await page.keyboard.press('Escape');
    await rawExpect(page.getByRole('button', { name: 'تخطي الافتتاح' })).toHaveCount(0);
  });
});
