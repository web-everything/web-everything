// A point sends a change back for what it can do (`sendBackCase`); a listed point is reported and written on the
// repair list, and is not asked of the repairer.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SEND_BACK_ANSWERS, SEND_BACK_CASES, VERDICTS, buildSubjectMandate, deriveVerdict, earnsRound, foldRedTeamVerdict, isListedPoint,
  normalizeFinding, normalizeFindings, sendsBack,
} from '../jury-core.mjs';
import { renderPanelComment } from '../review-render.mjs';
import { splitListedPoints } from '../listed-points.mjs';
import { selectApprovalPreventionFindings } from '../approval-prevention-notice.mjs';
import { renderAdvisoryNote, scopedRereviewFacts } from '../../operations/review-pr.mjs';
import { reduceReview } from '../../review-core-cli.mjs';
import { reducePanelRound } from '../converge-core.mjs';
import { findingHeldVerdict, replayPrRounds } from '../review-round-rules.mjs';
import { buildLedgerEvent, EVENT_TYPES, parseLedgerEvents, serializeLedgerEvent } from '../verdict-ledger.mjs';
import { repairListPath, writeRepairList } from '../repair-list.mjs';
import { renderFixPack } from '../../conveyor/fix-context-pack.mjs';
import { buildRoundHistory, renderRoundHistory } from '../../conveyor/fix-round-history.mjs';
import { gqlAccount } from './helpers/our-account-facts.mjs';
import { parseFindings } from '../../operations/coroner-rounds.mjs';

// A point with no routing answers, and the same point answered as repairable later.
const unansweredPoint = { summary: 'log line is vague', file: 'a.mjs', line: 3, impactIfUnfixed: 'cosmetic', sendBackCase: 'none', securityReachableToday: false, category: 'correctness/logs' };
const answers = { introduced: true, worseThanBase: false, parallelizable: true };
const listedPoint = { ...unansweredPoint, ...answers };
const askedPoint = { summary: 'guard is inverted', file: 'b.mjs', line: 9, impactIfUnfixed: 'broken', sendBackCase: '4', category: 'correctness/logic',prevention: 'test it', preventionCaptured: true };

describe('which points send a change back', () => {
  const routedNone = { ...listedPoint, category: 'logs', impactIfUnfixed: 'degraded', worseThanBase: true, parallelizable: false };

  it.each([['security', VERDICTS.CHANGES], ['correctness', VERDICTS.ACCEPT]])('the panel round of the %s lens reads an answer of none as %s', (lens, verdict) => {
    const out = reducePanelRound({}, { read: { ok: true }, panel: { absentMandatory: [], mandatoryLenses: [lens], lensResults: [{ lens, ok: true, findings: [routedNone] }] } });
    expect(out.lensVerdicts).toEqual({ [lens]: verdict });
    expect(out.verdict).toBe(verdict);
  });

  it.each(['security', 'security/logs'])('a point stamped %s sends back, read once or twice', (category) => {
    const f = { ...routedNone, category };
    expect(reduceReview({ findings: [f] }).verdict).toBe(VERDICTS.CHANGES);
    for (const point of [f, normalizeFinding(f), normalizeFinding(normalizeFinding(f))]) expect(sendsBack(point)).toBe(true);
    expect(normalizeFinding(f)).not.toHaveProperty('sendBackCase');
  });

  it.each([
    ['Links for repeated lines name a place in a list, not one entry.', 'When the list changes, a saved link can open another entry. The existing case checks one snapshot only.'],
    ["The pagination model follows the current page's link despite PG-7 requiring that pressing it do nothing.", 'Whenever numbered pagination uses param, activate() handles links before checking whether the requested page is current, so pressing the current number records navigation. No case presses a number link.'],
  ])('a recorded low point of the correctness seat stays listed: %s', (summary, failure_scenario) => {
    const f = { ...routedNone, category: 'correctness/logic', summary, failure_scenario };
    expect(isListedPoint(f)).toBe(true);
    expect(reduceReview({ findings: [f] }).verdict).toBe(VERDICTS.ACCEPT);
  });

  it('the parked review loop drops an answer of none of the security lens before it reduces', () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../workflows/review-parked-prs.mjs'), 'utf8');
    const source = src.match(/^function withoutUnreadAnswers\([\s\S]*?^}$/m)[0];
    const clean = new Function(`${source}; return withoutUnreadAnswers;`)();
    const handed = (lens) => JSON.parse(JSON.stringify({ findings: clean([routedNone], lens) }));
    expect(reduceReview(handed('security')).verdict).toBe(VERDICTS.CHANGES);
    expect(reduceReview(handed('correctness')).verdict).toBe(VERDICTS.ACCEPT);
    expect(src).toContain('findings: withoutUnreadAnswers(r.findings, r.lens)');
  });

  it.each(['cosmetic', 'degraded'])('`none` rated %s is listed, and alone it accepts', (impactIfUnfixed) => {
    const f = { ...listedPoint, impactIfUnfixed };
    expect(sendsBack(f)).toBe(false);
    expect(isListedPoint(f)).toBe(true);
    expect(deriveVerdict({ findings: [f] })).toBe(VERDICTS.ACCEPT);
    expect(findingHeldVerdict(f, { basisLenses: ['correctness'] })).toBe(false);
  });

  it.each([
    ['rated broken', { impactIfUnfixed: 'broken' }],
    ['rated unrecoverable', { impactIfUnfixed: 'unrecoverable' }],
    ...['1', '2', '3', '4', 'tests', 'purpose', 'late', 1, 4].map((a) => [`answer ${JSON.stringify(a)}`, { sendBackCase: a }]),
    ...['5', 5, '', 'NONE', 'constructor', 'toString', true, ['none'], null, undefined].map((a) => [`unreadable answer ${JSON.stringify(a)}`, { sendBackCase: a }]),
    ...['minor', 'constructor', ['cosmetic'], null, undefined].map((r) => [`unreadable rating ${JSON.stringify(r)}`, { impactIfUnfixed: r }]),
    ['a way in flagged', { securityReachableToday: true }],
    ['a way in flagged as text', { securityReachableToday: 'yes' }],
    ['a security class', { findingClass: 'security-reachable-today' }],
    ['a second security class', { alsoClasses: ['attacker-same-user'] }],
    ...[undefined, null, 'false', 0, '', 'no'].map((v) => [`the way-in answer ${JSON.stringify(v)}`, { securityReachableToday: v }]),
    ...['Blocker', ' blocker', 'Carve-out', 'nit ', 'invented', '', ['blocker'], ['nit', 'blocker'], true].map((d) => [`the disposition ${JSON.stringify(d)}`, { disposition: d }]),
    ...['Security-reachable-today', ' attacker-same-user', 'security', '', ['coverage-or-style']].map((c) => [`the class ${JSON.stringify(c)}`, { findingClass: c }]),
    ...['attacker-same-user', 'coverage-or-style', '', {}, ['Attacker-same-user'], ['invented'], [null]].map((c) => [`the further classes ${JSON.stringify(c)}`, { alsoClasses: c }]),
    ...['Likely: (1) somebody could get in, an empty value passes.', 'Unlikely. (1) Somebody could get in: by the port.', 'Somebody could get in: an empty value passes the guard.',
      'Anyone can get in by the port.', 'This is a way in: the port is open.', 'A secret could get out by the log.', 'Held-back text can get out here.', 'An assertion was loosened: this is a gamed test.',
      'The test was gamed.', 'It narrows the assertion.', 'A green that was gamed.', 'Rare, but (2) lost for good.', 'As said [case 3], work stops.', 'Likely ( 4 ) by a run.', 'Both apply here (1 and 4).'].map((words) => [`the words ${words}`, { failure_scenario: words }]),
    ['text opening with (1)', { failure_scenario: '(1) somebody could get in by the open port' }],
    ['text naming send-back case 3', { failure_scenario: 'This is send-back case 3: work stops.' }],
    ['title naming case two', { summary: 'case two: the file is lost' }],
    ['text naming case (4)', { failure_scenario: 'Case (4), the run shows it' }],
    ...['Send-back case `1`: a way in.', 'Send-back **case** **3**', 'This is `sendBackCase: 1`.', 'sendBackCase=2', 'SEND_BACK_CASE 4', 'Case no. 2, lost.', 'Cases 2/3', 'It is case\u00a01.', 'case "two"', 'Case IV',
      'Send-back (1): a way in.', 'The first send-back case, by the open port.', 'It sends the change back, as number 4 says.', 'Send-back reason: two.', 'Sent back under (3)', 'No send-back case but 3, lost for good.',
      '(1 and 4) a way in, and it breaks', '2 or 3 - lost', '1 to 3: all of them', '1 - somebody could get in', '1 \u2013 a way in', '**2** \u2014 lost', '`3`: locked out', '[4] the run shows it', '- 2. lost'].map((words) => [`the words ${words}`, { failure_scenario: words }]),
  ])('still sends back: %s', (_name, change) => {
    const f = { ...unansweredPoint, ...change };
    expect(sendsBack(f)).toBe(true);
    expect(sendsBack(f)).toBe(earnsRound(f));
    expect(deriveVerdict({ findings: [f] })).toBe(VERDICTS.CHANGES);
    // With the routing answered, what speaks against `none` still drops it (a higher rating is kept beside it).
    if (!('impactIfUnfixed' in change))expect(normalizeFinding({ ...listedPoint, ...change })?.sendBackCase).not.toBe('none');
  });

  it.each([
    ['a blocker written against its own answers', { ...listedPoint, disposition: 'blocker' }],
    ['a blocker written beside answers that make one too', { ...listedPoint, worseThanBase: true, parallelizable: false, disposition: 'blocker' }],
    ['no routing answer at all', unansweredPoint],
    ...Object.keys(answers).map((k) => [`no answer to ${k}`, { ...listedPoint, [k]: undefined }]),
  ])('does not count `none` on %s', (_name, f) => {
    expect(normalizeFinding(f)).not.toHaveProperty('sendBackCase');
    expect(sendsBack(f)).toBe(true);
    expect(isListedPoint(f)).toBe(false);
    expect(deriveVerdict({ findings: [f] })).toBe(VERDICTS.CHANGES);
  });

  it.each(['No send-back case. 1 MB is the limit.', 'No send-back case: the code is right.', '1.5 seconds are lost', '2 tests repeat it', '12: the line', 'In any case none is lost.', 'Not a send-back case. In the first test the log is vague.', 'It does none of the four send-back cases.', 'None of the send-back cases: the log is vague in 2 lines.', 'In the first case the line is vague, in the second it is right.', 'The server sends back a list.', '2 and a half seconds are lost'])('keeps a point listed whose words name no case: %s', (words) => {
    expect(isListedPoint({ ...listedPoint, failure_scenario: words })).toBe(true);
    expect(sendsBack({ ...listedPoint, worseThanBase: true, parallelizable: false, failure_scenario: words })).toBe(false);
  });

  // Built from the cases the mandate shows, so a changed case text is tried here too.
  it.each(SEND_BACK_CASES.flatMap((words, i) => [
    ...['', 'Likely: ', 'Unlikely. '].map((lead) => `${lead}(${i + 1}) ${words}`),
    ...(i === 0 ? ['', 'Likely: '].map((lead) => `${lead}${words}`) : []),
  ]))('sends back a point that says a case in any of these forms: %s', (words) => {
    const f = { ...listedPoint, worseThanBase: true, parallelizable: false, failure_scenario: words };
    expect(sendsBack(f)).toBe(true);
    expect(isListedPoint(f)).toBe(false);
  });

  it.each([
    ['disposition', undefined], ['disposition', null], ['disposition', 'carve-out'], ['disposition', 'nit'],
    ['findingClass', undefined], ['findingClass', null], ['findingClass', 'coverage-or-style'], ['findingClass', 'theoretical-race'],
    ['alsoClasses', undefined], ['alsoClasses', null], ['alsoClasses', []], ['alsoClasses', ['coverage-or-style', 'live-reproduced']],
  ])('keeps a point listed beside a known harmless word: %s %j', (key, word) => {
    expect(isListedPoint({ ...listedPoint, [key]: word })).toBe(true);
  });

  it('neither sends back nor lists a confirmed broken point that is carved out: it waits for its ruling', () => {
    const f = normalizeFinding({ ...listedPoint, impactIfUnfixed: 'broken', verdict: 'CONFIRMED', sendBackCase: '4' });
    expect(f.disposition).toBe('carve-out');
    expect(sendsBack(f)).toBe(false);
    expect(isListedPoint(f)).toBe(false);
  });

  it('lists a point that only its three answers make a blocker, read once or twice', () => {
    const f = { ...listedPoint, worseThanBase: true, parallelizable: false };
    expect(earnsRound(normalizeFinding(f))).toBe(true);
    for (const point of [f, normalizeFinding(f), normalizeFinding(normalizeFinding(f))]) {
      expect(sendsBack(point)).toBe(false);
      expect(deriveVerdict({ findings: [point] })).toBe(VERDICTS.ACCEPT);
      expect(sendsBack({ ...point, sendBackCase: '4' })).toBe(true);
      expect(sendsBack({ ...point, impactIfUnfixed: 'broken' })).toBe(true);
    }
  });

  it('believes no mark that a reviewer wrote beside its own blocker', () => {
    const written = { ...listedPoint, worseThanBase: true, parallelizable: false, disposition: 'blocker', routedBlocker: true };
    const panel = (finding) => reducePanelRound({}, { read: { ok: true }, panel: { absentMandatory: [], mandatoryLenses: ['correctness'], lensResults: [{ lens: 'correctness', ok: true, findings: [finding] }] } }).lensVerdicts;
    expect(reduceReview({ findings: [written] }).verdict).toBe(VERDICTS.CHANGES);
    expect(panel(written)).toEqual({ correctness: VERDICTS.CHANGES });
    // The same point without a word of its own on the blocker is listed.
    const { disposition: _own, routedBlocker: _mark, ...routed } = written;
    expect(reduceReview({ findings: [routed] }).verdict).toBe(VERDICTS.ACCEPT);
    expect(panel(routed)).toEqual({ correctness: VERDICTS.ACCEPT });
  });

  it.each(['cosmetic', 'degraded'])('the drain normalization keeps a written blocker blocking at %s impact', (impactIfUnfixed) => {
    const written = { ...listedPoint, impactIfUnfixed, worseThanBase: true, parallelizable: false,
      disposition: 'blocker', routedBlocker: true };
    // The drain shapes panel findings with normalizeFindings before deriving each lens verdict.
    const findings = normalizeFindings(JSON.parse(JSON.stringify([written])));
    expect(deriveVerdict({ findings })).toBe(VERDICTS.CHANGES);
    expect(findings[0]).not.toHaveProperty('sendBackCase');
    expect(deriveVerdict({ findings: normalizeFindings(findings) })).toBe(VERDICTS.CHANGES);

    const { disposition: _declared, routedBlocker: _written, ...routed } = written;
    const listed = normalizeFindings([routed]);
    expect(deriveVerdict({ findings: listed })).toBe(VERDICTS.ACCEPT);
    expect(deriveVerdict({ findings: normalizeFindings(JSON.parse(JSON.stringify(listed))) })).toBe(VERDICTS.ACCEPT);
  });

  // The point stands on the same unchanged code in both rounds.
  const twoRounds = (first) => {
    const [one, two] = ['a'.repeat(40), 'b'.repeat(40)];
    const held = (finding) => ({ finding, symbol: 'log', heldVerdict: findingHeldVerdict(finding, { basisLenses: ['correctness'] }) });
    return replayPrRounds([
      { head: one, findings: [held(first)], liveVerdict: 'accept' },
      { head: two, findings: [held({ ...askedPoint, file: first.file, line: first.line, category: first.category, verdict: 'PLAUSIBLE' })],
        liveVerdict: 'changes', delta: { priorHead: one, head: two, files: { [first.file]: [500] } } },
    ], { repo: 'o/r', pr: 7 }).rounds;
  };

  it('blocks a later round that sends back a point which was only listed before', () => {
    const [first, second] = twoRounds({ ...listedPoint, worseThanBase: true, parallelizable: false });
    expect(first.rows).toMatchObject([{ status: 'tolerated', listed: true }]);
    expect(second.entries).toMatchObject([{ decision: 'block', reason: 'listed-now-sends-back' }]);
  });

  it('blocks it the same when the point went through the facts a run writes down', () => {
    const point = { ...listedPoint, worseThanBase: true, parallelizable: false };
    const facts = scopedRereviewFacts({}, { basisLenses: ['correctness'], admittedFindings: [point], verdict: 'accept' });
    const [first, second] = twoRounds(JSON.parse(JSON.stringify(facts.findings[0].finding)));
    expect(first.rows).toMatchObject([{ status: 'tolerated', listed: true }]);
    expect(second.entries).toMatchObject([{ decision: 'block', reason: 'listed-now-sends-back' }]);
  });

  it('keeps a card for one that did not earn a round before', () => {
    const [first, second] = twoRounds(listedPoint);
    expect(first.rows[0]).not.toHaveProperty('listed');
    expect(second.entries).toMatchObject([{ decision: 'card', reason: 'tolerated-on-unchanged-code' }]);
  });

  it('keeps the mark of a listed point through the ledger', () => {
    const event = { type: EVENT_TYPES.FINDING, repo: 'o/r', pr: 7, at: '2027-01-02T08:00:00Z', source: 'review-pr', headSha: 'a'.repeat(40),
      findingId: 'fi-0123456789ab', path: 'a.mjs', symbol: '', defectClass: 'logs', status: 'tolerated', round: 1, lines: [3] };
    const read = (extra) => parseLedgerEvents(serializeLedgerEvent(buildLedgerEvent({ ...event, ...extra })).line)[0];
    expect(read({ listed: true }).listed).toBe(true);
    expect(read({}).listed).toBeUndefined();
    expect(() => buildLedgerEvent({ ...event, listed: 'yes' })).toThrow();
  });

  it('never sends back a point that does not earn a round', () => {
    const nit = { ...listedPoint, sendBackCase: '4', impactIfUnfixed: 'broken', disposition: 'nit' };
    expect(earnsRound(nit)).toBe(false);
    expect(sendsBack(nit)).toBe(false);
  });

  it('keeps only a known answer through normalizeFinding', () => {
    for (const a of SEND_BACK_ANSWERS) expect(normalizeFinding({ ...listedPoint, sendBackCase: a }).sendBackCase).toBe(a);
    expect(normalizeFinding({ ...listedPoint, sendBackCase: 2 }).sendBackCase).toBe('2');
    expect(normalizeFinding({ ...listedPoint, sendBackCase: 'constructor' })).not.toHaveProperty('sendBackCase');
  });

  it('does not let a red team break read the answer', () => {
    // Fully answered and listed anywhere else, so only the red team's own rule can send it back.
    const point = { ...listedPoint, worseThanBase: true, parallelizable: false };
    expect(deriveVerdict({ findings: [point] })).toBe(VERDICTS.ACCEPT);
    expect(foldRedTeamVerdict({ ran: true, findings: [point] })).toBe(VERDICTS.CHANGES);
  });

  it('asks every seat for the answer, and limits a self-written blocker in a later round only', () => {
    const first = buildSubjectMandate({ round: 1 });
    const later = buildSubjectMandate({ round: 2 });
    for (const text of [first, later]) expect(text).toContain('Answer `sendBackCase` for EVERY finding, one of: `1`, `2`, `3`, `4`, `tests`, `purpose`, `late`, `none`.');
    for (const text of [first, later]) expect(text).toContain('`none` counts only beside an exact `false`.');
    const limit = 'In this later round, write `blocker` yourself only for a test that belongs to the repair or what it touches, and for a finding of the round before under this rule that is still open, also where the repair left it alone; a gamed test noticed elsewhere follows the limit of the later round';
    expect(later).toContain(limit);
    expect(first).not.toContain(limit);
  });
});

const comment = (extra = {}) => renderPanelComment({ findings: [listedPoint, askedPoint], verdict: VERDICTS.CHANGES, sortListed: true, ...extra });

describe('the send-back comment and the repairer', () => {
  it('puts the points that send back first and lists the rest by title and place', () => {
    const text = comment();
    expect(text).toContain('### Findings (2)');
    expect(text.indexOf('guard is inverted')).toBeLessThan(text.indexOf('<!-- listed-points -->'));
    const { body, listed, count } = splitListedPoints(text);
    expect(count).toBe(1);
    expect(listed).toContain('- `a.mjs:3` — log line is vague');
    expect(listed).toContain('don\'t repair these, and don\'t make them worse');
    expect(body).not.toContain('log line is vague');
  });

  it('is unchanged when not asked to sort, or when no point sends back', () => {
    expect(comment({ sortListed: false })).not.toContain('<!-- listed-points -->');
    expect(renderPanelComment({ findings: [listedPoint], verdict: VERDICTS.CHANGES, sortListed: true })).not.toContain('<!-- listed-points -->');
  });

  it('keeps the listed titles in the context pack when a long finding is cut', () => {
    const long = { ...askedPoint, summary: `guard is inverted ${'x'.repeat(30000)}` };
    const body = comment({ findings: [listedPoint, long] });
    const pack = renderFixPack({ pr: 1, repo: 'o/r', findings: [{ author: 'bot', body }], maxBytes: 8000 });
    expect(pack).toContain('### Listed points — don\'t repair these, and don\'t make them worse');
    expect(pack).toContain('> - `a.mjs:3` — log line is vague');
  });

  it('parses a listed point as listed and shows it to the resumed round as a title', () => {
    const parsed = parseFindings(comment());
    expect(parsed.find((f) => f.file === 'a.mjs').listed).toBe(true);
    expect(parsed.find((f) => f.file === 'b.mjs')).not.toHaveProperty('listed');
    const history = renderRoundHistory({ rounds: [{ round: 1, head: 'abc', findings: parsed }] }, { previousOnly: false });
    expect(history).toContain('don\'t repair these, and don\'t make them worse');
    expect(history.indexOf('log line is vague')).toBeGreaterThan(history.indexOf('don\'t repair these'));
  });

  it.each([
    ['the listed one comes later', ['asked', 'listed']],
    ['the listed one comes first', ['listed', 'asked']],
  ])('never folds a listed point into a different asked point at the same place: %s', (_name, order) => {
    // Two reviews of one head; in each, one of the two points is the only one.
    const bodies = { asked: comment({ findings: [askedPoint] }),
      listed: comment({ findings: [{ ...listedPoint, file: 'b.mjs', line: 9 }, { ...askedPoint, file: 'c.mjs', line: 40 }] }) };
    const history = buildRoundHistory({ comments: order.map((which, i) => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: `2027-01-02T00:0${i}:00Z`,
      body: `🔁 review — changes requested\n\nRecorded by agent (unattended review-loop)\n\nNet basis: \`${'0'.repeat(40)}..${'a'.repeat(40)}\`\n\n${bodies[which]}` })) });
    const atPlace = history.rounds.flatMap((r) => r.findings).filter((f) => f.file === 'b.mjs');
    expect(atPlace.map((f) => Boolean(f.listed)).sort()).toEqual([false, true]);
  });

  it('asks a resumed round for the same heading only when a point is listed', () => {
    const history = renderRoundHistory({ rounds: [{ round: 1, head: 'abc', findings: parseFindings(comment({ sortListed: false })) }] }, { previousOnly: false });
    expect(history).toContain('log line is vague');
    expect(history).not.toContain('don\'t repair these');
  });
});

describe('a listed point in the posted note', () => {
  const guarded = { ...listedPoint, prevention: 'lint the\nlog lines', preventionCaptured: false, failure_scenario: 'a reader\nis misled' };

  it('keeps its impact tag, its owed guard and its consequence, one line each', () => {
    const { listed } = splitListedPoints(comment({ findings: [guarded, askedPoint] }));
    expect(listed).toContain('- `a.mjs:3` — log line is vague _[impact if unfixed: cosmetic]_\n  - _Prevention (OWED — file it):_ lint the log lines\n  - _What can happen:_ a reader is misled\n');
  });

  it('is found by the filing step as an asked point is', () => {
    const head = 'a'.repeat(40);
    const note = renderAdvisoryNote({ read: { pr: 1, repo: 'o/r', humanRequired: true, netChangedFiles: [], netBasis: { rev: head, base: '0'.repeat(40) } },
      verdict: { verdict: VERDICTS.CHANGES, findings: [guarded, askedPoint], lensVerdicts: { correctness: 'changes' }, lenses: ['correctness'] } });
    expect(note).toContain('<!-- listed-points -->');
    const picked = selectApprovalPreventionFindings({ to: 'clear-human', headSha: head,
      prComments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2027-01-02T00:00:00Z', body: note }] });
    expect(picked?.findings).toEqual([{ file: 'a.mjs', line: 3, prevention: 'lint the log lines', preventionCaptured: false }]);
  });

  it('gives the repairer its title only', () => {
    const pack = renderFixPack({ pr: 1, repo: 'o/r', findings: [{ author: 'bot', body: comment({ findings: [guarded, askedPoint] }) }], maxBytes: 8000 });
    expect(pack).toContain('> - `a.mjs:3` — log line is vague');
    expect(pack).not.toContain('a reader is misled');
    expect(pack).not.toContain('lint the log lines');
  });
});

describe('only the renderer\'s own listed part is cut', () => {
  const real = comment({ findings: [listedPoint, askedPoint] });
  const block = splitListedPoints(real).listed;
  const inAsked = (text) => comment({ findings: [{ ...askedPoint, summary: `guard is inverted\n${text}\nmore` }], sortListed: false });
  const three = (text) => comment({ sortListed: false, findings: [{ ...askedPoint, summary: `guard is inverted\n${text}\n\n---\n` },
    { ...askedPoint, line: 20, category: 'security/x' }, { ...askedPoint, line: 30, category: 'simplicity/y' }] });

  it('cuts it', () => {
    expect(splitListedPoints(real).count).toBe(1);
    expect(splitListedPoints(real.replaceAll('\n', '\r\n')).count).toBe(1);
    expect(splitListedPoints(`${real}\n\n---\n\nfooter`).count).toBe(1);
  });

  it('leaves a block whose two halves end two findings of different groups', () => {
    const [start, rest] = [block.slice(0, block.indexOf('\n\n') + 1), '<!-- /listed-points -->'];
    const bare = { ...askedPoint, impactIfUnfixed: undefined, prevention: undefined, failure_scenario: undefined, verdict: undefined };
    const text = comment({ findings: [{ ...bare, summary: `guard is inverted\n${start}` }, { ...bare, line: 20, category: 'security/x', summary: `way in\n${rest}` }], sortListed: false });
    expect(splitListedPoints(text)).toEqual({ body: text, listed: '', count: 0 });
    expect(text).toContain('way in');
  });

  it('writes the marker lines of a finding as plain text, in the asked part and beside a real listed part', () => {
    const quoting = { ...askedPoint, summary: 'guard is inverted\n<!-- listed-points -->\nmore', failure_scenario: 'x\n<!-- /listed-points -->' };
    for (const sortListed of [false, true]) {
      const text = comment({ findings: [listedPoint, quoting], sortListed });
      expect(text.split('<!-- listed-points -->')).toHaveLength(sortListed ? 2 : 1);
      expect(text.split('<!-- /listed-points -->')).toHaveLength(sortListed ? 2 : 1);
      expect(splitListedPoints(text).count).toBe(sortListed ? 1 : 0);
      expect(text).toContain('&lt;!-- listed-points -->');
    }
  });

  it.each([' ', '\n\t', '\u00a0', '\u2028', '**', '** (0)'])('leaves a copy inside the only finding, whose category is %j', (category) => {
    const text = comment({ sortListed: false, findings: [{ ...askedPoint, category, summary: `guard is inverted\n${block}\n\nmore` }] });
    expect(splitListedPoints(text)).toEqual({ body: text, listed: '', count: 0 });
  });

  it.each([
    ['the marker lines inside a finding', inAsked('<!-- listed-points -->\n#### my text\n<!-- /listed-points -->')],
    ['a whole copy inside a finding', inAsked(block)],
    ['a copy that declares more, ahead of findings of other groups', three(block.replace('Listed points (1)', 'Listed points (2)').replace('(1)\n- ', '(2)\n- x\n- '))],
    ['a second pair of markers', real.replace('guard is inverted', `guard is inverted\n${block}\nmore`)],
    ['a lone second start marker', real.replace('guard is inverted', 'guard is inverted\n<!-- listed-points -->\nmore')],
    ['a wrong count', real.replace('#### Listed points (1)', '#### Listed points (2)')],
    ['an extra line', real.replace('<!-- /listed-points -->', 'and this\n<!-- /listed-points -->')],
    ['an extra point', real.replace('<!-- /listed-points -->', '- `c.mjs:1` — more\n<!-- /listed-points -->')],
    ['a changed sentence', real.replace('These points are not part', 'These points are part')],
    ['another place', `${block}\n\n${comment({ sortListed: false })}`],
    ['a wrong findings total', real.replace('### Findings (2)', '### Findings (3)')],
  ])('leaves the text whole: %s', (_name, text) => {
    expect(splitListedPoints(text)).toEqual({ body: text, listed: '', count: 0 });
    expect(parseFindings(text).filter((f) => f.listed)).toEqual([]);
  });
});

describe('the repair list', () => {
  const dirs = [];
  const dir = () => { const d = mkdtempSync(join(tmpdir(), 'repair-list-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const write = (d, extra = {}) => writeRepairList({ repo: 'o/r', pr: 7, head: 'abc', points: [{ ...listedPoint, failure_scenario: 'a reader is misled' }], runId: 'run-1', dir: d, at: '2027-01-02T00:00:00.000Z', ...extra });

  it('writes one line per point, once for the same point of the same head', () => {
    const d = dir();
    expect(write(d).added).toBe(1);
    expect(write(d, { runId: 'run-2' }).added).toBe(0);
    const lines = readFileSync(repairListPath('o/r', d), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({ repository: 'o/r', request: 7, head: 'abc', file: 'a.mjs', line: 3, title: 'log line is vague', whatCanHappen: 'a reader is misled', case: 'none', rating: 'cosmetic', needsOurMistakeFirst: null, runId: 'run-1', at: '2027-01-02T00:00:00.000Z' });
    expect(write(d, { head: 'def' }).added).toBe(1);
  });

  it.each([
    ['consequence', { failure_scenario: 'the log is wrong' }],
    ['rating', { failure_scenario: 'a reader is misled', impactIfUnfixed: 'degraded' }],
    ['case', { failure_scenario: 'a reader is misled', sendBackCase: '4' }],
  ])('keeps a second point that differs only in its %s', (_name, change) => {
    const d = dir();
    const first = { ...listedPoint, failure_scenario: 'a reader is misled' };
    expect(write(d, { points: [first, { ...first, ...change }] }).added).toBe(2);
    expect(write(d, { points: [{ ...first, ...change }] }).added).toBe(0);
    expect(write(d, { head: 'def' }).added).toBe(1);
    expect(write(d, { head: 'def', points: [{ ...first, ...change }] }).added).toBe(1);
  });

  it('starts a new line after a torn one', () => {
    const d = dir();
    write(d);
    writeFileSync(repairListPath('o/r', d), '{"torn');
    expect(write(d).added).toBe(1);
    expect(readFileSync(repairListPath('o/r', d), 'utf8').split('\n')[1]).toContain('log line is vague');
  });

  it('throws when the line cannot be read back', () => {
    const d = dir();
    expect(() => write(d, { io: { mkdir: () => {}, append: () => {}, read: () => '' } })).toThrow('1 of 1 point(s) could not be read back');
  });
});
