/**
 * x55dojc / #4291 advisory review — the REAL `realIo` of both probation run scripts, driven against a real temp
 * git repo (never a fake `io`): the arc suites stub every io call, so without this file a realIo that dropped
 * `env: laneEnv` from `commit`, handed the hooks-disabled env to the worker, or leaked a worker-created file
 * past `discardChanges` would redden nothing.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { realIo as buildRealIo } from '../probation-build-run.mjs';
import { realIo as healRealIo } from '../probation-heal-run.mjs';
import { laneGitHardeningEnv } from '../../lib/lane-git-hardening.mjs';

let dirs = [];
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'we-probation-realio-'));
  dirs.push(dir);
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '--quiet');
  git('config', 'user.email', 't@t.com');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'a.md'), 'v0\n');
  git('add', 'a.md');
  git('commit', '--quiet', '-m', 'base');
  return { dir, base: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim() };
}
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });

// Prints the git-config override a child inherits (or `none`) — what the worker's own git calls would see.
const PRINT_ENV = 'process.stdout.write(JSON.stringify({ lastMessage: `${process.env.GIT_CONFIG_COUNT ?? "none"}|${process.env.LANE_SESSION ?? ""}` }))';

describe.each([
  ['probation-build-run', buildRealIo],
  ['probation-heal-run', healRealIo],
])('%s realIo — against a real git repo', (_name, realIo) => {
  const env = { ...process.env };
  delete env.GIT_CONFIG_COUNT;
  const io = realIo({ session: 'sess-1', env });

  it('the worker keeps the repo\'s own hooks (e.g. the pre-push main guard): no hooks-disabled override reaches it', async () => {
    const r = await io.runWorker(['-e', PRINT_ENV]);
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.out).lastMessage).toBe('none|sess-1');
  });

  it('a planted pre-commit hook never runs on the launcher\'s own commit, even with hooksPath repointed on disk', () => {
    const { dir } = makeRepo();
    const marker = join(dir, 'HOOK-RAN');
    mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
    const hook = join(dir, '.git', 'hooks', 'pre-commit');
    writeFileSync(hook, `#!/bin/sh\necho ran > ${JSON.stringify(marker)}\n`);
    chmodSync(hook, 0o755);
    execFileSync('git', ['config', 'core.hooksPath', '.git/hooks'], { cwd: dir });
    writeFileSync(join(dir, 'a.md'), 'v1\n');
    io.commit(dir, ['a.md'], 'launcher commit');
    expect(existsSync(marker)).toBe(false);
    expect(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: dir, encoding: 'utf8' }).trim()).toBe('launcher commit');
  });

  it('discardChanges removes a worker-created file even after diffNumstat intent-added it, and keeps pre-existing untracked files', () => {
    const { dir, base } = makeRepo();
    writeFileSync(join(dir, 'keep.txt'), 'was here before the worker\n');
    const preexisting = io.untracked(dir);
    writeFileSync(join(dir, 'evil.md'), 'worker-created\n');
    writeFileSync(join(dir, 'a.md'), 'worker-edited\n');
    io.diffNumstat(dir, base, preexisting); // intent-adds evil.md — it no longer lists as untracked
    io.discardChanges(dir, base, preexisting);
    expect(existsSync(join(dir, 'evil.md'))).toBe(false);
    expect(existsSync(join(dir, 'keep.txt'))).toBe(true);
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).trim()).toBe('?? keep.txt');
  });
});

/** An environment's numbered git settings as one word: the count, then each `key=value` in order. */
const settingsWord = (env) => [String(env.GIT_CONFIG_COUNT), ...Array.from({ length: Number(env.GIT_CONFIG_COUNT) },
  (_, i) => `${env[`GIT_CONFIG_KEY_${i}`]}=${env[`GIT_CONFIG_VALUE_${i}`]}`)].join(',');

/** What a lane child is to get: the fixed settings, then the hooks setting once more as the last word on its key. */
const wantedSettings = (env, options) => {
  const [count, ...pairs] = settingsWord(laneGitHardeningEnv(env, options)).split(',');
  return [String(Number(count) + 1), ...pairs, 'core.hooksPath=/dev/null'].join(',');
};

/**
 * #4291 advisory finding (security/coverage) — EVERY subprocess the launcher itself runs in the lane must carry
 * the fixed git settings, not just `commit`. A `git` shim first on PATH and a `NODE_OPTIONS` preload
 * record the settings each child inherits (the preload then exits, so no real WE script runs), and every io
 * method that touches the lane is driven once.
 */
function recordingEnv() {
  const dir = mkdtempSync(join(tmpdir(), 'we-probation-envlog-'));
  dirs.push(dir);
  const log = join(dir, 'calls.log');
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'git'), `#!/bin/sh\ns="\${GIT_CONFIG_COUNT:-none}"\ni=0\nwhile [ "$i" -lt "\${GIT_CONFIG_COUNT:-0}" ]; do eval "s=\\"\\$s,\\$GIT_CONFIG_KEY_$i=\\$GIT_CONFIG_VALUE_$i\\""; i=$((i+1)); done\nprintf '%s git %s\\n' "$s\${GIT_CONFIG_PARAMETERS+,parameters}" "$*" >> ${JSON.stringify(log)}\nexec ${JSON.stringify(realGit)} "$@"\n`);
  chmodSync(join(dir, 'bin', 'git'), 0o755);
  const preload = join(dir, 'preload.cjs');
  writeFileSync(preload, `const e = process.env;\nlet s = e.GIT_CONFIG_COUNT ?? 'none';\nfor (let i = 0; i < Number(e.GIT_CONFIG_COUNT ?? 0); i += 1) s += ',' + e['GIT_CONFIG_KEY_' + i] + '=' + e['GIT_CONFIG_VALUE_' + i];\nif (e.GIT_CONFIG_PARAMETERS !== undefined) s += ',parameters';\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, s + ' node ' + process.argv.slice(1, 3).join(' ') + '\\n'); process.exit(0);\n`);
  const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, NODE_OPTIONS: `--require=${preload}` };
  delete env.GIT_CONFIG_COUNT;
  delete env.GIT_CONFIG_PARAMETERS;
  return { env, lines: () => readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}

describe.each([
  ['probation-build-run', buildRealIo, (io, dir, base) => {
    // The preload exits without a path; acquisition now surfaces that refusal.
    expect(() => io.acquireLane({ lane: 1, session: 's', scope: ['we:a.md'] })).toThrow('lane-pool returned no lane path');
    io.claim('1', 's', dir);
    io.headSha(dir);
    const pre = io.untracked(dir);
    writeFileSync(join(dir, 'a.md'), 'v1\n');
    io.diffNumstat(dir, base, pre);
    io.resolveItem('1', dir);
    io.commit(dir, ['a.md'], 'm');
    io.runGate(dir);
    io.openPr({ lanePath: dir, num: '1', slug: 'x', attemptTag: '', bodyFile: join(dir, '.git', 'body') });
    io.discardChanges(dir, base, pre);
  }],
  ['probation-heal-run', healRealIo, (io, dir, base) => {
    io.acquireLane({ ref: 'lane/x', lane: 1, session: 's', scope: ['we:a.md'] });
    io.rebaseOntoMain(dir);
    io.headSha(dir);
    const pre = io.untracked(dir);
    writeFileSync(join(dir, 'a.md'), 'v1\n');
    io.diffNumstat(dir, base, pre);
    io.diffText(dir, base);
    io.runGate(dir);
    io.commit(dir, ['a.md'], 'm');
    io.push(dir, 'lane/x', base);
    io.discardChanges(dir, base, pre);
  }],
])('%s realIo — every launcher subprocess in the lane inherits the fixed git settings', (_name, realIo, drive) => {
  it('every git or node child the launcher starts in the lane gets exactly them', () => {
    const { dir, base } = makeRepo();
    const { env, lines } = recordingEnv();
    drive(realIo({ session: 'sess-1', env }), dir, base);
    const calls = lines();
    expect(calls.some((l) => / git /.test(l))).toBe(true);
    expect(calls.some((l) => / node /.test(l))).toBe(true);
    // The two children that push keep the account's own sign-in; all others get the sign-in resets too.
    const lane = wantedSettings(env);
    const pushing = wantedSettings(env, { credentialPins: false });
    expect(lane).not.toBe(pushing);
    const pushes = (l) => / git -C \S+ push | node \S+run\.mjs open-pr$/.test(l);
    const given = (l) => l.slice(0, l.indexOf(' '));
    // `git --version` is asked once for each environment that is built.
    const probe = (l) => l.endsWith(' git --version');
    expect(calls.filter(pushes).length).toBeGreaterThan(0);
    expect(calls.filter(pushes).filter((l) => given(l) !== pushing)).toEqual([]);
    expect(calls.filter(probe).filter((l) => ![lane, pushing].includes(given(l)))).toEqual([]);
    // Building an environment reads the settings outside any repository: that one command, with no settings handed to it.
    const settingsRead = (l) => l === 'none git config --show-scope --show-origin --includes --list -z';
    expect(calls.filter((l) => !pushes(l) && !probe(l) && !settingsRead(l) && given(l) !== lane)).toEqual([]);
  });
});

describe('probation-heal-run realIo — the checker is a worker too', () => {
  it('the checker keeps the repo\'s own hooks: no hooks-disabled override reaches it', async () => {
    const env = { ...process.env };
    delete env.GIT_CONFIG_COUNT;
    expect(healRealIo({ session: 'sess-1', env }).runChecker(['-e', PRINT_ENV])).toBe('none|sess-1');
  });
});
