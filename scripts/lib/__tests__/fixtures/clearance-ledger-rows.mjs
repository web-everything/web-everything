import { buildLedgerEvent, buildVerdictRecord } from '../../verdict-ledger.mjs';
import { humanClearanceLapse, parseReviewedDiff } from '../../review-escalation.mjs';
import { readCompletePrComments } from '../../../conveyor/pr-comments-complete.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const CLEARANCE_REPO = 'fixture/repo';
export function clearanceLedgerRows({ repo = CLEARANCE_REPO, pr = 9, headSha = 'a'.repeat(40),
  reviewedDiff = null, channel = 'operator', declaredActor = 'fixture human',
  at = '2026-12-20T12:00:00Z' } = {}) {
  const common = { repo, pr, headSha, at, channel, declaredActor, source: 'review-set-label', writer: 'fixture-writer' };
  return [buildVerdictRecord({ ...common, verdict: 'clear-human', reviewedDiff }),
    buildLedgerEvent({ ...common, type: 'approval', approval: 'clear-human' })];
}

/** Add the ceremony inputs to pre-existing carry fixtures, without changing their command target or assertions. */
export function clearanceCarryFixture(options) {
  const clearance = options.evidence?.humanClearance;
  const source = options.evidence?.humanClearanceSource ?? (clearance ? {
    id: clearance.sourceId, sha: clearance.sha, diff: clearance.diff ?? null,
  } : null);
  const ledgerRepo = options.ledgerRepo ?? options.repo ?? CLEARANCE_REPO;
  return { ...options, ledgerRepo,
    evidence: options.evidence ? { ...options.evidence, humanClearanceSource: source } : options.evidence,
    readLedgerEvents: options.readLedgerEvents ?? (() => source ? clearanceLedgerRows({ repo: ledgerRepo,
      pr: options.pr, headSha: source.sha, reviewedDiff: source.diff }) : []),
  };
}

/** Existing gate fixtures supply the ceremony for their own injected, complete comment thread. */
export function clearanceDrainFixture(options) {
  let comments = [];
  return { ...options,
    readComments: (pr, ports) => {
      comments = (options.readComments ?? readCompletePrComments)(pr, ports);
      return comments;
    },
    readLedgerEvents: options.readLedgerEvents ?? (repo => {
      const lapse = humanClearanceLapse(comments, null);
      if (!lapse.baseSha) return [];
      const source = comments.find(comment => comment.id === lapse.baseCommentId);
      return clearanceLedgerRows({ repo, pr: options.pr, headSha: lapse.baseSha,
        reviewedDiff: source ? parseReviewedDiff([source]) : null });
    }),
  };
}

/** Local objects only: no remote command, user config, real checkout, hooks or wall clock. */
export function withClearanceRepository(run) {
  const cwd = mkdtempSync(join(tmpdir(), 'clearance-repo-'));
  const env = { PATH: process.env.PATH, TMPDIR: tmpdir(), LANG: 'C', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z' };
  const exec = (file, args, options = {}) => {
    if (file !== 'git' || args.some(arg => ['fetch', 'push', 'ls-remote'].includes(arg))) throw Error('fixture permits local git objects only');
    const fixtureEnv = { ...env };
    for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
      'GIT_NO_REPLACE_OBJECTS', 'GIT_GRAFT_FILE', 'GIT_ATTR_SOURCE']) {
      if (options.env?.[key] !== undefined) fixtureEnv[key] = options.env[key];
    }
    return execFileSync(file, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture.invalid',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.attributesFile=/dev/null',
      '-c', 'init.templateDir=', ...args], { ...options, cwd: options.cwd ?? cwd, env: fixtureEnv,
      encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  };
  const git = (...args) => exec('git', args).trim();
  const write = (path, text) => writeFileSync(join(cwd, path), text);
  const commit = message => { git('add', '.'); git('commit', '--allow-empty', '-qm', message); return git('rev-parse', 'HEAD'); };
  try { git('init', '--initial-branch=main'); run({ cwd, env, exec, git, write, commit }); }
  finally { rmSync(cwd, { recursive: true, force: true }); }
}
