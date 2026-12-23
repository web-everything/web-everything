#!/usr/bin/env node
/**
 * review-copy.mjs — a PR reviewer's copy of the repository that takes almost no new disk space.
 *
 *   git clone --quiet --shared --no-checkout . "$TMPDIR/tree" && node scripts/review-copy.mjs tree <head commit>
 *
 * Run both from the review lane. The clone holds no files yet and borrows the lane's git objects; this tool fills it.
 * The lane already has nearly every file of the PR's head, so those are block clones (APFS copy-on-write) and only the
 * rest is written. Nothing is fetched and nothing outside the new folder changes.
 *
 * THE LANE IS NOT TRUSTED. Its files may have been changed by another reviewer. The copy starts with an index that knows
 * nothing about any file, so git reads and hashes every one of them against the head commit, IN THE COPY, and writes
 * those that differ. The hash is of the raw bytes, without line-end filters. What the lane looks like, before or after, cannot change what is judged. A later write in the lane
 * or in another copy gets blocks of its own and is never seen here.
 *
 * WHEN BLOCK CLONES FAIL (full disk, another volume, no APFS) git writes the remaining files in full, as a plain clone
 * does, and the last line says so. Every result is also a line in "$TMPDIR/own/copy.log", which judge-spawn repeats in
 * the output of the review run. This tool never overwrites or removes anything.
 *
 * WHY `cp -c` AND NOT `fs.copyFile`: Node 26 on macOS refuses "clone or fail" (ENOSYS), and its "clone if you can" wrote
 * every byte without saying so (measured 2026-12-22). `cp -c` can fall back silently too, but a clone keeps the file time
 * of its source and a copy does not, so each file is checked.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** `<mode> <type or oid> ...\t<path>` records, NUL-separated, of ls-tree and ls-files. */
const records = (text) => text.split('\0').filter(Boolean).map((r) => { const at = r.indexOf('\t'); return [r.slice(0, at).split(' '), r.slice(at + 1)]; });
const look = (path) => lstatSync(path, { throwIfNoEntry: false });

/** Block-clone `files` into the folder `into`. Throws with cp's own words. */
export function cloneInto(files, into) {
  if (process.platform !== 'darwin') throw new Error('no block clones on this system');
  execFileSync('cp', ['-c', ...files, `${into}/`], { encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 24, stdio: ['ignore', 'ignore', 'pipe'] });
}

/** Clone what the lane has with the same content id. Returns the number of real clones and why it stopped, if it did. */
function cloneFromLane({ lane, copy, wanted, inLane, clone }) {
  const folders = new Map();
  for (const [[mode, , oid], path] of wanted) {
    if (!mode.startsWith('100') || inLane.get(path) !== oid || !look(join(lane, path))?.isFile()) continue;
    const batches = folders.get(dirname(path)) ?? [{ size: 0, paths: [] }];
    if (batches.at(-1).size > 200_000) batches.push({ size: 0, paths: [] }); // the system takes at most 1 MB of arguments
    batches.at(-1).size += Buffer.byteLength(join(lane, path)) + 9; batches.at(-1).paths.push(path);
    folders.set(dirname(path), batches);
  }
  let clones = 0;
  for (const [folder, batches] of folders) for (const { paths } of batches) {
    let failed = null; const before = paths.map((p) => look(join(lane, p))?.mtimeMs);
    try {
      mkdirSync(join(copy, folder), { recursive: true });
      clone(paths.map((p) => join(lane, p)), join(copy, folder));
    } catch (error) { failed = String(error.stderr || error.message).trim().split('\n').at(-1).split(': ').at(-1); }
    // Or the time after: somebody may write in the lane meanwhile. That is no full copy, and the hash below judges the bytes.
    const real = paths.filter((p, i) => { const to = look(join(copy, p)); return to && (to.mtimeMs === before[i] || to.mtimeMs === look(join(lane, p))?.mtimeMs); }).length;
    clones += real;
    if (failed || !real) return { clones, reason: failed || 'files were copied in full, not cloned' };
  }
  return { clones, reason: null };
}

/** Fill the empty clone. Throws when it is not exactly the head commit; what was written so far then stays. */
export function makeReviewCopy({ lane, scratch, name, head, clone = cloneInto, env: outer = process.env }) {
  if (!/^tree2?$/.test(name ?? '')) throw new Error('the name must be tree or tree2');
  if (!/^[0-9a-f]{40}$/.test(head ?? '')) throw new Error('give the full commit, 40 characters');
  if (!scratch || !/^rev\d+\./.test(basename(scratch))) throw new Error('TMPDIR is not the scratch folder of a review');
  const copy = join(scratch, name);
  if (!look(copy)?.isDirectory()) throw new Error(`${name} is not there; run git clone --shared --no-checkout first`);
  if (String(readdirSync(copy)) !== '.git' || look(join(copy, '.git/index'))) throw new Error(`${name} has files already; nothing is overwritten`);
  const started = Date.now();
  const { GIT_DIR: _d, GIT_WORK_TREE: _w, GIT_INDEX_FILE: _i, GIT_OBJECT_DIRECTORY: _o, ...rest } = outer;
  const env = { ...rest, GIT_ALLOW_PROTOCOL: 'file', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  const encoding = 'utf8', timeout = 300_000, maxBuffer = 1 << 28, stdio = ['ignore', 'pipe', 'pipe'];

  // A clone of a shallow lane borrows nothing and lacks a head that no branch names, so the lane's objects are added.
  const objects = resolve(lane, execFileSync('git', ['rev-parse', '--git-path', 'objects'], { cwd: lane, env, encoding, timeout, maxBuffer, stdio }).trim()), borrowed = join(copy, '.git/objects/info/alternates');
  if (!existsSync(borrowed) || !readFileSync(borrowed, 'utf8').split('\n').includes(objects)) appendFileSync(borrowed, `${objects}\n`);
  // The commit gets a name first, so that every git command below is written out in full. Fails when the lane does not hold it.
  execFileSync('git', ['update-ref', '--stdin'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio: ['pipe', 'pipe', 'pipe'], input: `create refs/review/head ${head}\n` });
  execFileSync('git', ['rev-parse', '--quiet', '--verify', 'refs/review/head^{commit}'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio });
  const wanted = records(execFileSync('git', ['ls-tree', '-r', '-z', 'refs/review/head'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio }));
  const inLane = new Map(records(execFileSync('git', ['ls-files', '-s', '-z'], { cwd: lane, env, encoding, timeout, maxBuffer, stdio })).map(([[, oid], path]) => [path, oid]));
  const { clones, reason } = cloneFromLane({ lane, copy, wanted, inLane, clone });

  // An index without any file times: --refresh has to hash every file. Exit 1 only means that some need writing.
  execFileSync('git', ['read-tree', 'refs/review/head'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio });
  // The empty tree as the source of attributes: no filter, the raw bytes count.
  try { execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.attributesFile=/dev/null', 'update-index', '-q', '--refresh'], { cwd: copy, env: { ...env, GIT_ATTR_SOURCE: '4b825dc642cb6eb9a060e54bf8d69288fbee4904' }, encoding, timeout, maxBuffer, stdio }); } catch (error) { if (error.status !== 1) throw error; }
  execFileSync('git', ['checkout', '--quiet', '--force', '--detach', 'refs/review/head'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio });
  const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio }).trim();
  const left = execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '--ignored'], { cwd: copy, env, encoding, timeout, maxBuffer, stdio });
  if (at !== head || left) throw new Error(`the copy is not the head commit: ${at} ${left.slice(0, 300)}`);
  const modules = join(lane, 'node_modules');
  if (existsSync(modules)) symlinkSync(modules, join(copy, 'node_modules'));
  return { copy, files: wanted.length, clones, reason, seconds: (Date.now() - started) / 1000 };
}

/** The one line for the reviewer and for own/copy.log. */
export const copyLine = (name, { files, clones, reason, seconds }) => (reason
  ? `COPY READY, IN FULL ${name}: block clones failed (${reason}) after ${clones} of ${files} files; git wrote the rest, ${seconds.toFixed(1)} s`
  : `COPY READY ${name}: ${files} files, ${clones} block clones, ${files - clones} written, ${seconds.toFixed(1)} s`);

function main([name, head]) {
  const scratch = process.env.TMPDIR ? resolve(process.env.TMPDIR) : '';
  let line, code = 0;
  try {
    line = copyLine(name, makeReviewCopy({ lane: resolve(dirname(fileURLToPath(import.meta.url)), '..'), scratch, name, head }));
  } catch (error) {
    line = `COPY FAILED ${name}: ${String(error.stderr || error.message).trim().replace(/\s+/g, ' ').slice(0, 400)}`; code = 1;
  }
  if (/^rev\d+\./.test(basename(scratch))) {
    try { mkdirSync(join(scratch, 'own'), { recursive: true }); appendFileSync(join(scratch, 'own', 'copy.log'), `${line}\n`); } catch { /* a full disk; the line below still says it */ }
  }
  console.log(line);
  process.exitCode = code;
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(process.argv.slice(2));
