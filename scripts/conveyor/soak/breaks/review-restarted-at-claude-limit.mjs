/** Live 2026-12-27/28: a review whose required Claude seat was at its limit was started again about every three minutes. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'review-restarted-at-claude-limit',
  title: 'a review whose required Claude seat is at its account limit is started again and again',
  card: 'C-1409',
  fixedBy: { sha: 'HEAD', where: 'working tree', paths: ['scripts/lib/claude-limit-hold.mjs', 'scripts/operations/review-job.mjs'] },
  fixPresent: { marker: 'createClaudeLimitHold' },
  async run({ sourceRoot = ROOT } = {}) {
    const load = (p) => import(pathToFileURL(join(sourceRoot, p)).href);
    const { dispatchReviewJob } = await load('scripts/operations/review-job.mjs');
    const { CONVEYOR_STATE_ROOT_ENV } = await load('scripts/lib/daemon-last-good.mjs');
    const { ghRepoSlug } = await load('scripts/lib/constellation-repos.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'claude-limit-break-'));
    const repo = ghRepoSlug('we'), head = 'a'.repeat(40), now = Date.parse('2026-12-27T20:30:00Z'), since = now - 60_000;
    try {
      // The state the refused first start leaves behind (made-up values). Already alerted: a replay publishes nothing.
      mkdirSync(join(dir, '.conveyor'), { recursive: true });
      writeFileSync(join(dir, '.conveyor', 'claude-limit-hold.json'), JSON.stringify({
        hold: { account: null, since, until: now + 3_600_000 * 100, tries: 1, nextAt: since + 3_600_000 },
        heads: { [`${repo}#7`]: { head, since, failures: 1, alerted: true } },
      }));
      let jobs = 0;
      for (let tick = 0; tick < 20; tick += 1) {
        dispatchReviewJob({ pr: 7, repo, root: '/daemon', dir: join(dir, 'jobs'), expectedHead: head, io: { liveHead: () => head },
          env: { [CONVEYOR_STATE_ROOT_ENV]: dir, PATH: '' }, now: now + tick * 180_000, checkStaleness: () => ({ action: 'ok', behind: 0 }),
          checkoutExists: () => true, readCompletion: () => null, ciGate: () => ({ allowed: true }), resolveSettingsEnv: () => null,
          isAlive: () => false, spawnJob: () => { jobs += 1; return 31; } });
      }
      return { jobs };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
  judge: (report) => (report.jobs ? [`${report.jobs} review jobs were started while the Claude limit hold stood`] : []),
};
