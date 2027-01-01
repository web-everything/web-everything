/** PR #8266: an edited or deleted break comment must not clear the queue or qualify a clean carry. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const GATE = 'scripts/merge-gate-check.mjs';
export default {
  id: 'red-team-break-comment-loss',
  title: 'a recorded break survives edited and deleted result comments',
  card: 'PR #8266',
  fixedBy: { sha: 'HEAD', where: 'HEAD', paths: [GATE, 'scripts/lib/red-team-break-records.mjs',
    'scripts/lib/red-team-check-run.mjs', 'scripts/lib/drain-red-team-evidence.mjs',
    'scripts/lib/review-red-team-on-skip.mjs', 'scripts/operations/review-job.mjs'] },
  fixPresent: { marker: 'readRedTeamBreakRecords' },
  async run({ sourceRoot = ROOT, log } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { readRedTeamThreadFact, redTeamResultAccount } = await load(GATE);
    const { redTeamEnqueueHold } = await load('scripts/lib/drain-queue-safety.mjs');
    const { renderRedTeamComment } = await load('scripts/operations/review-extra-seats.mjs');
    const { OUR_ACCOUNTS } = await load('scripts/lib/github-app-identity.mjs');
    const author = OUR_ACCOUNTS.find(a => a.id === redTeamResultAccount());
    const root = mkdtempSync(join(tmpdir(), 'soak-break-comment-'));
    const repo = 'example/widgets', head = 'a'.repeat(40), pr = 7;
    const makeResult = findings => renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'fixture',
      findings, recheckStatus: 'ok', foldedVerdict: findings.length ? 'changes' : 'accept' });
    const original = { id: 'IC_break', author, createdAt: '2026-12-10T01:00:00Z', body: makeResult([
      { summary: 'break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true },
    ]) };
    const clean = { id: 'IC_clean', author, createdAt: '2026-12-10T02:00:00Z', body: makeResult([]) };
    const violations = [];
    try {
      for (const [name, comments, records, expected] of [
        ['deleted', [clean], [original], false],
        ['edited marker', [{ ...original, body: 'Review parked.' }, clean], [original], false],
        ['ordinary edited park note', [{ ...original, body: 'Review parked.' }, clean], [], true],
      ]) {
        const fact = readRedTeamThreadFact({ repo, num: pr, head, labels: [], readComments: () => comments,
          readHold: () => ({ ok: true }), readBreakRecords: () => records, readUnedited: () => ['IC_clean'], scope: () => null,
          enqueueHold: args => redTeamEnqueueHold({ ...args, env: { WE_SHARED_RUNS_DIR: join(root, 'runs') } }) });
        if (fact.ok !== expected) violations.push(`${name}: expected ok=${expected}, got ${fact.ok}`);
        log?.(`${name}: ok=${fact.ok}`);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
    return { violations };
  },
  judge: report => report.violations,
};
