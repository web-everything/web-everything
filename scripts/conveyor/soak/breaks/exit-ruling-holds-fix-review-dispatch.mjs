import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export default {
  id: 'exit-ruling-holds-fix-review-dispatch',
  title: 'an exit ruling on the thread holds fix/review dispatch for that PR',
  card: 'EXIT-RULING-FIX-GATE',
  fixedBy: { sha: '869aaf5990,8105e1cc41', where: 'lane/exit-ruling-fix-gate-4',
    paths: ['scripts/conveyor/reconcile-core.mjs', 'scripts/conveyor/exit-ruling-mark.mjs'] },
  // marker-equivalent; convert to { marker: 'exitRulingRefuses' } once SOAK-FIXPRESENT-STRONG lands.
  fixPresent(root) {
    const f = join(root, 'scripts/conveyor/exit-ruling-mark.mjs');
    return existsSync(f) && readFileSync(f, 'utf8').includes('export function exitRulingRefuses(');
  },
  async run() {
    const root = process.env.SOAK_TREE_ROOT || ROOT;
    const { ghRepoSlug } = await import(pathToFileURL(join(root, 'scripts/lib/constellation-repos.mjs')).href);
    const { planReconcile } = await import(pathToFileURL(join(root, 'scripts/conveyor/reconcile-core.mjs')).href);
    const { OPERATOR_LOGINS } = await import(pathToFileURL(join(root, 'scripts/lib/marker-authorship.mjs')).href);
    const { ADVISORY_NOTE_MARKER } = await import(pathToFileURL(join(root, 'scripts/conveyor/advisory-round-count.mjs')).href);
    const head = '71fa2e3259b4f021f2d773ee02ee78d542453229';
    const number = 7586;
    const comment = body => ({ body, author: { login: OPERATOR_LOGINS[0] }, createdAt: '2026-12-02T21:04:22Z' });
    const pr = { number, state: 'OPEN', headRefName: 'lane/fixture-exit-ruling', headRefOid: head,
      baseRefName: 'main', rowsHead: head, rowsComplete: true, commentsComplete: true, mergeStateStatus: 'CLEAN',
      labels: [{ name: 'review:changes' }], files: [{ path: 'scripts/fixture.mjs' }],
      statusCheckRollup: [{ name: 'test', status: 'completed', conclusion: 'success', head_sha: head,
        completedAt: '2026-12-02T21:00:00Z' }],
      comments: [comment([ADVISORY_NOTE_MARKER, '', '**Verdict:** ❌ changes — blocking findings', '',
        'Repair the finding.', '', '**Advisory outcome:** `changes` — the producer\'s line.', '', '---', '',
        `Net basis: \`${'0'.repeat(40)}..${head}\` — 1 net changed file(s) vs current main`, '', 'The human ceremony.',
      ].join('\n'))] };
    // Independent wire fixture: the pre-fix tree need not have an exit-ruling module.
    const marker = comment([
      '⛔ conveyor — exit ruling recorded', '', 'Operator exit ruling.', '',
      `<!-- exit-ruling: ${JSON.stringify({ v: 1, repo: ghRepoSlug('we'), pr: number,
        head, fixRounds: 0, reviewRounds: 0, key: `review.loop.exit.PR${number}`, setAt: '2026-12-02 16:19 ET' })} -->`,
    ].join('\n'));
    const plan = row => planReconcile({ repo: 'we', prs: [row], agents: [], now: Date.parse('2026-12-02T21:30:00Z'),
      requiredChecks: ['test'], reviewTiming: { startAfter: 'ci-green' }, shadowDeps: {},
      verdictSettings: { recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }, reviewLabelHeal: 'off',
      ciHealCap: 3, ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: false, resetSource: 'fixture' },
      ciHealBudgetRestore: { enabled: false }, codeqlOwnBudget: { enabled: false },
      operatorRulingExtraRounds: { value: 1, source: 'fixture' },
      roundExtensionAnchor: { value: 'grant', source: 'fixture' },
      fixTiming: { joinCiAndReview: true, joinWaitMaxMin: 15 } });
    const baseline = plan(pr);
    const held = plan({ ...pr, comments: [...pr.comments, marker] });
    const dispatchesRound = entry => entry.prNumber === number && ['fix', 'review'].includes(entry.kind);
    const signature = entry => JSON.stringify([entry.kind, entry.prNumber, entry.mode ?? null]);
    const baselineDispatches = new Set(baseline.dispatch.map(signature));
    const violations = [];
    if (!baseline.dispatch.some(dispatchesRound)) violations.push('baseline-dispatches');
    if (held.dispatch.some(dispatchesRound)) violations.push('ruling-holds');
    if (held.dispatch.some(entry => !baselineDispatches.has(signature(entry)))) violations.push('hold-only-removes');
    if (!held.refusals.some(entry => entry.prNumber === number
      && ['exit-ruling-hold', 'exit-ruling-state'].includes(entry.kind))) violations.push('hold-recorded');
    return { violations };
  },
  judge(report) { return report.violations; },
};
