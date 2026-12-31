// @vitest-environment node
// @repo-scanning-test scope=full: finds every script that reads front matter (see scripts/lib/repo-scan-tests.mjs)
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import readFrontMatter from '../front-matter.cjs';
import { describeUnparseableFrontmatter } from '../../check-standards-rules.mjs';
import { fetchCardScopeAtRef } from '../../conveyor/reconcile-fix-dispatch.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const REFUSED = 'front matter that is code is refused';
const code = name => `---${name}\n{ scope: [globalThis.frontMatterRan = 'yes'] }\n---\n\n# Title\n`;
afterEach(() => { delete globalThis.frontMatterRan; });

describe('front matter is text, never code', () => {
  it('reads yaml and json front matter and the body', () => {
    expect(readFrontMatter('---\nkind: story\nscope: [a, b]\n---\n\n# T\n')).toMatchObject({ data: { kind: 'story', scope: ['a', 'b'] }, content: '\n# T\n' });
    expect(readFrontMatter('---json\n{ "kind": "task" }\n---\nbody').data).toEqual({ kind: 'task' });
    expect(readFrontMatter('no front matter')).toMatchObject({ data: {}, content: 'no front matter' });
  });

  it('a second read of a broken file fails again', () => {
    for (let i = 0; i < 2; i += 1) expect(() => readFrontMatter('---\na: "open\n---\n')).toThrow();
  });

  for (const name of ['js', 'javascript', 'JS', ' js', 'coffee', 'coffeescript', 'cson']) {
    it(`refuses ${JSON.stringify(name)} and does not run it`, () => {
      expect(() => readFrontMatter(code(name))).toThrow(REFUSED);
      expect(globalThis.frontMatterRan).toBeUndefined();
    });
  }

  it('the standards check reports such a card and does not run it', () => {
    expect(describeUnparseableFrontmatter(code('js')).parseReason).toBe(REFUSED);
    expect(globalThis.frontMatterRan).toBeUndefined();
  });

  it('a card read at the head of a pull request does not run', () => {
    const exec = () => Buffer.from(code('js')).toString('base64');
    expect(fetchCardScopeAtRef('backlog/1-a.md', 'abc', { exec })).toEqual([]);
    expect(globalThis.frontMatterRan).toBeUndefined();
  });

  it('the backlog loader skips such a card and does not run it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-front-matter-')), ran = join(dir, 'ran');
    try {
      writeFileSync(join(dir, '001-text.md'), '---\nkind: story\nsize: 1\nstatus: open\ndateOpened: "2026-01-01"\n---\n\n# One\n\nbody\n');
      writeFileSync(join(dir, '002-code.md'), `---js\n{ title: require('node:fs').writeFileSync(${JSON.stringify(ran)}, 'x') }\n---\n\n# Two\n`);
      const out = execFileSync('node', ['-e', `console.log(JSON.stringify(require(${JSON.stringify(join(root, 'src/_data/backlog.js'))})().map((i) => i.id)))`],
        { encoding: 'utf8', env: { ...process.env, WE_BACKLOG_DIR: dir } });
      expect(JSON.parse(out.trim().split('\n').at(-1))).toEqual(['001-text']);
      expect(existsSync(ran)).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('the backlog loader stops at a report with such front matter, names the card and the report, and does not run it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-front-matter-')), ran = join(dir, 'ran');
    const report = relative(root, join(dir, 'report.txt'));
    const load = () => spawnSync('node', ['-e', `console.log(JSON.stringify(require(${JSON.stringify(join(root, 'src/_data/backlog.js'))})().map((i) => [i.id, i.title])))`],
      { encoding: 'utf8', env: { ...process.env, WE_BACKLOG_DIR: dir } });
    try {
      writeFileSync(join(dir, '001-shows.md'), `---\nkind: story\nsize: 1\nstatus: open\ndateOpened: "2026-01-01"\nrelatedReport: ${JSON.stringify(report)}\n---\n`);
      writeFileSync(join(dir, 'report.txt'), `---js\n{ title: require('node:fs').writeFileSync(${JSON.stringify(ran)}, 'x') }\n---\n\n# Report\n`);
      const stopped = load();
      expect(stopped.status).not.toBe(0);
      expect(stopped.stderr).toContain(`backlog/001-shows.md shows ${report}, which cannot be read: ${REFUSED}`);
      expect(existsSync(ran)).toBe(false);
      writeFileSync(join(dir, 'report.txt'), '# A report\n\nIts first words.\n');
      expect(JSON.parse(load().stdout.trim().split('\n').at(-1))).toEqual([['001-shows', 'A report']]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('the backlog loader stops at a report that is there and cannot be opened, and goes on without one that is not there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-front-matter-'));
    const load = (name) => {
      writeFileSync(join(dir, '001-shows.md'), `---\nkind: story\nsize: 1\nstatus: open\ndateOpened: "2026-01-01"\nrelatedReport: ${JSON.stringify(relative(root, join(dir, name)))}\n---\n`);
      return spawnSync('node', ['-e', `console.log(JSON.stringify(require(${JSON.stringify(join(root, 'src/_data/backlog.js'))})().map((i) => [i.id, i.title])))`],
        { encoding: 'utf8', env: { ...process.env, WE_BACKLOG_DIR: dir } });
    };
    try {
      symlinkSync('loop.txt', join(dir, 'loop.txt')); // it leads to itself
      const stopped = load('loop.txt');
      expect(stopped.status).not.toBe(0);
      expect(stopped.stderr).toContain(`backlog/001-shows.md shows ${relative(root, join(dir, 'loop.txt'))}, which cannot be read: `);
      for (const none of ['none.txt', '001-shows.md/none.txt']) expect(JSON.parse(load(none).stdout.trim().split('\n').at(-1)).map(([id]) => id), none).toEqual(['001-shows']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('no script loads gray-matter itself', () => {
    const walk = dir => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => entry.name === '__tests__' || entry.name === 'node_modules' ? []
      : entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]);
    const loads = ['scripts', 'src/_data', 'eleventy'].flatMap(walk)
      .filter(path => /\.[cm]?[jt]s$/.test(path) && !/\.test\./.test(path))
      .filter(path => /(?:from\s*|import\s*\(?\s*|\(\s*)['"]gray-matter['"]/.test(readFileSync(join(root, path), 'utf8')));
    // The two others refuse code with a guard of their own (#4291).
    expect(loads.sort()).toEqual(['scripts/lib/front-matter.cjs', 'scripts/operations/free-scope-io.mjs', 'scripts/operations/probation-build-run.mjs']);
  });
});
