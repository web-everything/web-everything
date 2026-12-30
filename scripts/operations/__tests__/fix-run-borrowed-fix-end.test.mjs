// REPAIR-OLD-VERDICT: a borrowed repair's push posts the fix-end the planner reads. Made-up data; nothing asks GitHub.
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFixCli, defaultPendingRearm, escalationComment } from '../fix-run.mjs';
import { REARM_COMMENT_MARKER } from '../../conveyor/rearm-round-count.mjs';
import { buildFixEndComment, FIX_END_MARKER } from '../../conveyor/fix-procedure.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import { ADVISORY_NOTE_MARKER } from '../../conveyor/advisory-round-count.mjs';
import { buildAdvisoryFixComment, buildOvertakenRepairComment, advisoryNoteKey, countCompletedAdvisoryEpisodes,ADVISORY_FIX_COMMENT_MARKER } from '../../conveyor/advisory-fix-mark.mjs';

// CI lifecycle labels have their own suite; this fixture checks completion publication's GitHub calls.
vi.mock('../../conveyor/fix-push-ci.mjs', () => ({ markFixPushAwaitingCi: vi.fn() }));

const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40), OTHER = 'c'.repeat(40), THIRD = 'e'.repeat(40), FOURTH = 'f'.repeat(40);
const author = { login: 'web-everything', ...gqlAccount('web-everything') };
const argv = ['--pr=7', '--session=fixture-fixer', '--ref=lane/7-x', '--prompt-file=/fixture/prompt.md',
  '--provider=codex', '--repo=fixture/example', '--lane-repo=/fixture/repo'];
const at = hour => `2026-11-20T${String(hour).padStart(2, '0')}:00:00Z`;
const verdict = (head, hour, outcome = 'changes') => ({ author, createdAt: at(hour),
  body: `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** ${outcome}\n\n**Advisory outcome:** \`${outcome}\`\n\n- [blocker] the export is wrong\n\n---\n\nNet basis: \`${'d'.repeat(40)}..${head}\` — 1 net changed file(s)` });
// The finding the repair is started for, by our App, in the shape the complete comment read gives.
const launchFinding = { author: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 }, createdAt: '2026-01-01',
  body: '🔁 review — changes requested\nFix the export' };
const sendBack = hour => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: at(hour), id: 'sb-1',
  body: '🔁 review — changes requested\n\nRecorded by chalbert\n\nThe export name is still wrong.' });
const DROPPED = '⚠️ repair hand-back dropped';
const fixEnds = posted => posted.filter(body => body.startsWith(FIX_END_MARKER));
const marks = posted => posted.filter(body => body.startsWith(ADVISORY_FIX_COMMENT_MARKER));

function borrowedRepair({ heads = [OLD, NEW], shown = [NEW], labels = ['review:human', 'advisory:changes'], pushFails = false,
  postFails = null, failOn = '', readFails = false, owed = null, thread = [verdict(OLD, 10)], repairKind = null, during = [], mergeOnto = null,
  state = 'OPEN', threadFails = false, launchThreadFails = false, lands = false, store = null,
  mergeable = null, evidence = null, payOnly = false, checks = [], reviewDecision = null, payRepo = 'fixture/example', movedTo = null, lostRead = null, late = [] } = {}) {
  let reads = 0; // the first read of the thread is the one at the start
  const queue = [...heads];
  const initialHead = queue.shift();
  let laneHead = initialHead;
  const views = [...shown];
  const calls = [], posted = [], stderr = [], saved = [], outcomes = [];
  const live = [...thread]; // `during` arrives while the agent works
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    // The re-arm command refuses a pin that is not the live head.
    if (movedTo && String(args[0]).endsWith('rearm-review.mjs') && args.some(a => a.startsWith('--expect-head=') && !a.endsWith(movedTo))) {
      throw new Error('refused: caller --expect-head differs from the guard live head');
    }
    // The launcher's own read after the push (with and without `state`, so the earlier launcher can be compared).
    if (cmd === 'gh' && (args.includes('headRefOid,labels') || args.includes('headRefOid,labels,state'))) {
      if (readFails) throw new Error('HTTP 502');
      const headRefOid = views.length > 1 ? views.shift() : views[0];
      return JSON.stringify({ headRefOid, state, labels: labels.map(name => ({ name })) });
    }
    if (cmd === 'gh' && args.includes('comment')) {
      const body = readFileSync(args.at(-1), 'utf8');
      const fails = postFails && body.startsWith(failOn);
      if (!fails || lands) { posted.push(body); live.push({ author, createdAt: at(13), body }); }
      if (fails) throw new Error(postFails);
      return '';
    }
    // Only the fields asked for come back, as with the real command.
    const asked = args.find(arg => String(arg).startsWith('headRefOid,mergeable,statusCheckRollup'))?.split(',');
    if (cmd === 'gh' && asked) {
      const view = { headRefOid: initialHead, mergeable, statusCheckRollup: checks, reviewDecision };
      return JSON.stringify(Object.fromEntries(asked.map(field => [field, view[field]])));
    }
    if (cmd === 'gh') return JSON.stringify({ title: 'T', body: 'B', headRefOid: initialHead, mergeable, baseRefName: 'main' });
    // What a cited line is checked against.
    if (evidence && args.includes('merge-base')) return 'd'.repeat(40);
    if (evidence && args.includes('--name-only')) return 'src/fix.mjs\0';
    if (evidence && args.includes('ls-tree')) return `100644 blob ${'c'.repeat(40)}\tsrc/fix.mjs\0`;
    if (evidence && args.includes('cat-file')) return 'one\ntwo\n';
    if (args.includes('acquire')) return JSON.stringify({ path: '/fixture/lane', holder: 'fixture-lease' });
    if (args.includes('push') && pushFails) throw new Error('rejected: non-fast-forward');
    if (args.includes('--absolute-git-dir')) return tmpdir();
    if (args.includes('commit')) laneHead = queue[0] ?? laneHead;
    if (args.includes('--verify') && args.includes('HEAD')) return laneHead;
    if (args.includes('--verify') && args.at(-1) === `${laneHead}^1`) return initialHead;
    if (args[0] === 'rev-parse') return queue.shift();
    return '';
  };
  const releaseClaim = vi.fn(async () => ({ released: [] }));
  const recordOutcome = vi.fn(({ outcome }) => outcomes.push(outcome));
  const sleep = vi.fn(async () => {});
  const spawn = vi.fn(async () => { live.push(...during); });
  const io = { run, sleep, weRoot: '/fixture/we', readPrompt: () => 'BRIEF', removePrompt: () => {},
    // The request's title and body have their own suite (fix-run-pr-text); here they are ours.
    readPrText: async () => ({ title: 'T', body: 'B', titleAndBodyWithheld: false }),
    readCiHeal: async () => ({ title: 'CI red', body: 'B', checks: [{ name: 'unit', detailsUrl: 'https://example.invalid/job/1' }], jobs: [] }),
    readChecks: () => [], readRequired: () => ({ checks: [] }),
    readComments: async () => {
      const reading = reads++;
      if ((threadFails && reading > 0) || (launchThreadFails && reading === 0) || reading === lostRead) throw new Error('HTTP 502');
      return [launchFinding, ...live, ...(reading > 0 ? late.map(make => make()) : [])];
    }, resolveProvider: () => ({ spawn }), readLease: () => ({ holder: 'fixture-lease' }),
    pendingRearm: store ?? { read: () => owed, write: (...args) => saved.push(structuredClone(args)), clear: () => {} }, recordPush: () => {},
    timingPolicy: { pushAfterCi: false }, persistEvidence: () => {}, releaseClaim,
    recordOutcome, recordRouted: () => ({}), appendLoopRow: () => {}, write: () => {},
    writeErr: line => stderr.push(line),
    ...(evidence ? { readFile: path => (path.endsWith('.fix-evidence.md') ? evidence : null) } : {}),
    ...(payOnly ? { payOnly: { pr: '7', repo: payRepo, who: 'fixture-fixer' } } : {}) };
  const pushes = () => calls.filter(c => c[0] === 'git' && c.includes('push')).length;
  const extra = [...(repairKind ? [`--repair-kind=${repairKind}`] : []), ...(mergeOnto ? [`--merge-onto=${mergeOnto}`] : [])];
  return { run: async () => {
    const result = await runFixCli([...argv, ...extra], io);
    // Check outside the double: best-effort publication can catch a thrown forbidden write.
    expect(calls.filter(([cmd, resource, verb]) => cmd === 'gh'
      && (resource !== 'pr' || !['view', 'comment'].includes(verb)))).toEqual([]);
    return result;
  }, calls, posted, stderr, saved, outcomes, sleep, pushes, spawn, releaseClaim, recordOutcome };
}

const fixEndLines = stderr => stderr.filter(line => line.includes('fix-end'));
const rearmCalls = calls => calls.filter(c => String(c[1]).endsWith('rearm-review.mjs'));
const plan = (head, comments, cap) => planReconcile({
  prs: [{ number: 7, state: 'OPEN', headRefName: 'lane/7-x', headRefOid: head, rowsComplete: true, rowsHead: head,
    labels: [{ name: 'review:human' }, { name: 'advisory:changes' }], mergeStateStatus: 'CLEAN',
    statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }], commits: [], comments }],
  agents: [], requiredChecks: ['gate'], reviewTiming: { startAfter: 'ci-green' }, now: Date.parse('2026-11-20T20:00:00Z'),
  advisoryReviewOnHumanHandoff: 'on', ...(cap ? { advisoryFixCap: cap } : {}) });
// What a run records with its pending re-arm, for the run that finishes it.
const earlierRun = async () => {
  const fixture = borrowedRepair();
  await fixture.run();
  return { sha: NEW, at: 0, ...fixture.saved[0][5] };
};

// Records from before the list of requests seen: only the head, the time and (later) the kind.
const forms = [['with a kind', 'push'], ['from before kinds', undefined]];

// The stop table of the design note, through the real store: a pushing run, then what the next borrowed run does.
describe('the debt of a borrowed repair', () => {
  let dir, store;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fix-debt-')); store = defaultPendingRearm(dir); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const owedNow = () => store.read('fixture/example', '7');
  const asComments = posted => posted.map(body => ({ author, createdAt: at(11), body }));
  const push = async (options = {}) => {
    const fixture = borrowedRepair({ store, ...options });
    expect((await fixture.run()).code).toBe(0);
    // Control for `next`: the same filter does find the re-arm of a push.
    expect(rearmCalls(fixture.calls)).toHaveLength(fixture.pushes());
    return fixture;
  };
  // The next run finds the branch already at the pushed head. With nothing new: no agent, no push, no second re-arm.
  // With a new job (`repairs`): it pays first, then does that job in the same start.
  const next = async (first, options = {}, { repairs = false } = {}) => {
    const thread = [...(options.thread ?? [verdict(OLD, 10)]), ...asComments(first.posted)];
    const moved = repairs ? [NEW, THIRD] : [NEW];
    const fixture = borrowedRepair({ store, heads: moved, shown: moved, ...options, thread });
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.pushes()).toBe(repairs ? 1 : 0);
    if (!repairs) expect(rearmCalls(fixture.calls)).toEqual([]);
    return fixture;
  };
  const counts = fixture => [marks(fixture.posted).length, fixEnds(fixture.posted).length];
  const ownEnd = { author, createdAt: at(11), body: buildFixEndComment({ who: 'the-fixer', headSha: NEW }) };
  const ownMark = { author, createdAt: at(11), body: buildAdvisoryFixComment({ actor: 'the-fixer' }) };
  const review = { author, createdAt: at(12), body: '🔁 review — changes requested\n\nThe import is wrong too.' };

  it.each([
    ['its own ending', { during: [ownEnd] }, [1, 0]],
    ['its own mark, with no note to answer', { thread: [], during: [ownMark] }, [0, 1]],
    ['both', { during: [ownMark, ownEnd] }, [0, 0]],
  ])('posts only what the fixer did not: the fixer posted %s', async (_name, options, expected) => {
    const fixture = await push(options);
    expect(counts(fixture)).toEqual(expected);
    expect(owedNow()).toBeNull();
  });

  it('counts a repair whose fixer posted the ending without the mark', async () => {
    const fixture = await push({ during: [ownEnd] });
    expect(countCompletedAdvisoryEpisodes([verdict(OLD, 10), ownEnd, ...asComments(fixture.posted)])).toBe(1);
  });

  it.each([
    ['a newer advisory note asks for changes', verdict(NEW, 12), [1, 1]],
    ['a newer review asks for changes', review, [1, 2]],
    ['the operator sends it back', sendBack(12), [1, 2]],
  ])('pays the debt and repairs in the same start when %s', async (_name, came, expected) => {
    const first = await push({ readFails: true });
    const second = await next(first, { thread: [verdict(OLD, 10), came] }, { repairs: true });
    expect(counts(second)).toEqual(expected);
    expect(fixEnds(second.posted).at(-1)).toContain(THIRD);
    expect(owedNow()).toBeNull();
  });

  it('knows what came in after a CI repair captured its launch requests', async () => {
    const first = await push({ repairKind: 'ci-heal', readFails: true });
    await next(first, { thread: [verdict(OLD, 10), review] }, { repairs: true });
  });

  it('repairs for a newer request even when the debt still cannot be paid', async () => {
    const first = await push({ readFails: true });
    await next(first, { thread: [verdict(OLD, 10), sendBack(12)], readFails: true }, { repairs: true });
    expect(owedNow()).toMatchObject({ sha: THIRD });
  });

  it.each([
    ['a CI repair', { repairKind: 'ci-heal' }],
    ['a merge of the base', { mergeOnto: 'main' }],
  ])('pays the debt, then does %s in the same start', async (_name, options) => {
    const first = await push({ readFails: true });
    const second = await next(first, options, { repairs: true });
    expect(counts(second)).toEqual([1, 2]);
  });

  it('holds a CI repair back, without reporting success, while the debt cannot be paid', async () => {
    const first = await push({ readFails: true });
    const second = await next(first, { repairKind: 'ci-heal', readFails: true });
    expect(second.outcomes).toEqual(['no-change']);
    expect(owedNow()).toMatchObject({ sha: NEW });
  });

  it('holds a merge of the base back while the debt cannot be paid', async () => {
    const first = await push({ readFails: true });
    const record = owedNow();
    const second = await next(first, { mergeOnto: 'main', readFails: true });
    expect(second.spawn).not.toHaveBeenCalled();
    expect(second.pushes()).toBe(0);
    expect(owedNow()).toEqual(record);
  });

  it('preserves requests arriving during a CI repair for recovery', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at(11)));
    try {
      const late = { ...review, createdAt: at(12) };
      const first = await push({ repairKind: 'ci-heal', readFails: true, during: [late] });
      await next(first, { thread: [verdict(OLD, 10), late] }, { repairs: true });
    } finally { clock.mockRestore(); }
  });

  it('preserves requests arriving in the CI repair start second', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at(11)) + 250);
    try {
      // Arrives in spawn, after launch at .250; GitHub reports only the whole second.
      const late = { ...sendBack(11), id: 'same-second' };
      const first = await push({ repairKind: 'ci-heal', readFails: true, during: [late] });
      await next(first, { thread: [verdict(OLD, 10), late] }, { repairs: true });
    } finally { clock.mockRestore(); }
  });

  it('does not repeat a request already present when a CI repair starts', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at(11)) + 250);
    try {
      const thread = [verdict(OLD, 10), sendBack(11)];
      const first = await push({ repairKind: 'ci-heal', readFails: true, thread });
      const second = await next(first, { thread });
      expect(second.spawn).not.toHaveBeenCalled();
    } finally { clock.mockRestore(); }
  });

  it('treats requests as new when the CI launch snapshot cannot be read', async () => {
    const late = sendBack(12);
    const first = await push({ repairKind: 'ci-heal', readFails: true, launchThreadFails: true, during: [late] });
    expect(first.stderr.join('')).toContain('could not snapshot requests before the CI repair');
    await next(first, { thread: [verdict(OLD, 10), late] }, { repairs: true });
  });

  it('distinguishes identical requests posted in the same second during a CI repair', async () => {
    const known = sendBack(11);
    const late = { ...known, id: 'different-comment' };
    const thread = [verdict(OLD, 10), known];
    const first = await push({ repairKind: 'ci-heal', readFails: true, thread, during: [late] });
    await next(first, { thread: [...thread, late] }, { repairs: true });
  });

  it('recovers a legacy request snapshot without repeating its known request', async () => {
    const thread = [verdict(OLD, 10), sendBack(11)];
    const first = await push({ repairKind: 'ci-heal', readFails: true, thread });
    const { sha, at: pushedAt, kind, asksVersion, ...facts } = owedNow();
    const asks = [launchFinding, ...thread].map(c => createHash('sha256').update(`${c.createdAt}\n${c.body}`).digest('hex'));
    store.write('fixture/example', '7', sha, pushedAt, kind, { ...facts, asks });
    const second = await next(first, { thread });
    expect(second.spawn).not.toHaveBeenCalled();
  });

  it('preserves the advisory charge when a send-back replaces unpaid completion debt', async () => {
    const down = { failOn: ADVISORY_FIX_COMMENT_MARKER, postFails: 'HTTP 502' };
    const thread = [verdict(OLD, 10), sendBack(12)];
    const first = await push(down);
    const second = await next(first, { thread, ...down }, { repairs: true });
    expect(second.posted).toEqual([]);
    const paid = await next(second, { thread, heads: [THIRD], shown: [THIRD] });
    expect(counts(paid)).toEqual([1, 1]);
    expect(owedNow()).toBeNull();
    const after = [...thread, ...asComments(paid.posted), verdict(THIRD, 14)];
    expect(countCompletedAdvisoryEpisodes(after)).toBe(1);
    // The send-back has its own route in the planner; taken as answered, only the advisory limit decides.
    const result = plan(THIRD, after.filter(c => c.id !== 'sb-1'), 1);
    expect(result.dispatch).toEqual([]);
    expect(result.refusals.map(r => r.kind)).toEqual(['cap-exhausted']);
  });

  it.each([
    ['retains', 2, 1],
    ['expires', 8, 0],
  ])('%s a carried advisory charge after %i days from its own push', async (_name, days, marked) => {
    const down = { failOn: ADVISORY_FIX_COMMENT_MARKER, postFails: 'HTTP 502' };
    const thread = [verdict(OLD, 10), sendBack(12)];
    const second = await next(await push(down), { thread, ...down }, { repairs: true });
    const { sha, at: pushedAt, kind, ...facts } = owedNow();
    store.write('fixture/example', '7', sha, pushedAt, kind, { ...facts, earlier: { ...facts.earlier, at: pushedAt - days * 24 * 3_600_000 } });
    const paid = await next(second, { thread, heads: [THIRD], shown: [THIRD] });
    expect(counts(paid)).toEqual([marked, 1]);
  });

  it('takes no new job from an unknown login', async () => {
    const first = await push({ readFails: true });
    await next(first, { thread: [verdict(OLD, 10), { ...review, author: { login: 'fixture-stranger' } }] });
  });

  it('does no repair on a closed request', async () => {
    const first = await push({ readFails: true });
    await next(first, { repairKind: 'ci-heal', state: 'MERGED' });
  });

  it('repairs for a newer request over an evidence record too', async () => {
    store.write('fixture/example', '7', NEW, Date.now(), 'evidence', { asks: [] });
    await next({ posted: [] }, {}, { repairs: true });
  });

  it.each(['push', 'evidence'])('retains a %s recovery record for seven days', kind => {
    const pushedAt = Date.now();
    store.write('fixture/example', '7', NEW, pushedAt, kind);
    expect(store.read('fixture/example', '7', pushedAt + 2 * 24 * 3_600_000)).toMatchObject({ sha: NEW, kind });
    expect(store.read('fixture/example', '7', pushedAt + 7 * 24 * 3_600_000 - 1)).toMatchObject({ sha: NEW, kind });
    expect(store.read('fixture/example', '7', pushedAt + 7 * 24 * 3_600_000)).toBeNull();
  });

  const dropped = fixture => fixture.posted.filter(body => body.startsWith(DROPPED));
  const later = async (hours, run) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at(11)));
    try {
      const first = await push({ readFails: true });
      clock.mockReturnValue(Date.parse(at(11)) + hours * 3_600_000);
      await run(first);
    } finally { clock.mockRestore(); }
  };

  it('says once on the request that a debt past seven days was dropped', async () => {
    await later(8 * 24, async first => {
      const second = await next(first, {}, { repairs: true });
      expect(dropped(second)).toHaveLength(1);
      expect(dropped(second)[0]).toContain(NEW);
      const third = borrowedRepair({ store, heads: [THIRD, FOURTH], shown: [FOURTH] });
      await third.run();
      expect(dropped(third)).toEqual([]);
    });
  });

  it('keeps the dropped debt for a later start when saying so fails', async () => {
    store.write('fixture/example', '7', OTHER, Date.now() - 8 * 24 * 3_600_000, 'push');
    // Neither run pushes, so no newer record takes the old one's place.
    const failed = borrowedRepair({ store, failOn: DROPPED, postFails: 'HTTP 502', heads: [OLD, OLD] });
    await failed.run();
    expect(failed.stderr.join('')).toContain('dropped');
    const after = borrowedRepair({ store, heads: [OLD, OLD] });
    await after.run();
    expect(dropped(after)).toHaveLength(1);
  });

  // Three repair rounds, the third one still waiting only for its ending when a newer note arrives.
  const round = hour => [verdict(OLD, hour),
    { author, createdAt: at(hour + 1), body: buildAdvisoryFixComment({ actor: 'the-fixer' }) }];
  const newerNote = async (earlier, options = {}, came = verdict(NEW, 14)) => {
    const history = earlier.flatMap(hour => round(hour));
    const down = { failOn: FIX_END_MARKER, postFails: 'HTTP 502' };
    const first = await push({ ...down, thread: [...history, verdict(OLD, 10)] });
    expect(counts(first)).toEqual([1, 0]);
    const repairs = options.repairs ?? true;
    return next({ posted: [] }, { thread: [...history, verdict(OLD, 10), ...asComments(first.posted), came] }, { repairs });
  };

  it('starts no second repair in one start once the advisory limit is used up', async () => {
    const second = await newerNote([1, 3], { repairs: false });
    expect(second.spawn).not.toHaveBeenCalled();
    expect(counts(second)).toEqual([0, 0]);
    expect(owedNow()).toBeNull();
  });

  it('starts the second repair below the advisory limit', async () => {
    const second = await newerNote([1]);
    expect(second.spawn).toHaveBeenCalled();
  });

  it('leaves a send-back to its own limit when the advisory limit is used up', async () => {
    const second = await newerNote([1, 3], {}, sendBack(14));
    expect(second.spawn).toHaveBeenCalled();
  });

  it.each(['27 hours', '2 days'])('pays and counts completion debt after %s without repeating the repair', async gap => {
    const [count, unit] = gap.split(' ');
    await later(Number(count) * (unit === 'days' ? 24 : 1), async first => {
      const paid = await next(first);
      expect(paid.spawn).not.toHaveBeenCalled();
      expect(counts(paid)).toEqual([1, 1]);
      expect(countCompletedAdvisoryEpisodes([verdict(OLD, 10), ...asComments(paid.posted)])).toBe(1);
      expect(owedNow()).toBeNull();
    });
  });

  const unposted = { failOn: ADVISORY_FIX_COMMENT_MARKER, postFails: 'HTTP 502' };
  const secondSendBack = { ...sendBack(13), id: 'sb-2' };

  it('carries no charge from a push that was refused', async () => {
    await borrowedRepair({ store, pushFails: true }).run();
    const fixture = await push({ thread: [verdict(OLD, 10), sendBack(12)] });
    expect(counts(fixture)).toEqual([0, 1]);
  });

  it('carries no advisory charge from an unpaid send-back repair', async () => {
    const thread = [verdict(OLD, 10), sendBack(12)];
    const first = await push({ thread, readFails: true });
    const second = await next(first, { thread: [...thread, secondSendBack], readFails: true }, { repairs: true });
    const paid = await next(second, { thread: [...thread, secondSendBack], heads: [THIRD], shown: [THIRD] });
    expect(counts(paid)).toEqual([0, 1]);
  });

  it('keeps one carried charge across two replaced records', async () => {
    const thread = [verdict(OLD, 10), sendBack(12)];
    const second = await next(await push(unposted), { thread, ...unposted }, { repairs: true });
    const third = borrowedRepair({ store, thread: [...thread, secondSendBack], heads: [THIRD, FOURTH], shown: [THIRD, FOURTH], ...unposted });
    await third.run();
    const paid = borrowedRepair({ store, thread: [...thread, secondSendBack], heads: [FOURTH], shown: [FOURTH] });
    await paid.run();
    expect(second.pushes() + third.pushes()).toBe(2);
    expect(counts(paid)).toEqual([1, 1]);
  });

  it('keeps what an earlier push still owes when a send-back is then answered without a commit', async () => {
    const thread = [verdict(OLD, 10), sendBack(12)];
    const first = await push(unposted);
    const second = borrowedRepair({ store, thread, heads: [NEW, NEW], shown: [NEW], evidence: '- send-back sb-1 item 1: src/fix.mjs:1', ...unposted });
    await second.run();
    expect(second.posted.filter(body => body.startsWith('## Fix evidence'))).toHaveLength(1);
    expect(counts(first)).toEqual([0, 0]);
    expect(owedNow()).toMatchObject({ sha: NEW, kind: 'push' });
    const third = await next(second, { thread });
    expect(third.spawn).not.toHaveBeenCalled();
    expect(counts(third)).toEqual([1, 1]);
    expect(owedNow()).toBeNull();
  });

  it('pays the push an evidence record carries', async () => {
    await push({ readFails: true });
    const { sha, at: pushedAt, kind, ...facts } = owedNow();
    store.write('fixture/example', '7', NEW, Date.now(), 'evidence', { asks: facts.asks, asksVersion: 2, push: { at: pushedAt, ...facts } });
    const paid = borrowedRepair({ store, heads: [NEW], shown: [NEW] });
    await paid.run();
    expect(paid.spawn).not.toHaveBeenCalled();
    expect(counts(paid)).toEqual([1, 1]);
    expect(owedNow()).toBeNull();
  });

  // The push an evidence record carries keeps its own seven days, however young the record around it is.
  const carried = async (age, options = {}) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at(11)));
    try {
      await push({ readFails: true });
      const { sha, at: pushedAt, kind, ...facts } = owedNow();
      clock.mockReturnValue(pushedAt + 6 * 24 * 3_600_000);
      store.write('fixture/example', '7', NEW, Date.now(), 'evidence', { asks: facts.asks, asksVersion: 2, push: { at: pushedAt, ...facts } });
      clock.mockReturnValue(pushedAt + age);
      const fixture = borrowedRepair({ store, heads: [NEW], shown: [NEW], ...options });
      const out = await fixture.run();
      expect(fixture.spawn).not.toHaveBeenCalled();
      return { out, fixture, left: owedNow() };
    } finally { clock.mockRestore(); }
  };
  const WEEK = 7 * 24 * 3_600_000;

  it('charges a carried push just before its deadline', async () => {
    const { fixture, left } = await carried(WEEK - 1);
    expect(counts(fixture)).toEqual([1, 1]);
    expect(dropped(fixture)).toEqual([]);
    expect(left).toBeNull();
  });

  it('drops an expired carried push with the notice and never charges it', async () => {
    const { fixture, left } = await carried(WEEK);
    expect(counts(fixture)).toEqual([0, 0]);
    expect(dropped(fixture)).toHaveLength(1);
    expect(dropped(fixture)[0]).toContain(NEW);
    expect(left).toBeNull();
  });

  it('reports no payment for a fixer when the carried push had expired', async () => {
    const { out, fixture } = await carried(WEEK, { payOnly: true });
    expect(out.paid).toBeNull();
    expect(counts(fixture)).toEqual([0, 0]);
    expect(dropped(fixture)).toHaveLength(1);
  });

  it('keeps the expired carried push, uncharged, when the notice fails', async () => {
    const { fixture, left } = await carried(WEEK, { failOn: DROPPED, postFails: 'HTTP 502' });
    expect(counts(fixture)).toEqual([0, 0]);
    expect(left).toMatchObject({ sha: NEW, kind: 'evidence' });
  });

  it('posts its ending past a comment that only looks like one', async () => {
    const lookalike = { author, createdAt: at(11), body: `${FIX_END_MARKER}\n\nA note: \`x\` released the fix claim at \`${NEW.slice(0, 9)}\`.` };
    const fixture = await push({ during: [lookalike] });
    expect(counts(fixture)).toEqual([1, 1]);
  });

  it('counts the repair of a note that a newer one overtook, without answering the newer one', async () => {
    const first = await push({ readFails: true });
    const second = await next(first, { thread: [verdict(OLD, 10), verdict(NEW, 12)] }, { repairs: true });
    expect(countCompletedAdvisoryEpisodes([verdict(OLD, 10), verdict(NEW, 12), ...asComments(second.posted)])).toBe(2);
  });

  it('publishes a single-episode record when identical advisory comments arrive during the repair', async () => {
    const original = { ...verdict(OLD, 10), id: 'IC_A' };
    const duplicates = ['IC_B', 'IC_C'].map(id => ({ ...original, id }));
    const newer = { ...verdict(NEW, 12), id: 'IC_D' };
    const fixture = await push({ thread: [original], during: [...duplicates, newer] });
    const thread = [original, ...duplicates, newer, ...asComments(fixture.posted)];
    expect(fixture.posted).toContain(buildOvertakenRepairComment({ actor: 'fixture-fixer', noteKey: advisoryNoteKey(original) }));
    expect(countCompletedAdvisoryEpisodes(thread)).toBe(1);
    expect(plan(NEW, thread).dispatch.filter(row => row.kind === 'fix')).toHaveLength(1);
  });

  // A record written before comment ids entered the note key.
  const oldKey = note => createHash('sha256').update(`${note.createdAt}\n${note.body}`).digest('hex');
  const owedUnderOldKey = async (thread) => {
    await push({ readFails: true, thread });
    const { sha, at: pushedAt, kind, ...facts } = owedNow();
    store.write('fixture/example', '7', sha, pushedAt, kind, { ...facts, review: oldKey(thread.at(-1)) });
  };

  it('pays a record holding the old note key with the ordinary mark and ending', async () => {
    const thread = [{ ...verdict(OLD, 10), id: 'IC_note' }];
    await owedUnderOldKey(thread);
    const paid = await next({ posted: [] }, { thread });
    expect(paid.spawn).not.toHaveBeenCalled();
    expect(counts(paid)).toEqual([1, 1]);
    expect(paid.posted).toHaveLength(2);
    expect(owedNow()).toBeNull();
  });

  it('answers no note when an old key fits more than one', async () => {
    const thread = [{ ...verdict(OLD, 10), id: 'IC_first' }, { ...verdict(OLD, 10), id: 'IC_second' }];
    await owedUnderOldKey(thread);
    const paid = await next({ posted: [] }, { thread });
    // Only the record of the repair: no mark and no ending.
    expect(paid.posted).toEqual([buildOvertakenRepairComment({ actor: 'fixture-fixer', noteKey: oldKey(thread[0]) })]);
  });

  it.each([
    ['a push, for an ordinary fixer', 'push', { payOnly: true }],
    ['evidence, for an ordinary fixer', 'evidence', { payOnly: true }],
    ['a push, in a borrowed run', 'push', {}],
    ['evidence, in a borrowed run', 'evidence', {}],
  ])('re-arms nothing and keeps the debt when the head moves under the recovery of %s', async (_name, kind, options) => {
    await push({ readFails: true });
    const { sha, at: pushedAt, kind: _kind, rearmed, ...facts } = owedNow();
    store.write('fixture/example', '7', NEW, pushedAt, kind,
      kind === 'push' ? facts : { asks: facts.asks, asksVersion: 2, push: { at: pushedAt, ...facts } });
    const record = owedNow();
    const fixture = borrowedRepair({ store, heads: [NEW], shown: [NEW], movedTo: OTHER, ...options });
    expect((await fixture.run()).code).toBe(1);
    expect(rearmCalls(fixture.calls)).toEqual([expect.arrayContaining([`--expect-head=${NEW}`])]);
    expect(fixture.posted).toEqual([]);
    expect(owedNow()).toEqual(record);
  });

  it('re-arms nothing and keeps the debt when the head moves before an evidence run hands back', async () => {
    await push({ readFails: true });
    const fixture = borrowedRepair({ store, thread: [verdict(OLD, 10), sendBack(12)], heads: [NEW, NEW], shown: [NEW],
      evidence: '- send-back sb-1 item 1: src/fix.mjs:1', readFails: true, movedTo: OTHER });
    // The earlier push is already re-armed, so the only re-arm is the evidence run's own.
    expect((await fixture.run()).code).toBe(1);
    expect(rearmCalls(fixture.calls)).toEqual([expect.arrayContaining([`--expect-head=${NEW}`])]);
    expect(owedNow()).toMatchObject({ sha: NEW, kind: 'evidence', push: expect.objectContaining({ rearmed: true }) });
  });

  it('keeps every unpaid note across three pushes and charges each once', async () => {
    const notes = [verdict(OLD, 10), verdict(NEW, 12), verdict(THIRD, 14)];
    const heads = [OLD, NEW, THIRD, FOURTH];
    for (let i = 0; i < 3; i += 1) {
      const pushed = borrowedRepair({ store, readFails: true, thread: notes.slice(0, i + 1), heads: heads.slice(i, i + 2), shown: [heads[i + 1]] });
      await pushed.run();
      expect(pushed.pushes()).toBe(1);
    }
    const paid = borrowedRepair({ store, thread: notes, heads: [FOURTH], shown: [FOURTH] });
    await paid.run();
    expect(countCompletedAdvisoryEpisodes([...notes, ...asComments(paid.posted)])).toBe(3);
    expect(paid.posted).toHaveLength(4); // two overtaken records, one mark, one ending
    expect(owedNow()).toBeNull();
  });

  describe('paid for an ordinary fixer', () => {
    const pay = async (options = {}) => {
      const thread = options.thread ?? [verdict(OLD, 10)];
      const fixture = borrowedRepair({ store, payOnly: true, heads: [NEW], shown: [NEW], ...options, thread });
      const out = await fixture.run();
      expect(fixture.spawn).not.toHaveBeenCalled();
      expect(fixture.calls.filter(c => String(c[1]).endsWith('lane-pool.mjs'))).toEqual([]);
      // The claim is the asking fixer's: a pay-only start neither gives it back nor records an outcome of its own.
      expect(fixture.releaseClaim).not.toHaveBeenCalled();
      expect(fixture.recordOutcome).not.toHaveBeenCalled();
      return { out, fixture };
    };

    const run = (conclusion, hour) => ({ name: 'unit', conclusion, completedAt: at(hour) });

    it.each([
      ['an older failed run has a newer green one', { checks: [run('FAILURE', 10), run('SUCCESS', 11)] }, false],
      ['the newest run of a check failed', { checks: [run('SUCCESS', 10), run('FAILURE', 11)] }, true],
      ['the check list is full', { checks: Array.from({ length: 100 }, (_, i) => ({ name: `c${i}`, conclusion: 'SUCCESS' })) }, true],
      ['a formal review asks for changes', { reviewDecision: 'CHANGES_REQUESTED' }, true],
    ])('judges new work when %s', async (_name, options, newJob) => {
      await push({ readFails: true });
      expect((await pay(options)).out).toMatchObject({ paid: true, newJob });
    });

    it('reports no new work for a newer note once the payment uses up the advisory limit', async () => {
      const history = [1, 3].flatMap(hour => round(hour));
      await push({ readFails: true, thread: [...history, verdict(OLD, 10)] });
      const { out, fixture } = await pay({ thread: [...history, verdict(OLD, 10), verdict(NEW, 14)] });
      expect(out).toMatchObject({ paid: true, newJob: false });
      expect(countCompletedAdvisoryEpisodes([...history, verdict(OLD, 10), verdict(NEW, 14), ...asComments(fixture.posted)])).toBe(3);
    });

    const payAtLimit = async (options = {}, extra = [], rounds = [1, 3]) => {
      const history = rounds.flatMap(hour => round(hour));
      await push({ readFails: true, thread: [...history, verdict(OLD, 10)] });
      return (await pay({ ...options, thread: [...history, verdict(OLD, 10), verdict(NEW, 14), ...extra.map(make => make())] })).out;
    };

    it.each([
      ['a failed check', { checks: [run('FAILURE', 11)] }, []],
      ['a full check list', { checks: Array.from({ length: 100 }, (_, i) => ({ name: `c${i}`, conclusion: 'SUCCESS' })) }, []],
      ['a comment by a person', {}, [() => byOperator('Please look at the export again.')]],
    ])('keeps the new work at the advisory limit when there is also %s', async (_name, options, extra) => {
      expect(await payAtLimit(options, extra)).toMatchObject({ paid: true, newJob: true });
    });

    // The third read of the thread is the one after the payment.
    it('keeps another request when the comments cannot be read after the payment', async () => {
      expect(await payAtLimit({ lostRead: 2 }, [laterReview])).toMatchObject({ paid: true, newJob: true });
    });

    it('counts from the earlier read when only the advisory note is new and the comments cannot be read again', async () => {
      expect(await payAtLimit({ lostRead: 2 }, [], [1, 3, 5])).toMatchObject({ paid: true, newJob: false, atLimit: true });
    });

    it('counts no unpublished round when the comments cannot be read again', async () => {
      expect(await payAtLimit({ lostRead: 2 })).toMatchObject({ paid: true, newJob: true });
    });

    it('keeps the new work when a person comments while the payment runs', async () => {
      const late = [() => byOperator('Please look at the export again.')];
      expect(await payAtLimit({ late })).toMatchObject({ paid: true, newJob: true });
    });

    it('leaves the record of another repository alone', async () => {
      await push({ readFails: true });
      const { sha, at: pushedAt, kind, ...facts } = owedNow();
      store.write('we', '7', sha, pushedAt, kind, facts);
      const { out, fixture } = await pay({ payRepo: 'someone/other' });
      expect(out.paid).toBeNull();
      expect(fixture.posted).toEqual([]);
      expect(store.read('we', '7')).toMatchObject({ sha: NEW });
    });

    it('leaves evidence with an open send-back to a repair', async () => {
      await push({ readFails: true });
      const { sha, at: pushedAt, kind, ...facts } = owedNow();
      store.write('fixture/example', '7', NEW, Date.now(), 'evidence', { asks: facts.asks, asksVersion: 2, push: { at: pushedAt, ...facts } });
      const { out, fixture } = await pay({ thread: [verdict(OLD, 10), sendBack(12)] });
      expect(out.paid).toBeNull();
      expect(fixture.posted).toEqual([]);
      expect(rearmCalls(fixture.calls)).toEqual([]);
      expect(owedNow()).toMatchObject({ sha: NEW, kind: 'evidence' });
    });

    it('reports new work when the operator has commented since the push', async () => {
      await push({ readFails: true });
      const comment = { author: { login: 'chalbert' }, createdAt: new Date(Date.now() + 60_000).toISOString(), body: 'Please look at the export again.' };
      expect((await pay({ thread: [verdict(OLD, 10), comment] })).out).toMatchObject({ newJob: true });
    });

    it('reports no new work when somebody else has commented since the push', async () => {
      await push({ readFails: true });
      const comment = { author: { login: 'fixture-stranger' }, createdAt: new Date(Date.now() + 60_000).toISOString(), body: 'Please look at the export again.' };
      expect((await pay({ thread: [verdict(OLD, 10), comment] })).out).toMatchObject({ paid: true, newJob: false });
    });

    it('does not ask for the command again when the request was closed meanwhile', async () => {
      await push({ readFails: true });
      expect((await pay({ state: 'CLOSED' })).out).toMatchObject({ newJob: true });
    });

    it('posts its record past a copy by an unknown login', async () => {
      await push({ readFails: true });
      const notes = [verdict(OLD, 10), verdict(NEW, 12)];
      const body = buildOvertakenRepairComment({ actor: 'fixture-fixer', noteKey: advisoryNoteKey(notes[0]) });
      const { fixture } = await pay({ thread: [...notes, { author: { login: 'fixture-stranger' }, createdAt: at(13), body }] });
      expect(fixture.posted).toContain(body);
    });

    it('posts what a borrowed run left owed and reports no new work', async () => {
      await push({ readFails: true });
      const { out, fixture } = await pay();
      expect(out).toMatchObject({ paid: true, newJob: false });
      expect(counts(fixture)).toEqual([1, 1]);
      expect(owedNow()).toBeNull();
    });

    it.each([
      ['a newer note', { thread: [verdict(OLD, 10), verdict(NEW, 12)] }],
      ['a conflict', { mergeable: 'CONFLICTING' }],
      ['a failed check', { checks: [{ conclusion: 'FAILURE' }] }],
    ])('reports new work when there is %s', async (_name, options) => {
      await push({ readFails: true });
      expect((await pay(options)).out).toMatchObject({ newJob: true });
    });

    it('says it could not pay, and keeps the debt', async () => {
      await push({ readFails: true });
      expect((await pay({ readFails: true })).out).toMatchObject({ paid: false, newJob: false });
      expect(owedNow()).toMatchObject({ sha: NEW });
    });

    it.each([['nothing is owed', false], ['the head has moved', true]])('does nothing when %s', async (_name, owing) => {
      if (owing) await push({ readFails: true });
      const { out, fixture } = await pay({ heads: [OTHER], shown: [OTHER] });
      expect(out.paid).toBeNull();
      expect(fixture.posted).toEqual([]);
    });

    // What the tools themselves post when they run with the operator's login.
    it.each([
      ['a re-arm', `${REARM_COMMENT_MARKER}\n\nA fresh review is owed.`],
      ['a repair mark', buildAdvisoryFixComment({ actor: 'fixture-fixer' })],
      ['fix evidence', `## Fix evidence\n\nHead: \`${NEW}\``],
      ['a dropped hand-back', `${DROPPED}\n\nCheck that the current head has its review.`],
      ['an unproductive repair note', escalationComment(NEW, [{ outcome: 'no-change' }])],
      ['a size note', 'pr-size-over-cap: 400 non-test lines.'],
    ])('does not read %s under the operator login as a fresh word', async (_name, body) => {
      await push({ readFails: true });
      expect((await pay({ thread: [verdict(OLD, 10), byOperator(body)] })).out).toMatchObject({ newJob: false });
    });

    it.each(forms)('counts a newer request against a record %s', async (_name, kind) => {
      seedOld(kind);
      expect((await pay({ thread: [verdict(OLD, 10), laterReview()] })).out).toMatchObject({ paid: true, newJob: true });
    });

    it.each(forms)('reports no new work for a record %s with only older requests', async (_name, kind) => {
      seedOld(kind);
      expect((await pay()).out).toMatchObject({ paid: true, newJob: false });
    });
  });

  const seedOld = kind => writeFileSync(join(dir, 'fixture_example-7.json'), JSON.stringify({ sha: NEW, at: Date.now(), ...(kind && { kind }) }));
  const soon = () => new Date(Date.now() + 60_000).toISOString();
  const byOperator = body => ({ author: { login: 'chalbert' }, createdAt: soon(), body });
  const laterReview = () => ({ author, createdAt: soon(), body: '🔁 review — changes requested\n\nThe import is wrong too.' });
  const resume = async thread => {
    const fixture = borrowedRepair({ store, heads: [NEW, THIRD], shown: [NEW, THIRD], thread });
    expect((await fixture.run()).code).toBe(0);
    return fixture;
  };

  it.each(forms)('repairs what came in after a record %s', async (_name, kind) => {
    seedOld(kind);
    expect((await resume([verdict(OLD, 10), laterReview()])).pushes()).toBe(1);
  });

  it('repairs a newer advisory note found against an old record, within the round limit', async () => {
    seedOld('push');
    expect((await resume([verdict(OLD, 10), { ...verdict(NEW, 12), createdAt: soon() }])).pushes()).toBe(1);
  });

  it('only finishes an old record when nothing is newer', async () => {
    seedOld('push');
    expect((await resume([verdict(OLD, 10)])).pushes()).toBe(0);
    expect(owedNow()).toBeNull();
  });

  it('saves what the pushing run was started for, and keeps the time of the push', async () => {
    await push({ readFails: true });
    const record = owedNow();
    expect(record).toMatchObject({ sha: NEW, kind: 'push', review: expect.any(String), merge: false, sendBack: false, rearmed: true });
    await next({ posted: [] }, { readFails: true });
    expect(owedNow()).toEqual(record);
  });

  it.each([
    ['the pull request cannot be read', { readFails: true }],
    ['GitHub still shows the old head', { shown: [OLD] }],
    ['the thread cannot be read', { threadFails: true }],
  ])('keeps the debt when %s, and the next run pays it', async (_name, options) => {
    const first = await push(options);
    expect(first.posted).toEqual([]);
    expect(owedNow()).not.toBeNull();
    const second = await next(first);
    expect([marks(second.posted).length, fixEnds(second.posted).length]).toEqual([1, 1]);
    expect(owedNow()).toBeNull();
  });

  it('retains completion debt while GitHub remains at the previous head across retries', async () => {
    const first = await push({ shown: [OLD] });
    const record = owedNow();
    expect(record).not.toBeNull();
    const second = await next(first, { shown: [OLD] });
    expect(second.posted).toEqual([]);
    expect(second.spawn).not.toHaveBeenCalled();
    expect(owedNow()).toEqual(record);
    const third = await next(second, { shown: [OLD] });
    expect(third.posted).toEqual([]);
    expect(third.spawn).not.toHaveBeenCalled();
    expect(owedNow()).toEqual(record);
    expect(record).toMatchObject({ sha: NEW, previous: OLD });
    const paid = await next(third);
    expect(counts(paid)).toEqual([1, 1]);
    expect(paid.spawn).not.toHaveBeenCalled();
    expect(owedNow()).toBeNull();
    const repeated = await next(paid, { heads: [NEW, NEW] });
    expect(repeated.posted).toEqual([]);
  });

  it.each([OLD, OTHER])('retains old completion debt without a previous head while GitHub shows %s', async head => {
    const first = await push({ readFails: true });
    const { sha, at, kind, previous, ...facts } = owedNow();
    store.write('fixture/example', '7', sha, at, kind, facts);
    const record = owedNow();
    const second = await next(first, { shown: [head] });
    expect(second.posted).toEqual([]);
    expect(second.spawn).not.toHaveBeenCalled();
    expect(owedNow()).toEqual(record);
    const paid = await next(second);
    expect(counts(paid)).toEqual([1, 1]);
    expect(owedNow()).toBeNull();
  });

  it('drops completion debt on recovery when somebody else pushed', async () => {
    const first = await push({ shown: [OLD] });
    const second = await next(first, { shown: [OTHER] });
    expect(second.posted).toEqual([]);
    expect(second.spawn).not.toHaveBeenCalled();
    expect(owedNow()).toBeNull();
  });

  it.each([
    ['the mark fails', ADVISORY_FIX_COMMENT_MARKER, 1],
    ['the ending fails', FIX_END_MARKER, 0],
  ])('when %s, then the next run posts only what is missing', async (_name, failOn, marksLeft) => {
    const first = await push({ failOn, postFails: 'HTTP 502' });
    expect(owedNow()).not.toBeNull();
    const second = await next(first);
    expect([marks(second.posted).length, fixEnds(second.posted).length]).toEqual([marksLeft, 1]);
    expect(countCompletedAdvisoryEpisodes([verdict(OLD, 10), ...asComments([...first.posted, ...second.posted])])).toBe(1);
    expect(owedNow()).toBeNull();
  });

  it('posts nothing twice when the ending comment is already there', async () => {
    const first = await push({ failOn: FIX_END_MARKER, postFails: 'HTTP 502', lands: true });
    const second = await next(first);
    expect(second.posted).toEqual([]);
    expect(owedNow()).toBeNull();
  });

  it('does not post a mark twice when there is no note to answer it', async () => {
    const first = await push({ thread: [], failOn: FIX_END_MARKER, postFails: 'HTTP 502' });
    expect(marks(first.posted)).toHaveLength(1);
    const second = await next(first, { thread: [] });
    expect([marks(second.posted).length, fixEnds(second.posted).length]).toEqual([0, 1]);
  });

  it.each([
    ['closed or merged', { state: 'MERGED' }],
    ['without review:human', { labels: ['review:changes'] }],
  ])('drops the debt of a request that is %s', async (_name, options) => {
    const first = await push({ readFails: true });
    const second = await next(first, options);
    expect(second.posted).toEqual([]);
    expect(owedNow()).toBeNull();
  });

  it('drops the debt when somebody else pushed', async () => {
    const first = await push({ shown: [OTHER] });
    expect(first.posted).toEqual([]);
    expect(owedNow()).toBeNull();
  });

  it.each([
    ['a repair paid by a CI run', {}, { repairKind: 'ci-heal' }, [1, 2]],
    ['a CI repair paid by a plain run', { repairKind: 'ci-heal' }, {}, [0, 1]],
    ['a merge paid by a plain run', { mergeOnto: 'main' }, {}, [0, 1]],
    ['a send-back repair paid by a CI run', { thread: [verdict(OLD, 10), sendBack(11)] }, { repairKind: 'ci-heal' }, [0, 2]],
  ])('%s is marked as the pushing run was', async (_name, firstOptions, secondOptions, expected) => {
    const first = await push({ ...firstOptions, readFails: true });
    const second = await next(first, { thread: firstOptions.thread, ...secondOptions }, { repairs: Boolean(secondOptions.repairKind) });
    expect(counts(second)).toEqual(expected);
  });

  it('only re-arms for a record without the facts', async () => {
    store.write('fixture/example', '7', NEW);
    const second = borrowedRepair({ store, heads: [NEW], shown: [NEW] });
    expect((await second.run()).code).toBe(0);
    expect(second.posted).toEqual([]);
    expect(fixEndLines(second.stderr)).toEqual([expect.stringContaining('does not say what repair was pushed')]);
    expect(owedNow()).toBeNull();
  });

  it('leaves a record for another head alone', async () => {
    store.write('fixture/example', '7', OTHER);
    const fixture = await push({ heads: [OLD, OLD] });
    expect(fixture.posted).toEqual([]);
    expect(owedNow()).toMatchObject({ sha: OTHER });
  });

  it.each([
    ['review note', verdict(OLD, 11)],
    ['ending comment', { createdAt: at(11), body: buildFixEndComment({ who: 'other', headSha: NEW }) }],
    ['advisory-fix mark', { createdAt: at(11), body: buildAdvisoryFixComment({ actor: 'other' }) }],
  ])('a look-alike %s by an unknown login changes nothing', async (_name, comment) => {
    const fixture = await push({ during: [{ ...comment, author: { login: 'fixture-stranger' } }] });
    expect([marks(fixture.posted).length, fixEnds(fixture.posted).length]).toEqual([1, 1]);
  });
});

describe('the fix-end of a borrowed repair', () => {
  it('is posted after the push and the advisory mark, naming the head GitHub shows', async () => {
    const fixture = borrowedRepair();
    expect((await fixture.run()).code).toBe(0);
    expect(fixture.posted).toEqual([buildAdvisoryFixComment({ actor: 'fixture-fixer' }),
      `${buildFixEndComment({ who: 'fixture-fixer', headSha: NEW })}\n\nFull head after the push: \`${NEW}\`.`]);
    const index = fn => fixture.calls.findIndex(fn);
    expect(index(c => c.includes('comment'))).toBeGreaterThan(index(c => c[0] === 'git' && c.includes('push')));
  });

  it('keeps the human clearance gate and only views or comments on GitHub after the push', async () => {
    const fixture = borrowedRepair();
    expect((await fixture.run()).code).toBe(0);
    const pushedAt = fixture.calls.findIndex(c => c[0] === 'git' && c.includes('push'));
    expect(pushedAt).toBeGreaterThanOrEqual(0);
    expect(fixture.calls.slice(pushedAt + 1).filter(c => c[0] === 'gh').map(c => c.slice(1, 3)))
      .toEqual([['pr', 'view'], ['pr', 'comment'], ['pr', 'comment']]);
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
    expect(fixture.spawn).not.toHaveBeenCalled();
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
    // Only the record of the overtaken note: no mark and no ending that would answer the newer one.
    expect(fixture.posted).toEqual([expect.stringMatching(/^🔔 conveyor — repair of an earlier advisory note, counted/)]);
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
