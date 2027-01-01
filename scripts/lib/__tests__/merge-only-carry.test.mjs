// @vitest-environment node
import { gqlAccount } from './helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as carry from '../rebase-verdict-carry.mjs';
import { planRedTeamOnSkip, runRedTeamOnSkip } from '../review-red-team-on-skip.mjs';
import { createReviewJobIo } from '../../operations/review-job.mjs';
import { buildExitRulingMark } from '../../conveyor/exit-ruling-mark.mjs';
import { buildMqFailureRoute } from '../mq-failure-route.mjs';
import { isKnownMachineBody } from '../accept-carry-forward.mjs';
vi.hoisted(() => {
  process.env.WE_OPERATOR_LOGINS = 'chalbert';
  process.env.WE_AUTOMATION_LOGINS = 'plateau-merger,fixture-bot,web-everything';
});
vi.mock('../github-app-identity.mjs', async original => ({ ...await original(), readBotLogins: () => ['plateau-merger', 'fixture-bot', 'web-everything'] }));
const { execFileSync } = await vi.importActual('node:child_process');
const oldHead = 'a'.repeat(40), head = 'b'.repeat(40), repo = 'web-everything/web-everything', pr = 7827;
// No comment here was edited; a result comment is written by the red team app unless a case says otherwise.
const unedited = [];
const c = (body, login = body.startsWith('<!-- we:red-team-advisory') ? 'web-everything' : 'plateau-merger') => {
  unedited.push(`IC_${unedited.length}`);
  return { id: unedited.at(-1), lastEditedAt: null, body, author: { login, ...gqlAccount(login) }, createdAt: '2026-12-13T12:00:00Z' };
};
const exit = (over = {}) => buildExitRulingMark({ repo, pr, head: oldHead, fixRounds: 0, reviewRounds: 1,
  key: 'review.loop.exit.PR7827', setAt: '2026-12-13 12:00 ET', ...over });
const route = () => buildMqFailureRoute({ repo, pr, head: oldHead, complete: true, failureProven: true,
  failedJobs: ['test'], testFiles: [], assertions: [] });
const fix = `**fix-run: codex repair unproductive on ${oldHead.slice(0, 9)}**\n\n\`\`\`text\n- unproductive: unchanged\n\`\`\`\n\nThe next repair falls back to Claude.`;
const result = `<!-- we:red-team-advisory pr=${pr} rev=${oldHead} -->\n\nRed team not required on this head: not owed (stored review)`;
const thread = () => [c(`<!-- reviewed-sha: ${oldHead} -->`, 'chalbert'), c(result),
  c('<!-- we:red-team-gate pr=7827 rev=' + oldHead + ' outcome=card-queued -->'),
  c(exit(), 'chalbert'), c(route()),
  c('<!-- fix-begin: fixture -->'), c('<!-- drain-skip: fixture -->')];
const move = (toSha = head) => ({ ok: true, fromSha: oldHead, toSha, mainParent: 'c'.repeat(40), patchId: 'd'.repeat(40) });
const idleWitness = () => ({ rawWriter: { parsed: null }, seats: [], markers: { retry: false, redispatch: null } });
const fixture = () => ({ repo, env: {}, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
  rawPrs: [{ number: pr, headRefOid: head, comments: thread().slice(0, 5), reviews: [], labels: ['review:accepted'] }],
  // The merge head has no completed review: refusing the carry must retain the unfinished-review escalation.
  readSeal: () => null, readBreakRecords: () => [], readEvidence: () => ({ inFlight: false, queued: false, recorded: false, seatRecorded: false }),
  readStatus: () => null, readCarry: () => null, readWitness: idleWitness, readReviewRuns: () => [], headNeverReviewed: () => false,
  proveMergeOnlyMove: ({ toSha }) => move(toSha), mergeOnlyCarry: { value: 'on', source: 'fixture' },
  carryAcrossRebase: { value: 'on', source: 'fixture' }, now: 2_000_000, readUnedited: () => unedited,
  setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map() });

describe('merge-only formal review admission', () => {
  const rv = (state, time = '13:00') => ({ state, submitted_at: `2026-12-13T${time}:00Z`, user: { login: 'fixture-human' } });
  it.each([
    ['FR1 formal CHANGES_REQUESTED refuses merge-only admission', [rv('CHANGES_REQUESTED')]],
    ['FR1 lower-case changes_requested refuses merge-only admission', [rv('changes_requested')]],
    ['FR1 COMMENTED after the accept refuses merge-only admission', [rv('COMMENTED')]],
    ['FR1 COMMENTED before the accept refuses merge-only admission', [rv('COMMENTED', '11:00')]],
    ['FR1 unknown review state refuses merge-only admission', [rv('FUTURE_STATE')]],
    ['FR1 review without a state refuses merge-only admission', [{ submitted_at: '2026-12-13T13:00:00Z', user: { login: 'fixture-human' } }]],
    ['FR1 null review entry refuses merge-only admission', [null]],
    ['FR1 superseded CHANGES_REQUESTED refuses merge-only admission', [rv('CHANGES_REQUESTED', '11:00'), rv('APPROVED', '11:30')]],
  ])('%s', (_name, reviews) => {
    expect(carry.mergeOnlyCarryAllowed({ labels: ['review:accepted'], reviews })).toBe(false);
  });
  it.each([
    ['FR2 empty review list stays admitted', []],
    ['FR2 APPROVED review stays admitted', [rv('APPROVED')]],
    ['FR2 DISMISSED review stays admitted', [rv('DISMISSED')]],
    ['FR2 PENDING review stays admitted', [rv('PENDING')]],
  ])('%s', (_name, reviews) => {
    expect(carry.mergeOnlyCarryAllowed({ labels: ['review:accepted'], reviews })).toBe(true);
  });
  it.each([
    ['FR3 null reviews refuse merge-only admission', null],
    ['FR3 undefined reviews refuse merge-only admission', undefined],
    ['FR3 plain-object reviews refuse merge-only admission', {}],
  ])('%s', (_name, reviews) => {
    expect(carry.mergeOnlyCarryAllowed({ labels: ['review:accepted'], reviews })).toBe(false);
  });
});

describe('merge-only topology and contribution proof', () => {
  const state = usePolicyFixture(2_000_000);
  function gitFixture(kind = 'clean', directory = 'repo') {
    const cwd = join(state.root, directory); mkdirSync(cwd, { recursive: true });
    const env = { PATH: process.env.PATH, HOME: state.root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture',
      GIT_AUTHOR_DATE: '2026-12-13T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-13T12:00:00Z' };
    const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    const write = (file, body) => writeFileSync(join(cwd, file), body);
    const commit = name => { git('add', '.'); git('commit', '-qm', name); return git('rev-parse', 'HEAD'); };
    git('init', '-q', '-b', 'main'); write('x', 'context\nold\nend\n'); write('.lane-manifest.json', '{}\n');
    const base = commit('base'); git('checkout', '-qb', 'pr'); write('x', 'context\naccepted\nend\n');
    const fromSha = commit('accepted'); git('checkout', 'main');
    write(kind === 'conflict' ? 'x' : 'main', kind === 'conflict' ? 'context\nmain\nend\n' : 'main\n');
    const p2 = commit('main'); git('update-ref', 'refs/remotes/origin/main', p2); git('checkout', 'pr');
    try { git('merge', '--no-ff', '--no-commit', 'main'); } catch (error) { if (kind !== 'conflict' || error.status !== 1) throw error; }
    if (kind === 'conflict') write('x', 'context\nthird\nend\n');
    const toSha = commit('merge');
    const exec = (file, args, options) => {
      expect(file).toBe('git');
      if (args[0] === 'fetch') { expect(args).toEqual(['fetch', 'origin', 'main']); return ''; }
      return execFileSync(file, args, { ...options, cwd, env, timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe'] });
    };
    return { cwd, env, git, write, commit, exec, fromSha, toSha, base, p2 };
  }
  function siblingFixture() {
    const target = gitFixture('clean', 'workspace/frontierui');
    const caller = join(state.root, 'we'); mkdirSync(caller);
    execFileSync('git', ['init', '-q', '-b', 'main', caller], { env: target.env });
    expect(() => execFileSync('git', ['cat-file', '-e', target.toSha],
      { cwd: caller, env: target.env, stdio: 'pipe' })).toThrow();
    const f = fixture();
    f.repo = 'frontier-ui/frontierui'; f.env = target.env;
    f.refusals[0].headSha = target.toSha;
    f.rawPrs[0].headRefOid = target.toSha;
    f.rawPrs[0].comments = thread().slice(0, 4).map(comment => ({ ...comment,
      body: comment.body.replaceAll(oldHead, target.fromSha).replaceAll(repo, f.repo) }));
    delete f.proveMergeOnlyMove;
    const exec = vi.fn((file, args, options) => {
      // Only transport is stubbed: all object/topology reads honor the adapter's cwd.
      if (file === 'git' && args[0] === 'fetch') return '';
      return execFileSync(file, args, { ...options, stdio: 'pipe' });
    });
    return { target, caller, f, exec };
  }
  function siblingPlan(adapter, { f, caller, exec }) {
    if (adapter === 'review job') {
      const io = createReviewJobIo({ root: caller, env: f.env, exec });
      return planRedTeamOnSkip({ ...f, proveMergeOnlyMove: move => io.mergeOnlyMove({ ...move, repo: f.repo }) })[0];
    }
    return runRedTeamOnSkip({ ...f, cwd: caller, exec, now: () => f.now,
      plan: { refusals: f.refusals }, capacity: { lanes: 1, live: 0, max: 8, remainingStarts: 1 },
      dispatch: () => ({ jobPid: 42 }), provider: { readPrState: () => f.rawPrs[0] },
      readComments: () => f.rawPrs[0].comments, readReviews: () => [], readCompleteReviews: () => [],
      readHeadFiles: () => ({ ok: false }), readCarriedCheck: () => false,
      publishCarriedCheck: null, publishCheck: null, settle: vi.fn(), syncLabels: vi.fn(), escalate: vi.fn(), log: vi.fn(),
    }).rows[0];
  }
  it.each(['recovery planner', 'review job'])('MO18 %s proves a sibling PR using objects only in its target checkout', adapter => {
    const f = siblingFixture();
    expect(siblingPlan(adapter, f)).toMatchObject({ action: 'review', carryOnly: true });
    expect(f.exec).toHaveBeenCalled();
    expect(f.exec.mock.calls.every(([file, , options]) => file === 'git' && options.cwd === f.target.cwd)).toBe(true);
    expect(f.exec.mock.calls.filter(([, args]) => args[0] === 'fetch')).toHaveLength(1);
  });
  it.each(['recovery planner', 'review job'])('MO19 %s refuses an unavailable target checkout without caller Git', adapter => {
    const f = siblingFixture();
    f.f.env = { ...f.f.env, HOME: join(state.root, 'missing-home') };
    expect(siblingPlan(adapter, f).carryOnly).not.toBe(true);
    expect(f.exec).not.toHaveBeenCalled();
  });
  it.each(['recovery planner', 'review job'])('MO20 %s refuses an unknown repository without caller Git', adapter => {
    const f = siblingFixture(); f.f.repo = 'unknown/project';
    expect(siblingPlan(adapter, f).carryOnly).not.toBe(true);
    expect(f.exec).not.toHaveBeenCalled();
  });
  it('MO1 a server-style clean merge carries the identical contribution', () => {
    const f = gitFixture();
    expect(carry.mergeOnlyMove(f)).toMatchObject({ ok: true, fromSha: f.fromSha, toSha: f.toSha, mainParent: f.p2,
      patchId: carry.contributionPatchId({ exec: f.exec, sha: f.fromSha }) });
  });
  it('MO14 merge proof bounds every Git invocation and fetches once', () => {
    const f = gitFixture(), exec = vi.fn(f.exec);
    expect(carry.mergeOnlyMove({ ...f, exec }).ok).toBe(true);
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'fetch')).toHaveLength(1);
    expect(new Set(exec.mock.calls.map(([, args]) => args[0]))).toEqual(new Set([
      'fetch', 'rev-list', 'merge-base', 'merge-tree', 'rev-parse', 'cat-file', 'diff', 'patch-id',
    ]));
    // Inspect outside the executor: the proof catches executor exceptions and could swallow assertions.
    for (const [file, , options] of exec.mock.calls) {
      expect(file).toBe('git');
      expect(options.timeout).toBe(60_000);
      expect(options.maxBuffer).toBe(64 * 1024 * 1024);
    }
  });
  it('MO15 gitReader bounds output and refuses overflow', () => {
    const f = gitFixture();
    let overflow;
    const exec = vi.fn((file, args, options) => {
      if (args[0] !== 'diff' || !args.includes('--raw')) return f.exec(file, args, options);
      // Use the reader's real options with a local child, never a network fetch. Emit one byte over the cap.
      try {
        return execFileSync(process.execPath, ['-e',
          'process.stdout.write(Buffer.alloc(64 * 1024 * 1024 + 1, 120))'],
        { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (error) { overflow = error; throw error; }
    });
    expect(carry.mergeOnlyMove({ ...f, exec })).toMatchObject({ ok: false });
    expect(overflow?.code).toBe('ENOBUFS');
    expect(Buffer.byteLength(overflow?.stdout ?? '')).toBeGreaterThan(64 * 1024 * 1024);
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'diff' && args.includes('--raw'))).toHaveLength(1);
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'fetch')).toHaveLength(1);
  });
  it('MO16 unreadable contribution objects refuse without fetching a second time', () => {
    const f = gitFixture();
    const exec = vi.fn((file, args, options) => {
      if (args[0] === 'cat-file') throw Error('unreadable contribution object');
      return f.exec(file, args, options);
    });
    expect(carry.mergeOnlyMove({ ...f, exec }).ok).toBe(false);
    expect(exec.mock.calls.some(([, args]) => args[0] === 'cat-file')).toBe(true);
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'fetch')).toHaveLength(1);
  });
  it('MO17 standalone contribution retry bounds the fetch and readability recheck', () => {
    const f = gitFixture();
    let missing = true;
    const exec = vi.fn((file, args, options) => {
      if (args[0] === 'cat-file' && missing) throw Error('object not yet fetched');
      if (args[0] === 'fetch') { missing = false; return ''; }
      return f.exec(file, args, options);
    });
    expect(carry.contributionPatchId({ exec, sha: f.fromSha })).toMatch(/^[0-9a-f]{40}$/);
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'fetch').map(([, args]) => args))
      .toEqual([['fetch', '--no-tags', '-q', 'origin', f.fromSha]]);
    for (const [, , options] of exec.mock.calls) {
      expect(options.timeout).toBe(60_000);
      expect(options.maxBuffer).toBe(64 * 1024 * 1024);
    }
  });
  it('MO13 the server-style clean merge has exactly the merge-tree tree', () => {
    const f = gitFixture();
    expect(f.git('merge-tree', '--write-tree', f.fromSha, f.p2)).toBe(f.git('rev-parse', `${f.toSha}^{tree}`));
  });
  it('MO2 a merge with a conflict-resolution edit refuses the carry', () => {
    const f = gitFixture('conflict'); expect(carry.mergeOnlyMove(f)).toMatchObject({ ok: false, reason: 'merge has conflicts' });
  });
  it('MO2b whitespace changes refuse the contribution sub-check', () => {
    const f = gitFixture(); f.write('x', 'context\naccepted \nend\n'); f.git('add', '.'); f.git('commit', '--amend', '--no-edit', '-q');
    expect(carry.sameContribution({ ...f, toSha: f.git('rev-parse', 'HEAD') })).toMatchObject({ ok: false, reason: 'patch-id changed' });
  });
  it('MO3 an extra hunk in the merge refuses the carry', () => {
    const f = gitFixture(); f.write('extra', 'unaudited\n'); const toSha = f.commit('edit');
    const tree = f.git('rev-parse', `${toSha}^{tree}`);
    const folded = f.git('commit-tree', tree, '-p', f.fromSha, '-p', f.p2, '-m', 'folded edit');
    expect(carry.mergeOnlyMove({ ...f, toSha: folded })).toMatchObject({ ok: false, reason: 'merge tree differs from clean merge' });
  });
  it('MO4 parent two off main refuses', () => {
    const f = gitFixture(); f.git('update-ref', 'refs/remotes/origin/main', f.base);
    expect(carry.mergeOnlyMove(f)).toMatchObject({ ok: false, reason: 'main parent is not on origin/main' });
  });
  it('MO5 two merge hops refuse the parent-one binding', () => {
    const f = gitFixture(); expect(carry.mergeOnlyMove({ ...f, fromSha: f.base })).toMatchObject({ ok: false, reason: 'first parent differs from accepted head' });
  });
  it('MO6 a single-parent rebase refuses topology while ordinary carry remains allowed', () => {
    const f = gitFixture(); f.git('checkout', '--detach', f.p2); f.git('cherry-pick', f.fromSha);
    expect(carry.mergeOnlyMove({ ...f, toSha: f.git('rev-parse', 'HEAD') }).ok).toBe(false);
    expect(carry.decideRebaseVerdictCarry({ setting: 'on', prior: {}, priorPatchId: oldHead, headPatchId: oldHead }).carry).toBe(true);
    expect(carry.findCarriableVerdict({ comments: thread().slice(0, 3), pr, headSha: head, unedited })).not.toBeNull();
  });
  it('MO7 a three-parent octopus refuses', () => {
    const f = gitFixture(); const toSha = f.git('commit-tree', f.git('rev-parse', `${f.toSha}^{tree}`), '-p', f.fromSha, '-p', f.p2, '-p', f.base, '-m', 'octopus');
    expect(carry.mergeOnlyMove({ ...f, toSha })).toMatchObject({ ok: false, reason: 'head is not a two-parent merge' });
  });
  it.each(['fetch', 'rev-list', 'merge-base', 'merge-tree', 'rev-parse'])('MO8 unreadable %s refuses without throwing', command => {
    const f = gitFixture(); const exec = (file, args, options) => { if (args[0] === command) throw Error('unreadable fixture'); return f.exec(file, args, options); };
    expect(carry.mergeOnlyMove({ ...f, exec }).ok).toBe(false);
  });
  it('MO8 an empty or missing contribution refuses the sub-check', () => {
    const f = gitFixture(); expect(carry.sameContribution({ ...f, fromSha: f.base }).ok).toBe(false);
    expect(carry.mergeOnlyMove({ ...f, toSha: 'e'.repeat(40) }).ok).toBe(false);
  });
  it('MO9 an ambiguous criss-cross merge-base refuses', () => {
    const f = gitFixture(); const exec = (file, args, options) => args[0] === 'merge-base' && args[1] !== '--is-ancestor' ? f.base + '\n' : f.exec(file, args, options);
    expect(carry.mergeOnlyMove({ ...f, exec })).toMatchObject({ ok: false, reason: 'merge-base differs from main parent' });
  });
  it('MO10 a mode-only contribution change refuses the raw-list sub-check', () => {
    const f = gitFixture();
    const exec = (file, args, options) => args[0] === 'diff' && args.includes('--raw') && args.includes(f.toSha) && args.at(-1) !== '.lane-manifest.json'
      ? String(f.exec(file, args, options)).replace(':100644 100644', ':100644 100755') : f.exec(file, args, options);
    expect(carry.sameContribution({ ...f, exec })).toMatchObject({ ok: false, reason: 'path/mode/status changed' });
  });
  it('MO11 a manifest conflict edit refuses the manifest sub-check', () => {
    const f = gitFixture(); f.write('.lane-manifest.json', '{"changed":true}\n'); f.git('add', '.'); f.git('commit', '--amend', '--no-edit', '-q');
    expect(carry.sameContribution({ ...f, toSha: f.git('rev-parse', 'HEAD') })).toMatchObject({ ok: false, reason: 'lane manifest changed' });
  });
  it('MO12 moving an identical-context hunk refuses despite its identical patch-id', () => {
    const f = gitFixture();
    // Two distant identical contexts preserve patch-id when the accepted hunk is relocated.
    f.git('checkout', '--orphan', 'relocation'); f.git('rm', '-rf', '.');
    const block = 'a\nb\nc\nold\nd\ne\nf\n', gap = 'spacer\n'.repeat(12);
    f.write('x', block + gap + block); const base = f.commit('repeated contexts');
    f.write('x', block.replace('old', 'accepted') + gap + block); const fromSha = f.commit('first context');
    f.git('checkout', '--detach', base); f.write('main', 'main'); const p2 = f.commit('new main'); f.git('update-ref', 'refs/remotes/origin/main', p2);
    f.git('checkout', '--detach', fromSha); f.git('merge', '--no-ff', '--no-commit', p2);
    f.write('x', block + gap + block.replace('old', 'accepted')); const toSha = f.commit('relocated hunk');
    expect(carry.contributionPatchId({ exec: f.exec, sha: fromSha })).toBe(carry.contributionPatchId({ exec: f.exec, sha: toSha }));
    expect(carry.mergeOnlyMove({ ...f, fromSha, toSha })).toMatchObject({ ok: false, reason: 'merge tree differs from clean merge' });
  });
});

describe('head-bound notes and carry-only planning', () => {
  usePolicyFixture(2_000_000);
  const note = comment => carry.isHeadBoundNote(comment, { oldHead, pr, repo });
  const verdict = (comments, proof = move()) => carry.findCarriableVerdict({ comments, headSha: head, pr, repo, move: proof, unedited });
  it.each(['state is review:changes', 'state is review:pending', 'state is review-status:blocked', 'CI FAILURE', 'unknown reason'])(
    'audit F1 unbound queue removal (%s) remains a possible hold', reason => {
      const removal = c(`Removed from the merge queue: ${reason}.`);
      expect(note(removal)).toBe(false);
      expect(verdict([...thread().slice(0, 4), removal])).toBeNull();
    });
  it.each(['review:pending', 'review:future-hold', 'review-status:blocked', 'review-status:future-hold', 'red-team:pending'])(
    'audit F2 conflicting namespace %s refuses merge-only carry', label => {
      expect(carry.mergeOnlyCarryAllowed({ labels: ['review:accepted', label], reviews: [] })).toBe(false);
      const f = fixture();
      f.rawPrs[0].comments = thread().slice(0, 4);
      f.rawPrs[0].labels.push(label);
      f.readWitness = idleWitness;
      f.readEvidence = () => ({ inFlight: false, queued: false, recorded: false, seatRecorded: false });
      expect(planRedTeamOnSkip(f)[0].carryOnly).not.toBe(true);
    });
  function readableCarryFixture() {
    const f = fixture();
    f.rawPrs[0].comments = thread().slice(0, 4);
    f.proveMergeOnlyMove = vi.fn(({ toSha }) => move(toSha));
    f.readWitness = vi.fn(idleWitness);
    f.readEvidence = vi.fn(() => ({ inFlight: false, queued: false, recorded: false, seatRecorded: false }));
    return f;
  }
  it('audit carry admission preserves skips for recorded results and finished unpublished failures', () => {
    for (const state of [
      { recorded: true }, { seatRecorded: true }, { completedRecorded: true }, { cleanRecorded: true },
      { status: { head, status: 'finished', result: { status: 'failed', comment: 'withheld' } } },
      { liveStatus: { head, status: 'finished', result: { status: 'failed', comment: 'error' } } },
      { recorded: true, seatRecorded: true, completedRecorded: true,
        status: { head, status: 'finished', result: { status: 'failed', comment: 'withheld' } } },
      { recorded: undefined }, { seatRecorded: undefined }, { completedRecorded: 'unknown' },
    ]) {
      const f = readableCarryFixture(), { liveStatus, ...evidence } = state;
      f.readEvidence.mockReturnValue({ inFlight: false, queued: false, recorded: false, seatRecorded: false, ...evidence });
      f.readStatus = () => liveStatus ?? null;
      const base = planRedTeamOnSkip({ ...f, mergeOnlyCarry: { value: 'off' } });
      expect(base[0].action, JSON.stringify(state)).toBe('skip');
      expect(planRedTeamOnSkip(f), JSON.stringify(state)).toEqual(base);
      expect(f.proveMergeOnlyMove).not.toHaveBeenCalled();
    }
  });
  it.each(['unreadable witness', 'throwing witness', 'missing witness', 'malformed witness', 'queued witness', 'running witness',
    'unreadable evidence', 'unfinished review', 'throwing evidence', 'missing evidence', 'carry conflict', 'queued evidence', 'in-flight evidence'])(
    'audit F3 %s is checked before any carry-only decision', kind => {
      const f = readableCarryFixture();
      if (kind === 'unreadable witness') f.readWitness.mockReturnValue({ ok: false, reason: 'fixture witness unreadable' });
      if (kind === 'throwing witness') f.readWitness.mockImplementation(() => { throw Error('fixture witness failed'); });
      if (kind === 'missing witness') f.readWitness.mockReturnValue(null);
      if (kind === 'malformed witness') f.readWitness.mockReturnValue({ rawWriter: {} });
      if (['queued witness', 'running witness'].includes(kind)) f.readWitness.mockReturnValue({ head,
        rawWriter: { parsed: { status: kind.split(' ')[0] } }, newest: null });
      if (kind === 'unreadable evidence') f.readEvidence.mockReturnValue({ ok: false, reason: 'fixture evidence unreadable' });
      if (kind === 'unfinished review') f.readEvidence.mockReturnValue({ ok: false, reason: 'review-unfinished' });
      if (kind === 'throwing evidence') f.readEvidence.mockImplementation(() => { throw Error('fixture evidence failed'); });
      if (kind === 'missing evidence') f.readEvidence.mockReturnValue(null);
      if (kind === 'carry conflict') f.readEvidence.mockReturnValue({ carryConflict: true, inFlight: false });
      if (kind === 'queued evidence') f.readEvidence.mockReturnValue({ inFlight: false, queued: true });
      if (kind === 'in-flight evidence') f.readEvidence.mockReturnValue({ inFlight: true, queued: false });
      const base = planRedTeamOnSkip({ ...f, mergeOnlyCarry: { value: 'off' } });
      expect(planRedTeamOnSkip(f)).toEqual(base);
      expect(base[0].action).toBe('skip');
      expect(f.proveMergeOnlyMove).not.toHaveBeenCalled();
    });
  it('audit F3 readable idle evidence still permits a proven carry-only decision', () => {
    const f = readableCarryFixture();
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'review', carryOnly: true });
    expect(f.readWitness).toHaveBeenCalledOnce(); expect(f.readEvidence).toHaveBeenCalledOnce();
    expect(f.readEvidence.mock.invocationCallOrder[0]).toBeLessThan(f.proveMergeOnlyMove.mock.invocationCallOrder[0]);
  });
  it('HB1 the #7827 replay crosses only the proven move', () => {
    expect(verdict(thread().slice(0, 5))?.sha).toBe(oldHead);
  });
  it('HB1 guard missing or mismatched move never crosses the notes', () => {
    const input = { comments: thread().slice(0, 5), headSha: head, pr, repo, unedited };
    expect(carry.findCarriableVerdict({ ...input, move: move() })?.sha).toBe(oldHead);
    for (const proof of [undefined, { ok: false }, { ...move(), ok: 'true' },
      { ...move(), fromSha: head }, { ...move(), toSha: oldHead }])
      expect(carry.findCarriableVerdict({ ...input, move: proof })).toBeNull();
  });
  it('HB2 the #7841 producer shapes cross the proven move', () => {
    expect(verdict([...thread().slice(0, 3), c(route()), c(fix)])?.sha).toBe(oldHead);
    expect(note(c(exit().replaceAll('\n', '\r\n'), 'chalbert'))).toBe(true);
  });
  it('HB3 modified, wrong-head, wrong-scope or non-operator exit rulings refuse', () => {
    for (const comment of [c(exit() + '\nprose', 'chalbert'), c(exit({ head }), 'chalbert'), c(exit({ pr: pr + 1 }), 'chalbert'), c(exit())]) expect(note(comment)).toBe(false);
  });
  it('HB4 MQ removal requires head-bound route evidence; bounded prose alone never qualifies', () => {
    for (const comment of [c('Removed from the merge queue: CI FAILURE.', 'chalbert'), c('Removed from the merge queue: CI\nFAILURE.'),
      c('Removed from the merge queue: <!-- verdict -->.'), c('Removed from the merge queue: ' + 'x'.repeat(301) + '.')]) expect(note(comment)).toBe(false);
    expect(verdict([...thread().slice(0, 3), c(route())])).not.toBeNull();
    expect(verdict([...thread().slice(0, 3), c('Removed from the merge queue: review — changes requested.')])).toBeNull();
  });
  it('HB5 real changes, rearm, stand-down and unknown comments still block', () => {
    for (const body of ['🔁 review — changes requested', '🔧 conveyor fix — re-armed for re-review', '🛑 conveyor fix — stood down', 'unknown hold'])
      expect(verdict([...thread().slice(0, 5), c(body)])).toBeNull();
  });
  it('HB6 other consumers keep all four base classifications', () => {
    for (const comment of [c(exit(), 'chalbert'), c(route()), c(fix), c('Removed from the merge queue: CI FAILURE.')])
      expect(isKnownMachineBody(comment.body, comment)).toBe(false);
  });
  it('HB2 malformed routes and modified fix-run renderings refuse', () => {
    for (const comment of [c(route().replace(oldHead, head)), c(route() + '\nextra'), c(fix.replace(oldHead.slice(0, 9), head.slice(0, 9))), c(fix + '\nextra'), c(fix, 'chalbert')]) expect(note(comment)).toBe(false);
  });
  it('HB2 fix-run rows are judged per row, without backtracking across rows', () => {
    const rows = text => c(fix.replace('- unproductive: unchanged\n', text));
    expect(note(rows('- a: b: c\n- d: e\n'))).toBe(true);
    expect(note(rows('- a: b\n\n'))).toBe(false);
    const started = Date.now();
    expect(note(rows(`${'- _: : : : \n'.repeat(60)}not a row\n`))).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
  it('PL1 #7827 replay dispatches a carry-only job', () => {
    expect(planRedTeamOnSkip(fixture())[0]).toMatchObject({ action: 'review', carryOnly: true });
  });
  it.each(['break', 'unreadable'])('durable source history refuses merge-only carry after its comment disappeared: %s', kind => {
    const f = fixture();
    f.readBreakRecords = () => { if (kind === 'unreadable') throw Error('history unavailable'); return [{ id: 'IC_deleted_break' }]; };
    expect(planRedTeamOnSkip(f)[0].carryOnly).not.toBe(true);
  });
  it.each(['proof', 'setting', 'rebase'])('PL2/PL3 %s refusal preserves base escalation', kind => {
    const f = fixture(), base = planRedTeamOnSkip({ ...f, mergeOnlyCarry: { value: 'off' } });
    if (kind === 'proof') f.proveMergeOnlyMove = () => ({ ok: false, reason: 'not a merge' });
    if (kind === 'setting') f.mergeOnlyCarry = { value: 'off' };
    if (kind === 'rebase') f.carryAcrossRebase = { value: 'off' };
    expect(planRedTeamOnSkip(f)).toEqual(base); expect(base[0]).toMatchObject({ action: 'skip', escalate: true });
  });
  it('PL4 a result already on H retains the existing result-on-head path', () => {
    const f = fixture(); f.rawPrs[0].comments.push(c(result.replace(oldHead, head)));
    expect(planRedTeamOnSkip(f)[0]).toMatchObject({ action: 'skip', why: 'red-team result already on head' });
  });
  it.each(['review:human', 'review:changes', 'review:held-mechanical', 'red-team:blocked', 'hold:fix', 'unpublishable', 'reviews-unreadable', 'formal-hold'])('PL5 %s never carries', kind => {
    const f = fixture();
    if (kind === 'unpublishable') f.rawPrs[0].comments[1] = c(result.replace('not owed (stored review)', 'not\towed'));
    else if (kind === 'reviews-unreadable') f.rawPrs[0].reviews = null;
    else if (kind === 'formal-hold') f.rawPrs[0].reviews = [{ state: 'CHANGES_REQUESTED', submitted_at: '2026-12-13T13:00:00Z', user: { login: 'human' } }];
    else f.rawPrs[0].labels.push(kind);
    expect(planRedTeamOnSkip(f)[0].carryOnly).not.toBe(true);
  });
  it('PL6 records one carry-only start per head per process, then restores base escalation', () => {
    const f = fixture(), dispatch = vi.fn(() => ({ jobPid: 42 }));
    const run = () => runRedTeamOnSkip({ ...f, now: () => f.now, cwd: '/fixture',
      plan: { refusals: f.refusals }, capacity: { lanes: 1, live: 0, max: 8, remainingStarts: 1 }, dispatch,
      provider: { readPrState: () => f.rawPrs[0] }, readComments: () => f.rawPrs[0].comments, readReviews: () => [],
      readCompleteReviews: () => [], readHeadFiles: () => ({ ok: false }), readCarriedCheck: () => false,
      publishCarriedCheck: null, publishCheck: null, settle: vi.fn(), syncLabels: vi.fn(), escalate: vi.fn(), log: vi.fn() });
    expect(run().rows[0]).toMatchObject({ carryOnly: true });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ carryOnly: true, expectedHead: head }));
    expect(f.lastDispatch.has(`carry-only:${repo}#${pr}@${head}`)).toBe(true);
    expect(run().rows[0]).toMatchObject({ action: 'skip', escalate: true });
    f.rawPrs[0].headRefOid = 'e'.repeat(40); f.refusals[0].headSha = f.rawPrs[0].headRefOid;
    expect(run().rows[0]).toMatchObject({ carryOnly: true }); expect(dispatch).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['on', 'off', 'on', 'env'], ['on', undefined, 'on', 'env'],
    ['off', 'on', 'off', 'env'], ['invalid', 'on', 'off', 'env'],
    [undefined, 'on', 'on', 'settings'], [undefined, 'off', 'off', 'settings'],
    [undefined, 'invalid', 'off', 'default'], [undefined, undefined, 'off', 'default'],
  ])('merge-only setting resolves env, settings and closed defaults (%s over %s)', (override, setting, value, source) => {
    const readFile = () => { if (setting === undefined) throw Error('missing'); return JSON.stringify({ mergeOnlyCarry: setting }); };
    expect(carry.resolveMergeOnlyCarry({ env: override === undefined ? {} : { WE_REVIEW_MERGE_ONLY_CARRY: override }, readFile })).toEqual({ value, source });
  });
});
