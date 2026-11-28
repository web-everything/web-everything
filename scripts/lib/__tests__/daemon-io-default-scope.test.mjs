// @vitest-environment node
// @repo-scanning-test scope=files
// Independent of the production regex/literal scanner: parse tracked source with TypeScript.
// Module-level over-approximation deliberately retains all exports of an effectful dependency
// component, including defaults hidden behind helpers, re-exports and returned lazy callbacks.
import { afterEach, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSoakClosure, soakScopeRun } from '../../conveyor/soak/soak-scope.mjs';
import { isDaemonSoakScopePath } from '../daemon-soak-scope.mjs';
import { SCAN_ROOT_ENV, scopedScanFiles } from '../repo-scan-tests.mjs';

const ROOT = process.env[SCAN_ROOT_ENV] || fileURLToPath(new URL('../../../', import.meta.url));
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const HARNESS = /(?:^|\/)(?:__tests__|__fixtures__|fixtures|node_modules|soak)(?:\/|$)|\.(?:test|spec)\./;
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(files) {
  const root = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'daemon-inventory-'));
  roots.push(root);
  for (const [path, source] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  return root;
}

function inventory(files) {
  const modules = new Map();
  const launchRoots = new Set();
  const reasons = [];
  const pkg = JSON.parse(files.get('package.json') || '{}');
  const targets = [...files.keys()].filter(path => SOURCE.test(path));
  const aliasTargets = value => typeof value === 'string' ? [value]
    : value && typeof value === 'object' ? Object.values(value).flatMap(aliasTargets) : [];
  const resolveModule = (from, specifier, node, sf) => {
    const fail = reason => {
      const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      throw Error(`${from}:${line + 1}:${character + 1} ${ts.SyntaxKind[node.kind]}: ${reason}`);
    };
    if (specifier.startsWith('#')) {
      const rule = pkg.imports?.[specifier];
      if (!rule) return fail(`unresolved repository alias ${specifier}`);
      return aliasTargets(rule).flatMap(target => resolveModule('package.json', target, node, sf));
    }
    if (!specifier.startsWith('.')) return [];
    const base = posix.normalize(posix.join(posix.dirname(from), specifier.split(/[?#]/)[0]));
    if (base.startsWith('../')) return []; // explicit outside-repository boundary
    const candidates = [base, ...['.mjs', '.js', '.cjs', '.ts', '.mts', '.tsx', '/index.mjs', '/index.js', '/index.ts'].map(suffix => base + suffix)];
    const found = candidates.filter(path => files.has(path));
    if (!found.length) return fail(`unresolved local dependency ${specifier}`);
    return found;
  };
  for (const [path, source] of files) {
    // Executables are conservative roots: one-shot status is never inferred from a filename.
    if (!HARNESS.test(path) && path.startsWith('scripts/') && source.startsWith('#!')) launchRoots.add(path);
    // Package commands, service definitions, installers and executable wrappers can launch code
    // without importing it. Discover their literal script targets, irrespective of directory.
    if (!HARNESS.test(path) && (path === 'package.json' || /\.(?:sh|plist)$|install|service|daemon/.test(path))) {
      for (const match of source.matchAll(/\b(?:[\w.-]+\/)*[\w-]+\.(?:mjs|cjs|js|ts|sh)\b/g)) {
        if (files.has(match[0]) && !HARNESS.test(match[0])) launchRoots.add(match[0]);
      }
    }
    if (!SOURCE.test(path)) continue;
    const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    const deps = new Set();
    let uncertain = false;
    let effect = false, exported = /\bmodule\.exports\b|\bexports\./.test(source);
    const external = new Set();
    const imports = [];
    const visit = node => {
      if (ts.isExportDeclaration(node) || ts.isExportAssignment(node)
        || node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) exported = true;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) imports.push([node.moduleSpecifier, node]);
      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        if (expr.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(expr) && expr.text === 'require')) {
          const argument = node.arguments[0];
          if (argument && (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument))) imports.push([argument, node]);
          else {
            // Sound fallback: every possible local source, not a hand-maintained allowlist.
            uncertain = true; effect = true;
            reasons.push(`${path}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} computed import/require: all repository source targets`);
          }
        }
        if (/\b(?:eval|Function|Reflect)\b/.test(expr.getText(sf))) {
          uncertain = true; effect = true;
          reasons.push(`${path}: reflective call: all repository source targets`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const [specifier, node] of imports) {
      const name = specifier.text;
      if (!name.startsWith('.') && !name.startsWith('#')) external.add(name);
    }
    // Builtin IO and third-party calls are effect boundaries, including calls hidden behind
    // default bindings. Pure Node utility packages do not read repository state.
    for (const name of external) {
      if (!/^(?:node:)?(?:path|url|util|assert(?:\/strict)?|events|string_decoder|buffer|querystring)$/.test(name)) effect = true;
      if (/^(?:node:)?child_process$/.test(name)) {
        uncertain = true;
        reasons.push(`${path}: process-launch boundary: all repository source targets`);
      }
    }
    modules.set(path, { deps, effect, exported, uncertain, imports, sf });
  }
  const reachable = new Set(), pending = [...launchRoots];
  while (pending.length) {
    const path = pending.pop();
    if (reachable.has(path)) continue;
    reachable.add(path);
    const module = modules.get(path);
    if (module?.sf.parseDiagnostics.length) {
      const problem = module.sf.parseDiagnostics[0];
      const { line, character } = module.sf.getLineAndCharacterOfPosition(problem.start);
      throw Error(`${path}:${line + 1}:${character + 1} Syntax: ${ts.flattenDiagnosticMessageText(problem.messageText, ' ')}`);
    }
    if (module?.uncertain) return { roots: [...launchRoots].sort(), reasons,
      candidates: targets.filter(target => modules.get(target)?.exported).sort() };
    for (const [specifier, node] of module?.imports || []) {
      resolveModule(path, specifier.text, node, module.sf).forEach(target => module.deps.add(target));
    }
    for (const dep of module?.deps || []) pending.push(dep);
  }
  const effectful = new Set([...modules].filter(([, module]) => module.effect).map(([path]) => path));
  // Fixed point, bounded by module count. An indirect call can only widen this component.
  for (let pass = 0; pass < modules.size; pass++) {
    let added = false;
    for (const [path, module] of modules) if (!effectful.has(path) && [...module.deps].some(dep => effectful.has(dep))) {
      effectful.add(path); added = true;
    }
    if (!added) break;
  }
  return { roots: [...launchRoots].sort(), reasons,
    candidates: [...reachable].filter(path => modules.get(path)?.exported && effectful.has(path)).sort() };
}

const SEED = [
  ['package.json', '{"type":"module"}'],
  ['vitest.soak.config.ts', 'export default {};'],
  ['scripts/conveyor/soak/red-green.mjs', "export const RUNTIME_PATHS = Object.freeze(['runtime/neutral.json']);"],
  ['scripts/worker.mjs', "#!/usr/bin/env node\nimport { io } from '../outside/barrel.mjs'; import { injected } from '../outside/injected.mjs'; io().read(); injected({ read: () => 'fixture' }).read();"],
  ['outside/barrel.mjs', "export { io } from './lazy.mjs';"],
  ['outside/lazy.mjs', "import { read } from './effect.mjs'; export function io({ reader = read } = {}) { return { read: () => reader() }; }"],
  ['outside/effect.mjs', "import { readFileSync } from 'node:fs'; export const read = () => readFileSync('fixture');"],
  ['outside/injected.mjs', 'export function injected({ read }) { return { read: () => read() }; }'],
  ['outside/unrelated.mjs', "import { readFileSync } from 'node:fs'; export const unused = () => readFileSync('x');"],
];

it('daemon-io-inventory-red-green: independent discovery catches a new transitive lazy/re-exported default', () => {
  const files = new Map(SEED), audit = inventory(files);
  expect(audit.roots).toEqual(['scripts/worker.mjs']);
  expect(audit.candidates).toEqual(['outside/barrel.mjs', 'outside/effect.mjs', 'outside/lazy.mjs']);
  const root = fixture(files);
  const check = closure => {
    const missing = audit.candidates.filter(path => !isDaemonSoakScopePath(path) && !closure.has(path));
    if (missing.length) throw Error(`uncovered daemon IO defaults: ${missing.join(', ')}`);
  };
  expect(() => check(new Set())).toThrow('outside/lazy.mjs');
  expect(() => check(computeSoakClosure({ root }))).not.toThrow();
  expect(computeSoakClosure({ root }).has('outside/unrelated.mjs')).toBe(false);
  expect(audit.candidates).not.toContain('outside/injected.mjs');
});

it('unresolved analysis fails with source, location, construct and reason', () => {
  const files = new Map(SEED);
  files.set('scripts/worker.mjs', "#!/usr/bin/env node\nexport * from '#missing';");
  expect(() => inventory(files)).toThrow(/scripts\/worker.mjs:2:1 ExportDeclaration: unresolved repository alias #missing/);
});

it('package launch configurations discover IO defaults outside scripts without a shebang', () => {
  const files = new Map(SEED);
  files.set('package.json', JSON.stringify({ type: 'module', scripts: { daemon: 'node outside/runner.mjs' } }));
  files.set('outside/runner.mjs', "import { readFileSync } from 'node:fs'; export const io = () => ({ read: () => readFileSync('fixture') });");
  const audit = inventory(files);
  expect(audit.roots).toContain('outside/runner.mjs');
  expect(audit.candidates).toContain('outside/runner.mjs');
  expect(computeSoakClosure({ root: fixture(files) }).has('outside/runner.mjs')).toBe(true);
});

it('computed imports conservatively include every repository target, including a lazy default', () => {
  const files = new Map(SEED);
  files.set('scripts/worker.mjs', '#!/usr/bin/env node\nimport(process.argv[2]);');
  const audit = inventory(files);
  expect(audit.reasons.join('\n')).toContain('computed import/require: all repository source targets');
  expect(audit.candidates).toContain('outside/lazy.mjs');
});

it('oversized launch evidence selects all shards with a named operator fallback', () => {
  const root = fixture(new Map(SEED));
  const diagnostic = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    expect(soakScopeRun({ root, changed: ['docs/unrelated.md'], limits: { bytes: 8 } })).toBe(true);
    expect(diagnostic.mock.calls.flat().join('')).toContain('daemon-analysis-byte-bound');
    expect(diagnostic.mock.calls.flat().join('')).toContain('running all shards; inspect scope evidence');
  } finally { diagnostic.mockRestore(); }
});

it('malformed launch configuration selects all shards with a named reason', () => {
  const files = new Map(SEED);
  files.set('package.json', '{malformed');
  const diagnostic = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    expect(soakScopeRun({ root: fixture(files), changed: ['docs/unrelated.md'] })).toBe(true);
    expect(diagnostic.mock.calls.flat().join('')).toContain('daemon-analysis-package-malformed');
  } finally { diagnostic.mockRestore(); }
});

it('current tracked daemon IO-default inventory is entirely inside the actual scope union', () => {
  // Read only tracked source bytes, then run scope against an isolated snapshot. No checkout
  // state, remote refs, host config, lane pool or launchd inspection enters the analysis.
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }).split('\0').filter(Boolean);
  const files = new Map(paths.filter(path => SOURCE.test(path) || /\.(?:json|sh|plist)$/.test(path))
    .map(path => [path, readFileSync(join(ROOT, path), 'utf8')]));
  // The harness is itself versioned evidence, not a daemon root.
  for (const path of paths.filter(path => path.startsWith('scripts/conveyor/soak/'))) files.set(path, readFileSync(join(ROOT, path), 'utf8'));
  const audit = inventory(files), closure = computeSoakClosure({ root: fixture(files) });
  console.info(`daemon roots (${audit.roots.length}):\n${audit.roots.join('\n')}`);
  const candidates = scopedScanFiles(audit.candidates);
  console.info(`daemon IO-default conservative inventory (${audit.candidates.length}):\n${audit.candidates.map(path => `${path} [${isDaemonSoakScopePath(path) ? 'legacy' : closure.has(path) ? 'derived' : 'MISSING'}]`).join('\n')}`);
  expect(candidates.filter(path => !isDaemonSoakScopePath(path) && !closure.has(path)), 'uncovered daemon IO defaults').toEqual([]);
}, 60_000);

it('the durable testing spec contains the daemon soak IO-default invariant', () => {
  expect(readFileSync(join(ROOT, 'docs/agent/testing/daemon-soak-io-defaults.md'), 'utf8')).toContain(
    'Every daemon-reachable exported IO default that reads gh, git or filesystem state must select all merge-group soak shards when changed alone, and every soak break child must execute with hermetic test defaults.');
});
