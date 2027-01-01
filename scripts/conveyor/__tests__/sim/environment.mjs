/** Process state shared by one simulated world, never by worlds with independent clocks. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function isolatedProcessEnv(root, ambient = process.env) {
  const env = {
    ...ambient,
    // vitest.setup.ts supplies a per-file root. Scenarios in that file advance independent clocks;
    // sharing its budget can leave the next scenario waiting on a window dated 11 minutes ahead.
    WE_GH_THROTTLE_LOCK_ROOT: join(root, 'gh-throttle'),
    WE_COORDINATION_ROOT: join(root, 'coordination'),
    // Review gates require complete head-bound check evidence. Exercise the production paged
    // reader under Vitest with a private snapshot, never an ambient cache or flattened PR list.
    WE_PR_SNAPSHOT: '1',
    WE_PR_SNAPSHOT_DIR: join(root, 'pr-snapshot'),
    // Scenario ticks have no production sleep between them. Refresh each read so a verdict or push
    // is visible on the next tick, including inside the production snapshot's dirty-refresh floor.
    WE_PR_SNAPSHOT_TTL_MS: '0',
    WE_PR_SNAPSHOT_STALE_OK_MS: '0',
  };
  for (const key of ['WE_DISPATCH_ROUTING_SNAPSHOT', 'WE_GITHUB_APP_ID',
    'WE_GITHUB_APP_INSTALLATION_ID', 'WE_GITHUB_APP_PRIVATE_KEY_PATH', 'GITHUB_TOKEN']) delete env[key];
  // No merge owner variable of this machine's reaches the world's merge pass.
  for (const key of Object.keys(env)) if (key.startsWith('WE_MERGE_OWNER_')) delete env[key];
  return env;
}

const ACCOUNT_PRELOAD = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../../../lib/test-account-home.mjs')).href;

/**
 * An account home of the world's own for every child, the merge service included: it never reads a setting file kept
 * in this machine's account home. The preload joins `nodeOptions`, which replaces the test run's own.
 */
export function accountEnv(home, nodeOptions) {
  return { TEST_ACCOUNT_HOME: home, NODE_OPTIONS: `${nodeOptions} --import=${ACCOUNT_PRELOAD}` };
}

/** Freshness cap (ms) the sim world's policy must allow: covers the seeded 2026-01-01 → 2999-01-01 window below. */
export const SIM_SNAPSHOT_MAX_FRESH_MS = Date.parse('2999-01-01T00:00:00.000Z') - Date.parse('2026-01-01T00:00:00.000Z');

/**
 * R553/R559: fixer admission refuses on a missing, stale or unreadable memory reading, and a CI runner has no macOS
 * memory-pressure level, so a world with no snapshot never dispatches a fixer. Seed the world's OWN coordination root
 * (never the host's) with a healthy, memory-only reading; cpu/swap stay unknown, so the dynamic fixer cap still cannot raise.
 */
export function seedHealthyHostSnapshot(coordinationRoot) {
  if (!coordinationRoot) throw Error('sim world has no coordination root to seed a host snapshot into');
  const dir = join(coordinationRoot, 'resource');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'snapshot.json'), `${JSON.stringify({
    schema: 'resource-snapshot/1', sampledAt: '2026-01-01T00:00:00.000Z', freshUntil: '2999-01-01T00:00:00.000Z', intervalMs: 10000,
    cpu: { idlePct: null, cores: null, loadAvg: [null, null, null] },
    memory: { pressureLevel: 1, freePct: null, metric: 'available', availableMb: 16384, floorMb: null, floorSource: null, swapUsedPct: null },
  })}\n`);
}

/** Generated App shim directories contain live state, not tools to copy into a fake world's PATH. */
export function toolPathDirs(pathEnv = process.env.PATH ?? '') {
  return pathEnv.split(delimiter).filter(Boolean)
    .filter(dir => !/(^|[/\\])github-app-token([/\\]|$)/.test(dir));
}
