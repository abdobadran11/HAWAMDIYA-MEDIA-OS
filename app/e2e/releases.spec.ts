import AxeBuilder from '@axe-core/playwright';
import { test, expect, loginAs } from './fixtures';

test.describe('مركز التحديثات: ما الجديد وحالة migrations', () => {
  test('الفلترة بالمجال والبحث تعمل، وحالة migrations صريحة بأنها غير مطبقة على الإنتاج', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    const list = page.getByRole('list', { name: 'سجل الإصدارات' });
    await expect(list.getByTestId('release-13')).toBeVisible();
    await expect(list.getByTestId('release-11')).toBeVisible();
    await page.getByLabel('المجال').selectOption('security');
    await expect(list.getByTestId('release-13')).toBeVisible();
    await expect(list.getByTestId('release-11')).toHaveCount(0);   // batch 11 is design-only
    await page.getByLabel('بحث في الإصدارات').fill('مفاتيح service role');
    await expect(list.getByTestId('release-13')).toBeVisible();
    await page.getByLabel('بحث في الإصدارات').fill('لا يوجد شيء كهذا');
    await expect(page.getByText('لا إصدارات مطابقة.')).toBeVisible();
    const t = page.getByRole('table', { name: 'حالة migrations' });
    await expect(t.getByRole('row')).toHaveCount(13);   // header + 12
    await expect(t.getByText('غير مطبقة')).toHaveCount(12);
    await expect(page.getByText('لا تُطبَّق migrations من الواجهة')).toBeVisible();
  });

  test('بلا تمرير أفقي على الجوال وبلا مخالفات وصولية جسيمة', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    await expect(page.getByRole('table', { name: 'حالة migrations' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
});
