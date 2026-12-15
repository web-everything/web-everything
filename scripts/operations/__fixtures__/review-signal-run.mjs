/** Engine-generated review states for readers of persisted run records. No external IO. */
import { startRun, advance } from '../engine.mjs';
import { createRegistry, op } from '../registry.mjs';
import { compute, judge, effect, confirm } from '../step-kinds.mjs';

// Keep fixture declarations small, but let the real engine own every state field.
export function reviewSignalRun({ id, repo, pr, head, stage = 'judge' }) {
  const request = () => ({ mandate: 'Review the fixture', input: 'Fixture diff', shape: { type: 'object' } });
  const steps = {
    judge: judge({ request }),
    judgeAdvisory: judge({ request }),
    judgeSecurity: judge({ request }),
    mandatoryReferrals: effect({ effects: () => [{ type: 'review.mandatory-referrals', payload: {} }] }),
    confirm: confirm({ asks: 'guard owed', of: 'operator' }),
    running: compute({ fn: () => null }),
    finished: compute({ fn: () => ({ verdict: 'prevention-outstanding' }) }),
  };
  const registry = createRegistry();
  registry.register(op('review-pr', {
    input: { repo: 'string', pr: 'number' },
    ...(stage === 'finished' ? { verdictFrom: 'finished' } : {}),
    read: compute({ fn: () => ({ headRefOid: head }) }),
    [stage]: steps[stage],
  }));
  const started = startRun({ op: 'review-pr', id, input: { repo, pr }, registry });
  const read = advance(started, { registry });
  return stage === 'running' ? read : advance(read, { registry });
}
