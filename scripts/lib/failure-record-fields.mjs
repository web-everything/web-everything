/**
 * Failure-record serialization contract:
 * designs/failure-record-pr-findings-deep-prep-2026-12-01.md#spec (handoff).
 * Cost fields: designs/failure-record-time-fields-deep-prep-2026-12-03.md#spec (handoff), pinned by FRC-V1.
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

const COST_DIMENSIONS = ['tokensFresh', 'tokensCacheRead', 'calls', 'elapsedMs', 'waitMs'];
const COST_BREAKDOWN = ['waitQueueMs', 'waitLockMs', 'tokensOutput', 'tokensCacheWrite'];
const COST_INPUTS = [...COST_DIMENSIONS.slice(0, 4), ...COST_BREAKDOWN];
const WAIT_DERIVATION = { field: 'waitMs', commit: null, path: 'scripts/lib/failure-record-fields.mjs', rule: 'waitQueueMs+waitLockMs' };
const nonNegativeSafeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const plainObject = (value) => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const exactKeys = (value, keys) => plainObject(value) && Reflect.ownKeys(value).length === keys.length
  && keys.every((key) => Object.hasOwn(value, key));
const costDimension = (value) => ({ value, basis: value === null ? 'unknown' : 'measured' });

/** Clock failures, backwards time and unsafe rounded durations remain unknown. */
export function measuredMs(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const d = end - start;
  if (!Number.isFinite(d) || d < 0) return null;
  const r = Math.round(d) + 0;
  return Number.isSafeInteger(r) ? r : null;
}

export function sumKnown(a, b) {
  if (!nonNegativeSafeInteger(a) || !nonNegativeSafeInteger(b)) return null;
  const sum = a + b;
  return Number.isSafeInteger(sum) ? sum : null;
}

/** Pure construction; invalid caller parts are programming errors, never invented measurements. */
export function costFields(parts = {}) {
  if (!plainObject(parts)) throw new Error('invalid-cost: parts');
  for (const key of Reflect.ownKeys(parts)) {
    if (!COST_INPUTS.includes(key)
      || !(parts[key] === undefined || parts[key] === null || nonNegativeSafeInteger(parts[key]))) {
      throw new Error(`invalid-cost: ${String(key)}`);
    }
  }
  const block = Object.fromEntries(COST_DIMENSIONS.slice(0, 4).map((key) => [key, costDimension(parts[key] ?? null)]));
  const breakdown = Object.fromEntries(COST_BREAKDOWN.map((key) => [key, parts[key] ?? null]));
  const wait = sumKnown(breakdown.waitQueueMs, breakdown.waitLockMs);
  return { ...block, waitMs: { value: wait, basis: wait === null ? 'unknown' : 'derived' }, breakdown,
    ...(wait === null ? {} : { derivedFrom: [{ ...WAIT_DERIVATION }] }),
  };
}

/** Validate each dimension's value and basis, including the named, safe wait derivation. */
export function validCost(record) {
  if (!plainObject(record) || Object.hasOwn(record, 'lockMs')) return result(false, 'invalid-cost: record');
  for (const key of COST_DIMENSIONS) {
    if (!Object.hasOwn(record, key) || !exactKeys(record[key], ['value', 'basis'])) return result(false, `invalid-cost: ${key}`);
    const { value, basis } = record[key];
    if (!(basis === 'unknown' ? value === null
      : basis === 'measured' ? nonNegativeSafeInteger(value)
        : basis === 'derived' && key === 'waitMs' && nonNegativeSafeInteger(value))) {
      return result(false, `invalid-cost: ${key}`);
    }
  }
  if (!Object.hasOwn(record, 'breakdown') || !exactKeys(record.breakdown, COST_BREAKDOWN)) return result(false, 'invalid-cost: breakdown');
  for (const key of COST_BREAKDOWN) {
    if (!(record.breakdown[key] === null || nonNegativeSafeInteger(record.breakdown[key]))) return result(false, `invalid-cost: ${key}`);
  }
  const wait = sumKnown(record.breakdown.waitQueueMs, record.breakdown.waitLockMs);
  if (wait === null) return result(record.waitMs.basis === 'unknown' && record.waitMs.value === null, 'invalid-cost: waitMs');
  if (record.waitMs.basis !== 'derived' || record.waitMs.value !== wait) return result(false, 'invalid-cost: waitMs');
  return result(Array.isArray(record.derivedFrom) && record.derivedFrom.some((entry) => plainObject(entry)
    && Object.entries(WAIT_DERIVATION).every(([key, value]) => Object.hasOwn(entry, key) && entry[key] === value)),
  'invalid-cost: derivedFrom');
}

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
