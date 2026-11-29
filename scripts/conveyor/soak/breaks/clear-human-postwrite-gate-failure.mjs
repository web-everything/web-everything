/** PR #7668: a transient gate failure after clearance stranded its follow-up work. */
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'clear-human-postwrite-gate-failure',
  title: 'clearance never retroactively refuses on gate reads and always finishes owed follow-up work',
  card: 'PR #7668 post-write gate failure',
  fixedBy: { sha: 'pending', where: 'lane/clear-human-gates-fail-closed', paths: ['scripts/review-set-label.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/review-set-label.mjs'), 'utf8').includes('clearHumanWritesStarted = true');
  },
  async run({ sourceRoot = ROOT, log } = {}) {
    const { runReviewLabelCli } = await import(pathToFileURL(join(sourceRoot, 'scripts/review-set-label.mjs')).href);
    const cwd = mkdtempSync(join(tmpdir(), 'soak-clear-human-barrier-'));
    const violations = [], head = 'a'.repeat(40), repo = 'web-everything/web-everything';
    const realExit = process.exit, exitSignal = Symbol('CLI exit');
    try {
      process.exit = code => { throw { signal: exitSignal, code }; };
      for (const accepted of [false, true]) {
        for (const failAt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
          let reads = 0, code = 0;
          const calls = [], output = [];
          const labels = ['review:human', ...(accepted ? ['review:accepted'] : [])];
          const comments = [{ author: { login: 'chalbert' }, body: `**Verdict:** accept\nNet basis: \`${head}..${head}\`\n- \`scripts/a.mjs:1\` — issue\n  - _Prevention (OWED — file it):_ add a guard` }];
          const provider = {
            readPostingIdentity: () => ({ login: 'chalbert', type: 'User' }),
            readPrState: () => ({ state: 'OPEN', headRefOid: head, labels, comments, body: '' }),
            readComments: () => comments, readLabels: () => labels,
            setLabels: () => calls.push('labels'), postComment: () => calls.push('comment'),
          };
          try {
            runReviewLabelCli({
              argv: ['7', `--repo=${repo}`, '--to=clear-human', `--expect-head=${head}`, '--actor=chalbert', '--reason=reviewed'],
              cwd, provider, allowClearHuman: true, defaultActor: 'operator', usage: 'soak',
              withClearHumanLock: (_key, action) => action(), readHumanOnlyHold: () => false,
              readClearHumanGates: () => { if (++reads >= failAt) throw Error('gate transport failed'); return { ok: true, missing: [] }; },
              appendLedgerVerdict: () => { calls.push('ledger'); return { ok: true }; },
              appendApproval: () => { calls.push('approval'); return { ok: true }; },
              signalFix: () => calls.push('signal'), reassertClearance: () => calls.push('reassert'),
              closeConfirmRuns: () => { calls.push('confirm'); return { closed: [], failed: [] }; },
              fileApprovalPrevention: () => { calls.push('prevention'); return { ok: true, num: 9, rel: 'backlog/9-guard.md' }; },
              findFiledApprovalPrevention: () => null,
              referralOptions: { readRuns: () => [], readNetDiff: () => null },
              buildComment: () => 'clearance', successResult: value => ({ ok: true, ...value }),
              refusalResult: ({ decision }) => ({ error: decision.reason }), emit: line => output.push(line),
            });
          } catch (error) {
            if (error?.signal !== exitSignal) throw error;
            code = error.code;
          }
          const completed = ['labels', 'ledger', 'approval', 'signal', 'confirm', 'prevention']
            .every(name => calls.filter(call => call === name).length === 1)
            && calls.filter(call => call === 'comment').length === 2
            && calls.filter(call => call === 'reassert').length === (accepted ? 1 : 0);
          if (failAt <= 2 ? code !== 1 || calls.length !== 0 : code !== 0 || !completed || reads !== 2)
            violations.push(`gate read ${failAt}, acceptance already live ${accepted}: exit ${code}; ${calls.join(',')}; ${output.join('')}`);
        }
      }
    } finally { process.exit = realExit; rmSync(cwd, { recursive: true, force: true }); }
    log?.(`clear-human write boundary: ${violations.length} violation(s)`);
    return { violations };
  },
  judge(report) { return report.violations; },
};
