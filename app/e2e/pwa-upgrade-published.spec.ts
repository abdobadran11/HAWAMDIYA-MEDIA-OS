import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';

/**
 * Upgrade from a build that was REALLY published to Preview (git ref PUBLISHED_REF, built from its own sources in a
 * separate worktree, with its own local-data schema v6) to the current build (newer schema), on one origin, without
 * clearing caches. Proves the new worker activates, the session survives, and data created under the old release
 * (banner draft, hidden section) is migrated, not reset. If the ref cannot be obtained (shallow clone, no network), the test is skipped and says why.
 */
const PUBLISHED_REF = '2c4123c';   // develop commit that was live on Preview after PR #19 (version.json headCommit 2c4123c)
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
let root = '', current = 'a', server: Server, url = '', commitA = '', commitB = '', skipReason = '';
const sh = (cmd: string, cwd?: string, env?: NodeJS.ProcessEnv) => execSync(cmd, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

test.describe.configure({ mode: 'serial', timeout: 240_000 });
// eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring form
test.beforeAll(async ({}, info) => {
  if (info.project.name !== 'desktop') { skipReason = 'service-worker upgrade is browser logic; one project is enough'; return; }
  try { sh(`git cat-file -e ${PUBLISHED_REF}^{commit}`); } catch {
    try { sh(`git fetch --depth=1 origin ${PUBLISHED_REF}`); sh(`git cat-file -e ${PUBLISHED_REF}^{commit}`); } catch { skipReason = `commit ${PUBLISHED_REF} is not available in this checkout`; return; }
  }
  root = mkdtempSync(join(tmpdir(), 'hmos-pwa-pub-'));
  const wt = join(root, 'wt');
  sh(`git worktree add --detach ${wt} ${PUBLISHED_REF}`);
  symlinkSync(resolve('node_modules'), join(wt, 'app', 'node_modules'), 'dir');
  sh(`npx vite build --bypass-lock --mode preview --outDir ${join(root, 'a')}`, join(wt, 'app'));
  sh(`npx vite build --bypass-lock --mode preview --outDir ${join(root, 'b')}`, resolve('.'));
  sh(`git worktree remove --force ${wt}`);
  commitA = (JSON.parse(readFileSync(join(root, 'a', 'version.json'), 'utf8')) as { appCommit: string }).appCommit;
  commitB = (JSON.parse(readFileSync(join(root, 'b', 'version.json'), 'utf8')) as { appCommit: string }).appCommit;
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

const currentCommit = (page: Page) => page.locator('dt:has-text("التزام الكود") + dd').innerText();

test('published release → current build: new worker activates; session, banner draft and hidden section survive the local-data migration (v6 → current)', async ({ page, context }) => {
  test.skip(!!skipReason, skipReason);
  expect(commitA).not.toBe(commitB);
  await context.addInitScript(() => { try { sessionStorage.setItem('hmos.intro.seen', '1'); } catch { /* ignore */ } });
  current = 'a';
  await page.goto(`${url}#/login`);
  await page.getByLabel('البريد الإلكتروني').fill('u_mh@demo.invalid');
  await page.getByLabel('كلمة المرور').fill('Demo#2026');
  await page.getByRole('button', { name: /^دخول$/ }).click();
  await expect(page).toHaveURL(/#\/app/);
  await page.goto(`${url}#/app/updates`);
  await expect.poll(() => currentCommit(page), { timeout: 15_000 }).toBe(commitA);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^hmos\.preview\.db\.v\d+$/.test(k)))).toEqual(['hmos.preview.db.v6']);

  await page.goto(`${url}#/app/site`);
  await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
  await page.locator('li', { hasText: 'آخر الأخبار' }).getByRole('button', { name: /إخفاء/ }).click();
  await page.getByRole('tab', { name: 'البنرات' }).click();
  await page.getByRole('button', { name: /بنر جديد/ }).click();
  await page.getByLabel('النوع').selectOption('text');
  await page.getByLabel('العنوان').fill('بنر من الإصدار المنشور');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('بنر من الإصدار المنشور')).toBeVisible();

  current = 'b';                                                   // the same origin now serves the current build
  await page.goto(`${url}#/app/updates`);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  const banner = page.locator('#pwa-update');
  await expect(banner).toBeVisible({ timeout: 40_000 });
  await expect(banner).toContainText(commitB);
  page.once('dialog', (d) => { void d.accept(); });
  const reloaded = page.waitForEvent('framenavigated', { timeout: 30_000 }).catch(() => null);
  await banner.getByRole('button', { name: 'تحديث الآن' }).click();
  await reloaded;
  await page.goto(`${url}#/app/updates`);
  await expect.poll(async () => currentCommit(page), { timeout: 30_000 }).toBe(commitB);
  await expect(page.locator('#pwa-update')).toHaveCount(0);

  // data migrated v6 → v7 (not reset): same session, the old banner and the hidden section are still there
  await page.goto(`${url}#/app/site`);
  await expect(page).toHaveURL(/#\/app\/site/);
  await expect(page.getByText('بنر من الإصدار المنشور')).toBeVisible();
  await page.getByRole('tab', { name: 'أقسام الرئيسية' }).click();
  await expect(page.locator('li', { hasText: 'آخر الأخبار' }).getByText('مخفي')).toBeVisible();
  // the first save after the upgrade writes the new snapshot (verified), and only then is the old v6 one dropped
  await page.locator('li', { hasText: 'آخر الأخبار' }).getByRole('button', { name: /إظهار/ }).click();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => /^hmos\.preview\.db\.v\d+$/.test(k)))).toHaveLength(1);
  const [key] = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^hmos\.preview\.db\.v\d+$/.test(k)));
  expect(Number(key.split('.v')[1])).toBeGreaterThan(6);                       // the old v6 snapshot is gone, a newer one was written
  await page.goto(`${url}#/app/admin`);
  await expect(page.getByRole('tab', { name: 'الدعوات' })).toBeVisible();   // a feature that exists only in the new build
});
