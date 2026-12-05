import { test, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import * as scope from '../fast-drain-scope.mjs';

test('index mode defaults to shadow and logs cascade provenance', () => {
  const resolve = options => scope.resolveFastDrainIndexModeSetting({ operatorOverride: null, env: {}, tool: {}, platform: {}, ...options });
  expect(resolve()).toMatchObject({ mode: 'shadow', source: 'standard' });
  expect(resolve({ platform: { index: { mode: 'off' } }, tool: { index: { mode: 'shadow' } }, env: { WE_FAST_DRAIN_INDEX_MODE: 'on' } }))
    .toMatchObject({ mode: 'on', source: 'env' });
  expect(resolve().line).toContain('mode=shadow (standard)');
});

test('unknown, non-string, duplicate and unreadable settings fail closed to off', () => {
  for (const options of [
    { tool: { index: { mode: 'unknown' } } }, { tool: { index: { mode: 1 } } },
    { env: { WE_FAST_DRAIN_INDEX_MODE: 'unknown' } }, { platform: { index: { mode: null } } },
    { readSettings: () => { throw Error('unreadable'); } },
    { readSettings: () => ({ errors: ['unreadable'] }) },
    { readSettings: () => ({ duplicates: [{ path: 'mergeQueue.fastDrain.index.mode' }] }) },
  ]) expect(scope.resolveFastDrainIndexModeSetting({ operatorOverride: null, env: {}, platform: {}, ...options })).toMatchObject({ mode: 'off' });
});

test('an unreadable settings file selects off even with an on environment override', () => {
  const dir = mkdtempSync(join(process.env.TMPDIR, 'index-settings-'));
  try {
    expect(scope.resolveFastDrainIndexModeSetting({ operatorOverride: null, env: { WE_FAST_DRAIN_INDEX_MODE: 'on' }, platform: {},
      readSettings: () => JSON.parse(readFileSync(join(dir, 'missing.json'), 'utf8')) })).toMatchObject({ mode: 'off' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('off never calls the index path; on refuses until the later readiness ruling', async () => {
  const legacy = vi.fn(() => 'legacy'), index = vi.fn(() => 'index');
  expect(await scope.dispatchFastDrainIndex({ mode: 'off', legacy, index })).toBe('legacy');
  expect(index).not.toHaveBeenCalled();
  legacy.mockClear();
  expect(await scope.dispatchFastDrainIndex({ mode: 'on', legacy, index })).toMatchObject({ indexDecision: 'defer', reason: 'defer-to-pass:index-mode-on-disabled' });
  expect(legacy).not.toHaveBeenCalled();
  expect(index).not.toHaveBeenCalled();
});

test('shadow refuses every gh/git write and appends exactly one seven-field row per PR/pass', async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR, 'index-mode-'));
  try {
    const path = join(dir, 'shadow.jsonl'), writes = [], legacy = vi.fn(() => 'live');
    for (const pr of [7, 8]) {
      const index = vi.fn(({ writeScope, writeBoundary }) => {
        expect(writeScope).toBe('none');
        const exec = writeBoundary.exec((...args) => writes.push(args));
        for (const [file, args] of [
          ['git', ['push', 'origin', 'HEAD']], ['git', ['fetch', 'origin', 'main']],
          ['gh', ['pr', 'edit', String(pr), '--repo', 'fixture/repo', '--add-label', 'red-team:clear']],
          ['gh', ['pr', 'comment', String(pr), '--repo', 'fixture/repo', '--body', 'hold']],
          ['gh', ['api', 'graphql', '-f', 'query=mutation { enqueuePullRequest { id } }']],
          ['gh', ['api', 'repos/fixture/repo/issues', '-XPOST']],
        ]) expect(() => exec(file, args)).toThrow(/write-boundary/);
        expect(() => writeBoundary.helper('local-state', () => writes.push('helper'))()).toThrow(/write-boundary/);
        return { indexDecision: 'defer', reason: 'write refused' };
      });
      expect(await scope.dispatchFastDrainIndex({ mode: 'shadow', env: {}, now: () => 1000, legacy, index, repo: 'fixture/repo', pr,
        head: 'a'.repeat(40), mainSha: 'b'.repeat(40), shadowPath: path, now: () => 1000 })).toBe('live');
      expect(index).toHaveBeenCalledTimes(1);
    }
    expect(writes).toEqual([]);
    const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.pr)).toEqual([7, 8]);
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['at', 'pr', 'repo', 'head', 'indexDecision', 'reason', 'mainSha'].sort());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a throwing shadow or append cannot fail the live child and logs one line', async () => {
  const legacy = vi.fn(() => 'live'), log = vi.fn(), rows = [];
  expect(await scope.dispatchFastDrainIndex({ mode: 'shadow', env: {}, now: () => 1000, shadowPath: join(process.env.TMPDIR, 'fixture-shadow.jsonl'), legacy, index: () => { throw Error('shadow\nfailure'); },
    append: (_path, row) => rows.push(row), log })).toBe('live');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ indexDecision: 'error', reason: 'shadow\nfailure' });
  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0][0]).not.toContain('\n');
  log.mockClear();
  expect(await scope.dispatchFastDrainIndex({ mode: 'shadow', env: {}, now: () => 1000, shadowPath: join(process.env.TMPDIR, 'fixture-shadow.jsonl'), legacy, index: () => ({}),
    append: () => { throw Error('disk full'); }, log })).toBe('live');
  expect(log).toHaveBeenCalledTimes(1);
  expect(await scope.dispatchFastDrainIndex({ mode: 'shadow', env: {}, now: () => 1000, shadowPath: join(process.env.TMPDIR, 'fixture-shadow.jsonl'), legacy, index: () => { throw Error('shadow failure'); },
    append: () => {}, log: () => { throw Error('logging failed'); } })).toBe('live');
});


test('an unknown dispatch mode refuses without running either path', async () => {
  const legacy = vi.fn(), index = vi.fn();
  expect(await scope.dispatchFastDrainIndex({ mode: 'unknown', env: {}, legacy, index }))
    .toMatchObject({ indexDecision: 'defer', reason: 'defer-to-pass:index-setting' });
  expect(legacy).not.toHaveBeenCalled(); expect(index).not.toHaveBeenCalled();
});
test('unknown write scopes refuse before an executor or helper can write', () => {
  for (const writeScope of ['unknown', null, false]) {
    expect(() => scope.createFastDrainWriteBoundary({ writeScope, repo: 'fixture/repo', num: 7 })).toThrow(/write-boundary/);
  }
});
test('oversized shadow diagnostics are bounded and name the operator fallback', async () => {
  const rows = [];
  await scope.dispatchFastDrainIndex({ mode: 'shadow', env: {}, now: () => 1000, shadowPath: 'fixture/log',
    legacy: () => {}, index: () => { throw Error('x'.repeat(10000)); }, append: (_path, row) => rows.push(row) });
  expect(rows).toHaveLength(1); expect(rows[0].reason.length).toBeLessThanOrEqual(2048);
  expect(rows[0].reason).toContain('truncated; inspect full-pass diagnostics');
});

import { prestagePorts } from '../../__tests__/fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from '../../__tests__/fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from '../../__tests__/fixtures/merge-ai-prs-prestage-world.mjs';
import { buildManifest, embedManifestInBody } from '../../readiness/lane-manifest.mjs';
import { SNAPSHOT_FIELDS } from '../pr-snapshot.mjs';
import { PR_SNAPSHOT_VERSION } from '../pr-snapshot-store.mjs';
import { CONSTELLATION_REPOS } from '../constellation-repos.mjs';
vi.mock('node:child_process', async () => (await import('../../__tests__/fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);

test.each(['queue-precondition', 'ordered', 'candidate'])('real shadow child records %s without authoritative writes or remote mutations', async scenario => {
  const calls = [], authoritative = [], legacy = vi.fn();
  const scopePath = new URL('../fast-drain-scope.mjs', import.meta.url).pathname;
  const settingsPath = new URL('../settings-files.mjs', import.meta.url).pathname;
  const policyPath = new URL('../policy-cascade.mjs', import.meta.url).pathname;
  const epoch = Date.parse('2026-11-25T12:10:00Z');
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(epoch);
  vi.doMock(scopePath, async () => {
    const actual = await vi.importActual(scopePath);
    return { ...actual, dispatchFastDrainIndex: options => actual.dispatchFastDrainIndex({ ...options, legacy }) };
  });
  vi.doMock(settingsPath, () => ({ readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, errors: [], duplicates: [] }) }));
  vi.doMock(policyPath, async () => {
    const actual = await vi.importActual(policyPath);
    return { ...actual, platformPreference: () => undefined, readPlatformPreferences: () => ({ prefs: {}, errors: [] }),
      cascadePolicy: (policy, tool, options = {}) => actual.cascadePolicy(policy, tool, { ...options, platform: {}, operatorOverride: null }) };
  });
  vi.doMock('node:fs', async () => {
    const actual = await vi.importActual('node:fs');
    const inside = path => String(path).startsWith(process.env.TMPDIR + '/');
    const missing = path => Object.assign(Error('fixture has no such file: ' + path), { code: 'ENOENT' });
    const wrapped = { ...actual };
    for (const name of ['readFileSync', 'readdirSync', 'statSync', 'lstatSync', 'realpathSync']) wrapped[name] = (path, ...args) => {
      if (!inside(path)) throw missing(path);
      return actual[name](path, ...args);
    };
    wrapped.existsSync = path => inside(path) && actual.existsSync(path);
    for (const name of ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync']) wrapped[name] = (path, ...args) => {
      if (!inside(path)) throw Error('attempted write outside fixture: ' + path);
      if (/review-baseline-state\.json|drain-merge-queue-followups\.json|verdict-ledger/.test(String(path))) authoritative.push([name, path]);
      return actual[name](path, ...args);
    };
    return wrapped;
  });
  const ports = { ...prestagePorts, gh: (args, env, input) => {
    calls.push(['gh', ...args]);
    const endpoint = args.find(a => a.startsWith('repos/'));
    const out = value => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
    if (endpoint?.includes('/rules/branches/') && args.includes('--slurp')) return out(scenario === 'queue-precondition' ? [[]] : [[
      { type: 'merge_queue' },
      { type: 'required_status_checks', parameters: { required_status_checks: ['test', 'smoke', 'daemon-soak', 'soak-replay-gate', 'merge-gate'].map(context => ({ context, integration_id: 15368 })) } },
      { type: 'workflows', parameters: { workflows: ['ci.yml', 'soak-replay-gate.yml', 'merge-gate.yml'].map(name => ({ path: '.github/workflows/' + name, ref: 'refs/heads/main', repository_id: 123 })) } },
    ]]);
    if (endpoint === 'repos/fixture/prestage') return out({ id: 123 });
    return prestagePorts.gh(args, env, input);
  }, git: (args, env, input) => { calls.push(['git', ...args]); return prestagePorts.git(args, env, input); } };
  const world = createPrestageWorld(async (argv, options) => {
    const pr = JSON.parse(readFileSync(options.env.PRESTAGE_PR, 'utf8'));
    pr.updatedAt = '2026-11-25T12:00:00Z'; pr.reviewDecision = 'APPROVED';
    pr.body = embedManifestInBody('Fixture change.', buildManifest({ item: 'xabc123', repos: [{ repo: 'we', ref: pr.headRefName }],
      blockedBy: scenario === 'ordered' ? ['xdef456'] : [], stackParents: [] }));
    writeFileSync(options.env.PRESTAGE_PR, JSON.stringify(pr));
    const groups = join(options.cwd, 'groups.json'); writeFileSync(groups, JSON.stringify({ v: 1, groups: [] }));
    options.env.WE_DRAIN_CARD_GROUP_STATE = groups;
    const snapshots = join(options.cwd, 'snapshots'); mkdirSync(snapshots, { recursive: true });
    for (const repo of new Set(['fixture/prestage', 'fixture/web-everything', 'fixture/frontierui', 'fixture/plateau-app', ...Object.values(CONSTELLATION_REPOS).map(r => r.slug)])) {
      const prs = repo === 'fixture/prestage' ? [pr] : [];
      writeFileSync(join(snapshots, repo.replace('/', '__') + '.json'), JSON.stringify({ v: PR_SNAPSHOT_VERSION, repo,
        fetchedAtMs: epoch, fields: SNAPSHOT_FIELDS, count: prs.length, prs, heavyMeta: { 42: { fetchedAtMs: epoch } } }));
    }
    const result = await runInProcess(argv, { ...options, env: { ...options.env, TMPDIR: process.env.TMPDIR,
      WE_PR_SNAPSHOT: '1', WE_PR_SNAPSHOT_DIR: snapshots }, ports });
    return { ...result, stdout: '{}' };
  });
  try {
    await world(async ({ run, dir }) => {
      await run(true, { indexMode: 'shadow' });
      const rows = readFileSync(join(dir, 'index-shadow.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ repo: 'fixture/prestage', pr: 42, head: 'a'.repeat(40) });
      expect(rows[0].indexDecision, JSON.stringify(rows[0])).not.toBe('error');
      if (scenario !== 'candidate') expect(rows[0]).toMatchObject({ indexDecision: 'defer', reason: 'defer-to-pass:' + scenario });
      expect(legacy).toHaveBeenCalledTimes(1);
      expect(authoritative).toEqual([]);
      const readonly = scope.createFastDrainWriteBoundary({ writeScope: 'none', repo: 'fixture/prestage', num: 42 }).exec(() => {});
      for (const [file, ...args] of calls) expect(() => readonly(file, args.map(a => a === '-i' ? '--include' : a))).not.toThrow();
    }, { tempRoot: process.env.TMPDIR });
  } finally {
    vi.doUnmock(scopePath); vi.doUnmock(settingsPath); vi.doUnmock(policyPath); vi.doUnmock('node:fs'); vi.useRealTimers();
  }
}, 120_000);
