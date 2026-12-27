import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Browser, type Page } from '@playwright/test';

// Two people, two browsers with nothing in common, one real server. Run on a fresh stack.
const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`; const mail = (n: string) => `${n}.${run}@demo.invalid`;
const open = async (browser: Browser) => { const page = await (await browser.newContext()).newPage(); await page.goto('/#/login'); return page; };
async function signUp(page: Page, name: string, who: string, unit: string) {
  await page.goto('/#/signup'); await page.getByLabel('الاسم الكامل').fill(name); await page.getByLabel('الأمانة', { exact: true }).selectOption({ label: unit });
  await page.getByLabel('البريد الإلكتروني').fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'إرسال الطلب' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'استلمنا طلبك' })).toBeVisible();
}
async function signIn(page: Page, who: string) {
  await page.goto('/#/login'); await page.getByLabel('البريد الإلكتروني').fill(mail(who)); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'دخول', exact: true }).click();
}

test('sign-up → approval → shared work → review → publication, between two separate browsers', async ({ browser }) => {
  const admin = await open(browser); const writer = await open(browser); const visitor = await open(browser); const other = await open(browser);
  await signUp(admin, 'مدير الاختبار', 'admin', 'أمانة الحوامدية');
  const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
  const { data: row } = await svc.from('users').select('id').eq('name', 'مدير الاختبار').single();
  expect((await svc.rpc('bootstrap_first_admin', { target: row!.id })).error).toBeNull();
  await signUp(writer, 'محرر الحوامدية', 'writer', 'أمانة الحوامدية'); await signUp(other, 'محرر أبو النمرس', 'other', 'أمانة أبو النمرس');

  await test.step('a pending member cannot enter', async () => { await signIn(writer, 'writer'); await expect(writer.getByText('حسابك قيد المراجعة')).toBeVisible(); await expect(writer).toHaveURL(/login/); });
  await test.step('the administrator approves each into a unit and a role', async () => {
    await signIn(admin, 'admin'); await expect(admin).toHaveURL(/#\/app/); await admin.goto('/#/app/admin');
    for (const [name, unit] of [['محرر الحوامدية', 'hawamdiya'], ['محرر أبو النمرس', 'abu_nomros']]) {
      const card = admin.locator('.glass').filter({ has: admin.getByRole('heading', { name }) }).last();
      await expect(card.getByText(/@demo\.invalid/)).toBeVisible(); await expect(card.getByLabel('الأمانة', { exact: true })).toHaveValue(unit);
      await card.getByLabel('معد المحتوى').check(); await card.getByRole('button', { name: `اعتماد ${name}` }).click();
      await expect(admin.getByRole('button', { name: `اعتماد ${name}` })).toHaveCount(0);
    }
  });
  const title = `خبر مشترك ${run}`;
  await test.step('the writer adds a Drive link and sends it for review', async () => {
    await signIn(writer, 'writer'); await expect(writer).toHaveURL(/#\/app/); await writer.goto('/#/app/cms'); await writer.getByRole('button', { name: /محتوى جديد/ }).click();
    await writer.getByLabel('العنوان').fill(title); await writer.getByLabel(/روابط وسائط/).fill('https://drive.google.com/file/d/1SyntheticDriveFileIdForTests00/view?usp=sharing');
    await writer.getByRole('button', { name: 'إنشاء مسودة' }).click(); await writer.getByText(title).first().click();
    await writer.getByRole('button', { name: 'طلب اعتماد النشر' }).click(); await expect(writer.getByText('قيد المراجعة').first()).toBeVisible();
  });
  await test.step('the administrator sees it on their own device, approves and publishes', async () => {
    await admin.goto('/#/app/approvals'); await admin.reload();
    await admin.getByRole('row', { name: new RegExp(title) }).getByRole('button', { name: 'فتح' }).click(); await admin.getByRole('button', { name: 'اعتماد', exact: true }).click(); await expect(admin.getByText('معتمد', { exact: true }).first()).toBeVisible(); await admin.keyboard.press('Escape');
    await admin.goto('/#/app/cms'); await admin.getByText(title).first().click();
    await admin.getByRole('button', { name: 'نشر الآن' }).click();
  });
  await test.step('a visitor who is not signed in reads it; the other secretariat does not see the internal copy', async () => {
    await expect(async () => { await visitor.goto('/#/news'); await visitor.reload(); await expect(visitor.getByText(title).first()).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 20_000 });
    await signIn(other, 'other'); await expect(other).toHaveURL(/#\/app/); await other.goto('/#/app/cms'); await expect(other.getByRole('button', { name: /محتوى جديد/ })).toBeVisible(); await expect(other.getByText(title)).toHaveCount(0);
  });
  await test.step('suspension ends an open session', async () => {
    await admin.goto('/#/app/admin'); const card = admin.locator('.glass').filter({ has: admin.getByRole('heading', { name: 'محرر الحوامدية' }) }).last(); await card.getByRole('button', { name: 'إيقاف' }).click(); await expect(card.getByText('موقوف')).toBeVisible();
    await writer.reload(); await expect(writer).toHaveURL(/login/);
  });
});

/** RFC 6238, as an authenticator app computes it. */
function totp(secret: string) {
  const bits = [...secret.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2))); const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', key).update(n).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
test('leadership must add an authenticator before any data loads; a wrong code is refused; the shared-only screens are closed', async ({ browser }) => {
  const p = await open(browser); await signUp(p, 'قيادة الاختبار', 'leader', 'أمانة الحوامدية');
  const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
  const { data: u } = await svc.from('users').select('id').eq('name', 'قيادة الاختبار').single();
  for (const [t, r] of [['user_roles', { user_id: u!.id, role_key: 'secretary_general' }], ['unit_members', { user_id: u!.id, unit_id: 'hawamdiya' }], ['unit_members', { user_id: u!.id, unit_id: 'abu_nomros' }]] as const) expect((await svc.from(t).insert(r)).error).toBeNull();
  expect((await svc.from('users').update({ status: 'active' }).eq('id', u!.id)).error).toBeNull();
  await signIn(p, 'leader'); await expect(p.getByRole('heading', { name: 'التحقق بخطوتين' })).toBeVisible();
  await p.goto('/#/app'); await expect(p).toHaveURL(/login/);
  await signIn(p, 'leader'); const secret = (await p.locator('code').textContent())!;
  await p.getByLabel('رمز التحقق', { exact: true }).fill('000000'); await p.getByRole('button', { name: 'تحقق' }).click(); await expect(p.getByText('رمز التحقق غير صحيح')).toBeVisible();
  await p.getByLabel('رمز التحقق', { exact: true }).fill(totp(secret)); await p.getByRole('button', { name: 'تحقق' }).click(); await expect(p).toHaveURL(/#\/app/);
  await expect(p.getByLabel('الأمانة التي تُضاف إليها الأعمال الجديدة')).toBeVisible();
  await p.goto('/#/app/design'); await expect(p.getByText('غير متاح في النسخة المشتركة بعد')).toBeVisible();
});
