import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SOURCE = 'scripts/lib/drain-mq-flake-rerun.mjs';

export default {
  id: 'drain-mq-failed-attempt-evidence',
  title: 'a rerun whose every attempt completed cancelled is reported as cancelled, not pending',
  card: 'DRAIN-MQ-FAILED-ATTEMPT-EVIDENCE',
  fixedBy: { sha: 'pending', where: 'lane/drain-mq-failed-attempt-evidence', paths: [SOURCE] },
  fixPresent: { marker: 'rerun cancelled; failure evidence goes to the recovery route' },
  async run() {
    const root = process.env.SOAK_TREE_ROOT || ROOT;
    const { inspectMqReruns } = await import(pathToFileURL(join(root, SOURCE)).href);
    const repo = 'acme/web', commit = 'a'.repeat(40);
    const check = (id, conclusion, later, extra = {}) => ({
      id, name: 'unit', head_sha: commit, status: 'completed', conclusion,
      started_at: later ? '2026-11-01T12:03:00Z' : '2026-11-01T12:00:00Z',
      completed_at: later ? '2026-11-01T12:04:00Z' : '2026-11-01T12:01:00Z',
      details_url: `https://github.com/${repo}/actions/runs/201/job/${id}`, ...extra,
    });
    const inspect = checks => inspectMqReruns({ checks, repo, commit, removedAt: Date.parse('2026-11-01T12:02:00Z'), maxFailures: 1 });
    const cancelled = inspect([check(10, 'failure', false), check(11, 'cancelled', true)]);
    const running = inspect([check(10, 'failure', false), check(11, null, true, { status: 'in_progress', completed_at: null })]);
    const violations = [];
    if (cancelled.reason !== 'rerun cancelled; failure evidence goes to the recovery route' || cancelled.confirmed !== false
      || cancelled.candidates.length) violations.push('cancelled-rerun-not-reported');
    if (!String(running.reason).startsWith('rerun pending or incomplete')) violations.push('running-rerun-not-pending');
    return { violations };
  },
  judge(report) { return report.violations; },
};
