/** Production adapter for a drain's held same-head MQ failure. No work runs at import time. */
import { execFileSyncThrottled } from './gh-throttle.mjs';
import { ciJobLogApiArgs } from './gh-ci-log.mjs';
import { createMqLiveReader, readMqTimeline } from './drain-queue-safety.mjs';
import { collectMqFailureEvidence } from './mq-failure-evidence.mjs';
import { createMqFailureLedger } from './mq-failure-ledger.mjs';
import { drainMqFailureRecovery, selectMqFailureRemoval } from './drain-mq-failure-recovery.mjs';

import { withLandWriteLock } from '../readiness/drain-lock.mjs';
import { isGhDeferred } from './gh-deferred.mjs';

const deadlineError = () => Object.assign(new Error('MQ route/pass deadline exhausted; hold retained; operator inspection required'), { code: 'MQ_ROUTE_DEADLINE' });
const oid = value => typeof value === 'string' && /^[a-f0-9]{40}(?![\s\S])/.test(value);
const validIdentity = ({ repo, pr, head }) => typeof repo === 'string'
  && /^[\w.-]+\/[\w.-]+(?![\s\S])/.test(repo) && Number.isSafeInteger(pr) && pr > 0 && oid(head);
const safe = text => String(text).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ');

/** All requests, including timeline reads and publication, share a pass deadline and a 30-second wall-clock budget per route.
 * Inject exec and ledger for hermetic fixtures. Limits are hard ceilings, not policy settings.
 */
export function createDrainMqFailureRecoveryIo({ exec = execFileSyncThrottled,
  ledger = createMqFailureLedger(), maxCalls = 128, now = Date.now, deadlineMs = Infinity,
  withLock = fn => withLandWriteLock(fn, { waitMs: 0, runUnlockedOnContention: false }) } = {}) {
  const limit = Number.isSafeInteger(maxCalls) && maxCalls > 0 ? Math.min(maxCalls, 128) : 128;
  const liveExec = createMqLiveReader(exec);
  let calls = 0, timedOut = false;
  const deadline = Math.min(deadlineMs, now() + 30_000);
  const checkDeadline = () => { if (timedOut || !Number.isFinite(deadline) || now() >= deadline) throw deadlineError(); };
  const request = (file, args, options = {}) => {
    if (++calls > limit) throw new Error('MQ evidence call bound reached; operator inspection required');
    checkDeadline();
    const timeout = Math.max(1, Math.min(Number(options.timeout) || 30_000, 30_000, deadline - now()));
    let result;
    try { result = liveExec(file, args, { encoding: 'utf8', maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'], ...options, timeout,
      throttle: { ...options.throttle, maxAttempts: 1, deadlineMs: deadline, now } });
    } catch (error) {
      if (error?.code === 'ETIMEDOUT' || error?.code === 'MQ_ROUTE_DEADLINE') { timedOut = true; throw deadlineError(); }
      throw error;
    }
    checkDeadline();
    if (isGhDeferred(result)) throw new Error('MQ route GitHub call deferred; operator inspection required');
    return result;
  };
  const json = args => JSON.parse(request('gh', args));
  const assertRequiredChecks = ({ repo, pr }) => {
    const checks = json(['pr', 'checks', String(pr), '--repo', repo, '--required', '--json', 'name,bucket']);
    if (!Array.isArray(checks) || checks.length === 0 || checks.length > 1000
      || !checks.every(check => typeof check?.name === 'string' && check.name.trim()
        && ['pass', 'skipping'].includes(check.bucket)))
      throw new Error('Required checks unavailable or not green; hold retained; operator inspection required');
  };
  const pageStates = new Map();
  const countPage = (endpoint, field, page) => {
    if (!Number.isSafeInteger(page) || page < 1 || page > 10) throw new Error('Invalid MQ evidence page');
    const data = json(['api', `${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${page}`]);
    const total = data?.total_count, rows = data?.[field];
    if (!Number.isSafeInteger(total) || total < 0 || total > 1000 || !Array.isArray(rows)
      || rows.length !== Math.min(100, Math.max(0, total - (page - 1) * 100))) throw new Error('Incomplete MQ evidence page');
    const state = page === 1 ? { total, page: 0, ids: new Set() } : pageStates.get(endpoint);
    if (!state || state.total !== total || state.page !== page - 1) throw new Error('Unstable MQ evidence pagination');
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.id) || row.id <= 0 || state.ids.has(row.id)) throw new Error('Unknown or duplicate MQ evidence identity');
      state.ids.add(row.id);
    }
    state.page = page;
    pageStates.set(endpoint, state);
    return { [field]: rows, complete: true, nextPage: state.ids.size < total ? page + 1 : null };
  };
  const write = (endpoint, body) => JSON.parse(request('gh', ['api', '--method', 'POST', endpoint, '--input', '-'],
    { input: JSON.stringify(body) }));
  const publish = (args, action) => {
    checkDeadline();
    const locked = withLock(() => {
      checkDeadline();
      const live = json(['pr', 'view', String(args.pr), '--repo', args.repo, '--json', 'headRefOid,mergeStateStatus,baseRefName,labels']);
      if (live?.headRefOid !== args.head || live.baseRefName !== 'main' || !['CLEAN', 'UNSTABLE'].includes(live.mergeStateStatus)
        || !Array.isArray(live.labels) || live.labels.length >= 100 || !live.labels.every(l => typeof l?.name === 'string' && l.name))
        throw new Error('Live publication evidence unavailable or changed; operator inspection required');
      if (live.mergeStateStatus === 'UNSTABLE') assertRequiredChecks(args);
      checkDeadline();
      return action(live.labels.map(l => l.name));
    });
    if (locked?.ran !== true) throw new Error('MQ publication lock unavailable; operator inspection required');
    return locked.result;
  };
  return {
    ledger, checkDeadline, assertRequiredChecks,
    forRoute: ({ deadlineMs: routeDeadline, now: routeNow } = {}) => createDrainMqFailureRecoveryIo({ exec, ledger, maxCalls: limit,
      now: routeNow ?? now, deadlineMs: routeDeadline ?? deadlineMs, withLock }),
    readTimeline: ({ repo, pr }) => readMqTimeline({ repo, pr, exec: request }),
    readPr: ({ repo, pr }) => json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,mergeStateStatus,baseRefName']),
    readLabels({ repo, pr }) {
      const data = json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,labels']);
      const complete = oid(data?.headRefOid) && Array.isArray(data?.labels) && data.labels.length < 100
        && data.labels.every(label => typeof label?.name === 'string' && label.name.length > 0);
      return { labels: complete ? data.labels.map(label => label.name) : [], complete, head: data?.headRefOid };
    },
    collectEvidence({ removal }) {
      return collectMqFailureEvidence({ removal, io: {
        listRuns({ repo, page }) {
          const result = countPage(`repos/${repo}/actions/runs?event=merge_group&head_sha=${removal.mergeGroupHead}`, 'workflow_runs', page);
          const valid = result.workflow_runs.every(run => oid(run.head_sha) && typeof run.event === 'string'
            && typeof run.head_branch === 'string' && typeof run.conclusion === 'string');
          return { runs: result.workflow_runs.filter(run => run.head_sha === removal.mergeGroupHead),
            complete: valid, nextPage: result.nextPage };
        },
        isAncestor({ repo, ancestor, descendant }) {
          if (!oid(ancestor) || !oid(descendant)) throw new Error('Unknown ancestry identity');
          const comparison = json(['api', `repos/${repo}/compare/${ancestor}...${descendant}`]);
          return ['ahead', 'identical'].includes(comparison?.status) && comparison.behind_by === 0;
        },
        listJobs({ repo, runId, page }) {
          const result = countPage(`repos/${repo}/actions/runs/${runId}/jobs`, 'jobs', page);
          // `cancelled` is a sibling that fail-fast or concurrency stopped after another job failed. It is
          // unambiguous, and the collector only reads jobs concluded `failure`, so it never hides evidence.
          // `timed_out` (and every other conclusion) stays incomplete: it is a failure the collector would skip.
          return { ...result, complete: result.jobs.every(job => job.status === 'completed'
            && ['success', 'skipped', 'neutral', 'cancelled', 'failure'].includes(job.conclusion)) };
        },
        readJobLog({ repo, jobId }) {
          const text = request('gh', ciJobLogApiArgs(`repos/${repo}/actions/jobs/${jobId}/logs`), { maxBuffer: 256 * 1024 });
          return { text, complete: typeof text === 'string' && Buffer.byteLength(text) <= 256 * 1024 };
        },
      } });
    },
    postComment: args => publish(args, labels => { request('gh', ['pr', 'comment', String(args.pr), '--repo', args.repo, '--body-file', '-'], { input: args.body });
      return { ok: true, labelMissing: !labels.includes('mq-failure-recovery') }; }),
    addLabel: args => publish(args, labels => {
      if (labels.includes(args.label)) return { ok: true };
      const result = write(`repos/${args.repo}/issues/${args.pr}/labels`, { labels: [args.label] });
      if (!Array.isArray(result) || !result.some(label => label?.name === args.label))
        throw new Error('MQ recovery label publication unconfirmed; operator inspection required');
      return { ok: true };
    }),
  };
}

export const productionIo = createDrainMqFailureRecoveryIo();

/** Called by a drain when mqSameHeadGuard holds. Always retain the guard; routing is best-effort. */
export async function routeMqFailureOnHold({ repo, pr, head, guard,
  // Same default as the reconcile dispatcher: an omitted argument inherits DRY_RUN, so no caller can write by omission.
  dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true',
  log = () => {}, io = productionIo, now = Date.now, deadlineMs = Infinity } = {}) {
  const deadline = Math.min(deadlineMs, now() + 30_000);
  let active;
  const checkDeadline = () => {
    if (!Number.isFinite(deadline) || now() >= deadline) throw deadlineError();
    active?.checkDeadline?.();
  };
  const finish = (routed, reason, status = routed ? 'published' : 'declined') => {
    try { log(safe(`mq-failure-recovery: #${pr} ${reason}`)); } catch { /* Logging cannot interrupt the drain. */ }
    return { routed, reason, recoveryOutcome: { version: 1, head, status } };
  };
  try {
    if (dryRun) return finish(false, 'Dry-run: no route reads, claim or publication');
    const identity = { repo, pr, head };
    if (!validIdentity(identity) || guard?.hold !== true || guard.cause !== 'head-failed' || typeof guard.line !== 'string'
      || !guard.line.startsWith('mq-same-head-failed:')) return finish(false, 'No eligible same-head MQ hold');
    checkDeadline();
    active = io.forRoute ? io.forRoute({ now, deadlineMs: deadline }) : io;
    const timeline = await active.readTimeline({ repo, pr });
    checkDeadline();
    const selected = selectMqFailureRemoval({ ...identity, timeline });
    if (!selected) return finish(false, 'Incomplete, unknown or unbound removal history; operator inspection required');
    const { historyComplete, retriesExhausted, ...removal } = selected;
    const currentHead = async () => {
      checkDeadline();
      const current = await active.readPr({ repo, pr });
      checkDeadline();
      if (current?.headRefOid !== head || !['CLEAN', 'UNSTABLE'].includes(current.mergeStateStatus) || current.baseRefName !== 'main')
        throw new Error('Head, main base or merge state unavailable or changed; operator inspection required');
      return current;
    };
    const live = await currentHead();
    if (live.mergeStateStatus === 'UNSTABLE') {
      if (typeof active.assertRequiredChecks !== 'function') throw new Error('Required checks unavailable; operator inspection required');
      await active.assertRequiredChecks({ repo, pr });
      checkDeadline();
    }
    const result = await drainMqFailureRecovery({ removal,
      hold: { reason: 'mq-same-head-failed', historyComplete, mergeState: live.mergeStateStatus, retriesExhausted },
      dryRun: false, ledger: { async claim(args) { checkDeadline(); const result = await active.ledger.claim(args); checkDeadline(); return result; } },
      io: {
        async collectEvidence(args) { checkDeadline(); const result = await active.collectEvidence(args); checkDeadline(); return result; },
        async readLabels(args) {
          checkDeadline();
          const labels = await active.readLabels(args);
          checkDeadline();
          return { ...labels, complete: labels?.complete === true && labels.head === head };
        },
        async postComment(args) { await currentHead(); checkDeadline(); return active.postComment({ ...args, head }); },
        async addLabel(args) { await currentHead(); checkDeadline(); return active.addLabel({ ...args, head }); },
      },
    });
    checkDeadline();
    return finish(result.action === 'routed', result.note ?? 'Real MQ failure routed for recovery', result.status ?? (result.action === 'routed' ? 'published' : 'declined'));
  } catch (error) { return finish(false, error?.code === 'MQ_ROUTE_DEADLINE' || now() >= deadline
    ? deadlineError().message : `MQ recovery evidence or IO unavailable; operator inspection required: ${safe(error?.message ?? error)}`,
    error?.code === 'MQ_ROUTE_DEADLINE' || now() >= deadline ? 'timeout' : 'declined'); }
}

/** Synchronous admissions collect work; complete it serially before emitting either pass result. */
export function createMqFailureRouteQueue({ now = Date.now, dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true', log = () => {}, io = productionIo, localRepo } = {}) {
  let deadlineMs;
  const pending = new Map();
  const key = ({ repo, pr, head }) => JSON.stringify([repo, pr, head]);
  return {
    add(input) {
      if (dryRun || input.guard?.hold !== true || input.guard.cause !== 'head-failed') return;
      if (pending.has(key(input))) return;
      let authorized = true;
      if (Object.hasOwn(input, 'authorize')) {
        try { authorized = input.authorize() === true; } catch { authorized = false; }
      }
      pending.set(key(input), { input, ...(!authorized ? { result: {
        routed: false,
        reason: 'refresh authorization refused or unreadable (red-team, workflow/human licence or approved-head); hold retained; operator inspection required',
        recoveryOutcome: { version: 1, head: input.head, status: 'declined' },
      } } : {}) });
    },
    async complete(outcomes) {
      deadlineMs ??= now() + 60_000; // one budget for the recovery phase, including every synchronous route
      for (const work of pending.values()) {
        if (!work.result) work.result = await routeMqFailureOnHold({ ...work.input, now, deadlineMs, dryRun, log, io });
        for (const row of outcomes) {
          if (row.kind !== 'mq-same-head-failed' || (row.repo ?? localRepo) !== work.input.repo || row.num !== work.input.pr
            || row.headSha !== work.input.head || row.recoveryOutcome) continue;
          row.reason = `${row.reason}; mq-failure-recovery: ${work.result.reason}`;
          row.recoveryOutcome = work.result.recoveryOutcome;
        }
      }
    },
  };
}
