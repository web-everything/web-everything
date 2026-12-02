/** Host IO for fix-hold-release: fresh reads, bounded calls, one attempt per write. */
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runGhSync } from '../lib/gh-throttle.mjs';
import { appendDaemonEvent } from '../lib/daemon-events.mjs';
import { acquireLockDir, makeLockEntry, releaseLockDirIf } from '../readiness/file-locks.mjs';
import { FIX_HOLD_RELEASE_OP, runFixHoldRelease } from './fix-hold.mjs';

export function createFixHoldSinks({ env = process.env, gh = runGhSync, now = () => new Date(), hostUser = () => userInfo().username,
  append = event => appendDaemonEvent(event, { env, now }), lockDir = join(tmpdir(), 'we-fix-hold-release-locks'),
  lock = (key, action) => {
    const token = randomUUID();
    const entry = makeLockEntry(token, key, now().toISOString(), null, { writerToken: token });
    // Acquire only: unknown, stale and incomplete ownership all require operator inspection, never takeover.
    if (!acquireLockDir(lockDir, key, entry)) throw new Error('fix-hold-release lock unavailable; inspect the host lock before retrying');
    try { return action(); }
    finally {
      if (!releaseLockDirIf(lockDir, key, entry)) throw new Error('fix-hold-release lock release unconfirmed; inspect the host lock and PR');
    }
  },
} = {}) {
  const call = args => {
    const text = gh(['api', ...args], {
      encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      throttle: { maxAttempts: 1, env: { ...env, WE_GH_READ_MEMO_DIR: '' } },
    });
    if (typeof text !== 'string' || text.length > 4 * 1024 * 1024) throw new Error('unreadable or oversized gh response; inspect the PR manually');
    return text;
  };
  const read = path => JSON.parse(call([path]));
  const httpStatus = (response, method) => {
    const statuses = [...response.matchAll(/^HTTP\/\S+\s+(\d{3})\b/gm)];
    if (statuses.length !== 1) throw new Error(`unreadable ${method} response; inspect the PR manually`);
    return Number(statuses[0][1]);
  };
  const io = {
    env, append,
    hostUser: () => {
      try { return hostUser() || env.USER || env.USERNAME || 'unknown'; }
      catch { return env.USER || env.USERNAME || 'unknown'; }
    },
    // No wait/reclaim loop is needed by this manual operation: contention fails closed for operator inspection.
    withLock: (key, action) => lock(key, action),
    readPr: (repo, pr) => read(`repos/${repo}/pulls/${pr}`),
    readLabels: (repo, pr) => read(`repos/${repo}/issues/${pr}/labels?per_page=100`),
    removeLabel: (repo, pr, label) => {
      const response = call(['--include', '--method', 'DELETE', `repos/${repo}/issues/${pr}/labels/${encodeURIComponent(label)}`]);
      return httpStatus(response, 'DELETE');
    },
    addLabels: (repo, pr, labels) => {
      const response = call(['--include', '--method', 'POST', `repos/${repo}/issues/${pr}/labels`,
        ...labels.flatMap(label => ['-f', `labels[]=${label}`])]);
      return httpStatus(response, 'POST');
    },
  };
  return { [FIX_HOLD_RELEASE_OP]: input => runFixHoldRelease(input, io) };
}
