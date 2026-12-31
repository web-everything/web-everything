/** Replay a blocked review without findings.read; process and publication IO are injected. */
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
export default {
  id: 'red-team-speculative-discard-undefined-head', title: 'speculative discard writes not-owed on its own real head',
  card: 'REDTEAM-RUNNING-NO-PROCESS', fixedBy: { sha: 'REDTEAM-RUNNING-NO-PROCESS', where: 'review-job' },
  fixPresent: root => fs.readFileSync(join(root, 'scripts/operations/review-job.mjs'), 'utf8').includes('discard status not written: no real head'),
  async run({ sourceRoot = ROOT, tempRoot = process.env.TMPDIR } = {}) {
    const root = fs.mkdtempSync(join(tempRoot, 'discard-undefined-'));
    try {
      const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
      const { runReviewJob } = await load('scripts/operations/review-job.mjs');
      const { recordRedTeamStatus, redTeamStatusDir } = await load('scripts/lib/drain-red-team-evidence.mjs');
      const { CONSTELLATION_REPOS, DEFAULT_REPO_KEY } = await load('scripts/lib/constellation-repos.mjs');
      const head = 'a'.repeat(40), repo = CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug, pr = 7629, now = Date.parse('2026-11-30T17:00:00Z');
      const env = { WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_RED_TEAM_STATUS_LABELS: '0' };
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
      fs.mkdirSync(redTeamStatusDir(env), { recursive: true });
      fs.writeFileSync(path, JSON.stringify({ repo, pr, head, status: 'running', result: null }));
      const io = {
        root, now: () => now, newActorId: () => 'fixture', readPrevCompletion: () => null,
        readRequestOwner: () => 'ours', report: () => {}, claim: () => ({ ok: true }), updateRecord: () => {}, unclaim: () => {},
        prepareLane: () => ({ head }), acquireLane: () => ({ lanePath: join(root, 'lane-fixture') }), releaseLane: () => {}, log: () => {},
        speculativeRedTeamSetting: () => ({ enabled: true }),
        startSpeculativeRedTeam: () => ({ pid: 12345, startedAt: now, readSink: join(root, 'read.json') }),
        runLoop: () => ({ status: 1, stdout: JSON.stringify({ stopped: 'step-refused', error: 'effect-halted: drive-run:unknown' }), stderr: '' }),
        cancelSpeculativeRedTeam: () => ({ spec: { status: 'speculated', rev: head }, reserved: { rev: head } }),
        recordDiscardedRedTeam: () => ({ status: 'recorded' }), cleanupSpeculativeRedTeam: () => {},
        redTeamStatus: input => recordRedTeamStatus(input, { env, host: 'fixture-host', namespace: 'fixture-ns', readPidStart: () => 'fixture-start',
          postCheckRun: () => { throw Error('fixture publication unavailable'); }, postPublicationHold: () => ({}), gh: () => { throw Error('fixture GitHub unavailable'); } }),
      };
      runReviewJob({ repo, pr, pid: 1 }, io);
      const after = JSON.parse(fs.readFileSync(path, 'utf8'));
      const wrongPath = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-undefined.json.unpublished`);
      return { violations: after.status === 'finished' && after.result === 'not-owed' && !fs.existsSync(wrongPath)
        ? [] : ['discard stranded the real head or wrote an undefined-head marker'] };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
