import type { SupabaseClient } from '@supabase/supabase-js';
import type { DB } from './db';
import { mapApprovals, type ApprovalOp } from './approvalSync';
import { SupabaseGateway, type DocChange, type DocClient } from './gateway';

/** The shared backend of the team build: documents through `app_docs`, approvals through their guarded functions. */
export class TeamGateway extends SupabaseGateway {
  /** request ids invented locally → the id the database issued */
  private issued = new Map<string, string>();
  /** the secretariat new work belongs to; someone in both must say which */
  workUnit: string | null = null;
  constructor(private sb: SupabaseClient) { super(sb as unknown as DocClient); }

  async load(): Promise<Partial<DB>> {
    const [docs, r, d, c] = await Promise.all([super.load(), this.all('approval_requests'), this.all('approval_decisions'), this.all('approval_comments')]);
    return { ...docs, approvals: mapApprovals(r, d, c) };
  }
  private async all(table: string) {
    const out: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.sb.from(table).select('*').order('id').range(from, from + 999);
      if (error) throw new Error(`تعذر تحميل الموافقات: ${error.message}`);
      out.push(...(data ?? []));
      if (!data || data.length < 1000) return out;
    }
  }

  async saveApprovals(ops: ApprovalOp[]): Promise<void> {
    const id = (x: string) => this.issued.get(x) ?? x;
    for (const o of ops) {
      let error: { message: string } | null;
      if (o.op === 'withdraw') throw new Error('سحب الطلب غير متاح في النسخة المشتركة بعد');
      if (o.op === 'request') {
        const res = await this.sb.rpc('request_approval', { p_kind: o.kind, p_title: o.title, p_subject_type: o.subjectType, p_subject_id: o.subjectId });
        error = res.error; if (!error) this.issued.set(o.localId, String(res.data));
      } else if (o.op === 'decide') ({ error } = await this.sb.rpc('decide_approval', { p_request: id(o.id), p_decision: o.decision, p_comment: o.comment }));
      else if (o.op === 'resubmit') ({ error } = await this.sb.rpc('resubmit_approval', { p_request: id(o.id) }));
      else if (o.op === 'void') ({ error } = await this.sb.rpc('void_approval_on_change', { p_request: id(o.id), p_reason: o.reason }));
      else ({ error } = await this.sb.from('approval_comments').insert({ request_id: id(o.id), author: (await this.sb.auth.getSession()).data.session?.user.id, body: o.text }));
      if (error) throw new Error(`لم يُقبل إجراء الاعتماد: ${error.message}`);
    }
  }

  save(changes: DocChange[]) {
    return super.save(changes.map((c) => {
      if (c.op === 'delete' || !c.data) return c;
      let text = JSON.stringify(c.data);
      for (const [local, real] of this.issued) text = text.replaceAll(`"${local}"`, `"${real}"`);
      const data = JSON.parse(text) as Record<string, unknown>;
      return { ...c, data: data.unit || !this.workUnit || c.collection === 'site' || c.collection === 'banners' ? data : { ...data, unit: this.workUnit } };
    }));
  }
}
