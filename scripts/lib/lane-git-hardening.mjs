import { accessSync, closeSync, constants, existsSync, fstatSync, openSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { userInfo, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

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

/**
 * git starts no clean-up of its own after a fetch, merge or commit: a pack run in a large clone takes gigabytes, and
 * several at once exhaust the host. `gc.auto` stops the older clean-up, `maintenance.auto` the newer one (whose default
 * tasks `gc.auto` does not stop), and `maintenance.autoDetach` keeps one that is asked for from outliving its caller.
 */
export const NO_AUTO_MAINTENANCE_PINS = Object.freeze([
  ['gc.auto', '0'],
  ['maintenance.auto', 'false'],
  ['maintenance.autoDetach', 'false'],
]);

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
  // A fetch stays in the repository it was asked in.
  ['fetch.recurseSubmodules', 'false'],
  // A reset or checkout never goes into a repository nested in the clone, whatever the clone's settings say.
  ['submodule.recurse', 'false'],
  // What a checkout reports afterwards, and any call that lacks the switch of laneReadArgs, stays out of nested files.
  ['diff.ignoreSubmodules', 'dirty'],
  // A moved nested entry is shown as its two commit ids; no second diff is run inside the nested repository.
  ['diff.submodule', 'short'],
  // Not a code-running key: a call made here starts no clean-up in the clone.
  ...NO_AUTO_MAINTENANCE_PINS,
]);

/** The number of counted settings as git reads it; -1 where git would stop. */
const countOf = (text) => (/^(?:[ \t\n\v\f\r]*[+-]?\d+)?$/.test(text) ? Number(text) : -1);

/**
 * Appends {@link NO_AUTO_MAINTENANCE_PINS} to `env` IN PLACE, after whatever settings it already counts. A service calls
 * it on `process.env` when it starts, so every git it runs, and every git its children run, inherits them. A second
 * call adds nothing. A count git itself would stop on is left as it is, for git to report.
 * @param {Record<string,string|undefined>} env
 * @returns {Record<string,string|undefined>} the same `env`
 */
export function applyNoAutoMaintenance(env = process.env) {
  const count = countOf(env.GIT_CONFIG_COUNT ?? '');
  if (!(count >= 0)) return env;
  const has = ([key, value]) => {
    let last;
    for (let i = 0; i < count; i += 1) if (env[`GIT_CONFIG_KEY_${i}`] === key) last = env[`GIT_CONFIG_VALUE_${i}`];
    return last === value;
  };
  const missing = NO_AUTO_MAINTENANCE_PINS.filter((pin) => !has(pin));
  missing.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${count + i}`] = key;
    env[`GIT_CONFIG_VALUE_${count + i}`] = value;
  });
  if (missing.length) env.GIT_CONFIG_COUNT = String(count + missing.length);
  return env;
}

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
 * The environment of a launcher's own git calls in a lane: no git setting and no repository location taken over from
 * the caller, then the pins. A lane clone may be a partial clone, so what it lacks is still fetched; a launcher asks
 * {@link laneSettingsRefusal} before it runs git there. Pure.
 */
export function launcherGitEnv(env = process.env) {
  const out = laneGitHardeningEnv(scrubInheritedGitEnv(env));
  // A caller that forbade the fetch keeps it forbidden.
  if (env.GIT_NO_LAZY_FETCH === undefined) delete out.GIT_NO_LAZY_FETCH;
  return keepCallerRestrictions(out, env);
}

/** Stands for a setting that is written back with the caller's own value: data that only ever narrows what git takes. */
const AS_GIVEN = null;
/** Where such a value narrows only in some words. */
const AS_GIVEN_WORDS = Object.freeze({ 'gpg.minTrustLevel': ['fully', 'ultimate'], 'http.sslVersion': ['tlsv1.2', 'tlsv1.3'] });
/** A caller's settings that only ever make git stricter, each with the one value it is written back with. Every
 *  `protocol.<name>.allow` joins them with `never`, and every per-message `fsck` severity with `error`. */
const STRICT_SETTINGS = Object.freeze({
  'credential.helper': '',
  'core.askPass': '',
  'core.fsmonitor': 'false',
  'protocol.allow': 'never',
  'fetch.fsckObjects': 'true',
  'transfer.fsckObjects': 'true',
  'receive.fsckObjects': 'true',
  'core.protectHFS': 'true',
  'core.protectNTFS': 'true',
  'user.useConfigOnly': 'true',
  'merge.verifySignatures': 'true',
  'http.sslVerify': 'true',
  'http.followRedirects': 'false',
  'submodule.recurse': 'false',
  'fetch.recurseSubmodules': 'false',
  'transfer.bundleURI': 'false',
  'transfer.credentialsInUrl': 'die',
  'safe.bareRepository': 'explicit',
  'safe.directory': '',
  'core.safecrlf': 'true',
  'clone.rejectShallow': 'true',
  'fetch.credentialsInUrl': 'die',
  'merge.ff': 'only',
  'pull.ff': 'only',
  'push.default': 'nothing',
  'push.followTags': 'false',
  'push.recurseSubmodules': 'check',
  'push.useForceIfIncludes': 'true',
  'credential.protectProtocol': 'true',
  'credential.sanitizePrompt': 'true',
  'http.extraHeader': '',
  'http.pinnedPubkey': AS_GIVEN,
  'http.sslCRLFile': AS_GIVEN,
  'http.sslVersion': AS_GIVEN,
  'gpg.minTrustLevel': AS_GIVEN,
  'gpg.ssh.revocationFile': AS_GIVEN,
  'core.commitGraph': 'false',
  'gc.auto': '0',
  'maintenance.auto': 'false',
  'maintenance.autoDetach': 'false',
  'user.name': AS_GIVEN,
  'user.email': AS_GIVEN,
});
/** Which of them may also be named for one address, as `<section>.<address>.<name>`. */
const PER_ADDRESS = Object.freeze({
  credential: ['helper', 'protectProtocol', 'sanitizePrompt'],
  http: ['sslVerify', 'followRedirects', 'extraHeader', 'pinnedPubkey', 'sslCRLFile', 'sslVersion'],
});
const FSCK_KEY_RE = /^((?:fetch\.|receive\.)?fsck)\.([a-z0-9]+)$/i;
/** The pins that switch signing off give way to a demand for it from outside the lane. */
const SIGNING_KEYS = Object.freeze(['commit.gpgsign', 'push.gpgSign', 'tag.gpgSign']);
/** The names a caller's `GIT_ALLOW_PROTOCOL` may keep. */
const HARMLESS_PROTOCOLS = Object.freeze(['https', 'ssh']);
/**
 * A yes/no value as git reads it: true, false, or null where git stops. No value at all is yes and an empty one is no;
 * a number counts as C reads it (decimal, `0x`, leading-zero octal), with one `k`, `m` or `g`, within an int. PURE.
 */
function booleanOf(value) {
  if (value === undefined) return true;
  const word = value.toLowerCase();
  if (['true', 'yes', 'on'].includes(word)) return true;
  if (['false', 'no', 'off', ''].includes(word)) return false;
  const number = /^[ \t\n\v\f\r]*([+-]?)(0x[0-9a-f]+|0[0-7]*|[1-9]\d*)([kmg]?)$/.exec(word);
  if (!number) return null;
  const [, , digits, unit] = number;
  const base = digits.startsWith('0x') ? 16 : digits.startsWith('0') ? 8 : 10;
  const size = parseInt(digits, base) * { '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[unit];
  return size > 2147483647 ? null : size !== 0;
}
const isFalse = (value) => booleanOf(value) === false;
// One entry of `GIT_CONFIG_PARAMETERS` as git writes it: a shell-quoted word, then maybe `=` and another.
const PARAMETER_RE = /('(?:[^']|'\\['!]')*')(=('(?:[^']|'\\['!]')*')?)?(?:[ \t\r\n]+|$)/y;
const unquoted = (word) => word.slice(1, -1).replace(/'\\(['!])'/g, '$1');
const unreadable = () => new Error('the git settings in the environment cannot be read');
/** A key without its middle part, which can hold an address with a token in it. */
const shownKey = (key) => (key.split('.').length > 2 ? `${key.split('.')[0]}.<...>.${key.split('.').at(-1)}` : key);
const logLine = (line) => process.stderr.write(`lane-git-hardening: ${line}\n`);
/** The start stops on a setting of the caller's that can be neither kept nor left out. Names it, never its value. */
function refused(name) {
  const line = `a git setting of the caller cannot be carried on: ${name}`;
  logLine(line);
  return new Error(line);
}
const COLOUR_RE = /^(normal|default|-1|25[0-5]|2[0-4]\d|1?\d?\d|#[0-9a-f]{6}|(bright)?(black|red|green|yellow|blue|magenta|cyan|white))$/;
const ATTRIBUTE_RE = /^(reset|(no-?)?(bold|dim|ul|blink|reverse|italic|strike))$/;
/** A colour as git reads one: attributes and at most two colours. PURE. */
function isColour(value) {
  const words = value.toLowerCase().split(/[ \t]+/).filter(Boolean);
  return words.every((word) => COLOUR_RE.test(word) || ATTRIBUTE_RE.test(word))
    && words.filter((word) => COLOUR_RE.test(word)).length <= 2;
}
/** The only keys of a caller's that are left out without a word, each only with a value git takes: neither naming one
 *  nor leaving it out can make git stricter or looser. */
const HARMLESS_KEYS = Object.freeze([
  // when output is coloured, and in which colours
  [/^color\.pager$/i, (value) => booleanOf(value) !== null],
  [/^color\.[^.]+$/i, (value) => ['never', 'always', 'auto'].includes(value?.toLowerCase()) || booleanOf(value) !== null],
  [/^color\..+\.[^.]+$/i, (value) => value !== undefined && isColour(value)],
  // hint texts
  [/^advice\..+$/i, (value) => booleanOf(value) !== null],
  // the first branch of a new repository
  [/^init\.defaultbranch$/i, (value) => /^(?![-./])(?!.*(\.\.|@\{|\/\/))[^\x00-\x20~^:?*[\\\x7f]+(?<![./])$/.test(value ?? '')],
]);
const isHarmless = (key, value) => HARMLESS_KEYS.find(([pattern]) => pattern.test(key))?.[1](value) === true;
/** The name written into a commit. Kept as a pair or parameter; a file's is left to git's order (see below). */
const IDENTITY_KEYS = Object.freeze(['user.name', 'user.email']);
/** A pin of a launcher's own, as another launcher hands it over: left out, since each start sets its pins anew. */
const isOwnPin = (key, value) => LANE_GIT_CONFIG_PINS.some(([name, pinned]) => name.toLowerCase() === key.toLowerCase() && pinned === value);
/** What a signature is made with: carried on where one is demanded, and without a demand nothing is signed. */
const isSigningChoice = (key, value) => (/^(user\.signingkey|gpg\.ssh\.defaultkeycommand)$/i.test(key) && value !== undefined)
  || (/^gpg\.format$/i.test(key) && ['openpgp', 'ssh', 'x509'].includes(value));
/** git's own default for the commit graph, which may be left out. `false` is kept. */
const isDefaultGraph = (key, value) => /^core\.commitgraph$/i.test(key) && booleanOf(value) === true;
/** Where `GIT_GRAFT_FILE` points so that no graft file is read. */
export const NO_GRAFT_FILE = '/nonexistent';
const anyText = (value) => value !== undefined;
const yesNo = (value) => booleanOf(value) !== null;
const oneOf = (...words) => (value) => words.includes(value);
/**
 * Settings of the account's own files that a push may leave behind where it stops reading them, besides those
 * {@link HARMLESS_KEYS} names: each only loosens git, serves a person at a terminal, or is overridden by the launcher.
 * Whatever is not here, not kept and not harmless stops the push.
 */
const DROPPABLE_KEYS = Object.freeze([
  [/^include(if\..+)?\.path$/is, anyText], // what the file holds is judged entry by entry
  [/^(core\.editor|sequence\.editor|core\.pager)$/i, anyText], // for a person at a terminal
  [/^pager\.[^.]+$/i, anyText], // the same
  [/^((diff|merge)\.tool|(difftool|mergetool|gui)\..+)$/i, anyText], // tools a person starts
  [/^alias\..+$/i, anyText], // a name typed by hand; never stands in for a command of git's own
  [/^pull\.rebase$/i, (value) => yesNo(value) || ['merges', 'm', 'interactive', 'i'].includes(value)], // how a pull joins
  [/^(rebase\.(autostash|autosquash)|fetch\.prune|fetch\.prunetags)$/i, yesNo], // tidying, no check
  [/^push\.autosetupremote$/i, yesNo], // lets a push do more
  [/^merge\.conflictstyle$/i, oneOf('merge', 'diff3', 'zdiff3')], // how a conflict is written
  [/^diff\.algorithm$/i, oneOf('default', 'myers', 'minimal', 'patience', 'histogram')], // how a diff is cut
]);
/** Values of a kept key, other than the strict one, that git takes: without one git is no looser. */
const LOOSER_WORDS = Object.freeze({
  'core.safecrlf': ['warn'], 'http.followRedirects': ['initial'], 'fetch.recurseSubmodules': ['on-demand'],
  'transfer.credentialsInUrl': ['allow', 'warn'], 'fetch.credentialsInUrl': ['allow', 'warn'], 'safe.bareRepository': ['all'],
  'merge.ff': ['only'], 'pull.ff': ['only'], 'gpg.minTrustLevel': ['undefined', 'never', 'marginal'],
});
/** Is leaving out this value of the kept key `name`, which is not the strict one, only a loosening? PURE. */
function onlyLoosens(name, value) {
  if (name.startsWith('protocol.')) return value?.toLowerCase() === 'always';
  if (FSCK_KEY_RE.test(name)) return ['warn', 'ignore'].includes(value);
  const base = name.replace(/\..*\./, '.');
  if (base === 'core.fsmonitor') return true; // a program, which the launcher does not run
  if (base === 'gc.auto') return /^(-1|[1-9]\d*[kmg]?)$/i.test(value ?? '');
  if (base === 'push.default') return false; // every other choice pushes more than `nothing`
  if (base === 'push.recurseSubmodules') return booleanOf(value) === false || ['on-demand', 'only'].includes(value);
  if (base === 'gpg.minTrustLevel') return LOOSER_WORDS[base].includes(value?.toLowerCase());
  if (LOOSER_WORDS[base]?.includes(value)) return true;
  const written = writtenFor(name);
  // A program, a folder or a header of the account's: with it gone git trusts and runs less.
  if (written === '' || written === AS_GIVEN) return value !== undefined;
  // What is left are yes/no keys, and `merge.ff` / `pull.ff`, which take a yes/no too.
  return (written === 'true' || written === 'false' || written === 'only') && yesNo(value);
}
/** May a push leave this entry of an unread file behind? PURE. */
function mayDrop(key, value, notFromUser) {
  const name = strictKey(key);
  if (name) return isStrict(name, value, notFromUser) || onlyLoosens(name, value);
  if (SIGNING_KEYS.some((each) => each.toLowerCase() === key.toLowerCase())) {
    return yesNo(value) || (/^push\.gpgsign$/i.test(key) && value.toLowerCase() === 'if-asked');
  }
  // A key the launcher pins: it says what git uses, whatever the file says.
  if (LANE_GIT_CONFIG_PINS.some(([pinned]) => pinned.toLowerCase() === key.toLowerCase())) return true;
  return isSigningChoice(key, value) || isHarmless(key, value)
    || DROPPABLE_KEYS.find(([pattern]) => pattern.test(key))?.[1](value) === true;
}
/**
 * Variables that carry a git setting and that a launcher's environment may leave behind: transport, certificates, the
 * ssh command. Not among them, each being a way to loosen git or only to watch it: GIT_TRACE*, GIT_ASKPASS,
 * GIT_EXTERNAL_DIFF, GIT_EXEC_PATH. A GIT_ASKPASS left behind is carried along as `core.askPass=''`.
 */
const CARRYING_VARIABLE_RE = /^(GIT_((SSL|HTTP|PROXY|CURL)_.+|SSH|SSH_COMMAND)|SSL_CERT_(FILE|DIR)|CURL_CA_BUNDLE)$/i;
/** A key git stops on: no section, no variable name, or a character that it does not take in either. PURE. */
function unusableKey(key) {
  const first = key.indexOf('.'), last = key.lastIndexOf('.');
  return last <= 0 || key.includes('\n') || !/^[A-Za-z0-9-]*$/.test(key.slice(0, first))
    || !/^[A-Za-z][A-Za-z0-9-]*$/.test(key.slice(last + 1));
}

/** The `[key, value]` entries of a settings parameters text. Throws where git would stop. PURE. */
function parameterPairs(text = '') {
  const pairs = [];
  PARAMETER_RE.lastIndex = 0;
  while (PARAMETER_RE.lastIndex < text.length) {
    const match = PARAMETER_RE.exec(text);
    if (!match) throw unreadable();
    const [, first, equals, second] = match;
    if (equals) {
      pairs.push([unquoted(first), second === undefined ? undefined : unquoted(second)]);
    } else {
      const word = unquoted(first);
      const cut = word.indexOf('=');
      pairs.push(cut < 0 ? [word.trim(), undefined] : [word.slice(0, cut).trim(), word.slice(cut + 1)]);
    }
    if (unusableKey(pairs.at(-1)[0])) throw unreadable();
  }
  return pairs;
}

/** The numbered `[key, value]` entries of an environment. Throws where git would stop. PURE. */
function countedPairs(env) {
  const count = countOf(env.GIT_CONFIG_COUNT ?? '');
  if (!(count >= 0)) throw unreadable();
  const pairs = [];
  for (let i = 0; i < count; i += 1) {
    const [key, value] = [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]];
    if (!key || unusableKey(key) || typeof value !== 'string') throw unreadable();
    pairs.push([key, value]);
  }
  return pairs;
}

/** The one spelling of a setting that may be kept, or null. A `<name>` or address is case-sensitive, as in git. PURE. */
function strictKey(key) {
  const known = Object.keys(STRICT_SETTINGS).find((name) => name.toLowerCase() === key.toLowerCase());
  if (known) return known;
  const forAddress = /^(credential|http)\.(.+)\.([^.]+)$/i.exec(key);
  if (forAddress) {
    const section = forAddress[1].toLowerCase();
    const name = PER_ADDRESS[section].find((each) => each.toLowerCase() === forAddress[3].toLowerCase());
    return name ? `${section}.${forAddress[2]}.${name}` : null;
  }
  const message = FSCK_KEY_RE.exec(key);
  // The list of objects to skip is a file that loosens the checks.
  if (message) return /^skiplist$/i.test(message[2]) ? null : `${message[1]}.${message[2]}`.toLowerCase();
  const name = /^protocol\.(.+)\.allow$/i.exec(key)?.[1];
  return name && /^[a-z0-9+.-]+$/.test(name) ? `protocol.${name}.allow` : null;
}

/** The value a kept key is written back with, or {@link AS_GIVEN}. PURE. */
function writtenFor(key) {
  if (Object.hasOwn(STRICT_SETTINGS, key)) return STRICT_SETTINGS[key];
  if (key.startsWith('protocol.')) return 'never';
  if (FSCK_KEY_RE.test(key)) return 'error';
  const [, section, name] = /^(credential|http)\..+\.([^.]+)$/.exec(key);
  return STRICT_SETTINGS[`${section}.${name}`];
}

/** Is this value of a kept key the strict one? PURE. */
function isStrict(key, value, notFromUser) {
  const word = value?.toLowerCase();
  if (key.startsWith('protocol.')) return word === 'never' || (word === 'user' && notFromUser);
  const written = writtenFor(key);
  if (written === AS_GIVEN) {
    const name = key.replace(/\..*\./, '.');
    // git takes a trust level in any case, and a TLS version only as written.
    return Boolean(value) && (AS_GIVEN_WORDS[name]?.includes(name === 'http.sslVersion' ? value : word) ?? true);
  }
  if (written === '') return value === '';
  // A yes/no key takes only what git reads as one; anything else (`warn` among them) is not turned into a yes.
  if (written === 'true') return booleanOf(value) === true;
  if (written === 'false') return isFalse(value);
  // git compares these words as written.
  return value === written;
}

/** The caller's settings that restrict git, those of `files` (from a settings file that is not taken over) first. A
 *  sign-in reset counts wherever it stands, so what a caller named after it is not left to the account's own helper;
 *  every other key's last value counts, as in git. PURE. */
function strictPairs(env, files = []) {
  const notFromUser = isFalse(env.GIT_PROTOCOL_FROM_USER);
  const last = new Map();
  for (const [key, value] of [...files, ...countedPairs(env), ...parameterPairs(env.GIT_CONFIG_PARAMETERS)]) {
    const kept = strictKey(key);
    if (!kept) continue;
    // A sign-in setting named with no value at all: git stops at it when it signs in.
    if (value === undefined && (kept === 'core.askPass' || kept.endsWith('.helper'))) throw unreadable();
    if (!kept.endsWith('.helper')) last.set(kept, value);
    else if (value === '') last.set(kept, '');
  }
  return [...last].filter(([key, value]) => isStrict(key, value, notFromUser))
    .map(([key, value]) => [key, writtenFor(key) ?? value]);
}

/** A settings file named by path, which is neither unset nor switched off. PURE. */
const namesFile = (value) => typeof value === 'string' && value !== '' && value !== '/dev/null';

/** The NUL-separated fields of a finished settings listing. */
function listedFields(done) {
  if (done.status !== 0) throw unreadable();
  return String(done.stdout ?? '').split('\0').slice(0, -1);
}

const SETTINGS_LIST_MAX = 16 * 1024 * 1024;

/**
 * The `[key, value, scope, origin]` entries git reads outside any repository under `env`, so never a lane's. A file
 * behind a conditional include cannot be judged without a repository: its entries are given apart. Throws when git
 * cannot read them. A conditional file that cannot be read stops in the scopes of `strict` (a file the caller named, or
 * the caller's own where the start moves away from it); elsewhere it is named in the log and passed over.
 */
function settingsOutsideRepositories(env, strict = []) {
  const read = scrubInheritedGitEnv(env);
  for (const key of ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM']) {
    if (env[key] === undefined) continue;
    // A relative name is another file in every folder.
    if (namesFile(env[key]) && !isAbsolute(env[key])) throw unreadable();
    read[key] = env[key];
  }
  const options = { cwd: '/', env: read, encoding: 'utf8', timeout: 30000 };
  const main = [], conditional = [], seen = new Set();
  const add = (into, scope, origin, record) => {
    const cut = record.indexOf('\n');
    const key = cut < 0 ? record : record.slice(0, cut);
    const value = cut < 0 ? undefined : record.slice(cut + 1);
    into.push([key, value, scope, origin]);
    if (!value || !/^includeif\..+\.path$/is.test(key)) return;
    const passOver = () => {
      if (strict.includes(scope)) throw unreadable();
      logLine(`a file the account's own settings include cannot be read, and is passed over: ${shownKey(key)}`);
    };
    // Another account's home, or git's own install folder: a path that cannot be followed here.
    if (/^(~[^/]|%\()/.test(value)) return passOver();
    const file = value.startsWith('~/') ? join(env.HOME ?? '', value.slice(2))
      : resolve(dirname(origin.replace(/^file:/, '')), value);
    if (seen.has(file)) return;
    // Only a file that is not there is skipped; one that may not be read is like any other that cannot be.
    try { accessSync(file, constants.R_OK); } catch (error) {
      return ['ENOENT', 'ENOTDIR'].includes(error.code) ? undefined : passOver();
    }
    seen.add(file);
    // Named through the environment, so that the command itself stays fixed.
    const done = spawnSync('git', ['config', '--global', '--show-origin', '--includes', '--list', '-z'],
      { ...options, env: { ...read, GIT_CONFIG_GLOBAL: file }, maxBuffer: SETTINGS_LIST_MAX });
    if (done.status !== 0) return passOver();
    const fields = listedFields(done);
    for (let i = 0; i + 1 < fields.length; i += 2) add(conditional, scope, fields[i], fields[i + 1]);
  };
  const fields = listedFields(spawnSync('git', ['config', '--show-scope', '--show-origin', '--includes', '--list', '-z'],
    { ...options, maxBuffer: SETTINGS_LIST_MAX }));
  for (let i = 0; i + 2 < fields.length; i += 3) add(main, fields[i], fields[i + 1], fields[i + 2]);
  return { main, conditional };
}

/** The settings taken over that git reads as a file's path, in any case of their letters. */
const PATH_KEY_RE = /^(http\.(.+\.)?(sslcrlfile|pinnedpubkey)|gpg\.ssh\.revocationfile|user\.signingkey)$/is;

/**
 * The caller's entry with a path below "the home" written out, so that it still names the caller's file where `env`
 * has another home; the same entry where nothing changes. Another account's home is the same from everywhere. PURE.
 */
function withCallerHome(entry, callerHome) {
  const [key, value, ...rest] = entry;
  const path = PATH_KEY_RE.test(key) ? /^(:\(optional\))?~(\/.*)?$/s.exec(value ?? '') : null;
  if (!path) return entry;
  // git stops here as well.
  if (callerHome === undefined) throw unreadable();
  return [key, `${path[1] ?? ''}${callerHome}${path[2] ?? ''}`, ...rest];
}

const lastOf = (entries, name) => entries.findLast(([key]) => key.toLowerCase() === name.toLowerCase());

/**
 * The signing that any of `sources` (each in git's order) or a conditional include demands, as pairs to go after the
 * pins. With it goes what the signature is made with, so that the lane does not choose that; the signing programs stay
 * as pinned. PURE.
 */
function signingPairs(sources, conditional) {
  const demands = SIGNING_KEYS.flatMap((name) => {
    const found = [...sources.map((entries) => lastOf(entries, name)),
      ...conditional.filter(([key]) => key.toLowerCase() === name.toLowerCase())]
      .filter((entry) => entry && !isFalse(entry[1]));
    if (!found.length) return [];
    return [[name, found.every(([, value]) => value?.toLowerCase() === 'if-asked') ? 'if-asked' : 'true']];
  });
  if (!demands.length) return [];
  const all = [...conditional, ...[...sources].reverse().flat()];
  const choice = (name) => lastOf(all, name)?.[1];
  const signingKey = choice('user.signingkey');
  return [...demands,
    ['gpg.format', choice('gpg.format') ?? 'openpgp'],
    ['gpg.ssh.defaultKeyCommand', choice('gpg.ssh.defaultKeyCommand') ?? 'false'],
    ...(signingKey === undefined ? [] : [['user.signingkey', signingKey]])];
}

/** Stops the start unless a caller's `key=value` is kept, is what a signature is made with, or may be left out. */
function judgeCallerSetting(key, value, notFromUser) {
  const name = strictKey(key);
  if (name) {
    // A sign-in setting named with no value at all: git stops at it when it signs in.
    if (value === undefined && (name === 'core.askPass' || name.endsWith('.helper'))) throw unreadable();
    if (isStrict(name, value, notFromUser)) return;
  }
  if (SIGNING_KEYS.some((each) => each.toLowerCase() === key.toLowerCase())
    && (booleanOf(value) === true || (/^push\.gpgsign$/i.test(key) && value?.toLowerCase() === 'if-asked'))) return;
  if (isOwnPin(key, value) || isSigningChoice(key, value) || isDefaultGraph(key, value) || isHarmless(key, value)) return;
  throw refused(shownKey(key));
}

/** Stops the start where `env` leaves behind a variable of the caller's that carries a git setting. */
function judgeCallerVariables(env, callerEnv) {
  for (const [name, value] of Object.entries(callerEnv)) {
    if (value === undefined || env[name] === value || !CARRYING_VARIABLE_RE.test(name)) continue;
    // What the client calls itself, and the launcher's own ssh pin said as a variable.
    if (name === 'GIT_HTTP_USER_AGENT' || (name === 'GIT_SSH_COMMAND' && value === 'ssh')) continue;
    throw refused(name);
  }
}

/** The file an entry's origin names, the same however its path was spelled (a link, a doubled slash). */
function originFile(origin) {
  try { return realpathSync(origin.replace(/^file:/, '')); } catch { return origin; }
}

/**
 * Is the sign-in reset `entry` only the start of putting one helper in another's place: does the same list of the
 * caller's files name a helper after it? Behind a condition, only the same file is looked at.
 */
function replacesHelper(entry, name, caller) {
  const list = caller.main.includes(entry) ? caller.main : caller.conditional.filter((each) => each[3] === entry[3]);
  return list.slice(list.indexOf(entry) + 1).some(([key, value]) => {
    const later = value ? strictKey(key) : null;
    return later?.endsWith('.helper') === true && (name === 'credential.helper' || later === name);
  });
}

/**
 * The strict entries of the settings files that the caller's git read and the new environment's does not, each only
 * where git's own order made it count: a value that a later file, read either way, would have stood over is not carried.
 * A sign-in or list reset counts unless a later value is read by the new environment too. `spoken` (numbered pairs and
 * parameters) stands over every file. A file's name and email are not carried: as a pair they would stand over the
 * repository's own, which a file never does. A sign-in reset that the caller's files follow with a helper of their
 * own is not carried either: alone it would switch off the helper that the new environment signs in with. `rehomed`
 * holds the entries whose path was written out because the home changes.
 */
function strictFromUnreadFiles(caller, account, { spoken, named, notFromUser, rehomed }) {
  const read = new Set([...account.main, ...account.conditional].map((entry) => originFile(entry[3])));
  // A path below the caller's home names another file in the new environment, even where the setting is read there.
  const isRead = (entry) => read.has(originFile(entry[3])) && !rehomed.has(entry);
  const unread = [...caller.main, ...caller.conditional].filter((entry) => !isRead(entry));
  const lost = unread.find((entry) => !mayDrop(entry[0], entry[1], notFromUser));
  if (lost) throw refused(shownKey(lost[0]));
  // A name or email is left to the files git reads itself; which one is dropped is said, never its value.
  for (const key of new Set(unread.map((entry) => entry[0].toLowerCase()))) {
    if (IDENTITY_KEYS.includes(key)) logLine(`a name or email from a settings file is not carried on: ${key}`);
  }
  const said = new Set(spoken.map(([key]) => strictKey(key)));
  const byName = new Map();
  for (const [into, entries] of [['main', caller.main], ['conditional', caller.conditional]]) {
    for (const entry of entries) {
      const name = strictKey(entry[0]);
      if (!name || IDENTITY_KEYS.includes(name)) continue;
      if (!byName.has(name)) byName.set(name, { main: [], conditional: [] });
      byName.get(name)[into].push(entry);
    }
  }
  const carried = [];
  for (const [name, { main, conditional }] of byName) {
    const counts = (entry) => entry !== undefined && !isRead(entry) && isStrict(name, entry[1], notFromUser);
    let found;
    if (writtenFor(name) === AS_GIVEN) {
      if (said.has(name)) continue;
      // Whether a condition holds cannot be told here, so a choice of values behind one cannot be judged.
      const all = [...main, ...conditional];
      if (conditional.length && new Set(all.map((entry) => entry[1])).size > 1) {
        // Where git reads all of them itself, it chooses; where one of them would be lost, the start stops.
        if (all.some((entry) => named.includes(entry[2]) || !isRead(entry))) throw refused(shownKey(name));
        continue;
      }
      found = [main.at(-1) ?? conditional.at(-1)].find(counts);
    } else if (writtenFor(name) === '') {
      const reset = main.findLastIndex((entry) => entry[1] === '');
      const standing = reset >= 0 && !main.slice(reset + 1).some(isRead);
      found = [...(standing ? [main[reset]] : []), ...conditional]
        .find((entry) => counts(entry) && !(name.endsWith('.helper') && replacesHelper(entry, name, caller)));
    } else {
      found = [main.at(-1), ...conditional].find(counts);
    }
    if (found) carried.push([found[0], found[1]]);
  }
  return carried;
}

/**
 * `env` (scrubbed, perhaps already pinned) with what `callerEnv` had that makes git stricter. A setting of the
 * caller's (numbered pairs, parameters, the settings files it names with all they include) is kept, is left out
 * because it cannot matter, or stops the start; so does a variable that carries one and that `env` leaves behind. The
 * account's own files do not stop it, except where `env` moves away from them and something of theirs would be lost.
 *The settings go in front of the numbered pairs `env` has, so that every pin of
 * the launcher's still comes after. `GIT_ALLOW_PROTOCOL` outranks the `protocol.*` settings, so it is narrowed rather
 * than dropped or copied: a list the caller brought keeps only its harmless names, a list `env` itself brings only
 * loses names, neither keeps one the caller forbade, and an empty list allows nothing. Where the files read change
 * (a named file, another HOME), their strict entries are carried over. Where `env` pins signing off, a demand for it
 * from the caller's or the account's settings is put back after the pins, unless `signs` is false. Reads settings
 * files outside any repository. Throws when git could not read them.
 * @param {Record<string,string|undefined>} env
 * @param {Record<string,string|undefined>} callerEnv
 * @param {{signs?: boolean}} [options]
 * @returns {Record<string,string|undefined>}
 */
export function keepCallerRestrictions(env, callerEnv, { signs = true } = {}) {
  // No graft file: a lane's own would forge the history its launcher reads. A path that is not there, since git says a
  // word on every graft file it can open, an empty one too.
  const out = { ...env, GIT_GRAFT_FILE: NO_GRAFT_FILE };
  for (const key of ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM']) {
    if (callerEnv[key] === '/dev/null' || callerEnv[key] === '') out[key] = '/dev/null';
  }
  // git stops on a yes/no variable that is neither.
  for (const key of ['GIT_CONFIG_NOSYSTEM', 'GIT_PROTOCOL_FROM_USER']) {
    if (callerEnv[key] !== undefined && booleanOf(callerEnv[key]) === null) throw refused(key);
  }
  if (callerEnv.GIT_CONFIG_NOSYSTEM !== undefined && booleanOf(callerEnv.GIT_CONFIG_NOSYSTEM)) out.GIT_CONFIG_NOSYSTEM = '1';
  judgeCallerVariables(out, callerEnv);
  const pinned = countedPairs(out);
  const signingPinned = signs && pinned.some(([key]) => key.toLowerCase() === 'commit.gpgsign');
  const named = [['GIT_CONFIG_SYSTEM', 'system'], ['GIT_CONFIG_GLOBAL', 'global']]
    .filter(([key]) => namesFile(callerEnv[key])).map(([, scope]) => scope);
  const homeMoved = callerEnv.GIT_CONFIG_GLOBAL === undefined && ['HOME', 'XDG_CONFIG_HOME'].some((key) => out[key] !== callerEnv[key]);
  const otherHome = out.HOME !== callerEnv.HOME;
  const moved = named.length > 0 || homeMoved || otherHome;
  const rehomed = new Set();
  const followed = (entries) => (otherHome ? entries.map((entry) => {
    const own = withCallerHome(entry, callerEnv.HOME);
    if (own !== entry) rehomed.add(own);
    return own;
  }) : entries);
  const notFromUser = isFalse(callerEnv.GIT_PROTOCOL_FROM_USER);
  const spoken = followed([...countedPairs(callerEnv), ...parameterPairs(callerEnv.GIT_CONFIG_PARAMETERS)]);
  for (const [key, value] of spoken) judgeCallerSetting(key, value, notFromUser);
  // A demand the caller gave in the environment is put back even where `env` pins nothing but dropped it.
  const signingAsked = signs && (signingPinned
    || SIGNING_KEYS.some((name) => {
      const said = lastOf(spoken, name);
      return said !== undefined && !isFalse(said[1]);
    }));
  const none = { main: [], conditional: [] };
  const caller = signingAsked || moved
    ? settingsOutsideRepositories(callerEnv, homeMoved ? [...named, 'global'] : named) : none;
  for (const list of ['main', 'conditional']) caller[list] = followed(caller[list]);
  for (const [key, value, scope] of [...caller.main, ...caller.conditional]) {
    // An include line is followed: what the file holds is judged, not the line.
    if (named.includes(scope) && !/^include(if\..+)?\.path$/is.test(key)) judgeCallerSetting(key, value, notFromUser);
  }
  const account = signingAsked || moved ? settingsOutsideRepositories(out) : none;
  const fromFiles = moved ? strictFromUnreadFiles(caller, account, { spoken, named, notFromUser, rehomed }) : [];
  const kept = followed(strictPairs(callerEnv, fromFiles));
  // A caller's GIT_ASKPASS stands over the account's sign-in program, so where it is left behind that stays off.
  if (callerEnv.GIT_ASKPASS !== undefined && out.GIT_ASKPASS === undefined && !pinned.some(([key]) => key === 'core.askPass')) {
    kept.push(['core.askPass', '']);
  }
  let signing = [];
  if (signingAsked) {
    signing = signingPairs([
      [...caller.main, ...spoken],
      account.main,
    ], [...caller.conditional, ...account.conditional]);
  }
  if (kept.length || signing.length) {
    const pairs = [...kept, ...pinned, ...signing];
    pairs.forEach(([key, value], i) => {
      out[`GIT_CONFIG_KEY_${i}`] = key;
      out[`GIT_CONFIG_VALUE_${i}`] = value;
    });
    out.GIT_CONFIG_COUNT = String(pairs.length);
  }
  if (isFalse(callerEnv.GIT_PROTOCOL_FROM_USER)) out.GIT_PROTOCOL_FROM_USER = '0';
  const theirs = callerEnv.GIT_ALLOW_PROTOCOL;
  // A list `env` only carried over from the caller is the caller's.
  const own = out.GIT_ALLOW_PROTOCOL === theirs ? undefined : out.GIT_ALLOW_PROTOCOL;
  const forbidden = new Set(kept.map(([key]) => key));
  const narrowed = (list, may) => (forbidden.has('protocol.allow') ? '' : list.split(':')
    .filter((name) => may(name) && !forbidden.has(`protocol.${name}.allow`)).join(':'));
  if (typeof own === 'string') {
    out.GIT_ALLOW_PROTOCOL = narrowed(own, (name) => typeof theirs !== 'string' || theirs.split(':').includes(name));
  } else if (typeof theirs === 'string') {
    out.GIT_ALLOW_PROTOCOL = narrowed(theirs, (name) => HARMLESS_PROTOCOLS.includes(name));
  }
  return out;
}

/**
 * The environment of the one push made after the lane's settings passed {@link laneSettingsRefusal}: the
 * `credentialPins: false` form, so the account's own helper signs in, from the account's own home. What the caller
 * had restricted stays restricted. `home` is for tests.
 */
export function launcherPushEnv(env = process.env, { home } = {}) {
  const out = laneGitHardeningEnv(scrubInheritedGitEnv(env), { credentialPins: false, home });
  if (env.GIT_NO_LAZY_FETCH === undefined) delete out.GIT_NO_LAZY_FETCH;
  return keepCallerRestrictions(out, env);
}

/** Lane settings a launcher refuses on top of {@link riskyLaneConfig}: programs a diff runs, and a second remote a
 *  missing object would be fetched from. {@link laneSettingsRefusal} adds a demand for signatures. */
const LAUNCHER_REFUSED_KEY_RE = /^(diff\.external|diff\..*\.(command|textconv)|push\.recursesubmodules|push\.followtags|submodule\.recurse|fetch\.recursesubmodules)$/is;
const PROMISOR_KEY_RE = /^remote\.[^\n]+\.(promisor|partialclonefilter)$/i;

/** Only the remote named exactly `origin` may supply missing objects; git keeps the case of a remote's name. */
const launcherRefusedKey = (key) => LAUNCHER_REFUSED_KEY_RE.test(key)
  || (PROMISOR_KEY_RE.test(key) && key.slice(key.indexOf('.') + 1, key.lastIndexOf('.')) !== 'origin');

/** Why a launcher may not run git in the lane that gave this {@link LANE_CONFIG_LIST_ARGS} listing, else null. Pure. */
export function laneSettingsRefusal(listOutput) {
  const parts = String(listOutput ?? '').split('\0');
  // `hidingLaneSettings` covers another work tree.
  const found = [...riskyLaneConfig(listOutput), ...hidingLaneSettings(listOutput)];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i] !== 'local' && parts[i] !== 'worktree') continue;
    const key = configKeyCandidates(parts[i + 1]).find(launcherRefusedKey);
    if (key !== undefined) found.push(key);
    // Where missing objects are fetched from: only the lane's own origin.
    const [name, value] = parts[i + 1].split('\n');
    if (/^extensions\.partialclone$/i.test(name) && value !== 'origin') found.push(name);
    // The launcher's own calls don't sign for a lane, so a lane that asks for it is refused and not passed over.
    if (/^(commit|push)\.gpgsign$/i.test(name) && !/^(false|no|off|0|)$/i.test(value ?? 'true')) found.push(name);
  }
  return found.length
    ? redactUrlCredentials(`the lane's git settings name a program or another remote, or ask for signatures (${found.join(', ')}); refusing to run git in it`)
    : null;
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

/** Is anything in the folder of the index entry `entry` (one of `ls-files --stage -z`, read as bytes)? Git goes into a
 *  nested repository only when there is. What cannot be looked at throws. */
function heldFolderFilled(dir, entry) {
  const at = Buffer.concat([Buffer.from(`${dir}/`), Buffer.from(entry.slice(entry.indexOf('\t') + 1), 'latin1')]);
  try { return readdirSync(at).length > 0; } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false;
    throw e;
  }
}

/** Is an index entry of this mode a nested repository? Git looks only at the type bits. */
export const isRepositoryMode = (mode) => (mode & 0o170000) === 0o160000;
/** Is it a folded folder, which can stand for anything under it? */
const isFolderMode = (mode) => (mode & 0o170000) === 0o040000;

/** Does this index, read entry by entry as git reads it, name plain files and links only, and carry only extensions git
 *  may skip (a capital first letter)? Anything that does not read exactly so is a no. */
function namesOnlyFiles(index) {
  const end = index.length - 20;
  if (end < 12 || index.toString('latin1', 0, 4) !== 'DIRC' || ![2, 3].includes(index.readUInt32BE(4))) return false;
  let at = 12;
  for (let left = index.readUInt32BE(8); left > 0; left -= 1) {
    if (at + 64 > end) return false;
    const mode = index.readUInt32BE(at + 24);
    if (isRepositoryMode(mode) || isFolderMode(mode)) return false;
    const flags = index.readUInt16BE(at + 60);
    const name = at + (flags & 0x4000 ? 64 : 62);
    const length = flags & 0x0fff;
    if (length === 0x0fff || index.indexOf(0, name) !== name + length) return false;
    at += (name - at + length + 8) & ~7;
  }
  while (at < end) {
    if (at + 8 > end || index[at] < 0x41 || index[at] > 0x5a) return false;
    at += 8 + index.readUInt32BE(at + 4);
  }
  return at === end;
}

/**
 * True only when the index of the clone at `dir` surely names no nested repository, so no listing is needed. The bytes
 * only ever say "none": everything else is left to git's own listing. That is a split or sparse index, one packed the
 * fourth way, a `.git` that is not a folder, no index, one that is not a regular file, or one that changed while read.
 * @param {string} dir
 * @param {{read?: (fd: number) => Buffer}} [options]
 */
export function surelyHoldsNoRepository(dir, { read = readFileSync } = {}) {
  try {
    // Opened without waiting, so that a pipe put in the index's place cannot hold the caller. All is asked of this handle.
    const fd = openSync(join(dir, '.git', 'index'), constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const before = fstatSync(fd);
      if (!before.isFile()) return false;
      // An index over this size is not read into memory; git's own listing reads it.
      if (before.size > 64 * 1024 * 1024) return false;
      const index = read(fd);
      const after = fstatSync(fd);
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || index.length !== before.size) return false;
      return namesOnlyFiles(index);
    } finally { closeSync(fd); }
  } catch { return false; }
}

/**
 * Why the index of the clone at `dir` rules out working on it: `nested` when it holds a repository, `unreadable` when
 * that cannot be told for sure (a folded folder entry, an index that is not a regular file, no answer in time),
 * `broken` when git itself cannot read the clone (the repair of a damaged clone moves it aside), else `null`. Only the
 * clone's own index is listed, which runs nothing the clone names.
 * @param {string} dir
 * @param {Record<string,string|undefined>} env
 * @param {{timeoutMs?: number}} [options]
 * @returns {'nested'|'unreadable'|'broken'|null}
 */
export function nestedRepositoryState(dir, env, { timeoutMs = 30000 } = {}) {
  if (surelyHoldsNoRepository(dir)) return null;
  const read = {
    cwd: dir, env: laneGitHardeningEnv(scrubGitLocationEnv(env)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeoutMs, killSignal: 'SIGKILL',
  };
  try {
    // The output limit is written at each call, so that a source scan can see it.
    const index = execFileSync('git', ['rev-parse', '--git-path', 'index'], { ...read, maxBuffer: 1024 * 1024 }).replace(/\n$/, '');
    // Git would wait for ever on anything else.
    if (statSync(resolve(dir, index), { throwIfNoEntry: false })?.isFile() === false) return 'unreadable';
    // `--sparse` lists a folded folder as one entry; without it git would open the folder's tree.
    const entries = execFileSync('git', ['ls-files', '--stage', '--sparse', '-z'], { ...read, encoding: 'latin1', maxBuffer: 256 * 1024 * 1024 }).split('\0');
    if (entries.some((entry) => isRepositoryMode(parseInt(entry, 8)) && heldFolderFilled(dir, entry))) return 'nested';
    return entries.some((entry) => isFolderMode(parseInt(entry, 8))) ? 'unreadable' : null;
  } catch (e) {
    return e.code !== 'ETIMEDOUT' && typeof e.status === 'number' ? 'broken' : 'unreadable';
  }
}

/** What a caller says about a clone that {@link nestedRepositoryState} rules out, or `null`. */
export function nestedRepositoryReason(state) {
  if (state === 'nested') return 'a nested repository is held as a gitlink';
  return state === 'unreadable' ? 'its index cannot be read for nested repositories' : null;
}

/**
 * Do the clone's own settings put its work tree somewhere else than `dir`? A git call there would read and report that
 * other folder under this lane's name. `listing` is the output of the {@link LANE_CONFIG_LIST_ARGS} call.
 * Missing settings evidence also refuses the read.
 * @param {string} dir
 * @param {string|null|undefined} listing
 * @param {{run?: typeof execFileSync}} [options]
 */
export function workTreeElsewhere(dir, listing, { run = execFileSync } = {}) {
  if (typeof listing !== 'string') return true;
  const parts = listing.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i] !== 'local' && parts[i] !== 'worktree') continue;
    const cut = parts[i + 1].indexOf('\n');
    if (!/^core\.worktree$/i.test(cut < 0 ? parts[i + 1] : parts[i + 1].slice(0, cut))) continue;
    try {
      if (cut < 0) return true;
      // Let the filesystem follow each component before processing '..', just as Git does.
      // join/resolve and non-native realpath normalize first and lose that ordering.
      const value = parts[i + 1].slice(cut + 1);
      let path = value;
      if (!isAbsolute(value)) {
        // A .git pointer file names a separate Git directory, including a linked worktree's private directory.
        const gitDir = run('git', ['rev-parse', '--absolute-git-dir'], {
          cwd: dir, env: laneGitHardeningEnv(scrubGitLocationEnv(process.env)), encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, maxBuffer: 1024 * 1024,
        }).replace(/\n$/, '');
        if (!isAbsolute(gitDir)) return true;
        path = `${gitDir}/${value}`;
      }
      if (realpathSync.native(path) !== realpathSync.native(dir)) return true;
    } catch { return true; }
  }
  return false;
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
export function laneEnvWithoutOwnFilters(dir, given) {
  // `GIT_CONFIG` would make the settings read below list another file than the lane's.
  const env = { ...given };
  delete env.GIT_CONFIG;
  // A lane with a nested repository has no status that can be trusted: what is unsaved in there is not listed.
  const nested = nestedRepositoryReason(nestedRepositoryState(dir, env));
  if (nested) throw new Error(`the lane is kept: ${nested}`);
  // The words of LANE_CONFIG_LIST_ARGS, written out so that a source scan can read the command.
  const listing = execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'],
    { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
  // Git would read and report another folder under this lane's name.
  if (workTreeElsewhere(dir, listing)) throw new Error('the lane is kept: its work tree is another folder');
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

const WORK_TREE_READS = new Set(['status', 'diff', 'diff-index', 'diff-files']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace']);

/** Switches of `status` and `diff` that are whole in one word: no value of theirs can follow as a word of its own. */
const VALUELESS_SWITCH_RE = /^(--[\w-]+=.*|--(porcelain|cached|staged|name-only|name-status|quiet|exit-code|stat|numstat|shortstat|raw|binary|text|short|full-index|no-ext-diff|no-textconv|no-renames|no-color|verbose|stage)|-[zpqr])$/s;

/** Options of `diff` that always take the next word as their value, whatever it looks like. */
const DIFF_VALUE_NEXT_RE = /^(-[GSOIl]|--(output|find-object|line-prefix|src-prefix|dst-prefix|word-diff-regex|diff-filter|anchored|skip-to|rotate-to|inter-hunk-context|diff-algorithm|ws-error-highlight))$/;

/**
 * The arguments of a git call in a lane, with the switch that keeps a `status` or `diff` from going into the files of a
 * repository nested in the lane, so that nothing that repository names is run. `dirty` still reports a nested entry that
 * was added, removed or moved to another commit. The switch on the command line wins over every setting. Other commands
 * come back unchanged, and a second pass changes nothing. Pure.
 * @param {string[]} args
 */
export function laneReadArgs(args) {
  let at = 0;
  while (at < args.length && String(args[at]).startsWith('-')) at += GIT_OPTIONS_WITH_VALUE.has(args[at]) ? 2 : 1;
  if (!WORK_TREE_READS.has(args[at])) return [...args];
  const rest = [];
  let next = at + 1;
  while (next < args.length && args[next] !== '--') {
    const word = args[next++];
    if (!String(word).startsWith('--ignore-submodules')) rest.push(word);
    // The value of an option stays, also one that reads like the switch or like the end of the options.
    if (args[at] !== 'status' && DIFF_VALUE_NEXT_RE.test(String(word)) && next < args.length) rest.push(args[next++]);
  }
  const tail = args.slice(next);
  // After the leading switches that take no separate value, so that the call reads as before. Any other word, an
  // option with its value, `--end-of-options`, a revision or a path, stays behind the switch.
  let first = rest.findIndex((word) => !VALUELESS_SWITCH_RE.test(String(word)));
  if (first < 0) first = rest.length;
  return [...args.slice(0, at + 1), ...rest.slice(0, first), '--ignore-submodules=dirty', ...rest.slice(first), ...tail];
}

/** The environment for a `git status` of a clone read from outside it. A folder without its own `.git` is not a clone
 *  and is read with `env` as given. Throws like {@link laneEnvWithoutOwnFilters}. */
export function laneStatusEnv(dir, env) {
  return existsSync(join(dir, '.git')) ? laneEnvWithoutOwnFilters(dir, env) : env;
}

/**
 * The argument rewrites a lane-config driver cannot be neutralized without: a `git diff` never runs `diff.external` or a
 * textconv, and a `git hash-object` never runs a clean filter. Both leave the output of the name/hash forms the gate reads
 * unchanged. A `git diff`/`git status` still applies a clean FILTER to worktree content — see {@link laneFilterDrivers}.
 * Returns a new array. Pure.
 * @param {string[]} args
 */
export function hardenLaneGitArgs(args) {
  const a = laneReadArgs(args);
  if (a[0] === 'diff') return ['diff', ...['--no-ext-diff', '--no-textconv'].filter((f) => !a.includes(f)), ...a.slice(1)];
  if (a[0] === 'hash-object') return ['hash-object', ...(a.includes('--no-filters') ? [] : ['--no-filters']), ...a.slice(1)];
  return a;
}

/** Lane-local config keys that name a command, proxy, remote rewrite or credential source and are NOT pinned inert
 *  (a pin to a fixed value would break legitimate auth). A lane whose local/worktree scope defines one is refused
 *  BEFORE the agent runs and again before the push — a baseline an earlier agent poisoned is not trusted. Pure. */
export const RISKY_LANE_CONFIG_RE = /^(credential\..*|core\.(askpass|gitproxy|editor)|merge\..*\.(driver|recursive)|gpg\..*|trailer\..*\.(cmd|command)|gc\.recentobjectshook|http\..*|https\..*|url\..*\.(insteadof|pushinsteadof)|protocol\..*|remote\..*\.(pushurl|proxy|receivepack|uploadpack|vcs)|include\.path|includeif\..+|filter\..+|alias\..+|hook\..+)$/is;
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
    const url = candidates.find(c => /^remote\..*\.url$/is.test(c));
    if (url !== undefined && !SAFE_REMOTE_URL_RE.test(parts[i + 1].slice(url.length + 1))) found.push(url);
    // `<format>://<path>` puts the refs in another repository: every ref write lands there. A bare format is never
    // flagged: the scrub unsets flagged keys, and unsetting a real reftable lane's format would hide all its refs.
    const refStorage = candidates.find(c => /^extensions\.refstorage$/i.test(c));
    if (refStorage !== undefined && parts[i + 1].slice(refStorage.length + 1).includes('://')) found.push(refStorage);
  }
  return found;
}


/** Settings a fetch acts on: a program it names, or another address it sends the fetch to. */
const FETCH_STEERING_KEY_RE = /^((filter|hook)\..*|core\.gitproxy|gc\.recentobjectshook|url\..*\.(insteadof|pushinsteadof))$/is;

/** What a lane's own settings may hold: what git, gh and the pool tools write into one, with a commit identity, branch
 *  tracking, submodule addresses and the lane's other remotes. */
const LANE_OWN_KEY_RE = /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|hookspath|commitgraph|sparsecheckout|sparsecheckoutcone)|index\.sparse|extensions\.(objectformat|compatobjectformat|worktreeconfig|relativeworktrees|refstorage)|gc\.auto|(fetch|transfer)\.unpacklimit|lfs\.repositoryformatversion|user\..+|branch\..+\.(remote|merge|rebase|description|gh-merge-base|vscode-merge-base)|submodule\.(active|.+\.(url|active))|remote\.(?!origin\.).+\.[^.]+|remote\.origin\.(url|fetch|tagopt|prune|promisor|partialclonefilter|followremotehead|gh-resolved))$/is;
/** Settings that {@link hidingLaneSettings} judges. They stay in place, so that the lane keeps being refused. */
const LANE_HIDING_KEY_RE = /^(core\.(worktree|excludesfile)|diff\.ignoresubmodules|submodule\..+\.ignore)$/is;

/** The lane's own entries of a listing, as `{scope, key, value}`. */
function ownSettings(listOutput) {
  const parts = String(listOutput ?? '').split('\0');
  const found = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i] !== 'local' && parts[i] !== 'worktree') continue;
    const cut = parts[i + 1].indexOf('\n');
    found.push({ scope: parts[i], key: cut < 0 ? parts[i + 1] : parts[i + 1].slice(0, cut), value: cut < 0 ? '' : parts[i + 1].slice(cut + 1), bare: cut < 0 });
  }
  return found;
}

/** Taken out whatever they say, as are the {@link RISKY_LANE_CONFIG_RE} names: each can run something, send git
 *  elsewhere, or keep a change or a bad object from being seen. */
const TAKE_OUT_KEY_RE = /^(core\.(sshcommand|fsmonitor|pager|alternaterefscommand|attributesfile|checkstat|ignorestat|autocrlf|eol)|init\.templatedir|(pager|difftool|mergetool|guitool|browser|man|sendemail|instaweb)\..+|tar\..+\.command|lfs\.(url|pushurl|customtransfer\..+|extension\..+)|diff\.(external|submodule|.+\.(command|textconv))|sequence\.editor|interactive\.difffilter|uploadpack\.packobjectshook|submodule\.(recurse|.+\.update)|extensions\.partialclone|(fetch|transfer)\.bundleuri|fetch\.(recursesubmodules|all)|gc\.repackfilter(to)?|remote\.(pushdefault|origin\.(push|mirror))|checkout\.defaultremote|push\.pushoption|branch\..+\.pushremote|((fetch|receive)\.)?fsck\.skiplist)$/is;
/** Taken out only when the value loosens a check or a protection. A key without a value reads as `true`. */
const OFF = /^(false|no|off|0|)$/i;
const LOOSENING = [
  [/^((fetch|transfer|receive)\.fsckobjects|core\.(protecthfs|protectntfs|safecrlf|fsyncobjectfiles|warnambiguousrefs|trustctime|checkroundtripencoding)|receive\.(denynonfastforwards|denydeletes|maxinputsize|certnonceseed)|merge\.verifysignatures|extensions\.preciousobjects|gc\.cruftpacks|clean\.requireforce|(pull|merge)\.ff|(commit|tag|push)\.gpgsign|tag\.forcesignannotated|push\.(useforceifincludes|recursesubmodules)|status\.showuntrackedfiles)$/i, OFF],
  [/^receive\.deny(currentbranch|deletecurrent)$/i, /^(false|no|off|0|ignore|warn|updateinstead)$/i],
  [/^((fetch|receive)\.)?fsck\.[^.]+$/i, /^ignore$/i],
  [/^apply\.whitespace$/i, /^nowarn$/i], [/^transfer\.credentialsinurl$/i, /^allow$/i], [/^rebase\.missingcommitscheck$/i, /^ignore$/i],
  // Only a list that names nothing to keep safe: `none` empties what stands before it, so `none,all` is the strictest.
  [/^core\.fsync$/i, /^(?!.*(^|[\s,])(?!none($|[\s,]))[a-z])/i], [/^core\.fsyncmethod$/i, /^writeout-only$/i],
  // Where a plain push goes.
  [/^push\.default$/i, /^(?!nothing$)/],
  // What git's clean-up drops: everything now, or a clean-up switched on.
  [/^gc\.((.+\.)?reflogexpire(unreachable)?|pruneexpire|worktreepruneexpire|rerere(un)?resolved)$/is, /^(now|all|0(\D.*)?)$/i],
  [/^(maintenance\.auto|fetch\.prune(tags)?)$/i, /^(true|yes|on|[1-9]\d*)$/i],
];
/** A branch may track the pool's origin or the lane itself; another remote would be where a plain push goes. */
const isForeignBranchRemote = ({ key, value }) => /^branch\..+\.remote$/is.test(key) && value !== 'origin' && value !== '.';
/** The pool installs this relative hooks path; a previous holder's other hooks must not survive hand-out. */
const isForeignHooksPath = ({ key, value }) => /^core\.hookspath$/i.test(key) && value !== '.githooks';

const isTakenOut = (setting) => {
  const { key, value, bare } = setting;
  return isForeignBranchRemote(setting) || isForeignHooksPath(setting) || TAKE_OUT_KEY_RE.test(key) || RISKY_LANE_CONFIG_RE.test(key)
    || LOOSENING.some(([name, word]) => name.test(key) && word.test(bare ? 'true' : value));
};

/** The lane's own keys that the strict clean-up takes out (`takeOut`), and those that are on no list (`unknown`),
 *  which stay as they are. Git takes the last value of a key, so that one is judged. */
function foreignKeys(listOutput) {
  const settings = ownSettings(listOutput).filter(({ key }) => !LANE_HIDING_KEY_RE.test(key));
  const last = [...new Map(settings.map((setting) => [setting.key, setting])).values()];
  const takeOut = new Set(last.filter(isTakenOut).map(({ key }) => key));
  return { takeOut, unknown: last.map(({ key }) => key).filter((key) => !takeOut.has(key) && !LANE_OWN_KEY_RE.test(key)) };
}

/** The unknown keys of a listing, fit for a message: the first and last part of each name, never a value, and not the
 *  middle of a name, which can hold an address with a password. Pure. */
export function unknownLaneSettings(listOutput) {
  return [...new Set(foreignKeys(listOutput).unknown.map((key) => {
    const parts = key.split('.');
    return parts.length > 2 ? `${parts[0]}.*.${parts.at(-1)}` : key;
  }))];
}

/** A format of the refs that names a place, or that git does not write itself, can put them in another repository. */
const isForeignRefStore = ({ key, value }) => /^extensions\.refstorage$/i.test(key) && !/^(files|reftable)$/.test(value);

/** Does the listing still name a filter, a hook, a setting that steers a fetch, a ref store elsewhere, or any setting
 *  that does not belong in a lane's own settings? Pure. */
export function namesLanePrograms(listOutput) {
  const { takeOut, unknown } = foreignKeys(listOutput);
  return laneFilterDrivers(listOutput).length > 0 || riskyLaneConfig(listOutput).some((key) => FETCH_STEERING_KEY_RE.test(key))
    || takeOut.size > 0 || unknown.length > 0 || ownSettings(listOutput).some(isForeignRefStore);
}

/** An address in a form two spellings of one repository share. Only on github.com are the https, ssh and
 *  `user@host:path` forms one repository; elsewhere they can differ (`host:path` starts in the account's own folder,
 *  `ssh://host/path` at the root), so such an address matches only itself. A local path is resolved against `base`. */
function repositoryOf(url, base) {
  // As git holds it: a blank at either end is part of a folder's name.
  const text = String(url).replace(/\/+$/, '');
  // A host holds no `?`, `#`, backslash or blank; an address with one of them there matches only itself.
  const web = /^(https?|ssh|git):\/\/(?:[^@/?#\\\s]*@)?([^/?#\\\s]+)\/+(.*)$/i.exec(text);
  const short = !web && /^(?:[^@/:]+@)?([^/:]{2,}):(?!\/\/)\/*(.*)$/.exec(text);
  if (web || short) {
    const [host, path] = web ? [web[2], web[3]] : [short[1], short[2]];
    // http and git carry no proof of who answers, so they match only themselves too.
    const github = host.toLowerCase() === 'github.com' && (!web || /^(https|ssh)$/i.test(web[1]));
    return github ? `github.com/${path.replace(/\.git$/i, '')}` : `only ${text}`;
  }
  // With a host or a `%`, git reads a `file://` address its own way, so it matches only itself. So does `~`.
  if (/^file:\/\/(?!\/[^%]*$)/i.test(text) || text.startsWith('~')) return text;
  const local = text.replace(/^file:\/\//i, '');
  // As the system reads it, which is how git does: `..` after a link goes on from where the link leads.
  const path = isAbsolute(local) ? local : `${base}/${local}`;
  try { return realpathSync.native(path); } catch { return path; }
}

/** A git read in a neutral folder, in the environment of the fetch itself, so the same global settings are read. */
const neutralGit = (args) => execFileSync('git', laneReadArgs(args), {
  cwd: tmpdir(), env: laneGitHardeningEnv(scrubGitLocationEnv(process.env)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000, maxBuffer: 1024 * 1024,
});

/** `url` as git will use it: the account's `insteadOf` rewrites applied, with no transfer. null when git does not say. */
function rewritten(url) {
  try { return neutralGit(['ls-remote', '--get-url', '--', url]).replace(/\n$/, '') || url; } catch { return null; }
}

/** Does a setting of the account rewrite addresses? git ends with 1 when none does; any other failure counts as yes. */
function accountRewrites() {
  try { neutralGit(['config', '--get-regexp', '^url\\..*\\.insteadof$']); return true; } catch (e) { return e?.status !== 1; }
}

/** What the pool's `origin` stands for: `address` is written into a lane, `target` is what git reaches with it. This
 *  is the one place a relative path of the pool's is resolved, also one that an `insteadOf` rewrite gives: from the
 *  caller's folder, as the clone reads it, and written out in full. null when git does not say. */
function poolOrigin(origin) {
  const effective = rewritten(origin);
  if (effective === null) return null;
  if (/^[^/]*:/.test(effective) || isAbsolute(effective)) return { address: origin, target: effective };
  const path = repositoryOf(effective, process.cwd());
  return { address: path, target: path };
}

/** Does a fetch of `url`, set in the lane at `dir`, reach another repository than the pool's `origin`? A fetch reads a
 *  relative path from the lane, the pool's own is read from the caller's folder. `rewrites` says that a setting rewrites
 *  addresses; without one, both are read as written. */
function otherRepository(url, { dir, origin, rewrites }) {
  const own = rewrites ? rewritten(url) : url;
  const pool = rewrites ? poolOrigin(origin)?.target : origin;
  return own === null || pool === undefined || repositoryOf(own, dir) !== repositoryOf(pool, process.cwd());
}

/**
 * What of origin the lane at `dir` does not have as the pool wants it. `address` is wrong when the lane has none of its
 * own, or any that names another repository than `origin`. `mapping` is wrong when its fetch lines are not exactly
 * `fetchLines`. It asks for what must be there, not only for what must not.
 */
export function originDrift(listOutput, { dir, origin, fetchLines }) {
  const settings = ownSettings(listOutput);
  // Git lists the section and the last part in lower case; the name between them keeps its case, and `ORIGIN` is another remote.
  const values = (name) => settings.filter(({ key }) => key === name).map(({ value }) => value);
  const urls = values('remote.origin.url');
  const lines = values('remote.origin.fetch');
  const rewrites = urls.length > 0 && accountRewrites();
  return {
    address: !urls.length || urls.some((url) => otherRepository(url, { dir, origin, rewrites })),
    mapping: lines.length !== fetchLines.length || !fetchLines.every((line) => lines.includes(line)),
  };
}

/** The address to write into a lane for the pool's `origin`: as a clone of the pool would have it. */
export function poolAddress(origin) {
  return poolOrigin(origin)?.address ?? origin;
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
      || (/^(diff\.ignoresubmodules|submodule\..*\.ignore)$/is.test(key) && !/^none$/i.test(value))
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
  run = (args, opts) => execFileSync('git', laneReadArgs(args), { ...opts, encoding: 'utf8', env: laneGitHardeningEnv(scrubGitRepoEnv(process.env)), timeout: 30000, maxBuffer: 16 * 1024 * 1024 }),
  log = () => {},
  onConfig = () => {},
  // Also take out what a lane must not hold, for a caller about to fetch or hand the lane out.
  strict = false,
} = {}) {
  const removed = [], kept = [];
  const opts = { cwd: dir };
  let listed = false, listError;
  try {
    const output = String(run([...LANE_CONFIG_LIST_ARGS], opts));
    listed = true;
    onConfig(output);
    const parts = output.split('\0');
    const sections = new Set(), foreign = strict ? foreignKeys(output).takeOut : new Set();
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const scope = parts[i], entry = parts[i + 1];
      const [risky] = riskyLaneConfig(`${scope}\0${entry}\0`);
      const [other] = ownSettings(`${scope}\0${entry}\0`).filter(({ key: name }) => foreign.has(name));
      const key = risky ?? other?.key;
      if (!key) continue;
      let remote = /^remote\.(.+)\.[^.]+$/is.exec(key);
      // A single key of `origin` that is to go can go; the section itself always stays.
      if (remote?.[1] === 'origin') {
        if (!other) { kept.push(key); continue; }
        remote = null;
      }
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
  } catch (e) {
    if (!listed) listError = e;
    kept.push(`config list failed (${String(e?.message ?? e).split('\n')[0]})`);
  }
  if (removed.length || kept.length) {
    try {
      // Keys stay raw in the returned lists (callers act on them); every report of them is redacted.
      log(redactUrlCredentials(`${basename(dir)}: scrubbed unsafe git config keys (${removed.join(', ')}) before hand-out${kept.length ? `; kept (${kept.join(', ')})` : ''}`));
    } catch { /* diagnostics must not interrupt acquisition */ }
  }
  return listError ? { removed, kept, listError } : { removed, kept };
}

/** Did a git call fail because of the machine (no answer in time, killed, not started), not because of what git read?
 *  Only git's own exit status speaks for what it read. Pure. */
export function failedForTheHost(e) {
  return !!e && (e.code === 'ETIMEDOUT' || typeof e.status !== 'number');
}
