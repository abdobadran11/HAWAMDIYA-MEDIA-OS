import { describe, expect, it } from 'vitest';
import { makeActions } from '@/data/actions';
import { Store } from '@/data/store';

const mk = () => { const st = new Store({ now: new Date('2026-12-17T10:00:00Z') }); return { st, act: makeActions(st) }; };

describe('demo centre (Preview only)', () => {
  it('switches between active demo accounts without a password, and records it in the audit log', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_sg');
    expect(st.me?.id).toBe('u_sg');
    act.demo.switchTo('u_mh');
    expect(st.me?.id).toBe('u_mh');
    expect(st.db.audit.filter((a) => a.action === 'demo_switch')).toHaveLength(2);
  });
  it('refuses pending/suspended and unknown accounts', () => {
    const { act } = mk();
    expect(() => act.demo.switchTo('u_pending')).toThrow(/غير نشط/);
    expect(() => act.demo.switchTo('u_susp')).toThrow(/غير نشط/);
    expect(() => act.demo.switchTo('nobody')).toThrow(/غير موجود/);
  });
  it('refuses any account that is not a synthetic demo account', () => {
    const { st, act } = mk();
    st.commit((d) => ({ ...d, accounts: [...d.accounts, { ...d.accounts[0], id: 'real1', email: 'someone@example.com', status: 'active' }] }));
    expect(() => act.demo.switchTo('real1')).toThrow(/ليس حسابًا تجريبيًا/);
  });
  it('switching never grants permissions: the switched account has exactly its own', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_tr');
    expect(() => st.require('finance.manage')).toThrow(/غير مصرح/);
  });
  it('reset restores the seed and signs out', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const before = st.db.tasks.length;
    st.commit((d) => ({ ...d, tasks: [] }));
    act.demo.reset();
    expect(st.db.tasks).toHaveLength(before);
    expect(st.me).toBeNull();
  });
});
