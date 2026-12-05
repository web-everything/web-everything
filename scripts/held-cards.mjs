/**
 * Pure held-card parsing and filing plans. Operator rule 21 defers backlog filing
 * while the host or PR queue is busy, then batches the held list into one lane/PR.
 * Line offsets are zero-based and endLine is exclusive.
 */
import { findUnmarkedLocusRefs } from './check-standards-rules.mjs';
import { prefixOwnPathMentions } from './operations/deliver-item-wrapper.mjs';
import { UNSIZED_KINDS } from './backlog/scaffold.mjs';
import { idFromName } from './backlog/id.mjs';

export const DEFAULT_MAX_LOAD = 15;
export const DEFAULT_MAX_OPEN_PRS = 20;
export const QUEUE_REQUEST_LINE = 'Held-cards queue request: [not queued] = --queue=false; no flag = file-item default.';

/** Only an absent field or literal booleans have a known queue request. */
export function heldQueue(meta) {
  if (meta == null || !Object.hasOwn(meta, 'queue')) return true;
  return typeof meta.queue === 'boolean' ? meta.queue : null;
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
  return { quiet, reasons, load1, openPrs, maxOpenPrs, previousOpenPrs: previous?.openPrs ?? null };
}

/** The card body shared by filing and recovery; omit only held-list metadata and qualify own paths. */
export function heldDigest(item) {
  const raw = item.text.replace(/^\d+\.\s+/, '')
    .replace(/^[ \t]*<!-- held-card:.*?-->[ \t]*(?:\n|$)/gm, '')
    .replace(/^[ \t]*\(held .*? ET\)[ \t]*(?:\n|$)/gm, '').trim();
  return prefixOwnPathMentions(raw, findUnmarkedLocusRefs(raw));
}

export function planFiling(items, { defaults = { kind: 'story', size: 3 } } = {}) {
  return items.filter(item => !item.done).map(item => {
    const meta = item.meta ?? {};
    const digest = heldDigest(item);
    const kind = meta.kind ?? (/^Epic\b|^Umbrella \(epic\)|\(epic\)/i.test(item.title) ? 'epic'
      : /^(RATIFIED|Decision)\b/i.test(item.title) ? 'decision' : defaults.kind);
    return { num: item.num, title: item.title, kind,
      // A task/feature is never sized and `file-item` refuses one that is (#x0h3pe4): file it with no size.
      size: UNSIZED_KINDS.has(kind) ? null : (meta.size ?? defaults.size), digest: `${digest} (Held-card #${item.num} from the operator handoff list.)`,
      scope: meta.scope ?? [], parent: meta.parent ?? null, ...(heldQueue(meta) === false ? { queue: false } : {}) };
  });
}

export function markFiled(md, filings, { dateEt, pr, strict = false }) {
  const lines = md.split('\n');
  const items = parseHeldCards(md).items;
  if (strict) {
    for (const filing of filings) {
      const matches = items.filter(item => item.num === filing.num);
      if (!matches.length) throw new Error(`item-unknown: ${filing.num}`);
      if (matches.length !== 1) throw new Error(`item-ambiguous: ${filing.num}`);
      if (matches[0].done) throw new Error(`item-not-pending: ${filing.num} (${matches[0].doneReason})`);
    }
  }
  const ids = new Map(filings.map(filing => [filing.num, filing]));
  for (const item of items) {
    if (ids.has(item.num) && completionMarker(item.text) !== 'FILED') {
      const filing = ids.get(item.num);
      const cr = lines[item.startLine].endsWith('\r') ? '\r' : '';
      lines[item.startLine] = lines[item.startLine].replace(/\r$/, '') +
        ` — **FILED ${dateEt} as ${filing.id}, PR #${pr}${filing.queue === false ? ', not queued' : ''}**${cr}`;
    }
  }
  return lines.join('\n');
}

/** The flag position precedes the title; title prose can never supply queue evidence. */
export function parsePrBodyLines(body) {
  return body.split(/\r?\n/).flatMap(line => {
    const match = /^- Held item ([1-9][0-9]*) → (\d{1,5}|x[0-9a-z]{6})( \[not queued\])?: (.+)$/.exec(line);
    return match ? [{ num: Number(match[1]), id: match[2], queue: !match[3] }] : [];
  });
}

/** Classify every diff section before binding anything. Only complete, newly added card text is evidence. */
export function parseCardDiff(diff) {
  const sections = [];
  const lines = diff.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  for (const line of lines) {
    if (line.startsWith('diff --git')) sections.push([]);
    if (!sections.length) return [{ kind: 'unreadable', index: 0 }];
    sections.at(-1).push(line);
  }
  return sections.map((section, index) => {
    const unreadable = { kind: 'unreadable', index }, ignored = { kind: 'ignored', index };
    const header = /^diff --git a\/(\S+) b\/(\S+)$/.exec(section[0]);
    if (!header) return unreadable;
    const [, from, rel] = header;
    if (from !== rel || !/^backlog\/[^/]+\.md$/.test(rel)) return ignored;
    const mode = section.find(line => line.startsWith('new file mode '));
    if (!mode) return ignored;
    const hunks = section.flatMap((line, n) => line.startsWith('@@') ? [n] : []);
    if (!section.includes('--- /dev/null') || hunks.length !== 1) return unreadable;
    const hunk = /^@@ -0,0 \+1(?:,([0-9]+))? @@(?: .*)?$/.exec(section[hunks[0]]);
    const added = section.slice(hunks[0] + 1);
    if (!hunk || added.length !== Number(hunk[1] ?? 1) || added.some(line => !line.startsWith('+'))) return unreadable;
    const id = idFromName(rel.slice('backlog/'.length, -'.md'.length));
    if (mode !== 'new file mode 100644' || !id) return ignored;
    const content = added.map(line => line.slice(1));
    const heading = content.findIndex(line => line.startsWith('# '));
    const leadEnd = content.findIndex((line, n) => n > heading && line.startsWith('## '));
    const lead = heading < 0 ? '' : content.slice(heading + 1, leadEnd < 0 ? undefined : leadEnd).join('\n').trim();
    const suffix = /\(Held-card #([1-9][0-9]*) from the operator handoff list\.\)$/.exec(lead);
    return { kind: 'card', index, id, rel, title: heading < 0 ? null : content[heading].slice(2),
      body: suffix ? lead.slice(0, suffix.index).trim() : lead,
      heldNum: suffix === null ? null : Number(suffix[1]) };
  });
}

/** Refuse the first failing evidence stage, collecting that stage's reasons in selection order. */
export function bindMarkItems({ pr, items, selected, bodyLines, cards }) {
  const refusals = cards.filter(card => card.kind === 'unreadable').map(card => `pr-diff-unreadable: ${card.index}`);
  if (refusals.length) return { refusals };
  if (cards.some(card => card.kind !== 'card' || card.heldNum === null)) return { refusals: [`pr-not-cards-only: ${pr}`] };
  const counts = new Map();
  for (const { id } of cards) counts.set(id, (counts.get(id) ?? 0) + 1);
  const duplicates = [...counts].filter(([, count]) => count > 1).map(([id]) => `card-id-twice: ${id}`);
  if (duplicates.length) return { refusals: duplicates };
  const normalize = text => text.replace(/\s+/g, ' ').trim();
  const filings = [];
  for (const { num } of selected) {
    const body = bodyLines.filter(line => line.num === num);
    if (body.length !== 1) { refusals.push(`${body.length ? 'item-in-pr-body-twice' : 'item-not-in-pr-body'}: ${num}`); continue; }
    const files = cards.filter(card => card.kind === 'card' && card.heldNum === num);
    if (files.length !== 1) { refusals.push(`${files.length ? 'item-in-pr-twice' : 'item-not-in-pr'}: ${num}`); continue; }
    const item = items.find(item => item.num === num);
    if (files[0].title !== item?.title) { refusals.push(`item-title-mismatch: ${num}`); continue; }
    if (normalize(files[0].body) !== normalize(heldDigest(item))) { refusals.push(`item-body-mismatch: ${num}`); continue; }
    if (files[0].id !== body[0].id) { refusals.push(`item-id-mismatch: ${num}`); continue; }
    filings.push({ num, id: files[0].id, rel: files[0].rel, queue: body[0].queue });
  }
  if (refusals.length) return { refusals };
  const markers = items.flatMap(item => {
    const afterTitle = item.text.split('\n', 1)[0].replace(/^\d+\.\s+/, '').replace(/^\*\*[^*]+\*\*/, '');
    const marker = /\*\*FILED\b[^*]*\*\*\s*$/.exec(afterTitle);
    return marker ? [marker[0]] : [];
  });
  for (const { id } of filings) {
    if (markers.some(marker => marker.includes(` as ${id}, PR #`))) refusals.push(`card-id-already-marked: ${id}`);
  }
  if (refusals.length) return { refusals };
  return { filings };
}
