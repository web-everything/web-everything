// RC: a rerun whose every attempt completed cancelled is reported as cancelled, not pending.
// FA2 (reading daemon-soak's gate-only failure) is dropped from this step; see its own design step.
import { describe, expect, it } from 'vitest';
import { inspectMqReruns } from '../drain-mq-flake-rerun.mjs';

const removal = { repo: 'web-everything/web-everything', pr: 7747, head: 'cd5288873cfdd764b3d14d544aa88c0f3e375a13' };
const pending = 'rerun pending or incomplete; operator must inspect failed jobs before retrying';
const cancelled = 'rerun cancelled; failure evidence goes to the recovery route';
const check = (id, name, conclusion, later = false, extra = {}) => ({
  id: id + 1000, name, head_sha: removal.head, status: 'completed', conclusion,
  started_at: later ? '2026-11-01T12:03:00Z' : '2026-11-01T12:00:00Z',
  completed_at: later ? '2026-11-01T12:04:00Z' : '2026-11-01T12:01:00Z',
  details_url: `https://github.com/${removal.repo}/actions/runs/201/job/${id}`, ...extra,
});
const rerunGroup = (id, name, conclusion, extra = {}) => [
  check(id, name, 'failure'), check(id + 1, name, conclusion, true, extra),
];
function inspect(checks, reason) {
  // Deliberately no now: terminal cancellation must not depend on a deadline.
  const result = inspectMqReruns({ checks, repo: removal.repo, commit: removal.head,
    removedAt: Date.parse('2026-11-01T12:02:00Z'), maxFailures: 1 });
  expect(result).toMatchObject({ confirmed: false, candidates: [], candidateJobs: [] });
  expect(result.reason).toBe(reason);
}
describe('MQ cancelled rerun reason', () => {
  it('RC-1 one completed cancelled successor reports the recovery route without now', () => {
    inspect(rerunGroup(10, 'unit', 'cancelled'), cancelled);
  });
  it('RC-2 an in-progress successor keeps the pending reason', () => {
    inspect(rerunGroup(10, 'unit', null, { status: 'in_progress', completed_at: null }), pending);
  });
  it('RC-3 cancelled plus successful successors keep the pending reason', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), ...rerunGroup(20, 'coverage', 'success')], pending);
  });
  it('RC-4 cancelled plus in-progress successors keep the pending reason', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'),
      ...rerunGroup(20, 'coverage', null, { status: 'in_progress', completed_at: null })], pending);
  });
  it('RC-5 three groups with only cancelled successors report the recovery route', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), ...rerunGroup(20, 'coverage', 'cancelled'),
      ...rerunGroup(30, 'soak', 'cancelled')], cancelled);
  });
  it('RC-7a completed/cancelled with a null completion timestamp stays pending', () => {
    inspect(rerunGroup(10, 'unit', 'cancelled', { completed_at: null }), pending);
  });
  it('RC-7b two later cancelled attempts in one group stay pending', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), check(12, 'unit', 'cancelled', true,
      { started_at: '2026-11-01T12:05:00Z', completed_at: '2026-11-01T12:06:00Z' })], pending);
  });
});
