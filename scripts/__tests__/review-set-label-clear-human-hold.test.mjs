// @vitest-environment node
import { gqlAccount, restAccount } from '../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { evaluatePrGates } from '../lib/merge-gate-ci.mjs';
import { computeNetDiffSignals, readDrainAcceptance } from '../merge-ai-prs.mjs';
import { buildVerdictCarriedMarker } from '../lib/review-verdict-carried-marker.mjs';
import { normalizeFinding, referralFindingKey, mandatoryReferralReviewer, renderReferralRecord } from '../lib/jury-core.mjs';
import { decideSetLabel,newRulingsSince,REVIEW_LABEL_TARGETS,runReviewLabelCli, buildVerdictComment,defaultReadHumanOnlyHold, defaultReadTestGamingHold, reassertHumanClearance, isHumanSurfacePark, HUMAN_SURFACE_REPARK_RE, buildMechanicalHandoffMarker, withdrawParkOnLiveClearance } from '../review-set-label.mjs';
import { buildHumanSurfaceReparkComment } from '../conveyor/human-surface-repark.mjs';
import { buildClearedHumanMarker, buildReviewedShaMarker, REVIEW_LABELS } from '../lib/review-escalation.mjs';
import { PR_COMMENTS_PAGE_SIZE } from '../lib/review-label-provider.mjs';
import { renderRedTeamComment } from '../operations/review-extra-seats.mjs';
import { CONFIRMED_BREAKS_DEFAULTS, GATE_OUTCOMES,readRedTeamDisposition, redTeamGateMarker, redTeamRulingNeeded } from '../lib/red-team-gate.mjs';
const head = 'a'.repeat(40);
const labels = ['review:accepted', 'ready-to-merge'];
const clearance = { author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: `${buildReviewedShaMarker(head)}\n${buildClearedHumanMarker('operator')}` };

describe('verdict head binding during clearance', () => {
  const other = 'b'.repeat(40);
  const carried = toSha => buildVerdictCarriedMarker({ fromSha: toSha === head ? other : head, toSha, patchId: 'c'.repeat(40) });
  const formats = [
    ...REVIEW_LABEL_TARGETS.map(to => [to, sha => `${buildVerdictComment({ to, actor: 'operator', headSha: sha, reason: 'ruled', body: 'findings' })}\n${buildReviewedShaMarker(sha)}`]),
    ...['review', 'human review'].flatMap(kind => [
      [`${kind} changes without emoji`, sha => `${kind} — changes requested\n${buildReviewedShaMarker(sha)}`],
      ...['✅', '🔁', '📌'].map(emoji => [`${emoji} ${kind}`, sha => `${emoji} ${kind} — verdict\n${buildReviewedShaMarker(sha)}`]),
    ]),
    ['carried marker', carried],
    ['carried marker with source head', sha => `${carried(sha)}\n${buildReviewedShaMarker(sha === head ? other : head)}`],
    ...['✅', '🔁', '📌'].map(emoji => [`carried under ${emoji} heading`, sha => `${emoji} review — verdict\n${carried(sha)}\n${buildReviewedShaMarker(sha === head ? other : head)}`]),
    ...['✅', '🔁', '📌'].map(emoji => [`carried under ${emoji} heading without reviewed-sha`, sha => `${emoji} review — verdict\n${carried(sha)}`]),
  ];
  it.each(formats)('%s detects matching-head additions and ignores explicitly different-head additions', (_name, body) => {
    const reports = sha => newRulingsSince({ first: [], fresh: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, id: 'IC_verdict', body: body(sha) }], pr: 7, headSha: head });
    expect(reports(head).map(r => r.id)).toEqual(['IC_verdict']);
    expect(reports(other)).toEqual([]);
  });
  it.each(['', '✅ review — accepted\n'])('counts an unreadable carried marker conservatively with prefix %j', prefix => {
    const body = `${prefix}<!-- review-verdict-carried from=unknown -->\n${buildReviewedShaMarker(other)}`;
    expect(newRulingsSince({ first: [], fresh: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, id: 'IC_verdict', body }], pr: 7, headSha: head })).toHaveLength(1);
  });
});

describe('clear-human hold decision', () => {
  it('requires a label or proven hold', () => {
    expect(decideSetLabel({ to: 'clear-human', currentLabels: labels }).allowed).toBe(false);
    expect(decideSetLabel({ to: 'clear-human', currentLabels: labels, humanOnlyHold: true })).toMatchObject({ allowed: true, addLabel: 'review:accepted', keepsHuman: false, reason: expect.stringContaining('merge-gate human-only hold at the live head') });
  });
  it('a red-team round-cap ruling is a hold the ceremony clears', () => {
    expect(decideSetLabel({ to: 'clear-human', currentLabels: labels, redTeamRulingHold: true })).toMatchObject({ allowed: true, addLabel: 'review:accepted', reason: expect.stringContaining('red-team round-cap ruling') });
  });
  it.each(['accepted', 'changes'])('does not affect %s', to => {
    const args = { to, currentLabels: labels };
    expect(decideSetLabel({ ...args, humanOnlyHold: true })).toEqual(decideSetLabel(args));
    expect(decideSetLabel({ ...args, redTeamRulingHold: true })).toEqual(decideSetLabel(args));
  });
});
describe('default human-only hold reader', () => {
  const read = (files, extra = {}) => defaultReadHumanOnlyHold({ headSha: head, baseRefName: 'release', comments: [], cwd: '.', exec: (_cmd, args) => args[0] === 'diff' ? files.join('\0') + '\0' : '', ...extra });
  it('detects workflows at the pinned head and base', () => {
    const exec = vi.fn((_cmd, args) => args[0] === 'diff' ? '.github/workflows/ci.yml\0' : '');
    expect(read([], { exec })).toBe(true);
    expect(exec.mock.calls[0][1]).toContain(head);
    expect(exec.mock.calls.at(-1)[1]).toContain(`refs/remotes/origin/release...${head}`);
  });
  it('ignores ordinary files', () => expect(read(['src/a.js'])).toBe(false));
  it('fails closed on fetch failure', () => expect(read([], { exec: () => { throw new Error('offline'); } })).toBe(false));
  it('honors trusted clearance at this head', () => expect(read(['.github/workflows/ci.yml'], { comments: [clearance] })).toBe(false));
});
describe('clear-human CLI hold ceremony', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'human-hold-'));
    const git = (...args) => execFileSync('git', args, { cwd: dir, env: { ...process.env, GIT_DIR: undefined }, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'f'), 'base');
    git('add', 'f');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base', '--no-gpg-sign');
    git('remote', 'add', 'origin', dir);
    vi.stubEnv('GIT_DIR', join(dir, '.git'));
    vi.stubEnv('WE_VERDICT_LEDGER_DIR', join(dir, 'ledger'));
    vi.stubEnv('WE_VERDICT_LEDGER_STORE', '');
    vi.stubEnv('WE_VERDICT_LEDGER_BOARD', '');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });
  function run(hold, currentLabels = labels, comments = [], thread = comments, identity = { login: 'chalbert', ...restAccount('chalbert') }, extraArgv = [], heads = []) {
    const provider = {
      currentRepo: () => 'o/n', name: 'stub',
      readPostingIdentity: vi.fn(() => { if (identity instanceof Error) throw identity; return identity; }),
      readPrState: () => ({ state: 'OPEN', headRefOid: heads.length ? heads.shift() : head, headRefName: 'lane/x', baseRefName: 'release', labels: currentLabels, comments, body: '' }),
      readComments: () => thread,
      readLabels: () => currentLabels, setLabels: vi.fn(), postComment: vi.fn(),
    };
    const readHumanOnlyHold = vi.fn(() => hold);
    const chunks = [];
    vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    let exitCode = 0;
    try {
      runReviewLabelCli({ argv: ['7', '--repo=o/n', '--to=clear-human', '--actor=operator', '--reason=reviewed the workflow', ...(extraArgv.some(a => a.startsWith('--expect-head=')) ? [] : [`--expect-head=${head}`]), ...extraArgv], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, readHumanOnlyHold, buildComment: buildVerdictComment, successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: s => chunks.push(s) });
    } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    return { provider, readHumanOnlyHold, exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }
  it('clear-human accepts a valid head pin', () => {
    const r = run(true, labels, [], [], undefined, [`--expect-head=${head}`]);
    expect(r.exitCode).toBe(0);
    expect(r.provider.setLabels).toHaveBeenCalled();
  });
  it.each([
    ['mismatch on initial read', [`--expect-head=${'b'.repeat(40)}`], []],
    ['head moves on pre-write re-read', [`--expect-head=${head}`], [head, 'b'.repeat(40)]],
    ['malformed pin', ['--expect-head=abc'], []],
    ['empty new-head with pin', [`--expect-head=${head}`, '--new-head='], []],
    ['bare new-head with pin', [`--expect-head=${head}`, '--new-head'], []],
    ['new-head with pin', [`--expect-head=${head}`, `--new-head=${head}`], []],
  ])('clear-human refuses %s without writing', (_name, args, heads) => {
    const r = run(true, labels, [], [], undefined, args, [...heads]);
    expect(r.exitCode).not.toBe(0);
    expect(r.provider.setLabels).not.toHaveBeenCalled();
    expect(r.provider.postComment).not.toHaveBeenCalled();
  });
  it.each([
    ['automation credentials', { login: 'web-everything', type: 'User' }],
    ['an allowlisted Bot', { login: 'chalbert', type: 'Bot' }],
    ['an allowlisted is_bot account', { login: 'chalbert', ...gqlAccount('chalbert'), is_bot: true }],
    ['a bot suffix', { login: 'chalbert[bot]', ...gqlAccount('chalbert[bot]') }],
    ['an unreadable identity', new Error('identity unavailable')],
    ['missing identity metadata', {}],
  ])('refuses %s before writing a clearance or swapping labels', (_name, identity) => {
    const r = run(true, labels, [], [], identity);
    expect(r.exitCode).toBe(2);
    expect(r.payload.error).toMatch(/clear-human.*posting identity/i);
    expect(r.provider.setLabels).not.toHaveBeenCalled();
    expect(r.provider.postComment).not.toHaveBeenCalled();
  });
  it('records clearance and reviewed SHA at the live head', () => {
    const r = run(true);
    expect(r.exitCode).toBe(0);
    expect(r.provider.setLabels).toHaveBeenCalled();
    expect(r.provider.readPostingIdentity).toHaveBeenCalledOnce();
    expect(r.provider.readPostingIdentity).toHaveBeenCalledWith('o/n');
    const body = r.provider.postComment.mock.calls[0][2];
    expect(body).toContain(buildClearedHumanMarker('operator'));
    expect(body).toContain(buildReviewedShaMarker(head));
    expect(r.readHumanOnlyHold).toHaveBeenCalledWith({ headSha: head, baseRefName: 'release', comments: [] });
  });
  // PR #5482 red team: RULING NEEDED advertises `--to=clear-human` as the not-real ruling for a red-team break held
  // at the round cap, on an accepted PR that carries no review:human. That command must work and must release it.
  describe('a red-team round-cap ruling on an accepted PR', () => {
    const bot = { author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    const result = { ...bot, id: 'IC_first_result', createdAt: '2026-10-18T01:00:00Z', body: renderRedTeamComment({ pr: 7, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'two writers', category: 'edge-case', impactIfUnfixed: 'broken', file: 'a.mjs', line: 1, confirmedByRecheck: true }] }) };
    const capped = { ...bot, id: 'IC_first_cap', createdAt: '2026-10-18T02:00:00Z', body: redTeamGateMarker(7, head, 'round-cap') };
    const pr = (comments, prLabels = labels) => ({ number: 7, headRefOid: head, labels: prLabels, comments });
    it('clears it through the advertised command, and the posted ruling releases the held break', () => {
      expect(redTeamRulingNeeded(pr([result, capped]))).not.toBeNull();
      const r = run(false, labels, [result, capped]);
      expect(r.exitCode).toBe(0);
      expect(r.provider.setLabels).toHaveBeenCalled();
      const ruling = { author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: '2026-10-18T03:00:00Z', body: r.provider.postComment.mock.calls[0][2] };
      expect(redTeamRulingNeeded(pr([result, capped, ruling]))).toBeNull();
      expect(readRedTeamDisposition({ comments: [result, capped, ruling], pr: 7, head, setting: CONFIRMED_BREAKS_DEFAULTS }).held).toEqual([]);
    });
    it('reads the complete thread when the first page is full (a round-capped thread is long)', () => {
      const page = Array.from({ length: 100 }, (_, i) => ({ ...bot, body: `round ${i}` }));
      const r = run(false, labels, page, [...page, result, capped]);
      expect(r.exitCode).toBe(0);
      expect(r.provider.postComment).toHaveBeenCalled();
    });
    it('still refuses with no held break, under review:changes, or where no acceptance exists to keep', () => {
      for (const [prLabels, comments] of [[labels, [result]], [labels, [result, { ...capped, author: { login: 'mallory' } }]], [['review:changes'], [result, capped]],
        [['review:pending'], [result, capped]], [[], [result, capped]]]) {
        vi.restoreAllMocks();
        const r = run(false, prLabels, comments);
        expect(r.exitCode).toBe(1);
        expect(r.provider.postComment).not.toHaveBeenCalled();
      }
    });
  });
  describe('a clearance counts only for what it has seen', () => {
    const bot = { author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    const result = (id, at, summary = 'two writers') => ({ ...bot, id, createdAt: at, body: renderRedTeamComment({ pr: 7, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary, category: 'edge-case', impactIfUnfixed: 'broken', file: 'a.mjs', line: 1, confirmedByRecheck: true }] }) });
    const cap = (id, at) => ({ ...bot, id, createdAt: at, body: redTeamGateMarker(7, head, 'round-cap') });
    const seen = [result('IC_result', '2026-10-18T01:00:00Z'), cap('IC_cap', '2026-10-18T02:00:00Z')];
    const late = cap('IC_late', '2026-10-18T02:30:00Z');
    const held = comments => redTeamRulingNeeded({ number: 7, headRefOid: head, labels, comments });
    const asRuling = body => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, id: 'IC_ruling', createdAt: '2026-10-18T03:00:00Z', body });

    // `arrive(written, ledger)` answers whether the late record is in the thread, given what was written so far.
    // `state(written)` overrides a PR read (or throws); `post` runs before a comment is recorded.
    function ceremony(prLabels, first, arrive = () => false, extra = late, { state = () => ({}), post = () => {}, swap = () => {}, swapped = () => {}, actor = 'operator', reason = 'ruled', comments = null } = {}) {
      const written = [];
      const posted = [];
      let live = [...prLabels];
      const ledger = { appendLedgerVerdict: vi.fn(() => ({ ok: true })), appendApproval: vi.fn(() => ({ ok: true })) };
      // As on GitHub, a posted comment is in every later reading.
      const thread = () => [...first, ...posted, ...(arrive(written, ledger) ? [extra] : [])];
      const provider = {
        currentRepo: () => 'o/n', name: 'stub',
        readPostingIdentity: () => ({ login: 'chalbert', ...restAccount('chalbert') }),
        readPrState: () => ({ state: 'OPEN', headRefOid: head, headRefName: 'lane/x', baseRefName: 'release', labels: [...live], comments: thread(), body: '', ...state(written) }),
        readComments: vi.fn(() => (comments ? comments() : thread())), readLabels: () => [...live],
        setLabels: vi.fn((_r, _n, { add, remove = [] }) => { swap(); written.push('labels'); live = [...new Set([...live.filter(l => !remove.includes(l)), ...String(add).split(',')])]; swapped(); }),
        postComment: vi.fn((_r, _n, body) => { post(); written.push(body); posted.push({ ...asRuling(body), id: `IC_posted_${posted.length}` }); }),
      };
      vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      const chunks = [];
      let exitCode = 0;
      try {
        runReviewLabelCli({ argv: ['7', '--repo=o/n', '--to=clear-human', `--actor=${actor}`, `--reason=${reason}`, `--expect-head=${head}`], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, readHumanOnlyHold: () => true,buildComment: buildVerdictComment, successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: s => chunks.push(s), readGrantScope: () => null, ...ledger });
      } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
      return { provider, written, exitCode, live, ledger, printed: chunks.join('') };
    }

    // An accepted PR with a hold label swaps first. Each place is the first one to read after `extra` arrived.
    const swapFirst = [...labels, 'review:human'];
    const newResult = result('IC_result_2', '2026-10-18T02:30:00Z', 'a third writer');
    const newVerdict = { ...bot, id: 'IC_verdict', createdAt: '2026-10-18T02:30:00Z', body: '🔁 review — changes requested\n\nRecorded by reviewer.' };
    function beforeLedger(extra) {
      let reads = 0;
      const r = ceremony(swapFirst, seen, () => reads++ > 0, extra);
      expect(r.exitCode).toBe(1);
      expect(r.ledger.appendLedgerVerdict).not.toHaveBeenCalled();
      expect(r.ledger.appendApproval).not.toHaveBeenCalled();
      expect(r.written).toEqual([]);
      return r;
    }
    function beforeSwap(extra) {
      const r = ceremony(swapFirst, seen, (_written, ledger) => ledger.appendApproval.mock.calls.length > 0, extra);
      expect(r.exitCode).toBe(1);
      expect(r.written).toEqual([]);
    }
    function beforeComment(extra) {
      const r = ceremony(swapFirst, seen, written => written.includes('labels'), extra);
      expect(r.exitCode).toBe(1);
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.live).toContain('review:human');
    }
    it('writes no ledger row when a hold arrives before it', () => beforeLedger(late));
    it('writes no ledger row when a red-team result arrives before it', () => beforeLedger(newResult));
    it('writes no ledger row when a review verdict arrives before it', () => beforeLedger(newVerdict));
    it('writes no ledger row when a headed verdict carried to this head arrives', () => {
      beforeLedger({ ...newVerdict, body: `✅ review — accepted\n${buildVerdictCarriedMarker({ fromSha: 'b'.repeat(40), toSha: head, patchId: 'c'.repeat(40) })}\n${buildReviewedShaMarker('b'.repeat(40))}` });
    });
    it('ignores a headed carried verdict targeting another head arriving before the ledger', () => {
      let reads = 0;
      const extra = { ...newVerdict, body: `✅ review — accepted\n${buildVerdictCarriedMarker({ fromSha: head, toSha: 'b'.repeat(40), patchId: 'c'.repeat(40) })}\n${buildReviewedShaMarker(head)}` };
      const r = ceremony(swapFirst, seen, () => reads++ > 0, extra);
      expect(r.exitCode).toBe(0);
      expect(r.ledger.appendLedgerVerdict).toHaveBeenCalledOnce();
      expect(r.provider.postComment).toHaveBeenCalledOnce();
      expect(r.live).not.toContain('review:human');
    });
    it('does not swap when a red-team result arrives after the ledger row', () => beforeSwap(newResult));
    it('does not swap when a review verdict arrives after the ledger row', () => beforeSwap(newVerdict));
    it('posts nothing when a red-team result arrives after the swap', () => beforeComment(newResult));
    it('posts nothing when a review verdict arrives after the swap', () => beforeComment(newVerdict));

    // Each way out after the swap puts the hold back.
    function afterSwap(hooks, code) {
      const r = ceremony(swapFirst, seen, () => false, late, hooks);
      expect(r.exitCode).toBe(code);
      expect(r.written.filter(w => w !== 'labels')).toEqual([]);
      expect(r.live).toContain('review:human');
    }
    it('puts the hold back when the state read after the swap fails', () => afterSwap({
      state: written => { if (written.includes('labels')) throw new Error('offline'); return {}; },
    }, 2));
    it('puts the hold back when the head moved after the swap', () => afterSwap({
      state: written => (written.includes('labels') ? { headRefOid: 'b'.repeat(40) } : {}),
    }, 2));
    it('puts the hold back when the comment after the swap fails', () => afterSwap({
      post: () => { throw new Error('offline'); },
    }, 1));
    it('writes `cleared-seen: none` when nothing was held, and a hold it did not see stays held', () => {
      const r = ceremony(['review:human'], []);
      expect(r.exitCode).toBe(0);
      const ruling = asRuling(r.provider.postComment.mock.calls[0][2]);
      expect(ruling.body).toContain('<!-- cleared-seen: none -->');
      expect(held([...seen, ruling])).not.toBeNull();
    });

    it('writes nothing when a hold arrives between the first reading and the swap', () => {
      let reads = 0;
      const r = ceremony(labels, seen, () => reads++ > 0);
      expect(r.exitCode).not.toBe(0);
      expect(r.provider.setLabels).not.toHaveBeenCalled();
      expect(r.provider.postComment).not.toHaveBeenCalled();
    });
    it('posts nothing, and puts the hold label back, when a hold arrives between the swap and the comment', () => {
      const r = ceremony([...labels, 'review:human'], seen, written => written.includes('labels'));
      expect(r.exitCode).not.toBe(0);
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.live).toContain('review:human');
    });
    it('does not swap labels when a hold arrives after the comment of a not-yet-accepted PR', () => {
      const r = ceremony(['review:human'], seen, written => written.length > 0);
      expect(r.exitCode).not.toBe(0);
      expect(r.provider.setLabels).not.toHaveBeenCalled();
      expect(held([...seen, late, asRuling(r.written[0])])).not.toBeNull();
      expect(r.printed).toContain('already recorded and still standing: the ledger verdict row, the approval row, the clearance comment');
    });
    it('keeps the operator words out of the refusal that lists what stands', () => {
      // Made-up values: quoted with blanks, a lowercase name, over several lines, cut short.
      const reason = 'db_password="made up words" then\nsecond_line_value and token="cut sho';
      const r = ceremony(['review:human'], seen, written => written.length > 0, late, { reason });
      expect(r.printed).toContain('already recorded and still standing');
      for (const part of ['made up words', 'db_password', 'second_line_value', 'cut sho']) expect(r.printed).not.toContain(part);
    });

    it('completes the swap of a comment-first clearance: its own comment is not news to it', () => {
      const r = ceremony(['review:human'], seen);
      expect(r.exitCode).toBe(0);
      expect(r.written[1]).toBe('labels');
      expect(r.live).toContain('review:accepted');
      expect(r.live).not.toContain('review:human');
    });
    it('puts nothing back when the comment fails before any swap', () => {
      const r = ceremony(['review:human'], seen, () => false, late, { post: () => { throw new Error('offline'); } });
      expect(r.exitCode).toBe(1);
      expect(r.provider.setLabels).not.toHaveBeenCalled();
    });
    it('refuses when a ruling is edited under the same id, writing nothing', () => {
      const edited = { ...seen[1], body: `${seen[1].body}\nA second thought.` };
      let reads = 0;
      const r = ceremony(swapFirst, seen, () => false, late, { state: () => (reads++ ? { comments: [seen[0], edited] } : {}) });
      expect(r.exitCode).toBe(1);
      expect(r.ledger.appendLedgerVerdict).not.toHaveBeenCalled();
      expect(r.ledger.appendApproval).not.toHaveBeenCalled();
      expect(r.written).toEqual([]);
    });
    it('refuses when the first reading is whole and a later one lacks a comment of the page', () => {
      const page = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, id: `IC_note_${i}`, body: `note ${i}` }));
      let reads = 0;
      const r = ceremony(swapFirst, [], () => false, late, {
        state: () => ({ comments: page }),
        comments: () => (reads++ ? [...page.slice(1), { ...bot, id: 'IC_other', body: 'other' }, ...seen] : [...page, ...seen]),
      });
      expect(r.exitCode).toBe(1);
      expect(r.written).toEqual([]);
      expect(r.printed).toContain('complete comment thread unreadable');
    });
    it('reads a long thread whole once, then only to ask what is new', () => {
      const page = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, id: `IC_note_${i}`, body: `note ${i}` }));
      const r = ceremony(swapFirst, [], () => false, late, { state: () => ({ comments: page }), comments: () => [...page, ...seen] });
      expect(r.exitCode).toBe(0);
      const [ledgerAt] = r.ledger.appendLedgerVerdict.mock.invocationCallOrder;
      // The first reading and the one check before the ledger row.
      expect(r.provider.readComments.mock.invocationCallOrder.filter(n => n < ledgerAt)).toHaveLength(2);
    });
    it('names the newest hold, not a later record that holds nothing', () => {
      const carded = { ...bot, id: 'IC_card', createdAt: '2026-10-18T02:15:00Z', body: `${redTeamGateMarker(7, head, 'card-queued')}\n- 1 finding(s) filed as a follow-up card (#1).` };
      const r = ceremony(swapFirst, [...seen, carded]);
      expect(r.exitCode).toBe(0);
      expect(r.provider.postComment.mock.calls[0][2]).toContain('<!-- cleared-seen: IC_cap -->');
    });

    const asVerdict = body => ({ ...bot, id: 'IC_new', body });
    const reports = body => newRulingsSince({ first: [], fresh: [asVerdict(body)], pr: 7, headSha: head }).map(r => r.id);
    it('reports every heading a verdict comment can open with, and a carried verdict', () => {
      const bodies = REVIEW_LABEL_TARGETS.map(to => [to, buildVerdictComment({ to, actor: 'operator', headSha: head, reason: 'ruled', body: 'findings' })]);
      bodies.push(['carried', `${buildVerdictCarriedMarker({ fromSha: 'b'.repeat(40), toSha: head, patchId: 'c'.repeat(40) })}\nThe verdict of the older head.`]);
      for (const [name, body] of bodies) expect([name, reports(body)]).toEqual([name, ['IC_new']]);
    });
    it('leaves out a verdict carried to another head', () => {
      const marker = buildVerdictCarriedMarker({ fromSha: head, toSha: 'b'.repeat(40), patchId: 'c'.repeat(40) });
      expect(reports(`${marker}\nThe verdict of this head, carried on.`)).toEqual([]);
    });
    it('counts a carried verdict whose marker cannot be read', () => {
      const marker = buildVerdictCarriedMarker({ fromSha: head, toSha: 'b'.repeat(40), patchId: 'c'.repeat(40) });
      expect(reports(`${marker.replace('b'.repeat(40), 'no-head')}\nThe verdict of some head.`)).toEqual(['IC_new']);
    });
    it('leaves out a verdict that names another head, and counts a short name of this one', () => {
      expect(reports(`\u2705 review \u2014 accepted\n\n<!-- reviewed-sha: ${'b'.repeat(40)} -->`)).toEqual([]);
      expect(reports(`\u2705 review \u2014 accepted\n\n<!-- reviewed-sha: ${head.slice(0, 7)} -->`)).toEqual(['IC_new']);
    });
    it('reports no record or verdict of an untrusted author', () => {
      const outsider = comment => ({ ...comment, author: { login: 'outsider' } });
      const fresh = [late, newResult, newVerdict].map(outsider);
      expect(newRulingsSince({ first: [], fresh, pr: 7, headSha: head })).toEqual([]);
    });

    it('refuses a second clearance when the first one is past the first page of comments', () => {
      const page = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, body: `note ${i}` }));
      const provider = {
        currentRepo: () => 'o/n', name: 'stub', readPostingIdentity: () => ({ login: 'chalbert', ...restAccount('chalbert') }),
        readPrState: () => ({ state: 'OPEN', headRefOid: head, labels, comments: page, body: '' }),
        readComments: () => [...page, clearance], readLabels: () => labels, setLabels: vi.fn(), postComment: vi.fn(),
      };
      const readHumanOnlyHold = vi.fn(({ comments }) => !comments.includes(clearance));
      vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
      expect(() => runReviewLabelCli({ argv: ['7', '--repo=o/n', '--to=clear-human', '--actor=operator', '--reason=again', `--expect-head=${head}`], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, readHumanOnlyHold, buildComment: buildVerdictComment, successResult: o => o, refusalResult: ({ decision }) => ({ error: decision.reason }), emit: () => {} })).toThrow('exit');
      expect(provider.setLabels).not.toHaveBeenCalled();
      expect(provider.postComment).not.toHaveBeenCalled();
    });
    // Runs a clearance that would pass, over the given two reads; answers what it wrote.
    function refused(readComments, page) {
      const provider = {
        currentRepo: () => 'o/n', name: 'stub', readPostingIdentity: () => ({ login: 'chalbert', ...restAccount('chalbert') }),
        readPrState: () => ({ state: 'OPEN', headRefOid: head, labels: ['review:human'], comments: page(), body: '' }),
        readComments, readLabels: () => ['review:human'], setLabels: vi.fn(), postComment: vi.fn(),
      };
      vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      expect(() => runReviewLabelCli({ argv: ['7', '--repo=o/n', '--to=clear-human', '--actor=operator', '--reason=ruled', `--expect-head=${head}`], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, buildComment: buildVerdictComment, successResult: o => o, refusalResult: ({ decision }) => ({ error: decision.reason }), emit: () => {} })).toThrow('exit');
      expect(provider.setLabels).not.toHaveBeenCalled();
      expect(provider.postComment).not.toHaveBeenCalled();
    }
    it('refuses a full thread that is long enough but lacks a comment of the first page', () => {
      const page = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, body: `note ${i}` }));
      refused(() => [...page.slice(1), { ...bot, body: 'other' }], () => page);
    });
    it('refuses a later reading that lost a red-team record of the first one', () => {
      let reads = 0;
      refused(() => [], () => (reads++ ? [seen[1]] : seen));
    });
    it('names the newest hold it saw, and does not lift a newer one', () => {
      const r = ceremony(labels, seen);
      expect(r.exitCode).toBe(0);
      const ruling = asRuling(r.provider.postComment.mock.calls[0][2]);
      expect(ruling.body).toContain('<!-- cleared-seen: IC_cap -->');
      expect(held([...seen, ruling])).toBeNull();
      expect(held([...seen, late, ruling])).not.toBeNull();
    });
    it.each([
      ['a result it saw', 0, body => body.replace('two writers', 'three writers')],
      ['a hold record it saw', 1, body => `${body}\nand more.`],
    ])('releases nothing once %s is edited after the clearance', (_name, at, edit) => {
      const r = ceremony(labels, seen);
      const ruling = asRuling(r.provider.postComment.mock.calls[0][2]);
      const edited = seen.map((c, i) => (i === at ? { ...c, body: edit(c.body) } : c));
      expect(edited[at].body).not.toBe(seen[at].body);
      const read = comments => readRedTeamDisposition({ comments, pr: 7, head, setting: CONFIRMED_BREAKS_DEFAULTS }).held.length;
      expect(read([...seen, ruling])).toBe(0);
      expect(read([...edited, ruling])).toBe(1);
      expect(held([...edited, ruling])).not.toBeNull();
    });
    it('counts a clearance without the field as before', () => {
      const ruling = asRuling(buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: head, reason: 'ruled' }));
      expect(ruling.body).not.toContain('cleared-seen');
      expect(held([...seen, late, ruling])).toBeNull();
    });

    it('refuses an actor that is empty once sanitized, before writing anything', () => {
      const r = ceremony(['review:human'], [], () => false, late, { actor: '<>' });
      expect(r.exitCode).not.toBe(0);
      expect(r.written).toEqual([]);
      expect(r.ledger.appendLedgerVerdict).not.toHaveBeenCalled();
      expect(r.ledger.appendApproval).not.toHaveBeenCalled();
    });
    function refusesUnnamed(id) {
      const r = ceremony(swapFirst, [result('IC_result', '2026-10-18T01:00:00Z'), cap(id, '2026-10-18T02:00:00Z')]);
      expect(r.exitCode).toBe(1);
      expect(r.written).toEqual([]);
      expect(r.ledger.appendLedgerVerdict).not.toHaveBeenCalled();
      expect(r.ledger.appendApproval).not.toHaveBeenCalled();
      expect(r.printed).toContain('no usable comment id');
    }
    it('refuses when the newest hold has no id', () => refusesUnnamed(undefined));
    it('refuses when the newest hold has an id the field cannot hold', () => refusesUnnamed('IC cap'));

    // The swap lands and then reports a failure.
    function swapFails(restoreFails) {
      let writes = 0;
      const r = ceremony(swapFirst, seen, () => false, late, { swapped: () => { if (!writes++ || restoreFails) throw new Error('offline'); } });
      expect(r.exitCode).toBe(1);
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.printed).toContain('already recorded and still standing: the ledger verdict row, the approval row');
      return r;
    }
    it('puts the hold back when the swap lands and reports a failure', () => {
      const r = swapFails(false);
      expect(r.live).toContain('review:human');
      expect(r.printed).not.toContain('could NOT put back');
    });
    it('names the hold when that put-back reports a failure too', () => {
      expect(swapFails(true).printed).toContain('could NOT put back review:human');
    });
    it('says the clearance comment may stand when posting it reports a failure', () => {
      const r = ceremony(['review:human'], seen, () => false, late, { post: () => { throw new Error('offline'); } });
      expect(r.printed).toContain('the clearance comment may have been posted all the same');
      expect(r.printed).toContain('already recorded and still standing: the ledger verdict row, the approval row');
    });
    it('refuses when the first reading lacks a comment of the page, though later readings are whole', () => {
      const page = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, id: `IC_note_${i}`, body: `note ${i}` }));
      let reads = 0;
      const r = ceremony(swapFirst, [], () => false, late, {
        state: () => ({ comments: page }),
        comments: () => (reads++ ? [...page, ...seen] : [...page.slice(1), { ...bot, id: 'IC_other', body: 'other' }, ...seen]),
      });
      expect(r.exitCode).not.toBe(0);
      expect(r.written).toEqual([]);
      expect(r.provider.readComments).toHaveBeenCalledOnce();
    });

    function namesNew(extra) {
      expect(beforeLedger(extra).printed).toContain(`(comment ${extra.id})`);
    }
    it('names the new hold in the refusal', () => namesNew(late));
    it('names the new red-team result in the refusal', () => namesNew(newResult));
    it('names the new review verdict in the refusal', () => namesNew(newVerdict));

    // The comment after the swap fails; `label` was taken off by the swap.
    function putsBack(label) {
      const r = ceremony([...labels, label], seen, () => false, late, { post: () => { throw new Error('offline'); } });
      expect(r.exitCode).toBe(1);
      expect(r.provider.setLabels.mock.calls.at(-1)[2]).toEqual({ add: label, remove: [] });
      expect(r.live).toContain(label);
    }
    it('puts review:pending back', () => putsBack(REVIEW_LABELS.pending));
    it('puts review:changes back', () => putsBack(REVIEW_LABELS.changes));
    it('puts review:human back', () => putsBack(REVIEW_LABELS.human));
    it('puts the mechanical hold back', () => putsBack(REVIEW_LABELS.heldMechanical));
    it('puts the awaiting-advisory label back', () => putsBack(REVIEW_LABELS.awaitingAdvisory));
    it('names the holds it could not put back', () => {
      let failed = false;
      const r = ceremony([...labels, REVIEW_LABELS.pending, REVIEW_LABELS.human], seen, () => false, late, {
        post: () => { failed = true; throw new Error('offline'); },
        swap: () => { if (failed) throw new Error('offline'); },
      });
      expect(r.exitCode).toBe(1);
      // The swap of an accepted PR takes no hold off before the comment is recorded.
      expect(r.live).toContain(REVIEW_LABELS.pending);
      const [, named] = r.printed.split('could NOT put back ');
      expect(named).toContain(REVIEW_LABELS.pending);
      expect(named).toContain(REVIEW_LABELS.human);
    });

    const asThread = (...comments) => ({ first: seen, fresh: comments, pr: 7, headSha: head });
    it('counts a hold posted again with the same words as new', () => {
      const again = { ...seen[1], id: 'IC_cap_again' };
      expect(newRulingsSince(asThread(seen[0], again)).map(r => r.id)).toEqual(['IC_cap_again']);
      let reads = 0;
      const r = ceremony(swapFirst, [seen[0]], () => true, seen[1], { state: () => (reads++ ? { comments: [seen[0], again] } : {}) });
      expect(r.exitCode).toBe(1);
      expect(r.written).toEqual([]);
    });
    it('matches records without an id by their words', () => {
      const { id: _id, ...bare } = seen[1];
      expect(newRulingsSince({ first: [bare], fresh: [{ ...bare }], pr: 7, headSha: head })).toEqual([]);
    });
    it('knows a changes heading without an emoji', () => {
      for (const heading of ['review \u2014 changes requested', 'human review \u2014 changes requested']) {
        const verdict = { ...bot, id: 'IC_plain', body: `${heading}\n\nRecorded by reviewer.` };
        expect(newRulingsSince(asThread(...seen, verdict)).map(r => r.id)).toEqual(['IC_plain']);
      }
    });

    const referral = () => {
      const original = { summary: 'broken', verdict: 'CONFIRMED', impactIfUnfixed: 'broken' };
      return { ...bot, id: 'IC_referral', createdAt: '2026-10-18T02:30:00Z', body: renderReferralRecord({ version: 1, repo: 'o/n', pr: 7, head, runId: 'run-late-referral',
        reviewer: mandatoryReferralReviewer('run-late-referral'), authorBody: '<!-- authored-by-actor: author -->', attempted: true,
        referrals: [{ key: referralFindingKey('judgeAdvisory', original), seat: 'judgeAdvisory', original, finding: normalizeFinding(original) }], rulings: [] }) };
    };
    const fullPage = () => Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ ...bot, id: `IC_note_${i}`, body: `note ${i}` }));
    it.each([
      ['before the ledger row', () => true, []],
      ['after the swap', written => written.includes('labels'), ['labels']],
    ])('posts no clearance when a referral past the first page arrives %s', (_name, when, wrote) => {
      const page = fullPage();
      let reads = 0;
      let r = null;
      const written = [];
      r = ceremony(swapFirst, [], () => false, late, {
        state: w => { written.splice(0, written.length, ...w); return { comments: page }; },
        comments: () => [...page, ...(reads++ > 0 && when(written) ? [referral()] : [])],
      });
      expect(r.exitCode).not.toBe(0);
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.written.filter(w => w !== 'labels').length).toBe(0);
      expect(r.written.slice(0, 1)).toEqual(wrote);
      expect(r.live).toContain('review:human');
    });
    it('takes no hold label off before the clearance comment is recorded', () => {
      const r = ceremony(swapFirst, seen);
      expect(r.exitCode).toBe(0);
      const [postedAt] = r.provider.postComment.mock.invocationCallOrder;
      const removedAt = r.provider.setLabels.mock.invocationCallOrder
        .filter((_n, i) => (r.provider.setLabels.mock.calls[i][2].remove ?? []).includes('review:human'));
      expect(removedAt.length).toBe(1);
      expect(removedAt[0]).toBeGreaterThan(postedAt);
      expect(r.live).not.toContain('review:human');
    });
    it('keeps the hold, and says so, when it cannot be removed after the comment', () => {
      let writes = 0;
      const r = ceremony(swapFirst, seen, () => false, late, { swap: () => { if (writes++) throw new Error('offline'); } });
      expect(r.exitCode).toBe(1);
      expect(r.live).toContain('review:human');
      expect(r.printed).toContain('hold labels read on the PR now: review:human');
    });

    describe('what arrives while the clearance comment is posted', () => {
      const isPosted = written => written.some(w => w !== 'labels');
      const keeps = (hooks, arrive = () => false) => {
        const r = ceremony(swapFirst, seen, arrive, late, hooks);
        expect(r.exitCode).toBe(1);
        expect(r.provider.postComment).toHaveBeenCalledOnce();
        expect(r.provider.setLabels).toHaveBeenCalledOnce();
        expect(r.live).toContain('review:human');
        expect(r.printed).toContain('the clearance comment');
        return r;
      };
      it('keeps the hold when a hold record arrives', () => keeps({}, isPosted));
      it('keeps the hold when a hold label arrives', () => {
        const r = keeps({ state: written => (isPosted(written) ? { labels: [...swapFirst, 'review:changes'] } : {}) });
        expect(r.printed).toContain('new since the swap: review:changes');
      });
      it('keeps the hold when the head changes', () => {
        keeps({ state: written => (isPosted(written) ? { headRefOid: 'b'.repeat(40) } : {}) });
      });
      it('keeps the hold when the PR cannot be read again', () => {
        keeps({ state: written => { if (isPosted(written)) throw new Error('offline'); return {}; } });
      });
    });
    // The removal after the comment is the second label write.
    const lateWrite = ({ restoreFails = false } = {}) => {
      let writes = 0;
      const r = ceremony(swapFirst, seen, () => false, late, {
        swap: () => { if (++writes === 3 && restoreFails) throw new Error('offline'); },
        swapped: () => { if (writes === 2) throw new Error('offline'); },
      });
      expect(r.exitCode).toBe(1);
      return r;
    };
    it('puts the hold back when the removal after the comment lands and reports a failure', () => {
      const r = lateWrite();
      expect(r.live).toContain('review:human');
      expect(r.printed).toContain('hold labels read on the PR now: review:human');
    });
    it('promises no hold when the put-back after the comment fails', () => {
      const r = lateWrite({ restoreFails: true });
      expect(r.live).not.toContain('review:human');
      expect(r.printed).toContain('could NOT put back review:human');
      expect(r.printed).toContain('hold labels read on the PR now: none');
      expect(r.printed).not.toContain('stays on');
    });
    it('writes no approval row when a hold arrives after the verdict row', () => {
      const r = ceremony(swapFirst, seen, (_written, ledger) => ledger.appendLedgerVerdict.mock.calls.length > 0);
      expect(r.exitCode).toBe(1);
      expect(r.ledger.appendApproval).not.toHaveBeenCalled();
      expect(r.written).toEqual([]);
      expect(r.printed).toContain('already recorded and still standing: the ledger verdict row');
    });
    it('counts an identical clearance posted by another run before this one posted', () => {
      const body = ceremony(swapFirst, seen).provider.postComment.mock.calls[0][2];
      vi.restoreAllMocks();
      let reads = 0;
      const r = ceremony(swapFirst, seen, () => reads++ > 0, { ...asRuling(body), id: 'IC_other_run' });
      expect(r.exitCode).toBe(1);
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.ledger.appendLedgerVerdict).not.toHaveBeenCalled();
    });
  });
  it('refuses an absent hold without writing', () => {
    const r = run(false);
    expect(r.exitCode).toBe(1);
    expect(r.payload.error).toContain('nothing to clear');
    expect(r.provider.setLabels).not.toHaveBeenCalled();
    expect(r.provider.postComment).not.toHaveBeenCalled();
  });
  // PR #5273 red team: a human-surface re-park that read before this ceremony lands `review:human` mid-ceremony.
  function race(when, park = ['review:human'], { marked = true, keepAccepted = false } = {}) {
    let live = [...labels];
    let reads = 0;
    let swaps = 0;
    const thread = [];
    const repark = () => {
      // The sweep posts its marked comment, then swaps labels.
      if (marked) thread.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: buildHumanSurfaceReparkComment({ headSha: head, hits: [{ file: '.github/workflows/ci.yml', category: 'workflow' }] }) });
      live = [...new Set([...live.filter(l => keepAccepted || l !== 'review:accepted'), ...park])];
    };
    const provider = {
      currentRepo: () => 'o/n', name: 'stub',
      readPrState: () => {
        // The identity lookup does not advance this PR-read race counter.
        reads++;
        if (when === 'before-swap' && reads === 2) repark();
        return { state: 'OPEN', headRefOid: head, headRefName: 'lane/x', baseRefName: 'release', labels: [...live], comments: [], body: '' };
      },
      readComments: () => [...thread],
      readPostingIdentity: () => ({ login: 'chalbert', ...restAccount('chalbert') }),
      readLabels: () => [...live],
      setLabels: vi.fn((_r, _n, { add, remove = [] }) => {
        // `inside-swap`: the park lands between the swap's own fresh read and its write.
        if (when === 'inside-swap' && ++swaps === 1) repark();
        live = [...new Set([...live.filter(l => !remove.includes(l)), add])];
      }),
      postComment: vi.fn((_r, _n, body) => { thread.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }); if (when === 'during-comment') repark(); }),
    };
    vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      runReviewLabelCli({ argv: ['7', '--repo=o/n', '--to=clear-human', '--actor=operator', '--reason=reviewed the workflow', `--expect-head=${head}`], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, readHumanOnlyHold: () => true, buildComment: buildVerdictComment, successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: () => {} });
    } catch (e) { if (e.exitCode !== 0) throw e; }
    return live;
  }
  it.each(['before-swap', 'inside-swap', 'during-comment'])('removes a concurrent human-surface re-park landing %s', when => {
    const live = race(when);
    expect(live).toContain('review:accepted');
    expect(live).not.toContain('review:human');
  });
  it('leaves a concurrent review:changes bounce alone', () => {
    expect(race('during-comment', ['review:human', 'review:changes'])).toEqual(expect.arrayContaining(['review:human', 'review:changes']));
  });
  it.each([
    ['an unmarked park', { marked: false }],
    ['an unmarked park that keeps review:accepted (manifest-tamper shape)', { marked: false, keepAccepted: true }],
  ])('leaves %s alone', (_name, opts) => {
    for (const when of ['before-swap', 'during-comment']) expect(race(when, ['review:human'], opts)).toContain('review:human');
  });
  it('recognises exactly the marker the sweep stamps', () => {
    const body = buildHumanSurfaceReparkComment({ headSha: head, hits: [] });
    expect([...body.matchAll(HUMAN_SURFACE_REPARK_RE)].map(m => m[1])).toEqual([head]);
    expect(isHumanSurfacePark({ provider: {}, labels: ['review:human'], headSha: head, comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }] })).toBe(true);
    expect(isHumanSurfacePark({ provider: {}, labels: ['review:human'], headSha: 'b'.repeat(40), comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }] })).toBe(false);
    expect(isHumanSurfacePark({ provider: {}, labels: ['review:human'], headSha: head, comments: [{ author: { login: 'outsider' }, body }] })).toBe(false);
    expect(isHumanSurfacePark({ provider: { readComments: () => { throw new Error('offline'); } }, labels: ['review:human'], headSha: head, comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }] })).toBe(false);
  });
  it('recognises the mechanical-hold hand-off park by its marker', () => {
    const body = `🧑‍⚖️ review — mechanical hold handed to the operator\n\n${buildMechanicalHandoffMarker(head)}`;
    expect(isHumanSurfacePark({ provider: {}, labels: ['review:human'], headSha: head, comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }] })).toBe(true);
  });
  describe('post-park clearance re-check (the park side of the race)', () => {
    const state = (l, comments = [clearance]) => ({ readPrState: () => ({ headRefOid: head, labels: l, comments }), setLabels: vi.fn() });
    it('withdraws a park that landed after a clearance of this head', () => {
      const p = state(['review:human']);
      expect(withdrawParkOnLiveClearance({ provider: p, repo: 'o/n', pr: 7, headSha: head })).toBe(true);
      expect(p.setLabels).toHaveBeenCalledWith('o/n', 7, { add: 'review:accepted', remove: ['review:human'] });
    });
    it('prefers the complete thread over the state page', () => {
      const p = { ...state(['review:human'], []), readComments: () => [clearance] };
      expect(withdrawParkOnLiveClearance({ provider: p, repo: 'o/n', pr: 7, headSha: head })).toBe(true);
    });
    it.each([
      ['no clearance', state(['review:human'], [])],
      ['a bounce', state(['review:human', 'review:changes'])],
      ['no review:human', state(['review:accepted'])],
      ['a moved head', { readPrState: () => ({ headRefOid: 'b'.repeat(40), labels: ['review:human'], comments: [clearance] }), setLabels: vi.fn() }],
    ])('keeps the hold with %s', (_n, p) => {
      expect(withdrawParkOnLiveClearance({ provider: p, repo: 'o/n', pr: 7, headSha: head })).toBe(false);
      expect(p.setLabels).not.toHaveBeenCalled();
    });
    it('keeps the hold and warns on a failed read', () => {
      const warn = vi.fn();
      const p = { readPrState: () => { throw new Error('offline'); }, setLabels: vi.fn() };
      expect(withdrawParkOnLiveClearance({ provider: p, repo: 'o/n', pr: 7, headSha: head, warn })).toBe(false);
      expect(warn.mock.calls[0][0]).toContain('offline');
    });
  });
  it('reports, without failing, an unreadable post-clearance state', () => {
    const warn = vi.fn();
    const provider = { readPrState: () => { throw new Error('offline'); }, setLabels: vi.fn() };
    expect(reassertHumanClearance({ provider, repo: 'o/n', pr: 7, headSha: head, warn })).toEqual({ reapplied: false, error: true });
    expect(warn.mock.calls[0][0]).toContain('offline');
    expect(provider.setLabels).not.toHaveBeenCalled();
  });
  it('does not re-apply at a moved head', () => {
    const provider = { readPrState: () => ({ headRefOid: 'b'.repeat(40), labels: ['review:human'] }), setLabels: vi.fn() };
    expect(reassertHumanClearance({ provider, repo: 'o/n', pr: 7, headSha: head })).toEqual({ reapplied: false });
    expect(provider.setLabels).not.toHaveBeenCalled();
  });
  it('does not read a hold when review:human is present', () => {
    const r = run(false, ['review:human']);
    expect(r.exitCode).toBe(0);
    expect(r.readHumanOnlyHold).not.toHaveBeenCalled();
  });
});

// The merge gate's test-gaming hold, on a PR with no review:human. Real git and the real default reader; only the
// GitHub answers are made up. The shape follows a PR that rightly deletes six test files and was already accepted.
describe('clear-human on a test-gaming hold', () => {
  const deleted = ['integration/a.test.ts', 'unit/a/a.test.ts', 'unit/a/b.test.ts', 'unit/a/c.test.ts', 'unit/a/d.test.ts', 'unit/b/e.test.ts']
    .map(p => `blocks/__tests__/${p}`);
  let dir;
  const git = (...args) => String(execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: { ...process.env, GIT_DIR: undefined }, stdio: 'pipe' })).trim();
  const commit = (message) => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  const write = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  let removing, keeping;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'gaming-hold-'));
    git('init', '-q', '-b', 'main');
    for (const path of deleted) write(path, `it('${path}', () => {});\n`);
    write('src/a.js', 'export const a = 1;\n');
    commit('base');
    git('remote', 'add', 'origin', dir);
    git('checkout', '-qb', 'lane/x');
    write('src/a.js', 'export const a = 2;\n');
    keeping = commit('source only');
    for (const path of deleted) rmSync(join(dir, path));
    removing = commit('remove tests');
    vi.stubEnv('GIT_DIR', join(dir, '.git'));
    vi.stubEnv('WE_VERDICT_LEDGER_DIR', join(dir, 'ledger'));
    vi.stubEnv('WE_VERDICT_LEDGER_STORE', '');
    vi.stubEnv('WE_VERDICT_LEDGER_BOARD', '');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

  const accepted = ['ready-to-merge', 'review:accepted'];
  const read = (headSha, extra = {}) => defaultReadTestGamingHold({ headSha, headRefName: 'lane/x', labels: accepted, comments: [], cwd: dir, ...extra });
  const human = { login: 'chalbert', ...restAccount('chalbert') };

  // The review's own record that its acceptance covers one head.
  const acceptedAt = head => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: buildReviewedShaMarker(head) });

  // As on GitHub, a posted comment is in every later reading (`later` still replaces what it names).
  function ceremony({ headSha, prLabels = accepted, comments = [acceptedAt(headSha)], thread = comments, later = null, identity = human, heads = [], to = 'clear-human', extra = {}, onPost = () => {} }) {
    const posted = [];
    let reads = 0;
    const provider = {
      currentRepo: () => 'o/n', name: 'stub',
      readPostingIdentity: () => identity,
      readPrState: () => ({ state: 'OPEN', headRefOid: heads.length ? heads.shift() : headSha, headRefName: 'lane/x', baseRefName: 'main', labels: prLabels, comments: [...comments, ...posted], body: '', ...(reads++ ? later?.() : null) }),
      readComments: () => [...thread, ...posted], readLabels: () => prLabels,
      setLabels: vi.fn(), postComment: vi.fn((_r, _n, body) => { posted.push({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body }); onPost(); }),
    };
    const chunks = [];
    const exit = vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(new Error('exit'), { exitCode: code }); });
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    let exitCode = 0;
    try {
      runReviewLabelCli({ argv: ['7', '--repo=o/n', `--to=${to}`, '--actor=operator', '--reason=the tests went with the code', ...(to === 'clear-human' ? [`--expect-head=${headSha}`] : [])], allowClearHuman: true, defaultActor: 'test', usage: 'test', provider, buildComment: buildVerdictComment, successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: s => chunks.push(s), readGrantScope: () => null, ...extra });
    } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { exit.mockRestore(); stderr.mockRestore(); }
    return { provider, posted, exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }
  const nothingWritten = r => {
    expect(r.provider.setLabels).not.toHaveBeenCalled();
    expect(r.provider.postComment).not.toHaveBeenCalled();
  };

  // What the gate itself says about one head, from the thread it would read.
  function gate(headSha, comments, prLabels = accepted) {
    const exec = (cmd, args, opts) => execFileSync(cmd, args, { cwd: dir, ...opts });
    const view = (cmd, args, opts) => (cmd === 'gh' ? JSON.stringify({ headRefOid: headSha, headRefName: 'lane/x', comments }) : exec(cmd, args, opts));
    const out = evaluatePrGates({
      repo: 'o/n', pr: { number: 7, labels: prLabels, commits: [], body: 'b', headRefOid: headSha, baseRefName: 'main' },
      defaultBranch: 'main', pinnedHead: { sha: headSha }, gatePaths: { files: ['src/a.js'] },
      netSignals: computeNetDiffSignals({ exec, rev: headSha }),
      acceptance: readDrainAcceptance({ pr: 7, repo: 'o/n', cwd: dir, local: true, exec: view, readComments: () => comments }),
    });
    return Object.fromEntries(out.results.map(x => [x.id, x]));
  }

  it('clears the label-less accepted PR, and the gate then passes that head', () => {
    const before = gate(removing, [acceptedAt(removing)]);
    expect(before['test-gaming']).toMatchObject({ status: 'hold', reason: expect.stringContaining('test-file-removed') });
    expect(before['review-acceptance'].status).toBe('pass');
    const r = ceremony({ headSha: removing });
    expect(r.exitCode).toBe(0);
    expect(r.provider.setLabels).toHaveBeenCalledWith('o/n', '7', expect.objectContaining({ add: 'review:accepted' }));
    expect(r.posted[0].body).toContain(buildReviewedShaMarker(removing));
    expect(r.posted[0].body).toContain(buildClearedHumanMarker('operator'));
    const after = gate(removing, [acceptedAt(removing), ...r.posted]);
    expect(after['test-gaming']).toMatchObject({ status: 'pass', reason: 'tampering human-cleared at this head' });
    expect(after['review-acceptance'].status).toBe('pass');
  });
  const sendBack = head => [
    { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: renderRedTeamComment({
      pr: 7, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'confirmed break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'src/a.js', line: 1, confirmedByRecheck: true }],
    }) },
    { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: redTeamGateMarker(7, head, GATE_OUTCOMES.SENT_BACK) },
  ];
  it.each([
    ['no review label at all', () => ({ prLabels: ['ready-to-merge'] })],
    ['review:changes', () => ({ prLabels: ['ready-to-merge', 'review:changes'] })],
    ['review:changes beside review:accepted', () => ({ prLabels: [...accepted, 'review:changes'] })],
    ['a red-team send-back at this head', () => ({ comments: [acceptedAt(removing), ...sendBack(removing)] })],
  ])('refuses the test-gaming hold with %s, writing nothing', (_name, state) => {
    expect(read(removing, { labels: ['ready-to-merge'] })).toBe(true);
    const r = ceremony({ headSha: removing, ...state() });
    expect(r.exitCode).toBe(1);
    expect(r.payload.error).toContain('the review has to accept this head first');
    nothingWritten(r);
  });
  it.each([
    ['an acceptance of an older head', () => [acceptedAt(keeping)]],
    ['no reviewed-sha record', () => []],
    ['a reviewed-sha record from an untrusted author', () => [{ author: { login: 'someone' }, body: buildReviewedShaMarker(removing) }]],
  ])('refuses the test-gaming hold with review:accepted and %s', (_name, comments) => {
    expect(gate(removing, comments())['review-acceptance'].status).toBe('hold');
    const r = ceremony({ headSha: removing, comments: comments() });
    expect(r.exitCode).toBe(1);
    expect(r.payload.error).toContain('the review has to accept this head first');
    nothingWritten(r);
  });
  const filler = () => Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ author: { login: 'someone' }, body: `note ${i}` }));
  it('finds the acceptance of this head past the first page of comments', () => {
    const page = filler();
    expect(ceremony({ headSha: removing, comments: page, thread: [...page, acceptedAt(removing)] }).exitCode).toBe(0);
  });

  // What can arrive between the first read and the write. Each must leave the PR as it is.
  const arrivals = () => [
    ['review:changes replaces review:accepted', { labels: ['ready-to-merge', 'review:changes'] }],
    ['review:changes beside review:accepted', { labels: [...accepted, 'review:changes'] }],
    ['review:changes beside a new review:human', { labels: [...accepted, 'review:changes', 'review:human'] }],
    ['review:accepted is removed', { labels: ['ready-to-merge'] }],
    ['a red-team send-back', { comments: [acceptedAt(removing), ...sendBack(removing)] }],
    ['a newer acceptance of another head', { comments: [acceptedAt(removing), acceptedAt(keeping)] }],
    ['a new head', { headRefOid: keeping }],
  ];
  const ledger = () => ({ appendLedgerVerdict: vi.fn(() => ({ ok: true })), appendApproval: vi.fn(() => ({ ok: true })) });
  it.each(arrivals().map(([name], i) => [name, i]))('writes nothing when %s arrives after the first read', (_name, i) => {
    const writers = ledger();
    const r = ceremony({ headSha: removing, later: () => arrivals()[i][1], extra: writers });
    expect(r.exitCode).not.toBe(0);
    nothingWritten(r);
    expect(writers.appendLedgerVerdict).not.toHaveBeenCalled();
  });
  it.each(arrivals().map(([name], i) => [name, i]))('leaves the PR alone when %s arrives during the ledger write', (_name, i) => {
    let arrived = false;
    const writers = ledger();
    writers.appendApproval.mockImplementation(() => { arrived = true; return { ok: true }; });
    const r = ceremony({ headSha: removing, later: () => (arrived ? arrivals()[i][1] : null), extra: writers });
    expect(writers.appendApproval).toHaveBeenCalled();
    expect(r.exitCode).not.toBe(0);
    nothingWritten(r);
  });
  const pending = [...accepted, 'review:pending'];
  it('takes the pending label off after the comment of a test-removal clearance', () => {
    const r = ceremony({ headSha: removing, prLabels: pending });
    expect(r.exitCode).toBe(0);
    expect(r.provider.setLabels.mock.calls.at(-1)[2].remove).toEqual(['review:pending']);
  });
  it.each(arrivals().map(([name], i) => [name, i]))('takes no hold label off when %s arrives during the post', (_name, i) => {
    let arrived = false;
    const r = ceremony({ headSha: removing, prLabels: pending, onPost: () => { arrived = true; }, later: () => (arrived ? arrivals()[i][1] : null) });
    expect(r.exitCode).toBe(1);
    expect(r.provider.setLabels).toHaveBeenCalledOnce();
  });
  it('names both holds when the round-cap ruling and the test-gaming hold are cleared together', () => {
    expect(decideSetLabel({ to: 'clear-human', currentLabels: accepted, testGamingHold: true, acceptanceStillCoversHead: true, redTeamRulingHold: true }).reason)
      .toMatch(/test-gaming hold.*red-team round-cap ruling/);
  });
  it('asks for a new merge-gate run after the clearance comment, and reports it', () => {
    const refreshGate = vi.fn(() => ({ ok: true, refreshed: true }));
    const r = ceremony({ headSha: removing, extra: { refreshGate } });
    expect(r.exitCode).toBe(0);
    expect(refreshGate).toHaveBeenCalledWith(expect.objectContaining({ repo: 'o/n', head: removing }));
    expect(refreshGate.mock.invocationCallOrder[0]).toBeGreaterThan(r.provider.postComment.mock.invocationCallOrder[0]);
    expect(r.payload.gateRefresh).toEqual({ ok: true, refreshed: true });
  });
  it('reads the pinned commit when origin has no branch of that name', () => {
    expect(read(removing, { headRefName: 'only-in-a-fork' })).toBe(true);
  });
  it('holds the next head again, and can clear it only as a new act', () => {
    const first = ceremony({ headSha: removing });
    write('src/a.js', 'export const a = 3;\n');
    const next = commit('another change');
    expect(gate(next, first.posted)['test-gaming'].status).toBe('hold');
    expect(read(removing, { comments: first.posted })).toBe(false);
    expect(read(next, { comments: first.posted })).toBe(true);
  });
  it('refuses a PR that deletes no test, writing nothing', () => {
    git('checkout', '-qB', 'lane/x', keeping);
    const r = ceremony({ headSha: keeping });
    expect(r.exitCode).toBe(1);
    expect(r.payload.error).toContain('nothing to clear');
    nothingWritten(r);
  });
  it('refuses when the diff cannot be read', () => {
    const r = ceremony({ headSha: 'b'.repeat(40) });
    expect(r.exitCode).toBe(1);
    nothingWritten(r);
  });
  it.each([
    ['the diff command fails', () => { throw new Error('boom'); }],
    ['the diff is cut short', text => text.slice(0, text.length - 40)],
    ['the diff is empty', () => ''],
  ])('refuses when %s', (_name, damage) => {
    const exec = (cmd, args, opts) => {
      const out = execFileSync(cmd, args, opts);
      // Only the patch text itself, not the numstat read that resolves the basis.
      return args.includes('diff') && args.includes('--src-prefix=a/') ? damage(String(out)) : out;
    };
    expect(read(removing)).toBe(true);
    expect(read(removing, { exec })).toBe(false);
  });
  it('refuses a head that is not a full commit id', () => expect(read('lane/x')).toBe(false));
  it('counts a clearance of the head only beside review:accepted, as the gate does', () => {
    const cleared = [{ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: `${buildReviewedShaMarker(removing)}\n${buildClearedHumanMarker('operator')}` }];
    expect(read(removing, { comments: cleared })).toBe(false);
    expect(read(removing, { comments: cleared, labels: ['ready-to-merge'] })).toBe(true);
  });
  it('writes nothing when the head moves during the clearance', () => {
    const r = ceremony({ headSha: removing, heads: [removing, keeping] });
    expect(r.exitCode).not.toBe(0);
    nothingWritten(r);
  });
  it('refuses an actor who is not an allowlisted human, before reading the diff', () => {
    const readTestGamingHold = vi.fn(() => true);
    const r = ceremony({ headSha: removing, identity: { login: 'web-everything', type: 'User' }, extra: { readTestGamingHold } });
    expect(r.exitCode).toBe(2);
    expect(readTestGamingHold).not.toHaveBeenCalled();
    nothingWritten(r);
  });
  it.each([
    ['a review:human PR', 'clear-human', ['review:human']],
    ['another verdict', 'accepted', ['review:pending']],
  ])('does not ask for the test-gaming hold on %s', (_name, to, prLabels) => {
    const readTestGamingHold = vi.fn(() => true);
    const r = ceremony({ headSha: removing, to, prLabels, extra: { readTestGamingHold, fileApprovalPrevention: vi.fn(), findFiledApprovalPrevention: () => null } });
    expect(r.exitCode).toBe(0);
    expect(readTestGamingHold).not.toHaveBeenCalled();
  });
  it('leaves the workflow hold as it was', () => {
    const readTestGamingHold = vi.fn(() => false);
    const r = ceremony({ headSha: keeping, extra: { readHumanOnlyHold: () => true, readTestGamingHold } });
    expect(r.exitCode).toBe(0);
    expect(readTestGamingHold).not.toHaveBeenCalled();
  });
  it('changes only the clear-human decision', () => {
    expect(decideSetLabel({ to: 'clear-human', currentLabels: accepted, testGamingHold: true, acceptanceStillCoversHead: true })).toMatchObject({ allowed: true, addLabel: 'review:accepted', reason: expect.stringContaining('re-run the merge-gate check') });
    expect(decideSetLabel({ to: 'clear-human', currentLabels: accepted, testGamingHold: true })).toMatchObject({ allowed: false, addLabel: '' });
    for (const to of ['accepted', 'changes', 'restamp']) {
      expect(decideSetLabel({ to, currentLabels: accepted, testGamingHold: true })).toEqual(decideSetLabel({ to, currentLabels: accepted }));
    }
  });
});
