// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, execFile, spawnSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileIntoBatch, main } from '../card-batch-file.mjs';
import { loadCardBatchPolicy } from '../../lib/card-batch-policy.mjs';
import { resolveCardBatchSettings, resolvePreventionBatchSettings } from '../../lib/card-batch-settings.mjs';

const faults = vi.hoisted(() => ({ fsFault: false }));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync), spawnSync: vi.fn(actual.spawnSync),
    execFile: vi.fn(actual.execFile), spawn: vi.fn(actual.spawn) };
});
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, statSync: vi.fn((...args) => {
    if (faults.fsFault) throw Object.assign(new Error('fixture stat denied'), { code: 'EACCES' });
    return actual.statSync(...args);
  }) };
});

const policy = loadCardBatchPolicy();
const settings = resolveCardBatchSettings({ standard: policy.filing, repo: { batchFiling: true } });
const preventionSettings = resolvePreventionBatchSettings({ standard: policy.prevention, repo: { batchFiling: true } });
const BASE = 'a'.repeat(40);
const R_SPAWN = 'git spawn failed (spawnSync git ENOENT): lane dir present; git binary or spawn cwd missing';
const spawnCount = () => [execFileSync, spawnSync, execFile, spawn].reduce((sum, fn) => sum + fn.mock.calls.length, 0);
const clearSpawns = () => [execFileSync, spawnSync, execFile, spawn].forEach(fn => fn.mockClear());
let root, deps, admitted;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'card-batch-lane-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  const config = join(root, 'git-config');
  writeFileSync(config, '');
  vi.stubEnv('GIT_CONFIG_GLOBAL', config);
  vi.stubEnv('GIT_CONFIG_SYSTEM', config);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_CONFIG_COUNT', '0');
  vi.stubEnv('WE_GIT_FETCH_STAMP_DIR', join(root, 'fetch-stamps'));
  admitted = { action: 'admit', batchRef: 'lane/card-batch-filing-1', member: { cardId: 't1' } };
  deps = { settings, preventionSettings, stateDir: join(root, 'state'), batchCap: null,
    admit: vi.fn(async () => admitted), launch: vi.fn(), log: vi.fn(), retries: 0, pause: vi.fn() };
  clearSpawns();
  statSync.mockClear();
});
afterEach(() => {
  faults.fsFault = false;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const card = (laneDir, kind = 'filing') => ({ laneDir, kind, cardPath: 'backlog/t1-lane-card.md', source: { repo: 'fixtures/cards' } });
const refused = (reason, kind) => ({ batched: false, reason, ...(kind === 'prevention' ? { retryable: true } : {}) });
const runGit = cwd => execFileSync('git', ['status'], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5_000, maxBuffer: 1024 * 1024,
});
function realLane() {
  const laneDir = join(root, 'lane');
  mkdirSync(laneDir);
  execFileSync('git', ['-c', 'init.templateDir=', 'init', '-q', '--initial-branch=main', laneDir], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 5_000, maxBuffer: 1024 * 1024,
  });
  clearSpawns();
  return laneDir;
}

describe('card-batch filing lane directory admission', () => {
  it('missing lane dir is refused by name before any git spawn', async () => {
    const laneDir = join(root, 'gone');
    const result = await fileIntoBatch(card(laneDir), deps);
    expect.soft(spawnCount()).toBe(0);
    expect(result).toEqual(refused(`lane dir missing: ${laneDir}`));
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('missing lane dir with baseSha supplied never calls admit or spawns', async () => {
    const laneDir = join(root, 'gone');
    const result = await fileIntoBatch(card(laneDir), { ...deps, baseSha: BASE });
    expect.soft(deps.admit).not.toHaveBeenCalled();
    expect.soft(spawnCount()).toBe(0);
    expect(result).toEqual(refused(`lane dir missing: ${laneDir}`));
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it.each(['file', 'file/child'])('lane path %s is not a directory and never spawns', async suffix => {
    writeFileSync(join(root, 'file'), 'regular file');
    const laneDir = join(root, suffix);
    const result = await fileIntoBatch(card(laneDir), deps);
    expect.soft(spawnCount()).toBe(0);
    expect(result).toEqual(refused(`lane dir missing: ${laneDir}`));
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('prevention missing lane dir stays retryable without disabled', async () => {
    const laneDir = join(root, 'gone');
    expect(await fileIntoBatch(card(laneDir, 'prevention'), deps))
      .toEqual(refused(`lane dir missing: ${laneDir}`, 'prevention'));
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
    expect(spawnCount()).toBe(0);
  });

  it.each(['filing', 'prevention'])('git missing from PATH with a real lane: %s', async kind => {
    const laneDir = realLane();
    const emptyBin = join(root, 'empty-bin');
    mkdirSync(emptyBin);
    vi.stubEnv('PATH', emptyBin);
    expect(await fileIntoBatch(card(laneDir, kind), deps)).toEqual(refused(R_SPAWN, kind));
    expect(spawnCount()).toBeGreaterThan(0);
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('CLI names a missing lane dir, exits 3 and never spawns', async () => {
    const laneDir = join(root, 'gone');
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await main([`--lane=${laneDir}`, '--card=backlog/t1-lane-card.md', '--json'], deps);
    expect.soft(spawnCount()).toBe(0);
    expect(result.code).toBe(3);
    expect(JSON.parse(stdout.mock.calls[0][0])).toEqual(refused(`lane dir missing: ${laneDir}`));
    expect(result.result).toEqual(refused(`lane dir missing: ${laneDir}`));
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it.each(['filing', 'prevention'])('lane removed mid-run is rechecked: %s', async kind => {
    const laneDir = realLane();
    const mainBase = vi.fn(cwd => { rmSync(cwd, { recursive: true }); return runGit(cwd); });
    expect(await fileIntoBatch(card(laneDir, kind), { ...deps, mainBase }))
      .toEqual(refused(`lane dir missing: ${laneDir}`, kind));
    expect(mainBase).toHaveBeenCalledOnce();
    expect(spawnCount()).toBe(1);
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it.each(['filing', 'prevention'])('existing lane and a missing admission scratch cwd: %s', async kind => {
    const laneDir = realLane();
    deps.admit.mockImplementation(() => runGit(join(root, 'scratch-gone')));
    expect(await fileIntoBatch(card(laneDir, kind), { ...deps, baseSha: BASE })).toEqual(refused(R_SPAWN, kind));
    expect(deps.admit).toHaveBeenCalledOnce();
    expect(spawnCount()).toBe(1);
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('an ELOOP up-front check preserves successful admission and its result shape', async () => {
    const laneDir = join(root, 'loop');
    symlinkSync('loop', laneDir);
    expect(await fileIntoBatch(card(laneDir), { ...deps, baseSha: BASE })).toEqual({
      batched: true, batchRef: admitted.batchRef, member: admitted.member,
      statePath: join(root, 'state', 'fixtures-cards-filing.json'), deduped: false,
    });
    expect(deps.admit).toHaveBeenCalledOnce();
    expect(deps.launch).toHaveBeenCalledOnce();
    expect(spawnCount()).toBe(0);
  });

  it.each(['filing', 'prevention'])('an EACCES catch recheck preserves the original spawn error: %s', async kind => {
    const mainBase = () => {
      faults.fsFault = true;
      throw Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT', path: 'git' });
    };
    expect(await fileIntoBatch(card(root, kind), { ...deps, mainBase }))
      .toEqual(refused('admission failed: spawnSync git ENOENT', kind));
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('other admission errors preserve the first message and stderr lines', async () => {
    deps.admit.mockRejectedValue(Object.assign(new Error('boom\nstack'), { stderr: Buffer.from('detail\nmore') }));
    expect(await fileIntoBatch(card(root), { ...deps, baseSha: BASE }))
      .toEqual(refused('admission failed: boom — detail'));
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it.each([
    { code: 'ENOENT', path: 'node' }, { code: 'ENOENT' }, { path: 'git' }, { code: 'ENOTDIR', path: 'git' },
  ])('only an exact git ENOENT is classified: %j', async fields => {
    deps.admit.mockRejectedValue(Object.assign(new Error('original error'), fields));
    expect(await fileIntoBatch(card(root), { ...deps, baseSha: BASE })).toEqual(refused('admission failed: original error'));
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it.each([
    [{ batch: false }, 'opt-out (--batch=false)'],
    [{ actor: 'operator' }, 'actor operator files alone'],
    [{ cardPath: 'nested/card.md' }, 'not a top-level backlog card: nested/card.md'],
  ])('policy and card-path decisions still precede the lane check: %j', async (input, reason) => {
    expect(await fileIntoBatch({ ...card(join(root, 'gone')), ...input }, deps)).toEqual(refused(reason));
    expect(statSync).not.toHaveBeenCalled();
    expect(spawnCount()).toBe(0);
    expect(deps.admit).not.toHaveBeenCalled();
    expect(deps.launch).not.toHaveBeenCalled();
  });
});
