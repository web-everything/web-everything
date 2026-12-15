import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as io from '../dispatch-lane-io.mjs';
import { DISPATCH_EFFECT } from '../dispatch-lane.mjs';
import { resolveSmokeRealWorker } from '../../lib/smoke-real-worker.mjs';
import { ghRepoSlug } from '../../lib/constellation-repos.mjs';
import ts from 'typescript';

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
      'pr', 'view', String(pr), '--repo', repo, '--json', 'number,state,url',
    ]);
  });
  it('effective env opt-in admits the deliberate smoke without a PR read', () => {
    const f = setup(wrapped, { pr: 999998, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '1' } });
    launched(f);
    expect(f.seams.resolveSmoke).toHaveBeenCalledWith({ env: f.request.spawnEnv });
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
    if (wrapped) expect(f.seams.launchWrapped.mock.calls[0][0].allowRealSentinel).toBe(true);
  });
  it.each([null, undefined])('opted-in slug-only ci-heal launches without a PR read (%s)', pr => {
    const f = setup(wrapped, { pr, sessionSlug: 'ci-heal-999998', spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '1' } });
    launched(f);
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
  });
  it.each([
    ['default process environment', undefined, '1', {}, {}, true],
    ['explicit empty environment', {}, '1', {}, {}, false],
    ['environment allows over settings', { WE_SMOKE_ALLOW_REAL_WORKER: '1' }, '', { allowSentinel: false }, { allowSentinel: false }, true],
    ['environment refuses over settings', { WE_SMOKE_ALLOW_REAL_WORKER: '0' }, '', { allowSentinel: true }, { allowSentinel: true }, false],
    ['tool allows over platform', {}, '', { allowSentinel: true }, { allowSentinel: false }, true],
    ['tool refuses over platform', {}, '', { allowSentinel: false }, { allowSentinel: true }, false],
    ['platform allows', {}, '', {}, { allowSentinel: true }, true],
    ['platform refuses', {}, '', {}, { allowSentinel: false }, false],
    ['false fallback', {}, '', {}, {}, false],
  ])('sentinel authorization respects default environment and settings precedence: %s', (_name, spawnEnv, ambient, tool, platform, allowed) => {
    vi.stubEnv('WE_SMOKE_ALLOW_REAL_WORKER', ambient);
    const resolveSmoke = vi.fn(options => resolveSmokeRealWorker({ ...options, tool, platform, log: false }));
    const f = setup(wrapped, { pr: 999998, spawnEnv }, { resolveSmoke });
    if (spawnEnv === undefined) delete f.request.spawnEnv;
    if (allowed) launched(f); else refused(f, 'smoke-sentinel');
    expect(resolveSmoke).toHaveBeenCalledWith({ env: spawnEnv ?? process.env });
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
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
  it.each([null, undefined])('PR-less main-red skips the read (%s)', pr => {
    const f = setup(wrapped, { pr, reason: 'main-red' });
    launched(f);
    expect(f.seams.readLivePr).not.toHaveBeenCalled();
  });
  it.each([['OPEN', null], ['CLOSED', 'pr-not-open'], ['MERGED', 'pr-not-open']])('main-red with a supplied PR still requires admission: %s', (state, refusal) => {
    const readLivePr = vi.fn(q => io.readLivePrState(q, { run: () => response(state) }));
    const f = setup(wrapped, { reason: 'main-red' }, { readLivePr });
    if (refusal) refused(f, refusal); else launched(f);
    expect(readLivePr).toHaveBeenCalledTimes(1);
    expect(readLivePr).toHaveBeenCalledWith({ repo, pr });
  });
  it.each(['', 'abc', 0, -1, NaN])('main-red with a supplied malformed PR still refuses: %s', pr => {
    const f = setup(wrapped, { pr, reason: 'main-red' });
    refused(f, 'pr-malformed');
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
      readLivePr: f.seams.readLivePr, resolveSmoke: f.seams.resolveSmoke,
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

describe.each(['claude', 'probation', 'mechanical', 'codex fallback'])('provider-neutral repair admission: %s', route => {
  function sink(readLivePr, options = {}) {
    const starts = vi.fn(() => 'pid:123');
    const selected = vi.fn(request => io.routeDispatchProvider(request, {
      agent: request => starts('claude', request), probation: request => starts('probation', request),
      probationLaunch: 'on', scriptExists: () => true,
      modes: { 'ci-heal': route === 'mechanical' ? 'mechanical' : 'agent' },
      registry: { 'ci-heal': { provider: request => starts('mechanical', request), runScript: 'fixture.mjs' } },
      providerAvailable: provider => route !== 'codex fallback' || provider !== 'codex',
      resolveCodexRoute: () => ({ model: 'gpt-5.3-codex', effort: 'high', retry: [] }),
    }));
    const releaseLane = vi.fn();
    const sinks = io.createDispatchSinks({
      root: scratch, repo: 'we', spawnEnv: {}, readLivePr,
      resolveSmoke: options => resolveSmokeRealWorker({ ...options, tool: {}, platform: {}, log: false }),
      provider: selected, reserveLane: () => ({ reserved: true, lane: 2 }), releaseLane,
      mintSessionId: () => 'fixture', sessionCwdFor: () => scratch, ensureSessionCwd: path => path,
      resolveSettingsEnv: () => null, resolveLaneGrant: () => ({}), grantLanePermission: () => {},
      resolveWorktreeIsolation: () => ({}), ensureWorktreeIsolation: () => {},
      ...options,
    });
    const payload = { prompt: 'Repair CI', launchKind: 'ci-heal', pr, sessionSlug: `ci-heal-${pr}`,
      ...(route === 'probation' ? { probationWorker: { id: 'fixture', taskType: 'ci-heal', provider: 'codex', model: 'gpt-5.3-codex' } } : {}),
      ...(route === 'codex fallback' ? { routing: { policyRoute: { provider: 'codex', model: 'gpt-5.3-codex', effort: 'high', fallback: [{ provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high' }] } } } : {}),
    };
    return { starts, selected, releaseLane, run: patch => sinks[DISPATCH_EFFECT]({ ...payload, ...patch }) };
  }
  it.each(['fix', 'ci-heal'])('explicit false at the sink refuses %s despite the environment opt-in', async launchKind => {
    const readLivePr = vi.fn(() => ({ open: true }));
    const resolveSmoke = vi.fn(() => ({ allowSentinel: true }));
    const f = sink(readLivePr, {
      allowSentinel: false, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '1' }, resolveSmoke,
    });
    await expect(f.run({ launchKind, pr: 999998, sessionSlug: `${launchKind}-999998` }))
      .rejects.toMatchObject({ notApplied: true, code: 'WORKER_LAUNCH_REFUSED', refusal: 'smoke-sentinel' });
    expect(f.selected).not.toHaveBeenCalled();
    expect(f.starts).not.toHaveBeenCalled();
    expect(f.releaseLane).toHaveBeenCalledTimes(1);
    expect(resolveSmoke).not.toHaveBeenCalled();
    expect(readLivePr).not.toHaveBeenCalled();
  });
  it('explicit true at the sink admits a sentinel despite the environment refusal', async () => {
    const readLivePr = vi.fn(() => ({ open: true }));
    const resolveSmoke = vi.fn(() => ({ allowSentinel: false }));
    const f = sink(readLivePr, {
      allowSentinel: true, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '0' }, resolveSmoke,
    });
    await f.run({ pr: 999998, sessionSlug: 'ci-heal-999998' });
    expect(f.starts).toHaveBeenCalledTimes(1);
    expect(f.releaseLane).not.toHaveBeenCalled();
    expect(resolveSmoke).not.toHaveBeenCalled();
    expect(readLivePr).not.toHaveBeenCalled();
  });
  if (route === 'claude') {
    it.each(['fix', 'ci-heal'])('forwards explicit true through the default agent for %s despite the environment refusal', async launchKind => {
      vi.stubEnv('WE_WORKER_WRAPPER', 'off');
      const readLivePr = vi.fn(() => ({ open: true }));
      const resolveSmoke = vi.fn(() => ({ allowSentinel: false }));
      const spawnAgent = vi.fn(() => '');
      // The stubbed launcher is available regardless of host binaries or quota records.
      const providerAvailable = vi.fn(provider => provider === 'claude');
      const f = sink(readLivePr, {
        provider: undefined, modes: { fix: 'agent', 'ci-heal': 'agent' }, probationLaunch: 'off',
        allowSentinel: true, spawnEnv: { WE_SMOKE_ALLOW_REAL_WORKER: '0' }, resolveSmoke, spawnAgent, providerAvailable,
      });
      await f.run({ launchKind, pr: 999998, sessionSlug: `${launchKind}-999998`,
        routing: { model: 'sonnet', effort: 'high', reason: 'fixture',
          policyRoute: { provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high', fallback: [] } },
      });
      expect(providerAvailable).toHaveBeenCalledTimes(1);
      expect(providerAvailable).toHaveBeenCalledWith('claude', {
        provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high', fallback: [],
      });
      expect(spawnAgent).toHaveBeenCalledTimes(1);
      expect(f.releaseLane).not.toHaveBeenCalled();
      expect(resolveSmoke).not.toHaveBeenCalled();
      expect(readLivePr).not.toHaveBeenCalled();
    });
  }
  it.each([
    ['closed PR', {}, () => ({ open: false, refusal: 'pr-not-open' }), 'pr-not-open'],
    ['unreadable PR', {}, () => { throw new Error('unavailable'); }, 'pr-unreadable'],
    ['fixture PR', { pr: 999998 }, () => ({ open: true }), 'smoke-sentinel'],
    ['malformed PR', { pr: 'invalid' }, () => ({ open: true }), 'pr-malformed'],
  ])('refuses %s before provider selection and releases the lane', async (_name, patch, verdict, refusal) => {
    const readLivePr = vi.fn(verdict), f = sink(readLivePr);
    await expect(f.run(patch)).rejects.toMatchObject({ notApplied: true, code: 'WORKER_LAUNCH_REFUSED', refusal });
    expect(f.starts).not.toHaveBeenCalled();
    expect(f.selected).not.toHaveBeenCalled();
    expect(f.releaseLane).toHaveBeenCalledTimes(1);
    expect(readLivePr).toHaveBeenCalledTimes(['pr-malformed', 'smoke-sentinel'].includes(refusal) ? 0 : 1);
  });
  it.each([
    ['closed PR', {}, 'pr-not-open', 1],
    ['malformed PR', { pr: 'invalid' }, 'pr-malformed', 0],
    ['empty PR', { pr: '' }, 'pr-malformed', 0],
  ])('main-red with a supplied %s still requires admission', async (_name, patch, refusal, reads) => {
    const readLivePr = vi.fn(() => ({ open: false, refusal: 'pr-not-open' })), f = sink(readLivePr);
    await expect(f.run({ reason: 'main-red', ...patch })).rejects.toMatchObject({ notApplied: true, code: 'WORKER_LAUNCH_REFUSED', refusal });
    expect(f.starts).not.toHaveBeenCalled();
    expect(f.selected).not.toHaveBeenCalled();
    expect(f.releaseLane).toHaveBeenCalledTimes(1);
    expect(readLivePr).toHaveBeenCalledTimes(reads);
  });
  it('main-red with a supplied open PR reads it once before launching', async () => {
    const readLivePr = vi.fn(() => ({ open: true })), f = sink(readLivePr);
    await f.run({ reason: 'main-red' });
    expect(readLivePr).toHaveBeenCalledTimes(1);
    expect(readLivePr).toHaveBeenCalledWith({ repo, pr });
    expect(f.starts).toHaveBeenCalledTimes(1);
  });
  it('PR-less main-red launches without a read', async () => {
    const readLivePr = vi.fn(() => ({ open: true })), f = sink(readLivePr);
    await f.run({ reason: 'main-red', pr: null, sessionSlug: 'ci-heal-main' });
    expect(readLivePr).not.toHaveBeenCalled();
    expect(f.starts).toHaveBeenCalledTimes(1);
  });
  it('an open PR reaches the intended route exactly once', async () => {
    const readLivePr = vi.fn(() => ({ open: true })), f = sink(readLivePr);
    await f.run();
    expect(readLivePr).toHaveBeenCalledTimes(1);
    expect(readLivePr).toHaveBeenCalledWith({ repo, pr });
    expect(f.starts).toHaveBeenCalledTimes(1);
    expect(f.starts.mock.calls[0][0]).toBe(route === 'codex fallback' ? 'claude' : route);
    const request = f.starts.mock.calls[0][1];
    if (route === 'probation') expect(request.probationWorker?.id).toBe('fixture');
    if (route === 'codex fallback') expect(request.policyRoute?.provider).toBe('claude');
    expect(f.releaseLane).not.toHaveBeenCalled();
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
    expect(run).toHaveBeenCalledWith(['pr', 'view', String(pr), '--repo', repo, '--json', 'number,state,url'], {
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

describe('soak repair provider inventory', () => {
  function missingReaders(source) {
    const file = ts.createSourceFile('break.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const missing = [];
    const visit = node => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(file).split('.').at(-1);
        const index = name === 'defaultClaudeProvider' ? 1 : name === 'createDispatchSinks' ? 0 : -1;
        if (index >= 0) {
          const options = node.arguments[index];
          if (!options || !ts.isObjectLiteralExpression(options)
            || !options.properties.some(property => property.name?.getText(file) === 'readLivePr')) {
            missing.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    return missing;
  }
  it('every PR-backed ci-heal soak provider and sink injects readLivePr', () => {
    const dir = join(io.REPO_ROOT, 'scripts/conveyor/soak/breaks');
    const missing = [];
    for (const name of readdirSync(dir).filter(name => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))) {
      const source = readFileSync(join(dir, name), 'utf8');
      if (!/\b(?:defaultClaudeProvider|createDispatchSinks)\s*\(/.test(source) || !source.includes('ci-heal')) continue;
      // This scenario only dispatches PR-less main-red owners; its identity test owes no GitHub read.
      if (name === 'ci-heal-owner-inherits-observer-role.mjs') {
        expect(source).toMatch(/pr: null, reason: 'main-red'/);
        // A new PR-backed fixture in this file must not inherit the main-red exemption.
        expect(source.match(/\bpr\s*:/g)).toHaveLength(1);
        continue;
      }
      missing.push(...missingReaders(source).map(line => `${name}:${line}`));
    }
    expect(missing).toEqual([]);
  });
  it('a reader on one call cannot hide an unstubbed sibling call', () => {
    expect(missingReaders("defaultClaudeProvider(r, { readLivePr: stub });\ndefaultClaudeProvider(r, {});\ncreateDispatchSinks({});"))
      .toEqual([2, 3]);
  });
});
