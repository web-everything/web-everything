import { readFileSync } from 'node:fs';
import { cascadePolicy } from './policy-cascade.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const BUILT_IN_VERIFY_SETTINGS = Object.freeze({
  // Shared greens soak in shadow mode until explicitly enabled by policy.
  sharedGreenReuse: false,
  relatedMode: 'all', testTimeoutFactor: 3, standards: 'always', phaseAdmission: true, fastTargets: 5,
  // #66 — a dispatched child recognizes the requester's default gate under any declared settings variant.
  matchRequestVariants: true,
  // #65 — which in-flight gates a newer request may kill: 'newer' (a different sha, tree or gate; never an
  // identical re-request), 'never', or 'any' (the old behaviour: every re-stamp kills).
  supersede: 'newer',
  // #65 — on a daemon SIGTERM: 'adopt' leaves running gates alive for the successor, 'kill' is the old teardown.
  restartInFlight: 'adopt',
  // 75b — a red test phase still runs the scan and standards phases (only an infrastructure failure stops early),
  // so one run shows every problem. A tightening: it never turns a red green.
  runAllPhases: true,
  // 75c — failing test files outside the diff are re-run once, alone, before the gate is declared red:
  // 'untouched' (any failure kind, at most 3 files), 'timeouts' (only timeout failures), 'off'.
  // A pass alone is recorded on the marker as `isolatedRetry: 'flaky-outside-diff'`; CI still runs the full suite.
  isolatedRetry: 'untouched',
  // Retry only failed files (including edited files), at most three per phase. 0 preserves isolatedRetry rules.
  retryFailed: 1,
  // #5128 — over this many related tests (any import depth), run only tests within `relatedDepth` import hops (never
  // fewer than the direct importers) and mark the run `selection-truncated`. 0 = off (plain `vitest related`).
  relatedMaxTests: 0,
  // Explicit-file selections shard at this threshold; zero disables sharding.
  shardMinTests: 24, shardSize: 12, shardParallel: 3,
  relatedDepth: 2,
  // #99 — guard/contract/repo-scan test files the default gate ALWAYS runs, whatever the related selection picked
  // (they read the whole repo, import nothing the diff touches, and so were the CI-only reds). Repo-relative paths;
  // missing files are skipped (a sibling checkout). A tightening only: CI is unchanged.
  alwaysRunTests: [],
  // A PR whose diff is card-only (exactly CI's `scripts/ci-card-only.mjs` definition) skips the local gate and records a
  // green marker saying so; CI still runs its full check:standards on it and stays the merge authority. Off by
  // built-in (other checkouts keep the full gate); `verify-settings.json` turns it on for this repo.
  skipLocalForCardOnly: false,
  // #5466 — the revert-red check on a fix push (ruling P6): revert the fix's source changes, keep its tests, and require
  // the tests it added or changed to go red. 'off' (today's behaviour) runs nothing; 'warn' records the result on the
  // marker and the log and does not change the verdict; 'enforce' turns a non-discriminating or execution-unproven result red (a structural unproven — new source kept, partial revert, test that cannot load without the fix — is recorded only).
  // In every mode a revert whose restore fails is red: the tree is no longer the verified commit.
  revertRed: 'off',
  // RECORDED ONLY (nothing branches on it): when the current mode started (YYYY-MM-DD), stamped on every result so the
  // 3-day warn window's counts can be read from the log when the enforce switch is argued.
  revertRedSince: null,
  // Over this many tests + reverted files, the check records `skipped: too-large` instead of running.
  revertRedMaxFiles: 40,
  // #xgqwuq5 — which diff a fix round's default gate selects from. 'pr' = the whole PR (working tree vs the merge-base
  // with origin/main, today's behaviour). 'since-last-green' = only `<last green sha>..HEAD` when an earlier commit of
  // this PR has a clean-tree default-gate green in the green ledger AND that range holds only the PR's own commits (an
  // ancestor of HEAD, no merge commits, merge-base with origin/main unchanged); anything else falls back to 'pr'.
  // CI still runs the full required suite; the merge gate and the exact-HEAD marker binding are unchanged.
  // The ledger lives at `<coordination root>/verify-green/<sha>.json` (override: WE_VERIFY_GREEN_LEDGER_DIR).
  selection: 'since-last-green',
  // Hard wall-clock ceiling for ONE gate phase child (vitest / scan / standards / isolated retry). On expiry
  // verify-lane kills the phase's whole process tree and records an infrastructure timeout (never a pass), so a
  // hung run cannot hold a heavy slot for hours (2026-10-20: a 454-file vitest run sat idle 8h42m). Admission
  // waits do not count: the timer starts once the phase holds its slot. 30 min sits above the p99 whole-gate
  // hold (22.6 min under load). Full-fallback sizing: docs/agent/platform-decisions.md#local-gate-never-full-suite-by-default.
  phaseTimeoutMs: 30 * 60_000,
  phaseBudgetPerTestMs: 3_000,
  phaseBudgetCapMs: 120 * 60_000,
  // How often verify-lane refreshes the heavy-admission slot it holds while the gate runs. Capped at half the
  // 60-min slot lease (ADMISSION_LEASE_MINUTES), so a live gate always beats before its lease can expire.
  slotHeartbeatMs: 5 * 60_000,
});

/** Use the WE root RUNNING verify-lane, never the target lane REPO or cwd:
 * a lane being verified must not be able to weaken its own gate. */
export function defaultVerifySettingsPath() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../verify-settings.json');
}

const rules = {
  sharedGreenReuse: value => typeof value === 'boolean',
  shardMinTests: value => Number.isSafeInteger(value) && value >= 0,
  shardSize: value => Number.isSafeInteger(value) && value >= 1,
  shardParallel: value => Number.isSafeInteger(value) && value >= 1,
  relatedMode: value => ['all', 'import-only'].includes(value),
  testTimeoutFactor: value => typeof value === 'number' && Number.isFinite(value) && value >= 1,
  standards: value => ['always', 'auto', 'ci-only'].includes(value),
  phaseAdmission: value => typeof value === 'boolean',
  fastTargets: value => Number.isSafeInteger(value) && value >= 0,
  matchRequestVariants: value => typeof value === 'boolean',
  supersede: value => ['newer', 'never', 'any'].includes(value),
  restartInFlight: value => ['adopt', 'kill'].includes(value),
  runAllPhases: value => typeof value === 'boolean',
  retryFailed: value => Number.isSafeInteger(value) && value >= 0 && value <= 10,
  isolatedRetry: value => ['untouched', 'timeouts', 'off'].includes(value),
  relatedMaxTests: value => Number.isSafeInteger(value) && value >= 0,
  relatedDepth: value => Number.isSafeInteger(value) && value >= 1,
  skipLocalForCardOnly: value => typeof value === 'boolean',
  revertRed: value => ['off', 'warn', 'enforce'].includes(value),
  revertRedSince: value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)),
  revertRedMaxFiles: value => Number.isSafeInteger(value) && value >= 1 && value <= 200,
  selection: value => ['since-last-green', 'pr'].includes(value),
  phaseTimeoutMs: value => Number.isSafeInteger(value) && value >= 1_000 && value <= 6 * 60 * 60_000,
  phaseBudgetPerTestMs: value => Number.isSafeInteger(value) && value >= 0 && value <= 60_000,
  phaseBudgetCapMs: value => Number.isSafeInteger(value) && value >= 1_000 && value <= 21_600_000,
  slotHeartbeatMs: value => Number.isSafeInteger(value) && value >= 1_000 && value <= 30 * 60_000,
  alwaysRunTests: value => Array.isArray(value) && value.length <= 50
    // Each entry becomes a vitest file argument: it must start with a word character (never `-`, so `-u` / `--bail`
    // cannot become a vitest option), be a test file, and stay inside the repo.
    && value.every(f => typeof f === 'string' && /^(?:\.\/)?[\w@][\w./@-]*\.test\.[cm]?[jt]sx?$/.test(f) && !f.split('/').includes('..')),
};
const envKeys = {
  sharedGreenReuse: 'WE_VERIFY_SHARED_GREEN_REUSE',
  shardMinTests: 'WE_VERIFY_SHARD_MIN_TESTS', shardSize: 'WE_VERIFY_SHARD_SIZE', shardParallel: 'WE_VERIFY_SHARD_PARALLEL',
  relatedMode: 'WE_VERIFY_RELATED', testTimeoutFactor: 'WE_VERIFY_TEST_TIMEOUT_FACTOR',
  standards: 'WE_VERIFY_STANDARDS', phaseAdmission: 'WE_VERIFY_PHASE_ADMISSION', fastTargets: 'WE_VERIFY_FAST_TARGETS',
  matchRequestVariants: 'WE_VERIFY_MATCH_REQUEST_VARIANTS', supersede: 'WE_VERIFY_SUPERSEDE',
  restartInFlight: 'WE_VERIFY_RESTART_IN_FLIGHT',
  runAllPhases: 'WE_VERIFY_RUN_ALL_PHASES', isolatedRetry: 'WE_VERIFY_ISOLATED_RETRY', retryFailed: 'WE_VERIFY_RETRY_FAILED',
  relatedMaxTests: 'WE_VERIFY_RELATED_MAX_TESTS', relatedDepth: 'WE_VERIFY_RELATED_DEPTH',
  alwaysRunTests: 'WE_VERIFY_ALWAYS_RUN_TESTS', skipLocalForCardOnly: 'WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY',
  revertRed: 'WE_VERIFY_REVERT_RED', revertRedSince: 'WE_VERIFY_REVERT_RED_SINCE', revertRedMaxFiles: 'WE_VERIFY_REVERT_RED_MAX_FILES',
  selection: 'WE_VERIFY_SELECTION', phaseTimeoutMs: 'WE_VERIFY_PHASE_TIMEOUT_MS', slotHeartbeatMs: 'WE_VERIFY_SLOT_HEARTBEAT_MS',
  phaseBudgetPerTestMs: 'WE_VERIFY_PHASE_BUDGET_PER_TEST_MS', phaseBudgetCapMs: 'WE_VERIFY_PHASE_BUDGET_CAP_MS',
};
const booleanKeys = new Set(['sharedGreenReuse', 'phaseAdmission', 'matchRequestVariants', 'runAllPhases', 'skipLocalForCardOnly']);
// Preserve which keys survived validation without adding configuration keys to the file shape.
const fileKeys = new WeakMap();

// Empty guard overrides inherit the configured policy. Use the same normalization
// when loading the cascade and resolving values so provenance agrees with the gate.
function verifyEnvValue(key, env) {
  const value = env?.[envKeys[key]];
  return key === 'alwaysRunTests' && typeof value === 'string' && value.trim() === ''
    ? undefined : value;
}

/** Normalize each key independently; malformed/missing keys keep the safe built-in value. */
export function validateVerifySettings(raw) {
  const config = { ...BUILT_IN_VERIFY_SETTINGS };
  const valid = new Set();
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, check] of Object.entries(rules)) {
      if (Object.hasOwn(raw, key) && check(raw[key]) && (!fileKeys.has(raw) || fileKeys.get(raw).has(key))) {
        config[key] = raw[key];
        valid.add(key);
      }
    }
  }
  fileKeys.set(config, valid);
  return Object.freeze(config);
}

/** The file is the tool layer over the team's platform preference `verify` (shared policy cascade,
 *  we:scripts/lib/policy-cascade.mjs): a key the file leaves unset takes the platform value. */
export function loadVerifySettingsFile(path = defaultVerifySettingsPath(), { env = process.env } = {}) {
  let tool;
  try { tool = JSON.parse(readFileSync(path, 'utf8')); } catch { tool = undefined; }
  const c = cascadePolicy('verify', tool, { env, standard: BUILT_IN_VERIFY_SETTINGS,
    envValues: Object.fromEntries(Object.keys(envKeys).map(k => [k, verifyEnvValue(k, env) || undefined])) });
  return validateVerifySettings(c.layered ?? null);
}

/** Environment overrides are per-key; invalid overrides retain the file/default value. */
export function resolveVerifySettings({ fileConfig, env = {} } = {}) {
  const validated = validateVerifySettings(fileConfig);
  const values = { ...validated };
  const sources = {};
  for (const [key, check] of Object.entries(rules)) {
    sources[key] = fileKeys.get(validated).has(key) ? 'file' : 'default';
    let value = verifyEnvValue(key, env);
    if (booleanKeys.has(key)) value = value === '0' ? false : value === '1' ? true : undefined;
    else if (['retryFailed', 'shardMinTests', 'shardSize', 'shardParallel', 'testTimeoutFactor', 'fastTargets', 'relatedMaxTests', 'relatedDepth', 'revertRedMaxFiles', 'phaseTimeoutMs', 'slotHeartbeatMs', 'phaseBudgetPerTestMs', 'phaseBudgetCapMs'].includes(key)) {
      value = value != null && String(value).trim() !== '' ? Number(value) : undefined;
    }
    else if (key === 'alwaysRunTests') {
      // Blank overrides inherit policy and provenance; an explicit validated file [] disables guards.
      // Keep empty comma-list entries so malformed lists fail validation instead of dropping guards.
      value = typeof value === 'string' ? value.split(',').map(f => f.trim()) : undefined;
    }
    if (check(value)) {
      values[key] = value;
      sources[key] = 'env';
    }
  }
  return { values, sources };
}

/** The bounded floor and its own provenance are used by every non-main call. */
export function phaseBudgetFloor({ values, sources }) {
  return { ms: Math.min(values.phaseTimeoutMs, values.phaseBudgetCapMs),
    source: sources.phaseTimeoutMs + (values.phaseTimeoutMs > values.phaseBudgetCapMs ? '-capped' : '') };
}

/** Plan only above the cap, within one admitted slot's CPU share. Null preserves Vitest's default. */
export function planWorkers({ needMs, capMs, cpus, admissionCap, env = {} }) {
  if (!Number.isFinite(needMs) || !Number.isFinite(capMs) || capMs <= 0 || needMs <= capMs
      || !Number.isSafeInteger(cpus) || cpus < 1 || !Number.isSafeInteger(admissionCap) || admissionCap < 1) return null;
  const workers = Math.min(Math.floor(cpus / admissionCap), 4 * Math.ceil(needMs / capMs), 256, env.CI === 'true' ? 8 : 256);
  return workers > 4 ? workers : null;
}

/** Pure PHASE-BUDGET-1 decision; no git, host or environment reads. */
export function resolvePhaseBudget({ values, sources, fullFallback, countResult, cpus, admissionCap, env = {} }) {
  const floor = phaseBudgetFloor({ values, sources });
  const budget = { ms: floor.ms, source: 'flat', reason: null, testCount: null, needMs: null,
    floorMs: floor.ms, capMs: values.phaseBudgetCapMs, workers: null };
  if (sources.phaseTimeoutMs === 'env') return { ...budget, source: floor.source };
  if (!fullFallback) return { ...budget, reason: 'not-full-fallback' };
  if (values.phaseBudgetPerTestMs === 0) return { ...budget, reason: 'sizing-off' };
  if (!countResult?.ok) return { ...budget, reason: countResult?.reason === 'count-invalid' ? 'count-invalid' : 'count-unreadable' };
  const count = countResult.count;
  if (!Number.isSafeInteger(count) || count < 1 || count > 100_000) return { ...budget, reason: 'count-invalid' };
  const needMs = count * values.phaseBudgetPerTestMs;
  return { ...budget, testCount: count, needMs,
    ms: Math.min(budget.capMs, Math.max(floor.ms, needMs)),
    source: needMs <= floor.ms ? 'flat-floor' : needMs <= budget.capMs ? 'sized' : 'sized-capped',
    workers: planWorkers({ needMs, capMs: budget.capMs, cpus, admissionCap, env }) };
}

export const BUDGET_LINE_PREFIX = 'verify-lane: vitest phase budget ';
const BUDGET_SOURCES = ['sized', 'sized-capped', 'flat-floor', 'flat', 'env', 'env-capped', 'file-capped', 'default-capped'];
const BUDGET_REASONS = ['count-unreadable', 'count-invalid', 'sizing-off', 'not-full-fallback'];
const EXTENDING_SOURCES = new Set(['sized', 'sized-capped', 'env', 'env-capped']);

/** Complete line including newline; a null field always prints as '-'. */
export function formatBudgetLine(budget, nonceSuffix) {
  const field = value => value ?? '-';
  return `${BUDGET_LINE_PREFIX}${budget.ms}ms (source=${budget.source}; reason=${field(budget.reason)}; tests=${field(budget.testCount)}; needMs=${field(budget.needMs)}; floorMs=${budget.floorMs}; capMs=${budget.capMs}; workers=${field(budget.workers)})${nonceSuffix}\n`;
}

/** Parsing is independent of eligibility. Unauthenticated, incomplete or malformed lines prove nothing. */
export function parseBudgetLine(line, nonceSuffix) {
  if (typeof line !== 'string' || !nonceSuffix || !line.endsWith(`${nonceSuffix}\n`)) return null;
  const body = line.slice(0, -nonceSuffix.length - 1);
  const match = /^verify-lane: vitest phase budget (\d+)ms \(source=([a-z-]+); reason=([a-z-]+); tests=(\d+|-); needMs=(\d+|-); floorMs=(\d+); capMs=(\d+); workers=(\d+|-)\)$/.exec(body);
  if (!match || match[0] !== body) return null;
  const [, msText, source, reasonText, testsText, needText, floorText, capText, workersText] = match;
  const integer = (text, min, max) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) >= min && Number(text) <= max;
  if (!integer(msText, 1000, 21600000) || !integer(floorText, 1000, 21600000) || !integer(capText, 1000, 21600000)
      || !BUDGET_SOURCES.includes(source) || (reasonText !== '-' && !BUDGET_REASONS.includes(reasonText))
      || (testsText !== '-' && !integer(testsText, 1, 100000)) || (needText !== '-' && !integer(needText, 0, 6000000000))
      || (workersText !== '-' && !integer(workersText, 5, 256))) return null;
  const b = { ms: Number(msText), source, reason: reasonText === '-' ? null : reasonText,
    testCount: testsText === '-' ? null : Number(testsText), needMs: needText === '-' ? null : Number(needText),
    floorMs: Number(floorText), capMs: Number(capText), workers: workersText === '-' ? null : Number(workersText) };
  if (b.floorMs > b.capMs || b.ms > b.capMs
      || (source === 'sized' && (b.testCount === null || b.ms !== b.needMs))
      || (source === 'sized-capped' && (b.testCount === null || b.ms !== b.capMs || b.needMs === null || b.needMs <= b.capMs))
      || (source === 'flat' && b.reason === null)) return null;
  return b;
}

/** Dispatch consumes the announced value without re-deriving its count or worker plan. */
export function gateCeilingFor(budget, baseMs, env = {}) {
  // The resolved explicit dispatch timeout is absolute; budgets size only the default ceiling.
  const override = Number(env.VERIFY_DISPATCH_TIMEOUT_MS);
  if (Number.isFinite(override) && override > 0) return baseMs;
  return budget && EXTENDING_SOURCES.has(budget.source) ? Math.max(baseMs, budget.ms + budget.floorMs) : baseMs;
}
