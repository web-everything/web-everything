/** PRE-ENQUEUE-CONDITION-GATE-1: host-local, per-PR orchestrator attestations. */
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { join } from 'node:path';
import { repoIdentity } from './card-group.mjs';
import { resolveCoordinationRoot } from '../operations/coordination-root.mjs';

export const MAX_ENQUEUE_CONDITION_BYTES = 64 * 1024;
export const ENQUEUE_CONDITIONS_DIR_ENV = 'WE_ENQUEUE_CONDITIONS_DIR';
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const sha = v => typeof v === 'string' && /^[0-9a-f]{40}(?![\s\S])/i.test(v);
const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 500 && !/[\u0000-\u001f]/.test(v);
const date = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
const exactly = (v, keys) => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));

export function resolveEnqueueConditionsDir(env = process.env) {
  const override = String(env?.[ENQUEUE_CONDITIONS_DIR_ENV] ?? '').trim();
  if (override) return override;
  // Only an affirmative test flag suppresses host-local conditions; false/unknown values keep the gate active.
  if ([env?.VITEST, env?.WE_UNDER_TEST].some(value => value === '1' || value === 'true')) return null;
  return join(resolveCoordinationRoot({ env }), 'enqueue-conditions');
}
export function enqueueConditionsPath(dir, repo, pr) {
  const identity = repoIdentity(repo);
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+(?![\s\S])/.test(identity) || !Number.isSafeInteger(pr) || pr <= 0)
    throw new Error('invalid enqueue condition target');
  return join(dir, `${identity.replace('/', '--')}--${pr}.json`);
}
/** Shared schema validation; one invalid entry refuses the entire transaction/read. */
export function validateEnqueueConditions(store, repo, pr) {
  if (!object(store) || store.version !== 1 || store.repo !== repoIdentity(repo) || store.pr !== pr
    || !Number.isSafeInteger(store.pr) || store.pr <= 0 || !Array.isArray(store.conditions)) return 'invalid condition store';
  const ids = new Set();
  for (const c of store.conditions) {
    if (!object(c) || typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,63}(?![\s\S])/.test(c.id)
      || ids.has(c.id) || !text(c.text) || !date(c.setAt) || !object(c.satisfied)) return 'invalid condition entry';
    ids.add(c.id);
    for (const [head, value] of Object.entries(c.satisfied)) {
      if (!sha(head) || head !== head.toLowerCase() || !exactly(value, ['note', 'at']) || !text(value.note) || !date(value.at))
        return 'invalid condition satisfaction';
    }
    if (Object.hasOwn(c, 'cleared') && (!exactly(c.cleared, ['reason', 'at']) || !text(c.cleared.reason) || !date(c.cleared.at)))
      return 'invalid condition clearance';
  }
  return null;
}
export function readEnqueueConditions(dir, repo, pr) {
  if (dir === null) return { conditions: [] };
  let fd, result;
  try {
    fd = openSync(enqueueConditionsPath(dir, repo, pr), constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error('EISDIR or non-regular condition file');
    if (stat.size > MAX_ENQUEUE_CONDITION_BYTES) throw new Error('condition file exceeds 64 KiB; operator must repair or remove it');
    // Bound allocation and reads even if a concurrent writer grows the file after stat.
    const bytes = Buffer.alloc(MAX_ENQUEUE_CONDITION_BYTES + 1);
    let length = 0, n;
    do { n = readSync(fd, bytes, length, bytes.length - length, null); length += n; } while (n && length < bytes.length);
    if (length > MAX_ENQUEUE_CONDITION_BYTES) throw new Error('condition file exceeds 64 KiB; operator must repair or remove it');
    const store = JSON.parse(bytes.subarray(0, length).toString('utf8'));
    const invalid = validateEnqueueConditions(store, repo, pr);
    if (invalid) throw new Error(invalid);
    result = store;
  } catch (error) {
    result = error.code === 'ENOENT' ? { conditions: [] } : { unreadable: String(error.code || error.message).replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) };
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch (error) { result = { unreadable: `close failed: ${error.code || 'IO error'}` }; }
    }
  }
  return result;
}
export function enqueueConditionHold({ store, head }) {
  if (store.unreadable) return `enqueue conditions unreadable for this PR (${store.unreadable}); fail closed`;
  if (!sha(head)) return 'enqueue condition check: head unreadable';
  const unmet = store.conditions.find(c => !c.cleared && !Object.hasOwn(c.satisfied, head.toLowerCase()));
  return unmet ? `enqueue condition ${unmet.id} unmet at ${head.slice(0, 8)}: ${unmet.text.slice(0, 160)}` : null;
}
