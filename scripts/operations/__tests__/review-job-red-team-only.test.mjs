import { gqlAccount, restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { createHash } from 'node:crypto';
import { createRedTeamIo, renderRedTeamComment, runRedTeam } from '../review-extra-seats.mjs';
import { liveResultGateState, redTeamGateMarker, sealedBreakKeys } from '../../lib/red-team-gate.mjs';
import { settleRedTeamSkip } from '../../lib/red-team-skip-outcome.mjs';
import { createRedTeamCarryIo } from '../../lib/red-team-carry-io.mjs';
import { redTeamCheckRunPayload, evaluateRedTeamCheckFact } from '../../lib/red-team-check-run.mjs';
import { readRedTeamCarry } from '../../lib/red-team-carry-machine.mjs';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import * as claimPids from '../../lib/pid-alive.mjs';
import { staleNotOwedWitness, trustedAcceptProof } from '../../lib/review-red-team-on-skip.mjs';
import * as jobModule from '../review-job.mjs';
import { cachedClaudeAgents } from '../../lib/claude-agents-cache.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { planRedTeamOnSkip, redTeamSkipNeedsSettlement, runRedTeamOnSkip, planRedTeamRecovery, abandonStaleRedTeamRun, recoveryProbe, clearedPassStateRefusal } from '../../lib/review-red-team-on-skip.mjs';
import { redTeamForHead, redTeamMarker } from '../../lib/red-team-gate.mjs';
import { redTeamOwedFor } from '../../lib/review-red-team-policy.mjs';
import { VERDICTS } from '../../lib/jury-core.mjs';
import { writeJsonAtomic } from '../../lib/atomic-json-file.mjs';
import { recordRedTeamStatus, readRedTeamStatus, readDrainRedTeamEvidence, redTeamStatusDir, readRecoveryWitness } from '../../lib/drain-red-team-evidence.mjs';
import { proveCardOnlyHeadMove } from '../../lib/card-only-head-move.mjs';
import { createReviewJobIo as productionJobIo, execReadRaw, prepareReviewArc, runReviewJob, dispatchReviewJob, writeJobRecord, redTeamRunnerArgs } from '../review-job.mjs';
import { createExtraSeatsIo } from '../review-extra-seats.mjs';
import { newRunRecord, writeRun } from '../run-store.mjs';
import { OPERATOR_LOGINS } from '../../lib/marker-authorship.mjs';
import { execFileSyncThrottled } from '../../lib/gh-throttle.mjs';
import { ruledRedTeamRerun, sealedRedTeamRerunCandidate } from '../../lib/red-team-run-result.mjs';

vi.mock('../../lib/red-team-status-labels.mjs', () => ({ syncRedTeamStatusLabels: vi.fn() }));
const jobClaimHost = vi.hoisted(() => ({ active: false }));
vi.mock('node:os', async original => {
  const os = await original();
  return { ...os, hostname: () => jobClaimHost.active ? 'fixture-host' : os.hostname(),
    homedir: () => jobClaimHost.home ?? os.homedir() };
});
vi.mock('../../lib/atomic-json-file.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, writeJsonAtomic: vi.fn(actual.writeJsonAtomic) };
});

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), pr = 5762;
const headFixture = () => ({ expectedHead: head, io: { liveHead: () => head } });
const payload = () => ({ verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } });

// Migrate legacy normalized fixtures to raw witnesses; the production reader is exercised below
// and in review-recovery-witness.test.mjs. Each queued fixture persists its panel read first.
function createReviewJobIo(options = {}) {
  if (!options.env?.WE_SHARED_RUNS_DIR) return productionJobIo(options);
  let current;
  const probe = { ...recoveryProbe(), isAlive: pid => {
    const e = options.readEvidence?.({ repo, pr, head, env: options.env });
    return e ? e.inFlight === false && [undefined, false].includes(e.queued) ? false : true : pid === process.pid;
  } };
  const readWitness = key => {
    const injected = options.readStatus?.({ ...key, env: options.env });
    const w = readRecoveryWitness({ ...key, env: options.env, readScorecards: () => {
    if (options.readSeatRecords) return options.readSeatRecords();
    const e = options.readEvidence?.(key);
    return Array.from({ length: e?.completedRecorded || current?.redTeamMode === 'resume' ? 1 : e?.failedSeatCount ?? 0 },
      () => ({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head,
        status: e?.completedRecorded || current?.redTeamMode === 'resume' ? 'ok' : 'unparseable' }));
    } });
    return injected === undefined ? w : { ...w, rawWriter: { ...w.rawWriter, parsed: injected } };
  };
  const real = productionJobIo({ ...options, readWitness, recoveryProbe: probe });
  return { ...real, redTeamStatus(input) {
    current = input;
    if (input.status === 'queued' && input.redTeamMode) {
      writeRun({ ...newRunRecord({ id: 'review-pr-fixture', op: 'review-pr', input: { repo, pr } }),
        ...input.loopPayload }, options.env.WE_SHARED_RUNS_DIR);
      let w;
      try { w = readWitness({ repo, pr, head }); } catch (e) { throw Error(`${e.message}; inspect evidence before retrying`); }
      if (planRedTeamRecovery(w, { now: Date.now(), probe, deadlineMs: 7200000 }).abandon)
        abandonStaleRedTeamRun({ repo, pr, head, env: options.env }, { readWitness: () => readWitness({ repo, pr, head }), probe });
    }
    return real.redTeamStatus(input);
  } };
}
function executionPrior(key, { readStatus = readRedTeamStatus, readEvidence } = {}) {
  const raw = readStatus(key), e = readEvidence(key);
  const p = planRedTeamRecovery({ ...key, rawWriter: { parsed: raw }, newest: payload(), markers: {},
    seats: [{ status: 'ok' }] }, { now: Date.now(), deadlineMs: 7200000,
    probe: { ...recoveryProbe(), isAlive: () => e?.inFlight === false && !e.queued ? false : true } });
  return p.mode === 'skip' ? raw : p.executionPrior;
}

describe('lane Git hardening', () => {
  it.each(['prepareLane', 'fetchRedTeamHead'])('%s hardens every Git call against inherited lane commands', method => {
    const env = {
      ...process.env,
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'core.alternateRefsCommand', GIT_CONFIG_VALUE_0: 'lane-owned-alternate-command',
      GIT_CONFIG_KEY_1: 'review.fixture', GIT_CONFIG_VALUE_1: 'preserved',
      GIT_EXTERNAL_DIFF: 'lane-owned-diff-command', REVIEW_FIXTURE_TOKEN: 'preserved',
    };
    const original = { ...env }, calls = [];
    const exec = (file, args, options) => {
      calls.push({ file, args, options });
      if (file === 'gh') return JSON.stringify({ headRefOid: head });
      if (args[0] === 'config') return '';
      if (args[0] === 'remote') return `git@github.com:${repo}.git`;
      return args.includes('fetch') ? '' : `${head}\n`;
    };
    const io = createReviewJobIo({ env, exec, spawnPack: (file, args, options) => { calls.push({ file, args, options }); return { status: 0, stdout: Buffer.alloc(0) }; }, readConfig: (file, args, options) => {
      calls.push({ file, args, options });
      expect(options.timeout).toBe(30_000);
      return { status: 1, stdout: '', stderr: '' };
    } });
    expect(io[method]({ lanePath: '/lanes/lane-7', repo, pr, head })).toEqual({ head });
    const gitCalls = calls.filter(call => call.file === 'git');
    expect(gitCalls).toHaveLength(12);
    expect(gitCalls.map(({ args }) => args.find(arg => [
      'config', 'remote', 'init', 'fetch', 'rev-parse', 'pack-objects', 'index-pack', 'cat-file',
    ].includes(arg)))).toEqual([
      'config', 'config', 'remote', 'init', 'fetch', 'rev-parse',
      'pack-objects', 'index-pack', 'rev-parse', 'rev-parse', 'cat-file', 'cat-file',
    ]);
    const isolatedCalls = new Set([4, 5, 6, 8, 10]);
    for (const [index, { args, options }] of gitCalls.entries()) {
      // Read Git's effective configuration, not just our helper's object shape.
      // This executes no fetch, callback, or repository write.
      const config = key => execFileSync('git', ['config', '--get', key], {
        env: options.env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
      }).trim();
      expect(config('core.alternateRefsCommand')).toBe('true');
      expect(config('core.fsmonitor')).toBe('false');
      expect(config('core.hooksPath')).toBe('/dev/null');
      expect(() => config('review.fixture')).toThrow();
      expect(options.env.GIT_CONFIG_NOSYSTEM).toBe('1');
      expect(options.env.GIT_CONFIG_SYSTEM).toBe(options.env.GIT_CONFIG_GLOBAL);
      const { GIT_TEMPLATE_DIR: _template, ...templateFree } = gitCalls[0].options.env;
      expect(options.env).toEqual(args[0] === 'init' || args.includes('index-pack') || args.includes('cat-file') || isolatedCalls.has(index)
        ? templateFree : gitCalls[0].options.env);
      expect(options.env.GIT_EXTERNAL_DIFF).toBeUndefined();
      expect(options.env.GIT_NO_LAZY_FETCH).toBe('1');
      expect(options.env.REVIEW_FIXTURE_TOKEN).toBe('preserved');
      expect(options).toMatchObject({ cwd: isolatedCalls.has(index) ? expect.stringMatching(/iso\.git$/) : args[0] === 'init' ? expect.stringMatching(/review-git-config-/) : '/lanes/lane-7', timeout: args.includes('--name-only') ? 30_000 : 180_000, maxBuffer: args.includes('pack-objects') || args.includes('index-pack') || args.includes('cat-file') ? 1024 ** 3 : 1024 * 1024 });
    }
    expect(env).toEqual(original);
  });
});

describe('review-job CLI --red-team-only', () => {
  it.each([
    [[], 1],
    [['--red-team-only'], 0],
    [['--red-team-only=fresh'], 0],
    [['--red-team-only=resume'], 0],
  ])('rates only ordinary completed reviews (%j)', (flags, expectedRatings) => {
    const source = `
      import { runReviewJobCli } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-job.mjs')).href)};
      const ratings = [];
      runReviewJobCli(process.argv.slice(1), {
        runJob: () => ({ sessionSlug: 'review-5762', refused: false }),
        rate: path => ratings.push(path),
      });
      process.stdout.write(JSON.stringify({ ratings }) + '\\n');
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', source,
      'run', `--expected-head=${head}`, '--pr=5762', `--repo=${repo}`, ...flags], {
      encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '' },
    });
    const [result, { ratings }] = output.trim().split('\n').map(line => JSON.parse(line));
    expect(result).toEqual({ sessionSlug: 'review-5762', refused: false });
    expect(ratings).toHaveLength(expectedRatings);
    if (expectedRatings) expect(ratings[0]).toMatch(/review-5762\.log$/);
  });
  it.each([
    [[], false, 'fresh'],
    [['--red-team-only'], true, 'auto'],
    [['--red-team-only=fresh'], true, 'fresh'],
    [['--red-team-only=resume'], true, 'resume'],
    [['--red-team-only=unknown'], true, 'unknown'],
    [['--red-team-only='], true, ''],
  ])('passes %j to the job without losing its recovery mode', (flags, redTeamOnly, redTeamMode) => {
    const source = `
      import { runReviewJobCli } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-job.mjs')).href)};
      runReviewJobCli(process.argv.slice(1), { runJob: options => options });
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', source,
      'run', `--expected-head=${head}`, '--pr=5762', '--repo=web-everything/web-everything', '--prefer-lane=7', ...flags], {
      encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '' },
    });
    expect(JSON.parse(output)).toEqual({ pr: '5762', repo, preferLane: 7, redTeamOnly, redTeamMode, expectedHead: head });
  });
});

function fakeIo(over = {}) {
  return { root: '/daemon', now: () => 1_000, newActorId: () => 'actor',
    liveHead: () => head,
    readRequestOwner: () => 'ours',
    readPrevCompletion: () => null, claim: vi.fn(() => ({ ok: true })),
    updateRecord: vi.fn(), unclaim: vi.fn(), acquireLane: vi.fn(() => ({ lanePath: '/lanes/lane-7' })),
    releaseLane: vi.fn(), log: vi.fn(), report: vi.fn(), runLoop: vi.fn(), runExtraSeats: vi.fn(),
    carryAcrossRebaseSetting: vi.fn(), readCarryEvidence: vi.fn(), restampVerdict: vi.fn(),
    speculativeRedTeamSetting: vi.fn(() => ({ enabled: true })), startSpeculativeRedTeam: vi.fn(),
    readRedTeamOnlyPayload: vi.fn(() => ({ head, loopPayload: payload() })),
    prepareLane: vi.fn(() => ({ head })), clearRedTeamQueued: vi.fn(),
    fetchRedTeamHead: vi.fn(() => ({ head })),
    runRedTeam: vi.fn(() => ({ status: 'ran', findings: [], comment: { status: 'posted' } })),
    runRedTeamGate: vi.fn(() => ({ status: 'ok', outcome: 'advisory' })), redTeamStatus: vi.fn(), ...over };
}

describe('RT-RULING-REPUBLISH-CHECK admission', () => {
  const policy = usePolicyFixture(new Date('2026-12-02T18:00:00Z'));
  const checkApp = { id: 123 };
  let start, namespace;
  beforeEach(() => {
    jobClaimHost.active = true;
    start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('fixture-start');
    namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue('fixture-namespace');
  });
  afterEach(() => { start.mockRestore(); namespace.mockRestore(); jobClaimHost.active = false; });
  function setup() {
    const root = policy.root, env = { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs') };
    const finding = { summary: 'released break', category: 'edge-case', file: 'scripts/example.mjs', line: 3,
      impactIfUnfixed: 'broken', confirmedByRecheck: true };
    const result = { author: { login: 'web-everything', id: 332649731, type: 'Bot' }, createdAt: '2026-12-02T16:00:00Z',
      body: renderRedTeamComment({ pr, rev: head, findings: [finding], recheckStatus: 'ok', foldedVerdict: 'changes' }) };
    const id = liveResultGateState([result], pr, head).resultId;
    const note = (outcome, body, time) => ({ author: { login: OPERATOR_LOGINS[0], id: restAccount(OPERATOR_LOGINS[0]).id, type: 'User' }, createdAt: time,
      body: `${redTeamGateMarker(pr, head, outcome, id)}\n${body}` });
    const live = { head, comments: [result,
      note('round-cap', '- 1 confirmed break(s) NOT sent back: cap (#1).', '2026-12-02T16:01:00Z'),
      note('operator-card', '- 1 finding(s) carded by the operator to `we:backlog/8141-fixture.md` (#1).', '2026-12-02T17:00:00Z')],
      checkFact: { ok: false, reason: 'red-team check run failed (failure)' } };
    const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ repo, pr, head, status: 'finished', result: 'ran', sealedBreaks: sealedBreakKeys([finding]) }));
    const readWitness = () => {
      const bytes = readFileSync(path);
      return { repo, pr, head, rawWriter: { parsed: JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') },
        newest: payload(), seats: [{ status: 'ok' }], markers: { retry: existsSync(`${path}.retry-1`), redispatch: null } };
    };
    const input = { repo, pr, loopPayload: payload(), status: 'queued', redTeamMode: 'fresh', ruledRerun: id };
    const options = { root, env, readWitness, readRuledEvidence: () => live, now: () => Date.parse('2026-12-02T18:00:00Z'),
      recoveryProbe: { host: 'fixture', namespace: 'fixture', isAlive: () => false },
      readStandingRuling: () => null, readComments: () => live.comments, readSeatRecords: () => [], log: () => {},
      exec: () => { throw Error('unexpected external call'); },
      writeStatus: (value, opts) => recordRedTeamStatus(value, { ...opts, host: 'fixture', namespace: 'fixture', readPidStart: () => 'fixture' }) };
    return { path, live, input, options, env, id };
  }
  it('ruled admission spends the marker and records retryCount 1 before provider work; a second spend refuses', () => {
    const f = setup();
    const admitted = productionJobIo(f.options).redTeamStatus(f.input);
    expect(existsSync(`${f.path}.retry-1`)).toBe(true);
    expect(admitted.redTeamAdmission).toMatchObject({ retrySpent: true, ruledResult: { id: f.id }, queued: { retryCount: 1 } });
    expect(() => recordRedTeamStatus({ ...f.input, retryCount: 1 }, { env: f.env,
      host: 'fixture', namespace: 'fixture', readPidStart: () => 'fixture' })).toThrow(expect.objectContaining({ code: 'RED_TEAM_RETRY_ADMITTED' }));
  });
  it('a security miss that arrives during admission refuses the ruled run and keeps the retry unspent', () => {
    const f = setup(), readWitness = f.options.readWitness;
    const clean = [{ status: 'ok', findings: [] }];
    let reads = 0;
    f.options.readWitness = key => ({ ...readWitness(key),
      headRows: ++reads === 1 ? clean : [...clean, { findings: [{ summary: 'auth bypass', category: 'security' }] }] });
    expect(() => productionJobIo(f.options).redTeamStatus(f.input)).toThrow('ruled rerun release withdrawn or result changed');
    expect(existsSync(`${f.path}.retry-1`)).toBe(false);
  });
  it('production queued publication preserves the admitted ruled run through the seat guard', async () => {
    const f = setup(), checks = [{ id: 1, app: checkApp, ...redTeamCheckRunPayload({ repo, pr, headSha: head,
      status: 'finished', hold: 'confirmed break' }) }];
    const loopPayload = f.input.loopPayload;
    // Exercise provider selection after admission, beyond the empty-diff/card-only skips.
    Object.assign(loopPayload.findings.read, { diffText: 'diff --git a/scripts/example.mjs b/scripts/example.mjs\n+changed',
      netChangedFiles: ['scripts/example.mjs'] });
    // The stored newest review must carry the same read, or admission sees changed recovery evidence.
    const readWitness = f.options.readWitness;
    f.options.readWitness = key => ({ ...readWitness(key), newest: structuredClone(loopPayload) });
    const checkFact = () => evaluateRedTeamCheckFact({ repo, pr, headSha: head, appId: checkApp.id, checkRuns: checks });
    Object.defineProperty(f.live, 'checkFact', { get: checkFact });
    const write = f.options.writeStatus;
    f.options.writeStatus = (value, options) => write(value, { ...options,
      appWriterProbe: () => {}, postPublicationHold: () => ({ ok: true }),
      postCheckRun: ({ payload }) => { checks.push({ ...payload, id: checks.length + 1, app: checkApp }); return { ok: true }; } });
    expect(checkFact()).toEqual({ ok: false, reason: 'red-team check run failed (failure)' });
    const admitted = productionJobIo(f.options).redTeamStatus(f.input);
    expect(checks).toHaveLength(2);
    expect(checkFact()).toEqual({ ok: false, reason: 'red-team check run in progress or incomplete' });
    expect(existsSync(`${f.path}.retry-1`)).toBe(true);
    const cliAvailable = vi.fn(() => false), runSeat = vi.fn();
    const seatIo = { ...createExtraSeatsIo({ env: f.env }),
      readSeatSettings: () => ({ tool: {}, platform: {} }), readHeadMessage: () => '', readAiRouting: () => ({}),
      readRecords: () => [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok',
        findings: [{ summary: 'released break', category: 'edge-case', file: 'scripts/example.mjs', line: 3,
          impactIfUnfixed: 'broken', confirmedByRecheck: true }] }],
      readRedTeamStatus: key => readRedTeamStatus({ ...key, env: f.env }),
      readRecoveryComments: () => f.live.comments, readRecoveryHead: () => head,
      readRecoveryCheckFact: checkFact, readStandingRuling: () => null, cliAvailable, runSeat, log: () => {} };
    const out = await runRedTeam({ repo, pr, lanePath: policy.root, loopPayload, redTeamMode: 'fresh',
      redTeamAdmission: admitted.redTeamAdmission, env: f.env }, seatIo);
    expect(out).toMatchObject({ status: 'skipped', reason: expect.stringContaining('no provider available') });
    expect(out.reason).toContain('CLI not found on PATH');
    expect(cliAvailable).toHaveBeenCalled();
    expect(runSeat).not.toHaveBeenCalled();
    expect(readRedTeamStatus({ repo, pr, head, env: f.env }).retryCount).toBe(1);
  });
  it.each(['returned failure', 'thrown failure'])('failed running publication (%s) refunds the ruled rerun before a model launches', failure => {
    const f = setup(), prod = productionJobIo(f.options);
    const model = vi.fn();
    const statuses = [];
    const seat = createRedTeamIo({ env: f.env, recordStatus: (input, options) => {
      statuses.push(input.status);
      const outcome = recordRedTeamStatus(input, { ...options,
        appWriterProbe: () => {}, postPublicationHold: () => ({ ok: true }),
        postCheckRun: () => ({ ok: false, reason: 'publication outage' }), log: () => {} });
      expect(readRedTeamStatus({ repo, pr, head, env: f.env }).status).toBe('running');
      if (failure === 'thrown failure') throw Error('publication outage after persistence');
      return outcome;
    } });
    const io = fakeIo({ redTeamStatus: prod.redTeamStatus, clearRedTeamQueued: prod.clearRedTeamQueued,
      runRedTeam: input => {
        try { seat.redTeamStatus({ ...input, status: 'running' }); }
        catch { return { status: 'skipped', deferredByGuard: true, reason: 'publication outage' }; }
        model();
        return { status: 'ran', findings: [] };
      } });
    runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh', ruledRerun: f.id }, io);
    expect(statuses).toEqual(['running']);
    expect(model).not.toHaveBeenCalled();
    const after = readRedTeamStatus({ repo, pr, head, env: f.env });
    expect(after).toMatchObject({ status: 'finished', result: 'ran' });
    expect(after.retryCount).toBeUndefined();
    expect(existsSync(`${f.path}.retry-1`)).toBe(false);
    expect(sealedRedTeamRerunCandidate(after, head)).toBe(true);
    expect(ruledRedTeamRerun({ comments: f.live.comments, pr, head, status: after, checkFact: f.live.checkFact,
      repo, standingRuling: null, env: f.env })).toBe(true);
    // The recovered publication path admits exactly one new attempt on this head.
    expect(prod.redTeamStatus(f.input).redTeamAdmission.retrySpent).toBe(true);
    expect(() => prod.redTeamStatus(f.input)).toThrow();
  });
  it.each(['published', 'drain-scan', 'replacement running', 'replacement finished', 'no queued predecessor', 'unreadable replacement'])(
    'failed-start rollback preserves the spend or hold for %s', variant => {
      const f = setup();
      if (variant !== 'no queued predecessor') productionJobIo(f.options).redTeamStatus(f.input);
      const env = { ...f.env, WE_RED_TEAM_GATE_SOURCE: variant === 'drain-scan' ? 'drain-scan' : 'both' };
      let replacement;
      const seat = createRedTeamIo({ env, recordStatus: (input, options) => {
        const outcome = recordRedTeamStatus(input, { ...options,
          appWriterProbe: () => {}, postPublicationHold: () => ({ ok: true }),
          postCheckRun: () => ({ ok: variant === 'published', reason: 'publication outage' }), log: () => {} });
        if (variant.startsWith('replacement ')) {
          recordRedTeamStatus({ ...f.input, status: variant.endsWith('running') ? 'running' : 'finished',
            result: 'failed', admissionId: 'later-writer' }, { env });
          replacement = readFileSync(f.path, 'utf8');
        } else if (variant === 'unreadable replacement') writeFileSync(f.path, '{unreadable');
        return outcome;
      } });
      const start = () => seat.redTeamStatus({ ...f.input, status: 'running' });
      if (['published', 'drain-scan'].includes(variant)) expect(start().published).toBe(variant === 'published');
      else expect(start).toThrow();
      expect(existsSync(`${f.path}.retry-1`)).toBe(variant !== 'no queued predecessor');
      if (replacement) expect(readFileSync(f.path, 'utf8')).toBe(replacement);
      else if (variant === 'unreadable replacement') expect(readFileSync(f.path, 'utf8')).toBe('{unreadable');
      else expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'running',
        ...(variant !== 'no queued predecessor' ? { retryCount: 1 } : {}) });
      if (variant !== 'published') expect(existsSync(`${f.path}.unpublished`)).toBe(true);
    });
  it.each(['newer result', 'withdrawn release', 'head moved'])('evidence changed between plan and admission refuses: %s', change => {
    const f = setup();
    const write = f.options.writeStatus;
    f.options.writeStatus = (value, options) => {
      if (change === 'withdrawn release') f.live.comments.pop();
      else if (change === 'head moved') f.live.head = 'b'.repeat(40);
      else f.live.comments.push({ ...f.live.comments[0], createdAt: '2026-12-02T17:30:00Z',
        body: f.live.comments[0].body.replace('released break', 'different break') });
      return write(value, options);
    };
    expect(() => productionJobIo(f.options).redTeamStatus(f.input)).toThrow(/ruled|release|result/);
    expect(existsSync(`${f.path}.retry-1`)).toBe(false);
  });
  it('a ruled rerun that posts keeps its verdict and miss count in the stored result', () => {
    const f = setup();
    const prod = productionJobIo(f.options);
    const io = fakeIo({ runRedTeam: vi.fn(() => ({ status: 'ran', findings: [], foldedVerdict: 'accept', confirmedMissCount: 0,
      comment: { status: 'posted' } })) });
    for (const method of ['redTeamStatus', 'clearRedTeamQueued', 'settleRedTeamSkip', 'restoreRedTeamAdmission']) {
      if (prod[method]) io[method] = prod[method];
    }
    runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh', ruledRerun: f.id }, io);
    expect(readRedTeamStatus({ repo, pr, head, env: f.env }).result).toMatchObject({ status: 'ran', foldedVerdict: 'accept', confirmedMissCount: 0 });
  });
  it.each([
    ['disabled execution', { status: 'disabled', reason: 'kill switch thrown' }],
    ['guard deferral', { status: 'not-owed', deferredByGuard: true, reason: 'transient read' }],
    ['cap deferral', { status: 'skipped', deferredByCap: true, reason: 'daily cap' }],
  ])('a ruled rerun %s before any model call refunds the marker and keeps the ruled result eligible', (kind, runnerOut) => {
    const f = setup();
    const prod = productionJobIo(f.options);
    const io = fakeIo({ runRedTeam: vi.fn(input => {
      expect(input.redTeamAdmission).toMatchObject({ retrySpent: true, ruledResult: { id: f.id } });
      return runnerOut;
    }) });
    for (const method of ['redTeamStatus', 'clearRedTeamQueued', 'settleRedTeamSkip', 'restoreRedTeamAdmission']) {
      if (prod[method]) io[method] = prod[method];
    }
    runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh', ruledRerun: f.id }, io);
    const after = readRedTeamStatus({ repo, pr, head, env: f.env });
    expect(io.runRedTeam).toHaveBeenCalledTimes(1);
    expect(after).toMatchObject({ status: 'finished', result: 'ran' });
    expect(existsSync(`${f.path}.retry-1`)).toBe(false);
    expect(sealedRedTeamRerunCandidate(after, head)).toBe(true);
    expect(ruledRedTeamRerun({ comments: f.live.comments, pr, head, status: after, checkFact: f.live.checkFact,
      repo, standingRuling: null, env: f.env })).toBe(true);
  });
});

describe('trusted accept red-team-only admission', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());
  const comment = (body, n) => ({ id: `IC_${n}`, url: 'https://example.test/comment', body,
    author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) }, createdAt: `2026-11-30T00:00:0${n}Z` });
  const evidence = () => ({ headSha: head, labels: [{ name: 'review:accepted' }, { name: 'red-team:pending' }, { name: 'ready-to-merge' }], reviews: [],
    comments: [comment('🔁 review — changes requested', 1), comment(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, 2),
      comment(`<!-- approval-prevention-filed:${head} -->\nFiled the prevention guard(s) owed by ${repo}#${pr}'s independent review, mechanically, on approval (operator rule, 2026-09-27) — backlog/999-fixture.md (#999).`, 3)] });
  function check(fn) {
    const root = mkdtempSync(join(tmpdir(), 'trusted-accept-job-'));
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      writeFileSync(join(root, 'policy.json'), '{}');
      const live = evidence(), loopPayload = { ...payload(), verdict: { verdict: 'changes' } };
      const io = fakeIo({ root, acquireLane: vi.fn(() => ({ lanePath: join(root, 'lane-7') })),
        readRedTeamOnlyPayload: () => ({ head, loopPayload }), readSourceRedTeamStatus: () => null,
        readRedTeamAcceptEvidence: () => live });
      fn({ root, live, loopPayload, io, run: () => runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' }, io) });
    } finally { cwd.mockRestore(); rmSync(root, { recursive: true, force: true }); }
  }
  describe('REDTEAM-STALE-NOTOWED-FIRST-PASS admission', () => {
    const acceptedAt = Date.parse('2026-12-03T01:55:06Z'), now = acceptedAt + 60_000;
    const policy = usePolicyFixture(new Date(now));
    function sameRun(fn, absent = false) {
      const root = mkdtempSync(join(policy.root, 'same-run-job-'));
      const env = { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_PLATFORM_PREFERENCES_FILE: join(root, 'policy.json') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      const probe = { host: 'fixture-host', namespace: null, isAlive: () => false, readPidStart: () => 'writer-start' };
      const start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('job-start');
      const namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue(null);
      jobClaimHost.active = true; jobClaimHost.home = root;
      try {
        const runId = 'review-pr-round-budget-fixture', key = `${runId}#13#0`;
        const run = { ...newRunRecord({ id: runId, op: 'review-pr', input: { repo, pr } }), ...payload(),
          verdict: { verdict: 'changes' }, effects: [{ key, stepIndex: 13, index: 0, type: 'review.label-swap', status: 'applied',
            result: { ok: true }, payload: { to: 'accepted', reviewedHead: head } }] };
        writeRun(run, env.WE_SHARED_RUNS_DIR);
        const status = { repo, pr, head, status: 'finished', result: 'not-owed', host: probe.host,
          pidNamespace: null, pid: 82859, pidStart: 'writer-start', loopPayload: { runId, applied: [key] } };
        const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
        mkdirSync(redTeamStatusDir(env), { recursive: true });
        if (!absent) { writeFileSync(path, JSON.stringify(status)); utimesSync(path, (acceptedAt + 31_000) / 1000, (acceptedAt + 31_000) / 1000); }
        const live = { headSha: head, labels: ['review:accepted', 'red-team:pending', 'ready-to-merge', 'review-status:reviewing'],
          comments: [{ ...comment(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, 1), createdAt: new Date(acceptedAt).toISOString() }],
          reviews: [3, 2].map(hours => ({ state: 'COMMENTED', user: { login: 'github-advanced-security[bot]' },
            commit_id: 'b'.repeat(40), submitted_at: new Date(acceptedAt - hours * 3600_000).toISOString() })) };
        const controls = { rows: [{ kind: 'review-job', name: `review-${pr}`, pid: process.pid, pr, repo, state: 'working' }] };
        const dir = join(root, 'jobs'); writeJobRecord({ slug: `review-${pr}`, pid: process.pid, pr, repo, cwd: root }, dir);
        const read = () => readRecoveryWitness({ repo, pr, head, env, now, list: () => [runId],
          read: id => JSON.parse(readFileSync(join(env.WE_SHARED_RUNS_DIR, `${id}.json`), 'utf8')), readScorecards: () => [] });
        const calls = [], queued = [];
        const exec = (file, args) => {
          expect(file).toBe('gh'); calls.push({ args, locked: existsSync(`${path}.retry-claim`) });
          if (args[0] === 'pr') return JSON.stringify({ headRefOid: live.headSha, labels: live.labels });
          if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: live.comments.length } } } } });
          return JSON.stringify(args[1].includes('/issues/') ? live.comments : live.reviews);
        };
        const prod = productionJobIo({ root, env, dir, exec, readFile: () => '{}', now: () => now,
          isAlive: () => true, readOwnershipRows: () => controls.rows, readSeatRecords: () => [], readWitness: read,
          recoveryProbe: probe, readEvidence: () => ({ recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false, queued: false }) });
        const io = fakeIo({ root, now: () => now, acquireLane: () => ({ lanePath: join(root, 'lane-7') }),
          recoveryProbe: probe, ...Object.fromEntries(['readJobRecord', 'pidAlive', 'readOwnershipRows', 'readSourceRedTeamStatus',
            'readSourceRedTeamWitness', 'readRedTeamAcceptEvidence', 'readRedTeamOnlyPayload', 'planRedTeamMode',
            'redTeamStatus', 'clearRedTeamQueued'].map(method => [method, prod[method]])) });
        const write = io.redTeamStatus;
        io.redTeamStatus = input => { if (input.status === 'queued') queued.push(input); return write(input); };
        const before = absent ? null : { bytes: readFileSync(path, 'utf8'), mtime: statSync(path).mtimeMs };
        fn({ io, live, run, probe, controls, read, path, env, calls, queued, before,
          invoke: () => runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' }, io) });
      } finally {
        start.mockRestore(); namespace.mockRestore(); jobClaimHost.active = false; delete jobClaimHost.home;
        rmSync(root, { recursive: true, force: true });
      }
    }
    it('#7771 shape: red-team-only job proves the accept over its own reviewing label and the same-run not-owed status, queues, admission passes', () => sameRun(f => {
      expect(f.invoke().outcome).toBe('red-team-only'); expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
      expect(f.queued[0].loopPayload.trustedAcceptHead).toBe(head);
      expect(f.calls.some(call => call.locked)).toBe(true);
    }));
    it.each(['writer alive', 'newer run', 'later COMMENTED', 'foreign status label', 'ownership lost'])(
      'admission race refuses: %s', kind => sameRun(f => {
        const write = f.io.redTeamStatus;
        f.io.redTeamStatus = input => {
          expect(input.loopPayload.trustedAcceptHead).toBe(head); expect(input.acceptedAt).toBe(acceptedAt);
          if (kind === 'writer alive') f.probe.isAlive = () => true;
          if (kind === 'newer run') writeFileSync(join(f.env.WE_SHARED_RUNS_DIR, `${f.run.id}.json`), JSON.stringify({ ...f.run, id: 'review-pr-newer-fixture' }));
          if (kind === 'later COMMENTED') f.live.reviews.push({ state: 'COMMENTED', submitted_at: new Date(acceptedAt + 1000).toISOString() });
          if (kind === 'foreign status label') f.live.labels.push('review-status:needs-human');
          if (kind === 'ownership lost') f.controls.rows = [];
          return write(input);
        };
        expect(f.invoke().outcome).toBe('blocked-on-infra');
        expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(f.queued).toHaveLength(1);
        expect(readFileSync(f.path, 'utf8')).toBe(f.before.bytes); expect(statSync(f.path).mtimeMs).toBe(f.before.mtime);
      }));
    it('D: absent status, own label, sole owner → trustedAcceptHead set; admission re-proves', () => sameRun(f => {
      expect(f.invoke().outcome).toBe('red-team-only'); expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
      expect(f.queued[0]).toMatchObject({ ownLabelProof: true, loopPayload: { trustedAcceptHead: head } });
      expect(f.calls.filter(call => call.locked).length).toBeGreaterThan(0);
      expect(readFileSync(f.path, 'utf8')).not.toContain('ownLabelProof');
    }, true));
    it('D: absent status, ownership lost before admission refuses without writing', () => sameRun(f => {
      const write = f.io.redTeamStatus;
      f.io.redTeamStatus = input => { expect(input.loopPayload.trustedAcceptHead).toBe(head); f.controls.rows = []; return write(input); };
      expect(f.invoke().outcome).toBe('blocked-on-infra'); expect(f.queued).toHaveLength(1);
      expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(existsSync(f.path)).toBe(false);
    }, true));
    it('D: absent status, own label, not sole owner (a competing live row) → red-team-not-owed', () => sameRun(f => {
      f.controls.rows.push({ ...f.controls.rows[0], name: 'other-review', pid: process.pid + 1 });
      expect(f.invoke().outcome).toBe('red-team-not-owed'); expect(f.queued).toEqual([]);
      expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(existsSync(f.path)).toBe(false);
    }, true));
  });
  describe('stale pre-accept gate', () => {
    const acceptedAt = Date.parse('2026-12-01T00:24:27Z'), statusAt = Date.parse('2026-11-28T01:56:00Z');
    const policy = usePolicyFixture(new Date('2026-12-02T00:00:00Z'));
    function stale(fn) {
      const root = mkdtempSync(join(policy.root, 'stale-job-'));
      const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
      try {
        writeFileSync(join(root, 'policy.json'), '{}');
        const f = { root, live: evidence(), loopPayload: { ...payload(), verdict: { verdict: 'changes' } } };
        f.io = fakeIo({ root, acquireLane: () => ({ lanePath: join(root, 'lane-7') }) });
        f.live.comments = [comment(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, 1)];
        f.live.comments[0].createdAt = new Date(acceptedAt).toISOString();
        jobClaimHost.active = true;
        const start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('fixture-start');
        const namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue('fixture-namespace');
        const env = { HOME: f.root, WE_PLATFORM_PREFERENCES_FILE: join(f.root, 'policy.json'), WE_SHARED_RUNS_DIR: join(f.root, 'runs') };
        const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
        mkdirSync(redTeamStatusDir(env), { recursive: true });
        writeFileSync(path, JSON.stringify({ repo, pr, head, loopPayload: f.loopPayload, status: 'finished', result: 'not-owed' }));
        utimesSync(path, statusAt / 1000, statusAt / 1000);
        writeRun({ ...newRunRecord({ id: 'review-pr-stale-fixture', op: 'review-pr', input: { repo, pr } }), ...f.loopPayload }, env.WE_SHARED_RUNS_DIR);
        const read = () => readRecoveryWitness({ repo, pr, head, env, now: Date.now(), readScorecards: () => [] });
        const calls = [], writes = [], controls = { readbackFailure: false, rows: [], alive: true };
        f.io.now = () => Date.now();
        const exec = (file, args) => {
          expect(file).toBe('gh'); calls.push({ args, locked: existsSync(`${path}.retry-claim`) });
          if (args[0] === 'pr') return JSON.stringify({ headRefOid: f.live.headSha, labels: f.live.labels });
          if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: f.live.comments.length } } } } });
          return JSON.stringify(args[1].includes('/issues/') ? f.live.comments : []);
        };
        const prod = productionJobIo({ root: f.root, env, dir: join(root, 'jobs'), exec, readFile: () => '{}', now: () => Date.now(),
          isAlive: () => controls.alive,
          readOwnershipRows: () => controls.readRows ? controls.readRows() : controls.rows,
          readSeatRecords: () => [], recoveryProbe: { host: 'fixture-host', namespace: 'fixture-namespace', isAlive: () => false },
          readEvidence: () => ({ recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false, queued: false }),
          writeStatus: (input, options) => {
            writes.push(input);
            const result = recordRedTeamStatus(input, options);
            if (input.status === 'queued' && controls.readbackFailure) {
              controls.readbackFailure = false;
              const queued = JSON.parse(readFileSync(path, 'utf8'));
              writeFileSync(path, JSON.stringify({ ...queued, pid: -1 }));
            }
            return result;
          } });
        for (const method of ['readJobRecord', 'pidAlive', 'readOwnershipRows', 'readSourceRedTeamStatus', 'readSourceRedTeamWitness', 'readRedTeamAcceptEvidence', 'readRedTeamOnlyPayload', 'planRedTeamMode', 'redTeamStatus', 'clearRedTeamQueued']) {
          if (prod[method]) f.io[method] = prod[method];
        }
        f.io.runRedTeam = vi.fn(input => {
          expect(read().rawWriter.parsed).toMatchObject({ status: 'queued', loopPayload: { trustedAcceptHead: head } });
          expect(input.redTeamMode).toBe('fresh');
          return { status: 'disabled' };
        });
        try { fn({ ...f, env, path, read, writes, calls, controls, prod, captured: read(),
          runMode: mode => runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: mode }, f.io) }); }
        finally { start.mockRestore(); namespace.mockRestore(); jobClaimHost.active = false; }
      } finally { cwd.mockRestore(); rmSync(root, { recursive: true, force: true }); }
    }
    it.each(['fresh', 'auto'])('production witness admits %s (bare --red-team-only maps auto to fresh) through the locked CAS', mode => stale(f => {
      const write = vi.spyOn(f.io, 'redTeamStatus');
      expect(f.runMode(mode).outcome).toBe('red-team-only');
      expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
      expect(f.calls.some(call => call.locked)).toBe(true);
      const queued = f.writes.find(input => input.status === 'queued');
      expect(queued.loopPayload.trustedAcceptHead).toBe(head);
      expect(queued).not.toHaveProperty('acceptedAt'); expect(queued.loopPayload).not.toHaveProperty('acceptedAt');
      expect(Object.keys(f.io.runRedTeam.mock.calls[0][0].redTeamAdmission.queued).sort()).toEqual(
        ['repo', 'pr', 'head', 'loopPayload', 'status', 'result', 'pid', 'host', 'pidNamespace', 'pidStart', 'admissionId', 'skipCardOnly'].sort());
      expect(write).toHaveBeenCalled(); write.mockRestore();
    }));
    it('the old status-only reader cannot enable the exception', () => stale(f => {
      delete f.io.readSourceRedTeamWitness;
      expect(f.runMode('fresh').outcome).toBe('red-team-not-owed');
      expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(f.writes).toEqual([]);
    }));
    it.each(['guard deferral', 'cap deferral', 'disabled execution', 'queued-readback failure'])('rollback preserves the time witness after %s and redispatch succeeds', kind => stale(f => {
      if (kind === 'queued-readback failure') {
        f.controls.readbackFailure = true;
      } else f.io.runRedTeam.mockImplementationOnce(() => kind === 'disabled execution' ? { status: 'disabled' }
        : { status: 'skipped', [kind === 'guard deferral' ? 'deferredByGuard' : 'deferredByCap']: true });
      const out = f.runMode('fresh');
      if (kind === 'queued-readback failure') expect(out).toMatchObject({ outcome: 'blocked-on-infra', label: expect.stringContaining('readback mismatch') });
      expect(f.read().rawWriter.parsed.result).toBe('not-owed');
      expect(statSync(f.path).mtimeMs).toBe(f.captured.statusAt);
      expect(staleNotOwedWitness(f.read(), { head, acceptedAt, now: Date.now() })).toBe(true);
      f.io.runRedTeam.mockClear();
      expect(f.runMode('fresh').outcome).toBe('red-team-only'); expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
    }));
    it('invalid admission from an mtime-only change writes nothing and leaves the touched writer', () => stale(f => {
      const original = f.io.redTeamStatus;
      f.io.redTeamStatus = input => {
        utimesSync(f.path, acceptedAt / 1000, acceptedAt / 1000);
        return original(input);
      };
      expect(f.runMode('fresh').outcome).toBe('blocked-on-infra');
      expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(f.writes).toEqual([]);
      expect(f.read().rawWriter.parsed.result).toBe('not-owed'); expect(statSync(f.path).mtimeMs).toBe(acceptedAt);
    }));
    it('a later live hold at locked admission refuses before replacing the stale writer', () => stale(f => {
      const original = f.io.redTeamStatus;
      f.io.redTeamStatus = input => { f.live.labels.push({ name: 'review:human' }); return original(input); };
      expect(f.runMode('fresh').outcome).toBe('blocked-on-infra');
      expect(f.io.runRedTeam).not.toHaveBeenCalled();
      expect(f.read().rawWriter.parsed.result).toBe('not-owed'); expect(statSync(f.path).mtimeMs).toBe(statusAt);
    }));
    describe('sole current source of reviewing label', () => {
      const slug = `review-${pr}`;
      const ownRow = () => ({ kind: 'review-job', name: slug, pid: process.pid, pr, repo, state: 'working' });
      const incomplete = rows => Object.defineProperty(rows, 'incomplete', { value: [] });
      function owned(fn) {
        stale(f => {
          jobClaimHost.home = f.root;
          const dir = join(f.root, 'jobs');
          const record = { slug, pid: process.pid, pr, repo, cwd: f.root };
          writeJobRecord(record, dir);
          f.controls.rows = [ownRow()];
          f.live.labels.push({ name: 'review-status:reviewing' });
          const before = { bytes: readFileSync(f.path, 'utf8'), mtime: statSync(f.path).mtimeMs };
          const assertPreserved = () => {
            expect(f.read().rawWriter.parsed.result).toBe('not-owed');
            expect(readFileSync(f.path, 'utf8')).toBe(before.bytes);
            expect(statSync(f.path).mtimeMs).toBe(before.mtime);
          };
          try { fn({ ...f, dir, record, assertPreserved }); }
          finally { delete jobClaimHost.home; }
        });
      }
      const refused = f => {
        expect(f.runMode('fresh').outcome).toBe('red-team-not-owed');
        expect(f.io.runRedTeam).not.toHaveBeenCalled();
        f.assertPreserved();
      };
      function race(f, change) {
        const status = f.io.redTeamStatus, reached = vi.fn();
        f.io.redTeamStatus = input => {
          // This flag is only set after a successful pre-queue proof.
          expect(input.loopPayload.trustedAcceptHead).toBe(head);
          expect(input.acceptedAt).toBe(acceptedAt);
          expect(input.status).toBe('queued');
          reached(); change();
          return status(input);
        };
        expect(f.runMode('fresh')).toMatchObject({ outcome: 'blocked-on-infra',
          label: expect.stringContaining('trusted-accept evidence changed; keeping hold') });
        expect(reached).toHaveBeenCalledTimes(1);
        expect(f.io.runRedTeam).not.toHaveBeenCalled();
        f.assertPreserved();
      }
      it('sole owner: own review-status:reviewing is excluded, proof returned, queued, admission passes', () => owned(f => {
        const rows = vi.fn(() => f.controls.rows);
        f.controls.readRows = rows;
        const labels = [...f.live.labels];
        expect(f.runMode('fresh').outcome).toBe('red-team-only');
        expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
        expect(f.writes.find(w => w.status === 'queued').loopPayload.trustedAcceptHead).toBe(head);
        expect(rows).toHaveBeenCalledTimes(2);
        expect(f.calls.some(c => c.locked)).toBe(true);
        expect(f.live.labels).toEqual(labels);
      }));
      it.each(['review-status:review-stalled', 'review-status:needs-human'].flatMap(label =>
        [true, false].map(own => [label, own])))('another review-status label still refuses: %s own=%s', (label, own) => owned(f => {
        if (!own) f.live.labels.pop();
        f.live.labels.push({ name: label }); refused(f);
      }));
      const ownershipRefusals = [
        ['competing review-job', f => f.controls.rows.push({ ...ownRow(), name: 'other-review', pid: process.pid + 1 })],
        ...['working', 'blocked', 'idle', 'unknown', undefined].map(state =>
          [`review session ${state}`, f => f.controls.rows.push({ name: slug, state })]),
        ['wrapped same PR without repo', f => f.controls.rows.push({ name: 'wrapped', pr, state: 'working' })],
        ['same PR in another repo', f => f.controls.rows.push({ name: 'sibling', pr, repo: 'other/repo' })],
        ['own row missing', f => { f.controls.rows = []; }],
        ['duplicate own row', f => f.controls.rows.push(ownRow())],
        ['record pid differs', f => writeJobRecord({ ...f.record, pid: process.pid + 1 }, f.dir)],
        ['record missing', f => rmSync(join(f.dir, `${slug}.json`))],
        ['record malformed', f => writeFileSync(join(f.dir, `${slug}.json`), 'not json')],
        ['record slug differs', f => writeFileSync(join(f.dir, `${slug}.json`), JSON.stringify({ ...f.record, slug: 'other' }))],
        ['record PR differs', f => writeJobRecord({ ...f.record, pr: pr + 1 }, f.dir)],
        ['record repo differs', f => writeJobRecord({ ...f.record, repo: 'other/repo' }, f.dir)],
        ['dead pid', f => { f.controls.alive = false; }],
        ['unknown liveness', f => { f.controls.alive = undefined; }],
        ['incomplete marker', f => { f.controls.rows = incomplete([ownRow()]); }],
        ['non-array listing', f => { f.controls.rows = {}; }],
        ['unreadable listing', f => { f.controls.readRows = () => { throw Error('unreadable'); }; }],
      ];
      it.each(ownershipRefusals)('ownership refusals: %s', (_, change) => owned(f => { change(f); refused(f); }));
      it.each(['done', 'stopped'])('terminal competitors do not block: %s', state => owned(f => {
        f.controls.rows.push({ name: slug, state }, { name: 'wrapped', pr, state },
          { name: `review-fui-${pr}`, state: 'working' }, { name: `fix-${pr}` }, { name: `ci-heal-${pr}` });
        expect(f.runMode('fresh').outcome).toBe('red-team-only');
        expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
      }));
      it('duplicate reviewing entry: one removed, one remains, proof null', () => owned(f => {
        f.live.labels.push('review-status:reviewing'); refused(f);
      }));
      it.each(['review:human', 'review:changes', 'red-team:blocked', 'later verdict', 'unreadable labels'])(
        'real holds still refuse with own label excluded: %s', kind => owned(f => {
          if (kind === 'later verdict') f.live.comments.push({ ...comment('🔁 review — changes requested', 4), createdAt: '2026-12-01T01:00:00Z' });
          else if (kind === 'unreadable labels') f.live.labels = null;
          else f.live.labels.push({ name: kind });
          refused(f);
        }));
      it('head moved at pre-queue read', () => owned(f => { f.live.headSha = 'b'.repeat(40); refused(f); }));
      it.each([
        ...ownershipRefusals,
        ['empty listing', f => { f.controls.rows = []; }],
        ['foreign review-status label', f => f.live.labels.push({ name: 'review-status:needs-human' })],
        ['foreign human label', f => f.live.labels.push({ name: 'review:human' })],
        ['head moved', f => { f.live.headSha = 'b'.repeat(40); }],
        ['acceptedAt changed', f => { f.live.comments[0].createdAt = '2026-12-01T01:00:00Z'; }],
      ])('admission race refuses: %s', (_, change) => owned(f => race(f, () => change(f))));
      it.each(['absent-status', 'failed-source'])('%s cases keep refusing with the own label present', kind => owned(f => {
        if (kind === 'absent-status') rmSync(f.path);
        else writeFileSync(f.path, JSON.stringify({ ...f.captured.rawWriter.parsed, result: 'failed',
          loopPayload: { ...f.loopPayload, trustedAcceptHead: head } }));
        expect(f.runMode('fresh').outcome).toBe('red-team-not-owed');
        expect(f.io.runRedTeam).not.toHaveBeenCalled();
        expect(f.writes).toEqual([]);
      }));
      it('guard unchanged for other callers', () => owned(f => {
        expect(trustedAcceptProof({ ...f.live, head, loopPayload: f.loopPayload })).toBeNull();
      }));
      it('withoutOwnReviewingLabel removes exactly one only for literal true and preserves other labels', () => owned(f => {
        const labels = ['review-status:reviewing', { name: 'review-status:reviewing' }, 'review:human'];
        expect(jobModule.withoutOwnReviewingLabel(labels, true)).toEqual(labels.slice(1));
        for (const own of [false, undefined, 1, 'true']) expect(jobModule.withoutOwnReviewingLabel(labels, own)).toEqual(labels);
        expect(labels).toHaveLength(3);
        expect(jobModule.withoutOwnReviewingLabel(null, true)).toBeNull();
      }));
      function reader(f, exec) {
        return jobModule.createReviewOwnershipReader({ env: { HOME: f.root, PATH: '', WE_CLAUDE_AGENTS_CACHE_TTL_MS: '60000' }, exec,
          listJobs: opts => { expect(opts).toEqual({ readOnly: true }); return [ownRow()]; }, listWrapped: () => [] });
      }
      it('malformed object rows without ownership identity refuse at both proof sites and preserve the stale writer', () => owned(f => {
        const exec = vi.fn(() => JSON.stringify([{ state: 'working' }]));
        const readRows = reader(f, exec);
        f.controls.readRows = readRows;
        refused(f);
        expect(f.writes).toEqual([]);
        expect(f.io.log).toHaveBeenCalledWith(expect.stringContaining(
          'reviewing-label ownership refused: listing-malformed; keeping hold; inspect live review owners before retrying'));
        expect(exec).toHaveBeenCalledTimes(1);
        f.controls.readRows = () => [ownRow()];
        race(f, () => { f.controls.readRows = readRows; });
        expect(exec).toHaveBeenCalledTimes(2);
      }));
      it('production ownership reader fails closed: bypasses seeded cache and reads a fresh competitor every time', () => owned(f => {
        const env = { HOME: f.root, PATH: '', WE_CLAUDE_AGENTS_CACHE_TTL_MS: '60000' };
        const cache = { env, dir: join(f.root, 'agents-cache'), now: () => Date.now() };
        cachedClaudeAgents({ ...cache, fetch: () => '[]' });
        expect(cachedClaudeAgents({ ...cache, fetch: () => { throw Error('expected seeded cache hit'); } })).toBe('[]');
        const exec = vi.fn((file, args, opts) => {
          expect(file).toBe('claude'); expect(args).toEqual(['agents', '--json']);
          expect(opts).toMatchObject({ env, encoding: 'utf8', killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 });
          expect(opts.timeout).toBeGreaterThan(0);
          return JSON.stringify([{ name: slug, state: 'idle' }]);
        });
        f.controls.readRows = reader(f, exec);
        refused(f); refused(f);
        expect(exec).toHaveBeenCalledTimes(2);
      }));
      it.each(['', '  \n', 'not json', 'throw', 'null', '{}'])(
        'production ownership reader fails closed at both sites: %j', output => owned(f => {
          const exec = vi.fn(() => { if (output === 'throw') throw Error('timed out'); return output; });
          const readRows = reader(f, exec);
          f.controls.readRows = readRows;
          refused(f);
          expect(exec).toHaveBeenCalledTimes(1);
          f.controls.readRows = () => [ownRow()];
          race(f, () => { f.controls.readRows = readRows; });
          expect(exec).toHaveBeenCalledTimes(2);
        }));
    });
  });
  it('freshly proves a trusted accept of changes and passes its flag to queued status and runner', () => check(f => {
    expect(f.run().outcome).toBe('red-team-only');
    expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
    expect(f.io.runRedTeam.mock.calls[0][0].loopPayload.trustedAcceptHead).toBe(head);
    expect(f.io.redTeamStatus.mock.calls[0][0]).toMatchObject({ status: 'queued', loopPayload: { trustedAcceptHead: head, verdict: { verdict: 'changes' } } });
    expect(f.loopPayload).not.toHaveProperty('trustedAcceptHead');
  }));
  it('a not-owed answer to a trusted-accept pass settles as owed, never from the stored review', () => check(f => {
    f.io.runRedTeam = vi.fn(() => ({ status: 'not-owed', reason: 'runner does not know the flag' }));
    f.io.settleRedTeamSkip = vi.fn(() => ({ outcome: 'non-policy' }));
    f.run();
    expect(f.io.settleRedTeamSkip.mock.calls[0][0]).toMatchObject({ passOwed: true });
  }));
  it('re-proves a trusted accept when retrying its failed flagged pass', () => check(f => {
    f.io.readSourceRedTeamStatus = () => ({ head, status: 'finished', result: 'failed',
      loopPayload: { ...f.loopPayload, trustedAcceptHead: head } });
    f.io.readRedTeamAcceptEvidence = vi.fn(() => f.live);
    expect(f.run().outcome).toBe('red-team-only');
    expect(f.io.readRedTeamAcceptEvidence).toHaveBeenCalledTimes(1);
    expect(f.io.runRedTeam).toHaveBeenCalledTimes(1);
    expect(f.io.runRedTeam.mock.calls[0][0].loopPayload.trustedAcceptHead).toBe(head);
    expect(f.loopPayload).not.toHaveProperty('trustedAcceptHead');
  }));
  it.each(['later verdict', 'unreadable reviews', 'moved head', 'untrusted accept', 'spent retry', 'changed review'])(
    'failed trusted-accept retry still refuses %s', kind => check(f => {
      const prior = { head, status: 'finished', result: 'failed',
        loopPayload: structuredClone({ ...f.loopPayload, trustedAcceptHead: head }) };
      f.io.readSourceRedTeamStatus = () => prior;
      if (kind === 'later verdict') f.live.comments.push(comment('🔁 review — changes requested', 4));
      if (kind === 'unreadable reviews') f.live.reviews = null;
      if (kind === 'moved head') f.live.headSha = 'b'.repeat(40);
      if (kind === 'untrusted accept') f.live.comments[1].author = { login: 'outsider' };
      if (kind === 'spent retry') prior.retryCount = 1;
      if (kind === 'changed review') f.loopPayload.findings.read.diffText = '+different';
      expect(f.run().outcome).toBe('red-team-not-owed');
      expect(f.io.runRedTeam).not.toHaveBeenCalled();
      expect(f.io.redTeamStatus).not.toHaveBeenCalled();
    }));
  it.each([
    ['missing reader', f => { delete f.io.readRedTeamAcceptEvidence; }],
    ['throwing reader', f => { f.io.readRedTeamAcceptEvidence = () => { throw Error('read failed'); }; }],
    ['moved head', f => { f.live.headSha = 'b'.repeat(40); }],
    ['missing reviews', f => { delete f.live.reviews; }],
    ['null reviews', f => { f.live.reviews = null; }],
    ['later verdict', f => f.live.comments.push(comment('🔁 review — changes requested', 4))],
    ['planner-to-job race', f => { f.io.readRedTeamAcceptEvidence = () => ({ ...f.live, comments: [...f.live.comments, comment('🔁 review — changes requested', 4)] }); }],
    ['untrusted accept', f => { f.live.comments[1].author = { login: 'outsider' }; }],
    ['wrong accept head', f => { f.live.comments[1].body = f.live.comments[1].body.replace(head, 'b'.repeat(40)); }],
    ['prior status', f => { f.io.readSourceRedTeamStatus = () => ({ status: 'finished' }); }],
    ['missing status reader', f => { delete f.io.readSourceRedTeamStatus; }],
    ['unreadable status', f => { f.io.readSourceRedTeamStatus = () => { throw Error('status unreadable'); }; }],
  ])('refuses %s before status writes or runner calls', (_, change) => check(f => {
    change(f);
    expect(f.run().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(f.io.redTeamStatus).not.toHaveBeenCalled();
  }));

  function replies(live, args) {
    if (args[0] === 'pr') return JSON.stringify({ headRefOid: live.headSha, labels: live.labels });
    if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: live.comments.length } } } } });
    if (args.some(a => a.includes('/issues/'))) return JSON.stringify(live.comments);
    const page = Number(args[1].match(/page=(\d+)$/)?.[1]);
    return JSON.stringify(page === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: i, state: 'APPROVED' })) : [{ id: 100, state: 'APPROVED' }]);
  }
  it('production evidence reader uses injected unmemoized gh for view, complete comments and two review pages', () => check(f => {
    const env = { HOME: f.root, WE_PLATFORM_PREFERENCES_FILE: join(f.root, 'policy.json'), WE_SHARED_RUNS_DIR: join(f.root, 'runs') }, calls = [];
    const exec = (file, args, options) => { calls.push({ file, args, options }); return replies(f.live, args); };
    const io = productionJobIo({ root: f.root, env, exec, readFile: () => '{}', recoveryProbe: { host: 'fixture', namespace: 'fixture', isAlive: () => false }, now: () => 1000 });
    const result = io.readRedTeamAcceptEvidence({ pr, repo });
    expect(result).toEqual({ ...f.live, reviews: [...Array.from({ length: 100 }, (_, id) => ({ id, state: 'APPROVED' })), { id: 100, state: 'APPROVED' }] });
    expect(calls[0].args).toEqual(['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid,labels']);
    expect(calls.slice(-2).map(c => c.args)).toEqual([1, 2].map(page => ['api', `repos/${repo}/pulls/${pr}/reviews?per_page=100&page=${page}`]));
    expect(calls[1].args).toEqual(['api', `repos/${repo}/issues/${pr}/comments?per_page=100&page=1`]);
    for (const call of calls) expect(call).toMatchObject({ file: 'gh', options: { cwd: f.root, env, encoding: 'utf8', throttle: { noMemo: true } } });
  }));
  it('real gh memo cannot authorize a stale accept: live later changes are read and the job refuses', () => check(f => {
    const memo = join(f.root, 'memo'), state = join(f.root, 'responses.json'), count = join(f.root, 'calls.jsonl');
    mkdirSync(memo); writeFileSync(count, '');
    const gh = join(f.root, 'gh');
    writeFileSync(gh, `#!${process.execPath}\nconst fs = require('node:fs');
const args = process.argv.slice(2); fs.appendFileSync(process.env.FIXTURE_GH_COUNT, JSON.stringify(args) + '\\n');
const data = JSON.parse(fs.readFileSync(process.env.FIXTURE_GH_STATE, 'utf8'));
const key = args[0] === 'pr' ? 'view' : args.includes('graphql') ? 'count' : args.some(a => a.includes('/issues/')) ? 'comments' : /page=1$/.test(args[1]) ? 'reviews1' : 'reviews2';
process.stdout.write(data[key]);\n`);
    chmodSync(gh, 0o755);
    const env = { PATH: f.root, HOME: f.root, XDG_CONFIG_HOME: f.root, GH_TOKEN: 'fixture-token',
      WE_PLATFORM_PREFERENCES_FILE: join(f.root, 'policy.json'), WE_GH_READ_MEMO_DIR: memo, WE_GH_PERSONAL_READS: '0', FIXTURE_GH_COUNT: count, FIXTURE_GH_STATE: state };
    const opts = { cwd: f.root, env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 };
    const calls = [];
    const exec = (file, args, options) => {
      calls.push(args);
      return execFileSyncThrottled(file, args, { ...options, throttle: { ...options.throttle, env, repo: f.root,
        lockRoot: join(f.root, 'locks'), logPath: join(f.root, 'throttle.jsonl'),
        maxAttempts: 1, personalRoute: false, pointsAlgorithm: 'window', now: () => Date.parse('2026-11-30T12:00:00Z') } });
    };
    const commentsArgs = ['api', `repos/${repo}/issues/${pr}/comments?per_page=100&page=1`];
    const store = () => writeFileSync(state, JSON.stringify({ view: replies(f.live, ['pr']), count: replies(f.live, ['api', 'graphql']),
      comments: JSON.stringify(f.live.comments), reviews1: replies(f.live, ['api', 'reviews?page=1']), reviews2: replies(f.live, ['api', 'reviews?page=2']) }));
    store(); const old = exec('gh', commentsArgs, opts);
    f.live.comments.push(comment('🔁 review — changes requested', 4)); store();
    expect(exec('gh', commentsArgs, opts)).toBe(old);
    expect(readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(1);
    const io = productionJobIo({ root: f.root, env, exec, readFile: () => '{}',
      recoveryProbe: { host: 'fixture', namespace: 'fixture', isAlive: () => false }, now: () => 1000 });
    const beforeCalls = calls.length;
    expect(io.readRedTeamAcceptEvidence({ repo, pr }).comments).toEqual(f.live.comments);
    expect(readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(1 + calls.length - beforeCalls);
    f.io.readRedTeamAcceptEvidence = io.readRedTeamAcceptEvidence;
    expect(f.run().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(f.io.redTeamStatus).not.toHaveBeenCalled();
  }));
  it.each(['view JSON', 'reviews JSON', 'reviews cap', 'reviews overflow', 'timeout', 'comments JSON'])(
    'production reader throws on %s and the job refuses without effects', kind => check(f => {
      let reviewCalls = 0;
      const exec = (file, args) => {
        if (kind === 'timeout') throw Object.assign(Error('timed out'), { code: 'ETIMEDOUT' });
        if (kind === 'view JSON' && args[0] === 'pr') return '{';
        if (kind === 'comments JSON' && args.includes('graphql')) return '{';
        if (args[1]?.includes('/reviews?')) {
          reviewCalls++;
          if (kind === 'reviews JSON') return '{';
          if (kind === 'reviews cap') return JSON.stringify(Array(100).fill({ state: 'APPROVED' }));
          if (kind === 'reviews overflow') return ' '.repeat(1024 * 1024 + 1);
        }
        return replies(f.live, args);
      };
      const io = productionJobIo({ root: f.root, env: { HOME: f.root, WE_PLATFORM_PREFERENCES_FILE: join(f.root, 'policy.json') }, exec, readFile: () => '{}',
        recoveryProbe: { host: 'fixture', namespace: 'fixture', isAlive: () => false }, now: () => 1000 });
      expect(() => io.readRedTeamAcceptEvidence({ pr, repo })).toThrow();
      if (kind === 'reviews cap') expect(reviewCalls).toBe(10);
      f.io.readRedTeamAcceptEvidence = io.readRedTeamAcceptEvidence;
      expect(f.run().outcome).toBe('red-team-not-owed');
      expect(f.io.runRedTeam).not.toHaveBeenCalled(); expect(f.io.redTeamStatus).not.toHaveBeenCalled();
    }));
});

// Exercise the async shared seat through the same synchronous child boundary as the job.
function runSharedRecovery(input, { status, records = [], recordsUnreadable = false, commentsUnreadable = false, comments = [], env = {}, probeFresh = false, failAppend = false, staleStatus = false, capDeferred = false } = {}) {
  const source = `
    import { readFileSync } from 'node:fs';
    import { runRedTeam } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-extra-seats.mjs')).href)};
    import { readStore } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../../conveyor/run-scorecard-store.mjs')).href)};
    import { recordRedTeamStatus, readRedTeamStatus } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../../lib/drain-red-team-evidence.mjs')).href)};
    const { input, status, records, recordsUnreadable, commentsUnreadable, comments, env, probeFresh, failAppend, staleStatus, capDeferred } = JSON.parse(readFileSync(0, 'utf8'));
    const calls = { provider: 0, reserve: 0, model: 0, recheck: 0 };
    const forbid = key => () => { calls[key]++; throw Error('unexpected ' + key); };
    let firstStatusRead = true;
    const result = await runRedTeam({ ...input, env }, {
      now: () => 1000, log: () => {},
      readRecords: options => recordsUnreadable ? readStore({ ...options, path: 'injected-scorecards.json',
        exists: () => true, read: () => { throw Object.assign(Error('transient EIO'), { code: 'EIO' }); } }).records : records,
      readRedTeamStatus: () => { if (staleStatus && firstStatusRead) { firstStatusRead = false; return status; } return env.WE_SHARED_RUNS_DIR ? readRedTeamStatus({ repo: input.repo, pr: input.pr, head: input.loopPayload.findings.read.netBasis.rev, env }) : status; },
      redTeamStatus: value => { if (env.WE_SHARED_RUNS_DIR) recordRedTeamStatus(value, { env }); },
      readRecoveryComments: () => { if (commentsUnreadable) throw Error('transient EIO'); return comments; },
      cliAvailable: probeFresh ? provider => { calls.provider++; return provider === 'codex'; } : forbid('provider'),
      reserveCalls: probeFresh ? () => { calls.reserve++; return capDeferred ? { used: 1, callIds: [] } : { used: 0, callIds: ['retry-call'] }; } : forbid('reserve'),
      makeScratch: () => 'fixture-scratch', writeFile: () => {}, removeScratch: () => {},
      runSeat: probeFresh ? () => { calls.model++; if (env.WE_SHARED_RUNS_DIR) calls.retryCountAtCall = readRedTeamStatus({ repo: input.repo, pr: input.pr, head: input.loopPayload.findings.read.netBasis.rev, env }).retryCount; return { report: null, error: 'injected failed retry' }; } : forbid('model'),
      runRecheck: forbid('recheck'),
      listComments: () => comments, postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything' } }),
      append: row => { calls.append = (calls.append ?? 0) + 1; if (failAppend) throw Error('injected append failure'); if (!probeFresh) throw Error('resume must reuse stored row'); records.push(row); },
    });
    process.stdout.write(JSON.stringify({ result, calls, comments }));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], {
    input: JSON.stringify({ input, status, records, recordsUnreadable, commentsUnreadable, comments, env, probeFresh, failAppend, staleStatus, capDeferred }), encoding: 'utf8',
    timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '', WE_UNDER_TEST: '1' },
  }));
}

// Keep the recorded effects between synchronous job children, including partial writes.
function runStoredRecovery(input, { status, prior, saved, failComment = false, failStore = false } = {}) {
  const source = `
    import { readFileSync } from 'node:fs';
    import { runRedTeam } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-extra-seats.mjs')).href)};
    import { readStore } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../../conveyor/run-scorecard-store.mjs')).href)};
    const { input, status, prior, saved, failComment, failStore } = JSON.parse(readFileSync(0, 'utf8'));
    const comments = saved?.comments ?? [], rows = saved?.rows ?? [];
    const calls = { model: 0, recheck: 0, reserve: 0, provider: 0 };
    const forbid = key => () => { calls[key]++; throw Error('unexpected ' + key); };
    const result = await runRedTeam({ ...input, env: { WE_RED_TEAM_SKIP_CARD_ONLY: '1' } }, {
      now: () => 1000, log: () => {},
      readRecords: options => failStore ? readStore({ ...options, path: 'injected-scorecards.json', exists: () => true,
        read: () => { throw Object.assign(Error('temporary store failure'), { code: 'EIO' }); } }).records : [prior, ...rows],
      readRedTeamStatus: () => status, readRecoveryComments: () => comments,
      cliAvailable: forbid('provider'), reserveCalls: forbid('reserve'),
      runSeat: forbid('model'), runRecheck: forbid('recheck'),
      listComments: () => comments,
      postComment: ({ body }) => {
        if (failComment) throw Error('transient comment failure');
        comments.push({ body, author: { login: 'web-everything' } });
      },
      append: row => rows.push(row),
    });
    process.stdout.write(JSON.stringify({ result, comments, rows, calls }));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], {
    input: JSON.stringify({ input, status, prior, saved, failComment, failStore }), encoding: 'utf8',
    timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '', WE_UNDER_TEST: '1' },
  }));
}

describe('red-team-only review job', () => {
  it.each([['auto', 'resume'], ['fresh', null], ['resume', 'resume']])(
    'completed seat with unposted finished/ran status resolves %s to %s', (redTeamMode, expectedMode) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-auto-mode-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      try {
        writeRun({ ...newRunRecord({ id: 'review-pr-auto', op: 'review-pr', input: { repo, pr } }),
          ...payload() }, env.WE_SHARED_RUNS_DIR);
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, { env });
        const production = productionJobIo({ env, readSeatRecords: () => [
          { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' },
        ] });
        const io = fakeIo({ planRedTeamMode: production.planRedTeamMode,
          redTeamStatus: vi.fn(production.redTeamStatus),
          runRedTeam: vi.fn(() => ({ status: 'resumed', comment: { status: 'posted' } })),
        });
        const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode }, io);
        if (expectedMode) {
          expect(out.redTeam.status).toBe('resumed');
          expect(io.runRedTeam.mock.calls[0][0].redTeamMode).toBe(expectedMode);
          expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'finished', result: 'resumed' });
          expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'finished']);
        } else {
          expect(out).toMatchObject({ outcome: 'blocked-on-infra', label: expect.stringContaining('recovery evidence changed') });
          expect(io.runRedTeam).not.toHaveBeenCalled();
          expect(() => production.redTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', redTeamMode: 'fresh' }))
            .toThrow('recovery evidence changed');
          expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'finished', result: 'ran' });
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it('auto fresh plan reaches the runner as fresh', () => {
    const io = fakeIo({ planRedTeamMode: () => 'fresh' });
    expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'auto' }, io).outcome).toBe('red-team-only');
    expect(io.runRedTeam.mock.calls[0][0].redTeamMode).toBe('fresh');
  });
  it('auto resolution retains the persist-time refusal when recovery evidence changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-auto-race-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    let readable = true;
    try {
      writeRun({ ...newRunRecord({ id: 'review-pr-race', op: 'review-pr', input: { repo, pr } }),
        ...payload() }, env.WE_SHARED_RUNS_DIR);
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, { env });
      const production = productionJobIo({ env, readWitness: key => readable
        ? readRecoveryWitness({ ...key, env, readScorecards: () => [
          { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' },
        ] }) : { ok: false, reason: 'scorecard store unreadable' } });
      const io = fakeIo({ planRedTeamMode: production.planRedTeamMode,
        redTeamStatus: production.redTeamStatus,
        fetchRedTeamHead: () => { readable = false; return { head }; },
      });
      expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'auto' }, io))
        .toMatchObject({ outcome: 'blocked-on-infra', label: expect.stringContaining('scorecard store unreadable') });
      expect(io.runRedTeam).not.toHaveBeenCalled();
      expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'finished', result: 'ran' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['skip', 'unknown'])('auto %s plan falls back to fresh and retains admission refusal', mode => {
    const io = fakeIo({ planRedTeamMode: () => mode,
      redTeamStatus: vi.fn(() => { throw Error('recovery refused'); }) });
    expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'auto' }, io).outcome).toBe('blocked-on-infra');
    expect(io.redTeamStatus.mock.calls[0][0].redTeamMode).toBe('fresh');
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });
  it('recovery fetch: lane without H fetches before queued and runRedTeam sees H', () => {
    let available = false;
    const events = [];
    const io = fakeIo({
      fetchRedTeamHead: vi.fn(input => {
        expect(input).toEqual({ lanePath: '/lanes/lane-7', repo, pr, head });
        events.push('fetch');
        available = true;
        return { head };
      }),
      redTeamStatus: input => events.push(input.status),
      runRedTeam: vi.fn(() => {
        expect(available).toBe(true);
        events.push('started');
        return { status: 'ran' };
      }),
    });
    expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).redTeam.status).toBe('ran');
    expect(events).toEqual(['fetch', 'queued', 'started', 'finished']);
  });

  it.each(['fresh', 'resume'])('recovery fetch: %s failure preserves status and next tick starts', redTeamMode => {
    const prior = redTeamMode === 'resume' ? { status: 'finished', result: 'ran' } : null;
    let status = prior;
    const io = fakeIo({
      fetchRedTeamHead: vi.fn().mockImplementationOnce(() => { throw Error('fetch failed'); })
        .mockReturnValue({ head }),
      redTeamStatus: vi.fn(input => { status = { status: input.status, result: input.result }; }),
    });
    const options = { repo, pr, redTeamOnly: true, redTeamMode };
    expect(runReviewJob(options, io)).toMatchObject({ refused: true,
      reason: 'reviewed head could not be fetched into the lane; retry next tick' });
    expect(status).toBe(prior);
    expect(io.redTeamStatus).not.toHaveBeenCalled();
    expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
    expect(io.runRedTeamGate).not.toHaveBeenCalled();
    expect(io.report).not.toHaveBeenCalled();
    expect(io.releaseLane).toHaveBeenCalledOnce();
    expect(io.unclaim).toHaveBeenCalledOnce();
    expect(runReviewJob(options, io).redTeam.status).toBe('ran');
    expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'finished']);
  });

  it.each([undefined, {}, { head: 'b'.repeat(40) }])('recovery fetch: missing or mismatched pinned SHA refuses (%j)', fetched => {
    const io = fakeIo({ fetchRedTeamHead: () => fetched });
    expect(runReviewJob({ repo, pr, redTeamOnly: true }, io)).toMatchObject({ refused: true,
      reason: 'reviewed head could not be fetched into the lane; retry next tick' });
    expect(io.redTeamStatus).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });

  it('recovery fetch: absent IO refuses without persisting admission', () => {
    const io = fakeIo({ fetchRedTeamHead: undefined });
    expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).refused).toBe(true);
    expect(io.redTeamStatus).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });

  it('real ops head missing from lane: scratch reports not our ref before fetch and red team starts after', () => {
    // Local-only fixture for the launcher gate; this writes temporary Git repositories.
    const dir = mkdtempSync(join(tmpdir(), 'red-team-missing-head-'));
    const origin = join(dir, 'origin'), lanePath = join(dir, 'lane');
    const git = args => execFileSync('git', args, { encoding: 'utf8', timeout: 30_000,
      maxBuffer: 1024 * 1024, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();
    const seats = createExtraSeatsIo();
    let scratch;
    try {
      git(['init', '--quiet', '--initial-branch=main', origin]);
      const commit = message => git(['-C', origin, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
        '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '-m', message]);
      commit('base');
      git(['clone', '--quiet', '--no-local', '--single-branch', '--branch', 'main', origin, lanePath]);
      git(['-C', origin, 'checkout', '--quiet', '-b', 'ops/recovery-fixture']);
      commit('reviewed ops head');
      const pinned = git(['-C', origin, 'rev-parse', 'HEAD']);
      git(['-C', origin, 'update-ref', `refs/pull/${pr}/head`, pinned]);
      git(['-C', lanePath, 'remote', 'set-url', 'origin', `git@github.com:${repo}.git`]);
      expect(() => git(['-C', lanePath, 'cat-file', '-e', `${pinned}^{commit}`])).toThrow();
      expect(() => seats.makeScratch({ lanePath, rev: pinned })).toThrow(/not our ref/);

      const loopPayload = { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: pinned } } } };
      const events = [];
      const io = fakeIo({
        acquireLane: () => ({ lanePath }),
        // Isolate the recovery boundary with H absent even if shared setup changes.
        prepareLane: () => ({ head: pinned }),
        readRedTeamOnlyPayload: () => ({ head: pinned, loopPayload }),
        fetchRedTeamHead: createReviewJobIo({ exec: (file, args, options) => execFileSync(file,
          args.includes('fetch') ? ['-c', 'protocol.file.allow=always', '-c',
            `url.${origin}.insteadOf=git@github.com:${repo}.git`, ...args] : args,
          { ...options, encoding: 'utf8' }) }).fetchRedTeamHead,
        redTeamStatus: input => events.push(input.status),
        runRedTeam: vi.fn(input => {
          scratch = seats.makeScratch({ lanePath: input.lanePath, rev: input.loopPayload.findings.read.netBasis.rev });
          expect(git(['-C', scratch, 'rev-parse', 'HEAD'])).toBe(pinned);
          events.push('started');
          return { status: 'ran' };
        }),
      });
      expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).redTeam.status).toBe('ran');
      expect(events).toEqual(['queued', 'started', 'finished']);
      expect(io.runRedTeam).toHaveBeenCalledOnce();
    } finally {
      if (scratch) seats.removeScratch(scratch);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['ok', 'fetch-error', 'missing-commit', 'moved-head', 'wrong-commit'])(
    'recovery fetch: production IO checks origin PR ref and pinned commit (%s)', kind => {
      const calls = [];
      const exec = vi.fn((file, args, options) => {
        calls.push([file, args]);
        expect(options).toMatchObject({ timeout: 180_000, maxBuffer: 1024 * 1024 });
        expect(options.cwd).toEqual(args.includes('fetch') || args[1] === 'FETCH_HEAD^{commit}' || (args[1]?.endsWith('^{tree}') && /iso\.git$/.test(options.cwd)) ? expect.stringMatching(/iso\.git$/) : args[0] === 'init' ? expect.stringMatching(/review-git-config-/) : '/lanes/lane-7');
        if (args[0] === 'config') return '';
        if (args[0] === 'remote') return `git@github.com:${repo}.git`;
        if (args.includes('fetch')) {
          if (kind === 'fetch-error') throw Error('fetch failed');
          return '';
        }
        if (args[1] === 'FETCH_HEAD^{commit}') return kind === 'moved-head' ? 'b'.repeat(40) : `${head}\n`;
        if (args[1] === `${head}^{tree}` && options.cwd === '/lanes/lane-7') {
          if (kind === 'missing-commit') throw Error('unknown commit');
          if (kind === 'wrong-commit') return 'b'.repeat(40);
        }
        return `${head}\n`;
      });
      const io = fakeIo({ fetchRedTeamHead: createReviewJobIo({ env: {}, exec, spawnPack: () => ({ status: 0, stdout: Buffer.alloc(0) }), readConfig: (file, args) => {
        calls.push([file, args]);
        return { status: 1, stdout: '', stderr: '' };
      } }).fetchRedTeamHead });
      const out = runReviewJob({ repo, pr, redTeamOnly: true }, io);
      expect(calls.slice(0, 5)).toEqual([
        ['git', ['config', '--includes', '--name-only', '--get-regexp', '^(fetch|transfer|receive)\\.fsck\\.|^fsck\\.']],
        ['git', ['config', '--show-scope', '--list', '--includes', '-z']],
        ['git', ['remote', 'get-url', 'origin']],
        ['git', ['init', '--bare', '--quiet', '--template=', expect.stringMatching(/iso\.git$/)]],
        ['git', ['-c', 'protocol.allow=never', '-c', 'protocol.ssh.allow=always', '-c', 'protocol.ext.allow=never', '-c', 'submodule.recurse=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'fetch.fsckObjects=true', '-c', 'transfer.fsckObjects=true', '-c', 'core.sshCommand=ssh', '-c', 'ssh.variant=ssh', 'fetch', '--no-recurse-submodules', '--no-auto-gc', '--no-auto-maintenance', '--upload-pack=git-upload-pack', '--no-tags', `git@github.com:${repo}.git`, `refs/pull/${pr}/head`]],
      ]);
      if (kind === 'ok') {
        expect(calls.slice(5)).toEqual([
          ['git', ['rev-parse', 'FETCH_HEAD^{commit}']],
          ['git', ['rev-parse', `${head}^{tree}`]],
          ['git', ['rev-parse', `${head}^{tree}`]],
        ]);
        expect(out.redTeam.status).toBe('ran');
      } else {
        expect(out.refused).toBe(true);
        expect(io.redTeamStatus).not.toHaveBeenCalled();
        expect(io.runRedTeam).not.toHaveBeenCalled();
      }
    });

  it.each(['WE_REVIEW_RED_TEAM', 'WE_REVIEW_EXTRA_SEATS'])(
    '%s disabled plus transient scorecard EIO leaves fresh recovery eligible after restoration', switchName => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-disabled-retry-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const production = createReviewJobIo({ env });
      const observations = [];
      let disabled = true;
      const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
        clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
        runRedTeam: input => {
          const observed = runSharedRecovery(input, { status: read(), recordsUnreadable: true,
            env: { [switchName]: disabled ? '0' : '1' } });
          observations.push(observed);
          return observed.result;
        },
      });
      const history = new Map();
      let job;
      const recover = (at, dispatch = options => { job = runReviewJob(options, io); return { jobPid: 42 }; }) => runRedTeamOnSkip({ repo,
        plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, comments: [] }],
        readEvidence: () => ({ loopPayload: payload(), recorded: false, inFlight: false }), readStatus: read,
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: history, now: () => at,
        capacity: { lanes: 1 }, dispatch,
      });
      try {
        expect(recover(1000).dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
        expect(job.redTeam).toMatchObject({ status: 'disabled' });
        expect(read()).toBeNull();
        expect(io.runRedTeamGate).toHaveBeenCalledOnce();
        disabled = false;
        expect(recover(1001).rows[0].why).toBe('retry cooldown active');
        expect(recover(1_801_000).dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
        expect(job.redTeam).toMatchObject({ status: 'not-owed', deferredByGuard: true,
          reason: expect.stringContaining('scorecard store unreadable') });
        expect(read()).toBeNull();
        expect(io.runRedTeamGate).toHaveBeenCalledTimes(2);
        expect(io.clearRedTeamQueued).toHaveBeenCalledTimes(2);
        expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'queued']);
        expect(recover(3_601_000, () => ({ jobPid: 43 })).dispatched)
          .toEqual([{ prNumber: pr, jobPid: 43, mode: 'fresh' }]);
        expect(observations).toHaveLength(2);
        for (const observed of observations) {
          expect(observed.calls).toEqual({ provider: 0, reserve: 0, model: 0, recheck: 0 });
          expect(observed.comments).toEqual([]);
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['WE_REVIEW_RED_TEAM', 'WE_REVIEW_EXTRA_SEATS'])(
    'normal review still persists finished/disabled when %s is off', switchName => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-normal-disabled-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const production = createReviewJobIo({ env });
      const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
        clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
        runLoop: () => ({ status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete', runId: 'review-pr-disabled' }) }),
        runRedTeam: input => runSharedRecovery(input, { status: read(), recordsUnreadable: true,
          env: { [switchName]: '0' } }).result,
      });
      try {
        expect(runReviewJob({ repo, pr }, io)).toMatchObject({ outcome: 'auto-cleared', redTeam: { status: 'disabled' } });
        expect(read()).toMatchObject({ status: 'finished', result: 'disabled' });
        expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'finished']);
        expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
        expect(io.runRedTeamGate).toHaveBeenCalledOnce();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['comments', 'scorecard'])('a transient %s-unreadable guard refusal rolls back fresh admission, runs the gate once and leaves recovery eligible', unreadable => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-guard-retry-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    let observed;
    const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
      clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runRedTeam: input => {
        observed = runSharedRecovery(input, { status: read(),
          commentsUnreadable: unreadable === 'comments', recordsUnreadable: unreadable === 'scorecard' });
        return observed.result;
      },
    });
    try {
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
      expect(out.redTeam).toMatchObject({ status: 'not-owed', deferredByGuard: true,
        reason: expect.stringContaining(unreadable === 'comments' ? 'PR comments unreadable' : 'scorecard store unreadable') });
      expect(observed.calls).toEqual({ provider: 0, reserve: 0, model: 0, recheck: 0 });
      expect(observed.comments).toEqual([]);
      expect(read()).toBeNull();
      expect(io.clearRedTeamQueued).toHaveBeenCalledWith({ repo, pr, head });
      expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued']);
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
      expect(io.runRedTeamGate).toHaveBeenCalledWith({ repo, pr });
      expect(io.clearRedTeamQueued.mock.invocationCallOrder[0]).toBeLessThan(io.runRedTeamGate.mock.invocationCallOrder[0]);
      expect(out.redTeamGate).toMatchObject({ status: 'ok', outcome: 'advisory' });
      const retry = runRedTeamOnSkip({ repo,
        plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, comments: [] }],
        readEvidence: () => ({ loopPayload: payload(), recorded: false, inFlight: false }), readStatus: read,
        setting: { enabled: true, retryCooldownMin: 30 }, now: () => 1_801_000,
        lastDispatch: new Map([[`${repo}#${pr}@${head}`, 1_000]]), capacity: { lanes: 1 },
        dispatch: () => ({ jobPid: 42 }),
      });
      expect(retry.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([
    ['recorded-result recovery finishes missing comment and miss rows with zero model invocations', null],
    ['two consecutive recovery attempts retry a failed comment then succeed with zero model invocations', 'comment'],
    ['a transient production scorecard EIO preserves resume eligibility and retries with zero model invocations', 'store'],
    ['card-only recovery publishes a recorded result after the skip setting is restored', 'card-only'],
  ])('%s', (_name, failure) => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-effects-recovery-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
    const status = () => readRedTeamStatus({ repo, pr, head, env });
    const failFirstComment = failure === 'comment';
    const cardOnly = failure === 'card-only';
    const needsRetry = failure === 'comment' || failure === 'store';
    const loopPayload = payload();
    Object.assign(loopPayload.findings.read, { title: 'Recover stored result', netChangedFiles: [cardOnly ? 'backlog/123-card.md' : 'scripts/example.mjs'],
      diffText: cardOnly ? '+card update' : 'diff --git a/scripts/example.mjs b/scripts/example.mjs\n+export const example = true;\n' });
    const prior = { dispatchKind: 'review-seat', seat: 'red-team', lens: 'red-team', status: 'ok',
      pr, repo, rev: head, callId: 'recorded-call', provider: 'codex', model: 'm', foldedVerdict: cardOnly ? 'accept' : 'changes',
      findingsCount: cardOnly ? 0 : 1, confirmedMissCount: cardOnly ? 0 : 1,
      changedFiles: loopPayload.findings.read.netChangedFiles, findings: cardOnly ? [] : [{ summary: 'Stored confirmed break', category: 'failing-input',
        file: 'scripts/example.mjs', line: 1, impactIfUnfixed: 'degraded', confirmedByRecheck: true,
        recheckReason: 'demonstrated break' }] };
    const evidence = () => readDrainRedTeamEvidence({ repo, pr, head, env,
      list: () => [], readScorecards: () => [prior, ...(observed?.rows ?? [])] });
    let observed, job, attempt = 0;
    const observations = [];
    const production = createReviewJobIo({ env, readEvidence: evidence });
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }),
      redTeamStatus: vi.fn(production.redTeamStatus), clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runRedTeam: input => {
        expect(status()).toMatchObject({ status: 'queued', pid: process.pid });
        observed = runStoredRecovery(input, { status: status(), prior, saved: observed,
          failComment: failFirstComment && attempt === 0, failStore: failure === 'store' && attempt === 0 });
        observations.push(observed);
        attempt++;
        return observed.result;
      },
    });
    const history = new Map();
    const recover = at => runRedTeamOnSkip({ repo,
      plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
      rawPrs: [{ number: pr, headRefOid: head, comments: observed?.comments ?? [] }],
      readEvidence: evidence,
      readStatus: status,
      setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: history, now: () => at,
      capacity: { lanes: 1 }, dispatch: options => { job = runReviewJob(options, io); return { jobPid: 42 }; },
    });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished',
        result: cardOnly ? 'ran' : { status: 'ran', comment: 'error' } },
      { env: { ...env, WE_RED_TEAM_SKIP_CARD_ONLY: '0' } });
      expect(status().skipCardOnly).toBe(false);
      const before = status();
      expect(recover(1_000).dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'resume' }]);
      if (failure === 'store') {
        expect(job).toMatchObject({ outcome: 'red-team-only', redTeam: { status: 'not-owed', deferredByGuard: true,
          reason: expect.stringContaining('scorecard store unreadable') } });
        expect(status()).toMatchObject({ status: before.status, result: before.result });
        expect(observed.calls).toEqual({ model: 0, recheck: 0, reserve: 0, provider: 0 });
        expect(observed.comments).toEqual([]);
        expect(observed.rows).toEqual([]);
        expect(recover(1_001).rows[0].why).toBe('retry cooldown active');
        expect(recover(1_801_000).dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'resume' }]);
      }
      expect(job).toMatchObject({ outcome: 'red-team-only', redTeam: { status: 'resumed' } });
      if (failFirstComment) {
        expect(observed.result).toMatchObject({ status: 'resumed', comment: { status: 'error' }, rowsWritten: 2 });
        expect(observed.calls).toEqual({ model: 0, recheck: 0, reserve: 0, provider: 0 });
        expect(observed.comments).toEqual([]);
        expect(status()).toMatchObject({ status: 'finished', result: 'resumed' });
        expect(recover(1_001).rows[0].why).toBe('retry cooldown active');
        expect(recover(1_801_000).dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'resume' }]);
        expect(job).toMatchObject({ outcome: 'red-team-only', redTeam: { status: 'resumed' } });
      }
      expect(observed.result).toMatchObject({ status: 'resumed', callId: prior.callId,
        comment: { status: 'posted' }, rowsWritten: failFirstComment || cardOnly ? 0 : 2 });
      expect(observed.calls).toEqual({ model: 0, recheck: 0, reserve: 0, provider: 0 });
      expect(observed.comments).toHaveLength(1);
      expect(redTeamForHead(observed.comments, pr, head)).toMatchObject({ pr, rev: head });
      expect(observed.rows.map(row => row.missRole).sort()).toEqual(cardOnly ? [] : ['accepting-review', 'builder']);
      expect(observed.rows.every(row => row.redTeamCallId === prior.callId && row.rev === head && row.repo === repo && row.pr === pr)).toBe(true);
      expect(io.runRedTeamGate).toHaveBeenCalledWith({ pr, repo });
      expect(io.runRedTeamGate).toHaveBeenCalledTimes(needsRetry ? 2 : 1);
      expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(
        needsRetry ? ['queued', 'finished', 'queued', 'finished'] : ['queued', 'finished']);
      expect(status()).toMatchObject({ status: 'finished', result: 'resumed', skipCardOnly: true });
      expect(recover(3_601_000).dispatched).toEqual([]);
      // Re-enter the ordinary seat's real effects path to prove row/comment dedup, too.
      const deduped = runStoredRecovery({ repo, pr, loopPayload }, { prior, saved: observed });
      expect(deduped.result).toMatchObject({ status: 'already-ran' });
      expect(deduped.rows).toEqual(observed.rows);
      expect(deduped.comments).toEqual(observed.comments);
      observations.push(deduped);
      for (const observation of observations) expect(observation.calls).toEqual({ model: 0, recheck: 0, reserve: 0, provider: 0 });
      expect(attempt).toBe(needsRetry ? 2 : 1);
      expect(io.runLoop).not.toHaveBeenCalled(); expect(io.runExtraSeats).not.toHaveBeenCalled();
      expect(io.prepareLane).toHaveBeenCalledTimes(attempt);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['final-write', 'queued-readback'].flatMap(failure =>
    ['ran', { status: 'resumed', comment: 'error' }].map(prior => ({ failure, prior }))))(
    'recovers a durable queued resume after $failure fails and the writer dies: $prior', ({ failure, prior }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-dead-resume-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const loopPayload = payload();
      loopPayload.findings.read.diffText = '+export const example = true;';
      const cleanRow = { dispatchKind: 'review-seat', seat: 'red-team', status: 'ok', pr, repo, rev: head,
        callId: 'recorded-call', provider: 'codex', model: 'm', findings: [], findingsCount: 0, confirmedMissCount: 0, foldedVerdict: 'accept' };
      const rawStatus = () => readRedTeamStatus({ repo, pr, head, env });
      let live = true, fault = true, observed;
      const observations = [];
      const evidence = () => readDrainRedTeamEvidence({ repo, pr, head, env,
        list: () => [], readScorecards: () => [cleanRow], isAlive: () => live });
      const status = () => executionPrior({ repo, pr, head, env }, {
        readStatus: rawStatus, readEvidence: evidence,
      });
      const production = createReviewJobIo({ env, readEvidence: evidence,
        writeStatus: (input, options) => {
          if (fault && failure === 'final-write' && input.status === 'finished') throw Error('final status EIO');
          recordRedTeamStatus(input, options);
        },
        readStatus: input => {
          const stored = readRedTeamStatus(input);
          if (fault && failure === 'queued-readback' && stored?.status === 'queued') {
            // The queued write succeeded. Fail its readback AND the real catch's
            // atomic rollback, retaining the new writer's durable queued record.
            vi.mocked(writeJsonAtomic).mockImplementationOnce(() => { throw Error('rollback EIO'); });
            throw Error('queued readback EIO');
          }
          return stored;
        },
      });
      const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }),
        redTeamStatus: vi.fn(production.redTeamStatus),
        runRedTeam: vi.fn(input => {
          observed = runStoredRecovery(input, { status: rawStatus(), prior: cleanRow, saved: observed,
            failComment: fault });
          observations.push(observed);
          return observed.result;
        }),
      });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: prior }, { env });
        const initial = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'resume' }, io);
        if (failure === 'queued-readback') {
          expect(initial).toMatchObject({ outcome: 'blocked-on-infra', label: expect.stringContaining('queued red-team status could not be persisted') });
          expect(io.runRedTeam).not.toHaveBeenCalled();
          expect(io.runRedTeamGate).not.toHaveBeenCalled();
          expect(vi.mocked(writeJsonAtomic).mock.results.at(-1)).toMatchObject({ type: 'throw', value: expect.objectContaining({ message: 'rollback EIO' }) });
        } else {
          expect(initial.redTeam).toMatchObject({ status: 'resumed' });
          expect(observed.result.comment.status).toBe('error');
          expect(observed.comments).toEqual([]);
        }
        expect(rawStatus()).toMatchObject({ status: 'queued', result: prior, pid: process.pid });
        expect(status().status).toBe('queued');
        // Once the transient IO fault clears, liveness alone still refuses entry.
        fault = false;
        const callsBefore = io.runRedTeam.mock.calls.length;
        expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'resume' }, io).outcome).toBe('blocked-on-infra');
        expect(io.runRedTeam).toHaveBeenCalledTimes(callsBefore);
        live = false;
        expect(status()).toMatchObject({ status: 'finished', result: prior });
        const retry = runRedTeamOnSkip({ repo,
          plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
          rawPrs: [{ number: pr, headRefOid: head, comments: observed?.comments ?? [] }],
          readEvidence: evidence, readStatus: status, capacity: { lanes: 1 },
          setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
          dispatch: options => {
            expect(options.redTeamMode).toBe('resume');
            expect(runReviewJob(options, io)).toMatchObject({ outcome: 'red-team-only', redTeam: { status: 'resumed' } });
            return { jobPid: 42 };
          },
        });
        expect(retry.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'resume' }]);
        expect(rawStatus()).toMatchObject({ status: 'finished', result: 'resumed' });
        expect(observed.result).toMatchObject({ status: 'resumed', callId: cleanRow.callId, comment: { status: 'posted' } });
        expect(observed.comments).toHaveLength(1);
        expect(redTeamForHead(observed.comments, pr, head)).toMatchObject({ pr, rev: head });
        expect(observed.rows).toEqual([]);
        for (const observation of observations) expect(observation.calls).toEqual({ model: 0, recheck: 0, reserve: 0, provider: 0 });
        expect(io.runLoop).not.toHaveBeenCalled(); expect(io.runExtraSeats).not.toHaveBeenCalled();
        expect(io.releaseLane).toHaveBeenCalledTimes(3); expect(io.unclaim).toHaveBeenCalledTimes(3);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it('a confirmed-dead queued/ran prior admits and reaches the shared resume path without a model call', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-crashed-resume-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const loopPayload = payload();
    loopPayload.findings.read.diffText = '+export const value = true;';
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', status: 'ok', repo, pr, rev: head,
      callId: 'stored-call', provider: 'codex', model: 'm', findings: [], findingsCount: 0, confirmedMissCount: 0, foldedVerdict: 'accept' }];
    const evidence = () => ({ inFlight: false, recorded: true, loopPayload });
    let observed;
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }),
      redTeamStatus: createReviewJobIo({ env, readEvidence: evidence }).redTeamStatus,
      runRedTeam: input => {
        expect(read()).toMatchObject({ status: 'queued', pid: process.pid, result: 'ran' });
        observed = runSharedRecovery(input, { status: read(), records });
        return observed.result;
      },
    });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'queued', result: 'ran' }, { env });
      writeFileSync(join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`),
        JSON.stringify({ ...read(), pid: 4242 }));
      expect(executionPrior({ repo, pr, head, env }, { readEvidence: evidence }))
        .toMatchObject({ status: 'finished', result: 'ran' });
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'resume' }, io);
      expect(out.redTeam).toMatchObject({ status: 'resumed' });
      expect(observed.result).toMatchObject({ status: 'resumed', callId: 'stored-call', comment: { status: 'posted' } });
      expect(observed.calls).toEqual({ provider: 0, reserve: 0, model: 0, recheck: 0 });
      expect(redTeamForHead(observed.comments, pr, head)).toMatchObject({ pr, rev: head });
      expect(read()).toMatchObject({ status: 'finished', result: 'resumed' });
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('fresh recovery preserves unknown finished-null history through production admission and launches no call', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-null-history-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    let observed;
    const io = fakeIo({ redTeamStatus: production.redTeamStatus,
      runRedTeam: input => {
        expect(input.redTeamAdmission.prior).toMatchObject({ status: 'finished', result: null });
        observed = runSharedRecovery(input, { status: read() });
        return observed.result;
      },
    });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: null }, { env });
      expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io)).toMatchObject({ outcome: 'blocked-on-infra' });
      expect(observed).toBeUndefined();
      expect(io.runRedTeamGate).not.toHaveBeenCalled();
      expect(read()).toMatchObject({ status: 'finished', result: null });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([
    ['finished', 'ran'], ['finished', { status: 'resumed', comment: 'error' }], ['error', 'error'],
  ])('restores prior %s/%j evidence after a shared guard refusal and runs the gate once', (status, result) => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-guard-rollback-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
      clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runRedTeam: input => runSharedRecovery(input, { status: read(), commentsUnreadable: true }).result,
    });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status, result }, { env });
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'resume' }, io);
      if (status === 'error') {
        expect(out.outcome).toBe('blocked-on-infra'); expect(read()).toMatchObject({ status, result });
        expect(io.runRedTeamGate).not.toHaveBeenCalled(); return;
      }
      expect(out.redTeam).toMatchObject({ status: 'not-owed', deferredByGuard: true });
      expect(read()).toMatchObject({ status, result });
      expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
      expect(io.runRedTeamGate).toHaveBeenCalledWith({ repo, pr });
      expect(io.redTeamStatus.mock.invocationCallOrder[1]).toBeLessThan(io.runRedTeamGate.mock.invocationCallOrder[0]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['fresh', 'resume'])('a cap deferral rolls back %s admission and still runs the gate', redTeamMode => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-cap-gate-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
      clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runRedTeam: vi.fn(() => {
        expect(read()).toMatchObject({ status: 'queued', pid: process.pid });
        return { status: 'skipped', deferredByCap: true, reason: 'daily-cap' };
      }),
    });
    try {
      if (redTeamMode === 'resume') recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, { env });
      const before = read();
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode }, io);
      expect(out.redTeam).toMatchObject({ status: 'skipped', deferredByCap: true });
      expect(io.runRedTeam).toHaveBeenCalledOnce();
      if (before) {
        expect(read()).toMatchObject({ status: before.status, result: before.result });
        expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
      } else {
        expect(read()).toBeNull();
        expect(io.clearRedTeamQueued).toHaveBeenCalledOnce();
        expect(io.clearRedTeamQueued).toHaveBeenCalledWith({ repo, pr, head });
      }
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
      expect(io.runRedTeamGate).toHaveBeenCalledWith({ repo, pr });
      expect(out.redTeamGate).toEqual({ status: 'ok', outcome: 'advisory' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['failed', { status: 'failed', reason: 'provider quota exhausted' }, 'ran', { status: 'ran' }])(
    'cap-deferred failed retry preserves %j through repeated deferrals and recovery', priorResult => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-failed-cap-retry-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const loopPayload = payload();
      loopPayload.findings.read.diffText = '+export const value = true;';
      const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head,
        status: 'quota-exhausted', redTeamCallId: 'original-failed-call' }];
      const evidence = () => ({ loopPayload, inFlight: false, queued: false, recorded: true,
        seatRecorded: true, completedRecorded: false, failedSeatCount: 1 });
      const production = createReviewJobIo({ env, readEvidence: evidence });
      let capDeferred = true, observed, at = 1_000;
      const io = fakeIo({
        readRedTeamOnlyPayload: () => ({ head, loopPayload }),
        redTeamStatus: vi.fn(production.redTeamStatus),
        clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
        runRedTeam: input => {
          expect(input.redTeamAdmission).toMatchObject({ retrySpent: true,
            prior: { status: 'finished', result: priorResult } });
          observed = runSharedRecovery(input, { status: read(), records, env, probeFresh: true, capDeferred });
          return observed.result;
        },
      });
      const history = new Map();
      let job;
      const recover = () => runRedTeamOnSkip({ repo,
        plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, comments: [], reviews: [], labels: ['review:accepted'] }],
        readEvidence: evidence, readStatus: read, readCarry: () => null,
        // Exercise failed-retry recovery independently of merge-only carry admission.
        mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'on', source: 'fixture' },
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: history, now: () => at,
        capacity: { lanes: 1 }, dispatch: options => { job = runReviewJob(options, io); return { jobPid: 42 }; },
      });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: priorResult }, { env });
        for (let attempt = 0; attempt < 2; attempt++) {
          expect(recover().dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
          expect(job.redTeam).toMatchObject({ status: 'skipped', deferredByCap: true });
          expect(observed.calls.model).toBe(0);
          expect(observed.calls.append ?? 0).toBe(0);
          expect(observed.comments).toEqual([]);
          expect(read()).toMatchObject({ status: 'finished', result: priorResult });
          expect(read().retryCount).toBeUndefined();
          expect(io.redTeamStatus.mock.calls.at(-1)[0]).toMatchObject({ refundRetry: true });
          expect(recover().rows[0].why).toBe('retry cooldown active');
          at += 30 * 60_000 + 1;
        }
        capDeferred = false;
        expect(recover().dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
        expect(observed.calls.model).toBe(1);
        expect(observed.calls.retryCountAtCall).toBe(1);
        expect(job.redTeam.status).toBe('failed');
        expect(read()).toMatchObject({ status: 'finished', result: 'failed', retryCount: 1 });
        at += 30 * 60_000 + 1;
        expect(recover().dispatched).toEqual([]);
        expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
        expect(io.runRedTeamGate).toHaveBeenCalledTimes(3);
        expect(io.runLoop).not.toHaveBeenCalled();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it('keeps a shared result-already-on-head refusal terminal', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-guard-terminal-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    const io = fakeIo({ redTeamStatus: production.redTeamStatus,
      clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runRedTeam: input => runSharedRecovery(input, { status: read(), comments: [{
        author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: redTeamMarker(pr, head),
      }] }).result,
    });
    try {
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
      expect(out.redTeam).toMatchObject({ status: 'not-owed', reason: expect.stringContaining('red-team result already on head') });
      expect(out.redTeam).not.toHaveProperty('deferredByGuard');
      expect(read()).toMatchObject({ status: 'finished', result: 'not-owed' });
      expect(io.clearRedTeamQueued).not.toHaveBeenCalled();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['owned', 'foreign-host'])('normal review admits only its own local speculative writer (%s)', writer => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-spec-owner-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const realIo = createReviewJobIo({ env, readEvidence: input => readDrainRedTeamEvidence({ ...input,
      list: () => [], readScorecards: () => [], isAlive: () => true, readPidStart: () => null }) });
    const io = fakeIo({ redTeamStatus: realIo.redTeamStatus,
      startSpeculativeRedTeam: () => ({ pid: 4242, startedAt: 1000 }),
      runLoop: () => {
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'running' }, { env });
        writeFileSync(join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`),
          JSON.stringify({ ...read(), pid: 4242, ...(writer === 'foreign-host' ? { host: 'another-host' } : {}) }));
        return { status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete' }) };
      },
      awaitSpeculativeRedTeam: () => ({ spec: { status: 'speculated' } }),
      cancelSpeculativeRedTeam: () => ({}), recordDiscardedRedTeam: () => ({ status: 'recorded' }),
      finishSpeculativeRedTeam: vi.fn(() => {
        expect(read()).toMatchObject({ status: 'queued', pid: process.pid });
        return { status: 'ran' };
      }),
    });
    try {
      const out = runReviewJob({ pr, repo }, io);
      if (writer === 'owned') {
        expect(out.redTeam.status).toBe('ran');
        expect(io.finishSpeculativeRedTeam).toHaveBeenCalledOnce();
      } else {
        // An ordinary review keeps its completed outcome; admission is refused, so no red team runs.
        expect(out.outcome).not.toBe('blocked-on-infra');
        expect(io.finishSpeculativeRedTeam).not.toHaveBeenCalled();
        expect(read()).toMatchObject({ status: 'running', pid: 4242, host: 'another-host' });
      }
      expect(io.runRedTeam).not.toHaveBeenCalled();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['fresh', 'resume'].flatMap(redTeamMode => ['queued', 'running'].map(status => ({ redTeamMode, status }))))(
    'refuses a second $redTeamMode recovery after unclaim while the first child is active ($status)', ({ redTeamMode, status }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-overlap-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const realIo = createReviewJobIo({ env, readEvidence: input => readDrainRedTeamEvidence({ ...input,
        list: () => [], readScorecards: () => [], isAlive: () => true, readPidStart: () => null }) });
      let second;
      const first = fakeIo({ redTeamStatus: realIo.redTeamStatus, runRedTeam: vi.fn(input => {
        expect(first.unclaim).toHaveBeenCalledOnce();
        if (status === 'running') realIo.redTeamStatus({ ...input, status });
        const before = read();
        // The first claim is already released: the second job may claim, but must not steal its head's status.
        second = fakeIo({ redTeamStatus: realIo.redTeamStatus });
        expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, second)).toMatchObject({
          outcome: 'blocked-on-infra', label: expect.stringMatching(/owner.*(live|unknown)/),
        });
        expect(second.runRedTeam).not.toHaveBeenCalled();
        expect(second.runRedTeamGate).not.toHaveBeenCalled();
        expect(read()).toEqual(before);
        return { status: 'ran' };
      }) });
      try {
        if (redTeamMode === 'resume') recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, { env });
        expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, first).redTeam.status).toBe('ran');
        expect(first.runRedTeam).toHaveBeenCalledOnce();
        expect(second).toBeDefined();
        expect(second.runRedTeam).not.toHaveBeenCalled();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['queued', 'running'].flatMap(status => ['missing-pid', 'foreign-host', 'foreign-namespace', 'unknown-start',
    'unreadable-witness', 'missing-run', 'incomplete-run', 'unknown-liveness'].map(probe => ({ status, probe }))))(
    'refuses a $status writer with live or unknown liveness ($probe) without overwriting admission', ({ status, probe }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-writer-liveness-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status, result: 'ran' }, { env });
        const prior = { ...read(), ...(probe === 'missing-pid' ? { pid: null } : {}),
          ...(probe === 'foreign-host' ? { host: 'another-host' } : {}),
          ...(probe === 'foreign-namespace' ? { pidNamespace: 'another-namespace' } : {}),
          ...(probe === 'unknown-start' ? { pidStart: 'known-prior-start' } : {}) };
        writeFileSync(join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`), JSON.stringify(prior));
        writeRun({ ...newRunRecord({ id: 'review-pr-liveness', op: 'review-pr', input: { repo, pr } }), ...payload() }, env.WE_SHARED_RUNS_DIR);
        const writeStatus = vi.fn(recordRedTeamStatus);
        const realIo = productionJobIo({ env, writeStatus, readWitness: key => {
          if (probe === 'unreadable-witness') throw Error('witness EIO');
          const w = readRecoveryWitness({ ...key, env, readScorecards: () => [] });
          return { ...w, newest: probe === 'missing-run' ? null : probe === 'incomplete-run' ? {} : w.newest };
        }, recoveryProbe: { ...recoveryProbe(),
          isAlive: () => probe === 'unknown-liveness' ? undefined : true, readPidStart: () => null } });
        const io = fakeIo({ redTeamStatus: realIo.redTeamStatus });
        expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode: 'resume' }, io)).toMatchObject({
          outcome: 'blocked-on-infra', label: expect.stringMatching(/inspect|retry/),
        });
        expect(io.runRedTeam).not.toHaveBeenCalled();
        expect(io.runRedTeamGate).not.toHaveBeenCalled();
        expect(read()).toEqual(prior);
        expect(writeStatus).not.toHaveBeenCalled();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['queued', 'running'])('allows recovery after the previous %s writer is confirmed dead', status => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-dead-writer-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    try {
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status, result: 'ran' }, { env });
      const realIo = createReviewJobIo({ env, readEvidence: input => readDrainRedTeamEvidence({ ...input,
        list: () => [], readScorecards: () => [], isAlive: () => false }) });
      const io = fakeIo({ redTeamStatus: realIo.redTeamStatus });
      expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode: 'resume' }, io).redTeam.status).toBe('ran');
      expect(io.runRedTeam).toHaveBeenCalledOnce();
      expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'finished', result: 'ran' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['normal', 'fresh', 'resume'])('writes queued status before releasing the job slot in %s mode', mode => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-queue-order-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const calls = [];
    const readStatus = input => {
      const status = readRedTeamStatus(input);
      if (status?.status === 'queued') calls.push('readback');
      return status;
    };
    const realIo = createReviewJobIo({ env, readStatus });
    const io = fakeIo({
      runLoop: () => ({ status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete' }) }),
      redTeamStatus: input => { calls.push(input.status); return realIo.redTeamStatus(input); },
      unclaim: () => calls.push('unclaim'),
      runRedTeam: () => { calls.push('red-team'); return { status: 'ran' }; },
    });
    try {
      if (mode === 'resume') recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, { env });
      runReviewJob({ pr, repo, redTeamOnly: mode !== 'normal', redTeamMode: mode === 'normal' ? 'fresh' : mode }, io);
      expect(calls).toEqual(['queued', 'readback', 'unclaim', 'red-team', 'finished']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('preserves the accepted ordinary review outcome and done report when the queued status hook throws', () => {
    const loopPayload = { ...payload(), runId: 'review-pr-5762', stopped: 'complete',
      verdict: { verdict: 'accept', loop: { outcome: 'converged' } } };
    const io = fakeIo({
      runLoop: vi.fn(() => ({ status: 0, stdout: JSON.stringify(loopPayload) })),
      redTeamStatus: vi.fn(({ status }) => {
        if (status === 'queued') throw Error('queued status persistence failed');
      }),
    });

    expect(runReviewJob({ pr, repo }, io)).toMatchObject({
      outcome: 'auto-cleared', verdict: 'accept', loopOutcome: 'converged', runId: loopPayload.runId,
    });
    expect(io.report.mock.calls.map(([report]) => report)).toEqual([
      expect.objectContaining({ status: 'started' }),
      expect.objectContaining({ status: 'done', outcome: 'auto-cleared', verdict: 'converged', runId: loopPayload.runId }),
    ]);
    expect(io.redTeamStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'queued' }));
    expect(io.log).toHaveBeenCalledWith(expect.stringContaining('queued status persistence failed'));
  });
  it.each(['fresh', 'resume'])('refuses a throwing strict queued hook in %s mode with zero red-team calls', redTeamMode => {
    const io = fakeIo({ redTeamStatus: vi.fn(({ status }) => {
      if (status !== 'queued') return;
      expect(io.unclaim).not.toHaveBeenCalled();
      expect(io.releaseLane).not.toHaveBeenCalled();
      throw Error('queued status persistence failed; inspect evidence before retrying');
    }) });
    expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, io)).toMatchObject({
      outcome: 'blocked-on-infra', label: expect.stringContaining('queued status persistence failed'),
    });
    expect(io.redTeamStatus).toHaveBeenCalledOnce();
    expect(io.runRedTeam).not.toHaveBeenCalled();
    expect(io.runRedTeamGate).not.toHaveBeenCalled();
    expect(io.releaseLane).toHaveBeenCalledOnce();
    expect(io.unclaim).toHaveBeenCalledOnce();
  });
  it.each(['fresh', 'resume'].flatMap(redTeamMode => ['write', 'readback', 'wrong-pid', 'unreadable-prior'].map(failure => ({ redTeamMode, failure }))))(
    'restores admission evidence after queued $failure failure in $redTeamMode mode without launching a seat', ({ redTeamMode, failure }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-queue-failure-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const prior = redTeamMode === 'resume' ? { status: 'resumed', comment: 'error' } : null;
      try {
        if (prior) recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: prior }, { env });
        const before = read();
        const realIo = createReviewJobIo({ env,
          writeStatus: (input, options) => { recordRedTeamStatus(input, options); if (failure === 'write') throw Error('write EIO'); },
          readStatus: input => {
            const status = readRedTeamStatus(input);
            if (failure === 'unreadable-prior' || (status?.status === 'queued' && failure === 'readback')) throw Error('read EIO');
            return status?.status === 'queued' && failure === 'wrong-pid' ? { ...status, pid: -1 } : status;
          },
        });
        const io = fakeIo({ redTeamStatus: realIo.redTeamStatus });
        expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, io)).toMatchObject({
          outcome: 'blocked-on-infra', label: expect.stringMatching(/inspect|retry/),
        });
        expect(io.runRedTeam).not.toHaveBeenCalled();
        expect(io.runRedTeamGate).not.toHaveBeenCalled();
        expect(read()).toEqual(before);
        expect(io.releaseLane).toHaveBeenCalledOnce();
        expect(io.unclaim).toHaveBeenCalledOnce();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['skipped', 'error', 'disabled', 'not-owed', 'null', 'undefined', 'throw', 'cap', 'quota-hold'].flatMap(failure =>
    ['ran', { status: 'resumed', comment: { status: 'error' } }].map(prior => ({ failure, prior }))))(
    'preserves durable clean result $prior after a resume child returns $failure', ({ failure, prior }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-resume-status-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const status = () => readRedTeamStatus({ repo, pr, head, env });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: prior }, { env });
        const io = fakeIo({ redTeamStatus: createReviewJobIo({ env }).redTeamStatus,
          runRedTeam: vi.fn(() => {
            expect(status()).toMatchObject({ status: 'queued', result: prior, pid: process.pid });
            if (failure === 'throw') throw Error('temporary child failure');
            if (['cap', 'quota-hold'].includes(failure)) return { status: 'skipped', deferredByCap: true, reason: failure };
            return failure === 'null' ? null : failure === 'undefined' ? undefined : { status: failure };
          }),
        });
        expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode: 'resume' }, io).outcome).toBe('red-team-only');
        expect(status()).toMatchObject({ status: 'finished', result: prior });
        const retry = runRedTeamOnSkip({ repo,
          plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
          rawPrs: [{ number: pr, headRefOid: head, comments: [] }],
          readEvidence: () => ({ loopPayload: payload(), recorded: true, completedRecorded: true }), readStatus: status,
          setting: { enabled: true, retryCooldownMin: 30 }, now: () => 1_801_000,
          lastDispatch: new Map([[`${repo}#${pr}@${head}`, 1_000]]), capacity: { lanes: 1 },
          dispatch: () => ({ jobPid: 42 }),
        });
        expect(retry.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'resume' }]);
        for (const hook of ['runLoop', 'runExtraSeats', 'report']) expect(io[hook]).not.toHaveBeenCalled();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it('normal review and recovery use the same exported setup and identical lane arguments', () => {
    const prepareLane = vi.fn(() => ({ head }));
    const args = { pr, repo, lanePath: '/lanes/lane-7' };
    expect(prepareReviewArc(args, { prepareLane })).toEqual({ head });
    for (const redTeamOnly of [false, true]) {
      const io = fakeIo({ prepareLane, runLoop: vi.fn(() => ({ status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete' }) })) });
      runReviewJob({ pr, repo, redTeamOnly }, io);
      expect(io.prepareLane).toBe(prepareLane);
      expect(io.fetchRedTeamHead).toHaveBeenCalledTimes(redTeamOnly ? 1 : 0);
    }
    expect(prepareLane.mock.calls).toEqual([[args], [args], [args]]);
  });
  it('contains a red-team error and persists finished status before the normal gate', () => {
    const io = fakeIo({ runRedTeam: () => { throw Error('child failed'); } });
    expect(runReviewJob({ pr, repo, redTeamOnly: true }, io)).toMatchObject({
      outcome: 'red-team-only', redTeam: { status: 'error', reason: 'child failed' },
    });
    expect(io.redTeamStatus.mock.calls.map(([input]) => [input.status, input.result]))
      .toEqual([['queued', undefined], ['finished', 'error']]);
    expect(io.redTeamStatus.mock.invocationCallOrder[1]).toBeLessThan(io.runRedTeamGate.mock.invocationCallOrder[0]);
  });
  it.each(['ok', 'fetch-error', 'moved-head', 'missing-head', 'oversized-output'])(
    'shared setup fetches refs/pull/<pr>/head pinned to head before any seats (%s)', kind => {
      const calls = [];
      const exec = vi.fn((file, argv, options) => {
        calls.push([file, argv]);
        expect(options.cwd).toEqual(argv.includes('fetch') || argv[1] === 'FETCH_HEAD^{commit}' || (argv[1]?.endsWith('^{tree}') && /iso\.git$/.test(options.cwd)) ? expect.stringMatching(/iso\.git$/) : argv[0] === 'init' ? expect.stringMatching(/review-git-config-/) : '/lanes/lane-7');
        expect(options.timeout).toBeGreaterThan(0);
        expect(options.maxBuffer).toBe(1024 * 1024);
        if (kind === 'oversized-output') throw Object.assign(Error('output exceeded maxBuffer'), { code: 'ENOBUFS' });
        if (file === 'gh') return JSON.stringify({ headRefOid: kind === 'missing-head' ? null : head });
        if (argv[0] === 'config') return '';
        if (argv[0] === 'remote') return `git@github.com:${repo}.git`;
        if (argv.includes('fetch')) {
          if (kind === 'fetch-error') throw Error('not our ref');
          return '';
        }
        if (argv[0] === 'init' || argv[0] === 'update-ref') return '';
        if (argv[0] === 'rev-parse') return kind === 'moved-head' ? 'b'.repeat(40) : head;
        throw Error('unexpected command');
      });
      const prepareLane = createReviewJobIo({ env: {}, exec, spawnPack: () => ({ status: 0, stdout: Buffer.alloc(0) }), readConfig: (file, args) => {
        calls.push([file, args]);
        return { status: 1, stdout: '', stderr: '' };
      } }).prepareLane;
      const io = fakeIo({ prepareLane, runRedTeam: vi.fn(() => {
        calls.push(['red-team']);
        return { status: 'ran' };
      }) });
      const out = runReviewJob({ pr, repo, redTeamOnly: true }, io);
      if (kind === 'ok') {
        expect(calls).toEqual([
          ['gh', ['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid']],
          ['git', ['config', '--includes', '--name-only', '--get-regexp', '^(fetch|transfer|receive)\\.fsck\\.|^fsck\\.']],
          ['git', ['config', '--show-scope', '--list', '--includes', '-z']],
          ['git', ['remote', 'get-url', 'origin']],
          ['git', ['init', '--bare', '--quiet', '--template=', expect.stringMatching(/iso\.git$/)]],
          ['git', ['-c', 'protocol.allow=never', '-c', 'protocol.ssh.allow=always', '-c', 'protocol.ext.allow=never', '-c', 'submodule.recurse=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'fetch.fsckObjects=true', '-c', 'transfer.fsckObjects=true', '-c', 'core.sshCommand=ssh', '-c', 'ssh.variant=ssh', 'fetch', '--no-recurse-submodules', '--no-auto-gc', '--no-auto-maintenance', '--upload-pack=git-upload-pack', '--no-tags', `git@github.com:${repo}.git`, `refs/pull/${pr}/head`]],
          ['git', ['rev-parse', 'FETCH_HEAD^{commit}']],
          ['git', ['rev-parse', `${head}^{tree}`]],
          ['git', ['rev-parse', `${head}^{tree}`]], ['red-team'],
        ]);
        expect(out.redTeam.status).toBe('ran');
        expect(io.readRedTeamOnlyPayload).toHaveBeenCalledWith({ pr, repo, head });
      } else {
        expect(out.outcome).toBe('blocked-on-infra');
        expect(out.label).toMatch(/inspect|retry/);
        for (const hook of ['runLoop', 'runRedTeam', 'runRedTeamGate', 'redTeamStatus']) expect(io[hook]).not.toHaveBeenCalled();
      }
      expect(io.releaseLane).toHaveBeenCalledOnce();
      expect(io.unclaim).toHaveBeenCalledOnce();
    });
  it('another repo scorecard with the same PR and head cannot resume recovery', () => {
    const source = `
      import { speculateRedTeam } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-extra-seats.mjs')).href)};
      const result = await speculateRedTeam({ repo: ${JSON.stringify(repo)}, pr: ${pr},
        read: { diffText: '+code', netBasis: { rev: ${JSON.stringify(head)} } }, resumeOnly: true, env: {} }, {
        now: () => 1000, log: () => {}, readRecords: () => [{ dispatchKind: 'review-seat',
          seat: 'red-team', repo: 'frontier-ui/frontierui', pr: ${pr}, rev: ${JSON.stringify(head)}, status: 'ok' }],
        cliAvailable: () => { throw Error('must refuse before provider selection'); },
      });
      process.stdout.write(JSON.stringify(result));
    `;
    const io = fakeIo({ runRedTeam: vi.fn(() => JSON.parse(execFileSync(process.execPath,
      ['--input-type=module', '-e', source], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '' } }))) });
    expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode: 'resume' }, io).redTeam)
      .toMatchObject({ status: 'skipped', reason: expect.stringContaining('no clean prior red-team row') });
    expect(io.runRedTeam).toHaveBeenCalledOnce();
  });
  it.each(['snapshot', 'reservation', 'quota-hold', 'reservation-error'].flatMap(cap => [true, false].map(redTeamOnly => ({ cap, redTeamOnly }))))(
    'retries after the $cap deferral clears (initial red-team-only=$redTeamOnly)', ({ cap, redTeamOnly }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-cap-retry-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const loopPayload = payload();
      Object.assign(loopPayload, { stopped: 'complete', runId: 'review-pr-cap' });
      Object.assign(loopPayload.findings.read, { diffText: '+export const value = true;', netChangedFiles: ['x.mjs'] });
      const review = { ...loopPayload, op: 'review-pr', input: { repo, pr } };
      writeFileSync(join(dir, 'review-pr-cap.json'), JSON.stringify(review));
      let at = Date.parse('2026-10-23T15:00:00Z');
      let observed = { rows: [], comments: [], modelCalls: 0 };
      const evidence = () => readDrainRedTeamEvidence({ repo, pr, head, env, runsDir: dir,
        list: () => ['review-pr-cap'], read: () => review, readScorecards: () => observed.rows });
      const source = `
        import { readFileSync } from 'node:fs';
        import { runRedTeam, reserveSeatCalls } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../review-extra-seats.mjs')).href)};
        const { input, at, cap, saved, status } = JSON.parse(readFileSync(0, 'utf8'));
        const spent = { dispatchKind: 'review-seat', seat: 'juror', provider: 'codex', status: 'ok',
          callId: 'spent', scoredAt: '2026-10-23T15:00:00Z' };
        const held = { ...spent, status: 'quota-exhausted', quotaResetsAt: '2026-10-23T16:00:00Z' };
        const records = [...(cap === 'snapshot' ? [spent] : cap === 'quota-hold' ? [held] : []), ...saved.rows];
        const ledger = { version: 1, reservations: [{ callId: 'spent', provider: 'codex', at: spent.scoredAt }] };
        const result = await runRedTeam({ ...input, env: { WE_REVIEW_SEAT_CAP_CODEX: cap === 'quota-hold' ? '100' : '1' } }, {
          now: () => at, log: () => {}, readRecords: () => records,
          readRedTeamStatus: () => status,
          readRecoveryComments: () => saved.comments,
          cliAvailable: provider => provider === 'codex',
          reserveCalls: options => {
            if (cap === 'reservation-error' && at < Date.parse('2026-10-24T15:00:00Z')) throw Error('reservation EIO');
            return reserveSeatCalls({ ...options, records, ledger, newId: () => 'retry-call' });
          },
          makeScratch: () => '/fixture', removeScratch: () => {}, writeFile: () => {}, readHeadMessage: () => '',
          runSeat: async () => { saved.modelCalls++; return { report: { exitCode: 0,
            lastMessage: JSON.stringify({ lenses: { 'red-team': { verdict: 'accept', findings: [] } } }) } }; },
          runRecheck: () => { throw Error('empty findings need no recheck'); },
          append: row => saved.rows.push(row), logTrial: () => {},
          listComments: () => saved.comments,
          postComment: ({ body }) => saved.comments.push({ body, author: { login: 'web-everything' } }),
        });
        process.stdout.write(JSON.stringify({ ...saved, result }));
      `;
      const admissionIo = createReviewJobIo({ env, readEvidence: evidence });
      const io = fakeIo({
        readRedTeamOnlyPayload: () => ({ head, loopPayload }),
        redTeamStatus: vi.fn(admissionIo.redTeamStatus),
        clearRedTeamQueued: vi.fn(admissionIo.clearRedTeamQueued),
        runLoop: () => ({ status: 0, stdout: JSON.stringify(loopPayload), stderr: '' }),
        runRedTeam: input => {
          expect(read()).toMatchObject({ status: 'queued', result: null });
          observed = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], {
            input: JSON.stringify({ input, at, cap, saved: observed, status: read() }), encoding: 'utf8',
            timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '' },
          }));
          return observed.result;
        },
      });
      const history = new Map();
      let job;
      const recover = () => runRedTeamOnSkip({ repo,
        plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, comments: observed.comments }],
        readEvidence: evidence, readStatus: read,
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: history, now: () => at,
        capacity: { lanes: 1 }, dispatch: options => { job = runReviewJob(options, io); return { jobPid: 42 }; },
      });
      try {
        if (redTeamOnly) expect(recover().dispatched).toHaveLength(1);
        else job = runReviewJob({ repo, pr }, io);
        const reason = cap === 'quota-hold' ? 'quota' : cap === 'reservation-error' ? 'no call launched' : 'daily-cap:';
        expect(job.redTeam).toMatchObject({ status: 'skipped', deferredByCap: true, reason: expect.stringContaining(reason) });
        expect(observed.modelCalls).toBe(0);
        expect(observed.rows).toEqual([]);
        expect(observed.comments).toEqual([]);
        expect(read()).toBeNull();
        expect(io.clearRedTeamQueued).toHaveBeenCalledOnce();
        expect(io.clearRedTeamQueued).toHaveBeenCalledWith({ repo, pr, head });
        expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued']);
        expect(evidence()).toMatchObject({ scheduled: true, recorded: false, inFlight: false });
        expect(io.runRedTeamGate).toHaveBeenCalledOnce();
        expect(io.runRedTeamGate).toHaveBeenCalledWith({ repo, pr });
        expect(job.redTeamGate).toEqual({ status: 'ok', outcome: 'advisory' });
        if (redTeamOnly) expect(recover().rows[0].why).toBe('retry cooldown active');
        at += cap === 'quota-hold' ? 60 * 60_000 + 1 : 24 * 60 * 60_000;
        expect(recover().dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
        expect(job.redTeam).toMatchObject({ status: 'ran', comment: 'posted' });
        expect(observed.modelCalls).toBe(1);
        expect(read()).toMatchObject({ status: 'finished', result: 'ran' });
        expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'queued', 'finished']);
        expect(redTeamForHead(observed.comments, pr, head)).toMatchObject({ pr, rev: head });
        expect(io.runRedTeamGate).toHaveBeenCalledTimes(2);
        expect(recover().dispatched).toEqual([]);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['fresh', 'resume'].flatMap(redTeamMode => ['clean', 'degraded', 'read-error'].map(gateCase => ({ redTeamMode, gateCase }))))(
    '$redTeamMode recovery preserves acceptance, review:human and completion through the real gate ($gateCase)', ({ redTeamMode, gateCase }) => {
      // The job invokes the asynchronous gate in a synchronous child in production.
      // Keep that boundary, replacing only the gate's external IO and label provider.
      const operationsUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../')).href;
      const source = `
        import { applyRedTeamGate } from ${JSON.stringify(`${operationsUrl}red-team-gate-apply.mjs`)};
        import { renderRedTeamComment } from ${JSON.stringify(`${operationsUrl}review-extra-seats.mjs`)};
        import { syncRedTeamStatusLabels } from ${JSON.stringify(new URL('../lib/red-team-status-labels.mjs', operationsUrl).href)};
        const { repo, pr, head, gateCase } = JSON.parse(process.argv[1]);
        const labels = new Set(['review:accepted', 'review:human', 'red-team:pending']);
        const mutations = [], effects = [];
        const comments = [{ author: { login: 'web-everything' }, body: renderRedTeamComment({
          pr, rev: head, provider: 'codex', model: 'fixture', foldedVerdict: 'accept', recheckStatus: 'ok',
          findings: gateCase === 'degraded' ? [{ summary: 'follow-up', category: 'edge-case',
            impactIfUnfixed: 'degraded', confirmedByRecheck: true, file: 'scripts/example.mjs', line: 1 }] : [],
        }) }];
        const live = () => ({ headRefOid: head, labels: [...labels], comments });
        const provider = {
          readPrState: live, readComments: () => comments, ensureLabel: () => {},
          setLabels: (_repo, _pr, change) => {
            mutations.push(change);
            for (const name of change.remove) labels.delete(name);
            if (change.add) labels.add(change.add);
          },
        };
        const result = await applyRedTeamGate({ repo, pr }, {
          readPr: () => { if (gateCase === 'read-error') throw Error('fixture read error'); return live(); },
          readGrantScope: () => null,
          readSetting: () => ({ value: { broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' } }),
          readHead: () => head, readRound: () => 1,
          sendBack: () => { effects.push('sendBack'); return { ok: true }; },
          appendSendBackEvent: () => effects.push('verdict'),
          dequeueSentBack: () => effects.push('dequeue'),
          fileCard: () => { effects.push('card'); return { ok: true, session: 'fixture-card' }; },
          postComment: ({ body }) => comments.push({ author: { login: 'web-everything' }, body }),
          log: () => {},
          syncStatusLabels: input => syncRedTeamStatusLabels({ ...input, provider,
            env: { WE_RED_TEAM_STATUS_LABELS: '1' }, standingRuling: null }),
        });
        process.stdout.write(JSON.stringify({ result, labels: [...labels], mutations, effects }));
      `;
      const completion = { status: 'done', outcome: 'parked', verdict: 'accept' };
      const before = { ...completion };
      let gate;
      const io = fakeIo({
        readPrevCompletion: () => completion,
        report: vi.fn(flags => Object.assign(completion, flags)),
        runRedTeamGate: vi.fn(() => {
          gate = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source,
            JSON.stringify({ repo, pr, head, gateCase })], {
            encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, env: { PATH: '' },
          }));
          return gate.result;
        }),
      });
      const out = runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, io);
      expect(out.outcome).toBe('red-team-only');
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
      expect(io.runRedTeamGate).toHaveBeenCalledWith({ pr, repo });
      expect(out.redTeamGate.status).toBe(gateCase === 'clean' ? 'advisory-only' : gateCase === 'degraded' ? 'applied' : 'error');
      expect(gate.labels).toEqual(expect.arrayContaining(['review:accepted', 'review:human']));
      expect(gate.mutations.flatMap(({ remove }) => remove)).not.toContain('review:human');
      expect(gate.mutations.flatMap(({ add, remove }) => [add, ...remove]).filter(name => name?.startsWith('review:'))).toEqual([]);
      expect(gate.effects).toEqual(gateCase === 'degraded' ? ['card'] : []);
      if (gateCase !== 'read-error') expect(gate.mutations).toEqual([{ add: 'red-team:clear', remove: ['red-team:pending'] }]);
      expect(completion).toEqual(before);
      for (const hook of ['report', 'runLoop', 'runExtraSeats', 'restampVerdict']) expect(io[hook]).not.toHaveBeenCalled();
      // These are live-job lease operations, not review completion writes.
      expect(io.updateRecord).toHaveBeenCalledOnce();
      expect(io.updateRecord.mock.calls[0][0]).not.toHaveProperty('outcome');
      expect(io.unclaim).toHaveBeenCalledOnce();
      expect(io.unclaim).toHaveBeenCalledWith(`review-${pr}`, process.pid);
    });
  it.each([null, {}, { inFlight: true }, { inFlight: false, queued: true }])(
    'does not recover a queued resume on live or unknown liveness %j', evidence => {
      const status = { status: 'queued', result: 'ran', pid: 42 };
      expect(executionPrior({ repo, pr, head }, {
        readStatus: () => status, readEvidence: () => evidence,
      })).toBe(status);
    });
  it('fails closed when queued resume liveness is unreadable', () => {
    expect(() => executionPrior({ repo, pr, head }, {
      readStatus: () => ({ status: 'queued', result: 'ran', pid: 42 }),
      readEvidence: () => { throw Error('unreadable'); },
    })).toThrow('unreadable');
  });
  it.each(['mismatched', 'missing', 'not-owed', 'head-drift'])('refuses %s evidence without running any seats', kind => {
    const loopPayload = payload();
    if (['mismatched', 'head-drift'].includes(kind)) loopPayload.findings.read.netBasis.rev = 'b'.repeat(40);
    if (kind === 'not-owed') loopPayload.verdict.verdict = 'changes';
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head: kind === 'head-drift' ? 'b'.repeat(40) : head,
      loopPayload: kind === 'missing' ? null : loopPayload }) });
    const out = runReviewJob({ pr, repo, redTeamOnly: true }, io);
    expect(out.outcome).toBe('red-team-not-owed'); expect(out.reason).toBeTruthy();
    for (const hook of ['fetchRedTeamHead', 'runLoop', 'runExtraSeats', 'runRedTeam', 'runRedTeamGate', 'redTeamStatus', 'report']) expect(io[hook]).not.toHaveBeenCalled();
    expect(io.releaseLane).toHaveBeenCalledOnce(); expect(io.unclaim).toHaveBeenCalledOnce();
  });
  it('fails closed on unreadable stored evidence and releases its lane', () => {
    const io = fakeIo({ readRedTeamOnlyPayload: () => { throw Error('unreadable'); } });
    expect(runReviewJob({ pr, repo, redTeamOnly: true }, io).outcome).toBe('blocked-on-infra');
    expect(io.runRedTeam).not.toHaveBeenCalled(); expect(io.report).not.toHaveBeenCalled();
    expect(io.releaseLane).toHaveBeenCalledOnce();
  });
  it('still refuses a live job before acquiring a lane', () => {
    const io = fakeIo({ claim: () => ({ ok: false, heldBy: 99 }) });
    expect(runReviewJob({ pr, repo, redTeamOnly: true }, io).outcome).toBe('refused-live-job');
    expect(io.acquireLane).not.toHaveBeenCalled(); expect(io.runRedTeam).not.toHaveBeenCalled();
  });
});

describe('accepted head-move full review dispatch', () => {
  it('plain recovery dispatch spawns an ordinary job and runs its full loop plus red team', () => {
    const dir = mkdtempSync(join(tmpdir(), 'accepted-head-review-'));
    const io = fakeIo({ runLoop: vi.fn(() => ({ status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete' }) })) });
    const spawnJob = vi.fn(() => {
      runReviewJob({ pr, repo }, io);
      return 4242;
    });
    try {
      const old = 'b'.repeat(40);
      const result = runRedTeamOnSkip({ repo,
        plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, labels: ['review:accepted'], reviews: [], comments: [
          { body: `✅ review — accepted\n<!-- reviewed-sha: ${old} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
          { body: `${redTeamMarker(pr, old)}\nRed team not required on this head: card-only diff`, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
        ] }],
        readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }), readStatus: () => null,
        // This fixture covers ordinary full review; merge-only carry has its own witness fixtures.
        mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'on', source: 'fixture' },
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
        capacity: { lanes: 1, budget: { left: 1 } },
        dispatch: options => dispatchReviewJob({ ...options, ...headFixture(), root: '/daemon', dir,
          checkStaleness: () => ({ fresh: true, behind: 0 }), readCompletion: () => null,
          resolveSettingsEnv: () => ({}), ciGate: () => ({ allowed: true }), spawnJob }),
      });
      expect(result.rows[0].action).toBe('review');
      expect(spawnJob).toHaveBeenCalledTimes(1);
      expect(spawnJob.mock.calls[0][0].argv).not.toEqual(expect.arrayContaining([expect.stringContaining('--red-team-only')]));
      expect(spawnJob.mock.calls[0][0].argv).not.toContain('--carry-only');
      expect(io.runLoop).toHaveBeenCalledTimes(1);
      expect(io.runRedTeam).toHaveBeenCalledTimes(1);
      expect(io.readRedTeamOnlyPayload).not.toHaveBeenCalled();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('red-team-only dispatch', () => {
  function withDispatch(run) {
    const dir = mkdtempSync(join(tmpdir(), 'review-red-team-only-'));
    const options = { ...headFixture(), pr, repo, redTeamOnly: true, root: '/daemon', dir,
      checkStaleness: () => ({ fresh: true, behind: 0 }), readCompletion: () => null,
      resolveSettingsEnv: () => ({}), ciGate: vi.fn(() => ({ allowed: false })), spawnJob: vi.fn(() => 4242) };
    try { run(options); } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  it.each(['fresh', 'resume'])('passes --red-team-only=%s and preferred lane, skipping CI admission', redTeamMode => withDispatch(options => {
    const out = dispatchReviewJob({ ...options, redTeamMode, preferLane: 7 });
    expect(out.jobPid).toBe(4242); expect(options.ciGate).not.toHaveBeenCalled();
    expect(options.spawnJob.mock.calls[0][0].argv).toEqual(expect.arrayContaining(['run', `--pr=${pr}`, `--repo=${repo}`, `--red-team-only=${redTeamMode}`, '--prefer-lane=7', `--expected-head=${head}`]));
  }));
  it('still skips live-job with the same slug and record', () => withDispatch(options => {
    writeJobRecord({ slug: `review-${pr}`, pr, repo, pid: 99, cwd: '/daemon', startedAt: new Date().toISOString() }, options.dir);
    expect(dispatchReviewJob({ ...options, isAlive: () => true }).skipped).toBe('live-job');
    expect(options.spawnJob).not.toHaveBeenCalled(); expect(options.ciGate).not.toHaveBeenCalled();
  }));
  it('retains lane cool-off', () => withDispatch(options => {
    expect(dispatchReviewJob({ ...options, now: 1_000_000,
      readCompletion: () => ({ status: 'done', outcome: 'blocked-on-infra', label: 'lane-deferrals:5', updatedAt: new Date(999_000).toISOString() }) }).skipped).toBe('lane-cooloff');
    expect(options.spawnJob).not.toHaveBeenCalled();
  }));
});


describe('red-team child resume enforcement', () => {
  it.each([
    [undefined, []],
    ['fresh', ['--red-team-mode=fresh']],
    ['resume', ['--resume-only', '--red-team-mode=resume']],
  ])('builds exact child argv for %s mode', (redTeamMode, modeArgs) => {
    const loopFile = `review-${pr}.red-team.loop.json`;
    expect(redTeamRunnerArgs({ pr, repo, lanePath: '/lanes/lane-7', loopFile, redTeamMode })).toEqual([
      'scripts/operations/review-extra-seats.mjs', 'red-team', `--pr=${pr}`, `--repo=${repo}`,
      '--lane=/lanes/lane-7', `--loop-json=${loopFile}`, ...modeArgs,
    ]);
  });
  it.each(['fresh', 'resume'])('carries the exact pre-queue %s evidence to the shared child argv', redTeamMode => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-mode-plumbing-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const result = { status: 'ran', comment: { status: 'error' } };
    try {
      if (redTeamMode === 'resume') recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result }, { env });
      const prior = readRedTeamStatus({ repo, pr, head, env });
      const real = createReviewJobIo({ env, readEvidence: () => ({ inFlight: false }) });
      const io = fakeIo({ redTeamStatus: real.redTeamStatus });
      expect(runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, io).redTeam.status).toBe('ran');
      expect(io.runRedTeam).toHaveBeenCalledOnce();
      const input = io.runRedTeam.mock.calls[0][0];
      const queued = input.redTeamAdmission.queued;
      expect(queued).toMatchObject({ repo, pr, head, status: 'queued', pid: process.pid, admissionId: expect.any(String) });
      const admission = { schema: 1, pid: process.pid, queued, prior: prior == null ? null : { repo, pr, head, status: 'finished', result } };
      expect(input).toEqual({ pr, repo, lanePath: '/lanes/lane-7', loopPayload: payload(), slug: `review-${pr}`,
        redTeamMode, redTeamAdmission: admission });
      expect(redTeamRunnerArgs({ ...input, loopFile: 'loop.json' })).toEqual([
        'scripts/operations/review-extra-seats.mjs', 'red-team', `--pr=${pr}`, `--repo=${repo}`,
        '--lane=/lanes/lane-7', '--loop-json=loop.json', ...(redTeamMode === 'resume' ? ['--resume-only'] : []),
        `--red-team-mode=${redTeamMode}`, `--red-team-admission=${JSON.stringify(admission)}`,
      ]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['fresh', 'resume'])('forwards %s mode to the red-team-only job hook', redTeamMode => {
    const io = fakeIo({
      runRedTeam: vi.fn(() => ({ status: 'skipped' })) });
    const out = runReviewJob({ pr, repo, redTeamOnly: true, redTeamMode }, io);
    expect(out.outcome).toBe('red-team-only');
    expect(io.runRedTeam).toHaveBeenCalledOnce();
    expect(io.runRedTeam).toHaveBeenCalledWith({ pr, repo, lanePath: '/lanes/lane-7',
      loopPayload: payload(), slug: `review-${pr}`, redTeamMode });
    expect(io.runRedTeam).toHaveReturnedWith({ status: 'skipped' });
    expect(out.redTeam).toMatchObject({ status: 'skipped' });
    expect(io.redTeamStatus.mock.calls.map(([input]) => input.status)).toEqual(['queued', 'finished']);
    for (const hook of ['runLoop', 'runExtraSeats', 'startSpeculativeRedTeam', 'report', 'restampVerdict']) expect(io[hook]).not.toHaveBeenCalled();
  });
});


describe('PR 5890 persisted review-pr recovery rows', () => {
  it('fresh admission drops bare resumed provenance and reaches normal red-team dispatch', () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-pr-bare-resumed-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const loopPayload = { ...payload(), op: 'review-pr' };
    Object.assign(loopPayload.findings.read, { diffText: '+code', netChangedFiles: ['scripts/example.mjs'] });
    const status = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env });
    let observed;
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }),
      redTeamStatus: production.redTeamStatus,
      runRedTeam: input => {
        observed = runSharedRecovery(input, { status: status(), records: [] });
        return observed.result;
      },
    });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'resumed' }, { env });
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
      // The provider sentinel proves admission reached the normal dispatch path;
      // no actual provider or paid call is available in this fixture.
      expect(out.redTeam).toMatchObject({ status: 'error', reason: 'unexpected provider' });
      expect(observed.calls).toEqual({ provider: 1, reserve: 0, model: 0, recheck: 0 });
      expect(io.runRedTeamGate).toHaveBeenCalledOnce();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});


describe('moved card-only skip settlement', () => {
  // Lifecycle fixtures use a successful check transport; drain-red-team-evidence.test.mjs
  // exercises the real status writer's publication, read failures and holds together.
  function publishCarryStatus(value, options) {
    recordRedTeamStatus(value, { env: options.env });
    const headSha = value.loopPayload.findings.read.netBasis.rev;
    const posted = options.postCheckRun({ ...value, headSha,
      env: { ...options.env, WE_RED_TEAM_CHECK_LOCK_DIR: join(dirname(options.env.WE_SHARED_RUNS_DIR), 'check-locks') },
      gh: () => '', payload: redTeamCheckRunPayload({ ...value, headSha, hold: null }) });
    return { published: posted.ok === true };
  }

  it('production carry adapter retries a lost comment reply through paged marker reads without repeating effects', () => {
    const dir = mkdtempSync(join(tmpdir(), 'carry-adapter-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
    const fromSha = 'b'.repeat(40), comments = [], labels = ['red-team:pending'];
    const old = { verdict: { verdict: 'changes' }, findings: { read: {
      netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    const carried = { ...old, carriedFrom: fromSha, verdict: null,
      findings: { read: { ...old.findings.read, netBasis: { rev: head } } } };
    const exec = vi.fn((file, args, options) => {
      if (file === 'git') {
        expect(options.cwd).toBe('/lanes/lane-7');
        if (args[0] === 'merge-base') return '';
        if (args[0] === 'rev-list') return `${head} ${fromSha}`;
        if (args[0] === 'diff-tree') return 'backlog/123-card.md\0';
        throw Error('not numbering');
      }
      expect(file).toBe('gh');
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: head, labels });
      if (args[0] === 'api' && args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } } });
      if (args[0] === 'api' && args[1].startsWith(`repos/${repo}/pulls/${pr}/reviews`)) return '[]';
      if (args[0] === 'api') return comments.map(comment => [
        comment.body.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t'),
        '2026-10-26T00:00:00Z', comment.author.login, comment.id, '',
      ].join('\t')).join('\n');
      if (args[0] === 'label') return '';
      if (args[1] === 'edit') { labels.splice(0, labels.length, 'red-team:clear'); return ''; }
      if (args[1] === 'comment') {
        expect(args).toContain('--body-file');
        comments.push({ id: 'IC_carry', body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
        throw Error('lost comment reply');
      }
      throw Error(`unexpected command ${file}`);
    });
    try {
      writeRun({ ...newRunRecord({ id: 'review-pr-adapter', op: 'review-pr', input: { repo, pr } }), ...old }, env.WE_SHARED_RUNS_DIR);
      recordRedTeamStatus({ repo, pr, loopPayload: old, status: 'finished', result: 'skipped' }, { env });
      const io = createReviewJobIo({ root: dir, env, exec, writeStatus: publishCarryStatus,
        readEvidence: key => readDrainRedTeamEvidence({ ...key, runsDir: env.WE_SHARED_RUNS_DIR, readScorecards: () => [] }) });
      const input = { repo, pr, head, readHead: head, redTeam: { status: 'skipped', policy: 'card-only' },
        carry: { loopPayload: carried, lanePath: '/lanes/lane-7' } };
      expect(io.settleRedTeamSkip(input).outcome).toBe('non-policy');
      expect(readRedTeamCarry({ repo, pr, head, env }).step).toBe('label');
      expect(io.settleRedTeamSkip(input).outcome).toBe('policy-clear');
      expect(io.settleRedTeamSkip(input).outcome).toBe('already');
      expect(readRedTeamCarry({ repo, pr, head, env }).step).toBe('done');
      expect(exec.mock.calls.filter(([file, args]) => file === 'gh' && args[1] === 'edit')).toHaveLength(1);
      expect(exec.mock.calls.filter(([file, args]) => file === 'gh' && args[1] === 'comment')).toHaveLength(1);
      expect(readRedTeamStatus({ repo, pr, head, env }).loopPayload.verdict).toBeNull();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['after-intent', 'after-label', 'after-comment', 'before-done',
    'lost-intent-reply', 'lost-label-reply', 'lost-comment-reply'].flatMap(boundary =>
    ['accept', 'changes'].map(verdict => ({ boundary, verdict }))))(
    'job and planner resume a $verdict carry after $boundary without a model', ({ boundary, verdict }) => {
      const dir = mkdtempSync(join(tmpdir(), 'carry-job-crash-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
      const fromSha = 'b'.repeat(40), comments = [], labels = [];
      const loopPayload = { verdict: { verdict }, findings: { read: {
        netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
      } } };
      const evidence = key => readDrainRedTeamEvidence({ ...key, env, runsDir: env.WE_SHARED_RUNS_DIR, readScorecards: () => [] });
      let crash = true;
      const checkpoint = step => { if (crash && step === boundary) throw Error('crash'); };
      const writeStatus = vi.fn((value, options) => {
        const publication = publishCarryStatus(value, options);
        checkpoint('lost-intent-reply');
        return publication;
      });
      const applyLabel = vi.fn(() => {
        labels.push('red-team:clear');
        checkpoint('lost-label-reply');
      });
      const postResult = vi.fn(({ body }) => {
        comments.push({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
        checkpoint('lost-comment-reply');
      });
      const carryIo = () => createRedTeamCarryIo({ env, readEvidence: evidence, readReviews: () => [],
        readLive: () => ({ headRefOid: head, labels }), readComments: () => comments,
        proveMove: () => ({ ok: true }), writeStatus, applyLabel, postResult, checkpoint,
      });
      const io = fakeIo({ readRedTeamOnlyPayload: key => ({ ...evidence(key), head }),
        redTeamSkipCardOnlySetting: () => true, proveCardOnlyHeadMove: () => ({ ok: true }),
        settleRedTeamSkip: input => settleRedTeamSkip({ ...input, io: {
          env, carry: carryIo(), publishNeedsYou: vi.fn(),
        } }),
      });
      try {
        writeRun({ ...newRunRecord({ id: 'review-pr-carry-crash', op: 'review-pr', input: { repo, pr } }), ...loopPayload }, env.WE_SHARED_RUNS_DIR);
        recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'skipped' }, { env });
        expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).redTeam.outcome).toBe('non-policy');
        expect(readRedTeamCarry({ repo, pr, head, env }).step).not.toBe('done');
        expect(planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
          rawPrs: [{ number: pr, headRefOid: head, comments }], readEvidence: evidence,
          readStatus: key => readRedTeamStatus({ ...key, env }), proveMove: () => ({ ok: true }),
          readCarry: key => readRedTeamCarry({ ...key, env }),
          setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map(), now: 1000,
        })[0]).toMatchObject({ action: 'dispatch', mode: 'fresh' });
        crash = false;
        expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).redTeam.outcome).toBe('policy-clear');
        expect(readRedTeamCarry({ repo, pr, head, env }).step).toBe('done');
        expect(readRedTeamStatus({ repo, pr, head, env }).loopPayload.verdict).toBeNull();
        expect(writeStatus).toHaveBeenCalledTimes(['after-intent', 'before-done', 'lost-intent-reply'].includes(boundary) ? 2 : 1);
        expect(applyLabel).toHaveBeenCalledTimes(1);
        expect(postResult).toHaveBeenCalledTimes(1);
        expect(labels).toEqual(['red-team:clear']);
        expect(comments).toHaveLength(1);
        expect(io.redTeamStatus).not.toHaveBeenCalled();
        expect(io.runRedTeam).not.toHaveBeenCalled();
        expect(io.runLoop).not.toHaveBeenCalled();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['card-only', 'numbering-only', 'settlement retry'].flatMap(kind =>
    ['changes', 'accept'].flatMap(verdict => ['before execution', 'during fetch'].map(policyChange => ({ kind, verdict, policyChange }))))) (
    'live policy off $policyChange refuses $kind recovery of $verdict without settlement or a comment', ({ kind, verdict, policyChange }) => {
      const fromSha = 'b'.repeat(40), comments = [];
      const env = { WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
      const production = createReviewJobIo({ env });
      const readHead = kind === 'settlement retry' ? head : fromSha;
      const loopPayload = { verdict: { verdict }, findings: { read: {
        netBasis: { rev: readHead }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
      } }, ...(kind === 'settlement retry' ? { carriedFrom: fromSha, verdict: null } : {}) };
      const evidence = { head, loopPayload, recorded: false, seatRecorded: false,
        status: { head: readHead, status: 'finished', result: 'skipped', skipCardOnly: true, loopPayload } };
      const io = fakeIo({ readRedTeamOnlyPayload: () => evidence,
        redTeamSkipCardOnlySetting: production.redTeamSkipCardOnlySetting,
        proveCardOnlyHeadMove: () => ({ ok: true, kind }),
        fetchRedTeamHead: () => { env.WE_RED_TEAM_SKIP_CARD_ONLY = '0'; return { head }; },
        settleRedTeamSkip: vi.fn(() => comments.push('unexpected policy comment')) });
      // Resolve at execution, not when the IO is created or when the old skip was written.
      if (policyChange === 'before execution') env.WE_RED_TEAM_SKIP_CARD_ONLY = '0';
      expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io).outcome).toBe('red-team-not-owed');
      expect(io.settleRedTeamSkip).not.toHaveBeenCalled();
      expect(io.redTeamStatus).not.toHaveBeenCalled();
      expect(io.runRedTeam).not.toHaveBeenCalled();
      expect(comments).toEqual([]);
    });
  it.each(['missing', 'throwing', 'unknown'])('refuses %s live policy evidence before admission', kind => {
    const fromSha = 'b'.repeat(40);
    const loopPayload = { verdict: null, carriedFrom: fromSha, findings: { read: {
      netBasis: { rev: head }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload, recorded: false, seatRecorded: false,
      status: { head, status: 'finished', result: 'skipped', skipCardOnly: true, loopPayload } }),
      redTeamSkipCardOnlySetting: kind === 'missing' ? undefined : () => {
        if (kind === 'throwing') throw Error('policy unreadable');
        return undefined;
      }, settleRedTeamSkip: vi.fn() });
    expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).outcome).toBe('red-team-not-owed');
    expect(io.redTeamStatus).not.toHaveBeenCalled();
    expect(io.settleRedTeamSkip).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });
  it.each(['fresh', 'resume'])('a carried accepting payload cannot fall through to a model in %s mode', redTeamMode => {
    const loopPayload = { ...payload(), carriedFrom: 'b'.repeat(40) };
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }), settleRedTeamSkip: vi.fn() });
    expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode }, io).outcome).toBe('red-team-not-owed');
    expect(io.redTeamStatus).not.toHaveBeenCalled();
    expect(io.settleRedTeamSkip).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });
  it.each([
    ['missing status', evidence => { evidence.status = null; }],
    ['wrong status head', evidence => { evidence.status.head = 'b'.repeat(40); }],
    ['wrong read head', evidence => { evidence.loopPayload.findings.read.netBasis.rev = 'b'.repeat(40); }],
    ['non-card paths', evidence => { evidence.loopPayload.findings.read.netChangedFiles = ['scripts/code.mjs']; }],
    ['code rename source', evidence => { evidence.loopPayload.findings.read.netRenameSources = ['scripts/code.mjs']; }],
    ['missing diff', evidence => { evidence.loopPayload.findings.read.diffText = ''; }],
    ['policy absent', evidence => { evidence.status.result = { status: 'skipped' }; }],
    ['policy disabled', evidence => { evidence.status.skipCardOnly = false; }],
    ['unfinished', evidence => { evidence.status.status = 'queued'; }],
    ['recorded result', evidence => { evidence.recorded = true; }],
    ['recorded seat', evidence => { evidence.seatRecorded = true; }],
    ['unknown seats', evidence => { delete evidence.seatRecorded; }],
    ['in flight', evidence => { evidence.inFlight = true; }],
    ['queued', evidence => { evidence.queued = true; }],
  ])('non-accept settlement retry fails closed for %s in planner and job', (_name, mutate) => {
    const loopPayload = { verdict: { verdict: 'changes' }, findings: { read: {
      netBasis: { rev: head }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    const evidence = { head, loopPayload, recorded: false, seatRecorded: false,
      status: { head, status: 'finished', result: { status: 'skipped', policy: 'card-only' },
        skipCardOnly: true, loopPayload } };
    mutate(evidence);
    expect(planRedTeamOnSkip({ repo,
      refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
      rawPrs: [{ number: pr, headRefOid: head, comments: [] }],
      readEvidence: () => evidence, readStatus: () => evidence.status,
      setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
    })[0].action).toBe('skip');
    const io = fakeIo({ readRedTeamOnlyPayload: () => evidence, settleRedTeamSkip: vi.fn() });
    expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io).outcome).toBe('red-team-not-owed');
    expect(io.settleRedTeamSkip).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });
  it('production readRedTeamOnlyPayload preserves historical status, recorded and seatRecorded evidence with the live head', () => {
    const root = mkdtempSync(join(tmpdir(), 'moved-card-io-read-'));
    const env = { WE_SHARED_RUNS_DIR: join(root, 'runs'), CONVEYOR_STATE_ROOT: root,
      WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
    const fromSha = 'b'.repeat(40);
    const loopPayload = { verdict: { verdict: 'changes' }, findings: { read: {
      netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    try {
      vi.stubEnv('WE_SHARED_RUNS_DIR', env.WE_SHARED_RUNS_DIR);
      vi.stubEnv('OPERATION_RUNS_DIR', env.WE_SHARED_RUNS_DIR);
      writeRun({ ...newRunRecord({ id: 'review-pr-moved-card', op: 'review-pr', input: { repo, pr } }),
        ...loopPayload }, env.WE_SHARED_RUNS_DIR);
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'skipped' }, { env });
      const io = createReviewJobIo({ root, env, exec: () => { throw Error('payload read must not execute commands'); } });
      expect(io.readRedTeamOnlyPayload({ repo, pr, head })).toMatchObject({ head, loopPayload,
        recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false,
        status: { head: fromSha, status: 'finished', result: 'skipped', skipCardOnly: true } });
    } finally { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
  });
  it('production proveCardOnlyHeadMove reads every Git object in the review lane with hardened Git env, never the daemon root', () => {
    const root = mkdtempSync(join(tmpdir(), 'moved-card-io-proof-')), fromSha = 'b'.repeat(40);
    const lanePath = join(root, 'lane');
    const exec = vi.fn((file, args, options) => {
      expect(file).toBe('git');
      expect(options.cwd).toBe(lanePath);
      expect(options.env.GIT_NO_LAZY_FETCH).toBe('1');
      // A lane info/grafts or commit-graph file must not forge the parents this proof walks (PR #7012 self-review).
      expect(options.env.GIT_GRAFT_FILE).toBe('/dev/null');
      expect(options.env.GIT_NO_REPLACE_OBJECTS).toBe('1');
      const pins = Number(options.env.GIT_CONFIG_COUNT);
      expect(Array.from({ length: pins }, (_, i) => options.env[`GIT_CONFIG_KEY_${i}`])).toContain('core.commitGraph');
      if (args[0] === 'merge-base') return '';
      if (args[0] === 'rev-list') return `${head} ${fromSha}`;
      if (args[0] === 'diff-tree') return 'backlog/123-card.md\0';
      throw Error('not numbering');
    });
    try {
      const io = createReviewJobIo({ root, env: { WE_SHARED_RUNS_DIR: join(root, 'runs') }, exec });
      expect(io.proveCardOnlyHeadMove({ fromSha, toSha: head, lanePath })).toMatchObject({ ok: true, kind: 'card-only' });
      expect(exec).toHaveBeenCalledWith('git', expect.arrayContaining(['diff-tree', '--no-renames', head]),
        expect.objectContaining({ cwd: lanePath, timeout: 10_000, maxBuffer: 1024 * 1024 }));
      exec.mockClear();
      for (const missing of [undefined, '', null]) {
        expect(io.proveCardOnlyHeadMove({ fromSha, toSha: head, lanePath: missing })).toEqual({ ok: false });
      }
      expect(exec).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('production proveCardOnlyHeadMove proves a real numbering move that rewrites a doc reference with its default reader', () => {
    const root = mkdtempSync(join(tmpdir(), 'moved-card-io-numbering-'));
    const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    const commit = message => { git(['add', '-A']); git(['commit', '-q', '-m', message]); return git(['rev-parse', 'HEAD']); };
    try {
      git(['init', '-q', '-b', 'main']);
      git(['config', 'user.email', 'test@example.com']);
      git(['config', 'user.name', 'Moved Card Test']);
      write('backlog/xabcdef-card.md', '---\nkind: story\n---\nbody\n');
      write('docs/agent/testing.md', 'See xabcdef.\n');
      const fromSha = commit('card');
      git(['update-ref', 'refs/remotes/origin/main', fromSha]);
      git(['mv', 'backlog/xabcdef-card.md', 'backlog/7001-card.md']);
      write('backlog/7001-card.md', '---\nbornAs: xabcdef\nkind: story\n---\nbody\n');
      write('docs/agent/testing.md', 'See 7001.\n');
      const toSha = commit('drain: JIT-number xabcdef→#7001 at land (#2288)');
      // The planner's reader proves it; the job's default reader must reach the same verdict.
      expect(proveCardOnlyHeadMove({ exec: execFileSync, cwd: root, fromSha, toSha })).toMatchObject({ ok: true, commits: [toSha] });
      // The daemon root is a different (non-repo) directory: the proof must read the lane, where the head was fetched.
      const daemonRoot = mkdtempSync(join(tmpdir(), 'moved-card-io-daemon-'));
      try {
        const io = createReviewJobIo({ root: daemonRoot, env: { ...process.env, WE_SHARED_RUNS_DIR: join(daemonRoot, 'runs') } });
        expect(io.proveCardOnlyHeadMove({ fromSha, toSha, lanePath: root })).toMatchObject({ ok: true, commits: [toSha] });
      } finally { rmSync(daemonRoot, { recursive: true, force: true }); }
      expect(Buffer.isBuffer(execReadRaw('git', ['cat-file', 'blob', `${toSha}:docs/agent/testing.md`], { cwd: root, encoding: null })))
        .toBe(true);
      expect(execReadRaw('git', ['rev-parse', 'HEAD'], { cwd: root }).trim()).toBe(toSha);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([false, true].flatMap(failFirstComment => ['changes', 'accept'].map(verdict => ({ failFirstComment, verdict }))))(
    'fresh recovery settles a moved $verdict skip, retrying a transient comment failure=$failFirstComment without a model', ({ failFirstComment, verdict }) => {
    const dir = mkdtempSync(join(tmpdir(), 'moved-card-skip-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), CONVEYOR_STATE_ROOT: dir,
      WE_RED_TEAM_SKIP_CARD_ONLY: '1' };
    const fromSha = 'b'.repeat(40), comments = [];
    const loopPayload = { verdict: { verdict }, findings: { read: {
      netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    const exec = vi.fn((file, args, options) => {
      expect(file).toBe('git');
      expect(options.cwd).toBe('/lanes/lane-7');
      if (args[0] === 'merge-base') return '';
      if (args[0] === 'rev-list') return `${head} ${fromSha}`;
      if (args[0] === 'diff-tree') return 'backlog/123-card.md\0';
      throw Error('not numbering');
    });
    const postComment = vi.fn(({ body }) => {
      if (failFirstComment && postComment.mock.calls.length === 1) throw Error('transient comment failure');
      comments.push({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    });
    const production = createReviewJobIo({ root: dir, env, exec });
    const labels = [];
    const applyLabel = vi.fn(() => labels.push('red-team:clear'));
    const io = fakeIo({ readRedTeamOnlyPayload: production.readRedTeamOnlyPayload,
      redTeamSkipCardOnlySetting: production.redTeamSkipCardOnlySetting,
      proveCardOnlyHeadMove: vi.fn(production.proveCardOnlyHeadMove),
      redTeamStatus: vi.fn(production.redTeamStatus),
      settleRedTeamSkip: input => settleRedTeamSkip({ ...input, io: { env,
        readComments: () => comments, postComment, publishNeedsYou: vi.fn(),
        carry: createRedTeamCarryIo({ env, writeStatus: publishCarryStatus, readReviews: () => [],
          readEvidence: key => production.readRedTeamOnlyPayload(key),
          readLive: () => ({ headRefOid: head, labels }), readComments: () => comments,
          proveMove: ({ fromSha, toSha }) => production.proveCardOnlyHeadMove({ fromSha, toSha, lanePath: input.carry.lanePath }),
          applyLabel, postResult: postComment,
        }),
      } }),
    });
    try {
      vi.stubEnv('WE_SHARED_RUNS_DIR', env.WE_SHARED_RUNS_DIR);
      vi.stubEnv('OPERATION_RUNS_DIR', env.WE_SHARED_RUNS_DIR);
      writeRun({ ...newRunRecord({ id: 'review-pr-card-settlement', op: 'review-pr', input: { repo, pr } }),
        ...loopPayload }, env.WE_SHARED_RUNS_DIR);
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'skipped' }, { env });
      expect(readRedTeamStatus({ repo, pr, head, env })).toBeNull();
      let out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
      const plan = () => planRedTeamOnSkip({ repo,
        refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
        rawPrs: [{ number: pr, headRefOid: head, comments }],
        readEvidence: () => production.readRedTeamOnlyPayload({ repo, pr, head }),
        readStatus: () => readRedTeamStatus({ repo, pr, head, env }),
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
      })[0];
      if (failFirstComment) {
        expect(out.redTeam).toMatchObject({ status: 'skipped', policy: 'card-only', outcome: 'non-policy' });
        expect(comments).toHaveLength(0);
        // A failed comment must not publish the compatibility status or its round check.
        // Recovery is durable in the carry journal until the result is visible.
        expect(readRedTeamStatus({ repo, pr, head, env })).toBeNull();
        const carry = readRedTeamCarry({ repo, pr, head, env });
        expect(carry).toMatchObject({ step: 'label', loopPayload: { carriedFrom: fromSha, verdict: null,
          findings: { read: { netBasis: { rev: head } } } } });
        const evidence = production.readRedTeamOnlyPayload({ repo, pr, head });
        expect(evidence.carry).toEqual(carry);
        expect(evidence.loopPayload).toEqual(carry.loopPayload);
        expect(redTeamSkipNeedsSettlement(evidence.status)).toBe(true);
        expect(evidence.loopPayload.carriedFrom).toBe(fromSha);
        expect(redTeamOwedFor(evidence.loopPayload)).toBe(false);
        expect(plan()).toMatchObject({ action: 'dispatch', mode: 'fresh' });
        out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
        expect(io.proveCardOnlyHeadMove).toHaveBeenCalledTimes(1);
      }
      expect(out.redTeam).toMatchObject({ status: 'skipped', policy: 'card-only', outcome: 'policy-clear' });
      expect(comments).toHaveLength(1);
      expect(comments[0].body).toContain(redTeamMarker(pr, head));
      expect(postComment).toHaveBeenCalledTimes(failFirstComment ? 2 : 1);
      expect(readRedTeamCarry({ repo, pr, head, env }).step).toBe('done');
      expect(applyLabel).toHaveBeenCalledTimes(1);
      expect(plan()).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      expect(io.proveCardOnlyHeadMove).toHaveBeenCalledWith({ fromSha, toSha: head, lanePath: '/lanes/lane-7' });
      expect(io.runRedTeam).not.toHaveBeenCalled();
      expect(io.runLoop).not.toHaveBeenCalled();
      expect(readRedTeamStatus({ repo, pr, head, env })).toMatchObject({ status: 'finished',
        result: { status: 'skipped', policy: 'card-only' }, loopPayload: { carriedFrom: fromSha, verdict: null } });
      expect(loopPayload.findings.read.netBasis.rev).toBe(fromSha);
    } finally { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); }
  });
  it('refuses a moved card-only read if the execution-time proof fails', () => {
    const fromSha = 'b'.repeat(40);
    const loopPayload = { verdict: { verdict: 'changes' }, findings: { read: {
      netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
    } } };
    const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload, recorded: false,
      seatRecorded: false, status: { head: fromSha, status: 'finished', result: 'skipped', skipCardOnly: true, loopPayload } }),
      proveCardOnlyHeadMove: () => ({ ok: false }), settleRedTeamSkip: vi.fn() });
    expect(runReviewJob({ repo, pr, redTeamOnly: true }, io).outcome).toBe('red-team-not-owed');
    expect(io.settleRedTeamSkip).not.toHaveBeenCalled();
    expect(io.runRedTeam).not.toHaveBeenCalled();
  });
});


describe('R100 failed-seat recovery admission', () => {
  it('two interleaved admissions launch exactly one model call and preserve the winning status', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-atomic-retry-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const loopPayload = payload();
    loopPayload.findings.read.diffText = 'diff --git a/scripts/a.mjs b/scripts/a.mjs\n+code';
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }];
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const evidence = () => ({ inFlight: false, queued: false, seatRecorded: true, recorded: true,
      completedRecorded: false, failedSeatCount: 1 });
    let winner, winningStatus;
    try {
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'ran' }, { env });
      const stale = read();
      const production = createReviewJobIo({ env, readEvidence: evidence, writeStatus: (input, options) => {
        // Worker A has read the failed status. Worker B admits before A's exclusive create.
        winner = runSharedRecovery({ repo, pr, loopPayload, redTeamMode: 'fresh' },
          { status: stale, records, env, probeFresh: true, failAppend: true, staleStatus: true });
        winningStatus = read();
        recordRedTeamStatus(input, options);
      } });
      const io = fakeIo({ redTeamStatus: production.redTeamStatus,
        readRedTeamOnlyPayload: () => ({ head, loopPayload }) });
      const result = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
      expect(winner.calls.model).toBe(1);
      expect(winner.calls.retryCountAtCall).toBe(1);
      expect(io.runRedTeam).not.toHaveBeenCalled();
      expect(result.label).toContain('raw recovery writer changed');
      expect(read()).toEqual(winningStatus);
      // A shared runner that also read the old status must lose the same exclusive claim.
      const loser = runSharedRecovery({ repo, pr, loopPayload, redTeamMode: 'fresh' },
        { status: stale, records, env, probeFresh: true, staleStatus: true });
      expect(loser.calls.model).toBe(0);
      expect(loser.result.reason).toContain('retry already admitted');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([true, false])('spends retry before the call even if seat append fails (job admission: %s)', admitted => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-lost-retry-row-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }];
    const evidence = () => ({ inFlight: false, queued: false, loopPayload: payload(),
      recorded: true, seatRecorded: true, completedRecorded: false, failedSeatCount: 1 });
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const production = createReviewJobIo({ env, readEvidence: evidence });
    const loopPayload = payload();
    loopPayload.findings.read.diffText = 'diff --git a/scripts/a.mjs b/scripts/a.mjs\n+code';
    let first;
    try {
      recordRedTeamStatus({ repo, pr, loopPayload, status: 'finished', result: 'ran' }, { env });
      const run = input => runSharedRecovery(input, { status: read(), records, env, probeFresh: true, failAppend: true });
      if (admitted) {
        runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, fakeIo({
          readRedTeamOnlyPayload: () => ({ head, loopPayload }), redTeamStatus: production.redTeamStatus,
          runRedTeam: input => { first = run(input); return first.result; },
        }));
      } else first = run({ repo, pr, loopPayload, redTeamMode: 'fresh' });
      expect(first.calls).toMatchObject({ model: 1, append: 1, retryCountAtCall: 1 });
      expect(records).toHaveLength(1);
      expect(read().retryCount).toBe(1);
      const recovery = runRedTeamOnSkip({ repo, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
        rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readEvidence: evidence, readStatus: read,
        setting: { enabled: true, retryCooldownMin: 30 }, now: () => 9_000_000, lastDispatch: new Map(),
        dispatch: () => { throw Error('must not dispatch'); } });
      expect(recovery.rows[0].action).toBe('skip');
      const second = run({ repo, pr, loopPayload, redTeamMode: 'fresh' });
      expect(second.calls.model).toBe(0);
      expect(second.result).toMatchObject({ deferredByGuard: true });
      let secondAdmission;
      const refused = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, fakeIo({
        readRedTeamOnlyPayload: () => ({ head, loopPayload }), redTeamStatus: production.redTeamStatus,
        runRedTeam: input => { secondAdmission = run(input); return secondAdmission.result; },
      }));
      expect(refused.outcome).toBe('blocked-on-infra'); expect(secondAdmission).toBeUndefined();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([1, 2].flatMap(retryCount => [0, 1, 2, 'completed'].flatMap(seatCount =>
    ['failed', { status: 'failed' }, 'ran', { status: 'ran' }, 'resumed', { status: 'resumed' }].map(result => ({ retryCount, seatCount, result })))))(
    'spent retry refuses fresh execution with $seatCount seat rows, count=$retryCount, result=$result', ({ retryCount, seatCount, result }) => {
      const loopPayload = payload();
      loopPayload.findings.read.diffText = 'diff --git a/scripts/a.mjs b/scripts/a.mjs\n+code';
      const records = Array.from({ length: seatCount === 'completed' ? 1 : seatCount }, () => ({
        dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: seatCount === 'completed' ? 'ok' : 'unparseable',
      }));
      const observed = runSharedRecovery({ repo, pr, loopPayload, redTeamMode: 'fresh' }, {
        status: { status: 'finished', result, retryCount }, records, probeFresh: true,
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }],
      });
      expect(observed.result).toMatchObject({ deferredByGuard: true });
      expect(observed.calls).toMatchObject({ model: 0, reserve: 0, provider: 0 });
      expect(observed.comments).toHaveLength(1);
    });

  it.each([1, 2, 3, 'completed'].flatMap(count => ['ran', 'failed'].map(result => ({ count, result }))))(
    'production admission permits one failed seat retry and persists failed over legacy ran: $count ($result)', ({ count, result }) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-failed-retry-'));
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
      const records = Array.from({ length: count === 'completed' ? 1 : count }, () => ({
        dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head,
        status: count === 'completed' ? 'ok' : 'unparseable',
      }));
      const read = () => readRedTeamStatus({ repo, pr, head, env });
      const production = createReviewJobIo({ env, readEvidence: () => ({
        inFlight: false, queued: false, completedRecorded: count === 'completed',
        seatRecorded: true, recorded: true, failedSeatCount: count === 'completed' ? 0 : count,
      }) });
      let observed;
      const loopPayload = payload();
      loopPayload.findings.read.diffText = 'diff --git a/scripts/a.mjs b/scripts/a.mjs\n+code';
      const io = fakeIo({ readRedTeamOnlyPayload: () => ({ head, loopPayload }), redTeamStatus: production.redTeamStatus,
        runRedTeam: input => {
          observed = runSharedRecovery(input, { status: read(), records, env, probeFresh: true });
          return observed.result;
        } });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result }, { env });
        const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io);
        if (count !== 1) {
          expect(out.outcome).toBe('blocked-on-infra'); expect(observed).toBeUndefined();
          expect(read()).toMatchObject({ status: 'finished', result }); return;
        }
        expect(observed.comments).toEqual([]);
        expect(observed.calls.model).toBe(count === 1 ? 1 : 0);
        expect(observed.calls.reserve).toBe(count === 1 ? 1 : 0);
        if (count === 1) {
          expect(observed.calls.retryCountAtCall).toBe(1);
          expect(observed.result).toMatchObject({ status: 'failed', reason: 'injected failed retry', comment: { status: 'not-posted' }, rowsWritten: 1 });
          expect(read()).toMatchObject({ status: 'finished', result: 'failed', retryCount: 1 });
        }
        if (count !== 1) expect(observed.result).toMatchObject({ status: 'not-owed', deferredByGuard: true });
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });

  // Shared fixture: the store, a production job admission and the planner over one head.
  function retryFixture({ prefix, records, evidence }) {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const loopPayload = payload();
    loopPayload.findings.read.diffText = 'diff --git a/scripts/a.mjs b/scripts/a.mjs\n+code';
    const readEvidence = () => ({ inFlight: false, queued: false, loopPayload, ...evidence });
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
    const production = createReviewJobIo({ env, readEvidence });
    const job = options => {
      let observed;
      const out = runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, fakeIo({
        readRedTeamOnlyPayload: () => ({ head, loopPayload }), redTeamStatus: production.redTeamStatus,
        clearRedTeamQueued: production.clearRedTeamQueued,
        runRedTeam: input => { observed = runSharedRecovery(input, { status: read(), records, env, probeFresh: true, ...options }); return observed.result; },
      }));
      return { out, observed };
    };
    const recover = () => runRedTeamOnSkip({ repo, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
      rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readEvidence, readStatus: read,
      setting: { enabled: true, retryCooldownMin: 0 }, now: () => 9_000_000, lastDispatch: new Map(),
      capacity: { lanes: 1 }, dispatch: () => ({ jobPid: 42 }) });
    return { dir, env, loopPayload, read, path, marker: `${path}.retry-1`, job, recover };
  }

  it.each(['cap', 'guard', 'disabled'].flatMap(kind =>
    ['failed', { status: 'failed' }, 'ran', { status: 'ran' }].map(result => ({ kind, result }))))(
    'a $kind deferral with no model call preserves $result and refunds the retry so the planner re-dispatches', ({ kind, result }) => {
      const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }];
      const f = retryFixture({ prefix: 'red-team-refund-retry-', records,
        evidence: { recorded: true, seatRecorded: true, completedRecorded: false, failedSeatCount: 1 } });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: f.loopPayload, status: 'finished', result }, { env: f.env });
        const deferred = f.job({ cap: { capDeferred: true }, guard: { commentsUnreadable: true },
          disabled: { env: { ...f.env, WE_REVIEW_RED_TEAM: '0' } } }[kind]);
        expect(deferred.observed.calls.model).toBe(0);
        expect(deferred.observed.result).toMatchObject({ cap: { status: 'skipped', deferredByCap: true },
          guard: { status: 'not-owed', deferredByGuard: true }, disabled: { status: 'disabled' } }[kind]);
        expect(f.read()).toMatchObject({ status: 'finished', result });
        expect(f.read().retryCount).toBeUndefined();
        expect(existsSync(f.marker)).toBe(false);
        // The cap (or transient read) clears: the one retry is still owed.
        expect(f.recover().rows[0]).toMatchObject({ action: 'dispatch', mode: 'fresh' });
        const retried = f.job({});
        expect(retried.observed.calls).toMatchObject({ model: 1, retryCountAtCall: 1 });
        expect(f.read().retryCount).toBe(1);
        expect(f.recover().rows[0].action).toBe('skip');
      } finally { rmSync(f.dir, { recursive: true, force: true }); }
    });

  it('a deterministic no-call refusal keeps the spent retry instead of re-dispatching every cooldown', () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }];
    const f = retryFixture({ prefix: 'red-team-keep-retry-', records,
      evidence: { recorded: true, seatRecorded: true, completedRecorded: false, failedSeatCount: 1 } });
    try {
      recordRedTeamStatus({ repo, pr, loopPayload: f.loopPayload, status: 'finished', result: 'ran' }, { env: f.env });
      const comments = [{ body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
      const settled = f.job({ comments });
      expect(settled.observed.calls.model).toBe(0);
      expect(settled.observed.result).toMatchObject({ status: 'not-owed' });
      expect(settled.observed.result.deferredByGuard).toBeUndefined();
      expect(f.read().retryCount).toBe(1);
      expect(existsSync(f.marker)).toBe(true);
      expect(f.recover().rows[0].action).toBe('skip');
    } finally { rmSync(f.dir, { recursive: true, force: true }); }
  });

  it('a normal review cap deferral beside a spent retry marker restores the replaced status instead of orphaning the marker', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-clear-marker-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const read = () => readRedTeamStatus({ repo, pr, head, env });
    const marker = `${join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`)}.retry-1`;
    const production = createReviewJobIo({ env });
    const io = fakeIo({ redTeamStatus: vi.fn(production.redTeamStatus),
      clearRedTeamQueued: vi.fn(production.clearRedTeamQueued),
      runLoop: () => ({ status: 0, stdout: JSON.stringify({ ...payload(), stopped: 'complete', runId: 'review-pr-cap' }) }),
      runRedTeam: () => ({ status: 'skipped', deferredByCap: true }),
    });
    try {
      // A recovery retry that ended in a deterministic skip: the spend and its marker stand.
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', retryCount: 1 }, { env });
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: { status: 'skipped' } }, { env });
      expect(read()).toMatchObject({ status: 'finished', retryCount: 1 });
      runReviewJob({ repo, pr }, io);
      expect(io.clearRedTeamQueued).toHaveBeenCalledOnce();
      expect(read()).toMatchObject({ status: 'finished', result: { status: 'skipped' }, retryCount: 1 });
      expect(existsSync(marker)).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each(['direct', 'admitted'].flatMap(path => ['restored', 'missing'].map(status => ({ path, status }))))(
    'a surviving retry marker refuses fresh execution after stale status evidence ($path, $status)', ({ path, status }) => {
      // The seat row was lost too, so only the marker still proves the spend.
      const f = retryFixture({ prefix: 'red-team-stale-marker-', records: [],
        evidence: { recorded: false, seatRecorded: false, completedRecorded: false, failedSeatCount: 0 } });
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: f.loopPayload, status: 'finished', result: 'ran' }, { env: f.env });
        const stale = readFileSync(f.path, 'utf8');
        recordRedTeamStatus({ repo, pr, loopPayload: f.loopPayload, status: 'queued', result: 'ran', retryCount: 1 }, { env: f.env });
        if (status === 'restored') writeFileSync(f.path, stale);
        else rmSync(f.path);
        expect(existsSync(f.marker)).toBe(true);
        const observed = path === 'direct'
          ? runSharedRecovery({ repo, pr, loopPayload: f.loopPayload, redTeamMode: 'fresh' }, { status: null, records: [], env: f.env, probeFresh: true })
          : f.job({}).observed;
        if (observed) {
          expect(observed.calls).toMatchObject({ model: 0, reserve: 0 });
          expect(observed.result).toMatchObject({ status: 'not-owed', deferredByGuard: true });
        }
        expect(existsSync(f.marker)).toBe(true);
        expect(f.recover().rows[0].action).toBe('skip');
      } finally { rmSync(f.dir, { recursive: true, force: true }); }
    });
});

describe('operator clearance owes a red team: planner and job end to end (CLEARANCE-OWES-RED-TEAM)', () => {
  const policy = usePolicyFixture(new Date('2026-12-25T12:00:00Z'));
  /** The text `clear-human` really writes (we#7975), with made-up reasons: signed with a login, never "operator". */
  const clearance = (sha = head, login = OPERATOR_LOGINS[0], actor = 'chalbert') => ({ id: 'IC_1', url: 'https://example.test/comment',
    author: { login, ...gqlAccount(login) }, createdAt: '2026-12-25T11:00:00Z',
    body: [`✅ review — \`review:human\` cleared via the sanctioned path`,
      `Cleared by ${actor} via \`review-set-label.mjs --to=clear-human\` (#2895).`,
      `> Made-up reason: both seats accept, every referral ruled, CI green.`,
      `What this record proves: the clearance went through the sanctioned tool. What it does NOT prove: that a human performed it.`,
      `🧑 SELF-CLEAR, not an independent clearance (#2844). Read this as "the PR's own session cleared it through the sanctioned path".`,
      `<!-- reviewed-sha: ${sha} -->\n<!-- reviewed-diff: ${'d'.repeat(64)} -->\n<!-- reviewed-contribution: ${'e'.repeat(64)} -->\n<!-- cleared-human: ${actor} -->\n<!-- cleared-by-actor: 00000000-0000-0000-0000-000000000000 -->`,
    ].join('\n\n') });
  const withdrawal = () => ({ ...clearance(), id: 'IC_2', createdAt: '2026-12-25T11:30:00Z', body: '🔁 review — changes requested' });
  const stored = (over = {}) => ({ verdict: { verdict: 'needs-human', humanRequired: true, lensVerdicts: { correctness: 'prevention-outstanding' } },
    findings: { read: { netBasis: { rev: head }, netChangedFiles: ['scripts/example.mjs'] } }, ...over });
  function setup(fn, { run = stored() } = {}) {
    const root = mkdtempSync(join(policy.root, 'cleared-job-'));
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    jobClaimHost.active = true;
    const start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('fixture-start');
    const namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue('fixture-namespace');
    try {
      const env = { HOME: root, WE_PLATFORM_PREFERENCES_FILE: join(root, 'policy.json'), WE_SHARED_RUNS_DIR: join(root, 'runs') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      writeRun({ ...newRunRecord({ id: 'review-pr-cleared-fixture', op: 'review-pr', input: { repo, pr } }), ...run }, env.WE_SHARED_RUNS_DIR);
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
      const live = { headSha: head, labels: ['review:accepted', 'red-team:pending'], comments: [clearance()], reviews: [] };
      const exec = (file, args) => {
        expect(file).toBe('gh');
        if (args[0] === 'pr') return JSON.stringify({ headRefOid: live.headSha, labels: live.labels });
        if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: live.comments.length } } } } });
        return JSON.stringify(args[1].includes('/issues/') ? live.comments : live.reviews);
      };
      const controls = { rows: [], seats: [], onExec: null }, dir = join(root, 'jobs');
      const evidence = () => ({ recorded: controls.seats.length > 0, seatRecorded: controls.seats.length > 0, completedRecorded: false,
        failedSeatCount: controls.seats.length, inFlight: false, queued: false });
      const prod = productionJobIo({ root, env, dir, exec: (...args) => { controls.onExec?.(); return exec(...args); },
        readFile: () => '{}', now: () => Date.now(), isAlive: () => true,
        readOwnershipRows: () => controls.rows, readSeatRecords: () => controls.seats, readEvidence: evidence,
        recoveryProbe: { host: 'fixture-host', namespace: 'fixture-namespace', isAlive: () => false } });
      const io = fakeIo({ root, now: () => Date.now(), acquireLane: () => ({ lanePath: join(root, 'lane-7') }) });
      for (const method of ['readJobRecord', 'pidAlive', 'readOwnershipRows', 'readSourceRedTeamStatus', 'readSourceRedTeamWitness',
        'readRedTeamAcceptEvidence', 'readRedTeamOnlyPayload', 'planRedTeamMode', 'redTeamStatus', 'clearRedTeamQueued']) io[method] = prod[method];
      const owed = [];
      io.runRedTeam = vi.fn(input => {
        owed.push(redTeamOwedFor(input.loopPayload));
        return { status: 'ran', findings: [], confirmedMissCount: 0, comment: { status: 'posted' } };
      });
      const jobs = [];
      const invoke = (redTeamMode = 'fresh') => runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode }, io);
      // A fresh dispatch history every tick: a second tick and a daemon restart look the same.
      const witness = () => {
        const w = readRecoveryWitness({ repo, pr, head, env, runsDir: env.WE_SHARED_RUNS_DIR, readScorecards: () => controls.seats });
        return controls.editWitness?.(w) ?? w;
      };
      const tick = (over = {}) => runRedTeamOnSkip({ repo, env, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr }] },
        rawPrs: [{ number: pr, headRefOid: live.headSha, labels: live.labels, comments: live.comments, reviews: live.reviews }],
        setting: { enabled: true, retryCooldownMin: 30, ciHeldRecordRetryMax: 3 }, lastDispatch: new Map(), syncLabels: vi.fn(),
        // Never the real publisher: a planner regression must fail here, not reach GitHub.
        settle: () => ({ outcome: 'policy-clear' }),
        mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'off', source: 'fixture' },
        readEvidence: key => readDrainRedTeamEvidence({ ...key, env, runsDir: env.WE_SHARED_RUNS_DIR, readScorecards: () => controls.seats }),
        readStatus: key => readRedTeamStatus({ ...key, env }), capacity: { lanes: 1, budget: { left: 1 } },
        readWitness: () => witness(),
        settlePending: vi.fn(), publishCheck: vi.fn(() => ({ ok: true })),
        dispatch: options => { jobs.push(invoke(options.redTeamMode)); return { jobPid: 42 }; }, ...over });
      fn({ env, path, live, io, prod, controls, dir, root, owed, jobs, invoke, tick, witness });
    } finally {
      start.mockRestore(); namespace.mockRestore(); jobClaimHost.active = false; cwd.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('runs exactly one fresh red team through both, then keeps the hold on later ticks', () => setup(f => {
    const first = f.tick();
    expect(first.rows[0]).not.toHaveProperty('settle');
    expect(first.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(f.jobs[0].outcome).toBe('red-team-only');
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
    expect(f.owed).toEqual([true]);
    expect(readRedTeamStatus({ repo, pr, head, env: f.env })).toMatchObject({ status: 'finished', result: 'ran',
      loopPayload: { operatorClearedHead: head, verdict: { verdict: 'needs-human' } } });
    // The result acts through the usual gate; nothing here accepts, restamps or clears.
    expect(f.io.runRedTeamGate).toHaveBeenCalledOnce();
    expect(f.io.restampVerdict).not.toHaveBeenCalled();
    for (const later of [f.tick(), f.tick()]) {
      expect(later.dispatched).toEqual([]);
      expect(later.rows[0]).toMatchObject({ action: 'skip' });
      expect(later.rows[0]).not.toHaveProperty('settle');
    }
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
  }));
  const blocking = { verdict: 'needs-human', humanRequired: true, lensVerdicts: { correctness: 'changes' } };
  it.each([['a clean', []], ['a broken', [{ summary: 'break', impactIfUnfixed: 'broken', confirmedByRecheck: true }]]])(
    'over a blocking finding, %s result neither accepts nor lifts a hold', (_name, findings) => setup(f => {
      f.io.runRedTeam = vi.fn(() => ({ status: 'ran', findings, confirmedMissCount: findings.length, comment: { status: 'posted' } }));
      const labels = [...f.live.labels];
      expect(f.tick().dispatched).toHaveLength(1);
      expect(f.io.runRedTeam).toHaveBeenCalledOnce();
      expect(readRedTeamStatus({ repo, pr, head, env: f.env }).loopPayload.verdict).toEqual(blocking);
      expect(f.io.runRedTeamGate).toHaveBeenCalledOnce();
      expect(f.io.restampVerdict).not.toHaveBeenCalled();
      expect(f.live.labels).toEqual(labels);
      const later = f.tick();
      expect(later.dispatched).toEqual([]);
      expect(later.rows[0]).not.toHaveProperty('settle');
    }, { run: stored({ verdict: blocking }) }));
  it('its own reviewing label is not a hold when this job is the sole owner', () => setup(f => {
    f.live.labels.push('review-status:reviewing');
    f.controls.rows = [{ kind: 'review-job', name: `review-${pr}`, pid: process.pid, pr, repo, state: 'working' }];
    writeJobRecord({ slug: `review-${pr}`, pid: process.pid, pr, repo, cwd: f.root }, f.dir);
    expect(f.invoke().outcome).toBe('red-team-only');
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
  }));
  /** The real discard path: a full review that did not accept calls off its early red team. */
  const discard = f => {
    const review = { runId: 'review-pr-1', stopped: 'complete', ...stored({ verdict: blocking }) };
    Object.assign(f.io, {
      prepareLane: () => ({ head }), runLoop: () => ({ status: 0, stdout: JSON.stringify(review), stderr: '' }),
      speculativeRedTeamSetting: () => ({ value: 'on', enabled: true, source: 'standard', invalid: [] }),
      startSpeculativeRedTeam: () => ({ pid: 4242, readSink: '/jobs/sink.json', passFile: '/jobs/pass.json', startedAt: Date.now() }),
      awaitSpeculativeRedTeam: () => ({ spec: null, waitedMs: 0 }), cancelSpeculativeRedTeam: () => ({ spec: null, reserved: null }),
      recordDiscardedRedTeam: () => ({ status: 'recorded' }), cleanupSpeculativeRedTeam: () => {}, runExtraSeats: undefined,
    });
    const labels = f.live.labels, comments = f.live.comments;
    f.live.labels = ['review:human', 'red-team:pending']; f.live.comments = [];
    runReviewJob({ repo, pr, pid: process.pid }, f.io);
    f.live.labels = labels; f.live.comments = comments;
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(readRedTeamStatus({ repo, pr, head, env: f.env })).toMatchObject({ status: 'finished', result: 'not-owed' });
  };
  it('owes the pass over the status the job wrote when it threw the early red team away', () => setup(f => {
    discard(f);
    const first = f.tick();
    expect(first.rows[0]).not.toHaveProperty('settle');
    expect(first.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(f.jobs[0].outcome).toBe('red-team-only');
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
    expect(f.tick().dispatched).toEqual([]);
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
  }, { run: stored({ verdict: blocking }) }));
  it('a discarded early pass with a result already posted owes no second pass', () => setup(f => {
    discard(f);
    f.live.comments.push({ ...clearance(), id: 'IC_3', body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff` });
    expect(f.tick().dispatched).toEqual([]);
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
  }, { run: stored({ verdict: blocking }) }));

  /** The status an earlier review of this head left behind: the newest review is the stored needs-human one. */
  const olderStatus = (f, change) => {
    discard(f);
    const status = JSON.parse(readFileSync(f.path, 'utf8'));
    change(status.loopPayload);
    writeFileSync(f.path, JSON.stringify(status));
  };
  const noVerdict = p => { delete p.verdict; };
  const spent = suffix => f => writeFileSync(`${f.path}.${suffix}`, '{}');
  it.each([
    ['holds no verdict', noVerdict],
    ['holds accept', p => { p.verdict = { verdict: 'accept' }; }],
  ])('judges the clearance on the newest review when the discarded status %s', (_name, change) => setup(f => {
    olderStatus(f, change);
    const first = f.tick();
    expect(first.rows[0]).not.toHaveProperty('settle');
    expect(first.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
    const later = f.tick();
    expect(later.dispatched).toEqual([]);
    expect(later.rows[0]).not.toHaveProperty('settle');
    expect(later.rows[0].action).toBe('skip');
  }, { run: stored({ verdict: blocking }) }));
  it.each(['retry-1', 'stale-redispatch-1'])('holds a discarded pass whose %s marker is spent', suffix => setup(f => {
    olderStatus(f, () => {});
    spent(suffix)(f);
    const row = f.tick().rows[0];
    expect(row.action).toBe('skip');
    expect(row).not.toHaveProperty('settle');
    f.invoke();
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
  }, { run: stored({ verdict: blocking }) }));

  it.each(['changes', 'prevention-outstanding'])(
    'never clears an older needs-human status once the newest review says %s', verdict => setup(f => {
      olderStatus(f, () => {});
      f.live.labels = ['review:accepted'];
      // A later review of the same head, stored after the discarded one.
      f.controls.editWitness = w => ({ ...w, newest: { ...w.newest, verdict: { verdict } } });
      // The newer verdict owes the clearance its pass (repair 5), so this row starts it instead of skipping.
      const row = f.tick().rows[0];
      expect(row.action).toBe('dispatch');
      expect(row).not.toHaveProperty('settle');
    }, { run: stored({ verdict: blocking }) }));

  it('the whole chain: prevention card, pending red team, clearance signed chalbert — one pass, held until its result', () => setup(f => {
    discard(f);
    expect(f.live.labels).toContain('red-team:pending');
    expect(f.live.comments[0].body).toContain('Cleared by chalbert via');
    const labels = [...f.live.labels];
    f.io.runRedTeam = vi.fn(() => {
      // Still held while the pass runs: nothing is published and no result is stored.
      expect(readRedTeamStatus({ repo, pr, head, env: f.env })).toMatchObject({ status: expect.stringMatching(/queued|running/) });
      return { status: 'ran', findings: [], confirmedMissCount: 0, comment: { status: 'posted' } };
    });
    const first = f.tick();
    expect(first.rows[0]).not.toHaveProperty('settle');
    expect(first.rows[0].action).toBe('dispatch');
    expect(first.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    for (const later of [f.tick(), f.tick()]) {
      expect(later.rows[0].action).toBe('skip');
      expect(later.rows[0]).not.toHaveProperty('settle');
    }
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
    expect(f.live.labels).toEqual(labels);
    expect(f.live.comments.some(c => c.body.includes('Red team not required'))).toBe(false);
  }));
  const signers = ['operator', 'chalbert'];
  const signed = (f, actor) => { f.live.comments = [clearance(head, OPERATOR_LOGINS[0], actor)]; };
  // Only these heads may be cleared or settled under a clearance without a red-team result.
  const MAY_CLEAR_OR_SETTLE = ['card-only'];
  const table = Object.values(VERDICTS).flatMap(verdict => signers.flatMap(actor =>
    ['no status', 'a discarded early pass', 'a discarded early pass and a spent marker'].flatMap(state =>
      ['code', 'card-only'].flatMap(diff => [true, false].map(pending => [verdict, actor, state, diff, pending])))));
  it.each(table)('stored %s, cleared by %s, %s, %s diff, pending label %s: never clears or settles without a result',
    (verdict, actor, state, diff, pending) => {
      const read = { netBasis: { rev: head }, netChangedFiles: [diff === 'code' ? 'scripts/example.mjs' : 'backlog/1-card.md'] };
      setup(f => {
        if (state !== 'no status') olderStatus(f, p => { p.verdict = { verdict }; p.findings.read = read; });
        if (state.endsWith('marker')) spent('retry-1')(f);
        signed(f, actor);
        if (!pending) f.live.labels = ['review:accepted'];
        const rows = [f.tick().rows[0], f.tick().rows[0]];
        if (MAY_CLEAR_OR_SETTLE.includes(diff)) return;
        for (const row of rows) {
          expect(row.action).not.toBe('clear');
          expect(row).not.toHaveProperty('settle');
        }
        expect(f.io.runRedTeam).toHaveBeenCalledTimes(state.endsWith('marker') ? 0 : 1);
      }, { run: stored({ verdict: { verdict }, findings: { read } }) });
    });

  const seat = { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' };
  it.each(Object.values(VERDICTS).flatMap(verdict => signers.map(actor => [verdict, actor])))(
    'publishes the unpublished result of a cleared pass without a second run: stored %s, cleared by %s',
    (verdict, actor) => setup(f => {
      signed(f, actor);
      const modes = [];
      f.io.runRedTeam = vi.fn(input => {
        modes.push(input.redTeamMode);
        if (input.redTeamMode === 'fresh') f.controls.seats.push(seat);
        return { status: input.redTeamMode === 'fresh' ? 'ran' : 'resumed', findings: [], confirmedMissCount: 0,
          comment: { status: 'post-failed' } };
      });
      expect(f.tick().dispatched).toMatchObject([{ mode: 'fresh' }]);
      const later = f.tick();
      expect(later.dispatched).toMatchObject([{ mode: 'resume' }]);
      expect(later.rows[0]).not.toHaveProperty('settle');
      expect(f.jobs[1].outcome).toBe('red-team-only');
      expect(modes).toEqual(['fresh', 'resume']);
    }, { run: stored({ verdict: { verdict } }) }));

  /** A cleared pass whose job died, as the job left it. */
  const died = (f, state) => {
    f.tick();
    const status = JSON.parse(readFileSync(f.path, 'utf8'));
    // No process has this pid, so the planner's own probe reads it as gone.
    Object.assign(status, { status: state === 'running after a completed seat' ? 'running' : state.split(' ')[0],
      result: null, pid: DEAD_PID, host: recoveryProbe().host, pidNamespace: 'fixture-namespace', pidStart: 'fixture-start' });
    delete status.retryCount;
    writeFileSync(f.path, JSON.stringify(status));
    f.controls.seats.length = 0;
    if (state === 'running after a completed seat') f.controls.seats.push(seat);
    if (state === 'running after a failed seat') f.controls.seats.push({ ...seat, status: 'unparseable' });
    f.io.runRedTeam.mockClear();
  };
  const DEAD_PID = 2_000_000_000;
  const alive = f => {
    const status = JSON.parse(readFileSync(f.path, 'utf8'));
    writeFileSync(f.path, JSON.stringify({ ...status, pid: process.pid }));
    // The live probe asks ps for the identity; the suite spawns nothing.
    return vi.spyOn(claimPids, 'pidIdentity').mockReturnValue({ alive: true });
  };
  const deadStates = ['queued', 'running', 'running after a completed seat', 'running after a failed seat'];
  it.each(deadStates.flatMap(state => signers.map(actor => [state, actor])))(
    'recovers a cleared pass whose job died %s (cleared by %s)', (state, actor) => setup(f => {
      signed(f, actor);
      died(f, state);
      const result = f.tick({ abandon: key => abandonStaleRedTeamRun({ ...key, env: f.env }, { readWitness: () => f.witness() }) });
      expect(result.dispatched).toHaveLength(1);
      expect(result.rows[0]).not.toHaveProperty('settle');
      expect(f.jobs.at(-1).outcome).toBe('red-team-only');
      expect(f.io.runRedTeam).toHaveBeenCalledOnce();
    }));
  it.each(deadStates)('never gives a living owner a second pass: %s', state => setup(f => {
    died(f, state);
    const identity = alive(f);
    try {
      const result = f.tick();
      expect(result.dispatched).toEqual([]);
      expect(result.rows[0]).not.toHaveProperty('escalate');
      expect(f.io.runRedTeam).not.toHaveBeenCalled();
    } finally { identity.mockRestore(); }
  }));
  it.each([['a spent retry', 'queued', f => spent('retry-1')(f)], ['a withdrawn clearance', 'queued',
    f => f.live.comments.push(withdrawal())]])('a dead pass with %s starts nothing and clears nothing', (name, state, change) => setup(f => {
    died(f, state);
    change(f);
    const result = f.tick();
    expect(result.dispatched).toEqual([]);
    expect(result.rows[0]).not.toHaveProperty('settle');
    expect(result.rows[0].action).toBe('skip');
    expect(Boolean(result.rows[0].escalate)).toBe(name === 'a spent retry');
  }));
  it.each([['accept', 'accept'], ['trusted accept', 'changes']].flatMap(([reason, verdict]) =>
    deadStates.map(state => [reason, state, verdict])))('a dead %s pass left %s is started or escalated', (reason, state, verdict) => setup(f => {
    died(f, state);
    f.live.comments = [{ ...clearance(), body: `✅ review — accepted\n\n<!-- reviewed-sha: ${head} -->` }];
    const result = f.tick({ abandon: key => abandonStaleRedTeamRun({ ...key, env: f.env }, { readWitness: () => f.witness() }) });
    expect(result.rows[0]).not.toHaveProperty('settle');
    expect(result.rows[0].action === 'dispatch' || result.rows[0].escalate === true).toBe(true);
  }, { run: stored({ verdict: { verdict } }) }));

  it.each(signers.flatMap(actor => [['before', '2026-12-25T10:00:00Z', 1], ['after', '2026-12-25T11:10:00Z', 0]]
    .map(row => [actor, ...row])))('cleared by %s, a COMMENTED formal review %s the clearance', (actor, _when, submitted_at, runs) => setup(f => {
    signed(f, actor);
    f.live.reviews = [{ state: 'COMMENTED', submitted_at, user: { login: OPERATOR_LOGINS[0], ...restAccount(OPERATOR_LOGINS[0]) }, body: 'a note' }];
    f.tick();
    expect(f.io.runRedTeam).toHaveBeenCalledTimes(runs);
  }));
  it.each(['2026-12-25T10:00:00Z', '2026-12-25T11:10:00Z'])('CHANGES_REQUESTED holds whatever its time: %s', submitted_at => setup(f => {
    f.live.reviews = [{ state: 'CHANGES_REQUESTED', submitted_at, user: { login: OPERATOR_LOGINS[0], ...restAccount(OPERATOR_LOGINS[0]) }, body: 'no' }];
    f.tick();
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
  }));

  it('a clearance signed operator still owes its pass', () => setup(f => {
    f.live.comments = [clearance(head, OPERATOR_LOGINS[0], 'operator')];
    expect(f.tick().dispatched).toHaveLength(1);
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
  }));
  it('the same text from another author starts nothing and clears nothing', () => setup(f => {
    olderStatus(f, noVerdict);
    f.live.comments = [clearance(head, 'outsider')];
    const before = readFileSync(f.path, 'utf8');
    const result = f.tick();
    expect(result.dispatched).toEqual([]);
    expect(result.rows[0].action).not.toBe('clear');
    expect(result.rows[0]).not.toHaveProperty('settle');
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(readFileSync(f.path, 'utf8')).toBe(before);
  }, { run: stored({ verdict: blocking }) }));

  it.each([
    ['cannot be read', w => ({ ...w, newest: null })],
    ['carries no verdict', w => ({ ...w, newest: { ...w.newest, verdict: undefined } })],
  ])('keeps the hold under a clearance when the newest review %s', (_name, edit) => setup(f => {
    olderStatus(f, noVerdict);
    f.controls.editWitness = edit;
    const row = f.tick().rows[0];
    expect(row.action).toBe('skip');
    expect(row).not.toHaveProperty('settle');
  }, { run: stored({ verdict: blocking }) }));
  it.each(signers)('a trusted flag over a needs-human review plus a clearance signed %s settles nothing', actor => setup(f => {
    olderStatus(f, p => { p.trustedAcceptHead = head; });
    signed(f, actor);
    const row = f.tick().rows[0];
    expect(row.action).toBe('skip');
    expect(row).not.toHaveProperty('settle');
  }, { run: stored({ verdict: blocking }) }));
  // The status keeps its needs-human verdict here, so only the clearance hold stands between it and a clear.
  it.each(signers.flatMap(actor => ['cannot be read', 'carries no verdict'].map(name => [name, actor])))(
    'holds a status that keeps needs-human when the newest review %s, cleared by %s', (name, actor) => setup(f => {
      olderStatus(f, () => {});
      signed(f, actor);
      f.controls.editWitness = w => ({ ...w, newest: name === 'cannot be read' ? null : { ...w.newest, verdict: undefined } });
      const row = f.tick().rows[0];
      expect(row.action).toBe('skip');
      expect(row).not.toHaveProperty('settle');
    }, { run: stored({ verdict: blocking }) }));
  it.each(signers)('plans no settlement over a stored review with no verdict, cleared by %s', actor => setup(f => {
    signed(f, actor);
    const row = f.tick().rows[0];
    expect(row).not.toHaveProperty('settle');
    expect(row.action).not.toBe('clear');
  }, { run: stored({ verdict: {} }) }));
  it.each([
    ['a seat', w => ({ ...w, seats: [{ status: 'error' }] })],
    ['an earlier flag', w => ({ ...w, rawWriter: { ...w.rawWriter, parsed: { ...w.rawWriter.parsed,
      loopPayload: { ...w.rawWriter.parsed.loopPayload, operatorClearedHead: head } } } })],
    ['a trusted flag', w => ({ ...w, rawWriter: { ...w.rawWriter, parsed: { ...w.rawWriter.parsed,
      loopPayload: { ...w.rawWriter.parsed.loopPayload, trustedAcceptHead: head } } } })],
    ['a seal', w => ({ ...w, rawWriter: { ...w.rawWriter, parsed: { ...w.rawWriter.parsed, sealedBreaks: ['key'] } } })],
  ])('a discarded status with %s is not a clean start', (_name, change) => setup(f => {
    discard(f);
    const w = readRecoveryWitness({ repo, pr, head, env: f.env, runsDir: f.env.WE_SHARED_RUNS_DIR, readScorecards: () => [] });
    expect(clearedPassStateRefusal(w, head)).toBeNull();
    expect(clearedPassStateRefusal(change(w), head)).not.toBeNull();
  }, { run: stored({ verdict: blocking }) }));

  it.each(['an unreadable loop file', 'a runner that does not know the flag'])(
    'a not-owed answer with %s keeps the hold and goes to a person', name => setup(f => {
      const post = vi.fn(), publishNeedsYou = vi.fn();
      f.io.runRedTeam = vi.fn(() => ({ status: 'not-owed',
        reason: name === 'an unreadable loop file' ? 'the review did not accept' : 'stored verdict needs a human' }));
      f.io.settleRedTeamSkip = input => settleRedTeamSkip({ ...input, io: { env: f.env, log: () => {},
        readComments: () => f.live.comments, postComment: post, publishNeedsYou } });
      expect(f.invoke().redTeam).toMatchObject({ outcome: 'non-policy' });
      expect(post).not.toHaveBeenCalled();
      expect(publishNeedsYou).toHaveBeenCalledOnce();
      const later = f.tick();
      expect(later.dispatched).toEqual([]);
      expect(later.rows[0]).not.toHaveProperty('settle');
    }, { run: stored({ verdict: blocking }) }));

  /** Orders two stored reviews of one head: only the read step's start does. */
  const readAt = startedAt => ({ stepTimings: [{ step: 'read', stepIndex: 0, startedAt }] });
  it('a newer rejecting review arriving after the job read its evidence admits nothing', () => setup(f => {
    const write = f.io.redTeamStatus;
    f.io.redTeamStatus = input => {
      if (input.status === 'queued') f.controls.onExec = () => {
        f.controls.onExec = null;
        writeRun({ ...newRunRecord({ id: 'review-pr-cleared-fixture-2', op: 'review-pr', input: { repo, pr } }),
          ...stored({ verdict: { verdict: 'changes' } }), ...readAt('2026-12-25T11:45:00Z') }, f.env.WE_SHARED_RUNS_DIR);
      };
      return write(input);
    };
    f.invoke();
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(existsSync(f.path)).toBe(false);
  }, { run: { ...stored(), ...readAt('2026-12-25T10:00:00Z') } }));

  const failing = f => vi.fn(() => {
    f.controls.seats.push({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'error' });
    return { status: 'failed', reason: 'provider timeout' };
  });
  it('retries a failed cleared pass once and never a third time', () => setup(f => {
    f.io.runRedTeam = failing(f);
    expect(f.tick().dispatched).toHaveLength(1);
    expect(readRedTeamStatus({ repo, pr, head, env: f.env })).toMatchObject({ result: 'failed' });
    expect(f.tick().dispatched).toHaveLength(1);
    expect(f.io.runRedTeam).toHaveBeenCalledTimes(2);
    expect(readRedTeamStatus({ repo, pr, head, env: f.env })).toMatchObject({ retryCount: 1 });
    expect(f.tick().dispatched).toEqual([]);
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).toHaveBeenCalledTimes(2);
  }));
  it('does not retry a failed cleared pass after the clearance is withdrawn', () => setup(f => {
    f.io.runRedTeam = failing(f);
    f.tick();
    f.live.comments.push(withdrawal());
    expect(f.tick().dispatched).toEqual([]);
    f.invoke();
    expect(f.io.runRedTeam).toHaveBeenCalledOnce();
  }));
  it('a reviewing label owned by someone else runs nothing', () => setup(f => {
    f.live.labels.push('review-status:reviewing');
    f.controls.rows = [{ kind: 'review-job', name: `review-${pr}`, pid: process.pid + 1, pr, repo, state: 'working' }];
    writeJobRecord({ slug: `review-${pr}`, pid: process.pid + 1, pr, repo, cwd: f.root }, f.dir);
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(existsSync(f.path)).toBe(false);
  }));
  it.each([
    ['a clearance of another head', f => { f.live.comments = [clearance('b'.repeat(40))]; }],
    ['an untrusted author', f => { f.live.comments = [clearance(head, 'outsider')]; }],
    ['a withdrawn clearance', f => { f.live.comments.push(withdrawal()); }],
    ['a moved head', f => { f.live.headSha = 'c'.repeat(40); }],
    ['a review:changes label', f => { f.live.labels.push('review:changes'); }],
    ['a formal review hold', f => { f.live.reviews = [{ state: 'CHANGES_REQUESTED', submitted_at: '2026-12-25T11:30:00Z' }]; }],
    ['unreadable evidence', f => { f.io.readRedTeamAcceptEvidence = () => { throw Error('unreadable'); }; }],
    ['a result already on head', f => { f.live.comments.push({ ...clearance(), id: 'IC_3', body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff` }); }],
    ['a stored seal', f => { recordRedTeamStatus({ repo, pr, loopPayload: stored(), status: 'finished', result: 'ran' }, { env: f.env }); }],
    ['a stored status without a result', f => { recordRedTeamStatus({ repo, pr, loopPayload: stored(), status: 'finished', result: 'error' }, { env: f.env }); }],
  ])('the job still runs nothing with %s', (_name, change) => setup(f => {
    change(f);
    const before = existsSync(f.path) ? readFileSync(f.path, 'utf8') : null;
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(existsSync(f.path) ? readFileSync(f.path, 'utf8') : null).toBe(before);
  }));
  it('a flag stored in the review run is not a clearance', () => setup(f => {
    f.live.comments = [];
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(existsSync(f.path)).toBe(false);
  }, { run: stored({ operatorClearedHead: head }) }));
  it('a review that replaced the one read first is not run under its proof', () => setup(f => {
    const read = f.io.readSourceRedTeamWitness;
    f.io.readSourceRedTeamWitness = key => {
      const w = read(key);
      return { ...w, newest: { ...w.newest, verdict: { ...w.newest.verdict, verdict: 'accept' } } };
    };
    expect(f.invoke().outcome).toBe('red-team-not-owed');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
  }));
  it('a clearance withdrawn between the check and the admission admits nothing', () => setup(f => {
    const write = f.io.redTeamStatus;
    f.io.redTeamStatus = input => {
      expect(input.loopPayload.operatorClearedHead).toBe(head);
      f.live.comments.push(withdrawal());
      return write(input);
    };
    expect(f.invoke().outcome).toBe('blocked-on-infra');
    expect(f.io.runRedTeam).not.toHaveBeenCalled();
    expect(existsSync(f.path)).toBe(false);
  }));
});
