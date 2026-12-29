import { beforeEach, describe, expect, it } from 'vitest';
import { googleAddress, takeGoogleAnswer } from '@/data/googleReturn';

const start = async () => new URL(await googleAddress('id-1', `${location.origin}/app/index.html`)).searchParams;
const back = (hash: string) => history.replaceState(null, '', `/app/${hash}`);
describe('return from Google', () => {
  beforeEach(() => { sessionStorage.clear(); back(''); });
  it('asks for a signed token to be sent to the site root, with a hashed nonce and a fresh state each time', async () => {
    const a = await start(); const b = await start();
    expect([a.get('client_id'), a.get('response_type'), a.get('redirect_uri')]).toEqual(['id-1', 'id_token', `${location.origin}/app/`]);
    expect(a.get('state')).not.toBe(b.get('state')); expect(b.get('nonce')).toMatch(/^[0-9a-f]{64}$/); expect(sessionStorage.getItem('hmos.google')).not.toContain(b.get('nonce')!);
  });
  it('takes the answer once and removes the token from the address', async () => {
    const q = await start(); back(`#state=${q.get('state')}&id_token=t`);
    expect(takeGoogleAnswer()).toMatchObject({ token: 't', nonce: expect.stringMatching(/^[0-9a-f]{64}$/) }); expect(location.hash).toBe(''); expect(takeGoogleAnswer()).toBeNull();
  });
  it('refuses another state, an answer nobody asked for, and a refusal', async () => {
    await start(); back('#state=other&id_token=t'); expect(takeGoogleAnswer()).toEqual({ token: null });
    back('#state=x&id_token=t'); expect(takeGoogleAnswer()).toEqual({ token: null }); expect(location.hash).toBe('');
    const q = await start(); back(`#error=access_denied&state=${q.get('state')}`); expect(takeGoogleAnswer()).toEqual({ token: null });
  });
  it('leaves ordinary pages and the trip through the server alone', async () => {
    back('#/news/id_token'); expect(takeGoogleAnswer()).toBeNull(); expect(location.hash).toBe('#/news/id_token');
    sessionStorage.setItem('hmos.google', '1'); expect(takeGoogleAnswer()).toBeNull(); expect(sessionStorage.getItem('hmos.google')).toBe('1');
    await start(); expect(takeGoogleAnswer()).toBeNull(); expect(sessionStorage.getItem('hmos.google')).toBeNull();
  });
});
