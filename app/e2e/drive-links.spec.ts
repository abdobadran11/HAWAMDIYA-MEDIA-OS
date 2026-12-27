import { test, expect, loginAs } from './fixtures';

const ID = '1AbCdEfGhIjKlMnOpQr';

test.describe('إضافة المحتوى من روابط Google Drive والروابط الخارجية', () => {
  test('المحرر: مجلد ومستند وملف خارجي بمعاينة قبل الحفظ، مع توضيح القيود، ورفض الروابط غير المدعومة', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/cms');
    await page.getByRole('button', { name: /محتوى جديد/ }).click();
    await page.getByLabel('النوع', { exact: true }).selectOption('document');
    await page.getByLabel('العنوان').fill('مجلد تقارير من الاختبار');
    const links = page.getByLabel(/روابط وسائط/);
    await links.fill(`https://docs.google.com/forms/d/${ID}/edit`);
    await expect(page.getByText(/رابط Google Docs غير مدعوم/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'إنشاء مسودة' })).toBeDisabled();

    await links.fill([`https://drive.google.com/drive/u/1/folders/${ID}?usp=sharing`, `https://docs.google.com/document/d/${ID}/edit`, 'https://example.org/files/report.pdf'].join('\n'));
    // the official folder viewer is what gets framed, never the private Drive interface
    await expect(page.locator(`iframe[src="https://drive.google.com/embeddedfolderview?id=${ID}#list"]`)).toHaveCount(1);
    await expect(page.locator(`iframe[src="https://docs.google.com/document/d/${ID}/preview"]`)).toHaveCount(1);
    await expect(page.locator('iframe[src*="example.org"]')).toHaveCount(0);                     // an external file is never loaded by the system
    await expect(page.getByText(/لا يقرأ النظام حساب Drive/)).toBeVisible();
    await expect(page.getByText(/مستند خارجي — example\.org/)).toBeVisible();
    await page.getByRole('button', { name: 'إنشاء مسودة' }).click();
    await expect(page.getByText('مجلد تقارير من الاختبار').first()).toBeVisible();
    await page.goto('/#/documents');
    await expect(page.getByText('مجلد تقارير من الاختبار')).toHaveCount(0);                       // not public before approval
  });

  test('الصفحة العامة: يظهر الرابط والمعاينة دون إرشادات المحرر', async ({ page }) => {
    await page.goto('/#/documents');
    await page.getByText('نموذج مستند للتحميل من Drive').click();
    await expect(page.getByRole('link', { name: /فتح المصدر الأصلي/ })).toHaveAttribute('href', /drive\.google\.com/);
    await expect(page.getByText(/أي شخص لديه الرابط/)).toHaveCount(0);
  });
});
