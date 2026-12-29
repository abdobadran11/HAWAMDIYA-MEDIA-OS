import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Browser, type Page } from '@playwright/test';

const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`; const mail = (n: string) => `${n}.b${run}@demo.invalid`;
const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
const open = async (browser: Browser, path: string) => { const page = await (await browser.newContext()).newPage(); await page.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1')); await page.goto(path); return page; };
const account = async (who: string, name: string) => { const r = await svc.auth.admin.createUser({ email: mail(who), password: PW, email_confirm: true, user_metadata: { name } }); expect(r.error).toBeNull(); return r.data.user!.id; };
const enter = async (page: Page, who: string) => { await page.getByLabel(/البريد الإلكتروني/).fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'دخول', exact: true }).click(); };
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).include('main').analyze()).violations.map((v) => v.id)).toEqual([]);

test('the manager invites by link, saves and restores a copy, and sees real visits', async ({ browser }) => {
  const id = await account('owner', 'المدير');
  for (const [t, r] of [['user_roles', { user_id: id, role_key: 'media_head' }], ['unit_members', { user_id: id, unit_id: 'hawamdiya' }], ['unit_members', { user_id: id, unit_id: 'abu_nomros' }]] as const) expect((await svc.from(t).insert(r)).error).toBeNull();
  expect((await svc.from('users').update({ status: 'active' }).eq('id', id)).error).toBeNull();
  const owner = await open(browser, '/#/login'); await enter(owner, 'owner'); await expect(owner).toHaveURL(/#\/app/);
  let link = '';

  await test.step('an invitation gives a link that stays in the list until used', async () => {
    await owner.goto('/#/app/admin'); await owner.getByRole('button', { name: 'دعوة عضو' }).click(); const box = owner.getByRole('region', { name: 'دعوة عضو' });
    await box.getByLabel('بريد العضو').fill(mail('guest')); await box.getByLabel('أمانة العضو').selectOption('abu_nomros');
    const extra = ['مقدم البودكاست', 'الباحث', 'المصور', 'المونتير']; for (const r of extra) await box.getByLabel(r).check(); await expect(box.getByLabel('المصمم')).toBeDisabled(); for (const r of extra) await box.getByLabel(r).uncheck(); await expect(box.getByLabel('المصمم')).toBeEnabled(); await box.getByRole('button', { name: 'إنشاء الرابط' }).click();
    const field = box.getByLabel(`رابط دعوة ${mail('guest')}`); await expect(field).toHaveValue(/#\/invite\/[0-9a-f-]{36}$/); link = await field.inputValue(); await accessible(owner);
  });
  await test.step('someone else cannot use it; the invited person enters at once with the role', async () => {
    await account('stranger', 'غريب'); await account('guest', 'عضو مدعو');
    const other = await open(browser, link); await expect(other.getByRole('heading', { name: 'دعوة للانضمام إلى الفريق' })).toBeVisible(); await accessible(other);
    await other.getByRole('link', { name: 'الدخول بالبريد وكلمة المرور' }).click(); await enter(other, 'stranger'); await expect(other.getByText(/ليست لهذا البريد/)).toBeVisible();
    const guest = await open(browser, link); await guest.getByRole('link', { name: 'الدخول بالبريد وكلمة المرور' }).click(); await enter(guest, 'guest');
    await expect(guest.getByRole('heading', { level: 1, name: 'أمانة أبو النمرس' })).toBeVisible(); await expect(guest.getByRole('button', { name: 'خبر', exact: true })).toBeVisible();
    await guest.goto('/#/app/backup'); await expect(guest.getByRole('button', { name: 'حفظ نسخة الآن' })).toHaveCount(0);
  });

  const title = `خبر محفوظ ${run}`; const key = `kept_${run}`;
  const exists = async () => (await svc.from('app_docs').select('id').eq('id', key)).data!.length;
  await test.step('a copy brings a deleted item back, from the server and from the downloaded file', async () => {
    expect((await svc.from('app_docs').insert({ collection: 'content', id: key, owner_id: id, data: { unit: 'hawamdiya', type: 'news', title, summary: '', body: 'نص', status: 'draft' } })).error).toBeNull();
    await owner.goto('/#/app/backup'); await owner.getByRole('button', { name: 'حفظ نسخة الآن' }).click(); await expect(owner.getByText('حُفظت النسخة')).toBeVisible(); await accessible(owner);
    const newest = owner.getByRole('article').first(); const [file] = await Promise.all([owner.waitForEvent('download'), newest.getByRole('button', { name: 'تنزيل' }).click()]); expect(file.suggestedFilename()).toMatch(/^amanati-backup-.*\.json$/); const path = await file.path(); expect(readFileSync(path, 'utf8')).toContain(title);
    await svc.from('app_docs').delete().eq('id', key); expect(await exists()).toBe(0);
    await newest.getByRole('button', { name: 'استعادة' }).click(); const box = owner.getByRole('dialog'); await expect(box.getByText('محذوف')).toBeVisible(); await box.getByLabel('سبب الاستعادة').fill('حُذف بالخطأ'); await box.getByRole('button', { name: 'استعادة', exact: true }).click();
    await expect(owner.getByText(/^العناصر المستعادة: ١/)).toBeVisible(); expect(await exists()).toBe(1); await expect(owner.getByText('قبل استعادة', { exact: true }).first()).toBeVisible();
    await svc.from('app_docs').delete().eq('id', key); await owner.getByLabel('ملف نسخة نزّلته من هنا').setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer: readFileSync(path) });
    await owner.getByRole('dialog').getByRole('button', { name: 'استعادة', exact: true }).click(); await expect.poll(exists).toBe(1);
    await owner.getByLabel('ملف نسخة نزّلته من هنا').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(readFileSync(path, 'utf8').replace(title, 'نص مزور')) }); await expect(owner.getByText(/الملف تالف/)).toBeVisible();
  });
  await test.step('a visit is counted once per session and appears to the manager', async () => {
    const count = async () => Number((await svc.from('public_counters').select('visits').single()).data!.visits); const before = await count();
    const visitor = await open(browser, '/#/'); await expect.poll(count).toBe(before + 1); await visitor.goto('/#/news'); await visitor.goto('/#/events'); await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible(); expect(await count()).toBe(before + 1);
    await owner.goto('/#/app/control'); await owner.reload(); await expect(owner.getByRole('heading', { name: 'زيارات الموقع' })).toBeVisible(); await expect(owner.getByText('آخر 7 أيام')).toBeVisible(); await accessible(owner);
  });
});
