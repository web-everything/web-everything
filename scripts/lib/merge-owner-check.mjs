/**
 * @file scripts/lib/merge-owner-check.mjs
 * @description "Ask this command before every merge." A host may name a command (the merge owner command) that
 *   answers, in one line, the name of the service that may merge now. Right before every call that merges a pull
 *   request or puts it into GitHub's merge queue, the command is run and its answer compared with this service's
 *   own name. Only the exact own name lets the call go.
 *
 *   NOT SET (the default): no command is run and everything behaves as before.
 *
 *   SETTING (host-specific, so never in this repository's `scripts/settings/`): environment variables, or a JSON
 *   file on the host named by `WE_MERGE_OWNER_SETTINGS_FILE`. A variable wins over the same key in the file.
 *     - command  `WE_MERGE_OWNER_COMMAND`  file key `command`: list of strings (program, then arguments; no shell)
 *     - ownName  `WE_MERGE_OWNER_NAME`     file key `ownName`: default `drain`
 *     - mode     `WE_MERGE_OWNER_MODE`     file key `mode`: `hold` (default) or `report` (prints, then merges)
 *     - required `WE_MERGE_OWNER_REQUIRED` file key `required`: a start without the setting is reported loudly
 *     - repos    `WE_MERGE_OWNER_REPOS`    file key `repos`: list of owner/name the command speaks for (case ignored);
 *                a call for another repository is not asked. Not set = all. A call with no known repository is asked.
 *   THE OPERATOR'S OWN commands (`operator: true`) are not bound: another answer is printed and the call goes on.
 *   THE COMMAND gets PATH, HOME and TMPDIR from the environment and nothing else.
 *   A setting that is there but cannot be used holds, unless the mode can be told to be `report`. That includes a
 *   named file with no command, a `required` that is not true or false, and a blank command or file variable.
 *
 *   PRINTED LINES carry fixed text only: never the command, its arguments, its output or the file's content.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const MERGE_OWNER_DEFAULT_NAME = 'drain';
export const MERGE_OWNER_MODES = Object.freeze(['report', 'hold']);
export const MERGE_OWNER_TIMEOUT_MS = 5_000;
export const MERGE_OWNER_MAX_OUTPUT = 1024;
export const MERGE_OWNER_ENV_KEYS = Object.freeze(['PATH', 'HOME', 'TMPDIR']);
const OPERATOR_LINE = 'another service may merge now; this is the operator\'s own command, so it goes on';

const said = new Set();
let missingReported = false;

/** A new pass: each plain line may be said once again. */
export function startMergeOwnerPass() { said.clear(); }

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCommand = v => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && !x.includes('\0')) && v[0] !== '';
const isSlug = v => typeof v === 'string' && /^[\w.-]+\/[\w.-]+$/.test(v);
const envText = (env, key) => (typeof env?.[key] === 'string' && env[key].trim() !== '' ? env[key] : undefined);

/** Resolve the setting. Never throws. `broken` is a fixed sentence part, or null. */
export function resolveMergeOwnerSettings({ env = process.env, readFile = readFileSync } = {}) {
  let file = {};
  let broken = null;
  // These two variables are broken, not unset, when they are there but blank.
  const path = env?.WE_MERGE_OWNER_SETTINGS_FILE;
  if (path !== undefined) {
    try {
      const data = JSON.parse(readFile(path, 'utf8'));
      if (isObj(data)) file = data;
      else broken = 'the setting file cannot be read';
    } catch { broken = 'the setting file cannot be read'; }
  }
  const flag = envText(env, 'WE_MERGE_OWNER_REQUIRED')?.trim();
  const required = ['1', 'true'].includes(flag) || (!['0', 'false'].includes(flag) && file.required === true);
  if (!broken && file.required !== undefined && typeof file.required !== 'boolean') broken = 'the required key in the setting is not true or false';

  let command = file.command;
  const rawCommand = env?.WE_MERGE_OWNER_COMMAND;
  if (rawCommand !== undefined) {
    try { command = JSON.parse(rawCommand); } catch { command = null; }
  }
  const name = envText(env, 'WE_MERGE_OWNER_NAME') ?? file.ownName;
  const mode = envText(env, 'WE_MERGE_OWNER_MODE')?.trim() ?? file.mode;

  let repos = file.repos;
  const rawRepos = envText(env, 'WE_MERGE_OWNER_REPOS');
  if (rawRepos !== undefined) {
    try { repos = JSON.parse(rawRepos); } catch { repos = null; }
  }
  const usableRepos = Array.isArray(repos) && repos.length > 0 && repos.every(isSlug) ? repos.map(r => r.toLowerCase()) : null;

  // A named settings file counts as set whatever it holds.
  const configured = path !== undefined || command !== undefined || name !== undefined || mode !== undefined || repos !== undefined;
  if (!configured) return { configured: false, required };

  if (!broken && !isCommand(command)) broken = 'the setting has no usable command';
  if (!broken && name !== undefined && (typeof name !== 'string' || !name || /[\r\n]/.test(name))) broken = 'the own name in the setting is not usable';
  if (!broken && mode !== undefined && !MERGE_OWNER_MODES.includes(mode)) broken = 'the mode in the setting is not report or hold';
  if (!broken && repos !== undefined && !usableRepos) broken = 'the repository list in the setting is not a list of owner/name';
  return {
    configured: true,
    required,
    repos: usableRepos,
    command: broken ? null : command,
    ownName: typeof name === 'string' ? name : MERGE_OWNER_DEFAULT_NAME,
    mode: mode === 'report' ? 'report' : 'hold',
    broken,
  };
}

/** Run the command. `null` = the answer is exactly this service's own name; otherwise a fixed sentence part. */
function whyNotOurs({ command, ownName }, { env, run, timeoutMs }) {
  let out;
  try {
    out = run(command[0], command.slice(1), {
      encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL',
      maxBuffer: MERGE_OWNER_MAX_OUTPUT, stdio: ['ignore', 'pipe', 'ignore'],
      env: Object.fromEntries(MERGE_OWNER_ENV_KEYS.filter(key => env[key] !== undefined).map(key => [key, env[key]])),
    });
  } catch (e) {
    if (e?.code === 'ENOENT') return 'the merge owner command was not found';
    if (e?.code === 'ETIMEDOUT') return 'the merge owner command did not answer in time';
    if (e?.code === 'ENOBUFS') return 'the merge owner command answered too much';
    if (Number.isInteger(e?.status)) return `the merge owner command exited with ${e.status}`;
    return 'the merge owner command could not be run';
  }
  const answer = String(out ?? '').replace(/\r?\n$/, '');
  if (answer === '') return 'the merge owner command gave no answer';
  if (/[\r\n]/.test(answer)) return 'the merge owner command gave more than one line';
  return answer === ownName ? null : 'the merge owner command answered with another name';
}

function sayOnce(log, line) {
  if (said.has(line)) return;
  said.add(line);
  try { log.write(`${line}\n`); } catch { /* A broken log never changes the answer. */ }
}

/** Once per process: the host says it needs the setting, and it is not there. Not a hold. */
export function reportMissingMergeOwner({ env = process.env, log = process.stderr, readFile = readFileSync } = {}) {
  const setting = resolveMergeOwnerSettings({ env, readFile });
  if (setting.configured || !setting.required || missingReported) return false;
  missingReported = true;
  try { log.write('‼ MERGE OWNER CHECK IS NOT SET, and this host requires it: merging without asking. Set the merge owner command.\n'); }
  catch { /* A broken log never changes the answer. */ }
  return true;
}

/**
 * May this service merge right now? Ask directly before every merge or enqueue call. Never throws.
 * `repo` is the call's owner/name; `operator` marks a command the operator runs by hand.
 * @returns {{allowed:boolean, asked:boolean, reason?:string, line?:string}}
 */
export function askMergeOwner({ repo, operator = false, env = process.env, log = process.stderr, readFile = readFileSync, run = execFileSync, timeoutMs = MERGE_OWNER_TIMEOUT_MS } = {}) {
  let mode = 'hold';
  let why;
  try {
    const setting = resolveMergeOwnerSettings({ env, readFile });
    if (!setting.configured) {
      reportMissingMergeOwner({ env, log, readFile });
      return { allowed: true, asked: false };
    }
    if (setting.repos && isSlug(repo) && !setting.repos.includes(repo.toLowerCase())) return { allowed: true, asked: false };
    mode = setting.mode;
    why = setting.broken ?? whyNotOurs(setting, { env, run, timeoutMs });
  } catch { why = 'the merge owner check failed'; }
  if (why === null) return { allowed: true, asked: true };
  if (operator) {
    sayOnce(log, OPERATOR_LINE);
    return { allowed: true, asked: true, reason: why, line: OPERATOR_LINE };
  }
  const line = mode === 'report'
    ? `merge owner check (report only): would have held this merge because ${why}; merging anyway`
    : `merge held: the service that may merge now is not confirmed to be this one, because ${why}; the next pass asks again`;
  sayOnce(log, line);
  return { allowed: mode === 'report', asked: true, reason: why, line };
}

/** The error a merge call throws when it may not be sent. `mergeOwnerHeld` marks it as "not our turn", not a failure. */
export function mergeOwnerHeldError(answer) {
  return Object.assign(new Error(answer.line), { mergeOwnerHeld: true, reason: answer.reason });
}
