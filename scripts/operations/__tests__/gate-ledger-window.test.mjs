// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkWindow, main } from '../gate-ledger-window.mjs';
import { rotateGhCallLogIfLarge } from '../../lib/gh-throttle.mjs';
const roots = [];
const START = '2026-12-15T10:00:00.000Z', END = '2026-12-15T11:00:00.000Z';
const row = (ts = START, extra = {}) => ({ ts, caller: 'daemon-host-gate.mjs', ok: true, ...extra });
const opts = { start: START, end: END, caller: 'daemon-host-gate.mjs', min: 1, max: 3 };
const W = { ts: START, outcome: 'log_rotated', rotatedBytes: 67108865, maxBytes: 67108864, kept: 'calls.jsonl.1' };
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
function fixture(live = [row('2026-12-15T09:59:59.000Z'), row(), row(END)], rotated) {
  const root = fs.mkdtempSync(join(tmpdir(), 'gate-ledger-')); roots.push(root);
  const path = join(root, 'calls.jsonl'); const write = (p, records) => fs.writeFileSync(p, records.map((r) => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));
  write(path, live); if (rotated) write(path + '.1', rotated);
  return { path, write };
}
function cli(path, args = []) { let output = ''; const code = main(['--caller', opts.caller, '--start', START, '--end', END, ...args, path], { out: (s) => { output += s; }, fs }); return { code, output }; }
describe('bounded ledger proof', () => {
  it('counts only the named caller inside [START, END)', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), row(START, { caller: 'other' }), row(END)]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 0, calls: 1, notOk: 0, unparsed: 0, coverage: true });
  });
  it('a record without ok: true, including slot_throttled without ok: false, counts as notOk and is classified by its event', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(START, { ok: undefined, event: 'slot_throttled' }), row(END)]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 1, notOk: 1, events: { slot_throttled: 1 } });
  });
  it('an in-window failure without a caller fails the window as uncallered-record', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, ok: false, event: 'points_bypass' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', calls: 1, notOk: 0, uncallered: 1, coverage: true, events: { points_bypass: 1 } });
  });
  it('a rotation made by the real gh-throttle writer inside the window does not fail it', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row()]);
    expect(rotateGhCallLogIfLarge(h.path, { maxBytes: 1, nowIso: '2026-12-15T10:30:00.000Z' })).toBe(true);
    expect(fs.existsSync(h.path + '.1')).toBe(true);
    const lines = fs.readFileSync(h.path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).not.toHaveProperty('caller');
    fs.appendFileSync(h.path, [row('2026-12-15T10:45:00.000Z'), row(END)].map((r) => JSON.stringify(r)).join('\n') + '\n');
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', calls: 2, notOk: 0, uncallered: 0, coverage: true, events: {} });
  });
  it('an in-window log_rotated record without a caller does not fail the window', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, outcome: 'log_rotated', rotatedBytes: 67108865, maxBytes: 67108864, kept: 'calls.jsonl.1' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', calls: 1, notOk: 0, uncallered: 0, events: {} });
  });
  it.each([
    ['bare outcome', { ts: START, outcome: 'log_rotated' }],
    ['extra ok: true', { ...W, ok: true }],
    ['extra ok: null', { ...W, ok: null }],
    ['empty caller', { ...W, caller: '' }],
    ['non-string caller', { ...W, caller: 42 }],
    ['extra error', { ...W, error: 'HTTP 403' }],
    ['extra points', { ...W, points: 5 }],
    ['string byte count', { ...W, rotatedBytes: '67108865' }],
    ['another ledger', { ...W, kept: 'other.jsonl.1' }],
    ['missing kept', { ts: START, outcome: 'log_rotated', rotatedBytes: 67108865, maxBytes: 67108864 }],
    ['not over the limit', { ...W, rotatedBytes: 67108864 }],
    ['negative limit', { ...W, maxBytes: -1 }],
    ['non-integer byte count', { ...W, rotatedBytes: 1.5, maxBytes: 1 }],
    ['string limit', { ...W, maxBytes: '67108864' }],
    ['unsafe integer', { ...W, rotatedBytes: 2 ** 53 }],
  ])('a malformed caller-less log_rotated record still fails the window: %s', (_label, record) => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), record, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', calls: 1, notOk: 0, uncallered: 1, coverage: true, events: { log_rotated: 1 } });
  });
  it('an exact writer-shape rotation line passes in any key order and in either file', () => {
    const reverse = Object.fromEntries(Object.entries(W).reverse());
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), reverse, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', uncallered: 0, events: {} });
    const split = fixture([row('2026-12-15T10:40:00.000Z'), row(END)], [
      row('2026-12-15T09:59:59.000Z'), { ...W, ts: '2026-12-15T10:10:00.000Z' }, row('2026-12-15T10:20:00.000Z'),
    ]);
    expect(checkWindow(split.path, { ...opts, fs })).toMatchObject({ code: 0, calls: 2, uncallered: 0, coverage: true });
  });
  it('the exemption is bound to the checked ledger name', () => {
    const h = fixture(); const path = join(dirname(h.path), 'ledger.jsonl');
    h.write(path, [row('2026-12-15T09:59:59.000Z'), row()]);
    expect(rotateGhCallLogIfLarge(path, { maxBytes: 1, nowIso: '2026-12-15T10:30:00.000Z' })).toBe(true);
    const rotation = JSON.parse(fs.readFileSync(path, 'utf8').trim());
    expect(rotation.kept).toBe('ledger.jsonl.1');
    fs.appendFileSync(path, [row('2026-12-15T10:45:00.000Z'), row(END)].map((r) => JSON.stringify(r)).join('\n') + '\n');
    expect(checkWindow(path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', uncallered: 0 });
    const copied = fixture([row('2026-12-15T09:59:59.000Z'), row(), rotation, row(END)]);
    expect(checkWindow(copied.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', calls: 1, notOk: 0, uncallered: 1, coverage: true, events: { log_rotated: 1 } });
  });
  it('a writer-shaped caller-less record with another outcome still fails the window', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ...W, outcome: 'points_bypass' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', calls: 1, notOk: 0, uncallered: 1, coverage: true, events: { points_bypass: 1 } });
  });
  it.each([
    ['a conflicting event and ok: false', { event: 'points_bypass', ok: false }, 'points_bypass'],
    ['a conflicting event', { event: 'points_bypass' }, 'points_bypass'],
    ['an explicit ok: false', { ok: false }, 'log_rotated'],
    ['a null event field', { event: null }, 'log_rotated'],
  ])('a caller-less log_rotated outcome with %s still fails the window', (_label, extra, event) => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, outcome: 'log_rotated', ...extra }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', calls: 1, notOk: 0, uncallered: 1, coverage: true, events: { [event]: 1 } });
  });
  it('a caller-less record that only names log_rotated in event still fails the window', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, event: 'log_rotated' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', uncallered: 1, events: { log_rotated: 1 } });
  });
  it('a caller-less points_bypass outcome still fails the window', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, outcome: 'points_bypass' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, reason: 'uncallered-record', uncallered: 1, events: { points_bypass: 1 } });
  });
  it('a log_rotated outcome on a record that names the caller is still counted', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), row(START, { ok: undefined, outcome: 'log_rotated' }), row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 1, calls: 2, notOk: 1, uncallered: 0 });
  });
  it('a caller-less record outside the window is ignored', () => {
    const h = fixture([{ ts: '2026-12-15T09:59:59.000Z', ok: false, event: 'points_bypass' }, row(), { ts: END, ok: false, event: 'points_bypass' }]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', calls: 1, notOk: 0, uncallered: 0, coverage: true, events: {} });
  });
  it('an empty ledger fails for no coverage', () => { expect(checkWindow(fixture([]).path, opts)).toMatchObject({ code: 1, coverage: false }); });
  it('a truncated last line counts as unparsed and fails', () => {
    const h = fixture(); fs.appendFileSync(h.path, '{"ts":'); expect(checkWindow(h.path, opts)).toMatchObject({ code: 1, unparsed: 1 });
  });
  it('a window split across a rotated file and the live file is counted whole', () => {
    const h = fixture([row('2026-12-15T10:30:00.000Z'), row(END)], [row('2026-12-15T09:59:59.000Z'), row()]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 0, calls: 2, coverage: true });
  });
  it('a missing or unreadable rotated file that the window needs fails for coverage', () => {
    const h = fixture([row('2026-12-15T10:30:00.000Z'), row(END)]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 1, coverage: false });
    fs.writeFileSync(h.path + '.1', '');
    const io = { ...fs, openSync: (p, ...args) => { if (p.endsWith('.1')) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.openSync(p, ...args); } };
    expect(checkWindow(h.path, { ...opts, fs: io })).toMatchObject({ code: 2, reason: 'ledger-unreadable' });
  });
  it('the oldest file itself must witness START; a later file cannot repair lost rotation coverage', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), row(END)], [row('2026-12-15T10:15:00.000Z')]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 1, coverage: false });
  });
  it('duplicate flags are ambiguous and refuse', () => {
    expect(cli(fixture().path, ['--max', '3', '--max', '2'])).toMatchObject({ code: 2, output: expect.stringContaining('duplicate-flag') });
  });
  it('zero calls or fewer than --min fails', () => {
    const h = fixture(); expect(checkWindow(h.path, { ...opts, min: 2 })).toMatchObject({ code: 1 });
    expect(checkWindow(h.path, { ...opts, caller: 'missing' })).toMatchObject({ code: 1, calls: 0 });
  });
  it('more than --max fails', () => { expect(checkWindow(fixture().path, { ...opts, min: 0, max: 0 })).toMatchObject({ code: 1 }); });
  it('two rotations inside the window lose its start and fail for coverage', () => {
    const h = fixture([row('2026-12-15T10:40:00.000Z'), row(END)], [row('2026-12-15T10:20:00.000Z'), row('2026-12-15T10:30:00.000Z')]);
    expect(checkWindow(h.path, opts)).toMatchObject({ code: 1, calls: 3, coverage: false });
  });
  it('a rotation between reading the rotated and the live file is detected by a dev/inode/size re-check after collection and fails', () => {
    const h = fixture([row('2026-12-15T10:30:00.000Z'), row(END)], [row('2026-12-15T09:59:59.000Z'), row()]);
    const io = { ...fs, readSync: (fd, bytes, ...args) => {
      const length = fs.readSync(fd, bytes, ...args); if (bytes.subarray(0, length).toString('utf8').includes('09:59:59')) fs.appendFileSync(h.path, JSON.stringify(row()) + '\n'); return length;
    } };
    expect(checkWindow(h.path, { ...opts, fs: io })).toMatchObject({ code: 2, reason: 'ledger-changed' });
  });
  it.each(['--max', '--min'])('a trailing %s without a value refuses with exit 2', (flag) => {
    const h = fixture(); let output = ''; expect(main(['--caller', opts.caller, '--start', START, '--end', END, h.path, flag], { out: (s) => { output += s; }, fs })).toBe(2);
    expect(output).toContain('missing-flag-value'); expect(cli(h.path, [flag, '--min', '0']).code).toBe(2);
  });
  it.each(['1.5', '-1', 'NaN', '9007199254740992'])('a non-integer --max refuses: %s', (bound) => {
    expect(cli(fixture().path, ['--max', bound])).toMatchObject({ code: 2, output: expect.stringContaining('invalid-bound') });
  });
  it('invalid times, reversed bounds and unknown flags refuse', () => {
    const h = fixture(); expect(cli(h.path, ['--min', '4', '--max', '3']).code).toBe(2);
    expect(cli(h.path, ['--start', END]).code).toBe(2); expect(cli(h.path, ['--start', 'yesterday']).code).toBe(2);
    expect(cli(h.path, ['--unknown=1']).code).toBe(2);
  });
  it('a short regular-file read refuses instead of proving coverage from a prefix', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), row(END), row(START, { ok: false })]);
    const io = { ...fs, readSync: (fd, bytes, ...args) => {
      const length = fs.readSync(fd, bytes, ...args); const text = bytes.subarray(0, length).toString('utf8');
      return text.lastIndexOf('\n', text.length - 2) + 1;
    } };
    expect(checkWindow(h.path, { ...opts, fs: io })).toMatchObject({ code: 2, reason: 'ledger-short-read' });
  });
  it('oversized ledger refuses with an operator-visible fallback', () => {
    const h = fixture(); const io = { ...fs, fstatSync: (fd) => ({ ...fs.fstatSync(fd), isFile: () => true, size: 64 * 1024 * 1024 }) };
    expect(checkWindow(h.path, { ...opts, fs: io })).toMatchObject({ code: 2, reason: 'ledger-oversize', fallback: expect.stringContaining('archive') });
  });
});
