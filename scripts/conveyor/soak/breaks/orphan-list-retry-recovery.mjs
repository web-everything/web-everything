/** PR #7576: persisted listing failures escalate without latching the repository offline.
 * Recovery gate: fail N+1 passes, serialize every cursor, then require a healthy dependency to complete.
 * Keep this gate for any future persisted retry/refusal state in the orphan guard.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBouncedListing, runOrphanFixRoundPass } from '../../orphan-fix-round.mjs';

export default {
  id: 'orphan-list-retry-recovery',
  title: 'persisted orphan listing exhaustion never probes a recovered dependency',
  card: 'PR #7576',
  fixedBy: { sha: 'pending', where: 'lane/orphan-list-incomplete', paths: ['scripts/conveyor/orphan-fix-round.mjs'] },
  fixPresent: root => readFileSync(join(root, 'scripts/conveyor/orphan-fix-round.mjs'), 'utf8')
    .includes('attempt = Math.min(continuation.attempt + 1, LISTING_ATTEMPTS)'),
  async run({ log } = {}) {
    const slug = 'org/retry';
    let calls = 0, cursor = null;
    const results = [], violations = [];
    const listBounced = (repo, input) => readBouncedListing(repo, { ...input, now: () => 0,
      timeoutMs: 1000, maxPages: 1, exec: (_cmd, _args, options) => {
        calls++;
        if (options.timeout > 1000) violations.push('retry escaped the shared time bound');
        if (calls <= 4) throw new Error('HTTP 503');
        return '[]';
      } });
    for (let pass = 0; pass < 5; pass++) {
      const result = await runOrphanFixRoundPass({ env: {}, repos: [{ key: 'fixture', slug }],
        now: () => 0, listBounced, cursor,
        isOwned: () => { throw new Error('empty listing must not read claims'); } });
      results.push({ complete: result.complete, reason: result.reason });
      cursor = JSON.parse(JSON.stringify(result.repoCursors));
    }
    if (calls !== 5) violations.push(`five passes must make five bounded probes; got ${calls}`);
    if (results.slice(0, 4).some(result => result.complete)) violations.push('failure certified completeness');
    if (!results[4].complete || cursor !== null) violations.push('healthy listing did not recover and clear persisted state');
    log?.(`requests=${calls}; states=${results.map(result => result.reason).join(',')}`);
    return { violations, calls, results };
  },
  judge: report => report.violations,
};
