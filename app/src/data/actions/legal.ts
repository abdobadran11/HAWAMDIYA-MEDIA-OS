import type { ID } from '@/core/types';
import * as legalCore from '@/core/legal';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Legal documents and the consent log. */
export function legalActions({ st }: Kit) {
  /* ───────── legal documents and the consent log ───────── */
  const legalA = {
    /** Create or edit a DRAFT. A material edit of an approved document raises the version, drops the approval and voids earlier consents. */
    save(i: Partial<legalCore.LegalDoc> & Pick<legalCore.LegalDoc, 'kind' | 'title' | 'body'>): legalCore.LegalDoc {
      const me = st.require('legal.manage');
      const cur = i.id ? st.db.legalDocs.find((x) => x.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('الوثيقة غير موجودة');
      if (cur?.demo) throw new Error('الوثيقة التجريبية للعرض فقط ولا تُعدَّل');
      const next = { kind: i.kind, title: i.title.trim(), summary: (i.summary ?? cur?.summary ?? '').trim(), body: i.body.trim() };
      const err = legalCore.validateLegal(next); if (err) throw new Error(err);
      if (!(legalCore.LEGAL_KINDS as readonly string[]).includes(next.kind) || next.kind === 'demo') throw new Error('نوع الوثيقة غير صالح');
      const material = !cur || legalCore.isMaterialLegalEdit(cur, next);
      if (cur && !material) return cur;
      const version = cur ? cur.version + 1 : 1;
      const doc: legalCore.LegalDoc = {
        id: cur?.id ?? newId('lg'), ...next, version, status: 'draft', updatedAt: now(),
        revisions: [...(cur?.revisions ?? []), { at: now(), by: me.id, version, note: cur ? (cur.status === 'approved' ? 'تعديل جوهري لوثيقة معتمدة — إصدار جديد ويلزم اعتماد جديد' : 'تعديل') : 'إنشاء مسودة' }],
      };
      st.commit((d) => ({ ...d, legalDocs: cur ? d.legalDocs.map((x) => (x.id === doc.id ? doc : x)) : [...d.legalDocs, doc] }), { action: 'legal_save', entity: 'legal', entityId: doc.id, detail: `${doc.title} v${doc.version}` });
      return doc;
    },
    submit(id: ID) {
      const me = st.require('legal.manage');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.status !== 'draft') throw new Error('يُرفع للمراجعة مسودة فقط');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: 'in_review', submittedBy: me.id, revisions: [...y.revisions, { at: now(), by: me.id, version: y.version, note: 'رُفعت للاعتماد' }] } : y)) }), { action: 'legal_submit', entity: 'legal', entityId: id, detail: d.title });
    },
    /** Approval belongs to `legal.approve` (no role holds it by default) and never to whoever submitted the text. */
    decide(id: ID, approve: boolean, note = '') {
      const me = st.require('legal.approve');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.status !== 'in_review') throw new Error('الوثيقة ليست قيد المراجعة');
      if (d.submittedBy === me.id) throw new Error('لا يجوز اعتماد وثيقة رفعتَها بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, approvedAt: approve ? now() : undefined, revisions: [...y.revisions, { at: now(), by: me.id, version: y.version, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : y)) }), { action: approve ? 'legal_approve' : 'legal_return', entity: 'legal', entityId: id, detail: `${d.title} v${d.version}` });
    },
    retire(id: ID) {
      st.require('legal.approve');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.demo) throw new Error('الوثيقة التجريبية للعرض فقط');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: 'retired' } : y)) }), { action: 'legal_retire', entity: 'legal', entityId: id, detail: d.title });
    },
    /** Records the CURRENT user's own consent for the CURRENT version of an APPROVED document. Append-only. */
    consent(id: ID, kind: 'accepted' | 'withdrawn' = 'accepted') {
      const me = st.require('legal.view');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (!legalCore.canConsentTo(d)) throw new Error('لا تُسجَّل موافقة على وثيقة غير معتمدة');
      const state = legalCore.consentState(st.db.consents, me.id, d);
      if (state === kind || (kind === 'withdrawn' && state === 'none')) throw new Error(kind === 'accepted' ? 'سبق تسجيل موافقتك على هذا الإصدار' : 'لا توجد موافقة لسحبها');
      const c: legalCore.Consent = { id: newId('cs'), userId: me.id, docId: id, version: d.version, kind, at: now() };
      st.commit((x) => ({ ...x, consents: [...x.consents, c] }), { action: kind === 'accepted' ? 'consent_accept' : 'consent_withdraw', entity: 'legal', entityId: id, detail: `${d.title} v${d.version}` });
    },
  };

  return legalA;
}
