/**
 * @file ci-heal-pr-dispatch.test.mjs — `dispatchCiHeal` (#3852), the entry that dispatches one ci-heal for a
 * PR carrying `ci:failed`, from land-advance's `dispatch-ci-heal` owed row.
 *
 * NO PROCESS IS STARTED AND NO FILE IS READ. The module takes its brief reader and its effect sinks by
 * injection (`readBrief`, `sinks`), so each test hands it a stub template and a recording sink. The one
 * exception reads the REAL `fix-agent-ci-brief.md` off disk, to prove the tokens the module fills are the
 * tokens that brief actually carries.
 *
 * WHAT IS PINNED HERE, AND WHAT IS NOT. The module hands ONE payload to the sink and passes back what the sink
 * answers; the double-dispatch guard itself (the action-record that keys on the PR) is the SINK's, so the
 * `held` test uses a sink that behaves as that guard does and asserts the module passes it through unchanged.
 */

import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, readSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';

import { NO_PROMPT_COMMAND_RULES } from '../../lib/no-prompt-command-rules.mjs';
import { DISPATCH_EFFECT } from '../dispatch-lane.mjs';
import { briefPath, REPO_ROOT } from '../dispatch-lane-io.mjs';
import { dispatchCiHeal, runReconcileCiHealDispatch, resetCiHealFlushDeadlineState, orderCiHealEntriesOldestFirst, readSessionLog, resolveStrongerCiHealRoute, routeAvailableCiHeal, dispatchTimeoutRetry, flushTimeoutFollowups, timeoutGithubEffects, readTimeoutHold, TIMEOUT_PENDING_MAX_AGE_MS } from '../ci-heal-pr-dispatch.mjs';
import { createCiHealReserve } from '../../lib/ci-heal-reserve.mjs';
import { readUnsupported } from '../../conveyor/unsupported-repo.mjs';
import { flushOwedWrites, readOwedWrites, recordOwedWrite, OWED_MAX_AGE_MS } from '../../conveyor/ci-heal-owed.mjs';
import { STAND_DOWN_MARKER } from '../../conveyor/stand-down.mjs';
import { buildCiHealComment } from '../../conveyor/ci-heal-mark.mjs';
import { enrichPrsWithTimeoutEvidence } from '../../conveyor/reconcile-pass.mjs';
import { readTimeoutBudget, timeoutKey } from '../../conveyor/timeout-retry-state.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import { allocateCardNumber } from '../../lib/card-number-allocator.mjs';
import { workerTierFor } from '../../lib/provider-routing.mjs';
import { workerWrapperEnabledFor, WRAPPED_ROLES_DEFAULT_ON } from '../worker-wrapper-launch.mjs';

describe('observed at b95ba8a47c, not a design claim: statute tier and wrapper default', () => {
  it.each([
    ['docs/agent/platform-decisions.md', 'opus'],
    ['docs/agent/other.md', 'opus'],
    ['AGENTS.md', 'sonnet'],
    ['CLAUDE.md', 'sonnet'],
  ])('ci-heal scope %s selects %s', (path, tier) => {
    expect(workerTierFor({ kind: 'ci-heal', scopePaths: [path] }).tier).toBe(tier);
  });
  it('ci-heal wrapper defaults on outside tests and respects explicit overrides and test isolation', () => {
    expect(workerWrapperEnabledFor('ci-heal', { WE_WORKER_WRAPPER: 'on' })).toBe(true);
    expect(workerWrapperEnabledFor('ci-heal', { WE_WORKER_WRAPPER: 'off' })).toBe(false);
    expect(workerWrapperEnabledFor('ci-heal', {})).toBe(true);
    expect(workerWrapperEnabledFor('ci-heal', { VITEST: '1' })).toBe(false);
    expect(WRAPPED_ROLES_DEFAULT_ON).toContain('ci-heal');
  });
});
// These tests describe codex-first routing; the shipped routing.builder=claude is covered in routing-settings.test.mjs.
process.env.WE_ROUTING_BUILDER = 'codex';

// Keep a regression to numeric allocation hermetic; follow-up filing must never call this mock.
vi.mock('../../lib/card-number-allocator.mjs', () => ({
  allocateCardNumber: vi.fn(() => ({ ok: true, num: '90001' })),
}));

it.each([0, 3])('xng7q1p: eligible PR with %i heals retries without a lane or heal', async (count) => {
  const head = 'a'.repeat(40);
  const comments = Array.from({ length: count }, () => ({
    body: buildCiHealComment({ headSha: head }), author: { login: 'web-everything', ...gqlAccount('web-everything') },
  }));
  const evidence = { eligible: true, repo: 'web-everything/web-everything', pr: 3415, head,
    signature: 'timeout-fixture', jobs: [{ run: 10, job: 20, attempt: 1 }] };
  const plan = planReconcile({ prs: [{ number: 3415, state: 'OPEN', headRefOid: head,
    headRefName: 'lane/example', labels: [{ name: 'ci:failed' }], comments,
    statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
    timeoutRetry: evidence, timeoutRetryBudget: { confirmed: 0, pending: false },
  }], requiredChecks: ['test'] });
  expect(plan.dispatch).toEqual([expect.objectContaining({ kind: 'ci-timeout-rerun' })]);
  const calls = [];
  const out = await runReconcileCiHealDispatch({ checkStaleness: FRESH, reconcile: () => plan,
    flushOwed: () => ({}), pickFreeLanes: () => [],
    dispatch: () => { throw new Error('must not heal'); },
    retryTimeout: async (entry) => { calls.push(entry); return { status: 'requested' }; },
  });
  expect(calls).toHaveLength(1);
  expect(out.dispatched).toEqual([expect.objectContaining({ kind: 'ci-timeout-rerun' })]);
  expect(comments).toHaveLength(count);
});

// Routing fixtures must never consult the operator's live quota pool.
vi.mock('../../lib/antigravity-run-evidence.mjs', async importOriginal => ({ ...await importOriginal(), readAgyHold: () => null }));

// #4352 — `runReconcileCiHealDispatch` now flushes owed CI-heal writes from the host-shared gh-throttle lock root
// by default. Point that root at a throwaway dir for this whole file so no test ever reads (or posts) a real
// host's owed record.
let savedLockRoot;
let isolatedLockRoot;
beforeAll(() => {
  savedLockRoot = process.env.WE_GH_THROTTLE_LOCK_ROOT;
  isolatedLockRoot = mkdtempSync(join(tmpdir(), 'ci-heal-dispatch-lockroot-'));
  process.env.WE_GH_THROTTLE_LOCK_ROOT = isolatedLockRoot;
});
afterAll(() => {
  if (savedLockRoot === undefined) delete process.env.WE_GH_THROTTLE_LOCK_ROOT;
  else process.env.WE_GH_THROTTLE_LOCK_ROOT = savedLockRoot;
  rmSync(isolatedLockRoot, { recursive: true, force: true });
});

beforeEach(() => resetCiHealFlushDeadlineState());

const FRESH = () => ({ fresh: true, behind: 0 });

// These pass-composition fixtures exercise admission/dispatch, not host recovery. Keep every
// unrelated guard explicit: in particular, salvage scans the REAL lane pool unless injected.
const isolatedPassGuards = (dir = isolatedLockRoot) => ({
  root: dir, unsupportedPath: join(dir, 'unsupported.json'),
  now: () => Date.parse('2026-10-01T10:00:00Z'),
  readLiveRunner: () => null,
  flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [],
  timeoutHold: args => readTimeoutHold({ ...args, dir: join(dir, 'ci-timeout-reruns') }),
  salvage: async () => null, currentBuild: () => null,
  fixLoop: { killed: () => false, readRows: () => [], append: async () => {} },
  fixConfig: { maxSessions: 3, windowHours: 6, hold: true },
});

describe('oldest owed CI-heal first', () => {
  const timed = (prNumber, completedAt) => ({ prNumber,
    failingRequiredChecks: [{ name: 'test', completedAt }] });

  it.each([
    [5087, 5082, 5017], [5017, 5087, 5082], [5082, 5017, 5087],
  ])('orders failure completion times regardless of input order: %j', (...numbers) => {
    const entries = numbers.map(n => timed(n, { 5017: '2026-10-13T02:00:00Z',
      5082: '2026-10-13T03:00:00Z', 5087: '2026-10-13T04:00:00Z' }[n]));
    const original = [...entries];
    expect(orderCiHealEntriesOldestFirst(entries).map(e => e.prNumber)).toEqual([5017, 5082, 5087]);
    expect(entries).toEqual(original);
  });

  it('uses the earliest failure time, then waitingSince, with stable ties', () => {
    const first = timed(5087, '2026-10-13T01:00:00Z');
    first.failingRequiredChecks.push({ name: 'build', completedAt: '2026-10-13T04:00:00Z' });
    const second = { prNumber: 5082, waitingSince: '2026-10-13T02:00:00Z' };
    const third = timed(5017, '2026-10-13T03:00:00Z');
    const tie = { ...first, tag: 'tie' };
    expect(orderCiHealEntriesOldestFirst([third, second, first, tie])).toEqual([first, tie, second, third]);
  });

  it('falls back to ascending PR number for absent or invalid timestamps and keeps ties stable', () => {
    const entries = [{ prNumber: 5087, failingRequiredChecks: ['test'], check: 'red' },
      { prNumber: 5017, waitingSince: 'invalid' }, timed(5082, null), { prNumber: 5017, tag: 'tie' }];
    expect(orderCiHealEntriesOldestFirst(entries)).toEqual([entries[1], entries[3], entries[2], entries[0]]);
  });

  it('dispatches the oldest real reconcile entry when the reserve has one free slot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-oldest-'));
    const plan = planReconcile({ requiredChecks: ['test'], prs: [5087, 5082, 5017].map(number => ({
      number, state: 'OPEN', headRefName: `lane/${number}`, headRefOid: 'a'.repeat(40),
      labels: [{ name: 'ci:failed' }], comments: [],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
    })) });
    expect(plan.dispatch.map(e => e.prNumber)).toEqual([5087, 5082, 5017]);
    const dispatch = vi.fn(async planned => ({ pr: planned.pr }));
    const recheckHost = vi.fn(() => ({ admit: true }));
    try {
      const result = await runReconcileCiHealDispatch({ root: '/repo', reconcile: () => plan,
        checkStaleness: FRESH, dispatch, dispatchThrottle: {
          tryAdmit: () => ({ admit: false, kind: 'fix-cap' }), recheckHost,
        },
        ciHealReserve: createCiHealReserve({ env: { WE_CI_HEAL_RESERVE: '3' }, gate: () => ({ admit: true }),
          listClaims: () => [5042, 5051].map(pr => ({ meta: { kind: 'ci-heal', pr } })) }),
        pickFreeLanes: () => [1, 2, 3], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        resolveProfile: () => ({ capabilities: { ciHeal: true } }), unsupportedPath: join(dir, 'u.json'),
        flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [], timeoutHold: () => null,
        salvage: async () => null, currentBuild: () => null,
        fixLoop: { killed: () => false, readRows: () => [], append: vi.fn() },
      });
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(recheckHost.mock.calls).toEqual([['ci-heal']]);
      expect(dispatch.mock.calls[0][0].pr).toBe(5017);
      expect(result.dispatched).toEqual([{ pr: 5017 }]);
      expect(result.refusals.map(r => [r.pr, r.kind])).toEqual([[5082, 'fix-cap'], [5087, 'fix-cap']]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('ci-heal refusal is always logged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-refusal-log-'));
    const plan = planReconcile({ requiredChecks: ['test'], prs: [5087, 5082].map(number => ({
      number, state: 'OPEN', headRefName: `lane/${number}`, headRefOid: 'a'.repeat(40),
      labels: [{ name: 'ci:failed' }], comments: [],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
    })) });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runReconcileCiHealDispatch({ root: '/repo', reconcile: () => plan,
        checkStaleness: FRESH, dispatch: vi.fn(), dispatchThrottle: {
          tryAdmit: () => ({ admit: false, kind: 'fix-cap', why: 'reserve slots full' }), recheckHost: () => ({ admit: true }),
        },
        ciHealReserve: createCiHealReserve({ env: { WE_CI_HEAL_RESERVE: '0' }, gate: () => ({ admit: true }) }),
        pickFreeLanes: () => [1, 2], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        resolveProfile: () => ({ capabilities: { ciHeal: true } }), unsupportedPath: join(dir, 'u.json'),
        flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [], timeoutHold: () => null,
        salvage: async () => null, currentBuild: () => null,
        fixLoop: { killed: () => false, readRows: () => [], append: vi.fn() },
      });
      const lines = err.mock.calls.map(c => String(c[0]));
      expect(lines.some(l => /refused fix-cap PR #5082: .*fixer cap full/.test(l))).toBe(true);
      expect(lines.some(l => /refused fix-cap PR #5087: /.test(l))).toBe(true);
    } finally { err.mockRestore(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('logs Phase B refusals (held, dispatch-failed) and not a false refusal for a dispatched PR', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-refusal-log-b-'));
    const plan = planReconcile({ requiredChecks: ['test'], prs: [5087, 5082, 5017].map(number => ({
      number, state: 'OPEN', headRefName: `lane/${number}`, headRefOid: 'a'.repeat(40),
      labels: [{ name: 'ci:failed' }], comments: [],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
    })) });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dispatch = vi.fn(async planned => {
      if (planned.pr === 5017) return { held: true, reason: 'already in flight' };
      if (planned.pr === 5082) throw new Error('boom');
      return { pr: planned.pr };
    });
    try {
      await runReconcileCiHealDispatch({ root: '/repo', reconcile: () => plan,
        checkStaleness: FRESH, dispatch, dispatchThrottle: { tryAdmit: () => ({ admit: true }), recheckHost: () => ({ admit: true }) },
        pickFreeLanes: () => [1, 2, 3], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        resolveProfile: () => ({ capabilities: { ciHeal: true } }), unsupportedPath: join(dir, 'u.json'),
        flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [], timeoutHold: () => null,
        salvage: async () => null, currentBuild: () => null,
        fixLoop: { killed: () => false, readRows: () => [], append: vi.fn() },
      });
      const lines = err.mock.calls.map(c => String(c[0]));
      expect(lines.some(l => /refused held PR #5017: already in flight/.test(l))).toBe(true);
      expect(lines.some(l => /refused dispatch-failed PR #5082/.test(l))).toBe(true);
      expect(lines.some(l => /refused unknown/.test(l))).toBe(false);
    } finally { err.mockRestore(); rmSync(dir, { recursive: true, force: true }); }
  });
});

const TEMPLATE = 'heal #{{ITEM_NUM}} pr={{PR_NUM}} ref={{LANE_REF}} lane={{LANE}} slug={{SESSION_SLUG}} scope={{SCOPE}} why={{REASON}}';

const PLANNED = {
  itemNum: '2638', pr: 743, laneRef: 'lane/2638-some-slug', scope: ['we:scripts/a.mjs', 'we:scripts/b.mjs'], lane: 9,
};

/** A sink that records every payload it is handed and answers like the real one does on a first dispatch. */
const recordingSink = (answer = { handle: 'agent-1' }) => {
  const calls = [];
  return { calls, sinks: { [DISPATCH_EFFECT]: async (payload) => { calls.push(payload); return answer; } } };
};

describe('dispatchCiHeal (#3852)', () => {
  it('fills the brief with the PR, lane, scope, ref and reason tokens', async () => {
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(calls).toHaveLength(1);
    const slug = calls[0].sessionSlug;
    expect(calls[0].prompt).toBe(
      `${NO_PROMPT_COMMAND_RULES}\n\nheal #2638 pr=743 ref=lane/2638-some-slug lane=9 slug=${slug} scope=we:scripts/a.mjs,we:scripts/b.mjs why=red-ci`,
    );
  });

  it('tells the healer to keep drain-assigned numbers and skips the brief-less probation worker (PR #5082)', async () => {
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal({ ...PLANNED, owedMainRule: { check: 'test', nums: [5994] } }, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0].prompt).toContain('## Leave the drain-assigned card numbers alone');
    expect(calls[0].prompt).toContain('#5994');
    expect(calls[0].probationWorker).toBeNull();
  });

  it('gives a CodeQL heal under the drain-number hold one consistent ask: fix the alert, keep the numbers (PR #5082)', async () => {
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal({ ...PLANNED, reason: 'codeql', codeql: { checkRunId: 7, alerts: [{ rule: 'js/sql-injection', path: 'x.mjs', line: 1, message: 'new' }] }, owedMainRule: { check: 'test', nums: [5994] } }, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0].prompt).toContain('js/sql-injection');
    expect(calls[0].prompt).toContain('## Leave the drain-assigned card numbers alone');
    expect(calls[0].prompt).toMatch(/Repair the CodeQL alert above/);
    expect(calls[0].prompt).not.toMatch(/Repair only the other failing required checks/);
  });

  it('hands one ci-heal payload keyed on the PR to the dispatch effect sink', async () => {
    const { calls, sinks } = recordingSink();
    const out = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0]).toMatchObject({
      launchKind: 'ci-heal', num: '2638', lane: 9, pr: 743, reason: 'red-ci', repo: 'we',
      scope: ['we:scripts/a.mjs', 'we:scripts/b.mjs'],
    });
    expect(out).toEqual({
      agentId: 'agent-1', sessionSlug: calls[0].sessionSlug, pr: 743, itemNum: '2638', lane: 9, unknownTokens: [],
    });
  });

  it('carries an explicit reason through to the brief and the payload', async () => {
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal({ ...PLANNED, reason: 'behind' }, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0].reason).toBe('behind');
    expect(calls[0].prompt).toBe(`${NO_PROMPT_COMMAND_RULES}\n\nheal #2638 pr=743 ref=lane/2638-some-slug lane=9 slug=${calls[0].sessionSlug} scope=we:scripts/a.mjs,we:scripts/b.mjs why=behind`);
  });

  it('a second call for the same PR comes back held, and dispatches nothing new', async () => {
    // Stands in for the action-record guard the real sink applies, which keys on the PR.
    const seen = new Set();
    const sinks = {
      [DISPATCH_EFFECT]: async (payload) => {
        if (seen.has(payload.pr)) return { held: true, reason: `pr ${payload.pr} already has a ci-heal in flight` };
        seen.add(payload.pr);
        return { handle: 'agent-1' };
      },
    };
    // Explicitly reuse the claim in this sink-guard fixture so the second call reaches the sink.
    const first = await dispatchCiHeal(PLANNED, { claimOwner: 'sink-guard-fixture', readBrief: () => TEMPLATE, sinks });
    const second = await dispatchCiHeal(PLANNED, { claimOwner: 'sink-guard-fixture', readBrief: () => TEMPLATE, sinks });
    expect(first.agentId).toBe('agent-1');
    expect(second).toEqual({ held: true, reason: 'pr 743 already has a ci-heal in flight' });
  });

  it('never touches a review:* label: the sink is the only call it makes and no payload names one', async () => {
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(Object.keys(sinks)).toEqual([DISPATCH_EFFECT]);
    const payload = { ...calls[0] };
    delete payload.prompt; // the brief text itself may say "never touch review:*"; the payload fields must not carry one
    expect(JSON.stringify(payload)).not.toMatch(/review:|label/);
  });

  it('an item-less PR fills ITEM_NUM blank and reports itemNum null', async () => {
    const { calls, sinks } = recordingSink();
    const out = await dispatchCiHeal({ ...PLANNED, itemNum: null }, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0].prompt.startsWith(`${NO_PROMPT_COMMAND_RULES}\n\nheal # pr=743`)).toBe(true);
    expect(calls[0].num).toBeUndefined();
    expect(out.itemNum).toBeNull();
  });

  it('a handle-less sink answer reports agentId null instead of throwing', async () => {
    const { sinks } = recordingSink({});
    const out = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(out.agentId).toBeNull();
  });

  it('R549: an unreadable launch (handle is only the minted session id) reports launched unverified, never an agentId', async () => {
    const { sinks } = recordingSink({ handle: 'minted-uuid', dispatch: { handleVerified: false } });
    const out = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(out.agentId).toBeNull();
    expect(out.launched).toBe('unverified');
  });

  it('R549: a verified launch keeps its agentId and carries no unverified marker', async () => {
    const { sinks } = recordingSink({ handle: 'agent-1', dispatch: { handleVerified: true } });
    const out = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks });
    expect(out.agentId).toBe('agent-1');
    expect(out.launched).toBeUndefined();
  });

  it('refuses a scope token the brief cannot carry safely, before any sink call', async () => {
    const { calls, sinks } = recordingSink();
    await expect(
      dispatchCiHeal({ ...PLANNED, scope: ['we:scripts/a b.mjs'] }, { readBrief: () => TEMPLATE, sinks }),
    ).rejects.toThrow(/SCOPE|cannot carry safely/);
    expect(calls).toHaveLength(0);
  });

  // #x0mn6x0 (epic #4075/#3383) — live incident 2026-09-25: PRs #2653/#2636/#2635 named no backlog item, and
  // `resolvePrWorkUnit`'s own diff-derived fallback came back empty too (a real `gh` hiccup in the dispatching
  // daemon's own checkout), so `runReconcileCiHealDispatch` handed `dispatchCiHeal` a genuinely empty
  // `planned.scope`. Before this fix `SCOPE` was REQUIRED (not in `fillBrief`'s `optionalNames`), so this threw
  // `dispatch-lane: no value for the brief placeholder {{SCOPE}}` deep inside — never reaching the sink, and
  // (one level up, in `runReconcileCiHealDispatch`'s own per-entry `catch`) surfacing only as an opaque
  // `dispatch-failed` refusal that consumed the lane popped for that entry. A red PR with no resolvable scope
  // must still get SOME ci-heal attempt (an honestly UNFENCED one) rather than never getting one at all.
  it('#x0mn6x0 — an empty scope (no item, nothing derivable from the diff either) fills SCOPE blank instead of throwing', async () => {
    const { calls, sinks } = recordingSink();
    const out = await dispatchCiHeal({ ...PLANNED, scope: [] }, { readBrief: () => TEMPLATE, sinks });
    expect(calls[0].prompt).toBe(`${NO_PROMPT_COMMAND_RULES}\n\nheal #2638 pr=743 ref=lane/2638-some-slug lane=9 slug=${calls[0].sessionSlug} scope= why=red-ci`);
    expect(calls[0].scope).toEqual([]);
    expect(out.agentId).toBe('agent-1');
  });

  it('the real fix-agent-ci-brief.md is fully filled: no required token is left behind', async () => {
    const { calls, sinks } = recordingSink();
    const real = readFileSync(briefPath(REPO_ROOT, 'ci-heal'), 'utf8');
    await dispatchCiHeal(PLANNED, { readBrief: () => real, sinks });
    for (const name of ['ITEM_NUM', 'PR_NUM', 'LANE_REF', 'LANE', 'SESSION_SLUG', 'SCOPE', 'REASON']) {
      expect(calls[0].prompt).not.toContain(`{{${name}}}`);
    }
    expect(calls[0].prompt).toContain('lane/2638-some-slug');
  });

  // #3967 multi-repo slice 7 — BEFORE this slice, `repo` was never threaded into `sessionSlugFor`, so a
  // frontierui/plateau-app heal session minted the SAME bare `ci-heal-<pr>` name a WE one would — the exact
  // bug `reconcile-core.mjs#bindAgents`'s own repo-tagged name-bind (added by this same slice) could never
  // match, meaning a genuinely in-flight sibling-repo heal would have been re-planned every tick.
  // Hermetic: `checkoutExists`/`readPackageJson` injected so this never touches the real filesystem — a CI
  // runner carries no `$HOME/workspace/plateau-app` clone at all (mirrors `reconcile-fix-dispatch.test.mjs`'s
  // own sibling-repo `dispatchFix` tests exactly).
  const PLATEAU_FS = { home: '/home/test', checkoutExists: () => true, readPackageJson: () => JSON.stringify({ scripts: { test: 'vitest run' } }) };

  it('#3967 — a sibling-repo dispatch mints a REPO-TAGGED session slug (`ci-heal-pa-<pr>`), never the bare WE one', async () => {
    const { calls, sinks } = recordingSink();
    const out = await dispatchCiHeal({ ...PLANNED, repo: 'plateau-app' }, { readBrief: () => TEMPLATE, sinks, ...PLATEAU_FS });
    expect(out.sessionSlug).toBe('ci-heal-pa-743');
    expect(calls[0].sessionSlug).toBe('ci-heal-pa-743');
  });

  it('#3967 — same PR number in two different repos mints distinct session slugs — never a WE/plateau-app collision', async () => {
    const we = recordingSink();
    const pa = recordingSink();
    const weOut = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks: we.sinks });
    const paOut = await dispatchCiHeal({ ...PLANNED, repo: 'plateau-app' }, { readBrief: () => TEMPLATE, sinks: pa.sinks, ...PLATEAU_FS });
    expect(weOut.sessionSlug).toBe('ci-heal-743');
    expect(paOut.sessionSlug).toBe('ci-heal-pa-743');
    expect(weOut.sessionSlug).not.toBe(paOut.sessionSlug);
  });
});

// ── runReconcileCiHealDispatch — THE WHOLE PASS (#3967 multi-repo slice 7) ───────────────────────────────────────
// Mirrors `reconcile-fix-dispatch.test.mjs`'s own `runReconcileFixDispatch — repo capability gate` block: same
// composition (read the reconcile plan → capability-gate → lane → dispatch), same durable `unsupported-repo`
// ledger, one dispatch kind over.
describe('runReconcileCiHealDispatch — repo capability gate (#3967 multi-repo slice 7)', () => {
  it.each([false, true])('ciHeal:false refuses fixers while timeout reruns and lifecycle flushes survive (timeout-only=%s)', async (timeoutOnly) => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-refusals-'));
    const unsupportedPath = join(dir, 'rows.json');
    const calls = [];
    try {
      const options = {
        root: '/repo', repo: 'plateauapp/plateau-app', unsupportedPath,
        flushOwed: () => { calls.push('flush'); return {}; },
        flushTimeouts: async () => { calls.push('timeouts'); return []; },
        pollAttempts: () => [],
        reconcile: () => ({ dispatch: [
          ...(!timeoutOnly ? [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 50, headRefName: 'lane/x' }] : []),
          { kind: 'ci-timeout-rerun', prNumber: 52, timeoutRetry: { eligible: true, jobs: [{ run: 10, job: 20 }] } },
          { kind: 'fix', prNumber: 51 },
        ], refusals: [] }),
        retryTimeout: () => { calls.push('rerun'); return { status: 'requested' }; },
        pickFreeLanes: () => { calls.push('pool'); return [2]; },
        dispatch: () => { calls.push('dispatch'); },
        resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        // Real constellation repos now ALL have `ciHeal:true` (this slice's own point) — inject a profile
        // resolver reporting it off, exercising the branch for whatever repo the constellation grows next.
        resolveProfile: () => ({ capabilities: { fix: true, ciHeal: false }, lanePoolRepo: '/nonexistent' }),
        checkStaleness: FRESH,
      };
      const result = await runReconcileCiHealDispatch(options);
      expect(result.dispatched).toEqual([{status: 'requested', kind: 'ci-timeout-rerun', pr: 52}]);
      expect(result.refusals).toEqual((timeoutOnly ? [] : [50]).map(prNumber => ({
        kind: 'unsupported-repo', repo: 'plateau-app', prNumber, action: 'ci-heal', why: expect.any(String),
      })));
      expect(calls).toEqual(['flush', 'timeouts', 'rerun']); // Timeout recovery is lifecycle work.
      expect(readUnsupported({ path: unsupportedPath })).toHaveLength(timeoutOnly ? 0 : 1);
      await expect(runReconcileCiHealDispatch({ repo: 'unknown/repo' })).rejects.toThrow(/not a constellation repo/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('preserves a repo\'s already-recorded `fix` unsupported row when it (re)records its own `ci-heal` rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-preserve-'));
    const unsupportedPath = join(dir, 'rows.json');
    const { recordUnsupported } = await import('../../conveyor/unsupported-repo.mjs');
    try {
      recordUnsupported({ repo: 'plateau-app', rows: [{ action: 'fix', prNumber: 9 }], path: unsupportedPath });
      await runReconcileCiHealDispatch({
        root: '/repo', repo: 'plateauapp/plateau-app', unsupportedPath,
        reconcile: () => ({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 50, headRefName: 'lane/x' }], refusals: [] }),
        resolveProfile: () => ({ capabilities: { fix: true, ciHeal: false }, lanePoolRepo: '/nonexistent' }),
        checkStaleness: FRESH,
      });
      const rows = readUnsupported({ path: unsupportedPath });
      expect(rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ action: 'fix', prNumber: 9 }),
        expect.objectContaining({ action: 'ci-heal', prNumber: 50 }),
      ]));
      // Now flip the SAME repo's capability on — its `ci-heal` row clears, the `fix` row survives untouched.
      await runReconcileCiHealDispatch({
        root: '/repo', repo: 'plateauapp/plateau-app', unsupportedPath,
        reconcile: () => ({ dispatch: [], refusals: [] }),
        resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: '/nonexistent' }),
        pickFreeLanes: () => [],
        checkStaleness: FRESH,
      });
      expect(readUnsupported({ path: unsupportedPath })).toEqual([expect.objectContaining({ action: 'fix', prNumber: 9 })]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // ── THE PROOF (operator rule: "make sure the agent that fix bugs actually test it so we know it works") ──────
  // A REAL dry-run against BOTH plateau-app and frontierui's REAL profile (`resolveProfile` NOT injected — this
  // is `repo-profile.mjs`'s own `repoProfile`, which this slice flipped `ciHeal` to `true` for both), with an
  // injected no-op `dispatch` and a synthetic red-CI reconcile reading. Before this slice, EITHER repo hit the
  // wholesale `unsupported-repo` refusal every time; after it, the SAME entry is planned and dispatched.
  for (const [slug, key, tag] of [['plateauapp/plateau-app', 'plateau-app', 'pa'], ['frontier-ui/frontierui', 'frontierui', 'fui']]) {
    it(`#3967 — REAL profile, ${key}: a red-CI PR is dispatched \`ci-heal\` into ${key}'s OWN lane pool, never refused unsupported-repo`, async () => {
      const dispatchCalls = [];
      const result = await runReconcileCiHealDispatch({
        ...isolatedPassGuards(), repo: slug,
        reconcile: () => ({
          dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 202, headRefName: 'lane/some-branch', attempts: 0 }],
          refusals: [],
        }),
        resolveWorkUnit: () => ({ itemNum: null, scope: [`${tag === 'pa' ? 'plateau' : 'fui'}:src/x.ts`] }),
        pickFreeLanes: () => [7],
        dispatch: async (planned, opts) => {
          dispatchCalls.push({ planned, opts });
          return { agentId: null, sessionSlug: `ci-heal-${tag}-${planned.pr}`, pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] };
        },
        checkStaleness: FRESH,
      });
      // PLANNED, not refused unsupported-repo: this is the exact assertion the refusal-gate test above proves
      // the OPPOSITE of when `ciHeal` is off.
      expect(result.refusals).toEqual([]);
      expect(dispatchCalls).toEqual([{
        planned: expect.objectContaining({ pr: 202, lane: 7, reason: 'red-ci' }),
        opts: expect.objectContaining({ repo: key }),
      }]);
      expect(result.dispatched).toEqual([{
        agentId: null, sessionSlug: `ci-heal-${tag}-202`, pr: 202, itemNum: null, lane: 7, unknownTokens: [],
      }]);
    });
  }

  it('a `held` dispatch answer is reported as a `held` refusal, not thrown or silently dropped', async () => {
    const result = await runReconcileCiHealDispatch({
      ...isolatedPassGuards(), repo: 'plateauapp/plateau-app',
      reconcile: () => ({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 50, headRefName: 'lane/x' }], refusals: [] }),
      resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
      pickFreeLanes: () => [3],
      dispatch: async () => ({ held: true, reason: 'pr 50 already has a ci-heal in flight' }),
      checkStaleness: FRESH,
    });
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([{ pr: 50, kind: 'held', why: 'pr 50 already has a ci-heal in flight' }]);
  });

  it('a thrown dispatch is caught per-entry as `dispatch-failed`, never aborting the whole pass', async () => {
    const result = await runReconcileCiHealDispatch({
      ...isolatedPassGuards(), repo: 'plateauapp/plateau-app',
      reconcile: () => ({
        dispatch: [
          { kind: 'ci-heal', admission: { admitted: true }, prNumber: 50, headRefName: 'lane/x' },
          { kind: 'ci-heal', admission: { admitted: true }, prNumber: 51, headRefName: 'lane/y' },
        ],
        refusals: [],
      }),
      resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
      pickFreeLanes: () => [3, 4],
      dispatch: async (planned) => {
        if (planned.pr === 50) throw new Error('spawn failed');
        return { agentId: 'agent-1', sessionSlug: `ci-heal-pa-${planned.pr}`, pr: planned.pr, itemNum: null, lane: planned.lane, unknownTokens: [] };
      },
      checkStaleness: FRESH,
    });
    expect(result.refusals).toEqual([{ pr: 50, kind: 'dispatch-failed', why: 'spawn failed' }]);
    expect(result.dispatched).toEqual([{ agentId: 'agent-1', sessionSlug: 'ci-heal-pa-51', pr: 51, itemNum: null, lane: 4, unknownTokens: [] }]);
  });

  it('no free lane refuses `no-lane` for the entries beyond the pool, never a partial dispatch attempt', async () => {
    const dispatchCalls = [];
    const result = await runReconcileCiHealDispatch({
      ...isolatedPassGuards(), repo: 'plateauapp/plateau-app',
      reconcile: () => ({
        dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 50, headRefName: 'lane/x' }],
        refusals: [],
      }),
      resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
      pickFreeLanes: () => [],
      dispatch: async (planned) => { dispatchCalls.push(planned); return {}; },
      checkStaleness: FRESH,
    });
    expect(dispatchCalls).toEqual([]);
    expect(result.refusals).toEqual([{ pr: 50, kind: 'no-lane', why: expect.stringContaining('PR #50') }]);
  });

  // #x0mn6x0 (epic #4075/#3383) — LIVE INCIDENT 2026-09-25: `reconcile-core.mjs#planReconcile`'s own outright
  // refusals (a PR never even offered as a `kind:'ci-heal'` dispatch entry — e.g. PR #2635's `owed-ci-rerun`)
  // used to be collapsed to `reconcileRefusals:<count>` here and nowhere else ever saw the reasons.
  // `reconcileRefusalDetails` is the SAME `reconciled.refusals` array, handed up unchanged and additively (the
  // pre-existing `reconcileRefusals` count stays exactly as it was — asserted below too).
  it('reconcileRefusalDetails carries the real reconcile-layer refusal objects, additively alongside the existing count', async () => {
    const result = await runReconcileCiHealDispatch({
      root: '/repo', repo: 'plateauapp/plateau-app',
      reconcile: () => ({
        dispatch: [],
        refusals: [{ prNumber: 2635, kind: 'owed-ci-rerun', why: "main's own CI was red" }],
      }),
      checkStaleness: FRESH,
    });
    expect(result.reconcileRefusals).toBe(1);
    expect(result.reconcileRefusalDetails).toEqual([{ prNumber: 2635, kind: 'owed-ci-rerun', why: "main's own CI was red" }]);
  });
});

// ── #4352 — the per-tick OWED-WRITE FLUSH ────────────────────────────────────────────────────────────────────────
// A fake `gh` stands in for GitHub: it serves `pr view` from a mutable PR record and appends every `pr comment`
// to that record's own thread, so "posted exactly once" is read off the same comment list a real PR would show.
describe('#4352 — runReconcileCiHealDispatch flushes owed CI-heal writes first, idempotently', () => {
  const HEAD = '1234567890abcdef1234567890abcdef12345678';
  const AUTOMATION = { login: 'web-everything', ...gqlAccount('web-everything') };
  const fakeGh = (prs, { failPosts = false } = {}) => {
    const calls = [];
    const exec = (cmd, args) => {
      calls.push(args.slice(0, 2).join(' '));
      const pr = prs[Number(args[2])];
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ state: pr.state, comments: pr.comments });
      if (args[0] === 'pr' && args[1] === 'comment') {
        if (failPosts) throw Object.assign(new Error('rate limit exceeded'), { stderr: 'API rate limit exceeded' });
        pr.comments.push({ body: args[args.indexOf('--body') + 1], author: AUTOMATION });
        return '';
      }
      throw new Error(`unexpected gh ${args.join(' ')}`);
    };
    return { calls, exec };
  };
  const owe = (dir, pr, extra = {}, now = Date.now()) => recordOwedWrite({
    repo: 'we', slug: 'web-everything/web-everything', pr, kind: 'ci-heal', headSha: HEAD,
    body: buildCiHealComment({ reason: 'red-ci', headSha: HEAD }), ...extra,
  }, { dir, now });
  const run = (dir, exec, order = [], now = Date.now()) => runReconcileCiHealDispatch({
    root: '/repo', repo: 'web-everything/web-everything', checkStaleness: FRESH,
    flushOwed: (key) => { order.push('flush'); return flushOwedWrites({ repo: key, dir, exec, now }); },
    reconcile: () => { order.push('reconcile'); return { dispatch: [], refusals: [] }; },
    dispatch: async () => { order.push('dispatch'); return {}; },
    pickFreeLanes: () => [],
    unsupportedPath: join(dir, 'unsupported.json'),
  });

  it('posts an owed comment in-process BEFORE the reconcile read, clears it, and a second tick posts nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-flush-'));
    try {
      const prs = { 2821: { state: 'OPEN', comments: [] } };
      const { calls, exec } = fakeGh(prs);
      owe(dir, 2821);
      const order = [];
      const first = await run(dir, exec, order);
      expect(order).toEqual(['flush', 'reconcile']); // flush first; never a dispatched agent
      expect(first.owedFlush.posted).toEqual([expect.objectContaining({ pr: 2821, kind: 'ci-heal', headSha: HEAD })]);
      expect(prs[2821].comments).toHaveLength(1);
      expect(readOwedWrites({ dir })).toEqual([]);
      // Re-owe the SAME write (e.g. a client-side failure that actually landed) — the head-scoped marker catches it.
      owe(dir, 2821);
      const second = await run(dir, exec);
      expect(second.owedFlush.cleared).toEqual([expect.objectContaining({ pr: 2821 })]);
      expect(prs[2821].comments).toHaveLength(1); // exactly one CI-heal comment, ever
      expect(calls.filter((c) => c === 'pr comment')).toHaveLength(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('an OLDER heal\'s marker for a different head does not satisfy the owed write — it is still posted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-flush-'));
    try {
      const older = buildCiHealComment({ reason: 'red-ci', headSha: 'f'.repeat(40) });
      const prs = { 7: { state: 'OPEN', comments: [{ body: older, author: AUTOMATION }] } };
      const { exec } = fakeGh(prs);
      owe(dir, 7);
      const out = await run(dir, exec);
      expect(out.owedFlush.posted).toHaveLength(1);
      expect(prs[7].comments).toHaveLength(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a merged or closed PR\'s owed write is dropped as moot, never posted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-flush-'));
    try {
      const prs = { 8: { state: 'MERGED', comments: [] }, 9: { state: 'CLOSED', comments: [] } };
      const { calls, exec } = fakeGh(prs);
      owe(dir, 8); owe(dir, 9);
      const out = await run(dir, exec);
      expect(out.owedFlush.dropped.map((d) => d.pr).sort()).toEqual([8, 9]);
      expect(calls).not.toContain('pr comment');
      expect(readOwedWrites({ dir })).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a still-refused post is kept (attempts bumped); a record past its bound is dropped, not retried forever', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-flush-'));
    try {
      const prs = { 10: { state: 'OPEN', comments: [] }, 11: { state: 'OPEN', comments: [] } };
      const { calls, exec } = fakeGh(prs, { failPosts: true });
      const now = Date.now();
      owe(dir, 10, {}, now);
      owe(dir, 11, {}, now - OWED_MAX_AGE_MS - 1);
      const out = await run(dir, exec, [], now);
      expect(out.owedFlush.kept).toEqual([expect.objectContaining({ pr: 10 })]);
      expect(out.owedFlush.dropped).toEqual([expect.objectContaining({ pr: 11, why: 'expired' })]);
      expect(readOwedWrites({ dir })).toEqual([expect.objectContaining({ pr: 10, attempts: 1 })]);
      expect(calls.filter((c) => c === 'pr comment')).toHaveLength(1); // the expired one never even tried
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('only flushes the tick\'s OWN repo — another repo\'s owed record is left for that repo\'s tick', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-flush-'));
    try {
      const { calls, exec } = fakeGh({});
      recordOwedWrite({ repo: 'plateau-app', slug: 'plateauapp/plateau-app', pr: 3, kind: 'ci-heal', headSha: HEAD, body: 'x' }, { dir });
      const out = await run(dir, exec);
      expect(calls).toEqual([]);
      expect(out.owedFlush).toEqual({ posted: [], cleared: [], dropped: [], kept: [] });
      expect(readOwedWrites({ dir })).toHaveLength(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('xp0lsdi quota routing boundary', () => {
  const held = { quotaState: 'exhausted', quotaResetsAt: '2026-10-04T17:31:18.942Z' };
  const quota = { now: Date.parse('2026-10-02T12:00:00Z'), readScores: () => [], readHolds: model => model.startsWith('claude-') ? held : null };
  it.each([
    ['source', ['we:src/feature.ts']], ['docs', ['we:docs/example.md']], ['config', ['we:config/example.json']],
    ['data', ['we:src/_data/example.json']], ['mixed', ['we:src/feature.ts', 'we:docs/example.md']],
  ])('excludes the held backend for %s scope while retaining full supervision', (_kind, scope) => {
    const route = routeAvailableCiHeal({ scope }, quota);
    expect(route.probationWorker.id).toBe('codex');
    expect(route.probationWorker.supervision).toBe('full');
    expect(route.probationWorker.review).toBe('full');
  });
  it('retains the native empty-scope path and refuses a held native pool', () => {
    expect(routeAvailableCiHeal({ scope: [] }, quota)).toMatchObject({ outcome: 'degraded', probationWorker: null });
    expect(routeAvailableCiHeal({ scope: [] }, { ...quota, readScores: () => [{ provider: 'claude', status: 'quota-exhausted', quotaResetsAt: held.quotaResetsAt }] }).outcome).toBe('refused');
  });
  it('refuses all held candidates, including a Gemini worker whose required Codex checker is held', () => {
    const readScores = () => [{ provider: 'codex', status: 'quota-exhausted', quotaResetsAt: held.quotaResetsAt }];
    for (const reason of ['red-ci', 'behind']) expect(routeAvailableCiHeal({ scope: ['we:src/a.ts'], reason }, { ...quota, readScores }).outcome).toBe('refused');
  });
  it('refuses unreadable hold or score evidence visibly', () => {
    expect(routeAvailableCiHeal({ scope: ['we:src/a.ts'] }, { ...quota, readHolds: () => { throw new Error('EACCES'); } })).toMatchObject({ outcome: 'refused', refusal: expect.stringContaining('EACCES') });
    expect(routeAvailableCiHeal({ scope: ['we:src/a.ts'] }, { ...quota, readScores: () => null }).outcome).toBe('refused');
  });
  it('never substitutes a probation worker for critical scope', () => {
    expect(routeAvailableCiHeal({ scope: ['we:docs/agent/platform-decisions.md'] }, quota).probationWorker).toBeNull();
  });
  it('does not dispatch after a routing refusal, and releases only its acquired claim', async () => {
    const { calls, sinks } = recordingSink(); const releases = [];
    const result = await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks, claimOwner: 'own-attempt',
      acquireClaim: () => ({ ok: true }), releaseClaim: args => releases.push(args),
      routeHeal: () => ({ outcome: 'refused', refusal: 'all eligible backends held' }) });
    expect(result).toEqual({ held: true, reason: 'all eligible backends held' });
    expect(calls).toEqual([]);
    expect(releases).toEqual([expect.objectContaining({ owner: 'own-attempt', kind: 'ci-heal' })]);
  });
  it('passes the routeHeal decision to the sink as `routing` for red-ci, behind and codeql heals (x8cnbii review)', async () => {
    const route = { outcome: 'ok', probationWorker: { id: 'codex', supervision: 'full' }, policyRoute: 'p' };
    for (const reason of ['red-ci', 'behind', 'codeql']) {
      const { calls, sinks } = recordingSink();
      await dispatchCiHeal({ ...PLANNED, reason, codeql: { alerts: [] } }, { readBrief: () => TEMPLATE, sinks, routeHeal: () => route });
      expect(calls).toHaveLength(1);
      // only a codeql heal forces the native worker (the probation prompt does not carry the alert); the pick is
      // cleared on `routing` too, since the sink falls back to `routing.probationWorker` (PR #5082 review)
      expect(calls[0].routing).toEqual(reason === 'codeql' ? { ...route, probationWorker: null } : route);
      expect(calls[0].probationWorker).toEqual(reason === 'codeql' ? null : route.probationWorker);
    }
  });
  it('keeps a brief-only heal off the probation worker as the sink resolves it (PR #5082 review)', async () => {
    const route = { outcome: 'ok', probationWorker: { id: 'codex', supervision: 'full' }, policyRoute: 'p' };
    // The sink's own resolution (dispatch-lane-io.mjs): the direct pick, else the routing record's.
    const sinkWorker = p => p?.probationWorker ?? p?.routing?.probationWorker ?? null;
    for (const planned of [{ ...PLANNED, reason: 'codeql', codeql: { alerts: [] } }, { ...PLANNED, owedMainRule: { check: 'test', nums: [5994] } }]) {
      const { calls, sinks } = recordingSink();
      await dispatchCiHeal(planned, { readBrief: () => TEMPLATE, sinks, routeHeal: () => route });
      expect(sinkWorker(calls[0])).toBeNull();
      expect(calls[0].routing.policyRoute).toBe('p');
    }
    const { calls, sinks } = recordingSink();
    await dispatchCiHeal(PLANNED, { readBrief: () => TEMPLATE, sinks, routeHeal: () => route });
    expect(sinkWorker(calls[0])).toEqual(route.probationWorker);
  });
  it('blocks direct retry while an earlier attempt has unpublished accounting', async () => {
    const { calls, sinks } = recordingSink();
    expect(await dispatchCiHeal(PLANNED, { sinks, pollAttempts: () => [{ status: 'unresolved', error: 'publication failed' }] })).toEqual({ held: true, reason: 'publication failed' });
    expect(calls).toEqual([]);
  });
});

describe('xng7q1p retry reservation and restart soak', () => {
  const evidence = () => ({ eligible: true, repo: 'web-everything/web-everything', pr: 3415, head: 'a'.repeat(40), signature: 'unit-timeout',
    failures: [{ path: 'scripts/operations/__tests__/priority-sync.test.mjs', name: 'registration', kind: 'test-timeout' }],
    jobs: [{ run: 10, job: 20, attempt: 1, url: 'https://github.com/web-everything/web-everything/actions/runs/10/job/20' }] });
  const observe = (e, j) => ({ repo: e.repo, head: e.head, runHead: e.head, open: true, run: j.run,
    job: j.job, jobRun: j.run, attempt: j.attempt, jobAttempt: j.attempt, status: 'completed', conclusion: 'failure' });
  async function harness(fn) {
    const dir = mkdtempSync(join(tmpdir(), 'timeout-retry-'));
    try {
      mkdirSync(join(dir, 'backlog'));
      await fn(dir);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const t0 = Date.parse('2026-10-01T00:00:00.000Z');
  const readState = (dir, e) => JSON.parse(readFileSync(join(dir, `${timeoutKey(e)}.json`), 'utf8'));
  async function reservePending(dir, e) {
    await dispatchTimeoutRetry(e, { dir, repo: e.repo, now: () => t0,
      effects: { observe, request: () => ({ status: 'ambiguous' }) } });
  }
  const healPass = (dir, e, options = {}) => runReconcileCiHealDispatch({
    root: dir, repo: e.repo, checkStaleness: FRESH, now: () => t0 + 40 * 60_000,
    reconcile: () => ({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: e.pr, headRefOid: e.head, headRefName: 'lane/retry' }], refusals: [] }),
    flushOwed: () => ({}), flushTimeouts: async () => [], pollAttempts: () => [],
    unsupportedPath: join(dir, 'unsupported'), resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
    pickFreeLanes: () => [3], salvage: async () => null, currentBuild: () => null,
    resolveProfile: () => ({ capabilities: { ciHeal: true }, lanePoolRepo: dir }),
    fixLoop: { killed: () => false, readRows: () => [], append: async () => {} },
    fixConfig: { maxSessions: 3, windowHours: 6, hold: true },
    dispatch: async planned => ({ pr: planned.pr, sessionSlug: 'test-heal' }),
    timeoutHold: args => readTimeoutHold({ ...args, dir }),
    ...options,
  });
  it.each([
    ['malformed JSON', '{'],
    ['invalid state structure', JSON.stringify({ version: 1, evidence: {}, requests: {} })],
  ])('ordinary budget reads fail closed on corrupt timeout state: %s', async (_name, bytes) => harness(async dir => {
    const e = evidence();
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), bytes);
    expect(readTimeoutBudget({ ...e, dir })).toMatchObject({ pending: true,
      reason: expect.stringContaining('timeout-state-unreadable:') });
    expect(readTimeoutHold({ ...e, dir })).toMatchObject({ status: 'refused',
      reason: 'timeout-retry-needs-human', why: expect.stringContaining('timeout-state-unreadable:') });
    const dispatch = vi.fn(); const expireLost = vi.fn();
    const out = await healPass(dir, e, { dispatch, expireLost });
    expect(out.refusals).toContainEqual(expect.objectContaining({ pr: e.pr,
      kind: 'timeout-retry-needs-human', why: expect.stringContaining('timeout-state-unreadable:') }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(expireLost).not.toHaveBeenCalled();
  }));
  it('the mechanical pass preserves the human refusal kind and diagnostic reason', async () => harness(async dir => {
    const e = evidence(); const why = 'retired pending request needs your decision';
    const retryTimeout = vi.fn(async () => ({ status: 'refused', reason: 'timeout-retry-needs-human', why }));
    const out = await healPass(dir, e, { retryTimeout,
      reconcile: () => ({ dispatch: [{ kind: 'ci-timeout-rerun', prNumber: e.pr, timeoutRetry: e }], refusals: [] }),
    });
    expect(retryTimeout).toHaveBeenCalledTimes(1);
    expect(out.dispatched).toEqual([]);
    expect(out.refusals).toEqual([{ pr: e.pr, kind: 'timeout-retry-needs-human', status: 'refused',
      reason: 'timeout-retry-needs-human', why }]);
  }));
  it('ordinary budget reads expose retired pending markers without losing their spent budget', async () => harness(async dir => {
    const e = evidence();
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify({ version: 1, evidence: e,
      retired: { reason: 'pr-closed' }, requests: [
        { id: 0, status: 'expired' }, { id: 1, status: 'pending', reservedAt: new Date(t0).toISOString() },
      ] }));
    expect(readTimeoutBudget({ ...e, dir })).toMatchObject({ pending: true, confirmed: 1,
      retired: true, reason: expect.stringContaining('timeout-state-retired:pr-closed') });
    expect(readTimeoutHold({ ...e, dir })).toMatchObject({ reason: 'timeout-retry-needs-human',
      why: expect.stringContaining('timeout-state-retired:pr-closed') });
  }));
  it('runReconcileCiHealDispatch expires a lost marker, re-reads the hold and dispatches ci-heal', async () => harness(async dir => {
    const e = evidence(); await reservePending(dir, e);
    const state = readState(dir, e);
    state.requests.push(...[1, 2].map(id => ({ id, target: e.jobs[0], status: 'expired' })));
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify(state));
    const plan = planReconcile({ prs: [{ number: e.pr, headRefOid: e.head, headRefName: 'lane/retry',
      labels: [], comments: [], statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
      timeoutRetry: e, timeoutRetryBudget: readTimeoutBudget({ ...e, dir }),
    }], requiredChecks: ['test'], now: t0 + 40 * 60_000 });
    expect(plan.dispatch.map(row => row.kind)).toEqual(['ci-heal']);
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    const timeoutHold = vi.fn(args => readTimeoutHold({ ...args, dir }));
    const expireLost = vi.fn(args => expireLostPending({ ...args, dir, effects: { observe } }));
    const out = await healPass(dir, e, { timeoutHold, expireLost, reconcile: () => plan });
    expect(expireLost).toHaveBeenCalledOnce();
    expect(timeoutHold).toHaveBeenCalledTimes(2);
    expect(readState(dir, e).requests[0].status).toBe('expired');
    expect(out.refusals).toEqual([]);
    expect(out.dispatched).toEqual([expect.objectContaining({ pr: e.pr })]);
  }));
  it.each(['retired-aged-out', 'retired-pr-closed', 'observe-throws', 'unbound', 'job-in-progress', 'legacy-unstamped', 'future-stamp'])
  ('non-expiring state %s past the deadline emits a needs-human escalation', async variant => harness(async dir => {
    const e = evidence(); await reservePending(dir, e);
    const state = readState(dir, e);
    if (variant.startsWith('retired-')) state.retired = { reason: variant.slice(8) };
    if (variant === 'legacy-unstamped') delete state.requests[0].reservedAt;
    if (variant === 'future-stamp') state.requests[0].reservedAt = new Date(t0 + 24 * 3_600_000).toISOString();
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify(state));
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    const poll = (...args) => {
      if (variant === 'observe-throws') throw Error('observation unavailable');
      return { ...observe(...args), ...(variant === 'unbound' ? { runHead: 'other' } : {}),
        ...(variant === 'job-in-progress' ? { status: 'in_progress' } : {}) };
    };
    const out = await healPass(dir, e, { expireLost: args => expireLostPending({ ...args, dir, effects: { observe: poll } }) });
    expect(out.dispatched).toEqual([]);
    expect(readState(dir, e).requests[0].status).toBe('pending');
    expect(out.refusals).toContainEqual(expect.objectContaining({ kind: 'timeout-retry-needs-human', why: expect.stringContaining('needs your decision') }));
    if (variant === 'observe-throws') expect(out.refusals[0].why).toContain('observation unavailable');
  }));
  it.each([
    ['in-progress', { status: 'in_progress' }], ['queued', { status: 'queued' }], ['newer attempt', { attempt: 2 }],
    ['unknown attempt', { attempt: undefined }], ['invalid attempt', { attempt: 0 }],
    ['wrong repo', { repo: 'other/repo' }], ['moved PR head', { head: 'other' }], ['wrong run head', { runHead: 'other' }],
    ['wrong run', { run: 11 }], ['wrong job', { job: 21 }], ['wrong job run', { jobRun: 11 }], ['closed PR', { open: false }],
  ])('expireLostPending preserves pending on %s evidence', async (_name, over) => harness(async dir => {
    const e = evidence(); await reservePending(dir, e);
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    expect(await expireLostPending({ ...e, dir, now: () => t0 + 40 * 60_000,
      effects: { observe: (...args) => ({ ...observe(...args), ...over }) } })).toBe(0);
    expect(readState(dir, e).requests[0].status).toBe('pending');
  }));
  it.each(['observe-throws', 'unbound', 'running', 'unknown-attempt', 'retired'])
  ('mechanical retry also escalates an old %s pending marker without sending a request', async variant => harness(async dir => {
    const e = evidence(); await reservePending(dir, e);
    if (variant === 'retired') {
      const state = readState(dir, e); state.retired = { reason: 'aged-out' };
      writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify(state));
    }
    const request = vi.fn();
    const poll = (...args) => {
      if (variant === 'observe-throws') throw Error('unavailable');
      return { ...observe(...args), ...(variant === 'unbound' ? { runHead: 'other' } : {}),
        ...(variant === 'running' ? { status: 'in_progress' } : {}),
        ...(variant === 'unknown-attempt' ? { attempt: undefined } : {}) };
    };
    expect(await dispatchTimeoutRetry(e, { dir, repo: e.repo, now: () => t0 + 40 * 60_000, effects: { observe: poll, request } }))
      .toMatchObject({ reason: 'timeout-retry-needs-human', why: expect.stringContaining('needs your decision') });
    expect(readState(dir, e).requests[0].status).toBe('pending');
    expect(request).not.toHaveBeenCalled();
  }));
  it('expiry reports corrupt files separately and still expires a valid legacy marker', async () => harness(async dir => {
    const e = evidence();
    writeFileSync(join(dir, 'a-corrupt.json'), '{');
    const path = join(dir, 'z-legacy.json');
    writeFileSync(path, JSON.stringify({ version: 1, evidence: e, requests: [{ id: 0, target: e.jobs[0],
      status: 'pending', reservedAt: new Date(t0).toISOString() }] }));
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await expireLostPending({ ...e, dir, now: () => t0 + 40 * 60_000, effects: { observe } })).toBe(1);
      expect(JSON.parse(readFileSync(path, 'utf8')).requests[0].status).toBe('expired');
      expect(errors.mock.calls.flat().join(' ')).toContain('a-corrupt.json');
    } finally { errors.mockRestore(); }
  }));
  it('expiry continues after an observation error and reports it after processing the other legacy marker', async () => harness(async dir => {
    const e = evidence();
    const paths = ['a-unknown.json', 'b-lost.json'].map(name => join(dir, name));
    paths.forEach((path, id) => writeFileSync(path, JSON.stringify({ version: 1, evidence: e, requests: [{
      id: 0, target: { ...e.jobs[0], job: 20 + id }, status: 'pending', reservedAt: new Date(t0).toISOString(),
    }] })));
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    await expect(expireLostPending({ ...e, dir, now: () => t0 + 40 * 60_000, effects: { observe: (ev, job) => {
      if (job.job === 20) throw Error('first marker unavailable');
      return observe(ev, job);
    } } })).rejects.toThrow('first marker unavailable');
    expect(paths.map(path => JSON.parse(readFileSync(path, 'utf8')).requests[0].status)).toEqual(['pending', 'expired']);
  }));
  it('expiry re-reads under the lock and never demotes a concurrently confirmed request', async () => harness(async dir => {
    const e = evidence(); await reservePending(dir, e);
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    expect(await expireLostPending({ ...e, dir, now: () => t0 + 40 * 60_000, effects: { observe: (...args) => {
      const state = readState(dir, e); state.requests[0].status = 'confirmed';
      writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify(state));
      return observe(...args);
    } } })).toBe(0);
    expect(readState(dir, e).requests[0].status).toBe('confirmed');
  }));
  it.each(['confirmed', 'rejected', 'ambiguous'])('a delayed %s API response cannot overwrite an expired reservation', async status => harness(async dir => {
    const e = evidence(); const fileFollowup = vi.fn();
    await dispatchTimeoutRetry(e, { dir, repo: e.repo, now: () => t0, fileFollowup,
      effects: { observe, request: async () => {
        const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
        expect(await expireLostPending({ ...e, dir, now: () => t0 + 40 * 60_000, effects: { observe } })).toBe(1);
        return { status };
      } } });
    expect(readState(dir, e).requests[0].status).toBe('expired');
    expect(readTimeoutBudget({ ...e, dir })).toMatchObject({ confirmed: 1, expired: 1, pending: false });
    expect(fileFollowup).not.toHaveBeenCalled();
  }));
  it('the dispatcher refuses two expired requests at its own cap without sending another request', async () => harness(async dir => {
    const e = evidence(); const request = vi.fn(); const fileFollowup = vi.fn();
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify({ version: 1, evidence: e,
      requests: [0, 1].map(id => ({ id, target: e.jobs[0], status: 'expired' })) }));
    expect(await dispatchTimeoutRetry(e, { dir, repo: e.repo, effects: { observe, request }, fileFollowup }))
      .toMatchObject({ reason: 'timeout-retries-exhausted' });
    expect(request).not.toHaveBeenCalled();
    expect(fileFollowup).not.toHaveBeenCalled();
  }));
  // RERUN-PENDING-EXPIRY: a lost pending marker is expired through the one writer, counts toward the cap, and never holds forever.
  it('a lost pending request (job completed, no new attempt, past the window) is expired and counts toward the cap', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const opts = { dir, repo: e.repo, effects: { observe, request: () => ({ status: 'ambiguous' }) } };
    expect(await dispatchTimeoutRetry(e, { ...opts, now: () => t0 + 20 * 60_000 })).toMatchObject({ reason: 'retry-outcome-pending' });
    expect(readState(dir, e).requests[0].status).toBe('pending');
    // the evidenced job still running is not proof the request was lost, however old
    const running = { ...opts, effects: { ...opts.effects, observe: (...a) => ({ ...observe(...a), status: 'in_progress' }) } };
    expect(await dispatchTimeoutRetry(e, { ...running, now: () => t0 + 90 * 60_000 })).toMatchObject({ reason: 'timeout-retry-needs-human' });
    expect(await dispatchTimeoutRetry(e, { ...opts, now: () => t0 + 40 * 60_000 })).toMatchObject({ reason: 'retry-expired-replan' });
    expect(readState(dir, e).requests[0]).toMatchObject({ status: 'expired', expiredReason: expect.any(String) });
    expect(readTimeoutBudget({ ...e, dir })).toMatchObject({ confirmed: 1, expired: 1, pending: false });
  }));
  it('expired spends the cap but never files a card as confirmed during follow-up flushing', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const path = join(dir, `${timeoutKey(e)}.json`);
    const state = readState(dir, e); state.requests[0].status = 'expired'; writeFileSync(path, JSON.stringify(state));
    state.requests.push({ id: 1, target: e.jobs[0], status: 'expired' }); writeFileSync(path, JSON.stringify(state));
    const fileFollowup = vi.fn();
    await flushTimeoutFollowups({ dir, repo: e.repo, effects: { observe }, fileFollowup, now: () => t0 });
    expect(fileFollowup).not.toHaveBeenCalled();
    expect(readState(dir, e).requests.map((r) => r.status)).toEqual(['expired', 'expired']);
  }));
  it('the ci-heal path expires a lost pending marker instead of being wedged by it (exhausted budget)', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const { expireLostPending } = await import('../ci-heal-pr-dispatch.mjs');
    const args = { dir, repo: e.repo, pr: e.pr, head: e.head, effects: { observe } };
    expect(await expireLostPending({ ...args, now: () => t0 + 60_000 })).toBe(0);
    expect(await expireLostPending({ ...args, now: () => t0 + 40 * 60_000 })).toBe(1);
    expect(readTimeoutHold({ ...e, dir })).toBeNull();
  }));
  it('a closed-PR pending reservation stops being polled after one observation', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const poll = vi.fn((...args) => ({ ...observe(...args), open: false }));
    for (let tick = 0; tick < 3; tick++) {
      expect(await flushTimeoutFollowups({ dir, repo: e.repo, effects: { observe: poll }, now: () => t0 }))
        .toEqual([expect.objectContaining({ retired: 'pr-closed' })]);
    }
    expect(poll).toHaveBeenCalledTimes(1);
    expect(readState(dir, e)).toMatchObject({ retired: { reason: 'pr-closed', at: new Date(t0).toISOString() },
      requests: [{ status: 'pending', reservedAt: new Date(t0).toISOString() }] });
  }));
  it('a pending reservation older than the cap is retired without a GitHub read', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const poll = vi.fn(observe);
    const now = t0 + TIMEOUT_PENDING_MAX_AGE_MS + 1;
    await flushTimeoutFollowups({ dir, repo: e.repo, effects: { observe: poll }, now: () => now });
    expect(poll).not.toHaveBeenCalled();
    expect(readState(dir, e)).toMatchObject({ retired: { reason: 'aged-out', at: new Date(now).toISOString() },
      requests: [{ status: 'pending' }] });
  }));
  it('an open, young pending reservation is still polled every tick', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const poll = vi.fn(observe);
    for (const age of [0, 1, TIMEOUT_PENDING_MAX_AGE_MS]) {
      await flushTimeoutFollowups({ dir, repo: e.repo, effects: { observe: poll }, now: () => t0 + age });
    }
    expect(poll).toHaveBeenCalledTimes(3);
    expect(readState(dir, e).retired).toBeUndefined();
  }));
  it('a legacy pending entry without reservedAt gets stamped, then ages out', async () => harness(async (dir) => {
    const e = evidence();
    writeFileSync(join(dir, `${timeoutKey(e)}.json`), JSON.stringify({ version: 1, evidence: e,
      requests: [{ id: 0, target: e.jobs[0], status: 'pending' }] }));
    const poll = vi.fn(observe);
    const opts = { dir, repo: e.repo, effects: { observe: poll } };
    await flushTimeoutFollowups({ ...opts, now: () => t0 });
    expect(poll).toHaveBeenCalledTimes(1);
    expect(readState(dir, e).requests[0].reservedAt).toBe(new Date(t0).toISOString());
    await flushTimeoutFollowups({ ...opts, now: () => t0 + TIMEOUT_PENDING_MAX_AGE_MS + 1 });
    expect(poll).toHaveBeenCalledTimes(1);
    expect(readState(dir, e)).toMatchObject({ retired: { reason: 'aged-out' }, requests: [{ status: 'pending' }] });
  }));
  it('a retired state keeps the heal hold with an explicit needs-human reason', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    await flushTimeoutFollowups({ dir, repo: e.repo, now: () => t0,
      effects: { observe: (...args) => ({ ...observe(...args), open: false }) } });
    expect(readTimeoutHold({ ...e, dir, now: () => t0 })).toEqual({ status: 'refused', reason: 'timeout-retry-needs-human',
      why: `PR #${e.pr}: timeout retry needs your decision — timeout-state-retired:pr-closed; no further rerun or heal is safe` });
    expect(readTimeoutBudget({ ...e, dir })).toEqual({ confirmed: 0, rejected: 0, pending: true,
      pendingSince: new Date(t0).toISOString(), retired: true, reason: 'timeout-state-retired:pr-closed' });
  }));
  it('confirms the last closed-PR observation and still retries owed filing after retirement', async () => harness(async (dir) => {
    const e = evidence(); await reservePending(dir, e);
    const path = join(dir, `${timeoutKey(e)}.json`);
    const state = readState(dir, e);
    state.requests.push({ id: 1, target: e.jobs[0], status: 'confirmed' });
    state.card = { payload: { num: '4714' }, filed: false };
    writeFileSync(path, JSON.stringify(state));
    const poll = vi.fn((...args) => ({ ...observe(...args), open: false, attempt: 2 }));
    const fileFollowup = vi.fn().mockRejectedValueOnce(new Error('try again')).mockResolvedValue(undefined);
    for (let tick = 0; tick < 100; tick++) {
      await flushTimeoutFollowups({ dir, repo: e.repo, effects: { observe: poll }, fileFollowup, now: () => t0 });
    }
    expect(poll).toHaveBeenCalledTimes(1);
    expect(fileFollowup).toHaveBeenCalledTimes(2);
    expect(readState(dir, e)).toMatchObject({ retired: { reason: 'pr-closed' },
      requests: [{ status: 'confirmed' }, { status: 'confirmed' }], card: { filed: true } });
  }));
  it('100 concurrent ticks/restarts spend exactly two requests, one card, and no third request', async () => harness(async (dir) => {
    const e = evidence(); let requests = 0; let cards = 0;
    const opts = { dir, root: dir, repo: e.repo, effects: { observe, request: async () => { requests++; return { status: 'confirmed' }; } },
      fileFollowup: async () => { cards++; } };
    await Promise.all(Array.from({ length: 50 }, () => dispatchTimeoutRetry(e, opts)));
    expect(requests).toBe(1); expect(cards).toBe(0);
    const next = { ...e, jobs: [{ ...e.jobs[0], job: 21, attempt: 2 }] };
    await dispatchTimeoutRetry(next, opts);
    await Promise.all(Array.from({ length: 50 }, () => dispatchTimeoutRetry(next, opts)));
    expect(requests).toBe(2); expect(cards).toBe(1);
    const exhausted = await dispatchTimeoutRetry({ ...next, jobs: [{ ...next.jobs[0], job: 22, attempt: 3 }] }, opts);
    expect(exhausted).toMatchObject({ reason: 'timeout-retries-exhausted', card: expect.any(String) });
    expect(requests).toBe(2);
  }));
  it('preserves legacy signature spend when initializing the per-head ledger', async () => harness(async (dir) => {
    const e = evidence();
    for (let i = 0; i < 2; i++) writeFileSync(join(dir, `legacy-${i}.json`), JSON.stringify({ version: 1,
      evidence: { ...e, signature: `old-${i}` }, requests: [{ id: 0, target: { ...e.jobs[0], job: 20 + i }, status: 'confirmed' }] }));
    expect(readTimeoutBudget({ ...e, dir })).toEqual({ confirmed: 2, rejected: 0, pending: false });
    expect(await dispatchTimeoutRetry(e, { dir, root: dir, repo: e.repo, fileFollowup: async () => {},
      effects: { observe, request: () => { throw new Error('budget already spent'); } } }))
      .toMatchObject({ reason: 'timeout-retries-exhausted' });
    expect(readTimeoutBudget({ ...e, dir })).toEqual({ confirmed: 2, rejected: 0, pending: false });
  }));
  it('different signatures on one head share two requests and a new head receives a fresh budget', async () => harness(async (dir) => {
    const e = evidence(); let requests = 0;
    const opts = { dir, root: dir, repo: e.repo, effects: { observe, request: () => { requests++; return { status: 'confirmed' }; } }, fileFollowup: async () => {} };
    for (let i = 0; i < 5; i++) {
      const result = await dispatchTimeoutRetry({ ...e, signature: `failure-set-${i}`, jobs: [{ ...e.jobs[0], job: 20 + i, attempt: 1 + i }] }, opts);
      expect(result.status).toBe(i < 2 ? 'requested' : 'refused');
    }
    expect(requests).toBe(2);
    expect(readTimeoutBudget({ ...e, dir })).toEqual({ confirmed: 2, rejected: 0, pending: false });
    expect(await dispatchTimeoutRetry({ ...e, head: 'b'.repeat(40) }, opts)).toMatchObject({ status: 'requested' });
    expect(requests).toBe(3);
  }));
  it.each(['confirmed', 'ambiguous'])('planner and dispatch reach a terminal action after %s requests', async (status) => harness(async (dir) => {
    const e = evidence(); let requests = 0;
    const opts = { dir, root: dir, repo: e.repo, effects: { observe, request: () => { requests++; return { status }; } }, fileFollowup: async () => {} };
    let lastPlan;
    for (let tick = 0; tick < 5; tick++) {
      const next = { ...e, signature: `failure-${tick}`, jobs: [{ ...e.jobs[0], job: 20 + tick, attempt: 1 + tick }] };
      const pr = { number: e.pr, headRefOid: e.head, state: 'OPEN', labels: [], comments: [],
        statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: `https://github.com/${e.repo}/actions/runs/10/job/20` }] };
      const prs = enrichPrsWithTimeoutEvidence([pr], { repo: e.repo, enabled: true, read: () => next,
        readBudget: (identity) => readTimeoutBudget({ ...identity, dir }) });
      lastPlan = planReconcile({ prs, requiredChecks: ['test'] });
      await healPass(dir, e, { reconcile: () => lastPlan, pickFreeLanes: () => [],
        retryTimeout: (entry) => dispatchTimeoutRetry(entry, opts),
        dispatch: () => { throw new Error('no lane available'); } });
    }
    expect(requests).toBe(status === 'confirmed' ? 2 : 1);
    if (status === 'confirmed') expect(lastPlan.dispatch.map((row) => row.kind)).toEqual(['ci-heal']);
    else {
      expect(lastPlan.dispatch).toEqual([]);
      expect(lastPlan.notes).toContainEqual(expect.objectContaining({ kind: 'timeout-retry-needs-human' }));
    }
  }));
  it('ambiguous API outcomes stay reserved until a newer attempt is observed', async () => harness(async (dir) => {
    const e = evidence(); let requests = 0; let attempt = 1;
    const opts = { dir, repo: e.repo, effects: { observe: (ev, j) => ({ ...observe(ev, j), attempt }),
      request: () => { requests++; throw new Error('connection lost after write'); } } };
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-outcome-pending' });
    for (let i = 0; i < 20; i++) await dispatchTimeoutRetry(e, opts);
    expect(requests).toBe(1);
    attempt = 2;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-reconciled-wait-for-evidence' });
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'waiting-for-new-attempt' });
    expect(requests).toBe(1);
  }));
  it('separate processes contend on the same durable reservation without duplicate delivery', async () => harness(async (dir) => {
    const e = evidence();
    const program = `
      import { dispatchTimeoutRetry } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'scripts/operations/ci-heal-pr-dispatch.mjs')).href)};
      import { appendFileSync } from 'node:fs';
      const evidence = ${JSON.stringify(e)};
      const effects = {
        observe: (e, j) => ({ repo: e.repo, head: e.head, runHead: e.head, open: true,
          run: j.run, job: j.job, jobRun: j.run, attempt: j.attempt, jobAttempt: j.attempt, status: 'completed', conclusion: 'failure' }),
        request: async () => { appendFileSync(${JSON.stringify(join(dir, 'deliveries'))}, 'request\\n');
          await new Promise(r => setTimeout(r, 100)); return {status: 'confirmed'}; }
      };
      for (let i = 0; i < 5; i++) await dispatchTimeoutRetry(evidence, {dir: ${JSON.stringify(dir)}, repo: evidence.repo, effects});
    `;
    await Promise.all(Array.from({ length: 3 }, () => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', program], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (b) => { stderr += b; });
      child.on('error', reject);
      child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(stderr)));
    })));
    expect(readFileSync(join(dir, 'deliveries'), 'utf8')).toBe('request\n');
  }), 30_000);
  it('explicit rejected requests spend no successful budget and never heal', async () => harness(async (dir) => {
    const e = evidence(); let reject = true;
    const opts = { dir, repo: e.repo, effects: { observe, request: () => ({ status: reject ? 'rejected' : 'confirmed' }) } };
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-api-rejected' });
    reject = false;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ status: 'requested' });
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'waiting-for-new-attempt' });
  }));
  it('owed filing retries independently after CI passes and never reallocates its card identity', async () => harness(async (dir) => {
    const e = evidence(); const ids = []; let reject = true;
    const fileFollowup = vi.fn(async (p) => { ids.push(p.num); if (reject) throw new Error('disk unavailable'); });
    const opts = { dir, root: dir, repo: e.repo, fileFollowup, effects: { observe, request: () => ({ status: 'confirmed' }) } };
    await dispatchTimeoutRetry(e, opts);
    await dispatchTimeoutRetry({ ...e, jobs: [{ ...e.jobs[0], job: 21, attempt: 2 }] }, opts);
    const payload = readState(dir, e).card.payload;
    expect(payload.num).toMatch(/^x[0-9a-z]{6}$/);
    expect(payload.content).not.toContain('bornAs:');
    expect(readState(dir, e).card).toMatchObject({ filed: false, error: 'disk unavailable' });
    reject = false;
    await flushTimeoutFollowups(opts);
    await flushTimeoutFollowups(opts);
    expect(ids).toHaveLength(2); expect(new Set(ids).size).toBe(1);
    expect(ids).toEqual([payload.num, payload.num]);
    expect(fileFollowup.mock.calls[1][0]).toEqual(fileFollowup.mock.calls[0][0]);
    expect(fileFollowup.mock.calls[0][0]).toEqual(payload);
    expect(payload.abs).toBe(join(dir, 'backlog', `${payload.num}-investigate-timeout-retries-for-pr-3415-at-aaaaaaaa.md`));
    expect(readState(dir, e).card).toMatchObject({ filed: true, payload });
    expect(allocateCardNumber).not.toHaveBeenCalled();
  }));
  it('refuses stale heads and nonterminal jobs; a newly evidenced head gets a fresh budget', async () => harness(async (dir) => {
    const e = evidence(); let requests = 0;
    const effects = { observe: (ev, j) => ({ ...observe(ev, j), head: 'b'.repeat(40) }), request: () => { requests++; return { status: 'confirmed' }; } };
    expect(await dispatchTimeoutRetry(e, { dir, repo: e.repo, effects })).toMatchObject({ reason: 'stale-head-or-job' });
    expect(requests).toBe(0);
    const fresh = { ...e, head: 'b'.repeat(40) };
    expect(await dispatchTimeoutRetry(fresh, { dir, repo: e.repo, effects })).toMatchObject({ status: 'requested' });
    expect(requests).toBe(1);
  }));
  it('releases a fresh reservation when observation fails before any request is sent, so the next tick can retry', async () => harness(async (dir) => {
    const e = evidence(); let fail = true; let requests = 0;
    const effects = {
      observe: (ev, j) => { if (fail) throw new Error('github 502'); return observe(ev, j); },
      request: () => { requests++; return { status: 'confirmed' }; },
    };
    const opts = { dir, repo: e.repo, effects };
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-observation-unknown:github 502' });
    expect(requests).toBe(0);
    fail = false;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ status: 'requested' });
    expect(requests).toBe(1);
  }));
  it('releases a fresh reservation when the observed job is stale or closed, before any request is sent', async () => harness(async (dir) => {
    const e = evidence(); let stale = true; let requests = 0;
    const effects = {
      observe: (ev, j) => (stale ? { ...observe(ev, j), open: false } : observe(ev, j)),
      request: () => { requests++; return { status: 'confirmed' }; },
    };
    const opts = { dir, repo: e.repo, effects };
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'stale-head-or-job' });
    expect(requests).toBe(0);
    stale = false;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ status: 'requested' });
    expect(requests).toBe(1);
  }));
  it('an observation failure on an ALREADY-pending (sent, ambiguous) reservation never releases it', async () => harness(async (dir) => {
    const e = evidence(); let broken = false;
    const effects = {
      observe: (ev, j) => { if (broken) throw new Error('github 502'); return observe(ev, j); },
      request: () => ({ status: 'ambiguous', reason: 'timeout' }),
    };
    const opts = { dir, repo: e.repo, effects };
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-outcome-pending' });
    broken = true;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-observation-unknown:github 502' });
    broken = false;
    expect(await dispatchTimeoutRetry(e, opts)).toMatchObject({ reason: 'retry-outcome-pending' });
  }));
  it('GitHub effect names the repository and confirms only HTTP 201', async () => {
    const calls = [];
    const e = evidence();
    const effects = timeoutGithubEffects({ exec: (_cmd, args) => { calls.push(args); return 'HTTP/2.0 201 Created\n\n'; } });
    expect(effects.request(e, e.jobs[0])).toEqual({ status: 'confirmed' });
    expect(calls[0]).toContain('repos/web-everything/web-everything/actions/jobs/20/rerun');
    expect(timeoutGithubEffects({ exec: () => '' }).request(e, e.jobs[0])).toEqual({ status: 'ambiguous' });
  });
});

describe('credential-latch:', () => {
  const message = 'gh: Resource not accessible by integration (HTTP 403)';
  const at = Date.parse('2026-11-30T00:43:08Z');
  const evidence = () => ({ eligible: true, repo: 'fixture/credential-replay', pr: 7685,
    head: 'ac0b2d2d'.padEnd(40, '0'), signature: 'main-pending-hold',
    variant: 'stale-ci-rerun', infraCancelled: true, cap: 1,
    jobs: [{ run: 46327470982, job: 141549475234, attempt: 1 }] });
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'credential-refusal-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const statePath = e => join(dir, `${timeoutKey(e)}.json`);
  const state = e => JSON.parse(readFileSync(statePath(e), 'utf8'));
  const store = (e, requests) => writeFileSync(statePath(e), JSON.stringify({ version: 1, evidence: e, requests }));
  const budget = (e, now = at) => readTimeoutBudget({ ...e, dir, now });
  function fixture(e, { stderr = message, attempt = e.jobs[0].attempt, job = e.jobs[0].job } = {}) {
    const target = e.jobs[0];
    const exec = vi.fn((command, args, opts) => {
      expect(command).toBe('gh');
      expect(opts).toMatchObject({ encoding: 'utf8', timeout: 30_000 });
      const endpoint = args.at(-1);
      const prefix = `repos/${e.repo}`;
      if (args.includes('POST')) {
        expect(endpoint).toBe(`${prefix}/actions/runs/${target.run}/rerun-failed-jobs`);
        if (stderr !== null) throw Object.assign(new Error('GitHub refused'), { stderr });
        return 'HTTP/2.0 201 Created\n\n';
      }
      if (endpoint === `${prefix}/pulls/${e.pr}`) return JSON.stringify({ state: 'open', head: { sha: e.head } });
      if (endpoint === `${prefix}/actions/jobs/${target.job}`) return JSON.stringify({ id: job, run_id: target.run,
        run_attempt: attempt, status: 'completed', conclusion: 'failure' });
      if (endpoint === `${prefix}/actions/runs/${target.run}`) return JSON.stringify({ id: target.run,
        head_sha: e.head, run_attempt: attempt, repository: { full_name: e.repo } });
      throw new Error(`unexpected fake GitHub call: ${JSON.stringify(args)}`);
    });
    const opts = { repo: e.repo, dir, root: dir, now: () => at, effects: timeoutGithubEffects({ exec }) };
    return { exec, opts };
  }
  const review = (e, opts) => dispatchTimeoutRetry(e, { ...opts, caller: 'review-daemon' });
  // The planner takes a constellation key; retry evidence and its injected GitHub IO take a slug.
  const plan = e => planReconcile({ repo: 'we', now: at, staleCiRerun: 'once-per-head', requiredChecks: ['merge-gate'],
    prs: [{ number: e.pr, state: 'OPEN', headRefOid: e.head, headRefName: 'lane/credential-fixture', labels: [], comments: [],
      statusCheckRollup: [{ name: 'merge-gate', status: 'COMPLETED', conclusion: 'FAILURE' }],
      mainGreenNow: { red: false, sha: 'b'.repeat(40) }, owedCiRerunRetry: e, timeoutRetryBudget: budget(e) }] });

  it('#7685 replay records the review refusal and leaves one worker retry', async () => {
    const e = evidence();
    const result = await review(e, fixture(e).opts);
    expect(budget(e).rejected).toBe(0);
    expect(budget(e)).toEqual({ confirmed: 0, rejected: 0, pending: false,
      credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
    expect(result).toMatchObject({ status: 'refused', reason: 'retry-credential-refused' });
    expect(state(e).requests).toEqual([expect.objectContaining({ status: 'rejected',
      credentialRefused: true, credentialRefusedBy: 'review-daemon', outcome: message })]);
    expect(state(e).requests[0]).not.toHaveProperty('released');
    expect(await dispatchTimeoutRetry(e, { ...fixture(e, { stderr: null }).opts, caller: 'ci-heal' }))
      .toMatchObject({ status: 'requested' });
    expect(budget(e)).toEqual({ confirmed: 1, rejected: 0, pending: false,
      credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
  });
  it('review daemon never re-sends or observes a latched target and does not skip ahead', async () => {
    const e = evidence(); const { exec, opts } = fixture(e);
    await review(e, opts);
    const before = state(e).requests;
    exec.mockClear();
    expect(await review({ ...e, jobs: [...e.jobs, { ...e.jobs[0], job: 9 }] }, opts))
      .toMatchObject({ reason: 'retry-credential-refused-here' });
    expect(exec).not.toHaveBeenCalled();
    expect(state(e).requests).toEqual(before);
  });
  it.each([undefined, 'fix-daemon', 'review-daemon-typo'])('ci-heal 403 keeps today\'s meaning (caller=%s)', async caller => {
    const e = evidence(); const { opts } = fixture(e);
    await review(e, opts);
    expect(await dispatchTimeoutRetry(e, { ...opts, caller })).toMatchObject({ reason: 'retry-api-rejected' });
    expect(budget(e).rejected).toBe(1);
    const request = state(e).requests.at(-1);
    expect(request).toMatchObject({ status: 'rejected', outcome: message });
    expect(request).not.toHaveProperty('released');
    expect(request).not.toHaveProperty('credentialRefused');
  });
  it.each([undefined, 'review-daemon', 'ci-heal'])('other 4xx unchanged (caller=%s)', async caller => {
    const e = evidence();
    for (const stderr of ['gh: Forbidden (HTTP 403)', 'gh: Not Found (HTTP 404)', 'gh: Unprocessable Entity (HTTP 422)',
      'gh: Resource not accessible by integration (HTTP 404)']) {
      store(e, []);
      expect(await dispatchTimeoutRetry(e, { ...fixture(e, { stderr }).opts, caller }))
        .toMatchObject({ reason: 'retry-api-rejected' });
      expect(budget(e)).toEqual({ confirmed: 0, rejected: 1, pending: false });
      expect(state(e).requests[0]).not.toHaveProperty('credentialRefused');
      const { exec, opts } = fixture(e, { stderr });
      expect(await dispatchTimeoutRetry(e, { ...opts, caller })).toMatchObject({ reason: 'retry-api-rejected' });
      expect(exec.mock.calls.filter(([, args]) => args.includes('POST'))).toHaveLength(1);
      expect(budget(e).rejected).toBe(2);
    }
  });
  it('transport error unchanged: an unknown outcome holds the reservation', async () => {
    const e = evidence();
    expect(await review(e, fixture(e, { stderr: 'request timed out' }).opts))
      .toMatchObject({ reason: 'retry-outcome-pending' });
    expect(state(e).requests[0]).toMatchObject({ status: 'pending' });
    expect(budget(e)).toMatchObject({ confirmed: 0, rejected: 0, pending: true });
  });
  it.each(['attempt', 'job', 'run'])('latch is per head: a new %s is latched', async key => {
    const e = evidence();
    await review(e, fixture(e).opts);
    const next = { ...e, jobs: [{ ...e.jobs[0], [key]: e.jobs[0][key] + 1 }] };
    const { exec, opts } = fixture(next);
    expect(await review(next, opts)).toMatchObject({ reason: 'retry-credential-refused-here' });
    expect(exec).not.toHaveBeenCalled();
    expect(state(e).requests).toHaveLength(1);
  });
  it('pending from the fix daemon is only observed by the review daemon', async () => {
    const e = evidence(); const { exec, opts } = fixture(e, { stderr: 'connection reset' });
    await dispatchTimeoutRetry(e, opts);
    exec.mockClear();
    expect(await review(e, opts)).toMatchObject({ reason: 'retry-outcome-pending' });
    expect(exec).toHaveBeenCalledTimes(3);
    expect(exec.mock.calls.some(([, args]) => args.includes('POST'))).toBe(false);
    expect(state(e).requests).toHaveLength(1);
  });
  it.each(['confirmed', 'expired'])('confirmation race: a concurrent %s request is never released or latched', async status => {
    const e = evidence(); const { opts } = fixture(e);
    let release; let entered;
    const gate = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const pending = review(e, { ...opts, effects: { ...opts.effects, request: async (...args) => {
      entered(); await gate; return opts.effects.request(...args);
    } } });
    try {
      await started;
      const observer = fixture(e, { attempt: status === 'confirmed' ? 2 : 1 });
      expect(await review(e, { ...observer.opts, now: () => at + (status === 'expired' ? 40 * 60_000 : 1) }))
        .toMatchObject({ reason: status === 'confirmed' ? 'retry-reconciled-wait-for-evidence' : 'retry-expired-replan' });
    } finally { release(); await pending; }
    expect(state(e).requests[0]).toMatchObject({ status, outcome: message });
    expect(state(e).requests[0]).not.toHaveProperty('released');
    expect(state(e).requests[0]).not.toHaveProperty('credentialRefused');
    expect(state(e).requests[0]).not.toHaveProperty('credentialRefusedBy');
    expect(budget(e)).toMatchObject({ confirmed: 1, rejected: 0, pending: false });
    const next = { ...e, cap: 2 };
    expect(await review(next, fixture(next, { stderr: null }).opts)).toMatchObject(status === 'confirmed'
      ? { reason: 'waiting-for-new-attempt' } : { status: 'requested' });
  });
  it('legacy records still spend budget without latching or rewriting history', async () => {
    const e = evidence();
    const legacy = { id: 0, target: e.jobs[0], status: 'rejected', outcome: message };
    store(e, [legacy]);
    expect(budget(e).rejected).toBe(1);
    const { exec, opts } = fixture(e);
    expect(await review(e, opts)).toMatchObject({ reason: 'retry-credential-refused' });
    expect(exec).toHaveBeenCalledTimes(4);
    expect(state(e).requests[0]).toEqual(legacy);
    expect(budget(e).rejected).toBe(1);
  });
  it('precedence after a credential refusal: exhausted beats pending and the latch', async () => {
    const e = evidence(); const { exec, opts } = fixture(e);
    await review(e, opts);
    const requests = state(e).requests;
    requests.push({ id: 1, target: e.jobs[0], status: 'confirmed' },
      { id: 2, target: e.jobs[0], status: 'pending', reservedAt: new Date(at).toISOString() });
    store(e, requests); exec.mockClear();
    expect(await review(e, opts)).toMatchObject({ reason: 'timeout-retries-exhausted' });
    expect(exec).not.toHaveBeenCalled();
  });
  it('precedence after a credential refusal: a pending request beats the latch', async () => {
    const e = evidence(); const { exec, opts } = fixture(e);
    await review(e, opts);
    const requests = state(e).requests;
    requests.push({ id: 1, target: e.jobs[0], status: 'pending', reservedAt: new Date(at).toISOString() });
    store(e, requests); exec.mockClear();
    expect(await review(e, opts)).toMatchObject({ reason: 'retry-outcome-pending' });
    expect(exec).toHaveBeenCalledTimes(3);
    expect(state(e).requests).toHaveLength(2);
  });
  it('target selection precedes the latch when the refused target is already confirmed', async () => {
    const e = evidence(); const { exec, opts } = fixture(e);
    await review(e, opts);
    const requests = state(e).requests;
    requests.push({ id: 1, target: e.jobs[0], status: 'confirmed' });
    store(e, requests); exec.mockClear();
    expect(await review({ ...e, cap: 2 }, opts)).toMatchObject({ reason: 'waiting-for-new-attempt' });
    expect(exec).not.toHaveBeenCalled();
  });
  it('classification mutation: the old mapping spends the planner cap and prevents worker dispatch', async () => {
    const e = evidence(); const { opts } = fixture(e);
    expect(plan(e).dispatch).toContainEqual(expect.objectContaining({ variant: 'stale-ci-rerun' }));
    await review(e, { ...opts, effects: { ...opts.effects, request: () => ({ status: 'rejected', reason: message }) } });
    expect(budget(e).rejected).toBe(1);
    expect(plan(e).dispatch.some(row => row.kind === 'ci-timeout-rerun')).toBe(false);
  });
  it('record stays in the budget through the exact excuse window', async () => {
    const e = evidence();
    await review(e, fixture(e).opts);
    expect(budget(e, at + 29 * 60_000)).toEqual({ confirmed: 0, rejected: 0, pending: false,
      credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
    expect(budget(e, at + 30 * 60_000)).toEqual({ confirmed: 0, rejected: 1, pending: false,
      credentialRefused: 1, credentialBlocked: true, credentialCallers: ['review-daemon'] });
  });
  it('answered refusal keeps the excuse after two hours', async () => {
    const e = evidence();
    await review(e, fixture(e).opts);
    expect(await dispatchTimeoutRetry(e, { ...fixture(e, { stderr: null }).opts, caller: 'ci-heal',
      now: () => at + 10 * 60_000 })).toMatchObject({ status: 'requested' });
    expect(budget(e, at + 2 * 60 * 60_000)).toEqual({ confirmed: 1, rejected: 0, pending: false,
      credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
  });
  it('ci-heal latches on its own refusal and both refused callers block the head', async () => {
    const e = evidence(); const { exec, opts } = fixture(e);
    await review(e, opts);
    expect(await dispatchTimeoutRetry(e, { ...opts, caller: 'ci-heal' }))
      .toMatchObject({ reason: 'retry-credential-refused' });
    expect(state(e).requests[1]).toMatchObject({ status: 'rejected', credentialRefused: true, credentialRefusedBy: 'ci-heal' });
    expect(state(e).requests[1]).not.toHaveProperty('released');
    expect(budget(e, at + 60_000)).toEqual({ confirmed: 0, rejected: 2, pending: false,
      credentialRefused: 2, credentialBlocked: true, credentialCallers: ['ci-heal', 'review-daemon'] });
    exec.mockClear();
    const next = { ...e, jobs: [{ ...e.jobs[0], run: 9, job: 10, attempt: 2 }] };
    expect(await dispatchTimeoutRetry(next, { ...opts, caller: 'ci-heal' }))
      .toMatchObject({ reason: 'retry-credential-refused-here' });
    expect(exec).not.toHaveBeenCalled();
    expect(state(e).requests).toHaveLength(2);
  });
  it.each([undefined, 'drain'])('unnamed and unknown callers keep today\'s meaning without a latch: %s', async caller => {
    const e = evidence(); const { exec, opts } = fixture(e);
    for (const rejected of [1, 2]) {
      expect(await dispatchTimeoutRetry(e, { ...opts, caller })).toMatchObject({ reason: 'retry-api-rejected' });
      expect(budget(e)).toEqual({ confirmed: 0, rejected, pending: false });
    }
    expect(exec.mock.calls.filter(([, args]) => args.includes('POST'))).toHaveLength(2);
    for (const request of state(e).requests) {
      expect(request).not.toHaveProperty('credentialRefused');
      expect(request).not.toHaveProperty('credentialRefusedBy');
    }
  });
  const historic = (e, extra = {}) => ({ id: 0, target: e.jobs[0], status: 'rejected', released: true,
    credentialRefused: true, reservedAt: new Date(at).toISOString(), ...extra });
  it('S1-shape history counts a sent released refusal, excuses it while young, and blocks it once old', () => {
    const e = evidence(); const record = historic(e);
    store(e, [record]);
    expect(budget(e)).toEqual({ confirmed: 0, rejected: 0, pending: false,
      credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
    expect(budget(e, at + 30 * 60_000)).toEqual({ confirmed: 0, rejected: 1, pending: false,
      credentialRefused: 1, credentialBlocked: true, credentialCallers: ['review-daemon'] });
    expect(state(e).requests).toEqual([record]);
  });
  it('S1-shape history excuses only one refusal from the same caller', () => {
    const e = evidence();
    store(e, [historic(e), historic(e, { id: 1 })]);
    expect(budget(e)).toEqual({ confirmed: 0, rejected: 1, pending: false,
      credentialRefused: 2, excused: 1, credentialCallers: ['review-daemon'] });
  });
  it('S1-shape history latches only review-daemon on any target without rewriting history', async () => {
    const e = evidence(); const record = historic(e);
    store(e, [record]);
    const next = { ...e, jobs: [{ ...e.jobs[0], job: 9 }] };
    const { exec, opts } = fixture(next, { stderr: null });
    expect(await review(next, opts)).toMatchObject({ reason: 'retry-credential-refused-here' });
    expect(exec).not.toHaveBeenCalled();
    expect(await dispatchTimeoutRetry(next, { ...opts, caller: 'ci-heal' })).toMatchObject({ status: 'requested' });
    expect(state(e).requests[0]).toEqual(record);
  });
  it.each([undefined, 'invalid', new Date(at + 60_000).toISOString()])(
    'budget boundaries: unusable refusal timestamp blocks: %s', reservedAt => {
      const e = evidence();
      const record = historic(e, { reservedAt });
      if (reservedAt === undefined) delete record.reservedAt;
      store(e, [record]);
      expect(budget(e)).toEqual({ confirmed: 0, rejected: 1, pending: false,
        credentialRefused: 1, credentialBlocked: true, credentialCallers: ['review-daemon'] });
    });
  it.each([
    ['unsent release', { status: 'rejected', released: true }, 1],
    ['ordinary rejection', { status: 'rejected', outcome: 'Not Found (HTTP 404)' }, 2],
  ])('budget boundaries: a later %s does not answer a refusal', (_name, later, rejected) => {
    const e = evidence();
    store(e, [historic(e), { id: 1, target: e.jobs[0], ...later }]);
    expect(budget(e, at + 31 * 60_000)).toEqual({ confirmed: 0, rejected, pending: false,
      credentialRefused: 1, credentialBlocked: true, credentialCallers: ['review-daemon'] });
  });
  it.each(['pending', 'expired', 'confirmed'])('budget boundaries: a later %s answers a refusal', status => {
    const e = evidence();
    store(e, [historic(e), { id: 1, target: e.jobs[0], status, reservedAt: new Date(at + 60_000).toISOString() }]);
    const result = budget(e, at + 2 * 60 * 60_000);
    expect(result).toMatchObject({ confirmed: status === 'pending' ? 0 : 1, rejected: 0,
      pending: status === 'pending', credentialRefused: 1, excused: 1, credentialCallers: ['review-daemon'] });
    expect(result).not.toHaveProperty('credentialBlocked');
    if (status === 'expired') expect(result.expired).toBe(1);
  });
  it('budget boundaries: only a request after the newest refusal answers it', () => {
    const e = evidence();
    store(e, [historic(e), { id: 1, target: e.jobs[0], status: 'confirmed' },
      historic(e, { id: 2, reservedAt: new Date(at - 60_000).toISOString() })]);
    expect(budget(e, at + 31 * 60_000)).toEqual({ confirmed: 1, rejected: 2, pending: false,
      credentialRefused: 2, credentialBlocked: true, credentialCallers: ['review-daemon'] });
  });
  it('unsent release still free after releaseFresh refuses unbound job evidence', async () => {
    const e = evidence(); const { exec, opts } = fixture(e, { job: 9 });
    expect(await review(e, opts)).toMatchObject({ reason: 'stale-head-or-job' });
    expect(state(e).requests[0]).toMatchObject({ status: 'rejected', released: true });
    expect(budget(e, at + 2 * 60 * 60_000)).toEqual({ confirmed: 0, rejected: 0, pending: false });
    expect(exec.mock.calls.some(([, args]) => args.includes('POST'))).toBe(false);
  });
  it('ci-heal pass names itself', async () => {
    const e = evidence(); const retryTimeout = vi.fn(async () => ({ status: 'requested' }));
    const out = await runReconcileCiHealDispatch({ root: dir, repo: 'we', now: () => at,
      checkStaleness: FRESH, reconcile: () => ({ dispatch: [{ kind: 'ci-timeout-rerun', prNumber: e.pr, timeoutRetry: e }], refusals: [] }),
      retryTimeout, flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [],
      unsupportedPath: join(dir, 'unsupported.json'), resolveProfile: () => ({ capabilities: { ciHeal: true } }),
      pickFreeLanes: () => [], fixConfig: {}, fixLoop: { killed: () => false, readRows: () => [] },
      currentBuild: () => null, salvage: async () => null,
    });
    expect(retryTimeout).toHaveBeenCalledTimes(1);
    expect(retryTimeout).toHaveBeenCalledWith(e, { root: dir, repo: 'web-everything/web-everything', caller: 'ci-heal' });
    expect(out.dispatched).toHaveLength(1);
  });
});

it('xxh4zw8 replay soak reaches one exact-head heal sink, holds subsequent ticks, and never promotes unknown evidence', async () => {
  const { runReconcilePass } = await import('../../conveyor/reconcile-pass.mjs');
  const { runReconcilePromoteDraftDispatch } = await import('../promote-draft-pr-dispatch.mjs');
  const sha = '4ecb5deb362c81aa28de162db4616bb4c2009347';
  const required = ['test', 'smoke', 'daemon-soak', 'soak-replay-gate'];
  const rows = required.map((name, i) => ({ id: 110460009383 + i, name, status: 'completed',
    conclusion: name === 'smoke' ? 'cancelled' : 'success', completed_at: '2026-10-01T10:00:00Z' }));
  const pr = { number: 3336, headRefOid: sha, headRefName: 'lane/3336-replay', isDraft: true, labels: [], comments: [],
    statusCheckRollup: Array.from({ length: 100 }, (_, i) => ({ name: i ? 'review-gate' : 'soak-replay-gate', status: 'COMPLETED', conclusion: 'SUCCESS' })) };
  const claims = [], plannedCalls = [], readyCalls = [];
  const { calls, sinks } = recordingSink();
  const dir = mkdtempSync(join(tmpdir(), 'xxh4zw8-dispatch-'));
  let held = false;
  const reconcile = readChecks => runReconcilePass({ repo: 'we', readPrs: () => [pr], readChecks,
    readRequiredChecks: () => ({ checks: required }), readAgents: () => [], enrich: a => a,
    enrichMainRed: prs => ({ prs, mainRedWindows: [] }), enrichAlreadyLanded: prs => prs,
    enrichBaseRef: prs => prs, enrichSystemFix: prs => prs, enrichFixClaims: prs => prs, resolveMainSha: () => null });
  try {
    for (let tick = 0; tick < 25; tick++) {
      const plan = reconcile(() => rows);
      expect(plan.dispatch.map(d => d.kind)).toEqual(['ci-heal']);
      const result = await runReconcileCiHealDispatch({ ...isolatedPassGuards(dir), repo: 'we', reconcile: () => plan,
        unsupportedPath: join(dir, 'unsupported.json'), flushOwed: () => ({}), checkStaleness: FRESH,
        pickFreeLanes: () => [7], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        dispatch: (planned, opts) => {
          plannedCalls.push(planned);
          return dispatchCiHeal(planned, { ...opts, readBrief: () => TEMPLATE, sinks, readFixClaim: () => null,
            routeHeal: () => null, acquireClaim: claim => {
              claims.push(claim);
              if (held) return { ok: false, reason: 'already-held' };
              held = true;
              return { ok: true };
            }, releaseClaim: () => { held = false; } });
        } });
      expect(result.dispatched).toHaveLength(tick ? 0 : 1);
      if (tick) expect(result.refusals[0].kind).toBe('held');
      runReconcilePromoteDraftDispatch({ root: '/repo', reconcile: () => plan, checkStaleness: FRESH,
        provider: { ready: n => readyCalls.push(n) }, readHeadCheckState: () => { throw new Error('no promotion owed'); } });
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ pr: 3336, launchKind: 'ci-heal', lane: 7 });
    expect(plannedCalls[0]).toMatchObject({ pr: 3336, headRefOid: sha });
    expect(claims[0]).toMatchObject({ repo: 'we', pr: 3336, headSha: sha });
    const unreadable = reconcile(() => { throw new Error('unreadable checks'); });
    expect(unreadable.dispatch).toEqual([]);
    runReconcilePromoteDraftDispatch({ root: '/repo', reconcile: () => unreadable, checkStaleness: FRESH,
      provider: { ready: n => readyCalls.push(n) } });
    expect(readyCalls).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

describe('CI-heal salvage before agent dispatch', () => {
  it('preserves earlier infra discounts when the same session ends with lease-lost', async () => {
    const { default: scenario } = await import('../../conveyor/soak/breaks/fix-run-lease-lost-alignment.mjs');
    expect(scenario.judge(await scenario.run())).toEqual([]);
  });

  const entry = { kind: 'ci-heal', admission: { admitted: true }, prNumber: 3895, headRefName: 'lane/session-watchdog', headRefOid: 'a'.repeat(40) };
  async function exercise(salvage, overrides = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-salvage-dispatch-'));
    const dispatch = vi.fn(() => ({ agentId: 'test' }));
    try {
      const result = await runReconcileCiHealDispatch({ root: '/repo',
        reconcile: () => ({ dispatch: [entry], refusals: [] }), checkStaleness: FRESH,
        flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [], timeoutHold: () => null,
        resolveProfile: () => ({ capabilities: { ciHeal: true }, lanePoolRepo: 'x' }),
        pickFreeLanes: () => [1], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
        unsupportedPath: join(dir, 'unsupported.json'), queueAdmission: null, dispatch, salvage, ...overrides });
      return { result, dispatch };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const loop = (overrides = {}) => ({ killed: () => false, readRows: () => [], append: vi.fn(),
    currentBuild: () => 'b'.repeat(40), readSessionLog: () => '', ...overrides });
  const rows = () => Array.from({ length: 3 }, () => ({ v: 1, at: new Date(Date.now() - 1000).toISOString(), repo: 'we',
    pr: entry.prNumber, head: entry.headRefOid, kind: 'ci-heal', build: 'b'.repeat(40), session: 'ci-heal-3895' }));

  it.each([
    ['unsettled worker', 'heal-unsettled'],
    ['unconfirmed accounting', 'heal-accounting-owed'],
    ['loop hold', 'fix-loop-hold'],
    ['loop park', 'fix-loop-parked'],
    ['already parked', 'fix-loop-parked'],
  ])('log-unreadable bounced PR still respects the ci-heal %s guard', async (guard, refusal) => {
    const plan = planReconcile({ requiredChecks: ['test'], agents: [], prs: [{
      number: entry.prNumber, state: 'OPEN', headRefName: entry.headRefName, headRefOid: entry.headRefOid,
      labels: [{ name: 'review:changes' }],
      comments: [{ body: '🔁 human review — changes requested\n\nFix the failing test.' }],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
      timeoutRetry: { eligible: false, reason: 'log-unreadable' },
    }] });
    expect(plan.dispatch).toEqual([expect.objectContaining({
      kind: 'ci-heal', phase: 'bounced', ciLogEvidenceReason: 'log-unreadable',
    })]);
    const evidence = guard === 'loop hold' ? rows()
      : guard === 'loop park' ? [...rows(), ...rows()].slice(0, 5)
        : guard === 'already parked' ? [{ ...rows()[0], kind: 'park', reason: 'raw per-head repair session ceiling reached' }] : [];
    const ledger = loop({ readRows: () => evidence });
    const postParkComment = vi.fn(), salvage = vi.fn(() => null);
    const { result, dispatch } = await exercise(salvage, {
      reconcile: () => plan,
      pollAttempts: () => guard === 'unsettled worker' ? [{ pr: entry.prNumber, status: 'running' }] : [],
      flushOwed: () => guard === 'unconfirmed accounting' ? { kept: [{ pr: entry.prNumber }] } : {},
      fixLoop: ledger, fixConfig: { maxSessions: 3, windowHours: 6, hold: true }, postParkComment,
    });
    expect(result.handled).toBe(1);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: refusal })]);
    expect(dispatch).not.toHaveBeenCalled();
    if (guard === 'unsettled worker' || guard === 'unconfirmed accounting') expect(salvage).not.toHaveBeenCalled();
    expect(postParkComment).toHaveBeenCalledTimes(guard === 'loop park' ? 1 : 0);
    if (guard === 'loop park') {
      expect(ledger.append).toHaveBeenCalledTimes(1);
      expect(ledger.append).toHaveBeenCalledWith(expect.objectContaining({ kind: 'park' }));
    } else expect(ledger.append).not.toHaveBeenCalled();
  });

  it('discounts three infrastructure refusals and dispatches on Claude', async () => {
    const ledger = loop({ readRows: rows, readSessionLog: () =>
      Array(3).fill('fix-run: PR #3895 failed (no-finding: none); claim released').join('\n') });
    const { result, dispatch } = await exercise(() => null, { fixLoop: ledger });
    expect(result.dispatched).toHaveLength(1);
    expect(dispatch.mock.calls[0][0].strongerModel).toBe(true);
  });
  it.each(['truncated', 'older-head', 'older-window', 'extra-terminal'])('leaves %s terminal evidence unassigned', async variant => {
    const evidence = rows();
    const terminal = 'fix-run: PR #3895 failed (no-finding: none); claim released';
    if (variant === 'older-head') evidence.unshift({ ...evidence[0], head: 'c'.repeat(40) });
    if (variant === 'older-window') evidence.unshift({ ...evidence[0], at: new Date(Date.now() - 7 * 3600000).toISOString() });
    const ledger = loop({ readRows: () => evidence, readSessionLog: () =>
      Array(variant === 'truncated' ? 1 : variant === 'extra-terminal' ? 4 : 3).fill(terminal).join('\n') });
    const { result, dispatch } = await exercise(() => null, { fixLoop: ledger });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals[0].kind).toBe('fix-loop-hold');
    expect(result.refusals[0].why).toContain('0 infrastructure discount');
  });
  it('caps repeated forged infrastructure outcomes regardless of discounts', async () => {
    const evidence = [...rows(), ...rows()].slice(0, 5);
    const ledger = loop({ readRows: () => evidence, readSessionLog: () =>
      Array(5).fill('fix-run: PR #3895 failed (sandbox); claim released').join('\n') });
    const postParkComment = vi.fn();
    const { result, dispatch } = await exercise(() => null, { fixLoop: ledger, postParkComment });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals[0].kind).toBe('fix-loop-parked');
    expect(postParkComment.mock.calls[0][0].body).toContain('raw per-head repair session ceiling reached');
  });
  it.each(['rearm', 'park'])('dispatches with holds disabled despite a %s row', async kind => {
    const evidence = rows();
    evidence.push({ ...evidence[0], kind, reason: 'fixture' });
    const { result, dispatch } = await exercise(() => null, {
      fixLoop: loop({ readRows: () => evidence }),
      fixConfig: { maxSessions: 3, windowHours: 6, hold: false },
    });
    expect(result.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('records a legacy-build re-arm and dispatches on Claude', async () => {
    const ledger = loop({ readRows: () => rows().map(({ build, ...r }) => r) });
    const { result, dispatch } = await exercise(() => null, { fixLoop: ledger });
    expect(result.dispatched).toHaveLength(1);
    expect(dispatch.mock.calls[0][0].strongerModel).toBe(true);
    expect(ledger.append.mock.calls.map(([r]) => r.kind)).toEqual(['rearm', 'ci-heal']);
  });
  it.each([false, true])('parks once, retaining retry on comment failure=%s', async fail => {
    const now = Date.now(), evidence = rows().map(r => ({ ...r, at: new Date(now - 3000).toISOString() }));
    evidence.push({ ...evidence[0], kind: 'rearm', reason: 'window', at: new Date(now - 2000).toISOString() },
      { ...evidence[0], at: new Date(now - 1000).toISOString() });
    const ledger = loop({ readRows: () => evidence, append: vi.fn(r => evidence.push({ ...r, v: 1, at: new Date(now).toISOString() })) });
    const postParkComment = vi.fn(() => { if (fail) throw Error('offline'); });
    const { result, dispatch } = await exercise(() => null, { fixLoop: ledger, postParkComment, now });
    expect(dispatch).not.toHaveBeenCalled();
    expect(postParkComment).toHaveBeenCalledTimes(1);
    expect(postParkComment.mock.calls[0][0].body.startsWith(STAND_DOWN_MARKER)).toBe(true);
    expect(result.refusals[0].kind).toBe(fail ? 'fix-loop-park-failed' : 'fix-loop-parked');
    expect(evidence.filter(r => r.kind === 'park')).toHaveLength(fail ? 0 : 1);
    if (!fail) {
      await exercise(() => null, { fixLoop: ledger, postParkComment, now });
      expect(postParkComment).toHaveBeenCalledTimes(1);
    }
  });


  it('does not transfer older launcher failures onto a later Claude session when parking', async () => {
    const now = Date.now(), evidence = rows().map(r => ({ ...r, at: new Date(now - 3000).toISOString() }));
    evidence.push({ ...evidence[0], kind: 'rearm', reason: 'window', at: new Date(now - 2000).toISOString() },
      { ...evidence[0], at: new Date(now - 1000).toISOString() });
    const ledger = loop({ readRows: () => evidence, readSessionLog: () =>
      Array(3).fill('fix-run: PR #3895 failed (no-finding: none); claim released').join('\n') });
    const postParkComment = vi.fn();
    const { result } = await exercise(() => null, { fixLoop: ledger, postParkComment, now });
    expect(result.refusals[0].kind).toBe('fix-loop-parked');
    expect(postParkComment).toHaveBeenCalledTimes(1);
  });
  it('does not consume a re-arm when there is no lane', async () => {
    const ledger = loop({ readRows: () => rows().map(({ build, ...r }) => r) });
    const { result } = await exercise(() => null, { fixLoop: ledger, pickFreeLanes: () => [] });
    expect(result.refusals[0].kind).toBe('no-lane');
    expect(ledger.append).not.toHaveBeenCalled();
  });
  it('logs a timed hold with its discount and setting source', async () => {
    const ledger = loop({ readRows: rows });
    const { result } = await exercise(() => null, { fixLoop: ledger,
      fixConfig: { maxSessions: 3, windowHours: 6, hold: true, rearmAfterMinutes: 60, rearmAfterMinutesSource: 'repo' } });
    expect(result.refusals[0].why).toContain('0 infrastructure discount');
    expect(result.refusals[0].why).toContain('re-arms on the stronger-model rung at');
    expect(result.refusals[0].why).toContain('rearmAfterMinutes=60 (source repo)');
  });
  it('build and log read failures do not prevent an otherwise eligible dispatch', async () => {
    const ledger = loop({ readRows: () => rows().slice(0, 1), currentBuild: () => { throw Error('no git'); },
      readSessionLog: () => { throw Error('unreadable'); } });
    const { result } = await exercise(() => null, { fixLoop: ledger });
    expect(result.dispatched).toHaveLength(1);
    expect(ledger.append).toHaveBeenCalledWith(expect.objectContaining({ build: null }));
  });
  it('kill file refuses before salvage or dispatch', async () => {
    const salvage = vi.fn();
    const { result, dispatch } = await exercise(salvage, { fixLoop: loop({ killed: () => true }) });
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 3895, kind: 'fix-dispatch-killed' }));
    expect(salvage).not.toHaveBeenCalled(); expect(dispatch).not.toHaveBeenCalled();
  });
  it('hold label refuses before salvage when provided', async () => {
    const salvage = vi.fn();
    const { result, dispatch } = await exercise(salvage, {
      reconcile: () => ({ dispatch: [{ ...entry, labels: ['hold:fix'] }], refusals: [] }),
    });
    expect(result.refusals).toContainEqual({ pr: 3895, kind: 'fix-hold-label' });
    expect(salvage).not.toHaveBeenCalled(); expect(dispatch).not.toHaveBeenCalled();
  });
  it('loop hold refuses dispatch after trying salvage', async () => {
    const salvage = vi.fn(() => null), evidence = rows(), ledger = loop({ readRows: () => evidence });
    const { result, dispatch } = await exercise(salvage, { fixLoop: ledger });
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'fix-loop-hold' }));
    expect(salvage).toHaveBeenCalledTimes(1); expect(dispatch).not.toHaveBeenCalled();
    expect(ledger.append).not.toHaveBeenCalled();
  });
  it('salvage can push despite the loop threshold', async () => {
    const evidence = rows(), ledger = loop({ readRows: () => evidence });
    const { result, dispatch } = await exercise(() => ({ pushed: true, sha: 'saved' }), { fixLoop: ledger });
    expect(result.dispatched[0].kind).toBe('ci-heal-salvage');
    expect(dispatch).not.toHaveBeenCalled(); expect(ledger.append).not.toHaveBeenCalled();
  });
  it('successful dispatch appends exactly one ledger row', async () => {
    const ledger = loop();
    await exercise(() => null, { fixLoop: ledger });
    expect(ledger.append).toHaveBeenCalledTimes(1);
    expect(ledger.append).toHaveBeenCalledWith({ repo: 'we', pr: 3895, kind: 'ci-heal',
      head: entry.headRefOid, session: 'ci-heal-3895', build: 'b'.repeat(40) });
  });
  it('append failure does not undo a successful dispatch', async () => {
    const { result } = await exercise(() => null, { fixLoop: loop({ append: () => { throw Error('disk'); } }) });
    expect(result.dispatched).toHaveLength(1); expect(result.refusals).toEqual([]);
  });
  it.each(['held', 'failed'])('does not append for a %s dispatch', async mode => {
    const ledger = loop();
    await exercise(() => null, { fixLoop: ledger, dispatch: () => {
      if (mode === 'failed') throw Error('failed');
      return { held: true };
    } });
    expect(ledger.append).not.toHaveBeenCalled();
  });
  it('returns a salvage dispatch without spawning an agent', async () => {
    const { result, dispatch } = await exercise(() => ({ pushed: true, sha: 's', laneDir: '/saved' }));
    expect(result.dispatched).toEqual([{ kind: 'ci-heal-salvage', pr: 3895, sha: 's', laneDir: '/saved', headRefName: entry.headRefName }]);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('leaves the lane available for the next PR', async () => {
    const { dispatch } = await exercise(({ entry: e }) => e.prNumber === 3895 ? { pushed: true, sha: 's' } : null,
      { reconcile: () => ({ dispatch: [entry, { ...entry, prNumber: 3896 }], refusals: [] }) });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ pr: 3896, lane: 1 });
  });
  it.each(['null', 'throw', 'failed'])('falls through on %s salvage', async mode => {
    const { result, dispatch } = await exercise(() => {
      if (mode === 'throw') throw Error('offline');
      return mode === 'failed' ? { pushed: false, sha: 's', reason: 'rejected' } : null;
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    if (mode === 'failed') expect(result.refusals).toContainEqual({ pr: 3895, kind: 'ci-heal-salvage-failed', why: 'rejected' });
  });
  it('honors the disable switch', async () => {
    const previous = process.env.WE_CIHEAL_SALVAGE;
    process.env.WE_CIHEAL_SALVAGE = '0';
    try {
      const salvage = vi.fn(); const { dispatch } = await exercise(salvage);
      expect(salvage).not.toHaveBeenCalled(); expect(dispatch).toHaveBeenCalledTimes(1);
    } finally {
      if (previous === undefined) delete process.env.WE_CIHEAL_SALVAGE;
      else process.env.WE_CIHEAL_SALVAGE = previous;
    }
  });
  it.each(['unsettled', 'owed', 'timeout'])('respects the %s hold before salvage', async hold => {
    const salvage = vi.fn();
    const { dispatch } = await exercise(salvage, {
      pollAttempts: () => hold === 'unsettled' ? [{ pr: 3895, status: 'running' }] : [],
      flushOwed: () => hold === 'owed' ? { kept: [{ pr: 3895 }] } : {},
      timeoutHold: () => hold === 'timeout' ? { reason: 'pending' } : null,
    });
    expect(salvage).not.toHaveBeenCalled(); expect(dispatch).not.toHaveBeenCalled();
  });
});

it('stronger-model CI heal bypasses probation and sends an explicit Claude route to the sink', async () => {
  const { calls, sinks } = recordingSink();
  const routeHeal = vi.fn(() => { throw Error('must bypass'); });
  const policyRoute = { provider: 'claude', model: 'fixture-stronger', effort: 'high', fallback: [] };
  await dispatchCiHeal({ pr: 4992, itemNum: null, lane: 1, laneRef: 'lane/fix', scope: [], strongerModel: true }, {
    root: '/repo', readBrief: () => TEMPLATE, sinks, routeHeal,
    resolveStrongerRoute: () => ({ policyRoute, source: 'fixture ladder' }),
    readFixClaim: () => null, pollAttempts: () => [], acquireClaim: () => ({ ok: true }), releaseClaim: () => {},
  });
  expect(routeHeal).not.toHaveBeenCalled();
  expect(calls[0].routing.policyRoute).toEqual(policyRoute);
});

it('resolves the existing stronger ladder and falls back to the exact Claude ci-heal policy route', () => {
  const route = { provider: 'claude', model: 'policy-stronger', effort: 'max' };
  const loadLadder = () => ({ policy: { rungs: [{ id: 'stronger-model', action: 'dispatch', taskType: 'fixture' }] },
    routes: { 'stronger-model': route }, available: () => true });
  expect(resolveStrongerCiHealRoute({ loadLadder })).toEqual({
    policyRoute: { ...route, fallback: [] }, source: 'fixer-escalation rung stronger-model',
  });
  const policy = { criticalWorkGate: { kinds: ['ci-heal'] } };
  const resolveRoute = vi.fn(() => ({ ...route, model: 'policy-default' }));
  expect(resolveStrongerCiHealRoute({ loadLadder: () => null, readPolicy: () => policy, resolveRoute }))
    .toEqual({ policyRoute: { ...route, model: 'policy-default', fallback: [] }, source: 'routing-policy ci-heal default' });
  expect(resolveRoute).toHaveBeenCalledWith({ operation: 'ci-heal', available: ['claude'], gateClosed: true, policy });
});
it('bounds dispatch log reads to 64 KiB and treats missing or unreadable logs as empty', () => {
  const root = mkdtempSync(join(tmpdir(), 'ci-heal-log-'));
  try {
    const dir = join(root, '.operations', 'delivery-dispatch-logs');
    mkdirSync(dir, { recursive: true });
    expect(readSessionLog('missing', root)).toBe('');
    const terminal = 'fix-run: PR #1 failed (EPERM); claim released\n';
    writeFileSync(join(dir, 'fixture.log'), 'x'.repeat(70 * 1024) + '\n' + terminal);
    const read = vi.fn(readSync);
    expect(readSessionLog('fixture', root, { read })).toBe(terminal);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0].slice(2)).toEqual([0, 65536, 70 * 1024 + 1 + Buffer.byteLength(terminal) - 65536]);
    expect(readSessionLog('fixture', root, { allowTruncated: false })).toBe('');
    writeFileSync(join(dir, 'complete.log'), terminal);
    expect(readSessionLog('complete', root, { allowTruncated: false })).toBe(terminal);
    expect(readSessionLog('complete', root, { allowTruncated: false, read: () => 0 })).toBe('');
    mkdirSync(join(dir, 'directory.log'));
    expect(readSessionLog('directory', root)).toBe('');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('checks the current Argon Pro identity for CI-heal quota holds', () => {
  const readHolds = vi.fn(() => null);
  routeAvailableCiHeal({ scope: [] }, { readHolds, readScores: () => [], now: 123 });
  expect(readHolds).toHaveBeenCalledWith('gemini-4-argon-high', { now: 123 });
  expect(readHolds).not.toHaveBeenCalledWith('gemini-3.1-pro', expect.anything());
});

it('preserves oldest-owed order with a deadline and resumes at the exact PR cursor with wraparound', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-heal-budget-'));
  let time = 10, inEffect = false;
  const touched = [];
  const now = vi.fn(() => time); // launches run concurrently now, so the old serial inEffect interleave no longer applies
  const options = { root: '/repo', checkStaleness: FRESH, now, deadlineAt: 10,
    reconcile: () => ({ dispatch: [3, 1, 2].map(prNumber => ({ kind: 'ci-heal', admission: { admitted: true }, prNumber, headRefOid: 'a',
      waitingSince: { 3: '2026-10-13T01:00:00Z', 1: '2026-10-13T02:00:00Z', 2: '2026-10-13T03:00:00Z' }[prNumber],
    })), refusals: [] }),
    dispatch: async p => { inEffect = true; time = 11; touched.push(p.pr); await Promise.resolve(); return { pr: p.pr }; },
    pickFreeLanes: () => [1, 2, 3], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
    resolveProfile: () => ({ capabilities: { ciHeal: true } }), unsupportedPath: join(dir, 'u.json'),
    flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [], timeoutHold: () => null,
    salvage: async () => null, currentBuild: () => null,
    fixLoop: { killed: () => false, readRows: () => [], append: async () => { inEffect = false; } },
  };
  try {
    const first = await runReconcileCiHealDispatch(options);
    // Dispatch time no longer starves later owed PRs: every cheap-gated entry launches, oldest first (ci-heal-starvation.test.mjs).
    expect(first).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
    expect(touched).toEqual([3, 1, 2]);
    touched.length = 0;
    const second = await runReconcileCiHealDispatch({ ...options, cursor: 1, deadlineAt: 20 });
    expect(touched).toEqual([1, 2, 3]);
    expect(second).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
    touched.length = 0;
    const third = await runReconcileCiHealDispatch({ ...options, cursor: 2, deadlineAt: 20 });
    expect(touched).toEqual([2, 3, 1]);
    expect(third).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('past deadline with a cursor skips every blocking prelude, keeps deferred=[cursor], and retries flushes next pass', async () => {
  let time = 11;
  const order = [];
  const pollAttempts = vi.fn(() => { order.push('poll'); return []; });
  const flushOwed = vi.fn(() => { order.push('owed'); return {}; });
  const flushTimeouts = vi.fn(async () => { order.push('timeouts'); return []; });
  const reconcile = vi.fn(() => { order.push('reconcile'); return { dispatch: [], refusals: [] }; });
  const dispatch = vi.fn();
  const options = { root: '/repo', checkStaleness: FRESH, now: () => time,
    deadlineAt: 10, cursor: 42, pollAttempts, flushOwed, flushTimeouts, reconcile, dispatch,
    resolveProfile: () => ({ capabilities: { ciHeal: true } }), pickFreeLanes: () => [],
  };
  const first = await runReconcileCiHealDispatch(options);
  expect(first).toMatchObject({ handled: 0, deferred: [42], nextCursor: 42 });
  for (const fn of [pollAttempts, flushOwed, flushTimeouts, reconcile, dispatch]) expect(fn).not.toHaveBeenCalled();
  time = 0;
  const second = await runReconcileCiHealDispatch({ ...options, cursor: first.nextCursor });
  expect(order).toEqual(['poll', 'owed', 'timeouts', 'reconcile']);
  for (const fn of [pollAttempts, flushOwed, flushTimeouts, reconcile]) expect(fn).toHaveBeenCalledTimes(1);
  expect(second).toMatchObject({ handled: 0, deferred: [], nextCursor: null });
});

it('past deadline without a cursor skips every blocking prelude (including reconcile), flags deadlineSkipped and starts from the top next pass', async () => {
  const pollAttempts = vi.fn(() => []), flushOwed = vi.fn(() => ({})), flushTimeouts = vi.fn(async () => []);
  const reconcile = vi.fn(() => ({ dispatch: [42, 43].map(prNumber => ({ kind: 'ci-heal', admission: { admitted: true }, prNumber })), refusals: [] }));
  const dispatch = vi.fn();
  const result = await runReconcileCiHealDispatch({ root: '/repo', checkStaleness: FRESH,
    now: () => 11, deadlineAt: 10, pollAttempts, flushOwed, flushTimeouts, reconcile, dispatch,
    resolveProfile: () => ({ capabilities: { ciHeal: true } }), pickFreeLanes: () => [],
    resolveWorkUnit: () => ({ itemNum: null, scope: [] }), timeoutHold: () => null,
  });
  expect(result).toMatchObject({ handled: 0, deferred: [], nextCursor: null, deadlineSkipped: true });
  for (const fn of [reconcile, pollAttempts, flushOwed, flushTimeouts, dispatch]) expect(fn).not.toHaveBeenCalled();
});

it('a flush skipped at the deadline runs on the next pass even if still past deadline, with a fresh gate slice for all PRs', async () => {
  resetCiHealFlushDeadlineState();
  const flushOwed = vi.fn(() => ({})), flushTimeouts = vi.fn(async () => []);
  const reconcile = vi.fn(() => ({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 7, headRefOid: 'a' }, { kind: 'ci-heal', admission: { admitted: true }, prNumber: 8, headRefOid: 'a' }], refusals: [] }));
  const dispatch = vi.fn(async p => ({ pr: p.pr }));
  const options = { root: '/repo', checkStaleness: FRESH, now: () => 11, deadlineAt: 10, cursor: 7,
    pollAttempts: () => [], flushOwed, flushTimeouts, reconcile, dispatch, pickFreeLanes: () => [1, 2],
    resolveWorkUnit: () => ({ itemNum: null, scope: [] }), resolveProfile: () => ({ capabilities: { ciHeal: true } }),
    timeoutHold: () => null, salvage: async () => null, currentBuild: () => null,
    fixLoop: { killed: () => false, readRows: () => [], append: async () => {} } };
  await runReconcileCiHealDispatch(options);
  expect(flushOwed).not.toHaveBeenCalled();
  const second = await runReconcileCiHealDispatch(options);
  expect(flushOwed).toHaveBeenCalledTimes(1);
  expect(flushTimeouts).toHaveBeenCalledTimes(1);
  expect(second).toMatchObject({ handled: 2, deferred: [], nextCursor: null });
  expect(dispatch.mock.calls.map(([p]) => p.pr)).toEqual([7, 8]);
});

it('ci-heal: a prelude that always overruns the budget still handles all PRs every pass (no starvation)', async () => {
  resetCiHealFlushDeadlineState();
  let time = 0;
  const handledPrs = [];
  const options = { root: '/repo', checkStaleness: FRESH, now: () => time,
    pollAttempts: () => { time += 1000; return []; }, flushOwed: () => ({}), flushTimeouts: async () => [],
    reconcile: () => ({ dispatch: [5, 6].map(prNumber => ({ kind: 'ci-heal', admission: { admitted: true }, prNumber, headRefOid: 'a' })), refusals: [] }),
    dispatch: async p => { handledPrs.push(p.pr); return { pr: p.pr }; }, pickFreeLanes: () => [1, 2],
    resolveWorkUnit: () => ({ itemNum: null, scope: [] }), resolveProfile: () => ({ capabilities: { ciHeal: true } }),
    timeoutHold: () => null, salvage: async () => null, currentBuild: () => null,
    fixLoop: { killed: () => false, readRows: () => [], append: async () => {} } };
  let cursor;
  for (let pass = 0; pass < 2; pass += 1) {
    const result = await runReconcileCiHealDispatch({ ...options, deadlineAt: time + 100, cursor });
    expect(result).toMatchObject({ handled: 2, deferred: [], nextCursor: null });
    cursor = result.nextCursor ?? undefined;
  }
  expect(handledPrs).toEqual([5, 6, 5, 6]);
});

it('heals all PRs oldest first when the deadline passes before the loop', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-heal-budget-min-'));
  const touched = [];
  let time = 0;
  const options = { root: '/repo', checkStaleness: FRESH, now: () => time, deadlineAt: 10,
    reconcile: () => ({ dispatch: [1, 2].map(prNumber => ({ kind: 'ci-heal', admission: { admitted: true }, prNumber, headRefOid: 'a',
      waitingSince: `2026-10-13T0${prNumber}:00:00Z` })), refusals: [] }),
    dispatch: async p => { touched.push(p.pr); return { pr: p.pr }; },
    pickFreeLanes: () => [1, 2], resolveWorkUnit: () => ({ itemNum: null, scope: [] }),
    resolveProfile: () => ({ capabilities: { ciHeal: true } }), unsupportedPath: join(dir, 'u.json'),
    flushOwed: () => ({}), pollAttempts: () => { time = 100; return []; }, flushTimeouts: async () => [], timeoutHold: () => null,
    salvage: async () => null, currentBuild: () => null,
    fixLoop: { killed: () => false, readRows: () => [], append: async () => {} },
  };
  try {
    const result = await runReconcileCiHealDispatch(options);
    expect(touched).toEqual([1, 2]);
    expect(result).toMatchObject({ handled: 2, deferred: [], nextCursor: null });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


describe('CI-heal dispatcher requires planner admission', () => {
  async function exercise(entries, overrides = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-heal-admission-'));
    const dispatch = vi.fn(async planned => ({ pr: planned.pr, lane: planned.lane }));
    const killed = vi.fn(() => false), salvage = vi.fn(async () => null);
    const timeoutHold = vi.fn(() => null), expireLost = vi.fn();
    const tryAdmit = vi.fn(() => ({ admit: true })), queueTryAdmit = vi.fn(() => ({ admit: true }));
    const resolveWorkUnit = vi.fn(() => ({ itemNum: null, scope: [] }));
    try {
      const result = await runReconcileCiHealDispatch({ root: '/repo', checkStaleness: FRESH,
        reconcile: () => ({ dispatch: entries, refusals: [] }), dispatch,
        unsupportedPath: join(dir, 'unsupported.json'),
        resolveProfile: () => ({ capabilities: { ciHeal: true } }), pickFreeLanes: () => [2],
        resolveWorkUnit, flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: async () => [],
        timeoutHold, expireLost, salvage, currentBuild: () => null, queueAdmission: { tryAdmit: queueTryAdmit },
        dispatchThrottle: { tryAdmit, recheckHost: () => ({ admit: true }) }, ciHealReserve: null,
        fixLoop: { killed, readRows: () => [], append: vi.fn() }, ...overrides,
      });
      return { result, dispatch, killed, salvage, timeoutHold, expireLost, tryAdmit, queueTryAdmit, resolveWorkUnit };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const entry = (prNumber, admission) => ({ kind: 'ci-heal', prNumber,
    headRefOid: 'a'.repeat(40), headRefName: `lane/${prNumber}`, ...(admission === undefined ? {} : { admission }) });
  it('an absent, false or malformed admission record is held x-no-admission before salvage, budget and lane', async () => {
    const invalid = [undefined, { admitted: false }, null, {}, true, 'true', { admitted: 'true' }, { admitted: 1 }];
    const out = await exercise(invalid.map((admission, i) => entry(8000 + i, admission)));
    expect(out.result.dispatched).toEqual([]);
    expect(out.result.refusals).toEqual(invalid.map((_, i) => expect.objectContaining({ pr: 8000 + i, kind: 'x-no-admission' })));
    // killed() is the first pre-existing per-entry effect, before expiry, salvage, budgets and lane assignment.
    for (const spy of [out.killed, out.timeoutHold, out.expireLost, out.salvage, out.tryAdmit, out.queueTryAdmit,
      out.resolveWorkUnit, out.dispatch]) expect(spy).not.toHaveBeenCalled();
  });
  it('an admitted record reaches the injected dispatch', async () => {
    const out = await exercise([entry(8000), entry(8001, { admitted: true })]);
    expect(out.result.refusals).toContainEqual(expect.objectContaining({ pr: 8000, kind: 'x-no-admission' }));
    expect(out.dispatch).toHaveBeenCalledTimes(1);
    expect(out.dispatch).toHaveBeenCalledWith(expect.objectContaining({ pr: 8001, lane: 2 }), expect.any(Object));
    expect(out.result.dispatched).toContainEqual(expect.objectContaining({ pr: 8001 }));
  });
});
