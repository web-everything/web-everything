/** PR #5624: an unusable first lane must reach recovery and leave later lanes refreshable.
 * Execute the actual refresh and healing orchestration with Git isolated at its I/O boundary.
 * This scenario needs neither network access nor writes to Git metadata.
 */
import { readFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { scrubRiskyLaneConfig, namesLanePrograms, hidingLaneSettings, failedForTheHost } from '../../../lib/lane-git-hardening.mjs';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
export default {
  id: 'refresh-config-before-healing',
  title: 'refresh config failure cannot bypass corrupt-lane recovery or starve later lanes',
  card: 'we:PR#5624',
  // The launcher creates the repair commit. After later commits, replay with --revert=<repair-sha>.
  fixedBy: { sha: 'HEAD', where: 'lane/overload-guard', paths: ['scripts/lane-pool.mjs'] },
  fixPresent(root) {
    const source = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
    const refresh = source.match(/function refreshLane\([^]*?\n\}/)?.[0] || '';
    return refresh.indexOf('fetchOriginHealing(') >= 0
      && refresh.indexOf('fetchOriginHealing(') < refresh.indexOf("gitQuiet(['config'");
  },
  async run({ root = REPO_ROOT } = {}) {
    const source = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
    const fn = (name, seams) => {
      const body = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))?.[0];
      if (!body) throw Error(`missing function ${name}`);
      return runInNewContext(`(${body})`, seams);
    };
    const violations = [];
    for (const damage of ['absent .git', 'missing HEAD']) {
      let broken = true; const configured = [];
      const scrubbed = [], configFailures = [];
      const laneDir = (_repo, n) => `/fixture/lane-${n}`;
      // The real refusal and the real second look at the settings; a root from before them has neither.
      const has = (name) => source.includes(`function ${name}(`) || source.includes(`const ${name} = `);
      const text = (name) => source.match(new RegExp(`const ${name} = '([^']*)'`))?.[1];
      const failedRead = (dir) => broken && dir.endsWith('lane-1');
      const laneConfigListing = has('laneConfigListing')
        ? runInNewContext(`(${source.match(/const laneConfigListing = ([^\n]*);/)[1]})`, { releaseEvidenceGit: (_args, dir) => (failedRead(dir) ? null : '') })
        : undefined;
      const refuseLane = has('refuseLane') ? fn('refuseLane', { basename }) : undefined;
      // Exercise the real scrub wrapper and its failure-tolerant helper; fake only Git I/O.
      // A failed config read must leave the corrupt lane reachable by fetch recovery.
      const scrubClaimedLaneConfig = fn('scrubClaimedLaneConfig', {
        scrubRiskyLaneConfig: (dir, opts) => {
          scrubbed.push(dir);
          return scrubRiskyLaneConfig(dir, { ...opts, run: () => {
            if (broken && dir.endsWith('lane-1')) {
              configFailures.push(dir);
              // git itself refuses the listing: it ends with a status.
              throw Object.assign(Error(damage), { status: 128 });
            }
            return '';
          } });
        },
        log: () => {}, journalLaneEvent: () => {},
        foreignGitDir: () => false, WALKED_GIT_DIRS: new Set(), // the lane's .git is its own folder in this scenario
        nestedRepositoryState: () => null, nestedRepositoryReason: () => null, LANE_GIT_ENV: {},
        laneConfigListing, namesLanePrograms, hidingLaneSettings, PROGRAM_SETTING: text('PROGRAM_SETTING'), HIDING_SETTING: text('HIDING_SETTING'),
        SETTINGS_NOT_LISTED: text('SETTINGS_NOT_LISTED'), failedForTheHost, HOST_FAILED: { laneLocalRefusal: false, hostFailed: true },
      });
      const recloneLane = () => { broken = false; };
      const fetchOriginHealing = fn('fetchOriginHealing', {
        // Resolve lazily: historical replay roots predate alternates repair and never call this helper.
        ensureAlternatesFor: (repo, n) => fn('ensureAlternatesFor', { laneDir })(repo, n),
        laneDir, fetchOriginPruneWithRetry: (dir) => { if (broken && dir.endsWith('lane-1')) throw Error(damage); },
        healSharedStoreFor: () => false, diagnoseLane: () => ({ ok: !broken, problems: [damage] }),
        looksLikeCorruption: () => false, msgOf: (e) => e.message, log: () => {}, healLaneRefs: () => {},
        refuseForeignGitDir: () => {}, recloneLane,
      });
      const refresh = fn('refreshLane', {
        laneDir, scrubClaimedLaneConfig, fetchOriginHealing, refuseLane, log: () => {},
        diagnoseLane: () => ({ ok: !broken, problems: [damage] }), gitQuiet: (_args, dir) => {
          if (broken && dir.endsWith('lane-1')) throw Error(damage);
          configured.push(dir);
        },
        // No lease; the hold stand-in lets a damaged lane be cloned again and stops a sound one before the reset.
        leaseAllowsRefresh: () => true, liveLease: () => null, readLease: () => null, isLeaseStale: () => false, ttlMsFromFlags: () => 0, recloneLane,
        laneHoldRefuses: (dir) => !(broken && dir.endsWith('lane-1')),
      });
      try { for (const n of [1, 2]) refresh({}, n); }
      catch (e) { violations.push({ invariant: 'recovery-reachable', detail: `${damage}: ${e.message}` }); }
      if (broken || configured.length !== 2) violations.push({ invariant: 'pool-progress', detail: damage });
      // A listing that fails is made once more, so a lane can be named twice.
      if ([...new Set(scrubbed)].join(',') !== '/fixture/lane-1,/fixture/lane-2'
        || [...new Set(configFailures)].join(',') !== '/fixture/lane-1') {
        violations.push({ invariant: 'config-failure-exercised', detail: damage });
      }
    }
    return { violations };
  },
  judge(report) { return report.violations.map((v) => `[${v.invariant}] ${v.detail}`); },
};
