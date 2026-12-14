import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { emptyLedger, parseLedger, readLedger, serializeLedger, writeLedger,
  addOmitted, isOmitted, omittedShas, prune } from '../omission-ledger.mjs';
import { omissionLedgerPath, rebuildStatePath } from '../state.mjs';
import { cloneKey } from '../../daemon-overlays.mjs';

// The default path must use a fixture home even when this file runs from an unrelated cwd.
const homeFixture = vi.hoisted(() => ({ root: undefined }));
vi.mock('node:os', async original => ({ ...(await original()), homedir: () => homeFixture.root }));

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), D = 'd'.repeat(40);
const LIMIT = 1048576;
const invalidRefs = ['', 'a'.repeat(256), 'a..b', 'a//b', 'a/', 'feature.', 'a.lock',
  '-feature', '.feature', 'a/.hidden', 'a/b.lock', 'a\n', 'a b', 'a\\b'];
const invalidShas = [A.toUpperCase(), 'a'.repeat(39), 'a'.repeat(41), `${A}\n`, '', 1, null];
const entry = (ref = 'feature', shas = [A]) => ({ ref, shas });
const text = entries => JSON.stringify({ v: 1, entries });
const unknown = reason => ({ status: 'unknown', reason });
const ledgerOf = pairs => pairs.reduce((ledger, [ref, sha]) => addOmitted(ledger, ref, sha), emptyLedger());
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fault = code => Object.assign(new Error(code), { code });
let root, target, restoreMode;
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'we-omission-ledger-'));
  homeFixture.root = join(root, 'home');
  target = join(root, 'ledger.json');
});
afterEach(() => {
  vi.restoreAllMocks();
  if (restoreMode) { fs.chmodSync(restoreMode, 0o600); restoreMode = undefined; }
  fs.rmSync(root, { recursive: true, force: true });
});
const temps = () => fs.readdirSync(root).filter(name => name.includes('.tmp-'));
const recordingFs = () => Object.fromEntries(['openSync', 'writeFileSync', 'closeSync', 'renameSync', 'unlinkSync']
  .map(name => [name, vi.fn((...args) => fs[name](...args))]));
const readerFs = (bytes, statSize = 10) => {
  const data = Buffer.from(bytes);
  return {
    statSync: vi.fn(() => ({ size: statSize })), openSync: vi.fn(() => 17), closeSync: vi.fn(),
    readSync: vi.fn((_fd, buffer, offset, length, position) => data.copy(buffer, offset, position, position + length)),
    readFileSync: vi.fn(() => data),
  };
};

it('T1 missing, legacy or malformed ledger reads as unknown, never as empty', () => {
  expect(readLedger(target)).toEqual(unknown('missing'));
  for (const [input, reason] of [
    ['{"v":0,"entries":[]}', 'legacy-version'], ['{"v":"1","entries":[]}', 'legacy-version'],
    [JSON.stringify({ ref: 'x', tip: A }), 'malformed'], ['not json', 'malformed'],
    ['[]', 'malformed'], ['null', 'malformed'], ['1', 'malformed'], ['"ledger"', 'malformed'],
  ]) {
    fs.writeFileSync(target, input);
    const result = readLedger(target);
    expect(result).toEqual(unknown(reason));
    expect(result).not.toHaveProperty('ledger');
    expect(parseLedger(input)).toEqual(result);
  }
});

it('T2 inherited names are absent until recorded and round-trip without prototype pollution', () => {
  const before = Object.getOwnPropertyNames(Object.prototype);
  for (const ref of ['__proto__', 'constructor']) expect(isOmitted(emptyLedger(), ref, A)).toBe(false);
  const ledger = ledgerOf([['__proto__', A], ['constructor', B]]);
  const parsed = parseLedger(serializeLedger(ledger));
  expect(parsed.status).toBe('known');
  expect(isOmitted(parsed.ledger, '__proto__', A)).toBe(true);
  expect(isOmitted(parsed.ledger, 'constructor', B)).toBe(true);
  fs.writeFileSync(target, `{"v":1,"entries":[{"ref":"__proto__","shas":["${A}"]},{"ref":"constructor","shas":["${B}"]}]}`);
  const fromFile = readLedger(target);
  expect(fromFile.status).toBe('known');
  expect(serializeLedger(fromFile.ledger)).toBe(serializeLedger(ledger));
  expect(parseLedger(`{"v":1,"entries":[],"__proto__":{"polluted":true}}`)).toEqual(unknown('malformed'));
  expect(({}).polluted).toBeUndefined();
  expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
});

it('T3 keeps every omitted sha per ref with deterministic UTF-16 ordering and no whitespace', () => {
  const pairs = [['z', C], ['a', B], ['a', A], ['Z', C], ['_x', A]];
  const ledger = ledgerOf(pairs);
  const serialized = serializeLedger(ledger);
  expect(serialized).toBe(text([entry('Z', [C]), entry('_x', [A]), entry('a', [A, B]), entry('z', [C])]));
  expect(serializeLedger(ledgerOf([...pairs].reverse()))).toBe(serialized);
  const parsed = parseLedger(serialized);
  expect(parsed.status).toBe('known');
  expect(isOmitted(parsed.ledger, 'a', A)).toBe(true);
  expect(isOmitted(parsed.ledger, 'a', B)).toBe(true);
  expect(isOmitted(parsed.ledger, 'a', C)).toBe(false);
  expect(isOmitted(parsed.ledger, 'absent', A)).toBe(false);
});

describe('T4 strict whole-file parsing', () => {
  const cases = [
    ['duplicate ref', text([entry(), entry()])], ['duplicate sha', text([entry('x', [A, A])])],
    ['empty shas', text([entry('x', [])])], ['missing v', '{"entries":[]}'],
    ['missing entries', '{"v":1}'], ['extra top-level key', '{"v":1,"entries":[],"extra":1}'],
    ['extra entry key', text([{ ...entry(), extra: 1 }])], ['missing ref', text([{ shas: [A] }])],
    ['missing shas', text([{ ref: 'x' }])], ['non-array shas', text([entry('x', A)])],
    ['non-array entries', '{"v":1,"entries":{}}'], ['null entry', text([null])],
    ['array entry', text([[]])], ['non-string ref', text([entry(1)])],
    ...invalidRefs.map(ref => [`invalid ref ${JSON.stringify(ref)}`, text([entry('valid'), entry(ref)])]),
    ...invalidShas.map(sha => [`invalid sha ${JSON.stringify(sha)}`, text([entry('valid'), entry('x', [sha])])]),
  ];
  it.each(cases)('%s refuses the entire ledger', (_name, input) => {
    expect(parseLedger(input)).toEqual(unknown('malformed'));
  });
  it('version classification precedes other structural failures', () => {
    expect(parseLedger('{"v":null,"extra":1}')).toEqual(unknown('legacy-version'));
  });
});

describe('T5 oversized input refuses before reading or parsing; operator must prune/repair the ledger', () => {
  it('concurrent growth requests and reads at most MAX_BYTES + 1 bytes, never the whole file', () => {
    fs.writeFileSync(target, text([]));
    const io = {
      statSync: vi.fn(file => {
        const stat = fs.statSync(file);
        fs.truncateSync(file, LIMIT * 4);
        return stat;
      }),
      openSync: vi.fn((...args) => fs.openSync(...args)),
      readSync: vi.fn((...args) => fs.readSync(...args)),
      closeSync: vi.fn((...args) => fs.closeSync(...args)),
      readFileSync: vi.fn((...args) => fs.readFileSync(...args)),
    };
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target, io)).toEqual(unknown('oversized'));
    expect(io.readFileSync).not.toHaveBeenCalled();
    expect(io.openSync).toHaveBeenCalledWith(target, 'r');
    expect(io.readSync).toHaveBeenCalled();
    const requested = io.readSync.mock.calls.reduce((sum, call) => sum + call[3], 0);
    const read = io.readSync.mock.results.reduce((sum, result) => sum + result.value, 0);
    expect(requested).toBeLessThanOrEqual(LIMIT + 1);
    expect(read).toBe(LIMIT + 1);
    for (const [, buffer, offset, length] of io.readSync.mock.calls) {
      expect(buffer.byteLength).toBeLessThanOrEqual(LIMIT + 1);
      expect(offset + length).toBeLessThanOrEqual(LIMIT + 1);
    }
    expect(io.closeSync).toHaveBeenCalledTimes(1);
    expect(io.closeSync).toHaveBeenCalledWith(io.openSync.mock.results[0].value);
    expect(parse).not.toHaveBeenCalled();
  });
  it('stat size over 1 MiB never reads', () => {
    const io = readerFs('', LIMIT + 1);
    io.readFileSync.mockImplementation(() => { throw fault('unexpected-read'); });
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target, io)).toEqual(unknown('oversized'));
    expect(io.statSync).toHaveBeenCalledWith(target);
    expect(io.readFileSync).not.toHaveBeenCalled();
    expect(io.openSync).not.toHaveBeenCalled();
    expect(io.readSync).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });
  it('short reads advance within the fixed buffer until EOF and close the descriptor', () => {
    const data = Buffer.from(text([entry('x', [A, B])]));
    const io = readerFs(data, data.length);
    io.readSync.mockImplementation((_fd, buffer, offset, length, position) =>
      data.copy(buffer, offset, position, position + Math.min(7, length)));
    const result = readLedger(target, io);
    expect(result.status).toBe('known');
    expect(serializeLedger(result.ledger)).toBe(data.toString());
    expect(io.readSync).toHaveBeenCalledTimes(Math.ceil(data.length / 7) + 1);
    expect(io.readSync.mock.results.reduce((sum, result) => sum + result.value, 0)).toBe(data.length);
    for (const [, buffer, offset, length, position] of io.readSync.mock.calls) {
      expect(buffer.byteLength).toBe(LIMIT + 1);
      expect(length).toBe(LIMIT + 1 - offset);
      expect(position).toBe(offset);
    }
    expect(io.readFileSync).not.toHaveBeenCalled();
    expect(io.closeSync).toHaveBeenCalledTimes(1);
    expect(io.closeSync).toHaveBeenCalledWith(17);
  });
  it.each([NaN, -1, true, LIMIT + 2, '1'])('ambiguous or out-of-bound read count %s refuses without parsing', count => {
    const io = readerFs(text([]));
    io.readSync.mockReturnValue(count);
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target, io)).toEqual(unknown('unreadable'));
    expect(io.readSync).toHaveBeenCalledTimes(1);
    expect(io.closeSync).toHaveBeenCalledTimes(1);
    expect(parse).not.toHaveBeenCalled();
  });
  it('file growing after stat never parses', () => {
    const io = readerFs(Buffer.alloc(LIMIT + 1, ' '));
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target, io)).toEqual(unknown('oversized'));
    expect(parse).not.toHaveBeenCalled();
  });
  it('real oversized file never parses', () => {
    fs.writeFileSync(target, Buffer.alloc(LIMIT + 1, ' '));
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target)).toEqual(unknown('oversized'));
    expect(parse).not.toHaveBeenCalled();
  });
  it('accepts exactly 1 MiB and counts grown string bytes rather than characters', () => {
    fs.writeFileSync(target, '{"v":1,"entries":[]}'.padEnd(LIMIT, ' '));
    expect(readLedger(target).status).toBe('known');
    const io = readerFs('é'.repeat(LIMIT / 2 + 1));
    expect(readLedger(target, io)).toEqual(unknown('oversized'));
  });
});

describe('T6 unreadable evidence', () => {
  it.each(['statSync', 'openSync', 'readSync', 'closeSync'])('EACCES from %s is unreadable', method => {
    const io = readerFs(text([]));
    io[method].mockImplementation(() => { throw fault('EACCES'); });
    const parse = vi.spyOn(JSON, 'parse');
    expect(readLedger(target, io)).toEqual(unknown('unreadable'));
    expect(parse).not.toHaveBeenCalled();
    if (method === 'statSync') expect(io.readFileSync).not.toHaveBeenCalled();
    if (['statSync', 'openSync'].includes(method)) expect(io.closeSync).not.toHaveBeenCalled();
    else expect(io.closeSync).toHaveBeenCalledTimes(1);
  });
  it('ENOENT after stat is unreadable, not a fresh empty ledger', () => {
    const io = readerFs(text([]));
    io.openSync.mockImplementation(() => { throw fault('ENOENT'); });
    expect(readLedger(target, io)).toEqual(unknown('unreadable'));
  });
  it.skipIf(process.getuid?.() === 0)('real mode-000 file is unreadable (root bypasses permissions, so skipped as root)', () => {
    fs.writeFileSync(target, text([]));
    restoreMode = target;
    fs.chmodSync(target, 0o000);
    expect(readLedger(target)).toEqual(unknown('unreadable'));
  });
});

it('T7 prune removes only exactly true, calls once per sorted pair and never mutates input', () => {
  const ledger = ledgerOf([['z', D], ['b', B], ['a', C], ['a', A], ['c', A]]);
  const before = serializeLedger(ledger);
  const inMain = vi.fn(sha => {
    if (sha === A) return true;
    if (sha === B) return false;
    if (sha === C) throw fault('unknown-ancestry');
    return 'yes';
  });
  const result = prune(ledger, inMain);
  expect(result.ledger).not.toBe(ledger);
  expect(result.removed).toEqual([{ ref: 'a', sha: A }, { ref: 'c', sha: A }]);
  expect(result.kept).toEqual([
    { ref: 'a', sha: C, reason: 'threw' }, { ref: 'b', sha: B, reason: 'not-in-main' },
    { ref: 'z', sha: D, reason: 'non-boolean' },
  ]);
  expect(inMain.mock.calls).toEqual([[A], [C], [B], [A], [D]]);
  expect(serializeLedger(result.ledger)).toBe(text([entry('a', [C]), entry('b', [B]), entry('z', [D])]));
  expect(serializeLedger(ledger)).toBe(before);
});

it.each([undefined, null, 0, 1, {}, Promise.resolve(true)])('T7 non-boolean ancestry %s retains the pair', value => {
  const result = prune(addOmitted(emptyLedger(), 'x', A), () => value);
  expect(result.removed).toEqual([]);
  expect(result.kept).toEqual([{ ref: 'x', sha: A, reason: 'non-boolean' }]);
  expect(isOmitted(result.ledger, 'x', A)).toBe(true);
});

it('T7 true ancestry drops the final ref; an empty ledger calls nothing', () => {
  expect(serializeLedger(prune(addOmitted(emptyLedger(), 'x', A), () => true).ledger)).toBe(text([]));
  const inMain = vi.fn();
  expect(prune(emptyLedger(), inMain)).toMatchObject({ removed: [], kept: [] });
  expect(inMain).not.toHaveBeenCalled();
});

it('T8 known ledger writes atomically and reads back with no leftover temp', () => {
  const ledger = ledgerOf([['x', A], ['x', B]]);
  expect(writeLedger(target, ledger)).toBeUndefined();
  const read = readLedger(target);
  expect(read.status).toBe('known');
  expect(serializeLedger(read.ledger)).toBe(serializeLedger(ledger));
  expect(temps()).toEqual([]);
});

it('T8 refuses wrappers, raw Maps, objects and null before all filesystem calls and preserves the target', () => {
  fs.writeFileSync(target, 'previous bytes');
  const before = digest(target);
  for (const value of [unknown('missing'), { status: 'known', ledger: emptyLedger() }, new Map(), {}, null]) {
    const io = recordingFs();
    expect(() => writeLedger(target, value, io)).toThrow(TypeError);
    for (const method of Object.values(io)) expect(method).not.toHaveBeenCalled();
    expect(digest(target)).toBe(before);
  }
});

it('T9 omissionLedgerPath shares state-dir overrides and canonical clone identity with rebuildStatePath', () => {
  const first = join(root, 'clone-a'), second = join(root, 'clone-b'), alias = join(root, 'alias');
  fs.mkdirSync(first); fs.mkdirSync(second); fs.symlinkSync(first, alias, 'dir');
  const override = { WE_DAEMON_STATE_DIR: join(root, 'custom-state') };
  for (const [clone, env] of [[first, {}], [first, override], [`${first}/`, override], [alias, override], [second, override]]) {
    const ledgerPath = omissionLedgerPath(clone, env);
    expect(dirname(ledgerPath)).toBe(dirname(rebuildStatePath(clone, env)));
    expect(basename(ledgerPath)).toBe(`${cloneKey(clone)}.omission-ledger.json`);
  }
  expect(omissionLedgerPath(first, {})).toBe(join(dirname(rebuildStatePath(first, {})), `${cloneKey(first)}.omission-ledger.json`));
  expect(dirname(omissionLedgerPath(first, override))).toBe(override.WE_DAEMON_STATE_DIR);
  expect(omissionLedgerPath(`${first}/`, override)).toBe(omissionLedgerPath(first, override));
  expect(omissionLedgerPath(alias, override)).toBe(omissionLedgerPath(first, override));
  expect(omissionLedgerPath(second, override)).not.toBe(omissionLedgerPath(first, override));
});

it('T10 omittedShas is sorted and deduplicated across refs, including the empty ledger', () => {
  expect(omittedShas(ledgerOf([['z', C], ['a', B], ['b', A], ['a', A]]))).toEqual([A, B, C]);
  expect(omittedShas(emptyLedger())).toEqual([]);
});

it('T11 addOmitted returns a distinct ledger, preserves its input and is idempotent', () => {
  const ledger = addOmitted(emptyLedger(), 'x', A), before = serializeLedger(ledger);
  const result = addOmitted(ledger, 'x', B);
  expect(result).not.toBe(ledger);
  expect(serializeLedger(ledger)).toBe(before);
  expect(serializeLedger(result)).toBe(text([entry('x', [A, B])]));
  const duplicate = addOmitted(ledger, 'x', A);
  expect(duplicate).not.toBe(ledger);
  expect(serializeLedger(duplicate)).toBe(before);
});

it.each([...invalidRefs, 1, null, {}])('T11 addOmitted rejects invalid ref %s', ref => {
  expect(() => addOmitted(emptyLedger(), ref, A)).toThrow(TypeError);
});
it.each(invalidShas)('T11 addOmitted rejects invalid sha %s', sha => {
  expect(() => addOmitted(emptyLedger(), 'x', sha)).toThrow(TypeError);
});
it('T11 all ledger arguments require branding and prune requires a callable predicate', () => {
  for (const value of [unknown('missing'), { status: 'known', ledger: emptyLedger() }, new Map(), {}, null]) {
    expect(() => addOmitted(value, 'x', A)).toThrow(TypeError);
    expect(() => isOmitted(value, 'x', A)).toThrow(TypeError);
    expect(() => prune(value, () => true)).toThrow(TypeError);
  }
  expect(() => prune(emptyLedger(), null)).toThrow(TypeError);
});

describe('T12 write failures preserve the original target and original error', () => {
  it.each(['write', 'rename', 'unlink', 'collision', 'partial', 'close', 'cleanup-close'])('%s failure', failure => {
    fs.writeFileSync(target, 'original target');
    const before = digest(target), io = recordingFs();
    const error = fault(['rename', 'unlink', 'cleanup-close'].includes(failure) ? 'EXDEV' : failure === 'collision' ? 'EEXIST' : 'ENOSPC');
    let collisionPath, collisionDigest;
    if (failure === 'write') io.writeFileSync.mockImplementation(() => { throw error; });
    if (failure === 'partial') io.writeFileSync.mockImplementation((fd, data) => {
      fs.writeFileSync(fd, data.slice(0, Math.floor(data.length / 2))); throw error;
    });
    if (['rename', 'unlink'].includes(failure)) io.renameSync.mockImplementation(() => { throw error; });
    if (failure === 'unlink') io.unlinkSync.mockImplementation(() => { throw fault('EACCES'); });
    if (failure === 'close') io.closeSync.mockImplementationOnce(() => { throw error; });
    if (failure === 'cleanup-close') {
      io.writeFileSync.mockImplementation(() => { throw error; });
      io.closeSync.mockImplementation(fd => { fs.closeSync(fd); throw fault('EIO'); });
    }
    if (failure === 'collision') io.openSync.mockImplementation((file, flags, mode) => {
      fs.writeFileSync(file, 'pre-existing temp');
      collisionPath = file; collisionDigest = digest(file);
      return fs.openSync(file, flags, mode);
    });
    if (failure === 'collision') {
      expect(() => writeLedger(target, addOmitted(emptyLedger(), 'x', A), io)).toThrow(expect.objectContaining({ code: 'EEXIST' }));
      expect(io.unlinkSync).not.toHaveBeenCalled();
      expect(digest(collisionPath)).toBe(collisionDigest);
    } else {
      let thrown;
      try { writeLedger(target, addOmitted(emptyLedger(), 'x', A), io); } catch (caught) { thrown = caught; }
      expect(thrown).toBe(error);
      if (failure === 'unlink') expect(temps()).toHaveLength(1);
      else expect(temps()).toEqual([]);
    }
    expect(digest(target)).toBe(before);
    if (['write', 'partial', 'close', 'cleanup-close'].includes(failure)) expect(io.renameSync).not.toHaveBeenCalled();
  });
});

it('T13 rejects trailing-dot refs in both parsing and insertion', () => {
  expect(() => addOmitted(emptyLedger(), 'feature.', A)).toThrow(TypeError);
  expect(parseLedger(text([entry('feature.')]))).toEqual(unknown('malformed'));
});
it.each(['toString', 'prototype'])('T13 %s ref is absent until recorded and round-trips exactly', ref => {
  expect(isOmitted(emptyLedger(), ref, A)).toBe(false);
  const result = parseLedger(serializeLedger(addOmitted(emptyLedger(), ref, A)));
  expect(result.status).toBe('known');
  expect(isOmitted(result.ledger, ref, A)).toBe(true);
});
it('T13 serializeLedger and omittedShas refuse every non-ledger', () => {
  for (const value of [unknown('missing'), { status: 'known', ledger: emptyLedger() }, new Map(), {}, null]) {
    expect(() => serializeLedger(value)).toThrow(TypeError);
    expect(() => omittedShas(value)).toThrow(TypeError);
  }
});
it('T13 successful write uses exactly one exclusive mode-0600 temp open', () => {
  const io = recordingFs();
  writeLedger(target, emptyLedger(), io);
  expect(io.openSync).toHaveBeenCalledTimes(1);
  expect(io.openSync).toHaveBeenCalledWith(expect.stringMatching(/\.tmp-\d+-[0-9a-f]{8}$/), 'wx', 0o600);
  expect(io.writeFileSync.mock.calls[0][0]).toBe(io.openSync.mock.results[0].value);
  expect(io.renameSync).toHaveBeenCalledWith(io.openSync.mock.calls[0][0], target);
  expect(io.unlinkSync).not.toHaveBeenCalled();
});
it.skipIf(process.platform === 'win32' || (process.umask() & 0o600) !== 0)(
  'T13 written mode is 0600 (skipped when platform or umask prevents owner permissions)', () => {
    writeLedger(target, emptyLedger());
    expect(fs.statSync(target).mode & 0o777).toBe(0o600);
  });
