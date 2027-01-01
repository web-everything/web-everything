/**
 * Card xs1hdl7 — the merge-queue freshness hook, exercised through the REAL drain CLI with hermetic git/gh shims
 * (the #4389 isolation harness). Proves the merge-site wiring, not just the pure rule: a stale-pass PR is never
 * handed to `gh pr merge`, a fresh one merges unchanged, and with the hook off both merge (today).
 */
import { gqlAccount } from '../lib/__tests__/helpers/our-account-facts.mjs';
import { daemonAppEnv } from './fixtures/daemon-app-env.mjs';
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openPrPageFixture } from './fixtures/open-pr-page-fixture.mjs';
import { completeCheckReadFixture } from './fixtures/complete-check-read-fixture.mjs';
import { completeCommentReadFixture } from './fixtures/complete-comment-read-fixture.mjs';
import { fixtureOid, pinnedPrDiffFixture } from './fixtures/pinned-pr-diff-fixture.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'merge-ai-prs.mjs');
const TIMEOUT_SCALE = 3; // Allow extra time for CLI subprocesses on loaded shards.
const NOW = Date.now();
const iso = (minAgo) => new Date(NOW - minAgo * 60_000).toISOString();

const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs');
const openPrPageFixture = ${openPrPageFixture};
const a = process.argv.slice(2);
const F = process.env.MQ_FIXTURE;
const prs = JSON.parse(fs.readFileSync(F, 'utf8'));
const landed = n => fs.existsSync(F + '.merged-' + n);
const out = x => { fs.writeSync(1, typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
if (a[0] === 'api' && a[1] === 'graphql' && a.some(v => v.includes('nodes(ids:'))) {
  fs.appendFileSync(F + '.account-reads', 'lookup\\n');
  if (process.env.MQ_ACCOUNT_READ === 'failed') process.exit(1);
  const author = process.env.MQ_ACCOUNT_READ === 'foreign'
    ? { __typename: 'User', databaseId: 1 } : { __typename: 'User', databaseId: 760299 };
  out({ data: { nodes: process.env.MQ_ACCOUNT_READ === 'incomplete' ? []
    : a.filter(v => v.startsWith('ids[]=')).map(v => ({ id: v.slice(6), author })) } });
}
if (a[0] === 'pr' && a[1] === 'edit') fs.appendFileSync(F + '.edits', JSON.stringify(a) + '\\n');
const completeCommentReadFixture = ${completeCommentReadFixture};
const comments = completeCommentReadFixture(prs, a);
if (comments !== undefined) {
  if (a[1] === 'graphql' && !(a.includes('owner=web-everything') && a.includes('name=web-everything'))) process.exit(1);
  out(comments);
}
const completeCheckReadFixture = ${completeCheckReadFixture};
const checkPages = completeCheckReadFixture(prs, a);
if (checkPages !== undefined) out(checkPages);
if (a[0] === 'repo' && a[1] === 'view') { process.stdout.write('main'); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') out(prs.filter(p => !landed(p.number)));
if (a[0] === 'api' && a[1] === 'graphql') {
  const query = a.find(v => v.startsWith('query=')) || '';
  if (query.includes('pullRequest(number:') && query.includes('commits(first:100')) {
    const p = prs.find(p => a.includes('number=' + p.number));
    if (!p || !a.includes('--paginate') || !a.includes('--slurp')) process.exit(1);
    out([{data:{repository:{pullRequest:{headRefOid:p.headRefOid,baseRefOid:p.baseRefOid,
      commits:{totalCount:p.commits.length,pageInfo:{hasNextPage:false,endCursor:null},
        nodes:p.commits.map(commit => ({commit:{...commit,authors:{nodes:commit.authors}}}))}}}}}]);
  }
  const page = openPrPageFixture(prs.filter(p => !landed(p.number)), query);
  if (process.env.MQ_QUEUE_EVIDENCE === 'incomplete-listing') {
    for (const p of page.data.repository.pullRequests.nodes) delete p.commits.nodes[0].commit.statusCheckRollup.contexts.pageInfo;
  }
  out(page);
}
if (a[0] === 'pr' && a[1] === 'view') {
  const p = prs.find(p => String(p.number) === a[2]);
  if (!p) process.exit(1);
  if (process.env.MQ_PROOF_THROWS && a[a.indexOf('--json') + 1] === 'headRefOid,labels,mergeable') {
    fs.appendFileSync(F + '.proof-errors', a[2] + '\\n');
    process.stderr.write('approval proof unavailable'); process.exit(1);
  }
  // MQ_UNKNOWN_FIRST: GitHub is still recomputing mergeability — the FIRST fresh read (the one that carries
  // mergeStateStatus) of each PR answers UNKNOWN, every later read answers the fixture's real value.
  const fresh = (a[a.indexOf('--json') + 1] || '').includes('mergeStateStatus');
  const seen = F + '.fresh-reads-' + p.number;
  const n = fs.existsSync(seen) ? Number(fs.readFileSync(seen, 'utf8')) : 0;
  if (fresh) fs.writeFileSync(seen, String(n + 1));
  const unknown = process.env.MQ_UNKNOWN_FIRST && fresh && n === 0;
  // Revalidation reads metadata; complete authorship is fetched separately through GraphQL.
  const fields = (a[a.indexOf('--json') + 1] || '').split(',');
  const revalidation = fields.includes('state') && fields.includes('mergeStateStatus');
  out({ ...p, ...(revalidation && process.env.MQ_FRESH_BEHIND ? { mergeStateStatus: 'BEHIND' } : {}), ...(unknown ? { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' } : {}), state: landed(p.number) ? 'MERGED' : 'OPEN', mergedAt: landed(p.number) ? new Date().toISOString() : null });
}
if (a[0] === 'pr' && a[1] === 'merge') { fs.appendFileSync(F + '.attempts', a[2] + '\\n'); fs.writeFileSync(F + '.merged-' + a[2], ''); process.exit(0); }
if (a[0] === 'run' && a[1] === 'rerun') { fs.appendFileSync(F + '.reruns', a[2] + '\\n'); process.exit(0); }
if (a[0] === 'api') {
  const path = a.find(v => v.startsWith('repos/')) || a[1];
  fs.appendFileSync(F + '.api', path + '\\n');
  if (process.env.MQ_APPROVED_HEAD) {
    // Supply both live sources: the queue requires their union, not just the primary test check.
    if (/\\/rules\\/branches\\/main(?:\\?|$)/.test(path)) {
      if (process.env.MQ_QUEUE_EVIDENCE === 'unreadable-roster') process.exit(1);
      out([{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }] } }]);
    }
    if (/\\/branches\\/main$/.test(path)) out({ sha: 'tip', protected: true,
      protection: { required_status_checks: { contexts: ['smoke'] } } });
  }
  let m;
  if ((m = /commits\\/([0-9a-f]{40})\\/check-runs/.exec(path))) {
    const p = prs.find(p => p.headRefOid === m[1]);
    out([{ check_runs: [{ id: 7, name: 'test', head_sha: m[1], status: 'completed', conclusion: 'success',
      started_at: p.passAt, completed_at: p.passAt, details_url: 'https://github.com/o/r/actions/runs/99' + p.number + '/job/1' }] }]);
  }
  if (/\\/branches\\/main$/.test(path)) out({ sha: 'tip' });
  if ((m = /compare\\/([0-9a-f]{40})\\.\\.\\.tip$/.exec(path))) out({ base: 'base-' + m[1], ahead: 3, files: ['backlog/elsewhere.md'], n: 1 });
  if ((m = /pulls\\/(\\d+)\\/files/.exec(path))) out([[{ filename: 'backlog/leaf-' + m[1] + '.md' }]]);
}
process.exit(0);
`;
const fakeGit = `#!/usr/bin/env node
const fs = require('node:fs');
let a = process.argv.slice(2);
while (a[0] === '-c') a = a.slice(2);
if (a[0] === 'ls-remote') fs.appendFileSync(process.env.MQ_FIXTURE + '.refresh-pins', a.join(' ') + '\\n');
if (a[0] === 'fetch') fs.appendFileSync(process.env.MQ_FIXTURE + '.rebase-fetches', a.join(' ') + '\\n');
if (a[0] === 'merge-tree') fs.appendFileSync(process.env.MQ_FIXTURE + '.rebase-trees', a.join(' ') + '\\n');
if (a[0] === 'remote' && a[1] === 'get-url') {
  const sibling = { frontierui: 'frontier-ui/frontierui', 'plateau-app': 'plateauapp/plateau-app' }[require('node:path').basename(process.cwd())];
  process.stdout.write(sibling ? 'git@github.com:' + sibling + '.git\\n' : 'git@github.com:fixture/drain-mq.git\\n');
}
const db = JSON.parse(fs.readFileSync(process.env.MQ_FIXTURE, 'utf8'));
const diffPrs = Array.isArray(db) ? db : Object.values(db.repos).flat();
${pinnedPrDiffFixture}
process.exit(0);
`;

function runCli({ capabilityOff = false, hookOn, seedRefreshed = null, ages = [[3001, 5], [3002, 120]], mainFixPr = null, mergeStateStatus = 'CLEAN', approvedHeadPlan = null, tamperClearance = false, env: extraEnv = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'drain-mq-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    // (the main-fix record names the WE repo by key, so that run's clone must read as WE: the couple shim's `origin`)
    for (const [name, code] of [['gh', fakeGh], ['git', mainFixPr ? fakeGitCouple : fakeGit.replace('fixture/drain-mq.git', capabilityOff ? 'longshoreai/longshore.git' : 'web-everything/web-everything.git')
      .replace('-previous fixture line', tamperClearance ? '-it("removed case", () => {});' : '-previous fixture line')]]) writeFileSync(join(bin, name), code, { mode: 0o755 });
    const fixture = join(dir, 'prs.json');
    const head = number => approvedHeadPlan ? 'a'.repeat(40) : fixtureOid(`sha-${number}`);
    const comments = approvedHeadPlan ? [{ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: iso(60), body: `<!-- reviewed-sha: ${head()} -->\n<!-- cleared-human: operator -->` }] : [];
    const cwd = join(dir, 'local');
    mkdirSync(cwd);
    // Every clone read is synthetic and owned by this fixture, including origin validation.
    for (const name of ['frontierui', 'plateau-app']) mkdirSync(join(dir, name, '.git'), { recursive: true });
    // #3001: pass 5 min old (fresh). #3002: pass 120 min old (stale). Main moved only on a backlog card (non-code).
    writeFileSync(fixture, JSON.stringify(ages.map(([number, age]) => ({
      number, title: `leaf ${number}`, body: 'A real summary.', headRefName: `lane/leaf-${number}`,
      baseRefName: 'main', baseRefOid: 'b'.repeat(40), headRefOid: head(number), mergeable: 'MERGEABLE', mergeStateStatus,
      statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED' },
        ...(approvedHeadPlan && extraEnv.MQ_QUEUE_EVIDENCE !== 'missing-secondary'
          ? [{ name: 'smoke', conclusion: 'SUCCESS', status: 'COMPLETED' }] : [])],
      labels: [{ name: 'ready-to-merge' }, ...(approvedHeadPlan || tamperClearance ? [{ name: 'review:accepted' }] : [])],
      comments: tamperClearance ? [{ id: `IC_clear_${number}`, author: { login: 'chalbert' }, createdAt: iso(60),
        body: `<!-- reviewed-sha: ${head(number)} -->\n<!-- cleared-human: chalbert -->` }] : comments, passAt: iso(age),
      commits: [{ oid: head(number), authors: [{ name: 'Claude', email: 'noreply@anthropic.com' }] }],
      files: [{ path: tamperClearance ? 'scripts/__tests__/leaf.test.mjs' : approvedHeadPlan ? '.github/workflows/test.yml' : `backlog/leaf-${number}.md`,
        additions: tamperClearance ? 0 : 1, deletions: tamperClearance ? 1 : 0, changeType: tamperClearance ? 'MODIFIED' : 'ADDED' }],
    }))));
    const settings = join(dir, 'merge-queue.json');
    writeFileSync(settings, JSON.stringify({
      mergeQueue: { enabled: hookOn, batchSize: 1 },
      mergeFreshness: { enabled: hookOn, maxAgeMinutes: 30, allowDisjointMainMoves: true },
    }));
    const coord = join(dir, 'coord');
    const statePath = join(coord, 'merge-queue-refreshed.json');
    if (seedRefreshed) { mkdirSync(coord, { recursive: true }); writeFileSync(statePath, JSON.stringify(seedRefreshed)); }
    // A published main-red-priority record in the shape planPriority really writes (`repo` is the constellation KEY,
    // `prs` every fix PR): PR `mainFixPr` owns the fix and must land first.
    const mainFixFile = join(dir, 'main-red-priority.json');
    if (mainFixPr) writeFileSync(mainFixFile, JSON.stringify({ repo: 'we', pr: mainFixPr, prs: [mainFixPr], firstRedSha: 'red', reason: 'owns the red-main fix', setAt: NOW, expiresAt: NOW + 3_600_000 }));
    const preload = 'data:text/javascript,' + encodeURIComponent("import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; os.homedir = () => process.env.MQ_HOME; syncBuiltinESMExports();");
    const appEnv = daemonAppEnv(dir);
    if (capabilityOff) appEnv.WE_GITHUB_APP_INSTALLATIONS = JSON.stringify({
      ...JSON.parse(appEnv.WE_GITHUB_APP_INSTALLATIONS), longshoreai: appEnv.WE_GITHUB_APP_INSTALLATION_ID,
    });
    const r = spawnSync(process.execPath, ['--import', preload, script, approvedHeadPlan?.repo ? `--repos=${approvedHeadPlan.repo}` : '--this-repo', '--label=ready-to-merge',
      '--no-reconcile-labels', '--no-drain-lease', '--no-red-main-freeze', ...(approvedHeadPlan ? ['--dry-run'] : ['--json'])], {
      cwd, encoding: 'utf8', timeout: 30_000 * TIMEOUT_SCALE,
      env: { ...process.env, ...appEnv, WE_MERGE_QUEUE_SKIP_REBASE_APPROVED_HUMAN_SURFACE: 'off', PATH: `${bin}:${process.env.PATH}`, WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'off', MQ_FIXTURE: fixture, MQ_HOME: dir,
        // hook OFF = no settings file at all: the built-in default (a test run never reads the live file)
        ...(hookOn ? { WE_MERGE_QUEUE_SETTINGS_FILE: settings } : {}), ...(mainFixPr ? { WE_MERGE_QUEUE_MAIN_FIX_FILE: mainFixFile } : {}),
        WE_COORDINATION_ROOT: coord,
        // Exercise real retries without spending the production 20-second wait per UNKNOWN read.
        WE_DRAIN_MERGEABLE_UNKNOWN_REPOLL_SEC: '0',
        // Isolate the approval hold from the separate manifest-free conflict-only bypass, including on proof failure.
        ...(approvedHeadPlan ? { MQ_APPROVED_HEAD: '1', WE_MERGE_QUEUE_SKIP_REBASE_APPROVED_HUMAN_SURFACE: 'on',
          WE_DRAIN_REBASE_BEFORE_ENQUEUE: 'always', WE_DRAIN_MERGE_STRATEGY: approvedHeadPlan.strategy } : {}), ...extraEnv },
    });
    expect(r.error, r.stderr).toBeUndefined();
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('review acceptance verification unreadable');
    const result = approvedHeadPlan ? null : JSON.parse(r.stdout.trim().split('\n').at(-1));
    const read = (s) => (existsSync(fixture + s) ? readFileSync(fixture + s, 'utf8').trim().split('\n').filter(Boolean) : []);
    const refreshed = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : null;
    return { result, stderr: r.stderr, attempts: read('.attempts').map(Number), api: read('.api'), refreshed,
      edits: read('.edits').map(line => JSON.parse(line)), accountReads: read('.account-reads'),
      proofErrors: read('.proof-errors'), refreshPins: read('.refresh-pins'), rebaseFetches: read('.rebase-fetches'), rebaseTrees: read('.rebase-trees') };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('card xs1hdl7 — merge-queue hook wired at the drain merge site', () => {
  it.each(['failed', 'incomplete'])('preserves accepted clearance when the drain account lookup is %s', (mode) => {
    const result = runCli({ hookOn: false, ages: [[3001, 5]], tamperClearance: true, env: { MQ_ACCOUNT_READ: mode } });
    expect(result.accountReads.length).toBeGreaterThan(0);
    expect(result.attempts).toEqual([]);
    expect(result.edits.flatMap(args => args.flatMap((arg, i) => arg === '--remove-label' ? [args[i + 1]] : [])))
      .not.toContain('review:accepted');
  }, 120_000);

  it('honors a readable current-head clearance in the drain', () => {
    const result = runCli({ hookOn: false, ages: [[3001, 5]], tamperClearance: true, env: { MQ_ACCOUNT_READ: 'readable' } });
    expect(result.accountReads.length).toBeGreaterThan(0);
    expect(result.attempts).toEqual([3001]);
  }, 120_000);

  it('refuses a foreign account using the operator login in the drain', () => {
    const result = runCli({ hookOn: false, ages: [[3001, 5]], tamperClearance: true, env: { MQ_ACCOUNT_READ: 'foreign' } });
    expect(result.accountReads.length).toBeGreaterThan(0);
    expect(result.attempts).toEqual([]);
    expect(result.edits.flatMap(args => args.flatMap((arg, i) => arg === '--remove-label' ? [args[i + 1]] : [])))
      .toContain('review:accepted');
  }, 120_000);

  it.each([
    ['queue', 'github-merge-queue', null, true],
    ['direct', 'drain-direct', null, false],
    ['sibling repo', 'github-merge-queue', 'frontier-ui/frontierui', false],
  ])('%s: a BEHIND approved human head is held only when the queue owns freshness', (_mode, strategy, repo, held) => {
    const { stderr, api } = runCli({ hookOn: false, ages: [[3001, 5]], mergeStateStatus: 'BEHIND', approvedHeadPlan: { strategy, repo } });
    expect(stderr).not.toContain('approved-head proof unreadable');
    expect(stderr.includes('approved human-surface head retained; merge queue owns freshness')).toBe(held);
    expect(stderr.includes('would rebase-drop manifest')).toBe(!held);
    if (held) {
      expect(stderr).toContain('all required checks green (smoke, test)');
      expect(api.some(path => path.includes('/rules/branches/main'))).toBe(true);
      expect(api.some(path => path.endsWith('/branches/main'))).toBe(true);
      expect(stderr).toMatch(/would ENQUEUE .*#3001/);
    }
  }, 30_000 * TIMEOUT_SCALE);
  it.each(['unreadable-roster', 'incomplete-listing', 'missing-secondary'])(
    'a BEHIND approved human head is not enqueued with %s evidence', evidence => {
      const out = runCli({ hookOn: false, ages: [[3001, 5]], mergeStateStatus: 'BEHIND',
        approvedHeadPlan: { strategy: 'github-merge-queue' }, env: { MQ_QUEUE_EVIDENCE: evidence } });
      expect(out.stderr).toContain('would ENQUEUE (none)');
      expect(out.stderr).not.toMatch(/would ENQUEUE .*#3001/);
      expect(out.attempts).toEqual([]);
    }, 30_000 * TIMEOUT_SCALE);
  const throwingProof = { WE_MERGE_QUEUE_SKIP_REBASE_APPROVED_HUMAN_SURFACE: 'on', MQ_PROOF_THROWS: '1' };
  it('an unreadable queue approval proof still reaches legacy rebase-drop', () => {
    const out = runCli({ hookOn: false, ages: [[3001, 5]], mergeStateStatus: 'BEHIND',
      approvedHeadPlan: { strategy: 'github-merge-queue' }, env: throwingProof });
    expect(out.proofErrors).toContain('3001');
    expect(out.stderr).toContain('approved-head proof unreadable');
    expect(out.stderr).toContain('would rebase-drop manifest');
    expect(out.stderr).not.toContain('approved human-surface head retained; merge queue owns freshness');
  }, 30_000 * TIMEOUT_SCALE);
  it('direct mode bypasses approval proof and still calls the legacy stale refresh', () => {
    const out = runCli({ hookOn: true, ages: [[3002, 120]], env: throwingProof });
    expect(out.proofErrors).toEqual([]);
    expect(out.refreshPins.some(line => line.includes('lane/leaf-3002'))).toBe(true);
    expect(JSON.stringify(out.result)).toContain('head-moved');
    expect(JSON.stringify(out.result)).not.toContain('approval-proof-unreadable');
  }, 30_000 * TIMEOUT_SCALE);
  it('direct mode bypasses approval proof and still attempts legacy rebase-drop', () => {
    const out = runCli({ hookOn: false, ages: [[3001, 5]], mergeStateStatus: 'BEHIND', env: throwingProof });
    expect(out.proofErrors).toEqual([]);
    expect(out.rebaseFetches.some(line => line.includes('lane/leaf-3001'))).toBe(true);
    expect(out.rebaseTrees.some(line => line.includes('origin/lane/leaf-3001'))).toBe(true);
    expect(JSON.stringify(out.result)).not.toContain('approved-head proof unreadable');
  }, 30_000 * TIMEOUT_SCALE);
  it('direct mode bypasses approval proof and preserves legacy revalidation', () => {
    const out = runCli({ hookOn: false, ages: [[3001, 5]], env: { ...throwingProof, MQ_FRESH_BEHIND: '1' } });
    expect(out.proofErrors).toEqual([]);
    expect(out.result.revalidationAborted?.[0]?.reason).toContain('merge state BEHIND');
    expect(out.attempts).toEqual([]);
  }, 30_000 * TIMEOUT_SCALE);
  it('hook ON: the fresh PR merges, the stale-pass PR never reaches gh pr merge and is refreshed instead', () => {
    const { result, stderr, attempts, api } = runCli({ hookOn: true });
    expect(attempts).toEqual([3001]);
    expect(result.merged.map((p) => p.num)).toEqual([3001]);
    expect(stderr).toMatch(/merge-queue: refresh \(pass-too-old\)/);
    expect(api.some((p) => p.includes(`commits/${fixtureOid('sha-3002')}/check-runs`))).toBe(true);
  }, 30_000 * TIMEOUT_SCALE);

  it('a refresh that did not go through is NOT recorded, so the next pass retries it', () => {
    // The shim `git ls-remote` prints no tip, so the head pin refuses the refresh (unreadable tip ≠ judged head).
    const { stderr, refreshed } = runCli({ hookOn: true });
    expect(stderr).toMatch(/merge-queue: refresh \(pass-too-old\) → \S+ failed/);
    expect(refreshed).toBeNull();
  }, 30_000 * TIMEOUT_SCALE);

  // The record a refresh writes: the head AND the pass it was requested against (the fixture's check-run id is 7 and
  // its pass completed at `iso(120)`), plus when it was requested.
  const seedFor = (over = {}) => Object.fromEntries(['web-everything/web-everything#3002', 'cwd#3002'].map((k) => [k,
    { head: fixtureOid('sha-3002'), checkRunId: 7, completedAtMs: Date.parse(iso(120)), atMs: NOW, ...over }]));

  it('once per pass: a head refreshed against the pass still in force waits — no second refresh, no merge', () => {
    const { stderr, attempts } = runCli({ hookOn: true, seedRefreshed: seedFor() });
    expect(attempts).toEqual([3001]);
    expect(stderr).toMatch(/merge-queue: wait \(refresh-already-requested\)/);
  }, 30_000 * TIMEOUT_SCALE);

  it('a rerun that finished (a newer pass on the same head) does not strand the head: it is refreshed again', () => {
    // Review of #4619: the record used to be head-only, so the head stayed `wait` after its rerun finished.
    const { stderr, attempts } = runCli({ hookOn: true, seedRefreshed: seedFor({ checkRunId: 6, completedAtMs: Date.parse(iso(300)) }) });
    expect(attempts).toEqual([3001]);
    expect(stderr).not.toMatch(/refresh-already-requested/);
    expect(stderr).toMatch(/merge-queue: refresh \(pass-too-old\)/);
  }, 30_000 * TIMEOUT_SCALE);

  it('a legacy head-only record (key → head) does not park the head either', () => {
    const seed = Object.fromEntries(['web-everything/web-everything#3002', 'cwd#3002'].map((k) => [k, fixtureOid('sha-3002')]));
    const { stderr } = runCli({ hookOn: true, seedRefreshed: seed });
    expect(stderr).not.toMatch(/refresh-already-requested/);
    expect(stderr).toMatch(/merge-queue: refresh \(pass-too-old\)/);
  }, 30_000 * TIMEOUT_SCALE);

  it('main-fix first (through the drain): the published main-fix PR lands before an older-numbered PR', () => {
    const both = [[3001, 5], [3002, 5]]; // both merge-fresh, so only the ORDER differs
    expect(runCli({ hookOn: true, ages: both }).attempts).toEqual([3001, 3002]); // control: no record → number order
    expect(runCli({ hookOn: true, ages: both, mainFixPr: 3002 }).attempts).toEqual([3002, 3001]);
  }, 60_000 * TIMEOUT_SCALE);

  // Review of #4619 (test-coverage): the UNKNOWN-mergeability retry was only unit-tested as a helper. Through the real
  // CLI: the fresh pre-merge re-read answers UNKNOWN once (GitHub recomputing after the cascade's own previous merge),
  // the retry re-reads, and the PR reaches `gh pr merge` instead of being refused on a transient (no fixture wait).
  it('a transient UNKNOWN mergeability on the fresh pre-merge re-read is re-read and the PR still merges', () => {
    const { attempts, stderr } = runCli({ hookOn: true, ages: [[3001, 5]], env: { MQ_UNKNOWN_FIRST: '1', WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES: '1' } });
    expect(attempts).toEqual([3001]);
    expect(stderr).not.toMatch(/mergeable=UNKNOWN/);
  }, 30_000 * TIMEOUT_SCALE);

  it('control: with the retry off (0) the same UNKNOWN is refused — the test above does exercise the retry', () => {
    const { attempts, result } = runCli({ hookOn: true, ages: [[3001, 5]], env: { MQ_UNKNOWN_FIRST: '1', WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES: '0' } });
    expect(attempts).toEqual([]);
    expect(JSON.stringify(result)).toMatch(/mergeable=UNKNOWN/);
  }, 30_000 * TIMEOUT_SCALE);

  it('hook OFF (built-in default): both merge exactly as today, no freshness reads', () => {
    const { attempts, api } = runCli({ hookOn: false });
    expect(attempts.sort()).toEqual([3001, 3002]);
    expect(api.filter((p) => p.includes('check-runs?check_name=test&per_page=100'))).toEqual([]);
  }, 30_000 * TIMEOUT_SCALE);
});

// ── Review of #4619 (correctness): the WE-carrier pre-check had no test. A couple = an impl half in a sibling repo
// plus its WE carrier; the carrier lands AFTER the impl half, so its merge-freshness is judged at the impl half's turn
// (a stale carrier holds the whole couple) and again at its own turn. Driven through the real CLI, two repos, hermetic
// shims — the same harness shape as above, with a repo-aware `gh`.
const LOCAL = 'web-everything/web-everything'; // the clone's own `origin`, so the drain treats it as the local repo
const FUI = 'frontier-ui/frontierui';
const PA = 'plateauapp/plateau-app';
const fakeGitCouple = fakeGit.replace('git@github.com:fixture/drain-mq.git', `git@github.com:${LOCAL}.git`);
const fakeGhCouple = `#!/usr/bin/env node
const fs = require('node:fs');
const openPrPageFixture = ${openPrPageFixture};
const a = process.argv.slice(2);
const F = process.env.MQ_FIXTURE;
const db = JSON.parse(fs.readFileSync(F, 'utf8'));
const ri = a.indexOf('--repo');
const slugOf = () => (ri >= 0 ? a[ri + 1] : process.env.GH_REPO || db.local);
const prsOf = (slug) => db.repos[slug] || [];
const mark = (slug, n) => F + '.merged-' + slug.replace(/\\//g, '_') + '-' + n;
const out = x => { fs.writeSync(1, typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
const completeCommentReadFixture = ${completeCommentReadFixture};
// REST names the repo in its path; the independent GraphQL count uses owner/name variables.
const commentRepo = a[1] === 'graphql'
  ? [a.find(v => v.startsWith('owner='))?.slice(6), a.find(v => v.startsWith('name='))?.slice(5)].join('/')
  : (a.find(v => v.startsWith('repos/')) || '').split('/').slice(1, 3).join('/');
const comments = completeCommentReadFixture(prsOf(commentRepo), a);
if (comments !== undefined) out(comments);
const completeCheckReadFixture = ${completeCheckReadFixture};
const checkPages = completeCheckReadFixture(prsOf((a.find(v => v.startsWith('repos/')) || '').split('/').slice(1, 3).join('/')), a);
if (checkPages !== undefined) out(checkPages);
if (a[0] === 'repo' && a[1] === 'view') { process.stdout.write('main'); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') { const s = slugOf(); out(prsOf(s).filter(p => !fs.existsSync(mark(s, p.number)))); }
if (a[0] === 'api' && a[1] === 'graphql') {
  const query = a.find(v => v.startsWith('query=')) || '';
  if (query.includes('pullRequest(number:') && query.includes('commits(first:100')) {
    const owner = a.find(v => v.startsWith('owner='))?.slice(6);
    const name = a.find(v => v.startsWith('name='))?.slice(5);
    const p = prsOf(owner + '/' + name).find(p => a.includes('number=' + p.number));
    if (!p || !a.includes('--paginate') || !a.includes('--slurp')) process.exit(1);
    fs.appendFileSync(F + '.commit-reads', JSON.stringify(a) + '\\n');
    out([{data:{repository:{pullRequest:{headRefOid:p.headRefOid,baseRefOid:p.baseRefOid,
      commits:{totalCount:p.commits.length,pageInfo:{hasNextPage:false,endCursor:null},
        nodes:p.commits.map(commit => ({commit:{...commit,authors:{nodes:commit.authors}}}))}}}}}]);
  }
  const s = slugOf();
  out(openPrPageFixture(prsOf(s).filter(p => !fs.existsSync(mark(s, p.number))), a.find(v => v.startsWith('query=')) || ''));
}
if (a[0] === 'pr' && a[1] === 'view') {
  const s = slugOf(); const p = prsOf(s).find(p => String(p.number) === a[2]);
  if (!p) process.exit(1);
  const landed = fs.existsSync(mark(s, p.number));
  // MQ_UNKNOWN_FIRST: the first fresh read (carries mergeStateStatus) of each PR answers UNKNOWN, as in the single-repo shim
  const fresh = (a[a.indexOf('--json') + 1] || '').includes('mergeStateStatus');
  const seen = F + '.fresh-reads-' + s.replace(/\\//g, '_') + '-' + p.number;
  const n = fs.existsSync(seen) ? Number(fs.readFileSync(seen, 'utf8')) : 0;
  if (fresh) fs.writeFileSync(seen, String(n + 1));
  const unknown = process.env.MQ_UNKNOWN_FIRST && fresh && n === 0;
  out({ ...p, ...(unknown ? { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' } : {}), state: landed ? 'MERGED' : 'OPEN', mergedAt: landed ? new Date().toISOString() : null });
}
if (a[0] === 'pr' && a[1] === 'merge') { const s = slugOf(); fs.appendFileSync(F + '.attempts', s + '#' + a[2] + '\\n'); fs.writeFileSync(mark(s, a[2]), ''); process.exit(0); }
if (a[0] === 'run' && a[1] === 'rerun') { fs.appendFileSync(F + '.reruns', a[2] + '\\n'); process.exit(0); }
if (a[0] === 'api') {
  const path = a[1];
  fs.appendFileSync(F + '.api', path + '\\n');
  let m;
  if ((m = /repos\\/(.+?)\\/commits\\/([0-9a-f]+)\\/check-runs/.exec(path))) {
    const p = prsOf(m[1]).find(p => p.headRefOid === m[2]);
    // the Nth read of this head's pass sees the Nth age in passAges (the last one repeats): a pass that ages out mid-pass.
    // Counted back from the read, not from the start of this file: on a slow machine that lies many minutes back.
    const nf = F + '.reads-' + m[2]; const n = fs.existsSync(nf) ? Number(fs.readFileSync(nf, 'utf8')) : 0; fs.writeFileSync(nf, String(n + 1));
    const at = new Date(Date.now() - p.passAges[Math.min(n, p.passAges.length - 1)] * 60_000).toISOString();
    out([{ check_runs: [{ id: 7, name: 'test', head_sha: m[2], status: 'completed', conclusion: 'success',
      started_at: at, completed_at: at, details_url: 'https://github.com/o/r/actions/runs/99' + p.number + '/job/1' }] }]);
  }
  // MQ_PA_MOVES: once the frontierui half has merged, plateau-app main moves (new tip, code changed) — a third-party merge mid-pass
  const moved = !!process.env.MQ_PA_MOVES && /plateauapp\\/plateau-app/.test(path) && fs.existsSync(F + '.attempts') && fs.readFileSync(F + '.attempts', 'utf8').includes('frontier-ui/frontierui#501');
  if (/\\/branches\\/main$/.test(path)) out({ sha: moved ? 'tip2' : 'tip' });
  if ((m = /compare\\/([0-9a-f]+)\\.\\.\\.(tip2?)$/.exec(path))) out({ base: 'base-' + m[1], ahead: 3, files: [m[2] === 'tip2' ? 'scripts/moved.mjs' : 'backlog/elsewhere.md'], n: 1 });
  if ((m = /pulls\\/(\\d+)\\/files/.exec(path))) out([[{ filename: 'backlog/leaf-' + m[1] + '.md' }]]);
}
process.exit(0);
`;

// A couple pass spawns the drain over fake gh/git shims for two repos and takes 40-90 s on a loaded host (CI shard or laptop), so
// the child's own timeout sits well above that; the vitest per-test timeout sits above the child's.
const COUPLE_RUN_TIMEOUT_MS = 240_000 * TIMEOUT_SCALE;
const COUPLE_TEST_TIMEOUT_MS = 300_000 * TIMEOUT_SCALE;

function runCouple({ implPassAges, carrierPassAges, secondImplPassAges = null, coupled = true, secondCouple = false, env: extraEnv = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'drain-mq-couple-'));
  try {
    const cwd = join(dir, 'local');
    mkdirSync(cwd);
    // The hardened scorer needs a clone for each member; all Git IO still uses the shims.
    for (const name of ['frontierui', 'plateau-app']) mkdirSync(join(dir, name, '.git'), { recursive: true });
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    for (const [name, code] of [['gh', fakeGhCouple], ['git', fakeGitCouple]]) writeFileSync(join(bin, name), code, { mode: 0o755 });
    const manifest = { item: 'xcarr01', repos: [{ repo: 'we', ref: 'lane/xcarr01-we' }, { repo: 'fui', ref: 'lane/xcarr01-fui' },
      ...(secondImplPassAges ? [{ repo: 'plateau-app', ref: 'lane/xcarr01-pa' }] : [])], blockedBy: [], stackParents: [] };
    const body = `A real summary.\n\n<!-- lane-manifest:begin -->\n\`\`\`json\n${JSON.stringify(manifest)}\n\`\`\`\n<!-- lane-manifest:end -->\n`;
    const sha = (number) => String(number).padStart(40, 'a'); // a full hex commit identity for pinned diff reads
    // A cross-repo couple is always escalated for review; the carrier carries the human clearance for ITS head
    // (label + a trusted reviewed-sha marker), which is what the real drain requires before it will land it.
    const accepted = (number) => ({ labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }],
      comments: [{ body: `Reviewed.\n<!-- reviewed-sha: ${sha(number)} -->`, viewerDidAuthor: true, author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: iso(60) }] });
    const pr = (number, headRefName, ages, extra = {}) => ({
      number, title: `couple ${number}`, body: 'A real summary.', headRefName, baseRefName: 'main', baseRefOid: 'b'.repeat(40), headRefOid: sha(number),
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED' }],
      labels: [{ name: 'ready-to-merge' }], comments: [], passAges: ages,
      commits: [{ oid: sha(number), authors: [{ name: 'Claude', email: 'noreply@anthropic.com' }] }],
      files: [{ path: `backlog/leaf-${number}.md`, additions: 1, deletions: 0, changeType: 'ADDED' }], ...extra,
    });
    const fixture = join(dir, 'prs.json');
    const second = secondCouple ? { body: body.replaceAll('xcarr01', 'xcarr02') } : null;
    writeFileSync(fixture, JSON.stringify({ local: LOCAL, repos: {
      [LOCAL]: [pr(4001, coupled ? 'lane/xcarr01-we' : 'lane/alone-we', carrierPassAges, { ...(coupled ? { body } : {}), ...accepted(4001) }),
        ...(second ? [pr(4002, 'lane/xcarr02-we', carrierPassAges, { ...second, ...accepted(4002) })] : [])],
      [FUI]: [pr(501, coupled ? 'lane/xcarr01-fui' : 'lane/alone-fui', implPassAges), ...(second ? [pr(502, 'lane/xcarr02-fui', implPassAges)] : [])],
      ...(secondImplPassAges ? { [PA]: [pr(601, 'lane/xcarr01-pa', secondImplPassAges)] } : {}),
    } }));
    const settings = join(dir, 'merge-queue.json');
    writeFileSync(settings, JSON.stringify({ mergeQueue: { enabled: true, batchSize: 1 }, mergeFreshness: { enabled: true, maxAgeMinutes: 30, allowDisjointMainMoves: true } }));
    const coord = join(dir, 'coord');
    const preload = 'data:text/javascript,' + encodeURIComponent("import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; os.homedir = () => process.env.MQ_HOME; syncBuiltinESMExports();");
    const r = spawnSync(process.execPath, ['--import', preload, script, `--repos=${LOCAL},${FUI}${secondImplPassAges ? `,${PA}` : ''}`, '--label=ready-to-merge',
      '--no-drain-lease', '--no-red-main-freeze', '--json'], { // reconcile ON: a couple's gate needs the complete open-PR context
      cwd, encoding: 'utf8', timeout: COUPLE_RUN_TIMEOUT_MS,
      env: { ...process.env, ...daemonAppEnv(dir), WE_MERGE_QUEUE_SKIP_REBASE_APPROVED_HUMAN_SURFACE: 'off', PATH: `${bin}:${process.env.PATH}`, WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'off', MQ_FIXTURE: fixture, MQ_HOME: dir, WE_MERGE_QUEUE_SETTINGS_FILE: settings, WE_COORDINATION_ROOT: coord,
        // Carrier pre-check and impl revalidation each retry; keep their real reads, omit production waits.
        WE_DRAIN_MERGEABLE_UNKNOWN_REPOLL_SEC: '0', ...extraEnv },
    });
    expect(r.error, r.stderr).toBeUndefined();
    expect(r.status, r.stderr).toBe(0);
    const read = (s) => (existsSync(fixture + s) ? readFileSync(fixture + s, 'utf8').trim().split('\n').filter(Boolean) : []);
    expect(r.stderr).not.toContain('commits-degraded');
    expect(r.stderr).not.toContain('review acceptance verification unreadable');
    return { stdout: r.stdout, stderr: r.stderr, attempts: read('.attempts'), api: read('.api'), commitReads: read('.commit-reads').map(JSON.parse) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('review of #4619 — the WE-carrier pre-check keeps a couple together', () => {
  it('a stale WE carrier holds the whole couple: the fresh impl half does not land alone, nothing reaches gh pr merge', () => {
    const { attempts, stderr } = runCouple({ implPassAges: [5], carrierPassAges: [120] });
    // (--json: the drain prints its skip reasons, not the per-line `⛓` notes)
    expect(stderr).toMatch(/"kind":"couple-held"[^\n]*its WE carrier is not merge-fresh \(merge-queue\)/);
    expect(stderr).toMatch(/"num":4001[^\n]*merge-queue: refresh \(pass-too-old\)/);
    expect(attempts).toEqual([]);
  }, COUPLE_TEST_TIMEOUT_MS);

  it('both halves fresh: the impl half lands, then its carrier (control — the gate does not block a healthy couple)', () => {
    const { attempts, commitReads } = runCouple({ implPassAges: [5], carrierPassAges: [5] });
    for (const [repo, number] of [[LOCAL, 4001], [FUI, 501]]) {
      const [owner, name] = repo.split('/');
      expect(commitReads).toEqual(expect.arrayContaining([expect.arrayContaining([
        'owner=' + owner, 'name=' + name, 'number=' + number, '--paginate', '--slurp',
      ])]));
    }
    expect(attempts).toEqual([`${FUI}#501`, `${LOCAL}#4001`]);
  }, COUPLE_TEST_TIMEOUT_MS);

  it('the carrier pass ages out between the pre-check and its own turn: the couple still lands together, never split', () => {
    // 25 min old when the pre-check reads it (fresh), 31 min old when the carrier is judged again after the impl merged.
    const { attempts, stderr } = runCouple({ implPassAges: [5], carrierPassAges: [25, 31] });
    expect(attempts).toEqual([`${FUI}#501`, `${LOCAL}#4001`]);
    expect(stderr).not.toMatch(/COUPLE SPLIT/);
  }, COUPLE_TEST_TIMEOUT_MS);

  it('a carrier with TWO impl halves: the second half\'s pre-check honours the first one\'s clearance, so neither lands alone', () => {
    // Pre-check for the first half reads the carrier's pass at 25 min (fresh); by the second half's pre-check it is 31 min old.
    const { attempts, stderr } = runCouple({ implPassAges: [5], secondImplPassAges: [5], carrierPassAges: [25, 31] });
    expect(attempts).toEqual([`${FUI}#501`, `${PA}#601`, `${LOCAL}#4001`]);
    expect(stderr).not.toMatch(/COUPLE SPLIT/);
  }, COUPLE_TEST_TIMEOUT_MS);

  // The carrier pre-check is the other `revalidateFresh` call site: a transient UNKNOWN on every fresh read in the couple
  // (impl half and carrier) is re-read, and the couple still lands together.
  it('a transient UNKNOWN on the couple\'s fresh reads (impl half and the carrier pre-check) is re-read and the couple lands', () => {
    // The re-poll wait defaults to 20 s per UNKNOWN read; the couple has two (impl half + carrier), which alone is 40 s of idle
    // wait. A 1 s wait keeps the retry exercised without the wall-clock cost.
    const { attempts } = runCouple({ implPassAges: [5], carrierPassAges: [5], env: { MQ_UNKNOWN_FIRST: '1', WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES: '1', WE_DRAIN_MERGEABLE_UNKNOWN_REPOLL_SEC: '1' } });
    expect(attempts).toEqual([`${FUI}#501`, `${LOCAL}#4001`]);
  }, COUPLE_TEST_TIMEOUT_MS);

  // The merge owner command answers another name, and speaks for one of the two repositories only.
  const otherOwner = repo => ({ WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, '-e', 'process.stdout.write("other")']), WE_MERGE_OWNER_REPOS: JSON.stringify([repo]) });

  it('the merge owner holds the carrier\'s repository only: neither half is sent', () => {
    const { attempts, stdout } = runCouple({ implPassAges: [5], carrierPassAges: [5], env: otherOwner(LOCAL) });
    expect(attempts).toEqual([]);
    expect(JSON.parse(stdout.trim().split('\n').at(-1)).coupleHeld.map(h => h.num).sort((x, y) => x - y)).toEqual([501, 4001]);
  }, COUPLE_TEST_TIMEOUT_MS);

  // The command answers with the next word of the list at each question, then the last one again.
  const answersInTurn = (repo, answers) => {
    const counter = join(mkdtempSync(join(tmpdir(), 'drain-owner-turns-')), 'asked');
    const code = 'const fs=require("fs"),[f,list]=process.argv.slice(1),a=list.split(",");const n=fs.existsSync(f)?fs.statSync(f).size:0;fs.appendFileSync(f,"x");process.stdout.write(a[Math.min(n,a.length-1)])';
    return { WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, '-e', code, counter, answers.join(',')]), WE_MERGE_OWNER_REPOS: JSON.stringify([repo]) };
  };

  it('a latched carrier repository holds later couples after ownership changes', () => {
    // Refused at the first couple's pre-check; every later answer would be this service's own name.
    const { attempts, stdout } = runCouple({ implPassAges: [5], carrierPassAges: [5], secondCouple: true, env: answersInTurn(LOCAL, ['other', 'drain']) });
    expect(attempts).toEqual([]);
    const out = JSON.parse(stdout.trim().split('\n').at(-1));
    expect([...new Set(out.coupleHeld.map(h => h.num))].sort((x, y) => x - y)).toEqual([501, 502, 4001, 4002]);
    expect(out.coupleSplit ?? []).toEqual([]);
  }, COUPLE_TEST_TIMEOUT_MS);

  it('the merge owner holds one repository: the same pass still merges the other one', () => {
    const { attempts } = runCouple({ implPassAges: [5], carrierPassAges: [5], coupled: false, env: otherOwner(FUI) });
    expect(attempts).toEqual([`${LOCAL}#4001`]);
  }, COUPLE_TEST_TIMEOUT_MS);

  it('with retries off, an UNKNOWN carrier pre-check holds both members', () => {
    const { attempts, stdout } = runCouple({ implPassAges: [5], carrierPassAges: [5], env: { MQ_UNKNOWN_FIRST: '1', WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES: '0' } });
    expect(attempts).toEqual([]);
    expect(JSON.parse(stdout.trim().split('\n').at(-1)).coupleHeld).toEqual(expect.arrayContaining([
      expect.objectContaining({ num: 501, reason: expect.stringContaining('mergeable=UNKNOWN') }),
      expect.objectContaining({ num: 4001, reason: expect.stringContaining('mergeable=UNKNOWN') }),
    ]));
  }, 90_000 * TIMEOUT_SCALE);

  // Residual (review of #4619): a third-party merge moves a sibling's repo between the preflight and its own turn, past the
  // pin. Two repos cannot merge atomically, so the split is REPORTED (JSON coupleSplit), never silent.
  it('a sibling impl half refused at its own turn after the first half landed is reported as a COUPLE SPLIT', () => {
    const { attempts, stdout } = runCouple({ implPassAges: [5], secondImplPassAges: [5], carrierPassAges: [5], env: { MQ_PA_MOVES: '1' } });
    expect(attempts).toEqual([`${FUI}#501`]);
    const split = JSON.parse(stdout.trim().split('\n').at(-1)).coupleSplit;
    expect(split).toHaveLength(1);
    expect(split[0].landedImpls).toEqual([{ num: 501, repo: FUI }]);
    expect(split[0].unlandedImpl).toEqual({ num: 601, repo: PA });
  }, COUPLE_TEST_TIMEOUT_MS);

  // Review of #4619 (codex-correctness, CONFIRMED): the pre-check judged only the carrier, so with two impl halves the
  // first could merge and the second then be refreshed-and-skipped by its own gate, leaving the couple split. Every
  // member's freshness is now judged before ANY member merges — make each impl half stale in turn: zero merges.
  it.each([
    ['the second impl half (plateau-app)', { implPassAges: [5], secondImplPassAges: [120], carrierPassAges: [5] }],
    ['the first impl half (frontierui)', { implPassAges: [120], secondImplPassAges: [5], carrierPassAges: [5] }],
  ])('a stale %s holds every member before any merge', (_who, ages) => {
    const { attempts, stderr } = runCouple(ages);
    expect(attempts).toEqual([]);
    expect(stderr).toMatch(/merge-queue: refresh \(pass-too-old\)/);
    expect(stderr).not.toMatch(/COUPLE SPLIT/);
  }, COUPLE_TEST_TIMEOUT_MS);
});
