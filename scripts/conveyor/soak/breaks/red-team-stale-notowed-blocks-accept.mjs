/** #7526: a trusted-accept pass's own not-owed status must not admit another pass. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const SOURCE = 'scripts/lib/review-red-team-on-skip.mjs';
const VIOLATION = 'repeated dispatch after a flagged finished not-owed status';

export default {
  id: 'red-team-stale-notowed-blocks-accept',
  title: 'a trusted-accept not-owed status blocks repetition even after a backward clock step',
  card: 'REDTEAM-STALE-NOTOWED-BLOCKS-ACCEPT-2 / PR #7526',
  fixedBy: { sha: 'working-tree', where: 'current tree', paths: [SOURCE] },
  fixPresent(root) {
    return readFileSync(join(root, SOURCE), 'utf8').includes('&& raw.loopPayload?.trustedAcceptHead == null');
  },
  async run({ sourceRoot = ROOT, tempRoot = tmpdir() } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { planRedTeamOnSkip } = await load(SOURCE);
    const { readRecoveryWitness, redTeamStatusDir } = await load('scripts/lib/drain-red-team-evidence.mjs');
    const { OPERATOR_LOGINS } = await load('scripts/lib/marker-authorship.mjs');
    const root = mkdtempSync(join(tempRoot, 'stale-notowed-soak-'));
    try {
      const repo = 'example/project', pr = 7526, head = '65bc0560aae98af66a8488b2f9ec2a2548a75616';
      const acceptedAt = Date.parse('2026-12-01T00:24:27Z'), now = Date.parse('2026-12-02T00:00:00Z');
      const env = { HOME: root, WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_PLATFORM_PREFERENCES_FILE: join(root, 'policy.json') };
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      const loopPayload = { verdict: { verdict: 'changes' }, findings: { read: { netBasis: { rev: head } } } };
      const status = { repo, pr, head, status: 'finished', result: 'not-owed' };
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
      mkdirSync(redTeamStatusDir(env), { recursive: true });
      const persist = at => { writeFileSync(path, JSON.stringify(status)); utimesSync(path, at / 1000, at / 1000); };
      const readWitness = () => readRecoveryWitness({ repo, pr, head, env, now, list: () => [], readScorecards: () => [] });
      const raw = { number: pr, headRefOid: head, labels: ['review:accepted', 'red-team:pending', 'ready-to-merge'], reviews: [],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: OPERATOR_LOGINS[0] },
          createdAt: new Date(acceptedAt).toISOString() }] };
      const options = { repo, env, now, setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
        refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }], rawPrs: [raw],
        readEvidence: () => ({ loopPayload, status: readWitness().rawWriter.parsed,
          inFlight: false, queued: false, recorded: false, seatRecorded: false, completedRecorded: false }),
        readStatus: () => readWitness().rawWriter.parsed, readWitness, readSeal: () => null, readCarry: () => null,
        readReviewRuns: () => [], readCarriedCheck: () => false, headNeverReviewed: () => false,
        recoveryOptions: { now, probe: { host: 'fixture', namespace: 'fixture', isAlive: () => false } } };
      const violations = [], observations = [];
      // Preserve the original unflagged #7526 admission as a positive control.
      persist(acceptedAt - 1000);
      const first = planRedTeamOnSkip(options)[0];
      observations.push(first);
      if (first?.action !== 'dispatch') violations.push('original unflagged stale not-owed status did not dispatch');
      // The dispatched job completed after the accept, but a backward clock step
      // made its file time look pre-accept. A restart also loses lastDispatch.
      status.loopPayload = { ...loopPayload, trustedAcceptHead: head };
      persist(acceptedAt - 1000);
      for (const at of [now, now + 30 * 60_000, now + 31 * 60_000]) {
        const row = planRedTeamOnSkip({ ...options, now: at, lastDispatch: new Map() })[0];
        observations.push(row);
        if (row?.action === 'dispatch') {
          if (!violations.includes(VIOLATION)) violations.push(VIOLATION);
        } else if (row?.action !== 'skip' || row.reasonCode !== 'red-team-state-present' || row.settle) {
          violations.push('flagged finished not-owed status did not preserve its hold');
        }
      }
      return { violations, observations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
