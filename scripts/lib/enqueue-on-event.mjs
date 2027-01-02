#!/usr/bin/env node
/**
 * @file scripts/lib/enqueue-on-event.mjs
 * @description Card 257 "Enqueue as soon as checks finish" (coroner 2026-10-12; operator GO 2026-10-13).
 *
 * WHY. A PR that turned ready waited for the drain daemon's next FULL pass before it reached GitHub's merge queue.
 *   A full pass lists and classifies every queued PR first (1–7 min on 2026-10-13), and a failed pass (one PR's
 *   enqueue refused → exit 2) backs off 4–15 min with nudges ignored. Measured check-finish → enqueued on
 *   2026-10-13: median ~2 min, worst 25 min (#5175), 8 min (#5181).
 *
 * WHAT. When the drain's PR-events feed (`./pr-event-feed.mjs`, role `drain`) marks a PR with an event that can make
 *   it enqueue-eligible (a check suite finished green, or `review:accepted` / `ready-to-merge` was added), this runs
 *   the drain's EXISTING single-PR fast drain for that PR — `merge-ai-prs.mjs --only=<n> --label=ready-to-merge` —
 *   after a short debounce. That is the same per-PR path `/pr` and `/finish` use: every drain gate (AI authorship,
 *   required checks, review labels, blockedBy, couples, red-main holds, the enqueue clearance) runs in the drain.
 *   A staged green event skips debounce and catch-up listing; --from-green-event asks the drain to consume its
 *   head-bound preparation. Missing/expired/changed preparation runs the ordinary full fast drain.
 *   Nothing here decides eligibility or enqueues; an event is only a wake for ONE PR (statute
 *   `#event-driven-land-is-wake-only`). A PR that is not ready is skipped by the drain exactly as a pass would.
 *
 * WHO CALLS IT. The resident drain daemon (plateau-app `tools/drain-daemon/daemon.mjs`) imports this from its WE
 *   clone, feeds it each feed poll (`notePoll`), and calls `tick()` ONLY while it sleeps between passes (never during
 *   a clone refresh or a pass: both use the same clone). Before its next pass it awaits `idle()`. So a fast drain and
 *   a full pass never run at the same time in one clone.
 *   With a separate code clone, pending daemon refreshes pause new starts; in-flight drains finish normally.
 *
 * SETTING `mergeQueue.enqueueOnEvent` — `{ enabled: boolean, debounceSeconds: number, debounceMaxWaitMs: number, timeoutSeconds: number,
 *   catchUp: { enabled: boolean, intervalMinutes: number, pendingExpiryMinutes: number, concurrency: number, cleanFirst: boolean, snapshotFirst: boolean, busyIntervalSeconds: number, maxQueued: number, missSmellAfter: number, blockedBackoffRounds: number, timeoutBackoffRounds: number, missBackoff: { enabled: boolean, ttlMinutes: number }, order: string } }`, resolved through the shared
 *   policy cascade (`./policy-cascade.mjs`): standard default `{enabled:false, debounceSeconds:15, debounceMaxWaitMs:60000, timeoutSeconds:600, catchUp:{enabled:false, intervalMinutes:10, concurrency:3, cleanFirst:true, snapshotFirst:true, busyIntervalSeconds:60, maxQueued:12, missSmellAfter:3, blockedBackoffRounds:6, timeoutBackoffRounds:3, missBackoff:{enabled:true, ttlMinutes:30}, order:"priority-then-first-accept"}}` → platform
 *   preference `mergeQueue.enqueueOnEvent` → tool block `mergeQueue.enqueueOnEvent` in `we:scripts/settings/*.json`
 *   (this repo: `merge-queue.json`) → env `WE_ENQUEUE_ON_EVENT=on|off` (enabled only). Re-read on every tick; the
 *   source of each leaf is logged once per distinct value (`enqueue-on-event: setting …`).
 *   debounceSeconds: wait this long after the PR's LAST eligible event before running (check suites finish in a
 *   burst, and GitHub's mergeable state lags the last check by a few seconds).
 *   debounceMaxWaitMs: integer 1000–600000 (standard 60000); also due this long after the FIRST eligible
 *   event of the burst, regardless of newer events.
 *   timeoutSeconds: integer 60–3600 (standard 600); SIGTERM a fast drain after this duration and report timeout.
 *
 *   missSmellAfter: positive integer (standard 3); every threshold of consecutive admission misses logs
 *   SMELL enqueue-not-entering. Enqueue claims are re-read from GitHub; misses retry next catch-up.
 *
 *   blockedBackoffRounds: nonnegative integer (standard 6; 0 disables); skip the next N catch-up listings
 *   after a BLOCKED branch-protection / merge-gate hold, unless the head or check states change. Events bypass it.
 *   timeoutBackoffRounds: nonnegative integer (standard 3; 0 disables); skip the next N catch-up listings
 *   after a fast-drain timeout, unless the head or check states change. Events bypass it.
 *
 *   concurrency: positive integer (standard 3; 1 retains serial drains). Only children overlap; each start
 *   rechecks live room and reserves space for active siblings. The child rechecks batching under its land lock;
 *   a batching deferral stops new starts without cancelling siblings. Numbering/branch locks remain in the drain.
 *   busyIntervalSeconds: 1–600 (standard 60); after completion, use this delay while room and runnable,
 *   unqueued, non-backed-off PRs remain; otherwise use intervalMinutes.
 *
 *   catchUp: when both enabled flags are true, list ready PRs on start and every intervalMinutes (1–240),
 *   priority class, build.priority list, then first acceptance (ready-time fallback); capped by maxQueued minus queued PRs; use the same fast-drain path. WHY: an
 *   event only wakes a PR that changes AFTER the feed started; a PR that was already ready never gets one and waits
 *   on full passes that end before reaching it ("ready-not-reached", live #5025 2026-10-13). Log lines start
 *   `enqueue-on-event: catch-up`. `tick()` runs it when due; `catchUp()` runs ONLY it, for a daemon whose passes
 *   run back to back (no post-pass sleep window) to call right before each pass.
 *
 *   catchUp.cleanFirst (boolean, default true) stably puts CLEAN/HAS_HOOKS first within priority class and hold/miss groups;
 *   every other state remains a candidate. False retains the previous priority order.
 *   catchUp.snapshotFirst (boolean, default true) allows one catch-up child until the fast-drain reader accepts its round snapshot,
 *   then uses catchUp.concurrency. Missing/invalid/unreadable evidence keeps starts serial; a failed/timed-out
 *   child releases the next attempt. The shared base snapshot is checked against live main SHAs
 *   and expires after 60 s; every child revalidates lean PR membership. Unknown evidence defers to the next pass. False retains concurrent first listings. Both settings resolve and log per-leaf sources.
 *
 *   catchUp.missBackoff {enabled:true, ttlMinutes:30} skips repeated hold-eligible not-enqueued summaries at the same
 *   head and sorted-label SHA-256 digest until either changes or TTL (integer 1–1440 minutes) expires.
 *   Only classified enqueue outcomes authorize holds. Queue contention, independent retry timers,
 *   unreadable evidence and unclassified revalidation aborts retry on the next catch-up.
 *   Events bypass the hold; enabled:false restores retries on every catch-up.
 *   Complete same-head failure evidence uses blockedBackoffRounds AND this TTL, keyed on
 *   head+checks and labels. Recent misses sort after never-missed candidates without losing eligibility.
 *
 * SCOPE. Only PRs of the local repo (the clone's origin): that is the repo whose ready PRs the drain enqueues on
 *   GitHub's merge queue. A mark with no PR number (`repo#?`) or a full-sweep mark (`*`) is left to the full pass.
 */
import { writeFastDrainRoundDefaultBranch } from './fast-drain-scope.mjs';
import { classifyChildFailure } from './child-failure-class.mjs';
import { PASS_STEP_ORDER } from './pass-timings.mjs';
export { classifyChildFailure } from './child-failure-class.mjs';
import { createPrestageCache, resolvePrestageSettings } from './drain-prestage.mjs';
import { rmSync } from 'node:fs';
import { readFastDrainRoundSnapshot } from './fast-drain-scope.mjs';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cascadePolicy, platformPreference } from './policy-cascade.mjs';
import { readDeclaredSettings } from './settings-files.mjs';
import { readBuildPrioritySettings, readBuildQueuePrioritySettings } from './build-queue.mjs';
import { rankByDeliveryPriority, PRIORITY_CLASSES } from './delivery-priority.mjs';
import { readMainRedPriority } from './main-red-priority.mjs';
import { extractManifestFromBody, repoKeyFromSlug } from '../readiness/lane-manifest.mjs';
import { parseVerdictComment } from './review-log-claims.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { execFileSyncThrottled } from './gh-throttle.mjs';
import { readOverlays, readOverlayState } from './daemon-overlays.mjs';
import { readRebuildState } from './daemon-rebuild/state.mjs';
import { MQ_SAME_HEAD_HOLD_CODES, mqSameHeadHoldCode } from './drain-queue-safety.mjs';

export const ENQUEUE_ON_EVENT_POLICY = 'mergeQueue.enqueueOnEvent';
export const ENQUEUE_ON_EVENT_ENV = 'WE_ENQUEUE_ON_EVENT';
/** Enqueue and merge decision modules: a pending change touching these pauses catch-up (path prefixes). */
const REFRESH_PAUSE_PATHS = Object.freeze(['scripts/lib/drain-queue-safety', 'scripts/merge-ai-prs', 'scripts/lib/enqueue-on-event']);
export const ENQUEUE_ON_EVENT_DEFAULTS = Object.freeze({ enabled: false, debounceSeconds: 15, debounceMaxWaitMs: 60_000, timeoutSeconds: 600, catchUp: Object.freeze({ enabled: false, intervalMinutes: 10, pendingExpiryMinutes: 15, concurrency: 3, cleanFirst: true, snapshotFirst: true, busyIntervalSeconds: 60, maxQueued: 12, missSmellAfter: 3, blockedBackoffRounds: 6, timeoutBackoffRounds: 3, missBackoff: Object.freeze({ enabled: true, ttlMinutes: 30 }), refreshPause: Object.freeze({ paths: Object.freeze(REFRESH_PAUSE_PATHS), maxPauseMinutes: 10 }), order: 'priority-then-first-accept' }) });
/** Compatibility constant for the standard fast-drain timeout; the setting controls child runs. */
export const FAST_DRAIN_TIMEOUT_MS = 10 * 60_000;
// Fixed maximum: decline dedupe must never suppress a PR indefinitely.
export const CATCH_UP_DECLINE_TTL_MS = 60 * 60_000;
// Declines safe to dedupe: bound to a head/labels/checks snapshot. Everything else retries every catch-up.
// Only red-team-pending survives main CI churn; mq-same-head-failed recovery is main-dependent,
// so it, sent-back and bornas-collision require the same mainCiRunId.
export const CATCH_UP_DECLINE_DEDUPE_KINDS = Object.freeze(new Set(['mq-same-head-failed', 'red-team-pending', 'sent-back', 'bornas-collision']));
const READY_LABEL = 'ready-to-merge';
const ELIGIBLE_LABELS = Object.freeze(['review:accepted', READY_LABEL]);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Bound refresh priority so stale or stuck overlay registrations cannot starve catch-up. */
export function overlayRefreshPending({ overlays, rebuildState, now, maxAgeMs = 3600000 }) {
  const clear = { pending: false, reason: null };
  if (!isObj(rebuildState)) return clear;
  if (rebuildState.building) {
    const startedAt = Date.parse(rebuildState.building.startedAt);
    // A build record with no readable start, or older than the bound, is stale (dead builder): never starve catch-up on it.
    return Number.isFinite(startedAt) && now - startedAt <= maxAgeMs ? { pending: true, reason: 'building' } : clear;
  }
  if (['rejected', 'held', 'quarantine', 'unverified'].some((key) => rebuildState[key])) return clear;
  const adoptedAt = Date.parse(rebuildState.adopted?.at);
  if (Array.isArray(overlays) && overlays.some((overlay) => {
    const addedAt = Date.parse(overlay?.addedAt);
    return Number.isFinite(addedAt) && addedAt <= now && now - addedAt <= maxAgeMs
      && (!Number.isFinite(adoptedAt) || addedAt > adoptedAt);
  })) return { pending: true, reason: 'unadopted-overlay' };
  return clear;
}

const validInterval = (v) => Number.isFinite(v) && v >= 1 && v <= 240;
const CATCH_UP_VALID = {
  enabled: (v) => typeof v === 'boolean',
  intervalMinutes: validInterval,
  pendingExpiryMinutes: (v) => Number.isFinite(v) && v > 0,
  concurrency: (v) => Number.isInteger(v) && v >= 1,
  cleanFirst: (v) => typeof v === 'boolean',
  snapshotFirst: (v) => typeof v === 'boolean',
  busyIntervalSeconds: (v) => Number.isFinite(v) && v >= 1 && v <= 600,
  maxQueued: (v) => Number.isInteger(v) && v >= 1,
  missSmellAfter: (v) => Number.isInteger(v) && v >= 1,
  blockedBackoffRounds: (v) => Number.isInteger(v) && v >= 0,
  timeoutBackoffRounds: (v) => Number.isInteger(v) && v >= 0,
  'missBackoff.enabled': (v) => typeof v === 'boolean',
  'missBackoff.ttlMinutes': (v) => Number.isInteger(v) && v >= 1 && v <= 1440,
  order: (v) => ['priority-then-first-accept', 'oldest-ready'].includes(v),
};
const VALID = {
  catchUp: (v) => Object.values(CATCH_UP_VALID).some((valid) => valid(v)),
  enabled: (v) => typeof v === 'boolean',
  debounceSeconds: (v) => Number.isFinite(v) && v >= 0 && v <= 600,
  debounceMaxWaitMs: (v) => Number.isInteger(v) && v >= 1000 && v <= 600_000,
  timeoutSeconds: (v) => Number.isInteger(v) && v >= 60 && v <= 3600,
};

// Bounded: an invalid value can be arbitrarily large and lands in the one-line setting log.
const showValue = (v) => { let s; try { s = JSON.stringify(v) ?? String(v); } catch { s = String(v); } return s.length > 80 ? `${s.slice(0, 77)}...` : s; };

/**
 * Keep only the declared leaves of one settings layer whose value is valid AS A WHOLE, and name the rest in `invalid`.
 * The cascade flattens a nested object into leaves and checks each against its TOP-LEVEL key's validator, so
 * `{ paths: { prefixes: [...] } }` passed as `paths` and `{ maxPauseMinutes: { minutes: 3 } }` as `3`: a malformed shape
 * reached the resolved value (and `.paths.join` threw, switching enqueue off). Cleaning the layer first makes an
 * invalid shape fall to the lower layer like any other invalid leaf. `at` is the dotted prefix, `''` for the block root.
 * @returns {Record<string,unknown>|undefined} undefined when the layer is not an object
 */
function validLeaves(layer, validators, { name, at, invalid }) {
  if (layer === undefined) return undefined;
  const label = (rest) => `${name ? `${name}.` : ''}${rest}`;
  const note = (s) => { if (!invalid.includes(s)) invalid.push(s); }; // the bare catchUp label is shared by tool and platform
  if (!isObj(layer)) { if (at) note(`${label(at)}=${showValue(layer)}`); return undefined; }
  const out = {};
  for (const [key, valid] of Object.entries(validators)) {
    if (layer[key] === undefined) continue;
    if (valid(layer[key])) out[key] = layer[key];
    else note(`${label(`${at ? `${at}.` : ''}${key}`)}=${showValue(layer[key])}`);
  }
  return out;
}

/** Whole-value clean of one tool/platform layer: scalar leaves, `catchUp` scalar leaves (nested policies are cleaned apart). */
function cleanLayer(layer, name, invalid) {
  if (!isObj(layer)) return undefined;
  const scalar = (obj, validators, at) => validLeaves(obj, validators, { name, at, invalid });
  const out = scalar(layer, Object.fromEntries(['enabled', 'debounceSeconds', 'debounceMaxWaitMs', 'timeoutSeconds'].map((k) => [k, VALID[k]])), '');
  // catchUp leaves keep their established bare `catchUp.<leaf>=` invalid label (pinned by the per-leaf fallback tests).
  const catchUp = validLeaves(layer.catchUp, Object.fromEntries(Object.entries(CATCH_UP_VALID).filter(([k]) => !k.includes('.'))), { name: '', at: 'catchUp', invalid });
  if (catchUp) out.catchUp = catchUp;
  return out;
}

/**
 * Resolve the setting. Never throws. `tool` defaults to the declared settings' `mergeQueue.enqueueOnEvent` block.
 * @returns {{enabled:boolean, debounceSeconds:number, debounceMaxWaitMs:number, timeoutSeconds:number, catchUp:{enabled:boolean, intervalMinutes:number, pendingExpiryMinutes:number, concurrency:number, cleanFirst:boolean, snapshotFirst:boolean, busyIntervalSeconds:number, maxQueued:number, missSmellAfter:number, blockedBackoffRounds:number, timeoutBackoffRounds:number, missBackoff:{enabled:boolean, ttlMinutes:number}, order:string}, sources:Record<string,string>, invalid:string[], line:string}}
 */
export function resolveEnqueueOnEventSetting({ env = process.env, tool, platform } = {}) {
  let block = tool;
  if (block === undefined) {
    try { block = readDeclaredSettings().settings?.mergeQueue?.enqueueOnEvent; } catch { block = undefined; }
  }
  const raw = String(env?.[ENQUEUE_ON_EVENT_ENV] ?? '').trim().toLowerCase();
  const envEnabled = raw === 'on' || raw === '1' || raw === 'true' ? true : raw === 'off' || raw === '0' || raw === 'false' ? false : undefined;
  const layerInvalid = [];
  // The platform layer is cleaned whether it was passed in or (the production path) read from the preferences file by the
  // cascade: handing the cascade an explicit layer stops it re-reading the file uncleaned. A non-object layer is an empty one.
  const platformLayer = (policy, passed, clean) => {
    let raw = passed;
    if (raw === undefined) { try { raw = platformPreference(policy, { env }); } catch { raw = undefined; } }
    return raw === undefined ? undefined : (clean(raw) ?? {});
  };
  const c = cascadePolicy(ENQUEUE_ON_EVENT_POLICY, cleanLayer(block, 'tool', layerInvalid), {
    env, standard: { ...ENQUEUE_ON_EVENT_DEFAULTS }, envValues: { enabled: envEnabled }, valid: VALID,
    platform: platformLayer(ENQUEUE_ON_EVENT_POLICY, platform, (raw) => {
      if (!isObj(raw)) layerInvalid.push(`platform=${showValue(raw)}`);
      return cleanLayer(raw, 'platform', layerInvalid);
    }), log: () => {},
  });
  const v = isObj(c.value) ? c.value : {};
  const out = {
    enabled: v.enabled === true,
    debounceSeconds: VALID.debounceSeconds(v.debounceSeconds) ? v.debounceSeconds : ENQUEUE_ON_EVENT_DEFAULTS.debounceSeconds,
    debounceMaxWaitMs: VALID.debounceMaxWaitMs(v.debounceMaxWaitMs) ? v.debounceMaxWaitMs : ENQUEUE_ON_EVENT_DEFAULTS.debounceMaxWaitMs,
    timeoutSeconds: VALID.timeoutSeconds(v.timeoutSeconds) ? v.timeoutSeconds : ENQUEUE_ON_EVENT_DEFAULTS.timeoutSeconds,
    catchUp: {},
    sources: { ...(c.sources || {}) },
    invalid: [...(c.invalid || []), ...layerInvalid, ...(raw && envEnabled === undefined ? [`env ${ENQUEUE_ON_EVENT_ENV}=${JSON.stringify(raw)}`] : [])],
  };
  for (const leaf of Object.keys(CATCH_UP_VALID)) {
    if (leaf.startsWith('missBackoff.')) continue; // resolved as a nested policy below
    const path = `catchUp.${leaf}`;
    const value = v.catchUp?.[leaf];
    const valid = CATCH_UP_VALID[leaf](value);
    out.catchUp[leaf] = valid ? value : ENQUEUE_ON_EVENT_DEFAULTS.catchUp[leaf];
    if (!valid) {
      if (value !== undefined) out.invalid.push(`${path}=${JSON.stringify(value)}`);
      out.sources[path] = 'standard';
    } else out.sources[path] ||= 'standard';
  }
  // Resolve the new nested policy with leaf-specific validation: an invalid tool TTL must
  // retain a valid platform TTL, rather than the catchUp union accepting it as another leaf.
  const missValid = { enabled: CATCH_UP_VALID['missBackoff.enabled'], ttlMinutes: CATCH_UP_VALID['missBackoff.ttlMinutes'] };
  const miss = cascadePolicy(`${ENQUEUE_ON_EVENT_POLICY}.catchUp.missBackoff`, validLeaves(block?.catchUp?.missBackoff, missValid, { name: 'tool', at: 'catchUp.missBackoff', invalid: out.invalid }), {
    env, standard: ENQUEUE_ON_EVENT_DEFAULTS.catchUp.missBackoff, valid: missValid,
    platform: platformLayer(`${ENQUEUE_ON_EVENT_POLICY}.catchUp.missBackoff`, platform?.catchUp?.missBackoff, (raw) => validLeaves(raw, missValid, { name: 'platform', at: 'catchUp.missBackoff', invalid: out.invalid })), log: () => {},
  });
  out.catchUp.missBackoff = miss.value;
  for (const [key, source] of Object.entries(miss.sources)) out.sources[`catchUp.missBackoff.${key}`] = source;
  const pauseValid = {
    paths: (x) => Array.isArray(x) && x.length > 0 && x.every((p) => typeof p === 'string' && p === p.trim() && p !== '' && !/[\u0000-\u001f\u007f]/.test(p) && p.split('/').every((seg, i, all) => seg !== '.' && seg !== '..' && (seg !== '' || i === all.length - 1)) && !p.startsWith('/')),
    maxPauseMinutes: (x) => Number.isFinite(x) && x > 0 && x <= 1440,
  };
  const pause = cascadePolicy(`${ENQUEUE_ON_EVENT_POLICY}.catchUp.refreshPause`, validLeaves(block?.catchUp?.refreshPause, pauseValid, { name: 'tool', at: 'catchUp.refreshPause', invalid: out.invalid }), {
    env, standard: { paths: [...REFRESH_PAUSE_PATHS], maxPauseMinutes: ENQUEUE_ON_EVENT_DEFAULTS.catchUp.refreshPause.maxPauseMinutes }, valid: pauseValid,
    platform: platformLayer(`${ENQUEUE_ON_EVENT_POLICY}.catchUp.refreshPause`, platform?.catchUp?.refreshPause, (raw) => validLeaves(raw, pauseValid, { name: 'platform', at: 'catchUp.refreshPause', invalid: out.invalid })), log: () => {},
  });
  out.catchUp.refreshPause = pause.value;
  for (const [key, source] of Object.entries(pause.sources)) out.sources[`catchUp.refreshPause.${key}`] = source;
  const src = (k) => out.sources[k] || 'standard';
  out.line = `enqueue-on-event: setting ${ENQUEUE_ON_EVENT_POLICY} enabled=${out.enabled} (${src('enabled')}), debounceSeconds=${out.debounceSeconds} (${src('debounceSeconds')}), debounceMaxWaitMs=${out.debounceMaxWaitMs} (${src('debounceMaxWaitMs')}), timeoutSeconds=${out.timeoutSeconds} (${src('timeoutSeconds')}), catchUp.enabled=${out.catchUp.enabled} (${src('catchUp.enabled')}), catchUp.intervalMinutes=${out.catchUp.intervalMinutes} (${src('catchUp.intervalMinutes')}), catchUp.pendingExpiryMinutes=${out.catchUp.pendingExpiryMinutes} (${src('catchUp.pendingExpiryMinutes')}), catchUp.concurrency=${out.catchUp.concurrency} (${src('catchUp.concurrency')}), catchUp.cleanFirst=${out.catchUp.cleanFirst} (${src('catchUp.cleanFirst')}), catchUp.snapshotFirst=${out.catchUp.snapshotFirst} (${src('catchUp.snapshotFirst')}), catchUp.busyIntervalSeconds=${out.catchUp.busyIntervalSeconds} (${src('catchUp.busyIntervalSeconds')}), catchUp.maxQueued=${out.catchUp.maxQueued} (${src('catchUp.maxQueued')}), catchUp.missSmellAfter=${out.catchUp.missSmellAfter} (${src('catchUp.missSmellAfter')}), catchUp.blockedBackoffRounds=${out.catchUp.blockedBackoffRounds} (${src('catchUp.blockedBackoffRounds')}), catchUp.timeoutBackoffRounds=${out.catchUp.timeoutBackoffRounds} (${src('catchUp.timeoutBackoffRounds')}), catchUp.missBackoff.enabled=${out.catchUp.missBackoff.enabled} (${src('catchUp.missBackoff.enabled')}), catchUp.missBackoff.ttlMinutes=${out.catchUp.missBackoff.ttlMinutes} (${src('catchUp.missBackoff.ttlMinutes')}), catchUp.refreshPause.paths=${out.catchUp.refreshPause.paths.join(',')} (${src('catchUp.refreshPause.paths')}), catchUp.refreshPause.maxPauseMinutes=${out.catchUp.refreshPause.maxPauseMinutes} (${src('catchUp.refreshPause.maxPauseMinutes')}), catchUp.order=${out.catchUp.order} (${src('catchUp.order')})${out.invalid.length ? ` · ignored invalid: ${out.invalid.join('; ')}` : ''}`;
  return out;
}

/**
 * Parse a feed mark's cause (pr-event-feed `describeEvent`: `type.action(label)=conclusion@seq[ via head commit]`). PURE.
 * @returns {{type:string, action:string, label:(string|null), conclusion:(string|null)}|null}
 */
export function parseMarkCause(cause) {
  const m = /^([a-z_]+)\.([a-z_]*)(?:\(([^)]*)\))?(?:=([a-z_]+))?@\d+/i.exec(String(cause ?? ''));
  if (!m) return null;
  return { type: m[1], action: m[2], label: m[3] ?? null, conclusion: m[4] ?? null };
}

/** Can this event make a PR enqueue-eligible? PURE. A green check suite / check run, or an eligibility label added. */
export function isEligibleCause(cause) {
  const c = parseMarkCause(cause);
  if (!c) return false;
  if ((c.type === 'check_suite' || c.type === 'check_run') && c.action === 'completed') return c.conclusion === 'success';
  if (c.type === 'pull_request' && c.action === 'labeled') return ELIGIBLE_LABELS.includes(c.label);
  return false;
}

/** `owner/name#123` → `{repo, num}`; null for `owner/name#?` and `*`. PURE. */
export function parseMarkKey(key) {
  const m = /^([^#\s]+\/[^#\s]+)#(\d+)$/.exec(String(key ?? ''));
  return m ? { repo: m[1].toLowerCase(), num: Number(m[2]) } : null;
}

/**
 * Fold one feed poll's marks into the pending map (key → {repo, num, firstAt, lastAt, causes}). PURE: returns a new map.
 * Only eligible causes on a numbered PR of `localSlug` count.
 */
export function notePending(pending, marked, { localSlug, now }) {
  const next = new Map(pending);
  const local = String(localSlug ?? '').toLowerCase();
  for (const m of Array.isArray(marked) ? marked : []) {
    if (!isEligibleCause(m?.cause)) continue;
    const k = parseMarkKey(m?.key);
    if (!k || !local || k.repo !== local) continue;
    const key = `${k.repo}#${k.num}`;
    const prev = next.get(key);
    // Catch-up firstAt preserves planner order; its first eligible event starts a separate burst clock.
    // Retain that clock on later events, including after catch-up is disabled.
    const burstAt = prev?.burstAt ?? (prev?.catchUp ? now : undefined);
    next.set(key, { ...k, ...(prev?.catchUp ? { catchUp: true } : {}), ...(burstAt !== undefined ? { burstAt } : {}), firstAt: prev?.firstAt ?? now, lastAt: now, causes: [...new Set([...(prev?.causes || []), String(m.cause).replace(/@\d+.*$/, '')])].slice(-3) });
  }
  return next;
}

/** The pending PRs whose last-event debounce or first-event max-wait has elapsed, oldest first. PURE. */
export function duePending(pending, { now, debounceSeconds, debounceMaxWaitMs = ENQUEUE_ON_EVENT_DEFAULTS.debounceMaxWaitMs }) {
  return [...pending.values()].filter((p) => now - p.lastAt >= debounceSeconds * 1000 || now - (p.burstAt ?? p.firstAt) >= debounceMaxWaitMs).sort((a, b) => a.firstAt - b.firstAt);
}

/** The fast-drain argv (node script + args). The drain's own single-PR path; `--this-repo` keeps the listing local. PURE. */
export function fastDrainArgs({ scriptRoot, num, listingSnapshot }) {
  return [join(scriptRoot, 'scripts', 'merge-ai-prs.mjs'), `--only=${num}`, `--label=${READY_LABEL}`, '--this-repo', '--json', ...(listingSnapshot ? ['--from-catch-up', `--listing-snapshot=${listingSnapshot}`] : [])];
}

/** Explicit classification of recordEnqueue kinds, including delegated producers. PURE.
 * The source-contract lint in enqueue-on-event.test.mjs requires each new kind to be classified.
 * Infrastructure, queue/base state and existing retry timers must not acquire a second, longer hold.
 */
export const MISS_BACKOFF_HOLD_ELIGIBILITY = Object.freeze({
  'batching-deferred': false,
  'merge-lock-held': false,
  prestage: false,
  'branch-preparation': false,
  'card-group-hold': false,
  'card-grouped': false,
  // The label of an owed review could not be written; the next pass writes it with no new head or label.
  'review-owed-label': false,
  'enqueue-backoff': false,
  // Also covers unreadable timeline evidence, which can recover without changing the head or labels.
  // Keep the source-contract classification false: affirmative same-head failure evidence uses
  // the separate head+checks+labels backoff below, bounded by BOTH rounds and TTL, not this hold.
  'mq-same-head-failed': false,
  'live-state-unreadable': false,
  'bornas-unreadable': false,
  // "This service may not merge now" can end at any moment with no new head or label: ask again next pass.
  'merge-owner': false,
  // The queue call ended at its time limit and may have arrived: the next pass reads GitHub first, so it must not wait.
  'enqueue-unknown': false,
  // The sensitive list or the labels could not be read right before the merge: that can change with no new head.
  'owed-review-recheck': false,
  conflict: false,
  unconfirmed: false,
  'enqueue-error': false,
  'red-team-pending': true,
  'sent-back': true,
  'bornas-collision': true,
});

/** Unknown kinds retry: a new outcome must never silently impose a 30-minute hold. PURE. */
export function isMissBackoffHoldEligible(kind) {
  return typeof kind === 'string' && Object.hasOwn(MISS_BACKOFF_HOLD_ELIGIBILITY, kind) && MISS_BACKOFF_HOLD_ELIGIBILITY[kind] === true;
}

/** What the fast drain's JSON said about the target PR, in a few words. PURE. */
export function summarizeFastDrain(json, num) {
  if (!isObj(json)) return 'no JSON result';
  if (json.skipped === 'drain-in-progress') return 'no-op (lease held)';
  if (json.ok === false) return 'refused: unknown';
  const hit = (list) => (Array.isArray(list) ? list.find((x) => Number(x?.num) === Number(num)) : null);
  const failed = hit(json.failed);
  if (failed) return 'failed: unknown';
  if (hit(json.unanswered)) return 'unanswered: the merge call ended with no clear answer';
  const outcome = hit(json.enqueueOutcomes);
  if (outcome?.outcome === 'not-enqueued') {
    const code = outcome.kind === 'mq-same-head-failed' ? mqSameHeadHoldCode(String(outcome.reason ?? '')) : null;
    return `not enqueued: ${Object.hasOwn(MISS_BACKOFF_HOLD_ELIGIBILITY, outcome.kind) ? outcome.kind : 'unknown'}:${MQ_SAME_HEAD_HOLD_CODES.includes(code) || code === 'unclassified' ? ` ${code}` : ''}`;
  }
  if (outcome?.outcome === 'enqueued') return `passed every drain gate — enqueued${outcome.already ? ' (already queued)' : ''}`;
  const deferred = hit(json.deferred);
  if (deferred && !hit(json.merged)) {
    // Child-chosen text: keep only the fixed `overlap-yield:#<pr>` wait shape.
    const waits = (Array.isArray(deferred.waitOn) ? deferred.waitOn : []).slice(0, 8)
      .filter((w) => typeof w === 'string' && /^overlap-yield:#\d{1,7}$/.test(w));
    const until = Number(deferred.overlapYield?.untilMs);
    const when = Number.isFinite(until) && Math.abs(until) < 8.64e15 ? ` until ${new Date(until).toISOString().slice(11, 16)}Z` : '';
    return `deferred: waits on ${waits.join(', ')}${when} — enqueue not attempted`.slice(0, 200);
  }
  if (Array.isArray(json.enqueueOutcomes) && hit(json.toMerge)) return 'not enqueued: no enqueue outcome recorded';
  const aborted = hit(json.revalidationAborted);
  if (aborted) return 'not enqueued: revalidation-aborted';
  // An enqueued PR is also listed in skipReasons ("ready-not-reached": queued, not merged), so toMerge wins over it.
  if (hit(json.merged) || hit(json.toMerge)) return 'passed every drain gate — enqueued';
  const skip = hit(json.skipReasons) || hit(json.skipped);
  if (skip) {
    if (/merge state BLOCKED/.test(skip.reason)) return 'skipped: merge state BLOCKED';
    if (/merge-gate hold/.test(skip.reason)) return 'skipped: merge-gate hold';
    return 'skipped: unknown';
  }
  if (!json.considered) return 'not listed (not ready-to-merge, closed, or already queued)';
  return 'no verdict for the PR';
}

/** Classify the final fast-drain summary, including timeout and spawn failures. PURE.
 * @returns {'enqueued'|'not-enqueued'|'skipped'|'not-listed'|'timeout'|'error'|'refused'|'other'}
 */
export function fastDrainOutcome({ summary = '', timedOut = false, error } = {}) {
  if (timedOut) return 'timeout';
  if (error || summary.startsWith('could not run')) return 'error';
  if (summary.startsWith('passed every drain gate — enqueued')) return 'enqueued';
  if (/^not enqueued:/i.test(summary)) return 'not-enqueued';
  if (summary.startsWith('skipped:')) return 'skipped';
  if (summary.startsWith('not listed')) return 'not-listed';
  if (summary.startsWith('refused:')) return 'refused';
  return 'other';
}

/** A definite gate skip can release room; an ambiguous enqueue failure cannot. */
function fastDrainUsedNoRoom(json, num) {
  if (!isObj(json) || json.ok === false) return false;
  const hit = (list) => Array.isArray(list) && list.some((p) => Number(p?.num) === Number(num));
  if (hit(json.merged) || hit(json.failed) || hit(json.unanswered)) return false;
  if ([json.revalidationAborted, json.deferred, json.coupleHeld, json.parked].some(hit)) return true;
  // toMerge is the planned set, so explicit non-enqueue outcomes above take precedence.
  // toMerge also appears in skipReasons after a successful enqueue (ready-not-reached).
  if (hit(json.toMerge)) return false;
  return hit(json.skipReasons) || hit(json.skipped);
}

/** Definite no-op holds, shared by the listing planner and the fresh wake read. */
export function catchUpSkipReason(pr, defaultBranch = 'main') {
  if (!pr || !Array.isArray(pr.labels) || pr.labels.some(l => typeof l?.name !== 'string')) return 'labels unreadable';
  for (const name of ['red-team:blocked', 'review:changes']) if (pr.labels.some(l => l.name === name)) return name;
  if (pr.baseRefName !== defaultBranch) return `base is not ${defaultBranch} (${pr.baseRefName ?? 'unreadable'})`;
  if (pr.mergeStateStatus === 'DIRTY' || pr.mergeStateStatus === 'CONFLICTING') return pr.mergeStateStatus;
  if (pr.mergeable === 'CONFLICTING') return 'CONFLICTING';
  return null;
}

/** A check run is finished when it carries a conclusion or a real completedAt, whatever a stale `status` says (#7112). */
function checkRunUnfinished(c) {
  if (!c?.status || c.status === 'COMPLETED') return false;
  if (CHECK_CONCLUSIONS.has(String(c.conclusion ?? '').toUpperCase())) return false;
  const done = typeof c.completedAt === 'string' ? Date.parse(c.completedAt) : NaN;
  return !(Number.isFinite(done) && done > Date.parse('2000-01-01T00:00:00Z') && done <= Date.now() + 60_000);
}
const CHECK_CONCLUSIONS = new Set(['SUCCESS', 'FAILURE', 'CANCELLED', 'TIMED_OUT', 'NEUTRAL', 'SKIPPED', 'STALE', 'STARTUP_FAILURE', 'ACTION_REQUIRED']);

/**
 * Is the PR worth a fast drain right now? A WAKE filter, never the gate: it only skips a run the drain would certainly
 * no-op (a fast drain lists and classifies for ~1 min, and most green-check events are for PRs that are not queued yet
 * or still have checks running; a later event wakes them again). The drain still re-reads everything live and decides.
 * A PR that could not be read is woken (the drain decides). PURE.
 * @param {{state?:string, isDraft?:boolean, labels?:Array<{name:string}>, statusCheckRollup?:Array<object>}|null} pr
 * @returns {{wake:boolean, reason:string}}
 */
export function wakeWorthy(pr, defaultBranch = 'main') {
  if (!isObj(pr)) return { wake: true, reason: 'PR unread — the drain decides' };
  if (pr.state && pr.state !== 'OPEN') return { wake: false, reason: `PR is ${String(pr.state).toLowerCase()}` };
  if (pr.isDraft) return { wake: false, reason: 'draft' };
  const labels = (Array.isArray(pr.labels) ? pr.labels : []).map((l) => l?.name);
  const hold = catchUpSkipReason(pr, defaultBranch);
  if (hold) return { wake: false, reason: hold };
  if (!labels.includes(READY_LABEL)) return { wake: false, reason: `no ${READY_LABEL} label yet` };
  const running = (Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [])
    .filter((c) => (c?.__typename === 'StatusContext' ? ['PENDING', 'EXPECTED'].includes(String(c.state).toUpperCase()) : checkRunUnfinished(c)));
  if (running.length) return { wake: false, reason: `${running.length} check(s) still running (${running.slice(0, 3).map((c) => c.name || c.context).join(', ')})` };
  return { wake: true, reason: 'ready-to-merge, every check finished' };
}

/** Head SHA plus a stable digest of check identities and states; null for an unreadable head. PURE.
 * @param {{headRefOid?:string, statusCheckRollup?:Array<object>}|null} pr
 * @returns {string|null}
 */
export function prHeadSignature(pr) {
  if (!isObj(pr) || typeof pr.headRefOid !== 'string' || !pr.headRefOid.trim()) return null;
  const checks = (Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [])
    .map(c => JSON.stringify([c?.name ?? c?.context ?? '', c?.status ?? c?.state ?? '', c?.conclusion ?? ''])).sort();
  return `${pr.headRefOid}:${createHash('sha256').update(JSON.stringify(checks)).digest('hex')}`;
}

/** Default PR read for {@link wakeWorthy}: one `gh pr view`. Resolves null on any failure. */
export function readPrForWake({ repo, num, env = process.env, execFileImpl = execFile }) {
  return new Promise((res) => {
    execFileImpl('gh', ['pr', 'view', String(num), '--repo', repo, '--json', 'state,isDraft,labels,statusCheckRollup,headRefOid,baseRefName,mergeStateStatus,mergeable'], { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 60_000 }, (err, stdout) => {
      if (err) { res(null); return; }
      try { res(JSON.parse(String(stdout || 'null'))); } catch { res(null); }
    });
  });
}

/** Read GitHub's actual queue membership and latest admission/removal evidence. Never throws. */
export async function readMergeQueueMembership({ repo, num, env = process.env, execFileImpl = execFile } = {}) {
  try {
    const [owner, name] = String(repo || '').split('/');
    if (!owner || !name || !Number.isInteger(Number(num)) || Number(num) < 1) return { ok: false, error: 'invalid repo or PR number' };
    const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequest(number:${Number(num)}){
      isInMergeQueue mergeQueueEntry{state position}
      timelineItems(last:5,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename
        ... on RemovedFromMergeQueueEvent{reason createdAt} ... on AddedToMergeQueueEvent{createdAt}}}}}}`;
    const result = await ghGraphql({ query, owner, name, env, execFileImpl });
    if (!result.ok) return result;
    const pr = result.repository.pullRequest;
    if (typeof pr?.isInMergeQueue !== 'boolean') return { ok: false, error: 'no pullRequest isInMergeQueue in the GraphQL answer' };
    return { ok: true, inQueue: pr.isInMergeQueue, entry: pr.mergeQueueEntry ?? null, lastEvents: pr.timelineItems?.nodes || [] };
  } catch (e) { return { ok: false, error: String(e?.message || e).split('\n')[0] }; }
}

export const CATCH_UP_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){
  pullRequests(states:OPEN,labels:["ready-to-merge"],first:100,after:$cursor,orderBy:{field:CREATED_AT,direction:ASC}){nodes{number body isDraft isInMergeQueue baseRefName mergeStateStatus mergeable labels(first:100){nodes{name} pageInfo{hasNextPage}}} pageInfo{hasNextPage endCursor}}
  mergeQueue(branch:"main"){entries(first:100){totalCount}}}}`;

/**
 * When each PR got `ready-to-merge`: one aliased query, one `pullRequest(number:)` per PR. PURE. Asked per PR on
 * purpose: nested inside the `pullRequests` list, GitHub returned an even shorter label-event page (live
 * 2026-10-13: #5217 got 7 of 45 events). Either way the timeline can lag by an hour or more (live: every page
 * ended ~2h before the read), so a PR labeled after that lag reads `readyAt: null`. That PR became ready MOST
 * recently, which is why missing times sort last in {@link planCatchUp}. First acceptance comes from
 * the structured verdict comments (all heads); paginate comments so a long pre-review thread does not hide it.
 */
export function readyAtQuery(nums, defaultBranch = 'main') {
  const one = (n) => `p${n}:pullRequest(number:${Number(n)}){headRefOid
    commits(last:1){nodes{commit{oid status{contexts{context state createdAt}} checkSuites(first:20){pageInfo{hasNextPage} nodes{id status conclusion
      checkRuns(first:50){pageInfo{hasNextPage} nodes{id status conclusion completedAt}}}}}}}
    timelineItems(itemTypes:[LABELED_EVENT,UNLABELED_EVENT],last:100){nodes{
      __typename ... on LabeledEvent{createdAt label{name}} ... on UnlabeledEvent{createdAt label{name}}}}}`;
  return `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
    mainCi:ref(qualifiedName:${JSON.stringify(`refs/heads/${defaultBranch}`)}){target{... on Commit{
      checkSuites(first:100){pageInfo{hasNextPage} nodes{status workflowRun{databaseId workflow{name}}}}}}}
    ${nums.map(one).join(' ')}}}`;
}

/** The latest `ready-to-merge` LabeledEvent time (epoch ms) in a `timelineItems` block, or null. PURE. */
function latestReadyAt(timelineItems) {
  const dates = (timelineItems?.nodes || []).filter((e) => e?.label?.name === READY_LABEL)
    .map((e) => Date.parse(e.createdAt)).filter(Number.isFinite);
  return dates.length ? Math.max(...dates) : null;
}

function ghGraphql({ query, owner, name, cursor, env, execFileImpl }) {
  return new Promise((resolve) => {
    const fail = (error) => resolve({ ok: false, error: String(error?.message || error).split('\n')[0] });
    try {
      execFileImpl('gh', ['api', 'graphql', '-f', `query=${query}`, '-F', `owner=${owner}`, '-F', `name=${name}`,
        ...(cursor === undefined ? [] : ['-f', `cursor=${cursor}`])],
        { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 60_000 }, (err, stdout) => {
          if (err) { fail(err); return; }
          try {
            const json = JSON.parse(String(stdout));
            if (Array.isArray(json.errors) && json.errors.length) { fail(json.errors[0]?.message || JSON.stringify(json.errors[0])); return; }
            if (!isObj(json.data?.repository)) { fail('no repository in the GraphQL answer'); return; }
            resolve({ ok: true, repository: json.data.repository });
          } catch (e) { fail(e); }
        });
    } catch (e) { fail(e); }
  });
}

/**
 * IO: the open ready-to-merge PRs of `repo` and the merge queue's size, through the GraphQL repository connection
 * (never the issue-search budget `gh pr list --label` uses). Then, for the PRs that are neither drafts nor queued,
 * when each got its label and first acceptance (ready-time fallback when acceptance is unreadable). Never rejects.
 * @returns {Promise<{ok:true, prs:Array<{num:number, isDraft:boolean, inQueue:boolean, readyAt:(number|null)}>, queued:number}|{ok:false, error:string}>}
 */
export async function readCatchUpCandidates({ repo, defaultBranch = 'main', env = process.env, execFileImpl = execFile, readComments = readCompletePrComments }) {
  const [owner, name] = String(repo ?? '').split('/');
  if (!owner || !name) return { ok: false, error: `not an owner/name repo: ${JSON.stringify(repo)}` };
  const prs = [];
  const seenCursors = new Set();
  let cursor;
  let queued = 0;
  let mainCiRunId;
  for (;;) {
    const list = await ghGraphql({ query: CATCH_UP_QUERY, owner, name, cursor, env, execFileImpl });
    if (!list.ok) return list;
    const { nodes, pageInfo } = list.repository.pullRequests ?? {};
    if (!Array.isArray(nodes)) return { ok: false, error: 'no pullRequests in the GraphQL answer' };
    if (typeof pageInfo?.hasNextPage !== 'boolean') return { ok: false, error: 'no pullRequests pageInfo in the GraphQL answer' };
    if (cursor === undefined) queued = list.repository.mergeQueue?.entries?.totalCount ?? 0;
    prs.push(...nodes.map((pr) => ({ ...(pr.body ? { itemIds: [extractManifestFromBody(pr.body)?.item].filter((id) => id != null).map(String) } : {}), num: pr.number, labels: pr.labels?.pageInfo?.hasNextPage === false ? pr.labels.nodes : null, baseRefName: pr.baseRefName, mergeStateStatus: pr.mergeStateStatus, mergeable: pr.mergeable, isDraft: pr.isDraft === true, inQueue: pr.isInMergeQueue === true, readyAt: null })));
    if (!pageInfo.hasNextPage) break;
    const next = pageInfo.endCursor;
    if (typeof next !== 'string' || !next || seenCursors.has(next)) return { ok: false, error: 'invalid pullRequests pagination cursor' };
    seenCursors.add(next);
    cursor = next;
  }
  const open = prs.filter((p) => !p.isDraft && !p.inQueue && !catchUpSkipReason(p, defaultBranch));
  // Keep each aliased timeline query bounded even when the listing spans many pages.
  for (let offset = 0; offset < open.length; offset += 100) {
    const batch = open.slice(offset, offset + 100);
    const times = await ghGraphql({ query: readyAtQuery(batch.map((p) => p.num), defaultBranch), owner, name, env, execFileImpl });
    if (times.ok) {
      const suites = times.repository.mainCi?.target?.checkSuites;
      // A completed Actions suite with partial workflow/run evidence makes main CI unreadable (fail open).
      const partial = Array.isArray(suites?.nodes) && suites.nodes.some(s => s?.status === 'COMPLETED' && s.workflowRun
        && (!s.workflowRun.workflow?.name || !Number.isSafeInteger(s.workflowRun.databaseId) || s.workflowRun.databaseId <= 0));
      const runs = !partial && suites?.pageInfo?.hasNextPage === false && Array.isArray(suites.nodes)
        ? suites.nodes.filter(s => s.status === 'COMPLETED' && s.workflowRun?.workflow?.name === 'CI')
          .map(s => s.workflowRun.databaseId).filter(id => Number.isSafeInteger(id) && id > 0) : [];
      const id = runs.length ? Math.max(...runs) : undefined;
      // Mixed snapshots across batches are unreadable for dedupe.
      if (offset === 0) mainCiRunId = id;
      else if (mainCiRunId !== id) mainCiRunId = undefined;
    }
    if (times.ok) for (const p of batch) {
      const record = times.repository[`p${p.num}`];
      p.readyAt = latestReadyAt({ nodes: record?.timelineItems?.nodes?.filter(e => e?.__typename !== 'UnlabeledEvent') });
      const commit = record?.commits?.nodes?.[0]?.commit;
      const evidence = commit?.oid === record?.headRefOid ? catchUpCheckEvidence(commit) : null;
      if (evidence && record.headRefOid && Array.isArray(record.timelineItems?.nodes)) {
        Object.assign(p, evidence, { headRefOid: record.headRefOid, labelsDigest: catchUpLabelsDigest(p) });
        const dates = record.timelineItems.nodes.map(e => Date.parse(e?.createdAt));
        // Any missing/invalid label timestamp is unknown evidence: leave it unset so the PR re-checks.
        if (dates.length && dates.every(Number.isFinite)) p.lastLabelChangedAt = Math.max(...dates);
        else delete p.lastLabelChangedAt;
      }
      try {
        const dates = (await readComments(p.num, { repo })).flatMap((comment) => {
          const verdict = parseVerdictComment(comment);
          const date = Date.parse(comment.createdAt);
          return ['accepted', 'clear-human'].includes(verdict?.kind) && Number.isFinite(date) ? [date] : [];
        });
        if (dates.length) p.firstAcceptedAt = Math.min(...dates);
      } catch { /* Keep the ready-time fallback when the complete thread is unreadable. */ }
    }
  }
  return { ok: true, prs, queued, ...(mainCiRunId !== undefined ? { mainCiRunId } : {}) };
}

/** IO: catch-up fill depth, independent of GitHub's build batch size. */
export function readQueueCapacity(setting = resolveEnqueueOnEventSetting()) {
  return { capacity: setting.catchUp?.maxQueued ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.maxQueued,
    source: `mergeQueue.enqueueOnEvent.catchUp.maxQueued (${setting.sources?.['catchUp.maxQueued'] || 'standard'})` };
}

/** IO: cheap live queue depth before each start; unreadable depth authorizes no new drain. */
export async function readCatchUpQueueDepth({ repo, env = process.env, execFileImpl = execFile }) {
  const [owner, name] = String(repo ?? '').split('/');
  const result = await ghGraphql({ query: 'query($owner:String!,$name:String!){repository(owner:$owner,name:$name){mergeQueue(branch:"main"){entries(first:100){totalCount nodes{pullRequest{number}}}}}}', owner, name, env, execFileImpl });
  const queued = result.repository?.mergeQueue?.entries?.totalCount;
  return result.ok && Number.isInteger(queued) && queued >= 0
    ? { ok: true, queued, queuedNums: (result.repository.mergeQueue.entries.nodes || []).map(e => e.pullRequest?.number) } : { ok: false, error: result.error || 'queue depth unreadable' };
}

/** Complete head-check evidence only; truncated connections always re-check. PURE. */
function catchUpCheckEvidence(commit) {
  const suites = commit?.checkSuites;
  if (!Array.isArray(suites?.nodes) || suites.pageInfo?.hasNextPage !== false) return null;
  const facts = []; const completed = [];
  for (const suite of suites.nodes) {
    const runs = suite?.checkRuns;
    if (!suite?.id || !suite.status || !Array.isArray(runs?.nodes) || runs.pageInfo?.hasNextPage !== false) return null;
    if (suite.status === 'COMPLETED' && !suite.conclusion) return null;
    facts.push([suite.id, suite.status, suite.conclusion ?? null]);
    for (const run of runs.nodes) {
      if (!run?.id || !run.status) return null;
      const at = Date.parse(run.completedAt);
      if (run.status === 'COMPLETED' && (!Number.isFinite(at) || !run.conclusion)) return null;
      if (Number.isFinite(at)) completed.push(at);
      facts.push([run.id, run.status, run.conclusion ?? null, run.completedAt]);
    }
  }
  // Legacy commit statuses are check evidence too; a missing status field is unreadable (null status = none).
  if (commit?.status === undefined) return null;
  if (commit.status !== null && !Array.isArray(commit.status?.contexts)) return null; // present-but-partial status is unreadable
  for (const ctx of commit.status?.contexts ?? []) {
    const at = Date.parse(ctx?.createdAt);
    if (!ctx?.context || !ctx.state || !Number.isFinite(at)) return null;
    completed.push(at);
    facts.push([`status:${ctx.context}`, ctx.state, ctx.createdAt]);
  }
  // No completed evidence is unknown, never an authorization to skip.
  if (!completed.length) return null;
  return { lastCheckCompletedAt: Math.max(...completed),
    checksDigest: createHash('sha256').update(JSON.stringify(facts.sort((a, b) => String(a[0]).localeCompare(String(b[0]))))).digest('hex') };
}

const catchUpLabelsDigest = pr => Array.isArray(pr?.labels) && pr.labels.every(l => typeof l?.name === 'string')
  ? createHash('sha256').update(JSON.stringify(pr.labels.map(l => l.name).sort())).digest('hex') : null;

/** Missing memory or change evidence always authorizes a fresh drain, never admission. PURE. */
function unchangedDecline(pr, held, now, mainCiRunId) {
  return !!(held && typeof held.reason === 'string' && held.reason && Number.isFinite(held.at)
    && now >= held.at && now - held.at < Math.min(CATCH_UP_DECLINE_TTL_MS, Number.isFinite(held.ttlMs) && held.ttlMs > 0 ? held.ttlMs : CATCH_UP_DECLINE_TTL_MS)
    && typeof pr.headRefOid === 'string' && pr.headRefOid && held.headSha === pr.headRefOid
    && typeof pr.labelsDigest === 'string' && pr.labelsDigest && held.labelsDigest === pr.labelsDigest
    && typeof pr.checksDigest === 'string' && pr.checksDigest && held.checksDigest === pr.checksDigest
    && Number.isFinite(pr.lastCheckCompletedAt) && pr.lastCheckCompletedAt <= held.at
    && Number.isFinite(pr.lastLabelChangedAt) && pr.lastLabelChangedAt <= held.at
    && (held.reason === 'red-team-pending'
      || Number.isSafeInteger(mainCiRunId) && mainCiRunId > 0 && held.mainCiRunId === mainCiRunId));
}

/** PURE: ordered candidates that fit the current queue, leaving eligibility to the drain. */
export function planCatchUp({ prs, queued, capacity, pendingNums = [], pendingSince, deprioritize = [], declines, mainCiRunId,
  pendingExpiryMinutes = ENQUEUE_ON_EVENT_DEFAULTS.catchUp.pendingExpiryMinutes, order = 'priority-then-first-accept',
  cleanFirst = ENQUEUE_ON_EVENT_DEFAULTS.catchUp.cleanFirst,
  priority, buildPriority = [], mainFix = null, repo, now = 0, defaultBranch = 'main' }) {
  const pending = new Set(pendingNums);
  const skipped = []; const candidates = []; const expired = []; const skippedUnchanged = [];
  const memory = declines instanceof Map ? declines : new Map();
  const expiry = Number.isFinite(pendingExpiryMinutes) && pendingExpiryMinutes > 0
    ? pendingExpiryMinutes : ENQUEUE_ON_EVENT_DEFAULTS.catchUp.pendingExpiryMinutes;
  for (const pr of prs) {
    const since = pendingSince?.get(pr.num);
    if (pending.has(pr.num) && Number.isFinite(since) && now - since > expiry * 60_000) {
      pending.delete(pr.num);
      expired.push(pr.num);
    }
    const reason = pr.isDraft ? 'draft' : pr.inQueue ? 'already queued' : pending.has(pr.num) ? 'already pending' : catchUpSkipReason(pr, defaultBranch);
    if (reason) skipped.push({ num: pr.num, reason });
    else if (unchangedDecline(pr, memory.get(pr.num), now, mainCiRunId)) {
      skippedUnchanged.push({ num: pr.num, reason: memory.get(pr.num).reason });
    } else candidates.push(pr);
  }
  const classes = new Map(rankByDeliveryPriority(candidates.map((pr) => ({ id: pr.num, facts: {
    waitingSince: pr.firstAcceptedAt ?? pr.readyAt,
    incident: { open: !!mainFix, owner: !!mainFix && [mainFix.pr, ...(mainFix.prs || [])].includes(pr.num) &&
      (mainFix.repo ?? 'we') === repoKeyFromSlug(repo) },
  } })), priority, now).map((p) => [p.id, PRIORITY_CLASSES.indexOf(p.class)]));
  const buildIndex = (pr) => {
    const positions = (pr.itemIds || []).map((id) => buildPriority.indexOf(String(id))).filter((i) => i >= 0);
    return positions.length ? Math.min(...positions) : Infinity;
  };
  const age = (pr) => (order === 'oldest-ready' ? pr.readyAt : pr.firstAcceptedAt ?? pr.readyAt) ?? Infinity;
  candidates.sort((a, b) => (order === 'oldest-ready' ? 0 :
    classes.get(a.num) - classes.get(b.num) || buildIndex(a) - buildIndex(b)) || age(a) - age(b) || a.num - b.num);
  // Stable partition: retain the configured order within both groups and keep every candidate.
  const recentMisses = new Set(deprioritize);
  candidates.sort((a, b) => Number(recentMisses.has(a.num)) - Number(recentMisses.has(b.num)));
  // A hold only demotes while its own bounded memory is live; expired memory restores normal priority.
  const knownHold = num => { const h = memory.get(num);
    return typeof h?.reason === 'string' && !!h.reason && Number.isFinite(h.at) && now >= h.at
      && now - h.at < Math.min(CATCH_UP_DECLINE_TTL_MS, Number.isFinite(h.ttlMs) && h.ttlMs > 0 ? h.ttlMs : CATCH_UP_DECLINE_TTL_MS); };
  candidates.sort((a, b) => Number(knownHold(a.num)) - Number(knownHold(b.num)));
  // Clean heads lead only when hold/miss and configured class keys are equal.
  if (cleanFirst) {
    const clean = pr => ['CLEAN', 'HAS_HOOKS'].includes(pr.mergeStateStatus);
    candidates.sort((a, b) => Number(knownHold(a.num)) - Number(knownHold(b.num))
      || Number(recentMisses.has(a.num)) - Number(recentMisses.has(b.num))
      || (order === 'oldest-ready' ? 0 : classes.get(a.num) - classes.get(b.num))
      || Number(clean(b)) - Number(clean(a)));
  }
  const room = Math.max(0, capacity - queued);
  const plan = { run: candidates.slice(0, room).map(({ num, readyAt }) => ({ num, readyAt })),
    later: candidates.slice(room).map((p) => p.num), skipped };
  // Legacy callers serialize the three-field plan; expiry-aware callers also serialize expired.
  Object.defineProperty(plan, 'expired', { value: expired, enumerable: pendingSince !== undefined });
  Object.defineProperty(plan, 'skippedUnchanged', { value: skippedUnchanged, enumerable: declines !== undefined });
  return plan;
}

const TIMING_NAMES = new Set([...PASS_STEP_ORDER, 'total']);

/** Last pass's phase timings, without the trailing verdict counts. PURE. */
export function extractPassTimings(stderr) {
  let timings = null;
  for (const line of String(stderr ?? '').matchAll(/^merge-ai-prs · pass timings:[ \t]*([^\r\n]*)/gm)) {
    const tokens = [];
    for (const token of line[1].split(/\s+/)) {
      // Names come from the fixed phase list only: stderr can never choose a published name.
      const match = /^([A-Za-z][A-Za-z0-9._-]{0,31})=(\d+(?:\.\d+)?)ms$/.exec(token);
      if (match && TIMING_NAMES.has(match[1]) && Number.isFinite(Number(match[2]))) tokens.push(`${match[1]}=${Number(match[2])}`);
    }
    timings = tokens.join(' ') || null;
  }
  return timings;
}

const STDERR_LINE_MAX = 200;
/** Node warning preamble lines that would otherwise hide the real first error. */
const NODE_WARNING_NOISE = /^(?:\(node:\d+\) (?:\[DEP\d+\] )?(?:Deprecation|Experimental)Warning:|\(Use `node --trace-(?:deprecation|warnings)\b)/;
const KNOWN_ERROR_SHAPE = /^(?:\w*Error\b|error:|npm ERR!|ERR!|ERR_\w+|FAIL\b|fatal:|✗|×)/i;
// The ✗ marker is already blanked by the printable-ASCII allowlist when this runs: "merge-ai-prs ✗ Error: x" is "merge-ai-prs   Error: x".
// Only the drain's own top-level handler line (fixed prefix), never an arbitrary "<word>  Error:" line.
const SCRIPT_FAILURE_LINE = /^merge-ai-prs {2,}Error: fast-drain: [\w :,/()-]{1,160}$/;
// Publish only fixed error names for other top-level failures; their messages can contain opaque secrets.
const SCRIPT_FAILURE_CLASS = /^merge-ai-prs {2,}(Error|TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AggregateError):(?: |$)/;
const UNCLASSIFIED_STDERR ='[unclassified stderr; see local log]';
const SECRET_LINE =/gh[pousr]_|github_pat_|\bsk-|xox[a-z]-|bearer|authorization|passw|secret|token|api[_-]?key|credential|private key/i;
const SECRET_ENV_KEY = /secret|token|key|passw|auth|cred|url|dsn|database|conn|sign|cert|session/i;
const SECRET_ASSIGNMENT_KEY = /(?:^|[_.-])(?:session|token|secret|key|pass|auth)(?:$|[_.-])/i;
// Allowlist: only printable ASCII survives; every other code point (controls, separators, bidi/zero-width marks) becomes a space.
const UNSAFE_LOG_CHARS = /[^\x20-\x7e]/g;
const URL_USERINFO =/:\/\/[^/\s]*@/;

/** Scan each key/token once: overlapping wildcard regexes can stall on long untrusted stderr. */
function hasSecretAssignmentOrJwt(line) {
  for (const match of line.matchAll(/[\w.-]+/g)) {
    const parts = match[0].split('.');
    if (parts.some((part, index) => {
      const prefix = part.search(/\beyJ/i);
      return prefix >= 0 && part.length - prefix >= 8 && index + 2 < parts.length
        && /^[\w-]{5,}$/.test(parts[index + 1]);
    })) return true;
    if (!SECRET_ASSIGNMENT_KEY.test(match[0])) continue;
    let index = match.index + match[0].length;
    // The caller has already converted all non-printable characters to ASCII spaces.
    while (line[index] === ' ') index += 1;
    if (line[index] !== '=' && line[index] !== ':') continue;
    const separator = line[index];
    index += 1;
    while (line[index] === ' ') index += 1;
    // A bare pass count is ordinary drain status; assignments and namespaced PASS keys remain sensitive.
    if (/^pass$/i.test(match[0]) && separator === ':' && /^\d+(?: failed)?$/.test(line.slice(index))) continue;
    if (index < line.length) return true;
  }
  return false;
}

/** First non-empty stderr line, control characters stripped, capped, credential-looking lines redacted. PURE.
 * NON-CLAIMS: redaction is a best-effort blacklist plus env-value match, NOT a secret filter. It does not catch
 * opaque credentials under unrecognised env names, values under 3 chars, or escaped/ANSI-interrupted values.
 * The spec (DRAIN-POSTMERGE-PROBE) deliberately publishes one sanitised first line.
 * WHY: a failed fast drain logged only exit/bytes/class, so the real error text was lost (PR 7380 drain, 2026-11-24). */
export function firstStderrErrorLine(stderr, env = {}) {
  const raw = String(stderr ?? '');
  const lines = raw.split(/\r?\n/).map(l => l.replace(UNSAFE_LOG_CHARS, ' ').trim()).filter(Boolean);
  // A script's own failure line ("merge-ai-prs ✗ Error: ...") is the real cause: it comes after policy/warning preamble, so prefer it
  // over the first line (DRAIN-FASTDRAIN-CRASH: four fast drains logged "unclassified" while the cause sat in the tail).
  // An earlier genuine error line wins: the tail never hides the original diagnostic.
  const firstReal = lines.find(l => !NODE_WARNING_NOISE.test(l));
  const failure = firstReal && KNOWN_ERROR_SHAPE.test(firstReal) ? undefined
    : lines.find(l => SCRIPT_FAILURE_LINE.test(l) || SCRIPT_FAILURE_CLASS.test(l));
  const line = failure ?? lines.find(l => !NODE_WARNING_NOISE.test(l));
  if (!line) return '';
  // After skipping warning noise the picked line is not the formerly protected first line: allowlist known error shapes only.
  if (!failure && lines[0] !== line && !KNOWN_ERROR_SHAPE.test(line)) return UNCLASSIFIED_STDERR;
  if (SECRET_LINE.test(line) || hasSecretAssignmentOrJwt(line) || URL_USERINFO.test(line)) return '[redacted]';
  // Compare against the RAW stream (before splitting/sanitising) so multiline or control-containing values still match.
  for (const [k, v] of Object.entries(env ?? {})) {
    if (!SECRET_ENV_KEY.test(k) || typeof v !== 'string') continue;
    for (const part of v.split(/\r?\n/)) if (part.trim().length >= 3 && raw.includes(part)) return '[redacted]';
  }
  if (failure && !SCRIPT_FAILURE_LINE.test(failure)) return `[${SCRIPT_FAILURE_CLASS.exec(failure)[1]}; text withheld]`;
  return line.length > STDERR_LINE_MAX ? `${line.slice(0, STDERR_LINE_MAX)}...` : line;
}

function runChild({ args, cwd, env, spawnImpl, timeoutMs, onChild = () => {} }) {
  return new Promise((resolveRun) => {
    let stdout = ''; let stderr = ''; let timedOut = false;
    const output = () => ({
      stdout, stderrBytes: stderr.length, stderrFirstLine: firstStderrErrorLine(stderr, env), errorClass: classifyChildFailure(stderr, { timedOut }),
      passTimings: extractPassTimings(stderr), timedOut,
    });
    let child;
    try { child = spawnImpl(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { resolveRun({ code: null, ...output(), errorClass: 'spawn-error' }); return; }
    onChild(child);
    child.stdout?.on('data', (d) => { stdout += d; });
    // Keep the full stream: timing lines can span chunks and precede later diagnostics.
    child.stderr?.setEncoding?.('utf8');
    child.stderr?.on('data', (d) => { stderr += d; });
    const killer = setTimeout(() => { timedOut = true; try { child.kill('SIGTERM'); } catch { /* gone */ } }, timeoutMs);
    killer.unref?.();
    child.on('error', () => { clearTimeout(killer); resolveRun({ code: null, ...output(), errorClass: 'spawn-error' }); });
    child.on('close', (code) => { clearTimeout(killer); resolveRun({ code, ...output() }); });
  });
}

const lastJsonLine = (s) => {
  const lines = String(s || '').trim().split('\n').reverse();
  for (const l of lines) { try { const j = JSON.parse(l); if (isObj(j)) return j; } catch { /* not JSON */ } }
  return null;
};

/** How long one run reuses a pending-change read across its per-candidate mayStart() calls. */
const PENDING_CHANGE_MEMO_MS = 30_000;

/**
 * IO: repo-relative paths the pending refresh would change: each unadopted overlay ref and main, against the code clone's HEAD.
 * Any unreadable piece returns {ok:false} so the caller fails closed.
 */
export function readPendingChangePaths({ root, cwd, env = process.env, execFileSyncImpl, overlays, rebuildState }) {
  try {
    // A pending refresh with no separate code clone to read is an inconsistent state, not an empty change: fail closed.
    if (!root || root === cwd) return { ok: false, error: 'no separate code clone to read the pending change from' };
    const git = (args) => String(execFileSyncImpl('git', args, { cwd: root, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }));
    // NUL-separated (-z): git quotes non-ASCII or special paths otherwise, and a quoted path never matches a protected prefix.
    const names = (out) => out.split('\0').filter(Boolean);
    // An overlay counts as adopted only when its CURRENT tip is already in the code clone's HEAD history. Registration age and
    // a recorded sha prove nothing: re-registering keeps addedAt, the branch can advance, and a held or rolled-back build
    // leaves HEAD behind its own record.
    const applied = rebuildState()?.adopted?.applied;
    const everApplied = new Set((Array.isArray(applied) ? applied : []).filter((a) => isObj(a) && typeof a.ref === 'string').map((a) => a.ref));
    // Freshness precondition: this reads the code clone's LOCAL origin/main and origin/<ref> tracking refs and never fetches. The
    // daemon rebuild's edge fetch (daemon-rebuild/edge-fetch.mjs) refreshes them; a ref that lags it can only hide a change for the
    // current catch-up window, and the 10-minute max pause and overlayRefreshPending's own age bound still end the refresh.
    // Three-dot: only what main gained since it diverged from HEAD. A two-dot diff also lists files an overlay already merged into HEAD
    // carries (HEAD has them, main does not), which the refresh would not change.
    const overlayList = overlays(); // read the registry first: an unreadable one fails closed before any git call
    const paths = new Set(names(git(['diff', '--name-only', '-z', '--no-renames', 'HEAD...origin/main', '--'])));
    let inspected = 0;
    for (const o of overlayList) {
      const ref = o?.ref;
      if (typeof ref !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(ref) || ref.startsWith('-')) return { ok: false, error: `overlay ref ${JSON.stringify(ref)} unsafe` };
      let tip;
      // Exit 1 is git's "no such ref". A timeout, buffer overflow or spawn failure means unreadable, so it fails closed instead of looking like a deleted branch.
      try { tip = git(['rev-parse', '--verify', '--quiet', `origin/${ref}^{commit}`]).trim(); } catch (e) { if (e?.status === 1) tip = ''; else throw e; }
      if (!tip) {
        // The branch is gone (merged and deleted, not yet dropped by a rebuild): nothing left to inspect if it was applied before.
        if (everApplied.has(ref)) continue;
        return { ok: false, error: `overlay ref ${JSON.stringify(ref)} tip unreadable` };
      }
      if (!/^[0-9a-f]{40,64}$/.test(tip)) return { ok: false, error: `overlay ref ${JSON.stringify(ref)} tip unreadable` };
      let inHead;
      try { git(['merge-base', '--is-ancestor', tip, 'HEAD']); inHead = true; } catch (e) { if (e?.status === 1) inHead = false; else throw e; }
      if (inHead) continue;
      inspected += 1;
      for (const p of names(git(['diff', '--name-only', '-z', '--no-renames', `origin/main...origin/${ref}`, '--']))) paths.add(p);
    }
    return { ok: true, paths: [...paths], source: `main delta + ${inspected} overlay(s)` };
  } catch (e) { return { ok: false, error: String(e?.message || e).split('\n')[0] }; }
}

/**
 * The daemon-side handle.
 * @param {{cwd:string, localSlug:string, defaultBranch?:string, execFileSyncImpl?:Function, scriptRoot?:()=>string, allowed?:()=>boolean, refreshPending?:Function, log?:(m:string)=>void,
 *   env?:object, now?:()=>number, spawnImpl?:Function, resolveSetting?:Function, timeoutMs?:number, readRoundSnapshot?:Function, readPr?:Function, readMembership?:Function, readCandidates?:Function, readQueueDepth?:Function, readCapacity?:Function, readPriorities?:Function}} o
 *   `cwd` the drain's data clone (the fast drain runs there, like a pass). `scriptRoot()` the pass code root (data
 *   clone, or the code clone carrying overlays). `allowed()` true only while the caller sleeps between passes.
 */
export function createEnqueueOnEvent({
  cwd, localSlug, defaultBranch, execFileSyncImpl = execFileSyncThrottled,
  scriptRoot = () => cwd, allowed = () => true, log = (m) => process.stderr.write(`${m}\n`),
  env = process.env, now = () => Date.now(), spawnImpl = spawn, resolveSetting = () => resolveEnqueueOnEventSetting({ env }),
  writeRoundSnapshot = writeFastDrainRoundDefaultBranch,
  refreshPending = () => {
    try {
      const root = scriptRoot();
      if (root === cwd) return { pending: false };
      return overlayRefreshPending({ overlays: readOverlays(root, { env }), rebuildState: readRebuildState(root, env), now: now() });
    } catch { return { pending: false }; }
  },
  readPendingChange = () => readPendingChangePaths({ root: scriptRoot(), cwd, env, execFileSyncImpl, overlays: () => { const st = readOverlayState(scriptRoot(), { env }); if (st.corrupt) throw new Error('overlay registry unreadable'); return st.overlays; }, rebuildState: () => readRebuildState(scriptRoot(), env) }),
  readCandidates = ({ repo }) => readCatchUpCandidates({ repo, env, defaultBranch }), readCapacity = (s) => readQueueCapacity(s),
  readPriorities = () => ({ priority: readBuildQueuePrioritySettings({ env }), buildPriority: readBuildPrioritySettings({ env }).ids, mainFix: readMainRedPriority({ env }) }),
  readQueueDepth = ({ repo }) => readCatchUpQueueDepth({ repo, env }),
  readMembership = ({ repo, num }) => readMergeQueueMembership({ repo, num, env }),
  prestageCache = createPrestageCache({ env }),
  readRoundSnapshot = readFastDrainRoundSnapshot,
  timeoutMs, readPr = ({ repo, num }) => readPrForWake({ repo, num, env }),
  // The drain's own code version (full sha). A miss-backoff recorded under older code is re-evaluated once.
  readCodeVersion = () => String(execFileSyncImpl('git', ['rev-parse', 'HEAD'], { cwd: scriptRoot(), env, encoding: 'utf8', timeout: 10_000 })).trim(),
} = {}) {
  const codeVersion = () => { try { const v = String(readCodeVersion() ?? '').trim(); return /^[0-9a-f]{40}$/.test(v) ? v : null; } catch { return null; } };
  const staged = p => {
    const s = resolvePrestageSettings({ env });
    return s.value.prestageWhileCiRuns && prestageCache.get(p.repo, p.num, s.value.prestageTtlMin)?.eligible;
  };
  const greenEvent = p => p.causes.some(c => /^check_(suite|run)\.completed=success$/.test(c));
  const misses = new Map();
  const missedAt = new Map(); // num -> time of the last miss: bounds the landable-first reorder (never a permanent demotion)
  const backoff = new Map();
  const missBackoff = new Map();
  // Intentionally volatile: a restart loses all decline memory and re-checks everything.
  // This module has no state directory of its own; no persisted unknown state can suppress work.
  const declines = new Map();
  let catchUpMainCiRunId;
  let batchingRetry = null; // a global batching deferral must be rechecked before other admissions
  const missSettings = s => ({ ...ENQUEUE_ON_EVENT_DEFAULTS.catchUp.missBackoff, ...s.catchUp?.missBackoff });
  const labelsDigest = catchUpLabelsDigest;
  const missHold = (num, pr, s) => {
    const held = missBackoff.get(num);
    if (!held) return null;
    const nowCode = held.codeVersion ? codeVersion() : null; // unreadable on either side keeps today's behaviour
    if (nowCode && nowCode !== held.codeVersion) { missBackoff.delete(num); return null; }
    if (!missSettings(s).enabled || typeof pr?.headRefOid !== 'string' || !pr.headRefOid || held.headSha !== pr.headRefOid || held.labelsDigest !== labelsDigest(pr)
      || pr.state && pr.state !== 'OPEN') { missBackoff.delete(num); return null; }
    return now() - held.at < missSettings(s).ttlMinutes * 60_000 ? held : null;
  };
  let defaultBranchReadAt = null; // Only an actual live read in this daemon can timestamp branch evidence.
  let listingSnapshot = null;
  const snapshotPrefix = `we-fast-drain-${process.pid}-${randomUUID()}`;
  const clearSnapshot = () => {
    if (listingSnapshot) {
      for (const path of [listingSnapshot, `${listingSnapshot}.locks`]) {
        try { rmSync(path, { force: true, recursive: true }); } catch { /* best effort */ }
      }
    }
  };
  let catchUpRound = 0; // successful listings, never ticks
  let pending = new Map();
  let running = null; // the serialized tick/catch-up promise
  let runningCatchUpOnly = false;
  let stopped = false;
  const children = new Set(); // every in-flight child is stopped on daemon exit
  const activeNums = new Set();
  let lastLine = null;
  let lastCatchUpAt = null;
  let nextCatchUpAt = null;
  let catchUpRoom = 0; // unspent drain attempts from the most recent queue snapshot
  let catchUpCapacity = null; // the fill depth that snapshot's room was computed against
  let setting = ENQUEUE_ON_EVENT_DEFAULTS;
  const readSetting = () => {
    try { setting = resolveSetting(); } catch (e) { setting = { ...ENQUEUE_ON_EVENT_DEFAULTS, line: `enqueue-on-event: setting unreadable (${String(e?.message || e).split('\n')[0]}) — off` }; }
    if (setting.line && setting.line !== lastLine) { log(setting.line); lastLine = setting.line; }
    return setting;
  };
  readSetting();

  const catchUpDue = (s, t) => s.enabled && s.catchUp?.enabled &&
    (nextCatchUpAt === null || t >= nextCatchUpAt);

  /** Apply the current setting to work retained from earlier runs or earlier in this run; false = stop running. */
  async function honourSetting(s) {
    if (!s.enabled) { pending = new Map(); catchUpRoom = 0; return false; }
    if (!s.catchUp?.enabled) {
      // Disabling catch-up withdraws its retained work; a PR that also had an event stays as ordinary event work.
      catchUpRoom = 0;
      pending = new Map([...pending].flatMap(([key, p]) => {
        if (!p.catchUp) return [[key, p]];
        const causes = p.causes.filter((c) => c !== 'catch-up');
        if (!causes.length) return [];
        const next = { ...p, causes };
        delete next.catchUp;
        return [[key, next]];
      }));
    } else if (catchUpRoom > 0 && catchUpCapacity !== null) {
      // A lowered fill depth shrinks the room granted by the last snapshot; a raised one waits for the next snapshot.
      const { capacity } = await readCapacity(s);
      if (capacity < catchUpCapacity) { catchUpRoom = Math.max(0, catchUpRoom - (catchUpCapacity - capacity)); catchUpCapacity = capacity; }
    }
    return true;
  }

  let pauseSince = null;
  /** While a refresh is pending: keep enqueuing on last-good unless the pending change touches enqueue/merge code (bounded pause). */
  function refreshDecision(refresh, change) {
    const cfg = { ...ENQUEUE_ON_EVENT_DEFAULTS.catchUp.refreshPause, ...setting.catchUp?.refreshPause };
    const src = `paths ${setting.sources?.['catchUp.refreshPause.paths'] || 'standard'}, maxPause ${setting.sources?.['catchUp.refreshPause.maxPauseMinutes'] || 'standard'}`;
    const touched = change?.ok === true && Array.isArray(change.paths)
      ? change.paths.filter((p) => cfg.paths.some((prefix) => p === prefix || p.startsWith(prefix))) : null;
    if (touched && !touched.length) {
      pauseSince = null;
      return { go: true, line: `enqueue-on-event: daemon refresh pending (${refresh.reason}) — continuing on last-good: pending change (${change.source || 'unknown source'}) touches none of ${cfg.paths.join(', ')} [${src}]` };
    }
    const why = touched ? `pending change touches ${touched.slice(0, 5).join(', ')}` : `pending diff unreadable (${change?.error || 'unknown'}) — failing closed`;
    pauseSince ??= now();
    // An unreadable diff never expires on this bound (fail closed, as before); overlayRefreshPending's own age bound still applies.
    if (touched && now() - pauseSince >= cfg.maxPauseMinutes * 60_000) {
      return { go: true, line: `enqueue-on-event: WARN daemon refresh pending (${refresh.reason}) — max pause ${cfg.maxPauseMinutes}m exceeded (${why}) — enqueuing on last-good [${src}]` };
    }
    return { go: false, why: `${why}; pause bounded at ${cfg.maxPauseMinutes}m [${src}]` };
  }

  async function runDue({ catchUpOnly = false } = {}) {
    let refreshLogged = false;
    // The pending-change read spawns git per overlay and mayStart() runs per candidate: read it once per run, not per call.
    // A run can last minutes (fast drains), so the read is reused only briefly: a stale "go" must not outlive a newly registered overlay.
    let changeMemo = null;
    const pendingChange = () => {
      const t = now();
      if (changeMemo && t - changeMemo.at < PENDING_CHANGE_MEMO_MS) return changeMemo.value;
      let value;
      try { value = readPendingChange(); } catch (e) { value = { ok: false, error: String(e?.message || e).split('\n')[0] }; }
      changeMemo = { at: t, value };
      return value;
    };
    const mayStart = () => {
      if (!allowed()) return false;
      const refresh = refreshPending();
      if (!refresh.pending) { pauseSince = null; return true; }
      const decision = refreshDecision(refresh, pendingChange());
      if (decision.go) {
        if (!refreshLogged) { log(decision.line); refreshLogged = true; }
        return true;
      }
      if (!refreshLogged) {
        log(`enqueue-on-event: catch-up paused — daemon refresh pending (${refresh.reason}) — ${decision.why} — retrying on next tick`);
        refreshLogged = true;
      }
      return false;
    };
    let s = readSetting();
    if (!await honourSetting(s)) return [];
    if (!defaultBranch) {
      try {
        const branch = execFileSyncImpl('gh', ['repo', 'view', localSlug, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'],
          { cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 });
        if (typeof branch !== 'string' || !branch.trim() || branch.trim() === 'null') throw new Error('default branch unreadable');
        defaultBranch = branch.trim();
        defaultBranchReadAt = now();
      } catch {
        log('enqueue-on-event: default branch unreadable — deferring wakes and catch-up; retrying on next tick');
        return [];
      }
    }
    let catchUpLater = [].values();
    let listedPrs = null;
    let batchingDeferred = false;
    const attempted = new Set();
    const active = new Map();
    const completed = new Set();
    const concurrency = s.catchUp?.concurrency ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.concurrency;
    let catchUpIndex = 0;
    const queueCatchUp = (num) => {
      const key = `${localSlug}#${num}`;
      if (pending.has(key) || activeNums.has(num) || attempted.has(num)) return false;
      pending = new Map(pending).set(key, {
        // Keep the planned priority order through duePending, independently of ready-label churn.
        repo: localSlug, num, firstAt: now() + catchUpIndex++, lastAt: now() - s.debounceSeconds * 1000,
        causes: ['catch-up'], catchUp: true,
      });
      return true;
    };
    const refillCatchUp = () => {
      if ([...pending.values()].filter((p) => p.catchUp).length < catchUpRoom) {
        for (const num of catchUpLater) { if (queueCatchUp(num)) break; }
      }
    };
    if (catchUpDue(s, now()) && mayStart() && ![...pending.values()].some(p => greenEvent(p) && staged(p))) {
      lastCatchUpAt = now();
      nextCatchUpAt = now() + s.catchUp.intervalMinutes * 60_000;
      catchUpRoom = 0; // an unreadable queue cannot authorize retained work
      const result = await readCandidates({ repo: localSlug });
      if (!result.ok) log(`enqueue-on-event: catch-up could not list ready PRs (${result.error}) — retrying in ${s.catchUp.intervalMinutes} min`);
      else {
        catchUpRound++;
        clearSnapshot();
        listingSnapshot = join(tmpdir(), `${snapshotPrefix}-${catchUpRound}.json`);
        if (defaultBranchReadAt !== null) writeRoundSnapshot({ path: listingSnapshot, repo: localSlug,
          defaultBranch, observedAt: defaultBranchReadAt });
        listedPrs = result.prs;
        catchUpMainCiRunId = result.mainCiRunId;
        const listed = new Set(result.prs.filter(p => !p.inQueue).map(p => p.num));
        const liveRounds = s.catchUp?.blockedBackoffRounds ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.blockedBackoffRounds;
        const liveTtlMs = Math.min(CATCH_UP_DECLINE_TTL_MS, missSettings(s).ttlMinutes * 60_000);
        for (const [num, stored] of [...declines]) {
          let held = stored;
          // Current settings win: disabling, zeroing or shortening the existing bounds applies to stored memory too.
          if (!missSettings(s).enabled || !(liveRounds > 0) || !(liveTtlMs > 0)) { declines.delete(num); continue; }
          // A drain code change invalidates remembered declines; unreadable code version fails open.
          const nowCode = codeVersion();
          if (!held.codeVersion || !nowCode || held.codeVersion !== nowCode) { declines.delete(num); continue; }
          if (!(held.ttlMs <= liveTtlMs)) { held = { ...held, ttlMs: liveTtlMs }; declines.set(num, held); }
          const current = result.prs.find(pr => pr.num === num);
          if (!current || !unchangedDecline(current, held, now(), result.mainCiRunId)) {
            // Existing wake backoffs must not mask a dedupe invalidation (including missing evidence).
            declines.delete(num);
            backoff.delete(num);
            missBackoff.delete(num);
          }
          if (!listed.has(num) || now() - held.at >= CATCH_UP_DECLINE_TTL_MS || !(catchUpRound <= held.untilRound)) declines.delete(num);
        }
        for (const num of backoff.keys()) if (!listed.has(num)) backoff.delete(num);
        for (const num of missBackoff.keys()) if (!listed.has(num)) missBackoff.delete(num);
        const { capacity, source } = await readCapacity(s);
        catchUpRoom = Math.max(0, capacity - result.queued);
        catchUpCapacity = capacity;
        const pendingEntries = [...pending.values()];
        const pendingSince = new Map(pendingEntries.map(p => [p.num, p.firstAt]));
        const planAt = now();
        const priorities = await readPriorities();
        const inputs = { ...result, declines, defaultBranch, ...priorities, repo: localSlug, now: planAt,
          order: s.catchUp.order, cleanFirst: s.catchUp.cleanFirst, deprioritize: new Set([...[...missedAt].filter(([num, at]) => misses.has(num) && planAt - at < missSettings(s).ttlMinutes * 60_000).map(([num]) => num)]),
          pendingNums: pendingEntries.map(p => p.num), pendingSince,
          pendingExpiryMinutes: s.catchUp.pendingExpiryMinutes };
        const expiryPlan = planCatchUp({ ...inputs, capacity });
        for (const num of expiryPlan.expired) {
          pending.delete(`${localSlug}#${num}`);
          log(`enqueue-on-event: catch-up: expired pending #${num} after ${(planAt - pendingSince.get(num)) / 60_000}min, retrying`);
        }
        const reserved = [...pending.values()].filter((p) => p.catchUp).length;
        const plan = planCatchUp({ ...inputs, capacity: capacity - reserved });
        const nums = (ps) => ps.map((n) => `#${n}`).join(' ');
        log(`enqueue-on-event: catch-up listed ${result.prs.length} ready-to-merge PR(s), ${result.queued} in the merge queue, room ${Math.max(0, capacity - result.queued)} (capacity ${capacity} from ${source}) — ${plan.run.length ? `fast drain for ${nums(plan.run.map((p) => p.num))} (${s.catchUp.order ?? 'priority-then-first-accept'})` : 'nothing to run'}${plan.skippedUnchanged.length ? `; skipped-unchanged: ${plan.skippedUnchanged.map(p => `#${p.num} (${p.reason.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')})`).join(', ')}` : ''}${plan.later.length ? `; later: ${nums(plan.later)}` : ''}${plan.skipped.length ? `; skipped: ${plan.skipped.map((p) => `#${p.num} ${p.reason}`).join(', ')}` : ''}`);
        for (const skip of plan.skipped) log(`enqueue-on-event: catch-up #${skip.num} — skipped: ${skip.reason}`);
        // Resolve existing BLOCKED/timeout timers before spending room on drains. These are cheap
        // wake checks, not recent enqueue misses: an unchanged timer skips without a child, while
        // changed evidence must still be re-evaluated this round. A global batching hold likewise
        // needs its original probe before any other admission; it applies to every candidate.
        const planned = new Set([...plan.run.map(p => p.num), ...plan.later]);
        const probes = new Set([...backoff.keys()].filter(num => planned.has(num) && !misses.has(num)));
        if (planned.has(batchingRetry)) probes.add(batchingRetry);
        for (const num of probes) queueCatchUp(num);
        for (const { num } of plan.run) queueCatchUp(num);
        catchUpLater = plan.later.filter(num => !probes.has(num)).values();
      }
    }
    const ran = [];
    for (;;) {
      if (stopped || !mayStart()) break;
      if (active.size >= concurrency) { await Promise.race(active.values()); continue; }
      if (ran.length) { // a fast drain takes minutes: honour a setting changed while it ran
        s = readSetting();
        if (!await honourSetting(s)) break;
        if (!s.catchUp?.enabled) catchUpLater = [].values();
      }
      const immediate = [...pending.values()].filter(p => greenEvent(p) && staged(p));
      const [p] = [...immediate, ...duePending(pending, { now: now(), debounceSeconds: s.debounceSeconds, debounceMaxWaitMs: s.debounceMaxWaitMs })]
        .filter((p) => !activeNums.has(p.num) && !attempted.has(p.num) && (!catchUpOnly || p.catchUp) && (!p.catchUp || !batchingDeferred && catchUpRoom > 0));
      if (!p) { if (active.size) { await Promise.race(active.values()); continue; } break; }
      if (!p.catchUp && active.size) { await Promise.race(active.values()); continue; }
      if (p.catchUp && active.size && (s.catchUp?.snapshotFirst ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.snapshotFirst) && listingSnapshot) {
        let published = false;
        try { published = !!readRoundSnapshot({ path: listingSnapshot, repo: p.repo, env, now: now(), requireDefaultBranch: true }); }
        catch { log('enqueue-on-event: round snapshot check threw; keeping catch-up serial'); }
        if (!published) {
          // A writer may publish before it exits. Recheck while it runs; failure/timeout also releases the wait.
          let timer;
          try { await Promise.race([...active.values(), new Promise(resolve => { timer = setTimeout(resolve, 1000); })]); }
          finally { clearTimeout(timer); }
          continue;
        }
      }
      const key = `${p.repo}#${p.num}`;
      const taken = pending.get(key);
      const prefix = `enqueue-on-event: ${p.catchUp ? 'catch-up ' : ''}#${p.num}`;
      const metadata = p.catchUp ? { catchUp: true } : {};
      pending = new Map(pending); pending.delete(key);
      let pr = null;
      try { pr = await readPr({ repo: p.repo, num: p.num }); } catch { pr = null; }
      const signature = prHeadSignature(pr);
      const digest = labelsDigest(pr);
      const heldMiss = missHold(p.num, pr, s);
      const blockedRounds = s.catchUp?.blockedBackoffRounds ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.blockedBackoffRounds;
      const timeoutRounds = s.catchUp?.timeoutBackoffRounds ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.timeoutBackoffRounds;
      const held = backoff.get(p.num);
      const backoffRounds = held?.reason === 'timeout' ? timeoutRounds : blockedRounds;
      if (held && (!backoffRounds || !signature || signature !== held.signature || catchUpRound > held.untilRound
        || held.reason === 'same-head-failed' && (!missSettings(s).enabled || !digest || digest !== held.labelsDigest
          || now() - held.at >= missSettings(s).ttlMinutes * 60_000))) backoff.delete(p.num);
      if (pr && (pr.state && pr.state !== 'OPEN' || !pr.labels?.some(l => l?.name === READY_LABEL))) backoff.delete(p.num);
      const stagedGreen = greenEvent(p) && staged(p);
      const hold = pr ? catchUpSkipReason(pr, defaultBranch) : null;
      const w = hold ? { wake: false, reason: hold } : stagedGreen && pr?.state === 'OPEN' && !pr.isDraft
        && pr.labels?.some(l => l?.name === READY_LABEL) ? { wake: true } : wakeWorthy(pr, defaultBranch);
      if (!w.wake) {
        log(`${prefix} ${taken.causes.join(', ')} — not woken: ${w.reason}`);
        ran.push({ ...metadata, num: p.num, code: null, what: `not woken: ${w.reason}`, outcome: 'skipped' });
        // A skipped wake used no queue space: try the next candidate in priority order.
        if (p.catchUp) refillCatchUp();
        continue;
      }
      if (!mayStart()) { pending = new Map(pending).set(key, taken); break; } // the window closed during the read
      // An event folded into retained catch-up work is new information too.
      const blocked = p.catchUp && taken.causes.every(c => c === 'catch-up') && backoff.get(p.num);
      if (blocked) {
        const left = Math.min(blocked.rounds, blocked.untilRound - catchUpRound + 1);
        const what = `backed off: ${blocked.reason === 'timeout' ? 'fast drain TIMED OUT' : blocked.reason === 'same-head-failed' ? 'mq-same-head-failed' : 'BLOCKED'} at head ${pr.headRefOid.slice(0, 9)} (${left} of ${blocked.rounds} catch-up(s) left; retried sooner if its head or checks change${blocked.reason === 'same-head-failed' ? ', labels change or TTL expires' : ''})`;
        log(`${prefix} — ${what}`);
        ran.push({ ...metadata, num: p.num, code: null, what, outcome: 'skipped' });
        refillCatchUp();
        continue;
      }
      if (p.catchUp && taken.causes.every(c => c === 'catch-up') && heldMiss) {
        const what = `miss-backoff: skipped (reason ${heldMiss.reason.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}) until head/labels change or TTL`;
        if (!heldMiss.logged) { log(`${prefix} — ${what}`); heldMiss.logged = true; }
        ran.push({ ...metadata, num: p.num, code: null, what, outcome: 'skipped' });
        refillCatchUp();
        continue;
      }
      if (p.catchUp) {
        // Keep the round attempt budget AND re-check live room, reserving space for siblings.
        let depth;
        try { depth = await readQueueDepth({ repo: localSlug }); } catch { depth = null; }
        const { capacity } = await readCapacity(s);
        if (depth?.ok && depth.queuedNums?.includes(p.num)) {
          missBackoff.delete(p.num);
          ran.push({ ...metadata, num: p.num, code: null, what: 'not woken: already queued', outcome: 'skipped' });
          refillCatchUp();
          continue;
        }
        if (stopped || !mayStart() || batchingDeferred || !depth?.ok || capacity - depth.queued - active.size <= 0) {
          if (!batchingDeferred) pending = new Map(pending).set(key, taken);
          break;
        }
      }
      attempted.add(p.num);
      activeNums.add(p.num);
      const startedAt = now();
      // Catch-up passes the round path even without a green event: the catch-up flag selects the shared lean-context path.
      const args = fastDrainArgs({ scriptRoot: scriptRoot(), num: p.num, listingSnapshot: p.catchUp ? listingSnapshot : null });
      if (greenEvent(p)) args.push('--from-green-event');
      if (p.catchUp) catchUpRoom--; // keep the bound across ticks and window closures; unknown results consume room
      log(`${prefix} ${taken.causes.join(', ')} — running the drain's single-PR fast drain ${Math.round((startedAt - taken.lastAt) / 1000)}s after the last event`);
      const finish = async () => {
        let ownChild;
        const childTimeoutMs = timeoutMs ?? (s.timeoutSeconds ?? ENQUEUE_ON_EVENT_DEFAULTS.timeoutSeconds) * 1000;
        const r = await runChild({ args, cwd, env, spawnImpl, timeoutMs: childTimeoutMs, onChild: (c) => { ownChild = c; children.add(c); } });
        children.delete(ownChild);
        const exitFailed = !r.timedOut && r.code !== 0;
        // A failed child cannot supply success or permanent-decline evidence.
        const json = exitFailed ? null : lastJsonLine(r.stdout);
        const diagnostic = `exit ${r.code ?? 'none'}, ${r.stderrBytes}B stderr, class=${r.errorClass}${r.code !== 0 && r.stderrFirstLine ? `, first error: ${r.stderrFirstLine}` : ''}`;
        const spawnFailed = r.errorClass === 'spawn-error';
        let what = r.timedOut ? `timed out after ${childTimeoutMs / 1000}s with no JSON result` : spawnFailed ? `could not run (${diagnostic})` : summarizeFastDrain(json, p.num);
        const summary = what;
        if (!r.timedOut && !spawnFailed && (r.code !== 0 || !json)) what += ` (${diagnostic})`;
        // Recheck at completion: an event-bypassed hold may expire while the child runs.
        const previous = missHold(p.num, pr, s);
        missBackoff.delete(p.num);
        const enqueueOutcome = Array.isArray(json?.enqueueOutcomes) ? json.enqueueOutcomes.find(x => Number(x?.num) === p.num) : null;
        // Only an explicitly classified enqueue outcome authorizes a hold.
        // Unclassified revalidation aborts can be transient and must retry next catch-up.
        const holdEligible = enqueueOutcome?.outcome === 'not-enqueued' && isMissBackoffHoldEligible(enqueueOutcome.kind);
        if (missSettings(s).enabled && holdEligible && summary.startsWith('not enqueued:') && typeof pr?.headRefOid === 'string' && pr.headRefOid && digest) {
          const reason = summary.slice('not enqueued:'.length).trim();
          missBackoff.set(p.num, { pr: p.num, headSha: pr.headRefOid, labelsDigest: digest, reason, at: now(), codeVersion: codeVersion(),
            logged: previous?.reason === reason && previous.logged === true });
        }
        if (!spawnFailed && (summary.startsWith('passed every drain gate — enqueued') || summary.startsWith('not listed'))) backoff.delete(p.num);
        // The kind alone also represents missing evidence. Require an affirmative failure reason,
        // checking the internal full reason so unreadable/incomplete
        // evidence always retries. This changes retry timing only; the drain still owns admission.
        if (backoff.get(p.num)?.reason === 'same-head-failed') backoff.delete(p.num);
        if (!spawnFailed && !r.timedOut && missSettings(s).enabled && blockedRounds > 0 && signature && digest
          && enqueueOutcome?.outcome === 'not-enqueued' && enqueueOutcome.kind === 'mq-same-head-failed'
          && summary.startsWith('not enqueued:') && typeof enqueueOutcome.reason === 'string'
          && /same[- ]head.*failed|failed_checks/i.test(enqueueOutcome.reason)
          && !/unreadable|incomplete/i.test(`${summary} ${enqueueOutcome.reason}`)) {
          backoff.set(p.num, { signature, labelsDigest: digest, at: now(), rounds: blockedRounds,
            untilRound: catchUpRound + blockedRounds, reason: 'same-head-failed' });
        }
        if (p.catchUp && !spawnFailed && blockedRounds > 0 && signature && summary.startsWith('skipped:') && /merge state BLOCKED|merge-gate hold/.test(summary)) {
          // A listing consumes a round even if capacity/window holds this PR until a later tick.
          backoff.set(p.num, { signature, rounds: blockedRounds, untilRound: catchUpRound + blockedRounds, reason: 'blocked' });
        }
        if (p.catchUp && r.timedOut && timeoutRounds > 0 && signature) {
          backoff.set(p.num, { signature, rounds: timeoutRounds, untilRound: catchUpRound + timeoutRounds, reason: 'timeout' });
        }
        let verified = null;
        let missed = what.startsWith('not enqueued:');
        if (what.startsWith('passed every drain gate — enqueued')) {
          let membership;
          try { membership = await readMembership({ repo: p.repo, num: p.num }); }
          catch (e) { membership = { ok: false, error: String(e?.message || e).split('\n')[0] }; }
          if (!membership?.ok) what += ' (unverified: membership unreadable)';
          else if (membership.inQueue) {
            verified = true;
            completed.add(p.num);
            misses.delete(p.num);
            // A wake that arrived during this run is satisfied: the PR is in the queue.
            if (pending.has(key)) { pending = new Map(pending); pending.delete(key); }
            what += ` (verified: isInMergeQueue=true${membership.entry?.position != null ? `, position ${membership.entry.position}` : ''}${membership.entry?.state ? `, state ${membership.entry.state}` : ''})`;
          } else {
            verified = false;
            missed = true;
            what = `NOT enqueued: the fast drain claimed enqueued but GitHub isInMergeQueue=false (${diagnostic}) — retrying on the next catch-up`;
          }
        }
        if (missed) {
          const count = (misses.get(p.num) || 0) + 1;
          misses.set(p.num, count);
          missedAt.set(p.num, now());
          const threshold = s.catchUp?.missSmellAfter ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.missSmellAfter;
          if (count % threshold === 0) log(`enqueue-on-event: SMELL enqueue-not-entering — #${p.num} missed the merge queue ${count} catch-up(s) in a row (last: ${what}); check the fast drain's enqueueOutcomes / adaptive batching state`);
        }
        if (p.catchUp && summary.startsWith('not enqueued: batching-deferred:')) {
          batchingRetry = p.num;
          batchingDeferred = true;
          let dropped = 0;
          pending = new Map(pending);
          for (const [key, entry] of pending) if (entry.catchUp) { pending.delete(key); dropped++; }
          log(`enqueue-on-event: catch-up stopping this round — batching deferred #${p.num}; ${dropped} PR(s) retried at the next catch-up`);
        } else if (p.catchUp && !r.timedOut && !spawnFailed && fastDrainUsedNoRoom(json, p.num)) {
          catchUpRoom++;
          refillCatchUp();
        }
        if (batchingRetry === p.num && !summary.startsWith('not enqueued: batching-deferred:')) batchingRetry = null;
        const outcome = fastDrainOutcome({ summary: what, timedOut: r.timedOut, error: spawnFailed || exitFailed });
        declines.delete(p.num); // every actual outcome replaces the previous one, including success/error
        // Allowlist: only affirmative, head-bound declines are remembered. Transient, infrastructure
        // and unknown kinds (batching-deferred, merge-lock-held, live-state-unreadable, ...) always retry.
        const declineReason = outcome === 'timeout' || outcome === 'error' ? null
          : enqueueOutcome?.kind ? (CATCH_UP_DECLINE_DEDUPE_KINDS.has(enqueueOutcome.kind)
            // mq-same-head-failed also stands for missing evidence: require the affirmative-failure guard.
            && (enqueueOutcome.kind !== 'mq-same-head-failed' || (typeof enqueueOutcome.reason === 'string'
              && /same[- ]head.*failed|failed_checks/i.test(enqueueOutcome.reason)
              && !/unreadable|incomplete/i.test(`${summary} ${enqueueOutcome.reason}`)))
            ? enqueueOutcome.kind : null)
            : null; // untyped skips (e.g. BLOCKED) keep only their existing round-limited backoff
        // Dedupe never outlives the existing same-head-failed bounds (blockedBackoffRounds, missBackoff TTL); 60 min is the ceiling.
        const declineRounds = s.catchUp?.blockedBackoffRounds ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.blockedBackoffRounds;
        if (['not-enqueued', 'skipped', 'refused'].includes(outcome) && declineReason && missSettings(s).enabled && declineRounds > 0) {
          const listed = listedPrs?.find(candidate => candidate.num === p.num);
          // Never associate a result with a different head/label snapshot from the listing.
          if (listed?.headRefOid === pr?.headRefOid && listed?.labelsDigest === digest) {
            declines.set(p.num, { headSha: pr.headRefOid, labelsDigest: digest,
              checksDigest: listed.checksDigest, mainCiRunId: catchUpMainCiRunId,
              reason: declineReason, codeVersion: codeVersion(), ttlMs: Math.min(CATCH_UP_DECLINE_TTL_MS, missSettings(s).ttlMinutes * 60_000), untilRound: catchUpRound + declineRounds,
              at: startedAt }); // checks completed during the child must cause a retry too
          }
        }
        log(`${prefix} fast drain ${diagnostic} in ${Math.round((now() - startedAt) / 1000)}s — ${what} [outcome=${outcome}]${r.passTimings ? ` · phases: ${r.passTimings}` : ''}`);
        ran.push({ ...metadata, num: p.num, code: r.code, what, verified, outcome });
      };
      const task = finish().catch(e => {
        missBackoff.delete(p.num);
        const what = 'could not finish (class=unknown)';
        log(`${prefix} — ${what}`);
        ran.push({ ...metadata, num: p.num, code: null, what, outcome: 'error' });
      }).finally(() => { active.delete(p.num); activeNums.delete(p.num); });
      active.set(p.num, task);
      if (!p.catchUp || concurrency === 1) await task; // retained serial path
    }
    await Promise.allSettled(active.values());
    if (listedPrs) {
      let busy = false;
      if (!batchingDeferred) {
        let depth;
        try { depth = await readQueueDepth({ repo: localSlug }); } catch { depth = null; }
        const { capacity } = await readCapacity(s);
        if (depth?.ok) for (const num of depth.queuedNums || []) missBackoff.delete(num);
        if (depth?.ok && capacity > depth.queued) {
          for (const p of listedPrs) {
            if (p.isDraft || p.inQueue || (depth.queuedNums ? depth.queuedNums.includes(p.num) : completed.has(p.num))) continue;
            if (unchangedDecline(p, declines.get(p.num), now(), catchUpMainCiRunId)) continue;
            let pr;
            try { pr = await readPr({ repo: localSlug, num: p.num }); } catch { continue; }
            const held = backoff.get(p.num);
            if (pr && wakeWorthy(pr, defaultBranch).wake && !(held && catchUpRound <= held.untilRound && held.signature === prHeadSignature(pr)) && !missHold(p.num, pr, s)) { busy = true; break; }
          }
        }
      }
      const delay = busy ? (s.catchUp.busyIntervalSeconds ?? ENQUEUE_ON_EVENT_DEFAULTS.catchUp.busyIntervalSeconds) * 1000 : s.catchUp.intervalMinutes * 60_000;
      nextCatchUpAt = now() + delay;
      log(`enqueue-on-event: catch-up next round in ${delay / 1000}s (${busy ? 'room and runnable PRs remain' : 'nothing runnable'})`);
    }
    return ran;
  }

  function startRun(options, previous = null) {
    const promise = (previous ? previous.then(() => runDue(options), () => runDue(options)) : runDue(options))
      .finally(() => { if (running === promise) running = null; });
    running = promise;
    runningCatchUpOnly = options.catchUpOnly === true;
    return promise;
  }

  return {
    /** Fold one `consumer.pollOnce()` result in. */
    notePoll(r) {
      // Marks carry neither required-context identity nor head SHA. An optional or stale
      // failure cannot withdraw a green wake; the drain re-reads current required checks.
      // A wake for a PR whose fast drain is running stays pending: the run loop never starts a second
      // drain for an active PR, and the next tick re-wakes it unless that run verified the enqueue.
      if (r?.ok !== false && Array.isArray(r?.marked) && r.marked.length) {
        // Every local PR event invalidates memory, even if it cannot queue an immediate wake.
        for (const mark of r.marked) {
          const key = parseMarkKey(mark?.key);
          if (!key || key.repo !== String(localSlug ?? '').toLowerCase()) continue;
          // Only a PR holding a remembered decline loses its wake backoffs; untyped BLOCKED backoffs stay.
          if (declines.delete(key.num)) { backoff.delete(key.num); missBackoff.delete(key.num); }
        }
        pending = notePending(pending, r.marked, { localSlug, now: now() });
      }
    },
    /** Run due PRs now (bounded catch-up concurrency; serial events) if enabled and allowed; a no-op while a tick is already running. */
    tick() { return running && !runningCatchUpOnly ? running : startRun({}, running); },
    /** Serialize a catch-up-only opportunity after any in-flight run. */
    catchUp() { return startRun({ catchUpOnly: true }, running); },
    /** Resolves when no fast drain is in flight (call before a full pass or a clone refresh). */
    idle() { return running ? running.then(() => undefined, () => undefined) : Promise.resolve(); },
    /** Stop the in-flight fast drain (the daemon calls this on its own exit, like it stops its pass child). */
    kill() { stopped = true; if (running) running.then(clearSnapshot, clearSnapshot); else clearSnapshot(); for (const child of children) { try { child.kill('SIGTERM'); } catch { /* gone */ } } },
    misses: () => new Map(misses),
    blocked: () => new Map(backoff),
    missBackoff: () => new Map([...missBackoff].map(([num, entry]) => [num, { ...entry }])),
    pending: () => [...pending.values()],
    setting: () => setting,
    lastCatchUpAt: () => lastCatchUpAt,
  };
}

// ── CLI: a foreground watch over the live feed (operator check / live proof) ─────────────────────────────────────
// node scripts/lib/enqueue-on-event.mjs watch --minutes=N   (needs WE_PR_EVENTS_URL + WE_PR_EVENTS_TOKEN_FILE; runs
// the fast drain from the current checkout, which must be a clean WE clone on main). Its own feed role, so it never
// moves the drain daemon's cursor.
async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd !== 'watch') { console.log('usage: node scripts/lib/enqueue-on-event.mjs watch [--minutes=N]'); process.exitCode = 2; return; }
  const minutes = Number((rest.find((a) => a.startsWith('--minutes=')) || '--minutes=10').slice(10)) || 10;
  const { createFeedConsumerFromEnv } = await import('./pr-event-feed.mjs');
  const { localRepoSlug } = await import('../readiness/drain-lock.mjs');
  const { consumer, reason } = createFeedConsumerFromEnv({ role: 'enqueue-on-event-watch', log: { error: (m) => console.error(m) } });
  if (!consumer) { console.error(`enqueue-on-event: ${reason}`); process.exitCode = 1; return; }
  const cwd = process.cwd();
  const end = Date.now() + minutes * 60_000;
  const h = createEnqueueOnEvent({ cwd, localSlug: localRepoSlug({ cwd }), allowed: () => Date.now() < end, log: (m) => console.error(`${new Date().toISOString()} ${m}`) });
  while (Date.now() < end) {
    const r = await consumer.pollOnce();
    const eligible = (r.marked || []).filter((m) => isEligibleCause(m.cause));
    if (eligible.length) console.error(`${new Date().toISOString()} enqueue-on-event: feed ${eligible.map((m) => `${m.key} ${m.cause}`).join('; ')}`);
    h.notePoll(r);
    await h.tick();
    await new Promise((res) => { setTimeout(res, 5_000); });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exitCode = 1; });
}
