import type { ID } from '@/core/types';
import * as siteCore from '@/core/site';
import { type IntroConfig, validateIntro } from '@/core/site';
import { emptyUnitPage, validateUnitPage, type UnitPage } from '@/core/unitPages';
import { unitName } from '@/core/units';
import { can } from '@/core/roles';
import { parseMediaLink } from '@/core/links';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** The public site: sections, intro, banners and secretariat pages. */
export function siteActions({ st }: Kit) {
  /* ───────── public site management ───────── */
  const siteA = {
    setSection(id: siteCore.HomeSectionId, visible: boolean) {
      const me = st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, sections: cfg.sections.map((x) => (x.id === id ? { ...x, visible } : x)), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_section', entity: 'site', entityId: id, detail: `${visible ? 'إظهار' : 'إخفاء'} ${siteCore.SECTION_LABELS[id]} — ${me.name}` });
    },
    moveSection(id: siteCore.HomeSectionId, dir: -1 | 1) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, sections: siteCore.moveSection(cfg.sections, id, dir), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_section_move', entity: 'site', entityId: id, detail: dir < 0 ? 'أعلى' : 'أسفل' });
    },
    setCounter(key: siteCore.CounterKey, visible: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, counters: cfg.counters.map((x) => (x.key === key ? { ...x, visible } : x)), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_counter', entity: 'site', entityId: key, detail: `${visible ? 'إظهار' : 'إخفاء'} ${siteCore.COUNTER_LABELS[key]}` });
    },
    setIntro(intro: IntroConfig) {
      st.require('site.manage');
      const next = { scene: intro.scene, title: intro.title.trim(), subtitle: intro.subtitle.trim() };
      const err = validateIntro(next); if (err) throw new Error(err);
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, intro: next, version: cfg.version + 1, updatedAt: now() } }), { action: 'site_intro', entity: 'site', entityId: next.scene, detail: next.title });
    },
    savePage(page: UnitPage) {
      const me = st.require('site.manage');
      if (me.units && !me.units.includes(page.id)) throw new Error('هذه صفحة أمانة أخرى');
      const clean = Object.fromEntries(Object.entries(page).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v)) as Partial<UnitPage>;
      const next = { ...emptyUnitPage(page.id), ...clean };
      const err = validateUnitPage(next); if (err) throw new Error(err);
      st.commit((d) => ({ ...d, unitPages: [...d.unitPages.filter((p) => p.id !== next.id), next] }), { action: 'unit_page', entity: 'unit', entityId: next.id, detail: unitName(next.id) });
    },
    setAutoplay(on: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, autoplay: on, version: cfg.version + 1, updatedAt: now() } }), { action: 'site_autoplay', entity: 'site', entityId: 'autoplay', detail: String(on) });
    },
    /** Create or edit a banner. Any edit of an approved banner drops it back to draft: it must be approved again before the public sees it. */
    saveBanner(i: Partial<siteCore.Banner> & Pick<siteCore.Banner, 'kind' | 'title'> & { mediaUrl?: string }): siteCore.Banner {
      const me = st.require('site.manage');
      const cur = i.id ? st.db.site.banners.find((b) => b.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('البنر غير موجود');
      const draft = { text: '', durationMs: 6000, ...cur, ...i } as siteCore.Banner & { mediaUrl?: string };
      const err = siteCore.validateBanner({ kind: draft.kind, title: draft.title, text: draft.text, image: draft.image, durationMs: draft.durationMs, startAt: draft.startAt, endAt: draft.endAt, mediaUrl: i.mediaUrl ?? draft.media?.url });
      if (err) throw new Error(err);
      const mp = draft.kind === 'video' ? parseMediaLink(i.mediaUrl ?? draft.media?.url ?? '') : undefined;
      const b: siteCore.Banner = {
        id: cur?.id ?? newId('bn'), kind: draft.kind, title: draft.title.trim(), text: draft.text.trim(), image: draft.image, media: mp && mp.ok ? mp : undefined, link: draft.link,
        active: draft.active ?? true, startAt: draft.startAt, endAt: draft.endAt, durationMs: draft.durationMs, transition: draft.transition ?? 'fade', showOn: draft.showOn ?? 'all',
        status: 'draft', revisions: [...(cur?.revisions ?? []), { at: now(), by: me.id, note: cur ? (cur.status === 'approved' ? 'تعديل بنر معتمد — يلزم اعتماد جديد' : 'تعديل') : 'إنشاء' }],
      };
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cur ? cfg.banners.map((x) => (x.id === b.id ? b : x)) : [...cfg.banners, b], version: cfg.version + 1, updatedAt: now() } }), { action: 'banner_save', entity: 'banner', entityId: b.id, detail: b.title });
      return b;
    },
    submitBanner(id: ID) {
      const me = st.require('site.manage');
      const b = must(st.db.site.banners.find((x) => x.id === id), 'البنر غير موجود');
      if (b.status !== 'draft') throw new Error('يُرفع للمراجعة بنر في حالة مسودة فقط');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, status: 'in_review', submittedBy: me.id, revisions: [...x.revisions, { at: now(), by: me.id, note: 'رُفع للاعتماد' }] } : x)) } }), { action: 'banner_submit', entity: 'banner', entityId: id, detail: b.title });
      st.notify(st.db.accounts.filter((a) => can(a, 'content.approve') && a.id !== me.id).map((a) => a.id), { category: 'content', title: 'بنر بانتظار الاعتماد', body: b.title, link: '/app/site' });
    },
    /** Approval is independent: needs content.approve and can never be done by the person who submitted it. */
    approveBanner(id: ID, approve = true, note = '') {
      const me = st.require('content.approve');
      const b = must(st.db.site.banners.find((x) => x.id === id), 'البنر غير موجود');
      if (b.status !== 'in_review') throw new Error('البنر ليس قيد المراجعة');
      if (b.submittedBy === me.id) throw new Error('لا يجوز اعتماد بنر رفعته بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, revisions: [...x.revisions, { at: now(), by: me.id, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : x)) } }), { action: approve ? 'banner_approve' : 'banner_return', entity: 'banner', entityId: id, detail: b.title });
    },
    setBannerActive(id: ID, active: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, active } : x)) } }), { action: 'banner_active', entity: 'banner', entityId: id, detail: String(active) });
    },
    moveBanner(id: ID, dir: -1 | 1) {
      st.require('site.manage');
      const cfg = st.db.site; const i = cfg.banners.findIndex((x) => x.id === id); const j = i + dir;
      if (i < 0 || j < 0 || j >= cfg.banners.length) return;
      const banners = [...cfg.banners]; [banners[i], banners[j]] = [banners[j], banners[i]];
      st.commit((d) => ({ ...d, site: { ...cfg, banners } }), { action: 'banner_move', entity: 'banner', entityId: id, detail: dir < 0 ? 'أعلى' : 'أسفل' });
    },
    deleteBanner(id: ID) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.filter((x) => x.id !== id) } }), { action: 'banner_delete', entity: 'banner', entityId: id, detail: id });
    },
  };

  return siteA;
}
