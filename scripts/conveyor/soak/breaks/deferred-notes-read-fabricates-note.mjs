/** Deferred discovery is unknown work, never an operator note or a comment body. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSTELLATION_REPOS, DEFAULT_REPO_KEY } from '../../../lib/constellation-repos.mjs';
import { defaultReadNotesForRepo, createReconcilePlanCache, runReconcileNotesAllRepos } from '../../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs';

const DAEMON = 'skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs';
export default {
  id: 'deferred-notes-read-fabricates-note',
  title: 'a deferred notes read cannot fabricate an operator note or post junk',
  card: 'UNHANDLED-PR-DISPATCH',
  // The committing wrapper must bind this to the notes-only repair commit for reverse replay.
  fixedBy: { sha: 'HEAD', where: 'UNHANDLED-PR-DISPATCH notes deferral', paths: [DAEMON] },
  fixPresent(root, read = readFileSync) {
    return read(join(root, DAEMON), 'utf8').includes("readUnverified: 'deferred:");
  },
  run({ repo = CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug, now = () => 1000,
    readNotes = defaultReadNotesForRepo, makeCache = createReconcilePlanCache, runNotes = runReconcileNotesAllRepos } = {}) {
    const violations = [], observations = [];
    const deferred = { outcome: 'deferred-low-budget', deferred: true, message: 'author lookup throttled\nsecond line',
      notes: ['author lookup throttled'], dispatch: [], refusals: [], prs: 0, agents: 0 };
    for (const path of ['direct', 'cache', 'cache-miss']) {
      let posts = 0, parks = 0;
      const cache = makeCache({ reconcile: () => structuredClone(deferred), now, readFingerprints: () => new Map(), readClaims: () => new Set(), log() {} });
      if (path === 'cache') cache.reconcile({ repo });
      const tick = path === 'direct' ? () => readNotes({ repo, reconcile: () => structuredClone(deferred), readPrs: () => [] })
        : () => cache.notes(repo) ?? readNotes({ repo, reconcile: cache.reconcile, readPrs: () => [] });
      const read = tick();
      const result = runNotes({ repos: [repo], now, tick: () => read, dryRun: false,
        safety: { value: { alertAtRoundCap: false }, sources: { alertAtRoundCap: 'fixture' } },
        verdictSettings: { voidNeedsHumanWhenCiGreen: false }, readRequiredChecks: () => [],
        autoRoundGrant: () => null, stuckAfterGrant: () => null, publish: () => ({ ok: true }),
        postComment: () => { posts += 1; return { ok: true }; }, parkToHuman: () => { parks += 1; return { ok: true }; } });
      if (read.notes.length || result.notes.length) violations.push(`fabricated-note ${path}`);
      if (posts || parks) violations.push(`junk-post ${path}`);
      observations.push({ path, notes: read.notes, posts, parks, readUnverified: read.readUnverified, decision: result.decisions?.[0]?.decision });
    }
    return { violations, observations };
  },
  judge: report => report.violations,
};
