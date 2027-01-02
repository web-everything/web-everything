// @vitest-environment node
import { gqlAccount } from './helpers/our-account-facts.mjs';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import yaml from 'js-yaml';
import * as drainReaders from '../../merge-ai-prs.mjs';
import * as mechanicalCarryPolicy from '../human-clearance-mechanical-carry-setting.mjs';
import * as acceptCarryPolicy from '../accept-carry-forward.mjs';
import * as careExemptPolicy from '../review-care-exempt-paths.mjs';
import * as humanSurfacesPolicy from '../human-review-surfaces.mjs';
import * as redTeamPolicy from '../red-team-check-run.mjs';
import { deferCandidacyHoldsOnPrEvent, excuseMergeGateRows } from '../merge-gate-hold-class.mjs';
import { GATE_HOLD_CLASS } from '../review-hold-model.mjs';
import { evaluatePrGates, evaluateGroup, groupPrNumbers, groupMembership, asQueuedPr, resolveMergeGateMode, loadMergeGateMode, applyGateMode, runGate, STANDARD_MERGE_GATE_MODE } from '../merge-gate-ci.mjs';
import { DRAIN_GATES } from '../merge-gate-inventory.mjs';
import { rulesetSuggestion } from '../merge-queue-enqueue.mjs';
import { scoreEscalation } from '../review-escalation.mjs';
import { MANIFEST_BODY_BEGIN, MANIFEST_BODY_END, extractManifestFromBody } from '../../readiness/lane-manifest.mjs';
import { loadRedTeamInQueue } from '../merge-gate-ci.mjs';
import { readRedTeamThreadFact, redTeamResultAccount } from '../../merge-gate-check.mjs';
import { OUR_ACCOUNTS } from '../github-app-identity.mjs';
import { RED_TEAM_UNREAD, RED_TEAM_WAITING } from '../merge-gate-verdict.mjs';
import { redTeamEnqueueHold } from '../drain-queue-safety.mjs';
import * as redTeamGate from '../red-team-gate.mjs';
import { liveResultGateState, readConfirmedBreaks, redTeamGateMarker, redTeamMarker } from '../red-team-gate.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { buildVerdictCarriedMarker } from '../review-verdict-carried-marker.mjs';
import { buildReviewedShaMarker, buildClearedHumanMarker } from '../review-escalation.mjs';
import { attemptsOf, redTeamLines, tally, collectQueueAttempts, main as queueCountMain } from '../../ci/red-team-queue-count.mjs';
import { RED_TEAM_NO_RESULT } from '../merge-gate-verdict.mjs';
import { RED_TEAM_UNSEALED_HOLD_PREFIX } from '../drain-red-team-evidence.mjs';
import { gatherPrFacts, readGroupPrs,readLedgerConfig, mergeEventOfFlags, pinnedHeadOf, bodyHistoryOf, groupHeadsOf, verifyRunningWorkflow } from '../../merge-gate-check.mjs';
import { findDuplicateIds } from '../duplicate-id-tripwire.mjs';
import { buildVerdictRecord, buildLedgerEvent } from '../verdict-ledger.mjs';
import { readRedTeamCheckFact, redTeamPublicationContext } from '../red-team-check-run.mjs';
// The gatherer's PR is #7: its hold lives on that PR's own context.
const RED_TEAM_PUBLICATION_CONTEXT = redTeamPublicationContext(7);
import { recordRedTeamStatus } from '../drain-red-team-evidence.mjs';
import * as redTeamChecks from '../red-team-check-run.mjs';
import { ownerFromGhArgv } from '../github-app-installations.mjs';

const HEAD = 'a'.repeat(40);
const base = () => ({
  repo: 'o/r', num: 7, defaultBranch: 'main',
  pr: { number: 7, title: 't', body: 'A real body', baseRefName: 'main', headRefName: 'lane/x', headRefOid: HEAD, isCrossRepository: false,
    labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }],
    commits: [{ oid: HEAD, messageHeadline: 'x', messageBody: 'Co-Authored-By: Claude <noreply@anthropic.com>' }],
    statusCheckRollup: [] },
  manifest: { live: null },
  netSignals: { scored: true, changedFiles: ['docs/a.md'], diffLines: 2, humanBasisFiles: ['docs/a.md'], cumulativeDiffLines: 2, basisNarrowed: true, netDiffText: { text: 'diff --git a/docs/a.md b/docs/a.md\n@@ -0,0 +1 @@\n+doc\n', scored: true, rev: HEAD }, diffHunks: '' },
  acceptance: { headSha: HEAD, acceptedSha: HEAD, acceptedDiff: null, acceptedContribution: null, operatorClearance: null, humanClearedSha: null, headDiff: null, headContribution: null, headReadFailed: false },
  bodyHistory: { bodies: ['A real body'], complete: true },
  duplicateIds: { main: [] },
  redMain: { source: 'ops/red-main', frozen: false },
  enqueueClearance: null,
  redTeamCheck: { ok: true, reason: 'red-team check run succeeded on head' },
  ledger: { authority: 'labels', folded: null, derived: null },
  pinnedHead: { sha: HEAD },
  gatePaths: { files: ['docs/a.md'] },
});

// Merge one level of fact fields; each call starts with fresh objects and arrays.
function facts(over = {}) {
  const result = base();
  for (const [key, value] of Object.entries(over)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? { ...result[key], ...value } : value;
  }
  return result;
}
function check(input, id, status, ok = false, options) {
  const result = evaluatePrGates(input, options);
  expect(result.results.find((gate) => gate.id === id), JSON.stringify(result.blocking)).toMatchObject({ id, status });
  expect(result.ok, JSON.stringify(result.blocking)).toBe(ok);
  return result;
}
const labels = (...names) => names.map((name) => ({ name }));
const codeql = [{ name: 'CodeQL', status: 'COMPLETED', conclusion: 'FAILURE', completedAt: '2026-01-01T00:00:00Z' }];
const manifestBody = `${MANIFEST_BODY_BEGIN}\n${JSON.stringify({ item: '123', blockedBy: ['9'], dismissedFindings: 2 })}\n${MANIFEST_BODY_END}`;

describe('red-team thread row (mergeGate.redTeamInQueue)', () => {
  const account = { web: { login: 'web-everything', id: 332649731, type: 'Bot' }, operator: { login: 'chalbert', id: 760299, type: 'User' } };
  // Tests run with no per-role apps, so the red team posts under today's app (`account.web`).
  const posted = (body, author = account.web, at = '2026-10-10T02:00:00Z') => ({ author, body, createdAt: at });
  const result = (findings = [], rev = HEAD, at = '2026-10-10T02:00:00Z', author = account.web) =>posted(renderRedTeamComment({ pr: 7, rev, provider: 'codex', model: 'm',
    findings, recheckStatus: 'ok', foldedVerdict: findings.length ? 'changes' : 'accept' }), author, at);
  const numbered = (comments) => comments.map((c, i) => ({ id: `IC_${i}`, ...c }));
  const broken = { summary: 's', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true };
  const notRequired = posted(`${redTeamMarker(7, HEAD)}\n\nRed team not required on this head: card-only diff (policy redTeam.skipCardOnly)`);
  const OLD = '2'.repeat(40);
  const oldResult = result([], OLD);
  const oldId = liveResultGateState([oldResult], 7, OLD).resultId;
  const carry = posted([redTeamGateMarker(7, HEAD, 'no-send-back', oldId),
    buildVerdictCarriedMarker({ fromSha: OLD, toSha: HEAD, patchId: 'c'.repeat(40) }),
    'Review verdict carried across an identical contribution.', oldResult.body.replace(OLD, HEAD)].join('\n'), account.web, '2026-10-10T03:00:00Z');
  const breakResult = result([broken]);
  const breakId = liveResultGateState([breakResult], 7, HEAD).resultId;
  const cap = posted(`${redTeamGateMarker(7, HEAD, 'round-cap', breakId)}\n- 1 confirmed break(s) NOT sent back: cap (#1).`, account.web, '2026-10-10T03:00:00Z');
  const ruling = posted(['✅ review — `review:human` cleared via the sanctioned path', '',
    'Cleared by chalbert via `review-set-label.mjs --to=clear-human` (gate-self).', '',
    buildReviewedShaMarker(HEAD), buildClearedHumanMarker('chalbert')].join('\n'), account.operator, '2026-10-10T04:00:00Z');
  const threadFact = (comments, over = {}) => {
    const thread = numbered(comments);
    return readRedTeamThreadFact({ repo: 'o/r', num: 7, head: HEAD, labels: [], readComments: () => thread,
      readHold: () => ({ ok: true }), readUnedited: () => thread.map((c) => c.id), ...over });
  };
  const evaluate = (redTeamThread, { value = 'hold', mergeEvent = 'merge_group', policy = null, over = {} } = {}) => {
    const lines = [];
    const out = evaluatePrGates(facts({ redTeamThread, duplicateIds: { main: [], group: [] }, ...over }),
      { mergeEvent, policy, redTeamInQueue: { value }, write: (s) => lines.push(s) });
    return { row: out.results.find((g) => g.id === 'red-team'), ok: out.ok, printed: lines.join('') };
  };

  it.each([
    ['no result', []],
    ['an open break', [breakResult]],
    ['another head’s result', [oldResult]],
    ['a stranger’s result', [{ ...result(), author: { login: 'stranger', id: 1, type: 'User' } }]],
    ['our login without a number', [{ ...result(), author: { login: 'web-everything' } }]],
    ['a ruling without an account number', [breakResult, cap, { ...ruling, author: { login: 'chalbert', type: 'User' } }]],
    ['a ruling without an account type', [breakResult, cap, { ...ruling, author: { login: 'chalbert', id: 760299 } }]],
    ['a viewer-authored ruling without an account', [breakResult, cap, { ...ruling, author: { login: 'configured-bot' }, viewerDidAuthor: true }]],
    ['our number without a type', [{ ...result(), author: { login: 'web-everything', id: 332649731 } }]],
  ])('queue + hold: %s holds', (_name, comments) => {
    const fact = threadFact(comments);
    expect(fact.ok).toBe(false);
    expect(evaluate(fact)).toMatchObject({ ok: false, row: { status: 'hold', reason: fact.reason } });
  });

  it('a configured trusted login outside the source roster also needs an account number on every comment', () => {
    const script = `import { readRedTeamThreadFact } from ${JSON.stringify(new URL('../../merge-gate-check.mjs', import.meta.url).href)};
      const comments = JSON.parse(process.argv[1]);
      process.stdout.write(JSON.stringify(readRedTeamThreadFact({ repo: 'o/r', num: 7, head: '${HEAD}', labels: [],
        readComments: () => comments, readHold: () => ({ ok: true }), scope: () => null })));`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script,
      JSON.stringify([result(), posted('operator ruling', { login: 'configured-operator', type: 'User' })])],
    { encoding: 'utf8', env: { ...process.env, WE_OPERATOR_LOGINS: 'configured-operator' }, timeout: 10_000 });
    expect(JSON.parse(out)).toMatchObject({ ok: false, reason: expect.stringContaining('account number and type') });
  });

  it('a setting file that cannot be read holds by itself, and is not judged by the defaults', () => {
    const script = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
      const real = fs.readFileSync;
      const { RED_TEAM_SETTINGS_FILE } = await import(${JSON.stringify(new URL('../red-team-gate.mjs', import.meta.url).href)});
      const { readRedTeamThreadFact } = await import(${JSON.stringify(new URL('../../merge-gate-check.mjs', import.meta.url).href)});
      const comments = JSON.parse(process.argv[1]);
      const ask = () => readRedTeamThreadFact({ repo: 'o/r', num: 7, head: '${HEAD}', labels: [], readComments: () => comments,
        readHold: () => ({ ok: true }), readUnedited: () => comments.map((c) => c.id) });
      const readable = ask();
      fs.readFileSync = (path, ...rest) => (String(path) === String(RED_TEAM_SETTINGS_FILE) ? '{ broken' : real(path, ...rest));
      syncBuiltinESMExports();
      process.stdout.write(JSON.stringify([readable, ask()]));`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(numbered([result()]))],
      { encoding: 'utf8', timeout: 20_000 });
    const [readable, broken] = JSON.parse(out);
    expect(readable, readable.reason).toMatchObject({ ok: true });
    expect(broken).toMatchObject({ ok: false, reason: expect.stringContaining('could not be read') });
    expect(broken.reason.startsWith(RED_TEAM_UNREAD)).toBe(true);
  });

  it('the setting is read once: a later reading that fails does not change what counts as a break', () => {
    // Stricter than the default: a light finding sends the request back. The defaults would only card it.
    const strict = { ...readConfirmedBreaks({ env: {}, strict: true }).value, degraded: 'send-back' };
    const light = result([{ ...broken, impactIfUnfixed: 'degraded' }]);
    const readPolicy = vi.fn(() => { if (readPolicy.mock.calls.length > 1) throw Error('unreadable'); return strict; });
    expect(threadFact([light], { readPolicy })).toEqual({ ok: false, reason: 'post-accept red team confirmed a break requiring send-back' });
    expect(readPolicy).toHaveBeenCalledTimes(1);
  });

  describe('the setting read once is the one every later judgment uses', () => {
    const strict = () => ({ ...readConfirmedBreaks({ env: {}, strict: true }).value, degraded: 'send-back' });

    it('the search for a break recorded before a later clean result', () => {
      // A light finding: only the stricter setting sends it back.
      const light = result([{ ...broken, impactIfUnfixed: 'degraded' }]);
      const clean = result([], HEAD, '2026-10-10T03:00:00Z');
      expect(threadFact([light, clean], { readPolicy: strict })).toEqual({ ok: false, reason: 'post-accept red team confirmed a break requiring send-back' });
    });

    it('what each result comment says is judged without another reading', () => {
      const policy = strict();
      const later = vi.spyOn(redTeamGate, 'readConfirmedBreaks').mockImplementation(() => { throw Error('unreadable'); });
      try { expect(threadFact([result()], { readPolicy: () => policy })).toMatchObject({ ok: true }); }
      finally { later.mockRestore(); }
    });

    it('the second look at a head the rule says has no result', () => {
      const policy = strict();
      const readDisposition = vi.fn(() => ({ result: null, sendBack: [], held: [] }));
      threadFact([], { readPolicy: () => policy, readDisposition });
      expect(readDisposition.mock.calls.map(([options]) => options.setting)).toEqual([policy]);
    });
  });

  it.each([['a clean result', [result()]], ['"not required"', [notRequired]], ['a valid carry', [oldResult, carry]],
    ['a break ruled on by a person', [breakResult, cap, ruling]]])('queue + hold: %s passes', (_name, comments) => {
    const fact = threadFact(comments);
    expect(fact, fact.reason).toMatchObject({ ok: true });
    expect(evaluate(fact)).toMatchObject({ ok: true, row: { status: 'pass' } });
  });

  it('gives the answer the merge service gives for the same thread; only an open break is not a wait', () => {
    for (const comments of [[], [result()], [breakResult], [notRequired], [oldResult, carry], [breakResult, cap, ruling]]) {
      const service = redTeamEnqueueHold({ comments, pr: 7, head: HEAD, repo: 'o/r', env: {} });
      const fact = threadFact(comments);
      expect(fact.ok).toBe(service === null);
      if (service) expect(fact.reason.startsWith(RED_TEAM_WAITING)).toBe(!/confirmed a break/.test(service));
    }
  });

  const later = '2026-10-10T05:00:00Z';
  it.each([
    ['a later clean result', [breakResult, result([], HEAD, later)]],
    ['a later "not required"', [breakResult, { ...notRequired, createdAt: later }]],
    ['a break another of our accounts recorded', [result([broken], HEAD, '2026-10-10T02:00:00Z', account.operator), result([], HEAD, later)]],
  ])('a break once recorded for a head stays a break: %s', (_name, comments) => {
    expect(threadFact(comments)).toEqual({ ok: false, reason: 'post-accept red team confirmed a break requiring send-back' });
  });

  it.each([
    ['a person’s ruling on the break', [breakResult, cap, ruling, result([], HEAD, later)]],
    ['the operator carding the finding', [breakResult, cap, posted(`${redTeamGateMarker(7, HEAD, 'operator-card', breakId)}\n- 1 finding(s) carded by the operator to \`we:backlog/1-x.md\` (#1).`, account.operator, '2026-10-10T04:00:00Z'), result([], HEAD, later)]],
    ['a new head', [result([broken], OLD), result()]],
  ])('the recorded break is released by %s', (_name, comments) => {
    const fact = threadFact(comments);
    expect(fact, fact.reason).toMatchObject({ ok: true });
  });

  it.each([
    ['another of our apps', account.web, { redTeamAccount: 340758665 }],
    ['the operator', account.operator, {}],
  ])('a clean result from %s does not count', (_name, author, over) => {
    expect(threadFact([result([], HEAD, later, author)], over)).toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*red team app/) });
  });

  it('a result with only light findings counts as clean only from the red team app', () => {
    const light = { ...broken, impactIfUnfixed: 'degraded' };
    expect(threadFact([result([light], HEAD, later)])).toMatchObject({ ok: true });
    expect(threadFact([result([light], HEAD, later, account.operator)]))
      .toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*red team app/) });
  });

  it('the red team app is the reviewer role’s, and today’s app while that role is unset', () => {
    const numberOf = (login) => OUR_ACCOUNTS.find((a) => a.login === login).id;
    expect(redTeamResultAccount({ roles: { reviewer: { appId: String(1) } } })).toBe(numberOf('plateau-reviewer'));
    expect(redTeamResultAccount({ roles: {} })).toBe(numberOf('web-everything'));
  });

  it('an edited result comment counts as no result, and an older clean one does not stand in for it', () => {
    for (const comments of [[result()], [result(), result([], HEAD, later)]]) {
      const ids = numbered(comments).map((c) => c.id);
      const fact = threadFact(comments, { readUnedited: () => ids.slice(0, -1) });
      expect(fact).toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*edited/) });
    }
    expect(threadFact([result()], { readUnedited: () => { throw new Error('x'); } })).toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: /) });
  });

  const carded = posted(`${redTeamGateMarker(7, HEAD, 'operator-card', breakId)}\n- 1 finding(s) carded by the operator to \`we:backlog/1-x.md\` (#1).`, account.operator, '2026-10-10T04:00:00Z');
  it.each([
    ['ruling', [breakResult, cap, ruling]],
    ['ruling, with a clean result after it', [breakResult, cap, ruling, result([], HEAD, later)]],
    ['operator card', [breakResult, carded, result([], HEAD, later)]],
    ['cap record', [breakResult, cap, ruling, result([], HEAD, later)], 1],
  ])('an edited %s releases nothing', (_name, comments, edited = comments.findIndex((c) => c === ruling || c === carded)) => {
    expect(threadFact(comments)).toMatchObject({ ok: true });
    const ids = numbered(comments).map((c) => c.id);
    expect(threadFact(comments, { readUnedited: () => ids.filter((_id, i) => i !== edited) }))
      .toEqual({ ok: false, reason: 'red-team evidence unread: a comment that releases a break on this head was edited, so it releases nothing' });
  });

  it('judges the thread as it is after the last look at the publication hold', () => {
    // Each read gives the next thread; the last one repeats.
    const reading = (...threads) => { let n = 0; return () => numbered(threads[Math.min(n++, threads.length - 1)]); };
    const clean = [result()], broke = [result(), result([broken], HEAD, later)];
    const read = (readComments) => threadFact([], { readComments, readUnedited: () => ['IC_0', 'IC_1', 'IC_2', 'IC_3'] });
    // A break published and its hold cleared after the second reading of the comments.
    expect(read(reading(clean, clean, broke))).toEqual({ ok: false, reason: 'post-accept red team confirmed a break requiring send-back' });
    expect(read(reading(clean, clean, [...clean, result([], HEAD, later)]))).toMatchObject({ ok: true });
    let n = 0;
    expect(read(() => numbered(Array.from({ length: (n++ % 3) + 1 }, () => result()))))
      .toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*kept changing/) });
  });

  it('holds an unreadable or incomplete thread after three tries, and passes after two failed reads and a good one', () => {
    let reads = 0;
    const dead = threadFact([], { readComments: () => { reads += 1; throw new Error('HTTP 502'); } });
    expect(reads).toBe(3);
    expect(evaluate(dead).row).toMatchObject({ status: 'hold', reason: expect.stringMatching(/^red-team evidence unread: .*3 tries/) });
    let tries = 0;
    expect(threadFact([result()], { readComments: () => { if (++tries < 3) throw new Error('x'); return numbered([result()]); } }).ok).toBe(true);
  });

  it('reads through the complete REST reader: account number and type arrive, a short page count holds', () => {
    const body = result().body.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
    const edits = { data: { repository: { pullRequest: { comments: { nodes: [{ id: 'IC_1', lastEditedAt: null }], pageInfo: { hasNextPage: false, endCursor: null } } } } } };
    const exec = (count) => (_cmd, args) => (args.includes('--paginate')
      ? `${body}\t2026-10-10T02:00:00Z\tweb-everything\tIC_1\thttps://x\tBot\t332649731\n`
      : JSON.stringify(args.some((a) => String(a).includes('/status?')) ? { total_count: 0, statuses: [] }
        : args.some((a) => String(a).includes('lastEditedAt')) ? edits : count));
    const run = (total) => readRedTeamThreadFact({ repo: 'o/r', num: 7, head: HEAD, labels: [], exec: exec(total) });
    const complete = run({ data: { repository: { pullRequest: { comments: { totalCount: 1 } } } } });
    const short = run({ data: { repository: { pullRequest: { comments: { totalCount: 2 } } } } });
    expect(short.ok).toBe(false);
    expect(complete, complete.reason).toMatchObject({ ok: true });
  });

  it('a publication hold on the head outranks an older clean result, also when set between the reads', () => {
    for (const source of [() => ({ ok: false, reason: 'held' }), (() => { let n = 0; return () => ({ ok: n++ === 0 }); })()]) {
      expect(threadFact([result()], { readHold: source }))
        .toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*not published/) });
    }
    const exec = (_cmd, args) => {
      if (args.some((a) => String(a).includes('/status?'))) {
        return JSON.stringify({ total_count: 1, statuses: [{ context: redTeamPublicationContext(7), state: 'failure' }] });
      }
      return args.includes('--paginate') ? '' : JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
    };
    expect(readRedTeamThreadFact({ repo: 'o/r', num: 7, head: HEAD, labels: [], exec }).reason).toContain('not published');
  });

  it.each([['both'], ['drain']])('drain-direct keeps the hold in the final verdict with placement %s', (placement) => {
    const out = evaluate(threadFact([]), { mergeEvent: 'pull_request', policy: { strategy: 'drain-direct', gatePlacement: { 'red-team': placement } } });
    expect(out).toMatchObject({ ok: false, row: { status: 'hold' } });
  });

  it('the blocked label holds; the pending label is only printed', () => {
    expect(threadFact([result()], { labels: [{ name: 'red-team:blocked' }] })).toEqual({ ok: false, reason: 'state is red-team:blocked' });
    expect(threadFact([result()], { labels: [{ name: 'red-team:pending' }] })).toMatchObject({ ok: true, reason: expect.stringContaining('red-team:pending') });
  });

  it('a kill switch in the environment does not pass a missing result', () => {
    vi.stubEnv('WE_REVIEW_RED_TEAM', '0');
    vi.stubEnv('WE_REVIEW_EXTRA_SEATS', '0');
    try { expect(threadFact([]).ok).toBe(false); } finally { vi.unstubAllEnvs(); }
  });

  it('never prints the text of a read error', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const grant = posted(`<!-- round-extension: ${JSON.stringify({ head: HEAD, standingRuling: 'o/r#1' })} -->`);
      for (const secret of ['token="made up value"', 'made_up_token=abc123madeup', 'line one\nmadeup-secret-two', 'ghp_madeupAAAA']) {
        const fail = () => { throw new Error(secret); };
        const exec = vi.fn(fail);
        for (const fact of [threadFact([], { readComments: fail }), threadFact([result()], { scope: fail }),
          threadFact([grant], { exec })]) {
          const { printed, row } = evaluate(fact);
          expect(`${fact.reason}${printed}${row.reason}`).not.toMatch(/made[ _-]?up/);
        }
        expect(exec).toHaveBeenCalledWith('gh', expect.arrayContaining(['api', 'graphql']), expect.any(Object));
      }
      expect(stderr).not.toHaveBeenCalled();
    } finally { stderr.mockRestore(); }
  });

  it('count: the same facts leave every row as it is today and add one line', () => {
    const fact = threadFact([]);
    // A run with no event and no setting is the evaluator without the thread rule.
    const today = evaluatePrGates(facts({ redTeamThread: fact, duplicateIds: { main: [], group: [] } }), {});
    const counted = evaluate(fact, { value: 'count' });
    expect(counted.row).toEqual(today.results.find((g) => g.id === 'red-team'));
    expect(counted.ok).toBe(true);
    expect(counted.printed).toMatch(/^red-team \(count, v3\): would hold: waiting for the red team: .* \(#7 at aaaaaaaaa\)\n$/);
    expect(evaluate(threadFact([result()]), { value: 'count' }).printed).toMatch(/^red-team \(count, v3\): would pass: /);
  });

  it.each([
    ['the PR run under the queue', 'pull_request', { strategy: 'github-merge-queue' }, 'pass'],
    ['the PR run when the drain merges directly', 'pull_request', { strategy: 'drain-direct' }, 'hold'],
    ['a queue run', 'merge_group', { strategy: 'github-merge-queue' }, 'hold'],
    ['a run with no known event', null, { strategy: 'github-merge-queue' }, 'hold'],
  ])('hold: %s', (_name, mergeEvent, policy, status) => {
    expect(evaluate(threadFact([]), { mergeEvent, policy }).row.status).toBe(status);
  });

  it.each([
    ['failing', 'red-team check run failed'],
    ['publication-held', 'red-team round not confirmed published (GitHub-visible hold, pending); retry check publication before enqueue'],
  ])('hold: a %s check keeps its own reason beside an unsettled thread, and stays a repair', (_name, reason) => {
    const thread = threadFact([]);
    expect(thread.ok).toBe(false);
    const { results } = evaluatePrGates(facts({ redTeamThread: thread, duplicateIds: { main: [], group: [] }, redTeamCheck: { ok: false, reason } }),
      { mergeEvent: 'merge_group', redTeamInQueue: { value: 'hold' }, write: () => {} });
    const row = results.find((g) => g.id === 'red-team');
    expect(row).toMatchObject({ status: 'hold', reason });
    expect(results.filter((g) => g.status === 'hold' || g.status === 'fail-closed')).toEqual([row]);
    expect(GATE_HOLD_CLASS['red-team'](row)).toBe('X');
    const rows = [{ name: 'merge-gate', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/o/r/actions/runs/1/job/123' }];
    const out = excuseMergeGateRows(rows, { prNumber: 7, headSha: HEAD, labels: ['review:accepted', 'ready-to-merge'], setting: 'on',
      readVerdict: () => ({ num: 7, head_sha: HEAD, ok: false, results }) });
    expect(out.rows).toEqual(rows);
  });

  it('an absent fact fails closed under hold, and a failed check run still holds whatever the setting says', () => {
    expect(evaluate(undefined).row.status).toBe('fail-closed');
    for (const value of ['count', 'hold']) {
      expect(evaluate(threadFact([result()]), { value, over: { redTeamGateSource: 'both',
        redTeamCheck: { ok: false, reason: 'red-team check run failed' } } }).row).toMatchObject({ status: 'hold', reason: 'red-team check run failed' });
    }
  });

  it('a queue run that is not handed the setting holds', () => {
    const bare = evaluatePrGates(facts({ redTeamThread: threadFact([result()]), duplicateIds: { main: [], group: [] } }), { mergeEvent: 'merge_group' });
    expect(bare.results.find((g) => g.id === 'red-team')).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('not handed') });
    expect(bare.ok).toBe(false);
  });

  it('the default card-only reader prints no error text', () => {
    const grant = posted(`<!-- round-extension: ${JSON.stringify({ head: HEAD, standingRuling: 'o/r#1' })} -->`);
    const printed = [];
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((s) => { printed.push(String(s)); return true; });
    const errors = vi.spyOn(console, 'error').mockImplementation((...a) => { printed.push(a.join(' ')); });
    const exec = vi.fn(() => '7\n');
    // A sibling checkout that is no git folder: the net read reaches git, which fails without any network.
    const home = mkdtempSync(join(tmpdir(), 'mg-home-'));
    mkdirSync(join(home, 'workspace', 'frontierui', '.git'), { recursive: true });
    vi.stubEnv('HOME', home);
    let cardOnlyAnswer;
    try {
      threadFact([grant], { repo: 'chalbert/frontierui', exec,
        scope: ({ repo, pr }, { cardOnly }) => { cardOnlyAnswer = cardOnly({ repo, number: pr.number,head: pr.headRefOid }); return null; } });
    } finally { vi.unstubAllEnvs(); stderr.mockRestore(); errors.mockRestore(); rmSync(home, { recursive: true, force: true }); }
    expect(exec).toHaveBeenCalled();
    expect(cardOnlyAnswer).toBe(false);
    expect(printed.join('')).toBe('');
  });

  it('an ordinary missing result gives the exact reason the queue retry accepts', () => {
    expect(threadFact([])).toEqual({ ok: false, reason: RED_TEAM_NO_RESULT });
    const unjudged = threadFact([], { readDisposition: () => { throw new Error('x'); } });
    expect(unjudged.reason).toMatch(/^red-team evidence unread: /);
  });

  // Real rule and real reader: each thread gets the same answer from the rule as an empty one, or no result at all.
  const marker = `<!-- we:red-team-advisory pr=7 rev=${HEAD} -->`;
  it.each([
    ['a result comment with a malformed finding line', [posted(`${marker}\n 1. [ Confirmed ] something`, account.web)]],
    ['a result comment that never finished', [posted(`${marker}\nstarted`, account.web)]],
    ['a result comment whose first line is broken', [posted('<!-- we:red-team-advisory pr=7 rev= -->', account.web)]],
    ['a result comment naming the head only in part', [posted(`<!-- we:red-team-advisory pr=7 rev=${HEAD.slice(0, 12)} -->`, account.web)]],
    ['a hold record with no result', [posted(redTeamGateMarker(7, HEAD, 'round-cap'), account.web)]],
  ])('no new queue entry for %s', (_name, comments) => {
    const fact = threadFact(comments);
    expect(fact).toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: /) });
  });

  it.each([
    ['a stranger’s broken marker', posted('<!-- we:red-team-advisory pr=7 rev= -->', { login: 'someone', __typename: 'User', databaseId: 1 })],
    ['a stranger’s partial head', posted(`<!-- we:red-team-advisory pr=7 rev=${HEAD.slice(0, 12)} -->`, { login: 'web-everything', __typename: 'User', databaseId: 1 })],
    ['our broken marker naming another request', posted('<!-- we:red-team-advisory pr=8 rev= -->', account.web)],
    ['our partial head naming another request', posted(`<!-- we:red-team-advisory pr=8 rev=${HEAD.slice(0, 12)} -->`, account.web)],
  ])('the head still only waits beside %s', (_name, comment) => {
    expect(threadFact([comment])).toEqual({ ok: false, reason: RED_TEAM_NO_RESULT });
  });

  it.each(['sendBack', 'held'])('no new queue entry when the recheck reports %s', (list) => {
    const found = { result: null, sendBack: [], held: [], [list]: [{ index: 0 }] };
    expect(threadFact([], { readDisposition: () => found }).reason).toMatch(/^red-team evidence unread: /);
  });

  it('a first read that threw is unread, also when the second one works', () => {
    const unreadable = { author: account.web, get body() { throw new Error('x'); } };
    const fact = threadFact([], { enqueueHold: (args) => redTeamEnqueueHold({ ...args, comments: [unreadable] }) });
    expect(fact.reason).toBe('red-team evidence unread: the thread could not be judged');
  });

  it('a comment of our account without a number is unread evidence, not a wait', () => {
    expect(threadFact([{ author: { login: 'web-everything' }, body: 'x' }]).reason)
      .toBe('red-team evidence unread: a red-team comment names no account number and type');
  });

  it('a result that is not published yet is unread evidence, not a wait', () => {
    const fact = threadFact([], { enqueueHold: () => `${RED_TEAM_UNSEALED_HOLD_PREFIX} (stored evidence not sealed)` });
    expect(fact).toMatchObject({ ok: false, reason: expect.stringMatching(/^red-team evidence unread: .*not published yet/) });
  });

  it('setting: says when the repository variable lifts a hold the settings ask for', () => {
    const load = (declared, value) => loadRedTeamInQueue({ env: { MERGE_GATE_RED_TEAM_IN_QUEUE: value }, platformPath: 'p',
      readDeclared: () => ({ settings: { mergeGate: { redTeamInQueue: declared } }, errors: [], duplicates: [] }),
      readFile: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }); } });
    expect(load('hold', 'count')).toMatchObject({ value: 'count', liftsHold: true });
    for (const [declared, value] of [['count', 'count'], [undefined, 'count'], ['hold', ''], ['hold', 'hold'], ['hold', 'no']]) {
      expect(load(declared, value).liftsHold, `${declared}/${value}`).toBeFalsy();
    }
  });

  it('a lifted hold is printed as a GitHub warning beside the gate line; the verdict stays', () => {
    const run = (redTeamInQueue) => {
      const lines = [];
      const out = evaluatePrGates(facts({ redTeamThread: threadFact([]), duplicateIds: { main: [], group: [] } }),
        { mergeEvent: 'merge_group', redTeamInQueue, write: (s) => lines.push(s) });
      return { out, lines };
    };
    const lifted = run({ value: 'count', liftsHold: true });
    const plain = run({ value: 'count' });
    expect(lifted.out).toEqual(plain.out);
    expect(lifted.lines.slice(0, -1)).toEqual(plain.lines);
    expect(lifted.lines.at(-1)).toMatch(/^::warning title=[^:]+::.*MERGE_GATE_RED_TEAM_IN_QUEUE=count.*\(#7\)\n$/);
    expect(plain.lines.join('')).not.toContain('::warning');
  });

  it('an unknown resolved queue setting holds', () => {
    expect(evaluate(threadFact([]), { value: 'unknown' }).row.status).toBe('hold');
  });

  it('setting: a key written twice in one settings file means hold, never its last value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'repeated-key-'));
    const platform = join(dir, 'platform.txt');
    const load = () => loadRedTeamInQueue({ env: { MERGE_GATE_RED_TEAM_IN_QUEUE: 'count' }, platformPath: platform, settingsAt: { dir, legacyPath: null } });
    try {
      writeFileSync(join(dir, 'gate.json'), '{"mergeGate":{"redTeamInQueue":"count"}}');
      writeFileSync(platform, '{}');
      expect(load()).toMatchObject({ value: 'count' });
      for (const twice of ['{"mergeGate":{"redTeamInQueue":"hold","redTeamInQueue":"count"}}',
        '{"mergeGate":{"redTeamInQueue":"hold"},"mergeGate":{"redTeamInQueue":"count"}}',
        '{"mergeGate":{"redTeamInQueue":"hold","redTeamInQu\\u0065ue":"count"}}']) {
        writeFileSync(join(dir, 'gate.json'), twice);
        expect(load(), twice).toMatchObject({ value: 'hold' });
        writeFileSync(join(dir, 'gate.json'), '{}');
        writeFileSync(platform, twice);
        expect(load(), twice).toMatchObject({ value: 'hold' });
        writeFileSync(platform, '{}');
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
    // The files as they are in this tree hold no repeated key.
    expect(loadRedTeamInQueue({ env: {} }).invalid).toEqual([]);
  });

  it('setting: standard count; a wrong, duplicate or unreadable layer means hold', () => {
    const load = (declared, env = {}) => loadRedTeamInQueue({ env, platformPath: 'p', readDeclared: declared,
      readFile: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }); } }).value;
    const repo = (value) => () => ({ settings: { mergeGate: { redTeamInQueue: value } }, errors: [], duplicates: [] });
    expect(load(repo(undefined))).toBe('count');
    expect(load(repo('hold'))).toBe('hold');
    expect(load(repo('hold'), { MERGE_GATE_RED_TEAM_IN_QUEUE: 'count' })).toBe('count');
    expect(load(repo('count'), { MERGE_GATE_RED_TEAM_IN_QUEUE: '' })).toBe('count');
    expect(load(repo('off'))).toBe('hold');
    expect(load(repo(null))).toBe('hold');
    expect(load(repo(''))).toBe('hold');
    expect(load(repo('count'), { MERGE_GATE_RED_TEAM_IN_QUEUE: 'no' })).toBe('hold');
    expect(load(() => ({ settings: {}, errors: [{ source: 's', error: 'bad' }] }))).toBe('hold');
    expect(load(() => ({ settings: {}, duplicates: [{ path: 'mergeGate.redTeamInQueue', sources: ['a', 'b'] }] }))).toBe('hold');
    expect(load(() => { throw new Error('unreadable'); })).toBe('hold');
  });

  it.each([
    ['null', () => JSON.stringify({ mergeGate: { redTeamInQueue: null } })],
    ['empty', () => JSON.stringify({ mergeGate: { redTeamInQueue: '' } })],
    ['unknown', () => JSON.stringify({ mergeGate: { redTeamInQueue: 'off' } })],
    ['boolean', () => JSON.stringify({ mergeGate: { redTeamInQueue: false } })],
    ['number', () => JSON.stringify({ mergeGate: { redTeamInQueue: 1 } })],
    ['array', () => JSON.stringify({ mergeGate: { redTeamInQueue: ['count'] } })],
    ['object', () => JSON.stringify({ mergeGate: { redTeamInQueue: {} } })],
    ['malformed file', () => '{'],
    ['unreadable file', () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); }],
    ['invalid block', () => JSON.stringify({ mergeGate: null })],
    ['block that is a string', () => JSON.stringify({ mergeGate: 'count' })],
  ])('invalid or unreadable platform redTeamInQueue holds despite valid overrides: %s', (_name, readFile) => {
    const resolved = loadRedTeamInQueue({ env: { MERGE_GATE_RED_TEAM_IN_QUEUE: 'count' }, platformPath: 'p', readFile,
      readDeclared: () => ({ settings: { mergeGate: { redTeamInQueue: 'count' } }, errors: [], duplicates: [] }) });
    expect(resolved).toMatchObject({ value: 'hold', source: expect.stringMatching(/^fail-closed/) });
    expect(resolved.invalid.length).toBeGreaterThan(0);
  });

  it('the workflow passes the repository variable through', () => {
    expect(readFileSync(new URL('../../../.github/workflows/merge-gate.yml', import.meta.url), 'utf8'))
      .toContain("MERGE_GATE_RED_TEAM_IN_QUEUE: ${{ inputs.hold_red_team && 'hold' || vars.MERGE_GATE_RED_TEAM_IN_QUEUE }}");
  });

  it('counting: every queue attempt, merged or not, and every would-hold', () => {
    const log = '2026-12-30T10:00:00.1Z red-team (count, v3): would hold: waiting for the red team: x (#3 at abcdef012)\nnoise\n'
      + '2026-12-30T10:00:00.2Z red-team (count, v3): would pass: settled for this head (#4 at abcdef012)';
    // A line an older rule printed says nothing about this one.
    for (const old of ['(count)', '(hold)', '(count, v1)', '(count, v2)']) {
      expect(attemptsOf(`2026-12-30T10:00:00.1Z red-team ${old}: would pass: settled for this head (#4 at abcdef012)`, 4)).toEqual([{ num: 4, pass: null }]);
    }
    expect(redTeamLines(log)).toEqual([{ num: 3, pass: false, reason: 'waiting for the red team: x' }, { num: 4, pass: true, reason: 'settled for this head' }]);
    const at = (hour) => `2026-12-30T${hour}:00:00Z`;
    const seen = [{ num: 2, pass: true, at: at(10) }, { num: 9, pass: false, reason: 'r', at: at(11) },
      { num: 4, pass: true, at: at(12) }, { num: 5, pass: true, at: at(13) }];
    expect(tally([{ number: 4 }, { number: 5 }], seen)).toEqual({ attempts: 4, inARow: 2, endedAt: { num: 9, why: 'would hold' },
      holds: [{ num: 9, at: at(11), reason: 'r', merged: false }] });
    const table = (n) => `2026-12-31T00:00:00Z #${n}: PASS\n`;
    expect(attemptsOf(`${table(3)}${table(4)}2026-12-31T00:00:01Z red-team (count, v3): would pass: settled for this head (#3 at abc123)\n`, 5))
      .toEqual([{ num: 3, pass: true, reason: 'settled for this head' }, { num: 5, pass: null }, { num: 4, pass: null }]);
    expect(tally([], [{ num: 2, pass: null, at: at(10) }])).toMatchObject({ inARow: 0, endedAt: { num: 2, why: 'no count line' }, holds: [] });
  });
});

describe('red-team queue attempt collector', () => {
  const at = (hour) => `2026-12-30T${hour}:00:00Z`;
  const run = (id, num) => ({ id, name: 'Merge gate', head_branch: `gh-readonly-queue/main/pr-${num}-abcdef`,
    created_at: at(10), updated_at: at(15) });
  const job = (id, hour, conclusion = 'success') => ({ id, name: 'merge-gate', status: 'completed', conclusion, completed_at: at(hour) });
  const line = (num, pass) => `red-team (count, v3): would ${pass ? 'pass' : 'hold'}: reason (#${num} at abc123)\n`;
  const merged = [{ number: 7, mergedAt: at(16) }];
  const now = Date.parse(at(20));
  // 33 days before the merge, through today.
  const days = Array.from({ length: 34 }, (_, i) => new Date(Date.parse('2026-11-27T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10));
  const listPath = (day, page = 1) => `repos/o/r/actions/runs?event=merge_group&created=${day}&per_page=100&page=${page}`;
  const listCall = (args) => /\/runs\?event=merge_group&created=([0-9-]{10})&per_page=100&page=(\d+)$/.exec(args.find((a) => a.startsWith('repos/')) ?? '');
  // One day's answer out of all the runs, as GitHub gives it: that day's count and the asked page of it.
  const dayPage = (runs, [, day, page]) => {
    const rows = runs.filter((r) => r.created_at.startsWith(day));
    return JSON.stringify({ workflow_runs: rows.slice((page - 1) * 100, page * 100), total_count: rows.length });
  };
  const report = (gh) => {
    const printed = [];
    const code = queueCountMain(['--repo=o/r'], { now, gh: (args) => (args[0] === 'pr' ? JSON.stringify(merged) : gh(args)),
      write: (s) => printed.push(s) });
    return { code, text: printed.join('') };
  };
  it('says "merged" for a held PR that the list of merged PRs does not reach', () => {
    const states = { 3: 'MERGED', 4: 'OPEN' };
    const printed = [];
    queueCountMain(['--repo=o/r'], { now, write: (s) => printed.push(s), gh: (args) => {
      if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(merged);
      if (args[0] === 'pr') { if (args[2] === '5') throw new Error('HTTP 502'); return JSON.stringify({ state: states[args[2]] }); }
      const list = listCall(args);
      if (list) return dayPage([run(1, 3)], list);
      return args.some((a) => a.includes('/logs')) ? line(3, false) + line(4, false) + line(5, false) : JSON.stringify({ jobs: [job(1, 14)], total_count: 1 });
    } });
    expect(printed.join('')).toMatch(/#3 \(merged,[^]*#4 \(not merged,[^]*#5 \(merge state unread,/);
  });

  function collect(runs, jobs, logs) {
    const gh = vi.fn((args) => {
      const path = args.find((a) => a.startsWith('repos/'));
      const list = listCall(args);
      if (list) return dayPage(runs, list);
      const runId = /\/runs\/(\d+)\/jobs\?filter=all&per_page=100$/.exec(path)?.[1];
      if (runId) {
        const listed = jobs[runId];
        if (listed instanceof Error) throw listed;
        return JSON.stringify(Array.isArray(listed) ? { jobs: listed, total_count: listed.length } : listed);
      }
      const jobId = /\/jobs\/(\d+)\/logs$/.exec(path)?.[1];
      if (jobId && Object.hasOwn(logs, jobId)) {
        expect(args).toContain('--allow-escape-sequences');
        if (logs[jobId] instanceof Error) throw logs[jobId];
        return logs[jobId];
      }
      throw new Error(`unexpected GitHub call: ${args.join(' ')}`);
    });
    const collected = collectQueueAttempts({ repo: 'o/r', merged, gh, now });
    return { ...collected, result: tally(merged, collected.seen), gh };
  }

  it('keeps a rerun that was started at the end of its 30 days and finished after the cutoff', () => {
    // Merged just after midnight: the run is older than 31 days, its last attempt is inside the counted day.
    const late = { ...run(3, 7), created_at: '2026-11-28T23:50:00Z', updated_at: '2026-12-29T00:10:00Z' };
    const rerun = { ...job(3, 10), completed_at: '2026-12-29T00:10:00Z' };
    const gh = (args) => {
      const list = listCall(args);
      if (list) return dayPage([late], list);
      return args.some((a) => a.includes('/logs')) ? line(7, false) : JSON.stringify({ jobs: [rerun], total_count: 1 });
    };
    const out = collectQueueAttempts({ repo: 'o/r', merged: [{ number: 7, mergedAt: '2026-12-30T00:05:00Z' }], gh, now });
    expect(out).toMatchObject({ complete: true, seen: [{ num: 7, pass: false }] });
  });

  it.each([['a page repeats a run', (i) => (i === 100 ? 1 : i + 1)], ['a run has no id', (i) => (i === 100 ? undefined : i + 1)]])(
    'is incomplete when %s', (_name, id) => {
      const runs = Array.from({ length: 101 }, (_, i) => ({ ...run(id(i), 7), name: 'Other workflow' }));
      const out = collect(runs, {}, {});
      expect(out).toMatchObject({ complete: false, incompleteReason: 'queue run list incomplete on 2026-12-30, page 2' });
    });

  it('asks one query per UTC day, from 33 days before the oldest merge up to and including today', () => {
    const out = collect([run(1, 7)], { 1: [job(1, 14)] }, { 1: line(7, true) });
    expect(out.gh.mock.calls.filter(([args]) => listCall(args)).map(([args]) => args[1])).toEqual(days.map((d) => listPath(d)));
  });

  it('joins the days into one streak ordered by when each attempt ended', () => {
    // The run of the earlier day was rerun after the later day's run had ended.
    const early = { ...run(1, 7), created_at: '2026-12-29T10:00:00Z' };
    const out = collect([run(2, 9), early], { 1: [job(1, 15)], 2: [job(2, 14)] }, { 1: line(7, false), 2: line(9, true) });
    expect(out.seen.map((s) => s.num)).toEqual([7, 9]);
    expect(out.result).toMatchObject({ attempts: 2, inARow: 0, endedAt: { num: 7, why: 'would hold' } });
  });

  it('counts an empty day as complete and a run listed on two days once', () => {
    const gh = vi.fn((args) => {
      const list = listCall(args);
      if (list) return JSON.stringify(['2026-12-29', '2026-12-30'].includes(list[1])
        ? { workflow_runs: [run(1, 7)], total_count: 1 } : { workflow_runs: [], total_count: 0 });
      return args[1].includes('/logs') || args.join(' ').includes('/logs') ? line(7, true)
        : JSON.stringify({ jobs: [job(1, 14)], total_count: 1 });
    });
    const out = collectQueueAttempts({ repo: 'o/r', merged, gh, now });
    expect(out).toMatchObject({ complete: true, unread: 0 });
    expect(out.seen).toHaveLength(1);
  });

  it.each([[999, true], [1000, false]])('a day with %s runs: complete=%s, and an incomplete one is named', (count, complete) => {
    const runs = Array.from({ length: count }, (_, i) => ({ ...run(i + 1, 7), name: 'Other workflow' }));
    const out = collect(runs, {}, {});
    expect(out.complete).toBe(complete);
    expect(out.incompleteReason).toBe(complete ? undefined : 'queue runs created on 2026-12-30 number 1000 or more');
    expect(report(out.gh).code).toBe(complete ? 0 : 1);
  });

  it('one unread day makes the whole count incomplete and names the day', () => {
    const read = collect([run(1, 7)], { 1: [job(1, 14)] }, { 1: line(7, true) }).gh;
    const gh = (args) => {
      if (listCall(args)?.[1] === '2026-12-26') throw new Error('HTTP 502');
      return read(args);
    };
    expect(collectQueueAttempts({ repo: 'o/r', merged, gh, now }))
      .toMatchObject({ complete: false, incompleteReason: 'queue run list unreadable on 2026-12-26, page 1' });
    const { code, text } = report(gh);
    expect(code).toBe(1);
    expect(text).toContain('queue count incomplete: queue run list unreadable on 2026-12-26');
    expect(text).not.toMatch(/queue attempts counted:|would pass, in a row:|would hold: none/);
  });

  it('reads no jobs of a run untouched since the window, so old runs cost no calls', () => {
    const untouched = Array.from({ length: 99 }, (_, i) => ({ ...run(i + 2, 9), created_at: '2026-12-24T10:00:00Z',
      updated_at: '2026-12-24T11:00:00Z' }));
    const out = collect([run(1, 7), ...untouched], { 1: [job(1, 14)] }, { 1: line(7, true) });
    expect(out).toMatchObject({ complete: true, unread: 0 });
    // One list per day, one job list, one log.
    expect(out.gh).toHaveBeenCalledTimes(days.length + 2);
  });

  it.each(['failed', 'short'])('a page %s once and then answered is complete', (fault) => {
    const read = collect([run(1, 7)], { 1: [job(1, 14)] }, { 1: line(7, true) }).gh;
    let faults = 1;
    const gh = vi.fn((args) => {
      if (listCall(args)?.[1] === '2026-12-30' && faults-- > 0) {
        if (fault === 'failed') throw new Error('HTTP 502');
        return JSON.stringify({ workflow_runs: [], total_count: 1 });
      }
      return read(args);
    });
    const out = collectQueueAttempts({ repo: 'o/r', merged, gh, now });
    expect(out).toMatchObject({ complete: true, unread: 0 });
    expect(out.seen).toHaveLength(1);
  });

  it.each([['failed', 'unreadable'], ['short', 'incomplete']])('a page %s three times stops the count', (fault, problem) => {
    const read = collect([], {}, {}).gh;
    let reads = 0;
    const gh = (args) => {
      if (listCall(args)?.[1] !== '2026-12-30') return read(args);
      reads += 1;
      if (fault === 'failed') throw new Error('HTTP 502');
      return JSON.stringify({ workflow_runs: [], total_count: 1 });
    };
    expect(collectQueueAttempts({ repo: 'o/r', merged, gh, now }))
      .toMatchObject({ complete: false, incompleteReason: `queue run list ${problem} on 2026-12-30, page 1` });
    expect(reads).toBe(3);
  });

  it('cancelled queue jobs terminate the streak', () => {
    const jobs = [job(1, 14, 'cancelled'), job(2, 13, 'cancelled'), job(3, 12, 'cancelled'), job(4, 11)];
    const logs = { 1: line(7, true), 2: line(7, false), 3: 'cancelled before counting\n', 4: line(7, true) };
    const out = collect([run(1, 7)], { 1: jobs }, logs);
    expect(out.seen).toEqual([
      { num: 7, pass: true, reason: 'reason', at: at(14) },
      { num: 7, pass: false, reason: 'reason', at: at(13) },
      { num: 7, pass: null, at: at(12) },
      { num: 7, pass: true, reason: 'reason', at: at(11) },
    ]);
    expect(out.result).toEqual({ attempts: 4, inARow: 1, endedAt: { num: 7, why: 'would hold' },
      holds: [{ num: 7, at: at(13), reason: 'reason', merged: true }] });
    const missing = collect([run(1, 7)], { 1: jobs.filter((j) => j.id !== 2) }, logs);
    expect(missing.result).toMatchObject({ attempts: 3, inARow: 1, endedAt: { num: 7, why: 'no count line' } });
  });

  it('collector includes reruns and unmerged attempts', () => {
    const out = collect([run(1, 7), run(2, 9)], { 1: [job(1, 14), job(2, 12)], 2: [job(3, 13)] },
      { 1: line(7, true), 2: line(7, true), 3: line(9, false) });
    expect(out.seen).toEqual([
      { num: 7, pass: true, reason: 'reason', at: at(14) },
      { num: 7, pass: true, reason: 'reason', at: at(12) },
      { num: 9, pass: false, reason: 'reason', at: at(13) },
    ]);
    expect(out.result).toEqual({ attempts: 3, inARow: 1, endedAt: { num: 9, why: 'would hold' },
      holds: [{ num: 9, at: at(13), reason: 'reason', merged: false }] });
  });

  it.each([false, true])('collector includes a recent rerun of an older queue run (across pages=%s)', (acrossPages) => {
    // Created 30 days before the merge, near the end of the time GitHub allows a rerun, and rerun on the day of it.
    const old = { ...run(2, 9), created_at: '2026-11-30T00:00:00Z' };
    const others = acrossPages ? Array.from({ length: 100 }, (_, i) => ({ ...old, id: i + 3, name: 'Other workflow' })) : [];
    const out = collect([run(1, 7), ...others, old], { 1: [job(1, 14), job(3, 12)], 2: [
      { ...job(4, 11), completed_at: old.created_at }, job(2, 13),
    ] }, { 1: line(7, true), 2: line(9, false), 3: line(7, true) });
    expect(out.seen).toContainEqual({ num: 9, pass: false, reason: 'reason', at: at(13) });
    expect(out.unread).toBe(0);
    expect(out.complete).toBe(true);
    expect(out.result).toEqual({ attempts: 3, inARow: 1, endedAt: { num: 9, why: 'would hold' },
      holds: [{ num: 9, at: at(13), reason: 'reason', merged: false }] });
    if (acrossPages) expect(out.gh.mock.calls.some(([args]) => args.includes(listPath('2026-11-30', 2)))).toBe(true);
  });

  it.each(['unreadable', 'missing list', 'malformed list'])('collector and report refuse a %s run-list page', (kind) => {
    const gh = args => {
      if (args[0] === 'pr') return JSON.stringify(merged);
      if (kind === 'unreadable') throw new Error('HTTP 502');
      return JSON.stringify(kind === 'missing list' ? {} : { workflow_runs: {} });
    };
    expect(collectQueueAttempts({ repo: 'o/r', merged, gh, now }))
      .toMatchObject({ complete: false, incompleteReason: 'queue run list unreadable on 2026-11-27, page 1' });
    const { code, text } = report(gh);
    expect(code).toBe(1);
    expect(text).toContain('queue count incomplete:');
    expect(text).not.toMatch(/queue attempts counted:|would pass, in a row:|would hold: none/);
  });

  it.each([0, 1, 100])('collector and report mark a short page incomplete when total_count promises more runs (%s already read)', (read) => {
    const gh = args => {
      if (args[0] === 'pr') return JSON.stringify(merged);
      const list = listCall(args);
      if (list?.[2] === '1') return JSON.stringify({ total_count: 101,
        workflow_runs: Array.from({ length: read }, (_, i) => ({ ...run(i + 1, 7), name: 'Other workflow' })) });
      if (list?.[2] === '2') return JSON.stringify({ total_count: 101, workflow_runs: [] });
      throw new Error(`unexpected call: ${args.join(' ')}`);
    };
    expect(collectQueueAttempts({ repo: 'o/r', merged, gh, now })).toMatchObject({ complete: false,
      incompleteReason: `queue run list incomplete on 2026-11-27, page ${read === 100 ? 2 : 1}` });
    const { code, text } = report(gh);
    expect(code).toBe(1);
    expect(text).toContain('queue count incomplete:');
    expect(text).not.toMatch(/queue attempts counted:|would pass, in a row:|would hold: none/);
  });

  it('the report prints the streak after a complete run-list read', () => {
    const out = collect([run(1, 7)], { 1: [job(1, 14)] }, { 1: line(7, true) });
    const { code, text } = report(out.gh);
    expect(code).toBe(0);
    expect(text).toContain('would pass, in a row: 1');
    expect(text).not.toContain('incomplete');
  });

  it.each(['success', 'cancelled'])('collector records unreadable logs as streak-ending attempts: %s', (conclusion) => {
    const out = collect([run(1, 7)], { 1: [job(1, 14), job(2, 13, conclusion), job(3, 12)] },
      { 1: line(7, true), 2: new Error('logs unavailable'), 3: line(7, false) });
    expect(out.seen).toEqual([
      { num: 7, pass: true, reason: 'reason', at: at(14) },
      { num: 7, pass: null, at: at(13) },
      { num: 7, pass: false, reason: 'reason', at: at(12) },
    ]);
    expect(out.unread).toBe(1);
    expect(out.result).toMatchObject({ attempts: 3, inARow: 1, endedAt: { num: 7, why: 'no count line' },
      holds: [{ num: 7, at: at(12), reason: 'reason', merged: true }] });
  });

  it.each([
    ['no job', []],
    ['unfinished job', [{ ...job(1, 14), status: 'in_progress', completed_at: null }]],
    ['incomplete job listing', { jobs: [job(1, 14)], total_count: 101 }],
    ['unreadable job listing', new Error('jobs unavailable')],
  ])('collector ends the streak on %s', (_name, listed) => {
    const out = collect([run(1, 7)], { 1: listed }, {});
    expect(out.seen).toEqual([{ num: 7, pass: null, at: at(15) }]);
    expect(out.unread).toBe(1);
    expect(out.result).toMatchObject({ attempts: 1, inARow: 0, endedAt: { num: 7, why: 'no count line' } });
  });
});

describe('red-team check run merge gate', () => {
  it('merge-group members sharing a head require their own PR-bound red-team check', () => {
    const gh = () => JSON.stringify({ total_count: 1, check_runs: [{ id: 1, name: 'red-team', head_sha: HEAD,
      external_id: 'o/r#7', app: { id: 5037855 }, status: 'completed', conclusion: 'success' }] });
    const members = [7, 8].map(num => evaluatePrGates(facts({ num, pr: { number: num },
      duplicateIds: { main: [], group: [] }, redTeamCheck: readRedTeamCheckFact({ repo: 'o/r', pr: num,
        headSha: HEAD, appId: 5037855, gh }) }), { mergeEvent: 'merge_group', redTeamInQueue: { value: 'count' }, write: () => {} }));
    expect(members[0].ok).toBe(true);
    expect(members[1].results).toContainEqual(expect.objectContaining({ id: 'red-team', status: 'hold',
      reason: expect.stringMatching(/o\/r#8.*external_id/) }));
    expect(evaluateGroup(members, { nums: [7, 8], complete: true, reasons: [], heads: { 7: HEAD, 8: HEAD } }).ok).toBe(false);
  });
  it.each(['both', 'check-run', 'drain-scan'])('applies the check-run gate according to mode %s', source => {
    const result = evaluatePrGates(facts({ redTeamGateSource: source,
      redTeamCheck: { ok: false, reason: 'no red-team check run on head' } }));
    expect(result.results.find(gate => gate.id === 'red-team')).toMatchObject(source === 'drain-scan'
      ? { status: 'pass', reason: 'redTeamGate.source=drain-scan' } : { status: 'hold' });
    expect(result.ok).toBe(source === 'drain-scan');
  });
  it('passes a successful red-team fact on the PR leg', () => {
    check(facts(), 'red-team', 'pass', true, { mergeEvent: 'pull_request' });
  });

  it.each(['no red-team check run on head', 'red-team check run failed'])('holds the PR leg with the fact reason: %s', reason => {
    const result = check(facts({ redTeamCheck: { ok: false, reason } }), 'red-team', 'hold', false, { mergeEvent: 'pull_request' });
    expect(result.blocking).toContainEqual(expect.objectContaining({ id: 'red-team', reason }));
  });

  it('fails closed when the red-team fact is absent', () => {
    const input = facts();
    delete input.redTeamCheck;
    const result = check(input, 'red-team', 'fail-closed', false, { mergeEvent: 'pull_request' });
    expect(result.blocking.find(g => g.id === 'red-team').reason).toMatch(/red-team|unreadable|missing/i);
  });

  it.each([false, true])('merge_group requires success for both member heads (second succeeds=%s)', secondOk => {
    const other = 'b'.repeat(40);
    const groupHead = 'c'.repeat(40);
    const firstGroup = 'd'.repeat(40);
    const membership = readGroupPrs({ repo: 'o/r', headSha: groupHead, baseSha: 'e'.repeat(40), headRef: '', cwd: '.',
      exec: (cmd, args) => {
        if (cmd === 'git' && args[0] === 'log') return [
          `${firstGroup}\t${'e'.repeat(40)} ${HEAD}\tMerge pull request #7 from o/first`,
          `${groupHead}\t${firstGroup} ${other}\tMerge pull request #8 from o/second`,
        ].join('\n');
        throw new Error('supplemental queue API unavailable');
      } });
    expect(membership).toMatchObject({ complete: true, heads: { 7: HEAD, 8: other } });
    const prs = membership.nums.map(num => {
      const sha = membership.heads[num];
      return evaluatePrGates(facts({ num, pr: { number: num, headRefOid: sha }, pinnedHead: { sha },
        netSignals: { netDiffText: { ...base().netSignals.netDiffText, rev: sha } },
        acceptance: { headSha: sha, acceptedSha: sha }, duplicateIds: { main: [], group: [] },
        redTeamCheck: { ok: num === 7 || secondOk, reason: num === 8 && !secondOk ? 'no red-team check run on head' : 'success' },
      }), { mergeEvent: 'merge_group', redTeamInQueue: { value: 'count' }, write: () => {} });
    });
    const result = evaluateGroup(prs, membership);
    expect(result.ok, JSON.stringify(result)).toBe(secondOk);
    expect(prs.find(pr => pr.num === 7).ok).toBe(true);
    expect(prs.find(pr => pr.num === 8).results).toContainEqual(expect.objectContaining({
      id: 'red-team', status: secondOk ? 'pass' : 'hold',
    }));
    if (!secondOk) expect(result.reason).toContain('#8');
  });
});

describe('evaluatePrGates', () => {
  it.each([
    ['empty', { text: '', scored: true, rev: HEAD }],
    ['unscored', { text: "diff --git a/docs/a.md b/docs/a.md\n@@ -0,0 +1 @@\n+doc\n", scored: false, rev: HEAD }],
    ['unpinned', { text: "diff --git a/docs/a.md b/docs/a.md\n@@ -0,0 +1 @@\n+doc\n", scored: true, rev: 'origin/lane/x' }],
    ['truncated', { text: "diff --git a/docs/a.md b/docs/a.md\n@@ -1,100 +1,100 @@\n", scored: true, rev: HEAD }],
  ])('holds %s test evidence despite matching human clearance', (_name, netDiffText) => {
    check(facts({ netSignals: { netDiffText }, acceptance: { humanClearedSha: HEAD } }), 'test-gaming', 'hold');
  });

  it('holds a patch larger than the review reads until a person clears this head', () => {
    const netDiffText = { text: `diff --git a/docs/a.md b/docs/a.md\n@@ -0,0 +1 @@\n+${'d'.repeat(drainReaders.REVIEWABLE_DIFF_BYTES)}\n`, scored: true, rev: HEAD };
    check(facts({ netSignals: { netDiffText } }), 'review-acceptance', 'hold');
    check(facts({ netSignals: { netDiffText }, acceptance: { humanClearedSha: 'b'.repeat(40) } }), 'review-acceptance', 'hold');
    check(facts({ netSignals: { netDiffText }, acceptance: { humanClearedSha: HEAD } }), 'review-acceptance', 'pass', true);
  });

  it('preserves matching human clearance for genuine test findings', () => {
    const text = "diff --git a/x.test.mjs b/x.test.mjs\n@@ -0,0 +1 @@\n+it.skip('x', () => {});\n";
    check(facts({ netSignals: { netDiffText: { text, scored: true, rev: HEAD } },
      acceptance: { humanClearedSha: HEAD } }), 'test-gaming', 'pass', true);
  });

  it('passes the accepted baseline', () => {
    const result = evaluatePrGates(base());
    expect(result.ok, JSON.stringify(result.blocking)).toBe(true);
    for (const gate of DRAIN_GATES.filter((gate) => gate.where === 'merge-gate')) {
      expect(result.results.find((row) => row.id === gate.id)).toMatchObject({ status: 'pass' });
    }
  });

  it.each([
    ['missing shared red-main source', { redMain: { source: null } }, 'red-main-freeze', 'fail-closed'],
    ['frozen main', { redMain: { frozen: true } }, 'red-main-freeze', 'hold'],
    ['missing candidate label', { pr: { labels: labels('review:accepted') } }, 'candidate-label', 'hold'],
    ['pending review label', { pr: { labels: labels('ready-to-merge', 'review:pending') } }, 'review-hold-labels', 'hold'],
    ['pending acceptance', { pr: { labels: labels('ready-to-merge', 'review:pending') } }, 'review-acceptance', 'hold'],
    ['human review label', { pr: { labels: labels('ready-to-merge', 'review:human') } }, 'review-hold-labels', 'hold'],
    ['unreadable acceptance', { acceptance: { error: 'boom' } }, 'review-acceptance', 'fail-closed'],
    ['stale acceptance', { acceptance: { acceptedSha: 'b'.repeat(40) } }, 'review-acceptance', 'hold'],
    ['blank body', { pr: { body: '   ' } }, 'non-empty-body', 'hold'],
    ['non-default base', { pr: { baseRefName: 'lane/y' } }, 'default-base', 'hold'],
    ['unknown default branch', { defaultBranch: null }, 'default-base', 'fail-closed'],
    ['failed CodeQL', { pr: { statusCheckRollup: codeql } }, 'codeql', 'hold'],
    ['deleted test', { netSignals: { netDiffText: { text: "diff --git a/x.test.mjs b/x.test.mjs\ndeleted file mode 100644\n--- a/x.test.mjs\n+++ /dev/null\n@@ -1 +0,0 @@\n-it('a', () => {})\n", scored: true, rev: HEAD } } }, 'test-gaming', 'hold'],
    ['unscored diff without fallback files', { netSignals: { scored: false } }, 'test-gaming', 'fail-closed'],
    ['removed historical manifest', { bodyHistory: { bodies: ['A real body', manifestBody] } }, 'manifest-baseline', 'hold'],
    ['incomplete body history', { bodyHistory: { complete: false } }, 'manifest-baseline', 'fail-closed'],
    ['tree manifest', { manifest: { fromTree: true } }, 'manifest-baseline', 'fail-closed'],
    ['duplicate on main', { duplicateIds: { main: [{ id: '12' }] } }, 'duplicate-id-on-main', 'hold'],
    ['unreadable duplicates', { duplicateIds: { error: 'x' } }, 'duplicate-id-on-main', 'fail-closed'],
    ['duplicate in group', { duplicateIds: { main: [], group: [{ id: '5' }] } }, 'duplicate-id-on-main', 'hold'],
  ])('%s', (_name, over, id, status) => {
    check(facts(over), id, status);
  });

  it('allows failed CodeQL when explicitly disabled', () => {
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'pass', true, { blockOnCodeQL: false });
  });

  it('requires head-covering enqueue clearance for both manifest ordering gates', () => {
    const live = extractManifestFromBody(manifestBody);
    expect(live).toMatchObject({ item: 123, blockedBy: [9], dismissedFindings: 2 });
    const over = { pr: { body: manifestBody }, manifest: { live } };
    for (const id of ['blocked-by', 'couple-whole']) {
      check(facts(over), id, 'fail-closed');
      check(facts({ ...over, enqueueClearance: { coversHead: true } }), id, 'pass', true);
    }
  });

  it('fails every merge gate closed on a PR read error', () => {
    const result = evaluatePrGates(facts({ prReadError: 'unreadable' }));
    expect(result.ok).toBe(false);
    for (const gate of DRAIN_GATES.filter((gate) => gate.where === 'merge-gate')) {
      expect(result.results.find((row) => row.id === gate.id)).toMatchObject({ status: 'fail-closed' });
    }
  });

  it('reports queue and enqueue ownership without blocking', () => {
    const result = evaluatePrGates(facts());
    expect(result.ok).toBe(true);
    expect(result.blocking).toEqual([]);
    for (const gate of DRAIN_GATES.filter((gate) => gate.where !== 'merge-gate')) {
      expect(result.results.find((row) => row.id === gate.id)).toMatchObject({ status: gate.where });
    }
    expect(result.results).toContainEqual(expect.objectContaining({ id: 'freshness', status: 'queue' }));
    expect(result.results).toContainEqual(expect.objectContaining({ id: 'overlap-yield', status: 'enqueue' }));
  });

  it('skips CodeQL in CI when drain-direct policy keeps it in the drain', () => {
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'skipped-by-policy', true, {
      policy: { strategy: 'drain-direct', gatePlacement: { codeql: 'drain' } },
      mergeEvent: 'pull_request',
    });
  });

  // The merge actually happens in the queue on a merge_group run, whatever strategy is configured: a drain
  // placement there means NO merger re-checks the gate, so it must be evaluated, never skipped.
  it('never skips a gate on a merge_group run, even under drain-direct + placement drain', () => {
    const policy = { strategy: 'drain-direct', gatePlacement: { codeql: 'drain' } };
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'hold', false, { policy, mergeEvent: 'merge_group' });
  });

  it('fails closed to evaluating when the merge event is unknown or omitted', () => {
    const policy = { strategy: 'drain-direct', gatePlacement: { codeql: 'drain' } };
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'hold', false, { policy });
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'hold', false, { policy, mergeEvent: 'workflow_dispatch' });
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'hold', false, { policy, mergeEvent: 'MERGE_GROUP' });
  });

  it('also evaluates every drain-placed gate on a merge_group run (all placements, not just codeql)', () => {
    const gatePlacement = Object.fromEntries(DRAIN_GATES.filter((g) => g.where === 'merge-gate').map((g) => [g.id, 'drain']));
    const result = evaluatePrGates(facts(), { policy: { strategy: 'drain-direct', gatePlacement }, mergeEvent: 'merge_group' });
    expect(result.results.filter((row) => row.status === 'skipped-by-policy')).toEqual([]);
  });

  it('threads the merge event from the CLI: --merge-group runs as merge_group, --pr as pull_request only on a pull_request runner', () => {
    expect(mergeEventOfFlags({ 'merge-group': true }, {})).toBe('merge_group');
    expect(mergeEventOfFlags({ pr: '7' }, { GITHUB_EVENT_NAME: 'pull_request' })).toBe('pull_request');
    expect(mergeEventOfFlags({ pr: '7', 'merge-group': true }, {})).toBe('merge_group');
  });

  // A drain skip needs POSITIVE proof the event is a pull_request. An absent / unrecognised runner event (a local
  // run, workflow_dispatch, a wrong-cased or future event name) must not read as one, or the queue could merge a
  // PR that nothing re-checked.
  it('never reads "pull_request" without proof: no runner event, workflow_dispatch or odd casing evaluates every gate', () => {
    for (const env of [{}, { GITHUB_EVENT_NAME: '' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_EVENT_NAME: 'PULL_REQUEST' }, { GITHUB_EVENT_NAME: 'merge_queue' }, { GITHUB_EVENT_NAME: ' pull_request' }]) {
      expect(mergeEventOfFlags({ pr: '7' }, env)).toBeNull();
      expect(mergeEventOfFlags({}, env)).toBeNull();
    }
    const policy = { strategy: 'drain-direct', gatePlacement: { codeql: 'drain' } };
    check(facts({ pr: { statusCheckRollup: codeql } }), 'codeql', 'hold', false, { policy, mergeEvent: mergeEventOfFlags({ pr: '7' }, {}) });
  });

  it('the live process.env is the default runner event, so a merge_group runner is never read as pull_request', () => {
    const prev = process.env.GITHUB_EVENT_NAME;
    try {
      process.env.GITHUB_EVENT_NAME = 'merge_group';
      expect(mergeEventOfFlags({ pr: '7' })).toBe('merge_group');
      delete process.env.GITHUB_EVENT_NAME;
      expect(mergeEventOfFlags({ pr: '7' })).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.GITHUB_EVENT_NAME; else process.env.GITHUB_EVENT_NAME = prev;
    }
  });

  it('a merge_group run without the group-tree duplicate scan fails duplicate-id-on-main closed; pull_request is unaffected', () => {
    const noGroup = facts({ duplicateIds: { main: [] } });
    const queue = { mergeEvent: 'merge_group', redTeamInQueue: { value: 'count' }, write: () => {} };
    check(noGroup, 'duplicate-id-on-main', 'fail-closed', false, queue);
    check(noGroup, 'duplicate-id-on-main', 'pass', true, { mergeEvent: 'pull_request' });
    check(facts({ duplicateIds: { main: [], group: [] } }), 'duplicate-id-on-main', 'pass', true, queue);
  });

  it('the runner event wins over the flags: GITHUB_EVENT_NAME=merge_group is a merge_group run even via --pr', () => {
    expect(mergeEventOfFlags({ pr: '7' }, { GITHUB_EVENT_NAME: 'merge_group' })).toBe('merge_group');
    expect(mergeEventOfFlags({ pr: '7' }, { GITHUB_EVENT_NAME: 'pull_request' })).toBe('pull_request');
  });

  it('the workflow cannot reach --pr on a merge_group event: no head sha and no PR number fails closed', () => {
    const run = workflowOf('merge-gate.yml').jobs['merge-gate'].steps.find((s) => /merge-gate-check\.mjs/.test(s.run || '')).run;
    // --merge-group is chosen by the group head sha alone; the --pr branches need a PR number / dispatch list,
    // which a merge_group event never carries, and the final else exits 1.
    expect(run).toMatch(/if \[ -n "\$MG_HEAD_SHA" \]; then[\s\S]*--merge-group[\s\S]*elif \[ -n "\$PR_NUMBER" \]/);
    expect(run).toMatch(/else[\s\S]*failing closed[\s\S]*exit 1/);
  });
});

// PR #4708 round 6 (ruled block): a workflow edit must not be acceptable by an AI-reviewable escalation evaluated
// by the very check being edited. The PR-leg run (main's YAML via pull_request_target) holds it for a human.
describe('workflow edits are human-only in the merge-gate evaluator (workflowEditFact)', () => {
  const wfFiles = (files) => ({ gatePaths: { files } });
  it.each([
    ['the gate workflow', ['.github/workflows/merge-gate.yml']],
    ['a new workflow next to ordinary files', ['docs/a.md', '.github/workflows/evil.yml']],
    ['a composite action', ['.github/actions/setup/action.yml']],
    ['the old side of a rename (git --no-renames lists both)', ['.github/workflows/ci.yml', 'docs/ci.yml']],
    ['an odd spelling', ['.GitHub//Workflows\\X.yml']],
  ])('holds %s for a human even with review:accepted and an AI accept at the head', (_n, files) => {
    const result = check(facts(wfFiles(files)), 'review-acceptance', 'hold');
    expect(result.results.find((x) => x.id === 'review-acceptance').reason).toMatch(/human-only/);
  });
  it('passes once a clear-human ceremony reviewed exactly the pinned head', () => {
    check(facts({ ...wfFiles(['.github/workflows/merge-gate.yml']), acceptance: { humanClearedSha: HEAD } }), 'review-acceptance', 'pass', true);
  });
  it('a human clearance of another sha does not carry over', () => {
    const r = check(facts({ ...wfFiles(['.github/workflows/merge-gate.yml']), acceptance: { humanClearedSha: 'b'.repeat(40) } }), 'review-acceptance', 'hold');
    expect(r.results.find((x) => x.id === 'review-acceptance').reason).toMatch(/human clearance is for bbbbbbbbb/);
  });
  it.each([
    ['an unreadable pinned change list', { gatePaths: { error: 'fatal: bad object' } }],
    ['no pinned change list at all', { gatePaths: null }],
    ['no pinned head', { pinnedHead: { sha: null, error: 'head moved' } }],
  ])('fails closed on %s', (_n, over) => {
    check(facts(over), 'review-acceptance', 'fail-closed');
  });
  it('ordinary paths that merely name github or workflows pass', () => {
    check(facts(wfFiles(['docs/github/workflows.md', 'workflows/x.yml'])), 'review-acceptance', 'pass', true);
  });
  it('pull_request_target is the PR leg (the runner event of merge-gate.yml), never merge_group', () => {
    expect(mergeEventOfFlags({ pr: '7' }, { GITHUB_EVENT_NAME: 'pull_request_target' })).toBe('pull_request');
    expect(mergeEventOfFlags({ 'merge-group': true }, { GITHUB_EVENT_NAME: 'pull_request_target' })).toBe('merge_group');
  });
});

describe('merge group helpers', () => {
  it('rejects an empty group and identifies a failing PR', () => {
    expect(evaluateGroup([]).ok).toBe(false);
    expect(evaluateGroup([{ num: 1, ok: true }, { num: 2, ok: false }], { complete: true })).toMatchObject({ ok: false, reason: expect.stringContaining('#2') });
  });

  it('unions ref, subjects and entries up to the group head', () => {
    expect(groupPrNumbers({
      headRef: 'refs/heads/gh-readonly-queue/main/pr-42-abc123', headSha: 'h',
      entries: [
        { position: 1, headCommit: { oid: 'x' }, pullRequest: { number: 40 } },
        { position: 2, headCommit: { oid: 'h' }, pullRequest: { number: 42 } },
        { position: 3, headCommit: { oid: 'z' }, pullRequest: { number: 43 } },
      ], commitSubjects: ['Merge pull request #41 from a/b'],
    })).toEqual([40, 41, 42]);
  });

  it('replaces existing test rows and preserves other checks', () => {
    const other = { name: 'CodeQL', status: 'COMPLETED', conclusion: 'FAILURE' };
    const pr = { mergeable: 'UNKNOWN', mergeStateStatus: 'BEHIND', statusCheckRollup: [
      { name: 'test', conclusion: 'FAILURE' }, { context: 'test', state: 'PENDING' }, other,
    ] };
    const result = asQueuedPr(pr);
    expect(result).toMatchObject({ mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' });
    expect(result.statusCheckRollup).toEqual([other, expect.objectContaining({ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' })]);
    expect(pr.statusCheckRollup).toHaveLength(3);
  });
});

// ── the fact gatherer (merge-gate-check.mjs), driven through an injected exec ─────────────────────────────

const tmpRoots = [];
afterEach(() => { for (const root of tmpRoots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function checkout({ backlog = true, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'merge-gate-'));
  tmpRoots.push(root);
  if (backlog) mkdirSync(join(root, 'backlog'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}
const failure = (stderr) => Object.assign(new Error(stderr), { stderr });
const prJson = (over = {}) => JSON.stringify({ ...base().pr, ...over });
/** An exec that answers by the first matching [regex, handler] over "<cmd> <args…>"; any other call throws. */
function fakeExec(rules) {
  const calls = [];
  const exec = (cmd, args) => {
    const key = `${cmd} ${args.join(' ')}`;
    calls.push(key);
    for (const [re, handler] of rules) {
      if (!re.test(key)) continue;
      if (handler instanceof Error) throw handler;
      return typeof handler === 'function' ? handler(args) : handler;
    }
    throw failure(`unexpected call: ${key}`);
  };
  exec.calls = calls;
  return exec;
}
const GH_FILES = [/pr view 7 .*--json files/, JSON.stringify({ files: [{ path: 'docs/a.md', additions: 1, deletions: 1 }] })];
const GH_PR = [/pr view 7 .*--json number,title/, () => prJson()];
const GH_HISTORY = (totalCount, nodes) => [/api graphql .*userContentEdits/, JSON.stringify({ data: { repository: { pullRequest: { userContentEdits: { totalCount, nodes } } } } })];
const GH_MANIFEST_404 = [/contents\/\.lane-manifest\.json/, failure('gh: Not Found (HTTP 404)')];
const gather = (rules, extra = {}) => gatherPrFacts({
  repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
  exec: fakeExec([...rules, GH_FILES]), ...extra,
});
const evaluated = (facts, id) => evaluatePrGates(facts).results.find((row) => row.id === id);

describe('gatherPrFacts red-team publication hold', () => {
  it('a moved live head with a clean result cannot replace the queue pinned head', () => {
    const clean = renderRedTeamComment({ pr: 7, rev: HEAD, provider: 'codex', model: 'm', findings: [], recheckStatus: 'ok', foldedVerdict: 'accept' });
    const body = clean.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
    const rules = [GH_PR,
      [/commits\/a{40}\/status\?/, JSON.stringify({ total_count: 0, statuses: [] })],
      [/api --paginate .*issues\/7\/comments/, `${body}\t2026-10-10T02:00:00Z\tweb-everything\tIC_1\thttps://x\tBot\t332649731\n`],
      [/api graphql .*comments\{totalCount/, JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 1 } } } } })],
      [/api graphql .*lastEditedAt/, JSON.stringify({ data: { repository: { pullRequest: { comments: { nodes: [{ id: 'IC_1', lastEditedAt: null }],
        pageInfo: { hasNextPage: false, endCursor: null } } } } } })]];
    expect(gather(rules).redTeamThread).toMatchObject({ ok: true });
    expect(gather(rules, { expectedHeadSha: 'b'.repeat(40), requireExpectedHead: true }).redTeamThread)
      .toEqual({ ok: false, reason: 'red-team evidence unread: head not pinned' });
  });

  const GH_SUCCESS = [/commits\/a{40}\/check-runs/, JSON.stringify({ total_count: 1, check_runs: [{ id: 1, name: 'red-team',
    head_sha: HEAD, external_id: 'o/r#7', app: { id: 5037855 }, status: 'completed', conclusion: 'success' }] })];
  const holdEnv = (source, { hold = false } = {}) => {
    const root = checkout({ backlog: false });
    const runs = join(root, 'runs');
    mkdirSync(join(root, 'red-team-status'), { recursive: true });
    if (hold) writeFileSync(join(root, 'red-team-status', `${encodeURIComponent('o/r')}-7-${HEAD}.json.unpublished`), '{"status":"finished"}');
    return { WE_SHARED_RUNS_DIR: runs, WE_APP_ID: '5037855', WE_RED_TEAM_GATE_SOURCE: source };
  };

  const GH_NO_HOLD = [/commits\/a{40}\/status\?/, JSON.stringify({ total_count: 0, statuses: [] })];
  const GH_REMOTE_HOLD = [/commits\/a{40}\/status\?/, JSON.stringify({ total_count: 1, statuses: [{ id: 3,
    context: RED_TEAM_PUBLICATION_CONTEXT, state: 'failure' }] })];
  const history = (...statuses) => [/commits\/a{40}\/statuses\?/, JSON.stringify(statuses.map((s, i) => ({ id: statuses.length - i,
    context: RED_TEAM_PUBLICATION_CONTEXT, ...s })))];
  const GH_HOLD_HISTORY = history({ state: 'failure', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } });

  it.each(['check-run', 'both'])('a GitHub-visible hold outranks an older published success on a host with no drain store (%s)', source => {
    const facts = gather([GH_PR, GH_SUCCESS, GH_REMOTE_HOLD, GH_HOLD_HISTORY], { env: holdEnv(source) });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/GitHub-visible hold/) });
    expect(evaluated(facts, 'red-team')).toMatchObject({ status: 'hold' });
  });

  it('an unreadable or incomplete GitHub-visible hold fails closed', () => {
    expect(gather([GH_PR, GH_SUCCESS, [/commits\/a{40}\/status\?/, failure('HTTP 502')]], { env: holdEnv('check-run') }).redTeamCheck)
      .toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold unreadable/) });
    expect(gather([GH_PR, GH_SUCCESS, [/commits\/a{40}\/status\?/, JSON.stringify({ total_count: 101, statuses: [] })]],
      { env: holdEnv('check-run') }).redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/incomplete/) });
  });

  const GH_LATEST_SUCCESS = [/commits\/a{40}\/status\?/, JSON.stringify({ total_count: 1,
    statuses: [{ id: 4, context: RED_TEAM_PUBLICATION_CONTEXT, state: 'success' }] })];
  it('a hold cleared by the trusted writer passes', () => {
    const facts = gather([GH_PR, GH_SUCCESS, GH_LATEST_SUCCESS, history({ state: 'success', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } },
      { state: 'failure', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } })], { env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: true, reason: 'red-team check run succeeded on head' });
  });

  it('a success posted by an untrusted token (e.g. a workflow) cannot clear the hold', () => {
    const facts = gather([GH_PR, GH_SUCCESS, GH_LATEST_SUCCESS, history({ state: 'success', creator: { login: 'github-actions[bot]' } },
      { state: 'failure', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } })], { env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/GitHub-visible hold/) });
  });

  it('a local hold created during the check read outranks the success that read returned', () => {
    const env = holdEnv('check-run');
    const marker = join(env.WE_SHARED_RUNS_DIR, '..', 'red-team-status', `${encodeURIComponent('o/r')}-7-${HEAD}.json.unpublished`);
    const facts = gather([GH_PR, [GH_SUCCESS[0], () => { writeFileSync(marker, '{"status":"running"}'); return GH_SUCCESS[1]; }], GH_NO_HOLD], { env });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/not confirmed published/) });
  });

  it('a GitHub-visible hold set during the check read outranks the success that read returned', () => {
    let held = false;
    const facts = gather([GH_PR, [GH_SUCCESS[0], () => { held = true; return GH_SUCCESS[1]; }],
      [GH_NO_HOLD[0], () => (held ? GH_REMOTE_HOLD : GH_NO_HOLD)[1]], GH_HOLD_HISTORY], { env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/GitHub-visible hold/) });
  });

  it('a hold set, a new round posted and the hold cleared between the two reads still holds (check re-read)', () => {
    let checkReads = 0;
    const IN_PROGRESS = JSON.stringify({ total_count: 2, check_runs: [JSON.parse(GH_SUCCESS[1]).check_runs[0],
      { id: 2, name: 'red-team', head_sha: HEAD, external_id: 'o/r#7', app: { id: 5037855 }, status: 'in_progress', conclusion: null }] });
    const facts = gather([GH_PR, [GH_SUCCESS[0], () => (++checkReads === 1 ? GH_SUCCESS[1] : IN_PROGRESS)], GH_LATEST_SUCCESS,
      history({ state: 'success', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } }, { state: 'failure', creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 } })],
    { env: holdEnv('check-run') });
    expect(checkReads).toBe(2);
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/in progress/) });
  });

  it('a hold set after the hold read, with a new unvalidated success seen by the check re-read, still holds (hold re-read)', () => {
    // The writer sets its hold, then posts its success, then validates, then clears. The gate's first hold read
    // runs before the hold is set; the check re-read then sees the new, not yet validated success as the newest run.
    let checkReads = 0;
    let held = false;
    const NEWER_SUCCESS = JSON.stringify({ total_count: 2, check_runs: [JSON.parse(GH_SUCCESS[1]).check_runs[0],
      { id: 2, name: 'red-team', head_sha: HEAD, external_id: 'o/r#7', app: { id: 5037855 }, status: 'completed', conclusion: 'success' }] });
    const exec = fakeExec([GH_PR, [GH_SUCCESS[0], () => {
      if (++checkReads === 1) return GH_SUCCESS[1];
      held = true;
      return NEWER_SUCCESS;
    }], [GH_NO_HOLD[0], () => (held ? GH_REMOTE_HOLD : GH_NO_HOLD)[1]], GH_HOLD_HISTORY, GH_FILES]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
      exec, env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/GitHub-visible hold/) });
    expect(evaluated(facts, 'red-team')).toMatchObject({ status: 'hold' });
    expect(checkReads).toBe(2);
    expect(exec.calls.filter(call => /commits\/a{40}\/status\?/.test(call))).toHaveLength(2);
  });

  it('an unreadable hold re-read after the check re-read fails closed', () => {
    let holdReads = 0;
    const facts = gather([GH_PR, GH_SUCCESS, [GH_NO_HOLD[0], () => {
      if (++holdReads === 1) return GH_NO_HOLD[1];
      throw failure('HTTP 502');
    }]], { env: holdEnv('check-run') });
    expect(holdReads).toBe(2);
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold unreadable/) });
  });

  it('a success that is still the newest run after the hold read passes, with exactly two check reads', () => {
    const exec = fakeExec([GH_PR, GH_SUCCESS, GH_NO_HOLD, GH_FILES]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
      exec, env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: true });
    expect(exec.calls.filter(call => /check-runs/.test(call))).toHaveLength(2);
  });

  it('drain-scan (rollback) ignores both holds and reads no check or status', () => {
    const exec = fakeExec([GH_PR, GH_SUCCESS, GH_REMOTE_HOLD, GH_FILES]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
      exec, env: holdEnv('drain-scan', { hold: true }) });
    expect(facts.redTeamCheck).toEqual({ ok: true, reason: 'redTeamGate.source=drain-scan' });
    expect(exec.calls.some(call => /check-runs|\/status\?/.test(call))).toBe(false);
  });

  it('an unpinned head holds on the pin error and reads no hold', () => {
    const exec = fakeExec([GH_PR, GH_SUCCESS, GH_REMOTE_HOLD, GH_FILES]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
      exec, env: holdEnv('check-run', { hold: true }), expectedHeadSha: 'c'.repeat(40) });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/red-team head not pinned: head moved/) });
    expect(exec.calls.some(call => /check-runs|\/status\?/.test(call))).toBe(false);
  });

  // The writer (drain host) and CI do NOT share a filesystem: only GitHub carries the hold between them.
  it('already queued member rejects an unpublished newer round (separate CI storage)', () => {
    const github = { checkRuns: [{ id: 1, name: 'red-team', head_sha: HEAD, external_id: 'o/r#7', app: { id: 5037855 },
      status: 'completed', conclusion: 'success' }], statuses: [] };
    const writerGh = args => {
      const statusPost = /^repos\/o\/r\/statuses\/(a{40})$/.exec(args[1]);
      if (!statusPost) throw Error(`unexpected writer call ${args.join(' ')}`);
      return '';
    };
    const writerEnv = holdEnv('check-run');
    const status = { repo: 'o/r', pr: 7, loopPayload: { findings: { read: { netBasis: { rev: HEAD } } } }, status: 'running' };
    const outage = recordRedTeamStatus(status, { env: writerEnv, log: () => {}, appWriterProbe: () => {},
      gh: (args, opts) => { writerGh(args); github.statuses.unshift({ id: github.statuses.length + 10, creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 }, ...JSON.parse(opts.input) }); return ''; },
      postCheckRun: () => ({ ok: false, reason: 'checks API unavailable' }) });
    expect(outage).toMatchObject({ published: false, reason: expect.stringContaining('GitHub-visible publication hold set') });
    const ciRules = () => [GH_PR,
      [/commits\/a{40}\/check-runs/, () => JSON.stringify({ total_count: github.checkRuns.length, check_runs: github.checkRuns })],
      [/commits\/a{40}\/status\?/, () => {
        const latest = [...new Map([...github.statuses].reverse().map(s => [s.context, s])).values()];
        return JSON.stringify({ total_count: latest.length, statuses: latest });
      }],
      [/commits\/a{40}\/statuses\?/, () => JSON.stringify(github.statuses)]];
    // CI has its own, empty status store.
    const ci = () => gather(ciRules(), { env: holdEnv('check-run') });
    expect(ci().redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/GitHub-visible hold/) });
    // Publication recovers: the running check posts, the hold clears, and the in-progress check still holds.
    const recovered = recordRedTeamStatus(status, { env: writerEnv, log: () => {}, appWriterProbe: () => {},
      gh: (args, opts) => { writerGh(args); github.statuses.unshift({ id: github.statuses.length + 10, creator: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 }, ...JSON.parse(opts.input) }); return ''; },
      postCheckRun: ({ payload: check }) => { github.checkRuns.push({ ...check, id: github.checkRuns.length + 1, app: { id: 5037855 } }); return { ok: true }; } });
    expect(recovered).toEqual({ published: true });
    expect(github.statuses[0]).toMatchObject({ context: RED_TEAM_PUBLICATION_CONTEXT, state: 'success' });
    expect(ci().redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/in progress/) });
  });

  it.each(['check-run', 'both'])('a durable local hold outranks an older published success (%s)', source => {
    const facts = gather([GH_PR, GH_SUCCESS, GH_NO_HOLD], { env: holdEnv(source, { hold: true }) });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/not confirmed published/) });
    expect(evaluated(facts, 'red-team')).toMatchObject({ status: 'hold' });
  });

  it('a hold stored under the canonical lowercase slug holds a mixed-case --repo', () => {
    const facts = gather([[/pr view 7 .*--json number,title/, () => prJson()], [/commits\/a{40}\/check-runs/,
      JSON.stringify({ total_count: 1, check_runs: [{ id: 1, name: 'red-team', head_sha: HEAD, external_id: 'O/R#7',
        app: { id: 5037855 }, status: 'completed', conclusion: 'success' }] })]],
    { repo: 'O/R', env: holdEnv('check-run', { hold: true }) });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/not confirmed published/) });
  });

  it('a published success with no local hold passes', () => {
    const facts = gather([GH_PR, GH_SUCCESS, GH_NO_HOLD], { env: holdEnv('check-run') });
    expect(facts.redTeamCheck).toMatchObject({ ok: true });
  });

  it('an unreadable local hold fails closed', () => {
    const env = holdEnv('check-run');
    // A file where the status directory should be makes stat fail with ENOTDIR, not ENOENT.
    const blocker = join(env.WE_SHARED_RUNS_DIR, '..', 'blocker');
    writeFileSync(blocker, '');
    const facts = gather([GH_PR, GH_SUCCESS, GH_NO_HOLD], { env: { ...env, WE_SHARED_RUNS_DIR: join(blocker, 'x', 'runs') } });
    expect(facts.redTeamCheck).toMatchObject({ ok: false, reason: expect.stringMatching(/hold unreadable; operator must inspect/) });
  });
});

describe('gatherPrFacts (injected exec)', () => {
  it('gatherPrFacts graphql fields bind the repository', () => {
    const calls = [];
    const policy = vi.spyOn(redTeamChecks, 'readRedTeamGateSource').mockReturnValue({ value: { source: 'drain-scan' } });
    try {
      const exec = fakeExec([
        [/pr view 7 .*--json number,title/, prJson({ labels: [] })], GH_MANIFEST_404,
        [/api graphql .*userContentEdits/, argv => {
          calls.push(argv);
          return JSON.stringify({ data: { repository: { pullRequest: { userContentEdits: { totalCount: 0, nodes: [] } } } } });
        }],
      ]);
      const facts = gatherPrFacts({ repo: 'frontier-ui/frontierui', num: 7, cwd: checkout(), defaultBranch: 'main',
        ledgerConfig: { authority: 'labels' }, env: {}, exec });
      expect(facts.bodyHistory).toMatchObject({ complete: true });
      expect(calls).toHaveLength(1);
      const [argv] = calls;
      expect(ownerFromGhArgv(argv)).toBe('frontier-ui');
      const query = argv.find(arg => arg.startsWith('query=')).slice(6);
      const declared = [...query.matchAll(/\$(\w+)\s*:/g)].map(match => match[1]);
      const fields = argv.filter((arg, i) => ['-f', '-F'].includes(argv[i - 1]) && !arg.startsWith('query='));
      expect(fields.map(field => field.split('=')[0]).sort()).toEqual(declared.sort());
      expect(fields).toEqual(expect.arrayContaining(['owner=frontier-ui', 'name=frontierui', 'pr=7']));
    } finally { policy.mockRestore(); }
  });

  it('turns a PR read error into fail-closed on every merge gate', () => {
    const facts = gather([[/pr view 7 .*--json number,title/, failure('HTTP 502')]]);
    expect(facts.prReadError).toContain('502');
    const result = evaluatePrGates(facts);
    expect(result.ok).toBe(false);
    for (const gate of DRAIN_GATES.filter((g) => g.where === 'merge-gate')) expect(result.results.find((r) => r.id === gate.id).status).toBe('fail-closed');
  });

  it('splits the manifest read: 404 is "no manifest", any other error is a fail-closed review gate', () => {
    const rules = (manifest) => [GH_PR, manifest, GH_HISTORY(1, [])];
    const missing = gather(rules(GH_MANIFEST_404));
    expect(missing.manifest).toEqual({ live: null });
    const broken = gather(rules([/contents\/\.lane-manifest\.json/, failure('HTTP 500 server error')]));
    expect(broken.manifest.error).toContain('500');
    expect(evaluated(broken, 'review-acceptance').status).toBe('fail-closed');
  });

  it('flags truncated body history as incomplete and a failed history read as an error', () => {
    const truncated = gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(3, [{ diff: 'a' }])]);
    expect(truncated.bodyHistory.complete).toBe(false);
    expect(evaluated(truncated, 'manifest-baseline').status).toBe('fail-closed');
    const failed = gather([GH_PR, GH_MANIFEST_404, [/api graphql/, failure('rate limited')]]);
    expect(failed.bodyHistory.error).toContain('rate limited');
    expect(evaluated(failed, 'manifest-baseline').status).toBe('fail-closed');
    expect(gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(2, [{ editedAt: '2026-10-02T00:00:00Z', diff: 'A real body' }, { editedAt: '2026-10-01T00:00:00Z', diff: 'old body' }])]).bodyHistory).toMatchObject({ complete: true });
  });

  it('never marks body history complete when an edit node has no readable diff (null/redacted/non-string)', () => {
    // GraphQL UserContentEdit.diff is nullable: a deleted or redacted edit counts toward totalCount but carries no body,
    // so the baseline would silently skip a version that may have held the manifest.
    for (const node of [{ diff: null }, {}, null, { diff: 42 }, { diff: ['x'] }]) {
      const facts = gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(2, [{ editedAt: '2026-10-02T00:00:00Z', diff: 'A real body' }, node])]);
      expect(facts.bodyHistory.complete, JSON.stringify(node)).toBe(false);
      expect(evaluated(facts, 'manifest-baseline').status, JSON.stringify(node)).toBe('fail-closed');
    }
    // a fully readable history is still complete (the empty-string body is a real, readable version)
    expect(gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(2, [{ editedAt: '2026-10-02T00:00:00Z', diff: 'A real body' }, { editedAt: '2026-10-01T00:00:00Z', diff: '' }])]).bodyHistory.complete).toBe(true);
  });

  it('fails closed when the pinned head sha is not fetchable — never falls back to the live gh file list', () => {
    const facts = gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(1, [])]);
    expect(facts.netSignals).toMatchObject({ scored: false, error: expect.stringContaining('not fetchable') });
    expect(facts.netSignals.fallbackFiles).toBeUndefined();
    expect(evaluated(facts, 'test-gaming').status).toBe('fail-closed');
    expect(evaluated(facts, 'review-acceptance').status).toBe('fail-closed');
  });

  it('reports a missing backlog dir as an error and a duplicate id as a hold', () => {
    const rules = [GH_PR, GH_MANIFEST_404, GH_HISTORY(1, [])];
    expect(evaluated(gather(rules, { cwd: checkout({ backlog: false }) }), 'duplicate-id-on-main').status).toBe('fail-closed');
    const dupRoot = checkout({ files: {} });
    writeFileSync(join(dupRoot, 'backlog', '9001-a.md'), '# a');
    writeFileSync(join(dupRoot, 'backlog', '9001-b.md'), '# b');
    const row = evaluated(gather(rules, { cwd: dupRoot }), 'duplicate-id-on-main');
    expect(row.status).toBe('hold');
    // the reason names the colliding id and files (findDuplicateIds returns {num, names}, not {id})
    expect(findDuplicateIds(join(dupRoot, 'backlog'))).toEqual([{ num: '9001', names: ['9001-a.md', '9001-b.md'] }]);
    expect(row.reason).toBe('duplicate backlog ids: #9001 (9001-a.md + 9001-b.md)');
    expect(row.reason).not.toContain('[object Object]');
  });

  it('reads the group tree duplicate scan result through to the gate', () => {
    const facts = gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(1, [])], { groupDuplicateIds: [{ num: '5', names: ['a', 'b'] }] });
    expect(evaluated(facts, 'duplicate-id-on-main')).toMatchObject({ status: 'hold', reason: expect.stringContaining('#5 (a + b)') });
    // a group tree that could not be scanned is an error (fail closed), never a fake duplicate entry
    const missing = gather([GH_PR, GH_MANIFEST_404, GH_HISTORY(1, [])], { groupDuplicateIds: { error: 'group tree has no backlog dir' } });
    expect(evaluated(missing, 'duplicate-id-on-main')).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('group tree') });
  });
});

describe('ledger gate fails closed on unverifiable head/coverage (#5303)', () => {
  const clearing = (coverage) => ({ folded: { clears: true, current: { coverage } }, derived: { clears: true, holds: [] } });
  it('otherwise-clearing facts with absent coverage head fail closed for both/ledger, and labels is unchanged', () => {
    for (const authority of ['both', 'ledger']) {
      for (const coverage of [undefined, {}, { headSha: '' }, { headSha: 7 }]) {
        const f = facts({ ledger: { authority, ...clearing(coverage) } });
        expect(evaluated(f, 'ledger'), authority + JSON.stringify(coverage)).toMatchObject({ status: 'fail-closed' });
        expect(evaluatePrGates(f).ok).toBe(false);
      }
      expect(evaluated(facts({ ledger: { authority, ...clearing({ headSha: HEAD }) } }), 'ledger').status).toBe('pass');
    }
    const labelsMode = facts({ ledger: { authority: 'labels', ...clearing(undefined) } });
    expect(evaluated(labelsMode, 'ledger').status).toBe('pass');
  });
  it('an unavailable live head fails closed for both/ledger', () => {
    const f = facts({ ledger: { authority: 'ledger', ...clearing({ headSha: HEAD }) } });
    f.pr = { ...f.pr, headRefOid: '' };
    expect(evaluated(f, 'ledger')).toMatchObject({ status: 'fail-closed' });
  });
  it('malformed holds fail closed instead of throwing out of the evaluator', () => {
    const f = facts({ ledger: { authority: 'both', folded: { clears: true, current: { coverage: { headSha: HEAD } } }, derived: { clears: true, holds: 'ledger-unreadable' } } });
    expect(() => evaluatePrGates(f)).not.toThrow();
    expect(evaluated(f, 'ledger')).toMatchObject({ status: 'fail-closed' });
  });
});

describe('gatherPrFacts reads the shared verdict ledger (#5802)', () => {
  const record = (over = {}) => buildVerdictRecord({ repo: 'o/r', pr: 7, verdict: 'accepted',
    headSha: HEAD, at: '2026-10-01T00:00:00Z', source: 'test', ...over });
  const read = (authority, text, { size = Buffer.byteLength(text), blobError = null, labels } = {}) => {
    const exec = fakeExec([
      [/^git fetch --quiet origin .*ops\/review-requests/, ''],
      [/^git ls-tree --name-only origin\/ops\/review-requests -- verdict-ledger\/o-r.jsonl$/, 'verdict-ledger/o-r.jsonl\n'],
      [/^git rev-parse --verify --quiet origin\/ops\/review-requests:verdict-ledger\/o-r.jsonl$/, 'b'.repeat(40)],
      [/^git cat-file -s b{40}$/, String(size)],
      [/^git cat-file blob b{40}$/, blobError ?? text],
      [/pr view 7 .*--json number,title/, () => prJson(labels ? { labels } : {})],
      GH_MANIFEST_404, GH_HISTORY(0, []),
    ]);
    const f = gather([], { exec, ledgerConfig: { authority } });
    return { f, exec, result: evaluated(f, 'ledger') };
  };
  const log = (...rows) => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

  it.each(['ledger', 'both'])('%s passes a current clearance and holds a non-clearing verdict', authority => {
    const clear = read(authority, log(record()));
    expect(clear.f.ledger.folded).toMatchObject({ pr: 7, clears: true });
    expect(clear.f.ledger.derived).toMatchObject({ clears: true, holds: [] });
    expect(clear.result.status).toBe('pass');
    expect(clear.exec.calls).toContain('git cat-file blob ' + 'b'.repeat(40));
    expect(clear.exec.calls.some(c => /push|worktree|checkout|commit/.test(c) && /ops\/review-requests/.test(c))).toBe(false);
    expect(read(authority, log(record({ verdict: 'changes' }))).result.status).toBe('hold');
  });

  it.each(['ledger', 'both'])('%s scopes clearance to repo, PR and current head', authority => {
    for (const over of [{ repo: 'other/repo' }, { pr: 8 }, { headSha: 'c'.repeat(40) }]) {
      expect(read(authority, log(record(over))).result.status, JSON.stringify(over)).toBe('hold');
    }
    expect(read(authority, '').result.status).toBe('hold');
  });

  it.each(['ledger', 'both'])('%s derives event holds as well as folding verdicts', authority => {
    const hold = buildLedgerEvent({ repo: 'o/r', pr: 7, type: 'hold', at: '2026-10-02T00:00:00Z',
      source: 'test', reasonCode: 'ci-red', holdSource: 'drain', reason: 'CI red' });
    const out = read(authority, log(record(), hold));
    expect(out.f.ledger.folded.clears).toBe(true);
    expect(out.f.ledger.derived.clears).toBe(false);
    expect(out.result.status).toBe('hold');
  });

  it.each(['ledger', 'both'])('%s fails closed on malformed, truncated or failed reads', authority => {
    const good = log(record());
    for (const text of [good + '{bad json}\n', good + '{}\n']) {
      expect(read(authority, text).result.status).toBe('fail-closed');
    }
    // Even truncation exactly at a valid row boundary must not silently hide a later hold.
    expect(read(authority, good, { size: Buffer.byteLength(good) + 100 }).result.status).toBe('fail-closed');
    expect(read(authority, good, { blobError: failure('spawnSync git ENOBUFS') }).result.status).toBe('fail-closed');
  });

  it('both still respects uncleared labels and labels authority avoids ledger IO', () => {
    expect(read('both', log(record()), { labels: [{ name: 'review:human' }] }).result.status).toBe('hold');
    const labels = read('labels', '{malformed}');
    expect(labels.result.status).toBe('pass');
    expect(labels.exec.calls.some(c => c.includes('ops/review-requests'))).toBe(false);
  });
});

describe('ledger authority (mergeGate.reviewAuthority) reaches the evaluator', () => {
  const rules = [GH_PR, GH_MANIFEST_404, GH_HISTORY(1, [])];
  it('honors configured ledger authority and refuses unreadable ledger evidence', () => {
    expect(evaluated(gather(rules, { ledgerConfig: { authority: 'labels' } }), 'ledger').status).toBe('pass');
    for (const authority of ['both', 'ledger', 'bogus']) {
      const facts = gather(rules, { ledgerConfig: { authority } });
      expect(facts.ledger.authority, authority).toBe(authority);
      expect(evaluated(facts, 'ledger'), authority).toMatchObject({ status: 'fail-closed' });
      expect(evaluatePrGates(facts).ok).toBe(false);
    }
  });

  it('defaults an unset authority to labels but fails closed when the settings could not be read', () => {
    expect(evaluated(gather(rules, { ledgerConfig: {} }), 'ledger').status).toBe('pass');
    const unreadable = gather(rules, { ledgerConfig: { error: 'settings/x.json: not a JSON object' } });
    expect(evaluated(unreadable, 'ledger')).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('settings') });
  });

  it('fails closed when no ledger facts were gathered at all (never a silent labels default)', () => {
    const { ledger: _gone, ...without } = facts();
    expect(evaluated(without, 'ledger').status).toBe('fail-closed');
  });

  it('a gatherer called without ledgerConfig fails the ledger gate closed, not to labels', () => {
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: checkout(), defaultBranch: 'main', exec: fakeExec([...rules, GH_FILES]) });
    expect(facts.ledger.error).toMatch(/not supplied/);
    expect(evaluated(facts, 'ledger').status).toBe('fail-closed');
  });

  describe('readLedgerConfig (the settings read)', () => {
    const cfg = (over) => readLedgerConfig(() => ({ settings: {}, errors: [], duplicates: [], ...over }));
    it('reads the configured authority and leaves an unset one undefined (the drain default)', () => {
      expect(cfg({ settings: { mergeGate: { reviewAuthority: 'both' } } })).toEqual({ authority: 'both' });
      expect(cfg({})).toEqual({ authority: undefined });
    });
    it.each([
      ['an unreadable settings file', { errors: [{ source: 'settings/x.json', error: 'bad json' }] }],
      ['two files setting mergeGate.reviewAuthority', { duplicates: [{ path: 'mergeGate.reviewAuthority', sources: ['a.json', 'b.json'] }] }],
      ['an explicit null authority', { settings: { mergeGate: { reviewAuthority: null } } }],
      ['a non-string authority', { settings: { mergeGate: { reviewAuthority: true } } }],
      ['an unknown authority', { settings: { mergeGate: { reviewAuthority: 'Ledger ' } } }],
      ['a malformed mergeGate block', { settings: { mergeGate: 'both' } }],
    ])('returns an error for %s', (_name, over) => {
      const got = cfg(over);
      expect(got.error, JSON.stringify(got)).toBeTruthy();
    });
    it('returns an error when the read itself throws', () => {
      expect(readLedgerConfig(() => { throw new Error('boom'); }).error).toContain('boom');
    });
  });

  it('populates the fact of every gate that reads a ledger or a local-only source', () => {
    const gathered = gather(rules);
    const factOf = { ledger: 'ledger', 'local-only': 'redMain' };
    for (const gate of DRAIN_GATES.filter((g) => g.where === 'merge-gate' && factOf[g.input])) {
      expect(gathered[factOf[gate.input]], `${gate.id} reads facts.${factOf[gate.input]}`).toBeDefined();
    }
  });
});

// ── merge-group membership: a partial list must never read as the whole group ─────────────────────────────

describe('merge group membership completeness', () => {
  const HEAD_REF = 'refs/heads/gh-readonly-queue/main/pr-42-abc123';
  const group = (over) => ({ repo: 'o/r', headSha: 'h', baseSha: 'b', headRef: HEAD_REF, cwd: '/x', ...over });
  // `<sha>\t<parents>\t<subject>` (the --format=%H%x09%P%x09%s the reader asks for).
  const log = (...lines) => ['git', /^git log /, lines.map((l) => { const [sha, ...rest] = l.split('\t'); return `${sha}\tp0 ${sha}h\t${rest.join('\t')}\n`; }).join('')];
  const rulesFor = (...rules) => fakeExec(rules.map(([cmd, re, out]) => [re, out]));

  it('rejects incomplete group discovery when only the head ref remains', () => {
    const exec = rulesFor([0, /api graphql/, failure('denied')], [0, /^git log /, failure('bad revision')]);
    const found = readGroupPrs(group({ exec }));
    expect(found.nums).toEqual([42]);
    expect(found.complete).toBe(false);
    expect(found.reasons.join(' ')).toMatch(/history/i);
  });

  it('is complete when every first-parent commit names a PR, even if the queue API is unreadable', () => {
    const exec = rulesFor([0, /api graphql/, failure('denied')], log('aaa1111\tMerge pull request #41 from a/b', 'bbb2222\tMerge pull request #42 from a/c'));
    expect(readGroupPrs(group({ exec }))).toMatchObject({ nums: [41, 42], complete: true, reasons: [] });
  });

  it('fails closed on a first-parent commit that maps to no PR (squash/rebase subject without a number)', () => {
    const exec = rulesFor([0, /api graphql/, JSON.stringify({})], log('aaa1111\tMerge pull request #41 from a/b', 'ccc3333\tfix: something'), [0, /commits\/ccc3333\/pulls/, '[]']);
    const found = readGroupPrs(group({ exec }));
    expect(found.complete).toBe(false);
    expect(found.reasons.join(' ')).toContain('ccc3333');
  });

  it('resolves an unnumbered commit through the commit→PR API', () => {
    const exec = rulesFor([0, /api graphql/, JSON.stringify({})], log('ccc3333\tfix: something'), [0, /commits\/ccc3333\/pulls/, '[{"number":40}]']);
    expect(readGroupPrs(group({ exec }))).toMatchObject({ nums: [40, 42], complete: true });
  });

  it('is incomplete with no commits to cross-check and treats the pure function the same way', () => {
    expect(groupMembership({ headRef: HEAD_REF, commits: [], commitsRead: true })).toMatchObject({ nums: [42], complete: false });
    expect(groupMembership({ headRef: HEAD_REF, commits: [{ sha: 'a', subject: 'x (#7)' }], commitsRead: true })).toMatchObject({ nums: [7, 42], complete: true });
  });

  it('fails the whole group closed when membership is incomplete, even if every listed PR passes', () => {
    const passing = [{ num: 42, ok: true }];
    expect(evaluateGroup(passing, { complete: true, reasons: [] }).ok).toBe(true);
    for (const unproven of [undefined, null, {}, { complete: undefined }, { complete: 'yes' }]) {
      expect(evaluateGroup(passing, unproven), JSON.stringify(unproven)).toMatchObject({ ok: false, reason: expect.stringContaining('incomplete') });
    }
    expect(evaluateGroup(passing, { complete: false, reasons: ['first-parent history unreadable'] })).toMatchObject({ ok: false, reason: expect.stringContaining('incomplete') });
  });
});

// ── the workflows: structure pinned, so a dropped trigger or ref cannot pass silently ─────────────────────

const workflowOf = (name) => yaml.load(readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), 'utf8'));
// js-yaml 3 parses the bare key `on` as boolean true.
const triggersOf = (wf) => wf.on ?? wf[true];

describe('merge-gate workflow structure', () => {
  const wf = workflowOf('merge-gate.yml');
  const job = wf.jobs['merge-gate'];
  const evaluate = job.steps.find((s) => /merge-gate-check\.mjs/.test(s.run || ''));

  it('wires the red-team gate inputs into the evaluate step and can read the GitHub-visible publication hold', () => {
    expect(evaluate.env).toMatchObject({ WE_APP_ID: '${{ vars.WE_APP_ID }}', WE_RED_TEAM_GATE_SOURCE: '${{ vars.WE_RED_TEAM_GATE_SOURCE }}' });
    // The hold is a commit status; without this permission every read fails closed on every PR.
    expect(wf.permissions).toMatchObject({ checks: 'read', statuses: 'read' });
  });

  it('runs on pull_request_target, merge_group and workflow_dispatch', () => {
    expect(Object.keys(triggersOf(wf))).toEqual(expect.arrayContaining(['pull_request_target', 'merge_group', 'workflow_dispatch']));
  });

  // PR #4708 round 6 (ruled block): for `pull_request` GitHub reads the YAML from the PR merge ref, so a PR could
  // edit this file to `exit 0`. `pull_request_target` reads it from main. Its classic danger (PR code + write
  // token) is pinned out: main checkout, read-only token, no cache write.
  it('never runs on `pull_request` (whose YAML the PR controls), and the pull_request_target leg stays read-only on main', () => {
    expect(Object.keys(triggersOf(wf))).not.toContain('pull_request');
    expect(triggersOf(wf).pull_request_target.branches).toEqual(['main']);
    for (const [scope, level] of Object.entries(wf.permissions)) expect(level, scope).toBe('read');
    expect(job.permissions).toBeUndefined();
    for (const step of job.steps) {
      if (/actions\/checkout/.test(step.uses || '')) expect(step.with?.ref, 'checkout must be main').toBe('main');
      if (/actions\/setup-node/.test(step.uses || '')) expect(step.with?.cache, 'no cache write from pull_request_target').toBeUndefined();
      expect(String(step.run || ''), 'no PR code is executed').not.toMatch(/github\.event\.pull_request\.head\.(ref|sha)\s*}}\s*$|checkout[^\n]*PR_HEAD/m);
    }
    expect(JSON.stringify(wf)).not.toMatch(/secrets\./);
  });

  it('checks out main, never the PR ref, before running the scripts', () => {
    const checkoutStep = job.steps.find((s) => /actions\/checkout/.test(s.uses || ''));
    expect(checkoutStep.with.ref).toBe('main');
    expect(job.steps.indexOf(checkoutStep)).toBeLessThan(job.steps.indexOf(evaluate));
  });

  it('validates the dispatch merge-group shas as 40-hex before git can read them as options', () => {
    const run = evaluate.run;
    expect(run).toMatch(/\[\[ "\$sha" =~ \^\[0-9a-f\]\{40\}\$ \]\][\s\S]*git fetch origin -- "\$MG_HEAD_SHA" "\$MG_BASE_SHA"/);
    const guard = run.match(/for sha in [^\n]*; do[\s\S]*?\n\s*done/)[0].replace(/^\s+/gm, '');
    const exits = (head, baseSha) => spawnSync('bash', ['-ec', guard], { env: { PATH: process.env.PATH, MG_HEAD_SHA: head, MG_BASE_SHA: baseSha }, encoding: 'utf8' }).status;
    expect(exits('a'.repeat(40), 'b'.repeat(40))).toBe(0);
    for (const bad of ['--upload-pack=touch /tmp/x', '-' + 'a'.repeat(39), 'a'.repeat(39), 'A'.repeat(40), 'a'.repeat(40) + '\n--upload-pack=x', '']) {
      expect(exits(bad, 'b'.repeat(40)), JSON.stringify(bad)).not.toBe(0);
      expect(exits('a'.repeat(40), bad), JSON.stringify(bad)).not.toBe(0);
    }
  });

  it('does not claim the YAML itself is pinned to main (only the scripts are)', () => {
    const header = readFileSync(new URL('../../../.github/workflows/merge-gate.yml', import.meta.url), 'utf8').split('\nname:')[0];
    expect(header).not.toMatch(/cannot neuter its\s+own gate/i);
    expect(header).toMatch(/not pinned[^\n]*workflow YAML/i);
    expect(header).toMatch(/workflow\s*(?:#\s*)?file from the PR's merge ref/i);
    expect(header).toMatch(/pull_request_target[^\n]*reads the YAML from the base branch/i);
    expect(header).toMatch(/from the group commit/i);
  });

  it('names the ruleset required-workflow pin as the defence for the unpinned YAML, not only escalation', () => {
    const header = readFileSync(new URL('../../../.github/workflows/merge-gate.yml', import.meta.url), 'utf8').split('\nname:')[0];
    expect(header).toMatch(/rulesetSuggestion[\s\S]*requiredWorkflows|requiredWorkflows[\s\S]*refs\/heads\/main/);
  });

  it('names the human-only enqueue refusal as the guard that needs no ruleset, and no longer calls review escalation the only one', () => {
    const header = readFileSync(new URL('../../../.github/workflows/merge-gate.yml', import.meta.url), 'utf8').split('\nname:')[0];
    expect(header).not.toMatch(/the only guard is review escalation/i);
    expect(header).toMatch(/enqueuePr[\s\S]*refuses[\s\S]*HUMAN[\s\S]*\.github\/workflows\/\*\*/);
    // honest limits: not wired yet, and a hand-added queue entry bypasses it (only the ruleset pin closes that)
    expect(header).toMatch(/does not call enqueuePr yet/);
    expect(header).toMatch(/by hand[\s\S]*bypasses enqueuePr[\s\S]*only by the ruleset/);
    // the PR-run human-only hold is named as the layer that does not depend on the ruleset
    expect(header).toMatch(/HUMAN-ONLY WORKFLOW EDITS IN THE PR RUN[\s\S]*workflowEditFact/);
    expect(header).not.toMatch(/never decides a merge/);
  });

  describe('bootstrap shim', () => {
    const run = (present, headSha = 'c'.repeat(40)) => {
      const root = mkdtempSync(join(tmpdir(), 'merge-gate-boot-'));
      tmpRoots.push(root);
      mkdirSync(join(root, 'bin'));
      mkdirSync(join(root, 'scripts'));
      mkdirSync(join(root, '.github/workflows'), { recursive: true });
      for (const f of present) writeFileSync(join(root, f), '');
      for (const tool of ['git', 'node']) writeFileSync(join(root, 'bin', tool), `#!/bin/sh\necho "${tool} $@" >> calls.log\n`, { mode: 0o755 });
      const proc = spawnSync('bash', ['-c', evaluate.run], { cwd: root, encoding: 'utf8', env: { PATH: `${join(root, 'bin')}:/usr/bin:/bin`, PR_NUMBER: '5', PR_HEAD_SHA: headSha, REPO: 'o/r', EVENT: 'pull_request', RUNNER_TEMP: root } });
      let calls = '';
      try { calls = readFileSync(join(root, 'calls.log'), 'utf8'); } catch { /* none */ }
      return { status: proc.status, calls, out: `${proc.stdout}${proc.stderr}` };
    };
    it('reports clear only while main has neither the script nor this workflow (true bootstrap)', () => {
      expect(run([])).toMatchObject({ status: 0, calls: '' });
    });
    it('fails closed when the workflow is on main but the script is gone (rename/removal)', () => {
      const result = run(['.github/workflows/merge-gate.yml']);
      expect(result.status).toBe(1);
      expect(result.out).toMatch(/failing closed/i);
    });
    it('runs the check when the script is present', () => {
      const result = run(['scripts/merge-gate-check.mjs', '.github/workflows/merge-gate.yml']);
      expect(result.status).toBe(0);
      expect(result.calls).toContain(`merge-gate-check.mjs --repo=o/r --pr=5 --expect-head=${'c'.repeat(40)}`);
    });
    it('fails closed on a pull_request without a 40-hex head sha (the pin cannot be dropped)', () => {
      for (const bad of ['', 'lane/x', '-' + 'c'.repeat(39)]) {
        const result = run(['scripts/merge-gate-check.mjs', '.github/workflows/merge-gate.yml'], bad);
        expect(result.status, JSON.stringify(bad)).toBe(1);
        expect(result.calls, JSON.stringify(bad)).not.toContain('merge-gate-check.mjs');
      }
    });
    it('references a script that exists in this tree', () => {
      expect(() => readFileSync(new URL('../../merge-gate-check.mjs', import.meta.url))).not.toThrow();
      const evaluator = readFileSync(new URL('../merge-gate-ci.mjs', import.meta.url), 'utf8');
      expect(evaluator).toContain('facts.acceptance.humanClearanceLapsed');
      expect(evaluator.indexOf('facts.acceptance.humanClearanceLapsed')).toBeLessThan(evaluator.indexOf('const wf = workflowEditFact'));
      expect(evaluate.run).toContain('scripts/merge-gate-check.mjs');
    });
  });
});

describe('ci.yml and soak-replay-gate.yml report on merge_group', () => {
  const ci = workflowOf('ci.yml');
  // Exact allow-list: a required job runs on merge_group only with no `if`, or an `if` that is exactly
  // `!cancelled()` (no event filter at all). Any other condition — including one that merely CONTAINS
  // `!cancelled()` beside an event filter — is refused, because a skipped required job counts as passing.
  const RUNS_ON_EVERY_EVENT = new Set(['${{ !cancelled() }}', '!cancelled()']);
  const onMergeGroup = (job) => job.if === undefined || RUNS_ON_EVERY_EVENT.has(String(job.if).trim());

  it('triggers on merge_group', () => {
    expect(Object.keys(triggersOf(ci))).toContain('merge_group');
  });

  it('runs the daemon-soak scope and aggregator on merge_group, and never excludes test or smoke', () => {
    for (const name of ['daemon-soak-scope', 'daemon-soak']) expect(String(ci.jobs[name].if), name).toMatch(/github\.event_name == 'merge_group'/);
    for (const name of ['test', 'smoke']) expect(onMergeGroup(ci.jobs[name]), name).toBe(true);
  });

  it('the merge_group predicate rejects a job condition that would skip on merge_group', () => {
    for (const cond of ["${{ github.event_name == 'pull_request' && !cancelled() }}", "github.event_name != 'merge_group' && !cancelled()",
      "${{ !cancelled() && github.event_name == 'push' }}", '${{ false }}', "${{ github.event_name == 'merge_group' && false }}"]) {
      expect(onMergeGroup({ if: cond }), cond).toBe(false);
    }
    expect(onMergeGroup({})).toBe(true);
    expect(onMergeGroup({ if: '${{ !cancelled() }}' })).toBe(true);
  });

  it('soak-replay-gate triggers on merge_group and its group step fails closed on a failed or empty list', () => {
    const wf = workflowOf('soak-replay-gate.yml');
    expect(Object.keys(triggersOf(wf))).toContain('merge_group');
    const step = wf.jobs['soak-replay-gate'].steps.find((s) => /merge_group/.test(String(s.if || '')));
    expect(step.run).toMatch(/--list-group [^\n]*\) *\|\| *\{[^}]*exit 1/);
    expect(step.run).toMatch(/\[ -n "\$PRS" \] *\|\| *\{[^}]*exit 1/);
    expect(step.run).toMatch(/merge-gate-check\.mjs/);
  });
});

// The merge-gate workflow YAML is NOT pinned to main (only the scripts are): a PR that edits it is judged by the
// review escalation alone. Pin that this escalation fires, so the header's honest claim stays true.
describe('a diff to the merge-gate workflow is escalated, not waved through', () => {
  const file = '.github/workflows/merge-gate.yml';
  const patch = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-run: node scripts/merge-gate-check.mjs\n+run: exit 0\n`;
  const edit = { netSignals: { changedFiles: [file], humanBasisFiles: [file], diffLines: 2, cumulativeDiffLines: 2, netDiffText: { text: patch, scored: true, rev: HEAD }, diffHunks: patch } };

  it('scores the edit as a blast-radius escalation', () => {
    const score = scoreEscalation({ changedFiles: [file], diffLines: 2, humanBasisFiles: [file], cumulativeDiffLines: 2, dismissedFindings: 0, crossRepo: false, diffHunks: patch, basisNarrowed: true });
    expect(score).toMatchObject({ escalate: true, signals: { blastRadius: [file] } });
  });

  it('holds review-acceptance for that edit until an independent review accepts it', () => {
    const pending = facts({ ...edit, pr: { labels: labels('ready-to-merge', 'review:pending') }, acceptance: null });
    expect(evaluated(pending, 'review-acceptance'), JSON.stringify(evaluatePrGates(pending).blocking)).toMatchObject({ status: 'hold' });
  });
});

// Class guard: every workflow file that defines a required check is run from main by the ruleset. A workflow added
// later with a job named like a required check (the review's "add a new workflow with a job named merge-gate"
// shape) fails here until it is listed, so the YAML pin cannot silently miss one.
describe('every workflow defining a required check is in the ruleset required-workflow pin', () => {
  const dir = new URL('../../../.github/workflows/', import.meta.url);
  const required = rulesetSuggestion({}).requiredStatusChecks;
  const pinned = new Set(rulesetSuggestion({}).requiredWorkflows.map((w) => w.path));

  it('lists each such workflow file', () => {
    const definers = [];
    for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
      const wf = yaml.load(readFileSync(new URL(file, dir), 'utf8'));
      const names = Object.entries(wf.jobs || {}).flatMap(([id, job]) => [id, job?.name].filter(Boolean).map(String));
      if (names.some((n) => required.includes(n))) definers.push(`.github/workflows/${file}`);
    }
    expect(definers).toEqual(expect.arrayContaining(['.github/workflows/merge-gate.yml']));
    expect(definers.filter((p) => !pinned.has(p)), 'workflow defines a required check but is not pinned to main').toEqual([]);
  });
});

// ── every git read is pinned to the PR's exact head sha, never to its branch name (review finding, #4708) ──

function gitRepo() {
  const root = mkdtempSync(join(tmpdir(), 'merge-gate-pin-'));
  tmpRoots.push(root);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const origin = join(root, 'origin.git');
  const work = join(root, 'work');
  const clone = join(root, 'clone');
  git(root, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(root, 'clone', '--quiet', origin, work);
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(work, 'config', k, v);
  mkdirSync(join(work, 'backlog'));
  writeFileSync(join(work, 'backlog', '1-a.md'), '# a');
  writeFileSync(join(work, 'README.md'), 'base\n');
  git(work, 'add', '-A'); git(work, 'commit', '--quiet', '-m', 'base'); git(work, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
  const commit = (branch, file, text) => {
    mkdirSync(join(work, file, '..'), { recursive: true });
    writeFileSync(join(work, file), text);
    git(work, 'add', '-A'); git(work, 'commit', '--quiet', '-m', file);
    git(work, 'push', '--quiet', '-f', 'origin', `HEAD:refs/heads/${branch}`);
    return git(work, 'rev-parse', 'HEAD');
  };
  git(root, 'clone', '--quiet', origin, clone);
  return { git, work, clone, commit };
}
/** Real git in the clone, faked gh. Records every git argv. */
function realGitExec(clone, ghRules) {
  const gh = fakeExec(ghRules);
  const gitCalls = [];
  const exec = (cmd, args, opts = {}) => {
    if (cmd !== 'git') return gh(cmd, args, opts);
    gitCalls.push(args.join(' '));
    return execFileSync('git', args, { ...opts, cwd: opts.cwd || clone });
  };
  exec.gitCalls = gitCalls;
  return exec;
}

describe('gatherPrFacts pins every git read to the exact head sha', () => {
  it('TOCTOU: the branch moves after the PR was read — the gate still judges the pinned sha, not the branch', () => {
    const { git, work, clone, commit } = gitRepo();
    git(work, 'checkout', '--quiet', '-b', 'lane/x');
    const pinned = commit('lane/x', 'docs/a.md', 'pinned change\n');
    // After the event (and after `gh pr view` returned headRefOid=pinned), the branch is moved to a commit that
    // edits a test and a workflow. Diffing the branch NAME would judge this commit instead.
    commit('lane/x', 'scripts/__tests__/x.test.mjs', 'it.skip("x", () => {})\n');
    const moved = commit('lane/x', '.github/workflows/ci.yml', 'run: exit 0\n');
    expect(moved).not.toBe(pinned);
    const exec = realGitExec(clone, [[/pr view 7 .*--json number,title/, () => prJson({ headRefOid: pinned, headRefName: 'lane/x', labels: [{ name: 'ready-to-merge' }] })],
      GH_MANIFEST_404, GH_HISTORY(0, [])]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: clone, defaultBranch: 'main', ledgerConfig: { authority: 'labels' }, expectedHeadSha: pinned, exec });
    expect(facts.pinnedHead).toEqual({ sha: pinned });
    expect(facts.netSignals).toMatchObject({ scored: true, changedFiles: [expect.stringContaining('docs/a.md')] });
    expect(facts.netSignals.netDiffText.rev).toBe(pinned);
    expect(facts.netSignals.netDiffText.text).toContain('pinned change');
    expect(facts.netSignals.netDiffText.text).not.toMatch(/exit 0|it\.skip/);
    // the human-only workflow-edit rule reads the PINNED sha's files too: the moved branch's workflow edit is unseen
    expect(facts.gatePaths).toEqual({ files: ['docs/a.md'] });
    // no git call names the branch — fetch, merge-base and diff all use the sha
    expect(exec.gitCalls.filter((c) => /lane\/x/.test(c))).toEqual([]);
    expect(exec.gitCalls.some((c) => c.includes(`fetch --quiet --end-of-options origin ${pinned}`))).toBe(true);
  });

  it('a pinned head that edits a workflow is held for a human, even after the branch moved to a safe commit', () => {
    const { git, work, clone, commit } = gitRepo();
    git(work, 'checkout', '--quiet', '-b', 'lane/x');
    const safe = commit('lane/x', 'docs/a.md', 'safe\n');
    const evil = commit('lane/x', '.github/workflows/merge-gate.yml', 'jobs: { merge-gate: { steps: [{ run: exit 0 }] } }\n');
    git(work, 'push', '--quiet', '-f', 'origin', `${safe}:refs/heads/lane/x`);
    const exec = realGitExec(clone, [[/pr view 7 .*--json number,title/, () => prJson({ headRefOid: evil, headRefName: 'lane/x' })], GH_MANIFEST_404, GH_HISTORY(0, []),
      [/pr view 7 .*headRefOid,headRefName/, JSON.stringify({ headRefOid: evil, headRefName: 'lane/x', comments: [] })],
      [/api --paginate .*issues\/7\/comments/, ''],
      [/api graphql .*comments\{totalCount/, JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } })]]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: clone, defaultBranch: 'main', ledgerConfig: { authority: 'labels' }, expectedHeadSha: evil, exec });
    expect(facts.gatePaths.files).toEqual(expect.arrayContaining(['.github/workflows/merge-gate.yml']));
    expect(evaluated(facts, 'review-acceptance')).toMatchObject({ status: 'hold', reason: expect.stringContaining('human-only') });
    expect(exec.gitCalls.filter((c) => /lane\/x/.test(c))).toEqual([]);
  });

  it('a head that moved since the event (PR now at another sha) fails the diff-reading gates closed', () => {
    const { git, work, clone, commit } = gitRepo();
    git(work, 'checkout', '--quiet', '-b', 'lane/x');
    const eventSha = commit('lane/x', 'docs/a.md', 'one\n');
    const now = commit('lane/x', 'docs/b.md', 'two\n');
    const exec = realGitExec(clone, [[/pr view 7 .*--json number,title/, () => prJson({ headRefOid: now })], GH_MANIFEST_404, GH_HISTORY(0, [])]);
    const facts = gatherPrFacts({ repo: 'o/r', num: 7, cwd: clone, defaultBranch: 'main', ledgerConfig: { authority: 'labels' }, expectedHeadSha: eventSha, exec });
    expect(facts.netSignals.error).toMatch(/head moved since the event/);
    expect(facts.acceptance.error).toMatch(/head moved/);
    for (const id of ['review-acceptance', 'test-gaming']) expect(evaluated(facts, id).status, id).toBe('fail-closed');
    expect(exec.gitCalls).toEqual([]);
  });

  it('fails closed for a fork head, an unread isCrossRepository, a merge-group PR with no pinned sha, and a malformed sha', () => {
    const live = { headRefOid: HEAD, isCrossRepository: false };
    expect(pinnedHeadOf(live)).toEqual({ sha: HEAD });
    expect(pinnedHeadOf(live, { expected: HEAD, requireExpected: true })).toEqual({ sha: HEAD });
    expect(pinnedHeadOf({ ...live, isCrossRepository: true }).error).toMatch(/fork/);
    expect(pinnedHeadOf({ headRefOid: HEAD }).error).toMatch(/isCrossRepository unread/);
    expect(pinnedHeadOf(live, { requireExpected: true }).error).toMatch(/merge group/);
    expect(pinnedHeadOf(live, { expected: 'lane/x' }).error).toMatch(/40-hex/);
    expect(pinnedHeadOf({ ...live, headRefOid: 'main' }).error).toMatch(/40-hex/);
    const fork = gather([[/pr view 7 .*--json number,title/, () => prJson({ isCrossRepository: true })], GH_MANIFEST_404, GH_HISTORY(1, [])]);
    expect(evaluated(fork, 'review-acceptance').status).toBe('fail-closed');
    expect(evaluated(fork, 'test-gaming').status).toBe('fail-closed');
  });

  it('a merge group pins each PR to the second parent of its queue merge commit; ambiguous or squash commits get no pin', () => {
    const a = '1'.repeat(40); const b = '2'.repeat(40);
    expect(groupHeadsOf([
      { sha: 'm1', parents: ['p', a], subject: 'Merge pull request #41 from o/x' },
      { sha: 'm2', parents: ['m1', b], subject: 'Merge pull request #42 from o/y' },
      { sha: 'm3', parents: ['m2'], subject: 'squashed thing (#43)' },
    ])).toEqual({ 41: a, 42: b });
    expect(groupHeadsOf([
      { sha: 'm1', parents: ['p', a], subject: 'Merge pull request #41 from o/x' },
      { sha: 'm2', parents: ['m1', b], subject: 'Merge pull request #41 from o/x' },
    ])).toEqual({});
    const exec = fakeExec([[/api graphql/, '{}'], [/^git log /, `m1\tp ${a}\tMerge pull request #41 from o/x\n`]]);
    expect(readGroupPrs({ repo: 'o/r', headSha: 'h', baseSha: 'b', headRef: '', cwd: '/x', exec })).toMatchObject({ nums: [41], complete: true, heads: { 41: a } });
  });
});

// ── historical PR bodies: each edit entry must be PROVEN a full body before it serves as a baseline ────────

describe('bodyHistoryOf', () => {
  const live = 'A real body';
  const edits = (...nodes) => ({ totalCount: nodes.length, nodes });
  it('accepts edit entries as full bodies only when the newest equals the live body', () => {
    expect(bodyHistoryOf(live, edits())).toEqual({ bodies: [live], complete: true });
    expect(bodyHistoryOf(live, edits({ editedAt: '2026-10-02T00:00:00Z', diff: live }, { editedAt: '2026-10-01T00:00:00Z', diff: manifestBody })))
      .toEqual({ bodies: [live, live, manifestBody], complete: true });
    // CRLF-only difference is the same body (GitHub stores some edits with \r\n)
    expect(bodyHistoryOf('a\nb', edits({ editedAt: '2026-10-02T00:00:00Z', diff: 'a\r\nb' })).complete).toBe(true);
  });
  it('fails closed when the newest entry is not the live body (an entry that is a diff/fragment, not a full body)', () => {
    for (const nodes of [[{ editedAt: '2026-10-02T00:00:00Z', diff: '+ added line' }], [{ diff: live }],
      [{ editedAt: '2026-10-01T00:00:00Z', diff: live }, { editedAt: '2026-10-02T00:00:00Z', diff: '- removed manifest' }]]) {
      const h = bodyHistoryOf(live, edits(...nodes));
      expect(h.complete, JSON.stringify(nodes)).toBe(false);
      expect(evaluated(facts({ bodyHistory: h }), 'manifest-baseline').status).toBe('fail-closed');
    }
  });
  it('a manifest in the earliest full body that a later edit removed holds the PR', () => {
    const h = bodyHistoryOf(live, edits({ editedAt: '2026-10-03T00:00:00Z', diff: live }, { editedAt: '2026-10-01T00:00:00Z', diff: manifestBody }));
    expect(evaluated(facts({ bodyHistory: h }), 'manifest-baseline')).toMatchObject({ status: 'hold', reason: expect.stringContaining('weakened') });
  });
});

// ── the running workflow must be main's (self-check) ─────────────────────────────────────────────────────

describe('verifyRunningWorkflow', () => {
  const WF = '.github/workflows/merge-gate.yml';
  const setup = () => {
    const { git, work, clone, commit } = gitRepo();
    commit('main', WF, 'name: Merge gate\n');
    git(clone, 'fetch', '--quiet', 'origin');
    git(work, 'checkout', '--quiet', '-b', 'lane/x');
    return { git, work, clone, commit };
  };
  const env = (sha, ref = `o/r/${WF}@refs/pull/7/merge`) => ({ GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW_REF: ref, GITHUB_WORKFLOW_SHA: sha });
  const run = (clone, e) => verifyRunningWorkflow({ env: e, cwd: clone, defaultBranch: 'main', exec: (c, a, o) => execFileSync(c, a, { ...o, cwd: clone }) });

  it('passes when the running workflow file is byte-identical to main, and outside Actions is local-only', () => {
    const { clone, commit } = setup();
    const sha = commit('lane/x', 'docs/a.md', 'x\n');
    expect(run(clone, env(sha))).toMatchObject({ ok: true, path: WF });
    expect(run(clone, {})).toMatchObject({ ok: true, local: true });
  });
  it('fails closed when the PR edits the running workflow, or the ref/sha is unreadable or unfetchable', () => {
    const { clone, commit } = setup();
    const sha = commit('lane/x', WF, 'name: Merge gate\non: push\njobs: { merge-gate: { steps: [{ run: exit 0 }] } }\n');
    expect(run(clone, env(sha))).toMatchObject({ ok: false, reason: expect.stringContaining('differs from main') });
    expect(run(clone, env(sha, 'garbage'))).toMatchObject({ ok: false, reason: expect.stringContaining('GITHUB_WORKFLOW_REF') });
    expect(run(clone, env('main'))).toMatchObject({ ok: false, reason: expect.stringContaining('GITHUB_WORKFLOW_SHA') });
    expect(run(clone, env('f'.repeat(40)))).toMatchObject({ ok: false, reason: expect.stringContaining('could not be compared') });
    // a new workflow file (named merge-gate job) that main does not have fails closed too
    const other = commit('lane/x', '.github/workflows/evil.yml', 'jobs: { merge-gate: {} }\n');
    expect(run(clone, env(other, 'o/r/.github/workflows/evil.yml@refs/pull/7/merge')).ok).toBe(false);
  });
});

// ── operator guidance: the printed ruleset carries the workflows pin and the Actions integration id ───────

describe('--print-ruleset (the operator ruleset steps come from rulesetSuggestion)', () => {
  it('prints the main-pinned required workflows and the GitHub Actions integration id', () => {
    const script = new URL('../../merge-gate-check.mjs', import.meta.url).pathname;
    const out = execFileSync(process.execPath, [script, '--print-ruleset'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const rs = JSON.parse(out);
    expect(rs.requiredStatusCheckIntegrationId).toBe(15368);
    expect(rs.requiredStatusChecks).toEqual(expect.arrayContaining(['merge-gate', 'test', 'smoke']));
    expect(rs.requiredWorkflows).toEqual(expect.arrayContaining([{ path: '.github/workflows/merge-gate.yml', ref: 'refs/heads/main' }]));
    for (const w of rs.requiredWorkflows) expect(w.ref).toBe('refs/heads/main');
  });
  it('the workflow header names both the workflows pin and the integration-id restriction, and the self-check', () => {
    const header = readFileSync(new URL('../../../.github/workflows/merge-gate.yml', import.meta.url), 'utf8').split('\nname:')[0];
    expect(header).toMatch(/workflows[\s\S]*refs\/heads\/main/);
    expect(header).toMatch(/integration id/i);
    expect(header).toMatch(/--print-ruleset/);
    expect(header).toMatch(/verifyRunningWorkflow/);
  });
});

// ── main() glue, exercised through the real CLI (PR #4708 round-6 finding, merge-gate-check.mjs:330) ───────
// The pure helpers are unit-tested above; these spawn the script with a fake `gh` on PATH and a real git clone,
// so deleting a guard in main() (the self-check fold, the incomplete-group refusal, the --expect-head arity
// check, the --group-tree requirement) reddens a test.
describe('merge-gate-check.mjs main() (spawned CLI)', () => {
  const script = new URL('../../merge-gate-check.mjs', import.meta.url).pathname;
  const WF = '.github/workflows/merge-gate.yml';
  const FAKE_GH = `#!/usr/bin/env node
const a = process.argv.slice(2).join(' ');
const out = (o) => { process.stdout.write(JSON.stringify(o)); process.exit(0); };
if (/^repo view/.test(a)) out({ defaultBranchRef: { name: 'main' } });
if (/^pr view \\d+ .*--json number,title/.test(a)) out(JSON.parse(process.env.FAKE_PR_JSON));
if (/userContentEdits/.test(a)) out({ data: { repository: { pullRequest: { userContentEdits: { totalCount: 0, nodes: [] } } } } });
if (/mergeQueue/.test(a)) out({ data: { repository: { mergeQueue: { entries: { nodes: [] } } } } });
if (/^api repos\\/[^ ]+\\/commits\\/[0-9a-f]+\\/pulls/.test(a)) out([]);
process.stderr.write('fake gh: unexpected ' + a + '\\n'); process.exit(1);
`;
  const setup = () => {
    const repo = gitRepo();
    const bin = join(repo.clone, '..', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'gh'), FAKE_GH, { mode: 0o755 });
    return { ...repo, bin };
  };
  const run = (ctx, args, extraEnv = {}) => {
    const proc = spawnSync(process.execPath, [script, '--repo=o/r', `--cwd=${ctx.clone}`, ...args], {
      encoding: 'utf8',
      env: { PATH: `${ctx.bin}:${process.env.PATH}`, HOME: process.env.HOME, FAKE_PR_JSON: prJson(extraEnv.pr || {}), ...extraEnv.env },
    });
    return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
  };
  // A merge group on top of main: one queue merge commit for PR #7 (+ optionally a commit that maps to no PR).
  const group = (ctx, { stray = false } = {}) => {
    const { git, work, clone, commit } = ctx;
    const base = git(work, 'rev-parse', 'HEAD');
    git(work, 'checkout', '--quiet', '-b', 'lane/x');
    const prHead = commit('lane/x', 'docs/a.md', 'pr\n');
    git(work, 'checkout', '--quiet', '-B', 'grp', base);
    git(work, 'merge', '--quiet', '--no-ff', '-m', 'Merge pull request #7 from o/lane/x', prHead);
    if (stray) { writeFileSync(join(work, 'stray.txt'), 's\n'); git(work, 'add', '-A'); git(work, 'commit', '--quiet', '-m', 'hand-made commit'); }
    const head = git(work, 'rev-parse', 'HEAD');
    git(work, 'push', '--quiet', '-f', 'origin', 'HEAD:refs/heads/gh-readonly-queue/main/pr-7');
    git(clone, 'fetch', '--quiet', 'origin');
    return { base, head, prHead };
  };

  it.each(['hold', 'count'])('--merge-group wires redTeamInQueue=%s through main with an unreadable thread', (mode) => {
    const ctx = setup();
    const g = group(ctx);
    const r = run(ctx, ['--merge-group', '--json', `--head-sha=${g.head}`, `--base-sha=${g.base}`], {
      pr: { headRefOid: g.prHead },
      env: { MERGE_GATE_RED_TEAM_IN_QUEUE: mode, WE_RED_TEAM_GATE_SOURCE: 'drain-scan' },
    });
    expect(r.status, r.stderr).toBe(1);
    const out = JSON.parse(r.stdout);
    const redTeam = out.prs[0].results.find((row) => row.id === 'red-team');
    const waiting = 'red-team evidence unread: comment thread unreadable or incomplete after 3 tries';
    expect(r.stderr).toContain(`mergeGate.redTeamInQueue=${mode}`);
    expect(r.stderr).toContain(`red-team (${mode}, v3): would hold: ${waiting} (#7 at ${g.prHead.slice(0, 9)})`);
    if (mode === 'hold') {
      expect(redTeam).toMatchObject({ status: 'hold', reason: waiting });
      expect(out.prs[0].blocking).toContainEqual(redTeam);
    } else {
      expect(redTeam).toMatchObject({ status: 'pass', reason: 'redTeamGate.source=drain-scan' });
    }
  });

  it('the workflow self-check forces HOLD: a running workflow that differs from main fails the verdict closed', () => {
    const ctx = setup();
    ctx.commit('main', WF, 'name: Merge gate\n');
    ctx.git(ctx.work, 'checkout', '--quiet', '-b', 'lane/x');
    const edited = ctx.commit('lane/x', WF, 'name: Merge gate\njobs: { merge-gate: { steps: [{ run: exit 0 }] } }\n');
    ctx.git(ctx.clone, 'fetch', '--quiet', 'origin');
    const env = { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW_REF: `o/r/${WF}@refs/pull/7/merge`, GITHUB_WORKFLOW_SHA: edited };
    const r = run(ctx, ['--pr=7', '--json'], { env, pr: { headRefOid: edited } });
    expect(r.status, r.stderr).toBe(1);
    const out = JSON.parse(r.stdout);
    expect(out.workflowCheck).toMatchObject({ ok: false, reason: expect.stringContaining('differs from main') });
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/^workflow self-check failed — fail closed/);
    // control: the same run with the workflow equal to main's reports the self-check ok (so the reason above came from it)
    const same = run(ctx, ['--pr=7', '--json'], { env: { ...env, GITHUB_WORKFLOW_SHA: ctx.git(ctx.clone, 'rev-parse', 'origin/main') }, pr: { headRefOid: edited } });
    expect(JSON.parse(same.stdout).workflowCheck.ok).toBe(true);
    expect(JSON.parse(same.stdout).reason).not.toMatch(/workflow self-check failed/);
  });

  it('--list-group refuses an incomplete group (no numbers printed, exit 1) and prints a complete one', () => {
    const ctx = setup();
    const g = group(ctx, { stray: true });
    const bad = run(ctx, ['--merge-group', '--list-group', `--head-sha=${g.head}`, `--base-sha=${g.base}`]);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe('');
    expect(bad.stderr).toMatch(/membership incomplete[\s\S]*maps to no PR/);
    const ok = setup();
    const g2 = group(ok);
    const good = run(ok, ['--merge-group', '--list-group', `--head-sha=${g2.head}`, `--base-sha=${g2.base}`]);
    expect(good.status, good.stderr).toBe(0);
    expect(good.stdout).toBe('7\n');
  });

  it('--expect-head pins exactly one PR: two PRs are a usage error (exit 3)', () => {
    const ctx = setup();
    const r = run(ctx, ['--pr=7,8', `--expect-head=${HEAD}`]);
    expect(r.status).toBe(3);
    expect(r.stderr).toMatch(/--expect-head pins exactly one --pr/);
  });

  it('a merge_group run without --group-tree fails duplicate-id-on-main closed; with it, the scan runs', () => {
    const ctx = setup();
    const g = group(ctx);
    const args = ['--merge-group', '--json', `--head-sha=${g.head}`, `--base-sha=${g.base}`];
    const without = run(ctx, args, { pr: { headRefOid: g.prHead } });
    expect(without.status).toBe(1);
    const dupOf = (stdout) => JSON.parse(stdout).prs[0].results.find((x) => x.id === 'duplicate-id-on-main');
    expect(dupOf(without.stdout)).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('--group-tree missing') });
    const tree = join(ctx.clone, '..', 'group-tree');
    mkdirSync(join(tree, 'backlog'), { recursive: true });
    const withTree = run(ctx, [...args, `--group-tree=${tree}`], { pr: { headRefOid: g.prHead } });
    expect(dupOf(withTree.stdout)).toMatchObject({ status: 'pass' });
  });
});

// ── mergeGate.mode: shadow | enforce (operator-approved 2026-10-10: shadow until the red-main source, #4715) ──
// Shadow changes ONLY the exit code: every rule is evaluated and reported exactly as in enforce.

describe('mergeGate.mode resolves through the policy cascade', () => {
  it('defaults to the standard value, enforce, with its source named', () => {
    expect(resolveMergeGateMode({})).toMatchObject({ mode: 'enforce', source: 'standard' });
    expect(STANDARD_MERGE_GATE_MODE).toBe('enforce');
  });

  it('each higher layer wins: standard < platform < repo < env', () => {
    expect(resolveMergeGateMode({ platform: 'enforce' })).toMatchObject({ mode: 'enforce', source: 'platform' });
    expect(resolveMergeGateMode({ platform: 'enforce', repo: 'shadow' })).toMatchObject({ mode: 'shadow', source: 'repo' });
    expect(resolveMergeGateMode({ platform: 'shadow', repo: 'enforce' })).toMatchObject({ mode: 'enforce', source: 'repo' });
    expect(resolveMergeGateMode({ repo: 'enforce', env: 'shadow' })).toMatchObject({ mode: 'shadow', source: 'env' });
  });

  it('an empty env value (an unset repository variable) is "not set", not an override', () => {
    expect(resolveMergeGateMode({ repo: 'enforce', env: '' })).toMatchObject({ mode: 'enforce', source: 'repo' });
  });

  it('an invalid value at any layer fails closed to enforce, never silently to shadow', () => {
    for (const layers of [{ env: 'off' }, { repo: 'Shadow' }, { platform: 7 }, { repo: 'enforce', env: 'shadw' }]) {
      const r = resolveMergeGateMode(layers);
      expect(r.mode, JSON.stringify(layers)).toBe('enforce');
      expect(r.source).toMatch(/fail-closed/);
    }
  });

  it('loadMergeGateMode reads platform file, declared repo settings and the env', () => {
    const readFile = () => JSON.stringify({ mergeGate: { mode: 'enforce' } });
    const read = (repoMode) => () => ({ settings: repoMode ? { mergeGate: { mode: repoMode } } : {}, errors: [], duplicates: [] });
    expect(loadMergeGateMode({ env: {}, readFile, readDeclared: read(null) })).toMatchObject({ mode: 'enforce', source: 'platform' });
    expect(loadMergeGateMode({ env: {}, readFile, readDeclared: read('shadow') })).toMatchObject({ mode: 'shadow', source: 'repo' });
    expect(loadMergeGateMode({ env: { MERGE_GATE_MODE: 'enforce' }, readFile, readDeclared: read('shadow') })).toMatchObject({ mode: 'enforce', source: 'env' });
    const enoent = () => { throw Object.assign(new Error('nope'), { code: 'ENOENT' }); };
    expect(loadMergeGateMode({ env: {}, readFile: enoent, readDeclared: read(null) })).toMatchObject({ mode: 'enforce', source: 'standard' });
  });

  it('an unreadable layer fails closed to enforce (a skipped file could be the one that says enforce)', () => {
    const ok = () => ({ settings: {}, errors: [], duplicates: [] });
    const bad = () => { throw new Error('EACCES'); };
    expect(loadMergeGateMode({ env: {}, readFile: bad, readDeclared: ok })).toMatchObject({ mode: 'enforce', source: expect.stringMatching(/fail-closed/) });
    const errs = () => ({ settings: {}, errors: [{ source: 'x.json', error: 'bad json' }], duplicates: [] });
    expect(loadMergeGateMode({ env: {}, readFile: () => '{}', readDeclared: errs })).toMatchObject({ mode: 'enforce' });
    const dup = () => ({ settings: { mergeGate: { mode: 'shadow' } }, errors: [], duplicates: [{ path: 'mergeGate.mode', sources: ['a.json', 'b.json'] }] });
    expect(loadMergeGateMode({ env: {}, readFile: () => '{}', readDeclared: dup })).toMatchObject({ mode: 'enforce' });
  });
});

describe('applyGateMode changes only the exit code', () => {
  const held = evaluatePrGates(facts({ redMain: { source: null } }), {});
  const passing = evaluatePrGates(facts(), {});
  const report = (prs) => ({ ok: prs.every((p) => p.ok), reason: prs.every((p) => p.ok) ? 'all pass' : 'held', prs });

  it('shadow: a HOLD exits 1 and names the holding rules', () => {
    expect(held.ok).toBe(false);
    const out = applyGateMode({ mode: 'shadow', source: 'standard', childStatus: 1, report: report([held]) });
    expect(out.exitCode).toBe(1);
    expect(out.text).toMatch(/SHADOW \(log only\): HOLD on red-main-freeze/);
    expect(out.text).toMatch(/fail-closed\s+red-main-freeze\s+no shared red-main freeze source yet/);
    expect(out.text).toMatch(/merge-gate: HOLD/);
    expect(out.summary).toMatch(/SHADOW \(log only\): HOLD on red-main-freeze/);
    expect(out.summary).toMatch(/mode: shadow \(source: standard\)/);
  });

  it('enforce: the same HOLD exits 1 with the same table (today\'s behaviour)', () => {
    const s = applyGateMode({ mode: 'shadow', source: 'standard', childStatus: 1, report: report([held]) });
    const e = applyGateMode({ mode: 'enforce', source: 'repo', childStatus: 1, report: report([held]) });
    expect(e.exitCode).toBe(1);
    expect(e.text).not.toMatch(/SHADOW/);
    const table = (t) => t.split('\n').filter((l) => /^(#\d+:|\s{2}\S)/.test(l)).join('\n');
    expect(table(e.text)).toBe(table(s.text));
  });

  it('a pass is a pass in both modes', () => {
    for (const mode of ['shadow', 'enforce']) {
      const out = applyGateMode({ mode, source: 'standard', childStatus: 0, report: report([passing]) });
      expect(out.exitCode).toBe(0);
      expect(out.text).not.toMatch(/would HOLD/);
    }
  });

  it('a hold that is not one rule (workflow self-check) is still named in shadow', () => {
    const out = applyGateMode({ mode: 'shadow', source: 'standard', childStatus: 1, report: { ok: false, reason: 'workflow self-check failed — fail closed: x', prs: [passing] } });
    expect(out.exitCode).toBe(1);
    expect(out.text).toMatch(/SHADOW \(log only\): HOLD on workflow self-check failed/);
  });

  it('no verdict (crash, usage error, unparsable or inconsistent output) is never masked, even in shadow', () => {
    for (const [childStatus, rep] of [[1, null], [3, null], [1, { ok: true, prs: [] }], [0, { ok: false, prs: [held] }], [1, { prs: [] }]]) {
      const out = applyGateMode({ mode: 'shadow', source: 'standard', childStatus, report: rep });
      expect(out.exitCode, JSON.stringify([childStatus, rep])).toBe(childStatus === 0 ? 1 : childStatus);
      expect(out.text).toMatch(/no verdict/);
    }
  });
});

describe('shadow mode never changes the exit code (PRT-SHADOW-HOLD v2)', () => {
  const pr = (over) => evaluatePrGates(facts(over), {});
  const rep = (prs, extra = {}) => ({ ok: prs.every((p) => p.ok), reason: 'held', prs, ...extra });
  const humanOnly = pr({ gatePaths: { files: ['.github/workflows/merge-gate.yml'] } });
  const redMainStates = [
    ['no shared source', { redMain: { source: null } }, 'fail-closed'],
    ['unreadable freeze', { redMain: { source: 'ops/red-main', error: 'boom' } }, 'fail-closed'],
    ['main CI unreadable', { redMain: { source: 'ops/red-main', error: 'main CI unreadable' } }, 'fail-closed'],
    ['manual freeze', { redMain: { source: 'ops/red-main', frozen: true, reason: 'manual freeze: ops' } }, 'hold'],
    ['main CI red since', { redMain: { source: 'ops/red-main', frozen: true, reason: 'main CI red since 12:00' } }, 'hold'],
  ];
  const reports = [
    ['null', null],
    ['passing', rep([pr({})], { ok: true })],
    ['human-only hold', rep([humanOnly])],
    ...redMainStates.map(([name, over]) => [`red-main: ${name}`, rep([pr(over)])]),
    ['recheck: freeze unreadable at verdict time', rep([pr({})], { ok: false, reason: 'red-main freeze unreadable at verdict time — fail closed' })],
    ['recheck: main CI went RED', rep([pr({})], { ok: false, reason: 'main CI went RED during this run' })],
    ['workflow self-check failed', rep([pr({})], { ok: false, reason: 'workflow self-check failed — fail closed: x' })],
    ['status that does not fit its gate', rep([{ ...pr({}), results: [{ id: 'red-main-freeze', status: 'queue', reason: 'x' }] }], { ok: false })],
    ['unrequested PR #999', rep([{ ...pr({}), num: 999 }], { ok: false })],
    ['malformed', { ok: 'yes', prs: 'x' }],
  ];
  const modes = ['shadow', 'enforce', '', undefined, 'SHADOW', 'off'];
  const statuses = [0, 1, 2, 3, null];

  it('T1: exit code is the same for every mode, and 0 only for child 0 + report.ok', () => {
    for (const [name, report] of reports) {
      for (const childStatus of statuses) {
        const strict = applyGateMode({ mode: 'enforce', source: 's', childStatus, report }).exitCode;
        for (const mode of modes) {
          const got = applyGateMode({ mode, source: 's', childStatus, report }).exitCode;
          expect(got, `${name} status=${childStatus} mode=${String(mode)}`).toBe(strict);
          if (got === 0) expect(childStatus === 0 && report?.ok === true, `${name} ${childStatus}`).toBe(true);
        }
      }
    }
  });

  it('shadow mode keeps a human-only workflow-edit hold failing', () => {
    expect(humanOnly.ok).toBe(false);
    expect(humanOnly.results.find((x) => x.id === 'review-acceptance')).toMatchObject({ status: 'hold', reason: expect.stringMatching(/human-only/) });
    expect(applyGateMode({ mode: 'shadow', childStatus: 1, report: { ok: false, reason: 'held', prs: [humanOnly] } }).exitCode).toBe(1);
  });

  it('shadow mode never changes the exit code', () => {
    const out = applyGateMode({ mode: 'shadow', source: 'env', childStatus: 1, report: rep([pr({ redMain: { source: 'ops/red-main', frozen: true, reason: 'manual freeze: ops' } })]) });
    expect(out.exitCode).toBe(1);
  });

  it('shadow still logs what enforce holds on', () => {
    const out = applyGateMode({ mode: 'shadow', source: 'env', childStatus: 1, report: rep([humanOnly]) });
    expect(out.text).toMatch(/SHADOW \(log only\): HOLD on .*review-acceptance.* — exit 1, same as enforce/);
    expect(out.summary).not.toMatch(/exit 0/);
  });

  for (const [name, over, status] of redMainStates) {
    it(`T4: red-main state "${name}" is ${status} and exits 1 in shadow`, () => {
      const p = pr(over);
      expect(p.results.find((x) => x.id === 'red-main-freeze').status).toBe(status);
      expect(applyGateMode({ mode: 'shadow', childStatus: 1, report: rep([p]) }).exitCode).toBe(1);
    });
  }

  it('T5: the cascade standard is enforce, and shadow from a layer stays valid but strict', () => {
    expect(resolveMergeGateMode({})).toMatchObject({ mode: 'enforce', source: 'standard' });
    for (const layer of ['platform', 'repo', 'env']) {
      const r = resolveMergeGateMode({ [layer]: 'shadow' });
      expect(r).toMatchObject({ mode: 'shadow', source: layer });
      expect(applyGateMode({ ...r, childStatus: 1, report: rep([humanOnly]) }).exitCode).toBe(1);
    }
  });
});

describe('runGate (the workflow wrapper around merge-gate-check.mjs)', () => {
  const script = join(new URL('../../', import.meta.url).pathname, 'merge-gate-check.mjs');
  const heldReport = () => {
    const p = evaluatePrGates(facts({ redMain: { source: null } }), {});
    return JSON.stringify({ ok: false, reason: 'held', prs: [p] });
  };
  const harness = (stdout, status) => {
    const calls = [];
    const written = [];
    const summary = [];
    return {
      calls, written, summary,
      deps: {
        spawn: (cmd, args) => { calls.push([cmd, ...args]); return { status, stdout }; },
        write: (s) => written.push(s), warn: (s) => written.push(s), appendSummary: (s) => summary.push(s),
      },
    };
  };

  it('runGate in shadow passes the hold through as exit 1, logs the mode source', () => {
    const h = harness(heldReport(), 1);
    const code = runGate({ argv: ['--', 'scripts/merge-gate-check.mjs', '--repo=o/r', '--pr=5'], modeInfo: { mode: 'shadow', source: 'standard' }, ...h.deps });
    expect(code).toBe(1);
    expect(h.calls[0].slice(1)).toEqual([script, '--repo=o/r', '--pr=5', '--json']);
    expect(h.written.join('')).toMatch(/merge-gate mode: shadow \(source: standard\)/);
    expect(h.summary.join('')).toMatch(/SHADOW \(log only\): HOLD on red-main-freeze/);
  });

  it('T3: a human-only workflow-edit hold in shadow exits 1 end to end', () => {
    const p = evaluatePrGates(facts({ gatePaths: { files: ['.github/workflows/merge-gate.yml'] } }), {});
    const h = harness(JSON.stringify({ ok: false, reason: 'held', prs: [p] }), 1);
    expect(runGate({ argv: ['--', 'scripts/merge-gate-check.mjs', '--pr=5'], modeInfo: { mode: 'shadow' }, ...h.deps })).toBe(1);
    expect(h.written.join('')).toMatch(/SHADOW \(log only\)/);
  });

  it('enforce passes the hold through as exit 1', () => {
    const h = harness(heldReport(), 1);
    expect(runGate({ argv: ['--', 'scripts/merge-gate-check.mjs', '--pr=5'], modeInfo: { mode: 'enforce', source: 'repo' }, ...h.deps })).toBe(1);
  });

  it('refuses to wrap anything but merge-gate-check.mjs (usage error, exit 3)', () => {
    for (const argv of [[], ['--'], ['--', 'scripts/evil.mjs', '--pr=5'], ['scripts/merge-gate-check.mjs']]) {
      const h = harness('', 0);
      expect(runGate({ argv, modeInfo: { mode: 'shadow', source: 'standard' }, ...h.deps }), JSON.stringify(argv)).toBe(3);
      expect(h.calls).toEqual([]);
    }
  });
});

describe('merge-gate workflow: mode wiring and trigger hygiene', () => {
  const wf = workflowOf('merge-gate.yml');
  const job = wf.jobs['merge-gate'];
  const evaluate = job.steps.find((s) => /merge-gate-check\.mjs/.test(s.run || ''));
  const UNWATCHED = "(github.event.action == 'labeled' || github.event.action == 'unlabeled') && github.event.label.name != 'ready-to-merge' && github.event.label.name != 'gate:refresh' && !startsWith(github.event.label.name, 'review:') && !startsWith(github.event.label.name, 'red-team:')";

  it('watches red-team: label changes in job execution, check naming and cancellation', () => {
    for (const expression of [job.if, job.name, wf.concurrency.group]) {
      expect(expression).toContain("!startsWith(github.event.label.name, 'red-team:')");
    }
  });

  it('every merge-gate-check.mjs call goes through the mode wrapper, and the env layer comes from a repo variable', () => {
    const calls = evaluate.run.split('\n').filter((l) => /node [^\n]*merge-gate-check\.mjs/.test(l));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const l of calls) expect(l).toMatch(/node scripts\/lib\/merge-gate-ci\.mjs --run-gate -- scripts\/merge-gate-check\.mjs /);
    expect(evaluate.env.MERGE_GATE_MODE).toBe('${{ vars.MERGE_GATE_MODE }}');
  });

  it('runs on head changes and label changes only (no edited / ready_for_review)', () => {
    expect(triggersOf(wf).pull_request_target.types).toEqual(['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled']);
    expect(Object.keys(triggersOf(wf))).toContain('merge_group');
  });

  it('skips unwatched label events under a DIFFERENT check name, so a skipped run never stands in for merge-gate', () => {
    // A skipped job reports as passing for a required check: the skipped run must not be named `merge-gate`.
    expect(job.if).toBe(`\${{ !(${UNWATCHED}) }}`);
    expect(job.name).toBe(`\${{ ${UNWATCHED} && 'merge-gate (unwatched label, skipped)' || 'merge-gate' }}`);
  });

  it('one live run per PR, superseded runs cancelled, and an unwatched-label run can never cancel a real one', () => {
    expect(wf.concurrency['cancel-in-progress']).toBe(true);
    expect(wf.concurrency.group).toBe(`merge-gate-\${{ ${UNWATCHED} && format('unwatched-{0}', github.run_id) || github.event.pull_request.number || github.event.merge_group.head_sha || github.run_id }}`);
  });
});


describe('clearance carry holes on main — production merge_group reader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T22:00:00Z'));
    vi.spyOn(acceptCarryPolicy, 'resolveAcceptCarryForward').mockReturnValue({ value: 'off', source: 'fixture' });
    vi.spyOn(careExemptPolicy, 'resolveReviewCareExemptPaths').mockReturnValue({ value: [], source: 'fixture' });
    vi.spyOn(humanSurfacesPolicy, 'resolveHumanReviewSurfaces').mockReturnValue(humanSurfacesPolicy.normalizeHumanSurfaces('narrow'));
    vi.spyOn(redTeamPolicy, 'readRedTeamGateSource').mockReturnValue({ value: { source: 'drain-scan' } });

    vi.spyOn(mechanicalCarryPolicy, 'resolveMechanicalCarrySetting').mockReturnValue({ value: 'refuse', source: 'fixture' });
    vi.spyOn(drainReaders, 'computeNetDiffSignals').mockImplementation(() => base().netSignals);
    vi.spyOn(drainReaders, 'computeNetDiffText').mockImplementation(() => base().netSignals.netDiffText);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const C = 'b'.repeat(40);
  const original = (sha = C, id = 'IC_original') => ({ id, author: { login: 'chalbert', ...gqlAccount('chalbert') },
    body: `✅ review — human-cleared\n<!-- reviewed-sha: ${sha} -->\n<!-- cleared-human: Nicolas -->` });
  const accept = { id: 'IC_accept', author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') }, body: `<!-- reviewed-sha: ${HEAD} -->` };
  function read({ thread = [original(), accept], short = thread, count = thread.length, countError = false, workflow = false,
    workflowPath = '.github/workflows/fixture.yml', liveHead = HEAD, num = 7 } = {}) {
    const cwd = checkout();
    const exec = fakeExec([
      [new RegExp(`pr view ${num} .*--json number,title`), () => prJson({ number: num, headRefName: 'lane/fixture' })],
      [new RegExp(`pr view ${num} .*--json headRefOid,headRefName`), JSON.stringify({ headRefOid: liveHead, headRefName: 'lane/fixture', comments: short })],
      [new RegExp(`api --paginate .*issues/${num}/comments`), () => thread.map(c => [c.body.replaceAll('\\', '\\\\').replaceAll('\n', '\\n'), '2026-01-01T00:00:00Z', c.author.login, c.id, '', c.author.__typename ?? c.author.type ?? '', c.author.databaseId ?? c.author.id ?? ''].join('\t')).join('\n')],
      [/api graphql .*comments\{totalCount/, () => {
        if (countError) throw new Error('comment count unavailable');
        return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: count } } } } });
      }],
      GH_MANIFEST_404, GH_HISTORY(0, []),
      [/^git .*diff .*--name-only/, workflow ? `${workflowPath}\0` : 'docs/a.md\0'],
      [/^git .*rev-parse/, HEAD], [/^git .*merge-base/, C],
      [/^git .*fetch|^git .*cat-file/, ''],
    ]);
    const f = gatherPrFacts({ repo: 'o/r', num, cwd, defaultBranch: 'main', ledgerConfig: { authority: 'labels' },
      env: { WE_SHARED_RUNS_DIR: join(cwd, 'runs'), WE_RED_TEAM_GATE_SOURCE: 'drain-scan' },
      expectedHeadSha: HEAD, exec });
    return { f, exec };
  }
  const evaluate = (f, extra = {}) => evaluatePrGates(f, { mergeEvent: 'merge_group',
    carrySetting: { value: 'off', source: 'fixture' }, write: () => {}, ...extra }).results.find(g => g.id === 'review-acceptance');
  const prEvent = (f, extra = {}) => deferCandidacyHoldsOnPrEvent(evaluatePrGates({ ...f, redMain: base().redMain }, {
    mergeEvent: 'pull_request', carrySetting: { value: 'off', source: 'fixture' }, write: () => {}, ...extra,
  }), { mergeEvent: 'pull_request', setting: { value: 'on', source: 'fixture' } });
  const reviewOf = result => result.results.find(g => g.id === 'review-acceptance');
  function expectBlocking(result, status, reason) {
    const review = reviewOf(result);
    expect(review).toMatchObject({ status, reason: expect.stringMatching(reason) });
    expect(result.ok).toBe(false);
    expect(result.blocking).toContainEqual(review);
    return review;
  }
  it('PR #7654 red-team replay: clear C, push a merge-gate.yml edit H, plain accept H — the PR leg refuses', () => {
    const { f } = read({ num: 7654, workflow: true, workflowPath: '.github/workflows/merge-gate.yml' });
    expect(f.acceptance).toMatchObject({ headSha: HEAD, acceptedSha: HEAD, humanClearedSha: null,
      humanClearance: null, humanClearanceLapsed: true,
      humanClearanceLapseReason: `live head ${HEAD.slice(0, 9)} is not the human-cleared head ${C.slice(0, 9)}` });
    expect(f.gatePaths.files).toContain('.github/workflows/merge-gate.yml');
    const review = expectBlocking(prEvent(f), 'hold', /^human-only:/);
    expect(review.reason).toContain('.github/workflows/merge-gate.yml');
    expect(review.reason).toContain('human clearance lapsed');
  });
  it.each(['workflows', 'actions'])('PR event: lapsed clearance plus plain acceptance cannot defer the human-only hold for %s', directory => {
    const path = `.github/${directory}/fixture.yml`;
    const { f } = read({ workflow: true, workflowPath: path });
    const review = expectBlocking(prEvent(f), 'hold', /^human-only:/);
    expect(review.reason).toContain(path);
    expect(review.reason).toContain('human clearance lapsed');
  });
  it('PR event: successful carry cannot defer a lapsed workflow clearance', () => {
    const { f } = read({ workflow: true });
    f.clearanceCarry = { carry: true, applicable: true, fromSha: C, toSha: HEAD };
    const review = expectBlocking(prEvent(f, { carrySetting: { value: 'on', source: 'fixture' } }), 'hold', /^human-only:/);
    expect(review.reason).toContain('human clearance lapsed');
  });
  it.each([
    ['missing pinned head', f => { f.pinnedHead = null; }, /head not pinned/],
    ['missing change list', f => { f.gatePaths = null; }, /pinned change list unreadable/],
    ['unreadable change list', f => { f.gatePaths = { error: 'pinned diff unavailable' }; }, /pinned diff unavailable/],
    ['malformed change list', f => { f.gatePaths = { files: 'docs/a.md' }; }, /pinned change list unreadable/],
  ])('PR event: lapsed clearance with %s fails closed', (_name, corrupt, reason) => {
    const { f } = read();
    expect(f.acceptance.humanClearanceLapsed).toBe(true);
    corrupt(f);
    const review = expectBlocking(prEvent(f), 'fail-closed', reason);
    expect(review.reason).toContain('human clearance lapsed');
  });
  it('lapsed clearance cannot defer unreadable manifest evidence on a non-workflow PR', () => {
    const { f } = read();
    f.manifest = { live: null, error: 'manifest unavailable' };
    const review = expectBlocking(prEvent(f), 'fail-closed', /^manifest read failed: manifest unavailable/);
    expect(review.reason).toContain('human clearance lapsed');
  });
  it.each([
    ['net diff not computed', null, /net diff unreadable: not computed/],
    ['unscored without fallback', { scored: false, error: 'pinned net diff unavailable' }, /net diff unreadable: pinned net diff unavailable/],
  ])('lapsed clearance cannot defer %s on a non-workflow PR', (_name, netSignals, reason) => {
    const { f } = read();
    f.netSignals = netSignals;
    const review = expectBlocking(prEvent(f), 'fail-closed', reason);
    expect(review.reason).toContain('human clearance lapsed');
  });
  it('lapsed clearance (even carried) never excuses test tampering at the moved head', () => {
    const { f } = read();
    f.clearanceCarry = { carry: true, applicable: true, fromSha: C, toSha: HEAD };
    f.duplicateIds.group = [];
    f.netSignals.netDiffText = { scored: true, rev: HEAD,
      text: "diff --git a/x.test.mjs b/x.test.mjs\n@@ -0,0 +1 @@\n+it.skip('x', () => {});\n" };
    const result = evaluatePrGates(f, { mergeEvent: 'merge_group', carrySetting: { value: 'on', source: 'fixture' }, write: () => {} });
    expect(result.results).toContainEqual(expect.objectContaining({ id: 'test-gaming', status: 'hold',
      reason: expect.stringContaining('test-gaming suspected:') }));
    expect(result.blocking).toContainEqual(expect.objectContaining({ id: 'test-gaming', status: 'hold' }));
  });
  it('PR event: fresh human clearance at the current workflow head passes', () => {
    const { f } = read({ thread: [original(HEAD)], workflow: true });
    expect(f.acceptance.humanClearanceLapsed).toBe(false);
    const result = prEvent(f);
    expect(reviewOf(result)).toMatchObject({ status: 'pass' });
    expect(result.ok).toBe(true);
  });
  it('PR event: ordinary lapsed review holds still defer to merge_group', () => {
    const { f } = read();
    const result = prEvent(f);
    expect(reviewOf(result)).toMatchObject({ status: 'skipped-by-policy', reason: expect.stringContaining('human clearance lapsed') });
    expect(result.ok).toBe(true);
    expect(result.blocking).toEqual([]);
    expect(evaluate(f)).toMatchObject({ status: 'hold', reason: expect.stringContaining('human clearance lapsed') });
  });
  it.each(['comment count mismatch', 'comment count unreadable', 'acceptance head mismatch'])(
    'PR event: workflow clearance with %s stays blocking', evidence => {
      const { f } = read({ workflow: true, thread: [original(HEAD)],
        ...(evidence === 'comment count mismatch' ? { count: 9 }
          : evidence === 'comment count unreadable' ? { countError: true } : { liveHead: C }) });
      expect(f.acceptance.error).toBeTruthy();
      expectBlocking(prEvent(f), 'hold', /^human-only:/);
    });
  it('merge_group: plain accept after hand push holds', () => {
    const { f } = read();
    expect(evaluate(f)).toMatchObject({ status: 'hold', reason: expect.stringContaining('human clearance lapsed') });
  });
  it('merge_group: workflow edit + successful carry + lapsed original holds', () => {
    const { f } = read({ thread: [original()], workflow: true });
    expect(f.acceptance.error).toBeUndefined();
    f.clearanceCarry = { carry: true, applicable: true, fromSha: C, toSha: HEAD };
    expect(evaluate(f, { carrySetting: { value: 'on', source: 'fixture' } })).toMatchObject({ status: 'hold', reason: expect.stringContaining('human clearance lapsed') });
  });
  it('merge_group: short view hiding the only clearance holds', () => {
    const { f } = read({ short: [accept] });
    expect(evaluate(f)).toMatchObject({ status: 'hold', reason: expect.stringContaining('human clearance lapsed') });
  });
  it('merge_group count mismatch blocks workflow edits', () => {
    const { f } = read({ count: 9, workflow: true });
    expect(f.acceptance.error).toContain('totalCount');
    expect(['hold', 'fail-closed']).toContain(evaluate(f).status);
  });
  it('merge_group: count read failure fails closed', () => {
    const { f } = read({ countError: true });
    expect(evaluate(f)).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('comment count unavailable') });
  });
  it('merge_group: exact original head with workflow edit passes', () => {
    const { f } = read({ thread: [original(HEAD)], workflow: true });
    expect(evaluate(f)).toMatchObject({ status: 'pass' });
  });
  it('merge_group: acceptance head mismatch fails closed', () => {
    const { f } = read({ liveHead: C });
    expect(evaluate(f)).toMatchObject({ status: 'fail-closed', reason: expect.stringContaining('not the pinned') });
  });
});
