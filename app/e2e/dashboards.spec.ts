import { test, expect, loginAs } from './fixtures';

/** [account, heading, KPI label that must open its module, expected module route] */
const CASES: [string, string, string, RegExp][] = [
  ['u_sg', 'لوحة الأمين العام — الرقابة العليا', 'بانتظار قرارك', /#\/app\/approvals/],
  ['u_sb', 'لوحة أمين الحوامدية — الإشراف', 'موافقات بانتظارك', /#\/app\/approvals/],
  ['u_mh', 'لوحة أمين الإعلام — مركز التشغيل', 'تسليمات بانتظار مراجعتك', /#\/app\/tasks/],
];
for (const [id, title, label, route] of CASES) {
  test(`لوحة ${id}: عنوانها الصحيح، ومؤشر «${label}» يفتح تفاصيله`, async ({ page }) => {
    await loginAs(page, id);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(label) }).first().click();
    await expect(page).toHaveURL(route);
  });
}
