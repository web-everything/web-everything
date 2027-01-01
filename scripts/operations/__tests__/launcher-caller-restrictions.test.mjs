/**
 * What every launcher keeps of its caller's git settings: what makes git stricter, and nothing else. One table over
 * all the places that build an environment for git. Real git, made-up repositories.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { scanBundleRange } from '../../readiness/remote-git-bundle.mjs';
import { realIo as buildIo } from '../probation-build-run.mjs';
import { realIo as healIo } from '../probation-heal-run.mjs';
import { GIT_HARDENING_ENV, runCodexWorker } from '../codex-worker.mjs';
import { fallbackMinNext, withHooksDisabled } from '../../lib/queue-branch-numbering.mjs';
import { keepCallerRestrictions, LANE_CONFIG_LIST_ARGS, laneHistoryProofEnv, laneSettingsRefusal, launcherGitEnv } from '../../lib/lane-git-hardening.mjs';
import { launcherPush } from '../../lib/launcher-push-guard.mjs';
import { launcherLaneRefusal } from '../../lib/launcher-lane-check.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'caller-restrictions-'));
  // A push is asked from a repository.
  execFileSync('git', ['init', '-q', join(root, 'work')]);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

/** The environment a runner hands git: a `git` in front of the real one writes it down. */
const seenByRunner = (realIo) => {
  const bin = join(root, 'bin');
  const log = join(root, 'env');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nif [ "$1" = '-C' ]; then env -0 > '${log}'; exit 0; fi\nPATH='${process.env.PATH}' exec git "$@"\n`, { mode: 0o755 });
  realIo({ session: 's', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }).diffText(root, 'HEAD');
  return Object.fromEntries(readFileSync(log, 'utf8').split('\0').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
};

const CALLERS = [
  ['the build runner', () => seenByRunner(buildIo)],
  ['the heal runner', () => seenByRunner(healIo)],
  ['the worker', () => {
    let seen = null;
    // The first child is all that is looked at. A step that fails before any child is in the worker's result.
    const result = runCodexWorker({ cardId: '1', title: 't', doneWhen: 'd', allowed: ['a.txt'] }, {
      exec: (_cmd, _args, options) => { seen ??= options.env; throw new Error('stop here'); },
      appendRecord: () => {}, writeFile: () => {},
    });
    if (!seen) throw new Error(JSON.stringify(result));
    return seen;
  }],
  ['the numbering scope', () => withHooksDisabled(() => ({ ...process.env }))],
  ['the numbering reader', () => {
    let seen = null;
    fallbackMinNext({ cwd: root, statePath: join(root, 'state.json'), exec: (_cmd, _args, options) => { seen = options.env; return ''; } });
    return seen;
  }],
  ['the launcher', () => launcherGitEnv(process.env)],
  ['the push', () => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: process.env, home: root }).env],
];

/** The last value of each setting that the environment's numbered pairs give git. */
const settings = (env) => new Map(Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? 0) },
  (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]));
const callerSets = (pairs, vars = {}, parameters = null) => {
  vi.stubEnv('GIT_CONFIG_COUNT', String(pairs.length));
  pairs.forEach(([key, value], i) => { vi.stubEnv(`GIT_CONFIG_KEY_${i}`, key); vi.stubEnv(`GIT_CONFIG_VALUE_${i}`, value); });
  if (parameters !== null) vi.stubEnv('GIT_CONFIG_PARAMETERS', parameters);
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
};

describe.each(CALLERS)('%s', (label, environment) => {
  it('keeps what makes git stricter, from either form', () => {
    callerSets([['credential.helper', ''], ['protocol.ext.allow', 'never']], {
      GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_PROTOCOL_FROM_USER: '0', GIT_ALLOW_PROTOCOL: 'https:ssh',
    }, "'core.fsmonitor'='false' 'protocol.file.allow=never' 'protocol.git+x.allow'='never'");
    const env = environment();
    const kept = settings(env);
    expect(kept.get('credential.helper')).toBe('');
    expect(kept.get('core.fsmonitor')).toBe('false');
    for (const name of ['ext', 'file', 'git+x']) expect(kept.get(`protocol.${name}.allow`), name).toBe('never');
    expect(env).toMatchObject({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_PROTOCOL_FROM_USER: '0', GIT_ALLOW_PROTOCOL: 'https:ssh' });
    expect(env.GIT_CONFIG_PARAMETERS).toBeUndefined();
  });

  it.each([['protocol.file.allow', 'always'], ['protocol.ext.allow', 'user'], ['credential.helper', '!caller-helper'],
    ['core.fsmonitor', '/caller/monitor'], ['protocol.UPPER.allow', 'never'], ['core.sshCommand', 'caller-ssh'],
  ])('does not start where the caller would loosen git with %s=%s', (key, value) => {
    callerSets([[key, value]]);
    expect(environment).toThrow('cannot be carried on');
  });

  it('keeps only the harmless names of a protocol list', () => {
    const file = join(root, 'caller-settings');
    writeFileSync(file, '');
    callerSets([['protocol.http.allow', 'never']], { GIT_CONFIG_GLOBAL: file, GIT_ALLOW_PROTOCOL: 'ext:file:https:ssh' },
      "'protocol.https.allow'='never'");
    const env = environment();
    // Only the harmless names stay, and never one that the caller had also forbidden.
    expect(env.GIT_ALLOW_PROTOCOL).toBe('ssh');
    // The numbering places leave the caller's variables as they found them; the others name no file of the caller's.
    if (!label.includes('numbering')) expect(env.GIT_CONFIG_GLOBAL).not.toBe(file);
  });

  it('allows nothing, not everything, when none of the caller\'s protocol names is harmless', () => {
    callerSets([], { GIT_ALLOW_PROTOCOL: 'ext:file' });
    // Set and empty: git reads that as an empty list. Unset would allow every protocol.
    expect(environment().GIT_ALLOW_PROTOCOL).toBe('');
  });

  it('does not start where the caller names a helper after its sign-in reset', () => {
    callerSets([['credential.helper', ''], ['credential.helper', '!caller-helper']]);
    expect(environment).toThrow('cannot be carried on: credential.helper');
  });

  it('reads the other spellings and writes each back in one form', () => {
    callerSets([['protocol.file.allow', 'NEVER'], ['core.fsmonitor', 'Off'], ['protocol.https.allow', 'User'],
      ['credential.https://Example.invalid.helper', '']], { GIT_PROTOCOL_FROM_USER: 'false', GIT_CONFIG_GLOBAL: '' });
    const env = environment();
    const got = settings(env);
    expect(got.get('protocol.file.allow')).toBe('never');
    expect(got.get('protocol.https.allow')).toBe('never');
    expect(got.get('core.fsmonitor')).toBe('false');
    expect(got.get('credential.https://Example.invalid.helper')).toBe('');
    expect(env.GIT_PROTOCOL_FROM_USER).toBe('0');
    if (!label.includes('numbering')) expect(env.GIT_CONFIG_GLOBAL).toBe('/dev/null');
  });

  it('keeps the object checks, in front of nothing that switches them off', () => {
    callerSets([['fetch.fsckObjects', 'true'], ['transfer.fsckObjects', 'yes'], ['receive.fsckObjects', '1']]);
    const got = settings(environment());
    for (const name of ['fetch', 'transfer', 'receive']) expect(got.get(`${name}.fsckObjects`), name).toBe('true');
  });

  it('keeps a demand for signing', () => {
    callerSets([['commit.gpgsign', 'true'], ['push.gpgSign', 'if-asked']]);
    const got = settings(environment());
    // The worker's children sign nothing.
    const worker = label === 'the worker';
    expect(got.get('commit.gpgsign') ?? got.get('commit.gpgSign')).toBe(worker ? 'false' : 'true');
    expect(got.get('push.gpgSign')).toBe(worker ? undefined : 'if-asked');
  });

  it.each(['0', 'no', 'off', ''])('reads a monitor switched off as "%s"', (value) => {
    callerSets([['core.fsmonitor', value]]);
    expect(settings(environment()).get('core.fsmonitor')).toBe('false');
  });

  it.each([' 1', '+1'])('reads a count written "%s"', (count) => {
    callerSets([['protocol.file.allow', 'never']]);
    vi.stubEnv('GIT_CONFIG_COUNT', count);
    expect(settings(environment()).get('protocol.file.allow')).toBe('never');
  });

  it('reads a bare exclamation mark in a parameter', () => {
    callerSets([], {}, "'init.defaultBranch'='!true' 'protocol.file.allow'='never'");
    expect(settings(environment()).get('protocol.file.allow')).toBe('never');
  });

  it.each([
    ['a parameters text that is cut off', () => callerSets([], {}, "'protocol.file.allow'='never' 'unterminated")],
    ['a parameters text that starts with a space', () => callerSets([], {}, " 'protocol.file.allow=never'")],
    ['a count that is no number', () => vi.stubEnv('GIT_CONFIG_COUNT', 'one')],
    ['a count below nothing', () => vi.stubEnv('GIT_CONFIG_COUNT', '-1')],
    ['a missing entry', () => vi.stubEnv('GIT_CONFIG_COUNT', '1')],
    ['a parameter with a space in its key', () => callerSets([], {}, "'core .askPass'=''")],
    ...[['no section', 'nosection'], ['an empty section', '.name'], ['no variable name', 'core.'], ['a sign git takes in no section', 'co_re.name'],
      ['a variable name that starts with a figure', 'core.1name'], ['a sign git takes in no variable name', 'alias.a_b']].flatMap(([what, key]) => [
      [`a numbered pair with ${what}`, () => callerSets([[key, 'x']])],
      [`a parameter with ${what}`, () => callerSets([], {}, `'${key}'='x'`)],
    ]),
  ])('stops at %s, as git does', (_name, set) => {
    // Real git first: it stops on the same settings.
    set();
    expect(() => execFileSync('git', ['-C', join(root, 'work'), 'config', '--list'], { stdio: 'pipe' })).toThrow();
    // The numbering places read through their own fixed environment first, so only the message differs there.
    expect(environment).toThrow(label.includes('numbering') ? undefined : /the git settings in the environment cannot be read/);
  });
});

it.each(['credential.helper', 'core.askPass'])('stops at %s named with no value, as git does when it signs in', (key) => {
  const caller = { GIT_CONFIG_PARAMETERS: `'${key}'` };
  expect(() => execFileSync('git', ['-C', join(root, 'work'), 'credential', 'fill'],
    { env: { ...process.env, ...caller, GIT_TERMINAL_PROMPT: '0' }, input: 'protocol=https\nhost=example.invalid\n\n', stdio: 'pipe' })).toThrow();
  expect(() => keepCallerRestrictions({}, caller)).toThrow('the git settings in the environment cannot be read');
});

describe('a protocol list that the launcher brings itself', () => {
  it('stays when the caller has none, and only ever loses names', () => {
    expect(keepCallerRestrictions({ GIT_ALLOW_PROTOCOL: 'https:file' }, {}).GIT_ALLOW_PROTOCOL).toBe('https:file');
    expect(keepCallerRestrictions({ GIT_ALLOW_PROTOCOL: 'https:file' }, { GIT_ALLOW_PROTOCOL: 'https:ext' }).GIT_ALLOW_PROTOCOL).toBe('https');
    expect(keepCallerRestrictions({ GIT_ALLOW_PROTOCOL: 'https:file' },
      { GIT_CONFIG_PARAMETERS: "'protocol.file.allow'='never'" }).GIT_ALLOW_PROTOCOL).toBe('https');
  });
});

describe.each([['build', buildIo], ['heal', healIo]])('the %s runner in a lane', (_name, realIo) => {
  /** A made-up lane whose own settings name a monitor program that leaves a mark when it runs. */
  const lane = () => {
    const dir = join(root, 'work');
    const mark = join(root, 'monitor-ran');
    const program = join(root, 'monitor.sh');
    writeFileSync(program, `#!/bin/sh\n: > '${mark}'\n`, { mode: 0o755 });
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    git('add', 'a.txt');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
    git('config', 'core.fsmonitor', program);
    writeFileSync(join(dir, 'a.txt'), 'two\n');
    return { dir, mark, git };
  };

  it('does not start a monitor program that the lane names', () => {
    const { dir, mark, git } = lane();
    expect(realIo({ session: 's' }).diffText(dir, 'HEAD')).toContain('+two');
    expect(existsSync(mark)).toBe(false);
    // The same lane, asked without the fixed settings, does start it.
    git('status', '--porcelain');
    expect(existsSync(mark)).toBe(true);
  });
});

/** What the child that pushes is given: the fixed settings, and no reset of the account's own sign-in. */
describe('the environment of the runners\' pushing children', () => {
  const read = (log) => Object.fromEntries(readFileSync(log, 'utf8').split('\0').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  const expectPushEnv = (env) => {
    const got = settings(env);
    expect(got.get('core.fsmonitor')).toBe('false');
    expect(got.get('core.hooksPath')).toBe('/dev/null');
    expect(got.has('credential.helper')).toBe(false);
  };

  it('is what the build runner gives the child that opens the PR', () => {
    const log = join(root, 'env');
    mkdirSync(join(root, 'work', 'scripts', 'operations'), { recursive: true });
    writeFileSync(join(root, 'work', 'scripts', 'operations', 'run.mjs'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(log)}, Object.entries(process.env).map(([k, v]) => k + '=' + v).join('\\0'));\n`);
    buildIo({ session: 's' }).openPr({ lanePath: join(root, 'work'), num: '1', slug: 'x', attemptTag: '', taskType: 'bugfix' });
    expectPushEnv(read(log));
  });

  it('is what the heal runner gives its push', () => {
    const bin = join(root, 'bin');
    const log = join(root, 'env');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *' push '*) env -0 > '${log}'; exit 0;; esac\nPATH='${process.env.PATH}' exec git "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
    healIo({ session: 's', env: { ...process.env } }).push(join(root, 'work'), 'lane/x', 'abc');
    expectPushEnv(read(log));
  });
});

const inWork = (args, options = {}) => execFileSync('git', ['-C', join(root, 'work'), ...args], { stdio: 'pipe', encoding: 'utf8', ...options });

/** A repository whose one commit does not pass git's object checks. */
function faultyOrigin() {
  const dir = join(root, 'origin');
  execFileSync('git', ['init', '-q', dir]);
  const run = (args, input) => execFileSync('git', ['-C', dir, ...args], { input, encoding: 'utf8' }).trim();
  const commit = run(['hash-object', '-t', 'commit', '-w', '--literally', '--stdin'],
    `tree ${run(['mktree'], '')}\nauthor nobody\ncommitter nobody\n\nfaulty\n`);
  run(['update-ref', 'refs/heads/faulty', commit]);
  return dir;
}

describe.each(['fetch.fsckObjects', 'transfer.fsckObjects'])('a caller with %s', (key) => {
  it('has real git still check what is fetched', () => {
    const origin = faultyOrigin();
    const fetch = () => inWork(['fetch', '-q', `file://${origin}`, 'faulty'], { env: launcherGitEnv(process.env) });
    callerSets([[key, 'true']]);
    expect(fetch).toThrow(/missingEmail|fsck/);
    vi.unstubAllEnvs();
    expect(fetch).not.toThrow();
  });
});

it.each([
  ['receive.fsckObjects', 'on', 'true'], ['core.protectHFS', 'true', 'true'], ['core.protectNTFS', 'true', 'true'],
  ['user.useConfigOnly', 'yes', 'true'], ['merge.verifySignatures', 'true', 'true'], ['http.sslVerify', 'true', 'true'],
  ['http.followRedirects', 'false', 'false'], ['submodule.recurse', 'no', 'false'], ['fetch.recurseSubmodules', 'off', 'false'],
  ['transfer.bundleURI', 'false', 'false'], ['transfer.credentialsInUrl', 'die', 'die'], ['safe.bareRepository', 'explicit', 'explicit'],
])('keeps %s=%s, which makes git stricter, and not its opposite', (key, value, written) => {
  const caller = (given) => ({ GIT_CONFIG_PARAMETERS: `'${key}'='${given}'` });
  expect(settings(keepCallerRestrictions({}, caller(value))).get(key)).toBe(written);
  const opposite = { true: 'false', false: 'true', die: 'allow', explicit: 'all' }[written];
  expect(() => keepCallerRestrictions({}, caller(opposite))).toThrow('cannot be carried on');
});

/** A settings file of the caller's, holding `text`. */
const settingsFile = (text, name = 'caller-settings') => {
  const file = join(root, name);
  writeFileSync(file, text);
  return file;
};
const NO_FILE_TRANSPORT = '[protocol "file"]\n\tallow = never\n';
const NAMED = [
  ['a global settings file', (text) => ({ GIT_CONFIG_GLOBAL: settingsFile(text) })],
  ['a system settings file', (text) => ({ GIT_CONFIG_SYSTEM: settingsFile(text), GIT_CONFIG_NOSYSTEM: '0' })],
  ['a file that the named one includes', (text) => {
    settingsFile(text, 'included');
    return { GIT_CONFIG_GLOBAL: settingsFile('[include]\n\tpath = included\n') };
  }],
  ['a file behind a condition', (text) => {
    settingsFile(text, 'included');
    return { GIT_CONFIG_GLOBAL: settingsFile('[includeIf "gitdir:/nowhere/"]\n\tpath = included\n') };
  }],
];

describe.each(NAMED)('a transport forbidden only in %s', (_name, named) => {
  it.each([
    ['the launcher', (env) => launcherGitEnv(env)],
    ['the push', (env) => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root }).env],
  ])('stays forbidden for real git run by %s', (_who, environment) => {
    const bare = join(root, 'bare.git');
    execFileSync('git', ['init', '-q', '--bare', bare]);
    const reach = (env) => () => execFileSync('git', ['ls-remote', `file://${bare}`], { env: environment(env), stdio: 'pipe' });
    expect(reach(process.env)).not.toThrow();
    expect(reach({ ...process.env, ...named(NO_FILE_TRANSPORT) })).toThrow(/transport 'file' not allowed/);
  });
});

it.each([
  ['cannot be parsed', () => settingsFile('[protocol\n')],
  ['is named relative to the folder', () => 'caller-settings'],
])('stops at a named settings file that %s', (_name, file) => {
  expect(() => launcherGitEnv({ ...process.env, GIT_CONFIG_GLOBAL: file() })).toThrow('the git settings in the environment cannot be read');
});

it('reads no system settings file, named or not, where the caller switched it off', () => {
  const env = { ...process.env, GIT_CONFIG_SYSTEM: settingsFile('[protocol\n'), GIT_CONFIG_NOSYSTEM: '1' };
  expect(() => execFileSync('git', ['-C', join(root, 'work'), 'config', '--list'], { env, stdio: 'pipe' })).not.toThrow();
  expect(launcherGitEnv(env).GIT_CONFIG_NOSYSTEM).toBe('1');
});

/** Stands in for the signing program, found by name as git finds the real one. */
function signer({ fails = false } = {}) {
  const bin = join(root, 'signer');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'gpg'), fails ? '#!/bin/sh\nexit 2\n' : `#!/bin/sh
cat > /dev/null
printf '%s\\n' '-----BEGIN PGP SIGNATURE-----' made '-----END PGP SIGNATURE-----'
printf '%s\\n' '[GNUPG:] SIG_CREATED D 1 8 00 0 MADE' >&2
`, { mode: 0o755 });
  return `${bin}:${process.env.PATH}`;
}
/** An account whose own settings are `text`; its environment names no settings file. */
const account = (text, path = signer()) => {
  mkdirSync(join(root, 'home'), { recursive: true });
  writeFileSync(join(root, 'home', '.gitconfig'), text);
  return { ...process.env, PATH: path, HOME: join(root, 'home'), XDG_CONFIG_HOME: undefined, GIT_CONFIG_GLOBAL: undefined };
};
const SIGN = '[commit]\n\tgpgsign = true\n';
/** Commits with the launcher's environment and says whether the commit carries a signature. */
const signed = (caller) => {
  inWork(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'one'], { env: launcherGitEnv(caller) });
  return inWork(['cat-file', '-p', 'HEAD']).includes('gpgsig');
};

describe('a demand for signing', () => {
  it.each([
    ['the account\'s settings', () => account(SIGN)],
    ['a numbered pair', () => ({ ...account(''), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'true' })],
    ['a settings parameter', () => ({ ...account(''), GIT_CONFIG_PARAMETERS: "'commit.gpgsign'='true'" })],
    ['a settings file the caller names', () => ({ ...account(''), GIT_CONFIG_GLOBAL: settingsFile(SIGN) })],
    ['a file behind a condition', () => {
      writeFileSync(join(root, 'signing'), SIGN);
      return account(`[includeIf "gitdir:/nowhere/"]\n\tpath = ${join(root, 'signing')}\n`);
    }],
  ])('from %s holds over the pins', (_name, caller) => {
    expect(signed(caller())).toBe(true);
  });

  it('is not made by the lane\'s own settings', () => {
    inWork(['config', 'commit.gpgsign', 'true']);
    expect(signed(account(''))).toBe(false);
  });

  it.each([['commit.gpgsign', 'true'], ['commit.gpgsign', 'yes'], ['push.gpgSign', 'true'], ['push.gpgSign', 'if-asked']])(
    'by the lane (%s = %s) stops the launcher, and nothing goes out unsigned', (key, value) => {
      // A lane sits in a pool folder named for its repository.
      const lane = join(root, 'webeverything', 'lane-1');
      const inLane = (args) => execFileSync('git', args, { cwd: lane, encoding: 'utf8' });
      execFileSync('git', ['init', '-q', lane]);
      inLane(['remote', 'add', 'origin', 'https://github.com/web-everything/web-everything.git']);
      const push = () => launcherPush({ laneDir: lane, branch: 'lane/x', env: account(''), home: join(root, 'home') }).refusal ?? '';
      expect(push()).not.toMatch(/signatures/);
      inLane(['config', key, value]);
      expect(launcherLaneRefusal(lane)).toMatch(/ask for signatures \((commit|push)\.gpgsign\)/);
      expect(push()).toMatch(/ask for signatures/);
    });

  it('switched off by the lane, or asked for outside it, stops nothing', () => {
    inWork(['config', 'commit.gpgsign', 'false']);
    inWork(['config', 'push.gpgSign', 'no']);
    expect(laneSettingsRefusal(inWork(LANE_CONFIG_LIST_ARGS))).toBe(null);
  });

  it('is not withdrawn by the lane\'s own settings', () => {
    inWork(['config', 'commit.gpgsign', 'false']);
    expect(signed(account(SIGN))).toBe(true);
  });

  it('leaves the signing program to the pins', () => {
    const mark = join(root, 'lane-signer-ran');
    const program = join(root, 'lane-signer.sh');
    writeFileSync(program, `#!/bin/sh\n: > '${mark}'\nexit 1\n`, { mode: 0o755 });
    inWork(['config', 'gpg.program', program]);
    inWork(['config', 'gpg.format', 'ssh']);
    inWork(['config', 'gpg.ssh.defaultKeyCommand', program]);
    expect(signed(account(SIGN))).toBe(true);
    expect(existsSync(mark)).toBe(false);
  });

  it('stops the commit when signing fails', () => {
    expect(() => signed(account(SIGN, signer({ fails: true })))).toThrow(/failed to sign|gpg failed/);
  });

  it.each([
    ['commit.gpgsign', '[commit]\n\tgpgsign = true\n'],
    ['push.gpgSign', '[push]\n\tgpgSign = true\n'],
  ])('for %s in the account\'s settings reaches the environment of the push', (key, text) => {
    const push = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: account(text), home: join(root, 'home') });
    expect(settings(push.env).get(key)).toBe('true');
  });
});

/** A settings file's text for one `section[.address].name`. */
const settingText = (key, value) => {
  const first = key.indexOf('.'), last = key.lastIndexOf('.');
  const sub = first === last ? '' : ` "${key.slice(first + 1, last)}"`;
  return `[${key.slice(0, first)}${sub}]\n\t${key.slice(last + 1)} = ${value}\n`;
};
/** The ways a setting of the caller's, or of the account's, comes in. */
const WAYS = {
  'counted pairs': (key, value) => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: value }),
  'a parameter': (key, value) => ({ GIT_CONFIG_PARAMETERS: `'${key}'='${value}'` }),
  'a named global file': (key, value) => ({ GIT_CONFIG_GLOBAL: settingsFile(settingText(key, value)) }),
  'a named system file': (key, value) => ({ GIT_CONFIG_SYSTEM: settingsFile(settingText(key, value)), GIT_CONFIG_NOSYSTEM: '0' }),
  'a file behind a condition': (key, value) => {
    settingsFile(settingText(key, value), 'included');
    return { GIT_CONFIG_GLOBAL: settingsFile('[includeIf "gitdir:**/work/"]\n\tpath = included\n') };
  },
  'the account': (key, value) => account(settingText(key, value)),
};
const EVERY = Object.keys(WAYS);
const CALLERS_OWN = EVERY.filter((way) => way !== 'the account');
const ADDRESS = 'https://example.invalid/';
/** What real git reads for `key`, or undefined. */
const read = (key, env) => {
  try { return inWork(['config', '--get-all', key], { env }).replace(/\n$/, '').split('\n').at(-1); } catch (error) {
    if (error.status === 1) return undefined;
    throw error;
  }
};
const KEPT = 'as written';
const GONE = undefined;
const STOPS = 'the launcher does not start';

/**
 * THE TABLE. A setting that stops git or makes it stricter, the ways it comes in, what real git read of it where the
 * caller's whole environment reached git, and what real git reads now under the launcher's: `KEPT` (the strict value
 * stays), `GONE` (left out on purpose), or the value of the launcher's own pin.
 */
const TABLE = [
  // ways        key                                    value                    now
  [EVERY, 'credential.helper', '', KEPT],
  [EVERY, `credential.${ADDRESS}.helper`, '', KEPT],
  [EVERY, 'credential.protectProtocol', 'true', KEPT],
  [EVERY, 'credential.sanitizePrompt', 'true', KEPT],
  [EVERY, `credential.${ADDRESS}.protectProtocol`, 'true', KEPT],
  [EVERY, `credential.${ADDRESS}.sanitizePrompt`, 'true', KEPT],
  [EVERY, 'core.askPass', '', KEPT],
  [EVERY, 'core.fsmonitor', 'false', KEPT],
  [EVERY, 'core.protectHFS', 'true', KEPT],
  [EVERY, 'core.protectNTFS', 'true', KEPT],
  [EVERY, 'core.safecrlf', 'true', KEPT],
  [EVERY, 'protocol.allow', 'never', KEPT],
  [EVERY, 'protocol.file.allow', 'never', KEPT],
  [EVERY, 'fetch.fsckObjects', 'true', KEPT],
  [EVERY, 'transfer.fsckObjects', 'true', KEPT],
  [EVERY, 'receive.fsckObjects', 'true', KEPT],
  [EVERY, 'fsck.missingEmail', 'error', KEPT],
  [EVERY, 'fetch.fsck.missingEmail', 'error', KEPT],
  [EVERY, 'receive.fsck.missingEmail', 'error', KEPT],
  [EVERY, 'transfer.credentialsInUrl', 'die', KEPT],
  [EVERY, 'fetch.credentialsInUrl', 'die', KEPT],
  [EVERY, 'transfer.bundleURI', 'false', KEPT],
  [EVERY, 'fetch.recurseSubmodules', 'false', KEPT],
  [EVERY, 'submodule.recurse', 'false', KEPT],
  [EVERY, 'clone.rejectShallow', 'true', KEPT],
  [EVERY, 'merge.verifySignatures', 'true', KEPT],
  [EVERY, 'merge.ff', 'only', KEPT],
  [EVERY, 'pull.ff', 'only', KEPT],
  [EVERY, 'push.default', 'nothing', KEPT],
  [EVERY, 'push.followTags', 'false', KEPT],
  [EVERY, 'push.recurseSubmodules', 'check', KEPT],
  [EVERY, 'push.useForceIfIncludes', 'true', KEPT],
  [EVERY, 'commit.gpgsign', 'true', KEPT],
  [EVERY, 'push.gpgSign', 'true', KEPT],
  [EVERY, 'tag.gpgSign', 'true', KEPT],
  [EVERY, 'user.useConfigOnly', 'true', KEPT],
  [EVERY, 'safe.bareRepository', 'explicit', KEPT],
  [EVERY, 'safe.directory', '', KEPT],
  [EVERY, 'http.sslVerify', 'true', KEPT],
  [EVERY, `http.${ADDRESS}.sslVerify`, 'true', KEPT],
  [EVERY, 'http.followRedirects', 'false', KEPT],
  [EVERY, `http.${ADDRESS}.followRedirects`, 'false', KEPT],
  [EVERY, 'http.extraHeader', '', KEPT],
  [EVERY, `http.${ADDRESS}.extraHeader`, '', KEPT],
  [EVERY, 'http.pinnedPubkey', 'sha256//AAAA', KEPT],
  [EVERY, `http.${ADDRESS}.pinnedPubkey`, 'sha256//AAAA', KEPT],
  [EVERY, 'http.sslCRLFile', '/nowhere/revoked', KEPT],
  [EVERY, `http.${ADDRESS}.sslCRLFile`, '/nowhere/revoked', KEPT],
  [EVERY, 'http.sslVersion', 'tlsv1.3', KEPT],
  [EVERY, `http.${ADDRESS}.sslVersion`, 'tlsv1.3', KEPT],
  [EVERY, 'gpg.minTrustLevel', 'fully', KEPT],
  [EVERY, 'gpg.ssh.revocationFile', '/nowhere/revoked', KEPT],
  [EVERY, 'core.commitGraph', 'false', KEPT],
  [EVERY, 'gc.auto', '0', KEPT],
  // Left out: nothing about them can make git stricter or looser.
  [CALLERS_OWN, 'color.ui', 'always', GONE],
  [CALLERS_OWN, 'advice.detachedHead', 'false', GONE],
  [CALLERS_OWN, 'init.defaultBranch', 'trunk', GONE],
  [CALLERS_OWN, 'core.commitGraph', 'true', GONE],
  // Everything else stops the start: unknown keys, and known ones with a value that is not kept.
  [CALLERS_OWN, 'remote.origin.pushurl', '/nowhere', STOPS],
  [CALLERS_OWN, 'url./nowhere/.pushInsteadOf', ADDRESS, STOPS],
  [CALLERS_OWN, 'http.sslCAInfo', '/nowhere/authorities', STOPS],
  [CALLERS_OWN, `http.${ADDRESS}.sslCAInfo`, '/nowhere/authorities', STOPS],
  [CALLERS_OWN, 'http.sslCipherList', 'HIGH', STOPS],
  [CALLERS_OWN, `http.${ADDRESS}.sslCipherList`, 'HIGH', STOPS],
  [CALLERS_OWN, 'http.lowSpeedLimit', '1000', STOPS],
  [CALLERS_OWN, 'http.lowSpeedTime', '60', STOPS],
  [CALLERS_OWN, 'filter.made.required', 'true', STOPS],
  [CALLERS_OWN, 'core.symlinks', 'false', STOPS],
  [CALLERS_OWN, 'core.maxTreeDepth', '8', STOPS],
  [CALLERS_OWN, 'core.sshCommand', 'ssh -o StrictHostKeyChecking=yes', STOPS],
  [CALLERS_OWN, 'core.hooksPath', '/nowhere/hooks', STOPS],
  [CALLERS_OWN, 'http.sslVerify', 'false', STOPS],
  [CALLERS_OWN, 'protocol.file.allow', 'always', STOPS],
  [CALLERS_OWN, 'credential.helper', 'made-up', STOPS],
  [CALLERS_OWN, 'tag.gpgSign', 'false', STOPS],
  [CALLERS_OWN, 'core.safecrlf', 'warn', STOPS],
  [CALLERS_OWN, 'gc.auto', '500', STOPS],
];

const ROWS = TABLE.flatMap(([ways, key, value, now]) => ways.map((way) => [way, key, value, now]));
it.each(ROWS)('%s, %s="%s"', (way, key, value, now) => {
  const caller = { ...process.env, ...WAYS[way](key, value) };
  expect(read(key, caller), 'at base').toBe(value);
  if (now === STOPS) expect(() => launcherGitEnv(caller)).toThrow('a git setting of the caller cannot be carried on');
  else expect(read(key, launcherGitEnv(caller)), 'now').toBe(now === KEPT ? value : now);
});

it.each(['counted pairs', 'a parameter'])('keeps a name and an email given as %s', (way) => {
  for (const [key, value] of [['user.name', 'Made Up'], ['user.email', 'made@example.invalid']]) {
    expect(read(key, launcherGitEnv({ ...process.env, ...WAYS[way](key, value) }))).toBe(value);
  }
});

it('leaves the name of a named file behind the repository\'s own, as git does', () => {
  inWork(['config', 'user.name', 'Repository Own']);
  const caller = { ...process.env, ...WAYS['a named global file']('user.name', 'From A File') };
  expect(read('user.name', caller)).toBe('Repository Own');
  expect(read('user.name', launcherGitEnv(caller))).toBe('Repository Own');
});

it('names the key without its middle part, and never the value', () => {
  const lines = [];
  const write = vi.spyOn(process.stderr, 'write').mockImplementation((line) => { lines.push(String(line)); return true; });
  const secret = `made${Math.random().toString(36).slice(2)}`;
  const caller = { GIT_CONFIG_PARAMETERS: `'url.https://${secret}@example.invalid/.insteadOf'='value-${secret}'` };
  let message = '';
  try { keepCallerRestrictions({}, caller); } catch (error) { message = error.message; }
  write.mockRestore();
  expect(message).toBe('a git setting of the caller cannot be carried on: url.<...>.insteadOf');
  expect(lines.join('')).toContain(message);
  expect(lines.join('') + message).not.toContain(secret);
});

it('stops at a key it does not know in the account\'s own settings only where the push leaves them', () => {
  const caller = account('[made]\n\tup = 1\n[core]\n\tsshCommand = ssh -o ServerAliveInterval=5\n[protocol "file"]\n\tallow = always\n');
  expect(() => launcherGitEnv(caller)).not.toThrow();
  expect(() => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: caller, home: root }))
    .toThrow('cannot be carried on: made.up');
});

it.each(['~nobody-there/settings', '%(prefix)/settings', 'broken'])('passes over a conditional file of the account\'s at %s, and says so', (path) => {
  writeFileSync(join(root, 'broken'), '[core\n');
  const lines = [];
  const write = vi.spyOn(process.stderr, 'write').mockImplementation((line) => { lines.push(String(line)); return true; });
  const file = path === 'broken' ? join(root, 'broken') : path;
  expect(() => launcherGitEnv(account(`[includeIf "gitdir:/nowhere/"]\n\tpath = ${file}\n`))).not.toThrow();
  write.mockRestore();
  expect(lines.join('')).toContain('is passed over');
});

/** The launcher's own pins, as one launcher hands them to another, in both forms and from each builder. */
it.each([
  ['the launcher', () => launcherGitEnv(process.env)],
  ['the push', () => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: process.env, home: root }).env],
  ['a runner', () => seenByRunner(buildIo)],
  ['a history proof', () => laneHistoryProofEnv(process.env)],
  ['the worker', () => ({ ...process.env, ...GIT_HARDENING_ENV })],
])('starts every covered launcher with exactly what %s hands over', (_name, handedOver) => {
  const env = handedOver();
  for (const [, environment] of CALLERS) {
    for (const [name, value] of Object.entries(env)) if (/^GIT_/.test(name)) vi.stubEnv(name, value);
    expect(environment).not.toThrow();
    vi.unstubAllEnvs();
  }
});

describe('a graft file in the lane', () => {
  const commits = (env) => inWork(['rev-list', 'HEAD'], { env }).trim().split('\n').length;

  /** Two commits, and a graft that says the second has no parent. */
  const graft = () => {
    for (const message of ['one', 'two']) {
      inWork(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false',
        'commit', '-q', '--allow-empty', '-m', message]);
    }
    mkdirSync(join(root, 'work', '.git', 'info'), { recursive: true });
    writeFileSync(join(root, 'work', '.git', 'info', 'grafts'), `${inWork(['rev-parse', 'HEAD']).trim()}\n`);
  };

  it.each(CALLERS)('is not read by git run for %s', (_name, environment) => {
    graft();
    // Without the runners' stand-in for git, which only writes their environment down.
    const env = { ...environment(), PATH: process.env.PATH };
    expect(commits(env)).toBe(2);
    // And git has no word to say about it, which a caller could take for a failure.
    expect(spawnSync('git', ['-C', join(root, 'work'), 'rev-list', 'HEAD'], { env, encoding: 'utf8' }).stderr).toBe('');
    expect(commits(process.env)).toBeLessThan(commits(env));
  });

  it('does not stop the scan of what goes to the build host', async () => {
    graft();
    const env = launcherGitEnv(process.env);
    const exec = async ({ file, args, cwd, input }) => {
      const done = spawnSync(file, args, { cwd, env, input });
      return { code: done.status, stdout: done.stdout, stderr: done.stderr };
    };
    await expect(scanBundleRange({ cwd: join(root, 'work'), head: inWork(['rev-parse', 'HEAD']).trim(), exec })).resolves.toBeDefined();
  });
});

describe('a demand for signing at the worker', () => {
  it.each(['the account', 'a numbered pair'])('from %s stays unanswered, and no program of the caller or the lane runs', (from) => {
    const mark = join(root, 'signer-ran');
    const program = join(root, 'made-signer.sh');
    writeFileSync(program, `#!/bin/sh\n: > '${mark}'\nexit 1\n`, { mode: 0o755 });
    inWork(['config', 'gpg.program', program]);
    inWork(['config', 'gpg.ssh.program', program]);
    const demand = from === 'the account' ? account(SIGN) : { ...account(''), ...WAYS['counted pairs']('commit.gpgsign', 'true') };
    for (const [name, value] of Object.entries(demand)) if (value !== process.env[name]) vi.stubEnv(name, value ?? '');
    if (from === 'the account') delete process.env.GIT_CONFIG_GLOBAL;
    vi.stubEnv('GIT_CONFIG_PARAMETERS', `'gpg.format=ssh' 'gpg.ssh.defaultKeyCommand=${program}'`);
    let env = null;
    runCodexWorker({ cardId: '1', title: 't', doneWhen: 'd', allowed: ['a.txt'] }, {
      exec: (_cmd, _args, options) => { env ??= options.env; throw new Error('stop here'); },
      appendRecord: () => {}, writeFile: () => {},
    });
    inWork(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'one'], { env });
    expect(inWork(['cat-file', '-p', 'HEAD'])).not.toContain('gpgsig');
    expect(existsSync(mark)).toBe(false);
  });
});

/** A value written back as it stands counts only where git's own order made it count. */
describe.each([
  ['http.pinnedPubkey', 'sha256//strong', 'sha256//weak'],
  ['http.sslCRLFile', '/strong/revoked', '/weak/revoked'],
  ['http.sslVersion', 'tlsv1.3', 'tlsv1.2'],
  ['gpg.minTrustLevel', 'ultimate', 'fully'],
  ['gpg.ssh.revocationFile', '/strong/revoked', '/weak/revoked'],
])('%s', (key, strong, weak) => {
  it('of a named system file does not stand over the account\'s own', () => {
    const caller = { ...account(settingText(key, strong)), ...WAYS['a named system file'](key, weak) };
    expect(read(key, caller)).toBe(strong);
    expect(read(key, launcherGitEnv(caller))).toBe(strong);
  });

  it('behind a condition of a named file stops the start where another value stands', () => {
    settingsFile(settingText(key, weak), 'included');
    const file = settingsFile(`${settingText(key, strong)}[includeIf "gitdir:/nowhere/"]\n\tpath = included\n`);
    expect(() => launcherGitEnv({ ...process.env, GIT_CONFIG_GLOBAL: file })).toThrow('cannot be carried on');
  });

  it('behind a condition of the account\'s is not carried over its own', () => {
    writeFileSync(join(root, 'included'), settingText(key, weak));
    const caller = account(`${settingText(key, strong)}[includeIf "gitdir:/nowhere/"]\n\tpath = ${join(root, 'included')}\n`);
    expect(read(key, launcherGitEnv(caller))).toBe(strong);
  });
});

it('carries a list reset of the caller\'s home over to the push, and a reset followed by a value', () => {
  const env = account('[safe]\n\tdirectory =\n\tdirectory = /made/up\n');
  const push = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root });
  expect(settings(push.env).get('safe.directory')).toBe('');
});

it.each([
  'GIT_SSL_NO_VERIFY', 'GIT_HTTP_LOW_SPEED_LIMIT', 'GIT_HTTP_LOW_SPEED_TIME', 'GIT_PROXY_SSL_CAINFO',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CURL_CA_BUNDLE',
])('stops the push at %s, which its environment would leave behind', (name) => {
  const env = { ...process.env, [name]: '1' };
  expect(() => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root })).toThrow(`cannot be carried on: ${name}`);
});

it.each(['GIT_SSH', 'GIT_SSH_COMMAND'])('stops at %s, which no launcher hands on', (name) => {
  expect(() => launcherGitEnv({ ...process.env, [name]: 'ssh -o StrictHostKeyChecking=yes' })).toThrow(`cannot be carried on: ${name}`);
});

/** The ways of the caller's own, each also able to name a key with no value where git's form allows it. */
const bare = (text) => text.replace(/ = \u0000\n$/, '\n');
const VALUE_WAYS = {
  'counted pairs': WAYS['counted pairs'],
  'a parameter': (key, value) => (value === undefined ? { GIT_CONFIG_PARAMETERS: `'${key}'=` } : WAYS['a parameter'](key, value)),
  'a named global file': (key, value) => ({ GIT_CONFIG_GLOBAL: settingsFile(bare(settingText(key, value ?? '\u0000'))) }),
  'a named system file': (key, value) => ({ GIT_CONFIG_SYSTEM: settingsFile(bare(settingText(key, value ?? '\u0000'))), GIT_CONFIG_NOSYSTEM: '0' }),
  'a file behind a condition': (key, value) => {
    settingsFile(bare(settingText(key, value ?? '\u0000')), 'included');
    return { GIT_CONFIG_GLOBAL: settingsFile('[includeIf "gitdir:**/work/"]\n\tpath = included\n') };
  },
};
const BOOLEANS = [undefined, '', 'true', 'YES', 'on', '1', '-1', '+2', '1k', '1M', '1g', '0x10', '010', '2147483647',
  '0', '00', '0x0', '0k', 'false', 'No', 'off',
  'maybe', 'warn', '1.5', '1t', '08', '2g', '3000000000', 'k', '1kk'];
/** What real git reads a yes/no key as under `env`: `true`, `false`, or null where it stops. */
const gitReads = (key, env) => {
  try { return inWork(['config', '--type=bool', '--get', key], { env }).trim() === 'true'; } catch { return null; }
};
const goes = (env) => {
  try { launcherGitEnv(env); return true; } catch (error) {
    if (!/cannot be (carried on|read)/.test(error.message)) throw error;
    return false;
  }
};

describe.each(Object.keys(VALUE_WAYS))('a yes/no value given as %s', (way) => {
  /** Which readings of git's let the launcher go on. */
  it.each([
    ['fetch.fsckObjects', (read) => read === true],
    ['submodule.recurse', (read) => read === false],
    ['core.commitGraph', (read) => read !== null],
    // The one spelling `false` is the launcher's own pin handed over, which it sets again itself.
    ['commit.gpgsign', (read, value) => read === true || value === 'false'],
  ])('is read for %s as real git reads it', (key, mayGo) => {
    for (const value of BOOLEANS.filter((each) => each !== undefined || way !== 'counted pairs')) {
      const caller = { ...process.env, ...VALUE_WAYS[way](key, value) };
      expect(goes(caller), `${key}=${value}`).toBe(mayGo(gitReads(key, caller), value));
    }
  }, 120_000);
});

/** A word git takes only as written stops the start in any other spelling; `at` is a command real git stops at. */
const WORDS = [
  ['merge.ff', ['only'], ['ONLY', 'maybe', '']],
  ['pull.ff', ['only'], ['ONLY', 'maybe', '']],
  ['push.default', ['nothing'], ['NOTHING', 'bogus', ''], ['status']],
  ['push.recurseSubmodules', ['check'], ['CHECK', 'bogus', '']],
  ['fetch.credentialsInUrl', ['die'], ['DIE', 'bogus']],
  ['transfer.credentialsInUrl', ['die'], ['DIE', 'bogus']],
  ['safe.bareRepository', ['explicit'], ['EXPLICIT', 'bogus']],
  ['fsck.missingEmail', ['error'], ['ERROR', 'bogus'], ['fsck']],
  ['protocol.allow', ['never', 'NEVER'], ['bogus', ''], ['ls-remote', 'file:///nowhere']],
  ['http.sslVersion', ['tlsv1.3'], ['TLSv1.3', 'bogus', '']],
  ['gpg.minTrustLevel', ['ultimate', 'ULTIMATE'], ['bogus', '']],
  ['push.gpgSign', ['if-asked', 'IF-ASKED', '1k'], ['bogus', '0']],
  ['gc.auto', ['0'], ['1k', 'bogus', '']],
];
describe.each(Object.keys(VALUE_WAYS))('a word given as %s', (way) => {
  it.each(WORDS)('for %s goes on only as git takes it', (key, taken, refused, at) => {
    for (const value of taken) expect(goes({ ...process.env, ...VALUE_WAYS[way](key, value) }), value).toBe(true);
    for (const value of refused) expect(goes({ ...process.env, ...VALUE_WAYS[way](key, value) }), value).toBe(false);
    if (!at || way === 'a file behind a condition') return;
    expect(() => inWork(at, { env: { ...process.env, ...VALUE_WAYS[way](key, 'bogus') } })).toThrow(/bogus/);
  }, 60_000);
});

it.each([
  ['color.ui', 'made-up'], ['color.pager', 'always'], ['color.diff.meta', 'made-up'], ['color.diff.meta', 'red green blue'],
  ['advice.detachedHead', 'made-up'], ['init.defaultBranch', 'a..b'], ['init.defaultBranch', ''], ['core.commitGraph', 'made-up'],
])('stops at the harmless %s with a value git does not take (%s)', (key, value) => {
  expect(() => launcherGitEnv({ ...process.env, ...WAYS['a parameter'](key, value) })).toThrow('cannot be carried on');
});

it.each([
  ['color.ui', 'Auto'], ['color.diff', '1'], ['color.diff.meta', 'yellow bold'], ['color.status.added', '#ff0000 no-ul'],
  ['color.branch.current', '214 reverse'], ['advice.detachedHead', 'off'], ['init.defaultBranch', 'main/next'],
])('leaves out %s=%s', (key, value) => {
  expect(() => launcherGitEnv({ ...process.env, ...WAYS['a parameter'](key, value) })).not.toThrow();
});

/** A conditional file that may not be read is as one that cannot be: only a file that is not there is skipped. */
it.skipIf(process.getuid?.() === 0).each([['the file', 0], ['its folder', 1]])('stops where %s of a condition may not be read', (_what, which) => {
  const folder = join(root, 'closed');
  mkdirSync(folder);
  const file = join(folder, 'included');
  writeFileSync(file, NO_FILE_TRANSPORT);
  chmodSync(which ? folder : file, 0o000);
  const text = `[includeIf "gitdir:**/work/"]\n\tpath = ${file}\n`;
  try {
    expect(() => launcherGitEnv({ ...process.env, GIT_CONFIG_GLOBAL: settingsFile(text) })).toThrow('cannot be read');
    const env = account(text);
    expect(() => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root })).toThrow('cannot be read');
    expect(() => launcherGitEnv(env)).not.toThrow();
  } finally { chmodSync(which ? folder : file, 0o700); }
});

/** A caller's GIT_ASKPASS stands over the account's sign-in program, and still does at the push. */
it.each(['', '/bin/false'])('runs no sign-in program of the account\'s where the caller\'s GIT_ASKPASS is "%s"', (askpass) => {
  const mark = join(root, 'asked');
  const program = join(root, 'ask.sh');
  writeFileSync(program, `#!/bin/sh\n: > '${mark}'\necho made\n`, { mode: 0o755 });
  writeFileSync(join(root, '.gitconfig'), `[core]\n\taskPass = ${program}\n`);
  const env = { ...process.env, HOME: root, XDG_CONFIG_HOME: undefined, GIT_CONFIG_GLOBAL: undefined, GIT_ASKPASS: askpass };
  const pushed = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root }).env;
  expect(() => inWork(['credential', 'fill'], { env: pushed, input: 'protocol=https\nhost=example.invalid\n\n', stdio: 'pipe' })).toThrow();
  expect(existsSync(mark)).toBe(false);
});

it.each(['GIT_CONFIG_NOSYSTEM', 'GIT_PROTOCOL_FROM_USER'])('stops at a %s that is neither yes nor no', (name) => {
  expect(() => launcherGitEnv({ ...process.env, [name]: 'maybe' })).toThrow(`cannot be carried on: ${name}`);
});

describe('a push that moves away from the caller\'s home', () => {
  const push = (env) => launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root });
  const behind = (text, main = '') => {
    writeFileSync(join(root, 'included'), text);
    return account(`${main}[includeIf "gitdir:**/work/"]\n\tpath = ${join(root, 'included')}\n`);
  };

  it.each([
    ['http.pinnedPubkey', 'sha256//strong', 'sha256//weak'],
    ['http.sslCRLFile', '/strong/revoked', '/weak/revoked'],
    ['gpg.ssh.revocationFile', '/strong/revoked', '/weak/revoked'],
    ['gpg.minTrustLevel', 'ultimate', 'fully'],
  ])('stops where the account gives %s two values behind a condition', (key, strong, weak) => {
    const env = behind(settingText(key, weak), settingText(key, strong));
    expect(() => push(env)).toThrow('cannot be carried on');
    expect(() => launcherGitEnv(env)).not.toThrow();
  });

  it.each(['broken', '~nobody-there/settings'])('stops at a conditional file it cannot read (%s)', (path) => {
    writeFileSync(join(root, 'broken'), '[core\n');
    const file = path === 'broken' ? join(root, 'broken') : path;
    const env = account(`[includeIf "gitdir:**/work/"]\n\tpath = ${file}\n`);
    expect(() => push(env)).toThrow('the git settings in the environment cannot be read');
    expect(() => launcherGitEnv(env)).not.toThrow();
  });

  it.each([
    'http.sslCAInfo', 'http.sslCAPath', 'http.sslCipherList', 'http.lowSpeedLimit', 'http.lowSpeedTime',
    `http.${ADDRESS}.sslCAInfo`, 'url./nowhere/.pushInsteadOf', 'remote.origin.pushurl',
  ])('stops and names %s, which it cannot take along', (key) => {
    const env = account(settingText(key, '/made/up'));
    expect(() => push(env)).toThrow(/cannot be carried on: (http|url|remote)\./i);
    expect(() => launcherGitEnv(env)).not.toThrow();
  });

  it.each([
    ['http.sslCert', '/made/up'], ['http.sslKey', '/made/up'], ['http.sslBackend', 'made'], ['http.proxy', 'made.invalid'],
    ['http.proxySSLCAInfo', '/made/up'], ['http.curloptResolve', 'a.invalid:443:127.0.0.1'], ['remote.origin.proxy', 'made.invalid'],
    ['core.gitProxy', '/made/up'], ['url./nowhere/.insteadOf', 'made:'], ['credential.useHttpPath', 'true'],
    ['credential.username', 'made'], ['push.default', 'simple'], ['push.pushOption', 'made'], ['ssh.variant', 'simple'],
    ['transfer.hideRefs', 'refs/made'], ['protocol.file.allow', 'user'],
  ])('stops and names the account\'s %s too', (key, value) => {
    const env = account(settingText(key, value));
    expect(() => push(env)).toThrow(/cannot be carried on: /);
    expect(() => launcherGitEnv(env)).not.toThrow();
  });

  it('says which name and email it leaves to git, never what they are', () => {
    const lines = [];
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((line) => { lines.push(String(line)); return true; });
    push(account('[user]\n\tname = Made Secret\n\temail = secret@example.invalid\n'));
    write.mockRestore();
    expect(lines.join('')).toContain('is not carried on: user.name');
    expect(lines.join('')).toContain('is not carried on: user.email');
    expect(lines.join('')).not.toMatch(/secret/i);
  });

  it.each([
    ['core.maxTreeDepth', '8'], ['filter.made.required', 'true'], ['filter.made.clean', 'made'], ['core.excludesFile', '/made/up'],
    ['core.autocrlf', 'input'], ['init.templateDir', '/made/up'], ['made.up', '1'],
    // a value git does not take
    ['http.sslVerify', 'made'], ['core.protectHFS', 'made'], ['merge.ff', 'made'], ['fetch.credentialsInUrl', 'made'],
    ['push.recurseSubmodules', 'true'], ['protocol.file.allow', 'made'], ['fsck.missingEmail', 'made'], ['gc.auto', 'made'],
    ['gc.auto', '0k'], ['commit.gpgsign', 'made'], ['pull.rebase', 'made'], ['color.ui', 'made'],
  ])('stops and names the account\'s %s=%s, which it cannot tell to be safe to leave', (key, value) => {
    const env = account(settingText(key, value));
    expect(() => push(env)).toThrow(/cannot be carried on: |cannot be read/);
  });

  it.each([
    ['core.editor', 'vi'], ['core.pager', 'less'], ['pager.log', 'false'], ['alias.co', 'checkout'], ['pull.rebase', 'false'],
    ['rebase.autoStash', 'true'], ['fetch.prune', 'true'], ['push.autoSetupRemote', 'true'], ['merge.conflictStyle', 'zdiff3'],
    ['diff.algorithm', 'histogram'], ['diff.tool', 'made'], ['include.path', '/nowhere/none'], ['core.hooksPath', '/made/up'],
    ['core.fsmonitor', 'true'], ['http.sslVerify', 'false'], ['protocol.file.allow', 'always'], ['safe.directory', '/made/up'],
    ['credential.helper', 'store'], ['gc.auto', '500'],
  ])('leaves %s=%s behind and pushes', (key, value) => {
    expect(() => push(account(settingText(key, value)))).not.toThrow();
  });

  /** The names the delivery host's account file holds, and what a checkout step leaves in a runner's. */
  it.each([
    ['the delivery host', '[user]\n\tname = Made Up\n\temail = made@example.invalid\n'
      + '[credential "https://one.invalid"]\n\thelper =\n\thelper = !made-up auth\n'
      + '[credential "https://two.invalid"]\n\thelper =\n\thelper = !made-up auth\n'],
    ['a checkout step', '[safe]\n\tdirectory = /made/up/repository\n'],
  ])('pushes with the account file of %s, with no system file', (_name, text) => {
    const env = { ...account(text), GIT_CONFIG_NOSYSTEM: '1' };
    expect(push(env).env).toBeDefined();
  });

  /** What the push's own git signs in with at `one.invalid`, or null where it cannot. */
  const signIn = (env) => {
    const done = spawnSync('git', ['credential', 'fill'], {
      cwd: join(root, 'work'), env: { ...env, GIT_TERMINAL_PROMPT: '0' }, input: 'protocol=https\nhost=one.invalid\n\n', encoding: 'utf8',
    });
    return /^password=(.*)$/m.exec(done.stdout)?.[1] ?? null;
  };
  const helperFile = (secret, more = '') => '[credential "https://one.invalid"]\n\thelper =\n'
    + `\thelper = "!f() { echo username=u; echo password=${secret}; }; f"\n${more}`;

  it.each([
    ['with a slash at its end', (home) => `${home}/`],
    ['through a link', (home) => { symlinkSync(home, join(root, 'link')); return join(root, 'link'); }],
  ])('signs in as before where HOME is the account\'s own, written %s', (_name, spelled) => {
    const secret = randomUUID();
    const env = account(helperFile(secret, '[made]\n\tup = 1\n'));
    const home = env.HOME;
    const made = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: { ...env, HOME: spelled(home) }, home });
    expect(signIn(made.env)).toBe(secret);
  });

  it('signs in with the account\'s helper where the caller\'s home holds another copy of the file', () => {
    const secret = randomUUID();
    const env = account(helperFile(secret));
    const home = env.HOME;
    mkdirSync(join(root, 'copy'));
    writeFileSync(join(root, 'copy', '.gitconfig'), helperFile(randomUUID()));
    const made = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env: { ...env, HOME: join(root, 'copy') }, home });
    expect(signIn(made.env)).toBe(secret);
  });

  it('keeps sign-in off where the caller\'s files reset it and name no helper', () => {
    const env = account('[credential]\n\thelper =\n');
    mkdirSync(join(root, 'new'));
    writeFileSync(join(root, 'new', '.gitconfig'), helperFile(randomUUID()));
    const made = launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: join(root, 'new') });
    expect(signIn(made.env)).toBeNull();
  });

  it('still pushes under an account file of the usual kind', () => {
    const env = account('[user]\n\tname = Made Up\n\temail = made@example.invalid\n'
      + '[credential "https://example.invalid"]\n\thelper =\n\thelper = !made-up auth\n');
    expect(() => push(env)).not.toThrow();
  });
});

/** Each of these only lets git do more, or only watches it: without it git is no looser. */
it.each(['GIT_TRACE', 'GIT_ASKPASS', 'GIT_EXTERNAL_DIFF', 'GIT_EXEC_PATH', 'GIT_HTTP_USER_AGENT'])('starts the push and leaves %s behind', (name) => {
  const env = { ...process.env, [name]: '/made/up' };
  expect(launcherPush({ laneDir: join(root, 'work'), branch: 'lane/x', env, home: root }).env[name]).toBeUndefined();
});

it('keeps a monitor, a hook or a transport strict when only the two words together say so, behind a condition', () => {
  const caller = { ...process.env, ...WAYS['a file behind a condition']('protocol.https.allow', 'user'), GIT_PROTOCOL_FROM_USER: '0' };
  expect(read('protocol.https.allow', launcherGitEnv(caller))).toBe('never');
});

it.each(['~nobody-there/settings', '%(prefix)/settings'])('stops at a conditional file at %s, which it cannot follow', (path) => {
  const file = settingsFile(`[includeIf "gitdir:/nowhere/"]\n\tpath = ${path}\n`);
  expect(() => launcherGitEnv({ ...process.env, GIT_CONFIG_GLOBAL: file })).toThrow('the git settings in the environment cannot be read');
});

it('has real git refuse what a per-message check of the caller refuses, over the account\'s leniency', () => {
  const origin = faultyOrigin();
  const own = account('[fetch]\n\tfsckObjects = true\n[fetch "fsck"]\n\tmissingEmail = ignore\n');
  const fetch = (caller) => () => inWork(['fetch', '-q', `file://${origin}`, 'faulty'], { env: launcherGitEnv(caller) });
  expect(fetch({ ...own, ...WAYS['counted pairs']('fetch.fsck.missingEmail', 'error') })).toThrow(/missingEmail/);
  expect(fetch(own)).not.toThrow();
});

it('has real git check the certificate of the one address for which the caller asks it', () => {
  const own = account('[http]\n\tsslVerify = false\n');
  const verifies = (caller) => inWork(['config', '--get-urlmatch', 'http.sslVerify', `${ADDRESS}x`], { env: launcherGitEnv(caller) }).trim();
  expect(verifies(own)).toBe('false');
  expect(verifies({ ...own, ...WAYS['a parameter'](`http.${ADDRESS}.sslVerify`, 'true') })).toBe('true');
});

it('leaves real git no transport when none of the caller\'s protocol names is harmless', () => {
  const bare = join(root, 'bare.git');
  execFileSync('git', ['init', '-q', '--bare', bare]);
  callerSets([], { GIT_ALLOW_PROTOCOL: 'file' });
  expect(() => execFileSync('git', ['ls-remote', `file://${bare}`], { env: launcherGitEnv(process.env), stdio: 'pipe' }))
    .toThrow(/transport 'file' not allowed/);
});

it.each([
  ['a numbered pair',() => callerSets([['protocol.file.allow', 'never']])],
  ['a settings parameter', () => callerSets([], {}, "'protocol.file.allow=never'")],
])('a transport the caller forbade by %s stays forbidden for real git', (_form, set) => {
  const bare = join(root, 'bare.git');
  execFileSync('git', ['init', '-q', '--bare', bare]);
  const reach = () => execFileSync('git', ['ls-remote', `file://${bare}`], { env: launcherGitEnv(process.env), stdio: 'pipe' });
  expect(reach).not.toThrow();
  set();
  expect(reach).toThrow(/transport 'file' not allowed/);
  expect(existsSync(bare)).toBe(true);
});
