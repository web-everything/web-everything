import { usePolicyFixture } from '../soak/policy-fixture.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The tagger's observer is a separate IO consumer; this replay exercises its label provider.
vi.mock('../round-judge-shadow.mjs', () => ({ observeRoundCap: vi.fn() }));
// Review-core's unrelated seat schema computes checkout source digests at import time.
vi.mock('../../lib/seat-assessment.mjs', () => ({ SEAT_ANSWERS_SCHEMA: { type: 'object' } }));
vi.mock('../ci-heal-verdict-recheck.mjs', async original => ({
  ...await original(),
  resolveCiHealVerdictSettings: () => ({ recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }),
}));

const BOT = { login: 'web-everything' };
const H = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const LABELS = ['review:accepted', 'ready-to-merge', 'red-team:clear', 'review-round:7', 'status:sent-back-review'];
const REQUIRED = ['test', 'smoke', 'daemon-soak', 'soak-replay-gate'];
const at = hour => `2026-12-07T${hour}:00:00Z`;
const ADV = (outcome = 'changes', head = H) => ({ author: BOT,
  body: `**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${'0'.repeat(40)}..${head}\`` });

let statusLabels, escalation, tagReviewStatus, buildVerdictComment, isAcceptedAtHead, settings;
const ACC = (head = H) => ({ author: BOT, body: `✅ review — accepted\n${escalation.buildReviewedShaMarker(head)}` });
const pr = (comments, labels = LABELS, headRefOid = H) => ({
  number: 7526, headRefOid, baseRefName: 'main', mergeable: 'MERGEABLE', rowsComplete: true, rowsHead: headRefOid,
  labels: labels.map(name => ({ name })), comments,
  statusCheckRollup: REQUIRED.map(name => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })),
});
const derive = (comments, labels = LABELS, head = H, extra = {}) => statusLabels.derivePrStatusLabel({
  pr: { ...pr(comments, labels, head), ...extra }, humanAt: 99, requiredChecks: REQUIRED, settings,
});
// Missing exports must fail on behaviour in the red run, rather than preventing collection.
const supersedes = (comments, labels = LABELS, head = H) =>
  statusLabels.acceptSupersedesHeadAdvisory?.({ comments, labels, head }) ?? false;

describe('a trusted accept supersedes only an earlier advisory on the exact head', () => {
  // Load the real readers/producers only after configuration, processes, cwd and clock are fixture-owned.
  const policy = usePolicyFixture(new Date('2026-12-07T12:00:00Z'));
  beforeEach(async () => {
    vi.stubEnv('FIXER_ESCALATION_CONFIG', policy.file);
    statusLabels ??= await import('../pr-status-label.mjs');
    escalation ??= await import('../../lib/review-escalation.mjs');
    ({ tagReviewStatus } = await import('../review-status-tag.mjs'));
    ({ buildVerdictComment } = await import('../../review-set-label.mjs'));
    ({ isAcceptedAtHead } = await import('../../pr-land.mjs'));
    ({ PR_STATUS_SETTING_DEFAULTS: settings } = await import('../pr-status-settings.mjs'));
  }, 30000);

  it('#7526 replay: a later trusted accept at the head clears the stale changes advisory', () => {
    const comments = [ADV(), ACC()];
    expect(derive(comments)).toBe('ready-to-merge');
    expect(supersedes(comments)).toBe(true);
    expect(supersedes(comments, pr(comments).labels)).toBe(true);
  });

  it('audit: a trusted marker-only comment cannot clear an advisory beside stale review:accepted', () => {
    const comments = [ADV(), { author: BOT, body: escalation.buildReviewedShaMarker(H) }];
    expect(derive(comments)).toBe('sent-back-review');
    expect(supersedes(comments)).toBe(false);
  });

  it.each([
    ['blockquote', body => body.split('\n').map(line => `> ${line}`).join('\n')],
    ['code fence', body => `\`\`\`text\n${body}\n\`\`\``],
    ['inline code', body => `\`${body}\``],
  ])('audit: a trusted comment quoting an accept and its marker in %s cannot clear an advisory', (_name, quote) => {
    const comments = [ADV(), { author: BOT, body: `Earlier review, quoted for reference:\n\n${quote(ACC().body)}` }];
    expect(derive(comments)).toBe('sent-back-review');
    expect(supersedes(comments)).toBe(false);
  });

  it('audit: a trusted non-accept verdict with an exact-head marker cannot clear an advisory', () => {
    const body = buildVerdictComment({ to: 'changes', actor: 'fixture-reviewer', headSha: H });
    const comments = [ADV(), { author: BOT, body: `${body}\n\n${escalation.buildReviewedShaMarker(H)}` }];
    expect(derive(comments)).toBe('sent-back-review');
    expect(supersedes(comments)).toBe(false);
  });

  it('audit: a genuine trusted accept with an exact-head marker still clears an advisory', () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H });
    const comments = [ADV(), { author: BOT, body }];
    expect(derive(comments)).toBe('ready-to-merge');
    expect(supersedes(comments)).toBe(true);
  });

  it('P2: the tagger replaces the stale status and signals readiness through its provider', () => {
    const comments = [ADV(), ACC()];
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(),
      readLabels: vi.fn(() => { throw Error('labels must come from the fixture'); }),
      readPrState: vi.fn(() => { throw Error('PR must come from the fixture'); }) };
    const signalFix = vi.fn();
    const result = tagReviewStatus({ pr: 7526, repo: 'web-everything/web-everything', provider,
      agents: [], currentLabels: LABELS, prState: pr(comments), planRows: [],
      readFixClaim: () => null, requiredChecks: REQUIRED, prStatusSettings: settings,
      excuseMergeGate: subject => subject, signalFix,
      readRequiredChecks: () => { throw Error('checks must be injected'); },
      loadStatusSettings: () => { throw Error('settings must be injected'); },
    });
    expect(provider.setLabels.mock.calls).toEqual([['web-everything/web-everything', 7526,
      { add: 'status:ready-to-merge', remove: ['status:sent-back-review'] }]]);
    expect(result.prStatus).toBe('status:ready-to-merge');
    expect(signalFix.mock.calls).toEqual([[{ repo: 'web-everything/web-everything', pr: 7526, label: 'status:ready-to-merge' }]]);
    expect(provider.readLabels).not.toHaveBeenCalled();
    expect(provider.readPrState).not.toHaveBeenCalled();
  });

  it('P3: an accept supersedes an inconclusive advisory on the head', () => {
    expect(derive([ADV('inconclusive'), ACC()])).toBe('ready-to-merge');
  });

  it('P4: a superseding accept still waits for a pending red team', () => {
    expect(derive([ADV(), ACC()], [...LABELS, 'red-team:pending'])).toBe('red-team');
  });

  it('P5: the real default accept producer has no advisory lines and clears an earlier advisory', () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H });
    expect(body).toContain('✅ review — accepted');
    expect(body).not.toMatch(/Verdict:|Net basis:/);
    expect(escalation.parseReviewedShaMarker(body)).toBe(H);
    expect(derive([ADV(), { author: BOT, body }])).toBe('ready-to-merge');
  });

  it('a caller-supplied advisory accept already clears through the existing advisory reader', async () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H, body: ADV('accept').body });
    const comments = [ADV(), { author: BOT, body }];
    const { parseAdvisories } = await import('../../lib/advisory-labels.mjs');
    expect(parseAdvisories(comments)[0].outcome).toBe('accept');
    expect(derive(comments)).toBe('ready-to-merge');
  });

  it('N1: each later send-back wins when the next snapshot is derived', () => {
    const comments = [ADV(), ACC()];
    expect(derive([ACC(), ADV()])).toBe('sent-back-review');
    expect(derive([...comments, ADV()])).toBe('sent-back-review');
    expect(supersedes([...comments, ADV()])).toBe(false);
  });

  const refusals = [
    ['N2: another head', () => [ADV(), ACC(OTHER)]],
    ['N2b: the latest trusted marker names another head', () => [ADV(), ACC(), ACC(OTHER)]],
    ['N2c: a matching abbreviated marker', () => [ADV(), ACC(H.slice(0, 12))]],
    ['N3: an untrusted author', () => [ADV(), { ...ACC(), author: { login: 'stranger' } }]],
    ['N4: a missing author', () => [ADV(), { body: ACC().body }]],
    ['N5: a missing marker', () => [ADV(), { author: BOT, body: '✅ review — accepted' }]],
    ['N5: a malformed marker', () => [ADV(), ACC('not-a-sha')]],
    ['N5: no trusted comments', () => [ADV(), ACC()].map(c => ({ ...c, author: { login: 'stranger' } }))],
  ];
  it.each(refusals)('%s does not supersede an advisory', (_name, comments) => {
    expect(supersedes(comments())).toBe(false);
    // With no trusted advisory the pre-existing accepted-label branch remains unchanged.
    if (!_name.includes('no trusted comments')) expect(derive(comments())).toBe('sent-back-review');
  });

  it('N5: a matching marker without review:accepted never clears the send-back', () => {
    const labels = LABELS.filter(label => label !== 'review:accepted');
    expect(supersedes([ADV(), ACC()], labels)).toBe(false);
    expect(derive([ADV(), ACC()], labels)).toBe('sent-back-review');
  });

  it('N5: missing or incomplete evidence never makes the helper clear a blocker', () => {
    expect(supersedes([])).toBe(false);
    expect(supersedes(undefined)).toBe(false);
    expect(supersedes([ADV()])).toBe(false);
    expect(statusLabels.acceptSupersedesHeadAdvisory?.({ head: H, comments: [ADV(), ACC()] }) ?? false).toBe(false);
  });

  it.each([
    ['inverted timestamps', at('10'), at('09')],
    ['equal timestamps', at('10'), at('10')],
    ['missing timestamps', undefined, undefined],
  ])('N6: comment sequence wins with %s', (_name, firstAt, secondAt) => {
    const comment = (c, createdAt) => ({ ...c, ...(createdAt === undefined ? {} : { createdAt }) });
    const acceptedLater = [comment(ADV(), firstAt), comment(ACC(), secondAt)];
    expect(derive(acceptedLater)).toBe('ready-to-merge');
    expect(supersedes(acceptedLater)).toBe(true);
    const blockedLater = [comment(ACC(), firstAt), comment(ADV(), secondAt)];
    expect(derive(blockedLater)).toBe('sent-back-review');
    expect(supersedes(blockedLater)).toBe(false);
  });

  it('N6: every head-covering non-accept advisory counts even when timestamps hide the last one', () => {
    const comments = [{ ...ADV(), createdAt: at('10') }, { ...ACC(), createdAt: at('11') },
      { ...ADV('inconclusive'), createdAt: at('09') }];
    expect(supersedes(comments)).toBe(false);
    expect(derive(comments)).toBe('sent-back-review');
  });

  it.each([
    ['review:changes', 'sent-back-review'], ['red-team:blocked', 'sent-back-red-team'],
  ])('N7: the %s label still blocks after a trusted accept', (label, expected) => {
    expect(derive([ADV(), ACC()], [...LABELS, label])).toBe(expected);
  });

  it.each([
    ['empty', '', 'ready-to-merge'],
    ['non-hex', 'z'.repeat(40), 'ready-to-merge'],
    ['12-hex prefix', H.slice(0, 12), 'sent-back-review'],
  ])('N8: a %s head refuses supersession and preserves baseline derivation', (_name, head, expected) => {
    expect(supersedes([ADV(), ACC()], LABELS, head)).toBe(false);
    expect(derive([ADV(), ACC()], LABELS, head)).toBe(expected);
  });

  it('N8: missing, non-string and whitespace-suffixed heads fail closed', () => {
    for (const head of [null, undefined, 123, `${H}\n`, ` ${H}`]) {
      expect(statusLabels.acceptSupersedesHeadAdvisory?.({ labels: LABELS, comments: [ADV(), ACC()], head }) ?? false).toBe(false);
    }
  });

  it('N9: a marker in the same comment as a non-accept advisory cannot supersede it', () => {
    const comments = [{ ...ADV(), body: `${ADV().body}\n${escalation.buildReviewedShaMarker(H)}` }];
    expect(supersedes(comments)).toBe(false);
    expect(derive(comments)).toBe('sent-back-review');
  });

  it('normalizes an uppercase full head without accepting prefixes', () => {
    expect(supersedes([ADV(), ACC()], LABELS, H.toUpperCase())).toBe(true);
    expect(derive([ADV(), ACC()], LABELS, H.toUpperCase())).toBe('ready-to-merge');
  });

  it('a later advisory for another head does not block this head\'s accept', () => {
    expect(supersedes([ADV(), ACC(), ADV('changes', OTHER)])).toBe(true);
    expect(derive([ADV(), ACC(), ADV('changes', OTHER)])).toBe('ready-to-merge');
  });

  it.each([
    ['P1', () => [ADV(), ACC()], true],
    ['N2', () => [ADV(), ACC(OTHER)], false],
    ['N2b', () => [ADV(), ACC(), ACC(OTHER)], false],
    ['N2c', () => [ADV(), ACC(H.slice(0, 12))], false],
    ['N3', () => [ADV(), { ...ACC(), author: { login: 'stranger' } }], false],
    ['N5', () => [ADV(), ACC()], false],
  ])('%s: exact-head acceptance agrees with pr-land', (name, makeComments, expected) => {
    const labels = name === 'N5' ? LABELS.filter(label => label !== 'review:accepted') : LABELS;
    const comments = makeComments();
    expect(isAcceptedAtHead(labels, comments, H)).toBe(expected);
    expect(supersedes(comments, labels)).toBe(expected);
  });
});
