import { describe, it, expect } from 'vitest';
import { parseHeldCards, appendHeldCard, quietVerdict, planFiling, markFiled, heldTitle } from '../held-cards.mjs';
import * as heldCards from '../held-cards.mjs';

const fixture = `# Held cards
FILED 2026-10-05 in PR #3980: items 1–20 → backlog
1. **Old.** text
21. **The review round cap is configurable.** scripts/lib/jury-core.mjs
    Make it a setting.
    (held 2026-10-05 14:40 ET)
    <!-- held-card: {"kind":"story","size":5,"scope":["we:x.mjs"],"parent":"3383"} -->

item 32 was implemented: BUILT
32. **Already built.** text
33. **Inline.** BUILT today
## Card: another section
46. **RATIFIED (operator 2026-10-05 ~14:40 ET): design principles + plugin registries.** The doc is ...
47. **Epic umbrella.** body
48. **Umbrella (epic) test.** body
49. **Another (epic).** body
50. Unbolded title
`;

describe('held cards', () => {
  it('parses boundaries, titles, metadata and completion notes', () => {
    const { items, nextNum } = parseHeldCards(fixture);
    expect(nextNum).toBe(51);
    expect(items.filter(i => i.done).map(i => [i.num, i.doneReason])).toEqual([[1, 'FILED'], [32, 'BUILT'], [33, 'BUILT']]);
    expect(items[1].title).toBe('The review round cap is configurable');
    expect(items[1].text).toContain('    Make it a setting.');
    expect(items[1].text).not.toContain('item 32');
    expect(fixture.split('\n').slice(items[1].startLine, items[1].endLine).join('\n')).toBe(items[1].text);
    expect(items[1].meta.parent).toBe('3383');
    expect(items.at(-1).title).toBe('Unbolded title');
    expect(parseHeldCards('FILED items 3, 5, 7\n3. a\n4. b\n5. c\n7. d').items.map(i => i.done)).toEqual([true, false, true, true]);
    expect(parseHeldCards('7. a\n <!-- held-card: oops -->').items[0].meta).toBeNull();
    expect(parseHeldCards('').nextNum).toBe(1);
  });
  it('reads FILED/BUILT as done only from a marker, never from an ordinary mention', () => {
    const md = [
      "1. **Fix FILED marker handling.** body",
      '2. **Alpha.** not yet BUILT',
      '3. **Gamma.** first line',
      '    this was never BUILT or FILED before',
      "4. (follow-up, held) FILED/BUILT counted as done anywhere (+ fixture '9. **Inline.** BUILT today').",
      '5. Fix the BUILT label',
      '6. **Marked.** body — **FILED 2026-10-05 as x1, PR #7**',
      '7. **Built.** BUILT today',
      '8. **Filed.** FILED 2026-10-05 as x2',
      '9. **FILED marker handling.** Fix the parser',
      '10. **BUILT-in cards.** Handle them',
      '11. **FILED** and **BUILT** are words in a title'].join('\n');
    const { items } = parseHeldCards(md);
    expect(items.map(i => [i.num, i.doneReason])).toEqual(
      [[1, null], [2, null], [3, null], [4, null], [5, null], [6, 'FILED'], [7, 'BUILT'], [8, 'FILED'],
        [9, null], [10, null], [11, null]]);
    expect(planFiling(items).map(f => f.num)).toEqual([1, 2, 3, 4, 5, 9, 10, 11]);
    const marked = markFiled(md, [{ num: 1, id: 'x9' }, { num: 3, id: 'x10' }, { num: 6, id: 'x11' }], { dateEt: '2026-10-06', pr: 1 });
    expect(marked).toContain('1. **Fix FILED marker handling.** body — **FILED 2026-10-06 as x9, PR #1**');
    expect(marked).toContain('3. **Gamma.** first line — **FILED 2026-10-06 as x10, PR #1**');
    expect(marked.match(/x11/g)).toBeNull();
  });
  it('appends with numbering, spacing, indentation and metadata', () => {
    const result = appendHeldCard(fixture + '\n\n', { title: 'New.', body: 'first\nsecond', nowEt: '2026-10-05 14:40', meta: { size: 3 } });
    expect(result.num).toBe(51);
    expect(result.md).toContain('50. Unbolded title\n\n51. **New.** first\n    second\n    (held 2026-10-05 14:40 ET)\n    <!-- held-card: {"size":3} -->');
    expect(() => appendHeldCard('', { title: ' ' })).toThrow(TypeError);
  });
  it('refuses a title or body that would mint a second card, a done marker or forged metadata', () => {
    const add = (fields) => appendHeldCard(fixture, { nowEt: '2026-10-05 14:40', ...fields });
    const injected = ['X.\n99. **Injected.** body', 'X.\r99. **Injected.**', 'X\nY'];
    for (const title of injected) expect(() => add({ title }), JSON.stringify(title)).toThrow(/title/);
    // a first body line that would read as a completion marker silently marks the new card done
    for (const body of ['detail **FILED 2026-10-05 as 1, PR #9**', 'BUILT already', 'detail **BUILT**'])
      expect(() => add({ title: 'Real', body }), body).toThrow(/marker|done/);
    expect(() => add({ title: 'Fix **x** parser' })).toThrow(/title/);
    expect(() => add({ title: 'Real', body: 'a\r99. **X**' })).toThrow(/bare CR/);
    // a body line carrying its own metadata comment would shadow the real one
    expect(() => add({ title: 'Real', body: 'a\n<!-- held-card: {"size":99} -->', meta: { size: 1 } })).toThrow(/metadata/);
    // ordinary multi-line bodies are untouched, and the new card parses back as the only addition
    const ok = add({ title: 'Real.', body: 'first\n1. not an item\nlast', meta: { size: 2 } });
    const before = parseHeldCards(fixture).items.length;
    const after = parseHeldCards(ok.md);
    expect(after.items).toHaveLength(before + 1);
    expect(after.items.at(-1)).toMatchObject({ num: ok.num, done: false, meta: { size: 2 } });
  });
  it('judges load and growth independently of the unknown-growth note', () => {
    expect(quietVerdict({ load1: 1, openPrs: 4 })).toMatchObject({ quiet: true, reasons: [] });
    expect(quietVerdict({ load1: 24.9, openPrs: 7, previous: { openPrs: 4 }, maxPrGrowth: 0 })).toMatchObject({ quiet: false, reasons: ['load 24.9 ≥ 15', 'PR queue grew 4 → 7'] });
    expect(quietVerdict({ load1: 15, openPrs: 0 }).quiet).toBe(false);
    expect(quietVerdict({ load1: 15, openPrs: 7, previous: { openPrs: 4 }, maxLoad: 16, maxPrGrowth: 3 }).quiet).toBe(true);
  });
  it('plans remaining items with epic inference, overrides and qualified paths', () => {
    const plan = planFiling(parseHeldCards(fixture).items);
    expect(plan.map(i => i.num)).toEqual([21, 46, 47, 48, 49, 50]);
    expect(plan[0]).toMatchObject({ kind: 'story', size: 5, scope: ['we:x.mjs'], parent: '3383' });
    expect(plan[0].digest).toContain('we:scripts/lib/jury-core.mjs');
    expect(plan[0].digest).not.toMatch(/held-card:|\(held /);
    expect(plan[0].digest).toMatch(/\(Held-card #21 from the operator handoff list\.\)$/);
    expect(plan.slice(2, 5).map(i => i.kind)).toEqual(['epic', 'epic', 'epic']);
    expect(plan.at(-1)).toMatchObject({ kind: 'story', size: 3, scope: [], parent: null });
    expect(planFiling([{ num: 1, title: 'Epic', text: '1. Epic', meta: { kind: 'task' } }])[0]).toMatchObject({ kind: 'task', size: null }); // never sized — file-item refuses a sized task (#x0h3pe4)
    expect(planFiling([{ num: 1, title: 'F', text: '1. F', meta: { kind: 'feature', size: 5 } }])[0].size).toBeNull();
  });
  it('marks only the first line and is idempotent', () => {
    const options = { dateEt: '2026-10-05', pr: 4242 };
    const marked = markFiled(fixture, [{ num: 21, id: 4000 }], options);
    expect(marked).toBe(fixture.replace('scripts/lib/jury-core.mjs\n', 'scripts/lib/jury-core.mjs — **FILED 2026-10-05 as 4000, PR #4242**\n'));
    expect(markFiled(marked, [{ num: 21, id: 4000 }], options)).toBe(marked);
  });
});

describe('heldTitle and the kind heuristic', () => {
  it('uses the first closed bold span, strips an unclosed ** and a trailing . : ,', () => {
    expect(heldTitle('**Daemon interval knobs.**')).toBe('Daemon interval knobs');
    expect(heldTitle('**Follow-up from #3981 (approved):**')).toBe('Follow-up from #3981 (approved)');
    expect(heldTitle('**`x.mjs` crashes at import (circular')).toBe('`x.mjs` crashes at import (circular');
  });

  it('a RATIFIED lead plans as a decision, an Umbrella (epic) as an epic', () => {
    const { items } = parseHeldCards('1. **RATIFIED (operator): plugin registries.** text\n2. **Umbrella (epic): harness steps.** text\n');
    expect(planFiling(items).map((p) => p.kind)).toEqual(['decision', 'epic']);
  });
});

describe('held cards ceiling', () => {
  it('no age override: an old stamp does not admit a busy queue', () => {
    const result = quietVerdict({ load1: 1, openPrs: 25,
      heldItems: [{ num: 7, text: '7. **Old.**\n    (held 2026-10-04 14:00 ET)' }],
      now: new Date('2026-10-05T18:40:00Z'), maxHeldHours: 0.5 });
    expect(result.quiet).toBe(false);
    expect(result.reasons).toEqual(['open PRs 25 ≥ 20']);
    expect(result).not.toHaveProperty('fileable');
    expect(result).not.toHaveProperty('aged');
  });
  it('growth of one under the ceiling is quiet', () => {
    expect(quietVerdict({ load1: 1, openPrs: 11, previous: { openPrs: 10 } })).toMatchObject({ quiet: true, reasons: [] });
  });
  it('open PRs at the ceiling are busy', () => {
    expect(quietVerdict({ load1: 1, openPrs: 20 })).toMatchObject({ quiet: false, maxOpenPrs: 20, reasons: ['open PRs 20 ≥ 20'] });
  });
  it('growth check applies when opted in', () => {
    expect(quietVerdict({ load1: 1, openPrs: 11, previous: { openPrs: 10 }, maxPrGrowth: 0 })).toMatchObject({ quiet: false, reasons: ['PR queue grew 10 → 11'] });
  });
  it('opted-in growth with no snapshot stays advisory', () => {
    expect(quietVerdict({ load1: 1, openPrs: 4, maxPrGrowth: 0 })).toMatchObject({ quiet: true, reasons: ['no previous PR snapshot; growth unknown'] });
  });
});

describe('held cards age admission', () => {
  const now = new Date('2026-10-05T18:40:00Z');
  const stamp = wall => `1. **Card.** body\n    (held ${wall} ET)`;

  it('heldAt reads only the writer stamp and round-trips the shared ET formatter', () => {
    for (const [wall, instant] of [
      ['2026-01-04 14:00', '2026-01-04T19:00:00.000Z'],
      ['2026-10-04 14:00', '2026-10-04T18:00:00.000Z'],
      ['2026-11-01 01:30', '2026-11-01T06:30:00.000Z'],
    ]) {
      const date = heldCards.heldAt(stamp(wall));
      expect(date?.toISOString()).toBe(instant);
      expect(heldCards.etWallTime(date)).toBe(wall);
      expect(heldCards.heldAt(`${stamp(wall)}\n    <!-- held-card: {"size":3} -->`)?.toISOString()).toBe(instant);
    }
    for (const text of [
      '1. **No stamp.** body', null,
      `${stamp('2026-10-04 14:00')}\n    quoted above; no structural stamp`,
      stamp('2026-02-30 14:00'), stamp('2026-10-04 25:00'),
      stamp('2026-03-08 02:30'), stamp('12-05 07:43'),
      stamp('2026-10-04 14:00').replace(' ET)', ' ET, HIGH)'),
      stamp('2026-10-04 14:00').replace(' ET)', ' ET, operator)'),
      stamp('2026-10-04 14:00').replace('    (held', '   (held'),
    ]) expect(heldCards.heldAt(text), String(text)).toBeNull();
    expect(heldCards.heldAt(`${stamp('2026-10-04 14:00')}\n    (held 2026-10-05 14:00 ET)`)?.toISOString())
      .toBe('2026-10-05T18:00:00.000Z');
  });

  it('old means strictly older than the limit; future, missing and done stamps never qualify', () => {
    const items = [
      { num: 6, text: stamp('2026-10-04 14:39') },
      { num: 2, text: stamp('2026-10-04 14:40') },
      { num: 3, text: stamp('2026-10-06 14:00') },
      { num: 4, text: '4. **Missing.** body' },
      { num: 5, text: stamp('2026-10-01 14:00'), done: true },
      { num: 1, text: stamp('2026-10-04 14:00') },
    ];
    expect(heldCards.agedNums(items, { now, maxHeldHours: 24 })).toEqual([6, 1]);
    expect(heldCards.agedNums(items, { now, maxHeldHours: 48 })).toEqual([]);
    expect(heldCards.agedNums(items, { now })).toEqual([6, 1]);
    expect(heldCards.agedNums(items, { now: new Date(NaN) })).toEqual([]);
  });

  it('admitFiling files only aged selected items when the queue alone is busy', () => {
    const selected = [1, 2, 3], aged = new Set([2, 99]);
    const verdict = quietVerdict({ load1: 1, openPrs: 20 });
    expect(heldCards.admitFiling(verdict, selected, aged)).toEqual({ mode: 'aged', file: [2], waiting: [1, 3] });
    expect(heldCards.admitFiling(quietVerdict({ load1: 1, openPrs: 0 }), selected, aged))
      .toEqual({ mode: 'quiet', file: selected, waiting: [] });
    for (const veto of [{ loadBusy: true }, { truncated: true }, { loadBusy: undefined }, { truncated: undefined }]) {
      expect(heldCards.admitFiling({ ...verdict, ...veto }, selected, aged))
        .toEqual({ mode: 'busy', file: [], waiting: selected });
    }
    expect(heldCards.admitFiling(verdict, selected, new Set()))
      .toEqual({ mode: 'busy', file: [], waiting: selected });
  });

  it('quietVerdict reports its veto flags without changing quiet or reasons', () => {
    expect(quietVerdict({ load1: 15, openPrs: 0 }))
      .toMatchObject({ quiet: false, loadBusy: true, truncated: false, reasons: ['load 15 ≥ 15'] });
    expect(quietVerdict({ load1: 1, openPrs: 0, truncated: true }))
      .toMatchObject({ quiet: false, loadBusy: false, truncated: true, reasons: ['PR list truncated at 300; count unreliable'] });
    expect(quietVerdict({ load1: 1, openPrs: 0 }))
      .toMatchObject({ quiet: true, loadBusy: false, truncated: false, reasons: [] });
  });
});
