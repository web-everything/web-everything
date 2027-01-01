import { gqlAccount, restAccount } from './helpers/our-account-facts.mjs';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { runGhSync } from '../gh-throttle.mjs';
import * as trustedRecovery from '../review-red-team-on-skip.mjs';
import * as ruledRuns from '../red-team-run-result.mjs';
import { scanRoot, scopedScanFiles } from '../repo-scan-tests.mjs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { CONFIRMED_BREAKS_DEFAULTS } from '../red-team-gate.mjs';
import { deriveRedTeamVerdictDetail } from '../red-team-verdict.mjs';
import { buildRoundExtensionComment } from '../../conveyor/round-extension-mark.mjs';
import { readStandingRuling, standingRulingScope } from '../../conveyor/standing-ruling-io.mjs';
import { liveResultGateState, redTeamGateMarker, sealedBreakKeys, parseRedTeamComment } from '../red-team-gate.mjs';
import { redTeamOwedFor } from '../review-red-team-policy.mjs';
import { redTeamForHead, redTeamMarker } from '../red-team-gate.mjs';
import { publishRedTeamPolicyClearCheck, POLICY_CLEAR_HOLD_OWED } from '../red-team-check-run.mjs';
import { readSealedStatus, sealedStatusPath, sealedFromStatus } from '../red-team-sealed-status.mjs';
import { writeJsonAtomic } from '../atomic-json-file.mjs';
import { latestAcceptRecord } from '../accept-carry-forward.mjs';
import { proveCardOnlyHeadMove } from '../card-only-head-move.mjs';
import { OPERATOR_LOGINS } from '../marker-authorship.mjs';
import * as numbering from '../numbering-carry.mjs';
import { describe, it, expect, vi } from 'vitest';
import { cardOnlyHeadMoveCandidate, normalizeRedTeamResult, planRedTeamRecovery, planRedTeamOnSkip, recoveryProbe, runRedTeamOnSkip, resolveReviewRedTeamOnSkip,
  CARRIED_CHECK_ESCALATION } from '../review-red-team-on-skip.mjs';
import { assertMainNotStale, PreStartDispatchRefusalError } from '../main-staleness.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { resetCascadeLogForTest } from '../policy-cascade.mjs';
import { readDrainRedTeamEvidence, readRedTeamStatus, recordRedTeamStatus, redTeamStatusDir,
  readRecoveryWitness, readCarriedCheckUnpublished, publishCarriedCheckDurably, markCarriedCheckUnpublished } from '../drain-red-team-evidence.mjs';
import { createReviewJobIo } from '../../operations/review-job.mjs';
import * as claimPids from '../pid-alive.mjs';
import * as statusLabels from '../red-team-status-labels.mjs';
import { publishRedTeamCheckFromLive, evaluateRedTeamCheckFact, redTeamCheckRunPayload, clearLivePublicationHold,
  readRedTeamPublicationHoldFact, withRedTeamCheckLock } from '../red-team-check-run.mjs';
import { newRunRecord, writeRun } from '../../operations/run-store.mjs';
import { RESUME_MAX_ATTEMPTS, refusedReferralsAreRuled, reviewRunEvidence } from '../../conveyor/review-referral-hold.mjs';
import { buildOperatorRulingComment, mandatoryReferralReviewer, normalizeFinding, referralFindingKey, renderReferralRecord } from '../jury-core.mjs';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createRedTeamDispatchQueue, runWithRedTeamQueue } from '../red-team-dispatch-queue.mjs';
import { A as chainA, C as chainC, D as chainD, accepted as chainAccept, trusted as chainTrusted,
  note as machineNote, recovered as retryRecovered, chain } from './fixtures/accepted-never-started.mjs';

describe('accepted never started queue-to-planner settlement', () => {
  const outcomes = [
    { name: 'shape A same head', shape: 'A', action: 'clear', reason: 'not owed (stored review)', head: chainC, labels: ['review:accepted'] },
    { name: 'shape C same head', shape: 'C', action: 'clear', reason: 'not owed (stored review)', head: chainC, labels: ['review:accepted'] },
    { name: 'shape A moved head with policy-clear restamp', shape: 'A', action: 'carry', reason: 'prior policy-clear across acceptance re-stamp', head: chainC, labels: ['review:accepted'] },
    { name: 'shape C moved head with policy-clear restamp', shape: 'C', action: 'carry', reason: 'prior policy-clear across acceptance re-stamp', head: chainC, labels: ['review:accepted'] },
    { name: 'shape B unprovable moved head', shape: 'B', action: 'review', reason: 'unprovable head move needs a full review', head: chainD, labels: ['review:accepted', 'red-team:pending'] },
    { name: 'genuine human hold', shape: 'hold', action: 'skip', reason: 'later verdict or hold supersedes acceptance', head: chainC, labels: ['review:accepted', 'red-team:pending'] },
  ];
  it.each(outcomes)('$name has the declared action, reason, head and labels', expected => {
    const cwd = mkdtempSync(join(tmpdir(), 'accepted-queue-'));
    try {
      const note = expected.shape === 'A' ? machineNote(undefined, expected.action === 'carry' ? undefined
        : `referral hold auto-resolved — no referral finding exists on head ${chainC.slice(0, 9)}; no ruling is owed; the head's one finished review is resumed once`, 9) : retryRecovered();
      const comments = expected.action === 'carry' ? [chainAccept(),
        chainTrusted(`${redTeamMarker(9, chainA)}\nRed team not required on this head: card-only diff`), chainTrusted(note),
        chainTrusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n<!-- reviewed-sha: ${chainC} -->\n<!-- numbering-restamp: from=${chainA} to=${chainC} -->`)]
        : expected.shape === 'B' ? chain() : [chainAccept(chainC),
          expected.shape === 'hold' ? { body: 'Do not merge', author: { login: 'human' } } : chainTrusted(note)];
      const raw = { number: 9, headRefOid: expected.head, state: 'OPEN', isDraft: false, comments, reviews: [],
        labels: expected.action === 'carry' ? ['review:accepted'] : ['review:accepted', 'red-team:pending'] };
      const env = { WE_SHARED_RUNS_DIR: join(cwd, 'runs') }, now = () => 2_000_000;
      const queue = createRedTeamDispatchQueue({ file: join(cwd, 'queue.json'), now, reprobeDir: null,
        readLivePr: () => raw, readStatus: () => null, readCarry: () => null,
        readCarriedCheck: () => false, readCheckFact: () => ({ ok: false, reason: 'no check' }), env });
      queue.sync(repo, [{ pr: 9, head: expected.head }]); queue.admit(repo, 1);
      queue.settle(repo, { rows: [{ prNumber: 9, action: 'skip', why: 'later verdict or hold supersedes acceptance' }] });
      expect(queue.entries()[0].blocked).toBe('planner-skip');
      const stored = { status: 'finished', result: 'not-owed' };
      const o = runFixture({ env, cwd, rawPrs: [raw], readComments: () => comments, readReviews: () => [],
        readEvidence: () => expected.action === 'carry' || expected.action === 'review'
          ? { inFlight: false, recorded: false, seatRecorded: false }
          : { loopPayload: { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: expected.head } } } },
            inFlight: false, recorded: false, seatRecorded: false, status: stored },
        readStatus: () => expected.action === 'carry' || expected.action === 'review' ? null : stored,
        readCarry: () => null, readSeal: () => null, readCarriedCheck: () => false, readReviewRuns: () => [],
        headNeverReviewed: () => false, proveMove: () => ({ ok: false }), now, log: vi.fn(),
        readHeadFiles: () => ({ ok: false }), provider: { readPrState: () => raw },
        publishCheck: vi.fn(() => ({ ok: true })), settle: vi.fn(() => ({ outcome: 'policy-clear' })),
        syncLabels: vi.fn(() => { raw.labels = raw.labels.filter(label => label !== 'red-team:pending'); }),
        escalate: vi.fn(), dispatch: vi.fn(() => ({ jobPid: 42 })) });
      runGhSync.mockImplementation(() => '');
      const out = runWithRedTeamQueue({ ...o, queue, repo, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: 9, headSha: expected.head }] },
        floor: { minConcurrent: 0, maxProbesPerTick: 1 }, readLivePr: () => raw,
        readSkipCardOnly: () => false, readNetFiles: () => ({ ok: false }), run: runRedTeamOnSkip });
      expect(out.rows[0]).toMatchObject({ action: expected.action, why: expected.reason, head: expected.head });
      expect(raw.labels).toEqual(expected.labels);
      if (expected.action === 'skip') expect(queue.entries()[0].blocked).toBe('planner-skip');
      else { expect(queue.entries()).toEqual([]); expect(o.escalate).not.toHaveBeenCalled(); }
    } finally { runGhSync.mockReset(); rmSync(cwd, { recursive: true, force: true }); }
  });
});

vi.mock('../gh-throttle.mjs', async importOriginal => ({
  ...await importOriginal(), runGhSync: vi.fn(),
}));
vi.mock('../../operations/needs-you-feed.mjs', async importOriginal => ({
  ...await importOriginal(), publishAttention: vi.fn(),
}));
const claimHost = vi.hoisted(() => ({ active: false }));
const breakPolicy = vi.hoisted(() => ({ unreadable: false }));
vi.mock('../red-team-gate.mjs', async importOriginal => {
  const real = await importOriginal();
  return { ...real, readConfirmedBreaks: (...args) => {
    if (breakPolicy.unreadable) throw new Error('policy unreadable');
    return real.readConfirmedBreaks(...args);
  } };
});
vi.mock('node:os', async original => {
  const os = await original();
  return { ...os, hostname: () => claimHost.active ? 'fixture-host' : os.hostname() };
});
// Pin the live merger identity alongside legacy authors; hermetic settings omit
// the host's configured App roles. Exercise the real marker-authorship gate.
vi.mock('../github-app-identity.mjs', async importOriginal => {
  const original = await importOriginal();
  return { ...original, readBotLogins: () => [...original.readBotLogins(), 'plateau-merger', 'plateau-merger[bot]'] };
});

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), pr = 5762;
const payload = () => ({ verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } });
function fixture(over = {}) {
  return { repo, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
    rawPrs: [{ number: pr, headRefOid: head, comments: [], reviews: [] }],
    readEvidence: () => ({ loopPayload: payload(), recorded: false }), readStatus: () => null,
    now: 2_000_000, setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(), ...over };
}
const decide = over => planRedTeamOnSkip(fixture(over))[0];

// @repo-scanning-test — bounded to the four ruled-rerun evidence readers; honours VERIFY_SCAN_FILES/ROOT.
const SECURITY_SCAN_FILES = [
  'scripts/lib/red-team-shared.mjs', 'scripts/operations/review-extra-seats.mjs',
  'scripts/lib/review-red-team-on-skip.mjs', 'scripts/operations/review-job.mjs',
  'scripts/lib/red-team-run-result.mjs',
];
const SECURITY_SCAN_ALLOWLIST = [
  { file: "scripts/lib/red-team-shared.mjs", text: "security: f.securityReachableToday === true });", reason: "predicate-input" },
  { file: "scripts/lib/red-team-run-result.mjs", text: "import { completedRedTeamSeat, isSecurityFinding, plainData, SECURITY_FINDING_CLASSES } from './red-team-shared.mjs';", reason: "predicate-input" },
  { file: "scripts/lib/red-team-run-result.mjs", text: "export { completedRedTeamSeat, isSecurityFinding, SECURITY_FINDING_CLASSES };", reason: "predicate-input" },
  { file: "scripts/lib/red-team-run-result.mjs", text: "const [category, , , , , , findingClass, , alsoClasses, securityReachableToday] = parsed;", reason: "predicate-input" },
  { file: "scripts/lib/red-team-run-result.mjs", text: "return isSecurityFinding({ category, findingClass, alsoClasses, securityReachableToday });", reason: "predicate-input" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "import { failedRedTeamRetry, redTeamStatusWithoutRun, ruledRedTeamRerun, releasedRuledRedTeamResult, sealedRedTeamRerunCandidate, storedRedTeamSecurity, isSecurityFinding } from '../lib/red-team-run-result.mjs';", reason: "predicate-input" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "export const CLAUDE_SEAT_FOR_CATEGORY = Object.freeze({ security: 'judgeSecurity' });", reason: "miss-attribution" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "const CLAUDE_SEAT_LENS = Object.freeze({ judge: 'correctness', judgeSecurity: 'security' });", reason: "enum-constant" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "export const RED_TEAM_CATEGORIES = Object.freeze(['failing-input', 'edge-case', 'security']);", reason: "enum-constant" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "'security-reachable-today (reachable security flaw), theoretical-race (hypothetical concurrency),',", reason: "prompt-text" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "'attacker-same-user (same-user attacker, multi-tenant or productization concern), coverage-or-style (test coverage or style).',", reason: "prompt-text" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "'security-reachable-today is never deferred unless the operator explicitly allows it. Report only the class and basis, never an action.',", reason: "prompt-text" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "const securityReachableToday = f.securityReachableToday === true", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "|| [f.findingClass, c?.findingClass].includes('security-reachable-today');", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "return { ...f, findingClass, classBasis, ...(alsoClasses.length ? { alsoClasses } : { alsoClasses: undefined }), ...(securityReachableToday ? { securityReachableToday: true } : {}), confirmedByRecheck: !unverifiable && c?.confirmed === true,", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "...(!isSecurityFinding({ findingClass, alsoClasses, securityReachableToday }) && reportedClass !== undefined ? { reportedSecurityClass: reportedClass } : {}),", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "return CLAUDE_SEAT_FOR_CATEGORY[f?.category] ?? 'judge';", reason: "miss-attribution" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "+ `${f.securityReachableToday === true ? '\\n   - Security class: security-reachable-today' : ''}`", reason: "render" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "...(f.reportedSecurityClass ? { reportedSecurityClass: f.reportedSecurityClass } : {}),", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "...(f.securityReachableToday === true ? { securityReachableToday: true } : {}), category: f.category ?? null, file: f.file ?? null, line: f.line ?? null, impactIfUnfixed: f.impactIfUnfixed ?? null,", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "...(findings[i]?.reportedSecurityClass ? { reportedSecurityClass: findings[i].reportedSecurityClass } : {}),", reason: "write-side-carry" },
  { file: "scripts/operations/review-extra-seats.mjs", text: "...(findings[i]?.securityReachableToday === true ? { securityReachableToday: true } : {}), category: publishable(findings[i]?.category), failure_scenario: publishable(findings[i]?.failure_scenario),", reason: "write-side-carry" },
 ];

// The root, file set and reader are explicit ports, including for the negative fixtures below.
function scanSecurityTests({ root, files, read = readFileSync }) {
  const sources = new Map(files.map(file => [file, read(join(root, file), 'utf8')]));
  const definitions = [...sources].flatMap(([file, source]) =>
    [...source.matchAll(/export function isSecurityFinding\b/g)].map(() => file));
  const allowed = SECURITY_SCAN_ALLOWLIST.filter(entry => files.includes(entry.file));
  const hits = [];
  for (const [file, source] of sources) {
    const outside = source.replace(/export function isSecurityFinding\(f\) \{[\s\S]*?^\}/gm, '')
      .replace(/^export const SECURITY_FINDING_CLASSES = .*;$/gm, '');
    for (const raw of outside.split('\n')) {
      const text = raw.trim();
      if (/^(?:\/\/|\/\*|\*|$)/.test(text)) continue;
      if (/securityReachableToday|reportedSecurityClass|SECURITY_FINDING_CLASSES|security-reachable-today|attacker-same-user/.test(text)
        || /['"]security['"]/.test(text)
        || (/category/i.test(text) && (/security/i.test(text) || /CATEGORY\[/.test(text)))
        || /\/[^/\n]*security[^/\n]*\//i.test(text)
        || /\b(?:const|let|var|function)\s+securityFinding\b/.test(text)
        || /^import .*\bisSecurityFinding\b/.test(text)) hits.push({ file, text });
    }
  }
  const errors = [];
  const predicateFile = SECURITY_SCAN_FILES[0], seatFile = SECURITY_SCAN_FILES[1];
  if (files.includes(predicateFile) && (definitions.length !== 1 || definitions[0] !== predicateFile)) errors.push('predicate definition missing or duplicated');
  if (!files.includes(predicateFile) && definitions.length) errors.push('predicate defined outside its authority');
  if (sources.has(seatFile) && !/^import \{[^}]*\bisSecurityFinding\b[^}]*\} from ['"]\.\.\/lib\/red-team-run-result\.mjs['"];$/m.test(sources.get(seatFile))) errors.push('seat does not import the predicate');
  const reasons = ['prompt-text', 'enum-constant', 'miss-attribution', 'write-side-carry', 'render', 'predicate-input'];
  for (const entry of allowed) {
    if (!reasons.includes(entry.reason)) errors.push('invalid allowlist reason');
    if (hits.filter(hit => hit.file === entry.file && hit.text === entry.text).length !== 1) errors.push(`stale or duplicate allowlist: ${entry.file}: ${entry.text}`);
  }
  for (const hit of hits) {
    if (allowed.filter(entry => entry.file === hit.file && entry.text === hit.text).length !== 1) errors.push(`ad-hoc security test: ${hit.file}: ${hit.text}`);
  }
  return errors;
}

const FIXTURE_CHECK_APP = 123;
describe('RT-RULING-REPUBLISH-CHECK sealed operator release', () => {
  const policy = usePolicyFixture(new Date('2026-12-02T18:00:00Z'));
  function witness({ security = false, two = false, extra = [] } = {}) {
    const findings = [{ summary: 'released break', file: 'scripts/example.mjs', line: 3,
      category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true,
      ...(security ? { securityReachableToday: true } : {}) }];
    if (two) findings.push({ ...findings[0], line: 4, summary: 'second break' });
    findings.push(...extra);
    const result = { author: { login: 'web-everything', id: 332649731, type: 'Bot' }, createdAt: '2026-12-02T16:00:00Z',
      body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'fixture', recheckStatus: 'ok', foldedVerdict: 'changes', findings }) };
    const id = liveResultGateState([result], pr, head).resultId;
    const gate = (outcome, text, at = '2026-12-02T17:00:00Z') => ({
      author: { login: OPERATOR_LOGINS[0], id: restAccount(OPERATOR_LOGINS[0]).id, type: 'User' }, createdAt: at,
      body: `${redTeamGateMarker(pr, head, outcome, id)}\n${text}` });
    const comments = [result,
      gate('round-cap', '- 1 confirmed break(s) NOT sent back: cap (#1).', '2026-12-02T16:01:00Z'),
      gate('operator-card', '- 1 finding(s) carded by the operator to `we:backlog/8141-fixture.md` (#1).')];
    const status = { repo, pr, head, status: 'finished', result: 'ran', sealedBreaks: sealedBreakKeys(findings) };
    const checkFact = { ok: false, reason: 'red-team check run failed (failure)' };
    return { comments, status, checkFact, repo, pr, head, id, gate, standingRuling: null,
      env: { HOME: policy.root, WE_SHARED_RUNS_DIR: join(policy.root, 'runs') }, setting: CONFIRMED_BREAKS_DEFAULTS, operatorRulings: { anyState: false } };
  }
  const plan = (f, over = {}) => decide({ releaseSetting: f.setting, operatorRulings: f.operatorRulings,
    readStandingRuling: () => f.standingRuling, env: { HOME: policy.root, WE_SHARED_RUNS_DIR: join(policy.root, 'runs') },
    refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: f.status.head }],
    rawPrs: [{ number: pr, headRefOid: f.head, comments: f.comments }], readStatus: () => f.status,
    readCheckFact: () => f.checkFact, readSeal: () => null, ...over });
  it("a released operator card on the ruled result's failed round dispatches one fresh run", () => {
    const f = witness();
    expect(ruledRuns.ruledRedTeamRerun?.(f)).toBe(true);
    expect(plan(f)).toMatchObject({ action: 'dispatch', mode: 'fresh', ruledRerun: f.id });
  });
  it('RR2-EQ: an operator-card ruling at the result time does not dispatch', () => {
    const f = witness();
    f.comments[2].createdAt = f.comments[0].createdAt;
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f)).toMatchObject({ action: 'skip', why: 'red-team check run failed (failure)' });
  });
  it('RC0: a later operator-card ruling cannot publish a result older than the failed check (R37)', () => {
    const f = witness(), failedAt = Date.parse(f.comments[0].createdAt) + 20_000;
    f.comments[1].createdAt = new Date(failedAt - 10_000).toISOString();
    f.comments[2].createdAt = new Date(failedAt + 40 * 60_000).toISOString();
    expect(plan(f)).toMatchObject({ action: 'dispatch', ruledRerun: f.id });
    const post = vi.fn(() => '{}');
    const gh = vi.fn((args, options) => {
      if (args.includes('POST')) return post(args, options);
      if (args[1] === `repos/${repo}/commits/${head}/check-runs?check_name=red-team&filter=all&per_page=100`)
        return JSON.stringify({ total_count: 1, check_runs: [{ id: 10, name: 'red-team', head_sha: head,
          external_id: `${repo}#${pr}`, app: { id: 123 }, status: 'completed', conclusion: 'failure',
          completed_at: new Date(failedAt).toISOString() }] });
      throw Error(`unexpected GitHub read: ${JSON.stringify(args)}`);
    });
    const out = publishRedTeamCheckFromLive({ repo, pr, headSha: head, appId: FIXTURE_CHECK_APP, gh,
      env: { ...f.env, WE_RED_TEAM_CHECK_LOCK_DIR: join(policy.root, 'check-locks') },
      readLive: () => ({ headRefOid: head, labels: [] }), readComments: () => f.comments,
      readStandingRuling: () => null, holdFn: () => null });
    expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/not demonstrably newer/) });
    expect(post).not.toHaveBeenCalled();
  });
  it('RI1: ruled rerun survives restart and never repeats', () => {
    const f = witness(), dir = mkdtempSync(join(policy.root, 'ruled-restart-'));
    const env = { ...f.env, WE_SHARED_RUNS_DIR: join(dir, 'runs'),
      WE_RED_TEAM_CHECK_LOCK_DIR: join(dir, 'check-locks'), WE_RED_TEAM_GATE_SOURCE: 'both' };
    const key = { repo, pr, head, env }, readStatus = () => readRedTeamStatus(key);
    const statusOptions = { env, host: 'fixture-host', namespace: null, readPidStart: () => 'fixture-start' };
    const statusFile = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
    const now = Date.parse('2026-12-02T18:00:00Z');
    const start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('fixture-start');
    const namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue(null);
    try {
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, statusOptions);
      // The predecessor's sealed result is the admission witness; the real writer owns the retry marker.
      writeJsonAtomic(statusFile, { ...readStatus(), ...f.status });
      expect(plan(f, { env, readStatus, now })).toMatchObject({ action: 'dispatch', ruledRerun: f.id });
      const dispatch = vi.fn(args => {
        expect(args).toMatchObject({ expectedHead: head, redTeamMode: 'fresh', ruledRerun: f.id });
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', retryCount: 1 }, statusOptions);
        expect(existsSync(`${statusFile}.retry-1`)).toBe(true);
        expect(readStatus().retryCount).toBe(1);
        throw Error('crash after retry admission');
      });
      const o = runFixture({ env, readStatus, now: () => now, dispatch,
        rawPrs: [{ number: pr, headRefOid: head, labels: [], reviews: [], comments: f.comments }],
        readCheckFact: () => f.checkFact });
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
        why: 'dispatch failed; start unknown: crash after retry admission' });
      expect(dispatch).toHaveBeenCalledOnce();

      const restarted = { ...o, now: () => now + 31 * 60_000, lastDispatch: new Map(),
        capacity: { lanes: 1, budget: { left: 1 } }, dispatch: vi.fn() };
      expect(plan(f, { env, readStatus, now: restarted.now(), lastDispatch: restarted.lastDispatch }).action).toBe('skip');
      expect(runRedTeamOnSkip(restarted).dispatched).toEqual([]);
      expect(restarted.dispatch).not.toHaveBeenCalled();

      // A completed rerun can still fail publication. Neither PR's remote hold may be cleared by that refusal.
      recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'ran' }, statusOptions);
      expect(readStatus()).toMatchObject({ status: 'finished', retryCount: 1 });
      const comments = [{ author: f.comments[0].author, createdAt: new Date(now - 20_000).toISOString(),
        body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'fixture', recheckStatus: 'ok',
          foldedVerdict: 'accept', findings: [] }) }];
      const holds = [{ context: `red-team/publication #${pr}`, state: 'failure' },
        { context: `red-team/publication #${pr + 1}`, state: 'failure' }];
      const before = structuredClone(holds), post = vi.fn((args, options) => {
        if (args[1] === `repos/${repo}/statuses/${head}`) {
          const body = JSON.parse(options.input);
          const index = holds.findIndex(hold => hold.context === body.context);
          if (index >= 0) holds[index] = body;
          else holds.push(body);
        }
        return '{}';
      });
      const gh = vi.fn((args, options) => {
        if (args.includes('POST')) return post(args, options);
        if (args[1] === `repos/${repo}/commits/${head}/check-runs?check_name=red-team&filter=all&per_page=100`)
          return JSON.stringify({ total_count: 1, check_runs: [{ id: 11, name: 'red-team', head_sha: head,
            external_id: `${repo}#${pr}`, app: { id: 123 }, status: 'completed', conclusion: 'failure',
            completed_at: new Date(now).toISOString() }] });
        if (/\/status\?/.test(args[1])) return JSON.stringify({ total_count: holds.length, statuses: holds });
        if (/\/statuses\?/.test(args[1])) return JSON.stringify(holds);
        throw Error(`unexpected GitHub read: ${JSON.stringify(args)}`);
      });
      const publishCheck = vi.fn(args => publishRedTeamCheckFromLive({ ...args, appId: FIXTURE_CHECK_APP, env, gh,
        readLive: () => ({ headRefOid: head, labels: [] }), readComments: () => comments,
        readStandingRuling: () => null, holdFn: () => null }));
      const completed = { ...restarted, rawPrs: [{ ...o.rawPrs[0], comments }], publishCheck,
        readCheckFact: () => ({ ok: false, reason: 'no red-team check run on head' }) };
      expect(runRedTeamOnSkip(completed).rows[0]).toMatchObject({ action: 'publish-result',
        settleError: expect.stringMatching(/not demonstrably newer/) });
      expect(publishCheck).toHaveBeenCalledOnce();
      expect(publishCheck.mock.results[0].value).toMatchObject({ ok: false });
      expect(post).not.toHaveBeenCalled();
      expect(holds).toEqual(before);
      expect(runRedTeamOnSkip({ ...completed, lastDispatch: new Map(), readCheckFact: () => f.checkFact }).dispatched).toEqual([]);
      expect(restarted.dispatch).not.toHaveBeenCalled();
      expect(readStatus().retryCount).toBe(1);
    } finally {
      start.mockRestore(); namespace.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it.each([
    ['result', 0], ['ruling', 2],
  ])('RR2-NaN: an unreadable %s time does not dispatch', (_name, index) => {
    const f = witness();
    f.comments[index].createdAt = 'unreadable';
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f)).toMatchObject({ action: 'skip', why: 'red-team check run failed (failure)' });
  });
  it('RR6-PR: an operator-card ruling bound to another PR does not dispatch', () => {
    const f = witness();
    f.comments[2].body = f.comments[2].body.replace(
      redTeamGateMarker(pr, head, 'operator-card', f.id),
      redTeamGateMarker(pr + 1, head, 'operator-card', f.id));
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f)).toMatchObject({ action: 'skip', why: 'red-team check run failed (failure)' });
  });
  it.each([
    ['red-team:pending', ['red-team:clear', 'red-team:pending']],
    ['red-team:blocked', ['red-team:clear', 'red-team:blocked']],
    ['absent red-team:clear', []],
  ])('RR8: with %s labels alone never authorise a ruled rerun: no ruling, no dispatch', (_name, labels) => {
    // The lane gates the release on the human ruling record, not on status labels (a failed round normally carries
    // red-team:blocked). So the refusal is pinned on the ruling: labels without it never dispatch.
    const f = witness();
    const noRuling = f.comments.filter((_c, i) => i !== 2);
    const row = plan(f, { rawPrs: [{ number: pr, headRefOid: head, comments: noRuling, labels }] });
    expect(row.action).toBe('skip');
    expect(row.ruledRerun).toBeUndefined();
  });
  it('a human not-real ruling sanctions the same single fresh run', () => {
    const f = witness();
    f.comments[2] = f.gate('operator-not-real', '- 1 finding(s) left advisory (#1).');
    expect(ruledRuns.ruledRedTeamRerun?.(f)).toBe(true);
    expect(plan(f)).toMatchObject({ action: 'dispatch', mode: 'fresh', ruledRerun: f.id });
  });
  it.each(['confirmed', 'confirmedByRecheck', 'sealed scrub fallback'])('stored security cannot be masked by a posted finding without its flag: %s', confirmation => {
    const f = witness();
    const stored = { category: 'edge-case', file: 'scripts/example.mjs', line: 3,
      summary: 'released break', impactIfUnfixed: 'broken', [confirmation === 'confirmed' ? 'confirmed' : 'confirmedByRecheck']: true };
    if (confirmation !== 'sealed scrub fallback') {
      delete f.status.sealedBreaks;
      f.status.result = { status: 'ran', comment: 'posted', foldedVerdict: 'changes', confirmedMissCount: 1, findings: [stored] };
    }
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(true);
    stored.securityReachableToday = true;
    if (confirmation === 'sealed scrub fallback') {
      f.status.sealedPosted = f.status.sealedBreaks;
      f.status.sealedBreaks = sealedBreakKeys([stored]);
    }
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  const extraFinding = { summary: 'extra finding', file: 'scripts/other.mjs', line: 9,
    category: 'edge-case', impactIfUnfixed: 'broken' };
  function witnessWith(signal) {
    const f = witness(), oldId = f.id;
    const finding = { summary: 'released break', file: 'scripts/example.mjs', line: 3,
      category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true, ...signal };
    const result = { ...f.comments[0], body: renderRedTeamComment({ pr, rev: head,
      findings: [finding], recheckStatus: 'ok', foldedVerdict: 'changes' }) };
    f.id = liveResultGateState([result], pr, head).resultId;
    f.comments = [result, ...f.comments.slice(1).map(c => ({ ...c, body: c.body.replaceAll(oldId, f.id) }))];
    f.status.sealedBreaks = sealedBreakKeys([finding]);
    return f;
  }
  it('T-SCAN: no ad-hoc security test outside isSecurityFinding', async () => {
    const root = scanRoot(fileURLToPath(new NodeURL('../../../', import.meta.url)));
    const files = scopedScanFiles(SECURITY_SCAN_FILES);
    const sourceFs = await vi.importActual('node:fs');
    // Snapshot only the declared source inputs into the temporary fixture, never host state.
    const fixtureRoot = join(policy.root, 'security-source');
    for (const file of files) {
      const destination = join(fixtureRoot, file);
      mkdirSync(join(destination, '..'), { recursive: true });
      writeFileSync(destination, sourceFs.readFileSync(join(root, file), 'utf8'));
    }
    expect(scanSecurityTests({ root: fixtureRoot, files })).toEqual([]);
  });
  it.each([
    "const unsafe = f['securityReachableToday'];",
    'const unsafe = f.securityReachableToday\n === true;',
    "function helper(f) { return f.category === 'security'; }",
    "const unsafe = f.category === 'cybersecurity';",
    "const unsafe = /security/i.test(f.category);",
    'const securityFinding = () => false;',
    "const unsafe = f.reportedSecurityClass;",
  ])('T-SCAN tripwire detects decision mentions: %s', text => {
    const file = SECURITY_SCAN_FILES[2], root = join(policy.root, 'tripwire');
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(join(root, file), text);
    expect(scanSecurityTests({ root, files: [file] })).toEqual(expect.arrayContaining([expect.stringContaining('ad-hoc security test')]));
  });
  it('T-SCAN refuses missing and unreadable sources', () => {
    const root = join(policy.root, 'missing');
    expect(() => scanSecurityTests({ root, files: SECURITY_SCAN_FILES })).toThrow();
    expect(() => scanSecurityTests({ root, files: SECURITY_SCAN_FILES, read: () => { throw Error('unreadable'); } })).toThrow('unreadable');
  });
  it('P9a at the planner: a released category-security break refuses', () => {
    const f = witnessWith({ category: 'security', findingClass: 'correctness-in-normal-use', classBasis: 'normal use' });
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('P9c at the planner: a released attacker-same-user break refuses', () => {
    const f = witnessWith({ category: 'edge-case', findingClass: 'attacker-same-user', classBasis: 'same user' });
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('P9 posted: an unconfirmed category-security finding in the posted comment refuses', () => {
    const f = witness({ extra: [{ ...extraFinding, category: 'security', confirmedByRecheck: false }] });
    expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
  });
  it.each(['sealedBreaks', 'sealedPosted'])('P9 seal keys: a %s key whose category is security refuses', field => {
    const f = witness();
    const key = JSON.parse(f.status.sealedBreaks[0]);
    expect(key).toHaveLength(10);
    key[0] = 'security'; key[6] = 'correctness-in-normal-use'; key[9] = false;
    f.status[field] = [JSON.stringify(key)];
    expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
  });
  it('P9 status findings: a projected status finding with only category security refuses', () => {
    const f = witness();
    f.status.result = { status: 'ran', findings: [{ summary: 'projected finding', file: 'scripts/other.mjs',
      line: 9, category: 'security', confirmed: false }] };
    expect(ruledRuns.statusSecurityFinding(f.status)).toBe(true);
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
  });
  describe('isSecurityFinding truth table', () => {
    const securityClasses = ['security-reachable-today', 'attacker-same-user'];
    it('exports exactly the two refusal classes', () => {
      expect(ruledRuns.SECURITY_FINDING_CLASSES).toEqual(securityClasses);
    });
    describe.each([
      ['category', value => ({ category: value })],
      ['findingClass', value => ({ findingClass: value })],
      ['alsoClasses scalar', value => ({ alsoClasses: value })],
      ['alsoClasses array entry', value => ({ alsoClasses: ['correctness-in-normal-use', value] })],
    ])('F5 %s', (_field, findingWith) => {
      it('allows non-security classification text below the clipping boundary (599 characters)', () => {
        expect(ruledRuns.isSecurityFinding(findingWith('x'.repeat(599)))).toBe(false);
      });
      it.each([600, 601])('F5 refuses every classification field at the clipping boundary (%i characters)', length => {
        expect(ruledRuns.isSecurityFinding(findingWith('x'.repeat(length)))).toBe(true);
      });
      it('refuses a security suffix beyond the clip and the remaining clipped classification', () => {
        const value = `${'x'.repeat(600)}security-reachable-today`;
        expect(ruledRuns.isSecurityFinding(findingWith(value))).toBe(true);
        expect(ruledRuns.isSecurityFinding(findingWith(value.slice(0, 600)))).toBe(true);
      });
    });
    it.each([
      { securityReachableToday: true }, { securityReachableToday: 'true' },
      { securityReachableToday: 0 }, { securityReachableToday: '' },
      ...securityClasses.map(findingClass => ({ findingClass })),
      { findingClass: ' Attacker-Same-User ' },
      ...securityClasses.flatMap(cls => [
        { alsoClasses: [cls] }, { findingClass: 'invalid', alsoClasses: [cls] },
      ]),
      { alsoClasses: 'attacker-same-user' }, { alsoClasses: [' SECURITY-REACHABLE-TODAY '] },
      ...['attacker-same-user', '', false, null, undefined, 0, 'invalid'].map(reportedSecurityClass => ({ reportedSecurityClass })),
      ...['security', 'Security', ' security ', 'security hole', 'security_issue', 'cybersecurity',
        '[withheld: failed the secret scrub]'].map(category => ({ category })),
      null, 'x', undefined, 42,
      { get category() { throw Error('unreadable category'); } },
    ])('refuses security or unreadable evidence (%#)', finding => {
      expect(ruledRuns.isSecurityFinding(finding)).toBe(true);
    });
    it.each([
      { category: 'edge-case', findingClass: 'correctness-in-normal-use' },
      { category: 'failing-input' }, { securityReachableToday: false },
      { securityReachableToday: null }, { securityReachableToday: undefined }, {},
    ])('allows readable non-security evidence (%j)', finding => {
      expect(ruledRuns.isSecurityFinding(finding)).toBe(false);
    });
    it.each([
      { category: ['security'] }, { category: ['edge-case'] }, { category: [] },
      { category: { name: 'security' } }, { category: {} }, { category: 7 }, { category: 0 }, { category: false },
      { findingClass: ['attacker-same-user'] }, { findingClass: {} }, { findingClass: 1 },
      { alsoClasses: [['attacker-same-user']] }, { alsoClasses: [{ x: 'attacker-same-user' }] },
      { alsoClasses: ['correctness-in-normal-use', 3] }, { alsoClasses: { x: 'attacker-same-user' } }, { alsoClasses: 5 },
    ])('refuses present non-string category or class evidence (%j)', finding => {
      expect(ruledRuns.isSecurityFinding(finding)).toBe(true);
    });
    it.each([
      ['security'], [], [{ category: 'security' }], new Date(0), new Map(), new String('security'),
    ].map(finding => [finding]))('refuses a finding that is not a plain object (%#)', finding => {
      expect(ruledRuns.isSecurityFinding(finding)).toBe(true);
    });
    it.each([
      ['stateful category getter', () => {
        const read = vi.fn().mockReturnValueOnce('edge-case').mockReturnValueOnce('edge-case')
          .mockReturnValueOnce('edge-case').mockReturnValue('security');
        return { finding: { get category() { return read(); } }, read };
      }],
      ['plain category getter', () => {
        const read = vi.fn(() => 'edge-case');
        return { finding: { get category() { return read(); } }, read };
      }],
      ['plain findingClass getter', () => {
        const read = vi.fn(() => 'live-reproduced');
        return { finding: { get findingClass() { return read(); } }, read };
      }],
      ['setter-only flag', () => {
        const read = vi.fn();
        return { finding: { set securityReachableToday(value) { read(value); } }, read };
      }],
      ['alsoClasses entry getter', () => {
        const read = vi.fn(() => 'attacker-same-user'), alsoClasses = ['live-reproduced'];
        Object.defineProperty(alsoClasses, '1', { get: read, enumerable: true });
        return { finding: { alsoClasses }, read };
      }],
      ['finding Proxy', () => ({ finding: new Proxy({ category: 'edge-case' }, {}) })],
      ['nested Proxy', () => ({ finding: { alsoClasses: new Proxy(['live-reproduced'], {}) } })],
      ['inherited category', () => ({ finding: Object.create({ category: 'security' }) })],
    ])('refuses accessor, Proxy and inherited evidence without trusting a later read (%s)', (_name, build) => {
      const { finding, read } = build();
      expect(ruledRuns.isSecurityFinding(finding)).toBe(true);
      if (read) expect(read).not.toHaveBeenCalled();
    });
    const keyVerdict = finding => {
      const key = JSON.parse(sealedBreakKeys([{ ...finding, confirmedByRecheck: true }])[0]);
      expect(key).toHaveLength(10);
      return ruledRuns.isSecurityFinding({ category: key[0], findingClass: key[6], alsoClasses: key[8], securityReachableToday: key[9] });
    };
    it('G-X9 scrub at the predicate and the seal path: a category the gate scrubs refuses on both', () => {
      const token = 'ghp_' + 'a'.repeat(36), finding = { category: token };
      const key = JSON.parse(sealedBreakKeys([{ ...finding, confirmedByRecheck: true }])[0]);
      expect(key[0]).toBe('[withheld: failed the secret scrub]');
      const row = ruledRuns.isSecurityFinding(finding), sealed = keyVerdict(finding);
      expect(row).toBe(true); expect(sealed).toBe(true); expect(row).toBe(sealed);
      const f = witnessWith(finding);
      expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
    });
    const writerFinding = { summary: 'released break', file: 'scripts/operations/review-job.mjs', line: 1390,
      category: 'edge-case', impactIfUnfixed: 'broken', failure_scenario: 'A concrete failure.',
      findingClass: 'correctness-in-normal-use', classBasis: 'normal use', alsoClasses: ['live-reproduced'],
      recheckOutcome: 'confirmed', filesRead: ['scripts/example.mjs', 'scripts/other.mjs'],
      confirmedByRecheck: true, recheckReason: null };
    const token = 'ghp_' + 'a'.repeat(36);
    it.each([
      [{ category: token }, true, true],
      [{ category: 'edge-case' }, false, false],
      [{ category: 'edge-case', findingClass: 'correctness-in-normal-use', alsoClasses: ['live-reproduced'] }, false, false],
      [{ category: '(security)' }, true, true], [{ category: 'sec urity' }, false, false],
      [{ category: null }, false, false], [{}, false, false],
      [{ findingClass: 'attacker-same-user' }, true, true],
      [{ findingClass: 'correctness-in-normal-use', alsoClasses: ['attacker-same-user'] }, true, true],
      [{ findingClass: 'invalid', alsoClasses: ['attacker-same-user'] }, true, true],
      [{ securityReachableToday: true }, true, true], [{ category: 'failing-input' }, false, false],
      [{ category: 'edge-case', summary: token }, false, false], [{ category: 'edge-case (rare)' }, false, false],
      // F5: a 600+ char category may have lost a security word to the stored-text clip, so it fails closed on both paths.
      [{ category: 'x'.repeat(700) }, true, true], [writerFinding, false, false],
      [{ category: ['edge-case'] }, true, false], [{ category: 'x'.repeat(600) + 'security' }, true, true],
    ])('parity: the stored-finding predicate refuses everything the seal-key check refuses (%#)', (finding, expectedRow, expectedKey) => {
      const row = ruledRuns.isSecurityFinding(finding), key = keyVerdict(finding);
      expect(row).toBe(expectedRow); expect(key).toBe(expectedKey);
      expect(key && !row).toBe(false);
    });
    it.each([
      { category: null }, { category: undefined }, { findingClass: null }, { findingClass: undefined },
      { alsoClasses: null }, { alsoClasses: undefined }, { alsoClasses: [] }, { alsoClasses: [null, undefined] },
      { category: 'edge-case', findingClass: 'correctness-in-normal-use', alsoClasses: ['live-reproduced'] },
      { alsoClasses: 'correctness-in-normal-use' }, Object.create(null), JSON.parse('{"category":"edge-case"}'),
      Object.freeze({ category: 'edge-case', alsoClasses: Object.freeze(['live-reproduced']) }),
    ])('allows absent or string non-security fields (%j)', finding => {
      expect(ruledRuns.isSecurityFinding(finding)).toBe(false);
    });
    it.each([
      [{ summary: 's', category: ['security'], confirmed: false }], [['security']],
    ].map(list => [list]))('G-X7 stored findings: a non-string category or an array finding in storedFindings refuses (%#)', list => {
      expect(ruledRuns.statusSecurityFinding({ storedFindings: list })).toBe(true);
      const f = witness();
      f.status.storedFindings = list;
      expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    });
    it('G-X8 control: a released confirmed break with a non-string category refuses on the seal path', () => {
      const f = witnessWith({ category: ['security'] });
      expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
    });
    const nestedFinding = levels => {
      let finding = { category: 'edge-case' };
      for (let i = 0; i < levels; i++) finding = { category: 'edge-case', nested: finding };
      return finding;
    };
    it.each([
      ['own filter on alsoClasses', () => ({ category: 'edge-case', findingClass: 'correctness-in-normal-use',
        alsoClasses: Object.assign(['live-reproduced'], { filter: () => ['attacker-same-user'] }) })],
      ...['summary', 'file', 'impactIfUnfixed', 'failure_scenario'].map(field => [
        `throwing ${field} getter`, () => Object.defineProperty({ category: 'edge-case' }, field,
          { enumerable: true, get() { throw Error('unreadable field'); } }),
      ]),
      ['own toString', () => ({ category: 'edge-case', summary: { toString() { return 'security'; } } })],
      ['symbol key', () => ({ category: 'edge-case', [Symbol('category')]: 'security' })],
      ['non-enumerable field', () => Object.defineProperty({}, 'category', { value: 'edge-case' })],
      ['finding Proxy', () => new Proxy({ category: 'edge-case' }, {})],
      ['nested Proxy', () => ({ category: 'edge-case', filesRead: new Proxy(['a.mjs'], {}) })],
      ['class instance', () => new (class Finding { constructor() { this.category = 'edge-case'; } })()],
      ['nested Date', () => ({ category: 'edge-case', at: new Date(0) })],
      ['17 nested levels', () => nestedFinding(17)],
      ['oversized string', () => ({ category: 'edge-case', summary: 'x'.repeat(1000001) })],
      ['oversized dense array', () => ({ category: 'edge-case', filesRead: Array(100001).fill('a') })],
      ['oversized sparse array', () => ({ category: 'edge-case', alsoClasses: Array(1000000000) })],
      ['array hole', () => ({ alsoClasses: [, 'live-reproduced'] })],
      ['NaN', () => ({ category: 'edge-case', line: NaN })],
      ['Infinity', () => ({ category: 'edge-case', line: Infinity })],
      ['function', () => ({ category: 'edge-case', fn: () => 1 })],
      ['bigint', () => ({ category: 'edge-case', n: 1n })],
      ['node budget', () => ({ category: 'edge-case', filesRead: Array.from({ length: 3 }, () => Array(70000).fill('a')) })],
    ])('closed gate: refuses any finding that is not deep plain JSON data (%s)', (name, build) => {
      // Fail at the first over-limit length before an unfixed reader can spread a billion entries.
      if (name === 'oversized sparse array') expect(ruledRuns.isSecurityFinding({ alsoClasses: Array(100001) })).toBe(true);
      const finding = build();
      if (name === 'own filter on alsoClasses') {
        expect(JSON.parse(sealedBreakKeys([{ ...finding, confirmedByRecheck: true }])[0])[8]).toEqual(['attacker-same-user']);
      }
      expect(ruledRuns.isSecurityFinding(finding)).toBe(true);
    }, 1000);
    it.each([
      ['seat row', () => writerFinding],
      ['unclassified merge', () => ({ ...writerFinding, findingClass: undefined, classBasis: null, alsoClasses: undefined,
        recheckOutcome: 'not confirmed', confirmedByRecheck: false, filesRead: [] })],
      ['nullable location', () => ({ ...writerFinding, file: null, line: null, failure_scenario: null })],
      ['JSON round trip', () => JSON.parse(JSON.stringify(writerFinding))],
      ['status projection', () => ({ summary: 'released break', file: 'scripts/example.mjs', line: 3, category: 'edge-case', confirmed: true })],
      ['parsed comment', () => ({ recheckOutcome: 'unverifiable', index: 1, confirmed: false, category: 'failing-input',
        impact: null, file: null, line: null, summary: 'released break', scenario: null, recheck: null,
        findingClass: 'live-reproduced', classBasis: 'seen', alsoClasses: ['correctness-in-normal-use'] })],
      ['seal-key fields', () => ({ category: 'edge-case', findingClass: null, alsoClasses: [], securityReachableToday: false })],
      ['frozen seat row', () => Object.freeze({ ...writerFinding, filesRead: Object.freeze([...writerFinding.filesRead]) })],
      ['15 nested levels', () => nestedFinding(15)],
    ])('closed gate: legit rows as the writers produce them are still admitted (%s)', (_name, build) => {
      expect(ruledRuns.isSecurityFinding(build())).toBe(false);
    });
    const clean = { summary: 'non-security finding', confirmedByRecheck: false };
    const completed = findings => ({ status: 'ok', findings });
    const hiddenSecurityList = () => Object.assign([clean, { summary: 's', category: 'security', confirmedByRecheck: false }],
      { some: () => false });
    it.each([
      ['storedFindings own some', () => ruledRuns.statusSecurityFinding({ storedFindings: hiddenSecurityList() })],
      ['result.findings own some', () => ruledRuns.statusSecurityFinding({ result: { status: 'ran', findings: hiddenSecurityList() } })],
      ['seat findings own some', () => ruledRuns.storedRedTeamSecurity({}, [completed(hiddenSecurityList())])],
      ['rows own filter', () => ruledRuns.storedRedTeamSecurity({}, Object.assign([completed([{ category: 'security' }])],
        { filter: () => [completed([clean])] }))],
      ['seal breaks own iterator', () => {
        const f = witness(), sealed = sealedFromStatus(f.status, f.head);
        sealed.breaks = Object.assign([...sealed.breaks], { [Symbol.iterator]: function* () {} });
        return ruledRuns.releasedRuledRedTeamResult({ ...f, sealed }) === null;
      }],
      ['oversized sparse storedFindings', () => {
        expect(ruledRuns.statusSecurityFinding({ storedFindings: Array(100001) })).toBe(true);
        return ruledRuns.statusSecurityFinding({ storedFindings: Array(1000000000) });
      }],
      ['storedFindings hole', () => ruledRuns.statusSecurityFinding({ storedFindings: [clean, , clean] })],
      ['ruled rerun own some', () => {
        const f = witness();
        f.status.storedFindings = hiddenSecurityList();
        return !ruledRuns.ruledRedTeamRerun(f);
      }],
    ])('closed gate on containers: a findings list, rows array or seal that is not plain data refuses (%s)', (_name, check) => {
      expect(check()).toBe(true);
    }, 1000);
    it.each([
      ['storedFindings', () => ruledRuns.statusSecurityFinding({ storedFindings: [clean, clean] })],
      ['empty status', () => ruledRuns.statusSecurityFinding({})],
      ['absent status', () => ruledRuns.statusSecurityFinding(undefined)],
      ['completed clean row', () => ruledRuns.storedRedTeamSecurity(witness().status, [completed([clean])])],
    ])('closed gate on containers: plain containers are still read (%s)', (_name, check) => {
      expect(check()).toBe(false);
    });
    it('refuses a null sealed finding before inspecting its confirmed flag', () => {
      const f = witness();
      expect(ruledRuns.releasedRuledRedTeamResult({ ...f,
        sealed: { ...sealedFromStatus(f.status, f.head), findings: [null] } })).toBeNull();
    });
  });
  it('T6 P6: the planner refuses unconfirmed security retained behind a seal on an object result', () => {
    const f = witness();
    f.status.result = { status: 'ran', comment: 'posted', foldedVerdict: 'changes', confirmedMissCount: 1, findings: [
      { summary: 'released break', file: 'scripts/example.mjs', line: 3,
        category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true },
      { ...extraFinding, confirmedByRecheck: false, securityReachableToday: true },
    ] };
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('T7 P8: a posted security also-class without its main Class line refuses', () => {
    const f = witness({ extra: [{ ...extraFinding, findingClass: 'correctness-in-normal-use',
      alsoClasses: ['security-reachable-today'], classBasis: 'reachable on this head' }] });
    const result = { ...f.comments[0], body: f.comments[0].body.replace(/^   - Class: .*\n/gm, '') };
    const parsed = parseRedTeamComment(result.body);
    expect(parsed.findings[1].findingClass).toBeUndefined();
    expect(parsed.findings[1].alsoClasses).toEqual(['security-reachable-today']);
    // Bind the rulings to the body after the main class was removed.
    const id = liveResultGateState([result], pr, head).resultId;
    f.comments = [result, ...f.comments.slice(1).map(comment => ({ ...comment, body: comment.body.replaceAll(f.id, id) }))];
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
  });
  it.each(['security field', 'malformed key'])('T8 seal posted keys refuse: %s', shape => {
    const f = witness();
    const key = JSON.parse(f.status.sealedBreaks[0]);
    key[9] = true;
    f.status.sealedPosted = [shape === 'security field' ? JSON.stringify(key) : '[]'];
    expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
  });
  describe('T9 stored security predicate truth table', () => {
    const clean = { summary: 'non-security finding', confirmedByRecheck: false };
    const completed = findings => ({ status: 'ok', findings });
    const signals = [
      ['flag with files read', { securityReachableToday: true, filesRead: ['scripts/other.mjs'] }],
      ['flag without files read', { securityReachableToday: true }],
      ['security class', { findingClass: 'security-reachable-today' }],
      ['retained security class', { findingClass: 'correctness-in-normal-use', alsoClasses: ['security-reachable-today'] }],
      ['also-class only', { alsoClasses: ['security-reachable-today'] }],
    ];
    it.each([
      ['rows not an array', {}],
      ['missing rows', undefined],
      ['no rows', []],
      ['only ruled rows', [{ ...completed([]), ruledResult: { id: 'prior' } }]],
      ['a non-completed row', [{ status: 'failed', findings: [] }]],
      ['a failed seat', [{ status: 'ok', seatStatus: 'failed', findings: [] }]],
      ['missing findings', [{ status: 'ok' }]],
      ['findings not an array', [completed({})]],
      ['null finding', [completed([null])]],
      ['primitive finding', [completed(['unreadable'])]],
    ])('fails closed on %s', (_name, rows) => {
      expect(ruledRuns.storedRedTeamSecurity({}, rows)).toBe(true);
    });
    it.each(signals)('refuses every unconfirmed stored security signal: %s', (_name, signal) => {
      const findings = [{ ...clean, ...signal }];
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([clean]), completed(findings)])).toBe(true);
      expect(ruledRuns.statusSecurityFinding({ result: { findings } })).toBe(true);
      expect(ruledRuns.statusSecurityFinding({ storedFindings: findings })).toBe(true);
    });
    it.each(signals)('rejects security in a failed row alongside a clean completed row: %s', (_name, signal) => {
      const findings = [{ ...clean, ...signal }];
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([clean]), { status: 'failed', findings }])).toBe(true);
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([clean]), { status: 'ok', seatStatus: 'failed', findings }])).toBe(true);
    });
    it.each([
      ['missing findings', { status: 'failed' }],
      ['findings not an array', { status: 'failed', findings: {} }],
      ['null finding', { status: 'failed', findings: [null] }],
      ['primitive finding', { status: 'failed', findings: ['unreadable'] }],
      ['unreadable row', null],
    ])('fails closed on %s alongside a clean completed row', (_name, row) => {
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([clean]), row])).toBe(true);
    });
    it('allows a clean failed row only with a completed non-ruled predecessor', () => {
      const failed = { status: 'failed', findings: [clean] };
      expect(ruledRuns.storedRedTeamSecurity({}, [failed])).toBe(true);
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([clean]), failed])).toBe(false);
    });
    it.each(['result.findings', 'storedFindings'])('fails closed on malformed %s', field => {
      for (const findings of [null, {}, 'unreadable', [null], [42]]) {
        const status = field === 'result.findings' ? { result: { findings } } : { storedFindings: findings };
        expect(ruledRuns.statusSecurityFinding(status)).toBe(true);
        expect(ruledRuns.storedRedTeamSecurity(status, [completed([clean])])).toBe(true);
      }
    });
    it('fails closed when a status or row cannot be read', () => {
      const status = { get result() { throw Error('status unreadable'); } };
      expect(ruledRuns.statusSecurityFinding(status)).toBe(true);
      expect(ruledRuns.storedRedTeamSecurity(status, [completed([])])).toBe(true);
      expect(ruledRuns.storedRedTeamSecurity({}, [{ get status() { throw Error('row unreadable'); } }])).toBe(true);
    });
    it('allows clean completed non-ruled evidence and unconfirmed non-security findings', () => {
      const status = { result: { findings: [clean] }, storedFindings: [] };
      expect(ruledRuns.statusSecurityFinding(status)).toBe(false);
      expect(ruledRuns.statusSecurityFinding({ result: 'ran' })).toBe(false);
      expect(ruledRuns.storedRedTeamSecurity(status, [completed([clean])])).toBe(false);
      expect(ruledRuns.storedRedTeamSecurity({}, [completed([])])).toBe(false);
    });
  });
  it.each([
    ['security flag, not confirmed', { securityReachableToday: true, filesRead: ['scripts/other.mjs'] }],
    ['security flag, unverifiable', { securityReachableToday: true }],
    ['selected security class', { findingClass: 'security-reachable-today', classBasis: 'reachable on this head' }],
    ['retained security class', { findingClass: 'correctness-in-normal-use', alsoClasses: ['security-reachable-today'] }],
  ])('condition (5): unconfirmed security on the posted result refuses: %s', (_name, security) => {
    const f = witness({ extra: [{ ...extraFinding, ...security }] });
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(ruledRuns.releasedRuledRedTeamResult({ ...f, sealed: sealedFromStatus(f.status, f.head) })).toBeNull();
    expect(plan(f).action).toBe('skip');
  });
  it('condition (5): unconfirmed security in the stored result refuses', () => {
    const f = witness();
    delete f.status.sealedBreaks;
    f.status.result = { status: 'ran', comment: 'posted', foldedVerdict: 'changes', confirmedMissCount: 1, findings: [
      { summary: 'released break', file: 'scripts/example.mjs', line: 3,
        category: 'edge-case', impactIfUnfixed: 'broken', confirmed: true },
      { ...extraFinding, confirmed: false },
    ] };
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(true);
    f.status.result.findings[1].securityReachableToday = true;
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('condition (5): a confirmed security finding refuses from the posted result alone', () => {
    const f = witness({ security: true });
    f.status.sealedBreaks = witness().status.sealedBreaks;
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('condition (5): an unconfirmed non-security finding still allows the run', () => {
    const f = witness({ extra: [{ ...extraFinding, filesRead: ['scripts/other.mjs'] }] });
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(true);
    expect(plan(f)).toMatchObject({ action: 'dispatch', mode: 'fresh', ruledRerun: f.id });
  });
  it.each([
    ['spent marker', f => { f.status.retryCount = 1; }],
    ['partial release', f => { Object.assign(f, witness({ two: true })); }],
    ['operator block', f => { f.comments.push(f.gate('operator-block', '- 1 confirmed break(s) sent back to the fixer (#1).')); }],
    ['security', f => { Object.assign(f, witness({ security: true })); }],
    ['non-human', f => { f.comments[2].author = { login: 'web-everything', id: 332649731, type: 'Bot' }; }],
    ['wrong result', f => { f.comments[2].body = f.comments[2].body.replace(f.id, 'b'.repeat(16)); }],
    ['early ruling', f => { f.comments.unshift(f.comments.pop()); }],
    ['early timestamp', f => { f.comments[2].createdAt = '2026-12-02T15:00:00Z'; }],
    ['standing ruling unread', f => { f.standingRuling = undefined; }],
    ['automatic card', f => { f.comments.pop(); }],
    ['check success', f => { f.checkFact = { ok: true }; }],
    ['check running', f => { f.checkFact.reason = 'red-team check run in progress or incomplete'; }],
    ['check unreadable', f => { f.checkFact = null; }],
    ['head moved', f => { f.head = 'b'.repeat(40); }],
    ['no findings', f => { f.comments[0].body = renderRedTeamComment({ pr, rev: head, findings: [], recheckStatus: 'ok', foldedVerdict: 'accept' }); }],
    ['failed without seal', f => { f.status.result = 'failed'; delete f.status.sealedBreaks; }],
    ['ran without seal', f => { delete f.status.sealedBreaks; }],
    ['unreadable seal', f => { f.status.sealedBreaks = { unreadable: true }; }],
    ['resumed', f => { f.status.result = 'resumed'; }],
  ])('no sanction: %s', (_name, change) => {
    const f = witness(); change(f);
    expect(ruledRuns.ruledRedTeamRerun?.(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('once per head, no loop after another result is ruled; a new head has its own allowance', () => {
    const f = witness(); f.status.retryCount = 1;
    f.comments[0].body = f.comments[0].body.replace('released break', 'different break');
    const next = liveResultGateState([f.comments[0]], pr, head).resultId;
    f.comments = f.comments.map(c => ({ ...c, body: c.body.replaceAll(f.id, next) }));
    expect(plan(f).action).toBe('skip');
    const fresh = witness();
    fresh.head = 'c'.repeat(40); fresh.status.head = fresh.head;
    fresh.comments = fresh.comments.map(c => ({ ...c, body: c.body.replaceAll(head, fresh.head) }));
    const freshId = liveResultGateState([fresh.comments[0]], pr, fresh.head).resultId;
    fresh.comments = fresh.comments.map(c => ({ ...c, body: c.body.replaceAll(fresh.id, freshId) }));
    expect(plan(fresh).action).toBe('dispatch');
  });
  it('daemon plan and in-job re-plan agree, and cooldown still applies', () => {
    const f = witness();
    const w = { repo, pr, head, rawWriter: { parsed: f.status }, newest: payload(), seats: [{ status: 'ok' }],
      markers: { retry: false, redispatch: null } };
    expect(planRedTeamRecovery(w, { comments: f.comments, checkFact: f.checkFact, now: 2_000_000, repo, standingRuling: null, releaseSetting: f.setting, operatorRulings: f.operatorRulings,
      env: {}, probe: {}, setting: { retryCooldownMin: 30 } })).toMatchObject({ mode: 'fresh', retry: true, ruledRerun: f.id });
    expect(decide({ rawPrs: [{ number: pr, headRefOid: head, comments: f.comments }], readStatus: () => f.status,
      readCheckFact: () => f.checkFact, lastDispatch: new Map([[`${repo}#${pr}@${head}`, 2_000_000]]) }).why).toBe('retry cooldown active');
  });
  it('a security miss stored beside the pass refuses the ruled rerun before the retry is spent', () => {
    const f = witness();
    const rows = [{ status: 'ok', findings: [] }, { findings: [{ summary: 'auth bypass', category: 'security' }] }];
    const w = { repo, pr, head, rawWriter: { parsed: f.status }, newest: payload(), seats: [rows[0]], headRows: rows,
      markers: { retry: false, redispatch: null } };
    expect(planRedTeamRecovery(w, { comments: f.comments, checkFact: f.checkFact, now: 2_000_000, standingRuling: null,
      releaseSetting: f.setting, operatorRulings: f.operatorRulings, env: {}, probe: {}, setting: { retryCooldownMin: 30 } }))
      .toMatchObject({ mode: 'skip', why: expect.stringContaining('a new commit ends this hold') });
    expect(plan(f, { readWitness: () => w })).toMatchObject({ action: 'skip', escalate: true,
      why: expect.stringContaining('ruled rerun refused') });
  });
  it('a ruled rerun is not planned where the stored evidence cannot be read', () => {
    const f = witness();
    expect(plan(f, { readWitness: () => null }).action).toBe('dispatch');
    expect(plan(f, { readWitness: () => { throw Error('unreadable'); } })).toMatchObject({ action: 'skip',
      why: expect.stringContaining('could not be read') });
  });
  const released = f => ruledRuns.releasedRuledRedTeamResult?.({ ...f, sealed: sealedFromStatus(f.status, f.head) });
  function standingGrantFixture(shape, { trusted = true } = {}) {
    const f = witness(), grantId = 'IC_standing_grant';
    const grantHead = shape === 'card-only' ? 'b'.repeat(40) : head;
    const at = '2026-12-02T16:30:00Z', rulingId = `${repo}#8141`;
    const ruling = { id: rulingId, author: OPERATOR_LOGINS[0], by: 1, maxPerPr: 3, repos: [repo] };
    f.comments.splice(2, 0, { id: grantId,
      author: { login: trusted ? 'web-everything' : 'untrusted-fixture', type: trusted ? 'Bot' : 'User', ...(trusted ? { id: 332649731 } : {}) }, createdAt: at,
      body: buildRoundExtensionComment({ repo, pr, by: 1, actor: OPERATOR_LOGINS[0], channel: 'standing-ruling',
        reason: 'one more round', at, standingRuling: rulingId, head: grantHead, episode: `${repo}#${pr}@${grantHead}:round-cap:1/1` }) });
    const readScope = args => standingRulingScope(args, {
      readRuling: () => ruling,
      cardOnly: ({ head: cited }) => {
        if (shape === 'card-only' && cited === grantHead) throw Error('card-only unreadable');
        return true;
      },
      unedited: () => {
        if (shape === 'edit-history') throw Error('edit history unreadable');
        return [grantId];
      },
    });
    f.standingRuling = readScope({ repo, pr: { number: pr, headRefOid: head, comments: f.comments } });
    return { f, readScope, grantId, grantHead };
  }
  it.each([
    ['failing edit-history read refuses', 'edit-history'],
    ['failing card-only read refuses', 'card-only'],
    ['verified grant refuses too', 'verified'],
  ])('%s', (_name, shape) => {
    const { f, readScope, grantId, grantHead } = standingGrantFixture(shape);
    expect(f.standingRuling).toMatchObject({ uneditedComments: shape === 'edit-history' ? [] : [grantId],
      cardOnlyHeads: { [grantHead]: shape !== 'card-only' } });
    expect(released(f)).toBeNull();
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f, { readStandingRuling: readScope }))
      .toMatchObject({ action: 'skip', why: 'red-team check run failed (failure)' });
  });
  it('untrusted citation is ignored', () => {
    const { f, readScope } = standingGrantFixture('edit-history', { trusted: false });
    expect(f.standingRuling).toBeNull();
    expect(released(f)).toMatchObject({ id: f.id });
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(true);
    expect(plan(f, { readStandingRuling: readScope })).toMatchObject({ action: 'dispatch', mode: 'fresh', ruledRerun: f.id });
  });
  it('failed standing-ruling verification cannot hide a pending automatic grant and sanction a rerun', () => {
    const f = witness();
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(true);
    const at = '2026-12-02T16:30:00Z', rulingId = `${repo}#8141`, grantId = 'IC_pending_grant';
    f.comments.splice(2, 0, { id: grantId, author: { login: 'web-everything', id: 332649731, type: 'Bot' }, createdAt: at,
      body: buildRoundExtensionComment({ repo, pr, by: 1, actor: OPERATOR_LOGINS[0], channel: 'standing-ruling',
        reason: 'one more round', at, standingRuling: rulingId, head, episode: `${repo}#${pr}@${head}:round-cap:1/1` }) });
    const input = { repo, pr: { number: pr, headRefOid: head, comments: f.comments } };
    const verification = { cardOnly: () => true, unedited: () => [grantId] };
    f.standingRuling = standingRulingScope(input, { ...verification, readRuling: () => ({
      id: rulingId, author: OPERATOR_LOGINS[0], by: 1, maxPerPr: 3, repos: [repo] }) });
    expect(f.standingRuling).toMatchObject({ id: rulingId, uneditedComments: [grantId] });
    expect(released(f)).toBeNull();
    expect(plan(f).action).toBe('skip');
    const log = vi.fn();
    f.standingRuling = standingRulingScope(input, { ...verification,
      readRuling: slug => readStandingRuling(slug, { readIssues: () => { throw Error('verification unavailable'); }, log }) });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('verification unavailable'));
    expect(f.standingRuling).toBeNull();
    expect(released(f)).toBeNull();
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f)).toMatchObject({ action: 'skip', why: 'red-team check run failed (failure)' });
  });
  it('security findingClass and alsoClasses without the boolean refuse reruns in every evidence source', () => {
    const classifications = [
      { findingClass: 'security-reachable-today', classBasis: 'reachable on this head' },
      { findingClass: 'live-reproduced', classBasis: 'observed failure', alsoClasses: ['security-reachable-today'] },
    ];
    classifications.forEach(classification => ['sealed', 'stored', 'scrub fallback', 'posted'].forEach(source => {
      const f = witness(), label = `${source}: ${JSON.stringify(classification)}`;
      expect(ruledRuns.ruledRedTeamRerun(f), label).toBe(true);
      const stored = { category: 'edge-case', file: 'scripts/example.mjs', line: 3,
        summary: 'released break', impactIfUnfixed: 'broken', confirmedByRecheck: true };
      if (source === 'stored' || source === 'posted') {
        delete f.status.sealedBreaks;
        f.status.result = { status: 'ran', comment: 'posted', foldedVerdict: 'changes', confirmedMissCount: 1, findings: [stored] };
      }
      if (source !== 'posted') Object.assign(stored, classification);
      if (source === 'sealed' || source === 'scrub fallback') {
        if (source === 'scrub fallback') f.status.sealedPosted = f.status.sealedBreaks;
        f.status.sealedBreaks = sealedBreakKeys([stored]);
      }
      if (source === 'sealed' || source === 'posted') {
        f.comments[0].body = renderRedTeamComment({ pr, rev: head, findings: [{ ...stored, ...classification }],
          recheckStatus: 'ok', foldedVerdict: 'changes' });
        const id = liveResultGateState([f.comments[0]], pr, head).resultId;
        f.comments = f.comments.map(c => ({ ...c, body: c.body.replaceAll(f.id, id) }));
        f.id = id;
      }
      expect(released(f), label).toBeNull();
      expect(ruledRuns.ruledRedTeamRerun(f), label).toBe(false);
      expect(plan(f).action, label).toBe('skip');
    }));
  });
  const pendingGrant = f => {
    const at = '2026-12-02T16:30:00Z';
    f.comments.splice(2, 0, { author: { login: OPERATOR_LOGINS[0], id: restAccount(OPERATOR_LOGINS[0]).id, type: 'User' }, createdAt: at,
      body: buildRoundExtensionComment({ repo, pr, by: 1, actor: OPERATOR_LOGINS[0], channel: 'chat', reason: 'one more round', at }) });
    return f;
  };
  it('round-cap-only: passes the gate operator policy through unchanged', () => {
    const f = witness();
    f.comments[1] = f.gate('send-back', '- 1 confirmed break(s) sent back to the fixer (#1).', '2026-12-02T16:01:00Z');
    expect(released(f)).toBeNull(); expect(plan(f).action).toBe('skip');
    f.operatorRulings = { anyState: true };
    expect(released(f)).toMatchObject({ id: f.id });
    expect(plan(f)).toMatchObject({ action: 'dispatch', ruledRerun: f.id });
  });
  it('pending grant: an unconsumed extension prevents release even with any-state enabled', () => {
    const f = pendingGrant(witness()); f.operatorRulings = { anyState: true };
    expect(released(f)).toBeNull(); expect(plan(f).action).toBe('skip');
    expect(released({ ...f, repo: undefined })).toBeNull();
  });
  it('pending grant after a valid release: a later extension reopens the cap and refuses the ruled rerun', () => {
    const f = witness(), at = '2026-12-02T17:30:00Z';
    f.comments.push({ author: { login: OPERATOR_LOGINS[0], id: restAccount(OPERATOR_LOGINS[0]).id, type: 'User' }, createdAt: at,
      body: buildRoundExtensionComment({ repo, pr, by: 1, actor: OPERATOR_LOGINS[0], channel: 'chat', reason: 'one more round', at }) });
    expect(liveResultGateState(f.comments, pr, head, repo, null).reopened).toBe(true);
    expect(released(f)).toBeNull();
    expect(ruledRuns.ruledRedTeamRerun(f)).toBe(false);
    expect(plan(f).action).toBe('skip');
  });
  it('standing ruling unread: missing scope and a throwing scope read refuse with a named reason', () => {
    const f = witness();
    expect(released({ ...f, standingRuling: undefined })).toBeNull();
    expect(plan(f, { readStandingRuling: () => { throw Error('scope unreadable'); } }))
      .toMatchObject({ action: 'skip', why: 'ruled rerun standing ruling unreadable; inspect standing ruling before retrying' });
  });
  it.each(['released', 'spent', 'partial', 'blocked', 'security', 'non-human', 'wrong-result', 'early', 'automatic',
    'check-ok', 'check-running', 'check-unreadable', 'moved', 'empty', 'no-seal', 'unreadable-seal', 'send-back', 'send-back-any-state', 'grant',
    'standing-edit-history', 'standing-card-only', 'standing-verified'])
    ('differential: a sanctioned %s fixture never contradicts the unchanged gate', shape => {
      const f = witness({ two: shape === 'partial', security: shape === 'security' });
      if (shape === 'spent') f.status.retryCount = 1;
      if (shape === 'blocked') f.comments.push(f.gate('operator-block', '- 1 confirmed break(s) sent back to the fixer (#1).'));
      if (shape === 'non-human') f.comments[2].author = { login: 'web-everything', id: 332649731, type: 'Bot' };
      if (shape === 'wrong-result') f.comments[2].body = f.comments[2].body.replace(f.id, 'b'.repeat(16));
      if (shape === 'early') f.comments[2].createdAt = '2026-12-02T15:00:00Z';
      if (shape === 'automatic') f.comments.pop();
      if (shape === 'check-ok') f.checkFact = { ok: true };
      if (shape === 'check-running') f.checkFact.reason = 'red-team check run in progress or incomplete';
      if (shape === 'check-unreadable') f.checkFact = null;
      if (shape === 'moved') f.head = 'b'.repeat(40);
      if (shape === 'empty') f.comments[0].body = renderRedTeamComment({ pr, rev: head, findings: [], recheckStatus: 'ok', foldedVerdict: 'accept' });
      if (shape === 'no-seal') delete f.status.sealedBreaks;
      if (shape === 'unreadable-seal') f.status.sealedBreaks = 'unreadable';
      if (shape.startsWith('send-back')) f.comments[1] = f.gate('send-back', '- 1 confirmed break(s) sent back to the fixer (#1).', '2026-12-02T16:01:00Z');
      if (shape === 'send-back-any-state') { f.operatorRulings = { anyState: true }; f.env.WE_RED_TEAM_OPERATOR_RULINGS_ANY_STATE = 'true'; }
      if (shape === 'grant') pendingGrant(f);
      if (shape.startsWith('standing-')) Object.assign(f, standingGrantFixture(shape.slice('standing-'.length)).f);
      const release = released(f);
      if (release) expect(deriveRedTeamVerdictDetail(f).verdict).not.toBe('held');
      if (['released', 'spent', 'check-ok', 'check-running', 'check-unreadable', 'send-back-any-state'].includes(shape)) expect(release).toBeTruthy();
      else expect(release).toBeNull();
    });
  it.each([
    ['malformed marker', 'corrupt', 'stale re-dispatch marker malformed; inspect stored evidence'],
    ['missing marker', null, 'abandonment witness changed'],
    ['changed writer', { writer: 'c'.repeat(64), evidence: 'b'.repeat(64) }, 'abandonment witness changed'],
    ['changed evidence', { writer: 'a'.repeat(64), evidence: 'c'.repeat(64) }, 'abandonment witness changed'],
    ['invalid history', { writer: 'a'.repeat(64), evidence: 'b'.repeat(64), abandonments: [] }, 'stale re-dispatch evidence unreadable; inspect stored evidence'],
  ])('ruled recovery retains redispatch validation and abandonment binding: %s', (_name, redispatch, why) => {
    const f = witness(), now = Date.parse('2026-12-02T18:00:00Z');
    const w = { repo, pr, head, rawWriter: { parsed: f.status, sha256: 'a'.repeat(64) }, newest: payload(),
      evidenceSha256: 'b'.repeat(64), seats: [{ status: 'ok' }], markers: { retry: false, redispatch: null } };
    const options = { comments: f.comments, checkFact: f.checkFact, standingRuling: null, releaseSetting: f.setting, operatorRulings: f.operatorRulings, now, env: {}, probe: {}, setting: { retryCooldownMin: 30 } };
    expect(planRedTeamRecovery(w, options)).toMatchObject({ mode: 'fresh', retry: true, ruledRerun: f.id });
    f.status.staleAbandoned = true;
    w.markers.redispatch = redispatch;
    expect(planRedTeamRecovery(w, options)).toMatchObject({ mode: 'skip', why });
  });
});

describe('REDTEAM-STALE-NOTOWED-FIRST-PASS', () => {
  const acceptedAt = Date.parse('2026-12-03T01:55:06Z'), now = acceptedAt + 60_000;
  const policy = usePolicyFixture(new Date(now));
  const review = (state, at, login = 'github-advanced-security[bot]') => ({ state,
    submitted_at: at === undefined ? undefined : new Date(at).toISOString(), user: { login, ...restAccount(login) }, commit_id: 'b'.repeat(40) });
  const accept = at => ({ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`,
    author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) }, createdAt: new Date(at).toISOString() });
  function check(fn) {
    const root = mkdtempSync(join(policy.root, 'same-run-'));
    try {
      const env = { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_PLATFORM_PREFERENCES_FILE: join(root, 'policy.json') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      const runId = 'review-pr-same-run-fixture', key = `${runId}#13#0`;
      const effect = { key, stepIndex: 13, index: 0, type: 'review.label-swap', payload: { to: 'accepted', reviewedHead: head },
        status: 'applied', result: { ok: true } };
      const run = { ...newRunRecord({ id: runId, op: 'review-pr', input: { repo, pr } }),
        ...payload(), verdict: { verdict: 'changes' }, effects: [effect] };
      writeRun(run, env.WE_SHARED_RUNS_DIR);
      const raw = { number: pr, headRefOid: head, labels: ['review:accepted', 'red-team:pending', 'ready-to-merge'],
        comments: [accept(acceptedAt)], reviews: [review('COMMENTED', acceptedAt - 3 * 3600_000), review('COMMENTED', acceptedAt - 2 * 3600_000)] };
      const status = { repo, pr, head, status: 'finished', result: 'not-owed', pid: 82859, host: 'fixture',
        pidNamespace: null, pidStart: 'writer-start', loopPayload: { runId, applied: [key] } };
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
      mkdirSync(redTeamStatusDir(env), { recursive: true });
      const persist = (at = acceptedAt + 31_000) => { writeFileSync(path, JSON.stringify(status)); utimesSync(path, at / 1000, at / 1000); };
      persist();
      const read = () => readRecoveryWitness({ repo, pr, head, env, now, list: () => [runId],
        read: id => JSON.parse(readFileSync(join(env.WE_SHARED_RUNS_DIR, `${id}.json`), 'utf8')), readScorecards: () => [] });
      const probe = { host: 'fixture', namespace: null, isAlive: () => false, readPidStart: () => 'writer-start' };
      const options = fixture({ env, now, rawPrs: [raw], readStatus: () => read().rawWriter.parsed,
        readEvidence: () => ({ loopPayload: read().newest, status: read().rawWriter.parsed,
          recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false, queued: false }),
        readWitness: read, readSeal: () => null, readCarry: () => null, readCarriedCheck: () => false,
        readReviewRuns: () => [], headNeverReviewed: () => false, recoveryOptions: { now, probe, env } });
      const proof = () => trustedRecovery.trustedAcceptProof({ ...raw, head, loopPayload: run });
      fn({ root, env, run, effect, raw, status, path, persist, read, probe, options, proof,
        row: () => planRedTeamOnSkip(options)[0] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
  it('A: a pre-accept COMMENTED review does not block the trusted-accept proof', () => check(f => {
    expect(f.proof()).toEqual({ acceptedAt });
    f.raw.reviews[0].state = 'commented';
    f.raw.reviews[1].submittedAt = f.raw.reviews[1].submitted_at; delete f.raw.reviews[1].submitted_at;
    expect(f.proof()).toEqual({ acceptedAt });
  }));
  const refusals = [
    ['COMMENTED at T', [review('COMMENTED', acceptedAt)]], ['COMMENTED after T', [review('COMMENTED', acceptedAt + 1000)]],
    ['COMMENTED missing time', [review('COMMENTED')]], ['COMMENTED invalid time', [{ state: 'COMMENTED', submitted_at: 'bad' }]],
    ['CHANGES_REQUESTED before T', [review('CHANGES_REQUESTED', acceptedAt - 2000)]],
    ...['APPROVED', 'DISMISSED'].map(state => [`superseded changes by ${state}`, [review('CHANGES_REQUESTED', acceptedAt - 2000), review(state, acceptedAt - 1000)]]),
    ['other approval', [review('CHANGES_REQUESTED', acceptedAt - 2000), review('APPROVED', acceptedAt - 1000, 'other')]],
    ...['FOO', ''].flatMap(state => [-1000, 1000].map(delta => [`unknown ${state} ${delta}`, [review(state, acceptedAt + delta)]])),
    ['null reviews', null], ['non-array reviews', {}],
  ];
  it.each(refusals)('A: everything else still refuses: %s', (_, reviews) => check(f => {
    f.raw.reviews = reviews; expect(f.proof()).toBeNull(); expect(f.row().action).toBe('skip');
  }));
  it('A: accept on another sha refuses', () => check(f => {
    f.raw.comments[0].body = f.raw.comments[0].body.replace(head, 'c'.repeat(40)); expect(f.proof()).toBeNull();
  }));
  it('A: clear and settle paths unchanged', () => check(f => {
    f.run.verdict.verdict = 'accept'; writeRun(f.run, f.env.WE_SHARED_RUNS_DIR);
    expect(f.row().action).not.toBe('clear'); expect(f.row().settle).not.toBe('not-owed');
    const o = runFixture({ ...f.options, now: () => now, readComments: () => f.raw.comments,
      readReviews: () => f.raw.reviews, readCompleteReviews: () => f.raw.reviews,
      settle: vi.fn(),
      provider: { readPrState: () => ({ headRefOid: head, labels: f.raw.labels }) } });
    // Plan a settlement with no formal holds; introduce the historical comment at the final read.
    o.rawPrs = [{ ...f.raw, reviews: [] }];
    const out = runRedTeamOnSkip(o);
    expect(JSON.stringify(out)).toContain('evidence changed before settlement');
    expect(o.settle).not.toHaveBeenCalled();
  }));
  it.each(['later', 'equal', 'pid reuse', 'null host and namespace'])('B: same-run post-accept not-owed is stale through the production reader; planner dispatches (%s)', kind => check(f => {
    if (kind === 'equal') f.persist(acceptedAt);
    if (kind === 'pid reuse') { f.probe.isAlive = () => true; f.probe.readPidStart = () => 'other-start'; }
    if (kind === 'null host and namespace') { f.status.host = null; f.probe.host = null; f.persist(); }
    const w = f.read();
    expect(w.newest.id).toBe(f.run.id);
    expect(Object.values(w.newest.effects)).toContainEqual(f.effect);
    expect(w.rawWriter.parsed.loopPayload.applied).toContain(f.effect.key);
    expect(trustedRecovery.staleNotOwedWitness(w, { head, acceptedAt, now, probe: f.probe })).toBe(true);
    expect(trustedRecovery.noRedTeamStateRefusal(w, { acceptedAt, now, probe: f.probe })).toBeNull();
    expect(planRedTeamRecovery(w, { trustedAcceptHead: head, acceptedAt, now, probe: f.probe, env: f.env,
      setting: f.options.setting })).toMatchObject({ mode: 'fresh', executionPrior: null });
    expect(f.row()).toMatchObject({ action: 'dispatch', mode: 'fresh' });
  }));
  it('B: the predicate accepts effect object values as well as arrays', () => check(f => {
    const w = f.read(); w.newest.effects = { accepted: f.effect };
    expect(trustedRecovery.staleNotOwedWitness(w, { head, acceptedAt, now, probe: f.probe })).toBe(true);
  }));
  const invalid = [
    ['live writer', f => { f.probe.isAlive = () => true; }],
    ...[null, ''].map(start => [`unknown start ${start}`, f => { f.probe.isAlive = () => true; f.probe.readPidStart = () => start; }]),
    ['throwing start', f => { f.probe.isAlive = () => true; f.probe.readPidStart = () => { throw Error('ps failed'); }; }],
    ['unknown liveness', f => { f.probe.isAlive = () => null; }],
    ['throwing liveness', f => { f.probe.isAlive = () => { throw Error('probe failed'); }; }],
    ['missing writer start', f => { f.probe.isAlive = () => true; delete f.status.pidStart; }],
    ['string null namespace', f => { f.status.pidNamespace = 'null'; }],
    ['string probe namespace', f => { f.probe.namespace = 'null'; }],
    ['foreign host', f => { f.status.host = 'foreign'; }], ['no probe', f => { f.options.recoveryOptions.probe = undefined; f.probe = undefined; }],
    ['bad pid', f => { f.status.pid = 0; }], ['different writer run', f => { f.status.loopPayload.runId = 'review-pr-other'; }],
    ['newer run', f => { f.run.id = 'review-pr-newest'; }], ['missing newest', f => { f.options.readWitness = () => ({ ...f.read(), newest: null }); }],
    ['newest verdict', f => { f.run.verdict.verdict = 'accept'; }],
    ['no accept effect', f => { f.run.effects = []; }], ['effect unapplied', f => { f.effect.status = 'pending'; }],
    ['effect failed', f => { f.effect.result.ok = false; }], ['effect wrong head', f => { f.effect.payload.reviewedHead = 'c'.repeat(40); }],
    ['key not applied', f => { f.status.loopPayload.applied = []; }], ['ambiguous effects', f => { f.run.effects.push(structuredClone(f.effect)); }],
    ['flagged pass', f => { f.status.loopPayload.trustedAcceptHead = head; }],
    ['posted result', f => { f.status.result = { status: 'not-owed', comment: { status: 'posted' } }; }],
    ['retry spent', f => { f.status.retryCount = 1; }], ['abandoned', f => { f.status.staleAbandoned = {}; }],
    ...['deferredByGuard', 'deferredByCap'].map(key => [key, f => { f.status.result = { status: 'not-owed', [key]: true }; }]),
    ['recorded seats', f => { f.options.readWitness = () => ({ ...f.read(), seats: [{ status: 'ok' }] }); }],
    ['retry marker', f => { f.options.readWitness = () => ({ ...f.read(), markers: { retry: true, redispatch: null } }); }],
    ['redispatch marker', f => { f.options.readWitness = () => ({ ...f.read(), markers: { retry: false, redispatch: {} } }); }],
  ];
  it.each(invalid)('B: refusals: %s', (_, change) => check(f => {
    change(f); writeFileSync(join(f.env.WE_SHARED_RUNS_DIR, 'review-pr-same-run-fixture.json'), JSON.stringify(f.run)); f.persist();
    const w = f.options.readWitness();
    expect(trustedRecovery.staleNotOwedWitness(w, { head, acceptedAt, now, probe: f.probe })).toBe(false);
    expect(f.row().action).toBe('skip');
  }));
  it.each(['COMMENTED', 'CHANGES_REQUESTED', 'later verdict', 'review:human', 'red-team:blocked', 'review-status:needs-human'])(
    'B: a later hold refuses: %s', kind => check(f => {
      if (['COMMENTED', 'CHANGES_REQUESTED'].includes(kind)) f.raw.reviews.push(review(kind, acceptedAt + 1000));
      else if (kind === 'later verdict') f.raw.comments.push({ ...accept(acceptedAt + 1000), body: '🔁 review — changes requested' });
      else f.raw.labels.push(kind);
      expect(f.proof()).toBeNull(); expect(f.row().action).toBe('skip');
    }));
  it.each([31_000, -1000])('B: several accept comments on the same head dispatch using the latest accept (%s)', delta => check(f => {
    f.raw.comments.unshift(accept(acceptedAt - 10_000)); f.persist(acceptedAt + delta);
    expect(f.proof()).toEqual({ acceptedAt }); expect(f.row().action).toBe('dispatch');
  }));
  it.each([true, false])('B: old-status branch unchanged with probe=%s', withProbe => check(f => {
    f.persist(acceptedAt - 1000); f.status.loopPayload.runId = 'unrelated'; f.persist(acceptedAt - 1000);
    expect(trustedRecovery.staleNotOwedWitness(f.read(), { head, acceptedAt, now, ...(withProbe ? { probe: f.probe } : {}) })).toBe(true);
  }));
  it('C: diagnostic names the real cause', () => check(f => {
    const cause = () => trustedRecovery.redTeamNotOwedCause({ ...f.raw, head, loopPayload: f.run, noRedTeamState: true });
    expect(cause()).not.toEqual({ code: 'accept-not-proven', evidence: 'formal-review-hold' });
    f.raw.reviews.push(review('COMMENTED', acceptedAt + 1000));
    expect(cause()).toEqual({ code: 'accept-not-proven', evidence: 'formal-review-hold' });
  }));
});

describe('stale pre-accept status (planner)', () => {
  const statusAt = Date.parse('2026-11-28T01:56:00Z');
  const acceptedAt = Date.parse('2026-12-01T00:24:27Z');
  const now = Date.parse('2026-12-02T00:00:00Z');
  const policy = usePolicyFixture(new Date(now));
  function check(fn) {
    const root = mkdtempSync(join(policy.root, 'stale-not-owed-planner-'));
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      const loopPayload = { ...payload(), verdict: { verdict: 'changes' } };
      const status = { repo, pr, head, status: 'finished', result: 'not-owed' };
      const w = { repo, pr, head, statusAt, rawWriter: { parsed: status, sha256: 'writer' },
        newest: loopPayload, evidenceSha256: 'evidence', seats: [], markers: { retry: false, redispatch: null } };
      const evidence = { loopPayload, status, recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false, queued: false };
      const raw = { number: pr, headRefOid: head, reviews: [], labels: ['review:accepted', 'red-team:pending', 'ready-to-merge'],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) }, createdAt: new Date(acceptedAt).toISOString() }] };
      const options = fixture({ env: { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs') }, now, rawPrs: [raw],
        readEvidence: () => evidence, readStatus: () => status, readWitness: () => w, readSeal: () => null,
        readReviewRuns: () => [], headNeverReviewed: () => false });
      fn({ root, raw, w, evidence, status, options, row: () => planRedTeamOnSkip(options)[0] });
    } finally { cwd.mockRestore(); rmSync(root, { recursive: true, force: true }); }
  }
  const dispatched = { prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' };
  it('stale pre-accept not-owed status: stored changes, proven accept, older status dispatches fresh with no settle and no clear', () => check(f => {
    expect(f.row()).toEqual(dispatched);
    expect(f.status.result).toBe('not-owed');
    expect(trustedRecovery.trustedAcceptProof({ ...f.raw, head, loopPayload: f.evidence.loopPayload })).toEqual({ acceptedAt });
  }));
  const invalid = [
    ['failed witness', w => { w.ok = false; }], ['missing markers', w => { delete w.markers; }],
    ['missing redispatch property', w => { delete w.markers.redispatch; }],
    ['retry true', w => { w.markers.retry = true; }], ['retry non-boolean', w => { w.markers.retry = 0; }],
    ['seats not array', w => { w.seats = null; }], ['missing parsed property', w => { delete w.rawWriter.parsed; }],
    ['parsed null', w => { w.rawWriter.parsed = null; }], ['parsed array', w => { w.rawWriter.parsed = []; }],
    ['statusAt string', w => { w.statusAt = String(statusAt); }], ['statusAt missing', w => { delete w.statusAt; }],
    ['statusAt NaN', w => { w.statusAt = NaN; }], ['equal time', w => { w.statusAt = acceptedAt; }],
    ['later time', w => { w.statusAt = acceptedAt + 1; }],
    ...['ran', 'failed', 'skipped', 'resumed'].map(result => [result, w => { w.rawWriter.parsed.result = result; }]),
    ['posted comment', w => { w.rawWriter.parsed.result = { status: 'not-owed', comment: { status: 'posted' } }; }],
    ...['deferredByGuard', 'deferredByCap'].map(key => [key, w => { w.rawWriter.parsed.result = { status: 'not-owed', [key]: true }; }]),
    ...['queued', 'running'].map(status => [status, w => { w.rawWriter.parsed.status = status; }]),
    ['recorded seat', w => { w.seats.push({ status: 'unparseable' }); }],
    ['completed seat', w => { w.seats.push({ status: 'ok' }); }],
    ['redispatch marker', w => { w.markers.redispatch = {}; }],
    ['retryCount 1', w => { w.rawWriter.parsed.retryCount = 1; }],
    ['staleAbandoned', w => { w.rawWriter.parsed.staleAbandoned = {}; }],
    ['other witness head', w => { w.head = 'b'.repeat(40); }],
    ['other writer head', w => { w.rawWriter.parsed.head = 'b'.repeat(40); }],
  ];
  it.each(invalid)('exception rejects %s', (_, change) => check(f => {
    change(f.w);
    expect(trustedRecovery.staleNotOwedWitness(f.w, { head, acceptedAt, now })).toBe(false);
    expect(f.row()).toEqual(planRedTeamOnSkip({ ...f.options, now: acceptedAt - 1 })[0]);
  }));
  it.each([
    ['acceptedAt missing', { now }], ['acceptedAt NaN', { acceptedAt: NaN, now }],
    ['now missing', { acceptedAt }], ['now NaN', { acceptedAt, now: NaN }],
    ['clock behind accept', { acceptedAt, now: acceptedAt - 1 }],
  ])('exception rejects %s', (_, times) => check(f => {
    expect(trustedRecovery.staleNotOwedWitness(f.w, { head, ...times })).toBe(false);
  }));
  it('exception fails closed on throwing inputs', () => {
    expect(trustedRecovery.staleNotOwedWitness(new Proxy({}, { get() { throw Error('unreadable'); } }), { head, acceptedAt, now })).toBe(false);
    expect(trustedRecovery.staleNotOwedWitness({}, null)).toBe(false);
    expect(trustedRecovery.staleNotOwedWitness({}, new Proxy({}, { get() { throw Error('unreadable times'); } }))).toBe(false);
  });
  it.each(['recorded', 'seatRecorded', 'completedRecorded', 'inFlight', 'queued'])('evidence %s retains the base row', flag => check(f => {
    f.evidence[flag] = true;
    expect(f.row()).toEqual(planRedTeamOnSkip({ ...f.options, readWitness: undefined })[0]);
  }));
  it.each(['unproven acceptance', 'accept verdict', 'carried review', 'basis other head', 'equal time', 'later time', 'no witness', 'different evidence status', 'different witness writer', 'wrong witness key'])('%s retains the base row', kind => check(f => {
    if (kind === 'unproven acceptance') f.raw.comments[0].author = { login: 'outsider' };
    if (kind === 'accept verdict') f.evidence.loopPayload.verdict.verdict = 'accept';
    if (kind === 'carried review') f.evidence.loopPayload.carriedFrom = head;
    if (kind === 'basis other head') f.evidence.loopPayload.findings.read.netBasis.rev = 'b'.repeat(40);
    if (kind === 'equal time') f.w.statusAt = acceptedAt;
    if (kind === 'later time') f.w.statusAt = acceptedAt + 1;
    if (kind === 'no witness') delete f.options.readWitness;
    if (kind === 'different evidence status') f.evidence.status = { ...f.status, result: 'failed' };
    if (kind === 'different witness writer') f.w.rawWriter.parsed = { ...f.status, result: 'failed' };
    if (kind === 'wrong witness key') f.w.pr++;
    expect(f.row()).toEqual(planRedTeamOnSkip({ ...f.options, readWitness: undefined })[0]);
  }));
  it('refreshes a mismatching witness once and dispatches only when it matches', () => check(f => {
    const read = vi.fn().mockReturnValueOnce({ ...f.w, rawWriter: { parsed: { ...f.status, result: 'failed' } } }).mockReturnValue(f.w);
    f.options.readWitness = read;
    expect(f.row()).toEqual(dispatched); expect(read).toHaveBeenCalledTimes(2);
  }));
  it('reuses the matching witness without another read', () => check(f => {
    f.options.readWitness = vi.fn(() => f.w);
    expect(f.row()).toEqual(dispatched); expect(f.options.readWitness).toHaveBeenCalledTimes(1);
  }));
  describe('stale pre-accept exception is one-shot', () => {
    it('a status carrying loopPayload.trustedAcceptHead is never stale pre-accept: a finished not-owed status with mtime before the accept but a trustedAcceptHead flag does not qualify, so no second dispatch', () => check(f => {
      f.status.loopPayload = { ...f.evidence.loopPayload, trustedAcceptHead: head };
      expect(trustedRecovery.staleNotOwedWitness(f.w, { head, acceptedAt, now })).toBe(false);
      expect(f.row()).toMatchObject({ action: 'skip', reasonCode: 'red-team-state-present' });
      expect(trustedRecovery.noRedTeamStateRefusal(f.w, { acceptedAt, now })).toBeTruthy();
      expect(planRedTeamRecovery(f.w, { trustedAcceptHead: head, acceptedAt, now, env: {}, setting: f.options.setting }).mode).toBe('skip');
      expect(() => trustedRecovery.assertTrustedAcceptAdmission(f.w, f.w, { acceptedAt, now })).toThrow();
    }));
    it.each([false, '', 'malformed', 'b'.repeat(40)])('a present trustedAcceptHead flag %j refuses the stale exception', flag => check(f => {
      f.status.loopPayload = { trustedAcceptHead: flag };
      expect(trustedRecovery.staleNotOwedWitness(f.w, { head, acceptedAt, now })).toBe(false);
      expect(f.row().action).toBe('skip');
    }));
    it('a throwing trustedAcceptHead read refuses the stale exception', () => check(f => {
      f.status.loopPayload = { get trustedAcceptHead() { throw Error('unreadable flag'); } };
      expect(trustedRecovery.staleNotOwedWitness(f.w, { head, acceptedAt, now })).toBe(false);
    }));
    it('cooldown expiry does not dispatch again after a flagged finished not-owed status', () => check(f => {
      expect(f.row()).toEqual(dispatched);
      f.status.loopPayload = { ...f.evidence.loopPayload, trustedAcceptHead: head };
      f.options.lastDispatch.set(`${repo}#${pr}@${head}`, now);
      expect(f.row().action).toBe('skip');
      f.options.now += 30 * 60_000;
      expect(f.row()).toMatchObject({ action: 'skip', reasonCode: 'red-team-state-present' });
    }));
    it('a daemon restart with a fresh lastDispatch does not dispatch again after a flagged finished not-owed status', () => check(f => {
      expect(f.row()).toEqual(dispatched);
      f.status.loopPayload = { ...f.evidence.loopPayload, trustedAcceptHead: head };
      f.options.lastDispatch = new Map();
      expect(f.row()).toMatchObject({ action: 'skip', reasonCode: 'red-team-state-present' });
    }));
    it('a backward clock step after the first dispatch does not qualify a flagged finished not-owed status', () => check(f => {
      expect(f.row()).toEqual(dispatched);
      f.status.loopPayload = { ...f.evidence.loopPayload, trustedAcceptHead: head };
      f.w.statusAt = now; expect(f.row().action).toBe('skip');
      f.w.statusAt = acceptedAt - 1; expect(f.row().action).toBe('skip');
      f.options.now = acceptedAt - 1; expect(f.row().action).toBe('skip');
    }));
    it.each(['ran', 'failed', 'not-owed'])('trusted-accept lifecycle persists trustedAcceptHead through queued and terminal %s writes', result => check(f => {
      claimHost.active = true;
      const start = vi.spyOn(claimPids, 'pidStartTime').mockReturnValue('fixture-start');
      const namespace = vi.spyOn(claimPids, 'pidNamespace').mockReturnValue('fixture-namespace');
      const labels = vi.spyOn(statusLabels, 'syncRedTeamStatusLabels').mockReturnValue({});
      try {
        const env = { ...f.options.env, WE_PLATFORM_PREFERENCES_FILE: join(f.root, 'policy.json') };
        writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
        const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
        mkdirSync(redTeamStatusDir(env), { recursive: true });
        writeFileSync(path, JSON.stringify(f.status));
        utimesSync(path, statusAt / 1000, statusAt / 1000);
        // The review is read through the real witness scanner, from a temporary store.
        writeRun({ ...newRunRecord({ id: 'review-pr-one-shot', op: 'review-pr', input: { repo, pr } }),
          ...f.evidence.loopPayload }, env.WE_SHARED_RUNS_DIR);
        const readStoredWitness = () => readRecoveryWitness({ repo, pr, head, env, now, readScorecards: () => [] });
        const calls = [];
        const comments = f.raw.comments.map((comment, index) => ({ ...comment, id: `IC_fixture_${index}` }));
        const job = createReviewJobIo({ root: f.root, env, now: () => now, readWitness: readStoredWitness,
          readSeatRecords: () => [], recoveryProbe: { host: 'fixture-host', namespace: 'fixture-namespace', isAlive: () => false },
          readEvidence: () => ({ ...f.evidence, status: readStoredWitness().rawWriter.parsed }),
          exec: (file, args) => {
            expect(file).toBe('gh');
            expect(existsSync(`${path}.retry-claim`)).toBe(true);
            calls.push(args);
            if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: head, labels: f.raw.labels });
            if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } } });
            if (args[1]?.includes('/issues/')) return JSON.stringify(comments);
            if (args[1]?.includes('/pulls/')) return '[]';
            throw Error(`unexpected fixture IO: ${args.join(' ')}`);
          } });
        const loopPayload = { ...f.evidence.loopPayload, trustedAcceptHead: head };
        for (const status of ['queued', 'finished']) {
          job.redTeamStatus({ repo, pr, loopPayload, status,
            ...(status === 'queued' ? { redTeamMode: 'fresh', acceptedAt } : { result }) });
          // Simulate the job writing after a backward clock step. The durable flag
          // must close the exception even when the filesystem timestamp qualifies.
          utimesSync(path, statusAt / 1000, statusAt / 1000);
          const witness = readStoredWitness();
          expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ status, loopPayload: { trustedAcceptHead: head } });
          expect(witness.rawWriter.parsed.loopPayload.trustedAcceptHead).toBe(head);
          expect(trustedRecovery.staleNotOwedWitness(witness, { head, acceptedAt, now })).toBe(false);
        }
        expect(calls.length).toBeGreaterThan(0);
      } finally { claimHost.active = false; start.mockRestore(); namespace.mockRestore(); labels.mockRestore(); }
    }));
  });
  it('dispatch replacement terminates the exception and a post-accept not-owed blocks another dispatch', () => check(f => {
    expect(f.row()).toEqual(dispatched);
    f.status.status = 'queued'; f.evidence.queued = true; delete f.options.readWitness;
    expect(f.row()).toMatchObject({ action: 'skip', why: 'red-team pass in flight' });
    f.status.status = 'finished'; f.evidence.queued = false; f.options.readWitness = () => f.w; f.w.statusAt = now;
    expect(f.row()).toMatchObject({ action: 'skip', reasonCode: 'red-team-state-present' });
    f.evidence.loopPayload.verdict.verdict = 'accept';
    expect(f.row()).toMatchObject({ action: 'clear' });
  }));
  it('own blocked dispatch-queue entry with attempts does not count as queued evidence', () => check(f => {
    const queue = createRedTeamDispatchQueue({ file: join(f.root, 'queue.json'), now: () => now, reprobeDir: null,
      readLivePr: () => f.raw, readStatus: () => f.status, readCarry: () => null, env: f.options.env });
    queue.sync(repo, [{ pr, head }]); queue.admit(repo, 1);
    queue.settle(repo, { rows: [{ prNumber: pr, action: 'skip', why: 'stored review does not owe a red team' }] });
    expect(queue.entries()[0]).toMatchObject({ blocked: 'planner-skip', attempts: 1 });
    const e = readDrainRedTeamEvidence({ repo, pr, head, env: f.options.env, runsDir: join(f.root, 'runs'), now,
      list: () => [], readScorecards: () => [], isAlive: () => false, host: 'fixture', namespace: 'fixture', readPidStart: () => 'fixture' });
    expect(e.queued).not.toBe(true); expect(f.evidence.queued).toBe(false); expect(f.row()).toEqual(dispatched);
  }));
  describe('stale pre-accept recovery and admission', () => {
    it('normalizes executionPrior only, preserving the rawWriter CAS token', () => check(f => {
      const p = planRedTeamRecovery(f.w, { trustedAcceptHead: head, acceptedAt, now, env: {}, setting: f.options.setting });
      expect(p).toMatchObject({ mode: 'fresh', executionPrior: null }); expect(p.rawWriter).toBe(f.w.rawWriter);
      expect(planRedTeamRecovery(f.w, { trustedAcceptHead: head, now, env: {}, setting: f.options.setting }).mode).toBe('skip');
      expect(() => trustedRecovery.assertTrustedAcceptAdmission(f.w, f.w, { acceptedAt, now })).not.toThrow();
      expect(() => trustedRecovery.assertTrustedAcceptAdmission(f.w, f.w)).toThrow();
    }));
    it.each(['writer bytes', 'evidence hash', 'mtime only'])('admission refuses changed %s', kind => check(f => {
      const fresh = structuredClone(f.w);
      if (kind === 'writer bytes') fresh.rawWriter.sha256 = 'changed';
      if (kind === 'evidence hash') fresh.evidenceSha256 = 'changed';
      if (kind === 'mtime only') fresh.statusAt++;
      expect(() => trustedRecovery.assertTrustedAcceptAdmission(fresh, f.w, { acceptedAt, now })).toThrow();
    }));
  });
});

describe('red-team owed after a trusted accept', () => {
  const trusted = (body, at) => ({ body, author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) }, createdAt: `2026-11-30T00:00:0${at}Z` });
  const skipRow = { prNumber: pr, head, action: 'skip', why: 'stored review does not owe a red team',
    escalate: true, escalationContext: 'red-team:pending kept: not-owed review lacks acceptance provenance; needs a human look' };
  function check(fn) {
    const root = mkdtempSync(join(tmpdir(), 'trusted-accept-planner-'));
    try {
      const raw = { number: pr, headRefOid: head, reviews: [], labels: ['review:accepted', 'red-team:pending', 'ready-to-merge'],
        comments: [trusted('🔁 review — changes requested', 1), trusted(`✅ review — accepted\nRecorded by orchestrator via claude-code-chat\n<!-- reviewed-sha: ${head} -->`, 2),
          trusted(`<!-- approval-prevention-filed:${head} -->\nFiled the prevention guard(s) owed by ${repo}#${pr}'s independent review, mechanically, on approval (operator rule, 2026-09-27) — backlog/999-fixture.md (#999).`, 3)] };
      const evidence = { loopPayload: { ...payload(), verdict: { verdict: 'changes' } }, inFlight: false, recorded: false, seatRecorded: false };
      const options = fixture({ env: { WE_SHARED_RUNS_DIR: join(root, 'runs') }, rawPrs: [raw],
        readEvidence: () => evidence, readStatus: () => null, readSeal: () => null, readCarry: () => null,
        readReviewRuns: () => [], headNeverReviewed: () => false, readCarriedCheck: () => false,
        proveMove: () => ({ ok: false }) });
      fn({ raw, evidence, options, row: () => planRedTeamOnSkip(options)[0] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
  it('trusted accept on a changes head dispatches a fresh red team', () => check(({ row }) => {
    expect(row()).toEqual({ prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' });
  }));
  it('accepts gh label objects', () => check(({ raw, row }) => {
    raw.labels = raw.labels.map(name => ({ name }));
    expect(row()).toEqual({ prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' });
  }));
  it.each([
    ['unreadable reviews', f => { delete f.raw.reviews; }],
    ['later changes', f => f.raw.comments.push(trusted('🔁 review — changes requested', 4))],
    ['later free text', f => f.raw.comments.push(trusted('Please inspect this again', 4))],
    ['later formal changes', f => { f.raw.reviews = [{ state: 'CHANGES_REQUESTED', author: { login: 'reviewer' }, submittedAt: '2026-11-30T00:00:04Z' }]; }],
    ['earlier formal changes', f => { f.raw.reviews = [{ state: 'CHANGES_REQUESTED', author: { login: 'reviewer' }, submittedAt: '2026-11-29T00:00:00Z' }]; }],
    ['historical COMMENTED', f => { f.raw.reviews = [{ state: 'COMMENTED', author: { login: 'reviewer' }, submittedAt: '2026-11-29T00:00:00Z' }]; }],
    ['review human hold', f => f.raw.labels.push('review:human')],
    ['blocked hold', f => f.raw.labels.push('red-team:blocked')],
    ['review status hold', f => f.raw.labels.push('review-status:sent-back')],
    ['untrusted accept', f => { f.raw.comments[1].author = { login: 'outsider' }; }],
    ['wrong accept head', f => { f.raw.comments[1].body = f.raw.comments[1].body.replace(head, 'b'.repeat(40)); }],
    ['bare marker', f => { f.raw.comments[1].body = `<!-- reviewed-sha: ${head} -->`; }],
    ['missing accepted label', f => { f.raw.labels = ['red-team:pending']; }],
    ['malformed label', f => f.raw.labels.push({ name: '' })],
    ['malformed comment', f => f.raw.comments.push({ body: null })],
    ['unreadable status', f => { f.options.readStatus = () => { throw Error('status unreadable'); }; }],
  ])('holds without settling or clearing: %s', (_, change) => check(f => {
    change(f);
    expect(f.row().action).toBe('skip');
    expect(f.row()).not.toHaveProperty('settle');
  }));
  it.each(['needs-human', 'prevention-outstanding', 'carried', 'finished-not-owed', 'failed', 'ran', 'recorded', 'seatRecorded'])(
    'pins the existing %s disposition', kind => check(f => {
      if (['needs-human', 'prevention-outstanding'].includes(kind)) f.evidence.loopPayload.verdict.verdict = kind;
      if (kind === 'carried') f.evidence.loopPayload.carriedFrom = 'b'.repeat(40);
      if (kind === 'recorded' || kind === 'seatRecorded') f.evidence[kind] = true;
      if (['finished-not-owed', 'failed', 'ran'].includes(kind)) {
        const status = { status: 'finished', result: kind === 'finished-not-owed' ? 'not-owed' : kind === 'ran' ? { status: 'ran', comment: { status: 'error' } } : 'failed' };
        f.evidence.status = status; f.options.readStatus = () => status;
        if (kind === 'failed') Object.assign(f.evidence, { failedSeatCount: 1, completedRecorded: false });
      }
      const diagnostic = kind === 'needs-human'
        ? { reasonCode: 'stored-verdict-not-changes', reasonEvidence: 'needs-human' }
        : { reasonCode: kind === 'carried' ? 'stored-carried' : 'red-team-state-present' };
      expect(f.row()).toEqual(kind === 'prevention-outstanding'
        ? { prNumber: pr, head, action: 'clear', why: 'not owed (stored review)' } : { ...skipRow, ...diagnostic });
    }));
  it('retains the full review for an older stored head', () => check(f => {
    f.evidence.loopPayload.findings.read.netBasis.rev = 'b'.repeat(40);
    expect(f.row()).toEqual({ prNumber: pr, head, action: 'review', why: 'unprovable head move needs a full review' });
  }));
  it.each(['failed', 'ran'])('retains already-owed %s recovery', kind => check(f => {
    f.evidence.loopPayload.verdict.verdict = 'accept';
    const status = { status: 'finished', result: kind === 'ran' ? { status: 'ran', comment: { status: 'error' } } : 'failed' };
    f.evidence.status = status; f.options.readStatus = () => status;
    Object.assign(f.evidence, kind === 'failed' ? { failedSeatCount: 1, completedRecorded: false } : { completedRecorded: true, recorded: true, seatRecorded: true });
    expect(f.row()).toEqual({ prNumber: pr, head, action: 'dispatch', mode: kind === 'ran' ? 'resume' : 'fresh',
      why: kind === 'ran' ? 'recorded pass needs its result comment/effects' : 'head never had a red-team pass' });
  }));
  it('the shared predicate refuses throwing and incomplete evidence', () => check(f => {
    const input = { loopPayload: f.evidence.loopPayload, head, ...f.raw };
    expect(trustedRecovery.trustedAcceptOwesRedTeam(input)).toBe(true);
    expect(trustedRecovery.trustedAcceptOwesRedTeam(null)).toBe(false);
    expect(trustedRecovery.trustedAcceptOwesRedTeam(new Proxy({}, { get() { throw Error('unreadable input'); } }))).toBe(false);
    expect(trustedRecovery.trustedAcceptOwesRedTeam({ ...input, comments: new Proxy([], { get() { throw Error('unreadable'); } }) })).toBe(false);
    for (const loopPayload of [null, {}, { verdict: null }, { verdict: 'changes' }, { ...input.loopPayload, carriedFrom: head }]) {
      expect(trustedRecovery.trustedAcceptOwesRedTeam({ ...input, loopPayload })).toBe(false);
    }
  }));
  it.each([
    [head, null, true], ['b'.repeat(40), null, false], ['a', null, false], ['A'.repeat(40), null, false],
    [42, null, false], [null, null, false], [head, 'b'.repeat(40), false],
  ])('policy flag %j carried %j owes=%s', (trustedAcceptHead, carriedFrom, expected) => {
    expect(redTeamOwedFor({ ...payload(), verdict: { verdict: 'changes' }, trustedAcceptHead, carriedFrom })).toBe(expected);
  });
  it.each([['accept', true], ['needs-human', false], ['prevention-outstanding', false]])('leaves %s policy unchanged', (verdict, expected) => {
    expect(redTeamOwedFor({ ...payload(), verdict: { verdict }, trustedAcceptHead: head })).toBe(expected);
  });
});

describe('accepted never started later-hold escalation', () => {
  it.each([true, false])('guardedSkip preserves skip and escalates only with review:accepted=%s', labelled => {
    const row = decide({ rawPrs: [{ number: pr, headRefOid: head, labels: labelled ? ['review:accepted'] : [],
      reviews: [], comments: [chainAccept(head), { body: 'Do not merge', author: { login: 'human' } }] }],
      readEvidence: () => ({ ok: false, reason: 'review-unfinished' }), headNeverReviewed: () => true,
      readStatus: () => null, readReviewRuns: () => [], readCarry: () => null, readSeal: () => null,
      readCarriedCheck: () => false, readHeadFiles: () => ({ ok: false }) });
    expect(row).toMatchObject({ action: 'skip', why: 'later verdict or hold supersedes acceptance' });
    expect(row.escalate === true).toBe(labelled);
  });
});

describe('unfinished CI-held record retry', () => {
  const saved = (attempts = 1, error = 'review held: CI still pending on reviewed head', counters = {}) => reviewRunEvidence({
    id: 'review-pr-ci-held', op: 'review-pr', pending: { kind: 'effect', step: 'record' },
    findings: { read: { repo, pr, netBasis: { rev: head } } },
    stepTimings: [{ step: 'read', startedAt: new Date(1).toISOString() }],
    effects: [{ type: 'review.label-swap', status: 'failed', error, unknownAttempts: attempts }],
    ...counters,
  });
  const options = (row = saved(), max = 3) => ({
    readEvidence: () => ({ ok: false, reason: 'review-unfinished' }), headNeverReviewed: () => false,
    readReviewRuns: () => [row], setting: { enabled: true, retryCooldownMin: 30, ciHeldRecordRetryMax: max },
  });
  it.each([1, 3])('dispatches a bounded resume at attempt %s', attempts => {
    const o = runFixture(options(saved(attempts)));
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review',
      why: 'unfinished review is held only on pending CI at record; resume it (bounded)' });
    expect(o.dispatch).toHaveBeenCalledWith({ repo, pr, expectedHead: head });
  });
  it.each([
    ['off at zero', () => options(saved(), 0)],
    ['exceeds bound', () => options(saved(4))],
    ['resume budget exhausted', () => options({ ...saved(), ciHeldRecordRetry: { attempts: 1, resumeAttempts: RESUME_MAX_ATTEMPTS } })],
    ['resume budget exceeded', () => options({ ...saved(), ciHeldRecordRetry: { attempts: 1, resumeAttempts: RESUME_MAX_ATTEMPTS + 1 } })],
    ['old projection missing resume evidence', () => options({ ...saved(), ciHeldRecordRetry: { attempts: 1 } })],
    ['non-CI failure', () => options(saved(1, 'network timeout'))],
    ['operator wake', () => ({ ...options(), rawPrs: [{ number: pr, headRefOid: head, reviews: [],
      comments: [{ body: 'fresh review', createdAt: new Date(2).toISOString(), author: { login: 'chalbert', ...gqlAccount('chalbert') } }] }] })],
  ])('escalates review-unfinished for %s without dispatch', (_, make) => {
    const o = runFixture(make());
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it.each(['recordEffectResumeAttempts', 'unknownAttempts'].flatMap(field =>
    ['corrupt', -1, 1.5, null, Number.MAX_SAFE_INTEGER + 1].map(value => [field, value])))(
    'escalates review-unfinished without dispatch for malformed %s=%s (null is persisted NaN)', (field, value) => {
      const row = field === 'unknownAttempts' ? saved(value) : saved(1, undefined, { [field]: value });
      const o = runFixture(options(row));
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  it('retains the early unreadable-thread hold without dispatch', () => {
    const o = runFixture({ ...options(), rawPrs: [{ number: pr, headRefOid: head, reviews: [], comments: null }] });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'PR comments unreadable' });
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it('keeps the dispatch retry cooldown for CI-held records', () => {
    const o = options();
    const first = decide(o);
    expect(first.action).toBe('review');
    expect(decide({ ...o, lastDispatch: new Map([[`${repo}#${pr}@${head}`, 2_000_000]]) }).action).toBe('skip');
  });
});

describe('unfinished retryable record effect', () => {
  const options = (rows) => ({ readEvidence: () => ({ ok: false, reason: 'review-unfinished' }),
    headNeverReviewed: () => false, readReviewRuns: () => rows });
  const row = { id: 'review-pr-retry', repo, pr, head, startedAt: 1, completedAt: 2, retryableRecordEffect: true };
  it('dispatches review to resume the retryable run', () => {
    const o = runFixture(options([row]));
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review',
      why: 'unfinished review has only a retryable pre-write effect; resume it' });
    expect(o.dispatch).toHaveBeenCalledWith({ repo, pr, expectedHead: head });
  });
  it.each([
    ['not retryable', [{ ...row, retryableRecordEffect: false }]],
    ['other head', [{ ...row, head: 'b'.repeat(40) }]],
    ['other PR', [{ ...row, pr: pr + 1 }]],
    ['newer hold', [row, { ...row, id: 'newer', startedAt: 3, completedAt: 4, retryableRecordEffect: false }]],
    ['missing evidence', []],
  ])('escalates %s', (_, rows) => {
    expect(decide(options(rows))).toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
  });
  it('a non-retryable unfinished run escalates and never dispatches a review (so review-loop-cli is not reached)', () => {
    const o = runFixture(options([{ ...row, retryableRecordEffect: false }]));
    const out = runRedTeamOnSkip(o).rows[0];
    expect(out).toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  // PR #6784 self-review: this caller must read the thread like review-loop-cli does, or it dispatches a "resume" that
  // the CLI turns into a fresh panel past this function's guards.
  it.each([
    ['a newer operator comment', [{ body: 'run a fresh review', createdAt: new Date(2).toISOString(), author: { login: 'chalbert', ...gqlAccount('chalbert') } }]],
    ['an unreadable thread', null],
  ])('never resumes the record retry over %s', (_, comments) => {
    const o = runFixture({ ...options([row]), rawPrs: [{ number: pr, headRefOid: head, comments, reviews: [] }] });
    const out = runRedTeamOnSkip(o).rows[0];
    expect(out.why).not.toBe('unfinished review has only a retryable pre-write effect; resume it');
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it('still resumes over an older operator comment', () => {
    const comments = [{ body: 'earlier note', createdAt: new Date(0).toISOString(), author: { login: 'chalbert', ...gqlAccount('chalbert') } }];
    expect(decide({ ...options([row]), rawPrs: [{ number: pr, headRefOid: head, comments, reviews: [] }] }))
      .toMatchObject({ action: 'review', why: 'unfinished review has only a retryable pre-write effect; resume it' });
  });
  it('keeps unreadable evidence held', () => {
    expect(decide({ ...options([]), readReviewRuns: () => { throw Error('unreadable'); } }))
      .toMatchObject({ action: 'skip', why: 'review-unfinished', escalate: true });
  });
  it('honours the dispatch cooldown', () => {
    expect(decide({ ...options([row]), lastDispatch: new Map([[`${repo}#${pr}@${head}`, 2_000_000]]) }))
      .toMatchObject({ action: 'skip', why: 'retry cooldown active' });
  });
});

describe('unfinished-review exception requires proven owner death', () => {
  const now = Date.parse('2026-11-13T12:00:00Z'), deadlineMs = 7_200_000;
  const birth = '2026-11-13T01:00:00Z';
  function plan({ exception = true, foreign = false, age = deadlineMs + 1,
    isAlive = () => false, readPidStart = () => birth, deadline = deadlineMs,
    raw = {}, marker = null, omitDeadline = false, deathReason } = {}) {
    return planRedTeamRecovery({ head, newest: payload(), seats: [],
      ...(exception ? { unfinishedReviewException: true } : {}), statusAt: now - age,
      rawWriter: { sha256: 'writer', parsed: { status: 'running', host: foreign ? 'other' : 'here',
        pidNamespace: 'ns', pid: 123, pidStart: birth, ...raw } },
      evidenceSha256: 'evidence', markers: { redispatch: marker } },
    { now, deadlineMs: omitDeadline ? undefined : deadline, env: {}, setting: { enabled: true, retryCooldownMin: 30 },
      probe: { host: 'here', namespace: 'ns', isAlive, readPidStart, deathReason } });
  }

  it.each([true, false])('preserves observed zombie death with unfinished-review exception %s', exception => {
    expect(plan({ exception, deathReason: () => 'zombie' }))
      .toMatchObject({ abandon: true, deathReason: 'zombie' });
  });

  it.each([
    ['throws', () => { throw Error('unreadable'); }],
    ['undefined', () => undefined], ['null', () => null],
  ])('holds an old local owner when its existence probe %s', (_name, isAlive) => {
    expect(plan({ isAlive })).toMatchObject({ mode: 'skip' });
    expect(plan({ exception: false, isAlive })).toMatchObject({ abandon: true });
  });

  // The production probe's existence check: only ESRCH proves absence. Any other kill(0) failure is unknown
  // and must hold the owner, never read as death (PR #6784 review).
  it.each([
    ['EINVAL', Object.assign(Error('invalid'), { code: 'EINVAL' })],
    ['an error with no code', Error('unreadable')],
    ['a non-Error throw', 'unreadable'],
  ])('production probe holds the owner when kill(0) fails with %s', (_name, thrown) => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => { throw thrown; });
    try {
      const probe = recoveryProbe({ identity: () => { throw Error('identity must not run'); } });
      expect(() => probe.isAlive(123)).toThrow();
      expect(probe.deathReason(123)).not.toBe('gone');
      const held = plan({ isAlive: probe.isAlive, deathReason: probe.deathReason });
      expect(held).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
      expect(held).not.toHaveProperty('deathReason');
      expect(plan({ foreign: true, isAlive: probe.isAlive, deathReason: probe.deathReason })).toMatchObject({ mode: 'skip' });
    } finally { kill.mockRestore(); }
  });

  it.each([
    ['ESRCH', 'ESRCH', false],
    ['EPERM', 'EPERM', true],
  ])('production probe reads kill(0) %s as positive existence evidence', (_name, code, exists) => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => { throw Object.assign(Error(code), { code }); });
    try {
      const probe = recoveryProbe({ identity: () => ({ alive: true, reason: 'match' }) });
      expect(probe.isAlive(123)).toBe(exists);
      if (!exists) {
        expect(probe.deathReason(123)).toBe('gone');
        expect(plan({ isAlive: probe.isAlive, deathReason: probe.deathReason }))
          .toMatchObject({ abandon: true, deathReason: 'gone' });
      } else expect(plan({ isAlive: probe.isAlive, deathReason: probe.deathReason })).toMatchObject({ mode: 'skip', why: 'owner live' });
    } finally { kill.mockRestore(); }
  });

  // The exception may only probe a pid that belongs to this pid namespace and is a real pid. A record from another
  // namespace, or with an invalid pid, must hold without probing: a dead-looking probe there proves nothing (PR #6784
  // advisory). Each case is old enough, and its probe reports death, so only the reject clause keeps it held.
  it.each([
    ['a same-host record from another pid namespace', { foreign: false, raw: { pidNamespace: 'other' } }],
    ['a foreign record from another pid namespace', { foreign: true, raw: { pidNamespace: 'other' } }],
    ['a record with no host', { raw: { host: undefined } }],
    ['a record with an empty host', { raw: { host: '' } }],
    ['pid 0', { raw: { pid: 0 } }],
    ['a negative pid', { raw: { pid: -1 } }],
    ['a fractional pid', { raw: { pid: 1.5 } }],
    ['a string pid', { raw: { pid: '123' } }],
    ['a missing pid', { raw: { pid: undefined } }],
    ['a null pid', { raw: { pid: null } }],
    ['a NaN pid', { raw: { pid: NaN } }],
    ['a foreign record with pid 0', { foreign: true, raw: { pid: 0 } }],
  ])('holds %s without probing it', (_name, opts) => {
    const isAlive = vi.fn(() => false);
    expect(plan({ ...opts, isAlive })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    expect(isAlive).not.toHaveBeenCalled();
  });

  it.each([
    ['a local record', {}],
    ['a foreign record with no recorded namespace', { foreign: true, raw: { pidNamespace: undefined } }],
  ])('controls: recovers %s with a valid pid proven dead', (_name, opts) => {
    const isAlive = vi.fn(() => false);
    expect(plan({ ...opts, isAlive })).toMatchObject({ abandon: true });
    expect(isAlive).toHaveBeenCalledWith(123);
  });

  it.each([1_800_001, deadlineMs - 1, deadlineMs])('holds a dead foreign PID with record age %i', age => {
    expect(plan({ foreign: true, age })).toMatchObject({ mode: 'skip' });
    expect(plan({ exception: false, foreign: true, age })).toMatchObject({ abandon: true });
  });

  it('requires the default two-hour deadline when no deadline is supplied', () => {
    expect(plan({ foreign: true, age: 1_800_001, omitDeadline: true })).toMatchObject({ mode: 'skip' });
    expect(plan({ foreign: true, omitDeadline: true })).toMatchObject({ abandon: true });
  });

  it('honors a supplied stale-run deadline for foreign records', () => {
    expect(plan({ foreign: true, age: deadlineMs + 1, deadline: 2 * deadlineMs })).toMatchObject({ mode: 'skip' });
  });

  it.each([
    ['dead PID', () => false, () => null],
    ['verified birth mismatch', () => true, () => 'different-birth'],
  ])('recovers a foreign record older than the deadline with %s', (_name, isAlive, readPidStart) => {
    expect(plan({ foreign: true, isAlive, readPidStart })).toMatchObject({ abandon: true });
  });

  it.each([
    ['throwing existence probe', () => { throw Error('unreadable'); }, () => birth],
    ['unknown existence probe', () => undefined, () => birth],
    ['live PID', () => true, () => birth],
    ['unreadable birth', () => true, () => null],
    ['empty birth', () => true, () => ''],
    ['throwing birth probe', () => true, () => { throw Error('unreadable'); }],
  ])('holds an old foreign record with %s despite an old pidStart', (_name, isAlive, readPidStart) => {
    expect(plan({ foreign: true, isAlive, readPidStart })).toMatchObject({ mode: 'skip' });
  });

  it.each([NaN, Infinity, 0])('holds an unreadable foreign statusAt (%s)', statusAt => {
    expect(plan({ foreign: true, age: now - statusAt })).toMatchObject({ mode: 'skip' });
  });

  // The daemon's abandonment rewrites the status file (fresh mtime). The dispatched job re-plans at admission, so the
  // bound marker must carry the owner's pre-rewrite age or the job refuses for a whole extra deadline (PR #6784 review).
  it('a bound abandonment keeps the owner age it was proven at, so the dispatched job can admit it', () => {
    const raw = { staleAbandoned: { at: '2026-11-13T12:00:00Z' } };
    const marker = { writer: 'writer', evidence: 'evidence', abandonedAt: '2026-11-13T12:00:00Z', ownerStatusAt: now - deadlineMs - 1 };
    expect(plan({ foreign: true, age: 0, raw, marker })).toMatchObject({ mode: 'fresh', abandon: false });
    // The owner age must itself be past the deadline, bound to this writer and evidence, and the pid still dead.
    expect(plan({ foreign: true, age: 0, raw, marker: { ...marker, ownerStatusAt: now - 1_800_001 } })).toMatchObject({ mode: 'skip' });
    expect(plan({ foreign: true, age: 0, raw, marker: { ...marker, evidence: 'other' } })).toMatchObject({ mode: 'skip' });
    expect(plan({ foreign: true, age: 0, raw, marker: { ...marker, ownerStatusAt: 'old' } })).toMatchObject({ mode: 'skip' });
    expect(plan({ foreign: true, age: 0, raw, marker, isAlive: () => true })).toMatchObject({ mode: 'skip' });
    expect(plan({ foreign: true, age: 0, raw, marker, isAlive: () => { throw Error('unknown'); } })).toMatchObject({ mode: 'skip' });
  });

  it('does not bypass the foreign record deadline for a bound abandonment marker', () => {
    expect(plan({ foreign: true, age: 1_800_001, raw: { staleAbandoned: true },
      marker: { writer: 'writer', evidence: 'evidence' } })).toMatchObject({ mode: 'skip' });
  });
});

describe('#6345 — resume a stored needs-human review after its refused referrals are ruled', () => {
  function parkedFixture(kind = 'ruled') {
    const id = 'review-pr-stale-referral-trigger';
    const body = '<!-- authored-by-actor: author -->';
    const at = '2026-11-06T13:25:00Z';
    const referrals = ['first defect', 'second defect'].map(summary => {
      const original = { summary, verdict: 'CONFIRMED', impactIfUnfixed: 'broken' };
      return { key: referralFindingKey('judge', original), seat: 'judge', original, finding: normalizeFinding(original) };
    });
    const record = { version: 1, repo, pr, head, runId: id,
      reviewer: mandatoryReferralReviewer(id), authorBody: body, attempted: true, referrals, rulings: [] };
    const run = newRunRecord({ id, op: 'review-pr', input: { repo, pr } });
    run.findings = {
      read: { repo, pr, netBasis: { rev: head } },
      mandatoryReferrals: { applied: true, effects: [{ type: 'review.mandatory-referrals', status: 'applied',
        result: { records: [record], pending: referrals.map(f => f.key) } }] },
      referralVerdict: { verdict: 'needs-human', pendingReferrals: referrals.map(f => f.key), referrals },
    };
    run.verdict = run.findings.referralVerdict;
    run.pending = null;
    run.refusedStage = 'stageVerdict';
    run.stepTimings = [
      { step: 'read', startedAt: '2026-11-06T13:20:00Z', finishedAt: '2026-11-06T13:21:00Z' },
      { step: 'advise', startedAt: '2026-11-06T13:22:00Z', finishedAt: '2026-11-06T13:23:00Z' },
      { step: 'stageVerdict', startedAt: '2026-11-06T13:24:00Z' },
    ];
    const comments = [{ body: renderReferralRecord(record), author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
    if (kind !== 'unruled referral') comments.push({
      body: buildOperatorRulingComment({ version: 1, repo, pr,
        head: kind === 'ruling for other head' ? 'b'.repeat(40) : head,
        rulings: referrals.slice(0, kind === 'partial rulings' ? 1 : 2).map(f => ({
          runId: kind === 'ruling for other run' ? 'review-pr-other' : id, key: f.key,
          result: kind === 'unreadable referral card' ? 'card' : 'not-real',
          ...(kind === 'unreadable referral card' ? { card: 'we:backlog/9999999-missing-referral-card.md' } : {}),
        })), actor: 'chalbert', channel: 'terminal', reason: 'verified ruling', at, clearerId: 'operator-session' }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: at,
    });
    const projected = reviewRunEvidence(run);
    expect(projected).toMatchObject({ id, repo, pr, head, parked: true, referralStageRefused: true,
      pending: referrals.map(f => f.key) });
    const why = 'review paused: 2 referrals need a ruling; it resumes on a new push, a ruling, or a send-back';
    // The production shape (notifyReferralHoldNotice): why + findings block + episode marker.
    const findings = '\n\nWaiting on your ruling (block, card or not-real):\n- `scripts/x.mjs:1` — first defect\n- `no file` — second defect';
    const marker = '\n\n<!-- review-referral-hold: 0123456789abcdef -->';
    const notice = `${why}${findings}${marker}`;
    if (/pause notice/.test(kind)) comments.push({ body: notice, author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z' });
    // The daemon sometimes posts under the operator's own credential; the producer's dedupe trusts that author too.
    if (kind === 'notice posted under the operator credential') comments.push({ body: notice, author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) }, createdAt: '2026-11-06T13:26:00Z' });
    if (kind === 'bare notice without episode marker') comments.push({ body: why, author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z' });
    if (/notice with persistence detail/.test(kind)) comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `${why}\n\nReferral persistence failed; the next bounded retry is at 2026-11-06T14:00:00.000Z.${marker}` });
    // Finding summaries are interpolated into the notice, so one may quote the persistence phrases without being that detail.
    if (kind === 'a finding summary quoting "Referral persistence failed"') comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `${why}\n\nWaiting on your ruling (block, card or not-real):\n- \`scripts/x.mjs:1\` — Referral persistence failed; the next bounded retry is at 2026-11-06T14:00:00.000Z is quoted\n- \`no file\` — second defect${marker}` });
    if (kind === 'a finding summary quoting "Referral persistence retries are exhausted"') comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `${why}\n\nWaiting on your ruling (block, card or not-real):\n- \`scripts/x.mjs:1\` — Referral persistence retries are exhausted; waiting for a new event.\n- \`no file\` — second defect${marker}` });
    if (/findings block then real exhausted detail/.test(kind)) comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `${why}${findings}\n\nReferral persistence retries are exhausted; waiting for a new event.${marker}` });
    if (/findings block then real failed detail/.test(kind)) comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `${why}${findings}\n\nReferral persistence failed; the next bounded retry is at 2026-11-06T14:00:00.000Z.${marker}` });
    // The retries-spent notice as the producer posts it: its own lead, the findings block, the exhausted detail, the marker.
    if (/exhausted-lead notice/.test(kind)) comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z',
      body: `review paused: 2 referrals could not be persisted and the automatic retries are spent; it resumes on a new push or an operator reply${findings}\n\nReferral persistence retries are exhausted; waiting for a new event.${marker}` });
    if (kind === 'persist-exhausted notice') comments.push({ body: 'review paused: 2 referrals could not be persisted and the automatic retries are spent; it resumes on a new push or an operator reply',
      author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z' });
    if (kind === 'notice from another author') comments.push({ body: notice, author: { login: 'stranger' }, createdAt: '2026-11-06T13:26:00Z' });
    if (kind === 'other hold comment') comments.push({ body: '🛑 conveyor fix — stood down', author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-06T13:26:00Z' });
    // The production parked run need not carry red-team:pending: "only review:pending" pins that label set.
    const onlyReviewPending = /only review:pending/.test(kind);
    const labels = [...(onlyReviewPending ? [] : ['red-team:pending']), ...(/review:pending/.test(kind) ? ['review:pending'] : []),
      ...(/review:human/.test(kind) ? ['review:human'] : [])];
    const rawPr = { number: pr, headRefOid: head, body, comments, reviews: [], labels };
    // Validate the fixture through the real shared gate, without a planner-only mock seam.
    expect(refusedReferralsAreRuled(rawPr, projected, { repo })).toBe(![
      'unruled referral', 'partial rulings', 'ruling for other head', 'ruling for other run', 'unreadable referral card',
    ].includes(kind));
    let runs = [projected];
    const loopPayload = { verdict: run.verdict, findings: { read: run.findings.read } };
    if (kind === 'no parked run') runs = [];
    // A run that still fails to persist: its persistence notices describe a live hold, so nothing resumes.
    if (/persistence still failing/.test(kind)) runs = [{ ...projected, persistenceFailed: true }];
    if (kind === 'run for other head') runs = [{ ...projected, head: 'b'.repeat(40) }];
    if (kind === 'run for other repo') runs = [{ ...projected, repo: 'other/repo' }];
    if (kind === 'run for other PR') runs = [{ ...projected, pr: pr + 1 }];
    if (kind === 'stored verdict not needs-human') loopPayload.verdict = { verdict: 'changes' };
    if (kind === 'stored review on other head') loopPayload.findings.read = { ...run.findings.read, netBasis: { rev: 'b'.repeat(40) } };
    if (kind === 'missing comments') rawPr.comments = undefined;
    if (kind === 'formal review hold') rawPr.reviews = [{ state: 'CHANGES_REQUESTED', author: { login: 'reviewer' } }];
    if (kind === 'unreadable reviews') rawPr.reviews = undefined;
    // The daemon snapshot omits formal reviews; the wrapper must fetch them itself through the reader.
    const snapshot = /daemon snapshot/.test(kind);
    if (snapshot) delete rawPr.reviews;
    const fetched = /with formal review hold/.test(kind) ? [{ state: 'CHANGES_REQUESTED', author: { login: 'reviewer' } }] : [];
    return runFixture({ rawPrs: [rawPr], readReviews: vi.fn(() => {
      if (/reader throws/.test(kind)) throw new Error('offline');
      return snapshot ? fetched : rawPr.reviews;
    }), readEvidence: () => ({ loopPayload, inFlight: false,
      queued: false, recorded: false, seatRecorded: false }),
    readReviewRuns: vi.fn(() => {
      if (kind === 'unreadable run reader') throw new Error('run evidence unreadable');
      return runs;
    }) });
  }

  it('dispatches one full review for an already-reviewed needs-human head whose refused referrals are all ruled', () => {
    const o = parkedFixture();
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review', head,
      why: 'stored review needs-human only on referrals now ruled; resume the parked run' });
    expect(o.readReviewRuns).toHaveBeenCalled();
    expect(o.dispatch).toHaveBeenCalledTimes(1);
    expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head });
  });

  it.each([
    'pause notice', 'review:pending label', 'pause notice and review:pending label', 'notice posted under the operator credential',
    'a finding summary quoting "Referral persistence failed"', 'a finding summary quoting "Referral persistence retries are exhausted"',
    // Persistence recovered (the newest run no longer fails to persist) and every referral is ruled: the old notices are stale.
    'recovered persistence, stale notice with persistence detail',
    'recovered persistence, stale findings block then real failed detail',
    'recovered persistence, stale findings block then real exhausted detail',
    'recovered persistence, stale exhausted-lead notice',
  ])('resumes when the parked run carries its own settled marks: %s', kind => {
    const o = parkedFixture(kind);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review', head,
      why: 'stored review needs-human only on referrals now ruled; resume the parked run' });
    expect(o.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    'only review:pending label, daemon snapshot without reviews',
    'only review:pending label and pause notice, daemon snapshot without reviews',
  ])('fetches the missing formal reviews itself and resumes: %s', kind => {
    const o = parkedFixture(kind);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review', head,
      why: 'stored review needs-human only on referrals now ruled; resume the parked run' });
    expect(o.readReviews).toHaveBeenCalledOnce();
    expect(o.readReviews).toHaveBeenCalledWith({ repo, pr });
    expect(o.rawPrs[0]).not.toHaveProperty('reviews');
    expect(o.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    'only review:pending label, daemon snapshot with formal review hold',
    'only review:pending label, daemon snapshot, reader throws',
  ])('fails closed when the fetched formal reviews hold or are unreadable: %s', kind => {
    const o = parkedFixture(kind);
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(o.readReviews).toHaveBeenCalledOnce();
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    'persist-exhausted notice', 'notice from another author', 'bare notice without episode marker', 'other hold comment', 'review:human label',
    'pause notice and review:human label',
    'persistence still failing, findings block then real failed detail',
    'persistence still failing, findings block then real exhausted detail',
    'persistence still failing, exhausted-lead notice',
    'persistence still failing, pause notice',
  ])('fails closed: a hold that is not the settled referral pause still skips: %s', kind => {
    const o = parkedFixture(kind);
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    'unruled referral', 'partial rulings', 'ruling for other head', 'ruling for other run',
    'unreadable run reader', 'no parked run', 'stored verdict not needs-human',
    'run for other head', 'run for other repo', 'run for other PR', 'stored review on other head',
    'unreadable referral card', 'missing comments', 'formal review hold', 'unreadable reviews',
  ])('fails closed: %s skips without dispatch', kind => {
    const o = parkedFixture(kind);
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.lastDispatch.size).toBe(0);
  });

  it('fails closed: an older ruled run does not mask a newer same-head run that is not ruled', () => {
    const o = parkedFixture();
    const [ruledRun] = o.readReviewRuns();
    // The newer run owes a key no referral record on this head carries, so it is genuinely unruled.
    o.readReviewRuns = vi.fn(() => [{ ...ruledRun, startedAt: 1 },
      { ...ruledRun, id: 'review-pr-newer', startedAt: 2, pending: [...ruledRun.pending, 'judge:unrecorded-newer-defect'] }]);
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  it('shares the full-review per-head retry cooldown', () => {
    const o = parkedFixture();
    o.lastDispatch.set(`${repo}#${pr}@${head}`, o.now() - 1);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'retry cooldown active' });
    expect(o.dispatch).not.toHaveBeenCalled();
  });
});

describe('R100 — #5910 accepted stored review does not owe a red team', () => {
  const storedHead = '682e81b3ae1c'.padEnd(40, '0'), storedPr = 5910;
  function storedFixture(over = {}) {
    return fixture({
      refusals: [{ kind: 'already-reviewed-head', prNumber: storedPr, headSha: storedHead }],
      // This R100 fixture previously had only a label; a real accepted head needs its trusted accept comment.
      rawPrs: [{ number: storedPr, headRefOid: storedHead, labels: ['review:accepted'], reviews: [],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${storedHead} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }] }],
      readEvidence: () => ({ loopPayload: {
        verdict: { verdict: 'needs-human', humanRequired: false },
        findings: { read: { netBasis: { rev: storedHead },
          diffText: 'diff --git a/backlog/5910-card.md b/backlog/5910-card.md\n+update',
          netChangedFiles: ['backlog/5910-card.md'], netRenameSources: [] } },
      } }),
      ...over,
    });
  }
  function storedRun(over = {}) {
    const f = storedFixture();
    const evidence = f.readEvidence();
    evidence.loopPayload.verdict = { verdict: 'accept' };
    evidence.seatRecorded = false;
    evidence.status = { status: 'finished', result: 'not-owed' };
    return runFixture({ ...f, readEvidence: () => evidence,
      readStatus: () => ({ status: 'finished', result: 'not-owed' }),
      plan: { refusals: f.refusals }, now: () => f.now, ...over });
  }

  it.each([['review:accepted'], [{ name: 'review:accepted' }]].map(labels => [labels]))(
    'refuses historical non-accepting stored review despite accepted labels %j', labels => {
      const f = storedFixture(); f.rawPrs[0].labels = labels;
      expect(planRedTeamOnSkip(f)).toEqual([{ prNumber: storedPr, head: storedHead,
        action: 'skip', why: 'stored review does not owe a red team' }]);
    });

  it.each([[false, 'clear'], [true, 'skip']])(
    'a not-owed answer to a trusted-accept pass is never cleared later from the stored review (flagged %s)', (flagged, action) => {
      const f = storedFixture(), evidence = f.readEvidence();
      evidence.loopPayload.verdict = { verdict: 'accept' };
      evidence.seatRecorded = false;
      const status = { status: 'finished', result: 'not-owed',
        loopPayload: { ...evidence.loopPayload, ...(flagged ? { trustedAcceptHead: storedHead } : {}) } };
      evidence.status = status;
      expect(planRedTeamOnSkip({ ...f, readEvidence: () => evidence, readStatus: () => status })[0]).toMatchObject({ action });
    });

  // A red-team-only job on a prevention-outstanding stored verdict returns `red-team-not-owed` before it writes any
  // status (review-job.mjs), so the planner must never dispatch it: it would re-run the same no-op each cooldown.
  const judgeAcceptedFixture = (labels, evidenceOver = {}) => {
    const f = storedFixture(); const rev = storedHead;
    f.rawPrs[0].labels = labels;
    f.readEvidence = () => ({ loopPayload: { verdict: { verdict: 'prevention-outstanding' },
      findings: { read: { netBasis: { rev } } } }, recorded: false, seatRecorded: false, inFlight: false, queued: false,
    ...evidenceOver });
    return f;
  };

  it('clears pending directly for a judge-accepted head with no red-team state, never dispatching a no-op job (#6438 deadlock)', () => {
    const [row] = planRedTeamOnSkip(judgeAcceptedFixture(['ready-to-merge', 'review:accepted', 'red-team:pending']));
    expect(row).toMatchObject({ action: 'clear', why: 'not owed (stored review)' });
    expect(row.action).not.toBe('dispatch');
  });

  it('does not clear a judge-accepted head without a pending label (no new policy-clear comment for settled heads)', () => {
    const [row] = planRedTeamOnSkip(judgeAcceptedFixture(['ready-to-merge', 'review:accepted']));
    expect(row.action).toBe('skip');
  });

  it('does not clear a prevention-outstanding head whose accept label has no provable accept comment', () => {
    const f = judgeAcceptedFixture(['ready-to-merge', 'review:accepted', 'red-team:pending']);
    f.rawPrs[0].comments = [];
    expect(planRedTeamOnSkip(f)[0].action).toBe('skip');
  });

  it('does not clear a judge-accepted head without the review:accepted label', () => {
    const f = judgeAcceptedFixture(['ready-to-merge', 'red-team:pending']);
    expect(planRedTeamOnSkip(f)[0].action).toBe('skip');
  });

  it.each([
    ['a recorded red-team run', { recorded: true }],
    ['a recorded seat', { seatRecorded: true }],
    ['an in-flight pass', { inFlight: true }],
    ['a queued pass', { queued: true }],
  ])('does not clear a judge-accepted head with %s', (_name, evidenceOver) => {
    const f = judgeAcceptedFixture(['ready-to-merge', 'review:accepted', 'red-team:pending'], evidenceOver);
    expect(planRedTeamOnSkip(f)[0].action).toBe('skip');
  });

  it.each([
    ['running', { status: 'running' }],
    ['failed', { status: 'finished', result: { status: 'failed' } }],
    ['deferred by cap', { status: 'finished', result: { status: 'not-owed', deferredByCap: true } }],
  ])('does not clear a judge-accepted head whose red-team status is %s', (_name, status) => {
    const f = judgeAcceptedFixture(['ready-to-merge', 'review:accepted', 'red-team:pending'], { status });
    f.readStatus = () => status;
    expect(planRedTeamOnSkip(f)[0].action).not.toBe('clear');
  });

  // Each conjunct of the judge-accepted clear gate, flipped one at a time: the planner must neither clear nor dispatch.
  const pendingLabels = ['ready-to-merge', 'review:accepted', 'red-team:pending'];
  const acceptComment = (sha = storedHead) => ({ body: `✅ review — accepted\n<!-- reviewed-sha: ${sha} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
  it.each([
    ['a later hold comment after the accept', f => { f.rawPrs[0].comments.push({ body: '🔁 review — changes requested', author: { login: 'web-everything', ...gqlAccount('web-everything') } }); }],
    ['an accept comment for a different head', f => { f.rawPrs[0].comments = [acceptComment('b'.repeat(40))]; }],
    ['unreadable formal reviews', f => { f.rawPrs[0].reviews = null; }],
    ['a formal changes-requested review', f => { f.rawPrs[0].reviews = [{ state: 'CHANGES_REQUESTED', commit: { oid: storedHead }, author: { login: 'someone' } }]; }],
    ['a blocking review:changes label', f => { f.rawPrs[0].labels = [...pendingLabels, 'review:changes']; }],
    ['a blocking review:human label', f => { f.rawPrs[0].labels = [...pendingLabels, 'review:human']; }],
    ['a blocking red-team:blocked label', f => { f.rawPrs[0].labels = [...pendingLabels, 'red-team:blocked']; }],
  ])('refuses to clear or dispatch a judge-accepted head with %s', (_name, mutate) => {
    const f = judgeAcceptedFixture(pendingLabels); mutate(f);
    expect(planRedTeamOnSkip(f)[0].action).toBe('skip');
  });

  it('refuses to clear a judge-accepted head when the red-team status is finished not-owed but the accept is not provable', () => {
    const status = { status: 'finished', result: 'not-owed' };
    const f = judgeAcceptedFixture(pendingLabels, { status }); f.rawPrs[0].comments = []; f.readStatus = () => status;
    expect(planRedTeamOnSkip(f)[0].action).toBe('skip');
  });

  it('refuses to clear when only the live status read shows red-team state (evidence status absent)', () => {
    const f = judgeAcceptedFixture(pendingLabels); f.readStatus = () => ({ status: 'running' });
    expect(planRedTeamOnSkip(f)[0].action).not.toBe('clear');
  });

  it.each(['recorded', 'seatRecorded'])('does not treat an omitted %s as proof the head never ran (explicit-false contrast)', key => {
    const omitted = judgeAcceptedFixture(pendingLabels);
    const evidence = { loopPayload: { verdict: { verdict: 'prevention-outstanding' }, findings: { read: { netBasis: { rev: storedHead } } } },
      recorded: false, seatRecorded: false, inFlight: false, queued: false };
    delete evidence[key];
    omitted.readEvidence = () => evidence;
    // Whatever the planner does with an omitted flag, it must never dispatch the known no-op red-team job.
    expect(planRedTeamOnSkip(omitted)[0].action).not.toBe('dispatch');
  });

  it('clears pending for a judge-accepted head whose red team already finished not-owed (#6438 live state)', () => {
    const f = storedFixture(); const rev = storedHead;
    f.rawPrs[0].labels = ['ready-to-merge', 'review:accepted', 'red-team:pending'];
    const status = { status: 'finished', result: 'not-owed' };
    f.readEvidence = () => ({ loopPayload: { verdict: { verdict: 'prevention-outstanding' },
      findings: { read: { netBasis: { rev } } } }, recorded: false, seatRecorded: false, inFlight: false, queued: false, status });
    f.readStatus = () => status;
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'clear' });
  });

  it.each(['inFlight', 'queued'])('skips an accepted not-owed review while %s', key => {
    const f = storedFixture(), evidence = { ...f.readEvidence(), [key]: true };
    f.readEvidence = () => evidence;
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'red-team pass in flight' });
  });

  it('skips an accepted not-owed review with a prior error status row', () => {
    const readStatus = vi.fn(() => ({ status: 'finished', head: storedHead, result: 'error' }));
    expect(planRedTeamOnSkip(storedFixture({ readStatus }))[0])
      .toMatchObject({ action: 'skip', why: 'stored review does not owe a red team' });
    expect(readStatus).toHaveBeenCalledWith({ repo, pr: storedPr, head: storedHead });
  });

  it('skips an accepted not-owed review with recorded red-team evidence', () => {
    const f = storedFixture(), evidence = { ...f.readEvidence(), recorded: true };
    f.readEvidence = () => evidence;
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'stored review does not owe a red team' });
  });

  it('fails closed when prior status is unreadable for an accepted not-owed review', () => {
    const f = storedFixture({ readStatus: () => { throw Error('unreadable'); } });
    expect(planRedTeamOnSkip(f)[0])
      .toMatchObject({ action: 'skip', why: 'red-team evidence unreadable; inspect stored evidence before retrying' });
  });

  it.each([[], ['review:human'], undefined, null, 'review:accepted'].map(labels => [labels]))(
    'keeps the existing skip without readable accepted labels %j', labels => {
      const f = storedFixture(); f.rawPrs[0].labels = labels;
      expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'stored review does not owe a red team' });
    });

  it.each(['b'.repeat(40), undefined])('keeps the existing skip for a mismatched or missing stored head %j', rev => {
    const f = storedFixture(), evidence = f.readEvidence();
    evidence.loopPayload.findings.read.netBasis.rev = rev;
    f.readEvidence = () => evidence;
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'stored review does not owe a red team' });
  });

  it('fails closed on unreadable stored evidence or comments on an accepted head', () => {
    const f = storedFixture({ readEvidence: () => { throw Error('unreadable'); } });
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'red-team evidence unreadable; inspect stored evidence before retrying' });
    f.rawPrs[0].comments = undefined;
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'PR comments unreadable' });
  });

  it('default settlement posts the head-bound reasoned marker once without consuming dispatch capacity', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-stored-clear-'));
    const take = vi.fn(), log = vi.fn();
    const o = storedRun({ env: { WE_SHARED_RUNS_DIR: join(dir, 'runs') }, log,
      capacity: { lanes: 0, budget: { left: 0 }, remainingStarts: 0, take } });
    runGhSync.mockImplementation((_args, options) => {
      o.rawPrs[0].comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    });
    try {
      expect(runRedTeamOnSkip(o)).toMatchObject({
        rows: [{ action: 'clear', why: 'not owed (stored review)' }], dispatched: [], notStarted: [],
      });
      expect(runGhSync).toHaveBeenCalledOnce();
      expect(runGhSync).toHaveBeenCalledWith([
        'pr', 'comment', String(storedPr), `--repo=${repo}`, '--body-file', '-',
      ], expect.objectContaining({ input: expect.stringContaining('not owed (stored review)') }));
      expect(o.rawPrs[0].comments.at(-1).body.split('\n')[0]).toBe(redTeamMarker(storedPr, storedHead));
      expect(redTeamForHead(o.rawPrs[0].comments, storedPr, storedHead)).toEqual({ pr: storedPr, rev: storedHead, findings: [] });
      expect(redTeamForHead(o.rawPrs[0].comments, storedPr, 'b'.repeat(40))).toBeNull();
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      expect(runGhSync).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledWith(expect.stringContaining('red team cleared'));
      expect(o.capacity).toEqual({ lanes: 0, budget: { left: 0 }, remainingStarts: 0, take });
      expect(take).not.toHaveBeenCalled();
      expect(o.dispatch).not.toHaveBeenCalled();
      expect(o.lastDispatch.size).toBe(0);
    } finally {
      runGhSync.mockReset();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // PR #6535 round 6: the stored not-owed clear runs no round either; its check precedes its comment.
  it('publishes the cleared head check before the policy-clear comment; a failed post posts nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-stored-clear-check-'));
    const order = [];
    const o = storedRun({ env: { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_GATE_SOURCE: 'both' },
      publishCheck: vi.fn(args => { order.push(['check', args]); return { ok: true }; }) });
    runGhSync.mockImplementation((args, options) => { order.push(['comment', args[0]]); o.rawPrs[0].comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } }); });
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'clear', why: 'not owed (stored review)' });
      expect(order).toEqual([['check', { repo, pr: storedPr, headSha: storedHead }], ['comment', 'pr']]);
      runGhSync.mockClear();
      const failed = storedRun({ env: { WE_SHARED_RUNS_DIR: join(dir, 'runs-2'), WE_RED_TEAM_GATE_SOURCE: 'both' }, publishCheck: vi.fn(() => ({ ok: false, reason: 'HTTP 502' })) });
      expect(runRedTeamOnSkip(failed).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('clear failed') });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(failed.syncLabels).not.toHaveBeenCalled();
      // A yield whose superseding post failed (the one fail-open case) names that detail in the row, never hides it.
      const yielded = storedRun({ env: { WE_SHARED_RUNS_DIR: join(dir, 'runs-3'), WE_RED_TEAM_GATE_SOURCE: 'both' },
        publishCheck: vi.fn(() => ({ ok: false, reason: 'policy-clear yielded to a concurrent round', detail: 'superseding in_progress not posted (HTTP 503)' })) });
      expect(runRedTeamOnSkip(yielded).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('superseding in_progress not posted (HTTP 503)') });
      expect(runGhSync).not.toHaveBeenCalled();
      // The same 80-char feed bound must not cut a comment failure's cause out of the row either.
      const cause = 'HTTP 502 from the comments endpoint after the check was published; retry owed on this head';
      runGhSync.mockImplementation(() => { throw Error(cause); });
      const commentFailed = storedRun({ env: { WE_SHARED_RUNS_DIR: join(dir, 'runs-4'), WE_RED_TEAM_GATE_SOURCE: 'both' },
        publishCheck: vi.fn(() => ({ ok: true })) });
      expect(runRedTeamOnSkip(commentFailed).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining(cause) });
    } finally {
      runGhSync.mockReset();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['policy-clear', 'already'])('retains clear for settlement outcome %s', outcome => {
    const settle = vi.fn(() => ({ outcome })), o = storedRun({ settle });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'clear', why: 'not owed (stored review)' });
    expect(settle).toHaveBeenCalledOnce();
    expect(o.syncLabels).toHaveBeenCalledOnce();
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({
      redTeam: { status: 'not-owed' }, repo, pr: storedPr, head: storedHead, readHead: storedHead,
      accepted: true, comments: o.rawPrs[0].comments, reason: 'not owed (stored review)',
    }));
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['unreadable', { unreadable: true }, 'red-team seal unreadable'],
    ['stored confirmed breaks', { breaks: ['correctness:scripts/x.mjs:1'] }, 'red-team seal holds ('],
    ['unsealed result', { unsealed: true }, 'red-team seal holds ('],
  ])('refuses stored-review clear over a %s seal without settling', (_kind, sealed, why) => {
    const settle = vi.fn(() => ({ outcome: 'policy-clear' })), o = storedRun({ settle });
    o.readSeal = vi.fn(() => sealed);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining(why) });
    expect(settle).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
    expect(o.readSeal).toHaveBeenCalledWith(expect.objectContaining({ repo, pr: storedPr, head: storedHead }));
  });

  // PR #6787 red team: the clear boundary re-reads the status itself; a seal on it holds even when the seal reader sees none.
  it.each([
    ['unreadable sealed breaks', { sealedBreaks: 'unreadable' }, 'red-team seal unreadable'],
    ['sealed confirmed breaks', { sealedBreaks: ['correctness:scripts/x.mjs:1'] }, 'red-team seal holds ('],
  ])('refuses stored-review clear when only the read status holds a %s seal', (_kind, seal, why) => {
    const settle = vi.fn(() => ({ outcome: 'policy-clear' }));
    const o = storedRun({ settle, readStatus: () => ({ status: 'finished', result: 'not-owed', ...seal }) });
    o.readSeal = vi.fn(() => null);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining(why) });
    expect(settle).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });

  it.each([
    ['throws', () => { throw Error('offline'); }, 'offline'],
    ['throws an unprintable value', () => { throw { message: { toString: null } }; }, 'unprintable error'],
    ['returns non-policy', () => ({ outcome: 'non-policy', reason: 'post failed' }), 'post failed'],
    ['returns unknown', () => undefined, 'unknown outcome'],
  ])('settlement that %s becomes a skip without throwing', (_name, settle, why) => {
    const o = storedRun({ settle });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: `clear failed: ${why}` });
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 } });
    expect(o.lastDispatch.size).toBe(0);
  });

  it('dry run preserves the clear plan without settling or spending capacity', () => {
    const settle = vi.fn(), o = storedRun({ settle, dryRun: true });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'clear', why: 'dry run (clear)' });
    expect(settle).not.toHaveBeenCalled();
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 } });
    expect(o.lastDispatch.size).toBe(0);
  });

  describe('R338 - a round-budget accept leaves a stored `changes` verdict', () => {
    const roundAccept = (result = 'not-owed', over = {}) => {
      const f = storedFixture(), evidence = f.readEvidence();
      evidence.loopPayload.verdict = { verdict: 'changes' };
      evidence.seatRecorded = false;
      evidence.status = { status: 'finished', result };
      return { ...f, readEvidence: () => evidence, readStatus: () => ({ status: 'finished', result }), ...over };
    };
    it('finished not-owed on the accepted live head clears', () => {
      expect(planRedTeamOnSkip(roundAccept())[0]).toMatchObject({ action: 'clear', why: 'not owed (stored review)' });
    });
    it.each(['owed', 'pending', 'error', 'skipped', 'ran'])('result %s stays a skip', result => {
      expect(planRedTeamOnSkip(roundAccept(result))[0]).toMatchObject({ action: 'skip' });
    });
    it('a status still running stays a skip', () => {
      const f = roundAccept();
      expect(planRedTeamOnSkip({ ...f, readStatus: () => ({ status: 'running', result: 'not-owed' }) })[0]).toMatchObject({ action: 'skip' });
    });
    it('a head change never clears', () => {
      const f = roundAccept(), moved = 'c'.repeat(40);
      f.rawPrs[0].headRefOid = moved;
      f.refusals = [{ kind: 'already-reviewed-head', prNumber: storedPr, headSha: moved }];
      expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip' });
    });
    it('is idempotent once the result comment exists', () => {
      const f = roundAccept();
      f.rawPrs[0].comments.push({ body: redTeamMarker(storedPr, storedHead), author: { login: 'web-everything', ...gqlAccount('web-everything') } });
      expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
    });
  });

  it('a red-team result already on the head keeps the existing skip and never settles', () => {
    const settle = vi.fn(), readEvidence = vi.fn(), o = storedRun({ settle, readEvidence });
    o.rawPrs[0].comments.push({ body: redTeamMarker(storedPr, storedHead), author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
    expect(settle).not.toHaveBeenCalled();
    expect(readEvidence).not.toHaveBeenCalled();
  });
});

describe('planRedTeamOnSkip — heal a previously skipped card-only head', () => {
  const cardPayload = () => {
    const loopPayload = payload();
    Object.assign(loopPayload.findings.read, { diffText: 'diff --git a/backlog/5872-card.md b/backlog/5872-card.md\n+update', netChangedFiles: ['backlog/5872-card.md'], netRenameSources: [] });
    return loopPayload;
  };
  const heal = (over = {}) => ({
    readEvidence: () => ({ loopPayload: cardPayload(), recorded: false }),
    readStatus: () => ({ status: 'finished', head, result: 'skipped', skipCardOnly: true, loopPayload: cardPayload() }),
    ...over,
  });

  it.each(['skipped', { status: 'skipped', policy: 'card-only' }])(
    'legacy string or explicit card-only object %j dispatches fresh', result => {
      expect(decide(heal({ readStatus: () => ({ status: 'finished', head, result, skipCardOnly: true, loopPayload: cardPayload() }) })))
        .toMatchObject({ action: 'dispatch', mode: 'fresh' });
    });

  // The clearance post failed, then the exemption stopped applying: the skip ran no pass, so one is still owed.
  /** A stored review that does prove no-way-in, so that only the case's own change stops the clearance. */
  const provenPayload = () => ({ verdict: { verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], securityRaised: false },
    findings: { read: { repo, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', degraded: false, hasReferralRecord: false,
      hadSecurityFinding: false, diffScored: true, netChangedFiles: ['blocks/button/button.ts'], netRenameSources: [], netBasis: { rev: head, scored: true } } } });

  it.each([
    ['the setting was switched off', { WE_RED_TEAM_SKIP_NO_WAY_IN: '0' }, provenPayload],
    ['the stored review no longer proves it', {}, cardPayload],
  ])('a no-way-in skip that can no longer be cleared dispatches fresh: %s', (_name, over, stored) => {
    const root = mkdtempSync(join(tmpdir(), 'no-way-in-retry-'));
    mkdirSync(join(root, '.conveyor'));
    writeFileSync(join(root, '.conveyor', 'run-scorecards.json'), JSON.stringify({ version: 1, records: [] }));
    try {
      const on = { WE_RED_TEAM_SKIP_NO_WAY_IN: '1', CONVEYOR_STATE_ROOT: root }, env = { ...on, ...over };
      const status = { repo, pr, status: 'finished', head, result: { status: 'skipped', policy: 'no-way-in' }, loopPayload: stored() };
      expect(trustedRecovery.redTeamSkipNeedsSettlement({ ...status, loopPayload: provenPayload() }, { env: on })).toBe(true);
      expect(trustedRecovery.redTeamSkipNeedsSettlement(status, { env })).toBe(false);
      expect(decide(heal({ env, readStatus: () => status }))).toMatchObject({ action: 'dispatch', mode: 'fresh' });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([1, 2])('card-only settlement cannot restore a spent retry count of %i', retryCount => {
    const status = { ...heal().readStatus(), retryCount };
    expect(decide(heal({ readStatus: () => status })))
      .toMatchObject({ action: 'skip', why: 'red-team retry already spent; inspect stored evidence' });
  });

  it.each([{ status: 'skipped' }, { status: 'skipped', reason: 'quota exhausted' },
    { status: 'skipped', reason: 'red team skipped: card-only' }])(
    'policy-absent object %j never heals even with a complete card-only read', result => {
      expect(decide(heal({ readStatus: () => ({ status: 'finished', head, result, skipCardOnly: true, loopPayload: cardPayload() }) })))
        .toMatchObject({ action: 'skip', why: 'prior result skipped (status finished); not re-run' });
    });

  it.each(['other', null, false, ''])('does not heal an explicit non-card-only policy %j', policy => {
    const result = { status: 'skipped', policy, reason: 'quota exhausted' };
    expect(decide(heal({ readStatus: () => ({ status: 'finished', head, result, skipCardOnly: true, loopPayload: cardPayload() }) })))
      .toMatchObject({ action: 'skip', why: 'prior result skipped (status finished); not re-run' });
  });

  it.each([
    { diffText: '' }, { diffText: '  \n ' }, { diffText: undefined },
    { netBasis: { rev: 'b'.repeat(40) } }, { netBasis: {} },
  ])('does not heal incomplete or mismatched stored read %j', read => {
    const loopPayload = cardPayload(); Object.assign(loopPayload.findings.read, read);
    expect(decide(heal({ readStatus: () => ({ status: 'finished', head, result: 'skipped', skipCardOnly: true, loopPayload }) })))
      .toMatchObject({ action: 'skip', why: 'prior result skipped (status finished); not re-run' });
  });

  it('non-card-only skipped status still skips with its existing not-re-run reason', () => {
    const loopPayload = cardPayload();
    loopPayload.findings.read.netChangedFiles = ['scripts/example.mjs'];
    expect(decide(heal({ readEvidence: () => ({ loopPayload, recorded: false }),
      readStatus: () => ({ status: 'finished', head, result: 'skipped', skipCardOnly: true, loopPayload }) })))
      .toMatchObject({ action: 'skip', why: 'prior result skipped (status finished); not re-run' });
  });

  it('a trusted comment already on the head skips healing before reading evidence', () => {
    const body = renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings: [], foldedVerdict: 'accept' });
    const readEvidence = vi.fn();
    expect(decide(heal({ rawPrs: [{ number: pr, headRefOid: head, comments: [{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }] }], readEvidence })))
      .toMatchObject({ action: 'skip', why: 'red-team result already on head' });
    expect(readEvidence).not.toHaveBeenCalled();
  });

  it.each([false, undefined, 'true'])('fails closed when stored skipCardOnly is %j instead of true', skipCardOnly => {
    expect(decide(heal({ readStatus: () => ({ status: 'finished', head, result: 'skipped', skipCardOnly, loopPayload: cardPayload() }) })).action).toBe('skip');
  });

  it.each(['queued', 'running'])('does not heal an unfinished %s skip', status => {
    expect(decide(heal({ readStatus: () => ({ status, head, result: 'skipped', skipCardOnly: true, loopPayload: cardPayload() }) })).action).toBe('skip');
  });

  it.each([
    { netChangedFiles: [] },
    { netChangedFiles: null },
    { netChangedFiles: ['backlog/5872-card.md'], netRenameSources: ['scripts/moved-code.mjs'] },
    { netChangedFiles: ['backlog/5872-card.md'], netRenameSources: 'unreadable' },
  ])('does not heal unknown or non-card-only net paths %j', paths => {
    const loopPayload = cardPayload(); Object.assign(loopPayload.findings.read, paths);
    expect(decide(heal({ readEvidence: () => ({ loopPayload, recorded: false }),
      readStatus: () => ({ status: 'finished', head, result: 'skipped', skipCardOnly: true, loopPayload }) })).action).toBe('skip');
  });

  it('card-only healing still observes the recovery cooldown', () => {
    const lastDispatch = new Map([[`${repo}#${pr}@${head}`, 200_001]]);
    expect(decide(heal({ lastDispatch })).why).toBe('retry cooldown active');
  });
});

describe('planRedTeamOnSkip', () => {
  it('ignores every other refusal kind', () => {
    expect(planRedTeamOnSkip(fixture({ refusals: [{ kind: 'live-job', prNumber: pr }] }))).toEqual([]);
  });
  it('a: disabled refuses before reading evidence', () => {
    const readEvidence = vi.fn();
    expect(decide({ setting: { enabled: false }, readEvidence }).why).toBe('reviewRedTeamOnSkip.enabled=false');
    expect(readEvidence).not.toHaveBeenCalled();
  });
  it.each([null, 'abc', 'b'.repeat(40)])('b: refuses missing, malformed or changed live head %s', h => {
    expect(decide({ rawPrs: [{ number: pr, headRefOid: h, comments: [] }] }).action).toBe('skip');
  });
  it('b: accepts a live head when the refusal did not supply headSha', () => {
    expect(decide({ refusals: [{ kind: 'already-reviewed-head', prNumber: pr }] }).action).toBe('dispatch');
  });
  it('c: never dispatches when a trusted result already covers this head', () => {
    const body = renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings: [], foldedVerdict: 'accept' });
    const readEvidence = vi.fn();
    expect(decide({ rawPrs: [{ number: pr, headRefOid: head, comments: [{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }] }], readEvidence }).why)
      .toBe('red-team result already on head');
    expect(readEvidence).not.toHaveBeenCalled();
  });
  // A verdict carry posts ONE comment: carried marker, prose, then the re-keyed result. Every "is there a result on
  // this head" reader must see it as the disposition reader does, or a policy-clear could bury a carried break.
  const carried = (to, gate = '') => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, created_at: '2026-11-07T12:00:00Z', body: [
    ...(gate ? [gate] : []), `<!-- review-verdict-carried from=${'b'.repeat(40)} to=${to} patch-id=${'c'.repeat(40)} -->`,
    'Review verdict carried across an identical contribution.', redTeamMarker(pr, to),
    '1. [**confirmed**] (edge-case, broken) `x.mjs:1` — carried break'].join('\n') });
  it('c: a carried result with a confirmed break covers this head (no policy-clear over it)', () => {
    const readEvidence = vi.fn();
    expect(redTeamForHead([carried(head)], pr, head)?.findings).toMatchObject([{ confirmed: true, summary: 'carried break' }]);
    expect(decide({ rawPrs: [{ number: pr, headRefOid: head, comments: [carried(head)] }], readEvidence }).why)
      .toBe('red-team result already on head');
    expect(readEvidence).not.toHaveBeenCalled();
  });
  it('c: a carry envelope that is malformed, untrusted or names another head does not count', () => {
    const other = 'd'.repeat(40);
    for (const c of [carried(other), { ...carried(head), author: { login: 'outsider' } },
      carried(head, `<!-- we:red-team-gate pr=${pr} rev=${other} outcome=sent-back -->`)])
      expect(redTeamForHead([c], pr, head)).toBeNull();
  });
  it('refuses unreadable comments or evidence instead of assuming no pass', () => {
    expect(decide({ rawPrs: [{ number: pr, headRefOid: head }] }).action).toBe('skip');
    expect(decide({ readEvidence: () => { throw Error('unreadable'); } }).action).toBe('skip');
    expect(decide({ readStatus: () => { throw Error('unreadable'); } }).action).toBe('skip');
  });
  it('d: a non-accept or missing review never dispatches', () => {
    for (const loopPayload of [null, { verdict: { verdict: 'changes' } }]) {
      expect(decide({ readEvidence: () => ({ loopPayload }) }).action).toBe('skip');
    }
  });
  it('refuses an accepting payload pinned to another head', () => {
    const loopPayload = payload(); loopPayload.findings.read.netBasis.rev = 'b'.repeat(40);
    expect(decide({ readEvidence: () => ({ loopPayload }) }).action).toBe('skip');
  });
  it.each(['inFlight', 'queued'])('e: does not dispatch while %s', key => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), [key]: true }) }).why).toBe('red-team pass in flight');
  });
  it('f: resumes the #5762 shape: recorded pass with a failed comment', () => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }),
      readStatus: () => ({ status: 'finished', result: { status: 'ran', comment: 'error' } }) }))
      .toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it.each(['ran', 'resumed'])('f: a posted %s result awaits visibility', status => {
    for (const comment of ['posted', { status: 'posted' }]) {
      expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }),
        readStatus: () => ({ result: { status, comment } }) }).why).toBe('result posted; comment not visible yet');
    }
  });
  it('f: a recorded advisory accept resumes with a finished clean status', () => {
    const loopPayload = payload();
    loopPayload.verdict = { verdict: 'needs-human', humanRequired: true,
      lensVerdicts: { correctness: 'accept' }, findings: [], admittedFindings: [] };
    expect(decide({ readEvidence: () => ({ loopPayload, recorded: true }),
      readStatus: () => ({ status: 'finished', result: { status: 'ran' } }) })).toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it('f: a recorded row with no status skips with an unknown prior result', () => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }) }))
      .toMatchObject({ action: 'skip', why: 'prior result unknown (status missing); not re-run' });
  });
  it.each(['error', 'skipped', 'disabled', 'not-owed', null])('f: a recorded non-recoverable result %s never resumes', prior => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }),
      readStatus: () => ({ status: 'finished', result: { status: prior } }) }))
      .toMatchObject({ action: 'skip', why: `prior result ${prior ?? 'unknown'} (status finished); not re-run` });
  });
  it.each(['resumed', { status: 'resumed', comment: 'error' }, { status: 'resumed', comment: { status: 'error' } }])('f: a failed recovery result %j remains eligible with recorded evidence', result => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true, completedRecorded: true }),
      readStatus: () => ({ status: 'finished', result }) })).toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it('f: a string error result never resumes', () => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }),
      readStatus: () => ({ status: 'finished', result: 'error' }) })).toMatchObject({ action: 'skip' });
  });
  it.each(['ran', 'resumed'])('f: unfinished statuses cannot authorize %s resume', prior => {
    for (const status of ['queued', 'running', undefined]) {
      expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true }),
        readStatus: () => ({ status, result: { status: prior } }) }).action).toBe('skip');
    }
  });
  it('f: a legacy string ran result authorizes resume', () => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true, completedRecorded: true }),
      readStatus: () => ({ status: 'finished', result: 'ran' }) })).toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it('f: missing recorded evidence cannot authorize a fresh pass', () => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload() }) }).action).toBe('skip');
  });
  it('f: fresh dispatch only when neither status nor row exists', () => {
    expect(decide()).toMatchObject({ action: 'dispatch', mode: 'fresh' });
  });
  it.each(['error', 'skipped', 'disabled', 'not-owed', 'ran', 'resumed', null])('f: handles an unrecorded prior result %s according to its run evidence', prior => {
    expect(decide({ readStatus: () => ({ status: 'finished', result: prior }) }).action)
      .toBe(['ran', 'resumed'].includes(prior) ? 'dispatch' : 'skip');
    expect(decide({ readStatus: () => ({ status: 'finished', result: { status: prior } }) }).action)
      .toBe(prior === 'resumed' ? 'dispatch' : 'skip');
  });
  it.each(['ran', 'resumed', { status: 'resumed' }])('f: %j without a seat result dispatches fresh', result => {
    expect(decide({ readStatus: () => ({ status: 'finished', result }) }))
      .toMatchObject({ action: 'dispatch', mode: 'fresh' });
  });
  it.each([undefined, 'finished', 'running'])('f: a null completion without queued provenance skips (stored status %s)', storedStatus => {
    const status = { status: 'finished', result: null };
    expect(decide({ readStatus: () => status,
      readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
        ...(storedStatus ? { status: { ...status, status: storedStatus } } : {}) }) }))
      .toMatchObject({ action: 'skip', why: 'prior result unknown (status finished); not re-run' });
  });
  it('f: a normalized null completion with original queued evidence dispatches fresh', () => {
    expect(decide({ readStatus: () => ({ status: 'finished', result: null }),
      readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
        status: { status: 'queued', result: null } }) }))
      .toMatchObject({ action: 'dispatch', mode: 'fresh' });
  });
  it('f: a real ran payload without a scorecard never launches another model call', () => {
    expect(decide({ readStatus: () => ({ status: 'finished', result: { status: 'ran' } }) }).action).toBe('skip');
  });
  it('g: observes cooldown then allows retry at the boundary', () => {
    const lastDispatch = new Map([[`${repo}#${pr}@${head}`, 200_001]]);
    expect(decide({ lastDispatch }).why).toBe('retry cooldown active');
    lastDispatch.set(`${repo}#${pr}@${head}`, 200_000);
    expect(decide({ lastDispatch }).action).toBe('dispatch');
  });
});

describe('settings cascade', () => {
  it.each(['0', '3', '10'])('resolves CI-held maximum %s with environment provenance', value => {
    resetCascadeLogForTest(); const log = vi.fn();
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_PLATFORM_PREFERENCES_FILE: '/missing-test-policy',
      WE_POLICY_CASCADE_LOG: '1', WE_REVIEW_RED_TEAM_ON_SKIP_CI_HELD_RECORD_RETRY_MAX: value },
      readFile: () => '{"ciHeldRecordRetryMax":2}', log });
    expect(resolved.value.ciHeldRecordRetryMax).toBe(Number(value));
    expect(resolved.sources.ciHeldRecordRetryMax).toBe('env');
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`ciHeldRecordRetryMax=${value} (env)`));
  });
  it.each(['-1', '11', '1.5', 'bad'])('rejects invalid CI-held maximum %s', value => {
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_PLATFORM_PREFERENCES_FILE: '/missing-test-policy',
      WE_REVIEW_RED_TEAM_ON_SKIP_CI_HELD_RECORD_RETRY_MAX: value }, readFile: () => '{"ciHeldRecordRetryMax":11}' });
    expect(resolved.value.ciHeldRecordRetryMax).toBe(3);
    expect(resolved.sources.ciHeldRecordRetryMax).toBe('standard');
  });

  it('loads the default tool settings from the filesystem under Vite', () => {
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_PLATFORM_PREFERENCES_FILE: '/missing-test-policy' } });
    expect(resolved.value).toEqual({ enabled: true, retryCooldownMin: 30, staleRedispatchDailyCap: 3, ciHeldRecordRetryMax: 3 });
    expect(resolved.sources).toMatchObject({ enabled: 'tool', retryCooldownMin: 'tool', staleRedispatchDailyCap: 'tool', ciHeldRecordRetryMax: 'tool' });
  });
  it('environment disables recovery and logs its source', () => {
    resetCascadeLogForTest(); const log = vi.fn();
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_REVIEW_RED_TEAM_ON_SKIP: '0', WE_POLICY_CASCADE_LOG: '1' },
      readFile: () => '{"enabled":true}', log });
    expect(resolved.value.enabled).toBe(false);
    expect(resolved.sources.enabled).toBe('env');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('enabled=false (env)'));
  });
  it.each(['0', '-1', '1.5', 'bad'])('rejects invalid stale daily cap %s', cap => {
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_PLATFORM_PREFERENCES_FILE: '/missing-test-policy',
      WE_REVIEW_RED_TEAM_ON_SKIP_STALE_REDISPATCH_DAILY_CAP: cap },
      readFile: () => '{"staleRedispatchDailyCap":0}' });
    expect(resolved.value.staleRedispatchDailyCap).toBe(3);
    expect(resolved.sources.staleRedispatchDailyCap).toBe('standard');
  });
  it('environment overrides the stale daily cap and logs provenance', () => {
    resetCascadeLogForTest(); const log = vi.fn();
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_REVIEW_RED_TEAM_ON_SKIP_STALE_REDISPATCH_DAILY_CAP: '5',
      WE_POLICY_CASCADE_LOG: '1' }, readFile: () => '{"staleRedispatchDailyCap":2}', log });
    expect(resolved.value.staleRedispatchDailyCap).toBe(5);
    expect(resolved.sources.staleRedispatchDailyCap).toBe('env');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('staleRedispatchDailyCap=5 (env)'));
  });
  it('malformed tool and environment values retain lower layers', () => {
    const resolved = resolveReviewRedTeamOnSkip({ env: { WE_REVIEW_RED_TEAM_ON_SKIP: 'garbage', WE_REVIEW_RED_TEAM_ON_SKIP_RETRY_COOLDOWN_MIN: '-1', WE_PLATFORM_PREFERENCES_FILE: '/missing-test-policy' },
      readFile: () => '{"enabled":"bad","retryCooldownMin":-1}' });
    expect(resolved.value).toEqual({ enabled: true, retryCooldownMin: 30, staleRedispatchDailyCap: 3, ciHeldRecordRetryMax: 3 });
  });
});

function runFixture(over = {}) {
  const f = fixture();
  return { repo, plan: { refusals: f.refusals }, rawPrs: f.rawPrs, setting: f.setting,
    // These captured threads record no edit history: every comment without an edit time was never edited.
    readUnedited: ({ number }) => (over.rawPrs ?? f.rawPrs).find(raw => Number(raw.number) === Number(number))
      ?.comments.filter(c => !c.lastEditedAt).map(c => c.id) ?? [],
    // Historical recovery/settlement fixtures have no merge-only witness or topology proof.
    // Pin their policy; merge-only-carry.test.mjs exercises the enabled path and its refusals.
    mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'on', source: 'fixture' },
    readEvidence: f.readEvidence, readStatus: f.readStatus, now: () => f.now, lastDispatch: f.lastDispatch,
    syncLabels: vi.fn(), capacity: { lanes: 1, budget: { left: 1 } }, dispatch: vi.fn(() => ({ jobPid: 42 })), ...over };
}
describe('operator clearance for a stored not-owed head with no result', () => {
  // A cleared needs-human review owes a fresh red team (CLEARANCE-OWES-RED-TEAM). The settlement-boundary cases use a
  // card-only one, which still settles not-owed.
  function operatorFixture(kind = 'current head', diff = 'code') {
    const read = { netBasis: { rev: head }, ...(diff === 'card-only' ? { netChangedFiles: ['backlog/1-card.md'] } : {}) };
    const reviewed = kind === 'other head' ? 'b'.repeat(40) : head;
    const actor = kind === 'non-operator' ? 'review-agent' : 'operator';
    let body = `✅ review — \`review:human\` cleared via the sanctioned path\n\nCleared by ${actor} via \`review-set-label.mjs --to=clear-human\` (#2895).\n\n<!-- cleared-human: ${actor} -->\n<!-- reviewed-sha: ${reviewed} -->`;
    if (kind === 'missing marker') body = body.replace(/<!-- reviewed-sha: .*? -->/, '');
    if (kind === 'garbled marker') body = body.replace(reviewed, 'unreadable');
    const comments = [{ body, author: { login: kind === 'untrusted author' ? 'outsider' : 'web-everything', ...gqlAccount(kind === 'untrusted author' ? 'outsider' : 'web-everything') } }];
    if (kind === 'later hold') comments.push({ body: '🔁 review — changes requested', author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    const labels = ['review:accepted', 'red-team:pending', ...(kind === 'blocked' ? ['red-team:blocked'] : [])];
    return runFixture({
      rawPrs: [{ number: pr, headRefOid: head, labels, comments, reviews: kind === 'unreadable reviews' ? null : [] }],
      readEvidence: () => ({ loopPayload: { verdict: { verdict: 'needs-human' }, findings: { read } },
        inFlight: false, queued: false, recorded: false, seatRecorded: false }),
      provider: { readPrState: () => ({ headRefOid: head, labels }) },
      readComments: () => kind === 'unreadable comments' ? null : comments,
      publishCheck: vi.fn(() => ({ ok: true })), settlePending: vi.fn(),
    });
  }
  it('owes one fresh red team, never a not-owed settlement, on an operator-cleared needs-human exact head', () => {
    const o = operatorFixture();
    const planned = planRedTeamOnSkip({ ...o, refusals: o.plan.refusals, now: o.now() })[0];
    expect(planned).toMatchObject({ action: 'dispatch', mode: 'fresh', why: 'operator clearance on this head owes a fresh red team' });
    expect(planned).not.toHaveProperty('settle');
    expect(runRedTeamOnSkip(o).dispatched).toHaveLength(1);
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(o.dispatch).toHaveBeenCalledWith(expect.objectContaining({ pr, repo, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' }));
  });
  it('plans not-owed settlement and publishes once before settling an operator-cleared card-only head', () => {
    const o = operatorFixture('current head', 'card-only');
    expect(planRedTeamOnSkip({ ...o, refusals: o.plan.refusals, now: o.now() })[0]).toMatchObject({ action: 'skip', settle: 'not-owed' });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ settle: 'not-owed' });
    expect(o.publishCheck).toHaveBeenCalledOnce();
    expect(o.settlePending).toHaveBeenCalledOnce();
    expect(o.publishCheck.mock.invocationCallOrder[0]).toBeLessThan(o.settlePending.mock.invocationCallOrder[0]);
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it('keeps the hold after dispatch: second tick, restart, and every stored state of that pass', () => {
    const o = operatorFixture();
    o.lastDispatch = new Map();
    expect(runRedTeamOnSkip(o).dispatched).toHaveLength(1);
    expect(runRedTeamOnSkip({ ...o, capacity: { lanes: 1, budget: { left: 1 } } }).dispatched).toHaveLength(0);
    const stored = { loopPayload: { ...payload(), verdict: { verdict: 'needs-human' }, operatorClearedHead: head } };
    for (const [state, result] of [['finished', 'ran'], ['finished', 'failed'], ['finished', 'error'], ['finished', 'skipped'], ['queued', null]]) {
      const status = { repo, pr, head, status: state, result, ...stored };
      const after = operatorFixture();
      // A restart: empty dispatch history, only the job's own status left behind.
      after.lastDispatch = new Map();
      after.readStatus = () => status;
      after.readEvidence = () => ({ ...stored, status, inFlight: false, queued: false, recorded: false, seatRecorded: false });
      const row = runRedTeamOnSkip(after).rows[0];
      expect(row, `${state}/${result}`).toMatchObject({ action: 'skip' });
      expect(row, `${state}/${result}`).not.toHaveProperty('settle');
      expect(after.dispatch).not.toHaveBeenCalled();
      expect(after.settlePending).not.toHaveBeenCalled();
      expect(after.publishCheck).not.toHaveBeenCalled();
    }
  });
  it.each([
    ['a clearance of another head', 'other head'], ['no head marker', 'missing marker'],
    ['an untrusted author', 'untrusted author'], ['a later changes verdict', 'later hold'], ['unreadable reviews', 'unreadable reviews'],
    ['a red-team:blocked label', 'blocked'],
  ])('still no dispatch with %s', (_name, kind) => {
    const o = operatorFixture(kind);
    runRedTeamOnSkip(o);
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it.each([
    ['a review:changes label', o => { o.rawPrs[0].labels.push('review:changes'); }],
    ['no accept label', o => { o.rawPrs[0].labels.splice(0, 1); }],
    ['a formal review hold', o => { o.rawPrs[0].reviews.push({ state: 'CHANGES_REQUESTED', submitted_at: '2026-12-01T00:00:00Z' }); }],
    ['a later withdrawal of the clearance', o => { o.rawPrs[0].comments.push({ body: '🔁 review — changes requested', author: { login: 'web-everything', ...gqlAccount('web-everything') } }); }],
    ['a moved head', o => { o.rawPrs[0].headRefOid = 'c'.repeat(40); }],
    ['a missing head', o => { o.rawPrs[0].headRefOid = null; }],
    ['unreadable evidence', o => { o.readEvidence = () => { throw Error('unreadable'); }; }],
    ['a pass in flight', o => { const read = o.readEvidence; o.readEvidence = () => ({ ...read(), inFlight: true }); }],
    ['a queued pass', o => { const read = o.readEvidence; o.readEvidence = () => ({ ...read(), queued: true }); }],
    ['a recorded seat', o => { const read = o.readEvidence; o.readEvidence = () => ({ ...read(), seatRecorded: true }); }],
    ['a stored seal', o => { o.readSeal = () => ({ breaks: [] }); }],
    ['an unreadable seal', o => { o.readSeal = () => ({ unreadable: true }); }],
    ['a carried verdict', o => { const read = o.readEvidence; o.readEvidence = () => ({ ...read(),
      loopPayload: { ...read().loopPayload, carriedFrom: 'b'.repeat(40) } }); }],
    ['the retry cooldown', o => { o.lastDispatch = new Map([[`${repo}#${pr}@${head}`, o.now()]]); }],
    ['a red-team result already on head', o => { o.rawPrs[0].comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') },
      body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff` }); }],
  ])('still no dispatch with %s', (_name, change) => {
    const o = operatorFixture();
    change(o);
    runRedTeamOnSkip(o);
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it('refuses operator-cleared not-owed publication over an unreadable stored seal', () => {
    const o = operatorFixture();
    o.log = vi.fn();
    o.readSeal = vi.fn(key => readSealedStatus({ ...key,
      read: () => JSON.stringify({ repo, pr, head, sealedBreaks: 'malformed' }) }));
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row).not.toHaveProperty('settle');
    expect(row.settleError).toBe('red-team seal unreadable; not-owed check not published');
    expect(o.log).toHaveBeenCalledWith(expect.stringContaining(row.settleError));
    expect(o.readSeal).toHaveBeenCalledWith(expect.objectContaining({ repo, pr, head }));
    expect(planRedTeamOnSkip({ ...o, refusals: o.plan.refusals, now: o.now() })[0])
      .not.toHaveProperty('settle');
  });
  // PR #6787 red team: the status the planner already read carries the seal. With no separate seal reader (or one that
  // sees nothing), an unreadable or holding seal on that status must still refuse the not-owed success check.
  it.each([
    ['unreadable sealed breaks on a resumed result', { status: 'finished', result: 'resumed', sealedBreaks: 'unreadable' }],
    ['sealed confirmed breaks', { status: 'finished', result: 'resumed', sealedBreaks: ['correctness:scripts/x.mjs:1'] }],
    ['unreadable stored findings', { status: 'finished', result: 'resumed', storedFindings: 'garbled' }],
  ])('refuses operator-cleared not-owed publication when only the read status holds the seal: %s', (_kind, stored) => {
    const o = operatorFixture();
    o.log = vi.fn();
    o.readStatus = vi.fn(() => ({ repo, pr, head, ...stored }));
    o.readSeal = vi.fn(() => null);
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row).not.toHaveProperty('settle');
    expect(row.settleError).toMatch(/^red-team seal (unreadable|holds \(.+\)); not-owed check not published$/);
    expect(o.log).toHaveBeenCalledWith(expect.stringContaining(row.settleError));
    const { readSeal: _absent, ...noSealReader } = o;
    expect(planRedTeamOnSkip({ ...noSealReader, refusals: o.plan.refusals, now: o.now() })[0]).not.toHaveProperty('settle');
  });
  it('refuses not-owed publication when the read status starts holding a seal after fresh settlement planning', () => {
    const o = operatorFixture('current head', 'card-only');
    o.log = vi.fn();
    const held = { repo, pr, head, status: 'finished', result: 'resumed', sealedBreaks: 'unreadable' };
    // Planning and the fresh re-plan see no status; the status is written just as the publish boundary re-reads
    // (its seal-reader read, the third, still sees nothing), so only the boundary's status re-read can catch it.
    let written = false;
    o.readSeal = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
      .mockImplementation(() => { written = true; return null; });
    o.readStatus = vi.fn(() => (written ? held : null));
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.readSeal).toHaveBeenCalledTimes(3);
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row.settleError).toBe('red-team seal unreadable; not-owed check not published');
  });
  // Any stored seal that holds (breaks, an unsealed result, a legacy hold, findings with a confirmed break) is evidence
  // the red team ran; a "not required" success check over it would contradict that evidence.
  it.each([
    ['sealed confirmed breaks', { sealedBreaks: ['correctness:scripts/x.mjs:1'] }],
    ['unsealed finished ran result', { status: 'finished', result: 'ran' }],
    ['legacy hold on a bare ran result', { status: 'finished', result: 'ran', sealedBreaks: [], legacyHoldPublished: true }],
    ['stored findings with a confirmed break', { status: 'finished', result: 'resumed',
      storedFindings: [{ summary: 'x', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 1,
        category: 'correctness', confirmedByRecheck: true }] }],
    ['unreadable stored findings', { status: 'finished', result: 'resumed', storedFindings: 'garbled' }],
  ])('refuses operator-cleared not-owed publication over a holding seal: %s', (_kind, stored) => {
    const o = operatorFixture();
    o.log = vi.fn();
    o.readSeal = vi.fn(key => readSealedStatus({ ...key,
      read: () => JSON.stringify({ repo, pr, head, ...stored }) }));
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row).not.toHaveProperty('settle');
    expect(row.settleError).toMatch(/^red-team seal (unreadable|holds \(.+\)); not-owed check not published$/);
    expect(o.log).toHaveBeenCalledWith(expect.stringContaining(row.settleError));
    expect(planRedTeamOnSkip({ ...o, refusals: o.plan.refusals, now: o.now() })[0]).not.toHaveProperty('settle');
  });
  it.each([
    ['no stored status', null],
    ['an empty sealed break list', { sealedBreaks: [] }],
  ])('still settles operator-cleared not-owed with %s', (_kind, stored) => {
    const o = operatorFixture('current head', 'card-only');
    o.readSeal = vi.fn(key => readSealedStatus({ ...key, read: () => {
      if (stored === null) throw Object.assign(Error('absent'), { code: 'ENOENT' });
      return JSON.stringify({ repo, pr, head, ...stored });
    } }));
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ settle: 'not-owed' });
    expect(o.publishCheck).toHaveBeenCalledOnce();
    expect(o.settlePending).toHaveBeenCalledOnce();
  });
  it('refuses not-owed publication when the seal starts holding a break after fresh settlement planning', () => {
    const o = operatorFixture('current head', 'card-only');
    o.log = vi.fn();
    o.readSeal = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
      .mockReturnValue({ breaks: ['correctness:scripts/x.mjs:1'] });
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row.settleError).toMatch(/^red-team seal holds \(.+\); not-owed check not published$/);
  });
  it('refuses not-owed publication when the seal becomes unreadable after fresh settlement planning', () => {
    const o = operatorFixture('current head', 'card-only');
    o.log = vi.fn();
    o.readSeal = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
      .mockReturnValue({ unreadable: true });
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).not.toHaveBeenCalled();
    expect(o.settlePending).not.toHaveBeenCalled();
    expect(row.settleError).toBe('red-team seal unreadable; not-owed check not published');
    expect(o.log).toHaveBeenCalledWith(expect.stringContaining(row.settleError));
  });
  it.each(['other head', 'non-operator', 'missing marker', 'garbled marker', 'untrusted author',
    'blocked', 'later hold', 'unreadable reviews', 'unreadable comments'])(
    'fails closed without publication or settlement: %s', kind => {
      const o = operatorFixture(kind, kind === 'unreadable comments' ? 'card-only' : 'code');
      runRedTeamOnSkip(o);
      expect(o.publishCheck).not.toHaveBeenCalled();
      expect(o.settlePending).not.toHaveBeenCalled();
      // A proven clearance signed by anyone starts the red team (it only adds a check); it still never settles.
      expect(o.dispatch).toHaveBeenCalledTimes(kind === 'non-operator' ? 1 : 0);
    });
});
describe('daemon rows without formal reviews', () => {
  function daemonOptions(number = 5929) {
    const old = (number === 5929 ? '37709504' : 'b64a14a4').padEnd(40, '0');
    const live = (number === 5929 ? '98caad11' : '682e81b3').padEnd(40, '0');
    const fingerprint = 'd'.repeat(64), contribution = 'e'.repeat(64);
    const markers = (sha, diff) => `<!-- reviewed-sha: ${sha} -->\n<!-- reviewed-diff: ${diff} -->\n<!-- reviewed-contribution: ${contribution} -->`;
    const comment = (body, login, createdAt) => ({ body, author: { login, ...gqlAccount(login) }, createdAt });
    const rawPr = { number, state: 'OPEN', headRefName: `lane/recovery-${number}`, headRefOid: live,
      baseRefName: 'main', mergeStateStatus: 'CLEAN', labels: [{ name: 'review:accepted' }],
      comments: [
        comment(`✅ review — accepted\n\nCard-only change; no implementation findings.\n${markers(old, fingerprint)}`,
          'web-everything', '2026-10-24T12:00:00Z'),
        comment(`${redTeamMarker(number, old)}\nRed team not required on this head: card-only diff`,
          'web-everything', '2026-10-24T12:01:00Z'),
        comment(`📌 review — acceptance re-stamped after a rebase (no new review)\n\n${number === 5910 ? 'Merged origin/main; contribution unchanged.' : 'Net diff unchanged after rebase.'}\n${markers(live, number === 5910 ? 'f'.repeat(64) : fingerprint)}\n<!-- numbering-restamp: from=${old} to=${live} -->`,
          'plateau-merger', '2026-10-24T13:00:00Z'),
      ], statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }] };
    return runFixture({ rawPrs: [rawPr],
      plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: number, headSha: live }] },
      readEvidence: () => ({ inFlight: false, queued: false, recorded: false, seatRecorded: false }),
      readReviews: vi.fn(() => []),
      proveMove: vi.fn(() => { throw Error('acceptance re-stamp does not require a linear head move'); }),
    });
  }

  it.each([5929, 5910])('carries daemon PR #%s policy-clear once after re-stamp (including a merge)', number => {
    const o = daemonOptions(number), raw = o.rawPrs[0];
    runGhSync.mockReset();
    runGhSync.mockImplementation((_args, options) => {
      raw.comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    });
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'carry', head: raw.headRefOid });
      // Once to plan, once more right before the carry is published.
      expect(o.readReviews).toHaveBeenCalledTimes(2);
      expect(o.readReviews).toHaveBeenCalledWith({ repo, pr: number });
      expect(raw).not.toHaveProperty('reviews');
      expect(runGhSync).toHaveBeenCalledOnce();
      expect(runGhSync).toHaveBeenCalledWith([
        'pr', 'comment', String(number), `--repo=${repo}`, '--body-file', '-',
      ], expect.objectContaining({ input: expect.stringContaining(redTeamMarker(number, raw.headRefOid)) }));
      expect(o.syncLabels).toHaveBeenCalledOnce();
      expect(o.syncLabels).toHaveBeenCalledWith(expect.objectContaining({ repo, pr: number, head: raw.headRefOid }));
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      expect(o.readReviews).toHaveBeenCalledTimes(2);
      expect(runGhSync).toHaveBeenCalledTimes(1);
      expect(o.proveMove).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });

  // Only a result the merge queue would count is carried: unedited, and "clean" only from the red team app.
  const edit = c => ({ ...c, lastEditedAt: '2026-10-24T12:30:00Z' });
  const worker = c => ({ ...c, author: { login: 'plateau-worker', ...gqlAccount('plateau-worker') } });
  const operator = c => ({ ...c, author: { login: 'chalbert', ...gqlAccount('chalbert') } });
  it.each([['edited', edit], ['written by the worker app', worker], ['written by the operator', operator]])('does not carry a "not required" comment %s after a proven numbering move', (_name, change) => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    raw.comments[1] = change(raw.comments[1]);
    runGhSync.mockReset();
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).not.toBe('carry');
      expect(runGhSync).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });

  it('does not post the carry when the source comment was edited after planning', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    // Planning sees it unedited; the edit lands before the post.
    let edited = false;
    o.readComments = () => { edited = true; return raw.comments; };
    o.readUnedited = () => (edited ? ['IC_0', 'IC_2'] : ['IC_0', 'IC_1', 'IC_2']);
    o.publishCheck = vi.fn(() => ({ ok: true }));
    runGhSync.mockReset();
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('source result no longer counts') });
      expect(o.publishCheck).not.toHaveBeenCalled();
      expect(runGhSync).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });

  // A result of the source head, written by the red team app.
  const oldResult = (raw, findings = []) => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') },
    body: renderRedTeamComment({ pr: raw.number, rev: /reviewed-sha: (\w+)/.exec(raw.comments[0].body)[1], provider: 'codex',
      model: 'm', findings, recheckStatus: 'complete', foldedVerdict: 'accept' }) });
  const aBreak = { summary: 'confirmed break', category: 'edge-case', impactIfUnfixed: 'broken', confirmedByRecheck: true,
    file: 'scripts/x.mjs', filesRead: ['scripts/x.mjs'] };
  const noCarry = o => {
    o.publishCheck = vi.fn(() => ({ ok: true }));
    runGhSync.mockReset();
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).not.toBe('carry');
      expect(o.publishCheck).not.toHaveBeenCalled();
      expect(runGhSync).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  };
  const planned = o => runRedTeamOnSkip({ ...o, dryRun: true }).rows[0].action;

  it('does not carry a policy-clear result past an earlier source-head break', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    const thread = [{ ...oldResult(raw, [aBreak]), id: 'IC_break' }, ...raw.comments];
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    expect(planned(o)).toBe('carry');
    // Only the last read shows it: the carry's own rule must refuse, whatever planning saw.
    o.readComments = () => thread;
    o.readUnedited = () => thread.map(c => c.id);
    noCarry(o);
  });

  it('does not carry past an older result that was edited', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.unshift(oldResult(raw));
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    expect(planned(o)).toBe('carry');
    raw.comments[0] = { ...raw.comments[0], lastEditedAt: '2026-10-24T12:30:00Z' };
    noCarry(o);
  });

  it('counts an unreadable policy as a break when carrying "not required"', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.unshift(oldResult(raw));
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    expect(planned(o)).toBe('carry');
    breakPolicy.unreadable = true;
    try { noCarry(o); } finally { breakPolicy.unreadable = false; }
  });

  it.each([['the new head', raw => raw.headRefOid], ['another revision', () => 'f'.repeat(40)]])(
    'does not post the carry when a break on %s arrives after planning', (_name, rev) => {
      const o = daemonOptions(5929), raw = o.rawPrs[0];
      raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
      const result = oldResult(raw, [aBreak]);
      const late = { ...result, id: 'IC_late', body: result.body.replace(/rev=\w+/, `rev=${rev(raw)}`) };
      expect(planned(o)).toBe('carry');
      o.readComments = () => [...raw.comments, late];
      o.readUnedited = () => ['IC_0', 'IC_1', 'IC_2', 'IC_late'];
      noCarry(o);
    });

  it('reads edit history from the listed comments when no reader is given', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; c.lastEditedAt = null; });
    delete o.readUnedited;
    expect(planned(o)).toBe('carry');
  });

  it('does not post the carry when a break arrives after planning', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    raw.comments.forEach((c, i) => { c.id = `IC_${i}`; });
    const late = { ...oldResult(raw, [aBreak]), id: 'IC_late' };
    expect(planned(o)).toBe('carry');
    o.readComments = () => [...raw.comments, late];
    o.readUnedited = () => ['IC_0', 'IC_1', 'IC_2', 'IC_late'];
    noCarry(o);
  });

  // PR #6535 round 6: the carry settles the head without a round, so it must publish the head-bound red-team check
  // merge-gate now requires, BEFORE its result comment (a comment alone makes recovery skip the head for good).
  it('publishes the carried head check before the result comment; a failed post leaves no comment to retry', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0], order = [];
    o.publishCheck = vi.fn(args => { order.push(['check', args]); return { ok: true }; });
    o.env = { ...process.env, WE_RED_TEAM_GATE_SOURCE: 'both' };
    runGhSync.mockReset();
    runGhSync.mockImplementation((args, options) => { order.push(['comment', args[0]]); raw.comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } }); });
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'carry', head: raw.headRefOid });
      expect(order).toEqual([['check', { repo, pr: 5929, headSha: raw.headRefOid }], ['comment', 'pr']]);
      const failed = daemonOptions(5929);
      failed.publishCheck = vi.fn(() => ({ ok: false, reason: 'HTTP 502' }));
      failed.env = o.env;
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(failed).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('carry failed: red-team check not published: HTTP 502') });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(failed.syncLabels).not.toHaveBeenCalled();
      // No comment landed, so the next pass plans the same carry again.
      failed.publishCheck = vi.fn(() => ({ ok: true }));
      expect(runRedTeamOnSkip(failed).rows[0]).toMatchObject({ action: 'carry' });
    } finally { runGhSync.mockReset(); }
  });

  it('under the drain-scan rollback the check is still attempted, but its failure does not block the carry', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    o.env = { ...process.env, WE_RED_TEAM_GATE_SOURCE: 'drain-scan' };
    o.publishCheck = vi.fn(() => ({ ok: false, reason: 'no App credentials' }));
    runGhSync.mockReset();
    runGhSync.mockImplementation((_args, options) => { raw.comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } }); });
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'carry', head: raw.headRefOid });
      // Attempted, so a head settled during the rollback is not stranded when the source switches back.
      expect(o.publishCheck).toHaveBeenCalledWith({ repo, pr: 5929, headSha: raw.headRefOid });
      expect(runGhSync).toHaveBeenCalledOnce();
      const ok = daemonOptions(5929);
      ok.env = o.env; ok.publishCheck = vi.fn(() => { throw Error('offline'); });
      expect(runRedTeamOnSkip(ok).rows[0]).toMatchObject({ action: 'carry' });
    } finally { runGhSync.mockReset(); }
  });

  // The policy carry writes a check and a comment: one hold spans both, and only the source-checked publisher releases it.
  it('holds publication across both policy-carry writes and retries only the release', () => {
    const o = daemonOptions(5929), raw = o.rawPrs[0], order = [];
    o.holdPolicyCarry = vi.fn(() => order.push('hold'));
    o.publishCheck = vi.fn(() => { order.push('check'); return { ok: true }; });
    o.publishCarriedCheck = vi.fn(() => { order.push('release'); return { ok: false, reason: 'HTTP 502' }; });
    runGhSync.mockReset();
    runGhSync.mockImplementation((_args, options) => { order.push('comment'); raw.comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } }); });
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('publication hold kept') });
      expect(order).toEqual(['hold', 'check', 'comment', 'release']);
      expect(o.syncLabels).not.toHaveBeenCalled();
      o.readCarriedCheck = () => true;
      o.publishCarriedCheck = vi.fn(() => ({ ok: true }));
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ why: 'carried red-team check republished from live evidence' });
      expect(o.publishCarriedCheck).toHaveBeenCalledWith({ pr: 5929, headSha: raw.headRefOid });
    } finally { runGhSync.mockReset(); }
  });

  it.each([
    ['a quoted value with blanks', ['password="made up', 'words"'].join(' '), 'words'],
    ['a lowercase variable name', ['api_key', 'madeupvalue123456'].join('='), 'madeupvalue'],
    ['a multi-line value', ['token="first', 'secondmadeup"'].join('\n'), 'secondmadeup'],
    ['a value cut short', ['secret="unclosed', 'madeuptail'].join(' '), 'madeuptail'],
  ])('keeps %s out of the policy-carry release refusal', (_, leak, part) => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    o.holdPolicyCarry = () => {};
    o.publishCheck = () => ({ ok: true });
    o.publishCarriedCheck = () => ({ ok: false, reason: leak });
    runGhSync.mockReset();
    runGhSync.mockImplementation((_args, options) => { raw.comments.push({ body: options.input, author: { login: 'web-everything', ...gqlAccount('web-everything') } }); });
    try {
      const row = runRedTeamOnSkip(o).rows[0];
      expect(row.why).toContain('publication hold kept');
      expect(row.why).not.toContain(part);
    } finally { runGhSync.mockReset(); }
  });

  it('writes nothing when the policy-carry hold cannot be set', () => {
    const o = daemonOptions(5929);
    o.holdPolicyCarry = () => { throw Error('HTTP 502'); };
    o.publishCheck = vi.fn(() => ({ ok: true }));
    runGhSync.mockReset();
    try {
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: expect.stringContaining('carry failed: HTTP 502') });
      expect(o.publishCheck).not.toHaveBeenCalled();
      expect(runGhSync).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });

  // A seal stored for the live head (written after planning) or for the carried-from head holds the carry, re-read at
  // the publish boundary: no success check, no carry comment.
  it.each(['live head', 'source head'])('refuses the carry when the %s seal holds', which => {
    const o = daemonOptions(5929), raw = o.rawPrs[0];
    o.log = vi.fn();
    o.publishCheck = vi.fn(() => ({ ok: true }));
    const planned = runRedTeamOnSkip({ ...o, dryRun: true }).rows[0];
    expect(planned).toMatchObject({ action: 'carry', why: 'dry run (carry)', from: expect.stringMatching(/^[0-9a-f]{40}$/) });
    o.readSeal = vi.fn(key => (key.head === (which === 'live head' ? raw.headRefOid : planned.from)
      ? { breaks: ['correctness:scripts/x.mjs:1'] } : null));
    runGhSync.mockReset();
    try {
      const row = runRedTeamOnSkip(o).rows[0];
      expect(row).toMatchObject({ action: 'skip', why: expect.stringContaining('red-team seal holds (') });
      expect(o.publishCheck).not.toHaveBeenCalled();
      expect(runGhSync).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });

  it.each(['throws', 'oversized', 'malformed', 'changes-requested'])('refuses publication when formal review read is %s', kind => {
    const o = daemonOptions();
    o.readReviews.mockImplementation(() => {
      if (kind === 'throws' || kind === 'oversized') throw Error(kind === 'oversized' ? 'ENOBUFS' : 'offline');
      return kind === 'malformed' ? {} : [{ state: 'CHANGES_REQUESTED', submittedAt: '2026-10-24T14:00:00Z', author: { login: 'reviewer' } }];
    });
    runGhSync.mockClear();
    // Neither policy carry nor fresh-review recovery may cross a standing formal hold
    // or an unreadable formal-review channel.
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: kind === 'changes-requested'
      ? 'later verdict or hold supersedes acceptance' : 'PR reviews unreadable; inspect formal reviews before policy-clear' });
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  it('default reader uses throttled gh with bounded output and timeout', () => {
    const o = daemonOptions(); delete o.readReviews; o.dryRun = true;
    runGhSync.mockReset(); runGhSync.mockReturnValue(JSON.stringify({ reviews: [] }));
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('carry');
      expect(runGhSync).toHaveBeenCalledOnce();
      expect(runGhSync).toHaveBeenCalledWith(['pr', 'view', '5929', '--repo', repo, '--json', 'reviews'],
        expect.objectContaining({ encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 }));
    } finally { runGhSync.mockReset(); }
  });

  it.each(['disabled', 'not-refused', 'unaccepted', 'unreadable-comments', 'changed-head', 'reviews-present'])(
    'avoids formal review reads for %s PRs', kind => {
      const o = daemonOptions();
      if (kind === 'disabled') o.setting.enabled = false;
      if (kind === 'not-refused') o.plan.refusals = [];
      if (kind === 'unaccepted') o.rawPrs[0].labels = [];
      if (kind === 'unreadable-comments') delete o.rawPrs[0].comments;
      if (kind === 'changed-head') o.plan.refusals[0].headSha = head;
      if (kind === 'reviews-present') { o.rawPrs[0].reviews = []; o.dryRun = true; }
      runRedTeamOnSkip(o);
      expect(o.readReviews).not.toHaveBeenCalled();
    });
});
describe('runRedTeamOnSkip', () => {
  it.each(['not-owed', { status: 'not-owed' }].flatMap(result =>
    ['changes', 'accept'].map(verdict => [result, verdict])))(
    'never clears a newer accepting review using an obsolete %j status with verdict %s', (result, verdict) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-stale-not-owed-'));
      const runsDir = join(dir, 'runs');
      const env = { WE_SHARED_RUNS_DIR: runsDir };
      const input = { repo, pr, head, runsDir, env, readScorecards: () => [] };
      try {
        recordRedTeamStatus({ repo, pr, loopPayload: { ...payload(), verdict: { verdict } },
          status: 'finished', result }, { env });
        const statusFile = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
        utimesSync(statusFile, new Date(1000), new Date(1000));
        const id = 'review-pr-newer-accept';
        writeRun({ ...newRunRecord({ id, op: 'review-pr', input: { repo, pr } }), ...payload() }, runsDir);
        utimesSync(join(runsDir, `${id}.json`), new Date(2000), new Date(2000));
        const evidence = readDrainRedTeamEvidence(input);
        expect(evidence).toMatchObject({ scheduled: true, skipCardOnly: false, seatRecorded: false,
          recorded: false, loopPayload: { verdict: { verdict: 'accept' } } });
        expect(evidence.status).toBeUndefined();
        const o = runFixture({ readEvidence: () => readDrainRedTeamEvidence(input),
          readStatus: () => readRedTeamStatus(input) });
        o.rawPrs[0].labels = ['review:accepted'];
        o.rawPrs[0].comments = [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`,
          author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: new Date(2000).toISOString() }];
        runGhSync.mockClear();
        const out = runRedTeamOnSkip(o);
        expect(out.rows[0].action).not.toBe('clear');
        expect(o.syncLabels).not.toHaveBeenCalled();
        expect(runGhSync).not.toHaveBeenCalled();

        // Once this accepting review writes its own status, the clear is valid again.
        recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result }, { env });
        utimesSync(statusFile, new Date(3000), new Date(3000));
        expect(readDrainRedTeamEvidence(input)).toMatchObject({ scheduled: false,
          status: { status: 'finished', result, loopPayload: { verdict: { verdict: 'accept' } } } });
        o.settle = vi.fn(() => ({ outcome: 'policy-clear' }));
        expect(runRedTeamOnSkip(o).rows[0].action).toBe('clear');
        expect(o.settle).toHaveBeenCalledOnce();
        expect(o.syncLabels).toHaveBeenCalledOnce();
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  it.each(['finished-error', 'missing'])('an error seat row with %s status skips without dispatch', kind => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-skip-'));
    try {
      const evidence = readDrainRedTeamEvidence({ repo, pr, head,
        env: { WE_SHARED_RUNS_DIR: join(dir, 'runs') }, list: () => [],
        readScorecards: () => [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'error' }] });
      expect(evidence.recorded).toBe(true);
      const o = runFixture({ readEvidence: () => ({ ...evidence, loopPayload: payload() }),
        readStatus: () => kind === 'missing' ? null : { status: 'finished', result: { status: 'error' } } });
      const out = runRedTeamOnSkip(o);
      expect(out.rows[0]).toMatchObject({ action: 'skip',
        why: kind === 'missing' ? 'prior result unknown (status missing); not re-run' : 'prior result error (status finished); not re-run' });
      expect(out.dispatched).toEqual([]); expect(o.dispatch).not.toHaveBeenCalled();
      expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 } }); expect(o.lastDispatch.size).toBe(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('dry run calls no dispatch and spends no capacity or cooldown', () => {
    const o = runFixture({ dryRun: true }); const out = runRedTeamOnSkip(o);
    expect(o.dispatch).not.toHaveBeenCalled(); expect(out.dispatched).toEqual([]);
    expect(o.capacity.budget.left).toBe(1); expect(o.lastDispatch.size).toBe(0);
  });
  it.each([{ lanes: 0 }, { lanes: 1, budget: { left: 0 } }])('does not dispatch with exhausted capacity %j', capacity => {
    const o = runFixture({ capacity }); runRedTeamOnSkip(o); expect(o.dispatch).not.toHaveBeenCalled();
  });
  it('host-denied capacity blocks recovery without consuming lanes, budget or host starts', () => {
    const take = vi.fn(), capacity = { lanes: 3, budget: { left: 3 }, remainingStarts: 0, take };
    const o = runFixture({ capacity });
    const out = runRedTeamOnSkip(o);
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(out.dispatched).toEqual([]);
    expect(out.rows[0].why).toBe('no review capacity left');
    expect(capacity).toEqual({ lanes: 3, budget: { left: 3 }, remainingStarts: 0, take });
    expect(take).not.toHaveBeenCalled();
    expect(o.lastDispatch.size).toBe(0);
  });
  it('bounds recovery by the remaining shared host cap despite spare lanes and live-review budget', () => {
    const take = vi.fn();
    const o = runFixture({ capacity: { lanes: 5, budget: { left: 5 }, remainingStarts: 1, take } });
    for (const prNumber of [5530, 5531, 5532]) {
      o.plan.refusals.push({ kind: 'already-reviewed-head', prNumber, headSha: head });
      o.rawPrs.push({ number: prNumber, headRefOid: head, comments: [] });
    }
    const out = runRedTeamOnSkip(o);
    expect(out.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(o.dispatch).toHaveBeenCalledTimes(1);
    expect(o.capacity).toEqual({ lanes: 4, budget: { left: 4 }, remainingStarts: 0, take });
    expect(take).toHaveBeenCalledTimes(1);
    expect(out.notStarted).toHaveLength(3);
  });
  it.each(['dry-run', 'skipped', 'no-job'])('%s consumes no host start', kind => {
    const take = vi.fn();
    const o = runFixture({ capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
      dryRun: kind === 'dry-run',
      dispatch: vi.fn(() => kind === 'skipped' ? { skipped: 'lane-cooloff' } : {}) });
    expect(runRedTeamOnSkip(o).dispatched).toEqual([]);
    expect(o.capacity.remainingStarts).toBe(1);
    expect(take).not.toHaveBeenCalled();
  });
  it('a throwing recovery dispatch consumes host capacity because a spawn may have occurred', () => {
    const take = vi.fn();
    const o = runFixture({ capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
      dispatch: vi.fn(() => { throw Error('unknown start'); }) });
    o.plan.refusals.push({ kind: 'already-reviewed-head', prNumber: 5530, headSha: head });
    o.rawPrs.push({ number: 5530, headRefOid: head, comments: [] });
    const out = runRedTeamOnSkip(o);
    expect(out.rows[0].why).toBe('dispatch failed; start unknown: unknown start');
    expect(o.dispatch).toHaveBeenCalledTimes(1);
    expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 }, remainingStarts: 0, take });
    expect(take).toHaveBeenCalledTimes(1);
  });
  it('dispatches the existing job, spends capacity and records cooldown only for starts', () => {
    const log = vi.fn(), o = runFixture({ log, preferLane: 7 }); const out = runRedTeamOnSkip(o);
    expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh', preferLane: 7 });
    expect(out.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(o.capacity).toEqual({ lanes: 0, budget: { left: 0 } }); expect(o.lastDispatch.size).toBe(1);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenNthCalledWith(1, 'review-daemon: mergeOnlyCarry=off (fixture); carryAcrossRebase=on (fixture)');
    expect(log.mock.calls[1][0]).toContain('dispatched (fresh)');
  });
  it('a skipped dispatch retains no cooldown and refunds capacity', () => {
    const o = runFixture({ dispatch: () => ({ skipped: 'lane-cooloff' }) });
    expect(runRedTeamOnSkip(o).notStarted).toEqual([{ prNumber: pr, reason: 'lane-cooloff' }]);
    expect(o.lastDispatch.size).toBe(0); expect(o.capacity.budget.left).toBe(1);
  });
  it.each([false, true])('a live-job refusal refunds only an already-counted pid (counted: %s)', counted => {
    const o = runFixture({ dispatch: () => ({ skipped: 'live-job', jobPid: 99 }),
      capacity: { lanes: 1, budget: { left: 1, countedJobPids: new Set(counted ? [99] : []) } } });
    runRedTeamOnSkip(o);
    expect(o.capacity.budget.left).toBe(counted ? 1 : 0); expect(o.lastDispatch.size).toBe(0);
  });
  it('a throw retains the reservation and becomes a row, never an exception', () => {
    const o = runFixture({ dispatch: () => { throw Error('failed'); } });
    expect(runRedTeamOnSkip(o).rows[0].why).toBe('dispatch failed; start unknown: failed');
    expect(o.capacity.budget.left).toBe(0); expect(o.lastDispatch.size).toBe(0);
  });
  it.each(['behind origin/main — refusing', 'stale guard', 'stale abandonment refused'])(
    'a pre-start refusal refunds capacity, logs the cause and retries next tick: %s', message => {
      const take = vi.fn(), log = vi.fn();
      const o = runFixture({ log, capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
        dispatch: vi.fn(() => { throw new PreStartDispatchRefusalError(message); }) });
      const out = runRedTeamOnSkip(o);
      expect(out.rows[0]).toMatchObject({ action: 'skip', why: `dispatch refused before start: ${message}` });
      expect(out.dispatched).toEqual([]);
      expect(o.capacity).toEqual({ lanes: 2, budget: { left: 2 }, remainingStarts: 1, take });
      expect(take).not.toHaveBeenCalled(); expect(o.lastDispatch.size).toBe(0);
      expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#${pr} red-team dispatch threw: ${message}`);
      runRedTeamOnSkip(o);
      expect(o.dispatch).toHaveBeenCalledTimes(2);
    });
  it('the real staleness guard emits a pre-start refusal that refunds recovery capacity', () => {
    const take = vi.fn(), log = vi.fn();
    const o = runFixture({ log, capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
      dispatch: () => assertMainNotStale('/fixture', () => ({ action: 'warn', behind: 1 }), {
        listBehindFiles: () => null, lastGood: () => null, rebuildGrace: () => null,
      }) });
    const out = runRedTeamOnSkip(o);
    expect(out.rows[0].why).toMatch(/^dispatch refused before start: .*behind origin\/main/);
    expect(o.capacity).toEqual({ lanes: 2, budget: { left: 2 }, remainingStarts: 1, take });
    expect(take).not.toHaveBeenCalled(); expect(o.lastDispatch.size).toBe(0);
    expect(log).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenNthCalledWith(1, 'review-daemon: mergeOnlyCarry=off (fixture); carryAcrossRebase=on (fixture)');
    expect(log.mock.calls[1][0]).toContain('red-team dispatch threw: review-dispatch:');
    expect(log).toHaveBeenNthCalledWith(3,
      `review-daemon: ${repo}#${pr} already-reviewed-head — red team not dispatched for head ${head.slice(0, 12)}: ${out.rows[0].why}`);
  });
  it('an unclassified dispatch error logs boom and retains all start reservations', () => {
    const take = vi.fn(), log = vi.fn();
    const o = runFixture({ log, capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
      dispatch: () => { throw Error('boom'); } });
    const out = runRedTeamOnSkip(o);
    expect(out.rows[0]).toMatchObject({ action: 'skip', why: 'dispatch failed; start unknown: boom' });
    expect(out.dispatched).toEqual([]);
    expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 }, remainingStarts: 0, take });
    expect(take).toHaveBeenCalledOnce(); expect(o.lastDispatch.size).toBe(0);
    expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#${pr} red-team dispatch threw: boom`);
  });
  it.each(['stale post-spawn record', 'refusing post-spawn cleanup', 'behind origin/main — refusing'])(
    'a post-spawn keyword-bearing error consumes every reservation: %s', message => {
      const take = vi.fn(), spawn = vi.fn(), log = vi.fn();
      const o = runFixture({ log, capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 1, take },
        dispatch: vi.fn(() => { spawn(); throw Error(message); }) });
      const out = runRedTeamOnSkip(o);
      expect(spawn).toHaveBeenCalledOnce();
      expect(out.rows[0]).toMatchObject({ action: 'skip', why: `dispatch failed; start unknown: ${message}` });
      expect(out.dispatched).toEqual([]);
      expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 }, remainingStarts: 0, take });
      expect(take).toHaveBeenCalledOnce(); expect(o.lastDispatch.size).toBe(0);
      expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#${pr} red-team dispatch threw: ${message}`);
    });
  it('bounds oversized dispatch error text and strips controls from rows and logs', () => {
    const log = vi.fn(), message = `boom\n\u001b${'x'.repeat(500)}`;
    const o = runFixture({ log, dispatch: () => { throw Error(message); } });
    const out = runRedTeamOnSkip(o);
    const text = `boom  ${'x'.repeat(294)}`;
    expect(out.rows[0].why).toBe(`dispatch failed; start unknown: ${text}`);
    expect(log).toHaveBeenCalledWith(`review-daemon: ${repo}#${pr} red-team dispatch threw: ${text}`);
    expect(o.capacity.budget.left).toBe(0);
  });
  it('bounds starts across multiple refusals', () => {
    const o = runFixture();
    o.plan.refusals.push({ kind: 'already-reviewed-head', prNumber: 5530, headSha: head });
    o.rawPrs.push({ number: 5530, headRefOid: head, comments: [] });
    expect(runRedTeamOnSkip(o).dispatched).toHaveLength(1); expect(o.dispatch).toHaveBeenCalledTimes(1);
  });
});


describe('PR 5890 review-pr status payloads', () => {
  it('a finished string resumed result survives normalization and resumes with completed seat evidence', () => {
    const status = { status: 'finished', result: 'resumed' };
    expect(normalizeRedTeamResult(status.result)).toEqual({ priorResult: 'resumed', priorComment: undefined });
    expect(decide({ readStatus: () => status,
      readEvidence: () => ({ loopPayload: payload(), recorded: true, completedRecorded: true }) }))
      .toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it.each(['resumed', 'ran', { status: 'resumed' }])('review-pr row %j with no seat dispatches fresh', result => {
    const loopPayload = { ...payload(), op: 'review-pr' };
    const row = { repo, pr: 5762, head, status: 'finished', result, loopPayload };
    expect(decide({ readStatus: () => row })).toMatchObject({ action: 'dispatch', mode: 'fresh' });
  });
  it('bare resumed with a clean seat dispatches from that seat', () => {
    const row = { repo, pr: 5762, head, status: 'finished', result: 'resumed', loopPayload: { ...payload(), op: 'review-pr' } };
    expect(decide({ readStatus: () => row,
      readEvidence: () => ({ loopPayload: payload(), recorded: true, cleanRecorded: true }) }))
      .toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
  it('an incomplete seat cannot authorize legacy string ran recovery', () => {
    expect(decide({ readStatus: () => ({ repo, pr, head, status: 'finished', result: 'ran', loopPayload: { ...payload(), op: 'review-pr' } }),
      readEvidence: () => ({ loopPayload: payload(), recorded: true, seatRecorded: true, completedRecorded: false }) }).action).toBe('skip');
  });
  it('a completed seat with confirmed breaks resumes effects without authorizing another model call', () => {
    expect(decide({ readStatus: () => ({ repo, pr, head, status: 'finished', result: 'ran', loopPayload: { ...payload(), op: 'review-pr' } }),
      readEvidence: () => ({ loopPayload: payload(), recorded: true, seatRecorded: true, completedRecorded: true }) }))
      .toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
});


describe('card-only head move recovery', () => {
  const fromSha = 'b'.repeat(40);
  const oldPayload = () => ({ verdict: { verdict: 'changes' }, findings: { read: {
    netBasis: { rev: fromSha }, diffText: '+card', netChangedFiles: ['backlog/123-card.md'],
  } } });
  const oldEvidence = () => {
    const loopPayload = oldPayload();
    return { loopPayload, recorded: false, seatRecorded: false, completedRecorded: false, inFlight: false,
      status: { head: fromSha, status: 'finished', result: 'skipped', skipCardOnly: true, loopPayload: structuredClone(loopPayload) } };
  };
  // One row per top-level conjunct of cardOnlyHeadMoveCandidate. Keep this list
  // aligned with the predicate so overlapping planner guards cannot hide a missing check.
  it.each([
    // Real-head validity is also implied by the matching-head and settleable-status guards.
    ['real read head', e => { e.loopPayload.findings.read.netBasis.rev = 'unknown'; }],
    ['moved read head', e => { e.loopPayload.findings.read.netBasis.rev = head; e.status.head = head; e.status.loopPayload.findings.read.netBasis.rev = head; }],
    ['card-only read', e => { e.loopPayload.findings.read.netChangedFiles = ['scripts/code.mjs']; }],
    ['settleable skip', e => { e.status.result = 'ran'; }],
    ['matching status head', e => { e.status.head = 'c'.repeat(40); e.status.loopPayload.findings.read.netBasis.rev = e.status.head; }],
    ['no recorded result', e => { e.recorded = true; }],
    ['no recorded seat', e => { e.seatRecorded = true; }],
    ['not in flight', e => { e.inFlight = true; }],
    ['not queued', e => { e.queued = true; }],
  ])('moved candidate requires %s', (_clause, mutate) => {
    const evidence = oldEvidence();
    expect(cardOnlyHeadMoveCandidate(evidence, head)).toBe(true);
    mutate(evidence);
    expect(cardOnlyHeadMoveCandidate(evidence, head)).toBe(false);
  });
  it.each(['numbering-only', 'card-only'])('%s move dispatches fresh despite a not-owed old review', kind => {
    const proveMove = vi.fn(() => ({ ok: true, kind }));
    expect(decide({ readEvidence: oldEvidence, proveMove })).toMatchObject({ action: 'dispatch', mode: 'fresh' });
    expect(proveMove).toHaveBeenCalledWith({ fromSha, toSha: head });
  });
  it.each(['code change', 'unprovable move'])('keeps the skip for %s', reason => {
    expect(decide({ readEvidence: oldEvidence, proveMove: () => ({ ok: false, reason }) }).action).toBe('skip');
  });
  it.each([
    { recorded: true }, { seatRecorded: true }, { inFlight: true }, { queued: true },
    { status: null }, { completedRecorded: true },
  ])('does not dispatch with existing or unknown evidence %j', over => {
    expect(decide({ readEvidence: () => ({ ...oldEvidence(), ...over }), proveMove: () => ({ ok: true }) }).action).toBe('skip');
  });
  it.each(['missing head', 'status head mismatch', 'code read', 'not skipped', 'skip disabled'])('refuses %s provenance', kind => {
    const evidence = oldEvidence();
    if (kind === 'missing head') delete evidence.loopPayload.findings.read.netBasis.rev;
    if (kind === 'status head mismatch') {
      evidence.status.head = 'c'.repeat(40);
      evidence.status.loopPayload.findings.read.netBasis.rev = evidence.status.head;
    }
    if (kind === 'code read') evidence.loopPayload.findings.read.netChangedFiles = ['scripts/code.mjs'];
    if (kind === 'not skipped') evidence.status.result = 'ran';
    if (kind === 'skip disabled') evidence.status.skipCardOnly = false;
    expect(decide({ readEvidence: () => evidence, proveMove: () => ({ ok: true }) }).action).toBe('skip');
  });
  it('observes cooldown and existing live-head state after the proof', () => {
    const base = { readEvidence: oldEvidence, proveMove: () => ({ ok: true }) };
    expect(decide({ ...base, lastDispatch: new Map([[`${repo}#${pr}@${head}`, 200_001]]) }).why).toBe('retry cooldown active');
    expect(decide({ ...base, readStatus: () => ({ status: 'finished' }) }).action).toBe('skip');
  });
  it('runner uses the injected move proof and dispatches the normal red-team-only job', () => {
    const dispatch = vi.fn(() => ({ jobPid: 42 }));
    const out = runRedTeamOnSkip({ ...fixture(), plan: { refusals: fixture().refusals },
      now: () => 2_000_000, readEvidence: oldEvidence, proveMove: () => ({ ok: true }),
      capacity: { lanes: 1 }, dispatch });
    expect(out.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledWith({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' });
  });
  it('runner default move proof forwards exec, cwd and mainRef to the numbering proof', () => {
    const exec = vi.fn(), cwd = '/fixture/checkout', mainRef = 'fixture/main';
    const detector = vi.spyOn(numbering, 'proveNumberingOnlyMove').mockReturnValue({ ok: true, kind: 'numbering-only' });
    try {
      const dispatch = vi.fn(() => ({ jobPid: 42 }));
      const out = runRedTeamOnSkip({ ...fixture(), plan: { refusals: fixture().refusals },
        now: () => 2_000_000, readEvidence: oldEvidence, exec, cwd, mainRef,
        capacity: { lanes: 1 }, dispatch, lastDispatch: new Map() });
      expect(out.dispatched).toHaveLength(1);
      expect(detector).toHaveBeenCalledWith({ exec, cwd, mainRef, fromSha, toSha: head });
      expect(dispatch).toHaveBeenCalledWith({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' });
    } finally { detector.mockRestore(); }
  });
  it('runner default move proof executes the card-path proof with its supplied cwd', () => {
    const cwd = '/fixture/checkout';
    const exec = vi.fn((file, args, options) => {
      expect(file).toBe('git');
      expect(options.cwd).toBe(cwd);
      if (args[0] === 'merge-base') return '';
      if (args[0] === 'rev-list') return `${head} ${fromSha}`;
      if (args[0] === 'diff-tree') return 'backlog/123-card.md\0';
      throw Error('not numbering');
    });
    const out = runRedTeamOnSkip({ ...fixture(), plan: { refusals: fixture().refusals },
      now: () => 2_000_000, readEvidence: oldEvidence, exec, cwd, lastDispatch: new Map(),
      capacity: { lanes: 1 }, dispatch: () => ({ jobPid: 42 }) });
    expect(out.dispatched).toHaveLength(1);
    expect(exec).toHaveBeenCalledWith('git', expect.arrayContaining(['diff-tree', head]), expect.objectContaining({ cwd }));
  });
});

describe('proveCardOnlyHeadMove', () => {
  const fromSha = 'b'.repeat(40), toSha = head;
  it('reuses the numbering detector before checking card paths', () => {
    const proof = { ok: true, kind: 'numbering-only' };
    const detector = vi.spyOn(numbering, 'proveNumberingOnlyMove').mockReturnValue(proof);
    const exec = vi.fn();
    try {
      expect(proveCardOnlyHeadMove({ exec, fromSha, toSha, cwd: 'checkout', mainRef: 'main' })).toBe(proof);
      expect(detector).toHaveBeenCalledWith({ exec, fromSha, toSha, cwd: 'checkout', mainRef: 'main' });
      expect(exec).not.toHaveBeenCalled();
    } finally { detector.mockRestore(); }
  });
  it('carries a renumber plus docs id rewrite through the real numbering detector', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'red-team-numbering-'));
    const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      git(['init', '-q']);
      git(['config', 'user.name', 'Numbering Test']);
      git(['config', 'user.email', 'test@example.com']);
      mkdirSync(join(cwd, 'backlog'));
      mkdirSync(join(cwd, 'docs', 'agent'), { recursive: true });
      writeFileSync(join(cwd, 'backlog/xabcdef-card.md'), '---\ntitle: card\n---\n');
      writeFileSync(join(cwd, 'docs/agent/testing.md'), 'See xabcdef.\n');
      git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
      const fromSha = git(['rev-parse', 'HEAD']);
      git(['update-ref', 'refs/remotes/fixture/main', fromSha]);
      git(['mv', 'backlog/xabcdef-card.md', 'backlog/123-card.md']);
      writeFileSync(join(cwd, 'backlog/123-card.md'), '---\nbornAs: xabcdef\ntitle: card\n---\n');
      writeFileSync(join(cwd, 'docs/agent/testing.md'), 'See 123.\n');
      git(['add', '-A']); git(['commit', '-q', '-m', 'drain: JIT-number xabcdef→#123 at land (#2288)']);
      const toSha = git(['rev-parse', 'HEAD']);
      const exec = vi.fn(() => { throw Error('numbering proof must own its Git reader'); });
      expect(proveCardOnlyHeadMove({ exec, fromSha, toSha, cwd, mainRef: 'fixture/main' }))
        .toMatchObject({ ok: true, commits: [toSha], pairs: [['xabcdef', '123']] });
      expect(exec).not.toHaveBeenCalled();
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  const c1 = 'c'.repeat(40);
  const fake = ({ ancestor = true, revList = `${c1} ${fromSha}`, tree }) => vi.fn((file, args) => {
    if (args[0] === 'merge-base') { if (!ancestor) throw Error('not ancestor'); return ''; }
    if (args[0] === 'rev-list') return revList;
    if (args[0] === 'diff-tree') return tree;
    throw Error('not numbering');
  });
  const history = count => Array.from({ length: count }, (_, i) => (i + 1).toString(16).padStart(40, '0'));
  const revListFor = commits => commits.map((sha, i) => `${sha} ${commits[i + 1] ?? fromSha}`).join('\n');
  it('accepts exactly 20 card-only commits and inspects every commit within bounded Git calls', () => {
    const commits = history(20), exec = fake({ revList: revListFor(commits), tree: 'backlog/123-card.md\0' });
    expect(proveCardOnlyHeadMove({ exec, fromSha, toSha: commits[0], cwd: 'checkout' })).toMatchObject({ ok: true, kind: 'card-only' });
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'diff-tree').map(([, args]) => args.at(-1))).toEqual(commits);
    expect(exec).toHaveBeenCalledWith('git', ['rev-list', '--max-count=21', '--parents', `${fromSha}..${commits[0]}`],
      expect.objectContaining({ cwd: 'checkout', timeout: 10_000, maxBuffer: 1024 * 1024 }));
  });
  it('rejects a history over MAX_COMMITS', () => {
    for (const count of [20, 21]) {
      const commits = history(count), exec = fake({ revList: revListFor(commits), tree: 'backlog/123-card.md\0' });
      expect(proveCardOnlyHeadMove({ exec, fromSha, toSha: commits[0] }).ok, `${count} card-only commits`).toBe(count === 20);
      expect(exec.mock.calls.filter(([, args]) => args[0] === 'diff-tree')).toHaveLength(count === 20 ? 20 : 0);
    }
  });
  it.each(['', c1])('rejects empty or zero-parent history %j', revList => {
    expect(proveCardOnlyHeadMove({ exec: fake({ revList, tree: 'backlog/123-card.md\0' }), fromSha, toSha }).ok).toBe(false);
  });
  it('rejects an intermediate non-card commit', () => {
    // Both two-commit orders reject first-only/last-only inspection; the middle of three rejects endpoints-only inspection.
    for (const [count, badIndex] of [[2, 0], [2, 1], [3, 0], [3, 1], [3, 2]]) {
      const commits = history(count);
      const exec = fake({ revList: revListFor(commits), tree: 'backlog/123-card.md\0' });
      const read = exec.getMockImplementation();
      exec.mockImplementation((file, args, options) => args[0] === 'diff-tree' && args.at(-1) === commits[badIndex]
        ? 'scripts/code.mjs\0' : read(file, args, options));
      expect(proveCardOnlyHeadMove({ exec, fromSha, toSha: commits[0] }).ok,
        `non-card commit at index ${badIndex} of ${count}`).toBe(false);
    }
  });
  it('requires --no-renames and sees a code-to-card rename', () => {
    const exec = fake({ revList: `${toSha} ${fromSha}`, tree: 'backlog/123-card.md\0' }), read = exec.getMockImplementation();
    exec.mockImplementation((file, args, options) => args[0] === 'diff-tree' && args.includes('--no-renames')
      ? 'scripts/code.mjs\0backlog/123-card.md\0' : read(file, args, options));
    expect(proveCardOnlyHeadMove({ exec, fromSha, toSha }).ok).toBe(false);
    expect(exec).toHaveBeenCalledWith('git', expect.arrayContaining(['diff-tree', '--no-renames', toSha]), expect.anything());
  });
  it.each([
    ['backlog/123-card.md\0', true],
    ['backlog/123-card.md\0scripts/code.mjs\0', false],
    ['scripts/code.mjs\0backlog/123-moved.md\0', false],
    ['', false], ['backlog/123-card.md', false], ['x'.repeat(1024 * 1024 + 1) + '\0', false],
  ])('fails closed unless every commit contains only card paths (case %#)', (tree, ok) => {
    const exec = fake({ tree });
    expect(proveCardOnlyHeadMove({ exec, fromSha, toSha, cwd: 'checkout' }).ok).toBe(ok);
  });
  it('refuses a non-descendant head, a merge commit, and submodule-blind diffs', () => {
    expect(proveCardOnlyHeadMove({ exec: fake({ ancestor: false, tree: 'backlog/1-a.md\0' }), fromSha, toSha }).ok).toBe(false);
    expect(proveCardOnlyHeadMove({ exec: fake({ revList: `${c1} ${fromSha} ${'d'.repeat(40)}`, tree: 'backlog/1-a.md\0' }), fromSha, toSha }).ok).toBe(false);
    const exec = fake({ tree: 'backlog/1-a.md\0' });
    proveCardOnlyHeadMove({ exec, fromSha, toSha });
    expect(exec).toHaveBeenCalledWith('git', expect.arrayContaining(['diff-tree', '--ignore-submodules=none', '--no-ext-diff']), expect.anything());
  });
  it('refuses missing heads and unreadable Git evidence', () => {
    const exec = () => { throw Error('missing commit'); };
    expect(proveCardOnlyHeadMove({ exec, toSha }).ok).toBe(false);
    expect(proveCardOnlyHeadMove({ exec, fromSha, toSha }).ok).toBe(false);
  });
});


describe('R100 recovery regressions', () => {
  const old = 'b'.repeat(40);
  const trusted = body => ({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
  const carryOptions = () => runFixture({
    rawPrs: [{ number: pr, headRefOid: head, labels: ['review:accepted'], reviews: [], comments: [
      trusted(`✅ review — accepted\n<!-- reviewed-sha: ${old} -->`),
      trusted(`${redTeamMarker(pr, old)}\nRed team not required on this head: card-only diff`),
      trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n<!-- reviewed-sha: ${head} -->\n<!-- numbering-restamp: from=${old} to=${head} -->`),
    ] }], readEvidence: () => ({ inFlight: false, recorded: false }),
  });

  it.each(['carry', 'clear'].flatMap(action => [
    [action, 'post', 'offline', () => Error('offline')],
    [action, 'post', 'unprintable error', () => ({ message: { toString: null } })],
    [action, 'label sync', 'offline', () => Error('offline')],
    [action, 'label sync', 'unprintable error', () => ({ message: { toString: null } })],
  ]))('%s publication failing at %s (%s) skips without spending capacity', (action, stage, why, error) => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-publish-failure-'));
    const o = action === 'carry' ? carryOptions() : runFixture({
      rawPrs: [{ number: pr, headRefOid: head, labels: ['review:accepted'], reviews: [],
        comments: [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)] }],
      readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
        status: { status: 'finished', result: 'not-owed' } }),
      readStatus: () => ({ status: 'finished', result: 'not-owed' }),
    });
    o.env = { WE_SHARED_RUNS_DIR: join(dir, 'runs') };
    const raw = o.rawPrs[0];
    const failure = action === 'clear' && stage === 'post'
      ? `clear failed: policy-clear comment failed: ${why}` : `${action} failed: ${why}`;
    runGhSync.mockReset();
    runGhSync.mockImplementation((_args, options) => {
      if (stage === 'post') throw error();
      raw.comments.push(trusted(options.input));
    });
    if (stage === 'label sync') o.syncLabels.mockImplementation(() => { throw error(); });
    try {
      const out = runRedTeamOnSkip(o);
      expect(out).toMatchObject({ rows: [{ action: 'skip', why: failure }],
        dispatched: [], notStarted: [] });
      expect(runGhSync).toHaveBeenCalledOnce();
      expect(o.syncLabels).toHaveBeenCalledTimes(stage === 'post' ? 0 : 1);
      expect(Boolean(redTeamForHead(raw.comments, pr, head))).toBe(stage === 'label sync');
      expect(o.dispatch).not.toHaveBeenCalled();
      expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 } });
      expect(o.lastDispatch.size).toBe(0);
      // A visible comment deduplicates the next tick; label repair belongs to the label sweep.
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: stage === 'post'
        ? failure : 'red-team result already on head' });
      expect(runGhSync).toHaveBeenCalledTimes(stage === 'post' ? 2 : 1);
      expect(o.syncLabels).toHaveBeenCalledTimes(stage === 'post' ? 0 : 1);
    } finally {
      runGhSync.mockReset();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['carry', 'not-owed', 'full-review'].flatMap(mode =>
    ['stale fork', 'invalid ancestor', 'changed clearance'].map(kind => ({ mode, kind }))))(
    'refuses $mode publication with a canonical rejected re-stamp: $kind', ({ mode, kind }) => {
      const o = carryOptions(), raw = o.rawPrs[0];
      raw.reviews = [];
      o.settle = vi.fn(() => ({ outcome: 'policy-clear' }));
      if (mode === 'not-owed') {
        const status = { status: 'finished', result: 'not-owed' };
        o.readStatus = () => status;
        o.readEvidence = () => ({ loopPayload: payload(), inFlight: false, recorded: false,
          seatRecorded: false, status });
      }
      const intermediate = 'c'.repeat(40);
      const restamp = (from, to) => trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n<!-- reviewed-sha: ${to} -->\n<!-- numbering-restamp: from=${from} to=${to} -->`);
      if (kind === 'stale fork') raw.comments.splice(2, 0, restamp(old, intermediate));
      if (kind === 'invalid ancestor') {
        raw.comments.splice(2, 0, restamp(intermediate, old));
      }
      if (kind === 'changed clearance') {
        raw.comments[0].body += '\n<!-- cleared-human: reviewer -->';
      }
      if (mode === 'full-review') {
        raw.comments.splice(1, 1);
        o.readEvidence = () => ({ inFlight: false, recorded: false, seatRecorded: false });
      }
      expect(numbering.strandedNumberingRecords(raw.comments, raw.reviews)).not.toHaveLength(0);
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
        why: 'invalid acceptance re-stamp; withdraw stranded records before recovery' });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.settle).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
      expect(o.dispatch).not.toHaveBeenCalled();
    });

  it('preserves policy-clear carry across a valid sequential re-stamp chain', () => {
    const o = carryOptions(), raw = o.rawPrs[0], intermediate = 'c'.repeat(40);
    raw.comments.splice(2, 0,
      trusted(`📌 review — acceptance re-stamped after a rebase (no new review)\n<!-- reviewed-sha: ${intermediate} -->\n<!-- numbering-restamp: from=${old} to=${intermediate} -->`),
      trusted(`${redTeamMarker(pr, intermediate)}\nRed team not required on this head: card-only diff`));
    raw.comments.at(-1).body = raw.comments.at(-1).body.replace(`from=${old}`, `from=${intermediate}`);
    expect(numbering.strandedNumberingRecords(raw.comments, raw.reviews)).toEqual([]);
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'carry', from: intermediate });
    expect(runGhSync).toHaveBeenCalledOnce();
    expect(o.syncLabels).toHaveBeenCalledOnce();
    expect(o.dispatch).not.toHaveBeenCalled();
  });

  const publicationOptions = kind => {
    const o = kind === 'carry' ? carryOptions() : runFixture({
      readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
        status: kind === 'finished/not-owed' ? { status: 'finished', result: 'not-owed' } : null }),
      readStatus: () => kind === 'finished/not-owed' ? { status: 'finished', result: 'not-owed' } : null,
    });
    if (kind !== 'carry') {
      o.rawPrs[0].labels = ['review:accepted'];
      o.rawPrs[0].comments = [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)];
    }
    o.settle = vi.fn(() => ({ outcome: 'policy-clear' }));
    return o;
  };
  describe.each(['carry', 'finished/not-owed'])('%s acceptance evidence audit', kind => {
    function options() {
      const o = publicationOptions(kind);
      o.rawPrs[0].reviews = [];
      for (const comment of o.rawPrs[0].comments) comment.createdAt = '2026-10-09T14:00:00Z';
      return o;
    }
    function expectSkip(o, why) {
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', ...(why ? { why } : {}) });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.settle).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
      expect(o.dispatch).not.toHaveBeenCalled();
    }
    it('publishes with readable reviews and established acceptance on the live head', () => {
      const o = options();
      expect(runRedTeamOnSkip(o).rows[0].action).toBe(kind === 'carry' ? 'carry' : 'clear');
    });
    it('refuses a formal CHANGES_REQUESTED review after acceptance', () => {
      const o = options();
      o.rawPrs[0].reviews = [{ state: 'CHANGES_REQUESTED', submittedAt: '2026-10-09T15:00:00Z',
        author: { login: 'reviewer' } }];
      expectSkip(o);
    });
    it.each([undefined, null, {}])('refuses unreadable formal reviews %j for operator inspection', reviews => {
      const o = options(); o.rawPrs[0].reviews = reviews;
      o.readReviews = vi.fn(() => reviews);
      expectSkip(o, 'PR reviews unreadable; inspect formal reviews before policy-clear');
      expect(o.readReviews).toHaveBeenCalledWith({ repo, pr });
    });
    if (kind !== 'carry') {
      it.each(['missing', 'untrusted', 'wrong-head'])('refuses %s acceptance evidence', evidence => {
        const o = options();
        if (evidence === 'missing') o.rawPrs[0].comments = [];
        if (evidence === 'untrusted') o.rawPrs[0].comments[0].author = { login: 'stranger' };
        if (evidence === 'wrong-head') o.rawPrs[0].comments[0].body = o.rawPrs[0].comments[0].body.replace(head, old);
        expectSkip(o, 'stored review does not owe a red team');
      });
    }
  });
  describe.each(['carry', 'finished/not-owed'])('%s publication guard', kind => {
    it.each(['Please hold this acceptance', 'manifest baseline mismatch', '🔁 review — changes requested'])(
      'refuses a later hold comment after acceptance: %s', body => {
        const o = publicationOptions(kind);
        o.rawPrs[0].comments.push(trusted(body));
        runGhSync.mockClear();
        expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
          why: 'later verdict or hold supersedes acceptance' });
        expect(runGhSync).not.toHaveBeenCalled();
        expect(o.settle).not.toHaveBeenCalled();
        expect(o.syncLabels).not.toHaveBeenCalled();
        expect(o.dispatch).not.toHaveBeenCalled();
      });
    it('finished not-owed clears despite the stale red-team:pending status label (D-R338)', () => {
      const o = publicationOptions(kind);
      o.rawPrs[0].labels.push('red-team:pending');
      expect(runRedTeamOnSkip(o).rows[0].action).toBe(kind === 'carry' ? 'skip' : 'clear');
    });
    it.each(['red-team:blocked', 'red-team:pending', 'review:changes', 'review:human', 'review:pending',
      'review:held-mechanical', 'review:awaiting-advisory', 'review:prep', 'review:future-hold',
      'review-status:pending', 'review-status:future-hold']
      .flatMap(label => [label, { name: label }]))('refuses a conflicting label %j', label => {
      // The stale pending status of a finished not-owed head is the state being settled, not a hold (D-R338).
      if (kind === 'finished/not-owed' && (label === 'red-team:pending' || label?.name === 'red-team:pending')) return;
      const o = publicationOptions(kind);
      o.rawPrs[0].labels.push(label);
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
        why: 'conflicting label prevents policy-clear' });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.settle).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  });
  it.each(['fresh', 'resume'].flatMap(mode => [
    ...['red-team:blocked', 'red-team:pending', 'review:changes', 'review:human', 'review:pending']
      .flatMap(label => [label, { name: label }]).map(label => ({ mode, label })),
    ...['Please hold this acceptance', 'manifest baseline mismatch', '🔁 review — changes requested']
      .map(body => ({ mode, body })),
  ]))('publication guard preserves the complete $mode dispatch plan with $label / $body', ({ mode, label, body }) => {
    const o = publicationOptions('null-status');
    const completed = mode === 'resume';
    const input = fixture({ rawPrs: o.rawPrs,
      readEvidence: () => ({ loopPayload: payload(), recorded: completed,
        seatRecorded: completed, completedRecorded: completed }),
      readStatus: () => completed ? { status: 'finished', result: 'ran' } : null,
    });
    const expected = planRedTeamOnSkip(input);
    expect(expected).toEqual([{ prNumber: pr, head, action: 'dispatch', mode,
      why: completed ? 'recorded pass needs its result comment/effects' : 'head never had a red-team pass' }]);
    if (label) input.rawPrs[0].labels.push(label);
    if (body) input.rawPrs[0].comments.push(trusted(body));
    expect(planRedTeamOnSkip(input)).toEqual(expected);
  });
  it.each(['untrusted', 'extra-prose', 'malformed-marker'])(
    'source policy-clear remains a possible hold with %s', kind => {
      const comments = carryOptions().rawPrs[0].comments.slice(0, 2);
      if (kind === 'untrusted') comments[1].author = { login: 'stranger' };
      if (kind === 'extra-prose') comments[1].body += '\nPlease hold this acceptance';
      if (kind === 'malformed-marker') comments[1].body = comments[1].body.replace(old, 'bad');
      expect(latestAcceptRecord(comments).laterVerdict).toBe(true);
    });
  it.each(['status', 'recorded', 'seatRecorded', 'completedRecorded', 'blocked-label', 'withheld'])(
    'refuses policy carry with live-head %s evidence', kind => {
      const o = carryOptions();
      if (kind === 'status' || kind === 'withheld') o.readStatus = () => ({ status: 'finished',
        result: kind === 'withheld' ? { status: 'ran', comment: 'withheld' } : 'error' });
      else if (kind === 'blocked-label') o.rawPrs[0].labels.push('red-team:blocked');
      else o.readEvidence = () => ({ inFlight: false, [kind]: true });
      expect(runRedTeamOnSkip(o).rows[0].action).not.toBe('carry');
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each(['Please hold this acceptance', 'manifest baseline mismatch'])(
    'refuses policy carry after a later hold: %s', body => {
      const o = carryOptions();
      o.rawPrs[0].comments.push(trusted(body));
      expect(runRedTeamOnSkip(o).rows[0].action).not.toBe('carry');
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each(['Please hold this acceptance', 'manifest baseline mismatch', '🔁 review — changes requested'])(
    'refuses policy carry when the source acceptance was held before re-stamp: %s', body => {
      const o = carryOptions();
      o.rawPrs[0].comments.splice(2, 0, trusted(body));
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each([null, 'finished'].flatMap(status =>
    ['changes', 'needs-human', undefined].flatMap(verdict =>
      [undefined, 'red-team:blocked', 'red-team:pending', 'review:changes', 'review:human', 'review:pending']
        .map(label => [status, verdict, label]))))(
    'refuses stored clear with status %s, verdict %s, label %s', (status, verdict, label) => {
      const o = runFixture({
        readEvidence: () => ({ loopPayload: { verdict: { verdict }, findings: { read: { netBasis: { rev: head } } } },
          recorded: false, seatRecorded: false, status: status && ({ status, result: 'not-owed' }) }),
        readStatus: () => status && ({ status, result: 'not-owed' }),
      });
      o.rawPrs[0].labels = ['review:accepted', ...(label ? [{ name: label }] : [])];
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  it.each(['red-team:blocked', 'review:changes', 'review:human', 'review:pending'])(
    'refuses clear of an accepting finished/not-owed review carrying %s', label => {
      const o = runFixture({ readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
        status: { status: 'finished', result: 'not-owed' } }),
        readStatus: () => ({ status: 'finished', result: 'not-owed' }) });
      o.rawPrs[0].labels = ['review:accepted', label];
      // Keep a real accepted head so this fixture exercises the label guard.
      o.rawPrs[0].comments = [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)];
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it('clears an accepting finished/not-owed review whose stale status label is red-team:pending (D-R338)', () => {
    const o = runFixture({ readEvidence: () => ({ loopPayload: payload(), recorded: false, seatRecorded: false,
      status: { status: 'finished', result: 'not-owed' } }),
      readStatus: () => ({ status: 'finished', result: 'not-owed' }) });
    o.rawPrs[0].labels = ['review:accepted', 'red-team:pending'];
    o.rawPrs[0].comments = [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)];
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('clear');
  });
  it('keeps an accepting review with null status owed rather than clearing it', () => {
    const o = runFixture();
    o.rawPrs[0].labels = ['review:accepted'];
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('dispatch');
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it('carries prior policy-clear across trusted acceptance re-stamp once and syncs labels', () => {
    const o = carryOptions();
    runGhSync.mockImplementation((_args, options) => o.rawPrs[0].comments.push(trusted(options.input)));
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('carry');
      expect(o.rawPrs[0].comments.at(-1).body).toContain(`${redTeamMarker(pr, head)}\nRed team not required on this head: prior policy-clear carried from ${old.slice(0, 8)} across a content-preserving rebase (acceptance re-stamped)`);
      expect(o.syncLabels).toHaveBeenCalledOnce();
      expect(runRedTeamOnSkip(o).rows[0].why).toBe('red-team result already on head');
      expect(o.syncLabels).toHaveBeenCalledOnce();
    } finally { runGhSync.mockReset(); }
  });
  it.each(['missing', 'untrusted', 'wrong-head', 'blocked', 'ran', 'unaccepted', 'inFlight', 'queued', 'unknown-evidence', 'old-untrusted', 'ran-with-policy-quote', 'superseded-clear', 'missing-source', 'untrusted-source', 'mismatched-source', 'late-source-result'])(
    'refuses carry for %s', kind => {
      const o = carryOptions(), comments = o.rawPrs[0].comments;
      if (kind === 'missing') comments.pop();
      if (kind === 'untrusted') comments[2].author = { login: 'stranger' };
      if (kind === 'wrong-head') comments[2].body = comments[2].body.replace(head, old);
      if (['blocked', 'ran'].includes(kind)) comments[1].body = `${redTeamMarker(pr, old)}\nRed team ${kind}`;
      if (kind === 'old-untrusted') comments[1].author = { login: 'stranger' };
      if (kind === 'ran-with-policy-quote') comments[1].body += '\nRed team ran';
      if (kind === 'superseded-clear') comments.splice(2, 0, trusted(`${redTeamMarker(pr, old)}\nRed team ran`));
      if (kind === 'late-source-result') comments.push(trusted(`${redTeamMarker(pr, old)}\nRed team ran`));
      if (kind === 'missing-source') comments.shift();
      if (kind === 'untrusted-source') comments[0].author = { login: 'stranger' };
      if (kind === 'mismatched-source') comments[0].body = comments[0].body.replace(old, 'c'.repeat(40));
      if (kind === 'unknown-evidence') o.readEvidence = () => null;
      if (kind === 'unaccepted') o.rawPrs[0].labels = [];
      if (['inFlight', 'queued'].includes(kind)) o.readEvidence = () => ({ [kind]: true });
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it('selects acceptance A in an A then B history for a declared A-to-C carry, retaining the later verdict', () => {
    const o = carryOptions(), newer = 'c'.repeat(40);
    const comments = o.rawPrs[0].comments;
    comments.splice(1, 0, trusted(`✅ review — accepted\n<!-- reviewed-sha: ${newer} -->`));
    const source = latestAcceptRecord(comments.slice(0, -1), [], { sha: old });
    expect(source).toMatchObject({ sha: old, index: 0, laterVerdict: true });
    // B supersedes A: selecting A must not discard B or publish B's clearance as A-to-C.
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0].action).not.toBe('carry');
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each(['missing', 'untrusted'])(
    'falls back to the normal red-team run when the declared from acceptance is %s', kind => {
      const o = carryOptions(), missing = 'd'.repeat(40);
      const comments = o.rawPrs[0].comments;
      if (kind === 'missing') comments.at(-1).body = comments.at(-1).body.replace(`from=${old}`, `from=${missing}`);
      else comments[0].author = { login: 'stranger' };
      o.readEvidence = () => ({ loopPayload: payload(), inFlight: false, recorded: false });
      expect(latestAcceptRecord(comments.slice(0, -1), [], { sha: kind === 'missing' ? missing : old })).toBeNull();
      runGhSync.mockClear();
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'dispatch', mode: 'fresh' });
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each(['matching', 'mismatching', 'missing', 'wrong-target', 'malformed'])(
    'binds B policy-clear to the declared source in an A/B/C history: %s', provenance => {
      const o = carryOptions(), newer = 'c'.repeat(40);
      const comments = o.rawPrs[0].comments;
      comments.splice(1, 1,
        trusted(`✅ review — accepted\n<!-- reviewed-sha: ${newer} -->`),
        trusted(`${redTeamMarker(pr, newer)}\nRed team not required on this head: card-only diff`));
      const marker = `<!-- numbering-restamp: from=${old} to=${head} -->`;
      const replacement = provenance === 'matching' ? `<!-- numbering-restamp: from=${newer} to=${head} -->`
        : provenance === 'missing' ? ''
          : provenance === 'wrong-target' ? `<!-- numbering-restamp: from=${newer} to=${old} -->`
            : provenance === 'malformed' ? `<!-- numbering-restamp: from=unknown to=${head} -->` : marker;
      comments.at(-1).body = comments.at(-1).body.replace(marker, replacement);
      runGhSync.mockClear();
      const row = runRedTeamOnSkip(o).rows[0];
      if (provenance === 'matching') {
        expect(row).toMatchObject({ action: 'carry', from: newer });
        expect(runGhSync).toHaveBeenCalledOnce();
        expect(o.syncLabels).toHaveBeenCalledOnce();
      } else {
        expect(row.action).not.toBe('carry');
        expect(runGhSync).not.toHaveBeenCalled();
        expect(o.syncLabels).not.toHaveBeenCalled();
      }
    });
  it.each([true, false])('refuses ancient policy-clear when a newer blocked revision precedes the live-head re-stamp (source accepted: %s)', acceptedSource => {
    const o = carryOptions(), source = 'c'.repeat(40);
    o.rawPrs[0].comments.splice(2, 0,
      ...(acceptedSource ? [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${source} -->`)] : []),
      trusted(`${redTeamMarker(pr, source)}\nRed team blocked`));
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it('refuses carry when a trusted blocked result on another revision arrives after the live-head re-stamp', () => {
    const o = carryOptions();
    o.rawPrs[0].comments.push(trusted(`${redTeamMarker(pr, 'c'.repeat(40))}\nRed team blocked`));
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  // A late result read through the shared record split: one carried inside a verdict-carry comment is as late as a
  // direct one, so it supersedes the proposed source clear too (PR 6606 self-review, same class as the finding).
  it.each([['after', 3], ['before', 2]])('refuses carry when a trusted CARRIED result on another revision arrives %s the live-head re-stamp', (_, at) => {
    const o = carryOptions(), other = 'c'.repeat(40);
    o.rawPrs[0].comments.splice(at, 0, trusted([
      `<!-- review-verdict-carried from=${'e'.repeat(40)} to=${other} patch-id=${'f'.repeat(40)} -->`,
      'Review verdict carried across an identical contribution.', redTeamMarker(pr, other),
      '1. [**confirmed**] (edge-case, broken) `x.mjs:1` — carried break'].join('\n')));
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  // The writer's exact non-blocking carry (a clean advisory re-keyed to the carried-to head) is no acceptance hold, so
  // only the late-result check sees it; it must read the same record split, like a direct clean late result.
  it.each([['after', 3], ['before', 2]])('refuses carry when a trusted clean CARRIED result on another revision arrives %s the live-head re-stamp', (_, at) => {
    const o = carryOptions(), other = 'c'.repeat(40), from = 'e'.repeat(40);
    const advisory = renderRedTeamComment({ pr, rev: from, provider: 'codex', model: 'm', findings: [], foldedVerdict: 'accept' })
      .replace(redTeamMarker(pr, from), redTeamMarker(pr, other));
    o.rawPrs[0].comments.splice(at, 0, trusted([
      `<!-- review-verdict-carried from=${from} to=${other} patch-id=${'f'.repeat(40)} -->`,
      'Review verdict carried across an identical contribution.', advisory].join('\n')));
    expect(redTeamForHead(o.rawPrs[0].comments, pr, other)?.findings).toEqual([]);
    runGhSync.mockClear();
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled();
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each(['untrusted', 'other-pr'])('refuses carry when a late %s result supersedes acceptance under latestAcceptRecord', kind => {
    const o = carryOptions();
    const late = trusted(`${redTeamMarker(kind === 'other-pr' ? pr + 1 : pr, 'c'.repeat(40))}\nRed team blocked`);
    if (kind === 'untrusted') late.author = { login: 'stranger' };
    o.rawPrs[0].comments.push(late);
    runGhSync.mockImplementation(() => {});
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(runGhSync).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
    } finally { runGhSync.mockReset(); }
  });
  it.each(['not-owed', { status: 'not-owed' }])('finished %j clears accepted matching stored review and syncs', result => {
    const o = runFixture({ readEvidence: () => ({ loopPayload: payload(), seatRecorded: false, recorded: false,
      status: { status: 'finished', result } }),
      readStatus: () => ({ status: 'finished', result }) });
    o.rawPrs[0].labels = ['review:accepted'];
    // This R100 clear-success fixture previously lacked the accept comment establishing the accepted head.
    o.rawPrs[0].comments = [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)];
    runGhSync.mockImplementation((_args, options) => o.rawPrs[0].comments.push(trusted(options.input)));
    try {
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('clear');
      expect(redTeamForHead(o.rawPrs[0].comments, pr, head)).toMatchObject({ pr, rev: head });
      expect(o.syncLabels).toHaveBeenCalledOnce();
    } finally { runGhSync.mockReset(); }
  });
  it.each(['unaccepted', 'seat-recorded', 'running', 'queued'])('finished not-owed refuses %s evidence', kind => {
    const evidence = { loopPayload: payload(), seatRecorded: false, recorded: false,
      status: { status: ['running', 'queued'].includes(kind) ? kind : 'finished', result: 'not-owed' } };
    const o = runFixture({ readEvidence: () => evidence,
      readStatus: () => ({ status: ['running', 'queued'].includes(kind) ? kind : 'finished', result: 'not-owed' }) });
    o.rawPrs[0].labels = kind === 'unaccepted' ? [] : ['review:accepted'];
    if (kind === 'seat-recorded') evidence.seatRecorded = true;
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each([
    { status: 'queued', result: null },
    { status: 'running', result: null },
    { status: 'finished', result: 'error' },
    { status: 'finished', result: { status: 'not-owed', deferredByGuard: true } },
    { status: 'finished', result: { status: 'not-owed', deferredByCap: true } },
    null,
  ].flatMap(status => ['selected', 'live'].map(source => [source, status])))(
    'refuses clear when the %s status disagrees with not-owed: %j', (source, status) => {
      const o = publicationOptions('finished/not-owed');
      if (source === 'live') o.readStatus = () => status;
      else {
        const evidence = o.readEvidence();
        o.readEvidence = () => ({ ...evidence, status });
      }
      runRedTeamOnSkip(o);
      expect(o.settle).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each(['error', 'skipped', 'ran', { status: 'not-owed', deferredByGuard: true }, { status: 'not-owed', deferredByCap: true }])('non-policy or deferred %j never clears an accepting stored review', result => {
    const o = runFixture({ readEvidence: () => ({ loopPayload: payload(), seatRecorded: false,
      status: { status: 'finished', result } }),
      readStatus: () => ({ status: 'finished', result }) });
    o.rawPrs[0].labels = ['review:accepted'];
    expect(runRedTeamOnSkip(o).rows[0].action).toBe(result === 'ran' ? 'dispatch' : 'skip');
    expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each([1, 2, 3])('ran with %i failed seats permits only one bounded fresh retry', failedSeatCount => {
    const o = runFixture({ readEvidence: () => ({ loopPayload: payload(), recorded: true, seatRecorded: true, completedRecorded: false, failedSeatCount }),
      readStatus: () => ({ status: 'finished', result: 'ran' }) });
    const row = runRedTeamOnSkip(o).rows[0];
    expect(row).toMatchObject(failedSeatCount === 1 ? { action: 'dispatch', mode: 'fresh' }
      : { action: 'skip', why: 'prior result ran (status finished); not re-run' });
    expect(o.syncLabels).not.toHaveBeenCalled();
    if (failedSeatCount === 1) expect(runRedTeamOnSkip(o).rows[0].why).toBe('retry cooldown active');
  });
  it.each([1, 2].flatMap(retryCount => [0, 1, 2].flatMap(failedSeatCount =>
    ['ran', { status: 'ran' }, 'resumed', { status: 'resumed' }].map(result => ({ retryCount, failedSeatCount, result })))))(
    'spent retry refuses fresh dispatch with $failedSeatCount seat rows, count=$retryCount, result=$result', ({ retryCount, failedSeatCount, result }) => {
      const o = runFixture({
        readEvidence: () => ({ loopPayload: payload(), inFlight: false, queued: false,
          recorded: failedSeatCount > 0, seatRecorded: failedSeatCount > 0, completedRecorded: false, failedSeatCount }),
        readStatus: () => ({ status: 'finished', result, retryCount }),
      });
      o.rawPrs[0].labels = ['review:accepted'];
      o.rawPrs[0].comments = [trusted(`✅ review — accepted\n<!-- reviewed-sha: ${head} -->`)];
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.dispatch).not.toHaveBeenCalled();
      expect(o.syncLabels).not.toHaveBeenCalled();
    });
  it.each([undefined, 0, 1, 2])('ran with completed seat retains effects-only resume with retryCount=%s', retryCount => {
    expect(decide({ readEvidence: () => ({ loopPayload: payload(), recorded: true, completedRecorded: true, failedSeatCount: 1 }),
      readStatus: () => ({ status: 'finished', result: 'ran', retryCount }) })).toMatchObject({ action: 'dispatch', mode: 'resume' });
  });
});


describe('unprovable accepted head move — fresh full review', () => {
  const old = 'b'.repeat(40);
  function moved(over = {}) {
    const loopPayload = payload();
    loopPayload.findings.read.netBasis.rev = old;
    return runFixture({
      rawPrs: [{ number: pr, headRefOid: head, labels: ['review:accepted'], reviews: [], comments: [
        { body: `✅ review — accepted\n<!-- reviewed-sha: ${old} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
        { body: `${redTeamMarker(pr, old)}\nRed team not required on this head: card-only diff`, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
      ] }],
      // Old review/red-team file survives a merge commit with no trusted re-stamp.
      readEvidence: () => ({ loopPayload, inFlight: false, queued: false, recorded: false, seatRecorded: false }),
      proveMove: vi.fn(() => ({ ok: false, reason: 'merge commit' })),
      log: vi.fn(), settle: vi.fn(), ...over,
    });
  }
  it('CI-recovery head move with older acceptance and a later hold stays blocked by the acceptance guard', () => {
    const o = moved();
    o.rawPrs[0].labels.push('mq-failure-recovery', 'ready-to-merge');
    o.rawPrs[0].title = 'ci: recover missing PR checks';
    o.rawPrs[0].comments.push({ body: '🔁 review — changes requested\nResolve the outstanding hold.',
      author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
      why: 'later verdict or hold supersedes acceptance' });
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.settle).not.toHaveBeenCalled();
  });
  it('CI-recovery head move with older acceptance and no later hold requests a full review', () => {
    const o = moved();
    o.rawPrs[0].labels.push('mq-failure-recovery', 'ready-to-merge');
    o.rawPrs[0].title = 'ci: recover missing PR checks';
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review',
      why: 'unprovable head move needs a full review' });
    expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head });
  });
  it.each(['old', 'absent', 'no-prior-clear'])('dispatches one full review with %s payload, then observes per-head cooldown', kind => {
    const o = moved();
    if (kind === 'no-prior-clear') o.rawPrs[0].comments.pop();
    if (kind === 'absent') o.readEvidence = () => ({ inFlight: false, recorded: false, seatRecorded: false });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review', head });
    expect(o.dispatch).toHaveBeenCalledTimes(1); expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head });
    expect(o.settle).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
    expect(o.log).toHaveBeenCalledWith(`review-daemon: ${repo}#${pr} already-reviewed-head — fresh review dispatched for unprovable head move ${head.slice(0, 12)}`);
    o.capacity = { lanes: 1, budget: { left: 1 } };
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'retry cooldown active' });
    expect(o.dispatch).toHaveBeenCalledTimes(1);
  });
  it('refuses a standing formal CHANGES_REQUESTED without an acceptance comment or live-head evidence', () => {
    const o = moved({ readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }) });
    o.rawPrs[0].comments = [];
    o.rawPrs[0].reviews = [{ state: 'CHANGES_REQUESTED', submittedAt: '2026-10-01T00:00:00Z',
      author: { login: 'reviewer' } }];
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
      why: 'formal review hold prevents full review; inspect formal reviews' });
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.lastDispatch.size).toBe(0);
  });
  it.each([undefined, null, {}])('refuses unreadable formal reviews %j without an acceptance comment or live-head evidence', reviews => {
    const o = moved({ readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }) });
    o.rawPrs[0].comments = [];
    o.rawPrs[0].reviews = reviews;
    o.readReviews = vi.fn(() => reviews);
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
      why: 'PR reviews unreadable; inspect formal reviews before full review' });
    expect(o.readReviews).toHaveBeenCalledWith({ repo, pr });
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.lastDispatch.size).toBe(0);
  });
  it('allows readable empty formal reviews without an acceptance comment or live-head evidence', () => {
    const o = moved({ readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }) });
    o.rawPrs[0].comments = [];
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'review', head });
    expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head });
  });
  it.each([
    '🔁 review — changes requested\n\nFix the guard.',
    '🔁 human review — changes requested\n\nFix the guard.',
    '🔁 review - changes requested\n\nFix the guard.',
    '🛑 conveyor fix — stood down (needs-judgment)',
  ])('refuses an explicit comment hold without an acceptance comment: %j', body => {
    const o = moved({ readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }) });
    o.rawPrs[0].comments = [{ body, author: { login: 'chalbert', ...gqlAccount('chalbert') } }];
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip',
      why: 'explicit review hold comment prevents full review; inspect the PR thread' });
    expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.lastDispatch.size).toBe(0);
  });
  it.each(['review:human', 'review:held-mechanical', 'review-status:reviewing', 'red-team:blocked'])(
    'does not re-review a held PR with %s', label => {
      const o = moved(); o.rawPrs[0].labels.push(label);
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  // R640: operator-accepted change, class correctness-in-normal-use.
  it('R640 (operator ruling): a lone red-team:pending does not block the full review', () => {
    const o = moved(); o.rawPrs[0].labels.push('red-team:pending');
    expect(runRedTeamOnSkip(o).rows[0].action).toBe('review');
    expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head });
    expect(o.rawPrs[0].labels).toContain('red-team:pending');
  });
  it.each(['inFlight', 'queued', 'recorded', 'seatRecorded', 'completedRecorded', 'status', 'unknown'])(
    'fails closed with live-head %s evidence', kind => {
      const o = moved(), evidence = o.readEvidence();
      if (kind === 'status') o.readStatus = () => ({ head, status: 'finished', result: 'error' });
      else if (kind === 'unknown') o.readEvidence = () => null;
      else o.readEvidence = () => ({ ...evidence, [kind]: true });
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  it.each([{ lanes: 0 }, { lanes: 1, budget: { left: 0 } }, { lanes: 1, remainingStarts: 0 }])(
    'shares dispatch capacity checks %j', capacity => {
      const o = moved({ capacity });
      expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'no review capacity left' });
      expect(o.dispatch).not.toHaveBeenCalled(); expect(o.lastDispatch.size).toBe(0);
    });
  it('dry run spends no capacity, cooldown, or publication effects', () => {
    const o = moved({ dryRun: true });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'dry run (review)' });
    expect(o.capacity).toEqual({ lanes: 1, budget: { left: 1 } });
    expect(o.lastDispatch.size).toBe(0); expect(o.dispatch).not.toHaveBeenCalled();
    expect(o.settle).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each(['result', 'invalid-head', 'unaccepted', 'unknown-stored-head', 'unreadable-status'])(
    'does not start a full review with %s', kind => {
      const o = moved();
      if (kind === 'result') o.rawPrs[0].comments.push({ body: `${redTeamMarker(pr, head)}\nRed team not required on this head: card-only diff`, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
      if (kind === 'invalid-head') o.rawPrs[0].headRefOid = 'unknown';
      if (kind === 'unaccepted') o.rawPrs[0].labels = [];
      if (kind === 'unknown-stored-head') {
        const evidence = o.readEvidence(); delete evidence.loopPayload.findings.read.netBasis.rev;
        o.readEvidence = () => evidence;
      }
      if (kind === 'unreadable-status') o.readStatus = () => { throw Error('unreadable'); };
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.dispatch).not.toHaveBeenCalled();
    });
  it('keeps the red-team-only dispatch for an owed stored payload at the live head', () => {
    const o = moved({ readEvidence: () => ({ loopPayload: payload(), inFlight: false, recorded: false, seatRecorded: false }) });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'dispatch', mode: 'fresh' });
    expect(o.dispatch).toHaveBeenCalledTimes(1); expect(o.dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' });
  });
});


describe('R756 independent backlog-only pass', () => {
  const policy = usePolicyFixture(new Date('2026-12-14T18:00:00Z'));
  function backlogOptions(over = {}) {
    return { repo, rawPrs: [{ number: pr, headRefOid: head,
      labels: ['ready-to-merge', 'review:prep', 'red-team:pending'],
      netFiles: { ok: true, files: ['backlog/742.md'] }, comments: [] }],
      plan: { refusals: [] }, setting: { enabled: false }, syncLabels: vi.fn(),
      publishCheck: vi.fn(() => ({ ok: true })),
      readSeal: vi.fn(() => null), readStatus: vi.fn(() => null),
      env: { WE_RED_TEAM_SKIP_BACKLOG_ONLY_PREP: '1' }, ...over };
  }
  it('settles without prep comments even when on-skip is disabled; own setting off preserves behavior', () => {
    const options = backlogOptions(); vi.mocked(runGhSync).mockClear();
    expect(runRedTeamOnSkip(options).rows).toMatchObject([{ action: 'clear', rule: 'backlog-only' }]);
    expect(runGhSync).toHaveBeenCalledWith(expect.arrayContaining(['comment']), expect.objectContaining({
      input: `${redTeamMarker(pr, head)}\n\nRed team not required on this head: backlog-only`,
    }));
    expect(options.syncLabels).toHaveBeenCalledTimes(1);
    expect(options.publishCheck).toHaveBeenCalledOnce();
    expect(options.publishCheck.mock.invocationCallOrder[0]).toBeLessThan(runGhSync.mock.invocationCallOrder[0]);
    vi.mocked(runGhSync).mockClear(); options.syncLabels.mockClear();
    expect(runRedTeamOnSkip({ ...options, env: { WE_RED_TEAM_SKIP_BACKLOG_ONLY_PREP: '0' } }).rows).toEqual([]);
    expect(runGhSync).not.toHaveBeenCalled(); expect(options.syncLabels).not.toHaveBeenCalled();
  });
  it('passes the pinned identity to an injected net reader', () => {
    const readHeadFiles = vi.fn(() => ({ ok: true, files: ['backlog/742.md'] }));
    const options = backlogOptions({ readHeadFiles });
    expect(runRedTeamOnSkip(options).rows[0].action).toBe('clear');
    expect(readHeadFiles).toHaveBeenCalledWith({ repo, number: pr, headRefOid: head });
    expect(options.publishCheck).toHaveBeenCalledOnce();
    expect(options.publishCheck.mock.invocationCallOrder[0]).toBeLessThan(runGhSync.mock.invocationCallOrder.at(-1));
  });
  it('holds a rename from outside backlog reported by the net reader', () => {
    const options = backlogOptions({ readHeadFiles: () => ({ ok: true, files: ['src/old', 'backlog/new'] }) });
    vi.mocked(runGhSync).mockClear();
    expect(runRedTeamOnSkip(options).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled(); expect(options.syncLabels).not.toHaveBeenCalled();
    expect(options.publishCheck).not.toHaveBeenCalled();
  });
  it('never falls back to GitHub files when the net read is unavailable', () => {
    const options = backlogOptions();
    delete options.rawPrs[0].netFiles;
    options.rawPrs[0].files = [{ filename: 'backlog/a', status: 'modified' }];
    vi.mocked(runGhSync).mockClear();
    expect(runRedTeamOnSkip(options).rows[0].action).toBe('skip');
    expect(runGhSync).not.toHaveBeenCalled(); expect(options.syncLabels).not.toHaveBeenCalled();
    expect(options.publishCheck).not.toHaveBeenCalled();
  });
  function labelLessOptions(source, over = {}) {
    const raw = { number: pr, headRefOid: head, labels: ['ready-to-merge', 'review:prep'], comments: [], reviews: [] };
    runGhSync.mockReset(); runGhSync.mockReturnValue('');
    return backlogOptions({ rawPrs: [raw], cwd: policy.root, now: () => 2_000_000,
      env: { WE_RED_TEAM_SKIP_BACKLOG_ONLY_PREP: '1', WE_RED_TEAM_GATE_SOURCE: source },
      provider: { readPrState: vi.fn(() => raw) }, readComments: vi.fn(() => []),
      readHeadFiles: vi.fn(() => ({ ok: true, files: ['backlog/x.md'] })),
      readSeal: vi.fn(() => null), readStatus: vi.fn(() => null), log: vi.fn(),
      mergeOnlyCarry: { value: 'off', source: 'fixture' }, carryAcrossRebase: { value: 'off', source: 'fixture' }, ...over });
  }
  function pendingOptions(source, over = {}) {
    const options = labelLessOptions(source, over);
    options.rawPrs[0].labels.push('red-team:pending');
    return options;
  }
  it('ignores a review:prep head without red-team labels without a policy-clear check or comment', () => {
    const o = labelLessOptions('check-run');
    expect(runRedTeamOnSkip(o).rows).toEqual([]);
    expect(o.readHeadFiles).not.toHaveBeenCalled(); expect(o.publishCheck).not.toHaveBeenCalled();
    expect(runGhSync).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it('backlog-only rows publish through the policy-clear publisher before commenting in check-run mode', () => {
    const o = pendingOptions('check-run');
    expect(runRedTeamOnSkip(o).rows).toMatchObject([{ action: 'clear', rule: 'backlog-only' }]);
    expect(o.publishCheck).toHaveBeenCalledOnce();
    expect(o.publishCheck).toHaveBeenCalledWith({ repo, pr, headSha: head });
    expect(runGhSync).toHaveBeenCalledOnce();
    expect(o.publishCheck.mock.invocationCallOrder[0]).toBeLessThan(runGhSync.mock.invocationCallOrder[0]);
    expect(o.syncLabels).toHaveBeenCalledOnce();
    expect(o.readSeal).toHaveBeenCalledWith({ repo, pr, head, env: o.env });
    expect(o.readStatus).toHaveBeenCalledWith({ repo, pr, head, env: o.env });
  });
  it.each(['check-run', 'both', 'drain-scan'])('holds a missing backlog-only publisher in %s', source => {
    const o = pendingOptions(source, { publishCheck: undefined });
    expect(runRedTeamOnSkip(o).rows).toMatchObject([{ action: 'skip', why: expect.stringContaining('policy-clear publisher unavailable') }]);
    expect(runGhSync).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it.each(['check-run', 'both', 'drain-scan'].flatMap(source => ['failure', 'throw'].map(kind => [source, kind])))(
    'applies the backlog-only publisher %s policy on %s', (source, kind) => {
      const reason = kind === 'throw' ? 'offline' : 'HTTP 502';
      const o = pendingOptions(source, { publishCheck: vi.fn(() => {
        if (kind === 'throw') throw Error(reason);
        return { ok: false, reason };
      }) });
      const result = runRedTeamOnSkip(o);
      expect(o.publishCheck).toHaveBeenCalledOnce();
      expect(o.publishCheck).toHaveBeenCalledWith({ repo, pr, headSha: head });
      if (source === 'drain-scan') {
        expect(result.rows).toMatchObject([{ action: 'clear', rule: 'backlog-only' }]);
        expect(runGhSync).toHaveBeenCalledOnce(); expect(o.syncLabels).toHaveBeenCalledOnce();
        expect(o.publishCheck.mock.invocationCallOrder[0]).toBeLessThan(runGhSync.mock.invocationCallOrder[0]);
        expect(o.log).toHaveBeenCalledWith(expect.stringContaining('redTeamGate.source=drain-scan: settlement continues'));
      } else {
        expect(result.rows).toMatchObject([{ action: 'skip', why: expect.stringContaining(reason) }]);
        expect(runGhSync).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
      }
    });
  it('holds the backlog-only head when the daemon reads a holding seal', () => {
    const o = pendingOptions('check-run', { readSeal: () => ({ unreadable: true }) });
    expect(runRedTeamOnSkip(o).rows).toMatchObject([{ action: 'skip', why: expect.stringContaining('seal') }]);
    expect(o.publishCheck).not.toHaveBeenCalled(); expect(runGhSync).not.toHaveBeenCalled(); expect(o.syncLabels).not.toHaveBeenCalled();
  });
  it('a published policy-clear payload satisfies the drain\'s check fact', () => {
    const APP = 5037855;
    const policy = { ...redTeamCheckRunPayload({ repo, pr, headSha: head, status: 'finished', hold: null, policyClear: true }),
      id: 102, app: { id: APP } };
    const round = { ...redTeamCheckRunPayload({ repo, pr, headSha: head, status: 'running', hold: null }),
      id: 101, app: { id: APP } };
    const fact = checkRuns => evaluateRedTeamCheckFact({ repo, pr, headSha: head, appId: APP, checkRuns });
    expect(fact([policy]).ok).toBe(true);
    expect(fact([policy, round])).toEqual({ ok: false, reason: 'red-team check run in progress or incomplete' });
    expect(fact([{ ...policy, app: { id: APP + 1 } }])).toEqual({ ok: false, reason: 'no red-team check run on head' });
  });
});

// #6606 red team: a transient verification failure made the carried-check publisher supersede its own success, and
// recovery then skipped the head for good because the carried result was on it. The outbox marker keeps the head owed
// until a re-validation confirms the check; the recovery pass retries it from live evidence.
describe('#6606 carried check recovered after a transient verification failure', () => {
  const APP = 5037855;
  const carry = () => ({ author: { login: 'web-everything', id: 332649731, type: 'Bot' }, created_at: '2026-11-07T12:00:00Z', body: [
    `<!-- review-verdict-carried from=${'b'.repeat(40)} to=${head} patch-id=${'c'.repeat(40)} -->`,
    'Review verdict carried across an identical contribution.',
    renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' }),
  ].join('\n') });
  function world({ failReadAt = 2, failCheckPosts = new Set(), statusReadError = false } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'carried-check-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_CHECK_LOCK_DIR: join(dir, 'locks') };
    const checkRuns = [], extraRuns = [], statuses = [];
    let nextId = 40, reads = 0, checkPosts = 0, statusId = 1;
    const gh = (args, options) => {
      if (statusReadError && !args.includes('POST') && /\/status(?:es)?\?/.test(args[1])) throw Error('HTTP 502');
      if (args.includes('POST') && args[1].includes('/statuses/')) {
        statuses.unshift({ ...JSON.parse(options.input), id: statusId++, creator: { login: 'web-everything', type: 'Bot', id: 332649731 } });
        return '{}';
      }
      // GitHub pages both reads at 100; the combined summary holds the newest status per context.
      const page = Number(/[?&]page=(\d+)/.exec(args[1])?.[1] ?? 1);
      const paged = list => list.slice((page - 1) * 100, page * 100);
      if (args[1].includes('/statuses?')) return JSON.stringify(paged(statuses));
      if (args[1].includes('/status?')) {
        const latest = [...new Map([...statuses].reverse().map(status => [status.context, status])).values()];
        return JSON.stringify({ total_count: latest.length, statuses: paged(latest) });
      }
      if (args.includes('POST')) {
        if (failCheckPosts.has(++checkPosts)) throw Error('check-runs POST timed out');
        const id = nextId++;
        checkRuns.push({ ...JSON.parse(options.input), id, app: { id: APP }, completed_at: '2026-11-07T13:00:00Z' });
        return JSON.stringify({ id });
      }
      const all = [...checkRuns, ...extraRuns];
      return JSON.stringify({ total_count: all.length, check_runs: all });
    };
    const publish = vi.fn(({ pr: n, headSha }) => publishCarriedCheckDurably({ repo, pr: n, head: headSha, env,
      publish: hooks => publishRedTeamCheckFromLive({ repo, pr: n, headSha, appId: APP, env, gh, ...hooks,
        readLive: () => {
          if (++reads === failReadAt) throw Error('gh pr view timed out');
          return { headRefOid: head, labels: [] };
        },
        readComments: () => [carry()], readStandingRuling: () => null, holdFn: () => null }),
      clearHold: () => clearLivePublicationHold({ repo, pr: n, headSha, gh }) }));
    const owed = () => readCarriedCheckUnpublished({ repo, pr, head, env });
    const fact = () => evaluateRedTeamCheckFact({ repo, pr, headSha: head, appId: APP, checkRuns: [...checkRuns, ...extraRuns] });
    const holdFact = () => readRedTeamPublicationHoldFact({ repo, pr, headSha: head, gh });
    const tick = (over = {}) => runRedTeamOnSkip(runFixture({ env,
      rawPrs: [{ number: pr, headRefOid: head, comments: [carry()], labels: [] }],
      readCarriedCheck: key => readCarriedCheckUnpublished({ ...key, env }), publishCarriedCheck: publish, ...over }));
    return { dir, env, gh, checkRuns, extraRuns, statuses, publish, owed, fact, holdFact, tick };
  }

  it('a retry that succeeds clears the publication hold the failed attempt set (and only that hold)', () => {
    // Attempt 1: success posted, verification read times out, the failure supersede POST also fails → hold set.
    const w = world({ failCheckPosts: new Set([2]) });
    try {
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold posted/) });
      expect(w.holdFact()).toMatchObject({ ok: false });
      expect(w.owed()).toBe(true);
      expect(w.tick().rows[0]).toMatchObject({ why: 'carried red-team check republished from live evidence' });
      expect(w.fact()).toMatchObject({ ok: true });
      expect(w.holdFact()).toMatchObject({ ok: true });
      expect(w.statuses[0]).toMatchObject({ state: 'success', context: `red-team/publication #${pr}` });
      expect(w.owed()).toBe(false);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
    // A newer hold from a round writer is its owner's: the retry leaves it and the head stays held.
    const v = world({ failCheckPosts: new Set([2]) });
    try {
      v.publish({ pr, headSha: head });
      v.statuses.unshift({ id: 99, state: 'failure', context: `red-team/publication #${pr}`, description: 'held: finished round publication in progress',
        creator: { login: 'web-everything', type: 'Bot', id: 332649731 } });
      expect(v.tick().rows[0]).toMatchObject({ why: 'carried red-team check republished from live evidence' });
      expect(v.statuses[0]).toMatchObject({ id: 99, state: 'failure' });
      expect(v.holdFact()).toMatchObject({ ok: false });
    } finally { rmSync(v.dir, { recursive: true, force: true }); }
    // Third self-review: an OLDER round-writer hold under the helper's own hold must survive too (a trusted success
    // would clear every hold beneath it), so nothing is posted and the gate stays held.
    const u = world({ failCheckPosts: new Set([2]) });
    try {
      u.statuses.push({ id: 0, state: 'failure', context: `red-team/publication #${pr}`, description: 'held: started round not confirmed published',
        creator: { login: 'web-everything', type: 'Bot', id: 332649731 } });
      u.publish({ pr, headSha: head });
      expect(u.statuses.map(status => `${status.id}:${status.state}`)).toEqual(['1:failure', '0:failure']);
      expect(u.tick().rows[0]).toMatchObject({ why: 'carried red-team check republished from live evidence' });
      expect(u.statuses.filter(status => status.state === 'success')).toEqual([]);
      expect(u.holdFact()).toMatchObject({ ok: false });
    } finally { rmSync(u.dir, { recursive: true, force: true }); }
  });

  // Red team on c639d9ba108e, end to end: 100 unrelated statuses and no publication context. The confirmed carry
  // settles (marker gone) on the first attempt instead of keeping its retry marker.
  it('a confirmed carry settles on a head whose status history is full of unrelated contexts', () => {
    const w = world({ failReadAt: 0 });
    try {
      for (let i = 0; i < 100; i++) w.statuses.push({ id: 1000 - i, state: 'success', context: 'ci/build', creator: { login: 'x' } });
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: true });
      expect(w.owed()).toBe(false);
      expect(w.checkRuns).toHaveLength(1);
      expect(w.fact()).toMatchObject({ ok: true });
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  // Same red team, recovery path: the recovery pass retries an unsettled carry once per cooldown with no cap. While the
  // clear keeps failing, each retry reuses the helper's confirmed success instead of posting another, so the head's
  // check history never reaches the 100-run bound the gate refuses at.
  it('retries whose publication-hold clear keeps failing reuse the confirmed success (one check run, not one per retry)', () => {
    const w = world({ failReadAt: 0, statusReadError: true });
    try {
      for (let attempt = 0; attempt < 120; attempt++) {
        expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold not cleared/) });
        expect(w.owed()).toBe(true);
      }
      expect(w.checkRuns).toHaveLength(1);
      expect(w.tick().rows[0]).toMatchObject({ why: CARRIED_CHECK_ESCALATION });
      expect(w.checkRuns).toHaveLength(1);
      expect(w.fact()).toMatchObject({ ok: true });
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  // Self-review variant of the same class: while every check write fails, each uncapped retry used to add one more
  // publication-hold status, until the clearer's status page cap made settlement impossible. The helper's own hold,
  // already set, still binds: retries post no further hold, and the head stays held.
  it('retries while check writes keep failing post one publication hold, not one per retry', () => {
    const w = world({ failReadAt: 0, failCheckPosts: { has: () => true } });
    try {
      for (let attempt = 0; attempt < 30; attempt++)
        expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false, remoteHold: true });
      expect(w.statuses.filter(status => status.context === `red-team/publication #${pr}`)).toHaveLength(1);
      expect(w.holdFact()).toMatchObject({ ok: false });
      expect(w.owed()).toBe(true);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
    // A round writer's hold on top is not the helper's own: the helper still posts its hold over it (fail closed).
    const v = world({ failReadAt: 0, failCheckPosts: { has: () => true } });
    try {
      v.statuses.unshift({ id: 99, state: 'failure', context: `red-team/publication #${pr}`, description: 'held: finished round publication in progress',
        creator: { login: 'web-everything', type: 'Bot', id: 332649731 } });
      v.publish({ pr, headSha: head });
      expect(v.statuses[0]).toMatchObject({ state: 'failure', description: expect.stringMatching(/^held: live red-team check not clear:/) });
    } finally { rmSync(v.dir, { recursive: true, force: true }); }
  });

  it('an older confirmed attempt never removes the marker a newer attempt owns', () => {
    const w = world();
    try {
      const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, newAttempt: () => 'older', clearHold: () => ({ ok: true }),
        // A newer attempt marks the head while this one publishes, and then fails.
        publish: () => {
          publishCarriedCheckDurably({ repo, pr, head, env: w.env, newAttempt: () => 'newer', publish: () => ({ ok: false, reason: 'HTTP 502' }) });
          return { ok: true };
        } });
      expect(out).toMatchObject({ ok: true });
      expect(w.owed()).toBe(true);
      // When THIS attempt's own mark failed, the id read before marking decides (red team on a67e77345). The same id
      // still there means no attempt marked since: that marker and its hold are OLDER, so this confirmed attempt clears
      // the hold (the recovery pass would otherwise fail on the same unwritable marker forever).
      const clearHold = vi.fn(() => ({ ok: true }));
      const statusDir = redTeamStatusDir(w.env);
      chmodSync(statusDir, 0o555);
      let failedMark;
      try {
        failedMark = publishCarriedCheckDurably({ repo, pr, head, env: w.env, newAttempt: () => 'this', clearHold,
          publish: () => ({ ok: true }), lock: fn => fn() });
      } finally { chmodSync(statusDir, 0o755); }
      expect(failedMark).toMatchObject({ ok: true });
      expect(clearHold).toHaveBeenCalledTimes(1);
      // A different id at settlement proves an attempt marked AFTER this one read: it is newer and owns marker and hold.
      const keptHold = vi.fn(() => ({ ok: true }));
      chmodSync(statusDir, 0o555);
      let newerMarked;
      try {
        newerMarked = publishCarriedCheckDurably({ repo, pr, head, env: w.env, newAttempt: () => 'stale-read', clearHold: keptHold,
          publish: () => {
            chmodSync(statusDir, 0o755);
            publishCarriedCheckDurably({ repo, pr, head, env: w.env, newAttempt: () => 'later', publish: () => ({ ok: false, reason: 'HTTP 502' }) });
            chmodSync(statusDir, 0o555);
            return { ok: true };
          }, lock: fn => fn() });
      } finally { chmodSync(statusDir, 0o755); }
      expect(newerMarked).toMatchObject({ ok: true });
      expect(keptHold).not.toHaveBeenCalled();
      expect(w.owed()).toBe(true);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  // Operator send-back on 0f1cf7bb, item 1 (race 1, fail-open): the live helper used to post its success check and only
  // then re-validate, with no publication hold, so the merge gate (check fact AND hold fact) read clear while the
  // validation was still running, and kept reading clear when it failed until the failure supersede landed. The gate
  // view is sampled after every GitHub write and at the post-publication read.
  describe('send-back item 1: the success is merge-visible only after its post-publication validation', () => {
    function sampled(w, { failValidation = false } = {}) {
      const open = [];
      const gateOpen = () => w.fact().ok === true && w.holdFact().ok === true;
      let reads = 0;
      const out = publishRedTeamCheckFromLive({ repo, pr, headSha: head, appId: APP, env: w.env,
        gh: (args, options) => {
          const response = w.gh(args, options);
          if (args.includes('POST')) open.push(`${args[1].includes('/statuses/') ? 'status' : 'check'}:${gateOpen()}`);
          return response;
        },
        readLive: () => {
          if (++reads === 2) open.push(`validating:${gateOpen()}`);
          return { headRefOid: head, labels: reads >= 2 && failValidation ? [{ name: 'red-team:blocked' }] : [] };
        },
        readComments: () => [carry()], readStandingRuling: () => null, holdFn: () => null });
      return { out, open, gateOpen };
    }
    it('a hold is posted first, the gate stays closed through validation, and only the confirmed clear opens it', () => {
      const w = world();
      try {
        const { out, open, gateOpen } = sampled(w);
        expect(out).toMatchObject({ ok: true });
        expect(open).toEqual(['status:false', 'check:false', 'validating:false', 'status:true']);
        expect(gateOpen()).toBe(true);
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    it('a failed validation never opens the gate: the success is superseded and the hold stays', () => {
      const w = world();
      try {
        const { out, open, gateOpen } = sampled(w, { failValidation: true });
        expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/red-team:blocked/) });
        expect(open).toEqual(['status:false', 'check:false', 'validating:false', 'check:false']);
        expect(gateOpen()).toBe(false);
        expect(w.holdFact()).toMatchObject({ ok: false });
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    it('a hold that cannot be posted posts no success at all', () => {
      const w = world();
      try {
        const out = publishRedTeamCheckFromLive({ repo, pr, headSha: head, appId: APP, env: w.env,
          gh: (args, options) => {
            if (args.includes('POST') && args[1].includes('/statuses/')) throw Error('HTTP 502');
            return w.gh(args, options);
          },
          readLive: () => ({ headRefOid: head, labels: [] }), readComments: () => [carry()],
          readStandingRuling: () => null, holdFn: () => null });
        expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold not posted.*HTTP 502/) });
        expect(w.checkRuns).toEqual([]);
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
  });

  // Operator send-back on 0f1cf7bb, item 2 (race 2): settlement reads the marker, clears the hold, then removes the
  // marker, all under the writers' lock; but the initial attempt mark and the review job's owed mark were written
  // without it, so one could land between that read and the remove and be deleted with it. The injected host lock
  // queues a contender until the holder releases, exactly as the real lock blocks a second process.
  describe('send-back item 2: every retry-marker write takes the writers\' lock', () => {
    function queueingLock() {
      let held = false;
      const waiting = [];
      const lock = fn => {
        if (held) { waiting.push(fn); return { ok: true, queued: true }; }
        held = true;
        try { return fn(); } finally { held = false; while (waiting.length) lock(waiting.shift()); }
      };
      return lock;
    }
    it('a newer attempt\'s mark racing an older attempt\'s settlement survives it', () => {
      const w = world();
      try {
        const lock = queueingLock();
        let newer;
        const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, lock, newAttempt: () => 'older',
          publish: () => ({ ok: true }),
          // Settlement has read the marker and is clearing the hold when a newer attempt starts and then fails.
          clearHold: () => {
            newer = publishCarriedCheckDurably({ repo, pr, head, env: w.env, lock, newAttempt: () => 'newer',
              publish: () => ({ ok: false, reason: 'HTTP 502' }) });
            return { ok: true };
          } });
        expect(out).toMatchObject({ ok: true });
        expect(newer).toMatchObject({ ok: false });
        expect(w.owed()).toBe(true);
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    it('the review job\'s owed mark racing a settlement survives it', () => {
      const w = world();
      try {
        const lock = queueingLock();
        const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, lock, newAttempt: () => 'older',
          publish: () => ({ ok: true }),
          clearHold: () => { markCarriedCheckUnpublished({ repo, pr, head, env: w.env, lock }); return { ok: true }; } });
        expect(out).toMatchObject({ ok: true });
        expect(w.owed()).toBe(true);
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    it('the default marker write takes the real host lock (a held lock refuses it)', () => {
      const w = world();
      try {
        const inside = withRedTeamCheckLock({ repo, pr, headSha: head, env: w.env }, () => {
          try { markCarriedCheckUnpublished({ repo, pr, head, env: w.env, lockTimeoutMs: 0 }); return 'written'; }
          catch (error) { return String(error.message); }
        });
        expect(inside).toMatch(/lock failed/);
        expect(w.owed()).toBe(false);
        markCarriedCheckUnpublished({ repo, pr, head, env: w.env, lockTimeoutMs: 0 });
        expect(w.owed()).toBe(true);
      } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
  });

  it('settlement runs inside the publisher\'s writers\' lock, so no later attempt\'s hold lands before the clear', () => {
    // Red team on a67e77345: publish and settlement took the lock separately, so a later attempt could post its hold in
    // between (with no marker of its own) and the earlier attempt's late clear removed it.
    const w = world({ failCheckPosts: new Set([2]) });
    try {
      w.publish({ pr, headSha: head });
      const probes = [];
      let publishing = false;
      const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env,
        // The attempt's own mark takes the lock before publication (send-back item 2); settlement never does again.
        lock: fn => {
          if (publishing) throw Error('settlement must not take a second lock acquisition');
          return fn();
        },
        publish: hooks => (publishing = true) && publishRedTeamCheckFromLive({ repo, pr, headSha: head, appId: APP, env: w.env, ...hooks,
          gh: (args, options) => w.gh(args, options),
          readLive: () => ({ headRefOid: head, labels: [] }), readComments: () => [carry()],
          readStandingRuling: () => null, holdFn: () => null }),
        clearHold: () => {
          // The writers' lock is still held here: another writer cannot acquire it.
          probes.push(withRedTeamCheckLock({ repo, pr, headSha: head, env: w.env, lockTimeoutMs: 0 }, () => ({ ok: true })));
          return clearLivePublicationHold({ repo, pr, headSha: head, gh: w.gh });
        } });
      expect(out).toMatchObject({ ok: true });
      expect(out).not.toHaveProperty('settled');
      expect(probes).toEqual([expect.objectContaining({ ok: false, reason: expect.stringMatching(/lock failed/) })]);
      expect(w.holdFact()).toMatchObject({ ok: true });
      expect(w.owed()).toBe(false);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('a settlement lock failure with no marker written names that the operator must republish', () => {
    const w = world();
    const statusDir = redTeamStatusDir(w.env);
    try {
      mkdirSync(statusDir, { recursive: true });
      chmodSync(statusDir, 0o555);
      const clearHold = vi.fn(() => ({ ok: true }));
      const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: true }), clearHold,
        lock: () => ({ ok: false, reason: 'red-team check lock failed: timed out' }) });
      expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/lock failed: timed out; carried-check retry marker not written.*operator must republish/) });
      expect(clearHold).not.toHaveBeenCalled();
    } finally { chmodSync(statusDir, 0o755); rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('a confirmed attempt clears the helper hold even when no marker could ever be written', () => {
    // Red team on 914348f86: marker writes fail (the outbox directory is not writable), attempt 1 posts the hold, the
    // retry succeeds. With no marker to read, settlement used to return ok without clearing: merge stayed blocked.
    const w = world({ failCheckPosts: new Set([2]) });
    const statusDir = redTeamStatusDir(w.env);
    try {
      mkdirSync(statusDir, { recursive: true });
      chmodSync(statusDir, 0o555);
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false, reason: expect.stringMatching(/retry marker not written/) });
      expect(w.holdFact()).toMatchObject({ ok: false });
      expect(w.owed()).toBe(false);
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: true });
      expect(w.fact()).toMatchObject({ ok: true });
      expect(w.holdFact()).toMatchObject({ ok: true });
      // A clear that fails with no marker left is not ok, and names that nothing will retry it.
      const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: true }),
        clearHold: () => ({ ok: false, reason: 'HTTP 502' }) });
      expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/hold not cleared: HTTP 502.*retry marker not written.*operator must republish/) });
    } finally { chmodSync(statusDir, 0o755); rmSync(w.dir, { recursive: true, force: true }); }
    // With writable storage, a failed clear on an absent marker writes one, so the recovery pass retries the clear.
    const v = world();
    try {
      expect(v.owed()).toBe(false);
      expect(publishCarriedCheckDurably({ repo, pr, head, env: v.env, newAttempt: () => 'a', lock: fn => {
        rmSync(join(redTeamStatusDir(v.env), `${encodeURIComponent(repo)}-${pr}-${head}.json.carried-check-unpublished`), { force: true });
        return fn();
      }, publish: () => ({ ok: true }), clearHold: () => ({ ok: false, reason: 'HTTP 502' }) }))
        .toMatchObject({ ok: false, reason: expect.stringMatching(/hold not cleared: HTTP 502$/) });
      expect(v.owed()).toBe(true);
    } finally { rmSync(v.dir, { recursive: true, force: true }); }
  });

  it('a hold clear that fails keeps the marker so the next retry clears it', () => {
    const w = world({ failCheckPosts: new Set([2]) });
    try {
      w.publish({ pr, headSha: head });
      const out = publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: true }),
        clearHold: () => ({ ok: false, reason: 'HTTP 502' }) });
      expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/publication hold not cleared: HTTP 502/) });
      expect(w.owed()).toBe(true);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('a stale marker under a non-carried result (the carry comment failed; a round ran) is ignored', () => {
    const w = world();
    try {
      publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: false, reason: 'HTTP 502' }) });
      const round = { author: { login: 'web-everything', ...gqlAccount('web-everything') }, created_at: '2026-11-07T14:00:00Z',
        body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' }) };
      const escalate = vi.fn();
      for (const comments of [[round], [carry(), round]])
        expect(w.tick({ escalate, rawPrs: [{ number: pr, headRefOid: head, comments, labels: [] }] }).rows[0])
          .toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      expect(w.publish).not.toHaveBeenCalled();
      expect(escalate).not.toHaveBeenCalled();
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('the recovery pass republishes the carried check once reads recover, then settles the head', () => {
    const w = world();
    try {
      // The review job's carry attempt: success posted, the verification read times out, the helper supersedes it.
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false, reason: expect.stringMatching(/timed out/) });
      expect(w.checkRuns.map(run => run.conclusion)).toEqual(['success', 'failure']);
      expect(w.fact()).toMatchObject({ ok: false });
      expect(w.owed()).toBe(true);
      // The next recovery tick does not skip the head: it re-validates and republishes.
      expect(w.tick().rows[0]).toMatchObject({ action: 'publish-carried-check', why: 'carried red-team check republished from live evidence' });
      expect(w.checkRuns.map(run => run.conclusion)).toEqual(['success', 'failure', 'success']);
      expect(w.fact()).toMatchObject({ ok: true });
      expect(w.owed()).toBe(false);
      // Settled: later ticks skip as before and post nothing.
      expect(w.tick().rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      expect(w.checkRuns).toHaveLength(3);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('a round failure newer than the carry still refuses the retry; the head stays owed and retries after the cooldown', () => {
    const w = world();
    try {
      w.publish({ pr, headSha: head });
      w.extraRuns.push({ name: 'red-team', head_sha: head, external_id: `${repo}#${pr}`, app: { id: APP }, id: 99,
        status: 'completed', conclusion: 'failure', completed_at: '2026-11-07T14:00:00Z', output: { title: 'Red team held' } });
      let clock = 2_000_000;
      const lastDispatch = new Map();
      const escalate = vi.fn();
      const first = w.tick({ now: () => clock, lastDispatch, escalate }).rows[0];
      // A failed retry is escalated with a stable reason (one needs-you item), its cause in the context.
      expect(first).toMatchObject({ action: 'publish-carried-check', why: CARRIED_CHECK_ESCALATION, escalate: true,
        escalationContext: expect.stringMatching(/not demonstrably newer/) });
      expect(escalate).toHaveBeenCalledWith(expect.objectContaining({ pr, head, why: CARRIED_CHECK_ESCALATION }));
      expect(w.owed()).toBe(true);
      expect(w.tick({ now: () => clock + 60_000, lastDispatch, escalate }).rows[0])
        .toMatchObject({ action: 'skip', why: 'carried red-team check unconfirmed; retry cooldown active' });
      expect(w.publish).toHaveBeenCalledTimes(2);
      clock += 31 * 60_000;
      expect(w.tick({ now: () => clock, lastDispatch, escalate }).rows[0]).toMatchObject({ action: 'publish-carried-check' });
      expect(w.publish).toHaveBeenCalledTimes(3);
      expect(escalate).toHaveBeenCalledTimes(2);
      expect(w.fact()).toMatchObject({ ok: false });
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('a kept red-team:pending label still escalates while a carried check is owed, and nothing is republished', () => {
    const w = world();
    try {
      publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: false, reason: 'HTTP 502' }) });
      const escalate = vi.fn();
      const row = w.tick({ escalate, rawPrs: [{ number: pr, headRefOid: head, comments: [carry()], labels: [{ name: 'red-team:pending' }] }] }).rows[0];
      expect(row).toMatchObject({ action: 'skip', why: 'red-team result already on head', escalate: true,
        escalationContext: expect.stringMatching(/red-team:pending is still set/) });
      expect(escalate).toHaveBeenCalledTimes(1);
      expect(w.publish).not.toHaveBeenCalled();
      expect(w.owed()).toBe(true);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  it('keeps the marker when the publisher throws, and an unreadable or throwing marker read counts as owed', () => {
    const w = world();
    try {
      expect(publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => { throw Error('HTTP 502'); } }))
        .toMatchObject({ ok: false, reason: 'HTTP 502' });
      expect(w.owed()).toBe(true);
      expect(publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: true }),
        clearHold: () => ({ ok: true }) })).toMatchObject({ ok: true });
      expect(w.owed()).toBe(false);
      expect(decide({ rawPrs: [{ number: pr, headRefOid: head, comments: [carry()] }], readCarriedCheck: () => { throw Error('EACCES'); } }))
        .toMatchObject({ action: 'publish-carried-check' });
      expect(decide({ rawPrs: [{ number: pr, headRefOid: head, comments: [carry()] }], readCarriedCheck: () => false }))
        .toMatchObject({ action: 'skip', why: 'red-team result already on head' });
      // Dry runs and a missing publisher attempt nothing.
      publishCarriedCheckDurably({ repo, pr, head, env: w.env, publish: () => ({ ok: false, reason: 'HTTP 502' }) });
      expect(w.owed()).toBe(true);
      expect(w.tick({ dryRun: true }).rows[0]).toMatchObject({ action: 'publish-carried-check', why: 'dry run (carried check)' });
      expect(w.tick({ publishCarriedCheck: null }).rows[0]).toMatchObject({ why: 'carried check publisher unavailable' });
      expect(w.publish).not.toHaveBeenCalled();
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });

  // Merge of main's result-on-head check recovery: a carried result has no sealed stored status for its head, so that
  // recovery would refuse it on every tick. An owed carried check goes to the carried-check republisher first.
  it('an owed carried check is republished by the carried-check path, never the result-check recovery', () => {
    const w = world();
    try {
      expect(w.publish({ pr, headSha: head })).toMatchObject({ ok: false });
      expect(w.owed()).toBe(true);
      w.publish.mockClear();
      const readCheckFact = vi.fn(() => ({ ok: false, reason: 'no red-team check run on head' }));
      const publishCheck = vi.fn(() => ({ ok: true }));
      expect(w.tick({ readCheckFact, publishCheck }).rows[0]).toMatchObject({ action: 'publish-carried-check' });
      expect(w.publish).toHaveBeenCalledTimes(1);
      expect(publishCheck).not.toHaveBeenCalled();
      expect(readCheckFact).not.toHaveBeenCalled();
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
  });
});

describe('result-on-head check recovery', () => {
  const comments = () => [{ body: `${redTeamMarker(pr, head)}\nRed team not required on this head: policy clear`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
  function options(over = {}) {
    const f = fixture();
    f.rawPrs[0].comments = comments();
    return { ...f, plan: { refusals: f.refusals }, now: () => 2_000_000,
      readCheckFact: vi.fn(() => ({ ok: false, reason: 'no red-team check run on head' })),
      publishCheck: vi.fn(() => ({ ok: true })), dispatch: vi.fn(), ...over };
  }
  it('publishes the missing check once per head without dispatching another seat', () => {
    const o = options();
    o.plan.refusals.push({ ...o.plan.refusals[0] });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'publish-result' });
    expect(o.publishCheck).toHaveBeenCalledTimes(1);
    expect(o.publishCheck).toHaveBeenCalledWith({ repo, pr, headSha: head, resultComments: o.rawPrs[0].comments });
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  // #6606 merge: a recovery attempt that died, or failed its clear, after its success leaves its own publication hold.
  // The head is routed back to the publisher (which clears only that hold), not skipped as settled; legacy sealing is
  // never re-run for an existing success.
  it('routes a policy-clear success still under its own hold back to the publisher', () => {
    const sealStored = vi.fn();
    const o = options({ readCheckFact: vi.fn(() => ({ ok: false, reason: POLICY_CLEAR_HOLD_OWED })), sealStored });
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'publish-result',
      why: 'red-team check success still under its policy-clear hold' });
    expect(o.publishCheck).toHaveBeenCalledWith({ repo, pr, headSha: head, resultComments: o.rawPrs[0].comments });
    expect(sealStored).not.toHaveBeenCalled();
    o.readCheckFact.mockReturnValue({ ok: true, reason: 'red-team check run succeeded on head' });
    o.publishCheck.mockClear();
    expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
    expect(o.publishCheck).not.toHaveBeenCalled();
  });
  it.each(['sealed', 'skipped'])('seals legacy unsealed ran once before attempting publication (%s)', status => {
    const sealStored = vi.fn(args => {
      expect(args.status).toEqual({ repo, pr, head });
      expect(args.sealOnly).toBe(true);
      expect(args.listComments()).toBe(o.rawPrs[0].comments);
      expect(() => args.postComment()).toThrow('seal-only never posts');
      expect(o.publishCheck).not.toHaveBeenCalled();
      return { status };
    });
    const isLegacyRan = vi.fn(() => true);
    const o = options({ readSeal: () => ({ unsealed: true }), isLegacyRan, sealStored });
    o.rawPrs[0].labels = ['red-team:clear'];
    o.plan.refusals.push({ ...o.plan.refusals[0] });
    expect(runRedTeamOnSkip(o).rows[0].settleError).toBeUndefined();
    expect(isLegacyRan).toHaveBeenCalledWith({ repo, pr, head, env: process.env });
    expect(sealStored).toHaveBeenCalledTimes(1);
    expect(o.publishCheck).toHaveBeenCalledTimes(1);
    expect(o.dispatch).not.toHaveBeenCalled();
  });
  it.each(['retry', 'unknown', 'throws'])('refuses publication when legacy sealing fails: %s', status => {
    const sealStored = vi.fn(() => {
      if (status === 'throws') throw Error('seal unavailable; inspect stored evidence');
      return { status };
    });
    const o = options({ readSeal: () => ({ unsealed: true }), isLegacyRan: () => true, sealStored });
    expect(runRedTeamOnSkip(o).rows[0].settleError).toMatch(/seal/);
    expect(sealStored).toHaveBeenCalledTimes(1);
    expect(o.publishCheck).not.toHaveBeenCalled();
  });
  it.each([
    { result: { status: 'ran', comment: 'withheld', findings: [] } },
    { result: 'ran', sealedBreaks: ['confirmed break'] },
    { status: 'running', result: 'ran', sealedBreaks: [] },
    { status: 'queued', result: 'ran', sealedBreaks: [] },
  ])('guarded publisher refuses unsealed, held or unfinished stored evidence: %j', stored => {
    const dir = mkdtempSync(join(tmpdir(), 'on-skip-seal-'));
    try {
      const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_GATE_SOURCE: 'both' };
      mkdirSync(join(dir, 'red-team-status'));
      writeJsonAtomic(sealedStatusPath({ repo, pr, head }, env), { repo, pr, head, status: 'finished', ...stored });
      const gh = vi.fn(() => JSON.stringify({ total_count: 0, check_runs: [] }));
      const sealStored = vi.fn();
      const o = options({ env, readSeal: readSealedStatus, sealStored, isLegacyRan: () => stored.result === 'ran',
        publishCheck: args => publishRedTeamPolicyClearCheck({ ...args, env, appId: '123', gh }) });
      expect(runRedTeamOnSkip(o).rows[0].settleError).toContain('result check not posted');
      expect(sealStored).not.toHaveBeenCalled();
      expect(gh).toHaveBeenCalled();
      expect(gh.mock.calls.every(([args]) => !args.includes('POST'))).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([{ ok: true }, { ok: false, reason: 'red-team check run failed (failure)' },
    { ok: false, reason: 'red-team check runs unreadable or incomplete at 100-run bound; operator must inspect full check history' }])(
    'does not publish over existing or unreadable check evidence: %j', fact => {
      const o = options({ readCheckFact: () => fact });
      expect(runRedTeamOnSkip(o).rows[0].action).toBe('skip');
      expect(o.publishCheck).not.toHaveBeenCalled();
    });
  it('refuses a changed head or removed result at the publication boundary', () => {
    for (const live of [{ headRefOid: 'b'.repeat(40) }, { headRefOid: head }]) {
      const o = options({ provider: { readPrState: () => live }, readComments: () => [] });
      expect(runRedTeamOnSkip(o).rows[0].settleError).toBeTruthy();
      expect(o.publishCheck).not.toHaveBeenCalled();
    }
  });
  it.each([head, 'b'.repeat(40)])('reads the head after fresh comments and checks (head=%s)', liveHead => {
    let current = head;
    const o = options({ provider: { readPrState: () => ({ headRefOid: current }) },
      readComments: () => { current = liveHead; return comments(); } });
    const row = runRedTeamOnSkip(o).rows[0];
    expect(o.publishCheck).toHaveBeenCalledTimes(liveHead === head ? 1 : 0);
    if (liveHead !== head) expect(row.settleError).toContain('head or result changed');
  });
  it.each(['both', 'drain-scan'])('publication failure is visible under %s', source => {
    const o = options({ env: { WE_RED_TEAM_GATE_SOURCE: source }, log: vi.fn(),
      publishCheck: () => ({ ok: false, reason: 'HTTP 502' }) });
    const row = runRedTeamOnSkip(o).rows[0];
    if (source === 'both') expect(row.settleError).toContain('HTTP 502');
    else { expect(row.settleError).toBeUndefined(); expect(o.log).toHaveBeenCalledWith(expect.stringContaining('HTTP 502')); }
  });
});


it('a recovered result check settles the next pass without a recovery seat', () => {
  const f = fixture();
  f.rawPrs[0].comments = [{ body: `${redTeamMarker(pr, head)}\nRed team not required on this head: clear`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
  let published = false;
  const o = { ...f, plan: { refusals: f.refusals }, now: () => 2_000_000, dispatch: vi.fn(),
    readCheckFact: () => published ? { ok: true } : { ok: false, reason: 'no red-team check run on head' },
    publishCheck: vi.fn(() => { published = true; return { ok: true }; }) };
  expect(runRedTeamOnSkip(o).rows[0].action).toBe('publish-result');
  expect(runRedTeamOnSkip(o).rows[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
  expect(o.publishCheck).toHaveBeenCalledTimes(1);
  expect(o.dispatch).not.toHaveBeenCalled();
});

describe('RT-NOT-OWED-1 cause function and planner routing', () => {
  const old = 'b'.repeat(40);
  const comment = (body, second = 1) => ({ body, author: { login: OPERATOR_LOGINS[0], ...gqlAccount(OPERATOR_LOGINS[0]) },
    createdAt: `2026-12-01T00:00:0${second}Z` });
  const input = () => ({ head, noRedTeamState: true,
    loopPayload: { verdict: { verdict: 'changes' }, findings: { read: { netBasis: { rev: head } } } },
    comments: [comment(`✅ review — accepted\nRecorded by orchestrator via claude-code-chat\n<!-- reviewed-sha: ${head} -->`),
      comment('<!-- drain-review-coverage-reason -->\nThe recorded verdict names no revision range.', 2)],
    reviews: [], labels: ['review:accepted', 'red-team:pending'] });
  const cause = f => trustedRecovery.redTeamNotOwedCause(f);
  const cases = [
    ['null payload', f => { f.loopPayload = null; }, 'no-stored-review'],
    ['undefined payload', f => { f.loopPayload = undefined; }, 'no-stored-review'],
    ['missing verdict', f => { delete f.loopPayload.verdict; }, 'no-stored-review'],
    ['null verdict', f => { f.loopPayload.verdict = null; }, 'no-stored-review'],
    ['needs-human', f => { f.loopPayload.verdict.verdict = 'needs-human'; }, 'stored-verdict-not-changes', 'needs-human'],
    ['carried', f => { f.loopPayload.carriedFrom = old; }, 'stored-carried'],
    ['missing basis', f => { delete f.loopPayload.findings.read.netBasis.rev; }, 'stored-basis-missing'],
    ['number basis', f => { f.loopPayload.findings.read.netBasis.rev = 12; }, 'stored-basis-missing'],
    ['object basis', f => { f.loopPayload.findings.read.netBasis.rev = {}; }, 'stored-basis-missing'],
    ['other head', f => { f.loopPayload.findings.read.netBasis.rev = old; }, 'stored-basis-other-head'],
    ['missing label', f => { f.labels = ['red-team:pending']; }, 'accept-label-missing'],
    ['wrong accept head', f => { f.comments[0].body = f.comments[0].body.replace(head, old); }, 'accept-not-proven', 'no-accept-record-on-head'],
    ['later drain park', f => { f.comments.push(comment('<!-- drain-park-reason -->\n⏸ **Parked for review by the drain**\nNeeds human review', 3)); }, 'accept-not-proven', 'later-verdict-or-hold'],
    ['formal changes', f => { f.reviews = [{ state: 'CHANGES_REQUESTED', author: { login: 'reviewer' } }]; }, 'accept-not-proven', 'formal-review-hold'],
    ['unreadable reviews', f => { f.reviews = null; }, 'accept-not-proven', 'reviews-unreadable'],
    ['clear guard', f => { f.labels.push('review:changes'); }, 'clear-guard', 'conflicting label prevents policy-clear'],
    ['state present', f => { f.noRedTeamState = false; }, 'red-team-state-present'],
    ['all conditions hold', () => {}, 'unknown'],
  ];
  it.each(cases)('cause function: %s', (_name, change, code, evidence) => {
    const f = input(); change(f);
    const before = structuredClone(f);
    expect(cause(f)).toEqual({ code, ...(evidence ? { evidence } : {}) });
    expect(f).toEqual(before);
  });
  it.each([
    ['verdict before carry, missing basis and missing accept', f => {
      f.loopPayload.verdict.verdict = 'needs-human'; f.loopPayload.carriedFrom = old;
      delete f.loopPayload.findings.read.netBasis.rev; f.comments = [];
    }, 'stored-verdict-not-changes'],
    ['carry before missing basis', f => { f.loopPayload.carriedFrom = old; delete f.loopPayload.findings.read.netBasis.rev; }, 'stored-carried'],
    ['basis before missing label', f => { delete f.loopPayload.findings.read.netBasis.rev; f.labels = []; }, 'stored-basis-missing'],
    ['formal hold before missing accept and later hold', f => {
      f.reviews = [{ state: 'CHANGES_REQUESTED' }]; f.comments = [comment('🔁 review — changes requested')];
    }, 'accept-not-proven', 'formal-review-hold'],
    ['unreadable reviews before missing accept', f => { f.reviews = {}; f.comments = []; }, 'accept-not-proven', 'reviews-unreadable'],
  ])('cause function precedence: %s', (_name, change, code, evidence) => {
    const f = input(); change(f);
    expect(cause(f)).toMatchObject({ code, ...(evidence ? { evidence } : {}) });
  });
  it.each([
    ['bad head', f => { f.head = 'unknown'; }],
    ['non-array comments', f => { f.comments = {}; }],
    ['non-string body', f => { f.comments.push({ body: null }); }],
    ['non-array labels', f => { f.labels = {}; }],
    ...[null, 12, {}, { name: '' }].map(label => [`bad label ${JSON.stringify(label)}`, f => { f.labels.push(label); }]),
    ...['changes', 12, true, [], () => {}].map((value, i) => [`malformed payload ${i}`, f => { f.loopPayload = value; }]),
    ...['changes', 12, []].map((value, i) => [`malformed verdict ${i}`, f => { f.loopPayload.verdict = value; }]),
    ['throwing getter', f => { Object.defineProperty(f.loopPayload, 'verdict', { get() { throw Error('unreadable'); } }); }],
  ])('cause function fails closed: %s', (_name, change) => {
    const f = input(); change(f);
    expect(cause(f)).toBeNull();
  });
  it('cause function bounds and normalizes evidence before returning it', () => {
    const f = input(); f.loopPayload.verdict.verdict = `\u0000  needs\n\t human\u202e ${'x'.repeat(200)}`;
    expect(cause(f)).toEqual({ code: 'stored-verdict-not-changes', evidence: `needs human ${'x'.repeat(200)}`.slice(0, 120) });
    f.loopPayload.verdict.verdict = '\n\u0000  ';
    expect(cause(f)).toEqual({ code: 'stored-verdict-not-changes' });
  });

  const base = { prNumber: pr, head, action: 'skip', why: 'stored review does not owe a red team',
    escalate: true, escalationContext: 'red-team:pending kept: not-owed review lacks acceptance provenance; needs a human look' };
  function planner(check) {
    const root = mkdtempSync(join(tmpdir(), 'not-owed-cause-'));
    try {
      const f = input();
      const raw = { number: pr, headRefOid: head, ...f };
      const evidence = { loopPayload: f.loopPayload, inFlight: false, queued: false, recorded: false, seatRecorded: false };
      const options = fixture({ env: { WE_SHARED_RUNS_DIR: join(root, 'runs') }, rawPrs: [raw],
        readEvidence: () => evidence, readStatus: () => null, readSeal: () => null, readCarry: () => null,
        readReviewRuns: () => [], headNeverReviewed: () => false, readCarriedCheck: () => false,
        proveMove: () => ({ ok: false }) });
      check({ f, raw, evidence, options, row: () => planRedTeamOnSkip(options)[0] });
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
  it('stored changes review without netBasis.rev, proven accept on the live head, red-team:pending: planner row is a skip with escalate true and reasonCode stored-basis-missing', () => planner(({ raw, evidence, row }) => {
    delete evidence.loopPayload.findings.read.netBasis.rev;
    const before = structuredClone(raw);
    expect(row()).toEqual({ ...base, reasonCode: 'stored-basis-missing' });
    expect(raw).toEqual(before);
  }));
  it.each(cases)('planner routing and unchanged labels: %s', (name, change, code, evidenceText) => planner(f => {
    change(f.f);
    f.evidence.loopPayload = f.f.loopPayload;
    Object.assign(f.raw, { comments: f.f.comments, reviews: f.f.reviews, labels: f.f.labels });
    if (!f.f.noRedTeamState) f.options.readStatus = () => ({ status: 'finished', result: 'not-owed' });
    const labels = structuredClone(f.raw.labels);
    const row = f.row();
    if (['null payload', 'undefined payload', 'other head'].includes(name)) {
      expect(row).toEqual({ prNumber: pr, head, action: 'review', why: 'unprovable head move needs a full review' });
    } else if (['all conditions hold'].includes(name)) {
      expect(row).toEqual({ prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' });
    } else {
      expect(row).toEqual({ ...base, reasonCode: code, ...(evidenceText ? { reasonEvidence: evidenceText } : {}) });
    }
    expect(f.raw.labels).toEqual(labels);
    expect(row).not.toHaveProperty('settle');
  }));
  it.each(['missing', 'other-head'])('planner routing: %s with an in-flight pass has no code', kind => planner(({ evidence, row }) => {
    if (kind === 'missing') delete evidence.loopPayload;
    else evidence.loopPayload.findings.read.netBasis.rev = old;
    evidence.inFlight = true;
    expect(row()).toEqual({ prNumber: pr, head, action: 'skip', why: 'red-team pass in flight' });
  }));
  it('planner routing: a guarded full review retains its legacy row without a code', () => planner(({ raw, evidence, row }) => {
    delete evidence.loopPayload; raw.labels.push('review:changes');
    expect(row()).toEqual({ prNumber: pr, head, action: 'skip', why: 'conflicting label prevents policy-clear', escalate: true });
  }));
  it.each(['fresh', 'finished'])('planner routing: stored accept still dispatches or clears (%s)', state => planner(({ raw, evidence, options, row }) => {
    evidence.loopPayload.verdict.verdict = 'accept';
    if (state === 'finished') {
      const status = { status: 'finished', result: 'not-owed' };
      evidence.status = status; options.readStatus = () => status;
    }
    const labels = [...raw.labels];
    expect(row()).toEqual(state === 'fresh'
      ? { prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'head never had a red-team pass' }
      : { prNumber: pr, head, action: 'clear', why: 'not owed (stored review)' });
    expect(raw.labels).toEqual(labels);
  }));
  it('planner routing: no pending label is byte-identical to the legacy skip', () => planner(({ raw, evidence, row }) => {
    delete evidence.loopPayload.findings.read.netBasis.rev; raw.labels = ['review:accepted'];
    expect(row()).toEqual({ prNumber: pr, head, action: 'skip', why: base.why });
  }));
  it('planner routing: operator clearance on a stored needs-human review owes a fresh red team', () => planner(({ raw, evidence, row }) => {
    evidence.loopPayload.verdict.verdict = 'needs-human';
    raw.comments = [comment(`✅ review — \`review:human\` cleared via the sanctioned path\n\nCleared by operator via \`review-set-label.mjs --to=clear-human\` (#2895).\n\n<!-- cleared-human: operator -->\n<!-- reviewed-sha: ${head} -->`)];
    expect(row()).toEqual({ prNumber: pr, head, action: 'dispatch', mode: 'fresh', why: 'operator clearance on this head owes a fresh red team' });
  }));
  it.each(['malformed comments', 'throwing evidence'])('fail closed: %s retains the frozen base row', kind => planner(({ raw, evidence, row }) => {
    delete evidence.loopPayload.findings.read.netBasis.rev;
    if (kind === 'malformed comments') raw.comments.push({ body: null });
    else Object.defineProperty(evidence.loopPayload, 'carriedFrom', { get() { throw Error('unreadable evidence'); } });
    expect(row()).toEqual(kind === 'malformed comments' ? base
      : { prNumber: pr, head, action: 'skip', why: 'red-team evidence unreadable; inspect stored evidence before retrying' });
  }));
});
