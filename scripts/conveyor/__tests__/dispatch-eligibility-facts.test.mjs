import { describe, expect, it } from 'vitest';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { redTeamGateMarker, liveResultGateState } from '../../lib/red-team-gate.mjs';
import { buildVerdictCarriedMarker } from '../../lib/review-verdict-carried-marker.mjs';
import { eligibility, POPULATIONS, REASONS, ELIGIBILITY_PR_FIELDS } from '../dispatch-eligibility.mjs';
import { planRedTeamStatusLabels } from '../../lib/red-team-status-labels.mjs';
import { buildEligibilityFacts, redTeamFact, ELIGIBILITY_FACT_PR_FIELDS } from '../dispatch-eligibility-facts.mjs';
import { enrichPrsWithAlreadyLandedFacts } from '../reconcile-pass.mjs';

const head = 'a'.repeat(40), oldHead = 'b'.repeat(40), pr = 6001;
const bot = body => ({ author: { login: 'web-everything', id: 332649731, type: 'Bot' }, body });
const result = (rev, confirmed = true) => bot(renderRedTeamComment({ pr, rev, provider: 'codex', model: 'm',
  recheckStatus: 'ok', foldedVerdict: confirmed ? 'changes' : 'accept', findings: confirmed ? [1].map(i => ({
    summary: `Break ${i}`, category: 'edge-case', impactIfUnfixed: 'broken',
    file: 'scripts/example.mjs', line: i, confirmedByRecheck: true })) : [] }));
const human = body => ({ author: { login: 'chalbert', id: 760299, type: 'User' }, body });
const prState = { number: pr, state: 'OPEN', isDraft: false, labels: [], headRefOid: head };
const goodLocals = () => ({
  referral: { state: 'none' }, scope: 'present', claim: { claimed: false }, pause: { paused: false },
  sameHead: { spent: false }, rounds: { attempts: 0, cap: 2 },
});
const clearComments = (() => {
  const r = result(head, false);
  return [r, bot(`${redTeamGateMarker(pr, head, 'no-send-back', liveResultGateState([r], pr, head).resultId)}\ngate`)];
})();
const withNone = f => ({ ...f, redTeam: { status: 'known', value: { state: 'none', resultId: null, sendBackResultId: null } } });
const build = (over = {}) => withNone(buildEligibilityFacts({
  pr: prState, comments: clearComments, commentsComplete: true, population: 'fix', locals: goodLocals(), ...over }));

describe('buildEligibilityFacts', () => {
  it('a fully read PR yields facts the gate dispatches on', () => {
    const facts = build();
    expect(eligibility({ ...prState, commentsComplete: true }, facts)).toMatchObject({ dispatch: true });
  });

  it.each(['referral', 'scope', 'claim', 'pause', 'sameHead', 'rounds'])('a failed %s read is unread', (name) => {
    for (const bad of [{ readFailed: true }, undefined, null]) {
      const locals = { ...goodLocals(), [name]: bad };
      expect(build({ locals })[name]).toEqual({ status: 'unread' });
      expect(eligibility({ ...prState, commentsComplete: true }, build({ locals }))).toEqual({ unknown: name });
    }
  });

  it('a malformed local is unread, never coerced to a known false', () => {
    expect(build({ locals: { ...goodLocals(), claim: {} } }).claim).toEqual({ status: 'unread' });
    expect(build({ locals: { ...goodLocals(), rounds: { attempts: 'x', cap: 2 } } }).rounds).toEqual({ status: 'unread' });
    expect(build({ locals: { ...goodLocals(), scope: 'bogus' } }).scope).toEqual({ status: 'unread' });
  });

  it('known scope values pass through', () => {
    for (const scope of ['present', 'empty', 'too-large']) {
      expect(build({ locals: { ...goodLocals(), scope } }).scope).toEqual({ status: 'known', value: scope });
    }
  });

  it('an unknown population is unread', () => {
    expect(build({ population: 'nope' }).population).toEqual({ status: 'unread' });
  });

  it('already-landed: marker is landed; unlabelled PR is known not-landed; conflict-labelled with no read is unread', () => {
    expect(build({ pr: { ...prState, alreadyLandedInMain: { carrierPr: 5 } } }).alreadyLanded)
      .toEqual({ status: 'known', value: 'landed' });
    expect(build().alreadyLanded).toEqual({ status: 'known', value: 'not-landed' });
    const conflicting = { ...prState, labels: [{ name: 'merge-status:conflicting' }] };
    expect(build({ pr: conflicting }).alreadyLanded).toEqual({ status: 'unread' });
    expect(build({ pr: conflicting, alreadyLanded: { status: 'unread' } }).alreadyLanded).toEqual({ status: 'unread' });
    expect(build({ pr: conflicting, alreadyLanded: { status: 'known', value: 'not-landed' } }).alreadyLanded)
      .toEqual({ status: 'known', value: 'not-landed' });
  });

  it('an incomplete thread makes the gate unknown', () => {
    expect(eligibility({ ...prState, commentsComplete: false }, build({ commentsComplete: false }))).toEqual({ unknown: 'thread' });
  });
});

const gateFor = (comments, rev, outcome, who = bot) => who(`${redTeamGateMarker(pr, rev, outcome, liveResultGateState(comments, pr, rev).resultId)}\ngate`);
describe('red-team label producer and eligibility contract', () => {
  it.each(['sent-back', 'round-cap', 'operator-block'])('%s labels preserve the gate result in every population', outcome => {
    const comments = [result(head)];
    comments.push(gateFor(comments, head, outcome));
    const plan = planRedTeamStatusLabels({ repo: 'o/n', pr, head, comments, labels: [], env: {} });
    expect(plan.add).toBe('red-team:blocked');
    for (const population of POPULATIONS) {
      for (const isDraft of [false, true]) {
        for (const labels of [[plan.add], [{ name: plan.add }]]) {
          const state = { ...prState, isDraft, labels, commentsComplete: true };
          const facts = buildEligibilityFacts({ pr: state, comments, commentsComplete: true, population, locals: goodLocals() });
          const out = eligibility(state, facts);
          const promotion = ['promote-draft', 'main-fix-green'].includes(population);
          if (isDraft && (promotion || population !== 'red-team-send-back' || outcome !== 'sent-back')) {
            expect(out).toEqual({ hold: REASONS.DRAFT });
          } else if (outcome === 'sent-back') {
            expect(out).toMatchObject({ dispatch: true, population });
          } else {
            expect(out).toEqual({ hold: `${REASONS.RED_TEAM_PREFIX}${outcome === 'round-cap' ? 'held' : 'blocked'}` });
          }
        }
      }
    }
  });
});

describe('redTeamFact (gate store only; everything unmapped is unread)', () => {
  const unreadFact = { status: 'unread' };
  it('a no-send-back record is unread: the producer never writes it and it is not a digest-bound clearance', () => {
    const comments = [result(head, false)];
    comments.push(gateFor(comments, head, 'no-send-back'));
    expect(redTeamFact(comments, pr, head)).toEqual({ status: 'unread' });
  });
  it('the real red-team fact stays unread, so the gate is unknown on redTeam', () => {
    const facts = buildEligibilityFacts({ pr: prState, comments: clearComments, commentsComplete: true, population: 'fix', locals: goodLocals() });
    expect(eligibility({ ...prState, commentsComplete: true }, facts)).toEqual({ unknown: 'redTeam' });
  });
  it('a gate record for an OLDER head only is unread', () => {
    const comments = [result(oldHead, false)];
    comments.push(gateFor(comments, oldHead, 'no-send-back'));
    expect(redTeamFact(comments, pr, head)).toEqual(unreadFact);
  });
  it('no result at all, a bad thread or a bad head is unread', () => {
    expect(redTeamFact([], pr, head)).toEqual(unreadFact);
    expect(redTeamFact(undefined, pr, head)).toEqual(unreadFact);
    expect(redTeamFact([], pr, 'short')).toEqual(unreadFact);
  });
  it('a live result with no gate record is unread, not clear or pending', () => {
    expect(redTeamFact([result(head, false)], pr, head)).toEqual(unreadFact);
    expect(redTeamFact([result(head)], pr, head)).toEqual(unreadFact);
  });
  it('an uppercase marker with no gate record is unread', () => {
    const upper = bot(result(head, false).body.replace('we:red-team-advisory', 'WE:RED-TEAM-ADVISORY'));
    expect(redTeamFact([upper], pr, head)).toEqual(unreadFact);
  });
  it('an indented confirmed finding with no gate record is unread', () => {
    const indented = bot(`${result(head, false).body}\n  1. [**confirmed**] (edge-case, broken) \`a.mjs:1\` — hidden break`);
    expect(redTeamFact([indented], pr, head)).toEqual(unreadFact);
  });
  it('a malformed or carried result with no gate record is unread', () => {
    const bad = bot(`${result(head, false).body}\n1. [**confirmed**] malformed`);
    expect(redTeamFact([bad], pr, head)).toEqual(unreadFact);
    const base = result(oldHead, false);
    const carried = bot([buildVerdictCarriedMarker({ fromSha: oldHead, toSha: head, patchId: 'c'.repeat(40) }),
      'Review verdict carried across an identical contribution.',
      base.body.replace(oldHead, head), '1. [**confirmed**] malformed'].join('\n'));
    expect(redTeamFact([base, carried], pr, head)).toEqual(unreadFact);
  });
  it('a round-cap gate record on the live result is held', () => {
    const comments = [result(head)];
    comments.push(gateFor(comments, head, 'round-cap'));
    expect(redTeamFact(comments, pr, head).value.state).toBe('held');
  });
  it('a sent-back gate record is a send-back bound to the live result id', () => {
    const comments = [result(head)];
    comments.push(gateFor(comments, head, 'sent-back'));
    const id = liveResultGateState(comments, pr, head).resultId;
    expect(redTeamFact(comments, pr, head).value).toEqual({ state: 'send-back', resultId: id, sendBackResultId: id });
  });
  it('a legacy sent-back marker WITHOUT result= is unread, never a fabricated digest binding', () => {
    const comments = [result(head)];
    comments.push(bot(`${redTeamGateMarker(pr, head, 'sent-back')}\nlegacy`));
    expect(liveResultGateState(comments, pr, head).sendBackOutcome).toBe('sent-back');
    expect(redTeamFact(comments, pr, head)).toEqual({ status: 'unread' });
  });
  it('an outsider result= marker beside a trusted legacy sent-back record stays unread and is not dispatched', () => {
    const comments = [result(head)];
    const id = liveResultGateState(comments, pr, head).resultId;
    comments.push(bot(`${redTeamGateMarker(pr, head, 'sent-back')}\nlegacy`));
    comments.push({ author: { login: 'outsider', type: 'User' }, body: `${redTeamGateMarker(pr, head, 'sent-back', id)}\nforged` });
    expect(redTeamFact(comments, pr, head)).toEqual({ status: 'unread' });
    const facts = buildEligibilityFacts({ pr: prState, comments, commentsComplete: true, population: 'fix', locals: goodLocals() });
    expect(eligibility({ ...prState, commentsComplete: true }, facts).dispatch).toBeUndefined();
  });
  it('an operator-block record is blocked', () => {
    const comments = [result(head, false)];
    comments.push(gateFor(comments, head, 'operator-block', human));
    expect(redTeamFact(comments, pr, head).value.state).toBe('blocked');
  });
  it('a send-back recorded for another result id is not a bound send-back', () => {
    const comments = [result(head)];
    comments.push(bot(`${redTeamGateMarker(pr, head, 'sent-back', 'f'.repeat(16))}\nx`));
    const v = redTeamFact(comments, pr, head);
    expect(v.status === 'unread' || v.value.state !== 'send-back').toBe(true);
  });
});


describe('reconcile-pass shadow fact', () => {
  const labelled = { number: pr, headRefOid: head, labels: [{ name: 'merge-status:conflicting' }] };
  const noop = () => {};
  it('a failed merge-base read returns the PR unchanged and reports alreadyLanded unread', () => {
    const seen = [];
    const out = enrichPrsWithAlreadyLandedFacts([labelled], {
      fetchRef: noop, readMergeBase: () => null, onShadowFact: (n, f) => seen.push([n, f]) });
    expect(out).toEqual([labelled]);
    expect(out[0]).toBe(labelled);
    expect(seen).toEqual([[pr, { alreadyLanded: { status: 'unread' } }]]);
  });
  it('a failed diff read returns the PR unchanged and reports alreadyLanded unread', () => {
    const seen = [];
    const out = enrichPrsWithAlreadyLandedFacts([labelled], {
      fetchRef: noop, readMergeBase: () => 'c'.repeat(40), readChanges: () => [], onShadowFact: (n, f) => seen.push([n, f]) });
    expect(out[0]).toBe(labelled);
    expect(seen).toEqual([[pr, { alreadyLanded: { status: 'unread' } }]]);
  });
  it.each(['merge-base', 'diff'])('a throwing onShadowFact after a failed %s read leaves every PR unchanged', failedRead => {
    const next = { ...labelled, number: pr + 1 };
    const prs = [labelled, next];
    const snapshot = structuredClone(prs);
    const seen = [];
    const out = enrichPrsWithAlreadyLandedFacts(prs, {
      fetchRef: noop,
      readMergeBase: () => failedRead === 'merge-base' ? null : 'c'.repeat(40),
      readChanges: () => [],
      onShadowFact: (n, f) => {
        seen.push([n, f]);
        throw new Error('shadow ledger unavailable');
      },
    });
    expect(seen).toEqual([pr, pr + 1].map(n => [n, { alreadyLanded: { status: 'unread' } }]));
    expect(out).toEqual(snapshot);
    expect(prs).toEqual(snapshot);
    expect(out[0]).toBe(labelled);
    expect(out[1]).toBe(next);
  });
  it('without the callback behaviour is identical (snapshot of the unchanged return)', () => {
    expect(enrichPrsWithAlreadyLandedFacts([labelled], { fetchRef: noop, readMergeBase: () => null })).toEqual([labelled]);
  });
});



describe('eligibility consumer PR field contract', () => {
  const gateFields = ['commentsComplete', 'number', 'headRefOid', 'state', 'labels', 'isDraft'];
  const factFields = ['alreadyLandedInMain', 'labels', 'number', 'headRefOid'];
  const pinned = (value, fields, seen) => new Proxy(value, {
    get(target, key) {
      expect(fields).toContain(key);
      seen.add(key);
      return target[key];
    },
  });
  it('pins every field read by the gate and fact builder using real consumers', () => {
    expect(ELIGIBILITY_PR_FIELDS).toEqual(gateFields);
    expect(ELIGIBILITY_FACT_PR_FIELDS).toEqual(factFields);
    const seenGate = new Set(), seenFacts = new Set();
    const comments = [result(head)];
    comments.push(gateFor(comments, head, 'sent-back'));
    for (const overrides of [{}, { isDraft: true }, { state: 'CLOSED' },
      { labels: ['merge-status:conflicting'] }, { alreadyLandedInMain: true }]) {
      const state = { ...prState, commentsComplete: true, ...overrides };
      const facts = buildEligibilityFacts({ pr: pinned(state, factFields, seenFacts), comments,
        commentsComplete: true, population: 'fix', locals: goodLocals() });
      eligibility(pinned(state, gateFields, seenGate), facts);
    }
    expect([...seenGate].sort()).toEqual([...gateFields].sort());
    expect([...seenFacts].sort()).toEqual([...factFields].sort());
  });
  it.each([undefined, null, false, 'true', 'false', 1, 0])('commentsComplete=%s never supplies red-team facts or gate clearance', commentsComplete => {
    const comments = [result(head)];
    comments.push(gateFor(comments, head, 'sent-back'));
    const facts = buildEligibilityFacts({ pr: prState, comments, commentsComplete, population: 'fix', locals: goodLocals() });
    expect(facts.redTeam).toEqual({ status: 'unread' });
    expect(eligibility({ ...prState, commentsComplete }, facts)).toEqual({ unknown: 'thread' });
  });
});
