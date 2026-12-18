import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, ConfirmButton, DemoNotice, Field, Input, Select, Textarea } from '@/ui/kit';
import { ThemeScope } from '@/ui/ThemeScope';
import { fmtDateTime } from '@/ui/format';
import {
  COLOR_KEYS, COLOR_LABELS, DEFAULT_THEME_ID, OFFICIAL_LABELS, activationBlock, officialChanges, FONTS, FONT_LABELS, LOGO_ASSETS, RADII, RADIUS_LABELS, contrastReport, nameOf, shapeErrors, validateTheme,
  type DesignStatus, type DesignTheme, type DesignTokens, type Identity, type ThemeColors,
} from '@/core/design';
import { Gallery, IdentityPreview } from './Gallery';

const STATUS: Record<DesignStatus, string> = { draft: 'مسودة', in_review: 'قيد الاعتماد', approved: 'معتمدة', retired: 'مسحوبة' };
const TONE: Record<DesignStatus, 'gray' | 'amber' | 'green' | 'red'> = { draft: 'gray', in_review: 'amber', approved: 'green', retired: 'red' };

interface Form { id?: string; name: string; notes: string; tokens: DesignTokens; identity: Identity }

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ok = /^#[0-9a-fA-F]{6}$/.test(value);
  return (
    <Field label={label}>{(id) => (
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} — منتقي اللون`} value={ok ? value : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-10 w-12 rounded-lg border border-white/20 bg-transparent p-0.5 shrink-0" />
        <Input id={id} dir="ltr" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!ok} maxLength={7} />
      </div>
    )}</Field>
  );
}

/** Brand Studio: draft, preview, submit, approve, activate and restore visual identities. All values are validated data; nothing here can inject markup or CSS. */
export function BrandStudio() {
  const { db, me, act, run, can } = useApp();
  const [form, setForm] = useState<Form | null>(null);
  const [mode, setMode] = useState<'dark' | 'light'>('dark');
  const [reason, setReason] = useState('');
  const [restoreReason, setRestoreReason] = useState('');
  const [json, setJson] = useState('');
  const activeId = db.designState.activeId;
  const themes = db.designThemes;
  const wasLive = (t: DesignTheme) => t.id === DEFAULT_THEME_ID || db.designState.history.some((h) => h.themeId === t.id);

  const report = useMemo(() => (form && shapeErrors(form.tokens, form.identity).length === 0 ? contrastReport(form.tokens) : []), [form]);
  const problems = useMemo(() => (form ? validateTheme(form.tokens, form.identity) : null), [form]);
  if (!me) return null;

  const base = (db.designThemes.find((t) => t.id === activeId) ?? db.designThemes[0])!;
  const startNew = () => setForm({ name: '', notes: '', tokens: structuredClone(base.tokens), identity: { ...base.identity } });
  const setColor = (m: 'dark' | 'light', k: keyof ThemeColors, v: string) => setForm((f) => f && { ...f, tokens: { ...f.tokens, [m]: { ...f.tokens[m], [k]: v } } });
  const setId = (k: keyof Identity, v: string) => setForm((f) => f && { ...f, identity: { ...f.identity, [k]: v } as Identity });
  const save = () => form && run(() => { const t = act.design.save(form); setForm({ ...form, id: t.id }); }, 'حُفظت المسودة');
  const importJson = () => run(() => {
    const p = JSON.parse(json) as { tokens?: unknown; identity?: unknown };
    const errs = shapeErrors(p.tokens, p.identity); if (errs.length) throw new Error(errs[0]!.message);
    setForm((f) => ({ ...(f ?? { name: 'مستورد', notes: '' }), tokens: p.tokens as DesignTokens, identity: p.identity as Identity }) as Form); setJson('');
  }, 'استُوردت القيم إلى المحرّر (لم تُحفظ بعد)');

  return (
    <div className="grid xl:grid-cols-[22rem,1fr] gap-4">
      <Card as="div">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-black">الهويات والإصدارات</h2>
          {can('design.manage') && <Button variant="ghost" onClick={startNew}><Plus size={16} /> مسودة جديدة</Button>}
        </div>
        <ul className="space-y-2">
          {themes.map((t) => (
            <li key={t.id} className="glass p-3" data-testid={`theme-${t.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div><div className="font-bold text-sm">{t.name}</div><div className="text-xs text-muted">المراجعة {t.rev} · {fmtDateTime(t.updatedAt)}</div></div>
                <div className="flex flex-col items-end gap-1"><Badge tone={TONE[t.status]}>{STATUS[t.status]}</Badge>{t.id === activeId && <Badge tone="gold">مفعّلة الآن</Badge>}</div>
              </div>
              {!t.builtin && t.status !== 'retired' && (() => {
                const changed = officialChanges(t.tokens, t.identity);
                if (changed.length === 0) return null;
                return (
                  <p className="text-xs mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1" data-testid={`official-${t.id}`}>
                    <b>تغيير في الهوية الرسمية:</b> {changed.map((f) => OFFICIAL_LABELS[f]).join('، ')}.{' '}
                    {t.officialApprovedBy ? 'تم الاعتماد المؤسسي الإضافي.' : t.status === 'approved' ? 'بانتظار اعتماد مؤسسي إضافي قبل التفعيل من الأمين العام (اعتماد مستقل عن الاعتماد الفني).' : 'سيحتاج اعتمادًا مؤسسيًا إضافيًا بعد الاعتماد الأول.'}
                  </p>
                );
              })()}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {can('design.approve_official') && t.status === 'approved' && !t.officialApprovedBy && officialChanges(t.tokens, t.identity).length > 0 && (
                  <Button aria-label={`اعتماد مؤسسي لـ ${nameOf(t)}`} onClick={() => run(() => act.design.approveOfficial(t.id), 'سُجّل الاعتماد المؤسسي')}>اعتماد مؤسسي</Button>
                )}
                {can('design.manage') && t.status === 'draft' && <Button variant="ghost" onClick={() => setForm({ id: t.id, name: t.name, notes: t.notes, tokens: structuredClone(t.tokens), identity: { ...t.identity } })}>تحرير</Button>}
                {can('design.manage') && t.status !== 'retired' && t.status !== 'draft' && t.status !== 'in_review' && <Button variant="ghost" aria-label={`مراجعة جديدة من ${nameOf(t)}`} onClick={() => run(() => { const n = act.design.fork(t.id); setForm({ id: n.id, name: n.name, notes: n.notes, tokens: structuredClone(n.tokens), identity: { ...n.identity } }); }, 'أُنشئت مسودة مراجعة جديدة')}>مراجعة جديدة</Button>}
                {can('design.manage') && t.status === 'draft' && <Button variant="ghost" aria-label={`رفع ${nameOf(t)} للاعتماد`} onClick={() => run(() => act.design.submit(t.id), 'رُفعت للاعتماد')}>رفع للاعتماد</Button>}
                {can('design.approve') && t.status === 'in_review' && <>
                  <Button aria-label={`اعتماد ${nameOf(t)}`} onClick={() => run(() => act.design.decide(t.id, true), 'اعتُمدت')}>اعتماد</Button>
                  <Button variant="red" aria-label={`إرجاع ${nameOf(t)}`} onClick={() => run(() => act.design.decide(t.id, false, reason), 'أُعيدت للتعديل')}>إرجاع</Button>
                </>}
                {can('design.approve') && t.status === 'approved' && t.id !== activeId && (activationBlock(t)
                  ? <Button disabled aria-label={`التفعيل غير متاح لـ ${nameOf(t)}`} title={activationBlock(t) ?? ''}>التفعيل غير متاح</Button>
                  : wasLive(t)
                    ? <Button aria-label={`استعادة ${nameOf(t)}`} onClick={() => run(() => act.design.restore(t.id, restoreReason), 'استُعيدت الهوية')}>استعادة</Button>
                    : <Button aria-label={`تفعيل ${nameOf(t)}`} onClick={() => run(() => act.design.activate(t.id), 'فُعّلت الهوية')}>تفعيل</Button>)}
                {can('design.approve') && !t.builtin && t.id !== activeId && t.status !== 'retired' && <ConfirmButton variant="ghost" message="سحب هذه الهوية نهائيًا من الاستخدام؟" onConfirm={() => run(() => act.design.retire(t.id), 'سُحبت')}>سحب</ConfirmButton>}
              </div>
            </li>
          ))}
        </ul>
        {can('design.approve') && <div className="mt-3 grid gap-2 sm:grid-cols-2"><Field label="سبب الإرجاع (عند الإرجاع)">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field><Field label="سبب الاستعادة (إلزامي عند الاستعادة)">{(i) => <Input id={i} value={restoreReason} maxLength={300} onChange={(e) => setRestoreReason(e.target.value)} />}</Field></div>}
        <h3 className="font-black mt-4 mb-1 text-sm">سجل التفعيل</h3>
        {db.designState.history.length === 0 ? <p className="text-xs text-muted">لم تُفعَّل هوية بعد؛ الهوية الأصلية هي الحالية.</p> : (
          <ol className="text-xs space-y-1">{db.designState.history.slice().reverse().map((h, i) => <li key={i} className="flex justify-between gap-2"><span>{themes.find((t) => t.id === h.themeId)?.name ?? h.themeId} — {h.kind === 'activate' ? 'تفعيل' : h.kind === 'restore' ? 'استعادة' : 'إعادة للأصل'}{h.reason ? ` — ${h.reason}` : ''}</span><span className="text-muted">{fmtDateTime(h.at)}</span></li>)}</ol>
        )}
      </Card>

      <div className="space-y-4 min-w-0">
        <DemoNotice>هذه الاستوديو يغيّر المظهر فقط (ألوان، خط، حواف، أسماء ونصوص شاشة الدخول، شعار من قائمة مسموحة). لا يغيّر الصلاحيات ولا البيانات ولا سلوك أي وظيفة. الهويات الجاهزة هنا نماذج صناعية لعرض مسار الاعتماد. الاعتماد داخل المنظومة لا يغني عن أي موافقة رسمية مطلوبة من الجهة صاحبة الهوية.</DemoNotice>
        {!form ? (
          <Card><p className="text-sm text-muted">{can('design.manage') ? 'اختر «مسودة جديدة» أو «تحرير» لمسودة، أو «مراجعة جديدة» لهوية معتمدة.' : 'لديك صلاحية العرض فقط. يمكنك استعراض الهويات في «مختبر التصميم».'}</p></Card>
        ) : (
          <>
            <Card>
              <h2 className="font-black mb-3">{form.id ? 'تحرير المسودة' : 'مسودة جديدة'}</h2>
              <div className="grid md:grid-cols-2 gap-3">
                <Field label="اسم الهوية">{(i) => <Input id={i} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />}</Field>
                <Field label="ملاحظات">{(i) => <Input id={i} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} />}</Field>
              </div>
              <h3 className="font-bold mt-4 mb-2 text-sm">الأسماء والنصوص</h3>
              <div className="grid md:grid-cols-2 gap-3">
                <Field label="اسم الجهة">{(i) => <Input id={i} value={form.identity.orgName} onChange={(e) => setId('orgName', e.target.value)} />}</Field>
                <Field label="اسم الوحدة">{(i) => <Input id={i} value={form.identity.unitName} onChange={(e) => setId('unitName', e.target.value)} />}</Field>
                <Field label="الوصف المختصر">{(i) => <Input id={i} value={form.identity.tagline} onChange={(e) => setId('tagline', e.target.value)} />}</Field>
                <Field label="الشعار (من القائمة المسموحة)">{(i) => <Select id={i} value={form.identity.logo} onChange={(e) => setId('logo', e.target.value)}>{LOGO_ASSETS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Select>}</Field>
                <Field label="عنوان شاشة الدخول">{(i) => <Input id={i} value={form.identity.loginHeadline} onChange={(e) => setId('loginHeadline', e.target.value)} />}</Field>
                <Field label="نص فرعي لشاشة الدخول">{(i) => <Input id={i} value={form.identity.loginSubtitle} onChange={(e) => setId('loginSubtitle', e.target.value)} />}</Field>
              </div>
              <h3 className="font-bold mt-4 mb-2 text-sm">الألوان</h3>
              {(['dark', 'light'] as const).map((m) => (
                <fieldset key={m} className="mb-3"><legend className="text-xs font-bold text-muted mb-1">{m === 'dark' ? 'الوضع الداكن' : 'الوضع الفاتح'}</legend>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{COLOR_KEYS.map((k) => <ColorField key={k} label={`${COLOR_LABELS[k]} (${m === 'dark' ? 'داكن' : 'فاتح'})`} value={form.tokens[m][k]} onChange={(v) => setColor(m, k, v)} />)}</div>
                </fieldset>
              ))}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <ColorField label="لون الهوية الأساسي" value={form.tokens.brand.gold} onChange={(v) => setForm({ ...form, tokens: { ...form.tokens, brand: { ...form.tokens.brand, gold: v } } })} />
                <ColorField label="لون التنبيه" value={form.tokens.brand.red} onChange={(v) => setForm({ ...form, tokens: { ...form.tokens, brand: { ...form.tokens.brand, red: v } } })} />
                <Field label="الخط">{(i) => <Select id={i} value={form.tokens.font} onChange={(e) => setForm({ ...form, tokens: { ...form.tokens, font: e.target.value as DesignTokens['font'] } })}>{FONTS.map((f) => <option key={f} value={f}>{FONT_LABELS[f]}</option>)}</Select>}</Field>
                <Field label="حواف العناصر">{(i) => <Select id={i} value={form.tokens.radius} onChange={(e) => setForm({ ...form, tokens: { ...form.tokens, radius: e.target.value as DesignTokens['radius'] } })}>{RADII.map((r) => <option key={r} value={r}>{RADIUS_LABELS[r]}</option>)}</Select>}</Field>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {can('design.manage') && <Button onClick={save}>حفظ المسودة</Button>}
                <Button variant="ghost" onClick={() => setForm(null)}>إغلاق المحرّر</Button>
              </div>
              {problems && problems.errors.length > 0 && (
                <div role="alert" className="mt-3 text-xs rounded-lg border border-brandred/50 bg-brandred/10 text-red-200 px-3 py-2"><b>لا يمكن رفعها للاعتماد بعد:</b><ul className="list-disc ps-5 mt-1">{problems.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul></div>
              )}
              {problems && problems.errors.length === 0 && <p className="mt-3 text-xs text-emerald-300" role="status">اجتازت فحوص البنية والتباين (WCAG AA). {problems.warnings.map((w) => w.message).join(' · ')}</p>}
              <details className="mt-3"><summary className="cursor-pointer text-xs font-bold">استيراد قيم (JSON) — يُتحقق منها قبل القبول</summary>
                <div className="mt-2"><Field label="JSON للرموز والهوية">{(i) => <Textarea id={i} dir="ltr" rows={5} value={json} onChange={(e) => setJson(e.target.value)} placeholder='{"tokens": {…}, "identity": {…}}' />}</Field><Button variant="ghost" className="mt-2" onClick={importJson}>استيراد إلى المحرّر</Button></div>
              </details>
            </Card>
            <Card>
              <div className="flex items-center justify-between gap-2 mb-2"><h2 className="font-black">معاينة مباشرة (لا تؤثر على الموقع)</h2>
                <div role="group" aria-label="وضع المعاينة" className="flex gap-1"><Button variant={mode === 'dark' ? 'gold' : 'ghost'} aria-pressed={mode === 'dark'} onClick={() => setMode('dark')}>داكن</Button><Button variant={mode === 'light' ? 'gold' : 'ghost'} aria-pressed={mode === 'light'} onClick={() => setMode('light')}>فاتح</Button></div></div>
              {shapeErrors(form.tokens, form.identity).length === 0
                ? <ThemeScope tokens={form.tokens} mode={mode} label="معاينة المسودة"><IdentityPreview identity={form.identity} /><Gallery /></ThemeScope>
                : <p className="text-sm text-muted">صحّح القيم غير الصالحة لتظهر المعاينة.</p>}
              {report.length > 0 && (
                <table className="tbl mt-3"><caption className="sr-only">فحص التباين</caption><thead><tr><th>الزوج</th><th>الوضع</th><th>النسبة</th><th>النتيجة</th></tr></thead>
                  <tbody>{report.map((r, i) => <tr key={i}><td>{r.label}</td><td>{r.mode}</td><td dir="ltr">{r.ratio}:1</td><td>{r.ok ? 'مقبول' : 'غير كافٍ'}</td></tr>)}</tbody></table>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
