/** Code-owned same-head handoff. Never classify rendered reasons or check names. */
export const MQ_HANDOFF_HOLD_CODES = Object.freeze([
  null, 'cancelled-retries-spent', 'removals-over-cap', 'infra-retries-spent',
  'exact-test-unproven', 'requeued-without-evidence', 'first-failure',
]);

export function classifyMqHandoff({ hold, cause, code = null, logCode = null } = {}) {
  const owner = hold !== true ? 'drain' : cause !== 'head-failed' ? 'none'
    : ['cancelled-retries-spent', 'removals-over-cap', 'infra-retries-spent'].includes(code) ? 'operator'
      : code === 'first-failure' && ['job-cap', 'derived-only'].includes(logCode) ? 'operator' : 'none';
  return { owner, code, logCode };
}
