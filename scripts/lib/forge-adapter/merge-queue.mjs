/** forge.merge-queue: injected planning port; committed values own the baseline and pinned parameters. */
import { createHash } from 'node:crypto';

export const GROUPING_KEYS = ['min_entries_to_merge', 'min_entries_to_merge_wait_minutes'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const refuse = reason => { throw Error(`person action: ${reason}; operator must inspect before retrying`); };
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (object(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export const rulesetHash = value => createHash('sha256').update(canonicalJson(value)).digest('hex');
const exact = (value, keys) => object(value) && canonicalJson(Object.keys(value).sort()) === canonicalJson([...keys].sort());
export function validateTarget(target) {
  if (!['owner', 'repo'].every(k => typeof target?.[k] === 'string' && /^[A-Za-z0-9_.-]+(?![\s\S])/.test(target[k]))
    || typeof target?.rulesetId !== 'string' || !/^[0-9]+(?![\s\S])/.test(target.rulesetId)) refuse('invalid ruleset target');
}
export function mergeQueue(body) {
  if (!object(body) || typeof body.name !== 'string' || !body.name || body.target !== 'branch'
    || !['active', 'evaluate', 'disabled'].includes(body.enforcement) || !object(body.conditions)
    || !Array.isArray(body.bypass_actors) || !Array.isArray(body.rules)
    || !body.rules.every(r => object(r) && typeof r.type === 'string')) refuse('unknown ruleset shape');
  const rules = body.rules.filter(r => r.type === 'merge_queue');
  if (rules.length !== 1) refuse(rules.length ? 'duplicate merge_queue rule' : 'absent merge_queue rule');
  if (!object(rules[0].parameters)) refuse('unknown merge_queue parameters');
  return rules[0].parameters;
}
function bounds(values, max) {
  const [min, wait] = GROUPING_KEYS.map(k => values[k]);
  if (![min, wait].every(Number.isSafeInteger) || min < 1 || min > Math.min(3, max) || wait < 0 || wait > 10) refuse('grouping bounds');
}
export function validateDeclarations(committed, profiles, profile) {
  validateTarget(profiles);
  if (!exact(profiles, ['owner', 'repo', 'rulesetId', 'profiles', 'active']) || !['baseline', 'trial'].includes(profiles.active)
    || !['baseline', 'trial'].includes(profile) || !exact(profiles.profiles, ['trial'])
    || !exact(profiles.profiles.trial, GROUPING_KEYS)) refuse('invalid profile schema');
  const q = mergeQueue(committed);
  if (q.grouping_strategy !== 'ALLGREEN') refuse('ALLGREEN required');
  if (typeof q.merge_method !== 'string' || !q.merge_method
    || !['max_entries_to_build', 'max_entries_to_merge', 'check_response_timeout_minutes'].every(k => Number.isSafeInteger(q[k]) && q[k] > 0)) refuse('missing or invalid pinned parameter');
  bounds(q, q.max_entries_to_merge); bounds(profiles.profiles.trial, q.max_entries_to_merge);
  return { pinned: q, values: profile === 'baseline' ? Object.fromEntries(GROUPING_KEYS.map(k => [k, q[k]])) : profiles.profiles.trial };
}
/** Top-level diff, excluding the two declared grouping fields when reporting rollback divergence. */
export function rulesetDiff(before, after, omitGrouping = false) {
  const strip = body => { const b = structuredClone(body); if (omitGrouping) for (const k of GROUPING_KEYS) delete mergeQueue(b)[k]; return b; };
  const a = strip(before), b = strip(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter(k => canonicalJson(a[k]) !== canonicalJson(b[k]));
}
export function createMergeQueuePort({ capability, adapter }) {
  return { async plan({ committed, profiles, profile }) {
    if (capability?.ok !== true) refuse('forge.merge-queue capability unsupported');
    const { pinned, values } = validateDeclarations(committed, profiles, profile);
    const observed = await adapter.readRuleset(profiles), q = mergeQueue(observed.writable);
    if (observed.writable.name !== committed.name) refuse('ruleset name mismatch');
    if (q.grouping_strategy !== 'ALLGREEN') refuse('ALLGREEN required');
    for (const k of Object.keys(pinned).filter(k => !GROUPING_KEYS.includes(k)))
      if (canonicalJson(q[k]) !== canonicalJson(pinned[k])) refuse(`pinned drift: ${k}`);
    if (!GROUPING_KEYS.every(k => Number.isSafeInteger(q[k]))) refuse('unknown live grouping values');
    const writable = structuredClone(observed.writable), changes = {};
    for (const k of GROUPING_KEYS) {
      if (q[k] !== values[k]) changes[k] = { from: q[k], to: values[k] };
      mergeQueue(writable)[k] = values[k];
    }
    return { writable, changes, observedHash: observed.observedHash, bodyHash: rulesetHash(writable),
      status: Object.keys(changes).length ? 'change' : 'no change' };
  } };
}
