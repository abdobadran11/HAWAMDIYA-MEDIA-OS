/** Build identity injected by Vite (see vite.config.ts). The commit is the last one that touched app code, so docs-only deploys do not look like new versions. */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __APP_MODE__: 'preview' | 'stable';

export interface VersionInfo { version: string; appCommit: string; headCommit?: string; builtAt?: string; channel: 'preview' | 'stable'; /** declared by the published build; never verified in the browser */ signature?: { keyId: string } }

export const CURRENT: VersionInfo = {
  version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-test',
  appCommit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'test',
  channel: typeof __APP_MODE__ === 'string' ? __APP_MODE__ : 'preview',
};

/** Same identity ⇒ nothing to update. Used so a "new version" is only ever announced when the code really differs. */
export function isNewer(published: VersionInfo | null, current: VersionInfo = CURRENT): boolean {
  if (!published) return false;
  if (published.channel !== current.channel) return false;   // Preview and Stable never update each other
  return published.appCommit !== current.appCommit || published.version !== current.version;
}

const sig = (v: unknown): { keyId: string } | undefined => (v && typeof v === 'object' && typeof (v as { keyId?: unknown }).keyId === 'string' && /^[0-9a-f]{8,64}$/i.test((v as { keyId: string }).keyId) ? { keyId: (v as { keyId: string }).keyId } : undefined);

export function parseVersionInfo(raw: unknown): VersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const ok = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v);
  if (!ok(r.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/) || !ok(r.appCommit, /^[0-9a-zA-Z]{3,40}$/) || (r.channel !== 'preview' && r.channel !== 'stable')) return null;
  return { version: r.version as string, appCommit: r.appCommit as string, headCommit: ok(r.headCommit, /^[0-9a-f]{7,40}$/) ? (r.headCommit as string) : undefined, builtAt: typeof r.builtAt === 'string' ? r.builtAt.slice(0, 40) : undefined, channel: r.channel, signature: sig(r.signature) };
}
