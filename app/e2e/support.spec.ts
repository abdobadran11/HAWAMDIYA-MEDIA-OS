import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, loginAs } from './fixtures';

const serious = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`);
};

test.describe('الدعم والمساعدة وحالة النظام', () => {
  test('دورة تذكرة كاملة: فتح، إسناد، نقل بحالات، حل، تأكيد، تقييم، وإعادة فتح — وكل خطوة بسبب مسجّل', async ({ page }) => {
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/support');
    await page.getByRole('button', { name: /تذكرة جديدة/ }).click();
    await page.getByLabel('العنوان').fill('تعذر حفظ مسودة الخبر');
    await page.getByLabel('الوصف').fill('عند الحفظ تظهر رسالة خطأ ولا تُحفظ المسودة.');
    await page.getByRole('button', { name: 'إرسال', exact: true }).click();
    await expect(page.getByText('HMOS-T-0008 — تعذر حفظ مسودة الخبر').first()).toBeVisible();
    await expect(page.getByText('جديدة').first()).toBeVisible();

    // a handler works the ticket
    await loginAs(page, 'u_ts');
    await page.goto('/#/app/support');
    await page.getByRole('button', { name: /HMOS-T-0008/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('نقل إلى حالة').selectOption({ label: 'قيد المراجعة' });
    await dlg.getByRole('button', { name: 'نقل الحالة' }).click();
    await expect(page.getByText('السبب مطلوب').or(page.getByText('سبب الانتقال مطلوب'))).toBeVisible();
    await dlg.getByLabel('السبب (مطلوب لكل إجراء)').fill('بدء المراجعة');
    await dlg.getByRole('button', { name: 'نقل الحالة' }).click();
    await dlg.getByLabel('نقل إلى حالة').selectOption({ label: 'قيد المعالجة' });
    await dlg.getByLabel('السبب (مطلوب لكل إجراء)').fill('تم إعادة إنتاج الخطأ');
    await dlg.getByRole('button', { name: 'نقل الحالة' }).click();
    await dlg.getByLabel('نقل إلى حالة').selectOption({ label: 'تم الحل' });
    await dlg.getByLabel('السبب (مطلوب لكل إجراء)').fill('أُصلح الخلل');
    await dlg.getByRole('button', { name: 'نقل الحالة' }).click();
    await expect(dlg.getByText('السبب: أُصلح الخلل')).toBeVisible();

    // the requester confirms, rates, then reopens
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/support');
    await page.getByRole('button', { name: /HMOS-T-0008/ }).click();
    const mine = page.getByRole('dialog');
    await mine.getByRole('button', { name: 'إرسال التقييم' }).click();
    await expect(mine.getByText('تقييم الحل: 5 من 5')).toBeVisible();
    await mine.getByLabel('سبب إعادة الفتح').fill('عاد الخطأ نفسه');
    await mine.getByRole('button', { name: 'إعادة فتح' }).click();
    await expect(mine.getByText('قيد المراجعة').first()).toBeVisible();
    await expect(mine.getByText('السبب: عاد الخطأ نفسه')).toBeVisible();
  });

  test('العزل: صاحب التذكرة لا يرى تذاكر غيره ولا الملاحظات الداخلية، والدعم يرى الجميع', async ({ page }) => {
    await loginAs(page, 'u_pb');
    await page.goto('/#/app/support');
    await expect(page.getByRole('button', { name: /HMOS-T-0002/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /HMOS-T-0003/ })).toHaveCount(0);
    await page.getByRole('button', { name: /HMOS-T-0002/ }).click();
    await expect(page.getByRole('dialog').getByText('ملاحظة داخلية')).toHaveCount(0);
    await expect(page.getByRole('dialog').getByText('إجراءات فريق الدعم')).toHaveCount(0);
    await loginAs(page, 'u_ts');
    await page.goto('/#/app/support');
    await expect(page.getByRole('button', { name: /HMOS-T-0003/ })).toBeVisible();
    await page.getByRole('button', { name: /HMOS-T-0002/ }).click();
    await expect(page.getByRole('dialog').getByText('ملاحظة داخلية — لا يراها صاحب التذكرة')).toBeVisible();
  });

  test('رفض البيانات الحساسة في التذكرة، وتقارير الأداء بلا أسماء', async ({ page }) => {
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/support');
    await page.getByRole('button', { name: /تذكرة جديدة/ }).click();
    await page.getByLabel('العنوان').fill('مشكلة دخول');
    await page.getByLabel('الوصف').fill('كلمة المرور: abc12345 ولا يفتح الحساب');
    await page.getByRole('button', { name: 'إرسال', exact: true }).click();
    await expect(page.getByText(/لا تُدرج بيانات حساسة/).first()).toBeVisible();
    await expect(page.getByRole('tab', { name: 'تقارير الأداء' })).toHaveCount(0);   // a requester has no reports
    await loginAs(page, 'u_sg');
    await page.goto('/#/app/support');
    await page.getByRole('tab', { name: 'تقارير الأداء' }).click();
    const rep = page.getByRole('region', { name: 'تقارير أداء الدعم' });
    await expect(rep.getByText('إجمالي التذاكر')).toBeVisible();
    await expect(rep.getByText('حساب تجريبي')).toHaveCount(0);
  });

  test('مركز المساعدة: بحث وتصفية ودليل الدور، وحالة النظام تفصل المقيس عن المحاكى وغير المربوط', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await page.goto('/#/app/help');
    await expect(page.getByRole('heading', { name: 'دليل المصمم' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'دليل مسؤول الدعم الفني' })).toHaveCount(0);
    await page.getByLabel('ابحث في الأدلة').fill('اعتماد');
    await expect(page.getByRole('heading', { name: 'الهوية البصرية' })).toBeVisible();
    await page.getByLabel('ابحث في الأدلة').fill('كلمةلاتوجد');
    await expect(page.getByText('لا نتائج')).toBeVisible();
    await page.goto('/#/app/status');
    const db = page.getByRole('article').filter({ hasText: 'قاعدة البيانات (Supabase)' });
    await expect(db.getByText('غير مربوط').first()).toBeVisible();
    await expect(db.getByText('يعمل', { exact: true })).toHaveCount(0);
    const store = page.getByRole('article').filter({ hasText: 'التخزين المحلي' });
    await expect(store.getByText('يعمل', { exact: true })).toBeVisible();
    await expect(store.getByText('مقيس الآن')).toBeVisible();
    await expect(page.getByRole('article').filter({ hasText: 'توقيع الإصدارات' }).getByText('غير مربوط').first()).toBeVisible();
  });

  test('بلا تمرير أفقي وبلا مخالفات وصولية جسيمة في الشاشات الثلاث', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAs(page, 'u_ts');
    for (const path of ['support', 'help', 'status']) {
      await page.goto(`/#/app/${path}`);
      await expect(page.getByRole('navigation', { name: 'أقسام الدعم' })).toBeVisible();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(1);
      expect(await serious(page), path).toEqual([]);
    }
  });

  test('الدور التقني المستقل لا يرى أقسامًا مؤسسية في القائمة', async ({ page }) => {
    await loginAs(page, 'u_ts');
    await page.goto('/#/app');
    await page.setViewportSize({ width: 1400, height: 900 });
    const nav = page.getByRole('navigation', { name: 'القائمة الجانبية' });
    await expect(nav.getByRole('link', { name: 'الدعم والمساعدة وحالة النظام' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'الإصدار والحماية' })).toBeVisible();
    for (const hidden of ['الدليل التنظيمي', 'الأرشيف الإعلامي', 'المصروفات والميزانية', 'الأعضاء والصلاحيات', 'إدارة المحتوى']) await expect(nav.getByRole('link', { name: hidden })).toHaveCount(0);
    await page.goto('/#/app/archive');
    await expect(page.getByText(/غير مصرح|لا تملك/).first()).toBeVisible();
  });
});
