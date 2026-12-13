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
  let calls = 0, cancelledRead = false, claimState = 'none';
  const trace = new Map(), runConclusions = new Map();
  // Claim provenance lives beside the evidence trace, in this adapter's per-route closure.
  const evidenceLedger = { async claim(args) {
    claimState = 'unreadable';
    const result = await ledger.claim(args);
    claimState = result?.claimed === true ? 'won' : result?.claimed === false ? 'refused' : 'unreadable';
    return result;
  } };
  const request = (file, args, options = {}) => {
    if (cancelledRead && calls >= limit - 8) throw new Error('MQ phase-B evidence call bound reached; publication reserve retained; operator inspection required');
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
    ledger: evidenceLedger,
    evidenceTrace: () => ({ runs: [...trace.values()].map(entry => ({ ...entry })), claim: claimState }),
    forRoute: () => createDrainMqFailureRecoveryIo({ exec, ledger, maxCalls: limit }),
    readTimeline: ({ repo, pr }) => readMqTimeline({ repo, pr, exec: request }),
    readPr: ({ repo, pr }) => json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,mergeStateStatus,baseRefName,state,isDraft']),
    readLabels({ repo, pr }) {
      const data = json(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,labels']);
      const complete = oid(data?.headRefOid) && Array.isArray(data?.labels) && data.labels.length < 100
        && data.labels.every(label => typeof label?.name === 'string' && label.name.length > 0);
      return { labels: complete ? data.labels.map(label => label.name) : [], complete, head: data?.headRefOid };
    },
    readRouteComments({ repo, pr }) {
      const bodies = [];
      try {
        for (let page = 1; page <= 20; page++) {
          const rows = json(['api', `repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`]);
          if (!Array.isArray(rows) || rows.length > 100 || rows.some(row => typeof row?.body !== 'string')) break;
          bodies.push(...rows.map(row => row.body));
          if (rows.length < 100) return { complete: true, bodies };
        }
      } catch { /* Failed reads and the shared call bound retain the hold. */ }
      return { complete: false, bodies };
    },
    async collectEvidence({ removal }) {
      trace.clear(); runConclusions.clear(); claimState = 'none'; cancelledRead = false;
      try { return await collectMqFailureEvidence({ removal, limits: { maxLogBytes: MAX_JOB_LOG_BYTES }, io: {
        listRuns({ repo, page }) {
          const result = countPage(`repos/${repo}/actions/runs?event=merge_group&head_sha=${removal.mergeGroupHead}`, 'workflow_runs', page);
          for (const run of result.workflow_runs) runConclusions.set(run.id, run.conclusion);
          const valid = result.workflow_runs.every(run => oid(run.head_sha) && typeof run.event === 'string'
            && typeof run.head_branch === 'string' && typeof run.conclusion === 'string');
          return { runs: result.workflow_runs.filter(run => run.head_sha === removal.mergeGroupHead),
            complete: valid, nextPage: result.nextPage };
        },
        isAncestor({ repo, ancestor, descendant, phase }) {
          cancelledRead = phase === 'cancelled';
          if (!oid(ancestor) || !oid(descendant)) throw new Error('Unknown ancestry identity');
          // Project: the full response carries commits and patches and can pass the default read bound.
          const comparison = json(['api', `repos/${repo}/compare/${ancestor}...${descendant}`,
            '--jq', '{status: .status, behind_by: .behind_by}']);
          return ['ahead', 'identical'].includes(comparison?.status) && comparison.behind_by === 0;
        },
        listJobs({ repo, runId, page, filter }) {
          cancelledRead = filter === 'all';
          if (!trace.has(runId)) trace.set(runId, { runId, conclusion: runConclusions.get(runId), failedCount: 0 });
          const result = countPage(`repos/${repo}/actions/runs/${runId}/jobs${filter === 'all' ? '?filter=all' : ''}`, 'jobs', page);
          trace.get(runId).failedCount += result.jobs.filter(job => job.conclusion === 'failure').length;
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
      } }); } finally { cancelledRead = false; }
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
        const result = await active.ledger.claim(args);
        evidenceClaim = result?.claimed === true ? 'won' : result?.claimed === false ? 'refused' : 'unreadable';
        claimRefused = result?.claimed === false;
        return result;
      } },
      io: {
        readRouteComments: args => active.readRouteComments(args),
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
      // Trace metadata and names are observational only: formatting can never change the route outcome.
      let summary = `evidence head=${head} class=${classification} complete=false failureProven=false claim=${evidenceClaim} failed=0 runs= jobs=`;
      try {
        let runs = '', failed = Array.isArray(evidence?.failedJobs) ? evidence.failedJobs.length : 0;
        let claim = evidenceClaim;
        try {
          const recorded = typeof active.evidenceTrace === 'function' ? active.evidenceTrace() : null;
          if (Array.isArray(recorded?.runs)) {
            const entries = recorded.runs.filter(entry => Number.isSafeInteger(entry.runId) && entry.runId > 0
              && ['failure', 'cancelled'].includes(entry.conclusion)
              && Number.isSafeInteger(entry.failedCount) && entry.failedCount >= 0);
            runs = entries.map(entry => `${entry.runId}:${entry.conclusion}:${entry.failedCount}`).join(',');
            failed = entries.reduce((sum, entry) => sum + entry.failedCount, 0);
          }
          if (['none', 'won', 'refused', 'unreadable'].includes(recorded?.claim)) claim = recorded.claim;
        } catch { /* Unreadable trace must not suppress the summary or interrupt the drain. */ }
        summary = `evidence head=${head} class=${classification} complete=${evidence?.complete === true} failureProven=${evidence?.failureProven === true} claim=${claim} failed=${failed} runs=${runs} jobs=`;
        const names = evidence.failedJobs.slice(0, 10).map(name => encodeURIComponent(
          [...name.toWellFormed()].slice(0, 80).join(''))).join(',');
        const extra = evidence.failedJobs.length > 10 ? `+${evidence.failedJobs.length - 10} more` : '';
        finish(false, `${summary}${names}${extra}`);
      } catch { finish(false, `${summary}unavailable`); }
    }
    if (claimRefused && !outcome.routed && labelsState === 'complete' && !labels.labels.includes('mq-failure-recovery'))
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
    const refresh = await guard.refreshAfterDecline({ now, phase: 'write' });
    if (['blocked', 'head-mismatch', 'rejected'].includes(refresh?.outcome)) {
      try {
        const marker = await active.ledger.claim({ repo, pr, head, kind: 'route-decline' });
        if (marker?.claimed !== true) finish(false, 'route decline marker not written: ledger refused or unreadable; operator inspection required');
      } catch { finish(false, 'route decline marker not written: ledger unreadable; operator inspection required'); }
    } else if (refresh?.outcome !== 'accepted') finish(false, 'route decline marker not written: refresh outcome ambiguous');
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
