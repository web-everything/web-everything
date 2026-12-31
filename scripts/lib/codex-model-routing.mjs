/**
 * Single source for Codex model AND effort per task kind. Re-ratified by the operator 2026-10-12:
 * supersedes #3635's "one model, vary effort"; its probe-based evidence remains history.
 * Operator update 2026-10-13: fix/heal use Sol high with an Astra high pre-launch retry;
 * documentation and card filing use Sol medium.
 * Operator-supplied published benchmarks: Sol ~75% DeepSWE v1.1 at ~1/5 Astra cost (Vellum,
 * DataCamp, Emergent GPT-6.1 Sol); Astra ~74–75%, but Terminal-Bench Science 68% vs Sol 57%;
 * Luna ~64–67% at ~$0.22/task (tosea, aicatchup GPT-6 Luna). No in-house graduation probe:
 * operator judged its cost too high. Every launch still names both axes explicitly.
 * Every Codex call site shares this source: three literal copies let a re-ratification land on
 * one and miss the others. It lives in scripts/lib/, not the CLI: a library must not import an executable.
 *
 * #3635 history (superseded 2026-10-12): ratified 2026-09-11.
 * Fork 1: every Codex invocation names its model explicitly, never the CLI implicit default —
 * STILL IN FORCE, now for model AND effort. Forks 2/3: one model (gpt-6-astra), vary effort only,
 * chosen on 89 logged runs across 8 models — SUPERSEDED by the per-task route.
 * Effort movement was mixed; on Astra, low == medium on that probe.
 */
import { isAbsolute, resolve } from 'node:path';
import { readBotLogins } from './github-app-identity.mjs';

/**
 * IDENTITY, not a clamp: codex-judge-spawn's old clamp to `high` silently downgraded explicit levels.
 * Supported levels are per MODEL — see CODEX_MODEL_CATALOGUE, validated separately.
 */
export const CODEX_EFFORT_MAP = Object.freeze({
  low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max', ultra: 'ultra',
});

/** Registry/probation/dispatch identity and explicit strong rung; no longer every launch's default. */
export const CODEX_MODEL = 'gpt-6-astra';

/**
 * A Codex start that takes these runs without web search and connected apps. They go right after `exec`.
 * `--strict-config` makes Codex stop, with a failed exit, on a setting it does not know. The last entries keep a run
 * to what its own arguments set; sign-in still works.
 */
export const CODEX_OUTSIDE_ACCESS_OFF = Object.freeze([
  '--strict-config', '-c', 'web_search="disabled"',
  ...['apps', 'plugins', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation']
    .flatMap((feature) => ['--disable', feature]),
  '--ignore-user-config', '-c', 'mcp_servers={}',
]);

/** A value that Codex reads as a value: text that does not start like an option. */
const isOperand = (value) => typeof value === 'string' && value !== '' && !value.startsWith('-');

/** PURE. Refuse a path or a name that would be read as an option. The message never repeats the value. */
export function assertCodexOperand(value, what) {
  if (!isOperand(value)) throw new TypeError(`codex start: \`${what}\` must not start with a dash; Codex was not started`);
  return value;
}

/** What a caller may add to `codex exec`. Bare words first, then each option that takes a value, with the check on it. */
const CALLER_FLAGS = new Set(['--json', '--skip-git-repo-check', '--ephemeral']);
const LIST_FLAGS = new Set(['--strict-config', '--ignore-user-config']);
const CALLER_OPTIONS = Object.freeze({
  '-m': isOperand, '--model': isOperand, '-o': isOperand, '--output-last-message': isOperand, '--output-schema': isOperand,
  '-s': (value) => value === 'read-only' || value === 'workspace-write',
  '-c': (value) => Object.keys(CODEX_EFFORT_MAP).some((effort) => value === `model_reasoning_effort=${effort}`),
});

/**
 * Codex's other subcommands of `exec`. Of those a start takes `resume` only, so these are refused as a bare word, save
 * after `resume` and its id or after `--`.
 */
const REFUSED_SUBCOMMANDS = new Set(['review', 'fork', 'help']);

/**
 * PURE. The one check for arguments a caller hands to `codex exec`, after the shared list: they may not undo or widen
 * it. Only what is written above passes, in the spelling written there, plus prompts, `resume` with its id, and
 * anything after `--`. Returns the arguments without the flags the list already holds. A refusal gives the position
 * only, never the text.
 */
export function checkedCodexExecArgs(args) {
  const out = [];
  const refuse = (i) => { throw new TypeError(`codex start: argument ${i + 1} after \`exec\` is not one a start takes; Codex was not started`); };
  const bareWords = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (typeof arg !== 'string') refuse(i);
    if (arg === '--') return [...out, ...args.slice(i)];
    if (LIST_FLAGS.has(arg)) continue;
    if (Object.hasOwn(CALLER_OPTIONS, arg)) {
      if (!CALLER_OPTIONS[arg](args[i + 1])) refuse(i);
      out.push(arg, args[++i]);
    } else if (arg === '-' || !arg.startsWith('-')) {
      if (REFUSED_SUBCOMMANDS.has(arg) && !(bareWords[0] === 'resume' && bareWords.length > 1)) refuse(i);
      bareWords.push(arg);
      out.push(arg);
    } else if (CALLER_FLAGS.has(arg)) out.push(arg);
    else refuse(i);
  }
  return out;
}

/** Settings every start gives git inside a run. A caller's own `GIT_CONFIG_*` variables are never taken over. */
const GIT_PINS = [['core.fsmonitor', 'false'], ['commit.gpgSign', 'false'], ['core.attributesFile', '/dev/null']];
const pinnedSettingsEnv = (pins) => Object.freeze(Object.fromEntries([
  ['GIT_CONFIG_COUNT', String(pins.length)],
  ...pins.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]]),
  ['GIT_NO_REPLACE_OBJECTS', '1'],
]));
export const CODEX_GIT_PINS_ENV = pinnedSettingsEnv(GIT_PINS);
/**
 * The same with the repository's hooks off, for the direct task only (card 4674). Every other start keeps the hooks the
 * work folder is set up with.
 */
export const CODEX_DIRECT_GIT_PINS_ENV = pinnedSettingsEnv([['core.hooksPath', '/dev/null'], ...GIT_PINS]);

/**
 * Names that make a tool stricter, with the only values they are handed on with. The one table for every start;
 * read it through `envValueToHandOn`. A name with no value here is never handed on: the preferences file would count
 * as the operator's own, and the hook call sets the origin itself (and an address can hold a sign-in).
 */
export const STRICT_ENV_VALUES = Object.freeze({
  WE_OVERLAY_NO_PR: ['refuse'], WE_GITHUB_AUTH: ['app'], WE_GH_AUTH_PERSONAL_FALLBACK: ['refuse'],
  WE_DISPATCH_SUPERVISION_ENFORCE: ['1', 'true', 'on'],
  WE_ORCHESTRATOR_SESSION: ['1', 'true'], WE_POC_BRANCH_SYNC: ['0'],
  WE_LANE_HOLD: ['enforce'], WE_LANE_AHEAD_EQUIVALENCE: ['every'],
  WE_JUDGE_ACTOR: ['judge:r10'], WE_JUDGE_ACTOR_ENABLED: ['true'],
  WE_PLATFORM_PREFERENCES_FILE: [], WE_GUARD_ORIGIN: [],
  // It can hold App settings. A parent's `none` reaches the child as a bot list: see `pinnedBotLoginsEnv`.
  WE_DELIVERY_IDENTITY: [],
});

/**
 * The built-in values the names below are compared with. Written out here, not taken from their readers, so that no
 * setting changes what counts as strict; a test fails when they no longer match the ones the readers use. The bot names
 * are our bot accounts, without `[bot]`.
 */
export const STRICT_ENV_LIMITS = Object.freeze({
  laneHoldMinutes: 150,
  operatorLogins: Object.freeze(['chalbert']),
  botLogins: Object.freeze(['web-everything', 'plateau-worker', 'plateau-reviewer', 'plateau-ledger', 'plateau-observer', 'plateau-merger']),
});

/**
 * A list of logins, cut to our own accounts. All ours: the value as it is, so the child reads what its caller reads.
 * Else our entries as written, or `nobody`: what the list's reader takes for a list with no account in it. By default
 * `,`. A cut list is never '', which stands for the default list.
 */
function ownLogins(value, isOurs, nobody = ',') {
  const entries = String(value).split(',').map((s) => s.trim()).filter(Boolean);
  const ours = entries.filter((entry) => isOurs(entry.toLowerCase()));
  return ours.length === entries.length ? value : ours.join(',') || nobody;
}
/** Our own bot accounts, with or without `[bot]`. */
const isOurBot = (login) => STRICT_ENV_LIMITS.botLogins.includes(login.replace(/\[bot\]$/, ''));
/** Names whose strict values are not a fixed list. Each gives the value to hand on, or `undefined`. */
const STRICT_ENV_TESTS = Object.freeze({
  // A hold at least as long as the built-in one.
  WE_LANE_HOLD_MINUTES: (value) => (Number(value) >= STRICT_ENV_LIMITS.laneHoldMinutes ? value : undefined),
  // No account beyond the built-in one. A list with no login in it trusts nobody, and the child must read the same.
  // Set at all, it also switches the delegation off.
  WE_OPERATOR_LOGINS: (value) => ownLogins(value, (login) => STRICT_ENV_LIMITS.operatorLogins.includes(login)),
  // No bot beyond our own.
  WE_AUTOMATION_LOGINS: (value) => ownLogins(value, isOurBot),
  // The same, for the list read when the one above is unset or empty. Its reader drops empty entries and takes a list
  // of none for the built-in one, so here nobody is a login that no account can have: it starts with a dash.
  WE_DELIVERY_BOT_LOGINS: (value) => ownLogins(value, isOurBot, '-nobody'),
});

/**
 * Variables a guard reads to decide, on top of the ones in the table above that every start lists by itself. Every
 * start gets them, so a check in the child decides as it would for the caller; where a value could make a check looser,
 * the tables above hold it back. A test reads the guards and fails on a name that nobody has placed.
 */
export const CHECK_ENV_NAMES = Object.freeze([
  'WE_DISPATCH_KIND', 'WE_ORCHESTRATOR_SESSION', 'DELIVERY_SESSION', 'OPERATION_COMPLETIONS_DIR',
  'OPERATION_DELIVERY_REPORTS_DIR', 'WE_COORDINATION_ROOT', 'WE_DAEMON_OVERLAY_DIR',
  'WE_AUTOMATION_LOGINS', 'WE_OPERATOR_LOGINS','WE_JUDGE_ACTOR','WE_JUDGE_ACTOR_ENABLED',
  'WE_LANE_HOLD', 'WE_LANE_HOLD_MINUTES', 'WE_LANE_AHEAD_EQUIVALENCE', 'WE_POC_BRANCH_SYNC',
  'WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS', 'WE_DELIVERY_BOT_LOGINS',
]);
/** Names that hold a folder. The child may work elsewhere, so a relative one is handed on as an absolute path. */
const FOLDER_ENV_NAMES = Object.freeze([
  'OPERATION_COMPLETIONS_DIR', 'OPERATION_DELIVERY_REPORTS_DIR', 'WE_COORDINATION_ROOT', 'WE_DAEMON_OVERLAY_DIR',
  'WE_OPERATIONS_DIR',
]);
/**
 * The value to hand on for a name, or `undefined` to leave it behind. A name from the table is compared after
 * trimming and lower-casing and goes as the plain strict value; any other value is left behind, so the reader falls
 * back to its own setting. The supervision switch's reader stops on a value it does not know, so such a value goes
 * on as it is. A relative folder is taken from `cwd`, the work folder of the process that starts the child, after
 * trimming as its readers do; an empty or blank one stands for the default and goes on as it is.
 */
export function envValueToHandOn(name, value, cwd = process.cwd()) {
  if (value === undefined) return value;
  if (FOLDER_ENV_NAMES.includes(name)) {
    const folder = String(value).trim();
    return !folder || isAbsolute(folder) ? value : resolve(cwd, folder);
  }
  if (Object.hasOwn(STRICT_ENV_TESTS, name)) return STRICT_ENV_TESTS[name](value);
  if (!Object.hasOwn(STRICT_ENV_VALUES, name)) return value;
  const plain = String(value).trim().toLowerCase();
  if (STRICT_ENV_VALUES[name].includes(plain)) return plain;
  return name === 'WE_DISPATCH_SUPERVISION_ENFORCE' && !['', '0', 'false', 'off'].includes(plain) ? value : undefined;
}

const pinnedToNoRoleApps = (env) => String(env?.WE_DELIVERY_IDENTITY ?? '').trim().toLowerCase() === 'none';

/**
 * A parent with `WE_DELIVERY_IDENTITY=none` reads no role bots, and the child would read them again. So a parent with no
 * bot list of its own in the environment hands on the one it reads itself, a configured list included, cut to our bots
 * as the table above cuts a list it does have. `process.env` counts too, as it does for the reader of the real settings.
 */
export function pinnedBotLoginsEnv(env, { read } = {}) {
  if (!pinnedToNoRoleApps(env) && !pinnedToNoRoleApps(process.env)) return {};
  if (String(env.WE_DELIVERY_BOT_LOGINS ?? '').split(',').some((s) => s.trim())) return {};
  const own = readBotLogins({ env: { ...env, WE_DELIVERY_IDENTITY: 'none' }, ...(read ? { read } : {}) });
  // Judged entry by entry, before joining: the child splits at commas, so an entry with one would become two.
  return { WE_DELIVERY_BOT_LOGINS: own.filter(isOurBot).join(',') || '-nobody' };
}

/** The variables a Codex start gets from its caller. Anything else is left behind. */
export const CODEX_START_ENV_ALLOWLIST = Object.freeze([
  'HOME', 'PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'TERM', 'USER', 'LOGNAME', 'SHELL',
  'CODEX_HOME', 'CODEX_JOBS_DIR', 'NODE_OPTIONS', 'DIFF_COVERAGE_BASE', 'LANE_POOL_ROOT', 'GIT_INDEX_FILE',
  'GIT_LITERAL_PATHSPECS', 'DEVELOPER_DIR', 'WE_CODEX_SHIM_DIR', 'WE_CODEX_TRANSCRIPT_CHECK_MODE',
  'WE_HEAVY_ADMISSION_HELD',
  // A name that makes a tool stricter is never dropped.
  'WE_CONVEYOR_WORKER', 'WE_GH_DAEMON_CALLER', 'XPC_SERVICE_NAME', 'WE_GH_AUTH_PERSONAL_FALLBACK', 'WE_GITHUB_APP_ROLE',
  'WE_OVERLAY_NO_PR', 'WE_GITHUB_AUTH', 'WE_DISPATCH_SUPERVISION_ENFORCE', 'GH_CALLER',
  'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CODEX_THREAD_ID',
  'CLAUDE_CONFIG_DIR', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME',
  ...CHECK_ENV_NAMES,
]);

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Anywhere in the name; then as a whole part between underscores; then as the ending. The two agent variables last.
const NEVER_PASSED = /TOKEN|SECRET|PASSWORD|CREDENTIAL|KEY|(^|_)(PASSWD|AUTH|PAT)(_|$)|_URL$|^SSH_AUTH_SOCK$|^SSH_AGENT_PID$/i;
const PASS_ENV_MAX = 20;
// Our own hold names, which a probation run adds to the list itself: they don't count against the caller's allowance.
const OWN_PASS_NAMES = Object.freeze(['WE_HEAVY_SESSION', 'WE_HEAVY_DISPATCH_KIND', 'WE_HEAVY_RUN_ID']);

/**
 * The listed variables, plus `also` (what one kind of start needs on top), plus the further names the caller puts
 * in `WE_CODEX_PASS_ENV` (commas between them). A name that may never pass, or a list that is not one of names, refuses
 * the start. An entry that is not a name is not repeated in the message, since it could be a value put there by mistake.
 * Not pure: for a caller pinned to no role Apps the bot list is read from the settings, and a pin in `process.env`
 * counts too (`pinnedBotLoginsEnv`).
 */
export function codexStartEnv(env = process.env, also = [], { directTask = false } = {}) {
  const extra = String(env.WE_CODEX_PASS_ENV ?? '').split(',').map((name) => name.trim()).filter(Boolean);
  const refuse = (why) => { throw new TypeError(`codex start: WE_CODEX_PASS_ENV ${why}; Codex was not started`); };
  if (extra.filter((name) => !OWN_PASS_NAMES.includes(name)).length > PASS_ENV_MAX) refuse(`holds more than ${PASS_ENV_MAX} names`);
  extra.forEach((name, i) => {
    if (!ENV_NAME.test(name)) refuse(`entry ${i + 1} is not a variable name`);
    if (NEVER_PASSED.test(name)) refuse(`entry ${i + 1} is a name that is never passed on`);
  });
  const names = [...CODEX_START_ENV_ALLOWLIST, ...also, ...extra.filter((name) => name !== 'WE_CODEX_PASS_ENV')];
  // The strict table holds also when WE_CODEX_PASS_ENV asks for the name.
  const handedOn = names.map((name) => [name, envValueToHandOn(name, env[name])]);
  const kept = handedOn.filter(([name, value]) => value !== undefined && !name.startsWith('GIT_CONFIG'));
  const pins = directTask ? CODEX_DIRECT_GIT_PINS_ENV : CODEX_GIT_PINS_ENV;
  return { ...Object.fromEntries(kept), ...pinnedBotLoginsEnv(env), ...pins };
}

/** Backward-compatible caller effort rungs. Explicit effort takes precedence over tier. */
export const CODEX_TIER_EFFORT = Object.freeze({ haiku: 'low', sonnet: 'medium', opus: 'high' });

/** Explicit effort wins over tier; neither selects the sonnet rung (`medium`). Throws on unknown effort/tier. */
export function resolveCodexEffort({ tier, effort } = {}) {
  if (effort !== undefined) {
    if (!Object.hasOwn(CODEX_EFFORT_MAP, effort)) {
      throw new TypeError(`codex-direct-task: \`effort\` must be one of ${Object.keys(CODEX_EFFORT_MAP).join('|')}, got ${JSON.stringify(effort)}`);
    }
    return effort;
  }
  if (tier !== undefined) {
    // `Object.hasOwn`, not a truthiness test on the lookup: a bare object literal still inherits
    // `constructor`/`toString`, so `CODEX_TIER_EFFORT['constructor']` is truthy and would sail through.
    const mapped = Object.hasOwn(CODEX_TIER_EFFORT, tier) ? CODEX_TIER_EFFORT[tier] : undefined;
    if (!mapped) {
      throw new TypeError(`codex-direct-task: \`tier\` must be one of ${Object.keys(CODEX_TIER_EFFORT).join('|')}, got ${JSON.stringify(tier)}`);
    }
    return mapped;
  }
  return CODEX_TIER_EFFORT.sonnet;
}

/** Validate and trim a non-empty model operand; reject flag-shaped strings. */
export function assertCodexModel(model, who = 'codex-model-routing') {
  // A dash-leading model would be parsed by Codex as a flag, silently changing the command.
  if (typeof model !== 'string' || !model.trim() || model.trim().startsWith('-')) {
    throw new TypeError(`${who}: \`model\` must be a plain non-empty string, got ${JSON.stringify(model)}`);
  }
  return model.trim();
}

// CLI 0.162.1 catalogue, 2026-10-12; gpt-6.3-astra added from CLI 0.177.4 on 2026-12-15.
const ALL_EFFORTS = Object.freeze(Object.keys(CODEX_EFFORT_MAP));
const THROUGH_MAX = Object.freeze(ALL_EFFORTS.slice(0, -1));
export const CODEX_MODEL_CATALOGUE = Object.freeze({
  'gpt-6.1-sol': ALL_EFFORTS,
  'gpt-6.1-terra': ALL_EFFORTS, // R140 one-week trial; CLI 0.162.1 lists low..ultra
  'gpt-6-astra': ALL_EFFORTS,
  'gpt-6.3-astra': ALL_EFFORTS,
  'gpt-6-sol': ALL_EFFORTS,
  'gpt-6-luna': THROUGH_MAX,
  'gpt-5.6-sol': ALL_EFFORTS,
  'gpt-5.6-terra': ALL_EFFORTS,
  'gpt-5.6-luna': THROUGH_MAX,
  'gpt-5.5': Object.freeze(ALL_EFFORTS.slice(0, 4)),
  'gpt-reserve': THROUGH_MAX,
  'codex-auto-review': THROUGH_MAX,
});

export const CODEX_TASK_KINDS = Object.freeze([
  'prepare', 'prepare-complex', 'takeover', 'design', 'fix', 'ci-heal', 'build',
  'worker', 'trivial', 'review', 'review-mandatory', 'doc-fix', 'prevention-card', 'prepare-card',
]);

// Follow-up: shared taskTier (kind → tier → per-vendor model+effort for Claude AND Codex).
// Keep this flat kind → { model, effort } vocabulary so that projection can replace it.
export const CODEX_MODEL_BY_TASK_DEFAULT = Object.freeze(Object.fromEntries([
  ['prepare', 'gpt-6-astra', 'medium'],
  ['prepare-complex', 'gpt-6-astra', 'high'],
  ['takeover', 'gpt-6-astra', 'high'],
  ['design', 'gpt-6-astra', 'high'],
  ...['fix', 'ci-heal'].map(kind => [kind, 'gpt-6.1-sol', 'high', Object.freeze([Object.freeze({ model: 'gpt-6-astra', effort: 'high' })])]),
  ...['build', 'worker', 'review', 'doc-fix', 'prevention-card', 'prepare-card'].map(kind => [kind, 'gpt-6.1-sol', 'medium']),
  ['trivial', 'gpt-6-luna', 'low'],
  ['review-mandatory', 'gpt-6-astra', 'high'],
].map(([kind, model, effort, retry]) => [kind, Object.freeze({ model, effort, ...(retry ? { retry } : {}) })])));

const ALIASES = Object.freeze({
  stronger: 'takeover', 'stronger-model': 'takeover', card: 'prevention-card', 'card-filing': 'prevention-card',
  'card-rename': 'trivial', conflict: 'trivial', delivery: 'build', heal: 'ci-heal',
});

/** PURE: classify task complexity without touching policy or IO. */
export function classifyCodexTask({ kind = 'worker', size, epic, decision, care, mandatoryLens } = {}) {
  if (Object.hasOwn(ALIASES, kind)) kind = ALIASES[kind];
  if (!CODEX_TASK_KINDS.includes(kind)) {
    throw new TypeError(`Unknown Codex task kind ${JSON.stringify(kind)}; allowed kinds: ${CODEX_TASK_KINDS.join('|')}`);
  }
  const elevated = care === 'elevated' || care === 'high';
  if (kind === 'prepare' && (size >= 8 || epic || decision || elevated)) return 'prepare-complex';
  if (kind === 'review' && mandatoryLens && elevated) return 'review-mandatory';
  return kind;
}

/** PURE: unknown caller-pinned slugs defer entitlement to Codex, but never accept unknown effort words. */
export function codexModelSupportsEffort(model, effort) {
  return Object.hasOwn(CODEX_EFFORT_MAP, effort)
    && (!Object.hasOwn(CODEX_MODEL_CATALOGUE, model) || CODEX_MODEL_CATALOGUE[model].includes(effort));
}

// Observed rollout rate_limits.limit_id (Astra runs): 'codex', recorded for these families.
// The catalogue exposes NO per-model bucket field; this is observed attribution, not entitlement metadata.
// Slugs with no observation stay null; launchers can report their own rollout's actual value.
export const CODEX_USAGE_BUCKETS = Object.freeze(Object.fromEntries(
  Object.keys(CODEX_MODEL_CATALOGUE).map(slug => [slug, /^gpt-(6[.-]|5\.6-)/.test(slug) ? 'codex' : null]),
));

/** PURE: last rollout token_count bucket and primary usage, or null when absent. */
export function parseRolloutUsageBucket(jsonlText) {
  let last = null;
  for (const line of String(jsonlText ?? '').split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.type !== 'event_msg' || event.payload?.type !== 'token_count') continue;
    const limits = event.payload.rate_limits;
    if (typeof limits?.limit_id === 'string' && limits.limit_id) {
      last = { limit_id: limits.limit_id, used_percent: limits.primary?.used_percent ?? null };
    }
  }
  return last;
}

/** PURE: one operator audit line, including both independent policy sources. */
export function formatCodexRouteLine(route) {
  return `codex-route · kind=${route.kind} model=${route.model} (${route.sources.model}) effort=${route.effort} (${route.sources.effort}) bucket=${route.bucket}`;
}

/** Always emit per launch (no once-per-process deduplication). Logging must never break a launch. */
export function logCodexRoute(route, { log = l => console.error(l) } = {}) {
  try { log(formatCodexRouteLine(route)); } catch { /* best-effort audit sink */ }
}
