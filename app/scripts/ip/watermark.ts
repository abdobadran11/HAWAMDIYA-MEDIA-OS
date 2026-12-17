import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { walk } from './util.ts';

/**
 * Forensic marks for SEPARATELY DISTRIBUTED, AUTHORISED copies. Not for the public Preview (one shared site cannot tell visitors apart).
 *
 * A mark carries NO personal data: it is an opaque distribution id (random) and tokens derived from it with HMAC-SHA256 under a secret
 * that stays outside the repository. Who received which id is kept in a separate private registry. A matching mark is evidence to
 * investigate, not proof of who leaked a copy.
 *
 * Layers (each survives different handling; none survives everything):
 *   L1 manifest   - the distribution id inside the signed release manifest            (removed by deleting the manifest)
 *   L2 comment    - a token in a block comment at the end of selected source files      (removed by stripping comments)
 *   L3 dead-code  - the same token as an inert string expression statement              (removed by minifiers / dead-code elimination)
 *   L4 asset      - the token in image metadata (PNG tEXt, JPEG COM) and SVG comment      (removed by re-encoding the asset)
 */
export const TOKEN_RE = /wm:([0-9a-f]{16})/g;
export interface RegistryEntry { distId: string; beneficiary: string; issuedAt: string; buildId: string }
export const newDistributionId = (): string => `dist_${randomBytes(12).toString('hex')}`;

const token = (secret: string, distId: string, slot: number): string => createHmac('sha256', secret).update(`${distId}:${slot}`).digest('hex').slice(0, 16);
const CODE = /\.(tsx?|jsx?|mjs|cjs)$/i;
const crc32 = (buf: Uint8Array): number => { let c, crc = 0xffffffff; for (const byte of buf) { c = (crc ^ byte) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; };
const crcTable = (): ((b: Uint8Array) => number) => crc32;

function pngWithText(bytes: Buffer, text: string): Buffer | null {
  if (bytes.length < 33 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
  const data = Buffer.concat([Buffer.from('wm\0'), Buffer.from(text)]);
  const type = Buffer.from('tEXt');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crcTable()(Buffer.concat([type, data])));
  const at = 8 + 12 + bytes.readUInt32BE(8);                         // right after IHDR
  return Buffer.concat([bytes.subarray(0, at), len, type, data, crc, bytes.subarray(at)]);
}
function jpegWithComment(bytes: Buffer, text: string): Buffer | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const body = Buffer.from(text); const seg = Buffer.alloc(4); seg[0] = 0xff; seg[1] = 0xfe; seg.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([bytes.subarray(0, 2), seg, body, bytes.subarray(2)]);
}

export interface MarkOptions { secret: string; distId: string; codeFiles?: number; assetFiles?: number }
/** Applies layers L2–L4 to an already-copied release directory. Returns what was marked (paths only). */
export function markDirectory(dir: string, o: MarkOptions): { code: string[]; assets: string[] } {
  const files = walk(dir);
  const pick = <T extends { rel: string }>(list: T[], n: number): T[] => [...list].sort((a, b) => createHmac('sha256', o.secret).update(`${o.distId}|${a.rel}`).digest('hex').localeCompare(createHmac('sha256', o.secret).update(`${o.distId}|${b.rel}`).digest('hex'))).slice(0, n);
  const code = pick(files.filter((f) => CODE.test(f.rel)), o.codeFiles ?? 12);
  const assets = pick(files.filter((f) => /\.(png|jpe?g|svg)$/i.test(f.rel)), o.assetFiles ?? 4);
  code.forEach((f, i) => {
    const t = token(o.secret, o.distId, i);
    const src = readFileSync(f.abs, 'utf8');
    writeFileSync(f.abs, `${src.replace(/\s+$/, '')}\n;'wm:${t}';\n/* wm:${t} */\n`);
  });
  assets.forEach((f, i) => {
    const t = `wm:${token(o.secret, o.distId, 100 + i)}`;
    const buf = readFileSync(f.abs);
    let out: Buffer | null = null;
    if (/\.png$/i.test(f.rel)) out = pngWithText(buf, t);
    else if (/\.jpe?g$/i.test(f.rel)) out = jpegWithComment(buf, t);
    else if (/\.svg$/i.test(f.rel)) out = Buffer.from(buf.toString('utf8').replace(/<svg([^>]*)>/i, `<svg$1><!-- ${t} -->`));
    if (out) writeFileSync(f.abs, out);
  });
  return { code: code.map((f) => f.rel), assets: assets.map((f) => f.rel) };
}

export interface TraceCandidate { distId: string; beneficiary: string; layersMatched: string[]; tokensMatched: number; confidence: 'high' | 'medium' | 'low' }
/** Finds which registered distributions a suspect directory carries marks of. Reads files as bytes/text only. */
export function traceDirectory(dir: string, secret: string, registry: RegistryEntry[], manifestDistId?: string): TraceCandidate[] {
  const found = new Map<string, Set<string>>();            // token -> layers where seen
  for (const f of walk(dir)) {
    const text = readFileSync(f.abs).toString('latin1');
    for (const m of text.matchAll(TOKEN_RE)) {
      const layer = CODE.test(f.rel) ? (new RegExp(`'${m[0]}'`).test(text) ? 'L3' : 'L2') : 'L4';
      if (!found.has(m[1])) found.set(m[1], new Set());
      found.get(m[1])!.add(layer);
      if (CODE.test(f.rel) && new RegExp(`/\\* ${m[0]} \\*/`).test(text) && new RegExp(`'${m[0]}'`).test(text)) found.get(m[1])!.add('L2');
    }
  }
  const out: TraceCandidate[] = [];
  for (const r of registry) {
    const layers = new Set<string>(); let tokens = 0;
    for (let slot = 0; slot < 200; slot++) { const hit = found.get(token(secret, r.distId, slot)); if (hit) { tokens++; hit.forEach((l) => layers.add(l)); } }
    if (manifestDistId && manifestDistId === r.distId) layers.add('L1');
    if (!tokens && !layers.size) continue;
    out.push({ distId: r.distId, beneficiary: r.beneficiary, layersMatched: [...layers].sort(), tokensMatched: tokens, confidence: layers.size >= 2 && tokens >= 3 ? 'high' : tokens >= 2 || layers.size >= 2 ? 'medium' : 'low' });
  }
  return out.sort((a, b) => b.tokensMatched - a.tokensMatched);
}
