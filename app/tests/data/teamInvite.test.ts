import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Team } from '@/data/team';
import { setPublicRemote } from '@/data/publicRemote';
import { publicCounterValues } from '@/data/selectors';

const ID = '00000000-0000-4000-8000-000000000001', INV = '00000000-0000-4000-8000-0000000000aa';
/** Just enough of the server: one account, and an answer to accept_invitation. */
function server(status: string, answer: { data?: unknown; error?: { message: string } | null }) {
  const rpc = vi.fn(async (fn: string, _args?: unknown) => (fn === 'accept_invitation' ? { data: null, error: null, ...answer } : { data: null, error: null })); const signOut = vi.fn(async () => ({ error: null }));
  const rows: Record<string, unknown[]> = { users: [{ id: ID, name: 'عضو', status, requested_unit: 'hawamdiya' }], user_roles: [{ user_id: ID, role_key: 'content_writer' }], unit_members: [{ user_id: ID, unit_id: 'hawamdiya' }] };
  const from = (t: string) => { const page = Promise.resolve({ data: rows[t] ?? [], error: null }); const chain: Record<string, unknown> = { then: page.then.bind(page) }; for (const k of ['select', 'order', 'range']) chain[k] = () => chain; return chain; };
  const auth = { getSession: async () => ({ data: { session: { user: { id: ID, email: 'x@demo.invalid' } } } }), signOut };
  return { team: new Team({ rpc, from, auth } as unknown as SupabaseClient), rpc, signOut };
}
beforeEach(() => sessionStorage.clear());

describe('invitation link', () => {
  it('is used once, right after signing in', async () => {
    const { team, rpc } = server('active', { data: 'active' }); team.holdInvite(INV); expect((await team.restore())!.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('accept_invitation', { p_id: INV }); expect(sessionStorage.length).toBe(0); await team.restore(); expect(rpc.mock.calls.filter((c) => c[0] === 'accept_invitation')).toHaveLength(1);
  });
  it.each([['awaiting_review', null, 'يفعّل المسؤول'], ['expired', null, 'انتهت مدة الدعوة'], [null, 'invitation not available', 'ليست لهذا البريد'], [null, 'confirm your e-mail first', 'أكّد بريدك']])('someone it did not open for is told why (%s %s)', async (data, message, said) => {
    const { team, signOut } = server('pending', { data, error: message ? { message } : null }); team.holdInvite(INV); expect(await team.restore()).toMatchObject({ ok: false, error: expect.stringContaining(said) }); expect(signOut).toHaveBeenCalled();
  });
  it('survives a lost connection', async () => { const { team } = server('pending', { error: { message: 'Failed to fetch' } }); team.holdInvite(INV); await team.restore(); expect(sessionStorage.length).toBe(1); });
  it('an active member who opens a used link simply signs in', async () => { const { team } = server('active', { error: { message: 'invitation not available' } }); team.holdInvite(INV); expect((await team.restore())!.ok).toBe(true); });
});

describe('public counters of the shared version', () => {
  it('shows only chosen counters that are really counted', () => {
    setPublicRemote({ content: [], calendar: [], episodes: [], units: [], banners: [], site: [{ sections: ['counters'], counters: ['visits', 'online', 'visitors', 'members', 'made-up'], autoplay: true }], counters: [{ visits: '41', page_views: '90', content_views: '7', members: 2 }] });
    expect(publicCounterValues({}).map((c) => [c.key, c.value, c.synthetic])).toEqual([['visits', 41, false], ['members', 2, false]]); setPublicRemote(null); expect(publicCounterValues({})).toEqual([]);
  });
});
