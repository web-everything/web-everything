import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withRealRepo } from './helpers/real-repo.mjs';
import { drainHold, holdStatus, explainWhy, lastMentionLine, whyOperation } from '../operator-why.mjs';
import { ADVISORY_NOTE_MARKER } from '../../conveyor/advisory-round-count.mjs';
import { advisoryHeadMoveState } from '../../conveyor/reconcile-core.mjs';
import { createWhyReader, delegationStands } from '../operator-why-io.mjs';
import * as settingsFiles from '../../lib/settings-files.mjs';
import { resolveEnqueueOnEventSetting } from '../../lib/enqueue-on-event.mjs';
import { buildReviewedShaMarker, buildClearedHumanMarker } from '../../lib/review-escalation.mjs';

const base = { subject: { kind: 'pr', id: 5017 }, repo: 'web-everything/web-everything', pr: { state: 'OPEN', labels: [] }, logs: [], checks: [], gaps: [] };
const HEAD7 = 'f7c7dcd37' + '0'.repeat(31), OLD7 = '1c2cf7cc9' + '0'.repeat(31);
const staleAdvisoryPr = (extra = {}) => ({ state: 'OPEN', labels: ['review:human'], headRefOid: HEAD7,
  commits: [{ oid: OLD7, messageHeadline: 'fix' }, { oid: HEAD7, messageHeadline: 'ci: recover missing PR checks', messageBody: 'Conveyor-Missing-Run-Recovery: x' }],
  comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${ADVISORY_NOTE_MARKER}\n\n**Verdict:** accept\n\nok\n\n---\n\nNet basis: \`${'c'.repeat(40)}..${OLD7}\` — 1 net changed file(s) vs current main` }], ...extra });
const item = { ...base, subject: { kind: 'item', id: '5754' }, card: { status: 'open' } };
describe('why first-match owner rules', () => {
  const rows = [
    ['merged', { pr: { state: 'MERGED' }, standDown: { reason: 'x' } }, 'nobody', 'nothing (closed)', null],
    ['closed', { pr: { state: 'CLOSED' } }, 'nobody', 'nothing (closed)', null],
    ['stand down', { standDown: { reason: 'judgment' } }, 'orchestrator (R1035 stand-down)', 'stand-down answer (judgment)', 'stand-down-answer.mjs'],
    ['round cap', { pr: { labels: ['review:human'] }, logs: [{ name: 'fix', line: 'round-cap reached' }] }, 'operator', 'human review / park', 'grant-rounds'],
    ['human park', { pr: { labels: ['review:human'] } }, 'operator', 'human review / park', 'unpark'],
    ['live claim', { claims: [{ live: true, session: 'worker' }] }, 'fix daemon (worker)', 'fix round in progress', null],
    ['stale claim', { claims: [{ live: false }] }, 'nobody (stale fix claim)', 'stale fix claim', 'clear-claim'],
    ['changes', { pr: { labels: ['review:changes'] } }, 'fix daemon', 'fix dispatch', null],
    ['pending', { pr: { labels: ['review:pending'] } }, 'review daemon', 'review', null],
    ['refused fix', { pr: { labels: ['review:changes'] }, logs: [{ name: 'fix', line: 'refused: busy' }] }, 'fix daemon', 'refused: busy', 'rearm'],
    ['skipped review', { pr: { labels: ['review:pending'] }, logs: [{ name: 'review', line: 'skipped: held' }] }, 'review daemon', 'skipped: held', 'rearm'],
    ['red CI', { pr: { labels: ['ready-to-merge'] }, checks: [{ name: 'unit', conclusion: 'FAILURE' }] }, 'drain', 'CI', null],
    ['behind', { pr: { labels: ['ready-to-merge'] }, logs: [{ name: 'drain', line: 'behind main' }] }, 'drain', 'behind main', 'refresh'],
    ['merge queue', { pr: { labels: ['ready-to-merge'] }, mergeQueue: { inQueue: true, position: 2, state: 'QUEUED' } }, 'drain', 'GitHub merge queue position 2 (QUEUED)', null],
    ['fallback', {}, 'unknown', 'no signal found', null],
  ];
  for (const [name, facts, owner, waitingFor, op] of rows) it(name, () => {
    const out = explainWhy({ ...base, ...facts });
    expect(out.owner).toBe(owner); expect(out.waitingFor).toBe(waitingFor);
    if (op) expect(out.suggestedOp).toContain(op); else expect(out.suggestedOp).toBeNull();
    if (op) for (const flag of ['--preview', '--actor=<login>', '--channel=<where>', '--reason="<why>"']) expect(out.suggestedOp).toContain(flag);
    expect(out.sections.map(s => s.name)).toEqual(['state', 'checks', 'daemons', 'holds', 'queue', 'owner']);
    expect(out.screen.split('\n').length).toBeLessThanOrEqual(40);
  });
  it('why names review daemon when advisory is stale', () => {
    const pr = staleAdvisoryPr();
    const out = explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff: 'on' });
    expect(out.owner).toBe('review daemon');
    expect(out.waitingFor).toBe('advisory re-run on f7c7dcd37');
  });
  it('why says so when the advisory is unreadable', () => {
    const pr = staleAdvisoryPr({ comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${ADVISORY_NOTE_MARKER}\n\nno basis` }] });
    const out = explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff: 'on' });
    expect(out.owner).toBe('operator');
    expect(out.waitingFor).toMatch(/advisory unreadable/);
  });
  it.each(['off', undefined])('why keeps human ownership when advisory setting is %s', advisoryReviewOnHumanHandoff => {
    const pr = staleAdvisoryPr();
    const out = explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff });
    expect(out.owner).toBe('operator');
    expect(out.waitingFor).toBe('human review / park');
  });
  it.each(['off', undefined])('why does not claim an unreadable rerun was refused when setting is %s', advisoryReviewOnHumanHandoff => {
    const pr = staleAdvisoryPr({ comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${ADVISORY_NOTE_MARKER}\n\nno basis` }] });
    const out = explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff });
    expect(out.owner).toBe('operator');
    expect(out.waitingFor).toBe('human review / park');
  });
  it.each(['verdict', 'human clearance'])('why does not report unreadable history over current-head %s', kind => {
    const pr = staleAdvisoryPr({ comments: [
      { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${ADVISORY_NOTE_MARKER}\n\nno basis` },
      { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${buildReviewedShaMarker(HEAD7)}\n${kind === 'human clearance' ? buildClearedHumanMarker('chalbert') : ''}` },
    ] });
    expect(explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff: 'on' }).waitingFor).toBe('human review / park');
  });
  it('why excludes advisory:changes from head-moved ownership', () => {
    const pr = staleAdvisoryPr({ labels: ['review:human', 'advisory:changes'] });
    expect(explainWhy({ ...base, pr, advisoryHeadMove: advisoryHeadMoveState(pr), advisoryReviewOnHumanHandoff: 'on' }).owner).toBe('operator');
  });
  for (const [name, extra, owner, op] of [
    ['build hold', { buildHolds: [{ reason: 'manual' }] }, 'nobody (parked: manual)', 'unpark'],
    ['backoff', { backoffs: [{ reason: 'dispatch-backoff-exhausted' }] }, 'nobody (parked: dispatch-backoff-exhausted)', 'unpark'],
    ['prepare', { prepareFailures: [{ held: true, cause: 'unknown' }] }, 'nobody (parked: prepare failure)', 'retry-prepare'],
    ['active PR', { card: { status: 'active' }, linkedPrs: [{ number: 7, explanation: { owner: 'drain' } }] }, 'drain', null],
    ['queued', { card: { status: 'open', queued: true }, logs: [{ name: 'builder', line: 'waiting for slot' }] }, 'builder', null],
  ]) it(name, () => { const out = explainWhy({ ...item, ...extra }); expect(out.owner).toBe(owner); if (op) expect(out.suggestedOp).toContain(op); if (name === 'active PR') expect(out.waitingFor).toContain('see why --pr=7'); });
});
describe('stand-down ownership', () => {
  it.each(['judgment', 'mechanical', undefined].flatMap(reason => [[], ['review:human']].map(labels => ({ reason, labels }))))
  ('stand-down row is owned by the orchestrator under R1035, never the operator (reason=$reason, labels=$labels)', ({ reason, labels }) => {
    const out = explainWhy({ ...base, pr: { ...base.pr, labels }, standDown: reason === undefined ? {} : { reason } });
    expect(out.owner).toBe('orchestrator (R1035 stand-down)');
    expect(out.waitingFor).toBe(`stand-down answer (${reason ?? 'unknown'})`);
    expect(out.suggestedOp).toBe('node scripts/conveyor/stand-down-answer.mjs 5017 --preview --repo=web-everything/web-everything --actor=<login> --channel=<where> --reason="<why>"');
  });
  it.each([false, true])('keeps human hold ownership without stand-down (delegated=%s)', humanHoldDelegated => {
    const out = explainWhy({ ...base, pr: { ...base.pr, labels: ['review:human'] }, humanHoldDelegated });
    expect(out.owner).toBe(humanHoldDelegated ? 'orchestrator (R1035)' : 'operator');
  });
  it('stand-down takes precedence over an undelegated human hold', () => {
    const out = explainWhy({ ...base, pr: { ...base.pr, labels: ['review:human'] }, humanHoldDelegated: false, standDown: { reason: 'judgment' } });
    expect(out.owner).toBe('orchestrator (R1035 stand-down)');
  });
  it('stand-down owner differs from the human hold owner and starts with orchestrator', () => {
    const out = explainWhy({ ...base, standDown: { reason: 'judgment' } });
    expect(out.owner).not.toBe('orchestrator (R1035)');
    expect(out.owner.startsWith('orchestrator ')).toBe(true);
  });
  it('closed PR with stand-down keeps nobody ownership and no suggested operation', () => {
    const out = explainWhy({ ...base, pr: { ...base.pr, state: 'CLOSED' }, standDown: { reason: 'x' } });
    expect(out.owner).toBe('nobody');
    expect(out.waitingFor).toBe('nothing (closed)');
    expect(out.suggestedOp).toBeNull();
  });
});
describe('why review:human with an operator send-back', () => {
  const sendBack = (createdAt, extra = {}) => ({ body: '🔁 review — changes requested\n\nRecorded by operator via chat.', createdAt, author: { login: 'chalbert', ...gqlAccount('chalbert') }, authorAssociation: 'MEMBER', ...extra });
  const human = { labels: ['review:human'], comments: [sendBack('2026-11-13T12:00:00Z')] };
  const withHead = (pr, extra = {}) => explainWhy({ ...base, pr: { ...human, ...pr }, headCommittedDate: '2026-11-13T11:00:00Z', operatorLogins: ['chalbert'], ...extra });
  it('names the fix daemon with the live fixer session when a send-back is current', () => {
    const out = withHead({}, { claims: [{ live: true, session: 'fix-6719' }] });
    expect(out.owner).toBe('fix daemon (fix-6719)'); expect(out.waitingFor).toContain('fix-6719');
  });
  it('names the fix daemon with the latest fix-cap refusal when no fixer is live', () => {
    const out = withHead({}, { logs: [{ name: 'fix', line: 'refused: round-cap reached' }] });
    expect(out.owner).toBe('fix daemon'); expect(out.waitingFor).toBe('refused: round-cap reached'); expect(out.suggestedOp).toContain('grant-rounds');
  });
  it('keeps operator for review:human with no send-back', () => {
    const out = explainWhy({ ...base, pr: { labels: ['review:human'], comments: [{ body: 'hello', createdAt: '2026-11-13T12:00:00Z' }] }, headCommittedDate: '2026-11-13T11:00:00Z' });
    expect(out.owner).toBe('operator'); expect(out.waitingFor).toBe('human review / park');
  });
  it('keeps operator for a non-operator (bot) author or a send-back naming another head', () => {
    expect(withHead({ comments: [sendBack('2026-11-13T12:00:00Z', { author: { login: 'github-actions[bot]' }, authorAssociation: 'NONE' })] }).owner).toBe('operator');
    expect(withHead({ headRefOid: 'aaaaaaaa1111', comments: [sendBack('2026-11-13T12:00:00Z', { body: '🔁 review — changes requested\n\non head bbbbbbbb' })] }).owner).toBe('operator');
    expect(withHead({ headRefOid: 'aaaaaaaa1111', comments: [sendBack('2026-11-13T12:00:00Z', { body: '🔁 review — changes requested\n\non head aaaaaaaa' })] }).owner).toBe('fix daemon');
  });
  it('keeps operator when the send-back predates the current head', () => {
    const out = withHead({ comments: [sendBack('2026-11-13T10:00:00Z')] });
    expect(out.owner).toBe('operator');
  });
  it('keeps operator when the latest verdict is an acceptance after the send-back, or head date is unknown', () => {
    expect(withHead({ comments: [sendBack('2026-11-13T12:00:00Z'), { body: '✅ review — accepted\n', createdAt: '2026-11-13T12:30:00Z', author: { login: 'chalbert', ...gqlAccount('chalbert') }, authorAssociation: 'MEMBER' }] }).owner).toBe('operator');
    expect(withHead({}, { headCommittedDate: undefined }).owner).toBe('operator');
  });
});
it('selects last whole-token mention', () => {
  expect(lastMentionLine('#5017 old\n#50170 wrong\npr=5017 newest\npr=50170 wrong', base.subject)).toBe('pr=5017 newest');
  expect(lastMentionLine('pr 5017\n{"pr":5017}', base.subject)).toBe('{"pr":5017}');
  expect(lastMentionLine('#5754 yes\n57540 no', item.subject)).toBe('#5754 yes');
  expect(lastMentionLine('xhk3bja yes\nxhk3bjaa no', { kind: 'item', id: 'xhk3bja' })).toBe('xhk3bja yes');
});
it('refuses neither/both before calling the reader and declares only compute', () => {
  const declaration = whyOperation({ readWhy: () => { throw new Error('reader called'); } });
  expect(declaration.steps.map(s => s.step.kind)).toEqual(['compute', 'compute']);
  for (const input of [{ pr: 0, item: '' }, { pr: 1, item: '2' }]) expect(() => declaration.steps[0].step.fn({ input })).toThrow('exactly one');
});
it('injects all external reads and preserves failed-source gaps', () => {
  const read = createWhyReader({
    run: () => JSON.stringify({ number: 5017, state: 'OPEN', labels: [], headRefOid: 'sha' }),
    readAgents: () => [], readComments: () => [], readRequiredChecks: () => ['unit'], readChecks: () => [{ name: 'unit', conclusion: 'SUCCESS' }],
    listPlists: () => [], listFiles: () => [], tail: () => ({ text: 'now #5017 observed' }),
    readClaims: () => [], readBuildHolds: () => { throw new Error('offline'); }, readBackoffs: () => [],
    readPrepareFailures: () => ({ failures: {} }), listPrs: () => [], readCard: () => ({ status: 'open', queued: true }), now: () => 0,
  });
  const facts = read({ pr: 5017, item: '', repo: base.repo });
  expect(facts.pr.number).toBe(5017); expect(facts.checks[0].conclusion).toBe('SUCCESS');
  expect(explainWhy(facts).head).toBe('sha'); expect(explainWhy({ ...base, pr: null }).head).toBeNull();
  expect(facts.gaps).toContainEqual({ source: 'build holds', error: 'offline' });
  expect(facts.logs.find(l => l.name === 'fix').line).toContain('#5017');
  expect(read({ pr: 0, item: '5754', repo: base.repo }).card.queued).toBe(true);
});

it.each(['readable', 'unreadable'].flatMap(history => ['on', 'off', 'unreadable'].map(setting => ({ history, setting }))))
('why honours setting $setting with $history history through the real io seam (commits requested)', ({ history, setting }) => {
  const pr = staleAdvisoryPr(history === 'unreadable'
    ? { comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${ADVISORY_NOTE_MARKER}\n\nno basis` }] } : {});
  const run = (cmd, args) => {
    const joined = [cmd, ...(args ?? [])].join(' ');
    if (!/ pr view /.test(` ${joined} `)) return '';
    const fields = args[args.indexOf('--json') + 1].split(',');
    return JSON.stringify(Object.fromEntries(['number', 'state', 'isDraft', 'labels', 'headRefOid', 'mergeable', 'statusCheckRollup', 'commits']
      .filter(k => fields.includes(k)).map(k => [k, k === 'number' ? 5017 : k === 'labels' ? [{ name: 'review:human' }] : pr[k] ?? null])));
  };
  const read = createWhyReader({
    run, readAgents: () => [], readComments: () => pr.comments,
    readDelegation: () => ({}),
    readOwnershipSettings: () => {
      if (setting === 'unreadable') throw new Error('settings unavailable');
      return { advisoryReviewOnHumanHandoff: { value: setting, source: 'repo' } };
    },
    readRequiredChecks: () => [], readChecks: () => [],
    listPlists: () => [], listFiles: () => [], tail: () => ({ text: '' }), readClaims: () => [], readBuildHolds: () => [],
    readBackoffs: () => [], readPrepareFailures: () => ({ failures: {} }), listPrs: () => [], readCard: () => null, now: () => 0,
  });
  const facts = read({ pr: 5017, item: '', repo: base.repo });
  const out = explainWhy(facts);
  expect(facts.advisoryReviewOnHumanHandoff).toBe(setting === 'on' ? 'on' : 'off');
  expect(out.owner).toBe(setting === 'on' && history === 'readable' ? 'review daemon' : 'operator');
  expect(out.waitingFor).toBe(setting === 'on'
    ? history === 'readable' ? 'advisory re-run on f7c7dcd37' : 'human review / park (advisory unreadable, no re-run dispatched)'
    : 'human review / park');
  if (setting === 'unreadable') expect(facts.gaps).toContainEqual({ source: 'advisory setting', error: 'settings unavailable' });
});

it('keeps the screen bounded while retaining all structured evidence and gaps', () => {
  const facts = { ...base, checks: Array.from({ length: 20 }, (_, i) => ({ name: `check${i}`, conclusion: 'success' })), logs: Array.from({ length: 30 }, (_, i) => ({ name: `daemon${i}`, line: 'observed' })), gaps: Array.from({ length: 20 }, (_, i) => ({ source: `read${i}`, error: 'unavailable' })) };
  const out = explainWhy(facts);
  expect(out.screen.split('\n').length).toBeLessThanOrEqual(40);
  expect(out.sections.find(s => s.name === 'daemons').lines).toHaveLength(30);
  expect(out.screen).toContain('more gaps (see --json)');
});
it('does not claim CI is green when required checks are unreadable', () => {
  expect(explainWhy({ ...base, pr: { labels: ['ready-to-merge'] }, checksUnavailable: true }).waitingFor).toBe('required checks unavailable');
});

const HOLD_AT = '2026-12-06T20:51:04.796Z';
const queueHold = { reason: 'mq-same-head-failed', head: '65bc0560a', at: HOLD_AT };
const qualifyingFacts = { pr: { headRefOid: '65bc0560a' + '0'.repeat(31) }, headCommittedDate: '2026-12-06T20:00:00Z', readAtMs: Date.parse('2026-12-06T20:55:00Z'), drainHoldPolicy: { enabled: true, ttlMinutes: 30 } };
const holdLine = `last drain hold: mq-same-head-failed at head 65bc0560a (drain log ${HOLD_AT})`;
const drainLine = (message, at = HOLD_AT) => `[drain-daemon] ${at} enqueue-on-event: ${message}`;
const queueSection = out => out.sections.find(section => section.name === 'queue').lines;

describe('why real GitHub merge queue position', () => {
  const ready = { ...base, ...qualifyingFacts, pr: { ...qualifyingFacts.pr, labels: ['ready-to-merge'] } };

  it('P3 queue position beats a hold and a stale line', () => {
    const out = explainWhy({ ...ready, mergeQueue: { inQueue: true, position: 1, state: 'AWAITING_CHECKS' },
      drainHold: queueHold, logs: [{ name: 'drain', line: 'behind main' }] });
    expect(out.owner).toBe('drain');
    expect(out.waitingFor).toBe('GitHub merge queue position 1 (AWAITING_CHECKS)');
    expect(queueSection(out)).toContain('merge queue: position 1, AWAITING_CHECKS (source: GitHub mergeQueueEntry)');
    expect(queueSection(out)).toContain(holdLine);
  });

  it.each([{}, { checks: [{ name: 'unit', conclusion: 'failure' }] }, { checksUnavailable: true }])('live checks precede a qualifying hold and show no number (%j)', extra => {
    const out = explainWhy({ ...ready, ...extra, mergeQueue: { inQueue: false }, drainHold: queueHold });
    expect(out.owner).toBe('drain'); expect(out.waitingFor).toBe(extra.checksUnavailable ? 'required checks unavailable' : extra.checks ? 'CI' : holdLine);
    expect(queueSection(out)).toContain(holdLine);
    expect(out.screen).not.toMatch(/position \d/);
  });

  it('unknown queue never prints a number from a stale computed rank', () => {
    const out = explainWhy({ ...ready, mergeQueue: null, mergePosition: 1, mergeOrdering: 'old computed rank',
      gaps: [{ source: 'merge queue', error: 'graphql timed out' }] });
    expect(out.waitingFor).toBe('merge queue position unknown (GitHub read failed)');
    expect(queueSection(out)).toContain('merge queue: unknown (graphql timed out)');
    expect(out.screen).not.toMatch(/position \d/);
    expect(out.screen).not.toContain('old computed rank');
  });

  it('not queued and not held says position unknown', () => {
    const out = explainWhy({ ...ready, mergeQueue: { inQueue: false }, drainHold: null });
    expect(out.waitingFor).toBe('not in the GitHub merge queue (position unknown)');
    expect(queueSection(out)).toContain('merge queue: not in the GitHub merge queue');
    expect(out.screen).not.toMatch(/position \d/);
  });

  it('a hold without a head remains history when the GitHub read fails', () => {
    const out = explainWhy({ ...ready, mergeQueue: null, drainHold: { reason: 'stale base', head: null, at: HOLD_AT } });
    expect(out.waitingFor).toBe(`last drain hold: stale base (drain log ${HOLD_AT})`);
    expect(out.screen).not.toMatch(/position \d/);
  });
});

describe('drainHold producer log classes', () => {
  const h1 = drainLine('catch-up #9 — backed off: fast drain TIMED OUT at head abcdef123 (1 of 6 catch-up(s) left; retry later)');
  const h2 = drainLine('catch-up #9 — miss-backoff: skipped (reason stale base) until head/labels change or TTL');

  it('drainHold reads the real log lines and ignores a later summary and longer PR number', () => {
    const text = [
      drainLine('catch-up listed 3 ready PRs; fast drain for #7747 #7526 #7800', '2026-12-06T20:48:40.000Z'),
      drainLine('#7800 fast drain exit 0 — passed every drain gate — enqueued (already queued) (verified: isInMergeQueue=true, position 1, state AWAITING_CHECKS)', '2026-12-06T20:49:31.000Z'),
      drainLine('catch-up #7526 — backed off: older hold at head 65bc0560a (2 of 6 catch-up(s) left)', '2026-12-06T20:49:38.000Z'),
      drainLine('catch-up #7800 — skipped: already queued', '2026-12-06T20:50:55.000Z'),
      drainLine('catch-up #7526 — backed off: mq-same-head-failed at head 65bc0560a (2 of 6 catch-up(s) left)'),
      drainLine('catch-up listed 3 ready PRs; fast drain for #7747 #7526 #7800'),
      drainLine('catch-up #75260 — skipped: held by label'),
    ].join('\n');
    expect(drainHold(text, 7526)).toEqual(queueHold);
    expect(drainHold(text, 7800)).toBeNull();
  });

  it('H1 records the timeout reason and head', () => {
    expect(drainHold(h1, 9)).toEqual({ at: HOLD_AT, reason: 'fast drain TIMED OUT', head: 'abcdef123' });
  });
  it('H2 records miss-backoff without a known head', () => {
    expect(drainHold(h2, 9)).toEqual({ at: HOLD_AT, reason: 'stale base', head: null });
  });
  it('H3 records a skip other than already queued', () => {
    expect(drainHold(drainLine('catch-up #9 — skipped: held by label'), 9)).toEqual({ at: HOLD_AT, reason: 'held by label', head: null });
  });
  it('C1 already queued clears the previous hold', () => {
    expect(drainHold(`${h1}\n${drainLine('catch-up #9 — skipped: already queued')}`, 9)).toBeNull();
  });
  it.each([
    '#9 fast drain exit 0 — passed every drain gate — enqueued (verified) [outcome=enqueued]',
    '#9 fast drain exit 0 — passed every drain gate — enqueued (verified)',
    'catch-up #9 fast drain exit 0 — verified [outcome=enqueued]',
  ])('C2 a confirmed enqueue clears the previous hold (%s)', message => {
    expect(drainHold(`${h2}\n${drainLine(message)}`, 9)).toBeNull();
  });
  it('an unverified enqueue with unreadable membership preserves the previous hold', () => {
    const result = drainLine('#9 fast drain exit 0 — passed every drain gate — enqueued (unverified: membership unreadable)', '2026-12-06T20:52:00.000Z');
    expect(drainHold(`${h1}\n${result}`, 9)).toEqual({ at: HOLD_AT, reason: 'fast drain TIMED OUT', head: 'abcdef123' });
  });
  it('an attempt-start, failed fast drain and not-enqueued result never clear a hold', () => {
    const text = [h2,
      drainLine("catch-up #9 catch-up — running the drain's single-PR fast drain 17s after the last event"),
      drainLine('catch-up #9 fast drain exit 1, 0B stderr, class=incomplete-context — no result'),
      drainLine('#9 fast drain exit 0 — not enqueued: stale base'),
    ].join('\n');
    expect(drainHold(text, 9)).toEqual({ at: HOLD_AT, reason: 'stale base', head: null });
  });
  it('inconclusive lines alone supply no hold', () => {
    const text = [drainLine('catch-up listed 1 ready PR; fast drain for #9'),
      drainLine("catch-up #9 catch-up — running the drain's single-PR fast drain 17s after the last event")].join('\n');
    expect(drainHold(text, 9)).toBeNull();
  });
  it('another producer or another PR mentioned in a result cannot clear the hold', () => {
    const text = [h2, `${HOLD_AT} other-daemon: catch-up #9 — skipped: already queued`,
      drainLine('#90 fast drain exit 0 — passed every drain gate — enqueued [outcome=enqueued]'),
      drainLine('#10 fast drain exit 0 — passed every drain gate — enqueued #9 [outcome=enqueued]')].join('\n');
    expect(drainHold(text, 9)).toEqual({ at: HOLD_AT, reason: 'stale base', head: null });
  });
});

// All host/forge/process IO is replaced; the only files read are disposable fixture log tails.
function withQueueFixture(test) {
  const root = mkdtempSync(join(tmpdir(), 'operator-why-queue-'));
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  const pr = { number: 5017, state: 'OPEN', labels: ['ready-to-merge'], headRefOid: 'a'.repeat(40) };
  const drainPath = join(root, 'workspace', 'plateau-app', '.drain-daemon', 'daemon.log');
  const graphql = vi.fn(() => JSON.stringify({ data: { repository: { pullRequest: {
    isInMergeQueue: true, mergeQueueEntry: { position: 1, state: 'AWAITING_CHECKS' },
  } } } }));
  const run = vi.fn((command, args) => {
    if (command === 'gh' && args[0] === 'pr' && args[1] === 'view') return JSON.stringify(pr);
    if (command === 'gh' && args[0] === 'api' && args[1] === 'graphql') return graphql();
    if (command === 'gh' && args[0] === 'api' && args[1] === `repos/${base.repo}/commits/${pr.headRefOid}`) return HOLD_AT;
    throw new Error(`unexpected external call: ${command} ${args.join(' ')}`);
  });
  const unexpected = () => { throw new Error('unexpected host read'); };
  const tail = vi.fn((path, { maxBytes }) => {
    expect(path.startsWith(`${root}/`)).toBe(true);
    return { text: path === drainPath ? readFileSync(path).subarray(-maxBytes).toString('utf8') : '' };
  });
  const create = overrides => createWhyReader({
    root, home: root, coordinationRoot: join(root, 'coordination'), env: {}, run,
    listFiles: () => [], readText: unexpected, pathExists: () => false, tail, listPlists: () => [], readPlist: unexpected,
    readCard: () => ({ status: 'active' }), readComments: () => [], readOwnershipSettings: unexpected, readDelegation: unexpected,
    readRequiredChecks: () => [], readChecks: () => [], readClaims: () => [], runnerLiveness: unexpected,
    readBuildHolds: () => [], readBackoffs: () => [], readPrepareFailures: () => ({ failures: {} }), readAgents: unexpected,
    listPrs: () => [], now: () => Date.parse(HOLD_AT), ...overrides,
  });
  try {
    mkdirSync(join(drainPath, '..'), { recursive: true }); writeFileSync(drainPath, '');
    return test({ root, pr, create, run, graphql, tail, drainPath, input: { pr: pr.number, repo: base.repo } });
  } finally { cwd.mockRestore(); rmSync(root, { recursive: true, force: true }); }
}

describe('why queue reader', () => {
  it('reader uses GitHub and bounds the default GraphQL call with the required fields', () => withQueueFixture(({ create, input, run, graphql }) => {
    const facts = create()(input);
    expect(facts.mergeQueue).toEqual({ inQueue: true, position: 1, state: 'AWAITING_CHECKS' });
    expect(facts.gaps).toEqual([]); expect(graphql).toHaveBeenCalledTimes(1);
    const [, args, options] = run.mock.calls.find(([, args]) => args[1] === 'graphql');
    expect(args.join(' ')).toContain('isInMergeQueue mergeQueueEntry{state position}');
    expect(args.join(' ')).toContain('pullRequest(number:5017)');
    expect(args).toContain(`owner=${base.repo.split('/')[0]}`); expect(args).toContain(`name=${base.repo.split('/')[1]}`);
    expect(options).toMatchObject({ encoding: 'utf8', timeout: 60000, maxBuffer: expect.any(Number) });
    expect(options.maxBuffer).toBeGreaterThan(0); expect(options.maxBuffer).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(facts).not.toHaveProperty('mergePosition'); expect(facts).not.toHaveProperty('mergeOrdering');
  }));

  it.each([
    ['zero position', { isInMergeQueue: true, mergeQueueEntry: { position: 0 } }],
    ['missing entry', { isInMergeQueue: true, mergeQueueEntry: null }],
    ['fractional position', { isInMergeQueue: true, mergeQueueEntry: { position: 1.5 } }],
    ['string position', { isInMergeQueue: true, mergeQueueEntry: { position: '1' } }],
    ['negative position', { isInMergeQueue: true, mergeQueueEntry: { position: -1 } }],
    ['missing membership', { mergeQueueEntry: null }],
    ['ambiguous membership', { isInMergeQueue: 'true', mergeQueueEntry: { position: 1 } }],
    ['missing PR', null],
  ])('reader records a merge queue gap for %s', (_name, answer) => withQueueFixture(({ create, input, graphql }) => {
    graphql.mockReturnValue(JSON.stringify({ data: { repository: { pullRequest: answer } } }));
    const facts = create()(input);
    expect(facts.mergeQueue).toBeNull();
    expect(facts.gaps).toEqual([expect.objectContaining({ source: 'merge queue', error: expect.any(String) })]);
    expect(facts).not.toHaveProperty('mergePosition');
    expect(explainWhy(facts).waitingFor).toBe('merge queue position unknown (GitHub read failed)');
    expect(explainWhy(facts).screen).not.toMatch(/position \d/);
  }));

  it.each(['timed out', 'permission denied', 'malformed JSON', 'oversized response'])('reader fails closed when GraphQL returns %s', failure => withQueueFixture(({ create, input, graphql }) => {
    if (failure === 'malformed JSON') graphql.mockReturnValue('{bad');
    else graphql.mockImplementation(() => { throw new Error(failure); });
    const facts = create()(input);
    expect(facts.mergeQueue).toBeNull();
    expect(facts.gaps).toEqual([expect.objectContaining({ source: 'merge queue', error: expect.any(String) })]);
    expect(explainWhy(facts).waitingFor).toBe('merge queue position unknown (GitHub read failed)');
    expect(explainWhy(facts).screen).not.toMatch(/position \d/);
    expect(facts).not.toHaveProperty('mergePosition');
  }));

  it('a false GitHub membership remains unqueued with a null entry', () => withQueueFixture(({ create, input, graphql }) => {
    graphql.mockReturnValue(JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, mergeQueueEntry: null } } } }));
    const facts = create()(input);
    expect(facts.mergeQueue).toEqual({ inQueue: false, position: null, state: null }); expect(facts.gaps).toEqual([]);
  }));

  it.each([[['review:pending']], [[]]])('a non-ready PR never reads the queue or adds a queue gap (%j)', labels => withQueueFixture(({ create, input, pr, graphql }) => {
    pr.labels = labels;
    const readQueueEntry = vi.fn(() => { throw new Error('must not read the queue'); });
    const facts = create({ readQueueEntry })(input);
    expect(facts.mergeQueue).toBeNull(); expect(readQueueEntry).not.toHaveBeenCalled(); expect(graphql).not.toHaveBeenCalled();
    expect(facts.gaps).toEqual([]);
  }));

  it('an item without a linked PR never reads the queue or adds a queue gap', () => withQueueFixture(({ create, graphql }) => {
    const readQueueEntry = vi.fn(() => { throw new Error('must not read the queue'); });
    const facts = create({ readQueueEntry })({ item: '5754', repo: base.repo });
    expect(facts.mergeQueue).toBeNull(); expect(readQueueEntry).not.toHaveBeenCalled(); expect(graphql).not.toHaveBeenCalled();
    expect(facts.gaps).toEqual([]);
  }));

  it('linked ready PR uses the injected queue reader and propagates its gap', () => withQueueFixture(({ create, pr, graphql }) => {
    const readQueueEntry = vi.fn(() => ({ inQueue: true, position: 7, state: 'QUEUED' }));
    const read = create({ readQueueEntry, listPrs: () => [{ ...pr, headRefName: 'lane/5754-fixture' }] });
    expect(read({ item: '5754', repo: base.repo }).linkedPrs[0].explanation.waitingFor).toBe('GitHub merge queue position 7 (QUEUED)');
    expect(readQueueEntry).toHaveBeenCalledTimes(1); expect(readQueueEntry).toHaveBeenCalledWith(base.repo, pr.number); expect(graphql).not.toHaveBeenCalled();
    readQueueEntry.mockImplementation(() => { throw new Error('queue offline'); });
    const failed = read({ item: '5754', repo: base.repo });
    expect(failed.linkedPrs[0].explanation.waitingFor).toBe('merge queue position unknown (GitHub read failed)');
    expect(failed.gaps).toContainEqual({ source: 'linked PR merge queue', error: 'queue offline' });
  }));

  it('reads the hold from the same bounded drain tail once, preserving lastMentionLine', () => withQueueFixture(({ create, input, pr, tail, drainPath }) => {
    const hold = drainLine(`catch-up #${pr.number} — backed off: mq-same-head-failed at head 65bc0560a (2 of 6 catch-up(s) left)`);
    const summary = drainLine(`catch-up listed 3 ready PRs; fast drain for #7747 #${pr.number}`);
    writeFileSync(drainPath, `#${pr.number} outside the tail\n${'x'.repeat(600 * 1024)}\n${hold}\n${summary}`);
    pr.headRefOid = '65bc0560a' + '0'.repeat(31);
    const facts = create({ readHoldPolicy: () => ({ enabled: true, ttlMinutes: 30 }), readQueueEntry: () => ({ inQueue: false, position: null, state: null }) })(input);
    expect(facts.drainHold).toEqual(queueHold); expect(explainWhy(facts).waitingFor).toBe(holdLine);
    expect(facts.logs.find(log => log.name === 'drain').line).toBe(summary);
    expect(tail.mock.calls.filter(([path]) => path === drainPath)).toEqual([[drainPath, { maxBytes: 512 * 1024 }]]);
  }));

  it('unreadable drain tail records a gap and never invents a hold or position', () => withQueueFixture(({ create, input }) => {
    const facts = create({ readQueueEntry: () => ({ inQueue: false }), tail: () => ({ error: 'log unreadable' }) })(input);
    expect(facts.drainHold).toBeNull(); expect(facts.gaps).toContainEqual({ source: 'log drain', error: 'log unreadable' });
    expect(explainWhy(facts).waitingFor).toBe('not in the GitHub merge queue (position unknown)');
    expect(explainWhy(facts).screen).not.toMatch(/position \d/);
  }));
});

it('reads daemon paths from plists, binds both claim kinds, and catches individual read failures', () => {
  const read = createWhyReader({
    run: () => JSON.stringify({ number: 5017, state: 'OPEN', labels: [], headRefOid: 'sha' }),
    readComments: () => { throw new Error('comments offline'); }, readRequiredChecks: () => ['unit'],
    readChecks: () => { throw new Error('checks offline'); }, listPrs: () => [],
    listFiles: () => ['pass-daemon.recovery.log'], listPlists: () => ['com.we.fix'],
    readPlist: () => ({ ProgramArguments: ['node', '/scripts/reconcile-fix-dispatch-daemon.mjs'], StandardOutPath: '/declared/fix.log' }),
    tail: path => { if (path === '/declared/fix.log') return { text: 'date #5017 skipped: held' }; throw new Error('tail offline'); },
    readClaims: () => ['fix', 'ci-heal'].map(kind => ({ meta: { repo: 'we', pr: 5017, kind, who: kind === 'fix' ? 'worker' : 'gone' } })),
    readAgents: () => [{ name: 'worker', state: 'working' }], readBuildHolds: () => [], readBackoffs: () => [],
    readPrepareFailures: () => { throw new Error('ledger corrupt'); }, now: () => 0,
  });
  const facts = read({ pr: 5017, repo: base.repo });
  expect(facts.claims.map(c => c.live)).toEqual([true, false]);
  expect(facts.logs.find(l => l.name === 'fix').path).toBe('/declared/fix.log');
  expect(facts.logs.find(l => l.name === 'fix').line).toBe('date #5017 skipped: held');
  expect(facts.gaps.map(g => g.source)).toEqual(expect.arrayContaining(['comments', 'head checks', 'prepare failures', 'log review']));
});

it('reads real cards and bounded log tails without changing a corrupt failure ledger', async () => {
  await withRealRepo(async ({ root, git }) => {
    const coordinationRoot = join(root, 'coordination');
    const cardPath = join(root, 'backlog', '5754-fixture.md');
    const logPath = join(coordinationRoot, 'build-dispatch-daemon.log');
    const failurePath = join(coordinationRoot, 'prepare-failures.json');
    mkdirSync(join(root, 'backlog'), { recursive: true }); mkdirSync(coordinationRoot);
    writeFileSync(cardPath, '---\nstatus: open\nkind: story\n---\n# fixture\n');
    writeFileSync(logPath, '#5754 outside tail\n' + 'x'.repeat(600 * 1024) + '\n2026-10-13 #5754 builder waiting\n');
    writeFileSync(failurePath, '{corrupt');
    const before = git(['status', '--porcelain', '--untracked-files=all']);
    const read = createWhyReader({ root, home: root, coordinationRoot, listPrs: () => [], readClaims: () => [], readBuildHolds: () => [], readBackoffs: () => [] });
    const facts = read({ item: '5754', repo: base.repo });
    expect(facts.card.status).toBe('open'); expect(facts.card.type).toBe('story');
    expect(facts.logs.find(l => l.name === 'builder').line).toBe('2026-10-13 #5754 builder waiting');
    expect(facts.gaps).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'prepare failures' })]));
    expect(readFileSync(failurePath, 'utf8')).toBe('{corrupt');
    expect(readdirSync(coordinationRoot).sort()).toEqual(['build-dispatch-daemon.log', 'prepare-failures.json']);
    expect(git(['status', '--porcelain', '--untracked-files=all'])).toBe(before);
  });
});

it('builder last mention skips JSON timing summaries', () => {
  expect(lastMentionLine('5754 parked: prepare failure\n{"timings":{"item":5754}}', { kind: 'item', id: '5754' })).toBe('5754 parked: prepare failure');
});

it('prepare holds suggest the real retry-prepare control', () => {
  const result = explainWhy({ subject: { kind: 'item', id: '7' }, repo: 'web-everything/web-everything', buildHolds: [{ reason: 'prepare-unstamped' }] });
  expect(result.suggestedOp).toContain('retry-prepare --preview');
  expect(result.screen).toContain('owner:');
  expect(result.screen).toContain('waiting for:');
  expect(result.screen).not.toContain('ownerWhy');
});

describe('delegated human hold ownership', () => {
  const human = { ...base, humanHoldDelegated: true, pr: { state: 'OPEN', labels: ['review:human'] } };
  const hold = (extra = {}, labels = []) => ({ ...human, ...extra, pr: { ...human.pr, labels: [...human.pr.labels, ...labels] } });

  it('a delegated human hold is owned by the orchestrator and names the blocker', () => {
    const out = explainWhy(hold({ checks: [{ name: 'unit', conclusion: 'failure' }] }, ['red-team:pending']));
    expect(out.owner).toBe('orchestrator (R1035)');
    expect(out.waitingFor).toBe('human hold; blocker: CI failing: unit, red-team:pending');
    expect(out.suggestedOp).toBeNull();
    expect(out.sections.find(s => s.name === 'owner').lines).toEqual([
      'owner: orchestrator (R1035)', 'waiting for: human hold; blocker: CI failing: unit, red-team:pending',
    ]);
    expect(out.screen).toContain('owner: orchestrator (R1035)');
    expect(out.screen).toContain(out.waitingFor);
  });

  it.each([
    [true, 'fix daemon (worker)', 'fix round in progress', null],
    [false, 'nobody (stale fix claim)', 'stale fix claim', 'clear-claim'],
    [null, 'unknown', 'fix claim liveness unavailable', null],
  ])('delegated hold: claim rows come first (live=%s)', (live, owner, waitingFor, suggestion) => {
    const facts = hold({ claims: [{ live, session: 'worker', kind: 'fix' }], advisoryHeadMove: { owed: true, head: HEAD7 }, advisoryReviewOnHumanHandoff: 'on' }, ['review:changes', 'review:pending']);
    const out = explainWhy(facts);
    expect(out.owner).toBe(owner); expect(out.waitingFor).toBe(waitingFor);
    if (suggestion) expect(out.suggestedOp).toContain(suggestion); else expect(out.suggestedOp).toBeNull();
  });

  it('delegated hold: advisory re-run beats changes and pending', () => {
    const out = explainWhy(hold({ advisoryHeadMove: { owed: true, head: HEAD7 }, advisoryReviewOnHumanHandoff: 'on' }, ['review:changes', 'review:pending']));
    expect(out.owner).toBe('review daemon'); expect(out.waitingFor).toBe('advisory re-run on f7c7dcd37'); expect(out.suggestedOp).toBeNull();
  });

  it.each([
    ['review:changes', 'fix daemon', 'fix dispatch', 'fix'],
    ['review:pending', 'review daemon', 'review', 'review'],
  ])('delegated hold: review:changes and review:pending name their daemon (%s)', (label, owner, waitingFor, daemon) => {
    const facts = hold({ advisoryHeadMove: { unreadable: true }, advisoryReviewOnHumanHandoff: 'on' }, [label]);
    const out = explainWhy(facts);
    expect(out.owner).toBe(owner); expect(out.waitingFor).toBe(waitingFor); expect(out.suggestedOp).toBeNull();
    const refused = explainWhy({ ...facts, logs: [{ name: daemon, line: 'refused: held' }] });
    expect(refused.owner).toBe(owner); expect(refused.waitingFor).toBe('refused: held'); expect(refused.suggestedOp).toContain('rearm --preview');
  });

  it('delegated hold with no blocker suggests unpark', () => {
    const out = explainWhy(human);
    expect(out.owner).toBe('orchestrator (R1035)'); expect(out.waitingFor).toBe('human review / park');
    expect(out.suggestedOp).toBe(explainWhy({ ...human, humanHoldDelegated: false }).suggestedOp);
    expect(out.suggestedOp).toContain('unpark --preview');
  });

  it('round cap suggests grant-rounds even with a blocker', () => {
    const out = explainWhy(hold({ logs: [{ name: 'fix', line: 'refused: round-cap reached' }] }, ['red-team:blocked']));
    expect(out.owner).toBe('orchestrator (R1035)'); expect(out.waitingFor).toBe('human hold; blocker: red-team:blocked');
    for (const flag of ['grant-rounds --preview', '--kind=fix --n=1', '--actor=<login>', '--channel=<where>', '--reason="<why>"']) expect(out.suggestedOp).toContain(flag);
  });

  it('a blocker removes the suggestion', () => {
    expect(explainWhy(hold({}, ['red-team:blocked'])).suggestedOp).toBeNull();
  });

  it('delegated hold does not fall to the drain row', () => {
    const out = explainWhy(hold({ mergeQueue: { inQueue: true, position: 1 } }, ['ready-to-merge']));
    expect(out.owner).toBe('orchestrator (R1035)'); expect(out.waitingFor).toBe('human review / park');
  });

  it.each(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'])('delegated blocker list: %s matches upper case and retains both check names', conclusion => {
    const out = explainWhy(hold({ checks: [
      { name: 'unit', conclusion: conclusion.toUpperCase() }, { name: 'lint', conclusion },
      ...['pending', 'missing', 'success', 'neutral', 'skipped'].map(value => ({ name: value, conclusion: value })),
    ] }));
    expect(out.waitingFor).toBe('human hold; blocker: CI failing: unit, lint'); expect(out.suggestedOp).toBeNull();
  });

  it.each([false, true])('delegated blocker list: exact order with unavailable=%s', checksUnavailable => {
    const out = explainWhy(hold({ checksUnavailable, checks: [{ name: 'unit', conclusion: 'FAILURE' }], advisoryHeadMove: { unreadable: true }, advisoryReviewOnHumanHandoff: 'on' }, ['red-team:pending', 'red-team:blocked']));
    expect(out.waitingFor).toBe(`human hold; blocker: ${checksUnavailable ? 'required checks unavailable' : 'CI failing: unit'}, red-team:blocked, red-team:pending, advisory unreadable`);
    expect(out.suggestedOp).toBeNull();
  });

  it.each(['off', undefined])('delegated blocker list: advisory unreadable is excluded with setting %s', advisoryReviewOnHumanHandoff => {
    expect(explainWhy(hold({ advisoryHeadMove: { unreadable: true }, advisoryReviewOnHumanHandoff })).waitingFor).toBe('human review / park');
  });

  it('delegated blocker list: pending and missing checks are excluded', () => {
    const out = explainWhy(hold({ checks: [{ name: 'pending', status: 'IN_PROGRESS' }, { name: 'missing', conclusion: 'missing' }] }));
    expect(out.waitingFor).toBe('human review / park'); expect(out.suggestedOp).toContain('unpark --preview');
  });

  it('delegation does not change closed, stand-down or send-back rows', () => {
    const sendBack = { ...hold({ operatorLogins: ['operator'], headCommittedDate: '2026-11-30T11:00:00Z' }),
      pr: { ...human.pr, comments: [{ author: { login: 'operator' }, createdAt: '2026-11-30T12:00:00Z', body: '🔁 review — changes requested' }] } };
    for (const facts of [
      { ...human, pr: { ...human.pr, state: 'CLOSED' } }, { ...human, pr: { ...human.pr, state: 'MERGED' } },
      hold({ standDown: { reason: 'judgment' }, claims: [{ live: true }] }), sendBack,
      { ...sendBack, claims: [{ live: true, session: 'fixer' }] }, { ...sendBack, logs: [{ name: 'fix', line: 'refused: round-cap reached' }] },
    ]) expect(explainWhy(facts)).toEqual(explainWhy({ ...facts, humanHoldDelegated: undefined }));
  });

  it.each([false, null, 1, 'true', true])('only boolean true delegates (%s)', humanHoldDelegated => {
    const cases = [
      hold({ claims: [{ live: true, session: 'worker' }] }), hold({ advisoryHeadMove: { owed: true, head: HEAD7 }, advisoryReviewOnHumanHandoff: 'on' }),
      hold({ advisoryHeadMove: { unreadable: true }, advisoryReviewOnHumanHandoff: 'on' }), hold({}, ['review:changes']), hold({}, ['review:pending']), human,
    ];
    for (const facts of cases) {
      const input = humanHoldDelegated === true ? { ...facts, pr: { ...facts.pr, labels: facts.pr.labels.filter(l => l !== 'review:human') } } : facts;
      expect(explainWhy({ ...input, humanHoldDelegated })).toEqual(explainWhy({ ...input, humanHoldDelegated: undefined }));
    }
  });
});

const standingDelegation = { delivery: { orchestratorDelegatesJudgement: { value: 'Delegate approval judgment.' } } };
describe('delegationStands table', () => {
  it.each([
    ['standing', standingDelegation, true], ['key absent', { delivery: {} }, false],
    ...['', '   \n\t', null, 1, true, {}].map(value => [`invalid value ${JSON.stringify(value)}`, { delivery: { orchestratorDelegatesJudgement: { value } } }, false]),
    ...['operator', null, {}, [], { value: null }, { value: 'operator' }, { value: 'orchestrator ' }].map(value => [`switch malformed or revoked ${JSON.stringify(value)}`, { delivery: { ...standingDelegation.delivery, humanApprovalDelegation: value } }, false]),
    ['switch orchestrator', { delivery: { ...standingDelegation.delivery, humanApprovalDelegation: { value: 'orchestrator' } } }, true],
    ['changed prose still stands', { delivery: { orchestratorDelegatesJudgement: { value: 'Edited prose is not revocation.' } } }, true],
    ['null', null, false], ['array', [], false], ['string', 'delegated', false], ['missing document', undefined, false],
  ])('%s', (_name, doc, expected) => expect(delegationStands(doc)).toBe(expected));
});

// Every external read is injected. Filesystem reads are confined to this disposable home.
function withDelegationFixture(test) {
  const root = mkdtempSync(join(tmpdir(), 'operator-why-delegation-'));
  const pr = { number: 5017, state: 'OPEN', labels: ['review:human'], headRefOid: HEAD7, comments: [] };
  const readText = vi.fn(path => {
    if (!path.startsWith(`${root}/`)) throw new Error('fixture refused a host read');
    return readFileSync(path, 'utf8');
  });
  const readDelegation = vi.fn(() => standingDelegation);
  const create = overrides => createWhyReader({
    root, home: root, coordinationRoot: join(root, 'coordination'), env: {},
    run: (command, args) => {
      if (command === 'gh' && args[0] === 'pr' && args[1] === 'view') return JSON.stringify(pr);
      if (command === 'gh' && args[0] === 'api' && args[1] === `repos/${base.repo}/commits/${HEAD7}`) return '2026-11-30T11:00:00Z';
      throw new Error(`unexpected external call: ${command} ${args.join(' ')}`);
    },
    readText, pathExists: () => false, listFiles: () => [], listPlists: () => [], readPlist: () => { throw new Error('unexpected plist read'); },
    tail: () => ({ text: '' }), readCard: () => ({ status: 'active' }), readComments: () => [],
    readDelegation, readOwnershipSettings: () => ({ advisoryReviewOnHumanHandoff: { value: 'off' } }),
    readRequiredChecks: () => ['unit'], readChecks: () => [{ name: 'unit', conclusion: 'SUCCESS' }],
    readClaims: () => [], readBuildHolds: () => [], readBackoffs: () => [], readPrepareFailures: () => ({ failures: {} }),
    readAgents: () => { throw new Error('unexpected agent read'); }, listPrs: () => [], now: () => Date.parse('2026-11-30T12:00:00Z'), ...overrides,
  });
  const settingsPath = join(root, 'workspace', '.operations', 'handoff', 'operator-settings.json');
  try { return test({ root, pr, create, readText, readDelegation, settingsPath }); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

describe('delegation reader', () => {
  const input = { pr: 5017, repo: base.repo };
  it('WE_OPERATOR_SETTINGS wins over the injected home', () => withDelegationFixture(({ root, create, readText }) => {
    const path = join(root, 'override.json'); writeFileSync(path, JSON.stringify(standingDelegation));
    const facts = create({ readDelegation: undefined, env: { WE_OPERATOR_SETTINGS: path } })(input);
    expect(facts.humanHoldDelegated).toBe(true); expect(facts.gaps).toEqual([]); expect(readText.mock.calls).toEqual([[path]]);
  }));

  it('uses the home fallback path', () => withDelegationFixture(({ create, readText, settingsPath }) => {
    mkdirSync(join(settingsPath, '..'), { recursive: true }); writeFileSync(settingsPath, JSON.stringify(standingDelegation));
    const facts = create({ readDelegation: undefined })(input);
    expect(facts.humanHoldDelegated).toBe(true); expect(facts.gaps).toEqual([]); expect(readText.mock.calls).toEqual([[settingsPath]]);
  }));

  it.each(['missing', 'unreadable', 'non-JSON', 'timed-out'])('%s settings fail closed with a delegation setting gap', failure => withDelegationFixture(({ create, settingsPath }) => {
    if (failure === 'non-JSON') { mkdirSync(join(settingsPath, '..'), { recursive: true }); writeFileSync(settingsPath, '{bad'); }
    const overrides = { readDelegation: undefined };
    if (failure === 'unreadable' || failure === 'timed-out') overrides.readText = () => { throw new Error(failure); };
    const facts = create(overrides)(input);
    expect(facts.humanHoldDelegated).toBe(false);
    expect(facts.gaps).toEqual([expect.objectContaining({ source: 'delegation setting', error: expect.any(String) })]);
    const out = explainWhy(facts); expect(out.owner).toBe('operator'); expect(out.waitingFor).toBe('human review / park');
    expect(out.screen).toContain('delegation setting');
  }));

  it.each([{}, null, [], 'orchestrator', true])('a parsed but wrong-shaped document gives false with no gap (%j)', doc => withDelegationFixture(({ create, settingsPath }) => {
    mkdirSync(join(settingsPath, '..'), { recursive: true }); writeFileSync(settingsPath, JSON.stringify(doc));
    const facts = create({ readDelegation: undefined })(input);
    expect(facts.humanHoldDelegated).toBe(false); expect(facts.gaps).toEqual([]);
  }));

  it('applies delegationStands to the injected document on every read', () => withDelegationFixture(({ create, readDelegation, readText }) => {
    const read = create();
    expect(read(input).humanHoldDelegated).toBe(true);
    readDelegation.mockReturnValue({ delivery: { ...standingDelegation.delivery, humanApprovalDelegation: { value: 'operator' } } });
    expect(read(input).humanHoldDelegated).toBe(false);
    readDelegation.mockImplementation(() => { throw new Error('settings offline'); });
    const facts = read(input);
    expect(facts.humanHoldDelegated).toBe(false); expect(facts.gaps).toContainEqual({ source: 'delegation setting', error: 'settings offline' });
    expect(readDelegation).toHaveBeenCalledTimes(3); expect(readText).not.toHaveBeenCalled();
  }));

  it('a PR without review:human never reads delegation', () => withDelegationFixture(({ create, pr, readDelegation, readText }) => {
    pr.labels = ['review:pending'];
    expect(create()(input).humanHoldDelegated).not.toBe(true);
    expect(readDelegation).not.toHaveBeenCalled(); expect(readText).not.toHaveBeenCalled();
  }));

  it('linked PR uses the injected delegation reader', () => withDelegationFixture(({ create, pr, readDelegation, readText }) => {
    const read = create({ listPrs: () => [{ ...pr, headRefName: 'lane/5754-fixture' }] });
    const facts = read({ item: '5754', repo: base.repo });
    expect(facts.linkedPrs[0].explanation.owner).toBe('orchestrator (R1035)');
    expect(explainWhy(facts).owner).toBe('orchestrator (R1035)');
    expect(readDelegation).toHaveBeenCalledTimes(1); expect(readText).not.toHaveBeenCalled();
    readDelegation.mockImplementation(() => { throw new Error('delegation offline'); });
    const failed = read({ item: '5754', repo: base.repo });
    expect(failed.linkedPrs[0].explanation.owner).toBe('operator');
    expect(failed.gaps).toContainEqual({ source: 'linked PR delegation setting', error: 'delegation offline' });
    expect(readText).not.toHaveBeenCalled();
  }));
});

const readyHoldFacts = extra => ({ ...base, ...qualifyingFacts,
  pr: { ...qualifyingFacts.pr, labels: ['ready-to-merge'] }, drainHold: queueHold, mergeQueue: { inQueue: false }, ...extra });
const ignoredHolds = [
  ['hold time unreadable', { drainHold: { ...queueHold, at: 'garbage' } }],
  ['read time unknown', { readAtMs: NaN }],
  ['hold time in the future', { drainHold: { ...queueHold, at: '2026-12-06T20:56:00Z' } }],
  ...[null, { enabled: true, ttlMinutes: 0 }, { enabled: true, ttlMinutes: 1441 }, { enabled: true, ttlMinutes: '30' },
    { enabled: 'true', ttlMinutes: 30 }, { enabled: true, ttlMinutes: 30.5 }].map(drainHoldPolicy => ['TTL unknown', { drainHoldPolicy }]),
  ['miss-backoff disabled', { drainHoldPolicy: { enabled: false, ttlMinutes: 30 } }],
  ...[null, ''].map(headRefOid => ['head unknown', { pr: { labels: ['ready-to-merge'], headRefOid } }]),
  ['hold head malformed', { drainHold: { ...queueHold, head: 'xyz' } }],
  ['head moved', { drainHold: { ...queueHold, head: 'aaaaaaaaa' } }],
  ['head date unknown', { headCommittedDate: null }],
  ['older than the head commit', { headCommittedDate: '2026-12-06T20:52:00Z' }],
  ['older than 30 min', { readAtMs: Date.parse('2026-12-06T21:30:00Z') }],
];
describe('why ready-to-merge precedence', () => {
  it.each([
    ['P1 unreadable checks beat the queue position', { checksUnavailable: true }, 'required checks unavailable'],
    ['P2 failing CI beats the queue position', { checks: [{ name: 'unit', conclusion: 'failure' }] }, 'CI'],
  ])('%s', (_name, extra, expected) => {
    const out = explainWhy(readyHoldFacts({ ...extra, mergeQueue: { inQueue: true, position: 1, state: 'AWAITING_CHECKS' } }));
    expect(out.waitingFor).toBe(expected); expect(out.suggestedOp).toBeNull();
    expect(queueSection(out).join(' ')).toContain('position 1');
  });
  it('P2b failing CI beats a drain hold', () => {
    expect(explainWhy(readyHoldFacts({ checks: [{ name: 'unit', conclusion: 'failure' }] })).waitingFor).toBe('CI');
  });
  it('P4 stale base beats a drain hold and keeps refresh', () => {
    const out = explainWhy(readyHoldFacts({ logs: [{ name: 'drain', line: 'behind main' }] }));
    expect(out.waitingFor).toBe('behind main'); expect(out.suggestedOp).toContain('refresh');
  });
  it.each(ignoredHolds)('P5b ignored holds fall to not-queued: %s (%j)', (reason, extra) => {
    const out = explainWhy(readyHoldFacts(extra));
    expect(out.waitingFor).toBe('not in the GitHub merge queue (position unknown)');
    expect(queueSection(out).at(-1)).toBe(`last drain hold: ${extra.drainHold?.reason ?? queueHold.reason}${(extra.drainHold ?? queueHold).head ? ` at head ${(extra.drainHold ?? queueHold).head}` : ''} (drain log ${(extra.drainHold ?? queueHold).at}); ignored: ${reason}`);
    expect(out.suggestedOp).toBeNull();
  });
  it.each([['CLOSED', ['ready-to-merge'], 'nobody', 'nothing (closed)'], ['OPEN', ['review:pending'], 'review daemon', 'review']])('hold does not change earlier rules: %s %j', (state, labels, owner, waitingFor) => {
    const out = explainWhy(readyHoldFacts({ pr: { ...qualifyingFacts.pr, state, labels } }));
    expect(out.owner).toBe(owner); expect(out.waitingFor).toBe(waitingFor);
    if (labels[0] !== 'ready-to-merge') expect(queueSection(out)).toContain(holdLine);
  });
});
describe('holdStatus', () => {
  it.each(ignoredHolds)('fails closed: %s (%j)', (ignored, extra) => {
    expect(holdStatus(readyHoldFacts(extra))).toEqual({ qualifies: false, ignored });
  });
  it('no hold has no ignore reason', () => expect(holdStatus({})).toEqual({ qualifies: false, ignored: null }));
  it.each([
    { drainHold: { ...queueHold, head: '65BC0560A' } },
    { drainHold: { ...queueHold, head: null } },
    { drainHold: { ...queueHold, head: null }, headCommittedDate: HOLD_AT },
  ])('accepts matching heads and headless evidence at or after the commit: %j', extra => {
    expect(holdStatus(readyHoldFacts(extra))).toEqual({ qualifies: true, ignored: null });
  });
  it.each([
    [{ ...queueHold, at: 'garbage', head: 'aaaaaaaaa' }, null, 'hold time unreadable'],
    [{ ...queueHold, head: 'aaaaaaaaa' }, null, 'TTL unknown'],
  ])('first failure wins: %j', (drainHold, drainHoldPolicy, ignored) => {
    expect(holdStatus(readyHoldFacts({ drainHold, drainHoldPolicy })).ignored).toBe(ignored);
  });
  it.each([[30, 30 * 60000, false], [30, 30 * 60000 - 1, true], [5, 6 * 60000, false], [5, 4 * 60000, true], [1440, 20 * 60 * 60000, true]])('TTL %i at age %i qualifies=%s', (ttlMinutes, age, qualifies) => {
    expect(holdStatus(readyHoldFacts({ drainHoldPolicy: { enabled: true, ttlMinutes }, readAtMs: Date.parse(HOLD_AT) + age })))
      .toEqual({ qualifies, ignored: qualifies ? null : `older than ${ttlMinutes} min` });
  });
});
function fixtureHold(pr, drainPath, head = '65bc0560a') {
  pr.headRefOid = qualifyingFacts.pr.headRefOid;
  writeFileSync(drainPath, drainLine(`catch-up #${pr.number} — backed off: mq-same-head-failed at head ${head} (2 of 6 catch-up(s) left)`));
}
describe('why hold policy reader', () => {
  it.each(['ready with hold', 'ready without hold', 'review with hold'])('reader reads the hold policy only for a ready PR with a hold: %s', kind => withQueueFixture(({ create, input, pr, drainPath }) => {
    if (kind !== 'ready without hold') fixtureHold(pr, drainPath);
    if (kind === 'review with hold') pr.labels = ['review:pending'];
    const readHoldPolicy = vi.fn(() => ({ enabled: true, ttlMinutes: 30 }));
    const facts = create({ readHoldPolicy })(input);
    expect(readHoldPolicy).toHaveBeenCalledTimes(kind === 'ready with hold' ? 1 : 0);
    expect(facts.readAtMs).toBe(Date.parse(HOLD_AT));
  }));
  it('throwing policy adds a gap and ignores the hold as TTL unknown', () => withQueueFixture(({ create, input, pr, drainPath }) => {
    fixtureHold(pr, drainPath);
    const facts = create({ readHoldPolicy: () => { throw new Error('policy offline'); }, readQueueEntry: () => ({ inQueue: false }) })(input);
    expect(facts.drainHoldPolicy).toBeNull(); expect(facts.gaps).toContainEqual({ source: 'drain hold policy', error: 'policy offline' });
    expect(holdStatus(facts).ignored).toBe('TTL unknown');
    expect(explainWhy(facts).waitingFor).toBe('not in the GitHub merge queue (position unknown)');
  }));
  it('default hold policy resolves through the injected env', () => withQueueFixture(({ create, input, pr, drainPath, root }) => {
    fixtureHold(pr, drainPath);
    const env = { WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') };
    const resolveEnqueueSetting = vi.fn(() => ({ catchUp: { missBackoff: { enabled: true, ttlMinutes: 5 } } }));
    expect(create({ env, resolveEnqueueSetting })(input).drainHoldPolicy).toEqual({ enabled: true, ttlMinutes: 5 });
    expect(resolveEnqueueSetting).toHaveBeenCalledTimes(1); expect(resolveEnqueueSetting.mock.calls[0][0].env).toBe(env);
  }));
  it.each([false, true])('real resolver parity and malformed lower-layer fallback: malformed=%s', malformed => withQueueFixture(({ create, input, pr, drainPath, root }) => {
    fixtureHold(pr, drainPath);
    const env = { WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') };
    if (malformed) writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{bad');
    // Replace checkout settings IO; the resolver and cascade remain real.
    const settings = vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {} });
    try {
      const options = malformed ? { resolveEnqueueSetting: ({ env }) => resolveEnqueueOnEventSetting({ env, tool: { catchUp: { missBackoff: 'garbage' } } }) } : {};
      const facts = create({ env, ...options })(input);
      expect(facts.drainHoldPolicy).toEqual(malformed ? { enabled: true, ttlMinutes: 30 } : resolveEnqueueOnEventSetting({ env }).catchUp.missBackoff);
      expect(facts.gaps).toEqual([]); expect(holdStatus(facts)).toEqual({ qualifies: true, ignored: null });
    } finally { settings.mockRestore(); }
  }));
  it('linked PR uses the injected hold policy', () => withQueueFixture(({ create, pr, drainPath }) => {
    fixtureHold(pr, drainPath);
    const readHoldPolicy = vi.fn(() => ({ enabled: true, ttlMinutes: 30 }));
    const facts = create({ readHoldPolicy, readQueueEntry: () => ({ inQueue: false }), listPrs: () => [{ ...pr, headRefName: 'lane/5754-fixture' }] })({ item: '5754', repo: base.repo });
    expect(readHoldPolicy).toHaveBeenCalledTimes(1); expect(facts.linkedPrs[0].explanation.waitingFor).toBe(holdLine);
  }));
  it('why ignores a stale drain hold end to end', () => withQueueFixture(({ create, input, pr, drainPath }) => {
    fixtureHold(pr, drainPath, 'aaaaaaaaa');
    const declaration = whyOperation({ readWhy: create({ readHoldPolicy: () => ({ enabled: true, ttlMinutes: 30 }), readQueueEntry: () => ({ inQueue: false }) }) });
    const read = declaration.steps[0].step.fn({ input });
    const out = declaration.steps[1].step.fn({ findings: { read } });
    expect(out.screen).toContain('; ignored: head moved');
    expect(out.waitingFor).toBe('not in the GitHub merge queue (position unknown)'); expect(out.screen).not.toMatch(/position \d/);
  }));
});
