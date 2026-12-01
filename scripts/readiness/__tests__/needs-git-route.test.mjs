// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { sourceNeedsGit, testFilterArgs, routeNeedsGit, selectionUnproven, NEEDS_GIT_REASON } from '../needs-git-route.mjs';
import { detectTestNeedsGit } from '../remote-exec.mjs';

describe('transitive bundle git proof', () => {
  it('keeps at least 90% of a fixed real Git-free test sample proven', () => {
    const cwd = fileURLToPath(new URL('../../../', import.meta.url));
    // Fixed real files from several subsystems, including their actual dependency closures.
    // Utilities such as atomic-json-file reach Git through drain-lock and do not belong here.
    const files = [
      'scripts/auth-capture/__tests__/authCapture.test.mjs',
      'scripts/autofix/__tests__/engine.test.mjs',
      'scripts/backlog/__tests__/capacity.test.mjs',
      'scripts/backlog/__tests__/frontmatter.test.mjs',
      'scripts/backlog/__tests__/id.test.mjs',
      'scripts/ci/__tests__/shard-failure-summary.test.mjs',
      'scripts/conveyor/__tests__/canary-stages.test.mjs',
      'scripts/conveyor/__tests__/health-watch-core.test.mjs',
      'scripts/conveyor/__tests__/queue-scope.test.mjs',
      'scripts/lib/__tests__/doc-prose.test.mjs',
    ];
    const unproven = files.filter(file => selectionUnproven({cwd, argv: ['vitest', 'run', file], listFiles: () => files}));
    expect(unproven.length, `unexpected bundles: ${unproven.join(', ')}`).toBeLessThanOrEqual(1);
  });
  const cwd = '/fixture';
  const scan = (files, selected = ['entry.test.mjs'], extra = {}) => {
    const reads = [];
    const readFile = p => {
      reads.push(p);
      if (!(p in files)) throw Object.assign(new Error('absent fixture'), {code: 'ENOENT'});
      return files[p];
    };
    const options = {cwd, argv: ['vitest', 'run', ...selected], readFile, listFiles: () => Object.keys(files), ...extra};
    return {unproven: selectionUnproven(options), local: routeNeedsGit(options), reads};
  };
  const gitModule = "import 'node:child_process'; execute('git', []);";
  it.each([
    "require?.('./helper.cjs');",
    "require.call(null, './helper.cjs');",
    "(0, require)('./helper.cjs');",
    "const r = require; r('./helper.cjs');",
    "const req = createRequire(import.meta.url); req('./helper.cjs');",
    "import {createRequire as make} from 'node:module'; const req = make(import.meta.url); req('./helper.cjs');",
    "import * as module from 'node:module'; module.createRequire(import.meta.url)('./helper.cjs');",
    "module.require('./helper.cjs');",
    "const loader = module; loader.require('./helper.cjs');",
    "const loader = module; loader['require']('./helper.cjs');",
    String.raw`const loader = module; loader['requ\u0069re']('./helper.cjs');`,
    'typeof require;',
    'import.source(target);',
    "import.source('./helper.cjs');",
    'import.defer(target);',
    "import.defer('./helper.cjs');",
    'const load = import.source; load(target);',
    'export type {Value} from target;',
  ])('keeps an unclassified loader token unproven: %s', source => {
    const result = scan({'entry.test.cjs': source,
      'helper.cjs': "const {execFileSync} = require('node:child_process'); execFileSync('git', ['rev-parse', 'HEAD']);"},
    ['entry.test.cjs']);
    expect(result.local).toEqual({local: false});
    expect(result.unproven).toBe(true);
  });
  it.each([
    'const url = import.meta.url;',
    "const url = import.meta.resolve('./helper.cjs');",
    'export const x = 1;',
    'export let x = 1;',
    'export var x = 1;',
    'export function f() {}',
    'export async function f() {}',
    'export class C {}',
    'const a = 1, b = 2; export { a, b };',
    'export default 1;',
    "require('./helper.cjs');",
  ])('proves a Git-free local declaration or literal require chain: %s', source => {
    expect(scan({'entry.test.mjs': source, 'helper.cjs': 'module.exports = 1;'}).unproven).toBe(false);
  });
  it.each([
    "import{run}from'./helper.mjs'; run();",
    'import{run}from"./helper.mjs"; run();',
    "export{run}from'./helper.mjs';",
    "import*as helper from'./helper.mjs'; helper.run();",
    "export*from'./helper.mjs';",
    "export*as helper from'./helper.mjs';",
    "export*as'helper'from'./helper.mjs';",
    "import main,{run}from'./helper.mjs';",
    "import{'run'as run}from'./helper.mjs';",
    "export{run as'run'}from'./helper.mjs';",
    String.raw`import{'quote\'name'as run}from'./helper.mjs';`,
    "import/*comment*/{run}/*comment*/from'./helper.mjs';",
    "export/*comment*/*from'./helper.mjs';",
    "import\r{run}\u2028from'./helper.mjs';",
    "import'./helper.mjs';",
  ])('follows compact module declarations: %s', source => {
    const result = scan({'entry.test.mjs': source, 'helper.mjs': gitModule});
    expect(result.unproven).toBe(true);
    expect(result.reads).toContain('helper.mjs');
    const pure = scan({'entry.test.mjs': source, 'helper.mjs': 'export function run() {}'});
    expect(pure.unproven).toBe(false);
    expect(pure.reads).toContain('helper.mjs');
    expect(scan({'entry.test.mjs': source}).unproven).toBe(true);
  });
  it.each([
    "import{run}from'./helper.mjs'; run();",
    "export{run}from'./helper.mjs';",
  ])('retains Git metadata through the transport detector for %s', source => {
    const root = mkdtempSync(join(tmpdir(), 'compact-import-'));
    try {
      writeFileSync(join(root, 'entry.test.mjs'), source);
      writeFileSync(join(root, 'helper.mjs'), "import{execFileSync}from'node:child_process'; export function run() { execFileSync('git', ['rev-parse', 'HEAD']); }");
      const options = {cwd: root, argv: ['vitest', 'run', 'entry.test.mjs']};
      expect(selectionUnproven(options)).toBe(true);
      expect(detectTestNeedsGit(options)).toBe(true);
    } finally { rmSync(root, {recursive: true, force: true}); }
  });
  it('retains Git metadata for the reported quoted-import fixture through the transport detector', () => {
    const root = mkdtempSync(join(tmpdir(), 'quoted-import-'));
    try {
      writeFileSync(join(root, 'entry.test.mjs'), "const label = 'import'; import {run} from './helper.mjs'; run();");
      writeFileSync(join(root, 'helper.mjs'), "import {execFileSync} from 'node:child_process'; export function run() { execFileSync('git', ['rev-parse', 'HEAD']); }");
      const options = {cwd: root, argv: ['vitest', 'run', 'entry.test.mjs']};
      expect(routeNeedsGit(options)).toEqual({local: false});
      expect(detectTestNeedsGit(options)).toBe(true);
    } finally { rmSync(root, {recursive: true, force: true}); }
  });
  it.each([
    "const label = 'import';",
    'const label = "import";',
    "const label = `import' fake`;",
    String.raw`const label = 'escaped\' import';`,
    String.raw`const label = "escaped\" import";`,
    "const label = 'continued\\\nimport';",
    "const label = 'continued\\\r\nimport';",
    "const label = 'import' + 'export';",
    "const label = '\u2028import';",
  ])('follows real dependencies after a quoted keyword: %s', prefix => {
    const result = scan({'entry.test.mjs': prefix + " import {run} from './helper.mjs'; run();",
      'helper.mjs': "import {execFileSync} from 'node:child_process'; export function run() { execFileSync('git', ['rev-parse', 'HEAD']); }"});
    expect(result.unproven).toBe(true);
    expect(result.reads).toContain('helper.mjs');
    expect(result.local).toEqual({local: false});
    const pure = scan({'entry.test.mjs': prefix + " import {run} from './helper.mjs'; run();",
      'helper.mjs': 'export function run() {}'});
    expect(pure.unproven).toBe(false);
    expect(pure.reads).toContain('helper.mjs');
  });
  it.each([
    "import './helper.mjs';",
    "export {run} from './helper.mjs';",
    "import('./helper.mjs');",
    "require('./helper.mjs');",
  ])('ignores quoted loader syntax before the real dependency %s', edge => {
    const prefix = 'const label = "import( require( export from "; ';
    const result = scan({'entry.test.mjs': prefix + edge, 'helper.mjs': gitModule});
    expect(result.unproven).toBe(true);
    expect(result.reads).toContain('helper.mjs');
    expect(scan({'entry.test.mjs': prefix + edge, 'helper.mjs': 'export {};'}).unproven).toBe(false);
  });
  it.each(['require', 'import'])(
    'keeps extensionless %s resolution unproven instead of choosing an ESM-first helper', loader => {
      const result = scan({'entry.test.cjs': `${loader}('./helper');`,
        'helper.mjs': 'export function run() {}',
        'helper.js': "const {execFileSync} = require('node:child_process'); exports.run = () => execFileSync('git', ['rev-parse', 'HEAD']);"},
      ['entry.test.cjs']);
      expect(result.unproven).toBe(true);
      expect(result.local).toEqual({local: false});
    });
  it.each([
    String.raw`const lineComment = /\/\//;`,
    String.raw`const blockComment = /\/\*/;`,
    'const quote = /["/]/;',
    'const ratio = 4 / 2;',
  ])('follows a transitive re-export after regex or division syntax: %s', prefix => {
    const result = scan({'entry.test.mjs': "import {run} from './bridge.mjs'; run();",
      'bridge.mjs': prefix + " export {run} from './helper.mjs';",
      'helper.mjs': gitModule});
    expect(result.unproven).toBe(true);
    expect(result.reads).toContain('helper.mjs');
    expect(scan({'entry.test.mjs': prefix + " export {run} from './helper.mjs';",
      'helper.mjs': 'export function run() {}'}).unproven).toBe(false);
  });
  it.each(['\r', '\u2028', '\u2029'])(
    'ends a line comment at JavaScript line terminator %j', newline => {
      expect(scan({'entry.test.mjs': `// comment${newline}export {run} from './helper.mjs';`,
        'helper.mjs': gitModule}).unproven).toBe(true);
    });
  it.each([
    "import {run} from './git.mjs';",
    "import './git.mjs';",
    "export {run} from './git.mjs';",
    "import('./git.mjs');",
    "require('./git.mjs');",
  ])('follows the relative import form %s', source => {
    expect(scan({'entry.test.mjs': source, 'git.mjs': gitModule}).unproven).toBe(true);
  });
  it.each([
    "import {'run' as run} from './helper.mjs'; run();",
    'import {"run" as run} from "./helper.mjs"; run();',
    "import main, {'run' as run} from './helper.mjs';",
    "export {'run' as run} from './helper.mjs';",
    'export {run as "run"} from "./helper.mjs";',
    "export * as 'run' from './helper.mjs';",
    "import {'semi;colon' as run} from './helper.mjs';",
    String.raw`import {'quote\'name' as run} from './helper.mjs';`,
    'import {"from" as run, "" as empty} from "./helper.mjs";',
    "export {run as '雪'}\nfrom './helper.mjs';",
  ])('bundles transitive git behind quoted module names: %s', source => {
    const result = scan({'entry.test.mjs': source,
      'helper.mjs': "import {execFileSync} from 'node:child_process'; export function run() { execFileSync('git', ['rev-parse']); }"});
    expect(result.local).toEqual({local: false});
    expect(result.unproven).toBe(true);
    expect(result.reads).toContain('helper.mjs');
    const pure = scan({'entry.test.mjs': source, 'helper.mjs': 'export function run() {}'});
    expect(pure.unproven).toBe(false);
    expect(pure.reads).toContain('helper.mjs');
    expect(scan({'entry.test.mjs': source}).unproven).toBe(true);
  });
  it.each(['', "export {run as 'name'}\n"])(
    'keeps a semicolon-free side-effect edge before a named import, after %s', prefix => {
    expect(scan({'entry.test.mjs': prefix + "import './git.mjs'\nimport {run} from './pure.mjs';",
      'git.mjs': gitModule, 'pure.mjs': 'export function run() {}'}).unproven).toBe(true);
  });
  it('finds three hops without changing local routing', () => {
    const result = scan({'entry.test.mjs': "import './lint.mjs';", 'lint.mjs': "import './proc.mjs';",
      'proc.mjs': "import './throttle.mjs'; execute('git', []);", 'throttle.mjs': "import 'node:child_process';"});
    expect(result.unproven).toBe(true);
    expect(result.local).toEqual({local: false});
  });
  it.each(["execute('git', []);", "import 'node:child_process';"])(
    'needs both executable and reachable process module: %s', source => {
      expect(scan({'entry.test.mjs': "import './helper.mjs';", 'helper.mjs': source}).unproven).toBe(false);
    });
  it('does not combine a sibling git literal with a sibling process import', () => {
    expect(scan({'entry.test.mjs': "import './literal.mjs'; import './process.mjs';",
      'literal.mjs': "execute('git', []);", 'process.mjs': "import 'node:child_process';"}).unproven).toBe(false);
  });
  it('keeps loader-dependent exact, extension and directory precedence unproven', () => {
    const files = {'entry.test.mjs': "import './x'; import './dir';", x: 'export {};', 'x.mjs': gitModule,
      'x.js': gitModule, 'dir/index.mjs': 'export {};'};
    expect(scan(files).unproven).toBe(true);
    delete files.x;
    files['x.mjs'] = 'export {};';
    const result = scan(files);
    expect(result.unproven).toBe(true);
    expect(result.reads).not.toContain('x.mjs');
    expect(result.reads).not.toContain('x.js');
    expect(result.reads).not.toContain('dir/index.mjs');
  });
  it.each(["import './helper.js';", "require('./helper.js');"])(
    'follows an explicit file without guessing siblings: %s', source => {
      const files = {'entry.test.mjs': source, 'helper.js': 'export {};', 'helper.mjs': gitModule};
      const result = scan(files);
      expect(result.unproven).toBe(false);
      expect(result.reads).toContain('helper.js');
      expect(result.reads).not.toContain('helper.mjs');
      files['helper.js'] = gitModule;
      expect(scan(files).unproven).toBe(true);
    });
  it.each(["require('./dir');", "import './helper';"])(
    'does not claim a pure result for loader fallback %s', source => {
      expect(scan({'entry.test.mjs': source, 'dir/index.mjs': 'export {};',
        'dir/package.json': '{"main":"../git.js"}', 'helper.ts': 'export {};', 'git.js': gitModule}).unproven).toBe(true);
    });
  it('proves pure regexes and division as well as slashes in strings and comments', () => {
    expect(scan({'entry.test.mjs': String.raw`const regex = /\/\//;`}).unproven).toBe(false);
    expect(scan({'entry.test.mjs': 'const ratio = 4 / 2;'}).unproven).toBe(false);
    expect(scan({'entry.test.mjs': String.raw`const text = '/\\/'; /* comment / */ // comment /`}).unproven).toBe(false);
  });
  it.each([
    'const message = `value: ${4 / 2}`;',
    'const text = /import.*require.*export/;',
    'const object = {require: true, export: false}; object.export;',
    String.raw`import {value} from '.\x2fhelper.mjs';`,
    'const text = `${import("./helper.mjs")}`;',
  ])('proves ordinary syntax without hiding real dependency edges: %s', source => {
    expect(scan({'entry.test.mjs': source, 'helper.mjs': 'export const value = 1;'}).unproven).toBe(false);
  });
  it('keeps a realistic Git-free test on the rsync path through the transport detector', () => {
    const cwd = fileURLToPath(new URL('../../../', import.meta.url));
    expect(detectTestNeedsGit({cwd, argv: ['vitest', 'run', 'scripts/backlog/__tests__/id.test.mjs']})).toBe(false);
  });
  it.each(['\t', '\n', '\r', '\u2028', '\u2029'])(
    'detects decoded whitespace in a transitive Git shell command: %j', whitespace => {
      expect(scan({'entry.test.mjs': "import './helper.mjs';",
        'helper.mjs': "import {execSync} from 'node:child_process'; execSync(`git" + whitespace + "status`);"}).unproven).toBe(true);
    });
  it.each(['"git" status', "'git' status", '"/usr/bin/git" status'])(
    'detects a quoted Git executable in a transitive shell command: %s', command => {
      expect(scan({'entry.test.mjs': "import './helper.mjs';",
        'helper.mjs': `import {execSync} from 'node:child_process'; execSync(${JSON.stringify(command)});`}).unproven).toBe(true);
    });
  it.each(['const broken = ;', 'const broken = /unterminated', 'import(target)', 'require(prefix + "/helper.mjs")'])(
    'keeps malformed source or nonliteral loaders unproven: %s', source => {
      expect(scan({'entry.test.mjs': source}).unproven).toBe(true);
    });
  it.each([
    String.raw`import {run} from '.\x2fhelper.mjs';`,
    String.raw`export {run} from '\u002e/helper.mjs';`,
    String.raw`require('.\x2fhelper.js');`,
    String.raw`import('\u002e/helper.mjs');`,
    "const text = `${'`//'}escaped`; export {run} from './helper.mjs';",
  ])('keeps escaped specifiers and interpolated templates unproven: %s', source => {
    expect(scan({'entry.test.mjs': source, 'helper.mjs': gitModule, 'helper.js': gitModule}).unproven).toBe(true);
  });
  it.each(['\n', '\r\n'])(
    'preserves a continued quoted string containing comment syntax at %j', newline => {
      const prefix = "const text = 'continued\\" + newline + "//'; ";
      expect(scan({'entry.test.mjs': prefix + "export {run} from './helper.mjs';",
        'helper.mjs': gitModule}).unproven).toBe(true);
      expect(scan({'entry.test.mjs': prefix + 'export {};'}).unproven).toBe(false);
    });
  it.each(['import(target)', 'require(target)', "import('./' + target)"])(
    'ships the bundle for nonliteral dependency %s', source => {
      expect(scan({'entry.test.mjs': "import './helper.mjs';", 'helper.mjs': source}).unproven).toBe(true);
    });
  it('ignores comments and does not follow bare or node specifiers', () => {
    const result = scan({'entry.test.mjs': "// import './missing.mjs';\n/* require(target) */\nimport 'a-package'; import 'node:fs';"});
    expect(result.unproven).toBe(false);
    expect(result.reads).toEqual(['entry.test.mjs', 'entry.test.mjs']);
  });
  it('propagates process reachability around a cycle shared by two selected tests', () => {
    const files = {'entry.test.mjs': "import './a.mjs';", 'second.test.mjs': "import './b.mjs';",
      'a.mjs': "import './b.mjs'; import 'node:child_process';", 'b.mjs': "import './a.mjs'; execute('git', []);"};
    expect(scan(files).unproven).toBe(true);
    expect(scan(files, ['second.test.mjs']).unproven).toBe(true);
    expect(scan(files, ['entry.test.mjs', 'second.test.mjs']).unproven).toBe(true);
    files['b.mjs'] = "import './a.mjs';";
    const result = scan(files, ['entry.test.mjs', 'second.test.mjs']);
    expect(result.unproven).toBe(false);
    expect(result.reads.filter(p => p === 'a.mjs')).toHaveLength(1);
  });
  const chain = (count, prefix = 'm') => Object.fromEntries(Array.from({length: count}, (_, i) =>
    [`${prefix}${i}.mjs`, i + 1 === count ? 'export {};' : `import './${prefix}${i + 1}.mjs';`]));
  it('proves 400 distinct modules and bundles the 401st with a bounded scan', () => {
    expect(scan(chain(400), ['m0.mjs']).unproven).toBe(false);
    const result = scan(chain(401), ['m0.mjs']);
    expect(result.unproven).toBe(true);
    expect(result.reads.length).toBeLessThanOrEqual(402);
  });
  it('shares the 400 module budget across selected and substring-matched files', () => {
    const files = {...chain(200, 'a'), ...chain(201, 'b')};
    expect(scan(files, ['a0.mjs', 'b0.mjs']).unproven).toBe(true);
    files['prefix-a0.mjs'] = "import './b0.mjs';";
    expect(scan(files, ['a0.mjs']).unproven).toBe(true);
  });
  it.each(["import './missing';", "import '../outside.mjs';"])(
    'bundles unresolved or escaped dependency %s', source => {
      expect(scan({'entry.test.mjs': source, '../outside.mjs': 'export {};'}).unproven).toBe(true);
    });
  it('stops resolution on a non-ENOENT read error instead of trying a later extension', () => {
    const reads = [];
    const result = scan({}, ['entry.test.mjs'], {readFile: p => {
      reads.push(p);
      if (p === 'entry.test.mjs') return "import './blocked.js';";
      if (p === 'blocked.js') throw Object.assign(new Error('denied'), {code: 'EACCES'});
      return 'export {};';
    }});
    expect(result.unproven).toBe(true);
    expect(reads).toContain('blocked.js');
    expect(reads).not.toContain('blocked.js.mjs');
  });
  it('uses normalized identities for injected reads', () => {
    const result = scan({'entry.test.mjs': "import './nested/../x.mjs'; import './x.mjs';", 'x.mjs': 'export {};'});
    expect(result.unproven).toBe(false);
    expect(result.reads.filter(p => p === 'x.mjs')).toHaveLength(1);
  });
  it.each(['symlink escape', 'oversized module', 'directory'])('refuses a real fixture %s', kind => {
    const root = mkdtempSync(join(tmpdir(), 'git-graph-'));
    const cwd = join(root, 'repo');
    mkdirSync(cwd);
    try {
      writeFileSync(join(cwd, 'entry.test.mjs'), "import './helper.mjs';");
      if (kind === 'symlink escape') {
        writeFileSync(join(root, 'outside.mjs'), 'export {};');
        symlinkSync(join(root, 'outside.mjs'), join(cwd, 'helper.mjs'));
      } else if (kind === 'directory') mkdirSync(join(cwd, 'helper.mjs'));
      else writeFileSync(join(cwd, 'helper.mjs'), ' '.repeat(1024 * 1024 + 1));
      expect(selectionUnproven({cwd, argv: ['vitest', 'run', 'entry.test.mjs'], listFiles: () => ['entry.test.mjs']})).toBe(true);
    } finally { rmSync(root, {recursive: true, force: true}); }
  });
});

describe('sourceNeedsGit', () => {
  it('detects direct git spawns', () => {
    const cp = "import * as cp from 'node:child_process';\n";
    expect(sourceNeedsGit(cp + "cp.execFileSync('git', ['ls-files', '-z'])")).toBe(true);
    expect(sourceNeedsGit(cp + 'spawnSync("git", args)')).toBe(true);
    expect(sourceNeedsGit(cp + "execSync('git status')")).toBe(true);
    expect(sourceNeedsGit(cp + 'execSync(`git -C ${dir} log`)')).toBe(true);
    expect(sourceNeedsGit(cp + "const bin = 'git'; run(bin, [])")).toBe(true);
    expect(sourceNeedsGit("import { execFileSync as run } from 'child_process'; run('/usr/bin/git', [])")).toBe(true);
  });
  it('detects declared git helper imports', () => {
    expect(sourceNeedsGit("import { x } from '../git-helper.mjs';", { helpers: ['git-helper.mjs'] })).toBe(true);
  });
  it('retains direct Git evidence after ambiguous slash syntax', () => {
    expect(sourceNeedsGit(String.raw`const regex = /\/\//; import 'node:child_process'; spawnSync('git', []);`)).toBe(true);
  });
  it('does not flag prose or non-spawn mentions', () => {
    expect(sourceNeedsGit("const msg = 'run git later'; execFileSync('node', ['x'])")).toBe(false);
    expect(sourceNeedsGit("execFileSync('gitleaks', [])")).toBe(false);
    expect(sourceNeedsGit('')).toBe(false);
    expect(sourceNeedsGit("import { spawn } from 'node:child_process';\n// spawn('git', [])\n/* execSync('git x') */")).toBe(false);
    expect(sourceNeedsGit("import { spawnSync } from 'node:child_process'; const g = '**/*'; /* c */ spawnSync('git', []); // end")).toBe(true);
    expect(sourceNeedsGit("vi.mock('x'); spawnSync('git', [])")).toBe(false);
    expect(sourceNeedsGit("import a from '../my-git-helper.mjs'", { helpers: ['git-helper.mjs'] })).toBe(true);
    expect(sourceNeedsGit("// from '../git-helper.mjs'", { helpers: ['git-helper.mjs'] })).toBe(false);
  });
});

describe('testFilterArgs', () => {
  it('extracts filters from vitest argv', () => {
    expect(testFilterArgs(['npm', 'run', 'test:unit', '--', 'a.test.mjs', '--silent', 'b.test.mjs'])).toEqual(['a.test.mjs', 'b.test.mjs']);
    expect(testFilterArgs(['vitest', 'run', 'a.test.mjs'])).toEqual(['a.test.mjs']);
  });
  it('returns [] for non-test commands', () => {
    expect(testFilterArgs(['npm', 'run', 'check:standards'])).toEqual([]);
  });
  it('skips values of valued flags', () => {
    expect(testFilterArgs(['vitest', 'run', '--config', 'vitest.x.ts', 'a.test.mjs'])).toEqual(['a.test.mjs']);
  });
});

describe('routeNeedsGit', () => {
  const files = { 'a.test.mjs': "import { execFileSync } from 'node:child_process'; execFileSync('git', ['ls-files'])", 'b.test.mjs': 'expect(1).toBe(1)' };
  const readFile = (p) => { if (!(p in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files[p]; };
  it('routes local with reason needs-git and lists the files', () => {
    const r = routeNeedsGit({ argv: ['vitest', 'run', 'a.test.mjs', 'b.test.mjs'], readFile });
    expect(r).toEqual({ local: true, reason: NEEDS_GIT_REASON, files: ['a.test.mjs'] });
    expect(NEEDS_GIT_REASON).toBe('needs-git');
  });
  it('stays remote when no selected file needs git', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'b.test.mjs'], readFile })).toEqual({ local: false });
  });
  it('stays remote for unreadable files and non-test commands (no over-routing)', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'missing.test.mjs'], readFile })).toEqual({ local: false });
    expect(routeNeedsGit({ argv: ['npm', 'run', 'check:standards'], readFile })).toEqual({ local: false });
  });
  it('honours a declared list', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'b.test.mjs'], readFile, declared: ['b.test.mjs'] }))
      .toEqual({ local: true, reason: 'needs-git', files: ['b.test.mjs'] });
  });
  it('default reader refuses outside-root, traversal and non-files (R807: and routes them local)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ngr-'));
    try {
      mkdirSync(join(dir, 'sub'));
      const body = "import 'node:child_process'; spawnSync('git', [])";
      writeFileSync(join(dir, 'in.test.mjs'), body);
      writeFileSync(join(dir, '..', `out-${process.pid}.test.mjs`), body);
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'in.test.mjs'], cwd: dir }).local).toBe(true);
      expect(routeNeedsGit({ argv: ['vitest', 'run', `../out-${process.pid}.test.mjs`], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' }); // R807: fail closed
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'sub'], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' });
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'src/**'], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' });
    } finally { rmSync(join(dir, '..', `out-${process.pid}.test.mjs`), { force: true }); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('related + unproven selections (bundle transport)', () => {
  const read = (p) => { if (p === 'pure.test.mjs') return 'export {}'; if (p === 'git.test.mjs') return "import 'node:child_process'; run('git', [])"; throw Object.assign(new Error('x'), { code: 'ENOENT' }); };
  it('reads filters after vitest related', () => {
    expect(testFilterArgs(['npx', 'vitest', 'related', 'a.mjs'])).toEqual(['a.mjs']);
    expect(routeNeedsGit({ argv: ['npx', 'vitest', 'related', 'git.test.mjs'], readFile: read }).local).toBe(true);
  });
  it('plans a bundle for a selection it cannot prove git-free, not for a proven one', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: read })).toBe(false);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'dir/*'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'git.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'related', 'pure.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['node', 'x.mjs'], readFile: read })).toBe(false);
  });
  // Review finding 1: an absent plain name is a vitest substring filter; it may select a git-using test, so it stays unproven.
  it('treats an absent plain name (substring filter) as unproven', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'constellation-ownership.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npm', 'run', 'test:unit', '--', 'ownership'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs', 'absent-name'], readFile: read })).toBe(true);
  });
  // Review finding 2: the value of a test-name option is not a file filter.
  it('consumes the value of test-name and other valued options', () => {
    for (const flag of ['-t', '--testNamePattern', '--test-name-pattern', '--exclude', '--shard', '--pool', '--environment', '--outputFile']) {
      expect(testFilterArgs(['npm', 'run', 'test:unit', '--', flag, 'package.json'])).toEqual([]);
      expect(testFilterArgs(['npx', 'vitest', 'run', flag, 'package.json', 'a.test.mjs'])).toEqual(['a.test.mjs']);
    }
  });
  it('plans a bundle when only a test-name option value is given', () => {
    const readAny = () => 'export {}'; // package.json exists and is git-free, yet no file filter was named
    expect(selectionUnproven({ argv: ['npm', 'run', 'test:unit', '--', '-t', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--testNamePattern', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--testNamePattern=package.json'], readFile: readAny })).toBe(true);
  });
  it('does not read the value of --workspace/--runner as a file filter, and bundles --changed selections', () => {
    const readAny = () => 'export {}';
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--workspace', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--runner', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--changed', 'a.test.mjs'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--changed=HEAD~1', 'a.test.mjs'], readFile: readAny })).toBe(true);
  });
  // Round 2: a readable filter is a substring filter, so it also selects every other file whose path contains it.
  describe('a readable filter that also selects other files', () => {
    const GIT = "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['rev-parse', 'HEAD']);\n";
    const mk = (files) => {
      const dir = mkdtempSync(join(tmpdir(), 'ngr-'));
      for (const [p, body] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), body); }
      return dir;
    };
    const unproven = (dir, ...args) => selectionUnproven({ argv: ['npx', 'vitest', 'run', ...args], cwd: dir });
    it('is unproven when a sibling path containing the filter spawns git', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/prefix-pure.test.mjs': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('matches case-insensitively like vitest', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/Prefix-PURE.test.mjs': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('is proven when every path containing the filter is git-free, and ignores node_modules and non-code files', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/prefix-pure.test.mjs': 'export {};\n', 'node_modules/x/pure.test.mjs': GIT, 'notes/pure.test.mjs.md': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(false); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    // Vitest also keeps a file whose path contains relative(root, filter), so a non-canonical spelling must still scan siblings.
    it('re-bases the filter on the root: absolute, ./, .// and x/../ spellings', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'x/keep.txt': '', 'nested/prefix-pure.test.mjs': GIT });
      try {
        for (const f of [join(dir, 'pure.test.mjs'), './pure.test.mjs', './/pure.test.mjs', '././pure.test.mjs', 'x/../pure.test.mjs', './x/../pure.test.mjs']) {
          expect(unproven(dir, f), f).toBe(true);
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('is unproven when an option moves the root or the project set (the filter is matched against another root)', () => {
      const dir = mk({ 'sub/pure.test.mjs': 'export {};\n', 'sub/n/prefix-pure.test.mjs': GIT });
      try {
        for (const opt of [['--dir', 'sub'], ['--root', 'sub'], ['-r', 'sub'], ['--dir=sub'], ['--root=sub'], ['--workspace', 'w.ts'], ['--project', 'p'], ['--config', 'v.ts'], ['-c', 'v.ts']]) {
          expect(unproven(dir, ...opt, 'sub/pure.test.mjs'), opt.join(' ')).toBe(true);
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('follows symlinked directories like the vitest glob, and ignores a dangling link', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'x/keep.txt': '' });
      const outside = mk({ 'prefix-pure.test.mjs': GIT });
      try {
        symlinkSync(outside, join(dir, 'x', 'mylink'));
        expect(unproven(dir, 'pure.test.mjs')).toBe(true); // the glob follows the link to a sibling this scan must see (and cannot read: outside the root)
        rmSync(join(dir, 'x', 'mylink'));
        symlinkSync(join(dir, 'nowhere'), join(dir, 'x', 'dangling.mjs'));
        expect(unproven(dir, 'pure.test.mjs')).toBe(false); // a dangling link selects nothing
      } finally { rmSync(dir, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
    });
    it('is unproven when a matching sibling cannot be read', () => {
      const listed = selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: (p) => { if (p === 'pure.test.mjs') return 'export {};'; throw new Error('EACCES'); }, listFiles: () => ['a/pure.test.mjs'] });
      expect(listed).toBe(true);
    });
    it('is unproven when the file listing fails', () => {
      const boom = () => { throw new Error('walk-too-large'); };
      expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: () => 'export {};', listFiles: boom })).toBe(true);
    });
    it('is unproven when two filters are given and only the second also selects a git-using sibling', () => {
      const dir = mk({ 'a.test.mjs': 'export {};\n', 'b.test.mjs': 'export {};\n', 'x/prefix-b.test.mjs': GIT });
      try { expect(unproven(dir, 'a.test.mjs', 'b.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  });
  it('still proves a named git-free file alongside a test-name option', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '-t', 'x', 'pure.test.mjs'], readFile: read })).toBe(false);
  });
});
