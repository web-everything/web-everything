/**
 * A check must not decide more loosely inside a Codex run. This reads the guards and what they load directly, and fails
 * on a variable that is neither handed on to starts nor written down below with why not.
 *
 * A name is found when it is read as `env.NAME` or `env['NAME']`, taken out of `env` by name, or written as a quoted
 * word that starts with `WE_`, `OPERATION_` or `DELIVERY_` (a table of names, a name handed to a helper) or that stands
 * in a constant with ENV in its name.
 *
 * It cannot see: a name put together at run time; a name with another start that sits in a table or goes to a helper;
 * a file two or more imports away that is not listed below; `.githooks` and `scripts/codex-shims`. It also says only
 * that a name is placed. That a loose value of it stays behind is checked beside each start.
 */
// @repo-scanning-test scope=full: reads the guards and what they load (see scripts/lib/repo-scan-tests.mjs)
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CODEX_START_ENV_ALLOWLIST, STRICT_ENV_LIMITS, codexStartEnv, envValueToHandOn } from '../lib/codex-model-routing.mjs';
import { CODEX_SPAWN_ENV_ALLOWLIST } from '../lib/codex-judge-spawn.mjs';
import { BUILT_IN_LANE_HOLD_SETTINGS } from '../lib/lane-lease.mjs';
import { SOURCE_OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { OUR_ACCOUNTS } from '../lib/github-app-identity.mjs';
import { resolveGitIdentityPlaceholders } from '../lib/git-identity.mjs';
import { resolveCoordinationRoot } from '../operations/coordination-root.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Each guard, and the further files a guard's decision is read in. A new `scripts/guard-*.mjs` is picked up by itself. */
const GUARDS = [
  ...readdirSync(join(ROOT, 'scripts')).filter((name) => /^guard-.*\.mjs$/.test(name)).map((name) => `scripts/${name}`),
  'scripts/backlog-guard.mjs', 'scripts/hooks/run-pinned-guard.mjs',
  'scripts/lib/daemon-host-guard.mjs', 'scripts/lib/pr-comment-read-guard.mjs',
];
const ALSO = [
  'scripts/operations/coordination-root.mjs', 'scripts/lib/marker-authorship.mjs', 'scripts/lib/policy-cascade.mjs',
  'scripts/conveyor/fix-procedure.mjs', 'scripts/lib/git-identity.mjs', 'scripts/lib/lane-lease.mjs',
];
/** Further readers whose direct imports are read too: what they decide comes partly from there. */
const WITH_IMPORTS = ['scripts/lib/marker-authorship.mjs'];

/** Read by a guard or beside one, and not handed on. */
const NOT_HANDED_ON = {
  'set by the person or session for itself': ['MAIN_SESSION_BUILD_OK', 'WE_FULL_SUITE_OK', 'LANE_GUARD_OFF', 'MAIN_PUSH_OK', 'PROTOTYPE_TRACKER_PUSH_OK'],
  'belongs to the session that holds it; a check is no looser without it': ['WE_FIX_WHO', 'WE_FIX_TOKEN', 'WE_DAEMON_LEGACY_OWNER_VALUES'],
  'set again by the hook launcher on each call': ['WE_HOOK_ROOT', 'WE_GUARD_ORIGIN'],
  'would count as the operator\'s own settings': ['WE_PLATFORM_PREFERENCES_FILE'],
  'says where or how something is written down, and decides nothing': ['WE_FULL_SUITE_ESCAPE_LOG', 'WE_POLICY_CASCADE_LOG', 'BACKLOG_TZ'],
  'only shortens a wait': ['WE_GUARD_LOCK_WAIT_MS'],
  'for another operating system': ['USERPROFILE'],
  'card numbering, not a check on what a run may do': ['WE_CARD_NUMBERING_MODE', 'WE_CARD_LEDGER_AUTH', 'WE_CARD_LEDGER_SHADOW'],
  'sign-in setup of the GitHub App: a start gets none of it': ['WE_GITHUB_APP_ID', 'WE_GITHUB_APP_INSTALLATION_ID', 'WE_GITHUB_APP_PRIVATE_KEY_PATH', 'WE_GITHUB_APP_KEY_DIR'],
  'can name further Apps and bot logins, and also chooses who signs in': ['WE_DELIVERY_IDENTITY'],
};

const IMPORT = /(?:^|\n)\s*(?:import|export)\b[^;'"]*?from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
const READS = [
  /(?:process\.env|\benv)\??\.([A-Z][A-Z0-9_]+)\b/g,
  /(?:process\.env|\benv)\??\.?\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\]/g,
  /[A-Z0-9_]*ENV[A-Z0-9_]*\s*=\s*['"]([A-Z][A-Z0-9_]+)['"]/g,
  /['"]((?:WE|OPERATION|DELIVERY)_[A-Z0-9_]*[A-Z0-9])['"]/g,
];
const TAKEN_OUT = /\{([^{}]*)\}\s*=\s*(?:process\.env|env)\b/g;

/** Every variable name one source text names. */
function namesIn(text) {
  const found = READS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
  for (const [, inside] of text.matchAll(TAKEN_OUT)) {
    found.push(...inside.split(',').map((part) => part.split(/[:=]/)[0].trim()).filter((name) => /^[A-Z][A-Z0-9_]+$/.test(name)));
  }
  return found;
}

const source = (file) => readFileSync(join(ROOT, file), 'utf8');
function scanned() {
  const files = new Set([...GUARDS, ...ALSO]);
  for (const file of [...GUARDS, ...WITH_IMPORTS]) {
    for (const match of source(file).matchAll(IMPORT)) {
      const loaded = relative(ROOT, join(ROOT, dirname(file), match[1] || match[2]));
      if (existsSync(join(ROOT, loaded))) files.add(loaded);
    }
  }
  return [...files];
}
function variablesRead() {
  const names = new Map();
  for (const file of scanned()) for (const name of namesIn(source(file))) names.set(name, file);
  return names;
}

describe('every variable a guard reads reaches the child', () => {
  // The suite pins the identity to `none`, which gives a start the pinned bot list; these rows are about a caller that
  // is not pinned. The pinned caller is in `../lib/__tests__/codex-model-routing.test.mjs`.
  beforeEach(() => vi.stubEnv('WE_DELIVERY_IDENTITY', ''));
  afterEach(() => vi.unstubAllEnvs());
  const read = variablesRead();
  const left = Object.values(NOT_HANDED_ON).flat();

  it('finds the guards and what they read', () => {
    expect(GUARDS).toContain('scripts/guard-bash.mjs');
    for (const name of ['WE_DISPATCH_KIND', 'WE_CONVEYOR_WORKER', 'WE_COORDINATION_ROOT']) expect([...read.keys()], name).toContain(name);
    // These stand only in a table, or are only handed to a helper.
    for (const name of ['WE_LANE_HOLD', 'WE_LANE_HOLD_MINUTES', 'WE_LANE_AHEAD_EQUIVALENCE', 'WE_AUTOMATION_LOGINS']) {
      expect([...read.keys()], name).toContain(name);
    }
    // Read only in a file that a listed reader imports.
    expect([...read.keys()]).toContain('WE_DELIVERY_BOT_LOGINS');
  });

  it.each([
    ['a table of names', "const TABLE = Object.freeze({ mode: 'WE_MADE_UP_IN_A_TABLE' });", 'WE_MADE_UP_IN_A_TABLE'],
    ['a name handed to a helper', "const list = readList('WE_MADE_UP_FOR_A_HELPER', []);", 'WE_MADE_UP_FOR_A_HELPER'],
    ['a name taken out of env', 'const { MADE_UP_TAKEN_OUT: taken } = process.env;', 'MADE_UP_TAKEN_OUT'],
    ['a plain read', 'if (process.env.MADE_UP_PLAIN) stop();', 'MADE_UP_PLAIN'],
    ['a read by key', "if (env['MADE_UP_BY_KEY']) stop();", 'MADE_UP_BY_KEY'],
  ])('%s is found, and as a name nobody placed it would turn the check red', (_how, text, name) => {
    expect(namesIn(text)).toContain(name);
    expect([...CODEX_START_ENV_ALLOWLIST, ...left]).not.toContain(name);
  });

  it.each([['build and worker starts', CODEX_START_ENV_ALLOWLIST], ['judge starts', CODEX_SPAWN_ENV_ALLOWLIST]])(
    '%s: each is handed on, or written down with why not', (_starts, list) => {
      const missing = [...read].filter(([name]) => !list.includes(name) && !left.includes(name));
      // A judge runs no commands, so it has no clone pool to find.
      const judgeOnly = list === CODEX_SPAWN_ENV_ALLOWLIST ? ['LANE_POOL_ROOT'] : [];
      expect(missing.filter(([name]) => !judgeOnly.includes(name)).map(([name, file]) => `${name} (${file})`)).toEqual([]);
    });

  it('the values written out beside the lists are the ones the readers use', () => {
    expect(STRICT_ENV_LIMITS.laneHoldMinutes).toBe(BUILT_IN_LANE_HOLD_SETTINGS.holdMinutes);
    expect(STRICT_ENV_LIMITS.operatorLogins).toEqual([...SOURCE_OPERATOR_LOGINS]);
  });

  it('the child trusts the same operator accounts as its caller, also when that is nobody', () => {
    const read = (value) => execFileSync(process.execPath, ['--input-type=module', '-e',
      `import { OPERATOR_LOGINS } from ${JSON.stringify(pathToFileURL(join(ROOT, 'scripts/lib/marker-authorship.mjs')).href)};`
      + 'process.stdout.write(JSON.stringify(OPERATOR_LOGINS));'],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, WE_OPERATOR_LOGINS: value } });
    for (const value of ['', ' , ', '  ', 'chalbert', 'Chalbert, ']) {
      expect(read(envValueToHandOn('WE_OPERATOR_LOGINS', value)), JSON.stringify(value)).toBe(read(value));
    }
    expect(read(' , ')).toBe('[]');
    expect(envValueToHandOn('WE_OPERATOR_LOGINS', 'chalbert,somebody')).toBe('chalbert');
  });

  const botList = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { AUTOMATION_LOGINS } from ${JSON.stringify(pathToFileURL(join(ROOT, 'scripts/lib/marker-authorship.mjs')).href)};`
    + 'process.stdout.write(JSON.stringify(AUTOMATION_LOGINS));'],
  { encoding: 'utf8', env, timeout: 5000, maxBuffer: 16 * 1024 }));

  it.each(['plateau-reviewer[bot]', '', ',', 'Plateau-Reviewer[Bot], web-everything'])('the child reads the same bot list as its caller for %j', (value) => {
    const parent = { PATH: process.env.PATH, HOME: process.env.HOME, WE_AUTOMATION_LOGINS: value };
    const child = codexStartEnv(parent);
    expect(child.WE_AUTOMATION_LOGINS).toBe(value);
    expect(botList(child)).toEqual(botList(parent));
  });

  it.each([
    ['web-everything, made-up-bot ,plateau-reviewer[bot]', 'web-everything,plateau-reviewer[bot]'],
    ['chalbert,Plateau-Merger', 'Plateau-Merger'],
    ['made-up-bot', ','],
  ])('the child reads the list its caller reads, cut to our own bots: %j', (value, handed) => {
    const parent = { PATH: process.env.PATH, HOME: process.env.HOME, WE_AUTOMATION_LOGINS: value };
    const child = codexStartEnv(parent);
    expect(child.WE_AUTOMATION_LOGINS).toBe(handed);
    const ours = OUR_ACCOUNTS.filter((a) => a.type === 'Bot').flatMap((a) => [a.login, `${a.login}[bot]`]);
    expect(botList(child)).toEqual(botList(parent).filter((login) => ours.includes(login)));
  });

  it.each([['149', undefined], ['150', '150'], ['151', '151'], ['300', '300']])('a lane hold of %s minutes reaches the child as %s', (value, handed) => {
    expect(codexStartEnv({ WE_LANE_HOLD_MINUTES: value }).WE_LANE_HOLD_MINUTES).toBe(handed);
  });

  it.each(['made-up-name', 'made-up@made-up.example', '@made-up.example', ''])('the child resolves the same placeholder list as its caller for %j', (value) => {
    const parent = { WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS: value };
    const child = codexStartEnv(parent);
    expect(child.WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS).toBe(value);
    const list = (env) => {
      const { names, emails, emailDomains } = resolveGitIdentityPlaceholders({ env, readSettings: () => ({ settings: {} }) });
      return { names, emails, emailDomains };
    };
    expect(list(child)).toEqual(list(parent));
  });

  it.each(['made-up-name', 'made-up@made-up.example', '@made-up.example'])('%j in one category leaves every configured placeholder of the child refused', (value) => {
    const settings = { gitIdentityPlaceholders: { extraNames: ['configured name'], extraEmails: ['ci@configured.io'], extraEmailDomains: ['configured.lan'] } };
    const child = codexStartEnv({ WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS: value });
    const { names, emails, emailDomains } = resolveGitIdentityPlaceholders({ env: child, readSettings: () => ({ settings }) });
    expect(names).toContain('configured name');
    expect(emails).toContain('ci@configured.io');
    expect(emailDomains).toContain('configured.lan');
  });

  /** Our own bot logins, both spellings. */
  const OUR_BOTS = OUR_ACCOUNTS.filter((a) => a.type === 'Bot').flatMap((a) => [a.login, `${a.login}[bot]`]);
  const ours = (logins) => logins.filter((login) => OUR_BOTS.includes(login)).sort();
  const BOT_VALUES = [undefined, '', ' , ', 'made-up-bot', 'plateau-reviewer[bot]', 'web-everything, made-up-bot'];

  it.each(BOT_VALUES.flatMap((automation) => BOT_VALUES.map((delivery) => [automation, delivery])))(
    'the child trusts the bots its caller trusts, never more: WE_AUTOMATION_LOGINS %j, WE_DELIVERY_BOT_LOGINS %j', (automation, delivery) => {
      const parent = { PATH: process.env.PATH, HOME: process.env.HOME,
        ...(automation === undefined ? {} : { WE_AUTOMATION_LOGINS: automation }),
        ...(delivery === undefined ? {} : { WE_DELIVERY_BOT_LOGINS: delivery }) };
      const before = botList(parent);
      const after = botList(codexStartEnv(parent));
      expect(ours(after)).toEqual(ours(before));
      // Anything else the child lists is nobody: a login cannot start with a dash.
      expect(after.filter((login) => !OUR_BOTS.includes(login) && !login.startsWith('-'))).toEqual([]);
    });

  it.each([
    ['made-up-bot', '-nobody'], ['made-up-bot,other-made-up[bot]', '-nobody'], ['web-everything, made-up-bot', 'web-everything'],
    ['', ''], [' , ', ' , '], ['Plateau-Reviewer[Bot]', 'Plateau-Reviewer[Bot]'], ['-nobody', '-nobody'],
    ['web-everything made-up-bot', '-nobody'], ['web-everything,,made up,plateau-merger', 'web-everything,plateau-merger'],
  ])('a delivery bot list %j reaches the child as %j, also from a child to its own child', (value, handed) => {
    const child = codexStartEnv({ WE_DELIVERY_BOT_LOGINS: value });
    expect(child.WE_DELIVERY_BOT_LOGINS).toBe(handed);
    expect(codexStartEnv(child).WE_DELIVERY_BOT_LOGINS).toBe(handed);
  });

  const FOLDER_NAMES = ['OPERATION_COMPLETIONS_DIR', 'OPERATION_DELIVERY_REPORTS_DIR', 'WE_COORDINATION_ROOT', 'WE_DAEMON_OVERLAY_DIR', 'WE_OPERATIONS_DIR'];

  it.each([
    ['made-up/folder', resolve('made-up/folder')], ['  made-up  ', resolve('made-up')], ['~/x', resolve('~/x')],
    ['', ''], ['   ', '   '], ['/made-up/folder', '/made-up/folder'], [' /made-up/folder ', ' /made-up/folder '],
  ])('a folder written %j reaches the child as %j', (value, handed) => {
    for (const name of FOLDER_NAMES) {
      expect(codexStartEnv({ [name]: value }, ['WE_OPERATIONS_DIR'])[name], name).toBe(handed);
      expect(codexStartEnv({ [name]: value, WE_CODEX_PASS_ENV: name })[name], `${name}, asked for`).toBe(handed);
    }
  });

  it('a relative folder is taken from the work folder of the process that starts Codex', () => {
    for (const name of FOLDER_NAMES) expect(envValueToHandOn(name, 'made-up', '/made-up/work'), name).toBe('/made-up/work/made-up');
  });

  it('a child in another work folder reads the folder its caller reads', () => {
    const parent = { PATH: process.env.PATH, HOME: process.env.HOME, WE_COORDINATION_ROOT: ' made-up/coordination ' };
    const other = mkdtempSync(join(tmpdir(), 'made-up-work-'));
    try {
      const seen = execFileSync(process.execPath, ['--input-type=module', '-e',
        `import { resolveCoordinationRoot } from ${JSON.stringify(pathToFileURL(join(ROOT, 'scripts/operations/coordination-root.mjs')).href)};`
        + 'process.stdout.write(resolveCoordinationRoot());'],
      { cwd: other, encoding: 'utf8', env: codexStartEnv(parent), timeout: 5000 });
      expect(seen).toBe(resolveCoordinationRoot({ env: parent }));
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('the bot names written out beside the lists are our bot accounts, taken with and without [bot]', () => {
    const bots = OUR_ACCOUNTS.filter((a) => a.type === 'Bot').map((a) => a.login);
    expect(STRICT_ENV_LIMITS.botLogins).toEqual(bots);
    for (const login of bots.flatMap((bot) => [bot, `${bot}[bot]`])) {
      expect(envValueToHandOn('WE_AUTOMATION_LOGINS', login), login).toBe(login);
    }
  });

  it.each([
    [undefined, ['chalbert'], true, false],
    ['', ['chalbert'], true, true],
    [' , ', [], false, true],
    [',,,', [], false, true],
    ['  ', [], false, true],
    ['\t\r\n\u2028\u00a0, ', [], false, true],
    ['Chalbert, ', ['chalbert'], true, true],
  ])('a Codex start preserves marker trust for operator list %j', (value, logins, trusted, overridden) => {
    const parent = { PATH: process.env.PATH, HOME: process.env.HOME,
      ...(value === undefined ? {} : { WE_OPERATOR_LOGINS: value }) };
    const child = codexStartEnv(parent);
    const read = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
      `import { OPERATOR_LOGINS, OPERATOR_LOGINS_ENV_OVERRIDDEN, isTrustedMarkerAuthor } from ${JSON.stringify(pathToFileURL(join(ROOT, 'scripts/lib/marker-authorship.mjs')).href)};`
      + 'process.stdout.write(JSON.stringify({ logins: OPERATOR_LOGINS, overridden: OPERATOR_LOGINS_ENV_OVERRIDDEN,'
      + ' trusted: isTrustedMarkerAuthor({ author: { login: "chalbert" }, body: "cleared-human" }) }));'],
    { encoding: 'utf8', env, timeout: 5000, maxBuffer: 16 * 1024 }));
    const expected = { logins, trusted, overridden };
    expect(read(parent)).toEqual(expected);
    expect(read(child)).toEqual(expected);
    expect(child.WE_OPERATOR_LOGINS).toBe(value);
    expect(Object.hasOwn(child, 'WE_OPERATOR_LOGINS')).toBe(overridden);
  });

  it('a name written down as not handed on is on no list', () => {
    expect(left.filter((name) => CODEX_START_ENV_ALLOWLIST.includes(name) || CODEX_SPAWN_ENV_ALLOWLIST.includes(name))).toEqual([]);
  });
});
