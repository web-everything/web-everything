/** GitHub ruleset IO. Writes preserve the entire fresh writable projection, including unfamiliar rules. */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergeQueue, rulesetHash, validateTarget, refuse } from '../merge-queue.mjs';

const READ_ONLY = ['id', 'node_id', '_links', 'created_at', 'updated_at', 'source', 'source_type', 'current_user_can_bypass'];
export function createGithubMergeQueueAdapter(run, { env = {}, cwd, tmpRoot = tmpdir() } = {}) {
  const endpoint = target => { validateTarget(target); return `repos/${target.owner}/${target.repo}/rulesets/${target.rulesetId}`; };
  async function call(args) {
    try {
      const result = await run(args, { env: { ...env, WE_GH_JSON_RETRIES: '0', WE_GH_JSON_RETRY_BACKOFF_MS: '0' },
        cwd, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'], throttle: { personalRoute: false, noMemo: true, maxAttempts: 1, acquireTimeoutMs: 5000 } });
      const text = typeof result === 'string' || Buffer.isBuffer(result) ? String(result)
        : result?.status === 0 && !result.error && !result.signal ? result.stdout : null;
      if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024) refuse('unknown ruleset API result or output bound exceeded');
      return text;
    } catch { refuse('unknown ruleset API result (failure, timeout or output bound)'); }
  }
  async function readRuleset(target) {
    const text = await call(['api', endpoint(target)]);
    let body;
    try { body = JSON.parse(text); } catch { refuse('unknown ruleset JSON'); }
    mergeQueue(body);
    if (String(body.id) !== target.rulesetId) refuse('unknown ruleset id mismatch');
    const writable = Object.fromEntries(Object.entries(body).filter(([k]) => !READ_ONLY.includes(k)));
    return { body, observedHash: rulesetHash(body), writable, bodyHash: rulesetHash(writable) };
  }
  return { readRuleset, async writeRuleset(target, writable) {
    const path = endpoint(target); mergeQueue(writable);
    const dir = mkdtempSync(join(tmpRoot, 'forge-merge-queue-'));
    try {
      const file = join(dir, 'body.json'); writeFileSync(file, JSON.stringify(writable), { mode: 0o600 });
      await call(['api', '-X', 'PUT', path, '--input', file]);
      return await readRuleset(target);
    } finally { rmSync(dir, { recursive: true }); }
  } };
}
