// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { scanUnrealpathedCliGuards } from '../check-standards-rules.mjs';

const scannedFixtures = new Set();
const scan = content => {
  scannedFixtures.add(content);
  return scanUnrealpathedCliGuards([{ file: 'scripts/example.mjs', content }]);
};
describe('CLI realpath standards rule', () => {
  it.each(['===', '==', '!==', '!='])('rejects unresolved comparisons in either order: %s', operator => {
    const url = 'pathToFileURL(resolve(process.argv[1])).href';
    expect(scan(`if (import.meta.url ${operator} ${url}) main();`)).toHaveLength(1);
    expect(scan(`const main = (${url}) ${operator} (import.meta.url);`)).toHaveLength(1);
    expect(scan(`if (import.meta.url\n ${operator} pathToFileURL( resolve( process.argv[1] ) ).href) main();`)).toHaveLength(1);
  });
  it('rejects fallback paths too', () => {
    expect(scan("if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '.')).href) main();")).toHaveLength(1);
  });
  it('accepts realpath guards and ignores comments and quoted examples', () => {
    expect(scan('if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();')).toEqual([]);
    const example = 'import.meta.url === pathToFileURL(resolve(process.argv[1])).href';
    expect(scan('// ' + example + '\nconst example = ' + JSON.stringify(example))).toEqual([]);
  });
  it('is wired to the standards changed-file scan', () => {
    const source = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(source).toContain('scanUnrealpathedCliGuards([{ file, content: content.toString(\'utf8\') }])');
    expect(source).toContain("{ kind: 'cli-realpath', file }");
  });
});

// All additional cases are source strings: no host paths, processes or checkout reads.
const U = 'import.meta.url', A = 'process.argv[1]', M = `fileURLToPath(${U})`;
const comparison = rhs => `${M} === ${rhs}`;
it('reports unresolved guards through named default process imports while preserving unknown bindings', () => {
  for (const mod of ['node:process', 'process']) {
    const binding = `import { default as process } from '${mod}';`;
    expect(scan(`${binding}\n${U} === pathToFileURL(resolve(${A})).href`))
      .toEqual([{ file: 'scripts/example.mjs', line: 2 }]);
    expect(scan(`${binding} ${comparison(`realpathSync(${A})`)}`)).toEqual([]);
    expect(scan(`${binding} function f(process) { return ${comparison(A)}; }`)).toEqual([]);
  }
  expect(scan(`import { default as proc } from 'node:process'; ${comparison('proc.argv[1]')}`)).toHaveLength(1);
  expect(scan(`import { default as process } from './process.mjs'; ${comparison(A)}`)).toEqual([]);
  expect(scan(`const process = require('node:process'); ${comparison(A)}`)).toEqual([]);
});
const E1 = {
  a: `${U} === pathToFileURL(resolve(${A})).href`,
  b: `${U} === pathToFileURL(${A}).href`,
  c: `${U} === pathToFileURL(path.resolve(${A})).href`,
  d: `pathToFileURL(${A}).href === ${U}`,
  e: comparison(A), f: comparison(`path.resolve(${A})`), g: `path.resolve(${A}) === ${M}`,
  h: `${U} === \`file://\${${A}}\``, i: `'file://' + ${A} === ${U}`,
  j: `${U} === new URL(${A}, 'file://').href`, k: `${U} == pathToFileURL(${A}).href`,
  l: `function f() { if (${U} !== pathToFileURL(${A}).href) return; }`,
  m: `${U}\n === pathToFileURL(\n path.resolve(${A})\n ).href`,
  n: `const entry = path.resolve(${A}); ${comparison('entry')}`,
  o: `const self = ${M}; self === ${A}`, p: `realpathSync(${M}) === path.resolve(${A})`,
  q: `${U} === pathToFileURL(${A}).href // realpathSync`,
  r: comparison('path.resolve(process.argv.at(1))'), s: comparison(`path.resolve(${A} ?? '')`),
  t: comparison(`path.normalize(${A})`), u: comparison(`path.join('/', ${A})`),
  v: comparison('process?.argv?.[1]'),
  w: `import { argv } from 'node:process'; ${comparison('argv[1]')}`,
  x: `const { argv: args } = process; ${comparison('args[1]')}`,
  y: `const [, entry] = process.argv; ${comparison('entry')}`,
  z: `const a = ${A}; const b = a; const c = b; ${comparison('c')}`,
  aa: `let entry = path.resolve(${A}); ${comparison('entry')}`,
  ab: `import { resolve as r } from 'node:path'; ${comparison(`r(${A})`)}`,
  ac: `${U} === \`file://\${path.resolve(${A})}\``,
  ad: `const entry = realpathSync(${A}); function f() { const entry = path.resolve(${A}); return ${comparison('entry')}; }`,
  ae: `let entry = path.resolve(${A}); function f() { let entry = ''; entry = 'other'; } ${comparison('entry')}`,
  af: `import path from 'node:path'; const { resolve: r } = path; ${comparison(`r(${A})`)}`,
};
const E2 = {
  a: `${U} === pathToFileURL(realpathSync(${A})).href`, b: comparison(`fs.realpathSync(${A})`),
  c: `fs.realpathSync(${M}) === fs.realpathSync(${A})`, d: comparison(`realpathSync.native(path.resolve(${A}))`),
  e: `const entry = realpathSync(${A}); ${U} === pathToFileURL(entry).href`,
  f: `${A} && ${U} === pathToFileURL(realpathSync(${A})).href`,
  g: `import { realpath } from 'node:fs/promises'; ${comparison(`await realpath(${A})`)}`,
  h: comparison(`await fs.promises.realpath(${A})`),
  i: `import { realpath } from 'node:fs/promises'; const pending = realpath(${A}); ${comparison('await pending')}`,
  j: `${U} === \`file://\${realpathSync(${A})}\``,
  k: `${U} === (${A} ? pathToFileURL(realpathSync(${A})).href : '')`,
  l: `const entry = path.resolve(${A}); function f() { const entry = realpathSync(${A}); return ${comparison('entry')}; }`,
  m: `import { promises as fs } from 'node:fs'; ${comparison(`await fs.realpath(${A})`)}`,
  n: `import { promises } from 'node:fs'; ${comparison(`await promises.realpath(${A})`)}`,
  o: comparison(`(realpathSync(${A}) ?? ${A})`), p: comparison(`((${A} && realpathSync(${A})) || ${A})`),
  q: `import fs from 'node:fs'; const { realpath } = fs.promises; ${comparison(`await realpath(${A})`)}`,
};
const E3 = {
  a: `// ${E1.b}\n/* ${E1.b} */`, b: `const s = ${JSON.stringify(E1.b)}; const t = \`${E1.b}\`;`,
  c: `${A} === '--help'`, d: `${U} === someOtherUrl`, e: 'if (import.meta.main) main();',
  f: `import { canonical } from './canonical.mjs'; ${comparison(`canonical(${A})`)}`,
  g: `const re = /${E1.b.replaceAll('.', '\\.').replaceAll('[', '\\[').replaceAll(']', '\\]')}/;`,
  h: `const entry = path.resolve(${A}); function f(entry) { return ${comparison('entry')}; }`,
  i: `let entry = path.resolve(${A}); entry = realpathSync(entry); ${comparison('entry')}`,
  j: `const a = b; const b = a; ${U} === a`,
  k: `const a = ${A}; const b = a; const c = b; const d = c; ${comparison('d')}`,
  l: `new URL('./other.mjs', ${U}).href === pathToFileURL(${A}).href`,
  m: comparison(`require.resolve(${A})`), n: `path.resolve(${M}, '..') === ${A}`,
  o: comparison('process.argv[2]'),
  p: `fs.realpath(${A}, (error, entry) => { if (${comparison('entry')}) main(); })`,
  q: `function normalize(p) { return realpathSync(p); } ${comparison(`normalize(${A})`)}`,
  r: `import { resolve } from './canonical-path.mjs'; ${comparison(`resolve(${A})`)}`,
  s: `import fs from 'node:fs'; function realpath(p) { return fs.realpathSync(p); } ${comparison(`realpath(${A})`)}`,
  t: `import fs from 'node:fs'; const realpath = promisify(fs.realpath); ${comparison(`await realpath(${A})`)}`,
  u: `import path from './paths.mjs'; ${comparison(`path.resolve(${A})`)}`,
  v: `const { promises } = promises; ${comparison(`promises.realpath(${A})`)}`,
};
const E5 = {
  a: `import { realpath } from 'node:fs/promises'; ${comparison(`realpath(${A})`)}`,
  b: `import { realpath } from 'node:fs/promises'; const entry = realpath(${A}); ${comparison('entry')}`,
  c: `import fs from 'node:fs'; ${comparison(`fs.realpath(${A}, () => {})`)}`,
  d: `import fs from 'node:fs'; ${comparison(`await fs.realpath(${A})`)}`,
  e: comparison(`realpathSync(root, ${A})`), f: comparison(`path.resolve(realpathSync(root), ${A})`),
  g: `${U} === pathToFileURL(${A}, realpathSync(${A})).href`,
  h: comparison(`(realpathSync(${A}), path.resolve(${A}))`),
  i: `const real = realpathSync(${A}); ${comparison(`path.resolve(${A})`)}`,
  j: comparison(`(flag ? realpathSync(${A}) : ${A})`),
  k: comparison(`((flag ? realpathSync(${A}) : '') || ${A})`),
  l: comparison(`((flag ? realpathSync(${A}) : null) ?? ${A})`),
  m: comparison(`((flag && realpathSync(${A})) || ${A})`),
  n: `import { promises as fs } from 'node:fs'; ${comparison(`fs.realpath(${A})`)}`,
  o: `import fs from 'node:fs'; const { realpath } = fs.promises; ${comparison(`realpath(${A})`)}`,
};
for (const [name, rows, count] of [
  ['E1 every equivalent unresolved entry comparison is reported', E1, 1],
  ['E2 resolved entry comparisons stay clean', E2, 0],
  ['E3 unrelated code is not reported', E3, 0],
  ['E5 realpath that does not supply the compared path still reports', E5, 1],
]) {
  it(name, () => {
    const results = Object.entries(rows).map(([id, source]) => [id, scan(source).length]);
    expect(results.filter(([, actual]) => actual !== count), JSON.stringify(results)).toEqual([]);
  });
}
it('E4 mixed files report only the unresolved comparison', () => {
  expect(scan(`import { realpathSync } from 'node:fs';\n${E2.a}\n\n${E1.b}`))
    .toEqual([{ file: 'scripts/example.mjs', line: 4 }]);
});

// Mutate the pure function in memory, so neither checkout files nor host state are fixtures.
const requireFixture = createRequire(import.meta.url);
const ruleSource = scanUnrealpathedCliGuards.toString();
const mutate = (from, to) => {
  expect(ruleSource).toContain(from);
  return new Function('requireCjs', `return (${ruleSource.replace(from, to)});`)(requireFixture);
};
const E4 = `import { realpathSync } from 'node:fs';\n${E2.a}\n\n${E1.b}`;
const groups = { E1, E2, E3, E4: { mixed: E4 }, E5 };
const mutations = [
  ['M2 any realpath text', "if (!/\\.[cm]?js$/.test(file)) continue;", "if (!/\\.[cm]?js$/.test(file) || content.includes('realpathSync')) continue;", { E1: ['p', 'q', 'ad'], E4: ['mixed'] }],
  ['M3 module realpath clears comparison', "const left = origin(node.left), right = origin(node.right)", "if (node.left.getText(tree).startsWith('realpathSync(')) return; const left = origin(node.left), right = origin(node.right)", { E1: ['p'] }],
  ['M4 left module only', " || (right.includes('module') && unresolved(left))", '', { E1: ['d', 'g', 'i'] }],
  ['M5 no name following', "if (!b.init ||", "if (true || !b.init ||", { E1: ['n', 'o', 'z', 'aa'] }],
  ['M6 strict equality only', '[K.EqualsEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken]', '[K.EqualsEqualsEqualsToken]', { E1: ['k', 'l'] }],
  ['M7 source text pass', 'visit(tree);', "visit(tree); if (content.replaceAll(String.fromCharCode(92), '').includes('import.meta.url === pathToFileURL(process.argv[1]).href')) findings.push({file, line: 1});", { E3: ['a', 'b', 'g'] }],
  ['M8 unknown helper transparent', "if (!fn) return ['other'];", 'if (!fn) return raw(origin(args[0], depth));', { E3: ['f', 'q', 'r', 's', 't', 'u'] }],
  ['M9 realpath transparent', "if (['realpath', 'realpathSync'].includes(name)) {", "if (['realpath', 'realpathSync'].includes(name)) { return raw(first);", { E2: ['a', 'b', 'c', 'd', 'e', 'f'], E4: ['mixed'] }],
  ['M10 all realpaths complete', "!first.includes(x) || x === 'script-pending' || callback || (name === 'realpath' && fn.mod === 'fs') ? 'script-raw' : name === 'realpathSync' ? 'script-real' : 'script-pending'", "'script-real'", { E5: ['a', 'b', 'c', 'd', 'e', 'n', 'o'] }],
  ['M11 ignore lexical scope', 'scope.names.set(name.text,', 'root.names.has(name.text) || root.names.set(name.text,', { E1: ['ad'], E2: ['l'], E3: ['h'] }],
  ['M12 reassigned let follows initializer', "(b.kind === 'let' && b.written)", 'false', { E3: ['i'] }],
  ['M13 two names', 'if (depth >= 3)', 'if (depth >= 2)', { E1: ['z'] }],
  ['M13 four names', 'if (depth >= 3)', 'if (depth >= 4)', { E3: ['k'] }],
  ['M14 resolve first argument', 'origin(args.at(-1), depth)', 'origin(args[0], depth)', { E3: ['n'], E5: ['f'] }],
  ['M15 writes ignore lexical scope', 'if (b) b.written = true;', 'if (b) { for (let scope = scopes.get(node); scope; scope = scope.parent) { const other = scope.names.get(node.text); if (other) other.written = true; } }', { E1: ['ae'] }],
  ['M16 only other permits fallback', "left.includes('other') ? right : []", "left.length === 1 && left.includes('other') ? right : []", { E5: ['k', 'l', 'm'] }],
  ['M17 and only right', "union(right, left.includes('other') ? ['other'] : [])", 'right', { E5: ['m'] }],
  ['M18 always fallback', "left.includes('other') ? right : []", 'right', { E2: ['o', 'p'] }],
  ['M19 ignore callee binding', 'if (!b) return', 'if (true) return', { E3: ['q', 'r', 's', 'u'] }],
  ['M20 promises import means fs', "b.imported) ??", "b.imported === 'promises' ? '*' : b.imported) ??", { E2: ['m', 'n'] }],
  ['M21 bound callees unknown', 'if (depth === 3) return null;', 'if (b) return null;', { E1: ['ab', 'af'], E5: ['n', 'o'] }],
];
for (const [name, from, to, affected] of mutations) it(`${name} breaks its pinned rows`, () => {
  const scanner = mutate(from, to);
  const survivors = Object.entries(affected).flatMap(([group, ids]) => ids.filter(id => {
    const findings = scanner([{ file: 'scripts/example.mjs', content: groups[group][id] }]);
    return findings.length === (['E2', 'E3'].includes(group) ? 0 : 1);
  }).map(id => `${group}.${id}`));
  expect(survivors).toEqual([]);
});

// Frozen f03242db reference, independent of the production classifier.
const baseScanner = new Function('requireCjs', `return (${"function scanUnrealpathedCliGuards(docs) {\n  const ts = requireCjs('typescript');\n  const findings = [];\n  for (const { file, content } of docs) {\n    if (!/\\.[cm]?js$/.test(file)) continue;\n    const tree = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);\n    const unwrap = node => ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;\n    const text = node => unwrap(node).getText(tree).replace(/\\s/g, '');\n    const isArgvUrl = node => /^pathToFileURL\\(resolve\\(process\\.argv\\[1\\](?:\\|\\|(?:''|\"\"|'\\.'|\"\\.\"))?\\)\\)\\.href$/.test(text(node));\n    const visit = node => {\n      if (ts.isBinaryExpression(node)\n        && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,\n          ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(node.operatorToken.kind)\n        && ((text(node.left) === 'import.meta.url' && isArgvUrl(node.right))\n          || (text(node.right) === 'import.meta.url' && isArgvUrl(node.left)))) {\n        findings.push({ file, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 });\n      }\n      ts.forEachChild(node, visit);\n    };\n    visit(tree);\n  }\n  return findings;\n}\n\n"});`)(requireFixture);

it('M1 base matcher breaks every formerly missed row', () => {
  const scanner = baseScanner;
  for (const [group, rows] of [['E1', E1], ['E4', { mixed: E4 }], ['E5', E5]]) {
    for (const [id, content] of Object.entries(rows)) {
      expect(scanner([{ file: 'scripts/example.mjs', content }]).length, `${group}.${id}`).toBe(group === 'E1' && id === 'a' ? 1 : 0);
    }
  }
});

it.each([
  ['pathname', `new URL(${U}).pathname === ${A}`],
  ['toString', `${M}.toString() === ${A}`],
  ['String', comparison(`String(${A})`)],
  ['empty concatenation', comparison(`'' + ${A}`)],
  ['imported process', `import process from 'node:process'; ${comparison(A)}`],
  ['argv alias', `const args = process.argv; ${comparison('args.at(1)')}`],
  ['pending transparent wrapper', comparison(`String(realpath(${A}))`)],
])('reports transparent source: %s', (_, content) => expect(scan(content)).toHaveLength(1));
it.each([
  ['unsupported destructure', `const { length } = ${A}; ${comparison('length')}`],
  ['hoisted var', `const entry = ${A}; function f() { if (flag) { var entry; } return ${comparison('entry')}; }`],
  ['catch shadows', `const entry = ${A}; try {} catch (entry) { ${comparison('entry')}; }`],
  ['class shadows', `const entry = ${A}; { class entry {} ${comparison('entry')}; }`],
  ['plain callee alias', `const r = path.resolve; ${comparison(`r(${A})`)}`],
  ['require result', `const path = require('node:path'); ${comparison(`path.resolve(${A})`)}`],
  ['import meta resolve', comparison(`import.meta.resolve(${A})`)],
  ['Promise resolve', comparison(`Promise.resolve(${A})`)],
  ['script without module', `${A} === path.resolve(${A})`],
  ['known options with fallback', comparison(`(realpathSync(${A}, { encoding: 'utf8' }) || ${A})`)],
])('stays clean: %s', (_, content) => expect(scan(content)).toEqual([]));
it.each([
  ['compound', 'entry += other'], ['increment', 'entry++'], ['decrement', '--entry'],
  ['array assignment', '[entry] = other'], ['object assignment', '({ entry } = other)'],
  ['loop', 'for (entry of others) {}'],
])('does not follow let after %s write', (_, write) => {
  expect(scan(`let entry = ${A}; ${write}; ${comparison('entry')}`)).toEqual([]);
});

const G = `${U} === pathToFileURL(resolve(${A})).href`;
const F1 = Object.fromEntries(Object.entries({
  a: "import path from 'node:path'; const resolve = path.resolve;",
  b: "import url from 'node:url'; const pathToFileURL = url.pathToFileURL; import { resolve } from 'node:path';",
  c: "const { resolve } = require('node:path'); const { pathToFileURL } = require('node:url');",
  d: "const process = require('node:process');",
  e: "import { default as process } from 'node:process';",
  f: "import { createRequire } from 'node:module'; const process = createRequire(import.meta.url)('node:process');",
  g: 'const process = globalThis.process;',
  h: 'var process = globalThis.process;',
  i: 'function resolve(p) { return p; }',
}).map(([id, prefix]) => [id, `${prefix} ${G}`]));
F1.j = `pathToFileURL(resolve(${A})).href === ${U}`;
F1.k = `${U} === pathToFileURL(resolve(${A} || '')).href`;
const F2 = `import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url'; ${G}`;
const floorMisses = scanner => Object.entries(F1).filter(([, content]) =>
  scanner([{ file: 'scripts/example.mjs', content }]).length !== 1).map(([id]) => id);
it('F1 base-form guards are reported under every binding', () => {
  Object.values(F1).forEach(scan);
  expect(floorMisses(scanUnrealpathedCliGuards), 'missed F1 row ids').toEqual([]);
});
it('F2 floor and classifier hits count once', () => {
  expect(scan(F2)).toEqual([{ file: 'scripts/example.mjs', line: 1 }]);
});
const belowBase = (scanner, fixtures) => [...fixtures].flatMap(content => {
  const docs = [{ file: 'scripts/example.mjs', content }];
  const actual = scanner(docs).map(hit => hit.line);
  return baseScanner(docs).filter(hit => !actual.includes(hit.line)).map(hit => ({ content, line: hit.line }));
});
it('F3 never below base', () => {
  // Earlier cases register their source strings, including inline and parameterized fixtures.
  const fixtures = new Set([...scannedFixtures, ...Object.values(E1), ...Object.values(E2),
    ...Object.values(E3), E4, ...Object.values(E5), ...Object.values(F1), F2]);
  expect(belowBase(scanUnrealpathedCliGuards, fixtures)).toEqual([]);
});
it('M22 removing the floor breaks F1 and F3', () => {
  const scanner = mutate('basePredicate(node) || ', '');
  // Rows j/k are also classifier hits; the binding regressions a–i expose the removed floor.
  expect(floorMisses(scanner)).toEqual(['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i']);
  expect(belowBase(scanner, Object.values(F1)).length).toBeGreaterThan(0);
});
it('M23 reporting floor and classifier separately breaks F2', () => {
  const scanner = mutate('const left = origin(node.left)',
    'if (basePredicate(node)) findings.push({ file, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 }); const left = origin(node.left)');
  expect(scanner([{ file: 'scripts/example.mjs', content: F2 }])).toHaveLength(2);
});
