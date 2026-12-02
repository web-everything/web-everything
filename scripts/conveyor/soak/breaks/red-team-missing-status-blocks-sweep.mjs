/** A stale pending label with no current-head status must not stop unrelated operator records. */
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deadRunFixture } from './red-team-dead-speculative-run-never-settled.mjs';
const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
export default {
  id: 'red-team-missing-status-blocks-sweep', title: 'missing current-head red-team status leaves unrelated operator records visible',
  card: 'PR #7724', fixedBy: { sha: 'PR-7724-fix', where: 'pr-stall-sweep' },
  fixPresent: root => fs.readFileSync(join(root, 'scripts/conveyor/pr-stall-sweep.mjs'), 'utf8').includes('snapshot === null'),
  async run(options = {}) {
    const f = await deadRunFixture(options);
    try {
      fs.unlinkSync(f.path);
      const operator = { ...f.row, number: f.key.pr + 1, labels: ['status:needs-you'] };
      const read = f.options.read;
      f.options.read = () => ({ ...read(), prs: [f.row, operator] });
      f.options.settleDeadRun = () => { throw Error('missing status must not settle'); };
      const { runStallSweep } = await import(pathToFileURL(join(options.sourceRoot ?? ROOT, 'scripts/conveyor/pr-stall-sweep.mjs')).href);
      const out = await runStallSweep(f.options);
      const visible = out.records.some(r => r.phase === 'operator' && r.pr === operator.number && r.action === 'needs-you');
      return { violations: [
        ...(out.incomplete ? ['missing status marked the sweep incomplete'] : []),
        ...(!visible ? ['unrelated needs-you operator record was suppressed'] : []),
      ] };
    } finally { f.cleanup(); }
  },
  judge: report => report.violations,
};
