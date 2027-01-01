// @vitest-environment node
// (node: the carried-check writer reads its App id setting through a file: URL, as the daemon does.)
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runReviewJob, createReviewJobIo } from '../review-job.mjs';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildCarryRecordBody } from '../../lib/human-clearance-carry.mjs';
import { normalizeDiffFingerprint, parseLatestHumanClearedSha } from '../../lib/review-escalation.mjs';
import { latestAcceptRecord } from '../../lib/accept-carry-forward.mjs';
import { redTeamForHead, redTeamResultCommentForHead, isPublishableRedTeamResult } from '../../lib/red-team-gate.mjs';
import { renderRedTeamComment } from '../review-extra-seats.mjs';
import { planRedTeamOnSkip, sourceCheckedPublisher, carriedCheckPublisher } from '../../lib/review-red-team-on-skip.mjs';
import { resolveCarryAcrossClearedHead } from '../../lib/rebase-verdict-carry.mjs';
import { redTeamStatusDir, readCarriedCheckUnpublished, createCarriedCheckPublisher } from '../../lib/drain-red-team-evidence.mjs';
import { publishRedTeamCheckFromLive } from '../../lib/red-team-check-run.mjs';
import * as mechanicalCarrySetting from '../../lib/human-clearance-mechanical-carry-setting.mjs';
import { parseVerdictCarriedMarker } from '../../lib/rebase-verdict-carry.mjs';
import { gateOutcomesForHead, parseRedTeamComment, redTeamGateMarker, redTeamResultId } from '../../lib/red-team-gate.mjs';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import * as dispatchPlanning from '../review-dispatch.mjs';
import { buildExitRulingMark } from '../../conveyor/exit-ruling-mark.mjs';
import { buildMqFailureRoute } from '../../lib/mq-failure-route.mjs';
import { reviewRounds } from '../../conveyor/takeover-budget.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
// Which results count (edit history, author) is held by rebase-verdict-carry.test.mjs; here every fixture result counts.
// Most cases here are about the move, not the result's author: the counting rule is off unless `countingRule.on`.
const countingRule = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/red-team-result-counts.mjs', async original => {
  const real = await original();
  return { ...real, uncountedRedTeamResult: (...args) => (countingRule.on ? real.uncountedRedTeamResult(...args) : null) };
});
vi.mock('../../lib/github-app-identity.mjs',async original => ({ ...await original(), readBotLogins: () => ['web-everything', 'web-everything[bot]', 'plateau-merger'] }));
const { readFileSync: readRollbackBody } = await vi.importActual('node:fs');
const a = 'a'.repeat(40), b = 'b'.repeat(40), p = 'c'.repeat(40);
const checkApp = { id: 1 };
const trusted = body => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body });
const idleWitness = () => ({ rawWriter: { parsed: null }, seats: [], markers: { retry: false, redispatch: null } });
// #6606: a carry needs a publishable result on the source head. This is the canonical policy-clear result, and the
// gate decision is bound to it, as the gate records one (a carry moves only decisions made on the carried result).
const clearA = `<!-- we:red-team-advisory pr=1 rev=${a} -->\n\nRed team not required on this head: not owed (stored review)`;
const gateA = redTeamGateMarker(1, a, 'card-queued', redTeamResultId(parseRedTeamComment(clearA)));
function fixture() {
  return { root: '.', now: () => 0, readRequestOwner: () => 'ours', claim: () => ({ ok: true }), unclaim: vi.fn(), report: vi.fn(), log: vi.fn(),
    redTeamStatus: () => {},
    readPrevCompletion: () => null, newActorId: () => 'actor', prepareLane: () => ({ head: 'a'.repeat(40) }), acquireLane: () => ({ lanePath: 'fake-lane' }), updateRecord: vi.fn(), releaseLane: vi.fn(),
    carryAcrossRebaseSetting: () => ({ value: 'on', source: 'test' }),
    readCarryEvidence: () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`), trusted(clearA), trusted(gateA)] }),
    contributionPatchId: () => p, restampVerdict: vi.fn(() => ({ ok: true })), postCarryComment: vi.fn(),
    publishCarriedCheck: vi.fn(() => ({ ok: true })), markCarriedCheckOwed: vi.fn(),
    runLoop: vi.fn(() => ({ status: 0, stdout: JSON.stringify({ stopped: 'complete', verdict: { verdict: 'accept', loop: { outcome: 'converged' } } }) })),
    runExtraSeats: vi.fn(), runRedTeam: vi.fn(), startSpeculativeRedTeam: vi.fn(), speculativeRedTeamSetting: () => ({ enabled: true }),
  };
}
describe('merge-only carry jobs', () => {
  const state = usePolicyFixture(Date.parse('2026-12-13T13:00:00Z'));
  const repo = 'web-everything/web-everything';
  let planner;
  beforeEach(() => { planner = vi.spyOn(dispatchPlanning, 'planReviewDispatch').mockReturnValue({ pr: 1, repo, laneRepo: state.root, sessionSlug: 'review-fixture' }); });
  afterEach(() => planner.mockRestore());
  function onlyFixture(withHeadBoundNotes = true) {
    const io = fixture(), comments = [trusted(`<!-- reviewed-sha: ${a} -->`), trusted(clearA), trusted(gateA),
      trusted(buildExitRulingMark({ repo, pr: 1, head: a, fixRounds: 0, reviewRounds: 0, key: 'review.loop.exit.PR1', setAt: '2026-12-13 12:00 ET' })),
      // Only producer-rendered, head-bound CI evidence can cross the merge proof.
      { author: { login: 'plateau-merger', ...gqlAccount('plateau-merger') }, body: buildMqFailureRoute({ repo, pr: 1, head: a,
        complete: true, failureProven: true, failedJobs: ['test'], testFiles: [], assertions: [] }) }]
      .filter((_, index) => withHeadBoundNotes || index < 3);
    comments.forEach((c, i) => { c.id = `fixture-${i}`; c.createdAt = `2026-12-13T12:0${i}:00Z`; });
    return { ...io, root: state.root, now: () => Date.parse('2026-12-13T13:00:00Z'),
      mergeOnlyCarrySetting: () => ({ value: 'on', source: 'fixture' }),
      mergeOnlyMove: vi.fn(() => ({ ok: true, fromSha: a, toSha: b, patchId: p })),
      readMergeOnlyCarryState: vi.fn(() => ({ witness: idleWitness(),
        evidence: { inFlight: false, queued: false, recorded: false, seatRecorded: false }, status: null, journal: null })),
      readCarryEvidence: vi.fn(() => ({ headSha: b, comments: [...comments], labels: ['review:accepted'], reviews: [] })),
      acquireLane: vi.fn(() => { throw Error('carry-only acquired a lane'); }), carryHumanClearance: vi.fn(),
      restampVerdict: vi.fn(({ reason }) => { comments.push({ ...trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n\n${reason}\n<!-- reviewed-sha: ${b} -->`), id: 'IC_carry_attempt', createdAt: '2026-12-13T12:10:00Z' }); return { ok: true }; }),
      revokeCarryRestamp: vi.fn(({ reason }) => { for (const comment of comments) if (comment.body.split('\n').includes(reason)) comment.body = comment.body.replaceAll('<!--', '&lt;!--'); return { ok: true }; }),
      postCarryComment: vi.fn(({ body }) => { comments.push({ ...trusted(body), id: 'IC_carry_envelope', createdAt: '2026-12-13T12:11:00Z' }); return { ok: true }; }) };
  }
  const run = io => runReviewJob({ pr: 1, repo, expectedHead: b, carryOnly: true }, io);
  const noRound = io => { for (const key of ['acquireLane', 'runLoop', 'runExtraSeats', 'runRedTeam', 'startSpeculativeRedTeam', 'carryHumanClearance']) expect(io[key]).not.toHaveBeenCalled(); };
  function wireRollback(io) {
    const env = { WE_SHARED_RUNS_DIR: join(state.root, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(state.root, 'locks') };
    const real = createReviewJobIo({ root: state.root, env,
      readComments: () => io.readCarryEvidence().comments,
      exec: (file, args) => {
        expect(file).toBe('gh'); expect(args).toContain('graphql');
        const id = args.find(arg => arg.startsWith('id=')).slice(3);
        io.readCarryEvidence().comments.find(c => c.id === id).body = readRollbackBody(args.find(arg => arg.startsWith('body=@')).slice(6), 'utf8');
        return JSON.stringify({ data: { updateIssueComment: { issueComment: { id } } } });
      } });
    io.revokeCarryRestamp = vi.fn(real.revokeCarryRestamp);
    io.markCarriedCheckOwed = vi.fn(real.markCarriedCheckOwed);
    return () => readCarriedCheckUnpublished({ repo, pr: 1, head: b, env });
  }
  function assertRefusedRecovery(io, readCarriedCheck) {
    const { comments } = io.readCarryEvidence();
    expect(redTeamResultCommentForHead(comments, 1, b)).toBeNull();
    expect(gateOutcomesForHead(comments, 1, b).size).toBe(0);
    expect(comments.some(c => parseVerdictCarriedMarker(c.body)?.toSha === b)).toBe(false);
    const rows = planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: 1 }],
      rawPrs: [{ number: 1, headRefOid: b, comments, labels: ['review:accepted'], reviews: [] }], now: 1000, env: {},
      readEvidence: () => ({ ok: false, reason: 'review-unfinished' }), readStatus: () => null, readSeal: null,
      setting: { enabled: true, retryCooldownMin: 0 }, readCarriedCheck, readReviewRuns: () => [],
      headNeverReviewed: () => false, lastDispatch: new Map() });
    // No completed review exists on this head: recovery must re-owe review, never settle or republish it.
    expect(rows[0]).toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
    if (readCarriedCheck()) {
      // Even a retry already queued before rollback must revalidate the thread before writing a check.
      const env = { WE_SHARED_RUNS_DIR: join(state.root, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(state.root, 'locks') };
      const gh = vi.fn(() => { throw Error('unexpected publication'); });
      const clearHold = vi.fn();
      const publish = createCarriedCheckPublisher({ env, writer: {
        publish: options => publishRedTeamCheckFromLive({ ...options, env, appId: checkApp.id, gh,
          readLive: () => ({ headRefOid: b, labels: ['review:accepted'] }), readComments: () => comments,
          readStandingRuling: () => null }), clearHold,
      } });
      expect(publish({ repo, pr: 1, headSha: b })).toMatchObject({ ok: false, reason: 'live red-team check not clear: no trusted red-team result on live head' });
      expect(gh).not.toHaveBeenCalled(); expect(clearHold).not.toHaveBeenCalled();
    }
  }
  function boundNotesFixture() {
    const io = onlyFixture(), read = io.readCarryEvidence;
    io.readCarryEvidence = vi.fn(() => {
      const live = read();
      return { ...live, comments: live.comments.filter(c => !c.body.startsWith('Removed from the merge queue:')) };
    });
    return io;
  }
  it.each(['restamp', 'envelope'])('rollback preserves an untrusted matching %s', artifact => {
    const reason = 'carry-attempt fixture-authorship';
    const body = artifact === 'restamp'
      ? `📌 review — acceptance re-stamped after a rebase (no new review)\n\n${reason}\n<!-- reviewed-sha: ${b} -->`
      : `${reason}\n${clearA.replace(a, b)}`;
    const comments = [{ ...trusted(body), id: 'IC_trusted' },
      { author: { login: 'untrusted-fixture' }, body, id: 'IC_untrusted' }];
    const exec = vi.fn((file, args) => {
      expect(file).toBe('gh'); expect(args).toContain('graphql');
      const id = args.find(arg => arg.startsWith('id=')).slice(3);
      comments.find(c => c.id === id).body = readRollbackBody(args.find(arg => arg.startsWith('body=@')).slice(6), 'utf8');
      return JSON.stringify({ data: { updateIssueComment: { issueComment: { id } } } });
    });
    const io = createReviewJobIo({ root: state.root, env: {}, exec, readComments: () => comments });
    expect(io.revokeCarryRestamp({ repo, pr: 1, newHead: b, reason,
      ...(artifact === 'envelope' ? { ownBody: body } : {}) })).toEqual({ ok: true });
    expect(comments[0].body).toContain('Merge-only carry refused');
    expect(comments[1].body).toBe(body);
    expect(exec).toHaveBeenCalledOnce();
  });
  it('audit a hold racing the restamp remains visible to the shared latest acceptance reader', async () => {
    const { readFileSync } = await vi.importActual('node:fs');
    for (const body of ['Do not merge', '🔁 review — changes requested', '<!-- drain-park-reason -->\nmanifest baseline mismatch']) {
      const io = boundNotesFixture(), read = io.readCarryEvidence, restamp = io.restampVerdict;
      let hold;
      io.restampVerdict = vi.fn(args => {
        hold = { ...trusted(body), id: 'IC_racing_hold', createdAt: '2026-12-13T12:09:00Z' };
        return restamp(args);
      });
      io.readCarryEvidence = () => {
        const live = read();
        if (hold) live.comments.splice(live.comments.findIndex(c => c.id === 'IC_carry_attempt'), 0, hold);
        return live;
      };
      const edit = vi.fn((file, args, options) => {
        expect(file).toBe('gh'); expect(args).toContain('graphql'); expect(options.env.GH_REPO).toBe(repo);
        const id = args.find(arg => arg.startsWith('id=')).slice(3);
        const edited = readFileSync(args.find(arg => arg.startsWith('body=@')).slice(6), 'utf8');
        io.readCarryEvidence().comments.find(c => c.id === id).body = edited;
        return JSON.stringify({ data: { updateIssueComment: { issueComment: { id } } } });
      });
      io.revokeCarryRestamp = createReviewJobIo({ root: state.root, env: {},
        readComments: () => io.readCarryEvidence().comments, exec: edit }).revokeCarryRestamp;
      expect(run(io)).toMatchObject({ outcome: 'carry-refused', reason: 'live carry evidence changed or holding' });
      const record = latestAcceptRecord(io.readCarryEvidence().comments);
      expect(record).toMatchObject({ sha: a, laterVerdict: true });
      expect(io.readCarryEvidence().comments.find(c => c.id === hold.id).body).toBe(body);
      expect(edit).toHaveBeenCalledOnce();
      for (const key of ['markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
      noRound(io);
    }
    // A failed or unconfirmed revocation keeps an independent, observed human hold.
    for (const artifact of ['restamp', 'envelope']) for (const failure of ['edit failed', 'edit unconfirmed', 'comments unreadable', 'ambiguous stamp', 'human hold unconfirmed']) {
      const reason = 'carry-attempt fixture-revocation', stamp = {
        ...trusted(artifact === 'restamp' ? `📌 review — acceptance re-stamped after a rebase (no new review)\n\n${reason}\n<!-- reviewed-sha: ${b} -->`
          : `${reason}\n${clearA.replace(a, b)}`), id: 'IC_revoke_failure' };
      const comments = [stamp], labels = [], exec = vi.fn((file, args) => {
        expect(file).toBe('gh');
        if (args.includes('graphql')) {
          if (failure === 'edit failed') throw Error('edit unavailable');
          return '{}';
        }
        if (args.includes('edit')) { expect(args).toContain('--add-label'); expect(args).toContain('review:human');
          if (failure !== 'human hold unconfirmed') labels.push({ name: 'review:human' }); return ''; }
        if (args.includes('view')) return JSON.stringify({ labels });
        throw Error('unexpected effect');
      });
      if (failure === 'ambiguous stamp') comments.push({ ...stamp, id: 'IC_second_stamp' });
      const io = createReviewJobIo({ root: state.root, env: {}, exec,
        readComments: () => { if (failure === 'comments unreadable') throw Error('comments unreadable'); return comments; } });
      expect(() => io.revokeCarryRestamp({ repo, pr: 1, newHead: b, reason, ...(artifact === 'envelope' ? { ownBody: stamp.body } : {}) }))
        .toThrow(failure === 'human hold unconfirmed' ? 'human hold unconfirmed' : 'review:human set');
      expect(labels).toEqual(failure === 'human hold unconfirmed' ? [] : [{ name: 'review:human' }]);
      expect(exec.mock.calls.at(-1)[1]).toContain('view');
    }
    const io = onlyFixture();
    io.restampVerdict.mockReturnValue({ ok: false, reason: 'restamp response lost' });
    io.revokeCarryRestamp.mockImplementation(() => { throw Error('revocation failed; review:human set'); });
    expect(run(io)).toMatchObject({ outcome: 'carry-refused', reason: expect.stringContaining('review:human set') });
    for (const key of ['markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
    noRound(io);
  });
  it('audit worker rechecks recovery, run evidence and carry journals before every carry write', () => {
    const idle = () => ({ witness: idleWitness(),
      evidence: { inFlight: false, queued: false, recorded: false, seatRecorded: false }, status: null, journal: null });
    for (const boundary of [1, 2, 3, 4, 5]) for (const kind of ['unfinished review', 'active witness', 'active pass', 'carry conflict',
      'unfinished journal', 'recorded seat', 'failed status', 'unreadable witness', 'incomplete witness', 'witness seat',
      'retry marker', 'unreadable carry evidence', 'missing reader', 'missing state', 'throwing state']) {
      const io = onlyFixture(), readCarriedCheck = wireRollback(io); let reads = 0;
      const changed = idle();
      if (kind === 'unfinished review') changed.evidence = { ok: false, reason: 'review-unfinished' };
      if (kind === 'active witness') changed.witness.rawWriter.parsed = { status: 'running' };
      if (kind === 'active pass') changed.evidence.inFlight = true;
      if (kind === 'carry conflict') changed.evidence.carryConflict = true;
      if (kind === 'unfinished journal') changed.journal = { step: 'comment' };
      if (kind === 'recorded seat') changed.evidence.seatRecorded = true;
      if (kind === 'failed status') changed.status = { status: 'finished', result: { status: 'failed', comment: 'withheld' } };
      if (kind === 'unreadable witness') changed.witness = { ok: false, reason: 'witness unreadable' };
      if (kind === 'incomplete witness') delete changed.witness.seats;
      if (kind === 'witness seat') changed.witness.seats.push({ result: 'failed' });
      if (kind === 'retry marker') changed.witness.markers.retry = true;
      if (kind === 'unreadable carry evidence') changed.witness.carryEvidence = { ok: false, reason: 'carry evidence unreadable' };
      io.readMergeOnlyCarryState = vi.fn(() => {
        if (++reads < boundary) return idle();
        if (kind === 'throwing state') throw Error('state unreadable');
        return kind === 'missing state' ? null : changed;
      });
      if (kind === 'missing reader') delete io.readMergeOnlyCarryState;
      expect(run(io).outcome, `${kind} at boundary ${boundary}`).toBe('carry-refused');
      expect(io.publishCarriedCheck).not.toHaveBeenCalled();
      if (boundary <= 2) expect(io.restampVerdict).not.toHaveBeenCalled();
      if (boundary <= 3) expect(io.markCarriedCheckOwed).not.toHaveBeenCalled();
      if (boundary <= 4) expect(io.postCarryComment).not.toHaveBeenCalled();
      if (boundary > 2) expect(latestAcceptRecord(io.readCarryEvidence().comments).sha).toBe(a);
      assertRefusedRecovery(io, readCarriedCheck);
      if (boundary >= 4 && kind !== 'missing reader') expect(readCarriedCheck()).toBe(true);
      noRound(io);
    }
    const key = { repo, pr: 1, head: b }, live = idle();
    const readWitness = vi.fn(() => live.witness), readEvidence = vi.fn(() => live.evidence),
      readStatus = vi.fn(() => null), readCarry = vi.fn(() => null);
    const io = createReviewJobIo({ root: state.root, env: {}, readWitness, readEvidence, readStatus, readCarry });
    expect(io.readMergeOnlyCarryState(key)).toEqual(live);
    for (const read of [readWitness, readEvidence, readStatus, readCarry]) expect(read).toHaveBeenCalledWith({ ...key, env: {} });
  });
  it.each(['refused response', 'lost response'])('audit a carry post with %s revokes published evidence before recovery', mode => {
    const io = onlyFixture(), readCarriedCheck = wireRollback(io), post = io.postCarryComment;
    io.postCarryComment = vi.fn(args => {
      post(args);
      if (mode === 'lost response') throw Error('post timed out after publication');
      return { ok: false };
    });
    expect(run(io).outcome).toBe('carry-refused');
    expect(readCarriedCheck()).toBe(true);
    assertRefusedRecovery(io, readCarriedCheck);
    expect(io.publishCarriedCheck).not.toHaveBeenCalled();
  });
  it.each(['review:pending', 'review-status:blocked'])('audit F2 job refuses conflicting label %s before writes', label => {
    const io = boundNotesFixture(), read = io.readCarryEvidence;
    io.readCarryEvidence = () => ({ ...read(), labels: ['review:accepted', label] });
    expect(run(io).outcome).toBe('carry-refused');
    for (const key of ['restampVerdict', 'markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
    noRound(io);
  });
  it.each(['Do not merge', '🔁 review — changes requested', '<!-- drain-park-reason -->\nmanifest baseline mismatch'])(
    'audit F4 a hold racing the restamp remains after the source acceptance (%s)', body => {
      const io = boundNotesFixture(), read = io.readCarryEvidence, restamp = io.restampVerdict;
      let hold = null;
      io.restampVerdict = vi.fn(args => {
        hold = { ...trusted(body), id: 'late-hold', createdAt: '2026-12-13T12:09:00Z' };
        return restamp(args);
      });
      io.readCarryEvidence = () => {
        const live = read();
        if (hold) live.comments.splice(live.comments.findIndex(c => c.body.includes(`<!-- reviewed-sha: ${b} -->`)), 0, hold);
        return live;
      };
      expect(run(io)).toMatchObject({ outcome: 'carry-refused', reason: 'live carry evidence changed or holding' });
      expect(io.restampVerdict).toHaveBeenCalledOnce();
      for (const key of ['markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
      noRound(io);
    });
  it('audit F4 the original acceptance remains usable through the job own restamp and envelope', () => {
    const io = boundNotesFixture();
    expect(run(io).outcome).toBe('carried'); expect(io.publishCarriedCheck).toHaveBeenCalledOnce(); noRound(io);
  });
  it('RJ1 carries only the proven live merge, restamps and posts without a lane or model', () => {
    const io = onlyFixture(); expect(run(io)).toMatchObject({ outcome: 'carried', fromSha: a, headSha: b, patchId: p });
    expect(io.mergeOnlyMove).toHaveBeenCalledWith(expect.objectContaining({ fromSha: a, toSha: b }));
    expect(io.restampVerdict).toHaveBeenCalledOnce(); expect(io.postCarryComment).toHaveBeenCalledOnce(); noRound(io);
  });
  it.each([true, false])('RJ1 producer envelope round-trips with carry-attempt reason %s', carryOnly => {
    const io = onlyFixture(carryOnly);
    expect(runReviewJob({ pr: 1, repo, expectedHead: b, carryOnly }, io).outcome).toBe('carried');
    const { reason } = io.restampVerdict.mock.calls[0][0];
    expect(reason.includes('carry-attempt ')).toBe(carryOnly);
    const body = io.postCarryComment.mock.calls[0][0].body;
    const { comments } = io.readCarryEvidence();
    expect(comments.find(c => c.id === 'IC_carry_attempt').body.split('\n')).toContain(reason);
    expect(redTeamForHead(comments, 1, b)).toMatchObject({ pr: 1, rev: b, findings: [] });
    expect(isPublishableRedTeamResult(redTeamForHead(comments, 1, b))).toBe(true);
    expect(body).toBe([
      redTeamGateMarker(1, b, 'card-queued', redTeamResultId(parseRedTeamComment(clearA))),
      `<!-- review-verdict-carried from=${a} to=${b} patch-id=${p} -->`,
      'Review verdict carried across an identical contribution.',
      clearA.replace(a, b),
    ].join('\n'));
    expect(redTeamResultCommentForHead(comments, 1, b)).toMatchObject({ carriedFrom: a });
    expect(parseVerdictCarriedMarker(body)).toMatchObject({ fromSha: a, toSha: b, patchId: p });
  });
  it.each([true, false])('RJ1 producer advisory retains laterVerdict false with carry-attempt reason %s', carryOnly => {
    const io = onlyFixture(carryOnly);
    const source = renderRedTeamComment({ pr: 1, rev: a, provider: 'codex', model: 'fixture',
      findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
    const original = io.readCarryEvidence().comments;
    original[1].body = source;
    original[2].body = redTeamGateMarker(1, a, 'card-queued', redTeamResultId(parseRedTeamComment(source)));
    expect(runReviewJob({ pr: 1, repo, expectedHead: b, carryOnly }, io).outcome).toBe('carried');
    const { comments } = io.readCarryEvidence();
    expect(latestAcceptRecord(comments)).toMatchObject({ sha: b, laterVerdict: false, laterBodyDerivedHold: false });
    expect(isPublishableRedTeamResult(redTeamForHead(comments, 1, b))).toBe(true);
    const body = io.postCarryComment.mock.calls[0][0].body;
    expect(body.slice(body.indexOf('<!-- we:red-team-advisory'))).toBe(source.replace(a, b));
  });
  it.each(['head moved', 'refused', 'exception', 'disabled', 'rebase disabled', 'bad result', 'labels unreadable', 'reviews unreadable', 'formal hold', 'held', 'restamp failed'])('RJ2 %s refuses without comments, lane or model', mode => {
    const io = onlyFixture();
    if (mode === 'head moved') { const read = io.readCarryEvidence; io.readCarryEvidence = () => ({ ...read(), headSha: p }); }
    if (mode === 'refused') io.mergeOnlyMove.mockReturnValue({ ok: false, reason: 'merge has conflicts' });
    if (mode === 'exception') io.mergeOnlyMove.mockImplementation(() => { throw Error('proof unreadable'); });
    if (mode === 'disabled') io.mergeOnlyCarrySetting = () => ({ value: 'off', source: 'fixture' });
    if (mode === 'rebase disabled') io.carryAcrossRebaseSetting = () => ({ value: 'off', source: 'fixture' });
    if (['bad result', 'labels unreadable', 'reviews unreadable', 'formal hold', 'held'].includes(mode)) {
      const read = io.readCarryEvidence;
      io.readCarryEvidence = () => { const e = read();
        if (mode === 'bad result') e.comments[1] = trusted(clearA.replace('not owed (stored review)', 'not\towed'));
        if (mode === 'labels unreadable') e.labels = null;
        if (mode === 'reviews unreadable') e.reviews = null;
        if (mode === 'held') e.labels.push('hold:fix');
        if (mode === 'formal hold') e.reviews.push({ state: 'CHANGES_REQUESTED', submitted_at: '2026-12-13T12:30:00Z', user: { login: 'human' } });
        return e; };
    }
    if (mode === 'restamp failed') io.restampVerdict.mockReturnValue({ ok: false, reason: 'own proof refused' });
    expect(run(io)).toMatchObject({ outcome: 'carry-refused' }); noRound(io); expect(io.postCarryComment).not.toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/merge-only carry refused .*fresh review and red team owed/));
  });
  it.each(['head', 'hold', 'unknown comment', 'unbound queue removal', 'reviews'])('RJ2 rechecks %s immediately before writes', kind => {
    const io = onlyFixture(), read = io.readCarryEvidence; let reads = 0;
    io.readCarryEvidence = () => { const e = read(); if (++reads >= 2) {
      if (kind === 'head') e.headSha = p;
      if (kind === 'hold') e.labels.push('review:human');
      if (kind === 'unknown comment') e.comments.push(trusted('Do not merge'));
      if (kind === 'unbound queue removal') e.comments.push({ author: { login: 'plateau-merger', ...gqlAccount('plateau-merger') }, body: 'Removed from the merge queue: CI FAILURE.' });
      if (kind === 'reviews') e.reviews = null;
    } return e; };
    expect(run(io)).toMatchObject({ outcome: 'carry-refused' });
    expect(io.restampVerdict).not.toHaveBeenCalled(); expect(io.postCarryComment).not.toHaveBeenCalled(); noRound(io);
  });
  it('RJ3 carry comments preserve the exit-ruling hold', () => {
    const io = onlyFixture();
    const holds = () => planReconcile({ repo: 'we', now: io.now(), agents: [], reviewLabelHeal: 'off',
      verdictSettings: { recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }, requiredChecks: ['test'], shadowDeps: {},
      prs: [{ number: 1, state: 'OPEN', headRefName: 'lane/fixture', headRefOid: b, baseRefName: 'main', rowsHead: b, rowsComplete: true,
        commentsComplete: true, labels: [{ name: 'review:changes' }], comments: io.readCarryEvidence().comments,
        mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'test', status: 'completed', conclusion: 'success', head_sha: b }], files: [{ path: 'scripts/fixture.mjs' }] }],
    }).notes.filter(n => n.kind === 'exit-ruling-hold');
    const before = holds(); expect(before).toHaveLength(1); expect(run(io).outcome).toBe('carried'); expect(holds()).toEqual(before);
  });
  it('RJ4 carry comments never consume a review round', () => {
    const io = onlyFixture(), before = reviewRounds(io.readCarryEvidence().comments);
    expect(run(io).outcome).toBe('carried'); expect(reviewRounds(io.readCarryEvidence().comments)).toEqual(before);
  });
});
describe('review job rebase carry', () => {
  it('restamps before one carry comment and starts no round or seats', () => {
    const io = fixture(); const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out.outcome).toBe('carried'); expect(io.restampVerdict).toHaveBeenCalledWith(expect.objectContaining({ newHead: b }));
    expect(io.postCarryComment).toHaveBeenCalledTimes(1);
    const body = io.postCarryComment.mock.calls[0][0].body;
    expect(parseVerdictCarriedMarker(body)).toEqual({ fromSha: a, toSha: b, patchId: p });
    expect([...gateOutcomesForHead([trusted(body)], 1, b)]).toEqual(['card-queued']);
    for (const key of ['runLoop', 'runExtraSeats', 'runRedTeam', 'startSpeculativeRedTeam']) expect(io[key]).not.toHaveBeenCalled();
    expect(io.restampVerdict.mock.invocationCallOrder[0]).toBeLessThan(io.postCarryComment.mock.invocationCallOrder[0]);
    expect(io.publishCarriedCheck).toHaveBeenCalledTimes(1);
    expect(io.publishCarriedCheck).toHaveBeenCalledWith(expect.objectContaining({
      pr: 1, repo: 'web-everything/web-everything', headSha: b,
    }));
    expect(io.postCarryComment.mock.invocationCallOrder[0]).toBeLessThan(io.publishCarriedCheck.mock.invocationCallOrder[0]);
    expect(out.checkPublished).toBe(true);
    // #6606: the retry marker precedes the comment, so a crash between comment and publication leaves the head owed.
    expect(io.markCarriedCheckOwed).toHaveBeenCalledWith({ pr: 1, repo: 'web-everything/web-everything', headSha: b });
    expect(io.markCarriedCheckOwed.mock.invocationCallOrder[0]).toBeLessThan(io.postCarryComment.mock.invocationCallOrder[0]);
  });
  it('a marker write failure is logged and the carry still comments and publishes', () => {
    const io = fixture();
    io.markCarriedCheckOwed.mockImplementation(() => { throw Error('EACCES'); });
    const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out).toMatchObject({ outcome: 'carried', checkPublished: true });
    expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/retry marker not written \(.*EACCES/));
    expect(io.postCarryComment).toHaveBeenCalledTimes(1);
  });
  it.each(['refused', 'throws'])('a %s check publication preserves the carried verdict without throwing', mode => {
    const io = fixture();
    io.publishCarriedCheck.mockImplementation(() => {
      if (mode === 'throws') throw Error('check API unavailable');
      return { ok: false, reason: 'check API unavailable' };
    });
    const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out).toMatchObject({ outcome: 'carried', headSha: b, checkPublished: false });
    expect(io.publishCarriedCheck).toHaveBeenCalledTimes(1);
    expect(io.postCarryComment).toHaveBeenCalledTimes(1);
    expect(io.postCarryComment.mock.invocationCallOrder[0]).toBeLessThan(io.publishCarriedCheck.mock.invocationCallOrder[0]);
    expect(io.runLoop).not.toHaveBeenCalled();
  });
  it.each(['off', 'unequal', 'unreadable', 'restamp-failed', 'red-team-pending', 'gate-with-hold'])('%s runs the normal arc without a carry comment', mode => {
    const io = fixture();
    if (mode === 'off') io.carryAcrossRebaseSetting = () => ({ value: 'off' });
    if (mode === 'unequal') io.contributionPatchId = ({ sha }) => sha === a ? p : a;
    if (mode === 'unreadable') io.readCarryEvidence = () => { throw Error('read failed'); };
    if (mode === 'restamp-failed') io.restampVerdict.mockReturnValue({ ok: false, reason: 'own proof refused' });
    if (mode === 'red-team-pending') io.readCarryEvidence = () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`)] });
    if (mode === 'gate-with-hold') io.readCarryEvidence = () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`),
      trusted(`<!-- we:red-team-gate pr=1 rev=${a} outcome=card-queued -->\nunknown hold`)] });
    const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out.outcome).not.toBe('carried'); expect(io.runLoop).toHaveBeenCalledTimes(1); expect(io.postCarryComment).not.toHaveBeenCalled();
    expect(io.publishCarriedCheck).not.toHaveBeenCalled();
    if (['red-team-pending', 'gate-with-hold'].includes(mode)) expect(io.restampVerdict).not.toHaveBeenCalled();
  });

  // #6606 red team: a carry must never post a result the live publisher refuses, or the carried head waits forever
  // for a check no retry can publish. The carry decision reads the re-keyed result with the publisher's own rule.
  const clear = (reason, rev = a) => trusted(`<!-- we:red-team-advisory pr=1 rev=${rev} -->\n\nRed team not required on this head: ${reason}`);
  const withAdvisory = advisory => () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`),
    trusted(`<!-- we:red-team-gate pr=1 rev=${a} outcome=card-queued -->`), advisory] });
  it('a canonical policy-clear result carries, re-keyed to the new head', () => {
    const io = fixture();
    io.readCarryEvidence = withAdvisory(clear('not owed (stored review)'));
    const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out.outcome).toBe('carried');
    expect(io.postCarryComment.mock.calls[0][0].body)
      .toContain(`<!-- we:red-team-advisory pr=1 rev=${b} -->\n\nRed team not required on this head: not owed (stored review)`);
  });
  it.each([
    ['a tab in the reason', clear('not\towed'), true],
    ['a whitespace-only reason', clear('   '), true],
    ['a line separator in the reason', clear(`not${String.fromCharCode(0x2028)}owed`), true],
    ['a paragraph separator in the reason', clear(`not${String.fromCharCode(0x2029)}owed`), true],
    ['no result at all beside the gate marker', null, true],
    // Refused earlier, by the approval guard, not by the publishability gate; pinned so neither path regresses.
    ['extra prose after the reason', trusted(`<!-- we:red-team-advisory pr=1 rev=${a} -->\n\nRed team not required on this head: x\nmore`), false],
    ['a finding-shaped line', trusted(`<!-- we:red-team-advisory pr=1 rev=${a} -->\n 1. [confirmed] x`), false],
  ])('a result the publisher would refuse (%s) is not carried: no restamp, owed marker or comment', (_, advisory, gated) => {
    const io = fixture();
    io.readCarryEvidence = advisory ? withAdvisory(advisory) : () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`),
      trusted(`<!-- we:red-team-gate pr=1 rev=${a} outcome=card-queued -->`)] });
    const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(out.outcome).not.toBe('carried');
    for (const key of ['restampVerdict', 'markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
    expect(io.runLoop).toHaveBeenCalledTimes(1);
    if (gated) expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/verdict carry unavailable \(carried red-team result is not publishable/));
  });
});

// #6606: the production carry publisher leaves a durable retry marker when its attempt is not confirmed, so the
// on-skip recovery pass republishes the check instead of skipping the carried head for good.
describe('review job carried check outbox wiring', () => {
  it('a refused carried-check publication leaves the head owed for recovery', async () => {
    const { createReviewJobIo } = await import('../review-job.mjs');
    const { readCarriedCheckUnpublished } = await import('../../lib/drain-red-team-evidence.mjs');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'carry-outbox-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(dir, 'locks'), WE_APP_ID: 'unset' };
    try {
      const exec = vi.fn(() => { throw Error('no GitHub in tests'); });
      const io = createReviewJobIo({ root: dir, env, exec });
      io.markCarriedCheckOwed({ pr: 2, repo: 'web-everything/web-everything', headSha: b });
      expect(readCarriedCheckUnpublished({ repo: 'web-everything/web-everything', pr: 2, head: b, env })).toBe(true);
      expect(io.publishCarriedCheck({ pr: 1, repo: 'web-everything/web-everything', headSha: b })).toMatchObject({ ok: false });
      expect(readCarriedCheckUnpublished({ repo: 'web-everything/web-everything', pr: 1, head: b, env })).toBe(true);
      expect(readCarriedCheckUnpublished({ repo: 'web-everything/web-everything', pr: 1, head: a, env })).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // #6606 referral (block): the default publisher built its gh as `{ ...options, cwd, env }` (the job env replaced the
  // WE-App writer env on the POST) and took `appId: env.WE_APP_ID`, which the review daemon never sets. The on-skip
  // recovery pass's default republisher had the same two defects; both now build from one shared publisher.
  it.each(['review job', 'on-skip recovery'])('the %s default publisher resolves the App id from the setting and POSTs the check as today\'s App', async site => {
    const { createReviewJobIo } = await import('../review-job.mjs');
    const { carriedCheckPublisher } = await import('../../lib/review-red-team-on-skip.mjs');
    const { readCarriedCheckUnpublished } = await import('../../lib/drain-red-team-evidence.mjs');
    const { renderRedTeamComment } = await import('../review-extra-seats.mjs');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'carry-writer-'));
    // The review daemon: a reviewer-role identity with its own inherited token, and no WE_APP_ID.
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(dir, 'locks'),
      WE_GITHUB_APP_ROLE: 'reviewer', GH_TOKEN: 'fixture-role-token' };
    const repo = 'web-everything/web-everything';
    const body = renderRedTeamComment({ pr: 1, rev: b, provider: 'codex', model: 'fixture', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
    const runs = [], writes = [];
    try {
      const exec = vi.fn((file, args, options = {}) => {
        expect(file).toBe('gh');
        if (args.includes('POST')) {
          writes.push({ args, env: options.env, cwd: options.cwd });
          // GitHub as the shim sees it: only today's App (the legacy role, no inherited token) may write.
          if (options.env?.WE_GITHUB_APP_ROLE !== 'legacy' || options.env?.GH_TOKEN) throw Error('HTTP 403: Resource not accessible by integration');
          if (String(args[1]).includes('/statuses/')) return '{}';
          runs.push({ ...JSON.parse(options.input), id: 100 + runs.length, app: { id: 5037855 } });
          return JSON.stringify({ id: 100 + runs.length - 1 });
        }
        // The writer's App probe: only an installation token may read this.
        if (String(args[1]).startsWith('installation/')) {
          if (options.env?.WE_GITHUB_APP_ROLE !== 'legacy' || options.env?.GH_TOKEN) throw Error('HTTP 403: Resource not accessible by integration');
          return '1';
        }
        if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: b, labels: [] });
        if (String(args).includes('/issues/1/comments'))
          return `${JSON.stringify({ id: 'n1', url: 'u', author: { login: 'web-everything', ...gqlAccount('web-everything') }, body, createdAt: '2026-11-07T12:00:00Z' })}\n`;
        if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 1 } } } } });
        if (String(args[1]).includes('/check-runs')) return JSON.stringify({ total_count: runs.length, check_runs: runs });
        if (/\/status\?/.test(String(args[1]))) return JSON.stringify({ total_count: 0, statuses: [] }); // no hold to clear
        throw Error(`unexpected gh read: ${args.join(' ')}`);
      });
      const publish = site === 'review job' ? createReviewJobIo({ root: dir, env, exec }).publishCarriedCheck
        : carriedCheckPublisher({ repo, env, run: (args, options) => exec('gh', args, options) });
      expect(publish({ pr: 1, repo, headSha: b })).toEqual({ ok: true });
      // Hold first (send-back item 1): the publication-hold status, then the one success check run. Every write runs as
      // today's App (the fixture holds no status, so no clear is posted).
      expect(writes.map(w => (String(w.args[1]).includes('/statuses/') ? 'hold' : 'check'))).toEqual(['hold', 'check']);
      for (const write of writes) {
        expect(write.env).toMatchObject({ WE_GITHUB_APP_ROLE: 'legacy', WE_SHARED_RUNS_DIR: env.WE_SHARED_RUNS_DIR });
        expect(write.env.GH_TOKEN).toBeUndefined();
        if (site === 'review job') expect(write.cwd).toBe(dir);
      }
      expect(runs).toEqual([expect.objectContaining({ app: { id: 5037855 }, external_id: `${repo}#1`, conclusion: 'success' })]);
      expect(readCarriedCheckUnpublished({ repo, pr: 1, head: b, env })).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('human clearance remains owned by restamp', () => {
  it.each([true, false])('equal patches carry human clearance only if the restamp agrees (%s)', async agrees => {
    const { decideRestampHumanClearance, buildVerdictComment } = await import('../../review-set-label.mjs');
    const { parseLatestHumanClearedSha, parseReviewedSha, decideContradictoryVerdictHeal } = await import('../../lib/review-escalation.mjs');
    const oldDiff = 'diff --git a/file b/file\n--- a/file\n+++ b/file\n@@ -1 +1 @@\n-old\n+new\n';
    const comments = [trusted(buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: a, reviewedDiff: oldDiff })),
      trusted(clearA), trusted(gateA)];
    const io = fixture(); io.readCarryEvidence = () => ({ headSha: b, comments });
    io.restampVerdict = vi.fn(() => {
      const humanClearance = decideRestampHumanClearance({ comments, headSha: b, headDiff: agrees ? oldDiff : oldDiff.replace('+new', '+changed') });
      comments.push(trusted(buildVerdictComment({ to: 'restamp', actor: 'review-carry', headSha: b, reviewedDiff: oldDiff, humanClearance })));
      return { ok: true };
    });
    expect(runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io).outcome).toBe('carried');
    comments.push(trusted(io.postCarryComment.mock.calls[0][0].body));
    expect(parseLatestHumanClearedSha(comments)).toBe(agrees ? b : null);
    const heal = decideContradictoryVerdictHeal({ currentLabels: ['review:accepted', 'review:human'], headSha: b,
      humanClearedSha: parseLatestHumanClearedSha(comments), acceptedSha: parseReviewedSha(comments), fetchOk: true });
    expect(heal.heal).toBe(!agrees);
    const { sweepReviewHoldLabels } = await import('../../conveyor/review-hold-reconcile.mjs');
    const provider = { readPrState: () => ({ state: 'OPEN', number: 1, labels: ['review:accepted', 'review:human'], headRefOid: b }),
      postComment: vi.fn(), setLabels: vi.fn() };
    const swept = sweepReviewHoldLabels({ repo: 'web-everything/web-everything', listPrs: () => [{ number: 1, labels: ['review:accepted', 'review:human'] }],
      provider, readComments: () => comments, readPr: () => ({ ...provider.readPrState(), comments }), settings: { referralDefault: 'operator' }, acceptCarry: () => [], runRuling: () => [] });
    expect(swept[0].healed ?? []).toEqual(agrees ? [] : ['review:accepted']);

  });
  it('unequal patches never invoke the human restamp writer', () => {
    const io = fixture(); io.contributionPatchId = ({ sha }) => sha === a ? p : b;
    runReviewJob({ pr: 1, repo: 'web-everything/web-everything' }, io);
    expect(io.restampVerdict).not.toHaveBeenCalled();
  });
});


describe('cleared-head carry (#7675)', () => {
  let dir, mechanicalSetting;
  const repo = 'web-everything/web-everything';
  const diff = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n';
  const fingerprint = normalizeDiffFingerprint(diff);
  const record = (id, body) => ({ id, author: { login: 'chalbert', ...gqlAccount('chalbert') }, body });
  const clear = sha => record(`IC_clear_${sha}`, `<!-- reviewed-sha: ${sha} -->\n<!-- reviewed-diff: ${fingerprint} -->\n<!-- cleared-human: chalbert -->`);
  const advisory = () => renderRedTeamComment({ pr: 1, rev: a, provider: 'codex', model: 'fixture', findings: [],
    recheckStatus: 'complete', foldedVerdict: 'accept', findingClasses: {} });
  const thread = () => [record('IC_accept', `<!-- reviewed-sha: ${a} -->`), record('IC_advisory', advisory()), clear(a),
    { ...record('IC_carrier', buildCarryRecordBody({ fromSha: a, toSha: b, fingerprint, actor: 'chalbert', headDiffText: diff, sourceId: `IC_clear_${a}` })),
      author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cleared-head-'));
    vi.stubEnv('WE_HUMAN_CLEARANCE_MECHANICAL_CARRY', 'refuse');
    vi.stubEnv('WE_TELEMETRY', 'off');
    mechanicalSetting = vi.spyOn(mechanicalCarrySetting, 'resolveMechanicalCarrySetting').mockReturnValue({ value: 'refuse', source: 'fixture' });
  });
  afterEach(() => { mechanicalSetting.mockRestore(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
  const run = (io, opts = {}) => runReviewJob({ pr: 1, repo, pid: 123, loopTimeoutMs: 1000, ...opts }, io);
  function clearedFixture() {
    const io = fixture();
    Object.assign(io, { root: dir, acquireLane: () => ({ lanePath: join(dir, 'lane-fixture') }),
      prepareLane: () => ({ head: b }), carryAcrossClearedHeadSetting: () => ({ value: 'on', source: 'fixture' }),
      readCarryEvidence: vi.fn(() => ({ headSha: b, comments: thread() })),
      readCarryReviews: vi.fn(() => []), readSourceRedTeamStatus: vi.fn(() => null) });
    return io;
  }
  function normal(io, opts) {
    expect(run(io, opts).outcome).not.toBe('carried');
    expect(io.runLoop).toHaveBeenCalledTimes(1);
    for (const key of ['restampVerdict', 'markCarriedCheckOwed', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledWith(expect.stringContaining('cleared-head carry not applied ('));
  }
  it('J1 dark default runs the normal path and logs off (default)', () => {
    const io = clearedFixture();
    io.carryAcrossClearedHeadSetting = () => resolveCarryAcrossClearedHead({ env: {}, readFile: () => '{}' });
    normal(io);
    expect(io.log).toHaveBeenCalledWith('review-job: carryAcrossClearedHead=off (default)');
  });
  it('J2 carries once in outbox/post/publish order, preserves clearance and runs no review seats', () => {
    const io = clearedFixture();
    expect(run(io)).toMatchObject({ outcome: 'carried', via: 'cleared-head', fromSha: a, headSha: b, checkPublished: true });
    for (const key of ['restampVerdict', 'runLoop', 'runExtraSeats', 'runRedTeam', 'startSpeculativeRedTeam']) expect(io[key]).not.toHaveBeenCalled();
    expect(io.postCarryComment).toHaveBeenCalledTimes(1);
    expect(io.markCarriedCheckOwed.mock.invocationCallOrder[0]).toBeLessThan(io.postCarryComment.mock.invocationCallOrder[0]);
    expect(io.postCarryComment.mock.invocationCallOrder[0]).toBeLessThan(io.publishCarriedCheck.mock.invocationCallOrder[0]);
    const body = io.postCarryComment.mock.calls[0][0].body;
    expect(body).not.toMatch(/we:red-team-gate|reviewed-sha/);
    const comments = [...thread(), record('IC_carried', body)];
    expect(parseLatestHumanClearedSha(comments)).toBe(b);
    expect(redTeamResultCommentForHead(comments, 1, b).carriedFrom).toBe(a);
    expect(latestAcceptRecord(comments)).toMatchObject({ sha: b, laterVerdict: false, laterBodyDerivedHold: false });
    expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/red-team result carried .*under the live head's human clearance.*no restamp, no review/));
    expect(io.readCarryEvidence).toHaveBeenCalledTimes(2);
    expect(io.readSourceRedTeamStatus).toHaveBeenCalledTimes(2);
  });
  // Both carries through the job with the real counting rule: an unedited result of the red team's app travels, an
  // edited one, one of unknown history and one from another account do not.
  describe('counting rule', () => {
    const by = (login, c) => ({ ...c, author: { login, ...gqlAccount(login) } });
    beforeEach(() => { countingRule.on = true; vi.stubEnv('WE_DELIVERY_IDENTITY', 'none'); });
    afterEach(() => { countingRule.on = false; });
    const found = (rev, impactIfUnfixed) => renderRedTeamComment({ pr: 1, rev, provider: 'codex', model: 'fixture', recheckStatus: 'ok',
      foldedVerdict: 'accept', findings: [{ summary: 's', category: 'edge-case', impactIfUnfixed, confirmedByRecheck: true }] });
    // One source thread, and what a later read of it can show. `step` is the read on which the change first appears.
    const changes = {
      'the source result was edited': t => ({ ...t, unedited: t.unedited.filter(id => id !== 'IC_result') }),
      'the source result changed account': t => ({ ...t, comments: t.comments.map(c => (c.id === 'IC_result' ? by('chalbert', c) : c)) }),
      'a break arrived on the new head': t => ({ ...t, comments: [...t.comments, { ...trusted(found(b, 'broken')), id: 'IC_late' }] }),
      'a break arrived on another revision': t => ({ ...t, comments: [...t.comments, { ...trusted(found(p, 'broken')), id: 'IC_late' }] }),
      'the thread is unreadable': t => ({ ...t, comments: null }),
    };
    // Reads: 1 plans; 2 precedes the restamp, 3 the owed marker, 4 the comment.
    it.each(['ordinary', 'merge-only'].flatMap(kind => Object.keys(changes).flatMap(what => [2, 4].map(step => [kind, what, step]))))(
      '%s carry publishes nothing when %s by read %s', (kind, what, step) => {
        const carryOnly = kind === 'merge-only';
        const source = [trusted(`<!-- reviewed-sha: ${a} -->`), by('web-everything', trusted(clearA)), trusted(gateA)]
          .map((c, i) => ({ ...c, id: ['IC_accept', 'IC_result', 'IC_gate'][i], createdAt: `2026-12-13T12:0${i}:00Z` }));
        const stamps = []; let reads = 0;
        const io = Object.assign(fixture(), {
          mergeOnlyCarrySetting: () => ({ value: 'on', source: 'fixture' }),
          mergeOnlyMove: () => ({ ok: true, fromSha: a, toSha: b, patchId: p }),
          readMergeOnlyCarryState: () => ({ witness: idleWitness(),
            evidence: { inFlight: false, queued: false, recorded: false, seatRecorded: false }, status: null, journal: null }),
          revokeCarryRestamp: () => ({ ok: true }),
          restampVerdict: vi.fn(() => { stamps.push({ ...trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n\n<!-- reviewed-sha: ${b} -->`),
            id: 'IC_stamp', createdAt: '2026-12-13T12:10:00Z' }); return { ok: true }; }),
          readCarryEvidence: () => {
            const t = { headSha: b, labels: ['review:accepted'], reviews: [], comments: [...source, ...stamps],
              unedited: ['IC_accept', 'IC_result', 'IC_gate', 'IC_stamp', 'IC_late'] };
            return ++reads >= step ? changes[what](t) : t;
          },
        });
        const out = runReviewJob({ pr: 1, repo: 'web-everything/web-everything', expectedHead: b, carryOnly }, io);
        expect(out.outcome).not.toBe('carried');
        if (step === 2) expect(io.restampVerdict).not.toHaveBeenCalled();
        expect(io.postCarryComment).not.toHaveBeenCalled(); expect(io.publishCarriedCheck).not.toHaveBeenCalled();
        expect(io.runLoop).toHaveBeenCalledTimes(carryOnly ? 0 : 1);
      });
    it.each(['ordinary', 'merge-only'])('%s carry publishes when every read agrees', kind => {
      const comments = [trusted(`<!-- reviewed-sha: ${a} -->`), by('web-everything', trusted(clearA)), trusted(gateA)]
        .map((c, i) => ({ ...c, id: `IC_${i}`, createdAt: `2026-12-13T12:0${i}:00Z` }));
      const io = Object.assign(fixture(), { readCarryEvidence: () => ({ headSha: b, labels: ['review:accepted'], reviews: [], comments, unedited: comments.map(c => c.id) }),
        mergeOnlyCarrySetting: () => ({ value: 'on', source: 'fixture' }), mergeOnlyMove: () => ({ ok: true, fromSha: a, toSha: b, patchId: p }),
        readMergeOnlyCarryState: () => ({ witness: idleWitness(),
          evidence: { inFlight: false, queued: false, recorded: false, seatRecorded: false }, status: null, journal: null }),
        revokeCarryRestamp: () => ({ ok: true }) });
      expect(runReviewJob({ pr: 1, repo: 'web-everything/web-everything', expectedHead: b, carryOnly: kind === 'merge-only' }, io).outcome).toBe('carried');
    });
    const threads = {
      'a newest result with only light findings from another account': [by('chalbert', trusted(found(a, 'degraded')))],
      'an earlier break behind a clean result': [trusted(found(a, 'broken')), by('web-everything', trusted(clearA))],
    };
    it.each(Object.keys(threads))('neither setting of the rule lets a carry leave behind %s', what => {
      // A host setting that softens send-back does not soften what the queue holds for.
      vi.stubEnv('WE_RED_TEAM_CONFIRMED_BREAKS', 'broken=advisory');
      const comments = [trusted(`<!-- reviewed-sha: ${a} -->`), ...threads[what], trusted(gateA)].map((c, i) => ({ ...c, id: `IC_${i}` }));
      const io = Object.assign(fixture(), { readCarryEvidence: () => ({ headSha: b, comments, unedited: comments.map(c => c.id) }) });
      expect(run(io).outcome).not.toBe('carried');
      for (const key of ['restampVerdict', 'postCarryComment', 'publishCarriedCheck']) expect(io[key]).not.toHaveBeenCalled();
    });
    const cases = [
      ['carries an unedited result of the red team app', 'web-everything', ids => ids, true],
      ['refuses an edited result', 'web-everything', ids => ids.filter(id => id !== 'IC_result'), false],
      ['refuses a result of unknown edit history', 'web-everything', () => undefined, false],
      ['refuses the operator account', 'chalbert', ids => ids, false],
      ['refuses another app', 'plateau-merger', ids => ids, false],
    ];
    it.each(cases)('rebase carry %s', (_, login, unedited, carried) => {
      const io = fixture(), ids = ['IC_accept', 'IC_result', 'IC_gate'];
      const comments = [trusted(`<!-- reviewed-sha: ${a} -->`), by(login, trusted(clearA)), trusted(gateA)]
        .map((c, i) => ({ ...c, id: ids[i] }));
      io.readCarryEvidence = () => ({ headSha: b, comments, unedited: unedited(ids) });
      expect(run(io).outcome === 'carried').toBe(carried);
      expect(io.postCarryComment).toHaveBeenCalledTimes(carried ? 1 : 0);
    });
    it.each(cases)('cleared-head carry %s', (_, login, unedited, carried) => {
      const io = clearedFixture();
      const comments = thread().map(c => (c.id === 'IC_advisory' ? by(login, { ...c, id: 'IC_result' }) : c));
      io.readCarryEvidence = vi.fn(() => ({ headSha: b, comments, unedited: unedited(comments.map(c => c.id)) }));
      if (!carried) return normal(io);
      expect(run(io)).toMatchObject({ outcome: 'carried', via: 'cleared-head' });
      expect(io.postCarryComment).toHaveBeenCalledTimes(1);
    });
  });
  it('J3 the outer rebase flag still controls creation', () => {
    const io = clearedFixture(); io.carryAcrossRebaseSetting = () => ({ value: 'off', source: 'fixture' });
    expect(run(io).outcome).not.toBe('carried');
    expect(io.runLoop).toHaveBeenCalledOnce(); expect(io.postCarryComment).not.toHaveBeenCalled();
  });
  it('ordinary carry has priority even with the cleared-head flag on', () => {
    const io = clearedFixture();
    io.readCarryEvidence = () => ({ headSha: b, comments: [trusted(`<!-- reviewed-sha: ${a} -->`), trusted(clearA), trusted(gateA)] });
    expect(run(io)).toMatchObject({ outcome: 'carried' });
    expect(io.restampVerdict).toHaveBeenCalledOnce(); expect(io.readSourceRedTeamStatus).not.toHaveBeenCalled();
  });
  const statuses = [undefined, {}, { status: 'queued' }, { status: 'running' }, { status: 'failed' },
    { status: 'finished', result: 'ran' }, { status: 'finished', result: { status: 'ran', comment: 'withheld' } },
    { status: 'finished', result: { status: 'ran', comment: 'error' } }, 'throws', 'changes', 'allowed value changes'];
  it.each(statuses)('J4 refuses unfinished, unpublished or changing source status: %j', status => {
    const io = clearedFixture();
    io.readSourceRedTeamStatus.mockImplementation(() => {
      if (status === 'throws') throw Error('corrupt source status');
      return status;
    });
    if (status === 'changes') io.readSourceRedTeamStatus.mockReset().mockReturnValueOnce(null).mockReturnValue({ status: 'running' });
    if (status === 'allowed value changes') io.readSourceRedTeamStatus.mockReset().mockReturnValueOnce(null).mockReturnValue({ status: 'finished' });
    normal(io);
  });
  it.each([null, { status: 'finished' }, { status: 'finished', result: { status: 'ran', comment: 'posted' } }])('J4 allows finished and published source status %j', status => {
    const io = clearedFixture(); io.readSourceRedTeamStatus.mockReturnValue(status);
    expect(run(io).outcome).toBe('carried');
  });
  it('J4b outbox failure refuses before comment or publication', () => {
    const io = clearedFixture(); io.markCarriedCheckOwed.mockImplementation(() => { throw Error('EACCES'); });
    expect(run(io).outcome).not.toBe('carried'); expect(io.runLoop).toHaveBeenCalledOnce();
    expect(io.postCarryComment).not.toHaveBeenCalled(); expect(io.publishCarriedCheck).not.toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/cleared-head carry not applied .*EACCES/));
  });
  it.each(['unequal', 'null', 'throws'])('J5 refuses patch-id %s', kind => {
    const io = clearedFixture(); io.contributionPatchId = ({ sha }) => {
      if (kind === 'throws') throw Error('git failed');
      return kind === 'null' ? null : sha === a ? p : a;
    }; normal(io);
  });
  it.each(['head moved', 'plain accept', 'newer source', 'source id changed', 'source index changed', 'review hold', 'reviews throw', 'reviews non-array', 'comments unreadable'])('J6 boundary refuses %s before any write', kind => {
    const io = clearedFixture();
    const changed = thread();
    if (kind === 'plain accept') changed.push(record('IC_plain', `<!-- reviewed-sha: ${b} -->`));
    if (kind === 'newer source') changed.push(record('IC_newer', advisory()));
    if (kind === 'source id changed') changed[1].id = 'IC_replaced';
    if (kind === 'source index changed') changed.unshift(record('IC_prefix', '<!-- reviewed-sha: ' + a + ' -->'));
    io.readCarryEvidence.mockReturnValueOnce({ headSha: b, comments: thread() }).mockReturnValue({ headSha: kind === 'head moved' ? p : b,
      comments: kind === 'comments unreadable' ? null : changed });
    if (kind === 'review hold') io.readCarryReviews.mockReturnValue([{ state: 'CHANGES_REQUESTED', user: { login: 'human' } }]);
    if (kind === 'reviews throw') io.readCarryReviews.mockImplementation(() => { throw Error('reviews unreadable'); });
    if (kind === 'reviews non-array') io.readCarryReviews.mockReturnValue(undefined);
    normal(io);
  });
  it('J7 refuses a mismatched dispatch head', () => { normal(clearedFixture(), { expectedHead: p }); });
  it.each([true, false])('J8 an ambiguous post is carried only when the exact body is visible (%s)', present => {
    const io = clearedFixture(); const comments = thread();
    io.readCarryEvidence.mockImplementation(() => ({ headSha: b, comments: [...comments] }));
    io.postCarryComment.mockImplementation(({ body }) => { if (present) comments.push(record('IC_post', body)); throw Error('timeout'); });
    const out = run(io);
    if (present) {
      expect(out).toMatchObject({ outcome: 'carried', checkPublished: false, via: 'cleared-head' });
      expect(io.runLoop).not.toHaveBeenCalled();
    } else { expect(out.outcome).not.toBe('carried'); expect(io.runLoop).toHaveBeenCalledOnce(); }
    expect(io.readCarryEvidence).toHaveBeenCalledTimes(3);
    expect(io.publishCarriedCheck).not.toHaveBeenCalled();
  });
  it.each(['throws', 'refuses'])('J9 failed publication %s stays carried with the outbox owed', kind => {
    const io = clearedFixture(); io.publishCarriedCheck.mockImplementation(() => {
      if (kind === 'throws') throw Error('check failed'); return { ok: false, reason: 'check refused' };
    });
    expect(run(io)).toMatchObject({ outcome: 'carried', checkPublished: false });
    expect(io.markCarriedCheckOwed).toHaveBeenCalledOnce(); expect(io.runLoop).not.toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledWith(expect.stringMatching(/carried check not published/));
  });
  it.each(['untrusted copy', 'different body', 'unreadable recovery'])('J8 refuses an ambiguous post with %s', kind => {
    const io = clearedFixture(); let attempted = false, body;
    io.postCarryComment.mockImplementation(input => { attempted = true; body = input.body; throw Error('post timeout'); });
    io.readCarryEvidence.mockImplementation(() => {
      if (attempted && kind === 'unreadable recovery') throw Error('comments unreadable');
      const comments = thread();
      if (attempted) comments.push({ ...record('IC_copy', kind === 'different body' ? `${body}\nchanged` : body),
        author: { login: kind === 'untrusted copy' ? 'stranger' : 'chalbert', ...gqlAccount(kind === 'untrusted copy' ? 'stranger' : 'chalbert') } });
      return { headSha: b, comments };
    });
    expect(run(io).outcome).not.toBe('carried'); expect(io.runLoop).toHaveBeenCalledOnce();
    expect(io.publishCarriedCheck).not.toHaveBeenCalled();
  });
  it.each([true, false])('J10 next tick republishes an owed carried check or skips (%s)', owed => {
    const io = clearedFixture(); run(io);
    const comments = [...thread(), record('IC_post', io.postCarryComment.mock.calls[0][0].body)];
    const decisions = planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: 1 }],
      rawPrs: [{ number: 1, headRefOid: b, comments, labels: ['review:accepted'] }], now: 1000, env: {},
      readEvidence: () => null, readStatus: () => null, readSeal: null, setting: { enabled: true }, readCarriedCheck: () => owed,
      headNeverReviewed: () => false, readReviewRuns: () => [], lastDispatch: new Map() });
    expect(decisions[0].action).toBe(owed ? 'publish-carried-check' : 'skip');
    if (!owed) expect(decisions[0].why).toBe('red-team result already on head');
  });
  it('J11 production source status wiring uses the injected env and rejects corrupt/foreign files', () => {
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const io = createReviewJobIo({ root: dir, env, exec: () => { throw Error('unexpected exec'); }, readFile: () => '{}' });
    const key = { repo, pr: 1, head: a };
    expect(io.readSourceRedTeamStatus(key)).toBeNull();
    mkdirSync(redTeamStatusDir(env), { recursive: true });
    const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-1-${a}.json`);
    writeFileSync(path, 'corrupt'); expect(() => io.readSourceRedTeamStatus(key)).toThrow();
    writeFileSync(path, JSON.stringify({ ...key, head: b })); expect(() => io.readSourceRedTeamStatus(key)).toThrow(/identity/);
    writeFileSync(path, JSON.stringify({ ...key, status: 'finished' })); expect(io.readSourceRedTeamStatus(key)).toMatchObject({ status: 'finished' });
    expect(io.carryAcrossClearedHeadSetting()).toEqual({ value: 'off', source: 'default' });
    const readStatus = vi.fn(() => null);
    createReviewJobIo({ root: dir, env, readStatus }).readSourceRedTeamStatus(key);
    expect(readStatus).toHaveBeenCalledWith({ ...key, env });
  });
  it.each(['empty', 'unreadable', 'oversized', 'capped'])('J11 production complete reviews wiring is bounded: %s', kind => {
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const exec = vi.fn((file, args, options) => {
      expect(file).toBe('gh'); expect(args[1]).toMatch(/repos\/web-everything\/web-everything\/pulls\/1\/reviews\?/);
      expect(options).toMatchObject({ cwd: dir, env, timeout: 60_000, maxBuffer: 1024 * 1024 });
      if (kind === 'unreadable') throw Error('unreadable');
      return kind === 'oversized' ? ' '.repeat(1024 * 1024 + 1) : JSON.stringify(kind === 'capped' ? Array(100).fill({ state: 'APPROVED' }) : []);
    });
    const io = createReviewJobIo({ root: dir, env, exec, readFile: () => '{}' });
    if (kind === 'empty') expect(io.readCarryReviews({ repo, pr: 1 })).toEqual([]);
    else expect(() => io.readCarryReviews({ repo, pr: 1 })).toThrow();
    expect(exec.mock.calls.length).toBe(kind === 'capped' ? 10 : 1);
  });
});

const repoSlug = 'web-everything/web-everything';
const resultOf = (rev, findings = []) => renderRedTeamComment({ pr: 1, rev, provider: 'codex', model: 'fixture', findings,
  recheckStatus: findings.length ? 'ok' : 'not-needed', foldedVerdict: 'accept' });
const lateBreak = rev => resultOf(rev, [{ summary: 's', category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true }]);

describe('an ordinary carry is taken back when its source stops standing', () => {
  function raced(change) {
    const comments = [`<!-- reviewed-sha: ${a} -->`, clearA, gateA].map((body, i) => ({ ...trusted(body), id: `IC_${i}` }));
    let posted = false;
    const io = Object.assign(fixture(), {
      readCarryEvidence: () => ({ headSha: b, comments: [...comments] }),
      revokeCarryRestamp: vi.fn(() => ({ ok: true })),
      postCarryComment: vi.fn(({ body }) => {
        posted = true;
        comments.push({ ...trusted(body), id: 'IC_envelope' });
        change(comments);
      }),
    });
    const out = runReviewJob({ pr: 1, repo: repoSlug }, io);
    expect(posted).toBe(true);
    return { io, out };
  }
  it.each([
    ['a break of the source head arrives during the post', list => list.splice(-1, 0, { ...trusted(lateBreak(a)), id: 'IC_late' })],
    ['the source result is replaced during the post', list => { list[1] = { ...list[1], body: lateBreak(a) }; }],
    ['the post times out', () => { throw Error('timed out'); }],
  ])('when %s, it revokes the restamp, publishes nothing and reviews', (_, change) => {
    const { io, out } = raced(change);
    expect(out.outcome).not.toBe('carried');
    expect(io.revokeCarryRestamp).toHaveBeenCalledWith(expect.objectContaining({ newHead: b,
      ownBody: io.postCarryComment.mock.calls[0][0].body }));
    expect(io.publishCarriedCheck).not.toHaveBeenCalled();
    expect(io.runLoop).toHaveBeenCalledTimes(1);
  });
});

describe('an ordinary carry and the comments of a formal review', () => {
  it.each([['before', '2026-12-13T10:00:00Z'], ['after', '2026-12-13T13:00:00Z']])('is not made beside one written %s the acceptance', (_, submitted) => {
    const comments = [`<!-- reviewed-sha: ${a} -->`, clearA, gateA].map(body => ({ ...trusted(body), createdAt: '2026-12-13T12:00:00Z' }));
    const run = reviews => runReviewJob({ pr: 1, repo: repoSlug }, Object.assign(fixture(), {
      readCarryEvidence: () => ({ headSha: b, comments }), readCarryReviews: () => reviews })).outcome;
    expect(run([])).toBe('carried');
    expect(run([{ state: 'COMMENTED', submitted_at: submitted, user: { login: 'human' } }])).not.toBe('carried');
  });
});

describe('the carried-check publisher reads the source again', () => {
  beforeEach(() => { countingRule.on = true; vi.stubEnv('WE_DELIVERY_IDENTITY', 'none'); });
  afterEach(() => { countingRule.on = false; vi.unstubAllEnvs(); });
  const app = 5037855;
  const note = (id, body) => ({ id, url: 'u', author: { login: 'web-everything', ...gqlAccount('web-everything') }, body,
    createdAt: '2026-11-07T12:00:00Z' });
  const source = note('n1', resultOf(a));
  const envelope = note('n2', [`<!-- review-verdict-carried from=${a} to=${b} patch-id=${p} -->`,
    'Review verdict carried across an identical contribution.', resultOf(a).replace(`rev=${a}`, `rev=${b}`)].join('\n'));
  const policyCarry = note('n2', `<!-- we:red-team-advisory pr=1 rev=${b} -->\nRed team not required on this head: prior policy-clear carried from ${a.slice(0, 8)} across a content-preserving rebase (acceptance re-stamped)`);
  const c = 'd'.repeat(40);
  const repeatedPolicyCarry = note('n3', [
    `<!-- review-verdict-carried from=${b} to=${c} patch-id=${p} -->`,
    'Review verdict carried across an identical contribution.',
    policyCarry.body.replace(`rev=${b}`, `rev=${c}`),
  ].join('\n'));
  function attempt(comments, build, onCheckPosted = () => {}, headSha = b) {
    const dir = mkdtempSync(join(tmpdir(), 'carry-source-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(dir, 'locks') };
    const runs = [];
    const exec = (file, args, options = {}) => {
      if (args.includes('POST')) {
        if (String(args[1]).includes('/statuses/')) return '{}';
        runs.push({ ...JSON.parse(options.input), id: 100 + runs.length, app: { id: app } });
        onCheckPosted(comments);
        return JSON.stringify({ id: 99 + runs.length });
      }
      if (String(args[1]).startsWith('installation/')) return '1';
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: headSha, labels: [] });
      if (String(args).includes('/issues/1/comments')) return `${comments.map(c => JSON.stringify(c)).join('\n')}\n`;
      if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } } });
      if (String(args[1]).includes('/check-runs')) return JSON.stringify({ total_count: runs.length, check_runs: runs });
      if (/\/status\?/.test(String(args[1]))) return JSON.stringify({ total_count: 0, statuses: [] });
      throw Error('unexpected gh read');
    };
    try { return { out: build({ dir, env, exec })({ pr: 1, repo: repoSlug, headSha }), runs }; }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const injected = unedited => ({ env, exec }) => sourceCheckedPublisher({ env,
    run: (args, options) => exec('gh', args, options), readUnedited: () => unedited });
  describe.each([
    ['ordinary', source, envelope],
    ['policy', note('n1', clearA), policyCarry],
  ])('%s carry refuses missing source evidence', (_, original, carried) => {
    describe.each([
      ['source removed', () => []],
      ['source withdrawn', row => [{ ...row, body: `withdrawn: ${row.body}` }]],
      ['source no longer parses', row => [{ ...row, body: row.body.replace('<!--', '> <!--') }]],
      ['source envelope revoked', row => [{ ...row,
        body: `Merge-only carry refused; fresh review and red team owed. Revoked carry evidence:\n\n${[
          `<!-- review-verdict-carried from=${'c'.repeat(40)} to=${a} patch-id=${p} -->`, row.body,
        ].join('\n').replaceAll('<!--', '&lt;!--')}` }]],
    ])('%s', (_, replaceSource) => {
      it('posts no check when source evidence is missing before publication', () => {
        const { out, runs } = attempt([...replaceSource(original), carried], injected(['n1', 'n2']));
        expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('source result missing') });
        expect(runs).toEqual([]);
      });
      it('withdraws the carried check when source evidence disappears during publication', () => {
        const { out, runs } = attempt([original, carried], injected(['n1', 'n2']), comments => {
          comments.splice(0, comments.length, ...replaceSource(original), carried);
        });
        expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('source result missing') });
        expect(runs.map(run => run.conclusion)).toEqual(['success', 'failure']);
      });
    });
  });
  it('publishes a carry that was written down twice', () => {
    const { out } = attempt([source, note('n3', envelope.body), envelope], injected(['n1', 'n2', 'n3']));
    expect(out).toEqual({ ok: true });
  });
  it('publishes a carry whose source still stands', () => {
    const { out, runs } = attempt([source, envelope], injected(['n1', 'n2']));
    expect(out).toEqual({ ok: true });
    expect(runs).toEqual([expect.objectContaining({ conclusion: 'success' })]);
  });
  describe.each([
    ['direct', lateBreak(c)],
    ['enveloped', [`<!-- review-verdict-carried from=${a} to=${c} patch-id=${p} -->`,
      'Review verdict carried across an identical contribution.', lateBreak(c)].join('\n')],
  ])('a later %s result on another head supersedes a policy carry', (_, body) => {
    it('refuses before publication without posting a check', () => {
      const { out, runs } = attempt([note('n1', clearA), note('n3', body), policyCarry], injected(['n1', 'n2', 'n3']));
      expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('a later result') });
      expect(runs).toEqual([]);
    });
    it('withdraws the check when the later result arrives during publication', () => {
      const { out, runs } = attempt([note('n1', clearA), policyCarry], injected(['n1', 'n2', 'n3']), comments => {
        if (!comments.some(comment => comment.id === 'n3')) comments.push(note('n3', body));
      });
      expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('a later result') });
      expect(runs.map(run => run.conclusion)).toEqual(['success', 'failure']);
    });
  });
  it('publishes an ordinary carry of a policy carry using the envelope immediate source', () => {
    const comments = [note('n1', clearA), policyCarry];
    expect(attempt(comments, injected(['n1', 'n2'])).out).toEqual({ ok: true });
    comments.push(repeatedPolicyCarry);
    const { out, runs } = attempt(comments, injected(['n1', 'n2', 'n3']), undefined, c);
    expect(out).toEqual({ ok: true });
    expect(runs).toEqual([expect.objectContaining({ head_sha: c, conclusion: 'success' })]);
  });
  it.each(['before', 'during'])('refuses the repeated carry when its immediate source is edited %s publication', timing => {
    const unedited = timing === 'before' ? ['n1', 'n3'] : ['n1', 'n2', 'n3'];
    const { out, runs } = attempt([note('n1', clearA), policyCarry, repeatedPolicyCarry], injected(unedited), () => {
      if (timing === 'during') unedited.splice(0, unedited.length, 'n1', 'n3');
    }, c);
    expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('source edited, uncounted or broken') });
    expect(runs.map(run => run.conclusion)).toEqual(timing === 'before' ? [] : ['success', 'failure']);
  });
  it.each([
    ['an edited source', [source, envelope], ['n2']],
    ['a later break on the source head', [source, note('n3', lateBreak(a)), envelope], ['n1', 'n2', 'n3']],
    ['an earlier break on the new head', [source, note('n3', lateBreak(b)), envelope], ['n1', 'n2', 'n3']],
    ['an earlier break on the new head inside a carry comment', [source, note('n3', [
      `<!-- review-verdict-carried from=${'c'.repeat(40)} to=${b} patch-id=${p} -->`,
      'Review verdict carried across an identical contribution.', lateBreak(b)].join('\n')), envelope], ['n1', 'n2', 'n3']],
    ['a policy carry with an edited source', [note('n1', clearA), policyCarry], ['n2']],
    ['a policy carry with a break before it', [note('n1', clearA), note('n3', lateBreak(b)), policyCarry], ['n1', 'n2', 'n3']],
  ])('posts no check for %s', (_, comments, unedited) => {
    const { out, runs } = attempt(comments, injected(unedited));
    expect(out.ok).toBe(false);
    expect(runs).toEqual([]);
  });
  describe.each([
    ['ordinary', envelope], ['policy', policyCarry],
  ])('%s carry with a missing source', (_, carried) => {
    it.each([
      ['review job', ({ dir, env, exec }) => createReviewJobIo({ root: dir, env, exec }).publishCarriedCheck],
      ['recovery pass', ({ env, exec }) => carriedCheckPublisher({ repo: repoSlug, env, run: (args, options) => exec('gh', args, options) })],
    ])('the %s publisher refuses publication', (_, build) => {
      const { out, runs } = attempt([carried], build);
      expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('source result missing') });
      expect(runs).toEqual([]);
    });
  });
});
