/**
 * @file scripts/lib/verify-lane-gate.mjs
 * @description The pure decision core for `verify-lane.mjs`'s DEFAULT gate command (#3372).
 *
 * WHY. `verify-lane.mjs`'s default gate used to be a bare `npm run test:unit && npm run check:standards` —
 * unaware that diff-driven test selection (`scripts/readiness/test-selection.mjs`, #2681, under #2612) already
 * exists and is proven safe by its own deny-by-default allow-list. Under N concurrent lanes, N unscoped full-suite
 * runs compete for one local host — the resource-contention bottleneck this item exists to fix.
 *
 * WHY DEFAULTING THE SHRINK HERE DOES NOT VIOLATE #2681's "NOT DEFAULTED" DoD. `test-selection.mjs`'s own DoD
 * reads: "Flag-gated; not defaulted until the measured false-green rate is acceptable and a red-main recovery
 * path exists." That DoD governs defaulting the shrink onto the AUTHORITATIVE pre-merge gate: CI's required
 * `test`/`test-shard` jobs in `.github/workflows/ci.yml`, which still run the FULL, unshrunk, sharded suite
 * unconditionally — they never read `WE_DIFF_TEST_SELECTION` (only the separate, off-by-default
 * `test-selection-measure` evidence-gathering job does, and its own result gates nothing). `verify-lane.mjs` is
 * NOT that gate: per its own header it is a LOCAL, PRE-CI sanity check (#2833 — "run the suites synchronously so
 * a subagent can't background them and yield"). `pr-land.mjs` / the drain still wait for and require CI's real
 * full-suite check before merging — see `scripts/lib/lane-verify.mjs`'s own docs: "the required GitHub `test`
 * check — a red tree also fails it." So a false-green from this LOCAL shrink costs, at worst, a wasted local
 * round-trip (a lane that looked locally green bounces at the real CI gate) — never a merged regression
 * — except a regression reachable only from a test that CI quarantines at that moment (quarantine mode not
 * `stop`, test not changed by the PR); the next main-push CI run, which applies no quarantine excludes, catches it. That is
 * a materially different, and much smaller, risk than the "post-land red under the sole writer" scenario
 * #2681/#3361 (still open, dispatch-freeze dormant) exists to guard against.
 *
 * LOCAL POLICY (fix-3311). Shared helper/fixture inputs use the related-test graph plus literal-reference
 * discovery. Broad config/dependency/deletion changes, an unknown/empty diff, opt-out, or an oversized
 * target list need broader evidence. Broad selections on a known unsaturated host run `npx vitest run`
 * plus mandatory unscoped `node scripts/check-standards.mjs`, independent of checkout npm scripts.
 * Checkout-backed selection refuses a missing, empty or unreadable direct validator before running tests;
 * restore that validator, supply an explicit affected-test gate, or use CI for exhaustive verification.
 * The fallback requires a heavy-admission slot and runs always-run guards with executed-file inventory.
 * On a saturated host they stay `blocked` so ci-only can be used. Opt-out, unreadable saturation, and oversized target lists still refuse with
 * an explicit affected-test gate as the fallback. Push defaults continue to require a shrink selection.
 *
 * THE check:standards HALF (#1937/#3395). #1937 (`#gate-on-merged-tree-lane-fast-fail`) already ruled that a
 * lane gate is not the authority for whole-repo/cross-lane invariants — those belong on the merged tree, in CI —
 * and that a lane may run a scoped fast-fail instead. `check-standards.mjs` already has exactly that mode,
 * `--local --files=<list>` (`claimScope.mjs`'s `partitionLocal`): it demotes path-less GLOBAL/RELATIONAL findings
 * and findings on files OUTSIDE the given set to notes — it never skips checking a file that IS in the set. That
 * makes it safe to scope far more broadly than the vitest shrink: scoping check:standards does not risk missing a
 * check on a changed file the way an unsound `vitest related` walk could miss a reverse-dependent test, so it
 * does not need the vitest half's SHRINK_ALLOW_LIST/sensitive-surface gauntlet. It only needs to stay unscoped
 * for the two surfaces that gauntlet can't help with anyway:
 *   - `backlog/` — the stranded-hash false-red symptom (#3368's landing) reads `origin/main` directly, independent
 *     of the lane's own diff; a lane that touches `backlog/` keeps the unscoped run as an extra margin, EXCEPT a code
 *     PR whose only backlog file is its own card (one added/edited `backlog/<name>.md` plus code; perf card 5).
 *   - a gate-self/policy-core path (`isGateSelfPath`/`isPolicyCorePath`, `gate-config.mjs`) — the gate's own
 *     trust chain must always see the unscoped whole-repo signal on a change to itself.
 * See {@link canScopeCheckStandards}.
 *
 * `resolveDefaultGate` uses a cached settings file by default; inject fileConfig for pure tests. It takes an injectable `runGit` (mirroring
 * `test-selection.mjs`'s own convention) so tests drive it deterministically.
 *
 * PER-REPO SCRIPTS (#3919). The gate halves above name WE's own npm scripts (`test:unit`, `check:standards`), but
 * `verify-lane.mjs --repo=` also verifies sibling checkouts (plateau-app, frontierui). plateau-app has neither
 * script (its suite is `"test": "vitest run"`), so the WE-shaped gate always failed there with "Missing script".
 * The IO shell now injects the target checkout's npm script NAMES (`scripts`, read from its package.json) and
 * {@link composeGate} builds only the selected-gate halves that checkout actually has:
 *   - vitest half: `test:unit` or `test` present ⇒ the selected related command (or its empty-target echo);
 *     neither ⇒ skipped, with an explicit reason.
 *   - check:standards half: included (scoped exactly as before) only when the checkout has `check:standards`.
 * `scripts` omitted/unknown ⇒ assumed WE-shaped, so a WE checkout's command is byte-for-byte unchanged. frontierui
 * has both `test:unit` and `check:standards`, so it too gets today's selected gate unchanged.
 * The broad idle-host fallback bypasses this script lookup: direct Vitest plus mandatory direct standards.
 */
import { hostSaturation } from './verify-ci-only.mjs';
import { repoKeyForSlug, DEFAULT_REPO_KEY } from './constellation-repos.mjs';
import { canonicalRepoSlug } from './lane-alternates.mjs';
import { loadVerifySettingsFile, resolveVerifySettings } from './verify-settings.mjs';
import { resolveBuildPolicy } from './build-policy.mjs';

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { laneGitHardeningEnv, hardenLaneGitArgs } from './lane-git-hardening.mjs';
import { SIBLING_PATHS } from '../readiness/forge-exec-siblings.mjs';
import { readFileSync, opendirSync, openSync, fstatSync, readSync, closeSync, constants, realpathSync, lstatSync } from 'node:fs';
import { relative, sep, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// Absolute path of the wrapper beside this module: a daemon verifies a lane checkout that may not contain it yet.
const SHARD_RUN_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'verify-shard-run.mjs');
import { stripVTControlCharacters } from 'node:util';
import { SELECTION_FLAG, pinnedMergeBase, decideLocalSelection, referencedTestNeedles, LOCAL_FULL_SUITE_TRIGGERS, findLastGreenAncestor, decideSinceLastGreen } from '../readiness/test-selection.mjs';
import { isPolicyCorePath } from './gate-config.mjs';
import { isAllowlistedLitterPath } from './lane-litter.mjs';
import { isCardOnlyDiff, isCardPath, isDocsPath } from '../ci-card-only.mjs';
import { queueLaneOf } from '../readiness/heavy-queue-projection.mjs';
import { scanCommands } from './repo-scan-tests.mjs';
import { buildReverseImportGraph, selectRelatedTests, isVitestTestFile, testDepths, isGraphSourceFile, relativeSpecifierBases, specifierBasesResolvingTo } from './related-test-selection.mjs';
import { handoffHome } from './handoff-path.mjs';

const defaultFileConfig = loadVerifySettingsFile();

const TOOLING_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
// One bounded, hardened read port for startup identity and external alias evidence.
function policyGit(args, cwd) {
  return execFileSync('git', hardenLaneGitArgs(args), { cwd, encoding: 'utf8',
    env: laneGitHardeningEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5000, maxBuffer: 8 * 1024 * 1024 }).trim();
}
export function captureVerifierIdentity({ root = TOOLING_ROOT, runGit = policyGit } = {}) {
  try {
    const sha = runGit(['rev-parse', 'HEAD'], root);
    const scriptsClean = runGit(['-c', 'core.fileMode=true', 'status', '--porcelain', '--untracked-files=all', '--', 'scripts/'], root) === ''
      && !runGit(['ls-files', '-v', '--', 'scripts/'], root).split('\n').some(line => /^[a-zS] /.test(line));
    return Object.freeze({ sha: /^[0-9a-f]{40}$/.test(sha) ? sha : null, scriptsClean });
  } catch { return Object.freeze({ sha: null, scriptsClean: false }); }
}
// Entry points initialize once before repository work/admission (pr-land validates flags first).
// Importing policy helpers must not spawn Git (including for a refused CLI invocation).
let verifierAtStart;
export function initializeVerifierIdentity() {
  return verifierAtStart ??= captureVerifierIdentity();
}

// Exact names only; unknown matching names always enter the digest. Every exception needs a reason.
export const NON_POLICY_ENV = Object.freeze({
  WE_VERIFY_SHARED_GREEN_REUSE: 'Consumer rollout switch only; does not change verification or publication.',
  WE_LANE_SESSION: 'Per-process lane session identity, independent of test behavior.',
  WE_HEAVY_SESSION: 'Per-process admission log identity, independent of test behavior.',
  WE_VERIFY_MARKER_NONCE: 'Per-process marker receipt nonce, removed before child execution.',
});
export function policyEnvironmentDigest(env = process.env) {
  const entries = Object.keys(env).filter(name => /^(WE_|GIT_|NODE_|VITEST|npm_config_)/.test(name)
    && !Object.hasOwn(NON_POLICY_ENV, name) && env[name] !== undefined).sort()
    .map(name => `${name}=${String(env[name])}`);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

/** These paths are the same source roots used by vitest.shared.ts's weAlias. Unknown evidence refuses reuse. */
export function aliasPolicyInputs({ root = TOOLING_ROOT, aliasPaths = Object.values(SIBLING_PATHS), runGit = policyGit } = {}) {
  try {
    const inputs = [];
    for (const path of [...new Set(aliasPaths)].sort()) {
      const aliasRoot = join(root, path);
      const rel = relative(root, aliasRoot);
      if (rel !== '..' && !rel.startsWith(`..${sep}`)) continue;
      const sha = runGit(['rev-parse', 'HEAD'], aliasRoot);
      if (!/^[0-9a-f]{40}$/.test(sha)
        || runGit(['-c', 'core.fileMode=true', 'status', '--porcelain', '--untracked-files=all'], aliasRoot) !== ''
        || runGit(['ls-files', '-v', '--', ':/'], aliasRoot).split('\n').some(line => /^[a-zS] /.test(line))) return null;
      inputs.push({ path: relative(root, aliasRoot).split(sep).join('/'), sha });
    }
    return inputs;
  } catch { return null; }
}

/** The consumer resolves these inputs itself, never from a producer's marker. Also used in refusal logs. */
export function verifyPolicyInputs(env = process.env, { root = TOOLING_ROOT, aliasInputs = aliasPolicyInputs({ root }), verifier = initializeVerifierIdentity() } = {}) {
  const { finalGate, finalGateStandards, sources } = resolveBuildPolicy({ env });
  const verify = resolveVerifySettings({ fileConfig: defaultFileConfig, env }).values;
  delete verify.sharedGreenReuse; // Consumer-only switch, evaluated exclusively by readFinishGuardMarker.
  return { v: 2, verify, verifier, aliases: aliasInputs, environmentDigest: policyEnvironmentDigest(env), finalGate, finalGateStandards,
    sources: { finalGate: sources.finalGate, finalGateStandards: sources.finalGateStandards }, diffTestSelection: String(env?.[SELECTION_FLAG] ?? '') === '0' ? '0' : '1' };
}

/** Canonical JSON (sorted object keys, preserved array order), hashed over every effective verify value. */
export function verifyPolicyKey(env = process.env, options) {
  const inputs = verifyPolicyInputs(env, options);
  if (inputs.aliases === null || !inputs.verifier.sha) return null;
  const canonical = value => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  return createHash('sha256').update(JSON.stringify(canonical(inputs))).digest('hex');
}

/**
 * PR 7008 — decode one line of Git path output. With the default `core.quotePath`, Git wraps a path holding a
 * non-ASCII byte, `"`, `\` or a control byte in quotes, with `\NNN` octal per UTF-8 byte and C escapes. Git always
 * quotes a path containing `"`, so a line that starts and ends with `"` is never a literal filename. Octal escapes
 * are bytes and are reassembled before one UTF-8 decode. An unquoted line passes through untouched.
 */
export function unquoteGitPath(line) {
  if (typeof line !== 'string' || line.length < 2 || line[0] !== '"' || line[line.length - 1] !== '"') return line;
  const body = line.slice(1, -1);
  const simple = { n: 0x0a, t: 0x09, r: 0x0d, f: 0x0c, b: 0x08, v: 0x0b, a: 0x07, '\\': 0x5c, '"': 0x22 };
  const bytes = [];
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] !== '\\') {
      // Whole code point, so a literal astral character (core.quotePath=false) is not split into surrogates.
      const ch = String.fromCodePoint(body.codePointAt(i));
      bytes.push(...Buffer.from(ch, 'utf8'));
      i += ch.length - 1;
      continue;
    }
    const octal = body.slice(i + 1, i + 4);
    if (/^[0-3][0-7]{2}$/.test(octal)) { bytes.push(parseInt(octal, 8)); i += 3; continue; }
    if (Object.hasOwn(simple, body[i + 1] ?? '')) { bytes.push(simple[body[i + 1]]); i += 1; continue; }
    bytes.push(0x5c);
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Split Git `--name-only` / `ls-files` output into real path names (decoded, empty lines dropped). */
function gitPathLines(out, { trim = false } = {}) {
  return String(out).split('\n').map((s) => (trim ? s.trim() : s)).filter(Boolean).map(unquoteGitPath);
}

/** The pathspecs `testsNaming` greps — every vitest test-file suffix (PR #2680 review: one list, pinned by a test). */
export const VITEST_TEST_PATHSPECS = Object.freeze(['*.test.ts', '*.test.tsx', '*.test.js', '*.test.jsx', '*.test.mjs', '*.test.cjs', '*.test.mts', '*.test.cts']);

/** Local discovery policy, resolved from environment, file, then safe built-ins. */
export function verifyRelatedMode(env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values.relatedMode;
}

/** Vitest's own default per-test and per-hook timeouts, the base the local factor scales. */
export const VITEST_BASE_TIMEOUTS = Object.freeze({ testTimeout: 5_000, hookTimeout: 10_000 });

/** LOCAL-only timeout multiplier (`WE_VERIFY_TEST_TIMEOUT_FACTOR`, default 3; 1 = vitest defaults). CI never reads it. */
export function verifyTestTimeoutFactor(env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values.testTimeoutFactor;
}

/** The vitest flags for a factor: none at 1, so factor 1 is byte-identical to today's command. */
export function scaledTimeoutFlags(factor) {
  if (factor === 1) return '';
  const { testTimeout, hookTimeout } = VITEST_BASE_TIMEOUTS;
  return ` --testTimeout=${Math.round(testTimeout * factor)} --hookTimeout=${Math.round(hookTimeout * factor)}`;
}

/** Local target bound: refuse oversized selection; never promote it to a full suite. */
export const MAX_RELATED_TARGETS = 300;

/** Full unit suite plus repo health; the explicit full default (the idle-host fallback uses direct commands). */
export const FULL_GATE = 'npm run test:unit && npm run check:standards';

/** Script names a WE-shaped checkout is assumed to have when the caller injects none (back-compat default). */
const WE_SCRIPTS = Object.freeze(['test:unit', 'check:standards']);

/**
 * Build the gate command from its two halves, keeping only the halves the checkout's npm scripts support (#3919).
 * Pure. With both WE scripts present the output is exactly `${vitestCmd} && ${checkStandardsCmd}` — today's shape.
 * @param {{vitestCmd: string, checkStandardsCmd: string, scripts?: Iterable<string>|null}} args
 * @returns {{command: string, gateReasons: string[]}}
 */
export function composeGate({ vitestCmd, checkStandardsCmd, scripts, scanCmds = [] }) {
  const have = new Set(scripts == null ? WE_SCRIPTS : scripts);
  const gateReasons = [];
  let testHalf = null;
  if (have.has('test:unit')) testHalf = vitestCmd;
  else if (have.has('test')) {
    testHalf = vitestCmd;
    gateReasons.push('no `test:unit` script in this checkout — keeping the related vitest command (including any empty-target skip)');
  } else gateReasons.push('no `test:unit` or `test` script in this checkout — test half skipped');
  let standardsHalf = null;
  if (have.has('check:standards')) standardsHalf = checkStandardsCmd;
  else if (checkStandardsCmd !== null) gateReasons.push('no `check:standards` script in this checkout — health-gate half skipped');
  // #3887 — repo-scanning tests `vitest related` can never select; run after the related half, only where a test half exists.
  const scanHalves = testHalf && have.has('test:unit') ? scanCmds : [];
  const halves = [testHalf, ...scanHalves, standardsHalf].filter(Boolean);
  if (halves.length === 0) {
    return { command: `echo ${shellQuote('verify-lane: no test:unit/test/check:standards npm script in this checkout — nothing to run')}`, gateReasons };
  }
  return { command: halves.join(' && '), gateReasons, testCommand: testHalf, standardsCommand: standardsHalf, scanCommands: scanHalves };
}

/** Single-quote a string for safe inclusion in a shell command (handles an embedded `'`). */
export function shellQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

/** Is this repo-relative path under `backlog/` — the stranded-hash false-red surface #1937/#3395 routes around. */
function isBacklogPath(path) {
  return /^backlog\//.test(String(path || ''));
}

/**
 * May the check:standards half of the gate scope to `--local --files=<changedFiles>` (#1937)? Pure. True only
 * when the changed set is KNOWN (not `null` — an unreadable/unknown diff never shrinks) and non-empty, and no
 * changed file is under `backlog/` or is a gate-self/policy-core path (see the file header for why those two,
 * and only those two, keep the fail-safe unscoped run — unlike the vitest half, this scoping does not need the
 * full sensitive-surface gauntlet).
 * @param {string[]|null} changedFiles
 * @returns {boolean}
 */
export function canScopeCheckStandards(changedFiles, deletedFiles = []) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return false;
  if (changedFiles.some(isPolicyCorePath)) return false;
  const backlogFiles = changedFiles.filter(isBacklogPath);
  if (backlogFiles.length === 0) return true;
  return isOwnCardOnly(changedFiles, backlogFiles, deletedFiles);
}

/**
 * A code PR whose ONLY `backlog/` file is its own card keeps the scoped run (perf card 5). "Own card" = exactly one
 * changed `backlog/<name>.md`, added or edited (never deleted or in a subdirectory), next to at least one non-backlog
 * file. That card is in `--files`, so its file-attributed checks (and the scoped backlog load) still run on it; the
 * path-less backlog checks that read `origin/main` (stranded hashes, duplicate NNN, hand-numbered items) are demoted to
 * notes under `--local` whether or not a card changed, and CI runs them unscoped. A card-only diff (no non-backlog
 * file) and any diff with two or more backlog files keep the unscoped run, exactly as before.
 */
function isOwnCardOnly(changedFiles, backlogFiles, deletedFiles) {
  if (backlogFiles.length !== 1) return false;
  const [card] = backlogFiles;
  if (!/^backlog\/[^/]+\.md$/.test(card)) return false;
  if ((deletedFiles || []).includes(card)) return false;
  return changedFiles.some((f) => !isBacklogPath(f) && !isAllowlistedLitterPath(f));
}

// #verify-standards-auto — local policy; unknown settings preserve the existing gate.
export function verifyStandardsPolicy(env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values.standards;
}

export const VERIFY_STANDARDS_POLICIES = Object.freeze(['always', 'auto', 'ci-only']);

/** The resolved value of one declared verify setting (environment over the running checkout's file). */
export function verifySetting(key, env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values[key];
}

/** Where {@link verifySetting}'s value came from: 'env' | 'file' | 'default' (for the logged-source lines). */
export function verifySettingSource(key, env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).sources[key];
}

/** The timeout factor a stamped gate command was composed with (`--testTimeout=N`), or 1 when it carries none. */
export function stampedTimeoutFactor(gate) {
  const match = /--testTimeout=(\d+)(?:\s|$)/.exec(String(gate ?? ''));
  return match ? Number(match[1]) / VITEST_BASE_TIMEOUTS.testTimeout : 1;
}

/** Compare default gates across checkouts, ignoring only the absolute shard-wrapper root.
 * Keep every argument and remaining shell step exact; the matched plan executes our own wrapper.
 * The quoted path accepts shellQuote's escaped apostrophes as well as ordinary checkout names.
 */
const SHARD_WRAPPER_PREFIX = /^node '\/(?:[^']|'\\'')*\/scripts\/lib\/verify-shard-run\.mjs'(?= )/;
/** A sharded selected-test command from ANY checkout root (shellQuote'd absolute wrapper path). */
export const isShardWrapperCommand = command => typeof command === 'string' && SHARD_WRAPPER_PREFIX.test(command);
/** A composed related-test half: `npx vitest related|run …` or its sharded wrapper. Never an echo or a standards half. */
export const isRelatedTestCommand = command => typeof command === 'string'
  && (/^npx vitest (?:related|run) /.test(command) || isShardWrapperCommand(command));
export function gateCommandsEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (left === right) return true;
  const leftPrefix = SHARD_WRAPPER_PREFIX.exec(left), rightPrefix = SHARD_WRAPPER_PREFIX.exec(right);
  return !!leftPrefix && !!rightPrefix
    && left.slice(leftPrefix[0].length) === right.slice(rightPrefix[0].length);
}

/**
 * #66 — recognize a dispatched child's `--gate` as the requester's DEFAULT gate even when the requester resolved it
 * under different settings than this child (an older lane base without the settings file, or a session whose env
 * lacks the daemon's `WE_VERIFY_*`). Before this, only the standards policy was varied: a `relatedMode` or timeout
 * factor drift made the stamped command unrecognized, so the run fell back to whole-gate admission
 * (`admissionMode: gate`, `relatedMode: null`) — 16-21 min instead of 3-5 under contention (coroner-2, 2026-10-05).
 *
 * Returns the run plan, or null. The plan keeps the REQUESTER's target selection (relatedMode + timeout factor —
 * the exact vitest and scan commands that were stamped) and this child's own standards policy (the pre-existing
 * rule). Every variant must also have seen the same changed set as `resolved`. Pure over the injected resolver.
 * @param {{gate:string, env:object, resolved:object, resolveUnder:(env:object)=>object, variants?:boolean}} o
 */
export function matchRequestedDefaultGate({ gate, env, resolved, resolveUnder, variants = true }) {
  if (!resolved || typeof gate !== 'string') return null;
  const direct = matchUnderSelection({ gate, env, resolved, resolveUnder, variants });
  if (direct || !variants) return direct;
  // #xgqwuq5 — the requester may run the other `verify.selection` (an older checkout stamps the whole-PR gate; a newer
  // one the since-last-green delta). Recognize it against THAT selection's own changed set, so the run keeps phase
  // admission instead of whole-gate admission. The plan then runs the requester's selection, as for every variant.
  const ours = resolved.decision?.selectionMode?.mode;
  if (!ours) return null;
  // A since-last-green FALLBACK already resolved the whole-PR selection, which is exactly what 'pr' would resolve:
  // skip the second (import-graph) resolution, so a non-matching explicit gate costs no more than before.
  if (ours === 'pr' && String(resolved.decision.selectionMode.reason ?? '').startsWith('fallback')) return null;
  const otherEnv = { ...env, WE_VERIFY_SELECTION: ours === 'pr' ? 'since-last-green' : 'pr' };
  let other;
  try { other = resolveUnder(otherEnv); } catch { return null; }
  if (!other || other.decision?.selectionMode?.mode === ours) return null;
  if (gateCommandsEqual(other.command, gate)) return other;
  return matchUnderSelection({ gate, env: otherEnv, resolved: other, resolveUnder, variants });
}

function matchUnderSelection({ gate, env, resolved, resolveUnder, variants }) {
  const sameDiff = (variant) => JSON.stringify(variant.decision?.changedFiles) === JSON.stringify(resolved.decision?.changedFiles);
  const ours = { relatedMode: resolved.decision?.relatedMode, factor: resolved.decision?.testTimeoutFactor };
  const relatedModes = variants ? [...new Set([ours.relatedMode, 'all', 'import-only'].filter(Boolean))] : [ours.relatedMode];
  const factors = variants ? [...new Set([ours.factor, stampedTimeoutFactor(gate)].filter((f) => Number.isFinite(f) && f >= 1))] : [ours.factor];
  // #5128 — a requester without the bounded related selection (an older base, or the limit off) stamps plain
  // `vitest related`; the "limit off" variant recognizes it so it keeps phase admission instead of whole-gate.
  const ourLimit = resolved.decision?.selection?.maxTests;
  const limits = variants && ourLimit > 0 ? [null, 0] : [null];
  for (const relatedMode of relatedModes) {
    for (const factor of factors) {
      for (const limit of limits) {
        const selection = { WE_VERIFY_RELATED: relatedMode, WE_VERIFY_TEST_TIMEOUT_FACTOR: String(factor),
          ...(limit === null ? {} : { WE_VERIFY_RELATED_MAX_TESTS: String(limit) }) };
        for (const policy of VERIFY_STANDARDS_POLICIES) {
          let variant;
          try { variant = resolveUnder({ ...env, ...selection, WE_VERIFY_STANDARDS: policy }); } catch { continue; }
          if (!gateCommandsEqual(variant?.command, gate) || !sameDiff(variant)) continue;
          if (relatedMode === ours.relatedMode && factor === ours.factor && limit === null) return resolved;
          const plan = resolveUnder({ ...env, ...selection });
          return sameDiff(plan) ? plan : null;
        }
      }
    }
  }
  return null;
}

/** The no-op gate recorded for a card-only diff (skipLocalForCardOnly); verify-lane writes the green marker without running it. */
export const CARD_ONLY_SKIP_GATE = "echo 'verify-lane: card-only diff - local gate skipped; CI runs the full check:standards'";

/**
 * Is the working-tree diff against the pinned merge-base card-only by CI's own definition (`isCardOnlyDiff`)? Pure
 * over `runGit`. Lists with `--no-renames` exactly as CI does (both sides of a rename), plus untracked files except
 * allowlisted lane litter (which never reaches a commit). Unknown/empty diff is never card-only (fail closed).
 */
export function localDiffIsCardOnly({ base = 'origin/main', runGit }) {
  try {
    const mergeBase = pinnedMergeBase({ base, runGit });
    if (!mergeBase) return false;
    const lines = (out) => gitPathLines(out, { trim: true });
    const tracked = lines(runGit(['diff', '--name-only', '--no-renames', mergeBase]));
    const untracked = lines(runGit(['ls-files', '--others', '--exclude-standard'])).filter((f) => !isAllowlistedLitterPath(f));
    return isCardOnlyDiff([...new Set([...tracked, ...untracked])]);
  } catch { return false; }
}

export const STANDARDS_AUTO_PREFIXES =Object.freeze([
  'backlog/', 'docs/', 'config/', 'agent-memory-src/', 'skills-src/', '.claude/',
  '.github/', 'src/', 'blocks/', 'research/', 'site/',
]);

export function standardsRelevantPath(path) {
  return STANDARDS_AUTO_PREFIXES.some(prefix => path.startsWith(prefix))
    || (!path.includes('/') && (path.endsWith('.md') || ['package.json', 'package-lock.json'].includes(path)))
    || isPolicyCorePath(path);
}

export function decideStandardsHalf({ policy, changedFiles, deletedFiles = [] }) {
  const scoped = canScopeCheckStandards(changedFiles, deletedFiles);
  if (changedFiles?.some(isPolicyCorePath)) {
    return { policy, run: true, scoped: false, reason: 'gate-self/policy-core path — unscoped run kept' };
  }
  if (policy === 'ci-only') {
    return { policy, run: false, scoped: false, reason: 'skipped (ci-only: CI runs check:standards)' };
  }
  if (policy === 'auto') {
    if (!changedFiles?.length) return { policy, run: true, scoped: false, reason: 'auto: diff unknown — run kept' };
    const relevant = changedFiles.find(standardsRelevantPath);
    return relevant
      ? { policy, run: true, scoped, reason: `auto: standards-relevant path ${relevant}` }
      : { policy, run: false, scoped: false, reason: 'skipped (auto: code-only diff)' };
  }
  return { policy, run: true, scoped,
    reason: 'always' + (scoped ? '' : '; unscoped: backlog/ or gate-self/policy-core path or unknown diff') };
}

// #verify-phase-admission — only existing queue kinds determine fast/slow routing.
export function verifyPhaseAdmissionEnabled(env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values.phaseAdmission;
}

export function verifyFastTargets(env, fileConfig = defaultFileConfig) {
  return resolveVerifySettings({ fileConfig, env }).values.fastTargets;
}

export function phaseAdmissionKind({ phase, decision, standardsScoped, env, fileConfig = defaultFileConfig }) {
  let kind = 'other';
  if (phase === 'scan' || (phase === 'vitest' && decision?.targets?.length <= verifyFastTargets(env, fileConfig))) kind = 'files';
  if (phase === 'standards' && standardsScoped) kind = 'standards';
  return { kind, lane: queueLaneOf(kind) };
}

/**
 * Decide verify-lane's DEFAULT gate command from the actual diff against `base` (default `origin/main`).
 *   - the VITEST half: graph/reference selection, including shared helpers; at most 300 targets and
 *     32000 UTF-8 bytes. Broad selections use the full suite when unsaturated; oversized targets stay blocked.
 *   - the check:standards half: scoped to `--local --files=<changedFiles>` whenever
 *     {@link canScopeCheckStandards} allows it (#1937) — independently of the vitest half's mode, since it is a
 *     separately-safe, already-ratified mechanism, not gated behind the vitest shrink's not-yet-defaulted flag.
 * Selection is mandatory for the default local gate; opt-out requests require an explicit gate.
 * `scripts` (#3919): the target checkout's npm script names; omitted ⇒ WE-shaped (unchanged). See {@link composeGate}.
 * @param {{base?: string, runGit: (args:string[]) => string, env?: Record<string,string|undefined>, scripts?: Iterable<string>|null, fileExists?: (repoRelativePath: string) => boolean, saturation?: () => {saturated: boolean, reason?: string}}} args
 * @returns {{ command: string, gateReasons: string[], decision: import('../readiness/test-selection.mjs').SelectionDecision & {changedFiles: string[]|null} }}
 */
export function resolveDefaultGate({ base = 'origin/main', runGit, env = process.env, scripts, fileExists, readRepoFile, fileConfig = defaultFileConfig, allowCardOnlySkip = true, hasGreen, saturation = hostSaturation } = {}) {
  const args = { runGit, env, scripts, fileExists, readRepoFile, fileConfig, allowCardOnlySkip, saturation };
  const withMode = (gate, selectionMode) => ({ ...gate, decision: { ...gate.decision, selectionMode } });
  const setting = resolveVerifySettings({ fileConfig, env }).values.selection;
  if (setting !== 'since-last-green') return withMode(resolveGateFromBase({ ...args, base }), { mode: 'pr', reason: `verify.selection is '${setting}'` });
  // #xgqwuq5 — select from the delta since this PR's last green when that range is only the PR's own commits.
  const greenSha = findLastGreenAncestor({ base, runGit, hasGreen });
  const eligibility = decideSinceLastGreen({ base, runGit, greenSha });
  if (!eligibility.eligible) return withMode(resolveGateFromBase({ ...args, base }), { mode: 'pr', reason: `fallback — ${eligibility.reason}` });
  // Card-only is CI's WHOLE-PR definition, never the delta's: a PR that is card-only as a whole takes the whole-PR
  // path (which may skip); otherwise the delta resolve below must never card-only-skip (a doc-only fixer commit on a
  // PR that carries code would otherwise write a landing-eligible marker for a gate that never ran).
  if (allowCardOnlySkip && resolveVerifySettings({ fileConfig, env }).values.skipLocalForCardOnly && localDiffIsCardOnly({ base, runGit })) {
    return withMode(resolveGateFromBase({ ...args, base }), { mode: 'pr', reason: 'fallback — the whole PR is card-only (CI\'s definition)' });
  }
  // The green sha is an ancestor of HEAD, so its merge-base with HEAD is itself: the changed set is `<green>..worktree`.
  const delta = resolveGateFromBase({ ...args, base: greenSha, allowCardOnlySkip: false });
  if (delta.decision.mode === 'blocked') {
    return withMode(resolveGateFromBase({ ...args, base }), { mode: 'pr', base: greenSha,
      reason: `fallback — the delta since ${greenSha.slice(0, 8)} cannot use a selected run (${delta.decision.reasons.join('; ')})` });
  }
  return withMode(delta, { mode: 'since-last-green', base: greenSha, reason: eligibility.reason });
}

/**
 * Push's default uses the same related selection as verify-lane. Pure with injected IO/resolver;
 * a blocked, missing or unreadable decision is gate-red (exit 2), never permission to push.
 * Call only after fetching the requested base and determining there is something to publish.
 */
/** The selected test half as its own command word: `[npx ]vitest related|run …` (no env prefix, no leading step). */
const PUSH_TEST_HALF = /^(?:npx\s+)?vitest\s+(?:related|run)\s/;
export function resolvePushDefaultGate(options, resolveGate = resolveDefaultGate) {
  const refuse = detail => ({ command: null, exitCode: 2,
    detail: `Default push gate blocked: ${detail}. Supply an explicit affected-test --gate or use CI for exhaustive verification.` });
  try {
    const gate = resolveGate(options);
    if (!gate?.decision || gate.decision.mode !== 'shrink'
        || typeof gate.command !== 'string' || !gate.command.trim()) {
      return refuse(gate?.decision?.reasons?.join('; ') || 'selection has no runnable related gate');
    }
    // Judge the TEST HALF itself, never a substring of the whole command: a changed path such as docs/shard-run.md
    // (or one spelling `&& vitest`) inside the standards half's --files= list once passed with no test half at all.
    // The half must exist, must be a vitest related/run command or the shard wrapper as its own first token, and
    // must be the command's own first step. Anything else (no test script, the skipped-target echo) proves nothing.
    const testCommand = typeof gate.testCommand === 'string' ? gate.testCommand : '';
    if (!testCommand.trim()) return refuse('the default push gate runs no related tests (no test script in this checkout, or nothing selected)');
    if (!PUSH_TEST_HALF.test(testCommand) && !SHARD_WRAPPER_PREFIX.test(testCommand)) return refuse('the default push gate\'s test half is not a related vitest command (nothing selected)');
    if (gate.command !== testCommand && !gate.command.startsWith(`${testCommand} && `)) return refuse('the default push gate does not start with its own test half');
    return { ...gate, exitCode: 0 };
  } catch (error) {
    return refuse(`unable to resolve related selection (${error?.message || String(error)})`);
  }
}

/** True only when `origin` resolves to a known constellation repo other than WE (plateau-app, frontierui). */
function isKnownSiblingCheckout(runGit) {
  try {
    // Share origin normalization (transport, case, .git and trailing slashes) with lane identity checks.
    const slug = canonicalRepoSlug(String(runGit(['remote', 'get-url', 'origin'])));
    // Only GitHub constellation origins qualify; local paths and lookalikes keep mandatory standards.
    const key = slug?.startsWith('github.com/') ? repoKeyForSlug(slug.slice('github.com/'.length)) : null;
    return key !== null && key !== DEFAULT_REPO_KEY;
  } catch { return false; }
}

function resolveGateFromBase({ base, runGit, env, scripts, fileExists, readRepoFile, fileConfig, allowCardOnlySkip, saturation }) {
  // xpnhz4o — the changed set is the WORKING TREE against the pinned merge-base (tracked edits, staged or not,
  // plus untracked files), not HEAD's committed diff. The gate runs against the working tree, so that is the set
  // it must key on — and a fixer runs the gate BEFORE committing, which under the old "dirty ⇒ full" rule (#3389)
  // meant every fixer gate was a full-suite run.
  const { values: settings, sources: settingsSource } = resolveVerifySettings({ fileConfig, env });
  const { relatedMode, testTimeoutFactor } = settings;
  const timeoutFlags = scaledTimeoutFlags(testTimeoutFactor);
  const diff = localChangedSet({ base, runGit });
  const changedFiles = diff ? diff.changedFiles : null;
  // `allowCardOnlySkip: false` is verify-lane `run` mode — the fix / ci-heal reproduce-and-confirm gate, which must
  // actually run on a card-only PR that is CI-red; only the marker-producing modes may skip.
  if (allowCardOnlySkip && settings.skipLocalForCardOnly && localDiffIsCardOnly({ base, runGit })) {
    return { command: CARD_ONLY_SKIP_GATE, gateReasons: ['card-only diff (CI\'s definition) - local gate skipped; CI runs the full check:standards and stays the merge authority'],
      decision: { mode: 'card-only-skip', reasons: ['card-only diff'], changedFiles, standards: { policy: settings.standards, run: false, scoped: false, reason: 'skipped (card-only: CI runs check:standards)' },
        settingsSource, relatedMode, referencedTests: [], targets: [], relatedFiles: [], triggerFiles: [], deletedSourceFiles: [] } };
  }
  const standards = decideStandardsHalf({ policy: settings.standards, changedFiles, deletedFiles: diff?.deletedFiles ?? [] });
  const optOut = String(env?.[SELECTION_FLAG] ?? '') === '0';
  // #4540: only untracked allowlist matches are scratch; tracked names remain real inputs.
  // Keep the original diff for standards scoping and diagnostics.
  const untracked = new Set(diff?.untrackedFiles ?? []);
  const keepForVitest = (path) => !untracked.has(path) || !isAllowlistedLitterPath(path);
  const vitestChangedFiles = changedFiles?.filter(keepForVitest) ?? null;
  const vitestDeletedFiles = (diff?.deletedFiles ?? []).filter(keepForVitest);
  const scratchOnly = !optOut && changedFiles?.length > 0 && vitestChangedFiles.length === 0;
  let local = scratchOnly
    ? { mode: 'shrink', relatedFiles: [], triggerFiles: [], deletedSourceFiles: [], reasons: ['untracked lane scratch only — no Vitest targets remain'] }
    : decideLocalSelection({ changedFiles: vitestChangedFiles, deletedFiles: vitestDeletedFiles, optOut });

  const deleted = new Set(vitestDeletedFiles);
  const candidates = [...new Set([...local.deletedSourceFiles, ...local.triggerFiles.filter(f => deleted.has(f))])].sort();
  let orphanDeletions;
  if (!optOut && candidates.length) {
    const lookup = deletedPathLookup({ candidates, deletedFiles: vitestDeletedFiles, runGit, readRepoFile });
    const exempt = lookup.status === 'ok' ? candidates.filter(f => !lookup.importers[f] && !lookup.namedBy[f]
      && !LOCAL_FULL_SUITE_TRIGGERS.some(re => re.test(f))) : [];
    orphanDeletions = { importers: {}, namedBy: {}, ...lookup, candidates, exempt };
    local = { ...decideLocalSelection({ changedFiles: vitestChangedFiles, deletedFiles: vitestDeletedFiles,
      optOut, orphanDeleted: lookup.status === 'ok' ? exempt : null }), orphanDeletions };
    if (lookup.status === 'error') local.reasons.push(lookup.reason);
  }

  // Shared helpers are ordinary graph inputs locally; literal references supplement dynamic reads.
  // Shared inputs can shrink; remaining broad selections consult host capacity below.
  if (local.mode === 'full' && !optOut && local.triggerFiles.length && !local.deletedSourceFiles.length
      && !local.triggerFiles.some(f => deleted.has(f) && !orphanDeletions?.exempt.includes(f))
      && local.triggerFiles.every((f) => !LOCAL_FULL_SUITE_TRIGGERS.some((re) => re.test(f)))) {
    const ordinaryFiles = vitestChangedFiles.filter((f) => !local.triggerFiles.includes(f));
    // A helper-only diff already has its selection basis in triggerFiles. Otherwise preserve the
    // proven exemptions, and never consume the empty relatedFiles of a full-mode refusal.
    const ordinary = ordinaryFiles.length ? decideLocalSelection({
      changedFiles: ordinaryFiles,
      deletedFiles: vitestDeletedFiles,
      orphanDeleted: orphanDeletions?.status === 'ok' ? orphanDeletions.exempt : null,
    }) : { mode: 'shrink', relatedFiles: [] };
    if (ordinary.mode === 'shrink') {
      local = { ...local, mode: 'shrink',
        relatedFiles: [...new Set([...ordinary.relatedFiles, ...local.triggerFiles])].sort(),
        reasons: ['shared helpers/fixtures use the related-test graph plus reference discovery locally; CI owns exhaustive coverage'],
      };
    }
  }
  const blocked = (reasons, extra = {}) => ({ command: null, gateReasons: [], decision: {
    ...local, mode: 'blocked', reasons, changedFiles, standards, settingsSource, relatedMode, referencedTests: [], targets: [], ...extra,
  } });
  if (local.mode === 'full') {
    let host;
    if (!optOut) {
      try { host = saturation(); } catch { /* unreadable evidence keeps the refusal */ }
    }
    if (!optOut && host?.saturated === false && host.known === true) {
      // package.json is itself a broad trigger: neither script presence nor its body is trusted here.
      const testCommand = 'npx vitest run';
      // The IO shell supplies the checkout reader. A broad fallback must have a readable direct validator;
      // package.json cannot authorize substituting an arbitrary npm script or omitting validation.
      // Reader-less legacy decision callers retain their command-only selection contract below.
      if (typeof readRepoFile === 'function') {
        try {
          const validator = readRepoFile('scripts/check-standards.mjs');
          if (typeof validator !== 'string' || !validator.trim()) throw new Error('missing validator');
        } catch {
          return blocked([...local.reasons,
            'Standards validator missing or unreadable: scripts/check-standards.mjs — restore the validator or supply an explicit affected-test --gate; use CI for exhaustive verification.']);
        }
      }
      // Legacy command-only callers: sibling repos do not contain WE's check-standards script; when the caller can
      // tell the file is absent, use the checkout's own `check:standards` script, else skip with a logged reason.
      // Callers that cannot tell (no fileExists) keep the WE-shaped mandatory command.
      // Fail closed: only a checkout whose origin is a KNOWN non-WE constellation repo may skip or substitute;
      // WE, unknown or unreadable identity keeps the mandatory WE command (a deleted validator then fails loudly).
      const knownSibling = isKnownSiblingCheckout(runGit);
      const hasWeStandards = typeof readRepoFile === 'function' || !knownSibling || typeof fileExists !== 'function' || fileExists('scripts/check-standards.mjs');
      const ownScript = !hasWeStandards && scripts != null && [...scripts].includes('check:standards');
      const standardsCommand = hasWeStandards ? 'node scripts/check-standards.mjs' : ownScript ? 'npm run check:standards' : null;
      const reason = standardsCommand
        ? 'broad selection on an unsaturated host — full suite plus mandatory unscoped standards through heavy admission'
        : 'broad selection on an unsaturated host — full suite; standards step SKIPPED: this checkout has no scripts/check-standards.mjs and no check:standards script';
      return { command: standardsCommand ? `${testCommand} && ${standardsCommand}` : testCommand, testCommand, standardsCommand, scanCommands: [],
        gateReasons: [reason], decision: {
          ...local, reasons: [...local.reasons, reason], changedFiles, settingsSource, relatedMode,
          standards: { ...standards, run: Boolean(standardsCommand), scoped: false, reason },
        } };
    }
    return blocked([
      ...local.reasons.map((r) => r.replaceAll('full suite', 'broad selection')),
      'No local full suite: supply an explicit affected-test --gate or use CI for exhaustive verification.',
    ]);
  }

  // #1937: scope only the local, non-authoritative fast-fail — the central, unscoped check:standards CI runs
  // against the real merged tree remains the actual authority and is untouched by this local shrink.
  const checkStandardsCmd = !standards.run ? null : standards.scoped
    ? `npm run check:standards -- --local --files=${shellQuote(changedFiles.join(','))}`
    : 'npm run check:standards';

  if (local.mode === 'shrink') {
    const referencedTests = relatedMode === 'import-only' ? [] : testsNaming(referencedTestNeedles(local.relatedFiles), runGit);
    const targets = Array.from(new Set([...local.relatedFiles, ...referencedTests])).sort();
    if (targets.length > MAX_RELATED_TARGETS || Buffer.byteLength(targets.join(' '), 'utf8') > 32_000) {
      return blocked([`${targets.length} selection targets (limit ${MAX_RELATED_TARGETS}, 32000 bytes) — narrow the diff/base or supply an explicit affected-test --gate; no local full suite`], { referencedTests, targets });
    }
    // #5128 — a hub module can reach hundreds of tests through `vitest related`'s unbounded walk. Over the limit,
    // run the bounded list (direct importers always kept) and mark the run `selection-truncated`.
    const selection = relatedSelection({ targets, runGit, readRepoFile, settings });
    const decision = { ...local, changedFiles, standards, settingsSource, relatedMode, testTimeoutFactor, referencedTests, targets,
      ...(selection ? { selection } : {}) };
    // `--passWithNoTests`: a diff whose files no test reaches (docs, a backlog card) is a pass, not a failure.
    // Deletions or excluded untracked scratch can leave no target, and `vitest related` with no
    // positional file is an error (a false red); there is nothing for vitest to run, so say so and skip it.
    let vitestCmd = explicitTestCommand(selection.tests, timeoutFlags);
    const shards = shardPlan(selection.tests.length, settings);
    if (shards) {
      selection.shards = shards;
      decision.shards = shards;
      decision.reasons = [...decision.reasons, `${shards.count} shards (size ${shards.size}, parallel ${shards.parallel}); shardMinTests=${settings.shardMinTests} (${settingsSource.shardMinTests}), shardSize=${settings.shardSize} (${settingsSource.shardSize}), shardParallel=${settings.shardParallel} (${settingsSource.shardParallel}), phaseTimeoutMs=${settings.phaseTimeoutMs} (${settingsSource.phaseTimeoutMs})`];
      vitestCmd = shardWrap(vitestCmd, shards, settings);
    }
    // #3887 — `vitest related` selects tests that IMPORT a changed file; a repo-SCANNING test reads files from disk and
    // imports nothing, so it was never selected. Run the marked scanners scoped to the changed files (cost ~ the number
    // of changed files, never the whole repo); see scripts/lib/repo-scan-tests.mjs. Scanner reach is the full changed
    // set (including scratch-excluded untracked files — a new file with a violation is exactly the case to catch).
    // `fileExists` is injected by the IO shell (this checkout's own files); omitted ⇒ no scan half, so a fixture or a
    // sibling checkout without these tests never gets a command naming a test it does not have.
    const scanCmds = typeof fileExists === 'function' ? scanCommands({ changedFiles, fileExists }).map((c) => c + timeoutFlags) : [];
    const composed = composeGate({ vitestCmd, checkStandardsCmd, scripts, scanCmds });
    if (!standards.run) composed.gateReasons.push(standards.reason);
    return { ...composed, decision };
  }
  throw new Error(`unexpected local selection mode: ${local.mode}`);
}

const graphCache = new WeakMap();

/** The default gate's shard plan, in one place, so a converted explicit gate shards exactly like the default. */
function shardPlan(testCount, settings) {
  return settings.shardMinTests > 0 && testCount >= settings.shardMinTests
    ? { count: Math.ceil(testCount / settings.shardSize), size: settings.shardSize, parallel: settings.shardParallel } : null;
}
function shardWrap(vitestCmd, shards, settings) {
  return `node ${shellQuote(SHARD_RUN_SCRIPT)} --shards=${shards.count} --parallel=${shards.parallel} --budget-ms=${Math.floor(0.9 * settings.phaseTimeoutMs)} -- ${vitestCmd}`;
}

/** A bounded command; an empty selection must never become an unfiltered unit run. */
function explicitTestCommand(tests, flags = '') {
  tests = tests.filter(path => !path.startsWith('-'));
  return tests.length ? `npx vitest run ${tests.map(shellQuote).join(' ')} --passWithNoTests${flags}`
    : `echo ${shellQuote('verify-lane: no selected or named test suites; CI owns exhaustive verification')}`;
}

/** Changed tests and one direct importer per source get first claim on the cap; named guards are additional. */
export function cappedFallbackSelection({ targets, reverse = new Map(), settings, reason = 'graph unavailable' }) {
  const priority = [...new Set(targets.filter(f => !f.startsWith('-') && isVitestTestFile(f)))].sort();
  const direct = [];
  for (const file of targets.filter(f => !isVitestTestFile(f))) {
    const tests = [...testDepths([file], reverse)].filter(([, d]) => d <= 1).map(([t]) => t).filter(t => !t.startsWith('-')).sort();
    if (tests.length && !tests.some(t => priority.includes(t))) priority.push(tests[0]);
    direct.push(...tests);
  }
  const candidates = [...new Set([...priority, ...direct.sort()])].slice(0, settings.relatedMaxTests);
  // Bound argv bytes as well as count. Unusable graph paths cannot displace the named guard suites.
  const guards = [...new Set((settings.alwaysRunTests ?? []).filter(t => !t.startsWith('-')))].sort();
  const tests = [...guards];
  for (const file of candidates) if (!tests.includes(file)
    && Buffer.byteLength([...tests, file].map(shellQuote).join(' ')) < 30000) tests.push(file);
  tests.sort();
  return { status: 'capped-fallback', tests, selectedTestCount: tests.length, fullTestCount: null,
    directTestCount: direct.length, maxTests: settings.relatedMaxTests, maxDepth: 1, depth: 1,
    droppedCount: null, hubs: [], reason: `${reason}; capped fallback plus named suites; CI owns exhaustive coverage` };
}

export function relatedSelection({ targets, runGit, readRepoFile, settings, forceFallback = false }) {
  settings = { ...settings, relatedMaxTests: settings.relatedMaxTests > 0 ? settings.relatedMaxTests : defaultFileConfig.relatedMaxTests || 40 };
  let reverse = new Map();
  try {
    if (typeof readRepoFile !== 'function') throw new Error('graph reader unavailable');
    reverse = graphCache.get(readRepoFile);
    if (!reverse) {
      const files = gitPathLines(runGit(['ls-files', '--cached', '--others', '--exclude-standard']), { trim: true });
      let unreadable = false;
      reverse = buildReverseImportGraph({ files, readFile: p => { try { return readRepoFile(p); } catch (e) { unreadable = true; throw e; } } });
      if (unreadable) throw new Error('graph incomplete');
      graphCache.set(readRepoFile, reverse);
    }
    const selection = selectRelatedTests({ changedFiles: targets, reverse, maxTests: settings.relatedMaxTests,
      maxDepth: settings.relatedDepth });
    selection.tests = selection.tests.filter(path => !path.startsWith('-'));
    selection.selectedTestCount = selection.tests.length;
    if (forceFallback || !selection.tests.length || Buffer.byteLength(selection.tests.map(shellQuote).join(' ')) > 32000)
      return cappedFallbackSelection({ targets, reverse, settings, reason: forceFallback ? 'gate ceiling' : 'graph list unusable' });
    return selection;
  } catch {
    return cappedFallbackSelection({ targets, reverse: reverse ?? new Map(), settings });
  }
}

/** Parse only literal shell words, never evaluate shell input; preserve a composed standards tail verbatim. */
export function capExplicitRelatedGate({ gate, uncapped = false, runGit, readRepoFile, env = process.env, fileConfig = defaultFileConfig }) {
  if (uncapped) return { command: gate, gateUncapped: true };
  const match = /^(?:npx\s+)?vitest\s+related\s+/.exec(gate);
  if (!match) return { command: gate };
  const rest = gate.slice(match[0].length);
  const words = [];
  let word = '', quote = null, tail = '';
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (quote) { if (c === quote) quote = null; else if (quote === '"' && /[$`\\]/.test(c)) throw new Error('related gate requires literal paths'); else word += c; }
    else if (c === "'" || c === '"') quote = c;
    else if (c === '\\') { if (++i >= rest.length) throw new Error('incomplete gate escape'); word += rest[i]; }
    else if (rest.slice(i, i + 2) === '&&') { tail = rest.slice(i); break; }
    else if (/\s/.test(c)) { if (word) words.push(word); word = ''; }
    else if (/[|;&<>$`]/.test(c)) throw new Error('related gate requires literal paths');
    else word += c;
  }
  if (quote) throw new Error('incomplete related gate quote');
  if (word) words.push(word);
  const targets = [], options = [];
  // Discovery/filter values are not source targets. Preserve literal argv and refuse
  // unknown flags rather than silently changing the requested verification.
  const valueOptions = new Set(['--config', '--project', '--testNamePattern', '-t', '--exclude']);
  // PR #7323 — the options every previously stamped DEFAULT related gate carried (`--run --passWithNoTests
  // --testTimeout=N --hookTimeout=N`). A pending request from before the cap must convert, not be refused:
  // `--passWithNoTests` is already in every rewritten command, and stamped timeouts are kept as requested.
  const timeoutOptions = new Map([['--testTimeout', null], ['--hookTimeout', null]]);
  let defaultStamp = false;
  for (let i = 0; i < words.length; i++) {
    const token = words[i];
    if (token === '--run') continue;
    if (token === '--passWithNoTests') { defaultStamp = true; continue; }
    if (/^--bail(?:=\d+)?$/.test(token)) { options.push(token); continue; }
    const equals = token.indexOf('=');
    const name = equals < 0 ? token : token.slice(0, equals);
    if (timeoutOptions.has(name)) {
      const value = equals < 0 ? words[++i] : token.slice(equals + 1);
      // Bounded: 0 means "no timeout" to vitest and Node clamps a delay over 2^31-1 to 1 ms.
      if (!/^[1-9]\d*$/.test(value ?? '') || Number(value) > 2_147_483_647) throw new Error(`related gate option ${name} requires a whole-number value from 1 to 2147483647`);
      if (timeoutOptions.get(name) !== null) throw new Error(`related gate option ${name} is repeated`);
      timeoutOptions.set(name, Number(value));
    } else if (valueOptions.has(name)) {
      const value = equals < 0 ? words[++i] : token.slice(equals + 1);
      if (!value || value.startsWith('-')) throw new Error(`related gate option ${name} requires a literal value`);
      options.push(name, value);
    } else if (token.startsWith('-')) {
      throw new Error(`unsupported related gate option ${token}; use supported options or --gate-uncapped`);
    } else targets.push(token);
  }
  if (!targets.length) throw new Error('related gate names no target file');
  targets.sort();
  const settings = resolveVerifySettings({ fileConfig, env }).values;
  const selection = relatedSelection({ targets, runGit, readRepoFile, settings });
  if (options.length && !selection.tests.length) throw new Error('related gate options require selected or named test suites; supply an explicit affected-test gate');
  // Stamped timeouts win. A fresh gate's unstamped one keeps this host's scaled default (none at factor 1). An old
  // DEFAULT stamp (`--passWithNoTests` marks it) carried exactly its requester's timeouts — none means factor 1 — so
  // nothing is filled from this host: a factor-1 requester and a factor-3 child must still match the default variant.
  const scaled = defaultStamp ? {}
    : Object.fromEntries(scaledTimeoutFlags(settings.testTimeoutFactor).trim().split(' ').filter(Boolean).map(f => f.split('=')));
  const timeouts = [...timeoutOptions].map(([name, value]) => [name, value ?? scaled[name]])
    .filter(([, value]) => value !== undefined).map(([name, value]) => ` ${name}=${value}`).join('');
  const flags = timeouts + (options.length ? ` ${options.map(shellQuote).join(' ')}` : '');
  let vitestCmd = explicitTestCommand(selection.tests, flags);
  // Shard exactly as the default gate would, so a converted old default stays recognized. A gate with its own
  // filter/config options is never sharded: the shard runner is only proven on the default's options.
  const shards = options.length ? null : shardPlan(selection.tests.length, settings);
  if (shards) { selection.shards = shards; vitestCmd = shardWrap(vitestCmd, shards, settings); }
  return { command: vitestCmd + (tail ? ` ${tail}` : ''), selection,
    notice: `explicit related gate capped (${targets.length} → ${selection.tests.length} tests)` };
}

/**
 * The working-tree changed set against the pinned merge-base: `{changedFiles, deletedFiles, untrackedFiles}`, or `null` when git
 * cannot answer (the caller then runs the full suite). Pure given `runGit`.
 * @param {{base: string, runGit: (args: string[]) => string}} args
 * @returns {{changedFiles: string[], deletedFiles: string[], untrackedFiles: string[]}|null}
 */
export function localChangedSet({ base = 'origin/main', runGit }) {
  const mergeBase = pinnedMergeBase({ base, runGit });
  if (!mergeBase) return null;
  // R984: whitespace is part of a Git path; never trim changed-file names.
  // PR 7008: decode Git's C-quoted form so callers (the privacy producer's lstat/read) get the real filename.
  const lines = (out) => gitPathLines(out);
  try {
    const tracked = lines(runGit(['diff', '--name-only', mergeBase]));
    const deletedFiles = lines(runGit(['diff', '--name-only', '--diff-filter=D', mergeBase]));
    const untracked = lines(runGit(['ls-files', '--others', '--exclude-standard']));
    return { changedFiles: Array.from(new Set([...tracked, ...untracked])).sort(), deletedFiles, untrackedFiles: untracked };
  } catch {
    return null;
  }
}

const DELETED_LOOKUP_EXTS = ['mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'json'];
const DELETED_LOOKUP_SOURCE_EXT = /\.(?:mjs|cjs|js|jsx|ts|tsx|mts|cts)$/;
const DELETED_LOOKUP_SHARED_ROOT = /^(.*?(?:^|\/)(?:__tests__|__fixtures__|__mocks__|test-utils|test-helpers)\/)/;
const DELETED_LOOKUP_MAX_BYTES = 8 * 1024 * 1024;

/**
 * DEL-ORPHAN-1: prove absence against the current tracked AND untracked tree, never graphCache.
 * Git failures and unreadable sources keep broad scope. Ambiguous matching records conservatively name
 * every candidate in that call. The caller owns Git execution bounds; oversized lookup inputs also refuse.
 */
function deletedPathLookup({ candidates, deletedFiles, runGit, readRepoFile }) {
  let stage = 'source reader';
  const boundedText = (text) => {
    if (typeof text !== 'string' || Buffer.byteLength(text) > DELETED_LOOKUP_MAX_BYTES)
      throw new Error('missing, malformed or oversized lookup text');
    return text;
  };
  const importers = new Map();
  const namedBy = new Map();
  const add = (map, path, file) => {
    if (!map.has(path)) map.set(path, new Set());
    map.get(path).add(file);
  };
  const needle = p => p.replace(DELETED_LOOKUP_SOURCE_EXT, '');
  const globEscape = s => s.replace(/[*?[\]\\]/g, '\\$&');
  const grep = (entries, root = '') => {
    stage = root ? `naming grep under ${root}` : 'repo naming grep';
    const needles = [...new Set(entries.map(([, n]) => n))];
    const args = ['grep', '--no-color', '--no-column', '--untracked', '--no-textconv', '-z', '-n', '-F',
      ...needles.flatMap(n => ['-e', n]), '--',
      ...DELETED_LOOKUP_EXTS.map(e => `:(glob)${globEscape(root)}**/*.${e}`),
      ':(exclude,glob)**/node_modules/**'];
    if (Buffer.byteLength(args.join('\0')) > 32_000) throw new Error('oversized lookup argv');
    let output;
    try { output = runGit(args); }
    catch (error) {
      // execFileSync throws on grep's ordinary no-match exit. No other failure proves absence.
      if (error?.status === 1 && !error.signal && !error.code
          && (typeof error.stdout === 'string' || Buffer.isBuffer(error.stdout)) && error.stdout.length === 0) return;
      throw error;
    }
    boundedText(output);
    // -z -n: filename NUL line-number NUL matching-line LF. Never use -o: needles may overlap.
    for (const raw of output.split('\n').filter(Boolean)) {
      const record = /^([^\0]+)\0([1-9][0-9]*)\0([^\0]*)$/.exec(raw);
      for (const [path, n] of entries) {
        if (!record || record[3].includes(n)) add(namedBy, path, record ? record[1] : raw);
      }
    }
  };
  try {
    if (typeof readRepoFile !== 'function') throw new Error('reader unavailable');
    stage = 'post-change ls-files';
    const listed = boundedText(runGit(['ls-files', '--cached', '--others', '--exclude-standard']));
    const deleted = new Set(deletedFiles);
    const files = [...new Set(gitPathLines(listed))].filter(f => !deleted.has(f) && isGraphSourceFile(f));
    const pathsByBase = new Map();
    for (const p of candidates) for (const base of specifierBasesResolvingTo(p)) add(pathsByBase, base, p);
    for (const file of files) {
      stage = `source read ${file}`;
      const text = boundedText(readRepoFile(file));
      // Preserve quoted strings (including URLs) while exposing imports across line/block comments.
      // Union with BOTH existing passes: a lexical ambiguity can add edges, never remove one.
      const withoutComments = text.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n\u2028\u2029]*/g,
        token => token.startsWith('/') ? ' ' : token);
      const bases = new Set([...relativeSpecifierBases(file, text),
        ...relativeSpecifierBases(file, text.replace(/\/\*[\s\S]*?\*\//g, ' ')),
        ...relativeSpecifierBases(file, withoutComments)]);
      for (const base of bases) for (const path of pathsByBase.get(base) ?? []) add(importers, path, file);
    }
    grep(candidates.map(p => [p, needle(p)]));
    const roots = new Map();
    for (const p of candidates) {
      const root = DELETED_LOOKUP_SHARED_ROOT.exec(p)?.[1];
      if (!root) continue;
      if (!roots.has(root)) roots.set(root, []);
      roots.get(root).push([p, needle(p.slice(root.length))]);
    }
    for (const [root, entries] of roots) grep(entries, root);
    const sorted = map => Object.fromEntries([...map].sort(([a], [b]) => a.localeCompare(b))
      .map(([p, files]) => [p, [...files].sort()]));
    return { status: 'ok', importers: sorted(importers), namedBy: sorted(namedBy) };
  } catch {
    return { status: 'error', reason: `DEL-ORPHAN-1: ${stage} incomplete — keep broad scope; restore readable evidence or supply an explicit affected-test --gate; use CI for exhaustive verification.` };
  }
}

/**
 * #4473 — a content hash of the CURRENT working tree against the pinned merge-base: the same "what will the
 * gate actually see" input {@link localChangedSet} derives (tracked diff, staged or not, plus untracked files),
 * but content-addressed rather than just a file list, so two calls with byte-identical tracked+untracked content
 * hash the SAME — even across separate process invocations (`request` then `request` again with no edit in
 * between), which is exactly what a file-list-only key cannot tell apart from "the same files, edited again".
 *
 * WHY THIS EXISTS. `verify-lane.mjs`'s marker is keyed only to `headSha` (the commit) — but a worker iterating
 * with UNCOMMITTED edits never moves `headSha` at all, while the gate's own inputs (`resolveDefaultGate` /
 * {@link localChangedSet}) are keyed off the WORKING TREE, not the commit. Before this, `request`/bare `verify`
 * unconditionally discarded any existing terminal record and started a fresh `running` marker on every call,
 * which `verify-dispatch.mjs` then re-ran to completion — the exact "same lane+sha verified repeatedly" waste
 * this item's transcript evidence measured. A content hash lets the caller tell "truly unchanged since the last
 * terminal record" (safe to answer from cache) apart from "same commit, but the tree moved since" (must re-run) —
 * a same-`headSha` check ALONE cannot make that distinction and would risk a false green.
 *
 * Returns `null` when git cannot answer (no computable merge-base, or a git failure) — the caller MUST treat
 * `null` as unknown, never as a fixed/comparable value (fail closed, same posture as {@link localChangedSet}).
 *
 * `fileMode` (PR #2982 review) reads an untracked path's `lstat` mode. The tracked diff already carries mode
 * changes (`old mode`/`new mode`), but `git hash-object` is content-only, so an untracked executable that loses
 * its execute bit would otherwise hash identically while the gate running it now fails. Omitted ⇒ `null` (fail
 * closed) whenever there is an untracked file, so a caller can never silently get a mode-blind key.
 * @param {{base?: string, runGit: (args: string[]) => string, fileMode?: (path: string) => number}} args
 * @returns {string|null}
 */
export function computeWorkingTreeHash({ base = 'origin/main', runGit, fileMode }) {
  const mergeBase = pinnedMergeBase({ base, runGit });
  if (!mergeBase) return null;
  try {
    // The tracked diff (staged + unstaged) against the merge-base — the same shape `localChangedSet`'s
    // `tracked` derives, but the full patch text (content), not just names.
    const trackedDiff = runGit(['diff', mergeBase, '--']);
    // `-z`: NUL-separated and never C-quoted, so a non-ASCII / newline-bearing path reaches `hash-object` as the
    // real filename instead of a quoted string it cannot find (which used to fail the whole hash closed).
    const untracked = String(runGit(['ls-files', '-z', '--others', '--exclude-standard']))
      .split('\0').filter(Boolean).sort();
    if (untracked.length && typeof fileMode !== 'function') return null;
    // Each untracked file's OWN content hash (`git hash-object`, deterministic and reads the file itself) plus
    // its file type + full permission bits (any x bit alone would miss 755 → 655, which the owner can no longer
    // execute) — never mtime/size, which can change with no content change and hash-flap.
    const untrackedDigest = untracked
      .map((f) => `${f}:${(fileMode(f) & 0o177777).toString(8)}:${String(runGit(['hash-object', '--', f])).trim()}`)
      .join('\n');
    return createHash('sha256').update(trackedDiff).update('\u0000').update(untrackedDigest).digest('hex');
  } catch {
    return null;
  }
}

/**
 * #4473 (PR #2982 round-2 review) — the tree hash a finished run may record: the start-of-run hash, but only when
 * every later sample (just before the gate ran, just after it exited) still equals it. A worker editing during
 * the admission wait or the gate itself means the gate saw a different tree than the one hashed at start, so the
 * run's result must not be cacheable for either — `null`, which never matches (fail closed). Known limit: an edit
 * made AND reverted entirely between two samples is invisible to sampling; this narrows the window, it cannot
 * close it.
 * @param {...(string|null|undefined)} samples - the tree hashes in the order they were taken
 * @returns {string|null}
 */
export function stableTreeHash(...samples) {
  if (!samples.length || samples.some((h) => typeof h !== 'string' || !h)) return null;
  return samples.every((h) => h === samples[0]) ? samples[0] : null;
}

/** A full or abbreviated hex commit sha — never a ref name, a flag-shaped string, or anything else `git diff`
 *  could misread as an option. `recordSha` comes off the `.lane-verify` marker (JSON on disk, not literally
 *  attacker input, but not a value this function itself produced either); validating its SHAPE before it ever
 *  reaches a revision-argument position is cheap and removes the question entirely. */
const HEX_SHA_RE = /^[0-9a-f]{7,40}$/i;

/**
 * #4296 — of the files that changed between a lane-verify marker's RECORDED sha and the `headSha` about to land,
 * which are still LANE-RELEVANT — i.e. part of THIS lane's own diff against `base` (default `origin/main`) either
 * as of the record OR as of `headSha`? Pure given `runGit`.
 *
 * WHY THIS IS THE RIGHT KEY. Today's finish-guard (`verifyGateDecision` in `lane-verify.mjs`) keys a marker's
 * validity to an EXACT sha match, so any new commit — including a no-op merge of `base` that conflicts only on a
 * file the lane itself never touches — invalidates a green marker and forces a full re-run (the evidence in this
 * item: a mid-work merge that conflicted solely on `ci-heal-pr-dispatch.mjs`, outside the lane's own touch-set).
 * The fix reuses the SAME "what does this lane actually touch" shape `resolveDefaultGate`/{@link localChangedSet}
 * already derive for gate selection — a diff against `base` — as the validity key, instead of the raw commit
 * identity: a marker recorded for an EARLIER sha still covers `headSha` when the overlap here is empty.
 *
 * WHY RECOMPUTING THE RELEVANT SET FRESH (never reusing whatever set the recorded run itself saw) is what makes
 * a no-op merge of `base` safe, with no special-casing for "was this a merge": after merging `base` forward, a
 * file `base` alone changed — one the lane never touches — is now IDENTICAL between `headSha` and the
 * (also-advanced) `base`, so a fresh diff against `base` no longer lists it at all. A file the lane genuinely
 * edited stays in the relevant set no matter how it arrived (a direct edit, brought back by a merge, whatever).
 *
 * WHY THE RELEVANT SET IS THE UNION OF "relevant at `recordSha`" AND "relevant at `headSha`" — NOT `headSha`
 * alone. Filtering only against `diff(base, headSha)` misses the case where the LANE ITSELF reverts one of its
 * own already-verified edits (undoes a change, or a later commit deletes a file back to `base`'s content) while
 * another lane edit remains: the reverted file is real changedSinceRecord (its content differs between
 * `recordSha` and `headSha`), but once reverted it is IDENTICAL to `base` again, so a `headSha`-only relevant set
 * silently drops it — carrying the old green forward onto a tree whose revert was never verified. Folding in
 * `diff(base, recordSha)` too closes this: a file relevant at EITHER end stays relevant, whichever side of the
 * revert `headSha` lands on — which is why this function takes TWO merge-base calls, not one.
 *
 * ACCEPTED LIMITATION (deliberately not closed here). "Lane-relevant" means "in the lane's own diff vs `base`" —
 * the SAME proxy `resolveDefaultGate` already uses for gate SELECTION, per this item's own instruction to reuse
 * it. It does not follow the import/dependency graph: a merge that changes a file the lane never touched but the
 * lane's OWN files import (or otherwise depend on) carries the old green forward even though that upstream
 * file's new content was never locally verified — a real LOOSENING of the local gate versus the pre-#4296
 * exact-sha check, which forced a re-verify on ANY new commit including this one. What keeps this safe to ship
 * is that the required CI `test` check independently runs the FULL suite on the PR regardless of this local
 * marker (the same backstop `resolveDefaultGate`'s own diff-driven test shrink already leans on, per this file's
 * header) — never a claim that the pre-#4296 base was "no safer": it was, for this one local signal. Closing the
 * gap fully means intersecting with `resolveDefaultGate`'s own `referencedTests`/`targets` (which follow
 * `vitest related`'s import graph) rather than only `changedFiles` — left for a follow-up, since that graph walk
 * is exactly the same "reachable from what changed" shape this function already reuses, and widening it is a
 * genuine feature, not a fix.
 *
 * @param {{recordSha: string|null|undefined, headSha: string|null|undefined, base?: string,
 *   runGit: (args: string[]) => string}} args
 * @returns {string[]|null} the overlap — empty means the marker still covers `headSha`. `null` means git could
 *   not answer (an unreadable ref, `recordSha` unreachable, no computable merge-base) — the caller MUST treat
 *   `null` as unknown, never as "no overlap" (fail closed, same posture as {@link localChangedSet}'s `null`).
 *   CONTRACT ON `runGit`: this function fails closed ONLY if a git failure actually THROWS — exactly the same
 *   contract {@link localChangedSet} and {@link pinnedMergeBase} in this same file already rely on. A `runGit`
 *   that swallows a failure into an empty string (a `tryGit`-shaped helper) would read "recordSha unreachable"
 *   as "nothing changed" and fail OPEN. Both real callers (`we:scripts/verify-lane.mjs`'s `git`,
 *   `we:scripts/pr-land.mjs`'s `gitC`) are bare `execFileSync` wrappers that throw on a non-zero exit — never
 *   their `tryGit` siblings, which is exactly what makes this safe; this is a contract on the caller, not
 *   something this function can enforce from inside itself without another git call.
 */
export function laneRelevantChangeSince({ recordSha, headSha, base = 'origin/main', runGit }) {
  if (!recordSha || !headSha) return null;
  if (recordSha === headSha) return [];
  if (!HEX_SHA_RE.test(recordSha) || !HEX_SHA_RE.test(headSha)) return null;
  const lines = (out) => Array.from(new Set(gitPathLines(out, { trim: true }))).sort();
  const relevantAgainstBase = (sha) => {
    // Pinned explicitly to `sha`, NEVER the literal `HEAD` {@link pinnedMergeBase} uses — a caller may verify a
    // `headSha` that is not (or is no longer) this checkout's actual current HEAD (e.g. an explicit `--sha=`).
    const mergeBase = String(runGit(['merge-base', base, sha])).trim() || null;
    if (!mergeBase) return null;
    return lines(runGit(['diff', '--name-only', '--no-renames', mergeBase, sha, '--']));
  };
  try {
    // The trailing `--` separates the two revisions from a pathspec (there is none) so a validly-hex-shaped but
    // still-unexpected value can never be read as a path or a further option either.
    // A backlog card / .md doc after the marker carries no code to verify: drop those paths from the net diff
    // (--no-renames so a code file renamed to a .md name still lists its old path). A marker for a commit that is
    // NOT an ancestor of headSha is refused (`--is-ancestor` exits 1 -> runGit throws -> null).
    runGit(['merge-base', '--is-ancestor', recordSha, headSha]);
    const changedSinceRecord = lines(runGit(['diff', '--name-only', '--no-renames', recordSha, headSha, '--']))
      .filter((f) => !isCarriedDocPath(f));
    if (changedSinceRecord.length === 0) return [];
    // The UNION of "relevant at record time" and "relevant at headSha" — see the header doc above for why
    // `headSha` alone misses a lane-side revert of its own already-verified work.
    const relevantAtHead = relevantAgainstBase(headSha);
    if (!relevantAtHead) return null;
    const relevantAtRecord = relevantAgainstBase(recordSha);
    if (!relevantAtRecord) return null;
    const stillRelevant = new Set([...relevantAtHead, ...relevantAtRecord]);
    return changedSinceRecord.filter((f) => stillRelevant.has(f));
  } catch {
    return null;
  }
}

/**
 * #4296 (converge round 1, simplicity juror) — the ONE guard for "is there even a stale-sha record worth
 * computing an overlap for", so `we:scripts/verify-lane.mjs` (both the bare `check` path and the `check --wait=`
 * resolver) and `we:scripts/pr-land.mjs`'s finish-guard share ONE implementation instead of three independent
 * copies of the same `record && !record.corrupt && record.sha && record.sha !== headSha` condition — the drift
 * risk the finding named: a future change to what counts as a comparable record only has to land here. Pure
 * given `runGit`; wraps {@link laneRelevantChangeSince}.
 * @param {{record: object|null, headSha: string|null|undefined, base?: string, runGit: (args: string[]) => string}} args
 * @returns {string[]|null|undefined} `undefined` when there is nothing to compute (no record, a corrupt one, no
 *   recorded sha, or an exact match — {@link laneRelevantChangeSince} already short-circuits an exact match to
 *   `[]`, but skipping the call entirely here also skips the pointless git IO). Otherwise {@link laneRelevantChangeSince}'s own `string[]|null`.
 */
export function laneRelevantChangeSinceForRecord({ record, headSha, base = 'origin/main', runGit }) {
  if (!record || record.corrupt || !record.sha || record.sha === headSha) return undefined;
  return laneRelevantChangeSince({ recordSha: record.sha, headSha, base, runGit });
}

/** The vitest test files that contain any of `needles` as a fixed string (`git grep -l -F`). `git grep` exits 1
 *  on no match, which `runGit` surfaces as a throw — that is "no referencing tests", not an error. Pure given
 *  `runGit`. */
export function testsNaming(needles, runGit) {
  if (!needles.length) return [];
  const args = ['grep', '-l', '-F'];
  for (const n of needles) args.push('-e', n);
  // Every vitest test-file suffix (`*.test.*`, incl. jsx/cts). `*.spec.*` is deliberately absent: in this
  // constellation `.spec.*` files are Playwright specs, which vitest's own `include` never runs.
  args.push('--', ...VITEST_TEST_PATHSPECS);
  try {
    return String(runGit(args)).split('\n').map((s) => s.trim()).filter(Boolean).sort();
  } catch {
    return [];
  }
}

const VITEST_SEGMENT = /^(?:npx\s+)?vitest\s+(related|run)(?=\s|$)/;
const CHECK_STANDARDS_SEGMENT = /^npm\s+run\s+check:standards(?=\s|$)/;
/** The only vitest flags an explicit gate may carry. Anything else can silence or redirect the run:
 *  `--passWithNoTests`, `--config`/`--root`/`--dir` (point at other code), `--reporter` (arbitrary module),
 *  `--exclude`, `-t`/`--testNamePattern` (select zero tests). */
const ALLOWED_VITEST_FLAG = /^--(?:run|bail(?:=\d+)?)$/;

/**
 * When the DEFAULT local selection is blocked (config / dependency / unknown / oversized diff — the highest-risk
 * surfaces), an agent must supply its own `--gate`. That string becomes the recorded `suites` and a green marker
 * satisfies the mandatory landing check, so it may not be an arbitrary command (`true`, `exit 0`, `vitest … || true`).
 * Accept only `&&`-joined segments of `vitest related|run <targets…> [--run|--bail]` /
 * `npm run check:standards …`, at least one of which really runs tests (`vitest related` needs at
 * least one target; no flag that can silence or redirect the run — see {@link ALLOWED_VITEST_FLAG}),
 * with no `;`, `|`, `||`, lone `&`, backticks, `$(…)` or redirections. A SHAPE check,
 * not proof of strength — CI still runs the full suite. Pure.
 * @param {string} gate
 * @returns {string|null} a refusal reason, or `null` when the gate shape is acceptable
 */
export function explicitGateRefusal(gate) {
  const text = String(gate ?? '').trim();
  if (!text) return 'the explicit gate is empty';
  if (/[;|`<>\n\r]|\$\(/.test(text) || text.replaceAll('&&', '').includes('&')) {
    return 'the explicit gate contains a shell operator other than `&&` (`;`, `|`, `||`, `&`, backticks, `$(…)`, redirection)';
  }
  let runsTests = false;
  for (const segment of text.split('&&').map((s) => s.trim())) {
    const vitest = VITEST_SEGMENT.exec(segment);
    if (vitest) {
      const tokens = segment.slice(vitest[0].length).split(/\s+/).filter(Boolean);
      const badFlag = tokens.find((t) => t.startsWith('-') && !ALLOWED_VITEST_FLAG.test(t));
      if (badFlag) return `\`${badFlag}\` is not an allowed flag in an explicit gate (only --run and --bail; others can silence or redirect the run)`;
      if (vitest[1] === 'related' && !tokens.some((t) => !t.startsWith('-'))) return '`vitest related` in the explicit gate names no target file';
      runsTests = true;
    } else if (!CHECK_STANDARDS_SEGMENT.test(segment)) {
      return 'every `&&` segment of the explicit gate must be `vitest related|run <targets>` or `npm run check:standards`';
    }
  }
  if (!runsTests) return 'the explicit gate runs no tests (check:standards alone is not an affected-test gate)';
  return null;
}

// Advisory evidence only: these readers never choose, run or record a gate.
const MAX_PREP_BYTES = 128 * 1024;
const MAX_PREP_ENTRIES = 2048;
const safeTestPath = path => typeof path === 'string' && path.length <= 240
  && /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*(?![\s\S])/.test(path)
  && !path.split('/').some(part => part === '.' || part === '..' || part.startsWith('-'))
  && isVitestTestFile(path);
const cleanDiagnostic = value => stripVTControlCharacters(String(value)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\p{Cf}]/gu, '');

function prepGateHint({ repo, runGit, prepDir }) {
  let key, step;
  try {
    const slug = canonicalRepoSlug(runGit(['remote', 'get-url', 'origin']));
    key = slug?.startsWith('github.com/') ? repoKeyForSlug(slug.slice('github.com/'.length)) : null;
    step = /^(?:lane|fix|build|codex)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?![\s\S])/.exec(runGit(['branch', '--show-current']))?.[1];
    if (!key || !step || step.length > 120) return { reason: 'prep-identity-unavailable' };
  } catch { return { reason: 'prep-identity-unavailable' }; }
  try {
    if (!lstatSync(prepDir).isDirectory()) return { reason: 'prep-unreadable' };
    const matches = [];
    const directory = opendirSync(prepDir);
    try {
      for (let count = 0; ; count++) {
        if (count > MAX_PREP_ENTRIES) return { reason: 'prep-limit' };
        const entry = directory.readSync();
        if (!entry) break;
        if (entry.name.startsWith(`${step}-prep-`) && entry.name.endsWith('.md')) matches.push(entry.name);
      }
    } finally { directory.closeSync(); }
    if (matches.length !== 1) return { reason: matches.length ? 'prep-ambiguous' : 'prep-missing' };
    const path = join(prepDir, matches[0]);
    // Do not follow a planted link or block reading a FIFO/device. Bound the actual read as well as stat.
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let text;
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile()) return { reason: 'prep-unreadable' };
      if (stat.size > MAX_PREP_BYTES) return { reason: 'prep-limit' };
      const bytes = Buffer.alloc(MAX_PREP_BYTES + 1);
      const length = readSync(fd, bytes, 0, bytes.length, 0);
      if (length > MAX_PREP_BYTES) return { reason: 'prep-limit' };
      if (length !== stat.size || fstatSync(fd).size !== stat.size) return { reason: 'prep-incomplete' };
      text = bytes.subarray(0, length).toString('utf8');
    } finally { closeSync(fd); }
    if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufffd\p{Cf}]/u.test(text)) return { reason: 'prep-invalid' };
    const section = name => text.match(new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'))?.[1];
    const acceptance = section('Acceptance');
    const tiers = acceptance?.match(/^\d+\. .*Tier-1[^\n]*\n?(?:(?!^\d+\. )[\s\S])*?(?=^\d+\. |$(?![\s\S]))/gm) ?? [];
    if (tiers.length !== 1) return { reason: 'prep-invalid' };
    const commands = [...tiers[0].matchAll(/`([^`\n]*)`/g)].map(match => match[1]).filter(command => command.includes('vitest'));
    if (commands.length !== 1) return { reason: 'prep-invalid' };
    const command = commands[0].replace(/^node scripts\/readiness\/heavy-admission\.mjs run -- /, '');
    const testFile = /^npx vitest run ([A-Za-z0-9_./-]+)(?![\s\S])/.exec(command)?.[1];
    if (!safeTestPath(testFile)) return { reason: 'prep-invalid' };
    const file = tiers[0].match(/^\s*File:\s*`?([^`\s]+)`?\.?\s*$/m)?.[1]?.replace(/\.$/, '');
    if (file && file !== testFile && file !== `${key}:${testFile}`) return { reason: 'prep-invalid' };
    const scope = section('Scope');
    if (!scope || !scope.split(/[\s`,]+/).includes(`${key}:${testFile}`)) return { reason: 'prep-repo-mismatch' };
    const target = join(repo, testFile);
    const relativeTarget = relative(realpathSync(repo), realpathSync(target));
    if (relativeTarget !== testFile.split('/').join(sep) || !lstatSync(target).isFile()) return { reason: 'prep-invalid' };
    return { reason: 'prep-tier-1', testFile, argv: ['npx', 'vitest', 'run', testFile] };
  } catch { return { reason: 'prep-unreadable' }; }
}

/** Refusal stays exit 3 regardless of whether advisory prep evidence is available. */
export function selectionRequiredResult({ sha = null, gate, repo, runGit, prepDir = join(handoffHome(), 'designs') }) {
  const hint = prepGateHint({ repo, runGit, prepDir });
  const selectionDetail = cleanDiagnostic(describeGate(gate));
  return { sha, status: 'selection-required', reason: 'local-selection-bound', ok: false, exitCode: 3,
    redCause: 'refused', redCauseFiles: [], hint, selectionDetail,
    detail: `${selectionDetail}\nlocal-selection-bound: supply --gate with an explicit affected-test command.`
      + (hint.testFile ? ` Suggested Tier-1 gate (advisory only): --gate="npx vitest run ${hint.testFile}".`
        : ` No prep suggestion (${hint.reason}); inspect the prep and supply --gate manually, or use CI for exhaustive verification.`) };
}

/** Read either output channel; conflicting/incomplete evidence cannot provide a suggestion. */
export function selectionRefusalFromOutput({ status, signal, error, stdout = '', stderr = '' } = {}) {
  if (status !== 3 || signal || error) return null;
  const records = [];
  for (const output of [stdout, stderr]) {
    if (typeof output !== 'string' || output.length > MAX_PREP_BYTES) return null;
    for (const line of output.split('\n').filter(line => line.trim().startsWith('{'))) {
      let value;
      try { value = JSON.parse(line); } catch { return null; }
      if (value?.reason !== 'local-selection-bound' || value.status !== 'selection-required'
        || value.ok !== false || value.redCause !== 'refused') return null;
      records.push(value);
    }
  }
  if (!records.length || records.some(record => JSON.stringify(record) !== JSON.stringify(records[0]))) return null;
  const value = records[0];
  const testFile = value.hint?.testFile;
  const suggested = safeTestPath(testFile) && value.hint.reason === 'prep-tier-1'
    && JSON.stringify(value.hint.argv) === JSON.stringify(['npx', 'vitest', 'run', testFile]);
  // Reconstruct the displayed command from validated argv; never echo arbitrary prep/output command text.
  const hint = suggested ? { reason: 'prep-tier-1', testFile, argv: ['npx', 'vitest', 'run', testFile] }
    : { reason: /^prep-[a-z0-9-]{1,50}(?![\s\S])/.test(value.hint?.reason ?? '') ? value.hint.reason : 'prep-invalid' };
  return { status: 'refused', ok: false, exitCode: 3, reason: 'local-selection-bound', redCause: 'refused', hint,
    detail: (typeof value.selectionDetail === 'string' ? `${cleanDiagnostic(value.selectionDetail)}\n` : '')
      + 'local-selection-bound: supply --gate with an explicit affected-test command.'
      + (suggested ? ` Suggested Tier-1 gate (advisory only): --gate="npx vitest run ${testFile}".`
        : ` No prep suggestion (${hint.reason}); inspect the prep and supply --gate manually, or use CI for exhaustive verification.`) };
}

/** Human-readable default selection and its reasons, before execution. Pure. */
export function describeGate(gate) {
  const text = describeGateBody(gate);
  // #xgqwuq5 — say which diff the selection came from and why, right under the selected/fallback line (xpnhz4o).
  const mode = gate?.decision?.selectionMode;
  if (!mode) return text;
  const line = mode.mode === 'since-last-green'
    ? `  selection mode: since-last-green — delta ${mode.base.slice(0, 8)}..HEAD only (${mode.reason})`
    : `  selection mode: pr — whole PR diff vs origin/main (${mode.reason})`;
  const [first, ...rest] = text.split('\n');
  return [first, line, ...rest].join('\n');
}

function describeGateBody({ command, decision, scanCommands = [] }) {
  if (decision.mode === 'card-only-skip') return `verify-lane gate: SKIPPED — card-only diff (CI's definition, scripts/ci-card-only.mjs); CI runs the full check:standards and stays the merge authority.`;
  if (decision.mode === 'blocked') return `verify-lane gate: BLOCKED selection — ${decision.reasons.join('; ')}`;
  const out = [];
  if (decision.mode === 'full') {
    out.push('verify-lane gate: FULL — the whole unit tier plus standards');
  } else if (decision.mode === 'shrink') {
    out.push(`verify-lane gate: SELECTED tests only — ${decision.changedFiles.length} changed path(s) → \`vitest related\` on ${decision.targets.length} target(s) (${decision.referencedTests.length} added because they name a changed file). CI still runs the full suite.`);
    if (decision.selection) out.push(`  related-test selection: ${decision.selection.status} — ${decision.selection.reason}`
      + (decision.selection.hubs?.length ? ` (hubs: ${decision.selection.hubs.map((h) => `${h.file} ${h.direct}/${h.transitive}`).join(', ')})` : ''));
  } else {
    out.push('verify-lane gate: FULL SUITE (fallback) — the diff could not be safely scoped:');
  }
  for (const r of decision.reasons || []) out.push(`  - ${r}`);
  if (scanCommands.length) out.push(`  repo-scanning tests (#3887, not reachable by \`vitest related\`): ${scanCommands.length} command(s), scoped to the changed files where the test supports it`);
  if (decision.standards?.run === false) out.push(`  check:standards: ${decision.standards.reason}`);
  out.push(`  command: ${command}`);
  return out.join('\n');
}


/** Extract the first text-mode standards error's rule id or bounded message (#5141). */
export function firstStandardsErrorId(text) {
  const message = stripVTControlCharacters(text).match(/^[\t ]*error[\t ]+([^\r\n]+)/m)?.[1].trim();
  return message ? (message.match(/^([a-z0-9][a-z0-9-]*):/i)?.[1] ?? message).slice(0, 200) : null;
}

/** Derive non-gating telemetry from one phase's final command result (#5141). */
export function buildPhaseOutcome({ kind, exitCode, signal, failureDetails, output, decision }) {
  if (exitCode == null && !signal) return { result: 'skipped' };
  if (exitCode === 0 && !signal) return { result: 'pass' };
  const file = failureDetails?.tests?.[0]?.file;
  const fallback = signal ? `signal ${signal}` : `exit ${exitCode}`;
  const reason = kind === 'standards'
    // Output over the capture cap is null; the collector's bounded tail still holds the last error lines.
    ? firstStandardsErrorId(output ? `${output.stdout ?? ''}\n${output.stderr ?? ''}` : failureDetails?.summary ?? '') ?? fallback
    : file || fallback;
  return { result: 'fail', reason: reason.slice(0, 200), ...(kind === 'vitest' ? {
    source: file && decision?.referencedTests?.includes(file) && !decision?.relatedFiles?.includes(file)
      ? 'literal-reference' : 'import-graph',
  } : {}) };
}

/**
 * #99 — the always-run guard command: the declared `alwaysRunTests` files that exist in this checkout and are not
 * already run by a scan command, as ONE `vitest run` (one startup). Independent of the related selection, so a small
 * or truncated selection can never skip them. Null when nothing applies (empty set, sibling checkout, no test half).
 * Pure over the injected `fileExists`. With `reportFile` the run ALSO writes vitest's JSON report there (the default
 * reporter stays on, so failure output is unchanged): vitest treats file arguments as filters, so a guard its config
 * excludes is dropped silently while the others still pass — `alwaysRunInventory` reads the report to prove each ran.
 * @returns {{command: string|null, declared: string[], files: string[], skipped: string[]}}
 */
export function alwaysRunPlan({ declared = [], fileExists, scanCommands = [], testTimeoutFactor = 1, reportFile = null } = {}) {
  const wanted = [...new Set(declared.map(f => typeof f === 'string' ? f.replace(/^\.\//, '') : f))];
  const files = [], skipped = [];
  for (const f of wanted) {
    // Defence in depth behind the settings validation: an entry is a file argument, never a vitest option.
    if (typeof f !== 'string' || !f || f.startsWith('-')) skipped.push(f);
    else if (typeof fileExists === 'function' && !fileExists(f)) skipped.push(f);
    else if (scanCommands.some(c => c.includes(shellQuote(f)))) skipped.push(f);
    else files.push(f);
  }
  const reporter = reportFile ? ` --reporter=default --reporter=json --outputFile.json=${shellQuote(reportFile)}` : '';
  const command = files.length ? `npx vitest run ${files.map(shellQuote).join(' ')}${reporter}${scaledTimeoutFlags(testTimeoutFactor)}` : null;
  return { command, declared: wanted, files, skipped };
}

/**
 * #99 — which planned guard files appear in vitest's executed-file inventory (its JSON report). Pure. A planned file
 * missing from the report was excluded or matched no test; an absent / unparseable report proves nothing, so every
 * file is missing (`reason: 'inventory-unavailable'`). Supported Vitest 1.x JSON evidence requires a nonempty
 * `assertionResults` array containing only known statuses, with at least one passed or failed assertion. Missing,
 * malformed, unknown-status and entirely skipped/pending/todo inventories prove no execution. File status alone
 * proves nothing; a failed assertion counts as executed, while the run's own exit code keeps verification red.
 * @param {{reportText: string|null|undefined, files: string[], cwd: string}} a
 * @returns {{executed: string[], missing: string[], reason: 'ok'|'inventory-unavailable'}}
 */
export function alwaysRunInventory({ reportText, files = [], cwd }) {
  let names;
  try {
    const parsed = JSON.parse(String(reportText ?? ''));
    if (!parsed || !Array.isArray(parsed.testResults)) throw new Error('no testResults');
    const ranSomething = (r) => Array.isArray(r?.assertionResults) && r.assertionResults.length > 0
      && r.assertionResults.every(a => ['passed', 'failed', 'skipped', 'pending', 'todo'].includes(a?.status))
      && r.assertionResults.some(a => a.status === 'passed' || a.status === 'failed');
    names = new Set(parsed.testResults.filter(ranSomething)
      .map(r => relative(cwd, String(r?.name ?? '')).split(sep).join('/').replace(/^\.\//, '')));
  } catch {
    return { executed: [], missing: [...files], reason: 'inventory-unavailable' };
  }
  const executed = files.filter(f => names.has(f.replace(/^\.\//, '')));
  return { executed, missing: files.filter(f => !executed.includes(f)), reason: 'ok' };
}

/** Build normalized, non-gating phase telemetry for verify markers and CLI results (#5141). */
export function buildVerifyPhases({ admissionWaitMs, vitestMs, scanMs, standardsMs, gateMs, decision, outcomes = {}, admission, alwaysRun }) {
  const ms = value => Number.isFinite(value) ? Math.round(value) : null;
  const admissionMode = admission?.mode === 'phase' ? 'phase' : 'gate';
  const admissionPhases = admissionMode === 'phase' ? admission.phases ?? {} : null;
  const standardsOutcome = decision?.standards?.run === false
    ? { result: 'skipped', reason: decision.standards.reason } : { result: 'skipped' };
  return {
    admissionMode,
    admissionPhases,
    settingsSource: decision?.settingsSource ?? null,
    standardsPolicy: decision?.standards?.policy ?? null,
    relatedMode: decision?.relatedMode ?? null,
    testTimeoutFactor: decision?.testTimeoutFactor ?? null,
    admissionWaitMs: ms(admissionPhases ? Object.values(admissionPhases).reduce((sum, phase) => sum + phase.waitedMs, 0) : admissionWaitMs),
    vitestMs: ms(vitestMs),
    scanMs: ms(scanMs),
    standardsMs: ms(standardsMs),
    gateMs: ms(gateMs),
    targetFileCount: Array.isArray(decision?.targets) ? decision.targets.length : null,
    changedFileCount: Array.isArray(decision?.changedFiles) ? decision.changedFiles.length : null,
    importGraphTargetCount: Array.isArray(decision?.relatedFiles) ? decision.relatedFiles.length : null,
    literalReferenceTargetCount: Array.isArray(decision?.referencedTests) && Array.isArray(decision?.relatedFiles)
      ? decision.referencedTests.filter(file => !decision.relatedFiles.includes(file)).length : null,
    // #5128 — what the related-test selection ran and why; `status: 'selection-truncated'` means farther tests were left to CI.
    selection: decision?.selection ? {
      ...(decision.selection.shards ? { shards: decision.selection.shards } : {}),
      status: decision.selection.status, tests: decision.selection.tests?.length ?? decision.selection.selectedTestCount, fullTestCount: decision.selection.fullTestCount,
      selectedTestCount: decision.selection.selectedTestCount, directTestCount: decision.selection.directTestCount,
      droppedCount: decision.selection.droppedCount, depth: decision.selection.depth, maxDepth: decision.selection.maxDepth,
      maxTests: decision.selection.maxTests, hubs: decision.selection.hubs, reason: decision.selection.reason,
    } : null,
    // #99 — the always-run guard files planned, whether they actually executed (`ran` is empty when an earlier red or
    // a signal stopped the gate first), the files declared but skipped, and the result.
    // `ran` is vitest's own executed-file inventory when one was read; `missing` are planned guards it did NOT execute.
    ...(alwaysRun ? { alwaysRun: { planned: alwaysRun.files, ran: alwaysRun.executed === true ? (alwaysRun.ran ?? alwaysRun.files) : [], executed: alwaysRun.executed === true,
      missing: alwaysRun.missing ?? [], skipped: alwaysRun.skipped, ms: ms(alwaysRun.ms), result: alwaysRun.result ?? null } } : {}),
    // The guard's own outcome appears only when it ran, so a scanner's `scan` outcome is never replaced by it.
    outcomes: Object.fromEntries([...['vitest', 'scan', 'standards'], ...(outcomes.guard ? ['guard'] : [])].map(kind => [kind, outcomes[kind] ?? (kind === 'standards' ? standardsOutcome : { result: 'skipped' })])),
  };
}

/** Format the available phase telemetry as one short stderr line (#5141). */
export function formatVerifyPhases(phases) {
  const fields = { admission: phases.admissionWaitMs, vitest: phases.vitestMs, scan: phases.scanMs,
    standards: phases.standardsMs, gate: phases.gateMs, targets: phases.targetFileCount, changed: phases.changedFileCount };
  const counts = { alwaysRun: phases.alwaysRun ? (phases.alwaysRun.executed ? `${phases.alwaysRun.ran.length}files/${phases.alwaysRun.ms ?? '?'}ms` : 'not-run') : null, selection: phases.selection ? `${phases.selection.status}(${phases.selection.selectedTestCount}/${phases.selection.fullTestCount})` : null, graph: phases.importGraphTargetCount, literal: phases.literalReferenceTargetCount, related: phases.relatedMode, timeoutFactor: phases.testTimeoutFactor, standardsPolicy: phases.standardsPolicy, admission: phases.admissionMode };
  return ['phaseMs', ...Object.entries(fields).filter(([, value]) => value != null)
    .map(([name, value]) => `${name}=${value}`),
  ...Object.entries(phases.outcomes ?? {}).map(([name, outcome]) =>
    `${name}=${outcome.result}${outcome.reason ? `(${outcome.reason.replace(/[\r\n\u2028\u2029]/g, ' ')})` : ''}`),
  ...Object.entries(counts).filter(([, value]) => value != null).map(([name, value]) => `${name}=${value}`),
  ...(phases.settingsSource ? [`settingsSource=${JSON.stringify(phases.settingsSource)}`] : []),
  ...Object.entries(phases.admissionPhases ?? {}).map(([name, phase]) => `${name}Wait=${phase.waitedMs}(${phase.lane})`)].join(' ');
}

/** A path whose change carries no code: a `.md` under backlog/ (card) or docs/ ONLY — never a root `README.md`. */
function isCarriedDocPath(f) {
  return (isCardPath(f) || isDocsPath(f)) && /^(?:backlog|docs)\/.+\.md$/.test(f);
}
