import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as io from '../dispatch-lane-io.mjs';
import { DISPATCH_EFFECT } from '../dispatch-lane.mjs';
import { resolveSmokeRealWorker } from '../../lib/smoke-real-worker.mjs';
import { ghRepoSlug } from '../../lib/constellation-repos.mjs';

const githubRun = vi.hoisted(() => vi.fn(() => { throw new Error('unstubbed GitHub read'); }));
vi.mock('../../lib/gh-throttle.mjs', async importOriginal => ({
  ...await importOriginal(), execFileSyncThrottled: githubRun,
}));

let scratch;
beforeEach(() => {
  githubRun.mockReset();
  githubRun.mockImplementation(() => { throw new Error('unstubbed GitHub read'); });
  scratch = mkdtempSync(join(tmpdir(), 'provider-pr-guard-'));
  vi.stubEnv('OPERATION_COMPLETIONS_DIR', scratch);
  vi.stubEnv('WE_LANE_SALVAGE_DIR', join(scratch, 'salvage'));
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(scratch, { recursive: true, force: true }); });
const pr = 8999999;
const repo = ghRepoSlug('we');
const response = (state = 'OPEN', extra = {}) => JSON.stringify({ number: pr, state, url: `https://github.com/${repo}/pull/${pr}`, ...extra });
const outcomes = [
  ['open', () => response(), { open: true }],
  ['closed', () => response('CLOSED'), { open: false, refusal: 'pr-not-open' }],
  ['merged', () => response('MERGED'), { open: false, refusal: 'pr-not-open' }],
  ['another host', () => response('OPEN', { url: `https://ghe.example.com/${repo}/pull/${pr}` }), { open: false, refusal: 'pr-wrong-host' }],
  ['another repo', () => response('OPEN', { url: `https://github.com/other/repo/pull/${pr}` }), { open: false, refusal: 'pr-wrong-host' }],
  ['missing url', () => JSON.stringify({ number: pr, state: 'OPEN' }), { open: false, refusal: 'pr-unreadable' }],
  ['not found', () => { throw Object.assign(new Error('gh failed'), { stderr: `GraphQL: Could not resolve to a PullRequest with the number of ${pr}.` }); }, { open: false, refusal: 'pr-not-found' }],
  ['timeout', () => { throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }); }, { open: false, refusal: 'pr-unreadable' }],
  ['invalid JSON', () => '{', { open: false, refusal: 'pr-unreadable' }],
  ['wrong number', () => response('OPEN', { number: pr - 1 }), { open: false, refusal: 'pr-unreadable' }],
];
function setup(wrapped, patch = {}, options = {}) {
  const request = { sessionId: 'fixture', cwd: scratch, prompt: 'Repair CI', launchKind: 'ci-heal', pr, repo: 'we',
    spawnEnv: {}, table: { model: 'sonnet', effort: 'high', reason: 'fixture' }, advisorFor: vi.fn(() => ({ reason: 'kind-not-in-trial' })),
    reportExecutor: vi.fn(), reportModel: vi.fn(), reportEffort: vi.fn(), reportWrapped: vi.fn(), ...patch };
  const spawnAgent = vi.fn(() => '');
  const launchWrapped = vi.fn(() => ({ wrapperPid: 123, handle: 'pid:123' }));
  const resolveSmoke = vi.fn(o => resolveSmokeRealWorker({ ...o, tool: {}, platform: {}, log: false }));
  const readLivePr = vi.fn(() => ({ open: true }));
  const seams = { resolveRoute: () => ({ provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high', fallback: [] }), spawnAgent, launchWrapped, wrapKind: () => wrapped, resolveSmoke, readLivePr, ...options };
  return { request, seams, run: () => io.defaultClaudeProvider(request, seams) };
}
function refused(f, refusal) {
  let error;
  try { f.run(); } catch (e) { error = e; }
  expect(error).toMatchObject({ notApplied: true, code: 'WORKER_LAUNCH_REFUSED', refusal });
  expect(f.seams.spawnAgent).not.toHaveBeenCalled();
  expect(f.seams.launchWrapped).not.toHaveBeenCalled();
}
function launched(f) {
  f.run();
  expect(f.seams.spawnAgent.mock.calls.length + f.seams.launchWrapped.mock.calls.length).toBe(1);
}

describe.each([false, true])('provider guard wrapped=%s', wrapped => {
  it.each([null, undefined])('opted-in slug-only ci-heal launches without a PR read (%s)', pr => {
    const f = setup(wrapped, { pr, sessionSlug: 'ci-heal-999998' }, { allowSentinel: true });
    launched(f);
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
  });
  it.each([
    ['omitted spawnEnv', undefined, '1', {}, {}, true],
    ['empty spawnEnv', {}, '1', {}, {}, false],
    ['env allows over both settings', { WE_SMOKE_ALLOW_REAL_WORKER: '1' }, '0', { allowSentinel: false }, { allowSentinel: false }, true],
    ['env refuses over both settings', { WE_SMOKE_ALLOW_REAL_WORKER: '0' }, '1', { allowSentinel: true }, { allowSentinel: true }, false],
    ['tool allows over platform', {}, '0', { allowSentinel: true }, { allowSentinel: false }, true],
    ['tool refuses over platform', {}, '1', { allowSentinel: false }, { allowSentinel: true }, false],
    ['platform allows', {}, '0', {}, { allowSentinel: true }, true],
    ['platform refuses', {}, '1', {}, { allowSentinel: false }, false],
  ])('sentinel authorization respects default environment and settings precedence: %s', (_name, spawnEnv, ambient, tool, platform, allowed) => {
    vi.stubEnv('WE_SMOKE_ALLOW_REAL_WORKER', ambient);
    const resolveSmoke = vi.fn(({ env }) => resolveSmokeRealWorker({ env, tool, platform, log: false }));
    const f = setup(wrapped, { pr: 999998, spawnEnv }, { resolveSmoke });
    if (spawnEnv === undefined) delete f.request.spawnEnv;
    if (allowed) launched(f); else refused(f, 'smoke-sentinel');
    expect(resolveSmoke).toHaveBeenCalledWith({ env: spawnEnv ?? process.env });
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
    if (allowed && wrapped) expect(f.seams.launchWrapped.mock.calls[0][0].allowRealSentinel).toBe(true);
  });
  it.each([
    ['sentinel PR', { pr: 999998, sessionSlug: 'ci-heal-999998' }, {}],
    ['slug-only fix', { launchKind: 'fix', pr: undefined, sessionSlug: 'fix-900002' }, {}],
    ['real PR with sentinel slug', { sessionSlug: 'ci-heal-999998' }, {}],
    ['explicit false', { pr: 999998, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '1' } }, { allowSentinel: false }],
    ['effective env lacking key', { pr: 999998, spawnEnv: {} }, {}],
  ])('refuses %s', (_name, patch, options) => {
    vi.stubEnv('WE_SMOKE_ALLOW_REAL_WORKER', '1');
    const f = setup(wrapped, patch, options);
    refused(f, 'smoke-sentinel');
    if (options.allowSentinel === undefined) expect(f.seams.resolveSmoke).toHaveBeenCalledWith({ env: f.request.spawnEnv });
  });
  it.each([
    ['VITEST', '1', 'closed', () => response('CLOSED'), 'pr-not-open'],
    ['WE_UNDER_TEST', '0', 'closed', () => response('CLOSED'), 'pr-not-open'],
    ['VITEST', '1', 'reader error', () => { throw new Error('reader unavailable'); }, 'pr-unreadable'],
    ['VITEST', '1', 'open', () => response(), null],
  ])('%s=%s default reader: %s', (key, value, _state, run, refusal) => {
    vi.stubEnv('VITEST', '');
    vi.stubEnv('WE_UNDER_TEST', '');
    vi.stubEnv(key, value);
    githubRun.mockImplementation(run);
    const f = setup(wrapped, {}, { readLivePr: undefined });
    if (refusal) refused(f, refusal); else launched(f);
    expect(githubRun).toHaveBeenCalledTimes(1);
    expect(githubRun.mock.calls[0][0]).toBe('gh');
    expect(githubRun.mock.calls[0][1]).toEqual([
      'pr', 'view', String(pr), '--repo', `github.com/${repo}`, '--json', 'number,state,url',
    ]);
  });
  it('effective env opt-in admits the deliberate smoke without a PR read', () => {
    const f = setup(wrapped, { pr: 999998, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '1' } });
    launched(f);
    expect(f.seams.resolveSmoke).toHaveBeenCalledWith({ env: f.request.spawnEnv });
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
    if (wrapped) expect(f.seams.launchWrapped.mock.calls[0][0].allowRealSentinel).toBe(true);
  });
  it('sentinel slug opt-in still validates real and malformed ci-heal PRs', () => {
    for (const [candidate, run, refusal] of [
      [pr, () => response('CLOSED'), 'pr-not-open'],
      [pr, () => { throw Object.assign(new Error('gh failed'), { stderr: 'Could not resolve to a PullRequest' }); }, 'pr-not-found'],
      ['invalid', () => response(), 'pr-malformed'],
    ]) {
      const readLivePr = vi.fn(query => io.readLivePrState(query, { run }));
      const f = setup(wrapped, { pr: candidate, sessionSlug: 'ci-heal-999998' }, { allowSentinel: true, readLivePr });
      refused(f, refusal);
      if (refusal === 'pr-malformed') expect(readLivePr).not.toHaveBeenCalled();
      else {
        expect(readLivePr).toHaveBeenCalledTimes(1);
        expect(readLivePr).toHaveBeenCalledWith({ repo, pr });
      }
    }
  });
  it.each([undefined, 999998])('the group refusal stays ahead of the PR guard (%s)', pr => {
    const f = setup(wrapped, { pr, groupMembers: ['124'] });
    expect(f.run).toThrow(/group/i);
    expect(f.seams.resolveSmoke).not.toHaveBeenCalled();
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
    expect(f.seams.spawnAgent).not.toHaveBeenCalled();
    expect(f.seams.launchWrapped).not.toHaveBeenCalled();
  });
  it.each(outcomes)('live evidence: %s', (_name, run, verdict) => {
    const f = setup(wrapped, {}, { readLivePr: vi.fn(q => io.readLivePrState(q, { run })) });
    if (verdict.open) launched(f); else refused(f, verdict.refusal);
  });
  it.each([undefined, null, '', 'abc', 0, -1, 1.5, NaN, '9007199254740993', '1'.repeat(400)])('malformed PR refuses before lookup: %s', pr => {
    const f = setup(wrapped, { pr });
    refused(f, 'pr-malformed');
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
  });
  it('missing repository fails closed', () => refused(setup(wrapped, { repo: undefined }), 'repo-missing'));
  it('unknown repository fails closed', () => refused(setup(wrapped, { repo: 'unknown' }), 'repo-unresolved'));
  it.each([() => { throw new Error('reader failed'); }, () => null, () => ({ open: 'yes' })])('unreadable injected reader fails closed', readLivePr => {
    refused(setup(wrapped, {}, { readLivePr }), 'pr-unreadable');
  });
  it('normalizes a string PR before reading', () => {
    const f = setup(wrapped, { pr: String(pr) });
    launched(f);
    expect(f.seams.readLivePr).toHaveBeenCalledWith({ repo, pr });
  });
  it('PR-less main-red skips the read', () => {
    const f = setup(wrapped, { pr: null, reason: 'main-red' });
    launched(f);
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
  });
  it.each([999998, pr])('a refused launch has no side effects (%s)', pr => {
    const slug = `ci-heal-${pr}`, path = join(scratch, `${slug}.json`);
    writeFileSync(path, 'unchanged completion');
    const f = setup(wrapped, { pr, sessionSlug: slug }, { readLivePr: () => ({ open: false, refusal: 'pr-not-open' }) });
    refused(f, pr === 999998 ? 'smoke-sentinel' : 'pr-not-open');
    expect(readFileSync(path, 'utf8')).toBe('unchanged completion');
    for (const key of ['reportExecutor', 'advisorFor', 'reportModel', 'reportEffort', 'reportWrapped']) expect(f.request[key]).not.toHaveBeenCalled();
  });
  it('an admitted launch clears its completion record and reports its executor', () => {
    const slug = `ci-heal-${pr}`, path = join(scratch, `${slug}.json`);
    writeFileSync(path, 'old completion');
    const f = setup(wrapped, { sessionSlug: slug });
    launched(f);
    expect(existsSync(path)).toBe(false);
    expect(f.request.reportExecutor).toHaveBeenCalledTimes(1);
    expect(f.request.reportExecutor).toHaveBeenCalledWith('claude');
  });
  it.each([
    ['plateau-app', 'we', 'plateau-app'], [undefined, 'we', 'we'], [undefined, undefined, null],
  ])('sink repo binding payload=%s bound=%s', async (payloadRepo, boundRepo, expected) => {
    const f = setup(wrapped);
    const sinks = io.createDispatchSinks({
      root: join(scratch, 'probe-root'), repo: boundRepo, modes: {}, probationLaunch: 'off',
      provider: request => io.defaultClaudeProvider({ ...f.request, ...request, table: f.request.table }, f.seams),
      mintSessionId: () => 'fixture', now: () => new Date('2026-12-01T12:00:00Z'),
      sessionCwdFor: () => join(scratch, 'session'), ensureSessionCwd: path => { mkdirSync(path, { recursive: true }); return path; },
      reserveLane: () => ({ reserved: true, lane: 2, session: 'fixture' }), releaseLane: () => {},
      resolveSettingsEnv: () => null, resolveLaneGrant: () => ({}), grantLanePermission: () => {},
      resolveWorktreeIsolation: () => ({}), ensureWorktreeIsolation: () => {},
    });
    const result = sinks[DISPATCH_EFFECT]({ prompt: 'Repair CI', launchKind: 'ci-heal', pr, repo: payloadRepo });
    if (expected) {
      await result;
      expect(f.seams.readLivePr).toHaveBeenCalledWith({ repo: ghRepoSlug(expected), pr });
      expect(f.seams.spawnAgent.mock.calls.length + f.seams.launchWrapped.mock.calls.length).toBe(1);
    } else {
      await expect(result).rejects.toMatchObject({ code: 'WORKER_LAUNCH_REFUSED', refusal: 'repo-missing' });
      expect(f.seams.spawnAgent).not.toHaveBeenCalled();
      expect(f.seams.launchWrapped).not.toHaveBeenCalled();
    }
  });
});

describe('route soak PR fixture', () => {
  function runBreak() {
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
      `const { default: b } = await import(process.argv[1]); console.log(JSON.stringify(await b.run()));`,
      join(__dirname, '../../conveyor/soak/breaks/claude-launch-route-boundaries.mjs'),
    ], { cwd: scratch, env: { SOAK_TREE_ROOT: scratch, TMPDIR: scratch }, encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 }));
  }
  function fixture(skipRead = false) {
    vi.stubEnv('SOAK_TREE_ROOT', scratch);
    const modules = {
      'scripts/operations/dispatch-lane.mjs': `export const DISPATCH_EFFECT = 'dispatch';`,
      'scripts/operations/worker-wrapper-launch.mjs': `export function launchWrappedClaudeWorker(o) {
        return 'pid:' + o.launch(o).wrapperPid;
      }`,
      'scripts/conveyor/reconcile-fix-dispatch.mjs': `export function dispatchFix(r, o) {
        o.stampRunner();
        return { agentId: o.launchWrapped({ route: { reason: 'wrapped ' + o.executorDecision.executor + ' task: Claude supervisor' } }) };
      }`,
      'scripts/operations/dispatch-lane-io.mjs': `export function defaultClaudeProvider(r, o) {
        ${skipRead ? '' : `if (!o.readLivePr || o.readLivePr({ repo: 'fixture/sibling', pr: r.pr }).open !== true) throw new Error('pr-not-open');`}
        if (r.routing) throw Object.assign(new Error('route refused'), { notApplied: true });
        return o.launchWrapped({ route: { provider: 'claude' } });
      }
      export function createDispatchSinks(o) {
        return { dispatch: async r => {
          try { return o.provider(r); } catch (e) { o.releaseLane(); throw e; }
        } };
      }`,
    };
    for (const [path, source] of Object.entries(modules)) {
      const full = join(scratch, path);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, source);
    }
  }
  it('injects open PR evidence into every ci-heal provider call without GitHub', async () => {
    fixture();
    const report = runBreak();
    expect(report.violations).toEqual([]);
    expect(report.prReads).toBe(3);
    expect(githubRun).not.toHaveBeenCalled();
  });
  it('fails closed when a ci-heal provider bypasses its PR reader', async () => {
    fixture(true);
    const report = runBreak();
    expect(report.violations.filter(v => v.includes('PR read'))).toHaveLength(3);
    expect(report.prReads).toBe(0);
    expect(githubRun).not.toHaveBeenCalled();
  });
});

describe('readLivePrState', () => {
  it.each(outcomes)('%s', (_name, run, verdict) => {
    expect(io.readLivePrState({ repo, pr }, { run })).toEqual(verdict);
  });
  it('a PR on another host never admits a launch; argv and env pin github.com', () => {
    vi.stubEnv('GH_HOST', 'ghe.example.com');
    const run = vi.fn(() => response());
    expect(io.readLivePrState({ repo, pr }, { run })).toEqual({ open: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(['pr', 'view', String(pr), '--repo', `github.com/${repo}`, '--json', 'number,state,url'], {
      encoding: 'utf8', timeout: 30_000, maxBuffer: 1048576,
      env: { ...process.env, GH_HOST: 'github.com' }, throttle: { noMemo: true },
    });
  });
  it('an injected runner must confirm the PR even under a test runner', () => {
    const run = vi.fn(() => response('CLOSED'));
    expect(io.readLivePrState({ repo, pr }, { run })).toEqual({ open: false, refusal: 'pr-not-open' });
    expect(run).toHaveBeenCalledTimes(1);
  });
});
