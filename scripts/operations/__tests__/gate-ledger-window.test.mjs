// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkWindow, main } from '../gate-ledger-window.mjs';
const roots = [];
const START = '2026-12-15T10:00:00.000Z', END = '2026-12-15T11:00:00.000Z';
const row = (ts = START, extra = {}) => ({ ts, caller: 'daemon-host-gate.mjs', ok: true, ...extra });
const opts = { start: START, end: END, caller: 'daemon-host-gate.mjs', min: 1, max: 3 };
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
  it('an in-window log_rotated record without a caller does not fail the window', () => {
    const h = fixture([row('2026-12-15T09:59:59.000Z'), row(), { ts: START, event: 'log_rotated' }, row(END)]);
    expect(checkWindow(h.path, { ...opts, fs })).toMatchObject({ code: 0, reason: 'pass', calls: 1, notOk: 0, uncallered: 0, events: {} });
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
