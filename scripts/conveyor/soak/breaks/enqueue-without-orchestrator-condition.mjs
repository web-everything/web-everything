/** #7654 replay: a ready PR needs its host-local condition satisfied at this head. */
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const HEAD = 'b'.repeat(40), BASE = 'e'.repeat(40);
const FIELD = /\bmutation\b[^{]*\{\s*(\w+)/;
export default {
  id: 'enqueue-without-orchestrator-condition',
  title: 'an orchestrator condition binds every drain enqueue at the judged head',
  card: '#7654 / PRE-ENQUEUE-CONDITION-GATE',
  fixedBy: { sha: 'PRE-ENQUEUE-CONDITION-GATE', where: 'late per-PR condition read',
    paths: ['scripts/lib/drain-merge-strategy.mjs', 'scripts/lib/enqueue-conditions.mjs'] },
  fixPresent(root) {
    try {
      return readFileSync(join(root, 'scripts/lib/drain-merge-strategy.mjs'), 'utf8').includes('enqueueConditionHold')
        && /export function readEnqueueConditions\b/.test(readFileSync(join(root, 'scripts/lib/enqueue-conditions.mjs'), 'utf8'));
    } catch { return false; }
  },
  async run({ sourceRoot = ROOT, fixtureRoot, log } = {}) {
    const root = fixtureRoot ?? mkdtempSync(join(tmpdir(), 'enqueue-condition-soak-'));
    const violations = [], check = (ok, reason) => { if (!ok) violations.push(reason); };
    try {
      const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
      const { CONSTELLATION_REPOS: { we: { slug: REPO } } } = await load('scripts/lib/constellation-repos.mjs');
      const { createDrainMergeStrategy } = await load('scripts/lib/drain-merge-strategy.mjs');
      const { resolveMergeDeliveryPolicy } = await load('scripts/lib/merge-delivery-policy.mjs');
      const { main } = await load('scripts/operations/enqueue-condition.mjs');
      const dir = join(root, 'conditions'); mkdirSync(dir);
      const env = { WE_UNDER_TEST: '1', WE_ENQUEUE_CONDITIONS_DIR: dir, WE_RED_TEAM_GATE_SOURCE: 'check-run',
        WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json'), WE_RED_TEAM_STATUS_DIR: join(root, 'status') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      let head = HEAD, active = 0, stored = { pending: [], followedUp: [] };
      const mutations = [], queued = new Set();
      const exec = (cmd, args) => {
        if (cmd === 'git') {
          if (args[0] === 'rev-parse' || args[0] === 'ls-remote') return `${BASE}\n`;
          if (args[0] === 'diff') return 'scripts/x.mjs\0';
          return '';
        }
        if (cmd !== 'gh') throw new Error(`unexpected executable ${cmd}`);
        if (args.includes('--slurp')) return '[[]]';
        if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ id: `PR_${active}`, state: 'OPEN',
          headRefOid: head, baseRefName: 'main', labels: ['review:accepted', 'ready-to-merge', 'red-team:clear'] });
        if (args[0] === 'pr' && ['comment', 'edit'].includes(args[1])) return '';
        if (args[0] === 'label' && args[1] === 'create') return '';
        if (args[0] === 'api' && args[1] === 'graphql') {
          const mutation = args.find(a => FIELD.test(a));
          if (mutation) {
            mutations.push({ pr: active, head }); queued.add(active);
            return JSON.stringify({ data: { [FIELD.exec(mutation)[1]]: { mergeQueueEntry: { id: 'E', position: 1, state: 'QUEUED' } } } });
          }
          return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: queued.has(active), headRefOid: head } } } });
        }
        throw new Error(`unexpected gh ${args.join(' ')}`);
      };
      const strategy = createDrainMergeStrategy({ exec, env, cwd: root, now: () => 1795996800000,
        localSlug: REPO, isLocalRepo: repo => !repo || repo === REPO, statePath: join(root, 'followups.json'),
        resolved: { policy: resolveMergeDeliveryPolicy({ tool: { strategy: 'github-merge-queue' } }), note: null },
        readFile: () => JSON.stringify(stored), writeState: (_file, value) => { stored = structuredClone(value); },
        queueSafety: { value: { waitForRedTeamBeforeEnqueue: false } }, redTeamDeadline: { value: { deadlineAction: 'hold' } },
        cardGroupHold: () => null, readGrantScope: () => null, readRedTeamEvidence: () => ({}), readRedTeamCheck: () => ({ ok: true }),
        requestRedTeam: null, publishNeedsYou: () => {}, cancelObsoleteRuns: () => {},
        batching: { gate: () => ({ admit: true }), observe: () => ({}) }, log: { write: line => log?.(line) } });
      const cli = args => main(args, { dir, now: () => '2026-11-29T12:00:00Z', stdout: () => {}, stderr: line => log?.(line),
        exec: (_cmd, args) => args.includes('graphql')
          ? JSON.stringify({ data: { repository: { pullRequest: { mergeQueueEntry: null } } } })
          : JSON.stringify({ state: 'open', head: { sha: head } }) });
      const target = ['--repo', REPO, '--pr', '7654', '--id', 'clearance-soak-6-8'];
      check(cli(['add', ...target, '--text', 'run real soak 6 and 8 at the pushed sha']) === 0, 'add failed');
      writeFileSync(join(dir, `${REPO.replace('/', '--')}--7655.json`), '{');
      const tick = pr => { active = pr; return strategy.enqueue({ num: pr }, head, { comments: [] }); };
      for (let pass = 0; pass < 3; pass++) {
        check(tick(7654).kind === 'enqueue-condition', `pass ${pass}: unmet condition did not hold`);
        check(tick(7655).kind === 'enqueue-condition', `pass ${pass}: corrupt file did not hold its PR`);
        check(tick(7656).enqueued === true, `pass ${pass}: unrelated PR did not enqueue`);
      }
      check(!mutations.some(m => m.pr !== 7656), 'a held PR sent an enqueue mutation');
      check(cli(['satisfy', ...target, '--head', head, '--attest', 'soaks 6 and 8 observed green']) === 0, 'satisfy failed');
      check(tick(7654).enqueued === true, 'attested head did not enqueue next pass');
      check(mutations.some(m => m.pr === 7654 && m.head === head), 'no enqueue at the satisfied head');
      head = 'c'.repeat(40); queued.delete(7654);
      const count = mutations.length;
      check(tick(7654).kind === 'enqueue-condition', 'new push did not re-hold');
      check(mutations.length === count, 'new push sent an enqueue mutation without satisfaction');
    } catch (error) { violations.push(`fixture failed: ${error.message}`); }
    finally { if (!fixtureRoot) rmSync(root, { recursive: true, force: true }); }
    return { violations };
  },
  judge(report) { return report.violations; },
};
