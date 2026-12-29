import { UNITS } from '@/core/units';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { gsap } from 'gsap';
import { Bell, BookOpen, Palette, Calendar, CheckSquare, ClipboardList, Download, Gavel, LayoutDashboard, LogIn, Play, LogOut, Mail, Menu, Mic, Moon, Package, Search, Settings, Sun, Users, Wallet, X, Archive, BarChart3, Newspaper, ShieldCheck, UserCircle, WifiOff, Landmark, Code2, Gauge, LifeBuoy, DatabaseBackup } from 'lucide-react';
import { useApp } from './context';
import { useWorkUnit } from './units';
import type { Permission } from '@/core/roles';
import { ROLE_LABELS } from '@/core/roles';
import { trackNavigation } from '@/data/analyticsClient';
import { publicIdentity } from '@/data/selectors';
import { Effects3dToggle } from '@/ui/depth';

function usePageTransition() {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!ref.current || reduce) return;
    const tween = gsap.fromTo(ref.current, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power2.out', clearProps: 'all' });
    return () => { tween.kill(); };
  }, [pathname]);
  return ref;
}

function ThemeToggle() {
  const { theme, setTheme } = useApp();
  return (
    <button className="btn btn-ghost !min-h-0 !p-2" aria-label={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function PreviewRibbon() {
  const { mode, online } = useApp();
  return (
    <>
      {mode === 'preview' && (
        <div className="demo-ribbon text-center text-xs font-bold py-1.5 px-3 no-print" role="note">
          نسخة تجريبية (Preview) — بيانات صناعية فقط، وغير موصولة بقاعدة الإنتاج
        </div>
      )}
      {!online && <div className="bg-amber-600 text-white text-center text-xs py-1 flex items-center justify-center gap-2 no-print"><WifiOff size={14} /> أنت غير متصل — المحتوى العام المخزَّن فقط متاح</div>}
    </>
  );
}

function InstallButton() {
  const [ev, setEv] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setEv(e as never); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  if (!ev) return null;
  return <button className="btn btn-ghost !min-h-0 !py-1.5 text-xs" onClick={() => { void ev.prompt(); setEv(null); }}><Download size={14} /> تثبيت التطبيق</button>;
}

const PUBLIC_NAV = [
  { to: '/', label: 'الرئيسية', end: true }, ...UNITS.map((u) => ({ to: `/unit/${u.id}`, label: u.name.replace('أمانة ', ''), end: false })),
  { to: '/news', label: 'الأخبار' }, { to: '/events', label: 'الفعاليات' }, { to: '/podcast', label: 'صوت الأمانات' }, { to: '/gallery', label: 'الصور' }, { to: '/videos', label: 'الفيديو' },
];
const FOOTER_NAV = [
  { to: '/about', label: 'عن المنظومة' }, { to: '/privacy', label: 'سياسة الخصوصية' }, { to: '/documents', label: 'المستندات' }, { to: '/calendar', label: 'التقويم' }, { to: '/org', label: 'الهيكل التنظيمي', demo: true }, { to: '/directory', label: 'دليل الأمانات', demo: true }, { to: '/stats', label: 'إحصائيات' }, { to: '/login', label: 'بوابة الفريق' },
];

const SITE_TITLE = 'أمانتا الحوامدية وأبو النمرس | حزب حماة الوطن';

export function PublicLayout() {
  const { me, db, mode } = useApp();
  const ident = publicIdentity(db);
  const [open, setOpen] = useState(false);
  const ref = usePageTransition();
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { const h1 = document.querySelector('main h1')?.textContent; document.title = pathname === '/' || !h1 ? SITE_TITLE : `${h1} | حزب حماة الوطن`; });
  // aggregate, identifier-free counting; a no-op until Stable installs a client (Preview never does). Honors Do-Not-Track.
  useEffect(() => {
    let session: Storage | null = null; try { session = window.sessionStorage; } catch { /* blocked */ }
    void trackNavigation(pathname, session, { doNotTrack: navigator.doNotTrack === '1' });
  }, [pathname]);
  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">تخطي إلى المحتوى</a>
      <PreviewRibbon />
      <header className="app-header sticky top-0 z-40 glass !rounded-none border-x-0 border-t-0">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 shrink-0" aria-label="الصفحة الرئيسية">
            <img src={ident.logoPath} alt={ident.logoAlt} width={40} height={40} className="rounded-full ring-2 ring-gold/60 object-cover" />
            <span className="font-black leading-tight text-sm hidden sm:block">{ident.orgName}<br /><span className="text-gold-300 text-xs font-semibold">{ident.unitName}</span></span>
          </Link>
          <nav aria-label="التنقل الرئيسي" className="hidden xl:flex items-center gap-1 flex-1 justify-center">
            {PUBLIC_NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `px-2.5 py-1.5 rounded-lg text-sm font-semibold ${isActive ? 'bg-gold/20 text-gold-300' : 'hover:bg-white/5'}`}>{n.label}</NavLink>)}
          </nav>
          <div className="flex items-center gap-2 ms-auto">
            <InstallButton />
            <Effects3dToggle />
            <ThemeToggle />
            {me ? <Link className="btn btn-gold" to="/app"><LayoutDashboard size={16} /> لوحتي</Link> : <Link className="btn btn-gold" to="/login"><LogIn size={16} /> دخول</Link>}
            <button className="xl:hidden btn btn-ghost !min-h-0 !p-2" aria-label="القائمة" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
        </div>
        {open && (
          <nav aria-label="القائمة" className="xl:hidden border-t border-gold/20 px-4 py-3 grid grid-cols-2 gap-1">
            {PUBLIC_NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `px-3 py-2 rounded-lg text-sm font-semibold ${isActive ? 'bg-gold/20 text-gold-300' : ''}`}>{n.label}</NavLink>)}
          </nav>
        )}
      </header>
      <main id="main" ref={ref} className="flex-1"><Suspense fallback={<div className="p-8 text-center text-muted" role="status">جارٍ التحميل…</div>}><Outlet /></Suspense></main>
      <footer className="mt-16 border-t border-gold/20 py-8 text-center text-sm text-muted">
        <img src="brand/emblem.jpg" alt="" width={56} height={56} className="rounded-full mx-auto mb-3 ring-2 ring-gold/40" />
        <p className="font-bold text-ink">حزب حماة الوطن — أمانتا الحوامدية وأبو النمرس</p>
        <p className="mt-1">« معاً نحميه .. معاً نبنيه »</p>
        <nav aria-label="روابط إضافية" className="mt-4 flex flex-wrap items-center justify-center gap-4">{FOOTER_NAV.filter((n) => mode === 'preview' || !n.demo).map((n) => <Link key={n.to} className="link" to={n.to}>{n.label}</Link>)}</nav>
        <p className="mt-6 text-xs">فكرة وتطوير: عبدالرحمن إبراهيم بدران، أمين الإعلام</p>
      </footer>
    </div>
  );
}

interface NavItem { to: string; label: string; icon: React.ReactNode; perm?: Permission | Permission[]; previewOnly?: boolean; centralOnly?: boolean }
const MAIN_NAV: NavItem[] = [
  { to: '/app/control', label: 'لوحة المطوّر', icon: <Gauge size={18} />, perm: 'developer.view', centralOnly: true },
  { to: '/app/unit', label: 'لوحة الأمانة', icon: <Landmark size={18} />, perm: 'content.read_drafts' },
  { to: '/app/approvals', label: 'مركز الموافقات', icon: <ShieldCheck size={18} />, perm: ['approvals.view_own', 'approvals.view_all'] },
  { to: '/app/calendar', label: 'التقويم والفعاليات', icon: <Calendar size={18} />, perm: 'calendar.view' },
  { to: '/app/tasks', label: 'المهام والتكليفات', icon: <CheckSquare size={18} />, perm: 'tasks.view_own' },
  { to: '/app/podcast', label: 'بودكاست صوت الأمانات', icon: <Mic size={18} />, perm: 'podcast.view' },
  { to: '/app/admin', label: 'الأعضاء والصلاحيات', icon: <Settings size={18} />, perm: ['accounts.review', 'audit.view'] },
];
const MORE_NAV: NavItem[] = [
  { to: '/app', label: 'لوحة التحكم', icon: <LayoutDashboard size={18} />, previewOnly: true },
  { to: '/app/search', label: 'البحث الشامل', icon: <Search size={18} /> },
  { to: '/app/notifications', label: 'الإشعارات', icon: <Bell size={18} /> },
  { to: '/app/updates', label: 'التحديثات والإصدارات', icon: <Download size={18} /> },
  { to: '/app/demo', label: 'مركز العرض التجريبي', icon: <Play size={18} />, previewOnly: true },
  { to: '/app/support', label: 'الدعم والمساعدة وحالة النظام', icon: <LifeBuoy size={18} />, perm: 'support.view' },
  { to: '/app/backup', label: 'النسخ الاحتياطي والاستعادة', icon: <DatabaseBackup size={18} />, perm: 'backup.view' },
  { to: '/app/legal', label: 'الوثائق القانونية والموافقات', icon: <Gavel size={18} />, perm: 'legal.view' },
  { to: '/app/design', label: 'التصميم والهوية', icon: <Palette size={18} />, perm: 'design.view' },
  { to: '/app/developer', label: 'الإصدار والحماية', icon: <Code2 size={18} />, perm: 'developer.view' },
  { to: '/app/decisions', label: 'القرارات والتوجيهات', icon: <Gavel size={18} />, perm: 'decisions.view' },
  { to: '/app/plans', label: 'الخطط', icon: <ClipboardList size={18} />, perm: 'plans.view' },
  { to: '/app/messages', label: 'المراسلات', icon: <Mail size={18} />, perm: 'messages.view' },
  { to: '/app/cms', label: 'إدارة المحتوى', icon: <Newspaper size={18} />, perm: 'content.read_drafts' },
  { to: '/app/site', label: 'الصفحة الرئيسية والبنرات', icon: <LayoutDashboard size={18} />, perm: ['site.manage', 'content.approve'] },
  { to: '/app/finance', label: 'المصروفات والميزانية', icon: <Wallet size={18} />, perm: ['finance.view', 'finance.view_own'] },
  { to: '/app/gear', label: 'المعدات والعهد', icon: <Package size={18} />, perm: 'gear.view' },
  { to: '/app/archive', label: 'الأرشيف الإعلامي', icon: <Archive size={18} />, perm: 'archive.view' },
  { to: '/app/kb', label: 'الدليل التنظيمي', icon: <BookOpen size={18} />, perm: 'kb.read_internal' },
  { to: '/app/team', label: 'الفريق والتدريب', icon: <Users size={18} />, perm: ['team.view', 'training.view'] },
  { to: '/app/reports', label: 'التقارير', icon: <BarChart3 size={18} />, perm: 'reports.view' },
];
const SHORT_MENU = 3;

/** Screens whose data is not on the shared backend yet: hidden there, so nobody enters work that only their browser would keep. */
const NOT_SHARED = ['/app/decisions', '/app/design', '/app/legal', '/app/support', '/app/help', '/app/status', '/app/developer', '/app/demo'];

export function AppLayout() {
  const { me, db, can, act, run, mode, team, runAsync } = useApp(); const work = useWorkUnit();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = usePageTransition();
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => { if (me) act.notifications.scan(); }, [me, act]);
  if (!me) return team?.starting ? <p role="status" className="min-h-screen grid place-items-center text-muted">جارٍ فتح حسابك…</p> : <Navigate to="/login" replace />;
  const unread = db.notifications.filter((n) => n.userId === me.id && !n.read).length;
  const allowed = (p?: NavItem['perm']) => !p || (Array.isArray(p) ? p.some(can) : can(p));

  const visible = (items: NavItem[]) => items.filter((i) => allowed(i.perm) && (!i.previewOnly || mode === 'preview') && (!i.centralOnly || work.central) && !(team && NOT_SHARED.includes(i.to)));
  const main = visible(MAIN_NAV), more = visible(MORE_NAV);
  const link = (i: NavItem) => (
    <NavLink key={i.to} to={i.to} end={i.to === '/app'} className={({ isActive }) => `flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold ${isActive ? 'bg-gold/20 text-gold-300 shadow-glow' : 'hover:bg-white/5'}`}>
      {i.icon}<span className="flex-1">{i.label}</span>
      {i.to === '/app/notifications' && unread > 0 && <span className="badge bg-brandred text-white">{unread}</span>}
    </NavLink>
  );
  const sidebar = (
    <nav aria-label="القائمة الجانبية">
      {main.map(link)}
      {main.length < SHORT_MENU ? more.map(link) : more.length > 0 && (
        <details key={String(more.some((i) => i.to === pathname))} open={more.some((i) => i.to === pathname)} className="mt-3 border-t border-gold/15 pt-3">
          <summary className="cursor-pointer rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-white/5">المزيد</summary>
          {more.map(link)}
        </details>
      )}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">تخطي إلى المحتوى</a>
      <PreviewRibbon />
      <header className="app-header sticky top-0 z-40 glass !rounded-none border-x-0 border-t-0">
        <div className="px-3 md:px-5 h-16 flex items-center gap-3">
          <button className="lg:hidden btn btn-ghost !min-h-0 !p-2" aria-label="القائمة" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
          <Link to="/" className="flex items-center gap-2" aria-label="منظومة الإعلام — الموقع العام"><img src="brand/emblem.jpg" alt="الشعار" width={36} height={36} className="rounded-full ring-2 ring-gold/60" /><span className="font-black text-sm hidden sm:block">منظومة الإعلام</span></Link>
          <form className="flex-1 max-w-md mx-auto hidden md:block" role="search" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get('q'); nav(`/app/search?q=${encodeURIComponent(String(q ?? ''))}`); }}>
            <label className="sr-only" htmlFor="gq">بحث شامل</label>
            <input id="gq" name="q" className="input" placeholder="بحث شامل في المهام والتقارير والدليل…" />
          </form>
          <div className="flex items-center gap-2 ms-auto">
            <Link to="/app/notifications" className="btn btn-ghost !min-h-0 !p-2 relative" aria-label={`الإشعارات${unread ? ` ${unread} غير مقروء` : ''}`}><Bell size={18} />{unread > 0 && <span className="absolute -top-1 -start-1 badge bg-brandred text-white">{unread}</span>}</Link>
            {mode === 'preview' && (
              <>
                <label className="sr-only" htmlFor="demo-switch">تبديل الحساب التجريبي</label>
                <select id="demo-switch" className="input !min-h-0 !py-1 !w-auto text-xs hidden md:block" value={me.id} onChange={(e) => run(() => act.demo.switchTo(e.target.value), 'تم التبديل')}>
                  {db.accounts.filter((a) => a.email.endsWith('@demo.invalid') && a.status === 'active').map((a) => <option key={a.id} value={a.id}>{a.name.replace('حساب تجريبي — ', '')}</option>)}
                </select>
              </>
            )}
            {team && work.central && <><label className="sr-only" htmlFor="work-unit">الأمانة التي تُضاف إليها الأعمال الجديدة</label>
              <select id="work-unit" className="input !min-h-0 !py-1 !w-auto text-xs" value={work.current} onChange={(e) => work.set(e.target.value)}>{work.options.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></>}
            <ThemeToggle />
            <Link to="/app/profile" aria-label={`حسابي: ${me.name}`} className="btn btn-ghost !min-h-0 !py-1.5 text-xs hidden sm:inline-flex"><UserCircle size={16} />{me.orgTitle || me.name}</Link>
            <button className="btn btn-ghost !min-h-0 !p-2" aria-label="تسجيل الخروج" onClick={() => team ? void runAsync(() => team.signOut()) : run(() => { act.auth.logout(); nav('/login', { replace: true }); })}><LogOut size={18} /></button>
          </div>
        </div>
      </header>
      <div className="flex-1 flex">
        <aside className="hidden lg:block w-64 shrink-0 p-4 border-e border-gold/15 sticky top-16 self-start max-h-[calc(100vh-4rem)] overflow-auto">
          {sidebar}
          <p className="text-[11px] text-muted mt-6 px-3 leading-relaxed">الأدوار: {me.roles.map((r) => ROLE_LABELS[r]).join('، ') || '—'}</p>
          {mode === 'preview' && <p className="text-[11px] text-red-300 mt-2 px-3">Preview: بيانات صناعية</p>}
        </aside>
        {open && <div className="lg:hidden fixed inset-0 z-30 top-16 bg-black/60" onClick={() => setOpen(false)}><aside className="w-72 max-w-[85%] h-full overflow-auto p-4" style={{ background: 'rgb(var(--c-paper))' }} onClick={(e) => e.stopPropagation()}>{sidebar}</aside></div>}
        <main id="main" ref={ref} className="flex-1 min-w-0 p-4 md:p-6 max-w-7xl">{team && NOT_SHARED.some((p) => pathname.startsWith(p))
          ? <div className="glass p-8 text-center"><h1 className="text-xl font-black mb-1">غير متاح في النسخة المشتركة بعد</h1><p className="text-muted text-sm">هذا القسم يعمل في النسخة التجريبية فقط، ولم يُربط بالخادم بعد.</p></div> : <Outlet />}</main>
      </div>
    </div>
  );
}

export function Guard({ perm, children }: { perm?: Permission | Permission[]; children: React.ReactNode }) {
  const { can, me } = useApp();
  if (!me) return null;
  const ok = !perm || (Array.isArray(perm) ? perm.some(can) : can(perm));
  if (!ok) return (
    <div className="glass p-8 text-center"><Landmark className="mx-auto text-gold mb-3" /><h1 className="text-xl font-black mb-1">غير مصرح</h1><p className="text-muted text-sm">لا تملك صلاحية الوصول إلى هذه الصفحة.</p></div>
  );
  return <>{children}</>;
}

