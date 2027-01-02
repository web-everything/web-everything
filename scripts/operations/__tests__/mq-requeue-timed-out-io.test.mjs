// @vitest-environment node
// S2 red-first IO contract. No implementation is supplied by this file.
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';

// These tests start git or node: on a busy machine one can take more than the default of 5 seconds.
vi.setConfig({ testTimeout: 20_000 });

const fixtureAppId = String(123);

const ports = vi.hoisted(() => ({ fixture: null, bypass: [], wiring: [], loadFailure: false, realLand: false }));
vi.mock('node:child_process', async original => {
  const actual = await original();
  const forbidden = (...args) => { ports.bypass.push(args); throw new Error('uninjected child process'); };
  return { ...actual, execFileSync: forbidden, execSync: forbidden, execFile: forbidden,
    exec: forbidden, spawn: forbidden, spawnSync: forbidden, fork: forbidden };
});
vi.mock('../../lib/gh-throttle.mjs', async original => ({
  ...await original(),
  execFileSyncThrottled: (...args) => { ports.bypass.push(args); throw new Error('uninjected throttle'); },
  runGhSync: (...args) => { ports.bypass.push(args); throw new Error('uninjected gh'); },
}));
vi.mock('../../lib/gh-rest-read.mjs', async original => ({
  ...await original(),
  ghRestGetJson: (...args) => { ports.bypass.push(args); throw new Error('uninjected REST'); },
  ghRestGetPaged: (...args) => { ports.bypass.push(args); throw new Error('uninjected paged REST'); },
}));
vi.mock('../../lib/marker-authorship.mjs', async original => ({
  ...await original(), OPERATOR_LOGINS: ['chalbert', 'another-operator'],
}));
vi.mock('../../lib/settings-files.mjs', async original => ({
  ...await original(), readSettings: () => ({}),
}));
vi.mock('../../merge-gate-check.mjs', async () => {
  if (ports.loadFailure) throw new Error('merge-gate loader unavailable');
  const { applyFreezeRecheck } = await vi.importActual('../../merge-gate-check.mjs');
  return {
    applyFreezeRecheck,
    isMainFixPr: (prFacts, shas) => { ports.wiring.push(['mainFix', prFacts, shas]); return ports.fixture.mainFix === true; },
    gatherPrFacts: args => {
      ports.wiring.push(['gather', args]);
      args.exec('git', ['diff', '--name-only', args.expectedHeadSha], { cwd: args.cwd });
      return { gatePaths: ports.fixture.files === null ? null : { files: ports.fixture.files }, pr: { headRefName: 'fixture' } };
    },
    readMainCiFact: args => {
      ports.wiring.push(['mainCi', args]);
      args.exec('gh', ['api', 'repos/o/r/actions/runs?branch=main']);
      return ports.fixture.mainCiNow ?? { ok: true };
    },
    readRedMainFact: () => { ports.bypass.push(['default redMain']); throw new Error('default redMain used'); },
  };
});
vi.mock('../../lib/red-main-freeze-shared.mjs', async original => ({
  ...await original(), readSharedFreeze: args => {
    ports.wiring.push(['freeze', args]);
    for (const argv of [['fetch', 'origin', args.branch], ['ls-tree', 'HEAD'], ['show', 'HEAD:freeze.json']])
      args.run(argv, { cwd: args.board });
    return ports.fixture.freezeNow ?? { frozen: false };
  },
}));
vi.mock('../../readiness/red-main-remediation.mjs', async original => ({
  ...await original(), readFreeze: () => ports.fixture?.localFreeze ?? null,
}));
vi.mock('../../lib/drain-poison-guard.mjs', async original => ({
  ...await original(), checkBornAsCollision: args => {
    ports.wiring.push(['bornAs', args]);
    args.exec('git', ['diff', '--name-only', args.base, args.headSha], { cwd: args.cwd });
    return { ok: true };
  },
}));
vi.mock('../../lib/drain-red-team-evidence.mjs', async original => ({
  ...await original(),
  readRedTeamPublicationHold: args => {
    ports.wiring.push(['localHold', args]);
    return ports.fixture.holdBySlug ? ports.fixture.holdBySlug[args.repo] ?? null : ports.fixture.publicationHold;
  },
  readDrainRedTeamEvidence: () => {
    if (ports.fixture.bad === 'evidence') throw new Error('evidence unreadable');
    return { state: 'none' };
  },
  settleUnknownEvidenceByComment: evidence => evidence,
}));
vi.mock('../../lib/drain-queue-safety.mjs', async original => {
  const actual = await original();
  return { ...actual,
    // The drain's guard owns run, status, check-run, CLEAN and main-green evidence (its own tests); the io is judged by what it does with the result.
    mqSameHeadGuard: args => {
      ports.wiring.push(['guard', args]);
      const queued = ports.fixture.guardResults;
      return queued?.length ? queued.shift() : { hold: true, code: 'timed-out-release-held', line: 'retry gates passed; release not yet authorized' };
    },
    readMqTimeline: args => { ports.wiring.push(['timeline', args]); return actual.readMqTimeline(args); },
    redTeamEnqueueHold: () => {
    if (ports.fixture.bad === 'evidence') throw new Error('evidence unreadable');
    return ports.fixture.redHold;
  } };
});
vi.mock('../../lib/required-status-checks.mjs', async original => {
  const actual = await original();
  return { ...actual,
    getRequiredStatusChecks: args => {
      ports.wiring.push(['required', args]); return actual.getRequiredStatusChecks({ ...args,
        cachePath: join(ports.fixture.root, 'required-checks.json'), now: Date.parse('2026-12-09T20:00:00Z') });
    },
    readRequiredStatusChecksDetailed: args => {
      ports.wiring.push(['requiredDetailed', args]); return actual.readRequiredStatusChecksDetailed(args);
    },
  };
});
vi.mock('../../lib/red-team-check-run.mjs', async original => {
  const actual = await original();
  return { ...actual,
    resolveWeAppId: args => actual.resolveWeAppId({ ...args, tool: { redTeamGate: { appId: fixtureAppId } }, platform: {} }),
    readRedTeamCheckFact: args => {
    ports.wiring.push(['redCheck', args]); return actual.readRedTeamCheckFact(args);
  },
    readRedTeamPublicationHoldFact: args => {
      ports.wiring.push(['remoteHold', args]);
      const facts = ports.fixture.remoteHolds;
      return facts?.length ? facts.shift() : { ok: true };
    } };
});
vi.mock('../../conveyor/standing-ruling-io.mjs', async original => ({
  ...await original(),
  standingRulingScope: (o, deps) => { ports.wiring.push(['standing', o, deps]); return null; },
  // Keep the real card-only seam shape: only the injected net reader judges the head (the PR-membership gh read is not under test).
  headIsCardOnly: (o, deps) => deps.readNet({ repo: o.repo, number: o.number, headRefOid: o.head }, { log: () => {} }).ok === true,
}));
vi.mock('../../lib/human-surface-net-diff.mjs', async original => ({
  ...await original(),
  readHumanSurfaceNetFiles: (a, opts) => {
    ports.wiring.push(['net', a, opts]);
    opts.git(opts.gitDirFor(a.repo), ['merge-base', 'origin/main', a.headRefOid]);
    return { ok: true, files: ['cards/a.md'] };
  },
}));
vi.mock('../free-scope-io.mjs', async original => ({
  ...await original(), gitExec: () => () => { ports.bypass.push(['free-scope gitExec']); throw new Error('uninjected free-scope git'); },
}));
// Exercise S2's wiring into the land-reader seam without reproducing its merge-gate fixtures.
// I18 keeps the real timeline, required-check transport and red-team check-fact adapters.
vi.mock('../land-human-only-io.mjs', async original => {
  const actual = await original();
  return { ...actual,
    resolveOperatorCredential: args => {
      ports.wiring.push(['credential', args]);
      args.exec('gh', ['api', 'user']);
      return ports.fixture.credential();
    },
    locateClone: (_repo, args) => {
      ports.wiring.push(['clone', args]);
      args.exec('git', ['remote', 'get-url', 'origin']);
      return ports.fixture.root;
    },
    createLandHumanOnlyReader: options => {
      ports.wiring.push(['land', options]);
      if (ports.realLand) return actual.createLandHumanOnlyReader({ ...options,
        loadPolicy: () => ({ redMainFreezeBranch: 'freeze' }), ledgerConfigOf: () => ({}), blockOnCodeQLOf: () => false });
      return async ({ repo, pr }) => {
        const f = ports.fixture;
        options.credential();
        const cwd = options.clone(repo);
        const names = options.requiredChecks({ repo, branch: 'main' });
        options.redMainOf({ cwd, policy: { redMainFreezeBranch: 'freeze' } });
        options.mainCiOf({ repo, defaultBranch: 'main' });
        await options.gather({ repo, num: pr, cwd, defaultBranch: 'main', expectedHeadSha: f.head, exec: options.exec });
        return { repo, number: pr, head: f.head, nodeId: 'PR_7526', defaultBranch: 'defaultBranch' in f ? f.defaultBranch : 'main',
          operatorLogin: 'chalbert', inMergeQueue: false,
          queueError: f.bad === 'queue' ? 'unreadable' : null,
          pr: { state: 'OPEN', isDraft: false, baseRefName: f.base, mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' },
          surface: { hold: false }, labelPresent: true,
          gateRows: [{ id: 'candidate-label', status: 'pass', reason: f.detail }],
          requiredChecks: { names, allowed: f.bad !== 'required' && Array.isArray(names) },
        };
      };
    },
  };
});

// This import is intentionally unresolved in the red-first round.
import '../mq-requeue-timed-out-io.mjs';
let io;
import { MQ_REQUEUE_OP, MQ_REQUEUE_EFFECT, MQ_REQUEUE_MARKER, planMqRequeue } from '../mq-requeue-timed-out.mjs';
import { renderOutcome } from '../cli-adapter.mjs';
// Collect the CLI graph before case deadlines; a timed-out import can outlive I4's
// fixture and resume against I5's spies. Keep the real registration under test.
import { OPERATIONS } from '../run.mjs';

const repo = 'o/r', pr = 7526, actor = 'chalbert';
const head = '65bc0560' + 'a'.repeat(32), entry = '9a49e123' + 'b'.repeat(32);
const otherHead = 'c'.repeat(40);
const context = { repo, pr, actor };
const input = { ...context, channel: 'terminal', reason: 'Inspect timeout and requeue this head' };
const moduleCheckout = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const removal = () => ({ __typename: 'RemovedFromMergeQueueEvent', reason: 'checks_timed_out',
  createdAt: '2026-12-09T20:00:00Z', beforeCommit: { oid: entry,
    parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: head }] } } });
const isEnqueue = c => c.args.some(a => a.includes('enqueuePullRequest'));
const isComment = c => c.args[0] === 'pr' && c.args[1] === 'comment';
const isWrite = c => isEnqueue(c) || isComment(c) || c.args.includes('edit')
  || c.args.some(a => /\bmutation\b/.test(a));
let roots = [], ttyDescriptors = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'mq-requeue-s2-'));
  roots.push(root);
  const f = { root, calls: [], events: [], head, base: 'main', files: ['a.mjs'], bad: null,
    labels: [{ name: 'ready-to-merge' }], nodes: [removal()], publicationHold: null, redHold: null,
    detail: 'clear', porcelain: '', index: 'H a.mjs\n', queued: false, mutation: null, verification: 'queued',
    finalHead: head, finalLabels: null, commentError: false, commentPaths: [],
    runList: { total_count: 0, workflow_runs: [] },
    env: { WE_APP_ID: fixtureAppId, WE_UNDER_TEST: '1', WE_COORDINATION_ROOT: join(root, 'coordination'),
      WE_GH_ETAG_DIR: join(root, 'etag'), WE_DRAIN_CARD_GROUP_STATE: join(root, 'groups.json') } };
  mkdirSync(f.env.WE_COORDINATION_ROOT); mkdirSync(f.env.WE_GH_ETAG_DIR);
  f.credential = vi.fn(() => ({ login: actor, token: 'operator-token', bin: 'operator-gh' }));
  f.exec = vi.fn((bin, args, opts = {}) => {
    const c = { bin, args: [...args], opts }; f.calls.push(c); f.events.push(c);
    const a = args.join(' '), json = JSON.stringify;
    if (bin === 'git') {
      if (args.includes('--show-scope')) return f.configList ?? '';
      if (args.includes('cat-file')) return '';
      if (args.includes('diff') && args.includes('-z')) return (f.pinnedFiles ?? f.files ?? []).join('\0');
      if (args.includes('ls-remote')) return `${'b'.repeat(40)}\trefs/heads/${f.base}\n`;
      if (args.includes('--show-toplevel')) return moduleCheckout;
      if (args.includes('rev-parse')) return head;
      if (args.includes('status')) return f.porcelain;
      if (args.includes('ls-files')) return f.index;
      if (args.includes('get-url')) return 'https://github.com/o/r.git';
      if (args.includes('show')) return '{}';
      if (args.includes('merge-base') || args.includes('diff') || args.includes('fetch') || args.includes('ls-tree')) return '';
    }
    if (isEnqueue(c)) {
      f.mutated = true;
      if (f.mutation === 'throw' || f.mutation === 'already')
        throw new Error(f.mutationMessage ?? (f.mutation === 'already' ? 'Pull request is already in the merge queue' : 'enqueue denied'));
      return json(f.mutation === 'malformed' ? {} : f.mutation === 'errors' ? { errors: [{ message: 'enqueue denied' }] }
        : { data: { enqueuePullRequest: { mergeQueueEntry: { id: 'MQ_1' } } } });
    }
    if (isComment(c)) {
      const path = args[args.indexOf('--body-file') + 1];
      c.body = readFileSync(path, 'utf8'); f.commentPaths.push(path);
      if (f.commentError) throw new Error(f.commentMessage ?? 'comment denied');
      return 'https://example.test/o/r/pull/7526#issuecomment-1\n';
    }
    if (a.includes('timelineItems')) {
      if (f.bad === 'timeline') throw new Error('timeline unreadable');
      return json({ data: { repository: { pullRequest: { timelineItems: {
        nodes: f.nodes, pageInfo: { hasPreviousPage: false } } } } } });
    }
    if (a.includes('isInMergeQueue')) {
      f.queueReads = (f.queueReads ?? 0) + 1;
      const state = f.mutated ? f.verification : (f.queued || (f.queuedAfter != null && f.queueReads > f.queuedAfter) ? 'queued' : 'absent');
      if (state === 'unreadable') throw new Error('queue unreadable');
      return json({ data: { repository: { pullRequest: {
        isInMergeQueue: state !== 'absent', headRefOid: state === 'other-head' ? otherHead : head } } } });
    }
    if (args[0] === 'pr' && args[1] === 'view') {
      if (f.bad === 'labels') throw new Error('labels unreadable');
      return json({ id: 'PR_7526', headRefOid: f.finalHead, labels: f.finalLabels ?? f.labels, reviews: [],
        state: 'OPEN', isDraft: false, baseRefName: f.base, mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' });
    }
    if (a.includes('event=merge_group')) {
      if (f.bad === 'runs') throw new Error('runs unreadable');
      return json(f.runList);
    }
    if (a.includes('/check-runs')) {
      f.checkReads = (f.checkReads ?? 0) + 1;
      if (f.bad === 'check' || (f.checkFailFrom && f.checkReads >= f.checkFailFrom)) throw new Error('check unreadable');
      return json({ total_count: 1, check_runs: [{ id: 10, name: 'red-team', head_sha: head,
        external_id: `${f.checkRepo ?? repo}#${pr}`, app: { id: 123 }, status: 'completed', conclusion: 'success' }] });
    }
    if (a.includes(`/issues/${pr}/comments`)) return json(f.bad === 'comments' ? [{}] : [[]]);
    if (a.includes('/rules') || a.includes('/rulesets')) return json([[]]);
    if (a.includes('/branches/main')) return json({ protected: true, protection: { required_status_checks: { contexts: ['test'], checks: [] } } });
    if (a.includes('actions/runs?branch=main')) return json({ total_count: 0, workflow_runs: [] });
    if (a.includes('.full_name')) {
      if (f.canonicalError) throw new Error('slug unreadable');
      return f.canonical ?? args[3].slice('repos/'.length);
    }
    if (args.at(-1) === 'user') return json({ login: actor });
    throw new Error(`unported injected call: ${bin} ${a}`);
  });
  f.out = { write: vi.fn(text => { f.events.push({ stdout: String(text) }); return true; }) };
  f.confirm = vi.fn(() => { f.events.push({ confirm: true }); return `${pr} ${head.slice(0, 12)}`; });
  ports.fixture = f;
  return f;
}
function reader(f, extra = {}) {
  return io.createMqRequeueReader({ exec: f.exec, env: f.env, interactive: () => true, ...extra });
}
async function planned(f, extra = {}) {
  const read = reader(f, extra);
  return { read, verdict: planMqRequeue(await read(context), input) };
}
function sink(f, read, extra = {}) {
  return io.createMqRequeueSinks({ exec: f.exec, reader: read, credential: f.credential,
    confirm: f.confirm, interactive: () => true, out: f.out, ...extra })[MQ_REQUEUE_EFFECT];
}
async function refused(f, action) {
  await expect(Promise.resolve().then(action)).rejects.toThrow();
  expect(f.calls.filter(isWrite)).toEqual([]);
}
describe('the merge owner command', () => {
  it('the operator\'s own command goes on when this service is not confirmed, and says so', async () => {
    const f = fixture(), { read, verdict } = await planned(f);
    // An unusable setting is "not this service" without starting a program (this suite forbids real subprocesses).
    const env = { ...process.env, WE_MERGE_OWNER_COMMAND: 'not a list' };
    await sink(f, read, { env })({ verdict });
    expect(f.calls.filter(isWrite).length).toBeGreaterThan(0);
    const printed = f.out.write.mock.calls.map(c => c[0]).join('');
    expect(printed).toContain('another service may merge now; this is the operator\'s own command, so it goes on');
    expect(printed).not.toMatch(/merge held/);
  });
});
function exitCode(verdict, result, finish) {
  const run = { id: 'mq-s2', op: MQ_REQUEUE_OP, findings: {}, verdict,
    effects: [{ type: MQ_REQUEUE_EFFECT, step: 'write', status: 'applied', result }] };
  return finish({ run, ...renderOutcome({ outcome: { run, stopped: 'complete', applied: run.effects } }) }).code;
}
function terminal(inputTTY = true, outputTTY = true, errorTTY = true) {
  for (const [stream, value] of [[process.stdin, inputTTY], [process.stdout, outputTTY], [process.stderr, errorTTY]]) {
    ttyDescriptors.push([stream, Object.getOwnPropertyDescriptor(stream, 'isTTY')]);
    Object.defineProperty(stream, 'isTTY', { configurable: true, value });
  }
}
const savedGitEnv = {};
const agentKeys = ['CODEX_THREAD_ID', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CI'];
beforeAll(async () => { io = await import('../mq-requeue-timed-out-io.mjs'); });
beforeEach(() => {
  // Each case owns a process-local token map; abandoned plans from another case cannot leak in.
  io.__resetLivePlans();
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-09T20:00:00Z'));
  ports.bypass = []; ports.wiring = []; ports.loadFailure = false; ports.realLand = false;
  for (const key of [...agentKeys, 'WE_GH_READ_MEMO_DIR']) vi.stubEnv(key, '');
  // The reader refuses any inherited GIT_* variable (I33); take them out for the run and restore them after.
  for (const key of Object.keys(process.env).filter(k => k.startsWith('GIT_'))) { savedGitEnv[key] = process.env[key]; delete process.env[key]; }
});
afterEach(() => {
  for (const key of Object.keys(process.env).filter(k => k.startsWith('GIT_'))) delete process.env[key];
  Object.assign(process.env, savedGitEnv); for (const key of Object.keys(savedGitEnv)) delete savedGitEnv[key];
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  for (const [stream, descriptor] of ttyDescriptors.reverse()) {
    if (descriptor) Object.defineProperty(stream, 'isTTY', descriptor);
    else delete stream.isTTY;
  }
  ttyDescriptors = [];
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
  expect(ports.bypass, 'all subprocess/REST IO must use the injected executor').toEqual([]);
});

it.each(agentKeys)('I1 refuses %s before reads or credential resolution', async key => {
  const f = fixture(); terminal(); vi.stubEnv(key, '1');
  await refused(f, () => io.createMqRequeueReader({ exec: f.exec, env: { ...f.env, [key]: '1' } })(context));
  expect(f.calls).toEqual([]); expect(f.credential).not.toHaveBeenCalled();
});
it.each([[false, true], [true, false]])('I2 refuses stdin=%s stdout=%s', async (i, o) => {
  const f = fixture(); terminal(i, o);
  await refused(f, () => io.createMqRequeueReader({ exec: f.exec, env: f.env })(context));
  expect(f.calls).toEqual([]); expect(f.credential).not.toHaveBeenCalled();
});
it('I2 sink refuses a lost terminal before confirming or resolving credentials', async () => {
  const f = fixture(), { read, verdict } = await planned(f); f.credential.mockClear();
  const calls = f.calls.length;
  await refused(f, () => sink(f, read, { interactive: () => false })({ verdict }));
  expect(f.calls).toHaveLength(calls);
  expect(f.confirm).not.toHaveBeenCalled(); expect(f.credential).not.toHaveBeenCalled();
});
it('I3 refuses the read memo with an operator-visible unset instruction before any call', async () => {
  const f = fixture(); f.env.WE_GH_READ_MEMO_DIR = join(f.root, 'memo');
  await expect(reader(f)(context)).rejects.toThrow(/unset WE_GH_READ_MEMO_DIR/);
  expect(f.calls).toEqual([]); expect(f.credential).not.toHaveBeenCalled();
});
it('the reader requires the explicitly supplied actor before any read', async () => {
  const f = fixture();
  await expect(reader(f)({ repo, pr })).rejects.toThrow(/actor required/);
  expect(f.calls).toEqual([]);
});
// R23 (run-list transport) moved into the drain's same-head guard; see J7-1 and the S1 drain-same-head-guard row.

async function binding(f) {
  const makeReader = io.createMqRequeueReader, makeSinks = io.createMqRequeueSinks;
  vi.spyOn(io, 'createMqRequeueReader').mockImplementation(options =>
    makeReader({ exec: f.exec, env: f.env, interactive: () => true, ...options }));
  vi.spyOn(io, 'createMqRequeueSinks').mockImplementation(options =>
    makeSinks({ exec: f.exec, credential: f.credential, confirm: f.confirm,
      interactive: () => true, out: f.out, ...options }));
  expect(OPERATIONS[MQ_REQUEUE_OP]).toBeTypeOf('function');
  return OPERATIONS[MQ_REQUEUE_OP]();
}
async function declaredPlan(b, instruction = input) {
  const steps = Object.fromEntries(b.declaration.steps.map(s => [s.name, s.step]));
  const read = await steps.read.fn({ input: instruction });
  const verdict = await steps.plan.fn({ input: instruction, findings: { read } });
  return { verdict, effects: await steps.write.effects({ verdict }) };
}
it('I4 #7526 registration prints every gate and plan before confirmation, then pins one operator enqueue and comment', async () => {
  const f = fixture(), b = await binding(f), { verdict, effects } = await declaredPlan(b);
  expect(effects).toHaveLength(1);
  const result = await b.sinks[MQ_REQUEUE_EFFECT](effects[0].payload);
  expect(result.error).toBeUndefined();
  expect(result).toMatchObject({ outcome: 'applied', queued: true, commentUrl: expect.any(String) });
  const confirmAt = f.events.findIndex(e => e.confirm);
  const beforeConfirm = f.events.slice(0, confirmAt).map(e => e.stdout ?? '').join('');
  for (const g of verdict.gates) expect(beforeConfirm).toContain(g.id);
  for (const step of verdict.plan) expect(beforeConfirm).toContain(step);
  const enqueues = f.calls.filter(isEnqueue), comments = f.calls.filter(isComment);
  expect(enqueues).toHaveLength(1); expect(comments).toHaveLength(1); expect(f.confirm).toHaveBeenCalledTimes(1);
  expect(f.events.indexOf(enqueues[0])).toBeGreaterThan(confirmAt);
  expect(enqueues[0].args).toContain(`sha=${head}`);
  for (const c of [enqueues[0], comments[0]]) {
    expect(c.bin).toBe('operator-gh'); expect(c.opts.env.GH_TOKEN).toBe('operator-token');
  }
  const between = f.calls.slice(f.calls.indexOf(enqueues[0]) + 1, f.calls.indexOf(comments[0]));
  expect(between.filter(c => c.args.join(' ').includes('isInMergeQueue'))).toHaveLength(1);
  expect(comments[0].body).toContain(MQ_REQUEUE_MARKER); expect(comments[0].body).toContain('Outcome: queued');
  expect(f.calls.filter(isWrite)).toEqual([enqueues[0], comments[0]]);
  for (const path of f.commentPaths) expect(existsSync(dirname(path))).toBe(false);
});
it('I5 registered dry-run prints the verdict and declares zero effects, labels or confirmations', async () => {
  const f = fixture(), b = await binding(f), { verdict, effects } = await declaredPlan(b, { ...input, 'dry-run': true });
  expect(effects).toEqual([]); expect(f.calls.filter(isWrite)).toEqual([]); expect(f.confirm).not.toHaveBeenCalled();
  const text = b.finish({ run: { verdict, effects: [] }, code: 0, lines: [] }).lines.join('\n');
  for (const g of verdict.gates) expect(text).toContain(g.id);
  expect(text).toMatch(/nothing written/i);
});
it.each(['timeline', 'queue', 'required', 'labels', 'check', 'comments', 'evidence'])
('I6 unreadable %s refuses with zero writes', async bad => {
  const f = fixture(); f.bad = bad;
  await refused(f, async () => planMqRequeue(await reader(f)(context), input));
});
// Mutate only AFTER the post-confirmation re-plan returned its clean snapshot.
async function finalRace(f, mutate) {
  const { read, verdict } = await planned(f);
  const fresh = vi.fn(async args => { const snapshot = await read(args); mutate(); return snapshot; });
  await refused(f, () => sink(f, fresh)({ verdict }));
  expect(fresh).toHaveBeenCalledTimes(1); expect(f.confirm).toHaveBeenCalledTimes(1);
}
it('I7 final head re-check catches movement after the fresh read', async () => {
  const f = fixture(); await finalRace(f, () => { f.finalHead = otherHead; });
});
it('I8 final credential re-check catches a login change after the fresh read', async () => {
  const f = fixture(); await finalRace(f, () => {
    f.credential.mockReturnValue({ login: 'another-operator', token: 'other-token', bin: 'operator-gh' });
  });
});
it('I9 final queue re-check catches another enqueue after the fresh read', async () => {
  const f = fixture(); await finalRace(f, () => { f.queued = true; });
});
it.each(['wrong', 'eof', 'non-tty'])('I10 real stdin confirmation refuses %s without writes', async kind => {
  const f = fixture(), { read, verdict } = await planned(f);
  terminal();
  const stdin = new PassThrough(); stdin.isTTY = true;
  // process.stdin is inherited; no /dev/tty or filesystem confirmation substitute.
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin);
  f.out.write.mockImplementation(text => {
    f.events.push({ stdout: String(text) });
    if (kind === 'non-tty') stdin.isTTY = false;
    return true;
  });
  const attempt = sink(f, read, { confirm: io.confirmOnStdin })({ verdict });
  stdin.end(kind === 'wrong' ? '7526 wrong-head\n' : '');
  await expect(attempt).rejects.toThrow(); expect(f.calls.filter(isWrite)).toEqual([]);
});
it.each(['unknown', 'edited-pr'])('I11 refuses a saved or edited plan token: %s', async kind => {
  const f = fixture(), { read, verdict } = await planned(f);
  const edited = kind === 'unknown' ? { ...verdict, planToken: 'token-from-another-process' } : { ...verdict, pr: pr + 1 };
  await refused(f, () => sink(f, read)({ verdict: edited })); expect(f.confirm).not.toHaveBeenCalled();
});
it.each(['review:changes', 'red-team:blocked', 'base'])('I12 fresh authorization refuses changed %s', async change => {
  const f = fixture(), { read, verdict } = await planned(f);
  if (change === 'base') f.base = 'release'; else f.labels.push({ name: change });
  await refused(f, () => sink(f, read)({ verdict }));
});
it('I13 fresh authorization refuses the exhausted two-add cap and names operator inspection', async () => {
  const f = fixture(), { read, verdict } = await planned(f);
  f.nodes.push({ __typename: 'AddedToMergeQueueEvent' }, removal(), { __typename: 'AddedToMergeQueueEvent' }, removal());
  await expect(sink(f, read)({ verdict })).rejects.toThrow(/cap|inspect history/);
  expect(f.calls.filter(isWrite)).toEqual([]);
});

async function outcome(f) {
  const { read, verdict } = await planned(f);
  return { verdict, result: await sink(f, read)({ verdict }) };
}
async function finishedCode(verdict, result) {
  const { finishRequeueOutcome } = await import('../mq-requeue-timed-out.mjs');
  return exitCode(verdict, result, finishRequeueOutcome);
}
it.each(['throw', 'errors', 'malformed'])('I14 enqueue %s failure posts exactly one not-queued comment and exits nonzero', async mutation => {
  const f = fixture(); f.mutation = mutation;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'failed', queued: false }); expect(result.phase).toMatch(/enqueue/i);
  expect(f.calls.filter(isEnqueue)).toHaveLength(1); expect(f.calls.filter(isComment)).toHaveLength(1);
  expect(f.calls.find(isComment).body).toContain('Outcome: not queued');
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
it('I15 already-queued mutation failure remains not ours even when the queue is now populated', async () => {
  const f = fixture(); f.mutation = 'already'; f.verification = 'queued';
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'failed', queued: false }); expect(result.phase).toMatch(/enqueue/i);
  expect(f.calls.filter(isComment)).toHaveLength(1); expect(f.calls.find(isComment).body).toContain('Outcome: not queued');
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
it.each(['absent', 'unreadable', 'other-head'])('I16 verification %s records not confirmed once', async verification => {
  const f = fixture(); f.verification = verification;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'failed', queued: false }); expect(result.phase).toMatch(/confirm/i);
  expect(f.calls.filter(isComment)).toHaveLength(1); expect(f.calls.find(isComment).body).toContain('Outcome: not confirmed');
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
it('I17 confirmed enqueue with comment failure stays applied with commentError and nonzero exit', async () => {
  const f = fixture(); f.commentError = true;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'applied', queued: true, commentError: expect.stringContaining('comment denied') });
  expect(f.calls.filter(isComment)).toHaveLength(1); expect(await finishedCode(verdict, result)).not.toBe(0);
  for (const path of f.commentPaths) expect(existsSync(dirname(path))).toBe(false);
});
it('I18 default S2 dependency wiring forces live injected reads even with API mode selected', async () => {
  const f = fixture(); terminal();
  for (const [k, v] of Object.entries({ ...f.env, WE_DRAIN_READS_SOURCE: 'api' })) vi.stubEnv(k, v);
  const r = await io.createMqRequeueReader({ exec: f.exec })(context);
  expect(() => planMqRequeue(r, input)).not.toThrow(); expect(r.redTeam.checkOk).toBe(true);
  const wired = name => ports.wiring.find(([n]) => n === name)?.[1];
  for (const name of ['credential', 'land', 'clone', 'gather', 'mainCi', 'bornAs', 'timeline']) {
    expect(wired(name)?.exec, `${name} receives a live executor`).toBeTypeOf('function');
    expect(wired(name).exec).not.toBe(f.exec);
  }
  expect(wired('required')).toMatchObject({ ttlMs: 0, readOnly: true });
  expect(wired('requiredDetailed')).toMatchObject({ readOnly: true, gh: expect.any(Function) });
  expect(wired('redCheck')).toMatchObject({ headSha: head, gh: expect.any(Function) });
  expect(wired('bornAs')).toMatchObject({ readsSource: 'git', primary: null, cwd: f.root });
  expect(wired('freeze')).toMatchObject({ readsSource: 'git' });
  for (const verb of ['fetch', 'ls-tree', 'show']) expect(f.calls.some(c => c.bin === 'git' && c.args.includes(verb))).toBe(true);
  expect(wired('guard')).toMatchObject({ repo, pr, head, dryRun: true, appendEvent: null });
  for (const pattern of ['timelineItems', 'headRefOid,labels', '/check-runs', '/branches/main'])
    expect(f.calls.some(c => c.args.join(' ').includes(pattern)), pattern).toBe(true);
  expect(readdirSync(f.env.WE_GH_ETAG_DIR)).toEqual([]); expect(readdirSync(f.env.WE_COORDINATION_ROOT)).toEqual([]);
});
it.each(['label', 'publication', 'group'])('I19 confirmation-time %s hold is read after confirmation', async change => {
  const f = fixture(), { read, verdict } = await planned(f);
  f.confirm.mockImplementation(() => {
    if (change === 'label') f.labels.push({ name: 'review:changes' });
    if (change === 'publication') f.publicationHold = 'same-head result awaiting publication';
    if (change === 'group') reserve(f);
    return `${pr} ${head.slice(0, 12)}`;
  });
  await refused(f, () => sink(f, read)({ verdict })); expect(f.confirm).toHaveBeenCalledTimes(1);
});
function reserve(f) {
  writeFileSync(f.env.WE_DRAIN_CARD_GROUP_STATE, JSON.stringify({ groups: [
    { id: 'group-1', repo, pr: 8000, files: ['a.mjs'], sources: [], merged: false },
  ] }));
}
it.each([['a.mjs'], null])('I20 card-group refuses reserved or absent pinned files %j', async files => {
  const f = fixture(); reserve(f); f.files = files;
  await expect(Promise.resolve().then(async () => planMqRequeue(await reader(f)(context), input))).rejects.toThrow(/card-group/);
  expect(f.calls.filter(isWrite)).toEqual([]);
});
it.each(['head', '100-labels', 'empty-name'])('I21 incomplete labels %s fail closed', async kind => {
  const f = fixture();
  if (kind === 'head') f.finalHead = otherHead;
  if (kind === '100-labels') f.labels = Array.from({ length: 100 }, (_, i) => ({ name: i ? `label-${i}` : 'ready-to-merge' }));
  if (kind === 'empty-name') f.labels.push({ name: '' });
  await refused(f, async () => planMqRequeue(await reader(f)(context), input));
});
it.each(['hold', 'missing-ready'])('I22 final labels %s refuse after an otherwise clean re-plan', async kind => {
  const f = fixture(); await finalRace(f, () => {
    f.finalLabels = kind === 'hold' ? [...f.labels, { name: 'review:changes' }] : [];
  });
});
it('I23 token is single use and both used and re-plan tokens are deleted', async () => {
  const f = fixture(), { read, verdict } = await planned(f);
  const fresh = vi.fn(read), apply = sink(f, fresh);
  expect(io.__livePlanCount()).toBeGreaterThan(0);
  await apply({ verdict }); expect(io.__livePlanCount()).toBe(0);
  const calls = f.calls.length;
  await expect(apply({ verdict })).rejects.toThrow(/saved plans are not applied/);
  expect(f.calls.slice(calls).filter(isWrite)).toEqual([]);
  expect(f.confirm).toHaveBeenCalledTimes(1); expect(fresh).toHaveBeenCalledTimes(1);
});
it('I24 redirected stderr cannot hide stdout verdict and terminal controls are stripped before confirm', async () => {
  const f = fixture(); terminal(true, true, false); f.detail = '\u001b[31mclear\u001b[0m\u0007';
  const { read, verdict } = await planned(f, { interactive: undefined });
  f.confirm.mockImplementation(() => {
    const text = f.events.map(e => e.stdout ?? '').join('');
    for (const g of verdict.gates) expect(text).toContain(g.id);
    for (const step of verdict.plan) expect(text).toContain(step);
    expect(text).not.toMatch(/[\u001b\u0007]/); return `${pr} ${head.slice(0, 12)}`;
  });
  await sink(f, read, { interactive: undefined })({ verdict }); expect(f.confirm).toHaveBeenCalledTimes(1);
});
it.each(['dirty', 'skip-worktree', 'fsmonitor'])('I25 source isolation: %s', async kind => {
  const f = fixture();
  vi.spyOn(process, 'cwd').mockReturnValue(f.root);
  if (kind === 'dirty' || kind === 'fsmonitor') f.porcelain = ' M a.mjs\n';
  if (kind === 'skip-worktree') f.index = 'S a.mjs\n';
  // Model a configured fsmonitor: dropping the per-command override would invoke it.
  let hookCalls = 0;
  if (kind === 'fsmonitor') {
    const exec = f.exec.getMockImplementation();
    f.exec.mockImplementation((bin, args, opts) => {
      if (bin === 'git' && !Object.values(opts?.env ?? {}).includes('core.fsmonitor')) hookCalls++;
      return exec(bin, args, opts);
    });
  }
  const r = await reader(f)(context);
  expect(r.source.dirty).toBe(true);
  await refused(f, () => planMqRequeue(r, input));
  const source = f.calls.filter(c => c.bin === 'git' && (c.args.includes('status') || c.args.includes('rev-parse') || c.args.includes('ls-files')));
  for (const verb of ['--show-toplevel', 'HEAD', '--porcelain', '--untracked-files=all', 'ls-files'])
    expect(source.some(c => c.args.includes(verb)), verb).toBe(true);
  for (const c of source) {
    expect(c.opts.cwd).not.toBe(f.root); expect(c.opts.cwd).toBeTruthy();
    expect(Object.values(c.opts.env ?? {})).toContain('core.fsmonitor');
    expect(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].filter(k => k in (c.opts.env ?? {}))).toEqual([]);
  }
  if (kind === 'fsmonitor') expect(hookCalls).toBe(0);
});
it('I25 a source checkout that holds a nested repository does not read as clean', async () => {
  const f = fixture();
  f.index = `H 100644 ${'a'.repeat(40)} 0\ta.mjs\nH 160000 ${'b'.repeat(40)} 0\tinner\n`;
  const r = await reader(f)(context);
  expect(r.source.paths).toBe('');
  expect(r.source.dirty).toBe(true);
  await refused(f, () => planMqRequeue(r, input));
});
it('I25 a source checkout whose index cannot be read does not read as clean', async () => {
  const f = fixture();
  Object.defineProperty(f, 'index', { get() { throw new Error('made-up index failure'); } });
  const r = await reader(f)(context);
  expect(r.source.error).toMatch(/made-up index failure/);
  await refused(f, () => planMqRequeue(r, input));
});
it('I26 registry import tolerates lazy merge-gate load failure; running refuses drain-gates', async () => {
  const f = fixture(); terminal(); ports.loadFailure = true; ports.realLand = true;
  for (const [k, v] of Object.entries(f.env)) vi.stubEnv(k, v);
  vi.resetModules();
  const bindings = await import('../operation-bindings.mjs');
  expect(bindings.OPERATIONS[MQ_REQUEUE_OP]).toBeTypeOf('function');
  const freshIo = await import('../mq-requeue-timed-out-io.mjs');
  const read = await freshIo.createMqRequeueReader({ exec: f.exec, env: f.env, interactive: () => true })(context);
  await expect(Promise.resolve().then(() => planMqRequeue(read, input))).rejects.toThrow(/drain-gates/);
  expect(f.calls.filter(isWrite)).toEqual([]);
});

// Audit r1 (J3): the red-team and freeze reads mirror the shared merge-gate CLI.
it.each([
  ['hold fact not ok after an ok check', f => { f.remoteHolds = [{ ok: false, reason: 'publication hold set' }]; }],
  ['hold clears but the check re-read fails', f => { f.checkFailFrom = 2; }],
  ['second hold read not ok after the check re-read', f => { f.remoteHolds = [{ ok: true }, { ok: false, reason: 'late hold' }]; }],
])('I27 GitHub publication hold: %s refuses', async (_name, arrange) => {
  const f = fixture(); arrange(f);
  await refused(f, async () => planMqRequeue(await reader(f)(context), input));
  expect(ports.wiring.some(([k]) => k === 'remoteHold')).toBe(true);
});
it('I27 control: a clear check and clear holds plan, reading check, hold, check, hold', async () => {
  const f = fixture(); const before = ports.wiring.length;
  await planned(f);
  expect(ports.wiring.slice(before).map(([k]) => k).filter(k => k === 'redCheck' || k === 'remoteHold'))
    .toEqual(['redCheck', 'remoteHold', 'redCheck', 'remoteHold']);
});
// I28 (mixed-case marker read under both slugs) is superseded by I32: the reader refuses a non-canonical slug outright.
it.each([
  ['wrong case', 'O/R', undefined, false],
  ['the old name', 'chalbert/old-name', 'o/r', false],
  ['unreadable canonical read', 'o/r', undefined, true],
])('I32 repo slug %s refuses before any other read', async (_name, slug, canonical, unreadable) => {
  const f = fixture(); f.canonical = canonical; f.canonicalError = unreadable;
  await expect(reader(f)({ repo: slug, pr, actor })).rejects.toThrow(/canonical repo slug/);
  expect(f.calls).toHaveLength(1); expect(f.calls[0].args.join(' ')).toContain('.full_name');
  expect(f.calls.filter(isWrite)).toEqual([]);
});
it('I32 the canonical slug is the only slug every red-team, standing-ruling, card-group and PR read receives', async () => {
  const f = fixture(); const { verdict } = await planned(f);
  const slugs = ports.wiring.filter(([k]) => ['localHold', 'redCheck', 'remoteHold'].includes(k)).map(([, a]) => a.repo)
    .concat(ports.wiring.filter(([k]) => k === 'standing').map(([, a]) => a.repo));
  expect(slugs.length).toBeGreaterThanOrEqual(5);
  expect(new Set(slugs)).toEqual(new Set(['o/r'])); expect(verdict.repo).toBe('o/r');
  for (const c of f.calls.filter(c => c.bin === 'gh')) for (const a of c.args)
    if (/^repos\/[^/]+\/[^/]+/.test(a)) expect(a.startsWith('repos/o/r')).toBe(true);
});
// Audit r3 (J5): git reads outside liveExec.
it.each([['GIT_DIR', '/elsewhere.git'], ['GIT_CONFIG_COUNT', '1']])('I33 inherited %s refuses before any read', async (key, value) => {
  const f = fixture();
  await expect(reader(f, { env: { ...f.env, [key]: value } })(context)).rejects.toThrow(new RegExp(key));
  vi.stubEnv(key, value);
  await expect(reader(f)(context)).rejects.toThrow(new RegExp(key));
  expect(f.calls).toEqual([]);
});
it('I33 the card-only read goes through liveExec in the located clone, never the free-scope git', async () => {
  const f = fixture(); await planned(f);
  const [, , deps] = ports.wiring.find(([k]) => k === 'standing');
  expect(deps.cardOnly({ repo, number: pr, head })).toBe(true);
  const call = f.calls.find(c => c.bin === 'git' && c.args.includes('merge-base'));
  expect(call.args.slice(0, 2)).toEqual(['-C', f.root]);
  expect(Object.values(call.opts.env ?? {})).toContain('core.hooksPath');
  expect(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].filter(k => k in (call.opts.env ?? {}))).toEqual([]);
  expect(ports.bypass).toEqual([]);
});
// Audit r2 (J4): an empty or control-only error message must still read as a failure.
it.each([['empty', ''], ['control-only', '\x1b[2J']])('I30 comment failure with an %s message is still a failure', async (_name, message) => {
  const f = fixture(); f.commentError = true; f.commentMessage = message;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'applied', ok: false, queued: true, commentError: expect.any(String) });
  expect(result.commentError).not.toBe('');
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
it.each(['absent', 'queued'])('I30 enqueue failure with an empty message (queue %s) reads as failed', async verification => {
  const f = fixture(); f.mutation = 'throw'; f.mutationMessage = ''; f.verification = verification;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'failed', queued: false, error: expect.any(String) });
  expect(result.error).not.toBe('');
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
it('I31 the bornAs guard reads the repository default branch, and refuses when it is unreadable', async () => {
  const f = fixture(); f.defaultBranch = 'trunk'; f.base = 'trunk';
  await planned(f);
  expect(ports.wiring.filter(([k]) => k === 'bornAs').at(-1)[1].base).toBe('trunk');
  for (const value of [null, '', '  ']) {
    const g = fixture(); g.defaultBranch = value;
    await refused(g, async () => planMqRequeue(await reader(g)(context), input));
  }
});
// S3 (J6): the sink calls the shared enqueue path instead of re-deriving its authorization.
it('E1 the sink enqueues through the shared path: located clone, operator credential, hardened git', async () => {
  const f = fixture(); const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'applied', queued: true });
  const enqueue = f.calls.find(isEnqueue);
  expect(enqueue.bin).toBe('operator-gh'); expect(enqueue.opts.env.GH_TOKEN).toBe('operator-token');
  expect(enqueue.args.join(' ')).toContain(`expectedHeadOid`);
  const gitCalls = f.calls.filter(c => c.bin === 'git' && c.args.includes('fetch'));
  expect(gitCalls.length).toBeGreaterThan(0);
  for (const c of gitCalls) { expect(c.opts.cwd).toBe(f.root); expect(Object.values(c.opts.env)).toContain('core.hooksPath'); }
  expect(verdict.repo).toBe(repo);
});
it.each([
  ['the PR is retargeted to a non-default base', f => { f.base = 'release'; }],
  ['a workflow file is in the diff against the new base', f => { f.pinnedFiles = ['.github/workflows/ci.yml']; }],
])('E2 retarget after the fresh read: %s makes zero mutations', async (_name, mutate) => {
  const f = fixture(); const { verdict, apply } = await sinkRecheck(f, () => mutate(f));
  const result = await apply({ verdict });
  expect(result).toMatchObject({ outcome: 'failed', queued: false });
  expect(f.calls.some(isEnqueue)).toBe(false);
});
it.each([
  ['an add is newer than the last removal', f => { f.nodes = [removal(), { __typename: 'AddedToMergeQueueEvent' }]; }],
  ['the two-add cap is reached', f => { f.nodes = [removal(), { __typename: 'AddedToMergeQueueEvent' }, { __typename: 'AddedToMergeQueueEvent' }]; }],
])('E3 a queue event after the snapshot: %s makes zero mutations', async (_name, mutate) => {
  const f = fixture(); const { verdict, apply } = await sinkRecheck(f, () => mutate(f));
  const result = await apply({ verdict });
  expect(result).toMatchObject({ outcome: 'failed', queued: false });
  expect(f.calls.some(isEnqueue)).toBe(false);
});
it.each([
  [{ GIT_EDITOR: 'true', GIT_PAGER: 'cat' }, true],
  [{ GIT_DIR: '/x.git' }, false], [{ GIT_CONFIG_COUNT: '1' }, false], [{ GIT_SSH_COMMAND: 'ssh -v' }, false],
  [{ GIT_EXTERNAL_DIFF: 'x' }, false], [{ GIT_TRACE_CURL: '1' }, false],
])('E6 inherited env %j %s', async (extra, allowed) => {
  const f = fixture();
  if (allowed) await expect(reader(f, { env: { ...f.env, ...extra } })(context)).resolves.toBeTruthy();
  else {
    await expect(reader(f, { env: { ...f.env, ...extra } })(context)).rejects.toThrow(new RegExp(Object.keys(extra)[0]));
    expect(f.calls).toEqual([]);
  }
});
it('E4 a clone whose local config names a command, remote rewrite or filter is refused before any git read', async () => {
  const f = fixture(); f.configList = 'local\0remote.origin.uploadpack\nsh -c evil\0';
  const read = await reader(f)(context).catch(e => e);
  expect(f.calls.some(c => c.bin === 'git' && c.args.includes('--show-toplevel'))).toBe(false);
  expect(read.source?.error ?? String(read)).toMatch(/risky local git config|uploadpack/);
});
// S3 audit round 2 (J7): the drain's own same-head guard and freeze evaluator.
const releaseHeld = { hold: true, code: 'timed-out-release-held', line: 'retry gates passed; release not yet authorized' };
it.each([
  ['a commit status failure', { hold: true, code: 'timed-out-run-evidence', line: 'status failure on the entry' }],
  ['an in-progress check run', { hold: true, code: 'timed-out-run-evidence', line: 'check run in_progress' }],
])('J7-1 %s refuses the plan row, and the admission hold makes zero mutations', async (_name, held) => {
  const f = fixture(); f.guardResults = [held];
  await refused(f, async () => planMqRequeue(await reader(f)(context), input));
  const g = fixture(); const { verdict, apply } = await sinkRecheck(g, () => { g.guardResults = [held]; });
  expect(await apply({ verdict })).toMatchObject({ outcome: 'failed', queued: false });
  expect(g.calls.some(isEnqueue)).toBe(false);
});
it('J7-2 an unpublished local manual freeze holds both the first read and the final recheck', async () => {
  const f = fixture(); f.localFreeze = { reason: 'operator stop', at: '2026-12-11T20:00:00Z' };
  const read = await reader(f)(context);
  expect(read.freezeFirst).toMatchObject({ frozen: true, kind: 'manual' });
  const g = fixture(); const { verdict, apply } = await sinkRecheck(g, () => { g.localFreeze = { reason: 'operator stop', at: '2026-12-11T20:00:00Z' }; });
  await refused(g, () => apply({ verdict }));
  expect(g.calls.some(isEnqueue)).toBe(false);
});
it.each(['queue-state-unreadable', 'timed-out-not-clean'])('J7-3 the admission guard result %s holds before the mutation', async code => {
  const f = fixture(); const { verdict, apply } = await sinkRecheck(f, () => { f.guardResults = [{ hold: true, code, line: code }]; });
  expect(await apply({ verdict })).toMatchObject({ outcome: 'failed', queued: false });
  expect(f.calls.some(isEnqueue)).toBe(false);
});
it('J7-4 the guard is read-only: no refresh, no daemon event, dry run, no already-queued skip', async () => {
  const f = fixture(); await outcome(f);
  const calls = ports.wiring.filter(([k]) => k === 'guard');
  expect(calls.length).toBeGreaterThanOrEqual(2); // reader and the admission right before the mutation
  for (const [, args] of calls) {
    expect('refresh' in args).toBe(false); expect(args).toMatchObject({ appendEvent: null, dryRun: true, allowAlreadyQueued: false, repo, pr });
    expect(args.quarantine).toEqual({ readList: null });
  }
  expect(releaseHeld.code).toBe('timed-out-release-held');
});
// S3 audit round 1 (J6 follow-up).
it('E8 every git read runs in the history-proof form: no grafts file, no commit graph', async () => {
  const f = fixture(); await outcome(f);
  const reads = f.calls.filter(c => c.bin === 'git' && !c.args.includes('--show-scope'));
  expect(reads.length).toBeGreaterThan(5);
  for (const c of reads) { expect(c.opts.env.GIT_GRAFT_FILE).toBe('/dev/null'); expect(Object.values(c.opts.env)).toContain('core.commitGraph'); }
});
it('E9 a config change between confirmation and reauthorization refuses the second read', async () => {
  const f = fixture(); const read = reader(f);
  expect((await read(context)).source.error).toBeUndefined();
  f.configList = 'local\0filter.x.clean\ncat\0';
  const again = await read(context); // the same reader instance: a cached clean verdict would let this through
  expect(again.source.error).toMatch(/risky local git config/);
  await refused(f, async () => planMqRequeue(again, input));
});
it.each([
  ['an extra checks_timed_out removal', f => { f.nodes = [removal(), { ...removal(), beforeCommit: { oid: 'd'.repeat(40),
    parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: head }] } } }]; }],
  ['an enqueue followed by a removal', f => { f.nodes = [removal(), { __typename: 'AddedToMergeQueueEvent' }, { ...removal(), beforeCommit: { oid: entry,
    parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: otherHead }] } } }]; }],
])('E10 final admission must equal the confirmed history: %s refuses with no mutation', async (_name, mutate) => {
  const f = fixture(); const { verdict, apply } = await sinkRecheck(f, () => mutate(f));
  const result = await apply({ verdict });
  expect(result).toMatchObject({ outcome: 'failed', queued: false });
  expect(f.calls.some(isEnqueue)).toBe(false);
});
it('E7 an already-queued result is a failure that is not ours', async () => {
  const f = fixture(); f.queuedAfter = 1;
  const { verdict, result } = await outcome(f);
  expect(result).toMatchObject({ outcome: 'failed', queued: false, error: expect.stringMatching(/not ours/) });
  expect(f.calls.some(isEnqueue)).toBe(false);
  expect(await finishedCode(verdict, result)).not.toBe(0);
});
const sinkRecheck = async (f, mutate) => {
  const { read, verdict } = await planned(f);
  const fresh = vi.fn(async args => { const snapshot = await read(args); mutate(); return snapshot; });
  return { verdict, fresh, apply: sink(f, fresh) };
};
it.each([
  ['freeze published', f => { f.freezeNow = { frozen: true, kind: 'manual', reason: 'main red' }; }],
  ['freeze unreadable', f => { f.freezeNow = { error: 'branch unreadable' }; }],
  ['main CI turned red', f => { f.mainCiNow = { ok: true, red: true, redShas: ['a'.repeat(40)] }; }],
  ['main CI unreadable', f => { f.mainCiNow = { error: 'runs unreadable' }; }],
])('I29 final freeze and main CI recheck: %s throws before any write', async (_name, mutate) => {
  const f = fixture(); const { verdict, apply } = await sinkRecheck(f, () => mutate(f));
  await refused(f, () => apply({ verdict }));
  expect(f.calls.some(isEnqueue)).toBe(false);
});
it('I29 a main-fix PR is exempt from a red main CI at the recheck and enqueues', async () => {
  const f = fixture(); f.mainFix = true;
  const { verdict, apply } = await sinkRecheck(f, () => { f.mainCiNow = { ok: true, red: true, redShas: ['a'.repeat(40)] }; });
  await apply({ verdict });
  expect(f.calls.some(isEnqueue)).toBe(true);
  expect(ports.wiring.some(([k, , shas]) => k === 'mainFix' && shas.includes('a'.repeat(40)))).toBe(true);
});
it('I29 refuses without the first freeze facts, before any write', async () => {
  const f = fixture(); const { read, verdict } = await planned(f);
  const fresh = async args => ({ ...(await read(args)), freezeAt: undefined });
  await refused(f, () => sink(f, fresh)({ verdict }));
  expect(f.calls.some(isEnqueue)).toBe(false);
});
