import { test, expect, loginAs } from './fixtures';

test.describe('إدارة المحتوى الموسّعة', () => {
  test('الموقع العام: المثبّت أولًا، شريط العاجل، التصفية بالتصنيف والوسم، والمستندات', async ({ page }) => {
    await page.goto('/#/news');
    const first = page.locator('a.glass').first();
    await expect(first).toContainText('مثبّت');
    await page.getByLabel('التصنيف').selectOption('initiatives');
    await expect(page.getByText('نموذج بيان صحفي عاجل')).toHaveCount(0);   // another category is filtered out
    await expect(page.getByText('نموذج مبادرة مجتمعية')).toBeVisible();
    await page.getByLabel('التصنيف').selectOption('');
    await page.getByLabel('الوسم').selectOption('بيان');
    await expect(page.getByText('نموذج بيان صحفي عاجل')).toBeVisible();
    await expect(page.getByText('نموذج مبادرة مجتمعية')).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'أخبار عاجلة' })).toContainText('نموذج بيان صحفي عاجل');
    await page.goto('/#/documents');
    await expect(page.getByText('نموذج مستند للتحميل من Drive')).toBeVisible();
    await page.getByText('نموذج مستند للتحميل من Drive').click();
    await expect(page.getByRole('link', { name: /فتح المصدر الأصلي/ })).toHaveAttribute('href', /drive\.google\.com/);
    await page.goto('/#/news/ct_9');
    await expect(page.getByRole('heading', { name: 'فعاليات ذات صلة' })).toBeVisible();
    await expect(page.getByLabel('الوسوم')).toContainText('مبادرة');
  });

  test('المحرر: تحقق فوري، معاينة العرض العام قبل النشر، ثم مسودة لا تظهر للعموم', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/cms');
    await page.getByRole('button', { name: /محتوى جديد/ }).click();
    await page.getByLabel('النوع', { exact: true }).selectOption('reel');
    await page.getByLabel('العنوان').fill('ريل تجريبي من الاختبار');
    await expect(page.getByRole('alert').filter({ hasText: 'رابط فيديو' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'إنشاء مسودة' })).toBeDisabled();
    await page.getByLabel(/روابط وسائط/).fill('https://www.youtube.com/shorts/e2eReelAAAA');
    await page.getByLabel('الوسوم (مفصولة بفاصلة)').fill('اختبار، ريل');
    await page.getByLabel('التصنيف', { exact: true }).selectOption('podcast');
    await page.getByRole('button', { name: 'معاينة العرض العام' }).click();
    const preview = page.getByLabel('معاينة العرض العام', { exact: true }).last();
    await expect(preview).toContainText('ريل تجريبي من الاختبار');
    await expect(preview).toContainText('اختبار');
    await page.getByRole('button', { name: 'إنشاء مسودة' }).click();
    await expect(page.getByText('ريل تجريبي من الاختبار').first()).toBeVisible();
    await page.goto('/#/videos');
    await expect(page.getByText('ريل تجريبي من الاختبار')).toHaveCount(0);   // a draft is never public
  });

  test('النص الخطر مرفوض في المحرر، وغير المخوَّل لا يرى خيارات التثبيت', async ({ page }) => {
    await loginAs(page, 'u_cw');
    await page.goto('/#/app/cms');
    await page.getByRole('button', { name: /محتوى جديد/ }).click();
    await page.getByLabel('العنوان').fill('عنوان سليم');
    await page.getByLabel('النص', { exact: true }).fill('<script>alert(1)</script>');
    await expect(page.getByRole('alert').filter({ hasText: 'HTML' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'إنشاء مسودة' })).toBeDisabled();
    await page.getByRole('button', { name: 'إغلاق' }).first().click().catch(() => undefined);
    await page.goto('/#/app/cms');
    await page.getByText('نموذج خبر منشور (تجريبي)').click();
    await expect(page.getByRole('group', { name: 'إبراز المحتوى' })).toHaveCount(0);
  });

  test('الناشر يثبّت ويضع وسم «عاجل»، ويظهر ذلك للعموم، وسحب النشر يزيله', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/cms');
    await page.getByText('نموذج خبر معتمد بانتظار النشر').click();
    await page.getByRole('button', { name: 'نشر الآن' }).click();
    const flags = page.getByRole('group', { name: 'إبراز المحتوى' });
    await expect(flags).toBeVisible();
    await flags.getByLabel(/عاجل/).check();
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'أخبار عاجلة' })).toContainText('نموذج خبر معتمد بانتظار النشر');
    await page.goto('/#/app/cms');
    await page.getByText('نموذج خبر معتمد بانتظار النشر').click();
    await page.getByRole('button', { name: 'إلغاء النشر' }).click();
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'أخبار عاجلة' })).not.toContainText('نموذج خبر معتمد بانتظار النشر');
  });
});
