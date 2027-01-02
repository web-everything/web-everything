// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  changeKind, judgeChange, resolveReviewAfterMerge, loadReviewAfterMerge, readRequestFacts, GITHUB_FILE_LIMIT, REVIEW_OWED_AFTER_MERGE,
  markReviewOwed, REVIEW_OWED_LABEL,
} from '../change-kind.mjs';
import { hasUnclearedReviewLabel } from '../review-escalation.mjs';
import { scoreEscalation, decideReviewGate } from '../review-escalation.mjs';
import { evaluatePrGates } from '../merge-gate-ci.mjs';
import { resolveProducerReviewLabel, laneChangeKindInput } from '../../pr-land.mjs';
import { deferCandidacyHoldsOnPrEvent } from '../merge-gate-hold-class.mjs';
import { buildMergeTraceReason } from '../../merge-ai-prs.mjs';
import { GUARD_FLOOR } from '../protected-path-floor.mjs';
import { matchesSome } from '../audit-path.mjs';

const WE = 'web-everything/web-everything';
const PLAIN = ['src/css/card.css'];
const facts = (over = {}) => ({ repo: WE, paths: PLAIN, complete: true, owner: 'ours', body: 'A change.', labels: [], ...over });
const big = () => scoreEscalation({ changedFiles: PLAIN, diffLines: 900, dismissedFindings: 1, crossRepo: true, diffHunks: '' });

describe('changeKind', () => {
  it('a plain change of our own is kind A', () => {
    expect(changeKind(facts()).kind).toBe('A');
    expect(changeKind(facts({ repo: 'Web-Everything/Web-Everything' })).kind).toBe('A');
  });

  it.each([
    ['a listed file', { paths: ['scripts/pr-land.mjs'] }],
    ['the old name of a renamed file', { paths: ['src/css/card.css', '.github/workflows/ci.yml'] }],
    ['a file list that is not complete', { complete: false }],
    ['no file list', { paths: undefined }],
    ['a list at the GitHub limit', { paths: Array.from({ length: GITHUB_FILE_LIMIT }, (_, i) => `src/css/${i}.css`) }],
    ['an unknown repository', { repo: 'someone/else' }],
    ['another author', { owner: 'not-ours' }],
    ['an unreadable author', { owner: 'unknown' }],
    ['an unreadable request text', { body: undefined }],
    ['a yes line', { body: 'text\ncould-let-somebody-in: yes\n' }],
    ['a named way in', { body: '- **could-let-somebody-in:** the token is printed' }],
    ['a yes in backticks', { body: '`could-let-somebody-in: yes`' }],
    ['only the name in backticks', { body: '`could-let-somebody-in`: yes, the token is printed' }],
    ['a numbered yes', { body: '1. could-let-somebody-in: yes' }],
    ['a yes as a heading', { body: '## could-let-somebody-in: yes' }],
    ['a ticked box', { body: '- [x] could-let-somebody-in: yes' }],
    ['a ticked box without an answer', { body: '- [x] could-let-somebody-in' }],
    ['a table row', { body: '| could-let-somebody-in | yes |' }],
    ['a no that is asked', { body: 'could-let-somebody-in: no? yes' }],
    ['a no that goes on', { body: 'could-let-somebody-in: no idea' }],
    ['a no and then a yes', { body: 'could-let-somebody-in: no, or rather yes' }],
    ['a no line before a yes line', { body: 'could-let-somebody-in: no\r\ncould-let-somebody-in: yes\r\n' }],
    ['other dashes', { body: 'could\u2011let\u2011somebody\u2011in: yes' }],
    ['the setting that turns this on', { paths: ['scripts/settings/merge-gate.json'] }],
    ['the file above that setting', { paths: ['scripts/lib/delivery-platform-preferences.json'] }],
    ['the label a review sets on a yes', { labels: ['ready-to-merge', 'could-let-somebody-in'] }],
    ['that label as the repository returns it', { labels: [{ name: 'Could-Let-Somebody-In' }] }],
    ['labels that are not there', { labels: undefined }],
    ['a label with no name', { labels: [{}] }],
  ])('is kind B for %s', (_, over) => {
    expect(changeKind(facts(over)).kind).toBe('B');
  });

  it('a missing line or a "no" line does not make it B', () => {
    for (const body of ['could-let-somebody-in: no, styles only', '- **could-let-somebody-in:** no', '`could-let-somebody-in: no`',
      'text\r\ncould-let-somebody-in: No.\r\n\r\nmore', 'could-let-somebody-in: no (styles)',
      'could-let-somebody-in: no\n \t\nA separate paragraph.']) {
      expect(changeKind(facts({ body })).kind, body).toBe('A');
    }
    expect(changeKind(facts({ body: '' })).kind).toBe('A');
  });

  it.each([
    'no, unless the token is printed', 'no - but it changes who can read', 'no, except the admin page', 'no, not sure',
    'no (maybe)', 'no, I think', 'no. Only if the flag stays off', 'no, probably', 'no, cannot tell', 'no, should be fine',
    'no, safe?', 'no \u2014 unclear', 'no, not checked', 'no, don\u2019t know',
    'no, as long as the flag stays off', 'no, provided the flag stays off', 'no, until the flag is on',
    'no, only when the flag is on', 'no, once the key is rotated', 'no, hopefully', 'no, I guess',
    'no, not tested', 'no, pending a check', 'no, not really', 'no; actually it can',
    'no, the token stays inside\nunless the flag is on',
    'no\r\nprovided the flag stays off', 'no\ronce the key is rotated', 'no\u2028hopefully',
    'no, styles only\nexcept the admin page', 'no, styles only; actually it can',
    'no, a reason that has not been admitted',
    'No.\r\nmore', 'no\u2029pending a check', 'no\n> unless the flag is on',
    'no`\nunless the flag is on', 'no, styles only\n\tactually it can', 'no, styles only\u200b',
  ])('a no that is not clear is kind B: "%s"', (answer) => {
    expect(changeKind(facts({ body: `could-let-somebody-in: ${answer}` })).kind).toBe('B');
  });

  it('reads the author and the text from the request record', () => {
    const gh = vi.fn(() => ({ user: { type: 'User', id: 1 }, head: { repo: { full_name: 'x/y' } }, base: { repo: { full_name: WE } }, body: null }));
    expect(readRequestFacts({ slug: WE, num: 5, gh })).toEqual({ owner: 'not-ours', body: '', labels: undefined });
    expect(readRequestFacts({ slug: WE, num: 5, gh: () => ({ body: 'x', labels: [{ name: 'a' }] }) }).labels).toEqual([{ name: 'a' }]);
    expect(gh).toHaveBeenCalledWith(['api', `repos/${WE}/pulls/5`]);
  });
});

describe('judgeChange', () => {
  const judge = (mode, score, over) => judgeChange({ mode, score, num: 7, readFacts: () => facts(over) });

  it('on drops exactly the agent-clearable reasons of a kind-A change', () => {
    const score = big();
    const out = judge('on', score);
    expect(score.escalate).toBe(true);
    expect(out.score.escalate).toBe(false);
    expect(out.score.reasons).toEqual([]);
    expect(out.reviewOwed).toBe(true);
    expect(out.line).toContain('#7 kind A');
    expect(decideReviewGate({ ...out.score, labels: [] }).action).toBe('merge');
  });

  it('on leaves a kind-B change as it is', () => {
    const score = big();
    const out = judge('on', score, { paths: ['scripts/pr-land.mjs'] });
    expect(out.score).toBe(score);
    expect(out.reviewOwed).toBe(false);
  });

  it('report decides as today and says what would have happened', () => {
    const score = big();
    const out = judge('report', score);
    expect(out.score).toBe(score);
    expect(out.reviewOwed).toBe(false);
    expect(out.line).toMatch(/^change-kind \(report\): #7 kind A .*would drop size, dismissed-findings.*no review before the merge$/);
  });

  it('off reads nothing and writes nothing', () => {
    const readFacts = vi.fn();
    const score = big();
    expect(judgeChange({ mode: 'off', score, readFacts })).toMatchObject({ score, line: null, reviewOwed: false });
    expect(readFacts).not.toHaveBeenCalled();
  });

  it('a read that fails is kind B', () => {
    const score = big();
    const out = judgeChange({ mode: 'on', score, readFacts: () => { throw new Error('no'); } });
    expect(out.kind).toBe('B');
    expect(out.score).toBe(score);
  });

  it.each(['gate-derivation (a.mjs) — x', 'basis un-narrowed (merge-base unresolved) — x', 'some other reason'])('keeps the reason "%s"', (reason) => {
    const out = judge('on', { escalate: true, humanRequired: false, reasons: ['size (900 ≥ 400 changed lines)', reason] });
    expect(out.score).toMatchObject({ escalate: true, reasons: [reason] });
  });

  it.each(['gate-self', 'statute', 'permission-change', 'worker disclosed a rule deviation'])('a %s hold keeps every reason', (name) => {
    const score = { escalate: true, humanRequired: true, reasons: [`blast-radius (x)`, `${name} (x)`] };
    expect(judge('on', score).score).toBe(score);
    expect(decideReviewGate({ ...score, labels: [] })).toMatchObject({ action: 'park', humanRequired: true });
  });

  it.each([
    ['review:human', 'park'], ['review:pending', 'park'], ['review:changes', 'wait-author'],
  ])('the label %s still holds', (label, action) => {
    const out = judge('on', big());
    expect(decideReviewGate({ ...out.score, labels: [label] }).action).toBe(action);
  });
});

describe('the setting', () => {
  it('is report by standard and off for any bad layer', () => {
    expect(resolveReviewAfterMerge().value).toBe('report');
    expect(resolveReviewAfterMerge({ repo: 'on' }).value).toBe('on');
    expect(resolveReviewAfterMerge({ repo: 'yes' }).value).toBe('off');
    expect(resolveReviewAfterMerge({ repo: null }).value).toBe('off');
    expect(resolveReviewAfterMerge({ repo: 'on', env: 'maybe' }).value).toBe('off');
    expect(resolveReviewAfterMerge({ repo: 'on', readErrors: ['x'] }).value).toBe('off');
    expect(loadReviewAfterMerge({ env: {}, readFile: () => '{', readDeclared: () => ({ settings: {} }) }).value).toBe('off');
    expect(loadReviewAfterMerge({ env: {}, readDeclared: () => { throw new Error('x'); } }).value).toBe('off');
  });

  it('the variable cannot turn the rule on', () => {
    expect(loadReviewAfterMerge({ env: { MERGE_GATE_REVIEW_AFTER_MERGE: 'on' } }).value).toBe('off');
    expect(loadReviewAfterMerge({ env: { MERGE_GATE_REVIEW_AFTER_MERGE: 'off' } }).value).toBe('off');
    expect(loadReviewAfterMerge({ env: { MERGE_GATE_REVIEW_AFTER_MERGE: 'report' } }).value).toBe('report');
  });

  it('on real files: a settings file gives on; a key written twice or an unreadable file gives off', () => {
    const root = mkdtempSync(join(tmpdir(), 'change-kind-'));
    try {
      const once = '{"mergeGate":{"reviewAfterMerge":"on"}}';
      const twice = '{"mergeGate":{"reviewAfterMerge":"off","reviewAfterMerge":"on"}}';
      let n = 0;
      const read = ({ repo = once, platform = '{}' }) => {
        const dir = join(root, `${++n}`);
        mkdirSync(join(dir, 'settings'), { recursive: true });
        // A null text stands for a file that cannot be read: a folder in its place.
        const put = (path, text) => (text === null ? mkdirSync(path) : writeFileSync(path, text));
        put(join(dir, 'settings', 'merge-gate.json'), repo);
        put(join(dir, 'platform.json'), platform);
        return loadReviewAfterMerge({ env: {}, platformPath: join(dir, 'platform.json'), settingsAt: { dir: join(dir, 'settings'), legacyPath: join(dir, 'none.json') } }).value;
      };
      expect(read({})).toBe('on');
      const noObject = ['null', '[]', '7', '"on"'];
      for (const over of [{ repo: twice }, { platform: twice }, { repo: null }, { platform: null }, { repo: '{' }, { platform: '{' },
        ...noObject.map((platform) => ({ platform })), ...noObject.map((repo) => ({ repo }))]) {
        expect(read(over), JSON.stringify(over)).toBe('off');
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a settings reader that answers with no object gives off', () => {
    for (const settings of [null, [], 7]) {
      expect(loadReviewAfterMerge({ env: {}, readFile: () => '{"mergeGate":{"reviewAfterMerge":"on"}}', readDeclared: () => ({ settings, errors: [] }) }).value).toBe('off');
    }
  });

  it('this repository is on report', () => {
    expect(loadReviewAfterMerge({ env: {} })).toEqual({ value: 'report', source: 'repo' });
  });
});

// A made-up PR whose only escalation reason is its size.
const gateFacts = ({ labels = ['ready-to-merge'], author = { __typename: 'Bot', databaseId: 0 }, ...over } = {}) => ({
  repo: WE, num: 9,
  pr: { number: 9, title: 'x', body: 'A change.', labels: labels.map((name) => ({ name })), commits: [], headRefName: 'lane/x',
    headRefOid: 'a'.repeat(40), baseRefName: 'main', isCrossRepository: false, author,
    statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] },
  defaultBranch: 'main', pinnedHead: { sha: 'a'.repeat(40) }, gatePaths: { files: PLAIN }, manifest: { live: null },
  netSignals: { scored: true, changedFiles: PLAIN, humanBasisFiles: PLAIN, diffLines: 900, cumulativeDiffLines: 900, diffHunks: '', basisNarrowed: true,
    netDiffText: { text: '', scored: true, rev: 'a'.repeat(40) } },
  redTeamCheck: { ok: true, reason: 'ok' }, redMain: { source: 'x' }, duplicateIds: { main: [] }, ledger: { authority: 'labels' },
  bodyHistory: { bodies: ['A change.'], complete: true }, ...over,
});

describe('the merge gate', async () => {
  const { OUR_ACCOUNTS } = await import('../github-app-identity.mjs');
  const ours = { __typename: OUR_ACCOUNTS[0].type, databaseId: OUR_ACCOUNTS[0].id };
  const run = (mode, over = {}, mergeEvent = 'pull_request') => {
    const lines = [];
    const res = evaluatePrGates(gateFacts({ author: ours, ...over }), { mergeEvent, policy: { strategy: 'github-merge-queue' }, reviewAfterMerge: { value: mode }, write: (l) => lines.push(l) });
    return { res, lines: lines.join(''), status: (id) => res.results.find((r) => r.id === id).status };
  };

  it('on passes a kind-A change on green checks and notes the owed review', () => {
    const out = run('on');
    expect(out.status('review-acceptance')).toBe('pass');
    expect(out.lines).toContain(REVIEW_OWED_AFTER_MERGE);
  });

  it.each(['no, provided the flag stays off', 'no, styles only\nunless the flag is on'])
    ('on retains review before merging a qualified answer: %s', answer => {
      const pr = { ...gateFacts().pr, author: ours, body: `could-let-somebody-in: ${answer}` };
      const out = run('on', { pr });
      expect(out.status('review-acceptance')).toBe('hold');
      expect(out.lines).toContain('kind B');
      expect(out.lines).not.toContain(REVIEW_OWED_AFTER_MERGE);
    });

  it.each(['merge_group', null])('on, in a run that is the last before a merge (%s), the owed review has to stand on the request', (event) => {
    const review = (labels) => run('on', { labels: ['ready-to-merge', ...labels] }, event).res.results.find((r) => r.id === 'review-acceptance');
    expect(review([])).toMatchObject({ status: 'hold', reason: expect.stringContaining(REVIEW_OWED_LABEL) });
    expect(review([REVIEW_OWED_LABEL]).status).toBe('pass');
  });

  // The run on the request itself, per merge strategy: only the queue has a later run that looks again.
  it.each([
    ['github-merge-queue', undefined, true],
    ['drain-direct', undefined, false],
    ['drain-direct', { 'review-acceptance': 'drain' }, false],
    ['something-new', undefined, false],
    [undefined, undefined, false],
  ])('on, on a request\'s own run, strategy %s (placement %o) lets an unmarked owed review pass: %s', (strategy, gatePlacement, passes) => {
    const lines = [];
    const res = evaluatePrGates(gateFacts({ author: ours }), { mergeEvent: 'pull_request', policy: strategy ? { strategy, gatePlacement } : null,
      reviewAfterMerge: { value: 'on' }, write: (l) => lines.push(l) });
    const deferred = deferCandidacyHoldsOnPrEvent(res, { mergeEvent: 'pull_request', setting: 'on' });
    const row = deferred.results.find((r) => r.id === 'review-acceptance');
    expect(row.status).toBe(passes ? 'pass' : 'fail-closed');
    const marked = evaluatePrGates(gateFacts({ author: ours, labels: ['ready-to-merge', REVIEW_OWED_LABEL] }), { mergeEvent: 'pull_request',
      policy: strategy ? { strategy, gatePlacement } : null, reviewAfterMerge: { value: 'on' }, write: () => {} });
    expect(['pass', 'skipped-by-policy']).toContain(marked.results.find((r) => r.id === 'review-acceptance').status);
  });

  // The pinned change list (`--no-renames`) is what the rule reads, not the shorter scoring list.
  it('a sensitive file among ordinary ones in the pinned change list is kind B', () => {
    const out = run('on', { gatePaths: { files: ['src/css/card.css', 'package.json', 'src/css/other.css'] } });
    expect(out.lines).toContain('kind B — keys and secrets: package.json');
    expect(out.status('review-acceptance')).toBe('hold');
  });

  it('a pinned change list that is at the most GitHub lists is kind B', () => {
    const out = run('on', { gatePaths: { files: Array.from({ length: GITHUB_FILE_LIMIT }, (_, i) => `src/css/${i}.css`) } });
    expect(out.lines).toContain('kind B — file list at the limit GitHub returns');
    expect(out.lines).not.toContain(REVIEW_OWED_AFTER_MERGE);
  });

  // The change-list check ahead of the kind stops this one first.
  it('a partial pinned list that carries an error owes nothing and does not pass', () => {
    const out = run('on', { gatePaths: { files: PLAIN, error: 'cut off' } });
    expect(out.status('review-acceptance')).toBe('fail-closed');
    expect(out.lines).not.toContain(REVIEW_OWED_AFTER_MERGE);
  });

  it('an accepted change owes no review after the merge', () => {
    expect(run('on', { labels: ['ready-to-merge', 'review:accepted'] }).lines).not.toContain(REVIEW_OWED_AFTER_MERGE);
    const text = readFileSync(new URL('../../merge-ai-prs.mjs', import.meta.url), 'utf8');
    expect(text).toContain('judged.reviewOwed && !hasReviewLabel(v.prLabels, REVIEW_LABELS.accepted)');
  });

  it('report holds as today and writes the line', () => {
    const out = run('report');
    expect(out.status('review-acceptance')).toBe('hold');
    expect(out.lines).toContain('change-kind (report): #9 kind A');
  });

  it('off holds as today and writes no line', () => {
    const out = run('off');
    expect(out.status('review-acceptance')).toBe('hold');
    expect(out.lines).not.toContain('change-kind');
  });

  it('the command line passes the resolved setting in', () => {
    const text = readFileSync(new URL('../../merge-gate-check.mjs', import.meta.url), 'utf8');
    expect(text).toContain('const reviewAfterMerge = loadReviewAfterMerge();');
    expect(text).toContain('redTeamInQueue, reviewAfterMerge })');
  });

  it('a request a review labelled could-let-somebody-in holds as today', () => {
    const out = run('on', { labels: ['ready-to-merge', 'could-let-somebody-in'] });
    expect(out.status('review-acceptance')).toBe('hold');
    expect(out.lines).toContain('kind B');
    expect(out.lines).not.toContain(REVIEW_OWED_AFTER_MERGE);
  });

  it('another author holds as today', () => {
    expect(run('on', { author: { __typename: 'User', databaseId: 1 } }).status('review-acceptance')).toBe('hold');
  });

  it('a file list that cannot be read holds as today', () => {
    expect(run('on', { gatePaths: { error: 'x' } }).res.ok).toBe(false);
  });

  // Each hold is read with the review itself passing, so the hold is its own.
  it.each([
    ['a red team that is owed or broke it', { redTeamCheck: { ok: false, reason: 'broken' } }, 'red-team'],
    ['review:changes', { labels: ['ready-to-merge', 'review:changes'] }, 'review-hold-labels'],
    ['review:human', { labels: ['ready-to-merge', 'review:human'] }, 'review-hold-labels'],
    ['suspected test gaming', { netSignals: { ...gateFacts().netSignals, netDiffText: { scored: true,
      text: 'diff --git a/a.test.mjs b/a.test.mjs\n--- a/a.test.mjs\n+++ b/a.test.mjs\n@@ -1 +1 @@\n-it("x", f)\n+it.skip("x", f)\n' } } }, 'test-gaming'],
  ])('on still holds for %s', (_, over, id) => {
    const out = run('on', over);
    expect(out.status(id)).toBe('hold');
    expect(out.res.ok).toBe(false);
  });

  it('a red required check, a draft and a conflict still hold in the merge service', async () => {
    const { classifyPr } = await import('../../merge-ai-prs.mjs');
    const pr = { ...gateFacts().pr, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' };
    for (const over of [{ statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] }, { statusCheckRollup: [] },
      { isDraft: true }, { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }]) {
      expect(classifyPr({ ...pr, ...over }, { requiredCheck: 'test' }).decision).not.toBe('merge');
    }
  });
});

describe('the producer', async () => {
  const { OUR_ACCOUNTS } = await import('../github-app-identity.mjs');
  const base = { changedFiles: PLAIN, diffLines: 900, netDiffScored: true, diffHunks: '' };
  const withMode = (mode, over) => resolveProducerReviewLabel({ ...base, changeKindInput: { mode, num: 3, readFacts: () => facts(over) } });

  const sized = (status) => resolveProducerReviewLabel({ ...base, diffLines: 1, sizeAdmission: { status }, changeKindInput: { mode: 'on', readFacts: () => facts() } }).label;

  it('on opens a kind-A change with no review label, also when it is over the size limit', () => {
    expect(withMode('on').label).toBe(null);
    expect(sized('over')).toBe(null);
  });

  it('on keeps the pending label when the size is unknown', () => {
    expect(sized('unknown')).toBe('review:pending');
  });

  it('report and a kind-B change keep today\'s label', () => {
    expect(withMode('report').label).toBe('review:pending');
    expect(withMode('report').changeKindLine).toContain('#3 kind A');
    expect(withMode('on', { body: 'could-let-somebody-in: yes' }).label).toBe('review:pending');
  });

  // The input `runCli` builds: the file list comes from git at the lane's head.
  const laneLabel = (git) => resolveProducerReviewLabel({ ...base, changeKindInput: laneChangeKindInput({
    mode: 'on', num: 3, slug: WE, headSha: 'a'.repeat(40), base: 'main', cwd: '/x',
    exec: (_, args) => (args[0] === 'diff' ? git() : 'b'.repeat(40)),
    gh: () => ({ user: { type: OUR_ACCOUNTS[0].type, id: OUR_ACCOUNTS[0].id }, head: { repo: { full_name: WE } }, base: { repo: { full_name: WE } }, body: 'A change.', labels: [] }),
  }) });

  it('the lane\'s real change list reaches the rule', () => {
    const plain = laneLabel(() => 'src/css/card.css\0');
    expect(plain.changeKindLine).toContain('kind A');
    const mixed = laneLabel(() => 'src/css/card.css\0package.json\0src/css/other.css\0');
    expect(mixed.changeKindLine).toContain('kind B — keys and secrets: package.json');
    expect(mixed.label).toBe('review:pending');
    const unread = laneLabel(() => { throw new Error('diff cut off'); });
    expect(unread.changeKindLine).toContain('kind B — file list missing or cut off');
    expect(unread.label).toBe('review:pending');
  });

  it('an unread diff still asks for a person', () => {
    expect(resolveProducerReviewLabel({ ...base, netDiffScored: false, changeKindInput: { mode: 'on', readFacts: () => facts() } }).label).toBe('review:human');
  });
});

describe('credentials a change adds', async () => {
  const { introducedCredentials } = await import('../secret-scrub.mjs');
  // Made-up values, built from parts so that no credential shape stands in this file.
  const token = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0'].join('');
  const pem = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');

  it.each([
    ['in quotes with blanks', `const a = " ${token} ";`],
    ['after a lowercase name', `deploy_token=${token}`],
    ['over several lines', `${pem}\nQUJD\n`],
    ['cut short', token.slice(0, 22)],
  ])('is found %s, and the value is not given back', (_, text) => {
    const hits = introducedCredentials(text);
    expect(hits.length).toBe(1);
    expect(JSON.stringify(hits)).not.toContain(token.slice(4, 14));
    expect(Object.keys(hits[0])).toEqual(['pattern', 'line']);
  });

  const [end, body] = [['-----END ', 'PRIVATE KEY-----'].join(''), 'QUJD'.repeat(16)];
  it.each([
    ['a whole block', text => `${pem}\n${text}\n${end}`],
    ['a block cut short', text => `${pem}\n${text}\n`],
    ['a block cut short beyond 8 KiB', text => `${pem}\n${(body + '\n').repeat(200)}${text}\n`],
    ['an escaped block cut short beyond 8 KiB', text => `const k = "${pem}\\n${(body + '\\n').repeat(200)}${text}\\n";`],
    ['a block in one string', text => `const k = "${pem}\\n${text}\\n${end}";`],
  ])('another body under a header the base already holds is new: %s', (_, block) => {
    expect(introducedCredentials(block(body), block(body))).toEqual([]);
    expect(introducedCredentials(`${block(body)}\nmore words`, block(body))).toEqual([]);
    expect(introducedCredentials(block('REVG'.repeat(16)), block(body))).toMatchObject([{ line: 1 }]);
    expect(introducedCredentials(block(body), pem)).toMatchObject([{ line: 1 }]);
  });
  // Every shape: the part that is secret, another one in the same place, is a new value.
  it.each([
    ['sk', value => `sk-${value}`], ['ghp', value => `ghp_${value}`], ['github pat', value => ['github', '_pat_', value].join('')],
    ['slack', value => ['xox', 'b-', value].join('')], ['url', value => ['https://app:', value, '@example.com/x'].join('')],
  ])('another value of the same shape is new: %s', (_, write) => {
    const [one, two] = ['a1B2c3D4'.repeat(6), 'z9Y8x7W6'.repeat(6)].map(write);
    expect(introducedCredentials(one, one)).toEqual([]);
    expect(introducedCredentials(two, one).length).toBeGreaterThan(0);
  });

  it('a value the base already holds is not new; a copy of it is', () => {
    expect(introducedCredentials(`a ${token}`, `b ${token}`)).toEqual([]);
    expect(introducedCredentials(`a ${token}\n${token}`, `b ${token}`)).toMatchObject([{ line: 2 }]);
  });

  it('code that only builds one is not a value', () => {
    expect(introducedCredentials('`https://x-access-token:${token}@github.com/o/r`; const token = await getToken();')).toEqual([]);
    expect(introducedCredentials('`postgres://${user}:${env.PASS}${suffix()}@db.example/x`')).toEqual([]);
  });

  const word = ['hunter', '2hunter2'].join('');
  it.each([
    ['workflow user', '${{ secrets.DB_USER }}', word],
    ['workflow suffix', 'app', `${word}\${{ secrets.S }}`],
    ['workflow prefix', 'app', `\${{ secrets.S }}${word}`],
    ['workflow default', 'app', `\${{ secrets.PW || '${word}' }}`],
    ['object argument', 'app', `\${env('P', { d: '${word}' })}`],
    ['lone quote in regex', 'app', `\${pw.replace(/'/g, '') || '${word}'}`, [2, 3]],
    ['brace in regex', 'app', `\${pw.replace(/}/g, '') || '${word}'}`, [2, 3]],
    ['brace in comment', 'app', `\${pw /* } */ || '${word}'}`, [2, 3]],
    ['unfinished nested expression', '${{ secrets.USER ', word, [2, 3]],
    ['unfinished quoted expression', 'app', `\${pw || '${word}`, [2, 3]],
  ])('refuses a template URL with %s', (_, user, password, lines = [3]) => {
    const url = [`postgres://${user}`, `${password}@db.example/x`].join(':');
    expect(introducedCredentials(url)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(url, url)).toEqual([]);
    // An unreadable occurrence includes the text around it in its baseline value, so neither of the two is the known one.
    expect(introducedCredentials(`prefix\n${url}\n${url}`, url)).toEqual(lines.map((line) => ({ pattern: 'url-inline-cred', line })));
  });

  it.each([
    ['multiline comment with an apostrophe', 'app', `\${\n// the password, don't log it\npw || '${word}'\n}`],
    ['multiline regex with a quote', 'app', `\${\npw.replace(/'/g, '') || '${word}'\n}`],
    ['multiline regex with a brace', 'app', `\${\npw.replace(/}/g, '') || '${word}'\n}`],
    ['early at sign in the user expression', "${u.replace(/'/g, '').split('@')[0]}", word],
    ['default after an early at sign', 'app', `\${pw.replace(/'/g, '').split('@')[0] || '${word}'}`],
  ])('fails closed for an unreadable login: %s', (_, user, password) => {
    const url = [`postgres://${user}`, `${password}@db.example/x`].join(':');
    expect(introducedCredentials(url)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(url, url)).toEqual([]);
    expect(introducedCredentials(url, url.replace(word, 'previous-example-value')))
      .toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(JSON.stringify(introducedCredentials(url))).not.toContain(word);
  });

  it.each(['\n', '\r', '\r\n', '\u2028', '\u2029'])('keeps an uncertain range across line separator %j', newline => {
    const password = `\${${newline}// don't log${newline}pw || '${word}'${newline}}`;
    const url = ['postgres://app', `${password}@db.example/x`].join(':');
    expect(introducedCredentials(url)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
  });

  it.each([
    ['a word behind a placeholder', '${token}'],
    ['a word behind another word', 'first'],
    ['a word behind two signs', '${token}@${part}'],
    ['a word behind a leading sign', ''],
  ])('reads a login up to the last @ of the address: %s', (_, before) => {
    const url = (word) => [`https://${'app'}`, `${before}@${word}@db.example/x`].join(':');
    const word = 'made-up-example-value';
    expect(introducedCredentials(url(word), url(word))).toEqual([]);
    expect(introducedCredentials(url(word), url('another-example-value'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(url(word), ['https://app', `${before}@db.example/x`].join(':')).length).toBe(1);
    // A name that holds an @ itself.
    expect(introducedCredentials(['https://name@place', `${word}@db.example/x`].join(':'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    // An @ that belongs to the text after the address is no part of it.
    for (const after of ['?m=a@b', '#a@b', "', 'c@d'", ' a@b', '`, c@d']) {
      expect(introducedCredentials(['https://app', '${token}@db.example' + after].join(':')), after).toEqual([]);
    }
  });

  it('reports an unfinished expression even without a recognizable login delimiter', () => {
    const text = [['https://$', '{'].join(''), 'next: @x'].join('\n');
    expect(introducedCredentials(text)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
  });

  it.each(['', ' ', '\t', '\n', '\r\n', '\u2028', '\u00a0'])('allows pure workflow placeholders with whitespace %j', space => {
    const user = `\${{${space}secrets.USER${space}}}`;
    const password = `\${{${space}secrets.PW${space}}}\${ suffix() }`;
    expect(introducedCredentials([`postgres://${user}`, `${password}@db.example/x`].join(':'))).toEqual([]);
  });

  it('preserves username-only URLs, empty passwords, and quoted at signs in user expressions', () => {
    expect(introducedCredentials('postgres://${user}@db.example/x')).toEqual([]);
    expect(introducedCredentials('postgres://app:@db.example/x')).toEqual([]);
    expect(introducedCredentials("postgres://${user || 'name@example'}:${token}@db.example/x")).toEqual([]);
    expect(introducedCredentials('https://${host}/docs contact name@example.test')).toEqual([]);
  });

  it.each([
    ['a path after a default, and a tag further down', ["const u = `https://${host ?? 'x'}/a`;", '/**', ' * @param u'].join('\n')],
    ['a path after a default, and an address on the line', "`https://${host ?? 'x'}:${port || 1}/a` name@example.test"],
    ['a quoted default before a path', "see http://${h || 'local'}:80/x and {b} @c"],
    ['a slash inside the expression', "`https://${a.split('/')[0]}:80/x/${name}/` @scope"],
  ])('an address with no login is none: %s', (_, text) => {
    expect(introducedCredentials(text)).toEqual([]);
  });

  describe.each(["'", '"', '`', '<', '>'])('a password with an at sign and then %s', (sign) => {
    const login = (user, password) => `DB=${['postgres', '://'].join('')}${user}:${password}@db.example/x`;
    it.each([
      ['swapped', login('app', `p@o${sign}${word}`), login('app', `p@o${sign}ld`)],
      ['beside a placeholder', login('app', `\${x}@${sign}${word}`), ''],
      ['at its start', login('app', `@${sign}${word}`), ''],
      ['after a user with a server', login('user@server', `${sign}${word}`), ''],
    ])('is a value: %s', (_, now, before) => {
      expect(introducedCredentials(now, before)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    });
  });

  it.each([["'", "'"], ['"', '"'], ['`', '`'], ['<', '>']])('ends an address between %s and %s there', (open, close) => {
    const text = `[${open}${['postgres', '://'].join('')}user@db.example${close},{a:1,b:${open}x@y${close}}]`;
    expect(introducedCredentials(text)).toEqual([]);
  });

  describe.each([
    ['bare', text => `DB=${text}`],
    ['JSON', text => JSON.stringify({ u: text })],
    ['single-quoted JS', text => `const u = '${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}';`],
    ['template JS', text => '`' + text.replaceAll('\\', '\\\\').replaceAll('`', '\\`') + '`'],
    ['YAML doubled quote', text => `u: '${text.replaceAll("'", "''")}'`],
    ['shell double-quoted segment', text => "DB='" + text.replaceAll("'", "'\"'\"'") + "'"],
    ['shell escaped quote segment', text => "DB='" + text.replaceAll("'", "'\\''") + "'"],
  ])('password quote representations: %s', (_, write) => {
    it.each(["'", '"', '`', '<', '>'])('reads the whole password containing %s', sign => {
      const login = (password, user = 'app') => write(['postgres', '://', user, ':', password, '@db.example/x'].join(''));
      for (const prefix of ['p@o', '${x}@', '@']) {
        const now = login(`${prefix}${sign}${word}`);
        expect(introducedCredentials(now)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
        expect(introducedCredentials(now, login(`${prefix}${sign}old`))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
        expect(introducedCredentials(now, now)).toEqual([]);
      }
      expect(introducedCredentials(login(`${sign}${word}`, 'user@server'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    });
  });

  it.each([
    ['JSON', '"', text => JSON.stringify({ u: text })],
    ['single-quoted JS', "'", text => "'" + text.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'"],
    ['template JS', '`', text => '`' + text.replaceAll('\\', '\\\\').replaceAll('`', '\\`') + '`'],
    ['YAML', "'", text => "'" + text.replaceAll("'", "''") + "'"],
    ['shell double-quoted segment', "'", text => "'" + text.replaceAll("'", "'\"'\"'") + "'"],
    ['shell escaped quote segment', "'", text => "'" + text.replaceAll("'", "'\\''") + "'"],
  ])('preserves a backslash before a password quote written as %s', (_, sign, write) => {
    const login = value => write(['postgres', '://app:${x}@', '\\', sign, value, '@db/x'].join(''));
    expect(introducedCredentials(login(word))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(login(word), login('old'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(login(word), login(word))).toEqual([]);
  });

  it.each([0, 1, 2, 3])('recognizes an opening quote after %s backslashes', count => {
    const login = value => '\\'.repeat(count) + '"' + ['postgres', '://app:${x}@', count % 2 ? '"' : '\\"', value, '@db/x"'].join('');
    expect(introducedCredentials(login(word), login('old'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
  });

  it.each(['\\"', '""', "'\"'\"'", "'\\''"])('fails closed when the login limit cuts through quote spelling %s', spelling => {
    const quote = spelling.startsWith("'") ? "'" : '"';
    const login = value => quote + ['postgres', '://app:p@', 'x'.repeat(16376), spelling, value, '@db/x', quote].join('');
    expect(introducedCredentials(login(word), login('old'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(login(word), login(word))).toEqual([]);
  });

  it.each([
    ['unpaired angle bracket', '<a href=', '>'],
    ['unpaired double quote', '"see ', '"'],
    ['unpaired single quote', "'see ", "'"],
    ['unpaired backtick', '`see ', '`'],
    ['no delimiter', '', ''],
  ])('finds an address inside an expression after an outer login with %s', (_, before, after) => {
    const nested = password => ['postgres', '://a:', password, '@h'].join('');
    const outer = password => before + 'https://user@host' + after + '${f("' + nested(password) + '")}@y';
    for (const prefix of ['${x}@', 'p@']) {
      const now = outer(prefix + word);
      expect(introducedCredentials(now)).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
      expect(introducedCredentials(now, outer(prefix + 'old'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
      expect(introducedCredentials(now, now)).toEqual([]);
    }
  });

  it('seeded nesting never loses a hit from scanning each address separately', () => {
    let seed = 8407;
    const pick = values => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return values[seed % values.length];
    };
    for (let sample = 0; sample < 100; sample++) {
      const before = pick(['<a href=', '"see ', "'see ", '`see ', '']);
      const after = pick(['>', '<', '"', "'", '`', '']);
      const user = pick(['user', '${user}', 'user@server']);
      const prefix = pick(['${x}@', 'p@', '@']);
      const make = value => ['postgres', '://app:', prefix, value, '@db.example/x'].join('');
      const nest = address => before + 'https://' + user + '@host' + after + '${f("' + address + '")}@y';
      const [now, old] = [make(word), make('old')];
      expect(introducedCredentials(nest(now))).toEqual(introducedCredentials(now));
      expect(introducedCredentials(nest(now), nest(old))).toEqual(introducedCredentials(now, old));
    }
  });

  it('reads a long text of dots once', () => {
    const started = performance.now();
    for (const text of ['a.'.repeat(4000) + '://', ['ab', "://x:${'"].join('').repeat(2000)]) introducedCredentials(text);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('reports oversized unknown logins conservatively and still counts repeated occurrences', () => {
    const user = `\${{ secrets.USER ${' '.repeat(9000)}`;
    const url = [`postgres://${user}`, `${word}@db.example/x`].join(':');
    expect(introducedCredentials(url, url)).toEqual([]);
    // What is compared changes for both when a second occurrence is appended.
    expect(introducedCredentials(`${url}\n${url}`, url)).toEqual([1, 2].map((line) => ({ pattern: 'url-inline-cred', line })));
  });

  it.each([
    ['a placeholder user', ['postgres://${user}', `${word}@db.example/x`]],
    ['a placeholder after it', ['postgres://app', `${word}\${suffix}@db.example/x`]],
    ['a placeholder before it', ['postgres://app', `\${prefix}${word}@db.example/x`]],
    ['a shell default', ['postgres://app', `\${PW:-${word}}@db.example/x`]],
    ['a quoted default', ['postgres://app', `\${pw||'${word}'}@db.example/x`]],
    ['a spaced OR default', ['postgres://app', `\${pw || '${word}'}@db.example/x`]],
    ['a spaced nullish default', ['postgres://app', `\${pw ?? "${word}"}@db.example/x`]],
    ['a spaced ternary default', ['postgres://app', `\${ready ? pw : '${word}'}@db.example/x`]],
    ['slashes in a default', ['postgres://app', `\${pw || '${word}/part'}@db.example/x`]],
    ['a quoted brace in a default', ['postgres://app', `\${pw || '${word}} /part'}@db.example/x`]],
    ['a backtick default', ['postgres://app', `\${pw ?? \`${word}\`}@db.example/x`]],
    ['an escaped quote in a default', ['postgres://app', `\${pw || '${word}\\' /part'}@db.example/x`]],
    ['a spaced user expression', [['postgres', "://${user ?? 'app'}"].join(''), `${word}@db.example/x`]],
    ['a colon in the user expression', [['postgres', "://${ready ? user : 'app'}"].join(''), `${word}@db.example/x`]],
    ['concatenated placeholders and a literal', ['postgres://app', `\${ token }${word}\${ suffix() }@db.example/x`]],
    ['an unfinished placeholder', ['postgres://app', `\${${word}@db.example/x`]],
  ])('a written password is a value beside %s', (_, parts) => {
    expect(introducedCredentials(parts.join(':'))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
  });

  it.each([' ', '\t', '\n', '\r\n', '\u2028', '\u00a0'])('handles placeholder whitespace %j', space => {
    const url = password => ['postgres://app', `${password}@db.example/x`].join(':');
    expect(introducedCredentials(url(`\${${space}pw${space}||${space}'${word}'${space}}`)))
      .toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(introducedCredentials(url(`\${${space}token${space}}\${${space}suffix()${space}}`))).toEqual([]);
  });

  it('does not mistake a colon in the user placeholder for the password delimiter', () => {
    expect(introducedCredentials("postgres://${ready ? user : 'app'}:${ token }@db.example/x")).toEqual([]);
  });

  it('counts spaced defaults against the baseline without disclosing their value', () => {
    const url = ['postgres://app', `\${pw || '${word}'}@db.example/x`].join(':');
    expect(introducedCredentials(`prefix\n${url}`, url)).toEqual([]);
    expect(introducedCredentials(`prefix\n${url}\n${url}`, url)).toEqual([{ pattern: 'url-inline-cred', line: 3 }]);
  });

  const tail = 'A1b2C3d4E5f6G7h8I9j0';
  it.each([
    ['pem', [pem]], ['api-key-sk', ['sk', '-', tail]], ['api-key-sk', ['sk', '-ant-', 'api03-', tail]],
    ['api-key-sk', ['sk', '-ant-', 'admin-', tail]], ['api-key-sk', ['sk', '-proj-', tail]], ['api-key-sk', ['sk', '-svcacct-', tail]],
    ['github-token', ['ghs', '_', tail]], ['github-pat', ['github', '_pat_', tail, tail]], ['slack-token', ['xoxb', '-', '1234567890-', tail]],
    ['aws-key-id', ['AK', 'IA', 'ABCDEFGHIJKLMNOP']], ['google-api-key', ['AI', 'za', tail, tail]],
    ['jwt', ['eyJ', tail, '.eyJ', tail, '.', tail]],
  ])('knows the shape %s', (pattern, parts) => {
    expect(introducedCredentials(`const k = '${parts.join('')}';`).map((hit) => hit.pattern)).toContain(pattern);
  });

  it('the required standards check runs it over every changed file', () => {
    const text = readFileSync(new URL('../../check-standards.mjs', import.meta.url), 'utf8');
    expect(text).toContain('views.flatMap((view, index) => introducedCredentials(view, baseViews[index]))');
    const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
    expect(ci).toContain('needs.standards.result');
  });
});

describe('the owed review label', () => {
  const gh = (answer) => (args) => {
    if (args[0] === 'api') return answer();
    return '';
  };

  it('is true only when the repository answers with the label', () => {
    const calls = [];
    expect(markReviewOwed({ slug: WE, num: 5, gh: (args) => { calls.push(args); return args[0] === 'api' ? JSON.stringify([{ name: REVIEW_OWED_LABEL }]) : ''; } })).toBe(true);
    expect(calls.map((a) => a.slice(0, 2).join(' '))).toEqual(['label create', 'pr edit', `api repos/${WE}/issues/5/labels?per_page=100`]);
    for (const answer of [() => '[]', () => 'not json', () => { throw new Error('x'); }]) expect(markReviewOwed({ slug: WE, num: 5, gh: gh(answer) })).toBe(false);
    expect(markReviewOwed({ slug: undefined, num: 5, gh: gh(() => '[]') })).toBe(false);
  });

  it('is neither a hold nor an accept', () => {
    expect(REVIEW_OWED_LABEL.startsWith('review:')).toBe(false);
    expect(hasUnclearedReviewLabel([REVIEW_OWED_LABEL])).toBe(false);
    expect(decideReviewGate({ escalate: true, reasons: ['x'], labels: [REVIEW_OWED_LABEL] }).action).toBe('park');
    expect(decideReviewGate({ escalate: false, labels: [REVIEW_OWED_LABEL] }).action).toBe('merge');
  });
});

describe('the merge trace and the protected lists', () => {
  it('names the owed review in the trace', () => {
    expect(buildMergeTraceReason({ headSha: 'abc', reviewOwed: true })).toContain(REVIEW_OWED_AFTER_MERGE);
    expect(buildMergeTraceReason({ headSha: 'abc' })).not.toContain(REVIEW_OWED_AFTER_MERGE);
  });

  it('the merge service judges the kind after its own holds', () => {
    const text = readFileSync(new URL('../../merge-ai-prs.mjs', import.meta.url), 'utf8');
    expect(text.indexOf('judgeChange({')).toBeGreaterThan(text.indexOf('holdUnreviewableDiff(score, netDiffText);'));
    expect(text).toContain('v.reviewOwedAfterMerge = judged.reviewOwed');
  });

  it('the new files are on both lists', async () => {
    const critical = readFileSync(new URL('../critical-work.mjs', import.meta.url), 'utf8');
    for (const path of ['scripts/lib/change-kind.mjs', 'scripts/lib/__tests__/change-kind.test.mjs',
      'scripts/conveyor/reviews-owed.mjs', 'scripts/conveyor/__tests__/reviews-owed.test.mjs', 'scripts/__tests__/merge-ai-prs-owed-review.test.mjs']) {
      expect(matchesSome(path, GUARD_FLOOR), path).toBe(true);
      expect(critical).toContain(`'${path}'`);
    }
  });
});
