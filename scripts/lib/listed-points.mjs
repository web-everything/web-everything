/**
 * THE LISTED PART of a send-back comment: the points that are not part of the repair. This module holds its form,
 * for the renderer that writes it and for the readers that take it out again (the repairer's context pack, the round
 * history, the repeat check). PURE.
 *
 * A listed point is one bullet (place, title, impact tag), then at most a line for an owed prevention guard and a
 * line for what can happen.
 */
export const LISTED_POINTS_START = '<!-- listed-points -->';
export const LISTED_POINTS_END = '<!-- /listed-points -->';
export const LISTED_POINTS_SENTENCE = 'These points are not part of this repair: don\'t repair these, and don\'t make them worse. They are on the repair list.';

/** The same text with both marker lines made plain text. The renderer puts everything it writes outside the listed
 *  part through this, so a comment holds the markers only where the renderer set them. */
export const withoutListedMarkers = (text) => [LISTED_POINTS_START, LISTED_POINTS_END]
  .reduce((out, marker) => out.replaceAll(marker, marker.replaceAll('<', '&lt;')), String(text));

const LISTED_TITLE_MAX = 160;
const LISTED_CONSEQUENCE_MAX = 300;
const OWED_PREFIX = '  - _Prevention (OWED — file it):_ ';
const CONSEQUENCE_PREFIX = '  - _What can happen:_ ';

const oneLine = (value) => String(value).replace(/\s+/g, ' ').trim();

/** The line over one group of findings, in the listed part and in the part above it. One line with a name in
 *  it, whatever the category holds: the readers below know a group by it, and count the findings by these lines. */
export const groupHeading = (category, count) => `**${oneLine(category ?? '') || 'general'}** (${count})`;
const GROUP_HEADING = /^\*\*.+\*\* \((\d+)\)$/;
const listedHeading = (count) => `#### Listed points (${count})`;

const clip = (value, max) => { const s = oneLine(value); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

function listedLines(f) {
  const place = f.file ? `\`${f.file}${f.line != null ? `:${f.line}` : ''}\` — ` : '';
  const impact = f.impactIfUnfixed ? ` _[impact if unfixed: ${f.impactIfUnfixed}]_` : '';
  const lines = [`- ${place}${clip(f.summary, LISTED_TITLE_MAX)}${impact}`];
  // The owed guard is whole: the filing step reads it from here.
  if (f.prevention && f.preventionCaptured !== true) lines.push(`${OWED_PREFIX}${oneLine(f.prevention)}`);
  if (f.failure_scenario) lines.push(`${CONSEQUENCE_PREFIX}${clip(f.failure_scenario, LISTED_CONSEQUENCE_MAX)}`);
  return lines;
}

/** The listed part for these normalized findings, grouped under their `category` in first-seen order. */
export function renderListedBlock(points) {
  const groups = new Map();
  for (const f of points) {
    const key = oneLine(f.category ?? '') || 'general';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const body = [...groups].map(([category, group]) => [groupHeading(category, group.length), ...group.flatMap(listedLines)].join('\n'));
  return [LISTED_POINTS_START, listedHeading(points.length), LISTED_POINTS_SENTENCE, '', body.join('\n\n'), LISTED_POINTS_END].join('\n');
}

const groupTotal = (lines) => lines.reduce((sum, l) => sum + Number(GROUP_HEADING.exec(l)?.[1] ?? 0), 0);

/** Are these the lines between the sentence and the end marker, holding `count` points? */
function holdsPoints(lines, count) {
  let points = 0, owedInGroup = 0, previous = '';
  for (const line of lines) {
    const heading = GROUP_HEADING.exec(line);
    if (heading) {
      if (owedInGroup || (previous !== '' && previous !== 'blank')) return false;
      owedInGroup = Number(heading[1]); previous = 'heading';
    } else if (line.startsWith('- ')) {
      if (!owedInGroup) return false;
      owedInGroup -= 1; points += 1; previous = 'point';
    } else if (line.startsWith(OWED_PREFIX)) {
      if (previous !== 'point') return false;
      previous = 'owed';
    } else if (line.startsWith(CONSEQUENCE_PREFIX)) {
      if (previous !== 'point' && previous !== 'owed') return false;
      previous = 'consequence';
    } else if (line === '' && !owedInGroup) {
      previous = 'blank';
    } else return false;
  }
  return !owedInGroup && points === count;
}

/**
 * Where the listed part stands, as line indexes `{from, to, count}` (marker lines included), or `null`. It is found
 * only in the renderer's place and form: one start line and one end line in the whole comment; the points it
 * declares; the groups above it adding up, with it, to the `### Findings (n)` count; no group after it. Marker-shaped
 * text inside a finding meets none of that, so it stays.
 */
export function findListedBlock(allLines) {
  const lines = allLines.map((l) => l.replace(/\r$/, ''));
  const only = (marker) => {
    const at = lines.flatMap((l, i) => (l.trim() === marker ? [i] : []));
    return at.length === 1 && lines[at[0]] === marker ? at[0] : -1;
  };
  const from = only(LISTED_POINTS_START), to = only(LISTED_POINTS_END);
  const heading = lines.findIndex((l) => l.startsWith('### Findings'));
  const total = /^### Findings \((\d+)\)$/.exec(lines[heading] ?? '')?.[1];
  if (total === undefined || from <= heading || to <= from) return null;
  const count = Number(/^#### Listed points \(([1-9]\d*)\)$/.exec(lines[from + 1] ?? '')?.[1] ?? 0);
  if (!count || lines[from + 2] !== LISTED_POINTS_SENTENCE || lines[from + 3] !== '') return null;
  if (!holdsPoints(lines.slice(from + 4, to), count)) return null;
  if (groupTotal(lines.slice(heading + 1, from)) !== Number(total) - count) return null;
  if ((lines[to + 1] ?? '') !== '' || lines.slice(to + 1).some((l) => GROUP_HEADING.test(l))) return null;
  return { from, to, count };
}

/**
 * Take the listed part out of a comment. A comment without one comes back whole, with `listed: ''`.
 * @returns {{body: string, listed: string, count: number}}
 */
export function splitListedPoints(comment) {
  const text = String(comment ?? '');
  const lines = text.split('\n');
  const block = findListedBlock(lines);
  if (!block) return { body: text, listed: '', count: 0 };
  const listed = lines.slice(block.from, block.to + 1).join('\n');
  const rest = [...lines.slice(0, block.from), ...lines.slice(block.to + 1)];
  return { body: rest.join('\n'), listed, count: block.count };
}
