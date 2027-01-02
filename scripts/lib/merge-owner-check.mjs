/**
 * @file scripts/lib/merge-owner-check.mjs
 * @description "Ask this command before every merge." A host may name a command (the merge owner command) that
 *   answers, in one line, the name of the service that may merge now. Right before every call that merges a pull
 *   request or puts it into GitHub's merge queue, the command is run and its answer compared with this service's
 *   own name. Only the exact own name lets the call go.
 *
 *   NOT SET (the default): no command is run and everything behaves as before.
 *
 *   SETTING (host-specific, so never in this repository): a JSON file on the host, and environment variables. The
 *   file is `MERGE_OWNER_HOST_FILE` under the account's home folder, which every process finds without a variable;
 *   `WE_MERGE_OWNER_SETTINGS_FILE` names another one instead. A variable wins over the same key in the file.
 *     - command  `WE_MERGE_OWNER_COMMAND`  file key `command`: list of strings (program with its full path, then
 *                arguments; no shell)
 *     - ownName  `WE_MERGE_OWNER_NAME`     file key `ownName`: default `drain`; never `nobody`
 *     - mode     `WE_MERGE_OWNER_MODE`     file key `mode`: `hold` (default) or `report` (prints, then merges)
 *     - required `WE_MERGE_OWNER_REQUIRED` file key `required`: a start without the setting is reported loudly
 *     - repos    `WE_MERGE_OWNER_REPOS`    file key `repos`: list of owner/name the command speaks for (case ignored);
 *                a call for another repository is not asked. Not set = all. A call with no known repository is asked.
 *   THE OPERATOR'S OWN commands (`operator: true`) are not bound: another answer is printed and the call goes on.
 *   THE COMMAND gets PATH, HOME and TMPDIR from the environment and nothing else.
 *   A setting that is there but cannot be used holds, unless the mode can be told to be `report`. That includes a
 *   named file with no command, a `required` that is not true or false, a variable that is there but blank, and a link
 *   at the fixed place or in its folders below the account home whose target is missing.
 *
 *   PRINTED LINES carry fixed text, and in `report` mode the repository and request number: never the command, its
 *   arguments, its output or the file's content.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalizeSlug, CONSTELLATION_REPOS, PENDING_REPOS } from './constellation-repos.mjs';

export const MERGE_OWNER_DEFAULT_NAME = 'drain';
export const MERGE_OWNER_MODES = Object.freeze(['report', 'hold']);
export const MERGE_OWNER_TIMEOUT_MS = 5_000;
export const MERGE_OWNER_MAX_OUTPUT = 1024;
export const MERGE_OWNER_ENV_KEYS = Object.freeze(['PATH', 'HOME', 'TMPDIR']);
export const MERGE_OWNER_HOST_FILE = '.claude/conveyor/merge-owner.json';
const NOBODY = 'nobody';
const FLAGS = new Map([['1', true], ['true', true], ['0', false], ['false', false]]);
const KNOWN_REPOS = new Set(Object.values({ ...CONSTELLATION_REPOS, ...PENDING_REPOS }).map(r => r.slug.toLowerCase()));
const OPERATOR_LINE = 'another service may merge now; this is the operator\'s own command, so it goes on';

const said = new Set();
let missingReported = false;

/** A new pass: each plain line may be said once again. */
export function startMergeOwnerPass() { said.clear(); }

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCommand = v => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && !x.includes('\0')) && isAbsolute(v[0]);
const isSlug = v => typeof v === 'string' && /^[\w.-]+\/[\w.-]+$/.test(v);
const slugKey = v => canonicalizeSlug(v).toLowerCase();

/** The account's home folder, not `$HOME`: a caller's environment cannot move the host file away. */
const hostFilePath = () => join(os.userInfo().homedir, MERGE_OWNER_HOST_FILE);

/** A link there, whether or not its target is: the read says only that nothing was found. */
const isLink = path => { try { return lstatSync(path).isSymbolicLink(); } catch { return false; } };

/** Only the fixed path's folders below the account home: a live folder link with no setting is still unset. */
const hasBrokenFolderLink = path => {
  let folder = dirname(path);
  for (const _part of MERGE_OWNER_HOST_FILE.split('/').slice(1)) {
    if (isLink(folder)) {
      try { statSync(folder); } catch { return true; }
    }
    folder = dirname(folder);
  }
  return false;
};

/** Resolve the setting. Never throws. `broken` is a fixed sentence part, or null. */
export function resolveMergeOwnerSettings({ env = process.env, readFile = readFileSync } = {}) {
  let file = {};
  let broken = null;
  let fileThere = false;
  // A variable that is there but blank is broken, not unset.
  const named = env?.WE_MERGE_OWNER_SETTINGS_FILE;
  let path;
  try {
    path = named ?? hostFilePath();
    const data = JSON.parse(readFile(path, 'utf8'));
    fileThere = true;
    if (isObj(data)) file = data;
    else broken = 'the setting file cannot be read';
  } catch (e) {
    // No file at the fixed place is the normal "not set"; anything else there is a setting that cannot be read.
    if (path === undefined || named !== undefined || e?.code !== 'ENOENT' || isLink(path) || hasBrokenFolderLink(path)) { fileThere = true; broken = 'the setting file cannot be read'; }
  }

  // The `required` that counts is the one that is checked: the variable when it is there, else the file key.
  const flag = env?.WE_MERGE_OWNER_REQUIRED;
  const fromEnv = flag === undefined ? undefined : FLAGS.get(String(flag).trim());
  const unusable = flag === undefined
    ? file.required !== undefined && typeof file.required !== 'boolean'
    : fromEnv === undefined;
  if (!broken && unusable) broken = 'the required value in the setting is not true or false';
  const required = fromEnv ?? file.required === true;

  let command = file.command;
  const rawCommand = env?.WE_MERGE_OWNER_COMMAND;
  if (rawCommand !== undefined) {
    try { command = JSON.parse(rawCommand); } catch { command = null; }
  }
  const name = env?.WE_MERGE_OWNER_NAME ?? file.ownName;
  const mode = env?.WE_MERGE_OWNER_MODE?.trim() ?? file.mode;

  let repos = file.repos;
  const rawRepos = env?.WE_MERGE_OWNER_REPOS;
  if (rawRepos !== undefined) {
    try { repos = JSON.parse(rawRepos); } catch { repos = null; }
  }
  const usableRepos = Array.isArray(repos) && repos.length > 0 && repos.every(isSlug) ? repos.map(slugKey) : null;

  const configured = broken !== null || fileThere || command !== undefined || name !== undefined || mode !== undefined || repos !== undefined;
  if (!configured) return { configured: false, required };

  if (!broken && !isCommand(command)) broken = 'the setting has no usable command';
  if (!broken && name !== undefined && (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name) || name.trim().toLowerCase() === NOBODY)) broken = 'the own name in the setting is not usable';
  if (!broken && mode !== undefined && !MERGE_OWNER_MODES.includes(mode)) broken = 'the mode in the setting is not report or hold';
  if (!broken && repos !== undefined && !usableRepos) broken = 'the repository list in the setting is not a list of owner/name';
  // A misspelt name would leave the repository meant unasked, so it holds like any other unusable value.
  if (!broken && usableRepos && !usableRepos.every(r => KNOWN_REPOS.has(r))) broken = 'the repository list in the setting names a repository this service does not know';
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
  if (answer === ownName) return null;
  return answer === NOBODY ? 'the merge owner command answered nobody' : 'the merge owner command answered with another name';
}

function write(log, line) {
  try { log.write(`${line}\n`); } catch { /* A broken log never changes the answer. */ }
}

function sayOnce(log, line) {
  if (said.has(line)) return;
  said.add(line);
  write(log, line);
}

/** Once per process: the host says it needs the setting, and it is not there. Not a hold. */
export function reportMissingMergeOwner({ env = process.env, log = process.stderr, readFile = readFileSync } = {}) {
  const setting = resolveMergeOwnerSettings({ env, readFile });
  if (setting.configured || !setting.required || missingReported) return false;
  missingReported = true;
  write(log, '‼ MERGE OWNER CHECK IS NOT SET, and this host requires it: merging without asking. Set the merge owner command.');
  return true;
}

/**
 * May this service merge right now? Ask directly before every merge or enqueue call. Never throws.
 * `repo` is the call's owner/name and `num` its request number; `operator` marks a command the operator runs by hand.
 * @returns {{allowed:boolean, asked:boolean, reason?:string, line?:string}}
 */
export function askMergeOwner({ repo, num, operator = false, env = process.env, log = process.stderr, readFile = readFileSync, run = execFileSync, timeoutMs = MERGE_OWNER_TIMEOUT_MS } = {}) {
  let mode = 'hold';
  let why;
  try {
    const setting = resolveMergeOwnerSettings({ env, readFile });
    if (!setting.configured) {
      reportMissingMergeOwner({ env, log, readFile });
      return { allowed: true, asked: false };
    }
    // Only a setting that can be used leaves a repository out: a broken one holds, listed or not.
    if (!setting.broken && setting.repos && isSlug(repo) && !setting.repos.includes(slugKey(repo))) return { allowed: true, asked: false };
    mode = setting.mode;
    why = setting.broken ?? whyNotOurs(setting, { env, run, timeoutMs });
  } catch { why = 'the merge owner check failed'; }
  if (why === null) return { allowed: true, asked: true };
  if (operator) {
    sayOnce(log, OPERATOR_LINE);
    return { allowed: true, asked: true, reason: why, line: OPERATOR_LINE };
  }
  const request = `${isSlug(repo) ? canonicalizeSlug(repo) : ''}${/^\d+$/.test(String(num)) ? `#${num}` : ''}`;
  const line = mode === 'report'
    ? `merge owner check (report only): would have held this merge${request && ` (${request})`} because ${why}; merging anyway`
    : `merge held: the service that may merge now is not confirmed to be this one, because ${why}; the next pass asks again`;
  sayOnce(log, line);
  return { allowed: mode === 'report', asked: true, reason: why, line };
}

/** A direct merge asked about must have gone out and ended this long after it was started. */
export const MERGE_OWNER_CALL_LIMIT_MS = 30_000;

const STOP_SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP'];

/**
 * `execFileSync` for a call with a time limit, run so that the limit ends the whole process group: `gh` may be a
 * wrapper, and ending only the wrapper would leave the process below it waiting to send the merge. The group ends
 * with this process too, also when it or its runner is killed outright. A signal listener cannot run while this process waits here, so it is set aside for the
 * call: the signal then ends this process at once, and the runner sees that and ends the group.
 */
export function execMergeCall(file, args, opts = {}) {
  if (!opts.timeout) return execFileSync(file, args, opts);
  const runner = join(dirname(fileURLToPath(import.meta.url)), 'run-in-group.mjs');
  const aside = STOP_SIGNALS.map(signal => [signal, process.rawListeners(signal)]).filter(([, list]) => list.length);
  for (const [signal] of aside) process.removeAllListeners(signal);
  try {
    // The runner keeps the limit itself; the outer one is only for a runner that hangs, and TERM lets it end the group.
    return execFileSync(process.execPath, [runner, String(opts.timeout), String(process.pid), file, ...args],
      { ...opts, timeout: opts.timeout + 5_000, killSignal: 'SIGTERM' });
  } finally {
    for (const [signal, list] of aside) for (const listener of list) process.on(signal, listener);
  }
}

/**
 * THE one way to send a merge call after `askMergeOwner`. A call the command was asked about, and is bound by, gets a
 * time limit that ends everything it started; its error says `endedAtLimit` when the limit ended it, or when whatever
 * kept the limit ended before an answer came: the call may have arrived, so read the request's state before anything
 * else. Any other call goes out exactly as given.
 */
export function sendMergeCall({ owner, operator = false, exec = execFileSync, file, args, options, limitMs }) {
  if (!owner.asked || operator) return exec(file, args, options);
  const limited = { ...options, timeout: limitMs ?? options.timeout ?? MERGE_OWNER_CALL_LIMIT_MS, killSignal: 'SIGKILL' };
  try {
    return (exec === execFileSync ? execMergeCall : exec)(file, args, limited);
  } catch (e) {
    // 124 is the group runner's and the `gh` shim's "ended before its answer was in". A `signal` means the runner was
    // ended from outside before it could say how the call went.
    if (e?.code === 'ETIMEDOUT' || e?.status === 124 || e?.signal) e.endedAtLimit = true;
    throw e;
  }
}

/** The error a merge call throws when it may not be sent. `mergeOwnerHeld` marks it as "not our turn", not a failure. */
export function mergeOwnerHeldError(answer) {
  return Object.assign(new Error(answer.line), { mergeOwnerHeld: true, reason: answer.reason });
}
