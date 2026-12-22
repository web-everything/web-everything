/** PR #7823: a lane-launched reclone must resolve an explicit local origin from the caller. */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const SOURCE = 'scripts/lane-pool.mjs';

export function replayRelativeOrigin(root = ROOT, { insteadOf = false, starved = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'soak-relative-origin-'));
  const home = join(base, 'home'), pool = join(base, 'lanes');
  const origin = join(base, 'origin/web-everything.git');
  const seed = join(base, 'seed'), caller = join(pool, 'web-everything/lane-3');
  const target = join(pool, 'web-everything/lane-1'), bin = join(base, 'bin');
  const env = {
    PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: base, XDG_CONFIG_HOME: home,
    ...(process.env.DEVELOPER_DIR ? { DEVELOPER_DIR: process.env.DEVELOPER_DIR } : {}),
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.com', GIT_COMMITTER_EMAIL: 'fixture@example.com',
    VITEST: 'true', WE_UNDER_TEST: '1', WE_DELIVERY_IDENTITY: 'none', WE_TELEMETRY: '0',
    WE_COORDINATION_ROOT: join(base, 'coord'), WE_GH_THROTTLE_LOCK_ROOT: join(base, 'gh-throttle'),
    WE_DAEMON_STATE_DIR: join(base, 'daemon'), WE_NEEDS_YOU_FEED: join(base, 'attention.jsonl'),
    WE_LANE_BACKUP_ROOT: join(base, 'backup'), WE_TEST_HOST_LOAD1: '0', WE_TEST_HOST_MEMORY_MB: '1000000',
    LANE_POOL_ROOT: pool, LANE_POOL_AUTO_RECOVER: starved ? '1' : '0', LANE_POOL_FREE_LIST_FILE: join(base, 'free.json'),
  };
  // Keep each command literal so the push gate can pin its identity, not just its count.
  const cwd = base, encoding = 'utf8', timeout = 10_000, maxBuffer = 1024 * 1024;
  const stdio = ['ignore', 'pipe', 'pipe'];
  try {
    for (const dir of [home, seed, bin, join(base, 'origin'), join(pool, 'web-everything')]) mkdirSync(dir, { recursive: true });
    if (insteadOf) {
      env.GIT_CONFIG_GLOBAL = join(home, '.gitconfig');
      writeFileSync(env.GIT_CONFIG_GLOBAL,
        `[url "${pathToFileURL(origin).href}"]\n\tinsteadOf = mirror/web-everything.git\n`);
    }
    for (const name of ['ps', 'pgrep', 'launchctl', 'gh']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(seed, 'seed.txt'), 'main\n');
    writeFileSync(join(seed, '.gitignore'), '.env.local\n.claude/settings.local.json\n.claude/lane-ports.json\n');
    execFileSync('git', ['-C', seed, 'init', '--quiet', '--initial-branch=main'], { cwd, env, encoding, timeout, maxBuffer, stdio });
    execFileSync('git', ['-C', seed, 'add', 'seed.txt', '.gitignore'], { cwd, env, encoding, timeout, maxBuffer, stdio });
    execFileSync('git', ['-C', seed, 'commit', '--quiet', '-m', 'seed'], { cwd, env, encoding, timeout, maxBuffer, stdio });
    execFileSync('git', ['clone', '--quiet', '--bare', seed, origin], { cwd, env, encoding, timeout, maxBuffer, stdio });
    execFileSync('git', ['clone', '--quiet', '--no-hardlinks', origin, caller], { cwd, env, encoding, timeout, maxBuffer, stdio });
    execFileSync('git', ['clone', '--quiet', '--no-hardlinks', origin, target], { cwd, env, encoding, timeout, maxBuffer, stdio });
    const head = execFileSync('git', ['-C', target, 'rev-parse', 'HEAD'], { cwd, env, encoding, timeout, maxBuffer, stdio }).trim();
    const lease = JSON.stringify({ session: 'soak-holder', acquiredAt: new Date().toISOString(), ttlMinutes: 60 });
    if (starved) writeFileSync(join(target, '.git/.lane-lease'), lease);
    else rmSync(join(target, '.git/objects', head.slice(0, 2), head.slice(2)));
    const preload = `import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module';
      os.homedir = () => process.env.HOME; os.userInfo = () => ({ homedir: process.env.HOME, username: 'fixture' });
      os.loadavg = () => [0, 0, 0]; os.freemem = () => 2 ** 40; os.totalmem = () => 2 ** 40;
      syncBuiltinESMExports();`;
    const result = spawnSync(process.execPath, [`--import=data:text/javascript,${encodeURIComponent(preload)}`,
      join(root, SOURCE), 'acquire', insteadOf ? '--origin=mirror/web-everything.git' : '--origin=../../../origin/web-everything.git', '--branch=main',
      ...(starved ? ['--growth-max-new=0'] : ['--lane=1']),
      '--session=relative-origin-soak', '--no-install', '--no-free-list', '--wait-ms=0', '--json'], {
      cwd: caller, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 * 1024,
    });
    const violations = [];
    if (starved) {
      if (result.status !== 1 || !result.stderr.includes('no free lane')) violations.push('starved acquire did not refuse normally');
      if (!result.stderr.includes('recovery skipped: acquire launched from a lane')) violations.push('lane recovery was not skipped');
      if (result.stderr.includes('auto-recover:')) violations.push('lane recovery ran despite the skip guard');
      if (!result.stderr.includes('Full pool:')) violations.push('starved lane acquire lost its diagnosis');
      const feed = existsSync(env.WE_NEEDS_YOU_FEED) ? readFileSync(env.WE_NEEDS_YOU_FEED, 'utf8') : '';
      if (!feed.includes('NEEDS-YOU web-everything#0 needs-you:') || !feed.includes('lane-pool-full')) violations.push('starved lane acquire lost its needs-you event');
      if (readFileSync(join(target, '.git/.lane-lease'), 'utf8') !== lease) violations.push('starved acquire changed the held lease');
      if (existsSync(env.WE_LANE_BACKUP_ROOT)) violations.push('starved lane acquire ran backup recovery');
    } else if (result.status !== 0) {
      violations.push(`relative-origin acquire failed: ${String(result.error || result.stderr).slice(-2000)}`);
    } else {
      if (JSON.parse(result.stdout).path !== target) violations.push('acquire returned the wrong lane');
      const expectedOrigin = insteadOf ? pathToFileURL(origin).href : origin;
      if (execFileSync('git', ['-C', target, 'remote', 'get-url', 'origin'], { cwd, env, encoding, timeout, maxBuffer, stdio }).trim() !== expectedOrigin) violations.push('reclone stored an origin relative to its destination or lost its insteadOf rewrite');
      if (execFileSync('git', ['-C', target, 'rev-parse', 'HEAD'], { cwd, env, encoding, timeout, maxBuffer, stdio }).trim() !== head) violations.push('reclone did not restore canonical HEAD');
      execFileSync('git', ['-C', target, 'fsck', '--connectivity-only'], { cwd, env, encoding, timeout, maxBuffer, stdio });
      if (!existsSync(join(pool, 'web-everything/.quarantine'))) violations.push('acquire did not exercise corrupt-lane reclone');
      if (existsSync(join(target, '.git/objects/info/alternates'))) violations.push('reclone borrowed objects from the caller');
    }
    return { violations };
  } finally { rmSync(base, { recursive: true, force: true }); }
}

export default {
  id: 'lane-reclone-relative-origin',
  title: 'lane-launched acquires preserve local origins and full-pool attention',
  card: 'we:PR#7823',
  fixedBy: { sha: '86873a80b96b52bef061228725b1caff9c819bd6', where: 'lane/lane-pool-launch-lane-isolation-core-1', paths: [SOURCE] },
  fixPresent: { fixCommit: '86873a80b96b52bef061228725b1caff9c819bd6' },
  async run({ root = ROOT, log } = {}) {
    const relative = replayRelativeOrigin(root);
    const alias = replayRelativeOrigin(root, { insteadOf: true });
    const starved = replayRelativeOrigin(root, { starved: true });
    const report = { violations: [...relative.violations, ...alias.violations.map(message => `insteadOf: ${message}`),
      ...starved.violations.map(message => `starved: ${message}`)] };
    log?.(`relative-origin corrupt-lane acquire: ${report.violations.length ? 'RED' : 'GREEN'}`);
    return report;
  },
  judge(report) { return report.violations; },
};
