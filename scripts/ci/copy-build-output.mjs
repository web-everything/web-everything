#!/usr/bin/env node
// Copies what the locked build handed out, after its containers are gone. Plain Node, no dependencies, run from a
// checkout the build never saw.
//
//   node scripts/ci/copy-build-output.mjs site <output> <new folder>      the built site
//   node scripts/ci/copy-build-output.mjs images <output> <folder>        the screenshots: PNG files, one level
//
// Only folders and regular files are taken. A screenshot is taken only under the name of a page of
// tests/visual/pages.json in this program's own checkout, and only as a whole PNG with picture chunks alone.
// A refusal ends the job. No file name and no content is ever printed.
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, opendirSync, openSync, readFileSync, writeFileSync, realpathSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const MIB = 1024 * 1024;
export const LIMITS = Object.freeze({ entries: 100_000, fileBytes: 100 * MIB, totalBytes: 2048 * MIB, depth: 32 });

// Names Cloudflare reads as settings or code, in any letter case and at any depth. What the site needs of these comes
// from the clean checkout.
export const STEERING_NAMES = Object.freeze(['_headers', '_redirects', '_worker.js', '_routes.json', '.assetsignore', '.wrangler']);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHECKOUT = fileURLToPath(new URL('../../', import.meta.url));
const PAGES = join(CHECKOUT, 'tests/visual/pages.json');
// A PNG chunk's checksum (CRC-32). Node's zlib has it only from 22.2 on, and .nvmrc allows every 22.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
const crc32 = data => {
  let value = 0xffffffff;
  for (const byte of data) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
};
const MAX_PIXELS = 64_000_000;
/** Bytes per pixel of the two colour types a screenshot has: RGB and RGBA. */
const CHANNELS = { 2: 3, 6: 4 };
/** The chunks that may stand between the header and the picture data, each once, with its one length. */
const EXTRA_CHUNKS = { sRGB: () => 1, gAMA: () => 4, cHRM: () => 32, pHYs: () => 9, sBIT: channels => channels };

export class Refused extends Error {}

/** The file names the screenshots of the listed pages have. */
export function screenshotNames(pagesFile = PAGES) {
  const { pages } = JSON.parse(readFileSync(pagesFile, 'utf8'));
  return new Set(pages.filter(page => /^[a-z0-9][a-z0-9-]*$/.test(page.name)).map(page => `${page.name}-chromium-linux.png`));
}

/**
 * Whether `data` is one whole PNG and nothing more: known chunks with right lengths and checksums, picture data that
 * fills the stated size exactly, and the end mark as the last bytes. Text chunks are not among the known ones.
 */
export function isWholePng(data) {
  if (!data.subarray(0, PNG.length).equals(PNG)) return false;
  let header;
  let ended = false;
  let dataDone = false;
  const seen = new Set();
  const picture = [];
  let at = PNG.length;
  while (at < data.length) {
    if (ended || at + 12 > data.length) return false;
    const length = data.readUInt32BE(at);
    const next = at + 12 + length;
    if (next > data.length || crc32(data.subarray(at + 4, next - 4)) !== data.readUInt32BE(next - 4)) return false;
    const type = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, next - 4);
    if (!header) {
      if (type !== 'IHDR' || length !== 13) return false;
      header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), channels: CHANNELS[body[9]] };
      // Eight bits a channel, the one compression and filter method, not interlaced.
      if (!header.channels || body[8] !== 8 || body[10] || body[11] || body[12]) return false;
      if (!header.width || !header.height || header.width * header.height > MAX_PIXELS) return false;
    } else if (type === 'IDAT') {
      if (dataDone) return false;
      picture.push(body);
    } else {
      if (picture.length) dataDone = true;
      if (type === 'IEND') {
        if (length) return false;
        ended = true;
      } else {
        if (!Object.hasOwn(EXTRA_CHUNKS, type) || seen.has(type) || picture.length) return false;
        if (length !== EXTRA_CHUNKS[type](header.channels)) return false;
        seen.add(type);
      }
    }
    at = next;
  }
  if (!ended || !picture.length) return false;
  const row = 1 + header.width * header.channels;
  const packed = Buffer.concat(picture);
  try {
    const { buffer, engine } = inflateSync(packed, { info: true, maxOutputLength: row * header.height });
    if (engine.bytesWritten !== packed.length || buffer.length !== row * header.height) return false;
    for (let line = 0; line < buffer.length; line += row) if (buffer[line] > 4) return false;
  } catch {
    return false;
  }
  return true;
}

/** Why a name is not taken, or null. */
export function refusedName(name) {
  // eslint-disable-next-line no-control-regex
  if (name === '' || name === '.' || name === '..' || /[\\/\u0000-\u001f\u007f]/.test(name)) return 'a name that is not a plain file name';
  const low = name.toLowerCase();
  if (STEERING_NAMES.includes(low) || low.startsWith('wrangler.')) return 'a name that steers Cloudflare';
  return null;
}

const statOrNone = path => {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
};

const realOrNone = path => {
  try {
    return realpathSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
};

/**
 * Refuses a link on the way from this program's checkout to `target`. The folders `target` shares with the checkout,
 * told by their real paths, may be reached through links; no folder after them may be one.
 */
function refuseLinksTo(target) {
  const checkout = realpathSync(CHECKOUT);
  const [start, ...names] = target.split(sep);
  let path = start || sep;
  let shared = realpathSync(path);
  let apart = false;
  for (const name of names.filter(Boolean)) {
    path = join(path, name);
    if (!apart) {
      const real = realOrNone(path);
      // Shared as long as each step leads further down the checkout's own real path.
      if (real && real.length > shared.length && `${checkout}${sep}`.startsWith(`${real}${sep}`)) {
        shared = real;
        continue;
      }
      apart = true;
    }
    if (statOrNone(path)?.isSymbolicLink()) throw new Refused('a link on the way to the screenshot folder');
  }
}

export function copyOutput(mode, from, to, limits = LIMITS) {
  const images = mode === 'images';
  if (!images && mode !== 'site') throw new Refused('an unknown kind of output');
  const source = resolve(from);
  const target = resolve(to);
  if (!lstatSync(source).isDirectory()) throw new Refused('the output is not a folder (a link is not one)');
  const there = statOrNone(target);
  if (there && !images) throw new Refused('the target folder is there already');
  if (there && !there.isDirectory()) throw new Refused('the target is not a folder');
  if (images) refuseLinksTo(target);
  if (!there) mkdirSync(target);
  const known = images ? screenshotNames() : undefined;
  let entries = 0;
  let bytes = 0;
  // One name at a time, so that no folder is listed whole before the count is checked.
  function* namesIn(dir) {
    const folder = opendirSync(dir);
    try {
      for (let entry = folder.readSync(); entry !== null; entry = folder.readSync()) yield entry.name;
    } finally {
      folder.closeSync();
    }
  }
  const walk = (dir, into, depth) => {
    for (const name of namesIn(dir)) {
      const why = refusedName(name);
      if (why) throw new Refused(why);
      if (++entries > limits.entries) throw new Refused('too many files and folders');
      const path = join(dir, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        if (images) throw new Refused('a folder among the screenshots');
        if (depth >= limits.depth) throw new Refused('folders too deep');
        mkdirSync(join(into, name));
        walk(path, join(into, name), depth + 1);
      } else if (stat.isFile()) {
        if (images && !known.has(name)) throw new Refused('a file that is not a screenshot');
        const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const open = fstatSync(fd);
          if (!open.isFile()) throw new Refused('a link or a special file');
          if (open.size > limits.fileBytes) throw new Refused('a file that is too large');
          bytes += open.size;
          if (bytes > limits.totalBytes) throw new Refused('too many bytes in all');
          const data = readFileSync(fd);
          if (images && !isWholePng(data)) throw new Refused('a file that is not a screenshot');
          const destination = join(into, name);
          const old = images ? statOrNone(destination) : undefined;
          if (old && !old.isFile()) throw new Refused('a link or a special file where a screenshot goes');
          writeFileSync(destination, data, { flag: images ? 'w' : 'wx' });
        } finally {
          closeSync(fd);
        }
      } else {
        throw new Refused('a link or a special file');
      }
    }
  };
  walk(source, target, 0);
  return { entries, bytes };
}

export function main(argv = process.argv.slice(2), say = line => console.log(line)) {
  const [mode, from, to, ...extra] = argv;
  if (!mode || !from || !to || extra.length) {
    say('usage: copy-build-output.mjs site|images <output> <target>');
    return 2;
  }
  try {
    const { entries, bytes } = copyOutput(mode, from, to);
    say(`copied ${entries} entries, ${bytes} bytes`);
    return 0;
  } catch (error) {
    // A system error carries a path, and a path of the output is text of the build: only the error code is told.
    say(error instanceof Refused ? `copy refused: ${error.message}` : `copy failed: ${/^[A-Z_]+$/.test(error?.code) ? error.code : 'unknown'}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main();
}
