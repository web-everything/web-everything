/**
 * For each kind of Codex start: do the lane's own pre-commit and pre-push hooks run? Made-up repositories, a made-up
 * codex that commits and pushes in them, and the start's real environment. The hooks are off for the direct task only
 * (card 4674), where `git push` is refused as well.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCodexDirectExec, CODEX_DIRECT_SHIM_DIR, CODEX_SHIM_DIR } from '../codex-direct-task.mjs';
import { codexStartEnv } from '../lib/codex-model-routing.mjs';
import { defaultCodexSpawnEnv } from '../lib/codex-judge-spawn.mjs';
import { defaultSpawnCodexAgent } from '../operations/codex-delivery-provider.mjs';
import { runWorker } from '../operations/worker-wrapper.mjs';

const REAL_GIT = execFileSync('/bin/sh', ['-c', 'command -v git'], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8' }).trim();
const DONE = { v: 1, outcome: 'done', summary: 'built', blocker: null, findingsAddressed: [], filesTouched: [], learning: null };
const BOTH = ['pre-commit', 'pre-push'];

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

/** A lane with its own hooks, a remote beside it, and a made-up codex that commits and pushes in the lane. */
function madeUpLane() {
  const root = mkdtempSync(join(tmpdir(), 'made-up-lane-'));
  roots.push(root);
  const [lane, remote, ran, seen, cli, resultFile, paths] = ['lane', 'remote.git', 'ran', 'seen.json', 'codex', 'result.json', 'paths.json']
    .map((n) => join(root, n));
  const env = { PATH: '/usr/bin:/bin', HOME: root };
  const git = (...args) => execFileSync(REAL_GIT, args, { env, stdio: 'ignore' });
  git('init', '-q', '--bare', remote);
  git('init', '-q', lane);
  for (const [key, value] of [['user.name', 'Made Up'], ['user.email', 'made-up@example.invalid'], ['core.hooksPath', '.githooks']]) {
    git('-C', lane, 'config', key, value);
  }
  git('-C', lane, 'remote', 'add', 'origin', remote);
  mkdirSync(join(lane, '.githooks'));
  for (const hook of BOTH) writeFileSync(join(lane, '.githooks', hook), `#!/bin/sh\necho ${hook} >> '${ran}'\n`, { mode: 0o755 });
  writeFileSync(cli, [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    "const { spawnSync } = require('node:child_process');",
    'const argv = process.argv.slice(2);',
    // Like the real codex: where the argv sets the PATH of the model's commands, that one counts, not its own.
    "const set = argv.find((a) => a.startsWith('shell_environment_policy.set.PATH='));",
    "const env = set ? { ...process.env, PATH: JSON.parse(set.slice(set.indexOf('=') + 1)) } : process.env;",
    `fs.writeFileSync(${JSON.stringify(paths)}, JSON.stringify({ set: set ? env.PATH : null, own: process.env.PATH }));`,
    `const run = (git, ...args) => spawnSync(git, args, { cwd: ${JSON.stringify(lane)}, env }).status;`,
    "const commit = run('git', 'commit', '--allow-empty', '-q', '-m', 'made-up');",
    "const push = run('git', 'push', '-q', 'origin', 'HEAD:refs/heads/made-up');",
    `fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ commit, push }));`,
    `fs.writeFileSync(${JSON.stringify(resultFile)}, ${JSON.stringify(JSON.stringify(DONE))});`,
    "if (argv.includes('-o')) fs.writeFileSync(argv[argv.indexOf('-o') + 1], 'done');",
    "console.log(JSON.stringify({ type: 'thread.started', thread_id: 'thread-9' }));",
    "console.log(JSON.stringify({ type: 'turn.completed' }));",
    '',
  ].join('\n'), { mode: 0o755 });
  const hooksRan = () => (existsSync(ran) ? readFileSync(ran, 'utf8').trim().split('\n') : []);
  const statuses = () => JSON.parse(readFileSync(seen, 'utf8'));
  const commandPaths = () => JSON.parse(readFileSync(paths, 'utf8'));
  return { root, lane, remote, cli, resultFile, env, hooksRan, statuses, commandPaths };
}

describe('the lane\'s own hooks, by kind of Codex start', () => {
  it.each([['build', {}], ['review', { review: true }], ['resume', { resumeThreadId: 'thread-9' }]])(
    'direct task, %s: neither hook runs, and the push is refused', async (_way, options) => {
      const made = madeUpLane();
      await runCodexDirectExec({ dir: made.lane, gitDir: join(made.lane, '.git'), task: 'made-up task',
        logFile: join(made.root, 'events.jsonl'), stream: false, cli: made.cli, env: made.env, ...options });
      expect(made.statuses()).toEqual({ commit: 0, push: 97 });
      expect(made.hooksRan()).toEqual([]);
      // Every way also sets the PATH of the model's commands: the same one, with the direct shims first.
      const { set, own } = made.commandPaths();
      expect(own.split(':')[0]).toBe(CODEX_DIRECT_SHIM_DIR);
      expect(set).toBe(own);
    });

  it.each([
    ['build, no PATH', {}, undefined], ['review, no PATH', { review: true }, undefined],
    ['resume, no PATH', { resumeThreadId: 'thread-9' }, undefined], ['build, empty PATH', {}, ''],
    ['review, empty PATH', { review: true }, ''],
  ])('direct task, %s: git still works, and the push is refused', async (_way, options, path) => {
    const made = madeUpLane();
    const env = path === undefined ? { HOME: made.root } : { HOME: made.root, PATH: path };
    await runCodexDirectExec({ dir: made.lane, gitDir: join(made.lane, '.git'), task: 'made-up task',
      logFile: join(made.root, 'events.jsonl'), stream: false, cli: made.cli, env, ...options });
    expect(made.statuses()).toEqual({ commit: 0, push: 97 });
    const { own } = made.commandPaths();
    const shims = options.review ? [CODEX_DIRECT_SHIM_DIR] : [CODEX_DIRECT_SHIM_DIR, CODEX_SHIM_DIR];
    expect(own.split(':')).toEqual([...shims, '/usr/bin', '/bin', '/usr/sbin', '/sbin']);
    expect(spawnSync('git', ['status'], { cwd: made.lane, env: { HOME: made.root, PATH: own } }).status).toBe(0);
  });

  it('worker-wrapper: pre-commit and pre-push run', async () => {
    const made = madeUpLane();
    await runWorker({ role: 'build', launcher: 'codex-exec', session: 'build-4001', command: made.cli, argv: ['exec'],
      model: 'sonnet', item: 4001, timeoutMs: 20_000, completionsDir: made.root, draftsDir: join(made.root, 'drafts'),
      postmortemMode: 'draft', env: made.env, resultFile: made.resultFile });
    expect(made.statuses()).toEqual({ commit: 0, push: 0 });
    expect(made.hooksRan()).toEqual(BOTH);
  });

  it('delivery provider: pre-commit and pre-push run', async () => {
    const made = madeUpLane();
    await defaultSpawnCodexAgent(['exec'], { env: made.env, cwd: made.lane },
      { spawnFn: (_cmd, argv, opts) => spawn(made.cli, argv, opts) });
    expect(made.statuses()).toEqual({ commit: 0, push: 0 });
    expect(made.hooksRan()).toEqual(BOTH);
  });

  it.each([
    ['judge', (env, root) => defaultCodexSpawnEnv(env, { scratchHome: root })],
    ['result probe', (env) => codexStartEnv(env)],
  ])('%s: its environment leaves pre-commit and pre-push running', (_kind, startEnv) => {
    const made = madeUpLane();
    spawnSync(made.cli, ['exec'], { env: startEnv(made.env, made.root) });
    expect(made.statuses()).toEqual({ commit: 0, push: 0 });
    expect(made.hooksRan()).toEqual(BOTH);
  });
});

describe('the direct task\'s `git` shim', () => {
  const run = (made, ...args) => spawnSync(join(CODEX_DIRECT_SHIM_DIR, 'git'), args,
    { cwd: made.lane, encoding: 'utf8', env: { ...made.env, PATH: `${CODEX_DIRECT_SHIM_DIR}:${made.env.PATH}` } });

  it.each([
    ['push'], ['-C', '.', 'push'], ['-c', 'core.pager=cat', 'push'], ['--git-dir', '.git', 'push'],
    ['--git-dir=.git', 'push'], ['--work-tree', '.', 'push'], ['--no-pager', '-C', '.', 'push'],
    ['-P', 'push'], ['--no-pager', 'push'], ['--exec-path=made-up', 'push'], ['--shallow-file', 'made-up', 'push'],
    // The options whose value is a word of its own: the value must not be taken for the subcommand.
    ['--namespace', 'made-up', 'push'], ['--super-prefix', 'made-up/', 'push'],
    ['--config-env', 'core.pager=HOME', 'push'], ['--attr-source', 'HEAD', 'push'],
  ])('refuses %s %s %s %s', (...args) => {
    const result = run(madeUpLane(), ...args, 'origin', 'HEAD:refs/heads/made-up');
    expect(result.status).toBe(97);
    expect(result.stderr).toMatch(/`git push` is not allowed/);
  });

  it.each([
    ['send-pack', ['send-pack']], ['send-pack', ['-C', '.', 'send-pack']],
    ['subtree push', ['subtree', 'push', '--prefix=made-up']],
    ['subtree push', ['subtree', '--prefix=made-up', 'push']],
    ['subtree push', ['subtree', '--prefix', 'made-up', 'push']],
    ['subtree push', ['-C', '.', 'subtree', '-q', '-P', 'made-up', 'push']],
  ])('refuses `git %s`, written as %j, and nothing reaches the remote', (named, args) => {
    const made = madeUpLane();
    const result = run(made, ...args, made.remote, 'HEAD:refs/heads/made-up');
    expect(result.status).toBe(97);
    expect(result.stderr).toBe(`REFUSED: \`git ${named}\` is not allowed inside a Codex direct-task run; leave the changes for the caller.\n`);
    expect(spawnSync(REAL_GIT, ['-C', made.remote, 'for-each-ref'], { encoding: 'utf8' }).stdout).toBe('');
  });

  it.each([
    ['subtree', 'split', '--prefix=push', 'HEAD'], ['subtree', '--prefix', 'push', 'split'],
    ['subtree', 'add', '--prefix=made-up', 'push', 'main'], ['log', 'send-pack'],
  ])('does not refuse %s %s %s', (...args) => {
    const result = run(madeUpLane(), ...args);
    expect(result.status).not.toBe(97);
    expect(result.stderr).not.toMatch(/REFUSED/);
  });

  it.each([
    ['status', '--short'], ['-C', '.', 'rev-parse', '--git-dir'], ['config', '--get', 'core.hooksPath'],
    ['-c', 'push.default=current', 'config', '--get', 'push.default'],
  ])('hands %s %s on to the real git', (...args) => {
    expect(run(madeUpLane(), ...args).status).toBe(0);
  });

  // A task started from one checkout may start another from a second one, so both shim folders are on the PATH. Each
  // has to skip the other, or the two would hand `git` back and forth for good.
  it('two checkouts\' shim folders on the PATH: git answers', () => {
    const made = madeUpLane();
    const other = join(made.root, 'other-checkout', 'codex-direct-shims');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'git'), readFileSync(join(CODEX_DIRECT_SHIM_DIR, 'git')), { mode: 0o755 });
    const result = spawnSync(join(CODEX_DIRECT_SHIM_DIR, 'git'), ['--version'], { encoding: 'utf8', timeout: 5000,
      env: { ...made.env, PATH: `${CODEX_DIRECT_SHIM_DIR}:${other}:${made.env.PATH}` } });
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^git version /);
  }, 10_000);

  // `push` as a later word is not the subcommand. Git may still fail these in an empty repository, on its own terms.
  it.each([['log', 'push'], ['commit', '--allow-empty', '-m', 'push'], ['stash', 'push']])('does not refuse %s %s', (...args) => {
    const result = run(madeUpLane(), ...args);
    expect(result.status).not.toBe(97);
    expect(result.stderr).not.toMatch(/REFUSED/);
  });
});
