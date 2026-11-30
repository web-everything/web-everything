/** PR #7665: self-sync can skip or reject before the inner review tick begins.
 * Run the real daemon loop and real self-sync wrapper with hermetic IO; each
 * iteration must invalidate the previous contiguous snapshot exactly once.
 */
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
export default {
  id: 'review-wedge-outer-gap',
  title: 'self-sync skips and outer errors each invalidate review wedge evidence once',
  card: 'PR #7665 review findings',
  // HEAD is the repair commit once the file-only launcher creates it. A historical
  // red-green replay can pin that immutable revision with --revert=<repair-sha>.
  fixedBy: { sha: 'HEAD', where: 'lane/wedge-producer', paths: ['skills-src/conveyor/review-daemon.mjs', 'scripts/lib/wedge-producer.mjs'] },
  fixPresent(root) {
    const source = readFileSync(join(root, 'skills-src/conveyor/review-daemon.mjs'), 'utf8');
    return source.includes("wedgeProducer?.gap(result.reason ?? 'skipped')") && !source.includes('wedgeTickStarted');
  },
  async run({ log } = {}) {
    const { runDaemonLoop, buildCliDaemonEffects } = await import(pathToFileURL(join(ROOT, 'skills-src/conveyor/review-daemon.mjs')).href);
    const { withSelfSync } = await import(pathToFileURL(join(ROOT, 'scripts/lib/daemon-self-sync.mjs')).href);
    const { createWedgeProducer } = await import(pathToFileURL(join(ROOT, 'scripts/lib/wedge-producer.mjs')).href);
    const violations = [];
    const root = mkdtempSync(join(tmpdir(), 'soak-wedge-gap-'));
    const directory = join(root, 'wedge-input'); mkdirSync(directory);
    try {
      for (const mode of ['skip', 'outer-error', 'onTick-error']) {
        const producer = createWedgeProducer({ root, directory, cloneKey: 'c'.repeat(16), bootId: 'd'.repeat(32),
          readHead: () => 'a'.repeat(40), now: () => 100,
          readState: () => ({ adopted: { head: 'a'.repeat(40), at: '1970-01-01T00:00:00.000Z' }, building: null }), log: { error() {} } });
        producer.begin(); producer.stage({ reviewsOwed: 0, repos: [] }); producer.commit();
        let gaps = 0, commits = 0, began = 0;
        const observed = { ...producer, gap: reason => { gaps++; producer.gap(reason); },
          commit: () => { commits++; producer.commit(); } };
        const fx = buildCliDaemonEffects({ wedgeProducer: observed, log: { error() {} }, convertAdvisoryEnabled: false });
        fx.tickOnce = async () => {
          began++; producer.begin(); producer.stage({ reviewsOwed: 0, repos: [] });
          return { reviewsOwed: 0 }; // onTick must throw before committing this malformed result.
        };
        const wrapped = mode === 'onTick-error' ? fx : withSelfSync(fx, {
          root, env: {}, log: { error() {} }, onRestart() {}, versions: null, background: false,
          entries: ['skills-src/conveyor/review-daemon.mjs'], cloneIdentity: () => 'fixture',
          readState: () => { if (mode === 'outer-error') throw Error('outer read'); return {}; },
          rebuild: async () => ({ moved: false, reason: 'state-unreadable' }),
          acquireRead: () => ({ ok: true }), releaseRead() {},
        });
        await runDaemonLoop({ ...wrapped, heartbeat: () => true, maxTicks: 1 });
        if (gaps !== 1 || commits !== 0 || began !== (mode === 'onTick-error' ? 1 : 0)) {
          violations.push({ invariant: 'one-gap', detail: `${mode}: gaps=${gaps} commits=${commits} began=${began}` });
        }
        // Dropped ticks publish nothing. Recovery must consume the skipped seq
        // and publish only the new contiguous run, without bridging the seed.
        producer.begin(); producer.stage({ repos: [] }); producer.commit();
        try {
          const snapshot = JSON.parse(readFileSync(join(directory, 'review.json'), 'utf8'));
          if (snapshot.ticks.length !== 1 || snapshot.ticks[0].seq !== 3) violations.push({ invariant: 'snapshot-gap', detail: mode });
        } catch { violations.push({ invariant: 'snapshot-missing', detail: mode }); }
        log?.(`${mode}: gaps=${gaps}, commits=${commits}, inner ticks=${began}\n`);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
    return { violations };
  },
  judge: report => report.violations.map(v => `[${v.invariant}] ${v.detail}`),
};
