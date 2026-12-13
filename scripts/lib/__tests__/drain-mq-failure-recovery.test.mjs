import { describe, expect, it, vi } from 'vitest';
import { drainMqFailureRecovery } from '../drain-mq-failure-recovery.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import * as ledgerModule from '../mq-failure-ledger.mjs';
import { buildMqFailureRoute } from '../mq-failure-route.mjs';

const removal = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const evidence = { failedJobs: ['unit (node 22)'], testFiles: ['tests/widget.test.mjs'],
  assertions: ['FAIL tests/widget.test.mjs > keeps state', 'AssertionError: expected true'], complete: true };
function fixture() {
  let state = {};
  const ledger = ledgerModule.createMqFailureLedger({ io: { atomicUpdate(update) {
    const next = update(structuredClone(state)); state = next.state; return next.result;
  } } });
  return {
    removal, hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false }, dryRun: false,
    ledger: { claim: vi.fn(args => ledger.claim(args)) },
    snapshot: () => structuredClone(state),
    io: {
      collectEvidence: vi.fn(async () => structuredClone(evidence)),
      readLabels: vi.fn(async () => ({ labels: [], complete: true })),
      readRouteComments: vi.fn(async () => ({ complete: true, bodies: [] })),
      postComment: vi.fn(async () => ({ id: 101 })), addLabel: vi.fn(async () => {}),
    },
  };
}
function expectNoWrites(options) {
  expect(options.ledger.claim).not.toHaveBeenCalled();
  expect(options.io.postComment).not.toHaveBeenCalled();
  expect(options.io.addLabel).not.toHaveBeenCalled();
}

describe('drain mq failure recovery', () => {
  it('route emitted on a real failure with job names and test names, exactly once per head', async () => {
    const options = fixture();
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'routed' });
    expect(options.ledger.claim).toHaveBeenCalledWith({ ...removal, kind: 'route-pub' });
    expect(options.io.collectEvidence).toHaveBeenCalledWith(expect.objectContaining({ removal }));
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    const [comment] = options.io.postComment.mock.calls[0];
    expect(comment).toMatchObject({ repo: removal.repo, pr: removal.pr, body: expect.any(String) });
    expect(parseMqFailureRoute({ comment: { body: comment.body, author: { login: 'chalbert' } }, expected: removal }))
      .toMatchObject({ ...removal, ...evidence, stale: false });
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledWith({ repo: removal.repo, pr: removal.pr, label: 'mq-failure-recovery' });
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip' });
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
  });

  it('does not add an already-present recovery label', async () => {
    const options = fixture();
    options.io.readLabels.mockResolvedValue({ labels: ['mq-failure-recovery'], complete: true });
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'routed' });
    expect(options.io.addLabel).not.toHaveBeenCalled();
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
  });

  it.each(['infra', 'incomplete', 'unreadable-history', 'conflicts', 'exhausted-retries', 'dry-run', 'other-hold', 'unknown-labels'])('does not route or claim for %s', async reason => {
    const options = fixture();
    if (reason === 'infra') options.io.collectEvidence.mockResolvedValue({ failedJobs: ['unit'], testFiles: [], assertions: ['The runner has lost communication with the server.'], complete: true });
    if (reason === 'incomplete') options.io.collectEvidence.mockResolvedValue({ ...evidence, complete: false });
    if (reason === 'unreadable-history') options.hold.historyComplete = false;
    if (reason === 'conflicts') options.hold.mergeState = 'CONFLICTING';
    if (reason === 'exhausted-retries') options.hold.retriesExhausted = true;
    if (reason === 'dry-run') options.dryRun = true;
    if (reason === 'other-hold') options.hold.reason = 'review-required';
    if (reason === 'unknown-labels') options.io.readLabels.mockResolvedValue({ labels: [], complete: false });
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.any(String) });
    expectNoWrites(options);
  });

  it('unreadable failure evidence never becomes a route', async () => {
    const options = fixture();
    options.io.collectEvidence.mockRejectedValue(new Error('history unavailable'));
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringMatching(/unreadable|unavailable|evidence/i) });
    expectNoWrites(options);
  });

  it('already-routed head refuses both comment and label writes', async () => {
    const options = fixture();
    options.ledger.claim.mockResolvedValue({ claimed: false });
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip' });
    expect(options.io.postComment).not.toHaveBeenCalled();
    expect(options.io.addLabel).not.toHaveBeenCalled();
  });

  it('ledger failure retains the hold with an operator-visible note', async () => {
    const options = fixture();
    options.ledger.claim.mockRejectedValue(new Error('ledger unreadable'));
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringMatching(/ledger|operator/i) });
    expect(options.io.postComment).not.toHaveBeenCalled();
    expect(options.io.addLabel).not.toHaveBeenCalled();
  });
});

describe('route publication fallback', () => {
  const kinds = f => f.ledger.claim.mock.calls.map(([args]) => args.kind);
  const seed = async (f, cutover = false, marker = true) => {
    if (cutover) f.removal = ledgerModule.ROUTE_REAL_CUTOVER[0];
    await f.ledger.claim({ ...f.removal, kind: 'route' });
    if (marker) await f.ledger.claim({ ...f.removal, kind: 'route-decline' });
    f.ledger.claim.mockClear();
  };
  const noPublication = f => {
    expect(f.io.postComment).not.toHaveBeenCalled(); expect(f.io.addLabel).not.toHaveBeenCalled();
  };
  it('D1 route_free_claims_route_pub_only', async () => {
    const f = fixture(); expect(await drainMqFailureRecovery(f)).toEqual({ action: 'routed' });
    expect(kinds(f)).toEqual(['route-pub']); expect(f.io.postComment).toHaveBeenCalledTimes(1);
    expect(f.io.addLabel).toHaveBeenCalledTimes(1);
  });
  it('D2 route_pub_refused_route_real_granted_publishes_once', async () => {
    const f = fixture(); await seed(f);
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'routed' });
    expect(kinds(f)).toEqual(['route-pub', 'route-real']); expect(f.io.postComment).toHaveBeenCalledTimes(1);
    expect(f.io.addLabel).toHaveBeenCalledTimes(1); expect(f.io.readRouteComments).not.toHaveBeenCalled();
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(f.io.postComment).toHaveBeenCalledTimes(1);
  });
  it('D2b route_real_refused_on_published_cutover', async () => {
    const f = fixture(); f.removal = ledgerModule.ROUTE_REAL_CUTOVER[0];
    await f.ledger.claim({ ...f.removal, kind: 'route-pub' }); f.ledger.claim.mockClear();
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(kinds(f)).toEqual(['route-pub', 'route-real']); noPublication(f);
  });
  it('D3 label_present_no_route_real_claim', async () => {
    const f = fixture(); await seed(f, true);
    f.io.readLabels.mockResolvedValue({ complete: true, labels: ['mq-failure-recovery'] });
    expect(await drainMqFailureRecovery(f)).toMatchObject({ action: 'skip' });
    expect(kinds(f)).toEqual(['route-pub']); expect(f.io.readRouteComments).not.toHaveBeenCalled(); noPublication(f);
  });
  it('D4 labels_incomplete_zero_claims', async () => {
    const f = fixture(); f.io.readLabels.mockResolvedValue({ complete: false, labels: [] });
    expect(await drainMqFailureRecovery(f)).toMatchObject({ action: 'skip' }); expectNoWrites(f);
  });
  it.each(['route-pub', 'route-real'])('D5 claim_throws_or_ambiguous_skips: %s', async kind => {
    for (const value of ['throw', undefined, null, {}, { claimed: 'yes' }]) {
      const f = fixture(); f.ledger.claim.mockImplementation(async args => {
        if (args.kind !== kind) return { claimed: false };
        if (value === 'throw') throw new Error('fixture unreadable'); return value;
      });
      expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: 'Ledger unreadable; operator inspection required' });
      expect(kinds(f)).toEqual(kind === 'route-pub' ? ['route-pub'] : ['route-pub', 'route-real']); noPublication(f);
    }
  });
  it('D6 cutover_prior_comment_label_failed_refused', async () => {
    const f = fixture(); await seed(f, true, false); const before = f.snapshot();
    f.io.readRouteComments.mockResolvedValue({ complete: true, bodies: [buildMqFailureRoute({ ...f.removal, ...evidence })] });
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: 'Cutover refused: route comment history not clear' });
    expect(kinds(f)).toEqual(['route-pub']); expect(f.snapshot()).toEqual(before); noPublication(f);
  });
  it.each(['throw', false, undefined, 'malformed bodies'])('D7 cutover_comment_history_incomplete_refused: %s', async mode => {
    const f = fixture(); await seed(f, true, false); const before = f.snapshot();
    if (mode === 'throw') f.io.readRouteComments.mockRejectedValue(new Error('history unreadable'));
    else f.io.readRouteComments.mockResolvedValue(mode === 'malformed bodies' ? { complete: true, bodies: [null] } : { complete: mode, bodies: [] });
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: 'Cutover refused: route comment history not clear' });
    expect(kinds(f)).toEqual(['route-pub']); expect(f.snapshot()).toEqual(before); noPublication(f);
  });
  it.each([false, true])('D8 cutover_clear_history_routes_once: label write failed=%s', async failedLabel => {
    const f = fixture(); await seed(f, true, false);
    f.io.readRouteComments.mockResolvedValue({ complete: true, bodies: [buildMqFailureRoute({ ...f.removal, head: 'f'.repeat(40), ...evidence })] });
    if (failedLabel) f.io.addLabel.mockRejectedValue(new Error('label write failed'));
    expect((await drainMqFailureRecovery(f)).action).toBe(failedLabel ? 'skip' : 'routed');
    expect(f.io.postComment).toHaveBeenCalledTimes(1); expect(kinds(f)).toEqual(['route-pub', 'route-real']);
    f.ledger.claim.mockClear(); f.io.readRouteComments.mockClear();
    if (failedLabel) f.io.readRouteComments.mockResolvedValue({ complete: true, bodies: [f.io.postComment.mock.calls[0][0].body] });
    else f.io.readLabels.mockResolvedValue({ complete: true, labels: ['mq-failure-recovery'] });
    expect(await drainMqFailureRecovery(f)).toEqual({ action: 'skip', note: failedLabel
      ? 'Cutover refused: route comment history not clear' : 'Already routed this head' });
    expect(kinds(f)).toEqual(['route-pub']); expect(f.io.readRouteComments).toHaveBeenCalledTimes(failedLabel ? 1 : 0);
    expect(f.io.postComment).toHaveBeenCalledTimes(1);
  });
});
