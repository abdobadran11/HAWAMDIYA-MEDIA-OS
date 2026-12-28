import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, loginAs } from './fixtures';

// the default list keeps moving with every batch: always look for the newest note, never a fixed number
const newest = (JSON.parse(readFileSync(new URL('../src/data/releaseNotes.json', import.meta.url), 'utf8')) as { notes: { batch: string }[] }).notes[0].batch;
const migrations = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).length;

test.describe('مركز التحديثات: ما الجديد وحالة migrations', () => {
  test('الفلترة بالمجال والبحث تعمل، وحالة migrations صريحة بأنها غير مطبقة على الإنتاج', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    const list = page.getByRole('list', { name: 'سجل الإصدارات' });
    await expect(list.getByTestId(`release-${newest}`)).toBeVisible();
    await page.getByRole('button', { name: /عرض كل الإصدارات/ }).click();   // the default view shows only the newest few, which move on with every batch
    await expect(list.getByTestId('release-11')).toBeVisible();
    await page.getByLabel('المجال').selectOption('security');
    await expect(list.getByTestId('release-13')).toBeVisible();
    await expect(list.getByTestId('release-11')).toHaveCount(0);   // batch 11 is design-only
    await page.getByLabel('بحث في الإصدارات').fill('مفاتيح service role');
    await expect(list.getByTestId('release-13')).toBeVisible();
    await page.getByLabel('بحث في الإصدارات').fill('لا يوجد شيء كهذا');
    await expect(page.getByText('لا إصدارات مطابقة.')).toBeVisible();
    const t = page.getByRole('table', { name: 'حالة migrations' });
    await expect(t.getByRole('row')).toHaveCount(migrations + 1);   // and the header
    await expect(t.getByText('غير مطبقة')).toHaveCount(migrations);
    await expect(page.getByText('لا تُطبَّق migrations من الواجهة')).toBeVisible();
  });

  test('السجل الكامل: الأحدث فقط افتراضيًا، و«عرض الكل» يكشف الدفعات القديمة حتى الأساس', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    const list = page.getByRole('list', { name: 'سجل الإصدارات' });
    await expect(list.getByTestId(`release-${newest}`)).toBeVisible();
    await expect(list.getByTestId('release-1')).toHaveCount(0);
    await page.getByRole('button', { name: /عرض كل الإصدارات/ }).click();
    await expect(list.getByTestId('release-1')).toBeVisible();
    await expect(list.getByTestId('release-5-pwa')).toBeVisible();
    await page.getByLabel('بحث في الإصدارات').fill('أساس V2');
    await expect(list.getByTestId('release-1')).toBeVisible();
  });

  test('الثقة: الإصدار غير موقَّع صراحة، وما يحفظه التحديث يُعرض من الجهاز نفسه', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    const card = page.getByTestId('trust-card');
    await expect(card.getByText('غير موقَّع', { exact: true })).toBeVisible();
    await expect(card.getByText(/لم يُولِّد المالك مفتاح التوقيع/)).toBeVisible();
    await expect(card.getByText(new RegExp(`${migrations} مسجّلة، 0 مطبقة على الإنتاج`))).toBeVisible();
    await expect(card.getByText(/مخطط البيانات المحلي v\d+/)).toBeVisible();
    await expect(card.getByText(/نسخ احتياطية محلية: \d+/)).toBeVisible();
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/updates');
    await expect(page.getByTestId('trust-card').getByText(/نسخ احتياطية محلية/)).toHaveCount(0);   // counts only for those who may see backups
  });

  test('سجل الأخطاء: فشل فحص النسخة المنشورة يُسجَّل مرة واحدة ويبقى بعد إعادة التحميل ومعه الخطوة التالية', async ({ page }) => {
    await page.route('**/version.json*', (r) => r.fulfill({ status: 500, body: 'down' }));
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/updates');
    const log = page.getByRole('list', { name: 'سجل التحديثات' });
    await page.getByRole('button', { name: /تحقق الآن/ }).click();
    await expect(log.getByText('تعذّر الفحص').first()).toBeVisible();
    await expect(log.getByText('version.json: HTTP 500')).toHaveCount(1);
    await expect(log.getByText(/لا يتأثر عملك الحالي ولا بياناتك المحفوظة/)).toBeVisible();
    const answered = page.waitForResponse('**/version.json*');
    await page.getByRole('button', { name: /تحقق الآن/ }).click();
    await answered;
    await expect(page.getByRole('button', { name: /تحقق الآن/ })).toBeEnabled();   // the second check has finished
    await expect(log.getByText('version.json: HTTP 500')).toHaveCount(1);       // same outage, same line
    await page.reload();
    await expect(page.getByTestId('update-summary')).toContainText('تعذّر الفحص 1');
    await page.getByLabel('الأخطاء فقط').check();
    await expect(page.getByRole('list', { name: 'سجل التحديثات' }).getByRole('listitem')).toHaveCount(1);
    await page.unroute('**/version.json*');
    await page.getByRole('button', { name: /تحقق الآن/ }).click();
    await expect(page.getByText('أنت على أحدث إصدار منشور')).toBeVisible();
    await expect(page.getByTestId('update-summary')).toContainText('تعذّر الفحص 1');   // the past failure is not erased by a later success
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
