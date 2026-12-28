import { test, expect, loginAs, openMenuIfMobile } from './fixtures';

test.describe('الصلاحيات (RBAC) في الواجهة', () => {
  test('المتدرب لا يرى الإدارة ولا المالية الكاملة', async ({ page }) => {
    await loginAs(page, 'u_tr');
    await openMenuIfMobile(page);
    const nav = page.getByRole('navigation', { name: 'القائمة الجانبية' });
    await expect(nav.getByRole('link', { name: 'الأعضاء والصلاحيات' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'التقارير' })).toHaveCount(0);
    await page.goto('/#/app/admin');
    await expect(page.getByText('غير مصرح')).toBeVisible();
    await page.goto('/#/app/reports');
    await expect(page.getByText('غير مصرح')).toBeVisible();
  });

  test('عضو الفريق لا يرى مصروفات الآخرين', async ({ page }) => {
    await loginAs(page, 'u_m1');
    await page.goto('/#/app/finance');
    await expect(page.getByText('الفعلي المعتمد')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /المخطط مقابل الفعلي/ })).toHaveCount(0);
  });

  test('أمين الإعلام لا يستطيع إصدار قرارات القيادة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/decisions');
    await expect(page.getByRole('button', { name: /إصدار قرار/ })).toHaveCount(0);
  });

  test('الأمين العام يستطيع إصدار قرار ويظهر في السجل دون إمكانية تعديله', async ({ page }) => {
    await loginAs(page, 'u_sg');
    await page.goto('/#/app/decisions');
    await page.getByRole('button', { name: /إصدار قرار/ }).click();
    await page.getByLabel('العنوان').fill('قرار اختبار آلي');
    await page.getByLabel('النص').fill('نص القرار التجريبي');
    await page.getByRole('button', { name: /^إصدار$/ }).click();
    const card = page.getByRole('article').filter({ hasText: 'قرار اختبار آلي' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: /تعديل|حذف/ })).toHaveCount(0);
  });

  test('أمين الإعلام لا يستطيع منح دور قيادي لعضو', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/admin');
    await page.getByRole('tab', { name: 'الحسابات والأدوار' }).click();
    const memberRow = page.getByRole('row').filter({ hasText: 'عضو الفريق' }).first();
    await memberRow.getByRole('button', { name: 'الأدوار' }).click();
    await memberRow.getByLabel('الأمين العام', { exact: true }).check();
    await memberRow.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByRole('status').filter({ hasText: /غير مصرح|قيادي|لا يجوز|صلاحية/ }).first()).toBeVisible();
    // the role was not granted: leave edit mode and inspect the saved roles
    await page.getByRole('row').filter({ hasText: 'عضو الفريق' }).first().getByRole('button', { name: 'إلغاء' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'عضو الفريق' }).first().getByText('الأمين العام', { exact: true })).toHaveCount(0);
  });
});
