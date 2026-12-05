/** #7771: the accepting round-budget run writes not-owed after its own accept. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const SOURCE = 'scripts/lib/review-red-team-on-skip.mjs';
const STRANDED = 'red team skipped forever on a round-budget accept after its own post-accept not-owed status';
const REPEATED = 'repeated dispatch after a flagged same-run not-owed status';

export default {
  id: 'red-team-same-run-notowed-after-accept',
  title: 'a round-budget accept dispatches despite its own post-accept not-owed status',
  card: 'REDTEAM-STALE-NOTOWED-FIRST-PASS / PR #7771',
  fixedBy: { sha: 'working-tree', where: 'current tree', paths: [SOURCE, 'scripts/operations/review-job.mjs'] },
  fixPresent: root => readFileSync(join(root, SOURCE), 'utf8').includes('ignorePreAcceptComments'),
  async run({ sourceRoot = ROOT, tempRoot = tmpdir() } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { planRedTeamOnSkip } = await load(SOURCE);
    const { readRecoveryWitness, redTeamStatusDir } = await load('scripts/lib/drain-red-team-evidence.mjs');
    const { OPERATOR_LOGINS } = await load('scripts/lib/marker-authorship.mjs');
    const { newRunRecord, writeRun } = await load('scripts/operations/run-store.mjs');
    const root = mkdtempSync(join(tempRoot, 'same-run-notowed-soak-'));
    try {
      const repo = 'example/project', pr = 7771, head = '675f7109ac1a0ce8213266cb6cda7aa6c759324d';
      const acceptedAt = Date.parse('2026-12-03T01:55:06Z'), now = acceptedAt + 60_000;
      const env = { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_PLATFORM_PREFERENCES_FILE: join(root, 'policy.json') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      const id = 'review-pr-round-budget-soak', key = `${id}#13#0`;
      const run = { ...newRunRecord({ id, op: 'review-pr', input: { repo, pr } }), verdict: { verdict: 'changes' },
        findings: { read: { netBasis: { rev: head } } }, effects: [{ key, stepIndex: 13, index: 0, type: 'review.label-swap',
          payload: { to: 'accepted', reviewedHead: head }, status: 'applied', result: { ok: true } }] };
      writeRun(run, env.WE_SHARED_RUNS_DIR);
      const status = { repo, pr, head, status: 'finished', result: 'not-owed', host: 'fixture', pidNamespace: null,
        pid: 82859, pidStart: 'fixture-start', loopPayload: { runId: id, applied: [key] } };
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
      mkdirSync(redTeamStatusDir(env), { recursive: true });
      const persist = () => { writeFileSync(path, JSON.stringify(status)); utimesSync(path, (acceptedAt + 31_000) / 1000, (acceptedAt + 31_000) / 1000); };
      persist();
      const readWitness = () => readRecoveryWitness({ repo, pr, head, env, now, list: () => [id],
        read: runId => JSON.parse(readFileSync(join(env.WE_SHARED_RUNS_DIR, `${runId}.json`), 'utf8')), readScorecards: () => [] });
      const raw = { number: pr, headRefOid: head, labels: ['review:accepted', 'red-team:pending', 'ready-to-merge'],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: OPERATOR_LOGINS[0] }, createdAt: new Date(acceptedAt).toISOString() }],
        reviews: [3, 2].map(hours => ({ state: 'COMMENTED', user: { login: 'github-advanced-security[bot]' },
          commit_id: String(hours).repeat(40), submitted_at: new Date(acceptedAt - hours * 3600_000).toISOString() })) };
      const options = { repo, env, now, setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
        refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }], rawPrs: [raw],
        readEvidence: () => ({ loopPayload: readWitness().newest, status: readWitness().rawWriter.parsed,
          inFlight: false, queued: false, recorded: false, seatRecorded: false, completedRecorded: false }),
        readStatus: () => readWitness().rawWriter.parsed, readWitness, readSeal: () => null, readCarry: () => null,
        readReviewRuns: () => [], readCarriedCheck: () => false, headNeverReviewed: () => false,
        recoveryOptions: { now, env, probe: { host: 'fixture', namespace: null, isAlive: () => false, readPidStart: () => 'fixture-start' } } };
      const observations = [0, 30, 31].map(minutes => planRedTeamOnSkip({ ...options, now: now + minutes * 60_000, lastDispatch: new Map() })[0]);
      const violations = observations[0]?.action === 'dispatch' ? [] : [STRANDED];
      // A pass's own flagged writer must hold on every subsequent evaluation.
      status.loopPayload.trustedAcceptHead = head; persist();
      const flagged = [0, 30, 31].map(minutes => planRedTeamOnSkip({ ...options, now: now + minutes * 60_000, lastDispatch: new Map() })[0]);
      if (flagged.some(row => row?.action === 'dispatch')) violations.push(REPEATED);
      if (flagged.some(row => row?.action !== 'skip' || row.settle)) violations.push('flagged same-run not-owed status did not preserve its hold');
      return { violations, observations: [observations[0], ...flagged], firstPassObservations: observations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
