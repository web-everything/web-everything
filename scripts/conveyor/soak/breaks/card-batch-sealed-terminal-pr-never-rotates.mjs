/** Rule 6 replay: closed filing and merged prevention slots retire on the next admission. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE = 'scripts/operations/card-batch-io.mjs';
export default {
  id: 'card-batch-sealed-terminal-pr-never-rotates',
  title: 'a sealed batch with a terminal PR retires on admission and its archive never relaunches',
  card: 'CARD-BATCH-FILING-SEALED-ROTATE (rule 6 of #collector-pr-card-batching-streams; 6941 slice; live #6052, #5969)',
  fixedBy: { sha: 'working-tree', where: 'current tree', paths: [SOURCE,
    'scripts/operations/card-batch.mjs', 'scripts/operations/card-batch-seal-io.mjs'] },
  fixPresent: root => readFileSync(join(root, SOURCE), 'utf8').includes('planSealedRetirement'),
  async run({ sourceRoot = process.env.SOAK_TREE_ROOT || fileURLToPath(new URL('../../../../', import.meta.url)),
    tempRoot = tmpdir() } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { admitCard } = await load(SOURCE);
    const { sealDueBatches } = await load('scripts/operations/card-batch-seal-io.mjs');
    const root = mkdtempSync(join(tempRoot, 'sealed-terminal-batch-'));
    const violations = [];
    const now = Date.parse('2026-12-03T12:00:00Z');
    const policy = Object.fromEntries(['prevention', 'filing', 'prepare'].map(kind => [kind,
      { enabled: kind !== 'prepare', maxCards: 10, maxAgeMinutes: 120, highPriorityBypass: true }]));
    const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Soak', GIT_AUTHOR_EMAIL: 'soak@localhost',
      GIT_COMMITTER_NAME: 'Soak', GIT_COMMITTER_EMAIL: 'soak@localhost' };
    try {
      for (const [kind, seq, pr, terminalPrState, deleted] of [
        ['filing', 10, 6052, 'CLOSED', false], ['prevention', 50, 5969, 'MERGED', true],
      ]) {
        const laneDir = join(root, kind); mkdirSync(laneDir);
        const remote = join(root, `${kind}.git`);
        execFileSync('git', ['-C', root, 'init', '--bare', '-q', remote], { env, encoding: 'utf8',
          timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        execFileSync('git', ['-C', laneDir, 'init', '-q'], { env, encoding: 'utf8',
          timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        execFileSync('git', ['-C', laneDir, 'commit', '--allow-empty', '-qm', 'base'], { env, encoding: 'utf8',
          timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        const baseSha = execFileSync('git', ['-C', laneDir, 'rev-parse', 'HEAD'], { env, encoding: 'utf8',
          timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
        const batchRef = `lane/card-batch-${kind}-${seq}`;
        // Copy local objects without a network transport or a host remote.
        execFileSync('git', ['-C', root, '--git-dir', remote, 'fetch', '--no-tags', laneDir, `${baseSha}:refs/heads/main`],
          { env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        if (!deleted) execFileSync('git', ['-C', remote, 'update-ref', `refs/heads/${batchRef}`, baseSha],
          { env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        const stateDir = join(root, `${kind}-state`); mkdirSync(stateDir);
        const members = ['7455', '7456'].map((id, i) => ({ cardId: id, idemKey: `card:${id}`,
          commitSha: String(i + 1).repeat(40), source: { repo: 'org/repo', pr: 42 }, admittedAt: now - 120_000 }));
        const state = { seq, kind, repo: 'org/repo', batchRef, headSha: baseSha, pr, members,
          openedAt: now - 120_000, sealedAt: now - 60_000, seal: { step: 'remove-hold' } };
        const statePath = join(stateDir, `org-repo-${kind}.json`);
        writeFileSync(statePath, JSON.stringify(state));
        mkdirSync(join(laneDir, 'backlog'));
        const cardPath = 'backlog/xmuv6gj-card.md'; writeFileSync(join(laneDir, cardPath), '# New card\n');
        let reads = 0;
        const options = { stateDir, remote, clock: () => now, owner: 'soak-admission', policy,
          readPrState: () => { reads++; return { number: pr, state: terminalPrState, headRefName: batchRef }; } };
        const input = { laneDir, kind, baseSha, cardPath, cardId: 'xmuv6gj', idemKey: 'card:xmuv6gj',
          source: { repo: 'org/repo', pr: 7776 } };
        const result = await admitCard(input, options);
        const successorRef = `lane/card-batch-${kind}-${seq + 1}`;
        if (result.action !== 'admit' || result.batchRef !== successorRef) violations.push(`${kind}: admission ${JSON.stringify(result)}`);
        const archive = join(stateDir, 'sealed', `org-repo-${seq}-${kind}.json`);
        if (!existsSync(archive)) violations.push(`${kind}: terminal archive absent`);
        else {
          const saved = JSON.parse(readFileSync(archive, 'utf8'));
          if (saved.terminalPrState !== terminalPrState || JSON.stringify(saved.members) !== JSON.stringify(members)
            || saved.headSha !== baseSha || saved.pr !== pr) violations.push(`${kind}: archive lost terminal evidence or members`);
        }
        const active = JSON.parse(readFileSync(statePath, 'utf8'));
        if (active.seq !== seq + 1 || active.members.length !== 1 || active.members[0].idemKey !== input.idemKey) {
          violations.push(`${kind}: successor slot did not contain exactly the new member`);
        }
        if (result.action === 'admit') {
          const commits = execFileSync('git', ['-C', remote, 'rev-list', '--count', `${baseSha}..refs/heads/${successorRef}`],
            { env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
          if (commits !== '1') violations.push(`${kind}: successor has ${commits} commits`);
          const again = await admitCard(input, options);
          if (again.action !== 'dedupe' || reads !== 1) violations.push(`${kind}: retry did not dedupe without another PR read`);
        }
        const oldRef = execFileSync('git', ['-C', remote, 'for-each-ref', '--format=%(objectname)', `refs/heads/${batchRef}`],
          { env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
        if (oldRef !== (deleted ? '' : baseSha)) violations.push(`${kind}: old ref changed`);
        // Also replay the archive independently, so the unfixed tree exposes the scan defect.
        const scanDir = join(root, `${kind}-scan`, 'sealed'); mkdirSync(scanDir, { recursive: true });
        writeFileSync(join(scanDir, `org-repo-${seq}-${kind}.json`), JSON.stringify({ ...state, terminalPrState }));
        let launches = 0; let queueReads = 0;
        await sealDueBatches({ stateDir: scanDir, now, policy,
          spawn: () => { launches++; return { once(event, cb) { if (event === 'spawn') queueMicrotask(cb); }, unref() {} }; },
          readHeavyQueue: () => { queueReads++; throw new Error('unexpected capacity read'); } });
        if (launches || queueReads) violations.push(`${kind}: terminal archive relaunched (${launches} spawns, ${queueReads} capacity reads)`);
      }
      return { violations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
