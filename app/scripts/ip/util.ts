import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** JSON with sorted keys and no insignificant whitespace: the exact byte string that gets hashed and signed. */
export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'test-results', 'playwright-report', 'dev-dist', '.tmp']);
export interface WalkOptions { maxBytes?: number; skipFile?: (rel: string) => boolean }
export interface ReleaseEntry { rel: string; abs: string; bytes: number; unsafe: boolean }
/** Every entry of a release directory, nothing skipped (hidden dirs, source maps, big files): a release must be inspected whole. Symlinks and special files are flagged unsafe, never followed. */
export function walkRelease(root: string, skipFile: (rel: string) => boolean = () => false): ReleaseEntry[] {
  const out: ReleaseEntry[] = [];
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name); const rel = relative(root, abs).split(sep).join('/');
      if (e.isDirectory()) { visit(abs); continue; }
      if (skipFile(rel)) continue;
      const isFile = e.isFile();
      out.push({ rel, abs, bytes: isFile ? statSync(abs).size : 0, unsafe: !isFile });
    }
  };
  visit(root);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}
/** Files below `root` (posix-style relative paths, sorted). Never follows symlinks and never reads files above `maxBytes`. */
export function walk(root: string, opts: WalkOptions = {}): { rel: string; abs: string; bytes: number }[] {
  const out: { rel: string; abs: string; bytes: number }[] = [];
  const maxBytes = opts.maxBytes ?? 4_000_000;
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) visit(abs); continue; }
      if (!e.isFile()) continue;
      const rel = relative(root, abs).split(sep).join('/');
      const bytes = statSync(abs).size;
      if (bytes > maxBytes || e.name.endsWith('.map') || opts.skipFile?.(rel)) continue;
      out.push({ rel, abs, bytes });
    }
  };
  visit(root);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}
export const readBytes = (abs: string): Uint8Array => new Uint8Array(readFileSync(abs));
