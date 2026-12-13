/** Durable evidence for preset skips. Unknown evidence always leaves the gate running. */
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveCoordinationRoot } from '../operations/coordination-root.mjs';

export const BYPASS_RECORD_KEYS = Object.freeze(['v', 'repo', 'pr', 'headSha', 'tier', 'gate', 'ruleId', 'at']);
export const BYPASS_GATES = Object.freeze(['review', 'audit', 'redteam']);
const key = r => JSON.stringify([r.repo, r.pr, r.headSha, r.gate]);
const same = (a, b) => BYPASS_RECORD_KEYS.every(k => a[k] === b[k]);
const object = r => r !== null && typeof r === 'object' && !Array.isArray(r);
const validKey = r => typeof r.repo === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r.repo)
  && Number.isSafeInteger(r.pr) && r.pr > 0 && typeof r.headSha === 'string' && /^[0-9a-f]{40}$/.test(r.headSha)
  && BYPASS_GATES.includes(r.gate);
const validPolicy = r => ['LOW', 'MEDIUM'].includes(r.tier)
  && typeof r.ruleId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(r.ruleId);
const validRecord = r => object(r) && Object.keys(r).join(',') === BYPASS_RECORD_KEYS.join(',')
  && r.v === 1 && validKey(r) && validPolicy(r) && typeof r.at === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.at) && new Date(r.at).toISOString() === r.at;

const defaults = {
  readText(path) {
    if (!fs.lstatSync(path).isFile()) throw new Error('regular-file');
    const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new Error('regular-file');
      return fs.readFileSync(fd, 'utf8');
    } finally { fs.closeSync(fd); }
  },
  appendLine(path, line) {
    const fd = fs.openSync(path, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW, 0o600);
    try {
      const buffer = Buffer.from(line, 'utf8');
      if (fs.writeSync(fd, buffer) !== buffer.length) throw new Error('short-write');
    } finally { fs.closeSync(fd); }
  },
  fsyncFile(path) {
    const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new Error('regular-file');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
  },
  fsyncDir(dir) {
    const fd = fs.openSync(dir, fs.constants.O_RDONLY);
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  },
};

function context({ path, env = process.env, io = {} } = {}) {
  if (path === undefined && (env?.VITEST !== undefined || env?.WE_UNDER_TEST !== undefined)) throw new Error('hermetic');
  if (path === undefined) path = join(resolveCoordinationRoot({ env }), 'preset-bypass-ledger.jsonl');
  if (typeof path !== 'string' || !path.length) throw new Error('path');
  const hooks = {};
  for (const name of Object.keys(defaults)) {
    hooks[name] = io[name] === undefined ? defaults[name] : io[name];
    if (typeof hooks[name] !== 'function') throw new Error('io');
  }
  return { path, io: hooks };
}

function read(ctx) {
  let text;
  try { text = ctx.io.readText(ctx.path); }
  catch (error) { return error?.code === 'ENOENT' ? { state: 'absent' } : { state: 'unreadable', error: 'read' }; }
  try {
    if (typeof text !== 'string' || text.includes('\r') || (text.length && !text.endsWith('\n'))) throw new Error('grammar');
    const records = new Map();
    for (const line of text === '' ? [] : text.slice(0, -1).split('\n')) {
      if (!line || Buffer.byteLength(line + '\n', 'utf8') > 512) throw new Error('line');
      const record = JSON.parse(line);
      // Canonical serialization also rejects duplicate JSON keys and ambiguous encodings.
      if (!validRecord(record) || JSON.stringify(record) !== line) throw new Error('schema');
      if (!records.has(key(record))) records.set(key(record), Object.freeze(record));
    }
    return { state: 'live', records: Object.freeze([...records.values()]) };
  } catch { return { state: 'unreadable', error: 'format' }; }
}
const find = (ledger, request) => ledger.state === 'live' ? ledger.records.find(r => key(r) === key(request)) : undefined;
function sync(ctx) {
  ctx.io.fsyncFile(ctx.path);
  ctx.io.fsyncDir(dirname(ctx.path));
}

/** Inventory only: this read never satisfies a gate. */
export function readBypassLedger(options) {
  try { return read(context(options)); }
  catch { return { state: 'unreadable', error: 'options' }; }
}

/** The only gate-satisfaction reader: sync, then re-read identical first-line evidence. */
export function bypassFor(input, options) {
  try {
    if (!object(input)) return { state: 'unknown' };
    const { repo, pr, headSha, gate } = input;
    const request = { repo, pr, headSha, gate };
    if (!validKey(request)) return { state: 'unknown' };
    const ctx = context(options), before = read(ctx);
    if (before.state === 'unreadable') return { state: 'unknown' };
    const record = find(before, request);
    if (!record) return { state: 'none' };
    sync(ctx);
    const after = find(read(ctx), request);
    return after && same(record, after) ? { state: 'recorded', record: after } : { state: 'unknown' };
  } catch { return { state: 'unknown' }; }
}

/** Append at most once, make durable on every allowing path, then verify the live first record. */
export function authorizeSkip(input, options = {}) {
  let reason = 'input';
  try {
    if (!object(input)) return { skip: false, reason };
    const { repo, pr, headSha, tier, gate, ruleId } = input;
    const { now = Date.now() } = options;
    const request = { v: 1, repo, pr, headSha, tier, gate, ruleId };
    if (!validKey(request) || !validPolicy(request) || !Number.isSafeInteger(now) || now < 1 || now > 253402300799999)
      return { skip: false, reason };
    request.at = new Date(now).toISOString();
    const line = JSON.stringify(request) + '\n';
    if (Buffer.byteLength(line, 'utf8') > 512) return { skip: false, reason };
    reason = 'unreadable';
    const ctx = context(options), before = read(ctx);
    if (before.state === 'unreadable') return { skip: false, reason };
    const existing = find(before, request);
    if (existing && !validMatch(existing, request)) return { skip: false, reason: 'conflict' };
    if (!existing) {
      reason = 'write';
      ctx.io.appendLine(ctx.path, line);
    }
    reason = 'readback';
    // Capture the first record before syncing; a concurrent append may have won.
    const beforeSync = existing ?? find(read(ctx), request);
    if (!beforeSync) return { skip: false, reason };
    if (!validMatch(beforeSync, request)) return { skip: false, reason: 'conflict' };
    reason = 'fsync';
    sync(ctx);
    reason = 'readback';
    const record = find(read(ctx), request);
    if (!record) return { skip: false, reason };
    if (!validMatch(record, request)) return { skip: false, reason: 'conflict' };
    if (!same(beforeSync, record)) return { skip: false, reason };
    return { skip: true, record };
  } catch { return { skip: false, reason }; }
}
const validMatch = (record, request) => record.tier === request.tier && record.ruleId === request.ruleId;
