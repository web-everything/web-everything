/**
 * @file scripts/conveyor/health-watch-core.mjs
 * @description #4077 (health daemon slice 1, ruling #4065, design we:reports/2026-09-24-health-daemon-design.md) —
 *   the PURE CORE of the health watch. No IO: no fs, no child_process, no clock. The IO shell
 *   (we:scripts/conveyor/health-watch.mjs) runs the probes, hands their raw readings in here, and writes back
 *   whatever state/report/section this module returns.
 *
 * What lives here:
 *   1. {@link parseDaemonLog} — turns an appended chunk of a daemon log (review-daemon, fix-dispatch-daemon, …)
 *      into tick blocks: each `tick (…) — …` summary line plus the refusal/failure detail lines that follow it.
 *      The daemon logs carry NO timestamps, so times come from the health watch's own sample clock.
 *   2. {@link foldDaemonMemory} — the per-daemon memory the smells read: last tick time, the current run of
 *      "unproductive" ticks (owed work, 0 dispatched, a blocking refusal) and its reasons, auth errors, no-lane
 *      refusals. On the FIRST read of a log (bootstrap) tick times are estimated backwards from the log's mtime
 *      at the daemon's own tick interval, and flagged `estimated`.
 *   3. {@link stepEpisodes} — the episode model (4065 Fork 3): key (smell, subject), `openAfter` breaching
 *      samples to open, `closeAfter` clean ones to close, a flap cap (a key re-opening more than `flapMax` times
 *      in 24 h becomes one `flapping` episode that needs `flapCloseAfter` clean samples), tracked-silences that
 *      expire, and a high-severity reminder.
 *   4. {@link planActions} — what the shell would do (diagnose, notify, investigate, file). In `shadow` mode
 *      (slice 1 ships in shadow) only deterministic diagnoses and reports run; notify/investigate/file are
 *      planned but suppressed, so the operator can see what WOULD have happened — EXCEPT a smell whose `id` is
 *      in {@link ./health-smells-notify-list.mjs}'s `NOTIFY_EVEN_IN_SHADOW` (#4077 continuation; that file is
 *      the ONE declared place for this list and names the operator decision behind it), whose `notify` entries
 *      are never suppressed, in any mode. See {@link ../health-watch.mjs}'s own "THE MINIMAL NOTIFY PATH" doc
 *      for the execution side — before this, `notify` was planned but never actually SENT, in any mode, for
 *      any smell.
 *   5. {@link renderEpisodeReport} / {@link renderHealthSection} — the recommendation channel (4065 Fork 4):
 *      a durable per-episode report, and the HEALTH section the operator queue prints, whose first line is the
 *      health watch's own last-tick-completed age.
 */

import { CLAUDE_JOBS_ARCHIVE_DEFAULTS } from './claude-jobs-archive-config.mjs';
import { TMP_SWEEP_DEFAULTS } from './tmp-sweep-config.mjs';
import { createHash } from 'node:crypto';
import { foldLoggedSmells } from './health-smells/logged-smell-persisting.mjs';
import { foldPrAttempts } from './health-pr-attempts.mjs';
import { foldBuilderTicks } from './health-builder-ticks.mjs';
import { mergeLoopTicks, zeroSuccessWindowMinutes } from './health-loop-ticks.mjs';
import { expandRepeatedLines, stripLogTimestamp } from '../lib/log-timestamp.mjs';
import { isHighEntropyToken } from '../lib/secret-scrub.mjs';
import { NOTIFY_EVEN_IN_SHADOW } from './health-smells-notify-list.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** Defaults — every number is config (`<stateRoot>/.conveyor/health/config.json` overrides any of them). */
export const DEFAULT_HEALTH_CONFIG = Object.freeze({
  ...TMP_SWEEP_DEFAULTS,
  tmp: { reviewSeatTtlMin: 120, backlogIndexMaxMb: 2048 },
  health: { diskFreeMinGb: 30 },
  ...CLAUDE_JOBS_ARCHIVE_DEFAULTS,
  mode: 'shadow',
  tickBudgetMs: 60_000,
  // Cadence only: the watch's policy and thresholds resolve in its own settings cascade, never from here.
  liveOwnerWatch: { intervalMinutes: 5 },
  flapMax: 3,
  flapWindowMs: 24 * HOUR,
  flapCloseAfter: 12,
  reminderAfterMs: 4 * HOUR,
  silenceDefaultMs: 72 * HOUR,
  healthStaleAfterMs: 15 * MINUTE,
  // `daemon-silent`: a live daemon with no tick for this long is flagged (floor), and slow recent ticks can stretch
  // that threshold by at most up to the ceiling (live 2026-10-07: a 35-minute tick had stretched it past 1.5 h).
  daemonSilentMinMs: 10 * MINUTE,
  daemonSilentCeilingMs: 30 * MINUTE,
  // A parked review waiting on the operator's ruling alerts after this long (`ruling-needed-waiting`).
  rulingNeededAfterMs: 2 * HOUR,
  // Repeated reviews on one head without a posted result (`review-same-head-unposted`).
  sameHeadReviewWindowMs: 6 * HOUR,
  sameHeadUnpostedReviews: 3,
  historyKeep: 100,
  // Sustained ungated heavy runs: minimum runs per sample, samples per window, and window length.
  heavyRunUngatedMinRuns: 1,
  heavyRunUngatedMinSamples: 2,
  heavyRunUngatedWindowMs: 10 * MINUTE,
  // #4078 — the diagnose-only investigation agent (slice 2). OFF until the operator turns it on (4065 clause 6:
  // agent dispatch is its own settings change, independent of `mode`). The budget is 4078's own numbers.
  investigateDispatch: false,
  investigateMaxRunning: 1,
  investigateMaxPerWindow: 6,
  investigateWindowMs: 24 * HOUR,
  // "no fourth investigation on a (smell, subject) within 7 days"
  investigateSubjectMax: 3,
  investigateSubjectWindowMs: 7 * 24 * HOUR,
  investigateWallClockMs: 20 * MINUTE,
  // A running investigation is stopped on the first tick within this much of its wall clock, so a 5-minute tick
  // cadence still stops it AT OR BEFORE the clock, never up to one tick after it.
  investigateReapLeadMs: 5 * MINUTE,
  // #4079 — filing requests (slice 5). OFF until the operator turns it on, same independent-of-`mode` switch
  // shape as `investigateDispatch` just above (4065 clause 6). See scripts/conveyor/health-file-request.mjs.
  fileDispatch: false,
  fileMaxPerDay: 3,
  fileWindowMs: 24 * HOUR,
  // xkqia1h `pass-failing-repeatedly`: N consecutive failed passes, OR failing with no successful pass for X. A
  // failure-free stretch of `recoverAfterMs` (floor; stretched to 4 pass intervals) means the passes recovered.
  passFailingMinStreak: 3,
  passFailingNoSuccessMs: 30 * MINUTE,
  passFailingRecoverAfterMs: 15 * MINUTE,
  // `operator-hold-aged`: an operator-only hold on a PR alerts once it has been continuously observed this long.
  operatorHoldAgeMinutes: 30,
  loggedSmellPersistMs: 21_600_000,
  loggedSmellQuietMs: 7_200_000,
});

// ── 1. Daemon log parsing ────────────────────────────────────────────────────────────────────────────────────

const TICK_SUMMARY = /^([\w.-]+): tick \((.*?)\) — (.*)$/;
const TICK_FAILED_WHOLE = /^([\w.-]+): tick failed \(non-fatal\): (.*)$/;
const TICK_FAILED_REPO = /^([\w.-]+): (\S+\/\S+) tick failed \(non-fatal[^)]*\): (.*)$/;
const REFUSED = /^([\w.-]+): refused ([\w-]+) (\S+\/\S+) PR #(\d+) — (.*)$/;
const PR_FAILED = /^([\w.-]+): (\S+\/\S+)#(\d+) failed \(non-fatal\): (.*)$/;
const RECONCILE_REFUSED = /^([\w.-]+): reconcile-refused ([\w-]+) (\S+\/\S+) PR #(\d+)/;
const STARTED = /^([\w.-]+): started on (\S+), tick every (\d+)ms/;
const AUTH_ERROR = /Bad credentials|HTTP 401\b|401 Unauthorized|status(?:Code)?[=: ]+401\b/i;
// #4174 follow-up (live-caught 2026-09-27) — `claude --bg`'s own "Workspace not trusted" refusal, the same
// text `we:scripts/operations/dispatch-lane-io.mjs#isTrustRefusal` classifies at the dispatch call site. Counted
// here too, mirroring `AUTH_ERROR` above, so the `dispatch-trust-refused` smell can see a STREAK across ticks
// even though `we:scripts/operations/dispatch-lane-io.mjs`'s own spawn-time retry already resolves most of them
// silently — this is the backstop for whatever still slips through (both retries losing the same race, or a
// dispatch path that reaches `claude --bg` without going through that retry at all). Case-insensitive so it also
// counts the dispatch sink's own normalized message (`… (workspace not trusted for <dir>) — no agent exists`),
// which is what the daemon actually logs once both retries lose (PR #2824 review).
const TRUST_REFUSAL_ERROR = /workspace not trusted/i;

/** Refusal kinds that mean the daemon WANTED to act and could not — the "refusing everything" signal. Every
 *  other kind (`nothing-owed`, `live-process`, `no-findings`, `cap-exhausted`, …) is a correct no-op. */
export const BLOCKING_REFUSALS = Object.freeze(new Set(['no-lane', 'dispatch-failed', 'stale-checkout', 'spawn-failed', 'lane-failed']));

/** Collapse a free-text reason into a stable bucket: digits → N, PR numbers dropped, capped length. */
export function normalizeReason(text) {
  return String(text ?? '')
    .replace(/\s+—\s+.*$/, (m) => m.slice(0, 140))
    .replace(/#\d+/g, '#N')
    .replace(/\b[0-9a-f]{12,40}\b/g, '<sha>')
    .replace(/\d+/g, 'N')
    .slice(0, 160)
    .trim();
}

function countField(text, name) {
  const m = new RegExp(`(\\d+) ${name}\\b`).exec(text) || new RegExp(`\\b${name} (\\d+)\\b`).exec(text);
  return m ? Number(m[1]) : 0;
}

/**
 * PURE: parse an appended chunk of one daemon log.
 * @param {string} text
 * @returns {{ ticks: Array<{owed:number, dispatched:number, refused:number, failed:number, deferred:number,
 *   wholeFailed:boolean, blocking:string[], benign:string[], noLane:Array<{repo:string}>}>,
 *   intervalMs: number|null, restarts: number, authErrors: number, trustRefusals: number, lines: number }}
 */
export function parseDaemonLog(text) {
  // `lead` collects detail lines that arrive BEFORE this chunk's first tick summary: an incremental read can end
  // right after a summary line, so its refusal details land at the top of the NEXT chunk. The fold attaches
  // them to the tick it already counted, instead of dropping them.
  const out = { ticks: [], lead: { blocking: [], benign: [], noLane: [], prs: [] }, intervalMs: null, restarts: 0, authErrors: 0, trustRefusals: 0, lines: 0 };
  let cur = null;
  let started = false;
  const close = () => { if (cur) { out.ticks.push(cur); cur = null; } };
  for (const raw of expandRepeatedLines(text ?? '').split('\n')) {
    const line = stripLogTimestamp(raw.trimEnd());
    if (!line) continue;
    out.lines += 1;
    if (AUTH_ERROR.test(line)) out.authErrors += 1;
    if (TRUST_REFUSAL_ERROR.test(line)) out.trustRefusals += 1;
    let m;
    if ((m = STARTED.exec(line))) { close(); started = true; out.intervalMs = Number(m[3]); out.restarts += 1; continue; }
    if ((m = TICK_SUMMARY.exec(line))) {
      close();
      const body = m[3];
      cur = {
        owed: countField(body, 'owed'), dispatched: countField(body, 'dispatched'), refused: countField(body, 'refused'),
        failed: countField(body, 'failed'), deferred: countField(body, 'deferred'), wholeFailed: false,
        blocking: [], benign: [], noLane: [], prs: [],
      };
      if (cur.failed > 0) cur.blocking.push('dispatch failed');
      if (cur.deferred > 0 && /no acquirable lane/.test(body)) {
        cur.blocking.push('deferred: no acquirable lane');
        // The review daemon's deferral names no repo: recorded UNATTRIBUTED (repo null), never credited to a pool.
        for (let i = 0; i < cur.deferred; i += 1) cur.noLane.push({ repo: null });
      }
      continue;
    }
    if ((m = TICK_FAILED_WHOLE.exec(line))) {
      close();
      out.ticks.push({ owed: 0, dispatched: 0, refused: 0, failed: 0, deferred: 0, wholeFailed: true,
        blocking: [`tick failed: ${normalizeReason(m[2])}`], benign: [], noLane: [], prs: [] });
      continue;
    }
    if (!cur && started) continue; // details after a restart but before its first tick belong to no tick
    const tgt = cur ?? out.lead;
    if ((m = TICK_FAILED_REPO.exec(line))) {
      const why = /behind origin\/main/.test(m[3]) ? 'stale-checkout: dispatching clone behind origin/main' : normalizeReason(m[3]);
      tgt.blocking.push(`repo tick failed: ${why}`);
      continue;
    }
    if ((m = PR_FAILED.exec(line))) {
      // The review daemon's per-PR dispatch failure (`review-daemon: <repo>#N failed (non-fatal): …`).
      const reason = /behind origin\/main/.test(m[4]) ? 'stale-checkout: dispatching clone behind origin/main' : `dispatch failed: ${normalizeReason(m[4])}`;
      tgt.blocking.push(reason);
      tgt.prs.push({ pr: `${m[2]}#${m[3]}`, reason });
      continue;
    }
    if ((m = REFUSED.exec(line))) {
      const kind = m[2];
      const reason = `refused ${kind}: ${normalizeReason(m[5])}`;
      if (BLOCKING_REFUSALS.has(kind)) tgt.blocking.push(reason); else tgt.benign.push(reason);
      if (kind === 'no-lane') tgt.noLane.push({ repo: m[3] });
      tgt.prs.push({ pr: `${m[3]}#${m[4]}`, reason });
      continue;
    }
    if ((m = RECONCILE_REFUSED.exec(line))) {
      const kind = m[2];
      if (BLOCKING_REFUSALS.has(kind)) tgt.blocking.push(`reconcile-refused ${kind}`); else tgt.benign.push(`reconcile-refused ${kind}`);
      tgt.prs.push({ pr: `${m[3]}#${m[4]}`, reason: `reconcile-refused ${kind}` });
    }
  }
  close();
  return out;
}

// xkqia1h — the pass-failure record. `pass-daemon.mjs` writes one of these lines for EVERY failed run of the
// pass it supervises (non-zero exit, killed by a signal, or a spawn failure) and nothing on success, so these lines
// are the only generic per-pass outcome a log carries. Live 2026-10-08: the lease reaper OOM-crashed on every pass
// 08:37Z-15:57Z, each crash an UNSTAMPED V8 dump plus `pass-daemon: … exited on SIGABRT`, and nothing read them.
const PASS_FAILED = /^pass-daemon: (?:\S+ exited (?:with code \d+|on SIG\w+)|failed to spawn \S+)/;
const ISO_PREFIX = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) /;
// A line that states an error (the "why" an alert names) — never a native/JS stack frame or GC trace line.
const ERRORISH = /\b(?:FATAL|[A-Z]\w*Error|error|failed|denied|refused|exception|E[A-Z]{3,}|out of memory|cannot|unable)\b/i;
const NOT_A_REASON = /^\s*(?:\d+: 0x|at |\[\d+:0x|-{3,}|<-{2,})|DeprecationWarning|trace-deprecation/;

/**
 * PURE: the failed passes in an appended chunk of a pass-daemon log, in order. `why` is the last error-looking line
 * of that run (else the exit line itself), capped at 200 chars; `stampMs` is the exit line's own ISO stamp, or null
 * when the line is unstamped (the fold then times it by the health tick that read it).
 * @param {string} text
 * @returns {Array<{stampMs:number|null, why:string}>}
 */
export function parsePassFailures(text) {
  const out = [];
  let lastErr = null;
  for (const raw of String(text ?? '').split('\n')) {
    const trimmed = raw.trimEnd();
    const stamp = ISO_PREFIX.exec(trimmed);
    const line = stripLogTimestamp(trimmed);
    if (!line.trim()) continue;
    if (PASS_FAILED.test(line)) {
      out.push({ stampMs: stamp ? Date.parse(stamp[1]) : null, why: (lastErr ?? line).slice(0, 200) });
      lastErr = null;
      continue;
    }
    if (ERRORISH.test(line) && !NOT_A_REASON.test(line)) lastErr = line.trim();
  }
  return out;
}

/** PURE: fold a sample's failed passes into the remembered list (last 6 h, at most 200). On a bootstrap read the
 *  tail is history of unknown age, so an unstamped failure there is dropped (stamping it "now" would invent a
 *  streak); a stamped one keeps its own time. */
export function foldPassFailures(prev, sample, now) {
  const at = Math.min(now, sample.mtimeMs ?? now);
  const fresh = parsePassFailures(sample.text)
    .filter((f) => !sample.bootstrap || f.stampMs != null)
    .map((f) => ({ at: f.stampMs != null && f.stampMs <= now ? f.stampMs : at, why: f.why }));
  return [...(prev || []), ...fresh].filter((f) => f.at >= now - 6 * HOUR).slice(-200);
}

// ── 1b. `ps` output parsing (machine-overload's own input) ──────────────────────────────────────────────────────

const PS_ROW = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\S+)\s+(.*)$/;

/**
 * PURE: parse `ps -Ao pid,ppid,pcpu,etime,command` output (any BSD/macOS `ps` in that column order) into rows.
 * Skips the header line and anything else that does not start with `<pid> <ppid> <pcpu>` — never throws on a
 * malformed line, so one odd row never loses the rest of the snapshot.
 * @param {string} text
 * @returns {Array<{pid:number, ppid:number, pcpu:number, etime:string, command:string}>}
 */
export function parsePsOutput(text) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    const m = PS_ROW.exec(raw);
    if (!m) continue;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), pcpu: Number(m[3]), etime: m[4], command: m[5].trim() });
  }
  return out;
}

/** A tick is UNPRODUCTIVE when it dispatched nothing while something blocked it (a blocking refusal, a failed
 *  dispatch, a no-lane deferral, a failed repo/whole tick). Idle, or owed work refused only by correct no-ops, is not. */
export function tickIsUnproductive(t) {
  if (!t) return false;
  if (t.dispatched > 0) return false;
  // Owed work alone is not a signal: owed PRs whose only refusals are correct no-ops (`live-process`,
  // `cap-exhausted`, …) must never count. Only a blocking reason or a thrown tick does.
  return !!t.wholeFailed || (t.blocking?.length ?? 0) > 0;
}

/** xpinskip — does a blocking reason say the dispatching clone was refused as behind origin/main? Marks the
 *  tick `s: 1` in `recentTicks` so `dispatch-refused-stale-clone` can measure how long the streak has run. */
export function isStaleRefusal(reason) { return /stale-checkout/.test(String(reason ?? '')); }

// ── 2. Per-daemon memory ─────────────────────────────────────────────────────────────────────────────────────

/**
 * PURE: fold one sample of one daemon's log into its memory.
 * @param {object|undefined} prev  the previous memory (undefined on first sight)
 * @param {{ name:string, mtimeMs:number, sizeBytes:number, text:string, bootstrap:boolean,
 *   defaultIntervalMs?:number, hasTickLines?:boolean }} sample
 * @param {number} now
 */
/** A PR's remembered refusal is its OWNER-STATE reason. `timeout-retry-ineligible` is only the re-run path saying
 *  "not me" and is logged AFTER the real verdict in the same tick (PR #4141: `fix-loop-hold` was masked by it), so it
 *  never overwrites a different reason recorded for the same tick. */
export function recordPrRefusal(refusals, r, at) {
  const prev = refusals[r.pr];
  if (prev && prev.at === at && /^reconcile-refused timeout-retry-ineligible\b/.test(r.reason) && prev.reason !== r.reason) return;
  refusals[r.pr] = { reason: r.reason, at };
}

export function foldDaemonMemory(prev, sample, now) {
  const parsed = parseDaemonLog(sample.text);
  const mem = prev ? { ...prev, unproductiveReasons: { ...(prev.unproductiveReasons || {}) } } : {
    name: sample.name, intervalMs: null, lastTickAt: null, lastTickEstimated: false, ticksSeen: 0,
    unproductiveSince: null, unproductiveTicks: 0, unproductiveReasons: {}, lastTick: null,
    authErrorTimes: [], trustRefusalTimes: [], noLaneTimes: [], recentTicks: [], prRefusals: {}, lastGrowthAt: null, lastSize: 0, restarts: 0,
  };
  mem.recentTicks = [...(mem.recentTicks || [])];
  mem.prRefusals = { ...(mem.prRefusals || {}) };
  mem.intervalMs = parsed.intervalMs ?? mem.intervalMs ?? sample.defaultIntervalMs ?? 120_000;
  mem.prAttempts = foldPrAttempts(prev?.prAttempts, sample, now, mem.intervalMs);
  mem.restarts += parsed.restarts;
  mem.passFailures = foldPassFailures(prev?.passFailures, sample, now);
  if (sample.sizeBytes !== mem.lastSize || !prev) mem.lastGrowthAt = Math.min(sample.mtimeMs, now);
  mem.lastSize = sample.sizeBytes;
  mem.bootstrapEstimated = !!sample.bootstrap;

  // Late details for the tick the previous sample already counted (see `lead` in parseDaemonLog).
  const lead = parsed.lead;
  if (!sample.bootstrap && mem.lastTick && (lead.blocking.length || lead.benign.length || lead.prs.length)) {
    const at = mem.lastTick.at ?? mem.lastTickAt ?? now;
    const wasUnproductive = mem.lastTick.unproductive;
    mem.lastTick = { ...mem.lastTick, blocking: [...mem.lastTick.blocking, ...lead.blocking].slice(0, 5), noLane: [...(mem.lastTick.noLane || []), ...lead.noLane.map((x) => x.repo)] };
    for (const nl of lead.noLane) mem.noLaneTimes.push({ at, repo: nl.repo });
    for (const r of lead.prs) recordPrRefusal(mem.prRefusals, r, at);
    // xpinskip — a stale-clone refusal that arrived as a late detail still marks its tick (`s`).
    if (lead.blocking.some(isStaleRefusal)) {
      const last = mem.recentTicks.at(-1);
      if (last && last.at === at) mem.recentTicks[mem.recentTicks.length - 1] = { ...last, s: 1 };
    }
    const nowUnproductive = tickIsUnproductive({ ...mem.lastTick, blocking: mem.lastTick.blocking });
    if (nowUnproductive) {
      if (!wasUnproductive) {
        mem.lastTick.unproductive = true;
        if (mem.unproductiveSince == null) { mem.unproductiveSince = at; mem.unproductiveReasons = {}; mem.unproductiveTicks = 0; }
        mem.unproductiveTicks += 1;
        const last = mem.recentTicks.at(-1);
        if (last && last.at === at) mem.recentTicks[mem.recentTicks.length - 1] = { ...last, u: 1, why: last.why ?? lead.blocking[0] ?? null };
      }
      for (const r of lead.blocking) mem.unproductiveReasons[r] = (mem.unproductiveReasons[r] || 0) + 1;
    }
  }

  const n = parsed.ticks.length;
  // Bootstrap: spread the ticks backwards from mtime at the tick interval (an estimate, flagged).
  // Steady state: every tick seen in this sample happened since the last sample — stamp it `now`.
  const tickTime = (i) => (sample.bootstrap ? sample.mtimeMs - (n - 1 - i) * mem.intervalMs : Math.min(now, sample.mtimeMs));
  parsed.ticks.forEach((t, i) => {
    const at = tickTime(i);
    mem.ticksSeen += 1;
    mem.lastTickAt = at;
    mem.lastTickEstimated = !!sample.bootstrap;
    mem.lastTick = { at, dispatched: t.dispatched, owed: t.owed, refused: t.refused, wholeFailed: t.wholeFailed, blocking: t.blocking.slice(0, 5), noLane: t.noLane.map((x) => x.repo), unproductive: tickIsUnproductive(t) };
    for (const nl of t.noLane) mem.noLaneTimes.push({ at, repo: nl.repo });
    for (const r of t.prs || []) recordPrRefusal(mem.prRefusals, r, at);
    mem.recentTicks.push({
      at, u: tickIsUnproductive(t) ? 1 : 0, f: t.wholeFailed ? 1 : 0, why: t.blocking[0] ?? null,
      ...(t.blocking.some(isStaleRefusal) ? { s: 1 } : {}),
    });
    if (tickIsUnproductive(t)) {
      if (mem.unproductiveSince == null) { mem.unproductiveSince = at; mem.unproductiveReasons = {}; mem.unproductiveTicks = 0; }
      mem.unproductiveTicks += 1;
      const reasons = t.blocking.length ? t.blocking : ['owed work left undispatched'];
      for (const r of reasons) mem.unproductiveReasons[r] = (mem.unproductiveReasons[r] || 0) + 1;
    } else {
      mem.unproductiveSince = null; mem.unproductiveTicks = 0; mem.unproductiveReasons = {};
    }
  });
  if (parsed.authErrors > 0) {
    for (let i = 0; i < parsed.authErrors; i += 1) mem.authErrorTimes.push(sample.bootstrap ? sample.mtimeMs : now);
  }
  // Memory persisted by a build that predates this field has no array yet — default it before pushing.
  mem.trustRefusalTimes = [...(mem.trustRefusalTimes || [])];
  if (parsed.trustRefusals > 0) {
    for (let i = 0; i < parsed.trustRefusals; i += 1) mem.trustRefusalTimes.push(sample.bootstrap ? sample.mtimeMs : now);
  }
  const keepAfter = now - 2 * HOUR;
  mem.authErrorTimes = mem.authErrorTimes.filter((t) => t >= keepAfter).slice(-200);
  mem.trustRefusalTimes = mem.trustRefusalTimes.filter((t) => t >= keepAfter).slice(-200);
  mem.noLaneTimes = mem.noLaneTimes.filter((e) => e.at >= keepAfter).slice(-500);
  mem.recentTicks = mem.recentTicks.filter((e) => e.at >= keepAfter).slice(-300);
  mem.prRefusals = Object.fromEntries(Object.entries(mem.prRefusals).sort((a, b) => b[1].at - a[1].at).slice(0, 200));
  return mem;
}

// ── 2b. Operator-hold memory (`operator-hold-aged`) ──────────────────────────────────────────────────────────────

export const OPERATOR_HOLD_SMELL_ID = 'operator-hold-aged';
/** The hold kinds the review daemon reports (mirrors `OPERATOR_HOLD_KINDS` in skills-src/conveyor/review-daemon.mjs;
 *  a test pins the two together). */
export const OPERATOR_HOLD_KINDS = Object.freeze(['cap-exhausted', 'stood-down', 'review-referrals-pending', 'ruling-dispute']);
const OPERATOR_HOLD_RECORD_PREFIX = 'review-daemon: operator-holds ';
const WATCHED_REPOS = new Set(Object.values(CONSTELLATION_REPOS).map((r) => r.slug));
const MAX_HOLDS_PER_RECORD = 2000;
/** A gap between two snapshots of one repository longer than this many of the daemon's own intervals breaks continuity. */
const HOLD_CONTINUITY_INTERVALS = 2;

/** The stable (repository, PR, kind) subject of an `operator-hold-aged` episode. */
export function operatorHoldSubject({ repo, prNumber, kind }) { return `${repo}#${prNumber}:${kind}`; }

/** PURE: a validated snapshot record, or null. Only the slug, PR numbers, kinds and times survive — nothing else is copied. */
function validateOperatorHoldRecord(rec, now) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec) || rec.version !== 1) return null;
  if (typeof rec.repo !== 'string' || !WATCHED_REPOS.has(rec.repo)) return null;
  if (typeof rec.observedAt !== 'number' || !Number.isFinite(rec.observedAt) || rec.observedAt < 0 || rec.observedAt > now) return null;
  if (typeof rec.intervalMs !== 'number' || !Number.isFinite(rec.intervalMs) || rec.intervalMs <= 0) return null;
  if (!Array.isArray(rec.holds) || rec.holds.length > MAX_HOLDS_PER_RECORD) return null;
  const holds = new Map();
  for (const h of rec.holds) {
    if (!h || typeof h !== 'object' || !Number.isInteger(h.prNumber) || h.prNumber <= 0 || !OPERATOR_HOLD_KINDS.includes(h.kind)) return null;
    holds.set(`${h.prNumber}|${h.kind}`, { prNumber: h.prNumber, kind: h.kind });
  }
  return { repo: rec.repo, observedAt: rec.observedAt, intervalMs: rec.intervalMs, holds: [...holds.values()] };
}

/**
 * PURE: the operator-hold snapshot records in a chunk of review-daemon log, in file order, as events: a valid
 * `{type:'record', ...}`, or `{type:'unknown', repo}` for a recognized-but-malformed record (`repo` is the watched
 * repository it names, or null when it cannot be identified safely — then the whole stream is unknown). A malformed
 * record is never read as an empty hold set. Unrelated lines are ignored.
 */
export function parseOperatorHoldRecords(text, now) {
  const events = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = stripLogTimestamp(raw.trimEnd());
    if (!line.startsWith(OPERATOR_HOLD_RECORD_PREFIX)) continue;
    let rec = null;
    try { rec = JSON.parse(line.slice(OPERATOR_HOLD_RECORD_PREFIX.length)); } catch { rec = null; }
    const ok = validateOperatorHoldRecord(rec, now);
    if (ok) events.push({ type: 'record', ...ok });
    else events.push({ type: 'unknown', repo: typeof rec?.repo === 'string' && WATCHED_REPOS.has(rec.repo) ? rec.repo : null });
  }
  return events;
}

/**
 * PURE: fold one sample of the review-daemon log's operator-hold snapshots into the persisted hold memory.
 * `memory = { v:1, repos:{ [slug]:{at, intervalMs, broken, keys:{ 'pr|kind': {prNumber, kind, first, last, lb?} }} }, cleared:{...} }`.
 *
 * - `first` is the first valid observation of the current uninterrupted hold; `last` the latest confirmation. Age is
 *   `last - first`, so it never advances because the watch clock ticked.
 * - Continuity breaks (`broken`) on an unavailable log, a malformed record, or a gap past two of the daemon's intervals;
 *   the next valid snapshot then restarts the onset of every still-present hold. Unknown never clears anything.
 * - A valid snapshot lacking a key is positive clearance (also for an open episode the memory never saw): the identity
 *   goes to `cleared` until its episode has closed, so the detector can emit the explicit clean result.
 * @param {object|undefined} prev
 * @param {{available?:boolean, text?:string, bootstrap?:boolean}} probe
 * @param {number} now
 * @param {{episodes?:object}} [o]
 */
export function foldOperatorHolds(prev, probe, now, { episodes = {} } = {}) {
  const mem = {
    v: 1,
    repos: Object.fromEntries(Object.entries(prev?.repos || {}).map(([k, r]) => [k, { ...r, keys: { ...r.keys } }])),
    cleared: { ...(prev?.cleared || {}) },
  };
  const breakRepo = (repo) => { if (mem.repos[repo]) mem.repos[repo].broken = true; };
  const breakAll = () => { for (const repo of Object.keys(mem.repos)) breakRepo(repo); };
  const openOnes = Object.values(episodes || {}).filter((e) => e?.smell === OPERATOR_HOLD_SMELL_ID);
  if (probe?.available === false) breakAll();
  else for (const ev of parseOperatorHoldRecords(probe?.text, now)) {
    if (ev.type === 'unknown') { if (ev.repo) breakRepo(ev.repo); else breakAll(); continue; }
    const prior = mem.repos[ev.repo];
    if (prior && ev.observedAt <= prior.at) continue; // duplicate or out-of-order
    const continuous = !!prior && !prior.broken && ev.observedAt - prior.at <= HOLD_CONTINUITY_INTERVALS * ev.intervalMs;
    const keys = {};
    for (const h of ev.holds) {
      const key = `${h.prNumber}|${h.kind}`;
      const old = prior?.keys[key];
      keys[key] = old && continuous ? { ...old, last: ev.observedAt }
        : { prNumber: h.prNumber, kind: h.kind, first: ev.observedAt, last: ev.observedAt, ...(probe.bootstrap && !prior ? { lb: 1 } : {}) };
    }
    const gone = [...Object.entries(prior?.keys || {}).filter(([k]) => !(k in keys)).map(([, v]) => v),
      // An open episode this memory never saw (older state): the same positive clearance.
      ...openOnes.map((e) => e.measure).filter((m) => m?.repo === ev.repo && Number.isInteger(m.prNumber)
        && OPERATOR_HOLD_KINDS.includes(m.kind) && !(`${m.prNumber}|${m.kind}` in keys) && !prior?.keys[`${m.prNumber}|${m.kind}`])];
    for (const g of gone) mem.cleared[operatorHoldSubject({ repo: ev.repo, prNumber: g.prNumber, kind: g.kind })] = { repo: ev.repo, prNumber: g.prNumber, kind: g.kind };
    mem.repos[ev.repo] = { at: ev.observedAt, intervalMs: ev.intervalMs, broken: false, keys };
  }
  // A snapshot stream that went quiet for longer than two intervals cannot prove the holds are still there.
  for (const r of Object.values(mem.repos)) if (now - r.at > HOLD_CONTINUITY_INTERVALS * r.intervalMs) r.broken = true;
  const open = new Set(openOnes.map((e) => e.subject));
  for (const subject of Object.keys(mem.cleared)) if (!open.has(subject)) delete mem.cleared[subject];
  return mem;
}

/** PURE: what the `operator-hold-aged` detector reads — only holds whose repository has an intact observation stream. */
export function operatorHoldView(mem, episodes = {}) {
  const current = [];
  for (const [repo, r] of Object.entries(mem?.repos || {})) {
    if (r.broken) continue;
    for (const h of Object.values(r.keys)) current.push({ repo, prNumber: h.prNumber, kind: h.kind, first: h.first, last: h.last, lowerBound: !!h.lb });
  }
  return {
    current,
    cleared: new Set(Object.keys(mem?.cleared || {})),
    clearedHolds: Object.values(mem?.cleared || {}),
    openSubjects: new Set(Object.values(episodes || {}).filter((e) => e?.smell === OPERATOR_HOLD_SMELL_ID).map((e) => e.subject)),
  };
}

// ── 3. Episodes ──────────────────────────────────────────────────────────────────────────────────────────────

export function episodeKey(smellId, subject) { return `${smellId}::${subject}`; }

function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }

/** Stable id for the episode report file: `<utc date>-<smell>-<subject>-<HHMM>`. */
export function episodeId(smellId, subject, openedAt) {
  const d = new Date(openedAt).toISOString();
  return `${d.slice(0, 10)}-${slug(smellId)}-${slug(subject)}-${d.slice(11, 13)}${d.slice(14, 16)}`;
}

export function emptyHealthState() {
  return { version: 1, episodes: {}, opens: {}, history: [], silences: [], daemons: {}, probeErrors: {}, lastTick: null };
}

function matchSilence(silences, smell, subject) {
  return (silences || []).find((s) => s.smell === smell && (s.subject == null || s.subject === '*' || s.subject === subject));
}

/**
 * PURE: step every episode by one tick's smell results.
 * @param {ReturnType<typeof emptyHealthState>} state
 * @param {Array<{ smell: object, results: Array<{subject:string, breach:boolean, resolvedEpisodeId?:string, severity?:string, escalation?:object, measure?:object, summary?:string}>|null }>} evaluations
 *   `results: null` means the smell had no sample this tick (probe not due / errored) — its episodes do not move.
 * @param {number} now
 * @param {{ config?: object, activeCards?: Set<string> }} [opts]
 * @returns {{ state: object, transitions: Array<{type:string, key:string, episode:object}> }}
 */
export function stepEpisodes(state, evaluations, now, { config = DEFAULT_HEALTH_CONFIG, activeCards = new Set() } = {}) {
  const cfg = { ...DEFAULT_HEALTH_CONFIG, ...config };
  const next = {
    ...state,
    episodes: Object.fromEntries(Object.entries(state.episodes || {}).map(([k, e]) => [k, { ...e }])),
    opens: Object.fromEntries(Object.entries(state.opens || {}).map(([k, v]) => [k, v.filter((t) => t >= now - cfg.flapWindowMs)])),
    history: [...(state.history || [])],
    silences: (state.silences || []).map((s) => ({ ...s })),
  };
  const transitions = [];
  const emit = (type, key) => transitions.push({ type, key, episode: next.episodes[key] ?? next.history.at(-1) });

  for (const { smell, results } of evaluations) {
    if (!Array.isArray(results)) continue;
    const seen = new Set();
    const openAfter = smell.openAfter ?? 2;
    const closeAfter = smell.closeAfter ?? 3;
    for (const r of results) {
      const key = episodeKey(smell.id, r.subject);
      seen.add(key);
      let ep = next.episodes[key];
      // Confirmed recovery can precede another breach between samples. Retire only the
      // named episode (including a flapping one), then evaluate the current observation.
      if (ep && typeof r.resolvedEpisodeId === 'string' && r.resolvedEpisodeId === ep.id) {
        applyClean(ep, key, true);
        ep = next.episodes[key];
      }
      if (r.breach) {
        const wasOpen = ep && ep.status !== 'pending';
        const priorSeverity = ep?.severity;
        const priorNeedsYou = ep?.escalation?.status === 'needs-you';
        if (!ep) {
          ep = next.episodes[key] = {
            key, smell: smell.id, subject: r.subject, status: 'pending', severity: r.severity ?? smell.severity ?? 'medium',
            action: smell.action ?? 'alert', breachStreak: 0, cleanStreak: 0, firstBreachAt: now,
            openedAt: null, lastBreachAt: null, id: null, tracked: null, remindedAt: null, samples: 0,
          };
        }
        // Finding severity is authoritative when present; absent overrides preserve duration escalation.
        if (r.severity != null) ep.severity = r.severity;
        // A clean observation breaks the duration clock even when close hysteresis keeps the episode.
        if (ep.cleanStreak > 0 && ep.severity === 'medium' && smell.escalateAfterMs !== undefined) ep.firstBreachAt = now;
        ep.breachStreak += 1; ep.cleanStreak = 0; ep.lastBreachAt = now; ep.samples += 1;
        ep.measure = r.measure ?? {}; ep.summary = r.summary ?? ''; ep.recommendation = r.recommendation ?? smell.recommendationHint ?? '';
        // xegykal — a smell may name a human-only escalation (`{humanOnly, actionRef, description, status, reason}`);
        // the Plateau WIP page lists every open episode carrying `humanOnly: true` as one that needs a person.
        if (r.escalation && typeof r.escalation === 'object') ep.escalation = r.escalation;
        else delete ep.escalation;
        // Also handles persisted high-severity notes from engines that ignored finding severity.
        const findingBecameHigh = wasOpen && ep.severity === 'high'
          && (priorSeverity !== 'high' || (!priorNeedsYou && ep.escalation?.status === 'needs-you'));
        if (findingBecameHigh) {
          ep.escalatedAt = now;
          ep.findingEscalatedAt = now;
          ep.remindedAt = null;
          emit('escalated', key);
        }
        if (ep.status === 'pending' && ep.breachStreak >= openAfter) {
          const opens = next.opens[key] || [];
          opens.push(now);
          next.opens[key] = opens;
          ep.openedAt = now;
          ep.id = episodeId(smell.id, r.subject, now);
          ep.status = opens.length > cfg.flapMax ? 'flapping' : 'open';
          emit(ep.status === 'flapping' ? 'flapping' : 'opened', key);
        }
        if (ep.status !== 'pending' && ep.severity === 'medium'
          && Number.isFinite(smell.escalateAfterMs) && smell.escalateAfterMs > 0
          && Number.isFinite(ep.firstBreachAt) && ep.firstBreachAt <= now
          && now - ep.firstBreachAt >= smell.escalateAfterMs) {
          ep.severity = 'high';
          ep.escalatedAt = now;
          emit('escalated', key);
        }
      } else if (ep) {
        applyClean(ep, key);
      }
    }
    // Disappeared subjects are clean unless the descriptor declares incomplete coverage unknown.
    for (const [key, ep] of Object.entries(next.episodes)) {
      if (ep.smell === smell.id && !seen.has(key) && !smell.missingSubjectsUnknown) applyClean(ep, key);
    }

    function applyClean(ep, key, confirmedRecovery = false) {
      ep.cleanStreak += 1; ep.breachStreak = 0; ep.samples += 1;
      if (ep.status === 'pending') { delete next.episodes[key]; return; }
      const need = ep.status === 'flapping' ? cfg.flapCloseAfter : closeAfter;
      if (confirmedRecovery || ep.cleanStreak >= need) {
        ep.status = 'closed'; ep.closedAt = now;
        delete next.episodes[key];
        next.history.push(ep);
        emit('closed', key);
      }
    }
  }

  // Tracked-silences: a matching unexpired silence quiets an open episode; an expired one re-raises it once.
  for (const [key, ep] of Object.entries(next.episodes)) {
    if (ep.status === 'pending') continue;
    const s = matchSilence(next.silences, ep.smell, ep.subject);
    if (!s) { ep.tracked = null; continue; }
    const live = (s.expiresAt ?? 0) > now || (s.card && activeCards.has(String(s.card)));
    if (live) { ep.tracked = { card: s.card ?? null, until: s.expiresAt ?? null }; continue; }
    if (ep.tracked || !s.expiredNotified) {
      ep.tracked = null;
      s.expiredNotified = true;
      emit('silence-expired', key);
    }
  }
  // High-severity reminder: once after opening (or a finding escalation), if still untracked.
  for (const [key, ep] of Object.entries(next.episodes)) {
    if (ep.status === 'pending' || ep.tracked || ep.severity !== 'high' || ep.remindedAt) continue;
    const remindSince = ep.findingEscalatedAt ?? ep.openedAt;
    if (remindSince != null && now - remindSince >= cfg.reminderAfterMs) { ep.remindedAt = now; emit('reminder', key); }
  }
  next.history = next.history.slice(-cfg.historyKeep);
  return { state: next, transitions };
}

// ── 4. Action plan ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * PURE: turn transitions into the actions the shell performs. Deterministic diagnoses always run (on open);
 * notify / investigate / file are SUPPRESSED in shadow mode — listed with `suppressed` so the report shows
 * what would have happened.
 *
 * `notifySet` — a smell whose `id` is a member is the ONE opt-in exception to that shadow-mode suppression.
 * Defaults to {@link ./health-smells-notify-list.mjs}'s `NOTIFY_EVEN_IN_SHADOW`, the single declared place for
 * this list (#4077 continuation — see that file's own header for the operator decision behind its contents;
 * before it existed, notify scope was scattered per-smell `notifyEvenInShadow: true` fields with no one place
 * that named the whole surface). Injectable so a caller (a test, a future per-operator override) never has to
 * mutate the real registry to see a different notify surface. A smell whose id is NOT in the set is completely
 * unaffected — its `notify` entries stay suppressed in shadow exactly as before this mechanism existed. Never
 * applies to `investigate`/`file`.
 *
 * `investigateDispatch` (#4078) — `investigate` is suppressed unless the operator turned agent dispatch on
 * (`config.investigateDispatch: true`), in any mode. An unsuppressed entry is only a candidate: the budget
 * (one per episode, one running, the rolling caps, inhibiting episodes) is decided by
 * `we:scripts/conveyor/health-investigate-dispatch.mjs#planInvestigations`, which reads every open episode —
 * not only this tick's transitions — so an episode refused for "one already running" is picked up once the slot frees.
 */
function notifySuppressedByDescriptor(smell, ep) {
  return smell.notify === 'never' && ep.severity !== 'high';
}

export function planActions(transitions, smellsById, {
  mode = 'shadow', notifySet = NOTIFY_EVEN_IN_SHADOW, investigateDispatch = false, fileDispatch = false,
} = {}) {
  const plan = [];
  for (const t of transitions) {
    const ep = t.episode;
    const smell = smellsById[ep?.smell];
    if (!ep || !smell) continue;
    const shadowSuppressed = mode === 'shadow' && !notifySet.has(smell.id);
    if (t.type === 'opened' || t.type === 'flapping') {
      if (smell.diagnose) plan.push({ kind: 'diagnose', key: t.key, diagnose: smell.diagnose });
      if (!notifySuppressedByDescriptor(smell, ep) && ep.severity === 'high' && !ep.tracked) plan.push({ kind: 'notify', key: t.key, suppressed: shadowSuppressed ? 'shadow mode' : null });
      if (smell.action === 'investigate') {
        const off = mode === 'shadow' ? 'shadow mode (agent investigation dispatch is off — config `investigateDispatch`)' : 'agent investigation dispatch is off (config `investigateDispatch`)';
        plan.push({ kind: 'investigate', key: t.key, suppressed: investigateDispatch === true ? null : off });
      }
      if (smell.action === 'file') {
        const off = mode === 'shadow' ? 'shadow mode (filing dispatch is off — config `fileDispatch`)' : 'filing dispatch is off (config `fileDispatch`)';
        plan.push({ kind: 'file', key: t.key, suppressed: fileDispatch === true ? null : off });
      }
    } else if (t.type === 'escalated' || t.type === 'reminder' || t.type === 'silence-expired') {
      if (ep.severity === 'low') continue;
      // Duration-policy episodes stay quiet until high, including silence expiry.
      if ((t.type === 'escalated' || smell.escalateAfterMs !== undefined) && (ep.severity !== 'high' || ep.tracked)) continue;
      if (!notifySuppressedByDescriptor(smell, ep)) plan.push({ kind: 'notify', key: t.key, reason: t.type, suppressed: shadowSuppressed ? 'shadow mode' : null });
    }
  }
  // A delayed confirmed breach can escalate on the same tick as expiry and the four-hour reminder.
  // stepEpisodes has already consumed that reminder; retain only one delivery for this key.
  const coalescedKeys = new Set(transitions.filter(t => t.type === 'escalated' || smellsById[t.episode?.smell]?.escalateAfterMs !== undefined).map(t => t.key));
  const notified = new Set();
  return plan.filter((p) => {
    if (p.kind !== 'notify' || !coalescedKeys.has(p.key)) return true;
    if (notified.has(p.key)) return false;
    notified.add(p.key);
    return true;
  });
}

// ── 5. Rendering ─────────────────────────────────────────────────────────────────────────────────────────────

const TOKENISH = /\b(gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9-]{20,}|xox[abp]-[A-Za-z0-9-]{10,})\b/g;

/** PURE: redact credential-shaped tokens from any text headed for a durable report (4065: reports are scrubbed). */
export function scrubText(text) {
  return String(text ?? '')
    .replace(/(Bearer|token)\s+[A-Za-z0-9._-]{16,}/gi, '$1 [redacted]')
    .replace(TOKENISH, '[redacted]')
    .split(/(\s+)/)
    .map((tok) => (/^[0-9a-f]{7,40}$/i.test(tok) || !isHighEntropyToken(tok) ? tok : '[redacted]'))
    .join('');
}

/**
 * PURE: shrink a diagnosis command's output for the report. JSON output (a declared operation's `--json`) is
 * summarized — every array of records counted by `kind` × `verdict`, plus any `gaps`/`reasons` strings — so
 * the report says "12 lease records: 9 live, 3 dead" instead of the tail of a 60 KB dump. Anything else keeps
 * its last `maxChars`.
 */
export function summarizeDiagnosisOutput(output, maxChars = 4000) {
  const text = String(output ?? '');
  const start = text.indexOf('{');
  let json = null;
  if (start >= 0) { try { json = JSON.parse(text.slice(start)); } catch { json = null; } }
  if (!json || typeof json !== 'object') return text.slice(-maxChars);
  const lines = [];
  const seen = new Set();
  const walk = (o, path, depth) => {
    if (!o || typeof o !== 'object' || depth > 5) return;
    if (Array.isArray(o)) {
      if (o.length && typeof o[0] === 'object' && o[0] && ('verdict' in o[0] || 'kind' in o[0])) {
        const sig = JSON.stringify(o.map((r) => [r.kind, r.verdict]));
        if (seen.has(sig)) return;
        seen.add(sig);
        const counts = {};
        for (const r of o) { const k = `${r.kind ?? '?'}:${typeof r.verdict === 'string' ? r.verdict : r.verdict ? 'object' : '-'}`; counts[k] = (counts[k] || 0) + 1; }
        lines.push(`${path}: ${o.length} record(s) — ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
      } else if (o.length && typeof o[0] === 'string') {
        const sig = JSON.stringify(o);
        if (seen.has(sig)) return;
        seen.add(sig);
        lines.push(`${path}: ${o.slice(0, 5).join(' | ')}${o.length > 5 ? ` (+${o.length - 5})` : ''}`);
      }
      return;
    }
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && /reason|verdict|status|summary|message/i.test(k)) lines.push(`${path}.${k}: ${v.slice(0, 200)}`);
      else walk(v, `${path}.${k}`, depth + 1);
    }
  };
  walk(json, '', 0);
  return (lines.join('\n') || text.slice(-maxChars)).slice(0, maxChars);
}

/** PURE: {@link scrubText} applied to every string (and every object key) in a JSON-able value — what the shell persists (episode
 *  `.json`, `state.json`) gets the same redaction as the `.md` report. */
export function scrubDeep(value) {
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubDeep);
  // Keys too: reason histograms (`unproductiveReasons`) are keyed BY the reason text.
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [scrubText(k), scrubDeep(v)]));
  return value;
}

export function fmtAge(ms) {
  if (ms == null || !Number.isFinite(ms)) return '?';
  const m = Math.round(ms / MINUTE);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h${String(m % 60).padStart(2, '0')}m` : `${Math.floor(h / 24)}d`;
}

/** PURE: a backtick delimiter one longer than the longest backtick run in `text` (min `min`), so untrusted
 *  text can never close the fence / inline span it sits in. */
export function fenceFor(text, min = 3) {
  const longest = Math.max(0, ...(String(text ?? '').match(/`+/g) || []).map((r) => r.length));
  return '`'.repeat(Math.max(min, longest + 1));
}

/** PURE: `text` as a fenced block whose fence cannot be closed from inside. */
function fenced(text, info = '') {
  const fence = fenceFor(text);
  return [`${fence}${info}`, text, fence];
}

/**
 * PURE (#4078): the "Agent investigation" section of an episode report — `[]` when no investigation was ever
 * considered. `ep.investigationStatus` is the dispatcher's own line (running / held / stopped); `ep.investigation`
 * is the agent's findings, already privacy-scrubbed when recorded
 * (`health-investigate-dispatch.mjs#recordFindings`) and scrubbed once more here as the last choke point.
 */
export function renderInvestigationSection(ep) {
  const st = ep?.investigationStatus;
  const inv = ep?.investigation;
  if (!st && !inv) return [];
  const lines = ['## Agent investigation', ''];
  if (st) {
    const who = st.session ? ` · session \`${st.session}\`` : '';
    lines.push(`- ${st.status}${st.reason ? ` — ${scrubText(st.reason)}` : ''}${who}`, '');
  }
  if (!inv) return lines;
  const rec = inv.recommendation || {};
  lines.push(
    `Recorded ${inv.recordedAt || '?'}. Diagnose-only: nothing below was applied.`, '',
    `- **What is wrong:** ${scrubText(rec.whatIsWrong || '—')}`,
    `- **Product change that fixes it:** ${scrubText(rec.productChange || '—')}`,
    `- **Next step:** ${scrubText(rec.nextStep || '—')}`,
    '',
  );
  for (const ev of Array.isArray(inv.evidence) ? inv.evidence : []) {
    const cmd = scrubText(ev.command);
    const out = scrubText(ev.output);
    const span = fenceFor(cmd, 1);
    lines.push(`Evidence — ${span}${cmd.startsWith('`') || cmd.endsWith('`') ? ` ${cmd} ` : cmd}${span}`, '', ...fenced(out), '');
  }
  return lines;
}

/** PURE: the durable per-episode report (markdown). */
export function renderEpisodeReport(ep, { now, smell, diagnosis = null, plan = [], mode = 'shadow' } = {}) {
  const lines = [
    `# Health episode: ${ep.smell} — ${ep.subject}`,
    '',
    `- Status: **${ep.status}**${ep.tracked ? ` (tracked by card ${ep.tracked.card ?? '?'}, quiet)` : ''} · severity ${ep.severity} · mode ${mode}`,
    `- Opened: ${ep.openedAt ? new Date(ep.openedAt).toISOString() : '—'} (${fmtAge(now - (ep.openedAt ?? now))} ago) · last breach ${ep.lastBreachAt ? new Date(ep.lastBreachAt).toISOString() : '—'}`,
    ...(Number.isFinite(ep.escalatedAt) ? [`- Duration escalated to high: ${new Date(ep.escalatedAt).toISOString()}`] : []),
    '',
    '## What is wrong',
    '',
    scrubText(ep.summary || '(no summary)'),
    '',
    '## Measurements',
    '',
    ...fenced(scrubText(JSON.stringify(ep.measure ?? {}, null, 2)), 'json'),
    '',
  ];
  if (diagnosis) {
    lines.push('## Deterministic diagnosis', '', `\`${diagnosis.command}\` → exit ${diagnosis.code}${diagnosis.timedOut ? ' (timed out)' : ''}`, '', ...fenced(scrubText(diagnosis.output || '').slice(0, 4000)), '');
  }
  lines.push(...renderInvestigationSection(ep));
  const suppressed = plan.filter((p) => p.key === ep.key && p.suppressed);
  if (suppressed.length) {
    lines.push('## Held back', '', ...suppressed.map((p) => `- ${p.kind}: ${p.suppressed}`), '');
  }
  lines.push('## What you should do', '', scrubText(ep.recommendation || smell?.recommendationHint || 'Investigate.'), '');
  return lines.join('\n');
}

/**
 * PURE: the HEALTH section of the operator queue. First line = the health watch's own last-tick-completed age
 * (the operator's view of whether the watcher itself is alive). One row per non-pending episode.
 * @param {{ lastTick: {completedAt:number, durationMs:number, mode:string}|null, episodes: object }} state
 * @param {{ now:number, reportDir?:string, staleAfterMs?:number }} o
 * @returns {string[]}
 */
export function renderHealthSection(state, { now, reportDir = '', staleAfterMs = DEFAULT_HEALTH_CONFIG.healthStaleAfterMs } = {}) {
  const lt = state?.lastTick;
  const outbox = state?.loggedSmellOutbox;
  const plainOutbox = outbox !== null && typeof outbox === 'object'
    && (Object.getPrototypeOf(outbox) === Object.prototype || Object.getPrototypeOf(outbox) === null) ? outbox : {};
  const pending = Object.values(plainOutbox).filter(entry => entry !== null && typeof entry === 'object'
    && entry.status === 'pending' && typeof entry.episodeKey === 'string'
    && Number.isSafeInteger(entry.openedAt) && entry.openedAt >= 0);
  const eps = Object.values(state?.episodes ?? {}).filter((e) => e.status !== 'pending')
    .sort((a, b) => (a.severity === b.severity ? (a.openedAt ?? 0) - (b.openedAt ?? 0) : a.severity === 'high' ? -1 : 1));
  const head = !lt
    ? 'HEALTH — the health watch has never completed a tick (not running: see skills-src/conveyor/launchd/com.we.health-watch.plist.example)'
    : `HEALTH — last health tick completed ${fmtAge(now - lt.completedAt)} ago${now - lt.completedAt > staleAfterMs ? ' — STALE, the health watch itself is not ticking' : ''} (${lt.mode ?? 'shadow'} mode, ${eps.length} open episode(s))`;
  const rows = eps.map((e) => {
    const where = reportDir && e.id ? `  → ${reportDir}/${e.id}.md` : '';
    const tag = e.status === 'flapping' ? 'FLAPPING ' : '';
    const quiet = e.tracked ? ` [tracked: ${e.tracked.card ?? 'silenced'}]` : '';
    const eventPending = pending.some(entry => entry.episodeKey === e.key && entry.openedAt === e.openedAt) ? ' (event pending)' : '';
    return `  [${e.severity}] ${tag}${e.smell}  ${e.subject}  open ${fmtAge(now - (e.openedAt ?? now))}${quiet}${eventPending} — ${e.recommendation || e.summary}${where}`;
  });
  return [head, ...(rows.length ? rows : ['  (no open episodes)']), ...(pending.length
    ? [`logged-smell events pending: ${pending.length} (oldest ${fmtAge(Math.max(0, now - Math.min(...pending.map(entry => entry.openedAt))))})`] : [])];
}

const loggedSmellEventId = (key, openedAt) => createHash('sha256').update(`${key}|${openedAt}`).digest('hex').slice(0, 16);
const nonnegativeInteger = n => Number.isSafeInteger(n) && n >= 0;

/** Upgrade outstanding work before applying the event-ID-keyed schema. The old
 * payload omitted openedAt; only hash-verified episode evidence can recover it.
 * Missing history holds the transaction via the existing probe-error alarm.
 */
function migrateLegacyLoggedSmellOutbox(saved, state, now) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return saved;
  const migrated = { ...saved };
  for (const [key, entry] of Object.entries(saved)) {
    if (!entry || typeof entry !== 'object' || entry.status !== 'pending'
      || !key.startsWith('logged-smell-persisting::') || key === 'logged-smell-persisting::'
      || ['episodeKey', 'episodeId', 'openedAt', 'nextAttemptAt', 'degradedLoggedAt'].some(field => field in entry)
      || !/^[a-f0-9]{16}$/.test(entry.eventId) || !nonnegativeInteger(entry.attempts)
      || entry.payload?.kind !== 'smell-persisting' || entry.payload.detail?.eventId !== entry.eventId
      || entry.payload.detail?.subject !== key.slice('logged-smell-persisting::'.length)
      || typeof entry.payload.detail?.episode !== 'string' || !entry.payload.detail.episode.trim()) continue;
    const candidates = [state.episodes?.[key], ...(Array.isArray(state.history) ? state.history : [])];
    const episode = candidates.find(ep => ep?.key === key && ep.id === entry.payload.detail.episode
      && nonnegativeInteger(ep.openedAt) && loggedSmellEventId(key, ep.openedAt) === entry.eventId);
    if (!episode) throw new Error(`legacy logged-smell reservation ${entry.eventId}: restore episode history before publication`);
    if (Object.hasOwn(migrated, entry.eventId))
      throw new Error(`legacy logged-smell reservation ${entry.eventId}: reconcile duplicate reservations before publication`);
    delete migrated[key];
    migrated[entry.eventId] = { ...entry, episodeKey: key, episodeId: episode.id, openedAt: episode.openedAt,
      nextAttemptAt: now, degradedLoggedAt: 0 };
  }
  return migrated;
}

function validateLoggedSmellOutbox(saved, now, warnings) {
  const outbox = {};
  if (saved === undefined) return outbox;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    warnings.push('logged-smells: invalid outbox container'); return outbox;
  }
  for (const [key, entry] of Object.entries(saved)) {
    const subject = typeof entry?.episodeKey === 'string' && entry.episodeKey.startsWith('logged-smell-persisting::')
      ? entry.episodeKey.slice('logged-smell-persisting::'.length) : '';
    if (!entry || !/^[a-f0-9]{16}$/.test(key) || entry.eventId !== key || !subject
      || typeof entry.episodeId !== 'string' || !entry.episodeId.trim() || !nonnegativeInteger(entry.openedAt)
      || loggedSmellEventId(entry.episodeKey, entry.openedAt) !== key
      || !['pending', 'published'].includes(entry.status)
      || !['attempts', 'nextAttemptAt', 'degradedLoggedAt'].every(field => nonnegativeInteger(entry[field]))
      || entry.payload?.kind !== 'smell-persisting' || entry.payload.detail?.eventId !== key
      || entry.payload.detail?.episode !== entry.episodeId || entry.payload.detail?.subject !== subject) {
      warnings.push(`logged-smells: invalid outbox entry ${key}`); continue;
    }
    outbox[key] = { ...entry,
      nextAttemptAt: entry.nextAttemptAt > now + 3_600_000 ? now : entry.nextAttemptAt,
      degradedLoggedAt: entry.degradedLoggedAt > now ? 0 : entry.degradedLoggedAt };
  }
  return outbox;
}

// ── The whole tick, pure ─────────────────────────────────────────────────────────────────────────────────────

/**
 * PURE: one full health tick over already-read probes.
 * @param {object} prevState
 * @param {{ daemonLogs?: Array<object>, [probe:string]: any }} probes  raw probe readings from the shell
 * @param {Array<object>} smells  the registry
 * @param {number} now
 * @param {{ config?: object, activeCards?: Set<string>, probeErrors?: Record<string,string>, carryProbeErrors?: Iterable<string> }} [opts]
 *   `carryProbeErrors`: probe names that took NO sample this tick (a gh-cadence job still queued or running), so
 *   their existing error streak is held as it is — neither cleared (a streak is cleared by a success, not by an
 *   absent read) nor grown (nothing failed again). A name that also appears in `probeErrors` was sampled and grows.
 */
export function runHealthTick(prevState, probes, smells, now, { config = {}, activeCards, probeErrors = {}, carryProbeErrors = [] } = {}) {
  const cfg = { ...DEFAULT_HEALTH_CONFIG, ...config };
  const state = { ...emptyHealthState(), ...(prevState || {}) };
  const daemons = { ...(state.daemons || {}) };
  for (const s of probes.daemonLogs || []) daemons[s.name] = foldDaemonMemory(daemons[s.name], s, now);
  // builder-starved — the build-dispatch daemon's own JSON tick records, folded across samples.
  const builder = probes.builderLog ? (foldBuilderTicks(state.builder, probes.builderLog.text) ?? state.builder ?? null) : (state.builder ?? null);
  const warnings = [];
  let loggedSmells;
  // Fold validation/recovery and outbox validation form one transaction. On failure
  // no logged-smell state or episode advances, but other evaluators still run.
  let outbox;
  let loggedSmellPublication = true;
  try {
    loggedSmells = probes.loggedSmells ? foldLoggedSmells(state.loggedSmells, probes.loggedSmells.sources, now,
      { ...cfg, episodes: state.episodes, sourceHistory: state.loggedSmellSources }) : undefined;
    outbox = validateLoggedSmellOutbox(migrateLegacyLoggedSmellOutbox(state.loggedSmellOutbox, state, now), now, warnings);
    if (loggedSmells) warnings.push(...loggedSmells.warnings);
  } catch (error) {
    loggedSmellPublication = false;
    probeErrors = { ...probeErrors, loggedSmells: `loggedSmells: ${error?.message || error}` };
    probes = { ...probes }; delete probes.loggedSmells;
    loggedSmells = undefined; outbox = undefined;
  }
  // Probe-error streaks (smell 15's input).
  const errs = { ...(state.probeErrors || {}) };
  // An IO probe's streak resets when that probe succeeds; a smell's own `smell:<id>` streak resets only when that
  // smell evaluates cleanly (below) — never here, or a smell that throws every tick would never reach 3.
  const carried = new Set(carryProbeErrors);
  for (const name of Object.keys(errs)) if (!name.startsWith('smell:') && !(name in probeErrors) && !carried.has(name)) delete errs[name];
  for (const [name, msg] of Object.entries(probeErrors)) errs[name] = { count: (errs[name]?.count ?? 0) + 1, last: String(msg).slice(0, 200) };

  // When each heavy-admission slot holder was FIRST seen (the status read carries no acquire time): kept in state,
  // dropped as soon as that (slot, owner, pid) no longer holds.
  let heavyHeldSince = state.heavyHeldSince || {};
  if (probes.heavyQueue) {
    const next = {};
    for (const h of probes.heavyQueue.held || []) {
      const k = `${h.slot}|${h.owner}|${h.pid}`;
      next[k] = heavyHeldSince[k] ?? now;
    }
    heavyHeldSince = next;
  }
  // operator-hold-aged — the review daemon's structured hold snapshots, folded across samples. No probe this tick
  // leaves the memory as it is (the smell is then skipped, not evaluated as empty).
  const operatorHolds = probes.operatorHolds ? foldOperatorHolds(state.operatorHolds, probes.operatorHolds, now, { episodes: state.episodes }) : (state.operatorHolds ?? undefined);
  // zero-success-alarm — loop tick records folded across samples (new records in, an hour kept in state).
  // No probe this tick (collection failed): keep the memory, but do not evaluate, so nothing closes by aging.
  const loopTickRecords = probes.loopTicks?.records
    ? mergeLoopTicks(state.loopTicks, probes.loopTicks?.records, { now, windowMs: zeroSuccessWindowMinutes(process.env) * 60_000 })
    : undefined;
  if (loopTickRecords) probes = { ...probes, loopTicks: { records: loopTickRecords } };
  const ctx = {
    loggedSmells,
    // Read-only view for smells that must close episodes of subjects they can no longer enumerate.
    episodes: state.episodes ?? {},
    now, config: cfg, daemons, builder, probeErrors: errs, lastTick: state.lastTick, heavyHeldSince,
    operatorHolds: operatorHolds ? operatorHoldView(operatorHolds, state.episodes) : null,
  };
  const evaluations = smells.map((smell) => {
    const needs = smell.probes ?? [];
    const missing = needs.filter((p) => probes[p] === undefined);
    // Opt-in evaluators can surface uncertainty on existing episodes when their evidence is unavailable.
    if (missing.length && !smell.evaluateMissingProbes) return { smell, results: null, skipped: missing };
    try {
      const results = smell.evaluate(probes, ctx);
      // Missing-probe evaluations annotate uncertainty; only a complete successful sample
      // confirms recovery from an evaluator failure. Preserve the streak until then.
      if (!missing.length) delete errs[`smell:${smell.id}`];
      return { smell, results };
    } catch (e) {
      errs[`smell:${smell.id}`] = { count: (errs[`smell:${smell.id}`]?.count ?? 0) + 1, last: String(e?.message || e).slice(0, 200) };
      return { smell, results: null, error: String(e?.message || e) };
    }
  });
  const stepped = stepEpisodes({ ...state, ...(loopTickRecords ? { loopTicks: loopTickRecords } : {}), ...(loggedSmells ? { loggedSmells: loggedSmells.subjects, loggedSmellSources: loggedSmells.sources } : {}), daemons, builder, probeErrors: errs, heavyHeldSince, ...(operatorHolds ? { operatorHolds } : {}) }, evaluations, now, { config: cfg, activeCards });
  if (outbox) {
    if (loggedSmells) for (const [key, ep] of Object.entries(stepped.state.episodes)) {
      if (ep.smell !== 'logged-smell-persisting' || ep.status !== 'open') continue;
      const eventId = loggedSmellEventId(key, ep.openedAt);
      if (outbox[eventId]) continue;
      const mem = stepped.state.loggedSmells[ep.subject];
      if (!mem) continue;
      const ref = /(?:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))?#(\d+)$/.exec(ep.subject);
      outbox[eventId] = { eventId, episodeKey: key, episodeId: ep.id, openedAt: ep.openedAt,
        status: 'pending', attempts: 0, nextAttemptAt: now, degradedLoggedAt: 0, payload: {
          kind: 'smell-persisting', repo: ref?.[1] ?? 'unknown', ...(ref ? { pr: Number(ref[2]) } : {}), daemon: 'health-watch',
          detail: { eventId, smell: ep.subject.slice(mem.source.length + 1, ep.subject.lastIndexOf(':')), source: mem.source,
            subject: ep.subject, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings,
            ageMin: (mem.lastAt - mem.firstAt) / MINUTE, owner: mem.source, episode: ep.id, line: mem.lastLine },
        } };
    }
    for (const [id, entry] of Object.entries(outbox)) {
      const ep = stepped.state.episodes[entry.episodeKey];
      if (entry.status === 'published' && (!ep || !['open', 'flapping'].includes(ep.status) || ep.openedAt !== entry.openedAt)) delete outbox[id];
    }
    const pending = Object.values(outbox).filter(entry => entry.status === 'pending').length;
    if (pending > 200) warnings.push(`logged-smells: outbox-backlog ${pending}`);
    if (loggedSmells || state.loggedSmellOutbox) stepped.state.loggedSmellOutbox = outbox;
  }
  const smellsById = Object.fromEntries(smells.map((s) => [s.id, s]));
  const plan = planActions(stepped.transitions, smellsById, { mode: cfg.mode, investigateDispatch: cfg.investigateDispatch, fileDispatch: cfg.fileDispatch });
  return { state: stepped.state, transitions: stepped.transitions, plan, evaluations, warnings, loggedSmellPublication };
}
