/** Production adapter for a drain's held same-head MQ failure. No work runs at import time. */
import { execFileSyncThrottled } from './gh-throttle.mjs';
import { ciJobLogApiArgs } from './gh-ci-log.mjs';
import { createMqLiveReader, readMqTimeline, decideMqSameHead, sendBackReason, redTeamLabelHoldReason } from './drain-queue-safety.mjs';
import { collectMqFailureEvidence, classifyMqFailureEvidence } from './mq-failure-evidence.mjs';
import { createMqFailureLedger } from './mq-failure-ledger.mjs';
import { drainMqFailureRecovery } from './drain-mq-failure-recovery.mjs';

const oid = value => typeof value === 'string' && /^[a-f0-9]{40}(?![\s\S])/.test(value);
const validIdentity = ({ repo, pr, head }) => typeof repo === 'string'
  && /^[\w.-]+\/[\w.-]+(?![\s\S])/.test(repo) && Number.isSafeInteger(pr) && pr > 0 && oid(head);
const safe = text => String(text).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ');
// Whole unit-shard job logs run past 1 MiB, so a smaller read declines real failures as unproven. This is the
// evidence collector's own hard ceiling; a larger log stays unreadable and the hold is retained.
const MAX_JOB_LOG_BYTES = 2 * 1024 * 1024;

/** All requests, including timeline reads and publication, share a fresh bounded budget per route.
 * Inject exec and ledger for hermetic fixtures. Limits are hard ceilings, not policy settings.
 */
export function createDrainMqFailureRecoveryIo({ exec = execFileSyncThrottled,
  ledger = createMqFailureLedger(), maxCalls = 128 } = {}) {
  const limit = Number.isSafeInteger(maxCalls) && maxCalls > 0 ? Math.min(maxCalls, 128) : 128;
  const liveExec = createMqLiveReader(exec);
  let calls = 0, phaseBReads = false, claimState = 'none';
  const trace = new Map(), conclusions = new Map();
  const request = (file, args, options = {}) => {
    if (phaseBReads && calls >= limit - 8) throw new Error('Phase-B evidence bound reached; hold retained for operator inspection');
    if (++calls > limit) throw new Error('MQ evidence call bound reached; operator inspection required');
    return liveExec(file, args, { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'], ...options, throttle: { maxAttempts: 1 } });
  };
  const json = args => JSON.parse(request('gh', args));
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
  return {
    ledger,
    evidenceTrace: () => [...trace.values()].map(row => ({ ...row })),
    evidenceClaim(state) {
      if (['none', 'won', 'refused', 'unreadable'].includes(state)) claimState = state;
      return claimState;
    },
    forRoute: () => createDrainMqFailureRecoveryIo({ exec, ledger, maxCalls: limit }),
    readTimeline: ({ repo, pr }) => readMqTimeline({ repo, pr, exec: request }),
    readPr: ({ repo, pr }) => json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,mergeStateStatus,baseRefName,state,isDraft']),
    readLabels({ repo, pr }) {
      const data = json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,labels']);
      const complete = oid(data?.headRefOid) && Array.isArray(data?.labels) && data.labels.length < 100
        && data.labels.every(label => typeof label?.name === 'string' && label.name.length > 0);
      return { labels: complete ? data.labels.map(label => label.name) : [], complete, head: data?.headRefOid };
    },
    async collectEvidence({ removal }) {
      trace.clear(); conclusions.clear(); claimState = 'none'; phaseBReads = false;
      try { return await collectMqFailureEvidence({ removal, limits: { maxLogBytes: MAX_JOB_LOG_BYTES }, io: {
        listRuns({ repo, page }) {
          const result = countPage(`repos/${repo}/actions/runs?event=merge_group&head_sha=${removal.mergeGroupHead}`, 'workflow_runs', page);
          for (const run of result.workflow_runs) conclusions.set(run.id, run.conclusion);
          const valid = result.workflow_runs.every(run => oid(run.head_sha) && typeof run.event === 'string'
            && typeof run.head_branch === 'string' && typeof run.conclusion === 'string');
          return { runs: result.workflow_runs.filter(run => run.head_sha === removal.mergeGroupHead),
            complete: valid, nextPage: result.nextPage };
        },
        isAncestor({ repo, ancestor, descendant, phase }) {
          if (phase === 'B') phaseBReads = true;
          if (!oid(ancestor) || !oid(descendant)) throw new Error('Unknown ancestry identity');
          // Project: the full response carries commits and patches and can pass the default read bound.
          const comparison = json(['api', `repos/${repo}/compare/${ancestor}...${descendant}`,
            '--jq', '{status: .status, behind_by: .behind_by}']);
          return ['ahead', 'identical'].includes(comparison?.status) && comparison.behind_by === 0;
        },
        listJobs({ repo, runId, page, filter }) {
          const entry = trace.get(runId) ?? { runId, conclusion: conclusions.get(runId), failedCount: 0 };
          trace.set(runId, entry);
          const result = countPage(`repos/${repo}/actions/runs/${runId}/jobs${filter === 'all' && conclusions.get(runId) === 'cancelled' ? '?filter=all' : ''}`, 'jobs', page);
          entry.failedCount += result.jobs.filter(job => job.conclusion === 'failure').length;
          // `cancelled` is a sibling that fail-fast or concurrency stopped after another job failed. It is
          // unambiguous, and the collector only reads jobs concluded `failure`, so it never hides evidence.
          // `timed_out` (and every other conclusion) stays incomplete: it is a failure the collector would skip.
          return { ...result, complete: result.jobs.every(job => job.status === 'completed'
            && ['success', 'skipped', 'neutral', 'cancelled', 'failure'].includes(job.conclusion)) };
        },
        readJobLog({ repo, jobId }) {
          const text = request('gh', ciJobLogApiArgs(`repos/${repo}/actions/jobs/${jobId}/logs`), { maxBuffer: MAX_JOB_LOG_BYTES });
          return { text, complete: typeof text === 'string' && Buffer.byteLength(text) <= MAX_JOB_LOG_BYTES };
        },
      } }); } finally { phaseBReads = false; }
    },
    postComment: ({ repo, pr, body }) => { request('gh', ['pr', 'comment', String(pr), '--repo', repo, '--body-file', '-'], { input: body }); return { ok: true }; },
    addLabel: ({ repo, pr, label }) => write(`repos/${repo}/issues/${pr}/labels`, { labels: [label] }),
  };
}

export const productionIo = createDrainMqFailureRecoveryIo();

/** MQ-ROUTE-EXIT-1: a readable, labels-complete, non-real pre-claim DECLINE offers main's
 * refresh in this call. Check all refresh gates without writing, claim the existing route slot,
 * then recheck live gates, including OPEN, non-draft main-base eligibility, before the refresh write.
 * A route winning that same slot excludes the
 * exit. Write-phase failures spend the slot; any head move restores eligibility. Misses, claims,
 * authorization refusals and throws retain the hold. Always retain the guard's enqueue hold.
 */
export async function routeMqFailureOnHold({ repo, pr, head, guard, authorize,
  // Same default as the reconcile dispatcher: an omitted argument inherits DRY_RUN, so no caller can write by omission.
  dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true',
  log = () => {}, io = productionIo, now = Date.now() } = {}) {
  const finish = (routed, reason) => {
    try { log(safe(`mq-failure-recovery: #${pr} ${reason}`)); } catch { /* Logging cannot interrupt the drain. */ }
    return { routed, reason };
  };
  try {
    if (dryRun) return finish(false, 'Dry-run: no route reads, claim or publication');
    const identity = { repo, pr, head };
    if (!validIdentity(identity) || guard?.hold !== true || typeof guard.line !== 'string'
      || !guard.line.startsWith('mq-same-head-failed:')) return finish(false, 'No eligible same-head MQ hold');
    if (typeof authorize !== 'function' || authorize() !== true)
      return finish(false, 'Authorization refused or unreadable; hold retained for operator inspection');
    const active = io.forRoute ? io.forRoute() : io;
    const timeline = await active.readTimeline({ repo, pr });
    if (timeline?.error || timeline?.hasPreviousPage !== false || !Array.isArray(timeline?.nodes)
      || timeline.nodes.length > 100) return finish(false, 'Incomplete timeline; operator inspection required');
    // Reuse the drain's second-parent binding and retry exhaustion decision. Unknown events/reasons,
    // repeated failures and a queue re-entry after failure cannot authorize a recovery route.
    const decision = decideMqSameHead({ ...identity, timeline });
    if (!decision.hold || !decision.line?.endsWith(' — failed_checks'))
      return finish(false, 'No single eligible failed_checks removal; operator inspection required');
    const removals = timeline.nodes.filter(event => event?.__typename === 'RemovedFromMergeQueueEvent'
      && event.reason?.trim().toLowerCase() === 'failed_checks'
      && event.beforeCommit?.parents?.nodes?.[1]?.oid === head);
    const event = removals[0];
    if (removals.length !== 1 || !oid(event?.beforeCommit?.oid)
      || !Number.isFinite(Date.parse(event?.createdAt))) return finish(false, 'Unbound removal evidence; operator inspection required');
    const live = await active.readPr({ repo, pr });
    if (live?.headRefOid !== head || live.mergeStateStatus !== 'CLEAN' || live.baseRefName !== 'main'
      || live.state !== 'OPEN' || live.isDraft !== false)
      return finish(false, 'Live head or CLEAN main-base evidence unavailable; operator inspection required');
    const removal = { ...identity, mergeGroupHead: event.beforeCommit.oid };
    const currentHead = async ({ refresh = false } = {}) => {
      if (authorize() !== true) throw new Error('Authorization refused; operator inspection required');
      const current = await active.readPr({ repo, pr });
      if (current?.headRefOid !== head || (current.mergeStateStatus !== 'CLEAN'
        && !(refresh && current.mergeStateStatus === 'UNSTABLE')) || current.baseRefName !== 'main'
        || current.state !== 'OPEN' || current.isDraft !== false)
        throw new Error('Head or merge state changed; operator inspection required');
      const labels = await active.readLabels({ repo, pr });
      if (labels?.complete !== true || labels.head !== head || !Array.isArray(labels.labels)
        || labels.labels.some(name => typeof name !== 'string' || !name.length)
        || sendBackReason(labels.labels) || redTeamLabelHoldReason(labels.labels))
        throw new Error('Labels unreadable or blocking; operator inspection required');
    };
    let evidence, labels, claimCalled = false, claimRefused = false;
    let evidenceState = 'throw', labelsState = 'incomplete', evidenceClaim = 'none';
    const result = await drainMqFailureRecovery({ removal,
      hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false },
      dryRun: false, ledger: { async claim(args) {
        claimCalled = true; evidenceClaim = 'unreadable';
        active.evidenceClaim?.(evidenceClaim);
        const result = await active.ledger.claim(args);
        claimRefused = result?.claimed === false;
        evidenceClaim = result?.claimed === true ? 'won' : claimRefused ? 'refused' : 'unreadable';
        active.evidenceClaim?.(evidenceClaim);
        return result;
      } },
      io: {
        async collectEvidence(args) {
          evidence = await active.collectEvidence(args); evidenceState = 'read'; return evidence;
        },
        async readLabels(args) {
          labelsState = 'throw';
          labels = await active.readLabels(args);
          const complete = labels?.complete === true && labels.head === head && Array.isArray(labels.labels)
            && labels.labels.every(name => typeof name === 'string' && name.length > 0);
          labelsState = complete ? 'complete' : 'incomplete';
          return { ...labels, complete };
        },
        async postComment(args) { await currentHead(); return active.postComment(args); },
        async addLabel(args) { await currentHead(); return active.addLabel(args); },
      },
    });
    const outcome = finish(result.action === 'routed', result.note ?? (result.action === 'routed'
      ? 'Real MQ failure routed for recovery' : 'MQ hold retained; operator inspection required'));
    const classification = evidenceState === 'read' ? classifyMqFailureEvidence(evidence) : 'none';
    if (evidenceState === 'read') {
      // Observability is isolated from route decisions, claims and writes, including encoding failures.
      let fields = `evidence head=${head} class=${classification} complete=${evidence?.complete === true} failureProven=${evidence?.failureProven === true} claim=${evidenceClaim} failed=0 runs=`;
      try {
        const trace = typeof active.evidenceTrace === 'function' ? active.evidenceTrace() : [];
        const failed = trace.reduce((sum, row) => sum + row.failedCount, 0);
        const runs = trace.map(row => `${row.runId}:${row.conclusion}:${row.failedCount}`).join(',');
        fields = `evidence head=${head} class=${classification} complete=${evidence?.complete === true} failureProven=${evidence?.failureProven === true} claim=${evidenceClaim} failed=${failed} runs=${runs}`;
        const names = evidence.failedJobs ?? [];
        const jobs = names.slice(0, 10).map(name => encodeURIComponent(Array.from(name.toWellFormed()).slice(0, 80).join(''))).join(',');
        finish(false, `${fields} jobs=${jobs}${names.length > 10 ? `+${names.length - 10} more` : ''}`);
      } catch { finish(false, `${fields} jobs=unavailable`); }
    }
    if (claimRefused && labelsState === 'complete' && !labels.labels.includes('mq-failure-recovery'))
      finish(false, 'route slot held by an earlier exit; real evidence not routed');
    if (outcome.routed || claimCalled) return outcome;
    const decline = evidenceState === 'read' && labelsState === 'complete' && classification !== 'real';
    if (!decline) {
      finish(false, `not a decline (evidence=${evidenceState}, complete=${evidence?.complete === true}, class=${classification}, labels=${labelsState})`);
      return outcome;
    }
    finish(false, 'route declined at this head; main refresh offered');
    if (typeof guard.refreshAfterDecline !== 'function'
      || await guard.refreshAfterDecline({ now, phase: 'check' }) !== 'ready') return outcome;
    try {
      const claim = await active.ledger.claim({ repo, pr, head, kind: 'route' });
      if (claim?.claimed !== true) {
        finish(false, claim?.claimed === false ? 'route slot already owned; no refresh' : 'route slot unreadable; hold retained');
        return outcome;
      }
    } catch { finish(false, 'route slot unreadable; hold retained'); return outcome; }
    finish(false, 'route slot claimed for main refresh');
    await currentHead({ refresh: true });
    await guard.refreshAfterDecline({ now, phase: 'write' });
    return outcome;
  } catch { return finish(false, 'MQ recovery evidence or IO unavailable; operator inspection required'); }
}


/** Pass-local FIFO, with once-per-head attempts retained for this drain process. */
export function createMqFailureRouteQueue({ route = routeMqFailureOnHold, cap = 3, log = () => {} } = {}) {
  const limit = Number.isSafeInteger(cap) && cap > 0 ? Math.min(cap, 3) : 3;
  const attempted = new Set();
  const pending = new Map();
  let completing = false;
  const note = line => { try { log(safe(line)); } catch { /* Logging cannot interrupt the drain. */ } };
  const dropPending = () => {
    if (pending.size) note(`mq-failure-recovery: ${pending.size} overflow offer(s) dropped; hold retained, re-offer next pass`);
    pending.clear();
  };
  return {
    beginPass() { dropPending(); },
    add(offer) {
      if (!offer || !validIdentity(offer) || offer.dryRun !== false || offer.guard?.hold !== true
        || offer.guard.cause !== 'head-failed' || offer.guard.routeOffered !== true
        || typeof offer.authorize !== 'function') {
        note(`mq-failure-recovery: #${offer?.pr ?? 'unknown'} offer refused; ineligible hold retained`);
        return false;
      }
      const key = `${offer.repo}#${offer.pr}@${offer.head}`;
      if (completing || attempted.has(key) || pending.has(key)) {
        note(`mq-failure-recovery: #${offer.pr} offer deferred; completion active or head already offered/attempted`);
        return false;
      }
      pending.set(key, offer);
      return true;
    },
    async complete() {
      if (completing) { note('mq-failure-recovery: completion already active; hold retained'); return; }
      completing = true;
      try {
        const selected = [...pending.entries()].slice(0, limit);
        for (const [key] of selected) pending.delete(key);
        dropPending();
        for (const [key, offer] of selected) {
          attempted.add(key);
          try { await route(offer); }
          catch { note(`mq-failure-recovery: #${offer.pr} route threw; hold retained`); }
        }
      } finally { completing = false; }
    },
  };
}
