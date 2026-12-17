#!/usr/bin/env -S npx tsx
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fingerprintProject, type ProjectFp } from './fingerprint.ts';
import { addToBackground, compare, emptyBackground, renderReport } from './similarity.ts';
import { MANIFEST_NAME, SIGNATURE_NAME, buildManifest, keyIdOf, generateKeyPair, loadBundle, signManifest, verifyRelease, type TrustedKey } from './manifest.ts';
import { markDirectory, newDistributionId, traceDirectory, type RegistryEntry } from './watermark.ts';
import { exportReport, head, issueDistribution, logAccess, openVault, registryFromVault, verifyVault } from './vault.ts';
import { githubClient, monitor, type Probe } from './discover.ts';

/**
 * Offline tool. It reads files; it never executes, imports or installs anything from the directories it inspects.
 *   keygen <outDir>                         new Ed25519 pair (store the private key OUTSIDE any repository)
 *   fingerprint <dir> <projectId> <out>     reference fingerprint (keep private: it describes your code's structure)
 *   compare <ref.json> <dir> [bgDir...]     similarity report (markdown on stdout)
 *   manifest <dist> <projectId> <buildId> <version> <commit> <dbVersion> [latestMigration]   unsigned manifest into <dist>
 *   keyid <publicKey.pem>                   prints the key id of a PUBLIC key (for RELEASE_TRUSTED_KEY_IDS / trusted-keys.json)
 *   sign <dist> <privateKeyPemPath>         signs <dist>/release-manifest.json
 *   sign-env <dist>                         same, key PEM taken from RELEASE_SIGNING_KEY (CI secret); never printed
 *   verify <dist> <trustedKeys.json> [projectId]   pins: RELEASE_TRUSTED_KEY_IDS (comma list, set out of band)
 *   mark <releaseDir> <outDir> <beneficiaryLabel> <registry.json>   (secret from IP_WM_SECRET)
 *   trace <suspectDir> <registry.json>      (secret from IP_WM_SECRET)
 *   --- private vault (directory OUTSIDE any git repository; refused otherwise) ---
 *   vault-verify <vaultDir> [anchorSeq anchorHash]   chain integrity (+ truncation check against an anchor you keep elsewhere)
 *   vault-report <vaultDir> [incidentSeq]            markdown report (also logs the export)
 *   issue <vaultDir> <releaseDir> <outDir> <beneficiaryLabel> <buildId> <purpose> <actor>   copy + forensic marks + registry entry in the vault
 *   vault-trace <vaultDir> <suspectDir>              trace marks of a suspect copy against the vault registry
 *   monitor <vaultDir> <probes.json> <ref.json> <actor>   public search (official API; GITHUB_TOKEN optional) → candidates recorded as needs_review
 */
const [cmd, ...a] = process.argv.slice(2);
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as unknown;
const secret = () => { const s = process.env.IP_WM_SECRET; if (!s || s.length < 32) throw new Error('IP_WM_SECRET (>= 32 chars) is required and must live outside the repository'); return s; };

switch (cmd) {
  case 'keygen': {
    const k = generateKeyPair(); mkdirSync(a[0], { recursive: true });
    writeFileSync(join(a[0], `${k.keyId}.private.pem`), k.privateKeyPem, { mode: 0o600 });
    writeFileSync(join(a[0], `${k.keyId}.public.pem`), k.publicKeyPem);
    console.log(`keyId ${k.keyId} — publish ONLY the .public.pem; never commit the .private.pem`); break;
  }
  case 'fingerprint': writeFileSync(a[2], JSON.stringify(fingerprintProject(resolve(a[0]), a[1]))); break;
  case 'compare': {
    const bg = emptyBackground(); a.slice(2).forEach((d) => addToBackground(bg, fingerprintProject(resolve(d), 'background')));
    console.log(renderReport(compare(read(a[0]) as ProjectFp, fingerprintProject(resolve(a[1]), a[1]), bg))); break;
  }
  case 'manifest': {
    const m = buildManifest(resolve(a[0]), { projectId: a[1], buildId: a[2], version: a[3], commit: a[4], builtAt: new Date().toISOString(), compat: { dbVersion: Number(a[5]), latestMigration: a[6] ?? null } });
    writeFileSync(join(a[0], MANIFEST_NAME), JSON.stringify(m, null, 2)); console.log(`manifest: ${m.files.length} files (unsigned)`); break;
  }
  case 'sign': {
    const m = read(join(a[0], MANIFEST_NAME)) as Parameters<typeof signManifest>[0];
    writeFileSync(join(a[0], SIGNATURE_NAME), JSON.stringify(signManifest(m, readFileSync(a[1], 'utf8')), null, 2)); console.log('signed'); break;
  }
  case 'keyid': console.log(keyIdOf(readFileSync(a[0], 'utf8'))); break;
  case 'sign-env': {
    const pem = process.env.RELEASE_SIGNING_KEY;
    if (!pem || !pem.includes('PRIVATE KEY')) throw new Error('RELEASE_SIGNING_KEY is not set (it must be provided by the protected CI environment)');
    const m = read(join(a[0], MANIFEST_NAME)) as Parameters<typeof signManifest>[0];
    const b = signManifest(m, pem); writeFileSync(join(a[0], SIGNATURE_NAME), JSON.stringify(b, null, 2)); console.log(`signed with key ${b.keyId}`); break;
  }
  case 'verify': {
    const pins = (process.env.RELEASE_TRUSTED_KEY_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const r = verifyRelease(resolve(a[0]), loadBundle(a[0]), { trustedKeys: read(a[1]) as TrustedKey[], projectId: a[2], pinnedKeyIds: pins.length ? pins : undefined });
    console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1; break;
  }
  case 'mark': {
    const reg: RegistryEntry[] = existsSync(a[3]) ? (read(a[3]) as RegistryEntry[]) : [];
    const distId = newDistributionId(); cpSync(resolve(a[0]), resolve(a[1]), { recursive: true });
    const r = markDirectory(resolve(a[1]), { secret: secret(), distId });
    reg.push({ distId, beneficiary: a[2], issuedAt: new Date().toISOString(), buildId: 'n/a' }); writeFileSync(a[3], JSON.stringify(reg, null, 2));
    console.log(`distribution ${distId}: ${r.code.length} code files, ${r.assets.length} assets marked`); break;
  }
  case 'trace': console.log(JSON.stringify(traceDirectory(resolve(a[0]), secret(), read(a[1]) as RegistryEntry[]), null, 2)); break;
  case 'vault-verify': {
    const v = openVault(a[0]); const r = verifyVault(v, a[1] ? { anchor: { seq: Number(a[1]), hash: a[2] } } : {});
    console.log(JSON.stringify({ ...r, head: head(v) }, null, 2)); process.exitCode = r.ok ? 0 : 1; break;
  }
  case 'vault-report': {
    const v = openVault(a[0]); const text = exportReport(v, a[1] ? { incidentSeq: Number(a[1]) } : {}); logAccess(v, { actor: 'cli', action: 'export_report', result: 'ok' }); console.log(text); break;
  }
  case 'issue': {
    const v = openVault(a[0]); const e = issueDistribution(v, { beneficiary: a[3], buildId: a[4], purpose: a[5], actor: a[6] });
    cpSync(resolve(a[1]), resolve(a[2]), { recursive: true }); const r = markDirectory(resolve(a[2]), { secret: secret(), distId: e.distId });
    console.log(`distribution ${e.distId}: ${r.code.length} code files, ${r.assets.length} assets marked`); break;
  }
  case 'vault-trace': {
    const v = openVault(a[0]); logAccess(v, { actor: 'cli', action: 'verify_copy', result: 'ok' }); console.log(JSON.stringify(traceDirectory(resolve(a[1]), secret(), registryFromVault(v)), null, 2)); break;
  }
  case 'monitor': {
    const v = openVault(a[0]); const probes = read(a[1]) as Probe[]; const ref = read(a[2]) as ProjectFp;
    const r = await monitor(githubClient({ token: process.env.GITHUB_TOKEN }), probes, ref, v, { ownRepos: (process.env.IP_OWN_REPOS ?? '').split(',').filter(Boolean), allowOwners: (process.env.IP_ALLOW_OWNERS ?? '').split(',').filter(Boolean), actor: a[3] });
    console.log(JSON.stringify(r)); break;
  }
  default: console.error('usage: see header of scripts/ip/cli.ts'); process.exitCode = 2;
}
