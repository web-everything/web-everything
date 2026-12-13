import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { BYPASS_RECORD_KEYS, BYPASS_GATES, authorizeSkip, bypassFor, readBypassLedger } from '../preset-bypass-ledger.mjs';
import * as ledgerModule from '../preset-bypass-ledger.mjs';
import moduleSource from '../preset-bypass-ledger.mjs?raw';
import shippedSettings from '../../settings/delivery-tiers.json';
import { fileTier, classifyTier } from '../delivery-tier.mjs';

// Static inputs are imports; all runtime file reads use an injected temporary root.
const moduleFile = 'scripts/lib/preset-bypass-ledger.mjs';

const now = 1765584000000;
const input = { repo: 'o/r', pr: 7, headSha: 'a'.repeat(40), tier: 'LOW', gate: 'review', ruleId: 'preset.low' };
let root, ledger;
vi.mock('../../operations/coordination-root.mjs', () => ({ resolveCoordinationRoot: () => root }));
const opts = (extra = {}) => ({ path: ledger, env: {}, now, ...extra });
const stored = (extra = {}) => ({ v: 1, ...input, at: new Date(now).toISOString(), ...extra });
const line = (extra = {}) => JSON.stringify(stored(extra)) + '\n';
const put = (text) => fs.writeFileSync(ledger, text);
const bytes = () => fs.readFileSync(ledger, 'utf8');
const eio = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
const noSync = () => ({ fsyncFile: vi.fn(), fsyncDir: vi.fn() });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pbl-'));
  ledger = path.join(root, 'ledger.jsonl');
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers().setSystemTime(now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (fs.existsSync(ledger) && fs.lstatSync(ledger).isFile()) fs.chmodSync(ledger, 0o600);
  fs.rmSync(root, { recursive: true, force: true });
});

describe('preset bypass ledger', () => {
  it('a failed record write refuses the skip and the gate runs as normal', () => {
    const missing = path.join(root, 'missing', 'ledger.jsonl');
    const result = authorizeSkip(input, opts({ path: missing }));
    expect(result).toEqual({ skip: false, reason: 'write' });
    const gate = vi.fn();
    if (result.skip !== true) gate();
    expect(gate).toHaveBeenCalledOnce();
    expect(fs.existsSync(missing)).toBe(false);
    fs.writeFileSync(ledger, '');
    expect(authorizeSkip(input, opts({ io: { appendLine: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } } })))
      .toEqual({ skip: false, reason: 'write' });
    expect(fs.readFileSync(ledger, 'utf8')).toBe('');
  });

  it('each skip writes exactly one record with pr, headSha, tier, gate, ruleId and at', () => {
    const result = authorizeSkip(input, opts());
    const text = fs.readFileSync(ledger, 'utf8');
    expect(text.split('\n')).toHaveLength(2);
    const record = JSON.parse(text);
    expect(Object.keys(record)).toEqual(BYPASS_RECORD_KEYS);
    expect(record).toEqual({ v: 1, ...input, at: new Date(now).toISOString() });
    expect(result).toEqual({ skip: true, record });
    expect(fs.statSync(ledger).mode & 0o777).toBe(0o600);
  });

  it('an unreadable ledger refuses the skip', (context) => {
    fs.writeFileSync(ledger, '{\n');
    expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    expect(fs.readFileSync(ledger, 'utf8')).toBe('{\n');
    fs.unlinkSync(ledger);
    fs.mkdirSync(ledger);
    expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    expect(fs.readdirSync(ledger)).toEqual([]);
    fs.rmdirSync(ledger);
    fs.writeFileSync(ledger, '');
    if (process.getuid() === 0) {
      context.skip('mode 000 is readable as root; permission refusal requires an unprivileged user');
      return;
    }
    fs.chmodSync(ledger, 0o000);
    expect(readBypassLedger(opts()).state).toBe('unreadable');
    expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    fs.chmodSync(ledger, 0o600);
    expect(fs.readFileSync(ledger, 'utf8')).toBe('');
  });

  it('T4 sequential duplicates keep one line; tier and rule conflicts refuse without writing', () => {
    const first = authorizeSkip(input, opts());
    const original = bytes();
    expect(authorizeSkip(input, opts({ now: now + 1000 }))).toEqual(first);
    for (const extra of [{ tier: 'MEDIUM' }, { ruleId: 'other' }]) {
      expect(authorizeSkip({ ...input, ...extra }, opts())).toEqual({ skip: false, reason: 'conflict' });
    }
    expect(bytes()).toBe(original);
  });

  it('T5 records bind the exact head and refuse invalid heads', () => {
    authorizeSkip(input, opts());
    expect(bypassFor({ ...input, headSha: 'b'.repeat(40) }, opts())).toEqual({ state: 'none' });
    const original = bytes();
    for (const headSha of ['A'.repeat(40), 'a'.repeat(39), 'a'.repeat(41)]) {
      expect(authorizeSkip({ ...input, headSha }, opts())).toEqual({ skip: false, reason: 'input' });
      expect(bypassFor({ ...input, headSha }, opts())).toEqual({ state: 'unknown' });
    }
    expect(bytes()).toBe(original);
  });

  it('T6 invalid input and throwing getters refuse without any write', () => {
    const appendLine = vi.fn();
    const cases = [null, 3, 'x', [], {}, { ...input, tier: 'HIGH' }, { ...input, gate: 'merge' },
      ...[0, -1, 1.5, '7', 2 ** 53].map(pr => ({ ...input, pr })),
      ...['has space', 'x'.repeat(81), ''].map(ruleId => ({ ...input, ruleId })),
      { ...input, repo: 'x' }, { ...input, get pr() { throw new Error('getter'); } }];
    for (const value of cases) {
      expect(authorizeSkip(value, opts({ io: { appendLine } }))).toEqual({ skip: false, reason: 'input' });
    }
    for (const value of [NaN, 0, -1, 1.5, '7', Infinity]) {
      expect(authorizeSkip(input, opts({ now: value, io: { appendLine } }))).toEqual({ skip: false, reason: 'input' });
    }
    expect(appendLine).not.toHaveBeenCalled();
    expect(fs.existsSync(ledger)).toBe(false);
    for (const value of [null, 3, {}, { ...input, get pr() { throw new Error('getter'); } }]) {
      expect(bypassFor(value, opts())).toEqual({ state: 'unknown' });
    }
  });

  it('T7 both hermetic markers refuse a default path before any IO, including empty marker values', () => {
    for (const env of [{ VITEST: 'true' }, { WE_UNDER_TEST: '1' }, { VITEST: '' }, { WE_UNDER_TEST: '' }]) {
      const io = { readText: vi.fn(), appendLine: vi.fn(), ...noSync() };
      const options = { env, now, io };
      expect(authorizeSkip(input, options)).toEqual({ skip: false, reason: 'unreadable' });
      expect(readBypassLedger(options).state).toBe('unreadable');
      expect(bypassFor(input, options)).toEqual({ state: 'unknown' });
      for (const hook of Object.values(io)) expect(hook).not.toHaveBeenCalled();
    }
  });

  it('T8 symlinks refuse without changing their target', () => {
    const target = path.join(root, 'target');
    fs.writeFileSync(target, line());
    fs.symlinkSync(target, ledger);
    expect(readBypassLedger(opts()).state).toBe('unreadable');
    expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    expect(bypassFor(input, opts())).toEqual({ state: 'unknown' });
    expect(fs.readFileSync(target, 'utf8')).toBe(line());
  });

  it('T9 first physical line wins regardless of timestamps', () => {
    put(line() + line({ tier: 'MEDIUM', at: new Date(now - 1000).toISOString() }));
    expect(bypassFor(input, opts())).toEqual({ state: 'recorded', record: stored() });
    expect(authorizeSkip({ ...input, tier: 'MEDIUM' }, opts())).toEqual({ skip: false, reason: 'conflict' });
    expect(readBypassLedger(opts()).records).toEqual([stored()]);
  });

  it('T10 a torn tail invalidates the entire ledger, including earlier valid records', () => {
    put(line() + '{');
    expect(readBypassLedger(opts()).state).toBe('unreadable');
    expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    expect(bypassFor(input, opts())).toEqual({ state: 'unknown' });
    expect(bytes()).toBe(line() + '{');
  });

  it('T11 a lost write refuses at readback', () => {
    const appendLine = vi.fn();
    expect(authorizeSkip(input, opts({ io: { readText: () => '', appendLine, ...noSync() } })))
      .toEqual({ skip: false, reason: 'readback' });
    expect(appendLine).toHaveBeenCalledOnce();
  });

  it('T12 the module is HIGH under the shipped additive settings and an explicit protected rule', () => {
    const settingsFile = path.join(root, 'delivery-tiers.json');
    fs.writeFileSync(settingsFile, JSON.stringify(shippedSettings));
    const options = { readSettings: () => fs.readFileSync(settingsFile, 'utf8'), redMainFix: false, quarantinedTests: [] };
    expect(fileTier(moduleFile, options)).toBe('HIGH');
    expect(classifyTier([moduleFile], options).perFile[0]).toEqual({ path: moduleFile, tier: 'HIGH', rule: '**/*preset*' });
  });

  it('T13 static imports and environment access stay inside the pure IO contract', () => {
    const fixtureFile = path.join(root, moduleFile);
    fs.mkdirSync(path.dirname(fixtureFile), { recursive: true });
    fs.writeFileSync(fixtureFile, moduleSource);
    const scan = (repoRoot, relative) => {
      const source = fs.readFileSync(path.join(repoRoot, relative), 'utf8');
      expect([...source.matchAll(/^import .+ from ['"]([^'"]+)['"]/gm)].map(m => m[1])).toEqual([
        'node:fs', 'node:path', '../operations/coordination-root.mjs',
      ]);
      expect(source).not.toMatch(/child_process|\bfetch\s*\(|\bimport\s*\(|\brequire\s*\(/);
      const envReads = [...source.matchAll(/process\.env/g)];
      expect(envReads.length).toBeGreaterThan(0);
      for (const m of envReads) expect(source.slice(Math.max(0, m.index - 6), m.index)).toMatch(/env = $/);
    };
    scan(root, moduleFile);
  });

  it('T14 strict schema rejects extra, missing and invalid fields', () => {
    const missing = stored();
    delete missing.ruleId;
    for (const record of [{ ...stored(), extra: true }, missing, stored({ v: 2 }), stored({ tier: 'HIGH' })]) {
      put(JSON.stringify(record) + '\n');
      expect(readBypassLedger(opts()).state).toBe('unreadable');
      expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    }
  });

  it('T15 independent paths and subsequent changes are never memoized', () => {
    const other = path.join(root, 'other.jsonl');
    expect(authorizeSkip(input, opts()).skip).toBe(true);
    expect(bypassFor(input, opts({ path: other }))).toEqual({ state: 'none' });
    expect(authorizeSkip({ ...input, tier: 'MEDIUM' }, opts({ path: other })).skip).toBe(true);
    expect(bypassFor(input, opts()).record.tier).toBe('LOW');
    expect(bypassFor(input, opts({ path: other })).record.tier).toBe('MEDIUM');
    put('');
    expect(bypassFor(input, opts())).toEqual({ state: 'none' });
  });

  it('T16 fsync failure and retries synchronize even an existing record', () => {
    const fsyncFile = vi.fn(eio), fsyncDir = vi.fn();
    expect(authorizeSkip(input, opts({ io: { fsyncFile, fsyncDir } }))).toEqual({ skip: false, reason: 'fsync' });
    const original = bytes();
    expect(authorizeSkip(input, opts({ io: { fsyncFile, fsyncDir } }))).toEqual({ skip: false, reason: 'fsync' });
    expect(fsyncFile).toHaveBeenCalledTimes(2);
    expect(fsyncDir).not.toHaveBeenCalled();
    const events = [];
    const result = authorizeSkip(input, opts({ now: now + 1000, io: {
      fsyncFile: p => events.push(['file', p]), fsyncDir: p => events.push(['dir', p]),
    } }));
    expect(result).toEqual({ skip: true, record: stored() });
    expect(events).toEqual([['file', ledger], ['dir', root]]);
    expect(bytes()).toBe(original);
  });

  it('T17 a concurrent observer must perform its own sync before authorizing', () => {
    for (const works of [false, true]) {
      put('');
      const events = [];
      let observed;
      const result = authorizeSkip(input, opts({ io: {
        appendLine: (p, text) => {
          fs.appendFileSync(p, text);
          observed = authorizeSkip(input, opts({ io: {
            appendLine: () => { throw new Error('duplicate append'); },
            fsyncFile: () => { events.push('B:file'); if (!works) eio(); },
            fsyncDir: () => events.push('B:dir'),
          } }));
          events.push('B:return');
        },
        fsyncFile: () => { events.push('A:file'); eio(); }, fsyncDir: vi.fn(),
      } }));
      expect(result).toEqual({ skip: false, reason: 'fsync' });
      expect(observed).toEqual(works ? { skip: true, record: stored() } : { skip: false, reason: 'fsync' });
      expect(events).toEqual(works ? ['B:file', 'B:dir', 'B:return', 'A:file'] : ['B:file', 'B:return', 'A:file']);
      expect(bytes()).toBe(line());
    }
  });

  it('T18 parent directory persistence precedes authorization and failures refuse', () => {
    const fsyncDir = vi.fn();
    expect(authorizeSkip(input, opts({ io: { fsyncDir } })).skip).toBe(true);
    expect(fsyncDir).toHaveBeenCalledWith(path.dirname(ledger));
    expect(authorizeSkip(input, opts({ io: { fsyncDir: eio } }))).toEqual({ skip: false, reason: 'fsync' });
  });

  it('T19 racing writers return the first record or refuse a concurrent conflict', () => {
    for (const tier of ['LOW', 'MEDIUM']) {
      put('');
      let firstRead = true, b;
      const a = authorizeSkip({ ...input, tier }, opts({ now: now + 1000, io: {
        readText: p => {
          const before = fs.readFileSync(p, 'utf8');
          if (firstRead) { firstRead = false; b = authorizeSkip(input, opts()); }
          return before;
        },
      } }));
      expect(b).toEqual({ skip: true, record: stored() });
      expect(a).toEqual(tier === 'LOW' ? b : { skip: false, reason: 'conflict' });
      expect(bytes().split('\n')).toHaveLength(3);
      expect(readBypassLedger(opts()).records).toEqual([stored()]);
      expect(bypassFor(input, opts())).toEqual({ state: 'recorded', record: stored() });
    }
  });

  it('post-sync timestamp replacement refuses new and existing authorizations and runs the gate', () => {
    const syncPath = p => {
      const fd = fs.openSync(p, fs.constants.O_RDONLY);
      try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    };
    const changed = line({ at: new Date(now + 1000).toISOString() });
    const attempt = initial => {
      put(initial);
      const replacement = path.join(root, 'replacement.jsonl');
      fs.writeFileSync(replacement, changed);
      const events = [];
      const result = authorizeSkip(input, opts({ io: {
        readText: p => { events.push('read'); return fs.readFileSync(p, 'utf8'); },
        fsyncFile: p => { syncPath(p); events.push('file'); },
        fsyncDir: p => {
          syncPath(p);
          events.push('dir');
          fs.renameSync(replacement, ledger);
          events.push('replace');
        },
      } }));
      expect(events.slice(-4)).toEqual(['file', 'dir', 'replace', 'read']);
      expect(bytes()).toBe(changed);
      expect(result).toEqual({ skip: false, reason: 'readback' });
      const gate = vi.fn();
      if (result.skip !== true) gate();
      expect(gate).toHaveBeenCalledOnce();
    };
    attempt('');
    attempt(line({ at: new Date(now - 1000).toISOString() }));
  });

  it('T20 line bounds refuse oversized input and require the normal gate fallback', () => {
    const baseLength = Buffer.byteLength(line());
    const exact = { ...input, repo: 'o/' + 'r'.repeat(1 + 512 - baseLength) };
    expect(Buffer.byteLength(line({ repo: exact.repo }))).toBe(512);
    expect(authorizeSkip(exact, opts()).skip).toBe(true);
    const original = bytes(), appendLine = vi.fn();
    expect(authorizeSkip({ ...exact, repo: exact.repo + 'r' }, opts({ io: { appendLine } })))
      .toEqual({ skip: false, reason: 'input' });
    expect(appendLine).not.toHaveBeenCalled();
    expect(bytes()).toBe(original);
    put(line({ repo: exact.repo + 'r' }));
    expect(readBypassLedger(opts()).state).toBe('unreadable');
    expect(bypassFor(exact, opts())).toEqual({ state: 'unknown' });
  });

  it('T20 four-digit clock bounds and the injected default clock', () => {
    expect(authorizeSkip(input, opts({ now: 253402300799999 })).record.at).toBe('9999-12-31T23:59:59.999Z');
    for (const value of [253402300800000, 8.64e15]) {
      expect(authorizeSkip(input, opts({ now: value }))).toEqual({ skip: false, reason: 'input' });
    }
    put('');
    expect(authorizeSkip(input, { path: ledger, env: {} }).record.at).toBe(new Date(now).toISOString());
  });

  it('T20 stored fields, key order and file grammar are strict', () => {
    const reversed = Object.fromEntries(Object.entries(stored()).reverse());
    const invalid = [{ at: '2026-02-30T00:00:00.000Z' }, { at: 1 }, { pr: '7' }, { pr: 0 },
      { headSha: 'A'.repeat(40) }, { gate: 'merge' }, { ruleId: 'has space' }, { repo: 'x' }];
    const texts = [...invalid.map(extra => line(extra)), JSON.stringify(reversed) + '\n', '\n',
      line().replace('\n', '\r\n'), 'null\n', '[]\n', line().replace('"v":1', '"v":1,"v":1')];
    for (const text of texts) {
      put(text);
      expect(readBypassLedger(opts()).state, text).toBe('unreadable');
      expect(authorizeSkip(input, opts())).toEqual({ skip: false, reason: 'unreadable' });
    }
    put('');
    expect(readBypassLedger(opts())).toEqual({ state: 'live', records: [] });
    expect(authorizeSkip(input, opts()).skip).toBe(true);
    expect(bytes()).toBe(line());
  });

  it('T21 repo, PR and gate keys each require their own record', () => {
    authorizeSkip(input, opts());
    for (const extra of [{ repo: 'o/r2' }, { pr: 8 }, { gate: 'audit' }, { gate: 'redteam' }]) {
      const key = { ...input, ...extra };
      expect(bypassFor(key, opts())).toEqual({ state: 'none' });
      expect(authorizeSkip(key, opts())).toEqual({ skip: true, record: stored(extra) });
    }
    expect(readBypassLedger(opts()).records).toHaveLength(5);
    expect(bytes().split('\n')).toHaveLength(6);
  });

  it('T22 readable failed authorization requires independent sync and a matching post-sync read', () => {
    expect(authorizeSkip(input, opts({ io: { fsyncFile: eio } }))).toEqual({ skip: false, reason: 'fsync' });
    const original = bytes();
    expect(bypassFor(input, opts({ io: { fsyncFile: eio } }))).toEqual({ state: 'unknown' });
    expect(bypassFor(input, opts({ io: { fsyncDir: eio } }))).toEqual({ state: 'unknown' });
    const events = [], appendLine = vi.fn();
    expect(bypassFor(input, opts({ io: {
      readText: p => { events.push(['read', p]); return fs.readFileSync(p, 'utf8'); },
      fsyncFile: p => events.push(['file', p]), fsyncDir: p => events.push(['dir', p]), appendLine,
    } }))).toEqual({ state: 'recorded', record: stored() });
    expect(events).toEqual([['read', ledger], ['file', ledger], ['dir', root], ['read', ledger]]);
    for (const after of [line() + '{', line({ ruleId: 'changed' }), line({ tier: 'MEDIUM' }),
      line({ at: new Date(now + 1000).toISOString() }), '']) {
      const readText = vi.fn().mockReturnValueOnce(original).mockReturnValueOnce(after);
      expect(bypassFor(input, opts({ io: { readText, appendLine, ...noSync() } }))).toEqual({ state: 'unknown' });
      expect(readText).toHaveBeenCalledTimes(2);
    }
    const readText = vi.fn().mockReturnValueOnce(original).mockImplementationOnce(eio);
    expect(bypassFor(input, opts({ io: { readText, appendLine, ...noSync() } }))).toEqual({ state: 'unknown' });
    const sync = noSync();
    expect(bypassFor({ ...input, pr: 8 }, opts({ io: { ...sync, appendLine } }))).toEqual({ state: 'none' });
    for (const hook of Object.values(sync)) expect(hook).not.toHaveBeenCalled();
    expect(appendLine).not.toHaveBeenCalled();
    expect(bytes()).toBe(original);
  });

  it('T23 caller fields are read exactly once; v, at and unrelated properties are never read', () => {
    const values = { ...input, v: 2, at: '1999-01-01T00:00:00.000Z', extra: true };
    const counted = () => {
      const getters = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, vi.fn(() => v)]));
      const value = Object.defineProperties({}, Object.fromEntries(Object.entries(getters).map(([k, get]) => [k, { get }])));
      return { getters, value };
    };
    const a = counted();
    expect(authorizeSkip(a.value, opts())).toEqual({ skip: true, record: stored() });
    for (const [key, getter] of Object.entries(a.getters)) expect(getter).toHaveBeenCalledTimes(Object.hasOwn(input, key) ? 1 : 0);
    const b = counted();
    expect(bypassFor(b.value, opts())).toEqual({ state: 'recorded', record: stored() });
    for (const [key, getter] of Object.entries(b.getters)) expect(getter).toHaveBeenCalledTimes(['repo', 'pr', 'headSha', 'gate'].includes(key) ? 1 : 0);
    expect(JSON.parse(bytes()).v).toBe(1);
    expect(JSON.parse(bytes()).at).toBe(new Date(now).toISOString());
  });

  it('T24 short writes refuse, close the append descriptor and leave torn tails unreadable', () => {
    const realWriteSync = fs.writeSync;
    for (const kind of ['fresh', 'existing', 'prefix', 'throw']) {
      vi.restoreAllMocks();
      if (fs.existsSync(ledger)) fs.unlinkSync(ledger);
      const initial = kind === 'fresh' ? '' : line({ pr: 8 });
      if (kind !== 'fresh') put(initial);
      const write = vi.spyOn(fs, 'writeSync').mockImplementation((fd, buffer) => {
        if (kind === 'throw') eio();
        return kind === 'prefix' ? realWriteSync(fd, buffer.subarray(0, 10)) : buffer.length - 1;
      });
      const close = vi.spyOn(fs, 'closeSync');
      const sync = noSync();
      expect(authorizeSkip(input, opts({ io: sync }))).toEqual({ skip: false, reason: 'write' });
      expect(write).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledWith(write.mock.calls[0][0]);
      for (const hook of Object.values(sync)) expect(hook).not.toHaveBeenCalled();
      expect(bytes()).toBe(initial + (kind === 'prefix' ? line().slice(0, 10) : ''));
      if (kind === 'prefix') {
        expect(readBypassLedger(opts()).state).toBe('unreadable');
        expect(bypassFor({ ...input, pr: 8 }, opts())).toEqual({ state: 'unknown' });
        expect(authorizeSkip({ ...input, pr: 9 }, opts())).toEqual({ skip: false, reason: 'unreadable' });
      } else expect(readBypassLedger(opts())).toEqual({ state: 'live', records: kind === 'fresh' ? [] : [stored({ pr: 8 })] });
    }
  });

  it('T25 exactly five exports and all constants, returned records and inventory arrays are frozen', () => {
    expect(Object.keys(ledgerModule).sort()).toEqual(['BYPASS_RECORD_KEYS', 'BYPASS_GATES', 'readBypassLedger', 'bypassFor', 'authorizeSkip'].sort());
    expect(BYPASS_RECORD_KEYS).toEqual(['v', 'repo', 'pr', 'headSha', 'tier', 'gate', 'ruleId', 'at']);
    expect(BYPASS_GATES).toEqual(['review', 'audit', 'redteam']);
    const authorized = authorizeSkip(input, opts()).record;
    const found = bypassFor(input, opts()).record;
    const records = readBypassLedger(opts()).records;
    for (const value of [BYPASS_RECORD_KEYS, BYPASS_GATES, authorized, found, records, ...records]) {
      expect(Object.isFrozen(value)).toBe(true);
      expect(() => { value[Array.isArray(value) ? 0 : 'tier'] = 'changed'; }).toThrow(TypeError);
    }
  });

  it('readback absence, unreadability and conflicts refuse authorization with named reasons', () => {
    for (const [after, reason] of [[null, 'readback'], ['{\n', 'readback'], [line({ tier: 'MEDIUM' }), 'conflict'], [line({ ruleId: 'other' }), 'conflict']]) {
      const readText = vi.fn().mockReturnValueOnce('').mockImplementationOnce(() => {
        if (after === null) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return after;
      });
      expect(authorizeSkip(input, opts({ io: { readText, appendLine: vi.fn(), ...noSync() } })))
        .toEqual({ skip: false, reason });
    }
  });

  it('only ENOENT is absent; unreadable inputs and IO errors never authorize', () => {
    expect(readBypassLedger(opts())).toEqual({ state: 'absent' });
    const io = { readText: eio, appendLine: vi.fn(), ...noSync() };
    expect(authorizeSkip(input, opts({ io }))).toEqual({ skip: false, reason: 'unreadable' });
    expect(bypassFor(input, opts({ io }))).toEqual({ state: 'unknown' });
    for (const hook of [io.appendLine, io.fsyncFile, io.fsyncDir]) expect(hook).not.toHaveBeenCalled();
  });
});
