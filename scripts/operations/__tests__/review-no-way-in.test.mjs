// @vitest-environment node
// Operator ruling review.fastUntilRelease20261226: producer, settlement and merge service agree on which head owes a red team.
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, REVIEW_PR_CHANNEL, renderAdvisoryNote, renderVerdictWriteUp, reviewPrOperation, shapeReadFinding } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { classifyRedTeamSkip, settleRedTeamSkip } from '../../lib/red-team-skip-outcome.mjs';
import { redTeamSkipNeedsSettlement } from '../../lib/review-red-team-on-skip.mjs';
import { resolveRedTeamProbes } from '../../lib/red-team-gate.mjs';
import { buildVerdictComment } from '../../review-set-label.mjs';
import { buildFixBeginComment, buildFixEndComment } from '../../conveyor/fix-procedure.mjs';
import { buildApprovalPreventionMarker } from '../../lib/approval-prevention-notice.mjs';
import { renderConvertedAdvisoryNote } from '../../lib/review-escalation.mjs';
import { reviewedHeadsOf } from '../../conveyor/mechanical-round-cap.mjs';
import { fullReviewAnchor } from '../review-pr-io.mjs';
import { AUTOMATION_LOGINS } from '../../lib/marker-authorship.mjs';
import { hadSecurityFinding } from '../../lib/review-security-history.mjs';
import { SECURITY_MARKS, SECURITY_TEXT_LIMIT, couldBeSecurity, followUpOnly, holdsNoWayIn, redTeamBrokePr, redTeamCardOnly, redTeamNoWayIn, securityMark } from '../../lib/review-red-team-policy.mjs';
import { redTeamSkipMayRestart } from '../../lib/review-red-team-on-skip.mjs';
import { redTeamMarker } from '../../lib/red-team-gate.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';
import { renderRedTeamComment } from '../review-extra-seats.mjs';
import { redTeamMayHaveBrokenPr } from '../../lib/review-red-team-history.mjs';
import { applyRecheck, buildMissRows, completeRedTeam, createRedTeamIo, runRedTeam, speculateRedTeam } from '../review-extra-seats.mjs';
import { summarizeRedTeam } from '../review-job.mjs';

const repo = 'web-everything/web-everything', pr = 7001, head = 'a'.repeat(40);
const ON = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_RED_TEAM_SKIP_NO_WAY_IN: '1' };
const OFF = { ...ON, WE_RED_TEAM_SKIP_NO_WAY_IN: '0' };
const noWayIn = { status: 'skipped', policy: 'no-way-in', reason: 'red team skipped: no-way-in' };
const REACHED = { status: 'error', reason: 'provider reached' };

const review = (paths = ['blocks/button/button.ts'], verdict = {}) => ({ runId: 'r', stopped: 'complete',
  verdict: { verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], securityRaised: false, ...verdict },
  findings: { read: { repo, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true,
    netChangedFiles: paths, netRenameSources: [], netBasis: { rev: head, scored: true } } } });
const seatIo = (records = []) => ({ now: () => 1_000, log: vi.fn(),
  readRecords: typeof records === 'function' ? records : () => records,
  cliAvailable: vi.fn(() => { throw Error('provider reached'); }), reserveCalls: vi.fn(), runSeat: vi.fn(), runRecheck: vi.fn() });
const produce = (loopPayload, { env = ON, records } = {}) => runRedTeam({ repo, pr, loopPayload, env }, seatIo(records));

const EMPTY = JSON.stringify({ version: 1, records: [] });
/** A temporary state root holding an empty red-team history, named to the code under test. */
function emptyHistory() {
  const root = mkdtempSync(join(tmpdir(), 'no-way-in-empty-'));
  mkdirSync(join(root, '.conveyor'));
  writeFileSync(join(root, '.conveyor', 'run-scorecards.json'), EMPTY);
  return root;
}

/** Settle a producer answer and hand the resulting thread to the merge service. */
function merge(redTeam, loopPayload, env = ON, { history = EMPTY, evidence = loopPayload } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'no-way-in-')), comments = [];
  mkdirSync(join(dir, '.conveyor'));
  writeFileSync(join(dir, '.conveyor', 'run-scorecards.json'), history);
  try {
    const settled = settleRedTeamSkip({ redTeam, repo, pr, head, readHead: head, comments: [], loopPayload: evidence,
      io: { env: { ...env, WE_SHARED_RUNS_DIR: join(dir, 'runs'), CONVEYOR_STATE_ROOT: dir }, log: () => {}, publishNeedsYou: () => {},
        readStoredReview: () => ({ newest: loopPayload }),
        postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }) } });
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

  const breakRow = { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 };
  it.each([
    ['no finished review was handed in', ON, { evidence: undefined }],
    ['the setting is off by now', OFF, {}],
    ['a break was recorded on another head since', ON, { history: JSON.stringify({ version: 1, records: [breakRow] }) }],
    ['the history cannot be read', ON, { history: '{' }],
    ['the review raised a security finding', ON, { evidence: review(undefined, { findings: [{ category: 'security', summary: 's' }] }) }],
    ['the review is of another head', ON, { evidence: { ...review(), findings: { read: { ...review().findings.read, netBasis: { rev: 'c'.repeat(40), scored: true } } } } }],
  ])('the first clearance asks again and posts nothing when %s', (_name, env, over) => {
    const options = Object.hasOwn(over, 'evidence') && over.evidence === undefined ? { ...over, evidence: null } : over;
    const { settled, comments } = merge(noWayIn, review(), env, options);
    expect(settled.outcome).toBe('non-policy');
    expect(comments).toEqual([]);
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
    ['confirmed break on an older head', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 }]],
    ['break recorded as a changes verdict', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, foldedVerdict: 'changes' }]],
    ['finished pass whose row does not say how it ended', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0 }]],
    ['finished pass whose row lacks its count', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, foldedVerdict: 'accept' }]],
    ['row with a negative count', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: -1, foldedVerdict: 'accept' }]],
    ['row with an empty verdict', [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 0, foldedVerdict: '' }]],
    ['unreadable records', () => { throw Error('store unreadable'); }],
  ])('%s keeps the pass', async (_name, records) => {
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it.each(['dispatchKind', 'seat'].flatMap(field => [undefined, null, '', ' ', '\t\n', false, true, 0, 7, {}, [], ['red-team']]
    .map(value => [field, value])))('malformed history discriminator %s=%j keeps the producer pass', async (field, value) => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1, [field]: value }];
    expect(await produce(review(), { records })).toEqual(REACHED);
  });

  it('a damaged or missing record store keeps the pass, an empty one does not', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'no-way-in-store-')), storePath = join(dir, 'run-scorecards.json');
    try {
      const { readRecords } = createRedTeamIo({ env: ON, storePath });
      expect(await produce(review(), { records: readRecords })).toEqual(REACHED);
      writeFileSync(storePath, EMPTY);
      expect(await produce(review(), { records: readRecords })).toEqual(noWayIn);
      writeFileSync(storePath, '{"version":1,"records":[{"seat":"red-team"');
      expect(readRecords()).toEqual([]); // the ordinary read hides the damage
      expect(await produce(review(), { records: readRecords })).toEqual(REACHED);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a finished pass that found nothing leaves a later plain head skipped', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 0, foldedVerdict: 'accept' }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it('a break of another PR does not', async () => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr: pr + 1, rev: head, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 }];
    expect(await produce(review(), { records })).toEqual(noWayIn);
  });

  it.each([
    ['boolean true', true], ['boolean false', false], ['array containing another PR', [pr + 1]],
    ['empty array', []], ['numeric string', String(pr + 1)], ['fraction', pr + 0.5],
    ['unsafe integer', Number.MAX_SAFE_INTEGER + 1], ['missing identifier', undefined],
  ])('a history row with a malformed PR (%s) retains the producer pass', async (_name, rowPr) => {
    const records = [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr: rowPr,
      rev: head, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 }];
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
    const root = emptyHistory(), env = { ...process.env, CONVEYOR_STATE_ROOT: root };
    try {
      expect(redTeamSkipNeedsSettlement(stored(review()), { env })).toBe(true);
      expect(redTeamSkipNeedsSettlement(stored(review(['worker.js'])), { env })).toBe(false);
      expect(redTeamSkipNeedsSettlement({ ...stored(review()), result: { status: 'skipped', policy: 'other' } }, { env })).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  const BROKE = JSON.stringify({ version: 1, records: [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 }] });
  it.each([
    ['trustedAcceptHead', { trustedAcceptHead: head }, null, true],
    ['operatorClearedHead', { operatorClearedHead: head }, null, true],
    ['carriedFrom', { carriedFrom: 'b'.repeat(40) }, null, true],
    ['no proof flags', {}, EMPTY, false],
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
    ['no earlier pass', EMPTY, true],
    ['a missing history', null, false],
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
    ['no earlier pass', EMPTY, false],
    ['a missing history', null, true],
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

describe('a security finding and a possible break are remembered', () => {
  const raw = comments => ({ state: 'OPEN', clearerId: undefined, createdAt: '', comments,
    detail: { pr, repo, title: 't', url: 'https://example.invalid/1', labels: ['review:pending'], humanRequired: false,
      reviewClass: 'pending', disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null,
      humanComment: null, diffStat: [] },
    headRefName: 'lane/thing', body: 'd', net: { paths: ['blocks/button/button.ts'], base: 'abc123', rev: head, scored: true },
    diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true } });
  const shaped = comments => shapeReadFinding(raw(comments), { pr, repo });
  const CLEAN = { verdict: 'accept', lenses: ['correctness', 'security'], lensVerdicts: {}, findings: [], deferredAdvisory: [], referrals: [], securityRaised: false };
  const SEEN = { ...CLEAN, findings: [{ category: 'security', summary: 'an access point', impactIfUnfixed: 'cosmetic' }] };
  const ours = body => ({ body, author: { login: AUTOMATION_LOGINS[0], ...gqlAccount(AUTOMATION_LOGINS[0]) } });
  const note = verdict => ours(renderAdvisoryNote({ read: shaped([]), verdict }));
  // A recorded verdict as it reaches GitHub: the write-up inside the label tool's comment.
  const writeUp = (verdict, to = 'changes', reason = '') => ours(buildVerdictComment({ to, actor: 'agent', headSha: head,
    channel: REVIEW_PR_CHANNEL, body: renderVerdictWriteUp({ read: shaped([]), verdict, answer: to, actor: 'agent', reason }) }));
  const later = async comments => produce({ ...review(), findings: { read: { ...review().findings.read, hadSecurityFinding: shaped(comments).hadSecurityFinding } } });
  const redTeam = findings => ({ body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings,
    recheckStatus: 'ok', foldedVerdict: findings.some(f => f.confirmedByRecheck) ? 'changes' : 'accept' }) });
  const BREAK = { summary: 's', category: 'edge-case', impactIfUnfixed: 'broken', file: 'a.ts', line: 1, confirmedByRecheck: true };

  // Both record writes failed and the break's comment came after the review's snapshot: only the thread knows.
  it('a break or security finding the settlement finds on the thread posts no clearance, first time and again', () => {
    const settle = thread => {
      const posted = [];
      const settled = settleRedTeamSkip({ redTeam: noWayIn, repo, pr, head, readHead: head, loopPayload: review(),
        io: { env: { ...ON, WE_SHARED_RUNS_DIR: join(root, 'runs'), CONVEYOR_STATE_ROOT: root }, log: () => {}, publishNeedsYou: () => {},
          readComments: () => thread, postComment: c => posted.push(c) } });
      return { outcome: settled.outcome, posted: posted.length };
    };
    const root = emptyHistory();
    try {
      for (const comment of [redTeam([BREAK]), writeUp(SEEN)]) {
        expect(settle([comment])).toEqual({ outcome: 'non-policy', posted: 0 });
        expect(settle([writeUp(CLEAN), comment])).toEqual({ outcome: 'non-policy', posted: 0 });
      }
      expect(settle([writeUp(CLEAN), note(CLEAN), redTeam([])])).toEqual({ outcome: 'policy-clear', posted: 1 });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a security finding of an earlier round keeps the pass on a clean later head', async () => {
    for (const comment of [writeUp(SEEN), note(SEEN)]) expect(await later([comment, writeUp(CLEAN)])).toEqual(REACHED);
  });

  it('the mark survives the recorded comment and the advisory note, and the footer is still read', () => {
    for (const comment of [writeUp(CLEAN), writeUp(CLEAN, 'accepted'), note(CLEAN)]) {
      expect(hadSecurityFinding([comment])).toBe(false);
      expect(reviewedHeadsOf(comment)).toContain(head);
      expect(fullReviewAnchor([comment], head)).toBe(head);
    }
    for (const comment of [writeUp(SEEN), writeUp(SEEN, 'accepted'), note(SEEN)]) {
      expect(hadSecurityFinding([comment])).toBe(true);
      expect(reviewedHeadsOf(comment)).toContain(head);
      expect(fullReviewAnchor([comment], head)).toBe(head);
    }
  });

  it('only a plainly harmless category may become a follow-up; an unknown one and none hold', () => {
    const of = category => holdsNoWayIn({ category, summary: 'the total is off', impactIfUnfixed: 'degraded' });
    for (const c of ['coverage', 'test-coverage', 'missing test', 'wording', 'style', 'speed', 'performance', 'simplification', 'layout']) {
      expect(of(`correctness/${c}`), c).toBe(false);
      expect(of(c), c).toBe(false);
    }
    for (const c of ['correctness', 'simplicity', 'correctness/logic', 'correctness/data-loss', 'style/logic', 'codex-correctness', '', undefined]) {
      expect(of(c), String(c)).toBe(true);
    }
  });

  it('the words arbitrary and user input count on their own', () => {
    for (const summary of ['an arbitrary order is kept', 'it takes user input']) {
      expect(couldBeSecurity({ category: 'correctness/style', summary }), summary).toBe(true);
    }
  });

  it('the effects a review names in plain words count, under a style category too', () => {
    for (const summary of ['another account\'s orders are listed', 'raw HTML from the name is written to the page',
      'it merges without an approval', 'the note is visible to everyone', 'it returns data of a different user',
      'ownership is not checked', 'a javascript: link is followed', 'the gate is fail-open']) {
      for (const category of ['correctness', 'style']) {
        expect(couldBeSecurity({ category, summary }), `${category}: ${summary}`).toBe(true);
      }
    }
  });

  it('a verdict comment of every producer without the mark counts; our own ordinary comments do not', () => {
    const unmarked = body => body.replace(/ Security findings: (?:none|seen)\./g, '');
    const read = shaped([]);
    const producers = {
      'changes verdict with a plain body': buildVerdictComment({ to: 'changes', actor: 'agent', headSha: head, body: 'please fix the total' }),
      'changes verdict of a person': '🔁 human review — changes requested\n\nplease fix the total',
      'converted advisory note':renderConvertedAdvisoryNote({ repo, pr, headSha: head, acceptComment: { body: 'ok' },
        escalation: { kind: 'size', reasonText: 'large' }, targetedCheckAnswer: { verdict: 'accept' } }),
      'verdict write-up': renderVerdictWriteUp({ read, verdict: CLEAN, answer: 'changes', actor: 'agent' }),
      'advisory note': renderAdvisoryNote({ read, verdict: CLEAN }),
    };
    for (const [name, body] of Object.entries(producers)) expect(hadSecurityFinding([ours(unmarked(body))]), name).toBe(true);
    const ordinary = {
      'fix evidence': `## Fix evidence\n\nHead: \`${head}\`\nThe total is now rounded once.`,
      'fix begin': buildFixBeginComment({ who: 'fix-1', why: 'repair', branch: 'lane/thing', headSha: head }),
      'fix end': buildFixEndComment({ who: 'fix-1', headSha: head }),
      'filing note': `${buildApprovalPreventionMarker({ headSha: head })}\nFiled the prevention guard(s) owed by this PR's independent review, mechanically, on approval (operator rule, 2026-09-27) — backlog/x.md (#1).`,
    };
    for (const [name, body] of Object.entries(ordinary)) expect(hadSecurityFinding([ours(body)]), name).toBe(false);
  });

  it('one test of category, class and text says what is about security; unsure is yes', () => {
    const plain = { category: 'correctness/style', summary: 'the loop is wrong', impactIfUnfixed: 'cosmetic' };
    const words = ['XSS', 'injection', 'auth', 'authentication', 'unauthorized', 'OAuth', 'bypass', 'access control', 'access-control',
      'access_control', 'permission', 'secret', 'token', 'credential', 'CSRF', 'SSRF', 'path traversal', 'escaping', 'sandbox',
      'sand-box', 'open redirect', 'deserialization', 'withheld', 'security', 'insecure', 'api_key', 'remote code execution'];
    for (const word of words) {
      for (const f of [{ ...plain, category: `correctness/${word}` }, { ...plain, summary: `a ${word} problem` },
        { ...plain, findingClass: word }, { ...plain, alsoClasses: [word] }]) {
        expect(couldBeSecurity(f), JSON.stringify(f)).toBe(true);
        expect(holdsNoWayIn(f), JSON.stringify(f)).toBe(true);
        expect(securityMark({ ...CLEAN, findings: [f] }), JSON.stringify(f)).toBe(SECURITY_MARKS.SEEN);
        expect(redTeamNoWayIn({ repo, read: review().findings.read, loopPayload: { verdict: { ...CLEAN, findings: [f] } } }), JSON.stringify(f)).toBe(false);
      }
    }
    for (const word of ['naming', 'layout', 'performance', 'docs', 'the author notes it', 'no test for the branch']) {
      const f = { ...plain, summary: word };
      expect(couldBeSecurity(f), word).toBe(false);
      expect(holdsNoWayIn(f), word).toBe(false);
      expect(securityMark({ ...CLEAN, findings: [f] }), word).toBe(SECURITY_MARKS.NONE);
      expect(redTeamNoWayIn({ repo, read: review().findings.read, loopPayload: { verdict: { ...CLEAN, findings: [f] } } }), word).toBe(true);
    }
    for (const f of [{ ...plain, category: '' }, { ...plain, category: ' ' }, { summary: 'x', impactIfUnfixed: 'cosmetic' }, undefined, null]) {
      expect(couldBeSecurity(f), JSON.stringify(f)).toBe(true);
    }
  });

  it('the word test also knows the wider list, joined, camelCase and with / or . as blanks', () => {
    const words = ['login', 'log in', 'logged in', 'sign in', 'signin', 'sign out', 'session', 'CORS', 'CSP', 'JWT', 'SSO', 'SQLi',
      'sql injection', 'XXE', 'IDOR', 'impersonation', 'hijack', 'admin', 'exposed', 'innerHTML', 'wrong origin', 'postMessage',
      'clickjacking', 'symlink', 'allowlist', 'signature', 'unsigned', 'certificate', 'another user', 'another tenant', 'who calls',
      'authority', 'forges', 'shell', 'command execution', 'plaintext', 'cleartext', 'unencrypted', 'ReDoS', 'DoS',
      'denial of service', 'TOCTOU', 'race condition', 'overflow', 'use after free', 'role', 'remoteCodeExecution',
      'remotecodeexecution', 'prototypePollution', 'cross/site', 'access.control', 'sql.injection', 'jwtCheck', 'userRole'];
    for (const word of words) {
      expect(couldBeSecurity({ category: 'correctness', summary: `about ${word} here` }), word).toBe(true);
    }
    for (const word of ['the backlog in this list', 'a design in progress', 'it does that', 'rolled back', 'the scorer', 'naming', 'layout']) {
      expect(couldBeSecurity({ category: 'correctness', summary: word }), word).toBe(false);
    }
  });

  it('a referral counts as security when its claim has no category or is no object', () => {
    const read = review().findings.read;
    const ask = original => followUpOnly({ repo, read, verdict: CLEAN, referrals: [{ seat: 'judge', original }] });
    expect(ask({ category: 'coverage', summary: 'no test' })).toBe(true);
    for (const original of [{ summary: 'no test' }, { category: ' ', summary: 'no test' }, 'security', 'x', ['x'], 7, null, undefined]) {
      expect(ask(original), JSON.stringify(original)).toBe(false);
    }
  });

  it('each re-check state says the same through the stored row and the rendered comment', () => {
    const row = over => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', repo, pr, status: 'ok',
      confirmedMissCount: 0, foldedVerdict: 'accept', ...over, findingsCount: over.findings.length });
    const { confirmedByRecheck: _c, ...unchecked } = BREAK;
    const states = [
      ['confirmed', { ...unchecked, confirmedByRecheck: true }, 'ok', true],
      ['not confirmed', { ...unchecked, couldBeSecurity: false, confirmedByRecheck: false, filesRead: ['a.ts'], recheckReason: 'relevant code refutes claim',
        findingClass: 'live-reproduced', classBasis: 'read', failure_scenario: 'it stops' }, 'ok', false],
      ['unverifiable', { ...unchecked, unverifiable: true }, 'error', true],
      ['nothing found', null, 'not-needed', false],
    ];
    for (const [name, finding, recheckStatus, counts] of states) {
      const findings = finding ? [finding] : [];
      const comment = { body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings, recheckStatus,
        foldedVerdict: counts ? 'changes' : 'accept' }) };
      expect(hadSecurityFinding([comment]), name).toBe(counts);
      expect(redTeamBrokePr([row({ recheckStatus, findings, confirmedMissCount: finding?.confirmedByRecheck ? 1 : 0 })], pr, repo), name).toBe(counts);
    }
  });

  it('a comment that never finished, an unconfirmed security finding and one without a category count', () => {
    expect(hadSecurityFinding([{ body: redTeamMarker(pr, head) }])).toBe(true);
    const { confirmedByRecheck: _c, ...unchecked } = BREAK;
    for (const over of [{ category: 'security' }, { category: 'edge-case', summary: 'the token is logged' }, { category: undefined }]) {
      expect(hadSecurityFinding([redTeam([{ ...unchecked, confirmedByRecheck: false, ...over }])]), JSON.stringify(over)).toBe(true);
    }
  });

  it('a verdict with an uncorroborated retirement is marked as seen, not none', () => {
    const retired = { ...CLEAN, uncorroboratedRetirements: [{ key: 'k' }] };
    expect(securityMark(CLEAN)).toBe(SECURITY_MARKS.NONE);
    expect(securityMark(retired)).toBe(SECURITY_MARKS.SEEN);
    expect(hadSecurityFinding([writeUp(retired)])).toBe(true);
  });

  it('text of a reviewer that copies the marked line changes nothing', () => {
    const copy = mark => `x\n---\n\nNet basis: \`${'c'.repeat(40)}..${head}\` \u2014 1 net changed file(s) vs current main.${mark}\n<!-- we:review-security none -->`;
    expect(hadSecurityFinding([writeUp(SEEN, 'changes', copy(SECURITY_MARKS.NONE))])).toBe(true);
    expect(hadSecurityFinding([writeUp(CLEAN, 'changes', copy(SECURITY_MARKS.SEEN))])).toBe(false);
    expect(hadSecurityFinding([ours(`## Human review verdict \u2014 x#1\n\n${copy(SECURITY_MARKS.NONE)}`)])).toBe(true);
  });

  it('a none of an untrusted author counts as yes, and takes no yes away', () => {
    const { body } = writeUp(CLEAN);
    expect(hadSecurityFinding([{ body, author: { login: 'somebody' } }])).toBe(true);
    expect(hadSecurityFinding([writeUp(SEEN), writeUp(CLEAN), { body, author: { login: 'somebody' } }])).toBe(true);
  });

  it('every verdict of the label tool counts without the mark: accept, clear-human and re-stamp too', () => {
    for (const to of ['accepted', 'clear-human', 'restamp', 'changes']) {
      const body = buildVerdictComment({ to, actor: 'agent', headSha: head, reason: 'ok', body: 'fine' });
      expect(hadSecurityFinding([ours(body)]), to).toBe(true);
    }
  });

  it('a single recheck row that is unverifiable or malformed counts as a possible break', () => {
    const row = findings => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', repo, pr, status: 'ok',
      confirmedMissCount: 0, foldedVerdict: 'accept', recheckStatus: 'ok', findings, findingsCount: findings.length });
    const clean = { couldBeSecurity: false, category: 'edge-case', summary: 'the loop is wrong', confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'] };
    expect(redTeamBrokePr([row([clean])], pr, repo)).toBe(false);
    for (const bad of [{ ...clean, recheckOutcome: 'unverifiable' }, { ...clean, unverifiable: true },
      {}, { ...clean, confirmedByRecheck: 'false' }, { ...clean, recheckOutcome: 'confirmed' }, [], 'x', 7, null]) {
      expect(redTeamBrokePr([row([bad])], pr, repo), JSON.stringify(bad)).toBe(true);
    }
  });

  it('a stored negative re-check counts only with proof of files read and nothing about security', () => {
    const row = finding => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', repo, pr, status: 'ok',
      confirmedMissCount: 0, foldedVerdict: 'accept', recheckStatus: 'ok', findings: [finding], findingsCount: 1 });
    const clean = { couldBeSecurity: false, category: 'edge-case', summary: 'the loop is wrong', confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['src/a.ts'] };
    expect(redTeamBrokePr([row(clean)], pr, repo)).toBe(false);
    for (const over of [{ filesRead: undefined }, { filesRead: [] }, { filesRead: 'src/a.ts' }, { filesRead: [7] }, { filesRead: ['/abs/a.ts'] },
      { filesRead: ['../a.ts'] }, { filesRead: ['src/a.ts', ''] }, { category: 'security' }, { category: 'uncategorised' },
      { category: undefined }, { summary: 'the token is logged' }, { failure_scenario: 'a password is printed' }]) {
      expect(redTeamBrokePr([row({ ...clean, ...over })], pr, repo), JSON.stringify(over)).toBe(true);
    }
  });

  it('a long run of capitals is split in linear time, and text past the limit counts as security', () => {
    const plain = { category: 'correctness/style', summary: 'the loop is wrong' };
    const started = Date.now();
    expect(couldBeSecurity({ ...plain, summary: 'A'.repeat(19_900) })).toBe(false);
    expect(Date.now() - started).toBeLessThan(100);
    expect(SECURITY_TEXT_LIMIT).toBe(20_000);
    expect(couldBeSecurity({ ...plain, detail: 'a '.repeat(SECURITY_TEXT_LIMIT) })).toBe(true);
    expect(couldBeSecurity({ ...plain, note: { why: ['the token is printed'] } })).toBe(true);
    expect(couldBeSecurity({ ...plain, summary: 'the XMLParserToken' })).toBe(true);
  });

  it('a withheld summary holds', () => {
    expect(couldBeSecurity({ category: 'correctness/style', summary: 'reason withheld' })).toBe(true);
  });

  it('a withheld re-check reason alone does not hold', () => {
    const plain = { category: 'correctness/style', summary: 'the loop is wrong' };
    for (const field of ['recheck', 'recheckReason']) expect(couldBeSecurity({ ...plain, [field]: 'reason withheld' }), field).toBe(false);
  });

  it('a read whose commit was not pinned is degraded and exempts nothing', () => {
    const base = raw([]);
    const read = shapeReadFinding({ ...base, headUnpinned: true, net: { ...base.net, paths: [], scored: false, reason: 'head-unpinned' } }, { pr, repo });
    expect(read).toMatchObject({ degraded: true, degradedReason: 'head-unpinned', headUnpinned: true });
    expect(redTeamCardOnly({ netChangedFiles: ['backlog/1-a-card.md'], netRenameSources: [], headUnpinned: true })).toBe(false);
    expect(redTeamCardOnly({ netChangedFiles: ['backlog/1-a-card.md'], netRenameSources: [] })).toBe(true);
  });

  // The five guards of the lighter rule that had no direct case.
  it('a referral of the security seat holds even with a harmless category', () => {
    const read = review().findings.read;
    const original = { category: 'coverage', summary: 'no test' };
    expect(followUpOnly({ repo, read, verdict: CLEAN, referrals: [{ seat: 'judge', original }] })).toBe(true);
    expect(followUpOnly({ repo, read, verdict: CLEAN, referrals: [{ seat: 'judgeSecurity', original }] })).toBe(false);
  });

  it('a head that needs a person never takes follow-ups', () => {
    const read = review().findings.read;
    expect(followUpOnly({ repo, read, verdict: CLEAN })).toBe(true);
    expect(followUpOnly({ repo, read: { ...read, humanRequired: true }, verdict: CLEAN })).toBe(false);
  });

  it.each(['deferredByGuard', 'deferredByCap'])('a no-way-in skip with %s is not restarted as a lost clearance', flag => {
    const status = { status: 'finished', head, result: { status: 'skipped', policy: 'no-way-in' } };
    expect(redTeamSkipMayRestart(status)).toBe(true);
    expect(redTeamSkipMayRestart({ ...status, result: { ...status.result, [flag]: true } })).toBe(false);
  });

  it('clean earlier rounds leave the clean later head skipped', async () => {
    expect(await later([writeUp(CLEAN), note(CLEAN), redTeam([]), { body: 'thanks' }])).toEqual(noWayIn);
  });

  it('an unknown answer counts as yes', async () => {
    for (const comments of [undefined, null, 'x', {}, [{}], [{ body: '## Human review verdict \u2014 x#1' }], [{ body: '### Findings (2)' }]]) {
      expect(hadSecurityFinding(comments), JSON.stringify(comments)).toBe(true);
    }
    const { hadSecurityFinding: _fact, ...read } = review().findings.read;
    expect(await produce({ ...review(), findings: { read } })).toEqual(REACHED);
  });

  it('a finding without a category, or a review without a security answer, is marked as seen', () => {
    for (const verdict of [{ ...CLEAN, findings: [{ summary: 'x' }] }, { ...CLEAN, lenses: ['correctness'] }, undefined,
      { ...CLEAN, referrals: [{ seat: 'judgeSecurity', original: { category: 'correctness' } }] }]) {
      expect(securityMark(verdict), JSON.stringify(verdict)).toBe(SECURITY_MARKS.SEEN);
    }
    expect(securityMark(CLEAN)).toBe(SECURITY_MARKS.NONE);
  });

  it('a confirmed red-team break in the thread keeps the pass', async () => {
    expect(await later([redTeam([BREAK])])).toEqual(REACHED);
  });

  it('in a thread of 101 comments the 1st and the 101st are both seen', async () => {
    const filler = Array.from({ length: 100 }, (_, i) => ({ body: `comment ${i}` }));
    for (const hit of [writeUp(SEEN), redTeam([BREAK])]) {
      for (const comments of [[hit, ...filler], [...filler, hit]]) {
        expect(comments).toHaveLength(101);
        expect(await later(comments)).toEqual(REACHED);
      }
    }
    expect(await later([...filler, writeUp(CLEAN)])).toEqual(noWayIn);
  });

  const row = { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: 'b'.repeat(40), status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 0, foldedVerdict: 'accept' };
  /** The row with `more` on it, its count following its list as the writer's does. */
  const withRow = more => ({ ...row, ...more, findingsCount: (more.findings ?? row.findings).length });
  const missRows = () => buildMissRows({ pr, repo, rev: 'b'.repeat(40), runCallId: 'c', redTeamProvider: 'codex', redTeamModel: 'm',
    builder: { provider: 'claude', model: 'm', taskType: null, source: 'trailer' }, confirmed: [BREAK] });

  // The seat row's append failed; the miss rows and the result comment stand.
  it('a red-team-miss row alone keeps the pass, and the next head gets no clearance', async () => {
    const records = missRows();
    expect(records.every(r => r.seat === undefined)).toBe(true);
    expect(await produce(review(), { records })).toEqual(REACHED);
    expect(await produce(review(), { records: [records[0]] })).toEqual(REACHED);
    const history = JSON.stringify({ version: 1, records });
    expect(merge(noWayIn, review(), ON, { history })).toMatchObject({ settled: { outcome: 'non-policy' }, comments: [] });
    expect(await later([redTeam([BREAK])])).toEqual(REACHED);
  });

  it('a miss row of another PR or repository changes nothing; one that names neither counts', async () => {
    const [miss] = missRows();
    expect(await produce(review(), { records: [{ ...miss, pr: pr + 1 }] })).toEqual(noWayIn);
    expect(await produce(review(), { records: [{ ...miss, repo: 'other/repo' }] })).toEqual(noWayIn);
    expect(await produce(review(), { records: [{ ...miss, pr: undefined, repo: '' }] })).toEqual(REACHED);
  });

  it('a read of another commit than the head GitHub named refuses the exemption, early pass included', async () => {
    const shapedRead = shapeReadFinding({ ...raw([]), headMismatch: true }, { pr, repo });
    expect(shapedRead.headMismatch).toBe(true);
    expect(shaped([]).headMismatch).toBeUndefined();
    const payload = review();
    payload.findings.read.headMismatch = true;
    expect(await produce(payload)).toEqual(REACHED);
    expect(await speculateRedTeam({ repo, pr, read: payload.findings.read, env: ON, resume: false }, seatIo())).toEqual(REACHED);
    expect(merge(noWayIn, payload)).toMatchObject({ settled: { outcome: 'non-policy' }, comments: [] });
  });

  it('a row whose second check did not end ok, or that holds a confirmed finding, is a break', async () => {
    for (const more of [{ recheckStatus: 'error' }, { recheckStatus: 'pending' }, { recheckStatus: null },
      { recheckStatus: 'not-needed', findings: [{ summary: 's' }] }, { recheckStatus: 'ok', findings: [{ confirmedByRecheck: true }] },
      { recheckStatus: 'ok', findings: 'x' }]) {
      expect(await produce(review(), { records: [withRow(more)] }), JSON.stringify(more)).toEqual(REACHED);
    }
  });

  it('a row with a clean second check, or none needed, is harmless', async () => {
    const clean = { couldBeSecurity: false, category: 'edge-case', summary: 'the loop is wrong', confirmedByRecheck: false, filesRead: ['a.ts'] };
    for (const more of [{ recheckStatus: 'ok', findings: [clean] }, { recheckStatus: 'not-needed', findings: [] }]) {
      expect(await produce(review(), { records: [withRow(more)] }), JSON.stringify(more)).toEqual(noWayIn);
    }
  });

  it('a stored verdict that does not say whether security was raised exempts nothing', () => {
    for (const securityRaised of [undefined, null, 0, '', 'false', true]) {
      const payload = review(undefined, { securityRaised }), name = String(securityRaised);
      expect(redTeamNoWayIn({ repo, read: payload.findings.read, loopPayload: payload }), name).toBe(false);
      expect(securityMark({ ...CLEAN, securityRaised }), name).toBe(SECURITY_MARKS.SEEN);
      expect(merge(noWayIn, payload), name).toMatchObject({ settled: { outcome: 'non-policy' }, comments: [] });
    }
  });

  /** Finish a red-team pass over one unconfirmed finding, keeping what it stores and posts. */
  async function storePass(summary) {
    const found = { summary, category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', failure_scenario: 'x',
      findingClass: 'live-reproduced', classBasis: 'read' };
    const rows = [], posted = [];
    const io = { env: ON, log: vi.fn(), readRecords: () => [], append: r => rows.push(r), listComments: () => [],
      postComment: ({ body }) => posted.push({ body }) };
    const findings = applyRecheck([found], { checks: [{ index: 0, confirmed: false, unverifiable: false,
      reason: 'relevant code refutes claim', filesRead: ['a.ts'], findingClass: 'live-reproduced', classBasis: 'read' }] });
    await completeRedTeam({ repo, pr, loopPayload: review(), pass: { rev: head, provider: 'codex', model: 'm', effort: 'high', callId: 'c',
      call: { status: 'ok' }, parsed: { 'red-team': { ok: true, verdict: 'changes', findings: [found] } }, findings, recheckStatus: 'ok',
      evidence: {}, quota: {}, body: '' } }, io);
    return { rows, posted };
  }

  it('a concern past the cut of a stored or posted finding still counts', async () => {
    const long = 'the loop is wrong. '.repeat(40);
    const { rows, posted } = await storePass(`${long}the token is printed`);
    expect(redTeamBrokePr(rows, pr, repo)).toBe(true);
    expect(hadSecurityFinding(posted)).toBe(true);
    // Finishing the same pass later, from the cut row alone, says the same.
    const again = [];
    await speculateRedTeam({ repo, pr, read: review().findings.read, env: ON },
      { ...seatIo(rows), env: ON, listComments: () => [], postComment: ({ body }) => again.push({ body }) });
    expect(hadSecurityFinding(again)).toBe(true);
    const harmless = await storePass(long);
    expect(redTeamBrokePr(harmless.rows, pr, repo)).toBe(false);
    expect(hadSecurityFinding(harmless.posted)).toBe(false);
  });

  // An older writer cut a field and then joined its white space, so its length says nothing about a cut.
  it.each(['summary', 'failure_scenario', 'classBasis'])('an older row or comment with no stored answer is uncertain: %s', field => {
    const text = `the loop is wrong.${' '.repeat(590)}`.slice(0, 600).replace(/\s+/g, ' ').trim();
    const finding = { category: 'edge-case', summary: 's', findingClass: 'live-reproduced', confirmedByRecheck: false, filesRead: ['a.ts'], [field]: text };
    const rows = findings => [withRow({ recheckStatus: 'ok', findings })];
    expect(redTeamBrokePr(rows([finding]), pr, repo)).toBe(true);
    expect(hadSecurityFinding([redTeam([finding])])).toBe(true);
    const no = { ...finding, couldBeSecurity: false };
    expect(redTeamBrokePr(rows([no]), pr, repo)).toBe(false);
    // A comment is read as a "no" only when whole: every sub-line there.
    const whole = { classBasis: 'read', failure_scenario: 'it stops', recheckReason: 'relevant code refutes claim', ...no };
    expect(hadSecurityFinding([redTeam([no])])).toBe(true);
    expect(hadSecurityFinding([redTeam([whole])])).toBe(false);
  });

  it('an older row or comment with no findings stays a no', () => {
    expect(redTeamBrokePr([{ ...row, recheckStatus: 'not-needed', findings: [] }], pr, repo)).toBe(false);
    expect(hadSecurityFinding([redTeam([])])).toBe(false);
  });

  it('a row that says findings were left out counts', () => {
    expect(redTeamBrokePr([{ ...row, recheckStatus: 'ok', findings: [], droppedFindings: 1 }], pr, repo)).toBe(true);
  });

  it('a stored finding is unconfirmed only when neither flag says confirmed', () => {
    const clean = { couldBeSecurity: false, category: 'edge-case', summary: 'the loop is wrong', confirmedByRecheck: false, filesRead: ['a.ts'] };
    const ask =confirmed => redTeamBrokePr([withRow({ recheckStatus: 'ok', findings: [{ ...clean, confirmed }] })], pr, repo);
    for (const confirmed of [true, 'true', 'false', null, 0]) expect(ask(confirmed), String(confirmed)).toBe(true);
    expect(ask(false)).toBe(false);
  });
});
