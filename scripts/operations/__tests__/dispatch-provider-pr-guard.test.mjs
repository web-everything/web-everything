import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    expect(githubRun).not.toHaveBeenCalled();
  });
  it.each([
    ['default environment', undefined, '1', {}, {}, true],
    ['explicit empty environment', {}, '1', {}, {}, false],
    ['environment over settings', { WE_SMOKE_ALLOW_REAL_WORKER: 'false' }, '1', { allowSentinel: true }, { allowSentinel: true }, false],
    ['environment authorization', { WE_SMOKE_ALLOW_REAL_WORKER: 'true' }, '0', { allowSentinel: false }, { allowSentinel: false }, true],
    ['tool over platform', {}, '0', { allowSentinel: false }, { allowSentinel: true }, false],
    ['tool authorization', {}, '0', { allowSentinel: true }, { allowSentinel: false }, true],
    ['platform authorization', {}, '0', {}, { allowSentinel: true }, true],
    ['false fallback', {}, '0', {}, {}, false],
  ])('sentinel authorization respects default environment and settings precedence: %s',
    (_name, spawnEnv, ambient, tool, platform, allowed) => {
      vi.stubEnv('WE_SMOKE_ALLOW_REAL_WORKER', ambient);
      const resolveSmoke = vi.fn(options => resolveSmokeRealWorker({ ...options, tool, platform, log: false }));
      const f = setup(wrapped, { pr: 999998, spawnEnv }, { resolveSmoke });
      if (spawnEnv === undefined) delete f.request.spawnEnv;
      if (allowed) launched(f); else refused(f, 'smoke-sentinel');
      expect(resolveSmoke).toHaveBeenCalledWith({ env: spawnEnv ?? process.env });
      expect(f.seams.readLivePr).not.toHaveBeenCalled();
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

describe('provider-neutral repair admission', () => {
  const routes = ['claude', 'probation', 'mechanical', 'codex fallback'];
  function routeFixture(route) {
    const agent = vi.fn(() => 'agent'), probation = vi.fn(() => 'probation'), mechanical = vi.fn(() => 'mechanical');
    const readLivePr = vi.fn(() => ({ open: false, refusal: 'pr-not-open' }));
    const request = { launchKind: 'ci-heal', repo: 'we', pr, spawnEnv: {}, reportModel: vi.fn() };
    const options = { agent, probation, readLivePr, scriptExists: () => true,
      registry: { 'ci-heal': { provider: mechanical, runScript: 'fixture.mjs' } } };
    if (route === 'probation') {
      request.probationWorker = { id: 'codex', provider: 'codex', taskType: 'ci-heal' };
      options.probationLaunch = 'on';
    }
    if (route === 'mechanical') options.modes = { 'ci-heal': 'mechanical' };
    if (route === 'codex fallback') {
      request.policyRoute = { provider: 'codex', model: 'gpt-5', effort: 'high', fallback: [{ provider: 'claude' }] };
      options.providerAvailable = provider => provider === 'claude';
      options.resolveCodexRoute = () => ({ model: 'gpt-5', effort: 'high', retry: [] });
    }
    return { agent, probation, mechanical, readLivePr, request, options };
  }
  it.each(routes)('refuses a closed-PR ci-heal before the %s route', route => {
    const { request, options, readLivePr, agent, probation, mechanical } = routeFixture(route);
    expect(() => io.routeDispatchProvider(request, options)).toThrow(expect.objectContaining({
      code: 'WORKER_LAUNCH_REFUSED', refusal: 'pr-not-open', notApplied: true,
    }));
    expect(readLivePr).toHaveBeenCalledWith({ repo, pr });
    expect(agent).not.toHaveBeenCalled();
    expect(probation).not.toHaveBeenCalled();
    expect(mechanical).not.toHaveBeenCalled();
    expect(request.reportModel).not.toHaveBeenCalled();
  });
  it.each(routes.flatMap(route => [
    [route, 999998, 'smoke-sentinel'], [route, 'invalid', 'pr-malformed'], [route, pr, 'pr-unreadable'],
  ]))('%s refuses repair PR %s with %s', (route, pr, refusal) => {
    const f = routeFixture(route);
    f.request.pr = pr;
    f.options.allowSentinel = false;
    f.readLivePr.mockImplementation(() => { throw new Error('unavailable evidence'); });
    expect(() => io.routeDispatchProvider(f.request, f.options)).toThrow(expect.objectContaining({
      code: 'WORKER_LAUNCH_REFUSED', refusal, notApplied: true,
    }));
    expect(f.agent).not.toHaveBeenCalled();
    expect(f.probation).not.toHaveBeenCalled();
    expect(f.mechanical).not.toHaveBeenCalled();
  });
  it.each(routes)('an open PR reaches the intended %s adapter', route => {
    const f = routeFixture(route);
    f.readLivePr.mockReturnValue({ open: true });
    expect(io.routeDispatchProvider(f.request, f.options)).toBe(route === 'codex fallback' || route === 'claude' ? 'agent' : route);
    expect(f.agent.mock.calls.length + f.probation.mock.calls.length + f.mechanical.mock.calls.length).toBe(1);
  });
  it.each(['probation', 'mechanical'])('the default sink refuses a closed PR on its %s route and releases the lane', async route => {
    const f = routeFixture(route), releaseLane = vi.fn();
    const sinks = io.createDispatchSinks({
      root: join(scratch, 'probe-root'), ...f.options, releaseLane,
      mintSessionId: () => 'fixture', sessionCwdFor: () => join(scratch, 'session'), ensureSessionCwd: p => p,
      reserveLane: () => ({ reserved: true, lane: 2, session: 'fixture' }),
      resolveSettingsEnv: () => null, resolveLaneGrant: () => ({}), grantLanePermission: () => {},
      resolveWorktreeIsolation: () => ({}), ensureWorktreeIsolation: () => {},
    });
    await expect(sinks[DISPATCH_EFFECT](f.request)).rejects.toMatchObject({
      code: 'WORKER_LAUNCH_REFUSED', refusal: 'pr-not-open', notApplied: true,
    });
    expect(releaseLane).toHaveBeenCalledTimes(1);
    expect(f.probation).not.toHaveBeenCalled();
    expect(f.mechanical).not.toHaveBeenCalled();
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
