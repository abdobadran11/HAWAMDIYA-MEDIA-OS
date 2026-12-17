import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, loginAs } from './fixtures';

/** Automated accessibility audit (WCAG 2.1 A/AA). Fails on serious/critical violations in dark and light themes. */
const PUBLIC = ['/', '/#/about', '/#/news', '/#/news/ct_8', '/#/news/ct_9', '/#/documents', '/#/videos', '/#/events', '/#/podcast', '/#/login', '/#/invite/inv_1', '/#/invite/inv_none'];
const APP = ['/#/app', '/#/app/tasks', '/#/app/approvals', '/#/app/calendar', '/#/app/podcast', '/#/app/finance', '/#/app/kb', '/#/app/reports', '/#/app/admin', '/#/app/site', '/#/app/cms'];

async function audit(page: Page, label: string) {
  let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  // FullCalendar's day grid (third-party) names its cells with aria-labelledby; excluded from this one rule's scan only.
  if (label.includes('/calendar')) b = b.exclude('.fc-daygrid-body');
  const r = await b.analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`), label).toEqual([]);
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`إمكانية الوصول — الوضع ${theme}`, () => {
    test.beforeEach(async ({ page }) => { await page.addInitScript((t) => { try { localStorage.setItem('hmos.theme', t); } catch { /* ignore */ } }, theme); });
    test('الصفحات العامة', async ({ page }) => {
      for (const p of PUBLIC) { await page.goto(p); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); await audit(page, `${theme} ${p}`); }
    });
    test('صفحات التطبيق (أمين الإعلام)', async ({ page }) => {
      await loginAs(page, 'u_mh');
      for (const p of APP) { await page.goto(p); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); await audit(page, `${theme} ${p}`); }
    });
    test('الدعوات (أمين الإعلام)', async ({ page }) => {
      await loginAs(page, 'u_mh');
      await page.goto('/#/app/admin'); await page.getByRole('tab', { name: /الدعوات/ }).click(); await page.waitForTimeout(300);
      await audit(page, `${theme} admin invites`);
    });
    test('محرر المحتوى مع المعاينة (أمين الإعلام)', async ({ page }) => {
      await loginAs(page, 'u_mh');
      await page.goto('/#/app/cms'); await page.getByRole('button', { name: /محتوى جديد/ }).click();
      await page.getByRole('button', { name: 'معاينة العرض العام' }).click(); await page.waitForTimeout(300);
      await audit(page, `${theme} cms editor preview`);
    });
    for (const who of ['u_sg', 'u_sb']) {
      test(`لوحة القيادة (${who})`, async ({ page }) => {
        await loginAs(page, who);
        await page.goto('/#/app'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
        await audit(page, `${theme} dashboard ${who}`);
      });
    }
  });
}
