/** PR #7665: self-sync can skip or reject before the inner review tick begins.
 * Each outer iteration must still leave one gap in the producer's sequence.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCliDaemonEffects, runDaemonLoop } from '../../../../skills-src/conveyor/review-daemon.mjs';
import { withSelfSync } from '../../../lib/daemon-self-sync.mjs';

export default {
  id: 'wedge-self-sync-gaps',
  title: 'review evidence silently omitted self-sync skips and outer tick failures',
  card: 'PR #7665',
  fixedBy: { sha: 'HEAD', where: 'lane/wedge-producer', paths: ['skills-src/conveyor/review-daemon.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'skills-src/conveyor/review-daemon.mjs'), 'utf8').includes("wedgeProducer?.gap(result.reason ?? 'skipped')");
  },
  async run() {
    const root = mkdtempSync(join(tmpdir(), 'soak-wedge-gaps-'));
    const gaps = [], violations = [];
    let begins = 0, commits = 0, iterations = 0;
    const wedgeProducer = { begin() { begins++; }, commit() { commits++; }, stage() {}, gap(reason) { gaps.push(reason); } };
    try {
      const effects = buildCliDaemonEffects({ owner: 'soak-wedge', wedgeProducer,
        log: { error() {} }, convertAdvisoryEnabled: false, runPrepReview: () => null,
        runReview: () => { throw Error('inner tick must not run'); } });
      const wrapped = withSelfSync(effects, {
        root, env: { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_CLONE_LOCK_ROOT: join(root, 'locks') },
        versions: null, background: {}, entries: ['review-daemon.mjs'], log: { error() {} },
        readHead: () => 'boot', readOriginRef: () => 'boot', readReady: () => null, readState: () => ({}),
        acquireRead: () => ({ ok: true }), releaseRead() {}, onRestart() {},
        rebuild: async () => {
          if (++iterations === 1) return { moved: false, reason: 'state-unreadable' };
          throw Error('outer pin failure');
        },
      });
      await runDaemonLoop({ ...wrapped, heartbeat: () => true, sleep: async () => {}, maxTicks: 2 });
      if (JSON.stringify(gaps) !== JSON.stringify(['state-unreadable', 'tick_failed'])) violations.push('each outer iteration needs exactly one gap');
      if (begins || commits) violations.push('an outer skip or error must not begin or commit an inner tick');
      return { violations, gaps, begins, commits };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
