export const MQ_REQUEUE_CAP = 2;
const hex = value => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
const conclusions = ['success', 'skipped', 'neutral', 'failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required', 'stale'];

export function evaluateTimedOutHistory({ timeline, head } = {}) {
  const entries = [];
  let adds = 0, first = false, newest;
  const result = (ok, detail) => ({ ok, detail, entries, adds, cap: adds + 1 });
  if (!hex(head) || timeline?.error || !Array.isArray(timeline?.nodes) || timeline.hasPreviousPage !== false
    || !timeline.nodes.every(n => n && typeof n === 'object' && ['RemovedFromMergeQueueEvent', 'AddedToMergeQueueEvent', 'HeadRefForcePushedEvent'].includes(n.__typename))) {
    return result(false, 'timeline unreadable, truncated or has an unknown node; operator must inspect history');
  }
  for (const node of timeline.nodes) {
    if (node.__typename === 'HeadRefForcePushedEvent') continue;
    newest = node.__typename;
    if (newest === 'AddedToMergeQueueEvent') { if (first) adds++; continue; }
    const reason = String(node.reason ?? '').trim().toLowerCase();
    const parent = node.beforeCommit?.parents?.nodes?.[1]?.oid;
    const bound = hex(parent) ? parent.toLowerCase() : null;
    if (!bound && reason !== 'manual') return result(false, `unbound removal ${JSON.stringify(reason.slice(0, 40))}; operator must inspect history`);
    if (bound !== head.toLowerCase()) continue;
    if (!['checks_timed_out', 'manual', 'merged', 'merge_conflict'].includes(reason)) {
      return result(false, `same-head removal reason ${JSON.stringify(reason.slice(0, 40))}; operator must inspect history`);
    }
    if (reason === 'checks_timed_out') {
      first = true;
      if (!hex(node.beforeCommit?.oid)) return result(false, 'entry commit unreadable; operator must inspect history');
      entries.push(node.beforeCommit.oid.toLowerCase());
    }
  }
  if (!first) return result(false, `no checks_timed_out removal bound to ${head.slice(0, 12)}`);
  if (adds >= MQ_REQUEUE_CAP) return result(false, `cap reached: ${adds}/2 re-queues on this head; operator must inspect history`);
  if (newest !== 'RemovedFromMergeQueueEvent') return result(false, 'an add is newer than the last removal');
  if (entries.length > MQ_REQUEUE_CAP) return result(false, 'more than 2 timeout entries; operator must inspect history');
  return result(true, `${entries.length} same-head checks_timed_out removals, ${adds} later adds`);
}

function runEvidence(entries, runs) {
  let ok = entries.length > 0;
  const details = entries.map(entry => {
    const evidence = runs?.[entry];
    if (evidence?.state !== 'read' || !Array.isArray(evidence.rows)) { ok = false; return `${entry.slice(0, 12)} runs unreadable`; }
    const counts = {};
    for (const row of evidence.rows) {
      const key = conclusions.includes(row?.conclusion) ? row.conclusion : 'other';
      counts[key] = (counts[key] ?? 0) + 1;
      if (row?.status !== 'completed' || !['success', 'skipped', 'neutral'].includes(row?.conclusion)) ok = false;
    }
    return `${entry.slice(0, 12)}: ${evidence.rows.length} runs${Object.keys(counts).length ? ` (${Object.entries(counts).map(([k, n]) => `${k}: ${n}`).join(', ')})` : ''}`;
  });
  return { ok, detail: details.join('; ') || 'no validated entries' };
}

export { runEvidence as evaluateTimedOutRunEvidence };
