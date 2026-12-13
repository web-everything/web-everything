// Runtime code and its declared data are copied; every mutable input belongs to this fixture.
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const seed = (status = 'open', fields = '', title = 'Demo') => `---\n${fields.includes('kind:') ? '' : 'kind: story\n'}size: 2\nstatus: ${status}\ndateOpened: "2026-07-01"\n${fields}---\n# ${title}\n\nBody.\n`;
export function fixture({ statusGit = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'backlog-extra-fixture-'));
  const root = join(temp, 'workspace/.lanes/web-everything/lane-fixture');
  const primary = join(root, 'backlog'), extra = join(temp, 'extra');
  mkdirSync(root, { recursive: true }); mkdirSync(primary); mkdirSync(extra);
  cpSync(join(sourceRoot, 'scripts'), join(root, 'scripts'), { recursive: true,
    filter: path => !['__tests__', 'fixtures', 'golden-corpus'].includes(basename(path)) });
  cpSync(join(sourceRoot, 'skills-src/inspect-codex-transcript'), join(root, 'skills-src/inspect-codex-transcript'), { recursive: true });
  mkdirSync(join(root, 'src/_data/projects'), { recursive: true });
  cpSync(join(sourceRoot, 'src/_data/backlog.js'), join(root, 'src/_data/backlog.js'));
  writeFileSync(join(root, 'src/_data/demos.js'), 'module.exports = [];\n');
  symlinkSync(join(sourceRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
  mkdirSync(join(root, '.claude/skills/batch-backlog-items'), { recursive: true });
  mkdirSync(join(root, 'scripts/settings'), { recursive: true });
  writeFileSync(join(root, 'scripts/settings/backlog-dirs.json'), '{"backlogExtraDirs":[]}');
  const home = join(temp, 'home'), bin = join(temp, 'bin'), cache = join(temp, 'cache');
  mkdirSync(home); mkdirSync(bin); mkdirSync(cache);
  const prefs = join(temp, 'preferences.json'); writeFileSync(prefs, '{}');
  const queue = join(temp, 'queue.json'); writeFileSync(queue, '[]');
  writeFileSync(join(bin, 'git'), `#!${process.execPath}\nconst a=process.argv.slice(2);\nif(a[0]==='remote') console.log('git@github.com:web-everything/web-everything.git');\nelse if((a[0]==='status' || (a[0]==='rev-parse' && a[1]==='--show-toplevel')) && ${JSON.stringify(statusGit)}) { const r=require('node:child_process').spawnSync('git', a, { env: { ...process.env, PATH: ${JSON.stringify(process.env.PATH)}, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: ${JSON.stringify(join(home, 'no-global-config'))} }, encoding: 'utf8', timeout: 5000, maxBuffer: 1024*1024 }); if(r.error) throw r.error; process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status === null ? 1 : r.status); }\nelse if(a[0]==='merge-base') console.log('0123456789abcdef');\nelse if(a[0]==='diff') process.stdout.write(process.env.FIXTURE_DIFF || '');\nelse if(!['status','ls-tree'].includes(a[0])) { console.error('unexpected fixture git call: '+JSON.stringify(a)); process.exit(1); }\n`, { mode: 0o755 });
  for (const name of ['gh', 'ps', 'pgrep', 'launchctl']) writeFileSync(join(bin, name), `#!${process.execPath}\nconsole.error('unexpected ${name}'); process.exit(1);\n`, { mode: 0o755 });
  const preload = join(temp, 'clock.mjs');
  writeFileSync(preload, `const NativeDate = Date; globalThis.Date = class extends NativeDate { constructor(...a) { super(...(a.length ? a : ['2026-12-12T12:00:00Z'])); } static now() { return 1797076800000; } };\n`);
  const env = { PATH: `${bin}:${dirname(process.execPath)}`, HOME: home, TMPDIR: cache, TZ: 'UTC', BACKLOG_TZ: 'UTC',
    NODE_ENV: 'test', VITEST: 'true', WE_BACKLOG_EXTRA_DIRS: '', CONVEYOR_STATE_ROOT: root, CONVEYOR_QUEUE_FILE: queue,
    WE_PLATFORM_PREFERENCES_FILE: prefs, WE_BUILD_QUEUE_CACHE: '1', WE_BACKLOG_INDEX_DIR: join(cache, 'index'),
    WE_BUILD_PRIORITY: '', WE_BUILD_QUEUE_PRIORITY_MODE: 'off' };
  function run(args, overrides = {}) {
    const res = spawnSync(process.execPath, ['--import', preload, join(root, 'scripts/backlog.mjs'), ...args, '--json'],
      { cwd: root, env: { ...env, WE_BACKLOG_EXTRA_DIRS: extra, ...overrides }, encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
    if (res.error) throw res.error;
    return { code: res.status, json: res.stdout.trim() ? JSON.parse(res.stdout) : null, stderr: res.stderr };
  }
  function load(overrides = {}, { withStderr = false } = {}) {
    const res = spawnSync(process.execPath, ['--import', preload, '-e', "console.log(JSON.stringify(require('./src/_data/backlog.js')()))"],
      { cwd: root, env: { ...env, WE_BACKLOG_EXTRA_DIRS: extra, ...overrides }, encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
    if (res.error) throw res.error;
    if (res.status !== 0) throw new Error(res.stderr);
    return withStderr ? { json: JSON.parse(res.stdout), stderr: res.stderr } : JSON.parse(res.stdout);
  }
  function validate() {
    const code = "import { duplicateBacklogNums } from './scripts/check-standards-rules.mjs'; import { createRequire } from 'node:module'; const items = createRequire(import.meta.url)('./src/_data/backlog.js')(); console.log(JSON.stringify(duplicateBacklogNums(items)));";
    const res = spawnSync(process.execPath, ['--import', preload, '--input-type=module', '-e', code],
      { cwd: root, env: { ...env, WE_BACKLOG_EXTRA_DIRS: extra }, encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
    if (res.error) throw res.error;
    if (res.status !== 0) throw new Error(res.stderr);
    return JSON.parse(res.stdout);
  }
  return { temp, root, primary, extra, run, load, validate, cleanup: () => rmSync(temp, { recursive: true, force: true }) };
}
