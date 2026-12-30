/** Bounded observations must expose grants that need evidence beyond list + comments. */
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { resolveHumanReviewSurfaces } from '../../lib/human-review-surfaces.mjs';
import * as referralCards from '../../lib/referral-card-readable.mjs';
import { runGhSync } from '../../lib/gh-throttle.mjs';
import { createJudgeSweepFactsReader, createShapeCache, JUDGE_SWEEP_REPO, operatorGh, readCheckoutState, readFromFreshOrigin, resolveFixHoldLabel, resolveStallThresholds } from '../judge-sweep-facts-io.mjs';
import { execFileSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { buildJudgeSweepBundle } from '../judge-sweep-facts.mjs';
import { buildShapePlan } from '../../review-core-cli.mjs';
import { buildRoundExtensionComment } from '../../conveyor/round-extension-mark.mjs';
import { renderRedTeamComment } from '../review-extra-seats.mjs';
import { OPERATOR_LOGINS } from '../../lib/marker-authorship.mjs';
import { mandatoryReferralReviewer, normalizeFinding, referralFindingKey, renderReferralRecord,
  REFERRAL_DROP_REASON, REFERRAL_SUPERSEDE_REASON, validateReferralRecord } from '../../lib/jury-core.mjs';

vi.mock('../../lib/gh-throttle.mjs', async original => ({ ...await original(), runGhSync: vi.fn() }));
const settingsIO = { reads: [], violations: [] };
let restoreSettingsRead;
// The shared Vitest setup supplies a private HOME and account homedir. Pin preferences there for this file.
// Record host settings access even when production catches an IO error, so it still fails the test.
beforeEach(() => {
  vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', join(homedir(), 'sentinel-platform-preferences.json'));
  const original = fs.readFileSync;
  fs.readFileSync = (path, ...args) => {
    const name = String(path);
    if (/(?:platform-preferences|delivery-priority-settings|operator-overrides)\.json$/.test(name)) {
      settingsIO.reads.push(name);
      const privateRoots = [homedir(), userInfo().homedir];
      const versioned = /\/scripts\/lib\/delivery-(?:platform-preferences|priority-settings)\.json$/.test(name);
      if (!versioned && !privateRoots.some(root => name.startsWith(`${root}/`))) {
        settingsIO.violations.push(name);
        throw new Error('settings read outside the private sentinel home');
      }
    }
    return original(path, ...args);
  };
  // Native .mjs imports retain builtin bindings; a Vitest module mock alone does not cover those callers.
  syncBuiltinESMExports();
  restoreSettingsRead = () => { fs.readFileSync = original; syncBuiltinESMExports(); };
});

afterEach(() => {
  restoreSettingsRead();
  const violations = settingsIO.violations.splice(0);
  settingsIO.reads.length = 0;
  vi.resetAllMocks(); vi.unstubAllEnvs();
  expect(violations, 'host settings reads outside private homes').toEqual([]);
});

const repo = 'o/r', head = 'a'.repeat(40), at = '2026-10-22T13:00:00Z';
// Keep the production cap; detail fixtures explicitly use round three (cap - 2).
const baseCap = 5;
const exec = vi.fn();
const policyHash = () => createHash('sha256').update(JSON.stringify(resolveHumanReviewSurfaces().categories)).digest('hex');

it.each([
  ['automatic standing grant', 'web-everything[bot]', true, baseCap, true],
  ['operator grant', OPERATOR_LOGINS[0], false, baseCap + 1, false],
  ['untrusted grant', 'untrusted-contributor', true, baseCap, false],
])('keeps %s scope explicit within the list-and-comments budget', (_name, login, standing, cap, incomplete) => {
  const comments = [{ id: 'IC_grant', author: { login, ...gqlAccount(login) }, createdAt: at,
    body: buildRoundExtensionComment({ repo, pr: 1, by: 1, actor: OPERATOR_LOGINS[0],
      channel: 'test', reason: 'one more round', at,
      ...(standing ? { standingRuling: `${repo}#6000`, head, episode: `${repo}#1@${head}:review:12/12` } : {}),
    }) }];
  const calls = [];
  const reader = createJudgeSweepFactsReader({ findSuspendedRuns: () => [],
    readExitRulings: () => ({ prs: new Set(), errors: [] }),
  checkoutState: () => ({ behind: 0 }),
    gh: args => {
      calls.push(args);
      if (args[0] !== 'pr' || !['list', 'view'].includes(args[1])) throw new Error('unexpected extra GitHub read');
      const value = { number: 1, title: 'scope fixture', headRefOid: head,
        labels: [], assignees: [], updatedAt: at, body: '', createdAt: at, statusCheckRollup: [], commits: [], mergeable: 'MERGEABLE' };
      return JSON.stringify(args[1] === 'list' ? [value] : value);
    },
    now: () => Date.parse(at), baseCap,
    readLedgerRows: () => rounds(1, 3), readFixRows: () => [], readJobs: () => [],
    readComments: () => comments,
  });
  const facts = reader({ repo }).prs[0];
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(expect.arrayContaining(['--repo', repo]));
  expect(facts.cap).toBe(cap);
  expect(facts.evidenceErrors).toEqual(incomplete
    ? ['standing ruling unverified; inspect ruling and grant scope before judging'] : []);
});

const pr = (extra = {}) => ({ number: 1, title: 'IO fixture', headRefOid: head,
  baseRefOid: 'b'.repeat(40), labels: [], assignees: [], updatedAt: at,
  body: '<!-- authored-by-actor: author -->', createdAt: at, statusCheckRollup: [], commits: [], mergeable: 'MERGEABLE', ...extra });
const options = (extra = {}) => {
  const opts = ({
  env: {}, readFile: () => '{}', log: () => {},
  shape: () => ({ humanRequired: false }),
  findSuspendedRuns: () => [],
  readExitRulings: () => ({ prs: new Set(), errors: [] }),
  checkoutState: () => ({ behind: 0 }),
  exec,
  gh: () => JSON.stringify([pr()]), now: () => Date.parse(at), baseCap,
  readLedgerRows: () => Array.from({ length: 199 }, (_, i) => rounds(i + 1, 3)).flat(),
  readFixRows: () => [], readJobs: () => [], readComments: () => [],
  cache: createShapeCache({ read: () => '{}', write: () => {} }), ...extra,
  });
  // Legacy fixtures hold full PR objects; model gh view returning one object.
  const transport = opts.gh;
  opts.gh = args => {
    const value = transport(args);
    if (args[1] !== 'view') return value;
    const parsed = JSON.parse(value);
    return JSON.stringify(Array.isArray(parsed) ? parsed.find(p => p.number === Number(args[2])) : parsed);
  };
  return opts;
};
const read = extra => createJudgeSweepFactsReader(options(extra))({ repo }).prs[0];
const comment = body => ({ id: 'IC_referral', body, author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: at });

// Every failed source must leave independently readable list and comment evidence intact.
function unreadableSource(source) {
  return read({
    [source]: () => { throw new Error('source unavailable'); },
    gh: () => JSON.stringify([pr({ labels: [{ name: 'review:pending' }] })]),
    now: () => Date.parse(at) + 30 * 60_000,
    readComments: () => [comment(renderRedTeamComment({ pr: 1, rev: head,
      provider: 'codex', model: 'fixture', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' }))],
  });
}
function expectIndependentEvidence(facts) {
  expect(facts.labels).toEqual(['review:pending']);
  expect(facts.headSha).toBe(head);
  expect(facts.minutesSinceUpdate).toBe(30);
  expect(facts.redTeam).toEqual({ state: 'clear', latestResultId: expect.stringMatching(/^[a-f0-9]{16}$/), latestOutcome: null });
}

it('reports verdict ledger unreadable and preserves unrelated evidence', () => {
  const facts = unreadableSource('readLedgerRows');
  expect(facts.evidenceErrors).toEqual(['verdict ledger unreadable']);
  expect(facts.round).toBeNull();
  expectIndependentEvidence(facts);
});

it('reports fix-loop ledger unreadable and preserves unrelated evidence', () => {
  const facts = unreadableSource('readFixRows');
  expect(facts.evidenceErrors).toEqual(['fix-loop ledger unreadable']);
  expect(facts.lastFixLoop).toBeNull();
  expect(facts.minutesSinceFixLoop).toBeNull();
  expectIndependentEvidence(facts);
});

it('reports live jobs unreadable and preserves unrelated evidence', () => {
  const facts = unreadableSource('readJobs');
  expect(facts.evidenceErrors).toEqual(['live jobs unreadable']);
  expect(facts.fixerRunning).toBeNull();
  expect(facts.owner).toBe('unknown');
  expectIndependentEvidence(facts);
});

it('reports worker repository unknown for an unscoped worker with no assignee', () => {
  const facts = read({ readJobs: () => [{ pr: 1, kind: 'fix-run' }] });
  expect(facts.evidenceErrors).toEqual(['worker repository unknown']);
  expect(facts.fixerRunning).toBeNull();
  expect(facts.owner).toBe('unknown');
});

it.each(['red-team:clear', 'red-team:blocked'])('reports red-team label lacks live result evidence (%s)', label => {
  const facts = read({ gh: () => JSON.stringify([pr({ labels: [{ name: label }] })]) });
  expect(facts.evidenceErrors).toEqual(['red-team label lacks live result evidence']);
  expect(facts.redTeam).toEqual({ state: 'unknown', latestResultId: null, latestOutcome: null });
});

it('reports round-limit label disagrees with round evidence below the cap', () => {
  const facts = read({ gh: () => JSON.stringify([pr({ labels: [{ name: 'status:at-round-limit' }] })]) });
  expect(facts.round).toBe(3);
  expect(facts.cap).toBe(baseCap);
  expect(facts.evidenceErrors).toEqual(['round-limit label disagrees with round evidence']);
});

it.each(['advisory:accepted', 'review:accepted'])('reports accepted label lacks live verdict evidence (%s)', label => {
  const facts = read({ gh: () => JSON.stringify([pr({ labels: [{ name: label }] })]) });
  expect(facts.evidenceErrors).toEqual(['accepted label lacks live verdict evidence']);
  expect(facts.latestVerdict).toBeNull();
});

it('fails closed on verdict findings incomplete when the header count differs from parsed findings', () => {
  const verdict = count => comment([
    '**Verdict:** changes requested',
    `Net basis: \`${'b'.repeat(40)}..${head}\``,
    `### Findings (${count})`,
    '**correctness** (1)',
    '- `scripts/x.mjs:10` — Missing evidence _[CONFIRMED]_ [impact if unfixed: broken]',
  ].join('\n'));
  // The same trusted verdict parses normally when its declared count is complete.
  const complete = read({ readComments: () => [verdict(1)] });
  expect(complete.evidenceErrors).toEqual([]);
  expect(complete.latestVerdict.findings).toHaveLength(1);
  const incomplete = read({ readComments: () => [verdict(2)] });
  // commentVerdict's internal 'verdict findings incomplete' error is surfaced by the comment boundary.
  expect(incomplete.evidenceErrors).toEqual(['comment evidence unreadable or budget exhausted']);
  expect(incomplete.latestVerdict).toBeNull();
  expect(incomplete.verdictHistory).toEqual([]);
});

function referralRecord(summaries = ['active finding'], seat = 'judgeCorrectnessAdvisory') {
  const runId = 'review-pr-1';
  return { version: 1, repo, pr: 1, head, runId, reviewer: mandatoryReferralReviewer(runId),
    authorBody: pr().body, attempted: true, rulings: [],
    referrals: summaries.map(summary => {
      const original = { summary, file: 'scripts/x.mjs', verdict: 'CONFIRMED', impactIfUnfixed: 'broken' };
      return { key: referralFindingKey(seat, original), seat, original, finding: normalizeFinding(original) };
    }) };
}

it.each([
  ['fixer', true, false], ['CI', false, true], ['fixer and CI', true, true],
])('reads mandatory referrals while %s runs', (_name, fixerRunning, inCi) => {
  const record = referralRecord();
  expect(validateReferralRecord(record)).toBe(true);
  const readComments = vi.fn(() => [comment(renderReferralRecord(record))]);
  const facts = read({ readComments,
    readJobs: () => fixerRunning ? [{ repo, pr: 1, kind: 'fix-run' }] : [],
    gh: () => JSON.stringify([pr({ statusCheckRollup: inCi
      ? [{ name: 'test', status: 'IN_PROGRESS', conclusion: null }] : [] })]),
  });
  expect(facts.fixerRunning).toBe(fixerRunning);
  expect(facts.inCi).toBe(inCi);
  expect(readComments).toHaveBeenCalledTimes(1);
  expect(readComments).toHaveBeenCalledWith(expect.objectContaining({ repo, number: 1, exec: expect.any(Function) }));
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: false, superseded: false }]);
  expect(facts.evidenceErrors).toEqual([]);
});

it('excludes superseded and dropped findings while retaining an active referral', () => {
  const record = referralRecord(['active', 'retired finding', 'dropped'], 'judgeAntigravityReview');
  const owner = referralRecord(['retired finding']);
  owner.runId = 'owner-review';
  owner.reviewer = mandatoryReferralReviewer(owner.runId);
  owner.rulings = [{ id: 'owner-ruling', key: owner.referrals[0].key, reviewerId: owner.reviewer.id,
    lens: owner.reviewer.lens, result: 'not-real', rationale: 'checked', evidence: ['diff'] }];
  record.superseded = [{ key: record.referrals[1].key, reason: REFERRAL_SUPERSEDE_REASON,
    by: { runId: owner.runId, key: owner.referrals[0].key, rulingId: 'owner-ruling' } }];
  record.dropped = [{ key: record.referrals[2].key, reason: REFERRAL_DROP_REASON }];
  expect(validateReferralRecord(record)).toBe(true);
  expect(validateReferralRecord(owner)).toBe(true);
  const facts = read({ readComments: () => [comment(renderReferralRecord(record)),
    { ...comment(renderReferralRecord(owner)), id: 'IC_owner' }] });
  expect(facts.evidenceErrors).toEqual([]);
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: false, superseded: false }]);
});

it('keeps an unbacked supersession open instead of silently retiring it', () => {
  const record = referralRecord();
  record.superseded = [{ key: record.referrals[0].key, reason: REFERRAL_SUPERSEDE_REASON,
    by: { runId: 'missing-run', key: 'missing-key', rulingId: 'missing-ruling' } }];
  expect(validateReferralRecord(record)).toBe(true);
  const facts = read({ readComments: () => [comment(renderReferralRecord(record))] });
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: false, superseded: false }]);
});

it('keeps a dropped finding with an existing block open', () => {
  const record = referralRecord(['blocked optional finding'], 'judgeAntigravityReview');
  record.dropped = [{ key: record.referrals[0].key, reason: REFERRAL_DROP_REASON }];
  record.rulings = [{ id: 'ruling-1', key: record.referrals[0].key, reviewerId: record.reviewer.id,
    lens: record.reviewer.lens, result: 'block', rationale: 'must repair', evidence: ['diff'] }];
  expect(validateReferralRecord(record)).toBe(true);
  const facts = read({ readComments: () => [comment(renderReferralRecord(record))] });
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: true, superseded: false }]);
});

it.each(['123-fixture.md', 'xabc123-fixture.md'])('remote card verification refuses additional reads and leaves %s open', file => {
  const record = referralRecord();
  record.rulings = [{ id: 'ruling-1', key: record.referrals[0].key, reviewerId: record.reviewer.id,
    lens: record.reviewer.lens, result: 'card', rationale: 'filed', evidence: ['diff'],
    card: `we:backlog/${file}@pr55` }];
  expect(validateReferralRecord(record)).toBe(true);
  const gh = vi.fn(() => JSON.stringify([pr()]));
  const facts = read({ gh, readComments: () => [comment(renderReferralRecord(record))] });
  expect(gh).toHaveBeenCalledTimes(2);
  expect(exec).not.toHaveBeenCalled();
  expect(runGhSync).not.toHaveBeenCalled();
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: true, superseded: false }]);
});

// Exercise the shared, real TSV comment reader, including the adapter's page loop.
const tsv = (body = 'ordinary comment') => `${body}\t${at}\tweb-everything\tIC_fixture\n`;
it('default transport issues only repository-scoped reads and preserves a referral on page two', () => {
  const record = referralRecord();
  const escaped = renderReferralRecord(record).replaceAll('\\', '\\\\').replaceAll('\t', '\\t').replaceAll('\n', '\\n').replaceAll('\r', '\\r');
  runGhSync.mockImplementation(args => args[0] === 'pr' ? JSON.stringify(args[1] === 'list' ? [pr()] : pr())
    : args.includes('page=1') ? tsv().repeat(100) : tsv(escaped));
  const { gh: _gh, readComments: _comments, ...defaults } = options();
  const facts = createJudgeSweepFactsReader(defaults)({ repo }).prs[0];
  expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: false, superseded: false }]);
  expect(facts.evidenceErrors).toEqual([]);
  expect(exec).not.toHaveBeenCalled();
  const calls = runGhSync.mock.calls;
  expect(calls).toHaveLength(4);
  expect(calls[0][0]).toEqual(expect.arrayContaining(['pr', 'list', '--repo', repo]));
  expect(calls[0][0][calls[0][0].indexOf('--repo') + 1]).toBe(repo);
  for (const [args, opts] of calls) {
    expect(opts).toMatchObject({ timeout: 60_000, maxBuffer: 32 * 1024 * 1024,
      throttle: { maxAttempts: 1, personalRoute: false } });
    if (args[0] === 'api') {
      // gh api takes an explicit repository endpoint; it has no --repo flag.
      expect(args).toEqual(expect.arrayContaining(['--method', 'GET', `repos/${repo}/issues/1/comments`]));
      expect(args).not.toContain('--paginate');
    } else expect(['list', 'view']).toContain(args[1]);
    expect(opts.env).not.toHaveProperty('GH_TOKEN');
    expect(opts.env).not.toHaveProperty('GITHUB_TOKEN');
  }
  expect(calls[1][0]).toEqual(expect.arrayContaining(['pr', 'view', '1']));
  expect(calls[1][0].at(-1).split(',')).toEqual(expect.arrayContaining(['headRefOid', 'files', 'body', 'commits', 'baseRefOid', 'statusCheckRollup']));
  expect(calls[2][0]).toContain('page=1');
  expect(calls[3][0]).toContain('page=2');
});

it('operatorGh strips both token variables and disables retries without modifying the parent environment', () => {
  vi.stubEnv('GH_TOKEN', 'fixture-gh-token');
  vi.stubEnv('GITHUB_TOKEN', 'fixture-github-token');
  runGhSync.mockReturnValue('output');
  const args = ['pr', 'list', '--repo', repo];
  expect(operatorGh(args, { timeout: 123, env: { GH_TOKEN: 'override-token' }, throttle: { maxAttempts: 9 } })).toBe('output');
  const [actualArgs, opts] = runGhSync.mock.calls[0];
  expect(actualArgs).toEqual(args);
  expect(opts.env).not.toHaveProperty('GH_TOKEN');
  expect(opts.env).not.toHaveProperty('GITHUB_TOKEN');
  expect(opts.throttle).toEqual({ bin: '/opt/homebrew/bin/gh', personalRoute: false, maxAttempts: 1 });
  expect(opts.timeout).toBe(123);
  expect(process.env.GH_TOKEN).toBe('fixture-gh-token');
  expect(process.env.GITHUB_TOKEN).toBe('fixture-github-token');
});

it.each([125, 126])('each comment page consumes the 128-call budget (%i full pages)', fullPages => {
  let page = 0;
  const gh = vi.fn(args => {
    if (args[0] === 'pr') return JSON.stringify([pr()]);
    page++;
    return page <= fullPages ? tsv().repeat(100) : '';
  });
  const { readComments: _comments, ...defaults } = options({ gh });
  const facts = createJudgeSweepFactsReader(defaults)({ repo }).prs[0];
  expect(gh).toHaveBeenCalledTimes(128);
  expect(page).toBe(126);
  expect(facts.openReferrals).toEqual(fullPages === 125 ? [] : null);
  expect(facts.evidenceErrors).toEqual(fullPages === 125 ? [] : ['comment evidence unreadable or budget exhausted']);
});

it('shares the call budget across PRs and withholds unread comments after exhaustion', () => {
  const listing = Array.from({ length: 129 }, (_, i) => pr({ number: i + 1 }));
  const gh = vi.fn(args => args[0] === 'pr' ? JSON.stringify(listing) : '');
  const findSuspendedRuns = vi.fn(() => []);
  const { readComments: _comments, ...defaults } = options({ gh, findSuspendedRuns });
  const facts = createJudgeSweepFactsReader(defaults)({ repo }).prs;
  expect(findSuspendedRuns).toHaveBeenCalledTimes(129);
  expect(gh).toHaveBeenCalledTimes(128);
  expect(facts[62].openReferrals).toEqual([]);
  expect(facts[63]).toMatchObject({ detail: 'read', openReferrals: null,
    evidenceErrors: ['comment evidence unreadable or budget exhausted'] });
  expect(buildJudgeSweepBundle({ prs: [facts[63]] }).prs[0].needsJudgment).toBe(true);
  expect(facts.slice(64).every(p => p.openReferrals === null && p.detail === 'error')).toBe(true);
  expect(facts[128].evidenceErrors.join(' ')).toMatch(/detail/);
});

it.each([199, 200, 201])('refuses a potentially truncated listing at the 200-PR limit (received %i)', count => {
  const readComments = vi.fn(() => []);
  const reader = createJudgeSweepFactsReader(options({ readComments,
    gh: () => JSON.stringify(Array.from({ length: count }, (_, i) => pr({ number: i + 1 }))),
  }));
  if (count < 200) expect(reader({ repo }).prs).toHaveLength(count);
  else {
    expect(() => reader({ repo })).toThrow(/listing incomplete.*exhaustive operator listing/);
    expect(readComments).not.toHaveBeenCalled();
  }
});

const humanPr = extra => pr({ labels: [{ name: 'review:human' }], files: [{ path: 'README.md' }], changedFiles: 1, ...extra });
it.each([
  ['narrow', 'broad', false, true],
  ['broad', 'narrow', true, false],
  ['workflow', 'workflow,statute', false, true],
])('invalidates serialized and in-memory shape results when policy changes from %s to %s', (before, after, initial, expected) => {
  let disk = '{}';
  const io = { read: () => disk, write: (_path, data) => { disk = data; } };
  const changedFiles = ['docs/agent/platform-decisions.md'];
  const shape = vi.fn(files => buildShapePlan({ changedFiles: files }));
  const readerOptions = options({ shape,
    gh: () => JSON.stringify([humanPr({ files: changedFiles.map(path => ({ path })) })]),
  });
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', before);
  const reader = createJudgeSweepFactsReader({ findSuspendedRuns: () => [], ...readerOptions, cache: createShapeCache(io) });
  expect(reader({ repo }).prs[0].humanRequired).toBe(initial);
  expect(reader({ repo }).prs[0].humanRequired).toBe(initial);
  expect(shape).toHaveBeenCalledTimes(1);
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', after);
  expect(buildShapePlan({ changedFiles }).humanRequired).toBe(expected);
  const fresh = createJudgeSweepFactsReader({ findSuspendedRuns: () => [], ...readerOptions, cache: createShapeCache(io) });
  const facts = fresh({ repo }).prs[0];
  expect(facts.evidenceErrors).toEqual([]);
  expect(facts.humanRequired).toBe(expected);
  expect(reader({ repo }).prs[0].humanRequired).toBe(expected);
  expect(shape).toHaveBeenCalledTimes(3);
  const reloaded = createJudgeSweepFactsReader({ findSuspendedRuns: () => [], ...readerOptions, cache: createShapeCache(io) });
  expect(reloaded({ repo }).prs[0].humanRequired).toBe(expected);
  expect(shape).toHaveBeenCalledTimes(3);
});

it.each(['base', 'head'])('recomputes shape when only the %s changes and reuses an identical identity', changed => {
  let current = humanPr();
  const shape = vi.fn().mockReturnValueOnce({ humanRequired: false }).mockReturnValueOnce({ humanRequired: true });
  const reader = createJudgeSweepFactsReader(options({ gh: () => JSON.stringify([current]), shape }));
  expect(reader({ repo }).prs[0].humanRequired).toBe(false);
  expect(reader({ repo }).prs[0].humanRequired).toBe(false);
  current = { ...current, [changed === 'head' ? 'headRefOid' : 'baseRefOid']: 'c'.repeat(40) };
  expect(reader({ repo }).prs[0].humanRequired).toBe(true);
  expect(shape).toHaveBeenCalledTimes(2);
});

it('reuses equivalent effective policies across presets, reordered categories, and cascade sources', () => {
  let disk = '{}';
  const io = { read: () => disk, write: (_path, data) => { disk = data; } };
  const shape = vi.fn(() => ({ humanRequired: false }));
  const evaluate = () => read({ cache: createShapeCache(io), shape,
    gh: () => JSON.stringify([humanPr()]) });
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', 'narrow');
  expect(evaluate().humanRequired).toBe(false);
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', ' secrets, identity, permission, protection, workflow,workflow ');
  expect(evaluate().humanRequired).toBe(false);
  expect(shape).toHaveBeenCalledTimes(1);
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', undefined);
  expect(evaluate().humanRequired).toBe(false);
  const calls = shape.mock.calls.length;
  vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', resolveHumanReviewSurfaces().categories.join(','));
  expect(evaluate().humanRequired).toBe(false);
  expect(shape).toHaveBeenCalledTimes(calls);
});

it('rejects a policy-free head-and-base entry in a current rules envelope', () => {
  const key = `${repo}:${head}:${'b'.repeat(40)}`;
  const cache = createShapeCache({
    read: () => JSON.stringify({ rulesVersion: 1, entries: { [key]: false } }), write: () => {},
  });
  expect(cache.get(key)).toBeUndefined();
  const shape = vi.fn(() => ({ humanRequired: true }));
  expect(read({ cache, shape, gh: () => JSON.stringify([humanPr()]) }).humanRequired).toBe(true);
  expect(shape).toHaveBeenCalledTimes(1);
});

it('normalizes head and base SHA case consistently before cache lookup', () => {
  let current = humanPr();
  const shape = vi.fn(() => ({ humanRequired: false }));
  const reader = createJudgeSweepFactsReader(options({ gh: () => JSON.stringify([current]), shape }));
  expect(reader({ repo }).prs[0].humanRequired).toBe(false);
  current = { ...current, headRefOid: head.toUpperCase(), baseRefOid: current.baseRefOid.toUpperCase() };
  expect(reader({ repo }).prs[0].humanRequired).toBe(false);
  expect(shape).toHaveBeenCalledTimes(1);
});

it.each([undefined, '', 'unknown', 'b'.repeat(39)])('withholds shape when base identity is missing or unreadable (%s)', baseRefOid => {
  const cache = { get: vi.fn(() => false), set: vi.fn() }, shape = vi.fn(() => ({ humanRequired: false }));
  const facts = read({ cache, shape, gh: () => JSON.stringify([humanPr({ baseRefOid })]) });
  expect(facts.humanRequired).toBeNull();
  expect(facts.evidenceErrors).toContain('shape unavailable; inspect full diff before delegating');
  expect(cache.get).not.toHaveBeenCalled();
  expect(shape).not.toHaveBeenCalled();
});

it('ignores legacy head-only cache entries and recomputes a permissive result', () => {
  const cache = createShapeCache({ read: () => JSON.stringify({ [`${repo}:${head}`]: false }), write: () => {} });
  const shape = vi.fn(() => ({ humanRequired: true }));
  const facts = read({ cache, shape, gh: () => JSON.stringify([humanPr()]) });
  expect(facts.humanRequired).toBe(true);
  expect(shape).toHaveBeenCalledTimes(1);
  expect(shape).toHaveBeenCalledWith(['README.md'], resolveHumanReviewSurfaces());
});

it('a shape-rules version bump invalidates a cached non-human result in a fresh reader', () => {
  let disk = '{}';
  const io = { read: () => disk, write: (_path, data) => { disk = data; } };
  const old = createShapeCache({ ...io, rulesVersion: 1 });
  const key = `${repo}:${head}:${'b'.repeat(40)}:${policyHash()}`;
  old.set(key, false);
  expect(createShapeCache({ ...io, rulesVersion: 1 }).get(key)).toBe(false);
  const shape = vi.fn(() => ({ humanRequired: true }));
  const facts = read({ cache: createShapeCache({ ...io, rulesVersion: 2 }), shape,
    gh: () => JSON.stringify([humanPr()]) });
  expect(facts.humanRequired).toBe(true);
  expect(shape).toHaveBeenCalledTimes(1);
  expect(shape).toHaveBeenCalledWith(['README.md'], resolveHumanReviewSurfaces());
  expect(createShapeCache({ ...io, rulesVersion: 2 }).get(key)).toBe(true);
  expect(createShapeCache({ ...io, rulesVersion: 1 }).get(key)).toBeUndefined();
});

it('cache retains at most 256 entries on both load and write, evicting the oldest entry', () => {
  const keys = Array.from({ length: 257 }, (_, i) => `${repo}:${i.toString(16).padStart(40, '0')}:${head}:${policyHash()}`);
  let disk = JSON.stringify({ rulesVersion: 1, entries: Object.fromEntries(keys.map(key => [key, false])) });
  const io = { read: () => disk, write: (_path, data) => { disk = data; } };
  const cache = createShapeCache(io);
  expect(cache.get(keys[0])).toBeUndefined();
  expect(cache.get(keys[1])).toBe(false);
  cache.set(keys[1], true); // Rewriting refreshes insertion order.
  cache.set(keys[0], true);
  expect(cache.get(keys[2])).toBeUndefined();
  const saved = JSON.parse(disk).entries;
  expect(Object.keys(saved)).toHaveLength(256);
  expect(saved[keys[0]]).toBe(true);
  expect(saved[keys[1]]).toBe(true);
  const fresh = createShapeCache(io);
  expect(fresh.get(keys[2])).toBeUndefined();
  expect(fresh.get(keys[0])).toBe(true);
});

it('ignores unversioned head-and-base cache entries after upgrading the cache format', () => {
  const key = `${repo}:${head}:${'b'.repeat(40)}`;
  const cache = createShapeCache({ read: () => JSON.stringify({ [key]: false }), write: () => {} });
  const shape = vi.fn(() => ({ humanRequired: true }));
  expect(read({ cache, shape, gh: () => JSON.stringify([humanPr()]) }).humanRequired).toBe(true);
  expect(shape).toHaveBeenCalledTimes(1);
});

it('rejects a legacy head-only entry even inside the current version envelope', () => {
  const cache = createShapeCache({
    read: () => JSON.stringify({ rulesVersion: 1, entries: { [`${repo}:${head}`]: false } }), write: () => {},
  });
  expect(cache.get(`${repo}:${head}`)).toBeUndefined();
});

it.each(['null', '[]', '{', '{"rulesVersion":1,"entries":null}', '{"rulesVersion":1,"entries":[]}'])
('treats an unreadable cache envelope as a miss and replaces it (%s)', contents => {
  let disk = contents;
  const key = `${repo}:${head}:${'b'.repeat(40)}:${policyHash()}`;
  const cache = createShapeCache({ read: () => disk, write: (_path, data) => { disk = data; } });
  expect(cache.get(key)).toBeUndefined();
  cache.set(key, true);
  expect(JSON.parse(disk)).toEqual({ rulesVersion: 1, entries: { [key]: true } });
});

it('shape child receives filenames unchanged as JSON stdin with bounded output and runtime', () => {
  const files = ['with,comma.md', 'with space.md', 'with\ttab.md', 'with\nnewline.md', 'with\rreturn.md',
    'with\u2028separator.md', '`backtick`.md', "quote'\".md", '$(shell).md', '--leading.md',
    '../parent.md', 'invisible\u200b.md', 'ｆullwidth.md', 'back\\slash.md'];
  exec.mockReturnValue('{"humanRequired":true}');
  const facts = read({ shape: undefined,
    gh: () => JSON.stringify([humanPr({ files: files.map(path => ({ path })), changedFiles: files.length })]) });
  expect(facts.humanRequired).toBe(true);
  expect(exec).toHaveBeenCalledTimes(1);
  const [bin, args, opts] = exec.mock.calls[0];
  expect(bin).toBe(process.execPath);
  expect(args).toEqual([expect.stringMatching(/scripts\/review-core-cli\.mjs$/), 'shape', '--json']);
  expect(JSON.parse(opts.input)).toEqual(files);
  expect(opts).toMatchObject({ encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 });
  expect(opts.env.WE_HUMAN_REVIEW_SURFACES).toBe(resolveHumanReviewSurfaces().categories.join(','));
});

// A verdict row in the ledger at the PR head is real evidence even before its advisory comment is published.
const ledgerRow = (extra = {}) => ({ type: 'verdict', repo, pr: 1, verdict: 'changes', at, coverage: { headSha: head }, ...extra });
const ledgerFacts = (rows, labels = [{ name: 'review:pending' }]) => read({
  gh: () => JSON.stringify([pr({ labels })]), readLedgerRows: () => [...rounds(1, 3), ...rows] });

function ledgerValueFacts(rows, comments = []) {
  const dir = mkdtempSync(join(tmpdir(), 'judge-ledger-value-'));
  const file = join(dir, 'evidence.json');
  try {
    writeFileSync(file, JSON.stringify({ rows: [...rounds(1, 3), ...rows], comments }));
    const fixture = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const unexpected = () => { throw new Error('unexpected external IO in ledger value fixture'); };
    return read({
      gh: args => {
        if (args[0] !== 'pr' || !['list', 'view'].includes(args[1])) return unexpected();
        return JSON.stringify([pr({ labels: [{ name: 'review:pending' }] })]);
      },
      readLedgerRows: () => fixture().rows, readComments: () => fixture().comments,
      exec: unexpected, readFresh: unexpected, cardReadable: unexpected,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('a head whose only verdict is a pending ledger park row yields ledgerVerdict pending', () => {
  const facts = ledgerValueFacts([ledgerRow({ verdict: 'pending' })]);
  expect(facts.latestVerdict).toEqual({ accepted: false, findings: null, lensVerdicts: null,
    at: new Date(at).toISOString(), headSha: head, evidence: 'ledger', ledgerVerdict: 'pending' });
  expect(facts.evidenceErrors).toEqual([]);
  expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0]).toMatchObject({
    latestVerdict: facts.latestVerdict, needsJudgment: false, reason: 'waiting on review' });
});

it.each([
  ['changes', false], ['human', false], ['observed', false],
  ['accepted', true], ['clear-human', true], ['restamped', true],
])('ledgerVerdict carries the raw value %s without changing the verdict shape or judgment', (verdict, accepted) => {
  const facts = ledgerValueFacts([ledgerRow({ verdict })]);
  expect(facts.latestVerdict).toEqual({ accepted, findings: null, lensVerdicts: null,
    at: new Date(at).toISOString(), headSha: head, evidence: 'ledger', ledgerVerdict: verdict });
  expect(facts.evidenceErrors).toEqual([]);
  expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0]).toMatchObject({
    latestVerdict: facts.latestVerdict, needsJudgment: false, reason: 'waiting on review' });
});

const ledgerValueAdvisory = () => comment(`**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`\n### Findings (0)`);
const advisoryValue = accepted => ({ accepted, findings: [], lensVerdicts: {},
  at: new Date(at).toISOString(), headSha: head });

it('an advisory-backed latestVerdict has no ledgerVerdict key', () => {
  const facts = ledgerValueFacts([], [ledgerValueAdvisory()]);
  expect(facts.latestVerdict).toEqual(advisoryValue(true));
  expect(facts.latestVerdict).not.toHaveProperty('ledgerVerdict');
  expect(facts.evidenceErrors).toEqual([]);
});

it.each(['pending', 'changes', 'human', 'observed'])(
  'a newer non-clearing %s ledger row keeps the advisory shape without adding ledgerVerdict', verdict => {
    const facts = ledgerValueFacts([ledgerRow({ verdict, at: '2026-10-22T13:01:00Z' })], [ledgerValueAdvisory()]);
    expect(facts.latestVerdict).toEqual(advisoryValue(false));
    expect(facts.latestVerdict).not.toHaveProperty('ledgerVerdict');
    expect(facts.evidenceErrors).toEqual([]);
  });

it.each([
  ['empty verdict', { verdict: '' }], ['bad time', { at: 'not-a-time' }],
])('a malformed ledger row (%s) exposes no latestVerdict and still requires judgment', (_name, extra) => {
  const facts = ledgerValueFacts([ledgerRow(extra)]);
  expect(facts.latestVerdict).toBeNull();
  expect(facts.evidenceErrors).toEqual(['verdict ledger row malformed']);
  expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0]).toMatchObject({
    needsJudgment: true, reason: 'evidence-unavailable: inspect PR evidence and rerun' });
});

it('takes the verdict from a ledger row at the PR head when no advisory comment exists', () => {
  const facts = ledgerFacts([ledgerRow()]);
  expect(facts.latestVerdict).toMatchObject({ accepted: false, findings: null, evidence: 'ledger' });
  expect(facts.evidenceErrors).toEqual([]);
});

it('takes an accepting ledger verdict at the PR head as accepted', () => {
  const facts = ledgerFacts([ledgerRow({ verdict: 'accepted' })]);
  expect(facts.latestVerdict).toMatchObject({ accepted: true, evidence: 'ledger' });
  expect(facts.evidenceErrors).toEqual([]);
});

it('fails closed when the ledger row head differs from the PR head', () => {
  const facts = ledgerFacts([ledgerRow({ coverage: { headSha: 'c'.repeat(40) } })], [{ name: 'review:accepted' }]);
  expect(facts.latestVerdict).toBeNull();
  expect(facts.evidenceErrors).toContain('accepted label lacks live verdict evidence');
});

it.each([
  ['missing verdict', { verdict: undefined }],
  ['non-string verdict', { verdict: 7 }],
  ['unparseable time', { at: 'not-a-time' }],
  ['malformed head', { coverage: { headSha: head.slice(0, 7) } }],
])('fails closed on a malformed ledger row (%s)', (_name, extra) => {
  const facts = ledgerFacts([ledgerRow(extra)]);
  expect(facts.latestVerdict).toBeNull();
});

it('flags a ledger row that names the PR head but is malformed as unreadable evidence', () => {
  const facts = ledgerFacts([ledgerRow({ verdict: 7 })]);
  expect(facts.evidenceErrors).toContain('verdict ledger row malformed');
});

// Evidence must never depend on how stale the caller's checkout is (R372).

const goodPr = { mergeable: 'MERGEABLE', fixHoldLabel: 'hold:fix', number: 7, headSha: head, labels: [], evidenceErrors: [], minutesSinceUpdate: 5 };
const freshFacts = { generatedAt: at, prs: [goodPr] };
const staleOptions = extra => options({ gh: vi.fn(() => { throw new Error('stale checkout must not read locally'); }), ...extra });

it('reads facts from a fresh origin/main when the checkout is behind', () => {
  const readFresh = vi.fn(() => freshFacts);
  const reader = createJudgeSweepFactsReader(staleOptions({ checkoutState: () => ({ behind: 1232 }), readFresh }));
  expect(reader({ repo })).toEqual(freshFacts);
  expect(readFresh).toHaveBeenCalledWith(expect.objectContaining({ repo, behind: 1232 }));
});

it('reads in place and never builds a fresh checkout when the checkout is current', () => {
  const readFresh = vi.fn();
  expect(createJudgeSweepFactsReader(options({ readFresh }))({ repo }).prs).toHaveLength(1);
  expect(readFresh).not.toHaveBeenCalled();
});

it('refuses loudly with checkout-stale (N behind) when the fresh read fails, with no local fallback', () => {
  const readFresh = vi.fn(() => { throw new Error('worktree add failed'); });
  const reader = createJudgeSweepFactsReader(staleOptions({ checkoutState: () => ({ behind: 1232 }), readFresh }));
  expect(() => reader({ repo })).toThrow(/checkout-stale \(1232 behind\)/);
});

it.each([null, {}, { prs: 'x' }, []])('refuses a malformed fresh read (%j) as checkout-stale', bad => {
  const reader = createJudgeSweepFactsReader(staleOptions({ checkoutState: () => ({ behind: 3 }), readFresh: () => bad }));
  expect(() => reader({ repo })).toThrow(/checkout-stale \(3 behind\)/);
});

it.each([() => { throw new Error('fetch failed'); }, () => ({ behind: -1 }), () => ({ behind: Number.NaN }), () => null])(
  'refuses when freshness cannot be proven, without reading locally', checkoutState => {
    const gh = vi.fn();
    const reader = createJudgeSweepFactsReader(options({ gh, checkoutState, readFresh: () => freshFacts }));
    expect(() => reader({ repo })).toThrow(/checkout-stale \(unknown behind\)/);
    expect(gh).not.toHaveBeenCalled();
  });

it('does not trust an inherited env flag: freshness is still checked and fails closed', () => {
  vi.stubEnv('WE_JUDGE_FACTS_FRESH_CHILD', '1');
  const gh = vi.fn();
  const reader = createJudgeSweepFactsReader(options({ gh, checkoutState: () => { throw new Error('fetch failed'); } }));
  expect(() => reader({ repo })).toThrow(/checkout-stale \(unknown behind\)/);
  expect(gh).not.toHaveBeenCalled();
});

it.each([
  ['an empty prs list shape is allowed', [], true],
  ['a PR with no fields', [{}], false],
  ['a non-numeric PR number', [{ ...goodPr, number: '7' }], false],
  ['a malformed head', [{ ...goodPr, headSha: 'abc' }], false],
  ['missing evidenceErrors', [{ ...goodPr, evidenceErrors: undefined }], false],
  ['non-array labels', [{ ...goodPr, labels: 'x' }], false],
  ['object-shaped hold label', [{ ...goodPr, mergeable: 'CONFLICTING', isDraft: false,
    labels: [{ name: 'hold:fix' }] }], false],
  ['non-string label among strings', [{ ...goodPr, labels: ['hold:fix', null] }], false],
  ['a non-finite age', [{ ...goodPr, minutesSinceUpdate: null }], false],
  ['a valid PR', [goodPr], true],
])('validates the fresh PR shape: %s', (_name, prs, ok) => {
  const reader = createJudgeSweepFactsReader(staleOptions({ checkoutState: () => ({ behind: 2 }),
    readFresh: () => ({ generatedAt: at, prs }) }));
  if (ok) expect(reader({ repo }).prs).toEqual(prs);
  else expect(() => reader({ repo })).toThrow(/checkout-stale \(2 behind\)/);
});

// Real git and a real child process: only the stub module the child imports is a fixture.
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
function gitFixture() {
  const tmp = mkdtempSync(join(tmpdir(), 'jsf-real-'));
  const origin = join(tmp, 'origin'), clone = join(tmp, 'clone');
  mkdirSync(join(origin, 'scripts/operations'), { recursive: true });
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'config', 'user.email', 'a@b.c'); git(origin, 'config', 'user.name', 'x');
  writeFileSync(join(origin, 'scripts/operations/judge-sweep-facts-io.mjs'),
    "import { existsSync } from 'node:fs';\nexport const createJudgeSweepFactsReader = o => () => ({ generatedAt: 't', source: 'fresh', behind: o.checkoutState().behind,\n  deps: existsSync('node_modules'), prs: [] });\n");
  git(origin, 'add', '.'); git(origin, 'commit', '-q', '-m', 'one');
  execFileSync('git', ['clone', '-q', origin, clone]);
  mkdirSync(join(clone, 'node_modules'));
  return { tmp, origin, clone, advance: () => { writeFileSync(join(origin, 'n.txt'), String(Math.random()));
    git(origin, 'add', '.'); git(origin, 'commit', '-q', '-m', 'more'); } };
}

it('counts commits behind origin/main with real git', () => {
  const f = gitFixture();
  try {
    expect(readCheckoutState({ root: f.clone })).toEqual({ behind: 0 });
    f.advance(); f.advance();
    expect(readCheckoutState({ root: f.clone })).toEqual({ behind: 2 });
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});

it.each(['', '  ', 'abc', '-1', '1.5'])('treats a non-numeric count (%j) as unknown, never as 0 behind', out => {
  const run = (_bin, args) => (args.includes('rev-list') ? out : '');
  expect(() => readCheckoutState({ root: '/x', exec: run })).toThrow();
});

it('fails closed when the fetch fails', () => {
  const f = gitFixture();
  try {
    git(f.clone, 'remote', 'set-url', 'origin', join(f.tmp, 'missing'));
    expect(() => readCheckoutState({ root: f.clone })).toThrow();
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});

it('reads from a real origin/main worktree, links dependencies, and leaves no worktree behind', () => {
  const f = gitFixture();
  try {
    f.advance(); git(f.clone, 'fetch', '-q', 'origin', 'main');
    const facts = readFromFreshOrigin({ repo, root: f.clone });
    expect(facts).toMatchObject({ source: 'fresh', behind: 0, deps: true });
    expect(git(f.clone, 'worktree', 'list').split('\n')).toHaveLength(1);
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});

it('cleans up the worktree registration and temp dir when the fresh child fails', () => {
  const f = gitFixture();
  try {
    // Preserve the child's named import so the fixture reaches the intended runtime failure.
    writeFileSync(join(f.origin, 'scripts/operations/judge-sweep-facts-io.mjs'),
      'export const createJudgeSweepFactsReader = () => { throw new Error("child boom"); };\n');
    git(f.origin, 'commit', '-qam', 'break'); git(f.clone, 'fetch', '-q', 'origin', 'main');
    const before = readdirSync(tmpdir()).filter(n => n.startsWith('judge-facts-fresh-')).length;
    expect(() => readFromFreshOrigin({ repo, root: f.clone })).toThrow(/fresh reader failed.*child boom/s);
    expect(git(f.clone, 'worktree', 'list').split('\n')).toHaveLength(1);
    expect(readdirSync(tmpdir()).filter(n => n.startsWith('judge-facts-fresh-')).length).toBe(before);
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});

it('prunes the registration even when git cannot remove the worktree', () => {
  const f = gitFixture();
  try {
    f.advance(); git(f.clone, 'fetch', '-q', 'origin', 'main');
    const calls = [];
    const flaky = (bin, args, opts) => {
      if (bin === 'git') calls.push(args.filter(a => ['remove', 'prune', 'add'].includes(a))[0]);
      if (bin === 'git' && args.includes('remove')) throw new Error('remove failed');
      return execFileSync(bin, args, opts);
    };
    readFromFreshOrigin({ repo, root: f.clone, exec: flaky });
    expect(git(f.clone, 'worktree', 'list').split('\n')).toHaveLength(1);
    expect(calls.filter(Boolean)).toEqual(['add', 'remove', 'prune']);
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});

it('fails closed when neither remove nor prune can clear the worktree registration', () => {
  const f = gitFixture();
  try {
    f.advance(); git(f.clone, 'fetch', '-q', 'origin', 'main');
    const broken = (bin, args, opts) => {
      if (bin === 'git' && (args.includes('remove') || args.includes('prune'))) throw new Error('git refused');
      return execFileSync(bin, args, opts);
    };
    expect(() => readFromFreshOrigin({ repo, root: f.clone, exec: broken })).toThrow(/worktree cleanup failed/);
  } finally { rmSync(f.tmp, { recursive: true, force: true }); }
});


it('R746 exposes a suspended run and alerts once per run past the sourced window without PR mutations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'referral-alert-'));
  try {
    const publishAlert = vi.fn(), log = vi.fn(), alertRepo = JUDGE_SWEEP_REPO;
    const suspended = { id: 'review-pr-suspended', ageMs: 3600000, findings: [{ key: 'k', summary: 'broken guard' }] };
    const reader = createJudgeSweepFactsReader(options({ findSuspendedRuns: () => [suspended], publishAlert,
      readLedgerRows: () => rounds(1, 3).map(row => ({ ...row, repo: alertRepo })),
      alertClaimsDir: dir, log, env: { WE_REFERRAL_JUDGE_WINDOW_MIN: '60' } }));
    const first = reader({ repo: alertRepo }).prs[0];
    expect(first.suspendedReferralRun).toEqual({ runId: suspended.id, ageMinutes: 60, findings: suspended.findings });
    expect(publishAlert).toHaveBeenCalledTimes(1);
    expect(publishAlert.mock.calls[0][0]).toMatchObject({ repo: alertRepo, pr: 1, head, kind: 'suspended-referral-no-ruling', pick: `https://github.com/${alertRepo}/pull/1`, reason: expect.stringContaining(suspended.id) });
    expect(log.mock.calls.flat().join(' ')).toMatch(/60.*source=env/);
    expect(reader({ repo: alertRepo }).prs[0]).toEqual(first);
    expect(publishAlert).toHaveBeenCalledTimes(1);
    expect(first.labels).toEqual([]); expect(first.latestVerdict).toBeNull();
    suspended.id = 'review-pr-next'; suspended.ageMs = 59 * 60000;
    reader({ repo: alertRepo }); expect(publishAlert).toHaveBeenCalledTimes(1);
    suspended.ageMs = 60 * 60000; reader({ repo: alertRepo }); expect(publishAlert).toHaveBeenCalledTimes(2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
it('R746 fails closed on unreadable suspended-run evidence', () => {
  expect(read({ findSuspendedRuns: () => { throw Error('bad'); } }).evidenceErrors)
    .toContain('suspended referral run evidence unreadable; inspect run store');
});

it('R746 does not alert when all suspended findings have recorded rulings', () => {
  const record = referralRecord(['ruled guard']);
  record.rulings = [{ id: 'ruling-1', key: record.referrals[0].key, reviewerId: record.reviewer.id,
    lens: record.reviewer.lens, result: 'block', rationale: 'repair it', evidence: ['diff'] }];
  const publishAlert = vi.fn();
  const row = read({ readComments: () => [comment(renderReferralRecord(record))], publishAlert,
    findSuspendedRuns: () => [{ id: 'review-pr-ruled', ageMs: 7200000,
      findings: [{ key: record.referrals[0].key, summary: 'ruled guard' }] }] });
  expect(row.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: true, superseded: false }]);
  expect(row.evidenceErrors).toEqual([]); expect(publishAlert).not.toHaveBeenCalled();
});
it('R746 never publishes or writes alert claims in tests without an injected publisher', () => {
  const exec = vi.fn();
  const row = read({ exec, alertClaimsDir: 'invalid-unwritable-claim-location',
    findSuspendedRuns: () => [{ id: 'review-pr-unruled', ageMs: 7200000, findings: [{ key: 'k', summary: 'guard' }] }] });
  expect(row.evidenceErrors).toEqual([]); expect(exec).not.toHaveBeenCalled();
});


it('list query stays slim: no files/body/statusCheckRollup in the 200-PR list', () => {
  const gh = vi.fn(() => '[]');
  createJudgeSweepFactsReader(options({ gh }))({ repo });
  const fields = gh.mock.calls[0][0].at(-1).split(',');
  for (const field of ['files', 'body', 'statusCheckRollup', 'changedFiles', 'baseRefOid', 'author', 'commits']) {
    expect(fields).not.toContain(field);
  }
  expect(fields.filter(f => f === 'updatedAt')).toHaveLength(1);
});

const rounds = (number, round) => Array.from({ length: round - 1 }, (_, i) => ({
  repo, pr: number, type: 'review-run', headSha: (i + 1).toString(16).padStart(40, '0'), at,
}));
const selectiveReader = ({ listing = [pr()], rows = [], detail = p => p, ...extra } = {}) => {
  const gh = vi.fn(args => {
    if (args[1] === 'list') return JSON.stringify(listing);
    if (args[1] === 'view') return JSON.stringify(detail(listing.find(p => p.number === Number(args[2]))));
    return '';
  });
  const reader = createJudgeSweepFactsReader({ ...options(), baseCap: 12, gh, readComments: undefined,
    readLedgerRows: () => rows, ...extra });
  return { gh, read: () => reader({ repo }) };
};

it('bounds 199 PRs including independent comments for PRs below cap-near', () => {
  const listing = Array.from({ length: 199 }, (_, i) => pr({ number: i + 1 }));
  const f = selectiveReader({ listing, rows: [1, 2, 3].flatMap(n => rounds(n, 10)) });
  const facts = f.read();
  expect(f.gh).toHaveBeenCalledTimes(128);
  expect(f.gh.mock.calls.filter(([a]) => a[1] === 'view').map(([a]) => Number(a[2]))).toEqual([1, 2, 3]);
  expect(f.gh.mock.calls.filter(([a]) => a[0] === 'api')).toHaveLength(124);
  expect(facts.prs[123].openReferrals).toEqual([]);
  expect(facts.prs.slice(124).every(p => p.openReferrals === null
    && p.evidenceErrors.includes('comment evidence unreadable or budget exhausted'))).toBe(true);
  expect(facts.prs.slice(3).every(p => p.detail === 'skipped' && p.inCi === null && p.evidenceErrors.length)).toBe(true);
});

it.each([9, 10, 11, 12, null])('selects detail at cap minus two or unknown round (round=%s)', round => {
  const f = selectiveReader({ rows: round === null ? [] : rounds(1, round),
    ...(round === null ? { readLedgerRows: () => { throw Error('unreadable'); } } : {}) });
  const row = f.read().prs[0];
  expect(row.round).toBe(round);
  expect(f.gh.mock.calls.filter(([a]) => a[1] === 'view')).toHaveLength(round === 9 ? 0 : 1);
});

it('a PR with a review.loop.exit ruling always gets detail', () => {
  const ruled = selectiveReader({ readExitRulings: () => ({ prs: new Set([1]), errors: [] }) });
  expect(ruled.read().prs[0]).toMatchObject({ round: 1, detail: 'read' });
  expect(selectiveReader().read().prs[0]).toMatchObject({ round: 1, detail: 'skipped' });
});

it('unreadable exit rulings record a bundle error without widening round-one selection', async () => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const rulingReader = () => readExitRulingPrs({ path: 'missing.jsonl', readFile: () => { throw Error('unreadable'); } });
  expect(rulingReader()).toEqual({ prs: new Set(), errors: ['exit rulings unreadable'] });
  const f = selectiveReader({ listing: [pr(), pr({ number: 2 })], readExitRulings: rulingReader });
  const facts = f.read();
  expect(facts.prs.every(p => p.round === 1 && p.detail === 'skipped'
    && p.evidenceErrors.includes('exit rulings unreadable'))).toBe(true);
  expect(f.gh.mock.calls.filter(([a]) => a[1] === 'view')).toHaveLength(0);
});

it.each(['review:human', 'status:at-round-limit'])('%s does not cause or clear detail selection', label => {
  const listing = [pr({ labels: [{ name: label }] })];
  expect(selectiveReader({ listing }).read().prs[0].detail).toBe('skipped');
  expect(selectiveReader({ listing, readExitRulings: () => ({ prs: new Set([1]), errors: [] }) })
    .read().prs[0].detail).toBe('read');
});

it('skips and counts malformed ruling lines and ignores PRs outside the listing', async () => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const rulings = readExitRulingPrs({ path: 'fixture.jsonl', readFile: () => [
    '{broken', JSON.stringify({ key: 'review.loop.exit.pr999' }),
    JSON.stringify({ ruling: { key: 'review.loop.exit.pr2.final' } }),
    JSON.stringify({ key: 'other.pr1' }), '',
  ].join('\n') });
  expect(rulings.prs).toEqual(new Set([999, 2]));
  expect(rulings.errors).toEqual(['exit rulings malformed lines: 1']);
  const f = selectiveReader({ listing: [pr(), pr({ number: 2 })], readExitRulings: () => rulings });
  const facts = f.read();
  expect(facts.prs.map(p => [p.number, p.detail])).toEqual([[1, 'skipped'], [2, 'read']]);
  expect(facts.prs.every(p => p.evidenceErrors.includes('exit rulings malformed lines: 1'))).toBe(true);
  expect(f.gh.mock.calls.filter(([a]) => a[1] === 'view').map(([a]) => a[2])).toEqual(['2']);
});

it('resolves the default exit rulings path when settings are absent', async () => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const readFile = vi.fn(path => {
    if (path instanceof URL) throw Object.assign(Error('settings absent'), { code: 'ENOENT' });
    return JSON.stringify({ key: 'review.loop.exit.pr1' });
  });
  expect(readExitRulingPrs({ readFile }).prs).toEqual(new Set([1]));
  expect(readFile.mock.lastCall).toEqual([join(homedir(), 'workspace/.operations/handoff/rulings-history.jsonl'), 'utf8']);
});

it('resolves the exit rulings path from optional tool settings', async () => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const readFile = vi.fn(path => path instanceof URL
    ? JSON.stringify({ judgeSweepStall: { exitRulingsPath: 'custom.jsonl' } })
    : JSON.stringify({ ruling: { key: 'review.loop.exit.pr1' } }));
  expect(readExitRulingPrs({ readFile }).prs).toEqual(new Set([1]));
  expect(readFile).toHaveBeenLastCalledWith('custom.jsonl', 'utf8');
});

it.each([
  ['exit rulings malformed lines: 2'],
  ['exit rulings settings invalid'],
  ['exit rulings unreadable', 'another reader error'],
])('propagates every exit-ruling reader error to every PR (%j)', async (...errors) => {
  const f = selectiveReader({ listing: [pr(), pr({ number: 2 })],
    readExitRulings: () => ({ prs: new Set(), errors }) });
  const facts = f.read();
  expect(facts.prs).toHaveLength(2);
  for (const p of facts.prs) expect(p.evidenceErrors).toEqual(expect.arrayContaining(errors));
});

it.each([
  null, false, 42, 'record', [], {}, { ruling: {} }, { key: null }, { key: 1 },
  { key: {} }, { key: '' }, { key: ' ' }, { ruling: { key: false } },
  { key: null, ruling: { key: 'unrelated.valid.key' } },
])('counts a parseable corrupt exit-ruling record as a malformed line (%j)', async record => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const rulings = readExitRulingPrs({ path: 'fixture.jsonl', readFile: () => [
    JSON.stringify(record), JSON.stringify({ key: 'review.loop.exit.pr2' }),
  ].join('\n') });
  expect(rulings).toEqual({ prs: new Set([2]), errors: ['exit rulings malformed lines: 1'] });
});

it.each([
  ['review.loop.exit.pr1', 1],
  ['review.loop.exit.pr7279.final', 7279],
  ['review.loop.exit.pr9007199254740991', Number.MAX_SAFE_INTEGER],
])('accepts exact exit-ruling keys with positive safe PR numbers (%s)', async (key, number) => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  expect(readExitRulingPrs({ path: 'fixture.jsonl', readFile: () => JSON.stringify({ key }) }))
    .toEqual({ prs: new Set([number]), errors: [] });
});

it.each([
  'other.pr1', 'review.loop.exit.pr1garbage', 'review.loop.exit.pr1.scope',
  'review.loop.exit.pr1.finalgarbage', 'review.loop.exit.pr1.final.extra',
  'prefix.review.loop.exit.pr1', 'review.loop.exit.pr1\nother',
  'review.loop.exit.pr1\n', 'review.loop.exit.pr1.final\r',
])('ignores valid string keys outside the exact observed exit-ruling forms (%s)', async key => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  expect(readExitRulingPrs({ path: 'fixture.jsonl', readFile: () => JSON.stringify({ ruling: { key } }) }))
    .toEqual({ prs: new Set(), errors: [] });
});

it.each(['0', '9007199254740992', '9'.repeat(400)])(
  'rejects and reports exit-ruling PR numbers outside the positive safe range (%s)', async number => {
    const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
    expect(readExitRulingPrs({ path: 'fixture.jsonl', readFile: () => JSON.stringify({ key: `review.loop.exit.pr${number}` }) }))
      .toEqual({ prs: new Set(), errors: ['exit rulings malformed lines: 1'] });
  });

it.each([
  '{broken', 'null', '{}',
  JSON.stringify({ judgeSweepStall: { exitRulingsPath: null } }),
  JSON.stringify({ judgeSweepStall: { exitRulingsPath: 42 } }),
  JSON.stringify({ judgeSweepStall: { exitRulingsPath: {} } }),
  JSON.stringify({ judgeSweepStall: { exitRulingsPath: '' } }),
  JSON.stringify({ judgeSweepStall: { exitRulingsPath: ' ' } }),
])('reports invalid exit-ruling settings without reading a fallback history (%s)', async settings => {
  const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
  const readFile = vi.fn(() => settings);
  expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(), errors: ['exit rulings settings invalid'] });
  expect(readFile).toHaveBeenCalledTimes(1);
  expect(readFile.mock.calls[0][0]).toBeInstanceOf(URL);
});

it.each(['EACCES', 'EIO', undefined])(
  'reports unreadable exit-ruling settings without reading a fallback history (%s)', async code => {
    const { readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs');
    const readFile = vi.fn(() => { throw Object.assign(Error('unreadable settings'), { code }); });
    expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(), errors: ['exit rulings settings unreadable'] });
    expect(readFile).toHaveBeenCalledTimes(1);
  });

it.each(['ruling', 'cap-1', 'cap', 'null'])('reads must-detail PRs placed last before other detail or comment calls (%s)', kind => {
  const listing = Array.from({ length: kind === 'null' ? 120 : 130 }, (_, i) => pr({ number: i + 1 }));
  const f = selectiveReader({ listing,
    rows: kind === 'null' ? [] : listing.flatMap(p => rounds(p.number,
      p.number === 130 ? (kind === 'ruling' ? 1 : kind === 'cap-1' ? 11 : 12) : 10)),
    ...(kind === 'null' ? { readLedgerRows: () => { throw Error('unreadable'); } } : {}),
    readExitRulings: () => ({ prs: new Set(kind === 'ruling' ? [130] : []), errors: [] }),
  });
  const facts = f.read();
  expect(facts.prs.map(p => p.number)).toEqual(listing.map(p => p.number));
  expect(facts.prs.at(-1).detail).toBe('read');
  expect(f.gh.mock.calls[1][0].slice(0, 3)).toEqual(['pr', 'view', kind === 'null' ? '1' : '130']);
  expect(f.gh).toHaveBeenCalledTimes(128);
  if (kind === 'null') expect(f.gh.mock.calls.slice(1, 121).every(([a]) => a[1] === 'view')).toBe(true);
});

it('reads all mandatory details before a mandatory PR consumes the comment budget', () => {
  const readComments = vi.fn(({ exec }) => {
    exec('gh', ['api', 'comments']);
    return [];
  });
  const f = selectiveReader({ listing: [pr(), pr({ number: 2 })],
    readExitRulings: () => ({ prs: new Set([1, 2]), errors: [] }), readComments });
  expect(f.read().prs.every(p => p.detail === 'read')).toBe(true);
  expect(f.gh.mock.calls.slice(1, 3).map(([a]) => a.slice(0, 3)))
    .toEqual([['pr', 'view', '1'], ['pr', 'view', '2']]);
});

it('skipped detail never counts as clear even with accepted labels and active CI or a fixer', () => {
  const f = selectiveReader({ listing: [pr({ labels: [{ name: 'review:accepted' }],
    statusCheckRollup: [{ status: 'IN_PROGRESS' }] })], readJobs: () => [{ repo, pr: 1, kind: 'fix-run' }] });
  const facts = f.read();
  expect(facts.prs[0]).toMatchObject({ detail: 'skipped', inCi: null, latestVerdict: null });
  expect(buildJudgeSweepBundle(facts).prs[0]).toMatchObject({ needsJudgment: true, reason: expect.stringContaining('evidence-unavailable') });
  expect(f.gh).toHaveBeenCalledTimes(2);
});

it.each(['504', 'invalid JSON', 'head mismatch', 'missing head'])('isolates per-PR detail failure (%s) and never caches or clears it', kind => {
  const cache = { get: vi.fn(), set: vi.fn() }, shape = vi.fn();
  const f = selectiveReader({ listing: [pr({ labels: [{ name: 'review:human' }] }), pr({ number: 2 })],
    rows: [1, 2].flatMap(n => rounds(n, 10)), cache, shape,
    detail: p => {
      if (p.number === 2) return p;
      if (kind === '504') throw Error('HTTP 504');
      if (kind === 'invalid JSON') return undefined;
      return { ...p, headRefOid: kind === 'missing head' ? undefined : 'c'.repeat(40) };
    } });
  const facts = f.read();
  expect(facts.prs[0]).toMatchObject({ detail: 'error', inCi: null, humanRequired: null });
  expect(facts.prs[0].evidenceErrors.join(' ')).toMatch(/detail/);
  expect(buildJudgeSweepBundle(facts).prs[0].needsJudgment).toBe(true);
  expect(facts.prs[1].evidenceErrors).toEqual([]);
  expect(facts.prs[1].detail).toBe('read');
  expect(cache.set).not.toHaveBeenCalled();
  expect(shape).not.toHaveBeenCalled();
  expect(f.gh.mock.calls.filter(([a]) => a[0] === 'api')).toHaveLength(2);
});

it('a round-limit label with unreadable ledger still reads detail', () => {
  const f = selectiveReader({ listing: [pr({ labels: [{ name: 'status:at-round-limit' }] })],
    readLedgerRows: () => { throw Error('unreadable'); } });
  expect(f.read().prs[0].detail).toBe('read');
  expect(f.gh.mock.calls.filter(([a]) => a[1] === 'view')).toHaveLength(1);
});

it('does not count the current head or another PR or repo as previous rounds', () => {
  const f = selectiveReader({ rows: [...rounds(1, 10).map(r => ({ ...r, headSha: head })),
    ...rounds(2, 12), ...rounds(1, 12).map(r => ({ ...r, repo: 'other/repo' }))] });
  expect(f.read().prs[0]).toMatchObject({ round: 1, detail: 'skipped' });
  expect(f.gh).toHaveBeenCalledTimes(2);
});


it.each([
  ['body', undefined], ['body', null], ['createdAt', 'invalid'],
  ['statusCheckRollup', undefined], ['statusCheckRollup', null], ['commits', undefined],
])('fails closed on incomplete detail %s=%s while still reading comments', (field, value) => {
  const f = selectiveReader({ rows: rounds(1, 10), detail: p => ({ ...p, [field]: value }) });
  const facts = f.read();
  expect(facts.prs[0]).toMatchObject({ detail: 'error', inCi: null });
  expect(buildJudgeSweepBundle(facts).prs[0].needsJudgment).toBe(true);
  expect(f.gh.mock.calls.filter(([args]) => args[0] === 'api')).toHaveLength(1);
});


it.each([
  { oid: 'b'.repeat(40), committedDate: at },
  { committedDate: at },
])('withholds head age when the last commit does not identify the listed head (%j)', lastCommit => {
  const facts = read({ gh: () => JSON.stringify([pr({ commits: [{ oid: head, committedDate: at }, lastCommit] })]) });
  expect(facts.minutesSinceHeadChange).toBeNull();
  expect(facts.evidenceErrors).toContain('last commit does not identify the listed head');
  expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0].needsJudgment).toBe(true);
});

it.each([[{}], [{ name: 'test', status: 'COMPLETED' }], [null],
  [{ name: 'test', status: 'IN_PROGRESS' }, {}]].map(rollup => [rollup]))('withholds CI state on unreadable checks (%j)', statusCheckRollup => {
  const facts = read({ gh: () => JSON.stringify([pr({ statusCheckRollup })]) });
  expect(facts.inCi).toBeNull();
  expect(facts.evidenceErrors).toContain('status check evidence unreadable');
  expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0].needsJudgment).toBe(true);
});

it.each([
  [1, false], [2, false], [3, true], [5, true],
].flatMap(([round, failDetail]) => [false, true].map(ruled => [round, failDetail, ruled])))('verifies comments and alerts for overdue suspended runs at cap 5 round %i (detail fails=%s, ruled=%s)', (round, failDetail, ruled) => {
  const dir = mkdtempSync(join(tmpdir(), 'referral-alert-independent-'));
  try {
    const record = { ...referralRecord(), repo: JUDGE_SWEEP_REPO }, publishAlert = vi.fn();
    if (ruled) record.rulings = [{ id: 'ruling-independent', key: record.referrals[0].key,
      reviewerId: record.reviewer.id, lens: record.reviewer.lens, result: 'block', rationale: 'repair it', evidence: ['diff'] }];
    const readComments = vi.fn(() => [comment(renderReferralRecord(record))]);
    const findSuspendedRuns = vi.fn(() => [{ id: 'review-pr-independent', ageMs: 7200000,
      findings: [{ key: record.referrals[0].key, summary: 'guard' }] }]);
    const gh = vi.fn(args => {
      if (args[1] === 'view') throw Error('detail unavailable');
      // The listing intentionally has no body or creation time.
      const { body, createdAt, ...listing } = pr();
      return JSON.stringify([listing]);
    });
    const facts = createJudgeSweepFactsReader(options({ gh,
      readLedgerRows: () => rounds(1, round).map(row => ({ ...row, repo: JUDGE_SWEEP_REPO })), readComments,
      findSuspendedRuns, publishAlert, alertClaimsDir: dir, log: () => {},
      env: { WE_REFERRAL_JUDGE_WINDOW_MIN: '60' } }))({ repo: JUDGE_SWEEP_REPO }).prs[0];
    expect(facts).toMatchObject({ round, cap: 5, detail: failDetail ? 'error' : 'skipped',
      openReferrals: [{ key: record.referrals[0].key, ruled, superseded: false }],
      suspendedReferralRun: { runId: 'review-pr-independent' } });
    expect(readComments).toHaveBeenCalledTimes(1);
    expect(findSuspendedRuns).toHaveBeenCalledTimes(1);
    expect(publishAlert).toHaveBeenCalledTimes(ruled ? 0 : 1);
    expect(gh).toHaveBeenCalledTimes(failDetail ? 2 : 1);
    expect(buildJudgeSweepBundle({ prs: [facts] }).prs[0].needsJudgment).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each([['CONFLICTING', 'CONFLICTING'], ['MERGEABLE', 'MERGEABLE']])(
  'reads the PR merge state into the facts (%s)', (mergeable, expected) => {
    const gh = vi.fn(() => JSON.stringify([pr({ mergeable, isDraft: false })]));
    const reader = createJudgeSweepFactsReader(options({ gh }));
    const row = reader({ repo }).prs[0];
    expect(row.mergeable).toBe(expected);
    expect(row.evidenceErrors).not.toContain('merge state unavailable; inspect PR mergeability');
    expect(buildJudgeSweepBundle({ prs: [row] }).prs[0]).toMatchObject({ needsJudgment: false,
      nextOwner: mergeable === 'CONFLICTING' ? 'fixer' : 'nobody' });
    expect(gh.mock.calls[0][0].at(-1)).toContain('mergeable');
  });
it.each([[undefined], [null], ['UNKNOWN']])('an unknown or missing merge state is not a judgment issue (%s)', mergeable => {
  const row = read({ gh: () => JSON.stringify([pr({ mergeable, isDraft: false })]) });
  expect(row.mergeable).toBeNull();
  expect(row.evidenceErrors).toEqual([]);
  expect(buildJudgeSweepBundle({ prs: [row] }).prs[0]).toMatchObject({ needsJudgment: false, nextOwner: 'operator' });
  expect(buildJudgeSweepBundle({ prs: [{ ...row, labels: ['review:human'],
    latestVerdict: { accepted: true }, redTeam: { state: 'clear' }, openReferrals: [], openSendBacks: [] }] }).prs[0])
    .toMatchObject({ needsJudgment: true, reason: 'clean-and-owed-approval' });
});
it.each([[7], ['BOGUS'], ['unknown'], [''], [false], [{}], [[]]])('requires judgment for an invalid merge state (%s)', mergeable => {
  const row = hardenedRead({ gh: () => JSON.stringify([pr({ mergeable, isDraft: false })]) }).prs[0];
  expect(row.mergeable).toBeNull();
  expect(row.conflictOwnershipError).toBe('Inspect PR mergeability and rerun; merge state is unknown or unreadable.');
  expect(row.evidenceErrors).toEqual(['merge state unavailable; inspect PR mergeability']);
  expect(buildJudgeSweepBundle({ prs: [row] }).prs[0]).toMatchObject({
    needsJudgment: true, nextOwner: 'judge', reason: 'evidence-unavailable: inspect PR evidence and rerun',
  });
});


// All observations and settings IO are private ports; no host files or commands are used.
const hardenedOptions = extra => options({ env: {}, log: () => {},
  readFile: () => '{}', readStallThresholds: () => ({}),
  cardReadable: () => false, shape: () => ({ humanRequired: false }), ...extra });
const hardenedRead = extra => createJudgeSweepFactsReader(hardenedOptions(extra))({ repo });
const ioOwnershipCases = [false, true].flatMap(fresh => ['UNKNOWN', null].flatMap(mergeable =>
  ['fixer', 'drain', 'review', 'red-team'].map(nextOwner => ({ fresh, mergeable, nextOwner }))));
it.each(ioOwnershipCases)(
  'unknown mergeability preserves IO owner $nextOwner (fresh=$fresh, mergeable=$mergeable)',
  ({ fresh, mergeable, nextOwner }) => {
    const labels = { fixer: [], drain: ['ready-to-merge'], review: ['review:pending'], 'red-team': ['red-team:pending'] }[nextOwner];
    const local = hardenedRead({ gh: () => JSON.stringify([pr({ mergeable, isDraft: false,
      labels: labels.map(name => ({ name })) })]),
      readJobs: () => nextOwner === 'fixer' ? [{ repo, pr: 1, kind: 'fix-run' }] : [] });
    // An old fix loop used to widen pending-review judgment even though review still owns the PR.
    local.prs[0].minutesSinceFixLoop = 90;
    const result = fresh ? hardenedRead({ checkoutState: () => ({ behind: 1 }), readFresh: () => local }) : local;
    expect(buildJudgeSweepBundle(result).prs[0]).toMatchObject({ nextOwner, needsJudgment: false });
  });

it.each([false, true])('validates unknown merge state on current/fresh paths (fresh=%s)', fresh => {
  for (const mergeable of [undefined, null, 'UNKNOWN', 'BOGUS']) {
    const local = hardenedRead({ gh: () => JSON.stringify([pr({ mergeable, isDraft: false })]) });
    const result = fresh ? hardenedRead({ checkoutState: () => ({ behind: 1 }),
      readFresh: () => ({ ...local, prs: local.prs.map(({ conflictOwnershipError, ...row }) => row) }) }) : local;
    expect(buildJudgeSweepBundle(result).prs[0]).toMatchObject(mergeable === 'BOGUS'
      ? { nextOwner: 'judge', needsJudgment: true, reason: 'evidence-unavailable: inspect PR evidence and rerun' }
      : { nextOwner: 'operator', nextStep: expect.stringMatching(/mergeability.*rerun/) });
  }
});
it.each([false, true])('custom environment hold label replaces the default on current/fresh paths (fresh=%s)', fresh => {
  for (const [label, nextOwner] of [['custom:fix', 'nobody'], ['hold:fix', 'fixer']]) {
    const env = { WE_FIX_HOLD_LABEL: 'custom:fix', WE_POLICY_CASCADE_LOG: '1' };
    const log = vi.fn();
    const local = hardenedRead({ env, log, gh: () => JSON.stringify([pr({ labels: [{ name: label }],
      mergeable: 'CONFLICTING', isDraft: false })]) });
    const result = fresh ? hardenedRead({ env, log, checkoutState: () => ({ behind: 1 }), readFresh: () => local }) : local;
    expect(buildJudgeSweepBundle(result).prs[0]).toMatchObject({ nextOwner });
    expect(log.mock.calls.flat().join(' ')).toMatch(/custom:fix.*env/);
  }
});
it.each(['', '   ', 'bad\nlabel', 42])('invalid explicit hold environment refuses automatic conflict ownership (%j)', value => {
  const result = hardenedRead({ env: { WE_FIX_HOLD_LABEL: value },
    gh: () => JSON.stringify([pr({ mergeable: 'CONFLICTING', isDraft: false })]) });
  expect(buildJudgeSweepBundle(result).prs[0]).toMatchObject({ nextOwner: 'operator',
    nextStep: expect.stringMatching(/hold label.*rerun/) });
});
it('unreadable hold settings refuse automatic conflict ownership', () => {
  const result = hardenedRead({ readFile: () => { throw new Error('unreadable'); },
    gh: () => JSON.stringify([pr({ mergeable: 'CONFLICTING', isDraft: false })]) });
  expect(buildJudgeSweepBundle(result).prs[0].nextOwner).toBe('operator');
});
it('head-changed detail refuses conflict routing without dispatch', () => {
  const gh = vi.fn(args => JSON.stringify(args[1] === 'list'
    ? [pr({ mergeable: 'CONFLICTING', isDraft: false })] : pr({ headRefOid: 'f'.repeat(40) })));
  const row = buildJudgeSweepBundle(hardenedRead({ gh })).prs[0];
  expect(row).toMatchObject({ nextOwner: 'judge', needsJudgment: true });
  expect(row.evidenceErrors.join(' ')).toMatch(/head changed/);
  expect(gh.mock.calls.every(([args]) => args[0] === 'pr' && ['list', 'view'].includes(args[1]))).toBe(true);
});

// Audit regressions: every settings/observation source is injected.
it.each(['platform', 'tool'])('rejects an object-shaped scalar hold at the %s layer', layer => {
  const dir = mkdtempSync(join(tmpdir(), 'hold-scalar-'));
  try {
    const platformPath = join(dir, 'platform.json');
    const env = { WE_PLATFORM_PREFERENCES_FILE: platformPath };
    const readFile = path => JSON.stringify(String(path) === platformPath
      ? (layer === 'platform' ? { fixHoldLabel: { nested: 'custom:fix' } } : {})
      : (layer === 'tool' ? { fix: { holdLabel: { nested: 'custom:fix' } } } : {}));
    const resolved = resolveFixHoldLabel({ env, readFile, log: () => {} });
    expect(resolved.error).toMatch(/hold label.*rerun/);
    expect(typeof resolved.value).toBe('string');
    const row = buildJudgeSweepBundle(hardenedRead({ env, readFile,
      gh: () => JSON.stringify([pr({ mergeable: 'CONFLICTING', isDraft: false,
        labels: [{ name: 'hold:fix' }] })]) })).prs[0];
    expect(row.nextOwner).toBe('operator');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('preserves fresh-origin effective hold settings despite different stale-checkout settings', () => {
  const local = hardenedRead({ env: { WE_FIX_HOLD_LABEL: 'custom:fix' },
    gh: () => JSON.stringify([pr({ mergeable: 'CONFLICTING', isDraft: false,
      labels: [{ name: 'custom:fix' }] })]) });
  const result = hardenedRead({ checkoutState: () => ({ behind: 2 }), readFresh: () => local,
    readFile: () => { throw new Error('stale settings unreadable'); } });
  expect(result.prs[0]).toEqual(local.prs[0]);
  expect(buildJudgeSweepBundle(result).prs[0].nextOwner).toBe('nobody');
});

it('resolves hold and stall settings only through injected reads, including empty platform preferences', () => {
  const readFile = vi.fn(() => '{}');
  const before = settingsIO.reads.length;
  const resolved = resolveFixHoldLabel({ env: {}, readFile, log: () => {} });
  expect(resolved).toMatchObject({ value: 'hold:fix', error: null, sources: { '': 'standard' } });
  expect(resolveStallThresholds({ env: {}, readFile, log: () => {} })).toMatchObject({ unownedMinutes: 45 });
  expect(settingsIO.reads.slice(before)).toEqual([]);
  expect(readFile).toHaveBeenCalled();
});

it('the settings sentinel rejects an outside-home read even if the caller catches it', async () => {
  const { readFileSync } = await import('node:fs');
  const outside = join(tmpdir(), 'outside-settings-sentinel', '.claude', 'platform-preferences.json');
  expect(() => readFileSync(outside, 'utf8')).toThrow(/outside the private sentinel home/);
  expect(settingsIO.violations.splice(0)).toEqual([outside]);
});

it.each([
  ['unowned conflict', { mergeable: 'CONFLICTING', isDraft: false }, 'operator'],
  ['active fixer', { mergeable: 'CONFLICTING', isDraft: false, fixerRunning: true }, 'fixer'],
  ['merge admission', { mergeable: 'MERGEABLE', labels: ['ready-to-merge'] }, 'drain'],
  ['pending review', { mergeable: 'UNKNOWN', labels: ['review:pending'] }, 'review'],
])('fresh-origin rows without fixHoldLabel refuse only conflict fallback: %s', (_name, patch, nextOwner) => {
  const { fixHoldLabel, ...legacyPr } = { ...goodPr, ...patch };
  const result = hardenedRead({ checkoutState: () => ({ behind: 2 }),
    readFresh: () => ({ prs: [legacyPr] }),
    readFile: () => { throw new Error('stale settings must not be read'); } });
  expect(result.prs[0].conflictOwnershipError).toMatch(/hold label.*rerun/);
  expect(buildJudgeSweepBundle(result).prs[0].nextOwner).toBe(nextOwner);
});

it.each(['platform', 'tool'])('a %s hold override preserves the worker default hold', layer => {
  const dir = mkdtempSync(join(tmpdir(), 'hold-worker-'));
  try {
    const platformPath = join(dir, 'platform.json');
    const env = { WE_PLATFORM_PREFERENCES_FILE: platformPath };
    const readFile = path => JSON.stringify(String(path) === platformPath
      ? (layer === 'platform' ? { fixHoldLabel: 'custom:fix' } : {})
      : (layer === 'tool' ? { fix: { holdLabel: 'custom:fix' } } : {}));
    const result = hardenedRead({ env, readFile, gh: () => JSON.stringify([pr({
      mergeable: 'CONFLICTING', isDraft: false, labels: [{ name: 'hold:fix' }] })]) });
    expect(result.prs[0].fixHoldLabel).toBe('custom:fix');
    expect(buildJudgeSweepBundle(result).prs[0].nextOwner).toBe('nobody');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each([7, 'BOGUS', false, {}, []])('malformed merge evidence requires judgment and never counts as noAction (%j)', mergeable => {
  const result = hardenedRead({ gh: () => JSON.stringify([pr({ mergeable, isDraft: false })]) });
  const bundle = buildJudgeSweepBundle(result);
  expect(bundle.prs[0].evidenceErrors).toContain('merge state unavailable; inspect PR mergeability');
  expect(bundle.prs[0]).toMatchObject({ needsJudgment: true, nextOwner: 'judge',
    reason: 'evidence-unavailable: inspect PR evidence and rerun' });
  expect(bundle.counts).toEqual({ needsJudgment: 1, noAction: 0 });
});


it('shared IO fixtures exercise the production remote card verifier without additional reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'judge-card-verifier-'));
  const original = referralCards.referralCardReadable;
  const verifier = vi.spyOn(referralCards, 'referralCardReadable')
    .mockImplementation((ref, _root, ports) => original(ref, dir, ports));
  try {
    const record = referralRecord();
    record.rulings = [{ id: 'ruling-1', key: record.referrals[0].key, reviewerId: record.reviewer.id,
      lens: record.reviewer.lens, result: 'card', rationale: 'filed', evidence: ['diff'],
      card: 'we:backlog/123-fixture.md@pr55' }];
    const gh = vi.fn(() => JSON.stringify([pr()]));
    const facts = read({ gh, readStallThresholds: () => ({}),
      readComments: () => [comment(renderReferralRecord(record))] });
    expect(verifier).toHaveBeenCalledWith(record.rulings[0].card, expect.any(String),
      expect.objectContaining({ readOnPr: expect.any(Function) }));
    expect(gh).toHaveBeenCalledTimes(2);
    expect(exec).not.toHaveBeenCalled();
    expect(runGhSync).not.toHaveBeenCalled();
    expect(facts.openReferrals).toEqual([{ key: record.referrals[0].key, ruled: true, superseded: false }]);
  } finally {
    verifier.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});
