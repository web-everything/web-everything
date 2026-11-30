/** Shared raw Actions job-log transport. Callers retain their own throttle and output bounds. */
import { execFileSyncThrottled } from './gh-throttle.mjs';

/** Build argv for synchronous or asynchronous gh wrappers without changing log bytes. */
export function ciJobLogApiArgs(path) {
  return ['api', '--allow-escape-sequences', path];
}

/** Closed-list diagnostics only: unreadable evidence remains unreadable and raw errors stay private. */
export function ciLogReadFailureKind(error) {
  try {
    const field = (key, allowBuffer = false) => {
      try {
        const value = error?.[key];
        return typeof value === 'string' ? value
          : allowBuffer && Buffer.isBuffer(value) ? value.subarray(0, 4096).toString('utf8') : '';
      } catch { return ''; }
    };
    const code = field('code'), signal = field('signal');
    const text = [field('message', true), field('stderr', true)].join('\n');
    const status = /\(HTTP ([0-9]{3})\)/i.exec(text)?.[1];
    if (/terminal escape sequences/i.test(text)) return 'escape-refused';
    if (code === 'ENOBUFS' || /maxBuffer/i.test(text)) return 'too-large';
    if (code === 'ETIMEDOUT' || signal.length > 0) return 'timeout';
    if (status === '429' || status === '403' && /rate limit/i.test(text)) return 'rate-limited';
    if (status === '410') return 'gone';
    if (status === '404') return 'not-found';
    if (status === '401' || status === '403') return 'auth';
    if (/^unreadable log$/im.test(text)) return 'empty';
    return 'other';
  } catch { return 'other'; }
}

/** Default bounds for a whole-job log read; a caller's opts override single keys, never drop the rest. */
export const CI_JOB_LOG_EXEC_OPTS = Object.freeze({ encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Read the whole job log (including passing steps); failures remain explicit evidence.
 * `exec(command, args, opts)` must forward `opts` to the child process: whole-job logs routinely exceed
 * Node's 1 MiB default maxBuffer, which would otherwise fail as ENOBUFS.
 */
export function readCiJobLog({ repo, jobId, path = `repos/${repo}/actions/jobs/${jobId}/logs`, exec = execFileSyncThrottled,
  opts = {} } = {}) {
  const success = value => ({ ok: true, text: String(value), filtered: false });
  const failure = error => ({ ok: false, reason: 'log-unreadable', detail: String(error?.message ?? error) });
  try {
    const value = exec('gh', ciJobLogApiArgs(path), { ...CI_JOB_LOG_EXEC_OPTS, ...opts });
    return value && typeof value.then === 'function' ? value.then(success, failure) : success(value);
  } catch (error) {
    return failure(error);
  }
}
