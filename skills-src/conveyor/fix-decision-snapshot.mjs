import { randomUUID } from 'node:crypto';
import { CONSTELLATION_REPOS } from '../../scripts/lib/constellation-repos.mjs';
import { validDecisionOutcome } from '../../scripts/lib/decision-outcome.mjs';

const canonical = new Set(Object.values(CONSTELLATION_REPOS).map(repo => repo.slug));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonblank = value => typeof value === 'string' && value.trim().length > 0;
const millis = value => Number.isSafeInteger(value) && value >= 0;
const encoded = value => JSON.stringify(value);
const compare = (a, b) => encoded(a) < encoded(b) ? -1 : encoded(a) > encoded(b) ? 1 : 0;
const unique = values => [...new Map(values.map(value => [encoded(value), value])).values()].sort(compare);
const MAX_BYTES = 1024 * 1024;

/** Pure bounded projection. Missing evidence remains unknown; no secondary reads or payload inference. */
export function buildFixDecisionSnapshot(result, { declaredRepos, intervalMs, now = Date.now, uuid = randomUUID } = {}) {
  const globalReasons = [], repositories = new Map(), rows = new Map();
  const counts = Object.fromEntries(['qualifyingLaunches', 'dispatchRefusals', 'reconcileRefusals', 'operatorAsks', 'repoFailures']
    .map(key => [key, { raw: 0, deduplicated: 0, retained: 0 }]));
  const clip = value => {
    const points = [...value];
    if (points.length <= 500) return value;
    globalReasons.push('truncated string'); return points.slice(0, 500).join('');
  };
  const fail = (repo, reason) => {
    if (repositories.has(repo)) { repositories.get(repo).push(reason); counts.repoFailures.raw += 1; }
    else globalReasons.push(reason);
  };
  if (!Array.isArray(declaredRepos) || !declaredRepos.length) globalReasons.push('malformed declaredRepos');
  else for (const [i, repo] of declaredRepos.entries()) {
    if (!canonical.has(repo)) { globalReasons.push(`undeclared-repo declaredRepos[${i}]`); continue; }
    if (repositories.has(repo)) globalReasons.push(`contradictory declaredRepos[${i}]`);
    else repositories.set(repo, []);
  }
  if (!repositories.size) globalReasons.push('malformed declaredRepos');
  const declared = [...repositories.keys()].sort();
  const tick = result?.decisionTick;
  const tickKeys = ['v', 'passMs', 'declared', 'reasons', 'repos'];
  const tickValid = object(tick) && Object.keys(tick).length === tickKeys.length && tickKeys.every(key => Object.hasOwn(tick, key))
    && tick.v === 1 && millis(tick.passMs) && Array.isArray(tick.declared) && Array.isArray(tick.reasons)
    && tick.reasons.every(nonblank) && Array.isArray(tick.repos);
  if (!tickValid) globalReasons.push('malformed-outcome decisionTick');
  else {
    globalReasons.push(...tick.reasons);
    if (encoded([...tick.declared].sort()) !== encoded(declared)) globalReasons.push('contradictory decisionTick.declared');
    const seen = new Set();
    for (const [i, entry] of tick.repos.entries()) {
      if (!object(entry) || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'repo')
        || !Array.isArray(entry.reasons) || !entry.reasons.every(nonblank)) { globalReasons.push('malformed-outcome decisionTick'); continue; }
      if (!repositories.has(entry.repo)) { globalReasons.push(`undeclared-repo decisionTick.repos[${i}]`); continue; }
      if (seen.has(entry.repo)) fail(entry.repo, `contradictory decisionTick.repos[${i}]`);
      seen.add(entry.repo); for (const reason of entry.reasons) fail(entry.repo, reason);
    }
    for (const repo of declared) if (!seen.has(repo)) fail(repo, `missing-outcome decisionTick ${repo}`);
  }
  const rowFor = (repo, pr) => {
    const key = `${repo}#${pr}`;
    if (!rows.has(key)) rows.set(key, { repo, pr, dispatched: false, queued: null, refusals: [], operatorAsks: [] });
    return rows.get(key);
  };
  for (const [slot, phase] of [['fix', 'fix'], ['ciHeal', 'ci-heal'], ['notes', 'notes']]) {
    const decisions = result?.decisionPhases?.[slot], seen = new Set();
    if (!Array.isArray(decisions)) globalReasons.push(`malformed-outcome ${slot}`);
    for (const [i, entry] of (Array.isArray(decisions) ? decisions : []).entries()) {
      if (!object(entry) || !repositories.has(entry.repo)) { globalReasons.push(`undeclared-repo ${slot}[${i}]`); continue; }
      const { repo, decision } = entry;
      if (seen.has(repo)) fail(repo, `contradictory ${slot} ${repo}`);
      seen.add(repo);
      if (!validDecisionOutcome(decision)) { fail(repo, `malformed-outcome ${slot} ${repo}`); continue; }
      if (decision.phase !== phase) { fail(repo, `misplaced-outcome ${slot} ${repo}`); continue; }
      for (const reason of decision.reasons) fail(repo, reason);
      for (const pr of decision.launches) {
        if (phase === 'notes') { fail(repo, `misplaced-outcome notes launch ${repo}`); continue; }
        counts.qualifyingLaunches.raw += 1; rowFor(repo, pr).dispatched = true;
      }
      for (const refusal of decision.refusals) {
        if (refusal.pr === null) { fail(repo, `repo-refusal ${refusal.kind}`); continue; }
        counts[refusal.layer === 'dispatch' ? 'dispatchRefusals' : 'reconcileRefusals'].raw += 1;
        const { layer, kind, why } = refusal; rowFor(repo, refusal.pr).refusals.push({ layer, kind, why });
      }
      for (const { pr, kind, text } of decision.notes) { counts.operatorAsks.raw += 1; rowFor(repo, pr).operatorAsks.push({ kind, text }); }
    }
    for (const repo of declared) if (!seen.has(repo)) fail(repo, `missing-outcome ${slot} ${repo}`);
  }
  for (const row of rows.values()) {
    if (row.dispatched) counts.qualifyingLaunches.deduplicated += 1;
    row.refusals = unique(row.refusals); row.operatorAsks = unique(row.operatorAsks);
    counts.dispatchRefusals.deduplicated += row.refusals.filter(r => r.layer === 'dispatch').length;
    counts.reconcileRefusals.deduplicated += row.refusals.filter(r => r.layer === 'reconcile').length;
    counts.operatorAsks.deduplicated += row.operatorAsks.length;
    if (row.refusals.length > 32 || row.operatorAsks.length > 32) globalReasons.push('truncated evidence');
    row.refusals = unique(row.refusals.slice(0, 32).map(r => ({ layer: r.layer, kind: clip(r.kind), why: clip(r.why) })));
    row.operatorAsks = unique(row.operatorAsks.slice(0, 32).map(n => ({ kind: clip(n.kind), text: clip(n.text) })));
  }
  const completedAt = now(), tickId = uuid();
  const duration = millis(intervalMs) && millis(tick?.passMs) ? 3 * intervalMs + tick.passMs : null;
  if (!millis(completedAt) || !millis(duration)) globalReasons.push('malformed-outcome timing');
  if (typeof tickId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tickId)) globalReasons.push('malformed-outcome tickId');
  counts.union = rows.size;
  if (rows.size > 500 || repositories.size > 100) globalReasons.push('truncated rows');
  // Clip first, then cap/deduplicate reasons; truncation itself is tick evidence for every repo.
  const repoReasons = new Map([...repositories].map(([repo, reasons]) => [repo, unique(reasons.map(clip))]));
  const capReasons = reasons => {
    const truncated = reasons.includes('truncated reasons');
    const sorted = [...new Set(reasons.filter(reason => reason !== 'truncated reasons'))].sort();
    return truncated || sorted.length > 32 ? [...sorted.slice(0, 31), 'truncated reasons'] : sorted;
  };
  if (unique([...globalReasons, ...[...repoReasons.values()].flat()]).length > 32) globalReasons.push('truncated reasons');
  let shared = capReasons(globalReasons.map(clip));
  // clip() can add a truncation reason while mapping the last entry.
  shared = capReasons([...shared, ...globalReasons.filter(r => r.startsWith('truncated'))]);
  const renderRepos = () => [...repoReasons].map(([repo, reasons]) => {
    const errors = capReasons([...reasons, ...shared]);
    return { repo, ok: errors.length === 0, ...(errors.length ? { error: [...errors.join('; ')].slice(0, 500).join('') } : {}) };
  }).sort(compare).slice(0, 100);
  const record = { version: 1, tickId: typeof tickId === 'string' ? tickId.slice(0, 500) : '',
    completedAt: millis(completedAt) ? completedAt : 0, staleAfterMs: millis(duration) ? duration : 0,
    complete: false, reasons: capReasons([...shared, ...[...repoReasons.values()].flat()]), repos: renderRepos(), prs: [...rows.values()].sort(compare).slice(0, 500) };
  const bytes = () => Buffer.byteLength(`${JSON.stringify(record, null, 2)}\n`, 'utf8');
  if (bytes() > MAX_BYTES) {
    shared = capReasons([...shared, 'truncated bytes']); record.reasons = capReasons([...record.reasons, 'truncated bytes']); record.repos = renderRepos();
    // At most 500 PR rows and 100 repos can be removed; PR evidence goes first.
    for (let remaining = 600; bytes() > MAX_BYTES && remaining > 0; remaining -= 1) {
      if (record.prs.length) record.prs.pop(); else record.repos.pop();
    }
  }
  record.complete = record.reasons.length === 0 && record.repos.length > 0 && record.repos.every(repo => repo.ok);
  for (const row of record.prs) {
    counts.qualifyingLaunches.retained += Number(row.dispatched);
    counts.dispatchRefusals.retained += row.refusals.filter(r => r.layer === 'dispatch').length;
    counts.reconcileRefusals.retained += row.refusals.filter(r => r.layer === 'reconcile').length;
    counts.operatorAsks.retained += row.operatorAsks.length;
  }
  counts.repoFailures.deduplicated = [...repoReasons.values()].filter(reasons => reasons.length || shared.length).length;
  counts.repoFailures.retained = record.repos.filter(repo => !repo.ok).length;
  counts.repoFailures.raw = Math.max(counts.repoFailures.raw, counts.repoFailures.deduplicated);
  counts.retainedPrs = record.prs.length;
  return { record, counts };
}
