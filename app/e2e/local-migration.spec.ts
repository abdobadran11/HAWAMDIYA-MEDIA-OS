import { test, expect, loginAs } from './fixtures';

/** Opening the app (not just upgrading the PWA files) with a real v5 snapshot in the browser storage. */
test('فتح التطبيق ببيانات v5: ترحيل دون فقدان (مهمة، مسودة، جلسة، تفضيل) ثم حذف النسخة القديمة بعد أول حفظ ناجح', async ({ page }) => {
  await loginAs(page, 'u_mh');
  await page.evaluate(() => localStorage.setItem('hmos.theme', 'light'));
  // turn the live v6 snapshot into what a v5 build would have stored, with data the user created
  await page.evaluate(() => {
    const k6 = Object.keys(localStorage).find((k) => /^hmos\.preview\.db\.v\d+$/.test(k))!;
    const db = JSON.parse(localStorage.getItem(k6)!);
    delete db.site; delete db.invitations; db.version = 5;
    db.tasks.push({ ...db.tasks[0], id: 'tk_e2e_v5', title: 'مهمة قبل الترحيل', assigneeIds: ['u_mh'], responsibleId: 'u_mh', status: 'assigned' });
    db.content.push({ ...db.content[0], id: 'ct_e2e_v5', title: 'مسودة قبل الترحيل', status: 'draft' });
    localStorage.removeItem(k6);
    localStorage.setItem('hmos.preview.db.v5', JSON.stringify(db));
  });
  await page.reload();
  await expect(page.locator('#data-notice')).toContainText('رُحِّلت بياناتك المحلية من الإصدار v5');
  await expect(page).toHaveURL(/#\/app/);                                // session survived
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light'); // preference survived
  await page.goto('/#/app/tasks');
  await expect(page.getByText('مهمة قبل الترحيل').first()).toBeVisible();
  await page.goto('/#/app/cms');
  await expect(page.getByText('مسودة قبل الترحيل').first()).toBeVisible();
  // nothing deleted before the first successful write
  expect(await page.evaluate(() => localStorage.getItem('hmos.preview.db.v5') !== null)).toBe(true);
  // first write → verified → old snapshot pruned
  await page.goto('/#/app/site');
  await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
  await page.locator('li', { hasText: 'آخر الأخبار' }).getByRole('button', { name: /إخفاء/ }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('hmos.preview.db.v5'))).toBeNull();
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => /^hmos\.preview\.db\.v([6-9]|\d{2,})$/.test(k)))).toBe(true);
  await page.reload();
  await page.goto('/#/app/tasks');
  await expect(page.getByText('مهمة قبل الترحيل').first()).toBeVisible();
});

test('لقطة أحدث من التطبيق: تُرفض بوضوح ولا تُمس', async ({ page }) => {
  const newer = JSON.stringify({ version: 999, accounts: [{ id: 'x' }] });
  await page.addInitScript((n) => { if (!localStorage.getItem('hmos.preview.db.v999')) localStorage.setItem('hmos.preview.db.v999', n); }, newer);
  await page.goto('/');
  await loginAs(page, 'u_mh');
  await expect(page.locator('#data-notice')).toContainText('أحدث');
  expect(await page.evaluate(() => localStorage.getItem('hmos.preview.db.v999'))).toBe(newer);
});
