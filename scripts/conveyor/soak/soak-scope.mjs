/** Fail-closed soak narrowing. Only explicitly audited, non-executable markdown may narrow. */
import { lstatSync, readFileSync, readSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CONFIG = new URL('./inert-docs.json', import.meta.url);
const MAX_BYTES = 262144;
const ZERO = '0'.repeat(40);
const report = reason => process.stderr.write(`soak-scope: ${reason}\n`);

// Read at most cap + 1 bytes, including stdin. Never buffer an unbounded stream first.
export function readCappedInput({ fd = 0, read = readSync } = {}) {
  const buffer = Buffer.alloc(MAX_BYTES + 1);
  let total = 0;
  while (total <= MAX_BYTES) {
    const count = read(fd, buffer, total, buffer.length - total, null);
    if (!Number.isInteger(count) || count < 0 || count > buffer.length - total) throw Error('input-read-count');
    if (count === 0) return buffer.subarray(0, total);
    total += count;
  }
  throw Error('input-size');
}

export function parseRawDiff(input) {
  if (!Buffer.isBuffer(input) || input.length > MAX_BYTES) throw Error('input-size-or-type');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
  const fields = text.split('\0');
  if (fields.pop() !== '' || fields.length === 0 || fields.length % 2 !== 0) throw Error('raw-framing');
  if (fields.length / 2 > 1000) throw Error('raw-record-limit');
  const records = [];
  for (let index = 0; index < fields.length; index += 2) {
    const header = fields[index], path = fields[index + 1];
    const match = /^:([0-9]{6}) ([0-9]{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) ([AMD])$/.exec(header);
    if (!match || match[0] !== header || !path || /[\r\n"'\\]/.test(path)) throw Error('raw-record-grammar');
    const [, oldmode, newmode, oldsha, newsha, status] = match;
    if ((oldsha === ZERO) !== (status === 'A') || (newsha === ZERO) !== (status === 'D')) throw Error('raw-status-sha');
    records.push({ path, oldmode, newmode, status });
  }
  return records;
}

function checkedPrefixes(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)
    || Object.keys(config).length !== 1 || !Array.isArray(config.prefixes)
    || config.prefixes.some(prefix => typeof prefix !== 'string' || prefix.length > 300
      || /^docs\/(?:[a-z0-9][a-z0-9._-]*\/)*$/.exec(prefix)?.[0] !== prefix
      || prefix.startsWith('docs/agent/'))) throw Error('config-schema');
  return config.prefixes;
}

function checkedTree(root, record, lstat) {
  if (typeof root !== 'string' || !isAbsolute(root)) throw Error('filesystem-root');
  const parts = record.path.split('/');
  let target = root;
  for (let index = 0; index < parts.length; index++) {
    target = join(target, parts[index]);
    let stat;
    try { stat = lstat(target); }
    catch (error) {
      // Missing descendants of an absent directory are absent too. All existing
      // ancestors were checked above, so a deletion may stop at the first ENOENT.
      if (record.status === 'D' && error.code === 'ENOENT') return;
      throw Error(`filesystem-lstat-${error.code || 'unknown'}`);
    }
    if (index < parts.length - 1) {
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('filesystem-ancestor');
    } else if (record.status === 'D' || !stat.isFile() || stat.isSymbolicLink()) throw Error('filesystem-leaf');
  }
}

// Injection is a function parameter for hermetic tests. The CLI reads only the shipped config.
export function soakScopeRun({ root = ROOT, input, prefixes, lstat = lstatSync, readConfig = readFileSync, diagnostic = report } = {}) {
  try {
    let set;
    try { set = checkedPrefixes(prefixes === undefined ? JSON.parse(readConfig(CONFIG, 'utf8')) : { prefixes }); }
    catch { throw Error('config-unavailable-or-invalid'); }
    const records = parseRawDiff(input);
    for (const record of records) {
      const { path, oldmode, newmode, status } = record;
      if (path.startsWith('docs/agent/')) throw Error('docs-agent-excluded');
      if (path.length > 300 || path.split('/').some(part => ['.', '..', '.git'].includes(part))
        || !/^(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*\.md$/.test(path)
        || !set.some(prefix => path.startsWith(prefix))) throw Error('path-not-inert');
      if (!((status === 'M' && oldmode === '100644' && newmode === '100644')
        || (status === 'A' && oldmode === '000000' && newmode === '100644')
        || (status === 'D' && oldmode === '100644' && newmode === '000000'))) throw Error('mode-not-inert');
      checkedTree(root, record, lstat);
    }
    return false;
  } catch (error) {
    diagnostic(`${error.message}; selecting all shards`);
    return true;
  }
}

// The pre-install CI check uses only Node builtins and a private fixture tree.
async function selfTest() {
  const assert = await import('node:assert/strict');
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const root = mkdtempSync(join(tmpdir(), 'inert-self-test-'));
  try {
    mkdirSync(join(root, 'docs')); writeFileSync(join(root, 'docs/a.md'), 'fixture');
    const input = Buffer.from(`:100644 100644 ${'a'.repeat(40)} ${'b'.repeat(40)} M\0docs/a.md\0`);
    const options = { root, input, prefixes: ['docs/'], diagnostic: () => {} };
    assert.equal(soakScopeRun(options), false);
    assert.equal(soakScopeRun({ ...options, prefixes: [] }), true);
    assert.equal(soakScopeRun({ ...options, input: Buffer.alloc(0) }), true);
    assert.equal(soakScopeRun({ ...options, input: input.subarray(0, input.length - 1) }), true);
    process.stdout.write('soak-scope safeguards passed\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--self-test' && process.argv.length === 3) await selfTest();
  else {
    let run = true;
    const pathsOnly = process.argv[2] === '--paths';
    try {
      if (process.argv.length !== (pathsOnly ? 3 : 2)) throw Error('input-arguments');
      const input = readCappedInput();
      if (pathsOnly) process.stdout.write(parseRawDiff(input).map(record => record.path).join('\n') + '\n');
      else run = soakScopeRun({ input });
    } catch (error) {
      report(`input-unavailable-${error.message}; selecting all shards`);
      if (pathsOnly) process.exitCode = 1;
    }
    if (!pathsOnly) process.stdout.write(`run=${run}\n`);
  }
}
