/**
 * A logic model of the split bars and columns of Record Chart. It draws nothing: it works out, from the inputs of a
 * case, what a right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws a key for each record', 'lists the parts in another order', 'heads the text in another order',
  'drops a part that is zero everywhere from the key', 'draws a mark for a part of zero', 'numbers the marks by what is drawn',
  'tells the parts apart by colour alone', 'swaps two colours in the key', 'gives two parts of one tone the same sign',
  'repeats a sign after the sixth part', 'groups the parts after the sixth', 'merges two parts of one name',
  'scales each record to the full length', 'gives no total', "writes its own total over the host's",
  'shows the values table without a control', 'lets a very small part vanish', 'adds length for the smallest mark',
  'does not say that a record is drawn longer', 'does not name a part too small for its sign',
  'names narrow marks instead of using a pattern', 'takes a missing part for zero', 'draws a mark for a missing part',
  'takes a missing record for zeros', 'draws a mark for a missing record', 'says what is missing only behind the control',
  'calls a zero part missing beside the drawing', 'counts a hidden value in the sum',
  'drops the number of a value below zero', 'takes a value below zero from the total', 'says no sentence',
  'gives a partial sum as if complete', 'says values are missing when none is',
  'gives a sum of zero for a part with nothing to add', 'drops a value past the last part without a word',
  'reads a single number as the first part', 'drops the partial count of the host',
  "writes its own number over the host's wording", 'takes the tone of the record',
  'names every small mark of many records', 'does not say where the small marks are read',
  'draws patterns that differ only in the width of stripes', 'keeps the old key when the marks change to patterns',
  'shows a hidden value in a label', 'takes a number that is not finite as a value', 'makes each mark an image',
  'takes the longest record from the raw lists', 'calls every missing part no value', 'calls a missing part unreadable',
  'draws marks to scale however small', 'names a part once already at three records',
  "drops the host's count where there is no total", "shows the host's count when nothing is missing",
  "gives the host's count as the count of parts",'writes two bare counts', "names no record for the host's count",
  'reads only a list of absences', 'keeps the wide drawing after a resize',
  'lets a sum with a partial record look whole', 'says it once for each part', 'counts a partial record that adds nothing',
  'says a record is partial when none is', 'gives a tone by colour alone', 'writes an unknown tone word',
  'reads an entry for the whole record only when it says hidden',
] as const;
export type Sample = (typeof samples)[number];

/** A right part that is built another way. It must pass every case too. */
export const rightKinds = ['marks on whole pixels'] as const;
export type RightKind = (typeof rightKinds)[number];

type Absence = { reason?: string; hidden?: boolean } | null;

interface Inputs {
  labels: string[];
  partLabels: string[];
  values: unknown[];
  texts?: (string[] | null)[];
  absences?: (Absence[] | Absence)[];
  coverage?: ({ used: number; of: number; missing: number } | null)[];
  partTones?: string[];
  tones?: string[];
}

/** The height of the model's plot, and the smallest mark, in CSS pixels. */
const plot = 100;
const smallest = 2;

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const step = vector.steps[0] as unknown as { attributes: Record<string, string>; properties: Inputs };
  const p = step.properties;
  const columns = step.attributes.form === 'columns';
  // A sign needs a column about this wide. The box is 300 px unless a step says otherwise.
  const widths = vector.steps.map((s) => (s as unknown as { width?: number }).width);
  const narrowAt = (width = 300) => columns && width / p.labels.length < 24;
  const narrow = narrowAt(widths[widths.length - 1]);
  const signsChange = narrowAt(widths[0]) !== narrow;
  const is = (sample: Sample) => fault === sample;
  const places = p.partLabels.map((_, part) => part);
  const asWritten = (own: string) => (/^\d+$/.test(own) ? Number(own) : own);
  let past = 0;

  const records = p.labels.map((label, i) => {
    let entry = p.values[i] as unknown[] | null | undefined;
    if (typeof p.values[i] === 'number') entry = is('reads a single number as the first part') ? [p.values[i]] : [];
    if (entry) past += Math.max(0, entry.length - places.length);
    const cells = places.map((part) => {
      const given = entry ? entry[part] : undefined;
      const said = p.absences?.[i];
      const passedOver = is('reads only a list of absences')
        || (is('reads an entry for the whole record only when it says hidden')
          && !Array.isArray(said) && said?.hidden !== true && said?.reason !== 'hidden');
      const absence = Array.isArray(said) ? said[part] : passedOver ? undefined : said;
      const saysHidden = absence?.reason === 'hidden' || absence?.hidden === true;
      const hidden = saysHidden && !is('counts a hidden value in the sum');
      const readable = typeof given === 'number' &&
        (Number.isFinite(given) || is('takes a number that is not finite as a value'));
      let value = readable && !hidden ? (given as number) : null;
      if (value === null && ((entry && is('takes a missing part for zero')) || (!entry && is('takes a missing record for zeros')))) value = 0;
      // Why there is no number, or null when there is one.
      const truly = saysHidden ? 'hidden'
        : typeof p.values[i] === 'number' || (given !== undefined && given !== null && given !== '' && !readable) ? 'unreadable'
          : readable ? null : absence?.reason === 'unknown' ? 'unknown' : 'none';
      const why = value !== null || truly === null ? null
        : is('calls every missing part no value') ? 'none'
          : is('calls a missing part unreadable') ? 'unreadable' : truly;
      return { part, value, why, counts: value !== null && (value >= 0 || is('takes a value below zero from the total')) };
    });
    const counted = cells.filter((c) => c.counts);
    const total = counted.length ? counted.reduce((sum, c) => sum + (c.value as number), 0) : null;
    return { label, entry, cells, total, used: counted.length, text: p.texts?.[i] };
  });

  const rawSum = (entry: unknown) => (Array.isArray(entry)
    ? entry.reduce((sum: number, n) => sum + (typeof n === 'number' && n > 0 ? n : 0), 0)
    : 0);
  const longest = Math.max(...records.map((r) => (is('takes the longest record from the raw lists')
    ? rawSum(r.entry) : r.total ?? 0)));
  const isTiny = (value: number | null) => value !== null && value > 0 && value / longest < 0.02;
  const tooShort = records.filter((r) => r.total !== null
    && (r.total / longest) * plot < r.cells.filter((c) => c.value !== null && c.value > 0).length * smallest);
  const marks = records.map((r) => {
    let drawn = r.cells
      .filter((c) => (c.value !== null && c.value > 0)
        || (c.value === 0 && is('draws a mark for a part of zero'))
        || (c.value === null && r.entry !== null && is('draws a mark for a missing part'))
        || (r.entry === null && is('draws a mark for a missing record'))
        || (c.value !== null && c.value < 0 && is('draws a mark for a missing part')))
      .filter((c) => !(is('lets a very small part vanish') && c.value !== null && c.value / longest < 0.005))
      .map((c) => c.part);
    if (is('groups the parts after the sixth')) drawn = drawn.filter((part) => part < 6);
    if (is('merges two parts of one name')) {
      drawn = drawn.filter((part) => p.partLabels.indexOf(p.partLabels[part]) === part);
    }
    if (is('lists the parts in another order')) drawn = [...drawn].reverse();
    return is('numbers the marks by what is drawn') ? drawn.map((_, n) => n) : drawn;
  });
  const stacks = records.map((r) => (r.total ?? 0)
    + (is('adds length for the smallest mark') ? r.cells.filter((c) => isTiny(c.value)).length * longest * 0.02 : 0));
  const expected = vector.expect as Record<string, unknown>;
  const lengths = records.map((r, i) => {
    if (r.total === null) return 0;
    if (is('scales each record to the full length')) return 1;
    let share = stacks[i] / (is('takes the longest record from the raw lists') ? longest : Math.max(...stacks));
    // On a plot of 113 px a mark ends on a whole pixel.
    if (kind === 'marks on whole pixels') share = Math.round(share * 113) / 113;
    const due = (expected.lengths as number[] | undefined)?.[i];
    return due !== undefined && Math.abs(share - due) <= 0.015 ? due : Math.round(share * 100) / 100;
  });

  const reversed = is('lists the parts in another order');
  const zeroEverywhere = (part: number) => records.every((r) => !r.cells[part].value);
  let key = places.filter((part) => !(is('drops a part that is zero everywhere from the key') && zeroEverywhere(part)))
    .map((part) => p.partLabels[part]);
  if (is('groups the parts after the sixth') && key.length > 6) key = [...key.slice(0, 6), 'Other'];
  if (is('merges two parts of one name')) key = [...new Set(key)];
  const textOrder = is('heads the text in another order') ? [...places].reverse() : places;
  const written = (r: (typeof records)[number], part: number) => {
    const value = r.cells[part].value;
    if (value === null || (value < 0 && is('drops the number of a value below zero'))) return null;
    const own = r.text?.[part];
    if (!Number.isFinite(value)) return String(value);
    return own !== undefined && !is("writes its own number over the host's wording") ? asWritten(own) : value;
  };

  const tinyIn = places.map((part) => records.filter((r) => isTiny(r.cells[part].value)).length);
  const once = (part: number) => tinyIn[part] > (is('names a part once already at three records') ? 2 : 3)
    && !is('names every small mark of many records');
  const namedOnce = places
    .filter((part) => once(part) && !is('does not name a part too small for its sign'))
    .map((part) => [tinyIn[part], p.partLabels[part]]);
  // The host's own partial count of a record, when it is shown.
  const hostCounts = records.map((r, i) => {
    const c = p.coverage?.[i];
    if (!c || is('drops the partial count of the host')) return null;
    if (r.total === null && is("drops the host's count where there is no total")) return null;
    return c.missing > 0 || is("shows the host's count when nothing is missing") ? [c.used, c.of] : null;
  });
  const named: (string | number)[][] = records.flatMap((r, i) => {
    const tiny = r.cells
      .filter((c) => (isTiny(c.value) && !once(c.part) && !is('does not name a part too small for its sign'))
        || (narrow && c.value !== null && c.value > 0 && is('names narrow marks instead of using a pattern')))
      .map((c) => [r.label, p.partLabels[c.part]]);
    const out = columns && !is('says what is missing only behind the control')
      ? r.cells.filter((c) => c.value === null || c.value < 0
        || (c.value === 0 && is('calls a zero part missing beside the drawing')))
      : [];
    const hostOnly = columns && !out.length && (p.coverage?.[i]?.missing ?? 0) > 0
      && !is("names no record for the host's count") && !is('says what is missing only behind the control');
    if (out.length === places.length || hostOnly) return [...tiny, [r.label]];
    return [...tiny, ...out.map((c) => [r.label, p.partLabels[c.part]])];
  });

  const sums = places.map((part) => {
    const counted = records.filter((r) => r.cells[part].counts);
    return { sum: counted.reduce((total, r) => total + (r.cells[part].value as number), 0), used: counted.length };
  });
  const said = !is('says no sentence');
  // What the sentence says of records that are partial themselves: `[partial, counted]`, once, or nothing.
  const adding = records.flatMap((r, i) => (is('counts a partial record that adds nothing') || r.cells.some((c) => c.counts)
    ? [p.coverage?.[i]?.missing ?? 0] : []));
  const itself = adding.filter((missing) => missing > 0).length;
  const statements = said && !is('lets a sum with a partial record look whole')
    && (itself > 0 || (is('says a record is partial when none is') && Boolean(p.coverage)))
    ? (is('says it once for each part') ? places : [0]).map(() => [itself, adding.length])
    : [];
  // A part's tone when it is one of the tone words. An unknown word adds nothing.
  const toneWords = ['neutral', 'info', 'success', 'warning', 'error'];
  const toneOf = (part: number) => {
    const tone = is('takes the tone of the record') ? p.tones?.[0] : p.partTones?.[part];
    return tone !== undefined && (toneWords.includes(tone) || is('writes an unknown tone word')) ? tone : null;
  };
  const twoOfOneTone =new Set(p.partTones ?? []).size < (p.partTones?.length ?? 0);
  return {
    keys: is('draws a key for each record') ? records.length : 1,
    key: reversed ? [...key].reverse() : key,
    partOrder: textOrder.map((part) => p.partLabels[part]),
    marks,
    lengths,
    patternsClear: !is('draws patterns that differ only in the width of stripes'),
    saysWhere: namedOnce.length > 0 && !is('does not say where the small marks are read'),
    signsMatch: !(is('tells the parts apart by colour alone')
      || (signsChange && (is('keeps the old key when the marks change to patterns')
        || is('keeps the wide drawing after a resize')))
      || (twoOfOneTone && is('gives two parts of one tone the same sign'))
      || (places.length > 6 && is('repeats a sign after the sixth part'))),
    coloursMatch: !is('swaps two colours in the key'),
    images: is('makes each mark an image') ? marks.flat().length : 0,
    whyNot: records.flatMap((r) => r.cells.flatMap((c) => (c.why ? [c.why] : []))),
    marksSeen: !is('draws marks to scale however small'),
    summaryOwnPartial: statements,
    toneSaid: places.map((part) => (is('gives a tone by colour alone') ? null : toneOf(part))),
    nowhere: ((expected.nowhere as string[] | undefined) ?? []).filter(() => !is('shows a hidden value in a label')
      && !is('writes an unknown tone word')
      &&!(is('reads only a list of absences') && (p.absences ?? []).some((e) => e && !Array.isArray(e)))),
    markTones: places.map(toneOf),
    rows: records.map((r) => [r.label, ...textOrder.map((part) => written(r, part))]),
    totals: records.map((r) => {
      if (is('gives no total')) return null;
      const own = r.text?.[places.length];
      return own !== undefined && !is("writes its own total over the host's") ? asWritten(own) : r.total;
    }),
    partial: records.map((r, i) => {
      if (hostCounts[i] && is("gives the host's count as the count of parts")) return hostCounts[i];
      return r.used > 0 && r.used < places.length ? [r.used, places.length] : null;
    }),
    covered: hostCounts,
    countsToldApart: !is('writes two bare counts'),
    namedBeside: [...named, ...namedOnce],
    drawnLonger: is('does not say that a record is drawn longer') ? [] : tooShort.map((r) => r.label),
    leftOutCount: is('drops a value past the last part without a word') ? 0 : past,
    summaryNames: said ? p.partLabels : [],
    summarySums: said
      ? sums.map((s) => (s.used || is('gives a sum of zero for a part with nothing to add') ? s.sum : null))
      : [],
    summaryPartial: sums.map((s) => {
      if (is('says values are missing when none is')) return [s.used, records.length];
      return s.used < records.length && !is('gives a partial sum as if complete') ? [s.used, records.length] : null;
    }),
    foldKeyboard: columns && !is('shows the values table without a control'),
  };
}
