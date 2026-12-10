import { describe, expect, it, vi } from 'vitest';
import { drainMqFailureRecovery } from '../drain-mq-failure-recovery.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';

const removal = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const evidence = { failedJobs: ['unit (node 22)'], testFiles: ['tests/widget.test.mjs'],
  assertions: ['FAIL tests/widget.test.mjs > keeps state', 'AssertionError: expected true'], complete: true };
function fixture({ claimed = new Set(), labels = [] } = {}) {
  return {
    removal, hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false }, dryRun: false,
    ledger: { claim: vi.fn(async key => {
      const id = JSON.stringify(key);
      if (claimed.has(id)) return { claimed: false };
      claimed.add(id);
      return { claimed: true };
    }) },
    io: {
      collectEvidence: vi.fn(async () => structuredClone(evidence)),
      readLabels: vi.fn(async () => ({ labels: [...labels], complete: true })),
      postComment: vi.fn(async () => ({ id: 101 })),
      addLabel: vi.fn(async ({ label }) => { if (!labels.includes(label)) labels.push(label); }),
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
    expect(options.ledger.claim).toHaveBeenCalledWith({ ...removal, kind: 'route' });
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

describe('route-real supersede', () => {
  const kinds = options => options.ledger.claim.mock.calls.map(([key]) => key.kind);
  const reserve = async (options, kind = 'route') => {
    await options.ledger.claim({ ...removal, kind });
    options.ledger.claim.mockClear();
  };
  const expectUnpublished = options => {
    expect(options.io.postComment).not.toHaveBeenCalled();
    expect(options.io.addLabel).not.toHaveBeenCalled();
  };

  it('route_refused_route_real_free_routes', async () => {
    const options = fixture(); await reserve(options);
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(kinds(options)).toEqual(['route', 'route-real']);
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledWith({ repo: removal.repo, pr: removal.pr, label: 'mq-failure-recovery' });
  });

  it('second_pass_route_real_refused_already_routed', async () => {
    const options = fixture(); await reserve(options);
    options.io.readLabels.mockResolvedValue({ complete: true, labels: [] });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(kinds(options)).toEqual(['route', 'route-real', 'route', 'route-real']);
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
  });

  it('label_present_route_real_never_claimed', async () => {
    const options = fixture({ labels: ['mq-failure-recovery'] }); await reserve(options);
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(kinds(options)).toEqual(['route']); expectUnpublished(options);
  });

  it('route_free_claims_route_only', async () => {
    const options = fixture();
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(kinds(options)).toEqual(['route']);
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
  });

  it('both_slots_claimed_publishes_nothing', async () => {
    const options = fixture(); await reserve(options); await reserve(options, 'route-real');
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(kinds(options)).toEqual(['route', 'route-real']); expectUnpublished(options);
  });

  it.each([{ complete: false, labels: [] }, { complete: true }, { complete: true, labels: null }])(
    'labels_incomplete_claims_nothing: %j', async labels => {
      const options = fixture(); await reserve(options);
      options.io.readLabels.mockResolvedValue(labels);
      expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringContaining('Unproven') });
      expectNoWrites(options);
    });

  it.each(['route', 'route-real'])('route_real_claim_throws_skips: %s', async kind => {
    const options = fixture();
    options.ledger.claim.mockImplementation(async key => {
      if (key.kind === kind) throw new Error('storage unavailable');
      return { claimed: false };
    });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Ledger unreadable; operator inspection required' });
    expect(kinds(options)).toEqual(kind === 'route' ? ['route'] : ['route', 'route-real']);
    expectUnpublished(options);
  });

  it.each(['route', 'route-real'].flatMap(kind => [undefined, null, {}, { claimed: 'yes' }].map(result => [kind, result])))(
    'ambiguous_claim_holds_without_fallthrough: %s %j', async (kind, result) => {
      const options = fixture();
      options.ledger.claim.mockImplementation(async key => key.kind === kind ? result : { claimed: false });
      expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Ledger unreadable; operator inspection required' });
      expect(kinds(options)).toEqual(kind === 'route' ? ['route'] : ['route', 'route-real']);
      expectUnpublished(options);
    });

  it('fallback_comment_fails_attempt_consumed', async () => {
    const options = fixture(); await reserve(options);
    options.io.postComment.mockRejectedValue(new Error('comment unavailable'));
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringContaining('Route publication incomplete; attempt consumed') });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(options.io.addLabel).not.toHaveBeenCalled();
    expect(kinds(options)).toEqual(['route', 'route-real', 'route', 'route-real']);
  });

  it('fallback_comment_ok_label_fails_no_third_publication', async () => {
    const claimed = new Set(), options = fixture({ claimed });
    options.io.addLabel.mockRejectedValue(new Error('labels unavailable'));
    for (let pass = 0; pass < 2; pass++) {
      expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringContaining('Route publication incomplete') });
    }
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    const restarted = fixture({ claimed: new Set(claimed) });
    expect(await drainMqFailureRecovery(restarted)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(options.io.postComment).toHaveBeenCalledTimes(2);
    expect(options.io.addLabel).toHaveBeenCalledTimes(2);
    expectUnpublished(restarted);
  });

  it('route_publication_failed_route_real_retries', async () => {
    const options = fixture();
    options.io.postComment.mockRejectedValueOnce(new Error('comment unavailable'));
    expect(await drainMqFailureRecovery(options)).toMatchObject({ action: 'skip', note: expect.stringContaining('attempt consumed') });
    expect(options.io.addLabel).not.toHaveBeenCalled();
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(kinds(options)).toEqual(['route', 'route', 'route-real', 'route']);
    expect(options.io.postComment).toHaveBeenCalledTimes(2);
    expect(await options.io.postComment.mock.results[1].value).toEqual({ id: 101 });
    expect(options.io.addLabel).toHaveBeenCalledTimes(1);
  });

  it('label_published_between_snapshot_and_fallback', async () => {
    const labels = [], options = fixture({ labels }); await reserve(options);
    const claim = options.ledger.claim.getMockImplementation();
    options.ledger.claim.mockImplementation(async key => {
      if (key.kind === 'route-real') labels.push('mq-failure-recovery');
      return claim(key);
    });
    options.io.postComment.mockImplementation(async () => {
      expect(labels).toContain('mq-failure-recovery'); return { id: 101 };
    });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(options.io.readLabels).toHaveBeenCalledTimes(1);
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(options.io.postComment).toHaveBeenCalledTimes(1);
    expect(labels).toEqual(['mq-failure-recovery']);
  });

  it('label_removed_after_route_publication_one_more', async () => {
    const labels = [], options = fixture({ labels });
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(labels).toEqual(['mq-failure-recovery']); labels.length = 0;
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'routed' });
    expect(labels).toEqual(['mq-failure-recovery']);
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    labels.length = 0;
    expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
    expect(options.io.postComment).toHaveBeenCalledTimes(2);
    expect(options.io.addLabel).toHaveBeenCalledTimes(2);
  });
});
