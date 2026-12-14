import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Byte offsets stay relative to the original Buffer, including a leading BOM. */
export function headings(buf) {
  if (!Buffer.isBuffer(buf)) throw new TypeError('headings requires a Buffer');
  const result = [];
  let start = 0, line = 1, fenced = false;
  while (start < buf.length) {
    const lf = buf.indexOf(0x0a, start);
    const end = lf < 0 ? buf.length : lf;
    const triple = buf[start] === 0x60 && buf[start + 1] === 0x60
      && buf[start + 2] === 0x60 && buf[start + 3] !== 0x60;
    if (triple) {
      fenced = !fenced;
    } else if (!fenced) {
      const offset = start === 0 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : start;
      if (buf[offset] === 0x23 && buf[offset + 1] === 0x23 && buf[offset + 2] === 0x20) {
        const textEnd = buf[end - 1] === 0x0d ? end - 1 : end;
        result.push({ text: buf.subarray(offset + 3, textEnd).toString('utf8'), offset, line });
      }
    }
    start = end + 1;
    line++;
  }
  return result;
}

export function topicPath(heading) {
  const slug = (heading.toLowerCase().match(/[a-z0-9]+/g) ?? []).join('-').slice(0, 48).replace(/-+$/, '') || 'section';
  return `docs/agent/testing/${slug}.md`;
}

function unmatched(items, against) {
  const counts = new Map();
  for (const { text } of against) counts.set(text, (counts.get(text) ?? 0) + 1);
  return items.filter(({ text }) => {
    const count = counts.get(text) ?? 0;
    if (!count) return true;
    counts.set(text, count - 1);
    return false;
  });
}

export function netNewSections(baseBuf, headBuf) {
  const base = headings(baseBuf);
  const head = headings(headBuf);
  const added = unmatched(head, base);
  const removed = unmatched(base, head);
  return added.slice(removed.length).map(({ text }) => ({ heading: text, path: topicPath(text) }));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    process.stderr.write('usage: node scripts/lib/testing-notes-new-section.mjs <base-file> <head-file>\n');
    process.exitCode = 2;
  } else {
    try {
      const sections = netNewSections(readFileSync(args[0]), readFileSync(args[1]));
      for (const { heading, path } of sections) process.stderr.write(`new section: ${heading} -> ${path}\n`);
      process.exitCode = sections.length ? 1 : 0;
    } catch (error) {
      process.stderr.write(`error: ${error.message.replace(/[\r\n]/g, ' ')}\n`);
      process.exitCode = 2;
    }
  }
}
