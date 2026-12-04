/** Replay prevention openings against exhausted day/open bounds using only a temporary bare remote. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default {
  id: 'card-batch-prevention-cap-unbounded',
  title: 'prevention batch admission refuses exhausted open and ET-day bounds',
  card: 'PREVENTION-BATCH-MAX-OPEN-PRS (rule 7 of #collector-pr-card-batching-streams)',
  fixedBy: { sha: 'working-tree', where: 'current tree', paths: ['scripts/operations/card-batch.mjs', 'scripts/operations/card-batch-io.mjs', 'scripts/lib/card-batch-settings.mjs'] },
  fixPresent(root) { return readFileSync(join(root, 'scripts/operations/card-batch.mjs'), 'utf8').includes('planBatchCap'); },
  async run({ log = () => {} } = {}) {
    const root = process.env.SOAK_TREE_ROOT || new URL('../../../../', import.meta.url).pathname;
    const { admitCard } = await import(pathToFileURL(join(root, 'scripts/operations/card-batch-io.mjs')).href);
    const scratch = mkdtempSync(join(tmpdir(), 'soak-prevention-cap-'));
    const lane = join(scratch, 'lane'), remote = join(scratch, 'origin.git');
    mkdirSync(lane);
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@localhost', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@localhost' };
    const violations = [];
    try {
      execFileSync('git', ['init', '--bare', '-q', remote], { cwd: lane, env, timeout: 15000, maxBuffer: 1048576 });
      execFileSync('git', ['init', '-q'], { cwd: lane, env, timeout: 15000, maxBuffer: 1048576 });
      writeFileSync(join(lane, 'base'), 'base');
      execFileSync('git', ['add', 'base'], { cwd: lane, env, timeout: 15000, maxBuffer: 1048576 });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: lane, env, timeout: 15000, maxBuffer: 1048576 });
      const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: lane, env, encoding: 'utf8', timeout: 15000, maxBuffer: 1048576 }).trim();
      execFileSync('git', ['push', '-q', remote, 'HEAD:refs/heads/main'], { cwd: lane, env, timeout: 15000, maxBuffer: 1048576 });
      mkdirSync(join(lane, 'backlog')); writeFileSync(join(lane, 'backlog/599-cap.md'), 'card');
      for (const [name, batchCap, rows, reason] of [
        ['day', { maxPerDay: 6, maxOpenPrs: null }, Array.from({ length: 6 }, (_, i) => ({ ref: `lane/card-batch-prevention-${i + 10}`, repo: 'org/repo', created: '2026-12-03T17:00:00Z' })), 'batch-cap-day'],
        ['open', { maxPerDay: null, maxOpenPrs: 2 }, [{ ref: 'lane/card-batch-prevention-7', repo: 'org/repo' }, { ref: 'lane/card-batch-prevention-5-r1', repo: 'org/repo' }], 'batch-cap-open'],
      ]) {
        const result = await admitCard({ kind: 'prevention', laneDir: lane, baseSha, cardPath: 'backlog/599-cap.md', cardId: '599', idemKey: '599', source: { repo: 'org/repo' } },
          { stateDir: join(scratch, name), remote, owner: 'soak', clock: () => Date.parse('2026-12-03T18:00:00Z'), batchCap, readCapPage: () => rows, log });
        if (result.reason !== reason) violations.push(`${name}: expected ${reason}, got ${result.action}/${result.reason}`);
        const ref = execFileSync('git', ['for-each-ref', '--format=%(refname)', 'refs/heads/lane/card-batch-prevention-*'], { cwd: remote, env, encoding: 'utf8', timeout: 15000, maxBuffer: 1048576 }).trim();
        if (ref) violations.push(`${name}: new batch ref ${ref}`);
      }
    } finally { rmSync(scratch, { recursive: true, force: true }); }
    return { violations };
  },
  judge(report) { return report.violations; },
};
