import { usePolicyFixture } from '../soak/policy-fixture.mjs';
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import * as childProcess from 'node:child_process';
import source from '../pr-status-label.mjs?raw';

const firstProducerImport = vi.hoisted(() => ({ guards: null }));
// Observe a leaf in the producer's import graph without wrapping its cyclic CLI module.
vi.mock('../../lib/red-team-status-label-meta.mjs', async original => {
  const [files, promises, processes] = await Promise.all([
    import('node:fs'), import('node:fs/promises'), import('node:child_process'),
  ]);
  firstProducerImport.guards = {
    writes: vi.isMockFunction(files.writeFileSync),
    asyncWrites: vi.isMockFunction(promises.writeFile),
    processes: ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync']
      .every(method => vi.isMockFunction(processes[method])),
  };
  return original();
});

// The tagger's observational side channel is outside this status-label slice.
vi.mock('../round-judge-shadow.mjs', () => ({ observeRoundCap: vi.fn() }));
vi.mock('../ci-heal-verdict-recheck.mjs', async original => ({
  ...await original(),
  resolveCiHealVerdictSettings: () => ({ recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }),
}));
vi.mock('node:fs/promises', async original => ({ ...await original() }));

// Install guards before the first production import, including all transitive dependencies.
// Keep the resulting evidence for the smoke test; a later import would only inspect cached modules.
async function guardedImport(load) {
  const writes = [], processes = [], spies = [];
  try {
    for (const [module, methods, attempts, kind] of [
      [fs, ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'copyFileSync', 'writeFile', 'appendFile'], writes, 'write'],
      [fsPromises, ['writeFile', 'appendFile', 'mkdir', 'rename', 'copyFile'], writes, 'write'],
      [childProcess, ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'], processes, 'spawn a process'],
    ]) {
      for (const target of new Set([module, module.default].filter(Boolean))) {
        for (const method of methods) spies.push(vi.spyOn(target, method).mockImplementation(() => {
          attempts.push(method); throw new Error(`import must not ${kind}: ${method}`);
        }));
      }
    }
    return { loaded: await load(), writes, processes };
  } finally { for (const spy of spies.reverse()) spy.mockRestore(); }
}
const importSmoke = await guardedImport(async () => {
  const status = await import('../pr-status-label.mjs');
  const tagger = await import('../review-status-tag.mjs');
  const producer = await import('../../review-set-label.mjs');
  const escalation = await import('../../lib/review-escalation.mjs');
  const advisories = await import('../../lib/advisory-labels.mjs');
  const churn = await import('../review-churn.mjs');
  const land = await import('../../pr-land.mjs');
  const standDown = await import('../stand-down.mjs');
  return { status, tagger, producer, escalation, advisories, churn, land, standDown };
});
const { status, producer, churn, tagger, escalation, advisories, land, standDown } = importSmoke.loaded;
const { tagReviewStatus } = tagger;
const { buildVerdictComment, CHANGES_VERDICT_PREFIX } = producer;
const { buildReviewedShaMarker, parseReviewedSha, acceptanceCoversHead } = escalation;
const { trustedAdvisoryComments, parseAdvisories } = advisories;
const { reviewedHeadVerdicts } = churn;
const { isAcceptedAtHead } = land;
const { STAND_DOWN_MARKER } = standDown;

const NOW = Date.parse('2026-12-09T17:00:00Z');
const H = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const BOT = { login: 'web-everything' };
const LABELS = ['review:accepted', 'ready-to-merge', 'red-team:clear', 'review-round:7', 'status:sent-back-review'];
const comment = body => ({ author: BOT, body });
const ADV = (outcome, head = H) => comment(`**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${'0'.repeat(40)}..${head}\``);
const ACC = (head = H) => comment(`✅ review — accepted\n${buildReviewedShaMarker(head)}`);
const Z = (head = null) => comment(`${CHANGES_VERDICT_PREFIX}\nPlease repair this finding.${head ? `\n${buildReviewedShaMarker(head)}` : ''}`);
const shapedAccept = () => comment(`${ADV('accept').body}\n${buildReviewedShaMarker(H)}`);
const Q = () => comment(`Quoted history:\n\`\`\`text\n${buildReviewedShaMarker(OTHER)}\n\`\`\``);
const replay = () => [ADV('changes'), ACC()];
const pr = (comments, labels = LABELS, over = {}) => ({
  number: 7526, headRefOid: H, baseRefName: 'main', rowsComplete: true, rowsHead: H,
  labels, comments, statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }], ...over,
});
const derive = (comments, { labels = LABELS, fields = {}, ...options } = {}) => status.derivePrStatusLabel({
  pr: pr(comments, labels, fields), requiredChecks: ['test'], humanAt: NOW, ...options,
});
// Keep baseline reds behavioural: the missing new export itself is never the red assertion.
const state = (comments, { labels = LABELS, head = H } = {}) => status.headVerdictState?.({ labels, comments, head }) ?? 'none';
const supersedes = (comments, options) => state(comments, options) === 'accept';

describe('accepted head supersedes a stale advisory, using canonical readers', () => {
  const policy = usePolicyFixture(NOW);

  it('#7526 replay: a later trusted accept at the head clears the stale changes advisory', () => {
    expect(derive(replay())).toBe('ready-to-merge');
    expect(state(replay())).toBe('accept');
  });

  it('P2: the tagger removes the stale status and signals only status:ready-to-merge', () => {
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(), readLabels: vi.fn(), readPrState: vi.fn() };
    const signalFix = vi.fn();
    const result = tagReviewStatus({ pr: 7526, repo: 'web-everything/web-everything', provider,
      currentLabels: LABELS, prState: pr(replay()), planRows: [], agents: [], readFixClaim: () => null,
      requiredChecks: ['test'], prStatusSettings: {}, signalFix, legacyReviewStatus: false });
    expect(provider.setLabels.mock.calls).toEqual([
      ['web-everything/web-everything', 7526, { add: 'status:ready-to-merge', remove: ['status:sent-back-review'] }],
    ]);
    expect(signalFix.mock.calls).toEqual([[{ repo: 'web-everything/web-everything', pr: 7526, label: 'status:ready-to-merge' }]]);
    expect(result.prStatus).toBe('status:ready-to-merge');
    expect(provider.readLabels).not.toHaveBeenCalled();
    expect(provider.readPrState).not.toHaveBeenCalled();
  });

  it('P3: a later exact-head accept clears an inconclusive advisory', () => {
    expect(derive([ADV('inconclusive'), ACC()])).toBe('ready-to-merge');
  });

  it('P4: an honoured accept still waits for pending red team', () => {
    expect(derive(replay(), { labels: [...LABELS, 'red-team:pending'] })).toBe('red-team');
  });

  it('P5: the real default verdict producer needs no advisory fields to clear send-back', () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H });
    expect(body).not.toContain('**Verdict:**');
    expect(body).not.toContain('Net basis:');
    expect(parseAdvisories([comment(body)])).toEqual([]);
    expect(derive([ADV('changes'), comment(body)])).toBe('ready-to-merge');
  });

  it('P5 caller write-up: the real producer also supports advisory-shaped accepts', () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H, body: ADV('accept').body });
    expect(parseAdvisories([comment(body)])[0].outcome).toBe('accept');
    expect(derive([ADV('changes'), comment(body)])).toBe('ready-to-merge');
  });

  it.each([
    ['N1: a later send-back', () => [ACC(), ADV('changes')]],
    ['N1: a second send-back after recovery', () => [...replay(), ADV('changes')]],
    ['F3: a later changes request without advisory fields', () => [...replay(), Z()]],
    ['F3b: advisory-shaped acceptance followed by a bare changes request', () => [ADV('changes'), shapedAccept(), Z()]],
    ['F3b: no advisory anywhere, but a later bare changes request', () => [ACC(), Z()]],
    ['N2e: changes requested on another head', () => [ACC(), Z(OTHER)]],
  ])('%s blocks readiness', (_name, comments) => {
    expect(derive(comments())).toBe('sent-back-review');
  });

  it('N2e recovery: a newer exact-head accept clears another-head changes requested', () => {
    expect(derive([ACC(), Z(OTHER), ACC()])).toBe('ready-to-merge');
  });

  it.each([
    ['F1 indented code', `    ✅ review — accepted\n    ${buildReviewedShaMarker(H)}`],
    ['F1 prose without a stamp', '✅ review — accepted? No, still blocked'],
    ['F2 fenced marker', `✅ review — accepted\n\`\`\`text\n${buildReviewedShaMarker(H)}\n\`\`\``],
    ['F2 inline marker', `✅ review — accepted\n\`${buildReviewedShaMarker(H)}\``],
    ['F2 heading beside quoted history', `✅ review — accepted\n\nPrior history:\n\`\`\`\n${buildReviewedShaMarker(H)}\n\`\`\``],
    ['F2 whole comment in a fence', `\`\`\`text\n${ACC().body}\n\`\`\``],
    ['F2 whole comment in a block quote', ACC().body.split('\n').map(line => `> ${line}`).join('\n')],
  ])('%s never clears the earlier advisory', (_name, body) => {
    const comments = [ADV('changes'), comment(body)];
    expect(derive(comments)).toBe('sent-back-review');
    expect(supersedes(comments)).toBe(false);
  });

  it.each([
    ['N2 other head', () => [ADV('changes'), ACC(OTHER)]],
    ['N2b latest marker on another head', () => [...replay(), ACC(OTHER)]],
    ['N2c matching prefix stamp', () => [ADV('changes'), ACC(H.slice(0, 12))]],
    ['N3 untrusted author', () => [ADV('changes'), { ...ACC(), author: { login: 'stranger' } }]],
    ['N4 missing author', () => [ADV('changes'), { body: ACC().body }]],
    ['missing marker', () => [ADV('changes'), comment('✅ review — accepted')]],
    ['malformed marker', () => [ADV('changes'), ACC().body.replace(H, 'not-a-sha')].map(c => typeof c === 'string' ? comment(c) : c)],
    ['no trusted comments', () => [{ ...ADV('changes'), author: { login: 'stranger' } }]],
  ])('%s grants no supersession', (_name, comments) => {
    const thread = comments();
    expect(supersedes(thread)).toBe(false);
    if (_name !== 'no trusted comments') expect(derive(thread)).toBe('sent-back-review');
    else expect(state(thread)).toBe('none');
  });

  it('N5: without review:accepted, even a trusted exact-head accept cannot clear the advisory', () => {
    const labels = LABELS.filter(label => label !== 'review:accepted');
    expect(derive(replay(), { labels })).toBe('sent-back-review');
    expect(state(replay(), { labels })).toBe('none');
  });

  it.each([
    ['inverted timestamps', '2026-12-09T10:00:00Z', '2026-12-09T09:00:00Z'],
    ['equal timestamps', '2026-12-09T09:00:00Z', '2026-12-09T09:00:00Z'],
    ['missing timestamps', undefined, undefined],
  ])('N6: thread order wins with %s', (_name, firstAt, secondAt) => {
    expect(derive([{ ...ADV('changes'), createdAt: firstAt }, { ...ACC(), createdAt: secondAt }])).toBe('ready-to-merge');
    expect(derive([{ ...ACC(), createdAt: firstAt }, { ...ADV('changes'), createdAt: secondAt }])).toBe('sent-back-review');
  });

  it.each([
    ['review:changes', 'sent-back-review'], ['red-team:blocked', 'sent-back-red-team'],
  ])('N7: %s remains authoritative', (label, expected) => {
    expect(derive(replay(), { labels: [...LABELS, label] })).toBe(expected);
  });

  it.each([
    ['', 'ready-to-merge'], [H.slice(0, 12), 'sent-back-review'], ['not-hex', 'ready-to-merge'],
  ])('N8: head %j grants no supersession and preserves existing derivation', (head, expected) => {
    expect(state(replay(), { head })).toBe('none');
    expect(derive(replay(), { fields: { headRefOid: head } })).toBe(expected);
  });

  it('a full uppercase head is normalized before comparison', () => {
    expect(derive(replay(), { fields: { headRefOid: H.toUpperCase() } })).toBe('ready-to-merge');
    expect(state(replay(), { head: H.toUpperCase() })).toBe('accept');
  });

  it('N9: a blocking advisory in the accepting comment wins over its stamp', () => {
    expect(derive([comment(`${ADV('changes').body}\n${buildReviewedShaMarker(H)}`)])).toBe('sent-back-review');
  });

  it.each([
    ['earlier advisory', () => [...replay(), Q()]],
    ['no advisory', () => [ACC(), Q()]],
    ['advisory-shaped accept', () => [shapedAccept(), Q()]],
  ])('N2d: raw/sanitized disagreement blocks with %s', (_name, comments) => {
    const thread = comments();
    expect(reviewedHeadVerdicts(thread).at(-1)).toEqual({ head: H, accept: true });
    expect(parseReviewedSha(trustedAdvisoryComments(thread))).toBe(OTHER);
    expect(derive(thread)).toBe('sent-back-review');
    if (status.headVerdictState) expect(state(thread)).toBe('block');
  });

  it.each([
    ['untrusted accept for another head', () => ACC(OTHER)],
    ['untrusted changes request', () => Z()],
    ['untrusted changes advisory', () => ADV('changes')],
    ['untrusted quoted marker', () => Q()],
  ])('appending %s after a trusted accept changes nothing', (_name, makeComment) => {
    const thread = [...replay(), { ...makeComment(), author: { login: 'stranger' } }];
    expect(derive(thread)).toBe('ready-to-merge');
    expect(state(thread)).toBe('accept');
  });

  it.each([
    ['P1', () => replay(), LABELS],
    ['N2', () => [ADV('changes'), ACC(OTHER)], LABELS],
    ['N2b', () => [...replay(), ACC(OTHER)], LABELS],
    ['N2c', () => [ADV('changes'), ACC(H.slice(0, 12))], LABELS],
    ['N3', () => [ADV('changes'), { ...ACC(), author: { login: 'stranger' } }], LABELS],
    ['N5', () => replay(), []],
  ])('parity %s: full-head acceptance agrees with the drain', (_name, comments, labels) => {
    const thread = comments();
    const acceptedSha = parseReviewedSha(trustedAdvisoryComments(thread));
    const headPart = labels.includes('review:accepted') && acceptedSha === H
      && acceptanceCoversHead({ acceptedSha, headSha: H }).covers;
    expect(headPart).toBe(isAcceptedAtHead(labels, thread, H));
    expect(supersedes(thread, { labels })).toBe(headPart);
  });

  it('F2 parity: a quoted stamp makes the tagger stricter than the raw drain reader', () => {
    const thread = [ADV('changes'), comment(`✅ review — accepted\n\`\`\`\n${buildReviewedShaMarker(H)}\n\`\`\``)];
    expect(isAcceptedAtHead(LABELS, thread, H)).toBe(true);
    expect(supersedes(thread)).toBe(false);
    expect(derive(thread)).toBe('sent-back-review');
  });

  it.each([
    ['red-team pending', { labels: [...LABELS, 'red-team:pending'] }, 'red-team'],
    ['awaiting CI', { fields: { statusCheckRollup: [] } }, 'awaiting-ci'],
    ['conflict', { fields: { mergeable: 'CONFLICTING' } }, 'conflict'],
    ['stand-down', { rows: [{ kind: 'stood-down' }] }, 'stood-down'],
  ])('rollback c: legitimate %s retains its existing status', (name, options, expected) => {
    // Stand-down takes precedence over send-back, while the accepted red-team/CI paths need a valid accept.
    const thread = name === 'stand-down'
      ? [...replay(), Z(), { ...comment(STAND_DOWN_MARKER), id: 'sd', createdAt: '2026-12-09T16:00:00Z' }]
      : name === 'conflict' ? [ACC(), Z()] : [ACC()];
    expect(derive(thread, options)).toBe(expected);
  });

  it('the first verdict-producer dependency import is covered by filesystem and process guards', () => {
    expect(firstProducerImport.guards).toEqual({ writes: true, asyncWrites: true, processes: true });
  });

  it('pr-status-label imports review-set-label constants without running its CLI', async () => {
    const reloaded = await guardedImport(() => import('../pr-status-label.mjs?import-smoke'));
    expect(reloaded.loaded.derivePrStatusLabel).toBeTypeOf('function');
    expect(status.derivePrStatusLabel).toBeTypeOf('function');
    expect(producer.CHANGES_VERDICT_PREFIX).toBe(CHANGES_VERDICT_PREFIX);
    expect(CHANGES_VERDICT_PREFIX).toBeTypeOf('string');
    expect(churn.reviewedHeadVerdicts).toBeTypeOf('function');
    expect(importSmoke.writes).toEqual([]);
    expect(importSmoke.processes).toEqual([]);
    expect(reloaded.writes).toEqual([]);
    expect(reloaded.processes).toEqual([]);
    expect(policy.unexpected).toEqual([]); // policy fixture rejects every child-process method.
  }, 5000);

  it('no-new-parsing guard: canonical verdict reader owns comment classification', () => {
    // The raw import makes this source assertion a dependency-tracked test, without a repository scan.
    const inspected = source;
    expect(inspected).toMatch(/import\s*\{\s*reviewedHeadVerdicts\s*\}\s*from\s*['"]\.\/review-churn\.mjs['"]/);
    expect(inspected).toMatch(/reviewedHeadVerdicts\(trusted\)/);
    expect(inspected).not.toMatch(/\b(?:function|const|let)\s+(?:parseVerdict\w*|verdictKind|classifyVerdict\w*)\b/);
    expect(inspected).not.toContain('<!--');
    expect(inspected).not.toContain('✅ review');
    expect(inspected).not.toContain('🔁 review');
    expect(inspected).not.toMatch(/\.body\s*\??\.(?:match|search|replace|split)/);
    const helper = inspected.slice(inspected.indexOf('export function headVerdictState'), inspected.indexOf('\n/**\n * PURE: the ONE'));
    expect(helper).not.toContain('new RegExp');
    // Only the head-shape regexp is permitted in the new helper; no comment-body parser can hide beside it.
    expect(helper.match(/\/\^\[a-f0-9\]\{40\}\$\//g)).toHaveLength(1);
    expect(helper.replace(/\/\^\[a-f0-9\]\{40\}\$\//g, '')).not.toMatch(/\/(?![/*])[^\n]+\/[gimsuy]*/);
  });
});
