// Complete-tree R972 evidence. Candidate content is data, never executable code.
import { spawn as nativeSpawn, spawnSync as nativeSpawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { devNull } from 'node:os';
import { pathToFileURL } from 'node:url';
import { loadAllowlist, scanText } from './lib/privacy-terms.mjs';

const SHA = /^[a-f0-9]{40}$/;
const POLICY = 'scripts/settings/privacy-terms-allowlist.json';
const CODE = ['scripts/privacy-fulltree.mjs', 'scripts/lib/privacy-terms.mjs'];
const CEILINGS = { '--budget-ms': 2700000, '--max-entries': 200000,
  '--max-blob-bytes': 64 * 1024 * 1024, '--max-total-bytes': 2 * 1024 ** 3 };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const objectOid = (type, bytes) => createHash('sha1').update(type + ' ' + bytes.length + '\0').update(bytes).digest('hex');
class Refusal extends Error { constructor(reason) { super(reason); this.reason = reason; } }
const refuse = reason => { throw new Refusal(reason); };

// Keep byte arithmetic independently exercisable without allocating multi-GiB fixtures.
export function contentLimitReason(size, total, policy = false, limits = CEILINGS) {
  if (size > limits['--max-blob-bytes']) return 'incomplete:blob-bytes';
  if (!policy && size + total > limits['--max-total-bytes']) return 'incomplete:total-bytes';
  return null;
}

function parseTree(bytes) {
  const entries = [], paths = new Set();
  let start = 0;
  while (start < bytes.length) {
    const end = bytes.indexOf(0, start), tab = bytes.indexOf(9, start);
    if (end < 0 || tab < start || tab >= end) refuse('incomplete-enumeration');
    const header = bytes.subarray(start, tab).toString('latin1').match(/^(\d{6}) ([a-z]+) ([a-f0-9]{40})$/);
    const rawPath = bytes.subarray(tab + 1, end), text = rawPath.toString('utf8');
    // A path with no exact UTF-8 text form has no name, so no exemption or lookup can match it.
    const path = Buffer.from(text, 'utf8').equals(rawPath) ? text : null;
    if (!header || !rawPath.length || paths.has(rawPath.toString('hex'))) refuse('incomplete-enumeration');
    const [, mode, type, oid] = header;
    if (!(['100644', '100755', '120000'].includes(mode) && type === 'blob')
      && !(mode === '160000' && type === 'commit')) refuse('unknown-entry');
    paths.add(rawPath.toString('hex')); entries.push({ mode, type, oid, path, rawPath });
    start = end + 1;
  }
  return entries;
}

/** Rebuild the root tree oid from a recursive listing, so every record is bound to the commit's tree. */
function treeOid(entries) {
  const root = new Map();
  for (const entry of entries) {
    const names = entry.rawPath.toString('latin1').split('/'), leaf = names.pop();
    let dir = root;
    for (const name of names) {
      if (!dir.has(name)) dir.set(name, new Map());
      dir = dir.get(name);
      if (!name || !(dir instanceof Map)) refuse('incomplete-enumeration');
    }
    if (!leaf || dir.has(leaf)) refuse('incomplete-enumeration');
    dir.set(leaf, entry);
  }
  const hash = dir => objectOid('tree', Buffer.concat([...dir].map(([name, item]) => (item instanceof Map
    ? [name + '/', '40000 ' + name, hash(item)] : [name, item.mode + ' ' + name, item.oid]))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, head, oid]) => Buffer.concat([Buffer.from(head + '\0', 'latin1'), Buffer.from(oid, 'hex')]))));
  return hash(root);
}

/** Explicit process, root, environment, clock and code-reader ports keep fixture runs independent of host state. */
export async function scanPrivacyFullTree(argv, { cwd = process.cwd(), env = process.env,
  now = () => performance.now(), spawnSync = nativeSpawnSync, spawn = nativeSpawn,
  setTimer = setTimeout, clearTimer = clearTimeout,
  readCode = path => readFileSync(new URL('../' + path, import.meta.url)) } = {}) {
  const inventory = { schema: 'privacy-fulltree.v1', commit: null, trusted: null,
    trustedCode: Object.fromEntries(CODE.map(path => [path, null])), policy: { trusted: null, candidate: null },
    entries: 0, blobEntries: 0, gitlinks: 0, blobsRead: 0, bytes: 0, unreadEntries: 0,
    inventorySha256: sha256(''), findings: [], incomplete: [], result: 'incomplete' };
  let child, closed, timer, stopping = false, timedOut = false, childFailed = false;
  const incomplete = reason => { if (!inventory.incomplete.includes(reason)) inventory.incomplete.push(reason); };
  const stopChild = () => {
    if (stopping) return;
    stopping = true;
    try {
      if (child.exitCode === null && child.signalCode == null && !child.kill('SIGKILL')) incomplete('child-cleanup');
    } catch { incomplete('child-cleanup'); }
    // A paused stdout iterator can retain unread bytes and delay ChildProcess.close
    // after the process has exited. Close all pipes before awaiting termination.
    for (const pipe of [child.stdin, child.stdout, child.stderr]) {
      try { pipe.destroy(); } catch { incomplete('child-cleanup'); }
    }
  };
  try {
    const flags = { ...CEILINGS };
    const seen = new Set();
    if (!Array.isArray(argv) || argv.length > 14 || argv.length % 2) refuse('invalid-arguments');
    for (let i = 0; i < argv.length; i += 2) {
      const flag = argv[i], value = argv[i + 1];
      if (seen.has(flag) || typeof value !== 'string') refuse('invalid-arguments');
      seen.add(flag);
      if (flag === '--commit' || flag === '--trusted') {
        if (!SHA.test(value)) refuse('untrusted-revision');
        inventory[flag === '--commit' ? 'commit' : 'trusted'] = value;
      } else if (flag === '--base-ref' && /^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(value)) flags[flag] = value;
      else if (Object.hasOwn(CEILINGS, flag) && /^\d+$/.test(value)
        && Number.isSafeInteger(Number(value)) && Number(value) <= CEILINGS[flag]) flags[flag] = Number(value);
      else refuse('invalid-arguments');
    }
    const { commit: C, trusted: T } = inventory;
    if (!C || !T) refuse('untrusted-revision');
    const started = now();
    const remaining = () => {
      const elapsed = now() - started, left = flags['--budget-ms'] - elapsed;
      if (!Number.isFinite(elapsed) || elapsed < 0 || left <= 0 || timedOut) refuse('incomplete:budget');
      return Math.max(1, Math.ceil(left));
    };
    // Remove every inherited Git selector/config override. Disable replacements, lazy fetch and transports.
    const gitEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
    Object.assign(gitEnv, { LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull, GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' });
    const checked = (result, reason) => {
      remaining();
      if (!result || result.error || result.signal || result.status !== 0 || !Buffer.isBuffer(result.stdout)) refuse(reason);
      return result.stdout;
    };
    const revision = value => checked(spawnSync('git', ['rev-parse', '--verify', '--end-of-options', value + '^{commit}'],
      { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 1024 }), 'untrusted-revision').toString();
    if (revision(C) !== C + '\n' || revision(T) !== T + '\n') refuse('untrusted-revision');
    const head = checked(spawnSync('git', ['rev-parse', 'HEAD'],
      { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 1024 }), 'untrusted-revision');
    if (head.toString() !== T + '\n') refuse('untrusted-revision');
    const dirty = checked(spawnSync('git', ['status', '--porcelain', '--untracked-files=no'],
      { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 1024 * 1024 }), 'untrusted-revision');
    if (dirty.length) refuse('untrusted-revision');
    checked(spawnSync('git', ['merge-base', '--is-ancestor', T, C],
      { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 1024 }), 'untrusted-revision');
    if (flags['--base-ref']) {
      const base = revision(flags['--base-ref']).trim();
      if (!SHA.test(base)) refuse('untrusted-revision');
      const mergeBase = checked(spawnSync('git', ['merge-base', C, base],
        { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 1024 }), 'untrusted-revision');
      if (mergeBase.toString() !== T + '\n') refuse('untrusted-revision');
    }
    const tree = value => parseTree(checked(spawnSync('git', ['ls-tree', '-r', '-z', '--full-tree', value],
      { cwd, env: gitEnv, timeout: Math.min(10000, remaining()), maxBuffer: 128 * 1024 * 1024 }), 'incomplete-enumeration'));
    const entries = tree(C);
    inventory.entries = entries.length;
    inventory.blobEntries = entries.filter(entry => entry.type === 'blob').length;
    inventory.gitlinks = entries.length - inventory.blobEntries;
    const digest = createHash('sha256');
    for (const entry of entries) digest.update(entry.mode + ' ' + entry.oid + '\t').update(entry.rawPath).update('\0');
    inventory.inventorySha256 = digest.digest('hex');
    if (!entries.length) refuse('empty-tree');
    if (entries.length > flags['--max-entries']) refuse('incomplete:entries');
    const trustedEntries = T === C ? entries : tree(T);
    if (trustedEntries.length > flags['--max-entries']) refuse('incomplete:entries');
    const trusted = new Map(trustedEntries.map(entry => [entry.rawPath.toString('hex'), entry]));
    const at = (list, path) => list.find(entry => entry.path === path && entry.type === 'blob');
    for (const path of CODE) {
      const entry = at(trustedEntries, path);
      if (!entry || !['100644', '100755'].includes(entry.mode)) refuse('untrusted-revision');
      inventory.trustedCode[path] = entry.oid;
      let running; try { running = objectOid('blob', readCode(path)); } catch { refuse('untrusted-code'); }
      if (running !== entry.oid) refuse('untrusted-code');
    }
    const basePolicy = at(trustedEntries, POLICY), candidatePolicy = at(entries, POLICY);
    inventory.policy.trusted = basePolicy?.oid ?? null; inventory.policy.candidate = candidatePolicy?.oid ?? null;
    if (!basePolicy || !candidatePolicy || basePolicy.mode === '120000' || candidatePolicy.mode === '120000') refuse('policy-unavailable');
    child = spawn('git', ['cat-file', '--batch'], { cwd, env: gitEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    closed = new Promise(resolveClose => {
      child.once('error', () => { childFailed = true; });
      child.once('close', (code, signal) => { if (code !== 0 || signal) childFailed = true; resolveClose(); });
    });
    child.stdin.on('error', () => { childFailed = true; stopChild(); });
    let errorBytes = 0;
    child.stderr.on('data', bytes => {
      errorBytes += bytes.length;
      if (errorBytes > 4096) { childFailed = true; stopChild(); }
    });
    child.stderr.on('error', () => { childFailed = true; stopChild(); });
    const deadline = new Promise((_resolveDeadline, rejectDeadline) => {
      timer = setTimer(() => {
        timedOut = true; stopChild(); rejectDeadline(new Refusal('incomplete:budget'));
      }, remaining());
    });
    const stream = child.stdout[Symbol.asyncIterator]();
    let pending = Buffer.alloc(0);
    const fill = async () => {
      remaining();
      const next = await Promise.race([stream.next(), deadline]);
      remaining();
      if (childFailed) refuse('missing-object');
      if (next.done) return false;
      pending = Buffer.concat([pending, next.value]); return true;
    };
    const object = async (oid, policy = false, type = 'blob') => {
      remaining();
      if (childFailed || child.stdin.destroyed) refuse('missing-object');
      child.stdin.write(oid + '\n');
      while (pending.indexOf(10) < 0) {
        if (pending.length > 256) refuse('missing-object');
        if (!await fill()) refuse(!pending.length && !policy ? 'incomplete-enumeration' : 'missing-object');
      }
      const newline = pending.indexOf(10);
      const header = pending.subarray(0, newline).toString('latin1').match(/^([a-f0-9]{40}) ([a-z]+) (\d+)$/);
      if (!header || header[1] !== oid || header[2] !== type || !Number.isSafeInteger(Number(header[3]))) refuse('missing-object');
      const size = Number(header[3]);
      const limitReason = contentLimitReason(size, inventory.bytes, policy, flags);
      if (limitReason) refuse(limitReason);
      pending = pending.subarray(newline + 1);
      const chunks = []; let left = size;
      while (left) {
        if (!pending.length && !await fill()) refuse('missing-object');
        const take = Math.min(left, pending.length); chunks.push(pending.subarray(0, take));
        pending = pending.subarray(take); left -= take;
      }
      if (!pending.length && !await fill()) refuse('missing-object');
      if (pending[0] !== 10) refuse('missing-object');
      pending = pending.subarray(1);
      const bytes = Buffer.concat(chunks, size);
      if (objectOid(type, bytes) !== oid) refuse('missing-object');
      return bytes;
    };
    const readPolicy = async oid => {
      let bytes;
      try { bytes = await object(oid, true); }
      catch (error) {
        if (error instanceof Refusal && error.reason.startsWith('incomplete:')) throw error;
        refuse('policy-unavailable');
      }
      try { return loadAllowlist(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); }
      catch { refuse('policy-unavailable'); }
    };
    for (const [revision, list] of new Map([[C, entries], [T, trustedEntries]])) {
      const commit = (await object(revision, true, 'commit')).toString('latin1').match(/^tree ([a-f0-9]{40})\n/);
      if (!commit || commit[1] !== treeOid(list)) refuse('incomplete-enumeration');
    }
    const base = await readPolicy(basePolicy.oid), candidate = await readPolicy(candidatePolicy.oid);
    const identities = [...new Set([...base.operatorUsernameSha256, ...candidate.operatorUsernameSha256])];
    const categories = new Map();
    const record = (path, category) => {
      const key = JSON.stringify([path, category]);
      if (!categories.has(key)) {
        const finding = { path, category, count: 0 }; categories.set(key, finding); inventory.findings.push(finding);
      }
      categories.get(key).count++;
    };
    for (const entry of entries) {
      remaining();
      const changed = trusted.get(entry.rawPath.toString('hex'))?.oid !== entry.oid;
      const allowlist = { entries: changed ? [...base.entries, ...candidate.entries] : base.entries,
        operatorUsernameSha256: identities };
      const options = { path: entry.path, allowlist, operatorUsername: '' };
      const pathHits = scanText(entry.rawPath, options);
      const redact = scanText(entry.rawPath, { ...options, allowlist: { entries: [], operatorUsernameSha256: identities } });
      const safePath = !redact.length && /^[\x20-\x7e]+$/.test(entry.rawPath.toString('latin1'))
        ? entry.path : 'sha256:' + sha256(entry.rawPath);
      for (const hit of pathHits) record(safePath, 'path:' + hit.pattern);
      if (entry.type === 'commit') { record(safePath, 'unscannable-gitlink'); continue; }
      const bytes = await object(entry.oid);
      for (const hit of scanText(bytes, options)) record(safePath, hit.pattern);
      inventory.bytes += bytes.length; inventory.blobsRead++;
      remaining();
    }
    if (pending.length) refuse('missing-object');
    child.stdin.end();
    if (await fill()) refuse('missing-object');
    await Promise.race([closed, deadline]);
    remaining();
    if (childFailed) refuse('missing-object');
  } catch (error) {
    incomplete(error instanceof Refusal ? error.reason : 'operational-error');
  } finally {
    if (child && closed) {
      stopChild();
      let cleanupTimer;
      await Promise.race([closed, new Promise(resolveCleanup => {
        cleanupTimer = setTimer(() => { incomplete('child-cleanup'); resolveCleanup(); }, 5000);
      })]);
      clearTimer(cleanupTimer);
    }
    clearTimer(timer);
  }
  if (timedOut) incomplete('incomplete:budget');
  if (inventory.entries && (inventory.blobsRead !== inventory.blobEntries
    || inventory.blobEntries + inventory.gitlinks !== inventory.entries)) incomplete('incomplete-enumeration');
  inventory.unreadEntries = inventory.blobEntries - inventory.blobsRead;
  inventory.result = inventory.incomplete.length ? 'incomplete' : inventory.findings.length ? 'fail' : 'pass';
  const status = { pass: 0, fail: 1, incomplete: 2 }[inventory.result];
  return { status, output: JSON.stringify(inventory) + '\n', stderr: inventory.incomplete.map(reason => reason + '\n').join('') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const result = await scanPrivacyFullTree(process.argv.slice(2));
  process.stdout.write(result.output); process.stderr.write(result.stderr); process.exitCode = result.status;
}
