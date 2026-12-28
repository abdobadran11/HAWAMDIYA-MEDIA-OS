import { test, expect, loginAs, PASSWORD } from './fixtures';

test.describe('الدعوات والحسابات المرفوضة', () => {
  test('دعوة بدور أساسي: تُنشأ ثم تُقبل فيُفعَّل الحساب بالدور المعروض فقط ويدخل صاحبه', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/admin');
    await page.getByRole('tab', { name: /الدعوات/ }).click();
    await page.getByLabel('البريد الإلكتروني').fill('e2e.invitee@demo.invalid');
    await page.getByRole('button', { name: 'إنشاء الدعوة' }).click();
    const row = page.locator('tr', { hasText: 'e2e.invitee@demo.invalid' });
    await expect(row).toContainText('بانتظار القبول');
    // the invitee opens the link (Preview has no e-mail): read the id from the store
    const id = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /^hmos\.preview\.db\.v\d+$/.test(x))!;
      return (JSON.parse(localStorage.getItem(k)!).invitations as { id: string; email: string }[]).find((i) => i.email === 'e2e.invitee@demo.invalid')!.id;
    });
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`/#/invite/${id}`);
    await expect(page.getByText('e2e.invitee@demo.invalid')).toBeVisible();
    await page.getByLabel('الاسم الكامل').fill('مدعو تجريبي');
    await page.getByLabel(/كلمة المرور/).fill(PASSWORD);
    await page.getByRole('button', { name: 'قبول الدعوة' }).click();
    await expect(page.getByText('تم تفعيل حسابك')).toBeVisible();
    // the link is single-use
    await page.goto(`/#/invite/${id}`);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'الدعوة غير متاحة' })).toBeVisible();
    // and the new account has only the offered role: no admin area
    await page.goto('/#/login');
    await page.getByLabel('البريد الإلكتروني').fill('e2e.invitee@demo.invalid');
    await page.getByLabel('كلمة المرور').fill(PASSWORD);
    await page.getByRole('button', { name: /^دخول$/ }).click();
    await expect(page).toHaveURL(/#\/app/);
    await page.goto('/#/app/admin');
    await expect(page.getByRole('heading', { name: 'الأعضاء والصلاحيات' })).toHaveCount(0);
  });

  test('دعوة بدور موسّع لا تُفعّل الحساب حتى تؤكدها القيادة', async ({ page }) => {
    await loginAs(page, 'u_sg');
    await page.goto('/#/app/admin');
    await page.getByRole('tab', { name: /الدعوات/ }).click();
    const row = page.locator('tr', { hasText: 'u_await@demo.invalid' });
    await expect(row).toContainText('بانتظار تأكيد القيادة');
    await row.getByRole('button', { name: 'تأكيد القيادة' }).click();
    await expect(row).toContainText('مقبولة');
  });

  test('الحساب المرفوض يرى سبب الرفض عند الدخول', async ({ page }) => {
    await page.goto('/#/login');
    await page.getByLabel('البريد الإلكتروني').fill('u_rej@demo.invalid');
    await page.getByLabel('كلمة المرور').fill(PASSWORD);
    await page.getByRole('button', { name: /^دخول$/ }).click();
    await expect(page.getByText(/تم رفض طلب انضمامك: بيانات الطلب غير مكتملة/)).toBeVisible();
    await expect(page).not.toHaveURL(/#\/app/);
  });

  test('غير المخوّل لا يرى تبويب الدعوات', async ({ page }) => {
    await loginAs(page, 'u_m1');
    await page.goto('/#/app/admin');
    await expect(page.getByRole('tab', { name: /الدعوات/ })).toHaveCount(0);
  });
});
