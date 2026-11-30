// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import evidence from './fixtures/mq-7698-suite-flake.json';
import { mqSameHeadGuard } from '../drain-queue-safety.mjs';

// Every policy and subprocess read is injected; importing this suite never reads host preferences.
vi.mock('../policy-cascade.mjs', () => ({
  cascadePolicy: (_name, _tool, { standard }) => ({ value: { ...standard }, sources: {} }),
  formatCascadeSourcesLine: () => 'fixture policy',
}));
afterEach(() => vi.restoreAllMocks());
const pure = () => import('../mq-suite-flake-proof.mjs');
const removedAt = Date.parse('2026-11-30T07:56:52Z');
const aggLog = '##[error]Unit shards did not succeed.\n##[error]Process completed with exit code 1.\n';
const queueQuery = 'query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){isInMergeQueue headRefOid}}}';
const timelineQuery = `query($owner:String!,$name:String!,$number:Int!){
      repository(owner:$owner,name:$name){pullRequest(number:$number){
        timelineItems(last:100,itemTypes:[REMOVED_FROM_MERGE_QUEUE_EVENT,ADDED_TO_MERGE_QUEUE_EVENT,HEAD_REF_FORCE_PUSHED_EVENT]){
          pageInfo{hasPreviousPage}
          nodes{__typename
            ... on RemovedFromMergeQueueEvent{reason createdAt beforeCommit{oid parents(first:2){nodes{oid}}}}
            ... on AddedToMergeQueueEvent{createdAt}
            ... on HeadRefForcePushedEvent{createdAt beforeCommit{oid} afterCommit{oid}}
          }
        }
      }}
    }`;
const pull = fields => ({ data: { repository: { pullRequest: fields } } });

function setup() {
  const f = structuredClone(evidence);
  // The captured artifacts retained file identities and totals, but trimmed most
  // assertions. Construct complete assertion lists for gate-path tests; never
  // present these synthetic assertions as part of the historical capture.
  for (const report of Object.values(f.reports)) {
    const retained = report.testResults.reduce((total, result) => total + result.assertionResults.length, 0);
    const other = report.testResults.find(result => !result.name.endsWith('/' + f.file) && result.name !== f.file);
    other.assertionResults = Array.from({ length: report.numTotalTests - retained }, () => ({ status: 'passed' }));
  }
  const check = (id, name, run, sha, conclusion) => ({ id, name, status: 'completed', conclusion,
    head_sha: sha, output: { title: '', summary: '' },
    details_url: `https://github.com/${f.repo}/actions/runs/${run}/job/${id}` });
  f.checks = [check(f.job, 'test-shard (7)', f.mqRun, f.oid, 'failure'),
    check(f.job + 1, 'test', f.mqRun, f.oid, 'failure'), check(f.job + 2, 'coverage-merge', f.mqRun, f.oid, 'failure')];
  f.headChecks = f.checks.map((c, i) => check(100 + i, c.name, f.headRun, f.head, 'success'));
  f.jobs = Object.fromEntries([...f.checks, ...f.headChecks].map(c => [c.id,
    { ...c, run_id: c.head_sha === f.head ? f.headRun : f.mqRun }]));
  f.logs = { [f.job]: f.log, [f.job + 1]: aggLog, [f.job + 2]: aggLog };
  f.events = [{ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-30T07:33:11Z' },
    { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-30T07:56:52Z',
      beforeCommit: { oid: f.oid, parents: { nodes: [{ oid: f.prior }, { oid: f.head }] } } }];
  f.live = { headRefOid: f.head, mergeStateStatus: 'CLEAN' };
  f.mainRuns = [{ id: f.mainRun, path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push',
    status: 'completed', conclusion: 'success', head_sha: f.mainSha,
    created_at: '2026-11-30T09:11:00Z', updated_at: '2026-11-30T09:40:00Z' }];
  f.headInfo = { ...f.runInfo.head };
  f.mqInfo = { ...f.runInfo.mq };
  f.artifacts = Object.fromEntries(['mq', 'head', 'main'].map(k => [f[k + 'Run'], {
    total_count: 1, artifacts: [{ id: f[k + 'Artifact'], name: 'timing-unit-7', expired: false,
      workflow_run: { id: f[k + 'Run'], head_sha: k === 'mq' ? f.oid : k === 'head' ? f.head : f.mainSha } }],
  }]));
  f.quarantine = { ok: false, error: 'fixture no quarantine' };
  f.calls = [];
  f.unrecorded = [];
  f.guard = () => {
    // Exact argv table, rebuilt after each fixture mutation. Unknown IO always throws.
    const records = new Map();
    const add = (args, value) => records.set(JSON.stringify(['gh', ...args]), value);
    const api = (endpoint, value) => add(['api', endpoint], value);
    const [owner, name] = f.repo.split('/');
    add(['api', 'graphql', '-f', `query=${queueQuery}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${f.pr}`], pull({ isInMergeQueue: false, headRefOid: f.head }));
    add(['api', 'graphql', '-f', `query=${timelineQuery}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${f.pr}`], pull({ timelineItems: { nodes: f.events, pageInfo: { hasPreviousPage: false } } }));
    add(['pr', 'view', String(f.pr), '--repo', f.repo, '--json', 'mergeStateStatus,headRefOid'], f.live);
    for (const [sha, checks] of [[f.oid, f.checks], [f.head, f.headChecks]]) {
      for (let i = 0; i < Math.ceil(checks.length / 100); i++) api(`repos/${f.repo}/commits/${sha}/check-runs?filter=all&per_page=100&page=${i + 1}`,
        { total_count: checks.length, check_runs: checks.slice(i * 100, (i + 1) * 100) });
    }
    for (const [id, job] of Object.entries(f.jobs)) api(`repos/${f.repo}/actions/jobs/${id}`, job);
    for (const [id, log] of Object.entries(f.logs)) add(['api', '--allow-escape-sequences', `repos/${f.repo}/actions/jobs/${id}/logs`], log);
    const main = `repos/${f.repo}/actions/workflows/ci.yml/runs?branch=main&event=push`;
    api(`${main}&per_page=100`, { total_count: f.mainRuns.length, workflow_runs: f.mainRuns });
    api(`${main}&status=completed&created=<${new Date(removedAt).toISOString()}&per_page=100`, { total_count: 0, workflow_runs: [] });
    api(`repos/${f.repo}/git/ref/heads/main`, { object: { sha: f.currentMain ?? f.mainSha } });
    api(`repos/${f.repo}/actions/runs/${f.headRun}`, f.headInfo);
    api(`repos/${f.repo}/actions/runs/${f.mqRun}`, f.mqInfo);
    for (const [run, list] of Object.entries(f.artifacts)) {
      api(`repos/${f.repo}/actions/runs/${run}/artifacts?name=timing-unit-7&per_page=100`, list);
      for (const a of list.artifacts) api(`repos/${f.repo}/actions/artifacts/${a.id}/zip`, Buffer.from(`artifact:${a.id}`));
    }
    const exec = vi.fn((cmd, args, opts) => {
      f.calls.push([cmd, ...args]);
      expect(opts.timeout).toBeGreaterThan(0);
      expect(opts.maxBuffer).toBeGreaterThan(0);
      if (cmd === 'funzip' && args.length === 0) {
        const token = String(opts.input);
        const id = /^artifact:(\d+)$/.exec(token)?.[1];
        if (!id || !Object.hasOwn(f.reports, id)) throw new Error('fixture unknown archive');
        return JSON.stringify(f.reports[id]);
      }
      const key = JSON.stringify([cmd, ...args]);
      if (!records.has(key)) { f.unrecorded.push(key); throw new Error(`unrecorded fixture call ${key}`); }
      const value = records.get(key);
      if (value instanceof Error) throw value;
      return Buffer.isBuffer(value) ? value : typeof value === 'string' ? value : JSON.stringify(value);
    });
    f.lines = [];
    return mqSameHeadGuard({ repo: f.repo, pr: f.pr, head: f.head, now: f.now, exec,
      dryRun: true, readFreeze: () => { throw new Error('fixture freeze must not be consulted'); },
      quarantine: { readList: () => f.quarantine, now: () => f.now }, log: l => f.lines.push(l) });
  };
  return f;
}
const entry = (f, kind) => f.reports[f[kind + 'Artifact']].testResults.find(e => e.name === f.file || e.name.endsWith('/' + f.file));
const changeLog = (f, fn) => { f.logs[f.job] = fn(f.logs[f.job]); };
function held(f) {
  expect(f.guard().hold).toBe(true);
  expect(f.lines.join('\n')).not.toMatch(/failed_checks flake retry/);
  expect(f.unrecorded).toEqual([]);
}

it("replays #7698's captured identities and log with constructed complete reports: a listed suite-load flake gets the head's one flake retry", () => {
  const f = setup();
  expect(f.guard().hold).toBe(false);
  expect(f.lines.join('\n')).toMatch(/^mq-same-head-retry: #7698 head b59aba9e76eb3a64e7e344e81416b322d3965c56 — failed_checks flake retry 1\/1/m);
  expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(3);
  expect(f.unrecorded).toEqual([]);
});

const logNegatives = [
  ['failed twice', s => s.replace('1 failed | 205 passed (206)', '1 failed | 1 failed (2)')],
  ['wrong file total', s => s.replace('205 passed (206)', '205 passed (207)')],
  ['Tests failed group', s => s.replace('15091 passed | 7 skipped (15098)', '15091 passed | 1 failed (15092)')],
  ['Tests todo group', s => s.replace('7 skipped', '7 todo')],
  ['wrong test total', s => s.replace('(15098)', '(15099)')],
  ['second Test Files line', s => s + ' Test Files  1 failed | 205 passed (206)\n'],
  ['suite header extra text', s => s.replace(/(⎯+ Failed Suites 1 ⎯+)/, '$1 extra')],
  ['missing total', s => s.replace(' (15098)', '')],
  ['unsafe count', s => s.replace('15091 passed', '9007199254740992 passed')],
  ['two Failed Suites headers', s => s.replace('Failed Suites 1', 'Failed Suites 1 ⎯\n⎯ Failed Suites 1')],
  ['Failed Suites 2', s => s.replace('Failed Suites 1', 'Failed Suites 2')],
  ['bracket path mismatch', s => s.replace(`[ ${evidence.file} ]`, '[ other.test.mjs ]')],
  ['Tests 1 failed', s => s.replace('Tests  15091 passed', 'Tests  1 failed | 15091 passed')],
  ['no passed summary', s => s.replace(/^.*Tests  15091 passed.*\n/m, '')],
  ['zero passed tests', s => s.replace('15091 passed', '0 passed')],
  ['duplicate passed summary', s => s + ' Tests 2 passed\n'],
  ['named FAIL in job', s => s.replace(' Test Files', ` FAIL  ${evidence.file} > a case\n Test Files`)],
  ['Failed Tests header', s => s + '⎯ Failed Tests 1 ⎯\n'],
  ['Unhandled Errors', s => s + 'Unhandled Errors\n'],
  ['Errors summary', s => s + ' Errors 1 error\n'],
  ['extra error after summary', s => s + '##[error]another failure\n'],
  ['no Error prefix', s => s.replace('Error: ', '')],
  ['no exit line', s => s.replace('##[error]Process completed with exit code 1.\n', '')],
  ['wrong Test Files count', s => s.replace('Test Files  1 failed', 'Test Files  2 failed')],
];
describe('suite log shape refuses incomplete or ambiguous evidence', () => {
  it.each(logNegatives)('%s', (_name, mutate) => { const f = setup(); changeLog(f, mutate); held(f); });
  it('normalizes timestamp, ANSI, trailing whitespace and report message trim', () => {
    const f = setup();
    changeLog(f, s => s.split('\n').map(l => `2026-11-30T07:50:00.000Z \x1b[31m${l}\x1b[0m  `).join('\n'));
    entry(f, 'mq').message = ` \n${f.message}\n `;
    expect(f.guard().hold).toBe(false);
  });
});

const signatureNegatives = [
  ['unlisted file', f => { const old = f.file; f.file = 'scripts/__tests__/another.test.mjs'; changeLog(f, s => s.replaceAll(old, f.file)); for (const r of Object.values(f.reports)) r.testResults.find(e => e.name.endsWith('/' + old)).name = f.file; }],
  ['resolve import', f => { f.message = 'Failed to resolve import "./x.mjs"'; }],
  ...['stat', 'lstat', 'scandir'].map(syscall => [syscall, f => { f.message = f.message.replace('open ', `${syscall} `); }]),
  ['outside conveyor', f => { f.message = f.message.replace('/scripts/conveyor/', '/scripts/other/'); }],
  ['not uuid', f => { f.message = f.message.replace('e6be0235-7e86-4f90-bb17-82ad88c87ca0', 'not-a-uuid'); }],
  ['expired', f => { f.now = Date.parse('2026-12-14T00:00:00Z'); }],
];
it.each(signatureNegatives)('holds for signature %s', (_name, mutate) => {
  const f = setup(); mutate(f);
  if (f.message !== evidence.message) { changeLog(f, s => s.replace(evidence.message, f.message)); entry(f, 'mq').message = f.message; }
  held(f);
});

it.each([
  ['log/report differ', f => { entry(f, 'mq').message += ' extra'; }],
  ['missing artifact', f => { f.artifacts[f.mqRun].artifacts = []; }],
  ['expired artifact', f => { f.artifacts[f.mqRun].artifacts[0].expired = true; }],
  ['ambiguous artifact', f => { f.artifacts[f.mqRun].artifacts.push(structuredClone(f.artifacts[f.mqRun].artifacts[0])); }],
  ['wrong commit', f => { f.artifacts[f.mqRun].artifacts[0].workflow_run.head_sha = f.prior; }],
  ['wrong run', f => { f.artifacts[f.mqRun].artifacts[0].workflow_run.id++; }],
  ['MQ file passed', f => { entry(f, 'mq').status = 'passed'; }],
  ['MQ assertions', f => { entry(f, 'mq').assertionResults = [{ status: 'passed' }]; }],
  ['second failed MQ entry', f => { f.reports[f.mqArtifact].testResults.push({ name: 'other.test.mjs', status: 'failed', assertionResults: [] }); }],
  ['missing report message', f => { delete entry(f, 'mq').message; }],
  ['non-string report message', f => { entry(f, 'mq').message = 7; }],
  ['relative and absolute MQ entry', f => { f.reports[f.mqArtifact].testResults.push({ ...entry(f, 'mq'), name: `/work/${f.file}` }); }],
  ['unreadable shard log', f => { f.logs[f.job] = new Error('fixture timeout'); }],
])('holds for %s', (_name, mutate) => { const f = setup(); mutate(f); held(f); });

for (const kind of ['head', 'main']) {
  it.each([
    ['file missing', f => { f.reports[f[kind + 'Artifact']].testResults = []; }],
    ['duplicate file', f => { f.reports[f[kind + 'Artifact']].testResults.push({ ...entry(f, kind) }); }],
    ['relative and absolute copies', f => { f.reports[f[kind + 'Artifact']].testResults.push({ ...entry(f, kind), name: `/work/${f.file}` }); }],
    ['file failed', f => { entry(f, kind).status = 'failed'; }],
    ['all skipped', f => { entry(f, kind).assertionResults = [{ status: 'skipped' }]; }],
    ['passed file with failed assertion', f => { entry(f, kind).assertionResults.push({ status: 'failed' }); }],
    ['non-object assertion', f => { entry(f, kind).assertionResults.push(null); }],
    ['non-string assertion status', f => { entry(f, kind).assertionResults.push({ status: 7 }); }],
    ['missing assertion status', f => { entry(f, kind).assertionResults.push({}); }],
    ['assertions not array', f => { entry(f, kind).assertionResults = {}; }],
  ])(`holds for ${kind} %s`, (_name, mutate) => { const f = setup(); mutate(f); held(f); });
}

it.each([
  ['main before removal', f => { f.mainRuns[0].created_at = '2026-11-30T07:00:00Z'; }],
  ['stale main on old HEAD', f => { f.now += 3 * 3600000; f.currentMain = f.prior; }],
  ['main red', f => { f.mainRuns[0].conclusion = 'failure'; }],
  ['PR not CLEAN', f => { f.live.mergeStateStatus = 'BLOCKED'; }],
  ['second removal', f => { f.events.push(structuredClone(f.events[1])); }],
  ['re-add', f => { f.events.push({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-30T10:00:00Z' }); }],
  ['no successful head shard', f => { f.headChecks = f.headChecks.slice(1); }],
  ['newer head failure', f => { f.headChecks[0].completed_at = '2026-11-30T07:00:00Z'; f.headChecks.push({ ...f.headChecks[0], id: 200, conclusion: 'failure', completed_at: '2026-11-30T08:00:00Z' }); }],
  ['head workflow identity', f => { f.headInfo.path = '.github/workflows/other.yml'; }],
  ['head run SHA identity', f => { f.headInfo.head_sha = f.prior; }],
  ['head job run identity', f => { f.jobs[100].run_id++; }],
  ['head job name identity', f => { f.jobs[100].name = 'other'; }],
  ['head job SHA identity', f => { f.jobs[100].head_sha = f.prior; }],
  ['zero unit jobs', f => { f.checks = f.checks.slice(1); }],
])('preserves existing gate: %s', (_name, mutate) => { const f = setup(); mutate(f); held(f); });
it('preserves the stale-main exception for the newest run on current main HEAD', () => {
  const f = setup(); f.now += 3 * 3600000; expect(f.guard().hold).toBe(false);
});

// Spend the real shared budget using bounded check pagination and aggregate reads.
function spend(f, pages, aggregates, headPages = 1) {
  const agg = f.checks[1];
  f.checks = [f.checks[0]];
  for (let i = 0; i < aggregates; i++) {
    const c = { ...agg, id: 1000 + i, details_url: agg.details_url.replace(/job\/\d+$/, `job/${1000 + i}`) };
    f.checks.push(c); f.jobs[c.id] = { ...c, run_id: f.mqRun }; f.logs[c.id] = aggLog;
  }
  const fill = (checks, count, base) => { const initial = checks.length; for (let i = initial; i < count; i++) checks.push({ id: base + i, name: 'unrelated', status: 'completed', conclusion: 'success' }); };
  fill(f.checks, (pages - 1) * 100 + f.checks.length, 20000);
  fill(f.headChecks, (headPages - 1) * 100 + f.headChecks.length, 30000);
}
it.each([
  ['11 failed jobs', 1, 10, 1, 0],
  ['budget 4 at entry', 5, 9, 1, 0],
  ['reserve before MQ run identity', 4, 8, 2, 0],
  ['reserve before MQ report', 3, 8, 2, 0],
  ['reserve before head report', 1, 8, 2, 1],
  ['reserve before main report', 1, 7, 1, 2],
])('preserves %s', (_name, pages, aggregates, headPages, reads) => {
  const f = setup(); spend(f, pages, aggregates, headPages); held(f);
  expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(reads);
});

it('preserves quarantine rejection of the captured load-only summary', () => {
  const f = setup(); f.quarantine = { ok: true, list: { version: 1, mode: 'quarantine', entries: [
    { test: f.file, brokenSha: f.prior, owner: 'fixture', reason: 'fixture', addedAt: f.now - 1000, expiresAt: f.now + 3600000 },
  ] } };
  f.live.mergeStateStatus = 'BLOCKED'; held(f);
});
it('preserves whole-file quarantine coverage when the existing named-count summary passes', () => {
  const f = setup(); f.quarantine = { ok: true, list: { version: 1, mode: 'quarantine', entries: [
    { test: f.file, brokenSha: f.prior, owner: 'fixture', reason: 'fixture', addedAt: f.now - 1000, expiresAt: f.now + 3600000 },
  ] } };
  changeLog(f, s => s.replace('Tests  15091 passed', 'Tests  1 failed | 15091 passed'));
  expect(f.guard().hold).toBe(false);
  expect(f.lines.join('\n')).toMatch(/quarantine retry 1\/1/);
});

describe('pure suite-load proof', () => {
  it('pins the frozen code-owned signature including exact regex', async () => {
    const { MQ_SUITE_FLAKE_SIGNATURES: list } = await pure();
    expect(Object.isFrozen(list)).toBe(true); expect(list).toHaveLength(1); expect(Object.isFrozen(list[0])).toBe(true);
    expect(list[0].file).toBe(evidence.file);
    expect(list[0].expires).toBe('2026-12-14T00:00:00Z');
    expect(list[0].owner).toBe('DEFLAKE-BOUNDARY-MUTANT-TEMP');
    expect(list[0].message.source).toBe(/^ENOENT: no such file or directory, open '\/[^'\n]*\/scripts\/conveyor\/[a-z0-9-]+\.boundary-mutant-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mjs'$/.source);
  });
  it('matches exactly one unexpired entry and rejects invalid time/expiry and ambiguity', async () => {
    const { matchSuiteFlake: match, signatureActive, MQ_SUITE_FLAKE_SIGNATURES: list } = await pure();
    expect(match(evidence.file, evidence.message, evidence.now)).toBe(list[0]);
    for (const expires of ['invalid', '2026-11-30T00:00:00Z'])
      expect(signatureActive({ ...list[0], expires }, evidence.now)).toBe(false);
    expect(match(evidence.file, evidence.message, Date.parse(list[0].expires))).toBeNull();
    expect(match(evidence.file, evidence.message, NaN)).toBeNull();
    expect(signatureActive({}, evidence.now)).toBe(false);
    expect(match.length).toBe(3);
  });
  it('parses the real log block', async () => {
    expect((await pure()).suiteLogShape(evidence.log)).toEqual({ file: evidence.file, message: evidence.message, files: 206, tests: 15098 });
  });
  it.each(logNegatives)('pure log refuses %s', async (_name, mutate) => {
    expect((await pure()).suiteLogShape(mutate(evidence.log))).toBeNull();
  });
  it('allows skipped/pending/todo beside a passed assertion, and absolute report paths', async () => {
    const { fileWholePassed, fileLoadFailedOnly } = await pure(); const f = setup();
    entry(f, 'head').name = `/work/${f.file}`;
    entry(f, 'head').assertionResults.push(...['skipped', 'pending', 'todo'].map(status => ({ status })));
    expect(fileWholePassed(f.reports[f.headArtifact], f.file)).toBe(true);
    expect(fileLoadFailedOnly(f.reports[f.mqArtifact], f.file, f.message)).toBe(true);
    for (const malformed of [null, {}, { testResults: [null] }]) {
      expect(fileWholePassed(malformed, f.file)).toBe(false);
      expect(fileLoadFailedOnly(malformed, f.file, f.message)).toBe(false);
    }
  });
});

it('production matcher receives only file, message and clock, with no configurable list', async () => {
  const proof = await pure(); const spy = vi.spyOn(proof, 'matchSuiteFlake'); const f = setup();
  expect(f.guard().hold).toBe(false);
  expect(spy).toHaveBeenCalledWith(f.file, f.message, f.now);
  expect(spy.mock.calls.every(args => args.length === 3)).toBe(true);
});
it('refuses two suite-covered jobs after both have passed the complete suite callback', async () => {
  const proof = await pure(); const passed = vi.spyOn(proof, 'fileWholePassed'); const f = setup();
  const c = { ...f.checks[0], id: f.job + 3, details_url: f.checks[0].details_url.replace(/job\/\d+$/, `job/${f.job + 3}`) };
  f.checks.splice(1, 0, c); f.jobs[c.id] = { ...c, run_id: f.mqRun }; f.logs[c.id] = f.logs[f.job];
  held(f);
  // Two head and two main successes prove neither callback was short-circuited by identity/shard evidence.
  expect(passed).toHaveBeenCalledTimes(4);
  expect(passed.mock.results.every(r => r.value === true)).toBe(true);
});
it('preserves attempts.reason even with otherwise complete listed-suite proof', async () => {
  const reruns = await import('../drain-mq-flake-rerun.mjs');
  vi.spyOn(reruns, 'inspectMqReruns').mockImplementation(({ checks }) => ({ checks, confirmed: false,
    candidates: [], reason: 'fixture refused attempt chain' }));
  const f = setup(); held(f);
  expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(0);
});

describe('suite-load audit regressions', () => {
  it.each([
    '15091 passed | 1 failed | 7 skipped (15099)',
    '15091 passed | unreadable (15098)',
    '15091 passed | 7 skipped (15097)',
    '15091 passed\n      Tests unreadable',
  ])('holds for contradictory or unparseable Tests summary: %s', async summary => {
    const f = setup();
    changeLog(f, s => s.replace('15091 passed | 7 skipped (15098)', summary));
    expect((await pure()).suiteLogShape(f.logs[f.job])).toBeNull();
    held(f);
  });

  for (const kind of ['mq', 'head', 'main']) {
    it.each(['unknown', ''])('holds for %s file status elsewhere in the ' + kind + ' report', async status => {
      const f = setup();
      const report = f.reports[f[kind + 'Artifact']];
      report.testResults.push({ name: 'other.test.mjs', status, assertionResults: [] });
      const proof = await pure();
      expect(kind === 'mq' ? proof.fileLoadFailedOnly(report, f.file, f.message)
        : proof.fileWholePassed(report, f.file)).toBe(false);
      held(f);
    });
  }
  for (const kind of ['head', 'main']) {
    it('holds for another failed file in the ' + kind + ' whole-file pass report', async () => {
      const f = setup();
      const report = f.reports[f[kind + 'Artifact']];
      report.testResults.push({ name: 'other.test.mjs', status: 'failed', assertionResults: [] });
      expect((await pure()).fileWholePassed(report, f.file)).toBe(false);
      held(f);
    });
    it.each(['unknown', ''])('holds for %s assertion status in the ' + kind + ' whole-file pass report', async status => {
      const f = setup();
      entry(f, kind).assertionResults.push({ status });
      expect((await pure()).fileWholePassed(f.reports[f[kind + 'Artifact']], f.file)).toBe(false);
      held(f);
    });
  }

  it.each([
    ['mismatched', f => { f.jobs[f.job].run_id++; }],
    ['missing job run_id', f => { delete f.jobs[f.job].run_id; }],
    ['missing URL run id', f => { f.checks[0].details_url = f.checks[0].details_url.replace(`/runs/${f.mqRun}/`, '/runs/'); }],
  ])('holds for %s merge-group job run identity', (_name, mutate) => {
    const f = setup();
    mutate(f);
    held(f);
    expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(0);
  });
});


it('replays the raw captured log including post-#7706 overlong stdout', async () => {
  const f = setup();
  f.logs[f.job] = evidence.overlongLine + '\n' + evidence.rawLog;
  expect(f.guard().hold).toBe(false);
  expect(f.lines.join('\n')).toMatch(/failed_checks flake retry 1\/1/);
  expect((await pure()).suiteLogShape(evidence.rawLog)).toEqual({ file: f.file, message: f.message, files: 206, tests: 15098 });
  expect(f.unrecorded).toEqual([]);
});

it.each([
  ['workflow', f => { f.mqInfo.path = '.github/workflows/other.yml'; }],
  ['event', f => { f.mqInfo.event = 'pull_request'; }],
  ['SHA', f => { f.mqInfo.head_sha = f.prior; }],
  ['id', f => { f.mqInfo.id++; }],
  ['missing run', f => { f.mqInfo = null; }],
  ['unreadable run', f => { f.mqInfo = new Error('fixture timeout'); }],
])('refuses merge-group run with wrong or unreadable %s', (_name, mutate) => {
  const f = setup(); mutate(f); held(f);
  expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(0);
});

const reportNegatives = kind => [
  ['success contradictory', r => { r.success = kind === 'mq'; }],
  ['failed tests', r => { r.numFailedTests = 1; }],
  ['failed suites', r => { r.numFailedTestSuites = kind === 'mq' ? 2 : 1; }],
  ['missing success', r => { delete r.success; }],
  ['string failed count', r => { r.numFailedTests = '0'; }],
  ['missing suite count', r => { delete r.numFailedTestSuites; }],
  ['unsafe suite count', r => { r.numFailedTestSuites = Number.MAX_SAFE_INTEGER + 1; }],
  ['another passed file with failed assertion', r => { r.testResults[0].assertionResults = [{ status: 'failed' }]; }],
  ['another file with unknown status', r => { r.testResults[0].status = 'weird'; }],
  ['another file with unknown assertion', r => { r.testResults[0].assertionResults = [{ status: 'weird' }]; }],
  ['another failed file', r => { r.testResults[0].status = 'failed'; }],
  ['another file with missing assertions', r => { delete r.testResults[0].assertionResults; }],
  ['another file with non-object assertion', r => { r.testResults[0].assertionResults = [null]; }],
  ...(kind === 'mq' ? [
    ['file total mismatch', r => { r.testResults.pop(); }],
    ['test total mismatch', r => { r.numTotalTests++; }],
    ['string test total', r => { r.numTotalTests = '15098'; }],
  ] : []),
];
describe('strict suite-flake audit proof', () => {
  const completeReport = kind => {
    const failed = kind === 'mq';
    const total = failed ? 2 : 51;
    return {
      success: !failed,
      numTotalTestSuites: 2, numPassedTestSuites: failed ? 1 : 2,
      numFailedTestSuites: failed ? 1 : 0, numPendingTestSuites: 0,
      numTotalTests: total, numPassedTests: total, numFailedTests: 0,
      numPendingTests: 0, numTodoTests: 0,
      testResults: [
        { name: evidence.file, status: failed ? 'failed' : 'passed', message: failed ? evidence.message : '',
          assertionResults: failed ? [] : Array.from({ length: 49 }, () => ({ status: 'passed' })) },
        { name: 'fixture/other.test.mjs', status: 'passed', message: '',
          assertionResults: [{ status: 'passed' }, { status: 'skipped' }] },
      ],
    };
  };
  const proves = async (report, kind) => {
    const proof = await pure();
    return kind === 'mq' ? proof.fileLoadFailedOnly(report, evidence.file, evidence.message)
      : proof.fileWholePassed(report, evidence.file);
  };
  const completeReplay = () => {
    // Constructed report contents, not a claim that the trimmed #7698 captures are complete.
    const f = setup();
    f.reports[f.mqArtifact] = completeReport('mq');
    f.reports[f.headArtifact] = completeReport('head');
    f.reports[f.mainArtifact] = completeReport('head');
    changeLog(f, log => log.replace('1 failed | 205 passed (206)', '1 failed | 1 passed (2)')
      .replace('15091 passed | 7 skipped (15098)', '1 passed | 1 skipped (2)'));
    return f;
  };

  it('retries with complete constructed reports bound to the captured run identities', () => {
    const f = completeReplay();
    expect(f.guard().hold).toBe(false);
    expect(f.lines.join('\n')).toMatch(/failed_checks flake retry 1\/1/);
    expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(3);
    expect(f.unrecorded).toEqual([]);
  });

  it('holds for a trimmed head after reading a complete MQ report', () => {
    const f = completeReplay();
    f.reports[f.headArtifact].testResults = [entry(f, 'head')];
    held(f);
    expect(f.calls.filter(c => c.at(-1)?.endsWith('/zip'))).toHaveLength(2);
  });

  for (const kind of ['mq', 'head']) {
    it(`accepts complete ${kind} assertion counts using Vitest's skipped-test accounting`, async () => {
      expect(await proves(completeReport(kind), kind)).toBe(true);
    });

    it.each([
      ['a removed file', report => { report.testResults.pop(); }],
      ['removed assertions', report => { report.testResults[1].assertionResults.pop(); }],
      ['internally consistent but overstated totals', report => { report.numTotalTests++; report.numPassedTests++; }],
    ])(`refuses ${kind} assertion-count mismatch from %s`, async (_name, mutate) => {
      const report = completeReport(kind);
      mutate(report);
      expect(await proves(report, kind)).toBe(false);
    });

    it.each(['pending', 'todo'])(`refuses ${kind} assertion status %s concealed by zero aggregates`, async status => {
      const report = completeReport(kind);
      report.testResults[1].assertionResults[0].status = status;
      expect(await proves(report, kind)).toBe(false);
    });
  }

  it.each(['skipped', 'pending', 'todo'])('refuses a target %s assertion even with matching test totals', async status => {
    const report = completeReport('head');
    report.testResults[0].assertionResults.push({ status });
    report.numTotalTests++;
    report.numPassedTests++;
    expect(await proves(report, 'head')).toBe(false);
  });

  it('refuses the auditor\'s 15098-pending report with zero passed tests and suites', async () => {
    const f = setup();
    const report = f.reports[f.headArtifact];
    report.numPassedTests = 0;
    report.numPendingTests = 15098;
    report.numPassedTestSuites = 0;
    report.numPendingTestSuites = report.numTotalTestSuites;
    expect((await pure()).fileWholePassed(report, f.file)).toBe(false);
    held(f);
  });

  it('refuses the auditor\'s trimmed head report whose entries do not account for its totals', async () => {
    const f = setup();
    const report = f.reports[f.headArtifact];
    report.testResults = [entry(f, 'head')];
    expect((await pure()).fileWholePassed(report, f.file)).toBe(false);
    held(f);
  });

  it('refuses the auditor\'s single passed assertion instead of all 49 expected target tests', async () => {
    const f = setup();
    entry(f, 'head').assertionResults = entry(f, 'head').assertionResults.slice(0, 1);
    expect((await pure()).fileWholePassed(f.reports[f.headArtifact], f.file)).toBe(false);
    held(f);
  });

  it('refuses the auditor\'s contradictory 49 tests target progress line', async () => {
    const f = setup();
    changeLog(f, log => log.replace('(0 test)', '(49 tests)'));
    expect((await pure()).suiteLogShape(f.logs[f.job])).toBeNull();
    held(f);
  });
});

for (const kind of ['mq', 'head', 'main']) {
  it.each(reportNegatives(kind))(`refuses ${kind} whole-report inconsistency: %s`, async (_name, mutate) => {
    const f = setup(); const report = f.reports[f[kind + 'Artifact']]; mutate(report);
    const proof = await pure();
    expect(kind === 'mq' ? proof.fileLoadFailedOnly(report, f.file, f.message, 206, 15098)
      : proof.fileWholePassed(report, f.file)).toBe(false);
    held(f);
  });
}
