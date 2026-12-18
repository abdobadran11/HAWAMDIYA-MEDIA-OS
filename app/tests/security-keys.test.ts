import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The service-role key must never reach the browser: not in the sources the bundle is built from, not in the built files, not as a VITE_ variable. */
const walk = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) { const p = join(dir, n); const s = statSync(p); if (s.isDirectory()) walk(p, out); else if (/\.(ts|tsx|js|mjs|css|html|json|webmanifest|map)$/.test(n)) out.push(p); }
  return out;
};
const FORBIDDEN: [string, RegExp][] = [
  ['a JWT (service_role and anon keys are JWTs)', /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/],
  ['a Supabase secret key', /sb_secret_[A-Za-z0-9_-]{8,}/],
  ['the service-role variable name', /SUPABASE_SERVICE_ROLE|SERVICE_ROLE_KEY/i],
  ['a service_role client', /service_role/],
  ['a VITE_ variable naming a secret', /VITE_[A-Z_]*(SERVICE|SECRET|PRIVATE)[A-Z_]*/],
];
const scan = (files: string[]) => files.flatMap((f) => { const txt = readFileSync(f, 'utf8'); return FORBIDDEN.filter(([, re]) => re.test(txt)).map(([why]) => `${f}: ${why}`); });

describe('service-role key protection', () => {
  it('no source file that is bundled mentions or contains a service-role key', () => {
    expect(scan(walk(resolve(process.cwd(), 'src')))).toEqual([]);
  });
  it('no environment file with real values is committed beside the app', () => {
    for (const n of ['.env', '.env.local', '.env.production']) expect(existsSync(resolve(process.cwd(), n)), n).toBe(false);
  });
  it('the built bundle (when present) contains none of it either', () => {
    const dist = resolve(process.cwd(), 'dist');
    if (!existsSync(dist)) return;   // not built in this run; CI runs scripts/check-deploy-bundle.sh on the real build
    expect(scan(walk(dist))).toEqual([]);
  });
});
