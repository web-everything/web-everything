/**
 * Bounded Actions attempt matching. Check-run IDs are never Actions job IDs.
 * MQ-RERUN-1: claims are per job (${repo}#${id}), per process scope. Request a run only
 * when none of its validated candidate jobs was claimed. Claims precede POSTs and survive
 * refusals; a new tail job id (maxFailures > 1) earns a new claim.
 * The run endpoint also reruns cancelled jobs, needed for the aggregator; rerun results only feed classification.
 * Budget exhaustion stops the batch without claiming that run.
 * Continuing after refusal matches main: it left the next run's claim unspent and POSTed it on the next sighting.
 * MQ-RERUN-2: preserve every distinct failure identity. Equal names and timestamps can
 * belong to parallel jobs, so they cannot prove that a failure was copied across reruns.
 * Ambiguous histories require operator inspection at the existing failure cap.
 * MQ-RERUN-3: a finite clock and an Actions run record bound to this repository, merge-group
 * commit and attempt 2 can prove a single rerun lost at 60 min after run_started_at.
 * Cancelled, verdict-less or unfinished attempts qualify; failures never do. Only the live
 * reader supplies these records. Without a clock the historical result is unchanged.
 * Lost evidence buys one fresh queue group, on the first failed_checks removal with no re-add,
 * a CLEAN PR and green main created after the ejection; it never bypasses required checks.
 */
export const RERUN_CANCELLED_REASON = 'rerun cancelled; failure evidence goes to the recovery route';
export const MQ_RERUN_DEADLINE_MS = 3_600_000;
const claims = new WeakMap();
const stamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const completed = check => check.status === 'completed' && Number.isFinite(stamp(check.completed_at));
const actions = check => check.app?.slug === 'github-actions' && check.app?.id === 15368;

export function mqActionsJob(check, repo) {
  try {
    const url = new URL(check.details_url);
    const match = /^\/([^/]+)\/([^/]+)\/actions\/runs\/([1-9][0-9]*)\/job\/([1-9][0-9]*)$/.exec(url.pathname);
    if (url.origin !== 'https://github.com' || url.search || url.hash || !match
      || `${match[1]}/${match[2]}` !== repo || !Number.isSafeInteger(Number(match[4]))) return null;
    return { run: match[3], id: Number(match[4]) };
  } catch { return null; }
}

/** Identity-only discovery, before attempt matching: null-start reruns still need a run read.
 * More than two distinct runs refuses discovery; the caller retains its operator-visible hold. */
export function mqRerunRunIds(checkRuns) {
  const runs = new Set(), failedRuns = new Set();
  for (const original of checkRuns.filter(c => c.conclusion === 'failure' && actions(c)).sort((a, b) => a.id - b.id)) {
    let repo;
    try { repo = new URL(original.details_url).pathname.split('/').slice(1, 3).join('/'); }
    catch { continue; } // No validated Actions identity, so no run can be read.
    const job = mqActionsJob(original, repo);
    if (!job || !Number.isSafeInteger(Number(job.run))) continue;
    const successors = checkRuns.filter(c => c.name === original.name && c.id > original.id
      && actions(c) && mqActionsJob(c, repo)?.run === job.run);
    if (successors.some(c => c.conclusion === 'failure')) failedRuns.add(Number(job.run));
    if (!successors.some(c => !['success', 'failure'].includes(c.conclusion))) continue;
    runs.add(Number(job.run));
  }
  for (const id of failedRuns) runs.delete(id);
  return runs.size > 2 ? [] : [...runs];
}

/**
 * maxFailures > 1: validate the whole attempt chain (same Actions run, same check name, same commit).
 * Returns null (unavailable) on any ambiguity, else { failures, state, candidate }.
 * Order is by Actions job id; timestamps are a strict cross-check, so any disagreement refuses.
 */
function mqChain(checks, repo, commit, original, removedAt) {
  const originalJob = mqActionsJob(original, repo);
  const members = [];
  for (const check of checks) {
    if (check.name !== original.name || check.head_sha !== commit) continue;
    const job = mqActionsJob(check, repo);
    if (!job || job.run !== originalJob.run || check.app?.slug !== 'github-actions' || check.app?.id !== 15368
      || !Number.isFinite(stamp(check.started_at))) return null;
    members.push({ check, id: job.id });
  }
  members.sort((a, b) => a.id - b.id);
  if (members.some((m, i) => i && m.id === members[i - 1].id) || members[0]?.check !== original) return null;
  if (stamp(original.completed_at) >= removedAt) return null;
  for (let i = 0; i < members.length; i++) {
    const { check } = members[i], last = i === members.length - 1;
    if (!last && (!completed(check) || check.conclusion !== 'failure')) return null;
    if (completed(check) && stamp(check.completed_at) < stamp(check.started_at)) return null;
    if (i && stamp(check.started_at) <= stamp(members[i - 1].check.completed_at)) return null;
  }
  const tail = members.at(-1), failures = members.filter(m => m.check.conclusion === 'failure' && completed(m.check)).length;
  const done = completed(tail.check);
  const state = done && tail.check.conclusion === 'success' ? 'confirmed'
    : done && tail.check.conclusion === 'failure' ? 'candidate'
    : !done && ['queued', 'in_progress'].includes(tail.check.status) ? 'pending' : 'incomplete';
  return { failures, state, candidate: tail.id };
}

/** Only complete, commit-bound history can establish a flake or authorize a rerun. */
export function inspectMqReruns({ checks: rawChecks, repo, commit, removedAt, maxFailures = 1, now, rerunRuns }) {
  const checks = rawChecks, ignored = [];
  const clocked = maxFailures === 1 && Number.isFinite(now) && Array.isArray(rerunRuns) && rerunRuns.length > 0;
  const requestTime = original => {
    if (!clocked) return NaN;
    const id = Number(mqActionsJob(original, repo)?.run);
    if (!Number.isSafeInteger(id)) return NaN;
    const records = rerunRuns.filter(r => r?.id === id);
    if (records.length !== 1) return NaN;
    const r = records[0], requested = stamp(r.run_started_at);
    return r.repository?.full_name === repo && r.event === 'merge_group' && r.head_sha === commit
      && r.run_attempt === 2 && requested > stamp(original.completed_at) && requested <= now ? requested : NaN;
  };
  // Keep the existing started-at match. Only a bound attempt-2 record can order a null start.
  const successor = (check, original) => check.id !== original.id && check.name === original.name
    && check.head_sha === commit && mqActionsJob(check, repo)?.run === mqActionsJob(original, repo)?.run
    && mqActionsJob(check, repo)?.id !== mqActionsJob(original, repo)?.id
    && (stamp(check.started_at) > stamp(original.completed_at)
      || clocked && check.id > original.id && actions(original) && actions(check)
        && check.started_at === null && ['queued', 'in_progress'].includes(check.status)
        && Number.isFinite(requestTime(original)));
  const failed = checks.filter(check => check.conclusion === 'failure');
  // Beyond the single-rerun default, refused evidence must hold: a reason keeps the main-red fallback from retrying.
  const refusal = maxFailures === 1 ? undefined : 'rerun chain evidence invalid or ambiguous; operator must inspect failed jobs and enqueue manually';
  const unavailable = { checks, ignored, confirmed: false, candidates: [], candidateJobs: [], reason: refusal };
  if (!Number.isSafeInteger(maxFailures) || maxFailures < 1 || maxFailures > 3) return unavailable;
  if (!failed.length) return { checks, ignored, confirmed: false, candidates: [], candidateJobs: [] };
  const groups = new Map();
  for (const check of failed) {
    const job = mqActionsJob(check, repo);
    if (!job || check.head_sha !== commit || typeof check.name !== 'string' || !check.name.trim()
      || !completed(check) || !Number.isFinite(stamp(check.started_at))
      || stamp(check.started_at) > stamp(check.completed_at)) return unavailable;
    const key = JSON.stringify([job.run, check.name]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(check);
  }
  const originals = [], candidates = [], candidateJobs = [];
  let confirmed = true, retryFailed = false, worst = 0, allCancelled = true, allSettled = true, sawLost = false, pendingNullStart = false;
  for (const failures of groups.values()) {
    failures.sort((a, b) => stamp(a.completed_at) - stamp(b.completed_at));
    const original = failures[0], originalJob = mqActionsJob(original, repo);
    originals.push(original);
    if (stamp(original.completed_at) >= removedAt) return unavailable;
    if (maxFailures > 1) {
      const chain = mqChain(checks, repo, commit, original, removedAt);
      if (!chain) return unavailable;
      worst = Math.max(worst, chain.failures);
      if (chain.failures >= maxFailures) retryFailed = true;
      if (chain.state !== 'confirmed') confirmed = false;
      if (chain.state === 'candidate') {
        candidates.push(chain.candidate);
        candidateJobs.push({ id: chain.candidate, run: originalJob.run });
      }
      continue;
    }
    const attempts = checks.filter(check => successor(check, original));
    if (clocked && attempts.some(check => check.started_at === null)) pendingNullStart = true;
    // A second failure is head-failure evidence, even if a third attempt goes green.
    if (failures.length > 1) retryFailed = true;
    const green = attempts.length === 1 && completed(attempts[0]) && attempts[0].conclusion === 'success'
      && stamp(attempts[0].completed_at) >= stamp(attempts[0].started_at);
    if (!green) confirmed = false;
    const tail = attempts[0], req = requestTime(original);
    const lost = clocked && attempts.length === 1 && actions(original) && actions(tail) && tail.id > original.id
      && now - req >= MQ_RERUN_DEADLINE_MS
      && (tail.started_at === null && ['queued', 'in_progress'].includes(tail.status)
        || stamp(tail.started_at) >= req && (tail.status !== 'completed' || stamp(tail.completed_at) >= req))
      && (['queued', 'in_progress'].includes(tail.status) && tail.conclusion === null
        || completed(tail) && ['cancelled', 'timed_out', 'skipped', 'neutral', 'stale', 'action_required'].includes(tail.conclusion)
          && stamp(tail.completed_at) >= stamp(tail.started_at));
    if (lost) sawLost = true;
    if (!green && !lost) allSettled = false;
    // RC: a terminal cancelled rerun is not "pending"; every group must have exactly one completed cancelled attempt.
    if (attempts.length !== 1 || !completed(attempts[0]) || attempts[0].conclusion !== 'cancelled') allCancelled = false;
    if (!attempts.length && failures.length === 1) {
      candidates.push(originalJob.id);
      candidateJobs.push(originalJob);
    }
  }
  const originalIds = new Set(originals.map(check => check.id));
  // Leave unrelated unknown/in-progress checks visible to the caller's fail-closed validation.
  const selected = checks.filter(check => originalIds.has(check.id) || ![...groups.values()].some(group => {
    const original = group[0];
    if (clocked) return successor(check, original);
    return check.name === original.name && check.head_sha === commit
      && mqActionsJob(check, repo)?.run === mqActionsJob(original, repo).run
      && stamp(check.started_at) > stamp(original.completed_at);
  }));
  const lost = clocked && !retryFailed && sawLost && allSettled;
  const heldReason = retryFailed ? `rerun failed${maxFailures > 1 ? ` ${worst}/${maxFailures}` : ''}; operator must inspect failed jobs and enqueue manually`
    : !confirmed && !candidates.length ? (maxFailures === 1 && allCancelled
      ? RERUN_CANCELLED_REASON
      : 'rerun pending or incomplete; operator must inspect failed jobs before retrying') : null;
  return { checks: selected, ignored, confirmed: confirmed && !retryFailed, failures: worst || undefined,
    ...(lost ? { lost: true, heldReason } : {}),
    ...(clocked && !lost && pendingNullStart ? { pendingNullStart: true } : {}),
    candidates: retryFailed ? [] : [...new Set(candidates)],
    candidateJobs: retryFailed ? [] : candidateJobs,
    reason: lost ? null : heldReason };
}

/** Injected, argv-only IO; claim before POST so ambiguous failures cannot cause repeated requests. */
export function requestMqReruns({ attempts, repo, exec, scope = exec, eligible, dryRun = false, spend = () => {} }) {
  if (!eligible || attempts.confirmed) return { reason: attempts.reason ?? null };
  if (attempts.reason) return { reason: attempts.reason };
  if (dryRun && attempts.candidates.length) return { reason: 'dry-run: rerun not requested; operator must inspect failed jobs' };
  if (attempts.candidates.length > 10)
    return { reason: 'failed jobs exceed 10-job limit; operator must inspect failed jobs and enqueue manually' };
  if (!attempts.candidates.length) return { reason: null };
  const missingRun = { reason: 'rerun run evidence missing; operator must inspect failed jobs and enqueue manually' };
  const ids = new Set(attempts.candidates), mappedIds = new Set(), runs = new Map();
  if (ids.size !== attempts.candidates.length || !Array.isArray(attempts.candidateJobs)
    || attempts.candidateJobs.length !== ids.size) return missingRun;
  for (const job of attempts.candidateJobs) {
    if (!job || !Number.isSafeInteger(job.id) || job.id < 1 || !ids.has(job.id) || mappedIds.has(job.id)
      || typeof job.run !== 'string' || !/^[1-9][0-9]*(?![\s\S])/.test(job.run)) return missingRun;
    mappedIds.add(job.id);
    if (!runs.has(job.run)) runs.set(job.run, []);
    runs.get(job.run).push(job.id);
  }
  const requests = [...runs].sort(([a], [b]) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
    .map(([run, jobs]) => ({ run, keys: jobs.sort((a, b) => a - b).map(id => `${repo}#${id}`) }));
  let spent = claims.get(scope);
  if (!spent) { spent = new Set(); claims.set(scope, spent); }
  const unclaimed = requests.filter(({ keys }) => keys.every(key => !spent.has(key)));
  if (spent.size + unclaimed.reduce((total, { keys }) => total + keys.length, 0) > 10000)
    return { reason: 'rerun claim limit reached; operator must inspect Actions and enqueue manually' };
  let accepted = 0, refused = 0;
  for (const { run, keys } of requests) {
    if (keys.some(key => spent.has(key))) continue;
    try { spend(); }
    catch { return { reason: 'rerun evidence budget exhausted; operator must inspect failed jobs and enqueue manually' }; }
    for (const key of keys) spent.add(key);
    try {
      exec('gh', ['api', '-X', 'POST', `repos/${repo}/actions/runs/${run}/rerun-failed-jobs`], {
        encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'], throttle: { maxAttempts: 1 },
      });
      accepted++;
    } catch { refused++; }
  }
  return { reason: accepted && refused ? 'rerun requested for some runs and refused for others; operator must inspect Actions before retrying'
    : refused ? 'rerun request refused or unreadable; operator must inspect Actions before retrying'
      : 'rerun requested; wait for successful rerun evidence before enqueueing' };
}
