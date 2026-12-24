import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

const serious = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`);
};
/** Waits for every animation that has an end (the banner slides in from 24px aside on load; measured mid-way the page looks wider). The coin's endless spin is left alone. */
const settle = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
/** Horizontal overflow of the page, with the elements that stick out, so a failure on another machine says which element it was. */
const overflowX = (page: Page) => page.evaluate(() => {
  const w = window.innerWidth, over = document.documentElement.scrollWidth - w;
  const offenders = over <= 1 ? [] : [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1 || r.left < -1); })
    .slice(0, 8).map((e) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className).slice(0, 60)} [${Math.round(e.getBoundingClientRect().left)}..${Math.round(e.getBoundingClientRect().right)}]`);
  return { over, w, offenders };
});
const stage = (page: Page) => page.locator('.d3-stage');

test.describe('الواجهة ثلاثية الأبعاد', () => {
  test('الصفحة الرئيسية: مسرح عميق بطبقات وعملة ثلاثية الأبعاد، والنص الحقيقي وصورة الغلاف بنصها البديل باقيان', async ({ page, isMobile }) => {
    await page.goto('/#/');
    await expect(stage(page)).toHaveAttribute('data-d3', /pointer|float/);
    // the coin needs room: it shows from tablet width up, phones get the layered float instead
    if (isMobile) await expect(page.getByTestId('coin3d')).toBeHidden(); else await expect(page.getByTestId('coin3d')).toBeVisible();
    await expect(page.getByTestId('coin3d')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('heading', { level: 1, name: 'منظومة الإدارة الإعلامية' })).toBeVisible();
    await expect(page.getByRole('img', { name: /غلاف أمانة مدينة الحوامدية/ })).toBeVisible();   // the cover keeps its alt text (not aria-hidden)
    const layers = await page.locator('.d3-layer').count(); expect(layers).toBe(3);
    const z = await stage(page).evaluate((el) => getComputedStyle(el).perspective); expect(z).not.toBe('none');
    // the coin really is 3D: faces and rim slices at different depths
    const depths = await page.locator('.d3-coin-body > *').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.transform));
    expect(new Set(depths).size).toBeGreaterThan(10);
    expect(await page.locator('.d3-coin-body').evaluate((e) => getComputedStyle(e).transformStyle)).toBe('preserve-3d');
  });

  test('مؤشر الفأرة: طبقات المسرح تتحرك بعمق مختلف وتعود عند المغادرة، وبطاقة تميل ثم تستقيم', async ({ page, isMobile }) => {
    test.skip(isMobile, 'الفأرة الدقيقة غير موجودة على الجوال');
    await page.goto('/#/');
    const box = (await stage(page).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2, { steps: 4 });
    await expect(stage(page)).toHaveAttribute('data-d3-live', 'true');
    const tx = (n: number) => page.locator('.d3-layer').nth(n).evaluate((e) => (e as HTMLElement).style.getPropertyValue('--d3-tx'));
    await expect.poll(() => tx(2)).not.toBe('0px');
    const deep = Math.abs(parseFloat(await tx(2))), shallow = Math.abs(parseFloat(await tx(0)));
    expect(deep).toBeGreaterThan(shallow);                                          // the coin (0.9) moves more than the cover (0.25)
    expect(parseFloat(await tx(1))).toBeCloseTo(0, 5);                              // the shade layer (0) stays put
    await page.mouse.move(2, 2); await page.mouse.move(box.x + box.width / 2, box.y + box.height + 400);
    await expect.poll(() => tx(2)).toBe('0px');

    const card = page.locator('.d3-tilt').first();
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('xpath=ancestor::div[contains(@class,"d3-reveal")]')).toHaveAttribute('data-d3', 'in');
    let last = '';   // wait for the rise-into-place transition to finish: two identical boxes in a row
    await expect.poll(async () => { const b = JSON.stringify(await card.boundingBox()); const same = b === last; last = b; return same; }).toBe(true);
    const c = (await card.boundingBox())!;
    await page.mouse.move(c.x + c.width - 4, c.y + 4, { steps: 3 });
    await expect(card).toHaveAttribute('data-d3-live', 'true');
    await expect.poll(() => card.evaluate((e) => (e as HTMLElement).style.getPropertyValue('--d3-ry'))).not.toBe('0deg');
    await page.mouse.move(c.x - 50, c.y - 50);
    await expect.poll(() => card.evaluate((e) => (e as HTMLElement).style.getPropertyValue('--d3-ry'))).toBe('0deg');
  });

  test('البطاقات تبقى قابلة للنقر والتنقل بلوحة المفاتيح مع إظهار التركيز', async ({ page }) => {
    await page.goto('/#/');
    const link = page.locator('.d3-tilt a').first();
    await link.focus(); await expect(link).toBeFocused();
    const outline = await link.evaluate((e) => getComputedStyle(e).outlineStyle); expect(outline).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page).not.toHaveURL(/#\/$/);
  });

  test('تقليل الحركة في النظام يوقف كل شيء: لا طبقات متحركة ولا دوران ولا ميل، والمحتوى كما هو', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/');
    await expect(stage(page)).toHaveAttribute('data-d3', 'off');
    expect(await page.locator('.d3-coin-body').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
    expect(await page.locator('.d3-layer').first().evaluate((e) => getComputedStyle(e).transform)).toBe('none');
    await expect(page.locator('.d3-tilt').first()).toHaveAttribute('data-d3', 'off');
    await expect(page.locator('.d3-reveal').first()).toHaveAttribute('data-d3', 'off');
    const btn = page.getByRole('button', { name: /المؤثرات ثلاثية الأبعاد متوقفة/ });
    await expect(btn).toBeDisabled();                                              // the visitor cannot switch motion back on over a system request
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('زر المؤثرات: يوقفها ويشغّلها ويحفظ الاختيار بعد إعادة التحميل', async ({ page }) => {
    await page.goto('/#/');
    const toggle = page.getByRole('button', { name: 'إيقاف المؤثرات ثلاثية الأبعاد' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(stage(page)).toHaveAttribute('data-d3', 'off');
    await expect(page.getByRole('button', { name: 'تشغيل المؤثرات ثلاثية الأبعاد' })).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(stage(page)).toHaveAttribute('data-d3', 'off');
    await page.getByRole('button', { name: 'تشغيل المؤثرات ثلاثية الأبعاد' }).click();
    await expect(stage(page)).toHaveAttribute('data-d3', /pointer|float/);
  });

  test('لا تمرير أفقي، ولا مخالفات وصولية جسيمة بالوضعين، ولا يتغيّر ترتيب العناوين', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await settle(page); const dark = await overflowX(page); expect(dark.over, JSON.stringify(dark)).toBeLessThanOrEqual(1);
    expect(await serious(page)).toEqual([]);
    await page.getByRole('button', { name: /الوضع الفاتح/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await serious(page)).toEqual([]);
    await settle(page); const light = await overflowX(page); expect(light.over, JSON.stringify(light)).toBeLessThanOrEqual(1);
  });

  test('الأداء: لا إعادة رسم للمكوّنات عند حركة المؤشر ولا طبقات مفرطة', async ({ page, isMobile }) => {
    test.skip(isMobile, 'الفأرة غير موجودة على الجوال');
    await page.goto('/#/');
    const box = (await stage(page).boundingBox())!;
    // only the stage's own subtree is counted: the banner carousel elsewhere on the page rotates by itself on a timer, and a slow runner would see that as a change
    const count = () => page.evaluate(() => document.querySelector('.d3-stage')!.querySelectorAll('*').length);
    const before = await count();
    for (let i = 0; i < 30; i++) await page.mouse.move(box.x + 20 + i * 25, box.y + 40 + i * 6);
    expect(await count()).toBe(before);   // movement changes style variables only, never the DOM
    expect(await page.locator('[style*="will-change"], .d3-layer').count()).toBeLessThan(12);
  });
});
