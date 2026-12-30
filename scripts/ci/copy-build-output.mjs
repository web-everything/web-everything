#!/usr/bin/env node
// Copies what the locked build handed out, after its containers are gone. Plain Node, no dependencies, run from a
// checkout the build never saw.
//
//   node scripts/ci/copy-build-output.mjs site <output> <new folder>      the built site
//   node scripts/ci/copy-build-output.mjs images <output> <folder>        the screenshots: PNG files, one level
//
// Only folders and regular files are taken. A refusal ends the job. No file name and no content is ever printed.
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, realpathSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIB = 1024 * 1024;
export const LIMITS = Object.freeze({ entries: 100_000, fileBytes: 100 * MIB, totalBytes: 2048 * MIB, depth: 32 });

// Names Cloudflare reads as settings or code, in any letter case and at any depth. What the site needs of these comes
// from the clean checkout.
export const STEERING_NAMES = Object.freeze(['_headers', '_redirects', '_worker.js', '_routes.json', '.assetsignore', '.wrangler']);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export class Refused extends Error {}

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

export function copyOutput(mode, from, to, limits = LIMITS) {
  const images = mode === 'images';
  if (!images && mode !== 'site') throw new Refused('an unknown kind of output');
  const source = resolve(from);
  const target = resolve(to);
  if (!lstatSync(source).isDirectory()) throw new Refused('the output is not a folder (a link is not one)');
  const there = statOrNone(target);
  if (there && !images) throw new Refused('the target folder is there already');
  if (there && !there.isDirectory()) throw new Refused('the target is not a folder');
  if (!there) mkdirSync(target);
  let entries = 0;
  let bytes = 0;
  const walk = (dir, into, depth) => {
    for (const name of readdirSync(dir)) {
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
        if (images && !/^[A-Za-z0-9][\w.-]*\.png$/.test(name)) throw new Refused('a file that is not a screenshot');
        const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const open = fstatSync(fd);
          if (!open.isFile()) throw new Refused('a link or a special file');
          if (open.size > limits.fileBytes) throw new Refused('a file that is too large');
          bytes += open.size;
          if (bytes > limits.totalBytes) throw new Refused('too many bytes in all');
          const data = readFileSync(fd);
          if (images && !data.subarray(0, PNG.length).equals(PNG)) throw new Refused('a file that is not a screenshot');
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
