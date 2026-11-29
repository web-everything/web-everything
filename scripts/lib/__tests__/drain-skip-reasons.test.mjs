import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { unlandableStateReason } from '../../merge-ai-prs.mjs';
import { buildSkipReasons, classifySkipReason, formatSkipSummary, formatSkipReasonsLine } from '../drain-skip-reasons.mjs';
import { cardGroupHold } from '../card-group.mjs';

describe('drain skip reasons (card 122 slice 1)', () => {
  it('6222: a ready PR the enqueue held names the real enqueue outcome, not ready-not-reached; no outcome keeps ready-not-reached', () => {
    const verdicts = [{ num: 201, repo: null, decision: 'merge' }, { num: 202, repo: null, decision: 'merge' }];
    const rows = buildSkipReasons({
      verdicts,
      enqueueOutcomes: [{ num: 201, repo: null, outcome: 'not-enqueued', kind: 'mq-same-head-failed', reason: 'mq-same-head-failed: #201 head abc - failed_checks' }],
    });
    expect(rows.map((r) => [r.num, r.kind, r.source])).toEqual([[201, 'mq-same-head-failed', 'enqueueOutcomes'], [202, 'ready-not-reached', 'unaccounted']]);
    expect(rows[0].reason).toContain('failed_checks');
  });
  it('a pass with 3 ready PRs, 1 landed and 2 skipped for different reasons, lists both reasons', () => {
    const verdicts = [
      { num: 101, repo: null, decision: 'merge' },
      { num: 102, repo: null, decision: 'merge' },
      { num: 103, repo: null, decision: 'merge' },
    ];
    const rows = buildSkipReasons({
      verdicts,
      merged: [{ num: 101, repo: null }],
      revalidationAborted: [{ num: 102, repo: null, reason: 'not mergeable (mergeable=UNKNOWN)' }],
      coupleHeld: [{ num: 103, repo: null, reason: 'its impl half was held', role: 'carrier' }],
    });
    expect(rows.map((r) => [r.num, r.kind])).toEqual([[102, 'unknown-mergeability'], [103, 'couple-held']]);
    expect(formatSkipSummary(rows)).toBe('skipped 2: #102 unknown-mergeability, #103 couple-held');
    expect(JSON.parse(formatSkipReasonsLine(rows).split('skip-reasons: ')[1])).toEqual(rows);
  });
  it('xym8nt4: every card-group hold reason cardGroupHold emits classifies as card-grouped (all four)', () => {
    const state = { groups: [{ id: 'g', repo: 'o/r', pr: 9, files: ['backlog/1-a.md'], sources: [{ num: 5 }] }] };
    const reasons = [
      cardGroupHold(state, { num: 5, localSlug: 'o/r' }),                                   // a source
      cardGroupHold(state, { num: 7, localSlug: 'o/r', files: ['backlog/1-a.md'] }),       // a reserved card
      cardGroupHold({ unreadable: true }, { num: 7, localSlug: 'o/r' }),                    // unreadable state
      cardGroupHold(state, { num: 5, repo: '', localSlug: '' }),                            // repository identity missing
    ].map(h => h?.reason);
    expect(reasons.every(Boolean)).toBe(true);
    for (const r of reasons) expect(classifySkipReason(r), r).toBe('card-grouped');
  });
  it('classifies the common drain reasons', () => {
    expect(classifySkipReason('merge state BEHIND (BEHIND⇒needs rebase, DIRTY/BLOCKED/DRAFT⇒not landable) — left for its author')).toBe('behind');
    expect(classifySkipReason('required check "test" is not green')).toBe('checks-pending');
    expect(classifySkipReason('unsatisfied review hold ("review:human") present without review:accepted')).toBe('review-hold');
    expect(classifySkipReason('head moved since the pass-start decision (a → b)')).toBe('head-moved');
  });
  it('accounts for a ready PR no bucket explained, and never lists a landed one', () => {
    const rows = buildSkipReasons({ verdicts: [{ num: 1, decision: 'merge' }, { num: 2, decision: 'merge' }], merged: [{ num: 1 }] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ num: 2, kind: 'ready-not-reached', source: 'unaccounted' });
  });
  it('names the couple partner instead of "other" (plateau-app #212 sat 86 passes unexplained)', () => {
    const rows = buildSkipReasons({ verdicts: [
      { num: 212, repo: 'plateau-app', decision: 'merge', item: 4288 },
      { num: 4288, repo: null, decision: 'skip', item: 4288, reason: 'required check "test" is not green' },
    ] });
    expect(rows.find((r) => r.num === 212)).toMatchObject({ kind: 'partner-pending', source: 'unaccounted' });
    expect(rows.find((r) => r.num === 212).reason).toMatch(/#4288.*checks-pending/);
  });
  it('never emits the "other" bucket, for any skip reason', () => {
    for (const r of ['', undefined, 'something new', 'not AI-generated (x)', 'base is not main (y)', 'CodeQL check failed',
      'empty/whitespace description — x', 'could not re-read the PR fresh right before merging', 'test-gaming suspected']) {
      expect(classifySkipReason(r)).not.toBe('other');
    }
    expect(classifySkipReason('something new')).toBe('unrecognized-reason');
    expect(buildSkipReasons({ verdicts: [{ num: 9, decision: 'skip', reason: 'x', escalated: 'yes' }] })[0].kind).toBe('escalated');
  });
  it('the drain wires it into the result and the summary line', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/merge-ai-prs.mjs'), 'utf8');
    expect(src).toMatch(/heldCoupleMembers, skipReasons,/);
    expect(src).toMatch(/formatSkipReasonsLine\(skipReasons\)/);
    expect(src).toMatch(/formatSkipSummary\(skipReasons\)/);
  });

  it('a BLOCKED merge state is not classified as behind (#4235 was read as an unowned rebase)', () => {
    expect(classifySkipReason(unlandableStateReason('BLOCKED'))).toBe('checks-pending');
    expect(unlandableStateReason('BLOCKED')).toMatch(/ci-heal/);
    expect(classifySkipReason(unlandableStateReason('BEHIND'))).toBe('behind');
  });
});


it('malformed full-head outcomes never transfer MQ recovery ownership', async () => {
  const { mqRecoveryPublished } = await import('../drain-skip-reasons.mjs');
  for (const head of ['a'.repeat(40) + '\n', 'a'.repeat(39), 'a'.repeat(41), null]) {
    expect(mqRecoveryPublished({ version: 1, head, status: 'published' }, head)).toBe(false);
  }
});

it('held local row keeps verdict identity for landed and first-bucket precedence', () => {
  const recoveryOutcome = { version: 1, head: 'a'.repeat(40), status: 'published' };
  const verdict = { num: 42, decision: 'merge' };
  const input = { localRepo: 'fixture/local', verdicts: [verdict], enqueueOutcomes: [{
    num: 42, outcome: 'not-enqueued', kind: 'mq-same-head-failed', reason: 'held', recoveryOutcome,
    repo: null, unrelated: 'must not overwrite verdict identity',
  }] };
  expect(buildSkipReasons({ ...input, merged: [{ num: 42 }] })).toEqual([]);
  expect(buildSkipReasons({ ...input, pendingRebased: [42] })).toEqual([{
    num: 42, repo: null, kind: 'rebuilt-pending-ci', source: 'pendingRebased',
    reason: 'rebuilt onto main this pass; checks re-running, lands on a later pass',
  }]);
  expect(buildSkipReasons(input)).toEqual([{
    num: 42, repo: null, kind: 'mq-same-head-failed', reason: 'held', source: 'enqueueOutcomes', recoveryOutcome,
  }]);
  const { recoveryOutcome: _outcome, ...held } = input.enqueueOutcomes[0];
  expect(buildSkipReasons({ ...input, enqueueOutcomes: [held] })[0]).not.toHaveProperty('recoveryOutcome');
});
