/** PR #7668: a failed gate/head read after the label swap skipped clearance follow-ups. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONSTELLATION_REPOS } from '../../../lib/constellation-repos.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const head = 'a'.repeat(40);

export default {
  id: 'clear-human-post-write-gate',
  title: 'a committed clear-human finishes its follow-ups despite later gate/head failures',
  card: 'PR #7668 post-write gate refusal',
  fixedBy: { sha: 'pending', where: 'lane/clear-human-gates-fail-closed', paths: ['scripts/review-set-label.mjs'] },
  fixPresent(root) {
    const source = readFileSync(join(root, 'scripts/review-set-label.mjs'), 'utf8');
    return source.includes("if (to === 'clear-human') clearanceWritten = true;")
      && source.includes('const assertClearHumanHead = () => {\n    if (clearanceWritten) return;');
  },
  async run({ sourceRoot = ROOT, log } = {}) {
    const { runReviewLabelCli } = await import(pathToFileURL(join(sourceRoot, 'scripts/review-set-label.mjs')).href);
    const dir = mkdtempSync(join(tmpdir(), 'clear-human-post-write-'));
    const originalExit = process.exit;
    const exitSignal = Symbol('clear-human CLI exit');
    const violations = [];
    try {
      process.exit = code => { throw { signal: exitSignal, code }; };
      for (const accepted of [false, true]) {
        for (const { failure, failureAt } of ['gate', 'head-throw', 'head-changed'].flatMap(failure =>
          Array.from({ length: 12 }, (_, index) => ({ failure, failureAt: index + 1 })))) {
          let reads = 0, headReads = 0, code = 0;
          const calls = [], output = [];
          const sink = name => () => { calls.push(name); };
          const labels = ['review:human', ...(accepted ? ['review:accepted'] : [])];
          const comments = [{ author: { login: 'chalbert' },
            body: `**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`\n- \`scripts/a.mjs:1\` — finding\n  - _Prevention (OWED — file it):_ add guard` }];
          const provider = {
            readPostingIdentity: () => ({ login: 'chalbert', type: 'User' }),
            readPrState: () => {
              const failed = ++headReads >= failureAt;
              if (failure === 'head-throw' && failed) throw Error('fixture head read unavailable');
              return { state: 'OPEN', headRefOid: failure === 'head-changed' && failed ? 'c'.repeat(40) : head, labels, comments, body: '' };
            },
            readComments: () => comments, readLabels: () => labels,
            postComment: (_repo, _pr, body) => calls.push(body.includes('approval-prevention-filed:') ? 'marker' : 'comment'),
            setLabels: sink('labels'),
          };
          try {
            runReviewLabelCli({ argv: ['7', `--repo=${CONSTELLATION_REPOS.we.slug}`, '--to=clear-human',
              `--expect-head=${head}`, '--actor=operator', '--reason=reviewed'], cwd: dir, provider,
              allowClearHuman: true, defaultActor: 'test', usage: 'soak',
              withClearHumanLock: (_key, action) => action(),
              readClearHumanGates: () => ++reads === failureAt && failure === 'gate' ? { ok: false, missing: ['clear-human gates unreadable'] } : { ok: true, missing: [] },
              appendLedgerVerdict: () => ({ ok: true }), appendApproval: () => ({ ok: true }),
              signalFix: sink('signal'), reassertClearance: sink('reassert'),
              closeConfirmRuns: () => { calls.push('confirm'); return { closed: [], failed: [] }; },
              fileApprovalPrevention: () => { calls.push('prevention'); return { ok: true, num: 9, rel: 'backlog/9-guard.md' }; },
              findFiledApprovalPrevention: () => null, readHumanOnlyHold: () => false,
              referralOptions: { readRuns: () => [], readNetDiff: () => null },
              buildComment: () => 'clearance', successResult: value => ({ ok: true, ...value }),
              refusalResult: ({ decision }) => ({ error: decision.reason }), emit: text => output.push(text),
            });
          } catch (error) {
            if (error?.signal !== exitSignal) throw error;
            code = error.code;
          }
          if (!calls.includes('labels')) continue;
          const owed = ['comment', 'signal', 'confirm', 'prevention', 'marker', ...(accepted ? ['reassert'] : [])];
          if (code !== 0 || !JSON.parse(output.join('') || '{}').ok || owed.some(name => !calls.includes(name)))
            violations.push(`${failure} read ${failureAt}, acceptance live ${accepted}: committed clearance skipped follow-ups or reported refusal`);
        }
      }
    } finally { process.exit = originalExit; rmSync(dir, { recursive: true, force: true }); }
    log?.(`clear-human post-write sweep: ${violations.length} violation(s)`);
    return { violations };
  },
  judge(report) { return report.violations; },
};
