import { randomUUID } from 'node:crypto';
import { isInformationalNote, isStatusOnlyNote } from '../../scripts/lib/pr-comment-policy.mjs';
import { noteHeadline } from '../../scripts/conveyor/reconcile-note-comment.mjs';
import { canonicalizeSlug } from '../../scripts/lib/constellation-repos.mjs';

const PHASES = ['fix', 'ciHeal', 'hungCi', 'mainRedRebase', 'missingRun', 'promoteDraft', 'notes'];
const BUDGET_PHASES = new Set(['fix', 'ci-heal', 'hung-ci', 'main-red-rebase', 'missing-run', 'promote-draft', 'notes', 'orphan-guard', 'snapshot']);
const MAX_BYTES = 1024 * 1024;
const millis = n => Number.isSafeInteger(n) && n >= 0;
const encoded = value => JSON.stringify(value);
const compare = (a, b) => encoded(a) < encoded(b) ? -1 : encoded(a) > encoded(b) ? 1 : 0;
const unique = values => [...new Map(values.map(value => [encoded(value), value])).values()].sort(compare);
const hasHandle = value => typeof value === 'string' && value.trim().length > 0 && !/^refused:/.test(value.trim());

/** Same launch evidence as the dispatch-time tagger, without its cross-refusal veto.
 * A launch and a refusal can coexist: the snapshot must retain both observations. */
export function confirmedFixLaunch(d) {
  return d?.pr != null && d.kind !== 'ci-heal-salvage'
    && !d.held && d.launched !== 'unverified' && d.ok !== false && !d.error && !d.refused && !d.failed
    && !['failed', 'held', 'refused', 'error'].includes(d.status)
    && !['failed', 'held', 'refused', 'error'].includes(d.outcome)
    && d.claim?.ok !== false
    && ((hasHandle(d.agentId) && d.agentId !== d.sessionId) || (d.resumed === true && hasHandle(d.sessionId)));
}

/** Pure bounded projection of ONE completed tick, never a fresh GitHub/host read.
 * repoSlugs is the daemon's configured alias -> slug mapping. A successful fan-out entry
 * accounts for that phase's discovery; shared discovery has its own explicit evidence.
 * pendingFixQueue is affirmative pending-queue admission evidence, if a producer supplies it.
 * scopeRanks alone never implies admission. Counts describe evidence before output bounds. */
export function buildFixDecisionSnapshot(result, {
  repoSlugs, intervalMs, now = Date.now, uuid = randomUUID, informationalKinds,
  headline = noteHeadline,
} = {}) {
  let complete = true;
  const invalid = () => { complete = false; };
  const array = value => { if (!Array.isArray(value)) { invalid(); return []; } return value; };
  const string = value => {
    if (typeof value !== 'string' || !value.trim()) { invalid(); return ''; }
    const points = [...value];
    if (points.length > 500) { invalid(); return points.slice(0, 500).join(''); }
    return value;
  };
  const aliases = new Map();
  if (!repoSlugs || typeof repoSlugs !== 'object' || Array.isArray(repoSlugs)) invalid();
  for (const [alias, slug] of Object.entries(repoSlugs ?? {})) {
    if (typeof slug !== 'string' || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(slug) || [...slug].length > 500) { invalid(); continue; }
    for (const name of [alias.toLowerCase(), slug.toLowerCase()]) {
      if (aliases.has(name) && aliases.get(name) !== slug.toLowerCase()) { invalid(); aliases.set(name, null); }
      else if (!aliases.has(name)) aliases.set(name, slug.toLowerCase());
    }
  }
  const repoIdentity = value => {
    const repo = typeof value === 'string' ? aliases.get(canonicalizeSlug(value.toLowerCase())) : null;
    if (!repo) { invalid(); return null; }
    return repo;
  };
  const repositories = new Map(), rows = new Map();
  const counts = Object.fromEntries(['admittedQueues', 'qualifyingLaunches', 'dispatchRefusals', 'reconcileRefusals', 'operatorAsks', 'repoFailures']
    .map(key => [key, { raw: 0, deduplicated: 0, retained: 0 }]));
  counts.observedRanks = { raw: 0, deduplicated: 0 };
  const repoEntry = repo => {
    if (!repositories.has(repo)) repositories.set(repo, { repo, ok: true, errors: [] });
    return repositories.get(repo);
  };
  const failRepo = (repo, error) => {
    invalid(); if (!repo) return;
    counts.repoFailures.raw += 1;
    const entry = repoEntry(repo); entry.ok = false;
    entry.errors.push(string(error));
  };
  const rowFor = (value, parent, create = true) => {
    if (!value || typeof value !== 'object') { invalid(); return null; }
    const parentRepo = parent === undefined ? null : repoIdentity(parent);
    const repo = Object.hasOwn(value, 'repo') ? repoIdentity(value.repo) : parentRepo;
    // Compare canonical identities before creating a row or recording any evidence.
    if (parent !== undefined && (!parentRepo || repo !== parentRepo)) { invalid(); return null; }
    const pr = value.pr ?? value.prNumber;
    if (!repo || !Number.isSafeInteger(pr) || pr <= 0) { invalid(); return null; }
    if (value.pr != null && value.prNumber != null && value.pr !== value.prNumber) { invalid(); return null; }
    repoEntry(repo);
    const key = `${repo}#${pr}`;
    if (!create && !rows.has(key)) { invalid(); return null; }
    if (!rows.has(key)) rows.set(key, { repo, pr, dispatched: false, queued: null, refusals: [], operatorAsks: [], ranks: [], admissions: [] });
    return rows.get(key);
  };
  const omitted = (node, repo, phase) => {
    let valid = true;
    const reject = () => { valid = false; invalid(); };
    if (!node || typeof node !== 'object' || Array.isArray(node)) { reject(); return false; }
    for (const key of ['authPaused', 'inlineDisabled', 'independentlyRunning', 'yieldedForAdoption', 'deadlineSkipped', 'discoveryIncomplete', 'omitted']) {
      if (Object.hasOwn(node, key) && node[key] !== false) reject();
    }
    if (Object.hasOwn(node, 'readDeferred')) reject();
    if (Object.hasOwn(node, 'error') || (Object.hasOwn(node, 'ok') && node.ok !== true)) reject();
    for (const key of ['discoveryDeferred', 'deferred', 'budgetSkipped', 'skipped']) {
      if (!Object.hasOwn(node, key) || (key === 'skipped' && node[key] === false)) continue;
      const value = node[key];
      if (!Array.isArray(value) || value.length) {
        reject();
        if (repo) {
          const detail = Array.isArray(value) ? encoded(value) : 'malformed omission list';
          failRepo(repo, `${phase} ${key}: ${detail}`);
        }
      }
    }
    if (node.nextCursor != null) reject();
    return valid;
  };
  result ??= {};
  omitted(result);
  const participants = new Set(array(result.repos).map(entry => repoIdentity(entry?.repo)).filter(Boolean));
  for (const repo of participants) repoEntry(repo);
  if (typeof result.authPaused !== 'boolean') invalid();
  for (const [name, budget] of Object.entries(result.budgets ?? {})) {
    if (BUDGET_PHASES.has(name) && (budget?.hit || budget?.skipped?.length)) invalid();
  }
  for (const [name, count] of Object.entries(result.phasePrCounts ?? {})) if (BUDGET_PHASES.has(name) && count?.deferred) invalid();
  const discovery = result.decisionDiscovery;
  if (!discovery || typeof discovery.required !== 'boolean') invalid();
  else {
    const discovered = new Set();
    for (const entry of array(discovery.repos)) {
      const repo = repoIdentity(entry?.repo); if (!repo) continue;
      discovered.add(repo); repoEntry(repo);
      if (entry.ok !== true) failRepo(repo, entry.error ?? 'shared discovery unverified');
    }
    if (discovery.required && [...participants].some(repo => !discovered.has(repo))) invalid();
  }
  for (const phase of PHASES) {
    const evidence = result.decisionPhases?.[phase];
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
      invalid();
      for (const repo of participants) failRepo(repo, `${phase} phase omitted or unreadable`);
      continue;
    }
    omitted(evidence);
    if ((Object.hasOwn(evidence, 'error') || evidence.ok === false) && evidence.repo != null) {
      failRepo(repoIdentity(evidence.repo), evidence.error ?? `${phase} failed`);
    }
    const accounted = new Set();
    for (const entry of array(evidence.repos)) {
      const repo = repoIdentity(entry?.repo); if (!repo) continue;
      accounted.add(repo); repoEntry(repo); omitted(entry, repo, phase);
      if (entry.error || entry.ok === false) failRepo(repo, entry.error ?? `${phase} failed`);
      if (!entry.result || typeof entry.result !== 'object' || Array.isArray(entry.result)) { invalid(); continue; }
      omitted(entry.result, repo, phase);
      if (entry.result.error || entry.result.ok === false) failRepo(repo, entry.result.error ?? `${phase} failed`);
      if (Object.hasOwn(entry.result, 'readDeferred')) failRepo(repo, `${phase} discovery deferred or unreadable`);
      if (Object.hasOwn(entry.result, 'applied')) {
        if (!Array.isArray(entry.result.applied)) failRepo(repo, `${phase} applied results unreadable`);
        else for (const action of entry.result.applied) {
          if (!omitted(action, repo, phase) || action.ok !== true) failRepo(repo, `${phase} applied action failed, deferred or unverified`);
        }
      }
      if (phase !== 'fix') continue;
      for (const rank of array(entry.result.scopeRanks ?? [])) {
        const row = rowFor(rank, repo); if (!row) continue;
        counts.observedRanks.raw += 1;
        if (!Number.isSafeInteger(rank.rank) || rank.rank < 1 || !Number.isFinite(rank.score)) { invalid(); continue; }
        row.ranks.push({ rank: rank.rank, score: rank.score });
      }
      for (const queued of array(entry.result.pendingFixQueue ?? [])) {
        const row = rowFor(queued, repo, false); if (!row) continue;
        if (!Number.isSafeInteger(queued.rank) || queued.rank < 1 || !Number.isFinite(queued.score)) { invalid(); continue; }
        counts.admittedQueues.raw += 1;
        row.admissions.push({ rank: queued.rank, score: queued.score });
      }
    }
    for (const repo of participants) if (!accounted.has(repo)) failRepo(repo, `${phase} omitted repository`);
    if (phase === 'fix' || phase === 'ciHeal') {
      for (const action of array(evidence.dispatched)) {
        const row = rowFor(action); if (!row) continue;
        if (confirmedFixLaunch(action)) { counts.qualifyingLaunches.raw += 1; row.dispatched = true; }
      }
    }
  }
  for (const [key, layer] of [['refusals', 'dispatch'], ['reconcileRefusals', 'reconcile']]) {
    for (const refusal of array(result[key])) {
      if (refusal?.kind === 'tick-failed') {
        failRepo(repoIdentity(refusal.repo), refusal.why);
        if ((refusal.pr ?? refusal.prNumber) == null) continue;
      }
      // Repository-level refusals do not enter the PR population.
      if ((refusal?.pr ?? refusal?.prNumber) == null) { repoIdentity(refusal?.repo); invalid(); continue; }
      const row = rowFor(refusal); if (!row) continue;
      counts[layer === 'dispatch' ? 'dispatchRefusals' : 'reconcileRefusals'].raw += 1;
      // Keep raw strings until sorting/deduplication; clipping first can collapse distinct evidence.
      row.refusals.push({ layer, kind: refusal.kind, why: refusal.why });
    }
  }
  const granted = new Set();
  for (const grant of array(result.autoRoundGrants)) {
    const repo = repoIdentity(grant?.repo), pr = grant?.pr ?? grant?.prNumber;
    if (!repo || !Number.isSafeInteger(pr) || pr <= 0) { invalid(); continue; }
    if (['granted', 'already-granted', 'deferred'].includes(grant.action)) granted.add(`${repo}#${pr}`);
    if (grant.action === 'stuck') {
      const row = rowFor(grant); if (!row) continue;
      const ask = { kind: 'at-round-limit', text: grant.why };
      counts.operatorAsks.raw += 1;
      row.operatorAsks.push({ ...ask, headline: headline(ask) });
    }
  }
  if (!Array.isArray(informationalKinds) || informationalKinds.some(k => typeof k !== 'string')) { invalid(); informationalKinds = []; }
  for (const ask of array(result.notes)) {
    if (ask?.kind === 'ci-heal-escalation-moot' || isInformationalNote(ask, { kinds: informationalKinds }) || isStatusOnlyNote(ask)) continue;
    const repo = repoIdentity(ask?.repo), pr = ask?.pr ?? ask?.prNumber;
    if (ask?.kind === 'round-cap-exhausted' && granted.has(`${repo}#${pr}`)) continue;
    const row = rowFor(ask); if (!row) continue;
    counts.operatorAsks.raw += 1;
    row.operatorAsks.push({ kind: ask.kind, text: ask.text, headline: headline(ask) });
  }
  for (const row of rows.values()) {
    if (row.ranks.length) counts.observedRanks.deduplicated += 1;
    const ranks = unique(row.ranks), admissions = unique(row.admissions);
    if (ranks.length > 1 || admissions.length > 1) invalid();
    if (row.admissions.length) counts.admittedQueues.deduplicated += 1;
    if (ranks.length === 1 && admissions.length === 1 && encoded(ranks[0]) === encoded(admissions[0])) row.queued = ranks[0];
    else if (admissions.length) invalid();
    if (row.dispatched) counts.qualifyingLaunches.deduplicated += 1;
    row.refusals = unique(row.refusals); row.operatorAsks = unique(row.operatorAsks);
    counts.dispatchRefusals.deduplicated += row.refusals.filter(r => r.layer === 'dispatch').length;
    counts.reconcileRefusals.deduplicated += row.refusals.filter(r => r.layer === 'reconcile').length;
    counts.operatorAsks.deduplicated += row.operatorAsks.length;
    if (row.refusals.length > 32 || row.operatorAsks.length > 32) invalid();
    const refusals = row.refusals.map(r => ({ layer: r.layer, kind: string(r.kind), why: string(r.why) }));
    const asks = row.operatorAsks.map(a => ({ kind: string(a.kind), text: string(a.text), headline: string(a.headline) }));
    row.refusals = unique(refusals.slice(0, 32)); row.operatorAsks = unique(asks.slice(0, 32));
    delete row.ranks; delete row.admissions;
  }
  const completed = now();
  const duration = millis(intervalMs) && millis(result.passMs) ? 3 * intervalMs + result.passMs : null;
  const timeValid = millis(duration);
  if (!timeValid || !millis(completed)) invalid();
  const tickId = string(uuid());
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tickId)) invalid();
  counts.union = rows.size;
  const allRepos = [...repositories.values()].map(({ repo, ok, errors }) => ({ repo, ok,
    ...(errors.length ? { error: string(unique(errors).join('; ')) } : {}) })).sort(compare);
  counts.repoFailures.deduplicated = allRepos.filter(r => !r.ok).length;
  if (rows.size > 500 || allRepos.length > 100) invalid();
  const record = { version: 1, tickId, completedAt: millis(completed) ? completed : 0,
    staleAfterMs: timeValid ? duration : 0, complete, repos: allRepos.slice(0, 100), prs: [...rows.values()].sort(compare).slice(0, 500) };
  const bytes = () => Buffer.byteLength(`${JSON.stringify(record, null, 2)}\n`, 'utf8');
  // Each iteration removes one bounded row. PR evidence is discarded before repository health.
  while (bytes() > MAX_BYTES && (record.prs.length || record.repos.length)) {
    record.complete = false;
    if (record.prs.length) record.prs.pop(); else record.repos.pop();
  }
  if (bytes() > MAX_BYTES) Object.assign(record, { tickId: randomUUID(), complete: false, repos: [], prs: [] });
  for (const row of record.prs) {
    counts.admittedQueues.retained += Number(row.queued !== null);
    counts.qualifyingLaunches.retained += Number(row.dispatched);
    counts.dispatchRefusals.retained += row.refusals.filter(r => r.layer === 'dispatch').length;
    counts.reconcileRefusals.retained += row.refusals.filter(r => r.layer === 'reconcile').length;
    counts.operatorAsks.retained += row.operatorAsks.length;
  }
  counts.repoFailures.retained = record.repos.filter(r => !r.ok).length;
  counts.retainedPrs = record.prs.length;
  return { record, counts };
}
