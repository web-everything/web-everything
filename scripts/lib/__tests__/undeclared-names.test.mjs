// @vitest-environment node
// @repo-scanning-test scope=files
// A name a script uses without declaring or importing it is found, in made-up trees and in this one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUndeclaredNames, findUndeclaredNames, isCheckedScript } from '../undeclared-names.mjs';
import { scopedScanFiles } from '../repo-scan-tests.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'undeclared-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const writeFiles = files => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
};
const found = files => {
  writeFiles(files);
  return findUndeclaredNames(dir, Object.keys(files)).map(({ file, line, name }) => `${file}:${line} ${name}`);
};

// Execute the shipped section against a made-up root, including its selection, reporting and catch path.
// This catches a disconnected call or an emptied file list as well as a broken helper.
const gate = readFileSync(join(ROOT, 'scripts/check-standards.mjs'), 'utf8');
const section = gate.slice(gate.indexOf('// ── 6f-iv.'), gate.indexOf('// ── 6g.'));
const runSection = new Function('ROOT', 'SCOPE_TO_FILES', 'EFFECTIVE_FILES', 'checkUndeclaredNames', 'err', 'mark', section);
const standards = (files, io = {}) => {
  const errors = [];
  runSection(dir, files !== null, new Set(files), (root, selected) => checkUndeclaredNames(root, selected, io),
    (message, descriptor) => errors.push({ message, descriptor }), () => {});
  return errors;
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

  it.each(['lib="dom"', 'lib="webworker"', 'no-default-lib="true"'])(
    'does not let a library directive change the script environment: %s', reference => {
      expect(found({ 'scripts/a.mjs': `/// <reference ${reference} />\ndocument; window; new Map();` }))
        .toEqual(['scripts/a.mjs:2 document', 'scripts/a.mjs:2 window']);
    },
  );

  it.each(['mjs', 'cjs', 'js'])('rejects browser-only globals in Node scripts: %s', extension => {
    const names = ['document', 'window', 'status', 'name', 'parent', 'event', 'close', 'getComputedStyle'];
    const file = `scripts/a.${extension}`;
    expect(found({ [file]: names.join(';') }))
      .toEqual(names.map(name => `${file}:1 ${name}`));
  });

  it.each(['@ts-nocheck', '@ts-ignore', '@ts-expect-error'])(
    'reports undeclared names despite TypeScript suppression comments: %s', directive => {
      expect(found({ 'scripts/a.mjs': `// ${directive}\nexecFileSync('git', []);\n` }))
        .toEqual(['scripts/a.mjs:2 execFileSync']);
    },
  );

  it.each(['\n', '\r\n', '\u2028'])(
    'keeps locations under block and line suppression directives with %j line endings', newline => {
      expect(found({ 'scripts/a.mjs': [
        '/* @ts-nocheck */',
        '// @ts-ignore',
        'firstMissing();',
        '// @ts-expect-error',
        'secondMissing();',
        'const text = "@ts-ignore";',
      ].join(newline) })).toEqual(['scripts/a.mjs:3 firstMissing', 'scripts/a.mjs:5 secondMissing']);
    },
  );

  it('reports names with TypeScript suggestions for runtime or test definitions', () => {
    const names = ['test', 'it', 'describe', 'suite', '$', 'Bun'];
    expect(found({ 'scripts/a.mjs': names.join(';') }))
      .toEqual(names.map(name => `scripts/a.mjs:1 ${name}`));
  });

  it('knows what Node gives, what CommonJS gives, and what the workflow runtime gives its scripts', () => {
    expect(found({
      'scripts/a.mjs': 'process.exit(Buffer.from("x").length);\nsetImmediate(() => fetch("x"));\n'
        + 'console.log(URL, AbortController, setTimeout, clearTimeout, crypto, performance, TextEncoder, ReadableStream);',
      'scripts/b.cjs': 'module.exports = require(__dirname);\n',
      'scripts/workflows/c.js': 'phase("x");\nlog(args, budget);\nawait parallel([() => agent("x")]);\n',
    })).toEqual([]);
    expect(found({ 'scripts/d.mjs': 'agent("x");\n' })).toEqual(['scripts/d.mjs:1 agent']);
  });

  it('limits browser exceptions to named files and the names each file needs', () => {
    expect(found({
      'scripts/design-refs.mjs': 'window; document; status;',
      'scripts/dev/render-check.mjs': 'window; document; getComputedStyle; name;',
      'scripts/dev/other.mjs': 'window; document; getComputedStyle;',
    })).toEqual([
      'scripts/design-refs.mjs:1 document', 'scripts/design-refs.mjs:1 status',
      'scripts/dev/render-check.mjs:1 name',
      'scripts/dev/other.mjs:1 window', 'scripts/dev/other.mjs:1 document', 'scripts/dev/other.mjs:1 getComputedStyle',
    ]);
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

  it.each([[null], [['scripts/a.mjs']]])('standards reports an undeclared-name error with scope %j', files => {
    writeFiles({ 'scripts/a.mjs': 'execFileSync("git", []);' });
    expect(standards(files)).toEqual([{
      message: expect.stringContaining('scripts/a.mjs:1 uses `execFileSync`'),
      descriptor: { kind: 'undeclared-name', file: 'scripts/a.mjs' },
    }]);
  });

  it('scoped standards reads only supplied scripts', () => {
    writeFiles({
      'scripts/a.mjs': 'import "./unrelated.mjs"; missing();',
      'scripts/b.cjs': 'module.exports = Buffer;',
      'scripts/unrelated.mjs': 'otherMissing();',
      'scripts/__tests__/skipped.mjs': 'testMissing();',
      'src/ignored.js': 'ignoredMissing();',
    });
    const reads = [];
    const errors = standards(['scripts/a.mjs', 'scripts/b.cjs', 'scripts/__tests__/skipped.mjs', 'src/ignored.js'], {
      readFile: path => {
        if (path.startsWith(dir)) reads.push(path.slice(dir.length + 1));
        return readFileSync(path, 'utf8');
      },
    });
    expect(reads.sort()).toEqual(['scripts/a.mjs', 'scripts/b.cjs']);
    expect(errors).toEqual([{
      message: expect.stringContaining('uses `missing`'),
      descriptor: { kind: 'undeclared-name', file: 'scripts/a.mjs' },
    }]);
    expect(standards([])).toEqual([]);
  });

  it('standards fails closed when a supplied script cannot be read', () => {
    writeFiles({ 'scripts/a.mjs': 'missing();' });
    expect(standards(['scripts/a.mjs'], { readFile: () => { throw new Error('fixture read refused'); } }))
      .toEqual([{ message: 'the undeclared-name check failed: fixture read refused', descriptor: undefined }]);
  });
});
