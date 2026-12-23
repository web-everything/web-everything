/**
 * @file scripts/lib/__tests__/lane-borrowers.test.mjs
 * @description The look for copies that borrow from a lane, on made-up folders; the real pool is never read.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { borrowerLookLimitMs, borrowerPlaces, BORROWER_LOOK_MS, findLaneBorrowers } from '../lane-borrowers.mjs';
import { scheduledLaneMaintenance } from '../scheduled-lane-maintenance.mjs';

let base, poolRoot, around, reviews, lane, other, review;
const put = (path, text = '') => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
const link = (target, path) => { mkdirSync(join(path, '..'), { recursive: true }); symlinkSync(target, path); };
const look = (o = {}) => findLaneBorrowers({ lanes: [lane, other], poolRoot, around, reviews, now: () => 0, uid: statSync(base).uid, ...o });
const of = (dir, o) => { const r = look(o); expect(r.reason).toBeUndefined(); return r.borrowers.get(dir).sort(); };
const alternates = (copy, line) => put(join(copy, '.git', 'objects', 'info', 'alternates'), `${line}\n`);
let root;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'borrowers-unit-')));
  root = statSync(base).uid === 0;
  around = join(base, 'work');
  poolRoot = join(around, '.lanes');
  reviews = join(base, 'tmp');
  review = join(reviews, 'rev123.abc');
  lane = join(poolRoot, 'one', 'lane-1');
  other = join(poolRoot, 'one', 'lane-10'); // a name that starts like the other one
  for (const l of [lane, other]) { mkdirSync(join(l, '.git', 'objects', 'info'), { recursive: true }); mkdirSync(join(l, 'node_modules', 'a'), { recursive: true }); }
  mkdirSync(review, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('what counts as borrowing', () => {
  it('finds nothing when nobody borrows, and ignores links a lane has to itself', () => {
    link(join(lane, 'node_modules'), join(lane, 'self'));
    expect(of(lane)).toEqual([]);
    expect(of(other)).toEqual([]);
  });

  it('does not mix up lane-1 and lane-10', () => {
    link(join(other, 'node_modules'), join(review, 'node_modules'));
    expect(of(lane)).toEqual([]);
    expect(of(other)).toEqual([join(review, 'node_modules')]);
  });

  it('a node_modules link, one package, a scoped package, and a link through another copy', () => {
    link(join(lane, 'node_modules'), join(review, 'w', 'node_modules'));
    link(join(lane, 'node_modules', 'a'), join(review, 'x', 'node_modules', 'a'));
    link(join(lane, 'node_modules', 'a'), join(review, 'x', 'node_modules', '@s', 'b'));
    link(join(review, 'w', 'node_modules'), join(review, 'y', 'node_modules'));
    expect(of(lane)).toEqual([join(review, 'w', 'node_modules'), join(review, 'x', 'node_modules', '@s', 'b'), join(review, 'x', 'node_modules', 'a'), join(review, 'y', 'node_modules')]);
  });

  it('git data: straight, relative, quoted, and through a store in a place that is not looked at', () => {
    const hidden = join(base, 'elsewhere');
    put(join(hidden, 'objects', 'info', 'alternates'), `${JSON.stringify(join(lane, '.git', 'objects'))}\n`);
    alternates(join(review, 'x'), join(lane, '.git', 'objects'));
    alternates(join(review, 'y'), '../../../../../work/.lanes/one/lane-1/.git/objects');
    alternates(join(review, 'z'), join(hidden, 'objects'));
    expect(of(lane)).toEqual([join(review, 'x'), join(review, 'y'), join(review, 'z')]);
  });

  it('a bare repository, a .git file, a commondir and a .git link', () => {
    put(join(review, 'bare.git', 'HEAD'), 'ref: refs/heads/main\n');
    put(join(review, 'bare.git', 'objects', 'info', 'alternates'), `${join(lane, '.git', 'objects')}\n`);
    put(join(review, 'file', '.git'), `gitdir: ${join(lane, '.git', 'worktrees', 'w')}\n`);
    put(join(review, 'common', '.git', 'commondir'), `${join(lane, '.git')}\n`);
    link(join(lane, '.git'), join(review, 'link', '.git'));
    expect(of(lane)).toEqual([join(review, 'bare.git'), join(review, 'common'), join(review, 'file'), join(review, 'link'), join(review, 'link', '.git')]);
  });

  it("a linked worktree anywhere, through the lane's own list; one inside the lane or already gone does not count", () => {
    const tree = join(base, 'elsewhere');
    put(join(tree, '.git'), 'gitdir: x\n');
    put(join(lane, 'own', '.git'), `gitdir: ${join(lane, '.git', 'worktrees', 'own')}\n`);
    for (const [id, at] of [['w', join(tree, '.git')], ['own', '../../../own/.git'], ['gone', join(base, 'gone', '.git')]]) put(join(lane, '.git', 'worktrees', id, 'gitdir'), `${at}\n`);
    expect(of(lane)).toEqual([tree]);
  });

  it('a store that is itself a link, and relative links in a checkout that is reached through a link', () => {
    link(join(lane, '.git', 'objects'), join(review, 'x', '.git', 'objects'));
    put(join(base, 'elsewhere', '.git', 'HEAD'), 'ref: refs/heads/main\n');
    link(join(base, 'elsewhere'), join(around, 'linked'));
    link('../work/.lanes/one/lane-1/node_modules', join(base, 'elsewhere', 'node_modules'));
    expect(of(lane)).toEqual([join(base, 'elsewhere', 'node_modules'), join(review, 'x')]);
  });

  it('a .git link to a file that names a git folder, also through a second link', () => {
    put(join(base, 'pointer'), `gitdir: ${join(lane, '.git')}\n`);
    link(join(base, 'pointer'), join(base, 'second'));
    link(join(base, 'second'), join(review, 'x', '.git'));
    expect(of(lane)).toEqual([join(review, 'x')]);
  });

  it('a path that steps back with `..` behind a link, as the file system reads it', () => {
    const spare = join(poolRoot, 'one', 'spare');
    mkdirSync(spare);
    for (const copy of ['file', 'common', 'packages']) link(spare, join(review, copy, 'via'));
    put(join(review, 'file', '.git'), 'gitdir: via/../lane-1/.git\n');
    put(join(review, 'common', '.git', 'commondir'), '../via/../lane-1/.git\n');
    link('via/../lane-1/node_modules', join(review, 'packages', 'node_modules'));
    expect(of(lane)).toEqual([join(review, 'common'), join(review, 'file'), join(review, 'packages', 'node_modules')]);
  });

  it('relative alternates and worktree entries that step back with `..` behind a link', () => {
    const spare = join(poolRoot, 'one', 'spare');
    mkdirSync(spare);
    link(spare, join(review, 'x', 'via'));
    alternates(join(review, 'x'), '../../via/../lane-1/.git/objects');
    const tree = join(base, 'elsewhere', 'deep', 'tree');
    put(join(tree, '.git'), 'gitdir: x\n');
    link(join(base, 'elsewhere', 'deep'), join(lane, '.git', 'worktrees', 'w', 'via'));
    put(join(lane, '.git', 'worktrees', 'w', 'gitdir'), 'via/../deep/tree/.git\n');
    expect(of(lane)).toEqual([tree, join(review, 'x')]);
  });

  it('a .git file that ends in several newlines counts; a .git that leads to a device is no doubt', () => {
    put(join(review, 'x', '.git'), `gitdir: ${join(lane, '.git')}\r\n\n`);
    link('/dev/null', join(review, 'y', '.git'));
    expect(of(lane)).toEqual([join(review, 'x')]);
  });

  it('a copy that names the lane through another path', () => {
    link(poolRoot, join(base, 'alias'));
    alternates(join(review, 'x'), join(base, 'alias', 'one', 'lane-1', '.git', 'objects'));
    expect(of(lane)).toEqual([join(review, 'x')]);
  });
});

describe('another spelling of the same folder', () => {
  // Every way a copy can name a lane, and the lane's own worktree recorded the same way.
  const nameIt = (spelled) => {
    const there = spelled(lane);
    link(there, join(review, 'root', 'node_modules', 'web-everything'));
    link(join(there, 'node_modules', 'a'), join(review, 'below', 'node_modules', 'a'));
    alternates(join(review, 'store'), join(there, '.git', 'objects'));
    put(join(review, 'file', '.git'), `gitdir: ${join(there, '.git')}\n`);
    link(there, join(review, 'plain', 'tool')); // a link of another name, not followed
    put(join(lane, 'own', '.git'), 'gitdir: x\n');
    put(join(lane, '.git', 'worktrees', 'own', 'gitdir'), `${join(there, 'own', '.git')}\n`);
    return [join(review, 'below', 'node_modules', 'a'), join(review, 'file'), join(review, 'plain', 'tool'), join(review, 'root', 'node_modules', 'web-everything'), join(review, 'store')];
  };

  it('counts when only the file system knows the two are one folder', () => {
    const alias = join(base, 'alias'); // on no disk: only the reads below know it
    const seen = (path) => (path === alias || path.startsWith(`${alias}/`) ? `${poolRoot}${path.slice(alias.length)}` : path);
    const stats = { stat: (path, o) => statSync(seen(path), o), lstat: (path, o) => lstatSync(seen(path), o) };
    const expected = nameIt((path) => `${alias}${path.slice(poolRoot.length)}`);
    expect(of(lane, { stats })).toEqual(expected);
    expect(of(other, { stats })).toEqual([]);
  });

  it.skipIf(process.platform !== 'darwin')('counts through the /System/Volumes/Data alias of macOS', () => {
    const alias = (path) => `/System/Volumes/Data${path}`;
    const [plain, aliased] = [statSync(lane), statSync(alias(lane))];
    expect([aliased.dev, aliased.ino]).toEqual([plain.dev, plain.ino]);
    const expected = nameIt(alias);
    expect(of(lane)).toEqual(expected);
    expect(of(other)).toEqual([]);
  });
});

describe('where it looks', () => {
  it('in review folders by name or mark, at any depth', () => {
    const marked = join(reviews, 'odd-name');
    put(join(marked, '.we-probe.json'), '{}');
    link(join(lane, 'node_modules'), join(marked, 'a', 'b', 'c', 'node_modules'));
    link(join(lane, 'node_modules'), join(review, 'node_modules')); // named rev<PR>., without the mark
    expect(of(lane)).toEqual([join(marked, 'a', 'b', 'c', 'node_modules'), join(review, 'node_modules')]);
  });

  it('in the lanes of every pool, and in the checkouts next to the pools, one of them a link', () => {
    alternates(join(poolRoot, 'two', 'lane-3'), join(lane, '.git', 'objects'));
    link(join(lane, 'node_modules'), join(other, 'node_modules', 'node_modules'));
    alternates(join(around, 'daemon'), join(lane, '.git', 'objects'));
    alternates(join(base, 'elsewhere'), join(lane, '.git', 'objects'));
    link(join(base, 'elsewhere'), join(around, 'linked'));
    expect(of(lane)).toEqual([join(around, 'daemon'), join(base, 'elsewhere'), join(other, 'node_modules', 'node_modules'), join(poolRoot, 'two', 'lane-3')].sort());
  });

  it("in the daemons' clones inside the pool folders, up to two folders down, and in set-aside lanes", () => {
    const places = [['drain', 'code'], ['drain', 'app', 'code'], ['one', '.quarantine', 'old']].map((p) => join(poolRoot, ...p));
    places.push(join(base, 'disk2', 'lane-1')); // a pool folder that is a link
    link(join(base, 'disk2'), join(poolRoot, 'far'));
    for (const place of places) alternates(place, join(lane, '.git', 'objects'));
    expect(of(lane)).toEqual(places.sort());
  });

  it('in a review folder completely, also when it is a checkout or a package itself', () => {
    put(join(review, 'package.json'), '{}');
    put(join(review, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    alternates(join(review, 'copies', 'x'), join(lane, '.git', 'objects'));
    expect(of(lane)).toEqual([join(review, 'copies', 'x')]);
  });

  it('in a copy inside a checkout; the rest of the checkout is not searched', () => {
    put(join(review, 'c', 'package.json'), '{}');
    link(join(lane, 'node_modules'), join(review, 'c', 'inner', 'node_modules'));
    link(join(lane, 'node_modules'), join(review, 'c', 'src', 'deep', 'node_modules'));
    expect(of(lane)).toEqual([join(review, 'c', 'inner', 'node_modules')]);
  });

  it('in a review folder that is itself a link', () => {
    link(join(lane, 'node_modules'), join(base, 'elsewhere', 'node_modules'));
    link(join(base, 'elsewhere'), join(reviews, 'rev9.linked'));
    link(join(base, 'gone'), join(reviews, 'rev8.dangling'));
    expect(of(lane)).toEqual([join(base, 'elsewhere', 'node_modules')]);
  });

  it.each([
    ['straight at the lane', () => lane],
    ['by a relative path', () => '../work/.lanes/one/lane-1'],
    ['at a folder below the lane', () => join(lane, 'src')],
    ['through a second link', () => { link(lane, join(base, 'second')); return join(base, 'second'); }],
    ['at a link in the lane that leads out again', () => { link(join(base, 'elsewhere'), join(lane, 'out')); return join(lane, 'out'); }],
  ])('a review folder link %s is itself a borrower', (_name, target) => {
    mkdirSync(join(lane, 'src'), { recursive: true });
    mkdirSync(join(base, 'elsewhere'), { recursive: true });
    link(target(), join(reviews, 'rev9.alias'));
    expect(of(lane)).toEqual([join(reviews, 'rev9.alias')]);
  });

  it('a link to a lane among the checkouts and in a pool folder is itself a borrower; a lane that is a link is not', () => {
    mkdirSync(join(lane, '.git'), { recursive: true });
    const copies = [join(around, 'shortcut'), join(poolRoot, 'two', 'lane-4'), join(poolRoot, 'two', 'current')];
    for (const copy of copies) link(lane, copy);
    expect(of(lane)).toEqual([...copies].sort());
    for (const copy of copies) rmSync(copy);
    mkdirSync(join(base, 'disk', '.git'), { recursive: true });
    rmSync(other, { recursive: true, force: true });
    link(join(base, 'disk'), other);
    expect(of(other)).toEqual([]);
  });

  it('a review folder link that only passes through the lane on its way out, or ends at a file in it', () => {
    mkdirSync(join(base, 'elsewhere'), { recursive: true });
    link(join(base, 'elsewhere'), join(lane, 'out'));
    link(join(lane, 'out'), join(base, 'mid'));
    link(join(base, 'mid'), join(reviews, 'rev9.through'));
    put(join(lane, 'file.txt'));
    link(join(lane, 'file.txt'), join(reviews, 'rev9.file'));
    expect(of(lane)).toEqual([join(reviews, 'rev9.file'), join(reviews, 'rev9.through')]);
  });

  it('a link to a folder below a lane, among the checkouts and in a pool folder', () => {
    const copies = [join(around, 'shortcut'), join(poolRoot, 'two', 'tool')];
    mkdirSync(join(lane, 'src'), { recursive: true });
    for (const copy of copies) link(join(lane, 'src'), copy);
    expect(of(lane)).toEqual([...copies].sort());
  });

  it("a linked worktree whose listed folder is a link into the lane", () => {
    const tree = join(base, 'elsewhere');
    mkdirSync(join(lane, 'own'), { recursive: true });
    link(join(lane, 'own'), tree);
    put(join(lane, '.git', 'worktrees', 'w', 'gitdir'), `${join(tree, '.git')}\n`);
    expect(of(lane)).toEqual([tree]);
  });

  it('a link in the lane that any part of a path goes through: in the middle, behind a slash, in a git store', () => {
    const out = join(base, 'elsewhere');
    mkdirSync(join(out, 'sub'), { recursive: true });
    link(out, join(lane, 'out'));
    link(join(lane, 'out'), join(base, 'mid'));
    link(`${join(base, 'mid')}/`, join(reviews, 'rev9.slash'));
    link(join(base, 'mid', 'sub'), join(reviews, 'rev9.parent'));
    link(join(lane, 'out'), join(review, 'store', '.git', 'objects'));
    link(join(base, 'loop-b'), join(review, 'loop', 'node_modules'));
    link(join(review, 'loop', 'node_modules'), join(base, 'loop-b'));
    put(join(lane, 'alternates'));
    link(join(lane, 'alternates'), join(review, 'listed', '.git', 'objects', 'info', 'alternates'));
    expect(of(lane)).toEqual([join(review, 'listed'), join(review, 'store'), join(reviews, 'rev9.parent'), join(reviews, 'rev9.slash')].sort());
  });

  it('a linked worktree listed below a link that goes through the lane', () => {
    const out = join(base, 'elsewhere');
    put(join(out, 'tree', '.git'), 'gitdir: x\n');
    link(out, join(lane, 'out'));
    link(join(lane, 'out'), join(base, 'mid'));
    put(join(lane, '.git', 'worktrees', 'w', 'gitdir'), `${join(base, 'mid', 'tree', '.git')}\n`);
    // Listed at all, it needs the lane's git data; the path it is listed by is a second thing that would break.
    expect(of(lane)).toEqual([join(out, 'tree'), join(base, 'mid', 'tree')].sort());
  });

  it('not in other folders of the temp place', () => {
    link(join(lane, 'node_modules'), join(reviews, 'something', 'node_modules'));
    expect(of(lane)).toEqual([]);
  });

  it("not in another user's folder", () => {
    link(join(lane, 'node_modules'), join(review, 'node_modules'));
    expect(of(lane, { uid: statSync(base).uid + 1 })).toEqual([]);
  });

  it('the places: the workspace around the pool and the temp folder; a test with a made-up pool has its own', () => {
    const tmp = join(base, 'tmp');
    const pool = join(tmp, 'x', 'pool');
    mkdirSync(pool, { recursive: true });
    expect(borrowerPlaces(poolRoot, { env: {}, tmp })).toEqual({ poolRoot, around, reviews: realpathSync('/tmp') });
    expect(borrowerPlaces(pool, { env: {}, tmp }).reviews).toBe(realpathSync('/tmp'));
    expect(borrowerPlaces(poolRoot, { env: { VITEST: 'true' }, tmp }).reviews).toBe(realpathSync('/tmp'));
    expect(borrowerPlaces(pool, { env: { VITEST: 'true' }, tmp })).toEqual({ poolRoot: pool, around: join(tmp, 'x'), reviews: join(tmp, 'x') });
    expect(borrowerPlaces(join(tmp, 'x'), { env: { VITEST: 'true' }, tmp }).around).toBe(join(tmp, 'x'));
  });
});

describe('in doubt there is no answer', () => {
  const doubt = (text, o) => expect(look(o)).toEqual({ ok: false, reason: expect.stringContaining(text) });

  it('past the time limit', () => {
    let t = 0;
    doubt('not finished', { limitMs: 250, now: () => (t += 100) });
  });
  it('past the time limit only in the last folder', () => {
    const empty = { lanes: [], poolRoot: join(base, 'e1'), around: join(base, 'e2'), reviews: join(base, 'e3') };
    const { folders } = look(empty);
    let reads = 0; // one for the start, one for each folder; every later one is past the limit
    doubt('not finished', { ...empty, limitMs: 250, now: () => (reads++ <= folders ? 0 : 1000) });
  });
  it('an alternates chain also consumes the look time limit', () => {
    for (let i = 0; i < 20; i++) put(join(base, `store-${i}`, 'info', 'alternates'), `${join(base, `store-${i + 1}`)}\n`);
    alternates(join(review, 'chain'), join(base, 'store-0'));
    let t = 0;
    doubt('not finished', { limitMs: 15, now: () => t++ });
  });
  it('invalid or oversized limits and unreadable clocks keep every lane', () => {
    for (const limitMs of [NaN, Infinity, -1, BORROWER_LOOK_MS + 1]) doubt('invalid borrower look limit', { limitMs });
    doubt('unreadable borrower look clock', { now: () => NaN });
  });
  it('a malformed common git directory keeps every lane', () => {
    put(join(review, 'x', '.git', 'commondir'), '\n');
    doubt('commondir file that names no git folder');
  });
  it.each(['', '\n', 'a\nb\n'])("a worktree in the lane's own list that names no folder: %j", (text) => {
    put(join(lane, '.git', 'worktrees', 'w', 'gitdir'), text);
    doubt('gitdir file that names no folder');
  });
  // A pipe would block the read for ever. A link to a device stands in for it: it cannot hang the test.
  it.each([
    ['alternates', () => join(review, 'x', '.git', 'objects', 'info', 'alternates')],
    ['commondir', () => join(review, 'x', '.git', 'commondir')],
    ['worktree gitdir', () => join(lane, '.git', 'worktrees', 'w', 'gitdir')],
  ])('git data that is no ordinary file is never read: %s', (_, at) => {
    link('/dev/null', at());
    doubt('not an ordinary file');
  });
  it('git data far larger than git writes is not read', () => {
    alternates(join(review, 'x'), 'x'.repeat(2 ** 20));
    doubt('not an ordinary file');
  });
  it('one long alternates file consumes the look time limit too', () => {
    alternates(join(review, 'x'), Array(200).fill(join(base, 'store')).join('\n'));
    let t = 0;
    doubt('not finished', { limitMs: 100, now: () => t++ });
  });
  it('a plain link whose target cannot be looked up is no doubt', () => {
    const odd = join(base, 'odd'); // as a link to /dev/fd/99 does on macOS
    link(odd, join(review, 'x', 'tool'));
    const stat = (path, o) => { if (path === odd) throw Object.assign(new Error('EBADF'), { code: 'EBADF' }); return statSync(path, o); };
    expect(look({ stats: { stat, lstat: lstatSync } }).ok).toBe(true);
  });
  it('git data that cannot be understood', () => {
    alternates(join(review, 'x'), '"/never closed');
    doubt('alternate');
  });
  it('a .git file that names nothing', () => {
    put(join(review, 'x', '.git'), 'something else\n');
    doubt('names no git folder');
  });
  it('a review folder, a folder in it, or git data that may not be read', ({ skip }) => {
    if (root) skip();
    const inner = join(review, 'inner');
    alternates(join(review, 'x'), join(base, 'nowhere'));
    mkdirSync(inner);
    for (const path of [review, inner, join(review, 'x', '.git', 'objects', 'info', 'alternates')]) {
      chmodSync(path, 0o000);
      try { doubt('EACCES'); } finally { chmodSync(path, 0o700); }
    }
    expect(look().ok).toBe(true);
  });
  it('a node_modules link behind a closed folder; a link of another name there is no doubt', ({ skip }) => {
    if (root) skip();
    const shut = join(base, 'shut');
    mkdirSync(join(shut, 'tool'), { recursive: true });
    link(join(shut, 'tool'), join(review, 'x', 'tool'));
    chmodSync(shut, 0o000);
    try {
      expect(look().ok).toBe(true);
      link(join(shut, 'tool'), join(review, 'x', 'node_modules'));
      doubt('EACCES');
    } finally { chmodSync(shut, 0o700); }
  });
  it('a link that loops or leads nowhere is no doubt', () => {
    link(join(review, 'node_modules'), join(review, 'node_modules'));
    link(join(base, 'gone'), join(review, 'x', 'node_modules'));
    expect(of(lane)).toEqual([]);
  });
  it('the time limit can be shortened, never made longer', () => {
    expect(borrowerLookLimitMs({ LANE_POOL_BORROWER_LOOK_MS: '5' })).toBe(5);
    for (const raw of ['1e3', '-1', '', String(BORROWER_LOOK_MS * 10)]) expect(borrowerLookLimitMs({ LANE_POOL_BORROWER_LOOK_MS: raw })).toBe(BORROWER_LOOK_MS);
    expect(2 * BORROWER_LOOK_MS).toBeLessThan(30 * 60_000 / 2); // two looks fit well into the scheduled job's 30 minutes
  });
});

it('the scheduled trim says so when the look did not finish', () => {
  const lines = [];
  const events = [];
  const poolDir = join(poolRoot, 'one');
  const run = (lookFailed) => scheduledLaneMaintenance({
    root: base, poolDir, nowMs: 1_800_000_000_000, log: (line) => lines.push(line), emitEvent: (event) => events.push(event),
    loadSettings: () => ({ settings: { lanes: { gc: { schedule: 86_400_000 } } } }),
    exec: (cmd) => (cmd === 'du' ? '1\tx\n' : JSON.stringify({ removed: [], lookFailed })),
  });
  expect(run('not finished after 300 s').detail.errors).toEqual(['trim removed nothing: not finished after 300 s']);
  expect(lines.join('\n')).toContain('trim removed nothing: not finished after 300 s');
  expect(events[0].detail.errors).toEqual(['trim removed nothing: not finished after 300 s']);
  rmSync(join(poolDir, '.maintenance-stamp.json'));
  expect(run(null).detail.errors).toEqual([]);
});
