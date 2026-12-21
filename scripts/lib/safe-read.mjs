/**
 * Synchronous, capped regular-file reads on local filesystems.
 * O_NONBLOCK avoids FIFO-open waits; regular-file I/O has no wall-clock bound.
 * O_NOFOLLOW protects only the final component, not symlinks in parent directories.
 * Invalid arguments and refused objects throw coded errors; native errors retain identity.
 */
import fs from 'node:fs';

export const SAFE_READ_DEFAULT_MAX = 1048576;
export const SAFE_READ_MAX_CAP = 1073741824;
const failure = (code, message, Kind = Error) => Object.assign(new Kind(message), { code });

/** Refuse platforms without either protection; never substitute a plain open. */
export function resolveSafeReadFlags(constants) {
  if (['O_RDONLY', 'O_NONBLOCK', 'O_NOFOLLOW'].some(key => typeof constants?.[key] !== 'number')) {
    throw failure('ENOTSUP', 'Required safe-read flags unavailable; use a supported local filesystem/platform');
  }
  return constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;
}

/**
 * Return UTF-8 text by default, or a Buffer for encoding:null.
 * opts accepts only maxBytes (1..SAFE_READ_MAX_CAP) and a Buffer-supported encoding.
 * One sentinel byte beyond maxBytes may be read to detect growth after fstat.
 */
export function safeReadFileSync(path, opts) {
  const invalid = message => failure('ERR_INVALID_ARG_VALUE', message, TypeError);
  if (typeof path !== 'string' || path.length === 0 || path.includes('\0')) {
    throw invalid('path must be a non-empty string without NUL bytes');
  }
  if (opts !== undefined && (opts === null || typeof opts !== 'object'
    || ![Object.prototype, null].includes(Object.getPrototypeOf(opts))
    || Reflect.ownKeys(opts).some(key => key !== 'maxBytes' && key !== 'encoding'))) {
    throw invalid('opts must be a plain object containing only maxBytes and encoding');
  }
  const suppliedMax = opts && Object.hasOwn(opts, 'maxBytes') ? opts.maxBytes : undefined;
  const suppliedEncoding = opts && Object.hasOwn(opts, 'encoding') ? opts.encoding : undefined;
  const maxBytes = suppliedMax === undefined ? SAFE_READ_DEFAULT_MAX : suppliedMax;
  const encoding = suppliedEncoding === undefined ? 'utf8' : suppliedEncoding;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > SAFE_READ_MAX_CAP) {
    throw invalid('maxBytes must be a safe integer between 1 and SAFE_READ_MAX_CAP');
  }
  if (encoding !== null && (typeof encoding !== 'string' || !Buffer.isEncoding(encoding))) {
    throw invalid('encoding must be null or a Buffer-supported encoding');
  }
  const flags = resolveSafeReadFlags(fs.constants);
  const fd = fs.openSync(path, flags);
  let failed = false;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw failure('ENOTREG', 'Safe read requires a regular file; inspect the path');
    const tooLarge = () => failure('EFBIG', 'File exceeds maxBytes; inspect it or explicitly choose a larger cap');
    if (stat.size > maxBytes) throw tooLarge();
    const buffer = Buffer.alloc(maxBytes + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const count = fs.readSync(fd, buffer, bytes, buffer.length - bytes, bytes);
      if (count === 0) break;
      bytes += count;
    }
    if (bytes > maxBytes) throw tooLarge();
    const content = buffer.subarray(0, bytes);
    return encoding === null ? content : content.toString(encoding);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try { fs.closeSync(fd); }
    catch (error) {
      // Preserve an earlier failure, but a lone close failure must prevent returning content.
      if (!failed) throw error;
    }
  }
}
