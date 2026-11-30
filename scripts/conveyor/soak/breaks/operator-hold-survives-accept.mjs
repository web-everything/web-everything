/** PR-HOLD-STICKY: replay an accepted operator-held PR through admission and the queued drain pass. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDrainMergeStrategy } from '../../../lib/drain-merge-strategy.mjs';
import { hasUnclearedReviewLabel } from '../../../lib/review-escalation.mjs';
import { readDrainQueueSafety } from '../../../lib/drain-queue-safety.mjs';
import { createGhProvider } from '../../../lib/review-label-provider.mjs';

const HEAD = 'a'.repeat(40), PR = 7655, REPO = 'fixture/project';
export default {
  id: 'operator-hold-survives-accept',
  title: 'an operator hold survives acceptance and computed cleanup, preventing enqueue and merge',
  card: 'PR-HOLD-STICKY / PR #7655',
  fixedBy: { sha: 'working-tree', where: 'PR-HOLD-STICKY', paths: ['scripts/lib/review-escalation.mjs', 'scripts/lib/drain-queue-safety.mjs', 'scripts/lib/review-label-provider.mjs', 'scripts/lib/label-removals.mjs'] },
  fixPresent() { return hasUnclearedReviewLabel(['review:accepted', 'hold:operator']); },
  async run({ log = () => {} } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'operator-hold-soak-'));
    try {
      const violations = [], calls = [], lines = [], removals = [], queueReads = [];
      let labels = ['review:accepted', 'hold:operator'], queued = false;
      let cleanupRefused = false, cleanupWrites = 0;
      const cleanupProvider = createGhProvider({ exec: args => {
        cleanupWrites++;
        const remove = args.filter((_, i) => args[i - 1] === '--remove-label');
        labels = labels.filter(label => !remove.includes(label));
        return '';
      } });
      try {
        cleanupProvider.setLabels(REPO, PR, { remove: labels.filter(label => label.startsWith('hold' + ':')) });
      } catch (error) {
        cleanupRefused = /operator hold/i.test(error.message);
      }
      if (!cleanupRefused || cleanupWrites !== 0) violations.push('computed cleanup reached the label writer');
      const stored = { pending: [], followedUp: [] };
      const exec = (command, args) => {
        calls.push([command, ...args]);
        if (command !== 'gh') throw Error(`unexpected process ${command}`);
        if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ id: 'PR_FIXTURE', state: 'OPEN', labels, headRefOid: HEAD });
        if (args[0] === 'pr' && args[1] === 'comment') { lines.push(args.at(-1)); return ''; }
        if (args[0] === 'api' && args[1] === 'graphql') {
          const query = args.find(a => a.startsWith('query=')) ?? '';
          if (query.includes('isInMergeQueue')) {
            queueReads.push(queued);
            return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: queued, headRefOid: HEAD } } } });
          }
          if (query.includes('mergeQueue(branch:')) return JSON.stringify({ data: { repository: { mergeQueue: { entries: {
            pageInfo: { hasNextPage: false }, nodes: queued ? [{ id: 'E', state: 'AWAITING_CHECKS', enqueuedAt: '2026-11-29T18:00:00Z', headCommit: null,
              pullRequest: { id: 'PR_FIXTURE', number: PR, headRefName: 'lane/fixture', headRefOid: HEAD } }] : [],
          } } } } });
          if (query.includes('dequeuePullRequest')) { queued = false; return JSON.stringify({ data: { dequeuePullRequest: { clientMutationId: null } } }); }
        }
        throw Error(`unexpected fixture gh ${args.join(' ')}`);
      };
      const strategy = createDrainMergeStrategy({ exec, cwd: root, localSlug: REPO, isLocalRepo: () => true,
        env: { WE_RED_TEAM_GATE_SOURCE: 'both' }, now: () => Date.parse('2026-11-29T18:01:00Z'),
        resolved: { policy: { strategy: 'github-merge-queue' }, note: null },
        // Empty preference layers exercise the production standard defaults without host settings.
        queueSafety: readDrainQueueSafety({ env: {}, tool: {}, platform: {}, log: line => lines.push(line) }),
        redTeamDeadline: { value: { deadlineAction: 'hold' } },
        statePath: join(root, 'queue.json'), readFile: () => JSON.stringify(stored), writeFile: () => {},
        writeState: (_path, state) => Object.assign(stored, structuredClone(state)), withLock: fn => ({ ran: true, result: fn() }),
        cardGroupHold: () => null, readGrantScope: () => null, cancelObsoleteRuns: () => {},
        readRedTeamEvidence: () => ({ ok: true, scheduled: false }), requestRedTeam: () => { throw Error('unexpected red-team request'); },
        publishNeedsYou: () => { throw Error('unexpected operator note'); }, batching: { gate: () => ({ admit: true }), observe: () => ({}) },
        labelProvider: { ensureLabel: () => {}, setLabels: (_repo, _pr, { remove = [] }) => { removals.push(...remove); } },
        log: { write: line => { lines.push(line); log(line); } },
      });
      const result = strategy.enqueue({ num: PR }, HEAD);
      if (result.enqueued !== false || result.reason !== 'state is hold:operator') violations.push('accepted held PR was not deferred for the operator hold');
      // Factor the observer's regex so the single-sender source scan does not mistake it for a sender.
      const unsafe = () => calls.filter(c => c.some(a => /(?:enqueue|merge)PullRequest/.test(a)) || c[1] === 'pr' && c[2] === 'merge');
      if (unsafe().length) violations.push('admission attempted enqueue or merge');
      labels = ['review:accepted', 'hold:operator', 'ready-to-merge']; queued = true;
      strategy.dequeueSendBacks([{ number: PR, labels }]);
      const dequeues = calls.filter(c => c.some(a => a.includes('dequeuePullRequest')));
      if (dequeues.length !== 1 || queued || queueReads.at(-1) !== false) violations.push('queued pass did not dequeue and confirm exactly once');
      if (!lines.some(l => l.includes('Removed from the merge queue: state is hold:operator.'))) violations.push('dequeue reason did not identify operator hold');
      if (unsafe().length) violations.push('queued pass attempted enqueue or merge');
      if (removals.includes('hold:operator') || !labels.includes('hold:operator')) violations.push('operator hold was removed');
      return { violations, calls, removals, lines, queued, queueReads, dequeues: dequeues.length, cleanupRefused, cleanupWrites };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
