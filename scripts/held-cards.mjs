/**
 * Pure held-card parsing and filing plans. Operator rule 21 defers backlog filing
 * while the host or PR queue is busy, then batches the held list into one lane/PR.
 * Line offsets are zero-based and endLine is exclusive.
 */
import { findUnmarkedLocusRefs } from './check-standards-rules.mjs';
import { prefixOwnPathMentions } from './operations/deliver-item-wrapper.mjs';
import { UNSIZED_KINDS } from './backlog/scaffold.mjs';

export const DEFAULT_MAX_LOAD = 15;
export const DEFAULT_MAX_OPEN_PRS = 20;
export const DEFAULT_MAX_HELD_HOURS = 24;
export const MIN_MAX_HELD_HOURS = 24;

/** Shared writer/reader wall time; independent of the host time zone. */
export function etWallTime(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** Only the final writer stamp (optionally followed by its metadata) supplies age.
 * Check both ET offsets by round-trip: gaps/invalid dates refuse; folds use the younger instant. */
export function heldAt(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  const last = lines.at(-1);
  const line = /^    <!-- held-card: .* -->$/.test(last) ? lines.at(-2) : last;
  const match = /^    \(held (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) ET\)$/.exec(line);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wall = `${year}-${month}-${day} ${hour}:${minute}`;
  const candidates = [4, 5].map(offset => new Date(Date.UTC(+year, +month - 1, +day, +hour + offset, +minute)))
    .filter(date => etWallTime(date) === wall);
  return candidates.length ? new Date(Math.max(...candidates.map(date => date.getTime()))) : null;
}

/** Pending raw item numbers strictly past the limit, in list order. No usable age means no exception. */
export function agedNums(items, { now, maxHeldHours = DEFAULT_MAX_HELD_HOURS }) {
  if (!Number.isFinite(now?.getTime()) || !Number.isFinite(maxHeldHours) || maxHeldHours < MIN_MAX_HELD_HOURS) return [];
  return items.filter(item => {
    if (item.done) return false;
    const held = heldAt(item.text);
    return held !== null && now - held > maxHeldHours * 3_600_000;
  }).map(item => item.num);
}

/** Age changes filing admission, never quiet or its reasons. Unknown veto flags refuse the exception. */
export function admitFiling(verdict, selected, aged) {
  if (verdict?.quiet === true) return { mode: 'quiet', file: selected, waiting: [] };
  if (verdict?.quiet !== false || verdict.loadBusy !== false || verdict.truncated !== false)
    return { mode: 'busy', file: [], waiting: selected };
  const file = selected.filter(num => aged.has(num));
  return { mode: file.length ? 'aged' : 'busy', file, waiting: selected.filter(num => !aged.has(num)) };
}

/** The item's title: its first closed `**bold**` span, else the line with any unclosed `**` stripped; trailing
 *  `.`, `:` or `,` dropped (a lead like "Follow-up from #3981 (...):" reads as a title, not a dangling clause). */
export function heldTitle(firstLine) {
  const bold = /\*\*(.*?)\*\*/.exec(firstLine)?.[1] ?? firstLine.replace(/\*\*/g, '');
  return bold.trim().replace(/[.:,]+$/, '').trim();
}

/** FILED|BUILT when an item's FIRST line carries a completion marker, else null. Two shapes only: the bold
 *  `**FILED …**` span `markFiled` appends at the END of the line (never the leading title span itself), and the
 *  word right after a leading bold title (`**Title.** BUILT`). An uppercase mention in a title, body,
 *  continuation line or metadata is ordinary prose, never a marker. */
export function completionMarker(text) {
  const rest = text.split('\n', 1)[0].replace(/^\d+\.\s+/, '');
  const afterTitle = rest.replace(/^\*\*[^*]+\*\*/, '');
  return /\*\*(FILED|BUILT)\b[^*]*\*\*\s*$/.exec(afterTitle)?.[1] ?? /^\*\*[^*]+\*\*\s+(FILED|BUILT)\b/.exec(rest)?.[1] ?? null;
}

export function parseHeldCards(md) {
  const lines = md.split(/\r?\n/);
  const items = [];
  const outside = [];
  for (let i = 0; i < lines.length;) {
    const match = /^(\d+)\.\s+(.*)/.exec(lines[i]);
    if (!match) { outside.push(lines[i++]); continue; }
    const startLine = i++;
    while (i < lines.length && !/^\d+\.\s+|^## /.test(lines[i]) &&
      (/^ +/.test(lines[i]) || !lines[i].trim())) i++;
    let endLine = i;
    while (endLine > startLine + 1 && !lines[endLine - 1].trim()) endLine--;
    const text = lines.slice(startLine, endLine).join('\n');
    let meta = null;
    const metadata = /<!-- held-card:\s*(.*?)\s*-->/.exec(text);
    if (metadata) {
      try { meta = JSON.parse(metadata[1]); } catch { /* Free-form notes can have malformed metadata. */ }
    }
    const doneReason = completionMarker(text);
    items.push({ num: Number(match[1]), title: heldTitle(match[2]),
      text, startLine, endLine, done: !!doneReason, doneReason, meta });
  }
  for (const line of outside) {
    const filed = /FILED\b.*?\bitems?\s+(\d+(?:\s*[–-]\s*\d+|(?:\s*,\s*\d+)*))/.exec(line);
    const built = /\bitem\s+(\d+)\b[^\n]*\bBUILT\b/.exec(line);
    for (const item of items) {
      const range = filed && /^(\d+)\s*[–-]\s*(\d+)$/.exec(filed[1]);
      const included = filed && (range ? item.num >= Number(range[1]) && item.num <= Number(range[2]) :
        filed[1].split(',').map(Number).includes(item.num));
      if (!item.done && (included || (built && item.num === Number(built[1])))) {
        item.done = true;
        item.doneReason = included ? 'FILED' : 'BUILT';
      }
    }
  }
  return { items, nextNum: Math.max(0, ...items.map(item => item.num)) + 1 };
}

export function appendHeldCard(md, { title, body = '', meta = null, nowEt }) {
  if (typeof title !== 'string' || !title.trim()) throw new TypeError('title must not be empty');
  // A newline in the title would start a column-0 line, and `N. ` there reads as a second card.
  if (/[\r\n]/.test(title.trim())) throw new TypeError('title must be a single line (no CR/LF)');
  // parseHeldCards splits only on \r?\n; a lone CR in the body would look like a line break to other readers.
  if (/\r(?!\n)/.test(body)) throw new TypeError('body must not contain a bare CR');
  const { nextNum: num, items: before } = parseHeldCards(md);
  const [first, ...rest] = body.split(/\r?\n/);
  const entry = [`${num}. **${title.trim().replace(/\.$/, '')}.**${first ? ` ${first}` : ''}`,
    ...rest.map(line => `    ${line}`), `    (held ${nowEt} ET)`,
    ...(meta === null ? [] : [`    <!-- held-card: ${JSON.stringify(meta)} -->`])].join('\n');
  const next = `${md.trimEnd()}\n\n${entry}\n`;
  // Round-trip the result through the parser instead of guessing every hostile shape: it must read back as exactly
  // one new, not-done card carrying exactly the metadata given (a body can otherwise forge a trailing FILED/BUILT
  // marker on the first line, or a `held-card:` comment that shadows the real one).
  const parsed = parseHeldCards(next).items;
  const added = parsed.at(-1);
  if (parsed.length !== before.length + 1 || added?.num !== num) throw new TypeError('held card would not parse back as a single new card');
  if (added.title !== title.trim().replace(/[.:,]+$/, '').trim()) throw new TypeError('title does not survive as one bold title (stray ** in it?)');
  if (added.done) throw new TypeError(`held card reads as a ${added.doneReason} done marker (first body line, or a FILED/BUILT line elsewhere in the list naming this number)`);
  if (JSON.stringify(added.meta) !== JSON.stringify(meta)) throw new TypeError('held card metadata does not read back as given (a body line carrying its own held-card comment, or meta text containing "-->")');
  return { md: next, num };
}

export function quietVerdict({ load1, openPrs, previous, maxLoad = DEFAULT_MAX_LOAD,
  maxOpenPrs = DEFAULT_MAX_OPEN_PRS, maxPrGrowth, truncated = false }) {
  const reasons = [];
  const loadBusy = load1 >= maxLoad;
  if (truncated) reasons.push('PR list truncated at 300; count unreliable');
  if (loadBusy) reasons.push(`load ${load1} ≥ ${maxLoad}`);
  if (openPrs >= maxOpenPrs) reasons.push(`open PRs ${openPrs} ≥ ${maxOpenPrs}`);
  if (maxPrGrowth !== undefined && previous && openPrs - previous.openPrs > maxPrGrowth) reasons.push(`PR queue grew ${previous.openPrs} → ${openPrs}`);
  const quiet = reasons.length === 0;
  if (maxPrGrowth !== undefined && !previous) reasons.push('no previous PR snapshot; growth unknown');
  return { quiet, reasons, loadBusy, truncated, load1, openPrs, maxOpenPrs, previousOpenPrs: previous?.openPrs ?? null };
}

export function planFiling(items, { defaults = { kind: 'story', size: 3 } } = {}) {
  return items.filter(item => !item.done).map(item => {
    const meta = item.meta ?? {};
    const raw = item.text.replace(/^\d+\.\s+/, '')
      .replace(/^[ \t]*<!-- held-card:.*?-->[ \t]*(?:\n|$)/gm, '')
      .replace(/^[ \t]*\(held .*? ET\)[ \t]*(?:\n|$)/gm, '').trim();
    const digest = prefixOwnPathMentions(raw, findUnmarkedLocusRefs(raw));
    const kind = meta.kind ?? (/^Epic\b|^Umbrella \(epic\)|\(epic\)/i.test(item.title) ? 'epic'
      : /^(RATIFIED|Decision)\b/i.test(item.title) ? 'decision' : defaults.kind);
    return { num: item.num, title: item.title, kind,
      // A task/feature is never sized and `file-item` refuses one that is (#x0h3pe4): file it with no size.
      size: UNSIZED_KINDS.has(kind) ? null : (meta.size ?? defaults.size), digest: `${digest} (Held-card #${item.num} from the operator handoff list.)`,
      scope: meta.scope ?? [], parent: meta.parent ?? null };
  });
}

export function markFiled(md, filings, { dateEt, pr }) {
  const lines = md.split('\n');
  const ids = new Map(filings.map(({ num, id }) => [num, id]));
  for (const item of parseHeldCards(md).items) {
    if (ids.has(item.num) && completionMarker(item.text) !== 'FILED') {
      const cr = lines[item.startLine].endsWith('\r') ? '\r' : '';
      lines[item.startLine] = lines[item.startLine].replace(/\r$/, '') +
        ` — **FILED ${dateEt} as ${ids.get(item.num)}, PR #${pr}**${cr}`;
    }
  }
  return lines.join('\n');
}
