import { test, expect, loginAs } from './fixtures';

test.describe('الإصدار والحماية', () => {
  test('أمين الإعلام يرى حالة البناء وحماية الملكية الفكرية، ولا يظهر أي سر أو مفتاح', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/developer');
    await expect(page.getByRole('heading', { name: 'الإصدار والحماية', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'مركز حماية الملكية الفكرية' })).toBeVisible();
    await expect(page.getByRole('row', { name: /توقيع الإصدارات/ })).toContainText('بانتظار مفتاح المالك');
    await expect(page.getByText('غير موقَّع')).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/PRIVATE KEY|sbp_|ghp_|service_role|eyJ[A-Za-z0-9_-]{20,}/);
  });

  test('محاكاة سلسلة الأدلة: سليمة، ثم تُكسر عند تعديل إدخال قديم', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/developer');
    await page.getByRole('button', { name: 'تحقق من السلسلة' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'السلسلة' })).toContainText('السلسلة سليمة');
    await page.getByRole('button', { name: /حاكِ تعديل إدخال قديم/ }).click();
    await page.getByRole('button', { name: 'تحقق من السلسلة' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'السلسلة' })).toContainText('السلسلة مكسورة');
    await expect(page.getByRole('status').filter({ hasText: 'السلسلة' })).toContainText('#2');
  });

  for (const who of ['u_sg', 'u_sb', 'u_tr', 'u_cw']) {
    test(`الحساب ${who} لا يفتح الإصدار والحماية ولا يظهر في قائمته`, async ({ page }) => {
      await loginAs(page, who);
      await page.goto('/#/app/developer');
      await expect(page.getByRole('heading', { name: 'غير مصرح' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'الإصدار والحماية' })).toHaveCount(0);
    });
  }
});
