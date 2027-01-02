/**
 * @file scripts/lib/verdict-ledger-io.mjs
 * @description THE GIT IO-SHELL OF THE VERDICT LEDGER (ledger plan slice C1 = #3255 part 1; plan section 3.2).
 *   Fetch, idempotent append, bounded retry, on the `ops/review-requests` git transport.
 *   Sync primitives serve existing writers; the registered store exposes the async contract.
 *
 * THREE PROMISES, each pinned by a test:
 *   1. A READ THAT FAILS IS `unreadable`, NEVER "empty". `readVerdictLedger` (the home-dir reader) turns any read
 *      error into an empty ledger; on a shared store that would read as "no verdict, no hold" and let a PR
 *      through. Here an unreachable remote or absent branch yields `{status: 'unreadable'}` and every gate must
 *      treat that as a hold. Only a tip we really read that has no ledger file is `{status: 'ok', records: []}`.
 *   2. AN APPEND IS COMPUTED AGAINST THE TIP IT RACES. Each attempt re-fetches, appends to the fetched file, and
 *      pushes (never forced). A rejected push means another writer got there first, so the whole attempt is
 *      redone on the new tip; no row is ever lost to a last-writer-wins overwrite.
 *   3. EXHAUSTION IS LOUD. After the bounded retries, `appendLedgerRows` THROWS `LedgerAppendExhaustedError`
 *      carrying every attempt's error. It never returns a quiet failure value a caller could ignore.
 *
 * Reuses `we:scripts/lib/git-transport-branch.mjs` (worktree dance, explicit refspec); does not duplicate it.
 *
 * TWO FORMS. The ledger path is one file, or a directory of parts (`verdict-ledger-parts.mjs`). A read takes either,
 * all from ONE commit; an append writes the file, or the last part. A damaged directory is `unreadable` for a read
 * and refuses an append. Each file has the read cap below; `verdictLedger.readMaxTotalBytes` (env
 * `WE_VERDICT_LEDGER_READ_MAX_TOTAL_BYTES`) limits all parts together.
 *
 * THE READ BUFFER IS SIZED TO THE BLOB (live 2026-10-10: the web-everything ledger passed 1 MiB, every `git show` hit
 * the default `maxBuffer` with `spawnSync git ENOBUFS`, and the drain's ledger shadow read 491 of 493 PRs as
 * unreadable). The default read now resolves the ledger file to its blob id, asks git for the blob's exact size,
 * and reads that immutable blob with a buffer of size + headroom. A blob larger than the read cap is refused before
 * it is read and reported `unreadable` (`ledger-exceeds-read-cap`), naming the cap and the layer that set it.
 * The cap is a setting (cascade: standard default -> repo settings `verdictLedger.readMaxBytes` -> env
 * `WE_VERDICT_LEDGER_READ_MAX_BYTES`); the effective value and its source are logged once per process.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { withLedgerAppendLock } from './ledger-append-lock.mjs';
import { readSettings } from './settings-files.mjs';
import {
  assertPushRef,
  readFromTransportBranch,
  stageOnTransportBranch,
  worktreeGitEnv,
} from './git-transport-branch.mjs';
import { parseVerdictLog, parseLedgerEvents, ledgerEventId, checkLedgerAppendRows, ledgerWriteErrorSummary } from './verdict-ledger.mjs';
import { registerLedgerStore } from './verdict-ledger-store.mjs';
import { LEDGER_DIR, ledgerGitPath } from './verdict-ledger-path.mjs';
import {
  readLedgerParts, DEFAULT_LEDGER_READ_MAX_TOTAL_BYTES, LEDGER_PARTS_DAMAGED_CODE, LEDGER_READ_CAP_CODE,
} from './verdict-ledger-parts.mjs';

export const LEDGER_TRANSPORT_BRANCH = 'ops/review-requests';
export { LEDGER_DIR, ledgerGitPath };
export const DEFAULT_APPEND_ATTEMPTS = 8;
/** The ONLY ref the ledger push path may write (operator decision 2026-10-08): never main, never a lane, never a force. */
export const LEDGER_PUSH_REF = `refs/heads/${LEDGER_TRANSPORT_BRANCH}`;

/** Standard read cap: far above today's ledger (1.47 MB on 2026-10-10), low enough that a runaway file is refused. */
export const DEFAULT_LEDGER_READ_MAX_BYTES = 64 * 1024 * 1024;
export const LEDGER_READ_MAX_BYTES_ENV = 'WE_VERDICT_LEDGER_READ_MAX_BYTES';
export const LEDGER_READ_MAX_TOTAL_BYTES_ENV = 'WE_VERDICT_LEDGER_READ_MAX_TOTAL_BYTES';
/** Extra buffer beyond the blob's exact size (git's own output is the blob bytes only; this is slack, not a guess). */
export const LEDGER_READ_HEADROOM_BYTES = 64 * 1024;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validCap = (v) => Number.isSafeInteger(v) && v > 0;

/**
 * PURE cascade for the ledger read cap. The highest layer that sets it VALIDLY wins; an invalid layer is ignored
 * and listed in `invalid` (the layer below answers).
 * @returns {{maxBytes: number, sources: {maxBytes: 'standard'|'repo'|'env'}, invalid: string[]}}
 */
export function resolveLedgerReadSettings({ repo, env } = {}) {
  const out = { maxBytes: DEFAULT_LEDGER_READ_MAX_BYTES, maxTotalBytes: DEFAULT_LEDGER_READ_MAX_TOTAL_BYTES };
  const sources = { maxBytes: 'standard', maxTotalBytes: 'standard' };
  const invalid = [];
  const repoLayer = isPlainObject(repo?.verdictLedger) ? repo.verdictLedger : null;
  for (const [key, name, envName] of [
    ['maxBytes', 'readMaxBytes', LEDGER_READ_MAX_BYTES_ENV],
    ['maxTotalBytes', 'readMaxTotalBytes', LEDGER_READ_MAX_TOTAL_BYTES_ENV],
  ]) {
    if (repoLayer && Object.hasOwn(repoLayer, name)) {
      if (validCap(repoLayer[name])) { out[key] = repoLayer[name]; sources[key] = 'repo'; } else invalid.push(`repo.verdictLedger.${name}`);
    }
    const raw = isPlainObject(env) ? env[envName] : undefined;
    if (raw !== undefined && raw !== '') {
      const n = /^\d+$/.test(String(raw).trim()) ? Number(String(raw).trim()) : NaN;
      if (validCap(n)) { out[key] = n; sources[key] = 'env'; } else invalid.push(`env.${envName}`);
    }
  }
  return { ...out, sources, invalid };
}

/** One log line naming the effective cap and the layer that set it. */
export function formatLedgerReadSettings(s) {
  const tail = s.invalid?.length ? `, ignored invalid: ${s.invalid.join(', ')}` : '';
  return `verdict-ledger-io: read cap verdictLedger.readMaxBytes=${s.maxBytes} (${s.sources?.maxBytes ?? 'standard'}), `
    + `verdictLedger.readMaxTotalBytes=${s.maxTotalBytes} (${s.sources?.maxTotalBytes ?? 'standard'})${tail}`;
}

function defaultExec(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1024 * 1024, ...opts });
}

/**
 * A `run` for `readFromTransportBranch` whose `show <rev>:<path>` reads the blob with a buffer sized to it.
 * Resolves the path to an immutable blob id first, so the size and the bytes always describe the same object
 * (a concurrent fetch moving the ref between the two calls cannot make the read overflow).
 * THROWS (code `LEDGER_READ_CAP`) when the blob is larger than `maxBytes`; the reader reports that as unreadable.
 * Every other git call passes straight through.
 */
export function sizedLedgerRun({ maxBytes = DEFAULT_LEDGER_READ_MAX_BYTES, source = 'standard', exec = defaultExec } = {}) {
  return (args, opts = {}) => {
    if (args[0] !== 'show' || args.length !== 2) return exec(args, opts);
    const oid = String(exec(['rev-parse', '--verify', '--quiet', args[1]], opts)).trim();
    if (!/^[0-9a-f]{4,64}$/i.test(oid)) throw new Error(`verdict-ledger-io: could not resolve ${args[1]} to a blob id`);
    const sizeText = String(exec(['cat-file', '-s', oid], opts)).trim();
    const size = /^\d+$/.test(sizeText) ? Number(sizeText) : NaN;
    if (!Number.isSafeInteger(size)) throw new Error(`verdict-ledger-io: unreadable blob size ${JSON.stringify(sizeText.slice(0, 40))} for ${args[1]}`);
    if (size > maxBytes) {
      const e = new Error(`verdict-ledger-io: ledger blob ${args[1]} is ${size} bytes, which exceeds the read cap verdictLedger.readMaxBytes=${maxBytes} (${source})`);
      e.code = LEDGER_READ_CAP_CODE;
      throw e;
    }
    return exec(['cat-file', 'blob', oid], { ...opts, maxBuffer: size + LEDGER_READ_HEADROOM_BYTES });
  };
}

const loggedCaps = new Set();
const defaultLog = (line) => { try { process.stderr.write(`${line}\n`); } catch { /* logging never fails a read */ } };


export class LedgerAppendExhaustedError extends Error {
  constructor({ repo, attempts, errors }) {
    const last = errors.at(-1);
    // Keep the actionable Git line ahead of command/ref/repo boilerplate so the
    // bounded F4 diagnostic retains e.g. "[rejected] ... (fetch first)".
    const lines = `${last?.stderr ?? ''}\n${last?.message ?? ''}`.split(/\r?\n/)
      .map((line) => line.trim());
    const reason = lines.find((line) => /\[rejected\]/.test(line))
      ?? lines.find((line) => /^hint:.*(?:Updates were rejected|non-fast-forward|fetch first|behind)/i.test(line))
      ?? lines.find((line) => /^(fatal:|error:)/.test(line));
    super(`verdict-ledger-io: append FAILED after ${attempts} attempts; last error: ${reason ?? last?.message ?? 'unknown'}; repo=${repo}`);
    this.name = 'LedgerAppendExhaustedError';
    this.repo = repo;
    this.attempts = attempts;
    this.errors = errors;
  }
}

const REGULAR_MODE = /^100(644|755)$/;
const damagedLedger = (why) => Object.assign(new Error(`verdict-ledger-io: ${why}`), { code: LEDGER_PARTS_DAMAGED_CODE });

function parseLsTree(out) {
  return String(out).split('\n').filter(Boolean).map((line) => {
    const m = /^(\d{6}) (\w+) [0-9a-f]+(?: +(\d+|-))?\t(.+)$/.exec(line);
    if (!m) throw damagedLedger('unexpected ls-tree line');
    return { mode: m[1], type: m[2], size: Number(m[3]) || 0, name: m[4] };
  });
}

/**
 * The ledger's text at the branch's tip, in either form. The tip is fetched, resolved ONCE, and everything is read
 * from that commit. '' when the commit has nothing at the path. Throws when the answer is not known.
 */
function readLedgerTextAtTip({ board, branch, path, run, env, fresh, maxTotalBytes }) {
  readFromTransportBranch({ board, branch, paths: [], run, env, fresh }); // the fetch only
  const at = { cwd: board };
  const commit = String(run(['rev-parse', '--verify', '--quiet', `origin/${branch}^0`], at)).trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error(`verdict-ledger-io: could not resolve origin/${branch} to a commit`);
  const top = parseLsTree(run(['ls-tree', commit, '--', path], at));
  if (!top.length) return '';
  const [entry] = top;
  if (top.length !== 1 || entry.name !== path) throw damagedLedger(`more than one entry for ${path}`);
  if (entry.type === 'blob' && REGULAR_MODE.test(entry.mode)) return run(['show', `${commit}:${path}`], at);
  if (entry.type !== 'tree') throw damagedLedger(`${path} is neither a file nor a directory`);
  const dir = `${path}/`;
  const entries = parseLsTree(run(['ls-tree', '-l', commit, '--', dir], at))
    .map((e) => ({ name: e.name.slice(dir.length), isFile: e.type === 'blob' && REGULAR_MODE.test(e.mode), size: e.size }));
  return readLedgerParts({ entries, read: (name) => run(['show', `${commit}:${dir}${name}`], at), maxTotalBytes }).text;
}

/** What is at the ledger path of a checked-out tip: a directory of parts, or a file (or nothing yet). */
function isPartsDirectory(abs) {
  let stat;
  try { stat = lstatSync(abs); } catch (e) { if (e?.code === 'ENOENT') return false; throw e; }
  if (stat.isDirectory()) return true;
  if (stat.isFile()) return false;
  throw damagedLedger('the ledger path is neither a file nor a directory');
}

/** Canonical parts at the detached worktree's tip: checkout filters must not change validation or the append base. */
function readCheckedOutParts({ wt, path, exec = defaultExec }) {
  // A write is not held by a read limit, but still needs a buffer sized to each blob.
  const run = sizedLedgerRun({ maxBytes: Number.MAX_SAFE_INTEGER, exec });
  const at = { cwd: wt, env: worktreeGitEnv(wt) };
  const commit = String(run(['rev-parse', '--verify', '--quiet', 'HEAD^0'], at)).trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw damagedLedger('could not resolve the worktree tip to a commit');
  const dir = `${path}/`;
  const entries = parseLsTree(run(['ls-tree', '-l', commit, '--', dir], at))
    .map((e) => ({ name: e.name.slice(dir.length), isFile: e.type === 'blob' && REGULAR_MODE.test(e.mode), size: e.size }));
  const parts = readLedgerParts({
    entries, read: (name) => run(['show', `${commit}:${dir}${name}`], at), maxTotalBytes: Number.MAX_SAFE_INTEGER,
  });
  const openBytes = run(['show', `${commit}:${dir}${parts.index.open.name}`], { ...at, encoding: null });
  return { ...parts, openBytes };
}

/**
 * Read one repo's ledger from the git transport.
 * NEVER THROWS. `unreadable` means "we do not know"; callers must hold, never treat it as empty.
 *
 * FRESH BY DEFAULT. Ledger rows drive labels, human holds and merges, so any reader may be a decision reader
 * (PR #6489: the label mirror named no flag and re-added a cleared review:human from a 30s-stale read). Only an
 * explicit `fresh: false` may be served from the transport-branch TTL cache; any other value fetches.
 *
 * @returns {{status: 'ok', records: object[], text: string} | {status: 'unreadable', reason: string, error: string}}
 */
export function readLedgerFromGit({
  board, repo, branch = LEDGER_TRANSPORT_BRANCH, run, exec, env = process.env, settings, log = defaultLog, fresh,
} = {}) {
  fresh = fresh !== false;
  const path = ledgerGitPath(repo);
  let text;
  try {
    const cap = resolveLedgerReadSettings({ repo: settings ?? readSettings(), env });
    // An injected `run` keeps full control (unit seams). The default sizes the blob read to the blob (see header).
    if (!run) {
      const line = formatLedgerReadSettings(cap);
      if (!loggedCaps.has(line)) { loggedCaps.add(line); log(line); }
      run = sizedLedgerRun({ maxBytes: cap.maxBytes, source: cap.sources.maxBytes, ...(exec ? { exec } : {}) });
    }
    text = readLedgerTextAtTip({ board, branch, path, run, env, fresh, maxTotalBytes: cap.maxTotalBytes });
  } catch (e) {
    const reason = e?.code === LEDGER_READ_CAP_CODE ? 'ledger-exceeds-read-cap'
      : e?.code === LEDGER_PARTS_DAMAGED_CODE ? 'ledger-parts-damaged' : 'transport-read-failed';
    return { status: 'unreadable', reason, error: String(e?.message ?? e) };
  }
  return { status: 'ok', records: parseVerdictLog(text), text };
}

/**
 * Append records to one repo's ledger on the git transport, retrying on a lost push race.
 * Validates every record first; an invalid one refuses the whole call and writes nothing.
 *
 * @returns {{status: 'appended', attempts: number, rows: number, duplicates: number} }
 * @throws {LedgerAppendExhaustedError} when every attempt failed (LOUD by design).
 */
export function appendLedgerRows({
  board,
  repo,
  records,
  branch = LEDGER_TRANSPORT_BRANCH,
  attempts = DEFAULT_APPEND_ATTEMPTS,
  message = `verdict-ledger: append ${repo}`,
  sleep = defaultSleep,
  random = Math.random,
  clock = () => performance.now(),
  onRetry = null,
  withAppendLock = withLedgerAppendLock, // tests can model remote contention with (_key, fn) => fn()
  ...seams // run / mkdir / write / read / rm / now, passed through to the transport
} = {}) {
  if (!Array.isArray(records) || !records.length) throw new TypeError('verdict-ledger-io: `records` must be a non-empty array');
  assertPushRef(branch, LEDGER_PUSH_REF); // before any record is serialized or any git call: a wrong ref writes nothing
  const check = checkLedgerAppendRows(records, repo);
  if (!check.ok) throw new TypeError(`verdict-ledger-io: ${check.error}`);
  const { lines, ids } = check;
  const path = ledgerGitPath(repo);
  const errors = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const started = clock();
    try {
      let written = 0;
      let duplicates = 0;
      let ran = false;
      // The text to put after `tail` (what is written to), given every id already in `whole`.
      const addition = (whole, tail) => {
        const seen = new Set(parseLedgerEvents(whole).map(ledgerEventId));
        const fresh = lines.filter((line, i) => {
          if (seen.has(ids[i])) return false;
          seen.add(ids[i]);
          return true;
        });
        written = fresh.length;
        duplicates = lines.length - written;
        return written ? `${tail && !tail.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}\n` : '';
      };
      // Decided inside the worktree, on the tip this attempt races: the file, or the last part of the directory.
      const filesAt = ({ wt }) => {
        const abs = join(wt, path);
        if (!isPartsDirectory(abs)) {
          return [{
            path,
            content: ({ existing }) => {
              const base = existing ?? '';
              return `${base}${addition(base, base)}`; // identical bytes: transport skips commit and push
            },
          }];
        }
        const { text, index, openText, openBytes } = readCheckedOutParts({ wt, path, exec: seams.run });
        const added = addition(text, openText);
        const { name } = index.open;
        // Bytes, not text, for what is already there: an append never re-encodes an existing line.
        return added ? [{ path: `${path}/${name}`, content: Buffer.concat([Buffer.from(openBytes), Buffer.from(added)]) }] : [];
      };
      withAppendLock(JSON.stringify([repo, branch]), () => { stageOnTransportBranch({
        board,
        branch,
        message,
        files: filesAt,
        ...seams,
        allowRef: LEDGER_PUSH_REF, // after the seams: a caller cannot loosen it
      }); ran = true; });
      if (!ran) throw new Error('verdict-ledger-io: append lock did not run the write; refusing to report appended');
      return { status: 'appended', attempts: attempt, rows: written, duplicates };
    } catch (e) {
      errors.push(e);
      if (attempt < attempts) {
        if (onRetry) onRetry({ attempt, error: e });
        // A loaded checkout/parse/commit/push can take longer than the entire old
        // backoff schedule. Yield at least one failed attempt's duration so rival
        // writers can finish, retaining jitter and the eight-attempt fail-closed cap.
        // Exhaustion still refuses the clearing row; the operator retries with the
        // last Git cause reported rather than silently clearing without durability.
        const duration = Math.max(0, clock() - started);
        const cap = Math.max(Math.min(100 * 2 ** (attempt - 1), 6400), Math.min(2 * duration, 60_000));
        sleep(cap / 2 + random() * cap / 2);
      }
    }
  }
  throw new LedgerAppendExhaustedError({ repo, attempts, errors });
}

/**
 * Synchronous bridge for legacy writers. Validates/stamps ids, contains transport failures, and reports
 * the count from the successful retry (including duplicate-only success). The appendRows seam is synchronous.
 */
export function appendGitRowsSync(rows, ctx = {}, { appendRows = appendLedgerRows } = {}) {
  try {
    const check = checkLedgerAppendRows(rows, ctx?.repo);
    if (!check.ok) return { ok: false, appended: 0, error: check.error };
    const { repo: _ctxRepo, ...rest } = ctx ?? {};
    const result = appendRows({ ...rest, repo: check.repo, records: check.records });
    return { ok: true, appended: result.rows ?? rows.length, duplicates: result.duplicates ?? 0 };
  } catch (e) {
    // Redact BEFORE truncating so a cut can never strand a secret fragment.
    return { ok: false, appended: 0, error: ledgerWriteErrorSummary(String(e?.message ?? e)).slice(0, 300) };
  }
}

/**
 * Async git store contract. ctx/range carry board and transport seams; underlying git primitives stay sync.
 * Deduplication lives in appendLedgerRows's content callback so every push retry sees the current tip's ids.
 */
export function createGitLedgerStore({ appendRows = appendLedgerRows, readRows = readLedgerFromGit } = {}) {
  return {
    name: 'git',
    capabilities: { durable: true, shared: true, ordering: 'total', singleWriter: 'push-race-retry' },
    async append(rows, ctx = {}) {
      return appendGitRowsSync(rows, ctx, { appendRows });
    },
    async read(range = {}) {
      try {
        const { repo, from = 0, ...rest } = range;
        const r = await readRows({ ...rest, repo });
        if (r.status !== 'ok') return { status: 'unreadable', reason: r.reason, error: r.error };
        return { status: 'ok', rows: parseLedgerEvents(r.text).filter((x) => x.repo === repo).slice(from) };
      } catch (e) {
        return { status: 'unreadable', reason: 'transport-read-failed', error: String(e?.message ?? e).split('\n')[0].slice(0, 300) };
      }
    },
  };
}

registerLedgerStore(createGitLedgerStore());

function defaultSleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
