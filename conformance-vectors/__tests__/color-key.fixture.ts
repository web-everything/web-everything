/**
 * A logic model of the colour key by itself. It draws nothing: it works out, from the steps of a case, what a right part
 * would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'draws the entries as loose text', 'gives the list no name', 'tells the name without showing it',
  'makes up a name for a list without one', 'says nothing to the developer about a missing name',
  'leaves out a list with no entry', 'sorts the entries by their words', 'puts the sign after the words',
  'draws a fill for every shape', 'draws a band as a fill', 'draws a line upright as the picture has it',
  'draws an unknown shape as a fill', 'draws an unknown tone as neutral', 'rounds a series to a colour',
  'reads a series out of a text', 'draws a glyph without a tone as neutral', 'warns about nothing',
  'warns twice for one entry', 'counts series from zero', 'refuses a series above six',
  'goes on counting colours above six', 'tells two fills apart by colour alone', 'leaves the pattern out of the names',
  'tells two bands apart by colour alone', 'starts the patterns again after the eighth', 'numbers every fill',
  'numbers a single line', 'tells two lines apart by colour alone', 'numbers no points, dashes or dots',
  'gives two entries of one tone one sign', 'numbers glyphs', 'draws one glyph for every tone',
  'lets the series win over the tone', 'takes the colour from the place and not the tone',
  'keeps its own colours when others are forced', 'loses its fills when colours are forced',
  'loses its patterns when colours are forced', 'draws one sign for every gap', 'draws what was not read as no value',
  'draws what is unreadable as no value', 'reads only the word hidden', 'takes any word as a reason',
  'numbers a gap by its place', 'draws a gap with no reason as no value', 'reads a text as a reason',
  'takes a missing figure for zero', 'drops an entry whose figure is zero or missing', 'shows a hidden figure',
  'shows the count of a hidden figure', 'calls every missing figure no value', 'shows no partial count',
  'shows a count when nothing is missing', "drops the host's wording", "writes the host's wording beside a hidden figure",
  'calls a figure missing where no values were given', 'leaves a missing label blank',
  'calls every missing label no value', 'draws no sign beside a missing label', 'puts the sign inside the link',
  'draws no link', 'shows no origin', 'shows an origin beside every link',
  'keeps quiet about a text that names another address', 'links a script address', 'says nothing of a refused link',
  'calls an absent link not allowed', 'links the words of a missing label', 'draws a link 16 pixels high',
  'lets the keyboard stop on every entry', 'gives the target a handle on the page',
  'tells the signs to assistive technology', 'hides the words from assistive technology', 'never wraps',
  'always stands one entry a line', 'breaks an entry between sign and words', 'cuts off a long word',
  'lets a long word push the page sideways', 'does not follow a list set anew', 'puts a new list in place of the old one',
  'draws at every change', 'draws only the first change of a turn', 'finds the record of the focus by its place',
  'finds the record of the focus by its name alone', 'ignores the keys', 'loses the focus when it draws again',
  'finds a record by its name and address only', 'keeps a link that is refused anew', 'writes the keys into the page',
  'reads a label as markup', 'reads a value as markup', 'reads the name as markup', 'counts the records from one',
  'leaves the number in the pattern name', 'writes both a pattern and a number', 'writes the number one too low',
  'leaves the shape out of the names', 'loses its numbers in the dark scheme only',
  'stays light when the colours are forced dark', 'calls the figure of a gap not read no value',
  'calls the figure of an unreadable gap no value', 'takes the reason of a figure from an entry that is no gap',
  'reads no absence for a label that is there',
  'keeps the tone of a hidden label',
  'keeps the tone of a hidden label in a tooltip',
  'colours a hidden entry by its tone',
  'drops the tone of a missing label',
  'counts only the entries without a tone',
] as const;
export type Sample = (typeof samples)[number];

type Absence = { reason?: string; hidden?: boolean };

interface Inputs {
  labels: unknown[];
  marks?: unknown[];
  tones?: unknown[];
  series?: unknown[];
  values?: unknown[];
  texts?: unknown[];
  absences?: unknown[];
  coverage?: ({ used: number; of: number; missing: number } | null)[];
  labelAbsences?: unknown[];
  links?: unknown[];
  keys?: string[];
}

interface Step {
  do: string;
  attributes?: Record<string, string>;
  properties?: Inputs;
  room?: 'all' | 2 | 1 | 'word';
  keys?: string[];
  property?: keyof Inputs;
  to?: unknown;
  scheme?: 'dark';
  steps?: Step[];
  entry?: number;
}

const toneWords = ['neutral', 'info', 'success', 'warning', 'error'];
const shapeWords = ['fill', 'line', 'dashed', 'dotted', 'band', 'point', 'glyph', 'gap'];
const lineShapes = ['line', 'dashed', 'dotted', 'point'];
const page = 'https://page.example/reports/';
const tagsIn = (text: string) => [...text.matchAll(/<([a-z]+)/g)].map((m) => m[1] ?? '');
/** Plain words for the faulty markup samples. */
const bare = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');
const given = (value: unknown) => value !== undefined && value !== null && value !== '';
const asObject = (value: unknown): Absence | undefined => (
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Absence : undefined);

interface Link { href: string | null; origin: string | null; refused: boolean; misnamed: boolean }
const noLink: Link = { href: null, origin: null, refused: false, misnamed: false };

interface Entry {
  place: number;
  word: string | null;
  labelWhy: string | null;
  shape: string | null;
  tone: string | null;
  series: number | null;
  pattern: number | null;
  missing: string | null;
  figure: string | number | null;
  why: string | null;
  partial: number[] | null;
  link: Link;
  key: string | undefined;
  /** The tone given to an entry whose label is hidden: only a faulty part makes anything of it. */
  under: string | null;
}

interface Drawn { name: string | null; entries: Entry[]; warnings: number }

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0] as Step;
  const is = (sample: Sample) => fault === sample;
  const attributes = first.attributes ?? {};

  function readLink(input: unknown): Link {
    if (input === undefined || input === null || input === '') return noLink;
    const refused: Link = { ...noLink, refused: !is('says nothing of a refused link') };
    if (input === false) return refused;
    let address: string;
    let kind: string | undefined;
    let misnamed = false;
    if (typeof input === 'string') address = input;
    else {
      const o = input as Record<string, string | undefined>;
      if (o.state === 'absent') return is('calls an absent link not allowed') ? refused : noLink;
      if (o.state === 'refused') return o.reason ? refused : noLink;
      if (o.state !== 'resolved' || (o.kind !== 'address' && o.kind !== 'record')) return refused;
      if (!o.href || (o.kind === 'address' ? !o.origin : !o.standard || !o.id)) return noLink;
      address = o.href;
      kind = o.kind;
      misnamed = o.flag === 'text-names-another-address' && !is('keeps quiet about a text that names another address');
    }
    const url = new URL(address, page);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      return is('links a script address') ? { ...noLink, href: url.href } : refused;
    }
    const foreign = url.origin !== new URL(page).origin;
    const origin = !is('shows no origin') && (foreign || kind === 'address' || is('shows an origin beside every link'))
      ? url.origin : null;
    return { href: url.href, origin, refused: false, misnamed };
  }

  function draw(p: Inputs): Drawn {
    let warnings = 0;
    const warn = () => { warnings += is('warns twice for one entry') ? 2 : 1; };
    let name: string | null = attributes.label ?? null;
    if (name !== null && is('reads the name as markup')) name = bare(name);
    if (name === null) {
      if (!is('says nothing to the developer about a missing name')) warn();
      if (is('makes up a name for a list without one')) name = 'Key';
    } else if (is('gives the list no name')) name = null;

    const entries: Entry[] = p.labels.map((label, place) => {
      // The words.
      const said = asObject(p.labelAbsences?.[place]);
      const labelHidden = (said?.reason === 'hidden' || (said?.hidden === true && !is('reads only the word hidden')))
        && !(given(label) && is('reads no absence for a label that is there'));
      let word: string | null = given(label) && !labelHidden ? String(label) : null;
      if (word !== null && is('reads a label as markup')) word = bare(word);
      let labelWhy: string | null = word !== null ? null
        : labelHidden ? 'hidden' : said?.reason === 'unknown' ? 'unknown' : 'none';
      if (labelWhy !== null && is('calls every missing label no value')) labelWhy = 'none';
      if (is('leaves a missing label blank')) labelWhy = null;

      // The sign.
      const mark = p.marks?.[place];
      let shape: string | null = given(mark) ? String(mark) : 'fill';
      if (!shapeWords.includes(shape)) {
        if (is('draws an unknown shape as a fill')) shape = 'fill';
        else { shape = null; warn(); }
      }
      if (shape !== null && is('draws a fill for every shape')) shape = 'fill';
      if (shape === 'band' && is('draws a band as a fill')) shape = 'fill';
      let tone: string | null = null;
      let series: number | null = null;
      let missing: string | null = null;
      const absence = p.absences?.[place];
      if (shape === 'gap') {
        const reason = asObject(absence)
          ?? (typeof absence === 'string' && is('reads a text as a reason') ? { reason: absence } : undefined);
        if (!reason) {
          if (is('draws a gap with no reason as no value')) missing = 'none';
          else { shape = null; warn(); }
        } else {
          const hidden = reason.reason === 'hidden' || (reason.hidden === true && !is('reads only the word hidden'));
          const word_ = reason.reason ?? '';
          missing = hidden ? 'hidden' : ['unknown', 'unreadable', 'unread'].includes(word_) ? word_
            : is('takes any word as a reason') && word_ ? word_ : 'none';
          if (missing === 'unread' && is('draws what was not read as no value')) missing = 'none';
          if (missing === 'unreadable' && is('draws what is unreadable as no value')) missing = 'none';
        }
      } else if (shape !== null) {
        // A hidden label takes the tone with it (RV-2); a label missing for another reason leaves it.
        const toneGiven = (labelHidden && !is('keeps the tone of a hidden label'))
          || (word === null && !labelHidden && is('drops the tone of a missing label')) ? undefined : p.tones?.[place];
        if (given(toneGiven)) {
          if (toneWords.includes(String(toneGiven))) tone = String(toneGiven);
          else if (is('draws an unknown tone as neutral')) tone = 'neutral';
          else { shape = null; warn(); }
        }
        if (shape === 'glyph') {
          if (tone === null) {
            if (is('draws a glyph without a tone as neutral')) tone = 'neutral';
            else { shape = null; warn(); }
          }
        } else if (shape !== null) {
          let s: unknown = p.series?.[place];
          if (s !== undefined && s !== null) {
            if (typeof s === 'string' && is('reads a series out of a text')) s = Number(s);
            if (typeof s === 'number' && is('rounds a series to a colour')) s = Math.max(1, Math.round(s));
            if (typeof s === 'number' && Number.isInteger(s) && s >= (is('counts series from zero') ? 0 : 1)
              && !(s > 6 && is('refuses a series above six'))) {
              series = is('counts series from zero') ? s : s - 1;
            } else { shape = null; warn(); }
          }
        }
      }
      if (shape === null) { tone = null; series = null; missing = null; }
      if (shape !== null && labelWhy !== null && is('draws no sign beside a missing label')) shape = null;

      // The figure.
      let figure: string | number | null = null;
      let why: string | null = null;
      let partial: number[] | null = null;
      const value = p.values?.[place];
      if (p.values) {
        const a = asObject(absence);
        const hidden = a?.reason === 'hidden' || (a?.hidden === true && !is('reads only the word hidden'));
        const text = p.texts?.[place];
        const own = typeof text === 'string' && !is("drops the host's wording") ? text : undefined;
        const readable = typeof value === 'string' ? value !== '' : typeof value === 'number' && Number.isFinite(value);
        if (hidden && !is('shows a hidden figure')) {
          why = 'hidden';
          if (own !== undefined && is("writes the host's wording beside a hidden figure")) figure = own;
        } else if (readable) {
          figure = own ?? value as string | number;
          if (typeof figure === 'string' && is('reads a value as markup')) figure = bare(figure);
        } else if (given(value)) why = 'unreadable';
        else {
          why = a?.reason === 'unknown' ? 'unknown' : 'none';
          // A gap's figure that is not given says the reason of its sign, also the two that only a gap has.
          const ofSign = (shape === 'gap' && missing !== null) || is('takes the reason of a figure from an entry that is no gap');
          if (ofSign && a?.reason === 'unread' && !is('calls the figure of a gap not read no value')) why = 'unread';
          if (ofSign && a?.reason === 'unreadable' && !is('calls the figure of an unreadable gap no value')) why = 'unreadable';
        }
        if (why !== null && why !== 'hidden' && is('takes a missing figure for zero')) { figure = 0; why = null; }
        if (why !== null && is('calls every missing figure no value')) why = 'none';
        const c = p.coverage?.[place];
        if (c && (!hidden || is('shows the count of a hidden figure')) && !is('shows no partial count')
          && (c.missing > 0 || is('shows a count when nothing is missing'))) partial = [c.used, c.of];
      } else if (is('calls a figure missing where no values were given')) why = 'none';

      // The link.
      const hasWords = word !== null;
      let link = hasWords || is('links the words of a missing label') ? readLink(p.links?.[place]) : noLink;
      if (is('draws no link')) link = { ...link, href: null };

      return {
        place, word, labelWhy, shape, tone, series, pattern: null, missing, figure, why, partial, link,
        key: is('ignores the keys') ? undefined : p.keys?.[place],
        under: labelHidden && toneWords.includes(String(p.tones?.[place])) ? String(p.tones?.[place]) : null,
      };
    });

    // The second sign.
    for (const e of entries) {
      if (e.shape === null) continue;
      const colourOf = (x: Entry) => x.tone ?? `series-${((x.series ?? x.place) % 6) + 1}`;
      let pattern: number | null = null;
      if (e.shape === 'fill' || e.shape === 'band') {
        pattern = e.place;
        if (is('tells two fills apart by colour alone') && e.shape === 'fill') pattern = null;
        if (is('tells two bands apart by colour alone') && e.shape === 'band') pattern = null;
        if (pattern !== null && is('starts the patterns again after the eighth')) pattern %= 8;
      } else if (lineShapes.includes(e.shape)) {
        const twice = entries.filter((x) => x.shape === e.shape).length > 1;
        pattern = twice || is('numbers a single line') ? e.place : null;
        if (is('tells two lines apart by colour alone') && e.shape === 'line') pattern = null;
        if (is('numbers no points, dashes or dots') && e.shape !== 'line') pattern = null;
      } else if ((e.shape === 'glyph' && is('numbers glyphs')) || (e.shape === 'gap' && is('numbers a gap by its place'))) {
        pattern = e.place;
      }
      if (pattern !== null && is('gives two entries of one tone one sign') && e.tone !== null) {
        pattern = entries.findIndex((x) => x.shape === e.shape && colourOf(x) === colourOf(e));
      }
      e.pattern = pattern;
    }
    let listed = entries;
    if (is('drops an entry whose figure is zero or missing')) listed = listed.filter((e) => !p.values || Boolean(e.figure));
    if (is('sorts the entries by their words')) listed = [...listed].sort((a, b) => String(a.word).localeCompare(String(b.word)));
    return { name, entries: listed, warnings: is('warns about nothing') ? 0 : warnings };
  }

  let inputs: Inputs = { ...(first.properties as Inputs) };
  let drawn = draw(inputs);
  const warnings = drawn.warnings;
  let room = first.room ?? 'all';
  let forced = false;
  let dark = false;
  let focused: number | 'part' | null = null;
  let redraws = 0;
  let replaced = false;
  let noted: Record<string, unknown> | undefined;

  const looks = (e: Entry) => {
    if (e.shape === null) return null;
    if (e.shape === 'gap') return `gap ${is('draws one sign for every gap') ? '' : e.missing} ${e.pattern}`;
    if (e.shape === 'glyph') return `glyph ${is('draws one glyph for every tone') ? '' : e.tone} ${e.pattern}`;
    const lost = (forced && is('loses its patterns when colours are forced')) || (gone() && number(e) !== null);
    return `${e.shape} ${lost ? '' : e.pattern}`;
  };
  /** Whether the numbers of the signs can no longer be seen. */
  const gone = () => forced && dark && is('loses its numbers in the dark scheme only');
  const number = (e: Entry) => {
    if (e.shape === null || e.pattern === null) return null;
    if (e.shape === 'fill' || e.shape === 'band') return e.pattern >= 8 || is('numbers every fill') ? e.pattern + 1 : null;
    return e.pattern + 1;
  };
  const colour = (e: Entry) => {
    if (e.shape === null || e.shape === 'gap') return null;
    if (forced && !is('keeps its own colours when others are forced')) return null;
    const at = e.series ?? (is('counts only the entries without a tone') && e.tone === null
      ? drawn.entries.filter((x) => x.place < e.place && x.tone === null).length : e.place);
    const bySeries = is('goes on counting colours above six') && at > 5 ? null : `series-${(at % 6) + 1}`;
    if (e.under !== null && is('colours a hidden entry by its tone')) return e.under;
    if (e.shape === 'glyph') return e.tone;
    if (e.tone !== null && is('lets the series win over the tone') && e.series !== null) return bySeries;
    if (is('takes the colour from the place and not the tone')) return bySeries;
    return e.tone ?? bySeries;
  };
  const seenShape = (e: Entry) => (forced && e.shape === 'fill' && is('loses its fills when colours are forced')
    ? null : e.shape);
  const names = (e: Entry) => {
    const out: Record<string, string> = {};
    if (e.shape === null) return out;
    if (!is('leaves the shape out of the names')) out['data-mark'] = e.shape;
    if (e.missing !== null) out['data-missing'] = e.missing;
    if (e.tone !== null) out['data-tone'] = e.tone;
    if (e.shape !== 'gap' && e.shape !== 'glyph') {
      if (e.series !== null) out['data-series'] = String(e.series);
      else if (e.tone === null) out['data-series'] = String(e.place);
    }
    // A number that is shown stands in data-sign, a pattern in data-pattern, never both.
    const shown = number(e);
    if (shown !== null) {
      if (is('leaves the number in the pattern name')) out['data-pattern'] = String(shown - 1);
      else {
        if (is('writes both a pattern and a number')) out['data-pattern'] = String((shown - 1) % 8);
        out['data-sign'] = String(is('writes the number one too low') ? shown - 1 : shown);
      }
    } else if (e.pattern !== null && !is('leaves the pattern out of the names')) out['data-pattern'] = String(e.pattern);
    return out;
  };
  const stopsNow = () => drawn.entries.flatMap((e, i) => (e.link.href || is('lets the keyboard stop on every entry') ? [i] : []));

  /** The entry that is the record that had the focus. */
  function find(old: Entry, at: number, next: Entry[]): number | 'part' {
    const to = (i: number) => (i >= 0 && next[i]?.link.href ? i : 'part');
    if (is('loses the focus when it draws again')) return 'part';
    if (is('finds the record of the focus by its place')) return to(Math.min(at, next.length - 1));
    if (old.key !== undefined) return to(next.findIndex((e) => e.key === old.key));
    const both = next.findIndex((e) => e.link.href === old.link.href && e.word === old.word);
    if (both >= 0) return to(both);
    if (is('finds the record of the focus by its name alone')) return to(next.findIndex((e) => e.word === old.word));
    const same = next.filter((e) => e.link.href === old.link.href);
    if (same.length === 1 && !is('finds a record by its name and address only')
      && drawn.entries.filter((e) => e.link.href === old.link.href).length === 1) return to(next.indexOf(same[0] as Entry));
    return 'part';
  }

  function turn(changes: Step[]) {
    const next: Inputs = { ...inputs };
    for (const c of changes) (next as unknown as Record<string, unknown>)[c.property as string] = c.to;
    inputs = next;
    if (is('does not follow a list set anew')) return;
    const after = draw(next);
    if (is('keeps a link that is refused anew')) {
      after.entries.forEach((e, i) => {
        const before = drawn.entries[i];
        if (e.link.refused && before?.link.href) e.link = before.link;
      });
    }
    if (JSON.stringify(after) !== JSON.stringify(drawn)) {
      redraws += 1;
      if (is('puts a new list in place of the old one')) replaced = true;
    }
    if (typeof focused === 'number') {
      const old = drawn.entries[focused] as Entry;
      focused = find(old, focused, after.entries);
    }
    drawn = after;
  }

  function observe(): Record<string, unknown> {
    const expected = vector.expect as Record<string, unknown>;
    const entries = drawn.entries;
    const loose = is('draws the entries as loose text') || (entries.length === 0 && is('leaves out a list with no entry'));
    const each = entries.map((_, i) => i);
    const size = room === 'all' || is('never wraps') ? entries.length || 1
      : is('always stands one entry a line') || room === 'word' ? 1 : room;
    const lines = each.filter((i) => i % (is('always stands one entry a line') ? 1 : size) === 0)
      .map((i) => each.slice(i, i + (is('always stands one entry a line') ? 1 : size)));
    const look = entries.map((e) => (seenShape(e) === null ? null : looks(e)));
    const words = entries.map((e) => e.word);
    const figures = entries.map((e) => e.figure);
    const partial = entries.map((e) => e.partial);
    const origins = entries.map((e) => e.link.origin);
    const addresses = entries.map((e) => e.link.href);
    const carried = entries.map(names);
    const wrote = JSON.stringify([words, figures, partial, origins, addresses, carried,
      is('writes the keys into the page') ? inputs.keys : null,
      is('keeps the tone of a hidden label in a tooltip') ? entries.map((e) => e.under) : null]);
    const made = [
      ...(is('reads a label as markup') ? inputs.labels.flatMap((l) => tagsIn(String(l))) : []),
      ...(is('reads the name as markup') ? tagsIn(attributes.label ?? '') : []),
      ...(is('reads a value as markup') ? (inputs.values ?? []).flatMap((v) => tagsIn(String(v))) : []),
    ];
    const links = entries.filter((e) => e.link.href);
    return {
      list: !loose,
      name: drawn.name,
      nameSeen: drawn.name !== null && !is('tells the name without showing it'),
      items: loose ? 0 : entries.length,
      words,
      labelWhy: entries.map((e) => e.labelWhy),
      shapes: entries.map(seenShape),
      alike: look.map((l) => (l === null ? null : look.indexOf(l))),
      flat: entries.map((e) => (e.shape !== null && ['line', 'dashed', 'dotted'].includes(e.shape)
        ? !is('draws a line upright as the picture has it') : null)),
      numbers: entries.map((e) => (gone() ? null : number(e))),
      readable: entries.map((e) => (number(e) === null ? null : !gone())),
      surface: dark && !is('stays light when the colours are forced dark') ? 'dark' : 'light',
      colour: entries.map(colour),
      names: carried,
      together: entries.map((e) => (seenShape(e) === null ? null
        : !(is('puts the sign after the words') || (room !== 'all' && is('breaks an entry between sign and words'))))),
      records: each.map((i) => (is('counts the records from one') ? i + 1 : i)),
      warnings,
      figures,
      why: entries.map((e) => e.why),
      partial,
      links: addresses,
      origins,
      notAllowed: entries.map((e) => e.link.refused),
      misnamed: entries.map((e) => e.link.misnamed),
      stops: stopsNow(),
      bigEnough: links.map(() => !is('draws a link 16 pixels high')),
      beyondWords: is('puts the sign inside the link') ? links.length : 0,
      noHandle: links.map(() => !is('gives the target a handle on the page')),
      signsTold: is('tells the signs to assistive technology') ? entries.filter((e) => e.shape !== null).length : 0,
      wordsTold: entries.map(() => !is('hides the words from assistive technology')),
      lines,
      seen: !(room === 'word' && is('cuts off a long word')),
      sideways: (room !== 'all' && is('never wraps')) || (room === 'word' && is('lets a long word push the page sideways')),
      inPlace: !replaced,
      redraws,
      focus: focused,
      noElement: ((expected.noElement as string[] | undefined) ?? []).filter((tag) => !made.includes(tag)),
      nowhere: ((expected.nowhere as string[] | undefined) ?? []).filter((text) => !wrote.includes(text)),
      noted,
    };
  }

  for (const step of steps.slice(1)) {
    if (step.do === 'note') {
      const now = observe();
      noted = Object.fromEntries((step.keys ?? []).map((k) => [k, now[k]]));
    } else if (step.do === 'focus') {
      const at = step.entry as number;
      if (drawn.entries[at]?.link.href) focused = at;
    } else if (step.do === 'colours') {
      forced = true;
      dark = step.scheme === 'dark';
    }
    else if (step.do === 'room') room = step.to as typeof room;
    else {
      const changes = step.do === 'together' ? step.steps ?? [] : [step];
      if (is('draws at every change')) changes.forEach((c) => turn([c]));
      else if (is('draws only the first change of a turn')) turn(changes.slice(0, 1));
      else turn(changes);
    }
  }
  return observe();
}
