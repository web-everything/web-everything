/** Branch-only queue preparation. Number allocation and reservations share the drain numbering mutex. */
import { appendCardLedgerRows } from './card-number-ledger.mjs';
import { resolveCardNumbering } from './policy-cascade.mjs';
import { accountFacts, ourAccount } from './our-account.mjs';
import { isTransientReadFailure } from './drain-api-reads.mjs';
import { execFileSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname, basename, relative, isAbsolute, resolve, posix } from 'node:path';
import { isHash, isNum, idFromName } from '../backlog/id.mjs';
import { numberPendingHashes } from '../lane-drain.mjs';
import { withNumberingLock } from '../readiness/drain-lock.mjs';
import { queueStatePath } from './drain-merge-strategy.mjs';
import { workflowEditHold } from './merge-queue-enqueue.mjs';
import { proveHumanOnlyLicense as defaultProveHumanOnlyLicense } from './human-only-enqueue-license.mjs';
import { appendDaemonEvent } from './daemon-events.mjs';
import { keepCallerRestrictions } from './lane-git-hardening.mjs';

const SETTING = 'scripts/settings/merge-queue-numbering.json';
const ENV = 'WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE';
const lines = (value) => Array.isArray(value) ? value : String(value).split(/\r?\n/).filter(Boolean);
// Path lists come from `git ls-tree/ls-files -z`: line output C-quotes non-ASCII and special-character
// names, which every backlog regex would then miss. NUL-free text (arrays aside) is a newline list.
const paths = (value) => Array.isArray(value) ? value
  : String(value).includes('\0') ? String(value).split('\0').filter(Boolean) : lines(value);
const LS_BACKLOG = (tree) => ['ls-tree', '-r', '-z', '--name-only', tree, '--', 'backlog/'];
const cardId = (path) => idFromName(basename(path, '.md'));
const jitSubject = /^drain: JIT-number (.+) at land \(#2288\)$/;
/**
 * Identity allowlist comes only from already accepted main, never from the PR.
 * Do not cap the commit count: newer assignments by another author must not expire
 * an established drain identity. Bound the read by time and output size instead.
 */
export function trustedDrainAuthors({ cwd = process.cwd(), exec = execFileSync } = {}) {
  try {
    // A recent-commit cutoff would revoke an established author when another drain
    // identity numbers 100 cards. Bound the read by time and bytes instead.
    const history = exec('git', ['log', '--grep=^drain: JIT-number ', '--format=%an%x00%ae%x00%s', 'origin/main'], { cwd, encoding: 'utf8', stdio: 'pipe', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    return new Set(lines(history).flatMap(line => {
      const [name, email, subject] = line.split('\0');
      return name && email && jitSubject.test(subject ?? '') ? [`${name}\0${email}`] : [];
    }));
  } catch { return new Set(); }
}

export function trustedDrainSubject(commit, authors) {
  return commit && authors?.has(`${commit.author?.name}\0${commit.author?.email}`)
    && jitSubject.test(commit.subject ?? '') ? commit.subject : null;
}
export const hashBacklogFiles = (files) => paths(files).filter((p) => /^backlog\/[^/]+\.md$/.test(p) && isHash(cardId(p)));
export const isMergeGroupCiRun = (env = process.env) => env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'merge_group';
/** Temporary ids are unconditionally refused in merge-group CI, independent of drain settings. */
export function mergeGroupHashRefusals({ env = process.env, files }) {
  if (!isMergeGroupCiRun(env)) return [];
  return hashBacklogFiles(files).map((file) => `Backlog file "${shownText(file)}" would land on main with a NON-NUMERIC leading id — a temporary (hash) id can never enter main through the merge queue; the drain numbers cards on the PR branch before enqueue. This merge group is refused (unconditional, no setting disables it)`);
}

export const BRANCH_NUMBERING_CI_CONTRACT = 'drain-branch-numbering-ci-v1';

export function mainAcceptsBranchNumbering({ cwd = process.cwd(), exec = execFileSync } = {}) {
  try {
    return String(exec('git', ['show', 'origin/main:scripts/lib/queue-branch-numbering.mjs'], { cwd, encoding: 'utf8', stdio: 'pipe' })).includes(BRANCH_NUMBERING_CI_CONTRACT);
  } catch { return false; }
}

/**
 * Birth hash → number pairs the drain assigned on this branch. A later collision-heal commit that moves a
 * drain-assigned number (`#5979→#5321`) carries the pair to the new number; a heal never exempts a number
 * the drain did not assign first (PR #5042: xaxezem→#5979 by the drain, then #5979→#5321 by the heal).
 * Heal subjects: nnn-collision-heal.mjs / pr-land.mjs (`(#a→#b, #c→#d)`) and rebase-drop-manifest.mjs
 * (`, renumber #a→#b/#c→#d`). Walked parents-first (`--topo-order --reverse`), never by commit date.
 */
export function drainNumberedPairs({ cwd, exec = execFileSync, base = 'origin/main' }) {
  try {
    const authors = trustedDrainAuthors({ cwd, exec });
    const subjects = exec('git', ['log', '--topo-order', '--reverse', '--format=%an%x00%ae%x00%s', `${base}..HEAD`], { cwd, encoding: 'utf8', stdio: 'pipe' });
    let pairs = new Set();
    for (const line of lines(subjects)) {
      const [name, email, text = ''] = line.split('\0');
      // Only a drain commit by an author accepted `main` already trusts can ASSIGN a pair. A heal subject only
      // moves a pair that assignment already produced, so it can never exempt a number the drain did not hand out.
      const subject = trustedDrainSubject({ author: { name, email }, subject: text }, authors);
      const match = subject?.match(/^drain: JIT-number (.+) at land \(#2288\)$/);
      if (match) {
        for (const assignment of match[1].split(', ')) {
          const pair = assignment.match(/^(x[0-9a-z]{6})→#(\d+)$/);
          if (pair) pairs.add(`${pair[1]}→${Number(pair[2])}`);
        }
        continue;
      }
      const heal = text.match(/^backlog: heal new-item id collision\(s\) (?:pre-check|on land) \((.+)\) \(#(?:2222|2071)\)$/)
        || text.match(/^drain: rebase .+, renumber (#\d+→#\d+(?:\/#\d+→#\d+)*)$/);
      if (!heal) continue;
      const moves = new Map();
      for (const move of heal[1].split(/, |\//)) {
        const m = move.match(/^#(\d+)→#(\d+)$/);
        if (m) moves.set(Number(m[1]), Number(m[2]));
      }
      pairs = new Set([...pairs].map((pair) => {
        const [hash, num] = pair.split('→');
        return moves.has(Number(num)) ? `${hash}→${moves.get(Number(num))}` : pair;
      }));
    }
    return pairs;
  } catch { return new Set(); }
}

/** drain-branch-numbering-ci-v1: exempt only birth hashes paired with their drain-recorded number. */
export function exemptDrainNumberedItems(items, { drainNumbered }) {
  return items.filter((item) => !(isHash(item.bornAs) && drainNumbered.has(`${item.bornAs}→${Number(item.num)}`)));
}

const boolean = (v) => ({ on: true, true: true, 1: true, off: false, false: false, 0: false })[String(v).toLowerCase()];

export function resolveQueueNumbering({ env = process.env, readFile = nodeFs.readFileSync } = {}) {
  let value = true, source = 'default';
  const invalid = [];
  const apply = (raw, from) => {
    if (raw === undefined) return;
    const parsed = boolean(raw);
    if (typeof parsed !== 'boolean') invalid.push(`${from}=${String(raw)} ignored (expected on/off/true/false/1/0)`);
    else { value = parsed; source = from; }
  };
  try { apply(JSON.parse(readFile(new URL('../settings/merge-queue-numbering.json', import.meta.url), 'utf8'))?.mergeQueue?.numberCardsBeforeEnqueue, SETTING); }
  catch (e) { if (e.code !== 'ENOENT') invalid.push(`${SETTING} unreadable: ${e.message}`); }
  apply(env[ENV], ENV);
  return { value, source, invalid };
}

export function logQueueNumbering(setting = resolveQueueNumbering(), log = process.stderr) {
  log.write(`merge-queue: numberCardsBeforeEnqueue=${setting.value ? 'on' : 'off'} (${setting.source})\n`);
  for (const message of setting.invalid) log.write(`  ⚠ ${message}\n`);
  return setting.value;
}

export function reservationPlan(mainFiles, reservations, isOpen) {
  const mainIds = new Set(paths(mainFiles).filter((p) => /^backlog\/[^/]+\.md$/.test(p)).map(cardId).filter(isNum).map(Number));
  const kept = reservations.filter((r) => !r.nnns.every((n) => mainIds.has(Number(n))) && isOpen(r.repo, r.num) !== false);
  const max = [...mainIds, ...kept.flatMap((r) => r.nnns.map(Number))].reduce((m, n) => Math.max(m, n), 0);
  return { reservations: kept, minNext: max + 1 };
}

function readReservations(fs, path) {
  try {
    const state = JSON.parse(fs.readFileSync(path, 'utf8'));
    if (!Array.isArray(state?.reservations) || state.reservations.some((r) => !r || !Number.isInteger(r.num) || r.num <= 0 ||
      !(r.repo === null || typeof r.repo === 'string') || typeof r.headRef !== 'string' || typeof r.at !== 'string' ||
      !Array.isArray(r.nnns) || r.nnns.some((n) => !/^\d+$/.test(String(n)) || !Number.isSafeInteger(Number(n)) || Number(n) < 1))) throw new Error('invalid reservation schema');
    return state.reservations;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw new Error(`reservation state unreadable (${path}): ${e.message}; left untouched`);
  }
}

/** Unknown/missing repo listings retain reservations; a narrowed --only listing is not proof of closure. */
export function openReservationPr(context, repo, num) {
  const prs = context?.prsByRepo?.get(repo);
  if (!prs) return undefined;
  if (prs.some((p) => Number(p.number) === Number(num))) return true;
  return context.contextComplete ? false : undefined;
}

const hooksDisabledEnv = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' };

const SCOPED_ENV_RE = /^GIT_(CONFIG|ALLOW_PROTOCOL$|PROTOCOL_FROM_USER$|GRAFT_FILE$)/;

/** The hooks pin over `env`, with only those of its git settings that make git stricter. */
const numberingEnv = (env) => {
  const pinned = { ...env, ...hooksDisabledEnv };
  delete pinned.GIT_CONFIG_PARAMETERS;
  return keepCallerRestrictions(pinned, env);
};

/** Synchronous scope: imported numbering helpers spawn git with the inherited environment. */
export function withHooksDisabled(fn) {
  const previous = { ...process.env };
  const scoped = numberingEnv(previous);
  const keys = [...new Set([...Object.keys(previous), ...Object.keys(scoped)])].filter((key) => SCOPED_ENV_RE.test(key));
  const apply = (env) => {
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  };
  apply(scoped);
  try { return fn(); }
  finally { apply(previous); }
}

const numberingStatePath = () => join(dirname(queueStatePath()), 'drain-merge-queue-numbering.json');
// A NUL-delimited (-z) path list is returned untrimmed: trim() would strip a leading-whitespace name
// (sorted first) into a different path. Explicit maxBuffer: the full ls-files list nears Node's 1 MiB default.
const safeGit = (exec, cwd) => (args, root = cwd, env = {}) => {
  const childEnv = numberingEnv({ ...process.env, ...env });
  const out = String(exec('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
    env: childEnv }));
  return args.includes('-z') || (args[0] === 'cat-file' && args[1] === 'blob') ? out : out.trim();
};

/** Materialize numberPendingHashes' readers and rename sources, retaining the complete index. */
export function addNumberingWorktree(git, worktree, rev) {
  git(['worktree', 'add', '--no-checkout', '--detach', worktree, rev]);
  const dirs = ['backlog/', 'docs/agent/', 'agent-memory-src/', 'scripts/conveyor/flows/', 'scripts/conveyor/soak/breaks/'];
  // Let listing failures propagate: missing rename sources would silently break parity.
  const tracked = paths(git(['ls-tree', '-r', '-z', '--name-only', rev], worktree));
  const pendingHashes = hashBacklogFiles(tracked).map(cardId);
  const extraPatterns = tracked.filter(path => !dirs.some(dir => path.startsWith(dir)) && pendingHashes.some(hash => path.includes(hash)))
    .map(path => {
      if (/[\r\n]/.test(path)) throw new Error('newline in sparse tracked path refused');
      // Anchored literal gitignore patterns must not expand metacharacters or lose spaces.
      return '/' + path.replace(/[\\*?\[\] ]/g, '\\$&').replace(/^[#!]/, '\\$&');
    });
  const sparsePath = resolve(worktree, git(['rev-parse', '--git-path', 'info/sparse-checkout'], worktree));
  nodeFs.mkdirSync(dirname(sparsePath), { recursive: true });
  // numberPendingHashes (lane-drain.mjs) reads backlog, docs, memory, flows and soak breaks.
  // applyLedger's pathRenames also renames on-disk files embedding pending hashes (e.g. reports).
  // Include those tracked sources even outside the five readers so existsSync cannot drop a rename.
  // Non-cone patterns omit unrelated files from disk, while skip-worktree index entries
  // preserve them in commits: numbering produces a byte-identical tree to a full checkout.
  // Guarded by "has golden parity with full checkout" in __tests__/queue-branch-numbering.test.mjs:
  // all five readers, 150 unrelated files, and report renames outside the reader directories.
  // Its exact reports/ tree listing proves numbered destinations exist and hash sources are gone;
  // full and sparse Git tree IDs must match in both worktree and HEAD read modes.
  nodeFs.writeFileSync(sparsePath, [...dirs.map(dir => `/${dir}`), ...extraPatterns].join('\n') + '\n');
  git(['-c', 'core.sparseCheckout=true', '-c', 'core.sparseCheckoutCone=false', 'read-tree', '-mu', 'HEAD'], worktree);
}

// __tests__/queue-branch-numbering.test.mjs: "forces HEAD reads only during branch numbering"
// covers inherited/absent values and restoration on success/throw; "holds unswept hash-path
// citations identically" proves the full-tree citation guard against a real sparse worktree.
function numberInSparseWorktree(number, worktree, options) {
  const previous = process.env.WE_JIT_READ_SOURCE;
  // Sparse worktrees support only HEAD reads: the unswept-citation grep must see the whole tree.
  process.env.WE_JIT_READ_SOURCE = 'head';
  try { return number(worktree, options); }
  finally {
    if (previous === undefined) delete process.env.WE_JIT_READ_SOURCE;
    else process.env.WE_JIT_READ_SOURCE = previous;
  }
}

function requireHeadNumberingReads(n) {
  if ((n.committed || n.assigned?.length || n.droppedDuplicates?.length) && n.readSource !== 'head') {
    throw new Error(`numbering refused: sparse worktree requires HEAD reads but read source was '${n.readSource ?? 'missing'}' (HEAD batch read failed or exceeded its cap)`);
  }
}

/** Validate the complete tree without lstat-ing paths omitted by sparse population. */
export function assertTrackedTreeEntries(lsTreeZOutput, readBlob) {
  if (lsTreeZOutput && !lsTreeZOutput.endsWith('\0')) throw new Error('unsafe tracked path');
  const directories = new Set();
  const entries = lsTreeZOutput.split('\0').filter(Boolean).map(entry => {
    const match = /^([0-9]{6}) ([a-z]+) ([0-9a-f]{40}|[0-9a-f]{64})\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error('unsafe tracked path');
    const [, mode, type, sha, path] = match;
    const parts = path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('unsafe tracked path');
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join('/'));
    return { mode, type, sha, path };
  });
  const symlinks = entries.filter(entry => entry.mode === '120000').map(entry => entry.path);
  for (const { mode, type, sha, path } of entries) {
    if (mode === '120000' && type === 'blob') {
      if (!['.claude/skills', '.claude/agent-memory'].includes(path)) throw new Error(`symlinked tracked path refused: ${path}`);
      const target = readBlob(sha);
      // Only leading parent segments are safe to normalize without resolving filesystem links.
      // The assertTrackedTreeEntries tests "refuses a chained convenience link", "refuses a
      // convenience link targeting %s", and "refuses a later parent segment" defend these guards.
      if (typeof target !== 'string' || target.replace(/^(?:\.\.\/)*/, '').split('/').some(part => !part || part === '.' || part === '..' || part.includes('\0')))
        throw new Error(`symlinked path escapes worktree: ${path}`);
      const normalized = posix.normalize(posix.join(posix.dirname(path), target));
      if (!target || posix.isAbsolute(target) || normalized === '.' || normalized === '..' || normalized.startsWith('../'))
        throw new Error(`symlinked path escapes worktree: ${path}`);
      if (symlinks.some(link => normalized === link || normalized.startsWith(link + '/') || link.startsWith(normalized + '/')))
        throw new Error(`symlinked tracked path refused: ${path}`);
      if (!directories.has(normalized)) throw new Error(`symlinked non-directory refused: ${path}`);
    } else if (type !== 'blob' || !['100644', '100755'].includes(mode)) {
      throw new Error(`non-regular tracked path refused: ${path}`);
    }
  }
}
// Card names from a PR branch are untrusted: strip controls, line separators and bidi overrides before logging.
// C0, DEL and C1 (NEL, CSI), line/paragraph separators, and bidi marks/overrides/isolates.
const UNSAFE_SHOWN = (n) => n < 0x20 || (n >= 0x7f && n <= 0x9f) || n === 0x2028 || n === 0x2029 || n === 0x061c
  || n === 0x200e || n === 0x200f || (n >= 0x202a && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069);
const shownText = (text) => [...String(text)].map((c) => UNSAFE_SHOWN(c.codePointAt(0)) ? ' ' : c).join('');
const shownPaths = (files) => files.map(shownText).join(', ');

/** Caller holds the numbering mutex and has refreshed origin/main. Unknown PRs retain reservations. */
export function fallbackMinNext({ cwd = process.cwd(), exec = execFileSync, fs = nodeFs, statePath = numberingStatePath() } = {}) {
  const files = safeGit(exec, cwd)(LS_BACKLOG('origin/main'));
  return reservationPlan(files, readReservations(fs, statePath), () => undefined).minNext;
}

/** Reject both a symlinked card and a symlinked parent before any PR-content IO. */
export function assertWorktreeCard(worktree, path, fs = nodeFs) {
  const allowed = /^backlog\/[^/]+\.md$/.test(path) || /^backlog\/raised-by\/\d+\/[A-Za-z0-9._-]+\.md$/.test(path);
  if (!allowed || path.includes('..') || path.includes('\0')) throw new Error('unsafe backlog card path');
  if (fs.lstatSync(join(worktree, 'backlog')).isSymbolicLink() || fs.lstatSync(join(worktree, path)).isSymbolicLink()) throw new Error(`symlinked backlog card refused: ${path}`);
  assertWorktreeFile(worktree, path, fs);
}

function assertWorktreeFile(worktree, path, fs) {
  const parts = path.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.includes('\0')) || path.startsWith('/')) throw new Error('unsafe tracked path');
  for (let i = 1; i <= parts.length; i++) {
    const target = join(worktree, ...parts.slice(0, i));
    let stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) {
      // WE tracks convenience directory links (.claude/skills and agent-memory).
      // Only those directory links may survive; their full resolved target is confined.
      const directoryLink = ['.claude/skills', '.claude/agent-memory'].includes(parts.slice(0, i).join('/'));
      if (!directoryLink) throw new Error(`symlinked tracked path refused: ${path}`);
      const rel = relative(fs.realpathSync(worktree), fs.realpathSync(target));
      if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error(`symlinked path escapes worktree: ${path}`);
      stat = fs.statSync(target);
      if (!stat.isDirectory()) throw new Error(`symlinked non-directory refused: ${path}`);
      if (i === parts.length) continue;
    }
    if (i === parts.length ? !stat.isFile() : !stat.isDirectory()) throw new Error(`non-regular tracked path refused: ${path}`);
  }
}

/** Recover stranded main hashes even when this pass enqueued or merged nothing. */
export function repairHashOnMain({ cwd = process.cwd(), exec = execFileSync, fs = nodeFs,
  statePath = numberingStatePath(), lock = withNumberingLock, number = numberPendingHashes, log = process.stderr } = {}) {
  return withHooksDisabled(() => {
    const git = safeGit(exec, cwd);
    let temporary;
    try {
      const outcome = lock(() => {
        git(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
        const files = hashBacklogFiles(git(LS_BACKLOG('origin/main')));
        if (!files.length) return { assigned: [], committed: false, pushed: false, files };
        const minNext = fallbackMinNext({ cwd, exec, fs, statePath });
        temporary = fs.mkdtempSync(join(tmpdir(), 'queue-main-repair-'));
        const worktree = join(temporary, 'tree');
        addNumberingWorktree(git, worktree, 'origin/main');
        fs.mkdirSync(join(worktree, '.claude/skills/batch-backlog-items'), { recursive: true });
        const n = numberInSparseWorktree(number, worktree, { minNext });
        requireHeadNumberingReads(n);
        if (n.error || !n.committed || hashBacklogFiles(git(['ls-files', 'backlog/', '-z'], worktree)).length)
          throw new Error(n.error || 'hash numbering did not commit a complete repair');
        git(['push', '--no-verify', 'origin', 'HEAD:refs/heads/main'], worktree, { MAIN_PUSH_OK: '1' });
        log.write(`  ⚠ FALLBACK: hash card(s) ${shownPaths(files)} on main — numbered and pushed to main so the queue is not blocked\n`);
        return { ...n, pushed: true, files };
      }, { runUnlockedOnContention: false });
      if (outcome.ran === false) throw new Error('numbering mutex refused — retry next pass');
      return outcome.result;
    } catch (e) {
      const warning = `main hash repair failed: ${e.message}`;
      log.write(`  ⚠ WARNING: ${warning}\n`);
      return { assigned: [], committed: false, pushed: false, warning };
    } finally {
      if (temporary) {
        try { git(['worktree', 'remove', '--force', join(temporary, 'tree')]); }
        catch (e) { log.write(`  ⚠ WARNING: main hash repair worktree cleanup failed: ${e.message}\n`); }
        finally { fs.rmSync(temporary, { recursive: true, force: true }); }
      }
    }
  });
}

/** Name WHICH card is still a hash after numbering and WHY (the drain's `held` reasons), so the fixer can act on it. */
export function pendingAfterNumberingReason(pending, held = []) {
  const byHash = new Map((held || []).filter((h) => h?.hash).map((h) => [h.hash, h.reason]));
  const parts = paths(pending).map((p) => {
    const why = byHash.get(cardId(p));
    return `${p}: ${why || 'numbering left it unnumbered with no recorded reason'}`;
  });
  return `hash card(s) still pending after numbering — ${parts.join('; ')}. Fixer: drop or renumber the listed card(s) on the PR branch (a card already numbered on main must not stay as a hash card)`;
}

export function prepareBranchBeforeEnqueue({ c, traceHeadSha, cwd = process.cwd(), isLocal = true,
  isOpen = () => undefined, statePath = numberingStatePath(),
  exec = execFileSync, fs = nodeFs, lock = withNumberingLock, number = numberPendingHashes,
  now = () => new Date().toISOString(), shadow, appendLedger = appendCardLedgerRows,
  env = process.env, log = process.stderr, codeRoot = dirname(fileURLToPath(import.meta.url)) } = {}) {
  const policy = resolveCardNumbering({ env });
  shadow ??= policy.value.shadow;
  return withHooksDisabled(() => {
    let temporary, pushedHead;
    const git = safeGit(exec, cwd);
    const pinned = () => {
      if (git(['ls-remote', '--heads', 'origin', `refs/heads/${c.headRef}`]).split(/\s/)[0] !== traceHeadSha) throw new Error('remote branch head moved from judged head');
    };
    try {
      if (!c.headRef || c.headRef === 'main') throw new Error('refusing missing headRef or main');
      git(['check-ref-format', `refs/heads/${c.headRef}`]);
      pinned();
      git(['fetch', 'origin', `refs/heads/${c.headRef}`, '+refs/heads/main:refs/remotes/origin/main']);
      temporary = fs.mkdtempSync(join(tmpdir(), 'queue-numbering-'));
      const worktree = join(temporary, 'tree');
      addNumberingWorktree(git, worktree, traceHeadSha);
      const tracked = () => paths(git(['ls-files', 'backlog/', '-z'], worktree));
      const files = tracked();
      // A hash-free pinned tree needs no numbering writes. Ordinary tracked symlinks
      // must not block enqueue just because serial mode always requests preparation.
      if (!hashBacklogFiles(files).length) return { action: 'final' };
      for (const path of files) assertWorktreeCard(worktree, path, fs);
      // Numbering also rewrites references in docs, memory, flows and soak files.
      // Validate the entire tracked tree, including ledger parents, before calling it.
      assertTrackedTreeEntries(git(['ls-tree', '-r', '-z', 'HEAD'], worktree), sha => git(['cat-file', 'blob', sha], worktree));
      const outcome = lock(() => {
        pinned();
        const state = readReservations(fs, statePath);
        // Refresh the main floor while holding the same mutex as every allocation writer.
        git(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
        // Preflight BEFORE any commit or push: the later acceptance restamp runs from this checkout and refuses
        // when it is stale, which used to leave a pushed, renumbered, red PR. Any unreadable input refuses.
        // Both the data checkout (cwd) and the checkout this module (and so the restamp script) loads from.
        for (const [label, root] of [['drain checkout', cwd], ['drain code checkout', codeRoot]]) {
          // The allocation fetch above refreshed only cwd; code may live in a separate clone.
          if (root !== cwd) git(['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main'], root);
          const behind = git(['rev-list', '--count', 'HEAD..origin/main'], root);
          if (!/^\d+$/.test(behind)) throw new Error(`${label} freshness unreadable (${shownText(behind).slice(0, 80)})`);
          if (Number(behind) > 0) throw new Error(`${label} is ${behind} commit(s) behind origin/main; the restamp would refuse, so nothing was committed or pushed`);
        }
        const mainFiles = git(LS_BACKLOG('origin/main'));
        const plan = reservationPlan(mainFiles, state, isOpen);
        // The drain ledger is local-only; fresh worktrees need its directory even when skills are untracked.
        fs.mkdirSync(join(worktree, '.claude/skills/batch-backlog-items'), { recursive: true });
        const n = numberInSparseWorktree(number, worktree, { minNext: plan.minNext });
        requireHeadNumberingReads(n);
        if (n.error) throw new Error(n.error);
        const pending = hashBacklogFiles(tracked());
        if (pending.length) throw new Error(pendingAfterNumberingReason(pending, n.held));
        if ((n.assigned?.length || n.droppedDuplicates?.length) && !n.committed) throw new Error('numbering commit failed');
        // Numbers must be free on origin/main and above its highest, and numbered names must be card-id shaped.
        const mainNums = paths(mainFiles).filter((p) => /^backlog\/[^/]+\.md$/.test(p)).map(cardId).filter(isNum).map(Number);
        const mainMax = mainNums.reduce((m, v) => Math.max(m, v), 0);
        const badNumbers = (n.assigned || []).filter((a) => !/^\d+$/.test(String(a.nnn)) || Number(a.nnn) <= mainMax || mainNums.includes(Number(a.nnn)));
        // Apply branch additions/deletions since the merge base to main's paths. Absence from
        // the PR alone is not a deletion: main may have added that path after branching.
        // Disable rename detection so a genuine slug rename removes its old path and adds its new one.
        const changedNames = new Set(paths(git(['diff', '--no-renames', '--name-only', '--diff-filter=AD', '-z', 'origin/main...HEAD', '--', 'backlog/'], worktree)));
        const branchNames = new Set(tracked());
        const mergedNames = new Set([
          ...paths(mainFiles).filter(p => !changedNames.has(p) || branchNames.has(p)),
          ...[...branchNames].filter(p => changedNames.has(p)),
        ]);
        // Check both trees: duplicates on the PR remain invalid even if main deleted a path.
        const badNames = [branchNames, mergedNames].flatMap(names => {
          const seen = new Set();
          return [...names].filter((p) => /^backlog\/[^/]+\.md$/.test(p) && isNum(cardId(p))).filter((p) => {
            const id = Number(cardId(p));
            const bad = seen.has(id);
            seen.add(id);
            return bad;
          });
        });
        if (badNames.length) throw new Error(`numbered card name(s) not valid against origin/main (collision with main or duplicate number): ${badNames.map(shownText).join(', ')}`);
        if (badNumbers.length) throw new Error(`numbered card(s) not valid against origin/main (highest ${mainMax}): ${badNumbers.map((a) => shownText(`${a.hash}→${a.nnn}`)).join(', ')}`);
        const newHead = git(['rev-parse', 'HEAD'], worktree);
        // Persist BEFORE publication: a crash or an ambiguous push failure must never release allocated numbers.
        const nnns = (n.assigned || []).map((a) => Number(a.nnn));
        const reservations = [...plan.reservations, ...(nnns.length ? [{ repo: c.repo ?? null, num: Number(c.num), headRef: c.headRef, nnns, at: now() }] : [])];
        fs.mkdirSync(dirname(statePath), { recursive: true });
        const tmp = `${statePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify({ reservations }, null, 2)}\n`);
        fs.renameSync(tmp, statePath);
        pinned();
        git(['push', '--no-verify', 'origin', `HEAD:refs/heads/${c.headRef}`], worktree);
        pushedHead = newHead;
        if (shadow && n.assigned?.length) {
          try {
            const name = String(c.repo || 'we').split('/').pop();
            const repo = name === 'web-everything' ? 'we' : name;
            appendLedger({ repo, board: cwd, lockHeld: true, ledgerAuth: policy.value.ledgerAuth, env,
              ...(env.WE_CARD_LEDGER_SIGNING_KEY ? { sign: { keyPath: env.WE_CARD_LEDGER_SIGNING_KEY } } : {}),
              rows: n.assigned.map(a => ({ id: a.hash, num: Number(a.nnn), pr: Number(c.num), at: now(), by: 'drain', kind: 'shadow' })) });
          } catch (e) {
            try { log.write(`  WARNING: shadow card ledger write failed: ${String(e.message || e).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500)}\n`); } catch { /* warning cannot block enqueue */ }
          }
        }
        return { action: 'numbered', newHead, assigned: n.assigned || [] };
      }, { runUnlockedOnContention: false });
      if (outcome.ran === false) throw new Error('numbering mutex refused — retry next pass');
      return outcome.result;
    // Refusal text can carry raw tracked-path names (guards, fs errors): sanitize once, here, before any log or event.
    } catch (e) { return { action: 'skip', reason: `merge-queue: branch numbering refused: ${shownText(e.message || e)}` }; }
    finally {
      if (temporary) {
        try {
          try { git(['worktree', 'remove', '--force', join(temporary, 'tree')]); }
          finally { fs.rmSync(temporary, { recursive: true, force: true }); }
        } catch (e) { return { action: 'skip', reason: `merge-queue: worktree cleanup failed: ${e.message}${pushedHead ? `; push already happened at ${pushedHead}` : ''}` }; }
      }
    }
  });
}

/** Keep the cascade hook small; never enqueue after a write or refusal. */
export function finishBranchPreparation(out, { c, revalidationAborted, needsAcceptanceRestamp, restampAcceptance, log = process.stderr, emit = appendDaemonEvent }) {
  if (out.action === 'final') return true;
  let reason = out.reason;
  if (out.action === 'numbered') {
    reason = `merge-queue: numbered card(s) on branch before enqueue → ${out.newHead.slice(0, 9)}`;
    if (needsAcceptanceRestamp(c, { action: 'rebased' })) {
      const rs = restampAcceptance({ pr: c.num, repo: c.repo, newHead: out.newHead });
      if (!rs.ok) reason += `; acceptance re-stamp failed: ${String(rs.reason).slice(0, 200)}`;
    }
  } else if (out.action === 'skip') {
    try {
      void Promise.resolve(emit({ kind: 'needs-you', pr: c.num, daemon: 'drain',
        detail: isTransientReadFailure(reason)
          ? `PR #${c.num}: branch numbering read failed transiently (${reason}) - the PR was not enqueued; retry note: the next pass re-reads it, nothing to do`
          : `PR #${c.num}: branch numbering refused (${reason}) - the PR was not enqueued; fix the cause or number it by hand` })).catch(() => {});
    } catch { /* Coordination events must never interrupt branch preparation. */ }
  }
  revalidationAborted.push({ num: c.num, repo: c.repo, reason });
  log.write(`  ↻ PR ${c.num} ${reason} — not enqueued this pass\n`);
  return false;
}

/** Number only drain-eligible queue entries; alert humans to dequeue held hash cards for branch numbering. */
export function sweepQueuedHashCards({ repo, cwd = process.cwd(), exec = execFileSync, log = process.stderr,
  prepare = prepareBranchBeforeEnqueue, isOpen, emit = appendDaemonEvent,
  proveHumanOnlyLicense = defaultProveHumanOnlyLicense } = {}) {
  const result = { dequeued: [], numbered: [], skipped: [], errors: [] };
  const event = (kind, pr, detail) => {
    try { void Promise.resolve(emit({ kind, pr, daemon: 'drain', detail })).catch(() => {}); }
    catch { /* Coordination events must never interrupt the sweep. */ }
  };
  const skip = (num, reason, files = []) => {
    result.skipped.push({ num, reason });
    event('queue-dequeue-skipped', num, { reason });
    if ((reason === 'human-only' || reason === 'human-enqueued') && files.length) {
      event('needs-you', num, `PR #${num} was queued by a human while its backlog card(s) ${shownPaths(files)} are still unnumbered; it will fail the merge group. Dequeue and re-queue it after the drain numbers its branch.`);
    }
    log.write(`  ⇠ PR ${num} dequeue skipped: ${reason} — left queued${reason === 'changed-files-unreadable' ? '; retry on next pass' : ''}\n`);
  };
  const fail = (num, e) => {
    const reason = String(e.message || e);
    result.errors.push({ num, reason });
    log.write(`  ⚠ merge-queue sweep${num == null ? '' : ` PR ${num}`}: ${reason}\n`);
  };
  const run = (cmd, args) => exec(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const graphql = (query, fields) => {
    const response = JSON.parse(run('gh', ['api', 'graphql', '-f', `query=${query}`, ...fields.flatMap((field) => ['-f', field])]));
    if (response.errors?.length) throw new Error(response.errors.map((e) => e.message).join('; '));
    return response;
  };
  try {
    const [owner, name] = repo.split('/');
    const queue = graphql('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){mergeQueue(branch:"main"){entries(first:100){nodes{id state enqueuer{__typename login ... on Bot{databaseId} ... on User{databaseId}}pullRequest{id number headRefName headRefOid isCrossRepository}}}}}}', [`owner=${owner}`, `name=${name}`]);
    for (const { pullRequest: pr, enqueuer } of queue.data.repository.mergeQueue?.entries.nodes || []) {
      if (pr.isCrossRepository) continue;
      try {
        run('git', ['fetch', 'origin', `refs/heads/${pr.headRefName}`]);
        const files = hashBacklogFiles(run('git', LS_BACKLOG(pr.headRefOid)));
        if (!files.length) continue;
        let changedFiles;
        try {
          // NUL delimiters preserve unusual paths; disabling renames exposes both old and new workflow paths.
          changedFiles = run('git', ['diff', '--name-only', '--no-renames', '-z', `origin/main...${pr.headRefOid}`]).split('\0').filter(Boolean);
        } catch {
          skip(pr.number, 'changed-files-unreadable');
          continue;
        }
        const hold = workflowEditHold({ files: changedFiles, expectedCount: changedFiles.length });
        let licensed = false;
        if (hold.humanOnly) {
          try {
            const license = proveHumanOnlyLicense({ repo, pr: pr.number, headSha: pr.headRefOid, cwd, exec });
            licensed = license?.licensed === true && ['exact', 'numbering', 'mechanical'].includes(license.tier);
          } catch { /* Unreadable approval retains the human-only hold. */ }
        }
        if (hold.hold && !licensed) {
          skip(pr.number, hold.humanOnly ? 'human-only' : 'changed-files-unreadable', files);
          continue;
        }
        const login = enqueuer?.login;
        if (typeof login !== 'string' || !login) {
          skip(pr.number, 'enqueuer-unknown');
          continue;
        }
        // One of our bots, by the account GitHub names (type and number); anything else is left queued.
        if (ourAccount(accountFacts({ author: enqueuer }))?.type !== 'Bot') {
          skip(pr.number, 'human-enqueued', files);
          continue;
        }
        graphql('mutation($id:ID!){dequeuePullRequest(input:{id:$id}){mergeQueueEntry{id}}}', [`id=${pr.id}`]);
        result.dequeued.push(pr.number);
        event('queue-dequeued', pr.number, { reason: 'hash-cards-numbering', files: files.map(shownText) });
        log.write(`  ⇠ PR ${pr.number} DEQUEUED: carries hash card(s) ${shownPaths(files)} — numbering on its branch, re-enqueued after CI\n`);
        const out = prepare({ c: { num: pr.number, repo: null, headRef: pr.headRefName, item: null, hasManifest: false }, traceHeadSha: pr.headRefOid, cwd, isLocal: true, isOpen });
        log.write(`  ↻ PR ${pr.number} queue branch preparation: ${out.action}${out.reason ? ` — ${out.reason}` : ''}${out.newHead ? ` → ${out.newHead}` : ''}\n`);
        if (out.action === 'numbered') result.numbered.push(pr.number);
        else if (out.action === 'skip') fail(pr.number, out.reason);
      } catch (e) { fail(pr.number, e); }
    }
  } catch (e) { fail(null, e); }
  return result;
}

export function probeQueuedLand(cwd, { exec = execFileSync, log = process.stderr } = {}) {
  const assigned = [];
  try {
    exec('git', ['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const files = hashBacklogFiles(exec('git', LS_BACKLOG('origin/main'), { cwd, encoding: 'utf8' }));
    if (!files.length) return { assigned, committed: false, files };
    const warning = `hash card(s) ${shownPaths(files)} on main after a queued land — not pushed; the merge_group gate should have refused it`;
    log.write(`  ⚠ WARNING: ${warning}\n`);
    return { assigned, committed: false, files, warning };
  } catch (e) {
    const warning = `queued-land numbering probe failed — not pushed: ${e.message}`;
    log.write(`  ⚠ WARNING: ${warning}\n`);
    return { assigned, committed: false, warning };
  }
}
