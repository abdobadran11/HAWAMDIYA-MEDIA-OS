import { test, expect, loginAs } from './fixtures';

test.describe('الوثائق القانونية وسجل الموافقات', () => {
  test('المسودات الحقيقية غير معتمدة ولا تقبل موافقة؛ الوثيقة التجريبية وحدها تقبلها ويظهر ذلك في سجلي', async ({ page }) => {
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/legal');
    await expect(page.getByRole('heading', { name: 'الوثائق القانونية وسجل الموافقات', level: 1 })).toBeVisible();
    const terms = page.getByRole('article').filter({ hasText: 'شروط الاستخدام' }).first();
    await expect(terms).toContainText('مسودة — غير معتمدة');
    await expect(terms).toContainText('لا تُسجَّل موافقة قبل الاعتماد');
    await expect(terms.getByRole('button', { name: 'أوافق' })).toHaveCount(0);
    const demo = page.getByRole('article').filter({ hasText: 'وثيقة تجريبية لعرض مسار الموافقة' });
    await demo.getByRole('button', { name: 'أوافق' }).click();
    await expect(demo).toContainText('وافقتَ على هذا الإصدار');
    await expect(page.getByRole('listitem').filter({ hasText: 'إصدار 1' }).filter({ hasText: 'موافقة' })).toHaveCount(1);
    await demo.getByRole('button', { name: 'سحب الموافقة' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'سحب' })).toHaveCount(1);
    await expect(page.getByRole('listitem').filter({ hasText: 'موافقة' }).first()).toBeVisible();
  });

  test('أمين الإعلام يحرّر مسودة ويرفعها، ولا يجد زر اعتماد (لا دور يملكه)', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/legal');
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('العنوان').fill('سياسة تجريبية للاختبار');
    await page.getByLabel('النص').fill('نص تجريبي');
    await page.getByRole('button', { name: 'حفظ', exact: true }).click();
    const doc = page.getByRole('article').filter({ hasText: 'سياسة تجريبية للاختبار' });
    await expect(doc).toContainText('مسودة — غير معتمدة');
    await doc.getByRole('button', { name: 'رفع للاعتماد' }).click();
    await expect(doc).toContainText('قيد المراجعة — غير معتمدة');
    await expect(page.getByRole('button', { name: /^اعتماد$/ })).toHaveCount(0);
  });

  test('النص الذي يحوي HTML يُرفض', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/legal');
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('العنوان').fill('وثيقة');
    await page.getByLabel('النص').fill('<script>alert(1)</script>');
    await page.getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(page.getByText('لا يُسمح بوسوم HTML')).toBeVisible();
  });
});
