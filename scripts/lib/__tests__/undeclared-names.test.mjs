// @vitest-environment node
// @repo-scanning-test scope=files
// A name a script uses without declaring or importing it is found, in made-up trees and in this one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findUndeclaredNames, isCheckedScript } from '../undeclared-names.mjs';
import { scopedScanFiles } from '../repo-scan-tests.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'undeclared-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const found = files => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return findUndeclaredNames(dir, Object.keys(files)).map(({ file, line, name }) => `${file}:${line} ${name}`);
};

describe('a name without a declaration or an import', () => {
  it('finds a missing import on a line no test would run', () => {
    expect(found({ 'scripts/a.mjs': 'export function rare(on) {\n  if (on) execFileSync("git", []);\n}\n' }))
      .toEqual(['scripts/a.mjs:2 execFileSync']);
  });

  it('takes no other file\'s declaration, also from a file without imports', () => {
    expect(found({ 'scripts/a.js': 'const helper = 1;\n', 'scripts/b.js': 'helper();\n' })).toEqual(['scripts/b.js:1 helper']);
  });

  it('finds the names a module file does not have, and a shorthand', () => {
    expect(found({ 'scripts/a.mjs': 'export const a = __dirname;\nexport const b = { missing };\n' }))
      .toEqual(['scripts/a.mjs:1 __dirname', 'scripts/a.mjs:2 missing']);
  });

  it('reads no comment and judges no type', () => {
    expect(found({
      'scripts/a.mjs': '/** @param {NoSuchType} x @returns {Other.Thing} */\nexport const a = x => x.nothing().at.all;\n',
    })).toEqual([]);
  });

  it('knows what Node gives, what CommonJS gives, and what the workflow runtime gives its scripts', () => {
    expect(found({
      'scripts/a.mjs': 'process.exit(Buffer.from("x").length);\nsetImmediate(() => fetch("x"));\n',
      'scripts/b.cjs': 'module.exports = require(__dirname);\n',
      'scripts/workflows/c.js': 'phase("x");\nlog(args, budget);\nawait parallel([() => agent("x")]);\n',
    })).toEqual([]);
    expect(found({ 'scripts/d.mjs': 'agent("x");\n' })).toEqual(['scripts/d.mjs:1 agent']);
  });

  it('checks the scripts outside test folders', () => {
    expect(['scripts/a.mjs', 'scripts/b/c.cjs', 'scripts/d.js'].filter(isCheckedScript)).toHaveLength(3);
    expect(['scripts/__tests__/a.mjs', 'scripts/b.test.mjs', 'src/c.js', 'scripts/d.json'].filter(isCheckedScript)).toEqual([]);
  });

  it('finds none in the scripts of this repository', () => {
    const files = readdirSync(join(ROOT, 'scripts'), { recursive: true }).map(file => `scripts/${file}`).filter(isCheckedScript);
    expect(files.length).toBeGreaterThan(500);
    expect(findUndeclaredNames(ROOT, scopedScanFiles(files))).toEqual([]);
  }, 300_000);

  it('is part of check:standards', () => {
    const gate = readFileSync(join(ROOT, 'scripts/check-standards.mjs'), 'utf8');
    expect(gate).toContain('findUndeclaredNames(ROOT, files)');
    expect(gate).toContain("kind: 'undeclared-name'");
  });
});
