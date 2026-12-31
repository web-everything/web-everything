import { gqlAccount, restAccount } from './helpers/our-account-facts.mjs';
import { readQueuePlannerBlock } from '../red-team-queue-state.mjs';
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as settingsReaders from '../settings-files.mjs';
import * as policyReaders from '../policy-cascade.mjs';
import * as checkReaders from '../red-team-check-run.mjs';
import * as gateReaders from '../red-team-gate.mjs';
import * as enqueueReaders from '../merge-queue-enqueue.mjs';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDrainMergeStrategy, resolveDrainMergePolicy, readEnqueueClearance, buildClearanceComment, hasClearanceFor, DRY_RUN_STRATEGY_ENV,
  readQueueState, FOLLOW_UP_MAX_ATTEMPTS, readMergeDeliveryToolSettings, MERGE_DELIVERY_SETTINGS_FILE_ENV,
} from '../drain-merge-strategy.mjs';
import { resolveMergeDeliveryPolicy } from '../merge-delivery-policy.mjs';
import { rulesetSuggestion, buildEnqueueArgs } from '../merge-queue-enqueue.mjs';
// Load the renderer during collection: its cold import graph must not consume a gate assertion's timeout.
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { publishAttention } from '../../operations/needs-you-feed.mjs';
import { isUnderTest } from '../under-test.mjs';
import { syncRedTeamStatusLabels } from '../red-team-status-labels.mjs';
import { sweepAdvisoryLabels } from '../../conveyor/advisory-label-sweep.mjs';
import * as completeComments from '../../conveyor/pr-comments-complete.mjs';
import { appendDaemonEvent } from '../daemon-events.mjs';
import { recordRedTeamStatus, readRedTeamPublicationHold, redTeamStatusDir } from '../drain-red-team-evidence.mjs';
import { publishStoredRedTeamResult } from '../red-team-withheld-publish.mjs';
import { redTeamMarker } from '../red-team-gate.mjs';
import { evaluateRedTeamCheckFact } from '../red-team-check-run.mjs';
import { redTeamClearProof } from '../drain-queue-safety.mjs';

// The real operator feed is never written from this file: every test either injects a publisher or relies on the
// test-run guard, and the guard's own tests assert against this stand-in.
vi.mock('../../operations/needs-you-feed.mjs', async importOriginal => ({ ...(await importOriginal()), publishAttention: vi.fn() }));
vi.mock('../daemon-events.mjs', () => ({ appendDaemonEvent: vi.fn().mockResolvedValue(true) }));

const HEAD = 'b'.repeat(40);
const BASE_TIP = 'e'.repeat(40);
const LOCAL = 'web-everything/web-everything';
const policyOf = (strategy) => ({ policy: resolveMergeDeliveryPolicy({ tool: strategy ? { strategy } : undefined }), note: null });

const DRAIN = 'drain-bot';
const policyClear = (pr, head = HEAD) => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') },
  body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff.` });

function harness({ stateUnreadable = false, perPr = null, statePath = '/x/state.json', changedFiles = ['scripts/x.mjs'], strategy = null, dryRun = false, initial = null, ghView = {} , enqueueFails = false, onView = {}, viewThrows = [], selfLogin = DRAIN, withLock, mutation, inQueue, liveComments, postConflictFinding = () => {}, now, labels = ['ready-to-merge'], queued = false, queueFacts, env = process.env, evidence = { loopPayload: labels.includes('review:accepted') ? { verdict: { verdict: 'accept' } } : null, inFlight: false, recorded: false, scheduled: labels.includes('review:accepted') && !['off', 'false', '0'].includes(env.WE_REVIEW_RED_TEAM) && !['off', 'false', '0'].includes(env.WE_REVIEW_EXTRA_SEATS) }, requestRedTeam = null, defaultRequest = false, baseTip = () => BASE_TIP, publishNeedsYou, redTeamDeadline, labelProvider, strategyExtra = {} } = {}) {
  const calls = [];
  const readLive = onView.readLive;
  const logs = [];
  let stored = initial;
  let mutated = false;
  const mutatedNodes = new Set();
  let removed = false;
  const exec = (cmd, args, opts) => {
    calls.push([cmd, ...args]);
    if (args.includes('--slurp')) {
      // Exercise Node's real output-buffer limit for the oversized-thread regression.
      const num = Number(args.at(-1).match(/issues\/(\d+)\/comments$/)[1]);
      // General merge fixtures have producer clearance. Explicit threads and owed-pass fixtures
      // retain their own evidence, including an intentionally empty thread.
      const thread = liveComments ?? ghView[num]?.comments ??
        (!evidence.scheduled && !evidence.inFlight && labels.includes('ready-to-merge')
          ? [policyClear(num, ghView[num]?.headRefOid ?? HEAD)] : []);
      const out = JSON.stringify([thread]);
      if (Buffer.byteLength(out) > 1024 * 1024) return execFileSync(process.execPath,
        ['-e', 'process.stdin.pipe(process.stdout)'], { ...opts, input: out, stdio: ['pipe', 'pipe', 'pipe'] });
      return out;
    }
    if (args[0] === 'pr' && args[1] === 'merge') throw new Error('merge API must never be called');
    if (args[0] === 'pr' && args[1] === 'edit') {
      // A subsequent live read must see successful status-label publication.
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--remove-label') labels = labels.filter(label => (typeof label === 'string' ? label : label.name) !== args[i + 1]);
        if (args[i] === '--add-label') labels = [...labels, args[i + 1]];
      }
      return '';
    }
    if (args[0] === 'pr' && args[1] === 'comment') return '';
    if (args[0] === 'label' && args[1] === 'create') return '';
    if (args[0] === 'api' && args[1] === 'user') { if (selfLogin == null) throw new Error('gh: not logged in'); return `${selfLogin}\n`; }
    if (cmd === 'git' && args[0] === 'rev-parse') return `${baseTip()}\n`; // the base tip the pinned diff used
    if (cmd === 'git' && args[0] === 'ls-remote') return `${baseTip()}\t${args.at(-1)}\n`; // the live base tip
    if (cmd === 'git') return args[0] === 'diff' ? `${changedFiles.join('\0')}\0` : ''; // the pinned change list of the judged head
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('id,headRefOid,baseRefName')) return JSON.stringify({ id: perPr ? `PR_${args[2]}` : 'PR_NODE', headRefOid: perPr?.[args[2]] ?? HEAD, baseRefName: 'main', labels: ['ready-to-merge'] });
    if (args[0] === 'pr' && args[1] === 'view' && viewThrows.includes(Number(args[2]))) throw new Error('gh: HTTP 502');
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('headRefOid,labels,reviews') && readLive) return JSON.stringify(readLive());
    if (args[0] === 'pr' && args[1] === 'view') { onView[args[2]]?.(); return JSON.stringify(ghView[args[2]] ?? { state: 'OPEN', headRefOid: HEAD, labels, id: 'PR_NODE' }); }
    if (args[0] === 'api' && args[1] === 'graphql') {
      if (args.some(a => a.includes('mergeQueue(branch:'))) return JSON.stringify((typeof queueFacts === 'function' ? queueFacts(args) : queueFacts) ?? { data: { repository: { mergeQueue: { entries: {
        nodes: !removed && queued ? [{ pullRequest: { id: 'PR_NODE', number: 5283 } }] : [], pageInfo: { hasNextPage: false },
      } } } } });
      if (perPr && args.some(a => a.includes('isInMergeQueue'))) {
        const num = args.find(a => a.startsWith('pr=')).slice(3);
        return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: mutatedNodes.has(`PR_${num}`), headRefOid: perPr[num] } } } });
      }
      if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: !removed && (queued || mutated) && (inQueue ?? true), headRefOid: HEAD } } } });
      if (args.some(a => a.includes('dequeuePullRequest'))) { removed = true; return JSON.stringify({ data: { dequeuePullRequest: { clientMutationId: null } } }); }
      const response = (typeof mutation === 'function' ? mutation(args) : mutation) ?? (enqueueFails
        ? { errors: [{ message: 'Pull request is not mergeable' }] }
        : { data: { enqueuePullRequest: { mergeQueueEntry: { id: 'E', position: 1, state: 'QUEUED' } } } });
      // A refused mutation must not make the recovery attempt observe a queued PR.
      if (!response.errors?.length && response.data?.enqueuePullRequest?.mergeQueueEntry?.id) {
        mutated = true;
        if (perPr) mutatedNodes.add(args.find(a => a.startsWith('id=')).slice(3));
      }
      return JSON.stringify(response);
    }
    throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
  };
  const readFile = () => { if (stateUnreadable) throw new Error('fixture state unreadable'); if (stored == null) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return JSON.stringify(stored); };
  const writeState = (_p, s) => { stored = JSON.parse(JSON.stringify(s)); };
  const s = createDrainMergeStrategy({
    ...strategyExtra,
    writeFile: strategyExtra.writeFile ?? vi.fn(),
    dryRun, env, labelProvider, readRedTeamEvidence: strategyExtra.readRedTeamEvidence ?? (() => { if (evidence.readError) throw new Error('evidence unreadable'); return evidence; }), requestRedTeam: defaultRequest ? undefined : requestRedTeam, publishNeedsYou, redTeamDeadline, isLocalRepo: (r) => r == null || r === LOCAL, localSlug: LOCAL, exec, statePath,
    cancelObsoleteRuns: () => {}, batching: { gate: () => ({ admit: true }), observe: () => ({}) },
    postConflictFinding, ...(now ? { now } : {}), resolved: policyOf(strategy), log: { write: (l) => logs.push(l) }, readFile, writeState, ...(withLock ? { withLock } : {}),
  });
  // `peer` = a second drain process writing the same state file (its own enqueue) at any moment, as `onView` does mid-collect.
  const peerEnqueue = (entry) => { const cur = stored ? JSON.parse(JSON.stringify(stored)) : { pending: [], followedUp: [] }; cur.pending.push(entry); stored = cur; };
  return { s, calls, logs, state: () => stored, peerEnqueue, setState: (v) => { stored = v; } };
}

// Another service's turn: deferred, with no mutation, failure count or comment.
describe('the merge owner command', () => {
  it('another name defers the request and records nothing against it', () => {
    const env = { ...process.env, WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, '-e', 'console.log("other")']) };
    const h = harness({ env, strategy: 'github-merge-queue' });
    expect(h.s.enqueue({ num: 99, hasManifest: false }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'merge-owner' });
    expect(h.calls.filter(c => c.some(a => String(a).includes('enqueuePullRequest') || a === 'comment'))).toEqual([]);
    // The one label edit left is the red-team status mirror, which states a verdict and is not a merge step.
    expect(h.calls.filter(c => c[2] === 'edit').map(c => c.at(-1))).toEqual(['red-team:clear']);
    expect(h.state()?.failures ?? {}).toEqual({});
  });
});

// A queue call that reached its time limit may have arrived: nothing is counted, and the next pass reads GitHub first.
describe('a queue call the merge owner command was asked about, ended at its limit', () => {
  const asked = () => ({ ...process.env, WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, '-e', 'console.log("drain")']) });
  const timedOut = () => { throw Object.assign(new Error('made up time out'), { code: 'ETIMEDOUT' }); };

  it('records no failure or backoff, and keeps the request for the follow-up read', () => {
    const h = harness({ env: asked(), strategy: 'github-merge-queue', mutation: timedOut,
      ghView: { 99: { state: 'MERGED', headRefOid: HEAD, labels: ['ready-to-merge'], mergedAt: '2030-01-01T00:00:00Z', mergeCommit: { oid: HEAD } } } });
    expect(h.s.enqueue({ num: 99, hasManifest: false }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'enqueue-unknown' });
    expect(h.state()?.enqueueFailures ?? {}).toEqual({});
    expect(h.state().pending).toMatchObject([{ num: 99, headSha: HEAD }]);
    expect(h.state().pending[0]).not.toHaveProperty('clearanceHead');
    // The next pass: GitHub says it merged, so the follow-up runs.
    const merged = [];
    h.s.collectQueueMerged({ merged, landedThisPass: new Set() });
    expect(merged).toMatchObject([{ num: 99, mergedBy: 'github-merge-queue' }]);
  });

  it('the next pass reads the queue from GitHub before it sends anything', () => {
    let calls = 0;
    const h = harness({ env: asked(), strategy: 'github-merge-queue', queued: true, mutation: () => { calls++; return timedOut(); } });
    expect(h.s.enqueue({ num: 99, hasManifest: false }, HEAD)).toMatchObject({ enqueued: true, already: true });
    expect(calls).toBe(0);
  });

  // Several passes through the real strategy, the state file carried from one to the next.
  let sent = 0;
  const pass = (initial, at, extra = {}) => harness({ env: asked(), strategy: 'github-merge-queue', initial, now: () => at,
    mutation: () => { sent++; return timedOut(); }, ...extra });
  const run = (h, head = HEAD) => { try { return { out: h.s.enqueue({ num: 42 }, head) }; } catch (error) { return { error }; } };
  const failureOf = (h) => h.state()?.enqueueFailures?.['cwd#42'];
  const unknownCall = () => { sent = 0; const h = pass(null, 0); expect(run(h).out.kind).toBe('enqueue-unknown'); return h; };

  it('counts each call that never arrived once, backs off, and reaches the health report', () => {
    let h = unknownCall();
    let at = 0;
    for (const [count, wait] of [[1, 60_000], [2, 120_000], [3, 240_000]]) {
      h = pass(h.state(), ++at);
      const { error } = run(h);
      expect(error?.enqueueFailure).toMatchObject({ headSha: HEAD, count, retryAt: at + wait, healthSmell: count === 3 });
      expect(sent).toBe(count);
      expect(h.state().pending[0]).not.toHaveProperty('unknownCall');
      h = pass(h.state(), ++at);
      expect(run(h).out).toMatchObject({ kind: 'enqueue-backoff', healthSmell: count === 3 });
      if (count === 3) break;
      at += wait;
      h = pass(h.state(), at);
      expect(run(h).out.kind).toBe('enqueue-unknown');
      expect(failureOf(h).count).toBe(count);
    }
    expect(failureOf(h)).toMatchObject({ count: 3, healthSmell: true });
  });

  it('counts nothing for a call that did arrive, and drops the mark', () => {
    const first = unknownCall();
    expect(first.state().pending[0]).toMatchObject({ unknownCall: HEAD });
    const next = pass(first.state(), 1, { queued: true });
    expect(run(next).out).toMatchObject({ enqueued: true, already: true });
    expect(sent).toBe(1);
    expect(failureOf(next)).toBeUndefined();
    expect(next.state().pending[0]).not.toHaveProperty('unknownCall');
  });

  it.each([
    ['the queue state is unreadable', { queued: true, inQueue: 'unreadable' }],
    ['the request merged meanwhile', { ghView: { 42: { state: 'MERGED', headRefOid: HEAD, labels: ['ready-to-merge'] } } }],
    ['the request state is unreadable', { ghView: { 42: { headRefOid: HEAD, labels: ['ready-to-merge'] } } }],
  ])('neither counts nor sends again when %s', (_name, extra) => {
    const next = pass(unknownCall().state(), 1, extra);
    expect(run(next).out).toMatchObject({ enqueued: false, deferred: true, kind: 'enqueue-unknown' });
    expect(sent).toBe(1);
    expect(failureOf(next)).toBeUndefined();
    expect(next.state().pending[0]).toMatchObject({ unknownCall: HEAD });
  });

  it('starts at zero on a new head', () => {
    const counted = pass(unknownCall().state(), 1);
    expect(run(counted).error?.enqueueFailure.count).toBe(1);
    const again = pass(counted.state(), 60_001);
    expect(run(again).out.kind).toBe('enqueue-unknown');
    const head = 'c'.repeat(40);
    const moved = { perPr: { 42: head }, ghView: { 42: { state: 'OPEN', headRefOid: head, labels: ['ready-to-merge'] } } };
    const next = pass(again.state(), 60_002, moved);
    expect(run(next, head).out.kind).toBe('enqueue-unknown');
    expect(sent).toBe(3);
    const after = pass(next.state(), 60_003, moved);
    expect(run(after, head).error?.enqueueFailure).toMatchObject({ headSha: head, count: 1 });
  });
});

// Main-fix tests own their filesystem, time, candidate identities, policy inputs and all command IO.
function mainFixFixture(check, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mq-main-fix-'));
  const OTHER = 'd'.repeat(40);
  const env = { WE_MERGE_QUEUE_MAIN_FIX_JUMP: 'on', WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json'),
    WE_MERGE_QUEUE_SETTINGS_FILE: join(root, 'queue.json'), WE_DRAIN_CARD_GROUP_STATE: join(root, 'absent-groups.json'),
    WE_COORDINATION_ROOT: root, WE_RED_TEAM_GATE_SOURCE: 'drain-scan' };
  writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
  writeFileSync(env.WE_MERGE_QUEUE_SETTINGS_FILE, '{}');
  const resolveJump = enqueueReaders.resolveMainFixJump;
  const readProbes = gateReaders.readRedTeamProbes;
  const ports = [
    vi.spyOn(enqueueReaders, 'resolveMainFixJump').mockImplementation(options => resolveJump({ ...options, settings: {}, platform: {} })),
    vi.spyOn(gateReaders, 'readRedTeamProbes').mockImplementation(options => readProbes({ ...options, path: env.WE_MERGE_QUEUE_SETTINGS_FILE })),
    vi.spyOn(settingsReaders, 'readSettings').mockReturnValue({ drain: { reads: { source: 'git' } } }),
    vi.spyOn(settingsReaders, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [] }),
    vi.spyOn(policyReaders, 'platformPreference').mockReturnValue({}),
    vi.spyOn(checkReaders, 'readRedTeamGateSource').mockReturnValue({ value: { source: 'drain-scan' } }),
  ];
  try {
    const h = harness({ strategy: 'github-merge-queue', perPr: { 99: HEAD, 98: OTHER }, statePath: join(root, 'follow-ups.json'),
      ghView: { 99: { state: 'OPEN', headRefOid: HEAD, labels: ['ready-to-merge'] },
        98: { state: 'OPEN', headRefOid: OTHER, labels: ['ready-to-merge'] } },
      now: () => 1000, redTeamDeadline: { value: { deadlineAction: 'requeue-then-hold' } }, ...extra, env: { ...env, ...extra.env },
      strategyExtra: { cwd: root, primary: null, readGrantScope: () => null,
        isMainFix: c => c.num === 99 && c.repo == null, ...extra.strategyExtra } });
    check(h, OTHER);
  } finally { ports.forEach(port => port.mockRestore()); rmSync(root, { recursive: true, force: true }); }
}

const enqueueMutations = h => h.calls.filter(call => call.some(arg => String(arg).includes('enqueuePullRequest')));

describe('live main-fix jump eligibility', () => {
  it.each([
    ['setting off', { hasManifest: false }, { env: { WE_MERGE_QUEUE_MAIN_FIX_JUMP: 'off' } }],
    ['throwing signal', { hasManifest: false }, { strategyExtra: { isMainFix: () => { throw new Error('unreadable signal'); } } }],
    ['couple carrier', { hasManifest: true, crossRepo: true }, {}],
    ['implementation half', { hasManifest: false, coupleCarrier: { num: 5 } }, {}],
    ['unknown couple status', {}, {}],
    ['malformed couple status', { hasManifest: 'false' }, {}],
    ['non-boolean signal', { hasManifest: false }, { strategyExtra: { isMainFix: () => 'true' } }],
  ])('%s never jumps and uses the exact ordinary mutation', (_name, candidate, extra) => {
    mainFixFixture(h => {
      expect(h.s.enqueue({ num: 99, ...candidate }, HEAD)).toMatchObject({ enqueued: true });
      expect(enqueueMutations(h)).toEqual([['gh', ...buildEnqueueArgs({ nodeId: 'PR_99', headSha: HEAD })]]);
    }, extra);
  });

  it('unreadable follow-up state refuses a published main fix before any mutation', () => {
    mainFixFixture(h => {
      expect(() => h.s.enqueue({ num: 99, hasManifest: false }, HEAD)).toThrow(/unreadable/);
      expect(enqueueMutations(h)).toEqual([]);
    }, { stateUnreadable: true, strategyExtra: { isMainFix: () => true } });
  });

  it('logs mainFixJump value and provenance once per pass and a confirmed jump position', () => {
    mainFixFixture((h, other) => {
      expect(h.s.enqueue({ num: 99, hasManifest: false }, HEAD)).toMatchObject({ enqueued: true });
      expect(h.s.enqueue({ num: 98, hasManifest: false }, other)).toMatchObject({ enqueued: true });
      expect(h.logs.filter(line => line.includes('mainFixJump='))).toEqual([expect.stringContaining('mainFixJump=on (env)')]);
      expect(h.logs.join('')).toContain('merge-queue: #99 main-fix jumped to position 1');
    });
  });

  it('logs invalid jump settings and their effective fallback provenance', () => {
    mainFixFixture(h => {
      expect(h.logs.join('')).toContain('mainFixJump=off (standard)');
      expect(h.logs.join('')).toContain('expected on|off');
    }, { env: { WE_MERGE_QUEUE_MAIN_FIX_JUMP: 'invalid' } });
  });

  it.each([false, true])('logs arrival order only after confirmed fallback (fallback fails=%s)', fails => {
    mainFixFixture(h => {
      const enqueue = () => h.s.enqueue({ num: 99, hasManifest: false }, HEAD, { sameHeadAdmission: () => ({ hold: false }) });
      if (fails) expect(enqueue).toThrow(/fallback denied/);
      else expect(enqueue()).toMatchObject({ enqueued: true });
      expect(enqueueMutations(h)).toHaveLength(2);
      expect(h.logs.join('')).toContain(fails
        ? 'main-fix jump refused (permission denied); fallback enqueue failed (fallback denied)'
        : 'main-fix jump refused (permission denied) — enqueued in arrival order');
      if (fails) expect(h.logs.join('')).not.toContain('enqueued in arrival order');
    }, { mutation: args => args.some(arg => arg.includes('jump:true'))
      ? { errors: [{ message: 'permission denied' }] }
      : fails ? { errors: [{ message: 'fallback denied' }] }
        : { data: { enqueuePullRequest: { mergeQueueEntry: { id: 'E', position: 2, state: 'QUEUED' } } } } });
  });

  it('a live main fix is enqueued with jump:true; a normal PR in the same pass is not', () => {
    mainFixFixture((h, other) => {
      const result = h.s.enqueue({ num: 99, hasManifest: false }, HEAD);
      expect(result, JSON.stringify({ result, logs: h.logs })).toMatchObject({ enqueued: true });
      expect(h.s.enqueue({ num: 98, hasManifest: false, headRef: 'lane/main-fix-lookalike' }, other)).toMatchObject({ enqueued: true });
      const mutations = enqueueMutations(h);
      expect(mutations).toHaveLength(2);
      const fix = mutations.filter(call => call.includes('id=PR_99'));
      expect(fix).toHaveLength(1);
      expect(fix[0].join(' ')).toContain('jump:true');
      expect(fix[0]).toContain(`sha=${HEAD}`);
      expect(mutations.filter(call => call.includes('id=PR_98'))).toEqual([
        ['gh', ...buildEnqueueArgs({ nodeId: 'PR_98', headSha: other })] ]);
    });
  });
});

const MERGED = { state: 'MERGED', mergedAt: '2026-10-09T22:00:00Z', mergeCommit: { oid: 'c'.repeat(40) } };
const stampedBy = (login) => [{ author: { login, ...gqlAccount(login) }, body: buildClearanceComment(HEAD) }];

describe('enqueue delegates red-team verdicts to merge-gate', () => {
  it.each([true, false])('E4 send-back fix pushes a new head with an old-head red-team success and no run on the new head, so admission is deferred red-team-pending, not merged (pending label=%s)', withLabel => {
    const root = mkdtempSync(join(tmpdir(), 'e4-drain-'));
    try {
      writeFileSync(join(root, 'preferences.json'), '{}');
      const OLD = 'd'.repeat(40), gateApp = 4242, pr = 7490;
      const comments = [policyClear(pr, OLD)];
      expect(redTeamClearProof({ comments, pr, head: OLD })).toMatchObject({ ok: true });
      expect(redTeamClearProof({ comments, pr, head: HEAD })).toMatchObject({ ok: false });
      const checkRuns = [{ id: 1, name: 'red-team', head_sha: OLD, external_id: `${LOCAL}#${pr}`,
        app: { id: gateApp }, status: 'completed', conclusion: 'success' }];
      const readRedTeamCheck = vi.fn(() => evaluateRedTeamCheckFact({ repo: LOCAL, pr, headSha: HEAD, appId: gateApp, checkRuns }));
      const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:accepted'],
        now: () => Date.parse('2026-11-26T22:17:00Z'), liveComments: comments,
        env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') },
        strategyExtra: { cwd: root, primary: null, cardGroupHold: () => null, readGrantScope: () => null,
          readRedTeamEvidence: () => ({ scheduled: false, inFlight: false }), readRedTeamCheck },
        onView: { readLive: () => ({ headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted', ...(withLabel ? ['red-team:pending'] : [])] }) } });
      expect(h.s.enqueue({ num: pr }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending' });
      expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([true, false])('check-run refuses a newer pending round after initial success (fresh pending label=%s)', withLabel => {
    const appId = 5037855;
    const runs = [{ id: 1, name: 'red-team', head_sha: HEAD, external_id: `${LOCAL}#5283`, app: { id: appId }, status: 'completed', conclusion: 'success' }];
    const readRedTeamEvidence = vi.fn(() => ({ scheduled: true, inFlight: true }));
    const readRedTeamCheck = vi.fn(() => evaluateRedTeamCheckFact({ repo: LOCAL, pr: 5283, headSha: HEAD, appId, checkRuns: runs }));
    let liveReads = 0;
    const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:accepted'],
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run' },
      strategyExtra: { readRedTeamEvidence, readRedTeamCheck },
      onView: { readLive: () => {
        if (++liveReads === 2) {
          expect(readRedTeamCheck.mock.results[0].value.ok).toBe(true);
          runs.push({ id: 2, name: 'red-team', head_sha: HEAD, external_id: `${LOCAL}#5283`, app: { id: appId }, status: 'in_progress', conclusion: null });
        }
        return { headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted',
          ...(liveReads >= 2 && withLabel ? ['red-team:pending'] : [])] };
      } } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending',
      reason: withLabel ? 'state is red-team:pending' : expect.stringMatching(/progress|incomplete/) });
    expect(liveReads).toBe(2);
    expect(readRedTeamCheck).toHaveBeenCalledTimes(withLabel ? 1 : 2);
    expect(readRedTeamEvidence).toHaveBeenCalledTimes(1);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it.each([true, false])('eligible PR pushes a new head with no red-team check run on it, so admission returns deferred red-team-pending (pending label=%s)', withLabel => {
    const gateApp = 4242;
    const OLD = 'd'.repeat(40);
    const runs = [{ id: 1, name: 'red-team', head_sha: OLD, external_id: `${LOCAL}#5283`, app: { id: gateApp }, status: 'completed', conclusion: 'success' }];
    const readRedTeamEvidence = vi.fn(() => ({ scheduled: false, inFlight: false }));
    const readRedTeamCheck = vi.fn(() => evaluateRedTeamCheckFact({ repo: LOCAL, pr: 5283, headSha: HEAD, appId: gateApp, checkRuns: runs }));
    const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:accepted'],
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run' },
      strategyExtra: { readRedTeamEvidence, readRedTeamCheck },
      onView: { readLive: () => ({ headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted', ...(withLabel ? ['red-team:pending'] : [])] }) } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending' });
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it.each([true, false])('E3 send-back fix pushes a new head with no red-team check run, so admission is deferred, not merged (pending label=%s)', withLabel => {
    const gateApp = 4242;
    const OLD = 'd'.repeat(40);
    const runs = [{ id: 1, name: 'red-team', head_sha: OLD, external_id: `${LOCAL}#5283`, app: { id: gateApp }, status: 'completed', conclusion: 'success' }];
    const readRedTeamEvidence = vi.fn(() => ({ scheduled: false, inFlight: false }));
    const readRedTeamCheck = vi.fn(() => evaluateRedTeamCheckFact({ repo: LOCAL, pr: 5283, headSha: HEAD, appId: gateApp, checkRuns: runs }));
    const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:changes'],
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run' },
      strategyExtra: { readRedTeamEvidence, readRedTeamCheck },
      onView: { readLive: () => ({ headRefOid: HEAD, labels: ['ready-to-merge', 'review:changes', 'review-round:1', ...(withLabel ? ['red-team:pending'] : [])] }) } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true });
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it.each(['fresh state', 'legacy current-head spend'])('drain-scan A→B→A across restart dispatches each head at most once: %s', kind => {
    const clock = { t: 1000 }, requests = [];
    const otherHead = 'c'.repeat(40);
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'drain-scan',
      WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1', WE_DRAIN_RED_TEAM_PENDING_BACKOFF_SEC: '1' };
    let current;
    const makeDrain = (head, initial = null) => harness({ strategy: 'github-merge-queue', env,
      initial, now: () => clock.t, labels: ['ready-to-merge', 'review:accepted'],
      ghView: { 5283: { headRefOid: head, labels: ['ready-to-merge', 'review:accepted'] } },
      evidence: { scheduled: true, inFlight: false, recorded: false, loopPayload: { verdict: { verdict: 'accept' } } },
      requestRedTeam: request => {
        // Spend must survive even a dispatcher that throws after receiving it.
        expect(current.state().redTeamRequestAttempts['cwd#5283'][head]).toEqual({ attemptedAt: clock.t });
        requests.push(request.head);
        throw Error('dispatch unavailable');
      } });
    if (kind === 'legacy current-head spend') {
      requests.push(HEAD);
      current = makeDrain(HEAD, { pending: [], followedUp: [], redTeamPending: { 'cwd#5283': {
        headSha: HEAD, firstPendingAt: 0, retryAt: 0, commentCount: 0,
        requestAttemptedAt: 1, reason: 'post-accept red team has no recorded result on the live head' } } });
    } else {
      current = makeDrain(HEAD);
      current.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
      clock.t += 60_001;
      current.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    }
    current = makeDrain(otherHead, current.state());
    current.s.enqueue({ num: 5283 }, otherHead, { comments: [] });
    clock.t += 60_001;
    current.s.enqueue({ num: 5283 }, otherHead, { comments: [] });
    current = makeDrain(HEAD, current.state());
    current.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    clock.t += 60_001;
    expect(current.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(requests).toEqual([HEAD, otherHead]);
    expect(Object.keys(current.state().redTeamRequestAttempts['cwd#5283']).sort()).toEqual([HEAD, otherHead].sort());
  });

  it('default strategy wiring requests a red-team round once per head', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-skip-'));
    const file = join(dir, 'queue.json');
    const inbox = () => readdirSync(join(dir, 'red-team-reprobe-requests')).filter(n => n.endsWith('.req'));
    const queueText = JSON.stringify([{ key: `${LOCAL}#5283`, repo: LOCAL, pr: 5283, head: HEAD, enqueuedAt: 1, attempts: 0,
      blocked: 'planner-skip', blockedReason: 'later verdict supersedes acceptance', lastProbeTurn: 1 }]);
    writeFileSync(file, queueText);
    const clock = { t: 1000 };
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1', WE_RED_TEAM_QUEUE_FILE: file };
    const options = { strategy: 'github-merge-queue', env, now: () => clock.t, labels: ['ready-to-merge', 'review:accepted'], defaultRequest: true,
      strategyExtra: { readRedTeamCheck: () => ({ ok: false, reason: 'no red-team check run on head' }) } };
    try {
      const h = harness(options); // no requestRedTeam supplied: the default wiring must act
      h.s.enqueue({ num: 5283 }, HEAD);
      expect(existsSync(join(dir, 'red-team-reprobe-requests'))).toBe(false); // not overdue yet
      clock.t += 60_001;
      h.s.enqueue({ num: 5283 }, HEAD);
      expect(inbox()).toHaveLength(1);
      expect(readFileSync(file, 'utf8')).toBe(queueText); // the drain never writes the queue file
      // a fresh drain state (restart / other gate source ledger) is deduped by the shared inbox ledger
      const fresh = harness(options);
      fresh.s.enqueue({ num: 5283 }, HEAD); clock.t += 60_001; fresh.s.enqueue({ num: 5283 }, HEAD);
      expect(inbox()).toHaveLength(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('an explicit hold policy never spends a red-team request', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-hold-'));
    const file = join(dir, 'queue.json');
    const clock = { t: 1000 };
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1', WE_RED_TEAM_QUEUE_FILE: file,
      WE_RED_TEAM_DEADLINE_ACTION: 'hold' };
    try {
      const h = harness({ strategy: 'github-merge-queue', env, now: () => clock.t, labels: ['ready-to-merge', 'review:accepted'], defaultRequest: true,
        strategyExtra: { readRedTeamCheck: () => ({ ok: false, reason: 'no red-team check run on head' }) } });
      h.s.enqueue({ num: 5283 }, HEAD); clock.t += 60_001; h.s.enqueue({ num: 5283 }, HEAD);
      expect(existsSync(join(dir, 'red-team-reprobe-requests'))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['both', 'drain-scan', 'check-run'])('reads live evidence but leaves pending waits to check-run in mode %s', source => {
    const readRedTeamEvidence = vi.fn(() => ({ scheduled: true, inFlight: true }));
    const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:accepted'],
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: source },
      strategyExtra: { readRedTeamEvidence, readRedTeamCheck: () => ({ ok: true }) } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] }).enqueued).toBe(source === 'check-run');
    expect(readRedTeamEvidence).toHaveBeenCalledTimes(source === 'check-run' ? 2 : 1);
    expect(h.logs.filter(line => line.includes('policy-cascade · redTeamGate:'))).toHaveLength(1);
    expect(h.logs.join('')).toContain(`source="${source}" (env)`);
  });

  it.each(['no red-team check run on head', 'red-team check run in progress or incomplete'])('check-run recovery re-requests once per head, durable before dispatch: %s', reason => {
    const clock = { t: 1000 };
    let state, requests = 0;
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1' };
    const options = { strategy: 'github-merge-queue', env, now: () => clock.t,
      labels: ['ready-to-merge', 'review:accepted'],
      strategyExtra: { readRedTeamCheck: () => ({ ok: false, reason }) } };
    let h = harness({ ...options, requestRedTeam: () => {
      requests++;
      expect(h.state().redTeamCheckRecovery['cwd#5283']).toMatchObject({ headSha: HEAD, attemptedAt: clock.t });
      throw Error('dispatch unavailable');
    } });
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(false);
    expect(requests).toBe(0);
    clock.t += 60_001;
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(false);
    expect(requests).toBe(1);
    state = h.state();
    const restarted = harness({ ...options, initial: state, requestRedTeam: () => { requests++; } });
    restarted.s.enqueue({ num: 5283 }, HEAD);
    expect(requests).toBe(1);
    const otherHead = 'c'.repeat(40);
    const newer = harness({ ...options, initial: state, ghView: { 5283: { headRefOid: otherHead, labels: ['ready-to-merge', 'review:accepted'] } },
      requestRedTeam: () => { requests++; } });
    newer.s.enqueue({ num: 5283 }, otherHead);
    clock.t += 60_001;
    newer.s.enqueue({ num: 5283 }, otherHead);
    expect(requests).toBe(2);
    // Returning to a formerly attempted head must not refund its request.
    const restored = harness({ ...options, initial: newer.state(), requestRedTeam: () => { requests++; } });
    restored.s.enqueue({ num: 5283 }, HEAD);
    clock.t += 60_001;
    restored.s.enqueue({ num: 5283 }, HEAD);
    expect(requests).toBe(2);
  });
  // #6535 round 10 (operator send-back): only the exact missing / in-progress reasons are recoverable. A prefix match
  // used to spend the once-per-head request on an external_id mismatch or a truncated history, which no round fixes.
  it.each([
    ['no red-team check run on head for web-everything/web-everything#1: external_id missing or mismatching', false],
    ['red-team check runs unreadable or incomplete at 100-run bound; operator must inspect full check history', false],
    ['red-team check run failed (failure)', false],
    ['no red-team check run on head', true],
    ['red-team check run in progress or incomplete', true],
  ])('check-run recovery re-requests only a recoverable reason: %s -> %s', (reason, recoverable) => {
    const clock = { t: 1000 };
    const requestRedTeam = vi.fn();
    const h = harness({ strategy: 'github-merge-queue', now: () => clock.t, labels: ['ready-to-merge', 'review:accepted'],
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1' },
      strategyExtra: { readRedTeamCheck: () => ({ ok: false, reason }) }, requestRedTeam });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, reason });
    clock.t += 60_001;
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(false);
    expect(requestRedTeam).toHaveBeenCalledTimes(recoverable ? 1 : 0);
  });
  it('a passing check ends the recovery wait: a later round on the same head starts a fresh wait (round-4 finding)', () => {
    const clock = { t: 1000 };
    let fact = { ok: false, reason: 'no red-team check run on head' }, requests = 0;
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1' };
    const make = initial => harness({ strategy: 'github-merge-queue', env, now: () => clock.t, initial,
      labels: ['ready-to-merge', 'review:accepted'], requestRedTeam: () => { requests++; },
      strategyExtra: { readRedTeamCheck: () => fact } });
    let h = make();
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(false);
    clock.t += 30_000;
    fact = { ok: true, reason: 'red-team check run succeeded on head' };
    h = make(h.state());
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(true);
    expect(h.state().redTeamCheckRecovery?.['cwd#5283']?.firstPendingAt).toBeUndefined();
    // A new round on the same head, 70 s after the FIRST wait began: not overdue, so no request is spent on it.
    clock.t += 40_000;
    fact = { ok: false, reason: 'red-team check run in progress or incomplete' };
    h = make(h.state());
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, healthSmell: false });
    expect(requests).toBe(0);
    // Overdue on its OWN clock: the once-per-head request is still available.
    clock.t += 60_001;
    h = make(h.state());
    h.s.enqueue({ num: 5283 }, HEAD);
    expect(requests).toBe(1);
  });

  it('ending the wait keeps the once-per-head request spend', () => {
    const clock = { t: 1000 };
    let fact = { ok: false, reason: 'no red-team check run on head' }, requests = 0;
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_GATE_SOURCE: 'check-run', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '1' };
    const make = initial => harness({ strategy: 'github-merge-queue', env, now: () => clock.t, initial,
      labels: ['ready-to-merge', 'review:accepted'], requestRedTeam: () => { requests++; },
      strategyExtra: { readRedTeamCheck: () => fact } });
    let h = make();
    h.s.enqueue({ num: 5283 }, HEAD);
    clock.t += 60_001;
    h = make(h.state());
    h.s.enqueue({ num: 5283 }, HEAD);
    expect(requests).toBe(1);
    fact = { ok: true };
    h = make(h.state());
    h.s.enqueue({ num: 5283 }, HEAD);
    fact = { ok: false, reason: 'no red-team check run on head' };
    for (const step of [0, 60_001]) {
      clock.t += step;
      h = make(h.state());
      h.s.enqueue({ num: 5283 }, HEAD);
    }
    expect(requests).toBe(1);
  });

  const checkRunHarness = (options = {}) => harness({ ...options,
    env: { ...options.env, WE_RED_TEAM_GATE_SOURCE: 'check-run' },
    strategyExtra: { readRedTeamCheck: () => ({ ok: true }), ...options.strategyExtra } });

  it.each(['revoked before admission', 'revoked before enqueue', 'still valid'])(
    'check-run revalidates a cached success against a security deferral: %s', phase => {
      const root = mkdtempSync(join(tmpdir(), 'drain-live-disposition-'));
      try {
        const path = join(root, 'preferences.json');
        const setDeferral = allowed => writeFileSync(path, JSON.stringify({ findingClasses: {
          'security-reachable-today': 'defer-card', allowSecurityDefer: allowed,
        } }));
        setDeferral(true);
        const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
          pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
          findings: [{ summary: 'reachable security break', category: 'security', impactIfUnfixed: 'broken',
            confirmedByRecheck: true, findingClass: 'security-reachable-today', classBasis: 'reachable endpoint' }],
        }) }];
        const readRedTeamCheck = vi.fn(() => ({ ok: true })); // cached success survives the revocation
        const readRedTeamEvidence = vi.fn(() => ({ scheduled: true, recorded: true }));
        const readGrantScope = vi.fn(() => null);
        let liveReads = 0;
        const h = checkRunHarness({ strategy: 'github-merge-queue', liveComments: thread,
          labels: ['ready-to-merge', 'review:accepted'],
          env: { WE_UNDER_TEST: '1', WE_PLATFORM_PREFERENCES_FILE: path,
            WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'false' },
          strategyExtra: { readRedTeamCheck, readRedTeamEvidence, readGrantScope },
          onView: { readLive: () => {
            if (++liveReads === 2 && phase === 'revoked before enqueue') setDeferral(false);
            return { headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted'], reviews: [] };
          } } });
        const prepared = h.s.prestage({ num: 5283 }, HEAD);
        expect(prepared.allowed).toBe(true);
        liveReads = 0; // prestage is preparation, before either admission boundary
        if (phase === 'revoked before admission') setDeferral(false);
        // The caller's old comments and prepared admission cannot authorize the live disposition.
        const result = h.s.enqueue({ num: 5283 }, HEAD, { comments: [], prepared });
        const allowed = phase === 'still valid';
        if (allowed) expect(result).toMatchObject({ enqueued: true });
        else expect(result).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending',
          reason: 'post-accept red team confirmed a break requiring send-back', healthSmell: false });
        const reads = phase === 'revoked before admission' ? 1 : 2;
        expect(readRedTeamCheck).toHaveBeenCalledTimes(reads);
        expect(readRedTeamEvidence).toHaveBeenCalledTimes(reads);
        expect(readGrantScope).toHaveBeenCalledTimes(reads);
        expect(readGrantScope).toHaveBeenLastCalledWith({ repo: LOCAL,
          pr: { number: 5283, headRefOid: HEAD, comments: thread } });
        expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(allowed);
        expect(h.calls.some(call => call.includes('--add-label') || call.includes('--remove-label'))).toBe(false);
        expect(h.state()?.redTeamPending).toBeUndefined();
      } finally { rmSync(root, { recursive: true, force: true }); }
    });

  it('rechecks publication holds when a new round starts after the first live admission read', () => {
    const root = mkdtempSync(join(tmpdir(), 'red-team-late-publication-'));
    try {
      const env = { WE_UNDER_TEST: '1', WE_SHARED_RUNS_DIR: join(root, 'runs') };
      let reads = 0;
      const h = checkRunHarness({ strategy: 'github-merge-queue', env, labels: ['ready-to-merge', 'review:accepted'],
        onView: { readLive: () => {
          if (++reads === 2) recordRedTeamStatus({ repo: LOCAL, pr: 5283, status: 'running',
            loopPayload: { findings: { read: { netBasis: { rev: HEAD } } } } }, {
            env, gh: () => '', log: () => {}, postCheckRun: () => ({ ok: false, reason: 'outage' }),
          });
          return { headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted'] };
        } } });
      expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
      expect(reads).toBe(2);
      expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each(['pending', 'running'])('an older successful check cannot authorize enqueue after all %s publications fail', status => {
    const root = mkdtempSync(join(tmpdir(), 'red-team-publication-enqueue-'));
    try {
      const env = { WE_UNDER_TEST: '1', WE_SHARED_RUNS_DIR: join(root, 'runs') };
      const key = { repo: LOCAL, pr: 5283, head: HEAD, env };
      const input = { repo: LOCAL, pr: 5283, loopPayload: { verdict: { verdict: 'accept' },
        findings: { read: { netBasis: { rev: HEAD } } } } };
      const runs = [], attempts = [], appId = 5037855;
      const clean = [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body:
        `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` }];
      // Seal at finish (#6535, R907): the seat seals its clean result before the one finished check is written.
      const sealFinished = sealKey => publishStoredRedTeamResult({ status: sealKey, sealOnly: true,
        statusDir: redTeamStatusDir(env), listComments: () => clean, postComment: () => { throw Error('never posts'); },
        readSeatRow: () => ({ rev: HEAD, findings: [], foldedVerdict: 'accept', confirmedMissCount: 0, provider: 'p', model: 'm', callId: 'c' }) });
      const options = { env, log: () => {}, sealFinished,
        comments: clean,
        gh: () => JSON.stringify({ headRefOid: HEAD, labels: ['ready-to-merge', 'review:accepted'] }),
        postCheckRun: ({ payload }) => {
          runs.push({ ...payload, id: runs.length + 1, app: { id: appId } });
          return { ok: true };
        } };
      recordRedTeamStatus({ ...input, status: 'finished', result: 'ran' }, options);
      expect(evaluateRedTeamCheckFact({ repo: LOCAL, pr: 5283, headSha: HEAD, appId, checkRuns: runs }).ok).toBe(true);
      expect(readRedTeamPublicationHold(key)).toBeNull();
      const result = recordRedTeamStatus({ ...input, status }, { ...options,
        postCheckRun: ({ payload }) => { attempts.push(payload); return { ok: false, reason: 'checks publication outage' }; } });
      expect(result.published).toBe(false);
      expect(attempts.map(check => check.status)).toEqual(['in_progress', 'in_progress', 'in_progress', 'completed']);
      // GitHub still has the old success; the durable publication hold closes this gap.
      expect(evaluateRedTeamCheckFact({ repo: LOCAL, pr: 5283, headSha: HEAD, appId, checkRuns: runs }).ok).toBe(true);
      const makeDrain = () => checkRunHarness({ strategy: 'github-merge-queue', env, labels: ['ready-to-merge', 'review:accepted'] });
      const first = makeDrain();
      expect(first.s.prestage({ num: 5283 }, HEAD)).toMatchObject({ allowed: false });
      expect(first.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, kind: 'red-team-pending',
        reason: expect.stringContaining('not confirmed published') });
      expect(first.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
      // A fresh drain process must also observe the persisted hold.
      expect(makeDrain().s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(false);
      expect(recordRedTeamStatus({ ...input, status }, options)).toEqual({ published: true });
      expect(readRedTeamPublicationHold(key)).toBeNull();
      expect(makeDrain().s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: true });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('reads live disposition evidence without entering legacy pending waits or syncing labels', () => {
    const readRedTeamEvidence = vi.fn(() => ({ scheduled: true, inFlight: true }));
    const h = checkRunHarness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', 'review:accepted'],
      env: { WE_UNDER_TEST: '1', WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'true' },
      strategyExtra: { readRedTeamEvidence } });
    let result;
    expect(() => { result = h.s.enqueue({ num: 5283 }, HEAD, { comments: [] }); }).not.toThrow();
    expect(readRedTeamEvidence).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ enqueued: true });
    expect(h.state()?.redTeamPending).toBeUndefined();
    expect(h.calls.some(call => call.includes('--add-label') || call.includes('--remove-label'))).toBe(false);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(true);
  });

  it.each(['unknown evidence', 'missing evidence', 'evidence read fails', 'comment read fails', 'incomplete comments'])(
    'check-run fails closed after a passing check: %s', failure => {
      const liveComments = failure === 'comment read fails'
        ? { toJSON: () => { throw new Error('comments unavailable'); } }
        : failure === 'incomplete comments' ? {} : [];
      const h = checkRunHarness({ strategy: 'github-merge-queue', env: { WE_UNDER_TEST: '1' }, liveComments,
        strategyExtra: { readRedTeamEvidence: () => {
          if (failure === 'evidence read fails') throw new Error('unreadable status');
          if (failure === 'missing evidence') return null;
          return failure === 'unknown evidence' ? { ok: false, reason: 'scan-capped' } : {};
        } } });
      expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true,
        kind: 'red-team-pending', reason: expect.stringMatching(/unknown|unreadable/), healthSmell: false });
      expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
      expect(h.state()?.redTeamPending).toBeUndefined();
    });

  it.each(['review:changes', 'review:human', 'review:pending', 'red-team:blocked'])('keeps the send-back label check: %s', label => {
    const readRedTeamEvidence = vi.fn(() => { throw new Error('local evidence must not be read'); });
    const h = checkRunHarness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', label],
      env: { WE_UNDER_TEST: '1' }, strategyExtra: { readRedTeamEvidence } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({
      enqueued: false, deferred: true, kind: 'sent-back', reason: `state is ${label}`,
    });
    expect(readRedTeamEvidence).not.toHaveBeenCalled();
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });
});

describe('drain merge strategy — drain-direct (default) is unchanged', () => {
  it('never enqueues, never skips freshness, makes no gh call, and logs strategy + source once', () => {
    const { s, calls, logs } = harness();
    expect(s.strategy).toBe('drain-direct');
    expect(s.enqueues(null)).toBe(false);
    expect(s.queueOwnsFreshness(null)).toBe(false);
    expect(s.reportDryRun([{ num: 1, repo: null }])).toEqual({ enqueue: [], direct: [] });
    const merged = [];
    expect(s.collectQueueMerged({ merged, landedThisPass: new Set() })).toEqual([]);
    expect(merged).toEqual([]);
    expect(calls).toEqual([]);
    expect(logs.filter((l) => l.includes('merge-delivery policy: strategy=drain-direct (standard)'))).toHaveLength(1);
  });
});

describe('drain merge strategy — github-merge-queue', () => {
  it.each(['head-failed','unknown','missing','invalid','throws','null'])(
    'forwards the fresh same-head admission cause fail-closed (%s)', cause => {
      const root = mkdtempSync(join(tmpdir(),'same-head-boundary-'));
      try {
        writeFileSync(join(root,'preferences.json'),'{}');
        const h = harness({strategy:'github-merge-queue',now:() => 1_800_000_000_000,
          env:{HOME:root,WE_PLATFORM_PREFERENCES_FILE:join(root,'preferences.json')},
          strategyExtra:{cwd:root,cardGroupHold:() => null,readGrantScope:() => null}});
        const sameHeadAdmission = vi.fn(() => {
          if (cause === 'throws') throw new Error('fixture unreadable admission');
          if (cause === 'null') return null;
          return {hold:true,line:'fixture hold',...(cause === 'missing' ? {} : {cause:cause === 'invalid' ? 'HEAD-FAILED' : cause})};
        });
        const result = h.s.enqueue({num:42},HEAD,{comments:[],sameHeadAdmission});
        expect(result).toMatchObject({enqueued:false,kind:'mq-same-head-failed'});
        expect(result.cause).toBe(cause === 'head-failed' ? 'head-failed' : 'unknown');
        expect(sameHeadAdmission).toHaveBeenCalledTimes(1);
        expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
        expect(h.state()).toBeNull();
      } finally { rmSync(root,{recursive:true,force:true}); }
    });
  it('a fresh same-head admission hold records no enqueue success or retry backoff', () => {
    const h = harness({ strategy: 'github-merge-queue' });
    const reason = `mq-same-head-failed: #42 head ${HEAD} — failed_checks`;
    const sameHeadAdmission = vi.fn(() => ({ hold: true, line: reason }));
    expect(h.s.enqueue({ num: 42 }, HEAD, { comments: [], sameHeadAdmission })).toEqual({
      enqueued: false, kind: 'mq-same-head-failed', reason,
    });
    expect(sameHeadAdmission).toHaveBeenCalledTimes(1);
    expect(h.calls.some(c => c.some(arg => typeof arg === 'string' && arg.includes('enqueuePullRequest')))).toBe(false);
    expect(h.state()).toBeNull();
    expect(h.calls.some(c => c.includes('comment') && c.some(arg => typeof arg === 'string' && arg.includes('we-drain-enqueue-clearance')))).toBe(false);
  });
  it.each([true, false])('R212: setting %s controls enqueue with exact operator approval', enabled => {
    const read = vi.spyOn(completeComments, 'readCompletePrComments').mockReturnValue([
      { author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: `<!-- reviewed-sha: ${HEAD} -->\n<!-- cleared-human: operator -->` },
    ]);
    appendDaemonEvent.mockClear();
    try {
      const env = { WE_UNDER_TEST: '1', WE_MERGE_QUEUE_HUMAN_ONLY_APPROVAL_LICENSES_ENQUEUE: String(enabled) };
      const h = harness({ strategy: 'github-merge-queue', changedFiles: ['.github/workflows/ci.yml'],
        labels: ['review:accepted', 'ready-to-merge'], env,
        evidence: { scheduled: false, inFlight: false, recorded: false, loopPayload: { verdict: { verdict: 'accept' } } } });
      if (enabled) {
        expect(h.s.enqueue({ num: 42 }, HEAD, { comments: [] })).toMatchObject({ enqueued: true });
        expect(read).toHaveBeenCalled();
        expect(appendDaemonEvent).not.toHaveBeenCalled();
      } else {
        expect(() => h.s.enqueue({ num: 42 }, HEAD, { comments: [] })).toThrow(/enqueue FAILED/);
        expect(read).not.toHaveBeenCalled();
        expect(appendDaemonEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'needs-you', pr: 42,
          detail: expect.stringMatching(/re-approve.*queue.*disabled/) }), { env });
      }
      expect(h.calls.some(c => c.some(arg => typeof arg === 'string' && arg.includes('mutation(') && arg.includes('enqueuePullRequest')))).toBe(enabled);
      expect(h.logs.join('')).toContain(`approvalLicensesEnqueue=${enabled} (env)`);
    } finally { read.mockRestore(); }
  });

  it('R212: unreadable approval emits needs-you even when event storage fails', async () => {
    const read = vi.spyOn(completeComments, 'readCompletePrComments').mockImplementation(() => { throw Error('unreadable'); });
    appendDaemonEvent.mockClear();
    appendDaemonEvent.mockRejectedValueOnce(Error('storage unavailable'));
    try {
      const h = harness({ strategy: 'github-merge-queue', changedFiles: ['.github/workflows/ci.yml'],
        labels: ['review:accepted', 'ready-to-merge'], env: { WE_UNDER_TEST: '1' },
        evidence: { scheduled: false, inFlight: false, recorded: false, loopPayload: { verdict: { verdict: 'accept' } } } });
      expect(() => h.s.enqueue({ num: 42 }, HEAD, { comments: [] })).toThrow(/enqueue FAILED/);
      expect(appendDaemonEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'needs-you',
        detail: expect.stringMatching(/re-approve.*queue.*unreadable/) }), expect.anything());
      expect(h.calls.some(c => c.some(arg => typeof arg === 'string' && arg.includes('mutation(') && arg.includes('enqueuePullRequest')))).toBe(false);
      await Promise.resolve();
    } finally { read.mockRestore(); }
  });

  it('xym8nt4: a card-group source is deferred as card-grouped and never reaches the enqueue mutation', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue', strategyExtra: {
      cardGroupHold: c => (c.num === 42 ? { kind: 'card-grouped', reason: 'grouped into #9 (lands with it; drain.group)' } : null) } });
    const r = s.enqueue({ num: 42, repo: null }, HEAD, { comments: [] });
    expect(r).toMatchObject({ enqueued: false, deferred: true, kind: 'card-grouped' });
    expect(calls.some(c => c.join(' ').includes('enqueuePullRequest'))).toBe(false);
    expect(calls).toEqual([]);
  });

  it('xym8nt4: the published main-red repair PR is never deferred by a card group (the real default hold)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dms-card-group-'));
    try {
      const statePath = join(dir, 'groups.json');
      writeFileSync(statePath, JSON.stringify({ groups: [{ id: 'g', repo: LOCAL, pr: 77, files: ['backlog/5360-prevention-card.md'], sources: [{ num: 5, headSha: HEAD }] }], failed: {} }));
      const env = { ...process.env, WE_DRAIN_CARD_GROUP_STATE: statePath };
      const repair = { num: 99, repo: null, listedFilesComplete: true, listedFiles: ['backlog/5360-prevention-card.md'] };
      // Main green: held. A cached candidate still carrying an old repair flag is held all the same.
      const held = harness({ strategy: 'github-merge-queue', env });
      expect(held.s.enqueue(repair, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deferred: true, kind: 'card-grouped' });
      expect(held.s.enqueue({ ...repair, redMainFixPr: true }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deferred: true, kind: 'card-grouped' });
      // Main red with #99 the published repair (the drain's live signal): never deferred by the group.
      const fix = harness({ strategy: 'github-merge-queue', env, strategyExtra: { isMainFix: c => c.num === 99 && c.repo == null } });
      expect(fix.s.enqueue(repair, HEAD, { comments: [] })).not.toMatchObject({ kind: 'card-grouped' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('enqueues only the local repo PRs (sibling-repo impl halves stay direct)', () => {
    const { s } = harness({ strategy: 'github-merge-queue' });
    expect(s.enqueues(null)).toBe(true);
    expect(s.enqueues(LOCAL)).toBe(true);
    expect(s.enqueues('web-everything/frontierui')).toBe(false);
    expect(s.queueOwnsFreshness(null)).toBe(true);
  });

  it('stamps the clearance, enqueues pinned to the judged head, records the follow-up, never calls the merge API', () => {
    const { s, calls, state } = harness({ strategy: 'github-merge-queue' });
    const r = s.enqueue({ num: 42, repo: null, item: 'x1', hasManifest: true, headRef: 'lane/a', title: 't' }, HEAD, { comments: [] });
    expect(r).toEqual({ enqueued: true, already: false });
    expect(calls.some((c) => c[1] === 'pr' && c[2] === 'merge')).toBe(false);
    const comment = calls.find((c) => c[1] === 'pr' && c[2] === 'comment');
    expect(comment).toContain(buildClearanceComment(HEAD));
    const gql = calls.find((c) => c.includes('id=PR_NODE'));
    expect(gql).toEqual(expect.arrayContaining(['id=PR_NODE', `sha=${HEAD}`]));
    expect(calls.findIndex((c) => c[2] === 'comment')).toBeGreaterThan(calls.findIndex((c) => c[1] === 'api' && c[2] === 'graphql'));
    expect(state().pending).toEqual([expect.objectContaining({ num: 42, repo: null, headSha: HEAD, item: 'x1' })]);
  });

  it('routes the exact #5169 refusal to conflict repair without a clearance', () => {
    const findings = [];
    const message = 'Pull request has merge conflicts and Pull request not in mergeable state';
    const h = harness({ strategy: 'github-merge-queue', mutation: { errors: [{ type: 'UNPROCESSABLE', message }], data: { enqueuePullRequest: null } }, postConflictFinding: x => findings.push(x) });
    expect(() => h.s.enqueue({ num: 5169 }, HEAD)).toThrow(message);
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(0);
    expect(findings).toEqual([expect.objectContaining({ pr: expect.objectContaining({ number: 5169 }), repo: LOCAL })]);
    expect(h.logs.join('')).toContain(message);
    expect(h.state().enqueueFailures['cwd#5169']).toMatchObject({ error: message, kind: 'conflict' });
  });

  it('does not stamp a success contradicted by live queue membership', () => {
    const h = harness({ strategy: 'github-merge-queue', inQueue: false });
    expect(() => h.s.enqueue({ num: 42 }, HEAD)).toThrow(/unconfirmed/);
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(0);
    expect(h.state().pending).toEqual([]);
  });

  it('dedupes clearance across passes even with stale or unread comments', () => {
    const h = harness({ strategy: 'github-merge-queue' });
    h.s.enqueue({ num: 42 }, HEAD, { comments: [] });
    const next = harness({ strategy: 'github-merge-queue', initial: h.state() });
    next.s.enqueue({ num: 42 }, HEAD, { comments: [] });
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(1);
    expect(next.calls.filter(c => c[2] === 'comment')).toHaveLength(0);
  });

  it('backs off across restarts, surfaces a health smell at the cascade threshold, and resets on a new head', () => {
    const mutation = { errors: [{ message: 'GitHub temporarily unavailable\nretry later' }] };
    const first = harness({ strategy: 'github-merge-queue', mutation, now: () => 0 });
    expect(() => first.s.enqueue({ num: 42 }, HEAD)).toThrow('GitHub temporarily unavailable');
    const wait = harness({ strategy: 'github-merge-queue', mutation, initial: first.state(), now: () => 1 });
    expect(wait.s.enqueue({ num: 42 }, HEAD)).toMatchObject({ enqueued: false, kind: 'enqueue-backoff' });
    expect(wait.calls).toEqual([]);
    const second = harness({ strategy: 'github-merge-queue', mutation, initial: wait.state(), now: () => 60_000 });
    expect(() => second.s.enqueue({ num: 42 }, HEAD)).toThrow();
    expect(second.state().enqueueFailures['cwd#42'].retryAt).toBe(180_000);
    const third = harness({ strategy: 'github-merge-queue', mutation, initial: second.state(), now: () => 180_000 });
    expect(() => third.s.enqueue({ num: 42 }, HEAD)).toThrow();
    expect(third.state().enqueueFailures['cwd#42']).toMatchObject({ count: 3, healthSmell: true, smellSource: 'standard', error: mutation.errors[0].message });
    expect(third.logs.join('')).toContain('enqueueFailureSmellAfter=3, standard');
    const changed = structuredClone(third.state());
    changed.enqueueFailures['cwd#42'].headSha = 'c'.repeat(40);
    const next = harness({ strategy: 'github-merge-queue', mutation, initial: changed, now: () => 180_001 });
    expect(() => next.s.enqueue({ num: 42 }, HEAD)).toThrow();
    expect(next.state().enqueueFailures['cwd#42'].count).toBe(1);
  });

  it('uses a live trusted clearance after a crash before the local stamp record', () => {
    const h = harness({ strategy: 'github-merge-queue', liveComments: stampedBy(DRAIN) });
    h.s.enqueue({ num: 42 }, HEAD, { comments: [] });
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(0);
  });

  it('does not re-stamp a clearance already on the PR for this head', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue', liveComments: stampedBy(DRAIN) });
    s.enqueue({ num: 42, repo: null }, HEAD, { comments: stampedBy(DRAIN) });
    expect(calls.some((c) => c[2] === 'comment')).toBe(false);
  });

  it('an untrusted author planting the marker first does NOT suppress the drain stamp (review F3)', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue' });
    s.enqueue({ num: 42, repo: null }, HEAD, { comments: stampedBy('some-pr-author') });
    expect(calls.some((c) => c[1] === 'pr' && c[2] === 'comment')).toBe(true);
  });

  it('a marker with no author at all, or when the drain identity cannot be read, still gets stamped (fail toward stamping)', () => {
    const noAuthor = harness({ strategy: 'github-merge-queue' });
    noAuthor.s.enqueue({ num: 42, repo: null }, HEAD, { comments: [{ body: buildClearanceComment(HEAD) }] });
    expect(noAuthor.calls.some((c) => c[1] === 'pr' && c[2] === 'comment')).toBe(true);
    const noSelf = harness({ strategy: 'github-merge-queue', selfLogin: null });
    noSelf.s.enqueue({ num: 42, repo: null }, HEAD, { comments: stampedBy(DRAIN) });
    expect(noSelf.calls.some((c) => c[1] === 'pr' && c[2] === 'comment')).toBe(true);
  });

  it('an unread comment list (comments: null) stamps the clearance (review F2)', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue' });
    s.enqueue({ num: 42, repo: null }, HEAD, { comments: null });
    expect(calls.filter((c) => c[1] === 'pr' && c[2] === 'comment')).toHaveLength(1);
  });

  it('looks up the drain identity at most once per pass, and only when a marker for this head exists', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue' });
    s.enqueue({ num: 42, repo: null }, HEAD, { comments: [] });
    expect(calls.some((c) => c[1] === 'api' && c[2] === 'user')).toBe(false);
    s.enqueue({ num: 43, repo: null }, HEAD, { comments: stampedBy(DRAIN) });
    s.enqueue({ num: 44, repo: null }, HEAD, { comments: stampedBy(DRAIN) });
    expect(calls.filter((c) => c[1] === 'api' && c[2] === 'user')).toHaveLength(1);
  });

  it('an enqueue failure throws loudly and never falls back to a direct merge', () => {
    const { s, calls, state } = harness({ strategy: 'github-merge-queue', enqueueFails: true });
    expect(() => s.enqueue({ num: 42, repo: null }, HEAD, { comments: [] })).toThrow(/enqueue FAILED .*NOT merged directly/);
    expect(calls.some((c) => c[1] === 'pr' && c[2] === 'merge')).toBe(false);
    expect(state().pending).toEqual([]);
    expect(calls.filter(c => c[2] === 'comment')).toHaveLength(0);
  });

  it('refuses an unpinned head and a sibling-repo PR', () => {
    const { s } = harness({ strategy: 'github-merge-queue' });
    expect(() => s.enqueue({ num: 1, repo: null }, null)).toThrow(/no pinned head/);
    expect(() => s.enqueue({ num: 1, repo: 'web-everything/frontierui' }, HEAD)).toThrow(/outside github-merge-queue/);
  });

  it('runs the follow-up exactly once per GitHub-merged PR; keeps queued ones; drops closed ones', () => {
    const initial = { pending: [
      { num: 1, repo: null, headSha: HEAD, item: 'x1', hasManifest: true },
      { num: 2, repo: null, headSha: HEAD },
      { num: 3, repo: null, headSha: HEAD },
    ], followedUp: [] };
    const ghView = { 1: MERGED, 2: { state: 'OPEN' }, 3: { state: 'CLOSED' } };
    const h = harness({ strategy: 'github-merge-queue', initial, ghView });
    const merged = [];
    const landed = new Set();
    const done = h.s.collectQueueMerged({ merged, landedThisPass: landed, landedIdsFor: (p) => (p.item ? [p.item] : []) });
    expect(merged).toEqual([expect.objectContaining({ num: 1, mergedBy: 'github-merge-queue' })]);
    expect([...landed]).toEqual(['x1']);
    // the merged PR stays pending until the post-land work is CONFIRMED; the closed one is dropped now
    expect(h.state().pending.map((p) => p.num)).toEqual([1, 2]);
    expect(h.state().followedUp).toEqual([]);
    h.s.confirmQueueFollowUps(done);
    expect(h.state().pending.map((p) => p.num)).toEqual([2]);
    expect(h.state().followedUp).toEqual(['cwd#1']);
    // next pass: nothing new merged → no second follow-up
    const merged2 = [];
    h.s.collectQueueMerged({ merged: merged2, landedThisPass: new Set() });
    expect(merged2).toEqual([]);
  });

  it('retries queue follow-ups interrupted before post-land completion (review F4)', () => {
    const initial = { pending: [{ num: 1, repo: null, headSha: HEAD, item: 'x1' }], followedUp: [] };
    const h = harness({ strategy: 'github-merge-queue', initial, ghView: { 1: MERGED } });
    // pass 1 collects, then the process dies / a post-land step fails → confirm never runs (or runs incomplete)
    const m1 = [];
    const done1 = h.s.collectQueueMerged({ merged: m1, landedThisPass: new Set(), landedIdsFor: (p) => [p.item] });
    expect(m1).toHaveLength(1);
    expect(h.s.confirmQueueFollowUps(done1, { complete: false })).toEqual({ confirmed: 0 });
    expect(h.state().pending.map((p) => p.num)).toEqual([1]);
    expect(h.state().followedUp).toEqual([]);
    // pass 2 (a fresh strategy, as after a restart) runs the follow-up AGAIN, then confirms it
    const h2 = harness({ strategy: 'github-merge-queue', initial: h.state(), ghView: { 1: MERGED } });
    const m2 = [];
    const landed2 = new Set();
    const done2 = h2.s.collectQueueMerged({ merged: m2, landedThisPass: landed2, landedIdsFor: (p) => [p.item] });
    expect(m2).toEqual([expect.objectContaining({ num: 1 })]);
    expect([...landed2]).toEqual(['x1']);
    expect(h2.s.confirmQueueFollowUps(done2, { complete: true })).toEqual({ confirmed: 1 });
    expect(h2.state()).toEqual({ pending: [], followedUp: ['cwd#1'] });
    // pass 3: complete → never run again
    const m3 = [];
    expect(h2.s.collectQueueMerged({ merged: m3, landedThisPass: new Set() })).toEqual([]);
    expect(m3).toEqual([]);
  });

  it('a failed follow-up `gh pr view` keeps the PR pending, retried next pass (review F2)', () => {
    const initial = { pending: [{ num: 1, repo: null }, { num: 2, repo: null }], followedUp: [] };
    const h = harness({ strategy: 'github-merge-queue', initial, ghView: { 2: MERGED }, viewThrows: [1] });
    const merged = [];
    const done = h.s.collectQueueMerged({ merged, landedThisPass: new Set() });
    expect(merged.map((m) => m.num)).toEqual([2]);
    expect(h.state().pending.map((p) => p.num)).toEqual([1, 2]);
    h.s.confirmQueueFollowUps(done);
    expect(h.state().pending.map((p) => p.num)).toEqual([1]);
    expect(h.logs.join('')).toMatch(/cwd#1 queue follow-up read failed .*retried next pass/);
  });

  it('a concurrent enqueue between collect\'s read and write is NOT lost (review F1)', () => {
    const initial = { pending: [{ num: 1, repo: null }], followedUp: [] };
    // another drain process enqueues PR 9 while this pass is mid-way through its `gh pr view` calls
    const h = harness({
      strategy: 'github-merge-queue', initial, ghView: { 1: { state: 'CLOSED' } },
      onView: { 1: () => h.peerEnqueue({ num: 9, repo: null, headSha: HEAD }) },
    });
    h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    expect(h.state().pending.map((p) => p.num)).toEqual([9]);
  });

  it('confirm also re-reads the state, so a concurrent enqueue survives it too (review F1)', () => {
    const initial = { pending: [{ num: 1, repo: null }], followedUp: [] };
    const h = harness({ strategy: 'github-merge-queue', initial, ghView: { 1: MERGED } });
    const done = h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    h.peerEnqueue({ num: 9, repo: null, headSha: HEAD }); // lands during the post-land work
    h.s.confirmQueueFollowUps(done);
    expect(h.state().pending.map((p) => p.num)).toEqual([9]);
    expect(h.state().followedUp).toEqual(['cwd#1']);
  });

  it('an UNREADABLE state file is never overwritten: collect/confirm write nothing and enqueue refuses (review: truncated read)', () => {
    let writes = 0;
    const bad = harness({ strategy: 'github-merge-queue', ghView: { 1: MERGED } });
    // a transient read error / half-written file: readFile throws something that is not ENOENT
    const s = createDrainMergeStrategy({
      isLocalRepo: () => true, localSlug: LOCAL, statePath: '/x/state.json', resolved: policyOf('github-merge-queue'),
      cancelObsoleteRuns: () => {}, batching: { gate: () => ({ admit: true }), observe: () => ({}) },
      log: { write: (l) => bad.logs.push(l) }, exec: (c, a) => { bad.calls.push([c, ...a]); throw new Error('no gh call expected'); },
      // built so the Forge bundle key scan's brace window closes (see bundle-scan-tracked-sources-clean)
      readFile: () => '{' + '"pending": [', writeState: () => { writes++; },
    });
    expect(s.collectQueueMerged({ merged: [], landedThisPass: new Set() })).toEqual([]);
    expect(s.confirmQueueFollowUps([{ num: 1, repo: null }])).toEqual({ confirmed: 0 });
    expect(() => s.enqueue({ num: 1, repo: null }, HEAD, { comments: [] })).toThrow(/unreadable .*refusing to enqueue .*NOT merging directly/);
    expect(writes).toBe(0);
    expect(bad.calls).toEqual([]); // not even the comment stamp or the enqueue went out
    expect(bad.logs.join('')).toMatch(/unreadable/);
  });

  it('a state file that turns UNREADABLE after the enqueue is never overwritten; the PR is recorded on the next pass (review: unreadable second read)', () => {
    const existing = { pending: [{ num: 9, repo: null, headSha: HEAD }], followedUp: [] };
    let stored = existing;
    let broken = false;
    let writes = 0;
    const exec = (cmd, args) => {
      if (args.includes('--slurp')) return JSON.stringify([[policyClear(1)]]);
      if (args[0] === 'pr' && ['comment', 'edit'].includes(args[1])) return '';
    if (args[0] === 'label' && args[1] === 'create') return '';
      if (cmd === 'git') return args[0] === 'diff' ? 'scripts/x.mjs\0' : '';
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ id: 'PR_NODE', headRefOid: HEAD, baseRefName: 'main', labels: ['ready-to-merge'] });
      if (args[0] === 'api' && args[1] === 'graphql') {
      if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: broken, headRefOid: HEAD } } } });
      broken = true; return JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: { id: 'E', position: 1, state: 'QUEUED' } } } }); }
      throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
    };
    const logs = [];
    const s = createDrainMergeStrategy({
      isLocalRepo: () => true, localSlug: LOCAL, statePath: '/x/state.json', resolved: policyOf('github-merge-queue'), exec,
      log: { write: (l) => logs.push(l) },
      readFile: () => { if (broken) return '{"pending": ['; return JSON.stringify(stored); },
      writeState: (_p, st) => { writes++; stored = JSON.parse(JSON.stringify(st)); },
    });
    expect(() => s.enqueue({ num: 1, repo: null }, HEAD, { comments: stampedBy(DRAIN) })).toThrow(/unreadable .*not recorded .*retried next pass/);
    expect(writes).toBe(0);
    expect(stored).toEqual(existing); // the unrelated pending follow-up (#9) survives

    // the file is fixed; the next pass finds the PR already queued and records it, keeping #9
    broken = false;
    const exec2 = (cmd, args) => (args.some(a => a.includes('isInMergeQueue')) ? JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: true, headRefOid: HEAD } } } }) : exec(cmd, args));
    const s2 = createDrainMergeStrategy({
      isLocalRepo: () => true, localSlug: LOCAL, statePath: '/x/state.json', resolved: policyOf('github-merge-queue'), exec: exec2,
      log: { write: (l) => logs.push(l) }, readFile: () => JSON.stringify(stored),
      writeState: (_p, st) => { writes++; stored = JSON.parse(JSON.stringify(st)); },
    });
    expect(s2.enqueue({ num: 1, repo: null }, HEAD, { comments: stampedBy(DRAIN) })).toEqual({ enqueued: true, already: true });
    expect(stored.pending.map((p) => p.num).sort()).toEqual([1, 9]);
  });

  it('a missing file (ENOENT) is a normal empty state; malformed entries are ignored, not fatal', () => {
    expect(readQueueState('/x', () => { const e = new Error('nope'); e.code = 'ENOENT'; throw e; })).toEqual({ pending: [], followedUp: [], exists: false, unreadable: false });
    const s = readQueueState('/x', () => JSON.stringify({ pending: [null, 7, { num: 3 }], followedUp: ['cwd#1', 4, null] }));
    expect(s.pending).toEqual([{ num: 3 }]);
    expect(s.followedUp).toEqual(['cwd#1']);
    expect(readQueueState('/x', () => 'not json').unreadable).toBe(true);
  });

  it('a follow-up that keeps failing is retried a bounded number of passes, then STOPPED loudly but kept (review: unbounded retries)', () => {
    const h = harness({ strategy: 'github-merge-queue', initial: { pending: [{ num: 1, repo: null }], followedUp: [] }, ghView: { 1: MERGED } });
    for (let pass = 1; pass <= FOLLOW_UP_MAX_ATTEMPTS; pass++) {
      const merged = [];
      const done = h.s.collectQueueMerged({ merged, landedThisPass: new Set() });
      expect(merged).toHaveLength(1);
      h.s.confirmQueueFollowUps(done, { complete: false });
      expect(h.state().pending[0].followUpAttempts).toBe(pass);
    }
    const merged = [];
    expect(h.s.collectQueueMerged({ merged, landedThisPass: new Set() })).toEqual([]);
    expect(merged).toEqual([]);
    expect(h.state().pending.map((p) => p.num)).toEqual([1]); // not dropped
    expect(h.logs.join('')).toMatch(/failed 5 passes in a row — STOPPED retrying/);
  });

  it('runs the state read-modify-write under the injected lock, and skips (does not write) when the lock is refused', () => {
    const initial = { pending: [{ num: 1, repo: null }], followedUp: [] };
    let locked = 0;
    const ran = harness({ strategy: 'github-merge-queue', initial, ghView: { 1: { state: 'CLOSED' } }, withLock: (fn) => { locked++; return { ran: true, result: fn() }; } });
    ran.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    expect(locked).toBe(1);
    expect(ran.state().pending).toEqual([]);
    const refused = harness({ strategy: 'github-merge-queue', initial, ghView: { 1: { state: 'CLOSED' } }, withLock: () => ({ ran: false }) });
    refused.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    expect(refused.state()).toEqual(initial); // untouched → retried next pass
    expect(refused.logs.join('')).toMatch(/state lock not acquired/);
  });

  it('a PR already followed up is not followed up again even if it is still pending (crash between steps)', () => {
    const initial = { pending: [{ num: 1, repo: null }], followedUp: ['cwd#1'] };
    const h = harness({ strategy: 'github-merge-queue', initial, ghView: { 1: { state: 'MERGED', mergedAt: 'z' } } });
    const merged = [];
    h.s.collectQueueMerged({ merged, landedThisPass: new Set() });
    expect(merged).toEqual([]);
    expect(h.state().pending).toEqual([]);
  });

  it('dry run lists exactly the PRs it would enqueue and calls no GitHub API', () => {
    const h = harness({ strategy: 'github-merge-queue', dryRun: true });
    const out = h.s.reportDryRun([{ num: 5, repo: null }, { num: 9, repo: 'web-everything/frontierui' }, { num: 7, repo: LOCAL }]);
    expect(out.enqueue.map((c) => c.num)).toEqual([5, 7]);
    expect(out.direct.map((c) => c.num)).toEqual([9]);
    expect(h.calls).toEqual([]);
    expect(h.logs.join('')).toMatch(/would ENQUEUE #5, web-everything\/web-everything#7 — merge API not called/);
    expect(() => h.s.enqueue({ num: 5, repo: null }, HEAD)).toThrow(/dry run/);
  });
});

describe('dry-run strategy override', () => {
  const load = () => resolveMergeDeliveryPolicy({});
  it('is honoured only with --dry-run', () => {
    const env = { [DRY_RUN_STRATEGY_ENV]: 'github-merge-queue' };
    expect(resolveDrainMergePolicy({ dryRun: true, env, load }).policy.strategy).toBe('github-merge-queue');
    const live = resolveDrainMergePolicy({ dryRun: false, env, load });
    expect(live.policy.strategy).toBe('drain-direct');
    expect(live.note).toMatch(/ignored/);
  });
  it('ignores an invalid value', () => {
    const r = resolveDrainMergePolicy({ dryRun: true, env: { [DRY_RUN_STRATEGY_ENV]: 'yolo' }, load });
    expect(r.policy.strategy).toBe('drain-direct');
    expect(r.note).toMatch(/not one of/);
  });
});

describe('tool-layer settings read (hermetic in a test run)', () => {
  it('reads no live settings inside a test run, so the repo strategy cannot leak into a spawned drain', () => {
    expect(readMergeDeliveryToolSettings({ VITEST: 'true' })).toEqual({});
    expect(readMergeDeliveryToolSettings({ WE_UNDER_TEST: '1' })).toEqual({});
  });
  it('an override file replaces the declared files, in or out of a test run; an unreadable one reads as not set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mdts-'));
    try {
      const file = join(dir, 's.json');
      writeFileSync(file, JSON.stringify({ mergeDelivery: { strategy: 'github-merge-queue' } }));
      expect(readMergeDeliveryToolSettings({ [MERGE_DELIVERY_SETTINGS_FILE_ENV]: file })).toEqual({ mergeDelivery: { strategy: 'github-merge-queue' } });
      expect(readMergeDeliveryToolSettings({ VITEST: 'true', [MERGE_DELIVERY_SETTINGS_FILE_ENV]: file }).mergeDelivery.strategy).toBe('github-merge-queue');
      const warned = [];
      expect(readMergeDeliveryToolSettings({ [MERGE_DELIVERY_SETTINGS_FILE_ENV]: join(dir, 'missing.json') }, (m) => warned.push(m))).toEqual({});
      expect(warned).toHaveLength(1);
      expect(warned[0]).toMatch(/unreadable/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('outside a test run with no override, the declared settings files are read (the live path stays wired)', () => {
    expect(readMergeDeliveryToolSettings({})).toHaveProperty('mergeQueue');
  });
  it('feeds resolveDrainMergePolicy: the default load honours the override file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mdts-'));
    try {
      const file = join(dir, 's.json');
      writeFileSync(file, JSON.stringify({ mergeDelivery: { strategy: 'github-merge-queue' } }));
      expect(resolveDrainMergePolicy({ env: { [MERGE_DELIVERY_SETTINGS_FILE_ENV]: file } }).policy.strategy).toBe('github-merge-queue');
      expect(resolveDrainMergePolicy({ env: { VITEST: 'true' } }).policy.strategy).toBe('drain-direct');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('the merge-queue ruleset body matches rulesetSuggestion (docs/agent/merge-queue-switch.md)', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const body = JSON.parse(readFileSync(join(root, 'scripts', 'rulesets', 'main-required-checks.merge-queue.json'), 'utf8'));
  const settings = JSON.parse(readFileSync(join(root, 'scripts', 'settings', 'merge-queue.json'), 'utf8'));
  const want = rulesetSuggestion(settings.mergeDelivery);
  const rule = (type) => body.rules.filter((r) => r.type === type);
  // web-everything/web-everything (`gh api repos/web-everything/web-everything --jq .id`).
  const REPO_ID = 1142650361;

  it('pins every workflow that defines a required check to refs/heads/main (the merge_group YAML comes from the group commit otherwise)', () => {
    expect(rule('workflows')).toHaveLength(1);
    const { parameters } = rule('workflows')[0];
    expect(parameters.do_not_enforce_on_create).toBe(false);
    const pinned = parameters.workflows.map(({ path, ref }) => ({ path, ref }));
    expect(pinned).toEqual(want.requiredWorkflows);
    for (const w of parameters.workflows) {
      expect(w.repository_id).toBe(REPO_ID);
      expect(w).not.toHaveProperty('sha');
    }
  });
  it('requires exactly the suggested checks, each restricted to the GitHub Actions app', () => {
    expect(rule('required_status_checks')).toHaveLength(1);
    const checks = rule('required_status_checks')[0].parameters.required_status_checks;
    expect(checks.map((c) => c.context)).toEqual(want.requiredStatusChecks);
    for (const c of checks) expect(c.integration_id).toBe(want.requiredStatusCheckIntegrationId);
  });
  it('carries the suggested merge_queue parameters', () => {
    expect(rule('merge_queue')).toHaveLength(1);
    const q = want.mergeQueue;
    expect(rule('merge_queue')[0].parameters).toEqual({
      merge_method: q.mergeMethod, max_entries_to_build: q.maxEntriesToBuild, min_entries_to_merge: q.minEntriesToMerge,
      max_entries_to_merge: q.maxEntriesToMerge, min_entries_to_merge_wait_minutes: q.minEntriesToMergeWaitMinutes,
      grouping_strategy: q.groupingStrategy, check_response_timeout_minutes: q.checkResponseTimeoutMinutes,
    });
  });
  it('targets the default branch and has no rule type the suggestion does not account for', () => {
    expect(body.conditions.ref_name.include).toEqual(['~DEFAULT_BRANCH']);
    expect(body.rules.map((r) => r.type).sort()).toEqual(['merge_queue', 'required_status_checks', 'workflows']);
  });

  // The body is "the current ruleset plus additions": everything outside the added rules must equal the saved GET,
  // or the operator's PUT silently drops it (the admin bypass the hand-merges and the rollback rely on, above all).
  const rollback = JSON.parse(readFileSync(join(root, 'scripts', 'rulesets', 'main-required-checks.rollback.json'), 'utf8'));
  const rollbackRule = (type) => rollback.rules.filter((r) => r.type === type);
  it('keeps the current ruleset fields outside the added rules: name, target, enforcement, conditions, admin bypass', () => {
    for (const key of ['name', 'target', 'enforcement', 'conditions', 'bypass_actors']) expect(body[key], key).toEqual(rollback[key]);
    expect(body.bypass_actors).toContainEqual({ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' });
  });
  it('keeps every current required check and its parameters, and adds only merge-gate', () => {
    expect(rollbackRule('required_status_checks')).toHaveLength(1);
    const { required_status_checks: was, ...wasParams } = rollbackRule('required_status_checks')[0].parameters;
    const { required_status_checks: now, ...nowParams } = rule('required_status_checks')[0].parameters;
    expect(nowParams).toEqual(wasParams);
    for (const c of was) expect(now).toContainEqual(c);
    expect(now.filter((c) => !was.some((w) => w.context === c.context)).map((c) => c.context)).toEqual(['merge-gate']);
    expect(rollback.rules.map((r) => r.type)).toEqual(['required_status_checks']);
  });
});

describe('enqueue clearance reader (for merge-gate)', () => {
  const DRAIN = 'web-everything';
  const comments = [{ author: { login: DRAIN, __typename: 'Bot', databaseId: 332649731 }, body: buildClearanceComment(HEAD) }];
  it('covers the head only for a trusted author', () => {
    expect(readEnqueueClearance({ comments, headSha: HEAD, trustedAuthors: [DRAIN] }).coversHead).toBe(true);
    expect(readEnqueueClearance({ comments, headSha: HEAD, trustedAuthors: ['someone-else'] }).coversHead).toBe(false);
  });
  it('fails closed with no trust list, a different head, or no head', () => {
    expect(readEnqueueClearance({ comments, headSha: HEAD }).coversHead).toBe(false);
    expect(readEnqueueClearance({ comments, headSha: 'c'.repeat(40), trustedAuthors: [DRAIN] }).coversHead).toBe(false);
    expect(readEnqueueClearance({ comments, trustedAuthors: [DRAIN] }).coversHead).toBe(false);
  });
  it('dedupe check shares the reader\'s trust rule: only a trusted author\'s marker counts (review F3)', () => {
    const plain = [{ body: buildClearanceComment(HEAD) }];
    expect(hasClearanceFor(comments, HEAD, [DRAIN])).toBe(true);
    expect(hasClearanceFor(comments, HEAD, ['someone-else'])).toBe(false);
    expect(hasClearanceFor(comments, HEAD)).toBe(false); // no trust list → covers nothing
    expect(hasClearanceFor(plain, HEAD, [DRAIN])).toBe(false); // no author → untrusted
    expect(hasClearanceFor([], HEAD, [DRAIN])).toBe(false);
  });
  it('counts a listed name only for the account GitHub names with it', () => {
    const as = (author) => readEnqueueClearance({ comments: [{ author, body: buildClearanceComment(HEAD) }], headSha: HEAD, trustedAuthors: [DRAIN] }).coversHead;
    expect(as({ login: DRAIN })).toBe(false);
    expect(as({ login: DRAIN, __typename: 'User', databaseId: 12345 })).toBe(false);
    const rest = { user: { login: `${DRAIN}[bot]`, type: 'Bot', id: 332649731 }, body: buildClearanceComment(HEAD) };
    expect(readEnqueueClearance({ comments: [rest], headSha: HEAD, trustedAuthors: [DRAIN] }).coversHead).toBe(true);
  });
});

describe('merge-ai-prs hook wiring', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'merge-ai-prs.mjs'), 'utf8');
  it('enqueue returns inside the land lock BEFORE the merge API call', () => {
    const lock = src.slice(src.indexOf('const landLock = withLandWriteLock('), src.indexOf('if (landLock.contended'));
    const enq = lock.indexOf('if (mergeStrategy.enqueues(c.repo)) return enqueueWithSameHeadGuard(c, traceHeadSha,');
    const merge = lock.indexOf('mergePr(');
    expect(enq).toBeGreaterThan(-1);
    expect(merge).toBeGreaterThan(-1);
    expect(enq).toBeLessThan(merge);
  });
  it('a queued PR is never recorded as merged by the cascade', () => {
    const i = src.indexOf("if (mergeStrategy.enqueues(c.repo)) { const cc = remaining.find");
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThan(src.indexOf('merged.push({ num: c.num, repo: c.repo, headSha: c.headSha ?? null }); progressed = true;'));
  });
  it('follow-up collection runs before the post-land steps read `merged`', () => {
    const collect = src.indexOf('mergeStrategy.collectQueueMerged(');
    const followup = src.indexOf('const landedLocalAny = !DRY_RUN && !localWriteRefusal && merged.some(');
    expect(collect).toBeGreaterThan(-1);
    expect(followup).toBeGreaterThan(-1);
    expect(collect).toBeLessThan(followup);
  });
  it('follow-ups are confirmed only AFTER numbering, resolve-on-land and derived regen, and only when none of them failed (review F4)', () => {
    const at = src.indexOf('mergeStrategy.confirmQueueFollowUps(');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeGreaterThan(src.indexOf('regenDerivedOnLand({ exec: execFileSync'));
    expect(at).toBeGreaterThan(src.indexOf('const numLock = withNumberingLock('));
    const line = src.slice(src.lastIndexOf('\n', at), src.indexOf('\n', at));
    const gate = src.slice(src.lastIndexOf('const queueFollowUpsClean', at), at);
    for (const needle of ['localSynced', 'numbered', 'resolveOnLandReport.failed', 'derived.warning', 'derived.failed']) expect(gate).toContain(needle);
    expect(line).toContain('complete: queueFollowUpsClean');
  });
  it('the strategy\'s state read-modify-write rides the SAME land lock the enqueue holds, and REFUSES (never runs unlocked) on contention', () => {
    // withLandWriteLock defaults to running the section UNLOCKED after the wait budget; the opt-out is what makes `ran:false` reachable.
    expect(src).toMatch(/createDrainMergeStrategy\(\{[^}]*withLock: \(fn\) => withLandWriteLock\(fn, \{ runUnlockedOnContention: false \}\)/);
  });
  it('the enqueue\'s own land lock also refuses on contention, and a refused enqueue is skipped, not merged', () => {
    const at = src.indexOf('const landLock = withLandWriteLock(');
    const block = src.slice(at, src.indexOf('if (landLock.contended', at));
    // xym8nt4 — a direct merge also refuses while card grouping may hold (its in-lock group re-check must be serialized).
    expect(block).toContain('(mergeStrategy.enqueues(c.repo) || cardGrouping.mayHold()) ? { runUnlockedOnContention: false } : {}');
    expect(block).toContain('if (landLock.ran === false)');
    expect(src.slice(src.indexOf('if (landLock.ran === false)'), src.indexOf('if (landLock.contended', at))).toMatch(/decision = 'skip'; continue;/);
  });
});


describe('post-accept red-team enqueue barrier (#5283)', () => {
  it.each([['card-only', { scheduled: true, inFlight: false, recorded: false,
    loopPayload: { findings: { read: { netChangedFiles: ['backlog/123-card.md'] } } } }],
    ['not scheduled', { scheduled: false, inFlight: false, recorded: false, loopPayload: { verdict: { verdict: 'accept' } } }]])('%s enqueues without an owed pass', (_name, evidence) => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence, liveComments: [policyClear(5283)] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: true });
  });
  it('a scheduled in-flight pass holds admission and writes pending through the label provider', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      evidence: { scheduled: true, inFlight: true } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ kind: 'red-team-pending' });
    expect(h.calls.some(c => c.includes('--add-label') && c.includes('red-team:pending'))).toBe(true);
  });

  it.each(['speculative running', 'required but not started'])('does not enqueue or stamp while %s', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending' });
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
    expect(h.calls.some(c => c[2] === 'comment')).toBe(false);
  });
  it.each([{ author: { login: 'web-everything', ...gqlAccount('web-everything') } }, { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') } }])('enqueues after a trusted clean result for the live head (%j)', identity => {
    const result = { ...identity, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` };
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], liveComments: [result] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [result] })).toMatchObject({ enqueued: true });
    expect(h.calls.some(c => c.includes('--add-label') && c.includes('red-team:clear'))).toBe(true);
  });
  it.each([false, true])('holds a confirmed break before the gate acts (scheduled=%s)', scheduled => {
    const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
      pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'unresolved security break', category: 'security', impactIfUnfixed: 'broken', confirmedByRecheck: true }],
    }) }];
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      liveComments: thread, evidence: { scheduled, inFlight: false, recorded: true, loopPayload: null } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')) || c[2] === 'comment')).toBe(false);
    expect(h.calls.some(c => c.includes('--add-label') && c.includes('red-team:blocked'))).toBe(true);
    expect(h.calls.some(c => c.includes('--add-label') && c.includes('red-team:clear'))).toBe(false);
  });
  it('reads a complete comment thread larger than 1 MiB', () => {
    const result = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` };
    const bulk = Array.from({ length: 24 }, () => ({ user: { login: 'someone' }, body: 'x'.repeat(50_000) }));
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], liveComments: [result, ...bulk] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [result] })).toMatchObject({ enqueued: true });
    // The clearance dedupe read is the same complete-thread read: it must not defer the stamp either.
    expect(h.logs.join('')).not.toContain('clearance dedupe read failed');
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(1);
  });
  it('enqueues on a REST-shaped carried clean result (carryAcrossRebase)', () => {
    const prior = 'a'.repeat(40);
    const carried = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: [
      `<!-- review-verdict-carried from=${prior} to=${HEAD} patch-id=${'c'.repeat(40)} -->`,
      'Review verdict carried across an identical contribution.',
      `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->`, '### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.'].join('\n') };
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], liveComments: [carried] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [carried] })).toMatchObject({ enqueued: true });
  });
  it.each([true, false])('a round-cap ruling releases admission after status labels are synchronized (statusLabels=%s)', async statusLabels => {
    const { applyRedTeamGate } = await import('../../operations/red-team-gate-apply.mjs');
    const { buildVerdictComment } = await import('../../review-set-label.mjs');
    const { CONFIRMED_BREAKS_DEFAULTS } = await import('../red-team-gate.mjs');
    const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
      pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'known risk', category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true }],
    }) }];
    const labels = ['review:accepted', 'ready-to-merge'];
    const env = { WE_UNDER_TEST: '1', WE_RED_TEAM_STATUS_LABELS: String(statusLabels) };
    const labelProvider = { ensureLabel: vi.fn(), setLabels: vi.fn((_repo, _pr, { add, remove }) => {
      const next = labels.filter(label => !remove.includes(label));
      if (add) next.push(add);
      labels.splice(0, labels.length, ...next);
    }) };
    const gate = await applyRedTeamGate({ repo: LOCAL, pr: 5283 }, {
      readPr: () => ({ headRefOid: HEAD, labels: ['review:human'], comments: thread }),
      readSetting: () => ({ value: CONFIRMED_BREAKS_DEFAULTS }), readRound: () => 5,
      postComment: ({ body }) => thread.push({ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body }),
    });
    expect(gate.outcome).toBe('round-cap');
    const h = harness({ strategy: 'github-merge-queue', labels, liveComments: thread, now: () => 1000, env, labelProvider });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ kind: 'red-team-pending' });
    thread.push({ user: { login: 'chalbert', ...restAccount('chalbert') }, body: buildVerdictComment({
      to: 'clear-human', actor: 'operator', headSha: HEAD, reason: 'accept the documented known risk',
    }) });
    if (statusLabels) {
      // The ruling changes disposition; admission still refuses the live blocked label until the sweep publishes it.
      expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({
        enqueued: false, kind: 'sent-back', reason: 'state is red-team:blocked',
      });
      expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
      expect(syncRedTeamStatusLabels({ repo: LOCAL, pr: 5283, head: HEAD, env,
        live: { headRefOid: HEAD, labels }, comments: thread, provider: labelProvider, standingRuling: null,
      })).toEqual({ add: 'red-team:clear', remove: ['red-team:blocked'] });
      expect(labels).toContain('red-team:clear');
      expect(labels).not.toContain('red-team:blocked');
    }
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: true });
    expect(h.state().redTeamPending['cwd#5283']).toBeUndefined();
  });
  it.each([
    ['carded #5441', ['degraded'], 1, true],
    ['held #5453', ['broken', 'broken'], 5, false],
    ['sent back', ['broken'], 1, false],
    ['mixed #5460', ['degraded', 'broken'], 5, false],
  ].flatMap(row => [true, false].map(statusLabels => [...row, statusLabels])))('follows the real gate disposition: %s (impacts=%j, round=%s, enqueued=%s, statusLabels=%s)', async (_name, impacts, round, enqueued, statusLabels) => {
    const { applyRedTeamGate } = await import('../../operations/red-team-gate-apply.mjs');
    const { CONFIRMED_BREAKS_DEFAULTS } = await import('../red-team-gate.mjs');
    const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
      pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: impacts.map((impact, i) => ({ summary: `break ${i}`, category: 'edge-case', impactIfUnfixed: impact, confirmedByRecheck: true })),
    }) }];
    const applied = await applyRedTeamGate({ repo: LOCAL, pr: 5283 }, {
      readPr: () => ({ headRefOid: HEAD, labels: ['review:human'], comments: thread }),
      readSetting: () => ({ value: CONFIRMED_BREAKS_DEFAULTS }), readRound: () => round,
      readHead: () => HEAD, appendSendBackEvent: () => {},
      sendBack: () => ({ ok: true }), dequeueSentBack: () => {}, fileCard: () => ({ ok: true }),
      postComment: ({ body }) => thread.push({ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body }),
    });
    expect(applied.status).toBe('applied');
    if (round === 5) {
      const { redTeamRulingRow } = await import('../../operations/operator-queue.mjs');
      const row = redTeamRulingRow(LOCAL, { number: 5283, headRefOid: HEAD, labels: ['review:accepted'], comments: thread });
      expect(row.findings.map(f => f.summary)).toEqual(impacts.flatMap((impact, i) => impact === 'broken' ? [`break ${i}`] : []));
    }
    let clock = 1000;
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      liveComments: thread, evidence: { loopPayload: null }, now: () => clock,
      env: { WE_UNDER_TEST: '1', WE_RED_TEAM_STATUS_LABELS: String(statusLabels) } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread }).enqueued).toBe(enqueued);
    if (!enqueued) {
      const reads = h.calls.filter(c => c.includes('--slurp')).length;
      clock += 60_000;
      const retry = h.s.enqueue({ num: 5283 }, HEAD, { comments: thread });
      expect(h.calls.filter(c => c.includes('--slurp'))).toHaveLength(reads);
      if (statusLabels) expect(retry).toMatchObject({ enqueued: false, kind: 'sent-back', reason: 'state is red-team:blocked' });
      else expect(h.logs.join('')).toContain('red-team-pending backoff');
      clock += 240_000;
      const later = h.s.enqueue({ num: 5283 }, HEAD, { comments: thread });
      if (statusLabels) expect(later).toMatchObject({ enqueued: false, kind: 'sent-back', reason: 'state is red-team:blocked' });
      else expect(later).toMatchObject({ enqueued: false, kind: 'red-team-pending', reason: expect.stringContaining('requiring send-back') });
      expect(h.calls.filter(c => c.includes('--slurp'))).toHaveLength(reads + (statusLabels ? 0 : 1));
      expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
    }
  });
  it('keeps an untrusted REST clean marker pending without enqueue or clearance', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      liveComments: [{ user: { login: 'mallory[bot]' }, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` }] });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ kind: 'red-team-pending' });
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')) || c[2] === 'comment')).toBe(false);
  });
  it('backs off complete comment reads across restarts, then retries at 300 seconds', () => {
    let clock = 1_000;
    const options = { strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => clock };
    const first = harness(options);
    first.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    const next = harness({ ...options, initial: first.state() });
    clock += 180_000;
    expect(next.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ kind: 'red-team-pending', healthSmell: false });
    expect(next.calls.filter(c => c.includes('--slurp'))).toHaveLength(0);
    clock += 120_000;
    next.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    expect(next.calls.filter(c => c.includes('--slurp'))).toHaveLength(1);
    expect(next.state().redTeamPending['cwd#5283'].firstPendingAt).toBe(1_000);
    expect(next.logs.join('')).toContain('redTeamPendingBackoffSec=300 (standard)');
  });
  it('a new observed comment wakes the held head before backoff and clears pending on success', () => {
    const options = { strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => 1_000 };
    const first = harness(options);
    first.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    const result = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` };
    const next = harness({ ...options, initial: first.state(), liveComments: [result] });
    expect(next.s.enqueue({ num: 5283 }, HEAD, { comments: [result] })).toMatchObject({ enqueued: true });
    expect(next.state().redTeamPending['cwd#5283']).toBeUndefined();
  });
  it('wakes a missing-result backoff when scheduling evidence says no pass is owed', () => {
    const options = { strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => 1000 };
    const first = harness(options);
    first.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    const next = harness({ ...options, initial: first.state(),
      evidence: { scheduled: false, inFlight: false, recorded: false } });
    expect(next.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: true });
  });
  it('wakes on a new review or edited operator/gate comment within backoff', () => {
    const options = { strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => 1000 };
    const comments = [{ id: 1, body: 'original' }];
    const first = harness(options);
    first.s.enqueue({ num: 5283 }, HEAD, { comments });
    const review = harness({ ...options, initial: first.state(), ghView: { 5283: {
      headRefOid: HEAD, labels: options.labels, reviews: [{ id: 2, submittedAt: '2026-10-17T00:00:00Z' }],
    } } });
    review.s.enqueue({ num: 5283 }, HEAD, { comments });
    expect(review.calls.filter(c => c.includes('--slurp'))).toHaveLength(1);
    const edited = harness({ ...options, initial: first.state() });
    edited.s.enqueue({ num: 5283 }, HEAD, { comments: [{ id: 1, body: 'operator ruling' }] });
    expect(edited.calls.filter(c => c.includes('--slurp'))).toHaveLength(1);
  });
  it('raises a named health smell and HOLDS a never-scheduled pass at the maximum, even during backoff (no merge without a result)', () => {
    let clock = 1_000;
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => clock,
      env: { WE_DRAIN_RED_TEAM_PENDING_BACKOFF_SEC: '7200', WE_DRAIN_RED_TEAM_PENDING_MAX_MIN: '45' } });
    h.s.enqueue({ num: 5283 }, HEAD);
    clock += 45 * 60_000 - 1;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ healthSmell: false });
    clock += 1;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'red-team-pending', healthSmell: true, deadlineHeld: true });
    expect(h.logs.join('')).toContain(`health smell: ${LOCAL}#5283 red-team-pending on ${HEAD}`);
    expect(h.logs.join('')).toContain('redTeamPendingMaxMin=45, env');
    // First read + the deadline recheck despite the 7200s backoff; no third (clearance-stamp) read, since nothing enqueues.
    expect(h.calls.filter(c => c.includes('--slurp'))).toHaveLength(2);
    expect(h.logs.join('')).toContain(`HOLD ${LOCAL}#5283 on ${HEAD}: held: no red-team result on this head after 45 min (no red-team request path)`);
    expect(h.logs.join('')).toContain('redTeam.deadlineAction=requeue-then-hold (standard)');
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
  });
  it.each([5439, 5443])('enqueues accepted #%s when the review scheduler owes no pass', num => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      evidence: { loopPayload: null, inFlight: false, recorded: false } });
    expect(h.s.enqueue({ num }, HEAD)).toMatchObject({ enqueued: true });
  });
  it.each(['inFlight', 'recorded', 'queued'])('continues waiting past the deadline with %s evidence', field => {
    let clock = 1000;
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => clock,
      evidence: { loopPayload: { verdict: { verdict: 'accept' } }, [field]: true, scheduled: true } });
    h.s.enqueue({ num: 5283 }, HEAD);
    clock += 45 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, healthSmell: true });
    expect(h.logs.join('')).not.toContain('red team never scheduled');
  });
  it('requests an overdue missing pass ONCE through the supplied review dispatch path, then holds (never enqueues)', () => {
    let clock = 1000;
    const requests = [], notes = [];
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => clock,
      requestRedTeam: input => { requests.push(input); return { requested: true }; }, publishNeedsYou: item => notes.push(item) });
    h.s.enqueue({ num: 5283 }, HEAD);
    expect(requests).toHaveLength(0);
    clock += 45 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, healthSmell: true, redTeamRequested: true });
    expect(requests).toEqual([expect.objectContaining({ repo: LOCAL, pr: 5283, head: HEAD })]);
    expect(notes).toHaveLength(0); // the re-request gets its own full wait before the operator is asked
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false });
    expect(requests).toHaveLength(1);
    clock += 45 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, deadlineHeld: true });
    expect(requests).toHaveLength(1);
    expect(notes).toEqual([expect.objectContaining({ repo: LOCAL, pr: 5283, head: HEAD, kind: 'red-team-deadline-held',
      reason: expect.stringContaining('still none after one re-request') })]);
    clock += 10 * 60 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(requests).toHaveLength(1);
    expect(notes).toHaveLength(1);
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
  });
  it('a retired enqueueWhenRedTeamNeverScheduled=true no longer releases the hold, and says so', () => {
    let clock = 1000;
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], now: () => clock,
      env: { WE_DRAIN_ENQUEUE_WHEN_RED_TEAM_NEVER_SCHEDULED: 'on' } });
    h.s.enqueue({ num: 5283 }, HEAD);
    clock += 45 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, healthSmell: true, deadlineHeld: true });
    expect(h.logs.join('')).toContain('WE_DRAIN_ENQUEUE_WHEN_RED_TEAM_NEVER_SCHEDULED is retired and ignored');
  });
  it('a new live head resets the pending age and backoff', () => {
    const initial = { pending: [], followedUp: [], redTeamPending: { 'cwd#5283': {
      headSha: 'a'.repeat(40), firstPendingAt: 0, retryAt: 99_000_000, commentCount: 0, reason: 'pending' } } };
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], initial, now: () => 5_000_000 });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ healthSmell: false });
    expect(h.calls.filter(c => c.includes('--slurp'))).toHaveLength(1);
    expect(h.state().redTeamPending['cwd#5283']).toMatchObject({ headSha: HEAD, firstPendingAt: 5_000_000 });
    h.s.confirmQueueFollowUps([{ num: 999, repo: null }]);
    expect(h.state().followedUp).toContain('cwd#999');
    expect(h.state().redTeamPending['cwd#5283'].firstPendingAt).toBe(5_000_000);
  });
  it('keeps enqueue unchanged when no accepted panel owes a red team', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge'], evidence: { loopPayload: null } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: true });
  });
  it.each([[[]], [['review:changes']], [['review:human']], [['review:pending']]])('the follow-up backstop dequeues a queued sent-back PR (%j) once', labels => {
    const h = harness({ strategy: 'github-merge-queue', queued: true, labels, initial: { pending: [{ num: 5283, headSha: HEAD }], followedUp: [] } });
    h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest')))).toHaveLength(1);
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(1);
  });
});


describe('red-team wait deadline never merges without a result (redTeam.deadlineAction)', () => {
  const ACCEPTED = ['review:accepted', 'ready-to-merge'];
  const enqueuedAny = h => h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')));
  const clean = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` };
  // Wiring: both call sites hand the live formal reviews to the settle step. A review-unfinished result older than the
  // unfinished run settles on a trusted same-head accept, unless a formal review came after that accept.
  describe('review-unfinished settle by a same-head accept reads the live formal reviews', () => {
    const T = Date.parse('2026-11-06T14:42:13Z');
    const iso = ms => new Date(ms).toISOString();
    const result = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, createdAt: iso(T),
      body: renderRedTeamComment({ pr: 5283, rev: HEAD, findings: [], provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept' }) };
    const accept = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, createdAt: iso(T + 14 * 60e3),
      body: `Cleared by operator.\n<!-- reviewed-sha: ${HEAD} -->\n<!-- cleared-human: chalbert -->` };
    const unfinished = () => Object.defineProperty({ ok: false, reason: 'review-unfinished' }, 'settleBounds', { enumerable: false, value: {
      unfinishedUndecided: true, unfinishedStartedAt: T + 6 * 60e3, unfinishedActiveAt: T + 16 * 60e3, evaluatedAt: T + 2 * 3600e3,
      completeHeadRead: () => ({ complete: true, blocked: false }) } });
    const commented = { state: 'COMMENTED', submittedAt: iso(T + 20 * 60e3), author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    const make = reviews => harness({ strategy: 'github-merge-queue', labels: ACCEPTED, liveComments: [result, accept], evidence: unfinished(),
      env: { ...process.env, WE_UNDER_TEST: '1', WE_RED_TEAM_STATUS_LABELS: 'false' },
      onView: { readLive: () => ({ headRefOid: HEAD, labels: ACCEPTED, reviews }) } });

    it('prestage: settles with no later review, holds with a later COMMENTED review', () => {
      expect(make([]).s.prestage({ num: 5283 }, HEAD).allowed).toBe(true);
      expect(make([commented]).s.prestage({ num: 5283 }, HEAD).allowed).toBe(false);
    });
    it('admission (enqueue): settles with no later review, holds with a later COMMENTED review', () => {
      const ok = make([]);
      expect(ok.s.enqueue({ num: 5283 }, HEAD, { comments: [result, accept] })).toMatchObject({ enqueued: true });
      const held = make([commented]);
      expect(held.s.enqueue({ num: 5283 }, HEAD, { comments: [result, accept] })).toMatchObject({ enqueued: false });
      expect(enqueuedAny(held)).toBe(false);
    });
  });

  const pastDeadline = (opts = {}) => {
    const clock = { t: 1000 };
    const notes = [];
    const h = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t, publishNeedsYou: item => notes.push(item), ...opts });
    const firstAttempt = h.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    clock.t += 45 * 60_000;
    return { h, clock, notes, firstAttempt };
  };

  it.each(['missing reason', 'wrong head', 'wrong repo', 'unreadable'])('fails closed for queue block with %s', kind => {
    const readRedTeamQueueBlock = key => readQueuePlannerBlock({ ...key, readFile: () => {
      if (kind === 'unreadable') throw new Error('unreadable');
      return JSON.stringify([{ key: `${LOCAL}#5283`, repo: kind === 'wrong repo' ? 'other/repo' : LOCAL,
        pr: 5283, head: kind === 'wrong head' ? 'a'.repeat(40) : HEAD, blocked: 'planner-skip',
        ...(kind === 'missing reason' ? {} : { blockedReason: 'policy hold' }) }]);
    } });
    const { h } = pastDeadline({ strategyExtra: { readRedTeamQueueBlock } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(h.logs.join('')).toContain('no red-team request path');
  });

  it('annotates the hold with a recorded planner reason, still holds, and still reaches the deadline path', () => {
    const reason = 'later verdict or hold supersedes acceptance';
    const readRedTeamQueueBlock = key => readQueuePlannerBlock({ ...key, readFile: () => JSON.stringify([
      { key: `${LOCAL}#5283`, repo: LOCAL, pr: 5283, head: HEAD, blocked: 'planner-skip', blockedReason: reason },
    ]) });
    const h = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, strategyExtra: { readRedTeamQueueBlock } });
    const outcome = h.s.enqueue({ num: 5283 }, HEAD);
    expect(outcome).toMatchObject({ enqueued: false });
    expect(JSON.stringify(outcome)).toContain(reason);
    expect(JSON.stringify(Object.values(h.state()?.redTeamPending ?? {}))).toContain(reason);
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
    // A null reader adds no annotation (negative case).
    const none = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, strategyExtra: { readRedTeamQueueBlock: () => null } });
    expect(JSON.stringify(none.s.enqueue({ num: 5283 }, HEAD))).not.toContain('planner blocked');
    // Past the deadline the operator is still notified exactly once; the block never suppresses escalation.
    const late = pastDeadline({ strategyExtra: { readRedTeamQueueBlock } });
    expect(late.h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(late.notes.length).toBe(1);
  });

  it('deadline passed + no result: held with a clear reason, one operator note for repo/PR/head, no enqueue', () => {
    const { h, clock, notes } = pastDeadline();
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deferred: true, deadlineHeld: true,
      reason: 'held: no red-team result on this head after 45 min (no red-team request path)' });
    expect(notes).toEqual([{ repo: LOCAL, pr: 5283, head: HEAD, kind: 'red-team-deadline-held',
      reason: 'held: no red-team result on this head after 45 min (no red-team request path)', pick: `https://github.com/${LOCAL}/pull/5283` }]);
    expect(h.state().redTeamPending['cwd#5283']).toMatchObject({ headSha: HEAD, firstPendingAt: 1000, deadlineHeldAt: clock.t, notifiedAt: clock.t });
    // Repeated passes and a drain restart keep the hold and publish nothing new.
    for (let i = 0; i < 3; i++) { clock.t += 10 * 60_000; expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true }); }
    const restarted = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t, initial: h.state(), publishNeedsYou: item => notes.push(item) });
    clock.t += 10 * 60_000;
    expect(restarted.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(notes).toHaveLength(1);
    expect(enqueuedAny(h) || enqueuedAny(restarted)).toBe(false);
  });

  it('a failed note publication leaves the hold intact and retries at the next recheck', () => {
    let fail = true;
    const notes = [];
    const { h, clock } = pastDeadline({ publishNeedsYou: item => { if (fail) throw new Error('feed lock busy'); notes.push(item); } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(h.logs.join('')).toContain('red-team deadline note for #5283 not published (feed lock busy) — PR stays held');
    fail = false;
    clock.t += 300_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(notes).toHaveLength(1);
    expect(enqueuedAny(h)).toBe(false);
  });

  it.each(['inFlight', 'queued', 'recorded'])('a %s run past the deadline is held with the note and is not re-requested', field => {
    const requests = [];
    const { h, notes } = pastDeadline({ evidence: { loopPayload: { verdict: { verdict: 'accept' } }, [field]: true, scheduled: true },
      requestRedTeam: input => { requests.push(input); return { requested: true }; } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(requests).toHaveLength(0);
    expect(notes).toHaveLength(1);
  });

  it.each([undefined, 'red-team:pending'])('result arrives after the deadline hold with label %s: sync clears it and enqueues in the same call', status => {
    const { h, clock } = pastDeadline();
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ deadlineHeld: true });
    const after = harness({ strategy: 'github-merge-queue', labels: [...ACCEPTED, ...(status ? [status] : [])], now: () => clock.t + 60_000, initial: h.state(), liveComments: [clean] });
    expect(after.s.enqueue({ num: 5283 }, HEAD, { comments: [clean] })).toMatchObject({ enqueued: true });
    expect(after.state().redTeamPending['cwd#5283']).toBeUndefined();
  });

  it.each(['string', 'object'])('a label-only pending hold survives repeated attempts and restart (%s labels)', shape => {
    const labels = [...ACCEPTED, 'red-team:pending'].map(name => shape === 'object' ? { name } : name);
    const thread = [];
    const labelProvider = { ensureLabel: vi.fn(), setLabels: vi.fn((_repo, _pr, { add, remove }) => {
      const next = labels.filter(label => !remove.includes(typeof label === 'string' ? label : label.name));
      if (add) next.push(shape === 'object' ? { name: add } : add);
      labels.splice(0, labels.length, ...next);
    }) };
    const opts = { strategy: 'github-merge-queue', labels, liveComments: thread, labelProvider,
      env: { WE_UNDER_TEST: '1' }, evidence: { scheduled: false, inFlight: false, queued: false, recorded: false } };
    const h = harness(opts);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    }
    const restarted = harness({ ...opts, initial: h.state() });
    expect(restarted.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(labels.map(label => typeof label === 'string' ? label : label.name)).toContain('red-team:pending');
    expect(labelProvider.setLabels).not.toHaveBeenCalled();
    expect(enqueuedAny(h) || enqueuedAny(restarted)).toBe(false);
    thread.push(clean);
    expect(restarted.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: true });
    expect(labelProvider.setLabels).toHaveBeenCalledWith(LOCAL, 5283, { add: 'red-team:clear', remove: ['red-team:pending'] });
  });

  it('the runner label sweep never removes a label-only red-team:pending hold, so the next enqueue still refuses', () => {
    const labels = [...ACCEPTED, 'red-team:pending'];
    const published = [];
    const labelProvider = { ensureLabel: vi.fn(), setLabels: vi.fn((_repo, _pr, spec) => {
      published.push(spec);
      const next = labels.filter(label => !(spec.remove ?? []).includes(label));
      if (spec.add) next.push(spec.add);
      labels.splice(0, labels.length, ...next);
    }) };
    const evidence = { scheduled: false, inFlight: false, queued: false, recorded: false };
    const live = vi.fn(() => ({ state: 'OPEN', headRefOid: HEAD, labels: labels.map(name => ({ name })), comments: [] }));
    const readStatusEvidence = vi.fn(() => evidence);
    // The REAL sweep, with injected IO only: unchanged head, no result comment, nothing scheduled/in flight/queued/recorded.
    const results = sweepAdvisoryLabels({
      repo: LOCAL, provider: { ...labelProvider, currentRepo: () => LOCAL, readComments: () => [], postComment: vi.fn() },
      listPrs: () => [{ number: 5283, headRefOid: HEAD, labels: labels.map(name => ({ name })) }],
      readPr: live, readStatusEvidence, listUnpublishedStatuses: () => [], log: () => {},
    });
    expect(live).toHaveBeenCalledWith({ repo: LOCAL, number: 5283 });
    expect(readStatusEvidence).toHaveBeenCalledWith({ repo: LOCAL, pr: 5283, head: HEAD });
    expect(results.some(entry => entry.skipped || entry.error)).toBe(false);
    expect(published.some(spec => (spec.remove ?? []).includes('red-team:pending'))).toBe(false);
    expect(results.some(entry => (entry.remove ?? []).includes('red-team:pending'))).toBe(false);
    expect(labels).toContain('red-team:pending');
    const h = harness({ strategy: 'github-merge-queue', labels, liveComments: [], labelProvider,
      env: { WE_UNDER_TEST: '1' }, evidence });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(enqueuedAny(h)).toBe(false);
  });

  it('a failed pending-to-clear sync holds admission, then retries successfully', () => {
    let fail = true;
    const labels = [...ACCEPTED, { name: 'red-team:pending' }];
    const labelProvider = { ensureLabel: vi.fn(), setLabels: vi.fn((_repo, _pr, { add, remove }) => {
      if (fail) throw new Error('label write failed');
      const next = labels.filter(label => !remove.includes(typeof label === 'string' ? label : label.name));
      if (add) next.push({ name: add });
      labels.splice(0, labels.length, ...next);
    }) };
    const h = harness({ strategy: 'github-merge-queue', labels,
      liveComments: [clean], labelProvider });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [clean] })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(enqueuedAny(h)).toBe(false);
    fail = false;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [clean] })).toMatchObject({ enqueued: true });
    expect(labelProvider.setLabels).toHaveBeenCalledWith(LOCAL, 5283, { add: 'red-team:clear', remove: ['red-team:pending'] });
  });

  it('a successful pending-to-clear write with a stale live read still holds admission', () => {
    const labelProvider = { ensureLabel: vi.fn(), setLabels: vi.fn() };
    const h = harness({ strategy: 'github-merge-queue', labels: [...ACCEPTED, { name: 'red-team:pending' }],
      liveComments: [clean], labelProvider });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [clean] })).toMatchObject({
      enqueued: false, kind: 'red-team-pending', reason: 'state is red-team:pending',
    });
    expect(labelProvider.setLabels).toHaveBeenCalledWith(LOCAL, 5283, { add: 'red-team:clear', remove: ['red-team:pending'] });
    expect(enqueuedAny(h)).toBe(false);
  });

  it.each(['WE_RED_TEAM_STATUS_LABELS', 'WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE'])('%s off retains a live pending hold even with a result', key => {
    const h = harness({ strategy: 'github-merge-queue', labels: [...ACCEPTED, 'red-team:pending'],
      liveComments: [clean], env: { WE_UNDER_TEST: '1', [key]: 'false' } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [clean] })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(enqueuedAny(h)).toBe(false);
  });

  it('a result for a DIFFERENT head never releases the hold', () => {
    const { h, clock } = pastDeadline();
    h.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    const other = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: `<!-- we:red-team-advisory pr=5283 rev=${'d'.repeat(40)} -->\n### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.` };
    const after = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t + 60_000, initial: h.state(), liveComments: [other] });
    expect(after.s.enqueue({ num: 5283 }, HEAD, { comments: [other] })).toMatchObject({ enqueued: false, deadlineHeld: true });
  });

  it('a proven-identical carry of a result arriving after the hold merges', () => {
    const { h, clock } = pastDeadline();
    h.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    const prior = 'a'.repeat(40);
    const carried = { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: [
      `<!-- review-verdict-carried from=${prior} to=${HEAD} patch-id=${'c'.repeat(40)} -->`,
      'Review verdict carried across an identical contribution.',
      `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->`, '### Post-accept red team — no break found\nAdvisory only: test fixture · recorded verdict \`accept\`.\nThe red team tried to break this change and reported nothing.'].join('\n') };
    const after = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t + 60_000, initial: h.state(), liveComments: [carried] });
    expect(after.s.enqueue({ num: 5283 }, HEAD, { comments: [carried] })).toMatchObject({ enqueued: true });
  });

  it('a card-only diff (red team off for that class) is unaffected even with an old pending record past the deadline', () => {
    const initial = { pending: [], followedUp: [], redTeamPending: { 'cwd#5283': { headSha: HEAD, firstPendingAt: 0, retryAt: 0, commentCount: 0,
      reason: 'post-accept red team has no recorded result on the live head', deadlineHeldAt: 1, notifiedAt: 1 } } };
    const notes = [];
    const h = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, initial, now: () => 10 * 60 * 60_000, publishNeedsYou: item => notes.push(item),
      evidence: { scheduled: true, inFlight: false, recorded: false, loopPayload: { findings: { read: { netChangedFiles: ['backlog/123-card.md'] } } } }, liveComments: [policyClear(5283)] });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: true });
    expect(notes).toHaveLength(0);
  });

  it('deadlineAction=hold publishes the note without re-requesting', () => {
    const requests = [];
    const { h, notes } = pastDeadline({ env: { WE_RED_TEAM_DEADLINE_ACTION: 'hold' }, requestRedTeam: input => { requests.push(input); return { requested: true }; } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true, reason: expect.stringContaining('redTeam.deadlineAction=hold') });
    expect(requests).toHaveLength(0);
    expect(notes).toHaveLength(1);
    expect(h.logs.join('')).toContain('redTeam.deadlineAction=hold (env)');
  });

  it.each([
    ['a settings-file value', { redTeamDeadline: undefined, env: {} }, { file: { redTeam: { deadlineAction: 'merge-without-result' } } }],
    ['a platform value', { env: {} }, { platform: { deadlineAction: 'merge-without-result' } }],
    ['env without a named operator', { env: { WE_RED_TEAM_DEADLINE_ACTION: 'merge-without-result' } }, null],
  ])('%s can never restore merge-without-result', async (_name, opts, layer) => {
    const { resolveRedTeamDeadlineAction } = await import('../red-team-gate.mjs');
    const redTeamDeadline = layer ? resolveRedTeamDeadlineAction({ ...layer, env: opts.env }) : undefined;
    if (layer) expect(redTeamDeadline.invalid.join(' ')).toContain('merge-without-result');
    const { h, notes } = pastDeadline({ ...opts, ...(redTeamDeadline ? { redTeamDeadline } : {}) });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(notes).toHaveLength(1);
    expect(enqueuedAny(h)).toBe(false);
  });

  it.each([undefined, 'red-team:pending'])('only the explicit operator env override enqueues without a result with label %s, logged with who and the source', status => {
    const { h, notes } = pastDeadline({ labels: [...ACCEPTED, ...(status ? [status] : [])], env: { WE_RED_TEAM_DEADLINE_ACTION: 'merge-without-result', WE_RED_TEAM_DEADLINE_OVERRIDE_BY: 'chalbert' } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: true });
    expect(h.logs.join('')).toContain(`OPERATOR OVERRIDE: enqueuing ${LOCAL}#5283 on ${HEAD} with NO red-team result after 45 min (redTeam.deadlineAction=merge-without-result, env, by chalbert)`);
    expect(notes).toHaveLength(0);
  });

  const OVERRIDE_ENV = { WE_RED_TEAM_DEADLINE_ACTION: 'merge-without-result', WE_RED_TEAM_DEADLINE_OVERRIDE_BY: 'chalbert' };
  it.each(['red-team:pending', 'red-team:blocked'])('deadline override waives only pending on the fresh read: %s', status => {
    // pastDeadline makes one held attempt, then the overdue attempt reads live state twice.
    const readLive = vi.fn().mockReturnValueOnce({ headRefOid: HEAD, labels: ACCEPTED })
      .mockReturnValueOnce({ headRefOid: HEAD, labels: ACCEPTED })
      .mockReturnValue({ headRefOid: HEAD, labels: [...ACCEPTED, status] });
    const { h } = pastDeadline({ env: OVERRIDE_ENV, onView: { readLive } });
    expect(h.s.enqueue({ num: 5283 }, HEAD).enqueued).toBe(status === 'red-team:pending');
    expect(readLive).toHaveBeenCalledTimes(3);
    expect(enqueuedAny(h)).toBe(status === 'red-team:pending');
  });
  // Admission gates must cover every fall-through path and every live red-team label state.
  const admissionCases = ['clear', 'pending', 'deadline-hold', 'override', 'ruling'].flatMap(path =>
    [null, 'red-team:pending', 'red-team:blocked', 'red-team:clear'].map(status => ({ path, status })));
  it.each(admissionCases)('admission path=$path with live label=$status', ({ path, status }) => {
    const result = path === 'clear' || path === 'ruling';
    const comments = result ? [clean] : [];
    if (path === 'ruling') {
      comments[0] = { ...clean, body: `<!-- we:red-team-advisory pr=5283 rev=${HEAD} -->\n1. [**confirmed**] (edge-case, broken) \`scripts/x.mjs:1\` — break\nAdvisory only: test fixture · recorded verdict \`changes\`.` };
      comments.push({ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') },
        body: `<!-- we:red-team-gate pr=5283 rev=${HEAD} outcome=card-queued -->\n- 1 finding(s) filed as a follow-up card (#1).` });
    }
    const overdue = path === 'deadline-hold' || path === 'override';
    const h = harness({ strategy: 'github-merge-queue', labels: [...ACCEPTED, ...(status ? [status] : [])],
      env: { WE_UNDER_TEST: '1', ...(path === 'override' ? OVERRIDE_ENV : {}) }, now: () => 45 * 60_000,
      liveComments: comments, initial: { pending: [], followedUp: [], redTeamPending: { 'cwd#5283': {
        headSha: HEAD, firstPendingAt: overdue ? 0 : 44 * 60_000, retryAt: 0, checkedAt: 0,
        reason: 'post-accept red team has no recorded result on the live head',
      } } } });
    const allowed = status !== 'red-team:blocked' && (result || path === 'override');
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments }).enqueued).toBe(allowed);
    expect(enqueuedAny(h)).toBe(allowed);
    if (allowed) expect(h.state().redTeamPending['cwd#5283']).toBeUndefined();
  });
  it.each(['inFlight', 'queued', 'recorded'])('the operator override never waives a %s run (held, never enqueued)', field => {
    const { h, clock } = pastDeadline({ labels: [...ACCEPTED, 'red-team:pending'], env: OVERRIDE_ENV,
      evidence: { loopPayload: { verdict: { verdict: 'accept' } }, [field]: true, scheduled: true } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    clock.t += 10 * 60 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(enqueuedAny(h)).toBe(false);
    expect(h.logs.join('')).not.toContain('OPERATOR OVERRIDE');
  });

  it.each(['scan-capped', 'review-unfinished', 'run-start-missing'])('%s run evidence past the deadline never re-requests or takes the operator override', reason => {
    const requests = [];
    const { h, clock, notes } = pastDeadline({ labels: [...ACCEPTED, 'red-team:pending'], env: OVERRIDE_ENV,
      evidence: { ok: false, reason }, requestRedTeam: input => { requests.push(input); return { requested: true }; } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true,
      reason: expect.stringContaining(`run evidence unknown (${reason})`) });
    clock.t += 10 * 60 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(requests).toHaveLength(0);
    expect(notes).toHaveLength(1);
    expect(enqueuedAny(h)).toBe(false);
    expect(h.logs.join('')).not.toContain('OPERATOR OVERRIDE');
  });

  it('capped run evidence with a confirmed break keeps send-back routing ahead of the deadline path', async () => {
    const { renderRedTeamComment } = await import('../../operations/review-extra-seats.mjs');
    const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
      pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'unresolved security break', category: 'security', impactIfUnfixed: 'broken', confirmedByRecheck: true }],
    }) }];
    const requests = [];
    const { h, firstAttempt } = pastDeadline({ labels: [...ACCEPTED, 'red-team:pending'],
      env: { ...OVERRIDE_ENV, WE_UNDER_TEST: '1', WE_RED_TEAM_STATUS_LABELS: 'false' }, liveComments: thread,
      evidence: { ok: false, reason: 'scan-capped' }, requestRedTeam: input => { requests.push(input); return { requested: true }; } });
    expect(firstAttempt).toMatchObject({ enqueued: false, reason: expect.stringContaining('requiring send-back') });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: false,
      reason: expect.stringContaining('requiring send-back') });
    expect(requests).toHaveLength(0);
    expect(enqueuedAny(h)).toBe(false);
    expect(h.logs.join('')).not.toContain('OPERATOR OVERRIDE');
  });

  it.each([true, false])('the operator override never waives a confirmed break, even with no run evidence (statusLabels=%s)', async statusLabels => {
    const { renderRedTeamComment } = await import('../../operations/review-extra-seats.mjs');
    const thread = [{ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
      pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'unresolved security break', category: 'security', impactIfUnfixed: 'broken', confirmedByRecheck: true }],
    }) }];
    // No in-flight, queued or recorded run: only the break's own send-back routing stands between it and the override.
    const { h, clock, firstAttempt } = pastDeadline({ labels: [...ACCEPTED, 'red-team:pending'],
      env: { ...OVERRIDE_ENV, WE_UNDER_TEST: '1', WE_RED_TEAM_STATUS_LABELS: String(statusLabels) }, liveComments: thread,
      evidence: { loopPayload: { verdict: { verdict: 'accept' } }, scheduled: true, inFlight: false, queued: false, recorded: false } });
    expect(firstAttempt).toMatchObject({ enqueued: false, kind: 'red-team-pending',
      reason: expect.stringContaining('requiring send-back') });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject(statusLabels
      ? { enqueued: false, kind: 'sent-back', reason: 'state is red-team:blocked' }
      : { enqueued: false, kind: 'red-team-pending', reason: expect.stringContaining('requiring send-back') });
    clock.t += 10 * 60 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: thread })).toMatchObject({ enqueued: false });
    expect(enqueuedAny(h)).toBe(false);
    expect(h.logs.join('')).not.toContain('OPERATOR OVERRIDE');
  });

  it.each([
    ['returns requested:false', () => ({ requested: false })],
    ['throws', () => { throw new Error('dispatch unavailable'); }],
  ])('a re-request hook that %s is tried ONCE for the head, then the PR holds with one note (never re-called)', (_name, hook) => {
    let attempts = 0;
    const requestRedTeam = input => { attempts++; return hook(input); };
    const { h, clock, notes } = pastDeadline({ requestRedTeam });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true,
      reason: expect.stringContaining('the one re-request was not accepted') });
    expect(attempts).toBe(1);
    // Every backoff recheck (and a drain restart) keeps the hold without calling the hook again.
    for (let i = 0; i < 3; i++) { clock.t += 301_000; expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true }); }
    const restarted = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t, initial: h.state(), requestRedTeam, publishNeedsYou: item => notes.push(item) });
    clock.t += 301_000;
    expect(restarted.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(attempts).toBe(1);
    expect(notes).toHaveLength(1);
    expect(enqueuedAny(h) || enqueuedAny(restarted)).toBe(false);
  });

  it('the re-request attempt is saved BEFORE the hook runs: a crash inside the hook never re-requests the head', () => {
    let attempts = 0, h, atHookTime;
    // The drain dies inside the hook: only what was on disk when the hook started survives.
    const crash = () => { attempts++; atHookTime ??= structuredClone(h.state()); throw new Error('drain process killed'); };
    const started = pastDeadline({ requestRedTeam: crash });
    h = started.h;
    const { clock, notes } = started;
    h.s.enqueue({ num: 5283 }, HEAD, { comments: [] });
    expect(atHookTime.redTeamPending['cwd#5283']).toMatchObject({ headSha: HEAD, requestAttemptedAt: clock.t });
    const restarted = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t + 301_000, initial: atHookTime,
      requestRedTeam: crash, publishNeedsYou: item => notes.push(item) });
    expect(restarted.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(attempts).toBe(1);
  });

  it('a refused attempt is per head: a NEW live head gets its own one re-request', () => {
    const requests = [];
    const NEXT = 'f'.repeat(40);
    const { h, clock } = pastDeadline({ requestRedTeam: input => { requests.push(input.head); return { requested: false }; } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ deadlineHeld: true });
    const moved = harness({ strategy: 'github-merge-queue', labels: ACCEPTED, now: () => clock.t, initial: h.state(),
      ghView: { 5283: { state: 'OPEN', headRefOid: NEXT, labels: ACCEPTED, id: 'PR_NODE' } },
      requestRedTeam: input => { requests.push(input.head); return { requested: false }; }, publishNeedsYou: () => {} });
    expect(moved.s.enqueue({ num: 5283 }, NEXT, { comments: [] })).toMatchObject({ healthSmell: false });
    expect(moved.state().redTeamPending['cwd#5283'].requestAttemptedAt).toBeUndefined();
    clock.t += 45 * 60_000;
    expect(moved.s.enqueue({ num: 5283 }, NEXT, { comments: [] })).toMatchObject({ deadlineHeld: true,
      reason: expect.stringContaining('the one re-request was not accepted') });
    expect(requests).toEqual([HEAD, NEXT]);
  });

  it('suppresses the real needs-you feed when only process.env marks the test run', () => {
    expect(isUnderTest(process.env)).toBe(true);
    publishAttention.mockClear();
    // An injected env WITHOUT test markers and no injected publisher: process.env alone must keep the real feed unwritten.
    const { h } = pastDeadline({ env: {}, publishNeedsYou: undefined });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
    expect(publishAttention).not.toHaveBeenCalled();
  });

  it('outside a test run the default publisher IS the real needs-you feed (positive control for the guard above)', () => {
    vi.stubEnv('VITEST', '');
    vi.stubEnv('WE_UNDER_TEST', '');
    try {
      publishAttention.mockClear();
      const { h } = pastDeadline({ env: {}, publishNeedsYou: undefined });
      expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({ enqueued: false, deadlineHeld: true });
      expect(publishAttention).toHaveBeenCalledTimes(1);
      expect(publishAttention).toHaveBeenCalledWith(expect.objectContaining({ pr: 5283, head: HEAD, kind: 'red-team-deadline-held' }));
    } finally { vi.unstubAllEnvs(); }
  });
});

describe('redTeam.deadlineAction resolver: an invalid higher layer preserves the lower layer and its provenance', () => {
  it.each([
    ['file merge-without-result over platform hold', { platform: { deadlineAction: 'hold' }, file: { redTeam: { deadlineAction: 'merge-without-result' } } }, 'platform', 'tool.deadlineAction'],
    ['env merge-without-result (no operator) over file hold', { file: { redTeam: { deadlineAction: 'hold' } }, env: { WE_RED_TEAM_DEADLINE_ACTION: 'merge-without-result' } }, 'tool', 'env.deadlineAction'],
    ['env typo over file hold', { file: { redTeam: { deadlineAction: 'hold' } }, env: { WE_RED_TEAM_DEADLINE_ACTION: 'hodl' } }, 'tool', 'env.deadlineAction'],
    ['platform merge-without-result over nothing keeps the standard', { platform: { deadlineAction: 'merge-without-result' } }, 'standard', 'platform.deadlineAction'],
    ['env merge-without-result with a blank operator over platform hold', { platform: { deadlineAction: 'hold' }, env: { WE_RED_TEAM_DEADLINE_ACTION: 'merge-without-result', WE_RED_TEAM_DEADLINE_OVERRIDE_BY: '  ' } }, 'platform', 'env.deadlineAction'],
  ])('%s', async (_name, layers, source, rejected) => {
    const { resolveRedTeamDeadlineAction } = await import('../red-team-gate.mjs');
    const r = resolveRedTeamDeadlineAction(layers);
    expect(r.value.deadlineAction).toBe(source === 'standard' ? 'requeue-then-hold' : 'hold');
    expect(r.sources.deadlineAction).toBe(source);
    expect(r.invalid.join(' ')).toContain(rejected);
    expect(r.operatorOverride).toBeNull();
  });
});

describe('queue safeguard overrides and untracked queue entries', () => {
  it.each(['red-team:blocked', 'red-team:pending'])('defers when the second live read adds %s after readThreadPages', status => {
    let h;
    const readLive = vi.fn(() => {
      if (readLive.mock.calls.length === 1) return { headRefOid: HEAD, labels: ['ready-to-merge'] };
      expect(h.calls.some(call => call.includes('--slurp'))).toBe(true);
      return { headRefOid: HEAD, labels: ['ready-to-merge', { name: status }] };
    });
    h = harness({ strategy: 'github-merge-queue', queued: true, env: { WE_UNDER_TEST: '1' }, onView: { readLive } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({
      enqueued: false, deferred: true, kind: 'red-team-pending', reason: `state is ${status}`,
    });
    expect(readLive).toHaveBeenCalledTimes(2);
    expect(h.calls.filter(call => call.some(arg => String(arg).includes('dequeuePullRequest')))).toHaveLength(status === 'red-team:blocked' ? 1 : 0);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it.each([
    ['changes head', { headRefOid: 'f'.repeat(40), labels: ['ready-to-merge'] }],
    ['has unreadable labels', { headRefOid: HEAD, labels: null }],
    ['has no state', null],
  ])('defers with live-state-unreadable when the fresh read %s', (_name, fresh) => {
    const readLive = vi.fn().mockReturnValueOnce({ headRefOid: HEAD, labels: ['ready-to-merge'] }).mockReturnValue(fresh);
    const h = harness({ strategy: 'github-merge-queue', env: { WE_UNDER_TEST: '1' }, onView: { readLive } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'live-state-unreadable' });
    expect(readLive).toHaveBeenCalledTimes(2);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it('dequeues a newly sent-back PR on the final live read', () => {
    const readLive = vi.fn().mockReturnValueOnce({ headRefOid: HEAD, labels: ['ready-to-merge'] })
      .mockReturnValue({ headRefOid: HEAD, labels: ['ready-to-merge', 'review:changes'] });
    const h = harness({ strategy: 'github-merge-queue', queued: true, env: { WE_UNDER_TEST: '1' }, onView: { readLive } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'sent-back' });
    expect(h.calls.filter(call => call.some(arg => String(arg).includes('dequeuePullRequest')))).toHaveLength(1);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it('defers with live-state-unreadable when the final read throws', () => {
    const readLive = vi.fn().mockReturnValueOnce({ headRefOid: HEAD, labels: ['ready-to-merge'] })
      .mockImplementation(() => { throw new Error('gh: HTTP 502'); });
    const h = harness({ strategy: 'github-merge-queue', env: { WE_UNDER_TEST: '1' }, onView: { readLive } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: false, deferred: true, kind: 'live-state-unreadable' });
    expect(readLive).toHaveBeenCalledTimes(2);
    expect(h.calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });

  it('a live pending label preserves overdue re-request, health reporting, and later notification', () => {
    const labels = ['review:accepted', 'ready-to-merge', 'red-team:pending'];
    let clock = 45 * 60_000;
    const requestRedTeam = vi.fn(() => ({ requested: true }));
    const publishNeedsYou = vi.fn();
    const h = harness({ strategy: 'github-merge-queue', labels, now: () => clock,
      requestRedTeam, publishNeedsYou, env: { WE_UNDER_TEST: '1' },
      initial: { pending: [], followedUp: [], redTeamPending: { 'cwd#5283': {
        headSha: HEAD, firstPendingAt: 0, retryAt: 0, checkedAt: 0,
        reason: 'post-accept red team has no recorded result on the live head',
      } } } });
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({
      enqueued: false, kind: 'red-team-pending', healthSmell: true, redTeamRequested: true,
    });
    expect(requestRedTeam).toHaveBeenCalledTimes(1);
    expect(requestRedTeam).toHaveBeenCalledWith(expect.objectContaining({ pr: 5283, head: HEAD }));
    expect(h.logs.join('')).toContain('health smell');
    clock += 45 * 60_000;
    expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] })).toMatchObject({
      enqueued: false, kind: 'red-team-pending', deadlineHeld: true,
    });
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(false);
  });
  it.each(['red-team:blocked', 'red-team:pending'])('queue sweeps deliberately handle %s', status => {
    const labels = ['ready-to-merge', status];
    const h = harness({ strategy: 'github-merge-queue', queued: true, labels, liveComments: [policyClear(5283)],
      initial: { pending: [{ num: 5283, headSha: HEAD }], followedUp: [] } });
    h.s.dequeueSendBacks([{ number: 5283, labels }]);
    h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest'))))
      .toHaveLength(status === 'red-team:blocked' ? 1 : 0);
  });
  it.each([undefined, 'true', 'false'])('live hold labels block admission with wait env=%s', setting => {
    const env = { WE_UNDER_TEST: '1', ...(setting === undefined ? {} : { WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: setting }) };
    for (const status of ['red-team:blocked', 'red-team:pending', 'red-team:clear']) {
      const h = harness({ strategy: 'github-merge-queue', labels: ['ready-to-merge', status], env,
        evidence: { loopPayload: null, scheduled: false }, liveComments: status === 'red-team:clear' ? [policyClear(5283)] : [] });
      expect(h.s.prestage({ num: 5283 }, HEAD).allowed).toBe(status === 'red-team:clear');
      expect(h.s.enqueue({ num: 5283 }, HEAD, { comments: [] }).enqueued).toBe(status === 'red-team:clear');
      expect(h.calls.some(c => c.some(a => String(a).includes('enqueuePullRequest')))).toBe(status === 'red-team:clear');
    }
  });
  it.each(['WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE', 'WE_REVIEW_RED_TEAM', 'WE_REVIEW_EXTRA_SEATS'])('%s off preserves enqueue without a red-team result', key => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], env: { ...process.env, [key]: '0' } });
    expect(h.s.enqueue({ num: 5283 }, HEAD)).toMatchObject({ enqueued: true });
  });
  it('A0: with the red-team gate on, enqueue without proof on the head is held as unknown(missing)', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], liveComments: [], evidence: { loopPayload: null, scheduled: false } });
    const out = h.s.enqueue({ num: 5283 }, HEAD);
    expect(out).toMatchObject({ enqueued: false });
    expect(JSON.stringify(out) + h.logs.join('')).toContain('unknown(missing)');
  });
  it('dequeueOnSendBack off leaves queued send-backs untouched', () => {
    const h = harness({ strategy: 'github-merge-queue', queued: true, labels: [], initial: { pending: [{ num: 5283, headSha: HEAD }], followedUp: [] }, env: { ...process.env, WE_DRAIN_DEQUEUE_ON_SEND_BACK: 'false' } });
    h.s.collectQueueMerged({ merged: [], landedThisPass: new Set() });
    h.s.dequeueSendBacks([{ number: 5283, labels: [] }]);
    expect(h.calls.some(c => c.some(a => String(a).includes('dequeuePullRequest')))).toBe(false);
  });
  it.each([[[]], [['review:changes']], [['review:human']], [['review:pending']]])('bounds API calls for 150 non-queued open rows with labels %j', labels => {
    const h = harness({ strategy: 'github-merge-queue', labels: [] });
    h.s.dequeueSendBacks(Array.from({ length: 150 }, (_, i) => ({ number: i + 1, labels })));
    expect(h.calls.length).toBeLessThanOrEqual(1);
    expect(h.calls.some(c => c[1] === 'pr')).toBe(false);
  });
  it.each([
    { errors: [{ message: 'rate limited' }] },
    { data: { repository: { mergeQueue: null } } },
    { data: { repository: { mergeQueue: { entries: { nodes: [{ pullRequest: { id: 'PR_NODE', number: 5283 } }], pageInfo: { hasNextPage: true } } } } } },
  ])('does not fall back to per-row reads when queue discovery is incomplete', queueFacts => {
    const h = harness({ strategy: 'github-merge-queue', labels: [], queued: true, queueFacts });
    h.s.dequeueSendBacks([{ number: 5283, labels: [] }]);
    expect(h.calls).toHaveLength(1);
    expect(h.logs.join('')).toMatch(/queue.*failed/i);
  });
  it('revalidates only queued rows even in a large listing', () => {
    const h = harness({ strategy: 'github-merge-queue', labels: [], queued: true });
    h.s.dequeueSendBacks([...Array.from({ length: 150 }, (_, i) => ({ number: i + 1, labels: [] })), { number: 5283, labels: [] }]);
    expect(h.calls.filter(c => c[1] === 'pr' && c[2] === 'view' && c.includes('headRefOid,labels,reviews'))).toHaveLength(1);
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest')))).toHaveLength(1);
  });
  it.each([[[]], [['ready-to-merge', 'review:changes']], [['ready-to-merge', 'review:human']], [['ready-to-merge', 'review:pending']]])('sweeps a manually queued PR without a follow-up record and with labels %j once', labels => {
    const h = harness({ strategy: 'github-merge-queue', queued: true, labels });
    h.s.dequeueSendBacks([{ number: 5283, labels }]);
    h.s.dequeueSendBacks([{ number: 5283, labels }]);
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest')))).toHaveLength(1);
    expect(h.calls.filter(c => c[2] === 'comment')).toHaveLength(1);
  });
  it('revalidates labels so an old listing cannot dequeue a newly ready PR', () => {
    const h = harness({ strategy: 'github-merge-queue', queued: true });
    h.s.dequeueSendBacks([{ number: 5283, labels: [] }]);
    expect(h.calls.some(c => c.some(a => String(a).includes('dequeuePullRequest')))).toBe(false);
  });

  it('empty discovery clears rebuild history before re-enqueue', () => {
    const enqueuedAt = '2026-10-26T10:39:00Z';
    let nodes = [];
    let h;
    const writeFile = vi.fn((_path, json) => h.setState(JSON.parse(json)));
    h = harness({ strategy: 'github-merge-queue', queued: true, env: { WE_UNDER_TEST: '1' },
      queueFacts: () => ({ data: { repository: { mergeQueue: { entries: { pageInfo: { hasNextPage: false }, nodes } } } } }),
      strategyExtra: { writeFile } });
    const pass = (group, time = enqueuedAt) => {
      nodes = group ? [{ state: 'AWAITING_CHECKS', enqueuedAt: time,
        headCommit: { oid: group.repeat(40), statusCheckRollup: { state: 'PENDING' } },
        pullRequest: { id: 'PR_NODE', number: 5283 } }] : [];
      h.s.dequeueSendBacks([{ number: 99, labels: ['review:changes'] }]);
    };
    for (const group of ['a', 'b', 'c']) pass(group);
    expect(h.state()[5283].count).toBe(2);
    const calls = h.calls.length;
    pass(null);
    expect(h.state()).toEqual({});
    expect(h.calls.length - calls).toBe(1);
    pass('d', '2026-10-26T11:59:00Z');
    expect(h.state()[5283].count).toBe(0);
    expect(h.calls.some(c => c.some(a => String(a).includes('dequeuePullRequest')))).toBe(false);
  });

  it('dequeueSendBacks sweeps an UNMERGEABLE queue entry each pass even without send-back rows', () => {
    const queueFacts = { data: { repository: { mergeQueue: { entries: { pageInfo: { hasNextPage: false }, nodes: [{
      state: 'UNMERGEABLE', enqueuedAt: '2026-10-26T10:39:00Z',
      headCommit: { oid: HEAD, statusCheckRollup: { state: 'PENDING' } }, pullRequest: { id: 'PR_NODE', number: 5283 },
    }] } } } } };
    const h = harness({ strategy: 'github-merge-queue', queued: true, queueFacts, env: { WE_UNDER_TEST: '1' }, strategyExtra: { writeFile: vi.fn() } });
    h.s.dequeueSendBacks([]);
    h.s.dequeueSendBacks([]);
    const stateReads = h.calls.filter(c => c.some(a => String(a).includes('statusCheckRollup')));
    expect(stateReads).toHaveLength(2);
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest')))).toHaveLength(1);
    const comments = h.calls.filter(c => c[1] === 'pr' && c[2] === 'comment');
    expect(comments).toHaveLength(1);
    expect(comments[0].at(-1)).toContain('UNMERGEABLE');
  });

  it('dequeueSendBacks warns and dequeues nothing when the stuck-entry queue read is unreadable', () => {
    const queueFacts = args => args.some(a => a.includes('statusCheckRollup'))
      ? { errors: [{ message: 'offline' }] }
      : { data: { repository: { mergeQueue: { entries: {
        nodes: [{ pullRequest: { id: 'PR_NODE', number: 5283 } }], pageInfo: { hasNextPage: false },
      } } } } };
    const h = harness({ strategy: 'github-merge-queue', queued: true,
      queueFacts, env: { WE_UNDER_TEST: '1' }, strategyExtra: { writeFile: vi.fn() } });
    h.s.dequeueSendBacks([{ number: 5283, labels: ['ready-to-merge', 'red-team:clear'] }]);
    expect(h.calls.some(c => c.some(a => String(a).includes('statusCheckRollup')))).toBe(true);
    expect(h.calls.some(c => c.some(a => String(a).includes('dequeuePullRequest')))).toBe(false);
    expect(h.calls.some(c => c[1] === 'pr' && c[2] === 'comment')).toBe(false);
    expect(h.logs.join('')).toMatch(/(?:⚠|warn).*queue|queue.*(?:unreadable|failed|offline)/i);
  });

  it('a failed stuck-state query still runs the existing send-back sweep', () => {
    const queueFacts = args => args.some(a => a.includes('statusCheckRollup'))
      ? { errors: [{ message: 'stuck states unavailable' }] }
      : { data: { repository: { mergeQueue: { entries: { pageInfo: { hasNextPage: false }, nodes: [{ pullRequest: { id: 'PR_NODE', number: 5283 } }] } } } } };
    const h = harness({ strategy: 'github-merge-queue', queued: true, labels: ['review:changes'], queueFacts,
      env: { WE_UNDER_TEST: '1' }, strategyExtra: { writeFile: vi.fn() } });
    h.s.dequeueSendBacks([{ number: 5283, labels: ['review:changes'] }]);
    expect(h.calls.some(c => c.some(a => String(a).includes('statusCheckRollup')))).toBe(true);
    expect(h.logs.join('')).toContain('stuck states unavailable');
    expect(h.calls.filter(c => c.some(a => String(a).includes('dequeuePullRequest')))).toHaveLength(1);
    expect(h.calls.find(c => c[1] === 'pr' && c[2] === 'comment').at(-1)).toContain('review:changes');
  });

  it.each([
    { dryRun: true, repo: null, strategy: 'github-merge-queue' },
    { dryRun: false, repo: 'other/repo', strategy: 'github-merge-queue' },
    { dryRun: false, repo: null, strategy: 'drain-direct' },
  ])('does not sweep outside the live local enqueue repo: %j', ({ dryRun, repo, strategy }) => {
    const h = harness({ strategy, dryRun, env: { WE_UNDER_TEST: '1' }, strategyExtra: { writeFile: vi.fn() } });
    h.s.dequeueSendBacks([], repo);
    expect(h.calls).toEqual([]);
  });
});


describe('drain pre-stage queue admission', () => {
  it('changed safety policy falls back before mutation or failure backoff', () => {
    const { s, calls, state } = harness({ strategy:'github-merge-queue', enqueueFails:true });
    const c = { num:42, repo:null };
    const prepared = s.prestage(c, HEAD);
    expect(prepared.allowed).toBe(true);
    prepared.safety = { ...prepared.safety, redTeamPendingMaxMin:999 };
    calls.length = 0;
    expect(s.enqueue(c, HEAD, { prepared })).toEqual({ fallback:true });
    expect(calls).toEqual([]);
    expect(state()).toBeNull();
  });
  it('a throwing prepared enqueue leaves the ordinary recovery attempt unthrottled', () => {
    const { s, calls, state } = harness({ strategy:'github-merge-queue', enqueueFails:true });
    const c = { num:42, repo:null };
    const prepared = s.prestage(c, HEAD);
    expect(prepared.allowed).toBe(true);
    expect(() => s.enqueue(c, HEAD, { prepared })).toThrow('prepared enqueue FAILED');
    expect(state()).toBeNull();
    expect(() => s.enqueue(c, HEAD)).toThrow('enqueue FAILED');
    expect(calls.filter(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toHaveLength(2);
    expect(state().enqueueFailures['cwd#42']).toMatchObject({ headSha: HEAD, count: 1 });
    expect(state().pending).toEqual([]);
  });
  it('prepares without writes and rechecks red-team disposition at enqueue', () => {
    const { s, calls, state } = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence: { loopPayload: null } });
    const c = { num: 42, repo: null, headRef: 'lane/a' };
    const prepared = s.prestage(c, HEAD);
    expect(prepared.allowed).toBe(true);
    expect(state()).toBeNull();
    expect(calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
    calls.length = 0;
    expect(s.enqueue(c, HEAD, { prepared, comments: prepared.comments })).toMatchObject({ enqueued: true });
    // Both admission and the post-enqueue clearance dedupe read the live thread.
    expect(calls.filter(call => call.includes('--slurp'))).toHaveLength(2);
    // Workflow preparation can be reused; identity admission always reads fresh Git evidence.
    expect(calls.some(call => call[0] === 'git' && call[1] === 'fetch' && call.includes(HEAD))).toBe(true);
    expect(calls.some(call => call[0] === 'git' && call[1] === 'diff' && call.includes('backlog/'))).toBe(true);
  });
  // PR #5480 red-team finding: the prepared file list is bound to the base branch and tip it was read against,
  // so a PR retargeted (or whose base moved) between pre-stage and enqueue is re-read against the live base.
  const diffAgainst = (calls, base) => calls.some(call => call[0] === 'git' && call[1] === 'rev-parse' && call.includes(`refs/remotes/origin/${base}^{commit}`))
    && calls.some(call => call[0] === 'git' && call[1] === 'diff' && call.some(a => String(a).endsWith(`...${HEAD}`)));
  it('binds the prepared file list to its base and re-reads the diff when the live base differs', () => {
    const { s, calls } = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence: { loopPayload: null } });
    const c = { num: 42, repo: null, headRef: 'lane/a', baseRefName: 'release' };
    const prepared = s.prestage(c, HEAD);
    expect(prepared).toMatchObject({ allowed: true, preparedSurface: { headSha: HEAD, base: 'release', baseSha: BASE_TIP, files: ['scripts/x.mjs'] } });
    calls.length = 0;
    expect(s.enqueue(c, HEAD, { prepared, comments: prepared.comments })).toMatchObject({ enqueued: true });
    expect(diffAgainst(calls, 'main')).toBe(true);
  });
  it('re-reads the diff when the base branch moved under the same name between pre-stage and enqueue', () => {
    let tip = BASE_TIP;
    const { s, calls } = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence: { loopPayload: null }, baseTip: () => tip });
    const c = { num: 42, repo: null, headRef: 'lane/a' };
    const prepared = s.prestage(c, HEAD);
    expect(prepared.preparedSurface).toMatchObject({ base: 'main', baseSha: BASE_TIP });
    tip = 'f'.repeat(40);
    calls.length = 0;
    expect(s.enqueue(c, HEAD, { prepared, comments: prepared.comments })).toMatchObject({ enqueued: true });
    expect(diffAgainst(calls, 'main')).toBe(true);
  });
  it('keeps held red-team dispositions ineligible', () => {
    const { s } = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'],
      evidence: { loopPayload: { verdict: { verdict: 'accept' } }, inFlight: true } });
    expect(s.prestage({ num: 42, repo: null }, HEAD).allowed).toBe(false);
  });
  it.each([{ labels:['review:accepted'] }, { labels:['review:accepted', 'checking'] }])('requires explicit ready-to-merge authorization: $labels', ({ labels }) => {
    const { s, calls } = harness({ strategy: 'github-merge-queue', labels, evidence: { loopPayload: null } });
    const c = { num: 42, repo: null };
    expect(s.prestage(c, HEAD)).toMatchObject({ allowed: false, reason: 'ready-to-merge was removed' });
    const authorized = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence: { loopPayload: null } }).s.prestage(c, HEAD);
    expect(authorized.allowed).toBe(true);
    expect(s.enqueue(c, HEAD, { prepared: { ...authorized, labels: JSON.stringify([...labels].sort()) } })).toMatchObject({ enqueued: false, kind: 'sent-back' });
    expect(calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });
  it.each(['break', 'in-flight', 'unreadable'])('revalidates %s evidence that arrives after preparation', async variant => {
    const evidence = { loopPayload: null, inFlight: false, recorded: false };
    const comments = [policyClear(5283)];
    const { s, calls } = harness({ strategy: 'github-merge-queue', labels: ['review:accepted', 'ready-to-merge'], evidence, liveComments: comments });
    const c = { num: 5283, repo: null };
    const prepared = s.prestage(c, HEAD);
    expect(prepared.allowed).toBe(true);
    if (variant === 'break') {
      comments.push({ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body: renderRedTeamComment({
        pr: 5283, rev: HEAD, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
        findings: [{ summary: 'new break', category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true }],
      }) });
    } else if (variant === 'in-flight') {
      evidence.loopPayload = { verdict: { verdict: 'accept' } };
      evidence.inFlight = true;
    } else evidence.readError = true;
    if (variant === 'unreadable') expect(() => s.enqueue(c, HEAD, { prepared, comments: prepared.comments })).toThrow('evidence unreadable');
    else expect(s.enqueue(c, HEAD, { prepared, comments: prepared.comments })).toMatchObject({ enqueued: false, kind: 'red-team-pending' });
    expect(calls.some(call => call.some(arg => String(arg).includes('enqueuePullRequest')))).toBe(false);
  });
});
