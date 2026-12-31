/**
 * A logic model of pagination. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws although a number cannot be read', 'does not warn about a number it cannot read',
  'reads a page of 0 as the first page', 'reads the number at the start of a text', 'takes a missing total as 0',
  'does not count a page past the end as the last one', 'does not warn about a page past the end',
  'warns although all is well', 'draws after every value that is set', 'warns about what stood in between',
  'gives the part no landmark', 'does not name the landmark', 'does not warn about a missing label',
  'keeps a landmark when there is one page', 'shows the controls when there is one page',
  'shows a range for a total of 0', 'leaves out a control that is not available',
  'does not tell that a control is not available', 'tells a control that is available as not available',
'keeps a control that is not available in the Tab order',
  'acts on a press although the control is not available', 'loses the focus when a control turns unavailable',
  'moves the focus elsewhere when the controls go', 'ignores last', 'lets last count although there is a total',
  'ends the range beyond the total', 'writes a page of one record as a span',
  'counts the records without a total', 'writes an end on the last page without a total',
  'writes numbers in English whatever the page language', 'writes numbers without grouping',
  'leaves the total off the range', 'changes the page by itself on a press', 'asks for the page shown',
  'counts a second press from the page asked for', 'sends no event for a press', 'sends each event twice',
  'keeps the event from bubbling', 'makes links without a param', 'does not take up the property page',
  'makes buttons although there is a param', 'drops the rest of the query', 'keeps the part after the number sign',
  'adds the parameter beside the old one', 'ends the query at a second question mark', 'writes a value back without its encoding',
  'knows the old parameter only by its plain spelling', 'calls the parameter page whatever param says',
  'sends an event when a link is pressed', 'follows a link that the page cancelled', 'cancels the click itself', 'keeps the click from the page',
  'keeps an address on a control that is not available', 'takes the focus from a link that turns unavailable',
  'says the place at the first drawing', 'says nothing after a change', 'says a change twice',
  'says something when nothing changed', 'says it assertively', 'leaves the range off what it says',
  'says nothing about a new page size or total', 'takes the focus from elsewhere after a change',
  'moves the focus to the current number after a change', 'loses the focus after a change',
  'loses the focus when its number goes', 'goes to the first number when the focused one goes',
  'draws previous and next anew', 'shows every page', 'does not fill up to seven places',
  'puts a sign for a single page', 'shows no sign', 'shows two pages on each side of the current one',
  'shows numbers for a single page', 'tells the sign', 'lets the sign be pressed', 'does not name the numbers',
  'does not mark the current number', 'marks every number as current',
  'sends an event for a press on the current number', 'keeps the numbers when the row does not fit',
  'drops the numbers when the row just fits', 'does not bring the numbers back',
  'loses the focus when the numbers go', 'gives the focus to Previous when the numbers go',
  'gives the focus to Next when the numbers go on the last page', 'does not warn about numbers without a total',
  'shows numbers without a total', 'never shows numbers', 'reads the label as markup',
  'draws what is pressed smaller than a control', 'gives the part no name for styling',
  'gives the range no name for styling', 'gives previous no name for styling', 'gives next no name for styling',
  'gives the numbers no name for styling', 'gives the sign no name for styling',
  'writes a number sign back without its encoding', 'draws nothing for a very large total','makes links that lead to another site', 'holds the focus when Tab is pressed',
] as const;
export type Sample = (typeof samples)[number];

type Values = Record<string, string | number | boolean | null>;
type Step = {
  do: string; attributes?: Values; values?: Values; by?: 'property'; lang?: string; address?: string;
  room?: 'wide' | 'just' | 'short'; cancels?: string[]; on?: string; key?: string; to?: string; of?: string[];
};
type Sign = number | 'gap';
type Drawn = {
  form: 'controls' | 'range' | 'none';
  range: string | null;
  rangeNumbers: string[];
  landmark: string | null;
  places: Sign[];
  page: number;
  size: number;
  total: number | null;
  first: boolean;
  last: boolean;
  markup: boolean;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const lang = first.lang ?? 'en';
  const address = first.address ?? '/';

  const values: Values = { ...first.attributes! };
  let room = first.room ?? 'wide';
  let focused: string | null = 'before';
  let warned = false;
  /** Whether the numbers have been taken away for room, for a part that does not bring them back. */
  let lost = false;
  /** The page that a faulty part counts from. */
  let asked: number | null = null;
  /** Whether Previous and Next are still the elements that they were at the start. */
  let rebuilt = false;
  const events: unknown[] = [];
  const aroundEvents: unknown[] = [];
  const clicks: string[] = [];
  const followed: string[] = [];
  const cancelledBefore: string[] = [];
  const said: string[] = [];
  const saidNumbers: string[][] = [];
  const drawnBetween: boolean[] = [];
  const readings: Record<string, unknown>[] = [];

  const warn = (sample?: Sample) => {
    if (!sample || !is(sample)) warned = true;
  };

  /** A whole number of at least `least`, `undefined` when it is left out, `NaN` when it cannot be read. */
  const number = (name: string, least: number): number | undefined => {
    const raw = values[name];
    if (raw === undefined || raw === null) return undefined;
    const text = String(raw);
    if (is('reads the number at the start of a text') && /^\d/.test(text)) return Math.max(parseInt(text, 10), least);
    if (name === 'page' && text === '0' && is('reads a page of 0 as the first page')) return 1;
    if (!/^\d+$/.test(text) || Number(text) < least) return Number.NaN;
    return Number(text);
  };

  const write = (n: number) => new Intl.NumberFormat(is('writes numbers in English whatever the page language') ? 'en' : lang,
    { useGrouping: !is('writes numbers without grouping') }).format(n);

  /** The pages from `a` to `b`. */
  const span = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  /** More pages than a faulty part can make a list of. */
  const tooMany = 100000;

  /** The row of numbers for page `p` of `n`, worked out without a list of all pages. */
  const row = (n: number, p: number): Sign[] => {
    const side = is('shows two pages on each side of the current one') ? 2 : 1;
    const places = 5 + 2 * side;
    if (is('shows every page') || n <= places) return span(1, n);
    let shown: number[];
    const edge = places - 2;
    if (is('does not fill up to seven places')) {
      shown = [...new Set([1, ...span(Math.max(1, p - side), Math.min(n, p + side)), n])];
    } else if (p <= edge - side - (is('puts a sign for a single page') ? 1 : 0)) {
      shown = [...span(1, edge), n];
    } else if (p >= n - edge + side + 1 + (is('puts a sign for a single page') ? 1 : 0)) {
      shown = [1, ...span(n - edge + 1, n)];
    } else {
      shown = [1, ...span(p - side, p + side), n];
    }
    const out: Sign[] = [];
    shown.forEach((k, i) => {
      const before = i ? shown[i - 1] : 0;
      if (k - before === 2 && !is('puts a sign for a single page')) out.push(k - 1);
      else if (k - before > 1) out.push('gap');
      out.push(k);
    });
    return is('shows no sign') ? out.filter((sign) => sign !== 'gap') : out;
  };

  const numbersFit = () => {
    if (is('keeps the numbers when the row does not fit')) return true;
    if (is('drops the numbers when the row just fits')) return room === 'wide';
    return room !== 'short';
  };

  const draw = (): Drawn => {
    const nothing: Drawn = {
      form: 'none', range: null, rangeNumbers: [], landmark: null, places: [], page: 0, size: 0, total: null,
      first: true, last: true, markup: false,
    };
    const given = number('page', 1) ?? 1;
    const size = number('page-size', 1) ?? Number.NaN;
    let total = number('total', 0) ?? null;
    if (total === null && is('takes a missing total as 0')) total = 0;
    let page = given;
    let bad = false;
    if ([given, size, total ?? 0].some(Number.isNaN)) {
      warn('does not warn about a number it cannot read');
      if (!is('draws although a number cannot be read')) return nothing;
      bad = true;
      page = Number.isNaN(given) ? 1 : given;
      if (Number.isNaN(total)) total = null;
    }
    const per = bad && Number.isNaN(size) ? 20 : size;
    if (total === 0 && !is('shows a range for a total of 0')) return nothing;
    const count = total === null ? null : Math.max(1, Math.ceil(total / per));
    if (count !== null && count > tooMany && (is('draws nothing for a very large total')
      || (is('shows every page') && values.numbered === true))) return nothing;
    if (count !== null && page > count) {
      warn('does not warn about a page past the end');
      if (!is('does not count a page past the end as the last one')) page = count;
    }
    const flag = values.last === true && !is('ignores last');
    const isLast = count === null ? flag : page >= count || (flag && is('lets last count although there is a total'));
    const single = count === null ? page === 1 && isLast : count === 1;
    const from = (page - 1) * per + 1;
    let to = page * per;
    if (total !== null && !is('ends the range beyond the total')) to = Math.min(to, total);
    const word = lang === 'de' ? 'von' : 'of';
    const open = total === null && isLast && !is('writes an end on the last page without a total');
    const oneRecord = total !== null && from === to && !is('writes a page of one record as a span');
    const span = open ? `${lang === 'de' ? 'ab' : 'from'} ${write(from)}`
      : oneRecord ? write(from) : `${write(from)}–${write(to)}`;
    const shownTotal = total ?? (is('counts the records without a total') ? to : null);
    const withTotal = shownTotal !== null && !is('leaves the total off the range');
    const range = withTotal ? `${span} ${word} ${write(shownTotal!)}` : span;
    const rangeNumbers = [...(open ? [from] : oneRecord ? [from] : [from, to]), ...(withTotal ? [shownTotal!] : [])].map(write);

    const form = single && !is('shows the controls when there is one page') ? 'range' : 'controls';
    const label = typeof values.label === 'string' ? values.label : '';
    const markup = label.includes('<') && is('reads the label as markup');
    let landmark: string | null = is('does not name the landmark') ? '' : markup
      ? label.split('<').map((part) => part.slice(part.indexOf('>') + 1)).join('') : label;
    if (form === 'range' && !is('keeps a landmark when there is one page')) landmark = null;
    if (is('gives the part no landmark')) landmark = null;
    if (form === 'controls' && !label) warn('does not warn about a missing label');

    let places: Sign[] = [];
    if (values.numbered === true && !is('never shows numbers')) {
      if (total === null) {
        warn('does not warn about numbers without a total');
        if (is('shows numbers without a total')) places = row(page, page);
      } else if (!single || is('shows numbers for a single page')) {
        places = row(count!, page);
      }
    }
    if (places.length && !numbersFit()) {
      places = [];
      lost = true;
    }
    if (lost && is('does not bring the numbers back')) places = [];
    if (is('warns although all is well')) warn();
    return { form, range, rangeNumbers, landmark, places, page, size: per, total, first: page === 1, last: isLast, markup };
  };

  let view = draw();

  const linked = () => (is('makes links without a param') ? true
    : values.param !== undefined && !is('makes buttons although there is a param'));
  const unavailable = (on: string) => view.form === 'controls'
    && ((on === 'previous' && view.first) || (on === 'next' && view.last));
  const stands = (on: string) => view.form === 'controls' && !(unavailable(on) && is('leaves out a control that is not available'));
  const pageOf = (on: string) => (on === 'previous' ? Math.max(1, view.page - 1) : on === 'next' ? view.page + 1
    : Number(on.slice('page-'.length)));

  /** The address that a link to `page` leads to, its query pairs sorted by name. */
  const url = (page: number) => {
    const [whole, hash] = address.split('#');
    const start = is('ends the query at a second question mark') ? whole.split('?').slice(0, 2).join('?') : whole;
    const at = start.indexOf('?');
    const [path, query] = at < 0 ? [start, ''] : [start.slice(0, at), start.slice(at + 1)];
    const name = is('calls the parameter page whatever param says') ? 'page' : String(values.param ?? 'page');
    const kept = is('knows the old parameter only by its plain spelling')
      ? query.split('&').filter((pair) => !pair.startsWith(`${name}=`)).map((pair) => [...new URLSearchParams(pair)])
      : query.split('&').map((pair) => [...new URLSearchParams(pair)].filter(([key]) => key !== name || is('adds the parameter beside the old one')));
    let pairs: string[][] = kept.flat();
    if (is('drops the rest of the query')) pairs = [];
    pairs.push([name, String(page)]);
    pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const tail = hash !== undefined && is('keeps the part after the number sign') ? `#${hash}` : '';
    // An address on the page's own origin is written without it.
    const origin = is('makes links that lead to another site') ? 'https://elsewhere.example' : '';
    // One pair never reads as two: what would divide pairs stays encoded.
    const safe = (text: string) => (is('writes a value back without its encoding') ? text
      : text.replace(is('writes a number sign back without its encoding') ? /[%&]/g : /[%&#]/g,
        (sign) => encodeURIComponent(sign)));
    const query_ = pairs.map(([key, text]) => `${safe(key).replace(/=/g, '%3D')}=${safe(text)}`).join('&');
    return `${origin}${path}?${query_}${tail}`;
  };
  const goesOf = (on: string): string | null => {
    if (!linked() || !stands(on)) return null;
    if (unavailable(on) && !is('keeps an address on a control that is not available')) return null;
    return url(pageOf(on));
  };

  /** What `Tab` reaches, in order. */
  const stops = () => {
    const reachable = (on: string) => stands(on)
      && (!unavailable(on) || is('keeps a control that is not available in the Tab order'));
    const numbers = view.places.flatMap((sign) => (sign === 'gap'
      ? (is('lets the sign be pressed') ? ['gap'] : []) : [`page-${sign}`]));
    return [...(reachable('previous') ? ['previous'] : []), ...numbers, ...(reachable('next') ? ['next'] : [])];
  };

  /** What is said after a change, or what a faulty part says in its place. */
  const say = () => {
    if (view.form === 'none' || is('says nothing after a change')) return;
    const count = view.total === null ? null : Math.max(1, Math.ceil(view.total / view.size));
    const place = count === null ? `Page ${write(view.page)}` : `Page ${write(view.page)} of ${write(count)}`;
    let text = is('leaves the range off what it says') ? place : `${place}, ${view.range}`;
    if (is('says it assertively')) text = `assertive: ${text}`;
    const figures = [write(view.page), ...(count === null ? [] : [write(count)]),
      ...(is('leaves the range off what it says') ? [] : view.rangeNumbers)];
    for (let i = 0; i < (is('says a change twice') ? 2 : 1); i += 1) {
      said.push(text);
      saidNumbers.push(figures);
    }
  };

  /** The end of a turn: the part draws what the page set in it, and says the new place. */
  const commit = () => {
    const old = view;
    view = draw();
    if (view.page !== old.page) asked = null;
    const changed = view.page !== old.page || view.size !== old.size || view.total !== old.total;
    const onlyPage = is('says nothing about a new page size or total') && view.page === old.page;
    if ((changed && !onlyPage) || is('says something when nothing changed')) say();
    if (is('draws previous and next anew') && changed) {
      rebuilt = true;
      if (focused === 'previous' || focused === 'next') focused = null;
    }
    settle(old);
  };

  /** Where the focus is after the drawing has changed from `old`. */
  const settle = (old: Drawn) => {
    const changed = view.page !== old.page || view.size !== old.size || view.total !== old.total;
    if (changed && is('takes the focus from elsewhere after a change') && view.form === 'controls') focused = 'next';
    if (changed && is('loses the focus after a change')) focused = null;
    if (changed && is('moves the focus to the current number after a change') && view.places.length) {
      focused = `page-${view.page}`;
    }
    if (focused === 'previous' || focused === 'next') {
      const turned = unavailable(focused);
      const link = linked();
      if (!stands(focused)) focused = is('moves the focus elsewhere when the controls go') ? 'after' : null;
      else if (turned && !link && is('loses the focus when a control turns unavailable')) focused = null;
      else if (turned && link && is('takes the focus from a link that turns unavailable')) focused = null;
      return;
    }
    if (!focused?.startsWith('page-') || view.places.includes(pageOf(focused))) return;
    if (view.places.length) {
      if (is('loses the focus when its number goes')) focused = null;
      else if (is('goes to the first number when the focused one goes')) focused = 'page-1';
      else focused = `page-${view.page}`;
    } else if (view.form !== 'controls') {
      focused = null;
    } else if (is('loses the focus when the numbers go')) {
      focused = null;
    } else if (is('gives the focus to Previous when the numbers go')) {
      focused = 'previous';
    } else {
      focused = view.last && !is('gives the focus to Next when the numbers go on the last page') ? 'previous' : 'next';
    }
  };

  const send = (page: number) => {
    const event = { page };
    for (let i = 0; i < (is('sends each event twice') ? 2 : 1); i += 1) {
      events.push(event);
      if (!is('keeps the event from bubbling')) aroundEvents.push(event);
    }
  };

  /** A press, or `Enter`, on what has the name `on`. */
  const activate = (on: string) => {
    if (on === 'gap') {
      if (view.places.includes('gap') && is('lets the sign be pressed')) send(view.page);
      return;
    }
    const isNumber = on.startsWith('page-');
    if (isNumber ? !view.places.includes(pageOf(on)) : !stands(on)) return;
    focused = on;
    if (unavailable(on) && !is('acts on a press although the control is not available')) return;
    const to = is('asks for the page shown') ? view.page
      : is('counts a second press from the page asked for') && asked !== null && !isNumber
        ? asked + (on === 'next' ? 1 : -1) : pageOf(on);
    const heard = !is('keeps the click from the page');
    if (heard) clicks.push(on);
    if (linked()) {
      if (is('cancels the click itself')) cancelledBefore.push(on);
      const refused = (heard && first.cancels?.includes(on) && !is('follows a link that the page cancelled'))
        || is('cancels the click itself');
      if (!refused) followed.push(url(to));
      if (is('sends an event when a link is pressed')) send(to);
      return;
    }
    if (isNumber && to === view.page && !is('sends an event for a press on the current number')) return;
    asked = to;
    if (!is('sends no event for a press')) send(to);
    if (is('changes the page by itself on a press')) {
      values.page = String(to);
      commit();
    }
  };

  const observe = (key: string): unknown => {
    const controls = ['previous', 'next'];
    const numbers = view.places.filter((sign): sign is number => sign !== 'gap');
    switch (key) {
      case 'form': return view.form;
      case 'range': return view.range;
      case 'rangeNumbers': return view.rangeNumbers;
      case 'landmark': return view.landmark;
      case 'roles': return Object.fromEntries(controls.map((on) => [on, stands(on) ? (linked() ? 'link' : 'button') : null]));
      case 'unavailable': return is('does not tell that a control is not available') ? []
        : controls.filter((on) => stands(on)
          && (unavailable(on) || is('tells a control that is available as not available')));
      case 'stops': return is('holds the focus when Tab is pressed') && stops().length ? [...stops(), 'stuck'] : stops();
      case 'goes': return Object.fromEntries(controls.map((on) => [on, goesOf(on)]));
      case 'numberGoes': return linked() ? numbers.map((n) => url(n)) : numbers.map(() => null);
      case 'places': return view.places;
      case 'numberNames': return numbers.map((n) => (is('does not name the numbers') ? write(n) : `Page ${write(n)}`));
      case 'current': return is('does not mark the current number') ? []
        : is('marks every number as current') ? numbers : numbers.filter((n) => n === view.page);
      case 'gapsTold': return is('tells the sign') ? view.places.filter((sign) => sign === 'gap').length : 0;
      case 'events': return [...events];
      case 'aroundEvents': return [...aroundEvents];
      case 'clicks': return [...clicks];
      case 'followed': return [...followed];
      case 'cancelledBefore': return [...cancelledBefore];
      case 'said': return [...said];
      case 'saidNumbers': return [...saidNumbers];
      case 'warned': return warned;
      case 'focused': return focused;
      case 'same': return { previous: !rebuilt, next: !rebuilt };
      case 'drawnBetween': return [...drawnBetween];
      case 'smallTargets': return is('draws what is pressed smaller than a control')
        ? [...controls.filter(stands), ...numbers.map((n) => `page-${n}`)] : [];
      case 'noElement': return view.markup ? [] : ['b'];
      case 'pieces': return [
        ['pagination', view.form !== 'none', 'gives the part no name for styling'],
        ['range', view.form !== 'none', 'gives the range no name for styling'],
        ['previous', stands('previous'), 'gives previous no name for styling'],
        ['next', stands('next'), 'gives next no name for styling'],
        ['page', numbers.length > 0, 'gives the numbers no name for styling'],
        ['gap', view.places.includes('gap'), 'gives the sign no name for styling'],
      ].filter(([, there, sample]) => there && !is(sample as Sample)).map(([name]) => name);
      default: return undefined;
    }
  };

  if (is('says the place at the first drawing')) say();

  for (const step of steps.slice(1)) {
    if (step.do === 'set') {
      const deaf = step.by === 'property' && is('does not take up the property page');
      const entries = Object.entries(step.values!);
      let warnedBefore: boolean = warned;
      for (const [name, value] of entries) {
        if (deaf) continue;
        values[name] = typeof value === 'number' ? String(value) : value;
        const before = JSON.stringify(view);
        if (is('draws after every value that is set')) commit();
        else if (is('warns about what stood in between')) {
          warnedBefore = warned;
          draw();
          warned = warned || warnedBefore;
        }
        drawnBetween.push(JSON.stringify(view) !== before);
      }
      if (!is('draws after every value that is set')) commit();
    } else if (step.do === 'press') {
      if (['before', 'after', 'field'].includes(step.on!)) focused = step.on!;
      else activate(step.on!);
    } else if (step.do === 'key') {
      // A key acts only on the part's own control that has the focus.
      if (focused && /^(previous|next|gap|page-\d+)$/.test(focused)) activate(focused);
    } else if (step.do === 'tab-to') {
      const order = [...stops(), 'after'];
      focused = order.includes(step.on!) ? step.on! : 'after';
    } else if (step.do === 'room') {
      const old = view;
      room = step.to as typeof room;
      view = draw();
      settle(old);
    } else if (step.do === 'read') {
      readings.push(Object.fromEntries(step.of!.map((key) => [key, observe(key)])));
    }
  }

  return Object.fromEntries(vector.observeVia.map((key) => [key, key === 'readings' ? readings : observe(key)]));
}
