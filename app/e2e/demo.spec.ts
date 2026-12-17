import { test, expect, loginAs } from './fixtures';

test.describe('Preview demo centre', () => {
  test('quick switch changes the effective permissions, never past the account itself', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/demo');
    await expect(page.getByRole('heading', { name: 'مركز العرض التجريبي' })).toBeVisible();
    const before = await page.getByText(/الصلاحيات الفعلية للحساب الحالي \(\d+ من \d+\)/).innerText();
    await page.getByRole('listitem').filter({ has: page.locator('b', { hasText: /^متدرب$/ }) }).getByRole('button', { name: 'تبديل' }).click();
    const after = await page.getByText(/الصلاحيات الفعلية للحساب الحالي \(\d+ من \d+\)/).innerText();
    expect(after).not.toBe(before);
    const n = (t: string) => Number(/\((\d+) من/.exec(t)![1]);
    expect(n(after)).toBeLessThan(n(before));
  });
  test('reset restores the seeded data and signs out', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/demo');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: /إعادة ضبط البيانات التجريبية/ }).click();
    await expect(page).toHaveURL(/#\/login/);
  });
});
