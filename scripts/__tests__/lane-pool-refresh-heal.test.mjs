/**
 * @file lane-pool-refresh-heal.test.mjs — what `refresh` does with a lane whose settings cannot be read, or are
 * refused. Real git and the real command in made-up repositories.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, existsSync, mkdirSync, chmodSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { VERIFY_FILENAME } from '../lib/lane-verify.mjs';

const POOL_SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');
// From the folder, not from import.meta.url: in this test environment that one is an http address, which Node can't import.
const LEASE_IO = resolve(process.cwd(), 'scripts/lib/lane-lease-io.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

let base; let originDir; let referenceDir; let env; let lane; let marker; let program;
const poolArgs = () => [`--origin=${originDir}`, `--reference=${referenceDir}`, '--name=healpool', '--branch=main', '--no-install'];
const run = (args, nodeArgs = []) => {
  const r = spawnSync('node', [...nodeArgs, POOL_SCRIPT, ...args, ...poolArgs()], { encoding: 'utf8', cwd: referenceDir, env, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 1, text: `${r.stdout || ''}${r.stderr || ''}` };
};
const aside = () => join(base, 'pool', 'healpool', '.quarantine');

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'lane-pool-refresh-heal-'));
  originDir = join(base, 'origin.git');
  referenceDir = join(base, 'reference');
  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  writeFileSync(join(referenceDir, 'file.txt'), 'v1\n');
  git(['add', 'file.txt'], referenceDir);
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], referenceDir);
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  mkdirSync(join(base, 'bin'));
  writeFileSync(join(base, 'bin', 'claude'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  writeFileSync(join(base, 'bin', 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  env = { ...process.env, LANE_POOL_ROOT: join(base, 'pool'), HOME: base, PATH: `${join(base, 'bin')}:${process.env.PATH}` };
  expect(run(['provision', '--count=2']).code).toBe(0);
  lane = join(base, 'pool', 'healpool', 'lane-2');
  marker = join(base, 'ran');
  program = join(base, 'program.sh');
  writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
  writeFileSync(join(lane, 'kept.txt'), 'only here\n');
});
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

/** Every kind of program the lane could name for itself, and a settings file git cannot read to the end. */
const unreadable = () => {
  const hooks = join(lane, '.git', 'hooks');
  mkdirSync(hooks, { recursive: true });
  for (const name of ['post-checkout', 'reference-transaction', 'post-index-change', 'pre-auto-gc']) {
    writeFileSync(join(hooks, name), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
  }
  writeFileSync(join(lane, '.git', 'info', 'attributes'), 'file.txt filter=made\n');
  appendFileSync(join(lane, '.git', 'config'), `[core]\n\tfsmonitor = ${program}\n\tsshCommand = ${program}\n\thooksPath = ${hooks}\n\tgitProxy = ${program}\n`
    + `[filter "made"]\n\tclean = ${program}\n\tsmudge = ${program}\n[broken\n`);
};

describe('refresh and a lane whose settings cannot be read', () => {
  it('moves a damaged lane aside whole and clones it again, running nothing the lane names', () => {
    unreadable();
    run(['refresh', '--lane=2']);
    expect(existsSync(marker)).toBe(false);
    const [moved] = readdirSync(aside());
    expect(readFileSync(join(aside(), moved, 'kept.txt'), 'utf8')).toBe('only here\n');
    expect(existsSync(join(lane, 'kept.txt'))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], lane)).toBe(git(['rev-parse', 'main'], originDir));
  });

  it('leaves a damaged lane with a live lease where it is', () => {
    expect(run(['acquire', '--lane=2', '--session=s', '--force']).code).toBe(0);
    writeFileSync(join(lane, 'kept.txt'), 'only here\n');
    unreadable();
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('lane-2: SKIPPED (leased by s');
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });

  it('asks git only to read in the folder before it is moved', () => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const asked = join(base, 'asked');
    // Only the settings listing fails, and only in the folder that holds the marker file; git reads everything else.
    writeFileSync(join(base, 'bin', 'git'), `#!/bin/sh\nif [ -e .damaged ]; then printf '%s\\n' "$*" >> '${asked}'; case "$*" in *"config --show-scope --list"*) exit 1;; esac; fi\nexec "${real}" "$@"\n`, { mode: 0o755 });
    writeFileSync(join(lane, '.damaged'), '');
    writeFileSync(join(lane, '.git', 'refs', 'heads', 'gone'), `${'f'.repeat(40)}\n`);
    run(['refresh', '--lane=2']);
    const lines = readFileSync(asked, 'utf8').trim().split('\n');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.filter((line) => !/(^| )(config|rev-parse|ls-files|rev-list|for-each-ref|cat-file)( |$)/.test(line))).toEqual([]);
    const [moved] = readdirSync(aside());
    expect(readFileSync(join(aside(), moved, 'kept.txt'), 'utf8')).toBe('only here\n');
    expect(existsSync(join(lane, '.damaged'))).toBe(false);
  });

  it.each([['an empty one', ''], ['one cut short', '{"session":']])(
    'leaves a damaged lane whose lease file cannot be read: %s', (_name, text) => {
      writeFileSync(join(lane, '.git', '.lane-lease'), text);
      unreadable();
      const r = run(['refresh', '--lane=2', '--force']);
      expect(r.text).toContain('its lease file is not complete or cannot be read');
      expect(existsSync(aside())).toBe(false);
      expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
    });

  it('leaves a damaged lane the hold rule protects', () => {
    writeFileSync(join(lane, '.git', VERIFY_FILENAME), JSON.stringify({ status: 'running', sha: git(['rev-parse', 'HEAD'], lane), startedAt: new Date().toISOString() }));
    unreadable();
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('reset REFUSED');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });

  it('leaves a sound lane where it is', () => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(base, 'bin', 'git'), `#!/bin/sh\ncase "$*" in *"config --show-scope --list"*) exit 1;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('its settings could not be listed');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });
});

/** Puts a `git` in front of the real one that does `first` (shell text) and then passes the call on. */
const gitDoing = (first) => {
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'bin', 'git'), `#!/bin/sh\ncase " $* " in *" clone "*) : > '${join(base, 'clone-started')}';; esac\n${first}\nexec "${real}" "$@"\n`, { mode: 0o755 });
};

/** Observe real I/O after cloning starts, including reads that fail because a marker is absent.
 * At each boundary a separate process tries the real lease mutex. It must be excluded by the
 * refresh's same lock generation through BOTH renames, including the gap where lane-2 is absent.
 */
const runWithSwapProbe = (expectedEvents) => {
  const observations = join(base, 'swap-observations.jsonl');
  const preload = join(base, 'swap-probe.mjs');
  const lock = join(base, 'pool', 'healpool', '.lane-2.lease-mutation-lock');
  const leaseFile = join(lane, '.git', '.lane-lease');
  const contender = `
    import { lockLaneLeaseMutation, releaseLaneLeaseMutation } from ${JSON.stringify(pathToFileURL(LEASE_IO).href)};
    try {
      const lock = lockLaneLeaseMutation(${JSON.stringify(leaseFile)});
      releaseLaneLeaseMutation(lock);
      process.stdout.write('acquired');
    } catch (error) {
      if (error.code !== 'ELEASEMUTATIONLOCKED') throw error;
      process.stdout.write('excluded');
    }
  `;
  writeFileSync(preload, `
    import fs from 'node:fs';
    import { spawnSync } from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const { readFileSync: read, existsSync: exists, renameSync: rename, appendFileSync: append } = fs;
    const lane = ${JSON.stringify(lane)};
    let done = false; let ours = null;
    const active = () => !done && exists(${JSON.stringify(join(base, 'clone-started'))});
    const observe = (event) => {
      let owner = null;
      try { owner = JSON.parse(read(${JSON.stringify(join(lock, 'owner.json'))}, 'utf8')); } catch {}
      // The refresh has let its lock go (a skipped lane): what follows is the closing status list, not the swap. A check
      // or a rename that belongs inside the lock but comes this late is then missing from the expected order below.
      if (ours && owner?.token !== ours) { done = true; return; }
      if (owner?.pid === process.pid) ours = owner.token;
      const rival = spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(contender)}], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 4096,
      });
      append(${JSON.stringify(observations)}, JSON.stringify({
        event, token: owner?.token, owned: owner?.pid === process.pid,
        rivalStatus: rival.status, rivalOutput: rival.stdout, rivalError: rival.stderr,
      }) + '\\n');
    };
    fs.readFileSync = (file, ...args) => {
      if (active() && String(file) === ${JSON.stringify(leaseFile)}) observe('lease-read');
      if (active() && String(file) === ${JSON.stringify(join(lane, '.git', VERIFY_FILENAME))}) observe('hold-read');
      return read(file, ...args);
    };
    fs.existsSync = (file) => {
      if (active() && String(file) === ${JSON.stringify(join(lane, '.git', VERIFY_FILENAME))}) observe('hold-probe');
      return exists(file);
    };
    fs.renameSync = (from, to) => {
      if (active() && String(from) === lane) observe('quarantine');
      if (active() && String(to) === lane) observe('install');
      const result = rename(from, to);
      if (String(to) === lane) done = true;
      return result;
    };
    syncBuiltinESMExports();
  `);
  const r = run(['refresh', '--lane=2', '--force'], ['--import', preload]);
  const events = existsSync(observations) ? readFileSync(observations, 'utf8').trim().split('\n').map(JSON.parse) : [];
  expect(r.code, r.text).toBe(0);
  expect(events.map(({ event }) => event), r.text).toEqual(expectedEvents);
  for (const event of events) {
    expect(event.owned, JSON.stringify(event)).toBe(true);
    expect(event.rivalStatus, event.rivalError).toBe(0);
    expect(event.rivalOutput, JSON.stringify(event)).toBe('excluded');
    expect(event.token).toEqual(expect.stringMatching(/^[0-9a-f]+$/));
  }
  expect(new Set(events.map(({ token }) => token)).size).toBe(1);
  expect(existsSync(lock)).toBe(false);
  const after = spawnSync(process.execPath, ['--input-type=module', '-e', contender], {
    env, encoding: 'utf8', timeout: 5000, maxBuffer: 4096,
  });
  expect(after.status, after.stderr).toBe(0);
  expect(after.stdout).toBe('acquired');
  expect(existsSync(lock)).toBe(false);
  return r;
};

describe('the final eligibility checks and swap share the lease mutation lock', () => {
  it.each(['unreadable settings', 'failed fetch'])('excludes a lease writer through both renames after %s', (damage) => {
    if (damage === 'unreadable settings') {
      unreadable();
      gitDoing('');
    } else {
      writeFileSync(join(lane, '.damaged'), '');
      gitDoing(`if [ -e .damaged ]; then case " $* " in *" fetch "*) echo 'fatal: bad object HEAD' >&2; exit 128;; esac; fi`);
    }
    runWithSwapProbe(['lease-read', 'lease-read', 'hold-probe', 'quarantine', 'install']);
    const [moved] = readdirSync(aside());
    expect(readFileSync(join(aside(), moved, 'kept.txt'), 'utf8')).toBe('only here\n');
    expect(existsSync(join(lane, 'kept.txt'))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], lane)).toBe(git(['rev-parse', 'main'], originDir));
    expect(readdirSync(join(base, 'pool', 'healpool')).filter((name) => name.startsWith('.reclone-'))).toEqual([]);
  });
});

describe('one more look before a lane is moved', () => {
  /** A live lease taken from lane 1 appears on lane 2 while the new clone is made. */
  const leaseStartsDuringClone = () => {
    expect(run(['acquire', '--lane=1', '--session=other', '--force']).code).toBe(0);
    const held = join(base, 'pool', 'healpool', 'lane-1', '.git', '.lane-lease');
    return `case " $* " in *" clone "*) cp '${held}' '${join(lane, '.git', '.lane-lease')}';; esac`;
  };
  const stays = (r) => {
    expect(r.text).toContain('taken during the clone');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
    expect(readdirSync(join(base, 'pool', 'healpool')).filter((name) => name.startsWith('.reclone-'))).toEqual([]);
  };

  it('leaves a lane whose settings cannot be read when a lease starts during the clone', () => {
    gitDoing(leaseStartsDuringClone());
    unreadable();
    stays(runWithSwapProbe(['lease-read']));
  });

  it('leaves a lane whose fetch fails when a lease starts during the clone', () => {
    const lease = leaseStartsDuringClone();
    writeFileSync(join(lane, '.damaged'), '');
    gitDoing(`${lease}\nif [ -e .damaged ]; then case " $* " in *" fetch "*) echo 'fatal: bad object HEAD' >&2; exit 128;; esac; fi`);
    stays(runWithSwapProbe(['lease-read']));
  });

  it('moves nothing when the first diagnosis fails and the second is sound', () => {
    const failed = join(base, 'failed-once');
    gitDoing(`case " $* " in *"config --show-scope --list"*) exit 1;; *" ls-files --stage "*) if [ ! -e '${failed}' ]; then : > '${failed}'; exit 1; fi;; esac`);
    const r = run(['refresh', '--lane=2', '--force']);
    expect(existsSync(failed)).toBe(true);
    expect(r.text).toContain('its settings could not be listed');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });
});

describe('both questions are asked again right before the swap', () => {
  /** A verification starts on the lane (a hold) while the new clone is made. */
  const holdStartsDuringClone = () => {
    const record = JSON.stringify({ status: 'running', sha: git(['rev-parse', 'HEAD'], lane), startedAt: new Date().toISOString() });
    return `case " $* " in *" clone "*) printf '%s' '${record}' > '${join(lane, '.git', VERIFY_FILENAME)}';; esac`;
  };
  const stays = (r) => {
    expect(r.text).toContain('held during the clone');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
    expect(readdirSync(join(base, 'pool', 'healpool')).filter((name) => name.startsWith('.reclone-'))).toEqual([]);
  };

  it('leaves a lane whose settings cannot be read when a hold starts during the clone', () => {
    gitDoing(holdStartsDuringClone());
    unreadable();
    stays(runWithSwapProbe(['lease-read', 'lease-read', 'hold-probe', 'hold-read']));
  });

  it('leaves a lane whose fetch fails when a hold starts during the clone', () => {
    const hold = holdStartsDuringClone();
    writeFileSync(join(lane, '.damaged'), '');
    gitDoing(`${hold}\nif [ -e .damaged ]; then case " $* " in *" fetch "*) echo 'fatal: bad object HEAD' >&2; exit 128;; esac; fi`);
    stays(runWithSwapProbe(['lease-read', 'lease-read', 'hold-probe', 'hold-read']));
  });
});

describe('a lease file that is not complete', () => {
  it.each([['an empty object', '{}'], ['no time', '{"session":"s"}']])('keeps a damaged lane whose settings cannot be read: %s', (_name, text) => {
    writeFileSync(join(lane, '.git', '.lane-lease'), text);
    unreadable();
    run(['refresh', '--lane=2', '--force']);
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });

  it('keeps a lane whose fetch fails', () => {
    writeFileSync(join(lane, '.git', '.lane-lease'), '{}');
    writeFileSync(join(lane, '.damaged'), '');
    gitDoing(`if [ -e .damaged ]; then case " $* " in *" fetch "*) echo 'fatal: bad object HEAD' >&2; exit 128;; esac; fi`);
    run(['refresh', '--lane=2', '--force']);
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });

  it('keeps a sound lane from being reset', () => {
    writeFileSync(join(lane, '.git', '.lane-lease'), '{}');
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('its lease file is not complete or cannot be read');
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });
});

describe('a settings listing that fails once', () => {
  /** The first listing made in lane 2 fails, the next ones answer. Origin has moved on meanwhile. */
  const failsOnce = () => {
    const head = git(['rev-parse', 'HEAD'], lane);
    writeFileSync(join(referenceDir, 'file.txt'), 'v2\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'v2'], referenceDir);
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    writeFileSync(join(lane, '.git', 'fail-once'), '');
    gitDoing('if [ -e .git/fail-once ]; then case "$*" in *"config --show-scope --list"*) rm .git/fail-once; exit 1;; esac; fi');
    return head;
  };

  it('keeps a lane that has a setting which hides files', () => {
    writeFileSync(join(base, 'excluded'), 'kept.txt\n');
    git(['config', 'core.excludesFile', join(base, 'excluded')], lane);
    const head = failsOnce();
    const r = run(['refresh', '--lane=2']);
    expect(existsSync(join(lane, '.git', 'fail-once'))).toBe(false);
    expect(r.text).toContain('not used');
    expect(git(['rev-parse', 'HEAD'], lane)).toBe(head);
  });

  it('is listed and cleaned once more, and then used', () => {
    git(['config', 'filter.made.smudge', 'false'], lane);
    const head = failsOnce();
    const r = run(['refresh', '--lane=2', '--force']);
    expect(existsSync(join(lane, '.git', 'fail-once'))).toBe(false);
    expect(r.text).not.toContain('not used');
    expect(git(['rev-parse', 'HEAD'], lane)).not.toBe(head);
    expect(git(['config', '--local', '--list'], lane)).not.toContain('filter.made');
  });
});

describe('a settings listing the machine keeps failing', () => {
  /** git is killed at every listing of lane 2 made while `when` (a shell test) holds. */
  const killed = (when) => gitDoing(`case "$*" in *"config --show-scope --list"*) if ${when}; then kill -9 $$; fi;; esac`);
  const inLane2 = () => `[ "$(pwd -P)" = "$(cd '${lane}' && pwd -P)" ]`;
  /** An acquire asks GitHub about merged branches when no lane is free; here it is told of none. */
  beforeEach(() => {
    writeFileSync(join(base, 'bin', 'gh'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
    rmSync(join(lane, 'kept.txt'));
  });
  const parked = () => readdirSync(join(base, 'pool', 'healpool')).filter((name) => name.startsWith('.acquire-refused-'));
  const laneNames = () => readdirSync(join(base, 'pool', 'healpool')).filter((name) => /^lane-\d+$/.test(name)).sort();

  it('parks no lane and grows nothing at acquire', () => {
    expect(run(['acquire', '--lane=1', '--session=other', '--force']).code).toBe(0);
    // Only once lane 2 is claimed, so that the look before the claim still answers.
    killed(`${inLane2()} && [ -e .git/.lane-lease ]`);
    const before = laneNames();
    const r = run(['acquire', '--session=s', '--wait-ms=0']);
    expect(r.code).not.toBe(0);
    expect(r.text).toContain('its settings could not be listed');
    expect(parked()).toEqual([]);
    expect(laneNames()).toEqual(before);
  });

  it('parks no lane when the listing after the cleaning is the one that is killed', () => {
    git(['config', 'filter.made.smudge', 'false'], lane);
    expect(run(['acquire', '--lane=1', '--session=other', '--force']).code).toBe(0);
    const flag = join(base, 'cleaned');
    gitDoing(`case " $* " in *" --unset-all "*) : > '${flag}';; *"config --show-scope --list"*) if [ -e '${flag}' ]; then kill -9 $$; fi;; esac`);
    const r = run(['acquire', '--session=s', '--wait-ms=0']);
    expect(r.code).not.toBe(0);
    expect(existsSync(flag)).toBe(true);
    expect(r.text).toContain('its settings could not be listed');
    expect(parked()).toEqual([]);
  });

  it('skips the lane at refresh and leaves it where it is', () => {
    killed(inLane2());
    const head = git(['rev-parse', 'HEAD'], lane);
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('SKIPPED');
    expect(r.text).toContain('its settings could not be listed');
    expect(existsSync(aside())).toBe(false);
    expect(git(['rev-parse', 'HEAD'], lane)).toBe(head);
  });
});

describe('nothing is written into a lane that was left alone', () => {
  const written = (n) => existsSync(join(base, 'pool', 'healpool', `lane-${n}`, '.claude', 'settings.local.json'));
  /** A `.claude` folder in each lane, with an ignored file in it so the clean step of a refresh leaves the folder. */
  const folders = () => {
    for (const n of [1, 2]) {
      const dir = join(base, 'pool', 'healpool', `lane-${n}`);
      mkdirSync(join(dir, '.claude'));
      writeFileSync(join(dir, '.claude', 'stays'), '');
      appendFileSync(join(dir, '.git', 'info', 'exclude'), '.claude/stays\n');
    }
  };
  const commands = [['refresh', ['refresh', '--force']], ['provision', ['provision', '--count=2', '--force']]];

  it.each(commands)('%s: a leased lane, while the free one is set up as before', (_name, args) => {
    expect(run(['acquire', '--lane=2', '--session=s', '--force']).code).toBe(0);
    folders();
    run(args);
    expect(written(1)).toBe(true);
    expect(written(2)).toBe(false);
  });

  it.each(commands)('%s: a lane whose settings are refused', (_name, args) => {
    folders();
    git(['config', 'filter.made.smudge', program], lane);
    writeFileSync(join(lane, '.git', 'config.lock'), '');
    run(args);
    expect(written(1)).toBe(true);
    expect(written(2)).toBe(false);
  });
});

describe('refresh and a setting that steers the fetch', () => {
  it.each([
    ['core.gitProxy'],
    ['url.https://example.invalid/.insteadOf'],
    ['gc.recentObjectsHook'],
  ])('skips the lane when %s cannot be removed', (key) => {
    git(['config', key, 'made-up-value'], lane);
    gitDoing('case " $* " in *" --unset-all "*) exit 1;; esac');
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('or one that steers the fetch');
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });

  it('removes a recent-objects hook before the fetch', () => {
    git(['config', 'gc.recentObjectsHook', program], lane);
    run(['refresh', '--lane=2', '--force']);
    expect(spawnSync('git', ['config', '--get', 'gc.recentObjectsHook'], { cwd: lane }).status).toBe(1);
  });
});

describe('refresh and a lane whose settings are read and refused', () => {
  it('leaves it where it is, damaged or not', () => {
    git(['config', 'filter.made.smudge', program], lane);
    // Git writes no setting while this file is there, so the cleaning cannot take the filter out.
    writeFileSync(join(lane, '.git', 'config.lock'), '');
    writeFileSync(join(lane, '.git', 'refs', 'heads', 'main'), `${'f'.repeat(40)}\n`);
    const r = run(['refresh', '--lane=2', '--force']);
    expect(r.text).toContain('a filter or hook setting could not be removed');
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(aside())).toBe(false);
    expect(readFileSync(join(lane, 'kept.txt'), 'utf8')).toBe('only here\n');
  });
});
