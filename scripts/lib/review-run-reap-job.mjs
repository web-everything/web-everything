/** R755: the tick queues work; the shared job runtime owns its snapshot and liveness. */
import { statSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { defineJobKind, kindRegistry } from './daemon-jobs.mjs';
import { createJobStore, enqueueJob, reattachTick, runJob } from './daemon-jobs-runtime.mjs';
import { withFileLock } from './atomic-json-file.mjs';
import { TERMINAL_JOB_STATUSES } from '../operations/job-record.mjs';
import { deleteRun, runPath } from '../operations/run-store.mjs';
import { reapDeadReviewRuns } from './reap-dead-review-runs.mjs';

export const REVIEW_RUN_REAP_KIND = defineJobKind({ kind: 'review-run-reap',
  entry: 'scripts/lib/review-run-reap-job.mjs', codeMode: 'readonly-tree', serial: true,
  nodeModules: true });
export const REAP_INTERVAL_MS = 15 * 60000;
export const REAP_TERMINAL_KEEP = 8;

/** Persist counters, never per-run ids. Detailed evidence stays in the review store/tombstones. */
function summarizeSweep(result) {
  const count = value => Array.isArray(value) ? value.length : value;
  return { scanned: result.scanned, thresholdMs: result.thresholdMs, thresholdSource: result.thresholdSource,
    reaped: count(result.reaped), wouldReap: count(result.wouldReap),
    kept: Object.fromEntries(Object.entries(result.kept).map(([reason, ids]) => [reason, count(ids)])) };
}

/** Ensure lock serializes scheduling; record locks serialize pruning with child/retry writers. */
function retainTerminalJobs(store, terminals) {
  let changed = false;
  const sorted = [...terminals].sort((a, b) => Date.parse(b.job.finishedAt) - Date.parse(a.job.finishedAt)
    || a.id.localeCompare(b.id));
  for (const [index, record] of sorted.entries()) {
    if (index >= REAP_TERMINAL_KEEP) {
      withFileLock(`${runPath(record.id, store.dir)}.lock`, () => {
        const fresh = store.read(record.id);
        if (!fresh) return;
        if (fresh.job.kind !== REVIEW_RUN_REAP_KIND.kind || !TERMINAL_JOB_STATUSES.includes(fresh.job.status)
          || fresh.job.finishedAt !== record.job.finishedAt) { changed = true; return; }
        deleteRun(record.id, store.dir);
      });
    } else if (Array.isArray(record.job.checkpoint.data.result?.reaped)) {
      // Upgrade the bounded retained history from the former full-result representation.
      store.update(record.id, fresh => {
        if (fresh.job.kind !== REVIEW_RUN_REAP_KIND.kind || !TERMINAL_JOB_STATUSES.includes(fresh.job.status)
          || fresh.job.finishedAt !== record.job.finishedAt) { changed = true; return null; }
        if (!Array.isArray(fresh.job.checkpoint.data.result?.reaped)) return null;
        return { ...fresh, job: { ...fresh.job, checkpoint: { ...fresh.job.checkpoint,
          data: { ...fresh.job.checkpoint.data, result: summarizeSweep(fresh.job.checkpoint.data.result) } } } };
      });
    }
  }
  return changed;
}

/** Caller holds the ensure lock across the fresh read and enqueue. Unknown cadence refuses. */
export function ensureReviewRunReapJob({ store, codeSha, input, now }) {
  if (!Number.isFinite(now)) throw Error('review-run-reap: unreadable clock; inspect daemon clock');
  const { records, corrupt } = store.list();
  if (corrupt.length) throw Error('review-run-reap: corrupt job records; repair job store');
  const jobs = records.filter(r => r.job.kind === REVIEW_RUN_REAP_KIND.kind);
  const terminals = jobs.filter(r => TERMINAL_JOB_STATUSES.includes(r.job.status));
  const finishes = terminals.map(r => Date.parse(r.job.finishedAt));
  if (finishes.some(t => !Number.isFinite(t) || t > now)) throw Error('review-run-reap: unreadable terminal cadence; repair job record');
  if (retainTerminalJobs(store, terminals)) return { enqueued: false, reason: 'changed-job' };
  // Old records persist the former oversized cap. Tighten it before reattachment can
  // schedule exponential backoff; preserve attempts, ownership and terminal history.
  for (const record of jobs) {
    if (!TERMINAL_JOB_STATUSES.includes(record.job.status) && record.job.maxAttempts > REVIEW_RUN_REAP_KIND.maxAttempts) {
      store.update(record.id, fresh => {
        if (fresh.job.kind !== REVIEW_RUN_REAP_KIND.kind || TERMINAL_JOB_STATUSES.includes(fresh.job.status)
          || fresh.job.maxAttempts <= REVIEW_RUN_REAP_KIND.maxAttempts) return null;
        return { ...fresh, job: { ...fresh.job, maxAttempts: REVIEW_RUN_REAP_KIND.maxAttempts } };
      });
    }
  }
  if (jobs.some(r => !TERMINAL_JOB_STATUSES.includes(r.job.status))) return { enqueued: false, reason: 'live-job' };
  if (finishes.length && now - finishes.reduce((a, b) => Math.max(a, b)) < REAP_INTERVAL_MS) return { enqueued: false, reason: 'cadence' };
  return { enqueued: true, record: enqueueJob({ store, kindDef: REVIEW_RUN_REAP_KIND,
    id: `job-review-run-reap-${randomUUID()}`, codeSha, input, now }) };
}

export async function tickReviewRunReap({ dir, codeSha, input, now = Date.now(), snapshot, env = process.env,
  log = console.error, reattach = reattachTick, ...runtime } = {}) {
  mkdirSync(dir, { recursive: true });
  const store = createJobStore(dir);
  const queued = withFileLock(join(dir, 'ensure-reap.lock'), () => ensureReviewRunReapJob({ store, codeSha, input, now }));
  log(`review-run-reap: ${queued.enqueued ? 'enqueued' : queued.reason}`);
  return reattach({ store, kinds: kindRegistry([REVIEW_RUN_REAP_KIND]), maxConcurrent: 1, snapshot, env, log, ...runtime });
}

export function validateReapInput(input) {
  if (!input || !['reviewRunsDir', 'repo', 'OPERATION_REVIEW_JOBS_DIR'].every(k => typeof input[k] === 'string' && input[k].trim())
    || !['checkout', 'pool', 'poolRoot'].every(k => typeof input.probeContext?.[k] === 'string' && input.probeContext[k].trim())) {
    throw Error('review-run-reap: missing-context; restore daemon authority input');
  }
  if (!statSync(input.reviewRunsDir).isDirectory()) throw Error('review-run-reap: reviewRunsDir is not a directory');
}

export function runReviewRunReapJob({ env = process.env, reap = reapDeadReviewRuns, reaperOptions = {}, ...runtime } = {}) {
  return runJob({ ...runtime, env, steps: [{ name: 'reap-dead-review-runs', run: async ({ input }) => {
    validateReapInput(input);
    const result = await reap({ ...reaperOptions, dir: resolve(input.reviewRunsDir), repo: input.repo,
      probeContext: input.probeContext, env: { ...env, OPERATION_REVIEW_JOBS_DIR: input.OPERATION_REVIEW_JOBS_DIR }, apply: true });
    return { result: summarizeSweep(result) };
  } }] });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runReviewRunReapJob();
  console.log(JSON.stringify(result));
  if (result.outcome !== 'succeeded') process.exitCode = 1;
}
