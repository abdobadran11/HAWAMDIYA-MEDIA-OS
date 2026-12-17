import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify } from 'node:crypto';
import { sha256, walkRelease, readBytes, canonicalize } from './util.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Release manifest + standard digital signature (Ed25519 over the canonical JSON of the manifest, via Node's crypto / OpenSSL).
 * No custom cryptography. The PRIVATE key never lives in a repository: it is read from a path or an environment variable
 * at signing time only. The manifest is public by design (it contains hashes, not secrets).
 */
export const MANIFEST_NAME = 'release-manifest.json';
export const SIGNATURE_NAME = 'release-manifest.sig.json';
const EXCLUDED = new Set([MANIFEST_NAME, SIGNATURE_NAME]);

export interface ManifestFile { path: string; size: number; sha256: string }
export interface Manifest {
  schema: 1; projectId: string; buildId: string; version: string; commit: string; builtAt: string;
  compat: { dbVersion: number; latestMigration: string | null };
  files: ManifestFile[];
}
export interface SignedBundle { manifest: Manifest; alg: 'Ed25519'; keyId: string; signature: string }
export interface TrustedKey { keyId: string; publicKeyPem: string; status: 'active' | 'retired' | 'revoked'; notBefore?: string; notAfter?: string }

export const keyIdOf = (publicKeyPem: string): string => createHash('sha256').update(createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16);

export function generateKeyPair(): { privateKeyPem: string; publicKeyPem: string; keyId: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return { privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), publicKeyPem, keyId: keyIdOf(publicKeyPem) };
}

export function buildManifest(dir: string, meta: Omit<Manifest, 'schema' | 'files'>): Manifest {
  const entries = walkRelease(dir, (rel) => EXCLUDED.has(rel));
  const bad = entries.find((e) => e.unsafe);
  if (bad) throw new Error(`release contains a non-regular entry (symlink or special file): ${bad.rel}`);
  const files = entries.map((f) => ({ path: f.rel, size: f.bytes, sha256: sha256(readBytes(f.abs)) }));
  return { schema: 1, ...meta, files };
}

export function signManifest(manifest: Manifest, privateKeyPem: string): SignedBundle {
  const key = createPrivateKey(privateKeyPem);
  const keyId = keyIdOf(createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString());
  return { manifest, alg: 'Ed25519', keyId, signature: edSign(null, Buffer.from(canonicalize(manifest)), key).toString('base64') };
}

export type Problem =
  | 'malformed_bundle' | 'unknown_key' | 'revoked_key' | 'key_not_valid_at_build_time' | 'signature_invalid'
  | 'file_modified' | 'file_missing' | 'file_unlisted' | 'unsafe_entry' | 'key_not_pinned' | 'wrong_project' | 'version_too_old';
export interface VerifyResult { ok: boolean; signed: boolean; problems: { type: Problem; path?: string }[] }
/** `pinnedKeyIds`: key ids obtained OUT OF BAND (e.g. a repository variable set by the owner). The signer must be in this list in addition to being in `trustedKeys`, so replacing the key list that ships with a release is not enough to forge trust. */
export interface VerifyOptions { trustedKeys: TrustedKey[]; projectId?: string; minVersion?: string; pinnedKeyIds?: string[] }

const cmpVersion = (a: string, b: string) => { const x = a.split(/[.+-]/).map(Number); const y = b.split(/[.+-]/).map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

/** Verifies signature, signer trust, and every file under `dir` against the manifest. Reads files only; never executes anything. */
export function verifyRelease(dir: string, bundle: unknown, opts: VerifyOptions): VerifyResult {
  const problems: VerifyResult['problems'] = [];
  const b = bundle as Partial<SignedBundle> | null;
  if (!b || typeof b !== 'object' || !b.manifest || b.alg !== 'Ed25519' || typeof b.signature !== 'string' || typeof b.keyId !== 'string' || !Array.isArray(b.manifest.files)) {
    return { ok: false, signed: false, problems: [{ type: 'malformed_bundle' }] };
  }
  const key = opts.trustedKeys.find((k) => k.keyId === b.keyId);
  if (opts.pinnedKeyIds && !opts.pinnedKeyIds.includes(b.keyId)) problems.push({ type: 'key_not_pinned' });
  if (!key) problems.push({ type: 'unknown_key' });
  else {
    if (key.status === 'revoked') problems.push({ type: 'revoked_key' });
    const at = b.manifest.builtAt;
    if ((key.notBefore && at < key.notBefore) || (key.notAfter && at > key.notAfter)) problems.push({ type: 'key_not_valid_at_build_time' });
    let good: boolean;
    try { good = keyIdOf(key.publicKeyPem) === key.keyId && edVerify(null, Buffer.from(canonicalize(b.manifest)), createPublicKey(key.publicKeyPem), Buffer.from(b.signature, 'base64')); } catch { good = false; }
    if (!good) problems.push({ type: 'signature_invalid' });
  }
  if (opts.projectId && b.manifest.projectId !== opts.projectId) problems.push({ type: 'wrong_project' });
  if (opts.minVersion && cmpVersion(b.manifest.version, opts.minVersion) < 0) problems.push({ type: 'version_too_old' });
  const listed = new Map(b.manifest.files.map((f) => [f.path, f]));
  const entries = walkRelease(dir, (rel) => EXCLUDED.has(rel));
  for (const e of entries) if (e.unsafe) problems.push({ type: 'unsafe_entry', path: e.rel });
  const present = new Map(entries.filter((e) => !e.unsafe).map((f) => [f.rel, f]));
  for (const [path, f] of listed) {
    const p = present.get(path);
    if (!p) problems.push({ type: 'file_missing', path });
    else if (p.bytes !== f.size || sha256(readBytes(p.abs)) !== f.sha256) problems.push({ type: 'file_modified', path });
  }
  for (const path of present.keys()) if (!listed.has(path)) problems.push({ type: 'file_unlisted', path });
  return { ok: problems.length === 0, signed: true, problems };
}

export const loadBundle = (dir: string): unknown => JSON.parse(readFileSync(join(dir, SIGNATURE_NAME), 'utf8'));
