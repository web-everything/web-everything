/** PR #8368: acquisition must refuse a failed upstream write before handing out the lane. */
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'acquire-origin-tracking',
  title: 'acquire refuses failed origin tracking and accepts successful empty output',
  card: 'we:PR#8368',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-list-2-p2r3', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'followOrigin' },
  async run({ root = ROOT } = {}) {
    const source = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
    const body = source.match(/function provisionClaimedLane\([^]*?\n\}/)?.[0];
    const refuse = source.match(/function refuseLane\([^]*?\n\}/)?.[0];
    const follow = source.match(/const followOrigin = ([^\n]*);/)[1];
    if (!body || !refuse) throw Error('missing acquisition functions');
    const violations = [];
    for (const output of [null, '']) {
      const writes = [];
      let attempted = false;
      const provision = runInNewContext(`(${body})`, {
        flags: { force: true, 'no-install': true }, process: { env: {} },
        laneDir: () => '/fixture/lane-1',
        scrubClaimedLaneConfig() {}, fetchOriginHealing() {},
        broughtByFetch: () => 'fetched-sha',
        laneStateSnapshot: () => ({}), laneHoldRefuses: () => null,
        acquireResetSnapshots: new Map(),
        git: (args) => { writes.push(args[0]); return ''; },
        followOrigin: runInNewContext(`(${follow})`, { tryGit: () => { attempted = true; return output; } }),
        refuseLane: runInNewContext(`(${refuse})`, { basename }),
        msgOf: (e) => e.message, looksLikeCorruption: () => false,
        journalLaneEvent() {}, laneHead: () => 'fetched-sha',
        cleanIgnoredBuildOutput() {}, unmapLanes() {}, clearForeignVerifyMarker() {},
        writeLaneEnv() {}, writeLaneClaudeSettings() {},
      });
      let result, error;
      try { result = provision({ branch: 'main' }, 1, false); } catch (e) { error = e; }
      if (!attempted) violations.push('tracking setup was not attempted');
      if (output === null) {
        if (!error?.safetyRefusal || !error?.laneLocalRefusal || result || writes.includes('clean')) {
          violations.push('failed tracking setup did not refuse before clean and hand-out');
        }
      } else if (error || result !== '/fixture/lane-1' || !writes.includes('clean')) {
        violations.push(`successful empty tracking output refused: ${error?.message || result}`);
      }
    }
    return { violations };
  },
  judge: (report) => report.violations,
};
