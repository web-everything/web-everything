/**
 * main-staleness.mjs — the fetch-first staleness guard (#2204) for any CLI that READS local backlog/git state
 * to make a decision (the readiness ranker behind `/batch`, `/next`, `/ready`). The LANDING scripts already
 * fetch; the read side did not, so a local checkout behind `origin/main` — seen 2026-07-03 at 126 commits
 * behind — makes the ranker pick/order against WRONG item state (missing items, resolved-looking-open,
 * clobbered-looking ids). This guard fetches first and either fast-forwards a clean checkout or warns loudly.
 *
 * Non-destructive + fail-soft: the fetch is best-effort (a network miss → `{ offline:true }`, never a hard
 * fail); the auto-ff is `--ff-only --autostash` (advance main, autostash-preserve any dirty edits, never
 * force/rebase) and runs on any NON-DIVERGED tree, dirty or clean — `--autostash` exists precisely to carry a
 * dirty tree across a fast-forward, so gating it on a clean tree (the old `!dirty` guard) blocked the very case
 * autostash solves and left the ranker reading STALE. Only a DIVERGED tree (local ahead) is warned, never
 * touched; and if the autostash-ff itself fails (e.g. a stash-pop conflict) it falls back to a warn.
 *
 * The pure classifier (`classifyStaleness`) is unit-tested separately from the git IO (`checkMainStaleness`
 * takes an injected `run` so it needs no real repo).
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, realpathSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { daemonEventsPath } from './daemon-events.mjs';
import { lastGoodForClone, lastGoodMaxAgeMs, readRebuildStateFile, rebuildGraceForClone } from './daemon-last-good.mjs';
import { readSettings as readOperatorSettings } from './settings-files.mjs';
// Sparse copied-CLI fixtures may omit the launcher; only lane fallback needs it, and must refuse without it.
const freshLauncher = await import('../run-fresh.mjs').catch(() => null);

/** Sync append of one daemon event (the caller exits right after, so the async writer cannot be used). */
function emitLaneReleaseFailedSync(event) {
  const path = daemonEventsPath();
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), repo: 'web-everything', ...event })}\n`);
}

/** Default git runner — spawnSync (returns non-zero without throwing). */
export function gitRun(args, opts = {}) {
  // A synchronous preflight must not leave Git's detached maintenance writing the checkout.
  const r = spawnSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
  return { status: r.status == null ? 1 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/**
 * Classify a local-vs-origin comparison into an action. Pure.
 *   { fresh:true }                 — up to date (behind 0).
 *   { action:'auto-ff' }           — behind, NOT diverged (dirty or clean) → safe to autostash fast-forward.
 *   { action:'warn', warning }     — behind AND diverged (local ahead), or autoFf off → read may be stale; warn, don't touch.
 *
 * `cleanOnly` (#3474) is the stricter gate for a DISPATCH chokepoint that must never touch a tree it does not
 * own: auto-ff ONLY when the tree is clean (nothing for `--autostash` to carry) AND `HEAD` is on `base`
 * (`onBase`, default true so a caller that has not measured it is unchanged). Every other behind case warns,
 * with a machine-readable `reason`: `diverged` | `dirty` | `not-on-base` | `not-auto-syncing`.
 * @param {{behind:number, ahead:number, dirty:boolean, autoFf:boolean, base?:string, cleanOnly?:boolean, onBase?:boolean}} o
 */
export function classifyStaleness({ behind, ahead, dirty, autoFf, base = 'main', cleanOnly = false, onBase = true }) {
  if (!behind || behind <= 0) return { fresh: true, behind: 0, ahead };
  // Auto-ff any non-diverged tree, dirty included: the pull is `--ff-only --autostash`, which stashes a dirty
  // tree, fast-forwards, and pops it back. Only a diverged tree (local commits ahead) can't ff — warn there.
  const diverged = !!ahead && ahead > 0;
  if (autoFf && !diverged && (!cleanOnly || (!dirty && onBase))) return { action: 'auto-ff', behind, ahead: 0, dirty };
  const why = diverged ? `diverged (${ahead} local commit(s))` : 'not auto-syncing';
  const reason = diverged ? 'diverged' : !autoFf ? 'not-auto-syncing' : dirty ? 'dirty' : 'not-on-base';
  return {
    action: 'warn', reason, behind, ahead, dirty,
    warning: `local ${base} is ${behind} commit(s) behind origin/${base} (${why}) — ranking/selection may be STALE. `
      + `Sync (git pull --ff-only --autostash) or work in a fresh clone off origin/${base}.`,
  };
}

/**
 * Fetch origin/<base>, compare to local <base>, and either fast-forward (clean) or return a warning. Fail-soft.
 *
 * `cleanOnly` (#3474) switches the sync to the dispatch-safe form: fast-forward ONLY a clean tree whose `HEAD` is
 * on `base`, via a plain `git merge --ff-only origin/<base>` (the fetch already ran) — never `pull --autostash`,
 * which would stash and pop a dirty tree the caller does not expect mutated. Diverged, dirty-and-behind, or
 * off-`base` all return the warn with a `reason`; the sync is not attempted.
 * @param {{base?:string, autoFf?:boolean, cleanOnly?:boolean, run?:typeof gitRun}} o
 * @returns {{offline?:true}|{fresh:true,behind:0}|{synced:true,behind:number}|{action:'warn',reason?:string,behind,ahead,dirty,warning:string}}
 */
export function checkMainStaleness({ base = 'main', autoFf = true, cleanOnly = false, strict = false, run = gitRun } = {}) {
  const fetched = run(['fetch', 'origin', base, '--quiet']);
  if (fetched.status !== 0) return { offline: true };
  const rev = (a) => { const r = run(['rev-parse', a]); return r.status === 0 ? r.stdout.trim() : null; };
  const local = rev(base);
  const origin = rev(`origin/${base}`);
  if (!local || !origin) return { offline: true };
  if (local === origin) {
    if (strict) {
      // Fail closed: unreadable status or branch evidence is stale, never fresh.
      const st = run(['status', '--porcelain']);
      if (st.status !== 0 || (cleanOnly && st.stdout && st.stdout.trim())) return { offline: true };
      if (cleanOnly) {
        const hd = run(['symbolic-ref', '--short', 'HEAD']);
        if (hd.status !== 0 || hd.stdout.trim() !== base) return { offline: true };
      }
    }
    return { fresh: true, behind: 0 };
  }
  const count = (range) => { const r = run(['rev-list', '--count', range]);
    if (strict && (r.status !== 0 || !/^\d+$/.test(r.stdout.trim()))) return NaN;
    return r.status === 0 ? Number(r.stdout.trim()) || 0 : 0; };
  const behind = count(`${base}..origin/${base}`);
  const ahead = count(`origin/${base}..${base}`);
  const st = run(['status', '--porcelain']);
  if (strict && (!Number.isFinite(behind) || !Number.isFinite(ahead) || st.status !== 0)) return { offline: true };
  const dirty = !!(st.stdout && st.stdout.trim());
  let onBase = true;
  if (cleanOnly) {
    const head = run(['symbolic-ref', '--short', 'HEAD']);
    if (strict && head.status !== 0) return { offline: true };
    onBase = head.status === 0 && head.stdout.trim() === base;
  }
  if (strict && cleanOnly && (dirty || !onBase)) return { offline: true };
  const cls = classifyStaleness({ behind, ahead, dirty, autoFf, base, cleanOnly, onBase });
  if (cls.action === 'auto-ff') {
    const synced = cleanOnly ? run(['merge', '--ff-only', `origin/${base}`]) : run(['pull', '--ff-only', '--autostash']);
    // `from`/`to` (xgqz204): the SHAs the fast-forward moved between, so a caller can tell which files changed
    // under its own feet (see `selfFastForwardAction`).
    if (synced.status === 0) return { synced: true, behind, from: local, to: origin };
    return {
      action: 'warn', reason: 'ff-failed', behind, ahead, dirty,
      warning: `local ${base} is ${behind} behind origin/${base} and the auto fast-forward failed — sync by hand.`,
      ...(cleanOnly && synced.stderr.trim() ? { detail: synced.stderr.trim() } : {}),
    };
  }
  return cls;
}

// ── #3875 — the throwing dispatch-chokepoint guard, extracted from we:scripts/operations/review-dispatch.mjs
//    (#3439/#3474/#3637) so a caller that is NOT review-dispatch (a future daemon split out of
//    we:skills-src/conveyor/runner.mjs — epic #3383, see #3860) can self-check its own checkout's freshness
//    without importing the whole review-dispatch module just for this one guard. `review-dispatch.mjs` keeps
//    re-exporting `assertMainNotStale` from here — its own two existing callers (`dispatchReview` and
//    we:scripts/conveyor/reconcile-fix-dispatch.mjs) are UNCHANGED, byte-identical default behavior (same
//    `label`, same thrown wording), verified against their own existing tests.

/** The reason-specific tail of the #3474 refusal: why the automatic fast-forward was NOT (or could not be) done,
 *  and what to do about it. Falls back to today's generic remedy when the check gave no `reason` (a stub, or an
 *  older checker). */
export function staleRemedy(st, base) {
  const fresh = `or retry from a fresh clone of origin/${base}.`;
  switch (st.reason) {
    case 'diverged':
      return `It is also DIVERGED (${st.ahead} local commit(s) ahead of origin/${base}), so it cannot fast-forward — `
        + `rebase or merge origin/${base} into it by hand, ${fresh}`;
    case 'dirty':
      return `It has uncommitted changes, so the automatic fast-forward was NOT attempted over them — commit or stash `
        + `them, then sync (git pull --ff-only), ${fresh}`;
    case 'not-on-base':
      return `HEAD is not on ${base}, so the automatic fast-forward was not attempted — check out ${base} and sync `
        + `(git pull --ff-only), ${fresh}`;
    case 'ff-failed':
      return `The automatic fast-forward (git merge --ff-only origin/${base}) failed${st.detail ? ` (${st.detail})` : ''} — `
        + `sync by hand (git pull --ff-only), ${fresh}`;
    default:
      return `Sync (git pull --ff-only) ${fresh}`;
  }
}

/** The stable substring embedded in {@link assertMainNotStale}'s own thrown refusal message — the ONE marker a
 *  downstream caller that only ever sees the error's flattened first-line string (e.g. a `forEachRepo`
 *  per-repo `{repo, error}` capture, which keeps `String(e.message).split('\n')[0]` and discards the Error
 *  object itself, or any `.code` it might have carried) can match on to recognize "this specific tick failure
 *  IS the stale-main refusal", as opposed to any other tick failure (a `gh` outage, a rate limit, a genuine
 *  bug) that lands in the exact same `refusals`/`failed` bucket. Used at BOTH the throw site below and by
 *  {@link isStaleMainRefusalMessage}, so a future wording change can never silently break detection — there is
 *  only one place this string is written. (#3383 bug 1 — the fix-dispatch and review daemons need this to
 *  react to a mid-tick stale refusal immediately instead of wasting the rest of the tick.) */
export const STALE_MAIN_REFUSAL_MARKER = 'STALE code from this checkout';

/** Only throw before invoking a dispatch spawn; consumers may refund reserved start capacity. */
export class PreStartDispatchRefusalError extends Error {
  constructor(message, cloneReason) {
    super(message);
    if (cloneReason) this.cloneReason = cloneReason;
  }
}

/** Does this tick-failure message look like {@link assertMainNotStale}'s own refusal? See
 *  {@link STALE_MAIN_REFUSAL_MARKER}. Accepts anything falsy/non-string as "no" (a null/undefined `why`/
 *  `error` field is common on the non-error branches of the same shape). */
export function isStaleMainRefusalMessage(message) {
  return typeof message === 'string' && message.includes(STALE_MAIN_REFUSAL_MARKER);
}

/**
 * #4044 — PURE: is `path` code a checkout's import path can load (so a change to it can make a running
 * checkout stale)? JS/TS modules and JSON (config/data read by name), never tests. Shared by the dispatch
 * staleness guard below and `daemon-self-sync.mjs`'s restart gate fallback.
 * @param {string} path
 */
export function isCodePath(path) {
  const p = String(path || '');
  return /\.(mjs|cjs|js|ts|json)$/.test(p) && !/(^|\/)__tests__\//.test(p) && !/\.test\.[mc]?[jt]s$/.test(p);
}

/** Env knob: `0` reverts {@link behindFiles} to the old merge-base diff (`git diff HEAD...origin/<base>`). */
export const STALE_GUARD_MISSING_COMMITS_ENV = 'WE_STALE_GUARD_MISSING_COMMITS';

/** Files touched by the commits this checkout is MISSING from `origin/<base>` (`HEAD..origin/<base>`), or
 *  `null` on any git failure (callers fail closed).
 *
 *  Live 2026-10-04 (`wev-review-daemon`, PRs #3923/#3924): a daemon clone is `origin/main` plus overlay MERGE
 *  commits, so it has several merge bases with `origin/main`, and `git diff HEAD...origin/main` silently picks
 *  ONE (the plain-main base). Every file an overlay already brought in and that later landed on main
 *  (`reconcile-core.mjs` via an overlay PR) then counted as "behind" — and as on the review path — so the guard
 *  refused for code the clone already runs. Listing the missing commits instead is exact: commits reachable from
 *  HEAD (the overlay branches' own commits) are excluded. `--cc` keeps a clean merge commit out (its changes are
 *  its own commits, listed separately) but still names any file a merge RESOLVED differently from its parents. */
export function behindFiles(root, base = 'main', run = gitRun, env = process.env) {
  const opts = { cwd: root, timeout: 60_000, killSignal: 'SIGKILL' };
  const r = env?.[STALE_GUARD_MISSING_COMMITS_ENV] === '0'
    ? run(['diff', '--name-only', `HEAD...origin/${base}`], opts)
    : run(['log', '--cc', '--name-only', '--format=', `HEAD..origin/${base}`], opts);
  if (r.status !== 0) return null;
  return [...new Set(String(r.stdout ?? '').split('\n').map((x) => x.trim()).filter(Boolean))];
}

/** Does the working tree differ from HEAD in a way that changes what runs — any TRACKED change, or an untracked
 *  code file (see {@link isCodePath})? Untracked non-code files (a `backlog/*.md` card a job wrote) do not.
 *  `true` on any git failure (fail closed). Strict form: last-good and adopted-build admission keep using it. */
export function codeDirty(root, run = gitRun) {
  const r = run(['status', '--porcelain', '--untracked-files=all'], { cwd: root, timeout: 30_000, killSignal: 'SIGKILL' });
  if (r.status !== 0) return true;
  return String(r.stdout ?? '').split('\n').filter(Boolean).some((line) => {
    if (!line.startsWith('?? ')) return true;
    return isCodePath(line.slice(3).trim().replace(/^"|"$/g, ''));
  });
}

/** Does the working tree differ from HEAD in a TRACKED file (porcelain XY other than `??`)? Used ONLY by the
 *  managed-clone dispatch gate: the gated rebuild (daemon-rebuild/local-state.mjs) sees tracked files only, so an
 *  untracked file must not refuse ordinary dispatch (the refusal would never clear). Untracked CODE files are
 *  surfaced by {@link untrackedCodeFiles} as a non-blocking alert; last-good holding separately requires
 *  {@link codeDirty}'s strict check. `true` on any git failure (fail closed). */
export function trackedDirty(root, run = gitRun) {
  const r = run(['status', '--porcelain', '--untracked-files=all'], { cwd: root, timeout: 30_000, killSignal: 'SIGKILL' });
  if (r.status !== 0) return true;
  return String(r.stdout ?? '').split('\n').filter(Boolean).some((line) => !line.startsWith('?? '));
}

/** Untracked code files (see {@link isCodePath}) in the working tree, or `null` when git cannot say. */
export function untrackedCodeFiles(root, run = gitRun) {
  const r = run(['status', '--porcelain', '--untracked-files=all'], { cwd: root, timeout: 30_000, killSignal: 'SIGKILL' });
  if (r.status !== 0) return null;
  return String(r.stdout ?? '').split('\n').filter((line) => line.startsWith('?? '))
    .map((line) => line.slice(3).trim().replace(/^"|"$/g, '')).filter((p) => isCodePath(p));
}

/**
 * Dispatch only from a managed clone's adopted HEAD and clean tracked tree, then
 * require no lag on the declared dispatch path, except last-good holding or a
 * running rebuild. Both exceptions override ONLY lag, never identity/tracked cleanliness.
 * Last-good additionally requires strict code-tree cleanliness, including untracked code.
 * `adopted.head` includes force-adopted and skip-unrelated heads, not just smoked
 * builds. Missing adoption passes fresh/offline/null without probing tracked
 * cleanliness or HEAD lag, but refuses warn. A readable adoption always requires
 * a readable, matching HEAD.
 * “Loads” is the caller's declared boundary (review entries, sandbox closure,
 * package/named JSON inputs and skills-src/review/**), not every spawned script.
 * With readable adoption, fresh local main can hide lagging HEAD: compare HEAD..origin/<base> locally;
 * unknown comparison refuses unless a bounded probe proves the ref absent or
 * last-good holds. The existing merge-base opt-out in behindFiles stays intact.
 * Unmanaged checkouts retain their clean-only fast-forward/re-execution policy.
 * See docs/agent/dispatcher-runbook.md#managed-clone-staleness-guard.
 * IO seams default to production adapters; every failed read stays unknown/dirty.
 * Return fields retain their historical shape/identity; non-enumerable observation
 * fields add guardPath, checker, behindCommits and behindFileCount for callers.
 */
export function assertMainNotStale(root, checkStaleness, {
  base = 'main', label = 'review-dispatch', dispatchPath = null,
  env = process.env, run = gitRun, spawnSync: spawnGit = spawnSync,
  listBehindFiles = (r) => behindFiles(r, base, run, env),
  adoptedHead = (r) => readRebuildStateFile(r, env)?.adopted?.head,
  readHeadSha: headForClone = (r) => readHeadSha(r, run),
  codeRoot = THIS_CODE_ROOT, armed = selfSyncState.armed, reexeced = selfSyncState.reexeced,
  reexec = reexecSelf, changedFiles = (r, from, to) => changedFilesBetween(r, from, to),
  lastGood = (r, dirty) => lastGoodForClone({ root: r, headSha: headForClone(r), dirty, env }),
  rebuildGrace = (r) => rebuildGraceForClone({ root: r, env }),
  treeDirtyForCode = (r) => trackedDirty(r, run),
  untrackedCodeFiles: listUntracked = (r) => untrackedCodeFiles(r, run),
  // Do NOT use gitRun here: it erases the distinction between absent and killed.
  originRefProbe = (r, b) => spawnGit('git', ['rev-parse', '--verify', '--quiet', `origin/${b}^{commit}`],
    { cwd: r, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }),
  write = (s) => process.stderr.write(s),
} = {}) {
  // Only the gated rebuild may move a managed clone. Dispatch never auto-ffs it.
  // Management belongs to this process, not a caller's child-spawn environment.
  const managedClone = process.env.WE_DAEMON_MANAGED_CLONE === '1';
  const check = checkStaleness ?? ((r) => checkMainStaleness({
    base, autoFf: !managedClone, cleanOnly: true,
    run: (args) => run(args, { cwd: r, timeout: 60_000, killSignal: 'SIGKILL' }),
  }));
  let st = check(root);
  const checker = st == null ? 'null' : st.offline === true ? 'offline' : st.action === 'warn' ? 'warn' : 'fresh';
  let guardPath = managedClone ? 'fresh' : 'unmanaged';
  let behindMemo;
  let comparedBehind = st?.behind;
  let comparisonFailed = false;
  const behindList = () => {
    if (behindMemo === undefined) {
      try {
        const files = listBehindFiles(root);
        behindMemo = Array.isArray(files) && files.every(f => typeof f === 'string' && f.length > 0) ? files : null;
      } catch { behindMemo = null; }
    }
    return behindMemo;
  };
  const observed = (result) => {
    // Preserve existing enumerable fields and object identity (including synced).
    return Object.defineProperties(result ?? {}, {
      guardPath: { value: guardPath, configurable: true },
      checker: { value: checker, configurable: true },
      behindCommits: { value: checker === 'offline' || checker === 'null' ? null
        : Number.isSafeInteger(comparedBehind) && comparedBehind >= 0 ? comparedBehind : null, configurable: true },
      behindFileCount: { value: Array.isArray(behindMemo) ? behindMemo.length : null, configurable: true },
    });
  };
  const refusal = (reason, message) => {
    if (reason === 'dirty-managed-tree') {
      // A dirty TRACKED tree is not something the gated rebuild resets (local-state.mjs refuses it as `dirty`),
      // so this refusal must NOT carry the stale marker: the marker triggers a rebuild that can never help.
      const error = new PreStartDispatchRefusalError(`${label}: ${message} — refusing to dispatch from a managed clone with modified tracked files. `
        + 'Restore or commit the tracked changes by hand; a rebuild will not clear them.');
      error.reason = reason;
      throw error;
    }
    const error = new PreStartDispatchRefusalError(`${label}: ${message} — refusing to dispatch ${STALE_MAIN_REFUSAL_MARKER}. `
      + 'This is a DAEMON-MANAGED clone: only its gated rebuild moves it; inspect its rebuild state and clone-held-stale alert before retrying.');
    error.reason = reason;
    throw error;
  };
  let dirty = false;
  if (managedClone) {
    const readableSha = value => typeof value === 'string' && value.trim() ? value.trim() : null;
    let adopted = null, head = null;
    try { adopted = readableSha(adoptedHead(root)); } catch { /* unreadable adoption */ }
    try { head = readableSha(headForClone(root)); } catch { /* unreadable HEAD */ }
    // A1. No tolerance can hide a foreign checkout or the mid-adoption window.
    if ((adopted && (!head || head !== adopted)) || (!adopted && st?.action === 'warn')) {
      refusal('off-adopted-build', `HEAD ${head ?? '<unreadable>'} is not the adopted build ${adopted ?? '<unreadable>'}; `
        + 'a rebuild may be mid-adoption, or a foreign checkout moved this clone');
    }
    // The intentional no-state fresh/offline/null exception: nothing to compare.
    if (!adopted) return observed(st);
    // A1's clean-code gate is independent of the checker's optional dirty field.
    try { dirty = treeDirtyForCode(root) !== false; } catch { dirty = true; }
    if (dirty) refusal('dirty-managed-tree', 'the adopted build has a dirty or unreadable code tree');
    // Ordinary dispatch permits untracked code; last-good holding checks it strictly below.
    // An unreadable listing is not an alert and not a refusal: the tracked gate above already failed closed.
    if (!dirty) {
      let untracked = null;
      try { untracked = listUntracked(root); } catch { /* unknown: tracked gate is the safety net */ }
      if (Array.isArray(untracked) && untracked.length > 0) {
        write(`${label}: ALERT (non-blocking) — the managed clone has ${untracked.length} untracked code file(s): `
          + `${untracked.join(', ')} — ordinary dispatch permits them; last-good holding requires a clean code tree. `
          + 'The gated rebuild cannot see them; remove or commit them.\n');
      }
    }
    // 2b. local main can be current while a detached, adopted HEAD is behind.
    if (st?.action !== 'warn') {
      const files = behindList();
      if (Array.isArray(files) && files.length === 0) return observed(st);
      if (files === null) {
        let probe;
        try { probe = originRefProbe(root, base); } catch { probe = null; }
        if (probe?.status === 1 && probe.signal == null && probe.error == null) return observed(st);
        comparisonFailed = true;
      } else {
        let count;
        try {
          const r = run(['rev-list', '--count', `HEAD..origin/${base}`],
            { cwd: root, timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 });
          const text = String(r.stdout ?? '').trim();
          if (r.status === 0 && r.signal == null && r.error == null && /^\d+$/.test(text)
            && Number.isSafeInteger(Number(text)) && Number(text) > 0) count = Number(text);
        } catch { /* comparison is unknown, never zero */ }
        if (count === undefined) { comparisonFailed = true; behindMemo = null; }
        else comparedBehind = count;
      }
      st = { action: 'warn', behind: comparisonFailed ? null : comparedBehind, dirty: false };
      if (comparisonFailed) comparedBehind = null;
    }
  }
  // A2. A declared boundary decides relevance itself, including prompts and tests.
  // Both off-path and non-code tolerances require a nonempty list for known lag.
  if (st?.action === 'warn' && managedClone && !dirty) {
    const files = behindList();
    if (typeof dispatchPath === 'function') {
      if (Array.isArray(files) && files.length > 0 && !files.some(dispatchPath)) {
        const codeFiles = files.filter(isCodePath);
        const named = codeFiles.slice(0, 5).join(', ') + (codeFiles.length > 5 ? `, +${codeFiles.length - 5} more` : '');
        write(`${label}: the managed clone is ${st.behind ?? 'unknown'} commit(s) behind origin/${base} (${codeFiles.length} code file(s), none on `
          + `this dispatch's code path: ${named || 'none'}) — tolerating the lag and dispatching (#4387).\n`);
        st = { fresh: true, behind: st.behind, behindOffDispatchPath: true, files: files.length,
          codeFiles: codeFiles.length, toleratedFiles: codeFiles };
        guardPath = 'off-path';
      }
    } else if (Array.isArray(files) && files.length > 0 && !files.some(isCodePath)) {
      write(`${label}: the managed clone is ${st.behind} commit(s) behind origin/${base} in non-code files only (${files.length} file(s)) — not stale for dispatch (#4044).\n`);
      st = { fresh: true, behind: st.behind, behindNonCodeOnly: true, files: files.length };
      guardPath = 'non-code';
    }
  }
  // x5wbsbc: holding can override unreadable lag, never identity or cleanliness.
  if (st?.action === 'warn' && managedClone) {
    let lastGoodDirty = true;
    try { lastGoodDirty = dirty || codeDirty(root, run); } catch { /* Strict status failures refuse holding. */ }
    let lg;
    try { lg = lastGood(root, lastGoodDirty); } catch { lg = null; }
    if (!lastGoodDirty && lg?.onLastGood === true) {
      const heldWhy = lg.held ? ` held since ${lg.heldSince} (${lg.held.reason ?? '?'}${lg.held.failed ? `: ${lg.held.failed}` : ''})` : '';
      const heartbeatWhy = lg.holdingBy === 'heartbeat'
        ? ` — rebuild in flight (heartbeat ${Math.round(lg.heartbeatAgeMs / 1000)}s ago, build ${Math.round(lg.buildAgeMs / 60_000)} min old)` : '';
      write(`${label}: the managed clone is ${st.behind ?? 'unknown'} commit(s) behind origin/${base} but runs its LAST-KNOWN-GOOD `
        + `build ${String(lg.lastGood).slice(0, 12)}${heldWhy}${heartbeatWhy} — dispatching from it, not refusing (x5wbsbc).\n`);
      if (lg.overAge) {
        write(`${label}: ALERT — the clone has been held on its last-good build for ${Math.round(lg.ageMs / 3_600_000)}h, `
          + `past the max age — still dispatching; fix what the rebuild's alerts name (x5wbsbc).\n`);
      }
      st = {
        fresh: true, behind: st.behind, onLastGood: true, lastGood: lg.lastGood, heldSince: lg.heldSince,
        heldReason: lg.held?.reason ?? null, overAge: lg.overAge, holdingBy: lg.holdingBy,
      };
      guardPath = 'last-good';
    }
  }
  const relevantNames = (files) => {
    const onPath = files.filter(dispatchPath);
    return onPath.slice(0, 5).join(', ') + (onPath.length > 5 ? `, +${onPath.length - 5} more` : '');
  };
  // Bounded running-rebuild grace needs a known list and a clean adopted tree.
  if (st?.action === 'warn' && managedClone && !dirty && typeof dispatchPath === 'function') {
    const files = behindList();
    let g;
    if (Array.isArray(files) && files.length > 0) { try { g = rebuildGrace(root); } catch { g = null; } }
    if (g?.grace === true) {
      const onPath = files.filter(dispatchPath);
      write(`${label}: the managed clone is ${st.behind ?? 'unknown'} commit(s) behind origin/${base} ON this dispatch's code path `
        + `(${relevantNames(files)}), but its rebuild${g.target ? ` to ${String(g.target).slice(0, 12)}` : ''} is in progress `
        + `(${Math.round((g.sinceAdoptMs ?? 0) / 60_000)} min since the last adoption, within the grace) — dispatching.\n`);
      st = { fresh: true, behind: st.behind, rebuildGrace: true, onPathFiles: onPath, buildTarget: g.target ?? null };
      guardPath = 'grace';
    }
  }
  if (st && st.synced) {
    process.stderr.write(`${label}: fast-forwarded the dispatching checkout ${st.behind} commit(s) to origin/${base} (#3474) before dispatching.\n`);
    // xgqz204 — the fast-forward just rewrote the files THIS process may already have loaded. Proceeding would
    // run the pre-fast-forward code in memory (live 2026-09-25: a 47-commit FF brought in #2674's job-mode
    // default, and the already-loaded review-dispatch still started a `claude --bg` session).
    const sameCheckout = isSameCheckout(root, codeRoot);
    const files = sameCheckout ? changedFiles(root, st.from, st.to) : [];
    const codeChanged = Array.isArray(files) ? files.some(isCodePath) : null;
    const action = selfFastForwardAction({ sameCheckout, codeChanged, armed, reexeced });
    if (action === 'reexec') {
      reexec({ label, st });
      return observed({ ...st, reexeced: true }); // only reached when `reexec` is injected (the real one exits)
    }
    if (action === 'refuse') {
      throw new PreStartDispatchRefusalError(
        `${label}: fast-forwarded the dispatching checkout ${st.behind} commit(s) to origin/${base}, but this process `
        + `had already loaded the pre-fast-forward code, so it would run ${STALE_MAIN_REFUSAL_MARKER}'s own import path `
        + '(the old copy in memory) — refusing to dispatch (xgqz204). '
        + (reexeced
          ? 'It already re-executed itself once and the checkout moved again underneath it; re-run it.'
          : 'This caller cannot re-execute itself (it did not call armSelfReexecOnFastForward); re-run it — the checkout is now current.'),
        'clone_reexec_required',
      );
    }
  }
  if (st && st.action === 'warn') {
    throw new PreStartDispatchRefusalError(
      `${label}: the dispatching checkout is ${st.behind ?? 'unknown'} commit(s) behind origin/${base} — refusing to `
      + `dispatch a review that would run ${STALE_MAIN_REFUSAL_MARKER}'s own import path (#3439). `
      + (comparisonFailed ? `The guard could not compare HEAD with origin/${base}; inspect the clone's rebuild state. ` : '')
      + (managedClone && dirty ? 'The managed code tree is dirty or unreadable. ' : '')
      + (managedClone && Array.isArray(behindMemo) ? `${behindMemo.length} file(s) behind. ` : '')
      + (typeof dispatchPath === 'function' && Array.isArray(behindMemo) ? `On this dispatch's path: ${relevantNames(behindMemo) || 'none'}. ` : '')
      + (managedClone
        // A daemon-managed clone is never fixed by hand (#4044): only its gated rebuild may move it, and when
        // the rebuild is holding it back it records why in its alerts log (`clone-held-stale`).
        ? `This is a DAEMON-MANAGED clone: only its gated rebuild moves it (never rebase/merge by hand). If this `
          + `persists, the rebuild is holding it — see the clone's \`clone-held-stale\` alert in `
          + `~/.claude/daemon-self-sync-state/<cloneKey>.alerts.jsonl for the reason and next retry.`
        : staleRemedy(st, base)),
      'clone_stale',
    );
  }
  return observed(st);
}

/** The refusal marker of {@link assertOperatorCliFresh}: operator CLIs run from a stale checkout. */
export const OPERATOR_CLI_STALE_MARKER = 'run from an up-to-date lane';

/**
 * Item 113 — an OPERATOR CLI (`review-set-label.mjs`, `record-referral-ruling`) judges a PR with the code of
 * the checkout it runs from. Run from a checkout far behind `origin/main` it can refuse on a bug main already
 * fixed (live 2026-10-07, #4222: the primary checkout at 025a05a93 did not know `bornAs` card resolution) and
 * give a misleading verdict. Unlike a dispatcher it never moves the checkout (it may be someone's primary
 * clone): it refuses, via the shared {@link assertMainNotStale} chokepoint, whenever the commits it is missing
 * from `origin/<base>` touch a file this code can load ({@link isCodePath}). Backlog-only lag is tolerated.
 * Offline (fetch fails) or a root that is not a git checkout stays fail-soft, like the rest of this file.
 * Drain re-stamp (PR #4880, 2026-10-11): a held CODE clone can invoke this CLI with cwd in a fresh DATA
 * clone. Before refusing, re-run once from that checkout if its code is fresh and its working tree is clean.
 * When CODE == DATA, lease through lane-pool instead and require HEAD exactly at freshly fetched origin/<base>.
 * @param {string} root the checkout the CLI's own code was loaded from
 * @param {{label?: string, base?: string, run?: typeof gitRun, listBehindFiles?: (root: string) => (string[]|null)}} [o]
 */
export function assertOperatorCliFresh(root, { label = 'operator-cli', base = 'main', run = gitRun,
  listBehindFiles = (r) => behindFiles(r, base, run), env = process.env,
  cwd = process.cwd(), argv = process.argv, execArgv = process.execArgv,
  adoptedState = (r) => readRebuildStateFile(r, env), now = () => Date.now(),
  exists = existsSync, readSettings = readOperatorSettings, spawn = spawnSync, laneSpawn = spawnSync, emitEvent = emitLaneReleaseFailedSync, exit = (code) => process.exit(code),
  write = (s) => { try { writeSync(2, s); } catch { /* stderr closed */ } },
  skipUnderVitest = !!process.env.VITEST } = {}) {
  // A daemon-managed clone is kept current by its own gated rebuild (#4044); a unit test run drives the CLI from
  // whatever checkout CI built and injects its own seams. Neither is an operator running from a stale clone.
  if (env?.WE_DAEMON_MANAGED_CLONE === '1' || skipUnderVitest) return { skipped: true };
  let last = null;
  const check = (r, failClosed = false) => {
    const cwd = { cwd: r, timeout: 60_000, killSignal: 'SIGKILL' };
    if (run(['fetch', 'origin', base, '--quiet'], cwd).status !== 0) return (last = { offline: true });
    const count = run(['rev-list', '--count', `HEAD..origin/${base}`], cwd);
    if (failClosed && (count.status !== 0 || !/^\d+$/.test(String(count.stdout ?? '').trim()))) {
      return { offline: true };
    }
    const behind = count.status === 0 ? Number(count.stdout.trim()) || 0 : 0;
    if (!behind) return (last = { fresh: true, behind: 0 });
    const files = listBehindFiles(r);
    // Unknown diff fails closed; a diff with no code file is not stale for this CLI.
    if (Array.isArray(files) && !files.some(isCodePath)) return (last = { fresh: true, behind, behindNonCodeOnly: true });
    return (last = { action: 'warn', reason: 'not-auto-syncing', behind, ahead: 0, dirty: false, filesKnown: Array.isArray(files) });
  };
  try {
    return assertMainNotStale(root, check, { base, label });
  } catch (e) {
    if (!isStaleMainRefusalMessage(e?.message)) throw e;
    const behind = last?.behind ?? 'several';
    // R1099 — a daemon's own smoke-gated ADOPTED build is current by construction. Honour the same off knob.
    try {
      let knob = env?.WE_OPERATOR_CLI_FRESH_FALLBACK;
      if (knob === undefined) { try { knob = readSettings()?.operatorCli?.freshFallback; } catch { /* absent */ } }
      if (knob !== 'off' && env?.WE_OPERATOR_CLI_FRESH_REEXEC !== '1' && last?.filesKnown === true) {
        const head = readHeadSha(root, run);
        const treeOut = run(['rev-parse', 'HEAD^{tree}'], { cwd: root, timeout: 30_000, killSignal: 'SIGKILL' });
        const headTree = treeOut.status === 0 ? String(treeOut.stdout ?? '').trim() : null;
        const verdict = decideAdoptedBuild({ headSha: head, headTree, state: adoptedState(root), dirty: codeDirty(root, run),
          nowMs: now(), maxAgeMs: lastGoodMaxAgeMs(env) });
        if (verdict.ok) {
          write(`${label}: this checkout is ${behind} commit(s) behind origin/${base} in code it runs, but is its daemon's `
            + `ADOPTED smoke-passed build ${head.slice(0, 12)} (adopted ${verdict.at}) — running it, not refusing.\n`);
          return { adoptedBuild: true, behind, head };
        }
      }
    } catch { /* unreadable evidence refuses below */ }
    const refusal = new Error(`${label}: this checkout is ${behind} commit(s) behind origin/${base} in code it `
      + `runs (${STALE_MAIN_REFUSAL_MARKER}) — its verdict could be wrong on a bug main already fixed, so it refuses: `
      + `${OPERATOR_CLI_STALE_MARKER} (a fresh lane on origin/${base}: \`node scripts/lane-pool.mjs acquire\`). `
      + 'Nothing was changed.');
    let candidate;
    let entry;
    let child;
    let childLaunched = false;
    let childCwd = cwd;
    let lease;
    const pool = resolve(root, 'scripts/lane-pool.mjs');
    const laneOptions = { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024,
      timeout: 360_000, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'inherit'] };
    let source = 'default';
    try {
      let value = env?.WE_OPERATOR_CLI_FRESH_FALLBACK;
      if (value !== undefined) source = 'env';
      else {
        try { value = readSettings()?.operatorCli?.freshFallback; } catch { /* absent settings */ }
        if (value !== undefined) source = 'settings';
      }
      if (value !== 'on' && value !== 'off') { value = 'on'; source = 'default'; }
      if (value === 'off' || env?.WE_OPERATOR_CLI_FRESH_REEXEC === '1') throw refusal;
      const top = run(['rev-parse', '--show-toplevel'], { cwd, timeout: 60_000, killSignal: 'SIGKILL' });
      candidate = String(top.stdout ?? '').trim();
      if (top.status !== 0 || !candidate || !isAbsolute(candidate)) throw refusal;
      if (!argv[1]) throw refusal;
      const rel = relative(resolve(root), resolve(cwd, argv[1]));
      if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw refusal;
      try {
        if (isSameCheckout(candidate, root)) {
          if (!freshLauncher?.parseAcquire) throw refusal;
          const acquired = laneSpawn(process.execPath,
            [pool, 'acquire', '--purpose=operator-cli-fresh', '--json', '--wait-ms=300000', `--repo=${root}`], laneOptions);
          lease = freshLauncher.parseAcquire(acquired?.stdout);
          if (acquired?.error || acquired?.status !== 0 || !lease || !isAbsolute(lease.path)) throw refusal;
          candidate = lease.path;
          childCwd = candidate;
          const git = (args) => run(args, { cwd: candidate, timeout: 60_000, killSignal: 'SIGKILL' });
          const fetched = git(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`]);
          if (fetched.status !== 0) throw refusal;
          const head = git(['rev-parse', 'HEAD']);
          const main = git(['rev-parse', `refs/remotes/origin/${base}`]);
          const sha = String(head.stdout ?? '').trim();
          if (head.status !== 0 || main.status !== 0 || !/^[0-9a-f]{40}$/.test(sha)
            || sha !== String(main.stdout ?? '').trim() || codeDirty(candidate, run)) throw refusal;
        } else if (!check(candidate, true)?.fresh || codeDirty(candidate, run)) throw refusal;
        entry = resolve(candidate, rel);
        if (!exists(entry)) throw refusal;
        write(`${label}: this checkout is ${behind} commit(s) behind origin/${base} in code it runs — re-running from the fresh checkout `
          + `${candidate} (operator-cli fresh fallback, knob source: ${source}).\n`);
        childLaunched = true;
        child = spawn(process.execPath, [...execArgv, entry, ...argv.slice(2)], {
          stdio: 'inherit', cwd: childCwd, env: { ...env, WE_OPERATOR_CLI_FRESH_REEXEC: '1' },
        });
        if (child?.error || child?.signal || (lease && (!Number.isInteger(child?.status) || child.status < 0))) {
          throw new Error("Fresh re-run did not complete");
        }
      } finally {
        // Release before exit (and on verification/spawn failure), using the pool-minted holder.
        if (lease) {
          const release = () => laneSpawn(process.execPath,
            [pool, 'release', `--lane=${lease.lane}`, `--session=${lease.holder}`, `--repo=${root}`], laneOptions);
          let released;
          try { released = release(); } catch { released = { error: true }; }
          if (released?.error || released?.status !== 0) {
            try { released = release(); } catch { released = { error: true }; } // retry once
          }
          if (released?.error || released?.status !== 0) {
            // Cleanup cannot undo a completed operation or replace its result: keep the child's status, be loud,
            // and leave one structured event so health-watch and the lease reaper can see the leaked lease.
            try {
              write(`${label}: could not release lane-${lease.lane}; release it: node scripts/lane-pool.mjs release `
                + `--lane=${lease.lane} --session=${lease.holder} --repo=${root}\n`);
            } catch { /* A closed diagnostic stream must not discard the operation's result either. */ }
            try {
              emitEvent({ kind: 'lane-release-failed', daemon: 'operator-cli',
                detail: { label, lane: lease.lane, session: lease.holder, repo: root } });
            } catch { /* Best-effort event. */ }
          }
        }
      }
    } catch {
      if (childLaunched) {
        throw new Error(`${label}: ${STALE_MAIN_REFUSAL_MARKER} — ${OPERATOR_CLI_STALE_MARKER}; `
          + "the fresh re-run's outcome is unknown; it may already have written.");
      }
      throw refusal;
    }
    const status = Number.isInteger(child?.status) ? child.status : 1;
    exit(status);
    return { reexecedFrom: candidate, status };
  }
}

// ── xgqz204 — A DISPATCHER THAT FAST-FORWARDS ITS OWN CHECKOUT MUST NOT KEEP RUNNING ITS OLD CODE ─────────────
// `assertMainNotStale` fast-forwards the checkout the dispatch runs from (#3474). When that checkout is the one
// this very process loaded its modules from, the FF changes the files on disk but not the code in memory: node
// has already imported the old version. Live 2026-09-25 (review-dispatch --pr=2678): a 47-commit FF brought in
// PR #2674's job-mode default, and the already-loaded pre-#2674 CLI still started a `claude --bg` SESSION.
//
// The fix: a one-shot CLI calls `armSelfReexecOnFastForward()` at the top of its CLI block. After an FF that
// changed a code file in its own checkout, the chokepoint RE-EXECUTES the same command (same node flags, argv,
// cwd, env) with `WE_SELF_SYNC_REEXECED=1` set, waits for it, and exits with its status — so the fresh process
// loads the new code from the start. The re-exec happens before any dispatch side effect: every caller runs
// `assertMainNotStale` as its first effectful step. The env guard stops a loop: a re-executed process that
// sees the checkout move AGAIN refuses instead of re-executing a second time. A caller that is NOT armed (a
// long-running daemon calling a dispatcher in-process — re-running it would start a second daemon) refuses
// with a clear message instead of proceeding. An FF that touched only non-code files, or that moved a checkout
// other than the one this code was loaded from, leaves the in-memory code current, so it proceeds as before.

/** The env var a re-executed process carries (see {@link armSelfReexecOnFastForward}). */
export const SELF_SYNC_REEXEC_ENV = 'WE_SELF_SYNC_REEXECED';

/** The checkout this module (and so every script importing it from the same tree) was loaded from. */
export const THIS_CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const selfSyncState = { armed: false, reexeced: false };

/**
 * Called ONCE at the top of a one-shot dispatcher CLI's entry block: allows {@link assertMainNotStale} to
 * re-execute this process after a self-fast-forward. Reads and REMOVES the loop-guard env var, so a process this
 * one later spawns does not inherit "already re-executed". Never call it from a long-running daemon.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{armed: true, reexeced: boolean}}
 */
export function armSelfReexecOnFastForward(env = process.env) {
  selfSyncState.armed = true;
  selfSyncState.reexeced = env?.[SELF_SYNC_REEXEC_ENV] === '1';
  if (env) delete env[SELF_SYNC_REEXEC_ENV];
  return { armed: true, reexeced: selfSyncState.reexeced };
}

/** Do two paths name the same checkout (symlinks resolved)? Never throws. */
export function isSameCheckout(a, b) {
  const real = (p) => { try { return realpathSync(String(p)); } catch { return resolve(String(p)); } };
  if (!a || !b) return false;
  return real(a) === real(b);
}

/**
 * PURE — what to do after a SUCCESSFUL fast-forward of `root`.
 *   'proceed' — the FF did not touch the code this process runs: another checkout, or only non-code files.
 *   'reexec'  — it did, and this is an armed CLI that has not re-executed yet.
 *   'refuse'  — it did, and re-executing is not possible (unarmed caller) or already happened once.
 * `codeChanged: null` (the diff could not be read) counts as changed — fail closed.
 * @param {{sameCheckout: boolean, codeChanged: boolean|null, armed: boolean, reexeced: boolean}} o
 * @returns {'proceed'|'reexec'|'refuse'}
 */
export function selfFastForwardAction({ sameCheckout, codeChanged, armed, reexeced }) {
  if (!sameCheckout || codeChanged === false) return 'proceed';
  return armed && !reexeced ? 'reexec' : 'refuse';
}

/**
 * PURE (R1099): is this checkout exactly its daemon's ADOPTED smoke-passed build? Accepts only a full 40-hex
 * `headSha` equal to `state.adopted.head`, a clean code tree, and an adoption no older than `maxAgeMs`.
 * Anything missing, unreadable or mismatched refuses (fail closed).
 */
const ADOPTED_BUILD_MAX_AGE_MS = 24 * 3_600_000; // hard ceiling, whatever the alert knob says
export function decideAdoptedBuild({ headSha, headTree, state, dirty, nowMs, maxAgeMs } = {}) {
  if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/.test(headSha)) return { ok: false, reason: 'head-unreadable' };
  if (state?.adopted?.head !== headSha) return { ok: false, reason: 'head-not-adopted' };
  if (dirty !== false) return { ok: false, reason: 'tree-dirty' };
  const at = Date.parse(state.adopted.at || '');
  if (!Number.isFinite(at) || !Number.isFinite(nowMs) || !(maxAgeMs > 0)) return { ok: false, reason: 'adoption-time-unreadable' };
  const age = nowMs - at;
  if (age < 0) return { ok: false, reason: 'adoption-in-future' };
  if (age > Math.min(maxAgeMs, ADOPTED_BUILD_MAX_AGE_MS)) return { ok: false, reason: 'adoption-too-old' };
  // Any recorded unsafe or unverified state means the adoption is not a clean smoke-passed build.
  const s = state;
  // Only a STRICTLY absent marker (undefined/null) is absent: an empty object or falsy value is malformed, so refuse.
  const present = (v) => v !== undefined && v !== null;
  if (['rejected', 'inProgress', 'quarantine', 'unverified', 'building', 'held', 'busySkippedTrees', 'forceUnverifiedTrees'].some((k) => present(s[k]))) {
    return { ok: false, reason: 'unsafe-rebuild-state' };
  }
  // The smoke pass must be FOR this build: an entry whose recorded tree is this HEAD's tree, with a readable passedAt.
  const smoked = Array.isArray(s.smokePassed) && typeof headTree === 'string' && /^[0-9a-f]{40}$/.test(headTree)
    && s.smokePassed.some((e) => e && typeof e === 'object' && e.tree === headTree && Number.isFinite(Date.parse(e.passedAt || '')));
  if (!smoked) return { ok: false, reason: 'no-matching-smoke-pass' };
  return { ok: true, head: headSha, at: state.adopted.at };
}

/** `git rev-parse HEAD` in `root`, or `null` (never throws). */
export function readHeadSha(root, run = gitRun) {
  const r = run(['rev-parse', 'HEAD'], { cwd: root, timeout: 30_000, killSignal: 'SIGKILL' });
  const out = String(r.stdout ?? '').trim();
  return r.status === 0 && out ? out : null;
}

/** Files that differ between two commits, or `null` when unknown (a missing SHA, or git failed). */
export function changedFilesBetween(root, from, to, run = gitRun) {
  if (!from || !to) return null;
  const r = run(['diff', '--name-only', String(from), String(to)], { cwd: root, timeout: 60_000, killSignal: 'SIGKILL' });
  if (r.status !== 0) return null;
  return String(r.stdout ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
}

/**
 * Re-run the current command (same node flags, script, argv, cwd, env + the loop guard) in a fresh process,
 * wait for it, and exit with its status. Its stdio is inherited, so the caller's stdout/stderr read as if the
 * first process had run the new code itself. Throws (never proceeds) when the child cannot be started.
 */
export function reexecSelf({
  label = 'dispatch', st = {}, spawn = spawnSync, exit = (code) => process.exit(code),
  argv = process.argv, execArgv = process.execArgv, env = process.env, cwd = process.cwd(),
  write = (s) => { try { writeSync(2, s); } catch { /* stderr closed — nothing to report to */ } },
} = {}) {
  const span = st.from && st.to ? ` ${String(st.from).slice(0, 9)}..${String(st.to).slice(0, 9)}` : '';
  write(`${label}: re-executing so the fast-forwarded code runs (${st.behind ?? '?'} commit(s)${span}), `
    + `not the pre-fast-forward copy already in memory (xgqz204).\n`);
  const r = spawn(process.execPath, [...execArgv, ...argv.slice(1)], {
    stdio: 'inherit', cwd, env: { ...env, [SELF_SYNC_REEXEC_ENV]: '1' },
  });
  if (r?.error) {
    throw new Error(`${label}: fast-forwarded its own checkout but could not re-execute itself (${r.error.message}) — `
      + `refusing to dispatch on the pre-fast-forward code in memory (xgqz204); re-run it.`);
  }
  exit(Number.isInteger(r?.status) ? r.status : 1);
}
