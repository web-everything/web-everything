/** Route slots
 * Classify real evidence, require complete labels and build the body before claiming route;
 * only an explicitly refused route and this call's complete snapshot without mq-failure-recovery
 * permit route-real, and publication requires an explicitly granted claim.
 * The ledger requires the same repo/PR/full-head route key inside route-real's transaction,
 * so route-real cannot exist alone; a decline-time main refresh claims route only.
 * Each key is permanent and consumed even on publication failure: at most two comments per head.
 * The consumer uses the newest valid, non-stale route; dispatch across passes retains its round cap.
 * Refused route with the label, or refused route-real, skips with Already routed this head;
 * thrown or ambiguous claims skip with Ledger unreadable; every skip retains the safety hold.
 */
import { classifyMqFailureEvidence } from './mq-failure-evidence.mjs';
import { buildMqFailureRoute } from './mq-failure-route.mjs';

export async function drainMqFailureRecovery({ removal, hold, ledger, io, dryRun = false }) {
  const skip = note => ({ action: 'skip', note });
  if (dryRun || hold?.reason !== 'mq-same-head-failed' || hold.historyComplete !== true
    || hold.mergeState !== 'CLEAN' || hold.retriesExhausted !== false) return skip('Safety hold retained; operator inspection required');
  let evidence, labels;
  try {
    evidence = await io.collectEvidence({ removal });
    labels = await io.readLabels({ repo: removal.repo, pr: removal.pr });
  } catch { return skip('Unreadable evidence or labels; operator inspection required'); }
  // Proven real failures may have incomplete paths: publish those unchanged for a normal fix,
  // while intake continues to require complete paths before authorizing a mechanical refresh.
  if (classifyMqFailureEvidence(evidence) !== 'real' || labels?.complete !== true || !Array.isArray(labels.labels))
    return skip('Unproven or non-defect evidence; hold retained for operator inspection');
  let body;
  try { body = buildMqFailureRoute({ ...removal, ...evidence }); }
  catch { return skip('Invalid or oversized evidence; operator inspection required'); }
  try {
    const route = await ledger.claim({ ...removal, kind: 'route' });
    if (typeof route?.claimed !== 'boolean') return skip('Ledger unreadable; operator inspection required');
    if (!route.claimed) {
      if (labels.labels.includes('mq-failure-recovery')) return skip('Already routed this head');
      const real = await ledger.claim({ ...removal, kind: 'route-real' });
      if (typeof real?.claimed !== 'boolean') return skip('Ledger unreadable; operator inspection required');
      if (!real.claimed) return skip('Already routed this head');
    }
  } catch { return skip('Ledger unreadable; operator inspection required'); }
  try {
    await io.postComment({ repo: removal.repo, pr: removal.pr, body });
    if (!labels.labels.includes('mq-failure-recovery')) await io.addLabel({ repo: removal.repo, pr: removal.pr, label: 'mq-failure-recovery' });
    return { action: 'routed' };
  } catch { return skip('Route publication incomplete; attempt consumed, operator inspection required'); }
}
