/**
 * @file scripts/lib/lane-salvage.mjs
 * @description SNAPSHOT-THEN-RECLAIM for an abandoned pool lane.
 *
 * WHY. The lane pool starved to ZERO acquirable lanes (2026-09-27, 90-lane WE pool: 16 leased, 74 unleased but
 * dirty). Finished or killed sessions left uncommitted edits, unpushed commits and `.claude/worktrees/*`
 * litter behind. `lane-whois.mjs` rightly refuses to auto-reclaim a lane whose content it cannot prove is
 * already on a remote ref (`finished-needs-review` / `unknown-work`). So those lanes were kept forever, and
 * the review daemon deferred every owed review ("no acquirable lane this tick").
 *
 * Deleting that work is unsafe. Keeping it forever starves the pool. This module is the third option: save
 * everything durably and recoverably FIRST, prove the save, and only then let `lane-pool.mjs reclaim
 * --salvage` reset the lane. The layout matches the operator's manual salvage of 2026-09-26 21:36 ET:
 *
 *   <salvageRoot>/<pool>/<stamp>/lane-N.bundle             git bundle of every salvage ref (minus origin/<branch>)
 *   <salvageRoot>/<pool>/<stamp>/lane-N.uncommitted.patch  `git diff --binary HEAD <wip>` (tracked + untracked)
 *   <salvageRoot>/<pool>/<stamp>/lane-N.unpushed.txt       `git log --oneline origin/<branch>..HEAD`
 *   <salvageRoot>/index.jsonl                              one line per salvaged lane (what, where, why)
 *   refs/salvage/lane-N-<stamp>-head / -wip                 also kept in the lane's own repo
 *
 * Every run makes its OWN `<stamp>` folder (a second run in the same second takes the next free stamp). The patch
 * is written by git straight into its file, so its size is not limited by this process. A run that fails removes
 * that one folder (never another), journals `salvage-failed` once per failure + content, and throws the first
 * error. The same content already saved completely is not saved again: the earlier record is returned.
 *
 * A registered worktree under `<lane>/.claude/worktrees/` (litter from the bg-isolation EnterWorktree episode)
 * is snapshotted the same way (`...-wt-<name>-head/-wip`) into the SAME bundle, then removed with
 * `git worktree remove --force` + `git worktree prune` — never an `rm -rf`.
 *
 * #4273 — an ORDINARY (non-git) file or directory sitting directly under `.claude/worktrees/` WITHOUT ever
 * having been registered via `git worktree add` is invisible to all of the above: it is not a dirty path
 * (`isWorktreeLitterPath` deliberately excludes the whole prefix, on the assumption registered-worktree
 * scanning already covers it) and it is not a registered worktree, so `git clean -fd` deletes it outright on
 * reclaim with nothing ever having captured it. {@link listUnregisteredWorktreeLitter} finds exactly that
 * content (including a file/dir sitting BESIDE a registered worktree, deeper in the tree — the mixed-ancestor
 * case), {@link newestContentMtimeMs} now folds its mtimes into the quiet-period check, and {@link salvageLane}
 * copies each item verbatim (never dereferencing a symlink) into `<prefix>.wt-litter/<relative-path>` —
 * mirroring the original layout under `.claude/worktrees/` exactly, so distinct items can never collide on a
 * shared destination — before the caller's `git clean -fd` runs. The copy is recorded on the salvage record's
 * `litter` array so it is indexed and findable exactly like the bundle/patches are.
 *
 * Recover: `git fetch <bundle> 'refs/salvage/*:refs/salvage/*'` in any WE clone, or `git apply` the patch, or
 * (for `litter` entries) just read/copy back the plain file(s) at each entry's `dest`.
 *
 * PURE CORE / IO SHELL: {@link salvageStamp}, {@link salvageRefNames}, {@link salvageEligibility},
 * {@link parseLsofCwds} and {@link isWorktreeLitterPath} are pure. Everything else shells git/lsof/fs.
 */
import { cachedClaudeAgents } from './claude-agents-cache.mjs';
import { withFileLock } from './atomic-json-file.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync, rmSync, mkdirSync, writeFileSync, appendFileSync, statSync, existsSync, realpathSync,
  readFileSync, readdirSync, lstatSync, copyFileSync, symlinkSync, readlinkSync, constants as fsConstants,
  openSync, readSync, closeSync, fsyncSync, rmdirSync, chmodSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, sep, dirname, relative, basename } from 'node:path';
import { LEASE_FILENAME } from './lane-lease.mjs';
import { laneGitHardeningEnv, hardenLaneGitArgs, laneEnvWithoutOwnFilters, laneFilterDrivers,riskyLaneConfig, scrubGitLocationEnv, redactUrlCredentials, hidingLaneSettings, isRepositoryMode } from './lane-git-hardening.mjs';
import { journalLaneEvent, readLaneJournalTail, laneOfDir, LANE_JOURNAL_MAX_BYTES } from './lane-history.mjs';

/** Env override for where salvage lands; default `~/.claude/lane-salvage` (the operator's manual location). */
export const SALVAGE_DIR_ENV = 'WE_LANE_SALVAGE_DIR';
/** Env override (minutes) for the quiet period: a lane touched more recently than this is never salvaged. */
export const SALVAGE_QUIET_ENV = 'WE_LANE_SALVAGE_QUIET_MIN';
export const DEFAULT_SALVAGE_QUIET_MIN = 30;
export const WORKTREE_LITTER_PREFIX = '.claude/worktrees/';

export function resolveSalvageRoot(env = process.env, home = homedir()) {
  return env[SALVAGE_DIR_ENV] && env[SALVAGE_DIR_ENV].trim() ? env[SALVAGE_DIR_ENV].trim() : join(home, '.claude', 'lane-salvage');
}

export function resolveSalvageQuietMs(env = process.env) {
  const n = Number(env[SALVAGE_QUIET_ENV]);
  return (Number.isFinite(n) && n >= 0 ? n : DEFAULT_SALVAGE_QUIET_MIN) * 60_000;
}

/** PURE: a sortable UTC stamp, `YYYYMMDD-HHMMSS`. */
export function salvageStamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}`;
}

/** PURE: the salvage ref pair for a lane (or one of its worktrees). Same shape as the manual salvage's refs. */
export function salvageRefNames({ lane, stamp, worktree = null }) {
  const safeWt = worktree ? salvageSlug(worktree) : null;
  const base = `refs/salvage/lane-${lane}-${stamp}${safeWt ? `-wt-${safeWt}` : ''}`;
  return { head: `${base}-head`, wip: `${base}-wip` };
}

/** PURE: is a porcelain path worktree litter (handled by the worktree snapshot, never by `git add`)? */
export function isWorktreeLitterPath(p) {
  return String(p || '').replace(/^\.\//, '').startsWith(WORKTREE_LITTER_PREFIX);
}

/**
 * PURE: parse `lsof -d cwd -Fpn` output into `[{pid, cwd}]`.
 * @param {string} text
 */
export function parseLsofCwds(text) {
  const out = [];
  let pid = null;
  for (const line of String(text || '').split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && Number.isInteger(pid)) out.push({ pid, cwd: line.slice(1) });
  }
  return out;
}

/** PURE: the not-finished `claude agents` entries that belong to this lane — the session is one of `sessionIds`,
 *  (supplied only from the current lease), or its cwd is the lane or anywhere inside it (a `.claude/worktrees/<x>` agent counts). An entry with no
 *  state at all is kept: only an explicit terminal state proves a session finished. The ONE match rule shared by
 *  {@link liveAgentInLane} (fail-safe) and whois's stricter `liveWorker` (#4544). */
export function agentsInLane(agents, dir, sessionIds = []) {
  const DONE = new Set(['done', 'failed', 'stopped', 'completed', 'killed']);
  const root = resolve(dir);
  const ids = new Set(sessionIds.filter((id) => typeof id === 'string' && id.trim() && !/^.+:\d+$/.test(id)));
  return (Array.isArray(agents) ? agents : []).filter((a) => {
    if (!a || DONE.has(a.state)) return false;
    const cwd = typeof a.cwd === 'string' && a.cwd.trim() ? resolve(a.cwd) : '';
    return ids.has(a.sessionId) || cwd === root || cwd.startsWith(root + sep);
  });
}

/** Only a CURRENT lease supplies owner identities. Ledger entries are attribution, never ownership.
 * Host:pid fallback slugs are excluded by agentsInLane: a reused pid is not a session identity. */
export function leaseSessionIds(lease) {
  return [lease?.ownerSession, lease?.workerSession, lease?.session];
}

/** PURE: does any not-finished `claude agents` entry belong to this lane? Fail-safe: a merely-listed entry counts. */
export function liveAgentInLane(agents, dir, sessionIds = []) {
  return agentsInLane(agents, dir, sessionIds).length > 0;
}

/** `claude agents --json`, FAIL-CLOSED: `null` when it cannot be read (callers then refuse to salvage). */
export function readAgentsStrict({ exec = execFileSync } = {}) {
  try {
    const parsed = JSON.parse(cachedClaudeAgents({ fetch: () => exec('claude', ['agents', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 }) }));
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

/** PURE: the pids (other than `selfPid`) whose cwd is `dir` or inside it. */
export function pidsWithCwdIn(cwds, dir, selfPid = process.pid) {
  const root = resolve(dir);
  let real = root;
  try { real = realpathSync(root); } catch { /* pure callers pass synthetic paths */ }
  return cwds
    .filter((c) => c.pid !== selfPid && [root, real].some((r) => c.cwd === r || c.cwd.startsWith(r + sep)))
    .map((c) => c.pid);
}

/**
 * PURE: may this lane be salvaged-and-reset automatically right now? Every guard must pass:
 *   - not leased (a live lease means someone is using it),
 *   - no live owner session (`lane-whois.mjs`'s `liveOwner` — a `claude agents` hit),
 *   - no live process has its cwd inside the lane (a shell or agent still sitting there),
 *   - quiet: nothing in the lane changed within `quietMs` (a session mid-edit is never snapshotted under it).
 * @param {{leased:boolean, liveOwner:boolean, livePids:number[], newestMtimeMs:(number|null), nowMs:number, quietMs:number}} f
 * @returns {{eligible:boolean, reason:string}}
 */
export function salvageEligibility({ leased, liveOwner, livePids = [], newestMtimeMs = null, nowMs, quietMs }) {
  if (leased) return { eligible: false, reason: 'lane is leased — never salvaged under a live holder' };
  if (liveOwner) return { eligible: false, reason: 'owning session is still live (claude agents)' };
  if (livePids.length) return { eligible: false, reason: `live process(es) have cwd in the lane: pid ${livePids.join(', ')}` };
  if (Number.isFinite(newestMtimeMs)) {
    // #xl5xhmj — CLAMPED to 0: a file's on-disk mtime can land a few ms AFTER `nowMs` was sampled (ordinary
    // mtime/clock granularity between the write and the later `Date.now()` read — no specific file needs to be
    // implicated for this to happen). An unclamped negative "elapsed" is nonsensical: a NEGATIVE number
    // and a CLAMPED zero read identically (both < any positive `quietMs`) at every quiet period big enough to
    // dwarf a few ms of skew — the real 30-minute production default (`lane-pool.mjs#cmdReclaim` never overrides
    // `quietMs`) among them, so the clamp changes no production verdict there. It matters at `quietMs: 0` — an
    // immediate-reset caller, which today is only THIS ITEM'S OWN test suite
    // (`lane-pool-reclaim.test.mjs`'s `WE_LANE_SALVAGE_QUIET_MIN=0`) — where a negative elapsed would wrongly
    // refuse a lane that is, at a zero threshold, trivially already quiet.
    const elapsedMs = Math.max(0, nowMs - newestMtimeMs);
    if (elapsedMs < quietMs) {
      const mins = Math.round(elapsedMs / 60_000);
      return { eligible: false, reason: `lane content changed ${mins} min ago (< ${Math.round(quietMs / 60_000)} min quiet period)` };
    }
  }
  return { eligible: true, reason: 'unleased, no live owner or process, quiet' };
}

// ── IO shell ────────────────────────────────────────────────────────────────────────────────────────────

const GIT_TIMEOUT_MS = 120_000;
// The salvaged tree's `.git/config` is agent-writable: every call carries the lane hardening pins, and `diff`
// runs no `diff.external` / textconv (PR #5775).
const git = (dir, args, extra = {}) => execFileSync('git', hardenLaneGitArgs(args), {
  cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, timeout: GIT_TIMEOUT_MS, ...extra,
  env: laneGitHardeningEnv(extra.env ?? scrubGitLocationEnv(process.env)),
});

const kept = (dir, why) => new Error(`lane salvage refused: ${why} of ${dir} — nothing saved, nothing reset, the work stays`);

// Every argv below is written out, so that a source scan can read which git command it is, and every call names its
// output limit, so that a source scan can see it.
const READ_MAX = 16 * 1024 * 1024;
const readIn = (dir, extra = {}) => ({
  cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: GIT_TIMEOUT_MS,
  env: laneGitHardeningEnv(scrubGitLocationEnv(process.env)), ...extra,
});

/** `readIn` for a call that reads work tree files and can run before the lane's settings are cleaned. */
const readWithoutOwnFilters = (dir, extra) => {
  const read = readIn(dir, extra);
  return { ...read, env: laneEnvWithoutOwnFilters(dir, read.env) };
};

/** Throw when the listed entries (`<mode> … \t<path>`) hold a gitlink with something in its folder. A path in
 *  `carried` is a nested repository the save copies whole. */
function refuseGitlinks(dir, listing, carried = []) {
  for (const entry of listing.split('\0')) {
    if (!isRepositoryMode(parseInt(entry, 8))) continue;
    const path = entry.slice(entry.indexOf('\t') + 1);
    if (carried.includes(path)) continue;
    let inside = [];
    try { inside = readdirSync(join(dir, path)); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; }
    if (inside.length) throw kept(dir, 'a nested repository is held as a gitlink, which a save does not carry, in the work tree');
  }
}

/** The paths of the nested repositories among listed entries (`<mode> … \t<path>`). */
const nestedPaths = (listing) => listing.split('\0').filter((entry) => isRepositoryMode(parseInt(entry, 8)))
  .map((entry) => entry.slice(entry.indexOf('\t') + 1));

/** Throw when `dir` cannot be saved whole: its settings (local or worktree scope, includes followed) name a filter or
 *  hook program, its work tree is another folder, or its index holds a gitlink. Messages carry no setting name or
 *  value. A caller that cleans settings does so before it calls the save. */
function refuseUnsavable(dir) {
  const read = readIn(dir);
  // The words of LANE_CONFIG_LIST_ARGS.
  const listing = execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'], { ...read, maxBuffer: READ_MAX });
  if (laneFilterDrivers(listing).length) throw kept(dir, 'the git settings name a filter program in the clone');
  if (riskyLaneConfig(listing).some((key) => /^hook\./i.test(key))) throw kept(dir, 'the git settings name a hook program in the clone');
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { ...read, maxBuffer: READ_MAX }).replace(/\n$/, '');
  if (realpathSync(top) !== realpathSync(dir)) throw kept(dir, 'the work tree is another folder than the clone');
  // A save reads what status lists, and the clone may be deleted afterwards.
  if (hidingLaneSettings(listing).length) throw kept(dir, 'the git settings can hide work in the clone');
  refuseGitlinks(dir, execFileSync('git', ['ls-files', '--stage', '-z'], { ...read, maxBuffer: READ_MAX }));
}

/** A path as a message shows it: bounded, with control characters escaped. */
const shown = (path) => JSON.stringify(String(path).slice(0, 200));

/** What is at `path` under `dir`, or `null`. */
function onDisk(dir, path) {
  try { return lstatSync(join(dir, path)); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; }
  return null;
}

/** Is a folder on the way to `path` a link? Git does not look behind one. Ask only for a path that is on disk. */
const behindLink = (dir, path) => realpathSync(dirname(join(dir, path))) !== join(realpathSync(dir), dirname(path));

/** The paths among `entries` (`{path, mode, sha}`, from the index) whose file on disk is not what the index holds:
 *  missing, behind a linked folder (unless `throughLinks`), of another kind, or with other content. Gitlinks are left
 *  to `refuseGitlinks`. */
function notAsIndexed(dir, entries, { throughLinks = false } = {}) {
  const differs = new Set();
  const asked = [];
  for (const { path, mode, sha } of entries) {
    if (mode === '160000') continue;
    const st = onDisk(dir, path);
    if (!st || (!throughLinks && behindLink(dir, path)) || (mode === '120000') !== st.isSymbolicLink()) differs.add(path);
    else if (st.isSymbolicLink()) {
      const found = execFileSync('git', ['hash-object', '--stdin'], { ...readIn(dir, { input: readlinkSync(join(dir, path)) }), maxBuffer: READ_MAX }).trim();
      if (found !== sha) differs.add(path);
    // Names are given to git one to a line. A name with a line break, or one that starts with a quote mark, is not
    // asked about and counts as differing.
    } else if (!st.isFile() || (mode === '100755') !== Boolean(st.mode & 0o100) || /[\r\n]|^"/.test(path)) differs.add(path);
    else asked.push({ path, sha });
  }
  if (asked.length) {
    const found = execFileSync('git', ['hash-object', '--stdin-paths'],
      { ...readWithoutOwnFilters(dir, { input: asked.map((e) => `${e.path}\n`).join('') }), maxBuffer: READ_MAX }).split('\n');
    asked.forEach(({ path, sha }, i) => { if (found[i] !== sha) differs.add(path); });
  }
  return [...differs];
}

/** The paths whose staged content is not on disk. Read from the index and HEAD, not from the status letters. */
function indexOnlyPaths(dir) {
  const fields = execFileSync('git', ['diff-index', '--cached', '--raw', '-z', '--no-abbrev', '--no-renames', '--ita-invisible-in-index', '--diff-filter=du', '--ignore-submodules=dirty', 'HEAD'],
    { ...readIn(dir), maxBuffer: READ_MAX }).split('\0');
  const staged = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [, mode, , sha] = fields[i].split(' ');
    staged.push({ path: fields[i + 1], mode, sha });
  }
  return notAsIndexed(dir, staged);
}

/** The index entries of `dir` by path. */
function indexEntries(dir) {
  return new Map(execFileSync('git', ['ls-files', '--stage', '-z'], { ...readIn(dir), maxBuffer: READ_MAX })
    .split('\0').filter(Boolean).map((entry) => {
      const [mode, sha] = entry.split(' ');
      return [entry.slice(entry.indexOf('\t') + 1), { mode, sha }];
    }));
}

/** A file that git lists as deleted and that is still reached through a linked folder is not in the saved tree: it may
 *  only be there as the index holds it. */
function refuseEditsBehindLinks(dir, entries) {
  const reached = entries.filter((e) => e.code[1] === 'D' && onDisk(dir, e.path) && behindLink(dir, e.path));
  if (!reached.length) return;
  const held = indexEntries(dir);
  const [path] = notAsIndexed(dir, reached.map((e) => ({ path: e.path, ...held.get(e.path) })), { throughLinks: true });
  if (path !== undefined) throw kept(dir, `a file behind a linked folder differs from the index, ${shown(path)},`);
}

/** The most files that linked folders may show, counted once for each linked name. */
const LINKED_MAX_FILES = 20_000;

/** The files and links below `folder`; `.git` and `node_modules` are not entered. More than the limit throws `over()`. */
function filesBelow(folder, over) {
  const found = [];
  const stack = [folder];
  let read = 0;
  while (stack.length) {
    const at = stack.pop();
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      if (++read > LINKED_MAX_FILES) throw over();
      if (e.isDirectory()) stack.push(join(at, e.name));
      else found.push(join(at, e.name));
    }
  }
  return found;
}

/** Where a tracked folder is now a link to another place in the clone, git reads nothing through the link. A file
 *  there that git ignores at its real place must be what HEAD or the index holds under the linked name. */
function refuseFilesBehindLinks(dir) {
  const root = realpathSync(dir);
  const head = new Map(execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD'], { ...readIn(dir), maxBuffer: READ_MAX })
    .split('\0').filter(Boolean).map((entry) => {
      const [mode, , sha] = entry.slice(0, entry.indexOf('\t')).split(' ');
      return [entry.slice(entry.indexOf('\t') + 1), { mode, sha }];
    }));
  const index = indexEntries(dir);
  const folders = new Set();
  for (const path of [...head.keys(), ...index.keys()]) {
    for (let at = dirname(path); at !== '.' && !folders.has(at); at = dirname(at)) folders.add(at);
  }
  const unmatched = new Map(); // real path in the clone -> linked name
  const walked = new Map(); // linked target -> the files below it
  const over = () => kept(dir, 'more files behind linked folders than can be checked,');
  let shownFiles = 0;
  for (const folder of folders) {
    if (!onDisk(dir, folder)?.isSymbolicLink() || behindLink(dir, folder)) continue;
    let target;
    try { target = realpathSync(join(dir, folder)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (!isIn(target, root) || !statSync(target).isDirectory()) continue;
    // Each target is read once, and what all the linked names show together is bounded.
    if (!walked.has(target)) walked.set(target, filesBelow(target, over));
    shownFiles += walked.get(target).length;
    if (shownFiles > LINKED_MAX_FILES) throw over();
    for (const file of walked.get(target)) {
      const path = join(folder, relative(target, file));
      const same = [index.get(path), head.get(path)].some((held) => held && !notAsIndexed(dir, [{ path, ...held }], { throughLinks: true }).length);
      if (!same) unmatched.set(relative(root, file), path);
    }
  }
  if (!unmatched.size) return;
  let ignored = '';
  try {
    ignored = execFileSync('git', ['check-ignore', '-z', '--stdin'], { ...readIn(dir, { input: [...unmatched.keys()].join('\0') }), maxBuffer: READ_MAX });
  } catch (e) { if (e.status !== 1) throw e; } // 1: none is ignored
  const [real] = ignored.split('\0').filter(Boolean);
  if (real !== undefined) throw kept(dir, `a file behind a linked folder is not in the save, ${shown(unmatched.get(real))},`);
}

/** The files that `git status` does not report (index flag assume-unchanged or skip-worktree) and that differ from
 *  the index. A flagged entry with no file on disk has no content of its own, as in a sparse checkout. */
function hiddenEdits(dir) {
  const flagged = execFileSync('git', ['ls-files', '-v', '-z'], { ...readIn(dir), maxBuffer: READ_MAX })
    .split('\0').filter((entry) => /^([a-z]|S) /.test(entry)).map((entry) => entry.slice(2));
  if (!flagged.length) return [];
  const held = indexEntries(dir);
  return notAsIndexed(dir, flagged.filter((path) => onDisk(dir, path))
    .map((path) => ({ path, ...held.get(path) })));
}

function refuseHiddenEdits(dir) {
  const [path] = hiddenEdits(dir);
  if (path !== undefined) throw kept(dir, `a file that git status hides (assume-unchanged or skip-worktree) differs from the index, ${shown(path)},`);
}

/** The paths whose content the file on disk does not show: a hidden edit, or content that is only in the index. */
export function contentNotOnDisk(dir) {
  return [...hiddenEdits(dir), ...indexOnlyPaths(dir)];
}

/** What git keeps in a git folder while an operation is stopped part way. */
const OPERATION_STATE = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'sequencer'];
const operationIn = (gitDir) => OPERATION_STATE.find((name) => existsSync(join(gitDir, name)));

/** Does the index of the worktree git folder `data` hold anything its HEAD does not? Asked when the worktree folder
 *  is gone. Where HEAD cannot be read, each entry must be in the tree of `branchRef`. */
function stagedInGitDir(dir, data, branchRef) {
  const env = laneGitHardeningEnv({ ...scrubGitLocationEnv(process.env), GIT_DIR: data });
  const read = readIn(dir, { env });
  try {
    return execFileSync('git', ['diff-index', '--cached', '--name-only', '-z', '--diff-filter=d', '--ignore-submodules=dirty', 'HEAD'], { ...read, maxBuffer: READ_MAX }) !== '';
  } catch {
    const held = execFileSync('git', ['rev-list', '--no-walk', '--objects', '--stdin'], { ...readIn(dir, { env, input: `${originRef(branchRef)}\n` }), maxBuffer: READ_MAX });
    const known = new Set(held.split('\n').map((line) => line.split(' ')[0]));
    return execFileSync('git', ['ls-files', '--stage', '-z'], { ...read, maxBuffer: READ_MAX })
      .split('\0').filter(Boolean).some((entry) => !known.has(entry.split(' ')[1]));
  }
}

/** `origin/<branch>` written in full: git reads the short form as a tag or a local branch of that name first. */
export const originRef = (ref) => (ref.startsWith('origin/') ? `refs/remotes/${ref}` : ref);

/** The most a pointer file of a repository (`HEAD`, `gitdir`, a `.git` file) is read. */
const POINTER_MAX = 64 * 1024;

/** The text of a pointer file. The clone writes it, so anything but a small regular file throws before it is opened. */
function readPointer(path) {
  const st = statSync(path);
  if (!st.isFile() || st.size > POINTER_MAX) throw new Error(`${shown(path)} is not a small regular file`);
  return readFileSync(path, 'utf8');
}

/** Is the head of the worktree git folder `data` a commit that nothing else is known to name? A head on a branch is
 *  named by that branch. */
function headOfItsOwn(dir, data, branchRef, liveShas) {
  const head = readPointer(join(data, 'HEAD')).trim();
  if (head.startsWith('ref: ')) {
    return / missing$/m.test(execFileSync('git', ['cat-file', '--batch-check'], { ...readIn(dir, { input: `${head.slice(5)}\n` }), maxBuffer: READ_MAX }));
  }
  const beyond = (live) => wholeCount(execFileSync('git', ['rev-list', '--count', '--stdin'],
    { ...readIn(dir, { input: [head, ...[originRef(branchRef), ...live].map((rev) => `^${rev}`)].map((line) => `${line}\n`).join('') }), maxBuffer: READ_MAX })) > 0;
  return beyond([]) && beyond(commitsPresent(dir, [...liveShas()]));
}

/** Does the worktree git folder `data` keep refs of its own, or what a merge set aside? Neither is in a save. */
function keepsOwnState(data) {
  const own = join(data, 'refs');
  return existsSync(join(data, 'MERGE_AUTOSTASH'))
    || (existsSync(own) && readdirSync(own, { recursive: true, withFileTypes: true }).some((entry) => !entry.isDirectory()));
}

/** The worktree records of `dir` whose folder is gone and that are not proven to hold nothing: a staged edit, a
 *  stopped operation, refs of its own, or a commit nothing else is known to name. A record that cannot be read counts. */
export function goneWorktreesHolding(dir, { branchRef, liveShas = () => [] }) {
  return worktreeGitDirs(dir).filter(({ data, dotGit }) => {
    if (dotGit && existsSync(dotGit)) return false;
    try {
      return Boolean(operationIn(data)) || keepsOwnState(data)
        || stagedInGitDir(dir, data, branchRef) || headOfItsOwn(dir, data, branchRef, liveShas);
    } catch { return true; }
  }).map(({ data }) => basename(data));
}

/** The name of the operation stopped part way in the work tree `dir`, or `undefined`. */
export function operationStopped(dir) {
  return operationIn(resolve(dir, execFileSync('git', ['rev-parse', '--git-dir'], { ...readIn(dir), maxBuffer: READ_MAX }).trim()));
}

/** The git folder of each worktree the clone registers, with the `.git` file it names. */
function worktreeGitDirs(dir) {
  const common = realpathSync(resolve(dir, execFileSync('git', ['rev-parse', '--git-common-dir'], { ...readIn(dir), maxBuffer: READ_MAX }).trim()));
  const root = join(common, 'worktrees');
  let names = [];
  try { names = readdirSync(root); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.map((name) => {
    const data = join(root, name);
    let dotGit = null;
    try { dotGit = resolve(data, readPointer(join(data, 'gitdir')).trim()); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    return { data, dotGit };
  });
}

/** The most folders a search for repositories reads. A lane holds a few hundred outside `node_modules`. */
const SEARCH_MAX_FOLDERS = 200_000;

/** Every folder under `root` (itself left out) that holds a repository: a `.git` entry, or the shape of a bare one.
 *  `.git` and `node_modules` folders are not entered, and links are not followed. A folder that cannot be read, or
 *  more folders than the limit, throws. */
export function findRepositories(root, maxFolders = SEARCH_MAX_FOLDERS) {
  const found = [];
  const stack = [root];
  let read = 0;
  while (stack.length) {
    const folder = stack.pop();
    if (++read > maxFolders) throw kept(root, `more than ${maxFolders} folders, so it cannot be searched for repositories,`);
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw kept(root, `a folder cannot be read (${shown(relative(root, folder))}), so it cannot be searched for repositories,`);
    }
    const has = (name, ...kinds) => entries.some((e) => e.name === name && kinds.some((kind) => e[kind]()));
    if (folder !== root) {
      if (entries.some((e) => e.name === '.git')) found.push(folder);
      else if (has('HEAD', 'isFile', 'isSymbolicLink') && has('objects', 'isDirectory', 'isSymbolicLink') && has('refs', 'isDirectory', 'isSymbolicLink')) {
        found.push(folder);
        continue;
      }
    }
    for (const e of entries) if (e.isDirectory() && e.name !== '.git' && e.name !== 'node_modules') stack.push(join(folder, e.name));
  }
  return found;
}

const isIn = (path, base) => path === base || path.startsWith(base + sep);

/** Does the copy of `folder`'s tree hold its git data too? `copied` are the folders copied whole. */
function dataInCopies(folder, copied) {
  const dotGit = join(folder, '.git');
  const st = lstatSync(dotGit, { throwIfNoEntry: false });
  let target = st ? dotGit : folder; // without `.git` it is a bare repository
  if (st && !st.isDirectory()) {
    try { target = nestedGitdir(folder).dir; } catch (e) {
      return e.code === 'ENOENT'; // a pointer to a folder that is gone: there is nothing more to copy
    }
  }
  const objects = join(target, 'objects');
  if (existsSync(join(objects, 'info', 'alternates'))) return false;
  if (storeLinkedOut(objects)) return false;
  return copied.some((base) => isIn(target, base));
}

/** A link is copied verbatim, including intermediate links outside objects/. Until the entire copied link
 *  topology is verified, any object-store link is unproven. Check fanout leaves and pack/info children too. */
function storeLinkedOut(objects) {
  const outside = (path) => Boolean(lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink());
  if (outside(objects)) return true;
  if (!existsSync(objects)) return false;
  for (const entry of readdirSync(objects, { withFileTypes: true })) {
    const path = join(objects, entry.name);
    if (outside(path)) return true;
    if (entry.isDirectory()) {
      for (const name of readdirSync(path)) if (outside(join(path, name))) return true;
    }
  }
  return false;
}

/** `storeLinkedOut` for the repository in `folder`. */
function objectsLinkedOut(folder) {
  const dotGit = join(folder, '.git');
  const st = lstatSync(dotGit, { throwIfNoEntry: false });
  return storeLinkedOut(join(!st ? folder : st.isDirectory() ? dotGit : nestedGitdir(folder).dir, 'objects'));
}

/** The first submodule repository folder that holds anything in the git folder the clone owns (`modules`, and that of
 *  each of its worktrees), as a path under that git folder; null when there is none. Folders alone hold nothing, and
 *  nothing here is proven saved elsewhere. `carried` are git folders the save copies whole. What cannot be read
 *  throws. */
export function submoduleRepository(dir, carried = []) {
  const common = join(dir, '.git');
  if (!lstatSync(common, { throwIfNoEntry: false })?.isDirectory()) return null;
  const skip = new Set(carried.map((path) => realpathSync(path)));
  const worktrees = join(common, 'worktrees');
  const roots = [join(common, 'modules'),
    ...(existsSync(worktrees) ? readdirSync(worktrees).map((name) => join(worktrees, name, 'modules')) : [])];
  for (const root of roots) {
    const top = lstatSync(root, { throwIfNoEntry: false });
    if (!top) continue;
    if (!top.isDirectory()) return relative(common, root);
    const stack = [root];
    while (stack.length) {
      const folder = stack.pop();
      if (skip.has(realpathSync(folder))) continue;
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) stack.push(path);
        else return join(relative(common, root), relative(root, path).split(sep)[0]);
      }
    }
  }
  return null;
}

/** The `^<rev>` lines of what origin is known to hold. For a clone about to be deleted that is `branchRef` alone, since
 *  its other tracking refs may name branches origin no longer has; for a clone that stays, its tracking refs. */
function onOriginLines(dir, branchRef, deleting) {
  if (deleting) return `^${originRef(branchRef)}\n`;
  return execFileSync('git', ['for-each-ref', '--format=^%(objectname)', 'refs/remotes/origin'], { ...readIn(dir), maxBuffer: READ_MAX });
}

/** Is `folder` a worktree of the clone whose commit `origin` holds, with no operation stopped part way and no content
 *  of its own: its files are as committed, or deleted? An ignored `node_modules` is not content. */
function savedElsewhere(dir, folder, onOrigin) {
  const read = readIn(dir);
  const common = realpathSync(resolve(dir, execFileSync('git', ['rev-parse', '--git-common-dir'], { ...read, maxBuffer: READ_MAX }).trim()));
  let data;
  try {
    if (!lstatSync(join(folder, '.git')).isFile()) return false;
    data = nestedGitdir(folder).dir;
    if (!data.startsWith(join(common, 'worktrees') + sep)) return false;
    if (realpathSync(resolve(data, readPointer(join(data, 'gitdir')).trim())) !==realpathSync(join(folder, '.git'))) return false;
  } catch { return false; }
  if (operationIn(data)) return false;
  refuseUnsavable(folder);
  refuseHiddenEdits(folder);
  const there = readWithoutOwnFilters(folder);
  if (wholeCount(execFileSync('git', ['rev-list', '--count', '--stdin'], { ...readIn(folder, { input: `HEAD\n${onOrigin}` }), maxBuffer: READ_MAX }))) return false;
  return execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--no-renames', '--ignore-submodules=dirty'], { ...there, maxBuffer: READ_MAX })
    .split('\0').filter(Boolean)
    .every((entry) => /^( D|D ) /.test(entry) || (entry.startsWith('!! ') && entry.slice(3).replace(/\/$/, '').split('/').pop() === 'node_modules'));
}

/** Throw when the clone holds a repository (a worktree of its own included) that the save does not carry and that is
 *  not proven saved elsewhere. `saved` are the folders the save snapshots, `nested` and `litter` what it copies. */
function refuseUncarriedRepositories(dir, { saved, nested, litter, branchRef, onOrigin }) {
  const root = realpathSync(dir);
  // Paths built from the clone's own name and from its real name must compare equal.
  const real = (path) => (isIn(path, resolve(dir)) ? root + path.slice(resolve(dir).length) : path);
  const whole = new Set(nested.map(real));
  const copied = [...whole, ...litter.map(real)];
  const done = new Set(saved.map(real));
  const registered = parseWorktreeList(execFileSync('git', ['worktree', 'list', '--porcelain', '-z'], { ...readIn(dir), maxBuffer: READ_MAX }))
    .filter((w) => w.path !== root);
  const refuse = (path) => kept(dir, `a repository the save does not carry, ${shown(relative(root, path))}, holds work that is not proven saved elsewhere,`);
  const gitFolders = [...whole].flatMap((folder) => { try { return [nestedGitdir(folder).dir]; } catch { return []; } });
  const submodule = submoduleRepository(dir, gitFolders);
  if (submodule) throw kept(dir, `a submodule's repository kept only in the clone's git folder, ${shown(submodule)}, is not carried by the save,`);
  // A worktree's git folder holds its index and the state of a stopped operation; neither is in the save.
  for (const { data, dotGit } of worktreeGitDirs(dir)) {
    const gone = !dotGit || !existsSync(dotGit);
    const inside = Boolean(dotGit) && isIn(real(dotGit), root);
    if (((gone || inside) && (operationIn(data) || keepsOwnState(data))) || (gone && stagedInGitDir(dir, data, branchRef))) throw refuse(dotGit ? dirname(dotGit) : data);
  }
  const notOnOrigin = (head) => wholeCount(execFileSync('git', ['rev-list', '--count', '--stdin'],
    { ...readIn(dir, { input: `${head}\n${onOrigin}` }), maxBuffer: READ_MAX }));
  const mine = join(root, '.claude', 'worktrees');
  // A worktree outside the clone keeps its files, but its commit and index live in the clone's git folder.
  const ownsGitData = lstatSync(join(root, '.git')).isDirectory();
  for (const w of registered) {
    if (!existsSync(w.path)) {
      // A registered worktree whose folder is gone: its commit must be on origin, or in the save.
      if (!isIn(w.path, mine) && w.head && notOnOrigin(w.head)) throw refuse(w.path);
    } else if (ownsGitData && !isIn(w.path, root)) {
      if (!w.head || notOnOrigin(w.head) || operationStopped(w.path) || indexOnlyPaths(w.path).length) throw refuse(w.path);
    }
  }
  const inside = registered.filter((w) => isIn(w.path, root) && !isIn(w.path, mine) && existsSync(w.path));
  const found = new Set([...findRepositories(root), ...inside.map((w) => w.path)]);
  for (const folder of found) {
    if (done.has(folder)) continue;
    if (whole.has(folder)) { // writeSave copies a nested repository with its git data, or throws
      if (objectsLinkedOut(folder)) throw refuse(folder);
      continue;
    }
    if (copied.some((base) => isIn(folder, base)) && dataInCopies(folder, copied)) continue;
    if (!savedElsewhere(dir, folder, onOrigin)) throw refuse(folder);
  }
}

/** SAVED is only said when every changed file's content is in the store. A commit names a nested repository's commit,
 *  not its files. So each gitlink in the commits to be saved must lie in a repository copied whole (`nested`, the
 *  folders) that holds that commit. */
function refuseUncarriedHistory(dir, shas, nested, onOrigin) {
  if (!shas.length) return;
  const log = execFileSync('git', ['log', '--raw', '-z', '--no-abbrev', '--no-renames', '--ignore-submodules=none', '-m', '--format=', '--stdin'],
    { ...readIn(dir, { input: `${shas.join('\n')}\n${onOrigin}` }), maxBuffer: READ_MAX });
  // NUL-delimited, so a path is read as it is: a change line, then its path.
  const fields = log.split('\0');
  for (let i = 0; i < fields.length - 1; i++) {
    const change = /:\d{6} 160000 [0-9a-f]+ ([0-9a-f]+) [A-Z]$/.exec(fields[i]);
    if (!change) continue;
    const [, sha] = change;
    const path = fields[i + 1];
    const held = nested.some((n) => n.path === path
      && / commit \d+/.test(execFileSync('git', ['cat-file', '--batch-check'], { ...readIn(n.folder, { input: `${sha}\n` }), maxBuffer: READ_MAX })));
    if (!held) throw kept(dir, 'unpushed commits name a nested repository commit that a save does not carry, in the history');
  }
}

/** A folder of the save store: made or narrowed to the owner only. */
export function privateDir(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
}

/** Every live process's cwd, via one `lsof` call. `null` when lsof is unavailable (callers treat as unknown ⇒ not eligible). */
export function readLiveCwds({ exec = execFileSync } = {}) {
  try {
    // lsof exits 1 when some processes are unreadable; the output is still valid, so read it from the error too.
    return parseLsofCwds(exec('lsof', ['-n', '-d', 'cwd', '-Fpn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 30_000 }));
  } catch (e) {
    if (e && typeof e.stdout === 'string' && e.stdout.length) return parseLsofCwds(e.stdout);
    return null;
  }
}

/** Porcelain entries (NUL-safe), `-uall`: tracked-changed and untracked, worktree litter excluded. */
function statusEntries(dir) {
  const raw = execFileSync('git', ['status', '--porcelain=v1', '-z', '-uall', '--ignore-submodules=dirty'], { ...readWithoutOwnFilters(dir), maxBuffer: 256 * 1024 * 1024 });
  const entries = raw.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const code = e.slice(0, 2);
    const path = e.slice(3);
    if (/[RC]/.test(code)) i++; // rename/copy, in either column: the next entry is the source path
    if (!isWorktreeLitterPath(path)) out.push({ code, path });
  }
  return out;
}

const dirtyPaths = (dir) => statusEntries(dir).map((e) => e.path);

/** The entries of `git worktree list --porcelain -z`. A git without `-z` fails the command, and the caller keeps
 *  the clone. */
export function parseWorktreeList(raw) {
  const out = [];
  let cur = null;
  for (const field of raw.split('\0')) {
    if (field.startsWith('worktree ')) { cur = { path: field.slice(9) }; out.push(cur); }
    else if (cur && field.startsWith('HEAD ')) cur.head = field.slice(5);
  }
  // The clone itself is always listed, so an empty answer is no answer.
  if (!out.length) throw new Error('git listed no worktree');
  return out;
}

/** Registered worktrees physically under `<dir>/.claude/worktrees/`. */
export function listLitterWorktrees(dir) {
  // `git worktree list` prints REAL paths (macOS: /private/var/… for a /var/… tmpdir) — compare real to real.
  let root = resolve(dir, '.claude', 'worktrees');
  try { root = join(realpathSync(dir), '.claude', 'worktrees'); } catch { /* keep the resolved path */ }
  return parseWorktreeList(git(dir, ['worktree', 'list', '--porcelain', '-z']))
    .filter((w) => w.path.startsWith(root + sep))
    .map((w) => ({ path: w.path, name: w.path.slice(root.length + 1), head: w.head }));
}

/** Does `dirAbs` (a real, absolute path) have any registered worktree root somewhere beneath it? PURE-ish
 *  (no IO — `registered` is a Set of already-resolved worktree paths). */
function containsRegisteredDescendant(dirAbs, registered) {
  const prefix = dirAbs + sep;
  for (const r of registered) if (r.startsWith(prefix)) return true;
  return false;
}

/**
 * Ordinary (non-git-worktree) content sitting directly under `<dir>/.claude/worktrees/`, or nested beside a
 * registered worktree deeper in that tree — content that was never `git worktree add`-ed, so
 * {@link listLitterWorktrees} never sees it, and `isWorktreeLitterPath` keeps it out of `dirtyPaths()` too
 * (on the — here false — assumption registered-worktree scanning already covers it). #4273.
 *
 * Returns the SHALLOWEST unregistered path at each spot: a whole directory when none of its descendants is a
 * registered worktree root (so a caller can copy it whole), or, when a directory MIXES an unregistered sibling
 * with a registered worktree root ANYWHERE beneath it, descends into it (recursively, to whatever depth the
 * mixing actually occurs at — not just one level) to still catch that sibling. Uses `lstatSync` throughout
 * (never follows a symlink) so a symlinked entry is treated as one leaf item, never dereferenced into — no
 * loops, and no copying content the symlink merely points at. Each item's `rel` is its path relative to
 * `.claude/worktrees/`, stable regardless of the lane's raw vs. real path.
 *
 * Only a genuinely absent `.claude/worktrees/` (no worktree/isolation feature ever touched this lane) returns
 * `[]`; any OTHER read failure (permission, a path that vanished mid-walk) propagates — this must never read
 * as "nothing here" the way a lost race could.
 */
export function listUnregisteredWorktreeLitter(dir) {
  let root = resolve(dir, '.claude', 'worktrees');
  try { root = join(realpathSync(dir), '.claude', 'worktrees'); } catch { /* keep the resolved path */ }
  // `existsSync` alone would swallow ANY stat failure (a permission error partway up the path, a dangling
  // symlink) and read it as "absent" — exactly the "unreadable silently looks like nothing here" outcome this
  // function must never produce (#4273 review). Only a genuine ENOENT means "no worktree/isolation feature
  // ever touched this lane"; anything else propagates.
  try { lstatSync(root); } catch (e) { if (e && e.code === 'ENOENT') return []; throw e; }
  const registered = new Set(listLitterWorktrees(dir).map((w) => w.path));
  const out = [];
  const walk = (abs, rel) => {
    for (const name of readdirSync(abs)) {
      const p = join(abs, name);
      const r = rel ? join(rel, name) : name;
      if (registered.has(p)) continue; // exactly a registered worktree root — handled elsewhere
      const st = lstatSync(p);
      if (st.isDirectory() && containsRegisteredDescendant(p, registered)) walk(p, r); // mixed ancestor — descend
      else out.push({ path: p, rel: r });
    }
  };
  walk(root, '');
  return out;
}

/** Newest mtime (ms) across a set of paths, recursing into real directories only (never a symlink). No
 *  try/catch: an unreadable entry must never be silently treated as absent/quiet (#4273) — it propagates to
 *  the caller instead. (`we:scripts/lane-pool.mjs`'s salvage gate, at the time of writing, wraps its own call
 *  to {@link newestContentMtimeMs} in a try/catch that treats any thrown error as "changed just now" —
 *  fail-closed — but that is that OTHER file's contract, unverified by any test in THIS one; read it there
 *  rather than trusting this comment alone.) */
function newestLitterMtimeMs(items) {
  let newest = null;
  const visit = (p) => {
    const st = lstatSync(p);
    if (newest === null || st.mtimeMs > newest) newest = st.mtimeMs;
    if (st.isDirectory()) for (const name of readdirSync(p)) visit(join(p, name));
  };
  for (const it of items) visit(it.path);
  return newest;
}

/** Nearest statable parent mtime, bounded by the scanned lane/worktree root (inclusive).
 * Returns null when no ancestor within that boundary can be statted; callers remain fail-closed.
 */
export function nearestAncestorMtimeMs(path, stop, stat = statSync) {
  const root = resolve(stop);
  let parent = dirname(resolve(path));
  while (parent === root || parent.startsWith(root.endsWith(sep) ? root : root + sep)) {
    try {
      const mtime = stat(parent).mtimeMs;
      if (Number.isFinite(mtime)) return mtime;
    } catch { /* try the next surviving ancestor, never above the scanned root */ }
    if (parent === root) break;
    parent = dirname(parent);
  }
  return null;
}

/**
 * Newest mtime (ms) across the lane's dirty paths, its HEAD reflog, each litter worktree's own, and (#4273)
 * any UNREGISTERED content under `.claude/worktrees/` too — a lane touched only there is not quiet.
 *
 * #xl5xhmj — deliberately does NOT stat `.git/index`. A plain, read-only `git status` can itself REWRITE
 * `.git/index` on disk (git's own "racy index" cache refresh, opportunistically re-recording each entry's
 * cached stat data), bumping the index's own mtime to "now" with no real content change involved — live-
 * verified (`we:scripts/__tests__/lane-pool-reclaim.test.mjs`'s "genuinely quiet" test reddened intermittently,
 * ~2 of 3 runs, from exactly this). Reading the index before THIS function's own `dirtyPaths` call cannot close
 * that race: `laneLivenessGate` is reached from `cmdReclaim` AFTER `laneReclaimPreservationProof` has ALREADY
 * run its own `git status` (`gitStatusSummary`, `we:scripts/lane-whois.mjs`) moments earlier in the same call —
 * so ANY ordering local to this one function still reads an index an EARLIER, unrelated status call may have
 * just rewritten. The race lives in "a status call ran somewhere in the surrounding pipeline", which no
 * ordering within this one function can bound.
 *
 * Coverage this still keeps for a STAGED/WORKING-TREE DELETION (a path `dirtyPaths` reports as dirty that no
 * longer exists on disk to `stat`, e.g. `git rm`, or a plain `rm` of a tracked file): rather than reach for the
 * index's own unreliable mtime, use the nearest surviving ancestor directory's mtime, bounded by the
 * scanned lane/worktree root. A deletion updates its parent directory; that stable timestamp lets the
 * deletion eventually age out. Only when no ancestor can be statted do we fall back to Date.now()
 * (fail-closed). `.git/logs/HEAD` needs
 * no such fallback: it is only ever written by a REAL ref-moving operation (commit/reset/checkout/merge), never
 * as a side effect of a read-only status call, so its own mtime is trustworthy exactly as read.
 */
export function newestContentMtimeMs(dir) {
  let newest = null;
  const bump = (m) => { if (Number.isFinite(m) && (newest === null || m > newest)) newest = m; };
  const statMtime = (p) => { try { return statSync(p).mtimeMs; } catch { return null; } };
  const scan = (d) => {
    for (const p of dirtyPaths(d)) {
      const m = statMtime(join(d, p));
      bump(m ?? nearestAncestorMtimeMs(join(d, p), d) ?? Date.now());
    }
    const gitDir = resolve(d, git(d, ['rev-parse', '--git-dir']).trim());
    bump(statMtime(join(gitDir, 'logs', 'HEAD')));
  };
  scan(dir);
  for (const w of listLitterWorktrees(dir)) {
    try { scan(w.path); } catch { /* broken worktree — its salvage will say so */ }
  }
  const litterNewest = newestLitterMtimeMs(listUnregisteredWorktreeLitter(dir));
  if (litterNewest !== null && (newest === null || litterNewest > newest)) newest = litterNewest;
  return newest;
}

/**
 * THE ONE liveness gate — "is it safe to act on this unleased lane RIGHT NOW, or does something still call it
 * home?" (#xl5xhmj). Originally inline in `we:scripts/lane-pool.mjs#cmdReclaimSalvage`'s own `gate()`, extracted
 * here so every caller that resets/reaps an UNLEASED lane shares the identical read — never a second
 * hand-rolled liveness check that can silently drift from this one (the exact #xl5xhmj bug: a lane whose
 * content was already pushed skipped this gate entirely and went straight to `git reset --hard`, because only
 * the SALVAGE path called it).
 *
 * Fails CLOSED like every read it composes: an unreadable `claude agents` or `lsof` never reads as "safe" —
 * see {@link salvageEligibility}. Only the current lease can match a session outside the lane.
 * Released/historical holders never establish ownership. A current cwd inside the lane remains an
 * independent protection. Under the reclaim hold, ignore only that call's exact temporary session.
 * @param {{dir:string, ignoreLeaseSession?:string, readAgents?:Function, readCwds?:Function, quietMs?:number, nowMs?:number}} o
 * @returns {{eligible:boolean, reason:string}}
 */
export function laneLivenessGate({
  dir, ignoreLeaseSession, readAgents = readAgentsStrict, readCwds = readLiveCwds,
  quietMs = resolveSalvageQuietMs(), nowMs = Date.now(),
} = {}) {
  let lease = null;
  try {
    lease = JSON.parse(readFileSync(join(dir, '.git', LEASE_FILENAME), 'utf8'));
    if (!lease || typeof lease !== 'object' || Array.isArray(lease)) throw new Error('invalid lease');
  } catch (error) {
    if (error.code !== 'ENOENT') return { eligible: false, reason: 'cannot read current lease — never treating a lane as safe to act on blind' };
  }
  if (ignoreLeaseSession && lease?.session === ignoreLeaseSession) lease = null;
  const agents = readAgents();
  const cwds = readCwds();
  if (agents === null || cwds === null) {
    return {
      eligible: false,
      reason: `cannot read ${agents === null ? '\`claude agents\`' : 'live process cwds (lsof)'} — never treating a lane as safe to act on blind`,
    };
  }
  const liveOwner = liveAgentInLane(agents, dir, leaseSessionIds(lease));
  const livePids = pidsWithCwdIn(cwds, dir);
  let newestMtimeMs = null;
  try { newestMtimeMs = newestContentMtimeMs(dir); }
  catch { newestMtimeMs = nowMs; }
  return salvageEligibility({ leased: false, liveOwner, livePids, newestMtimeMs, nowMs, quietMs });
}

/** `rev-list --count` output as a number. Anything else throws, so the lane or clone is kept. The output is never
 *  echoed into the message. */
function wholeCount(output) {
  const text = String(output).trim();
  if (!/^\d+$/.test(text)) throw new Error('git rev-list --count gave no whole number — nothing saved, the lane or clone is kept');
  return Number(text);
}

/**
 * Snapshot ONE working tree (lane or worktree) into refs WITHOUT touching its working tree or real index: a
 * throwaway index gets HEAD + every tracked change + every untracked (non-ignored) file, written as a `wip`
 * commit whose parent is HEAD. Where the index holds content that the file on disk no longer has (staged, then
 * changed or removed), the index is committed too and is the `wip` commit's second parent: `git show <wip>^2:<path>`
 * reads it back. Untracked nested repositories are excluded and returned as `nestedRepos`
 * (relative paths) for the caller to copy verbatim, including their git metadata and ignored content.
 * Without `refs` nothing is written to the repository's refs (the caller names and writes them later).
 */
export function snapshotWorkTree(dir, { refs, branchRef }) {
  refuseUnsavable(dir);
  refuseHiddenEdits(dir);
  const headSha = git(dir, ['rev-parse', 'HEAD']).trim();
  const entries = statusEntries(dir);
  // The save holds one version of each file, so the versions of an unresolved merge would be left out.
  if (entries.some((e) => /^(DD|AU|UD|UA|DU|AA|UU)$/.test(e.code))) {
    throw kept(dir, 'content that is only in the index cannot be put into the save (unmerged entries), in the work tree');
  }
  const paths = entries.map((e) => e.path);
  refuseEditsBehindLinks(dir, entries);
  refuseFilesBehindLinks(dir);
  const indexOnly = indexOnlyPaths(dir).length > 0;
  let stagedSha = null;
  let stagedTree = null;
  const nestedRepos = git(dir, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0')
    .filter((p) => p.endsWith('/') && !isWorktreeLitterPath(p))
    .map((p) => p.slice(0, -1))
    .filter((p) => {
      try { lstatSync(join(dir, p, '.git')); return true; }
      catch (e) { if (e.code === 'ENOENT') return false; throw e; }
    });
  refuseGitlinks(dir, execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD'], { ...readIn(dir), maxBuffer: READ_MAX }), nestedRepos);
  let wipSha = null;
  let wipTree = null;
  if (paths.length || indexOnly) {
    const tmp = mkdtempSync(join(tmpdir(), 'lane-salvage-idx-'));
    try {
      const env = { ...scrubGitLocationEnv(process.env), GIT_INDEX_FILE: join(tmp, 'index') };
      const temporary = readIn(dir, { env: laneGitHardeningEnv(env) });
      const listed = () => execFileSync('git', ['ls-files', '--stage', '-z'], { ...temporary, maxBuffer: READ_MAX });
      git(dir, ['read-tree', 'HEAD'], { env });
      refuseGitlinks(dir, listed(), nestedRepos);
      // No `add` goes near a nested repository that an index names: its folder can be filled again after the look at it.
      // A folder in `nestedRepos` is left out of the add already and is copied whole, so it is not looked at here.
      const others = (listing) => nestedPaths(listing).filter((p) => !nestedRepos.includes(p));
      const committed = others(listed());
      const own = () => execFileSync('git', ['ls-files', '--stage', '-z'], { ...readIn(dir), maxBuffer: READ_MAX });
      const links = [...new Set([...committed, ...others(own())])];
      if (links.some((p) => p.includes('\uFFFD'))) throw kept(dir, 'a nested repository is held under a name that cannot be read, in the work tree');
      const without = links.map((p) => `:(exclude,literal)${p}`);
      // A changed file outside a sparse checkout is only added when named. Only files that are on disk are named:
      // `--sparse` over the whole tree would take out every file the checkout leaves out.
      const present = entries.filter((e) => !links.includes(e.path) && onDisk(dir, e.path)?.isDirectory() === false && !behindLink(dir, e.path));
      if (present.length) {
        execFileSync('git', ['add', '--sparse', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'],
          { ...temporary, input: [...present.map((e) => `:(literal)${e.path}`), ...without].join('\0'), maxBuffer: READ_MAX });
      }
      // A changed file can have become a folder of its own since the list above: that add puts it into the save's index.
      if (others(listed()).some((p) => !links.includes(p))) throw kept(dir, 'a nested repository took the place of a file, in the work tree');
      git(dir, ['add', '-A', '--', '.', `:(exclude)${WORKTREE_LITTER_PREFIX.slice(0, -1)}`,
        ...nestedRepos.map((p) => `:(exclude,literal)${p}`), ...without], { env });
      // What was left out is looked at here instead: the lane is kept when such an entry holds anything, has moved to
      // another commit, is gone, or is something else now.
      refuseGitlinks(dir, listed(), nestedRepos);
      refuseGitlinks(dir, own(), nestedRepos);
      const moved = committed.length ? execFileSync('git', ['diff-index', '--name-only', '--no-renames', '-z', '--ignore-submodules=dirty', 'HEAD'],
        { ...readWithoutOwnFilters(dir), maxBuffer: READ_MAX }).split('\0') : [];
      if (committed.some((p) => moved.includes(p)) || links.some((p) => onDisk(dir, p)?.isDirectory() === false)) {
        throw kept(dir, 'the patch would name a nested repository commit instead of its files, in the work tree');
      }
      // A file added by hand although it is ignored is not picked up above.
      const held = new Set(execFileSync('git', ['ls-files', '-z'], { ...temporary, maxBuffer: READ_MAX }).split('\0'));
      const forced = execFileSync('git', ['diff-index', '--cached', '--name-only', '--no-renames', '--diff-filter=A', '-z', '--ignore-submodules=dirty', 'HEAD'], { ...readIn(dir), maxBuffer: READ_MAX })
        .split('\0').filter((p) => p && !held.has(p) && !links.includes(p) && !isWorktreeLitterPath(p) && lstatSync(join(dir, p), { throwIfNoEntry: false })?.isDirectory() === false);
      if (forced.length) {
        execFileSync('git', ['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'],
          { ...temporary, input: [...forced.map((p) => `:(literal)${p}`), ...without].join('\0'), maxBuffer: READ_MAX });
        // `add -f` can end well and still leave a path out, so look again.
        const after = execFileSync('git', ['ls-files', '-z'], { ...temporary, maxBuffer: READ_MAX }).split('\0');
        const names = new Set(after);
        // On a disk that ignores case, git may list the very same file under its old spelling (`git mv readme README`).
        const fileId = (p) => { const s = lstatSync(join(dir, p), { throwIfNoEntry: false }); return s ? `${s.dev}:${s.ino}` : null; };
        const respelled = (p) => after.some((q) => q.toLowerCase() === p.toLowerCase() && fileId(q) === fileId(p));
        if (forced.some((p) => !names.has(p) && !respelled(p))) throw kept(dir, 'a file added by hand cannot be put into the save, in the work tree');
      }
      // Any gitlink that differs from HEAD would be a "Subproject commit" line in the patch: never a success.
      const changes = execFileSync('git', ['diff-index', '--cached', '--raw', '--no-renames', '--ignore-submodules=dirty', 'HEAD'], { ...temporary, maxBuffer: READ_MAX });
      if (/^:(160000 \d{6}|\d{6} 160000) /m.test(changes)) throw kept(dir, 'the patch would name a nested repository commit instead of its files, in the work tree');
      wipTree = git(dir, ['write-tree'], { env }).trim();
      const commit = (tree, parents, message) => git(dir, ['-c', 'user.name=lane-salvage', '-c', 'user.email=lane-salvage@noreply.local',
        'commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', `lane-salvage: ${message} of ${dir}`], { env }).trim();
      if (indexOnly) {
        // A copy of the real index: writing a tree from the index itself would rewrite it.
        const copy = join(tmp, 'staged');
        copyFileSync(resolve(dir, execFileSync('git', ['rev-parse', '--git-path', 'index'], { ...readIn(dir), maxBuffer: READ_MAX }).trim()), copy);
        let tree;
        const onCopy = readIn(dir, { env: laneGitHardeningEnv({ ...env, GIT_INDEX_FILE: copy }) });
        try { tree = execFileSync('git', ['write-tree'], { ...onCopy, maxBuffer: READ_MAX }).trim(); }
        catch { throw kept(dir, 'content that is only in the index cannot be put into the save (unmerged entries), in the work tree'); }
        stagedTree = tree;
        stagedSha = commit(tree, [headSha], 'staged state');
      }
      wipSha = commit(wipTree, stagedSha ? [headSha, stagedSha] : [headSha], 'uncommitted + untracked state');
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  // No catch: an unknown count is never "nothing ahead" — that reported success with no bundle, then a reset.
  const aheadCount = wholeCount(git(dir, ['rev-list', '--count', `${originRef(branchRef)}..${headSha}`]));
  const snapshot = { dir, headSha, wipSha, wipTree, stagedSha, stagedTree, aheadCount, dirtyCount: paths.length, refs: null, nestedRepos };
  if (refs) writeSnapshotRefs(dir, snapshot, refs);
  return snapshot;
}

/** Refs always go into the lane's shared repo (a worktree shares it), so one bundle carries everything. */
function writeSnapshotRefs(dir, snapshot, refs) {
  git(dir, ['update-ref', refs.head, snapshot.headSha]);
  if (snapshot.wipSha) git(dir, ['update-ref', refs.wip, snapshot.wipSha]);
  snapshot.refs = { head: refs.head, wip: snapshot.wipSha ? refs.wip : null };
}

/**
 * #4273 (CI run 36516127216, `test-shard (1)`, exit 134) — copies one litter item (file, dir, or symlink,
 * any depth) using ONLY plain libuv-backed `fs` calls, never `fs.cpSync({recursive:true, ...})`. LIVE
 * REPRODUCED root cause, not a hypothesis: on Node 22.23.2 (the exact version `actions/setup-node@v4`
 * resolved `node-version: 22` to at the time, Linux x64 — reproduced with `docker run node:22.23.2-bookworm`
 * as a NON-root user, since root ignores the POSIX permission bits this needs), `cpSync`'s own native
 * recursive directory walk throws an UNCAUGHT `std::filesystem::filesystem_error` when it meets a
 * permission-denied subdirectory — `terminate called after throwing …`, `Aborted (core dumped)`, exit 134 —
 * not a catchable JS error, a process-aborting SIGABRT that takes the whole test-shard worker down with it.
 * Isolating `lane-salvage.test.mjs` into its own fork (an earlier commit on this PR) did NOT fix this: the
 * SAME crash recurred (CI run 36516127216) because the abort was never cross-file contention, it was this
 * function's own `cpSync` call meeting the test's `locked/` fixture in-process. A REAL lane whose litter
 * happened to contain a permission-denied directory (e.g. a half-torn-down worktree) would take the whole
 * reclaim daemon process down with it exactly the same way — this is a live product bug, not a test-only one.
 *
 * `readdirSync`/`lstatSync`/`copyFileSync`/`symlinkSync`/`mkdirSync` are ordinary libuv wrappers: every one
 * throws a normal, catchable JS `Error` (e.g. EACCES) on failure, never a native abort. This preserves the
 * exact contract `salvageLane` relies on from the old `cpSync` options: a symlink is copied AS a symlink,
 * verbatim target, never dereferenced (`readlinkSync` + `symlinkSync`, which never follow a link on their
 * own — the old `dereference:false`+`verbatimSymlinks:true`). Copying onto an EXISTING regular file or
 * symlink throws rather than silently clobbering it (`COPYFILE_EXCL` / `symlinkSync`'s own natural `EEXIST`
 * — the old `errorOnExist:true`+`force:false`); an existing DIRECTORY merges instead — not a special case
 * here, `mkdirSync(dest, {recursive:true})` is itself already a silent no-op when `dest` already exists,
 * exactly matching `cpSync`'s own documented directory-merge behavior.
 */
function copyLitterTreeSync(src, dest) {
  const st = lstatSync(src);
  if (st.isSymbolicLink()) { symlinkSync(readlinkSync(src), dest); return; }
  if (st.isDirectory()) {
    privateDir(dest);
    for (const name of readdirSync(src)) copyLitterTreeSync(join(src, name), join(dest, name));
    return;
  }
  copyFileSync(src, dest, fsConstants.COPYFILE_EXCL);
  chmodSync(dest, st.mode & 0o100 ? 0o700 : 0o600);
}

/**
 * Where a nested repository keeps its git metadata when that is NOT inside the tree we copy verbatim: a `.git`
 * FILE (`gitdir: <path>`, as `git init --separate-git-dir` and submodules write) or a `.git` symlink. Returns the
 * absolute external directory, or `null` when the metadata is a real `.git` directory (or lies inside the nested
 * tree), which the tree copy already carries. Fail closed: an unreadable/unparseable pointer or a missing target
 * THROWS, so `salvageLane` aborts and the caller never resets/deletes a clone whose staged objects were not saved.
 */
export function externalGitdir(repoDir) {
  const g = nestedGitdir(repoDir);
  return g.external ? g.dir : null;
}

/** The directory holding a nested repo's git metadata, and whether it lies outside the nested tree. */
function nestedGitdir(repoDir) {
  const dotGit = join(repoDir, '.git');
  const st = lstatSync(dotGit);
  if (st.isDirectory()) return { dir: dotGit, external: false, rel: '.git' };
  let target;
  if (st.isSymbolicLink()) {
    target = realpathSync(dotGit);
  } else {
    const m = /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(readPointer(dotGit));
    if (!m) throw new Error(`nested repo ${repoDir}: ${dotGit} is not a "gitdir: <path>" pointer — not salvaging`);
    target = resolve(repoDir, m[1]);
  }
  if (!statSync(target).isDirectory()) throw new Error(`nested repo ${repoDir}: gitdir ${target} is not a directory — not salvaging`);
  target = realpathSync(target);
  // The pointer is lane-written text: refuse a target that is not shaped like a git dir (HEAD plus either
  // objects/+refs/ or a `commondir` for a linked worktree) so `gitdir: /` or `gitdir: ~/.ssh` is never copied.
  const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
  const hasHead = existsSync(join(target, 'HEAD'));
  if (!hasHead || !((isDir(join(target, 'objects')) && isDir(join(target, 'refs'))) || existsSync(join(target, 'commondir')))) {
    throw new Error(`nested repo ${repoDir}: gitdir ${target} does not look like a git directory — not salvaging`);
  }
  const root = realpathSync(repoDir);
  const external = !(target === root || target.startsWith(root + sep));
  return { dir: target, external, rel: external ? null : relative(root, target) };
}

/**
 * Fail-closed check of one nested repo's metadata, returning the common dir to copy too (or null). A linked
 * worktree's gitdir (`<repo>/.git/worktrees/x`) holds only HEAD + index; its objects and refs live in the dir its
 * `commondir` file names, so copying the gitdir alone would lose the staged blobs. A repo whose objects depend on
 * `objects/info/alternates` (`git clone --shared|--reference`) keeps them in ANOTHER repo that is not copied, so
 * the salvage would be incomplete — THROW rather than report a salvage that cannot restore the work.
 */
export function nestedGitMeta(repoDir, { within = repoDir } = {}) {
  const g = nestedGitdir(repoDir);
  const guardAlternates = (d) => {
    if (existsSync(join(d, 'objects', 'info', 'alternates'))) throw new Error(`nested repo ${repoDir}: ${d} borrows objects via objects/info/alternates — not salvaging`);
    // External gitdirs and common dirs are each relocated independently of the nested work tree.
    if (storeLinkedOut(join(d, 'objects'))) throw new Error(`nested repo ${repoDir}: linked object store cannot survive relocation — not salvaging`);
  };
  guardAlternates(g.dir);
  let commondir = null;
  const cf = join(g.dir, 'commondir');
  if (existsSync(cf)) {
    commondir = realpathSync(resolve(g.dir, readFileSync(cf, 'utf8').trim()));
    // Held to the shape of a gitdir, and inside the lane: it is copied whole.
    const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
    if (!(existsSync(join(commondir, 'HEAD')) && isDir(join(commondir, 'objects')) && isDir(join(commondir, 'refs')))) {
      throw new Error(`nested repo ${repoDir}: commondir does not look like a git directory — not salvaging`);
    }
    if (!commondir.startsWith(realpathSync(within) + sep)) throw new Error(`nested repo ${repoDir}: commondir is outside the lane — not salvaging`);
    guardAlternates(commondir);
  }
  if (g.external && !g.dir.startsWith(realpathSync(within) + sep)) throw new Error(`nested repo ${repoDir}: gitdir is outside the lane — not salvaging`);
  return { gitdir: g.external ? g.dir : null, inTreeRel: g.external ? null : g.rel, commondir };
}

/** An earlier save is only reused while it is younger than this. Reuse only stops the same lane being saved again
 *  on every retry, so a day is enough. A reused row keeps its first `ts`; the index expires rows 14 days after it
 *  (`salvage-index.mjs`), so a reused save keeps at least 13 more days. */
export const SALVAGE_REUSE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Keep ordinary names; escape separators and percent signs without collapsing distinct inputs. The digest
 *  fallback bounds file names; `%h` cannot begin a percent encoding, so its namespace is separate. */
function salvageSlug(name) {
  const text = String(name);
  const encoded = encodeURIComponent(text).replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/\.\./g, '%2E%2E'); // `..` is also forbidden inside a git ref component.
  return encoded.length <= 180 ? encoded : `%h${textSha256(text)}`;
}

/** A file's sha256, read in blocks (a patch can be far larger than a string may be). `tick` runs before each block
 *  and may throw, which ends the read. */
function fileSha256(path, { tick = () => {} } = {}) {
  const hash = createHash('sha256');
  const block = Buffer.alloc(1024 * 1024);
  const fd = openSync(path, 'r');
  try {
    let n;
    while ((tick(), n = readSync(fd, block, 0, block.length, null)) > 0) hash.update(block.subarray(0, n));
  } finally { closeSync(fd); }
  return hash.digest('hex');
}

/** git writes the patch straight into the new file: no size limit here, a non-zero exit throws, then flush. */
function writePatch(dir, path, from, to) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    if (to) git(dir, ['diff', '--binary', from, to], { stdio: ['ignore', fd, 'pipe'] });
    fsyncSync(fd);
  } finally { closeSync(fd); }
}

/** The run's own folder: `mkdir` must NOT find it there, so a second run in the same second takes the next stamp. */
function claimOutDir(poolDir, now) {
  privateDir(dirname(poolDir));
  privateDir(poolDir);
  for (let i = 0; i < 600; i++) {
    const stamp = salvageStamp(new Date(now.getTime() + i * 1000));
    const outDir = join(poolDir, stamp);
    try { mkdirSync(outDir, { mode: 0o700 }); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    return { stamp, outDir };
  }
  throw new Error(`no free salvage folder under ${poolDir}`);
}

/** Remove the unfinished folder this run made: only this lane's own files, then the folder if nothing else is in it. */
function removeOwnDir(outDir, made, lane) {
  const st = lstatSync(outDir);
  if (!st.isDirectory() || st.dev !== made.dev || st.ino !== made.ino) return;
  for (const name of readdirSync(outDir)) if (name.startsWith(`lane-${lane}.`)) rmSync(join(outDir, name), { recursive: true, force: true });
  rmdirSync(outDir); // refuses a folder that still holds another writer's file (pool-leftovers.mjs)
}

/** The bundle's objects, read and checked whole. `git bundle verify` alone only checks the header and the
 *  prerequisites, so it passes a damaged pack; `unbundle` into a throwaway object store checks the pack itself. */
function verifyBundleContent(dir, bundle) {
  git(dir, ['bundle', 'verify', bundle]);
  const objects = resolve(dir, git(dir, ['rev-parse', '--git-path', 'objects']).trim());
  const tmp = mkdtempSync(join(tmpdir(), 'lane-salvage-verify-'));
  try {
    mkdirSync(join(tmp, 'pack'));
    git(dir, ['bundle', 'unbundle', bundle], { env: { ...process.env, GIT_OBJECT_DIRECTORY: tmp, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects } });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const textSha256 = (text) => createHash('sha256').update(text).digest('hex');

/** The commits a bundle expects its reader to have already: the `-<sha>` lines of its header. */
function bundlePrerequisites(bundle) {
  const block = Buffer.alloc(1024 * 1024);
  const fd = openSync(bundle, 'r');
  let header;
  try { header = block.subarray(0, readSync(fd, block, 0, block.length, 0)).toString('latin1'); } finally { closeSync(fd); }
  const end = header.indexOf('\n\n');
  if (end < 0) throw new Error(`no header end in ${bundle}`);
  return header.slice(0, end).split('\n').filter((l) => l.startsWith('-')).map((l) => l.slice(1).split(' ')[0]);
}

/** Was the row written for the same holder, cards, pull requests and checked-out branch? Missing equals only missing. */
function sameOwner(row, who) {
  const same = (a, b) => (a ?? null) === (b ?? null);
  const list = (v) => JSON.stringify([...v].map(String).sort());
  if (/^lane-pool-(salvage|reclaim)$/.test(who.lastHolder.purpose)) return same(row.branch, who.branch)
    && ['cards', 'prs'].every((k) => who[k].every((v) => row[k].map(String).includes(String(v))));
  return ['purpose', 'holder', 'session', 'item', 'pr'].every((k) => same(row.lastHolder[k], who.lastHolder[k]))
    && list(row.cards) === list(who.cards) && list(row.prs) === list(who.prs) && same(row.branch, who.branch);
}

/** Does this index row hold ALL of the content found now? Any doubt (a throw included) is "no". */
function isCompleteSave(row, { dir, lane, salvageRoot, pool, snapshots, bundled, branchRef, who }) {
  if (row.branchRef !== branchRef || !sameOwner(row, who)) return false;
  // Throws when the branch does not resolve today. Where it stands does not matter (see the prerequisites below).
  const base = git(dir, ['rev-parse', '--verify', '--quiet', `${originRef(branchRef)}^{commit}`]).trim();
  const outDir = join(salvageRoot, pool, row.stamp);
  if (row.outDir !== outDir || !lstatSync(outDir).isDirectory()) return false;
  if (row.litter.length || row.nestedRepos.length) return false;
  if (row.snapshots.length !== snapshots.length || row.patches.length !== snapshots.length) return false;
  const prefix = join(outDir, `lane-${lane}`);
  for (const s of snapshots) {
    const worktree = s.worktree ?? null;
    const i = row.snapshots.findIndex((o) => o.worktree === worktree);
    const old = row.snapshots[i];
    if (!old || old.headSha !== s.headSha || !old.wipSha !== !s.wipSha) return false;
    const p = worktree ? `${prefix}.wt-${salvageSlug(worktree)}` : prefix;
    const patch = `${p}.uncommitted.patch`;
    if (row.patches[i] !== patch || !lstatSync(patch).isFile() || !lstatSync(`${p}.unpushed.txt`).isFile()) return false;
    if (fileSha256(patch) !== row.patchSha256[i]) return false;
    // The list on disk is the one the row recorded, and it is still what git would list today.
    const listed = row.unpushedSha256[i];
    if (fileSha256(`${p}.unpushed.txt`) !== listed || textSha256(s.unpushed) !== listed) return false;
  }
  // With nothing to bundle there is no bundle: a row that names one anyway is not trusted.
  if (!bundled.length) return !row.bundle;
  const bundle = `${prefix}.bundle`;
  if (row.bundle !== bundle || !lstatSync(bundle).isFile()) return false;
  // The very bytes git wrote. The content check below may borrow objects from this lane, so it cannot show one is missing.
  if (fileSha256(bundle) !== row.bundleSha256) return false;
  // The bundle only restores where its prerequisites are: they must still be IN the branch, not merely in this
  // clone. `merge-base --is-ancestor` exits non-zero (throws) otherwise.
  for (const sha of bundlePrerequisites(bundle)) git(dir, ['merge-base', '--is-ancestor', sha, base]);
  const heads = new Map(git(dir, ['bundle', 'list-heads', bundle]).split('\n').filter(Boolean)
    .map((line) => line.split(' ').reverse()));
  for (const b of bundled) {
    const old = heads.get(`refs/salvage/lane-${lane}-${row.stamp}${b.suffix}`);
    if (!old) return false;
    // A snapshot commit carries its own time, so it is compared by tree; every other commit must be the same one.
    if (b.tree ? git(dir, ['rev-parse', `${old}^{tree}`]).trim() !== b.tree : old !== b.sha) return false;
  }
  verifyBundleContent(dir, bundle);
  return true;
}

/** An earlier save that is relied on may have been written while the store was open to other accounts: narrow the
 *  store, the save's folder and the files its row names. The row may say anything, so all of it is checked before the
 *  first change: only what really lies in the store, with no link on the way, is narrowed, so only that is relied on. */
function narrowSave(row, salvageRoot, pool) {
  const store = resolve(salvageRoot);
  const realStore = realpathSync(store);
  const unlinked = (path) => realpathSync(path) === join(realStore, relative(store, resolve(path)));
  if (row.stamp && (typeof row.stamp !== 'string' || ['.', '..'].includes(row.stamp) || basename(row.stamp) !== row.stamp)) {
    throw new Error('the stamp of the earlier save is not a folder name');
  }
  const own = row.stamp && row.outDir === join(salvageRoot, pool, row.stamp) ? row.outDir : null;
  const folders = [salvageRoot, join(salvageRoot, pool), own].filter((folder) => folder && existsSync(folder));
  if (!folders.every(unlinked)) throw new Error('a folder of the earlier save is a link');
  const files = [salvageIndexPath(salvageRoot), row.bundle,
    ...(row.patches || []).flatMap((patch) => [patch, patch.replace(/\.uncommitted\.patch$/, '.unpushed.txt')])].filter(Boolean);
  for (const file of files) {
    if (!isIn(resolve(file), store)) throw new Error('a file of the earlier save is outside the store');
    // A link would pass the change on to what it points at.
    if (!lstatSync(file).isFile()) throw new Error('a file of the earlier save is not a regular file');
    if (!unlinked(file)) throw new Error('a file of the earlier save lies behind a link');
  }
  folders.forEach((folder) => privateDir(folder));
  for (const file of files) chmodSync(file, 0o600);
}

/** The newest index row of this pool and lane that already holds this content completely, or `null`. */
function findCompleteSave({ salvageRoot, pool, lane, now, ...found }) {
  let lines;
  try { lines = readFileSync(salvageIndexPath(salvageRoot), 'utf8').split('\n'); } catch { return null; }
  const rows = [];
  for (const line of lines) {
    try {
      const row = JSON.parse(line);
      if (row.pool === pool && String(row.lane) === String(lane)) rows.push(row);
    } catch { /* a torn or empty line */ }
  }
  // `salvage-index.mjs` marks a row in place (`landed`, `landedAt`). A mark on ANY row of a folder rules it out.
  const landed = new Set(rows.filter((r) => r.landed || r.landedAt).map((r) => r.stamp));
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    try {
      if (row.landed !== false || landed.has(row.stamp) || row.expired || row.head !== found.snapshots[0].headSha) continue;
      const age = now.getTime() - Date.parse(row.ts);
      if (!(age >= 0 && age < SALVAGE_REUSE_MAX_AGE_MS)) continue;
      if (!isCompleteSave(row, { ...found, salvageRoot, pool, lane })) continue;
      narrowSave(row, salvageRoot, pool);
      return row;
    } catch { /* any doubt: this row proves nothing */ }
  }
  return null;
}

/** Name, size and time of everything under `paths` (not `.git`): the content a save copies as it is, which no git
 *  tree names. */
function copiedContentStamp(paths) {
  const hash = createHash('sha256');
  const visit = (path) => {
    let st; let names = [];
    try { st = lstatSync(path); if (st.isDirectory()) names = readdirSync(path).sort(); }
    catch { hash.update(`${path}\0unreadable\0`); return; }
    hash.update(st.isDirectory() ? `${path}\0` : `${path}\0${st.size}\0${st.mtimeMs}\0`);
    for (const name of names) if (name !== '.git') visit(join(path, name));
  };
  paths.forEach(visit);
  return hash.digest('hex');
}

/** Journal a failed save ONCE per lane, failure and content (stamps, shas and temp names change every pass). */
function tellSalvageFailure(dir, content, error) {
  const where = laneOfDir(dir);
  if (!where) return;
  // Masked before it is cut short, so a cut never leaves half of a URL login behind.
  const first = redactUrlCredentials(String(error?.message || error).split('\n')[0])
    .replace(/\d{8}-\d{6}/g, '<stamp>').replace(/[0-9a-f]{40,64}/g, '<sha>').replace(/lane-salvage-[a-z]+-\w{6}/g, '<tmp>');
  const salvageKey = createHash('sha256').update(JSON.stringify([first, error?.status ?? null, content])).digest('hex');
  const told = readLaneJournalTail(where.poolDir, { maxBytes: LANE_JOURNAL_MAX_BYTES })
    .some((e) => e?.action === 'salvage-failed' && e.lane === where.lane && e.salvageKey === salvageKey);
  if (told) return;
  journalLaneEvent(dir, {
    action: 'salvage-failed', salvageKey, loud: true,
    reason: `lane salvage failed, lane not reset: ${first.slice(0, 300)}`,
  });
}

/** Every ref and every entry of the stash list, as `{ref, sha, type, peeled, peeledType}`. Tracking refs are listed
 *  too: a clone about to be deleted may hold a commit under one that origin no longer has. */
function namedRefs(dir) {
  const refs = execFileSync('git', ['for-each-ref', '--format=%(objectname) %(objecttype) %(*objectname) %(*objecttype) %(refname)'], { ...readIn(dir), maxBuffer: READ_MAX })
    .split('\n').filter(Boolean).map((line) => {
      const [sha, type, peeled, peeledType, ref] = line.split(' ');
      return { ref, sha, type, peeled, peeledType };
    });
  if (!refs.some((r) => r.ref === 'refs/stash')) return refs;
  const stashes = execFileSync('git', ['rev-list', '--walk-reflogs', 'refs/stash'], { ...readIn(dir), maxBuffer: READ_MAX })
    .split('\n').filter(Boolean).map((sha, i) => ({ ref: `refs/stash-${i}`, sha, type: 'commit' }));
  return [...refs, ...stashes];
}

/** Why the refs of `dir` cannot be trusted to be listed in full, or `null`. Git warns about a ref it skips and still
 *  ends well, and says nothing at all about a ref folder it cannot open. Only a ref name is taken from git's words. */
export function refsTrouble(dir) {
  const read = spawnSync('git', ['for-each-ref', '--format=%(refname) %(objecttype) %(*objectname)'], { ...readIn(dir), maxBuffer: READ_MAX });
  if (read.status !== 0 || read.stderr) return /refs\/[\w./-]+/.exec(String(read.stderr))?.[0] ?? 'git reported a problem';
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { ...readIn(dir), maxBuffer: READ_MAX }).trim();
  const stack = [join(resolve(dir, common), 'refs')];
  while (stack.length) {
    const folder = stack.pop();
    try {
      for (const e of readdirSync(folder, { withFileTypes: true })) if (e.isDirectory()) stack.push(join(folder, e.name));
    } catch (e) { if (e.code !== 'ENOENT') return 'a ref folder cannot be read'; }
  }
  return null;
}

/** Those of `shas` that are commits this clone has. */
export function commitsPresent(dir, shas, extra) {
  if (!shas.length) return [];
  return execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
    { ...readIn(dir, { input: shas.map((sha) => `${sha}\n`).join(''), ...extra }), maxBuffer: READ_MAX })
    .split('\n').filter((line) => line.endsWith(' commit')).map((line) => line.split(' ')[0]);
}

/** The `<sha> <ref>` heads and the `-<sha>` prerequisites of a bundle's header (up to the first empty line). */
function bundleHeader(bundle) {
  const block = Buffer.alloc(1024 * 1024);
  const fd = openSync(bundle, 'r');
  let text;
  try { text = block.subarray(0, readSync(fd, block, 0, block.length, 0)).toString('utf8'); } finally { closeSync(fd); }
  const end = text.indexOf('\n\n');
  if (end < 0) throw new Error(`no header end in ${bundle}`);
  const lines = text.slice(0, end).split('\n');
  return {
    heads: lines.filter((l) => /^[0-9a-f]{40,64} /.test(l)),
    prerequisites: lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1).split(' ')[0]),
  };
}

/** Throws unless each commit that a bundle builds on is on origin: one that only the clone has goes away with it. */
function refusePrerequisitesOffOrigin(dir, bundle, prerequisites, left, { branchRef, liveShas }) {
  // Even the integration tracking ref can outlive a rewrite. Only live origin tips prove prerequisites.
  const origin = commitsPresent(dir, [...liveShas()], { timeout: left() }).map((rev) => `^${rev}\n`).join('');
  if (prerequisites.length && execFileSync('git', ['rev-list', '--max-count=1', '--stdin'],
    { ...readIn(dir, { timeout: left(), input: `${prerequisites.join('\n')}\n${origin}` }), maxBuffer: READ_MAX }).trim()) {
    throw new Error(`${bundle} needs a commit that is not on origin`);
  }
}

/** The heads of a bundle that restores from origin and itself alone; throws on any doubt. The check runs in a
 *  throwaway repository that borrows what the clone borrows, never the clone's own objects. */
function headsThatRestore(dir, bundle, left, { branchRef, liveShas }) {
  const { heads, prerequisites } = bundleHeader(bundle);
  refusePrerequisitesOffOrigin(dir, bundle, prerequisites, left, { branchRef, liveShas });
  const own = resolve(dir, execFileSync('git', ['rev-parse', '--git-path', 'objects'], { ...readIn(dir, { timeout: left() }), maxBuffer: READ_MAX }).trim());
  let borrowed = [];
  try { borrowed = readFileSync(join(own, 'info', 'alternates'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const clone = `${realpathSync(dir)}${sep}`;
  borrowed = borrowed.map((path) => realpathSync(resolve(own, path))).filter((path) => !path.startsWith(clone));
  const bytes = readFileSync(bundle);
  // The unpacking is done once per content and process; what origin holds is asked again at every look, above.
  const content = createHash('sha256').update(bytes).digest('hex');
  if (restoredContent.has(content)) {
    const known = restoredContent.get(content);
    if (!known) throw new Error(`${bundle} did not restore`);
    return known;
  }
  restoredContent.set(content, null);
  const tmp = mkdtempSync(join(tmpdir(), 'lane-salvage-verify-'));
  try {
    execFileSync('git', ['init', '--bare', '--quiet'], { ...readIn(tmp, { timeout: left() }), maxBuffer: READ_MAX });
    const alternates = join(tmp, 'objects', 'info', 'alternates');
    writeFileSync(alternates, borrowed.map((path) => `${path}\n`).join(''));
    execFileSync('git', ['update-ref', '--stdin'],
      { ...readIn(tmp, { timeout: left(), input: prerequisites.map((sha, i) => `create refs/base/${i} ${sha}\n`).join('') }), maxBuffer: READ_MAX });
    execFileSync('git', ['bundle', 'unbundle', '-'], { ...readIn(tmp, { timeout: left(), input: bytes }), maxBuffer: READ_MAX });
    const needed = execFileSync('git', ['rev-list', '--objects', '--stdin'], {
      ...readIn(tmp, { timeout: left(), input: [...heads.map((l) => l.split(' ')[0]), ...prerequisites.map((sha) => `^${sha}`)].map((rev) => `${rev}\n`).join('') }),
      maxBuffer: READ_MAX,
    }).split('\n').filter(Boolean).map((l) => l.split(' ')[0]);
    // Everything beyond the prerequisites is in the bundle itself, not merely somewhere borrowed.
    rmSync(alternates);
    const held = new Set(execFileSync('git', ['cat-file', '--batch-all-objects', '--batch-check'], { ...readIn(tmp, { timeout: left() }), maxBuffer: READ_MAX })
      .split('\n').map((l) => l.split(' ')[0]));
    if (needed.some((sha) => !held.has(sha))) throw new Error(`${bundle} does not hold all of what it lists`);
    restoredContent.set(content, new Set(heads));
    return restoredContent.get(content);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** By content hash: the heads that restore, or `null` for a content that did not. */
const restoredContent = new Map();
const BUNDLE_CHECK_LIMIT_MS = 60_000;

/** `refs` without the refs of an earlier save of this clone that a bundle in the store still holds, unchanged, and that
 *  origin can still complete. A row with no checksum counts only after its bundle restores. A row older than
 *  {@link SALVAGE_REUSE_MAX_AGE_MS} does not count, since the clean-up removes rows by age. A save that counts is
 *  narrowed to the owner. `onOverLimit` hears of a check the time limit cut off. */
export function notInStore(dir, refs, { salvageRoot, pool, lane, limitMs = BUNDLE_CHECK_LIMIT_MS, onOverLimit = () => {}, branchRef = 'origin/main', liveShas = () => [], now = new Date() }) {
  if (!refs.some((r) => r.ref.startsWith('refs/salvage/'))) return refs;
  const clone = `${realpathSync(dir)}${sep}`;
  // A bundle kept inside the clone goes away with it.
  const outside = (bundle) => !realpathSync(bundle).startsWith(clone);
  let lines = [];
  try { lines = readFileSync(salvageIndexPath(salvageRoot), 'utf8').split('\n'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const deadline = Date.now() + limitMs;
  const left = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw Object.assign(new Error('the time limit for checking saves is over'), { code: 'ETIMEDOUT' });
    return ms;
  };
  const wanted = new Set(refs.map((r) => `${r.sha} ${r.ref}`));
  const stored = new Set();
  const unsummed = [];
  for (const line of lines) {
    let bundle;
    try {
      const row = JSON.parse(line);
      if (row.pool !== pool || String(row.lane) !== String(lane) || row.expired) continue;
      // A row with neither a time nor a stamp is never removed by age.
      const written = Date.parse(row.ts);
      const age = now.getTime() - written;
      // A save dated after now says nothing about how long it has left.
      if (Number.isNaN(written) ? row.stamp : !(age >= 0 && age < SALVAGE_REUSE_MAX_AGE_MS)) continue;
      if (!row.bundleSha256) { if (row.bundle) unsummed.push(row); continue; }
      if (!outside(row.bundle)) continue;
      // The header first: only a bundle that lists a ref still wanted is read whole, and only within the time limit.
      const { heads, prerequisites } = bundleHeader(row.bundle);
      if (!heads.some((head) => wanted.has(head) && !stored.has(head))) continue;
      bundle = row.bundle;
      if (fileSha256(bundle, { tick: left }) !== row.bundleSha256) continue;
      refusePrerequisitesOffOrigin(dir, bundle, prerequisites, left, { branchRef, liveShas });
      narrowSave(row, salvageRoot, pool);
      for (const head of heads) stored.add(head);
    } catch (e) { // a torn line, a bundle that is gone or that origin cannot complete: its refs are carried again
      if (bundle && e.code === 'ETIMEDOUT') onOverLimit(bundle);
    }
  }
  let rest = refs.filter((r) => !stored.has(`${r.sha} ${r.ref}`));
  // The newest rows first: they list the most.
  for (const row of unsummed.reverse()) {
    const { bundle } = row;
    let heads;
    try {
      // The file is read again at each look: one that changed or went since its check counts as unchecked.
      if (!outside(bundle)) continue;
      const listed = new Set(bundleHeader(bundle).heads);
      if (!rest.some((r) => listed.has(`${r.sha} ${r.ref}`))) continue;
      heads = headsThatRestore(dir, bundle, left, { branchRef, liveShas });
      if (rest.some((r) => heads.has(`${r.sha} ${r.ref}`))) narrowSave(row, salvageRoot, pool);
    } catch (e) {
      if (e.code === 'ETIMEDOUT') onOverLimit(bundle);
      continue;
    }
    rest = rest.filter((r) => !heads.has(`${r.sha} ${r.ref}`));
  }
  return rest;
}

/** The last check before SAVED, from the other side: each commit the clone names is on origin or in the bundle, and
 *  each entry of an index that differs from its HEAD is in a tree the bundle carries. */
function refuseUnaccounted(dir, { snapshots, bundled, refs, onOrigin }) {
  const odd = refs.find((r) => !(r.type === 'commit' || (r.type === 'tag' && r.peeledType === 'commit')));
  if (odd) throw kept(dir, `a ref that names something a save cannot carry, ${shown(odd.ref)},`);
  const named = [...snapshots.map((s) => s.headSha), ...refs.map((r) => r.peeled || r.sha)];
  const [left] = execFileSync('git', ['rev-list', '--stdin'],
    { ...readIn(dir, { input: `${[...named, ...bundled.map((b) => `^${b.sha}`)].join('\n')}\n${onOrigin}` }), maxBuffer: READ_MAX }).split('\n');
  if (left) throw kept(dir, `a commit that is neither on origin nor in the save, ${left},`);
  for (const s of snapshots) {
    if (!existsSync(s.dir)) continue;
    const unmerged = execFileSync('git', ['ls-files', '-u', '-z'], { ...readIn(s.dir), maxBuffer: READ_MAX });
    if (unmerged) throw kept(dir, 'unmerged entries in an index, which a save cannot carry,');
    const fields = execFileSync('git', ['diff-index', '--cached', '--raw', '-z', '--no-abbrev', '--no-renames', '--ita-invisible-in-index', '--diff-filter=d', '--ignore-submodules=dirty', 'HEAD'],
      { ...readIn(s.dir), maxBuffer: READ_MAX }).split('\0');
    const staged = [];
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const [, mode, , sha] = fields[i].split(' ');
      if (mode !== '160000') staged.push({ path: fields[i + 1], sha });
    }
    if (!staged.length) continue;
    const tips = [s.wipSha, s.stagedSha].filter(Boolean).map((sha) => `${sha}\n`).join('');
    const carried = new Set(tips && execFileSync('git', ['rev-list', '--no-walk', '--objects', '--stdin'], { ...readIn(s.dir, { input: tips }), maxBuffer: READ_MAX })
      .split('\n').map((line) => line.split(' ')[0]));
    const lost = staged.find((e) => !carried.has(e.sha));
    if (lost) throw kept(dir, `content in an index that the save does not hold, ${shown(lost.path)},`);
  }
}

/**
 * Salvage a whole lane: snapshot the lane + every litter worktree, copy every UNREGISTERED
 * `.claude/worktrees/` item verbatim (#4273 — it cannot be captured as a git ref; it isn't one), write
 * bundle/patch/unpushed files, VERIFY the bundle carries every salvage ref, and append an index line. Throws
 * on any failure — the caller must not reset a lane whose salvage did not verify. Does NOT remove worktrees
 * or reset (see {@link removeLitterWorktrees}). When an earlier row already holds the same content completely,
 * that row is returned and nothing new is written.
 * @returns {{stamp:string, outDir:string, bundle:(string|null), refs:string[], snapshots:object[], worktrees:object[], litter:object[]}}
 */
export function salvageLane(options) {
  const found = { content: null, copied: [] };
  try { return saveLane(options, found); }
  catch (thrown) {
    const error = withoutGitText(thrown);
    try { tellSalvageFailure(options.dir, [found.content, copiedContentStamp(found.copied)], error); } catch { /* the first error is the one thrown */ }
    throw error;
  }
}

/** What git writes about a failure can repeat what stands in a lane's settings, so a failed git command is told by
 *  the command line and its exit status, with nothing git wrote. Every other error stays as it is. */
function withoutGitText(error) {
  try {
    if (error?.stderr === undefined) return error;
    const [said] = String(error.message).split('\n');
    const what = said.startsWith('Command failed: ') ? said : 'a git command failed during the save';
    return Object.assign(new Error(`${what} (exit ${error.status ?? error.code ?? 'unknown'})`), { status: error.status, code: error.code });
  } catch { return error; } // an error that cannot be looked at stays the one thrown
}

/** The most annotated-tag text one save takes: it is all held in memory while the save is written. */
const TAG_TEXT_LIMIT = 16 * 1024 * 1024;

/** The bytes of every annotated tag `refs` name, one entry for each ref with its own object, then of each tag that
 *  only another tag points to, under a label no ref can have (`<ref>^{tag}`). */
function tagObjects(dir, refs, limit) {
  const found = [];
  const read = new Map();
  let size = 0;
  /** Adds one entry; returns the tag this one points to, if it points to a tag. */
  const note = (ref, sha) => {
    const raw = read.get(sha) ?? execFileSync('git', ['cat-file', 'tag', sha], { ...readIn(dir, { encoding: null }), maxBuffer: READ_MAX });
    read.set(sha, raw);
    size += raw.length;
    if (size > limit) throw kept(dir, 'more tag text than a save takes,');
    found.push({ ref, sha, raw });
    return /^object ([0-9a-f]+)\ntype tag\n/.exec(raw.toString('latin1'))?.[1];
  };
  const chains = refs.filter((r) => r.type === 'tag').map(({ ref, sha }) => ({ ref, next: note(ref, sha) }));
  for (let { ref, next } of chains) {
    while (next && !read.has(next)) next = note(ref += '^{tag}', next);
  }
  return found;
}

function saveLane({ dir, lane, pool, branchRef, salvageRoot = resolveSalvageRoot(), now = new Date(), reason = '', meta = {}, includeLocalBranches = false, tagTextLimit = TAG_TEXT_LIMIT, liveShas = () => [] }, found) {
  refuseUnsavable(dir);
  const worktrees = listLitterWorktrees(dir);
  for (const w of worktrees) if (existsSync(w.path)) refuseUnsavable(w.path);
  const litter = listUnregisteredWorktreeLitter(dir);
  for (const at of [dir, ...worktrees.map((w) => w.path).filter((p) => existsSync(p))]) {
    if (operationStopped(at)) throw kept(dir, `a rebase, merge, cherry-pick, revert or bisect is stopped part way (${at === dir ? 'in the clone' : 'in a worktree'}),`);
  }
  const snapshots = [snapshotWorkTree(dir, { branchRef })];
  for (const w of worktrees) {
    try { lstatSync(w.path); } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      // Stale registration: its recorded HEAD can still live in the lane's shared object database.
      if (!w.head) continue;
      try { git(dir, ['cat-file', '-e', w.head]); } catch (e) { if (e?.status === 1) continue; throw e; } // only a genuinely absent object is skippable
      const aheadCount = wholeCount(git(dir, ['rev-list', '--count', `${originRef(branchRef)}..${w.head}`]));
      if (aheadCount > 0) {
        snapshots.push({ worktree: w.name, dir: w.path, headSha: w.head, wipSha: null, wipTree: null, aheadCount, dirtyCount: 0, refs: null, nestedRepos: [] });
      }
      continue;
    }
    snapshots.push({ worktree: w.name, ...snapshotWorkTree(w.path, { branchRef }) });
  }
  // Only refs with content not already on origin/<branch> go in the bundle (an all-prerequisite ref would make
  // git refuse or silently drop it). Prerequisites are origin/<branch> commits — never force-pushed, always fetchable.
  // Each is named by the suffix its ref takes after `refs/salvage/lane-N-<stamp>`.
  const bundled = [];
  for (const s of snapshots) {
    const wt = s.worktree ? `-wt-${salvageSlug(s.worktree)}` : '';
    if (s.aheadCount > 0) bundled.push({ suffix: `${wt}-head`, sha: s.headSha });
    if (s.wipSha) bundled.push({ suffix: `${wt}-wip`, sha: s.wipSha, tree: s.wipTree });
  }
  // A clone about to be DELETED (not just reset) also carries every ref and stash with commits origin does not
  // have — those die with the directory otherwise.
  const localRefs = [];
  if (includeLocalBranches) {
    const trouble = refsTrouble(dir);
    if (trouble) throw kept(dir, `its refs cannot be read cleanly (${trouble}),`);
  }
  const onOrigin = onOriginLines(dir, branchRef, includeLocalBranches);
  // Reusing an incremental save requires caller-supplied live origin evidence. Without it, carry the refs again.
  const refs = includeLocalBranches ? notInStore(dir, namedRefs(dir), { salvageRoot, pool, lane, branchRef, now, liveShas }) : [];
  for (const { sha, ref, type, peeledType } of refs) {
    if (type !== 'commit' && peeledType !== 'commit') continue; // refuseUnaccounted's case
    // No catch: the clone is deleted after this save, so a failed query must never read as "nothing unique".
    const unique = wholeCount(git(dir, ['rev-list', '--count', sha, '--not', originRef(branchRef)]));
    if (!unique || bundled.some((r) => r.sha === sha)) continue;
    let suffix = `-ref-${salvageSlug(ref.replace(/^refs\//, ''))}`;
    while (localRefs.some((r) => r.suffix === suffix)) suffix += '-again';
    const local = { suffix, sha };
    localRefs.push(local);
    bundled.push(local);
  }
  // A bundle leaves out an annotated tag whose commit it does not carry. Keep its raw object bytes:
  // tag messages need not be UTF-8, and decoding/re-encoding would change the object ID.
  const tags = tagObjects(dir, refs, tagTextLimit);
  refuseUnaccounted(dir, { snapshots, bundled, refs, onOrigin });
  refuseUncarriedHistory(dir, [...bundled.map((b) => b.sha)],
    snapshots.flatMap((s) => s.nestedRepos.map((path) => ({ path, folder: join(s.dir, path) }))), onOrigin);
  refuseUncarriedRepositories(dir, {
    saved: [dir, ...worktrees.map((w) => w.path)],
    nested: snapshots.flatMap((s) => s.nestedRepos.map((path) => join(s.dir, path))),
    litter: litter.map((i) => i.path),
    branchRef,
    onOrigin,
  });
  found.content = [snapshots.map((s) => [s.worktree ?? null, s.headSha, s.wipTree, s.stagedTree ?? null]), localRefs.map((r) => r.sha), litter.map((i) => i.rel)];
  found.copied = [...litter.map((i) => i.path), ...snapshots.flatMap((s) => s.nestedRepos.map((p) => join(s.dir, p)))];
  for (const s of snapshots) s.unpushed = s.aheadCount ? git(dir, ['log', '--oneline', `${originRef(branchRef)}..${s.headSha}`]) : '';
  let branch = null;
  try { branch = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim(); } catch { branch = null; }
  const worktreeBranches = worktrees.filter((w) => existsSync(w.path)).map((w) => { try { return git(w.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim(); } catch { return null; } }).filter(Boolean);
  const owned = { ...meta, worktreeBranches: [...(meta.worktreeBranches || []), ...worktreeBranches] };
  // An earlier save is compared by its trees, which do not show what was only in the index.
  if (!litter.length && !tags.length && snapshots.every((s) => !s.nestedRepos.length && !s.stagedSha)) {
    const who = buildSalvageRecord({ now, branch, meta: owned, refs: [], snapshots: [] });
    const saved = findCompleteSave({ dir, salvageRoot, pool, lane, now, snapshots, bundled, branchRef, who });
    if (saved) return { ...saved, worktrees };
  }
  const { stamp, outDir } = claimOutDir(join(salvageRoot, pool), now);
  let made = null;
  try {
    made = lstatSync(outDir);
    return writeSave({ dir, lane, pool, branchRef, salvageRoot, now, reason, branch, meta: owned, stamp, outDir, worktrees, litter, snapshots, bundled, localRefs, tags });
  } catch (error) {
    try { removeOwnDir(outDir, made, lane); } catch { /* the first error is the one thrown */ }
    throw error;
  }
}

/** Everything written into this run's folder, then the index row. */
function writeSave({ dir, lane, pool, branchRef, salvageRoot, now, reason, branch, meta, stamp, outDir, worktrees, litter, snapshots, bundled, localRefs, tags }) {
  for (const s of snapshots) writeSnapshotRefs(dir, s, salvageRefNames({ lane, stamp, worktree: s.worktree ?? null }));
  const base = `refs/salvage/lane-${lane}-${stamp}`;
  for (const local of localRefs) git(dir, ['update-ref', `${base}${local.suffix}`, local.sha]);
  const bundleRefs = bundled.map((b) => ({ ref: `${base}${b.suffix}`, sha: b.sha }));
  const prefix = join(outDir, `lane-${lane}`);
  const nestedCopies = snapshots.flatMap((s) => (s.nestedRepos || []).map((p) => {
    // Keep the lane-relative layout for worktree content too, avoiding collisions with the main tree.
    const rel = s.worktree ? join(WORKTREE_LITTER_PREFIX, s.worktree, p) : p;
    const dest = join(`${prefix}.nested-repos`, rel);
    privateDir(`${prefix}.nested-repos`);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    const src = join(s.dir, p);
    // A `.git` pointer file leads OUTSIDE the tree (e.g. <clone>/.git/nested-db): the verbatim copy alone would
    // keep only the pointer and lose every staged object once the stray clone is deleted. Resolve it BEFORE any
    // copy so an unresolvable pointer aborts the salvage with nothing half-written for this repo.
    const { gitdir, inTreeRel, commondir } = nestedGitMeta(src, { within: dir });
    copyLitterTreeSync(src, dest);
    const out = { rel, dest };
    if (gitdir) { out.gitdir = `${dest}.gitdir`; copyLitterTreeSync(gitdir, out.gitdir); }
    if (commondir) {
      // A linked-worktree gitdir names its common dir relatively; the copy sits elsewhere, so point the copy at
      // the copied common dir by absolute path (git accepts one) — the salvaged gitdir then opens as a repo.
      out.commondir = `${dest}.commondir`;
      copyLitterTreeSync(commondir, out.commondir);
      const gitdirCopy = out.gitdir || join(dest, inTreeRel);
      // The copied entry may be a link: remove it, then write a new file.
      rmSync(join(gitdirCopy, 'commondir'), { force: true });
      writeFileSync(join(gitdirCopy, 'commondir'), `${out.commondir}\n`, { flag: 'wx', mode: 0o600 });
    }
    return out;
  }));
  // #4273 — copy every unregistered `.claude/worktrees/` item BEFORE the caller's `git clean -fd` can delete
  // it. Mirrors each item's own relative path under `.claude/worktrees/` (never a sanitized/collapsed name),
  // so distinct items can never collide on a shared destination. A symlink is copied as itself, never
  // followed (no loops, no silently including a link's target content). Copying onto an existing regular
  // file or symlink refuses to silently clobber — a genuine failure here throws, aborting the whole salvage
  // exactly like a failed bundle-verify does (this function's existing throw-on-any-failure contract; the
  // caller must never reset/clean a lane whose salvage did not fully succeed). See `copyLitterTreeSync`'s own
  // docblock for why this is a hand-rolled walk rather than `fs.cpSync({recursive:true})` — a real, live-
  // reproduced crash, not a style preference.
  const litterDestRoot = `${prefix}.wt-litter`;
  const litterCopies = litter.map((item) => {
    const dest = join(litterDestRoot, item.rel);
    privateDir(litterDestRoot);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    copyLitterTreeSync(item.path, dest);
    return { rel: item.rel, dest };
  });
  let bundle = null;
  if (bundleRefs.length) {
    bundle = `${prefix}.bundle`;
    git(dir, ['bundle', 'create', bundle, ...bundleRefs.map((r) => r.ref), '--not', originRef(branchRef)]);
    chmodSync(bundle, 0o600);
    // Read back whole before its checksum is noted: the header check alone does not look at the packed content.
    verifyBundleContent(dir, bundle);
    const heads = git(dir, ['bundle', 'list-heads', bundle]);
    for (const r of bundleRefs) {
      if (!heads.includes(`${r.sha} ${r.ref}`)) throw new Error(`salvage bundle ${bundle} is missing ${r.ref} (${r.sha}) — not resetting lane-${lane}`);
    }
  }
  const patches = snapshots.map((s) => {
    const p = s.worktree ? `${prefix}.wt-${salvageSlug(s.worktree)}` : prefix;
    writePatch(dir, `${p}.uncommitted.patch`, s.headSha, s.wipSha);
    writeFileSync(`${p}.unpushed.txt`, s.unpushed, { mode: 0o600 });
    return `${p}.uncommitted.patch`;
  });
  const changedFiles = new Set();
  for (const s of snapshots) {
    const tip = s.wipSha || s.headSha;
    try {
      const base = git(dir, ['merge-base', originRef(branchRef), tip]).trim();
      for (const f of git(dir, ['diff', '--name-only', base, tip]).split('\n').filter(Boolean)) changedFiles.add(f);
    } catch { /* unrelated history — the patch file still holds the diff */ }
  }
  const record = buildSalvageRecord({
    now, pool, lane, dir, stamp, outDir, bundle, reason, branch, meta,
    refs: bundleRefs.map((r) => r.ref),
    localRefs: snapshots.flatMap((s) => [s.refs.head, s.refs.wip].filter(Boolean)),
    snapshots: snapshots.map((s) => ({ worktree: s.worktree ?? null, headSha: s.headSha, wipSha: s.wipSha, aheadCount: s.aheadCount, dirtyCount: s.dirtyCount })),
    changedFiles: [...changedFiles].sort(),
    patches,
    litter: litterCopies,
  });
  record.nestedRepos = nestedCopies;
  if (snapshots.some((s) => s.stagedSha)) record.stagedContent = true;
  if (tags.length) {
    record.tagText = `${prefix}.tags.txt`;
    // Keep the existing framing: ref/sha line, object bytes, batch's former newline, separator newline.
    writeFileSync(record.tagText, Buffer.concat(tags.flatMap((t) => [Buffer.from(`${t.ref} ${t.sha}\n`), t.raw, Buffer.from('\n\n')])), { mode: 0o600 });
  }
  record.patchSha256 = patches.map(fileSha256);
  record.bundleSha256 = bundle ? fileSha256(bundle) : null;
  record.unpushedSha256 = snapshots.map((s) => textSha256(s.unpushed));
  record.branchRef = branchRef;
  appendSalvageIndex(salvageRoot, record);
  return { ...record, worktrees };
}

/** Card ids (`NNNN` / `xSLUG`) and PR numbers derivable from a lane's lease purpose/holder/session and branch
 *  names (`fix-2748`, `ci-heal-2783`, `review-2778`, `build-4229`, `lane/4229-slug`, `lane/x9fbg1x-slug`). PURE. */
export function deriveSalvageTargets({ purpose = '', holder = '', session = '', branches = [], cards = [], prs = [] } = {}) {
  const cardIds = new Set(cards.map(String));
  const prNumbers = new Set(prs.map(Number).filter(Number.isInteger));
  for (const s of [purpose, holder, session].filter(Boolean)) {
    const m = /(?:^|[-_])(fix|ci-heal|review|rebase|heal)-(\d{3,5})(?:$|[-_])/.exec(s);
    if (m) prNumbers.add(Number(m[2]));
    const b = /(?:^|[-_])(?:build|conveyor|prepare|item)-(\d{3,5}|x[a-z0-9]{5,7})(?:$|[-_])/i.exec(s);
    if (b) cardIds.add(b[1]);
  }
  for (const br of branches.filter(Boolean)) {
    const m = /^(?:lane\/)?(\d{3,5}|x[a-z0-9]{5,7})-/i.exec(br) || /^worktree-(?:fix|ci-heal|review)-(\d{3,5})$/.exec(br);
    if (m && /^worktree-/.test(br)) prNumbers.add(Number(m[1]));
    else if (m) cardIds.add(m[1]);
  }
  return { cards: [...cardIds], prs: [...prNumbers] };
}

/** PURE: the index row. `landed:false` until {@link refreshSalvageIndex} proves the content is on main.
 *  `litter` (#4273) is the `{rel, dest}` list of unregistered `.claude/worktrees/` content copied verbatim
 *  (never a git ref — it isn't git content), so a later audit / recovery can find it the same way as the
 *  bundle/patches. */
export function buildSalvageRecord({ now, pool, lane, dir, stamp, outDir, bundle, reason = '', branch = null, meta = {}, refs, localRefs = refs, snapshots, changedFiles = [], patches = [], litter = [] }) {
  const lh = meta.lastHolder || {};
  const targets = deriveSalvageTargets({
    purpose: lh.purpose, holder: lh.holder, session: lh.session,
    branches: [branch, ...(meta.worktreeBranches || [])],
    cards: [...(meta.cards || []), ...(lh.item ? [lh.item] : [])],
    prs: [...(meta.prs || []), ...(lh.pr ? [lh.pr] : [])],
  });
  return {
    ts: now.toISOString(), pool, lane, dir, stamp, outDir, bundle, patches, litter, reason,
    lastHolder: { purpose: lh.purpose ?? null, holder: lh.holder ?? null, session: lh.session ?? null, item: lh.item ?? null, pr: lh.pr ?? null },
    branch, head: snapshots[0]?.headSha ?? null, cards: targets.cards, prs: targets.prs,
    changedFiles, refs, localRefs, snapshots, landed: false,
    recover: bundle ? `git fetch ${bundle} 'refs/salvage/*:refs/salvage/*'` : null,
  };
}

export function salvageIndexPath(salvageRoot = resolveSalvageRoot()) { return join(salvageRoot, 'index.jsonl'); }

/** How long an append waits for a rewrite of the index to finish. */
const SALVAGE_INDEX_LOCK_TIMEOUT_MS = 30_000;

/** Does the file end in the middle of a line (a torn earlier write)? A missing or empty file does not. */
function endsMidLine(path) {
  let fd;
  try { fd = openSync(path, 'r'); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  try {
    const { size } = statSync(path);
    if (!size) return false;
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally { closeSync(fd); }
}

/** Appends under the same lock as the rewrite (`salvage-index.mjs#updateSalvageIndex`), so a rewrite can never
 *  drop the new row. Throws when the lock cannot be taken: the caller keeps what it was about to remove. */
export function appendSalvageIndex(salvageRoot, record) {
  privateDir(salvageRoot);
  const path = salvageIndexPath(salvageRoot);
  withFileLock(`${path}.lock`, () => {
    appendFileSync(path, `${endsMidLine(path) ? '\n' : ''}${JSON.stringify(record)}\n`, { mode: 0o600 });
    chmodSync(path, 0o600);
  }, { timeoutMs: SALVAGE_INDEX_LOCK_TIMEOUT_MS });
}

/** Remove the (already-salvaged) litter worktrees properly, then prune stale worktree metadata. */
export function removeLitterWorktrees(dir, worktrees) {
  const removed = [];
  for (const w of worktrees) {
    try { git(dir, ['worktree', 'remove', '--force', '--force', w.path]); removed.push(w.name); } catch { /* prune below; clean handles dirs */ }
  }
  try { git(dir, ['worktree', 'prune']); } catch { /* best-effort */ }
  const litterRoot = join(dir, '.claude', 'worktrees');
  if (existsSync(litterRoot)) { try { rmSync(litterRoot, { recursive: false }); } catch { /* not empty — left for the report */ } }
  return removed;
}
