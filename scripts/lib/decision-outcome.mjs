/** Closed, observation-only evidence shared by fix, CI-heal and notes producers. */
const owns = (row, key) => row != null && Object.hasOwn(row, key);
const object = row => row !== null && typeof row === 'object' && !Array.isArray(row);
const prNumber = n => Number.isSafeInteger(n) && n > 0;
const nonblank = s => typeof s === 'string' && s.trim().length > 0;
const handle = s => nonblank(s) && !s.trim().startsWith('refused:');
const failures = new Set(['failed', 'held', 'refused', 'error']);
export const DECISION_PHASES = Object.freeze(['fix', 'ci-heal', 'notes']);

/** First matching rule wins. A claim, minted session id or rerun request never proves a launch. */
export function isConfirmedLaunch(row) {
  const no = reason => ({ confirmed: false, ...(reason ? { reason } : {}) });
  if (!prNumber(row?.pr)) return no('malformed-launch pr');
  for (const key of ['held', 'refused', 'failed', 'error', 'ok', 'claim']) {
    if (owns(row, key)) return no(`malformed-launch pr=${row.pr} ${key}`);
  }
  if (row.kind === 'ci-heal-salvage') return no();
  if (['ci-timeout-rerun', 'timeout-retry-needs-human'].includes(row.kind)) {
    return no(row.status === 'requested' ? undefined : 'malformed-launch status');
  }
  if (['status', 'outcome'].some(key => owns(row, key) && failures.has(row[key]))) return no('failed-launch');
  if (['status', 'outcome'].some(key => owns(row, key))) return no('malformed-launch');
  if (owns(row, 'launched')) return no(row.launched === 'unverified' ? undefined : 'malformed-launch');
  return { confirmed: (handle(row.agentId) && row.agentId.trim() !== String(row.sessionId ?? '').trim())
    || (row.resumed === true && handle(row.sessionId)) };
}

export function decisionOutcome({ phase, complete, reasons = [], dispatched = [], refusals = [], reconcileRefusals = [], notes = [] } = {}) {
  const why = [], launches = [], normalizedRefusals = [], normalizedNotes = [];
  if (!DECISION_PHASES.includes(phase)) why.push('malformed-outcome phase');
  if (typeof complete !== 'boolean') why.push('malformed-outcome complete');
  if (!Array.isArray(reasons) || reasons.some(r => !nonblank(r))) why.push('malformed-outcome reasons');
  else why.push(...reasons);
  const rows = (value, name) => {
    if (!Array.isArray(value)) { why.push(`malformed-outcome ${name}`); return []; }
    return value;
  };
  for (const row of rows(dispatched, 'dispatched')) {
    const launch = isConfirmedLaunch(row);
    if (launch.reason) why.push(launch.reason);
    if (launch.confirmed) launches.push(row.pr);
  }
  for (const [list, layer] of [[refusals, 'dispatch'], [reconcileRefusals, 'reconcile']]) {
    for (const [i, row] of rows(list, `${layer}Refusals`).entries()) {
      const pr = row?.pr ?? row?.prNumber;
      if (!object(row) || (row.pr != null && row.prNumber != null && row.pr !== row.prNumber)
        || (pr != null && !prNumber(pr)) || !nonblank(row.kind) || (owns(row, 'why') && typeof row.why !== 'string')) {
        why.push(`malformed-refusal ${i}`); continue;
      }
      if (pr == null) why.push(`repo-refusal ${row.kind}`);
      normalizedRefusals.push({ pr: pr ?? null, layer, kind: row.kind, why: owns(row, 'why') ? row.why : '(no reason recorded)' });
    }
  }
  for (const [i, row] of rows(notes, 'notes').entries()) {
    if (!object(row) || !prNumber(row.prNumber) || !nonblank(row.kind)) { why.push(`malformed-note ${i}`); continue; }
    let text = owns(row, 'text') ? row.text : '(no text recorded)';
    if (typeof text !== 'string') { why.push(`malformed-note ${i} text`); text = '(malformed text)'; }
    normalizedNotes.push({ pr: row.prNumber, kind: row.kind, text });
  }
  if (complete === false && !why.length) why.push(`unverified ${phase}`);
  return { v: 1, phase, complete: complete === true && why.length === 0, reasons: [...new Set(why)],
    launches, refusals: normalizedRefusals, notes: normalizedNotes };
}

/** The snapshot accepts only a closed v1 envelope; payload is never rediscovered here. */
export function validDecisionOutcome(row) {
  const keys = ['v', 'phase', 'complete', 'reasons', 'launches', 'refusals', 'notes'];
  return object(row) && Object.keys(row).length === keys.length && keys.every(key => owns(row, key))
    && row.v === 1 && DECISION_PHASES.includes(row.phase) && typeof row.complete === 'boolean'
    && Array.isArray(row.reasons) && row.reasons.every(nonblank) && row.complete === (row.reasons.length === 0)
    && Array.isArray(row.launches) && row.launches.every(prNumber)
    && Array.isArray(row.refusals) && row.refusals.every(r => object(r) && Object.keys(r).length === 4
      && (r.pr === null || prNumber(r.pr)) && ['dispatch', 'reconcile'].includes(r.layer) && nonblank(r.kind) && typeof r.why === 'string')
    && Array.isArray(row.notes) && row.notes.every(n => object(n) && Object.keys(n).length === 3
      && prNumber(n.pr) && nonblank(n.kind) && typeof n.text === 'string');
}
