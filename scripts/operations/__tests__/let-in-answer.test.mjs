/** The security seat's run-along "could this let somebody in?" answer: asked of one seat, stored, and only a label on it. */
import { afterAll, describe, it, expect } from 'vitest';
import { mkdtempSync, readSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { advance, advanceWhileRunning, rewindRunToStep, runStatus, sanitizeRunFindings, startRun } from '../engine.mjs';
import { buildOutcome } from '../call-log.mjs';
import { outcomePayload, renderOutcome, runOperationCli } from '../cli-adapter.mjs';
import { handleOperationRequest } from '../http-adapter.mjs';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { REVIEW_EFFECTS, REVIEW_PR_OP, REVIEW_JUDGE_SHAPE, SECURITY_LENS, DEFAULT_LENS, SECURITY_JUDGE_MODEL,
  buildReviewJudgeRequest, reviewPrOperation } from '../review-pr.mjs';
import { LET_IN_FINGERPRINT, LET_IN_QUESTION, LET_IN_SCHEMA, readLetIn, withoutRunLetInWay } from '../../lib/let-in-answer.mjs';
import { acceptAnyLetIn, buildJudgeArgv } from '../../lib/judge-spawn.mjs';
import { requireAllProperties, stripNulls } from '../../lib/codex-judge-spawn.mjs';
import { buildLetInReport, readReviewRecords, renderLetInReport, runLetInReport } from '../let-in-report.mjs';
import { newRunRecord } from '../run-record.mjs';
import { createReviewPrSinks } from '../review-pr-io.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';

const MARKER = 'MARKED-WAY-7731';
const HEAD = 'c'.repeat(40);
const CLEAN = { summary: 'nothing blocking', findings: [] };

const readPr = (labels) => ({ pr, repo }) => ({
  state: 'OPEN', comments: [], createdAt: '', headRefName: 'lane/thing', body: 'description',
  detail: { pr, repo, title: 'a parked PR', url: 'https://example.invalid/1', labels,
    humanRequired: labels.includes('review:human'), reviewClass: 'pending', escalationReason: [], diffStat: [] },
  net: { paths: ['docs/notes.md'], base: 'abc123', rev: HEAD, scored: true },
  diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true },
});

/** Drive one whole review, applying every effect to a recorder. */
async function drive(securityAnswer, labels = ['review:pending'], stopAt = null) {
  const registry = createRegistry();
  registry.register(reviewPrOperation({ readPr: readPr(labels), codexAdvisory: true }));
  const store = createMemoryRunStore(), effects = [], requests = {};
  const sinks = Object.fromEntries(Object.values(REVIEW_EFFECTS).map((type) => [type, async (payload) => {
    effects.push({ type, payload });
    return { ok: true };
  }]));
  let run = startRun({ op: REVIEW_PR_OP, id: 'run-let-in', input: { pr: 1, repo: 'web-everything/web-everything' }, registry });
  run = advanceWhileRunning(run, { registry });
  for (let turn = 0; turn < 60; turn += 1) {
    const status = runStatus(run, { registry });
    if (stopAt && status === `awaiting-${stopAt}`) break;
    if (status === 'awaiting-judge') {
      const step = run.pending.step;
      requests[step] = run.pending.request;
      run = advanceWhileRunning(run, { registry, resume: { value: step === 'judgeSecurity' ? securityAnswer : CLEAN } });
    } else if (status === 'awaiting-effect') {
      ({ run } = await applyPendingEffects(run, { sinks, store }));
      run = advanceWhileRunning(run, { registry });
    } else if (status === 'awaiting-confirm') {
      // A `review:human` PR cannot be accepted here; its advisory comment is already out by now.
      run = advance(run, { registry, resume: { value: labels.includes('review:human') ? 'abstain' : 'accept' } });
    } else if (status === 'running') {
      run = advance(run, { registry });
    } else break;
  }
  return { run, effects, requests, registry, status: runStatus(run, { registry }) };
}
const without = ({ letIn: _letIn, ...rest }) => rest;

function legacyAnswer(run, way = MARKER) {
  const saved = structuredClone(run);
  delete saved.private;
  saved.findings.judgeSecurity.letIn = { answer: 'no', way };
  for (const value of [saved.findings.reduce, saved.findings.referralVerdict, saved.verdict]) {
    const { answer, wayNamed: _wayNamed, ...metadata } = value.letIn;
    value.letIn = { answer, way, ...metadata };
  }
  return saved;
}

describe('reading the answer', () => {
  it.each([{}, { findings: null }])('projects a partial run without requiring findings: %j', partial => {
    const run = { op: REVIEW_PR_OP, ...partial, verdict: { letIn: { answer: 'no', way: MARKER } } };
    expect(withoutRunLetInWay(run)).toEqual({ ...run, verdict: { letIn: { answer: 'no', wayNamed: true } } });
    expect(run.verdict.letIn.way).toBe(MARKER);
  });

  it.each([
    ['no', { answer: 'no', way: '' }, { answer: 'no', way: '' }],
    ['yes', { answer: 'yes', way: 'an open route' }, { answer: 'yes', way: 'an open route' }],
    ['yes, no way named', { answer: 'yes', way: '  ' }, { answer: 'yes', way: '  ', remark: 'way missing' }],
    ['yes, way absent', { answer: 'yes' }, { answer: 'yes', way: '', remark: 'way missing' }],
    ['extra keys', { answer: 'no', way: '', other: 1 }, { answer: 'no', way: '' }],
    ['missing', undefined, { answer: 'none', reason: 'missing' }],
    ['null', null, { answer: 'none', reason: 'missing' }],
    ['not an object', 'no', { answer: 'none', reason: 'malformed' }],
    ['a list', ['no'], { answer: 'none', reason: 'malformed' }],
    ['unknown word', { answer: 'maybe', way: '' }, { answer: 'none', reason: 'malformed' }],
    ['wrong type of way', { answer: 'yes', way: 5 }, { answer: 'none', reason: 'malformed' }],
  ])('%s', (_name, letIn, expected) => {
    expect(readLetIn({ ...CLEAN, letIn })).toEqual(expected);
  });

  it('cuts an over-long way', () => {
    expect(readLetIn({ letIn: { answer: 'yes', way: 'x'.repeat(5000) } }).way).toHaveLength(600);
  });
});

describe('the question goes to the security seat only', () => {
  it('leaves every other seat byte for byte as it was, and the field optional', async () => {
    const { run, requests } = await drive(CLEAN);
    const read = run.findings.read;
    const correctness = buildReviewJudgeRequest({ read, lens: DEFAULT_LENS });
    const security = buildReviewJudgeRequest({ read, lens: SECURITY_LENS });
    expect(requests.judge.mandate).toBe(correctness.mandate);
    expect(JSON.stringify(requests.judge.shape)).toBe(JSON.stringify(REVIEW_JUDGE_SHAPE));
    expect(Object.keys(REVIEW_JUDGE_SHAPE.properties)).toEqual(['summary', 'findings']);
    for (const [step, request] of Object.entries(requests)) {
      if (step === 'judgeSecurity') continue;
      expect(JSON.stringify(request)).not.toContain('letIn');
      expect(request.mandate).not.toContain(LET_IN_QUESTION);
    }
    const asked = requests.judgeSecurity;
    expect(asked.mandate).toBe(`${security.mandate}\n\n## One more question\n\n${LET_IN_QUESTION}`);
    expect(asked.input).toBe(security.input);
    expect(asked.shape.required).toEqual(REVIEW_JUDGE_SHAPE.required);
    expect(without(asked.shape.properties)).toEqual(REVIEW_JUDGE_SHAPE.properties);
  });

  it('gives the Claude CLI a field that accepts anything, and leaves other schemas as they were', async () => {
    const { requests } = await drive(CLEAN);
    const schemaOf = (shape) => {
      const argv = buildJudgeArgv({ mandate: 'm', shape, model: 'opus', effort: 'high', budget: 1, sessionId: 'f0000000-0000-4000-8000-000000000000' });
      return argv[argv.indexOf('--json-schema') + 1];
    };
    expect(JSON.parse(schemaOf(requests.judgeSecurity.shape)).properties.letIn).toEqual({ description: LET_IN_SCHEMA.description });
    expect(schemaOf(REVIEW_JUDGE_SHAPE)).toBe(JSON.stringify(REVIEW_JUDGE_SHAPE));
    expect(acceptAnyLetIn(REVIEW_JUDGE_SHAPE)).toBe(REVIEW_JUDGE_SHAPE);
  });

  it('is a typed, nullable field for the strict Codex schema, and a null comes back as missing', async () => {
    const { requests } = await drive(CLEAN);
    const strict = requireAllProperties(requests.judgeSecurity.shape);
    expect(strict.required).toContain('letIn');
    expect(strict.properties.letIn.type).toEqual(['object', 'null']);
    expect(strict.properties.letIn.required).toEqual(['answer', 'way']);
    expect(strict.properties.letIn.properties.answer.type).toBe('string');
    expect(readLetIn(stripNulls({ ...CLEAN, letIn: null }))).toEqual({ answer: 'none', reason: 'missing' });
  });
});

describe('nothing depends on the answer', () => {
  const variants = [
    { answer: 'no', way: '' }, { answer: 'yes', way: MARKER }, { answer: 'maybe' }, `text ${MARKER}`,
    { answer: 'yes', way: MARKER.repeat(400), extra: MARKER },
  ];

  it.each([[['review:pending']], [['review:human']]])('verdict and every other effect are the same with and without it (%s)', async (labels) => {
    const base = await drive(CLEAN, labels);
    expect(base.run.verdict.letIn).toEqual({ answer: 'none', reason: 'missing', question: LET_IN_FINGERPRINT, model: SECURITY_JUDGE_MODEL, effort: 'high' });
    expect(base.effects.length).toBeGreaterThan(0);
    for (const letIn of variants) {
      const other = await drive({ ...CLEAN, letIn }, labels);
      expect(other.status).toBe(base.status);
      expect(without(other.run.verdict)).toEqual(without(base.run.verdict));
      // The one effect a yes adds: the label, ahead of the rest, naming the request and nothing else.
      const added = letIn?.answer === 'no' && !letIn.way ? [] : [{ type: REVIEW_EFFECTS.LET_IN_LABEL, payload: { pr: 1, repo: 'web-everything/web-everything' } }];
      // `base` has no answer, so it carries the label itself.
      expect(other.effects).toEqual([...added, ...base.effects.filter((e) => e.type !== REVIEW_EFFECTS.LET_IN_LABEL)]);
      // Every public comment body and label reason is in the effect payloads; none holds the way.
      const published = JSON.stringify([other.effects, other.run.findings.stageVerdict ?? null]);
      expect(published).not.toContain(MARKER);
      expect(published).not.toContain('letIn');
    }
  });

  it('keeps the answer for this head in the run record, the words apart', async () => {
    const { run } = await drive({ ...CLEAN, letIn: { answer: 'yes', way: MARKER } });
    expect(run.private.judgeSecurity).toEqual({ letIn: { answer: 'yes', way: MARKER } });
    expect(run.verdict.letIn).toEqual({ answer: 'yes', wayNamed: true, question: LET_IN_FINGERPRINT, model: SECURITY_JUDGE_MODEL, effort: 'high' });
    expect(run.findings.read.netBasis.rev).toBe(HEAD);
  });

  it.each(['confirm', 'complete'])('shows the way in no output and no call-log line (%s)', async (at) => {
    const { run } = await drive({ ...CLEAN, letIn: { answer: 'yes', way: MARKER } }, ['review:pending'], at);
    const logged = buildOutcome({ stopped: at, error: null, pending: run.pending, verdict: run.verdict });
    const outcome = { run, stopped: at, applied: [] };
    const shown = JSON.stringify([outcomePayload(outcome), renderOutcome({ outcome }),
      renderOutcome({ outcome, json: true }), logged]);
    expect(shown).not.toContain(MARKER);
  });

  it('drops the kept-apart words when the run goes back before the seat', async () => {
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'yes', way: MARKER } }, ['review:pending'], 'confirm');
    expect(rewindRunToStep(run, { registry, step: 'judgeSecurity' }).private).toEqual({});
  });

  it.each(['mandatoryReferrals', 'reduce'])('keeps a legacy saved answer private when resuming at %s', async (step) => {
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } }, ['review:pending'], 'confirm');
    const saved = legacyAnswer(run);
    const before = JSON.stringify(saved);
    let resumed = rewindRunToStep(saved, { registry, step });
    const store = createMemoryRunStore();
    const sinks = Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => ({ ok: true })]));
    resumed = advanceWhileRunning(resumed, { registry });
    while (runStatus(resumed, { registry }) === 'awaiting-effect') {
      ({ run: resumed } = await applyPendingEffects(resumed, { store, sinks }));
      resumed = advanceWhileRunning(resumed, { registry });
    }
    expect(runStatus(resumed, { registry })).toBe('awaiting-confirm');
    const outcome = { run: resumed, stopped: 'confirm', applied: [] };
    expect(JSON.stringify(outcomePayload(outcome))).not.toContain(MARKER);
    expect(JSON.stringify(renderOutcome({ outcome, json: true }))).not.toContain(MARKER);
    expect(JSON.stringify(buildOutcome({ stopped: 'confirm', verdict: resumed.verdict, pending: resumed.pending }))).not.toContain(MARKER);
    expect(resumed.private.judgeSecurity).toEqual({ letIn: { answer: 'no', way: MARKER } });
    expect(resumed.verdict.letIn).toMatchObject({ answer: 'no', wayNamed: true });
    expect(resumed.effects.some(e => e.type === REVIEW_EFFECTS.LET_IN_LABEL)).toBe(true);
    expect(JSON.stringify(saved)).toBe(before);
  });

  it.each(['confirm', 'complete', 'parked'])('sanitizes a legacy CLI resume (%s)', async (at) => {
    const parked = at === 'parked';
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } }, ['review:pending'], parked ? 'confirm' : at);
    const store = createMemoryRunStore();
    store.write(legacyAnswer(run));
    const out = await runReviewLoopOnce({
      declaration: registry.get(REVIEW_PR_OP), registry,
      argv: [...(parked ? ['--pr=1', '--repo=web-everything/web-everything'] : [`--resume=${run.id}`]), '--json'], store,
      sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => ({ ok: true })])),
      makeJudge: () => async () => { throw new Error('must reuse saved seats'); },
      findResumableRun: () => run.id,
      autoConfirm: () => null, findFiledPrevention: () => null, findFiledRoundCards: () => null,
      findHeldRoundFindings: () => [], advisorySettings: () => ({ value: { mode: 'off' } }),
      readAcceptancePr: () => ({ headRefOid: HEAD, comments: [], labels: ['review:pending'] }),
      appendLearning: () => ({ path: 'fixture-queued-accept.md' }),
    });
    expect(out.stopped).toBe(parked ? 'confirm' : at);
    expect(out.code).toBe(0);
    expect(out.lines.join('\n')).not.toContain(MARKER);
    expect(out.run.private.judgeSecurity.letIn.way).toBe(MARKER);
    expect(out.run.verdict.letIn).toEqual(run.verdict.letIn);
    expect(sanitizeRunFindings(out.run, { registry })).toBe(out.run);
    if (parked) expect(out.run.resumeOf.verdict.letIn).toEqual(run.verdict.letIn);
  });

  it.each(['persist', 'effect'].flatMap(hold => [
    { codexAdvisory: true }, { codexAdvisory: false }, { codexAdvisory: true, correctnessAdvisory: true }, { securitySeat: false },
  ].map(seats => [hold, seats])))('a legacy %s refusal keeps its private answer hidden under roster %j', async (hold, seats) => {
    const { run, registry: savedRegistry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } }, ['review:pending'], 'confirm');
    const saved = legacyAnswer(run);
    const steps = savedRegistry.get(REVIEW_PR_OP).steps;
    const at = '2026-12-01T12:00:00.000Z';
    // The small manual engine driver above does not write CLI step timings; persistence evidence needs them.
    saved.stepTimings = ['read', 'referralVerdict', 'advise'].map(name => ({
      step: name, stepIndex: steps.find(s => s.name === name).index, startedAt: at, finishedAt: at, durationMs: 0,
    }));
    if (hold === 'persist') {
      saved.findings.referralVerdict.pendingReferrals = ['referral-persistence-failed'];
      saved.resumeOf = { persistRetries: 99 };
    } else {
      const stepIndex = steps.find(s => s.name === 'mandatoryReferrals').index;
      saved.cursor = stepIndex;
      saved.pending = { kind: 'effect', step: 'mandatoryReferrals', stepIndex };
      saved.referralEffectResumeAttempts = 99;
    }
    const store = createMemoryRunStore();
    store.write(saved);
    const before = store.read(saved.id);
    const registry = createRegistry();
    const declaration = reviewPrOperation({ readPr: readPr(['review:pending']), minNonClaudeSeats: 0, ...seats });
    registry.register(declaration);
    const mintRunId = () => { throw new Error('must not start a fresh panel'); };
    const out = await runReviewLoopOnce({ declaration, registry, store,
      argv: ['--pr=1', '--repo=web-everything/web-everything', '--json'],
      sinks: {}, makeJudge: () => async () => { throw new Error('must not judge again'); },
      findResumableRun: () => saved.id, mintRunId,
    });
    expect(out).toMatchObject({ code: 2, stopped: 'refused' });
    expect(out.lines.join('\n')).toContain(hold === 'persist' ? 'persist retries are spent' : 'suspended referral resume attempts spent');
    expect(out.lines.join('\n')).not.toContain(MARKER);
    if (out.run) {
      expect(out.run.private.judgeSecurity.letIn.way).toBe(MARKER);
      expect(JSON.stringify(outcomePayload({ run: out.run, stopped: 'refused', applied: [] }))).not.toContain(MARKER);
    } else expect(out.run).toBeNull();
    expect(store.read(saved.id)).toEqual(before);
  });

  it('migrates a blank legacy way without inventing a named way or changing metadata', async () => {
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: '' } });
    const saved = legacyAnswer(run, ' \n ');
    const migrated = advance(saved, { registry });
    expect(migrated.verdict.letIn).toEqual(run.verdict.letIn);
    expect(migrated.findings.reduce.letIn).toEqual(run.findings.reduce.letIn);
    expect(migrated.private.judgeSecurity.letIn.way).toBe(' \n ');
    expect(rewindRunToStep(saved, { registry, step: 'judgeSecurity' }).private).toEqual({});
  });

  it.each(['confirm', 'complete'])('withholds a legacy way through generic CLI and HTTP output (%s)', async at => {
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } }, ['review:pending'], at);
    const store = createMemoryRunStore();
    const saved = legacyAnswer(run);
    store.write(saved);
    const declaration = registry.get(REVIEW_PR_OP);
    const calls = [];
    const callLog = { append: call => calls.push(call) };
    const cli = await runOperationCli({ declaration, registry, store, callLog, argv: [`--resume=${run.id}`, '--json'] });
    expect(cli.stopped).toBe(at);
    expect(JSON.stringify(cli.run)).not.toContain(MARKER);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls)).not.toContain(MARKER);
    expect(buildOutcome(calls[0].source).digest).not.toContain(MARKER);
    expect(cli.lines.join('\n')).not.toContain(MARKER);
    expect(renderOutcome({ outcome: { run: saved, stopped: at, applied: [] }, declaration }).lines.join('\n')).not.toContain(MARKER);
    const http = await handleOperationRequest({ method: 'GET', url: `/operations/review-pr/runs/${run.id}` }, {
      resolve: () => ({ declaration, registry, sinks: {} }), names: () => [REVIEW_PR_OP], newRunId: () => 'unused', store,
    });
    expect(http.status).toBe(200);
    expect(JSON.stringify(http.body)).not.toContain(MARKER);
    expect(http.body.verdict.letIn).toMatchObject({ answer: 'no', wayNamed: true });
    const advanced = await handleOperationRequest({ method: 'POST', url: `/operations/review-pr/runs/${run.id}/advance`, body: {} }, {
      resolve: () => ({ declaration, registry, sinks: {} }), names: () => [REVIEW_PR_OP], newRunId: () => 'unused', store, callLog,
    });
    expect(advanced.status).toBe(200);
    expect(JSON.stringify(advanced.body)).not.toContain(MARKER);
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls)).not.toContain(MARKER);
    expect(buildOutcome(calls[1].source).digest).not.toContain(MARKER);
    expect(store.read(run.id)).toEqual(saved);
  });
});

describe('the label a yes puts on the request', () => {
  const labelled = ({ effects }) => effects.filter((e) => e.type === REVIEW_EFFECTS.LET_IN_LABEL).length;
  const sinkWith = (labelProvider, lines) => createReviewPrSinks({ labelProvider, out: (line) => lines.push(line), env: {} })[REVIEW_EFFECTS.LET_IN_LABEL];
  const payload = { pr: 1, repo: 'web-everything/web-everything' };

  it('is declared for everything but a clear no', async () => {
    expect(labelled(await drive({ ...CLEAN, letIn: { answer: 'yes', way: MARKER } }))).toBe(1);
    expect(labelled(await drive({ ...CLEAN, letIn: { answer: 'yes', way: '' } }))).toBe(1);
    expect(labelled(await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } }))).toBe(1);
    expect(labelled(await drive({ ...CLEAN, letIn: { answer: 'no', way: '' } }))).toBe(0);
    // No answer, an empty one and unreadable ones.
    for (const letIn of [undefined, null, '', 'no idea', { answer: 'not sure', way: '' }, { answer: 'no, unless the flag is on', way: '' }]) {
      expect(labelled(await drive({ ...CLEAN, letIn })), JSON.stringify(letIn)).toBe(1);
    }
  });

  it('is declared again when a run saved with the way in its finding goes back to this step', async () => {
    const { run, registry } = await drive({ ...CLEAN, letIn: { answer: 'no', way: MARKER } });
    const labelsAfter = (letIn) => {
      const saved = structuredClone(run);
      saved.findings.reduce.letIn = letIn;
      const back = advanceWhileRunning(rewindRunToStep(saved, { registry, step: 'mandatoryReferrals' }), { registry });
      return back.effects.filter((e) => e.type === REVIEW_EFFECTS.LET_IN_LABEL).length;
    };
    const { wayNamed: _wayNamed, ...older } = run.findings.reduce.letIn;
    expect(labelsAfter({ ...older, way: MARKER })).toBe(1);
    expect(labelsAfter({ ...older, way: ' ' })).toBe(0);
  });

  it('is created and added, never removed', async () => {
    const calls = [], lines = [];
    const out = await sinkWith({ ensureLabel: (...a) => calls.push(['ensure', a[0], a[1]]), setLabels: (...a) => calls.push(['set', ...a]),
      readLabels: () => [{ name: 'could-let-somebody-in' }] }, lines)(payload);
    expect(out).toEqual({ applied: true });
    expect(calls).toEqual([['ensure', payload.repo, 'could-let-somebody-in'], ['set', payload.repo, 1, { add: 'could-let-somebody-in', remove: [] }]]);
    expect(lines).toEqual([]);
  });

  it('a label that cannot be set leaves the step open, and no error text is said', async () => {
    const secret = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0'].join('');
    for (const message of [`token="a quoted secret ${secret}"`, `deploy_token=${secret}`, `line one\n${secret}\nline three`, secret.slice(0, 18)]) {
      const lines = [];
      const failed = await sinkWith({ ensureLabel: () => {}, setLabels: () => { throw new Error(message); } }, lines)(payload).catch((e) => e);
      expect(failed).toMatchObject({ notApplied: true, message: 'web-everything/web-everything#1 could not set the label could-let-somebody-in' });
      expect(lines).toEqual(['review-pr: web-everything/web-everything#1 could not set the label could-let-somebody-in; it is tried again']);
    }
  });

  it.each([['not there', () => [{ name: 'review:pending' }]], ['unreadable', () => { throw new Error('x'); }]])(
    'a label that is %s when it is read back leaves the step open', async (_name, readLabels) => {
      await expect(sinkWith({ ensureLabel: () => {}, setLabels: () => {}, readLabels }, [])(payload)).rejects.toMatchObject({ notApplied: true });
    });
});

describe('the report', () => {
  const root = mkdtempSync(join(tmpdir(), 'let-in-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const record = (pr, at, letIn, { paths = ['docs/notes.md'], head = HEAD, model = 'opus' } = {}) => ({
    at, run: { op: 'review-pr', input: { pr, repo: 'web-everything/web-everything' },
      telemetry: [{ step: 'judgeSecurity', model, effort: 'high' }],
      verdict: { verdict: 'accept', letIn: { question: 'q1', model: 'opus', effort: 'high', ...letIn } },
      findings: { read: { netChangedFiles: paths, netBasis: { rev: head } } } },
  });
  const row = (pr, findings, extra = {}) => ({ seat: 'red-team', repo: 'web-everything/web-everything', pr, rev: HEAD,
    status: 'ok', durationMs: 120_000, findings, ...extra });
  const broken = { summary: MARKER, failure_scenario: MARKER, category: 'auth', findingClass: 'security-reachable-today', confirmedByRecheck: true };
  const report = () => buildLetInReport({
    records: [
      record(1, 30, { answer: 'no', way: '' }),
      record(2, 20, { answer: 'yes', way: MARKER }, { paths: ['scripts/lib/judge-spawn.mjs'] }),
      record(3, 10, { answer: 'no', way: '' }, { model: 'older-model' }),
      record(4, 5, { answer: 'no', way: '' }),
    ],
    rows: [row(1, [broken]), row(1, []), row(2, [], { tokens: 900 }), row(3, []), null],
  });

  it('lines up answer, path list, red-team result and cost, and lists a no beside a confirmed security break', () => {
    const out = report();
    expect(out.lines.map((l) => [l.request, l.answer, l.pathList])).toEqual([
      ['web-everything/web-everything#1', 'no', 'no way in'],
      ['web-everything/web-everything#2', 'yes', 'way in'],
    ]);
    expect(out.lines[0].cost).toEqual({ minutes: 4 });
    expect(out.lines[1].cost).toEqual({ tokens: 900 });
    expect(out.leftOut).toBe(1);
    expect(out.damaged).toBe(1);
    expect(out.noBesideSecurityBreak).toEqual([{ request: 'web-everything/web-everything#1', head: HEAD }]);
    expect(out.sums).toMatchObject({ heads: 2, no: 1, yes: 1, headsWithSecurityBreak: 1, tokens: 900, minutes: 4 });
  });

  it.each(['confirmedByRecheck', 'confirmed'])('counts a break recorded by %s alone', flag => {
    const { confirmedByRecheck: _drop, ...finding } = broken;
    const out = buildLetInReport({ records: [record(1, 30, { answer: 'no', way: '' })],
      rows: [row(1, [{ ...finding, confirmedByRecheck: false, [flag]: true }])] });
    expect(out.sums).toMatchObject({ headsWithSecurityBreak: 1 });
  });

  it('orders answers by when the security seat answered, not by when the file was last written', () => {
    const dir = mkdtempSync(join(root, 'order-'));
    const save = (id, answeredAt, writtenAt, model) => {
      const path = join(dir, `review-pr-${id}.json`);
      writeFileSync(path, JSON.stringify({ ...newRunRecord({ id: `review-pr-${id}`, op: 'review-pr',
        input: { pr: 1, repo: 'web-everything/web-everything' } }),
        stepTimings: [{ step: 'judgeSecurity', stepIndex: 2, startedAt: answeredAt, finishedAt: answeredAt, durationMs: 0 }],
        telemetry: [{ step: 'judgeSecurity', model, effort: 'high' }],
        verdict: { letIn: { question: 'q1', answer: 'no' } }, findings: { read: { netBasis: { rev: HEAD } } } }));
      utimesSync(path, new Date(writtenAt), new Date(writtenAt));
    };
    save('old', '2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z', 'older-model');
    save('new', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', 'opus');
    const at = (found) => found.records.map((r) => r.run.telemetry[0].model).sort();
    expect(buildLetInReport({ records: readReviewRecords(dir).records, rows: [row(1, [])] }).counted.model).toBe('opus');
    expect(at(readReviewRecords(dir, { since: Date.parse('2026-01-15T00:00:00Z') }))).toEqual(['opus']);
  });

  it('keeps only the small answer part of each record it reads', () => {
    const dir = mkdtempSync(join(root, 'slim-'));
    writeFileSync(join(dir, 'review-pr-a.json'), JSON.stringify({ ...newRunRecord({ id: 'review-pr-a', op: 'review-pr' }),
      findings: { read: { netBasis: { rev: HEAD }, diff: MARKER }, reduce: { text: MARKER } }, private: { judgeSecurity: { letIn: { way: MARKER } } } }));
    expect(JSON.stringify(readReviewRecords(dir).records)).not.toContain(MARKER);
  });

  it('reads bounded record byte ranges, including when a file grows after the size check', () => {
    const dir = mkdtempSync(join(root, 'ranges-'));
    const path = join(dir, 'review-pr-a.json');
    const source = JSON.stringify(newRunRecord({ id: 'review-pr-a', op: 'review-pr' }));
    writeFileSync(path, source);
    const ranges = [];
    let grow = false;
    const read = (fd, buffer, offset, length, position) => {
      if (grow) { grow = false; writeFileSync(path, `${source}${' '.repeat(1024 * 1024)}`); }
      const bytes = readSync(fd, buffer, offset, length, position);
      ranges.push({ position, length, bytes });
      return bytes;
    };
    const limits = { records: 1, recordBytes: Buffer.byteLength(source) + 16 };
    expect(readReviewRecords(dir, { limits, read }).records).toHaveLength(1);
    expect(ranges.length).toBeGreaterThan(0);
    expect(ranges.reduce((n, r) => n + r.bytes, 0)).toBe(Buffer.byteLength(source));
    ranges.length = 0;
    grow = true;
    expect(readReviewRecords(dir, { limits, read })).toMatchObject({ records: [], damaged: 1 });
    expect(ranges.reduce((n, r) => n + r.bytes, 0)).toBe(limits.recordBytes + 1);
    expect(ranges.every(r => r.position + r.length <= limits.recordBytes + 1)).toBe(true);
    ranges.length = 0;
    expect(readReviewRecords(dir, { limits, read })).toMatchObject({ records: [], damaged: 1 });
    expect(ranges).toEqual([]);
  });

  it('reads each head once, and counts a row with an unreadable identity as damaged', () => {
    let reads = 0;
    const counted = { ...row(1, []), get status() { reads += 1; return 'ok'; } };
    const answers = [record(1, 30, { answer: 'no', way: '' }), record(1, 20, { answer: 'no', way: '' })];
    const once = buildLetInReport({ records: answers.slice(0, 1), rows: [counted] });
    const first = reads;
    reads = 0;
    buildLetInReport({ records: answers, rows: [counted] });
    expect(reads).toBe(first);
    const bad = buildLetInReport({ records: answers, rows: [row(1, []), row({ toString: null }, []), row(1, [], { repo: { toString: 1 } })] });
    expect(bad.damaged).toBe(2);
    expect(bad.lines).toHaveLength(once.lines.length);
  });

  it('prints neither way nor finding texts', () => {
    const out = report();
    for (const text of [JSON.stringify(out), renderLetInReport(out)]) expect(text).not.toContain(MARKER);
  });

  it.each(['invalid', '', ' ', 'NaN', 'Infinity', NaN, Infinity, -Infinity, 0, -1, 1.5, null, true])(
    'counts an invalid PR identity as damaged while preserving valid rows (%s)', pr => {
      const out = buildLetInReport({ records: [record(1, 30, { answer: 'no' }),
        record(pr, 40, { answer: 'yes' }, { model: 'newer-invalid-model' })], rows: [row(pr, []), row('1', [])] });
      expect(out.damaged).toBe(2);
      expect(out.lines).toHaveLength(1);
      expect(out.lines[0].request).toBe('web-everything/web-everything#1');
      expect(out.counted.model).toBe('opus');
    });

  it('reads the run folder and the usage records, skips a damaged record, and refuses an unknown flag', () => {
    writeFileSync(join(root, 'review-pr-broken.json'), '{not json');
    // No usage-record file under this state root: an empty store.
    const env = { OPERATION_RUNS_DIR: root, CONVEYOR_STATE_ROOT: root };
    const out = runLetInReport(['--json'], env);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.text)).toMatchObject({ damaged: 1, lines: [] });
    expect(runLetInReport(['--nope'], env).code).toBe(2);
  });
});
