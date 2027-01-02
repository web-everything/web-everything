/** Drain-side cancellation of merge_group runs made obsolete by queue rebuilds (card 258). */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readDeclaredSettings } from './settings-files.mjs';
import { PLATFORM_PREFERENCES_PATH } from './merge-delivery-policy.mjs';

const queueRun = run => run.event === 'merge_group' && run.status !== 'completed' && run.head_branch?.startsWith('gh-readonly-queue/');

/** Keep reason for a second attempt: the drain asks for it after the queue dropped the entry, so its branch is gone. */
export const QUEUE_RERUN_EVIDENCE = 'rerun-evidence';
// Unread facts (null) keep the run for this round; the attempt's own job time limits end it in any case.
const rerunStillWanted = facts => !facts || (facts.state === 'OPEN' && !facts.inQueue && facts.head === facts.testedHead);

/** Pure apart from the injected reader: only missing/rebuilt refs justify cancellation; age guards ref-creation races. */
export function planObsoleteRunCancels({ runs, liveRefs, nowMs, settings, readRerunFacts = () => null }) {
  const cancel = [], keep = [];
  const refs = liveRefs instanceof Map ? liveRefs : new Map(Object.entries(liveRefs));
  for (const run of runs) {
    if (!queueRun(run)) continue;
    const ageMs = nowMs - Date.parse(run.created_at);
    if (!Number.isFinite(ageMs)) { keep.push({ id: run.id, reason: 'invalid-created-at' }); continue; }
    if (ageMs < settings.minAgeSeconds * 1000) { keep.push({ id: run.id, reason: 'too-young' }); continue; }
    const reason = !refs.has(run.head_branch) ? 'ref-deleted' : refs.get(run.head_branch) !== run.head_sha ? 'ref-rebuilt' : null;
    if (!reason) keep.push({ id: run.id, reason: 'live-ref' });
    else if (run.run_attempt > 1 && rerunStillWanted(readRerunFacts(run))) keep.push({ id: run.id, reason: QUEUE_RERUN_EVIDENCE });
    else cancel.push({ id: run.id, name: run.name, headBranch: run.head_branch, reason });
  }
  return { cancel: cancel.sort((a, b) => a.id - b.id), keep };
}

/** Resolve each key independently; injected settings/platform objects bypass disk reads. */
export function resolveCancelObsoleteRunsSettings({ env = process.env, settings, platform } = {}) {
  const invalid = [];
  const repoSettings = () => settings ??= (env?.VITEST || env?.WE_UNDER_TEST) ? {} : readDeclaredSettings().settings;
  const platformSettings = () => {
    if (platform === undefined) {
      try { platform = JSON.parse(readFileSync(PLATFORM_PREFERENCES_PATH, 'utf8')); }
      catch { platform = {}; }
    }
    return platform;
  };
  const resolve = (key, envKey, standard, validate) => {
    const layers = [
      ['env', () => env?.[envKey]],
      ['repo', () => repoSettings()?.mergeQueue?.[key]],
      ['platform', () => platformSettings()?.mergeQueue?.[key]],
    ];
    for (const [source, read] of layers) {
      const raw = read();
      if (raw === undefined) continue;
      const value = source === 'env' && typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
      if (validate(value)) return { value, source };
      invalid.push(`${source}.mergeQueue.${key}`);
    }
    return { value: standard, source: 'standard' };
  };
  const on = resolve('cancelObsoleteRuns', 'WE_MERGE_QUEUE_CANCEL_OBSOLETE_RUNS', 'on', v => v === 'on' || v === 'off');
  const age = resolve('cancelObsoleteRunsMinAgeSeconds', 'WE_MERGE_QUEUE_CANCEL_OBSOLETE_RUNS_MIN_AGE_SECONDS', 30, v => Number.isSafeInteger(v) && v >= 0);
  return { cancelObsoleteRuns: on.value, minAgeSeconds: age.value, sources: { cancelObsoleteRuns: on.source, minAgeSeconds: age.source }, invalid };
}

export function formatCancelObsoleteRunsSettings(s) {
  return `merge-queue: cancelObsoleteRuns=${s.cancelObsoleteRuns} (${s.sources.cancelObsoleteRuns}), minAgeSeconds=${s.minAgeSeconds} (${s.sources.minAgeSeconds})${s.invalid.length ? `; ignored invalid: ${s.invalid.join(', ')}` : ''}`;
}

const errorLine = error => String(error?.stderr || error?.message || error).trim().split('\n')[0];

// The branch name holds the pull request number only. The head the run tests is the second parent of its group
// commit, which is what the drain reads from a removal record (`beforeCommit.parents[1]`); state, head and queue
// membership come with it in one call.
const QUEUE_PR = /^gh-readonly-queue\/.+\/pr-([1-9][0-9]*)-[0-9a-f]{40}$/;
const RERUN_FACTS_QUERY = 'query($owner:String!,$name:String!,$pr:Int!,$oid:GitObjectID!){repository(owner:$owner,name:$name){pullRequest(number:$pr){state headRefOid isInMergeQueue} object(oid:$oid){... on Commit{parents(first:2){nodes{oid}}}}}}';

// All the fact reads of one sweep together get this long; a retry not asked about by then is kept for the next one.
const RERUN_FACTS_BUDGET_MS = 60000;
const PR_STATES = new Set(['OPEN', 'CLOSED', 'MERGED']);
const commitId = value => (typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : null);

/** Null when the facts cannot be read. A closed or queued pull request needs no tested head. */
function readPrRerunFacts({ api, repo, run, number }) {
  try {
    const [owner, name] = repo.split('/');
    const answer = JSON.parse(api(['graphql', '-f', `query=${RERUN_FACTS_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${number}`, '-f', `oid=${run.head_sha}`]));
    const pr = answer?.data?.repository?.pullRequest;
    if (answer?.errors?.length || !PR_STATES.has(pr?.state) || typeof pr.isInMergeQueue !== 'boolean') return null;
    const head = commitId(pr.headRefOid);
    const parent = answer.data.repository.object?.parents?.nodes?.[1]?.oid;
    const testedHead = commitId(parent);
    if (!head || (parent && !testedHead) || (pr.state === 'OPEN' && !pr.isInMergeQueue && !testedHead)) return null;
    return { state: pr.state, inQueue: pr.isInMergeQueue, head, testedHead };
  } catch { return null; }
}

/** Thin synchronous IO shell. All reads finish before the first cancellation; failures never escape. */
export function cancelObsoleteQueueRuns({ repo, exec = execFileSync, nowMs = Date.now(), settings = resolveCancelObsoleteRunsSettings(), dryRun = false, log = process.stderr, clock = Date.now }) {
  const say = line => typeof log === 'function' ? log(line) : log.write(`${line}\n`);
  say(formatCancelObsoleteRunsSettings(settings));
  if (settings.cancelObsoleteRuns === 'off') { say('merge-queue: obsolete run cancellation is off'); return { off: true }; }
  const api = (args, timeout = 30000) => exec('gh', ['api', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout, maxBuffer: 32 * 1024 * 1024 });
  const attempts = new Map();
  let plan;
  try {
    // --slurp makes paginated JSON a single parseable array of pages, including empty refs.
    const runs = [];
    for (const status of ['in_progress', 'queued']) {
      const response = JSON.parse(api([`repos/${repo}/actions/runs?event=merge_group&status=${status}&per_page=100`, '--paginate', '--slurp']));
      const pages = Array.isArray(response) ? response : [response];
      if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page?.workflow_runs))) throw new Error('invalid workflow runs response');
      runs.push(...pages.flatMap(page => page.workflow_runs));
    }
    // Read refs LAST: a missing ref for a previously listed run is evidence of deletion.
    const response = JSON.parse(api([`repos/${repo}/git/matching-refs/heads/gh-readonly-queue/`, '--paginate', '--slurp']));
    const pages = Array.isArray(response) && response.length && !Array.isArray(response[0]) ? [response] : response;
    if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) throw new Error('invalid queue refs response');
    const refs = pages.flat();
    if (refs.some(ref => typeof ref?.ref !== 'string' || !ref.ref.startsWith('refs/heads/gh-readonly-queue/') || typeof ref?.object?.sha !== 'string' || !ref.object.sha)) throw new Error('invalid queue ref');
    const liveRefs = new Map(refs.map(ref => [ref.ref.slice('refs/heads/'.length), ref.object.sha]));
    // A run can move from queued to in_progress between paginated reads; cancel each id only once.
    const known = new Map();
    let spentMs = 0;
    const factsFor = run => {
      const number = QUEUE_PR.exec(run.head_branch)?.[1];
      if (!number) return null;
      const key = `${number}:${run.head_sha}`;
      const left = RERUN_FACTS_BUDGET_MS - spentMs;
      if (!known.has(key) && left > 0) {
        const started = clock();
        known.set(key, readPrRerunFacts({ api: args => api(args, Math.min(left, 30000)), repo, run, number }));
        spentMs += clock() - started;
      }
      return known.get(key) ?? null;
    };
    const readRerunFacts = run => {
      const facts = factsFor(run);
      if (rerunStillWanted(facts)) say(`merge-queue: keeping second attempt of merge_group run ${run.id} on ${run.head_branch} (${facts ? 'pull request open at the tested head' : 'pull request facts unreadable, asked again next round'})`);
      return facts;
    };
    for (const run of runs) attempts.set(run.id, run.run_attempt);
    plan = planObsoleteRunCancels({ runs: [...new Map(runs.map(run => [run.id, run])).values()], liveRefs, nowMs, settings, readRerunFacts });
  } catch (e) {
    const error = errorLine(e);
    say(`⚠ merge-queue: obsolete run read failed (${error}); no runs cancelled`);
    return { error };
  }
  // The cancel endpoint takes the run id alone and so reaches whatever attempt is running by then.
  const unchanged = id => {
    const listed = attempts.get(id);
    if (!Number.isInteger(listed) || listed < 1) return false;
    try {
      const now = JSON.parse(api([`repos/${repo}/actions/runs/${id}`]));
      return now?.run_attempt === listed && typeof now.status === 'string' && now.status !== 'completed';
    } catch { return false; }
  };
  const cancelled = [], failed = [];
  for (const run of plan.cancel) {
    const detail = `merge_group run ${run.id} ${JSON.stringify(run.name)} on ${run.headBranch} (${run.reason})`;
    if (dryRun) { say(`✂ would cancel ${detail}`); continue; }
    if (!unchanged(run.id)) { say(`merge-queue: not cancelled ${detail}: its attempt changed or could not be read`); continue; }
    try {
      api(['-X', 'POST', `repos/${repo}/actions/runs/${run.id}/cancel`]);
      cancelled.push(run);
      say(`✂ cancelled ${detail}`);
    } catch (e) {
      const error = errorLine(e);
      failed.push({ ...run, error });
      say(`⚠ failed to cancel ${detail}: ${error}`);
    }
  }
  return { considered: plan.cancel.length + plan.keep.length, cancelled, failed, kept: plan.keep.length, dryRun };
}
