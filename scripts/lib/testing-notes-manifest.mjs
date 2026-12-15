import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const repoRoot = resolve(dirname(self), '../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const integer = n => Number.isSafeInteger(n) && n >= 0;
const digest = s => typeof s === 'string' && /^[a-f0-9]{64}(?![\s\S])/.test(s);
function refuse(code, detail) { throw Object.assign(new Error(`${code}: ${detail}`), { code }); }
function bound(n) {
  if (!integer(n) || n < 1) refuse('bound', 'maxLines must be a positive safe integer; supply --max-lines=<n>');
}
function lineCount(bytes) {
  let n = bytes.length && bytes[bytes.length - 1] !== 10 ? 1 : 0;
  for (const byte of bytes) if (byte === 10) n++;
  return n;
}

/** Greedily group ordered fragments, counting moved lines only. */
export function planBatches(fragments, maxLines = 140) {
  bound(maxLines);
  const batches = [];
  let batch = [], lines = 0;
  for (const f of fragments) {
    if (!integer(f.lines) || f.lines > maxLines) refuse('bound', 'regenerate fragments with a matching maxLines');
    if (batch.length && lines + f.lines > maxLines) { batches.push(batch); batch = []; lines = 0; }
    batch.push(f.name); lines += f.lines;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/** Spec TESTING-NOTES-FENCE-STATE
 * Heading boundaries after offset 0 occur only outside fences. Markers use at
 * least three backticks or tildes with at most three spaces of indentation.
 * Closers match the opening character and minimum length, with no info string.
 * Scan bytes only; ignore a first-line BOM and one trailing CR for recognition.
 */
function scanFence(bytes, start, end, fence) {
  if (bytes[end - 1] === 10) end--;
  if (bytes[end - 1] === 13) end--;
  if (start === 0 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start += 3;
  let pos = start;
  while (pos < end && bytes[pos] === 32) pos++;
  if (pos - start > 3) return fence;
  const char = bytes[pos], markerStart = pos;
  if (char !== 96 && char !== 126) return fence;
  while (pos < end && bytes[pos] === char) pos++;
  const length = pos - markerStart;
  if (length < 3) return fence;
  if (fence) {
    if (char !== fence.char || length < fence.length) return fence;
    for (; pos < end; pos++) if (bytes[pos] !== 32 && bytes[pos] !== 9) return fence;
    return null;
  }
  if (char === 96) {
    for (; pos < end; pos++) if (bytes[pos] === 96) return null;
  }
  return { char, length };
}

/** Only heading labels are decoded; source content always remains bytes. */
export function planSplit(bytes, { maxLines = 140 } = {}) {
  bound(maxLines);
  if (!Buffer.isBuffer(bytes)) refuse('manifest', 'source must be a Buffer');
  const sections = [{ start: 0, slug: 'preamble' }], fragments = [];
  let fence = null;
  for (let start = 0; start < bytes.length;) {
    const lf = bytes.indexOf(10, start), end = lf < 0 ? bytes.length : lf + 1;
    fence = scanFence(bytes, start, end, fence);
    if (start > 0 && !fence && bytes[start] === 35 && bytes[start + 1] === 35 && bytes[start + 2] === 32) {
      const slug = (bytes.subarray(start + 3, end).toString('latin1').toLowerCase().match(/[a-z0-9]+/g) || []).join('-').slice(0, 48).replace(/-$/, '') || 'section';
      sections.push({ start, slug });
    }
    start = end;
  }
  for (let i = 0; i < sections.length; i++) {
    const sectionEnd = sections[i + 1]?.start ?? bytes.length;
    let start = sections[i].start, part = 1;
    do {
      let end = start, lines = 0;
      while (end < sectionEnd && lines < maxLines) {
        const lf = bytes.indexOf(10, end);
        end = lf < 0 || lf >= sectionEnd ? sectionEnd : lf + 1; lines++;
      }
      if (fragments.length > 9999) refuse('bound', 'too many fragments; regenerate with a larger maxLines');
      const name = `${String(fragments.length).padStart(4, '0')}-${sections[i].slug}${part > 1 ? `-part${part}` : ''}.md`;
      fragments.push({ name, start, end, lines, sha256: sha(bytes.subarray(start, end)) });
      start = end; part++;
    } while (start < sectionEnd);
  }
  return { v: 1, source: { bytes: bytes.length, sha256: sha(bytes) }, maxLines, fragments, batches: planBatches(fragments, maxLines) };
}

function validate(m) {
  if (!m || m.v !== 1 || !m.source || !integer(m.source.bytes) || !digest(m.source.sha256) ||
      !integer(m.maxLines) || m.maxLines < 1 || !Array.isArray(m.fragments) || !m.fragments.length || !Array.isArray(m.batches)) refuse('manifest', 'incomplete v1 manifest');
  const seen = new Set();
  let end = 0;
  for (const f of m.fragments) {
    if (!f || typeof f.name !== 'string' || !/^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md(?![\s\S])/.test(f.name) ||
        !integer(f.start) || !integer(f.end) || !integer(f.lines) || f.lines > m.maxLines || !digest(f.sha256)) refuse('manifest', 'invalid fragment');
    if (seen.has(f.name)) refuse('duplicate', f.name);
    seen.add(f.name);
    if (f.start !== end || f.end < f.start || f.end > m.source.bytes) refuse('gap', f.name);
    end = f.end;
  }
  if (end !== m.source.bytes) refuse('gap', 'source coverage');
  if (JSON.stringify(m.batches) !== JSON.stringify(planBatches(m.fragments, m.maxLines))) refuse('manifest', 'invalid batches');
}
function reconstruct(m, read) {
  const buffers = m.fragments.map(f => {
    const b = read(f);
    if (b.length !== f.end - f.start || sha(b) !== f.sha256 || lineCount(b) !== f.lines) refuse('modified', f.name);
    return b;
  });
  const bytes = Buffer.concat(buffers);
  if (sha(bytes) !== m.source.sha256) refuse('source-sha', 'source digest differs');
  return bytes;
}

/** A refusal never returns partial content or writes any output. */
export function rejoin(dir) {
  let m;
  try { m = JSON.parse(readFileSync(join(dir, 'manifest.json'))); }
  catch { refuse('manifest', 'unreadable manifest.json'); }
  validate(m);
  const names = new Set(m.fragments.map(f => f.name));
  let entries;
  try { entries = readdirSync(dir); } catch { refuse('manifest', 'unreadable fragment directory'); }
  for (const name of entries) if (name !== 'manifest.json' && !names.has(name)) refuse('unexpected', name);
  return reconstruct(m, f => {
    if (!entries.includes(f.name)) refuse('missing', f.name);
    try {
      if (!lstatSync(join(dir, f.name)).isFile()) refuse('modified', f.name);
      return readFileSync(join(dir, f.name));
    } catch { refuse('modified', f.name); }
  });
}

/** Write outside this repository; repositoryRoot is injectable for hermetic fixtures. */
export function materialize(bytes, manifest, dir, { repositoryRoot = repoRoot } = {}) {
  validate(manifest);
  if (!Buffer.isBuffer(bytes) || bytes.length !== manifest.source.bytes) refuse('manifest', 'source byte length differs');
  reconstruct(manifest, f => bytes.subarray(f.start, f.end));
  const target = join(realpathSync(dirname(resolve(dir))), resolve(dir).split(sep).at(-1));
  if (existsSync(target)) refuse('exists', 'output directory already exists');
  const repo = realpathSync(repositoryRoot);
  if (target === repo || target.startsWith(repo + sep)) refuse('destination', 'choose a new temporary directory outside the repository');
  mkdirSync(target);
  for (const f of manifest.fragments) writeFileSync(join(target, f.name), bytes.subarray(f.start, f.end));
  writeFileSync(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  try {
    const args = process.argv.slice(2), flags = args.filter(a => a.startsWith('--'));
    const [command, input, output, ...extra] = args.filter(a => !a.startsWith('--'));
    if (flags.length > 1 || flags.some(a => !/^--max-lines=\d+(?![\s\S])/.test(a)) || extra.length ||
        !input || !['plan', 'materialize', 'check'].includes(command) || (command === 'materialize' ? !output : output) ||
        (command === 'check' && flags.length)) refuse('usage', 'plan <source> | materialize <source> <new-dir> [--max-lines=<n>] | check <dir>');
    if (command === 'check') rejoin(input);
    else {
      const bytes = readFileSync(input), manifest = planSplit(bytes, { maxLines: flags.length ? Number(flags[0].split('=')[1]) : 140 });
      if (command === 'plan') process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
      else materialize(bytes, manifest, output);
    }
  } catch (error) {
    process.stderr.write(String(error.message).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ') + '\n');
    process.exitCode = error.code === 'exists' || error.code === 'usage' ? 2 : 1;
  }
}
