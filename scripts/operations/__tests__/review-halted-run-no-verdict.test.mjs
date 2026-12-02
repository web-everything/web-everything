import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { describe, it, expect, vi } from 'vitest';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { notApplied } from '../effect-executor.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
import { createReviewPrSinks } from '../review-pr-io.mjs';
import { classifyReviewLoopOutcome, loopFailureLabel } from '../review-job.mjs';
import { reviewRunEvidence, verdictNeverLanded, findResumableParkedRun, VERDICT_GRACE_MS } from '../../conveyor/review-referral-hold.mjs';

const HEAD = 'a'.repeat(40), MOVED_HEAD = 'b'.repeat(40);
const REPO = 'fixture/review', PR = 7, RUN = 'halted-review-fixture';
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const HELD = 'review held: CI still pending on reviewed head; effect deferred: job deadline near';
const VOID = 'review void: head moved or CI became red';

describe('halted review publish diagnostics and existing guards', () => {
  const isolated = usePolicyFixture(NOW);

  // Recorded shapes: #7730 / 4460b9a5 (CI-held record) and #7725 / 35bf189a (moved head).
  // All identifiers and inputs here are synthetic; no recorded verdict text or host state is read.
  function fixture(message = HELD) {
    const path = 'scripts/fixture.mjs';
    const never = vi.fn(() => { throw new Error('unexpected fixture IO'); });
    const declaration = reviewPrOperation({ readPr: ({ pr, repo }) => ({
      state: 'OPEN', createdAt: '', clearerId: undefined,
      detail: { pr, repo, title: 'fixture', url: 'https://example.invalid/pr/7', labels: ['review:pending'],
        humanRequired: false, reviewClass: 'pending', disposition: { mode: 'converge', autoLand: false },
        escalationReason: [], advisoryComment: null, humanComment: null,
        diffStat: [{ path, additions: 1, deletions: 0 }] },
      headRefName: 'lane/fixture', body: '<!-- authored-by-actor: fixture-author -->',
      net: { paths: [path], base: 'c'.repeat(40), rev: HEAD, scored: true },
      diff: { text: '--- a/fixture\n+++ b/fixture\n+fixture\n', scored: true },
    }) });
    const registry = createRegistry(); registry.register(declaration);
    const store = createMemoryRunStore();
    const sinks = Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, vi.fn(async () => ({ ok: true }))]));
    sinks[REVIEW_EFFECTS.LABEL] = vi.fn(async () => { throw notApplied(message); });
    const live = { number: PR, headRefOid: HEAD, labels: ['review:pending'], comments: [],
      body: '<!-- authored-by-actor: fixture-author -->' };
    const makeJudge = vi.fn(() => async request => judgeOutcome(request.skipSpawn?.answer ?? { summary: 'fixture', findings: [] }, {}));
    const options = {
      declaration, registry, store, sinks, makeJudge, argv: [`--pr=${PR}`, `--repo=${REPO}`, `--cwd=${isolated.root}`, '--json'],
      mintRunId: () => RUN, now: () => new Date(NOW).toISOString(), clock: () => NOW,
      appendLearning: never, fileItem: never, findFiledPrevention: never, findFiledRoundCards: never,
      findResumableRun: () => null, readResumePr: () => live, readAcceptancePr: () => live, cardReadable: never,
      acceptPolicy: { value: { unattendedAcceptRequiresCleanReferrals: true } },
      redTeamOnSkipSettings: () => ({ value: { ciHeldRecordRetryMax: 3 } }),
      advisorySettings: () => ({ value: { mode: 'off' } }), advisoryLog: never,
      recordAdvisoryShadow: never, recordAdvisoryLoops: never, recordAdvisoryRating: never,
      diagnostics: { correlationId: () => 'fixture-correlation', log: () => ({ ok: true }) },
    };
    return { options, store, sinks, live, never, makeJudge };
  }

  function publishSinks(f, head = MOVED_HEAD) {
    const runNode = vi.fn(() => '{"ok":true}');
    const postComment = vi.fn(() => ({ ok: true }));
    const readPublishHead = vi.fn(() => head);
    const never = f.never;
    const sinks = createReviewPrSinks({ root: isolated.root, cwd: isolated.root, tmpDir: isolated.root,
      runStore: f.store, env: { HOME: isolated.root }, now: () => NOW, sleep: never,
      readPublishHead, publishGate: never, runNode, postComment, out: never,
      referralJudge: never, sameGapJudge: never, postRedTeamCheckRun: never, mirrorReferral: never,
      cardReadable: never, readChangedLines: never, readLabels: never, setLabels: never, labelProvider: {},
      shadowGitExec: never, readLedgerRows: never, appendLedgerRow: never, appendShadowJournal: never,
    });
    return { sinks, runNode, postComment, readPublishHead };
  }

  it.each([
    ['a CI-held label-swap refusal reports drive-run:publish-held', HELD, 'publish-held'],
    ['a head-moved label-swap refusal reports drive-run:publish-void', VOID, 'publish-void'],
  ])('%s', async (_name, message, errorClass) => {
    const f = fixture(message);
    const out = await runReviewLoopOnce(f.options);
    expect(out.code).toBe(1);
    expect(out.stopped).toBe('effect-halted');
    expect(out.run.pending).toMatchObject({ kind: 'effect', step: 'record' });
    expect(f.sinks[REVIEW_EFFECTS.LABEL]).toHaveBeenCalledOnce();
    expect(f.sinks[REVIEW_EFFECTS.LEDGER]).not.toHaveBeenCalled();
    const payload = JSON.parse(out.lines[0]);
    expect(payload).toMatchObject({ stopped: 'effect-halted', error: `drive-run:${errorClass}` });
    expect(classifyReviewLoopOutcome(payload).outcome).toBe('blocked-on-infra');
    expect(loopFailureLabel(payload, out.code)).toBe(`exit 1 (effect-halted): drive-run:${errorClass}`);
    expect(f.never).not.toHaveBeenCalled();
  });

  it('a CI-held halted run earns no review credit after the grace', async () => {
    const f = fixture();
    await runReviewLoopOnce(f.options);
    const evidence = reviewRunEvidence(f.store.read(RUN));
    expect(evidence).toMatchObject({ head: HEAD, ciHeldRecordRetry: { attempts: 1, resumeAttempts: 0 } });
    expect(Number.isFinite(evidence.completedAt)).toBe(true);
    expect(verdictNeverLanded(f.live, evidence, evidence.completedAt + VERDICT_GRACE_MS - 1)).toBe(false);
    expect(verdictNeverLanded(f.live, evidence, evidence.completedAt + VERDICT_GRACE_MS + 1)).toBe(true);
  });

  it('resume is offered only while the live head equals the reviewed head', async () => {
    const f = fixture();
    await runReviewLoopOnce(f.options);
    const saved = f.store.read(RUN);
    expect(saved.effects.find(e => e.type === REVIEW_EFFECTS.LABEL).payload.reviewedHead).toBe(HEAD);
    const runs = [reviewRunEvidence(saved)];
    const options = { repo: REPO, cardReadable: f.never, ciHeldRecordRetryMax: 3 };
    expect(findResumableParkedRun(f.live, runs, options)).toEqual({ id: RUN, head: HEAD });
    expect(findResumableParkedRun({ ...f.live, headRefOid: MOVED_HEAD }, runs, options)).toBeNull();
  });

  it('a pinned verdict is not published on a moved head', async () => {
    const f = fixture();
    await runReviewLoopOnce(f.options);
    const p = publishSinks(f);
    const firstCalls = f.makeJudge.mock.calls.length;
    const out = await runReviewLoopOnce({ ...f.options, argv: [`--resume=${RUN}`, '--json'],
      sinks: { ...f.sinks, [REVIEW_EFFECTS.LABEL]: p.sinks[REVIEW_EFFECTS.LABEL] } });
    expect(out).toMatchObject({ code: 1, stopped: 'effect-halted' });
    expect(out.run).toMatchObject({ ciHeldRecord: true, recordEffectResumeAttempts: 1 });
    expect(out.run.effects.find(e => e.type === REVIEW_EFFECTS.LABEL)).toMatchObject({ status: 'failed',
      error: 'review void: head moved or current head could not be read' });
    expect(p.readPublishHead).toHaveBeenCalledWith({ repo: REPO, pr: PR, expectedHead: HEAD });
    expect(p.runNode).not.toHaveBeenCalled();
    expect(p.postComment).not.toHaveBeenCalled();
    expect(f.makeJudge).toHaveBeenCalledTimes(firstCalls + 1);
    expect(f.never).not.toHaveBeenCalled();
  });

  it('an unpinned non-accept verdict still publishes without a head check', async () => {
    const f = fixture();
    await runReviewLoopOnce(f.options);
    const p = publishSinks(f);
    const payload = f.store.read(RUN).effects.find(e => e.type === REVIEW_EFFECTS.LABEL).payload;
    await expect(p.sinks[REVIEW_EFFECTS.LABEL]({ ...payload, reviewedHead: null, to: 'changes' }, { runId: RUN }))
      .resolves.toEqual({ ok: true });
    expect(p.runNode).toHaveBeenCalledOnce();
    await expect(p.sinks[REVIEW_EFFECTS.LABEL]({ ...payload, reviewedHead: null, to: 'accepted' }, { runId: RUN }))
      .rejects.toMatchObject({ notApplied: true, message: 'review void: missing reviewed head' });
    expect(p.runNode).toHaveBeenCalledOnce();
    expect(p.readPublishHead).not.toHaveBeenCalled();
    expect(p.postComment).not.toHaveBeenCalled();
    expect(f.never).not.toHaveBeenCalled();
  });
});
