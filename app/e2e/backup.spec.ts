import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, loginAs } from './fixtures';

const serious = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`);
};
const openTicket = async (page: Page, title: string) => {
  await page.goto('/#/app/support');
  await page.getByRole('button', { name: /تذكرة جديدة/ }).click();
  await page.getByLabel('العنوان').fill(title);
  await page.getByLabel('الوصف').fill('وصف كافٍ لاختبار النسخ الاحتياطي والاستعادة.');
  await page.getByRole('button', { name: 'إرسال', exact: true }).click();
  await expect(page.getByText(title).first()).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /إغلاق|×/ }).first().click().catch(() => page.keyboard.press('Escape'));
};

test.describe('النسخ الاحتياطي والاستعادة', () => {
  test('نسخة ← تغيير ← معاينة بما سيتغير ← استعادة بسبب ← عودة البيانات ← تراجع، والسجل يسجّل كل خطوة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/backup');
    await expect(page.getByText('لا نسخ محلية').first()).toBeVisible();
    await page.getByRole('button', { name: /إنشاء نسخة الآن/ }).click();
    await expect(page.getByRole('heading', { name: /^نسخة/ }).first()).toBeVisible();
    await page.getByRole('button', { name: /فحص السلامة/ }).click();
    await expect(page.getByText('النسخة سليمة').first()).toBeVisible();

    await openTicket(page, 'تذكرة بعد النسخة');
    await page.goto('/#/app/backup');
    await page.getByRole('button', { name: 'معاينة واستعادة' }).click();
    const dlg = page.getByRole('dialog');
    const row = dlg.getByRole('row', { name: /تذاكر الدعم/ });
    await expect(row).toContainText('1');   // one ticket would be lost
    await expect(dlg.getByText(/لا تُستعاد \(محفوظة للأرشفة\)/)).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await dlg.getByRole('button', { name: 'استعادة', exact: true }).click();
    await expect(page.getByText('الاستعادة تتطلب').or(page.getByText('سبب الاستعادة مطلوب'))).toBeVisible();
    await dlg.getByLabel(/سبب الاستعادة/).fill('تجربة التراجع عن تغيير');
    page.once('dialog', (d) => d.accept());
    await dlg.getByRole('button', { name: 'استعادة', exact: true }).click();
    await expect(page.getByText('التراجع عن آخر استعادة')).toBeVisible();

    await page.goto('/#/app/support');
    await expect(page.getByText('تذكرة بعد النسخة')).toHaveCount(0);   // the later ticket is gone

    await page.goto('/#/app/backup');
    await page.getByLabel('سبب التراجع').fill('كانت الاستعادة غير مطلوبة');
    await page.getByRole('button', { name: /تراجع/ }).click();
    await page.goto('/#/app/support');
    await expect(page.getByText('تذكرة بعد النسخة').first()).toBeVisible();   // back as before the restore

    await page.goto('/#/app/backup');
    const log = page.getByRole('table', { name: 'سجل النسخ الاحتياطي' });
    for (const kind of ['إنشاء نسخة محلية', 'فحص سلامة', 'استعادة', 'تراجع عن استعادة']) await expect(log.getByRole('cell', { name: kind, exact: true }).first()).toBeVisible();
    await expect(log.getByText('السبب: تجربة التراجع عن تغيير')).toBeVisible();
  });

  test('ملف تالف ومقطوع وغير متوافق يُرفض ويُسجَّل دون المساس بالبيانات', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/backup');
    const input = page.getByLabel('ملف النسخة (.json)');
    await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"hmos-backup","formatVersion":1,') });
    await expect(page.getByRole('alert').filter({ hasText: 'الملف مرفوض' })).toBeVisible();
    await input.setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
    await expect(page.getByRole('alert').filter({ hasText: 'ليس ملف نسخة احتياطية' })).toBeVisible();
    const log = page.getByRole('table', { name: 'سجل النسخ الاحتياطي' });
    await expect(log.getByRole('cell', { name: 'فحص ملف مستورد' })).toHaveCount(2);
    await expect(log.getByText('رُفض/فشل')).toHaveCount(2);
  });

  test('تصدير ثم استيراد الملف نفسه يمرّ فحص السلامة ويعرض المعاينة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/backup');
    await page.getByRole('button', { name: /إنشاء نسخة الآن/ }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /تصدير/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^hmos-backup-.*\.json$/);
    const path = await download.path();
    await page.getByLabel('ملف النسخة (.json)').setInputFiles(path!);
    await expect(page.getByRole('status').filter({ hasText: 'الملف سليم' })).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('table', { name: 'ما سيتغير' })).toBeVisible();
  });

  test('الدور التقني يفحص ولا ينشئ ولا يصدّر ولا يستعيد؛ ومن لا صلاحية له لا يرى القسم', async ({ page }) => {
    await loginAs(page, 'u_ts');
    await page.goto('/#/app/backup');
    await expect(page.getByRole('heading', { name: 'النسخ الاحتياطي والاستعادة' })).toBeVisible();
    await expect(page.getByRole('button', { name: /إنشاء نسخة الآن/ })).toHaveCount(0);
    await expect(page.getByLabel('ملف النسخة (.json)')).toBeVisible();   // may inspect a file (counts only)
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/backup');
    await expect(page.getByText(/غير مصرح|لا تملك/).first()).toBeVisible();
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(page.getByRole('navigation', { name: 'القائمة الجانبية' }).getByRole('link', { name: 'النسخ الاحتياطي والاستعادة' })).toHaveCount(0);
  });

  test('حالة النظام تقيس النسخ المحلية، وبلا تمرير أفقي أو مخالفات وصولية جسيمة', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/status');
    const card = page.getByRole('article').filter({ hasText: 'النسخ الاحتياطي المحلي' });
    await expect(card.getByText('لا توجد نسخة احتياطية محلية')).toBeVisible();
    await expect(card.getByText('مقيس الآن')).toBeVisible();
    await page.goto('/#/app/backup');
    await page.getByRole('button', { name: /إنشاء نسخة الآن/ }).click();
    await page.goto('/#/app/status');
    await page.getByRole('button', { name: /فحص الآن/ }).click();
    await expect(page.getByRole('article').filter({ hasText: 'النسخ الاحتياطي المحلي' }).getByText('يعمل', { exact: true })).toBeVisible();
    await page.goto('/#/app/backup');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    expect(await serious(page)).toEqual([]);
    await page.getByRole('button', { name: 'معاينة واستعادة' }).click();
    expect(await serious(page)).toEqual([]);
  });
});
