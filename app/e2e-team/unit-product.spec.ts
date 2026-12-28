import { createClient } from '@supabase/supabase-js';
import { expect, test, type Browser, type Page } from '@playwright/test';

// The product as the two secretariats receive it: empty, then filled by each one separately. 
const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`; const mail = (n: string) => `${n}.p${run}@demo.invalid`;
const HAWAMDIYA = 'أمانة الحوامدية', ABU_NOMROS = 'أمانة أبو النمرس';
const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
const PICTURE = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGO8st6cARtgwio6aCUAXZAByo07EaIAAAAASUVORK5CYII=', 'base64') };

async function person(browser: Browser, who: string, name: string, unit: string, role: string, units: string[]): Promise<Page> {
  const page = await (await browser.newContext()).newPage(); await page.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1'));
  await page.goto('/#/signup'); await page.getByLabel('الاسم الكامل').fill(name); await page.getByLabel('الأمانة', { exact: true }).selectOption({ label: unit });
  await page.getByLabel('البريد الإلكتروني').fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'إرسال الطلب' }).click(); await expect(page.getByRole('status').filter({ hasText: 'استلمنا طلبك' })).toBeVisible();
  const { data } = await svc.from('users').select('id').eq('name', name).single(); const id = data!.id as string;
  expect((await svc.from('user_roles').insert({ user_id: id, role_key: role })).error).toBeNull(); for (const u of units) expect((await svc.from('unit_members').insert({ user_id: id, unit_id: u })).error).toBeNull();
  expect((await svc.from('users').update({ status: 'active' }).eq('id', id)).error).toBeNull();
  await page.goto('/#/login'); await page.getByLabel('البريد الإلكتروني').fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'دخول', exact: true }).click(); await expect(page).toHaveURL(/#\/app\//);
  return page;
}
const saved = (page: Page, text: string) => expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();

test('each secretariat fills its part, the owner sees both, and visitors read one site', async ({ browser }) => {
  const visitor = await (await browser.newContext()).newPage(); await visitor.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1'));
  await test.step('the site opens with both secretariats and no sample data', async () => {
    await visitor.goto('/#/'); await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible(); await expect(visitor.getByRole('main').getByRole('link', { name: new RegExp(ABU_NOMROS) })).toBeVisible();
    await expect(visitor.getByText(/تجريبي/)).toHaveCount(0);
  });
  const writer = await person(browser, 'writer', 'كاتب أبو النمرس', ABU_NOMROS, 'content_writer', ['abu_nomros']);
  const head = await person(browser, 'head', 'مسؤول أبو النمرس', ABU_NOMROS, 'media_head', ['abu_nomros']);
  const other = await person(browser, 'other', 'مسؤول الحوامدية', HAWAMDIYA, 'media_head', ['hawamdiya']);
  const owner = await person(browser, 'owner', 'المطوّر', HAWAMDIYA, 'media_head', ['hawamdiya', 'abu_nomros']);
  const title = `افتتاح ${run}`;

  await test.step('a writer adds news with an uploaded picture and asks for approval', async () => {
    await expect(writer.getByRole('heading', { level: 1, name: ABU_NOMROS })).toBeVisible(); await expect(writer.getByRole('tab')).toHaveCount(0);
    await writer.getByRole('button', { name: 'خبر', exact: true }).click(); await writer.getByLabel('العنوان').fill(title); await writer.getByLabel('رفع ملفات').setInputFiles(PICTURE); await expect(writer.getByRole('img', { name: 'صورة 1' })).toBeVisible();
    await writer.getByRole('button', { name: 'إنشاء مسودة' }).click(); await writer.getByRole('button', { name: new RegExp(title) }).click(); await writer.getByRole('button', { name: 'طلب اعتماد النشر' }).click(); await saved(writer, 'رُفع طلب');
  });
  await test.step('its own head approves and publishes in one step, and writes the page', async () => {
    await expect(async () => { await head.reload(); await head.getByRole('button', { name: `اعتماد ${title}` }).click({ timeout: 3000 }); }).toPass({ timeout: 30_000 }); await saved(head, 'اعتُمد ونُشر');
    await head.getByRole('tab', { name: 'بيانات الصفحة' }).click(); await head.getByLabel('عن الأمانة').fill(`نبذة ${run}`); await head.getByLabel('الهاتف').fill('+20 100 000 0000');
    await head.getByLabel('رفع الشعار').setInputFiles(PICTURE); await expect(head.getByRole('img', { name: 'الشعار', exact: true })).toBeVisible(); await head.getByRole('button', { name: 'حفظ', exact: true }).click(); await saved(head, 'حُفظت بيانات الصفحة');
  });
  await test.step('the other secretariat does not see it inside, and has no owner dashboard', async () => {
    await other.reload(); await expect(other.getByRole('heading', { level: 1, name: HAWAMDIYA })).toBeVisible(); await expect(other.getByText(title)).toHaveCount(0); await other.goto('/#/app/control'); await expect(other.getByText('هذه اللوحة للإدارة المركزية فقط')).toBeVisible();
  });
  await test.step('the owner sees both and changes the intro', async () => {
    await owner.goto('/#/app/control'); await owner.reload(); await expect(owner.getByRole('heading', { name: ABU_NOMROS })).toBeVisible(); await expect(owner.getByText('الملفات المرفوعة')).toBeVisible();
    await owner.goto('/#/app/site'); await owner.getByRole('tab', { name: 'الافتتاحية' }).click(); await owner.getByRole('radio', { name: 'البوابة' }).check(); await owner.getByLabel('العنوان').fill(`افتتاحية ${run}`); await owner.getByRole('button', { name: 'حفظ', exact: true }).click(); await saved(owner, 'تغيّرت الافتتاحية');
  });
  await test.step('visitors read the news, the picture and the page, and meet the new intro', async () => {
    await expect(async () => { await visitor.goto('/#/unit/abu_nomros'); await visitor.reload(); await expect(visitor.getByText(title)).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 20_000 });
    await expect(visitor.getByText(`نبذة ${run}`)).toBeVisible(); const picture = visitor.locator('main img[src*="/site-media/abu_nomros/"]').last(); await picture.scrollIntoViewIfNeeded(); await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await visitor.goto('/#/news?unit=hawamdiya'); await expect(visitor.getByRole('button', { name: HAWAMDIYA })).toHaveAttribute('aria-pressed', 'true'); await expect(visitor.getByText(title)).toHaveCount(0);
    const fresh = await (await browser.newContext()).newPage(); await fresh.goto('/'); await expect(fresh.getByRole('dialog', { name: 'الافتتاحية' })).toContainText(`افتتاحية ${run}`); await fresh.getByRole('button', { name: 'تخطي الافتتاح' }).click(); await expect(fresh.getByRole('dialog')).toHaveCount(0);
  });
});
