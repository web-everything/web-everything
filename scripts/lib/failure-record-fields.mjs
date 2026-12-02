/**
 * Failure-record serialization contract:
 * designs/failure-record-pr-findings-deep-prep-2026-12-01.md#spec (handoff).
 * FRF-V1 in __tests__/failure-record-fields.test.mjs pins the shared validators.
 * Findings paths contain only A-Z, a-z, 0-9, dot, underscore, slash and hyphen.
 * CI annotation normalization below is specific to the main-repo writers.
 */
const MAX_FINDINGS = 200;
const lineTerminator = /[\n\r\u2028\u2029]/;
const positiveSafeInteger = (value) => Number.isSafeInteger(value) && value > 0;
const validCard = (value) => typeof value === 'string' && !lineTerminator.test(value)
  && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
const result = (ok, error) => ({ ok, error: ok ? null : error });

/** Strict, filesystem-free validation of the serialized PR identity. */
export function validPr(value) {
  return result(positiveSafeInteger(value)
    || (value !== null && typeof value === 'object' && !Array.isArray(value)
      && value.pr === 'none' && validCard(value.card)),
  'invalid-pr: expected a positive safe integer or none with a valid card');
}

/** Adapt caller input; absence is never inferred to mean no PR. */
export function toPrFields(pr, card) {
  const value = pr === null ? { pr: 'none', card } : pr;
  const verdict = validPr(value);
  // Only null selects the card form; a serialized object is not a caller's PR argument.
  if (!verdict.ok || (pr !== null && !positiveSafeInteger(pr))) {
    throw new Error(verdict.error ?? 'invalid-pr: caller must supply a positive safe integer or null with a card');
  }
  return pr === null ? value : { pr };
}

function validEntry(value) {
  if (typeof value !== 'string' || lineTerminator.test(value)) return false;
  if (/^unlocated#[1-9][0-9]*$/.test(value)) return true;
  const location = /^([A-Za-z0-9._\/-]+):[1-9][0-9]*$/.exec(value);
  if (!location) return false;
  const path = location[1];
  return !path.startsWith('/') && !path.startsWith('-') && !path.startsWith('..')
    && !path.split('/').includes('..');
}

/** Strict typed findings, with explicit distinction between deduplication and an actual cut. */
export function validFindings(value, metadata = {}) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return result(false, 'invalid-findings-metadata: expected total and truncated options');
  }
  const { total, truncated } = metadata;
  if (value === 'none') {
    return result(total === undefined && truncated === undefined,
      'invalid-findings-metadata: none cannot carry total or truncated');
  }
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FINDINGS
    || !Array.from(value).every(validEntry) || new Set(value).size !== value.length) {
    return result(false, 'invalid-findings: expected 1..200 distinct path:line or unlocated#k entries, or none');
  }
  if (total !== undefined && (!positiveSafeInteger(total) || total < value.length)) {
    return result(false, 'invalid-findings-total: expected a positive safe integer at least the list length');
  }
  if (truncated !== undefined && typeof truncated !== 'boolean') {
    return result(false, 'invalid-findings-truncated: expected a boolean');
  }
  if (truncated === true && !(value.length === MAX_FINDINGS && total > MAX_FINDINGS)) {
    return result(false, 'invalid-findings-truncated: a cut requires 200 entries and total above 200');
  }
  return result(true);
}

/**
 * Each distinct annotation string counts once; never persist its untrusted text or invent a location.
 * The producer reads only the first two failed jobs, so totals may undercount. When no tests could be
 * read from failed jobs, mark the evidence unknown. A cut retains its full count for operator inspection.
 */
export function normalizeFailingTests(tests, jobs) {
  const distinct = new Set(Array.isArray(tests) ? tests.filter((test) => typeof test === 'string') : []);
  if (!distinct.size) return { findings: 'none', ...(Array.isArray(jobs) && jobs.length ? { evidenceUnknown: true } : {}) };
  return {
    findings: Array.from({ length: Math.min(distinct.size, MAX_FINDINGS) }, (_, i) => `unlocated#${i + 1}`),
    findingsTotal: distinct.size,
    ...(distinct.size > MAX_FINDINGS ? { findingsTruncated: true } : {}),
  };
}
