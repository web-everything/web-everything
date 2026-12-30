/** PR #8176: one overtaken repair must not exhaust the cap through duplicate advisory text. */
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const SOURCE = 'scripts/conveyor/advisory-fix-mark.mjs';

export default {
  id: 'overtaken-repair-duplicate-advisories',
  title: 'one overtaken repair spends one advisory episode despite duplicate bodies and timestamps',
  card: 'PR #8176 red-team send-back x1b8hlo',
  fixedBy: { sha: 'uncommitted', where: 'lane/we-repair-debt-7days', paths: [SOURCE] },
  fixPresent: { marker: 'advisoryNoteKey' },
  async run({ sourceRoot = ROOT, log } = {}) {
    const load = rel => import(pathToFileURL(join(sourceRoot, rel)).href);
    const { advisoryNoteKey, buildOvertakenRepairComment, countCompletedAdvisoryEpisodes } = await load(SOURCE);
    const { ADVISORY_NOTE_MARKER } = await load('scripts/conveyor/advisory-round-count.mjs');
    const { planReconcile } = await load('scripts/conveyor/reconcile-core.mjs');
    const head = 'a'.repeat(40), base = 'b'.repeat(40);
    const author = { login: 'web-everything' };
    const body = `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** changes\n\n**Advisory outcome:** \`changes\`\n\n`
      + `- [blocker] repair the export\n\nNet basis: \`${base}..${head}\` — 1 net changed file(s)`;
    const notes = ['IC_A', 'IC_B', 'IC_C'].map(id => ({ id, author, body, createdAt: '2026-12-29T12:00:00Z' }));
    const newer = { id: 'IC_D', author, body: body.replace('repair the export', 'repair the newer finding'), createdAt: '2026-12-29T12:01:00Z' };
    const record = { author, body: buildOvertakenRepairComment({ noteKey: advisoryNoteKey(notes[0]) }), createdAt: '2026-12-29T12:02:00Z' };
    const comments = [...notes, newer, record];
    const count = countCompletedAdvisoryEpisodes(comments);
    const control = countCompletedAdvisoryEpisodes([notes[0], newer, record]);
    const plan = planReconcile({
      prs: [{ number: 8176, state: 'OPEN', headRefName: 'lane/repair', headRefOid: head,
        rowsComplete: true, rowsHead: head, labels: [{ name: 'review:human' }, { name: 'advisory:changes' }],
        mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }],
        commits: [], comments }],
      agents: [], requiredChecks: ['gate'], reviewTiming: { startAfter: 'ci-green' },
      now: Date.parse('2026-12-29T13:00:00Z'), advisoryReviewOnHumanHandoff: 'on', advisoryFixCap: 3,
    });
    const violations = [];
    if (count !== 1 || control !== 1) violations.push(`one record counted ${count} episodes (control ${control}), expected 1`);
    if (plan.dispatch.filter(row => row.kind === 'fix').length !== 1) {
      violations.push(`newer finding did not get one repair: ${JSON.stringify(plan.refusals)}`);
    }
    log?.(`episodes=${count}, control=${control}, repair dispatches=${plan.dispatch.filter(row => row.kind === 'fix').length}`);
    return { violations, count, control };
  },
  judge(report) { return report.violations; },
};
