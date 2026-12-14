import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'review-seat-timeout-same-model-retry',
  title: 'a Claude juror timeout gets one opus dispatch and cannot revive after consumption',
  card: 'REVIEW-SEAT-TIMEOUT-RESUME',
  fixedBy: { sha: 'pending', where: 'lane', paths: ['scripts/operations/review-job.mjs', 'scripts/operations/review-seat-timeout-escalation.mjs'] },
  fixPresent: { marker: 'seatTimeoutEscalation' },
  async run({ sourceRoot = ROOT, dispatch, log } = {}) {
    const dispatchJob = dispatch ?? (await import(pathToFileURL(join(sourceRoot, 'scripts/operations/review-job.mjs')).href)).dispatchReviewJob;
    const root = mkdtempSync(join(tmpdir(), 'soak-seat-timeout-'));
    const violations = [], argv = [], head = 'a'.repeat(40);
    let consumed = null;
    try {
      const options = { pr: 7855, repo: 'web-everything/web-everything', root, home: root, dir: join(root, 'jobs'),
        now: Date.parse('2026-12-14T14:00:00Z'), env: {}, expectedHead: head,
        io: { liveHead: () => head, readPrThread: () => [], log: () => {} },
        checkoutExists: () => true, checkStaleness: () => ({ fresh: true, behind: 0 }),
        readCompletion: () => null, resolveSettingsEnv: () => ({}), isAlive: () => false,
        ciGate: () => ({ allowed: true, headSha: head }), leaseHeld: () => true,
        readEnded: () => ({ reason: 'juror-timeout', provider: 'claude', model: 'sonnet', reviewModel: null,
          runId: 'review-pr-pr7855-b86c53aa-fixture', lens: 'correctness', head: '1e99f181'.padEnd(40, '0'), timeoutMs: 1200000, wallMs: 1200014 }),
        readEscalation: () => consumed ? { state: 'ok', record: consumed } : { state: 'absent' },
        writeEscalation: (_slug, record) => { consumed = record; },
        spawnJob: input => { argv.push(input.argv); return 4242; },
      };
      dispatchJob(options);
      dispatchJob(options);
      if (argv[0]?.filter(flag => flag === '--review-model=opus').length !== 1) violations.push('first dispatch must add opus exactly once');
      if (argv[1]?.some(flag => flag === '--review-model=opus')) violations.push('consumed timeout escalated again');
      if (consumed?.runKey !== options.readEnded().runId) violations.push('raw timeout run id was not consumed');
      log?.(`seat timeout replay: ${violations.length} violations\n`);
      return { violations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge(report) { return report.violations; },
};
