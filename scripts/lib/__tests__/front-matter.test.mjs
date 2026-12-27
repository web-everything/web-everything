// @vitest-environment node
// @repo-scanning-test scope=full: finds every script that reads front matter (see scripts/lib/repo-scan-tests.mjs)
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
