/** Host-local, append-only accounting. Observations may include concurrent Codex runs;
 * quota deltas are bucket percentage points, not exact per-run billing. */
import { appendFileSync, mkdirSync, readdirSync, statSync, fstatSync, lstatSync, realpathSync, openSync, readSync, closeSync } from 'node:fs';
import { basename, dirname, join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { daemonConveyorStateRoot } from './daemon-last-good.mjs';
import { readGit } from './proc-read.mjs';
import { laneGitHardeningEnv, hardenLaneGitArgs, laneFilterDrivers, LANE_CONFIG_LIST_ARGS } from './lane-git-hardening.mjs';
import { ghRepoSlug, canonicalizeSlug } from './constellation-repos.mjs';

/** Persist an identity, never a remote's credentials, query string, or fragment. */
function usageRepoSlug(value) {
  if (typeof value !== 'string') return null;
  let path = value.trim();
  if (path.includes('://')) {
    try {
      const url = new URL(path);
      if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return null;
      path = url.pathname.replace(/^\//, '');
    } catch { return null; }
  } else if (path.includes(':')) {
    const match = /^(?:[^/@:\s]+@)?[\w.-]+:([^\s]+)$/.exec(path);
    if (!match) return null;
    path = match[1];
  }
  path = path.replace(/\.git$/i, '');
  if (!path.includes('/')) {
    try { return ghRepoSlug(path); } catch { return null; }
  }
  return /^[A-Za-z0-9_-][A-Za-z0-9._-]*\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(path) ? canonicalizeSlug(path) : null;
}

export function codexUsageLedgerPath(env = process.env) {
  return env.WE_CODEX_USAGE_LEDGER || join(daemonConveyorStateRoot(env), 'codex-usage.jsonl');
}

/** Newest event timestamp wins within the eight newest rollouts by mtime; read at most 256 KiB each. */
export function readCodexQuota(env = process.env) {
  if (env.WE_CAPACITY_READERS === 'off') return null;
  try {
    const files = [];
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, e.name);
        if (e.isDirectory()) walk(path);
        else if (e.isFile() && e.name.endsWith('.jsonl')) files.push(path);
      }
    };
    walk(join(env.CODEX_HOME || join(homedir(), '.codex'), 'sessions'));
    let newest = null;
    // Stat before opening: cap aggregate tail IO at 8 × 256 KiB. Older rollouts
    // are outside the evidence horizon; refresh a rollout or use an operator reading.
    const recent = files.map(path => ({ path, mtime: statSync(path).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime).slice(0, 8);
    for (const { path } of recent) {
      let fd;
      let lines, mtime;
      try {
        fd = openSync(path, 'r');
        const stat = fstatSync(fd), size = stat.size;
        mtime = stat.mtimeMs;
        const buf = Buffer.alloc(Math.min(size, 256 * 1024));
        const bytes = readSync(fd, buf, 0, buf.length, size - buf.length);
        lines = buf.subarray(0, bytes).toString('utf8').split('\n');
        if (size > buf.length) lines.shift(); // Never parse a truncated first line.
      } finally { if (fd !== undefined) closeSync(fd); }
      for (const line of lines) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        const limits = e?.type === 'event_msg' && e.payload?.type === 'token_count' ? e.payload.rate_limits : null;
        if (limits?.limit_id === 'codex') {
          const at = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : NaN;
          if (!Number.isFinite(at)) continue; // Undated history cannot participate in event ordering.
          if (!newest || at >= newest.time) newest = { time: at, at: e.timestamp, limits, mtime };
        }
      }
    }
    const valid = w => Number.isFinite(w?.used_percent) && w.used_percent >= 0 && w.used_percent <= 100
      && Number.isFinite(w.resets_at) && w.resets_at > 0
      && Number.isFinite(w.window_minutes) && w.window_minutes > 0;
    // Validate the newest evidence, never fall back to an older percentage on format drift.
    if (!newest || !valid(newest.limits.primary) || (newest.limits.secondary != null && !valid(newest.limits.secondary))) return null;
    const window = ({ used_percent, resets_at, window_minutes }) => ({ used_percent, resets_at, window_minutes });
    return { ...window(newest.limits.primary), at: newest.at, mtime: newest.mtime,
      ...(newest.limits.secondary ? { secondary: window(newest.limits.secondary) } : {}) };
  } catch { /* absent/unreadable quota is unknown */ }
  return null;
}

/** Read a bounded ledger tail. Legacy rows infer resets from percentage drops; new rows identify windows. */
export function readCodexBurnRate({ env = process.env, now = Date.now(), lookbackHours = 24, window, read = readSync } = {}) {
  if (env.WE_CAPACITY_READERS === 'off') return null;
  let fd;
  try {
    if (!Number.isFinite(lookbackHours) || lookbackHours <= 0 || !window) return null;
    fd = openSync(codexUsageLedgerPath(env), 'r');
    const size = fstatSync(fd).size, buffer = Buffer.alloc(Math.min(size, 8 * 1024 * 1024));
    const bytes = read(fd, buffer, 0, buffer.length, size - buffer.length);
    const lines = buffer.subarray(0, bytes).toString('utf8').split('\n');
    if (size > buffer.length) lines.shift();
    const epoch = v => typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
    const reset = epoch(window.resetsAt);
    const start = Math.max(now - lookbackHours * 3600000, reset - window.lengthHours * 3600000);
    const rows = lines.flatMap(line => {
      try {
        const row = JSON.parse(line), at = Date.parse(row.at), used = row.quota?.after_used_percent;
        return Number.isFinite(at) && at >= start && at <= now && Number.isFinite(used) && used >= 0 && used <= 100
          ? [{ at, used, before: row.quota.before_used_percent, reset: row.quota.after_resets_at }] : [];
      } catch { return []; }
    }).sort((a, b) => a.at - b.at);
    let samples = [];
    for (const row of rows) {
      if (row.reset != null && epoch(row.reset) !== reset) { samples = []; continue; }
      if (row.used < samples.at(-1)?.used || (Number.isFinite(row.before) && row.used < row.before)) samples = [];
      samples.push(row);
    }
    const first = samples[0], last = samples.at(-1);
    if (samples.length < 2 || last.at <= first.at || last.used > window.usedPercent) return null;
    return (last.used - first.used) / ((last.at - first.at) / 3600000);
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

export function codexRunTokens(stdout = '') {
  const totals = { input: null, cached: null, output: null, reasoning: null };
  for (const line of String(stdout).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!['turn.completed', 'turn.failed'].includes(e?.type) || !e.usage) continue;
    for (const [key, field] of Object.entries({ input: 'input_tokens', cached: 'cached_input_tokens', output: 'output_tokens', reasoning: 'reasoning_output_tokens' })) {
      const value = e.usage[field] ?? (key === 'reasoning' ? e.usage.output_tokens_details?.reasoning_tokens : undefined);
      if (Number.isFinite(value)) totals[key] = (totals[key] ?? 0) + value;
    }
  }
  return totals;
}

const SESSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Codex's own id of the run, from its first event. */
function codexThreadId(stdout = '') {
  for (const line of String(stdout).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e?.type === 'thread.started') return typeof e.thread_id === 'string' && SESSION_ID.test(e.thread_id) ? e.thread_id : null;
  }
  return null;
}

/** Who started this run: the Claude session, else the launchd job. A helper agent has its parent's session id. */
function runStarter(env) {
  if (SESSION_ID.test(env.CLAUDE_CODE_SESSION_ID ?? '')) return { parentSessionId: env.CLAUDE_CODE_SESSION_ID };
  if (/^(?!application\.)[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+$/.test(env.XPC_SERVICE_NAME ?? '')) return { job: env.XPC_SERVICE_NAME.slice(0, 100) };
  return null;
}

/** One W3C Baggage member a parent put in the environment: an id only, a value of another shape is dropped. */
function runMember(env, name, shape = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/) {
  for (const member of String(env.BAGGAGE ?? '').split(',')) {
    const match = /^\s*([A-Za-z]+)\s*=\s*([^;\s]+)\s*(?:;.*)?$/.exec(member);
    if (match?.[1] === name && shape.test(match[2])) return match[2];
  }
  return null;
}

/** Pull request, repository and charge code: what the caller gave, else what was handed on. A handed pull request
 *  and repository stay a pair: neither is put beside another one of the caller. */
function runFacts(record, env) {
  const given = usageRepoSlug(record.repo);
  const handedRepo = usageRepoSlug(runMember(env, 'repo', /^[^,;\s]{1,200}$/));
  const handedPr = Number(runMember(env, 'change', /^[1-9]\d{0,9}$/)) || null;
  const samePr = record.pr == null || Number(record.pr) === handedPr;
  const pair = handedRepo && samePr && (!given || given === handedRepo);
  const pr = record.pr ?? (pair ? handedPr : null);
  const chargeCode = record.chargeCode ?? runMember(env, 'chargeCode');
  return {
    repo: given ?? (pair ? handedRepo : null) ?? usageRepoSlug(record.cwdRepo),
    ...(pr != null ? { pr } : {}),
    ...(chargeCode ? { chargeCode } : {}),
  };
}

function usageRow(record, env) {
  const before = record.quotaBefore?.used_percent ?? null;
  const after = record.quotaAfter?.used_percent ?? null;
  const sameWindow = record.quotaBefore?.resets_at === record.quotaAfter?.resets_at;
  return {
    at: record.at ?? new Date().toISOString(), model: record.model ?? null, effort: record.effort ?? null,
    taskKind: record.taskKind ?? 'unknown', caller: record.caller ?? 'unknown', ...runFacts(record, env),
    ...(record.card ? { card: record.card } : {}),
    // Names from the agent-activity standard (FLOW-ACT-048). Ids only: a value of another shape is dropped, never copied.
    helperSessionId: codexThreadId(record.stdout), step: runMember(env, 'step') ?? 'none', startedBy: runStarter(env),
    tokens: record.tokens ?? codexRunTokens(record.stdout),
    quota: { before_used_percent: before, after_used_percent: after,
      before_resets_at: record.quotaBefore?.resets_at ?? null, after_resets_at: record.quotaAfter?.resets_at ?? null,
      delta: Number.isFinite(before) && Number.isFinite(after) && sameWindow && after >= before ? after - before : null },
    durationMs: record.durationMs ?? null,
    outcome: { changedFiles: record.changedFiles ?? null, exit: record.exit ?? null, timedOut: Boolean(record.timedOut) },
  };
}

function appendRow(path, row, { append = appendFileSync, mkdir = mkdirSync }) {
  mkdir(dirname(path), { recursive: true });
  append(path, `${JSON.stringify(row)}\n`, { encoding: 'utf8', mode: 0o600 });
  return row;
}

export function appendCodexUsage(record, { env = process.env, ...io } = {}) {
  try { return appendRow(codexUsageLedgerPath(env), usageRow(record, env), io); } catch { return null; }
}

// Resolve existing files by identity, and missing files through their nearest existing parent.
// An unreadable or dangling alias is not evidence that the files are separate: let the append fail closed.
function ledgerIdentity(path, depth = 0) {
  if (depth > 64) throw new Error('usage ledger path is too deep');
  // Preserve symlink/.. traversal exactly as appendFileSync will see it.
  const absolute = isAbsolute(path) ? path : `${process.cwd()}/${path}`;
  try { return { path: realpathSync.native(absolute), stat: statSync(absolute, { bigint: true }) }; }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    try {
      lstatSync(absolute);
      throw new Error('usage ledger path has a dangling alias');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parent = dirname(absolute);
    if (parent === absolute) throw error;
    return { path: join(ledgerIdentity(parent, depth + 1).path, basename(absolute)), stat: null };
  }
}

function sameLedgerFile(left, right) {
  const a = ledgerIdentity(left), b = ledgerIdentity(right);
  if (a.stat && b.stat) return a.stat.dev === b.stat.dev && a.stat.ino === b.stat.ino;
  // Before creation, conservatively separate case/Unicode variants on every filesystem.
  return a.path.normalize('NFC').toLowerCase() === b.path.normalize('NFC').toLowerCase();
}

/** agy rows live beside the Codex ledger, not in it: its report and other counts take every ledger row for Codex. */
export function agyUsageLedgerPath(env = process.env) {
  const codex = codexUsageLedgerPath(env);
  const path = env.WE_AGY_USAGE_LEDGER || join(dirname(codex), 'agy-usage.jsonl');
  // Check fallback names too: an operator may have linked one to the Codex ledger already.
  let candidate = path;
  for (let attempt = 0; attempt < 8; attempt++, candidate += '.agy') {
    if (!sameLedgerFile(candidate, codex)) return candidate;
  }
  throw new Error('usage ledgers alias after eight fallback names');
}

/** agy's own counts in the ledger's names. The ledger's `input` holds the cached part; agy's `input_tokens` does not.
 *  What agy did not report stays unknown (null); a result without any input is no report. */
function agyRunFigures(stdout = '') {
  let usage, conversation;
  for (const line of String(stdout).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const id = e?.conversation_id ?? e?.result?.conversation_id;
    if (typeof id === 'string' && SESSION_ID.test(id)) conversation = id;
    if (e?.event === 'result') usage = e.result?.usage ?? usage;
  }
  const count = name => (Number.isFinite(usage?.[name]) && usage[name] >= 0 ? usage[name] : null);
  const fresh = count('input_tokens'), cached = count('cache_read_tokens');
  const reported = fresh + cached > 0;
  return {
    helperSessionId: conversation ?? null,
    tokens: { input: reported && fresh !== null && cached !== null ? fresh + cached : null, cached: reported ? cached : null,
      output: reported ? count('output_tokens') : null, reasoning: reported ? count('thinking_tokens') : null },
  };
}

/** One row for one agy launch, shaped like a Codex row. Never throws. */
export function appendAgyUsage(record, { env = process.env, ...io } = {}) {
  try {
    return appendRow(agyUsageLedgerPath(env), { provider: 'agy', ...usageRow({ ...record, tokens: {} }, env), ...agyRunFigures(record.stdout) }, io);
  } catch { return null; }
}

const SNAPSHOT_OUTPUT_BYTES = 8 * 1024 * 1024;
const SNAPSHOT_MAX_FILES = 4096;
const SNAPSHOT_MAX_TRACKED = 65536;

/** Metadata only: no content reads or executable Git conversions across a mutable worktree. */
function hashFileMetadata(hash, root, path) {
  const parts = path.split('/');
  if (isAbsolute(path) || parts.some(p => !p || p === '.' || p === '..')) throw Error('unsafe untracked path');
  hash.update(JSON.stringify(path));
  let file = root;
  for (const part of parts.slice(0, -1)) {
    file = join(file, part);
    let parent;
    try { parent = lstatSync(file); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update('missing');
      return;
    }
    if (!parent.isDirectory()) throw Error('snapshot parent is not a directory');
  }
  file = join(file, parts.at(-1));
  let stat;
  try {
    stat = lstatSync(file, { bigint: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    hash.update('missing');
    return;
  }
  if (!stat.isFile() && !stat.isSymbolicLink()) throw Error('unsupported snapshot file');
  hash.update(JSON.stringify([stat.mode, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String)));
}

function repositorySnapshot(cwd) {
  try {
    const root = realpathSync(cwd);
    const deadline = Date.now() + 5000;
    // Do not inherit Git directory/config overrides from the launching process.
    const env = laneGitHardeningEnv(Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))));
    Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' });
    const checkTime = () => { if (Date.now() >= deadline) throw Error('snapshot timeout'); };
    const git = (args) => {
      checkTime();
      return readGit(['-C', root, `--work-tree=${root}`, ...hardenLaneGitArgs(args)], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: Math.max(1, deadline - Date.now()), maxBuffer: SNAPSHOT_OUTPUT_BYTES });
    };
    // Refuse configured filters, but never rely on this check to secure a later diff:
    // ls-files/rev-parse/config do not execute clean/smudge/textconv drivers even if config changes.
    if (laneFilterDrivers(git(LANE_CONFIG_LIST_ARGS)).length) return null;
    // HEAD captures commits, stage entries capture index edits, and nanosecond metadata captures
    // worktree changes. Touches can count as changes; accounting never reads file contents.
    const tracked = git(['ls-files', '--stage', '--sparse', '-z']);
    const hash = createHash('sha256').update(JSON.stringify([git(['rev-parse', 'HEAD']), tracked]));
    const trackedPaths = tracked.split('\0').filter(Boolean).map(entry => {
      const tab = entry.indexOf('\t');
      if (tab < 0) throw Error('invalid index entry');
      return entry.slice(tab + 1);
    });
    if (trackedPaths.length > SNAPSHOT_MAX_TRACKED) return null;
    const paths = git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
    if (paths.length > SNAPSHOT_MAX_FILES) return null;
    for (const path of [...new Set(trackedPaths), ...paths]) {
      checkTime();
      hashFileMetadata(hash, root, path);
    }
    let repo = null;
    try { repo = usageRepoSlug(git(['config', '--get', 'remote.origin.url'])); } catch { /* no remote */ }
    return { hash: hash.digest('hex'), repo };
  } catch { return null; }
}

/** Wrap exactly one launch. Accounting cannot change its return value or error. */
export async function withCodexUsage(metadata, launch, { env = process.env, quota = readCodexQuota, snapshot = repositorySnapshot, now = Date.now, append = appendCodexUsage } = {}) {
  const safe = (fn, ...args) => { try { return fn(...args); } catch { return null; } };
  const before = safe(quota, env);
  const filesBefore = metadata.cwd ? safe(snapshot, metadata.cwd) : null;
  const start = safe(now);
  let result;
  let error;
  try { result = await launch(); return result; }
  catch (e) { error = e; throw e; }
  finally {
    const end = safe(now);
    const filesAfter = metadata.cwd ? safe(snapshot, metadata.cwd) : null;
    // The working folder's repository counts only when the caller named none, and after a handed one.
    safe(append, { ...metadata, repo: usageRepoSlug(metadata.repo), cwdRepo: metadata.repo == null ? filesBefore?.repo : null, stdout: result?.stdout ?? error?.stdout,
      quotaBefore: before, quotaAfter: safe(quota, env), durationMs: Number.isFinite(start) && Number.isFinite(end) ? end - start : null,
      changedFiles: metadata.changedFiles ?? (filesBefore && filesAfter ? filesBefore.hash !== filesAfter.hash : null),
      exit: error ? (Number.isInteger(error.status) ? error.status : Number.isInteger(error.code) ? error.code : null) : Number.isInteger(result?.code) ? result.code : null,
      timedOut: result?.timedOut ?? error?.timedOut,
    }, { env });
  }
}
