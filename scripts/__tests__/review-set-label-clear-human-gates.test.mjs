import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runReviewLabelCli, buildVerdictComment, decideSetLabel, runApprovalPreventionFiling, createLiveGhProvider, reassertHumanClearance } from '../review-set-label.mjs';
import * as throttle from '../lib/gh-throttle.mjs';
import { liveClearHumanGates } from '../lib/clear-human-gates.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS, defaultCachePath } from '../lib/required-status-checks.mjs';
import { QUESTION_HASH } from '../operations/codex-audit.mjs';
import { readAuditSettings, resolveAuditRecordPath } from '../operations/codex-audit-io.mjs';

const head = 'a'.repeat(40);
const clear = ['7', '--repo=web-everything/web-everything', '--to=clear-human', `--expect-head=${head}`, '--actor=operator', '--reason=reviewed'];
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clear-human-gates-'));
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-29T00:00:00Z'));
  vi.stubEnv('HOME', dir);
  vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(Error('exit'), { exitCode: code }); });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

function run({ argv = clear, gate = () => ({ ok: true, missing: [] }), labels = ['review:human'], heads = [], readHead, live = false, lockFailure = false, useDefaultLock = false, comments = [], onSetLabels, reassertClearance } = {}) {
  let locked = false;
  const gateLocks = [], withClearHumanLock = vi.fn((_key, action) => {
    if (lockFailure) throw Error('fixture lock timed out');
    locked = true; try { return action(); } finally { locked = false; }
  });
  const sinks = Object.fromEntries(['appendLedgerVerdict', 'appendApproval', 'fileApprovalPrevention', 'closeConfirmRuns',
    'reassertClearance', 'refreshGate', 'signalFix', 'logTrialFn'].map(name => [name, vi.fn()]));
  sinks.closeConfirmRuns.mockReturnValue({ closed: [], failed: [] });
  sinks.appendLedgerVerdict.mockReturnValue({ ok: true });
  sinks.appendApproval.mockReturnValue({ ok: true });
  sinks.fileApprovalPrevention.mockReturnValue({ ok: true, num: 9, rel: 'backlog/9-guard.md' });
  const provider = { readPostingIdentity: () => ({ login: 'chalbert', type: 'User' }),
    readPrState: vi.fn(() => ({ state: 'OPEN', headRefOid: readHead ? readHead() : heads.shift() ?? head, labels, comments, body: '' })),
    readComments: vi.fn(() => comments), readLabels: () => labels, setLabels: vi.fn(onSetLabels), postComment: vi.fn() };
  if (reassertClearance) sinks.reassertClearance.mockImplementation(reassertClearance);
  const output = [], readClearHumanGates = vi.fn(input => { gateLocks.push(locked); return gate(input); });
  let exitCode = 0;
  try {
    runReviewLabelCli({ argv, cwd: dir, ...(useDefaultLock ? {} : { withClearHumanLock }), allowClearHuman: true, defaultActor: 'test', usage: 'test', provider,
      ...sinks, readHumanOnlyHold: () => false, findFiledApprovalPrevention: () => null,
      referralOptions: { readRuns: () => [], readNetDiff: () => null },
      ...(live ? {} : { readClearHumanGates }), buildComment: buildVerdictComment,
      successResult: value => ({ ok: true, ...value }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: text => output.push(text) });
  } catch (error) { if (error.exitCode !== undefined) exitCode = error.exitCode; else throw error; }
  return { exitCode, payload: JSON.parse(output.join('') || '{}'), provider, readClearHumanGates, sinks, gateLocks, withClearHumanLock };
}
function noWrites(result) {
  for (const sink of Object.values(result.sinks)) expect(sink).not.toHaveBeenCalled();
  expect(result.provider.setLabels).not.toHaveBeenCalled(); expect(result.provider.postComment).not.toHaveBeenCalled();
}
describe('clear-human gate is a write barrier', () => {
  it('shares the coordination lock across checkouts and releases it on refusal', () => {
    vi.stubEnv('WE_COORDINATION_ROOT', dir);
    const lock = join(dir, 'clear-human', `${encodeURIComponent('web-everything/web-everything')}-7.lock`);
    const r = run({ useDefaultLock: true, gate: () => {
      expect(existsSync(lock)).toBe(true);
      return { ok: false, missing: ['audit: missing'] };
    } });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toBe('audit: missing'); noWrites(r);
    expect(existsSync(lock)).toBe(false);
  });
  it('an unavailable clearance lock refuses with a named retry fallback', () => {
    const r = run({ lockFailure: true }); expect(r.exitCode).toBe(1);
    expect(r.payload.error).toMatch(/clear-human lock unavailable.*retry/); noWrites(r);
  });
  it.each(['review: no full-head record', 'red team: record-red-team-ruling required', 'CI: test missing', 'security: CodeQL missing', 'audit: no record'])('refuses %s with no sinks', reason => {
    const r = run({ gate: () => ({ ok: false, missing: [reason] }) });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toContain(reason); noWrites(r);
  });
  it('a throwing reader refuses as unreadable', () => {
    const r = run({ gate: () => { throw Error('secret payload'); } });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toContain('clear-human gates unreadable');
    expect(r.payload.error).not.toContain('secret payload'); noWrites(r);
  });
  it.each([undefined, null, {}, { ok: true }, { ok: true, missing: ['ambiguous'] }])('refuses malformed gate result %j', value => {
    const r = run({ gate: () => value }); expect(r.exitCode).toBe(1); noWrites(r);
  });
  it('a gate-read head race exits 2', () => {
    const r = run({ gate: () => { throw Object.assign(Error('live head differs from --expect-head'), { code: 'CLEAR_HUMAN_HEAD_CHANGED' }); } });
    expect(r.exitCode).toBe(2); expect(r.payload).toEqual({ error: 'live head differs from --expect-head' }); noWrites(r);
  });
  it('an injected provider still runs the live reader through gh', () => {
    const exec = vi.spyOn(throttle, 'execFileSyncThrottled').mockImplementation((bin) => { if (bin === 'gh') throw Error('fixture PR read denied'); throw Error('fixture origin unavailable'); });
    const r = run({ live: true }); expect(r.exitCode).toBe(1); expect(exec).toHaveBeenCalled(); noWrites(r);
  });
  it('refuses forged injected acceptance when live gh has no comments', () => {
    const base = 'b'.repeat(40);
    const comments = [{ author: { login: 'chalbert' }, body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`` }];
    const exec = vi.spyOn(throttle, 'execFileSyncThrottled').mockImplementation((bin, args) => {
      if (bin === 'git' && args[0] === 'config') return 'https://github.com/web-everything/web-everything.git';
      if (bin === 'gh' && args[0] === 'pr') return JSON.stringify({ headRefOid: head, headRefName: 'lane/test', labels: ['advisory:accepted'], statusCheckRollup: [] });
      if (bin === 'gh' && args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
      if (bin === 'gh' && args.some(arg => arg.includes('/comments'))) return '';
      throw Error('other fixture evidence unavailable');
    });
    const r = run({ live: true, comments });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toMatch(/review: no full-head record/); noWrites(r);
    expect(exec.mock.calls.some(([bin, args]) => bin === 'gh' && args.some(arg => arg.includes('/comments')))).toBe(true);
  });
  it('shared provider keeps base exec options on reads and writes for non-clear-human targets', () => {
    const exec = vi.spyOn(throttle, 'execFileSyncThrottled').mockReturnValue('{}');
    const provider = createLiveGhProvider();
    provider.readPrState('o/n', 7);
    provider.setLabels('o/n', 7, { add: 'review:accepted' });
    provider.postComment('o/n', 7, 'accept');
    for (const [, , opts] of exec.mock.calls) {
      expect(opts).not.toHaveProperty('timeout'); expect(opts).not.toHaveProperty('killSignal');
      expect(opts).not.toHaveProperty('throttle');
    }
  });
  it('all green reaches the unchanged real writes', () => {
    const r = run(); expect(r.exitCode).toBe(0); expect(r.payload.ok).toBe(true);
    expect(r.sinks.appendLedgerVerdict).toHaveBeenCalledOnce(); expect(r.sinks.appendApproval).toHaveBeenCalledOnce();
    expect(r.provider.setLabels).toHaveBeenCalledOnce(); expect(r.provider.postComment).toHaveBeenCalledOnce();
    expect(r.withClearHumanLock).toHaveBeenCalledOnce(); expect(r.gateLocks.every(Boolean)).toBe(true);
  });
  it('rechecks changed same-head gate evidence before any durable write', () => {
    let reads = 0;
    const r = run({ gate: () => ++reads === 1 ? { ok: true, missing: [] } : { ok: false, missing: ['security: open alerts'] } });
    expect(r.exitCode).toBe(1); noWrites(r);
  });
  // Sweep every original read boundary, including the prevention callbacks, in both write orders.
  it.each([false, true])('finishes every follow-up sink after the label write (acceptance live: %s)', accepted => {
    const finding = `**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`\n- \`scripts/a.mjs:1\` — issue\n  - _Prevention (OWED — file it):_ add a guard`;
    for (const failureAt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      let reads = 0;
      const r = run({ labels: accepted ? ['review:human', 'review:accepted'] : ['review:human'],
        comments: [{ author: { login: 'chalbert' }, body: finding }],
        gate: () => ++reads === failureAt ? { ok: false, missing: ['clear-human gates unreadable'] } : { ok: true, missing: [] } });
      if (!r.provider.setLabels.mock.calls.length) { expect(r.exitCode).toBe(1); continue; }
      expect(r.exitCode, `read ${failureAt}`).toBe(0);
      expect(r.provider.postComment).toHaveBeenCalled();
      expect(r.sinks.signalFix).toHaveBeenCalledOnce();
      expect(r.sinks.closeConfirmRuns).toHaveBeenCalledOnce();
      expect(r.sinks.fileApprovalPrevention).toHaveBeenCalledOnce();
      expect(r.provider.postComment.mock.calls.some(([, , body]) => body.includes('approval-prevention-filed:'))).toBe(true);
      if (accepted) expect(r.sinks.reassertClearance).toHaveBeenCalledOnce();
    }
  });
  it.each([false, true])('keeps committed clearance successful across head-read failures and races (acceptance live: %s)', accepted => {
    const finding = `**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`\n- \`scripts/a.mjs:1\` — issue\n  - _Prevention (OWED — file it):_ add a guard`;
    for (const failure of ['throw', 'changed']) {
      for (const failureAt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
        let reads = 0;
        const r = run({ labels: accepted ? ['review:human', 'review:accepted'] : ['review:human'],
          comments: [{ author: { login: 'chalbert' }, body: finding }],
          readHead: () => {
            if (++reads < failureAt) return head;
            if (failure === 'throw') throw Error('fixture head read unavailable');
            return 'c'.repeat(40);
          } });
        const context = `${failure} at head read ${failureAt}`;
        if (!r.provider.setLabels.mock.calls.length) {
          expect(r.exitCode, context).not.toBe(0);
          expect(r.sinks.signalFix).not.toHaveBeenCalled();
          continue;
        }
        expect(r.exitCode, context).toBe(0);
        expect(r.payload.ok, context).toBe(true);
        expect(r.provider.postComment).toHaveBeenCalled();
        expect(r.sinks.signalFix).toHaveBeenCalledOnce();
        expect(r.sinks.closeConfirmRuns).toHaveBeenCalledOnce();
        expect(r.sinks.closeConfirmRuns).toHaveBeenCalledWith(expect.objectContaining({ headSha: head }));
        expect(r.sinks.fileApprovalPrevention).toHaveBeenCalledOnce();
        expect(r.provider.postComment.mock.calls.some(([, , body]) => body.includes('approval-prevention-filed:'))).toBe(true);
        if (accepted) expect(r.sinks.reassertClearance).toHaveBeenCalledOnce();
      }
    }
  });
  // PR #7668 (review-set-label.mjs head read): keyed on the label swap itself, not on a read count.
  it.each(['throw', 'changed'].flatMap(failure => [false, true].map(accepted => ({ failure, accepted }))))(
    'a head read that fails only after setLabels never aborts the clearance ($failure, acceptance live: $accepted)', ({ failure, accepted }) => {
      const finding = `**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`\n- \`scripts/a.mjs:1\` — issue\n  - _Prevention (OWED — file it):_ add a guard`;
      let swapped = false, failedReads = 0;
      const r = run({ labels: accepted ? ['review:human', 'review:accepted'] : ['review:human'],
        comments: [{ author: { login: 'chalbert' }, body: finding }],
        onSetLabels: () => { swapped = true; },
        // The real post-clearance re-check, so a head read really does happen (and fail) after the swap.
        reassertClearance: reassertHumanClearance,
        readHead: () => {
          if (!swapped) return head;
          failedReads += 1;
          if (failure === 'throw') throw Error('fixture head read unavailable');
          return 'c'.repeat(40);
        } });
      expect(r.provider.setLabels).toHaveBeenCalledOnce();
      expect(r.exitCode).toBe(0);
      expect(r.payload.ok).toBe(true);
      expect(failedReads > 0).toBe(accepted);
      expect(r.sinks.signalFix).toHaveBeenCalledOnce();
      expect(r.sinks.closeConfirmRuns).toHaveBeenCalledWith(expect.objectContaining({ headSha: head }));
      expect(r.sinks.fileApprovalPrevention).toHaveBeenCalledOnce();
      // The clearance record itself, not only the later prevention note.
      expect(r.provider.postComment.mock.calls.some(([, , body]) => body.includes(`<!-- reviewed-sha: ${head} -->`))).toBe(true);
      expect(r.provider.postComment.mock.calls.some(([, , body]) => body.includes('approval-prevention-filed:'))).toBe(true);
    });
  it.each(['PR view', 'comments', 'required checks', 'code-scanning', 'PR fetch', 'rev-parse', 'main fetch', 'audit'])('times out closed in %s with zero sinks', stage => {
    const timeout = () => { throw Object.assign(Error('fixture timed out'), { code: 'ETIMEDOUT' }); };
    const r = run({ gate: input => liveClearHumanGates({ ...input, provider: undefined,
      exec: (bin, args, opts) => {
        expect(opts).toMatchObject({ cwd: dir, timeout: 15000, killSignal: 'SIGKILL' });
        if (bin === 'git') {
          if (args[0] === 'config') return 'https://github.com/web-everything/web-everything.git';
          if (args.includes('fetch')) { if (stage === (args.includes('main') ? 'main fetch' : 'PR fetch')) timeout(); return ''; }
          if (args[0] === 'rev-parse') { if (stage === 'rev-parse') timeout(); return head; }
        }
        if (bin === 'gh' && args[0] === 'pr') {
          if (stage === 'PR view') timeout();
          return JSON.stringify({ headRefOid: head, headRefName: 'lane/fixture', labels: ['review:human'], statusCheckRollup: [] });
        }
        if (bin === 'gh' && args.some(arg => arg.includes('/comments'))) { if (stage === 'comments') timeout(); return ''; }
        if (bin === 'gh' && args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
        if (bin === 'gh' && args.some(arg => arg.includes('/code-scanning/'))) { if (stage === 'code-scanning') timeout(); return '[[]]'; }
        throw Error('unexpected fixture call');
      }, readRequiredChecks: () => { if (stage === 'required checks') timeout(); return { checks: ['test'] }; },
      readRedTeam: () => () => true,
      checkAudit: options => {
        if (stage === 'audit') timeout();
        options.exec('git', ['-C', dir, 'fetch', 'origin', 'main']);
        return { ok: true, record: { head } };
      },
    }) });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toBe('clear-human gates unreadable'); noWrites(r);
  });
});

describe('clear-human prevention sinks recheck inside the clearance lock', () => {
  it.each([1, 2])('stops at prevention write boundary %s', boundary => {
    const fileApprovalPrevention = vi.fn(() => ({ ok: true, num: 9, rel: 'backlog/9-guard.md' }));
    const postComment = vi.fn();
    let checks = 0;
    const beforeWrite = () => { if (++checks === boundary) throw Error('security evidence changed'); };
    expect(() => runApprovalPreventionFiling({ to: 'clear-human', repo: 'web-everything/web-everything', pr: 7, headSha: head,
      commentBody: '**Verdict:** accept\n- `scripts/a.mjs:1` — issue\n  - _Prevention (OWED — file it):_ add a guard',
      prComments: [], provider: { postComment }, fileApprovalPrevention, findFiledApprovalPrevention: () => null, beforeWrite,
    })).toThrow('security evidence changed');
    expect(fileApprovalPrevention).toHaveBeenCalledTimes(boundary === 1 ? 0 : 1); expect(postComment).not.toHaveBeenCalled();
  });
});
describe('clear-human dry-run', () => {
  it('dry-run preserves audit and cache files and permits only bounded fetch mutations', () => {
    vi.stubEnv('WE_COORDINATION_ROOT', dir);
    vi.stubEnv('WE_GH_ETAG_DIR', join(dir, 'etag'));
    vi.stubEnv('WE_GH_READ_MEMO_DIR', join(dir, 'memo'));
    const audit = resolveAuditRecordPath(readAuditSettings(), { home: dir, cwd: dir });
    const cache = defaultCachePath();
    const files = [audit, cache, join(dir, 'etag', 'sentinel.json'), join(dir, 'memo', 'sentinel.json')];
    for (const file of files) {
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, file === audit ? JSON.stringify({ head, base: 'b'.repeat(40), at: '2026-11-29T00:00:00Z', questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [] }) : '{"sentinel":true}');
    }
    const before = files.map(file => readFileSync(file, 'utf8'));
    const listing = readdirSync(dir, { recursive: true }).sort();
    const calls = [];
    const required = DECLARED_REQUIRED_STATUS_CHECKS['web-everything/web-everything'];
    const comments = [{ id: 'IC_one', author: { login: 'chalbert' }, body: `**Verdict:** accept\nNet basis: \`${'b'.repeat(40)}..${head}\`` }];
    const r = run({ argv: [...clear, '--dry-run'], gate: input => liveClearHumanGates({ ...input, provider: undefined,
      readRedTeam: () => () => true,
      exec: (bin, args, opts) => {
        calls.push([bin, args, opts]);
        expect(opts).toMatchObject({ timeout: 15000, killSignal: 'SIGKILL' });
        if (bin === 'gh') expect(opts.throttle.env).not.toHaveProperty('WE_GH_READ_MEMO_DIR');
        if (bin === 'git') {
          const argv = args[0] === '-C' ? args.slice(2) : args;
          if (argv[0] === 'config') return 'https://github.com/web-everything/web-everything.git';
          if (argv[0] === 'rev-parse') return head;
          if (argv[0] === 'merge-base' || argv[0] === 'fetch') return '';
        }
        if (bin === 'gh' && args[0] === 'pr') return JSON.stringify({ headRefOid: head, headRefName: 'lane/test', labels: ['advisory:accepted'], statusCheckRollup: [...required, 'CodeQL'].map(name => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })) });
        if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 1 } } } } });
        if (args.some(arg => arg.includes('/comments'))) return JSON.stringify(comments[0]);
        if (args.some(arg => arg.includes('/rules/'))) return '[[{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"test"}]}}]]';
        if (args.some(arg => arg.includes('/branches/'))) return '{"protected":true,"protection":{"required_status_checks":{"contexts":["test"]}}}';
        if (args.some(arg => arg.includes('/code-scanning/'))) return '[[]]';
        throw Error(`unexpected fixture call: ${bin} ${args.join(' ')}`);
      },
    }) });
    expect(r.exitCode, JSON.stringify(r.payload)).toBe(0); expect(r.payload.allowed).toBe(true); noWrites(r);
    expect(files.map(file => readFileSync(file, 'utf8'))).toEqual(before);
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(listing);
    const git = calls.filter(([bin]) => bin === 'git').map(([, args]) => args[0] === '-C' ? args.slice(2) : args);
    expect(git.filter(args => args[0] === 'fetch')).toEqual([['fetch', '--no-tags', 'origin', 'refs/pull/7/head'], ['fetch', 'origin', 'main']]);
    const allowed = [
      ['config', '--get-all', 'remote.origin.url'],
      ['rev-parse', '--verify', `${head}^{commit}`],
      ['rev-parse', '--verify', '--end-of-options', `${head}^{commit}`],
      ['merge-base', '--is-ancestor', 'b'.repeat(40), 'origin/main'],
      ['fetch', '--no-tags', 'origin', 'refs/pull/7/head'], ['fetch', 'origin', 'main'],
    ].map(args => JSON.stringify(args));
    expect(git.every(args => allowed.includes(JSON.stringify(args)))).toBe(true);
    expect(calls.filter(([bin]) => bin === 'gh').every(([, args]) => !args.some(arg => /\bmutation\b/.test(arg)))).toBe(true);
  });
  it.each(['--dry-run=true', '--dry-run=false', '--dry-run='])('refuses ambiguous preview syntax %s before gh', flag => {
    const r = run({ argv: [...clear, flag] });
    expect(r.exitCode).toBe(2); expect(r.payload.error).toMatch(/--dry-run accepts no value/);
    expect(r.provider.readPrState).not.toHaveBeenCalled(); noWrites(r);
  });
  it('prints the all-green preview and calls no write sink', () => {
    const r = run({ argv: [...clear, '--dry-run'] }); expect(r.exitCode).toBe(0);
    expect(r.payload).toEqual({ dryRun: true, pr: 7, head, allowed: true, missing: [] }); noWrites(r);
  });
  it('prints missing gates with exit 1 and no sinks', () => {
    const r = run({ argv: [...clear, '--dry-run'], gate: () => ({ ok: false, missing: ['audit: missing'] }) });
    expect(r.exitCode).toBe(1); expect(r.payload).toEqual({ dryRun: true, pr: 7, head, allowed: false, missing: ['audit: missing'] }); noWrites(r);
  });
  it('keeps precondition JSON and exit 2', () => {
    const r = run({ argv: [...clear.filter(arg => !arg.startsWith('--actor=')), '--dry-run'] });
    expect(r.exitCode).toBe(2); expect(r.payload.error).toMatch(/explicit --actor/); noWrites(r);
  });
  it('keeps the initial head pin JSON and exit 2', () => {
    const r = run({ argv: [...clear, '--dry-run'], heads: ['b'.repeat(40)] });
    expect(r.exitCode).toBe(2); expect(r.payload).toEqual({ error: 'live head differs from --expect-head' }); noWrites(r);
  });
  it('keeps the decideSetLabel refusal verbatim', () => {
    const labels = ['review:pending'], r = run({ argv: [...clear, '--dry-run'], labels });
    expect(r.exitCode).toBe(1); expect(r.payload.error).toBe(decideSetLabel({ to: 'clear-human', currentLabels: labels }).reason);
    expect(r.readClearHumanGates).not.toHaveBeenCalled(); noWrites(r);
  });
  it('refuses dry-run on another target before gh', () => {
    const r = run({ argv: ['7', '--repo=o/n', '--to=accepted', '--dry-run'] });
    expect(r.exitCode).toBe(2); expect(r.payload.error).toMatch(/--dry-run.*clear-human/);
    expect(r.provider.readPrState).not.toHaveBeenCalled(); noWrites(r);
  });
});
