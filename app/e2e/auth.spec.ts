import { test, expect, loginAs, PASSWORD, CODE_2FA, openMenuIfMobile } from './fixtures';

test.describe('المصادقة', () => {
  test('بيانات خاطئة تعرض خطأ ولا تدخل', async ({ page }) => {
    await page.goto('/#/login');
    await page.getByLabel('البريد الإلكتروني').fill('u_mh@demo.invalid');
    await page.getByLabel('كلمة المرور').fill('wrong-password');
    await page.getByRole('button', { name: /^دخول$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /غير صحيح|خاطئ|غير صالح/ })).toBeVisible();
    await expect(page).toHaveURL(/#\/login/);
  });

  test('أمين الإعلام يدخل ويرى لوحته', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
  });

  test('القيادات تتطلب رمز التحقق الثنائي', async ({ page }) => {
    await page.goto('/#/login');
    await page.getByLabel('البريد الإلكتروني').fill('u_sg@demo.invalid');
    await page.getByLabel('كلمة المرور').fill(PASSWORD);
    await page.getByRole('button', { name: /^دخول$/ }).click();
    await expect(page.getByLabel(/رمز التحقق/)).toBeVisible();
    await expect(page).toHaveURL(/#\/login/);
    await page.getByLabel(/رمز التحقق/).fill('000000');
    await page.getByRole('button', { name: 'تحقق' }).click();
    await expect(page).toHaveURL(/#\/login/);
    await page.getByLabel(/رمز التحقق/).fill(CODE_2FA);
    await page.getByRole('button', { name: 'تحقق' }).click();
    await expect(page).toHaveURL(/#\/app/);
  });

  test('الحساب الموقوف والمعلّق لا يدخلان', async ({ page }) => {
    for (const id of ['u_susp', 'u_pending']) {
      await page.goto('/#/login');
      await page.getByLabel('البريد الإلكتروني').fill(`${id}@demo.invalid`);
      await page.getByLabel('كلمة المرور').fill(PASSWORD);
      await page.getByRole('button', { name: /^دخول$/ }).click();
      await expect(page).toHaveURL(/#\/login/);
    }
  });

  test('تسجيل الخروج ينهي الجلسة ويحمي اللوحة', async ({ page }) => {
    await loginAs(page, 'u_m1');
    await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await expect(page).toHaveURL(/#\/login/);
    await page.goto('/#/app');
    await expect(page).toHaveURL(/#\/login/);
  });

  test('طلب الانضمام يُنشئ طلبًا فقط دون صلاحيات', async ({ page }) => {
    await page.goto('/#/login');
    await page.getByRole('button', { name: /طلب انضمام|إنشاء حساب|انضم/ }).first().click();
    await page.getByLabel('الاسم الكامل').fill('مستخدم اختبار');
    await page.getByLabel('البريد الإلكتروني').fill('newbie@demo.invalid');
    await page.getByRole('button', { name: /إرسال/ }).click();
    await expect(page.getByText(/تم استلام طلبك/)).toBeVisible();
    // the new person still cannot sign in
    await page.goto('/#/login');
    await page.reload();
    await page.getByLabel('البريد الإلكتروني').fill('newbie@demo.invalid');
    await page.getByLabel('كلمة المرور').fill(PASSWORD);
    await page.getByRole('button', { name: /^دخول$/ }).click();
    await expect(page).toHaveURL(/#\/login/);
  });

  test('القائمة الجانبية تعمل على الهاتف', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'خاص بالهاتف');
    await loginAs(page, 'u_mh');
    await openMenuIfMobile(page);
    await expect(page.getByRole('link', { name: 'المهام والتكليفات' })).toBeVisible();
  });

  test('القائمة قصيرة، وباقي الأدوات تحت «المزيد» وتبقى مفتوحة داخلها', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/unit');
    await openMenuIfMobile(page);
    const nav = page.getByRole('navigation', { name: 'القائمة الجانبية' });
    await expect(nav.getByRole('link')).toHaveCount(7);
    await nav.getByText('المزيد').click();
    await nav.getByRole('link', { name: 'الأرشيف الإعلامي' }).click();
    await expect(page).toHaveURL(/archive/);
    await openMenuIfMobile(page);
    await expect(nav.getByRole('link', { name: 'الأرشيف الإعلامي' })).toBeVisible();
  });
});
