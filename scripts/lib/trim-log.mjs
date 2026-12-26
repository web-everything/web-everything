/**
 * @file scripts/lib/trim-log.mjs
 * @description Keeps a line log bounded. A file over `maxBytes` is cut to its newest whole lines, at most half that
 *   size, through a temporary file and a rename. Never throws, and a failed rename leaves the old file as it was.
 *   There is no lock: a line another process adds during a trim can still be lost. Only verify-lane's writer of the
 *   run log uses this; heavy-admission trims its own writes of that log in place.
 */
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export function trimLog(file, maxBytes, { rename = renameSync } = {}) {
  let temporary;
  try {
    if (statSync(file).size <= maxBytes) return;
    const tail = readFileSync(file).subarray(-Math.floor(maxBytes / 2));
    const firstBreak = tail.indexOf(10); // the slice may start inside a line
    temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(temporary, firstBreak < 0 ? '' : tail.subarray(firstBreak + 1), { flag: 'wx' });
    rename(temporary, file);
  } catch {
    try { if (temporary) rmSync(temporary, { force: true }); } catch { /* nothing more to do */ }
  }
}
