// Which points send a change back — INSTRUCTION TEXT ONLY. The first half pins that the text reaches every seat
// built on the shared mandate; the second half pins that the counting functions read findings as they did before.
import { describe, expect, it } from 'vitest';
import {
  IMPACT_GLOSS, IMPACT_LEVELS, PREVENTION_IMPACT_BAR, SEND_BACK_CASES, VERDICTS,
  blocksAcceptance, buildSubjectMandate, deriveVerdict, normalizeFindings,
} from '../jury-core.mjs';
import {
  GUARANTEE_NEEDS_A_TEST_RULE, MANDATE_LENSES, PANEL_LENSES, PROSE_IMPRECISION_RULE,
  buildMandate, buildPanelMandate, buildValidatorMandate,
} from '../review-core.mjs';

// Every transport a reviewer seat is briefed through: the PR reviewer, each panel lens, each second look.
const seats = [
  ['PR reviewer', buildMandate({})],
  ...PANEL_LENSES.map((lens) => [`panel ${lens}`, buildPanelMandate({ lens })]),
  ...PANEL_LENSES.map((lens) => [`later round ${lens}`, buildPanelMandate({ lens, round: 2 })]),
  ...PANEL_LENSES.map((lens) => [`validator ${lens}`, buildValidatorMandate({ lens })]),
];

// Literal on purpose: comparing against `SEND_BACK_CASES` alone would stay green if a case were emptied.
const PROMISED = [
  '(1) somebody could get in, or a secret or held-back text could get out (name the way; in doubt: yes)',
  '(2) something is lost for good or becomes public',
  '(3) we are locked out or work stops, without a tried way back',
  '(4) the change does not do what it is for, or breaks something in use today — shown by a run, a failing test, or the exact path through the code, step by step, to the wrong result',
  'A point is a `blocker`, and `broken` or above, ONLY if you can say in one sentence',
  'Every other point is `degraded` or `cosmetic`, and you still report it, with its place and what can happen',
  // A repair that can't wait: true is the default, never a forced false statement.
  'Any other point counts as repairable after the merge, so `parallelizable` is true, unless the repair really can\'t be made after the merge (stored data, or a format others already read); then say why, and answer (c) by the facts',
  // Doubt: a named way sends back; an impact that can't be told at all still blocks (below).
  'In doubt about case 2 or 3, a point is that case if you can name the way; without a named way, and in doubt about case 4: `degraded`',
  'Doubt only about whether it is a send-back case is not that: the doubt rules above answer it',
  'A promise in a comment or other text that has no test is `cosmetic`, unless the code really does something else',
  'Not so for a promise about who gets in or about keeping a secret or held-back text in: rate that one by what happens if it does not hold, and in doubt it goes back',
  'unless the code really does something else and that is one of these cases, or you can name the way to case 2 or 3',
  // Tests: in every seat, not only in the second look.
  'The one addition to these cases is the rule on tests below',
  'a gamed test, and an assertion loosened or narrowed, sends back too, also when you find it by reading: a `blocker` and `broken`',
  'A test given as the proof of a repair that also passes on the code before is a gamed test',
  'The repair of a fault under case 1, 2 or 3 needs a test that fails on the code before, or a shown run where no test is possible; without either it sends back, rated the same way',
  'A test that is only missing or thin is a note',
  'For a point of this rule write the `disposition` `blocker` yourself and answer the three questions by the facts',
  // A check that is added or rewritten and still lets through what it is there to stop.
  'A check that this change adds or rewrites, and that lets through what it is there to stop, is such a way in',
  'For it `introduced` and `worseThanBase` are true, `parallelizable` is false, and it is `broken` or above',
  'a point that is one of these cases or of the rule on tests cannot wait, so `parallelizable` is false',
  // A text that is followed as an instruction is judged by what it makes its reader do.
  'A text that sessions, tools or the operator follow as an instruction counts as what it makes them do',
  'Report all blockers in one go: a later round judges only the repair and what it touches, except under case 1',
  'If you genuinely cannot tell, omit the field: it is then treated as blocking',
];

describe('every seat is told which points send a change back', () => {
  // One test per promise, so a lost promise is named; the seat that lost it is in the failure message.
  const missingFrom = (promise) => seats.filter(([, text]) => !text.includes(promise)).map(([name]) => name);

  it.each(PROMISED)('%s', (promise) => {
    expect(missingFrom(promise)).toEqual([]);
  });

  it('the coverage rule defers to the send-back rule for a promise without a test', () => {
    expect(missingFrom(GUARANTEE_NEEDS_A_TEST_RULE)).toEqual([]);
    expect(missingFrom('Rate it as the send-back rule says for a promise without a test')).toEqual([]);
  });

  it('the wording rule agrees: imprecise prose sends back only as a send-back case', () => {
    expect(missingFrom(PROSE_IMPRECISION_RULE)).toEqual([]);
    expect(missingFrom('AND that is one of the send-back cases')).toEqual([]);
  });

  it('a later round keeps the one exception: a way in or a leak', () => {
    const text = buildPanelMandate({ lens: MANDATE_LENSES.SECURITY, round: 2 });
    expect(text).toContain('and what the repair and what it touches now do');
    expect(text).toContain('The one exception is send-back case 1');
    expect(buildPanelMandate({ lens: MANDATE_LENSES.SECURITY })).not.toContain('The one exception');
  });

  it('a later round does not force back a point that has nothing to do with the repair', () => {
    for (const lens of PANEL_LENSES) {
      const later = buildPanelMandate({ lens, round: 2 });
      expect(later).toContain('In this later round that holds only for a point that may still send the change back, or whose harm cannot be put right after the merge');
      expect(later).toContain('unless its harm cannot be put right after the merge (something lost for good or made public, a lock-out, stored data): then answer by the facts');
      expect(later).toContain('it can be repaired by itself after the merge, so its `parallelizable` is true');
      expect(buildPanelMandate({ lens })).not.toContain('In this later round');
    }
  });

  // The second look also carries its own, longer test-gaming rule, pinned on every validator seat.
  const validators = PANEL_LENSES.map((lens) => buildValidatorMandate({ lens }));

  it('every validator: a gamed green or a loosened or narrowed assertion is a NOT-land, also when read', () => {
    for (const text of validators) {
      expect(text).toContain('only a send-back case, or test gaming as set out below, stops the land');
      expect(text).toContain('A gamed green, and an assertion loosened or narrowed, is a NOT-land, also when you find it by reading: rate it a `blocker` and `broken`');
    }
  });

  it('every validator: a test that is only missing or thin is a note', () => {
    for (const text of validators) {
      expect(text).toContain('A test that is only missing or thin is a note: `degraded` or `cosmetic`');
    }
  });

  it('every validator: a proof that also passes on the code before is a gamed green', () => {
    for (const text of validators) {
      expect(text).toContain('A test given as the proof of a repair that also passes on the code before is a gamed green');
    }
  });

  it('every validator: the repair of a case 1, 2 or 3 fault needs a proof', () => {
    for (const text of validators) {
      expect(text).toContain('the repair of a fault under send-back case 1, 2 or 3 needs a test that fails on the code before, or a shown run where no test is possible; without either it is a NOT-land');
    }
  });
});

describe('the glosses and the mandate cannot drift apart', () => {
  const text = buildSubjectMandate({ subjectNoun: 'diff' });

  it('the mandate renders every case and every gloss from the data', () => {
    SEND_BACK_CASES.forEach((c, i) => expect(text).toContain(`(${i + 1}) ${c}`));
    for (const level of Object.values(IMPACT_LEVELS)) {
      expect(text).toContain(`\`${level}\` = ${IMPACT_GLOSS[level]}`);
    }
  });

  it('each gloss is on the same side of the line as the mandate puts its level', () => {
    const range = `send-back case 1 to ${SEND_BACK_CASES.length}`;
    for (const level of ['cosmetic', 'degraded']) expect(IMPACT_GLOSS[level].startsWith(`not a ${range}:`)).toBe(true);
    for (const level of ['broken', 'unrecoverable']) expect(IMPACT_GLOSS[level].startsWith(`a ${range} `)).toBe(true);
  });

  it('the rule on tests is `broken`, and never one of the lower levels', () => {
    expect(IMPACT_GLOSS.broken).toContain('or a point of the rule on tests');
    expect(IMPACT_GLOSS.degraded).toContain('never a gamed test, a loosened assertion or a missing proof');
    expect(IMPACT_GLOSS.cosmetic).toContain('no rule on tests is touched');
  });
});

describe('the answers the text asks for have the effect it promises', () => {
  const verdictOf = (answers) => deriveVerdict({ findings: normalizeFindings([{ summary: 's', impactIfUnfixed: 'broken', prevention: 'a gate', preventionCaptured: true, ...answers }]) });

  it('a check that lets through what it is there to stop goes back, also with its prevention captured', () => {
    expect(verdictOf({ introduced: true, worseThanBase: true, parallelizable: false })).toBe(VERDICTS.CHANGES);
  });

  it('a repair without its proof goes back by the word, and would not by the three answers alone', () => {
    const better = { introduced: true, worseThanBase: false, parallelizable: false };
    expect(verdictOf({ ...better, disposition: 'blocker' })).toBe(VERDICTS.CHANGES);
    expect(verdictOf(better)).toBe(VERDICTS.ACCEPT);
  });

  it('a point outside the repair, seen in a later round, opens no round', () => {
    expect(verdictOf({ introduced: true, worseThanBase: true, parallelizable: true })).toBe(VERDICTS.ACCEPT);
  });
});

describe('the counting is unchanged', () => {
  const finding = (impact, extra = {}) => ({
    summary: 's', prevention: 'a gate', preventionCaptured: false, ...(impact ? { impactIfUnfixed: impact } : {}), ...extra,
  });
  const { ACCEPT, CHANGES, PREVENTION_OUTSTANDING } = VERDICTS;

  it('the bar is still `broken`', () => {
    expect(PREVENTION_IMPACT_BAR).toBe('broken');
  });

  // impact | blocksAcceptance | verdict when open | when fixed | when carved out
  it.each([
    ['cosmetic', false, CHANGES, ACCEPT, ACCEPT],
    ['degraded', false, CHANGES, ACCEPT, ACCEPT],
    ['broken', true, CHANGES, PREVENTION_OUTSTANDING, PREVENTION_OUTSTANDING],
    ['unrecoverable', true, CHANGES, PREVENTION_OUTSTANDING, PREVENTION_OUTSTANDING],
    [undefined, true, CHANGES, PREVENTION_OUTSTANDING, PREVENTION_OUTSTANDING],
  ])('%s', (impact, blocks, open, fixed, carved) => {
    expect(blocksAcceptance(finding(impact))).toBe(blocks);
    expect(deriveVerdict({ findings: [finding(impact)] })).toBe(open);
    expect(deriveVerdict({ findings: [finding(impact, { outcome: 'fixed' })] })).toBe(fixed);
    expect(deriveVerdict({ findings: [finding(impact, { introduced: true, worseThanBase: true, parallelizable: true })] }))
      .toBe(carved);
  });
});
