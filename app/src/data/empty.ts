import type { DB } from './db';
import { buildSeed } from './seed';
import { defaultSiteConfig } from '@/core/site';

/** The shared backend starts from nothing: no synthetic person, document, figure or password may appear as if it were real. Only the official identity is kept. */
export function emptyDb(now: Date): DB {
  const seed = buildSeed(now); const out = { ...seed } as Record<string, unknown>;
  for (const [k, v] of Object.entries(seed)) if (Array.isArray(v)) out[k] = [];
  return { ...(out as unknown as DB), passwords: {}, site: defaultSiteConfig(now.toISOString()), designThemes: seed.designThemes.filter((t) => t.builtin), designState: { activeId: seed.designThemes.find((t) => t.builtin)!.id, history: [] } };
}
