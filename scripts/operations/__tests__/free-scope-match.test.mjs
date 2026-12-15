/** Hermetic DPOL-007 scope contracts over injected snapshots and a fixed clock. */
import { describe, it, expect } from 'vitest';
import { assessFreeScope, prHoldsFile, registerScope, heartbeatScope } from '../free-scope.mjs';
import { matchPath, intersects } from '../../lib/dpol-glob.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL as NodeURL } from 'node:url';
const startedAt = '2026-12-15T10:00:00.000Z', nowMs = Date.parse(startedAt);
const pr = (file, extra = {}) => ({ repo: 'web-everything/web-everything', number: 1, files: [file], ...extra });
const agent = (file, extra = {}) => ({ agent: 'old', startedAt, files: [file], scopeGrammar: 'dpol-007', ...extra });
const assess = (file, extra = {}) => assessFreeScope({ files: [file], nowMs, ...extra });
const checkPr = (query, file, state) => {
  expect(assess(query, { prs: [pr(file)] }).status).toBe(state);
  expect(prHoldsFile(pr(file), query)).toBe(state === 'occupied');
};
describe('a glob entry holds only the paths it matches', () => {
  it.each([
    ['we:**/blocks.json', 'src/a.ts', 'free'],
    ['we:**/blocks.json', 'x/blocks.json', 'occupied'],
    ['we:**/blocks.json', 'blocks.json', 'occupied'],
    ['we:src/*.mjs', 'src/x/a.mjs', 'free'],
    ['we:src/*.mjs', 'src/a.mjs', 'occupied'],
    ['we:src/**/*.test.mjs', 'src/lib/a.mjs', 'free'],
    ['we:src/**/*.test.mjs', 'src/a.test.mjs', 'occupied'],
    ['we:src/**/*.test.mjs', 'src/x/y/a.test.mjs', 'occupied'],
  ])('%s against PR path %s is %s', checkPr);
  it.each(['we:src/a.ts', 'we:x/blocks.json', 'we:blocks.json'])('literal subtree %s intersects an agent glob', (file) => {
    expect(assess(file, { agents: [agent('we:**/blocks.json')] }).status).toBe('occupied');
  });
});

it('T4 literals keep subtree and ancestor holds without prefix collisions', () => {
  checkPr('we:src/lib', 'src/lib.ts', 'free');
  for (const path of ['docs/', 'docs']) {
    checkPr(`we:${path}`, 'docs/a/b.md', 'occupied');
    expect(assess(`we:${path}`, { agents: [agent('we:docs/a/b.md')] }).status).toBe('occupied');
    expect(assess('we:docs/a/b.md', { agents: [agent(`we:${path}`)] }).status).toBe('occupied');
  }
  checkPr('we:scripts/conveyor/a.mjs', 'scripts/conveyor/', 'occupied');
  for (const path of ['vendor/lib', 'vendor']) checkPr('we:vendor/lib/x.mjs', path, 'occupied');
});
it('T5 and T8 preserve repositories, card exceptions and unknown evidence', () => {
  checkPr('handoff:src/a.mjs', 'src/a.mjs', 'free');
  expect(assess('we:backlog/', { agents: [agent('we:backlog/')] }).status).toBe('free');
  checkPr('we:backlog/', 'backlog/new.md', 'occupied');
  expect(assess('we:backlog/', { prs: [pr('backlog/new.md', { added: ['backlog/new.md'] })] }).status).toBe('free');
  expect(assess('we:backlog/new.md', { prs: [pr('backlog/new.md', { added: ['backlog/new.md'] })] }).status).toBe('occupied');
  expect(assess('we:free', { unreadable: [{ repo: 'fixture', reason: 'unreadable' }] }).status).toBe('unknown');
  checkPr('we:', 'anything/x', 'occupied');
  expect(assess('we:', { prs: [pr('x', { repo: 'frontier-ui/frontierui' })] }).status).toBe('free');
});
it.each([
  ['we:src/*.mjs', undefined, 'we:src/x/a.mjs', 'occupied', ['we:src', 'we:src/**'], 'unmarked-wildcard'],
  ['we:**/blocks.json', undefined, 'we:src/a.ts', 'occupied', ['we:**'], 'unmarked-wildcard'],
  ['we:src/*.mjs', 'dpol-008', 'we:src/x/a.mjs', 'occupied', ['we:src', 'we:src/**'], 'unmarked-wildcard'],
  ['we:src/*.mjs', 'dpol-007', 'we:src/x/a.mjs', 'free', null, null],
  ['we:src/a.mjs', undefined, 'we:src/a.mjs', 'occupied', null, null],
  ['we:src/[ab]*.js', undefined, 'we:src/x/a.mjs', 'occupied', ['we:src', 'we:src/**'], 'unsupported-syntax'],
])('T6 legacy %s marker %s', (from, scopeGrammar, query, state, to, reason) => {
  const result = assess(query, { agents: [agent(from, { scopeGrammar })] });
  expect(result.status).toBe(state);
  expect(result.conversions).toEqual(to ? [{ source: 'agent old', from, to, reason }] : []);
});
it.each([
  ['src/[ab].js', 'src', 'unsupported-syntax'], ['src/{a}.ts', 'src', 'unsupported-syntax'],
  ['src/*/[ab].js', 'src', 'unsupported-syntax'], ['src//a', 'src', 'unsupported-syntax'],
  ['src/a\\b', 'src', 'unsupported-syntax'], ['src\\a.js', '', 'unsupported-syntax'],
  ['{src,lib}/a.ts', '', 'unsupported-syntax'], ['src/{a,../b}', '', 'unsupported-syntax'],
  ['!docs/**', '', 'unsupported-syntax'], ['/docs/**', '', 'unsupported-syntax'],
  ['docs/../scripts/**', '', 'unsupported-syntax'], ['docs/./a.md', '', 'unsupported-syntax'],
  ['', '', 'empty-path'], ['/', '', 'empty-path'], ['a'.repeat(513), '', 'too-long'],
])('T7 conversion of %s reports a conservative fallback', (path, root, reason) => {
  const from = `we:${path}`, to = root ? [`we:${root}`, `we:${root}/**`] : ['we:**'];
  const result = assess(from, { prs: [pr(root ? 'src/deep/z.mjs' : 'lib/z.mjs')] });
  expect(result.status).toBe('occupied');
  expect(result.conversions).toEqual([{ source: 'query', from, to, reason }]);
  if (root) checkPr(from, 'lib/z.mjs', 'free');
});
it('T9 PR paths containing glob syntax are plain text', () => {
  checkPr('we:src/b.mjs', 'src/*.mjs', 'free');
  checkPr('we:src/b.mjs', 'app/[id]/page.tsx', 'free');
});
it('T10 registration marks authored scopes and heartbeat preserves the marker', () => {
  const files = ['we:src/*.mjs'];
  const entries = registerScope([], { agent: 'new', owner: 'token', files }, startedAt);
  expect(entries[0]).toMatchObject({ scopeGrammar: 'dpol-007', files });
  expect(heartbeatScope(entries, 'new', 'token', startedAt).entries[0].scopeGrammar).toBe('dpol-007');
});
it('T12 embedded star runs stay inside one segment without conversion', () => {
  checkPr('we:src/a**b.mjs', 'src/axxb.mjs', 'occupied');
  checkPr('we:src/a**b.mjs', 'src/a/b.mjs', 'free');
  expect(assess('we:src/a**b.mjs').conversions).toEqual([]);
});
it('T16 a trailing slash extends glob holds to descendants', () => {
  checkPr('we:src/*/', 'src/x/y/a.mjs', 'occupied');
  checkPr('we:src/*', 'src/x/y/a.mjs', 'free');
});
it.each(['we:vendor/lib/[ab].js', 'we:vendor/lib/{a}.js', 'we:vendor/lib/*.js'])('T17 keeps root and higher ancestor for %s', (query) => {
  for (const path of ['vendor/lib', 'vendor']) {
    checkPr(query, path, 'occupied');
    checkPr('we:**/x.js', path, 'free');
  }
  checkPr(query, 'vendor2', 'free');
});
it('T19 conversion caches distinguish identical entries with different markers in both orders', () => {
  const old = agent('we:src/*.mjs', { scopeGrammar: undefined });
  const marked = agent('we:src/*.mjs', { agent: 'marked' });
  for (const agents of [[old, marked], [marked, old]]) {
    const result = assess('we:src/x/a.mjs', { agents });
    expect(result.status).toBe('occupied');
    expect(result.files[0].holders.map(h => h.agent)).toEqual(['old']);
    expect(result.files[0].holders[0]).not.toHaveProperty('globs');
    expect(result.conversions).toEqual([{ source: 'agent old', from: 'we:src/*.mjs', to: ['we:src', 'we:src/**'], reason: 'unmarked-wildcard' }]);
  }
});
it('converts each query and live non-excluded agent entry exactly once, even without comparisons', () => {
  const result = assessFreeScope({ nowMs, files: ['we:src/[a]', 'we:src/[a]', 'we:other'],
    agents: [agent('we:lib/[a]'), agent('we:skip/[a]', { agent: 'skip' }), agent('we:stale/[a]', { startedAt: '2000-01-01' })], excludeAgent: 'skip' });
  expect(result.conversions.map(c => [c.source, c.from])).toEqual([['query', 'we:src/[a]'], ['agent old', 'we:lib/[a]']]);
});

it.each([
  ['**/package-lock.json', ['package-lock.json', 'web/package-lock.json'], ['package-lock.jsonx']],
  ['a/**/b', ['a/b', 'a/x/b', 'a/x/y/b'], ['ab', 'a/bc']],
  ['scripts/lib/*waiver*', ['scripts/lib/waiver-store.mjs'], ['scripts/lib/x/waiver.mjs']],
  ['docs/**', ['docs/x.md'], ['docs', 'Docs/x.md']],
  ['scripts/*', ['scripts/a.mjs'], ['scripts/lib/drain-x.mjs']],
  ['src/?.mjs', ['src/a.mjs'], ['src/ab.mjs', 'src/.mjs']],
  ['src/a.mjs', ['src/a.mjs'], ['src/axmjs']],
])('T12 matchPath DPOL-007 vector %s', (glob, yes, no) => {
  for (const path of yes) expect(matchPath(glob, path)).toBe(true);
  for (const path of no) expect(matchPath(glob, path)).toBe(false);
});
it.each([
  ['src/*.mjs', 'src/a*', true], ['**/a.mjs', 'src/**', true],
  ['src/**/b', 'src/a/*', true], ['a?c', 'ab*', true], ['docs/**', 'docs', true],
  ['src/*.mjs', 'src/*/a.mjs', false], ['a?c', 'a*d', false], ['lib/**', 'src/**', false],
])('T13 symmetric intersects %s and %s', (a, b, result) => {
  expect(intersects(a, b)).toBe(result);
  expect(intersects(b, a)).toBe(result);
});
it('T14 bounds adversarial matching in a child process with a hard deadline', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'dpol-bounds-'));
  const url = new NodeURL('../../lib/dpol-glob.mjs', import.meta.url).href;
  const code = `import { matchPath, intersects } from ${JSON.stringify(url)};
    console.log(JSON.stringify([
      matchPath('*a'.repeat(40) + '/**', 'a'.repeat(200)),
      matchPath('*a'.repeat(40) + '/**', 'a'.repeat(200) + '/x'),
      matchPath('*a'.repeat(40) + 'b', 'a'.repeat(200)),
      matchPath('**/a/'.repeat(20) + 'b', 'a/'.repeat(60) + 'c'),
      intersects('*a'.repeat(40), 'a'.repeat(200))]));`;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code],
      { cwd, env: {}, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([false, true, false, false, true]);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 10000);
