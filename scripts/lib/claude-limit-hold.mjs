/**
 * @file claude-limit-hold.mjs — a PR review whose REQUIRED Claude seat met the account's usage limit waits.
 *
 * Seen live 2026-12-27/28: the required seat failed on the weekly limit and the review was started again about every
 * three minutes for 27 hours, running every Codex seat each time.
 *
 * One small state file: the account-wide hold, and per PR head how often a start failed on it and whether the one
 * alert was raised. The hold ends at the reset time the answer named, when a
 * Claude seat answers, or when the logged-in account changes. Without a time it allows one try after a growing pause.
 * Only fixed wording and parsed dates are stored or printed: never the provider's text, never the account's name.
 *
 * A broken store never starts reviews again and never stops them for good. No file: no hold. A file that is there but
 * cannot be read: hold until an hour after it last changed, then it is written anew. A try that cannot be claimed:
 * wait, up to an hour past its due time. Each such case logs one line with an error code only.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { CLAUDE_LIMIT_MAX_HOLD_MS, CLAUDE_PAUSE_MAX_MS, QUOTA_COOLOFF_MS, claudePauseMs, claudeResetAt } from './provider-quota-hold.mjs';
import { daemonConveyorStateRoot } from './daemon-rebuild.mjs';
import { withFileLock, writeJsonAtomic } from './atomic-json-file.mjs';
import { isUnderTest } from './under-test.mjs';
import { publishAttention } from '../operations/needs-you-feed.mjs';

export const CLAUDE_ALERT_AFTER_FAILED_STARTS = 3;
export const CLAUDE_ALERT_KIND = 'review-provider-limit';
/** How long a broken store may keep a review waiting: an unreadable file, or a due try that cannot be claimed. */
// Both waits end on purpose: a review that stands still for good is worse than one start too many.
export const CLAUDE_BROKEN_STORE_HOLD_MS = QUOTA_COOLOFF_MS;
/** How far a file time may lie ahead of the clock and still count. */
const FILE_TIME_SLACK_MS = 60_000;
/** How many heads are remembered at once; the longest untouched one goes first. */
export const CLAUDE_HEADS_MAX = 200;

export const claudeHoldPath = (env = process.env) => join(daemonConveyorStateRoot(env), '.conveyor', 'claude-limit-hold.json');

/**
 * A short digest of who `claude` is logged in as, or null when that cannot be told.
 * On the list of approved starts: it asks for the login status and starts no agent. The only other such probe
 * (`claude-auth-health.mjs`) answers logged in or not, never which account.
 */
export function claudeAccountId({ exec = execFileSync, env = process.env } = {}) {
  try {
    const status = JSON.parse(exec('claude', ['auth', 'status', '--json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, env }));
    if (status?.loggedIn !== true || !(status.email || status.orgId)) return null;
    return createHash('sha256').update(`${status.email ?? ''}|${status.orgId ?? ''}`).digest('hex').slice(0, 16);
  } catch { return null; }
}

const empty = () => ({ hold: null, heads: {} });
const codeOf = (error) => String(error?.code ?? error?.name ?? 'error');

/** A time a Date can hold. */
const isTime = (value) => Number.isFinite(value) && Math.abs(value) <= 8.64e15;
const soundHold = (hold) => hold === null || (typeof hold === 'object' && Number.isFinite(hold.tries)
  && [hold.since, hold.nextAt].every(isTime) && (hold.until === null || isTime(hold.until))
  && (hold.refusedAt === undefined || isTime(hold.refusedAt))
  && (hold.account === null || typeof hold.account === 'string')
  && (hold.claimed === undefined || typeof hold.claimed === 'boolean'));
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const soundEntry = (entry) => isPlain(entry) && (entry.head === null || typeof entry.head === 'string')
  && isTime(entry.since) && Number.isFinite(entry.failures) && typeof entry.alerted === 'boolean';
const soundHeads = (heads) => heads == null || (isPlain(heads) && Object.values(heads).every(soundEntry));
/** Until when an unreadable file holds; null when its age cannot be told. */
const brokenEnd = (state) => (state.changedAt === null ? null : state.changedAt + CLAUDE_BROKEN_STORE_HOLD_MS);

/** The stored state. `broken` names why a file that is there could not be read, with the time it last changed. */
function readState(path) {
  let failure;
  try {
    const state = JSON.parse(readFileSync(path, 'utf8'));
    if (state && typeof state === 'object' && !Array.isArray(state) && Object.hasOwn(state, 'hold') && soundHold(state.hold) && soundHeads(state.heads)) return { hold: state.hold, heads: state.heads ?? {} };
    failure = { name: 'NotAState' };
  } catch (error) {
    if (error?.code === 'ENOENT') return empty();
    failure = error;
  }
  // The code only: a parse error's message quotes the file.
  try { return { ...empty(), broken: codeOf(failure), changedAt: statSync(path).mtimeMs }; }
  catch (error) { return { ...empty(), broken: codeOf(failure), changedAt: null, statError: codeOf(error) }; }
}

const keyOf = (repo, pr) => `${repo}#${pr}`;

/** PURE — the hold with no time further ahead than one written now could name. The same object when all are sound. */
function clampedHold(hold, now) {
  if (!hold) return hold;
  const out = { ...hold };
  if (out.until !== null) out.until = Math.min(out.until, now + CLAUDE_LIMIT_MAX_HOLD_MS);
  out.nextAt = Math.min(out.nextAt, now + CLAUDE_PAUSE_MAX_MS);
  // A refusal dated ahead of now would keep every answer from ending the hold.
  if ((out.refusedAt ?? out.since) > now + QUOTA_COOLOFF_MS) out.refusedAt = now;
  return ['until', 'nextAt', 'refusedAt'].some((key) => out[key] !== hold[key]) ? out : hold;
}

/** PURE — has the hold reached the reset time it names? */
const hasEnded = (hold, now) => hold !== null && hold.until !== null && now >= hold.until;

/** PURE — is this hold still in force? An account that cannot be told never releases it. */
export function claudeHoldStands(hold, now, account) {
  if (!hold) return false;
  if (hold.account && account && hold.account !== account) return false;
  return hold.until === null || now < hold.until;
}

const describeHold = (hold) => {
  const attemptAt = hold.until ?? hold.nextAt;
  return {
    reason: `claude usage limit (refused ${new Date(hold.since).toISOString()}); ${hold.until ? 'held until' : 'next try at'} ${new Date(attemptAt).toISOString()}`,
    retryAt: new Date(attemptAt).toISOString(),
  };
};

export function createClaudeLimitHold({
  env = process.env, now = Date.now, account = () => claudeAccountId({ env }), path = claudeHoldPath(env),
  publish = isUnderTest(env) ? null : (item) => publishAttention(item),
  log = (line) => { try { process.stderr.write(`${line}\n`); } catch { /* best effort */ } },
  lockOptions = undefined,
} = {}) {
  const locked = (work) => {
    mkdirSync(dirname(path), { recursive: true });
    return withFileLock(`${path}.lock`, work, lockOptions);
  };
  const update = (change) => locked(() => {
    const found = readState(path);
    // An unreadable file keeps its hour: nothing is written over it before that.
    if (found.broken && now() < brokenEnd(found)) throw Object.assign(new Error('unreadable'), { code: 'STATE_UNREADABLE' });
    const { broken: _b, changedAt: _c, statError: _s, ...state } = found;
    const out = change(state);
    writeJsonAtomic(path, state);
    return out;
  });
  /** The stored state, read under the lock so that a write in hand is seen; without it where it cannot be taken. */
  const read = () => {
    try { return locked(() => readState(path)); }
    catch { return readState(path); }
  };

  /** An unreadable file that is still inside its hour, as a hold. */
  const heldBroken = (state) => {
    const until = brokenEnd(state);
    log(`claude limit hold: state unreadable (${state.broken}); holding until ${new Date(until).toISOString()}`);
    return { ...empty(), broken: state.broken, hold: { account: null, since: state.changedAt, until, tries: 1, nextAt: until } };
  };
  const inItsHour = (state) => brokenEnd(state) !== null && now() < brokenEnd(state);

  /** A stored time too far ahead is cut back once, on disk, so that it cannot slide along with the clock. */
  const clampStored = (state) => {
    const hold = clampedHold(state.hold, now());
    if (hold === state.hold) return state;
    try { update((fresh) => { fresh.hold = clampedHold(fresh.hold, now()); }); }
    catch (error) {
      log(`claude limit hold: a time too far ahead could not be cut back (${codeOf(error)})`);
      // A sound deadline (the reset time, else the next try) bounds the wait by itself and stays.
      if ((hold.until ?? hold.nextAt) === (state.hold.until ?? state.hold.nextAt)) return { ...state, hold };
      // Otherwise the wait is counted from the file's own time, like an unreadable one.
      let changedAt;
      try { changedAt = statSync(path).mtimeMs; } catch { return empty(); }
      // A file time ahead of the clock says nothing about the file's age.
      if (changedAt > now() + FILE_TIME_SLACK_MS) return empty();
      const end = changedAt + CLAUDE_BROKEN_STORE_HOLD_MS;
      if (now() >= end) return empty();
      return { ...state, hold: { ...hold, until: end, nextAt: Math.min(hold.nextAt, end) } };
    }
    return { ...state, hold };
  };

  /** The state as it counts now. A broken file is a hold with an end; past the end it is written anew. */
  const load = () => {
    const state = read();
    if (!state.broken) return clampStored(state);
    if (inItsHour(state)) return heldBroken(state);
    let outcome = 'written anew';
    try {
      // Read again under the lock: another process may have written a good state since, and that one stands.
      const again = locked(() => {
        const found = readState(path);
        if (!found.broken) return found;
        // Replaced by another unreadable file since the first look: that one's own hour counts.
        if (inItsHour(found)) return heldBroken(found);
        writeJsonAtomic(path, empty());
        return null;
      });
      if (again) return again;
    } catch (error) { outcome = `could not be written anew (${codeOf(error)})`; }
    log(`claude limit hold: state unreadable (${state.broken}); no hold, ${outcome}`);
    return empty();
  };

  /** The state with an ended hold and its heads removed: what is stored then, so a newer hold stays. */
  const settled = () => {
    const state = load();
    if (!hasEnded(state.hold, now())) return state;
    try {
      return update((fresh) => {
        if (hasEnded(fresh.hold, now())) {
          fresh.hold = null;
          fresh.heads = {};
        }
        return { hold: fresh.hold, heads: fresh.heads };
      });
    } catch (error) {
      log(`claude limit hold: the ended hold could not be removed (${codeOf(error)})`);
      // Read as any other time: a file that cannot be read by now holds, and says that it is unreadable.
      return load();
    }
  };

  /**
   * The one way a decision reads the hold. Its end time is looked at first: the account is asked only about a hold still
   * running. Asking takes time, so what is stored is read again after it, and that is what is decided on.
   */
  const current = () => {
    const first = settled();
    if (!first.hold || hasEnded(first.hold, now())) return { state: first, hold: null };
    // An unreadable file holds whoever is signed in: there is nothing to ask, and one line says it.
    if (first.broken) return { state: first, hold: first.hold };
    const who = account();
    const state = settled();
    return { state, hold: state.hold && !hasEnded(state.hold, now()) && claudeHoldStands(state.hold, now(), who) ? state.hold : null };
  };

  /** One more failed start of this head for this cause; at the third, one alert. */
  const countFailedStart = (state, { repo, pr, head }) => {
    const key = keyOf(repo, pr);
    const old = state.heads[key];
    const sameCause = old?.head === head && old.since === state.hold.since;
    const entry = {
      head, since: state.hold.since,
      failures: (sameCause ? old.failures : 0) + 1, alerted: sameCause ? old.alerted : false,
    };
    if (!entry.alerted && entry.failures >= CLAUDE_ALERT_AFTER_FAILED_STARTS && publish) {
      const at = new Date(state.hold.until ?? state.hold.nextAt).toISOString();
      try {
        publish({ repo, pr: Number(pr), head, kind: CLAUDE_ALERT_KIND,
          reason: `claude usage limit: review held, ${state.hold.until ? 'until' : 'next try'} ${at}`,
          pick: `https://github.com/${repo}/pull/${pr}` });
        entry.alerted = true;
        log(`${repo}#${pr} NEEDS-YOU ${CLAUDE_ALERT_KIND} head ${String(head).slice(0, 9)}: ${entry.failures} failed starts, ${describeHold(state.hold).reason}`);
      } catch { log(`${repo}#${pr} ${CLAUDE_ALERT_KIND} alert not published; raised again on the next start`); }
    }
    // Put back at the end, so the bound drops the longest untouched head.
    delete state.heads[key];
    state.heads[key] = entry;
    for (const stale of Object.keys(state.heads).slice(0, -CLAUDE_HEADS_MAX)) delete state.heads[stale];
  };

  return {
    /** `null`, `{attempt:true}` for the one caller that takes this pause's try, else `{wait}`. */
    gate({ peek = false } = {}) {
      try {
        const { hold } = current();
        if (!hold) return null;
        if (!peek && hold.until === null && now() >= hold.nextAt) {
          try {
            const taken = update((fresh) => {
              if (!fresh.hold || fresh.hold.until !== null || now() < fresh.hold.nextAt) return null;
              fresh.hold = { ...fresh.hold, claimed: true, nextAt: now() + claudePauseMs(fresh.hold.tries + 1) };
              return fresh.hold;
            });
            if (taken) return { attempt: true };
          } catch (error) {
            // Not claimed, so not started. An hour past due with no way to claim it, the hold is given up.
            const end = hold.nextAt + CLAUDE_BROKEN_STORE_HOLD_MS;
            const over = now() >= end;
            log(`claude limit hold: the try could not be claimed (${codeOf(error)}); ${over ? 'no hold any more' : `waiting, at most until ${new Date(end).toISOString()}`}`);
            if (over) return null;
            return { wait: { provider: 'claude', ...describeHold({ ...hold, nextAt: end }) } };
          }
          // Another caller took it.
          return { wait: { provider: 'claude', ...describeHold(load().hold ?? hold) } };
        }
        return { wait: { provider: 'claude', ...describeHold(hold) } };
      } catch (error) {
        log(`claude limit hold: could not be checked (${codeOf(error)})`);
        return null;
      }
    },

    /** Who `claude` is logged in as now. A seat's caller asks as the seat starts; a failed read is tried once more. */
    account() {
      const who = account() ?? account();
      if (who === null) log('claude limit hold: the account could not be told as a seat started');
      return who;
    },

    /**
     * The required seat was refused with a limit answer. `startedAs` is the account the seat started under.
     * `countStart: false` for a further refusal of the same start, so that one start is counted once.
     */
    refused({ text, repo, pr, head, startedAs, countStart = true }) {
      const current = account();
      const who = startedAs === undefined ? current : startedAs;
      const until = claudeResetAt(text, now());
      try {
        update((state) => {
          // Switched since the seat started: a hold that stands for the current account is not this refusal's to write.
          if (who !== current && state.hold?.account !== who && claudeHoldStands(state.hold, now(), current)) return;
          let old = claudeHoldStands(state.hold, now(), who) ? state.hold : null;
          // A known account is never replaced by "unknown": the one signed in now, else the one the hold names.
          const owner = who ?? (old?.account ? current ?? old.account : null);
          // Another account's hold gives this one nothing: not its reset time, its pauses or its heads.
          if (old?.account && old.account !== owner) old = null;
          const tries = old ? old.tries + (old.claimed ? 1 : 0) : 1;
          // A later refusal never shortens the hold of the same account.
          const resets = [old?.until, until].filter(Number.isFinite);
          // A new hold: the heads of an earlier one are of no use.
          if (!old) state.heads = {};
          state.hold = {
            account: owner, since: old?.since ?? now(), refusedAt: now(), until: resets.length ? Math.max(...resets) : null, tries,
            nextAt: old && !old.claimed ? old.nextAt : now() + claudePauseMs(tries),
          };
          if (countStart || !old) countFailedStart(state, { repo, pr, head });
        });
        return null;
      } catch (error) {
        // Nothing could be stored: this run still waits, on what the answer itself says.
        log(`claude limit hold: the refusal could not be written (${codeOf(error)}); this run waits`);
        return { wait: { provider: 'claude', ...describeHold({ since: now(), until, nextAt: now() + claudePauseMs(1) }) } };
      }
    },

    /**
     * After a good try: the wait that still counts for the other seats, or null. An answer asked after the last
     * refusal speaks for the account it was asked under, also when that cannot be told and the hold cannot be ended.
     */
    waitAfterAnswer({ askedAt, startedAs }) {
      try {
        const { state, hold } = current();
        if (!hold) return null;
        const speaksFor = !state.broken && askedAt > (hold.refusedAt ?? hold.since)
          && (!startedAs || hold.account === null || hold.account === startedAs);
        return speaksFor ? null : { wait: { provider: 'claude', ...describeHold(hold) } };
      } catch (error) {
        log(`claude limit hold: could not be checked (${codeOf(error)})`);
        return null;
      }
    },

    /** A start that was stopped by the standing hold, before any seat. */
    held({ repo, pr, head }) {
      try { update((state) => { if (state.hold) countFailedStart(state, { repo, pr, head }); }); }
      catch (error) { log(`claude limit hold: the failed start could not be counted (${codeOf(error)})`); }
    },

    /** A required Claude seat answered. It ends the hold of its own account, asked after its last refusal; no other. */
    answered({ askedAt, startedAs }) {
      try {
        if (!read().hold) return;
        const who = startedAs === undefined ? account() : startedAs;
        update((fresh) => {
          const { hold } = fresh;
          if (hold && (hold.account === null || hold.account === who) && askedAt > (hold.refusedAt ?? hold.since)) {
            fresh.hold = null;
            fresh.heads = {};
          }
        });
      } catch (error) { log(`claude limit hold: the end of the hold could not be written (${codeOf(error)})`); }
    },

    /** Asked before a review is dispatched: a head already stopped by the standing hold gets no job and no label. */
    blockedStart({ repo, pr, head }) {
      try {
        const stoppedHere = (state) => {
          const entry = state.heads[keyOf(repo, pr)];
          return !!head && entry?.head === head && entry.since === state.hold?.since;
        };
        const seen = load();
        // A broken file cannot say which heads were stopped: every head waits for the short time it holds.
        if (seen.broken) return describeHold(seen.hold);
        if (!stoppedHere(seen)) return null;
        const { state, hold } = current();
        if (state.broken) return describeHold(state.hold);
        if (!hold || !stoppedHere(state) || (hold.until === null && now() >= hold.nextAt)) return null;
        this.held({ repo, pr, head });
        return describeHold(hold);
      } catch (error) {
        log(`claude limit hold: could not be checked at dispatch (${codeOf(error)})`);
        return null;
      }
    },
  };
}
