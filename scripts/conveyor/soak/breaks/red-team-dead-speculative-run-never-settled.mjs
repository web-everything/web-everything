/** Dead speculative owner replay. All evidence, processes, clock and paths are fixtures. */
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
export async function deadRunFixture({ sourceRoot = ROOT, tempRoot = process.env.TMPDIR,
  now = Date.parse('2026-11-30T17:00:00Z'), pr = 7629 } = {}) {
  const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
  const sweep = await load('scripts/conveyor/pr-stall-sweep.mjs');
  const evidence = await load('scripts/lib/drain-red-team-evidence.mjs');
  const { newRunRecord } = await load('scripts/operations/run-store.mjs');
  const root = fs.mkdtempSync(join(tempRoot, 'dead-speculative-'));
  const env = { WE_SHARED_RUNS_DIR: join(root, 'runs'), OPERATION_RUNS_DIR: join(root, 'runs'), WE_RED_TEAM_STATUS_LABELS: '0' };
  const { CONSTELLATION_REPOS, DEFAULT_REPO_KEY } = await load('scripts/lib/constellation-repos.mjs');
  const repo = CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug, head = 'a'.repeat(40);
  const key = { repo, pr, head, env }, dir = join(root, 'pr-stall-sweep');
  fs.mkdirSync(env.OPERATION_RUNS_DIR); fs.mkdirSync(dir);
  fs.mkdirSync(evidence.redTeamStatusDir(env), { recursive: true });
  const path = join(evidence.redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
  const run = { ...newRunRecord({ id: `review-pr-${pr}`, op: 'review-pr', input: { repo, pr } }),
    findings: { read: { netBasis: { rev: head } }, confirm: 'changes' }, verdict: { verdict: 'changes' },
    pending: { kind: 'effect', step: 'record', stepIndex: 1 }, effects: [{ key: 'fixture-label-swap', type: 'review.label-swap', status: 'failed', stepIndex: 1, index: 0 }],
    stepTimings: [{ step: 'read', stepIndex: 0, startedAt: new Date(now - 100 * 60_000).toISOString() }] };
  fs.writeFileSync(join(env.OPERATION_RUNS_DIR, `${run.id}.json`), JSON.stringify(run));
  const status = { repo, pr, head, status: 'running', result: null, pid: 12345,
    host: 'fixture-host', pidNamespace: 'fixture-ns', pidStart: 'fixture-start', loopPayload: run };
  const put = (patch = {}, ageMs = 90 * 60_000) => {
    fs.writeFileSync(path, JSON.stringify({ ...status, ...patch }));
    fs.utimesSync(path, (now - ageMs) / 1000, (now - ageMs) / 1000);
  };
  put();
  const old = new Date(now - 180 * 60_000).toISOString();
  const row = { repo, number: pr, headRefOid: head, title: 'stranded speculation', state: 'OPEN', body: '', isDraft: false,
    updatedAt: old, createdAt: old, headCommittedAt: old, labels: ['review:changes', 'red-team:pending'],
    labelEvents: [], comments: [], statusCheckRollup: [] };
  const witness = { ok: false, reason: 'review-unfinished', settleBounds: {
    unfinishedUndecided: false, unfinishedHit: { id: run.id, run, at: now - 90 * 60_000 } } };
  const options = { now, env, dir, force: true, log: () => {},
    confirmedBreaks: () => ({ value: {}, source: {} }), judgeSettings: () => ({ maxGrants: 2, line: 'fixture' }),
    settings: { value: { ...sweep.STALL_SWEEP_DEFAULTS, mode: 'shadow', actionModes: { 'restart-red-team': 'on' } }, sources: {}, errors: [] },
    read: () => ({ now, prs: [row], liveJobs: [], drainSkips: [], unreadable: [], stalledAfterMinutes: 45, stalledAfterSource: 'fixture' }),
    gh: () => { throw Error('unexpected GitHub access'); }, readFiles: () => ['scripts/example.mjs'],
    readWitness: () => witness, readReviewRuns: () => [run], readLiveJobs: () => '123 00:00 ps -axo pid,etime,command',
    readPrFacts: () => ({ head, labels: row.labels }),
    probe: { host: 'fixture-host', namespace: 'fixture-ns', isAlive: () => false, readPidStart: () => 'fixture-start' },
    settleDeadRun: async args => {
      const { settleDeadRedTeamRun } = await load('scripts/lib/red-team-dead-run-settle.mjs');
      const outcome = settleDeadRedTeamRun({ ...args, record: (input, opts) => evidence.recordRedTeamStatus(input, {
        ...opts, host: 'fixture-host', namespace: 'fixture-ns', readPidStart: () => 'fixture-start',
        log: () => {}, postCheckRun: () => { throw Error('fixture publication unavailable'); }, postPublicationHold: () => ({}), gh: () => { throw Error('fixture GitHub unavailable'); } }) });
      // The real writer updates mtime with the host clock; subsequent passes use the fixture clock.
      fs.utimesSync(path, now / 1000, now / 1000);
      return outcome;
    },
    dispatchRestart: () => { throw Error('settle must never dispatch'); },
  };
  const records = () => sweep.readAuditHistory(dir).records;
  return { root, key, dir, path, run, status, put, row, witness, options, records,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
export default {
  id: 'red-team-dead-speculative-run-never-settled', title: 'dead non-owed speculation settles with durable receipts',
  card: 'REDTEAM-RUNNING-NO-PROCESS', fixedBy: { sha: 'REDTEAM-RUNNING-NO-PROCESS', where: 'pr-stall-sweep' },
  fixPresent: root => fs.readFileSync(join(root, 'scripts/conveyor/pr-stall-sweep.mjs'), 'utf8').includes('settle-dead-red-team-run'),
  async run(options = {}) {
    const f = await deadRunFixture(options);
    try {
      const { runStallSweep } = await import(pathToFileURL(join(options.sourceRoot ?? ROOT, 'scripts/conveyor/pr-stall-sweep.mjs')).href);
      f.options.settings.value.actionModes = { 'restart-red-team': 'shadow' };
      await runStallSweep(f.options);
      const shadow = JSON.parse(fs.readFileSync(f.path, 'utf8'));
      f.options.settings.value.actionModes = { 'restart-red-team': 'on' };
      await runStallSweep(f.options);
      await runStallSweep(f.options);
      const after = JSON.parse(fs.readFileSync(f.path, 'utf8'));
      return { violations: shadow.status === 'running' && after.status === 'finished' && after.result === 'not-owed'
        && f.records().filter(r => r.action === 'settle-dead-red-team-run').map(r => r.phase).join(',') === 'would-do,intent,did'
        ? [] : ['stranded running status lacks a confirmed not-owed settle and intent/did receipts'] };
    } finally { f.cleanup(); }
  },
  judge: report => report.violations,
};
