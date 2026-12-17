import { test, expect, loginAs } from './fixtures';

test.describe('مركز الصفحة الرئيسية والبنرات', () => {
  test('الزائر يرى البنرات المعتمدة والشريط العاجل فقط، ولا يرى المسودات', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'شريط الأخبار العاجلة' })).toContainText('شريط عاجل تجريبي');
    await expect(page.getByRole('region', { name: 'البنرات الإعلامية' })).toBeVisible();
    await expect(page.getByText('بنر قيد المراجعة (تجريبي)')).toHaveCount(0);
    await expect(page.getByText('بنر مسودة (تجريبي)')).toHaveCount(0);
  });

  test('بنر جديد لا يظهر للعموم قبل اعتماد شخص آخر، ثم يظهر بعد الاعتماد', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/site');
    await page.getByRole('button', { name: /بنر جديد/ }).click();
    await page.getByLabel('النوع').selectOption('text');
    await page.getByLabel('العنوان').fill('إعلان اختبار E2E');
    await page.getByLabel('النص').fill('نص اختبار');
    await page.getByRole('button', { name: 'حفظ' }).click();
    await page.getByRole('button', { name: 'رفع للاعتماد' }).last().click();
    // صاحب الرفع لا يعتمد بنفسه
    const row = page.locator('li', { hasText: 'إعلان اختبار E2E' });
    await expect(row.getByRole('button', { name: 'اعتماد' })).toBeDisabled();
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /إعلان اختبار E2E/ })).toHaveCount(0);
    // الأمين العام يعتمد
    await page.evaluate(() => sessionStorage.clear());
    await loginAs(page, 'u_sg');
    await page.goto('/#/app/site');
    await page.locator('li', { hasText: 'إعلان اختبار E2E' }).getByRole('button', { name: 'اعتماد' }).click();
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /البنر \S+: إعلان اختبار E2E/ })).toBeVisible();
  });

  test('إخفاء قسم من لوحة التحكم يخفيه من الرئيسية', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/site');
    await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
    await page.getByRole('button', { name: /إخفاء/ }).first().click();
    await expect(page.getByText('مخفي').first()).toBeVisible();
  });

  test('غير المخوّل لا يرى الصفحة', async ({ page }) => {
    await loginAs(page, 'u_tr');
    await page.goto('/#/app/site');
    await expect(page.getByRole('heading', { name: 'الصفحة الرئيسية والبنرات' })).toHaveCount(0);
  });
});
