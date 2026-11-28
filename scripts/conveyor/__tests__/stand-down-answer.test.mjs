import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import standDown3507 from './fixtures/stand-down-3507.json';
import { buildOperatorAnswer, isOperatorAnswerStandDownSuperseded, latestUnresolvedStandDown, latestOperatorAnswer, parseOperatorAnswer } from '../stand-down-answer-core.mjs';
import { rearmCoversVerdict } from '../../review-set-label.mjs';
import { runStandDownAnswer } from '../stand-down-answer.mjs';
import { decideEmptyFixRound, rearmWindow, REARM_COMMENT_MARKER } from '../rearm-review.mjs';
import { buildStandDownComment } from '../stand-down.mjs';
import { countUnresolvedStandDowns, planReconcile } from '../reconcile-core.mjs';
import { buildAuthorActorMarker } from '../../lib/review-independence.mjs';
import { dispatchFix, planFixesFromReconcile, tryResumeFix } from '../reconcile-fix-dispatch.mjs';

const reason = 'Scope correction is fine but must be careful to going against goal and decision and escalate if needed';
const record = { standDownId: 'IC_stopped', reason, actor: 'chalbert', channel: 'Codex chat' };
const trusted = (body, id = 'IC_answer') => ({ id, body, author: { login: 'web-everything' }, viewerDidAuthor: false });
const stop = trusted(buildStandDownComment({ reason: 'needs-judgment', detail: '#4650 conflicts with #4658' }), record.standDownId);
const answer = trusted(buildOperatorAnswer(record));
const argv = ['3181', '--repo=web-everything/web-everything', `--reason=${reason}`, '--actor=chalbert', '--channel=Codex chat'];
const pr = (comments) => ({ number: 3181, state: 'OPEN', headRefName: 'lane/answer-test', headRefOid: 'a'.repeat(40),
  labels: [{ name: 'review:changes' }], mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED' }],
  comments: [trusted('1. Correct the prepare scope guard.'), ...comments], files: [{ path: 'scripts/prepare.mjs' }] });

describe('legacy answer exact-head reads', () => {
  const head = 'b'.repeat(40), at = '2026-11-25T12:51:49Z', date = '2026-11-25T12:00:00Z';
  const now = Date.parse('2026-11-27T12:00:00Z');
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture\` at \`${head.slice(0, 9)}\`\n<!-- fix-claim who=fixture -->`, 'IC_begin');
  let forbidden, runAnswer;
  beforeAll(async () => {
    forbidden = vi.fn(() => { throw Error('external subprocess forbidden'); });
    vi.doMock('node:child_process', async orig => ({ ...await orig(), execFileSync: forbidden, spawnSync: forbidden, spawn: forbidden }));
    vi.doMock('../../lib/proc-read.mjs', () => ({ execRead: forbidden }));
    ({ runStandDownAnswer: runAnswer } = await import('../stand-down-answer.mjs'));
  });
  beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(now); forbidden.mockClear(); });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => { vi.doUnmock('node:child_process'); vi.doUnmock('../../lib/proc-read.mjs'); });
  const fixture = ({ headDate = date, fail = false, moved = false, rereadFail = false, named = false, noCode = false, preview = false, unresolved = false } = {}) => {
    const snapshot = { headRefOid: head, labels: [{ name: 'status:answered-waiting-fixer' }],
      comments: [{ ...begin, createdAt: date }, { ...stop, body: buildStandDownComment({ reason: 'needs-judgment', ...(named ? { head } : {}) }), createdAt: at }, ...(unresolved ? [] : [answer])],
      commits: Array.from({ length: 100 }, (_, i) => ({ oid: (i + 1).toString(16).padStart(40, '0'), committedDate: date })) };
    let liveReads = 0;
    const gh = vi.fn((args, opts) => {
      if (args[0] === 'api') { if (fail) throw Error('head failed'); return JSON.stringify({ sha: head, committer: { date: headDate } }); }
      if (args[1] === 'view' && args[args.indexOf('--json') + 1] === 'headRefOid') {
        liveReads++; if (rereadFail && liveReads === 2) throw Error('live head failed');
        return JSON.stringify({ headRefOid: moved && liveReads === 2 ? 'c'.repeat(40) : head });
      }
      if (args[1] === 'view') return JSON.stringify(snapshot);
      if (args[1] === 'comment') return 'posted';
      throw Error('unexpected gh');
    });
    return { gh, snapshot, args: [...argv, '--disposition=rearm-review', ...(noCode ? ['--no-code-owed'] : []), ...(preview ? ['--preview'] : [])] };
  };
  const writes = gh => gh.mock.calls.filter(([a]) => a[1] === 'comment');
  const dateReads = gh => gh.mock.calls.filter(([a]) => a[0] === 'api');
  const liveReads = gh => gh.mock.calls.filter(([a]) => a[a.indexOf('--json') + 1] === 'headRefOid');
  const invoke = async (options = {}) => {
    const f = fixture(options);
    return { ...f, call: () => runAnswer(f.args, { gh: f.gh }) };
  };
  it('stand-down-answer legacy re-arm works on a 225-commit PR', async () => {
    const { call, gh } = await invoke(); expect(call()).toBe('posted'); expect(writes(gh)).toHaveLength(1);
    expect(parseOperatorAnswer(trusted(writes(gh)[0][0].at(-1)))).toMatchObject({ supersedes: 'IC_answer', disposition: 'rearm-review' });
    expect(forbidden).not.toHaveBeenCalled();
  });
  it('legacy-invalid-stand-down-time-refuses-before-head-read', async () => {
    const f = fixture(); f.snapshot.comments[1].createdAt = 'invalid';
    expect(() => runAnswer(f.args, { gh: f.gh })).toThrow(/no unresolved stand-down/);
    expect(dateReads(f.gh)).toEqual([]); expect(liveReads(f.gh)).toEqual([]); expect(writes(f.gh)).toEqual([]);
    expect(forbidden).not.toHaveBeenCalled();
  });
  it('legacy-rearm-equal-timestamp-succeeds', async () => { const { call, gh } = await invoke({ headDate: at }); expect(call()).toBe('posted'); expect(writes(gh)).toHaveLength(1); });
  it.each([['head-read-fails', { fail: true }, 0], ['head-postdates-stand-down', { headDate: '2026-11-25T13:02:59Z' }, 1],
    ['answer-passes-date-now', { headDate: new Date(now + 86_400_000).toISOString() }, 0]])('legacy answer refuses %s', async (_name, opts, expectedLive) => {
    const { call, gh } = await invoke(opts); expect(call).toThrow(/no unresolved stand-down/);
    expect(dateReads(gh)).toHaveLength(1); expect(liveReads(gh)).toHaveLength(expectedLive); expect(writes(gh)).toHaveLength(0); expect(forbidden).not.toHaveBeenCalled();
  });
  it('answer-uses-injected-gh', async () => { const { call, gh } = await invoke(); call(); expect(dateReads(gh)[0][0]).toEqual(['api', `repos/web-everything/web-everything/git/commits/${head}`]); expect(forbidden).not.toHaveBeenCalled(); });
  it('answer-head-read-forwards-4mib-maxbuffer', async () => {
    const { call, gh } = await invoke(); expect(call()).toBe('posted');
    expect(dateReads(gh)[0][1]).toMatchObject({ timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    expect(liveReads(gh)).toHaveLength(2);
    for (const [, opts] of liveReads(gh)) expect(opts).toMatchObject({ timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    const root = mkdtempSync(join(tmpdir(), 'answer-head-options-'));
    try {
      const f = fixture(), hook = join(root, 'preload.mjs');
      writeFileSync(hook, `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';
        const snapshot = ${JSON.stringify(f.snapshot)}; globalThis.headCalls = [];
        cp.execFileSync = (file, args, opts) => {
          if (file !== 'gh') throw Error('unexpected subprocess');
          globalThis.headCalls.push({ args, opts });
          if (args[0] === 'api') return JSON.stringify({ sha: ${JSON.stringify(head)}, committer: { date: ${JSON.stringify(date)} } });
          if (args[1] === 'view') return JSON.stringify(snapshot);
          if (args[1] === 'comment') return 'posted';
          throw Error('unexpected gh');
        }; syncBuiltinESMExports();`);
      const result = spawnSync(process.execPath, ['--import', hook, '--input-type=module', '-e',
        `import { runStandDownAnswer } from ${JSON.stringify(pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../stand-down-answer.mjs')).href)};
         runStandDownAnswer(${JSON.stringify(f.args)}); console.log(JSON.stringify(globalThis.headCalls));`],
        { cwd: root, env: { ...process.env, HOME: root, NODE_OPTIONS: '' }, encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024 });
      expect(result.status, result.stderr).toBe(0);
      const calls = JSON.parse(result.stdout);
      expect(calls.find(c => c.args[0] === 'api').opts).toMatchObject({ timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
      expect(calls[0].opts.maxBuffer).toBe(64 * 1024 * 1024);
      const rereads = calls.filter(c => c.args[c.args.indexOf('--json') + 1] === 'headRefOid');
      expect(rereads).toHaveLength(2);
      for (const call of rereads) expect(call.opts).toMatchObject({ timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('answer-snapshot-drops-commits-field', async () => {
    const { call, gh } = await invoke(); call(); expect(gh.mock.calls[0][0].at(-1).split(',')).toEqual(['comments', 'labels', 'headRefOid']);
  });
  it('legacy-answer-makes-one-date-lookup', async () => { const { call, gh } = await invoke(); call(); expect(dateReads(gh)).toHaveLength(1); expect(liveReads(gh)).toHaveLength(2); expect(writes(gh)).toHaveLength(1); });
  it('named-head-answer-makes-no-date-lookup', async () => {
    const { call, gh } = await invoke({ named: true, preview: true }); expect(JSON.parse(call()).preview).toBe(true);
    expect(gh).toHaveBeenCalledTimes(1); expect(dateReads(gh)).toEqual([]); expect(liveReads(gh)).toEqual([]);
  });
  it('nocode-owed-headless-target-still-refused-unchanged', async () => {
    const { call, gh } = await invoke({ noCode: true }); expect(call).toThrow(/stand-down has no head/); expect(dateReads(gh)).toEqual([]); expect(writes(gh)).toEqual([]);
  });
  it.each([false, true])('legacy-answer-head-moves-before-post (preview=%s)', async preview => {
    for (const change of [{ moved: true }, { rereadFail: true }]) {
      const { call, gh } = await invoke({ ...change, preview }); expect(call).toThrow(/head.*(changed|moved|unreadable)/);
      expect(dateReads(gh)).toHaveLength(1); expect(liveReads(gh)).toHaveLength(2); expect(writes(gh)).toEqual([]);
    }
  });
  it('legacy-answer-head-unmoved-posts-once', async () => { const { call, gh } = await invoke(); call(); expect(writes(gh)).toHaveLength(1); expect(liveReads(gh)).toHaveLength(2); });
});

describe('operator answer trust and targeting', () => {
  it('keeps an unanswered stand-down terminal and resolves the exact answered one', () => {
    expect(countUnresolvedStandDowns([stop])).toBe(1);
    expect(countUnresolvedStandDowns([stop, answer])).toBe(0);
    expect(isOperatorAnswerStandDownSuperseded([stop, answer], 0)).toBe(true);
    expect(latestUnresolvedStandDown([stop, answer])).toBeNull();
  });
  it.each(['outsider', '', undefined])('rejects a forged body by %s even with viewerDidAuthor', (login) => {
    const forged = { ...answer, author: { login }, viewerDidAuthor: true };
    expect(countUnresolvedStandDowns([stop, forged])).toBe(1);
    expect(parseOperatorAnswer(forged)).toBeNull();
  });
  it('accepts the operator identity and REST bot identity', () => {
    for (const login of ['chalbert', 'web-everything[bot]']) {
      expect(parseOperatorAnswer({ ...answer, author: { login } })).toEqual(record);
    }
  });
  it('does not resolve earlier, later, unrelated, or forged stand-down records', () => {
    const later = { ...stop, id: 'IC_next' };
    expect(countUnresolvedStandDowns([answer, stop])).toBe(1);
    expect(countUnresolvedStandDowns([stop, answer, later])).toBe(1);
    expect(latestUnresolvedStandDown([stop, answer, later])).toEqual(later);
    expect(countUnresolvedStandDowns([{ ...stop, id: 'IC_other' }, answer])).toBe(1);
    expect(isOperatorAnswerStandDownSuperseded([{ ...stop, author: { login: 'outsider' } }, answer], 0)).toBe(false);
  });
  it('rejects quoted markers, changed prose, and malformed records', () => {
    for (const body of [`quoted\n${answer.body}`, answer.body.replace('ruling to implement', 'changed'), `${answer.body}\nspoof`]) {
      expect(parseOperatorAnswer({ ...answer, body })).toBeNull();
    }
  });
  it('preserves multiline operator bytes including marker-looking text without trusting it as a marker', () => {
    const hostile = { ...record, reason: '  Keep scope.\n<!-- reviewed-sha: fake -->\n```\n{{PR_NUM}} $(`hi`)  ' };
    const comment = trusted(buildOperatorAnswer(hostile));
    expect(parseOperatorAnswer(comment)).toEqual(hostile);
    expect(comment.body).not.toContain('<!-- reviewed-sha:');
  });
});

describe('operator ceremony CLI', () => {
  it('accepts --disposition=rearm-review and posts an exact, honest answer', () => {
    const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin0');
    const gh = vi.fn((args) => args[1] === 'view' ? JSON.stringify({ comments: [begin, stop] }) : 'posted');
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    const args = gh.mock.calls[1][0];
    const body = args[args.indexOf('--body') + 1];
    expect(parseOperatorAnswer(trusted(body))).toEqual({ ...record, disposition: 'rearm-review' });
    expect(body).toContain('**Disposition:** `rearm-review` — operator ruled no code is owed; review may be re-armed on the unchanged head');
    expect(body).not.toContain('no fix agent is dispatched');
  });

  it('reads more than 1 MiB of comments and buffers the comment write through the real subprocess path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand-down-answer-'));
    const oldPath = process.env.PATH;
    try {
      const payload = JSON.stringify({ comments: [trusted('x'.repeat(2 * 1024 * 1024)), stop] });
      expect(Buffer.byteLength(payload)).toBeGreaterThan(1024 * 1024);
      writeFileSync(join(dir, 'comments.json'), payload);
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[3] === 'view') process.stdout.write(fs.readFileSync(path.join(__dirname, 'comments.json')));
else {
  fs.writeFileSync(path.join(__dirname, 'answer.txt'), process.argv[process.argv.indexOf('--body') + 1]);
  process.stdout.write('x'.repeat(2 * 1024 * 1024));
}
`, { mode: 0o755 });
      process.env.PATH = `${dir}:${oldPath}`;
      expect(runStandDownAnswer(argv)).toHaveLength(2 * 1024 * 1024);
      expect(parseOperatorAnswer(trusted(readFileSync(join(dir, 'answer.txt'), 'utf8')))).toEqual(record);
    } finally {
      if (oldPath === undefined) delete process.env.PATH;
      else process.env.PATH = oldPath;
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('names a failed comments read in one line and performs no write', () => {
    const gh = vi.fn(() => { throw new Error('spawnSync gh ENOBUFS\nlarge subprocess diagnostics'); });
    expect(() => runStandDownAnswer(argv, { gh })).toThrow(
      /^Could not read comments for web-everything\/web-everything PR #3181: spawnSync gh ENOBUFS$/,
    );
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('keeps #3507’s later-cycle stand-down unresolved and posts an answer to that exact comment', () => {
    const { comments } = structuredClone(standDown3507);
    const target = comments.at(-1);
    expect(latestUnresolvedStandDown(comments)).toEqual(target);
    expect(countUnresolvedStandDowns(comments)).toBe(1);
    const gh = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments });
      comments.push(trusted(args[args.indexOf('--body') + 1]));
      return 'posted';
    });
    expect(runStandDownAnswer(['3507', ...argv.slice(1)], { gh })).toBe('posted');
    expect(parseOperatorAnswer(comments.at(-1))).toEqual({ ...record, standDownId: target.id });
    expect(countUnresolvedStandDowns(comments)).toBe(0);
    expect(latestUnresolvedStandDown(comments)).toBeNull();
    expect(gh).toHaveBeenCalledTimes(2);
  });
  it.each(['reason', 'actor', 'channel', 'repo'])('refuses missing/blank --%s before IO', (key) => {
    for (const replacement of [null, `--${key}=   `]) {
      const args = argv.filter((a) => !a.startsWith(`--${key}=`));
      if (replacement) args.push(replacement);
      const gh = vi.fn();
      expect(() => runStandDownAnswer(args, { gh })).toThrow(`--${key}`);
      expect(gh).not.toHaveBeenCalled();
    }
  });
  it.each([[[]], [[stop, answer]]])('refuses with no unresolved stand-down', (comments) => {
    const gh = vi.fn(() => JSON.stringify({ comments }));
    expect(() => runStandDownAnswer(argv, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('posts ONE comment against the latest unresolved stop; a rerun refuses', () => {
    const comments = [stop, { ...stop, id: 'IC_latest' }];
    const gh = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments });
      const body = args[args.indexOf('--body') + 1];
      comments.push(trusted(body));
      return 'posted';
    });
    expect(runStandDownAnswer(argv, { gh })).toBe('posted');
    expect(gh.mock.calls.filter(([args]) => args[1] === 'comment')).toHaveLength(1);
    expect(parseOperatorAnswer(comments.at(-1))).toEqual({ ...record, standDownId: 'IC_latest' });
    // NEWEST WINS (live plateau #220, 2026-10-10): answering the latest stop also clears every older one — an
    // older record left standing refused the PR `stood-down` forever after the operator had answered.
    expect(countUnresolvedStandDowns(comments)).toBe(0);
    const single = [stop];
    const once = (args) => {
      if (args[1] === 'view') return JSON.stringify({ comments: single });
      single.push(trusted(args.at(-1))); return '';
    };
    runStandDownAnswer(argv, { gh: once });
    expect(() => runStandDownAnswer(argv, { gh: once })).toThrow('no unresolved');
  });
  it('fails closed on missing comments, missing ids, failed reads, and failed writes', () => {
    for (const snapshot of [{}, { comments: [{ ...stop, id: undefined }] }]) {
      const gh = vi.fn(() => JSON.stringify(snapshot));
      expect(() => runStandDownAnswer(argv, { gh })).toThrow();
      expect(gh).toHaveBeenCalledTimes(1);
    }
    const gh = vi.fn(() => { throw new Error('read failed'); });
    expect(() => runStandDownAnswer(argv, { gh })).toThrow('read failed');
    const writeFailure = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments: [stop] });
      throw new Error('ambiguous write');
    });
    expect(() => runStandDownAnswer(argv, { gh: writeFailure })).toThrow('ambiguous write');
    expect(writeFailure).toHaveBeenCalledTimes(2);
  });
});

it('reconciles the answered PR into a fix and carries the verbatim ruling through planning into the spawned brief', () => {
  const plan = (comments) => planReconcile({ prs: [pr(comments)], agents: [], durableCounts: {}, now: Date.now() });
  expect(plan([stop]).refusals[0].kind).toBe('stood-down');
  const result = plan([stop, answer]);
  expect(result.refusals).toEqual([]);
  expect(result.dispatch).toHaveLength(1);
  expect(result.dispatch[0]).toMatchObject({ kind: 'fix', operatorAnswer: record });
  const { planned } = planFixesFromReconcile(result.dispatch, () => null, () => [], () => [], 'we', () => ['scripts/prepare.mjs']);
  expect(planned[0].operatorAnswer).toEqual(record);
  const spawnAgent = vi.fn(() => '');
  dispatchFix({ ...planned[0], lane: 9 }, {
    root: '/repo', readBrief: () => 'Fix PR {{PR_NUM}}', mintSessionId: () => 'answer-test', spawnAgent,
    acquireClaim: () => ({ ok: true }), releaseClaim: () => {},
    ensureSessionCwd: (cwd) => cwd, sessionCwdFor: () => '/tmp/answer-test',
    resolveSettingsEnv: () => ({}), isolateSession: () => ({ worktreeSettings: {} }),
  });
  const prompt = spawnAgent.mock.calls[0][0].at(-1);
  expect(prompt).toContain(reason);
  expect(prompt.indexOf(reason)).toBeLessThan(prompt.indexOf('Fix PR 3181'));
  expect(prompt).toContain('lifecycle fields');
});


it('carries the ruling into an ownership-confirmed resumed fix as well', () => {
  const candidate = 'cand-0000-0000-0000-000000000000';
  const head = 'deadbeef'.repeat(5);
  // This prompt fixture uses a synthetic lane; real permission migration is covered in reconcile-fix-dispatch.test.mjs.
  const grantConflictHelper = vi.fn(() => ({ ok: true }));
  const spawnAgent = vi.fn(() => 'backgrounded · candxxxx\n');
  const result = tryResumeFix({ pr: 3181, itemNum: null, laneRef: 'lane/answer-test', scope: ['we:scripts/prepare.mjs'],
    isConflict: true, body: buildAuthorActorMarker(candidate), headRefOid: head, operatorAnswer: record }, {
    root: '/repo', spawnAgent, grantConflictHelper,
    listAgentsAll: () => [{ sessionId: candidate, id: 'candxxxx', cwd: '/lanes/lane-4', name: 'fix-3181' }],
    resolveHead: () => head, acquireClaim: () => ({ ok: true }), releaseClaim: () => {},
    ensureSessionCwd: (cwd) => cwd, sessionCwdFor: () => '/tmp/answer-resume',
  });
  expect(result.resumed).toBe(true);
  expect(grantConflictHelper).toHaveBeenCalledTimes(1);
  expect(grantConflictHelper).toHaveBeenCalledWith('/lanes/lane-4');
  expect(spawnAgent).toHaveBeenCalledTimes(1);
  expect(spawnAgent.mock.calls[0][0].at(-1)).toContain(reason);
});

it('passes the most recently posted valid answer even when older holds are answered last', () => {
  const newerStop = { ...stop, id: 'IC_newer' };
  const newerAnswer = trusted(buildOperatorAnswer({ ...record, standDownId: newerStop.id, reason: 'Second question answered first.' }));
  expect(latestOperatorAnswer([stop, newerStop, newerAnswer, answer])).toEqual(record);
});

import { buildLoadFlakeResolvedComment } from '../stand-down.mjs';
it('exhausted load retries are terminal until the operator answers', () => {
  const exhausted = trusted(buildLoadFlakeResolvedComment({ altSha: '9202eee8a', result: 'exhausted' }), record.standDownId);
  expect(countUnresolvedStandDowns([exhausted])).toBe(1);
  expect(latestUnresolvedStandDown([exhausted])).toEqual(exhausted);
  expect(countUnresolvedStandDowns([exhausted, answer])).toBe(0);
});

describe('rearm-review re-answer supersedes an answered stand-down (#6748 deadlock)', () => {
  const fixBegin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const dated = (c, createdAt) => ({ ...c, createdAt });
  const view = (over = {}) => ({
    comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')],
    labels: [{ name: 'status:answered-waiting-fixer' }],
    headCommit: { sha: 'b'.repeat(40), committer: { date: '2026-11-14T09:00:00Z' } },
    headRefOid: 'b'.repeat(40),
    ...over,
  });
  const run = (snapshot, extra = ['--disposition=rearm-review']) => {
    const gh = vi.fn((args) => args[0] === 'api' ? JSON.stringify(snapshot.headCommit) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, ...extra], { gh }) };
  };
  it.each([
    ['an unresolved stand-down', false, 'web-everything'],
    ['an already answered stand-down', true, 'web-everything'],
    ['an unresolved stand-down via the App bot', false, 'web-everything[bot]'],
    ['an already answered stand-down via the App bot', true, 'web-everything[bot]'],
  ])('the operator relay posts an answer the guard accepts for %s', (_name, alreadyAnswered, login) => {
    const snapshot = view();
    if (!alreadyAnswered) snapshot.comments.pop();
    const gh = vi.fn((args) => {
      if (args[0] === 'api') return JSON.stringify(snapshot.headCommit);
      if (args[1] === 'view') return JSON.stringify(snapshot);
      // The documented relay inherits automation credentials; --actor names the operator, not the poster.
      snapshot.comments.push({ ...trusted(args[args.indexOf('--body') + 1], 'IC_relay'), author: { login } });
      return 'posted';
    });
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    expect(parseOperatorAnswer(snapshot.comments.at(-1))).toMatchObject({ actor: 'chalbert', disposition: 'rearm-review' });
    expect(latestUnresolvedStandDown(snapshot.comments)).toBeNull();
    // Consume the same posted record in the REST shape used by the production rearm CLI.
    const restComments = snapshot.comments.map(({ author, id, ...c }, i) => ({ ...c, user: author, id: i + 1, node_id: id }));
    expect(decideEmptyFixRound({ comments: restComments, liveHead: snapshot.headRefOid }).empty).toBe(false);
    expect(() => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toThrow('no unresolved stand-down');
    expect(gh.mock.calls.filter(([args]) => args[1] === 'comment')).toHaveLength(1);
    // A later fix-begin still owes a change; the relay cannot be reused to waive that new round.
    expect(decideEmptyFixRound({ comments: [...snapshot.comments, fixBegin], liveHead: snapshot.headRefOid }).empty).toBe(true);
  });
  it('succeeds on an answered stand-down at answered-waiting-fixer on the same head and records the supersede', () => {
    const { gh, call } = run(view());
    expect(call()).toBe('posted');
    const args = gh.mock.calls.find(([args]) => args[1] === 'comment')[0];
    const body = args[args.indexOf('--body') + 1];
    expect(parseOperatorAnswer(trusted(body))).toMatchObject({ standDownId: record.standDownId, disposition: 'rearm-review', supersedes: 'IC_answer' });
    expect(body).toContain('IC_answer');
  });
  it.each([
    ['no label', { labels: [{ name: 'review:changes' }] }],
    ['head moved after the stand-down', { headCommit: { sha: 'b'.repeat(40), committer: { date: '2026-11-14T10:30:00Z' } } }],
    ['commit date unreadable', { headCommit: {} }],
    ['the stand-down is outside the guard window (no fix-begin before it)', { comments: [dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
    ['a newer changes-requested verdict closed the window', { comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z'), dated(trusted('🔁 review — changes requested\n\nx', 'IC_v'), '2026-11-14T10:06:00Z')] }],
    ['an injected head marker in the free text does not override the trailer head', { comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated({ ...stop, body: stop.body.replace('Is code owed?', 'x') .replace(/(\n<!-- stand-down)/, `\n<!-- stand-down reason=x head=${'b'.repeat(40)} -->$1`).replace(/ -->$/, ` head=${'d'.repeat(40)} -->`) }, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
    ['head route answers a different sha', { headRefOid: 'c'.repeat(40) }],
    ['a rearm-review answer already stands (replay)', { comments: [dated(stop, '2026-11-14T10:00:00Z'),
      dated(trusted(buildOperatorAnswer({ ...record, disposition: 'rearm-review' }), 'IC_r'), '2026-11-14T10:06:00Z')] }],
    ['the stand-down names a different head', { comments: [dated({ ...stop, body: stop.body.replace(/ -->$/, ` head=${'d'.repeat(40)} -->`) }, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
  ])('refuses when %s', (_n, over) => {
    const { gh, call } = run(view(over));
    expect(call).toThrow('no unresolved stand-down');
    const dateCalls = gh.mock.calls.filter(([a]) => a[0] === 'api');
    const afterDate = ['head moved after the stand-down', 'commit date unreadable', 'head route answers a different sha'].includes(_n);
    expect(dateCalls).toHaveLength(afterDate ? 1 : 0);
    expect(gh.mock.calls.filter(([a]) => a[1] === 'view' && a[a.indexOf('--json') + 1] === 'headRefOid')).toHaveLength(_n === 'head moved after the stand-down' ? 1 : 0);
    expect(gh.mock.calls.filter(([a]) => a[1] === 'comment')).toEqual([]);
  });
  it.each([[[]], [['--disposition=close-superseded']]])('any other disposition (%j) still needs an unresolved stand-down', (extra) => {
    const { gh, call } = run(view(), extra.length ? extra : []);
    expect(call).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
});

describe('#6748 real sequence at the CLI: 106 -> answer 108 -> fix-begin 110 -> fix-begin 113 (same head)', () => {
  const HEAD = '4'.repeat(9) + 'e'.repeat(31);
  const begin = (id, at) => ({ ...trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\`\n<!-- fix-claim who=fix-6748 -->`, id), createdAt: at });
  const s106 = { ...trusted(buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?' }), 'IC_106'), createdAt: '2026-11-14T19:47:47Z' };
  const a108 = { ...trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_106' }), 'IC_108'), createdAt: '2026-11-14T19:54:00Z' };
  const snap = (extra = []) => ({
    comments: [begin('IC_105', '2026-11-14T19:47:37Z'), s106, a108, begin('IC_110', '2026-11-14T22:49:59Z'), begin('IC_113', '2026-11-14T23:35:29Z'), ...extra],
    labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
    headCommit: { sha: HEAD, committer: { date: '2026-11-14T17:41:22Z' } },
  });
  const post = (snapshot) => {
    const gh = vi.fn((args) => args[0] === 'api' ? JSON.stringify(snapshot.headCommit) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh }) };
  };
  it('posts a rearm-review answer that targets 106 and supersedes 108', () => {
    const { gh, call } = post(snap());
    expect(call()).toBe('posted');
    const args = gh.mock.calls.find(([args]) => args[1] === 'comment')[0];
    expect(parseOperatorAnswer(trusted(args[args.indexOf('--body') + 1]))).toMatchObject({ standDownId: 'IC_106', supersedes: 'IC_108', disposition: 'rearm-review' });
  });
  it('the guard accepts exactly the answer the CLI posts', () => {
    const { gh, call } = post(snap());
    call();
    const args = gh.mock.calls.find(([args]) => args[1] === 'comment')[0];
    const posted = { ...trusted(args[args.indexOf('--body') + 1], 'IC_new'), author: { login: 'chalbert' } };
    expect(decideEmptyFixRound({ comments: [...snap().comments, posted], liveHead: HEAD }).empty).toBe(false);
  });
  it('refuses a second rearm-review in the same window', () => {
    const posted = { ...trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_106', disposition: 'rearm-review', supersedes: 'IC_108' }), 'IC_new'), author: { login: 'chalbert' }, createdAt: '2026-11-14T23:50:00Z' };
    const { gh, call } = post(snap([posted, begin('IC_120', '2026-11-14T23:55:00Z')]));
    expect(call).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
});

describe('rearm-review on an UNRESOLVED stand-down goes through the same guard window', () => {
  const fixBegin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const run = (comments) => {
    const gh = vi.fn((args) => args[1] === 'view' ? JSON.stringify({ comments }) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh }) };
  };
  it('refuses an unresolved stand-down the guard would ignore (no fix-begin before it)', () => {
    const { gh, call } = run([stop]);
    expect(call).toThrow(/guard|window/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  const done = trusted(buildOperatorAnswer({ ...record, disposition: 'rearm-review' }), 'IC_done');
  const later = { ...stop, id: 'IC_later' };
  const renewed = [fixBegin, stop, done, fixBegin, later];
  it('refuses a stale unresolved id outside the latest verdict window without writing', () => {
    const { gh, call } = run([...renewed, trusted('🔁 review — changes requested'), fixBegin]);
    expect(call).toThrow(/guard|window/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('refuses answering the same rearmed stand-down twice after a later fix-begin', () => {
    const { gh, call } = run([fixBegin, stop, done, fixBegin]);
    expect(call).toThrow('no unresolved');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('accepts the newest post-rearm stand-down (already answered: %s)', alreadyAnswered => {
    const comments = [...renewed, fixBegin];
    if (alreadyAnswered) comments.push(trusted(buildOperatorAnswer({ ...record, standDownId: later.id }), 'IC_non_rearm'));
    const snapshot = { comments, labels: [{ name: 'status:answered-waiting-fixer' }],
      headRefOid: 'b'.repeat(40), headCommit: { sha: 'b'.repeat(40), committer: { date: '2026-11-14T09:00:00Z' } } };
    snapshot.comments = comments.map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' }));
    const gh = vi.fn(args => args[0] === 'api' ? JSON.stringify(snapshot.headCommit) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls.find(([a]) => a[1] === 'comment')[0].at(-1), 'IC_new');
    expect(parseOperatorAnswer(posted)).toMatchObject({ standDownId: later.id, disposition: 'rearm-review',
      ...(alreadyAnswered ? { supersedes: 'IC_non_rearm' } : {}) });
    expect(decideEmptyFixRound({ comments: [...comments, posted], liveHead: 'b'.repeat(40) }).empty).toBe(false);
    snapshot.comments.push(posted, fixBegin);
    expect(() => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toThrow('no unresolved');
  });
  it('posts for an unresolved stand-down inside the window, and the guard accepts that answer', () => {
    const { gh, call } = run([fixBegin, stop]);
    expect(call()).toBe('posted');
    const args = gh.mock.calls[1][0];
    const posted = { ...trusted(args[args.indexOf('--body') + 1], 'IC_new'), author: { login: 'chalbert' } };
    expect(decideEmptyFixRound({ comments: [fixBegin, stop, posted], liveHead: 'b'.repeat(40) }).empty).toBe(false);
  });
});


describe('explicit no-code-owed ceremony', () => {
  const HEAD = 'b'.repeat(40);
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const rearm = (standDownId) => trusted(buildOperatorAnswer({ ...record, standDownId, disposition: 'rearm-review' }));
  const comments = [begin, stop, rearm(stop.id), begin, { ...stop, id: 'IC_second' }, rearm('IC_second'),
    begin, { ...stop, id: 'IC_third' }];
  // Successful no-code ceremonies now require the stand-down itself to pin the head.
  const headedComments = comments.map(c => c.body === stop.body
    ? { ...c, body: c.body.replace(/ -->$/, ` head=${HEAD} -->`) } : c);
  const args = [...argv, '--disposition=rearm-review', '--no-code-owed'];
  const mock = (labels, thread = comments) => vi.fn(a => a[1] === 'view' ? JSON.stringify({ comments: thread, labels, headRefOid: HEAD }) : 'posted');

  it('refuses noCodeOwed without rearm-review or with a non-boolean value', () => {
    for (const noCodeOwed of [true, false, 'true', null]) {
      expect(() => buildOperatorAnswer({ ...record, noCodeOwed })).toThrow('noCodeOwed');
    }
    expect(() => buildOperatorAnswer({ ...record, disposition: 'close-superseded', noCodeOwed: true })).toThrow('noCodeOwed');
    expect(() => buildOperatorAnswer({ ...record, disposition: 'rearm-review', noCodeOwed: 'true' })).toThrow('noCodeOwed');
  });
  it('rejects invalid, valued, duplicate, and unknown CLI flags before IO', () => {
    for (const flags of [['--no-code-owed'], ['--disposition=close-superseded', '--no-code-owed'],
      ['--disposition=rearm-review', '--no-code-owed=true'],
      ['--disposition=rearm-review', '--no-code-owed', '--no-code-owed'], ['--unknown']]) {
      const gh = vi.fn();
      expect(() => runStandDownAnswer([...argv, ...flags], { gh })).toThrow();
      expect(gh).not.toHaveBeenCalled();
    }
  });
  it('refuses no-code-owed while red-team:blocked stands without writing', () => {
    const gh = mock([{ name: 'red-team:blocked' }]);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('rearm-review --no-code-owed refused: red-team:blocked stands, a fix is owed');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('refuses no-code-owed while red-team:pending without writing', () => {
    const gh = mock([{ name: 'red-team:pending' }]);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('rearm-review --no-code-owed refused: red-team:pending, a security verdict is not final');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a moved named head (already answered: %s)', answered => {
    const target = { ...comments.at(-1), body: comments.at(-1).body.replace(/ -->$/, ` head=${'a'.repeat(40)} -->`) };
    const snapshot = { comments: [...comments.slice(0, -1), target, ...(answered ? [rearm(target.id)] : [])],
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow('rearm-review --no-code-owed refused: head moved since the stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, '', 'b'.repeat(39), 'g'.repeat(40)])('refuses an unreadable live head without a named head (%s)', headRefOid => {
    const gh = vi.fn(() => JSON.stringify({ comments, labels: [], headRefOid }));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('live head is not a 40-hex SHA');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a missing prior answer id (named head: %s)', named => {
    const target = { ...comments.at(-1), ...(named ? { body: comments.at(-1).body.replace(/ -->$/, ` head=${HEAD} -->`) } : {}) };
    const prior = { ...rearm(target.id), id: undefined };
    const snapshot = { comments: [...comments.slice(0, -1), target, prior],
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, null, [{}]])('refuses no-code-owed with incomplete labels (%j)', labels => {
    const gh = mock(labels);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('labels');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('plain rearm still refuses the cap-blocked stand-down', () => {
    const gh = mock([]);
    expect(() => runStandDownAnswer(args.slice(0, -1), { gh })).toThrow('guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a second no-code-owed override before writing (retry: %s)', retry => {
    const firstOverride = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_override');
    const fourth = { ...stop, id: 'IC_fourth' };
    const ignored = trusted(buildOperatorAnswer({ ...record, standDownId: fourth.id,
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_ignored');
    const snapshot = { comments: [...comments, firstOverride, begin, fourth, ...(retry ? [ignored] : [])]
      .map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    expect(decideEmptyFixRound({ comments: snapshot.comments, liveHead: HEAD }).empty).toBe(true);
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow(retry ? 'no unresolved stand-down' : 'guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, 'rearm-review'])('refuses superseding another answer after the override is spent (%s)', disposition => {
    const fourth = { ...stop, id: 'IC_fourth' };
    const snapshot = { comments: [...comments,
      trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third', disposition: 'rearm-review', noCodeOwed: true }), 'IC_override'),
      begin, fourth, trusted(buildOperatorAnswer({ ...record, standDownId: fourth.id,
        ...(disposition ? { disposition } : {}) }), 'IC_prior')]
      .map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    const gh = vi.fn(() => JSON.stringify(snapshot));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('a new changes verdict permits another cap override through the CLI and reader', () => {
    const override = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_override');
    const snapshot = { comments: [...headedComments, override, trusted('🔁 review — changes requested', 'IC_new_verdict'), ...headedComments],
      labels: [], headRefOid: HEAD };
    const gh = vi.fn(a => {
      if (a[1] === 'view') return JSON.stringify(snapshot);
      snapshot.comments.push(trusted(a[a.indexOf('--body') + 1], 'IC_next_override'));
      return 'posted';
    });
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    expect(gh).toHaveBeenCalledTimes(2);
    expect(decideEmptyFixRound({ comments: snapshot.comments, liveHead: HEAD }).empty).toBe(false);
  });
  it.each([
    ['no claim', [stop]],
    ['a newer verdict', [...comments, trusted('🔁 review — changes requested', 'IC_verdict')]],
    ['an already honoured answer', [begin, stop, rearm(stop.id)]],
    ['a malformed claim', [{ ...begin, body: begin.body.replace(HEAD.slice(0, 9), 'unreadable') }, stop]],
    ['an untrusted stand-down', [begin, { ...stop, author: { login: 'outsider' }, viewerDidAuthor: true }]],
    ['the plain waiver cap', comments, false],
  ])('CLI and guard both refuse %s before a write', (_name, thread, noCodeOwed = true) => {
    const candidate = { standDownId: thread.at(-1).id, disposition: 'rearm-review', noCodeOwed };
    expect(rearmWindow(thread).wouldHonour(candidate)).toBe(false);
    const gh = vi.fn(() => JSON.stringify({ comments: thread, labels: [], headRefOid: HEAD }));
    expect(() => runStandDownAnswer(noCodeOwed ? args : args.slice(0, -1), { gh }))
      .toThrow(/guard would ignore|no unresolved stand-down/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('no-code-owed still refuses a stand-down outside the guard window', () => {
    const gh = vi.fn(() => JSON.stringify({ comments: [stop], labels: [] }));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('round-trips noCodeOwed exactly (%s) and authenticates the body', noCodeOwed => {
    const rec = { ...record, disposition: 'rearm-review', noCodeOwed };
    const body = buildOperatorAnswer(rec);
    expect(parseOperatorAnswer(trusted(body))).toEqual(rec);
    expect(body).toContain(`**No code owed:** \`${noCodeOwed}\``);
    expect(parseOperatorAnswer(trusted(body.replace('**No code owed:**', '**Changed:**')))).toBeNull();
  });
  it.each([undefined, 'rearm-review'])('supersedes a prior cap-ignored answer (%s) once', disposition => {
    const prior = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      ...(disposition ? { disposition } : {}) }), 'IC_prior');
    const snapshot = { comments: [...headedComments, prior].map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(posted)).toMatchObject({ noCodeOwed: true, supersedes: 'IC_prior' });
    snapshot.comments.push(posted, begin);
    expect(decideEmptyFixRound({ comments: snapshot.comments.slice(0, -1), liveHead: HEAD }).empty).toBe(false);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved');
  });
  it('posts the explicit ruling for the latest cap-blocked stand-down and the guard accepts it', () => {
    const gh = mock([], headedComments);
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(posted)).toMatchObject({ standDownId: 'IC_third', noCodeOwed: true });
    expect(decideEmptyFixRound({ comments: [...comments, posted], liveHead: HEAD }).empty).toBe(false);
  });
  const makeRearmCli = (over = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'no-code-rearm-'));
    const stateFile = join(dir, 'state.json');
    const logFile = join(dir, 'calls.jsonl');
    const snapshot = { ...pr(headedComments), headRefOid: HEAD, comments: [{ ...trusted('🔁 review — changes requested', 'IC_changes'), createdAt: '2026-11-25T11:45:50Z' }, ...headedComments], ...over };
    writeFileSync(stateFile, JSON.stringify(snapshot));
    writeFileSync(logFile, '');
    // Every subprocess stays local. Unknown GitHub calls fail; git cannot read or write a real checkout.
    writeFileSync(join(dir, 'git'), `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.REARM_STATE, 'utf8'));
fs.appendFileSync(process.env.REARM_CALLS, JSON.stringify(a) + '\\n');
if (a[0] === 'pr' && a[1] === 'view') {
  if (!a.includes('headRefOid')) {
    state.fullViews = (state.fullViews || 0) + 1;
    if (state.moveBeforeSwap && state.fullViews >= 2) {
      state.headRefOid = state.moveBeforeSwap;
      delete state.moveBeforeSwap;
    }
    fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
  }
  console.log(JSON.stringify(state));
}
else if (a[0] === 'api' && a[1] === 'repos/web-everything/web-everything/issues/3181/comments' && a.includes('--slurp')) {
  console.log(JSON.stringify([state.comments.map(({ author, id, ...c }, i) => ({ ...c, user: author, id: i + 1, node_id: id }))]));
} else if (a[0] === 'pr' && a[1] === 'edit') {
  const remove = a.filter((v, i) => a[i - 1] === '--remove-label');
  state.labels = state.labels.filter(l => !remove.includes(l.name));
  if (a.includes('--add-label')) state.labels.push({ name: a[a.indexOf('--add-label') + 1] });
  if (state.moveOnSwap) { state.headRefOid = state.moveOnSwap; delete state.moveOnSwap; }
  if (state.holdOnSwap) { state.labels.push({ name: state.holdOnSwap }); delete state.holdOnSwap; }
  fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
} else if (a[0] === 'pr' && a[1] === 'comment') {
  const f = a[a.indexOf('--body-file') + 1];
  state.comments.push({ id: 'IC_cli_' + state.comments.length, author: { login: 'web-everything' }, body: fs.readFileSync(f === '-' ? 0 : f, 'utf8') });
  fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
} else { console.error('unsupported fake gh call: ' + JSON.stringify(a)); process.exit(1); }
`, { mode: 0o755 });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WE_|GH_|GITHUB_|LANE_POOL_ROOT$)/.test(k)));
    const rearm = (extra = []) => spawnSync(process.execPath,
      [resolve(dirname(fileURLToPath(import.meta.url)), '../rearm-review.mjs'), '3181', '--repo=web-everything/web-everything', ...extra], {
        cwd: dir, encoding: 'utf8', timeout: 60000,
        env: { ...env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, TMPDIR: dir,
          WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'throttle'), WE_VERDICT_LEDGER_DIR: join(dir, 'ledger'),
          WE_VERDICT_LEDGER_STORE: 'home', REARM_STATE: stateFile, REARM_CALLS: logFile },
      });
    return { dir, stateFile, logFile, rearm,
      state: () => JSON.parse(readFileSync(stateFile, 'utf8')),
      calls: () => readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse),
    };
  };
  it('rearm-review succeeds after a cap-blocked no-code-owed answer', () => {
    const { dir, stateFile, logFile, rearm } = makeRearmCli();
    try {
      const before = rearm();
      expect(before.status, before.stderr).toBe(1);
      expect(before.stdout).toContain('no change made — fix still owed');
      expect(readFileSync(logFile, 'utf8')).not.toContain('"edit"');
      const gh = vi.fn(a => {
        const state = JSON.parse(readFileSync(stateFile, 'utf8'));
        if (a[1] === 'view') return JSON.stringify(state);
        state.comments.push(trusted(a[a.indexOf('--body') + 1], 'IC_no_code'));
        writeFileSync(stateFile, JSON.stringify(state));
        return 'posted';
      });
      expect(runStandDownAnswer(args, { gh })).toBe('posted');
      expect(gh).toHaveBeenCalledTimes(2);
      const resumed = JSON.parse(readFileSync(stateFile, 'utf8'));
      resumed.comments.push({ ...begin, id: 'IC_resumed' });
      writeFileSync(stateFile, JSON.stringify(resumed));
      const after = rearm();
      expect(after.status, after.stderr + after.stdout).toBe(0);
      expect(JSON.parse(after.stdout.trim().split('\n').at(-1))).toMatchObject({ ok: true, rearmed: true });
      const final = JSON.parse(readFileSync(stateFile, 'utf8'));
      expect(final.labels.map(l => l.name)).toEqual(['review:pending']);
      expect(final.comments.at(-1).body).toContain(REARM_COMMENT_MARKER);
      const calls = readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse);
      expect(calls.filter(a => a[0] === 'pr' && a[1] === 'edit')).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120000);
  const Y = 'c'.repeat(40);
  const headedSnapshot = () => ({ comments: [{ ...trusted('🔁 review — changes requested', 'IC_changes'), createdAt: '2026-11-25T11:45:50Z' }, begin, stop,
    trusted(buildOperatorAnswer({ ...record, standDownId: stop.id, disposition: 'rearm-review', noCodeOwed: true, head: HEAD }), 'IC_headed'),
    { ...begin, id: 'IC_resumed' }] });
  it('headed answer → resumed claim → pinned review:pending swap and durable 🔧 marker', () => {
    const h = makeRearmCli(headedSnapshot());
    try {
      const r = h.rearm();
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(h.state().labels).toEqual([{ name: 'review:pending' }]);
      expect(h.state().comments.filter(c => c.body.startsWith(REARM_COMMENT_MARKER))).toHaveLength(1);
      expect(h.state().comments.filter(c => c.body.includes('no change made'))).toHaveLength(0);
      // The plain pinned path swaps BEFORE the marker; unpinned rearm posts first.
      const writes = h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]));
      expect(writes.map(a => a[1])).toEqual(['edit', 'comment']);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it('conflicting caller --expect-head refuses with no write', () => {
    const h = makeRearmCli(headedSnapshot());
    try {
      const r = h.rearm([`--expect-head=${Y}`]);
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/expect-head/);
      expect(h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]))).toEqual([]);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it('head moves before the swap: no label or comment write (α)', () => {
    const h = makeRearmCli({ ...headedSnapshot(), moveBeforeSwap: Y });
    try {
      const r = h.rearm();
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/live head differs from --expect-head/);
      expect(h.state().headRefOid).toBe(Y);
      expect(h.state().labels).toEqual([{ name: 'review:changes' }]);
      expect(h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]))).toEqual([]);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it.each([null, 'review:human', 'review:held-mechanical'])('head moves between swap and marker (β): pinned recovery with hold %s', holdOnSwap => {
    const h = makeRearmCli({ ...headedSnapshot(), moveOnSwap: Y, holdOnSwap });
    try {
      const first = h.rearm();
      expect(first.status, first.stdout + first.stderr).toBe(1);
      expect(first.stdout + first.stderr).toMatch(/live head differs from --expect-head/);
      expect(h.state().labels.map(l => l.name)).toEqual(['review:pending', ...(holdOnSwap ? [holdOnSwap] : [])]);
      expect(h.calls().filter(a => a[0] === 'pr' && a[1] === 'comment')).toEqual([]);
      const callCount = h.calls().length;
      const second = h.rearm([`--expect-head=${Y}`]);
      expect(second.status, second.stdout + second.stderr).toBe(holdOnSwap ? 1 : 0);
      const writes = h.calls().slice(callCount).filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]));
      expect(writes.map(a => a[1])).toEqual(holdOnSwap ? [] : ['comment']);
      const markers = h.state().comments.filter(c => c.body.startsWith(REARM_COMMENT_MARKER));
      expect(markers).toHaveLength(holdOnSwap ? 0 : 1);
      if (!holdOnSwap) expect(rearmCoversVerdict(markers[0].body, h.state().comments[0])).toBe(true);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);

});


describe('headed answer record and preview ceremony', () => {
  const HEAD = '8539625bf05ab56a92dfcfe11c8c04e92d753dac';
  const headed = { ...record, disposition: 'rearm-review', noCodeOwed: true, head: HEAD };
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\``, 'IC_begin');
  const snapshot = () => ({ comments: [begin, { ...stop, body: stop.body.replace(/ -->$/, ` head=${HEAD} -->`) }], labels: [], headRefOid: HEAD });
  const args = [...argv, '--disposition=rearm-review', '--no-code-owed'];
  const fake = view => vi.fn(a => {
    if (a[1] !== 'view') return 'posted';
    if (view instanceof Error) throw view;
    return JSON.stringify(view);
  });
  it('--no-code-owed records the live head and parse round-trips it', () => {
    const gh = fake(snapshot());
    runStandDownAnswer(args, { gh });
    expect(parseOperatorAnswer(trusted(gh.mock.calls[1][0].at(-1)))).toEqual(headed);
    expect(parseOperatorAnswer(trusted(buildOperatorAnswer(headed)))).toEqual(headed);
    const legacy = { ...record, disposition: 'rearm-review', noCodeOwed: true };
    expect(parseOperatorAnswer(trusted(buildOperatorAnswer(legacy)))).toEqual(legacy);
  });
  it.each([
    { ...record, head: HEAD }, { ...headed, noCodeOwed: false }, { ...headed, head: null },
    ...['', 'abc1234', 'b'.repeat(39), 'g'.repeat(40), 'a'.repeat(41)].map(head => ({ ...headed, head })),
  ])('buildOperatorAnswer refuses head without noCodeOwed or non-40-hex head: %j', rec => {
    expect(() => buildOperatorAnswer(rec)).toThrow(/head/);
  });
  it.each([null, 'bad', 'a'.repeat(39), 'z'.repeat(40), 'b'.repeat(41)])('malformed head record parses as null: %j', head => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, head })).toString('base64'));
    expect(parseOperatorAnswer(trusted(body))).toBeNull();
  });
  it.each([undefined, false])('a record with head but noCodeOwed=%s parses as null', noCodeOwed => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, noCodeOwed })).toString('base64'));
    expect(parseOperatorAnswer(trusted(body))).toBeNull();
  });
  it('parse checks build-equality for the head field', () => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, head: 'b'.repeat(40) })).toString('base64'));
    // The changed head itself is valid; the canonical body's record must exactly reflect it.
    expect(parseOperatorAnswer(trusted(body))).toEqual({ ...headed, head: 'b'.repeat(40) });
    expect(parseOperatorAnswer(trusted(body.replace('ruling to implement', 'tampered')))).toBeNull();
  });
  it.each([false, true])('--preview prints typed JSON, posts no comment, body equals posting on identical snapshot (supersedes=%s)', superseding => {
    const view = snapshot();
    if (superseding) {
      view.comments = view.comments.map(c => ({ ...c, createdAt: '2026-11-25T14:00:00Z' }));
      view.comments.push(answer);
      view.labels.push({ name: 'status:answered-waiting-fixer' });
      view.commits = [{ oid: HEAD, committedDate: '2026-11-25T13:00:00Z' }];
    }
    const ghPreview = fake(view), ghPost = fake(view);
    const result = JSON.parse(runStandDownAnswer([...args, '--preview'], { gh: ghPreview }));
    expect(ghPreview).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, preview: true, pr: 3181, target: stop.id,
      supersedes: superseding ? answer.id : null, head: HEAD, body: expect.any(String) });
    expect(runStandDownAnswer(args, { gh: ghPost })).toBe('posted');
    expect(result.body).toBe(ghPost.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(trusted(result.body)).head).toBe(HEAD);
  });
  it('plain answer preview reports null head', () => {
    const gh = fake(snapshot());
    const out = JSON.parse(runStandDownAnswer([...argv, '--preview'], { gh }));
    expect(out).toMatchObject({ ok: true, preview: true, head: null, supersedes: null });
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('--preview subprocess exits 0 with typed JSON and no comment write', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standdown-preview-'));
    try {
      writeFileSync(join(dir, 'snapshot.json'), JSON.stringify(snapshot()));
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[3] !== 'view') { fs.writeFileSync(__dirname + '/unexpected-write', 'write'); process.exit(1); }
process.stdout.write(fs.readFileSync(__dirname + '/snapshot.json', 'utf8'));
`, { mode: 0o755 });
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WE_|GH_|GITHUB_|LANE_POOL_ROOT$)/.test(k)));
      const result = spawnSync(process.execPath, [resolve(dirname(fileURLToPath(import.meta.url)), '../stand-down-answer.mjs'),
        ...args, '--preview'], { cwd: dir, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024,
        env: { ...env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir, HOME: dir } });
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, preview: true, pr: 3181, head: HEAD, target: stop.id });
      expect(() => readFileSync(join(dir, 'unexpected-write'))).toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);
  const refusals = [
    ['bad PR', a => ['0', ...a.slice(1)], snapshot, /PR/],
    ...['repo', 'reason', 'actor', 'channel'].map(key => [`missing ${key}`, a => a.filter(x => !x.startsWith(`--${key}=`)), snapshot, new RegExp(key)]),
    ['bad repo', a => a.map(x => x.startsWith('--repo=') ? '--repo=bad' : x), snapshot, /repo/],
    ['unknown flag', a => [...a, '--unknown'], snapshot, /unknown/],
    ['duplicate flag', a => [...a, '--actor=chalbert'], snapshot, /duplicate/],
    ['duplicate --preview', a => [...a, '--preview', '--preview'], snapshot, /duplicate/],
    ['unreadable snapshot', a => a, () => new Error('unreadable snapshot'), /Could not read/],
    ['incomplete labels', a => a, () => ({ ...snapshot(), labels: [{}] }), /labels/],
    ...['blocked', 'pending'].map(status => [`red-team:${status}`, a => a, () => ({ ...snapshot(), labels: [{ name: `red-team:${status}` }] }), new RegExp(`red-team:${status}`)]),
    ['no unresolved stand-down', a => a, () => ({ ...snapshot(), comments: [] }), /no unresolved/],
    ['guard-would-ignore', a => a, () => ({ ...snapshot(), comments: [stop] }), /guard would ignore/],
    ['no durable id', a => a.filter(x => !['--no-code-owed', '--disposition=rearm-review'].includes(x)), () => ({ ...snapshot(), comments: [{ ...stop, id: undefined }] }), /durable comment id/],
    ['non-40-hex head', a => a, () => ({ ...snapshot(), headRefOid: 'abc1234' }), /40-hex/],
    ['oversize body', a => a.map(x => x.startsWith('--reason=') ? '--reason=' + 'x'.repeat(65536) : x), snapshot, /comment limit/],
  ];
  it.each(refusals)('--preview refuses exactly as posting does: %s', (_name, changeArgs, view, message) => {
    const errors = [];
    for (const preview of [false, true]) {
      const gh = fake(view());
      try { runStandDownAnswer([...changeArgs(args), ...(preview ? ['--preview'] : [])], { gh }); }
      catch (error) { errors.push(error.message); }
      expect(gh.mock.calls.every(([a]) => a[1] === 'view')).toBe(true);
    }
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(message);
    expect(errors[1]).toBe(errors[0]);
  });
});
