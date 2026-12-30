import { gqlAccount } from '../lib/__tests__/helpers/our-account-facts.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGateSelfPath } from '../lib/review-escalation.mjs';
import { isPolicySpecPath } from '../lib/gate-config.mjs';
import { aiPr } from './fixtures/merge-ai-prs-fixtures.mjs';
import { completeCommentReadFixture } from './fixtures/complete-comment-read-fixture.mjs';

const source = join(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = '07a3f88b3754b6d514d839a671ca102d770b92d0';
const clearedSha = 'c'.repeat(40);
const clearance = (head) => ({ id: 'IC_clearance', author: { login: 'chalbert', ...gqlAccount('chalbert') },
  createdAt: '2026-11-28T12:00:00Z', body: `<!-- reviewed-sha: ${head} -->\n<!-- cleared-human: chalbert -->` });
const ordinaryFiles = [{ path: 'README.md', changeType: 'MODIFIED' }];

describe('workflow human hold through the drain CLI', () => {
  let root;
  let settings;
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-cli-')));
    // Real modules and a private settings file: never edit the working checkout's policy.
    cpSync(join(source, 'scripts'), join(root, 'scripts'), {
      recursive: true, filter: (path) => !path.includes('__tests__'),
    });
    // codex-direct-task imports the transcript parser from outside scripts/.
    cpSync(join(source, 'skills-src', 'inspect-codex-transcript'),
      join(root, 'skills-src', 'inspect-codex-transcript'), { recursive: true });
    symlinkSync(join(source, 'node_modules'), join(root, 'node_modules'));
    symlinkSync(join(source, 'schemas'), join(root, 'schemas'));
    mkdirSync(join(root, 'backlog'));
    mkdirSync(join(root, 'bin'));
    mkdirSync(join(root, 'tmp'));
    symlinkSync(process.execPath, join(root, 'bin/node'));
    settings = join(root, 'scripts/drain-gate-settings.json');
    writeFileSync(join(root, 'isolate-home.cjs'), `
require('node:os').homedir = () => process.env.WORKFLOW_HOME;
require('node:os').userInfo = () => ({ username: 'fixture', homedir: process.env.WORKFLOW_HOME, uid: 501, gid: 20, shell: '/bin/sh' });
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [process.env.WORKFLOW_NOW])); }
  static now() { return RealDate.parse(process.env.WORKFLOW_NOW); }
};
require('node:module').syncBuiltinESMExports();
`);
    // No real git operations (including writes to .git) or network calls in this fixture.
    writeFileSync(join(root, 'bin/git'), `#!/usr/bin/env node
if (JSON.stringify(process.argv.slice(2)) === JSON.stringify(['remote', 'get-url', 'origin'])) {
  process.stdout.write('https://github.com/web-everything/web-everything.git\\n');
} else process.exit(1);
`, { mode: 0o755 });
    for (const command of ['pgrep', 'ps', 'launchctl']) {
      writeFileSync(join(root, 'bin', command), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    }
    writeFileSync(join(root, 'bin/gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.WORKFLOW_CALLS, JSON.stringify(a) + '\\n');
const prs = process.env.WORKFLOW_PRS ? JSON.parse(process.env.WORKFLOW_PRS) : [JSON.parse(process.env.WORKFLOW_PR)];
const comments = JSON.parse(process.env.WORKFLOW_COMMENTS);
const completeCommentReadFixture = ${completeCommentReadFixture.toString()};
let out = completeCommentReadFixture(prs.map(pr => ({ ...pr, comments: comments[pr.number] ?? [] })), a);
if (out !== undefined) {
  if (process.env.WORKFLOW_COUNT_MISMATCH && typeof out === 'object') out.data.repository.pullRequest.comments.totalCount++;
  fs.writeSync(1, typeof out === 'string' ? out : JSON.stringify(out));
  process.exit(0);
}
if (a[0] === 'repo') out = 'main';
else if (a[0] === 'api' && a[1] === 'graphql' && a.some(arg => arg.startsWith('query=') && arg.includes('pullRequests('))) {
  const page = fs.readFileSync(process.env.WORKFLOW_CALLS, 'utf8').trim().split('\\n').map(JSON.parse)
    .filter(args => args.some(arg => arg.startsWith('query=') && arg.includes('pullRequests('))).length;
  out = { data: { repository: { pullRequests: { totalCount: prs.length,
    pageInfo: { hasNextPage: false, endCursor: null }, nodes: prs.map(pr => ({ ...pr,
      // Watch passes must fetch their actual heavy fields rather than reuse the first pass's cache.
      ...(process.env.FLIP_SETTINGS ? { updatedAt: new Date(Date.parse(process.env.WORKFLOW_NOW) + page * 1000).toISOString() } : {}),
      labels: { nodes: pr.labels }, commits: { nodes: [{ commit: { oid: pr.headRefOid,
        statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, totalCount: pr.statusCheckRollup.length,
          nodes: pr.statusCheckRollup.map(check => ({ ...check, __typename: check.__typename ?? (check.name ? 'CheckRun' : 'StatusContext') })) } },
      } }] },
    })) } } } };
}
else if (a[0] === 'pr' && a[1] === 'list') {
  out = prs;
  if (process.env.FLIP_SETTINGS && a[a.indexOf('--json') + 1].split(',').includes('mergeable')) {
    fs.appendFileSync(process.env.LIST_FIELDS, JSON.stringify(a[a.indexOf('--json') + 1].split(',')) + '\\n');
    fs.writeFileSync(process.env.FLIP_SETTINGS, JSON.stringify({ drainWorkflowEditHuman: process.env.NEXT_SETTING }));
  }
} else if (a[0] === 'pr' && a[1] === 'view') {
  const pr = prs.find(pr => String(pr.number) === a[2]);
  if (!pr) throw Error('missing PR fixture: ' + a[2]);
  const fields = a[a.indexOf('--json') + 1].split(',');
  if (process.env.FLIP_SETTINGS && fields.includes('body') && !fields.includes('commits')) {
    fs.appendFileSync(process.env.LIST_FIELDS, JSON.stringify(fields) + '\\n');
    fs.writeFileSync(process.env.FLIP_SETTINGS, JSON.stringify({ drainWorkflowEditHuman: process.env.NEXT_SETTING }));
  }
  out = { ...pr, comments: comments[pr.number] ?? [], ...(process.env.WORKFLOW_VIEW_HEAD ? { headRefOid: process.env.WORKFLOW_VIEW_HEAD } : {}) };
} else throw Error('unexpected gh call: ' + JSON.stringify(a));
fs.writeSync(1, typeof out === 'string' ? out : JSON.stringify(out));
`, { mode: 0o755 });
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const cli = ({ labeled = true, watch = false, setting = 'on', files = [{ path: '.github/workflows/x.yml', changeType: 'MODIFIED' }],
    labels = ['ready-to-merge'], comments = [], countMismatch = false, viewHead = '', prs = null, commentsByPr = null } = {}) => {
    writeFileSync(settings, JSON.stringify({ drainWorkflowEditHuman: setting }));
    writeFileSync(join(root, 'list-fields.jsonl'), '');
    const calls = join(root, 'gh-calls.jsonl');
    writeFileSync(calls, '');
    const result = spawnSync(process.execPath, ['--require', join(root, 'isolate-home.cjs'), join(root, 'scripts/merge-ai-prs.mjs'),
      '--this-repo', ...(labeled ? ['--label=ready-to-merge', '--no-review-escalation'] : []),
      '--no-reconcile-labels', '--dry-run', ...(watch ? ['--watch', '--interval=0.001', '--max-idle=2'] : ['--json']),
      '--no-drain-lease', '--no-red-main-freeze', '--no-rebase-drop', '--no-heal-collision', '--no-overlap-yield',
    ], { cwd: root, encoding: 'utf8', timeout: 20000, env: {
      PATH: join(root, 'bin'), HOME: root, TMPDIR: join(root, 'tmp'), LANE_POOL_ROOT: root,
      VITEST: 'true', WE_UNDER_TEST: '1', WE_TELEMETRY: '0', WE_COORDINATION_ROOT: join(root, 'coordination'),
      WE_OPERATOR_LOGINS: 'chalbert', WE_AUTOMATION_LOGINS: 'web-everything',
      WE_DRAIN_WORKFLOW_EDIT_HUMAN: '', FLIP_SETTINGS: watch ? settings : '',
      WE_GITHUB_AUTH: 'personal', WORKFLOW_HOME: root, WORKFLOW_NOW: '2026-11-29T12:00:00Z',
      NEXT_SETTING: setting === 'on' ? 'off' : 'on', LIST_FIELDS: join(root, 'list-fields.jsonl'),
      WORKFLOW_CALLS: calls, WORKFLOW_COMMENTS: JSON.stringify(commentsByPr ?? { 3432: comments }),
      WORKFLOW_COUNT_MISMATCH: countMismatch ? '1' : '', WORKFLOW_VIEW_HEAD: viewHead,
      WORKFLOW_PRS: prs ? JSON.stringify(prs) : '',
      WORKFLOW_PR: prs ? '' : JSON.stringify(aiPr({ number: 3432, headRefOid: sha, headRefName: 'lane/3432',
        baseRefName: 'main', labels: labels.map(name => ({ name })), files,
        statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS' }],
      })),
    } });
    const recorded = readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
    return { ...result, calls: recorded,
      stderr: result.status === 0 ? result.stderr : `${result.stderr}\n${result.stdout}\n${JSON.stringify(recorded)}` };
  };

  const reportFor = (result) => {
    expect(result.status, result.stderr).toBe(0);
    expect(result.calls.filter(a => a[0] === 'pr' && ['merge', 'edit', 'comment'].includes(a[1]))).toEqual([]);
    return JSON.parse(result.stdout);
  };

  it.each([true, false])('waiver loop refuses a lapsed human clearance on a non-workflow PR (labeled=%s)', (labeled) => {
    const report = reportFor(cli({ labeled, files: ordinaryFiles,
      labels: ['ready-to-merge', 'review:accepted'], comments: [clearance(clearedSha)] }));
    expect(report.toMerge).toEqual([]);
    expect(report.skipped).toEqual([expect.objectContaining({ num: 3432,
      reason: expect.stringContaining('human clearance lapsed'), humanRequired: true })]);
  });

  it.each([true, false])('waiver loop merges a PR cleared at its live head (labeled=%s)', (labeled) => {
    const report = reportFor(cli({ labeled, files: ordinaryFiles,
      labels: ['ready-to-merge', 'review:accepted'], comments: [clearance(sha)] }));
    expect(report.toMerge).toEqual([expect.objectContaining({ num: 3432 })]);
  });

  it.each([true, false])('waiver loop keeps the accepted+changes pair mergeable and still applies the lapse (labeled=%s)', (labeled) => {
    const options = { labeled, files: ordinaryFiles, labels: ['ready-to-merge', 'review:accepted', 'review:changes'] };
    const control = reportFor(cli({ ...options, comments: [clearance(sha)] }));
    expect(control.toMerge).toEqual([expect.objectContaining({ num: 3432 })]);
    const lapsed = reportFor(cli({ ...options, comments: [clearance(clearedSha)] }));
    expect(lapsed.toMerge).toEqual([]);
    expect(lapsed.skipped).toEqual([expect.objectContaining({ num: 3432,
      reason: expect.stringContaining('human clearance lapsed'), humanRequired: true })]);
  });

  for (const labeled of [true, false]) {
    it.each([
      ['label-stripped lapse', { comments: [clearance(clearedSha)] }, /human clearance lapsed/],
      ['unreadable comments', { countMismatch: true }, /^review acceptance verification unreadable/],
      ['head moved', { viewHead: clearedSha }, new RegExp(`${sha.slice(0, 9)}.*${clearedSha.slice(0, 9)}|${clearedSha.slice(0, 9)}.*${sha.slice(0, 9)}`)],
    ])(`waiver loop refuses %s (labeled=${labeled})`, (_name, options, reason) => {
      const report = reportFor(cli({ labeled, files: ordinaryFiles, ...options }));
      expect(report.toMerge).toEqual([]);
      expect(report.skipped).toEqual([expect.objectContaining({ num: 3432, reason: expect.stringMatching(reason) })]);
    });
  }

  it.each([true, false])('holds a workflow PR in the bare loop (labeled=%s)', (labeled) => {
    const result = cli({ labeled });
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.toMerge).toEqual([]);
    expect(report.skipped).toEqual([expect.objectContaining({ num: 3432,
      reason: expect.stringContaining('human-only:'),
      humanRequired: true,
    })]);
    // This positive control also catches accidentally dropping workflowReadOptions:
    // a complete non-workflow listing must not become an unreadable-diff defer.
    const ordinary = cli({ labeled, files: [{ path: 'README.md', changeType: 'MODIFIED' }] });
    expect(ordinary.status, ordinary.stderr).toBe(0);
    expect(JSON.parse(ordinary.stdout).toMerge).toEqual([expect.objectContaining({ num: 3432 })]);
  });

  it.each([true, false])('defers a capped listing when the full read fails (labeled=%s)', (labeled) => {
    const result = cli({ labeled, files: Array.from({ length: 100 }, (_, i) => ({ path: `docs/${i}.md`, changeType: 'MODIFIED' })) });
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.toMerge).toEqual([]);
    expect(report.skipped).toEqual([expect.objectContaining({ num: 3432,
      reason: expect.stringContaining('workflow-edit change list unreadable'),
    })]);
    expect(report.reconciledLabels).toEqual([]);
  });

  it.each(['on', 'off'])('reloads policy and listing fields on both watch passes (initially %s)', (setting) => {
    const result = cli({ watch: true, setting });
    expect(result.status, result.stderr).toBe(0);
    const lines = result.stderr.split('\n').filter((line) => line.startsWith('policy · drainWorkflowEditHuman='));
    expect(lines).toHaveLength(2);
    const next = setting === 'on' ? 'off' : 'on';
    expect(lines[0]).toContain(`drainWorkflowEditHuman=${setting} (settings)`);
    expect(lines[1]).toContain(`drainWorkflowEditHuman=${next} (settings)`);
    const fields = readFileSync(join(root, 'list-fields.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(fields.map((f) => f.includes('files'))).toEqual([setting === 'on', next === 'on']);
    const passes = result.stderr.split(/── pass \d+ ──/).slice(1);
    expect(passes).toHaveLength(2);
    for (const [index, value] of [setting, next].entries()) {
      expect(passes[index]).toContain(`DRY-RUN: ${value === 'on' ? 0 : 1} AI PR(s) to merge`);
    }
  });

  it.each(['scripts/drain-gate-settings.json', 'scripts/lib/drain-workflow-edit-hold.mjs'])(
    'requires human review for policy changes to %s', (path) => {
      expect(isGateSelfPath(path)).toBe(true);
      expect(isPolicySpecPath(path)).toBe(true);
    });
});
