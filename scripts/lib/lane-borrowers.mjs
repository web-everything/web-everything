/**
 * @file scripts/lib/lane-borrowers.mjs
 * @description Which copies still borrow from a lane? A copy made with `git clone --shared` or `--reference`, a linked
 * worktree or a `node_modules` link breaks the moment the lane it points at is deleted. Git keeps no list of such
 * copies, so `lane-pool.mjs trim` and `remove` look for them here, in the KNOWN places only:
 *   - the review folders: direct children of the temp folder named `rev<PR>.…` or holding `.we-probe.json`;
 *   - the lanes of every pool, and the daemons' clones that lie in the pool folders;
 *   - the checkouts next to the pools: more daemons' clones and the main checkouts;
 *   - the linked worktrees each lane itself lists, wherever they are.
 *
 * ONE RULE: whatever cannot be read, understood or finished in time gives `ok: false`, and the caller keeps every
 * lane. Only something that is not there (any more) counts as nothing.
 *
 * A copy names a lane when the path text says so, or when a folder on that path IS the lane (same device and file
 * number): one folder can have two paths that no `realpath` joins, as with macOS's `/System/Volumes/Data` alias.
 *
 * Not seen: a mount that shows only a folder below a lane under another path; a copy in any other place (a session's
 * scratch folder, a subfolder of a checkout's own subfolder); a link
 * deeper inside a real `node_modules` than one package; a link inside a git folder other than `objects`; a link of
 * another name that reaches a lane only through a second link; a process that borrows through its environment or only
 * has its working folder in the lane; a review folder that is a link and known only by its `.we-probe.json`.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { parseGitAlternates } from './lane-git-diet-cleanup.mjs';
import { isUnderTest } from './under-test.mjs';

export const BORROWER_LOOK_MS = 5 * 60_000;
/** `LANE_POOL_BORROWER_LOOK_MS` can only shorten the limit: a shorter look keeps lanes, a longer one could run into
 *  the 30 minutes after which the scheduled trim is killed. */
export const borrowerLookLimitMs = (env = process.env) => {
  const raw = env.LANE_POOL_BORROWER_LOOK_MS;
  return raw && /^\d+$/.test(raw) ? Math.min(Number(raw), BORROWER_LOOK_MS) : BORROWER_LOOK_MS;
};

const NOT_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']); // a link that loops leads nowhere
const ifThere = (read) => { try { return read(); } catch (error) { if (NOT_THERE.has(error.code)) return null; throw error; } };
const inside = (path, dir) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : `${dir}${sep}`);
const CLOSED = new Set(['EACCES', 'EPERM', 'ENAMETOOLONG', 'EBADF']); // EBADF: a link into /dev/fd

/** A git file's content; `null`: not there. A pipe or a device is never read, as that could block for ever. It is
 *  opened without waiting and the open file is checked, so nothing can take its place in between. */
function plainFile(path) { // not `git…`: the push-gate lint reads such a call as a possible push
  const fd = ifThere(() => openSync(path, constants.O_RDONLY | constants.O_NONBLOCK));
  if (fd === null) return null;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 2 ** 20) throw new Error('git data that is not an ordinary file of at most 1 MiB; inspect it before retrying');
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

/** The path with every link resolved. A last part that does not exist stays as written. */
function canonical(path) {
  const rest = [];
  for (let p = path; ; p = dirname(p)) {
    const real = ifThere(() => realpathSync.native(p));
    if (real) return join(real, ...rest);
    if (dirname(p) === p) return path;
    rest.unshift(basename(p));
  }
}

/** Where the known places are. A test's made-up pool in the temp folder has its own: the folder around that pool, or
 *  only the pool if it lies directly in the temp folder. */
export function borrowerPlaces(poolRoot, { env = process.env, tmp = tmpdir() } = {}) {
  const pool = canonical(poolRoot);
  const temp = canonical(tmp);
  if (!isUnderTest(env) || !inside(pool, temp)) return { poolRoot, around: dirname(pool), reviews: canonical('/tmp') }; // /private/tmp on macOS
  const own = dirname(pool) === temp ? pool : dirname(pool);
  return { poolRoot, around: own, reviews: own };
}

/**
 * @param {{lanes: string[], poolRoot: string, around: string, reviews: string, limitMs?: number, now?: () => number,
 *   uid?: number, stats?: {stat: typeof statSync, lstat: typeof lstatSync}}} o  `lanes`: the lanes asked about.
 * @returns {{ok: true, borrowers: Map<string, string[]>, folders: number} | {ok: false, reason: string}}
 */
export function findLaneBorrowers({ lanes, poolRoot, around, reviews, limitMs = BORROWER_LOOK_MS, now = Date.now, uid = process.getuid?.(), stats = { stat: statSync, lstat: lstatSync } }) {
  const start = now();
  const borrowers = new Map(lanes.map((lane) => [lane, []]));
  let folders = 0;
  let at = '';
  try {
    if (!Number.isFinite(limitMs) || limitMs < 0 || limitMs > BORROWER_LOOK_MS) throw new Error('invalid borrower look limit; inspect configuration before retrying');
    const checkTime = () => {
      const elapsed = now() - start;
      if (!Number.isFinite(elapsed) || elapsed < 0) throw new Error('unreadable borrower look clock; inspect the clock before retrying');
      if (elapsed > limitMs || limitMs === 0) throw new Error(`not finished after ${Math.round(limitMs / 1000)} s; inspect the named place before retrying`);
    };
    // Which folder a path is, however it is spelled; `null`: not there. `followed` reads what a link leads to, the
    // other one the link itself.
    const reader = (stat) => {
      const seen = new Map();
      return (path) => {
        if (!seen.has(path)) {
          const s = ifThere(() => stat(path, { bigint: true }));
          seen.set(path, s ? `${s.dev}:${s.ino}` : null);
        }
        return seen.get(path);
      };
    };
    const followed = reader(stats.stat);
    const itself = reader(stats.lstat);
    // The folders a path goes through, itself included. In doubt the look fails, except where `shut` allows a part
    // that may not be read: that part is then no match by identity.
    const above = (path, idOf, shut = false) => {
      const ids = new Set();
      for (let p = path; ; p = dirname(p)) {
        try { ids.add(idOf(p)); } catch (error) { if (!shut || !CLOSED.has(error.code)) throw error; }
        if (dirname(p) === p) return ids;
      }
    };
    const names = lanes.map((lane) => ({ lane, paths: [...new Set([resolve(lane), canonical(resolve(lane))])], id: followed(resolve(lane)) }));
    const note = (copy, target, forms = [...passed(target), canonical(target)], shut = false) => {
      const through = new Set(forms.flatMap((f) => [...above(f, followed, shut)]));
      let own; // read only when needed. A copy that is a link into the lane is not the lane's own: the link is read.
      for (const { lane, paths, id } of names) {
        if (!forms.some((f) => paths.some((p) => inside(f, p))) && !(id && through.has(id))) continue;
        if (paths.some((p) => inside(copy, p)) || (id && (own ??= above(copy, itself)).has(id))) continue; // the lane's own links to itself
        if (!borrowers.get(lane).includes(copy)) borrowers.get(lane).push(copy);
      }
    };
    const list = (dir) => {
      at = dir;
      checkTime();
      folders++;
      return ifThere(() => readdirSync(dir, { withFileTypes: true })) || [];
    };
    // The path a link or a git file names. It is not tidied as text before it is followed: behind a link, `..` steps
    // back from where that link leads.
    const named = (from, text) => (isAbsolute(text) ? text : `${from}${sep}${text}`);
    // What a look-up of a path passes, walked part by part as the system does, each link followed where it is met (also
    // in the middle, or before a last slash): removing a lane at any of these breaks the path.
    const passed = (path) => {
      const seen = [resolve(path)];
      let dir = parse(path).root;
      const todo = path.split(sep).filter(Boolean);
      for (let links = 0; todo.length;) {
        const part = todo.shift();
        if (part === '.') continue;
        if (part === '..') { seen.push(dir); dir = dirname(dir); continue; }
        const next = join(dir, part);
        const text = there(next)?.isSymbolicLink() ? ifThere(() => readlinkSync(next)) : null;
        if (text === null) { dir = next; continue; }
        if (++links > 40) break; // the system gives up too
        seen.push(next);
        if (isAbsolute(text)) dir = parse(text).root;
        todo.unshift(...text.split(sep).filter(Boolean));
      }
      seen.push(dir);
      return seen;
    };
    // Follow it to the end and note where it leads, what it says and what it passes through.
    const follow = (copy, path) => {
      const real = canonical(path);
      note(copy, real, [...passed(path), real]);
      return real;
    };
    // Follow a store's alternates to the end: a store in another place can itself borrow from a lane.
    const store = (copy, objects) => {
      note(copy, objects); // the folder itself can be a link into a lane
      const chain = new Set([canonical(objects)]);
      for (const from of chain) {
        at = from;
        checkTime();
        note(copy, join(from, 'info', 'alternates')); // the file, too, can be a link into a lane
        const text = plainFile(join(from, 'info', 'alternates'));
        for (const line of text ? parseGitAlternates(text) : []) {
          checkTime(); // one file can hold very many lines
          const path = named(from, line);
          chain.add(follow(copy, path));
          chain.add(canonical(resolve(path))); // also the store the tidied text names
        }
      }
    };
    const inspectObjectDirectory = (copy, dir) => {
      note(copy, dir);
      store(copy, join(dir, 'objects'));
      const common = plainFile(join(dir, 'commondir'))?.toString('utf8');
      if (common === undefined) return;
      if (!/^[^\r\n\0]+\r?\n?$/.test(common)) throw new Error('a commondir file that names no git folder');
      store(copy, join(follow(copy, named(canonical(dir), common.replace(/\r?\n$/, ''))), 'objects'));
    };
    // A copy's `.git`: a git folder, or a file that names one, either of them perhaps behind a link. Git reads a
    // relative name from the folder that holds `.git`, also when `.git` is a link to a file elsewhere.
    const dotGit = (copy, path) => {
      const stat = ifThere(() => statSync(path));
      if (!stat) return; // a link that leads nowhere
      if (stat.isDirectory()) return inspectObjectDirectory(copy, path);
      if (!stat.isFile()) return; // a device or a pipe: git cannot use it, and reading it could hang
      const text = plainFile(path)?.toString('utf8');
      if (text === undefined) return;
      const gitdir = /^gitdir: ([^\r\n]+)[\r\n]*$/.exec(text)?.[1]; // git drops every line end at the end
      if (gitdir === undefined) throw new Error('a .git file that names no git folder');
      inspectObjectDirectory(copy, follow(copy, named(copy, gitdir)));
    };
    // Links that carry packages or git data are followed to their end. Any other link (test folders are full of links
    // to system tools) counts only if it names a lane itself.
    const link = (path, toEnd = true) => {
      const text = ifThere(() => readlinkSync(path));
      if (text === null) return;
      const target = named(dirname(path), text);
      if (toEnd) follow(path, target);
      else note(path, resolve(target), [resolve(target)], true);
    };
    // Installed packages: the links, one level deep and in scopes, not what is inside a package.
    const packages = (dir) => {
      for (const entry of list(dir)) {
        if (entry.isSymbolicLink()) link(join(dir, entry.name));
        else if (entry.isDirectory() && entry.name.startsWith('@')) packages(join(dir, entry.name));
      }
    };
    const there = (path) => ifThere(() => stats.lstat(path));
    // A copy (a checkout, a bare store, a package) is not searched as a whole. Of its folders, only those that are
    // copies themselves are looked at. Any other folder is searched completely, and so is a review folder (`whole`),
    // whatever lies in its root. The real path is used from the start: relative links are read from there.
    const look = (place, whole = false) => {
      at = place;
      // A place that is itself a link borrows what it leads to. Asked before the path is resolved: behind it, a lane's
      // files would all pass as the lane's own.
      if (there(place)?.isSymbolicLink()) link(place);
      const top = canonical(place);
      const todo = [top];
      while (todo.length) {
        const dir = todo.pop();
        const entries = list(dir);
        const has = new Set(entries.map((e) => e.name));
        const bare = has.has('HEAD') && has.has('objects');
        if (bare) inspectObjectDirectory(dir, dir);
        const copy = !(whole && dir === top) && (bare || has.has('.git') || has.has('package.json'));
        for (const entry of entries) {
          const path = join(dir, entry.name);
          at = path;
          if (entry.isSymbolicLink()) link(path, entry.name === '.git' || entry.name === 'node_modules');
          if (entry.name === '.git') dotGit(dir, path);
          else if (entry.isDirectory()) {
            if (entry.name === 'node_modules') packages(path);
            else if (!copy || there(join(path, '.git')) || there(join(path, 'node_modules'))) todo.push(path);
          }
        }
      }
    };

    for (const lane of lanes) {
      const admin = join(canonical(lane), '.git', 'worktrees');
      for (const { name } of list(admin)) {
        at = join(admin, name);
        const text = plainFile(join(admin, name, 'gitdir'))?.toString('utf8');
        if (text === undefined) continue;
        if (!/^[^\r\n\0]+\r?\n?$/.test(text)) throw new Error('a worktree gitdir file that names no folder');
        const listed = dirname(named(join(admin, name), text.replace(/\r?\n$/, '')));
        const copy = canonical(listed);
        if (!there(copy)) continue;
        note(copy, lane);
        follow(resolve(listed), listed); // the listed path can itself go through a lane, as in `look`
      }
    }
    // Lanes and other checkouts below `dir`, `deep` levels down.
    const checkouts = (dir, deep) => {
      for (const entry of list(dir)) {
        const path = join(dir, entry.name);
        const lane = /^lane-\d+$/.test(entry.name);
        at = path;
        if (entry.isSymbolicLink()) link(path, false); // also one to a folder below a lane, which holds no `.git`
        if (lane || there(join(path, '.git'))) look(path);
        if (deep && !lane && !entry.isFile()) checkouts(path, deep - 1);
      }
    };
    checkouts(poolRoot, 2); // <pool>/lane-1, <pool>/code, <pool>/<name>/code
    checkouts(around, 0);
    for (const entry of list(reviews)) {
      const dir = join(reviews, entry.name);
      // A link counts too when it has a review folder's name.
      const linked = entry.isSymbolicLink() && /^rev\d+\./.test(entry.name);
      if (!entry.isDirectory() && !linked) continue;
      at = dir;
      // Reviewers run as this user, so a folder of another user is not a review folder.
      const stat = there(dir);
      if (!stat || (uid !== undefined && stat.uid !== uid)) continue;
      if (linked) link(dir); // also one that ends at a file
      if (linked && !ifThere(() => stats.stat(dir))?.isDirectory()) continue;
      if (/^rev\d+\./.test(entry.name) || there(join(dir, '.we-probe.json'))) look(dir, true);
    }
    checkTime(); // the last folder counts too
    return { ok: true, borrowers, folders };
  } catch (error) {
    return { ok: false, reason: `the look for borrowers failed at ${at || 'its start'}: ${String(error.message).split('\n')[0].slice(0, 300)}` };
  }
}
