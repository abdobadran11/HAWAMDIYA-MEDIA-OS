import AxeBuilder from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Browser } from '@playwright/test';

const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`; const mail = (n: string) => `${n}.o${run}@demo.invalid`;
const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
const manager = async (who: string, name: string) => {
  const r = await svc.auth.admin.createUser({ email: mail(who), password: PW, email_confirm: true, user_metadata: { name } }); expect(r.error).toBeNull(); const id = r.data.user!.id;
  expect((await svc.from('user_roles').insert({ user_id: id, role_key: 'media_head' })).error).toBeNull();
  expect((await svc.from('unit_members').insert(['hawamdiya', 'abu_nomros'].map((unit_id) => ({ user_id: id, unit_id })))).error).toBeNull();
  expect((await svc.from('users').update({ status: 'active' }).eq('id', id)).error).toBeNull(); return id;
};
const members = async (browser: Browser, who: string) => {
  const page = await (await browser.newContext()).newPage(); await page.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1')); await page.goto('/#/login');
  await page.getByLabel(/البريد الإلكتروني/).fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page).toHaveURL(/#\/app/); await page.goto('/#/app/admin'); return page;
};

test('nobody can touch the owner account, and the owner hands the site over', async ({ browser }) => {
  const first = `المالك ${run}`, second = `المدير الثاني ${run}`;
  const id = await manager('first', first); await manager('second', second); expect((await svc.rpc('set_site_owner', { target: id })).error).toBeNull();
  const card = (page: Awaited<ReturnType<typeof members>>, name: string) => page.locator('section.glass').filter({ has: page.getByRole('heading', { name, exact: true }) });

  const other = await members(browser, 'second');
  await expect(card(other, first).getByText('مالك الموقع')).toBeVisible(); await expect(card(other, first).getByRole('button')).toHaveCount(0); await expect(other.getByRole('button', { name: 'نقل ملكية الموقع إليه' })).toHaveCount(0);

  const owner = await members(browser, 'first');
  await card(owner, second).getByRole('button', { name: 'نقل ملكية الموقع إليه' }).click(); expect((await new AxeBuilder({ page: owner }).include('[role=dialog]').analyze()).violations.map((v) => v.id)).toEqual([]);
  await owner.getByRole('button', { name: 'تأكيد النقل' }).click(); await expect(card(owner, second).getByText('مالك الموقع')).toBeVisible(); await expect(card(owner, second).getByRole('button')).toHaveCount(0);
  await other.reload(); await expect(card(other, first).getByRole('button', { name: 'إيقاف' })).toBeVisible();
});
