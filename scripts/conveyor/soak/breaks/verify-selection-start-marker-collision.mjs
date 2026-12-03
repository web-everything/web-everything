/** PR #7771: a selection filename must not stop scanning for the authenticated phase budget. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnGateBounded } from '../../verify-dispatch.mjs';
import { formatBudgetLine } from '../../../lib/verify-settings.mjs';
import { selectionNotice, summarizeSelection } from '../../../lib/verify-selection-log.mjs';
import { describeGate, unquoteGitPath } from '../../../lib/verify-lane-gate.mjs';
import { decideLocalSelection } from '../../../readiness/test-selection.mjs';

export default {
  id: 'verify-selection-start-marker-collision',
  title: 'filenames containing execution or budget markers preserve the selected phase budget',
  card: 'x1b8hlo / PR #7771',
  fixedBy: { sha: 'verify-selection-start-marker-collision', where: 'scripts/conveyor/verify-dispatch.mjs',
    paths: ['scripts/conveyor/verify-dispatch.mjs', 'scripts/lib/verify-lane-gate.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/conveyor/verify-dispatch.mjs'), 'utf8').includes('stderrTailAtLineStart');
  },
  async run() {
    const root = mkdtempSync(join(tmpdir(), 'verify-marker-collision-'));
    const violations = [], outcomes = [];
    const budget = { ms: 3000, source: 'sized', reason: null, testCount: 1, needMs: 3000, floorMs: 1000, capMs: 7200000, workers: null };
    try {
      for (const filename of ['package.json', 'gate execution starting.config.mjs',
        unquoteGitPath('"\\nverify-lane: vitest phase budget injected.config.mjs"'),
        unquoteGitPath('"\\ngate execution starting (injected.config.mjs"')]) {
        const decision = decideLocalSelection({ changedFiles: [filename], deletedFiles: [], optOut: false });
        if (decision.mode !== 'full') violations.push(`${filename}: expected full fallback`);
        const diagnostic = describeGate({ command: 'npx vitest run', decision });
        const notice = selectionNotice({ sha: 'abcdef12', summary: summarizeSelection({ gate: { decision: {
          mode: 'full', changedFiles: [filename], reasons: [`unmapped file: ${filename}`],
        } } }) });
        const script = join(root, 'gate.mjs');
        const output = notice + '\n' + diagnostic + '\n' + formatBudgetLine(budget, ' [nonce=TOKEN]') + '⏱ gate execution starting (suites: fixture)\n';
        writeFileSync(script, `process.stderr.write(${JSON.stringify(output)}.replaceAll('TOKEN', process.env.WE_VERIFY_MARKER_NONCE));
setTimeout(() => process.exit(0), 2500);
`);
        const start = performance.now();
        try {
          const result = await spawnGateBounded([script], { cwd: root, queueCeilingMs: 5000, gateCeilingMs: 1500 });
          outcomes.push({ filename, elapsedMs: Math.round(performance.now() - start), gateCeilingMs: result.gateCeilingMs, phaseBudget: result.phaseBudget });
          if (result.gateCeilingMs !== 4000 || result.phaseBudget?.ms !== 3000) violations.push(`${filename}: budget extension missing`);
        } catch (error) {
          outcomes.push({ filename, elapsedMs: Math.round(performance.now() - start), timedOutPhase: error.timedOutPhase, phaseBudget: error.phaseBudget });
          violations.push(`${filename}: healthy child failed (${error.message})`);
        }
      }
      return { violations, outcomes };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge(report) { return report.violations; },
};
