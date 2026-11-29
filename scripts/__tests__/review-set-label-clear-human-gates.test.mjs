import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runReviewLabelCli, buildVerdictComment, decideSetLabel, runApprovalPreventionFiling, createLiveGhProvider } from '../review-set-label.mjs';
import * as throttle from '../lib/gh-throttle.mjs';
import { liveClearHumanGates } from '../lib/clear-human-gates.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS } from '../lib/required-status-checks.mjs';
import { QUESTION_HASH } from '../operations/codex-audit.mjs';
import * as delegated from '../conveyor/delegated-clear-human.mjs';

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

function run({ argv = clear, gate = () => ({ ok: true, missing: [] }), labels = ['review:human'], heads = [], live = false, lockFailure = false, useDefaultLock = false, comments = [] } = {}) {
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
    readPrState: vi.fn(() => ({ state: 'OPEN', headRefOid: heads.shift() ?? head, labels, comments, body: '' })),
    readComments: vi.fn(() => comments), readLabels: () => labels, setLabels: vi.fn(), postComment: vi.fn() };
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
  it.each([false, true])('write barrier finishes owed work with acceptance already live: %s', accepted => {
    for (const failAt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      let reads = 0;
      const r = run({ labels: ['review:human', ...(accepted ? ['review:accepted'] : [])],
        comments: [{ author: { login: 'chalbert' }, body: `**Verdict:** accept\nNet basis: \`${head}..${head}\`\n- \`scripts/a.mjs:1\` — issue\n  - _Prevention (OWED — file it):_ add a guard` }], gate: () => {
          if (++reads >= failAt) throw Error('post-write gate unavailable');
          return { ok: true, missing: [] };
        } });
      if (failAt <= 2) { expect(r.exitCode).toBe(1); noWrites(r); continue; }
      expect(r.provider.setLabels).toHaveBeenCalledOnce();
      expect(r.exitCode).toBe(0);
      expect(reads).toBe(2);
      for (const name of ['signalFix', 'closeConfirmRuns', 'fileApprovalPrevention'])
        expect(r.sinks[name], name).toHaveBeenCalledOnce();
      expect(r.sinks.reassertClearance).toHaveBeenCalledTimes(accepted ? 1 : 0);
      expect(r.provider.postComment).toHaveBeenCalledTimes(2); // clearance plus prevention receipt
    }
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

describe('shared live provider transport', () => {
  it('keeps base exec options for non-clear-human reads and writes', () => {
    const exec = vi.spyOn(throttle, 'runGhSync').mockReturnValue('{}');
    const provider = createLiveGhProvider();
    provider.readPrState('o/n', 7);
    for (const add of ['review:accepted', 'review:changes', 'review:pending']) provider.setLabels('o/n', 7, { add });
    provider.postComment('o/n', 7, 'verdict');
    for (const [, opts] of exec.mock.calls) {
      expect(opts).not.toHaveProperty('timeout');
      expect(opts).not.toHaveProperty('killSignal');
      expect(opts).not.toHaveProperty('throttle');
    }
  });
});

// The real reader, required-check parser and canonical audit run against these
// files and transports. No Git command or GitHub call escapes the fixture.
function liveGateFixture(comments = []) {
  const repo = 'web-everything/web-everything';
  const required = DECLARED_REQUIRED_STATUS_CHECKS[repo];
  const labels = ['review:human', 'advisory:accepted', 'red-team:clear'];
  const state = { headRefOid: head, headRefName: 'lane/fixture', labels,
    statusCheckRollup: [...required, 'CodeQL'].map(name => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })) };
  const auditDir = join(dir, 'workspace/.operations/coordination');
  mkdirSync(auditDir, { recursive: true });
  writeFileSync(join(auditDir, 'audits.jsonl'), JSON.stringify({ head, base: 'b'.repeat(40),
    at: '2026-11-29T00:00:00Z', questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [] }) + '\n');
  writeFileSync(join(dir, 'prefs.json'), '{}');
  writeFileSync(join(auditDir, 'required-status-checks-cache.json'), '{"sentinel":"unchanged"}\n');
  vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', join(dir, 'prefs.json'));
  vi.stubEnv('WE_COORDINATION_ROOT', auditDir);
  vi.spyOn(delegated, 'liveRedTeam').mockReturnValue(() => true);
  const exec = vi.fn((bin, args, opts) => {
    expect(opts).toMatchObject({ timeout: 15000, killSignal: 'SIGKILL' });
    if (bin === 'git') {
      const command = args[0] === '-C' ? args[2] : args[0];
      if (command === 'config') return `https://github.com/${repo}.git`;
      if (command === 'fetch' || command === 'merge-base') return '';
      if (command === 'rev-parse') return head;
    }
    if (bin === 'gh') {
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify(state);
      if (args.some(arg => arg.includes('/comments'))) return comments.map((comment, i) => JSON.stringify({ ...comment, id: `IC_${i}` })).join('\n');
      if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } } });
      if (args.some(arg => arg.includes('/code-scanning/'))) return '[[]]';
      if (args.some(arg => arg.includes('/rules/branches/'))) return JSON.stringify([[{ type: 'required_status_checks', parameters: { required_status_checks: required.map(context => ({ context })) } }]]);
      if (args.some(arg => arg.includes('/branches/'))) return JSON.stringify({ protection: { required_status_checks: { contexts: required } } });
    }
    throw Error(`unexpected transport: ${bin} ${args.join(' ')}`);
  });
  return { exec, labels, auditDir };
}

describe('clear-human live evidence boundary', () => {
  it('refuses an injected forged advisory when live gh returns no comments', () => {
    const f = liveGateFixture();
    vi.spyOn(throttle, 'execFileSyncThrottled').mockImplementation(f.exec);
    const r = run({ live: true, labels: f.labels, comments: [{ author: { login: 'chalbert' },
      body: `**Verdict:** accept\nNet basis: \`${head}..${head}\`` }] });
    expect(r.exitCode).toBe(1);
    expect(r.payload.error).toMatch(/review:.*advisory/);
    expect(f.exec.mock.calls.some(([bin, args]) => bin === 'gh' && args.some(arg => arg.includes('/comments')))).toBe(true);
    noWrites(r);
  });
  it('dry-run preserves audit and cache files and permits only bounded fetch mutations', () => {
    const f = liveGateFixture([{ author: { login: 'chalbert' }, body: `**Verdict:** accept\nNet basis: \`${head}..${head}\`` }]);
    const filesBefore = readdirSync(dir, { recursive: true });
    const paths = ['audits.jsonl', 'required-status-checks-cache.json'].map(file => join(f.auditDir, file));
    const contents = paths.map(path => readFileSync(path, 'utf8'));
    vi.spyOn(throttle, 'execFileSyncThrottled').mockImplementation(f.exec);
    const r = run({ live: true, argv: [...clear, '--dry-run'], labels: f.labels });
    expect(r.exitCode).toBe(0); expect(r.payload.allowed).toBe(true); noWrites(r);
    expect(readdirSync(dir, { recursive: true })).toEqual(filesBefore);
    expect(paths.map(path => readFileSync(path, 'utf8'))).toEqual(contents);
    const git = f.exec.mock.calls.filter(([bin]) => bin === 'git');
    expect(git.filter(([, args]) => args.includes('fetch')).map(([, args]) => args)).toEqual([
      ['fetch', '--no-tags', 'origin', 'refs/pull/7/head'], ['-C', dir, 'fetch', 'origin', 'main'],
    ]);
    for (const [, args, opts] of git) {
      expect(['config', 'rev-parse', 'merge-base', 'fetch']).toContain(args[0] === '-C' ? args[2] : args[0]);
      expect(opts).toMatchObject({ timeout: 15000, killSignal: 'SIGKILL' });
    }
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
