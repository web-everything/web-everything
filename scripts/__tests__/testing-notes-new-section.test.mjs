import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const modulePath = resolve(dirname(fileURLToPath(import.meta.url)), '../lib/testing-notes-new-section.mjs');
const baseText = '# Testing\n\n## One\nfirst\n## Two\nsecond\n';
const appendedText = `${baseText}\n## Flaky Vitest Pools\nbody\n`;
const editedText = `${baseText}${'more detail\n'.repeat(40)}`;
const destination = 'docs/agent/testing/';
const temporaryDirectories = [];
let headings, netNewSections, topicPath;

beforeEach(async () => {
  ({ headings, netNewSections, topicPath } = await import(modulePath));
});

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true });
});

function compare(base, head) {
  const baseBuf = Buffer.isBuffer(base) ? base : Buffer.from(base);
  const headBuf = Buffer.isBuffer(head) ? head : Buffer.from(head);
  const originalBase = Buffer.from(baseBuf);
  const originalHead = Buffer.from(headBuf);
  try {
    return netNewSections(baseBuf, headBuf);
  } finally {
    expect(Buffer.compare(baseBuf, originalBase)).toBe(0);
    expect(Buffer.compare(headBuf, originalHead)).toBe(0);
  }
}

function fixtures(base = baseText, head = appendedText) {
  const directory = mkdtempSync(join(tmpdir(), 'tns-'));
  temporaryDirectories.push(directory);
  writeFileSync(join(directory, 'base.md'), base);
  writeFileSync(join(directory, 'head.md'), head);
  return directory;
}

// Only inspect this test's private fixture directory, never repository documentation.
function snapshot(directory) {
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => [entry.name, entry.isSymbolicLink()
      ? readlinkSync(join(directory, entry.name)) : readFileSync(join(directory, entry.name))]);
}

function cli(directory, args = ['base.md', 'head.md'], commandPath = modulePath) {
  const before = snapshot(directory);
  const result = spawnSync(process.execPath, [commandPath, ...args], {
    cwd: directory,
    env: { HOME: directory, TMPDIR: directory, TMP: directory, TEMP: directory },
    encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
  });
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.stdout).toBe('');
  expect(snapshot(directory)).toEqual(before);
  return result;
}

describe('testing notes new sections', () => {
  it('a net-new ## section appended to testing.md fails the notes check and names a new topic file', () => {
    expect(compare(baseText, appendedText)).toEqual([
      { heading: 'Flaky Vitest Pools', path: `${destination}flaky-vitest-pools.md` },
    ]);
  });

  it('edits inside existing sections pass', () => {
    expect(compare(baseText, editedText)).toEqual([]);
  });

  it('a rename passes', () => {
    expect(compare('## Old Name\nbody\n', '## New Name\nbody\n')).toEqual([]);
  });

  it('rename plus one new section reports only the surplus', () => {
    expect(compare('## Old Name\n', '## New Name\n## Appended\n')).toEqual([
      { heading: 'Appended', path: `${destination}appended.md` },
    ]);
  });

  it('duplicates count by multiplicity', () => {
    expect(compare('## Notes\n', '## Notes\n## Notes\n')).toEqual([
      { heading: 'Notes', path: `${destination}notes.md` },
    ]);
    expect(compare('## Notes\n## Notes\n', '## Notes\n## Fresh\n')).toEqual([]);
  });

  it('slug rule', () => {
    const addressHeading = ['notes for ci', 'runner.example'].join('@');
    const samples = [
      ['CI: Heavy-Admission  & Pools!', 'ci-heavy-admission-pools'],
      ['x'.repeat(100), 'x'.repeat(48)],
      [`${'a'.repeat(47)} b`, 'a'.repeat(47)],
      ['!? 日本語', 'section'],
      [addressHeading, 'notes-for-ci-runner-example'],
    ];
    for (const [heading, slug] of samples) {
      const path = topicPath(heading);
      expect(path).toBe(`${destination}${slug}.md`);
      const actualSlug = path.slice(destination.length, -3);
      expect(actualSlug.length).toBeLessThanOrEqual(48);
      expect(actualSlug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(actualSlug).not.toContain('@');
    }
  });

  it('fenced heading is not a section', () => {
    expect(compare(baseText, `${baseText}\n\x60\x60\x60md\n## Example\n\x60\x60\x60\n`)).toEqual([]);
    expect(compare(baseText, `${baseText}\n\x60\x60\x60\n## Still fenced\n`)).toEqual([]);
    expect(compare('', '\x60\x60\x60\n## Hidden\n\x60\x60\x60\n## Visible\n')).toEqual([
      { heading: 'Visible', path: `${destination}visible.md` },
    ]);
  });

  it.each(['~~~', '  \x60\x60\x60', '\x60\x60\x60\x60'])('unsupported fence %s does not hide a heading', (fence) => {
    expect(compare('', `${fence}\n## Visible\n`)).toEqual([
      { heading: 'Visible', path: `${destination}visible.md` },
    ]);
  });

  it('CRLF, BOM and the headings shape', () => {
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const base = Buffer.concat([bom, Buffer.from('## A\r\nbody\r\n')]);
    const original = Buffer.from(base);
    expect(headings(base)).toEqual([{ text: 'A', offset: 3, line: 1 }]);
    expect(Buffer.compare(base, original)).toBe(0);
    expect(compare(base, Buffer.concat([base, Buffer.from('## B\r\nbody\r\n')]))).toEqual([
      { heading: 'B', path: `${destination}b.md` },
    ]);
    expect(headings(Buffer.from('## A\nx\n## B\n'))).toEqual([
      { text: 'A', offset: 0, line: 1 }, { text: 'B', offset: 7, line: 3 },
    ]);
    expect(headings(Buffer.concat([Buffer.from('preamble\n'), bom, Buffer.from('## X\n')]))).toEqual([]);
    expect(headings(Buffer.from('é\n##  Keep spaces \r\r\n## EOF'))).toEqual([
      { text: ' Keep spaces \r', offset: 3, line: 2 }, { text: 'EOF', offset: 22, line: 3 },
    ]);
  });

  it('### and # are not sections', () => {
    expect(compare(baseText, `${baseText}### Sub\n# Top\n##No space\n ## Indented\n`)).toEqual([]);
  });

  it('empty files pass and an EOF heading counts', () => {
    expect(compare('', '')).toEqual([]);
    expect(compare('', '## EOF')).toEqual([{ heading: 'EOF', path: `${destination}eof.md` }]);
  });

  it('deletion-only passes', () => {
    expect(compare(baseText, '# Testing\n\n## One\nfirst\n')).toEqual([]);
    const result = cli(fixtures(baseText, '# Testing\n\n## One\nfirst\n'));
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('reorder passes', () => {
    expect(compare(baseText, '# Testing\n\n## Two\nsecond\n## One\nfirst\n')).toEqual([]);
  });

  it('multiple surplus in head order', () => {
    const base = '## A\n## B\n';
    const head = '## A\n## Zeta Notes\n## B\n## Alpha Notes\n';
    expect(compare(base, head)).toEqual([
      { heading: 'Zeta Notes', path: `${destination}zeta-notes.md` },
      { heading: 'Alpha Notes', path: `${destination}alpha-notes.md` },
    ]);
    const result = cli(fixtures(base, head));
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`new section: Zeta Notes -> ${destination}zeta-notes.md\nnew section: Alpha Notes -> ${destination}alpha-notes.md\n`);
  });
});

describe('CLI', () => {
  it('checks sections when invoked through a symlink', () => {
    const directory = fixtures();
    const link = join(directory, 'checker.mjs');
    symlinkSync(modulePath, link);
    const result = cli(directory, ['base.md', 'head.md'], link);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`new section: Flaky Vitest Pools -> ${destination}flaky-vitest-pools.md\n`);
  });

  it('reports a net-new section', () => {
    const result = cli(fixtures());
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`new section: Flaky Vitest Pools -> ${destination}flaky-vitest-pools.md\n`);
  });

  it('accepts edits inside existing sections', () => {
    const result = cli(fixtures(baseText, editedText));
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it.each([
    ['missing head', ['base.md', 'missing-head.md']],
    ['missing base', ['missing-base.md', 'head.md']],
    ['directory base', ['.', 'head.md']],
    ['directory head', ['base.md', '.']],
  ])('refuses %s with one error line', (_, args) => {
    const result = cli(fixtures(), args);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/^error: [^\n]+\n$/);
  });

  it.each([
    ['zero', []],
    ['one', ['base.md']],
    ['three', ['base.md', 'head.md', 'extra.md']],
  ])('refuses %s arguments with usage', (_, args) => {
    const result = cli(fixtures(), args);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/^usage: [^\n]+\n$/);
  });
});
