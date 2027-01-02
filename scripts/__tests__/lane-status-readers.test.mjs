// @repo-scanning-test scope=files — every script that reads a status through the shared lane git settings.
/**
 * @file lane-status-readers.test.mjs — a status does not go into a nested repository. So a function that reads a
 *   status through the lane's shared git settings asks about nested repositories itself, or is named below with why
 *   it does not have to.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scopedScanFiles } from '../lib/repo-scan-tests.mjs';

const ROOT = resolve('scripts');
// Imported at the top or later, with either quote.
const SHARED = /(?:from\s+|import\(\s*)['"][^'"]*lane-git-hardening\.mjs['"]/;
// The arguments of a status read, on one line or several, with `-z` before or after.
const READ = /['"]status['"]\s*,\s*(?:['"]-z['"]\s*,\s*)?['"](?:--(?:porcelain|short|untracked|ignore)|-s\b|-u)/g;
// A runner of git that the function is handed: its settings are whatever the caller gave it.
const HANDED = /[({,]\s*(?:git|runGit|gitC)\s*(?=[,=}):])/;
const OPEN = /^(\s*)(?:export\s+)?(?:(?:async\s+)?function\s+(\w+)|const\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{\s*$)/;
const CHECK = /nestedRepositoryState\(|holdsUnlistedFiles\(|laneEnvWithoutOwnFilters\(|readWithoutOwnFilters\(/;

/** The name and text of the function that holds line `i`. */
function holder(lines, i) {
  const depth = lines[i].length - lines[i].trimStart().length;
  for (let at = i; at >= 0; at -= 1) {
    const open = OPEN.exec(lines[at]);
    if (!open || (at !== i && open[1].length >= depth)) continue;
    let end = i;
    while (end < lines.length - 1 && !(end > at && lines[end].startsWith(`${open[1]}}`))) end += 1;
    return { name: open[2] || open[3], body: lines.slice(at, end + 1).join('\n') };
  }
  return { name: '(top level)', body: lines[i] };
}

/** The functions of one script that read a status and do not ask about nested repositories. */
function unasked(text) {
  const lines = text.split('\n');
  const names = [...text.matchAll(READ)].flatMap((match) => {
    const { name, body } = holder(lines, text.slice(0, match.index).split('\n').length - 1);
    const signature = body.slice(0, body.search(/\)\s*(?:=>)?\s*\{/) + 1);
    if (!SHARED.test(text) && !HANDED.test(signature)) return [];
    return CHECK.test(body) ? [] : [name];
  });
  return [...new Set(names)];
}

// `through`: the text of the same script that shows the reason still holds.
const POOL_GIT_ASKS = /if \(args\[0\] === 'status'\) options\.env = laneEnvWithoutOwnFilters\(/;
const DAEMON_CLONE = /findUnsafeLocalState\(\{ git/;
const HELPER_ASKS = /args\[0\] === 'status' \? laneEnvWithoutOwnFilters\(/;
const NAMED = {
  // The pool's own git call asks before every status it makes.
  'lane-pool.mjs#laneDirtyOrAhead': { through: POOL_GIT_ASKS },
  'lane-pool.mjs#litterAdjustedDirty': { through: POOL_GIT_ASKS },
  'lane-pool.mjs#onlyOwnWorktrees': { through: POOL_GIT_ASKS },
  'lane-pool.mjs#laneStatus': { through: POOL_GIT_ASKS },
  'lane-pool.mjs#resetPinnedLaneForRelease': { through: POOL_GIT_ASKS },
  'lane-pool.mjs#deliveredLeaseForLane': { through: POOL_GIT_ASKS },
  // Their status call goes through a helper that asks.
  'lane-whois.mjs#gitStatusSummary': { through: HELPER_ASKS },
  'lib/lane-card-salvage.mjs#salvageLaneCards': { through: HELPER_ASKS },
  'lib/lane-card-salvage.mjs#removeFiledCards': { through: HELPER_ASKS },
  'lib/lane-history.mjs#laneStateSnapshot': { through: HELPER_ASKS },
  'lib/lane-litter.mjs#cleanLaneLitter': { through: HELPER_ASKS },
  // Any entry for a nested repository keeps the clone here, filled or not.
  'codex-direct-task.mjs#cleanupScratchClone': { through: /isRepositoryMode\(parseInt\(l, 8\)\)\)\) return keep\('submodule present'\)/ },
  // Any entry for a nested repository in the index makes the checkout read as dirty.
  'operations/mq-requeue-timed-out-io.mjs#readSourceTree': { through: /isRepositoryMode\(parseInt\(line\.slice\(2\), 8\)\)/ },
  // These only list paths, to copy, stage or report; nothing is reset or removed on an empty list.
  'lib/lane-pool-recover.mjs#git': { through: /untracked: dir =>/ },
  'operations/deliver-item-wrapper.mjs#convergeRoundTouchedFiles': { through: /touchedFiles = convergeRoundTouchedFiles/ },
  'operations/fix-run.mjs#inspect': { through: /unmergedPaths\(git\('status'/ },
  'operations/fix-run.mjs#settle': { through: /changedPaths\(statusAfterAgent\)/ },
  // These only list or report paths.
  'lib/daemon-version-state.mjs#reportOutgoingDirt': { through: /function reportOutgoingDirt\(\{ git, alert \}\)/ },
  'operations/codex-worker.mjs#collectScopeChanges': { through: /changed = \[\.\.\.new Set\(\[\.\.\.scope\.dirty, \.\.\.scope\.committed\]\)\]/ },
  // Not asked yet. Each reads a daemon's or the driver's own checkout of this repository, never a lane.
  'conveyor/driver-watchdog.mjs#readHead': { through: /The driver checkout's `\{sha, dirty\}`/ },
  'lib/daemon-rebuild/local-state.mjs#findUnsafeLocalState': { through: DAEMON_CLONE },
  'lib/daemon-rebuild/local-state.mjs#rollbackUnverified': { through: DAEMON_CLONE },
  'lib/daemon-rebuild/wrong-branch-heal.mjs#healWrongBranch': { through: /export function healWrongBranch\(\{ git, adoptedHead/ },
};

const scripts = () => readdirSync(ROOT, { recursive: true }).map(String)
  .filter((name) => name.endsWith('.mjs') && !/__tests__|(^|\/)soak\//.test(name));

describe('status reads through the shared lane settings', () => {
  it('ask about nested repositories, or are named with a reason', () => {
    const found = new Map();
    // A scoped verify reads the changed scripts only, so it holds the list to those.
    const read = new Set(scopedScanFiles(scripts().map((name) => `scripts/${name}`)));
    for (const path of read) {
      const name = path.slice('scripts/'.length);
      const text = readFileSync(join(ROOT, name), 'utf8');
      for (const fn of unasked(text)) found.set(`${name}#${fn}`, text);
    }
    const named = Object.entries(NAMED).filter(([key]) => read.has(`scripts/${key.split('#')[0]}`));
    expect([...found.keys()].sort()).toEqual(named.map(([key]) => key).sort());
    for (const [key, { through }] of named) expect(found.get(key), key).toMatch(through);
  });

  it('finds a new reader that does not ask', () => {
    const head = "import { laneGitHardeningEnv } from './lane-git-hardening.mjs';\n";
    const read = "  return run(['status', '--porcelain'], dir) === '';\n}\n";
    expect(unasked(`${head}export function isClean(dir) {\n${read}`)).toEqual(['isClean']);
    expect(unasked(`${head}export function isClean(dir) {\n  if (nestedRepositoryState(dir, {})) return false;\n${read}`)).toEqual([]);
    const body = (call) => `export function isClean(dir) {\n  return ${call} === '';\n}\n`;
    for (const [start, call] of [
      [head.replaceAll("'", '"'), "run(['status', '--porcelain'], dir)"],
      ["const hardening = await import('./lane-git-hardening.mjs');\n", "run(['status', '--porcelain'], dir)"],
      [head, "run([\n    'status',\n    '--porcelain',\n  ], dir)"],
      [head, "run(['status', '-s'], dir)"],
      [head, "run(['status', '-z', '--porcelain'], dir)"],
    ]) expect(unasked(`${start}${body(call)}`), call).toEqual(['isClean']);
    // A runner that is handed in counts without any import.
    expect(unasked("export function isClean({ git }) {\n  return git('status', '--porcelain') === '';\n}\n")).toEqual(['isClean']);
    expect(unasked("export function isClean(dir) {\n  return git('status', '--porcelain') === '';\n}\n")).toEqual([]);
  });
});
