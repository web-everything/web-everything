/**
 * @file resume-asks-skipped-seats.test.mjs — RESUME-ASKS-SKIPPED-SEATS.
 *
 * Live 2026-12-22, PR #7917: a review lost one seat to the time limit, and both Codex seats were recorded as skipped. The
 * resume reused the skips as answers, so it could only end in NON-CLAUDE SEAT SHORTFALL. End to end through the review driver
 * with the real resume rule; the fixture is the one of seat-timeout-keep-answers.test.mjs.
 */
// @vitest-environment node
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixtureFs = vi.hoisted(() => ({ root: null, unexpected: [] }));
vi.mock('node:fs', async original => {
  const actual = await original();
  const { resolve, sep } = await import('node:path');
  const { URL: NodeURL, fileURLToPath } = await import('node:url');
  const { default: workerResultSchema } = await import('../../../schemas/worker-result.v1.json');
  const { default: cardBatchPolicy } = await import('../../lib/card-batch-policy.json');
  const bounded = fn => (path, ...args) => {
    if (typeof path === 'number') return fn(path, ...args);
    const absolute = resolve(path instanceof NodeURL ? fileURLToPath(path) : String(path));
    if (!fixtureFs.root || !(absolute === fixtureFs.root || absolute.startsWith(`${fixtureFs.root}${sep}`))) {
      fixtureFs.unexpected.push(absolute);
      throw Error(`fixture refused filesystem read outside its temp root: ${absolute}`);
    }
    return fn(absolute, ...args);
  };
  const { default: reviewPolicyFixture } = await import('../../lib/review-policy.contract.json');
  // Pin the unrelated settings readers in the import graph and reducer to fixture data too.
  const settingsFixtures = new Map([
    ['/settings/fix-executor.json', { fixExecutor: {} }],
    ['/drain-gate-settings.json', { drainBlocksOnCodeQL: true }],
    ['/settings/fix.json', { fix: {} }],
    ['/settings/human-review-surfaces.json', { humanReviewSurfaces: 'narrow' }],
    ['/settings/review.json', {}],
    ['/settings/red-team.json', {}],
  ]);
  const readFile = bounded(actual.readFileSync);
  return { ...actual, readFileSync: (path, ...args) => {
    if (path instanceof NodeURL) path = fileURLToPath(path);
    // An import-time capacity default from the unrelated executor graph is injected data, never a checkout read.
    if (typeof path === 'string' && path.endsWith('/settings/provider-capacity.json')) {
      return JSON.stringify({ providerCapacity: { providers: ['claude', 'codex', 'agy'].map(id => ({ id })) } });
    }
    if (typeof path === 'string' && path.endsWith('/review-policy.contract.json')) return JSON.stringify(reviewPolicyFixture);
    // The prep-review import graph loads this immutable contract before beforeEach creates the fixture root.
    // Supply it as module data, keeping direct filesystem reads bounded to the fixture.
    if (typeof path === 'string' && path.endsWith('/schemas/worker-result.v1.json')) return JSON.stringify(workerResultSchema);
    // Coordination identity only needs the repository exercised by this fixture, independent of the host roster.
    if (typeof path === 'string' && path.endsWith('/lib/swept-repos.json')) return JSON.stringify(['web-everything/web-everything']);
    if (typeof path === 'string' && path.endsWith('/lib/card-batch-policy.json')) return JSON.stringify(cardBatchPolicy);
    for (const [suffix, data] of settingsFixtures) {
      if (typeof path === 'string' && path.endsWith(suffix)) return JSON.stringify(data);
    }
    return readFile(path, ...args);
  }, openSync: bounded(actual.openSync),
    readdirSync: bounded(actual.readdirSync), statSync: bounded(actual.statSync),
    lstatSync: bounded(actual.lstatSync), existsSync: bounded(actual.existsSync) };
});

vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, sources: {} }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => {
  const actual = await original();
  return { ...actual, platformPreference: () => undefined, readPlatformPreferences: () => ({ prefs: {}, errors: [] }),
    readOperatorPolicy: () => ({}),
    cascadePolicy: (name, tool, options) => actual.cascadePolicy(name, tool, { ...options, platform: {}, operatorOverride: {} }) };
});
vi.mock('node:child_process', async original => {
  const actual = await original();
  const refuse = () => { throw Error('unexpected external process in hermetic fixture'); };
  return { ...actual, execFileSync: refuse, execFile: refuse, spawnSync: refuse, spawn: refuse };
});
vi.mock('../telemetry-store.mjs', () => ({ recorderFor: () => null, setActiveRecorder: () => {} }));
vi.mock('../operation-bindings.mjs', () => ({
  resolveOperation: () => { throw Error('fixture requires an injected declaration'); },
  createCliJudgeFactory: () => { throw Error('fixture requires an injected judge'); },
}));
vi.mock('../../lib/dispatch-routing-policy-source.mjs', async () => {
  const { ROUTING_MODEL_CATALOG } = await import('../../lib/dispatch-routing-catalog.mjs');
  const model = ROUTING_MODEL_CATALOG.claude.find(name => name.includes('sonnet'));
  if (!model) throw Error('fixture needs a catalogued Claude model');
  return { ROUTING_POLICY_PATH: 'fixture-routing-policy.json', trustedSnapshot: () => null,
    initialRoutingPolicy: { version: 1, aliases: {}, criticalWorkGate: { kinds: [], openForNonCritical: {} },
      operations: { '*': { provider: 'claude', model, fallback: [] } }, taskTypes: {} } };
});
vi.mock('../../lib/dispatch-routing-policy-io.mjs', async () => {
  const policy = await import('../../lib/dispatch-routing-policy.mjs');
  const readRoutingPolicy = Object.assign(() => policy.DEFAULT_ROUTING_POLICY, { operatorKeys: () => [] });
  return { ...policy, readRoutingPolicy, createRoutingPolicyReader: () => readRoutingPolicy,
    resolveDispatchRoute: () => { throw Error('fixture requires an injected route'); } };
});
vi.mock('../../lib/review-care-exempt-paths.mjs', async original => ({ ...await original(),
  resolveReviewCareExemptPaths: () => ({ value: [] }),
}));
vi.mock('../../lib/gh-throttle.mjs', () => {
  const refuse = () => { throw Error('fixture requires injected GitHub IO'); };
  return { execFileSyncThrottled: refuse, runGhSync: refuse, runGhCliPassthrough: refuse,
    WE_GH_READ_MEMO_DIR: 'WE_GH_READ_MEMO_DIR',
    withCommandTiming: (_context, fn) => fn(), withGhObservation: (_observer, fn) => fn(),
    isGhThrottled: () => false, isGhDeferred: () => false, isRateLimitShaped: () => false };
});
vi.mock('../../lib/prevention-landing-job.mjs', () => ({
  spawnPreventionLandingJob: () => { throw Error('fixture requires injected prevention filing'); },
}));
vi.mock('../../lib/lane-git-hardening.mjs', async original => ({ ...await original(), pinDeveloperDir: () => {} }));
vi.mock('../needs-you-feed.mjs', () => ({ publishAttention: () => { throw Error('unexpected fixture notification'); } }));
vi.mock('../review-pr-io.mjs', () => ({
  recordPostAcceptAdvisoryShadow: () => { throw Error('unexpected fixture advisory write'); },
  recordPostAcceptAdvisoryLoops: () => { throw Error('unexpected fixture advisory write'); },
  recordPostAcceptAdvisoryRating: () => { throw Error('unexpected fixture advisory write'); },
  isBodyFileRefusal: () => false,
}));
vi.mock('../../lib/seat-assessment.mjs', () => ({
  SEAT_ANSWERS_SCHEMA: { type: 'object', properties: {}, required: [], additionalProperties: false },
  assessReviewSeats: () => { throw Error('fixture supplies finished seat answers'); },
}));
vi.mock('../../lib/judge-spawn.mjs', () => ({
  JUDGE_CLI: 'fixture-claude',
  PROBE_DIR_RULE: 'Use the injected fixture scratch directory.',
  DEFAULT_MODEL: 'sonnet', DEFAULT_EFFORT: 'medium', DEFAULT_BUDGET_USD: 1.5,
  FORBIDDEN_ARGV: ['--bare'],
  sessionSeed: fields => JSON.stringify(fields),
  deriveSessionId: () => '11111111-1111-4111-8111-111111111111',
  EFFORT_LEVELS: ['low', 'medium', 'high', 'xhigh', 'max'],
  JUDGE_TIMEOUT_MS: 1_200_000, JUDGE_TIMEOUT_GRACE_MS: 2000,
  JudgeTimeoutError: class extends Error {},
  assertNoForbiddenArgv: () => { throw Error('fixture must not build a judge process'); },
  judgeSpawn: () => { throw Error('fixture requires an injected judge'); },
}));

const NOW = Date.parse('2026-12-22T08:00:00Z');
let root, tick;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'keep-seat-answers-'));
  fixtureFs.root = root;
  tick = NOW;
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.stubEnv('WE_REVIEW_RESUME_PARKED', '1');
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true });
  expect(fixtureFs.unexpected.splice(0)).toEqual([]);
  fixtureFs.root = null;
});

import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { dropSkippedSavedSeats, judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
import { findResumableParkedRun, reviewRunEvidence } from '../../conveyor/review-referral-hold.mjs';

const REPO = 'web-everything/web-everything';
const HEAD = 'd'.repeat(40);
const PATHS = ['scripts/operations/review-pr.mjs'];
const ARGV = ['--pr=1234', `--repo=${REPO}`, '--json'];
const livePr = (over = {}) => ({ number: 1234, headRefOid: HEAD, body: 'the PR description', labels: [{ name: 'review:pending' }], comments: [], ...over });

function build(opts = {}) {
  const readPr = ({ pr, repo }) => ({ state: 'OPEN', clearerId: undefined, createdAt: '', headRefName: 'lane/thing', body: 'the PR description',
    detail: { pr, repo, title: 'a PR', url: `https://example.invalid/${pr}`, labels: ['review:pending'], humanRequired: false, reviewClass: 'pending',
      disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null, humanComment: null,
      diffStat: PATHS.map((p) => ({ path: p, additions: 1, deletions: 0 })) },
    net: { paths: PATHS, base: 'abc123', rev: HEAD, scored: true }, diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true } });
  const declaration = reviewPrOperation({ readPr, codexAdvisory: true, correctnessAdvisory: true, ...opts });
  const registry = createRegistry();
  registry.register(declaration);
  return { declaration, registry };
}

/** Every seat accepts, except the ones named in `timeout`, which run out of time. `asked` lists the spawned lenses.
 * `skip` maps a lens to the skip its unavailable provider leaves behind (the shape of `createDefaultJudge`). */
function panel({ timeout = [], finding = [], skip = {}, answer = {} } = {}) {
  const asked = [];
  return { asked, makeJudge: () => async (request) => {
    if (request?.skipSpawn?.answer != null) return judgeOutcome(request.skipSpawn.answer);
    if (request.lens === 'referral-verifier') return judgeOutcome({ verifications: [] });
    asked.push(request.lens);
    if (timeout.includes(request.lens)) throw Object.assign(new Error(`seat ${request.lens} timed out`), { timedOut: true, timeoutMs: 1_200_000, wallMs: 1_200_025 });
    if (Object.hasOwn(answer, request.lens)) return judgeOutcome(answer[request.lens]);
    if (Object.hasOwn(skip, request.lens)) return judgeOutcome({ summary: `skipped: ${skip[request.lens].reason}`, findings: [], skipped: skip[request.lens] });
    return judgeOutcome({ summary: 'looked', findings: finding.includes(request.lens)
      ? [{ summary: 'an unchecked input reaches argv', file: PATHS[0], disposition: 'blocker' }] : [] }, { costUsd: 0.1, sessionId: `s-${request.lens}` });
  } };
}

async function dispatch({ store, seats, id, pr = livePr(), opts, argv = ARGV, parallelJudges = true }) {
  const { declaration, registry } = build(opts);
  const applied = [];
  const errors = [];
  const rows = () => store.list().map((n) => reviewRunEvidence(store.read(n))).filter(Boolean);
  const out = await runReviewLoopOnce({ declaration, registry, argv: [...argv, `--cwd=${root}`],
    store, makeJudge: seats.makeJudge, mintRunId: () => id,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map((t) => [t, async () => { applied.push(t); return { ok: true }; }])),
    appendLearning: () => ({ path: join(root, 'learnings.json') }), fileItem: async () => ({ code: 0, lines: ['{}'] }),
    now: () => new Date(tick++).toISOString(), clock: () => tick++,
    acceptPolicy: { value: { unattendedAcceptRequiresCleanReferrals: true } },
    redTeamOnSkipSettings: () => ({ value: { ciHeldRecordRetryMax: 0 } }),
    advisorySettings: () => ({ value: { mode: 'off' } }), advisoryLog: () => {},
    readResumePr: () => pr, cardReadable: () => false,
    findFiledPrevention: () => null, findFiledRoundCards: () => null,
    readAcceptancePr: () => pr, parallelJudges, diagnostics: { log: (_site, error) => { errors.push(String(error?.message ?? error)); return { ok: true }; } },
    seatLanes: { acquire: async ({ step }) => ({ cwd: join(root, 'lanes', step), release: () => {} }) },
    findResumableRun: () => findResumableParkedRun(pr, rows(), { repo: REPO })?.id ?? null });
  return { out, applied, rows, errors };
}

describe('RESUME-ASKS-SKIPPED-SEATS: a saved skip is not an answer, so a resume asks that seat again', () => {
  const CRASHED = { provider: 'codex', reason: 'spawn failed — juror timed out', crashed: true };
  const BOTH_CODEX = { simplicity: CRASHED, 'codex-correctness': CRASHED };
  /** One run that lost correctness to the time limit while the seats in `skip` were skipped. */
  async function parkedWith(skip, over = {}) {
    const store = createMemoryRunStore();
    const seats = panel({ timeout: ['correctness'], skip, ...over });
    const { out } = await dispatch({ store, seats, id: 'review-pr-first' });
    expect(out.stopped).toBe('juror-timeout');
    const saved = store.read('review-pr-first').prefilledSeats;
    expect(saved.filter(s => s.value.skipped)).toHaveLength(Object.keys(skip).length);
    return { store, asked: seats.asked, saved };
  }

  it('a resumed review asks its skipped Codex seats again and reaches the verdict of a clean run', async () => {
    const { store, saved } = await parkedWith(BOTH_CODEX);
    const seats = panel();
    const { out, errors } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(errors).toEqual([]); // before the fix: blocked-on-infra: NON-CLAUDE SEAT SHORTFALL: 0/1
    expect([...seats.asked].sort()).toEqual(['codex-correctness', 'correctness', 'simplicity']);
    expect(out.run.id).toBe('review-pr-first');
    const kept = saved.find(s => !s.value.skipped);
    expect(kept.request.lens).toBe('security');
    expect(out.run.findings[kept.step]).toEqual(kept.value);
    const clean = await dispatch({ store: createMemoryRunStore(), seats: panel(), id: 'review-pr-clean' });
    expect(out.run.findings.reduce).toEqual(clean.out.run.findings.reduce);
    expect(out.run.prefilledSeats ?? []).toEqual([]);
  });

  it.each([
    ['a crash or its own time limit', CRASHED],
    ['no quota', { provider: 'codex', reason: 'codex quota exhausted (no fallback provider configured)' }],
    ['a provider that does not respond', { provider: 'antigravity', reason: 'provider-unresponsive' }],
    ['a seat runner that skipped', { provider: 'agy', reason: 'agy seat skipped: agy-gemini seat cap 0' }],
  ])('%s: only that seat and the timed-out one are asked, a real Codex answer is kept', async (_, skipped) => {
    const { store, saved } = await parkedWith({ simplicity: skipped });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect([...seats.asked].sort()).toEqual(['correctness', 'simplicity']);
    expect(out.run.id).toBe('review-pr-first');
    for (const s of saved.filter(s => !s.value.skipped)) expect(out.run.findings[s.step]).toEqual(s.value);
  });

  it('a run resumed by its id asks the skipped seats again too', async () => {
    const { store } = await parkedWith(BOTH_CODEX);
    const seats = panel();
    const { out, errors } = await dispatch({ store, seats, id: 'unused', argv: ['--resume=review-pr-first', '--json'] });
    expect(errors).toEqual([]);
    expect([...seats.asked].sort()).toEqual(['codex-correctness', 'correctness', 'simplicity']);
    expect(out.run.id).toBe('review-pr-first');
  });

  it('every saved seat skipped: still the same run, every open seat is asked, one attempt is spent', async () => {
    const { store, asked } = await parkedWith({ security: CRASHED, ...BOTH_CODEX });
    const seats = panel();
    const { out, rows } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect([...seats.asked].sort()).toEqual([...asked].sort());
    expect(out.run.id).toBe('review-pr-first');
    expect(store.read('review-pr-second')).toBeFalsy();
    expect(rows()).toEqual([expect.objectContaining({ id: 'review-pr-first', seatResumes: 1 })]);
  });

  it('skipped again: no verdict, nothing published, and the dispatch after it is a full panel in a new run', async () => {
    const { store, asked } = await parkedWith(BOTH_CODEX);
    const second = panel({ skip: BOTH_CODEX });
    const again = await dispatch({ store, seats: second, id: 'review-pr-second' });
    expect([...second.asked].sort()).toEqual(['codex-correctness', 'correctness', 'simplicity']); // each once
    expect(again.errors.join()).toContain('NON-CLAUDE SEAT SHORTFALL: 0/1');
    expect(again.out.run.verdict).toBeFalsy();
    expect(again.applied).toEqual([]);
    const third = panel();
    const { out } = await dispatch({ store, seats: third, id: 'review-pr-third' });
    expect(out.run.id).toBe('review-pr-third');
    expect([...third.asked].sort()).toEqual([...asked].sort());
  });

  it('a skipped seat that is no longer in the seat list is not asked', async () => {
    const { store } = await parkedWith({ simplicity: CRASHED });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', opts: { codexAdvisory: false } });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked).not.toContain('simplicity');
  });

  it('a new head never uses the old run, skipped seats or not', async () => {
    const { store, asked } = await parkedWith(BOTH_CODEX);
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', pr: livePr({ headRefOid: 'e'.repeat(40) }) });
    expect(out.run.id).toBe('review-pr-second');
    expect([...seats.asked].sort()).toEqual([...asked].sort());
  });

  it('the seats asked again start together with the timed-out one, and the skips are off the record before the first starts', async () => {
    const { store } = await parkedWith(BOTH_CODEX);
    const started = [];
    let open;
    const all = new Promise(resolve => { open = resolve; });
    const seats = { makeJudge: () => async request => {
      if (request?.skipSpawn?.answer != null) return judgeOutcome(request.skipSpawn.answer);
      expect(store.read('review-pr-first').prefilledSeats.map(s => s.request.lens)).toEqual(['security']);
      started.push(request.lens);
      if (started.length === 3) open();
      await all; // a seat that waited for another one to finish would hang here
      return judgeOutcome({ summary: 'looked', findings: [] }, {});
    } };
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(started.sort()).toEqual(['codex-correctness', 'correctness', 'simplicity']);
    expect(out.run.findings.reduce).toBeTruthy();
  });

  it('a saved real finding is kept and still decides the verdict', async () => {
    const { store } = await parkedWith(BOTH_CODEX, { finding: ['security'] });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(seats.asked).not.toContain('security');
    expect(out.run.findings.reduce.verdict).toBe('changes');
  });

  it('with the seats one after another, the skipped ones are asked too and nothing saved is left over', async () => {
    const { store } = await parkedWith(BOTH_CODEX);
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', parallelJudges: false });
    expect(seats.asked).toEqual(['correctness', 'simplicity', 'codex-correctness']);
    expect(store.read(out.run.id)).not.toHaveProperty('prefilledSeats');
  });

  it('an answer that only mentions a skip is an answer: a skipped shadow, or the word in the summary', async () => {
    const answer = { security: { summary: 'looked', findings: [], shadow: { provider: 'agy', status: 'skipped' } },
      simplicity: { summary: 'skipped: nothing, all files were read', findings: [] } };
    const { store } = await parkedWith({}, { answer });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(seats.asked).toEqual(['correctness']);
    expect(out.run.id).toBe('review-pr-first');
  });

  it('one log line names the run and the seats asked again, and none is written when nothing was dropped', async () => {
    const lines = [];
    vi.spyOn(process.stderr, 'write').mockImplementation(line => { lines.push(String(line)); return true; });
    const said = () => lines.filter(line => line.startsWith('saved seats:'));
    const skipped = await parkedWith(BOTH_CODEX);
    await dispatch({ store: skipped.store, seats: panel(), id: 'review-pr-second' });
    expect(said()).toEqual(['saved seats: run review-pr-first asks 2 skipped seat(s) again (judgeAdvisory, judgeCorrectnessAdvisory)\n']);
    lines.length = 0;
    const plain = await parkedWith({});
    await dispatch({ store: plain.store, seats: panel(), id: 'review-pr-second' });
    expect(said()).toEqual([]);
  });

  it('dropSkippedSavedSeats changes only what is marked skipped', () => {
    const real = { step: 'a', value: { summary: 'looked', findings: [] } };
    const skip = { step: 'b', value: { summary: 'skipped: x', findings: [], skipped: { reason: 'x' } } };
    for (const run of [null, undefined, {}, { prefilledSeats: null }, { prefilledSeats: 'x' }, { prefilledSeats: [] },
      { prefilledSeats: [real, null, {}, { value: null }] }]) expect(dropSkippedSavedSeats(run)).toBe(run);
    expect(dropSkippedSavedSeats({ id: 'r', prefilledSeats: [skip, real, skip] })).toEqual({ id: 'r', prefilledSeats: [real] });
    expect(dropSkippedSavedSeats({ id: 'r', prefilledSeats: [skip] })).toEqual({ id: 'r' });
  });
});
