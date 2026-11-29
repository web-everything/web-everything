import { classifyMqFailureEvidence } from './mq-failure-evidence.mjs';
import { buildMqFailureRoute } from './mq-failure-route.mjs';

const oid = v => typeof v === 'string' && /^[a-f0-9]{40}(?![\s\S])/.test(v);

/** Validate the whole bounded history; select by timeline order, never wall-clock timestamps. */
export function selectMqFailureRemoval({ repo, pr, head, timeline }) {
  if (!oid(head) || timeline?.error || timeline?.hasPreviousPage !== false
    || !Array.isArray(timeline.nodes) || timeline.nodes.length > 100) return null;
  let latest = null, retries = 0;
  for (const event of timeline.nodes) {
    if (event?.__typename === 'AddedToMergeQueueEvent') { if (latest) retries++; continue; }
    if (event?.__typename === 'HeadRefForcePushedEvent') continue;
    if (event?.__typename !== 'RemovedFromMergeQueueEvent' || typeof event.reason !== 'string') return null;
    const reason = event.reason.trim().toLowerCase();
    if (['manual', 'merged', 'merge_conflict'].includes(reason)) continue;
    if (!['failed_checks', 'ci_failure', 'branch_protection_failure', 'invalid_merge_commit'].includes(reason)) return null;
    if (typeof event.createdAt !== 'string' || !Number.isFinite(Date.parse(event.createdAt))) return null;
    const parents = event.beforeCommit?.parents?.nodes;
    if (!oid(event.beforeCommit?.oid) || !Array.isArray(parents) || parents.length !== 2
      || !parents.every(p => oid(p?.oid))) return null;
    if (parents[1].oid === head) {
      if (reason !== 'failed_checks') return null;
      latest = { repo, pr, head, mergeGroupHead: event.beforeCommit.oid };
    }
  }
  return latest ? { ...latest, historyComplete: true, retriesExhausted: retries >= 2 } : null;
}

export async function drainMqFailureRecovery({ removal, hold, ledger, io, dryRun = false }) {
  const skip = note => ({ action: 'skip', note });
  if (dryRun || hold?.reason !== 'mq-same-head-failed' || hold.historyComplete !== true
    || !['CLEAN', 'UNSTABLE'].includes(hold.mergeState) || typeof hold.retriesExhausted !== 'boolean') return skip('Safety hold retained; operator inspection required');
  let evidence, labels;
  try {
    evidence = await io.collectEvidence({ removal });
    labels = await io.readLabels({ repo: removal.repo, pr: removal.pr });
  } catch { return skip('Unreadable evidence or labels; operator inspection required'); }
  // Proven real failures may have incomplete paths: publish those unchanged for a normal fix,
  // while intake continues to require complete paths before authorizing a mechanical refresh.
  if (classifyMqFailureEvidence(evidence) !== 'real' || labels?.complete !== true || !Array.isArray(labels.labels) || labels.labels.length >= 100 || !labels.labels.every(label => typeof label === 'string' && label))
    return skip('Unproven or non-defect evidence; hold retained for operator inspection');
  let body;
  try { body = buildMqFailureRoute({ ...removal, ...evidence }); }
  catch { return skip('Invalid or oversized evidence; operator inspection required'); }
  try {
    if ((await ledger.claim({ ...removal, kind: 'route' }))?.claimed !== true) return skip('Already routed this head; attempt consumed, operator inspection required');
  } catch { return skip('Ledger unreadable; operator inspection required'); }
  try {
    const comment = await io.postComment({ repo: removal.repo, pr: removal.pr, body });
    if (!comment || typeof comment !== 'object' || Array.isArray(comment)
      || !(comment.ok === true || (Number.isSafeInteger(comment.id) && comment.id > 0)))
      throw new Error('Comment publication unconfirmed');
    if (Object.hasOwn(comment, 'labelMissing') && typeof comment.labelMissing !== 'boolean')
      throw new Error('Publication label evidence unreadable');
    if (!labels.labels.includes('mq-failure-recovery') || comment.labelMissing === true) {
      const label = await io.addLabel({ repo: removal.repo, pr: removal.pr, label: 'mq-failure-recovery' });
      if (!label || typeof label !== 'object' || Array.isArray(label) || label.ok !== true)
        throw new Error('Label publication unconfirmed');
    }
    return { action: 'routed' };
  } catch (error) { return { ...skip('Route publication incomplete; attempt consumed, operator inspection required'),
    status: error?.code === 'MQ_ROUTE_DEADLINE' ? 'timeout' : 'partial' }; }
}
