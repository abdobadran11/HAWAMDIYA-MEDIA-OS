import { useApp } from '@/app/context';
import { Card } from '@/ui/kit';
import { COLOR_KEYS, COLOR_LABELS, FONT_LABELS, FONT_STACKS, RADIUS_LABELS, RADIUS_REM, contrast, resolveActive } from '@/core/design';
import { Gallery } from './Gallery';

/** What a theme may and may not control. Kept next to the catalogue so reviewers see the boundary. */
const CONTROLS = ['ألوان الوضعين الفاتح والداكن', 'لون الهوية الأساسي ولون التنبيه', 'الخط (من قائمة مغلقة)', 'استدارة حواف العناصر', 'اسم الجهة والوحدة والوصف', 'الشعار (من ملفات الهوية المرفقة فقط)', 'عنوان شاشة الدخول ونصها الفرعي'];
const NEVER = ['الصلاحيات والأدوار', 'قاعدة البيانات والمسارات', 'سلوك الأزرار والنماذج والاعتمادات', 'أي كود أو CSS أو HTML يكتبه المستخدم', 'روابط خارجية للشعارات أو الخطوط'];
const COMPONENTS = [
  ['الزر', '.btn + btn-gold / btn-ghost / btn-red', 'Button في ui/kit'], ['البطاقة', '.glass', 'Card'], ['الشارة', '.badge', 'Badge'], ['الحقل', '.input / .label', 'Input, Select, Textarea, Field'],
  ['الجدول', '.tbl', '—'], ['مؤشر', '.glass + gold-text', 'Stat'], ['التبويبات', 'Tabs', 'Tabs'], ['النافذة', 'Modal', 'Modal'], ['الرابط', '.link', '—'],
] as const;

export function DesignSystem() {
  const { db } = useApp();
  const act = resolveActive(db.designThemes, db.designState);
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="font-black mb-1">الرموز التصميمية للهوية المفعّلة</h2>
        <p className="text-xs text-muted mb-3">كل لون في الواجهة يُقرأ من متغيّر CSS معرَّف هنا؛ لا ألوان مكتوبة داخل الصفحات. {act.fellBack && 'تعذّر قراءة الهوية المفعّلة فعُرضت الهوية الأصلية.'}</p>
        <div className="overflow-x-auto"><table className="tbl"><caption className="sr-only">رموز الألوان</caption><thead><tr><th>الرمز</th><th>الدور</th><th>داكن</th><th>فاتح</th><th>تباين مع الخلفية (داكن / فاتح)</th></tr></thead>
          <tbody>{COLOR_KEYS.map((k) => (
            <tr key={k}><td dir="ltr"><code>--c-{k}</code></td><td>{COLOR_LABELS[k]}</td>
              <td><span className="inline-block w-4 h-4 rounded align-middle me-1 border border-white/30" style={{ background: act.tokens.dark[k] }} aria-hidden="true" /><span dir="ltr">{act.tokens.dark[k]}</span></td>
              <td><span className="inline-block w-4 h-4 rounded align-middle me-1 border border-white/30" style={{ background: act.tokens.light[k] }} aria-hidden="true" /><span dir="ltr">{act.tokens.light[k]}</span></td>
              <td dir="ltr">{contrast(act.tokens.dark[k], act.tokens.dark.paper).toFixed(2)} / {contrast(act.tokens.light[k], act.tokens.light.paper).toFixed(2)}</td></tr>
          ))}
          <tr><td dir="ltr"><code>--hm-g500</code></td><td>لون الهوية الأساسي</td><td colSpan={2} dir="ltr">{act.tokens.brand.gold}</td><td>—</td></tr>
          <tr><td dir="ltr"><code>--hm-red</code></td><td>لون التنبيه</td><td colSpan={2} dir="ltr">{act.tokens.brand.red}</td><td>—</td></tr></tbody></table></div>
        <p className="text-sm mt-3">الخط: <b style={{ fontFamily: FONT_STACKS[act.tokens.font] }}>{FONT_LABELS[act.tokens.font]}</b> · الحواف: {RADIUS_LABELS[act.tokens.radius]} ({RADIUS_REM[act.tokens.radius][0]}rem للعناصر، {RADIUS_REM[act.tokens.radius][1]}rem للبطاقات)</p>
      </Card>
      <div className="grid md:grid-cols-2 gap-4">
        <Card as="div"><h2 className="font-black mb-2">ما يتحكم به التصميم</h2><ul className="list-disc ps-5 text-sm space-y-1">{CONTROLS.map((c) => <li key={c}>{c}</li>)}</ul></Card>
        <Card as="div"><h2 className="font-black mb-2">ما لا يتحكم به أبدًا</h2><ul className="list-disc ps-5 text-sm space-y-1">{NEVER.map((c) => <li key={c}>{c}</li>)}</ul></Card>
      </div>
      <Card>
        <h2 className="font-black mb-2">فهرس المكونات</h2>
        <div className="overflow-x-auto"><table className="tbl"><caption className="sr-only">المكونات</caption><thead><tr><th>المكوّن</th><th>الصنف</th><th>المكوّن البرمجي</th></tr></thead><tbody>{COMPONENTS.map((c) => <tr key={c[0]}><td>{c[0]}</td><td dir="ltr">{c[1]}</td><td dir="ltr">{c[2]}</td></tr>)}</tbody></table></div>
      </Card>
      <Card as="div"><h2 className="font-black mb-1">المكونات بالهوية الحالية</h2><Gallery /></Card>
    </div>
  );
}
