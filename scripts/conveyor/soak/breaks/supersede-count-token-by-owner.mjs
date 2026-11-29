/** Replay all supersede GraphQL reads through the real per-owner token shim. No live GitHub or clones. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as productionReaders from '../../supersede-watch.mjs';

const MODULE = fileURLToPath(import.meta.url);
const SHIM_MODULE = new URL('../../../lib/gh-app-shim.mjs', import.meta.url).href;
const WATCHER = 'scripts/conveyor/supersede-watch.mjs';
export const SCENARIO = Object.freeze({
  repo: 'frontier-ui/frontierui', ambientRepo: 'web-everything/web-everything',
  now: Date.parse('2026-11-28T12:00:00Z'), lookbackDays: 7,
});

// Native module evaluation preserves functions embedded by toString(); Vite's SSR imports do not.
function renderFixtureShim(options) {
  const root = dirname(options.cachePath);
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { renderGhShimScript } = await import(process.argv[1]);
    process.stdout.write(renderGhShimScript(JSON.parse(process.argv[2])));
  `, SHIM_MODULE, JSON.stringify(options)], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: dirname(process.execPath), WE_CONTROL_CLONE: root },
    encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024,
  });
}

// This fake endpoint independently checks the token's installation; it never derives a token from argv.
const ENDPOINT = String.raw`#!NODE
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
const fixture = JSON.parse(process.env.REPLAY_FIXTURE);
const field = key => args.find(arg => arg.startsWith(key + '='))?.slice(key.length + 1);
const query = field('query') || '';
const kind = query.includes('search(') ? 'merged search' : query.includes('pullRequests(') ? 'open count' : 'body edit';
const owner = process.env.GH_TOKEN === 'fixture-target' ? fixture.repo.split('/')[0]
  : process.env.GH_TOKEN === 'fixture-ambient' ? fixture.ambientRepo.split('/')[0] : 'unknown';
appendFileSync(process.env.REPLAY_LOG, JSON.stringify({ kind, owner }) + '\n');
if (owner !== fixture.repo.split('/')[0]) {
  process.stderr.write(kind + ': wrong-owner token; Could not resolve to a Repository\n');
  process.exitCode = 1;
} else if (field('owner') + '/' + field('name') !== fixture.repo
  || !query.includes('repository(owner:$owner,name:$name)')) {
  process.stderr.write(kind + ': missing explicit repository routing\n');
  process.exitCode = 1;
} else if (kind === 'merged search') {
  const since = new Date(fixture.now - fixture.lookbackDays * 86400000).toISOString();
  if (field('q') !== 'repo:' + fixture.repo + ' is:pr is:merged merged:>=' + since
    || !query.includes('repository(owner:$owner,name:$name){id}')) {
    process.stderr.write('merged search: changed inventory semantics\n'); process.exitCode = 1;
  } else process.stdout.write(JSON.stringify({ data: { repository: { id: 'fixture-repo' }, search: { issueCount: 0 } } }));
} else {
  process.stdout.write(JSON.stringify({ data: { repository: kind === 'open count'
    ? { pullRequests: { totalCount: 0 } }
    : { pullRequest: { lastEditedAt: null, editor: null } } } }));
}
`;

/** All executable IO, cwd, owners, time and state are confined to the disposable fixture. */
export function probe({ readers = productionReaders, renderShim = renderFixtureShim,
  fixture = SCENARIO, tempRoot = tmpdir(), run = execFileSync, argvTransform = argv => argv } = {}) {
  const root = mkdtempSync(join(tempRoot, 'supersede-owner-'));
  const violations = [];
  try {
    const endpoint = join(root, 'endpoint.cjs'), shim = join(root, 'shim.cjs');
    const clock = join(root, 'clock.cjs'), log = join(root, 'calls.jsonl');
    writeFileSync(log, '');
    writeFileSync(endpoint, ENDPOINT.replace('#!NODE', `#!${process.execPath}`), { mode: 0o755 });
    writeFileSync(clock, `Date.now = () => Number(process.env.REPLAY_NOW);\n`);
    // The renderer internally resolves its stable throttle path. Supply a fixture control clone so
    // even that resolution never probes the host's control clone or primary checkout.
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(join(root, 'scripts/lib/gh-throttle.mjs'), 'export {};\n');
    const cache = join(root, 'cache.json');
    for (const [id, token] of [['1', 'fixture-ambient'], ['2', 'fixture-target']]) {
      writeFileSync(join(root, `cache.${id}.json`), JSON.stringify({ v: 2, installationId: id, token,
        expiresAt: new Date(fixture.now + 3600000).toISOString() }));
    }
    writeFileSync(shim, renderShim({ realGhPath: endpoint, cachePath: cache,
        ghThrottleCliPath: join(root, 'absent-throttle.mjs'), refreshCliPath: join(root, 'absent-refresh.mjs'),
        personalFallbackPolicy: { personalFallback: 'refuse', source: { personalFallback: 'fixture' } },
        roleTable: {}, callerRoles: {},
    }));
    const env = { HOME: root, TMPDIR: root, PATH: dirname(process.execPath),
      GH_REPO: fixture.ambientRepo, WE_GH_DAEMON_CALLER: 'supersede-owner-replay',
      WE_GITHUB_APP_INSTALLATIONS: JSON.stringify({ [fixture.ambientRepo.split('/')[0]]: '1', [fixture.repo.split('/')[0]]: '2' }),
      WE_GH_THROTTLE_LOCK_ROOT: join(root, 'throttle'), REPLAY_LOG: log,
      REPLAY_NOW: String(fixture.now), REPLAY_FIXTURE: JSON.stringify(fixture),
    };
    let calls = 0;
    const exec = (command, argv) => {
      if (++calls > 16) throw new Error('replay call budget exceeded; inspect reader loops');
      if (command !== 'gh') throw new Error('unexpected replay executable');
      if (argv[0] === 'api' && argv[1]?.startsWith(`repos/${fixture.repo}/pulls?`)) return '[]';
      if (argv[0] !== 'api' || argv[1] !== 'graphql') throw new Error('unexpected replay gh call');
      return run(process.execPath, ['--require', clock, shim, ...argvTransform(argv)], {
        cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, maxBuffer: 65536,
      });
    };
    const checks = [
      ['open count', () => readers.defaultReadOpenNumbers({ repo: fixture.repo, exec, requireComplete: true }), value => Array.isArray(value) && value.length === 0],
      ['merged search', () => readers.defaultReadMergedPrs({ repo: fixture.repo, exec, now: fixture.now,
        lookbackDays: fixture.lookbackDays, requireComplete: true }), value => Array.isArray(value) && value.length === 0],
      ['body edit', () => readers.defaultReadBodyEdit({ repo: fixture.repo, pr: 123, exec }), value => value?.lastEditedAt === null && value?.editor === null],
    ];
    for (const [kind, read, valid] of checks) {
      try {
        if (!valid(read())) violations.push(`${kind}: unreadable replay result; inspect reader`);
      } catch (error) {
        violations.push(`${kind}: ${String(error.stderr || error.message).trim().slice(-500)}; inspect owner routing`);
      }
    }
    const reads = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    for (const [kind, expected] of [['open count', 4], ['merged search', 2], ['body edit', 1]]) {
      const seen = reads.filter(read => read.kind === kind);
      if (seen.length !== expected || seen.some(read => read.owner !== fixture.repo.split('/')[0])) {
        violations.push(`${kind}: expected ${expected} reads with the target owner's token; inspect replay evidence`);
      }
    }
    return { violations, reads };
  } catch (error) {
    return { violations: [`owner replay unavailable: ${error.message}; inspect fixture and retry`], reads: [] };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export default {
  id: 'supersede-count-token-by-owner',
  title: 'supersede open count, merged search and body edit use the target installation token',
  card: 'FIX-DISPATCH-REPO-ISOLATION',
  // The wrapper owns the fixing commit; resolve HEAD after it commits this independently reversible fix.
  fixedBy: { sha: 'HEAD', where: WATCHER, paths: [WATCHER] },
  fixPresent(root) {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const { probe } = await import(process.argv[1]);
      const readers = await import(process.argv[2]);
      const report = probe({ readers });
      process.exitCode = report.violations.length ? 1 : 0;
    `, pathToFileURL(MODULE).href, pathToFileURL(join(root, WATCHER)).href], {
      cwd: root, env: { PATH: dirname(process.execPath), HOME: root, TMPDIR: tmpdir() },
      encoding: 'utf8', timeout: 60000, maxBuffer: 65536,
    });
    return !child.error && child.status === 0;
  },
  run: options => probe(options),
  judge: report => Array.isArray(report?.violations) ? report.violations : ['owner replay report missing; inspect fixture and retry'],
};
