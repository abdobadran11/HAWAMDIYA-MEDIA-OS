import { callsFor, type AnalyticsCall, type SessionFlag } from '@/core/analytics';

/** The slice of supabase-js used for counting (fakeable in tests). */
export interface RpcClient { rpc(fn: 'record_analytics', args: { p_metric: string; p_subject: string }): PromiseLike<{ error: { message: string } | null }> }

/**
 * Fire-and-forget page counting. Failures are swallowed on purpose: analytics must never break or slow the site, and no
 * retry queue is kept (a queue would be a log of visits). Preview never installs a client, so it never sends anything.
 */
let client: RpcClient | null = null;
export const setAnalyticsClient = (c: RpcClient | null) => { client = c; };
export function trackNavigation(path: string, session: SessionFlag | null, opts: { doNotTrack?: boolean } = {}): Promise<number> {
  if (!client) return Promise.resolve(0);
  const c = client; const calls: AnalyticsCall[] = callsFor(path, session, opts);
  return Promise.all(calls.map((x) => Promise.resolve(c.rpc('record_analytics', { p_metric: x.metric, p_subject: x.subject })).then((r) => (r.error ? 0 : 1), () => 0))).then((r) => r.reduce<number>((a, b) => a + b, 0));
}
