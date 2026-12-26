/**
 * @file scripts/lib/trim-log.mjs
 * @description Keeps a line log bounded. A file over `maxBytes` is cut to its newest whole lines, at most half that
 *   size, through a temporary file and a rename. Only the end of the file is read. A last line with no line break is
 *   left out, so the next append starts on a line of its own. The temporary file is made in a new folder beside the
 *   log that only its owner can open, so what a stopped process leaves there is closed to other users. The
 *   temporary file never has a permission bit the old log lacks, and holds the old log's nine permission bits before the rename. If its owner or group is not the old
 *   log's, it keeps only the owner's read and write bits. A link or anything but a regular file is left alone. Never
 *   throws: on any error, and on a failed rename, the old file stays as it was. The temporary file and its folder are
 *   removed.
 *   There is no lock. The log is looked at again before the temporary file gets any group or other bit, and once more
 *   right before the rename; the trim is given up when its size, its rights, its owner or group, or the file under
 *   its name has changed. A line added between that look and the rename is lost, and so is one that a writer
 *   which opened the log before the rename adds after it.
 *   Only verify-lane's writer of the run log uses this; heavy-admission trims its own writes of that log in place.
 */
import { chmodSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdtempSync, openSync, readSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The last `length` bytes of an open file of `size` bytes; throws when the file ends before they have all arrived. */
function readEnd(fd, size, length) {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const count = readSync(fd, buffer, filled, length - filled, size - length + filled);
    if (count === 0) throw new Error('short file');
    filled += count;
  }
  return buffer;
}

export function trimLog(file, maxBytes, { rename = renameSync } = {}) {
  let source;
  let target;
  let temporary;
  let folder;
  try {
    const named = lstatSync(file);
    if (!named.isFile() || named.size <= maxBytes) return;
    // No link is followed, and a pipe put under the name since the look above does not block the open.
    source = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const old = fstatSync(source);
    if (!old.isFile() || old.size <= maxBytes) return;
    const tail = readEnd(source, old.size, Math.floor(maxBytes / 2));
    const firstBreak = tail.indexOf(10); // the slice may start inside a line
    const kept = firstBreak < 0 ? tail.subarray(0, 0) : tail.subarray(firstBreak + 1, tail.lastIndexOf(10) + 1);
    const rights = old.mode & 0o777;
    folder = mkdtempSync(`${file}.tmp-`);
    // Owner only, whatever the umask. A set-group bit taken from the parent stays, so the file gets the same group.
    chmodSync(folder, (lstatSync(folder).mode & 0o7000) | 0o700);
    temporary = join(folder, 'new.tmp');
    target = openSync(temporary, 'wx', rights & 0o600);
    writeFileSync(target, kept);
    const made = fstatSync(target);
    const changed = () => {
      const now = lstatSync(file);
      return ['dev', 'ino', 'size', 'mode', 'uid', 'gid'].some((key) => now[key] !== old[key]);
    };
    // Group and other bits come last: only after a look at the log, and with one more look before the rename.
    fchmodSync(target, rights & 0o600);
    if (changed()) return;
    if (made.uid === old.uid && made.gid === old.gid) fchmodSync(target, rights);
    if (changed()) return;
    rename(temporary, file);
  } catch { /* the old log stays */ } finally {
    for (const fd of [source, target]) {
      try { if (fd !== undefined) closeSync(fd); } catch { /* nothing more to do */ }
    }
    try { if (temporary) rmSync(temporary, { force: true }); } catch { /* nothing more to do */ }
    try { if (folder) rmdirSync(folder); } catch { /* nothing more to do */ }
  }
}
