import type { ID } from '@/core/types';
import * as dsn from '@/core/design';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Visual identity: themes are data, approved revisions are immutable, activation and restore are recorded. */
export function designActions({ st }: Kit) {

  const designA = {
    /** Create a draft, or edit an existing DRAFT in place. Only structurally valid data is stored (contrast is checked at submission). */
    save(i: { id?: ID; name: string; tokens: dsn.DesignTokens; identity: dsn.Identity; notes?: string }): dsn.DesignTheme {
      const me = st.require('design.manage');
      const cur = i.id ? st.db.designThemes.find((x) => x.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('الهوية غير موجودة');
      if (cur && cur.status !== 'draft') throw new Error('لا يُعدَّل إلا المسودة؛ أنشئ مراجعة جديدة من الهوية المعتمدة');
      const name = i.name.trim();
      if (!name || name.length > 80 || /<|>/.test(name)) throw new Error('اسم الهوية مطلوب (حتى 80 حرفًا وبلا وسوم)');
      const notes = (i.notes ?? '').trim();
      if (notes.length > 500 || /<[a-z!/][^>]*>|javascript:/i.test(notes)) throw new Error('الملاحظات أطول من المسموح أو تحوي وسومًا');
      const bad = dsn.shapeErrors(i.tokens, i.identity); if (bad.length) throw new Error(bad[0]!.message);
      const tokens = dsn.canonical(i.tokens), identity = { ...i.identity };
      const t: dsn.DesignTheme = cur
        ? { ...cur, name, tokens, identity, notes, updatedAt: now(), contributors: [...new Set([...dsn.contributorsOf(cur), me.id])], revisions: [...cur.revisions, { at: now(), by: me.id, note: 'تعديل المسودة' }] }
        : { id: newId('dsn'), name, rev: 1, status: 'draft', tokens, identity, notes, createdBy: me.id, contributors: [me.id], updatedAt: now(), revisions: [{ at: now(), by: me.id, note: 'إنشاء مسودة' }] };
      st.commit((d) => ({ ...d, designThemes: cur ? d.designThemes.map((x) => (x.id === t.id ? t : x)) : [...d.designThemes, t] }), { action: 'design_save', entity: 'design', entityId: t.id, detail: dsn.nameOf(t) });
      return t;
    },
    /** A new draft that starts from any existing revision (the original is never touched, so it stays restorable). */
    fork(id: ID): dsn.DesignTheme {
      const me = st.require('design.manage');
      const p = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (p.status === 'retired') throw new Error('لا يُبنى على هوية مسحوبة');
      const lineageMax = Math.max(...st.db.designThemes.filter((x) => x.name === p.name).map((x) => x.rev));
      const t: dsn.DesignTheme = { id: newId('dsn'), name: p.name, rev: lineageMax + 1, parentId: p.id, status: 'draft', tokens: p.tokens, identity: p.identity, notes: p.notes, createdBy: me.id, contributors: [me.id], updatedAt: now(), revisions: [{ at: now(), by: me.id, note: `مراجعة جديدة مبنية على المراجعة ${p.rev}` }] };
      st.commit((d) => ({ ...d, designThemes: [...d.designThemes, t] }), { action: 'design_fork', entity: 'design', entityId: t.id, detail: dsn.nameOf(t) });
      return t;
    },
    submit(id: ID) {
      const me = st.require('design.manage');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'draft') throw new Error('يُرفع للاعتماد مسودة فقط');
      const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن الرفع: ${v.errors[0]!.message}`);
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: 'in_review', submittedBy: me.id, contributors: [...new Set([...dsn.contributorsOf(x), me.id])], updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: 'رُفعت للاعتماد' }] } : x)) }), { action: 'design_submit', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /** Approval is never by the person who wrote or submitted the theme. */
    decide(id: ID, approve: boolean, note = '') {
      const me = st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'in_review') throw new Error('الهوية ليست قيد المراجعة');
      if (dsn.contributorsOf(t).includes(me.id)) throw new Error('لا يجوز اعتماد هوية أعددتَها أو عدّلتَها أو رفعتَها بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      if (approve) { const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن الاعتماد: ${v.errors[0]!.message}`); }
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, approvedAt: approve ? now() : undefined, updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : x)) }), { action: approve ? 'design_approve' : 'design_return', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /** Make an APPROVED theme the live one. Nothing but `designState` changes: tasks, content, accounts and settings are untouched. */
    activate(id: ID) {
      const me = st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      const block = dsn.activationBlock(t); if (block) throw new Error(block);
      if (st.db.designState.activeId === id) throw new Error('هذه الهوية مفعّلة بالفعل');
      const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن التفعيل: ${v.errors[0]!.message}`);
      st.commit((d) => ({ ...d, designState: { activeId: id, history: [...d.designState.history, { themeId: id, at: now(), by: me.id, kind: 'activate' }] } }), { action: 'design_activate', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /**
     * Go back to the built-in default or to a revision that was live before. Same checks as activation (so it cannot skip an approval); the only
     * unconditional target is the original. The reason is mandatory and is recorded with who and when.
     */
    restore(id: ID, reason: string) {
      const me = st.require('design.approve');
      const why = (reason ?? '').trim();
      if (!why) throw new Error('سبب الاستعادة مطلوب');
      if (why.length > 300 || /<[a-z!/][^>]*>|javascript:/i.test(why)) throw new Error('سبب الاستعادة أطول من المسموح أو يحوي وسومًا');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (!dsn.isUsable(t)) throw new Error('لا تُستعاد إلا هوية معتمدة');
      const block = dsn.activationBlock(t); if (block) throw new Error(block);
      if (id !== dsn.DEFAULT_THEME_ID && !st.db.designState.history.some((h) => h.themeId === id)) throw new Error('لم تكن هذه الهوية مفعّلة سابقًا');
      if (st.db.designState.activeId === id) throw new Error('هذه الهوية مفعّلة بالفعل');
      st.commit((d) => ({ ...d, designState: { activeId: id, history: [...d.designState.history, { themeId: id, at: now(), by: me.id, kind: id === dsn.DEFAULT_THEME_ID ? 'reset' : 'restore', reason: why }] } }), { action: 'design_restore', entity: 'design', entityId: id, detail: `${dsn.nameOf(t)} — ${why}` });
    },
    /**
     * The extra institutional approval for a theme that changes the OFFICIAL identity. It is not implied by `design.approve`, it must come from
     * someone who took no part in the theme and is not its design approver, and it is recorded with actor and time. Restoring the original never needs it.
     */
    approveOfficial(id: ID, note = '') {
      const me = st.require('design.approve_official');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'approved') throw new Error('يُطلب الاعتماد المؤسسي بعد الاعتماد الأول فقط');
      const changed = dsn.officialChanges(t.tokens, t.identity);
      if (changed.length === 0) throw new Error('لا تغيير في الهوية الرسمية؛ لا حاجة لاعتماد مؤسسي');
      if (t.officialApprovedBy) throw new Error('سبق الاعتماد المؤسسي');
      if (dsn.contributorsOf(t).includes(me.id) || t.approvedBy === me.id) throw new Error('لا يجوز الاعتماد المؤسسي ممن شارك في الهوية أو اعتمدها');
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, officialApprovedBy: me.id, officialApprovedAt: now(), updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: `اعتماد مؤسسي (${changed.map((f) => dsn.OFFICIAL_LABELS[f]).join('، ')})${note.trim() ? `: ${note.trim()}` : ''}` }] } : x)) }), { action: 'design_approve_official', entity: 'design', entityId: id, detail: `${dsn.nameOf(t)} — ${changed.join(', ')}` });
    },
    retire(id: ID) {
      st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.builtin) throw new Error('الهوية الأصلية لا تُسحب');
      if (st.db.designState.activeId === id) throw new Error('لا تُسحب هوية مفعّلة؛ فعّل غيرها أولًا');
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: 'retired', updatedAt: now() } : x)) }), { action: 'design_retire', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
  };

  return designA;
}
