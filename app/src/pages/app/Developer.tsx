import { useEffect, useState } from 'react';
import { Badge, Card, PageHeader, Button } from '@/ui/kit';
import { CURRENT } from '@/app/version';
import { usePwa } from '@/pwa';
import { DB_VERSION } from '@/data/db';
import { buildDemoVault, tamper, verifyChain, type ChainProblem, type DemoEntry } from '@/core/vaultDemo';

/**
 * Developer centre: read-only status of the build, release integrity and IP-protection tooling.
 * It never shows secrets, keys, tokens or administrative controls, and it grants no repository or deployment permission.
 * Everything labelled «محاكاة» is synthetic; the real vault, registry and keys live outside the browser and outside the public repository.
 */
type Tone = 'green' | 'amber' | 'gray' | 'red';
const STATUS: { name: string; tone: Tone; label: string; note: string }[] = [
  { name: 'بصمة الكود', tone: 'green', label: 'مبنية ومختبرة', note: 'أداة خارج المتصفح (scripts/ip)؛ البصمة المرجعية الفعلية محفوظة خارج المستودع' },
  { name: 'كشف النسخ', tone: 'green', label: 'مبنية ومختبرة', note: 'نتائج استرشادية؛ التشابه ليس إثباتًا (انظر COPY-DETECTION)' },
  { name: 'توقيع الإصدارات (Ed25519)', tone: 'amber', label: 'جاهزة — بانتظار مفتاح المالك', note: 'لا إصدار موقَّع قبل إعداد المفتاح؛ التحقق يتم في CI لا في المتصفح' },
  { name: 'العلامات الجنائية', tone: 'green', label: 'مبنية ومختبرة', note: 'للنسخ الموزَّعة منفصلة فقط؛ لا تحدد هوية أحد' },
  { name: 'مخزن الأدلة وسجل التوزيع والوصول', tone: 'green', label: 'مبني ومختبر (خاص)', note: 'يعمل في مجلد خاص خارج أي مستودع؛ لا يوجد في الواجهة ولا بيانات Preview' },
  { name: 'اكتشاف النسخ العامة', tone: 'amber', label: 'مبني — بدون مراقبة دورية مفعَّلة', note: 'مصادر عامة وواجهات رسمية مجانية؛ كل نتيجة تحتاج مراجعة بشرية' },
  { name: 'الانتقال إلى مستودع خاص', tone: 'gray', label: 'خطة — بانتظار التجربة والاعتماد', note: 'لا تغيير في خصوصية المستودع الحالي' },
  { name: 'الترخيص والحقوق', tone: 'amber', label: 'مسودات غير معتمدة', note: 'لا ملكية ولا ترخيص نهائي قبل اعتماد المالك' },
];
const SERVICES: [string, Tone, string][] = [
  ['GitHub Pages (Preview)', 'green', 'هذا البناء نفسه منشور'],
  ['Supabase', 'gray', 'غير موصول: Preview بيانات محلية فقط؛ migrations جاهزة وغير مطبقة'],
  ['البريد / واتساب / Meta Graph / Google Calendar', 'gray', 'غير مفعّلة (تحتاج مصادقة واعتمادًا)'],
  ['Stable', 'gray', 'غير منشورة'],
];

interface Signature { keyId: string; manifest: { version: string; commit: string; builtAt: string; files: unknown[] } }

export default function Developer() {
  const pwa = usePwa();
  const [sig, setSig] = useState<Signature | 'none' | 'loading'>('loading');
  const [vault, setVault] = useState<DemoEntry[]>([]);
  const [tampered, setTampered] = useState(false);
  const [verdict, setVerdict] = useState<{ ok: boolean; problems: ChainProblem[] } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(new URL(`release-manifest.sig.json?t=${Date.now()}`, document.baseURI), { cache: 'no-store' })
      .then(async (r) => { const ct = r.headers.get('content-type') ?? ''; if (!r.ok || !ct.includes('json')) throw new Error('absent'); return (await r.json()) as Signature; })
      .then((j) => { if (live) setSig(j && typeof j.keyId === 'string' && j.manifest ? j : 'none'); })
      .catch(() => { if (live) setSig('none'); });
    void buildDemoVault().then((v) => { if (live) setVault(v); });
    return () => { live = false; };
  }, []);

  const shown = tampered ? tamper(vault, 2) : vault;
  const check = async () => setVerdict(await verifyChain(shown));

  return (
    <>
      <PageHeader title="الإصدار والحماية" subtitle="حالة البناء والإصدار وحماية الملكية الفكرية — قراءة فقط. لا يعرض مفاتيح ولا أسرارًا ولا يمنح أي صلاحية على المستودع أو النشر." />
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h2 className="font-black mb-3">البناء والإصدار</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">الإصدار</dt><dd dir="ltr" className="text-start">{CURRENT.version}</dd>
            <dt className="text-muted">التزام الكود</dt><dd dir="ltr" className="text-start">{CURRENT.appCommit}</dd>
            <dt className="text-muted">القناة</dt><dd><Badge tone={CURRENT.channel === 'preview' ? 'gold' : 'green'}>{CURRENT.channel === 'preview' ? 'Preview' : 'Stable'}</Badge></dd>
            <dt className="text-muted">المنشور فعليًا</dt><dd dir="ltr" className="text-start">{pwa.published ? `${pwa.published.version} · ${pwa.published.appCommit}` : '—'}</dd>
            <dt className="text-muted">التزام النشر (develop)</dt><dd dir="ltr" className="text-start">{pwa.published?.headCommit?.slice(0, 7) ?? '—'}</dd>
            <dt className="text-muted">تاريخ البناء</dt><dd dir="ltr" className="text-start">{pwa.published?.builtAt ?? '—'}</dd>
            <dt className="text-muted">مخطط البيانات المحلية</dt><dd dir="ltr" className="text-start">v{DB_VERSION}</dd>
            <dt className="text-muted">آخر migration في المستودع</dt><dd dir="ltr" className="text-start">0010 (غير مطبقة على أي Supabase)</dd>
          </dl>
          <p className="text-xs text-muted mt-3">نتائج الاختبارات التفصيلية في <code dir="ltr">docs/TEST-REPORT.md</code> ولا تُعرض هنا حتى لا تُعرض أرقام قديمة.</p>
        </Card>

        <Card>
          <h2 className="font-black mb-3">سلامة الإصدار المنشور</h2>
          {sig === 'loading' && <p className="text-sm text-muted">جارٍ الفحص…</p>}
          {sig === 'none' && <><p className="text-sm"><Badge tone="amber">غير موقَّع</Badge> لا يوجد بيان موقَّع مع هذا النشر (لم يُعدّ مفتاح التوقيع بعد).</p><p className="text-xs text-muted mt-2">عند تفعيل التوقيع سيظهر هنا معرّف المفتاح وعدد الملفات؛ التحقق التشفيري يتم في مسار النشر (CI) بمفاتيح موثوقة مثبَّتة خارج الإصدار، وليس في المتصفح.</p></>}
          {sig !== 'none' && sig !== 'loading' && <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"><dt className="text-muted">معرّف المفتاح</dt><dd dir="ltr" className="text-start">{sig.keyId}</dd><dt className="text-muted">الإصدار</dt><dd dir="ltr" className="text-start">{sig.manifest.version}</dd><dt className="text-muted">عدد الملفات</dt><dd>{sig.manifest.files.length}</dd><dt className="text-muted">التحقق</dt><dd><Badge tone="gray">يتم في CI</Badge></dd></dl>}
          <h3 className="font-bold mt-4 mb-2 text-sm">الخدمات</h3>
          <ul className="space-y-1 text-sm">{SERVICES.map(([n, t, d]) => <li key={n} className="flex flex-wrap gap-2 items-center"><Badge tone={t}>{t === 'green' ? 'يعمل' : 'غير مفعّل'}</Badge><span>{n}</span><span className="text-xs text-muted">{d}</span></li>)}</ul>
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="font-black mb-1">مركز حماية الملكية الفكرية</h2>
          <p className="text-xs text-muted mb-3">حالة كل مكوّن كما هي فعلًا. لا تُدّعى جاهزية غير منفَّذة. حدود الحماية: المستودع عام، والبصمات تُثبت الأصل ولا تمنع النسخ؛ والتطابق ليس دليلًا على هوية أحد.</p>
          <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="sr-only">حالة مكونات حماية الملكية الفكرية</caption>
            <thead><tr className="text-start text-muted"><th scope="col" className="text-start p-2">المكوّن</th><th scope="col" className="text-start p-2">الحالة</th><th scope="col" className="text-start p-2">ملاحظة</th></tr></thead>
            <tbody>{STATUS.map((r) => <tr key={r.name} className="border-t border-white/10"><th scope="row" className="text-start p-2 font-bold">{r.name}</th><td className="p-2"><Badge tone={r.tone}>{r.label}</Badge></td><td className="p-2 text-xs text-muted">{r.note}</td></tr>)}</tbody></table></div>
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="font-black mb-1">محاكاة: سلسلة مخزن الأدلة <Badge tone="gold">بيانات صناعية</Badge></h2>
          <p className="text-xs text-muted mb-3">كل إدخال يحمل بصمة الإدخال السابق؛ تعديل أي إدخال قديم يكسر السلسلة. المخزن الحقيقي خارج المتصفح وخارج المستودع العام. هذه الشاشة تعرض الفكرة فقط.</p>
          <div className="flex flex-wrap gap-2 mb-3">
            <Button variant="ghost" onClick={() => void check()}>تحقق من السلسلة</Button>
            <Button variant="ghost" onClick={() => { setTampered((t) => !t); setVerdict(null); }}>{tampered ? 'إلغاء المحاكاة' : 'حاكِ تعديل إدخال قديم'}</Button>
          </div>
          {verdict && <p role="status" className="text-sm mb-2">{verdict.ok ? <Badge tone="green">السلسلة سليمة</Badge> : <Badge tone="red">السلسلة مكسورة</Badge>} {!verdict.ok && <span className="text-xs">عند الإدخالات: {verdict.problems.map((p) => `#${p.seq}`).join('، ')}</span>}</p>}
          <ol className="text-sm space-y-1">{shown.map((e) => <li key={e.seq} className="glass p-2 flex flex-wrap gap-2 items-center"><span className="text-muted" dir="ltr">#{e.seq}</span><Badge tone="gray">{e.type}</Badge><span>{e.subject}</span><span className="text-xs text-muted" dir="ltr">{e.hash.slice(0, 12)}</span></li>)}</ol>
        </Card>
      </div>
    </>
  );
}
