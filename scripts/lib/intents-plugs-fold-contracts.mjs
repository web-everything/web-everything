// Ordered equality is intentional: the fold preserves source entry and field order.
// The caller must supply an independently pinned source to prove source equality.
export function researchMatchesSource(actual, source) {
  const valid = (entries) => Array.isArray(entries) && entries.length > 0 && entries.every((entry) =>
    entry !== null && typeof entry === 'object' && !Array.isArray(entry) &&
    typeof entry.system === 'string' && entry.system.trim().length > 0 &&
    Array.isArray(entry.components) && entry.components.length > 0 &&
    entry.components.every((component) => typeof component === 'string' && component.trim().length > 0) &&
    typeof entry.keyInsight === 'string' && entry.keyInsight.trim().length > 0 &&
    typeof entry.reference === 'string' && /^https:\/\/[^\s]+$/.test(entry.reference));
  return valid(actual) && valid(source) && JSON.stringify(actual) === JSON.stringify(source);
}

export function onlyFieldsChanged(actual, original, allowed) {
  const omit = (record) => Object.fromEntries(Object.entries(record).filter(([key]) => !allowed.includes(key)));
  return JSON.stringify(omit(actual)) === JSON.stringify(omit(original));
}
