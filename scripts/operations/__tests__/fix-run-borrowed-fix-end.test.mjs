// REPAIR-OLD-VERDICT: a borrowed repair's push posts the fix-end the planner reads. Made-up data; nothing asks GitHub.
import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { runFixCli } from '../fix-run.mjs';
import { buildFixEndComment, FIX_END_MARKER } from '../../conveyor/fix-procedure.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import { ADVISORY_NOTE_MARKER } from '../../conveyor/advisory-round-count.mjs';
import { buildAdvisoryFixComment, countCompletedAdvisoryEpisodes, ADVISORY_FIX_COMMENT_MARKER } from '../../conveyor/advisory-fix-mark.mjs';

const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40), OTHER = 'c'.repeat(40), THIRD = 'e'.repeat(40), FOURTH = 'f'.repeat(40);
const author = { login: 'web-everything' };
const argv = ['--pr=7', '--session=fixture-fixer', '--ref=lane/7-x', '--prompt-file=/fixture/prompt.md',
  '--provider=codex', '--repo=fixture/example', '--lane-repo=/fixture/repo'];
const at = hour => `2026-11-20T${String(hour).padStart(2, '0')}:00:00Z`;
const verdict = (head, hour, outcome = 'changes') => ({ author, createdAt: at(hour),
  body: `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** ${outcome}\n\n**Advisory outcome:** \`${outcome}\`\n\n- [blocker] the export is wrong\n\n---\n\nNet basis: \`${'d'.repeat(40)}..${head}\` — 1 net changed file(s)` });
const launchFinding = { createdAt: '2026-01-01', body: '🔁 review — changes requested\nFix the export' };
const sendBack = hour => ({ author: { login: 'chalbert' }, createdAt: at(hour), id: 'sb-1',
  body: '🔁 review — changes requested\n\nRecorded by chalbert\n\nThe export name is still wrong.' });
const fixEnds = posted => posted.filter(body => body.startsWith(FIX_END_MARKER));
const marks = posted => posted.filter(body => body.startsWith(ADVISORY_FIX_COMMENT_MARKER));

function borrowedRepair({ heads = [OLD, NEW], shown = [NEW], labels = ['review:human', 'advisory:changes'], pushFails = false,
  postFails = null, failOn = '', readFails = false, owed = null, thread = [verdict(OLD, 10)], repairKind = null, during = [], mergeOnto = null } = {}) {
  const queue = [...heads];
  const initialHead = queue.shift();
  let laneHead = initialHead;
  const views = [...shown];
  const calls = [], posted = [], stderr = [], saved = [];
  const live = [...thread]; // `during` arrives while the agent works
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'gh' && args.includes('headRefOid,labels')) {
      if (readFails) throw new Error('HTTP 502');
      const headRefOid = views.length > 1 ? views.shift() : views[0];
      return JSON.stringify({ headRefOid, labels: labels.map(name => ({ name })) });
    }
    if (cmd === 'gh' && args.includes('comment')) {
      const body = readFileSync(args.at(-1), 'utf8');
      if (postFails && body.startsWith(failOn)) throw new Error(postFails);
      posted.push(body);
      return '';
    }
    if (cmd === 'gh') return JSON.stringify({ title: 'T', body: 'B', headRefOid: initialHead });
    if (args.includes('acquire')) return JSON.stringify({ path: '/fixture/lane', holder: 'fixture-lease' });
    if (args.includes('push') && pushFails) throw new Error('rejected: non-fast-forward');
    if (args.includes('--absolute-git-dir')) return tmpdir();
    if (args.includes('commit')) laneHead = queue[0] ?? laneHead;
    if (args.includes('--verify') && args.includes('HEAD')) return laneHead;
    if (args.includes('--verify') && args.at(-1) === `${laneHead}^1`) return initialHead;
    if (args[0] === 'rev-parse') return queue.shift();
    return '';
  };
  const sleep = vi.fn(async () => {});
  const io = { run, sleep, weRoot: '/fixture/we', readPrompt: () => 'BRIEF', removePrompt: () => {},
    readCiHeal: async () => ({ title: 'CI red', body: 'B', checks: [{ name: 'unit', detailsUrl: 'https://example.invalid/job/1' }], jobs: [] }),
    readChecks: () => [], readRequired: () => ({ checks: [] }),
    readComments: async () => [launchFinding, ...live], resolveProvider: () => ({ spawn: async () => { live.push(...during); } }), readLease: () => ({ holder: 'fixture-lease' }),
    pendingRearm: { read: () => owed, write: (...args) => saved.push(args), clear: () => {} }, recordPush: () => {},
    timingPolicy: { pushAfterCi: false }, persistEvidence: () => {}, releaseClaim: async () => ({ released: [] }),
    recordOutcome: () => {}, recordRouted: () => ({}), appendLoopRow: () => {}, write: () => {},
    writeErr: line => stderr.push(line) };
  const pushes = () => calls.filter(c => c[0] === 'git' && c.includes('push')).length;
  const extra = [...(repairKind ? [`--repair-kind=${repairKind}`] : []), ...(mergeOnto ? [`--merge-onto=${mergeOnto}`] : [])];
  return { run: () => runFixCli([...argv, ...extra], io), calls, posted, stderr, saved, sleep, pushes };
}

const fixEndLines = stderr => stderr.filter(line => line.includes('fix-end'));
// What a run records with its pending re-arm, for the run that finishes it: the review it was started for.
const earlierRun = async () => {
  const fixture = borrowedRepair();
  await fixture.run();
  return { sha: NEW, at: 0, review: fixture.saved[0][5] };
};

describe('the fix-end of a borrowed repair', () => {
  it('is posted after the push and the advisory mark, naming the head GitHub shows', async () => {
    const fixture = borrowedRepair();
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.posted).toEqual([buildAdvisoryFixComment({ actor: 'fixture-fixer' }),
      `${buildFixEndComment({ who: 'fixture-fixer', headSha: NEW })}\n\nFull head after the push: \`${NEW}\`.`]);
    const index = fn => fixture.calls.findIndex(fn);
    expect(index(c => c.includes('comment'))).toBeGreaterThan(index(c => c[0] === 'git' && c.includes('push')));
  });

  it('waits while GitHub still shows the old head', async () => {
    const fixture = borrowedRepair({ shown: [OLD, NEW] });
    await fixture.run();
    expect(fixture.sleep).toHaveBeenCalledTimes(1);
    expect(fixEnds(fixture.posted)).toHaveLength(1);
  });

  it('is posted when an earlier push is finished later', async () => {
    const fixture = borrowedRepair({ heads: [NEW], shown: [NEW], owed: await earlierRun() });
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.pushes()).toBe(0);
    expect(marks(fixture.posted)).toHaveLength(1);
    expect(fixEnds(fixture.posted)).toHaveLength(1);
  });

  it('does not mark a repair twice when an earlier run already marked it', async () => {
    const mark = { author, createdAt: at(11), body: buildAdvisoryFixComment() };
    const fixture = borrowedRepair({ heads: [NEW], shown: [NEW], owed: await earlierRun(), thread: [verdict(OLD, 10), mark] });
    await fixture.run();
    expect(marks(fixture.posted)).toEqual([]);
    expect(fixEnds(fixture.posted)).toHaveLength(1);
  });

  it('is not posted when nothing changed', async () => {
    const fixture = borrowedRepair({ heads: [OLD, OLD] });
    await fixture.run();
    expect(fixture.pushes()).toBe(0);
    expect(fixture.posted).toEqual([]);
  });

  it('is not posted when the push is refused', async () => {
    const fixture = borrowedRepair({ pushFails: true });
    expect((await fixture.run()).code).toBe(1);
    expect(fixture.posted).toEqual([]);
  });

  it.each([
    ['somebody else pushed in between', { shown: [OTHER] }],
    ['GitHub never shows the new head', { shown: [OLD] }],
    ['the pull request cannot be read', { readFails: true }],
  ])('is not posted when %s, with one line in the log', async (_name, options) => {
    const fixture = borrowedRepair(options);
    expect((await fixture.run()).code).toBe(0);
    expect(fixEnds(fixture.posted)).toEqual([]);
    expect(marks(fixture.posted)).toEqual([]); // a mark alone would already order a review
    expect(fixEndLines(fixture.stderr)).toHaveLength(1);
  });

  const newer = 'a newer review asks for changes';

  it('answers only the review it was started for', async () => {
    const fixture = borrowedRepair({ during: [verdict(OLD, 11)] });
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.posted).toEqual([]);
    expect(fixEndLines(fixture.stderr)).toEqual([expect.stringContaining(newer)]);
  });

  it('a repair finished later does not answer a review that came after its start', async () => {
    const fixture = borrowedRepair({ heads: [NEW], shown: [NEW], owed: await earlierRun(), thread: [verdict(OLD, 10), verdict(OLD, 11)] });
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.posted).toEqual([]);
    expect(fixEndLines(fixture.stderr)).toEqual([expect.stringContaining(newer)]);
  });

  it.each([
    ['the advisory mark', ADVISORY_FIX_COMMENT_MARKER, 'could not post the advisory repair mark', 0],
    ['the fix-end', FIX_END_MARKER, 'could not post the fix-end comment', 1],
  ])('keeps the repair and pushes once when %s fails', async (_name, failOn, line, marked) => {
    const secret = randomBytes(12).toString('hex');
    const fixture = borrowedRepair({ failOn, postFails: `api_token='${secret} two words\nsecond ${secret}` });
    const { code, result } = await fixture.run();
    expect(code).toBe(0);
    expect(result).toContain('pushed');
    expect(fixture.pushes()).toBe(1);
    expect(marks(fixture.posted)).toHaveLength(marked);
    expect(fixEnds(fixture.posted)).toEqual([]);
    expect(fixEndLines(fixture.stderr)).toEqual([expect.stringContaining(line)]);
    expect(fixture.stderr.join('')).not.toContain(secret);
  });

  it('is not posted without review:human', async () => {
    const fixture = borrowedRepair({ labels: ['review:changes'] });
    await fixture.run();
    expect(fixture.posted).toEqual([]);
  });

  it.each([
    ['a CI repair', { repairKind: 'ci-heal' }],
    ['a merge of the base', { mergeOnto: 'main' }],
    ['a newer operator send-back', { thread: [verdict(OLD, 10), sendBack(11)] }],
    ['an accepting verdict', { thread: [verdict(OLD, 10, 'accept')], labels: ['review:human'] }],
  ])('%s is not charged as an advisory repair', async (_name, options) => {
    const fixture = borrowedRepair(options);
    expect((await fixture.run()).code).toBe(0);
    expect(marks(fixture.posted)).toEqual([]);
    expect(fixEnds(fixture.posted)).toHaveLength(1);
  });
});

describe('through both ends', () => {
  const plan = (head, comments, cap) => planReconcile({
    prs: [{ number: 7, state: 'OPEN', headRefName: 'lane/7-x', headRefOid: head, rowsComplete: true, rowsHead: head,
      labels: [{ name: 'review:human' }, { name: 'advisory:changes' }], mergeStateStatus: 'CLEAN',
      statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }], commits: [], comments }],
    agents: [], requiredChecks: ['gate'], reviewTiming: { startAfter: 'ci-green' }, now: Date.parse('2026-11-20T20:00:00Z'),
    advisoryReviewOnHumanHandoff: 'on', ...(cap ? { advisoryFixCap: cap } : {}) });
  // One finished borrowed repair from `from` to `to`; returns the thread with what it posted.
  const repair = async (thread, from, to, hour, options = {}) => {
    const fixture = borrowedRepair({ heads: [from, to], shown: [to], thread, ...options });
    expect((await fixture.run()).code).toBe(0);
    return [...thread, ...fixture.posted.map(body => ({ author, createdAt: at(hour), body }))];
  };
  const spent = result => result.refusals.map(r => r.kind);

  it('after the borrowed repair the planner orders the review and no second repair', async () => {
    const thread = await repair([verdict(OLD, 10)], OLD, NEW, 11);
    const { dispatch } = plan(NEW, thread);
    expect(dispatch.map(d => d.kind)).toEqual(['review']);
    expect(dispatch[0].advisoryReview).toMatchObject({ head: NEW, reason: 'fix-pushed' });
    // With the comments taken out the older verdict starts a second repair.
    expect(plan(NEW, [verdict(OLD, 10)]).dispatch).toEqual([expect.objectContaining({ kind: 'fix', mode: 'advisory-fix' })]);
  });

  it('with a limit of one, no second repair starts when the review asks for changes again', async () => {
    const thread = [...await repair([verdict(OLD, 10)], OLD, NEW, 11), verdict(NEW, 12)];
    expect(countCompletedAdvisoryEpisodes(thread)).toBe(1);
    const result = plan(NEW, thread, 1);
    expect(result.dispatch).toEqual([]);
    expect(spent(result)).toEqual(['cap-exhausted']);
  });

  it('with a limit of two, exactly two repairs run', async () => {
    let thread = [...await repair([verdict(OLD, 10)], OLD, NEW, 11), verdict(NEW, 12)];
    expect(plan(NEW, thread, 2).dispatch).toEqual([expect.objectContaining({ mode: 'advisory-fix', attempts: 1 })]);
    thread = [...await repair(thread, NEW, THIRD, 13), verdict(THIRD, 14)];
    expect(countCompletedAdvisoryEpisodes(thread)).toBe(2);
    expect(plan(THIRD, thread, 2).dispatch).toEqual([]);
  });

  it('three finished repairs against a limit of one start no other', async () => {
    let thread = [...await repair([verdict(OLD, 10)], OLD, NEW, 11), verdict(NEW, 12)];
    thread = [...await repair(thread, NEW, THIRD, 13), verdict(THIRD, 14)];
    thread = [...await repair(thread, THIRD, FOURTH, 15), verdict(FOURTH, 16)];
    expect(countCompletedAdvisoryEpisodes(thread)).toBe(3);
    const result = plan(FOURTH, thread, 1);
    expect(result.dispatch).toEqual([]);
    expect(spent(result)).toEqual(['cap-exhausted']);
  });

  it('a mark without its fix-end still orders a review, and a retry counts the repair once', async () => {
    const thread = await repair([verdict(OLD, 10)], OLD, NEW, 11, { failOn: FIX_END_MARKER, postFails: 'HTTP 502' });
    expect(plan(NEW, thread).dispatch.map(d => d.kind)).toEqual(['review']);
    const retry = borrowedRepair({ heads: [NEW], shown: [NEW], owed: await earlierRun(), thread });
    await retry.run();
    const after = [...thread, ...retry.posted.map(body => ({ author, createdAt: at(12), body }))];
    expect(marks(after.map(c => c.body))).toHaveLength(1);
    expect(countCompletedAdvisoryEpisodes(after)).toBe(1);
    expect(plan(NEW, after).dispatch.map(d => d.kind)).toEqual(['review']);
  });
});
