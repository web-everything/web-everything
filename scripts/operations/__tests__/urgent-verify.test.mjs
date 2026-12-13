import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { ciUnitPlan, ciGatePlan, urgentMarker, urgentLedger, urgentSignature, urgentKeyPath, normalizeUrgentRepo, urgentFuiRepo } from '../urgent-verify-marker.mjs';
import { createUrgentDeps, urgentVerify } from '../urgent-verify.mjs';
import * as urgentRunner from '../urgent-verify.mjs';
import { ADMISSION_DEFERRED_EXIT, admissionLockRoot, poolRootOf, runUnderAdmission } from '../../readiness/heavy-admission.mjs';
import { resolveOperation } from '../run.mjs';
import { parseOperationArgv } from '../cli-adapter.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';

const sha = 'a'.repeat(40), now = Date.parse('2026-11-18T12:00:00Z');
const key = Buffer.alloc(32, 7);
const sign = m => ({ ...m, sig: urgentSignature(m, key) });
const expectedSteps = ['fetch-main-history', 'install-fui', 'install', ...Array.from({ length: 10 }, (_, i) => `unit:unit:${i + 1}/10`), 'coverage', 'hostPaths', 'integration', 'standards'];
const marker = sign( { sha, fuiSha: sha, fuiRepo: urgentFuiRepo, suite: 'full', shards: 10, result: 'green', startedAt: new Date(now - 2000).toISOString(), finishedAt: new Date(now - 1000).toISOString(), host: 'host', repo: 'https://example.com/org/repo', steps: expectedSteps });
const check = (m = marker, input = {}) => urgentMarker({ urgent: true, reason: 'Urgent daemon repair', sha, shards: 10, expectedSteps, now, repo: marker.repo, readKey: () => key, ledger: JSON.stringify(m), ...input });

describe('urgent marker', () => {
  it('accepts an exact full green marker', () => expect(check()).toMatchObject({ ok: true, evidence: { source: 'urgent-local-full', marker } }));
  it.each([
    ['wrong sha', { sha: 'b'.repeat(40) }], ['short sha record', { sha: sha.slice(0, 8) }],
    ['scoped suite', { suite: 'scoped' }], ['red result', { result: 'red' }],
    ['stale', { finishedAt: new Date(now - 7200001).toISOString() }],
    ['future', { finishedAt: new Date(now + 300001).toISOString() }],
    ['legacy receipt without FUI SHA', { fuiSha: undefined }], ['short FUI SHA', { fuiSha: 'abc' }],
    ['wrong shard count', { shards: 9 }], ['missing host', { host: '' }],
    ['non-string host', { host: 42 }], ['invalid finish', { finishedAt: 'invalid' }],
    ['invalid start', { startedAt: null }], ['reversed times', { startedAt: marker.finishedAt }],
  ])('rejects %s', (_, change) => expect(check({ ...marker, ...change })).toMatchObject({ ok: false, fallback: expect.stringContaining('urgent-verify') }));
  it.each([
    ['missing reason', { reason: undefined }], ['short reason', { reason: 'short' }],
    ['missing urgent flag', { urgent: false }], ['short input sha', { sha: sha.slice(0, 8) }],
    ['unreadable ledger', { ledger: undefined }], ['malformed ledger', { ledger: '{oops' }],
    ['unreadable shard count', { shards: undefined }], ['missing key', { readKey: () => { throw new Error('missing'); } }],
    ['wrong key', { readKey: () => Buffer.alloc(32, 8) }], ['short key', { readKey: () => Buffer.alloc(1) }],
    ['wrong repo', { repo: 'https://example.com/other/repo' }],
  ])('rejects %s', (_, input) => expect(check(marker, input).ok).toBe(false));
  it.each([
    ['legacy without main history', expectedSteps.slice(1)], ['empty', []], ['partial', expectedSteps.slice(2)],
    ['reordered', [...expectedSteps].reverse()], ['extra', [...expectedSteps, 'extra']],
    ['wrong group', expectedSteps.map(s => s.replace('unit:unit:', 'unit:covered:'))],
  ])('refuses correctly signed %s steps', (_, steps) => {
    expect(check(sign({ ...marker, steps }))).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
  });
  it.each([undefined, 'https://github.com/other/frontierui', 'https://example.com/frontier-ui/frontierui'])(
    'refuses correctly signed missing or foreign FUI origin %s', fuiRepo => {
      expect(check(sign({ ...marker, fuiRepo }))).toMatchObject({ ok: false, fallback: expect.stringContaining('urgent-verify') });
    });
  it('refuses an unreadable expected step list', () => expect(check(marker, { expectedSteps: undefined }).ok).toBe(false));
  it.each([undefined, '0'.repeat(64), 'bad'])('refuses forged signature %s', sig => expect(check({ ...marker, sig }).ok).toBe(false));
  it('signature covers every evidence field', () => {
    for (const field of ['sha', 'suite', 'shards', 'result', 'startedAt', 'finishedAt', 'host', 'repo', 'steps', 'fuiSha', 'fuiRepo'])
      expect(urgentSignature({ ...marker, [field]: 'tampered' }, key)).not.toBe(marker.sig);
  });
  it('later red for same sha supersedes green, regardless of its timestamp', () => {
    expect(check(marker, { ledger: [marker, { ...marker, result: 'red' }].map(JSON.stringify).join('\n') }).ok).toBe(false);
  });
  it('ignores a later red for a different sha', () => {
    expect(check(marker, { ledger: [marker, { ...marker, sha: 'b'.repeat(40), result: 'red' }].map(JSON.stringify).join('\n') }).ok).toBe(true);
  });
});

function fixture() {
  let tick = now - 1000;
  return { 'fetch-main-history': vi.fn(), verifyFui: vi.fn(() => ({ sha, repo: urgentFuiRepo })), 'install-fui': vi.fn(), install: vi.fn(), repo: () => marker.repo, readKey: () => key, host: 'host', now: () => new Date(tick += 1000).toISOString(), clean: vi.fn(() => true), head: vi.fn(() => sha),
    plan: () => [{ shard: '1/2' }, { shard: '2/2' }], shard: vi.fn(), standards: vi.fn(), coverage: vi.fn(), hostPaths: vi.fn(), integration: vi.fn(), append: vi.fn() };
}
describe('urgent verifier', () => {
  it('records green only after all shards sequentially and standards', async () => {
    const d = fixture(), order = [];
    d.shard = async s => { order.push(s.shard); await Promise.resolve(); order.push('done'); };
    for (const step of ['fetch-main-history', 'install-fui', 'install', 'coverage', 'hostPaths', 'integration', 'standards']) d[step] = () => order.push(step);
    expect(await urgentVerify({ sha, result: 'red' }, d)).toMatchObject({ ok: true });
    expect(order).toEqual(['fetch-main-history', 'install-fui', 'install', '1/2', 'done', '2/2', 'done', 'coverage', 'hostPaths', 'integration', 'standards']);
    expect(d.append).toHaveBeenCalledTimes(1);
    expect(d.append).toHaveBeenCalledWith(expect.objectContaining({ sha, fuiSha: sha, fuiRepo: urgentFuiRepo, suite: 'full', result: 'green', shards: 2, host: 'host', repo: marker.repo, steps: ['fetch-main-history', 'install-fui', 'install', 'unit:unit:1/2', 'unit:unit:2/2', 'coverage', 'hostPaths', 'integration', 'standards'], sig: expect.stringMatching(/^[a-f0-9]{64}$/) }));
  });
  it.each(['fetch-main-history', 'install-fui', 'install', 'shard', 'coverage', 'hostPaths', 'integration', 'standards'])('records red when %s fails', async stage => {
    const d = fixture(); d[stage] = vi.fn(() => { throw new Error('failed'); });
    const failure = { step: stage === 'shard' ? 'unit:unit:1/2' : stage, message: 'failed' };
    expect(await urgentVerify({ sha, result: 'green' }, d)).toMatchObject({ ok: false, marker: { result: 'red' }, failure });
    expect(d.append).toHaveBeenCalledTimes(1);
    expect(d.append.mock.calls[0][0].failure).toEqual(failure);
    if (stage === 'shard') { expect(d.shard).toHaveBeenCalledTimes(1); expect(d.standards).not.toHaveBeenCalled(); }
  });
  it.each(['initial', 'final'])('attributes %s FUI validation failure in the result and receipt', async phase => {
    const d = fixture();
    if (phase === 'final') d.verifyFui.mockReturnValueOnce({ sha, repo: urgentFuiRepo });
    d.verifyFui.mockImplementationOnce(() => { throw new Error('FUI validation failed'); });
    const result = await urgentVerify({ sha }, d);
    const failure = { step: phase === 'initial' ? 'verify-fui' : 'verify-fui-final', message: 'FUI validation failed' };
    expect(result).toMatchObject({ ok: false, failure });
    expect(d.append.mock.calls[0][0].failure).toEqual(failure);
  });
  it.each(['dirty', 'wrong head', 'short sha', 'unreadable workflow'])('refuses %s before suites and writes no marker', async kind => {
    const d = fixture();
    if (kind === 'dirty') d.clean.mockReturnValue(false);
    if (kind === 'wrong head') d.head.mockReturnValue('b'.repeat(40));
    if (kind === 'unreadable workflow') d.plan = () => { throw new Error('unreadable'); };
    expect(await urgentVerify({ sha: kind === 'short sha' ? 'abc' : sha }, d)).toMatchObject({ ok: false, fallback: expect.stringContaining('wait for passing CI') });
    expect(d.shard).not.toHaveBeenCalled(); expect(d.append).not.toHaveBeenCalled();
  });
  it('records red if the checkout changes during suites', async () => {
    const d = fixture(); d.clean.mockReturnValueOnce(true).mockReturnValue(false);
    expect(await urgentVerify({ sha }, d)).toMatchObject({ marker: { result: 'red' } });
  });
  it.each([
    ['HEAD', { sha: 'b'.repeat(40), repo: urgentFuiRepo }],
    ['origin', { sha, repo: 'https://example.com/foreign/repo' }],
    ['missing evidence', undefined],
  ])('records red if final FUI %s differs from the recorded checkout', async (_, finalFui) => {
    const d = fixture();
    d.verifyFui.mockReturnValueOnce({ sha, repo: urgentFuiRepo }).mockReturnValueOnce(finalFui);
    expect(await urgentVerify({ sha }, d)).toMatchObject({ ok: false, marker: { result: 'red', fuiSha: sha, fuiRepo: urgentFuiRepo }, failure: { step: 'verify-fui-final' } });
    expect(d.verifyFui).toHaveBeenLastCalledWith({ sha, repo: urgentFuiRepo });
    expect(d.verifyFui.mock.invocationCallOrder.at(-1)).toBeGreaterThan(d.standards.mock.invocationCallOrder[0]);
    expect(d.append).toHaveBeenCalledTimes(1);
  });
  it('binds the operation and exposes sha in generated argv parsing', () => {
    const { declaration, sinks } = resolveOperation('urgent-verify');
    expect(parseOperationArgv(declaration, [`--sha=${sha}`])).toMatchObject({ input: { sha } });
    expect(sinks['urgent-verify.run']).toBeTypeOf('function');
  });
  it('declares urgent as opt-in and parses its reason for prototype-load', () => {
    const { declaration } = resolveOperation('prototype-load');
    expect(declaration.input.urgent.default).toBe(false);
    expect(parseOperationArgv(declaration, ['--urgent', '--reason=Critical daemon repair'])).toMatchObject({ input: { urgent: true, reason: 'Critical daemon repair' } });
  });
});

describe('real adapter contract with injected filesystem and subprocesses', () => {
  it.each(['dirty worktree', 'changed HEAD', 'changed origin', 'unreadable status'])(
    'records red when the real FUI adapter detects %s after all suites', async change => {
      let finished = false;
      const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
      const packageText = readFileSync('package.json', 'utf8');
      const fs = { readFileSync: p => p.endsWith('.key') ? key : p.endsWith('package.json') ? packageText : workflow,
        mkdirSync: vi.fn(), appendFileSync: vi.fn(), writeFileSync: vi.fn(), rmSync: vi.fn(), copyFileSync: vi.fn() };
      const spawnSync = vi.fn((cmd, args, opts) => {
        const sibling = opts.cwd === '/frontierui';
        if (finished && sibling && change === 'unreadable status' && args[0] === 'status') return { status: 1 };
        let stdout = '';
        if (args[0] === 'remote') stdout = sibling ? (finished && change === 'changed origin' ? marker.repo : urgentFuiRepo) : marker.repo;
        if (args[0] === 'rev-parse') stdout = finished && sibling && change === 'changed HEAD' ? 'b'.repeat(40) : sha;
        if (args[0] === 'status' && finished && sibling && change === 'dirty worktree') stdout = '?? unexpected-file';
        if (args[0]?.includes('shard-assign')) stdout = 'scripts/example.test.mjs\n';
        return { status: 0, stdout };
      });
      const d = createUrgentDeps({ cwd: '/repo', home: '/home/test', fs, spawnSync });
      const standards = d.standards;
      d.standards = () => { standards(); finished = true; };
      expect(await urgentVerify({ sha }, d)).toMatchObject({ ok: false, marker: { result: 'red', fuiSha: sha, fuiRepo: urgentFuiRepo } });
      expect(finished).toBe(true);
      expect(spawnSync.mock.calls.filter(([, args]) => args[0] === 'fetch')).toHaveLength(1);
      expect(fs.appendFileSync).toHaveBeenCalledTimes(1);
    });
  it('strips CI markers from every subprocess so host admission cannot be bypassed', () => {
    const markers = ['CI', 'GITHUB_ACTIONS', 'CONTINUOUS_INTEGRATION', 'GITLAB_CI',
      'BUILDKITE', 'CIRCLECI', 'TRAVIS', 'JENKINS_URL', 'TEAMCITY_VERSION', 'TF_BUILD', 'BUILD_NUMBER'];
    const env = { PATH: '/bin', HOME: '/home/test', ...Object.fromEntries(markers.map(k => [k, 'true'])) };
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    const deps = createUrgentDeps({ cwd: '/repo', env, spawnSync });
    deps.standards(); deps.shard({ shard: '1/1' });
    expect(spawnSync).toHaveBeenCalledTimes(2);
    for (const [, args, options] of spawnSync.mock.calls) {
      expect(args[0]).toBe('scripts/readiness/heavy-admission.mjs');
      expect(options.env).toEqual({ PATH: '/bin:/repo/node_modules/.bin:/frontierui/node_modules/.bin', HOME: '/home/test', LANE_POOL_ROOT: '/.lanes', WE_STRIP_POOL_ROOT_FROM_CHILD: '1' });
      for (const marker of markers) expect(options.env).not.toHaveProperty(marker);
    }
    expect(env.CI).toBe('true');
  });
  it('reads the current ten CI groups, runs every shard through admission and appends privately', async () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const plan = ciUnitPlan(workflow);
    expect(plan).toHaveLength(10);
    expect(plan[0]).toEqual({ group: 'covered', shard: '1/9' });
    expect(plan[9]).toEqual({ group: 'nocov', shard: '1/1' });
    const packageText = readFileSync('package.json', 'utf8');
    const fs = { readFileSync: vi.fn(p => p.endsWith('.key') ? key : p.endsWith('package.json') ? packageText : workflow), mkdirSync: vi.fn(), appendFileSync: vi.fn(), writeFileSync: vi.fn(), rmSync: vi.fn(), copyFileSync: vi.fn() };
    const spawnSync = vi.fn((cmd, args, opts) => ({ status: 0, stdout: args[0] === 'status' ? '' : args[0] === 'rev-parse' ? sha : args[0] === 'remote' ? `${opts.cwd === '/frontierui' ? urgentFuiRepo : marker.repo}.git/\n` : args[0]?.includes('shard-assign') ? 'scripts/example.test.mjs\n' : '' }));
    const d = createUrgentDeps({ cwd: '/repo', home: '/home/test', fs, spawnSync,
      env: { PATH: '/bin', HOME: '/home/test', URGENT_KEY: urgentKeyPath('/home/test'), NODE_OPTIONS: urgentKeyPath('/home/test'), WE_INTEGRATION_GROUP: 'scan-chain' } });
    expect((await urgentVerify({ sha }, d)).ok).toBe(true);
    expect(spawnSync).toHaveBeenCalledWith('sh', ['scripts/ci/fetch-main-history.sh'], expect.objectContaining({ cwd: '/repo' }));
    const heavy = spawnSync.mock.calls.filter(([, args]) => args[0].endsWith('scripts/readiness/heavy-admission.mjs'));
    expect(heavy).toHaveLength(17);
    expect(heavy.slice(0, 3).map(([, a, o]) => [a.slice(5), o.cwd])).toEqual([
      [['npm', 'ci'], '/frontierui'], [['npm', 'run', 'build:tools'], '/frontierui'], [['npm', 'ci'], '/repo']]);
    expect(spawnSync.mock.calls.every(([, , o]) => !JSON.stringify(o.env).includes(urgentKeyPath('/home/test')) && !Object.keys(o.env).some(k => k.startsWith('URGENT_')))).toBe(true);
    // The local mirror must cover the union of every matrix part, even from a grouped parent.
    expect(spawnSync.mock.calls.every(([, , o]) => !Object.hasOwn(o.env, 'WE_INTEGRATION_GROUP'))).toBe(true);
    const keyReadOrder = fs.readFileSync.mock.invocationCallOrder[fs.readFileSync.mock.calls.findIndex(([p]) => p.endsWith('.key'))];
    expect(keyReadOrder).toBeGreaterThan(spawnSync.mock.invocationCallOrder.at(-1));
    expect(heavy.every(([, args, opts]) => args.includes('--wait-ms=60000') && opts.maxBuffer > 0 && opts.timeout > 0)).toBe(true);
    expect(heavy.slice(3, 13).every(([, args]) => args.includes('vitest') && args.includes('scripts/example.test.mjs'))).toBe(true);
    const coverageArgs = JSON.parse(packageText).scripts['test:coverage:shard'].split(' -- ')[1].split(' ');
    expect(heavy[3][1].slice(5, -1)).toEqual(coverageArgs);
    expect(heavy[13][1].slice(5)).toEqual(['npm', 'run', 'coverage:merge', '--', 'coverage-shards', '--threshold=80', '--expect=9']);
    expect(heavy[14][1].slice(5)).toEqual(['node', 'scripts/lint-host-paths.mjs']);
    expect(heavy[15][1].slice(5)).toEqual(['npm', 'run', 'test:integration:vitest', '--']);
    expect(heavy[16][1]).toContain('check:standards');
    expect(fs.copyFileSync.mock.calls).toEqual(Array.from({ length: 9 }, (_, i) => ['/repo/coverage/coverage-final.json', `/repo/coverage-shards/coverage-shard-${i + 1}/coverage-final.json`]));
    expect(fs.rmSync).toHaveBeenCalledWith('/repo/coverage-shards', { recursive: true, force: true });
    expect(fs.writeFileSync).toHaveBeenCalledWith(urgentKeyPath('/home/test'), expect.any(Buffer), { flag: 'wx', mode: 0o600 });
    expect(fs.appendFileSync).toHaveBeenCalledWith(urgentLedger('/home/test'), expect.stringMatching(/"suite":"full".*\n$/), { encoding: 'utf8', mode: 0o600 });
  });
  it.each(['broken', 'jobs: {}', 'jobs:\n  test-shard:\n    strategy:\n      matrix:\n        shard: [1, 3]', `jobs:\n  test-shard:\n    strategy:\n      matrix:\n        shard: [${Array.from({ length: 65 }, (_, i) => i + 1)}]`])('refuses unreadable or oversized CI plans with a diagnostic', workflow => {
    expect(() => ciUnitPlan(workflow)).toThrow();
  });
  it('refuses unknown npm command syntax without running a shard', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: 'scripts/example.test.mjs\n' }));
    const d = createUrgentDeps({ fs: { readFileSync: () => JSON.stringify({ scripts: { 'test:unit': 'vitest run; echo bypass' } }) }, spawnSync });
    expect(() => d.shard({ group: 'nocov', shard: '1/1' })).toThrow('unreadable CI Vitest command');
    expect(spawnSync).toHaveBeenCalledTimes(1);
  });
  it('signs red and stops before suites when the workflow main-history script fails', async () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const fs = { readFileSync: p => p.endsWith('.key') ? key : workflow, mkdirSync: vi.fn(), appendFileSync: vi.fn(), writeFileSync: vi.fn(), rmSync: vi.fn() };
    const spawnSync = vi.fn((cmd, args) => ({ status: cmd === 'sh' ? 1 : 0, stdout: args[0] === 'status' ? '' : args[0] === 'rev-parse' ? sha : marker.repo }));
    const result = await urgentVerify({ sha }, createUrgentDeps({ cwd: '/repo', fs, spawnSync }));
    expect(result).toMatchObject({ ok: false, marker: { result: 'red', steps: ['fetch-main-history'], sig: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    expect(spawnSync).toHaveBeenCalledWith('sh', ['scripts/ci/fetch-main-history.sh'], expect.objectContaining({ cwd: '/repo' }));
    expect(spawnSync.mock.calls.some(([, args]) => args[0].includes('heavy-admission'))).toBe(false);
    expect(fs.appendFileSync).toHaveBeenCalledTimes(1);
  });
  function admissionFixture({ status = 75, stderr = '⚠ heavy-command admission-deferred: no slot ...', wrapper = true, admissionDeferred } = {}) {
    const parent = mkdtempSync(pjoin(tmpdir(), 'uv-defer-'));
    tempParents.push(parent);
    const cwd = pjoin(parent, 'fixture-lane'), home = pjoin(parent, 'home');
    mkdirSync(cwd); mkdirSync(home);
    const fs = { readFileSync: vi.fn(() => key), mkdirSync: vi.fn(), appendFileSync: vi.fn(), writeFileSync: vi.fn() };
    const spawnSync = vi.fn(() => ({ status, stderr, stdout: '', admissionDeferred }));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const deps = createUrgentDeps({ cwd, home, fs, spawnSync, host: 'fixture-host', env: { PATH: '/fixture/bin', LANE_POOL_ROOT: pjoin(parent, 'pool') } });
    const release = vi.fn(), cleanup = vi.fn();
    Object.assign(deps, { clean: () => true, head: () => sha, repo: () => marker.repo,
      now: () => new Date(now).toISOString(), host: 'fixture-host', plan: () => [],
      guardSigning: () => ({ release, check: vi.fn() }),
      'fetch-main-history': wrapper ? deps.standards : deps.repo });
    return { fs, spawnSync, release, cleanup, clock, deps: { isolate: () => ({ deps, cleanup }) } };
  }
  it('records an admission deferral (exit 75) as deferred, never red, and appends nothing', async () => {
    const t = admissionFixture({ admissionDeferred: true });
    try {
      const result = await urgentVerify({ sha }, t.deps);
      expect(result).toMatchObject({ ok: false, deferred: true, detail: 'admission-deferred',
        failure: { step: 'fetch-main-history', cmd: expect.stringContaining('heavy-admission.mjs'), stderrTail: expect.stringContaining('admission-deferred') },
        fallback: 'No heavy slot was free; nothing ran. Retry urgent-verify when `heavy-admission.mjs queue-status` shows a free slot, or wait for passing CI.' });
      expect(result.marker).toBeUndefined();
      expect(t.fs.appendFileSync).not.toHaveBeenCalled();
      expect(t.spawnSync).toHaveBeenCalledTimes(1);
      expect(t.release).toHaveBeenCalled();
      expect(t.cleanup).toHaveBeenCalledTimes(1);
    } finally { t.clock.mockRestore(); }
  });
  it.each([
    ['an exit 75 without the admission-deferred line stays red and appends once', { stderr: 'suite failed' }],
    ['a non-wrapper exit 75 stays red and appends once', { wrapper: false }],
    ['an admission refusal (126) stays red and appends once', { status: 126 }],
  ])('%s', async (_name, options) => {
    const t = admissionFixture(options);
    try {
      const result = await urgentVerify({ sha }, t.deps);
      expect(result).toMatchObject({ ok: false, marker: { result: 'red' } });
      expect(result.deferred).not.toBe(true);
      expect(t.spawnSync).toHaveBeenCalledTimes(1);
      expect(t.fs.appendFileSync).toHaveBeenCalledTimes(1);
      expect(t.release).toHaveBeenCalled();
      expect(t.cleanup).toHaveBeenCalledTimes(1);
    } finally { t.clock.mockRestore(); }
  });
  it('records red when an executed command spoofs admission-deferred and exit 75 without wrapper evidence', async () => {
    const t = admissionFixture();
    try {
      const result = await urgentVerify({ sha }, t.deps);
      expect(result).toMatchObject({ ok: false, marker: { result: 'red' } });
      expect(result.deferred).not.toBe(true);
      expect(t.fs.appendFileSync).toHaveBeenCalledTimes(1);
      expect(t.spawnSync).toHaveBeenCalledTimes(1);
      expect(t.release).toHaveBeenCalled();
      expect(t.cleanup).toHaveBeenCalledTimes(1);
    } finally { t.clock.mockRestore(); }
  });
  it.each([true, false])('private wrapper evidence distinguishes real deferral from child stderr/exit spoofing (occupied=%s)', occupied => {
    const root = realpathSync(mkdtempSync(pjoin(tmpdir(), 'uv-private-admission-')));
    tempParents.push(root);
    mkdirSync(pjoin(root, 'scripts/readiness'), { recursive: true });
    const moduleUrl = new NodeURL('../../readiness/heavy-admission.mjs', import.meta.url).href;
    writeFileSync(pjoin(root, 'scripts/readiness/heavy-admission.mjs'), `
      import { main, admissionLockRoot, tryAcquireSlot } from ${JSON.stringify(moduleUrl)};
      Date.now = () => ${now};
      if (${occupied}) {
        const held = tryAcquireSlot({ lockRoot: admissionLockRoot(process.cwd(), process.env), cap: 1,
          owner: 'fixture-holder', pid: process.pid, nowMs: Date.now(), nowIso: new Date(Date.now()).toISOString() });
        if (!held.ok) throw new Error('fixture did not acquire slot');
      }
      await main(['run', '--local', '--cap=1', '--kind=FULL', '--ceiling-ms=0', '--wait-ms=0',
        '--require-admission', ...process.argv.filter(a => a.startsWith('--urgent-result-fd=')),
        '--', process.execPath, '-e', ${JSON.stringify("const fs = require('node:fs'); let inherited = false; try { fs.writeSync(4, 'admission-deferred' + String.fromCharCode(10)); inherited = true; } catch {} if (inherited) process.exit(8); console.error('admission-deferred'); process.exit(75);")}],
        { home: process.cwd(), hostAdmission: () => ({ admitted: true, reason: 'fixture host' }) });`);
    const deps = createUrgentDeps({ cwd: root, home: root, maxMinutes: 0.1, nowMs: () => now, host: 'fixture-host',
        env: { PATH: pjoin(root, 'empty-bin'), HOME: root, TMPDIR: root, LANE_POOL_ROOT: root,
          WE_PLATFORM_PREFERENCES: pjoin(root, 'no-preferences') } });
    let error;
    try { deps.standards(); } catch (e) { error = e; }
    expect(error).toMatchObject({ deferred: occupied, failure: { exit: 75, stderrTail: expect.stringContaining('admission-deferred') } });
  });
  it('the local deferred exit equals ADMISSION_DEFERRED_EXIT', () => {
    expect(urgentRunner.ADMISSION_DEFERRED_EXIT).toBe(ADMISSION_DEFERRED_EXIT);
  });
});


describe('CI gate mirroring fails closed', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  it('pins the reader mint and FUI checkout credentials in standards, test-shard and integration-part', () => {
    const readerWorkflow = yaml.safeLoad(workflow);
    for (const job of ['standards', 'test-shard', 'integration-part']) {
      const steps = readerWorkflow.jobs[job].steps;
      const checkout = steps.find(s => s.with?.repository === 'frontier-ui/frontierui');
      checkout.with.token = '${{ steps.fui-app-token.outputs.token }}';
      if (!steps.some(s => s.id === 'fui-app-token')) steps.splice(steps.indexOf(checkout), 0, {
        name: 'Mint FUI read token (GitHub App)', id: 'fui-app-token',
        ...(checkout.if ? { if: checkout.if } : {}), uses: 'actions/create-github-app-token@v2', with: {
          'app-id': '${{ vars.FUI_CI_APP_ID }}', 'private-key': '${{ secrets.FUI_CI_READ_KEY }}',
          owner: 'frontier-ui', repositories: 'frontierui', 'permission-contents': 'read',
        },
      });
    }
    expect(() => ciGatePlan(yaml.safeDump(readerWorkflow))).not.toThrow();
    for (const job of ['standards', 'test-shard', 'integration-part']) {
      for (const mutate of [
        (_mint, checkout) => { checkout.with['persist-credentials'] = true; },
        (_mint, checkout) => { delete checkout.with['persist-credentials']; },
        (_mint, checkout) => { checkout.with.token = '${{ secrets.FUI_READ_TOKEN }}'; },
        (_mint, checkout) => { checkout.with.token = '${{ secrets.WE_APP_PRIVATE_KEY }}'; },
        mint => { mint.with['private-key'] = '${{ secrets.WE_APP_PRIVATE_KEY }}'; },
        mint => { mint.with['permission-contents'] = 'write'; },
        mint => { mint.with.repositories = 'frontierui,web-everything'; },
        ...(job === 'standards' ? [] : [mint => { delete mint.if; }]),
      ]) {
        const changed = structuredClone(readerWorkflow), steps = changed.jobs[job].steps;
        mutate(steps.find(s => s.id === 'fui-app-token'), steps.find(s => s.with?.repository === 'frontier-ui/frontierui'));
        expect(() => ciGatePlan(yaml.safeDump(changed)), job).toThrow('unreadable-ci-gates');
      }
    }
  });
  it('accepts every run and uses step in the real CI workflow', () => {
    expect(ciGatePlan(workflow)).toMatchObject({
      fetchMain: ['sh', 'scripts/ci/fetch-main-history.sh'],
      coverage: ['npm', 'run', 'coverage:merge', '--', 'coverage-shards', '--threshold=80', '--expect=9'],
      hostPaths: ['node', 'scripts/lint-host-paths.mjs'],
      integration: ['npm', 'run', 'test:integration:vitest'],
    });
    expect(ciGatePlan(workflow).requiredJobs).toEqual([
      'changes', 'test-shard', 'integration-part', 'integration', 'standards', 'coverage-merge', 'host-paths', 'test',
    ]);
  });
  const real = yaml.safeLoad(workflow);
  const shardSteps = real.jobs['test-shard'].steps.filter(step => /^Unit suite (shard|no-coverage group)/.test(step.name ?? ''));
  it.each(shardSteps.flatMap(({ name }) => [
    [name, 'pipefail', 'set -o pipefail', 'set +o pipefail'],
    [name, 'pipeline status capture', '|| rc=$?', '|| rc=0'],
    [name, 'failure exit status', 'exit "$rc"', 'exit 0'],
    [name, 'summary helper', 'node scripts/ci/shard-failure-summary.mjs', 'node scripts/ci/unreviewed-summary.mjs'],
    [name, 'stderr capture', '2>&1 | tee', '| tee'],
  ]))('pins %s %s in the diagnostic pipeline', (name, _part, before, after) => {
    expect(() => ciGatePlan(workflow)).not.toThrow();
    const changed = yaml.safeLoad(workflow);
    const step = changed.jobs['test-shard'].steps.find(step => step.name === name);
    expect(step.run).toContain(before);
    step.run = step.run.replace(before, after);
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('update the urgent verification mirror');
  });
  it.each([
    ['coverage-merge', 'Require successful shards'],
    ['test', 'Gate on shard results'],
  ])('pins the shard annotation guidance in %s', (job, name) => {
    expect(() => ciGatePlan(workflow)).not.toThrow();
    const changed = yaml.safeLoad(workflow);
    const step = changed.jobs[job].steps.find(step => step.name === name);
    const guidance = ' See the shard annotations for diagnostics.';
    expect(step.run).toContain(guidance);
    step.run = step.run.replace(guidance, ' Trust an unreviewed diagnostic.');
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('update the urgent verification mirror');
  });
  it.each(['Enforce bot-owned test timings', 'Reuse the merge-queue result for this exact sha (main push only)', 'Record shard start', 'Measure shard resources'])(
    'refuses changed or missing %s commands rather than trusting workflow text', name => {
      const changed = yaml.safeLoad(workflow);
      const steps = changed.jobs[name === 'Enforce bot-owned test timings' || name.startsWith('Reuse ') ? 'changes' : 'test-shard'].steps;
      const index = steps.findIndex(step => step.name === name);
      expect(index).toBeGreaterThanOrEqual(0);
      steps[index].run += '\necho unmirrored-command';
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('update the urgent verification mirror');
      steps.splice(index, 1);
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('update the urgent verification mirror');
    });
  it.each(['GITHUB_EVENT_NAME', 'GH_TOKEN', 'REPO', 'PR_NUMBER', 'HEAD_REF', 'HEAD_SHA', 'AUTHOR', 'HEAD_REPO'])(
    'pins the bot-owned timings event binding %s', field => {
      for (const value of [undefined, 'unexpected']) {
        const changed = yaml.safeLoad(workflow);
        const step = changed.jobs.changes.steps.find(step => step.name === 'Enforce bot-owned test timings');
        if (value === undefined) delete step.env[field];
        else step.env[field] = value;
        expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('changes step execution context; update the urgent verification mirror');
      }
    });
  it.each([undefined, "github.event_name == 'push'"])(
    'refuses a changed bot-owned timings PR condition %s', condition => {
      const changed = yaml.safeLoad(workflow);
      const step = changed.jobs.changes.steps.find(step => step.name === 'Enforce bot-owned test timings');
      if (condition === undefined) delete step.if;
      else step.if = condition;
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('changes step execution context; update the urgent verification mirror');
    });
  it('pins the completed-shard timing validation script in the required test aggregator', () => {
    const changed = yaml.safeLoad(workflow);
    const step = changed.jobs.test.steps.find(step => step.name === 'PR shards finish below 1050 seconds with no new failures');
    expect(step).toBeDefined();
    step.with.script = step.with.script.replace('longest >= 1050', 'longest >= 99999');
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('update the urgent verification mirror');
  });
  it.each([
    ['if', undefined], ['if', "github.event_name == 'push'"], ['if', "github.event_name == 'pull_request'"],
    ['env', undefined], ['env', { GITHUB_TOKEN: 'unexpected' }], ['continue-on-error', undefined], ['continue-on-error', false],
    ['env', { GITHUB_TOKEN: '${{ github.token }}' }],
    ['env', { GITHUB_TOKEN: '${{ github.token }}', PUSH_BEFORE: '${{ github.sha }}' }],
    ['timeout-minutes', undefined], ['timeout-minutes', 5],
  ])('pins the reuse step execution context: %s=%j', (field, value) => {
    const changed = yaml.safeLoad(workflow);
    const step = changed.jobs.changes.steps.find(step => step.id === 'reuse');
    if (value === undefined) delete step[field];
    else step[field] = value;
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('changes step execution context; update the urgent verification mirror');
  });
  it('pins the two-worker default and refuses a drift up to four', () => {
    expect(real.jobs['test-shard'].env.WE_VITEST_MAX_WORKERS).toBe("${{ vars.WE_VITEST_MAX_WORKERS || '2' }}");
    const changed = yaml.safeLoad(workflow);
    changed.jobs['test-shard'].env.WE_VITEST_MAX_WORKERS = "${{ vars.WE_VITEST_MAX_WORKERS || '4' }}";
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('test-shard execution context; update the urgent verification mirror');
  });
  it.each([undefined, false])('refuses to make the timing diagnostic blocking (%j)', value => {
    const changed = yaml.safeLoad(workflow);
    const step = changed.jobs.test.steps.find(step => step.name === 'PR shards finish below 1050 seconds with no new failures');
    expect(step['continue-on-error']).toBe(true);
    if (value === undefined) delete step['continue-on-error'];
    else step['continue-on-error'] = value;
    const mutatedWorkflow = yaml.safeDump(changed);
    expect(() => ciGatePlan(mutatedWorkflow)).toThrow('update the urgent verification mirror');
  });
  it.each([undefined, {}, { actions: 'write' }])('refuses an unmirrored timing-check token permission %j', permissions => {
    const changed = yaml.safeLoad(workflow);
    if (permissions === undefined) delete changed.jobs.test.permissions;
    else changed.jobs.test.permissions = permissions;
    const mutatedWorkflow = yaml.safeDump(changed);
    expect(() => ciGatePlan(mutatedWorkflow)).toThrow('test execution context; update the urgent verification mirror');
  });
  const mirroredJobs = ['changes', 'test-shard', 'coverage-merge', 'host-paths', 'integration-part', 'integration', 'test', 'standards'];
  it.each([
    ['missing group', doc => { doc.jobs['integration-part'].strategy.matrix.group.pop(); }],
    ['duplicate group', doc => { doc.jobs['integration-part'].strategy.matrix.group[0] = 'parallel'; }],
    ['unknown group', doc => { doc.jobs['integration-part'].strategy.matrix.group.push('unknown'); }],
    ['missing matrix', doc => { delete doc.jobs['integration-part'].strategy; }],
    ['excluded group', doc => { doc.jobs['integration-part'].strategy.matrix.exclude = [{ group: 'parallel' }]; }],
    ['extra matrix axis', doc => { doc.jobs['integration-part'].strategy.matrix.other = ['extra']; }],
    ['include overrides selector', doc => { doc.jobs['integration-part'].strategy.matrix.include[0].group = 'parallel'; }],
    ['include injects context', doc => { doc.jobs['integration-part'].strategy.matrix.include[0].env = { NODE_OPTIONS: '--require=unexpected' }; }],
    ['fail fast', doc => { doc.jobs['integration-part'].strategy['fail-fast'] = true; }],
    ['missing part dependency', doc => { doc.jobs.integration.needs = ['changes']; }],
    ['missing changes dependency', doc => { delete doc.jobs['integration-part'].needs; }],
    ['aggregator condition', doc => { doc.jobs.integration.if = '${{ success() }}'; }],
    ['part condition', doc => { doc.jobs['integration-part'].if = '${{ false }}'; }],
    ['aggregator matrix', doc => { doc.jobs.integration.strategy = { matrix: { group: ['parallel'] } }; }],
  ])('refuses unmirrored integration layout: %s with an operator fallback', (_, mutate) => {
    const doc = yaml.safeLoad(workflow);
    mutate(doc);
    expect(() => ciGatePlan(yaml.safeDump(doc))).toThrow('unreadable-ci-gates: integration layout; update the urgent verification mirror');
  });
  it.each(mirroredJobs)('refuses an added download-artifact step in %s', job => {
    const changed = yaml.safeLoad(workflow);
    changed.jobs[job].steps.push({ name: 'Additional required artifact', uses: 'actions/download-artifact@v4', with: { name: 'required' } });
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates: update the urgent verification mirror');
  });
  const actionSteps = mirroredJobs.flatMap(job => real.jobs[job].steps.flatMap((step, index) => 'uses' in step ? [[job, index]] : []));
  it.each(actionSteps)('refuses a removed uses step in %s at %i', (job, index) => {
    const changed = yaml.safeLoad(workflow);
    changed.jobs[job].steps.splice(index, 1);
    expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates');
  });
  it.each(actionSteps)('pins the name, action reference and with options in %s at %i', (job, index) => {
    for (const mutate of [
      step => { step.name = 'Changed action name'; },
      step => { step.uses = 'actions/download-artifact@v4'; },
      step => { step.with = { ...step.with, unexpected: true }; },
      step => { step.with = {}; },
      step => { step.with = Object.fromEntries(Object.keys(step.with ?? {}).map(key => [key, 'changed'])); },
    ]) {
      const changed = yaml.safeLoad(workflow), step = changed.jobs[job].steps[index];
      const before = yaml.safeDump(step);
      mutate(step);
      if (yaml.safeDump(step) === before) continue;
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates');
    }
  });
  it.each(actionSteps)('pins condition, environment and error policy in %s action %i', (job, index) => {
    for (const [key, value] of [['if', '${{ false }}'], ['if', undefined], ['env', { NODE_OPTIONS: '--require=unexpected' }], ['env', {}], ['continue-on-error', true], ['continue-on-error', false]]) {
      const changed = yaml.safeLoad(workflow), step = changed.jobs[job].steps[index];
      if (step[key] === value) continue;
      if (value === undefined) delete step[key];
      else step[key] = value;
      expect(() => ciGatePlan(yaml.safeDump(changed)), key).toThrow('unreadable-ci-gates');
    }
  });
  it.each(mirroredJobs.filter(job => actionSteps.filter(([name]) => name === job).length > 1))(
    'refuses reordered uses steps in %s', job => {
      const changed = yaml.safeLoad(workflow), steps = changed.jobs[job].steps;
      const [first, second] = actionSteps.filter(([name]) => name === job).map(([, index]) => index);
      [steps[first], steps[second]] = [steps[second], steps[first]];
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates');
    });
  it.each(['test-shard', 'standards', 'coverage-merge', 'host-paths', 'integration-part', 'integration'])(
    'refuses extra previously allowlisted commands in %s even with matching context', job => {
      for (const run of ['npm run build:tools', 'npm ci --ignore-scripts', 'npm ci',
        'sh scripts/ci/fetch-main-history.sh', 'npm ci\nnpm run build:tools']) {
        const changed = yaml.safeLoad(workflow);
        changed.jobs[job].steps.push({ run,
          'working-directory': run.includes('\n') ? 'frontierui' : 'web-everything',
          ...(job === 'test-shard' ? { if: "${{ needs.changes.outputs.light != 'true' }}" }
            : job === 'integration-part' ? { if: "${{ steps.gate.outputs.run == 'true' }}" } : {}),
        });
        expect(() => ciGatePlan(yaml.safeDump(changed)), run).toThrow('unreadable-ci-gates');
      }
    });
  const checkoutSteps = Object.entries(real.jobs)
    .filter(([job]) => ['changes', 'test-shard', 'coverage-merge', 'host-paths', 'integration-part', 'integration', 'standards'].includes(job))
    .flatMap(([job, spec]) => spec.steps.flatMap((step, index) => step.uses === 'actions/checkout@v4' ? [[job, index, step.with?.path === 'frontierui']] : []));
  it.each(checkoutSteps)('pins checkout source and directory for %s step %i (FUI=%s)', (job, index, fui) => {
    for (const [key, value] of [['ref', 'other-branch'], ['ref', null], ['path', 'unexpected'],
      ['repository', fui ? 'other/frontierui' : 'frontier-ui/frontierui'],
      ...(fui ? [['repository', undefined]] : [])]) {
      const changed = yaml.safeLoad(workflow), checkout = changed.jobs[job].steps[index];
      checkout.with = { ...checkout.with, [key]: value };
      if (value === undefined) delete checkout.with[key];
      expect(() => ciGatePlan(yaml.safeDump(changed)), key).toThrow('unreadable-ci-gates');
    }
  });

  const runSteps = Object.entries(real.jobs).filter(([job]) => mirroredJobs.includes(job))
    .flatMap(([job, spec]) => spec.steps.flatMap((step, index) => typeof step.run === 'string' ? [[job, index, step.name]] : []));
  it.each(runSteps)('refuses changed execution context for %s step %i (%s)', (job, index) => {
    // The non-failing measurement step is mirrored as continue-on-error: true; flipping it must be refused too.
    const coe = real.jobs[job].steps[index]['continue-on-error'] === true ? false : true;
    for (const [key, value] of Object.entries({ 'working-directory': 'unexpected', env: { NODE_OPTIONS: '--require=unexpected' }, shell: 'bash', if: '${{ false }}', 'continue-on-error': coe })) {
      const changed = yaml.safeLoad(workflow);
      changed.jobs[job].steps[index][key] = value;
      expect(() => ciGatePlan(yaml.safeDump(changed)), key).toThrow('unreadable-ci-gates');
    }
  });
  it.each(Object.keys(real.jobs).filter(job => runSteps.some(([name]) => name === job)))(
    'refuses job execution overrides in %s', job => {
      for (const [key, value] of Object.entries({ defaults: { run: { shell: 'bash' } }, env: {}, container: 'node:22', 'continue-on-error': true })) {
        const changed = yaml.safeLoad(workflow); changed.jobs[job][key] = value;
        expect(() => ciGatePlan(yaml.safeDump(changed)), key).toThrow('unreadable-ci-gates');
      }
    });
  it.each(['test-shard', 'coverage-merge', 'host-paths', 'integration-part', 'integration', 'test', 'standards'])(
    'refuses an extra unknown run step in %s and tells the operator to update the mirror', job => {
      const changed = yaml.safeLoad(workflow);
      changed.jobs[job].steps.push({ name: 'Additional validation', run: 'npm run new-validation' });
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates: update the urgent verification mirror');
    });
  it.each(['test-shard', 'coverage-merge', 'host-paths', 'integration-part', 'integration', 'test', 'standards'])(
    'refuses an unknown uses action in %s and tells the operator to update the mirror', job => {
      const changed = yaml.safeLoad(workflow);
      changed.jobs[job].steps.push({ uses: 'unknown/validation@v1' });
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates: update the urgent verification mirror');
    });
  it.each(['actions/checkout@unknown', 'docker/unknown@v1', './local-action', 42, null, ''])(
    'refuses unlisted or malformed action reference %s', uses => {
      const changed = yaml.safeLoad(workflow);
      changed.jobs.standards.steps.push({ uses });
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates');
    });
  it.each(['npm ci\nnpm run new-validation', 42, ''])(
    'refuses changed setup or unreadable run text %s', run => {
      const changed = yaml.safeLoad(workflow);
      changed.jobs.standards.steps.push({ run });
      expect(() => ciGatePlan(yaml.safeDump(changed))).toThrow('unreadable-ci-gates');
    });
  it.each([
    ['merge', 'npm run coverage:merge -- coverage-shards --threshold=80 --expect=9'],
    ['lint', 'node scripts/lint-host-paths.mjs'],
    ['integration', 'npm run test:integration:vitest -- --reporter=default --reporter=json --outputFile.json=coverage/timing-integration-${{ matrix.group }}.json $(node scripts/ci/quarantine-skip.mjs --job="integration")'],
    ['integration timings upload', 'name: timing-integration-${{ matrix.group }}'],
    ['upload', 'path: web-everything/coverage/coverage-final.json'],
    ['download', 'pattern: coverage-shard-*'],
  ])('refuses changed %s before running suites', (_, command) => {
    expect(() => ciGatePlan(workflow.replace(command, command + ' changed'))).toThrow('unreadable-ci-gates');
  });
  it('passes quarantine output as one literal argv, refusing unexpected syntax', () => {
    for (const output of ['', '--exclude={scripts/a.test.mjs,scripts/b.test.mjs}', '$(touch injected)']) {
      const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: args[0].includes('quarantine-skip') ? output : '' }));
      const fs = { readFileSync: () => workflow, rmSync: vi.fn() };
      const deps = createUrgentDeps({ fs, spawnSync }); deps.plan();
      if (output.startsWith('$')) { expect(() => deps.integration()).toThrow(); expect(spawnSync).toHaveBeenCalledTimes(1); }
      else {
        deps.integration();
        expect(spawnSync.mock.calls[1][1].slice(5)).toEqual(['npm', 'run', 'test:integration:vitest', '--', ...(output ? [output] : [])]);
        expect(spawnSync.mock.calls.every(([, , opts]) => !opts.shell)).toBe(true);
      }
    }
  });
  it('reuses the existing private key without overwriting it', () => {
    const fs = { mkdirSync: vi.fn(), writeFileSync: vi.fn(() => { throw Object.assign(new Error(), { code: 'EEXIST' }); }), readFileSync: vi.fn(() => key) };
    expect(createUrgentDeps({ fs }).readKey()).toBe(key);
    expect(fs.writeFileSync.mock.calls[0][2]).toEqual({ flag: 'wx', mode: 0o600 });
  });
  it('normalizes trailing origin whitespace and git suffix', () => expect(normalizeUrgentRepo(' https://example.com/org/repo.git/\n')).toBe(marker.repo));
});

 describe('required dependency closure and clean FUI', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  it.each(['test', 'changes'])('refuses an unknown needed job in %s', job => {
    const doc = yaml.safeLoad(workflow); doc.jobs.unknown = { steps: [] };
    const needs = doc.jobs[job].needs ?? []; doc.jobs[job].needs = [...(Array.isArray(needs) ? needs : [needs]), 'unknown'];
    expect(() => ciGatePlan(yaml.safeDump(doc))).toThrow('unreadable-ci-gates');
  });
  it('refuses even a known setup run added to test itself', () => {
    const doc = yaml.safeLoad(workflow); doc.jobs.test.steps.push({ run: 'npm ci' });
    expect(() => ciGatePlan(yaml.safeDump(doc))).toThrow('unreadable-ci-gates');
  });
  it.each(['command', 'directory', 'order'])('refuses changed install %s', kind => {
    const doc = yaml.safeLoad(workflow), steps = doc.jobs.standards.steps;
    const fui = steps.find(s => s.name === 'Install + build FUI tools');
    if (kind === 'command') fui.run = 'npm ci --ignore-scripts';
    if (kind === 'directory') fui['working-directory'] = 'wrong';
    if (kind === 'order') steps.push(steps.splice(steps.indexOf(fui), 1)[0]);
    expect(() => ciGatePlan(yaml.safeDump(doc))).toThrow('unreadable-ci-gates');
  });
  it.each(['missing', 'dirty', 'stale', 'fetch failed'])('refuses %s sibling before any install or suite', async kind => {
    const spawnSync = vi.fn((cmd, args, opts) => ({ status: opts.cwd === '/frontierui' && (kind === 'missing' || (kind === 'fetch failed' && args[0] === 'fetch')) ? 1 : 0,
      stdout: args[0] === 'status' ? (opts.cwd === '/frontierui' && kind === 'dirty' ? '?? untracked' : '')
        : args[0] === 'remote' ? (opts.cwd.endsWith('/frontierui') ? urgentFuiRepo : marker.repo) : kind === 'stale' && args.includes('origin/HEAD^{commit}') ? 'b'.repeat(40) : sha }));
    const fs = { readFileSync: p => p.endsWith('.key') ? key : workflow, rmSync: vi.fn(), mkdirSync: vi.fn(), writeFileSync: vi.fn(), appendFileSync: vi.fn() };
    expect((await urgentVerify({ sha }, createUrgentDeps({ cwd: '/repo', fs, spawnSync }))).ok).toBe(false);
    expect(spawnSync.mock.calls.some(([, args]) => args[0].includes('heavy-admission'))).toBe(false);
  });
  it('falls back to fetched origin/main when origin/HEAD is unavailable', () => {
    const calls = [];
    const d = createUrgentDeps({ spawnSync: (cmd, args) => { calls.push(args); return { status: args.includes('origin/HEAD^{commit}') ? 1 : 0, stdout: args[0] === 'status' ? '' : args[0] === 'remote' ? urgentFuiRepo : sha }; } });
    expect(d.verifyFui()).toEqual({ sha, repo: urgentFuiRepo }); expect(calls.some(a => a.includes('origin/main^{commit}'))).toBe(true);
  });
});

describe('FUI origin binding', () => {
  it.each([
    'https://github.com/frontier-ui/frontierui.git',
    'git@github.com:frontier-ui/frontierui.git',
    'ssh://git@github.com/frontier-ui/frontierui.git',
  ])('accepts and records normalized origin %s', origin => {
    const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: args[0] === 'remote' ? origin : args[0] === 'status' ? '' : sha }));
    const deps = createUrgentDeps({ cwd: '/repo', spawnSync });
    expect(deps.verifyFui()).toEqual({ sha, repo: urgentFuiRepo });
    expect(spawnSync.mock.calls[0]).toMatchObject(['git', ['remote', 'get-url', 'origin'], { cwd: '/frontierui' }]);
  });
  it.each([
    '', 'https://github.com/other/frontierui.git', 'git@example.com:frontier-ui/frontierui.git',
    'https://github.com.example.com/frontier-ui/frontierui.git',
    'https://github.com/frontier-ui/frontierui/extra',
    'https://github.com/frontier-ui/frontierui?ignored',
  ])('refuses foreign or unreadable sibling origin %s before fetch or install', async origin => {
    const d = fixture();
    const spawnSync = vi.fn(() => ({ status: 0, stdout: origin }));
    d.verifyFui = createUrgentDeps({ cwd: '/repo', spawnSync }).verifyFui;
    expect(await urgentVerify({ sha }, d)).toMatchObject({ ok: false, marker: { result: 'red' }, fallback: expect.stringContaining('wait for passing CI') });
    expect(spawnSync).toHaveBeenCalledTimes(1);
    expect(d['install-fui']).not.toHaveBeenCalled(); expect(d.shard).not.toHaveBeenCalled();
  });
  it('refuses an origin command failure before fetch', () => {
    const spawnSync = vi.fn(() => ({ status: 1, stdout: '' }));
    expect(() => createUrgentDeps({ spawnSync }).verifyFui()).toThrow();
    expect(spawnSync).toHaveBeenCalledTimes(1);
  });
});

describe('urgent-verify approved gh-shim dirs on PATH', () => {
  const realHome = '/host-home';
  const approvedA = `${realHome}/.claude/github-app-token/gh-shim.d/fd5c03c434fc6486`;
  const approvedB = `${realHome}/.claude/github-app-token/gh-shim`;
  it('keeps the approved shim dirs on the child PATH (gh identity routing is unchanged)', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: 'x' }));
    const d = createUrgentDeps({ cwd: '/repo', home: '/h', env: { PATH: `${approvedA}:/usr/bin:${approvedB}:/bin`, HOME: '/h' }, spawnSync });
    d.head();
    expect(spawnSync.mock.calls[0][2].env.PATH).toBe(`${approvedA}:/usr/bin:${approvedB}:/bin`);
  });
  it('still probes non-approved lookalike dirs (wrong shape, non-hex key, extra gh dir)', () => {
    const odd = ['/repo/.claude/github-app-token/gh-shim.d/0123456789abcdef', `${realHome}/.claude/github-app-token/gh-shim-evil`, '/h/.claude/other/gh-shim', '/h/.claude/github-app-token/gh-shim.d/notakey', '/h/.claude/github-app-token/gh-shim.d/fd5c03c434fc6486/extra', '/opt/evil-gh'];
    const accessed = [];
    const fs = { accessSync: p => { accessed.push(String(p)); throw new Error('ENOENT'); }, statSync: () => ({ isFile: () => false }) };
    const d = createUrgentDeps({ isolated: true, cwd: '/repo', home: '/h', fs, env: { PATH: odd.join(':'), HOME: '/h' }, spawnSync: vi.fn() });
    expect(() => d.isolate('a'.repeat(40))).toThrow(/required system tool/);
    for (const dir of odd) expect(accessed).toContain(`${dir}/git`);
  });
  it('isolation never probes (accessSync) the approved shim dir', () => {
    const accessed = [];
    // Every tool exists in /sys, so isolation proceeds past the probe for git, node, npm and sh alike.
    const fs = { accessSync: p => { accessed.push(String(p)); if (!String(p).startsWith('/sys/')) throw new Error('ENOENT'); }, statSync: () => ({ isFile: () => true }),
      readdirSync: () => { throw new Error('stop after the probe'); } };
    const d = createUrgentDeps({ isolated: true, cwd: '/repo', home: '/h', fs, env: { PATH: `${approvedA}:${approvedB}:/sys`, HOME: '/h' }, spawnSync: vi.fn() });
    expect(() => d.isolate('a'.repeat(40))).toThrow(/stop after the probe/);
    for (const tool of ['git', 'node', 'npm', 'sh']) expect(accessed).toContain(`/sys/${tool}`);
    expect(accessed.some(p => p.startsWith(approvedA) || p.startsWith(approvedB))).toBe(false);
  });
});

describe('urgent-verify blocker fixes', () => {
  it('appends the checkout node_modules/.bin after system PATH so it cannot shadow system tools', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: 'x' }));
    createUrgentDeps({ cwd: '/repo', env: { PATH: '/usr/bin:/bin', HOME: '/h' }, spawnSync }).standards(); // the admission wrapper is the only caller that gets checkout-local bins
    const parts = spawnSync.mock.calls[0][2].env.PATH.split(':');
    expect(parts).toEqual(['/usr/bin', '/bin', '/repo/node_modules/.bin', '/frontierui/node_modules/.bin']);
  });
  it('records exit code and stderr tail in the red marker and result', async () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const fs = { readFileSync: p => p.endsWith('.key') ? key : workflow, mkdirSync: vi.fn(), appendFileSync: vi.fn(), writeFileSync: vi.fn(), rmSync: vi.fn() };
    const lines = Array.from({ length: 30 }, (_, i) => `line${i}`).join('\n');
    const spawnSync = vi.fn((cmd, args) => cmd === 'sh' ? { status: 127, stdout: '', stderr: lines } : { status: 0, stdout: args[0] === 'status' ? '' : args[0] === 'rev-parse' ? sha : marker.repo });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await urgentVerify({ sha }, createUrgentDeps({ cwd: '/repo', fs, spawnSync }));
    const failure = { step: 'fetch-main-history', exit: 127, stderrTail: Array.from({ length: 20 }, (_, i) => `line${i + 10}`).join('\n') };
    expect(result.failure).toMatchObject(failure);
    expect(JSON.parse(fs.appendFileSync.mock.calls[0][1]).failure).toMatchObject(failure);
  });
  it.each(['x', '😀'])('bounds a long %s stderr line to 8 KiB in returned and persisted diagnostics', async char => {
    const d = fixture();
    d.standards = createUrgentDeps({ cwd: '/repo', spawnSync: () => ({ status: 1, stderr: `${char.repeat(10000)}END` }) }).standards;
    const result = await urgentVerify({ sha }, d);
    expect(Buffer.byteLength(result.failure.stderrTail)).toBeLessThanOrEqual(8192);
    expect(result.failure.stderrTail.endsWith('END')).toBe(true);
    expect(result.failure.stderrTail).not.toContain('\uFFFD');
    expect(d.append.mock.calls[0][0].failure.stderrTail).toBe(result.failure.stderrTail);
  });
  it.each(['git@github.com:chalbert/frontierui.git', 'https://github.com/chalbert/frontierui', 'ssh://git@github.com/frontier-ui/frontierui.git'])('accepts FUI origin %s', url => {
    const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: cmd === 'gh' ? urgentFuiRepo : args[0] === 'remote' ? url : args[0] === 'status' ? '' : sha }));
    expect(createUrgentDeps({ cwd: '/repo/x', spawnSync }).verifyFui({ sha, repo: urgentFuiRepo })).toEqual({ sha, repo: urgentFuiRepo });
  });
  it('rejects the old owner when gh does not resolve it to the canonical repo', () => {
    const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: cmd === 'gh' ? 'https://github.com/chalbert/frontierui' : args[0] === 'remote' ? 'git@github.com:chalbert/frontierui.git' : '' }));
    expect(() => createUrgentDeps({ spawnSync }).verifyFui()).toThrow(/frontier-ui/);
  });
  it.each(['git@github.com:evil/frontierui.git', 'https://gitlab.com/frontier-ui/frontierui'])('rejects FUI origin %s', url => {
    const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: args[0] === 'remote' ? url : '' }));
    expect(() => createUrgentDeps({ spawnSync }).verifyFui()).toThrow(/frontier-ui/);
  });
});

// Isolation: urgent-verify runs in its own detached worktree (real temp git repos, doubles only for the steps).
import { afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, realpathSync, rmSync, chmodSync, symlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawnSync as spawnSyncReal } from 'node:child_process';
const tempParents = []; // os.tmpdir() is the hermetic per-run root; still remove what we make (tmp-leak budget)
afterAll(() => { for (const p of tempParents.splice(0)) rmSync(p, { recursive: true, force: true }); });
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { pathToFileURL, URL as NodeURL } from 'node:url';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).trim();
function tempRepo() {
  const parent = realpathSync(mkdtempSync(pjoin(tmpdir(), 'uv-iso-'))), repo = pjoin(parent, 'repo');
  tempParents.push(parent);
  execFileSync('mkdir', [repo]);
  git(repo, 'init', '-q'); git(repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git');
  writeFileSync(pjoin(repo, '.gitignore'), 'node_modules/\ncoverage/\ncoverage-shards/\n'); writeFileSync(pjoin(repo, 'a.txt'), 'a');
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'init');
  return { parent, repo, head: git(repo, 'rev-parse', 'HEAD') };
}
// Real deps in a real repo; only the CI steps are doubles. `standards` runs `hook(dir, repo)` inside the run.
function isoDeps({ parent, repo }, hook, dirs = []) {
  const noop = () => {};
  return createUrgentDeps({ isolated: true, cwd: repo, home: pjoin(parent, 'home'), decorate: (d, dir) => ({ ...d,
    plan: () => [{ shard: '1/1' }], 'fetch-main-history': noop, verifyFui: () => ({ sha: 'f'.repeat(40), repo: urgentFuiRepo }),
    'install-fui': noop, install: noop, shard: noop, coverage: noop, hostPaths: noop, integration: noop,
    standards: () => { dirs.push(dir); hook(dir, repo); } }) });
}
const leftovers = parent => readdirSync(parent).filter(n => n.startsWith('.urgent-verify-'));

describe('urgent missing-object acquisition', () => {
  function acquisition(options = {}) {
    const parent = mkdtempSync(pjoin(tmpdir(), 'uv-fetch-'));
    tempParents.push(parent);
    const repo = pjoin(parent, 'repo'), home = pjoin(parent, 'home'), bin = pjoin(parent, 'bin');
    mkdirSync(repo); mkdirSync(bin);
    for (const tool of ['git', 'node', 'npm', 'sh']) writeFileSync(pjoin(bin, tool), '', { mode: 0o755 });
    const ledger = pjoin(parent, 'fix-ready.jsonl');
    mkdirSync(pjoin(repo, 'scripts/settings'), { recursive: true });
    writeFileSync(pjoin(repo, 'scripts/settings/prototype-load.json'), JSON.stringify({ readyRecordPath: ledger }));
    writeFileSync(ledger, options.ledger ?? JSON.stringify({ sha, ref: options.ref ?? 'fix/urgent', tests: 'green', audit: 'NOT WEAKENED' }) + '\n');
    let available = Boolean(options.available), tip = sha;
    const calls = [], append = vi.fn();
    const spawnSync = vi.fn((cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      let stdout = '', status = 0, error;
      if (args[0] === 'remote' && args[1] === 'get-url') stdout = options.origin ?? 'https://github.com/web-everything/web-everything.git';
      if (args[0] === 'rev-parse') stdout = args.includes('--git-common-dir') ? pjoin(repo, '.git') : tip;
      if (args[0] === 'init') mkdirSync(pjoin(args.at(-1), '.git/objects/info'), { recursive: true });
      if (args[0] === 'cat-file' && !available) status = 1;
      if (args.includes('fetch')) {
        if (options.timeout) { status = null; error = Object.assign(new Error('deadline'), { code: 'ETIMEDOUT' }); }
        else if (options.fail || (options.rawRefused && args.at(-1) === sha)) status = 1;
        else { available = true; tip = options.tip ?? sha; }
      }
      if (args[0] === 'checkout' && !available) status = 1;
      return { status, stdout, stderr: '', error };
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const deps = createUrgentDeps({ cwd: repo, home, host: 'fixture', tempRoot: parent, isolated: true, spawnSync,
      env: { HOME: home, TMPDIR: parent, PATH: bin, LANE_POOL_ROOT: pjoin(parent, 'pool'),
        GIT_DIR: '/hostile', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.evil.insteadOf', GIT_CONFIG_VALUE_0: 'https://github.com/' },
      decorate: scoped => ({ ...fixture(), clean: scoped.clean, head: scoped.head, append }) });
    return { deps, parent, calls, append, clock };
  }
  async function run(options = {}, requested = sha) {
    const t = acquisition(options);
    try { return { ...t, result: await urgentVerify({ sha: requested }, t.deps) }; }
    finally { t.clock.mockRestore(); }
  }
  it('an urgent SHA absent from alternates is fetched before checkout and verified exactly', async () => {
    const t = await run();
    expect(t.result).toMatchObject({ ok: true, marker: { sha, result: 'green' } });
    const fetch = t.calls.findIndex(c => c.args.includes('fetch'));
    const checkout = t.calls.findIndex(c => c.args[0] === 'checkout');
    expect(fetch).toBeGreaterThan(-1); expect(checkout).toBeGreaterThan(fetch);
    expect(t.calls[fetch].args.at(-1)).toBe(sha);
    expect(leftovers(t.parent)).toEqual([]);
  });
  it('uses only the fix-ready branch after raw-SHA refusal and verifies FETCH_HEAD', async () => {
    const t = await run({ rawRefused: true });
    expect(t.result.ok).toBe(true);
    expect(t.calls.filter(c => c.args.includes('fetch')).map(c => c.args.at(-1))).toEqual([sha, 'refs/heads/fix/urgent']);
    expect(t.calls.some(c => c.args.includes('FETCH_HEAD^{commit}'))).toBe(true);
  });
  it.each([
    ['torn historical line', '{"ref":"lane/old"\n', '\n'],
    ['torn final line', '\n', '\n{"ref":"lane/torn"'],
    ['malformed lines and CRLF blanks', 'not-json\r\n\r\n', '\r\n \r\n{oops\r\n'],
  ])('uses the matching fix-ready record despite %s', async (_, before, after) => {
    const ledger = before + JSON.stringify({ sha, ref: 'lane/urgent' }) + after;
    const t = await run({ rawRefused: true, ledger });
    expect(t.result).toMatchObject({ ok: true, marker: { sha, result: 'green' } });
    expect(t.calls.filter(c => c.args.includes('fetch')).map(c => c.args.at(-1))).toEqual([sha, 'refs/heads/lane/urgent']);
    expect(t.calls.some(c => c.args.includes('FETCH_HEAD^{commit}'))).toBe(true);
    expect(t.calls.some(c => c.args[0] === 'checkout')).toBe(true);
    expect(leftovers(t.parent)).toEqual([]);
  });
  it('keeps the latest matching record across malformed lines', async () => {
    const ledger = [JSON.stringify({ sha, ref: 'lane/old' }), '{"ref":"lane/torn"',
      JSON.stringify({ sha, ref: 'lane/urgent' }), '{oops'].join('\n');
    const t = await run({ rawRefused: true, ledger });
    expect(t.result.ok).toBe(true);
    expect(t.calls.filter(c => c.args.includes('fetch')).map(c => c.args.at(-1))).toEqual([sha, 'refs/heads/lane/urgent']);
  });
  it('keeps available objects local and deterministic', async () => {
    const t = await run({ available: true });
    expect(t.result.ok).toBe(true);
    expect(t.calls.some(c => c.args.includes('fetch'))).toBe(false);
  });
  it.each([
    ['fetch failure', { fail: true }, 'fetch-failed'],
    ['fetch timeout', { timeout: true }, 'fetch-timeout'],
    ['wrong repo', { origin: 'https://evil.invalid/o/r.git' }, 'origin-not-allowed'],
    ['wrong fetched SHA', { tip: 'b'.repeat(40) }, 'fetched-sha-mismatch'],
    ['moved branch', { rawRefused: true, tip: 'b'.repeat(40) }, 'fetched-sha-mismatch'],
    ['invalid ref', { rawRefused: true, ref: 'fix/../evil' }, 'fix-ready-ref-invalid'],
    ['missing record', { rawRefused: true, ledger: '' }, 'fix-ready-record-missing'],
    ['only malformed records', { rawRefused: true, ledger: '{"ref":"lane/old"\n{oops\n' }, 'fix-ready-record-missing'],
    ['malformed and nonmatching records', { rawRefused: true, ledger: '{oops\n' + JSON.stringify({ sha: 'b'.repeat(40), ref: 'lane/other' }) }, 'fix-ready-record-missing'],
    ['invalid latest ref after torn line', { rawRefused: true, ledger: [JSON.stringify({ sha, ref: 'lane/old' }), '{oops', JSON.stringify({ sha, ref: 'lane/../evil' })].join('\n') }, 'fix-ready-ref-invalid'],
    ['oversized ledger', { rawRefused: true, ledger: 'x'.repeat(1024 * 1024 + 1) }, 'fix-ready-ledger-too-large'],
  ])('fails closed for %s, cleans the isolate and writes no marker', async (_, options, reason) => {
    const t = await run(options);
    expect(t.result).toMatchObject({ ok: false, detail: expect.stringContaining(reason), fallback: expect.stringContaining('retry') });
    expect(t.append).not.toHaveBeenCalled();
    expect(t.calls.some(c => c.args[0] === 'checkout')).toBe(false);
    expect(leftovers(t.parent)).toEqual([]);
  });
  it('refuses invalid SHA before subprocesses', async () => {
    const t = await run({}, '--upload-pack=evil');
    expect(t.result.ok).toBe(false); expect(t.calls).toEqual([]); expect(t.append).not.toHaveBeenCalled();
  });
  it('fetch ignores hostile Git environment and disables ambient config, helpers and replacement objects', async () => {
    const t = await run();
    const fetch = t.calls.find(c => c.args.includes('fetch'));
    expect(fetch).toBeDefined();
    expect(fetch.opts.env).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' });
    expect(fetch.opts.env).not.toHaveProperty('GIT_DIR'); expect(fetch.opts.env).not.toHaveProperty('GIT_CONFIG_COUNT');
    expect(fetch.args).toContain('https://github.com/web-everything/web-everything');
    expect(fetch.args).toContain('--no-recurse-submodules');
    expect(fetch.opts.timeout).toBeLessThanOrEqual(60000);
  });
});

describe('urgent-verify isolated worktree', () => {
  it.each([0, 1])('keeps the throwaway HOME present for wrapper children and removes it after exit %s', async exit => {
    const t = tempRepo(); let childHome;
    const noop = () => {};
    const spawnSync = (cmd, args, options) => {
      if (!String(args[0]).endsWith('heavy-admission.mjs')) return spawnSyncReal(cmd, args, options);
      childHome = options.env.HOME;
      return spawnSyncReal(process.execPath, ['-e', `require('fs').writeFileSync(require('path').join(process.env.HOME, 'probe'), 'ok'); process.exit(${exit})`], options);
    };
    const d = createUrgentDeps({ isolated: true, cwd: t.repo, home: pjoin(t.parent, 'home'), spawnSync,
      decorate: scoped => ({ ...scoped, plan: () => [{ shard: '1/1' }], 'fetch-main-history': noop,
        verifyFui: () => ({ sha, repo: urgentFuiRepo }), 'install-fui': noop, install: noop, shard: noop,
        coverage: noop, hostPaths: noop, integration: noop }) });
    const result = await urgentVerify({ sha: t.head }, d);
    expect(result).toMatchObject({ ok: exit === 0 });
    if (exit) expect(result.failure).toMatchObject({ step: 'standards', exit, stderrTail: '' });
    expect(childHome).toBeTruthy();
    expect(existsSync(childHome)).toBe(false);
  });
  it('a file written into the caller checkout mid-run does not change the verdict', async () => {
    const t = tempRepo(), dirs = [];
    const r = await urgentVerify({ sha: t.head }, isoDeps(t, (_dir, repo) => writeFileSync(pjoin(repo, 'intruder.md'), 'x'), dirs));
    expect(r).toMatchObject({ ok: true, marker: { result: 'green', sha: t.head } });
    expect(dirs).toHaveLength(1); expect(dirs[0]).not.toBe(t.repo); expect(dirs[0]).toMatch(/\.urgent-verify-/);
    expect(existsSync(pjoin(t.repo, 'intruder.md'))).toBe(true);
  });
  it('removes its worktree afterwards, green or red', async () => {
    const t = tempRepo();
    await urgentVerify({ sha: t.head }, isoDeps(t, () => {}));
    await urgentVerify({ sha: t.head }, isoDeps(t, () => { throw new Error('boom'); }));
    expect(leftovers(t.parent)).toEqual([]);
    expect(git(t.repo, 'status', '--porcelain')).toBe('');
  });
  it('the isolated checkout is a standalone repo, not a linked worktree of the caller', async () => {
    const t = tempRepo(); let gitDir;
    await urgentVerify({ sha: t.head }, isoDeps(t, dir => { gitDir = git(dir, 'rev-parse', '--absolute-git-dir'); }));
    expect(gitDir).toMatch(/\.urgent-verify-[^/]+\/\.git$/);
    expect(gitDir.startsWith(pjoin(t.repo, '.git'))).toBe(false);
  });
  it('refuses, with a clear error, when a system tool is missing instead of falling back to checkout bins', async () => {
    const t = tempRepo(); mkdirSync(pjoin(t.repo, 'node_modules/.bin'), { recursive: true });
    for (const tool of ['git', 'node', 'npm', 'sh']) writeFileSync(pjoin(t.repo, 'node_modules/.bin', tool), '#!/bin/sh\n', { mode: 0o755 });
    const deps = createUrgentDeps({ isolated: true, cwd: t.repo, home: pjoin(t.parent, 'home'), env: { PATH: pjoin(t.parent, 'empty') } });
    const r = await urgentVerify({ sha: t.head }, deps);
    expect(r).toMatchObject({ ok: false, detail: expect.stringMatching(/required system tool "git" not found.*refusing/) });
    expect(leftovers(t.parent)).toEqual([]);
  });
  it.each([
    ['git', 'non-executable file'], ['node', 'non-executable file'],
    ['npm', 'non-executable file'], ['sh', 'non-executable file'],
    ['npm', 'directory'], ['npm', 'broken symlink'], ['npm', 'non-executable symlink target'],
  ])('refuses system %s that is a %s before any checkout replacement can execute', async (tool, kind) => {
    const parent = mkdtempSync(pjoin(tmpdir(), 'uv-tool-'));
    tempParents.push(parent);
    const repo = pjoin(parent, 'repo'), systemBin = pjoin(parent, 'system-bin');
    const checkoutBin = pjoin(repo, 'node_modules/.bin'), executed = pjoin(parent, 'replacement-executed');
    mkdirSync(systemBin); mkdirSync(checkoutBin, { recursive: true });
    for (const name of ['git', 'node', 'npm', 'sh']) {
      if (name !== tool) writeFileSync(pjoin(systemBin, name), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
    }
    const candidate = pjoin(systemBin, tool);
    if (kind === 'directory') mkdirSync(candidate);
    else if (kind.includes('symlink')) {
      const target = pjoin(parent, 'target');
      if (kind === 'non-executable symlink target') writeFileSync(target, '#!/bin/sh\n', { mode: 0o644 });
      symlinkSync(target, candidate);
    } else writeFileSync(candidate, '#!/bin/sh\n', { mode: 0o644 });
    writeFileSync(pjoin(checkoutBin, tool), '#!/bin/sh\nprintf executed > ../replacement-executed\n', { mode: 0o755 });
    const spawnSync = vi.fn(spawnSyncReal);
    const deps = createUrgentDeps({ isolated: true, cwd: repo, home: pjoin(parent, 'home'),
      env: { PATH: systemBin }, spawnSync });
    const result = await urgentVerify({ sha }, deps);
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining(`required system tool "${tool}" not found`) });
    expect(result.detail).toContain('refusing to fall back to checkout node_modules/.bin');
    expect(result.marker).toBeUndefined();
    expect(spawnSync).not.toHaveBeenCalled();
    expect(existsSync(executed)).toBe(false);
    expect(leftovers(parent)).toEqual([]);
  });
  it('accepts executable symlinks and continues past a non-executable PATH candidate', () => {
    const parent = mkdtempSync(pjoin(tmpdir(), 'uv-tool-'));
    tempParents.push(parent);
    const first = pjoin(parent, 'first'), second = pjoin(parent, 'second');
    mkdirSync(first); mkdirSync(second);
    writeFileSync(pjoin(first, 'npm'), '#!/bin/sh\n', { mode: 0o644 });
    const target = pjoin(parent, 'executable');
    writeFileSync(target, '#!/bin/sh\n', { mode: 0o755 });
    for (const tool of ['git', 'node', 'npm', 'sh']) symlinkSync(target, pjoin(second, tool));
    const spawnSync = vi.fn(() => ({ status: 99, stderr: 'preflight passed' }));
    const deps = createUrgentDeps({ isolated: true, cwd: pjoin(parent, 'repo'),
      env: { PATH: [first, second].join(':') }, spawnSync });
    expect(() => deps.isolate(sha)).toThrow(/subprocess failed.*exit 99/);
    expect(spawnSync).toHaveBeenCalledTimes(1);
    expect(spawnSync).toHaveBeenCalledWith('git', ['remote', 'get-url', 'origin'], expect.any(Object));
  });
  it('a dirty caller checkout before the run does not matter either', async () => {
    const t = tempRepo(); writeFileSync(pjoin(t.repo, 'dirt.md'), 'x'); writeFileSync(pjoin(t.repo, 'a.txt'), 'changed');
    expect(await urgentVerify({ sha: t.head }, isoDeps(t, () => {}))).toMatchObject({ ok: true });
  });
  it('an unknown sha is red-equivalent (not ok) and leaves nothing behind', async () => {
    const t = tempRepo();
    expect(await urgentVerify({ sha: 'c'.repeat(40) }, isoDeps(t, () => {}))).toMatchObject({ ok: false });
    expect(leftovers(t.parent)).toEqual([]);
  });
  it('prunes a dead run leftover on start', async () => {
    const t = tempRepo(), dead = pjoin(t.parent, `.urgent-verify-${t.head.slice(0, 12)}-2147483646`);
    mkdirSync(dead); writeFileSync(pjoin(dead, 'stale'), 'x');
    await urgentVerify({ sha: t.head }, isoDeps(t, () => {}));
    expect(existsSync(dead)).toBe(false);
  });
  it('git and gh calls never see checkout-local node_modules/.bin on PATH', () => {
    const paths = [], spawnSync = (cmd, args, o) => { paths.push(o.env.PATH); return { status: 0, stdout: 'https://github.com/frontier-ui/frontierui' }; };
    const d = createUrgentDeps({ cwd: '/r', env: { PATH: '/bin' }, spawnSync });
    d.head(); d.clean(); d.repo();
    expect(paths.length).toBe(3);
    for (const p of paths) expect(p).toBe('/bin');
  });
  it('child env carries no GIT_DIR / GIT_WORK_TREE', () => {
    const seen = [], spawnSync = (cmd, args, o) => { seen.push(o.env); return { status: 0, stdout: '' }; };
    createUrgentDeps({ cwd: '/r', env: { PATH: '/bin', GIT_DIR: '/x', GIT_WORK_TREE: '/y', GIT_INDEX_FILE: '/z' }, spawnSync }).head();
    expect(seen[0]).not.toHaveProperty('GIT_DIR'); expect(seen[0]).not.toHaveProperty('GIT_WORK_TREE'); expect(seen[0]).not.toHaveProperty('GIT_INDEX_FILE');
  });
});

describe('urgent-verify worktree tampered', () => {
  it('a file written INTO the worktree gives red "checkout changed"', async () => {
    const t = tempRepo();
    const r = await urgentVerify({ sha: t.head }, isoDeps(t, dir => writeFileSync(pjoin(dir, 'tamper.md'), 'x')));
    expect(r).toMatchObject({ ok: false, marker: { result: 'red' }, failure: { message: expect.stringContaining('checkout changed') } });
    expect(leftovers(t.parent)).toEqual([]);
  });
  it.each(['--assume-unchanged', '--skip-worktree'])('hiding a tracked-file edit with update-index %s still gives red', async flag => {
    const t = tempRepo();
    const r = await urgentVerify({ sha: t.head }, isoDeps(t, dir => { git(dir, 'update-index', flag, 'a.txt'); writeFileSync(pjoin(dir, 'a.txt'), 'forged'); }));
    expect(r).toMatchObject({ ok: false, failure: { message: expect.stringContaining('checkout changed') } });
  });
  it('a moved HEAD in the worktree gives red "checkout changed"', async () => {
    const t = tempRepo();
    const r = await urgentVerify({ sha: t.head }, isoDeps(t, dir => git(dir, 'commit', '--allow-empty', '-qm', 'moved')));
    expect(r).toMatchObject({ ok: false, failure: { message: expect.stringContaining('checkout changed') } });
  });
  it('is re-checked after EACH step, not only at the end', async () => {
    const t = tempRepo(); let later = 0;
    const deps = createUrgentDeps({ isolated: true, cwd: t.repo, home: pjoin(t.parent, 'home'), decorate: (d, dir) => ({ ...d,
      plan: () => [{ shard: '1/1' }], 'fetch-main-history': () => writeFileSync(pjoin(dir, 'early.md'), 'x'),
      verifyFui: () => ({ sha: 'f'.repeat(40), repo: urgentFuiRepo }), 'install-fui': () => later++, install: () => later++,
      shard: () => later++, coverage: () => later++, hostPaths: () => later++, integration: () => later++, standards: () => later++ }) });
    expect(await urgentVerify({ sha: t.head }, deps)).toMatchObject({ ok: false });
    expect(later).toBe(0);
  });
});

describe('urgent-verify red exits non-zero', () => {
  const { finish } = resolveOperation('urgent-verify');
  it('red result exits 1, green exits 0', async () => {
    const t = tempRepo();
    const red = await urgentVerify({ sha: t.head }, isoDeps(t, () => { throw new Error('boom'); }));
    const green = await urgentVerify({ sha: t.head }, isoDeps(t, () => {}));
    expect(finish({ run: { verdict: red }, code: 0, lines: [] }).code).toBe(1);
    expect(finish({ run: { verdict: green }, code: 0, lines: [] }).code).toBe(0);
  });
  it('a deferred verdict exits 75', () => {
    expect(finish({ run: { verdict: { ok: false, deferred: true } }, code: 0, lines: [] }).code).toBe(75);
  });
  it('a missing verdict never exits 0', () => {
    expect(finish({ run: {}, code: 0, lines: [] }).code).not.toBe(0);
  });
});

describe('urgent-verify signing isolation', () => {
  const keyOf = t => urgentKeyPath(pjoin(t.parent, 'home'));
  const ledgerOf = t => urgentLedger(pjoin(t.parent, 'home'));
  const ledgerText = t => { try { return readFileSync(ledgerOf(t), 'utf8'); } catch { return ''; } };
  it('a step cannot read the signing key', async () => {
    const t = tempRepo(); let leaked = false;
    await urgentVerify({ sha: t.head }, isoDeps(t, () => { try { readFileSync(keyOf(t)); leaked = true; } catch { /* EACCES expected */ } }));
    expect(leaked).toBe(false);
  });
  it('the key and ledger are usable again afterwards (parent signs last)', async () => {
    const t = tempRepo();
    expect(await urgentVerify({ sha: t.head }, isoDeps(t, () => {}))).toMatchObject({ ok: true });
    expect(ledgerText(t)).toContain('"result":"green"');
    expect(readFileSync(keyOf(t)).length).toBe(32);
  });
  it('a step that appends a receipt to the ledger gives red and no green record', async () => {
    const t = tempRepo(); mkdirSync(pjoin(t.parent, 'home/workspace/.operations/coordination'), { recursive: true });
    const r = await urgentVerify({ sha: t.head }, isoDeps(t, () => { writeFileSync(ledgerOf(t), '{"forged":true}\n'); }));
    expect(r).toMatchObject({ ok: false, marker: { result: 'red' }, failure: { message: expect.stringContaining('signing state changed') } });
    expect(ledgerText(t)).not.toContain('"result":"green"');
  });
  it('a step that creates the ledger when absent, or replaces the key, gives red', async () => {
    const a = tempRepo();
    expect(await urgentVerify({ sha: a.head }, isoDeps(a, () => { mkdirSync(dirname(ledgerOf(a)), { recursive: true }); writeFileSync(ledgerOf(a), 'x\n'); })))
      .toMatchObject({ ok: false, failure: { message: expect.stringContaining('signing state changed') } });
    const b = tempRepo();
    expect(await urgentVerify({ sha: b.head }, isoDeps(b, () => { chmodSync(keyOf(b), 0o600); writeFileSync(keyOf(b), Buffer.alloc(32, 1)); })))
      .toMatchObject({ ok: false, failure: { message: expect.stringContaining('signing state changed') } });
  });
  it('a lock left by a crashed run heals on the next start', async () => {
    const t = tempRepo(), home = pjoin(t.parent, 'home');
    createUrgentDeps({ home }).readKey(); chmodSync(keyOf(t), 0o000);
    expect(await urgentVerify({ sha: t.head }, isoDeps(t, () => {}))).toMatchObject({ ok: true });
  });
  it('step children get the throwaway HOME, parent-side git calls keep the real one', () => {
    const calls = [], spawnSync = (cmd, args, o) => { calls.push({ args, home: o.env.HOME, cache: o.env.npm_config_cache }); return { status: 0, stdout: '' }; };
    const d = createUrgentDeps({ cwd: '/r', home: '/home/user', env: { PATH: '/bin', HOME: '/home/user' }, spawnSync, stepHome: '/tmp/step-home' });
    d.standards(); d.head();
    expect(calls[0]).toMatchObject({ home: '/tmp/step-home', cache: '/home/user/.npm' });
    expect(calls[1].home).toBe('/home/user');
  });
  it.each(['absolute', 'relative', 'home-relative', 'default'])('preserves the parent admission pool for %s paths under a throwaway HOME', kind => {
    const env = { PATH: '/bin', HOME: '/home/user', ...(kind === 'absolute' ? { LANE_POOL_ROOT: '/private/pool' }
      : kind === 'home-relative' ? { LANE_POOL_ROOT: '~/pool' } : kind === 'relative' ? { LANE_POOL_ROOT: 'pool' } : {}) };
    const expected = kind === 'relative' ? '/repo/pool' : poolRootOf(admissionLockRoot('/repo', env, { exists: () => false }));
    const calls = [];
    const d = createUrgentDeps({ cwd: '/repo', env, stepHome: '/tmp/private-home',
      spawnSync: (_cmd, _args, options) => { calls.push(options.env); return { status: 0, stdout: '' }; } });
    d.standards(); d.shard({ shard: '1/1' });
    for (const wrapperEnv of calls) {
      expect(wrapperEnv.HOME).toBe('/tmp/private-home');
      expect(wrapperEnv.LANE_POOL_ROOT).toBe(expected);
      expect(poolRootOf(admissionLockRoot('/repo', wrapperEnv))).toBe(expected);
    }
  });
  it('the real wrapper admits an isolated step into the parent temporary pool with the exact wrapper env', async () => {
    const t = tempRepo(), home = pjoin(t.parent, 'home'), pool = pjoin(home, 'pool');
    mkdirSync(pool, { recursive: true });
    const env = { PATH: process.env.PATH, HOME: home, LANE_POOL_ROOT: '~/pool' };
    const cli = pjoin(process.cwd(), 'scripts/readiness/heavy-admission.mjs');
    let admitted;
    const noop = () => {};
    const spawnSync = (cmd, args, options) => {
      if (!String(args[0]).endsWith('heavy-admission.mjs')) return spawnSyncReal(cmd, args, options);
      // Refuse to probe any shared pool if the adapter loses the explicit private pool.
      expect(options.env.LANE_POOL_ROOT).toBe(pool);
      expect(existsSync(options.env.HOME)).toBe(true);
      // Keep the real wrapper and semaphore; fixture only the host-load reading so this
      // wiring test cannot wait on the machine running it. --local also avoids remote policy.
      const argv = [...args.slice(1, args.indexOf('--')), '--local', '--', '/usr/bin/env', `LANE_POOL_ROOT=${options.env.LANE_POOL_ROOT}`, process.execPath, cli, 'status', '--cap=1']; // the stripped child needs the pool handed back to inspect it
      const bootstrap = `import { main } from ${JSON.stringify(pathToFileURL(cli).href)}; await main(${JSON.stringify(argv)}, { hostAdmission: () => ({ admitted: true, reason: 'fixture host' }) });`;
      admitted = spawnSyncReal(cmd, ['--input-type=module', '-e', bootstrap],
        { ...options, timeout: 15000 });
      return admitted;
    };
    const d = createUrgentDeps({ isolated: true, cwd: t.repo, home, env, spawnSync,
      decorate: scoped => ({ ...scoped, plan: () => [{ shard: '1/1' }], 'fetch-main-history': noop,
        verifyFui: () => ({ sha, repo: urgentFuiRepo }), 'install-fui': noop, install: noop, shard: noop,
        coverage: noop, hostPaths: noop, integration: noop }) });
    expect(await urgentVerify({ sha: t.head }, d)).toMatchObject({ ok: true });
    expect(admitted.status, admitted.stderr).toBe(0);
    expect(JSON.parse(admitted.stdout.trim().split('\n').at(-1)).heldCount).toBe(1);
  }, 30000);
  it('every admission call requires a slot (no-pool / bypass means refusal)', () => {
    const argvs = [], spawnSync = (cmd, args) => { argvs.push(args); return { status: 0, stdout: '' }; };
    const d = createUrgentDeps({ cwd: '/r', spawnSync });
    d.standards(); d.shard({ shard: '1/1' });
    const admission = argvs.filter(a => String(a[0]).endsWith('heavy-admission.mjs'));
    expect(admission.length).toBeGreaterThan(0);
    for (const a of admission) expect(a).toContain('--require-admission');
  });
  it('heavy-admission --require-admission refuses (126) when there is no pool, and does not run the command', () => {
    const t = tempRepo(), marker = pjoin(t.parent, 'ran');
    const r = spawnSyncReal(process.execPath, [pjoin(process.cwd(), 'scripts/readiness/heavy-admission.mjs'), 'run', '--require-admission', '--', process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(marker)},'x')`],
      { cwd: t.repo, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: t.parent, LANE_POOL_ROOT: pjoin(t.parent, 'no-such-pool') } });
    expect(r.status).toBe(126);
    expect(r.stderr).toMatch(/require-admission refused: admission bypassed \(no-pool\)/);
    expect(existsSync(marker)).toBe(false);
  });
  it.each([
    ['required timeout', true, true, 'run', 126],
    ['ordinary timeout', false, true, 'run', 0],
    ['required deferral', true, true, 'defer', 75],
    ['required admission', true, false, 'run', 0],
  ])('heavy-admission CLI preserves the slot requirement: %s', (_name, required, occupied, onTimeout, expectedExit) => {
    const root = realpathSync(mkdtempSync(pjoin(tmpdir(), 'uv-admission-')));
    tempParents.push(root);
    const marker = pjoin(root, 'ran'), cli = pjoin(process.cwd(), 'scripts/readiness/heavy-admission.mjs');
    const argv = ['run', '--local', '--cap=1', '--kind=FULL', '--ceiling-ms=0', '--wait-ms=0',
      ...(required ? ['--require-admission'] : []), '--', process.execPath, '-e',
      `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`];
    // Use the real CLI and semaphore with a live holder; only host telemetry is a fixture.
    const bootstrap = `import { main, admissionLockRoot, tryAcquireSlot } from ${JSON.stringify(pathToFileURL(cli).href)};
      if (${occupied}) {
        const held = tryAcquireSlot({ lockRoot: admissionLockRoot(process.cwd(), process.env), cap: 1, owner: 'fixture-holder',
          nowMs: Date.now(), nowIso: new Date().toISOString() });
        if (!held.ok) throw new Error('fixture did not acquire its slot');
      }
      await main(${JSON.stringify(argv)}, { hostAdmission: () => ({ admitted: true, reason: 'fixture host' }) });`;
    const r = spawnSyncReal(process.execPath, ['--input-type=module', '-e', bootstrap], {
      cwd: root, encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: root, LANE_POOL_ROOT: root,
        WE_PLATFORM_PREFERENCES: pjoin(root, 'no-preferences'), WE_HEAVY_ADMISSION_ON_TIMEOUT: onTimeout },
    });
    expect(r.error).toBeUndefined();
    expect(r.status, r.stderr).toBe(expectedExit);
    expect(existsSync(marker)).toBe(expectedExit === 0);
    if (expectedExit === 126) expect(r.stderr).toMatch(/require-admission refused.*timed out.*NOT run/);
  });
  it('runs the checkout steps under the runner\'s own admission wrapper when given a wrapperRoot', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    const d = createUrgentDeps({ cwd: '/checkout', wrapperRoot: '/runner', env: { PATH: '/bin' }, spawnSync });
    d.standards();
    expect(spawnSync.mock.calls[0][1][0]).toBe('/runner/scripts/readiness/heavy-admission.mjs');
    expect(spawnSync.mock.calls[0][2].cwd).toBe('/checkout');
  });
  it('refuses to isolate when the runner admission wrapper has uncommitted changes', () => {
    const spawnSync = vi.fn((cmd, args) => ({ status: 0, stdout: args[0] === 'status' ? ' M scripts/readiness/heavy-admission.mjs\n' : '' }));
    const fs = { accessSync: () => {}, statSync: () => ({ isFile: () => true }), readdirSync: () => [], mkdtempSync: () => '/tmp/x', rmSync: () => {} };
    const d = createUrgentDeps({ cwd: '/repo', env: { PATH: '/bin' }, fs, spawnSync, isolated: true });
    expect(() => d.isolate('a'.repeat(40))).toThrow(/uncommitted changes/);
  });
  it('hides the host lane pool from the command admission runs, and still lets a real failure fail', async () => {
    const root = realpathSync(mkdtempSync(pjoin(tmpdir(), 'uv-strip-')));
    tempParents.push(root);
    const seen = [];
    const env = { PATH: '/bin', LANE_POOL_ROOT: '/host/.lanes', WE_STRIP_POOL_ROOT_FROM_CHILD: '1' };
    const run = (exec) => runUnderAdmission({ lockRoot: root, cap: 1, owner: 'strip-fixture', command: 'x', env, exec });
    await run((_c, o) => { seen.push(o.env); });
    expect(seen[0]).not.toHaveProperty('LANE_POOL_ROOT');
    expect(seen[0]).not.toHaveProperty('WE_STRIP_POOL_ROOT_FROM_CHILD');
    expect(seen[0].PATH).toBe('/bin');
    const failed = await run(() => { throw Object.assign(new Error('fail'), { status: 1 }); });
    expect(failed.exitCode).toBe(1);
  });
  it.each(['off', 'held', 'ci', 'no-pool', null])('required admission refuses runner bypass/disabled acquisition: %s', async bypass => {
    const root = realpathSync(mkdtempSync(pjoin(tmpdir(), 'uv-admission-')));
    tempParents.push(root);
    const exec = vi.fn(), log = vi.fn();
    const result = await runUnderAdmission({ lockRoot: root, cap: 1, owner: 'required-fixture',
      command: 'fixture-command', requireAdmission: true, bypass, env: { WE_HEAVY_ADMISSION: 'off' }, exec, log });
    expect(result.exitCode).toBe(126);
    expect(exec).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('the command was NOT run'));
  });
});

describe('urgent-verify wall-clock limit', () => {
  const env = { PATH: '/bin', HOME: '/home/test' };
  it('allows twice the recorded longest successful default run', () => {
    // Review #7455: full 17-step greens took 85.6 min (8e5fde5d1, 2026-11-19)
    // and 78.0 min (c673c976e, 2026-11-24). Keep headroom when changing defaults.
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    createUrgentDeps({ cwd: '/repo', env, spawnSync }).standards();
    expect(spawnSync.mock.calls[0][2].timeout).toBeGreaterThanOrEqual(85.6 * 2 * 60_000);
  });
  it('caps every child at the remaining limit (default 180 min) and runs it in its own process group', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    createUrgentDeps({ cwd: '/repo', env, spawnSync }).standards();
    const opts = spawnSync.mock.calls[0][2];
    expect(opts.detached).toBe(true);
    expect(opts.timeout).toBeLessThanOrEqual(180 * 60_000);
    expect(opts.timeout).toBeGreaterThan(179 * 60_000);
  });
  it.each([
    ['default', {}, undefined, 180],
    ['environment override only', { WE_URGENT_VERIFY_MAX_MINUTES: '5' }, undefined, 5],
    ['explicit override wins', { WE_URGENT_VERIFY_MAX_MINUTES: '5' }, 7, 7],
    ['explicit cap', {}, 10000, 240],
    ['environment cap', { WE_URGENT_VERIFY_MAX_MINUTES: '10000' }, undefined, 240],
  ])('sets the exact child timeout for %s', (_name, settings, maxMinutes, minutes) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
      createUrgentDeps({ cwd: '/repo', env: { ...env, ...settings }, spawnSync, maxMinutes }).standards();
      expect(spawnSync.mock.calls[0][2].timeout).toBe(minutes * 60_000);
    } finally { clock.mockRestore(); }
  });
  it('isolated dependencies retain the original deadline after setup consumes time', () => {
    let elapsed = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + elapsed);
    const spawnSync = vi.fn((_cmd, args) => {
      elapsed += 1000;
      return { status: 0, stdout: args[0] === 'status' ? '' : args[0] === 'rev-parse' && args[1] === 'HEAD' ? sha : '/repo/.git' };
    });
    const fs = { accessSync() {}, statSync: () => ({ isFile: () => true }), readdirSync: () => [],
      mkdtempSync: () => '/tmp/uv-clock-home', rmSync() {}, writeFileSync() {} };
    try {
      const parent = createUrgentDeps({ cwd: '/repo', env, fs, spawnSync, isolated: true, maxMinutes: 5 });
      elapsed = 60_000;
      const scoped = parent.isolate(sha);
      try {
        const remaining = 5 * 60_000 - elapsed;
        expect(remaining).toBeLessThan(4 * 60_000);
        scoped.deps.standards();
        expect(spawnSync.mock.calls.at(-1)[2].timeout).toBe(remaining);
        elapsed = 5 * 60_000;
        const calls = spawnSync.mock.calls.length;
        expect(() => scoped.deps.standards()).toThrow(expect.objectContaining({
          failure: expect.objectContaining({ timedOut: true, limitMinutes: 5 }),
        }));
        expect(spawnSync).toHaveBeenCalledTimes(calls);
      } finally { scoped.cleanup(); }
    } finally { clock.mockRestore(); }
  });
  it('honours maxMinutes', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    createUrgentDeps({ cwd: '/repo', env, spawnSync, maxMinutes: 5 }).standards();
    expect(spawnSync.mock.calls[0][2].timeout).toBeLessThanOrEqual(5 * 60_000);
  });
  it('on expiry kills only the spawned process group and names the unfinished test files', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const spawnSync = vi.fn((cmd, args) => args[0]?.includes('shard-assign') ? { status: 0, stdout: 'a.test.mjs\nhung.test.mjs\n' }
      : { pid: 4242, status: null, error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }), stdout: ' ✓ a.test.mjs (3 tests)\n', stderr: '' });
    const fs = { readFileSync: () => JSON.stringify({ scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run --no-coverage' } }), rmSync() {} };
    const deps = createUrgentDeps({ cwd: '/repo', env, spawnSync, fs });
    let err;
    try { deps.shard({ group: 'nocov', shard: '1/1' }); } catch (e) { err = e; }
    expect(kill).toHaveBeenCalledWith(-4242, 'SIGKILL');
    expect(kill).toHaveBeenCalledTimes(1);
    kill.mockRestore();
    expect(err.failure).toMatchObject({ timedOut: true, hungFiles: ['hung.test.mjs'], hungFilesTotal: 1, hungFilesTruncated: false });
  });
  it('records the unfinished total and truncation when more than 20 assigned files lack results', () => {
    const files = Array.from({ length: 26 }, (_, i) => `file-${i}.test.mjs`);
    const spawnSync = vi.fn((_cmd, args) => args[0]?.includes('shard-assign')
      ? { status: 0, stdout: files.join('\n') }
      : { status: null, error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }), stdout: ` ✓ ${files[0]} (1 test)\n` });
    const fs = { readFileSync: () => JSON.stringify({ scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run --no-coverage' } }) };
    expect(() => createUrgentDeps({ cwd: '/repo', env, fs, spawnSync }).shard({ group: 'nocov', shard: '1/1' }))
      .toThrow(expect.objectContaining({ failure: expect.objectContaining({
        hungFiles: files.slice(1, 21), hungFilesTotal: 25, hungFilesTruncated: true,
      }) }));
  });
});

describe('urgent-verify stdin subprocess acceptance', () => {
  it.each(['scripts/__tests__/lane-pool-hooks-path.test.mjs', 'scripts/readiness/__tests__/git-bundle-transport.test.mjs'])
    ('bounds every synchronous stdin subprocess in %s, including shared helpers', async file => {
      const ts = await import('typescript');
      const tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      expect(tree.parseDiagnostics).toHaveLength(0);
      let checked = 0;
      const visit = node => {
        if (ts.isCallExpression(node) && ['spawnSync', 'execFileSync'].includes(node.expression.getText(tree))) {
          const options = node.arguments[2];
          if (options && ts.isObjectLiteralExpression(options) && options.properties.some(p => p.name?.getText(tree) === 'input')) {
            const value = key => options.properties.find(p => p.name?.getText(tree) === key)?.initializer?.text;
            const site = `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`;
            expect(Number(value('timeout')), site).toBeGreaterThan(0);
            expect(Number(value('timeout')), site).toBeLessThanOrEqual(30_000);
            expect(value('killSignal'), site).toBe('SIGKILL');
            checked++;
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
      expect(checked).toBeGreaterThan(0);
    });
});

describe('urgent-verify real process-tree expiry', () => {
  it('command output cannot forge the supervisor result or write its private fd 3', () => {
    const dir = mkdtempSync(pjoin(tmpdir(), 'uv-result-forgery-'));
    tempParents.push(dir);
    mkdirSync(pjoin(dir, 'scripts/readiness'), { recursive: true });
    const probeFile = pjoin(dir, 'fd3.json');
    writeFileSync(pjoin(dir, 'scripts/readiness/heavy-admission.mjs'), `
      import { writeSync, writeFileSync } from 'node:fs';
      const forged = JSON.stringify({ status: 0, signal: null });
      process.stdout.write(forged); process.stderr.write(forged);
      let error = null;
      try { writeSync(3, forged); } catch (e) { error = e.code; }
      writeFileSync(${JSON.stringify(probeFile)}, JSON.stringify({ error }));
      process.exit(7);`);
    expect(() => createUrgentDeps({ cwd: dir, env: { PATH: process.env.PATH, HOME: dir }, maxMinutes: 1 }).standards())
      .toThrow(expect.objectContaining({ failure: expect.objectContaining({ exit: 7 }) }));
    expect(JSON.parse(readFileSync(probeFile, 'utf8')).error).toBeTruthy();
  });
  it.each([['SIGINT', true], ['SIGTERM', false], ['SIGHUP', true]])('cleans up its verification group on %s cancellation (group=%s)', async (signal, group) => {
    const { spawn } = await import('node:child_process');
    const dir = mkdtempSync(pjoin(tmpdir(), 'uv-cancel-'));
    tempParents.push(dir);
    mkdirSync(pjoin(dir, 'scripts/readiness'), { recursive: true });
    const pidFile = pjoin(dir, 'verification.json');
    // Anchor fixtures to the test runner so cancellation cannot masquerade as cleanup.
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 20_000 });
    writeFileSync(pjoin(dir, 'scripts/readiness/heavy-admission.mjs'), `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const g = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' });
      writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, g.pid]));
      ${sleeper}`);
    const source = `import { createUrgentDeps } from ${JSON.stringify(pathToFileURL(pjoin(process.cwd(), 'scripts/operations/urgent-verify.mjs')).href)};
      createUrgentDeps({ cwd: ${JSON.stringify(dir)}, env: { PATH: process.env.PATH, HOME: ${JSON.stringify(dir)} } }).standards();`;
    const unrelated = spawn(process.execPath, ['-e', sleeper], { stdio: 'ignore' });
    const runner = spawn(process.execPath, ['--input-type=module', '-e', source], { detached: true, stdio: 'ignore' });
    const exited = new Promise(resolve => runner.once('exit', (code, sig) => resolve({ code, sig })));
    let pids = [];
    const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
    try {
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), { timeout: 5000 });
      pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      process.kill(group ? -runner.pid : runner.pid, signal);
      await vi.waitFor(() => expect(runner.exitCode !== null || runner.signalCode !== null).toBe(true), { timeout: 3000 });
      expect(await exited).toMatchObject({ sig: signal });
      await vi.waitFor(() => expect(pids.map(alive)).toEqual([false, false]), { timeout: 3000 });
      expect(alive(unrelated.pid)).toBe(true);
    } finally {
      try { process.kill(-runner.pid, 'SIGTERM'); } catch { /* exited */ }
      if (pids[0]) { try { process.kill(-pids[0], 'SIGKILL'); } catch { /* exited */ } }
      unrelated.kill('SIGTERM');
      await exited;
    }
  }, 15000);
  it.each([0, 7])('preserves output and exit %s while cleaning descendants holding output pipes', async status => {
    const dir = mkdtempSync(pjoin(tmpdir(), 'uv-supervisor-result-'));
    tempParents.push(dir);
    mkdirSync(pjoin(dir, 'scripts/readiness'), { recursive: true });
    const pidFile = pjoin(dir, 'descendant.pid');
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 15_000 });
    writeFileSync(pjoin(dir, 'scripts/readiness/heavy-admission.mjs'), `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const g = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'inherit' });
      writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
      process.stdout.write('output ✓'); process.stderr.write('diagnostic ✓'); process.exit(${status});`);
    const deps = createUrgentDeps({ cwd: dir, env: { PATH: process.env.PATH, HOME: dir }, maxMinutes: 0.02 });
    try {
      if (status === 0) expect(deps.standards()).toBe('output ✓');
      else expect(() => deps.standards()).toThrow(expect.objectContaining({
        stdout: 'output ✓', failure: expect.objectContaining({ exit: status, stderrTail: 'diagnostic ✓' }),
      }));
      const gpid = Number(readFileSync(pidFile, 'utf8'));
      await vi.waitFor(() => expect(() => process.kill(gpid, 0)).toThrow(), { timeout: 3000 });
    } finally {
      if (existsSync(pidFile)) { try { process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* gone */ } }
    }
  });
  it('cleans the owned group when captured output exceeds maxBuffer', async () => {
    const dir = mkdtempSync(pjoin(tmpdir(), 'uv-supervisor-buffer-'));
    tempParents.push(dir);
    mkdirSync(pjoin(dir, 'scripts/readiness'), { recursive: true });
    const pidFile = pjoin(dir, 'verification.json');
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 15_000 });
    writeFileSync(pjoin(dir, 'scripts/readiness/heavy-admission.mjs'), `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const g = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' });
      writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, g.pid]));
      process.stdout.write('x'.repeat(17 * 1024 * 1024)); ${sleeper}`);
    try {
      expect(() => createUrgentDeps({ cwd: dir, env: { PATH: process.env.PATH, HOME: dir }, maxMinutes: 0.02 }).standards())
        .toThrow(/ENOBUFS/);
      const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      await vi.waitFor(() => pids.forEach(pid => expect(() => process.kill(pid, 0)).toThrow()), { timeout: 3000 });
    } finally {
      if (existsSync(pidFile)) {
        const [pid] = JSON.parse(readFileSync(pidFile, 'utf8'));
        try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ }
      }
    }
  });
  it('SIGKILLs a TERM-trapping child and its grandchild, and refuses later commands', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'uv-expiry-'));
    tempParents.push(dir);
    mkdirSync(join(dir, 'scripts/readiness'), { recursive: true });
    const pidFile = join(dir, 'grandchild.pid');
    // Both processes outlive the 1.2s deadline, but remain bounded if the assertion fails.
    const sleeper = keepAliveScript({ maxLifetimeMs: 15_000, prelude: "process.on('SIGTERM', () => {});" });
    writeFileSync(join(dir, 'scripts/readiness/heavy-admission.mjs'), `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const g = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' });
      writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
      ${sleeper}`);
    const deps = createUrgentDeps({ cwd: dir, env: { PATH: process.env.PATH, HOME: dir }, maxMinutes: 0.02 });
    const started = Date.now();
    expect(() => deps.standards()).toThrow(/ETIMEDOUT|exit/);
    expect(Date.now() - started).toBeLessThan(10_000);
    const gpid = Number(readFileSync(pidFile, 'utf8'));
    await new Promise(r => setTimeout(r, 300));
    expect(() => process.kill(gpid, 0)).toThrow();
    expect(existsSync(pidFile)).toBe(true);
    let late; try { deps.standards(); } catch (e) { late = e; }
    expect(late.failure).toMatchObject({ timedOut: true });
    expect(late.message).toMatch(/wall-clock limit/);
  });
  it('clamps the limit to 240 minutes', () => {
    const spawnSync = vi.fn(() => ({ status: 0, stdout: '' }));
    createUrgentDeps({ cwd: '/repo', env: { PATH: '/bin', HOME: '/h' }, spawnSync, maxMinutes: 10000 }).standards();
    expect(spawnSync.mock.calls[0][2].timeout).toBeLessThanOrEqual(240 * 60_000);
  });
});
