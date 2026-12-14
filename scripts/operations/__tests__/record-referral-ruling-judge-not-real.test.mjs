import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const preferences = vi.hoisted(() => ({ prefs: {}, errors: [], operatorRoot: '' }));
vi.mock('../../lib/handoff-path.mjs', () => ({ handoffHome: () => preferences.operatorRoot }));
vi.mock('../../lib/policy-cascade.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readPlatformPreferences: () => structuredClone(preferences),
    platformPreference: key => structuredClone(preferences.prefs[key]),
    cascadePolicy: (key, tool, options) => actual.resolveCascade({ ...options, policy: undefined,
      platform: options.platform ?? preferences.prefs[key], tool, operatorOverride: {}, capacityLeaves: [] }) };
});
vi.mock('../../lib/github-app-identity.mjs', async importOriginal => ({ ...await importOriginal(), readBotLogins: () => ['web-everything'] }));
vi.mock('../../lib/review-settings.mjs', async importOriginal => ({ ...await importOriginal(),
  resolveReviewSettings: () => ({ autoPolicyRespectsNotReal: true }), resolveReviewSettingSource: () => 'fixture' }));
vi.mock('../../lib/restack-equivalence.mjs', () => ({ isRestackOf: () => false }));
import * as core from '../../lib/jury-core.mjs';
import * as marker from '../../lib/marker-authorship.mjs';
import * as writer from '../record-referral-ruling.mjs';
import { createRecordReferralRulingReader, createRecordReferralRulingSinks } from '../record-referral-ruling-io.mjs';
import { projectReads } from '../engine.mjs';
import { currentActorId } from '../../lib/review-independence.mjs';
import { ignoredRulings } from '../../lib/ruling-ledger.mjs';
import { falseFindingsForPr } from '../coroner-false-findings.mjs';
import { shapeReadFinding } from '../review-pr.mjs';

const repo = 'example/project', pr = 7, head = 'a'.repeat(40), nextHead = 'b'.repeat(40);
const at = '2026-12-14T18:00:00Z';
const authorBody = '<!-- authored-by-actor: author-session -->';
const dirs = [];
const comment = (body, login = 'web-everything') => ({ body, author: { login }, createdAt: at, updatedAt: at });
const gate = (over = {}) => ({ repo, pr, head, body: authorBody, stampPolicy: 'strict', cardReadable: () => true,
  judgePolicy: () => ({ enabled: true, actor: marker.JUDGE_ACTOR }), judgeNotRealGate: () => 'evidence-required', ...over });

function fixture({ finding = {}, env: envOver = {}, input: inputOver = {}, verdict = 'agree', reviewerRulings = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bound-referral-'));
  dirs.push(root);
  const env = { CLAUDE_CODE_SESSION_ID: 'judge-session', WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json'),
    WE_OPERATOR_SETTINGS: join(preferences.operatorRoot, 'operator-settings.json'), ...envOver };
  writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
  const f = { file: 'scripts/lib/review-red-team-on-skip.mjs', line: 7, summary: 'failure on the live path',
    verdict: 'CONFIRMED', impactIfUnfixed: 'broken', category: 'correctness', ...finding };
  const seat = finding.seat ?? 'judgeCorrectnessAdvisory';
  const runId = 'review-pr-fixture';
  const key = core.referralFindingKey(seat, f);
  const record = { version: 1, repo, pr, head, runId, reviewer: core.mandatoryReferralReviewer(runId), authorBody,
    attempted: true, referrals: [{ key, seat, original: f, finding: core.normalizeFinding(f) }],
    rulings: reviewerRulings.map((result, i) => ({ id: `reviewer-${i}`, key, reviewerId: core.mandatoryReferralReviewer(runId).id,
      lens: 'correctness', result, rationale: 'observed', evidence: ['probe'] })) };
  const subject = { runId, key, file: f.file, line: f.line };
  const evidence = { command: 'probe live head', output: 'reproduction failed', headSha: head, handler: 'scripts/handler.mjs:7',
    provingTest: 'handler rejects the input', repo, pr, judgeRunId: currentActorId(env), findings: [subject] };
  const evidenceFile = join(root, 'evidence.json');
  const saveEvidence = () => writeFileSync(evidenceFile, JSON.stringify(evidence));
  saveEvidence();
  const thread = { headRefOid: head, body: authorBody, createdAt: at, comments: [comment(core.renderReferralRecord(record))] };
  const binding = { commits: [{ messageBody: 'Claude-Session: builder-session' }], files: [{ path: 'scripts/lib/protected-path-floor.mjs' }] };
  const identity = { login: 'web-everything', type: 'Bot' };
  const readJson = vi.fn(args => {
    if (args[0] === 'api' && args[1] === 'user') return structuredClone(identity);
    if (args[0] === 'pr' && args[1] === 'view') return structuredClone(args.at(-1) === 'commits,files' ? binding : thread);
    throw new Error(`unexpected IO: ${JSON.stringify(args)}`);
  });
  const log = vi.fn(), events = [], posted = [];
  const confirm = vi.fn(async () => ({ verdict }));
  const land = vi.fn(() => { throw new Error('card filing must not happen'); });
  const reader = createRecordReferralRulingReader({ root, env, readJson, readFile: readFileSync, now: () => at,
    assertFresh: () => {}, readable: () => false, changedLines: () => { throw new Error('unexpected git'); }, log });
  const appendEvents = vi.fn(async rows => events.push(...rows));
  const release = vi.fn(() => true), acquireJudgeLease = vi.fn(() => ({ ok: true, handle: { release } }));
  const sinks = createRecordReferralRulingSinks({ root, env, readJson, now: () => at, warn: log,
    judgeConfirm: confirm, landRulingCard: land, readable: () => false,
    appendEvents, acquireJudgeLease,
    post: (_repo, _pr, body) => { posted.push(body); thread.comments.push(comment(body)); },
    readAllComments: () => structuredClone(thread.comments), removeComment: () => { throw new Error('unexpected deletion'); } });
  const input = { repo, pr, finding: 'all-open', ruling: 'not-real', actor: marker.JUDGE_ACTOR, asJudge: true,
    evidenceFile, channel: 'fixture', reason: 'Live reproduction disproved this finding', sendBack: false, ...inputOver };
  const operation = writer.recordReferralRulingOperation({ readRulingContext: reader });
  const view = { input, findings: {} };
  const run = async () => {
    for (const { name, step } of operation.steps) {
      const projected = projectReads(view, step.reads);
      if (step.fn) { view.findings[name] = await step.fn(projected); if (name === 'plan') view.verdict = view.findings[name]; }
      else {
        const results = [];
        for (const effect of step.effects(projected)) results.push({ result: await sinks[effect.type](effect.payload) });
        view.findings[name] = { effects: results };
      }
    }
    return view.verdict;
  };
  return { root, env, input, record, subject, evidence, evidenceFile, saveEvidence, thread, binding, identity,
    reader, sinks, run, view, events, posted, confirm, land, readJson, log, appendEvents, acquireJudgeLease, release };
}

function boundRecord(h) {
  return { version: 1, repo, pr, head, actor: marker.JUDGE_ACTOR, channel: 'fixture', reason: marker.JUDGE_ATTRIBUTION,
    at, clearerId: 'judge-session', rulings: [{ runId: h.subject.runId, key: h.subject.key, result: 'not-real', lens: 'correctness' }],
    judgeEvidence: { ...h.evidence, mode: 'evidence-required', confirm: 'agree',
      evidenceSha256: createHash('sha256').update(readFileSync(h.evidenceFile)).digest('hex'), delegation: 'delivery.redTeamRulingDelegation' } };
}
const payload = r => ({ repo: r.repo, pr: r.pr, head: r.head, actor: r.actor, channel: r.channel,
  rulings: r.rulings.map(({ runId, key, result, supersedes }) => ({ runId, key, result,
    ...(supersedes?.length ? { supersedes: [...supersedes] } : {}) })), body: core.buildOperatorRulingComment(r) });

const operatorSetting = value => ({ delivery: { judgeNotRealMode: { value, quote: 'Enable the bound evidence route', setAt: at } } });
beforeEach(() => {
  preferences.prefs = {}; preferences.errors = [];
  preferences.operatorRoot = mkdtempSync(join(tmpdir(), 'judge-operator-'));
  dirs.push(preferences.operatorRoot);
  writeFileSync(join(preferences.operatorRoot, 'operator-settings.json'), JSON.stringify(operatorSetting('evidence-required')));
});
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });

describe('S2.0 bound acting judge not-real', () => {
  it.each(['absent', 'missing file', 'malformed', 'off'])('AUDIT-1 requires recorded operator opt-in: %s', async state => {
    const h = fixture(), file = h.env.WE_OPERATOR_SETTINGS;
    if (state === 'missing file') rmSync(file);
    else writeFileSync(file, state === 'malformed' ? '{' : JSON.stringify(state === 'off' ? operatorSetting('off') : {}));
    preferences.prefs.judgeNotReal = { judgeNotRealMode: 'evidence-required' };
    let mode;
    try { mode = marker.readJudgeNotRealGateMode({ env: { ...h.env, WE_JUDGE_NOT_REAL_MODE: 'evidence-required' }, log: h.log }); }
    catch (error) { expect(error.message).toMatch(/operator|opt-in/); }
    expect(mode).not.toBe('evidence-required');
    await expect(h.run()).rejects.toThrow(/operator|opt-in|evidence-required/);
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it.each(['agree', 'disagree', 'unsure', 'error'])('AUDIT-2 direct post verifies a real confirmation: %s', async verdict => {
    const h = fixture({ verdict });
    if (verdict === 'error') h.confirm.mockRejectedValue(new Error('confirm failed'));
    const action = h.sinks[writer.OPERATOR_RULING_POST_EFFECT](payload(boundRecord(h)));
    if (verdict === 'agree') await expect(action).resolves.toMatchObject({ posted: true });
    else {
      await expect(action).rejects.toThrow(/confirmation did not agree/);
      expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
    }
    expect(h.confirm).toHaveBeenCalledTimes(1);
  });
  it.each([
    { category: 'security/injection' }, { findingClass: 'security' }, { alsoClasses: ['security'] },
    { seat: 'judgeSecurity' }, { file: 'scripts/lib/protected-path-floor.mjs' },
    { file: 'we:scripts/lib/jury-core.mjs' }, { file: '/checkout/scripts/lib/protected-path-floor.mjs' },
    { category: '' }, { findingClass: 'coverage' }, { securityReachableToday: true },
  ])('AUDIT-3 gate checks the referral despite a correctness ruling lens: %j', finding => {
    const h = fixture({ finding }), r = boundRecord(h);
    const operatorRulings = core.readOperatorRulings([comment(core.buildOperatorRulingComment(r))], gate()).rulings;
    const state = core.referralRecordState(h.record, { ...gate(), operatorRulings });
    expect(state.pending).toContain(h.subject.key); expect(state.rulings).toEqual([]);
    expect(core.mandatoryReferralState([...h.thread.comments, comment(core.buildOperatorRulingComment(r))], gate()).pendingFindings).not.toEqual([]);
  });
  it.each(['file', 'line'])('AUDIT-4 gate binds evidence %s to the actual referral', coordinate => {
    const h = fixture(), r = boundRecord(h);
    r.judgeEvidence.findings[0][coordinate] = coordinate === 'file' ? 'scripts/other.mjs' : 99;
    const operatorRulings = core.readOperatorRulings([comment(core.buildOperatorRulingComment(r))], gate()).rulings;
    expect(core.referralRecordState(h.record, { ...gate(), operatorRulings }).pending).toContain(h.subject.key);
  });
  it.each(['', '<!-- authored-by-actor: judge-session -->', undefined])('AUDIT-5 gate uses live author body %s over saved stamp', body => {
    const h = fixture(), r = boundRecord(h);
    const operatorRulings = core.readOperatorRulings([comment(core.buildOperatorRulingComment(r))], gate()).rulings;
    expect(core.referralRecordState(h.record, { ...gate({ body }), operatorRulings }).pending).toContain(h.subject.key);
    expect(core.mandatoryReferralState([...h.thread.comments, comment(core.buildOperatorRulingComment(r))], gate({ body })).pendingFindings).not.toEqual([]);
  });
  it.each(['all', 'one'])('AUDIT-6 refuses %s unidentified builder commits', async which => {
    const h = fixture();
    if (which === 'all') h.binding.commits = [{ messageBody: 'no session' }];
    else h.binding.commits.push({ messageBody: 'no session' });
    await expect(h.run()).rejects.toThrow(/builder session|binding/);
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it.each(['/checkout/scripts/lib/protected-path-floor.mjs', 'we:scripts/lib/jury-core.mjs',
    'we:scripts/lib/settings-registry-metadata.d/floor.mjs'])('AUDIT-7 normalizes protected citation %s', async file => {
    const h = fixture({ finding: { file } });
    await expect(h.run()).rejects.toThrow(/excluded|protected/);
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it.each(['scripts/lib/judge-spawn.mjs', 'scripts/lib/policy-cascade.mjs'])('AUDIT-8 refuses self-route dependency %s', async path => {
    const h = fixture(); h.binding.files.push({ path });
    await expect(h.run()).rejects.toThrow(/own route/);
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it('AUDIT-9 judge evidence cannot back an operator superseded advisory referral', () => {
    const h = fixture(), r = boundRecord(h), source = h.record.referrals[0];
    const f = { ...source.original, summary: 'additional advisory outside evidence' };
    const key = core.referralFindingKey(source.seat, f);
    const other = { ...h.record, referrals: [{ ...source, key, original: f, finding: core.normalizeFinding(f) }],
      superseded: [{ key, by: { operator: true, runId: h.record.runId, key: source.key }, reason: core.REFERRAL_SUPERSEDE_REASON }] };
    expect(core.validateReferralRecord(other)).toBe(true);
    const operatorRulings = core.readOperatorRulings([comment(core.buildOperatorRulingComment(r))], gate()).rulings;
    expect(core.referralRecordState(other, { ...gate(), operatorRulings }).pending).toContain(key);
  });
  it.each(['invalid-mode', '', 'OPEN'])('AUDIT-10 invalid environment mode refuses: %s', value => {
    const h = fixture();
    expect(() => marker.readJudgeNotRealGateMode({ env: { ...h.env, WE_JUDGE_NOT_REAL_MODE: value }, log: h.log })).toThrow(/invalid/);
  });
  it('AUDIT-2 confirmation receipt cannot be replayed on another PR with identical head and findings', async () => {
    const h = fixture(), read = h.reader(h.input);
    const plan = writer.planJudgeRuling(read, h.input, r => r.open);
    await h.sinks['github.referral-ruling-file-card-judge']({ ...plan, repo, pr });
    h.confirm.mockResolvedValue({ verdict: 'disagree' });
    const record = boundRecord(h); record.pr++; record.judgeEvidence.pr++;
    h.thread.comments = [comment(core.renderReferralRecord({ ...h.record, pr: record.pr }))];
    await expect(h.sinks[writer.OPERATOR_RULING_POST_EFFECT](payload(record))).rejects.toThrow(/confirmation did not agree/);
    expect(h.confirm).toHaveBeenCalledTimes(2); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it('AUDIT-1 oversized operator settings refuse with record-decision fallback', async () => {
    const h = fixture();
    writeFileSync(h.env.WE_OPERATOR_SETTINGS, ' '.repeat(4 * 1024 * 1024 + 1));
    await expect(h.run()).rejects.toThrow(/oversized operator settings; use record-decision/);
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it('JN1 a bound judge not-real on a correctness referral is recorded and counted by the gate', async () => {
    const h = fixture();
    const plan = await h.run();
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.posted).toEqual([plan.body]);
    expect(plan.record.judgeEvidence).toEqual(boundRecord(h).judgeEvidence);
    expect(h.events).toHaveLength(1);
    expect(h.events[0].actor).toMatchObject({ declared: marker.JUDGE_ACTOR, session: 'judge-session' });
    expect(h.events[0].actor.channel).toMatch(/^delegated:delivery.redTeamRulingDelegation evidence:[a-f0-9]{12}; Ruled by acting judge/);
    expect(core.mandatoryReferralState(h.thread.comments, gate()).pendingFindings).toEqual([]);
  });
  it('JN12 a busy or unreadable ruling lock refuses before any write', async () => {
    for (const failure of ['busy', 'unreadable']) {
      const h = fixture();
      h.acquireJudgeLease.mockImplementation(() => { if (failure === 'unreadable') throw new Error('unreadable lock'); return { ok: false, reason: 'busy' }; });
      await expect(h.run()).rejects.toThrow(/lock|busy/); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
    }
  });
  it('JN2 stale evidence refuses before confirmation', async () => {
    const h = fixture(); h.evidence.headSha = nextHead; h.saveEvidence();
    await expect(h.run()).rejects.toThrow('stale or invalid evidence head');
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it('JN2 moving the head after the clearing append refuses the post and reverts to hold', async () => {
    const h = fixture();
    h.appendEvents.mockImplementation(async rows => {
      h.events.push(...rows);
      if (rows.some(r => r.ruling === 'not-real')) h.thread.headRefOid = nextHead;
    });
    await expect(h.run()).rejects.toThrow(/head.*moved|head.*changed/i);
    expect(h.posted).toEqual([]); expect(h.events.map(r => r.ruling)).toEqual(['not-real', 'block']);
  });
  it('JN2 moving the head during confirmation refuses before any write', async () => {
    const h = fixture(); h.confirm.mockImplementation(async () => {
      h.thread.headRefOid = nextHead; h.thread.comments = [comment(core.renderReferralRecord({ ...h.record, head: nextHead }))];
      return { verdict: 'agree' };
    });
    await expect(h.run()).rejects.toThrow(/head.*changed/); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it.each([
    ['another session', h => { h.evidence.judgeRunId = 'another'; }],
    ['empty session', h => { h.env.CLAUDE_CODE_SESSION_ID = ''; }],
    ['author session', h => { h.thread.body = '<!-- authored-by-actor: judge-session -->'; }],
    ['builder session', h => { h.binding.commits[0].messageBody = 'Claude-Session: judge-session'; }],
    ['missing stamp', h => { h.thread.body = ''; }],
    ['unreadable commits', h => { h.binding.commits = null; }],
    ['disabled policy', () => { preferences.prefs.judgeActor = { enabled: false }; }],
    ['operator poster', h => { h.identity.login = 'chalbert'; }],
  ])('JN3 refuses %s before the confirm', async (_name, mutate) => {
    const h = fixture(); mutate(h); h.saveEvidence();
    await expect(h.run()).rejects.toThrow();
    expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it.each([
    ['PR', e => { e.pr++; }], ['repo', e => { e.repo = 'other/repo'; }],
    ['extra finding', e => { e.findings.push({ ...e.findings[0], key: 'extra' }); }],
    ['missing finding', e => { e.findings = []; }], ['run', e => { e.findings[0].runId = 'other'; }],
    ['key', e => { e.findings[0].key = 'other'; }], ['file', e => { e.findings[0].file = 'other.mjs'; }],
    ['line', e => { e.findings[0].line++; }], ['extra key', e => { e.extra = true; }],
  ])('JN4 refuses replayed %s evidence', async (_name, mutate) => {
    const h = fixture(); mutate(h.evidence); h.saveEvidence();
    await expect(h.run()).rejects.toThrow(); expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it.each([
    ['no evidence', r => { delete r.judgeEvidence; }], ['confirm', r => { r.judgeEvidence.confirm = 'unsure'; }],
    ['mode', r => { r.judgeEvidence.mode = 'open'; }], ['head', r => { r.judgeEvidence.headSha = nextHead; }],
    ['session', r => { r.judgeEvidence.judgeRunId = 'different'; }],
    ['finding', r => { r.judgeEvidence.findings[0].key = 'different'; }],
    ['mixed rows', r => { r.rulings.push({ ...r.rulings[0], key: 'different', result: 'block' }); }],
  ])('JN5 rejects forged gate record: %s', (_name, mutate) => {
    const h = fixture(), r = boundRecord(h); mutate(r);
    expect(core.validateOperatorRuling(r)).toBe(false);
    const body = `## Operator ruling\n\n<!-- ${core.OPERATOR_RULING_MARKER}: ${Buffer.from(JSON.stringify(r)).toString('base64')} -->`;
    expect(core.readOperatorRulings([comment(body)], gate()).rulings).toEqual([]);
    expect(core.mandatoryReferralState([...h.thread.comments, comment(body)], gate()).pendingFindings).not.toEqual([]);
  });
  it.each(['chalbert', 'outside'])('JN5 ignores a judge clearance posted by %s', login => {
    const h = fixture();
    expect(core.readOperatorRulings([comment(core.buildOperatorRulingComment(boundRecord(h)), login)], gate()).rulings).toEqual([]);
  });
  it.each(['off', 'unreadable', 'security'])('JN5 holds when the gate is %s', mode => {
    const h = fixture(), r = boundRecord(h);
    if (mode === 'security') r.rulings[0].lens = 'judgeSecurity';
    const options = gate({ judgeNotRealGate: () => { if (mode === 'unreadable') throw new Error('unreadable'); return mode === 'off' ? 'off' : 'evidence-required'; } });
    expect(core.mandatoryReferralState([...h.thread.comments, comment(core.buildOperatorRulingComment(r))], options).pendingFindings).not.toEqual([]);
  });
  it.each(['', '<!-- authored-by-actor: judge-session -->'])('JN5 gate requires independent author stamp %s', body => {
    const h = fixture(), r = boundRecord(h), rec = { ...h.record, authorBody: body };
    const comments = [comment(core.renderReferralRecord(rec)), comment(core.buildOperatorRulingComment(r))];
    expect(core.mandatoryReferralState(comments, gate({ body })).pendingFindings).not.toEqual([]);
  });
  it.each(['chalbert', 'auto-policy', marker.JUDGE_ACTOR])('JN6 collisions with %s ignore the judge in either order and aggregated reads', actor => {
    const h = fixture(), judge = comment(core.buildOperatorRulingComment(boundRecord(h)));
    const other = { ...boundRecord(h), actor, rulings: [{ ...boundRecord(h).rulings[0], result: 'block' }] };
    delete other.judgeEvidence;
    const block = comment(core.buildOperatorRulingComment(other), actor === 'chalbert' ? actor : 'web-everything');
    const baseline = core.mandatoryReferralState([...h.thread.comments, block], gate());
    for (const order of [[block, judge], [judge, block]]) {
      const result = core.mandatoryReferralState([...h.thread.comments, ...order], gate());
      expect(result.blocked).toEqual(baseline.blocked); expect(result.pending).toEqual(baseline.pending);
      const operatorRulings = order.flatMap(c => core.readOperatorRulings([c], gate()).rulings);
      expect(core.referralRecordState(h.record, { ...gate(), operatorRulings }).blocked).toEqual(baseline.blocked);
    }
  });
  it('JN7 judge rows never back a carry or retire advisory duplicates', () => {
    const h = fixture(), r = boundRecord(h);
    const operatorRulings = core.readOperatorRulings([comment(core.buildOperatorRulingComment(r))], gate()).rulings;
    const carried = { key: h.subject.key, result: 'not-real', from: { head, runId: h.subject.runId, key: h.subject.key } };
    expect(core.carriedBackingHolds(carried, { repo, pr, operatorRulings })).toBeNull();
    expect(core.carriedActor(carried, { operatorRulings })).not.toBe('operator');
    const other = { ...h.record.referrals[0], key: 'different' };
    expect(core.findSupersedingNotReal(other, { records: [h.record], operatorRulings, head, repo, pr })).toBeNull();
    const fresh = { ...h.record, head: nextHead, runId: 'fresh-run', reviewer: core.mandatoryReferralReviewer('fresh-run') };
    expect(core.mandatoryReferralState([...h.thread.comments, comment(core.buildOperatorRulingComment(r)), comment(core.renderReferralRecord(fresh))], gate({ head: nextHead })).pendingFindings).not.toEqual([]);
  });
  it('JN8 a judge clearance never retires a reviewer block on an older head', () => {
    const h = fixture({ reviewerRulings: ['block'] });
    const fresh = { ...h.record, head: nextHead, runId: 'fresh-run', reviewer: core.mandatoryReferralReviewer('fresh-run'), rulings: [] };
    const comments = [...h.thread.comments, comment(core.renderReferralRecord(fresh))];
    const state = list => ignoredRulings({ headRefOid: nextHead, comments: list }, { humanAt: 2, restackOf: () => false });
    const baseline = state(comments);
    expect(baseline.matches).toHaveLength(1);
    expect(state([...comments, comment(core.buildOperatorRulingComment(boundRecord(h)))])).toEqual(baseline);
  });
  it.each([
    { findingClass: 'security' }, { category: 'security/injection' }, { findingClass: 'correctness', category: 'security/injection' },
    { findingClass: 'coverage' }, { findingClass: 'correctness', alsoClasses: ['coverage'] }, { seat: 'judgeSecurity' },
    { category: '' }, { securityReachableToday: true }, { file: 'scripts/merge.mjs' },
    ...['protected-path-floor.mjs', 'guard-path-floor.mjs', 'settings-registry.mjs', 'settings-registry-metadata.d/floor.mjs',
      'jury-core.mjs', 'marker-authorship.mjs', 'ruling-ledger.mjs', 'verdict-ledger.mjs', 'review-independence.mjs',
      'operator-identity.mjs', 'codex-judge-spawn.mjs', 'delivery-platform-preferences.json'].map(f => ({ file: `scripts/lib/${f}` })),
    { file: 'scripts/settings/review.json' }, { file: 'service.plist' }, { file: 'scripts/operations/record-referral-ruling-io.mjs' },
  ])('JN9 refuses protected or conflicting classification %j', async finding => {
    const h = fixture({ finding }); await expect(h.run()).rejects.toThrow(); expect(h.confirm).not.toHaveBeenCalled();
  });
  it('JN9 normalized equal classifications are eligible; changing route code is not', async () => {
    const good = fixture({ finding: { findingClass: 'Correctness', category: 'correctness ' } });
    await good.run(); expect(good.posted).toHaveLength(1);
    const bad = fixture(); bad.binding.files.push({ path: 'scripts/lib/jury-core.mjs' });
    await expect(bad.run()).rejects.toThrow(); expect(bad.confirm).not.toHaveBeenCalled();
  });
  it.each(['open', 'disagree', 'unsure', 'error'])('JN10 %s never files a card or drops a finding', async mode => {
    const h = fixture({ verdict: mode });
    if (mode === 'open') preferences.prefs.judgeNotReal = { judgeNotRealMode: 'open' };
    if (mode === 'error') h.confirm.mockRejectedValue(new Error('confirmation unavailable'));
    await expect(h.run()).rejects.toThrow(mode === 'open' ? /evidence-required/ : /judge confirmation did not agree; the finding stays held; no card filed/);
    expect(h.land).not.toHaveBeenCalled(); expect(h.posted).toEqual([]); expect(h.events).toEqual([]);
  });
  it.each(['card', 'grant', 'approval', 'clear-human', 'accept'])('JN11 other judge ruling %s stays refused', ruling => {
    expect(() => writer.planOperatorRuling({}, { actor: marker.JUDGE_ACTOR, ruling }))
      .toThrow(`judge ${ruling} is refused in v1; operator-only`);
  });
  it('JN12 an unmodified direct-effect payload posts and records the bound ruling', async () => {
    const h = fixture(), r = boundRecord(h), p = payload(r);
    await expect(h.sinks[writer.OPERATOR_RULING_POST_EFFECT](p)).resolves.toMatchObject({ posted: true, head });
    expect(p.rulings).toEqual([{ runId: h.subject.runId, key: h.subject.key, result: 'not-real' }]);
    expect(h.appendEvents).toHaveBeenCalledTimes(1);
    expect(h.events).toHaveLength(1);
    expect(h.events[0]).toMatchObject({ type: 'ruling', ruling: 'not-real', actor: { declared: marker.JUDGE_ACTOR, session: 'judge-session' } });
    expect(h.posted).toEqual([p.body]);
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(core.mandatoryReferralState(h.thread.comments, gate()).pendingFindings).toEqual([]);
  });
  it.each([
    ['session', (h, r) => { r.clearerId = r.judgeEvidence.judgeRunId = 'different'; }, /judge session is unbound or not independent/],
    ['head', (h, r) => { r.head = r.judgeEvidence.headSha = nextHead; }, /head moved to .* since the plan/],
    ['payload PR', (h, r, p) => { p.pr++; }, /invalid or mismatched recorded judge evidence/],
    ['payload repo', (h, r, p) => { p.repo = 'other/repo'; }, /invalid or mismatched recorded judge evidence/],
    ['closed finding', h => { h.thread.comments = []; }, /recorded judge finding is not open on the live head/],
    ['file', (h, r) => { r.judgeEvidence.findings[0].file = 'scripts/other.mjs'; }, /judge evidence finding identity or file:line mismatch/],
    ['file:line', (h, r) => { r.judgeEvidence.findings[0].line++; }, /judge evidence finding identity or file:line mismatch/],
  ])('JN12 direct effect rechecks %s before any write', async (_name, mutate, reason) => {
    const h = fixture(), r = boundRecord(h), p = { repo, pr };
    mutate(h, r, p);
    await expect(h.sinks[writer.OPERATOR_RULING_POST_EFFECT]({ ...payload(r), ...p })).rejects.toThrow(reason);
    expect(h.appendEvents).not.toHaveBeenCalled();
    expect(h.events).toEqual([]); expect(h.posted).toEqual([]);
  });
  it('JN13 gate mode is standard/platform with env only able to turn it off; logs once', () => {
    const log = vi.fn();
    expect(marker.readJudgeNotRealGateMode({ env: {}, log })).toBe('evidence-required');
    expect(marker.readJudgeNotRealGateMode({ env: {}, log })).toBe('evidence-required');
    expect(log).toHaveBeenCalledTimes(1);
    expect(marker.readJudgeNotRealGateMode({ env: { WE_JUDGE_NOT_REAL_MODE: 'off' }, log })).toBe('off');
    preferences.prefs.judgeNotReal = { judgeNotRealMode: 'off' };
    expect(marker.readJudgeNotRealGateMode({ env: { WE_JUDGE_NOT_REAL_MODE: 'evidence-required' }, log })).toBe('off');
    preferences.errors = ['unreadable'];
    expect(() => marker.readJudgeNotRealGateMode({ env: {}, log })).toThrow(/unreadable/);
  });
  it('JN14 disabling the gate after posting makes the finding pending again', async () => {
    const h = fixture(); await h.run();
    preferences.prefs.judgeNotReal = { judgeNotRealMode: 'off' };
    const options = gate({ judgeNotRealGate: () => marker.readJudgeNotRealGateMode({ env: h.env, log: h.log }) });
    expect(core.mandatoryReferralState(h.thread.comments, options).pendingFindings).not.toEqual([]);
  });
  it('JN15 a same-head reviewer block counts one disagreement and can be disproved', async () => {
    const h = fixture({ reviewerRulings: ['block'] });
    expect(h.reader(h.input).disagreements).toBe(1);
    await h.run(); expect(core.mandatoryReferralState(h.thread.comments, gate()).blocked).toEqual([]);
  });
  it('JN15 two prior rulings refuse before confirmation', async () => {
    const h = fixture({ reviewerRulings: ['block', 'block'] });
    await expect(h.run()).rejects.toThrow('repeated disagreements are operator-only'); expect(h.confirm).not.toHaveBeenCalled();
  });
  it('JN16 oversized rendered body refuses before confirmation with a smaller-selection fallback', async () => {
    const h = fixture();
    h.record.referrals = Array.from({ length: 12 }, (_, i) => {
      const f = { ...h.record.referrals[0].original, summary: `${i}: ${'x'.repeat(3200)}` };
      return { seat: 'judgeCorrectnessAdvisory', key: core.referralFindingKey('judgeCorrectnessAdvisory', f), original: f, finding: core.normalizeFinding(f) };
    });
    h.evidence.findings = h.record.referrals.map(f => ({ runId: h.record.runId, key: f.key, file: f.finding.file, line: f.finding.line }));
    h.saveEvidence(); h.thread.comments = [comment(core.renderReferralRecord(h.record))];
    await expect(h.run()).rejects.toThrow(/select fewer findings/); expect(h.confirm).not.toHaveBeenCalled(); expect(h.events).toEqual([]);
  });
  it('JN17 judge clearing rows keep their own authority', () => {
    expect(core.isJudgeClearingRow({ actor: marker.JUDGE_ACTOR, result: 'not-real' })).toBe(true);
    expect(core.isJudgeClearingRow({ actor: marker.JUDGE_ACTOR, result: 'block' })).toBe(false);
    expect(core.isJudgeClearingRow({ actor: 'chalbert', result: 'not-real' })).toBe(false);
  });
  it('JN17 coroner credits the judge and later-round tables ignore its clearance', () => {
    const h = fixture(), r = boundRecord(h), judgeComment = comment(core.buildOperatorRulingComment(r));
    const operator = { ...r, actor: 'chalbert' }; delete operator.judgeEvidence;
    const comments = [...h.thread.comments, judgeComment, comment(core.buildOperatorRulingComment(operator), 'chalbert')];
    const rows = falseFindingsForPr({ repo, pr, comments, window: { since: '2026-12-14T00:00:00Z', until: '2026-12-15T00:00:00Z' } });
    expect(rows.filter(r => r.reason === marker.JUDGE_ATTRIBUTION).map(r => r.source)).toEqual(['judge', 'operator']);
    const table = list => shapeReadFinding({ state: 'OPEN', body: authorBody, clearerId: 'reviewer-session', comments: list,
      net: { scored: true, paths: [], revSha: head }, diff: { text: '' }, detail: { repo, pr } }, { repo, pr }).findingIdentity;
    expect(table([...h.thread.comments, judgeComment])).toEqual(table(h.thread.comments));
  });
});
