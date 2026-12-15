// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLedgerWindow, main } from '../gate-ledger-window.mjs';
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const START = '2026-11-26T19:30:00Z';
const END = '2026-11-26T20:30:00Z';
const caller = 'daemon-host-gate.mjs';
const row = (ts, extra = {}) => ({ ts, caller, ok: true, ...extra });
function rig(rows = []) {
  const root = fs.mkdtempSync(join(tmpdir(), 'gate-ledger-')); roots.push(root);
  const path = join(root, 'calls.jsonl');
  const write = (p, records) => fs.writeFileSync(p, records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));
  write(path, rows);
  return { path, write, check: (extra = {}) => checkLedgerWindow({ path, caller, start: START, end: END, min: 1, max: 10, ...extra }) };
}
describe('gate ledger proof, FLOW-DMN-122', () => {
  it('counts only the named caller inside [START, END)', () => {
    const r = rig([row(START), row('2026-11-26T19:29:00Z'), row(START, { caller: 'other' }), row(END)]);
    expect(r.check()).toMatchObject({ code: 0, calls: 1, notOk: 0, unparsed: 0, coverage: true });
  });
  it('a record without ok: true, including slot_throttled without ok: false, counts as notOk and is classified by its event', () => {
    const r = rig([row(START, { ok: undefined, event: 'slot_throttled' }), row(END)]);
    expect(r.check()).toMatchObject({ code: 1, calls: 1, notOk: 1, events: { slot_throttled: 1 } });
  });
  it('an empty ledger fails for no coverage', () => { expect(rig().check()).toMatchObject({ code: 1, coverage: false }); });
  it('a truncated last line counts as unparsed and fails', () => {
    const r = rig([row(START), row(END)]); fs.appendFileSync(r.path, '{"ts":');
    expect(r.check()).toMatchObject({ code: 1, unparsed: 1 });
  });
  it('a window split across a rotated file and the live file is counted whole', () => {
    const r = rig([row('2026-11-26T20:00:00Z'), row(END)]); r.write(r.path + '.1', [row(START)]);
    expect(r.check()).toMatchObject({ code: 0, calls: 2, coverage: true });
  });
  it('a missing or unreadable rotated file that the window needs fails for coverage', () => {
    const r = rig([row('2026-11-26T20:00:00Z'), row(END)]);
    expect(r.check()).toMatchObject({ code: 1, coverage: false });
    r.write(r.path + '.1', [row(START)]);
    const io = { ...fs, openSync: (path, ...rest) => {
      if (path.endsWith('.1')) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.openSync(path, ...rest); } };
    expect(r.check({ fs: io })).toMatchObject({ code: 2 });
  });
  it('zero calls or fewer than --min fails', () => {
    const r = rig([row(START, { caller: 'other' }), row(END)]);
    expect(r.check()).toMatchObject({ code: 1, calls: 0 });
    expect(rig([row(START), row(END)]).check({ min: 2 })).toMatchObject({ code: 1 });
  });
  it('more than --max fails', () => { expect(rig([row(START), row(START), row(END)]).check({ max: 1 })).toMatchObject({ code: 1 }); });
  it('two rotations inside the window lose its start and fail for coverage', () => {
    const r = rig([row('2026-11-26T20:20:00Z'), row(END)]);
    r.write(r.path + '.1', [row('2026-11-26T20:00:00Z')]);
    expect(r.check()).toMatchObject({ code: 1, coverage: false });
  });
  it('a rotation between reading the rotated and the live file is detected by a dev/inode/size re-check after collection and fails', () => {
    const r = rig([row(END)]); r.write(r.path + '.1', [row(START)]);
    let rotated = false;
    const io = { ...fs, readSync: (...args) => {
      const result = fs.readSync(...args);
      if (!rotated) { rotated = true; fs.renameSync(r.path, r.path + '.1'); r.write(r.path, [row(END)]); }
      return result; } };
    expect(r.check({ fs: io })).toMatchObject({ code: 2, reason: 'ledger-changed-during-read' });
  });
  it('oversized input refuses proof and names the operator fallback', () => {
    const r = rig([row(START), row(END)]);
    expect(r.check({ maxBytes: 4 })).toMatchObject({ code: 2, reason: 'ledger-oversize; archive a stable bounded window and retry' });
  });
  it('missing window end evidence fails coverage and malformed timestamps fail parsing', () => {
    expect(rig([row(START)]).check()).toMatchObject({ code: 1, coverage: false });
    expect(rig([row(START), row('garbage'), row(END)]).check()).toMatchObject({ code: 1, unparsed: 1 });
  });
});


it('an empty oldest rotation cannot establish coverage using the newer file', () => {
  const r = rig([row(START), row(END)]); r.write(r.path + '.1', []);
  expect(r.check()).toMatchObject({ code: 1, coverage: false });
});


it('malformed CLI numeric assignments and non-UTC windows refuse proof', () => {
  const r = rig([row(START), row(END)]); const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    expect(main(['--caller', caller, '--start', START, '--end', END, '--min=1=ignored', r.path])).toBe(2);
    expect(r.check({ start: '2026-11-26T19:30:00+00:00' })).toMatchObject({ code: 2, reason: 'invalid-ledger-window' });
  } finally { log.mockRestore(); }
});
