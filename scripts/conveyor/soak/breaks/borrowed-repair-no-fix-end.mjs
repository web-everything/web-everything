/** Live plateau-app #383: a borrowed repair pushed, posted no fix-end, and a second repair started from the old verdict. */
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const PATHS = ['scripts/operations/fix-run.mjs'];
const OLD = 'a'.repeat(40), HEAD = 'b'.repeat(40);

export default {
  id: 'borrowed-repair-no-fix-end',
  title: 'after a borrowed repair pushes, the planner owes the new head a review, not a second repair',
  card: 'live plateau-app #383 second repair from an old verdict',
  fixedBy: { sha: 'HEAD', where: 'lane/repair-old-verdict', paths: PATHS },
  fixPresent: { marker: 'borrowedFixEndBody' },
  async run({ sourceRoot = ROOT, log } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { runFixCli } = await load(PATHS[0]);
    const { planReconcile } = await load('scripts/conveyor/reconcile-core.mjs');
    const { ADVISORY_NOTE_MARKER } = await load('scripts/conveyor/advisory-round-count.mjs');
    const author = { login: 'web-everything' };
    const posted = [];
    const violations = [];
    let pending = null, recovering = false, visibleHead = OLD, pushes = 0, spawns = 0;
    const verdict = { author, createdAt: '2026-11-20T10:00:00Z',
      body: `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** changes\n\n**Advisory outcome:** \`changes\`\n\n- [blocker] wrong export\n\n---\n\nNet basis: \`${'c'.repeat(40)}..${OLD}\`` };
    const run = (cmd, args) => {
      if (cmd === 'gh' && args.includes('headRefOid,labels,state')) return JSON.stringify({ headRefOid: visibleHead, labels: [{ name: 'review:human' }, { name: 'advisory:changes' }] });
      if (cmd === 'gh' && args.includes('comment')) { posted.push(readFileSync(args.at(-1), 'utf8')); return ''; }
      if (cmd === 'gh') return JSON.stringify({ title: 'T', body: 'B', headRefOid: recovering ? HEAD : OLD });
      if (args.includes('acquire')) return JSON.stringify({ path: '/fixture/lane', holder: 'fixture-lease' });
      if (args.includes('--absolute-git-dir')) return tmpdir();
      // The agent committed itself: the pinned lane reads the old head, the read after the agent the new one.
      if (args.includes('--verify') && args.includes('HEAD')) return recovering ? HEAD : OLD;
      if (args[0] === 'rev-parse') return HEAD;
      if (cmd === 'git' && args.includes('push')) pushes += 1;
      return '';
    };
    const argv = ['--pr=383', '--session=fixture-fixer', '--ref=lane/x', '--prompt-file=/fixture/prompt.md', '--provider=codex', '--repo=fixture/example', '--lane-repo=/fixture/repo'];
    const io = {
      run, sleep: async () => {}, weRoot: '/fixture/we', readPrompt: () => 'BRIEF', removePrompt: () => {},
      readPrText: async () => ({ title: 'T', body: 'B', titleAndBodyWithheld: false }),
      // The finding is by our App, in the shape the complete comment read gives.
      readComments: async () => [{ author: { login: 'web-everything[bot]', type: 'Bot', id: 332649731 }, createdAt: '2026-01-01',
        body: '🔁 review — changes requested\nFix the export' }, verdict,
        ...posted.map(body => ({ author, createdAt: '2026-11-20T11:00:00Z', body }))],
      resolveProvider: () => ({ spawn: async () => { spawns += 1; } }), readLease: () => ({ holder: 'fixture-lease' }),
      pendingRearm: { read: () => pending,
        write: (_repo, _pr, sha, at, kind, facts) => { pending = structuredClone({ sha, at, kind, ...facts }); },
        clear: () => { pending = null; } }, recordPush: () => {},
      timingPolicy: { pushAfterCi: false }, persistEvidence: () => {}, releaseClaim: async () => ({ released: [] }),
      recordOutcome: () => {}, recordRouted: () => ({}), appendLoopRow: () => {}, write: () => {}, writeErr: () => {},
    };
    await runFixCli(argv, io);
    const originalDebt = JSON.stringify(pending);
    if (!pending) violations.push('the push lost its completion debt while GitHub showed the old head');
    recovering = true;
    await runFixCli(argv, io);
    if (!pending || JSON.stringify(pending) !== originalDebt) violations.push('the stale recovery lost or changed the completion debt');
    if (posted.length) violations.push('comments were posted before GitHub showed the pushed head');
    log?.(`after stale recovery: debt=${pending ? 'retained' : 'lost'}, comments=${posted.length}\n`);
    visibleHead = HEAD;
    await runFixCli(argv, io);
    if (pending) violations.push('completion debt remained after GitHub showed the pushed head');
    if (pushes !== 1 || spawns !== 1) violations.push(`recovery repeated the repair: pushes=${pushes}, agents=${spawns}`);
    if (posted.length !== 2) violations.push(`expected one mark and one fix-end, got ${posted.length} comments`);
    const comments = [verdict, ...posted.map(body => ({ author, createdAt: '2026-11-20T11:00:00Z', body }))];
    const plan = thread => planReconcile({
      prs: [{ number: 383, state: 'OPEN', headRefName: 'lane/x', headRefOid: HEAD, rowsComplete: true, rowsHead: HEAD,
        labels: [{ name: 'review:human' }, { name: 'advisory:changes' }], mergeStateStatus: 'CLEAN',
        statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }], commits: [], comments: thread }],
      agents: [], requiredChecks: ['gate'], reviewTiming: { startAfter: 'ci-green' }, now: Date.parse('2026-11-20T20:00:00Z'),
      advisoryReviewOnHumanHandoff: 'on', advisoryFixCap: 1,
    }).dispatch.map(d => d.kind).join(',');
    const got = plan(comments);
    log?.(`after the borrowed repair: dispatch=${got || 'none'}\n`);
    if (got !== 'review') violations.push(`after the borrowed repair: dispatched ${got || 'nothing'}, expected review`);
    // The next review asks for changes again: with a limit of one repair, none may start.
    const again = plan([...comments, { author, createdAt: '2026-11-20T12:00:00Z', body: verdict.body.replace(`..${OLD}`, `..${HEAD}`) }]);
    log?.(`after the next verdict: dispatch=${again || 'none'}\n`);
    if (again.includes('fix')) violations.push('a second repair started past a limit of one');
    return { violations };
  },
  judge: report => report.violations,
};
