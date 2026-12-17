// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildManifest, generateKeyPair, keyIdOf, signManifest, verifyRelease, type SignedBundle, type TrustedKey } from '../../scripts/ip/manifest.ts';
import { canonicalize } from '../../scripts/ip/util.ts';

const keys = generateKeyPair(); const attacker = generateKeyPair(); const oldKey = generateKeyPair();
const trusted: TrustedKey[] = [{ keyId: keys.keyId, publicKeyPem: keys.publicKeyPem, status: 'active' }, { keyId: oldKey.keyId, publicKeyPem: oldKey.publicKeyPem, status: 'retired', notAfter: '2026-06-01T00:00:00Z' }];
const dirs: string[] = [];
const meta = { projectId: 'hmos', buildId: 'b-100', version: '2.1.0', commit: 'abc1234', builtAt: '2026-12-17T10:00:00Z', compat: { dbVersion: 8, latestMigration: '20261217000010' } };

function release() {
  const d = mkdtempSync(join(tmpdir(), 'hmos-rel-')); dirs.push(d);
  mkdirSync(join(d, 'assets'), { recursive: true });
  writeFileSync(join(d, 'index.html'), '<html>app</html>'); writeFileSync(join(d, 'assets/app.js'), 'console.log(1)'); writeFileSync(join(d, 'assets/app.css'), 'body{}'); writeFileSync(join(d, 'sw.js'), 'self.skip=1');
  return d;
}
let dir = ''; let bundle: SignedBundle;
beforeEach(() => { dir = release(); bundle = signManifest(buildManifest(dir, meta), keys.privateKeyPem); });
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const types = (r: ReturnType<typeof verifyRelease>) => r.problems.map((p) => p.type);

describe('release manifest and signature', () => {
  it('a genuine release verifies; the manifest carries project, build, version, commit, time, per-file SHA-256 and DB compatibility', () => {
    expect(verifyRelease(dir, bundle, { trustedKeys: trusted, projectId: 'hmos' })).toMatchObject({ ok: true, problems: [] });
    expect(bundle.manifest).toMatchObject({ projectId: 'hmos', buildId: 'b-100', version: '2.1.0', commit: 'abc1234', compat: { dbVersion: 8 } });
    expect(bundle.manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
    expect(bundle.alg).toBe('Ed25519'); expect(bundle.keyId).toBe(keys.keyId); expect(keyIdOf(keys.publicKeyPem)).toBe(keys.keyId);
  });
  it('one modified file is detected, by path', () => {
    writeFileSync(join(dir, 'assets/app.js'), 'console.log(2)');
    const r = verifyRelease(dir, bundle, { trustedKeys: trusted });
    expect(r.ok).toBe(false); expect(r.problems).toEqual([{ type: 'file_modified', path: 'assets/app.js' }]);
  });
  it('several modified, deleted and injected files are all reported', () => {
    writeFileSync(join(dir, 'assets/app.js'), 'x'); writeFileSync(join(dir, 'index.html'), '<html>evil</html>'); rmSync(join(dir, 'sw.js')); writeFileSync(join(dir, 'assets/backdoor.js'), 'x');
    const r = verifyRelease(dir, bundle, { trustedKeys: trusted });
    expect(r.problems).toEqual(expect.arrayContaining([{ type: 'file_modified', path: 'assets/app.js' }, { type: 'file_modified', path: 'index.html' }, { type: 'file_missing', path: 'sw.js' }, { type: 'file_unlisted', path: 'assets/backdoor.js' }]));
  });
  it('a same-size, one-byte change is still caught (size is not the check)', () => {
    writeFileSync(join(dir, 'assets/app.css'), 'body[]');
    expect(types(verifyRelease(dir, bundle, { trustedKeys: trusted }))).toEqual(['file_modified']);
  });
  it('a manifest edited to match tampered files is rejected: the signature no longer matches', () => {
    writeFileSync(join(dir, 'assets/app.js'), 'evil()');
    const forged = buildManifest(dir, meta);
    const r = verifyRelease(dir, { ...bundle, manifest: forged }, { trustedKeys: trusted });
    expect(types(r)).toEqual(['signature_invalid']);
  });
  it('a manifest re-signed by someone else (attacker key) is rejected as an unknown signer, even though files match it', () => {
    writeFileSync(join(dir, 'assets/app.js'), 'evil()');
    const forged = signManifest(buildManifest(dir, meta), attacker.privateKeyPem);
    expect(types(verifyRelease(dir, forged, { trustedKeys: trusted }))).toEqual(['unknown_key']);
  });
  it('claiming a trusted key id with the attacker\'s signature is rejected', () => {
    writeFileSync(join(dir, 'assets/app.js'), 'evil()');
    const forged = signManifest(buildManifest(dir, meta), attacker.privateKeyPem); forged.keyId = keys.keyId;
    expect(types(verifyRelease(dir, forged, { trustedKeys: trusted }))).toEqual(['signature_invalid']);
  });
  it('a corrupted or truncated signature, a swapped algorithm and a malformed bundle are rejected without throwing', () => {
    expect(types(verifyRelease(dir, { ...bundle, signature: `${bundle.signature.slice(0, -4)}AAAA` }, { trustedKeys: trusted }))).toContain('signature_invalid');
    expect(types(verifyRelease(dir, { ...bundle, signature: '' }, { trustedKeys: trusted }))).toContain('signature_invalid');
    for (const junk of [null, 'x', {}, { manifest: {}, alg: 'none' }, { ...bundle, alg: 'RS256' }]) expect(types(verifyRelease(dir, junk, { trustedKeys: trusted }))).toEqual(['malformed_bundle']);
  });
  it('changing any manifest field (version, commit, compatibility) invalidates the signature', () => {
    for (const patch of [{ version: '9.9.9' }, { commit: 'ffffff0' }, { compat: { dbVersion: 1, latestMigration: null } }, { buildId: 'other' }]) {
      expect(types(verifyRelease(dir, { ...bundle, manifest: { ...bundle.manifest, ...patch } }, { trustedKeys: trusted }))).toContain('signature_invalid');
    }
  });
  it('key lifecycle: revoked keys fail; a retired key verifies only builds inside its validity window; unknown keys fail', () => {
    const revoked: TrustedKey[] = [{ ...trusted[0], status: 'revoked' }];
    expect(types(verifyRelease(dir, bundle, { trustedKeys: revoked }))).toContain('revoked_key');
    const oldBundle = signManifest(buildManifest(dir, { ...meta, builtAt: '2026-03-01T00:00:00Z' }), oldKey.privateKeyPem);
    expect(verifyRelease(dir, oldBundle, { trustedKeys: trusted }).ok).toBe(true);
    const late = signManifest(buildManifest(dir, { ...meta, builtAt: '2026-12-01T00:00:00Z' }), oldKey.privateKeyPem);
    expect(types(verifyRelease(dir, late, { trustedKeys: trusted }))).toContain('key_not_valid_at_build_time');
    expect(types(verifyRelease(dir, bundle, { trustedKeys: [] }))).toEqual(['unknown_key']);
  });
  it('a validly signed bundle for another project or an older version is refused when the caller pins them (rollback protection)', () => {
    expect(types(verifyRelease(dir, bundle, { trustedKeys: trusted, projectId: 'someone-else' }))).toEqual(['wrong_project']);
    expect(types(verifyRelease(dir, bundle, { trustedKeys: trusted, minVersion: '2.2.0' }))).toEqual(['version_too_old']);
    expect(verifyRelease(dir, bundle, { trustedKeys: trusted, minVersion: '2.1.0' }).ok).toBe(true);
  });
  it('the manifest is deterministic: same files and metadata give the same canonical bytes, and file order cannot matter', () => {
    const a = buildManifest(dir, meta); const b = buildManifest(dir, meta);
    expect(canonicalize(a)).toBe(canonicalize(b));
    expect(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
  it('the signing and verification code reads only public data: the private key is never stored in the bundle', () => {
    expect(JSON.stringify(bundle)).not.toContain('PRIVATE KEY'); expect(readFileSync(join(dir, 'index.html'), 'utf8')).not.toContain('PRIVATE');
  });

  it('a source map or a file in a hidden folder added after signing is detected (nothing is skipped in a release)', () => {
    writeFileSync(join(dir, 'assets/app.js.map'), '{"sources":["src/secret.ts"]}'); mkdirSync(join(dir, '.hidden')); writeFileSync(join(dir, '.hidden/x.js'), 'x');
    expect(verifyRelease(dir, bundle, { trustedKeys: trusted }).problems).toEqual(expect.arrayContaining([{ type: 'file_unlisted', path: 'assets/app.js.map' }, { type: 'file_unlisted', path: '.hidden/x.js' }]));
  });
  it('a symlink in a release is refused when building the manifest and flagged when verifying', () => {
    symlinkSync('/etc/hostname', join(dir, 'link.txt'));
    expect(() => buildManifest(dir, meta)).toThrow(/non-regular/);
    expect(types(verifyRelease(dir, bundle, { trustedKeys: trusted }))).toContain('unsafe_entry');
  });
  it('out-of-band key pinning: a key list swapped together with the release is not enough', () => {
    const forgedKeys: TrustedKey[] = [{ keyId: attacker.keyId, publicKeyPem: attacker.publicKeyPem, status: 'active' }];
    expect(verifyRelease(dir, bundle, { trustedKeys: trusted, pinnedKeyIds: [keys.keyId] }).ok).toBe(true);
    writeFileSync(join(dir, 'assets/app.js'), 'evil()');
    const forged = signManifest(buildManifest(dir, meta), attacker.privateKeyPem);
    expect(verifyRelease(dir, forged, { trustedKeys: forgedKeys }).ok).toBe(true);                    // trusting only what ships with the release proves nothing
    expect(types(verifyRelease(dir, forged, { trustedKeys: forgedKeys, pinnedKeyIds: [keys.keyId] }))).toEqual(['key_not_pinned']);
  });
  it('CI signing reads the key from the environment only and never prints it; it refuses to run without it', () => {
    const run = (env: Record<string, string>) => spawnSync('npx', ['tsx', 'scripts/ip/cli.ts', 'sign-env', dir], { env: { ...process.env, ...env, RELEASE_SIGNING_KEY: env.RELEASE_SIGNING_KEY ?? '' }, encoding: 'utf8' });
    writeFileSync(join(dir, 'release-manifest.json'), JSON.stringify(buildManifest(dir, meta)));
    const none = run({}); expect(none.status).not.toBe(0);
    const ok = run({ RELEASE_SIGNING_KEY: keys.privateKeyPem });
    expect(ok.status).toBe(0); expect(ok.stdout + ok.stderr).not.toContain('PRIVATE KEY'); expect(ok.stdout + ok.stderr).not.toContain(keys.privateKeyPem.split('\n')[1]);
    const signed = JSON.parse(readFileSync(join(dir, 'release-manifest.sig.json'), 'utf8'));
    expect(verifyRelease(dir, signed, { trustedKeys: trusted, pinnedKeyIds: [keys.keyId] }).ok).toBe(true);
  });
});
