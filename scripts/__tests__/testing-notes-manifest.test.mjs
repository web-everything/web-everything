import { afterEach, beforeEach, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

let api, root, dir;
const cli = resolve(dirname(fileURLToPath(import.meta.url)), '../lib/testing-notes-manifest.mjs');
const sha = b => createHash('sha256').update(b).digest('hex');
const sample = () => Buffer.from('# Guide\npreamble\n## One\na\n## Two\nb\n## Three\nc\n\n\n');
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'testing-manifest-'));
  dir = join(root, 'fragments');
  api = await import(/* @vite-ignore */ cli);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function fixture(b = sample(), options) {
  const manifest = api.planSplit(b, options);
  api.materialize(b, manifest, dir);
  return manifest;
}
function snapshot() {
  return readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name)).toString('hex')]);
}
function refuses(code) {
  const before = snapshot();
  expect(() => api.rejoin(dir)).toThrow(expect.objectContaining({ code }));
  expect(snapshot()).toEqual(before);
}
function changeManifest(change) {
  const path = join(dir, 'manifest.json');
  const m = JSON.parse(readFileSync(path));
  change(m);
  writeFileSync(path, JSON.stringify(m));
}
function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root, env: { PATH: process.env.PATH, TMPDIR: root }, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
  });
}

it('split and rejoin preserve every source byte including trailing blank lines', () => {
  const b = sample(), m = fixture(b);
  expect(api.rejoin(dir).equals(b)).toBe(true);
  expect(m.source).toEqual({ bytes: b.length, sha256: sha(b) });
  for (const f of m.fragments) expect(f.sha256).toBe(sha(b.subarray(f.start, f.end)));
});
it('preamble and no-final-newline roundtrip', () => {
  const b = Buffer.from('intro\n## Last\nno final newline');
  expect(fixture(b).fragments[0].name).toBe('0000-preamble.md');
  expect(api.rejoin(dir).equals(b)).toBe(true);
});
it('CRLF, BOM and invalid UTF-8 survive', () => {
  const b = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# Guide\r\n## Bytes\r\n'), Buffer.from([0xff, 13, 10])]);
  const m = fixture(b);
  expect(readFileSync(join(dir, m.fragments[0].name)).subarray(0, 3)).toEqual(b.subarray(0, 3));
  expect(api.rejoin(dir).equals(b)).toBe(true);
});
it('duplicate headings preserve order', () => {
  const m = fixture(Buffer.from('intro\n## Notes\nfirst\n## Notes\nsecond\n'));
  expect(m.fragments.map(f => f.name)).toEqual(['0000-preamble.md', '0001-notes.md', '0002-notes.md']);
  expect(readFileSync(join(dir, m.fragments[1].name), 'utf8')).toBe('## Notes\nfirst\n');
});
it('fenced heading is not a boundary', () => {
  const b = Buffer.from('intro\n## Real\n```md\n## Fenced\n```\n## Next\n```\n## Unclosed\n');
  expect(fixture(b).fragments.map(f => f.name)).toEqual(['0000-preamble.md', '0001-real.md', '0002-next.md']);
  expect(api.rejoin(dir).equals(b)).toBe(true);
});
it('oversized section splits at a line boundary', () => {
  const b = Buffer.from('## Large\n' + 'uneven length line\n'.repeat(299));
  const m = fixture(b, { maxLines: 140 });
  const parts = m.fragments.filter(f => f.lines);
  expect(parts.map(f => f.lines)).toEqual([140, 140, 20]);
  expect(parts.map(f => f.name)).toEqual(['0000-preamble.md', '0001-preamble-part2.md', '0002-preamble-part3.md']);
  for (const f of parts) expect(b[f.end - 1]).toBe(10);
  expect(api.rejoin(dir).equals(b)).toBe(true);
});
it('batches stay within the bound', () => {
  const m = api.planSplit(Buffer.from('p\n## A\na\n## B\nb\n## C\nc\n'), { maxLines: 3 });
  const batches = api.planBatches(m.fragments, 3);
  expect(batches.flat()).toEqual(m.fragments.map(f => f.name));
  expect(batches).toEqual(m.batches);
  for (const batch of batches) expect(batch.reduce((n, name) => n + m.fragments.find(f => f.name === name).lines, 0)).toBeLessThanOrEqual(3);
  expect(() => api.planBatches([{ name: 'large.md', lines: 4 }], 3)).toThrow(expect.objectContaining({ code: 'bound' }));
});
it('modified fragment refuses reconstruction', () => {
  const m = fixture(), path = join(dir, m.fragments[1].name), b = readFileSync(path);
  b[0] ^= 1; writeFileSync(path, b); refuses('modified');
});
it('missing fragment refuses', () => {
  const m = fixture(); unlinkSync(join(dir, m.fragments[1].name)); refuses('missing');
});
it('duplicate manifest entry refuses', () => {
  fixture(); changeManifest(m => m.fragments.push(m.fragments[0])); refuses('duplicate');
});
it('unexpected fragment refuses', () => {
  fixture(); writeFileSync(join(dir, ['frag', 'x.md'].join('@')), 'extra'); refuses('unexpected');
});
it.each([1, -1])('gap or overlap refuses (%s)', offset => {
  fixture(); changeManifest(m => { m.fragments[1].start += offset; }); refuses('gap');
});
it('changed source SHA refuses', () => {
  fixture(); changeManifest(m => { m.source.sha256 = '0'.repeat(64); }); refuses('source-sha');
});
it('CLI check is read-only and materialize refuses an existing directory', () => {
  const b = sample(), input = join(root, 'source.md');
  writeFileSync(input, b);
  expect(run('plan', input, '--max-lines=3').status).toBe(0);
  expect(readdirSync(root)).toEqual(['source.md']);
  expect(run('materialize', input, dir, '--max-lines=3').status).toBe(0);
  let before = snapshot();
  expect(run('check', dir).status).toBe(0);
  expect(snapshot()).toEqual(before);
  expect(run('materialize', input, dir).status).toBe(2);
  expect(snapshot()).toEqual(before);
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'))), name = m.fragments[1].name;
  const path = join(dir, name), bytes = readFileSync(path); bytes[0] ^= 1; writeFileSync(path, bytes);
  before = snapshot();
  const result = run('check', dir);
  expect(result.status).toBe(1); expect(result.stderr).toContain('modified'); expect(result.stderr).toContain(name);
  expect(result.stdout).toBe(''); expect(snapshot()).toEqual(before);
});
it.each([
  ['version', m => { m.v = 2; }],
  ['unsafe name', m => { m.fragments[0].name = '../outside.md'; }],
  ['missing source', m => { delete m.source; }],
  ['invalid batch', m => { m.batches = []; }],
  ['invalid line count', m => { m.fragments[0].lines = -1; }],
])('incomplete manifest refuses: %s', (_name, change) => {
  fixture(); changeManifest(change); refuses('manifest');
});
it('materialize refuses an in-repository destination without creating output', () => {
  const repositoryRoot = join(root, 'repository');
  mkdirSync(repositoryRoot);
  const destination = join(repositoryRoot, 'fragments'), bytes = sample();
  expect(() => api.materialize(bytes, api.planSplit(bytes), destination, { repositoryRoot }))
    .toThrow(expect.objectContaining({ code: 'destination' }));
  expect(existsSync(destination)).toBe(false);
  expect(readdirSync(repositoryRoot)).toEqual([]);
});
it('invalid maxLines refuses with a bound error', () => {
  for (const maxLines of [0, -1, 1.5, NaN]) expect(() => api.planSplit(sample(), { maxLines })).toThrow(expect.objectContaining({ code: 'bound' }));
});
it('length mismatch and invalid JSON refuse without writes', () => {
  const m = fixture(); writeFileSync(join(dir, m.fragments[0].name), 'short'); refuses('modified');
  writeFileSync(join(dir, 'manifest.json'), '{'); refuses('manifest');
});

const B3 = '\x60'.repeat(3), B4 = '\x60'.repeat(4), B5 = '\x60'.repeat(5), T3 = '~'.repeat(3);
const fenceCases = [
  ['F1 shorter backtick run inside a longer fence does not end the fence', ['## One', B4 + 'md', B3, '## Inner A', B3, '## Inner B', B4, '## Two', 'x']],
  ['F2 marker with an info string does not close a fence', ['## One', B3 + 'js', 'const a = 1;', B3 + 'md', '## Inner', B3, '## Two']],
  ['F3 inline code span at line start is not a fence', ['## One', B3 + 'x' + B3 + ' is inline', 'text', B3, '## Inner', B3, '## Two']],
  ['F4 tilde fences are tracked and the other character never closes them: tilde', ['## One', T3, '## Inner', T3, '## Two']],
  ['F4 tilde fences are tracked and the other character never closes them: other character', ['## One', T3, B3, '## Inner A', T3, '## Two']],
  ['F5a marker indent is at most three spaces: three', ['## One', '   ' + B3, '## Inner', '   ' + B3, '## Two']],
  ['F5b marker indent is at most three spaces: four cannot open', ['## One', '    ' + B3, '## Two']],
  ['F5c marker indent is at most three spaces: four cannot close', ['## One', B3, '    ' + B3, '## Inner', B3, '## Two']],
  ['F6 valid closers still close: whitespace', ['## One', B3, '## Inner', B3 + '  \t', '## Two']],
  ['F6 valid closers still close: longer', ['## One', B3, '## Inner', B5, '## Two']],
  ['F6 valid closers still close: CRLF', ['## One', B3, '## Inner', B3 + '  \t', '## Two'], { eol: '\r\n' }],
  ['F7 fence on line 1 after a BOM is tracked', [B3, '## Inner', B3, '## Two'], { bom: true, names: ['0000-preamble.md', '0001-two.md'] }],
  ['F8 tilde info string may contain a backtick', ['## One', T3 + ' a' + '\x60' + 'b', '## Inner', T3, '## Two']],
  ['F9 unclosed fence runs to the end', ['## One', B3, '## Inner', '## Two'], { names: ['0000-preamble.md', '0001-one.md'] }],
];
function fenceBytes(lines, { eol = '\n', bom = false } = {}) {
  const body = Buffer.from((bom ? lines : ['# Guide', ...lines]).join(eol));
  return bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]) : body;
}
it.each(fenceCases)('%s', (_name, lines, options = {}) => {
  const bytes = fenceBytes(lines, options);
  expect(api.planSplit(bytes).fragments.map(f => f.name))
    .toEqual(options.names ?? ['0000-preamble.md', '0001-one.md', '0002-two.md']);
});
it('F9 every fence fixture round-trips without mutating the source', () => {
  const repositoryRoot = join(root, 'repository');
  mkdirSync(repositoryRoot);
  for (const [index, [, lines, options]] of fenceCases.entries()) {
    const bytes = fenceBytes(lines, options), before = Buffer.from(bytes);
    const destination = join(root, 'fence-' + index);
    api.materialize(bytes, api.planSplit(bytes), destination, { repositoryRoot });
    expect(api.rejoin(destination).equals(before)).toBe(true);
    expect(bytes.equals(before)).toBe(true);
  }
});
