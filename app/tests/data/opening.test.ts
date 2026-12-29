import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithLimit } from '@/data/team';
import { ensureStorage } from '@/storageFallback';

describe('opening the site on a bad connection', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const silent = () => vi.fn((_: unknown, init?: RequestInit) => new Promise<Response>((_ok, fail) => { init?.signal?.addEventListener('abort', () => fail(new Error('aborted'))); }));

  it('gives up a read that never answers', async () => {
    vi.useFakeTimers(); vi.stubGlobal('fetch', silent());
    const outcome = expect(fetchWithLimit('https://db.example/rest')).rejects.toThrow('aborted');
    await vi.advanceTimersByTimeAsync(15_000); await outcome;
  });
  it('never cuts a write short', () => {
    const server = silent(); vi.stubGlobal('fetch', server); void fetchWithLimit('https://db.example/rest', { method: 'POST' });
    expect(server.mock.calls[0]![1]?.signal).toBeUndefined();
  });
  it('still obeys the caller who cancels', async () => {
    vi.stubGlobal('fetch', silent()); const caller = new AbortController();
    const outcome = expect(fetchWithLimit('https://db.example/rest', { signal: caller.signal })).rejects.toThrow('aborted'); caller.abort(); await outcome;
  });
  it('replaces storage only when the browser refuses it', () => {
    const refusing = Object.defineProperty({ sessionStorage: 'kept' }, 'localStorage', { get() { throw new Error('denied'); }, configurable: true }) as unknown as Window;
    ensureStorage(refusing); refusing.localStorage.setItem('a', '1');
    expect(refusing.localStorage.getItem('a')).toBe('1'); expect(refusing.sessionStorage).toBe('kept');
  });
});
