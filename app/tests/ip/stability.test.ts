// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fingerprintProject } from '../../scripts/ip/fingerprint.ts';
import { compare } from '../../scripts/ip/similarity.ts';

const FP = pathToFileURL(resolve('scripts/ip/fingerprint.ts')).href;
/** Fingerprint `target` in a fresh process, after reading `before` first. */
const run = (before: string) => execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { fingerprintCode } from ${JSON.stringify(FP)};
  const b = (s) => new TextEncoder().encode(s);
  fingerprintCode('before.ts', b(process.argv[1]));
  const f = fingerprintCode('target.ts', b('export function total(xs: number[]) { let sum = 0; for (const x of xs) { if (x > 0) sum += x; else sum -= 1; } return sum ? { sum, n: xs.length } : null; }'));
  process.stdout.write(JSON.stringify([f.shingles, f.units]));`, before], { encoding: 'utf8' });

describe('a fingerprint depends on the file only', () => {
  it('is the same in another process and whatever was read before it (a stored fingerprint stays comparable)', () => {
    const a = run('const a = 1;'); const b = run('class Z { static { try { throw new Error(`x${1}`); } catch { while (true) break; } } }');
    expect(JSON.parse(a)[0].length).toBeGreaterThan(5); expect(b).toBe(a);
  });
  it('fingerprints of different schemas are refused, not silently scored as unrelated', () => { const p = fingerprintProject(resolve('src/core'), 'x'); expect(() => compare({ ...p, schema: 1 }, p)).toThrow(/different schemas/); });
});
