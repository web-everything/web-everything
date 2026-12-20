import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalAcquireArgs } from '../lane-acquire-origin.mjs';

describe('canonicalAcquireArgs — origin anchor for internal lane-pool acquire calls', () => {
  it('passes the env canonical origin when set', () => {
    expect(canonicalAcquireArgs({ repoRoot: '/ws/.lanes/web-everything/lane-3', env: { LANE_POOL_CANONICAL_ORIGIN: ' git@github.com:o/r.git ' } }))
      .toEqual(['--origin=git@github.com:o/r.git']);
  });
  it('from inside a lane, passes --reference=<primary> found by pool name', () => {
    const findPrimary = ({ workspaceDir, poolName }) => (workspaceDir === '/ws' && poolName === 'web-everything' ? { path: '/ws/webeverything', origin: 'x' } : null);
    expect(canonicalAcquireArgs({ repoRoot: '/ws/.lanes/web-everything/lane-3', env: {}, findPrimary }))
      .toEqual(['--reference=/ws/webeverything']);
  });
  it('from a primary checkout adds nothing', () => {
    expect(canonicalAcquireArgs({ repoRoot: '/ws/webeverything', env: {}, findPrimary: () => { throw new Error('unused'); } })).toEqual([]);
  });
  it('inside a lane with no primary found adds nothing (lane-pool then reports its own refusal)', () => {
    expect(canonicalAcquireArgs({ repoRoot: '/ws/.lanes/web-everything/lane-3', env: {}, findPrimary: () => null })).toEqual([]);
  });
});


let ownerWorkspace;
afterEach(() => {
  if (ownerWorkspace) rmSync(ownerWorkspace, { recursive: true, force: true });
  ownerWorkspace = undefined;
});
it('B1 acquire discovers the plateau primary with the real lookup', () => {
  ownerWorkspace = mkdtempSync(join(tmpdir(), 'lane-alt-owner-'));
  const candidate = join(ownerWorkspace, 'plateau-app');
  mkdirSync(join(candidate, '.git'), { recursive: true });
  const origins = new Map([[candidate, 'https://github.com/plateauapp/plateau-app.git']]);
  expect(canonicalAcquireArgs({ repoRoot: join(ownerWorkspace, '.lanes', 'plateau-app', 'lane-1'),
    env: {}, readOrigin: (dir) => origins.get(dir) ?? null })).toEqual([`--reference=${candidate}`]);
});
