import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Browser, type Page } from '@playwright/test';

// Mobile numbers and Google accounts against the real Auth server. Google itself is never contacted: its page is replaced, its return is not.
const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`; const mail = (n: string) => `${n}.${run}@demo.invalid`;
const NUMBER = `0100${String(Date.now()).slice(-7)}`; const arabic = NUMBER.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
const svc = createClient(process.env.TEAM_URL!, process.env.TEAM_SERVICE!, { auth: { persistSession: false } });
const open = async (browser: Browser, path = '/#/login') => { const page = await (await browser.newContext()).newPage(); await page.addInitScript(() => sessionStorage.setItem('hmos.intro.seen', '1')); await page.goto(path); return page; };
const signIn = async (page: Page, login: string) => { await page.getByLabel(/البريد الإلكتروني/).fill(login); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'دخول', exact: true }).click(); };
/** An account as Google creates it: a confirmed address, a name, and no unit. */
async function account(name: string, who: string) { const r = await svc.auth.admin.createUser({ email: mail(who), password: PW, email_confirm: true, user_metadata: { name } }); expect(r.error).toBeNull(); return r.data.user!.id; }
async function head(browser: Browser, who: string) {
  const id = await account(`مدير ${who}`, who);
  for (const [t, r] of [['user_roles', { user_id: id, role_key: 'media_head' }], ['unit_members', { user_id: id, unit_id: 'hawamdiya' }]] as const) expect((await svc.from(t).insert(r)).error).toBeNull();
  expect((await svc.from('users').update({ status: 'active' }).eq('id', id)).error).toBeNull();
  const page = await open(browser); await signIn(page, mail(who)); await expect(page).toHaveURL(/#\/app/); return page;
}
const card = (page: Page, name: string) => page.locator('.glass').filter({ has: page.getByRole('heading', { name }) }).last();
type Trip = { origin: string; name: string; go: (page: Page, outcome: 'accepted' | 'refused', session: () => unknown) => Promise<() => URLSearchParams> };
/** The two ways to Google. Its own page is replaced; whoever is sent there comes straight back. */
const TRIPS: Trip[] = [
  { name: 'directly', origin: 'http://127.0.0.1:4174', go: async (page, outcome, session) => {
    let asked = new URLSearchParams(); let nonce = '';
    await page.route('https://accounts.google.com/**', (r) => { asked = new URL(r.request().url()).searchParams; const state = asked.get('state');
      return r.fulfill({ status: 302, headers: { location: `${asked.get('redirect_uri')}#${outcome === 'accepted' ? `state=${state}&id_token=signed-by-google&authuser=0` : `error=access_denied&state=${state}`}` } }); });
    await page.route('**/auth/v1/token?grant_type=id_token', (r) => { const sent = r.request().postDataJSON(); nonce = createHash('sha256').update(sent.nonce).digest('hex');
      return sent.id_token === 'signed-by-google' && sent.provider === 'google' && nonce === asked.get('nonce') ? r.fulfill({ json: session() }) : r.fulfill({ status: 400, json: { error: 'invalid' } }); });
    return () => asked;
  } },
  { name: 'through the server', origin: 'http://127.0.0.1:4175', go: async (page, outcome, session) => {
    let asked = new URLSearchParams();
    await page.route('**/auth/v1/authorize**', async (r) => { asked = new URL(r.request().url()).searchParams;
      return r.fulfill({ status: 302, headers: { location: `http://127.0.0.1:4175/${outcome === 'accepted' ? '' : '?error=access_denied&error_description=denied'}` } }); });
    if (outcome === 'accepted') await page.exposeFunction('keepSession', () => JSON.stringify(session())).then(() => page.evaluate(async () => localStorage.setItem('hmos.team.auth', await (window as unknown as { keepSession: () => Promise<string> }).keepSession())));   // what the code exchange leaves behind
    return () => asked;
  } },
];
const google = (page: Page) => page.getByRole('button', { name: 'المتابعة بحساب Google' });

test('a member registers and signs in with a mobile number', async ({ browser }) => {
  const admin = await head(browser, 'heada'); const page = await open(browser, '/#/signup');
  await page.getByLabel('الاسم الكامل').fill('عضو بالموبايل'); await page.getByLabel('الأمانة', { exact: true }).selectOption('hawamdiya');
  await page.getByLabel(/رقم الموبايل/).fill('12345'); await page.getByLabel('كلمة المرور').fill(PW); await page.getByRole('button', { name: 'إرسال الطلب' }).click();
  await expect(page.getByText(/رقم موبايل صحيحًا/)).toBeVisible();
  await page.getByLabel(/رقم الموبايل/).fill(arabic); await page.getByRole('button', { name: 'إرسال الطلب' }).click(); await expect(page.getByText(/استلمنا طلبك/)).toBeVisible();
  await signIn(page, NUMBER); await expect(page.getByText('حسابك قيد المراجعة')).toBeVisible();
  await admin.goto('/#/app/admin'); await admin.reload(); const c = card(admin, 'عضو بالموبايل'); await expect(c.getByText(NUMBER)).toBeVisible(); await expect(c.getByText(/الرقم غير مؤكد/)).toBeVisible();
  await c.getByRole('button', { name: 'اعتماد عضو بالموبايل' }).click(); await expect(admin.getByRole('button', { name: 'اعتماد عضو بالموبايل' })).toHaveCount(0);
  await signIn(page, `+2${NUMBER}`); await expect(page).toHaveURL(/#\/app/);
});

for (const trip of TRIPS) {
  test(`${trip.name}: a new Google account names its unit, waits for review, then enters`, async ({ browser }) => {
    const who = `google${trip.origin.slice(-1)}`; const name = `عضو من جوجل ${trip.origin.slice(-1)}`; const admin = await head(browser, `head${who}`); await account(name, who);
    const session = async () => (await createClient(process.env.TEAM_URL!, process.env.TEAM_ANON!, { auth: { persistSession: false } }).auth.signInWithPassword({ email: mail(who), password: PW })).data.session;
    let current = await session(); const page = await open(browser, `${trip.origin}/#/login`); const asked = await trip.go(page, 'accepted', () => current);
    await google(page).click(); await expect(page.getByRole('heading', { name: 'اختر أمانتك' })).toBeVisible();
    expect(asked().get('redirect_uri') ?? asked().get('redirect_to')).toBe(`${trip.origin}/`); expect(page.url()).not.toContain('id_token');
    await page.getByLabel('الأمانة', { exact: true }).selectOption('hawamdiya'); await page.getByRole('button', { name: 'إرسال الطلب' }).click(); await expect(page.getByText(/استلمنا طلبك/)).toBeVisible();
    await admin.goto('/#/app/admin'); await admin.reload(); await expect(card(admin, name).getByText(mail(who))).toBeVisible();
    await admin.getByRole('button', { name: `اعتماد ${name}` }).click(); await expect(admin.getByRole('button', { name: `اعتماد ${name}` })).toHaveCount(0);
    current = await session(); await page.evaluate((s) => { if (s) localStorage.setItem('hmos.team.auth', s); }, trip.name === 'directly' ? '' : JSON.stringify(current));
    await google(page).click(); await expect(page).toHaveURL(/#\/app/);
  });

  test(`${trip.name}: leaving Google without finishing returns to the login screen with the reason`, async ({ browser }) => {
    const page = await open(browser, `${trip.origin}/#/login`); await trip.go(page, 'refused', () => null); await google(page).click();
    await expect(page.getByText(/لم يكتمل الدخول بحساب Google/)).toBeVisible(); await expect(page).toHaveURL(`${trip.origin}/#/login`);
  });
}

test('an answer from Google that this browser did not ask for signs nobody in', async ({ browser }) => {
  const page = await open(browser, '/#state=someone-else&id_token=signed-by-google');
  await expect(page.getByText(/لم يكتمل الدخول بحساب Google/)).toBeVisible(); await expect(page).toHaveURL('http://127.0.0.1:4174/#/login');
});
