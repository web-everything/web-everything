import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnGateBounded } from '../../verify-dispatch.mjs';
import { formatBudgetLine } from '../../../lib/verify-settings.mjs';
import { selectionNotice, summarizeSelection } from '../../../lib/verify-selection-log.mjs';
import { keepAliveScript } from '../../../lib/test-keepalive.mjs';

const SOURCE = 'scripts/conveyor/verify-dispatch.mjs';

export default {
  id: 'verify-start-marker-filename',
  title: 'a selection filename cannot suppress the authenticated dispatch budget',
  card: 'PR 7771 send-back x1b8hlo',
  fixedBy: { sha: 'verify-start-marker-filename', where: SOURCE, paths: [SOURCE] },
  fixPresent(root) { return readFileSync(join(root, SOURCE), 'utf8').includes('stderrTailAtLineStart'); },
  async run() {
    const root = mkdtempSync(join(tmpdir(), 'soak-verify-start-marker-'));
    const budget = { ms: 3000, source: 'sized', reason: null, testCount: 1,
      needMs: 3000, floorMs: 1000, capMs: 7200000, workers: null };
    try {
      const results = await Promise.all([
        ['control', 'package.json', false],
        ['pipe', 'gate execution starting.config.mjs', false],
        ['file', '⏱ gate execution starting.config.mjs', true],
      ].map(async ([name, filename, file]) => {
        const summary = summarizeSelection({ gate: { decision: { mode: 'full',
          changedFiles: [filename], reasons: [`unscoped file: ${filename}`] } } });
        const notice = selectionNotice({ sha: 'f78b65dc', summary });
        const script = join(root, `${name}.mjs`);
        writeFileSync(script, `const nonce = ' [nonce=' + process.env.WE_VERIFY_MARKER_NONCE + ']';\n`
          + `process.stderr.write(${JSON.stringify(notice + '\n')});\n`
          + `process.stderr.write(${JSON.stringify(formatBudgetLine(budget, 'NONCE'))}.replace('NONCE', nonce));\n`
          + `process.stderr.write('⏱ gate execution starting (suites: fixture)\\n');\n`
          + keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 6000,
            postlude: 'setTimeout(() => process.exit(0), 2500);' }));
        try {
          const result = await spawnGateBounded([script], { cwd: root, queueCeilingMs: 5000, gateCeilingMs: 1500,
            ...(file ? { logPath: join(root, `${name}.log`), tailIntervalMs: 10 } : {}) });
          return { name, ceilingMs: result.gateCeilingMs, phaseBudget: result.phaseBudget };
        } catch (error) {
          return { name, error: error.message, phase: error.timedOutPhase, phaseBudget: error.phaseBudget };
        }
      }));
      return { results, violations: results.filter(r => r.error || r.ceilingMs !== 4000 || r.phaseBudget?.ms !== 3000)
        .map(r => `${r.name}: healthy child lost its 4000ms sized ceiling (${r.error ?? r.ceilingMs})`) };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge(report) { return report.violations; },
};
