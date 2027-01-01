import { gqlAccount, restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  return { root: mkdtempSync(join(tmpdir(), 'fixer-nocode-audit-')), external: [] };
});
vi.mock('node:os', async original => ({ ...await original(),
  homedir: () => fixture.root, userInfo: () => ({ homedir: fixture.root }), tmpdir: () => fixture.root,
}));
vi.mock('node:child_process', async original => {
  const refuse = (...args) => { fixture.external.push(args); throw Error('unported subprocess'); };
  const ports = { ...await original(), execFileSync: refuse, execSync: refuse, spawnSync: refuse, spawn: refuse, execFile: refuse };
  return { ...ports, default: ports };
});
vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(), readSettings: () => ({}) }));
vi.mock('../../lib/github-app-identity.mjs', async original => ({ ...await original(),
  readBotLogins: () => ['web-everything'],
}));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...await original(),
  readPlatformPreferences: () => ({ prefs: {}, errors: [] }), platformPreference: () => undefined,
  cascadePolicy: (_name, _tool, { standard = {} } = {}) => ({ value: { ...standard },
    sources: Object.fromEntries(Object.keys(standard).map(key => [key, 'fixture'])) }),
}));

import { runFixCli } from '../fix-run.mjs';
import { buildNoCodeOwedStandDown, parseNoCodeOwedStandDown } from '../../conveyor/fix-procedure.mjs';
import { buildStandDownComment } from '../../conveyor/stand-down.mjs';
import { buildOperatorAnswer, NO_CODE_REARM_RECEIPT, noCodeRearmPlan, latestOperatorAnswer, OPERATOR_ANSWER_MARKER } from '../../conveyor/stand-down-answer-core.mjs';
import { runStandDownAnswer } from '../../conveyor/stand-down-answer.mjs';
import { decideEmptyFixRound, REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER, noCodeOwedAuthorization, rearmWindow } from '../../conveyor/rearm-review.mjs';
import rearmReplay, { probeNoCodeRearm as probeRearm } from '../../conveyor/soak/breaks/no-code-resume-spent-rearm.mjs';
import rearmCliSource from '../../conveyor/rearm-review.mjs?raw';

// Load executable source as a module; replay never reads a live checkout or host state.
const probeNoCodeRearm = options => probeRearm({ ...options, root: fixture.root, source: rearmCliSource });

const HEAD = 'a'.repeat(40);
const binding = { repo: 'fixture/example', pr: 7, head: HEAD, runId: 'fixture-run', claimId: 'fixture-holder' };
const comment = (id, body, login = 'web-everything') => ({ id, body, author: login === 'web-everything'
  ? { login, __typename: 'Bot', databaseId: 332649731 } : login === 'chalbert' ? { login, __typename: 'User', databaseId: 760299 } : { login, ...gqlAccount(login) } });
const claim = id => comment(id, `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture\` at \`${HEAD}\``);
const verdict = comment('verdict', `🔁 review — changes requested\nRepair the defect\n<!-- reviewed-sha: ${HEAD} -->`);
const stop = id => comment(id, buildStandDownComment({ reason: 'needs-judgment', detail: 'Is repair owed?', head: HEAD }));
const answer = (id, standDownId, extra = {}) => comment(id, buildOperatorAnswer({ standDownId,
  actor: 'chalbert', channel: 'fixture', reason: 'No repair is owed', disposition: 'rearm-review',
  noCodeOwed: true, head: HEAD, ...extra }), 'chalbert');
const authorized = () => [verdict, claim('initial'), stop('stop'), answer('answer', 'stop'), claim('resume')];
const record = comment('record', buildNoCodeOwedStandDown({ ...binding, reason: 'Already repaired' }));
const decide = (comments, extra = {}) => decideEmptyFixRound({ comments, liveHead: HEAD,
  noCodeBinding: binding, labels: ['review:changes'], reviews: [], ...extra });

let cwd;
beforeAll(() => { cwd = vi.spyOn(process, 'cwd').mockReturnValue(fixture.root); vi.useFakeTimers(); vi.setSystemTime(1234); });
afterAll(() => {
  cwd.mockRestore(); vi.useRealTimers(); rmSync(fixture.root, { recursive: true, force: true });
  expect(fixture.external).toEqual([]);
});

// An index that names no file: the header with no entries, then 20 bytes in the place of its checksum.
const EMPTY_INDEX = Buffer.concat([Buffer.from('DIRC'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]), Buffer.alloc(20)]);

function launcher({ comments = [verdict], message = 'Unable to repair the requested defect', snapshot = {}, readError } = {}) {
  const root = join(fixture.root, 'repo');
  const lane = join(root, 'lanes', 'lane-fixture');
  mkdirSync(join(lane, '.git'), { recursive: true });
  writeFileSync(join(lane, '.git', 'index'), EMPTY_INDEX);
  const writes = [], calls = [];
  const run = (cmd, args, opts) => {
    calls.push([cmd, args]);
    expect([root, lane]).toContain(opts.cwd);
    if (cmd === 'gh' && args.includes('view')) {
      return JSON.stringify({ title: 'Fixture', body: '', headRefOid: HEAD,
        labels: [{ name: 'review:changes' }], reviews: [] });
    }
    if (cmd === 'node' && args.includes('acquire')) return JSON.stringify({ path: lane, holder: binding.claimId });
    if (cmd === 'node' && args.includes('release')) return '';
    if (cmd === 'git' && args.includes('config')) return '';
    if (cmd === 'git' && args.includes('status')) return '';
    if (cmd === 'git' && args.includes('rev-parse')) return args.includes('--git-path') ? 'absent-merge-head' : HEAD;
    throw Error(`unexpected fixture command: ${cmd} ${args.join(' ')}`);
  };
  // The complete read carries each account's type and number.
  const numbered = c => c.author?.login === 'web-everything' ? { ...c, author: { ...c.author, type: 'Bot', id: 332649731 } } : c;
  const io = { run, weRoot: root, readComments: async () => comments.map(numbered),readPrText: async () => ({ title: 'T', body: 'B', comments }),readPrompt: () => 'Repair the fixture defect.',
    readNoCodeSnapshot: ({ repo, pr, cwd }) => {
      expect({ repo, pr, cwd }).toEqual({ repo: binding.repo, pr: '7', cwd: root });
      if (readError) throw readError;
      return { headRefOid: HEAD, labels: [{ name: 'review:changes' }], reviews: [], ...snapshot };
    },
    removePrompt: () => {}, resolveProvider: async () => ({ spawn: async () => ({ finalMessage: message }) }),
    readLease: () => ({ holder: binding.claimId }), renewLease: () => { throw Error('unexpected renewal'); },
    clock: () => 1234, createRunId: () => binding.runId, heartbeatMs: 60_000,
    timingPolicy: { pushAfterCi: false }, sleep: () => { throw Error('unexpected wait'); },
    readFile: () => null, fileExists: () => false, stageEntry: () => { throw Error('unexpected staging'); },
    pendingRearm: { read: () => null, write: () => { throw Error('unexpected rearm debt'); }, clear: () => {} },
    persistEvidence: () => { throw Error('unexpected evidence write'); }, recordOutcome: () => {}, recordRouted: () => ({}),
    appendLoopRow: () => {}, releaseClaim: async () => ({ released: [] }), write: line => writes.push(line),
    writeErr: line => writes.push(line) };
  return { writes, calls, execute: () => runFixCli(['--pr=7', '--session=fixture-session', '--ref=lane/fixture',
    `--prompt-file=${join(root, 'prompt.md')}`, '--provider=codex', `--repo=${binding.repo}`, `--lane-repo=${root}`], io) };
}

describe('FIXER-NOCODE-TRAILER audit regressions', () => {
  it('production rearm enforces no-code authorization, consumption and live holds', async () => {
    expect(rearmReplay.judge(await rearmReplay.run({ source: rearmCliSource }))).toEqual([]);
  });

  it('refuses no-code rearm when a standing changes request is beyond the PR snapshot review page', () => {
    const firstPage = Array.from({ length: 100 }, () => ({ state: 'APPROVED',
      submitted_at: '2026-11-25T10:00:00Z', user: { login: 'reviewer' } }));
    const result = probeNoCodeRearm({ snapshot: { reviews: firstPage }, reviewPages: [firstPage,
      [{ state: 'CHANGES_REQUESTED', submitted_at: '2026-11-25T11:00:00Z', user: { login: 'reviewer' } }]] });
    expect(result.status).toBe(1);
    expect(result.output.join('\n')).toContain('formal reviews unreadable, oversized or still hold the repair');
    expect(result.handoffs).toEqual([]);
    expect(result.calls.filter(args => args.includes('repos/fixture/example/pulls/7567/reviews')))
      .toEqual([expect.arrayContaining(['--paginate', '--method', 'GET', '-F', 'per_page=100'])]);
    expect(result.calls.filter(args => args[0] === 'pr' && args[1] === 'edit')).toEqual([]);
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]).toContain(NO_CHANGE_COMMENT_MARKER);
    expect(result.notes.join('\n')).not.toContain(REARM_COMMENT_MARKER);
  });

  it('finding 1255: unchanged clean repair failure cannot emit no-code authorization', async () => {
    const run = launcher();
    expect((await run.execute()).code).toBe(0);
    expect(run.writes.join('')).not.toContain('<!-- conveyor-no-code-owed:');
    expect(run.writes.join('')).toMatch(/no-code evidence withheld.*operator/i);
    expect(run.calls.some(([cmd, args]) => cmd === 'gh' && args.includes('comment'))).toBe(false);
  });

  it('an authorized controlled no-change exit parses through the guard and refuses changed-head replay', async () => {
    const run = launcher({ comments: authorized(), message: 'Already repaired' });
    expect((await run.execute()).code).toBe(0);
    const emissions = run.writes.filter(line => line.startsWith('⚠️ conveyor fix — no-code-owed stand-down'));
    expect(emissions).toHaveLength(1);
    const produced = comment('produced', emissions[0].trimEnd());
    expect(parseNoCodeOwedStandDown(produced, binding)).toEqual({ version: 1, ...binding, reason: 'Already repaired' });
    expect(decide([...authorized(), produced])).toEqual({ empty: false, noCodeResume: true });
    expect(decide([...authorized(), produced], { liveHead: 'b'.repeat(40) }).empty).toBe(true);
  });

  it.each([
    ['snapshot timed out', { readError: Error('fixture timeout') }],
    ['live labels unreadable', { snapshot: { labels: null } }],
    ['formal reviews unreadable', { snapshot: { reviews: null } }],
    ['formal changes requested', { snapshot: { reviews: [{ state: 'CHANGES_REQUESTED' }] } }],
    ['live head moved', { snapshot: { headRefOid: 'b'.repeat(40) } }],
  ])('producer withholds authorization when %s', async (_name, options) => {
    const run = launcher({ comments: authorized(), message: 'Already repaired', ...options });
    expect((await run.execute()).code).toBe(0);
    expect(run.writes.join('')).not.toContain('<!-- conveyor-no-code-owed:');
    expect(run.writes.join('')).toMatch(/no-code evidence withheld.*operator/i);
  });

  it.each([
    ['missing operator ruling', [verdict, claim('initial')]],
    ['later changes-requested verdict', [...authorized(), record, verdict]],
    ['later stand-down', [...authorized(), record, stop('new-stop')]],
    ['second same-head claim', [...authorized(), record, claim('second')]],
    ['completed rearm', [...authorized(), record, comment('rearmed', REARM_COMMENT_MARKER)]],
    ['spent ruling', [...authorized(), record, comment('receipt', NO_CODE_REARM_RECEIPT('answer', HEAD))]],
    ['record without authorization', [record]],
  ])('finding 285: structured record preserves %s guard', (_name, comments) => {
    const thread = comments.includes(record) ? comments : [...comments, record];
    expect(decide(thread).empty).toBe(true);
  });

  it('structured record preserves exhausted waiver and cap-override budgets', () => {
    const thread = [verdict, claim('c0'), stop('s0'), answer('a0', 's0', { noCodeOwed: false, head: undefined }),
      claim('c1'), stop('s1'), answer('a1', 's1', { noCodeOwed: false, head: undefined }),
      claim('c2'), stop('s2'), answer('a2', 's2'), claim('c3'), stop('s3'), answer('a3', 's3'), claim('c4'), record];
    expect(decide(thread).empty).toBe(true);
  });

  it.each([
    ['missing labels', { labels: undefined }], ['red-team hold', { labels: ['review:changes', 'red-team:blocked'] }],
    ['missing reviews', { reviews: undefined }], ['malformed reviews', { reviews: [{}] }],
    ['formal changes-requested review', { reviews: [{ state: 'CHANGES_REQUESTED', commit: { oid: HEAD } }] }],
  ])('structured record holds on %s', (_name, snapshot) => {
    expect(decide([...authorized(), record], snapshot).empty).toBe(true);
  });
});


// R10 acceptance: assert the intended result directly; red cases are not skipped or inverted.
const authorize = (comments = authorized(), extra = {}) => noCodeOwedAuthorization({
  comments, liveHead: HEAD, labels: ['review:changes'], reviews: [], ...extra,
});

describe('R12 later operator dispositions revoke the no-code resume', () => {
  const resumed = () => [verdict, claim('initial'), stop('s0'), stop('s1'), answer('answer', 's1'), claim('resume')];
  const close = standDownId => answer('close', standDownId, {
    disposition: 'close-superseded', noCodeOwed: undefined, head: undefined,
  });
  function checkRevoked(comments) {
    const authorization = authorize(comments);
    const replay = probeNoCodeRearm({ comments });
    expect.soft(authorization).toMatchObject({ allowed: false,
      reason: expect.stringMatching(/no-code evidence withheld; operator inspection required: .*operator.*(?:ruling|disposition)/) });
    expect.soft(decide([...comments, record]).empty).toBe(true);
    expect.soft(replay.status).toBe(1);
    expect.soft(replay.handoffs).toEqual([]);
    expect.soft(replay.output.join('')).toMatch(/no-code evidence withheld; operator inspection required/);
  }

  it('R12 live replay: the answer ceremony closes S0 after the S1 resume; authorization and CLI refuse', () => {
    const comments = resumed();
    expect(authorize(comments)).toEqual({ allowed: true });
    const before = probeNoCodeRearm({ comments });
    expect(before.handoffs).toEqual([['7567', '--repo=fixture/example', `--expect-head=${HEAD}`]]);
    const calls = [];
    const ruling = JSON.parse(runStandDownAnswer(['7567', '--repo=fixture/example', '--actor=chalbert',
      '--channel=fixture', '--reason=Close as superseded', '--disposition=close-superseded', '--preview'], {
      gh: args => {
        calls.push(args);
        // Main's exact-head reader removed commits from this snapshot; support both checkout versions.
        const fields = args[5];
        expect(['comments,labels,commits,headRefOid', 'comments,labels,headRefOid']).toContain(fields);
        expect(args).toEqual(['pr', 'view', '7567', '--repo=fixture/example', '--json', fields]);
        const snapshot = { comments, headRefOid: HEAD, labels: [{ name: 'review:changes' }], commits: [] };
        return JSON.stringify(Object.fromEntries(fields.split(',').map(field => [field, snapshot[field]])));
      },
    }));
    expect(calls).toHaveLength(1);
    expect(ruling.target).toBe('s0');
    comments.push(comment('close', ruling.body, 'chalbert'));
    expect(latestOperatorAnswer(comments).disposition).toBe('close-superseded');
    expect(noCodeRearmPlan({ comments, labels: ['review:changes'], headRefOid: HEAD }))
      .toMatchObject({ state: 'none', why: 'no no-code ruling' });
    checkRevoked(comments);
  });

  it.each(['s0', 's1'])('close-superseded targeting %s revokes both GraphQL and REST resumes', target => {
    const comments = [...resumed(), close(target)];
    checkRevoked(comments);
    checkRevoked(comments.map(({ author, ...c }) => ({ ...c, user: author, node_id: c.id, id: 123 })));
  });

  it.each([
    ['code is owed', { noCodeOwed: false, head: undefined }],
    ['another head', { head: 'b'.repeat(40) }],
    ['head is missing', { head: undefined }],
    ['legacy close ruling', { disposition: undefined, noCodeOwed: undefined, head: undefined, reason: 'Close as superseded.' }],
  ])('a later answer revokes when %s', (_name, extra) => {
    checkRevoked([...resumed(), answer('later', 's0', extra)]);
  });

  it.each([
    ['malformed trusted record', comment('bad', `${OPERATOR_ANSWER_MARKER}\n<!-- conveyor-stand-down-answer-record:broken -->`, 'chalbert')],
    ['ambiguous trusted record', { ...close('s0'), body: `${close('s0').body}\n${close('s1').body}` }],
    ['unreadable author', { id: 'unknown', body: close('s0').body }],
  ])('an unreadable or ambiguous later disposition holds: %s', (_name, laterComment) => {
    checkRevoked([...resumed(), laterComment]);
  });

  it.each([
    ['unrelated comment', comment('discussion', 'Please examine this PR.', 'chalbert')],
    ['quoted disposition', comment('quote', `> ${close('s0').body}`, 'chalbert')],
    ['untrusted disposition', { ...close('s0'), author: { login: 'outsider' }, viewerDidAuthor: true }],
    ['unchanged duplicate ruling', answer('duplicate', 's1')],
  ])('preserves the allowed resume after an %s', (_name, laterComment) => {
    const comments = [...resumed(), laterComment];
    expect(authorize(comments)).toEqual({ allowed: true });
    const replay = probeNoCodeRearm({ comments });
    expect(replay.status).toBe(0);
    expect(replay.handoffs).toEqual([['7567', '--repo=fixture/example', `--expect-head=${HEAD}`]]);
  });
});

const spentMarkers = [
  ['NO_CODE_REARM_RECEIPT', NO_CODE_REARM_RECEIPT('answer', HEAD)],
  ['REARM_COMMENT_MARKER', REARM_COMMENT_MARKER],
  ['NO_CHANGE_COMMENT_MARKER', NO_CHANGE_COMMENT_MARKER],
];
const review = (state, login = 'A', submitted_at = '2026-11-26T12:00:00Z') => ({ state, user: { login, ...restAccount(login) }, submitted_at });
const cr = () => review('CHANGES_REQUESTED');
const later = (state, login = 'A') => review(state, login, '2026-11-26T13:00:00Z');
function checkReviews(reviews, allowed) {
  expect(authorize(authorized(), { reviews }).allowed).toBe(allowed);
  const replay = probeNoCodeRearm({ snapshot: { reviews } });
  expect(replay.status).toBe(allowed ? 0 : 1);
  expect(replay.handoffs).toHaveLength(allowed ? 1 : 0);
  if (allowed) expect(replay.handoffs[0]).toContain(`--expect-head=${HEAD}`);
  else expect(replay.output.join('')).toMatch(/no-code evidence withheld.*operator/);
}

describe('R10 no-code acceptance contract', () => {
  it.each(spentMarkers)('R10-1 preservation: a trusted %s after the single honoured answer holds', (_name, body) => {
    expect(authorize([...authorized(), comment('spent', body)])).toMatchObject({
      allowed: false, reason: expect.stringContaining('operator no-code resume already consumed'),
    });
  });
  it.each(spentMarkers)('R10-1 bypass: a duplicate no-code answer after %s is held', (_name, body) => {
    const comments = [...authorized(), comment('spent', body), answer('duplicate', 'stop')];
    expect(authorize(comments).allowed).toBe(false); // RED: last-answer scan reopens the resume.
    expect(probeNoCodeRearm({ comments }).handoffs).toHaveLength(0);
  });
  it('R10-1 preservation: a receipt from an untrusted author does not spend it', () => {
    expect(authorize([...authorized(), comment('receipt', NO_CODE_REARM_RECEIPT('answer', HEAD), 'outsider')])).toEqual({ allowed: true });
  });
  it('R10-1 identity: a trusted receipt for an UNRELATED answerId after the honoured answer does not spend it', () => {
    expect(authorize([...authorized(), comment('receipt', NO_CODE_REARM_RECEIPT('unrelated', HEAD))])).toEqual({ allowed: true });
  });
  it('R10-1: honouredAnswerAt indexes the honoured answer, null after a changes verdict', () => {
    const comments = [...authorized(), answer('duplicate', 'stop')];
    expect(rearmWindow(comments).honouredAnswerAt).toBe(3);
    expect(rearmWindow([...comments, verdict]).honouredAnswerAt).toBeNull();
  });
  it('R10-1: an answer-bound receipt before a later marker still spends the resume', () => {
    const comments = [...authorized().slice(0, 3),
      comment('receipt', NO_CODE_REARM_RECEIPT('answer', HEAD)),
      comment('later-marker', NO_CHANGE_COMMENT_MARKER), ...authorized().slice(3)];
    expect(authorize(comments)).toMatchObject({ allowed: false,
      reason: expect.stringContaining('operator no-code resume already consumed') });
  });
  it('R10-1 receipt identity (fixer path): a trusted receipt with the same answerId at ANOTHER head spends the resume (parity with the executor; green at base, preservation)', () => {
    expect(authorize([...authorized(), comment('receipt', NO_CODE_REARM_RECEIPT('answer', 'b'.repeat(40)))])).toMatchObject({
      allowed: false, reason: expect.stringContaining('already consumed'),
    });
  });
  const receiptCases = [
    ['same answerId at another head', 'answer', 'b'.repeat(40), 'web-everything', true],
    ['same answerId at the same head', 'answer', HEAD, 'web-everything', true],
    ['unrelated answerId', 'unrelated', HEAD, 'web-everything', false],
    ['untrusted author', 'answer', HEAD, 'outsider', false],
  ];
  describe.each(receiptCases)('R10-1 receipt-identity parity: %s', (_name, id, head, login, spent) => {
    const receipt = comment('receipt', NO_CODE_REARM_RECEIPT(id, head), login);
    it('fixer path', () => {
      const result = authorize([...authorized(), receipt]);
      expect(result.allowed).toBe(!spent);
      if (spent) expect(result.reason).toContain('already consumed');
    });
    it('executor path (preservation)', () => {
      expect(noCodeRearmPlan({ comments: [...authorized().slice(0, -1), receipt],
        labels: ['review:changes'], headRefOid: HEAD }).state).toBe(spent ? 'spent' : 'ready');
    });
  });
  it('R10-1 receipt-identity parity: lifecycle difference with a post-answer resume claim', () => {
    expect(noCodeRearmPlan({ comments: [...authorized(), comment('receipt', NO_CODE_REARM_RECEIPT('answer', HEAD))],
      labels: ['review:changes'], headRefOid: HEAD })).toMatchObject({ state: 'none',
      why: 'ruling superseded by a later fix claim or changes verdict' });
  });

  const histories = [
    ['same reviewer CHANGES_REQUESTED then APPROVED allowed', [cr(), later('APPROVED')], true],
    ['same reviewer CHANGES_REQUESTED then DISMISSED allowed', [cr(), later('DISMISSED')], true],
    ['CHANGES_REQUESTED alone held', [cr()], false],
    ['A CR + B APPROVED held', [cr(), later('APPROVED', 'B')], false],
    ['A CR, B CR, A APPROVED held', [cr(), review('CHANGES_REQUESTED', 'B'), later('APPROVED')], false],
    ['dated COMMENTED only allowed', [review('COMMENTED')], true],
  ];
  for (const shape of ['REST', 'GraphQL']) {
    it.each(histories)(`R10-2: %s (${shape})`, (_name, reviews, allowed) => {
      checkReviews(shape === 'REST' ? reviews : reviews.map(({ user, submitted_at, ...r }) => ({
        ...r, author: user, submittedAt: submitted_at,
      })), allowed);
    });
  }
  it.each([
    ...['APPROVED', 'DISMISSED'].flatMap(state => [
      [`${state} missing timestamp`, [cr(), { state, user: { login: 'A' } }]],
      [`${state} invalid timestamp`, [cr(), review(state, 'A', 'invalid')]],
    ]),
    ['CHANGES_REQUESTED invalid timestamp', [review('CHANGES_REQUESTED', 'A', 'invalid')]],
    ...['missing', 'invalid'].flatMap(kind => {
      const r = { state: 'COMMENTED', user: { login: 'A' }, ...(kind === 'invalid' ? { submitted_at: 'invalid' } : {}) };
      return [[`COMMENTED ${kind} timestamp only`, [r]], [`COMMENTED ${kind} timestamp after CHANGES_REQUESTED`, [cr(), r]]];
    }),
    ['unknown state', [review('UNKNOWN')]], ['{}', [{}]],
    ['1001 reviews', Array.from({ length: 1001 }, () => review('APPROVED'))],
    ['unreadable reviews', null],
  ])('R10-2 refusal: %s', (_name, reviews) => checkReviews(reviews, false));
  it('R10-2 boundary: COMMENTED at 9999-12-31T23:59:58Z is allowed', () => checkReviews([review('COMMENTED', 'A', '9999-12-31T23:59:58Z')], true));
  it('R10-2 boundary: COMMENTED at the sentinel 9999-12-31T23:59:59Z holds (out of range)', () => checkReviews([review('COMMENTED', 'A', '9999-12-31T23:59:59Z')], false));
  it('R10-2 boundary: COMMENTED beyond the sentinel holds', () => checkReviews([review('COMMENTED', 'A', '+010000-01-01T00:00:00Z')], false));
  it('R10-2 boundary: a timestamp before 2000-01-01 holds', () => checkReviews([review('APPROVED', 'A', '1999-12-31T23:59:59Z')], false));
  it('R10-2 boundary: a PENDING review with no timestamp, alone or after a dated CHANGES_REQUESTED by another reviewer lifting nothing, neither holds by itself nor lifts a CHANGES_REQUESTED', () => {
    const pending = { state: 'PENDING', user: { login: 'B' } };
    checkReviews([pending], true);
    checkReviews([cr(), pending], false);
  });
  it('R10-2 boundary: exactly 1000 dated reviews allowed (1001 held, below)', () => checkReviews(Array.from({ length: 1000 }, () => review('APPROVED')), true));
  it.each([
    ['equal timestamps CHANGES_REQUESTED then APPROVED in array order allowed', [cr(), review('APPROVED')], true],
    ['equal timestamps APPROVED then CHANGES_REQUESTED in array order held', [review('APPROVED'), cr()], false],
    ['a review with no login does not lift a login-bearing CHANGES_REQUESTED', [cr(), { state: 'APPROVED', submitted_at: '2026-11-26T13:00:00Z' }], false],
    ['COMMENTED then PENDING after CHANGES_REQUESTED does not lift it', [cr(), later('COMMENTED'), { state: 'PENDING', user: { login: 'A' } }], false],
  ])('R10-2 order/identity: %s', (_name, reviews, allowed) => checkReviews(reviews, allowed));

  it.each([
    ['R10-3: a multiline fixer summary still emits the trailer', 'Already repaired.\n\nTests pass.', 'Already repaired. Tests pass.'],
    ['R10-3 reason limit: 301 truncated to 300', 'x'.repeat(301), 'x'.repeat(300)],
    ['R11-3: escape controls become spaces before normalization', 'Already\x1brepaired.', 'Already repaired.'],
    ['R11-3: C1 controls become spaces before normalization', 'Already\x85repaired.', 'Already repaired.'],
    ['R11-3: every C0, DEL and C1 control becomes a space',
      `Already${Array.from({ length: 65 }, (_, i) => String.fromCharCode(i < 32 ? i : i + 95)).join('')}repaired.`,
      'Already repaired.'],
    ['R11-3: controls are removed before the 300 character cap', `${'x'.repeat(299)}\x1b\x85 y`, `${'x'.repeat(299)} `],
  ])('%s', async (_name, message, expected) => {
    const run = launcher({ comments: authorized(), message });
    expect((await run.execute()).code).toBe(0);
    const emitted = run.writes.filter(line => line.startsWith('⚠️ conveyor fix — no-code-owed stand-down'));
    expect(emitted).toHaveLength(1);
    expect(parseNoCodeOwedStandDown(comment('produced', emitted[0].trimEnd()), binding)).toEqual({ version: 1, ...binding, reason: expected });
  });
  it('R10-3 boundary (already green): 300 kept whole, whitespace-only withheld', async () => {
    for (const message of ['x'.repeat(300), ' \n\t ']) {
      const run = launcher({ comments: authorized(), message });
      expect((await run.execute()).code).toBe(0);
      const emitted = run.writes.filter(line => line.startsWith('⚠️ conveyor fix — no-code-owed stand-down'));
      expect(emitted).toHaveLength(message.trim() ? 1 : 0);
      if (message.trim()) expect(parseNoCodeOwedStandDown(comment('produced', emitted[0].trimEnd()), binding)?.reason).toBe(message);
      else expect(run.writes.join('')).toMatch(/no-code evidence withheld.*operator/);
    }
  });
  it('R11-3: a control-only reason withholds with the standard diagnostic', async () => {
    const run = launcher({ comments: authorized(), message: '\x00\x1b\x7f\x85\x9f' });
    expect((await run.execute()).code).toBe(0);
    expect(run.writes.join('')).not.toContain('<!-- conveyor-no-code-owed:');
    expect(run.writes.join('')).toMatch(/no-code evidence withheld; operator inspection required/);
  });
  function boundaryHeld(extra, reason) {
    expect(authorize(authorized(), extra)).toEqual({ allowed: false,
      reason: expect.stringMatching(new RegExp(`no-code evidence withheld; operator inspection required: ${reason}`)) });
  }
  it('boundary: comments 1000 allowed, 1001 held', () => {
    const comments = [...authorized(), ...Array.from({ length: 995 }, (_, i) => comment(`pad-${i}`, 'discussion'))];
    expect(authorize(comments)).toEqual({ allowed: true });
    boundaryHeld({ comments: [...comments, comment('overflow', 'discussion')] }, 'comments unreadable or oversized; inspect the full thread');
  });
  it('boundary: comment body 65536 allowed, 65537 held', () => {
    expect(authorize([...authorized(), comment('edge', 'x'.repeat(65536))])).toEqual({ allowed: true });
    boundaryHeld({ comments: [...authorized(), comment('overflow', 'x'.repeat(65537))] }, 'comments unreadable or oversized; inspect the full thread');
  });
  it('boundary: malformed label entries (non-string, null) hold', () => {
    for (const entry of [42, { name: 'review:changes' }, null]) boundaryHeld({ labels: ['review:changes', entry] }, 'labels unreadable');
  });
  it('boundary: invalid liveHead (short, uppercase, non-hex, trailing newline, non-string) holds', () => {
    for (const liveHead of [HEAD.slice(0, 39), HEAD.toUpperCase(), 'g'.repeat(40), `${HEAD}\n`, null, 42]) boundaryHeld({ liveHead }, 'live head unreadable');
  });
});
