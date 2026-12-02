/** Producer-only learning labels; never evidence for holds, retries or fixer selection. */
const UNPRODUCTIVE_OUTCOMES = new Set(['no-change', 'no-change-unproven', 'failed']);
const REASON_TABLE = [
  [/^no-finding:|^no-ci-failure:/, 'missing-context'],
  [/^repeated finding: |^refusing to stage /, 'wrong-scope'],
  [/^lease-lost:|conflict not resolvable by editing files|^cannot bound conflict markers|^too many conflicted files/, 'tooling-gap'],
];

/** Pure: classify persisted outcome, reason and infra values, with the first reason match winning. */
export function learningCauseFor(row) {
  if (!row || typeof row !== 'object') return 'unknown';
  const { outcome, reason, infra } = row;
  if (!UNPRODUCTIVE_OUTCOMES.has(outcome) || typeof reason !== 'string') return 'unknown';
  for (const [pattern, cause] of REASON_TABLE) {
    if (pattern.test(reason)) return cause;
  }
  return infra === true ? 'tooling-gap' : 'unknown';
}
