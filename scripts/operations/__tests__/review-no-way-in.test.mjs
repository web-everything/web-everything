// @vitest-environment node
// Operator ruling review.fastUntilRelease20261226: producer, settlement and merge service agree on which head owes a red team.
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { classifyRedTeamSkip, settleRedTeamSkip } from '../../lib/red-team-skip-outcome.mjs';
import { redTeamSkipNeedsSettlement } from '../../lib/review-red-team-on-skip.mjs';
import { resolveRedTeamProbes } from '../../lib/red-team-gate.mjs';
import { redTeamBrokePr } from '../../lib/review-red-team-policy.mjs';
import { redTeamMayHaveBrokenPr } from '../../lib/review-red-team-history.mjs';
import { createRedTeamIo, runRedTeam, speculateRedTeam } from '../review-extra-seats.mjs';
import { summarizeRedTeam } from '../review-job.mjs';

const repo = 'web-everything/web-everything', pr = 7001, head = 'a'.repeat(40);
const ON = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_RED_TEAM_SKIP_NO_WAY_IN: '1' };
const OFF = { ...ON, WE_RED_TEAM_SKIP_NO_WAY_IN: '0' };
const noWayIn = { status: 'skipped', policy: 'no-way-in', reason: 'red team skipped: no-way-in' };
const REACHED = { status: 'error', reason: 'provider reached' };

const review = (paths = ['blocks/button/button.ts'], verdict = {}) => ({ runId: 'r', stopped: 'complete',
  verdict: { verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], ...verdict },
  findings: { read: { repo, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', degraded: false, hasReferralRecord: false, diffScored: true,
    netChangedFiles: paths, netRenameSources: [], netBasis: { rev: head, scored: true } } } });
const seatIo = (records = []) => ({ now: () => 1_000, log: vi.fn(),
  readRecords: typeof records === 'function' ? records : () => records,
  cliAvailable: vi.fn(() => { throw Error('provider reached'); }), reserveCalls: vi.fn(), runSeat: vi.fn(), runRecheck: vi.fn() });
const produce = (loopPayload, { env = ON, records } = {}) => runRedTeam({ repo, pr, loopPayload, env }, seatIo(records));

/** Settle a producer answer and hand the resulting thread to the merge service. */
function merge(redTeam, loopPayload, env = ON) {
  const dir = mkdtempSync(join(tmpdir(), 'no-way-in-')), comments = [];
  try {
    const settled = settleRedTeamSkip({ redTeam, repo, pr, head, readHead: head, comments: [],
      io: { env: { WE_SHARED_RUNS_DIR: join(dir, 'runs') }, log: () => {}, publishNeedsYou: () => {},
        readStoredReview: () => ({ newest: loopPayload }),
        postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything' } }) } });
    return { settled, comments, hold: redTeamEnqueueHold({ loopPayload, comments, pr, head, repo, env }) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Drive a clean review of a plain change to its recorded accept and return every publication that says what is owed. */
async function acceptance() {
  const readPr = ({ pr: n, repo: r }) => ({ state: 'OPEN', clearerId: undefined, createdAt: '', comments: [],
    detail: { pr: n, repo: r, title: 't', url: `https://example.invalid/${n}`, labels: ['review:pending'], humanRequired: false,
      reviewClass: 'pending', disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null,
      humanComment: null, diffStat: [{ path: 'blocks/button/button.ts', additions: 1, deletions: 0 }] },
    headRefName: 'lane/thing', body: 'd', net: { paths: ['blocks/button/button.ts'], base: 'abc123', rev: head, scored: true },
    diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true } });
  const declaration = reviewPrOperation({ readPr, minNonClaudeSeats: 0 }), registry = createRegistry(), seen = [];
  registry.register(declaration);
  await runReviewLoopOnce({ declaration, registry, argv: [`--pr=${pr}`, `--repo=${repo}`], store: createMemoryRunStore(),
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async payload => { seen.push(payload); return { ok: true }; }])),
    makeJudge: () => async () => judgeOutcome({ summary: 'nothing blocking', findings: [] }, {}), mintRunId: () => 'r-owed',
    findFiledRoundCards: () => null, findFiledPrevention: () => null, readAcceptancePr: () => ({ headRefOid: head, comments: [] }),
    advisorySettings: () => ({ value: { mode: 'off' } }), recordAdvisoryLoops: () => null, recordAdvisoryRating: () => null });
  return seen.filter(p => typeof p?.redTeamOwed === 'boolean');
}

describe('no way in: the red team is skipped and the merge service sees it', () => {
  it('a plain change is skipped with the reason code, settled with the ruling and released', async () => {
    const payload = review(), out = await produce(payload);
    expect(out).toEqual(noWayIn);
    expect(classifyRedTeamSkip(out)).toMatchObject({ kind: 'policy', policy: 'no-way-in' });
    expect(summarizeRedTeam(out)).toMatchObject({ policy: 'no-way-in' });
    const { settled, comments, hold } = merge(out, payload);
    expect(settled).toEqual({ outcome: 'policy-clear' });
    expect(comments).toHaveLength(1);
    expect(comments[0].body).toContain('no-way-in (policy redTeam.skipNoWayIn; operator ruling review.fastUntilRelease20261226)');
    expect(hold).toBeNull();
  });

  it('a listed path starts the pass, and the merge service holds the head without its result', async () => {
    const payload = review(['worker.js']);
    expect(await produce(payload)).toEqual(REACHED);
    expect(merge(REACHED, payload)).toMatchObject({ settled: { outcome: 'non-policy' }, comments: [], hold: expect.stringContaining('unknown(missing)') });
  });

  it('setting off is exactly the behaviour of before: the pass starts', async () => {
    expect(await produce(review(), { env: OFF })).toEqual(REACHED);
    expect(resolveRedTeamProbes().value.skipNoWayIn).toBe(false);
  });

  it('a security finding on a plain change owes the pass', async () => {
    expect(await produce(review(undefined, { findings: [{ category: 'security/access', summary: 'opens a door' }] }))).toEqual(REACHED);
  });

  it.each([
    ['confirmed break on an older head', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 1 }]],
    ['break recorded as a changes verdict', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', foldedVerdict: 'changes' }]],
    ['finished pass whose row does not say how it ended', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok' }]],
    ['finished pass whose row lacks its count', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', foldedVerdict: 'accept' }]],
    ['row with a negative count', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: -1, foldedVerdict: 'accept' }]],
    ['row with an empty verdict', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 0, foldedVerdict: '' }]],
    ['unreadable records', () => { throw Error('store unreadable'); }],
  ])('%s keeps the pass', async (_name, records) => {
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it.each(['dispatchKind', 'seat'].flatMap(field => [undefined, null, '', ' ', '\t\n', false, true, 0, 7, {}, [], ['red-team']]
    .map(value => [field, value])))('malformed history discriminator %s=%j keeps the producer pass', async (field, value) => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, status: 'ok', confirmedMissCount: 1, [field]: value }];
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it('a damaged record store keeps the pass, a missing one is an empty history', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'no-way-in-store-')), storePath = join(dir, 'run-scorecards.json');
    try {
      const { readRecords } = createRedTeamIo({ env: ON, storePath });
      expect(await produce(review(), { records: readRecords })).toEqual(noWayIn);
      writeFileSync(storePath, '{"version":1,"records":[{"seat":"red-team"');
      expect(readRecords()).toEqual([]); // the ordinary read hides the damage
      expect(await produce(review(), { records: readRecords })).toEqual(REACHED);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a finished pass that found nothing leaves a later plain head skipped', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 0, foldedVerdict: 'accept' }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it('a break of another PR does not', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr: pr + 1, rev: head, status: 'ok', confirmedMissCount: 1 }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it.each([
    ['boolean true', true], ['boolean false', false], ['array containing another PR', [pr + 1]],
    ['empty array', []], ['numeric string', String(pr + 1)], ['fraction', pr + 0.5],
    ['unsafe integer', Number.MAX_SAFE_INTEGER + 1], ['missing identifier', undefined],
  ])('a history row with a malformed PR (%s) retains the producer pass', async (_name, rowPr) => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr: rowPr,
      rev: head, status: 'ok', confirmedMissCount: 1 }];
    expect(redTeamMayHaveBrokenPr({ pr, repo, readRecords: () => records })).toBe(true);
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it('an early pass skips on the paths alone; the same call outside an early pass never does', async () => {
    const { read } = review().findings;
    expect(await speculateRedTeam({ repo, pr, read, env: ON, resume: false }, seatIo())).toEqual(noWayIn);
    expect(await speculateRedTeam({ repo, pr, read, env: ON }, seatIo())).toEqual(REACHED);
  });

  it('a failed clear comment is retried, for this reason code only while the review still proves it', () => {
    const stored = loopPayload => ({ repo, pr, head, status: 'finished', result: { status: 'skipped', policy: 'no-way-in' }, skipCardOnly: true, loopPayload });
    expect(redTeamSkipNeedsSettlement(stored(review()))).toBe(true);
    expect(redTeamSkipNeedsSettlement(stored(review(['worker.js'])))).toBe(false);
    expect(redTeamSkipNeedsSettlement({ ...stored(review()), result: { status: 'skipped', policy: 'other' } })).toBe(false);
  });

  const BROKE = JSON.stringify({ version: 1, records: [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', confirmedMissCount: 1 }] });
  it.each([
    ['trustedAcceptHead', { trustedAcceptHead: head }, null, true],
    ['operatorClearedHead', { operatorClearedHead: head }, null, true],
    ['carriedFrom', { carriedFrom: 'b'.repeat(40) }, null, true],
    ['no proof flags', {}, null, false],
    ['earlier break without proof flags', {}, BROKE, true],
  ])('acceptance publications retain the pass for every proof flag: %s', async (_name, flags, history, owed) => {
    const root = mkdtempSync(join(tmpdir(), 'no-way-in-publications-'));
    try {
      mkdirSync(join(root, '.conveyor'));
      if (history !== null) writeFileSync(join(root, '.conveyor', 'run-scorecards.json'), history);
      vi.stubEnv('CONVEYOR_STATE_ROOT', root);
      vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '1');
      vi.stubEnv('WE_REVIEW_RED_TEAM', '1');
      vi.stubEnv('WE_REVIEW_EXTRA_SEATS', '1');
      const declaration = reviewPrOperation({ readPr: () => { throw Error('unexpected read'); }, minNonClaudeSeats: 0 });
      const payload = { ...review(), ...flags };
      const read = { ...payload.findings.read, pr, labels: ['review:pending'], netDiffStat: [] };
      const view = { ...payload, input: { repo, pr, actor: 'agent' }, findings: { read, confirm: 'accept' } };
      // Exercise every publication effect with the supplied loop context. This is an effect-contract test;
      // the ordinary engine projection does not carry the red-team-only job's post-review proof flags.
      const publish = (name, state) => declaration.steps.find(s => s.name === name).step.effects(state)
        .filter(e => typeof e.payload?.redTeamOwed === 'boolean');
      const ordinary = publish('record', view);
      const stacked = publish('record', { ...view, findings: { ...view.findings, read: { ...read, stackBase: {
        pr: pr - 1, ref: 'lane/base', head: 'c'.repeat(40), contained: 'd'.repeat(40), fingerprint: 'e'.repeat(64),
      } } } });
      const advisory = publish('advise', { ...view,
        verdict: { ...view.verdict, verdict: 'needs-human', humanRequired: true,
          lensVerdicts: { correctness: 'accept', security: 'accept' } },
        findings: { read: { ...read, humanRequired: true, labels: ['review:human'] } },
      });
      const publications = [...ordinary, ...stacked, ...advisory];
      expect(publications.map(e => e.type)).toEqual([
        REVIEW_EFFECTS.LABEL, REVIEW_EFFECTS.STACK_HOLD, REVIEW_EFFECTS.ADVISORY_NOTE, REVIEW_EFFECTS.ADVISORY_LABEL,
      ]);
      for (const publication of publications) {
        expect(publication.payload.redTeamOwed, publication.type).toBe(owed);
      }
      expect(await produce(payload, { records: history === null ? [] : JSON.parse(history).records })).toEqual(owed ? REACHED : noWayIn);
    } finally { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
  });

  it.each([
    ['no earlier pass', null, true],
    ['an earlier confirmed break', BROKE, false],
    ['an unreadable history', '{"version":1,"records":[{"seat":"red-team"', false],
  ])('settlement retry retains the pass after an earlier break or unreadable history: %s', (_name, content, retried) => {
    const root = mkdtempSync(join(tmpdir(), 'no-way-in-retry-'));
    try {
      mkdirSync(join(root, '.conveyor'));
      if (content !== null) writeFileSync(join(root, '.conveyor', 'run-scorecards.json'), content);
      const stored = { repo, pr, head, status: 'finished', result: { status: 'skipped', policy: 'no-way-in' }, loopPayload: review() };
      expect(redTeamSkipNeedsSettlement(stored, { env: { ...ON, CONVEYOR_STATE_ROOT: root } })).toBe(retried);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([undefined, null, {}, '', 0])('history that is no array counts as a break: %j', records => {
    expect(redTeamBrokePr(records, pr, repo)).toBe(true);
    expect(redTeamMayHaveBrokenPr({ pr, repo, readRecords: () => records })).toBe(true);
  });

  it.each([
    ['no earlier pass', null, false],
    ['an earlier confirmed break', BROKE, true],
    ['an unreadable store', '{"version":1,"records":[{"seat":"red-team"', true],
  ])('earlier break keeps acceptance and producer obligations aligned: %s', async (_name, content, owed) => {
    const root = mkdtempSync(join(tmpdir(), 'no-way-in-accept-'));
    try {
      const storePath = join(root, '.conveyor', 'run-scorecards.json');
      mkdirSync(join(root, '.conveyor'));
      if (content !== null) writeFileSync(storePath, content);
      vi.stubEnv('CONVEYOR_STATE_ROOT', root);
      vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '1');
      vi.stubEnv('WE_REVIEW_RED_TEAM', '1');
      vi.stubEnv('WE_REVIEW_EXTRA_SEATS', '1');
      expect((await acceptance()).map(p => p.redTeamOwed)).toContain(owed);
      expect((await acceptance()).map(p => p.redTeamOwed)).not.toContain(!owed);
      expect(await produce(review(), { records: createRedTeamIo({ env: ON, storePath }).readRecords })).toEqual(owed ? REACHED : noWayIn);
    } finally { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
  });

  it('a ruled rerun on plain paths with an empty history keeps its pass', async () => {
    const payload = review();
    expect(await speculateRedTeam({ repo, pr, read: payload.findings.read, loopPayload: payload, env: ON,
      ruledResult: { id: 'r', at: 1 } }, seatIo())).toEqual(REACHED);
  });

  it.each([[true, noWayIn], [false, REACHED]])('skipNoWayIn: %s in the file, with no environment override, reaches the producer', async (value, expected) => {
    const dir = mkdtempSync(join(tmpdir(), 'no-way-in-file-'));
    try {
      const redTeamSettingsFile = join(dir, 'red-team.json'), payload = review();
      writeFileSync(redTeamSettingsFile, JSON.stringify({ redTeam: { skipNoWayIn: value } }));
      const env = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1' };
      expect(await speculateRedTeam({ repo, pr, read: payload.findings.read, loopPayload: payload, env }, { ...seatIo(), redTeamSettingsFile })).toEqual(expected);
      // The repository's own file has it on.
      expect(await produce(payload, { env })).toEqual(noWayIn);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a failed clear is not retried once the setting is off', () => {
    const stored = { repo, pr, head, status: 'finished', result: { status: 'skipped', policy: 'no-way-in' }, loopPayload: review() };
    expect(redTeamSkipNeedsSettlement(stored, { env: OFF })).toBe(false);
  });

  it('a pass the job added on proof is never cleared as no-way-in', () => {
    const comments = [], dir = mkdtempSync(join(tmpdir(), 'no-way-in-owed-'));
    try {
      const settled = settleRedTeamSkip({ redTeam: noWayIn, repo, pr, head, readHead: head, comments: [], passOwed: true,
        io: { env: { WE_SHARED_RUNS_DIR: join(dir, 'runs') }, log: () => {}, publishNeedsYou: () => {}, postComment: c => comments.push(c) } });
      expect(settled.outcome).toBe('non-policy');
      expect(comments).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('an invented or inherited reason code never settles', () => {
    for (const policy of ['other', 'constructor', '', null, ['no-way-in']]) expect(classifyRedTeamSkip({ status: 'skipped', policy }).kind).toBe('non-policy');
    expect(classifyRedTeamSkip({ ...noWayIn, deferredByCap: true }).kind).toBe('non-policy');
  });
});
