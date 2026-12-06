/** DRAIN-PARK-CHECK-MERGED — exercise the real CLI with only temporary state and fake external IO. */
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { daemonAppEnv } from './fixtures/daemon-app-env.mjs';
import { pinnedLeafDiffFixture } from './fixtures/pinned-leaf-diff-fixture.mjs';
import { openPrPageFixture } from './fixtures/open-pr-page-fixture.mjs';
import { completeCheckReadFixture } from './fixtures/complete-check-read-fixture.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'merge-ai-prs.mjs');
const NOW = Date.parse('2026-12-05T07:03:00Z');
const REPO = 'web-everything/web-everything';
const MERGED = { state: 'MERGED', mergedAt: '2026-12-05T07:01:59Z' };
const OPEN = { state: 'OPEN', mergedAt: null };
const SKIPPED = 'already merged — park skipped';
const TIMEOUT = 90_000;

// Classify the complete argv, including gh's implicit POST for REST field/input flags.
const fakeGh = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(process.env.PARK_FIXTURE, 'utf8'));
const log = (name, value) => fs.appendFileSync(process.env.PARK_HOME + '/' + name, JSON.stringify(value) + '\n');
log('calls.jsonl', a);
const out = value => { process.stdout.write(JSON.stringify(value)); process.exit(0); };
const flag = name => a[a.indexOf(name) + 1];
const query = a.find(v => v.startsWith('query='))?.slice(6) || '';
const methodAt = a.findIndex(v => v === '-X' || v === '--method');
const methodInline = a.find(v => /^(?:-X|--method=).+/.test(v));
const method = methodAt >= 0 ? a[methodAt + 1] : methodInline?.replace(/^(?:-X|--method=)/, '');
const hasFields = a.some(v => /^(?:-[fF]|--field(?:=|$)|--raw-field(?:=|$)|--input(?:=|$))/.test(v));
const read = a[0] === 'repo' && a[1] === 'view'
  || a[0] === 'pr' && ['view', 'list'].includes(a[1])
  || a[0] === 'api' && (a[1] === 'graphql' ? /^(?:query\b|\{)/.test(query.trim())
    : method ? method.toUpperCase() === 'GET' : !hasFields);
if (!read) {
  log('writes.jsonl', a);
  if (a[0] === 'pr' && a[1] === 'edit' && a.includes('--body') && cfg.verifyBody) {
    fs.writeFileSync(process.env.PARK_HOME + '/body-' + a[2], flag('--body'));
  }
  process.exit(0);
}
if (a[0] === 'repo') {
  process.stdout.write(a.includes('url') ? 'https://github.com/' + cfg.repo : 'main'); process.exit(0);
}
const prs = cfg.prs;
if (a[0] === 'pr' && a[1] === 'list') out(prs);
if (a[0] === 'pr' && a[1] === 'view') {
  const p = prs.find(p => String(p.number) === a[2]);
  if (!p) process.exit(1);
  if (flag('--json') === 'state,mergedAt') {
    log('probes.jsonl', p.number);
    process.stdout.write(p.probeRaw ?? JSON.stringify(p.probe)); process.exit(p.probeExit || 0);
  }
  const bodyFile = process.env.PARK_HOME + '/body-' + p.number;
  out({ ...p, body: fs.existsSync(bodyFile) ? fs.readFileSync(bodyFile, 'utf8') : p.body });
}
const completeCheckReadFixture = ${completeCheckReadFixture};
const checkPages = completeCheckReadFixture(prs, a);
if (checkPages !== undefined) out(checkPages);
const openPrPageFixture = ${openPrPageFixture};
if (a[0] === 'api' && a[1] === 'graphql') {
  if (query.includes('pullRequest(number:$n){comments{totalCount}}')) {
    out({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
  }
  out(openPrPageFixture(query.includes('name:"web-everything"') ? prs : [], 'query=' + query));
}
if (a[0] === 'api') {
  const endpoint = a.find(v => v.startsWith('repos/')) || '';
  const num = /\/pulls\/(\d+)/.exec(endpoint)?.[1];
  const p = prs.find(p => String(p.number) === num);
  if (p && endpoint.includes('/files')) out(a.includes('--slurp') ? [p.files] : p.files);
  if (p && endpoint.includes('/commits')) out(a.includes('--slurp') ? [p.commits] : p.commits);
  if (endpoint.includes('/comments') && a.includes('--jq')) process.exit(0);
  // There are no comments, timeline events, pending reviews or queue entries in this fixture.
  out([]);
}
process.stderr.write('UNEXPECTED-GH ' + JSON.stringify(a)); process.exit(1);
`;

const fakeGit = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
let a = process.argv.slice(2);
while (a[0] === '-c') a = a.slice(2);
const cfg = JSON.parse(fs.readFileSync(process.env.PARK_FIXTURE, 'utf8'));
if (a[0] === 'fetch' && cfg.prs.some(p => p.fetchFails && a.includes(p.headRefName))) {
  process.stderr.write("fatal: couldn't find remote ref fixture-head\n"); process.exit(128);
}
if (a[0] === 'remote' && a[1] === 'get-url') { process.stdout.write('git@github.com:' + cfg.repo + '.git\n'); process.exit(0); }
if (a[0] === 'rev-parse' && a.includes('--show-toplevel')) { process.stdout.write(process.env.PARK_HOME); process.exit(0); }
if (a[0] === 'rev-parse' && a.includes('--abbrev-ref')) { process.stdout.write(cfg.lane); process.exit(0); }
if (a[0] === 'log') { process.stdout.write('Co-authored-by: Claude <noreply@anthropic.com>\n'); process.exit(0); }
${pinnedLeafDiffFixture}
process.exit(0);
`;

function candidate({ number = 7790, site = 'B', probe = MERGED, probeRaw, probeExit = 0 } = {}) {
  const labels = site === 'pending' ? ['ready-to-merge', 'review:pending']
    : site === 'changes' ? ['ready-to-merge', 'review:changes']
      : ['ready-to-merge', 'review:accepted', ...(site === 'workflow' ? [] : ['red-team:clear', 'review-round:1'])];
  const sha = number.toString(16).padStart(40, '0');
  return {
    number, title: `independent leaf ${number}`, body: site === 'A'
      ? '<!-- lane-manifest:begin -->\n' + JSON.stringify({ item: String(number), repos: [{ repo: 'we', ref: `lane/leaf-${number}` }], blockedBy: [] }) + '\n<!-- lane-manifest:end -->'
      : 'A real summary.',
    state: 'OPEN', mergedAt: null, headRefName: `lane/leaf-${number}`, headRefOid: sha,
    baseRefName: 'main', baseRefOid: 'b'.repeat(40), mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    statusCheckRollup: ['test', 'merge-gate'].map(name => ({ name, status: 'COMPLETED',
      conclusion: site === 'workflow' && name === 'merge-gate' || site === 'plain-skip' && name === 'test' ? 'FAILURE' : 'SUCCESS' })),
    labels: labels.map(name => ({ name })), comments: [],
    commits: [{ oid: sha, authors: [{ name: 'Claude', email: 'noreply@anthropic.com' }] }],
    files: [{ path: `backlog/leaf-${number}.md`, additions: 1, deletions: 0, changeType: 'ADDED' },
      ...(site === 'workflow' ? [{ path: '.github/workflows/ci.yml', additions: 1, deletions: 0, changeType: 'MODIFIED' }] : [])],
    fetchFails: site === 'B', probe, probeRaw, probeExit, site,
  };
}

const jsonLines = file => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
function ledgerRows(dir) {
  // Only walk the temporary fixture's ledger, never the source checkout.
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? ledgerRows(join(dir, entry.name)) : entry.name.endsWith('.jsonl') ? jsonLines(join(dir, entry.name)) : []);
}

function runCli({ prs = [candidate()], dryRun = false, watch = false, verifyBody = true, json = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'drain-park-merged-'));
  try {
    const bin = join(dir, 'bin');
    const ledger = join(dir, 'ledger');
    for (const path of [bin, ledger, join(dir, '.git'), join(dir, '.claude/skills/drain')]) mkdirSync(path, { recursive: true });
    for (const name of ['calls', 'writes', 'probes']) writeFileSync(join(dir, name + '.jsonl'), '');
    const fixture = join(dir, 'prs.json');
    const lane = 'lane/park-fixture';
    writeFileSync(fixture, JSON.stringify({ prs, verifyBody, lane, repo: REPO }));
    writeFileSync(join(dir, '.claude/skills/drain/review-baseline-state.json'), JSON.stringify({ baselines: prs.filter(p => p.site === 'A').map(p => ({
      repo: null, num: p.number, values: { hasManifest: true, dismissedFindings: 0, crossRepo: true, blockedBy: [] },
    })) }));
    for (const [name, code] of [['gh', fakeGh], ['git', fakeGit],
      ['pgrep', '#!/bin/sh\nexit 1\n'], ['ps', '#!/bin/sh\nexit 0\n'], ['launchctl', '#!/bin/sh\nexit 1\n']]) {
      writeFileSync(join(bin, name), code, { mode: 0o755 });
    }
    const preload = join(dir, 'clock-home.mjs');
    writeFileSync(preload, `
      import os from 'node:os';
      import { syncBuiltinESMExports } from 'node:module';
      os.homedir = () => process.env.PARK_HOME;
      os.tmpdir = () => process.env.TMPDIR;
      os.hostname = () => 'fixture-host';
      const RealDate = Date;
      globalThis.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [${NOW}])); }
        static now() { return ${NOW}; }
      };
      syncBuiltinESMExports();
    `);
    const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    let auth;
    try { auth = daemonAppEnv(dir); } finally { now.mockRestore(); }
    // No inherited caller environment, auth, host policy, real clones or launchd state.
    const env = { ...auth, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
      TMPDIR: dir, TMP: dir, TEMP: dir, PARK_HOME: dir, PARK_FIXTURE: fixture,
      NODE_OPTIONS: `--import=${JSON.stringify(preload)}`,
      WE_PRIMARY: dir, WE_VERDICT_LEDGER_STORE: 'home', WE_VERDICT_LEDGER_READ_STORE: 'home', WE_VERDICT_LEDGER_DIR: ledger };
    const r = spawnSync(process.execPath, ['--import', preload, script, '--this-repo', '--label=ready-to-merge',
      '--no-reconcile-labels', '--no-drain-lease', '--no-red-main-freeze', ...(json ? ['--json'] : []),
      ...(dryRun ? ['--dry-run'] : []), ...(watch ? ['--watch', '--interval=1', '--max-idle=2'] : [])], {
      cwd: dir, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
    });
    expect(r.error, r.stderr).toBeUndefined();
    expect(r.status, r.stderr + '\n' + r.stdout + '\n' + readFileSync(join(dir, 'calls.jsonl'), 'utf8')).toBe(0);
    expect(r.stderr).not.toContain('UNEXPECTED-GH');
    const result = json ? JSON.parse(r.stdout.trim().split('\n').at(-1)) : null;
    const writes = jsonLines(join(dir, 'writes.jsonl'));
    expect(writes.filter(a => !(a[0] === 'label' && a[1] === 'create'
      || a[0] === 'pr' && ['edit', 'comment'].includes(a[1]) && prs.some(p => String(p.number) === a[2])))).toEqual([]);
    return { result, stderr: r.stderr, writes,
      probes: jsonLines(join(dir, 'probes.jsonl')), calls: jsonLines(join(dir, 'calls.jsonl')), rows: ledgerRows(ledger) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function writesFor(run, num = 7790) {
  return run.writes.filter(a => a[0] === 'pr' && a[2] === String(num)
    || a[0] === 'api' && a.some(v => v.includes(`/issues/${num}/`) || v.includes(`/pulls/${num}/`) || v.includes(`number:${num}`)));
}

function expectMergedSkip(run, num = 7790) {
  expect(writesFor(run, num), run.stderr).toEqual([]);
  expect(run.rows.filter(row => Number(row.pr) === num), 'T6: merged PRs leave no hold rows').toEqual([]);
  expect(run.result.parked.map(p => p.num)).not.toContain(num);
  expect(run.result.skipped).toContainEqual(expect.objectContaining({ num, reason: SKIPPED }));
  expect(run.stderr).toContain(`✓ #${num} ${SKIPPED}`);
  expect(run.probes.filter(n => n === num)).toHaveLength(1);
}

function expectOpenPark(run, { num = 7790, site = 'B', verifyBody = true } = {}) {
  const writes = writesFor(run, num);
  // Compare all argv, allowing only the body/comment payload to vary with the head/reason.
  const normalized = writes.map(a => a.map((value, i) => ['--body', '--body-file'].includes(a[i - 1]) ? '<body>' : value));
  const edit = (...args) => ['pr', 'edit', String(num), ...args];
  const comment = ['pr', 'comment', String(num), '--body', '<body>'];
  const humanLabels = [edit('--add-label', 'review:human'), edit('--add-label', 'review:awaiting-advisory')];
  const strip = edit('--remove-label', 'ready-to-merge');
  const expected = site === 'workflow' ? [strip, ...humanLabels, edit('--body', '<body>'), ...(!verifyBody ? [comment] : [])]
    : ['pending', 'changes'].includes(site) ? [strip, comment] : [...humanLabels, strip, comment];
  expect(normalized, run.stderr).toEqual(expected);
  const rows = run.rows.filter(row => Number(row.pr) === num);
  const verdicts = rows.filter(row => row.type === 'verdict');
  expect(verdicts).toHaveLength(['pending', 'changes'].includes(site) ? 0 : 1);
  if (verdicts.length) expect(verdicts[0]).toMatchObject({ verdict: 'human' });
  expect(rows.filter(row => row.type === 'hold')).toEqual([expect.objectContaining({ holdSource: 'drain' })]);
  expect(rows).toHaveLength(verdicts.length + 1);
  const payload = writes.filter(a => a[1] === 'comment').map(a => a[a.indexOf('--body') + 1]).join('\n');
  if (site === 'B') expect(payload).toContain('net diff unverified (fetch-failed)');
  if (site === 'A') expect(payload).toContain('manifest baseline mismatch');
  if (site === 'pending') expect(payload).toContain('review:pending');
  if (site === 'changes') expect(payload).toContain('review:changes');
}

describe('DRAIN-PARK-CHECK-MERGED', () => {
  it('T1/T6 site B: fetch-failed park on a merged PR writes nothing', () => expectMergedSkip(runCli()), TIMEOUT);

  it('T2 site B: the same race on an OPEN PR parks as today', () => {
    expectOpenPark(runCli({ prs: [candidate({ probe: OPEN })] }));
  }, TIMEOUT);

  it('T3: probe read failure parks as today', () => {
    expectOpenPark(runCli({ prs: [candidate({ probeExit: 1 })] }));
  }, TIMEOUT);

  it.each(['A', 'pending', 'changes', 'workflow'])('T4/T5/T6 site %s: a merged PR writes nothing', site => {
    expectMergedSkip(runCli({ prs: [candidate({ site })] }));
  }, TIMEOUT);

  it.each(['A', 'pending', 'changes', 'workflow'])('T4/T5 site %s: OPEN control pins the exact existing writes', site => {
    expectOpenPark(runCli({ prs: [candidate({ site, probe: OPEN })] }), { site });
  }, TIMEOUT);

  it('T5c: failed body verification keeps the existing skip stamp', () => {
    const run = runCli({ prs: [candidate({ site: 'workflow', probe: OPEN })], verifyBody: false, json: false });
    expectOpenPark(run, { site: 'workflow', verifyBody: false });
    expect(run.stderr).toContain('review:human body still missing');
  }, TIMEOUT);

  it('T7: dry run makes no probe or park write', () => {
    const run = runCli({ dryRun: true });
    expect(run.probes).toEqual([]);
    expect(writesFor(run)).toEqual([]);
    expect(run.rows).toEqual([]);
  }, TIMEOUT);

  it('T7: prestage makes no probe or park write', () => {
    const pr = candidate();
    pr.statusCheckRollup[0] = { name: 'test', status: 'IN_PROGRESS', conclusion: null };
    const run = runCli({ prs: [pr] });
    expect(run.result.skipped).toContainEqual(expect.objectContaining({ num: pr.number, prestagePendingCi: true }));
    expect(run.probes).toEqual([]);
    expect(writesFor(run)).toEqual([]);
    expect(run.rows).toEqual([]);
  }, TIMEOUT);

  it('T8: exactly one probe per parking candidate, fresh each completed pass', () => {
    const run = runCli({ watch: true });
    expect(run.result.passes).toBe(2);
    expect(run.probes).toEqual([7790, 7790]);
    const passes = run.stderr.split('merge-ai-prs · pass timings:');
    expect(passes).toHaveLength(3);
    for (const pass of passes.slice(0, 2)) {
      // --json suppresses the numbered watch headers; each pass still logs its policy and timing boundary.
      expect(pass.indexOf('policy · drainWorkflowEditHuman=on')).toBeGreaterThan(-1);
      expect(pass.indexOf(`  ✓ #7790 ${SKIPPED}`)).toBeGreaterThan(pass.indexOf('policy · drainWorkflowEditHuman=on'));
      expect(pass.split(SKIPPED)).toHaveLength(2);
    }
    expect(writesFor(run)).toEqual([]);
    expect(run.rows).toEqual([]);
  }, TIMEOUT);

  it('T9: CLOSED-unmerged parks as today', () => {
    expectOpenPark(runCli({ prs: [candidate({ probe: { state: 'CLOSED', mergedAt: null } })] }));
  }, TIMEOUT);

  it.each(['', 'not json', '{}', '{"state":123,"mergedAt":null}'])('T10: failed probe %j parks as today', probeRaw => {
    expectOpenPark(runCli({ prs: [candidate({ probeRaw })] }));
  }, TIMEOUT);

  it.each([
    { state: 'OPEN', mergedAt: MERGED.mergedAt }, { state: 'merged', mergedAt: null },
    { state: 'OPEN', mergedAt: true }, { state: 'OPEN', mergedAt: {} },
  ])('T11: the unchanged merged predicate accepts %j', probe => {
    expectMergedSkip(runCli({ prs: [candidate({ probe })] }));
  }, TIMEOUT);

  it('T12: mixed candidates keep merged, OPEN and non-park skips independent', () => {
    const plain = candidate({ number: 7792, site: 'plain-skip' });
    const control = runCli({ prs: [plain] });
    const run = runCli({ prs: [candidate(), candidate({ number: 7791, probe: OPEN }), plain] });
    expectMergedSkip(run);
    expectOpenPark(run, { num: 7791 });
    expect(run.probes).toEqual([7790, 7791]);
    expect(writesFor(run, 7792)).toEqual(writesFor(control, 7792));
    expect(run.rows.filter(row => Number(row.pr) === 7792)).toEqual(control.rows);
    expect(run.result.skipped.find(p => p.num === 7792)).toEqual(control.result.skipped.find(p => p.num === 7792));
  }, TIMEOUT);
});
