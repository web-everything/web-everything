// The security question is asked of the whole answer, and everything unsure counts as yes.
import { describe, expect, it } from 'vitest';
import { applyRecheck, createRedTeamIo } from '../review-extra-seats.mjs';
import { parseRedTeamComment, redTeamMarker } from '../../lib/red-team-gate.mjs';
import { redTeamBrokePr } from '../../lib/review-red-team-policy.mjs';

const REPO = 'web-everything/web-everything';
const FOUND = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', failure_scenario: 'x' };
const CONCERN = 'the token is printed';
const check = (over = {}) => ({ index: 0, confirmed: false, unverifiable: false, reason: 'relevant code refutes claim', filesRead: ['a.ts'],
  findingClass: 'live-reproduced', classBasis: 'read', ...over });

describe('the re-check answer is asked before anything is left out of it', () => {
  const ask = async filesRead => {
    const io = createRedTeamIo({ env: {}, spawnRecheck: async () => ({ value: { checks: [check({ filesRead })] } }) });
    const value = await io.runRecheck({ pr: 1, readsRepo: false, mandate: 'm', input: 'i', shape: {} });
    return applyRecheck([FOUND], value)[0];
  };

  it.each([
    ['past the hundredth file', [...Array.from({ length: 100 }, (_, i) => `f${i}.ts`), CONCERN]],
    ['in an entry the path rules refuse', ['a.ts', CONCERN]],
  ])('a concern %s of the files read is kept', async (_name, filesRead) => {
    const finding = await ask(filesRead);
    expect(finding.filesRead).not.toContain(CONCERN);
    expect(finding.couldBeSecurity).toBe(true);
  });

  it('a harmless list adds nothing', async () => {
    expect((await ask(['a.ts'])).couldBeSecurity).toBeUndefined();
  });

  it.each([
    ['an answer for no finding', { checks: [check(), check({ index: 7, reason: CONCERN })] }],
    ['an answer without an index', { checks: [check(), { reason: CONCERN }] }],
    ['an answer that is only text', { checks: [check(), CONCERN] }],
    ['a field beside the checks', { checks: [check()], note: CONCERN }],
    ['checks that are no list', { checks: CONCERN }],
  ])('a concern in %s counts for every finding', (_name, value) => {
    expect(applyRecheck([FOUND, FOUND], value).map(f => f.couldBeSecurity)).toEqual([true, true]);
  });

  it('an answer for no finding is no "no", however harmless', () => {
    expect(applyRecheck([FOUND], { checks: [check(), check({ index: 7 })] })[0].couldBeSecurity).toBe(true);
  });
});

describe('a second Security line never takes a yes back', () => {
  const read = lines => parseRedTeamComment([redTeamMarker(5, 'a'.repeat(40)), '1. [not confirmed] (edge-case, broken) — s',
    ...lines.map(v => `   - Security: ${v}`)].join('\n')).findings[0].couldBeSecurity;

  it.each([
    [['possible', 'none'], true], [['none', 'possible'], true], [['none', 'none'], true], [['none', 'maybe'], true],
    [['possible'], true], [['none'], false],
  ])('%j reads as %s', (lines, expected) => {
    expect(read(lines)).toBe(expected);
  });
});

describe('a stored row whose count does not match its findings list holds', () => {
  const row = { dispatchKind: 'review-seat', seat: 'red-team', repo: REPO, pr: 5, status: 'ok', confirmedMissCount: 0,
    foldedVerdict: 'accept', recheckStatus: 'not-needed', findings: [], findingsCount: 0 };

  it('a row as written today is harmless', () => {
    expect(redTeamBrokePr([row], 5, REPO)).toBe(false);
  });

  it.each([
    { findingsCount: undefined }, { findingsCount: null }, { findingsCount: '0' }, { findingsCount: -1 }, { findingsCount: 0.5 },
    { findingsCount: 1 }, { findings: undefined }, { findings: undefined, findingsCount: undefined, recheckStatus: 'ok' },
  ])('%o holds', over => {
    expect(redTeamBrokePr([{ ...row, ...over }], 5, REPO)).toBe(true);
  });
});
