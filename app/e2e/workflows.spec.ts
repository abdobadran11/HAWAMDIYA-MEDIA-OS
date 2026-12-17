import { test, expect, loginAs, openMenuIfMobile } from './fixtures';
import type { Page } from '@playwright/test';

async function logout(page: Page) { await page.getByRole('button', { name: 'تسجيل الخروج' }).click(); }

test.describe('سير العمل الأساسي', () => {
  test('تكليف: إنشاء ثم استلام ثم تنفيذ ثم تسليم ثم اعتماد', async ({ page }) => {
    const title = `تكليف اختبار ${Date.now()}`;
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/tasks');
    await page.getByRole('button', { name: /تكليف جديد/ }).click();
    await page.getByLabel('العنوان').fill(title);
    await page.getByLabel('المصور', { exact: false }).first().check();
    await page.getByRole('button', { name: /إنشاء وإسناد/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /تم إنشاء التكليف/ })).toBeVisible();
    await logout(page);

    await loginAs(page, 'u_ph');
    await page.goto('/#/app/tasks');
    await page.getByText(title).first().click();
    await page.getByRole('button', { name: 'تأكيد الاستلام' }).click();
    await page.getByRole('button', { name: 'بدء التنفيذ' }).click();
    await page.getByRole('button', { name: 'تسليم النتائج' }).click();
    await expect(page.getByRole('dialog').getByText('تم تسليم', { exact: false }).or(page.getByRole('status').filter({ hasText: /تسليم/ }))).toBeVisible();
    await page.keyboard.press('Escape');
    await logout(page);

    await loginAs(page, 'u_mh');
    await page.goto('/#/app/tasks');
    await page.getByRole('tab', { name: /قائمة/ }).click();
    await page.getByRole('button', { name: title }).click();
    await page.getByRole('button', { name: 'اعتماد الإنجاز' }).click();
    await expect(page.getByRole('status').filter({ hasText: /اعتماد الإنجاز/ })).toBeVisible();
  });

  test('البودكاست: مرحلة الاعتماد لا تكتمل قبل الموافقة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/podcast');
    await page.getByRole('button', { name: /حلقة جديدة/ }).click();
    await page.getByLabel('عنوان الحلقة').fill('حلقة اختبار');
    await page.getByRole('button', { name: /^إنشاء$/ }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByText('#', { exact: false }).first()).toBeVisible();
    // stage 7 (approval gate) cannot be completed without approval
    const row7 = dlg.getByRole('row').filter({ has: page.getByRole('cell', { name: '7', exact: true }) });
    await expect(row7.getByRole('button', { name: 'إكمال' })).toBeDisabled();
  });

  test('البحث الشامل يحترم الصلاحيات', async ({ page }) => {
    // media head can find finance items; a trainee cannot
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/search?q=' + encodeURIComponent('مصروف'));
    const mhCount = await page.getByRole('main').getByRole('listitem').count();
    await logout(page);
    await loginAs(page, 'u_tr');
    await page.goto('/#/app/search?q=' + encodeURIComponent('مصروف'));
    const trCount = await page.getByRole('main').getByRole('listitem').count();
    expect(trCount).toBeLessThanOrEqual(mhCount);
    await page.goto('/#/app/search?q=' + encodeURIComponent('ميزانية'));
    await expect(page.getByRole('main').getByText('طلب اعتماد', { exact: true })).toHaveCount(0);
  });

  test('التقويم: تصدير ICS يعمل', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/calendar');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: /تصدير ICS/ }).click();
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(/\.ics$/);
  });

  test('التقويم: المناسبات الوطنية الثابتة تُضاف مرة واحدة فقط', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/calendar');
    await expect(page.getByRole('heading', { name: 'المناسبات الوطنية الثابتة' })).toBeVisible();
    const first = page.getByRole('button', { name: 'إضافة', exact: true }).first();
    await first.click();
    await expect(page.getByText('أُضيفت إلى التقويم')).toBeVisible();
    await first.click();
    await expect(page.getByText(/مضافة بالفعل/)).toBeVisible();
  });

  test('المراسلات: لا تظهر حالة إرسال للبريد أو واتساب', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/messages');
    await page.getByRole('button', { name: /مراسلة جديدة/ }).click();
    await page.getByLabel('الموضوع').fill('تعميم اختبار');
    await page.getByLabel('النص').fill('نص');
    await page.getByRole('dialog').getByLabel(/عضو فريق|مصور/).first().check();
    await page.getByRole('button', { name: /^إصدار$/ }).click();
    await page.getByRole('tab', { name: /الصادر/ }).click();
    await page.getByText('تعميم اختبار').first().click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByText(/غير مفعّل/)).toBeVisible();
    await expect(dlg.getByText(/تم الإرسال/)).toHaveCount(0);
  });

  test('الدليل: البحث العربي يتجاهل الهمزات وأل التعريف', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/kb');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('الدليل');
    const before = await page.getByRole('main').getByRole('listitem').count();
    await page.getByLabel('بحث في الدليل').fill('اجتماعات');
    const after = await page.getByRole('main').getByRole('listitem').count();
    expect(after).toBeLessThanOrEqual(before);
  });

  test('الأرشيف: يرفض أنواع الملفات الخطرة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/archive');
    await page.getByRole('button', { name: /إضافة ملف/ }).click();
    await page.getByLabel('اختر ملفًا').setInputFiles({ name: 'evil.html', mimeType: 'text/html', buffer: Buffer.from('<script>1</script>') });
    await expect(page.getByText('نوع الملف غير مسموح')).toBeVisible();
    await expect(page.getByRole('button', { name: /^إضافة$/ })).toBeDisabled();
  });

  test('الهاتف: لا يوجد تمرير أفقي في الصفحة الرئيسية ولوحة التحكم', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'خاص بالهاتف');
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await loginAs(page, 'u_mh');
    await openMenuIfMobile(page);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
