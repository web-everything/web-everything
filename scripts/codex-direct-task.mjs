#!/usr/bin/env node
/**
 * codex-direct-task.mjs — a PERSONAL, manually-invoked escape hatch: delegate one real coding task to Codex
 * CLI's agentic (tool-bearing) mode, for a Claude Code operator whose own usage is running low.
 *
 * NOT PART OF THE PRODUCT'S OWN DISPATCH PIPELINE. This is deliberately a different thing from the two other
 * Codex-related builds landing the same night:
 *   - `we:scripts/lib/codex-judge-spawn.mjs` (#xqa9ttq) — Codex as a TOOL-FREE, SCHEMA-CONSTRAINED judge/juror
 *     seated inside the review pipeline. That module's argv/parsing pattern is mirrored here where it applies
 *     (the stdin-trap avoidance, JSONL-is-a-stream discipline, parent-imposed timeout wall), but the MODE is
 *     the opposite: this script runs Codex WITH tools, WITH write access, on an OPEN-ENDED prompt, and expects
 *     real file edits as the result. Review callers may optionally constrain the final answer with
 *     `--output-schema-file=<path>` (forwarded to `codex exec --output-schema <path>`).
 *   - the `xu2pp2m` review/fix-dispatch minimal-context design — that work is about STRIPPING an agent's
 *     context down for a machine-owned production wrapper installed on someone else's box. This script has no
 *     such constraint: it runs on the OPERATOR'S OWN machine, for the OPERATOR'S OWN judgment call about
 *     when to reach for it, so `we:AGENTS.md`/`we:CLAUDE.md` loading into the scratch clone Codex works in is
 *     harmless (or even useful) rather than a leak to guard against.
 *
 * THE ONE HARD CONSTRAINT: this NEVER commits and NEVER pushes. It hands back a real `git diff`/`git status`
 * for a human (or the calling Claude Code session) to read and decide what to do with — full stop. See
 * `captureDiff` below; nothing in this file ever calls `git commit`, `git push`, or `git add` with real content
 * staging (only `--intent-to-add`, which stages a PATH with ZERO content, purely so `git diff` can show new
 * files inline — see `captureDiff`'s own comment).
 *
 * REAL FLAGS, CONFIRMED LIVE (not assumed from the judge-role probe, `#3371`, which never exercised agentic
 * mode) — `codex --version` was `codex-cli 0.153.4` when this was written:
 *   - `codex exec --help` lists NO `-a`/`--ask-for-approval` (that flag exists only on the top-level `codex`
 *     interactive command, confirmed by a real `unexpected argument '-a'` error from `codex exec` below).
 *     `exec` mode runs unattended by design; `-s workspace-write` alone was sufficient in a real invocation —
 *     no approval prompt, no hang.
 *   - `-s, --sandbox <read-only|workspace-write|danger-full-access>` — `workspace-write` is what this script
 *     always passes (the whole point is letting Codex edit files in its own cwd).
 *   - `-C, --cd <DIR>` sets the working root exactly like `judge-spawn.mjs`'s Claude path and
 *     `codex-judge-spawn.mjs`'s Codex path.
 *   - `--json` prints an EVENT-STREAM (JSONL, one JSON object per line), not one document — same shape family
 *     as the judge role's `--json`, but CARRYING MORE: in agentic mode the stream includes `command_execution`
 *     items (the literal shell command run, its aggregated output, its exit code) and `file_change` items (the
 *     literal path(s) touched and whether each was an `update`/`add`/`delete`), not just `agent_message` text.
 *     THIS WAS THE KEY UNVERIFIED THING per this item's own brief, and it is now verified: a real
 *     `codex exec --json -s workspace-write` run against a real one-line-comment task in a real scratch git
 *     repo produced exactly this — `item_1`/`item_2` were `command_execution` (an `rg --files` probe, then a
 *     `cat`), `item_3` was a `file_change` naming the edited file, `item_4` was the final `agent_message`. The
 *     event stream is genuinely granular and watchable, not a coarse final-blob-only stream. See this repo's
 *     PR description / delivery record for the raw transcript this header summarizes.
 *   - `-o, --output-last-message <FILE>` — same clean "the final word" seam the judge role uses, kept here for
 *     the human-readable summary this script prints, though (unlike the judge role) the REAL deliverable is
 *     the diff, not this file's text.
 *   - `--skip-git-repo-check` is always passed (harmless when the target IS a git repo — which it always is
 *     here, either an existing lane/checkout the caller named or a scratch clone this script made) so a caller
 *     pointing `--dir` at a non-git directory still gets a clear Codex-side error rather than a silent one.
 *   - `--ephemeral` is intentionally NOT passed by default — unlike a judge run (fire-and-forget, `#3371`'s
 *     `--ephemeral`/`--no-session-persistence`), a direct task may fail partway or need a follow-up, and Codex
 *     supports `codex exec resume <thread-id>`/`codex resume` for exactly that. This script reports the
 *     `thread_id` it observes (from the stream's `thread.started` event) specifically so a human can resume by
 *     hand if a run stops short. Pass `--ephemeral` on this script's own CLI to opt out and forward Codex's
 *     `--ephemeral` when session persistence is not wanted.
 *
 * PURE / IMPURE SPLIT, mirroring `codex-judge-spawn.mjs`'s own discipline: `buildCodexDirectTaskArgv`,
 * `buildCodexPrompt`, `buildScratchCloneArgv`, `planDepsInstall`, and `summarizeEvents`/`parseJsonlEvents` are
 * PURE — no fs, no spawn, no clock. `setupScratchClone`, `captureDiff`, `runGate`, and `codexDirectTask` are
 * impure and take injectable `execFn`/`spawnFn` (mirroring `execFileSync`/`spawn`'s own signatures) so every
 * mechanical decision (clone vs. reuse, `ci` vs. `install`, which git/npm calls run and in what order, how the
 * diff is assembled) is unit-testable without a real git/npm/codex process — while the ONE thing that cannot be
 * mocked into confidence (does the agentic JSON stream actually show tool calls?) was checked with a real,
 * live `codex exec` invocation before this file was written, per
 * `we:docs/agent/prototype-based-dev.md`'s "mocking the spawn is the exact seam every real bug lived in" lesson.
 *
 * Runs inline by default. --detach launches a persistent background job with stdout/stderr files;
 * wait --job=<id>: poll until the requested deadline (exit 75 means still running).
 * A terminal task exit 75 is preserved in JSON but wait exits 1, so callers stop retrying.
 * Waiter IO/probe errors return status=wait-error with exit 2, not a terminal worker verdict.
 * Retain ownership and recover the same job; a waiter error never stops its worker.
 * Values below 250 or non-numeric values are usage errors (exit 2), before any job IO.
 * Omitted defaults to 540000 ms; values above 540000 are clamped to 540000 ms.
 * All IO shares that single requested deadline; no floor or additional grace.
 * Records live in CODEX_JOBS_DIR or ~/workspace/.operations/coordination/codex-jobs.
 *
 * USAGE
 *   node scripts/codex-direct-task.mjs --task="Add a README section documenting X" --dir=<existing checkout>
 *   node scripts/codex-direct-task.mjs --task-file=/path/to/prompt.txt                # no --dir → fresh scratch clone of THIS repo
 *   node scripts/codex-direct-task.mjs --task="…" --dir=<dir> --gate=full --json
 *
 *   node scripts/codex-direct-task.mjs --task="…" --detach
 *   node scripts/codex-direct-task.mjs wait --job=<id> [--max-ms=540000]
 *     Aliases: --id=<id> for --job=<id>, --wait=<ms> for --max-ms=<ms>.
 *
 * Flags: --detach (return a job id immediately), --task=<text> | --task-file=<path> (one required), --dir=<existing dir> (default: fresh scratch
 * clone), --repo-root=<path> (default: this script's own repo root — where a scratch clone is cloned FROM),
 * --model=<model>, --effort=low|medium|high|xhigh|max|ultra, --timeout-ms=<n> (default 30 min), --gate=none|
 * related|standards|full (default full), --ephemeral, --no-stream (still logs to file, just not to stdout too),
 * --log=<path> (default: alongside the target dir), --wire-origin-to-remote (#3782 — opt-in; a fresh scratch
 * clone's `origin` otherwise stays at the local repoRoot path, non-push-capable, with the real remote only
 * PRINTED for a human to wire up by hand), --json (machine-readable final report on stdout), --no-self-review
 * (skip the build.selfReview check for this run; also what an --ephemeral builder needs).
 *
 * Exit status: with --json, a completed run exits 0 and its report carries `exitCode`, `timedOut` and `gate.pass`,
 * the contract machine callers already read (codex-worker, the probation launchers). Without --json, a failed run
 * or a red gate exits 1. A thrown error (including an unavailable self-review) exits 1 in both modes.
 * Transcript detection uses best-effort heuristics: wrapped shells like `bash -c`, absolute
 * command paths and other tools are not covered. In fail mode, flagged runs, check errors and
 * checks skipped for ephemeral runs or a missing threadId exit nonzero in both output modes.
 * Warn mode preserves exit status, including when the transcript check is skipped.
 * Detached job records preserve the task's nonzero code; timeout, a red gate or a failed transcript check falls back to 1.
 */

import { createHash, randomUUID } from 'node:crypto';
import { writeLineSync } from './lib/write-all-sync.mjs';
import { formatCascadeSourcesLine } from './lib/policy-cascade.mjs';
import { resolveTranscriptCheckPolicy, transcriptCheckError } from './lib/codex-transcript-policy.mjs';
import { resolveBuildPolicy, appendBuildRequirements, renderCodexTaskRules } from './lib/build-policy.mjs';
import { runBuildSelfReview, renderSelfReviewNotes, boundedSelfReviewDiff, wholeSelfReviewDiff, assertNoLaneFilterDrivers } from './lib/build-self-review.mjs';
import { pinDeveloperDir, laneGitConfigArgs, hardenLaneGitArgs, isRepositoryMode, laneGitHardeningEnv, nestedRepositoryState, scrubGitRepoEnv } from './lib/lane-git-hardening.mjs';
import { spawn as nodeSpawn, execFileSync } from 'node:child_process';
import { readProcStart } from './lib/daemon-jobs-runtime.mjs';
import {
  mkdtempSync, existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, rmSync, openSync, closeSync, renameSync,
  realpathSync, lstatSync, accessSync, constants as fsConstants,
} from 'node:fs';
import jobAsyncFs from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

import { withCodexUsage } from './lib/codex-usage-ledger.mjs';
import { admissionLockRoot } from './readiness/heavy-admission.mjs';

import {
  CODEX_EFFORT_MAP, CODEX_MODEL, CODEX_OUTSIDE_ACCESS_OFF, CODEX_START_ENV_ALLOWLIST, assertCodexOperand, codexStartEnv,CODEX_TIER_EFFORT, assertCodexModel, resolveCodexEffort, parseRolloutUsageBucket,
} from './lib/codex-model-routing.mjs';
import { resolveCodexTaskRoute } from './lib/codex-task-route.mjs';

// ── constants ─────────────────────────────────────────────────────────────────────────────────────
pinDeveloperDir();

export const CODEX_CLI = 'codex';

/** #4194 — the suffix a `--review` task carries in place of the edit instruction. Codex reads the checkout under its
 *  own `read-only` sandbox; `gemini-direct-task.mjs#REVIEW_MODE_SUFFIX` differs on purpose (agy runs with its shell
 *  and writes denied, so its task carries the PR text itself). */
export const REVIEW_MODE_SUFFIX = 'This is a READ-ONLY review. Do not edit, create or delete any file, do not run '
  + '`git commit`/`git push`/`git add`, do not install dependencies, and do not open a pull request. Read what you '
  + 'need, then put your whole answer in your final message.';
export const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000; // 30 min — an open-ended coding task, not a quick judge call.
export const DEFAULT_INSTALL_TIMEOUT_MS = 5 * 60 * 1000;
export const DEFAULT_CLONE_TIMEOUT_MS = 10 * 60 * 1000;
/** Deadline for each local git read (status/diff/log/rev-parse) so a hung one fails the run. */
export const GIT_STEP_TIMEOUT_MS = 5 * 60 * 1000;
/** Bytes of a piped clone/install step's output relayed to stderr, so diagnostics survive without flooding it. */
export const EXEC_DIAGNOSTIC_TAIL_BYTES = 16 * 1024;

/**
 * #x8wbivt (`#3635`)'s ratified routing constants are RE-EXPORTED here, not defined here.
 *
 * They used to be defined in this file, because when #3635 landed this was the only Codex CLI call site on
 * `main` — its own implementation note says exactly that, and flags the other two sites (the judge seat and
 * the delivery provider, both on unmerged branches then) as a follow-up that must import these same names
 * "rather than keeping its own separate `CODEX_EFFORT_MAP` copy". That follow-up is now done: the constants
 * live in `we:scripts/lib/codex-model-routing.mjs`, the one place a re-ratification has to touch.
 *
 * The re-export is deliberate and permanent, not a shim. `CODEX_MODEL`, `CODEX_EFFORT_MAP`,
 * `CODEX_TIER_EFFORT` and `resolveCodexEffort` are part of THIS module's published surface (its tests and
 * `we:skills-src/use-codex/SKILL.md` both name them), so they keep resolving from here unchanged.
 */
export {
  CODEX_EFFORT_MAP,
  CODEX_MODEL,
  CODEX_TIER_EFFORT,
  resolveCodexEffort,
} from './lib/codex-model-routing.mjs';

// ── pure: argv / prompt construction ─────────────────────────────────────────────────────────────

/**
 * The real `codex exec` argv for agentic/workspace-write mode, translated from a REAL `codex exec --help`
 * (see file header) rather than the judge-role probe. PURE — no positional prompt (mirrors
 * `codex-judge-spawn.mjs`'s stdin-trap avoidance): the task rides stdin, closed via `.end()`, which is what
 * actually avoids the deadlock `#3371` probe 0 found, not merely "using stdin at all".
 *
 * @param {object} opts
 * @param {string} opts.cwd - the directory Codex should treat as its working root (an existing checkout, or a
 *   freshly-made scratch clone). REQUIRED.
 * @param {string} [opts.outputLastMessageFile] - if given, Codex writes its final message there too.
 * @param {string} [opts.model] - #x8wbivt: defaults to the task route model — a caller must pass an
 *   explicit different string to override it; there is no way to omit `-m` entirely any more; omitting the
 *   CLI's own implicit-default resolution was the whole point of the ratification.
 * @param {'low'|'medium'|'high'|'xhigh'|'max'|'ultra'} [opts.effort] - a `CODEX_EFFORT_MAP` key, forwarded
 *   UNCHANGED as `-c model_reasoning_effort=<level>` (the map is an identity — nothing is clamped down to
 *   `high` any more; see `CODEX_EFFORT_MAP`). Defaults to the task route; an explicit tier is also accepted.
 * @param {string} [opts.taskKind] - task vocabulary or alias; worker by default, review in review mode.
 * @param {number} [opts.size] - preparation size; 8 or greater selects prepare-complex.
 * @param {boolean} [opts.epic] - selects prepare-complex for prepare tasks.
 * @param {boolean} [opts.decision] - selects prepare-complex for prepare tasks.
 * @param {string} [opts.care] - elevated/high upgrades prepare and mandatory review tasks.
 * @param {boolean} [opts.ephemeral] - forwards Codex's own `--ephemeral` (no session persistence). Default
 *   false — see file header for why this script's default differs from the judge role's.
 * @param {string[]} [opts.addDirs] - forwarded as repeated `--add-dir`, for a task that legitimately needs to
 *   touch more than one directory (rare; most callers leave this empty).
 * @param {string[]} [opts.writableRoots] - edit-only gitdir, heavy + remote admission roots and private temp root.
 * @param {string} [opts.tempRoot] - edit-only fixture temp directory, pinned in the child shell environment.
 * @param {string} [opts.resumeThreadId] - resume this session using the same exec-level configuration.
 * @returns {string[]} argv AFTER the `codex` binary name.
 */
/**
 * Validate a thread id to resume. Shared by the argv builder, `codexDirectTask` and the `--resume` CLI flag so all
 * three refuse the same inputs.
 * @param {unknown} resumeThreadId
 * @param {{ephemeral?: boolean}} [opts]
 */
export function assertResumeThreadId(resumeThreadId, { ephemeral = false } = {}) {
  if (typeof resumeThreadId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(resumeThreadId)) {
    throw new TypeError('codex-direct-task: `resumeThreadId` must be a session id or thread name');
  }
  if (ephemeral) throw new TypeError('codex-direct-task: cannot resume an ephemeral task');
}

/**
 * Parse the CLI's `--resume=<threadId>` flag (R302). Returns undefined when absent. A resumed thread continues the
 * work in the checkout it already edited, so `--dir` is required (a fresh scratch clone would not hold that work), and
 * `--output-schema-file` is refused because `codex exec resume` does not support `--output-schema`.
 * @param {Record<string, string|boolean>} flags - parsed CLI flags.
 * @returns {string|undefined}
 */
export function parseResumeFlag(flags) {
  if (flags.resume === undefined) return undefined;
  if (typeof flags.resume !== 'string' || !flags.resume) {
    throw new TypeError('codex-direct-task: --resume needs a value: --resume=<threadId> from the previous run\'s report (events.threadId)');
  }
  assertResumeRequest({ resumeThreadId: flags.resume, ephemeral: Boolean(flags.ephemeral),
    outputSchemaFile: flags['output-schema-file'], dir: typeof flags.dir === 'string' ? flags.dir : undefined });
  return flags.resume;
}

/**
 * The whole resume contract, shared by `codexDirectTask` and `--resume`: a valid id, not ephemeral, an explicit
 * checkout, and no output schema (which `codex exec resume` would silently drop).
 * @param {{resumeThreadId: unknown, ephemeral?: boolean, outputSchemaFile?: unknown, dir?: unknown}} request
 */
export function assertResumeRequest({ resumeThreadId, ephemeral = false, outputSchemaFile, dir }) {
  assertResumeThreadId(resumeThreadId, { ephemeral });
  if (outputSchemaFile !== undefined) {
    throw new TypeError('codex-direct-task: --resume cannot be combined with --output-schema-file (codex exec resume has no --output-schema)');
  }
  if (typeof dir !== 'string' || !dir) {
    throw new TypeError('codex-direct-task: --resume requires --dir=<checkout> (the checkout the resumed thread already edited)');
  }
}

export { CODEX_START_ENV_ALLOWLIST as CODEX_BUILD_ENV_ALLOWLIST, codexStartEnv as codexBuildEnv };

/** R650: directory of refusing vitest/playwright/npx shims, prepended to PATH inside Codex runs only. */
export const CODEX_SHIM_DIR = resolve(process.env.WE_CODEX_SHIM_DIR || join(dirname(new URL(import.meta.url).pathname), 'codex-shims'));
/** PATH with the shim dir first (deduped). */
export function codexShimPath(env = process.env) {
  const rest = String(env.PATH ?? '').split(':').filter((d) => d && d !== CODEX_SHIM_DIR);
  return [CODEX_SHIM_DIR, ...rest].join(':');
}

/**
 * The direct task's own shims: `git push` is refused there. A folder of its own, so that `codex-shims` (which other
 * launches use too) stays as it is.
 */
export const CODEX_DIRECT_SHIM_DIR = join(dirname(fileURLToPath(import.meta.url)), 'codex-direct-shims');
/**
 * Why the direct shim that refuses `git push` cannot run, or null. It has to be a plain file in this checkout's own
 * folder, readable and executable, and the folder's name has to fit into PATH.
 */
export function directPushRefusalFault(shimDir = CODEX_DIRECT_SHIM_DIR) {
  if (shimDir.includes(':')) return 'its folder cannot stand in PATH';
  const shim = join(shimDir, 'git');
  try {
    if (!lstatSync(shim).isFile()) return 'it is not a plain file';
    if (realpathSync(shim) !== join(realpathSync(dirname(shimDir)), basename(shimDir), 'git')) return 'it is not in its own checkout';
    accessSync(shim, fsConstants.R_OK | fsConstants.X_OK);
  } catch { return 'it is missing or not executable'; }
  return null;
}
/** Hooks are off for a direct task, so it is only started while that shim can run. */
function assertDirectPushRefusal() {
  const fault = directPushRefusalFault();
  if (fault) throw new Error(`codex-direct-task: the \`git push\` refusal cannot run (${fault}); Codex was not started`);
}
/** A caller with no PATH, or an empty one, still has these: the shims need the real tools behind them. */
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
/** The PATH of a direct-task review: the direct shims, then the caller's. */
function codexDirectShimPath(path) {
  const rest = String(path || SYSTEM_PATH).split(':').filter((d) => d && d !== CODEX_DIRECT_SHIM_DIR);
  return [CODEX_DIRECT_SHIM_DIR, ...rest].join(':');
}
/**
 * The PATH of a direct-task build or resume: the direct shims, then the run's shims, then the caller's. The child gets
 * it, and so does `shell_environment_policy.set.PATH`, which is the one the model's commands get (a review sets its
 * own PATH there too).
 */
export function codexDirectTaskPath(env = process.env) {
  return codexDirectShimPath(codexShimPath({ PATH: env.PATH || SYSTEM_PATH }));
}

/** Prefer the target checkout's queue; sibling repositories use the tool checkout's copy. */
export function heavyAdmissionCli(dir, existsFn = existsSync) {
  const cli = 'scripts/readiness/heavy-admission.mjs';
  if (!dir || existsFn(join(dir, cli))) return cli;
  return resolve(dirname(fileURLToPath(import.meta.url)), 'readiness/heavy-admission.mjs');
}

function heavyQueueRule(cli) {
  // Keep ordinary relative commands unchanged; shell-sensitive paths are one literal POSIX argument.
  const cliArg = /^[a-zA-Z0-9_./-]+$/.test(cli) ? cli : "'" + cli.replace(/'/g, "'\\''") + "'";
  return 'Run tests ONLY through the host heavy-run queue: `node ' + cliArg + ' run -- npx '
    + 'vitest run <test-file>` (or `npm run test:unit -- <test-file>`, `npm run check:standards`). Never run a '
    + 'bare `npx vitest`, `npm test`, or `node scripts/check-standards.mjs` — they skip the queue and overload the host.';
}

export function buildCodexDirectTaskArgv({
  cwd,
  existsFn = existsSync,
  outputLastMessageFile,
  outputSchemaFile,
  model, effort, tier, taskKind, size, epic, decision, care, mandatoryLens,
  env = process.env, route,
  ephemeral = false,
  addDirs = [],
  writableRoots = [],
  tempRoot,
  review = false,
  resumeThreadId,
} = {}) {
  if (typeof cwd !== 'string' || !cwd.trim()) {
    throw new TypeError('codex-direct-task: `cwd` must be a non-empty path');
  }
  // A path that starts with a dash would be read as an option, and could undo the list.
  assertCodexOperand(cwd, 'cwd');
  for (const [what, value] of [['outputSchemaFile', outputSchemaFile], ['outputLastMessageFile', outputLastMessageFile]]) {
    if (value) assertCodexOperand(value, what);
  }
  // Read once: what is given may be an iterable that can be walked only once.
  const dirs = [...addDirs];
  for (const dir of dirs) if (dir) assertCodexOperand(dir, 'addDirs');
  route ??= resolveCodexTaskRoute({ kind: taskKind ?? (review ? 'review' : 'worker'), size, epic, decision, care, mandatoryLens,
    model, effort: effort !== undefined || tier !== undefined ? resolveCodexEffort({ tier, effort }) : undefined, env, log: false });
  ({ model, effort } = route);
  // #4194 — REVIEW MODE runs Codex under its own `read-only` sandbox: a review seat reads the checkout and reports
  // findings; it must never edit anything. Every other caller keeps `workspace-write`, unchanged.
  // Every start (build, review, resume) runs without web search and connected apps.
  const argv = ['exec', ...CODEX_OUTSIDE_ACCESS_OFF, '--json', '-s', review ? 'read-only' : 'workspace-write', '--skip-git-repo-check', '-C', cwd];
  if (outputSchemaFile !== undefined) {
    if (typeof outputSchemaFile !== 'string' || !outputSchemaFile.trim()) {
      throw new TypeError('codex-direct-task: `outputSchemaFile` must be a non-empty path when given');
    }
    // `exec resume` does not support --output-schema; validate the option on every path.
    if (resumeThreadId === undefined) argv.push('--output-schema', outputSchemaFile);
  }
  if (outputLastMessageFile) {
    if (typeof outputLastMessageFile !== 'string' || !outputLastMessageFile.trim()) {
      throw new TypeError('codex-direct-task: `outputLastMessageFile` must be a non-empty path when given');
    }
    argv.push('-o', outputLastMessageFile);
  }
  if (ephemeral) argv.push('--ephemeral');
  for (const dir of dirs) {
    if (typeof dir !== 'string' || !dir.trim()) {
      throw new TypeError('codex-direct-task: every entry in `addDirs` must be a non-empty path');
    }
    argv.push('--add-dir', dir);
  }
  // #3635 Fork 1 — UNCONDITIONAL: `-m` and effort are always emitted from the task route.
  // Never rely on the CLI implicit default for either axis.
  argv.push('-m', assertCodexModel(model, 'codex-direct-task'));
  if (effort !== undefined) {
    const mapped = Object.hasOwn(CODEX_EFFORT_MAP, effort) ? CODEX_EFFORT_MAP[effort] : undefined;
    if (!mapped) {
      throw new TypeError(`codex-direct-task: \`effort\` must be one of ${Object.keys(CODEX_EFFORT_MAP).join('|')}, got ${JSON.stringify(effort)}`);
    }
    argv.push('-c', `model_reasoning_effort=${mapped}`);
  }
  // #4665 — grant only the edit job's bookkeeping/fixture roots, never the whole lane pool.
  // JSON string/array encoding is also valid TOML for these paths; argv is passed without a shell.
  if (!review) {
    if (!Array.isArray(writableRoots) || writableRoots.some((p) => typeof p !== 'string' || !p.trim())) {
      throw new TypeError('codex-direct-task: `writableRoots` must contain non-empty paths');
    }
    argv.push('-c', 'sandbox_workspace_write.network_access=true');
    if (writableRoots.length) argv.push('-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(writableRoots)}`);
    // R650: shim dir first on the shell PATH so bare vitest/playwright/npx-vitest refuse (heavy-admission bypass).
    argv.push('-c', `shell_environment_policy.set.PATH=${JSON.stringify(codexDirectTaskPath(env))}`);
    argv.push('-c', `shell_environment_policy.set.WE_HEAVY_ADMISSION_CLI=${JSON.stringify(heavyAdmissionCli(cwd, existsFn))}`);
    if (tempRoot) {
      for (const name of ['TMPDIR', 'TMP', 'TEMP']) {
        argv.push('-c', `shell_environment_policy.set.${name}=${JSON.stringify(tempRoot)}`);
      }
    }
  } else {
    // A review's commands get the refusing `git` first as well. Its read-only sandbox stays as it is.
    argv.push('-c', `shell_environment_policy.set.PATH=${JSON.stringify(codexDirectShimPath(env.PATH))}`);
  }
  // A login shell reads setup files that may put other folders before the shims, so the model's
  // commands get none.
  argv.push('-c', 'allow_login_shell=false');
  // Exec-level options precede the subcommand: resume itself does not accept -s/-C/--add-dir.
  // Reuse all routed configuration and grants rather than inheriting the user's defaults.
  if (resumeThreadId !== undefined) {
    assertResumeThreadId(resumeThreadId, { ephemeral });
    argv.push('resume', resumeThreadId, '-');
  }
  // Everything rides stdin, closed via `.end()`.
  return argv;
}

/**
 * The task text sent on stdin. Folds in an explicit "do not commit/push" instruction — belt-and-braces
 * alongside `captureDiff`'s own tolerance for a run that commits anyway (see that function's header): telling
 * the agent the deliverable is a diff, not a commit, is cheap and makes the common case match the contract
 * without relying on `captureDiff`'s fallback path.
 * @param {string} task
 * @returns {string}
 */
export function buildCodexPrompt(task, { review = false, policy = resolveBuildPolicy(), dir, existsFn = existsSync } = {}) {
  if (typeof task !== 'string' || !task.trim()) {
    throw new TypeError('codex-direct-task: `task` must be a non-empty string');
  }
  // #4194 — a REVIEW task's deliverable is its final message, not a diff: say so, instead of the default
  // "make the change directly" suffix that would contradict a read-only review brief.
  if (review) return `${task.trim()}\n\n---\n\n${REVIEW_MODE_SUFFIX}\n\n${renderCodexTaskRules({ review })}`;
  return (
    appendBuildRequirements(`${task.trim()}\n\n---\n\n`
    + 'Make the change directly by editing files in this working directory. When you are done, STOP — do '
    + 'not run `git commit`, do not run `git push`, and do not open a pull request. A human will review the '
    + 'diff and decide what to do with it.\n\n'
    // heavy-enforce: Codex's own shell calls are not under the Claude Bash guard, so say it in the prompt too.
    + heavyQueueRule(heavyAdmissionCli(dir, existsFn))
    , { policy, selfReview: false })
    + (policy.selfReview.enabled ? `\n\nThe launcher owns the capped pre-review check (${policy.selfReview.maxRounds} repair rounds); do not start a second self-review loop.` : '')
    + `\n\n${renderCodexTaskRules({ review })}`
  );
}

/** `git clone <repoRoot> <dest>` — a LOCAL clone (hardlinked objects, no network), mirroring
 * `we:scripts/lane-pool.mjs#cloneLane`'s object-sharing intent for the common case (repoRoot is a local
 * checkout) without needing `--reference` (that flag exists to share objects with a THIRD repo; cloning
 * directly FROM the local repo root already gets git's automatic hardlink sharing on one filesystem). PURE.
 * @param {object} opts
 * @param {string} opts.repoRoot
 * @param {string} opts.dest
 * @returns {string[]} argv after the `git` binary name.
 */
export function buildScratchCloneArgv({ repoRoot, dest }) {
  if (typeof repoRoot !== 'string' || !repoRoot.trim()) {
    throw new TypeError('codex-direct-task: `repoRoot` must be a non-empty path');
  }
  if (typeof dest !== 'string' || !dest.trim()) {
    throw new TypeError('codex-direct-task: `dest` must be a non-empty path');
  }
  return ['clone', '--quiet', repoRoot, dest];
}

/**
 * Does `dir` need `npm ci`/`npm install`, and which one? Mirrors `we:scripts/lane-pool.mjs#ensureDeps`'s
 * `useCi = existsSync(package-lock.json)` rule (not imported — that function is private to lane-pool.mjs and
 * this script deliberately does not depend on the lane-pool module, since a scratch clone here is a one-shot,
 * unleased directory, not a pool member). PURE over an injected `existsFn` so this is testable without touching
 * a real filesystem.
 * @param {string} dir
 * @param {(path: string) => boolean} existsFn
 * @returns {{bin: string, args: string[]}|null} the command to run, or `null` if there is no `package.json`
 *   at all (nothing to install).
 */
export function planDepsInstall(dir, existsFn) {
  if (!existsFn(join(dir, 'package.json'))) return null;
  const useCi = existsFn(join(dir, 'package-lock.json'));
  return { bin: 'npm', args: [useCi ? 'ci' : 'install'] };
}

/** One parsed JSONL line, or `null` for a blank/unparsable one. Never throws. PURE. */
export function parseJsonlLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
}

/** Every parsed event from a raw JSONL stdout blob, blank/unparsable lines dropped. PURE. */
export function parseJsonlEvents(stdout) {
  return String(stdout).split('\n').map(parseJsonlLine).filter(Boolean);
}

/**
 * A short, human-readable digest of an agentic run's event stream — counts by type, the literal shell commands
 * run, the literal files touched, the terminal status, and the thread id (for a manual `codex exec resume`).
 * PURE.
 * @param {object[]} events - parsed JSONL events, in order (see `parseJsonlEvents`).
 * @returns {{threadId: string|null, turns: number, commands: string[], filesChanged: {path: string, kind:
 *   string}[], agentMessages: string[], terminal: string|null, usage: object}}
 */
export function summarizeEvents(events) {
  const threadId = events.find((e) => e?.type === 'thread.started')?.thread_id ?? null;
  const turns = events.filter((e) => e?.type === 'turn.started').length;
  const commands = events
    .filter((e) => e?.type === 'item.completed' && e.item?.type === 'command_execution')
    .map((e) => e.item.command);
  const filesChanged = events
    .filter((e) => e?.type === 'item.completed' && e.item?.type === 'file_change')
    .flatMap((e) => (Array.isArray(e.item.changes) ? e.item.changes : []))
    .map((c) => ({ path: c.path, kind: c.kind }));
  const agentMessages = events
    .filter((e) => e?.type === 'item.completed' && e.item?.type === 'agent_message')
    .map((e) => e.item.text);
  let terminal = null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i]?.type === 'turn.completed' || events[i]?.type === 'turn.failed') { terminal = events[i].type; break; }
  }
  const usage = [...events].reverse().find((e) => e?.type === 'turn.completed')?.usage ?? {};
  return { threadId, turns, commands, filesChanged, agentMessages, terminal, usage };
}

// ── the ratified quota signal (#x8wbivt Fork 4) ──────────────────────────────────────────────────

/**
 * #x8wbivt — RATIFIED 2026-09-11. `codex exec --json` never carries a USD figure (confirmed, `#3371`), but a
 * real quota-CONSUMPTION signal exists in the PERSISTED session — a rollout file Codex writes to
 * `$CODEX_HOME/sessions/<year>/<month>/<day>/rollout-<timestamp>-<thread-id>.jsonl` (verified live: `codex
 * exec` with no `--ephemeral` reliably wrote one, findable by thread id, on `codex-cli 0.153.4`) — as an
 * `event_msg` of type `token_count` whose `rate_limits` block carries `primary.used_percent`,
 * `primary.window_minutes`, `primary.resets_at`, and `plan_type`. `resolveCodexHome` honours `$CODEX_HOME`
 * (Codex's own env var, confirmed via `codex exec --help`), falling back to `~/.codex`.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveCodexHome(env = process.env) {
  return (typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.trim()) ? env.CODEX_HOME.trim() : join(homedir(), '.codex');
}

/** Every file path under `dir`, recursing through subdirectories. Injectable `readdirFn` so this needs no
 * real filesystem in a test. Tolerates a missing/unreadable `dir` (returns `[]`) — a fresh `CODEX_HOME` with
 * no `sessions/` directory yet is a real, non-error state, not a bug. */
function walkFiles(dir, readdirFn) {
  let entries;
  try { entries = readdirFn(dir); } catch { return []; }
  let out = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    out = entry.isDirectory() ? out.concat(walkFiles(full, readdirFn)) : out.concat([full]);
  }
  return out;
}

/**
 * Locate the rollout file a given `codex exec` run wrote, by its `thread_id` (observed off the stream's
 * `thread.started` event — see `summarizeEvents`). The date-bucketed directory layout is not reconstructed
 * from the run's start time (that would need a clock this function has no reason to take); instead every
 * session file under `<codexHome>/sessions` is walked and matched by its trailing `-<threadId>.jsonl`, which
 * the observed real filename shape (`rollout-<timestamp>-<thread-id>.jsonl`) makes a safe, unambiguous match —
 * a UUID thread id never collides with another run's.
 * @param {object} opts
 * @param {string} opts.codexHome
 * @param {string} opts.threadId
 * @param {(dir: string) => import('node:fs').Dirent[]} [opts.readdirFn]
 * @returns {string|null}
 */
export function findRolloutFile({ codexHome, threadId, readdirFn = (d) => readdirSync(d, { withFileTypes: true }) } = {}) {
  if (typeof codexHome !== 'string' || !codexHome.trim()) return null;
  if (typeof threadId !== 'string' || !threadId.trim()) return null;
  const files = walkFiles(join(codexHome, 'sessions'), readdirFn);
  return files.find((f) => f.endsWith(`-${threadId}.jsonl`)) ?? null;
}

/**
 * The ratified quota fields (`primary.used_percent`/`window_minutes`/`resets_at`, `plan_type`) out of a
 * rollout file's raw JSONL text — the LAST `token_count` event wins (a multi-turn run logs one per turn; the
 * most recent is the current reading, mirroring `summarizeEvents`'/`parseCodexJudgeOutcome`'s own "the
 * terminal/latest event is the one that matters" discipline). Never throws on a malformed/empty file — returns
 * `null`, the same "an honest absence, not a crash" shape `summarizeEvents` uses for an empty stream. PURE.
 * @param {string} jsonlText
 * @returns {{usedPercent: number|null, windowMinutes: number|null, resetsAt: number|null, planType:
 *   string|null, raw: object}|null}
 */
export function parseRolloutQuota(jsonlText) {
  const lines = String(jsonlText).split('\n');
  let last = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try { obj = JSON.parse(trimmed); } catch { continue; }
    if (obj?.type === 'event_msg' && obj.payload?.type === 'token_count' && obj.payload?.rate_limits) {
      last = obj.payload.rate_limits;
    }
  }
  if (!last) return null;
  return {
    usedPercent: last.primary?.used_percent ?? null,
    windowMinutes: last.primary?.window_minutes ?? null,
    resetsAt: last.primary?.resets_at ?? null,
    planType: last.plan_type ?? null,
    raw: last,
  };
}

/**
 * Read-only quota lookup: find the run's rollout file and parse its quota signal, WITHOUT removing anything.
 * This is `codexDirectTask`'s own default — unlike the ephemeral, fire-and-forget judge role
 * (`codex-judge-spawn.mjs`, #xqa9ttq), this script's rollout is deliberately left on disk by default
 * specifically so a human can `codex exec resume <thread-id>` a run that stopped short (see file header);
 * deleting it after every run would silently remove that feature.
 * @param {object} opts
 * @param {string} opts.codexHome
 * @param {string} opts.threadId
 * @param {Function} [opts.readdirFn]
 * @param {(path: string) => string} [opts.readFileFn]
 * @returns {{quota: object|null, rolloutFile: string|null}}
 */
export function readRolloutQuota({ codexHome, threadId, readdirFn, readFileFn = (p) => readFileSync(p, 'utf8') } = {}) {
  const rolloutFile = findRolloutFile({ codexHome, threadId, readdirFn });
  if (!rolloutFile) return { quota: null, rolloutFile: null };
  try {
    return { quota: parseRolloutQuota(readFileFn(rolloutFile)), rolloutFile };
  } catch {
    return { quota: null, rolloutFile };
  }
}

/**
 * #x8wbivt Fork 4's RATIFIED resolution, verbatim: "write the rollout normally, read the one quota record,
 * then explicitly delete the rollout file" — the same net cleanliness `--ephemeral` gives, but the signal
 * gets read first. ALWAYS deletes the rollout file it found, even when the read/parse itself throws (a
 * partially-written or malformed rollout must not be left behind either — belt-and-braces, matching this
 * file's `captureDiff`/`runGate` "report the failure, never let it block cleanup" discipline).
 *
 * NOT called by `codexDirectTask` below by default — see `readRolloutQuota`'s header for why (this script's
 * resume feature). Exists for a caller with no resume use case: the ratified default shape for a fire-and-
 * forget Codex role (mirrors what `codex-judge-spawn.mjs` should do once it drops its hardcoded `--ephemeral`
 * — see #x8wbivt's card). `codexDirectTask` itself exposes this via `clearRolloutAfterRun: true` for an
 * operator who explicitly has no resume need for a given run.
 * @param {object} opts
 * @param {string} opts.codexHome
 * @param {string} opts.threadId
 * @param {Function} [opts.readdirFn]
 * @param {(path: string) => string} [opts.readFileFn]
 * @param {(path: string) => void} [opts.removeFileFn]
 * @returns {{quota: object|null, rolloutFile: string|null, deleted: boolean}}
 */
export function collectAndClearRolloutQuota({
  codexHome,
  threadId,
  readdirFn,
  readFileFn = (p) => readFileSync(p, 'utf8'),
  removeFileFn = (p) => rmSync(p, { force: true }),
} = {}) {
  const rolloutFile = findRolloutFile({ codexHome, threadId, readdirFn });
  if (!rolloutFile) return { quota: null, rolloutFile: null, deleted: false };
  let quota = null;
  try {
    quota = parseRolloutQuota(readFileFn(rolloutFile));
  } catch {
    quota = null; // malformed/unreadable — still delete below, nothing lingers either way.
  } finally {
    try { removeFileFn(rolloutFile); } catch { /* best-effort cleanup — nothing further to do if this fails too */ }
  }
  return { quota, rolloutFile, deleted: true };
}

// ── scratch-clone cleanup (R731 slice 1) ─────────────────────────────────────────────────────────
/**
 * Delete a scratch clone ONLY when nothing in it could be lost. Kept (and the path reported) when any of these
 * holds: `git status` shows anything (untracked files are forced visible with `--untracked-files=all`, so a
 * user's `status.showUntrackedFiles=no` cannot hide them), an ignored entry other than a `node_modules`
 * DIRECTORY exists (the installed dependencies are expected; a gitignored `.env`, `coverage/`, notes file, or a
 * file / symlink named `node_modules` is not), HEAD is not `startSha`, a stash exists, or a local branch holds a commit that `startSha` does not
 * reach, or a submodule exists (its stashes and branches live in its own repository, invisible to every parent
 * read). No patch is written: the clone itself is the preserved artifact. Fails closed: if any of those reads
 * fails, the clone is kept. Every read runs with the shared lane git hardening (config pins such as
 * `core.fsmonitor=false`, repository-location env scrubbed); a clone that defines a filter driver is kept; and
 * `-C dir` must be the clone's own top level, else the clone is kept. Synchronous, so a signal handler can call it.
 *
 * Accepted gaps (recorded, not hidden): an annotated or lightweight TAG on a commit outside `startSha`'s history
 * is not checked, because the clone copies the source repo's tags and many of those legitimately sit off-history;
 * ignored files inside a `node_modules`-named directory are treated as dependencies; reflog-only commits are
 * not checked. Refs checked: every ref except `refs/remotes/*` and `refs/tags/*` (plus the stash).
 */
export function cleanupScratchClone({ dir, startSha, execFn = defaultExecFn, rmFn = rmSync } = {}) {
  const keep = (reason) => ({ removed: false, path: dir, reason });
  // Codex can write this clone's git config and the CLI may inherit GIT_DIR / GIT_WORK_TREE / GIT_INDEX_FILE: run every
  // read with the shared lane pins (`core.fsmonitor=false` — a hook could otherwise run on the host or report "clean"),
  // no replace refs, no optional index lock, and the repository-location env scrubbed so `-C dir` cannot inspect another repo.
  // `core.fileMode=true` is pinned for cleanup only: Codex (or the host) can set `core.fileMode=false` in the clone's
  // config, which hides an executable-bit change from `status`. Forcing it on can only keep more clones (a filesystem
  // that cannot hold the bit reports a change), never delete one that holds a mode edit.
  const gitHardened = (args) => String(execFn('git', ['-C', dir, '--no-optional-locks', ...laneGitConfigArgs(), '-c', 'core.fileMode=true', '--no-replace-objects', ...hardenLaneGitArgs(args)],
    { env: laneGitHardeningEnv(scrubGitRepoEnv(process.env)), timeout: GIT_STEP_TIMEOUT_MS }));
  const git = (...args) => gitHardened(args);
  try {
    // A filter driver would run on worktree content during `status`; refuse such a clone (kept, not deleted).
    assertNoLaneFilterDrivers(gitHardened);
    // `-C dir` must be the clone's own top level: with `.git` removed git would walk up and report on a parent repo.
    if (realpathSync(git('rev-parse', '--show-toplevel').trim()) !== realpathSync(dir)) return keep('not the clone\'s own repository');
    // Two reads: `--untracked-files=all` lists every changed/untracked file; `--ignored=traditional` (with
    // `--untracked-files=normal`) lists ignored paths collapsed to their top directory, so `node_modules/`
    // stays one line instead of thousands.
    if (git('status', '--porcelain', '--untracked-files=all').trim() !== '') return keep('uncommitted changes');
    const ignored = git('status', '--porcelain', '--untracked-files=normal', '--ignored=traditional')
      .split('\n').filter((line) => line.startsWith('!! '));
    // Directory-only exception: git prints an ignored directory with a trailing `/` and an ignored file or symlink
    // without one, so a regular file (or link) named `node_modules` is NOT the installed dependencies and keeps the clone.
    const isDependencyDir = (line) => line.endsWith('/') && line.slice(3).replace(/\/+$/, '').split('/').pop() === 'node_modules';
    if (ignored.some((line) => !isDependencyDir(line))) return keep('ignored files present');
    if (!startSha) return keep('no baseline commit recorded');
    const head = git('rev-parse', 'HEAD').trim();
    if (head !== startSha) return keep('HEAD moved');
    if (git('stash', 'list').trim() !== '') return keep('stash present');
    // Any ref except the source's remote-tracking refs and tags (see the accepted gaps above): local branches,
    // custom refs such as `refs/codex/*`, notes, the stash.
    if (git('rev-list', '--max-count=1', '--exclude=refs/remotes/*', '--exclude=refs/tags/*', '--all', '--not', startSha).trim() !== '') {
      return keep('a ref holds commits outside the start');
    }
    // Linked worktrees would be orphaned by the delete and may hold a detached-HEAD commit.
    if (git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length > 1) return keep('linked worktree present');
    // A submodule is its own repository (its own stashes, branches, reflog, objects under `.git/modules`) that none
    // of the parent reads above can see, so any submodule keeps the clone: a gitlink in the index, or a surviving
    // `.git/modules` directory (a submodule removed from the index leaves its repository behind).
    if (git('ls-files', '--stage').split('\n').some((l) => isRepositoryMode(parseInt(l, 8)))) return keep('submodule present');
    if (existsSync(resolve(dir, git('rev-parse', '--git-path', 'modules').trim()))) return keep('submodule present');
    // `git status` cannot see edits to files marked assume-unchanged (lowercase tag) or skip-worktree (`S`).
    if (git('ls-files', '-v').split('\n').some((l) => /^[a-zS] /.test(l))) return keep('files hidden from status (assume-unchanged / skip-worktree)');
  } catch {
    return keep('status unreadable');
  }
  try {
    rmFn(dir, { recursive: true, force: true });
  } catch {
    return keep('delete failed');
  }
  return { removed: true, path: dir, reason: 'clean' };
}

/**
 * Applies `cleanupScratchClone` when the run ends normally (`finish()`). Created before the clone exists;
 * `arm(dir, startSha)` binds it. `finish()` is idempotent and removes the listeners. The signal handler NEVER
 * deletes (the worker may still be writing): it prints the `scratch clone KEPT (...)` line, removes its
 * listeners, and — because listening swallowed the signal's default action — re-raises the same
 * signal on `proc` when no other listener remains, so the process still terminates as it would have. When another
 * listener (the CLI's own handler) exists, it is left to do the exiting.
 */
export function createScratchGuard({ proc = process, execFn = defaultExecFn, rmFn = rmSync } = {}) {
  let target = null;
  let result = null;
  let signaled = false;
  const run = () => {
    if (result) return result;
    if (!target) return null;
    // A signal already told the operator the clone is KEPT; a later finish() must not contradict that.
    if (signaled) { result = { removed: false, path: target.dir, reason: 'interrupted by signal' }; return result; }
    result = cleanupScratchClone({ ...target, execFn, rmFn });
    return result;
  };
  const report = (r) => {
    if (r && !r.removed) { try { process.stderr.write(`codex-direct-task: scratch clone KEPT (${r.reason}): ${r.path}\n`); } catch { /* best-effort */ } }
  };
  const handlers = {};
  const off = () => { for (const sig of Object.keys(handlers)) proc.removeListener(sig, handlers[sig]); };
  for (const sig of ['SIGINT', 'SIGTERM']) {
    handlers[sig] = () => {
      // A signal NEVER deletes: the worker may still be writing (its kill is a separate listener), so the
      // clone is kept and its path reported. Only a normal run end (`finish()`) applies the delete rule.
      signaled = true;
      try { if (target) report({ removed: false, path: target.dir, reason: 'interrupted by signal' }); } catch { /* never throw from a signal handler */ }
      off();
      // We swallowed the default action by listening; restore it when nobody else is listening.
      if (typeof proc.kill === 'function' && proc.listenerCount(sig) === 0) proc.kill(proc.pid, sig);
    };
    proc.prependListener(sig, handlers[sig]);
  }
  return {
    arm(dir, startSha) { target = { dir, startSha }; },
    setStart(startSha) { if (target) target.startSha = startSha; },
    finish() { off(); return run(); },
  };
}

// ── impure: scratch clone, diff capture, gate ────────────────────────────────────────────────────

/** `execFileSync`-shaped default with room for large diffs and git/npm/gate output. */
export const defaultExecFn = (bin, args, opts = {}) =>
  execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 50 * 1024 * 1024, ...opts });

/** How long a gate may hold its pipes after it exited or failed before the wrapper settles without `close`. */
export const GATE_CLOSE_GRACE_MS = 2000;

/** Run-end standards routing: remote wait/run + cancel + local wait/run <= 1140s of the 1800s wall. */
export const GATE_ADMISSION_WAIT_MS = 300000;
export const GATE_RUN_CEILING_MS = 240000;
export const GATE_CANCEL_WAIT_MS = 120000;

/** Detached gates must yield to signal handlers, including while npm's descendants run. */
export function detachedGateExecFn(bin, args, opts = {}) {
  return new Promise((resolveExec, reject) => {
    const { timeout = DEFAULT_TIMEOUT_MS, maxBuffer = 50 * 1024 * 1024, closeGraceMs = GATE_CLOSE_GRACE_MS, bothStreams = false,
      ...spawnOpts } = opts;
    const child = nodeSpawn(bin, args, { ...spawnOpts, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { stdout: [], stderr: [] };
    const sizes = { stdout: 0, stderr: 0 };
    let failure;
    let timer;
    let graceTimer;
    let exitStatus = { code: null, signal: null };
    let settled = false;
    let exited = false;
    const killGroup = () => {
      try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    };
    const removeListeners = () => {
      clearTimeout(timer);
      clearTimeout(graceTimer);
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
      process.removeListener('SIGHUP', onSighup);
    };
    const settle = (code, signal) => {
      if (settled) return;
      settled = true;
      removeListeners();
      const stdout = Buffer.concat(output.stdout).toString('utf8');
      const stderr = Buffer.concat(output.stderr).toString('utf8');
      if (failure || code !== 0 || signal) {
        const error = failure ?? Object.assign(new Error(`gate exited ${signal ?? code}`), { status: code });
        reject(Object.assign(error, { stdout, stderr: bothStreams ? stderr : stderr || error.message,
          status: code, signal, ...(bothStreams ? { diagnostic: error.message } : {}) }));
      } else resolveExec(bothStreams ? { stdout, stderr, status: 0, signal: null } : stdout);
    };
    // A descendant that left the process group (its own `detached`/setsid) survives the group kill and can
    // hold the inherited pipes forever, so `close` may never come: stop reading and settle on our own.
    const startGrace = () => {
      if (settled || graceTimer) return;
      graceTimer = setTimeout(() => {
        killGroup(); // same-group stragglers of a gate that already exited
        child.stdout.destroy();
        child.stderr.destroy();
        settle(exitStatus.code, exitStatus.signal);
      }, closeGraceMs);
    };
    const cancel = signal => {
      killGroup();
      removeListeners();
      // Reap the killed leader before re-raising, so foreground cancellation leaves no orphan zombie.
      // An already-exited leader or an escaped descendant cannot stretch cancellation beyond the grace.
      let raised = false;
      const raise = () => {
        if (raised) return;
        raised = true;
        removeListeners();
        process.kill(process.pid, signal);
      };
      if (exited) raise();
      else {
        child.once('exit', raise);
        timer = setTimeout(raise, closeGraceMs);
      }
    };
    const onSigint = () => cancel('SIGINT');
    const onSigterm = () => cancel('SIGTERM');
    const onSighup = () => cancel('SIGHUP');
    const fail = error => { failure ??= error; killGroup(); startGrace(); };
    for (const stream of ['stdout', 'stderr']) {
      child[stream].on('data', chunk => {
        if (failure) return;
        const bytes = Buffer.from(chunk);
        sizes[stream] += bytes.length;
        if (sizes[stream] > maxBuffer) {
          fail(new Error(`gate ${stream} exceeded maxBuffer (${maxBuffer} bytes)`));
        } else output[stream].push(bytes);
      });
    }
    child.once('error', error => {
      failure ??= error;
      killGroup();
      settle(null, null);
    });
    child.once('close', (code, signal) => settle(code, signal));
    // A failed parent can exit before descendants close their inherited pipes.
    child.once('exit', (code, signal) => {
      exited = true;
      exitStatus = { code, signal };
      if (code !== 0 || signal) killGroup();
      startGrace();
    });
    if (timeout > 0) {
      timer = setTimeout(() => fail(Object.assign(new Error(`gate timed out after ${timeout}ms`), { timedOut: true })), timeout);
      timer.unref();
    }
    // Run before the internal-job listener exits and writes the failed job record.
    process.prependListener('SIGINT', onSigint);
    process.prependListener('SIGTERM', onSigterm);
    process.prependListener('SIGHUP', onSighup);
  });
}

/**
 * Make a fresh, isolated scratch clone of `repoRoot` and install its deps — the default target when the
 * caller names no existing directory. Injectable `execFn`/`mkTempDir`/`existsFn` for testing without a real
 * git/npm process.
 *
 * #3782 — RATIFIED 2026-09-22 (this item's own resolution). This used to unconditionally rewrite the clone's
 * `origin` from the local `repoRoot` path to the REAL push remote ("so a human who likes the diff can push
 * straight from the scratch clone if they choose to"), while `buildCodexPrompt` told Codex — in prose alone —
 * never to commit or push. Codex runs here with `-s workspace-write` and a real shell; nothing enforced that
 * sentence. #3690 Fork 1 rules that authority over what a delegated agent may DO belongs to the typed-operation
 * catalog, never to a transport's prompt text — this rewrite was exactly that gap: it handed the clone a
 * push-capable origin by default. A live probe on this operator's own machine (see the PR this landed in)
 * found ambient SSH-agent credentials that WOULD authenticate a push through that rewritten origin — the risk
 * was real, not theoretical.
 *
 * The fix is least-privilege by default: leave `origin` at the local `repoRoot` path (clone's default) and
 * resolve+return the real remote URL as `realOrigin` for the caller to print, rather than wiring it into the
 * clone's git config. A human who wants the convenience the old comment described can still get it — either
 * by running `git -C <dest> remote set-url origin <realOrigin>` themselves after reading the printed report,
 * or by passing `wireOriginToRemote: true` here (CLI: `--wire-origin-to-remote`) to opt back into the old
 * behavior explicitly. Nothing about `--dir` (an existing checkout a caller names directly) changes — that
 * checkout's own `origin` was never touched by this function and still is not.
 * @param {object} opts
 * @param {string} opts.repoRoot
 * @param {(prefix: string) => string} [opts.mkTempDir]
 * @param {Function} [opts.execFn]
 * @param {(path: string) => boolean} [opts.existsFn]
 * @param {boolean} [opts.installDeps] - default true; a caller in a hurry for a task that touches no code
 *   dependent on `node_modules` may pass false.
 * @param {string|Array} [opts.installStdio] - defaults to inherit; JSON callers redirect stdout to stderr.
 * @param {Function} [opts.installExecFn] - optional async installer; returns a Promise when given.
 * @param {number} [opts.installTimeoutMs] - async install deadline, default five minutes.
 * @param {Function} [opts.cloneExecFn] - optional async `git clone` runner; returns a Promise when given.
 * @param {number} [opts.cloneTimeoutMs] - async clone deadline, default ten minutes.
 * @param {(text: string) => void} [opts.diagnosticFn] - where async clone/install output is relayed (stderr).
 * @param {boolean} [opts.wireOriginToRemote] - default false (#3782). When true, opts back into the pre-#3782
 *   behavior: rewrite the clone's `origin` to the real remote so a human can push straight from it. Best-effort
 *   either way — an offline/no-remote `repoRoot` (e.g. a test fixture) just leaves `realOrigin` null.
 * @returns {{dest: string, cloned: true, depsInstall: {bin: string, args: string[]}|null, realOrigin:
 *   string|null, originWired: boolean}|Promise<object>}
 */
export function setupScratchClone({
  repoRoot,
  mkTempDir = (prefix) => mkdtempSync(prefix),
  execFn = defaultExecFn,
  existsFn = existsSync,
  installDeps = true,
  installStdio = 'inherit',
  installExecFn,
  installTimeoutMs = DEFAULT_INSTALL_TIMEOUT_MS,
  cloneExecFn,
  cloneTimeoutMs = DEFAULT_CLONE_TIMEOUT_MS,
  diagnosticFn = text => process.stderr.write(text),
  wireOriginToRemote = false,
} = {}) {
  if (typeof repoRoot !== 'string' || !repoRoot.trim()) {
    throw new TypeError('codex-direct-task: `repoRoot` must be a non-empty path');
  }
  const dest = mkTempDir(join(tmpdir(), 'we-codex-direct-'));
  const cloneArgs = buildScratchCloneArgv({ repoRoot, dest });
  const afterClone = () => finishScratchClone({
    repoRoot, dest, execFn, existsFn, installDeps, installStdio, installExecFn, installTimeoutMs, diagnosticFn,
    wireOriginToRemote,
  });
  if (cloneExecFn) {
    return runDiagnosedStep(cloneExecFn, 'scratch clone (git clone)', 'git', cloneArgs,
      { timeout: cloneTimeoutMs }, diagnosticFn).then(afterClone);
  }
  execFn('git', cloneArgs);
  return afterClone();
}

/** Relay a bounded tail of a piped step's output, so a detached job's stderr log keeps its diagnostics. */
function relayStepOutput(diagnosticFn, ...texts) {
  for (const text of texts) {
    const s = typeof text === 'string' ? text : Buffer.isBuffer(text) ? text.toString('utf8') : '';
    if (!s) continue;
    const tail = s.length > EXEC_DIAGNOSTIC_TAIL_BYTES ? `…${s.slice(-EXEC_DIAGNOSTIC_TAIL_BYTES)}` : s;
    diagnosticFn(tail.endsWith('\n') ? tail : `${tail}\n`);
  }
}

/** Await an async exec step; relay its output and name the step in any failure. */
function runDiagnosedStep(runner, label, bin, args, opts, diagnosticFn) {
  // Start synchronously so the runner's signal listeners attach before any queued signal is dispatched.
  let pending;
  try { pending = Promise.resolve(runner(bin, args, opts)); } catch (error) { pending = Promise.reject(error); }
  return pending.then(stdout => { relayStepOutput(diagnosticFn, stdout); return stdout; }, error => {
    relayStepOutput(diagnosticFn, error?.stdout, error?.stderr);
    const reason = String(error?.message ?? error).replace(/^gate /, '');
    throw new Error(`${label} failed: ${reason}`, { cause: error });
  });
}

function finishScratchClone({
  repoRoot, dest, execFn, existsFn, installDeps, installStdio, installExecFn, installTimeoutMs, diagnosticFn,
  wireOriginToRemote,
}) {
  // Resolve the real push remote so it can be REPORTED — never silently wired in by default (#3782). Best-
  // effort: an offline/no-remote repoRoot (e.g. a test fixture) just leaves `realOrigin` null; `origin` in the
  // clone stays at the local `repoRoot` path (git clone's own default), which is not push-capable to anywhere
  // that matters.
  let realOrigin = null;
  try {
    const url = execFn('git', ['-C', repoRoot, 'remote', 'get-url', 'origin'], { timeout: GIT_STEP_TIMEOUT_MS }).trim();
    if (url) realOrigin = url;
  } catch { /* no origin on repoRoot, or remote command unavailable */ }
  let originWired = false;
  if (wireOriginToRemote && realOrigin) {
    try {
      execFn('git', ['-C', dest, 'remote', 'set-url', 'origin', realOrigin], { timeout: GIT_STEP_TIMEOUT_MS });
      originWired = true;
    } catch { /* set-url failed — clone still works with the local-path origin */ }
  }

  const depsInstall = installDeps ? planDepsInstall(dest, existsFn) : null;
  const result = { dest, cloned: true, depsInstall, realOrigin, originWired };
  if (depsInstall && installExecFn) {
    return runDiagnosedStep(installExecFn, `dependency install (${depsInstall.bin} ${depsInstall.args.join(' ')})`,
      depsInstall.bin, depsInstall.args, { cwd: dest, stdio: installStdio, timeout: installTimeoutMs }, diagnosticFn)
      .then(() => result);
  }
  if (depsInstall) execFn(depsInstall.bin, depsInstall.args, { cwd: dest, stdio: installStdio });
  return result;
}

/**
 * The real diff/status in `dir`, captured relative to `startSha` — NOT relative to the working tree's index,
 * because Codex ran with a real shell and COULD run `git commit` on its own despite the prompt's instruction
 * not to (see `buildCodexPrompt`). `git diff <startSha>` compares a fixed starting point to the CURRENT
 * working tree regardless of how many commits landed in between, so the reported diff is correct either way —
 * and `commits` below tells the caller plainly if that happened, because it changes what "review this diff"
 * means for them (there is now a commit boundary inside it they may want to `git reset --soft` before using
 * it). This function NEVER commits, stages real content, or pushes — the one `git add` it runs is
 * `--intent-to-add`, which stages a PATH with ZERO byte content, purely so a brand-new untracked file shows up
 * INSIDE `git diff`'s output instead of being invisible to it (untracked files never appear in `git diff`,
 * intent-to-add or not, except as the empty-old-side entries this trick produces).
 * @param {object} opts
 * @param {string} opts.dir
 * @param {string} opts.startSha
 * @param {Function} [opts.execFn]
 * @returns {{status: string, diff: string, diffStat: string, commits: string[], hasChanges: boolean, nested?: string}}
 *   `nested` is set when edits inside a repository held here are not in `diff`, or that cannot be told.
 */
export function captureDiff({ dir, startSha, execFn = defaultExecFn }) {
  if (typeof dir !== 'string' || !dir.trim()) throw new TypeError('codex-direct-task: `dir` must be a non-empty path');
  if (typeof startSha !== 'string' || !startSha.trim()) throw new TypeError('codex-direct-task: `startSha` must be a non-empty sha');

  // Codex can write this checkout's git config: the shared lane pins apply, diff drivers and textconv stay off, and a
  // checkout that defines a filter driver (which `status`/`diff` would run on worktree content) is refused first.
  const git = (args) => execFn('git', ['-C', dir, ...laneGitConfigArgs(), '--no-replace-objects', ...hardenLaneGitArgs(args)],
    { env: laneGitHardeningEnv(), timeout: GIT_STEP_TIMEOUT_MS });
  assertNoLaneFilterDrivers(git);
  const status = git(['status', '--porcelain', '-z']);
  const untracked = status.split('\0').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3));
  if (untracked.length) {
    try { git(['add', '--intent-to-add', '--', ...untracked]); } catch { /* best-effort */ }
  }
  const diff = git(['diff', '--text', startSha]);
  const diffStat = git(['diff', '--stat', startSha]);
  const commitsRaw = git(['log', '--oneline', `${startSha}..HEAD`]);
  const commits = commitsRaw.split('\n').map((l) => l.trim()).filter(Boolean);
  // The pinned reads leave out edits inside a nested repository, so "no changes" would be a guess there.
  // A clone that git cannot read at all (`broken`) has already failed the reads above.
  const state = existsSync(dir) ? nestedRepositoryState(dir, process.env) : null;
  const nested = state === 'broken' ? null : state;
  return { status: status.split('\0').filter(Boolean).join('\n'), diff, diffStat, commits,
    hasChanges: diff.trim().length > 0 || commits.length > 0 || nested !== null,
    ...(nested === null ? {} : { nested, note: 'the checkout holds a nested repository: the diff does not show what changed inside it' }) };
}

/**
 * Optionally run this repo's own gate on the result — NEVER commits. `mode`:
 *   - `'none'`: does nothing.
 *   - `'standards'`: compatibility alias for standards only.
 *   - `'related'`: diff-selected verify-lane gate.
 *   - `'full'` (default for edit tasks): verify-lane whole unit tier plus standards.
 * `full` and `related` need this repo's `scripts/verify-lane.mjs`; a checkout without it (a sibling repo's `--dir`)
 * gets the named failed outcome `unavailable: 'gate-unavailable'`, never a pass.
 * With `asyncExecFn`, an executed gate returns a Promise; synchronous callers keep the existing contract.
 * @param {object} opts
 * @param {string} opts.dir
 * @param {'none'|'standards'|'related'|'full'} opts.mode
 * @param {Function} [opts.execFn]
 * @param {(path: string) => boolean} [opts.existsFn]
 * @returns {{ran: boolean, mode: string, steps: {cmd: string, pass: boolean, output: string}[], pass: boolean, unavailable?: string}}
 */
export function runGate({ dir, mode, execFn = defaultExecFn, asyncExecFn, env = process.env, existsFn = existsSync,
  readFileFn = readFileSync, timeoutMs = DEFAULT_TIMEOUT_MS, logFile, round = 1, nowFn = Date.now }) {
  if (mode === 'none' || !mode) return { ran: false, mode: 'none', steps: [], pass: true };
  if (!['full', 'related', 'standards'].includes(mode)) throw new Error('invalid build gate');
  const unavailable = (cmd, output) => ({ ran: false, mode, unavailable: 'gate-unavailable', pass: false,
    steps: [{ cmd, pass: false, output }] });
  if (mode !== 'standards' && !existsFn(join(dir, 'scripts', 'verify-lane.mjs'))) {
    return unavailable('node scripts/verify-lane.mjs',
      `gate unavailable: ${mode} needs scripts/verify-lane.mjs, which this checkout does not have; pass --gate=standards or --gate=none for it`);
  }
  let [bin, args] = mode === 'full'
    ? ['node', ['scripts/verify-lane.mjs', 'run', '--gate=npm run test:unit && npm run check:standards']]
    : mode === 'related' ? ['node', ['scripts/verify-lane.mjs', 'run']]
      : ['npm', ['run', 'check:standards']];
  const admissionCli = join('scripts', 'readiness', 'heavy-admission.mjs');
  if (mode === 'standards' && env.WE_HEAVY_ADMISSION_HELD !== '1' && existsFn(join(dir, admissionCli))) {
    let source;
    try { source = String(readFileFn(join(dir, admissionCli), 'utf8')); }
    catch (error) {
      return unavailable(`node ${admissionCli}`, `gate unavailable: cannot read heavy-admission at ${dir} (${error.code ?? error.message}); the gate did not run`);
    }
    if (!source.includes("flags['run-ceiling-ms']") || !source.includes("flags['wait-ms']") || !source.includes('WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS')) {
      return unavailable(`node ${admissionCli}`, `gate unavailable: heavy-admission at ${dir} predates run --run-ceiling-ms/--wait-ms`);
    }
    [bin, args] = ['node', [admissionCli, 'run', `--wait-ms=${GATE_ADMISSION_WAIT_MS}`, `--run-ceiling-ms=${GATE_RUN_CEILING_MS}`, '--', bin, ...args]];
  }
  // Even a held slot must not let the inner standards wrapper dispatch remotely.
  const gateEnv = mode === 'standards' ? { ...env, WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS: String(GATE_CANCEL_WAIT_MS) }
    : mode === 'related' ? { ...env, WE_BUILD_FINAL_GATE: 'related' } : env;
  if (mode === 'standards') delete gateEnv.WE_FORGE_GATE_DISPATCH;
  const cmd = `${bin} ${args.join(' ')}`;
  const started = nowFn();
  const finish = (value, error) => {
    const streams = typeof value === 'string' || Buffer.isBuffer(value)
      ? { stdout: value, stderr: '', status: 0, signal: null } : value ?? {};
    const stdout = String(streams.stdout ?? '');
    const stderr = String(streams.stderr ?? (error && !streams.diagnostic ? error.message : '') ?? '');
    // execFileSync returns text/Buffer; promisified execFile fulfills with only the two streams.
    // Infer success only for that complete fulfilled shape, preserving explicit unknown/failure status.
    const outputOnly = !error && streams.status === undefined && streams.code === undefined
      && [streams.stdout, streams.stderr].every(stream => typeof stream === 'string' || Buffer.isBuffer(stream));
    const status = streams.status ?? (typeof streams.code === 'number' ? streams.code : outputOnly ? 0 : null);
    const signal = streams.signal ?? null;
    const timedOut = error && (asyncExecFn ? error.timedOut === true : error.code === 'ETIMEDOUT');
    const ceilingExpired = /run exceeded \d+ms and was stopped/.test(stdout + stderr) && !(stdout + stderr).includes('remote termination unconfirmed');
    const name = timedOut || (status === 124 && ceilingExpired) ? 'gate-timeout' : status === 75 ? 'gate-deferred' : status === 124 ? 'gate-unconfirmed' : null;
    const pass = !error && status === 0 && !signal && streams.timedOut !== true;
    const ms = nowFn() - started;
    const result = { ran: true, mode, pass, steps: [{ cmd, pass, output: stdout + stderr }], ...(name ? { unavailable: name } : {}) };
    if (logFile) {
      // Bound streams independently in bytes; keep the header and any diagnostic intact.
      const tail = stream => {
        const bytes = Buffer.from(stream);
        const limit = 524288;
        return bytes.length > limit
          ? Buffer.concat([Buffer.from(`[truncated ${bytes.length - limit} bytes]\n`), bytes.subarray(-limit)]) : bytes;
      };
      const record = Buffer.concat([
        Buffer.from(`# gate round ${round} ${new Date(nowFn()).toISOString()} cmd=${cmd} exit=${status} signal=${signal} ms=${ms} unavailable=${name ?? 'none'} pass=${pass}\n`),
        tail(stdout), Buffer.from('\n--- stderr ---\n'), tail(stderr),
        Buffer.from(streams.diagnostic ? `\n--- diagnostic ---\n${streams.diagnostic}\n` : '\n'),
      ]);
      try {
        mkdirSync(dirname(logFile), { recursive: true });
        if (round === 1) writeFileSync(logFile, record); else appendFileSync(logFile, record);
        result.logFile = logFile;
      } catch (writeError) { result.logError = writeError.message; }
    }
    return result;
  };
  if (asyncExecFn) {
    return Promise.resolve().then(() => asyncExecFn(bin, args, { cwd: dir, env: gateEnv, timeout: timeoutMs, bothStreams: true }))
      .then(output => finish(output), error => finish(error, error));
  }
  try { return finish(execFn(bin, args, { cwd: dir, env: gateEnv, timeout: timeoutMs })); }
  catch (error) { return finish(error, error); }
}

// ── impure: the real codex exec spawn, streaming JSONL to a log file + (optionally) stdout ─────────

/**
 * Spawn `codex exec` in agentic/workspace-write mode against `dir`, streaming its JSONL event stream to
 * `logFile` (always) and to `process.stdout` (unless `stream: false`) as it arrives — poll-able via
 * `tail -f <logFile>` from another terminal, not just a final blob. A PARENT-IMPOSED timeout wall (Codex has
 * no CLI timeout flag, confirmed by `#3371` probe 6 for the judge role and unchanged here) SIGKILLs the child
 * and resolves (not rejects) with whatever partial JSONL was captured — a killed run's lines are each still
 * individually parseable (`#3371` probe 6).
 * @param {object} opts
 * @param {string} opts.dir
 * @param {string} opts.task
 * @param {string} [opts.model]
 * @param {string} [opts.effort]
 * @param {boolean} [opts.ephemeral]
 * @param {number} [opts.timeoutMs]
 * @param {string} opts.logFile
 * @param {boolean} [opts.stream]
 * @param {Function} [opts.spawnFn]
 * @param {string} [opts.cli]
 * @returns {Promise<{stdout: string, stderr: string, code: number|null, timedOut: boolean, argv: string[]}>}
 */
export async function runCodexDirectExec({
  dir,
  task,
  outputSchemaFile,
  model,
  effort, taskKind, size, epic, decision, care, mandatoryLens, route, log,
  ephemeral = false,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  logFile,
  stream = true,
  spawnFn = nodeSpawn,
  cli = CODEX_CLI,
  gitDir = join(dir, '.git'),
  writableRoots = [],
  tempRoot,
  env = process.env,
  review = false,
  policy, resumeThreadId,
  closeGraceMs = GATE_CLOSE_GRACE_MS,
  preflight = false,
} = {}) {
  // Inside `.git/` — NEVER inside the working tree. A real live run against this very script found the bug
  // this avoids: a last-message/log file written into `dir` shows up as an untracked `??` file and pollutes
  // `captureDiff`'s output with the SCRIPT's own bookkeeping instead of only the task's real changes. Mirrors
  // `we:scripts/lane-pool.mjs`'s own `DEPS_MARKER`/`LEASE_MARKER` convention — inside `.git/` is "never
  // tracked or git-cleaned... never seen by `git status --porcelain`" for exactly this reason.
  const outputLastMessageFile = join(gitDir, preflight ? `codex-sandbox-preflight-${randomUUID()}-last-message.txt` : review ? `codex-self-review-${randomUUID()}-last-message.txt` : 'codex-direct-task-last-message.txt');
  route ??= resolveCodexTaskRoute({ kind: taskKind ?? (review ? 'review' : 'worker'), size, epic, decision, care, mandatoryLens, model, effort, env, log });
  const argv = buildCodexDirectTaskArgv({ env, route, cwd: dir, outputLastMessageFile, outputSchemaFile, model, effort, ephemeral, review, writableRoots, tempRoot, resumeThreadId });
  // Before anything is written or started, so a refused name leaves nothing behind.
  const startEnv = codexStartEnv(env, [], { directTask: true });
  assertDirectPushRefusal();
  const prompt = preflight ? `Run exactly this command once in the target checkout: ${SANDBOX_PREFLIGHT_COMMAND}\nDo not run any other command. Do not modify files. Return the command result through command execution.` : buildCodexPrompt(task, { review, policy, dir });
  writeFileSync(logFile, '', { flag: resumeThreadId ? 'a' : 'w' });
  // A resumed turn that emits no final file must not reuse an earlier completion report.
  rmSync(outputLastMessageFile, { force: true });

  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      // Codex starts without variables it doesn't need: build and review get the listed ones only.
      const childEnv = review ? { ...startEnv, PATH: codexDirectShimPath(env.PATH) }
        : { ...startEnv, PATH: codexDirectTaskPath(env),...(tempRoot ? { TMPDIR: tempRoot, TMP: tempRoot, TEMP: tempRoot } : {}) };
      child = spawnFn(cli, argv, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: childEnv });
    } catch (e) {
      reject(Object.assign(new Error(`codex-direct-task: could not start \`${cli}\`: ${e.message}`, { cause: e }), { code: e.code, errno: e.errno }));
      return;
    }
    let out = '';
    let err = '';
    let timer = null;
    let graceTimer = null;
    let exitCode = null;
    let killed = false;
    let settled = false;
    const removeSignalListeners = () => {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
    };
    const killWorker = () => {
      try {
        if (Number.isInteger(child.pid) && child.pid > 0) process.kill(-child.pid, 'SIGKILL');
      } catch { /* already gone, or process-group kill is unavailable */ }
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    };
    const onSignal = (signal) => {
      killWorker();
      removeSignalListeners();
      process.kill(process.pid, signal);
    };
    const onSigint = () => onSignal('SIGINT');
    const onSigterm = () => onSignal('SIGTERM');
    const settle = (r) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      removeSignalListeners();
      resolvePromise(r);
    };
    // A descendant outside the worker's process group can hold its pipes after it exited or was killed,
    // so `close` may never come: stop reading after a short grace and settle on our own.
    const startGrace = () => {
      if (settled || graceTimer) return;
      graceTimer = setTimeout(() => {
        // Same-group stragglers must not keep editing the worktree that diff capture and the gate read next.
        killWorker();
        child.stdout?.destroy?.();
        child.stderr?.destroy?.();
        recordStdout(stdoutDecoder.decode());
        settle({ stdout: out, stderr: err, code: exitCode, timedOut: killed, argv, outputLastMessageFile });
      }, closeGraceMs);
    };
    // Job bookkeeping installs an exit handler before execution starts. Kill the worker group
    // first, before that handler can exit the wrapper and leave its detached worker running.
    process.prependListener('SIGINT', onSigint);
    process.prependListener('SIGTERM', onSigterm);
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        killed = true;
        killWorker();
        startGrace();
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    const stdoutDecoder = new TextDecoder();
    const recordStdout = (text) => {
      if (!text) return;
      out += text;
      appendFileSync(logFile, text);
      if (stream) process.stdout.write(text);
    };
    child.stdout?.on('data', (d) => recordStdout(stdoutDecoder.decode(d, { stream: true })));
    child.stderr?.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      removeSignalListeners();
      reject(Object.assign(new Error(`codex-direct-task: \`${cli}\` failed to run: ${e.message}`, { cause: e }), { code: e.code, errno: e.errno }));
    });
    child.on('close', (code) => {
      recordStdout(stdoutDecoder.decode());
      settle({ stdout: out, stderr: err, code, timedOut: killed, argv, outputLastMessageFile });
    });
    child.on('exit', (code) => { exitCode = code; startGrace(); });
    // NO POSITIONAL PROMPT — the task rides stdin, and `.end()` closes it (the stdin-trap avoidance).
    child.stdin?.on('error', () => { /* the child may exit before we finish writing; `close` reports it */ });
    child.stdin?.end(prompt);
  });
}

export const SANDBOX_PREFLIGHT_COMMAND = 'node scripts/readiness/heavy-admission.mjs sandbox-preflight';

/** Strict command transport: an agent's prose cannot establish sandbox authority. */
export function validateSandboxPreflight(run, root) {
  const fail = (operation = 'evidence', code = 'unclassified', message = 'Preflight evidence check failed') => {
    if (!code || code === 'unknown') code = 'unclassified';
    throw Object.assign(new Error(`heavy-queue-sandbox-unwritable: operation=${operation} code=${code}; ${message}; inspect the preflight log and sandbox grants before retrying`), { operation, code });
  };
  const evidence = check => fail('evidence', 'unclassified', `Preflight ${check} check failed`);
  if (run.timedOut) fail('worker', 'ETIMEDOUT', 'Preflight timeout check failed');
  let events;
  try { events = run.stdout.split('\n').filter(line => line.trim()).map(line => JSON.parse(line)); }
  catch { fail('evidence', 'unclassified', `Preflight JSONL check failed: ${JSON.stringify(typeof run.stdout === 'string' ? run.stdout.slice(0, 1000) : null)}`); }
  const allowedEvents = ['thread.started', 'turn.started', 'turn.completed', 'item.started', 'item.updated', 'item.completed'];
  if (events.some(e => !e || typeof e !== 'object' || Array.isArray(e) || !allowedEvents.includes(e.type) ||
      (!e.type.startsWith('item.') && Object.hasOwn(e, 'item')))) evidence('event envelope');
  const threads = events.filter(e => e.type === 'thread.started');
  if (threads.length !== 1 || events[0] !== threads[0] ||
      typeof threads[0].thread_id !== 'string' || !threads[0].thread_id.trim()) evidence('thread envelope');
  if (events.filter(e => e.type === 'turn.completed').length !== 1 || events.at(-1)?.type !== 'turn.completed') evidence('turn completion');
  if (events.filter(e => e.type === 'turn.started').length !== 1 || events[1]?.type !== 'turn.started' ||
      events.slice(2, -1).some(e => !e.type.startsWith('item.'))) evidence('turn lifecycle');
  const allowedCommands = [SANDBOX_PREFLIGHT_COMMAND,
    ...['/bin/zsh', '/bin/bash'].map(shell => `${shell} -lc '${SANDBOX_PREFLIGHT_COMMAND}'`)];
  const commands = new Map();
  for (const event of events) {
    if (event.type.startsWith('item.') || event.item != null) {
      if (!['command_execution', 'agent_message', 'reasoning'].includes(event.item?.type)) evidence('item type');
      if (event.item.type !== 'command_execution') continue;
      const item = event.item;
      if (typeof item.id !== 'string') evidence('command id');
      if (!allowedCommands.includes(item.command)) evidence('allowed command');
      const group = commands.get(item.id) ?? [];
      group.push(event);
      commands.set(item.id, group);
    }
  }
  if (commands.size !== 1) evidence('command invocation count');
  const invocation = [...commands.values()][0];
  const starts = invocation.filter(e => e.type === 'item.started');
  const completions = invocation.filter(e => e.type === 'item.completed');
  if (starts.length > 1 || (starts.length === 1 && invocation[0] !== starts[0]) || completions.length !== 1 ||
      invocation.length !== starts.length + completions.length) evidence('command lifecycle');
  const item = completions[0].item;
  let value;
  // command_execution merges stderr with stdout. The tools-root guard emits one
  // provenance line before re-exec; permit only that entry's exact banner shape.
  const provenance = /^\[tools-root\] running scripts\/readiness\/heavy-admission\.mjs from \/[^\x00-\x1f\x7f-\x9f\u2028\u2029]+ @ [a-f0-9]{7}\r?\n/;
  try { value = JSON.parse(item.aggregated_output.replace(provenance, '')); } catch { evidence('result JSON'); }
  const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === keys.sort().join(',');
  const nullableCode = code => code === null || typeof code === 'string';
  if (!exact(value, ['version', 'root', 'success', 'operation', 'code', 'cleanupErrors']) ||
      value.version !== 1 || typeof value.root !== 'string' || !isAbsolute(value.root) || value.root !== root ||
      typeof value.success !== 'boolean' || !nullableCode(value.code) ||
      !['complete', 'create-root', 'create-source', 'reserve-destination', 'rename', 'remove'].includes(value.operation) ||
      !Array.isArray(value.cleanupErrors) || value.cleanupErrors.length > 2 ||
      value.cleanupErrors.some((entry, index) => !exact(entry, ['operation', 'code']) ||
        !['remove-source', 'remove-destination'].includes(entry.operation) || !nullableCode(entry.code) ||
        (index > 0 && (value.cleanupErrors[index - 1].operation !== 'remove-source' || entry.operation !== 'remove-destination')))) evidence('protocol fields');
  if (value.success ? value.operation !== 'complete' || value.code !== null || value.cleanupErrors.length !== 0 :
      value.operation === 'complete' || (value.operation === 'remove' &&
        (value.cleanupErrors.length === 0 || value.code !== value.cleanupErrors[0].code))) evidence('protocol consistency');
  if (run.stderr && run.stderr.split(/\r?\n/).some(line => line !== '' && line !== 'Reading prompt from stdin...')) {
    fail('worker', 'unclassified', 'Preflight stderr check failed');
  }
  if (run.code !== 0) fail('worker', 'unclassified', 'Preflight worker exit check failed');
  if (value.success ? item.status !== 'completed' || item.exit_code !== 0 : item.status !== 'failed' || item.exit_code !== 1) evidence('command outcome');
  if (!value.success) fail(value.operation, value.code, 'Preflight probe result check failed');
  return value;
}

// ── the orchestrator ──────────────────────────────────────────────────────────────────────────────

/**
 * THE ENTRY POINT a caller (a CLI invocation, or another script) uses. Resolves the target directory
 * (caller-named, or a fresh scratch clone), runs `codex exec`, captures the diff, optionally gates, and
 * returns a full report. NEVER commits, NEVER pushes.
 * @param {object} opts
 * @param {string} opts.task
 * @param {string} [opts.dir] - an existing checkout/lane to work in. Omit to get a fresh scratch clone.
 * @param {string} [opts.repoRoot] - where to clone FROM when `dir` is omitted. Required in that case.
 * @param {string} [opts.model] - #x8wbivt: defaults to the task route (via `buildCodexDirectTaskArgv`'s own
 *   default) when omitted — never left to the CLI's own implicit resolution.
 * @param {string} [opts.effort] - explicit effort wins over `tier` — see `resolveCodexEffort`.
 * @param {'haiku'|'sonnet'|'opus'} [opts.tier] - #x8wbivt: the ratified rung vocabulary. Resolved to a real
 *   `model_reasoning_effort` value via `resolveCodexEffort`; ignored when `effort` is also given.
 * @param {boolean} [opts.ephemeral]
 * @param {number} [opts.timeoutMs]
 * @param {'none'|'standards'|'full'} [opts.gate]
 * @param {string} [opts.logFile]
 * @param {boolean} [opts.stream]
 * @param {boolean} [opts.installDeps]
 * @param {Function} [opts.installExecFn] - async install runner, awaited before starting Codex.
 * @param {number} [opts.installTimeoutMs] - async install deadline, default five minutes.
 * @param {Function} [opts.cloneExecFn] - async scratch-clone runner, awaited before installing.
 * @param {number} [opts.cloneTimeoutMs] - async clone deadline, default ten minutes.
 * @param {boolean} [opts.wireOriginToRemote] - #3782: default false — forwarded to `setupScratchClone`. Only
 *   meaningful when `dir` is omitted (a scratch clone is actually made); ignored for a caller-named `--dir`.
 * @param {boolean} [opts.clearRolloutAfterRun] - #x8wbivt Fork 4: when true, use the ratified read-then-delete
 *   shape (`collectAndClearRolloutQuota`) instead of the default read-only lookup — only worth setting for a
 *   caller with no `codex exec resume` use case for this particular run (see `readRolloutQuota`'s header).
 *   Default false: this script's whole point is resumability.
 * @param {NodeJS.ProcessEnv} [opts.env] - for `resolveCodexHome`. Default `process.env`.
 * @param {Function} [opts.execFn]
 * @param {Function} [opts.spawnFn]
 * @param {(prefix: string) => string} [opts.mkTempDir]
 * @param {(path: string) => boolean} [opts.existsFn]
 * @param {Function} [opts.readQuotaFn] - injectable, default `readRolloutQuota`.
 * @param {Function} [opts.collectQuotaFn] - injectable, default `collectAndClearRolloutQuota`.
 * @param {Function} [opts.loadTranscriptCheck] - injectable lazy checker import.
 * @returns {Promise<object>} the full report — see the CLI's `--json` output for its exact shape.
 */
export async function codexDirectTask(opts = {}) {
  // First of all, so a refused name in WE_CODEX_PASS_ENV leaves no folder, clone or file behind.
  codexStartEnv(opts.env);
  if (opts.dir) return runCodexDirectTask(opts);
  const guard = createScratchGuard({ execFn: opts.execFn });
  let report;
  try {
    report = await runCodexDirectTask({ ...opts, scratchGuard: guard });
  } catch (error) {
    const cleanup = guard.finish();
    if (cleanup && !cleanup.removed && error && typeof error === 'object') {
      try { error.scratchCleanup = cleanup; error.message += ` [scratch clone KEPT (${cleanup.reason}): ${cleanup.path}]`; } catch { /* frozen error */ }
    }
    throw error;
  }
  const cleanup = guard.finish();
  if (cleanup && report.scratch?.created) {
    report.scratch.cleanup = cleanup;
    if (cleanup.removed) {
      // The clone (and the default Codex event log inside its `.git`) no longer exists: keep the paths for
      // provenance but mark them gone, so a consumer does not follow them. A caller-supplied `--log` outside
      // the clone is untouched.
      const inside = (p) => typeof p === 'string' && (p === cleanup.path || p.startsWith(cleanup.path + sep));
      report.dirRemoved = true;
      // No caller `--log` → the log is the default one inside the clone's `.git`, gone by construction. (A
      // path-prefix test alone is wrong on macOS: `tmpdir()` is `/var/...` but git reports `/private/var/...`.)
      report.logFileRemoved = !opts.logFile || inside(report.logFile);
    }
  }
  return report;
}

async function runCodexDirectTask({
  scratchGuard,
  caller = 'codex-direct-task.mjs', repo, pr, card, usageTaskKind,
  task,
  taskFile = null,
  outputSchemaFile,
  dir,
  repoRoot,
  model,
  effort,
  tier, taskKind, size, epic, decision, care, mandatoryLens, log,
  ephemeral = false,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  closeGraceMs = GATE_CLOSE_GRACE_MS,
  gate,
  logFile,
  stream = true,
  installDeps = true,
  installStdio = 'inherit',
  installExecFn,
  installTimeoutMs = DEFAULT_INSTALL_TIMEOUT_MS,
  cloneExecFn,
  cloneTimeoutMs = DEFAULT_CLONE_TIMEOUT_MS,
  wireOriginToRemote = false,
  clearRolloutAfterRun = false,
  review = false,
  env = process.env,
  execFn = defaultExecFn,
  gateExecFn,
  spawnFn = nodeSpawn,
  mkTempDir = (prefix) => mkdtempSync(prefix),
  existsFn = existsSync,
  selfReviewFn,
  selfReview: selfReviewEnabled,
  readQuotaFn = readRolloutQuota,
  collectQuotaFn = collectAndClearRolloutQuota,
  loadTranscriptCheck = () => import('./lib/codex-transcript-check.mjs'),
  resumeThreadId,
} = {}) {
  // Fail before any clone, install or spawn work: a bad resume target must not cost a run.
  if (resumeThreadId !== undefined) assertResumeRequest({ resumeThreadId, ephemeral, outputSchemaFile, dir });
  if (typeof task !== 'string' || !task.trim()) {
    throw new TypeError('codex-direct-task: `task` must be a non-empty string');
  }
  // Asked here too, so that a refusal leaves no clone behind; each start asks again.
  assertDirectPushRefusal();

  const policy = resolveBuildPolicy({ env });
  if (gate !== undefined) { policy.finalGate = gate; policy.sources.finalGate = 'argument'; }
  // A caller class that has its own downstream review (or must stay ephemeral) opts out explicitly.
  if (selfReviewEnabled !== undefined) {
    if (typeof selfReviewEnabled !== 'boolean') throw new TypeError('codex-direct-task: `selfReview` must be a boolean');
    policy.selfReview = { ...policy.selfReview, enabled: selfReviewEnabled };
    policy.sources['selfReview.enabled'] = 'argument';
  }
  // `log: false` silences provenance lines (the route resolver honours the same contract); any other non-function
  // falls back to stderr, and a throwing logger is swallowed — logging must never break a launch.
  const sink = typeof log === 'function' ? log : log === false ? null : line => console.error(line);
  const emit = line => { if (sink) try { sink(line); } catch { /* best-effort */ } };
  emit(formatCascadeSourcesLine('build', { value: policy, sources: policy.sources }));
  gate ??= review ? 'none' : policy.finalGate;
  if (!['none', 'related', 'standards', 'full'].includes(gate)) throw new Error('invalid build gate');
  if (!review && ephemeral && policy.selfReview.enabled) throw new Error('--ephemeral requires self-review off (--no-self-review or build.selfReview.enabled=false): a repair must resume the original builder');
  const briefPolicy = { ...policy, finalGate: gate };
  let targetDir = dir;
  let scratch = null;
  if (!targetDir) {
    if (typeof repoRoot !== 'string' || !repoRoot.trim()) {
      throw new TypeError('codex-direct-task: `dir` was omitted, so `repoRoot` is required to make a scratch clone from');
    }
    // Same refusal as below, before the clone and dependency install it would leave behind.
    if (!review && (gate === 'full' || gate === 'related') && !existsFn(join(repoRoot, 'scripts', 'verify-lane.mjs'))) {
      throw new Error(`codex-direct-task: gate-unavailable — --gate=${gate} needs scripts/verify-lane.mjs, which ${repoRoot} does not have; pass --gate=standards or --gate=none`);
    }
    scratch = await setupScratchClone({
      repoRoot, mkTempDir: (prefix) => { const d = mkTempDir(prefix); scratchGuard?.arm(d); return d; },
      execFn, existsFn, installDeps, installStdio, wireOriginToRemote,
      installExecFn, installTimeoutMs, cloneExecFn, cloneTimeoutMs,
    });
    targetDir = scratch.dest;
  } else if (!existsFn(targetDir)) {
    throw new Error(`codex-direct-task: --dir=${targetDir} does not exist`);
  }
  // Refuse before any Codex spend: the gate this run would end on cannot run in this checkout.
  if (!review && (gate === 'full' || gate === 'related') && !existsFn(join(targetDir, 'scripts', 'verify-lane.mjs'))) {
    throw new Error(`codex-direct-task: gate-unavailable — --gate=${gate} needs scripts/verify-lane.mjs, which ${targetDir} does not have; pass --gate=standards or --gate=none`);
  }

  const startSha = execFn('git', ['-C', targetDir, 'rev-parse', 'HEAD'], { timeout: GIT_STEP_TIMEOUT_MS }).trim();
  scratchGuard?.setStart(startSha);
  // Same `.git/`-hiding reasoning as `outputLastMessageFile` above — the default log file must never leak
  // into `captureDiff`'s output. A caller-supplied `--log=<path>` is trusted as-is (their choice, their risk).
  const gitDir = execFn('git', ['-C', targetDir, 'rev-parse', '--absolute-git-dir'], { timeout: GIT_STEP_TIMEOUT_MS }).trim();
  const resolvedLogFile = logFile || join(gitDir, review ? `codex-self-review-${randomUUID()}.jsonl` : 'codex-direct-task.jsonl');
  mkdirSync(dirname(resolvedLogFile), { recursive: true });

  const route = resolveCodexTaskRoute({ kind: taskKind ?? (review ? 'review' : 'worker'), size, epic, decision, care, mandatoryLens,
    model, effort: effort !== undefined || tier !== undefined ? resolveCodexEffort({ tier, effort }) : undefined, env, log });
  ({ model, effort } = route);

  // A private temp root isolates concurrent fixture repositories. Keep it for manual resume/debugging,
  // just like the persisted Codex session and log; review mode allocates no new writable roots.
  const tempRoot = review ? undefined : mkdtempSync(join(tmpdir(), 'we-codex-task-tmp-'));
  // The remote admission root sits beside the heavy lock root, exactly as heavy-admission derives it
  // (`join(dirname(lockRoot), 'remote')`). Without it the sandbox cannot read remote health or take a
  // remote slot, so every Codex-run gate silently fell back to local admission on this host.
  const heavyLockRoot = review ? undefined : resolve(targetDir, admissionLockRoot(resolve(targetDir), env));
  // Relative pool overrides belong to the worker checkout. Freeze the expanded absolute pool for
  // probes, builders, resumed repairs and gates so none reinterprets it against a different cwd.
  if (!review && env.LANE_POOL_ROOT) env = { ...env, LANE_POOL_ROOT: dirname(dirname(heavyLockRoot)) };
  const writableRoots = review ? [] : [gitDir, heavyLockRoot, join(dirname(heavyLockRoot), 'remote'), tempRoot];
  const sandboxPreflights = [];
  const preflight = async () => {
    if (review) return;
    const probeLog = join(gitDir, `codex-sandbox-preflight-${randomUUID()}.jsonl`);
    try {
      if (!existsFn(join(targetDir, 'scripts/readiness/heavy-admission.mjs'))) {
        throw Object.assign(new Error('heavy-queue-sandbox-unwritable: operation=availability code=ENOENT; target lacks sandbox-preflight script; inspect target checkout before retrying'), { operation: 'availability', code: 'ENOENT' });
      }
      let probe;
      try { probe = await runCodexDirectExec({ dir: targetDir, route, model, effort, ephemeral: true,
        timeoutMs: timeoutMs > 0 ? Math.min(timeoutMs, 30_000) : 30_000,
        logFile: probeLog,
        stream, spawnFn, gitDir, writableRoots, tempRoot, env, preflight: true, closeGraceMs }); }
      catch (error) {
        const code = [error.code, error.errno].filter(value => value != null).map(String)
          .find(value => value.trim() && value !== 'unknown') ?? 'unclassified';
        throw Object.assign(new Error(`heavy-queue-sandbox-unwritable: operation=worker code=${code}; ${error.message}`), { operation: 'worker', code });
      }
      validateSandboxPreflight(probe, heavyLockRoot);
      sandboxPreflights.push({ success: true, logFile: probeLog });
    } catch (error) {
      sandboxPreflights.push({ success: false, operation: error.operation, code: error.code, message: error.message, logFile: probeLog });
      emit(`sandbox preflight (${policy.sandboxPreflight}): ${error.message}`);
      if (policy.sandboxPreflight === 'enforce') throw error;
    }
  };
  await preflight();
  const run = await withCodexUsage({ model, effort, taskKind: usageTaskKind ?? taskKind ?? (review ? 'review' : 'worker'), caller, repo, pr, card, cwd: targetDir }, () => runCodexDirectExec({
    dir: targetDir, task, outputSchemaFile, route, model, effort, ephemeral, timeoutMs, logFile: resolvedLogFile, stream, spawnFn, review,
    gitDir, writableRoots, tempRoot, env, policy: briefPolicy, resumeThreadId,
  }), { env });
  const events = parseJsonlEvents(run.stdout);
  let summary = summarizeEvents(events);
  let lastMessage = null;
  try { lastMessage = readFileSync(run.outputLastMessageFile, 'utf8'); } catch { lastMessage = null; }

  let gateRound = 0;
  const executeGate = () => runGate({ dir: targetDir, mode: gate, execFn, asyncExecFn: gateExecFn, env, existsFn,
    logFile: join(gitDir, 'codex-direct-task-gate.log'), round: ++gateRound });
  let gateResult = review ? runGate({ mode: 'none' }) : await executeGate();
  let selfReview;
  try {
    selfReview = !review && run.code === 0 && !run.timedOut && gateResult.pass ? await runBuildSelfReview({
      policy, dir: targetDir, env, ...(selfReviewFn ? { review: selfReviewFn } : {}),
      readDiff: () => boundedSelfReviewDiff(() => wholeSelfReviewDiff(captureDiff({ dir: targetDir, startSha, execFn }))),
      fix: async prompt => {
        if (!summary.threadId) throw new Error('self-review requires the original builder session');
        await preflight();
        const fixed = await withCodexUsage({ model, effort, taskKind: 'fix', caller, repo, pr, card, cwd: targetDir },
          () => runCodexDirectExec({ dir: targetDir, task: prompt, route, model, effort,
            timeoutMs, logFile: resolvedLogFile, stream, spawnFn, gitDir, writableRoots, tempRoot, env,
            policy: briefPolicy, resumeThreadId: summary.threadId }), { env });
        if (fixed.code !== 0 || fixed.timedOut) throw new Error('self-review builder failed');
        events.push(...parseJsonlEvents(fixed.stdout));
        summary = summarizeEvents(events);
        try { lastMessage = readFileSync(fixed.outputLastMessageFile, 'utf8'); } catch { lastMessage = null; }
      },
      gate: async () => { gateResult = await executeGate(); return gateResult.pass; },
    }) : { skipped: true, rounds: 0, notes: [] };
  } catch (error) {
    if (error.message !== 'self-review repair gate is red' || gateResult.pass) throw error;
    selfReview = { rounds: gateRound - 1, notes: [], repairGateRed: true };
  }
  const diff = captureDiff({ dir: targetDir, startSha, execFn });

  // #x8wbivt Fork 4: surface the quota signal for any run that actually persisted a rollout (an `--ephemeral`
  // run writes none — nothing to read). Default is read-ONLY (`readQuotaFn`/`readRolloutQuota`) to preserve
  // this script's resume feature; `clearRolloutAfterRun` opts into the ratified read-then-delete shape.
  let quota = null;
  let quotaRolloutFile = null;
  let quotaRolloutCleared = false;
  let transcriptCheck, transcriptPolicy;
  try {
    // Resolve mode independently of the optional skills-src inspector so a failed
    // import preserves both the completed report and settings-selected fail mode.
    transcriptPolicy = resolveTranscriptCheckPolicy({ env });
    const { checkRunTranscript } = await loadTranscriptCheck();
    transcriptCheck = checkRunTranscript({ codexHome: resolveCodexHome(env), threadId: summary.threadId,
      ephemeral, findRolloutFile, env, emit, resolvePolicy: () => transcriptPolicy });
  } catch (error) {
    transcriptCheck = transcriptCheckError({ error, policy: transcriptPolicy, env, emit });
  }
  if (!ephemeral && summary.threadId) {
    const codexHome = resolveCodexHome(env);
    const lookup = clearRolloutAfterRun
      ? collectQuotaFn({ codexHome, threadId: summary.threadId })
      : readQuotaFn({ codexHome, threadId: summary.threadId });
    quota = lookup.quota;
    quotaRolloutFile = lookup.rolloutFile;
    quotaRolloutCleared = Boolean(lookup.deleted);
    try {
      const observed = parseRolloutUsageBucket(quota?.raw
        ? JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: quota.raw } })
        : quotaRolloutFile ? readFileSync(quotaRolloutFile, 'utf8') : '');
      if (observed) emit(`codex-usage · bucket=${observed.limit_id} primary.used_percent=${observed.used_percent}`);
    } catch { /* rollout/diagnostic lookup is best-effort */ }

  }

  return {
    model, effort, route,
    ...taskMetadata(task, taskFile),
    dir: targetDir,
    scratch: scratch ? {
      created: true,
      source: repoRoot,
      depsInstall: scratch.depsInstall,
      // #3782: `origin` inside the scratch clone stays at the local `repoRoot` path by default (NOT
      // push-capable to anywhere that matters) — `realOrigin` is only ever REPORTED, never silently wired in,
      // unless the caller explicitly opted in via `wireOriginToRemote`/`--wire-origin-to-remote`.
      realOrigin: scratch.realOrigin,
      originWired: scratch.originWired,
    } : { created: false },
    startSha,
    argv: run.argv,
    logFile: resolvedLogFile,
    exitCode: run.code,
    timedOut: run.timedOut,
    events: summary,
    lastMessage,
    diff,
    gate: gateResult,
    selfReview,
    buildPolicy: policy,
    sandboxPreflights,
    transcriptCheck,
    // #x8wbivt Fork 4 — the ratified budget signal, mirroring `judge-spawn.mjs`/`judge-panel.mjs`'s
    // `costUsd`/timing reporting shape on the Claude side (no USD figure exists here; this is the real
    // consumption analogue Codex actually offers).
    quotaUsedPercent: quota?.usedPercent ?? null,
    quotaWindowMinutes: quota?.windowMinutes ?? null,
    quotaResetsAt: quota?.resetsAt ?? null,
    quotaPlanType: quota?.planType ?? null,
    quotaRolloutFile,
    quotaRolloutCleared,
  };
}

// ── detached jobs ────────────────────────────────────────────────────────────────────────────────
function taskMetadata(task, taskFile = null) {
  return {
    taskFile: taskFile === null ? null : resolve(taskFile),
    taskSha256: typeof task === 'string' ? createHash('sha256').update(task).digest('hex') : null,
    taskHead: typeof task === 'string' ? task.slice(0, 200) : null,
  };
}

export const MAX_JOB_WAIT_MS = 540000;
const MIN_JOB_WAIT_MS = 250;
function jobWaitBudget(maxMs = MAX_JOB_WAIT_MS) {
  const requested = Number(maxMs);
  if (!Number.isFinite(requested) || requested < MIN_JOB_WAIT_MS) {
    throw new RangeError(`codex-direct-task wait: --max-ms must be between ${MIN_JOB_WAIT_MS} and ${MAX_JOB_WAIT_MS}`);
  }
  return Math.min(requested, MAX_JOB_WAIT_MS);
}
const jobFs = { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync };
export function resolveJobsDir(env = process.env) {
  return resolve(env.CODEX_JOBS_DIR || join(homedir(), 'workspace', '.operations', 'coordination', 'codex-jobs'));
}
function jobRecordPath(jobsDir, id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) throw new Error('invalid job id');
  return join(jobsDir, `${id}.json`);
}
export function writeJobRecord(record, { jobsDir = resolveJobsDir(), fsDeps = jobFs } = {}) {
  const path = jobRecordPath(jobsDir, record.id);
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  fsDeps.writeFileSync(tmp, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  fsDeps.renameSync(tmp, path);
}
export function readJobRecord(id, { jobsDir = resolveJobsDir(), fsDeps = jobFs } = {}) {
  return validateJobRecord(JSON.parse(fsDeps.readFileSync(jobRecordPath(jobsDir, id), 'utf8')), id);
}
function validateJobRecord(record, id) {
  if (record.id !== id || !['running', 'done', 'failed'].includes(record.status)
    || typeof record.resultPath !== 'string' || !record.resultPath
    || !Number.isInteger(record.pid) || record.pid <= 0
    // Optional: records written before PID start times were captured carry none.
    || (record.pidStart != null && (typeof record.pidStart !== 'string' || !record.pidStart))
    // Optional for older records and briefs the detached worker could not read.
    || (record.taskFile != null && typeof record.taskFile !== 'string')
    || (record.taskSha256 != null && (typeof record.taskSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(record.taskSha256)))
    || (record.taskHead != null && (typeof record.taskHead !== 'string' || record.taskHead.length > 200))
    || (record.status === 'done' && record.exitCode !== 0)
    || (record.status === 'running' && record.exitCode !== null)
    || (record.status === 'failed' && record.exitCode !== null
      && (!Number.isInteger(record.exitCode) || record.exitCode < 0 || record.exitCode > 255))) {
    throw new Error('incomplete job record');
  }
  return record;
}
export async function startDetachedJob({
  args = process.argv.slice(2), spawnFn = nodeSpawn, fsDeps = jobFs, now = Date.now,
  random = randomUUID, jobsDir = resolveJobsDir(), nodePath = process.execPath,
  scriptPath = fileURLToPath(import.meta.url), env = process.env, readStart = readPidStart,
} = {}) {
  const flags = parseFlags(args);
  // Before any folder, file or child: a name in WE_CODEX_PASS_ENV that may not pass refuses the job here.
  codexStartEnv(env);
  if (typeof flags['output-schema-file'] === 'string') assertCodexOperand(flags['output-schema-file'], 'output-schema-file');
  if (typeof flags.dir === 'string' && flags.dir.startsWith('-')) assertCodexOperand(flags.dir, 'dir');
  const taskFile = flags['task-file'] ? resolve(flags['task-file']) : null;
  // The launcher never reads the brief (a large, stalled or FIFO file must not delay the job id); the worker fills sha/head.
  const task = taskFile ? undefined : flags.task;
  const metadata = taskMetadata(task, taskFile);
  const startedAt = new Date(now()).toISOString();
  const id = `${Date.parse(startedAt)}-${random()}`;
  const recordPath = jobRecordPath(jobsDir, id);
  fsDeps.mkdirSync(jobsDir, { recursive: true });
  const resultPath = join(jobsDir, `${id}.result.json`);
  const fds = [];
  try {
    fds.push(fsDeps.openSync(resultPath, 'w', 0o600));
    fds.push(fsDeps.openSync(join(jobsDir, `${id}.stderr.log`), 'w', 0o600));
    const child = spawnFn(nodePath, [scriptPath, ...args.filter(a => a !== '--detach' && !a.startsWith('--detach=')), '--json', '--no-stream', `--job=${id}`], {
      detached: true, stdio: ['ignore', ...fds], env: { ...env, CODEX_JOBS_DIR: jobsDir },
    });
    await new Promise((resolveSpawn, reject) => {
      child.once('spawn', resolveSpawn);
      child.once('error', reject);
    });
    // The start time pins the PID to this child, so `wait` can tell a reused PID from a live job.
    const record = { id, pid: child.pid, pidStart: pidStartOrNull(readStart, child.pid), status: 'running', startedAt, resultPath,
      exitCode: null, ...metadata };
    writeJobRecord(record, { jobsDir, fsDeps });
    child.unref();
    return { ...record, recordPath };
  } finally {
    for (const fd of fds) fsDeps.closeSync(fd);
  }
}
const jobSleep = (ms, options) => delay(ms, undefined, options);
/** How long the job child waits for the launcher to write its record before giving up. */
export const JOB_RECORD_INIT_DEADLINE_MS = 5000;
/** One start-time probe's deadline: it runs between spawn and the record write, well inside the child's wait. */
export const PID_START_TIMEOUT_MS = 1000;
/**
 * The shared `ps -o lstart=` probe (null when the pid does not exist; throws when ps does not answer), with a
 * short deadline and the zone pinned too, so a launcher and a later `wait` from another shell agree.
 */
export function readPidStart(pid, { execFn = execFileSync, timeoutMs = PID_START_TIMEOUT_MS } = {}) {
  return readProcStart(pid, {
    execFn: (bin, args, opts) => execFn(bin, args, { ...opts, timeout: timeoutMs, env: { ...opts.env, TZ: 'UTC' } }),
  });
}
/**
 * The process state (`ps -o stat=`, e.g. `S`, `R+`, `Z`) under the same bounded, locale- and zone-pinned ps
 * as readPidStart: null when the pid does not exist; throws when ps does not answer.
 */
export function readPidState(pid, { execFn = execFileSync, timeoutMs = PID_START_TIMEOUT_MS } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const out = execFn('ps', ['-o', 'stat=', '-p', String(pid)], {
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return String(out ?? '').trim() || null;
  } catch (error) {
    if (error && error.status === 1) return null; // ps: no such process
    throw error;
  }
}
const pidStartOrNull = (readStart, pid) => { try { return readStart(pid); } catch { return null; } };
/**
 * Whether the job's own process is alive: the PID exists, is not an unreaped zombie, AND, when recorded, still
 * has the same start time.
 */
export function jobIsAlive({ pid, pidStart }, { readStart = readPidStart, readState = readPidState } = {}) {
  try { process.kill(pid, 0); } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code !== 'EPERM') throw error;
  }
  // An exited job its parent never reaped still answers kill(pid, 0) with an unchanged start time. A state
  // probe that does not answer throws, so `wait` fails closed; a pid gone by now (null) is dead.
  const state = readState(pid);
  if (!state || state.startsWith('Z')) return false;
  // Legacy records (or a ps failure at spawn) carry no start time: the PID and state probes alone decide.
  if (typeof pidStart !== 'string' || !pidStart) return true;
  // A different (or no) start time means the PID now names another process. A probe that does not
  // answer throws, so `wait` fails closed (exit 2) instead of marking a possibly-live job failed.
  return readStart(pid) === pidStart;
}
export async function waitForJob({
  jobId, maxMs = MAX_JOB_WAIT_MS,
  readRecord,
  writeRecord,
  isAlive = jobIsAlive, sleep = jobSleep, now = Date.now, pollMs = 1000,
  jobsDir = resolveJobsDir(),
  updateRecord,
} = {}) {
  const budget = jobWaitBudget(maxMs);
  const deadline = now() + budget;
  readRecord ??= async id => validateJobRecord(
    JSON.parse(await jobAsyncFs.readFile(jobRecordPath(jobsDir, id), 'utf8')), id);
  const expired = Symbol('wait budget exhausted');
  // Every read, probe, mutation, cleanup and poll shares the requested deadline.
  // A budget timer can fire up to a millisecond before `now()` reaches the deadline. Once ANY timer has
  // declared the budget spent, every nested step must agree, or an inner step that still sees the clock
  // short of the deadline would carry on (e.g. rename after the caller was already told 75).
  let spent = false;
  const pastDeadline = () => spent || now() >= deadline;
  const withinBudget = async operation => {
    if (pastDeadline()) return expired;
    const pending = operation();
    if (!pending || typeof pending.then !== 'function') return pastDeadline() ? expired : pending;
    const remaining = deadline - now();
    if (remaining <= 0) {
      Promise.resolve(pending).catch(() => {});
      return expired;
    }
    let timer;
    try {
      const value = await Promise.race([pending, new Promise(resolveTimer => {
        timer = setTimeout(() => { spent = true; resolveTimer(expired); }, remaining);
      })]);
      return pastDeadline() ? expired : value;
    } catch (error) {
      if (pastDeadline()) return expired;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
  const budgeted = async operation => {
    if (pastDeadline()) throw expired;
    const value = await withinBudget(operation);
    if (value === expired) throw expired;
    return value;
  };
  // Cleanup may depend on IO that never settles. Observe it in the background;
  // callers may wait only for the remainder of the same job-wait budget.
  const cleanupAfter = (pending, cleanup) => Promise.resolve(pending).catch(() => {}).then(cleanup).catch(() => {});
  writeRecord ??= async record => {
    const path = jobRecordPath(jobsDir, record.id);
    const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    let pending;
    try {
      await budgeted(() => (pending = jobAsyncFs.writeFile(tmp, `${JSON.stringify(record)}\n`, { mode: 0o600 })));
      await budgeted(() => (pending = jobAsyncFs.rename(tmp, path)));
    } finally {
      // Remove the temporary file only after in-flight IO settles; cleanup must
      // not hold up the result beyond the deadline either.
      const cleanup = cleanupAfter(pending, () => jobAsyncFs.rm(tmp, { force: true }));
      if (await withinBudget(() => cleanup) === expired) throw expired;
    }
  };
  updateRecord ??= async (id, update) => {
    // A dead PID cannot write again, but its terminal record may have landed
    // since the liveness probe. Re-read before deciding to mark it failed.
    const current = await budgeted(() => readRecord(id));
    if (current.status !== 'running') return current;
    const updated = update(current);
    await budgeted(() => writeRecord(updated));
    return updated;
  };
  let record = { status: 'running', exitCode: null, resultPath: null };
  const result = () => ({ status: record.status, exitCode: record.exitCode, resultPath: record.resultPath });
  // An observation/bookkeeping failure says nothing about worker completion.
  // Never impersonate a terminal record or release the caller's ownership.
  const waitError = () => ({ status: 'wait-error', exitCode: null, resultPath: record.resultPath, code: 2 });
  const terminalResult = () => {
    const code = record.status === 'done' ? 0 : record.exitCode || 1;
    // Exit 75 is exclusively the wait-again signal; retain the task code in JSON.
    return { ...result(), code: code === 75 ? 1 : code };
  };
  for (;;) {
    let snapshot;
    try { snapshot = await withinBudget(() => readRecord(jobId)); }
    catch { return waitError(); }
    if (snapshot === expired) return { ...result(), code: 75 };
    record = snapshot;
    if (record.status !== 'running') return terminalResult();
    if (now() >= deadline) return { ...result(), code: 75 };
    let alive;
    try { alive = await withinBudget(() => isAlive(record)); }
    catch { return waitError(); }
    if (alive === expired) return { ...result(), code: 75 };
    if (!alive) {
      if (now() >= deadline) return { ...result(), code: 75 };
      // The child may have committed its terminal record since our initial read.
      try {
        snapshot = await withinBudget(() => updateRecord(jobId, current => ({ ...current, status: 'failed', exitCode: 1,
          finishedAt: new Date(now()).toISOString() })));
        if (snapshot === expired) return { ...result(), code: 75 };
        record = snapshot;
      } catch (e) {
        if (e === expired) return { ...result(), code: 75 };
        return waitError();
      }
    }
    if (record.status !== 'running') return terminalResult();
    const pollAt = Math.min(deadline, now() + Math.max(1, pollMs));
    // Timers can wake before the clock reaches their target. Finish this wait
    // before polling again, especially when the next poll is the deadline itself.
    for (;;) {
      const remaining = pollAt - now();
      if (remaining <= 0) break;
      if (await withinBudget(() => sleep(remaining)) === expired) return { ...result(), code: 75 };
    }
  }
}

/** CLI wait across bounded slices; intermediate progress goes only to stderr. */
export async function waitUntilDone({
  jobId, sliceMs = MAX_JOB_WAIT_MS, overallMs = 3000000,
  waitFn = waitForJob, now = Date.now, log = message => writeLineSync(2, message),
} = {}) {
  const maxMs = jobWaitBudget(sliceMs);
  const budget = Number(overallMs);
  if (typeof overallMs === 'boolean' || !Number.isFinite(budget) || budget <= 0) {
    throw new RangeError('codex-direct-task wait: --overall-ms must be a positive finite number');
  }
  // No outer timer: each slice is capped to the time left, so waitForJob's own deadline guard owns cancellation
  // (an outer race would leave the slice running). The budget is clamped to 2 h so it never nears timer limits.
  const total = Math.min(budget, 7200000);
  const started = now();
  let last = { status: 'running', exitCode: null, resultPath: null, code: 75 };
  for (let slice = 1; now() - started < total; slice++) {
    const remaining = total - (now() - started);
    if (remaining < 250) break;
    const result = await waitFn({ jobId, maxMs: Math.min(maxMs, remaining) });
    last = result;
    if (last.code !== 75) return last;
    log(`codex-direct-task wait: job ${jobId} still running (slice ${slice}, elapsed ${Math.floor((now() - started) / 1000)}s)`);
  }
  log('codex-direct-task wait: overall wait timed out; run the same command again');
  return last;
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────
function transcriptCheckFailed(check) {
  const mode = check?.mode ?? process.env.WE_CODEX_TRANSCRIPT_CHECK_MODE?.trim();
  return check?.verdict === 'fail' || Boolean(check && Object.hasOwn(check, 'error') && mode === 'fail');
}

/** Process exit status for a completed run; see the file header's "Exit status". */
export function cliExitCode(report, { json = false } = {}) {
  if (transcriptCheckFailed(report.transcriptCheck) || report.selfReview?.repairGateRed) return 1;
  if (json) return 0;
  return report.exitCode !== 0 || report.timedOut || !report.gate.pass ? 1 : 0;
}

/** Internal job records preserve a nonzero task code independently of the foreground contract. */
function jobExitCode(report) {
  if (report.exitCode !== 0) return report.exitCode || 1;
  if (transcriptCheckFailed(report.transcriptCheck) || report.selfReview?.repairGateRed) return 1;
  return report.timedOut || !report.gate.pass ? 1 : 0;
}

function parseFlags(argv) {
  const flags = {};
  for (const a of argv) {
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = true;
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  }
  return flags;
}

function isWaitInvocation(args) {
  return args.find(arg => !arg.startsWith('--')) === 'wait';
}

function repoRootFromCwd() {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: GIT_STEP_TIMEOUT_MS }).trim();
}

/** What the human report says about a `captureDiff` result. Pure. */
export function diffSummary({ hasChanges, diffStat, note }) {
  if (note) return `\n  (${note})${diffStat ? `\n${diffStat}` : ''}`;
  return hasChanges ? `\n${diffStat}` : '\n  (no changes)';
}

async function main() {
  const args = process.argv.slice(2);
  const flags = parseFlags(args);
  if (flags.help) {
    console.log(
      'usage: node scripts/codex-direct-task.mjs --task=<text>|--task-file=<path> [--dir=<checkout>] '
      + '[--repo-root=<path>] [--model=<m>] [--effort=low|medium|high|xhigh|max|ultra] [--tier=haiku|sonnet|opus] '
      + '[--task-kind=<kind>] [--size=<n>] [--care=low|normal|elevated|high] [--epic] [--decision] [--timeout-ms=<n>] [--gate=full|related|none|standards] [--ephemeral] [--clear-rollout-after-run] '
      + '[--no-stream] [--log=<path>] [--no-install] [--wire-origin-to-remote] [--review] [--output-schema-file=<path>] [--resume=<threadId>] [--no-self-review] [--json] [--detach]\n'
      + "  --resume=<threadId> (R302): continue a previous run's Codex thread (its report's events.threadId) so a follow-up\n"
      + '    fix keeps its context. Requires --dir; not with --output-schema-file or --ephemeral.\n'
      + '  --detach: launch a detached job; print its id and record path immediately.\n'
      + '  wait --job=<id> [--max-ms=540000]: poll a job (maximum 9 minutes); exit 75 if still running.\n'
      + '    Aliases: --id=<id> for --job=<id>, --wait=<ms> for --max-ms=<ms> (same validation).\n'
      + '    A terminal task exit 75 is preserved in JSON but wait exits 1.\n'
      + '    Waiter IO/probe errors: status=wait-error, exit 2; the worker may still be running.\n'
      + '    Retain lane/scope ownership, report the waiter error, and retry the same job after recovery.\n'
      + '    Values below 250 or non-numeric values are usage errors (exit 2), before any job IO.\n'
      + '    Omitted defaults to 540000 ms; values above 540000 are clamped to 540000 ms.\n'
      + '    All IO shares that single requested deadline; no floor or additional grace.\n'
      + '  wait --until-done --job=<id> [--slice-ms=540000] [--overall-ms=3000000]: wait across slices.\n'
      + '    Same slice validation as --max-ms; heartbeat on stderr after each running slice.\n'
      + '    Overall timeout exits 75; run the same command again.\n'
      + '  CODEX_JOBS_DIR overrides ~/workspace/.operations/coordination/codex-jobs.\n'
      + '  --review (#4194): a READ-ONLY review task — Codex runs under `-s read-only` and is told to answer in its '
      + 'final message (the report\'s `lastMessage`) instead of editing files.\n'
      + '  --task-kind defaults to worker (review with --review). Model AND effort follow codex.modelByTask; '
      + 'worker/fix/build/review use Sol/medium, trivial Luna/low, prepare Astra/medium, '
      + 'prepare-complex/takeover/design/review-mandatory Astra/high.\n'
      + '  --model and --effort override the route; --tier selects effort unless --effort is given.\n'
      + "  --wire-origin-to-remote (#3782): a fresh scratch clone's `origin` stays at the local repoRoot path "
      + 'by default (not push-capable) — the real remote is only printed. Pass this to opt back into rewriting '
      + "origin to the real remote so a human can push straight from the clone. No effect with --dir.",
    );
    return;
  }
  if (isWaitInvocation(args)) {
    let outcome;
    try {
      const jobId = flags.job ?? flags.id;
      outcome = flags['until-done']
        ? await waitUntilDone({ jobId, sliceMs: flags['slice-ms'], overallMs: flags['overall-ms'] })
        : await waitForJob({ jobId, maxMs: jobWaitBudget(flags['max-ms'] ?? flags.wait) });
    }
    catch (error) {
      writeLineSync(2, error.message);
      process.exit(2);
    }
    const { code, ...result } = outcome;
    // Pending filesystem requests must not keep a timed-out wait CLI alive.
    writeLineSync(1, JSON.stringify(result));
    process.exit(code);
  }
  // Before --detach: a bad resume must never create a job record or spawn a child.
  let resumeThreadId;
  try { resumeThreadId = parseResumeFlag(flags); }
  catch (e) {
    console.error(e.message);
    process.exitCode = 2;
    return;
  }
  if (flags.detach) {
    const job = await startDetachedJob({ args });
    console.log(JSON.stringify({ id: job.id, recordPath: job.recordPath }));
    process.exitCode = 0;
    return;
  }
  const taskFile = flags['task-file'] ? resolve(flags['task-file']) : null;
  const task = taskFile ? readFileSync(taskFile, 'utf8') : flags.task;
  if (!task || typeof task !== 'string' || !task.trim()) {
    console.error('codex-direct-task: pass --task=<text> or --task-file=<path>');
    process.exitCode = 2;
    return;
  }
  if (flags.job) {
    const record = readJobRecord(flags.job);
    writeJobRecord({ ...record, ...taskMetadata(task, taskFile) });
  }
  const dir = flags.dir ? resolve(flags.dir) : undefined;
  const repoRoot = flags['repo-root'] ? resolve(flags['repo-root']) : (dir ? undefined : repoRootFromCwd());
  const timeoutMs = flags['timeout-ms'] ? Number(flags['timeout-ms']) : DEFAULT_TIMEOUT_MS;

  let report;
  try {
    report = await codexDirectTask({
      task,
      taskFile,
      dir,
      repoRoot,
      outputSchemaFile: flags['output-schema-file'] ? resolve(flags['output-schema-file']) : undefined,
      model: flags.model,
      effort: flags.effort,
      tier: flags.tier,
      caller: flags.caller, repo: flags.repo, pr: flags.pr, card: flags.card, usageTaskKind: flags['usage-task-kind'],
      taskKind: flags['task-kind'], size: flags.size === undefined ? undefined : Number(flags.size),
      care: flags.care, epic: Boolean(flags.epic), decision: Boolean(flags.decision),
      ephemeral: Boolean(flags.ephemeral),
      timeoutMs,
      gate: flags.gate,
      logFile: flags.log ? resolve(flags.log) : undefined,
      stream: !flags['no-stream'],
      installDeps: !flags['no-install'],
      installStdio: flags.json ? ['ignore', 2, 2] : 'inherit',
      installExecFn: flags.job ? detachedGateExecFn : undefined,
      cloneExecFn: flags.job ? detachedGateExecFn : undefined,
      cloneTimeoutMs: DEFAULT_CLONE_TIMEOUT_MS,
      installTimeoutMs: DEFAULT_INSTALL_TIMEOUT_MS,
      gateExecFn: detachedGateExecFn,
      wireOriginToRemote: Boolean(flags['wire-origin-to-remote']),
      clearRolloutAfterRun: Boolean(flags['clear-rollout-after-run']),
      review: Boolean(flags.review),
      resumeThreadId,
      ...(flags['no-self-review'] ? { selfReview: false } : {}),
    });
  } catch (e) {
    console.error(`codex-direct-task: ${e.message}`);
    process.exitCode = 1;
    return;
  }

  process.exitCode = cliExitCode(report, { json: Boolean(flags.json) });
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('\n──────────────────────────────────────────────────────────');
    const removed = Boolean(report.scratch.cleanup?.removed);
    console.log(removed
      ? `codex-direct-task: scratch clone (deleted) → ${report.scratch.cleanup.path}`
      : `codex-direct-task: ${report.scratch.created ? 'scratch clone' : 'target dir'} → ${report.dir}`);
    if (!removed && report.scratch.created && report.scratch.realOrigin) {
      console.log(report.scratch.originWired
        ? `  origin wired to the real remote (--wire-origin-to-remote): ${report.scratch.realOrigin}`
        : `  origin left at the local clone source (#3782, not push-capable). Real remote: ${report.scratch.realOrigin}\n`
          + `    to push from here yourself: git -C ${report.dir} remote set-url origin ${report.scratch.realOrigin}`);
    }
    if (report.scratch.cleanup) {
      console.log(report.scratch.cleanup.removed
        ? '  scratch clone was clean: deleted'
        : `  scratch clone KEPT (${report.scratch.cleanup.reason}): ${report.scratch.cleanup.path}`);
    }
    console.log(`  thread: ${report.events.threadId ?? '<none>'}  turns: ${report.events.turns}  terminal: ${report.events.terminal ?? '<none — timed out or killed>'}  timedOut: ${report.timedOut}  exit: ${report.exitCode}`);
    console.log(`  tool calls: ${report.events.commands.length}  files touched: ${report.events.filesChanged.length}`);
    for (const f of report.events.filesChanged) console.log(`    - ${f.kind} ${f.path}`);
    console.log(report.logFileRemoved ? `  log: ${report.logFile} (deleted with the clean scratch clone)` : `  log: ${report.logFile}`);
    if (report.quotaUsedPercent !== null) {
      console.log(`  quota: ${report.quotaUsedPercent}% used of a ${report.quotaWindowMinutes}min window (plan: ${report.quotaPlanType})${report.quotaRolloutCleared ? ' — rollout file cleared after read' : ''}`);
    }
    if (report.diff.commits.length) {
      console.log(`  ⚠ codex made ${report.diff.commits.length} commit(s) despite being told not to — review before using this diff:`);
      for (const c of report.diff.commits) console.log(`    ${c}`);
    }
    console.log(diffSummary(report.diff));
    if (report.selfReview.repairGateRed) console.log('  self-review repair gate is red');
    if (report.gate.ran || report.gate.unavailable) {
      console.log(`\n  gate (${report.gate.mode}): ${report.gate.unavailable ?? (report.gate.pass ? 'PASS' : 'FAIL')}`);
      for (const s of report.gate.steps) {
        console.log(`    ${s.pass ? '✓' : '✗'} ${s.cmd}${report.gate.unavailable === 'gate-unavailable' ? ` — ${s.output}` : ''}`);
        if (!s.pass && report.gate.unavailable !== 'gate-unavailable') {
          console.log(s.output.trimEnd().split('\n').slice(-40).map(line => `    ${line}`).join('\n'));
        }
      }
      if (report.gate.logFile) console.log(`    gate log: ${report.gate.logFile}`);
      if (report.gate.logError) console.log(`    gate log not written: ${report.gate.logError}`);
    }
    if (report.selfReview.notes.length) console.log(renderSelfReviewNotes(report.selfReview));
    console.log(removed
      ? '\n  NOTHING WAS COMMITTED OR PUSHED. The scratch clone had no changes, so it was deleted.'
      : '\n  NOTHING WAS COMMITTED OR PUSHED. Review the diff above (or `cd` into the dir and run `git diff`), then commit/land it yourself if you want it.');
    console.log('──────────────────────────────────────────────────────────\n');
  }
  if (flags.job) return jobExitCode(report);
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const flags = parseFlags(process.argv.slice(2));
  const internalJob = flags.job && !isWaitInvocation(process.argv.slice(2)) && !flags.detach && !flags.help;
  let finished = false;
  const finish = code => {
    if (!internalJob || finished) return;
    const record = readJobRecord(flags.job);
    if (record.status === 'running' && record.pid === process.pid) {
      writeJobRecord({ ...record, status: code === 0 ? 'done' : 'failed', exitCode: code,
        finishedAt: new Date().toISOString() });
    }
    finished = true;
  };
  // Synchronous exit bookkeeping also covers uncaught exceptions and explicit process.exit().
  process.on('exit', code => {
    try { finish(code); } catch (e) { console.error(`codex-direct-task: job update failed: ${e.message}`); process.exitCode = 1; }
  });
  if (internalJob) {
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => process.exit(signal === 'SIGINT' ? 130 : 143));
    }
  }
  (async () => {
    if (internalJob) {
      // The launcher persists the PID after spawn. Do not let a fast child finish before that write.
      const deadline = Date.now() + JOB_RECORD_INIT_DEADLINE_MS;
      for (;;) {
        try { if (readJobRecord(flags.job).pid === process.pid) break; } catch { /* launcher is writing */ }
        if (Date.now() >= deadline) throw new Error('job record was not initialized by launcher');
        await jobSleep(10);
      }
      // Integration-test hook: keep only the --job child alive after its launcher exits.
      const testDelayMs = Number(process.env.CODEX_DIRECT_TASK_TEST_CHILD_DELAY_MS);
      if (Number.isFinite(testDelayMs) && testDelayMs > 0) await jobSleep(testDelayMs);
    }
    const jobExitCode = await main();
    finish(jobExitCode ?? process.exitCode ?? 0);
  })().catch(e => { console.error(e); process.exitCode = 1; });
}
