import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { basename } from 'node:path';

/** Strip URL credentials from text bound for logs, the lane journal or `--json`: a failed git transport call's
 *  message carries its argv (origin URL included), and a lane config key can embed a URL
 *  (`url.https://oauth2:<token>@host/.insteadof`). An ssh:// URL keeps its user name, which is not a secret and which
 *  the operator's push needs; every other scheme drops its whole userinfo, since a token often stands alone there
 *  (`https://<token>@host`). Greedy up to the host, so a raw `@` inside a password is stripped too. No word boundary
 *  before the scheme, so `x_https://…` is caught. scp-style `user@host:path` holds no secret and is left as is. */
export function redactUrlCredentials(text) {
  return String(text).replace(/([a-z][a-z0-9+.-]*):\/\/([^\s/?#]*)@/gi, (_, scheme, userinfo) => {
    // An ssh user ends at the first ':' (the password) and never contains '@'; anything else drops whole.
    const user = /^[^:@]*/.exec(userinfo)[0];
    const keep = /^(?:ssh|git\+ssh|ssh\+git)$/i.test(scheme) && user && (userinfo === user || userinfo[user.length] === ':');
    return keep ? `${scheme}://${user}@` : `${scheme}://`;
  });
}

const accountHome = () => { try { return userInfo().homedir || ''; } catch { return ''; } };

/**
 * Git hardening for a process that runs git inside an AGENT-WRITABLE lane clone (we:backlog/5137 review).
 *
 * A lane's `.git/config` is untrusted input to any daemon-side process: `core.fsmonitor`, `core.hooksPath`,
 * `core.attributesFile`, `core.sshCommand`, `diff.external`, `diff.*.textconv` and `filter.*` all name a command git
 * will execute with the host user's credentials, outside the agent's guard-bash sandbox. A process the daemon spawns
 * (e.g. `verify-lane.mjs request --repo=<lane>`) cannot be handed `-c` flags for the git calls it makes itself, so this
 * module pins the same keys through git's own environment overrides (`GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` /
 * `GIT_CONFIG_VALUE_n`, command-scope: they beat the repo's config), and gives the child's git helper the argument
 * rewrites config cannot express (`--no-ext-diff`, `--no-textconv`, `--no-filters`). A `filter.*` driver cannot be neutralized
 * either way, so {@link laneFilterDrivers} lets the caller refuse such a lane up front. Pure.
 */

/** The lane-config keys that execute code, each pinned to an inert value. `core.hooksPath=/dev/null`, not a lane path:
 *  a hook runs lane-relative scripts, so ANY hooks path inside the lane would still execute lane code. */
export const LANE_GIT_CONFIG_PINS = Object.freeze([
  ['core.fsmonitor', 'false'],
  ['core.hooksPath', '/dev/null'],
  ['core.attributesFile', '/dev/null'],
  ['core.sshCommand', 'ssh'],
  // PR #6319 send-back: no credential helper or askpass program from any config scope runs during an unattended
  // transport in a lane. An empty `credential.helper` resets the helper list; an empty `core.askPass` counts as unset.
  // The matching env (`GIT_ASKPASS`, `SSH_ASKPASS`) is dropped in laneGitHardeningEnv, which also disables terminal
  // prompts. Only a git call that runs in the operator's VALIDATED primary checkout (never a lane) may leave these two
  // out — `laneGitHardeningEnv(env, { credentialPins: false })` — so its own helper (osxkeychain, `gh auth
  // git-credential`) authenticates (PR #6319 operator ruling, R674 route a). That helper comes from the account's
  // global / system config only: the caller refuses local / worktree credential keys in the primary (salvage-push).
  ['credential.helper', ''],
  ['core.askPass', ''],
  ['commit.gpgsign', 'false'],
  ['push.gpgSign', 'false'],
  // PR #5775 self-review: `log.showSignature` makes every `git log` run `gpg.program` (lane-chosen) on a commit the
  // agent gave a gpgsig header, and puts signature lines in output callers parse. A `--reference` lane has alternates,
  // so a lane-set `core.alternateRefsCommand` runs on every fetch; `true` prints no refs (objects still resolve).
  ['log.showSignature', 'false'],
  ['gpg.program', 'gpg'],
  ['gpg.ssh.program', 'ssh-keygen'],
  ['gpg.x509.program', 'gpgsm'],
  ['core.alternateRefsCommand', 'true'],
  // PR #6319 self-review: lane config can make `status` trust stat data the lane controls (`checkStat=minimal`,
  // `trustctime=false`, `ignoreStat`), so a same-size edit with a restored mtime reads clean — and the refreshing
  // status of any daemon-side caller then writes that stat into the index, hiding the edit for every later check.
  ['core.checkStat', 'default'],
  ['core.trustctime', 'true'],
  ['core.ignoreStat', 'false'],
]);

// Remote proofs use a restricted transport policy. Ordinary hardened callers also fetch/clone
// from local and HTTP origins, so changing their transport policy here would break those callers.
const REMOTE_PROBE_CONFIG_PINS = Object.freeze([
  ['protocol.allow', 'never'],
  ['protocol.https.allow', 'always'],
  ['protocol.http.allow', 'always'],
  ['protocol.git.allow', 'always'],
  ['protocol.ssh.allow', 'always'],
]);

/** The two pins that switch off credential helpers and askpass. Left out only for a call in the validated primary. */
const CREDENTIAL_PIN_KEYS = Object.freeze(['credential.helper', 'core.askPass']);

/** The pins as `-c k=v` argv pairs, for a caller that builds its own git command line. */
export const laneGitConfigArgs = () => LANE_GIT_CONFIG_PINS.flatMap(([k, v]) => ['-c', `${k}=${v}`]);

/** Inherited git env that moves where git reads or writes the repository (its dir, work tree, index, objects, refs,
 *  `git config` file) or changes what is reachable (a shallow or graft file hides history; `GIT_REF_PARANOIA=0` lets
 *  gc/prune skip a broken ref's objects). */
export const GIT_REPO_LOCATION_ENV_KEYS = Object.freeze(['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES',
  'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_CONFIG', 'GIT_SHALLOW_FILE', 'GIT_GRAFT_FILE', 'GIT_QUARANTINE_PATH',
  'GIT_REF_PARANOIA', 'GIT_REFERENCE_BACKEND', 'GIT_REPLACE_REF_BASE', 'GIT_ATTR_SOURCE']);
/** {@link GIT_REPO_LOCATION_ENV_KEYS} plus every env source of config from outside the repository. */
export const GIT_REPO_ENV_KEYS = Object.freeze([...GIT_REPO_LOCATION_ENV_KEYS, 'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM']);
const INHERITED_GIT_INDEXED_CONFIG_RE = /^GIT_CONFIG_(KEY|VALUE)_.*$/s;
/** Env that records an HTTP exchange (traces, curl verbosity, redaction off) or routes / unverifies it (proxies, TLS and
 *  CA settings). Dropped from the primary form only: there a real credential crosses the transport. Case-insensitive,
 *  since curl reads lower-case proxy variables. Exported for its test. */
export const CREDENTIAL_ROUTING_ENV_RE = /^(GIT_TRACE.*|GIT_CURL_.*|GIT_SSL_.*|GIT_HTTP_.*|GIT_PROXY_.*|GIT_REDIRECT_STDERR|SSL_CERT_(FILE|DIR)|CURL_CA_BUNDLE|CURL_HOME|(HTTPS?|ALL|NO)_PROXY)$/is;

/**
 * A copy of `env` with every inherited git config override and repository-location variable removed, including orphaned
 * or malformed `GIT_CONFIG_KEY_*` / `GIT_CONFIG_VALUE_*` entries. `GIT_CONFIG_GLOBAL` pointed at the lane's own config
 * re-scopes its `filter.*` / redirect keys to "global", which {@link laneFilterDrivers} ignores. Run this BEFORE
 * {@link laneGitHardeningEnv} so the pins are the only command-scope config. Pure.
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>}
 */
export function scrubInheritedGitEnv(env = process.env) {
  const out = { ...env };
  for (const key of Object.keys(out)) {
    if (GIT_REPO_ENV_KEYS.includes(key) || INHERITED_GIT_INDEXED_CONFIG_RE.test(key)) delete out[key];
  }
  return out;
}

/** Pin Apple's git launcher to installed Command Line Tools without overriding caller intent. */
export function pinDeveloperDir(env = process.env, { exists = existsSync } = {}) {
  if (!env.DEVELOPER_DIR && exists('/Library/Developer/CommandLineTools')) {
    env.DEVELOPER_DIR = '/Library/Developer/CommandLineTools';
  }
  return env;
}

/**
 * A copy of `env` without {@link GIT_REPO_LOCATION_ENV_KEYS}, with `GIT_REF_PARANOIA=1` (a broken ref aborts instead
 * of being skipped). For every git call in a lane: an inherited GIT_DIR / GIT_REFERENCE_BACKEND would send its writes
 * into another repository. Env config (the test suite's hermetic global config, say) is kept.
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>}
 */
export function scrubGitLocationEnv(env) {
  const out = { ...env };
  for (const key of GIT_REPO_LOCATION_ENV_KEYS) delete out[key];
  pinDeveloperDir(out);
  out.GIT_REF_PARANOIA = '1';
  return out;
}

/**
 * Deletes {@link GIT_REPO_LOCATION_ENV_KEYS} from `env` IN PLACE — for `process.env` of a lane CLI, so the git a
 * library spawns from `process.env` (status proofs, history snapshots, salvage refs) is not redirected either. An
 * inherited `GIT_REF_PARANOIA=0` is dropped back to git's default; callers that want `1` use {@link scrubGitLocationEnv}.
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>} the same `env`
 */
export function dropGitLocationEnv(env) {
  for (const key of GIT_REPO_LOCATION_ENV_KEYS) delete env[key];
  return env;
}

/**
 * {@link scrubGitLocationEnv}, and also without any env config source (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT` /
 * `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`, `GIT_CONFIG_GLOBAL` / `SYSTEM`): for a check that reads the lane's config
 * and must see exactly what git will use. Run it BEFORE {@link laneGitHardeningEnv}: the pins are appended after any
 * inherited `GIT_CONFIG_COUNT` entries, which would survive.
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>}
 */
export function scrubGitRepoEnv(env) {
  const out = scrubGitLocationEnv(env);
  for (const key of Object.keys(out)) if (INHERITED_GIT_INDEXED_CONFIG_RE.test(key)) delete out[key];
  for (const key of GIT_REPO_ENV_KEYS) if (key !== 'GIT_REF_PARANOIA') delete out[key];
  return out;
}

/**
 * `env` with the pins appended to git's environment config list. An existing `GIT_CONFIG_COUNT` is preserved (the pins
 * come AFTER its entries, so they win). `GIT_EXTERNAL_DIFF` is dropped: an inherited one would run on every `git diff`.
 * `credentialPins: false` leaves out only the `credential.helper` / `core.askPass` resets, for a git call that runs in
 * the operator's validated primary checkout (its own helper must authenticate); every other pin, the dropped askpass /
 * ssh env and `GIT_TERMINAL_PROMPT=0` stay. Never pass it for a call whose cwd is a lane. `home` (default: the OS
 * account's home, never `env.HOME`) is where that form reads global config; tests point it at a fixture.
 * @param {Record<string,string|undefined>} env
 * @param {{remoteProbe?: boolean, credentialPins?: boolean, home?: string}} options `remoteProbe` restricts transports only for an isolated remote proof.
 * @returns {Record<string,string|undefined>}
 */
export function laneGitHardeningEnv(env = process.env, { remoteProbe = false, credentialPins = true, home = credentialPins === false ? accountHome() : '' } = {}) {
  // No lazy fetch: a lane declaring itself a partial clone of a promisor remote would fetch a missing object through
  // its own `remote.<name>.uploadpack` on a plain `show` / `diff` / `cat-file` (PR #5775 self-review).
  // No prompt either: an inherited askpass program (a caller inside a lane controls its env) would run on a credential
  // request, and a terminal prompt would hang an unattended transport.
  const out = { ...env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' };
  // Lane-owned replace refs must never substitute the commits used by history and review proofs.
  out.GIT_NO_REPLACE_OBJECTS = '1';
  delete out.GIT_EXTERNAL_DIFF;
  delete out.GIT_ASKPASS;
  delete out.SSH_ASKPASS;
  // The same caller-env rule for ssh: an inherited GIT_SSH_COMMAND beats the core.sshCommand pin and would run (and
  // could forge the head listing of) any SSH transport; GIT_SSH is dropped with it so the pin alone decides.
  delete out.GIT_SSH_COMMAND;
  delete out.GIT_SSH;
  // Git applies GIT_CONFIG_PARAMETERS AFTER the GIT_CONFIG_COUNT list, so an inherited one would outrank every pin
  // below (an inherited `credential.helper` lands after the reset; `core.fsmonitor` beats its pin).
  delete out.GIT_CONFIG_PARAMETERS;
  // Without the credential resets nothing would reset an inherited helper, so the primary form keeps no inherited
  // command-scope entry at all, and reads global / system config only from the OS account's own locations: a caller
  // (a lane CLI controls its env) must not point HOME / XDG_CONFIG_HOME / GIT_CONFIG_GLOBAL / GIT_CONFIG_SYSTEM at a
  // file holding its own `credential.helper` or `core.askPass` (PR #6319 self-review). No account home → no HOME.
  // The primary form also hands a real credential to git, so no caller env may choose where it goes or who sees it: a
  // trace file with redaction off records the Authorization header, and a caller proxy with TLS checks off or a caller
  // CA reads it on the wire (PR #6319 self-review). The operator's own proxy / TLS config in the account's global or
  // the primary's local config still applies.
  if (credentialPins === false) {
    for (const key of Object.keys(out)) if (key === 'GIT_CONFIG_COUNT' || INHERITED_GIT_INDEXED_CONFIG_RE.test(key)
      || CREDENTIAL_ROUTING_ENV_RE.test(key)) delete out[key];
    // `GIT_CONFIG` too: it replaces the repository config file a `git config` read lists, so a caller-set one could hide
    // config from the check (callers scrub it already; the primary form does not rely on that).
    for (const key of ['XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_EXEC_PATH', 'GIT_CONFIG']) delete out[key];
    if (home) out.HOME = home; else delete out.HOME;
  }
  const n = Number.parseInt(String(out.GIT_CONFIG_COUNT ?? '0'), 10);
  const start = Number.isInteger(n) && n > 0 ? n : 0;
  const pins = [...LANE_GIT_CONFIG_PINS.filter(([k]) => credentialPins !== false || !CREDENTIAL_PIN_KEYS.includes(k)),
    ...(remoteProbe ? REMOTE_PROBE_CONFIG_PINS : [])];
  pins.forEach(([k, v], i) => {
    out[`GIT_CONFIG_KEY_${start + i}`] = k;
    out[`GIT_CONFIG_VALUE_${start + i}`] = v;
  });
  out.GIT_CONFIG_COUNT = String(start + pins.length);
  return out;
}

/**
 * {@link laneGitHardeningEnv} for a git call that proves a lane's history (parents, ranges, diffs): also points the
 * graft file at `/dev/null`, since replace refs off still reads `<git-dir>/info/grafts` and a lane-written one forges
 * parents, and pins `core.commitGraph=false`: a lane-written commit-graph supplies commit parents without being an
 * object, so neither index-pack nor GIT_NO_REPLACE_OBJECTS checks it (PR #7012 self-review). Neither belongs in the
 * shared env: the health-watch fresh-safety probe resolves `--git-path info/grafts` to DETECT a lane grafts file (a
 * pinned path would hide it), and lane-repair both reads the lane's on-disk `core.commitGraph` to decide whether to
 * persist `false` and runs `git commit-graph write` to regenerate a shared store's graph (a command-scope `false`
 * would mask the first and make the second write nothing). Pure.
 * @param {Record<string,string|undefined>} env
 * @param {Parameters<typeof laneGitHardeningEnv>[1]} [options]
 * @returns {Record<string,string|undefined>}
 */
export function laneHistoryProofEnv(env = process.env, options) {
  const out = { ...laneGitHardeningEnv(env, options), GIT_GRAFT_FILE: '/dev/null' };
  const at = Number.parseInt(String(out.GIT_CONFIG_COUNT ?? '0'), 10);
  out[`GIT_CONFIG_KEY_${at}`] = 'core.commitGraph';
  out[`GIT_CONFIG_VALUE_${at}`] = 'false';
  out.GIT_CONFIG_COUNT = String(at + 1);
  return out;
}

/** The argv that lists a lane's effective config with each entry's scope, NUL-separated (`scope\0key\nvalue\0…`). Reading
 *  config executes nothing. */
export const LANE_CONFIG_LIST_ARGS = Object.freeze(['config', '--show-scope', '--list', '--includes', '-z']);

// The driver name may be empty.
const FILTER_DRIVER_KEY_RE = /^filter\..*\.(clean|smudge|process)$/is;

/**
 * Every way to read the key out of one `key\nvalue` entry of {@link LANE_CONFIG_LIST_ARGS} output: the text before the
 * first newline (what git means), then each longer line-prefix. Git cannot write a newline into a key, so the extra
 * prefixes only matter for an entry that misparses — a key checker that tests all of them fails closed instead of
 * letting a `\n` truncate the key into something that no longer matches. Pure.
 * @param {string} entry
 * @returns {string[]}
 */
export function configKeyCandidates(entry) {
  const text = String(entry ?? '');
  const candidates = [];
  let end = -1;
  // Bounded: every prefix of a hostile many-line entry would cost O(lines^2) in time and memory, and the config is lane-
  // writable. Git rejects a newline in a key, so the first few prefixes plus the whole entry cover the misparse shapes we
  // defend against (a short key followed by value text) while the cost stays linear in the entry's size. A key spanning
  // more than MAX_KEY_PREFIXES lines is not a shape git can produce and is not examined line by line.
  for (let i = 0; i < MAX_KEY_PREFIXES; i += 1) {
    end = text.indexOf('\n', end + 1);
    if (end === -1) break;
    candidates.push(text.slice(0, end));
  }
  candidates.push(text);
  return candidates;
}
const MAX_KEY_PREFIXES = 8;

/**
 * The `filter.<name>.clean|smudge|process` keys a lane's OWN config (local / worktree scope, includes followed) defines,
 * from {@link LANE_CONFIG_LIST_ARGS} output. A clean filter runs on worktree content during `git diff` / `git status`, and
 * which paths it applies to is chosen by an in-repo `.gitattributes` or `.git/info/attributes` — neither can be switched off
 * from the environment — so these cannot be pinned the way `core.fsmonitor` is: a process that must run git in the lane
 * refuses a lane that defines one. Global/system filters (e.g. git-lfs) are the host user's own and are ignored. Pure.
 * @param {string} listOutput
 * @returns {string[]}
 */
export function laneFilterDrivers(listOutput) {
  const parts = String(listOutput ?? '').split('\0');
  const found = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const scope = parts[i];
    if (scope !== 'local' && scope !== 'worktree') continue;
    const key = configKeyCandidates(parts[i + 1]).find(c => FILTER_DRIVER_KEY_RE.test(c));
    if (key !== undefined) found.push(key);
  }
  return found;
}

/**
 * `env` for a git call that reads a lane's work tree files before the lane's settings are cleaned: every filter
 * program that the clone's own settings name is switched off, and no optional index write is made. Line-end
 * conversion and the account's own filters stay, so an unedited file still reads as unedited (`--no-filters` would
 * switch those off). `env` is an already hardened lane environment. A lane whose settings cannot be listed throws.
 * @param {string} dir
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>}
 */
export function laneEnvWithoutOwnFilters(dir, env) {
  // The words of LANE_CONFIG_LIST_ARGS, written out so that a source scan can read the command.
  const listing = execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'],
    { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
  const drivers = laneFilterDrivers(listing);
  // Settings that cannot be read in full are not trusted, so the read is refused.
  if (drivers.some((key) => key.includes('\uFFFD'))) throw new Error('the filter settings of the lane cannot be read');
  const out = { ...env, GIT_OPTIONAL_LOCKS: '0' };
  let n = Number(out.GIT_CONFIG_COUNT ?? 0);
  for (const driver of new Set(drivers.map((key) => key.slice(0, key.lastIndexOf('.'))))) {
    for (const [word, value] of [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']]) {
      out[`GIT_CONFIG_KEY_${n}`] = `${driver}.${word}`;
      out[`GIT_CONFIG_VALUE_${n}`] = value;
      n += 1;
    }
  }
  out.GIT_CONFIG_COUNT = String(n);
  return out;
}

/**
 * The argument rewrites a lane-config driver cannot be neutralized without: a `git diff` never runs `diff.external` or a
 * textconv, and a `git hash-object` never runs a clean filter. Both leave the output of the name/hash forms the gate reads
 * unchanged. A `git diff`/`git status` still applies a clean FILTER to worktree content — see {@link laneFilterDrivers}.
 * Returns a new array. Pure.
 * @param {string[]} args
 */
export function hardenLaneGitArgs(args) {
  const a = [...args];
  if (a[0] === 'diff') return ['diff', ...['--no-ext-diff', '--no-textconv'].filter((f) => !a.includes(f)), ...a.slice(1)];
  if (a[0] === 'hash-object') return ['hash-object', ...(a.includes('--no-filters') ? [] : ['--no-filters']), ...a.slice(1)];
  return a;
}

/** Lane-local config keys that name a command, proxy, remote rewrite or credential source and are NOT pinned inert
 *  (a pin to a fixed value would break legitimate auth). A lane whose local/worktree scope defines one is refused
 *  BEFORE the agent runs and again before the push — a baseline an earlier agent poisoned is not trusted. Pure. */
export const RISKY_LANE_CONFIG_RE = /^(credential\..*|core\.(askpass|gitproxy|editor)|merge\..+\.(driver|recursive)|gpg\..*|trailer\..+\.(cmd|command)|gc\.recentobjectshook|http\..*|https\..*|url\..+\.(insteadof|pushinsteadof)|protocol\..*|remote\..+\.(pushurl|proxy|receivepack|uploadpack|vcs)|include\.path|includeif\..+|filter\..+|alias\..+|hook\..+)$/is;
export const SAFE_REMOTE_URL_RE = /^(https:\/\/|ssh:\/\/|git@[\w.-]+:)/i;
export function riskyLaneConfig(listOutput) {
  const parts = String(listOutput ?? '').split('\0');
  const found = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const scope = parts[i];
    if (scope !== 'local' && scope !== 'worktree') continue;
    const candidates = configKeyCandidates(parts[i + 1]);
    const risky = candidates.find(c => RISKY_LANE_CONFIG_RE.test(c));
    if (risky !== undefined) { found.push(risky); continue; }
    // A remote URL is judged by the text after the shortest candidate that reads as a `remote.*.url` key.
    const url = candidates.find(c => /^remote\..+\.url$/is.test(c));
    if (url !== undefined && !SAFE_REMOTE_URL_RE.test(parts[i + 1].slice(url.length + 1))) found.push(url);
    // `<format>://<path>` puts the refs in another repository: every ref write lands there. A bare format is never
    // flagged: the scrub unsets flagged keys, and unsetting a real reftable lane's format would hide all its refs.
    const refStorage = candidates.find(c => /^extensions\.refstorage$/i.test(c));
    if (refStorage !== undefined && parts[i + 1].slice(refStorage.length + 1).includes('://')) found.push(refStorage);
  }
  return found;
}


/** Settings a fetch acts on: a program it names, or another address it sends the fetch to. */
const FETCH_STEERING_KEY_RE = /^((filter|hook)\..+|core\.gitproxy|gc\.recentobjectshook|url\..+\.(insteadof|pushinsteadof))$/is;

/** Does the listing still name a filter, a hook or a setting that steers a fetch in the lane's own settings? Pure. */
export function namesLanePrograms(listOutput) {
  return laneFilterDrivers(listOutput).length > 0 || riskyLaneConfig(listOutput).some((key) => FETCH_STEERING_KEY_RE.test(key));
}

/**
 * The lane's own settings (local or worktree scope) under which git can report less than the lane holds: another work
 * tree, its own exclude file, ignored submodule changes, or file modes not compared. The pool writes none of them. Pure.
 */
export function hidingLaneSettings(listOutput) {
  const parts = String(listOutput ?? '').split('\0');
  const found = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i] !== 'local' && parts[i] !== 'worktree') continue;
    const cut = parts[i + 1].indexOf('\n');
    const key = cut < 0 ? parts[i + 1] : parts[i + 1].slice(0, cut);
    const value = cut < 0 ? 'true' : parts[i + 1].slice(cut + 1);
    if (/^(core\.worktree|core\.excludesfile)$/i.test(key)
      || (/^(diff\.ignoresubmodules|submodule\..+\.ignore)$/is.test(key) && !/^none$/i.test(value))
      || (/^core\.filemode$/i.test(key) && /^(false|no|off|0|)$/i.test(value))) found.push(key);
  }
  return found;
}

/**
 * Repair only lane-owned unsafe config before hand-out. Only exact `origin` is always retained; the
 * launch guard still refuses anything the scrub could not remove. Runner signature: (args, opts).
 * `onConfig` receives the successful scoped listing so callers can reuse settings the scrub never changes.
 */
export function scrubRiskyLaneConfig(dir, {
  // Full env scrub: an inherited GIT_CONFIG would hide the lane's own config from the listing this scrub decides on.
  run = (args, opts) => execFileSync('git', args, { ...opts, encoding: 'utf8', env: laneGitHardeningEnv(scrubGitRepoEnv(process.env)), timeout: 30000, maxBuffer: 16 * 1024 * 1024 }),
  log = () => {},
  onConfig = () => {},
} = {}) {
  const removed = [], kept = [];
  const opts = { cwd: dir };
  try {
    const output = String(run([...LANE_CONFIG_LIST_ARGS], opts));
    onConfig(output);
    const parts = output.split('\0');
    const sections = new Set();
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const scope = parts[i], entry = parts[i + 1];
      const [key] = riskyLaneConfig(`${scope}\0${entry}\0`);
      if (!key) continue;
      const remote = /^remote\.(.+)\.[^.]+$/is.exec(key);
      if (remote?.[1] === 'origin') { kept.push(key); continue; }
      try {
        if (remote) {
          const section = `remote.${remote[1]}`, id = `${scope}:${section}`;
          if (!sections.has(id)) {
            if (scope === 'local') {
              try { run(['remote', 'remove', remote[1]], opts); }
              catch { run(['config', '--local', '--remove-section', section], opts); }
            } else {
              run(['config', '--worktree', '--remove-section', section], opts);
            }
            sections.add(id);
          }
        } else {
          run(['config', `--${scope}`, '--unset-all', key], opts);
        }
        removed.push(key);
      } catch (e) { kept.push(`${key} (${String(e?.message ?? e).split('\n')[0]})`); }
    }
  } catch (e) { kept.push(`config list failed (${String(e?.message ?? e).split('\n')[0]})`); }
  if (removed.length || kept.length) {
    try {
      // Keys stay raw in the returned lists (callers act on them); every report of them is redacted.
      log(redactUrlCredentials(`${basename(dir)}: scrubbed unsafe git config keys (${removed.join(', ')}) before hand-out${kept.length ? `; kept (${kept.join(', ')})` : ''}`));
    } catch { /* diagnostics must not interrupt acquisition */ }
  }
  return { removed, kept };
}
