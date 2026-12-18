import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, loginAs } from './fixtures';

const goStudio = async (page: Page) => { await page.goto('/#/app/design'); await page.getByRole('tab', { name: 'استوديو الهوية' }).click(); };
const logout = async (page: Page) => { await page.getByRole('button', { name: 'تسجيل الخروج' }).click(); await expect(page).toHaveURL(/#\/login/); };
const cssVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const rowOf = (page: Page, id: string) => page.getByTestId(`theme-${id}`);

test.describe('الهوية البصرية: مسودة ← اعتماد ← تفعيل ← استعادة', () => {
  test('المصمم يعدّ مسودة ويرفعها، وأمين الإعلام يعتمدها ويفعّلها فتتغير الألوان وتبقى بعد إعادة التحميل، ثم تُستعاد الهوية الأصلية', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await goStudio(page);
    const originalAccent = await cssVar(page, '--c-accent');
    expect(originalAccent).toBe('230 203 110');
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('هوية أزرق للاختبار');
    await page.getByLabel('لون الروابط والتمييز (داكن)', { exact: true }).fill('#9CC3FF');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const row = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية أزرق للاختبار' });
    await expect(row).toContainText('مسودة');
    // editing a draft does not touch the live page
    expect(await cssVar(page, '--c-accent')).toBe(originalAccent);
    await row.getByRole('button', { name: /رفع .* للاعتماد/ }).click();
    await expect(row).toContainText('قيد الاعتماد');
    // the designer holds no approval permission
    await expect(page.getByRole('button', { name: /^اعتماد/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^تفعيل/ })).toHaveCount(0);
    await logout(page);

    await loginAs(page, 'u_mh');
    await goStudio(page);
    const mine = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية أزرق للاختبار' });
    await mine.getByRole('button', { name: /^اعتماد/ }).click();
    await expect(mine).toContainText('معتمدة');
    await mine.getByRole('button', { name: /^تفعيل/ }).click();
    await expect(mine).toContainText('مفعّلة الآن');
    await expect.poll(() => cssVar(page, '--c-accent')).toBe('156 195 255');

    await page.reload();
    await expect.poll(() => cssVar(page, '--c-accent')).toBe('156 195 255'); // the choice survives a reload (stored with the app data)

    await goStudio(page);
    await rowOf(page, 'dsn_default').getByRole('button', { name: /^استعادة/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'سبب الاستعادة مطلوب' })).toBeVisible();   // a reason is mandatory
    await expect(rowOf(page, 'dsn_default')).not.toContainText('مفعّلة الآن');
    await page.getByLabel('سبب الاستعادة (إلزامي عند الاستعادة)').fill('تجربة الرجوع للأصل');
    await rowOf(page, 'dsn_default').getByRole('button', { name: /^استعادة/ }).click();
    await expect(rowOf(page, 'dsn_default')).toContainText('مفعّلة الآن');
    await expect.poll(() => cssVar(page, '--c-accent')).toBe(originalAccent);
    await expect(page.getByText('إعادة للأصل — تجربة الرجوع للأصل')).toBeVisible();
  });

  test('أمين الإعلام لا يعتمد هوية رفعها بنفسه', async ({ page }) => {
    await loginAs(page, 'u_mh');
    await goStudio(page);
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('هوية ذاتية');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const mine = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية ذاتية' });
    await mine.getByRole('button', { name: /رفع .* للاعتماد/ }).click();
    await mine.getByRole('button', { name: /^اعتماد/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'بنفسك' })).toBeVisible();
    await expect(mine).toContainText('قيد الاعتماد');
  });

  test('تباين غير كافٍ: تظهر الأسباب ولا يمكن الرفع للاعتماد', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await goStudio(page);
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('تباين ضعيف');
    await page.getByLabel('النص الأساسي (داكن)', { exact: true }).fill('#0A0F35');
    await expect(page.getByRole('alert')).toContainText('لا يمكن رفعها للاعتماد');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const row = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'تباين ضعيف' });
    await row.getByRole('button', { name: /رفع .* للاعتماد/ }).click();
    await expect(page.getByRole('status').filter({ hasText: '4.5' })).toBeVisible();
    await expect(row).toContainText('مسودة');
  });

  test('قيم خبيثة ترفضها الواجهة: لون بصيغة CSS ونص فيه وسوم', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await goStudio(page);
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('خبيثة');
    await page.getByLabel('لون الهوية الأساسي', { exact: true }).fill('#fff;}body{display:none');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'غير صالح' })).toBeVisible();
    await page.getByLabel('لون الهوية الأساسي', { exact: true }).fill('#D4AF37');
    await page.getByLabel('اسم الجهة').fill('<img src=x onerror=alert(1)>');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'وسوم' })).toBeVisible();
    expect(await page.locator('#hm-design-vars').count()).toBe(0);
    await page.getByText('استيراد قيم (JSON)').click();
    await page.getByLabel('JSON للرموز والهوية').fill('{"tokens":{"dark":{},"light":{},"brand":{},"font":"x","radius":"y"},"identity":{}}');
    await page.getByRole('button', { name: 'استيراد إلى المحرّر' }).click();
    await expect(page.getByRole('status').filter({ hasText: /غير|مفقودة/ })).toBeVisible();
  });

  test('الصلاحيات: العضو لا يرى القسم ولا يفتحه', async ({ page }) => {
    await loginAs(page, 'u_cw');
    await expect(page.getByRole('navigation', { name: 'القائمة الجانبية' }).getByRole('link', { name: 'التصميم والهوية' })).toHaveCount(0);
    await page.goto('/#/app/design');
    await expect(page.getByText('غير مصرح')).toBeVisible();
  });

  test('الأمين العام يطّلع فقط: لا إنشاء ولا اعتماد ولا تفعيل', async ({ page }) => {
    await loginAs(page, 'u_sg');
    await goStudio(page);
    await expect(page.getByRole('button', { name: 'مسودة جديدة' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^اعتماد/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^تفعيل/ })).toHaveCount(0);
    await expect(rowOf(page, 'dsn_default')).toBeVisible();
  });

  test('نائب أمين الإعلام يعتمد هوية أعدّها المصمم ويفعّلها، ولا يعتمد ما أعدّه بنفسه', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await goStudio(page);
    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('هوية من المصمم');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const d = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية من المصمم' });
    await d.getByRole('button', { name: /رفع .* للاعتماد/ }).click();
    await logout(page);

    await loginAs(page, 'u_dp');
    await goStudio(page);
    const theirs = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية من المصمم' });
    await theirs.getByRole('button', { name: /^اعتماد/ }).click();
    await expect(theirs).toContainText('معتمدة');
    await theirs.getByRole('button', { name: /^تفعيل/ }).click();
    await expect(theirs).toContainText('مفعّلة الآن');

    await page.getByRole('button', { name: 'مسودة جديدة' }).click();
    await page.getByLabel('اسم الهوية').fill('هوية النائب');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    const own = page.locator('[data-testid^="theme-dsn_"]').filter({ hasText: 'هوية النائب' });
    await own.getByRole('button', { name: /رفع .* للاعتماد/ }).click();
    await own.getByRole('button', { name: /^اعتماد/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'بنفسك' })).toBeVisible();
    await expect(own).toContainText('قيد الاعتماد');
  });

  test('تغيير الهوية الرسمية: الاعتماد العادي لا يكفي والتفعيل ممنوع', async ({ page }) => {
    await loginAs(page, 'u_dp');
    await goStudio(page);
    const royal = rowOf(page, 'dsn_demo_royal');
    await expect(page.getByTestId('official-dsn_demo_royal')).toBeVisible();
    await royal.getByRole('button', { name: /^اعتماد/ }).first().click();
    await expect(royal).toContainText('معتمدة');
    await expect(royal.getByRole('button', { name: 'التفعيل غير متاح' })).toBeDisabled();
    await expect(royal.getByRole('button', { name: /^تفعيل/ })).toHaveCount(0);
    expect(await cssVar(page, '--hm-g500')).toBe('');
    // the deputy holds design.approve, which is not the institutional approval
    await expect(page.getByRole('button', { name: /اعتماد مؤسسي/ })).toHaveCount(0);
  });

  test('الدورة الكاملة للهوية الرسمية: اعتماد فني (النائب) ← اعتماد مؤسسي (الأمين العام) ← تفعيل (أمين الإعلام) ← استعادة بسبب', async ({ page }) => {
    await loginAs(page, 'u_dp');
    await goStudio(page);
    await rowOf(page, 'dsn_demo_royal').getByRole('button', { name: /^اعتماد/ }).first().click();
    await expect(rowOf(page, 'dsn_demo_royal')).toContainText('معتمدة');
    await logout(page);

    await loginAs(page, 'u_sg');
    await goStudio(page);
    // the Secretary General sees everything, creates and activates nothing
    await expect(page.getByRole('button', { name: 'مسودة جديدة' })).toHaveCount(0);
    await expect(rowOf(page, 'dsn_demo_royal').getByRole('button', { name: /^تفعيل|^التفعيل/ })).toHaveCount(0);
    await rowOf(page, 'dsn_demo_royal').getByRole('button', { name: /اعتماد مؤسسي/ }).click();
    await expect(page.getByTestId('official-dsn_demo_royal')).toContainText('تم الاعتماد المؤسسي');
    await logout(page);

    await loginAs(page, 'u_mh');
    await goStudio(page);
    await rowOf(page, 'dsn_demo_royal').getByRole('button', { name: /^تفعيل/ }).click();
    await expect(rowOf(page, 'dsn_demo_royal')).toContainText('مفعّلة الآن');
    await expect.poll(() => cssVar(page, '--hm-g500')).toBe('224 178 60');
    await page.getByLabel('سبب الاستعادة (إلزامي عند الاستعادة)').fill('اعتراض على اللون');
    await rowOf(page, 'dsn_default').getByRole('button', { name: /^استعادة/ }).click();
    await expect(rowOf(page, 'dsn_default')).toContainText('مفعّلة الآن');
    await expect(page.getByText('إعادة للأصل — اعتراض على اللون')).toBeVisible();
    await expect.poll(() => cssVar(page, '--hm-g500')).toBe('');
  });

  test('الأمين العام لا يستطيع الاعتماد المؤسسي قبل الاعتماد الفني، ولا يرى زر التفعيل', async ({ page }) => {
    await loginAs(page, 'u_sg');
    await goStudio(page);
    await expect(page.getByTestId('official-dsn_demo_royal')).toContainText('سيحتاج اعتمادًا مؤسسيًا');
    await expect(page.getByRole('button', { name: /اعتماد مؤسسي/ })).toHaveCount(0);
  });
});

test.describe('مختبر التصميم والتوافق مع الجوال', () => {
  test('المعاينة بعرض الهاتف والمقارنة بين هويتين لا تغيّران الصفحة الحية', async ({ page }) => {
    await loginAs(page, 'u_ds');
    await page.goto('/#/app/design');
    await page.getByRole('tab', { name: 'مختبر التصميم' }).click();
    await page.getByLabel('الجهاز').selectOption('phone');
    await page.getByLabel('مقارنة مع (ب)').selectOption({ label: 'أخضر وذهبي (نموذج للعرض) — المراجعة 1' });
    const scopes = page.getByTestId('theme-scope');
    await expect(scopes).toHaveCount(2);
    const w = await scopes.first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    expect(w).toBeLessThanOrEqual(375);
    // the green sample really renders with its own colours inside the scope, while the page itself stays on the default
    expect(await scopes.nth(1).evaluate((el) => getComputedStyle(el).getPropertyValue('--hm-g500').trim())).toBe('212 175 55');
    expect(await scopes.nth(1).evaluate((el) => getComputedStyle(el).getPropertyValue('--c-paper').trim())).not.toBe('');
    expect(await cssVar(page, '--hm-g500')).toBe('');
    await expect(page.getByRole('table', { name: 'نسب التباين لكل هوية' }).getByText('غير كافٍ')).toHaveCount(0);
  });

  test('الشاشات الثلاث بلا تمرير أفقي على الجوال', async ({ page }) => {
    await loginAs(page, 'u_ds');
    for (const tab of ['نظام التصميم', 'استوديو الهوية', 'مختبر التصميم']) {
      await page.goto('/#/app/design');
      await page.getByRole('tab', { name: tab }).click();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, tab).toBeLessThanOrEqual(1);
    }
  });

  test('إمكانية الوصول: كل الهويات الصالحة في الوضعين داخل المختبر', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/design');
    await page.getByRole('tab', { name: 'مختبر التصميم' }).click();
    const options = await page.getByLabel('الهوية (أ)').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    for (const id of options) for (const mode of ['داكن', 'فاتح']) {
      await page.getByLabel('الهوية (أ)').selectOption(id);
      await page.getByRole('group', { name: 'الوضع' }).getByRole('button', { name: mode }).click();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const r = await new AxeBuilder({ page }).include('[data-testid="theme-scope"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${id}/${mode}: ${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    }
  });
});

test.describe('الوضع الفاتح: نصوص الشارات والمؤشرات مقروءة', () => {
  test('نسبة التباين لكل نبرة شارة ≥ 4.5 على سطح البطاقة الأبيض', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('hmos.theme', 'light'); } catch { /* ignore */ } });
    await loginAs(page, 'u_mh');
    await page.goto('/#/app/design');
    await expect(page.getByRole('heading', { name: 'المكونات بالهوية الحالية' })).toBeVisible();
    const ratios = await page.evaluate(() => {
      const lum = (c: string) => { const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map((v) => { const s = (v ?? 0) / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
      const white = 'rgb(255, 255, 255)';
      return [...document.querySelectorAll<HTMLElement>('main .badge')].map((el) => ({ text: el.textContent ?? '', ratio: Math.round(ratio(getComputedStyle(el).color, white) * 100) / 100 }));
    });
    expect(ratios.length).toBeGreaterThan(5);
    for (const r of ratios) expect(r.ratio, r.text).toBeGreaterThanOrEqual(4.5);
  });
});
