import { describe, expect, it } from 'vitest';
import { isNewer, parseVersionInfo, type VersionInfo } from '@/app/version';

const cur: VersionInfo = { version: '2.0.0-preview.1', appCommit: 'aaaaaaa', channel: 'preview' };
describe('update identity', () => {
  it('same code (even if redeployed) is not an update', () => {
    expect(isNewer({ ...cur, headCommit: 'f'.repeat(40), builtAt: '2030-01-01' }, cur)).toBe(false);
  });
  it('a different app commit or version is an update', () => {
    expect(isNewer({ ...cur, appCommit: 'bbbbbbb' }, cur)).toBe(true);
    expect(isNewer({ ...cur, version: '2.0.0-preview.2' }, cur)).toBe(true);
  });
  it('channels never update each other (Preview vs Stable)', () => {
    expect(isNewer({ ...cur, channel: 'stable', appCommit: 'bbbbbbb' }, cur)).toBe(false);
  });
  it('null / invalid published info is never announced', () => {
    expect(isNewer(null, cur)).toBe(false);
    for (const bad of [null, 'x', {}, { version: '1', appCommit: 'abc', channel: 'preview' }, { version: '1.0.0', appCommit: '<script>', channel: 'preview' }, { version: '1.0.0', appCommit: 'abc1234', channel: 'beta' }]) expect(parseVersionInfo(bad)).toBeNull();
    expect(parseVersionInfo({ version: '1.2.3', appCommit: 'abc1234', channel: 'stable', builtAt: '2026-01-01T00:00:00Z' })).toMatchObject({ version: '1.2.3', channel: 'stable' });
  });
});
