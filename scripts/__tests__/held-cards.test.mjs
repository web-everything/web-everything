import { describe, it, expect } from 'vitest';
import { parseHeldCards, appendHeldCard, quietVerdict, planFiling, markFiled, heldTitle } from '../held-cards.mjs';
import * as held from '../held-cards.mjs';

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

describe('held cards queue requests and recovery evidence', () => {
  const requestLine = 'Held-cards queue request: [not queued] = --queue=false; no flag = file-item default.';
  const suffix = n => `(Held-card #${n} from the operator handoff list.)`;
  const items = () => parseHeldCards('1. **First.** body\n2. **Second.** body\n').items;
  const card = (num = 1, rel = 'backlog/x123abc-first.md', title = 'First', lead = `${held.heldDigest(items().find(item => item.num === num))} ${suffix(num)}`) => {
    const lines = ['---', 'type: story', '---', `# ${title}`, '', ...lead.split('\n'), '', '## Acceptance', '', '- [ ] done'];
    return `diff --git a/${rel} b/${rel}\nnew file mode 100644\nindex 0000000..abcdef0\n--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(l => `+${l}`).join('\n')}\n`;
  };
  const body = '- Held item 1 → x123abc [not queued]: First\n- Held item 2 → x456def: Second\n' + requestLine + '\n';
  const diff = () => card() + card(2, 'backlog/x456def-second.md', 'Second');
  const bind = (text = body, patch = diff(), selected = items(), all = selected) => held.bindMarkItems({
    pr: 4242, items: all, selected, bodyLines: held.parsePrBodyLines(text), cards: held.parseCardDiff(patch),
  });

  it('heldQueue reads only true, false or absent', () => {
    for (const meta of [{}, null, { queue: true }]) expect(held.heldQueue(meta)).toBe(true);
    expect(held.heldQueue({ queue: false })).toBe(false);
    for (const queue of ['false', 'no', 0, null, undefined, [], {}]) expect(held.heldQueue({ queue })).toBeNull();
    expect(held.QUEUE_REQUEST_LINE).toBe(requestLine);
  });

  it('planFiling marks queue:false only from the meta and keeps the default shape', () => {
    const plain = planFiling(items());
    const selected = items();
    selected[0].meta = { queue: false };
    selected[1].meta = { queue: true };
    expect(planFiling(selected)).toEqual([{ ...plain[0], queue: false }, plain[1]]);
    expect(plain.every(p => !Object.hasOwn(p, 'queue'))).toBe(true);
  });

  it('queue:false metadata round-trips through appendHeldCard', () => {
    const { md } = appendHeldCard('', { title: 'First', meta: { queue: false }, nowEt: '2026-10-05 14:40' });
    expect(parseHeldCards(md).items[0].meta).toEqual({ queue: false });
  });

  it('markFiled notes a card filed off the queue and completionMarker still reads FILED', () => {
    const result = markFiled('1. **First.** body\n', [{ num: 1, id: 'x1', queue: false }], { dateEt: '2026-10-05 14:40', pr: 7 });
    expect(result).toBe('1. **First.** body — **FILED 2026-10-05 14:40 as x1, PR #7, not queued**\n');
    expect(held.completionMarker(result)).toBe('FILED');
  });

  it('markFiled strict refuses a missing, FILED or BUILT item before changing anything', () => {
    const md = '1. **First.** body — **FILED today as x1, PR #7**\n2. **Two.** BUILT\n';
    for (const num of [9, 1, 2]) expect(() => markFiled(md, [{ num, id: 'x2' }], { dateEt: 'today', pr: 7, strict: true })).toThrow();
    expect(markFiled(md, [{ num: 9, id: 'x2' }, { num: 1, id: 'x3' }], { dateEt: 'today', pr: 7 })).toBe(md);
    expect(markFiled(md, [{ num: 2, id: 'x4' }], { dateEt: 'today', pr: 7 })).toContain('BUILT — **FILED today as x4, PR #7**');
  });

  it('bindMarkItems binds each item to its own new card and authoritative body request', () => {
    expect(bind()).toEqual({ filings: [
      { num: 1, id: 'x123abc', rel: 'backlog/x123abc-first.md', queue: false },
      { num: 2, id: 'x456def', rel: 'backlog/x456def-second.md', queue: true },
    ] });
  });

  it.each([
    ['duplicate cards', body, () => diff() + card(1, 'backlog/x999zzz-copy.md'), ['item-in-pr-twice: 1']],
    ['duplicate body', body + '- Held item 1 → x123abc: First\n', diff, ['item-in-pr-body-twice: 1']],
    ['missing body', body.split('\n').slice(1).join('\n'), diff, ['item-not-in-pr-body: 1']],
    ['title mismatch', body, () => diff().replace('+# First', '+# Other'), ['item-title-mismatch: 1']],
    ['id mismatch', body.replace('x123abc [', 'x999zzz ['), diff, ['item-id-mismatch: 1']],
    ['duplicate ids', body.replace('x456def', 'x123abc'), () => diff().replaceAll('x456def', 'x123abc'), ['card-id-twice: x123abc']],
    ['stage 7 collects in selection order', body.split('\n').slice(1).join('\n'), () => diff().replace('+# Second', '+# Other'), ['item-not-in-pr-body: 1', 'item-title-mismatch: 2']],
    ['diff stage stops before binding', '', () => 'diff --git a/only-one-path\n', ['pr-diff-unreadable: 0']],
  ])('bindMarkItems refuses %s', (_name, text, patch, refusals) => {
    expect(bind(text, patch())).toEqual({ refusals });
  });

  it('a suffix quoted mid-lead does not bind another item', () => {
    const all = parseHeldCards(`1. **First.** ${suffix(2)} quoted; body\n2. **Second.** body\n`).items;
    expect(bind(body, card(1, undefined, undefined, planFiling(all)[0].digest), all, all))
      .toEqual({ refusals: ['item-not-in-pr: 2'] });
  });

  it.each([
    ['modified', () => card().replace('new file mode 100644\n', '').replace('--- /dev/null', '--- a/backlog/x123abc-first.md')],
    ['deleted', () => card().replace('new file mode 100644', 'deleted file mode 100644')],
    ['executable', () => card().replace('100644', '100755')],
    ['rename', () => card().replace('b/backlog/x123abc-first.md', 'b/backlog/x123abc-renamed.md')],
    ['outside backlog', () => card(1, 'docs/x123abc-first.md')],
    ['wrong extension', () => card(1, 'backlog/x123abc-first.txt')],
    ['short id', () => card(1, 'backlog/x1abc-first.md')],
  ])('parseCardDiff ignores %s', (_name, patch) => {
    expect(bind(body, patch(), items().slice(0, 1))).toEqual({ refusals: ['pr-not-cards-only: 4242'] });
  });

  it.each([
    ['bad header', () => 'diff --git a/one\n'],
    ['missing hunk', () => card().replace(/^@@.*\n/m, '')],
    ['two hunks', () => card() + '@@ -0,0 +1,1 @@\n+extra\n'],
    ['context', () => card().replace('+**First.**', ' **First.**')],
    ['deletion', () => card().replace('+**First.**', '-**First.**')],
  ])('parseCardDiff fails closed on %s', (_name, patch) => {
    expect(bind(body, patch())).toEqual({ refusals: ['pr-diff-unreadable: 0'] });
  });

  it('parseCardDiff reads hash and bare numeric filename stems, and ignores suffixes outside the lead', () => {
    expect(bind(body.replace('x123abc', '4001'), card(1, 'backlog/4001.md') + card(2, 'backlog/x456def-second.md', 'Second')).filings[0].id).toBe('4001');
    expect(bind(body, card(1, undefined, undefined, 'no suffix').replace('+- [ ] done', `+${suffix(1)}`), items().slice(0, 1)))
      .toEqual({ refusals: ['pr-not-cards-only: 4242'] });
  });

  it('the PR-body queue flag cannot come from a title', () => {
    expect(held.parsePrBodyLines('- Held item 1 → x123abc: First (not queued)\n- Held item 2 → x456def [not queued]: Second [not queued]\n'))
      .toEqual([{ num: 1, id: 'x123abc', queue: true }, { num: 2, id: 'x456def', queue: false }]);
  });

  it.each(['exact', 'wrapped', 'word changed', 'title and body changed'])(
    'Q9 bindMarkItems binds the card body to the held digest: %s', variant => {
      const all = parseHeldCards('1. **First.** scripts/x.mjs\n    Keep the requirement.\n    (held 2026-10-05 14:40 ET)\n    <!-- held-card: {"kind":"story"} -->\n').items;
      const digest = planFiling(all)[0].digest;
      let lead = digest;
      if (variant === 'wrapped') lead = digest.slice(0, -` ${suffix(1)}`.length).replace(/\s+/g, '  ').replace('  Keep', '\nKeep') + ` ${suffix(1)}`;
      if (variant.includes('changed')) lead = digest.replace('requirement', 'obsolete');
      const title = variant === 'title and body changed' ? 'Other' : 'First';
      const result = bind(body, card(1, undefined, title, lead), all, all);
      if (variant === 'word changed') expect(result).toEqual({ refusals: ['item-body-mismatch: 1'] });
      else if (variant === 'title and body changed') expect(result).toEqual({ refusals: ['item-title-mismatch: 1'] });
      else expect(result).toEqual({ filings: [{ num: 1, id: 'x123abc', rel: 'backlog/x123abc-first.md', queue: false }] });
      expect(held.parseCardDiff(card(1, undefined, 'First', digest))[0].body)
        .toBe(digest.slice(0, -` ${suffix(1)}`.length));
    });

  const modified = 'diff --git a/scripts/x.mjs b/scripts/x.mjs\nindex abcdef0..abcdef1 100644\n--- a/scripts/x.mjs\n+++ b/scripts/x.mjs\n@@ -1 +1 @@\n-old\n+new\n';
  const duplicated = () => diff().replaceAll('x456def', 'x123abc');
  it.each([
    ['duplicate outside selection', duplicated, 'card-id-twice: x123abc'],
    ['modified script', () => diff() + modified, 'pr-not-cards-only: 4242'],
    ['card without suffix', () => diff() + card(3, 'backlog/x789ghi-extra.md', 'Extra', 'no suffix'), 'pr-not-cards-only: 4242'],
    ['unreadable before cards-only and duplicate', () => duplicated() + modified + 'diff --git a/broken\n', 'pr-diff-unreadable: 3'],
    ['cards-only before duplicate', () => duplicated() + modified, 'pr-not-cards-only: 4242'],
    ['duplicate before binding', duplicated, 'card-id-twice: x123abc'],
  ])('Q10 whole-diff checks run before binding: %s', (name, patch, reason) => {
    expect(bind(name === 'duplicate before binding' ? '' : body, patch(), items().slice(0, 1), items()))
      .toEqual({ refusals: [reason] });
  });

  it('Q10 reports each shared id once in diff order', () => {
    const patch = diff() + card(2, 'backlog/x456def-copy.md', 'Second') + card(1, 'backlog/x123abc-copy.md');
    expect(bind('', patch)).toEqual({ refusals: ['card-id-twice: x123abc', 'card-id-twice: x456def'] });
  });

  it.each(['x123abc', 'x123abcd', '40012', '4001'])(
    'Q10 refuses exactly the bound id already FILED in the list: %s', id => {
      const all = parseHeldCards(`1. **First.** body\n2. **Second.** body — **FILED 2026-10-05 14:40 as ${id}, PR #7**\n`).items;
      const numeric = id.startsWith('4');
      const boundId = numeric ? '4001' : 'x123abc';
      const result = bind(body.replace('x123abc', boundId), card(1, `backlog/${boundId}-first.md`), all.slice(0, 1), all);
      if (id === boundId) expect(result).toEqual({ refusals: [`card-id-already-marked: ${boundId}`] });
      else expect(result.filings).toEqual([{ num: 1, id: boundId, rel: `backlog/${boundId}-first.md`, queue: false }]);
    });
});
