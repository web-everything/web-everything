import { classifyMqFailureEvidence } from './mq-failure-evidence.mjs';
import { buildMqFailureRoute } from './mq-failure-route.mjs';
import { isRouteRealCutover } from './mq-failure-ledger.mjs';

// Publication ownership follows "Route slots" in mq-failure-ledger.mjs.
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
    const claim = async kind => {
      const result = await ledger.claim({ ...removal, kind });
      if (typeof result?.claimed !== 'boolean') throw new Error('Ambiguous ledger claim');
      return result.claimed;
    };
    if (!await claim('route-pub')) {
      if (labels.labels.includes('mq-failure-recovery')) return skip('Already routed this head');
      if (isRouteRealCutover(removal)) {
        let history;
        try { history = await io.readRouteComments({ repo: removal.repo, pr: removal.pr }); } catch { /* Incomplete history refuses cutover. */ }
        if (history?.complete !== true || !Array.isArray(history.bodies)
          || history.bodies.some(body => {
            if (typeof body !== 'string') return true;
            const marker = /^<!-- mq-failure-recovery:v1 (.+) -->$/m.exec(body);
            try { return marker ? JSON.parse(marker[1]).head === removal.head : false; } catch { return true; }
          }))
          return skip('Cutover refused: route comment history not clear');
      }
      if (!await claim('route-real')) return skip('Already routed this head');
    }
  } catch { return skip('Ledger unreadable; operator inspection required'); }
  try {
    await io.postComment({ repo: removal.repo, pr: removal.pr, body });
    if (!labels.labels.includes('mq-failure-recovery')) await io.addLabel({ repo: removal.repo, pr: removal.pr, label: 'mq-failure-recovery' });
    return { action: 'routed' };
  } catch { return skip('Route publication incomplete; attempt consumed, operator inspection required'); }
}
