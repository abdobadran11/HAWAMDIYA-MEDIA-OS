import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createReadStream, existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

/**
 * Real upgrade between two builds of the app (A then B) served from the same origin, with no manual cache clearing.
 * Proves: the new worker downloads, the banner appears once, activation reloads into B, the reload does not loop,
 * unsaved input blocks the reload until confirmed, and the result is recorded in the update history.
 */
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
let root = '', current = 'a', server: Server, url = '';

test.describe.configure({ mode: 'serial', timeout: 120_000 });
// eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring form
test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'desktop', 'service-worker upgrade is browser logic; one project is enough');
  root = mkdtempSync(join(tmpdir(), 'hmos-pwa-'));
  for (const [id, commit] of [['a', 'aaaaaaa'], ['b', 'bbbbbbb']] as const) {
    // --bypass-lock: another spec file builds in parallel in this same project; each build has its own --outDir.
    try { execSync(`npx vite build --bypass-lock --mode preview --outDir ${join(root, id)}`, { env: { ...process.env, APP_COMMIT: commit }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }); }
    catch (e) { const x = e as { stderr?: string; stdout?: string; status?: number }; throw new Error(`build ${id} failed (exit ${x.status}): ${(x.stderr || x.stdout || '').slice(-1500)}`, { cause: e }); }   // show WHY, not just "Command failed"
  }
  server = createServer((req, res) => {
    const base = join(root, current);
    let p = normalize(decodeURIComponent((req.url ?? '/').split('?')[0])); if (p.endsWith('/')) p += 'index.html';
    const file = join(base, p);
    if (!file.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
});
test.afterAll(() => { server?.close(); });

async function login(page: Page) {
  await page.goto(`${url}#/login`);
  await page.getByLabel('البريد الإلكتروني').fill('u_mh@demo.invalid');
  await page.getByLabel('كلمة المرور').fill('Demo#2026');
  await page.getByRole('button', { name: /^دخول$/ }).click();
  await expect(page).toHaveURL(/#\/app/);
}
const currentCommit = (page: Page) => page.locator('dt:has-text("التزام الكود") + dd').innerText();

test('A → B: downloads, announces once, protects unsaved input, activates without a loop, records the outcome', async ({ page, context }) => {
  await context.addInitScript(() => { try { sessionStorage.setItem('hmos.intro.seen', '1'); } catch { /* ignore */ } });
  current = 'a';
  await login(page);
  await page.goto(`${url}#/app/updates`);
  await expect.poll(() => currentCommit(page), { timeout: 15_000 }).toBe('aaaaaaa');
  await expect(page.getByText('أنت على أحدث إصدار منشور')).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();                                                    // the first visit is not yet controlled; the reload is
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cachesA = await page.evaluate(async () => (await caches.keys()).length);
  expect(cachesA).toBeGreaterThan(0);

  // real data created under A: hide the news section and add a banner draft
  await page.goto(`${url}#/app/site`);
  await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
  await page.locator('li', { hasText: 'آخر الأخبار' }).getByRole('button', { name: /إخفاء/ }).click();
  await page.getByRole('tab', { name: 'البنرات' }).click();
  await page.getByRole('button', { name: /بنر جديد/ }).click();
  await page.getByLabel('النوع').selectOption('text');
  await page.getByLabel('العنوان').fill('بنر أُنشئ قبل التحديث');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('بنر أُنشئ قبل التحديث')).toBeVisible();

  // publish B (the same origin now serves build B); the user types into a form and has not saved
  current = 'b';
  await page.goto(`${url}#/app/cms`);
  await page.getByRole('button', { name: /جديد|إضافة/ }).first().click();
  await page.getByLabel(/العنوان/).first().fill('مسودة لم تُحفظ');
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });

  const banner = page.locator('#pwa-update');
  await expect(banner).toBeVisible({ timeout: 40_000 });
  await expect(banner).toContainText('bbbbbbb');
  await expect(page.locator('#pwa-update')).toHaveCount(1);

  // the draft is protected: declining the confirmation keeps the page and the typed text
  page.once('dialog', (d) => { void d.dismiss(); });
  await banner.getByRole('button', { name: 'تحديث الآن' }).click();
  await expect(banner.getByRole('alert')).toContainText('بياناتك غير المحفوظة');
  await expect(page.getByLabel(/العنوان/).first()).toHaveValue('مسودة لم تُحفظ');

  // accept: new worker takes control and the page reloads into B
  page.once('dialog', (d) => { void d.accept(); });
  const reloaded = page.waitForEvent('framenavigated', { timeout: 30_000 }).catch(() => null);
  await banner.getByRole('button', { name: 'تحديث الآن' }).click();
  await reloaded;
  await page.goto(`${url}#/app/updates`);
  await expect.poll(async () => currentCommit(page), { timeout: 30_000 }).toBe('bbbbbbb');
  await expect(page.getByText('أنت على أحدث إصدار منشور')).toBeVisible();
  await expect(page.locator('#pwa-update')).toHaveCount(0);        // announced once, no second prompt, no loop
  await expect(page.getByText('طُبِّق').first()).toBeVisible();     // the real outcome is in the history
  await expect(page.locator('li', { hasText: 'aaaaaaa → bbbbbbb' }).first()).toBeVisible();
  // session and the data created under A survived the update (no reset, no re-login)
  await page.goto(`${url}#/app/site`);
  await expect(page).toHaveURL(/#\/app\/site/);
  await expect(page.getByText('بنر أُنشئ قبل التحديث')).toBeVisible();
  await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
  await expect(page.locator('li', { hasText: 'آخر الأخبار' }).getByText('مخفي')).toBeVisible();
});
