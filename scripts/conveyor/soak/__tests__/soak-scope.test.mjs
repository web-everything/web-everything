// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { computeSoakClosure, soakScopeRun } from '../soak-scope.mjs';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(THIS_FILE), '../../../..');
const CLI = join(ROOT, 'scripts/conveyor/soak/soak-scope.mjs');
const CI_YML = join(ROOT, '.github/workflows/ci.yml');
// Built by join, never one quoted literal: this file sits inside the soak seed, so a quoted
// repo path here would put RED_TEAM in the closure by the literal scan alone (#6573 review).
const RED_TEAM = ['scripts', 'lib', 'review-red-team-on-skip.mjs'].join('/');
// Same rule: each runtime file is joined from parts so this file never names it whole.
const RUNTIME_FILES = [
  ['schemas', 'worker-result.v1.json'].join('/'),
  ['package', 'json'].join('.'),
  ['package-lock', 'json'].join('.'),
  ['', 'gitignore'].join('.'),
  ['docs', 'agent', 'reviewer-expectations.md'].join('/'),
  ['src', '_data', 'backlog.js'].join('/'),
];
const temporaryRoots = [];

it('soak scope exemption admits reviewed commands and refuses two count-preserving raw pushes', () => {
  const file = 'scripts/conveyor/soak/soak-scope.mjs';
  const entry = JSON.parse(readFileSync(join(ROOT, 'scripts/push-gate-allowlist.json'), 'utf8')).entries[file];
  const source = readFileSync(CLI, 'utf8');
  expect(entry.sites).toBe(2);
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
  const pushes = source.replace("['merge-base', '--all', base, head]", "['push', base, head]")
    .replace("['archive', '--format=tar', mergeBase]", "['push', mergeBase]");
  expect(pushes).not.toBe(source);
  expect(findRawPushes(pushes, file)).toHaveLength(entry.sites);
  expect(() => findRawPushes(pushes, file, entry.commands)).toThrow(/command.*not pinned/);
});

describe('real contribution diff and base-tree coverage', () => {
  function realDiff(change) {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', "#!/usr/bin/env node\nimport '../outside/io.mjs';");
    writeFixture(root, 'outside/io.mjs', "import { readFileSync } from 'node:fs'; export const io = () => ({ read: () => readFileSync('fixture') });");
    const env = {
      PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: root, TMPDIR: root,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    };
    const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024 }).trim();
    git(['init', '-q']); git(['add', '-A']); git(['commit', '-qm', 'base']);
    const base = git(['rev-parse', 'HEAD']);
    if (change === 'review-job') {
      writeFixture(root, 'scripts/operations/review-job.mjs', '// audited IO default contribution');
    } else if (change === 'unrelated') writeFixture(root, 'docs/unrelated.md', 'text');
    else {
      // Remove the final importer as well as the module: head-only closure cannot catch it.
      writeFixture(root, 'scripts/worker.mjs', '#!/usr/bin/env node\nexport const stopped = true;');
      if (change === 'moved') writeFixture(root, 'elsewhere/io.mjs', readFileSync(join(root, 'outside/io.mjs'), 'utf8'));
      rmSync(join(root, 'outside/io.mjs'));
    }
    git(['add', '-A']); git(['commit', '-qm', change]);
    const head = git(['rev-parse', 'HEAD']);
    // Use the real CLI source and real workflow text; copy after committing so it is not
    // part of the contribution. Every Git operation stays inside this isolated fixture.
    writeFixture(root, 'scripts/conveyor/soak/soak-scope.mjs', readFileSync(CLI, 'utf8'));
    if (change === 'deleted' || change === 'moved') {
      expect(computeSoakClosure({ root }).has('outside/io.mjs')).toBe(false);
      const baseOnly = spawnSync(process.execPath, ['scripts/conveyor/soak/soak-scope.mjs', `--base=${base}`, `--head=${head}`], {
        cwd: root, env, input: 'outside/io.mjs\n', encoding: 'utf8', timeout: 25_000, maxBuffer: 1024 * 1024,
      });
      expect(baseOnly.error).toBeUndefined();
      expect(baseOnly.status, baseOnly.stderr).toBe(0);
      expect(baseOnly.stdout.trim()).toBe('run=true');
    }
    const step = yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'].steps.find(step => step.id === 'scope');
    const output = join(root, 'output');
    const shell = step.run.replace(/\$\{\{\s*github.event_name\s*\}\}/g, 'merge_group');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', shell], {
      cwd: root, env: { ...env, BASE_SHA: '', HEAD_SHA: '', MQ_BASE_SHA: base, MQ_HEAD_SHA: head, GITHUB_OUTPUT: output },
      encoding: 'utf8', timeout: 25_000, maxBuffer: 2 * 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const selected = readFileSync(output, 'utf8').trim();
    console.info(`real-diff ${change}: exit=${result.status} ${selected.replaceAll('\n', ' ')}`);
    return selected;
  }
  it('review-job-pattern-red-green: actual workflow selects all shards for a review-job-only diff', () => {
    expect(realDiff('review-job')).toBe('run=true\nshards=[1,2,3,4,5,6,7,8]');
  });
  it('deleted-last-import-selects-all', () => {
    expect(realDiff('deleted')).toBe('run=true\nshards=[1,2,3,4,5,6,7,8]');
  });
  it('moved-last-import-selects-all', () => {
    expect(realDiff('moved')).toBe('run=true\nshards=[1,2,3,4,5,6,7,8]');
  });
  it('unrelated modules keep merge-group shard 1 only', () => {
    expect(realDiff('unrelated')).toBe('run=false\nshards=[1]');
  });
});

function fixtureRoot() {
  const root = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'soak-scope-'));
  temporaryRoots.push(root);
  return root;
}

function writeFixture(root, path, source) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source);
}

// The minimal soak tree: its config plus the runtime copy list (red-green.mjs#RUNTIME_PATHS).
function soakFixture(root, runtimePaths = ['runtime/neutral.json']) {
  writeFixture(root, 'vitest.soak.config.ts', 'export default {};\n');
  writeFixture(root, 'scripts/conveyor/soak/red-green.mjs',
    `export const RUNTIME_PATHS = Object.freeze(${JSON.stringify(runtimePaths)});\n`);
}

function runCli(input, root = ROOT) {
  return spawnSync(process.execPath, [CLI], {
    cwd: ROOT,
    env: { ...process.env, SOAK_SCOPE_ROOT: root },
    input,
    encoding: 'utf8',
    timeout: 25_000,
    maxBuffer: 1024 * 1024,
  });
}

function expectCliOutput(result, output) {
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe(output);
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('soak scope', () => {
  it.each([
    "import { spawnSync } from 'node:child_process'; spawnSync('fixture', []);",
    'export const value = globalThis.fixture;',
    'export const value = Reflect.get({}, "fixture");',
    'export const value = new Proxy({}, {});',
    'export const value = Function.prototype;',
    "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); require('node:fs');",
    '// import(computed) and require(computed) are documentation\nexport const value = 1;',
    'export const example = `require(process.argv[1]);`;',
    "export const text = 'continued\\\r\nline';",
  ])('ordinary IO and language tokens preserve unrelated-source narrowing: %s', source => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source}`);
    writeFixture(root, 'outside/unrelated.mjs', 'export const unrelated = true;');
    expect(soakScopeRun({ root, changed: ['outside/unrelated.mjs'] })).toBe(false);
  });

  it.each(['import(target)', 'require(target)', 'import(`./${target}.mjs`)', 'createRequire(target)', "import '#missing'",
    'createRequire(import.meta.url)(target)',
    'const load = createRequire(import.meta.url); load(target)',
    'const text = `value ${import(target)}`',
    "const before = /'/; import(target); const after = /'/;",
    'eval(source)',
    'Function(source)',
    'Reflect.apply(require, null, [target])',
    "globalThis['require'](target)",
    'new Proxy(require, {})(target)',
    'const require = createRequire(import.meta.url); const load = require; load(target)',
    "const load = createRequire(import.meta.url); load('#missing')",
    "const load = createRequire(import.meta.url); load('\\x23missing')",
    "import '\\x23missing'",
    'Function.call(null, source)',
    'globalThis[loaders[key]](target)',
  ])(
    'genuinely computed loaders retain every possible repository target: %s', source => {
      const root = fixtureRoot();
      soakFixture(root);
      writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
      writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source};`);
      writeFixture(root, 'outside/possible.mjs', 'export const possible = true;');
      expect(soakScopeRun({ root, changed: ['outside/possible.mjs'] })).toBe(true);
    });

  it.each([
    ['node module alias', "import { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url); load(target);"],
    ['legacy module alias', 'import { createRequire as makeRequire } from "module"; let load = makeRequire(import.meta.url); load(target);'],
    ['node module namespace loader', "import * as module from 'node:module'; const load = module.createRequire(import.meta.url); load(target);"],
    ['node module default loader', "import module from 'node:module'; const load = module.createRequire(import.meta.url); load(target);"],
    ['legacy module default loader', "import module from 'module'; const load = module.createRequire(import.meta.url); load(target);"],
    ['default alongside named factory loader', "import module, { createRequire as makeRequire } from 'node:module'; const load = module.createRequire(import.meta.url); load(target);"],
    ['named factory alongside default loader', "import module, { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url); load(target);"],
    ['default alongside namespace loader', "import module, * as namespace from 'node:module'; const load = module.createRequire(import.meta.url); load(target);"],
    ['namespace alongside default loader', "import module, * as namespace from 'node:module'; const load = namespace.createRequire(import.meta.url); load(target);"],
    ['spaced dollar default loader', "import $module from 'node:module'; const $load = $module . createRequire(import.meta.url); $load(target);"],
    ['legacy module namespace loader', "import * as module from 'module'; let load = module.createRequire(import.meta.url); load(target);"],
    ['spaced dollar namespace loader', "import * as $module from 'node:module'; const $load = $module . createRequire(import.meta.url); $load(target);"],
    ['namespace chained factory call', "import * as module from 'node:module'; module.createRequire(import.meta.url)(target);"],
    ['namespace computed factory argument', "import * as module from 'node:module'; module.createRequire(target);"],
    ['commented multiline import', "import { builtinModules, createRequire /* factory */ as\n makeRequire } from /* builtin */ 'node:module'; const load = makeRequire(import.meta.url); load(target);"],
    ['dollar factory and loader names', "import { createRequire as $makeRequire } from 'node:module'; const $load = $makeRequire(import.meta.url); $load(target);"],
    ['reflected dollar loader name', "import { createRequire as makeRequire } from 'node:module'; const load$ = makeRequire(import.meta.url); Reflect.apply(load$, null, [target]);"],
    ['chained factory call', "import { createRequire as makeRequire } from 'node:module'; makeRequire(import.meta.url)(target);"],
    ['computed factory argument', "import { createRequire as makeRequire } from 'node:module'; makeRequire(target);"],
    ['factory passed indirectly', "import { createRequire as makeRequire } from 'node:module'; const factory = makeRequire; factory(import.meta.url)(target);"],
    ['reflected loader', "import { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url); Reflect.apply(load, null, [target]);"],
    ['unresolved loader alias', "import { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url); load('#missing');"],
  ])('aliased createRequire selects the full soak for an unrelated possible target: %s', (_name, source) => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source}`);
    writeFixture(root, 'outside/possible.mjs', 'export const possible = true;');
    expect(soakScopeRun({ root, changed: ['outside/possible.mjs'] })).toBe(true);
  });

  it.each([
    "import { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url); load('node:fs');",
    "import { createRequire as makeRequire } from 'module'; export const value = 1;",
    "import * as module from 'node:module'; const load = module.createRequire(import.meta.url); load('node:fs');",
    "import * as module from 'module'; const load = module . createRequire(import.meta.url);",
    "import module from 'node:module'; const load = module.createRequire(import.meta.url); load('node:fs');",
    "import module from 'module'; const load = module . createRequire(import.meta.url);",
  ])('literal or unused aliased createRequire preserves unrelated-source narrowing: %s', source => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source}`);
    writeFixture(root, 'outside/unrelated.mjs', 'export const unrelated = true;');
    expect(soakScopeRun({ root, changed: ['outside/unrelated.mjs'] })).toBe(false);
  });

  it.each([
    ['require', '', 'require'],
    ['createRequire loader', "import { createRequire } from 'node:module'; const load = createRequire(import.meta.url);", 'load'],
    ['aliased factory loader', "import { createRequire as makeRequire } from 'node:module'; const load = makeRequire(import.meta.url);", 'load'],
    ['namespace factory loader', "import * as module from 'node:module'; const load = module.createRequire(import.meta.url);", 'load'],
    ['default factory loader', "import module from 'node:module'; const load = module.createRequire(import.meta.url);", 'load'],
    ['dollar loader', "import { createRequire as $makeRequire } from 'node:module'; const $load$ = $makeRequire(import.meta.url);", '$load$'],
    ['createRequire factory', "import { createRequire } from 'node:module';", 'createRequire'],
    ['aliased factory', "import { createRequire as makeRequire } from 'node:module';", 'makeRequire'],
    ['namespace factory', "import * as module from 'node:module';", 'module.createRequire'],
    ['default factory', "import module from 'node:module';", 'module.createRequire'],
  ].flatMap(([name, setup, loader]) => [
    [name, 'call', `${setup} ${loader}.call(null, target);`],
    [name, 'apply', `${setup} ${loader}.apply(null, [target]);`],
    [name, 'bind', `${setup} ${loader}.bind(null)(target);`],
  ]))('loader invocation methods select the full soak for an unrelated possible target: %s.%s', (_name, _method, source) => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source}`);
    writeFixture(root, 'outside/possible.mjs', 'export const possible = true;');
    expect(soakScopeRun({ root, changed: ['outside/possible.mjs'] })).toBe(true);
  });

  it.each(['call', 'apply', 'bind'])('loader method reads and ordinary function %s calls preserve unrelated-source narrowing', method => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, ['package', 'json'].join('.'), '{"type":"module"}');
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
export const method = load.${method};
function ordinary() {}
ordinary.${method}(null, 'value');
`);
    writeFixture(root, 'outside/unrelated.mjs', 'export const unrelated = true;');
    expect(soakScopeRun({ root, changed: ['outside/unrelated.mjs'] })).toBe(false);
  });

  it('nested template analysis has a named depth bound that selects all shards', () => {
    const root = fixtureRoot();
    soakFixture(root);
    let expression = 'value';
    for (let depth = 0; depth < 66; depth++) expression = '`value ${' + expression + '}`';
    writeFixture(root, 'scripts/worker.mjs', `#!/usr/bin/env node\nexport const value = ${expression};`);
    const result = spawnSync(process.execPath, [CLI], {
      cwd: root, env: { HOME: root, TMPDIR: root, SOAK_SCOPE_ROOT: root },
      input: 'docs/unrelated.md\n', encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
    });
    expectCliOutput(result, 'run=true');
    expect(result.stderr).toContain('daemon-analysis-lexical-depth-bound');
    expect(result.stderr).toContain('scripts/worker.mjs:2');
    expect(result.stderr).toContain('running all shards; inspect scope evidence');
  });

  it('reports the actual review-job legacy and derived selection mechanisms', () => {
    const path = ['scripts', 'operations', 'review-job.mjs'].join('/');
    const closure = computeSoakClosure({ root: ROOT });
    const pattern = /grep -E '([^']+)'/.exec(yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'].steps.find(step => step.id === 'scope').run)[1];
    console.info(`review-job-only: legacy=${new RegExp(pattern).test(path)} derived=${closure.has(path)}`);
    expect(closure.has(path)).toBe(true);
  });
  it('does not name the red-team helper as one literal, so the real-repo cases test import following', () => {
    const source = readFileSync(THIS_FILE, 'utf8');
    for (const path of [RED_TEAM, ...RUNTIME_FILES]) {
      expect(source.includes(`'${path}'`) || source.includes(`"${path}"`) || source.includes(`\`${path}\``), path).toBe(false);
    }
  });

  it('includes the real red-team helper reached by the red-team-skip soak case', () => {
    const closure = computeSoakClosure({ root: ROOT });
    expect(closure).toBeInstanceOf(Set);
    expect(closure.has(RED_TEAM)).toBe(true);
    expect(closure.has('scripts/conveyor/soak/breaks/red-team-skip-never-settles.soak.test.mjs')).toBe(true);
    expect(closure.has('vitest.soak.config.ts')).toBe(true);
    // The soak config's own dependencies (dotted `./vitest.shared`, setupFiles/globalSetup literals).
    for (const path of ['vitest.shared.ts', 'vitest.setup.ts', 'vitest.globalSetup.mjs',
      ['scripts', 'lib', 'test-tmp-root.mjs'].join('/')]) {
      expect(closure.has(path), path).toBe(true);
    }
    // Files the soak world copies by name outside scripts/ (sim/world.mjs#buildWeTemplate) — the
    // schema is read at import time by scripts/operations/worker-result.mjs (#6573 red team).
    for (const path of RUNTIME_FILES) expect(closure.has(path), path).toBe(true);
  }, 25_000);

  it.each(RUNTIME_FILES.map((path) => [path]))('CLI selects the soak for the runtime file %s', (path) => {
    expectCliOutput(runCli(`${path}\n`), 'run=true');
  }, 30_000);

  it.each([
    ['backlog/123-x.md', false],
    [RED_TEAM, true],
  ])('soakScopeRun selects %s: %s', (path, expected) => {
    expect(soakScopeRun({ root: ROOT, changed: [path] })).toBe(expected);
  }, 25_000);

  it.each([
    ['backlog/1-x.md\n', 'run=false'],
    [`${RED_TEAM}\n`, 'run=true'],
  ])('CLI scopes stdin %j to %s', (input, expected) => {
    expectCliOutput(runCli(input), expected);
  }, 30_000);

  it('CLI fails closed with run=true and exit 0 for a nonexistent root', () => {
    const root = fixtureRoot();
    // A missing child of our fresh fixture cannot depend on host permissions or files.
    expectCliOutput(runCli('backlog/1-x.md\n', join(root, 'nonexistent')), 'run=true');
  }, 30_000);

  it('computes the real repository closure in less than 20 seconds', () => {
    const start = performance.now();
    const closure = computeSoakClosure({ root: ROOT });
    const elapsed = performance.now() - start;
    expect(closure).toBeInstanceOf(Set);
    expect(closure.has(RED_TEAM)).toBe(true);
    expect(elapsed).toBeLessThan(20_000);
  }, 25_000);

  it('follows a fixture a → b → c import chain without including unrelated d', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'vitest.soak.config.ts',
      "export default { test: { include: ['scripts/conveyor/soak/**/*.soak.test.mjs'] } };\n");
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/b.mjs';\n");
    // Dependencies live outside soak/: otherwise the directory seed alone would pass.
    writeFixture(root, 'fixture/b.mjs', "import './c.mjs';\n");
    writeFixture(root, 'fixture/c.mjs', 'export const c = true;\n');
    writeFixture(root, 'fixture/d.mjs', 'export const d = true;\n');
    writeFixture(root, 'scripts/conveyor/soak/support.txt', 'also a scope seed\n');

    const closure = computeSoakClosure({ root });
    expect(closure).toBeInstanceOf(Set);
    expect(closure.has('scripts/conveyor/soak/a.soak.test.mjs')).toBe(true);
    expect(closure.has('scripts/conveyor/soak/support.txt')).toBe(true);
    expect(closure.has('vitest.soak.config.ts')).toBe(true);
    expect(closure.has('fixture/b.mjs')).toBe(true);
    expect(closure.has('fixture/c.mjs')).toBe(true);
    expect(closure.has('fixture/d.mjs')).toBe(false);
  });
  it('follows literal repo-path spawn/read targets and their imports', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs',
      "spawnSync('node', ['scripts/tools-lit/runner.mjs']);\n");
    writeFixture(root, 'scripts/tools-lit/runner.mjs', "import './helper.mjs';\n");
    writeFixture(root, 'scripts/tools-lit/helper.mjs', 'export const h = 1;\n');
    writeFixture(root, 'scripts/tools-lit/other.mjs', 'export const o = 1;\n');

    const closure = computeSoakClosure({ root });
    expect(closure.has('scripts/tools-lit/runner.mjs')).toBe(true);
    expect(closure.has('scripts/tools-lit/helper.mjs')).toBe(true);
    expect(closure.has('scripts/tools-lit/other.mjs')).toBe(false);
  });

  // Every valid static/dynamic import spelling must reach a dependency outside the legacy scope.
  it.each([
    ['side-effect import without whitespace (single quote)', "import'../../../fixture/dep.mjs';"],
    ['side-effect import without whitespace (double quote)', 'import"../../../fixture/dep.mjs";'],
    ['side-effect import with a newline', "import\n  '../../../fixture/dep.mjs';"],
    ['named import without whitespace', "import{x}from'../../../fixture/dep.mjs';"],
    ['default import across lines', "import x\nfrom\n'../../../fixture/dep.mjs';"],
    ['re-export star without whitespace', "export*from'../../../fixture/dep.mjs';"],
    ['re-export named', "export { x } from \"../../../fixture/dep.mjs\";"],
    ['dynamic import', "await import('../../../fixture/dep.mjs');"],
    ['dynamic import with a template literal', 'await import(`../../../fixture/dep.mjs`);'],
    ['require', "require('../../../fixture/dep.mjs');"],
    ['require with a template literal', 'require(`../../../fixture/dep.mjs`);'],
    ['extensionless import', "import '../../../fixture/dep';"],
    ['dot-slash repo-root literal', "new URL('./scripts/x/dep.mjs', ROOT_URL);"],
    ['import after a quoted keyword', "const K = 'import'; import '../../../fixture/dep.mjs';"],
    ['import after a quoted from', "const K = 'from'; import '../../../fixture/dep.mjs';"],
    ['template import after a quoted require(', 'const K = `require(`; import(`../../../fixture/dep.mjs`);'],
    ['file-relative non-import literal', "new URL('../../../fixture/dep.mjs', import.meta.url);"],
    ['config-style relative literal', "export default { setupFiles: ['../../../fixture/dep.mjs'] };"],
    ['dotted extensionless basename', "import '../../../fixture/dep.v2';"],
    ['import URL with a query string', "import '../../../fixture/dep.mjs?fresh=1';"],
    ['dynamic import URL with a hash', "await import('../../../fixture/dep.mjs#v');"],
    ['import URL with a query and a hash', "export * from '../../../fixture/dep.mjs?a=1#b';"],
    ['repo-root literal under any top-level folder', "readFileSync(join(ROOT, 'fixture/dep.mjs'));"],
    ['repo-root literal with a query string', "copy('fixture/dep.mjs?raw');"],
    // String escapes are decoded by the language before the specifier is resolved (#6573 review).
    // Plain strings with doubled backslashes: the fixture file must hold the escape itself.
    ['a Unicode-escaped import specifier', "import '../../../fixture/\\u0064ep.mjs';"],
    ['a braced Unicode-escaped import specifier', "import '../../../fixture/\\u{64}ep.mjs';"],
    ['a hex-escaped import specifier', 'import "../../../fixture/\\x64ep.mjs";'],
    ['an identity-escaped import specifier', "import '..\\/..\\/..\\/fixture/\\dep.mjs';"],
    ['an escaped query mark in an import URL', "import '../../../fixture/dep.mjs\\u003Ffresh=1';"],
    ['a line continuation inside an import specifier', "import '../../../fixture/de\\\np.mjs';"],
    ['an escaped template-literal dynamic import', 'await import(`../../../fixture/\\u0064ep.mjs`);'],
    ['a legacy octal escape in a CommonJS require', "require('../../../fixture/\\144ep.mjs');"],
    ['an escaped repo-root literal', "readFileSync(join(ROOT, 'fixture/\\x64ep.mjs'));"],
    ['an escaped quote inside an import specifier', "import '../../../fixture/dep\\'s.mjs';", "fixture/dep's.mjs"],
    ['the other quote inside an import specifier', `import "../../../fixture/dep's.mjs";`, "fixture/dep's.mjs"],
    ['the other quote inside a repo-root literal', `copy("fixture/dep's.mjs");`, "fixture/dep's.mjs"],
    // Then the URL parser: it drops tab/LF/CR, trims spaces and controls, and reads `\` as `/`.
    ['an escaped tab inside an import specifier', "import '../../../fixture/de\\tp.mjs';"],
    ['an escaped newline inside an import specifier', "import '../../../fixture/de\\np.mjs';"],
    ['a raw tab inside an import specifier', "import '../../../fixture/de\tp.mjs';"],
    ['a trailing space in an import specifier', "import '../../../fixture/dep.mjs ';"],
    ['backslash separators in an import specifier', "import '../..\\\\..\\\\fixture\\\\dep.mjs';"],
    ['a raw newline inside a template dynamic import', 'await import(`../../../fixture/\ndep.mjs`);'],
    ['an escaped tab in a new URL literal', "new URL('../../../fixture/de\\tp.mjs', import.meta.url);"],
    ['a same-scheme file: reference in new URL', "new URL('file:../../../fixture/dep.mjs', import.meta.url);"],
    // An escaped backslash before a quote does not escape the quote (self-review round 2).
    ['a literal after an escaped backslash inside another string',
      "const code = `cd C:\\\\'./scripts/x/dep\\'s.mjs'`;", "scripts/x/dep's.mjs"],
  ])('follows %s', (_name, source, expectedTarget) => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', `${source}\n`);
    writeFixture(root, 'fixture/dep.mjs', 'export const x = 1;\n');
    writeFixture(root, 'scripts/x/dep.mjs', 'export const x = 1;\n');
    writeFixture(root, 'fixture/dep.v2.mjs', 'export const x = 2;\n');
    writeFixture(root, "fixture/dep's.mjs", 'export const x = 3;\n');
    writeFixture(root, "scripts/x/dep's.mjs", 'export const x = 4;\n');

    const closure = computeSoakClosure({ root });
    const target = expectedTarget ?? (source.includes('./scripts/x/') ? 'scripts/x/dep.mjs'
      : source.includes('dep.v2') ? 'fixture/dep.v2.mjs' : 'fixture/dep.mjs');
    expect(closure.has(target)).toBe(true);
    expect(soakScopeRun({ root, changed: [target] })).toBe(true);
  });

  // `require('..')` loads the parent folder's index file; a chain keeps it outside the seed.
  it.each([['..', 'fixture/index.js'], ['.', 'fixture/sub/index.js']])(
    "follows require('%s') to %s", (specifier, target) => {
      const root = fixtureRoot();
      soakFixture(root);
      writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/sub/a.mjs';\n");
      writeFixture(root, 'fixture/sub/a.mjs', `require('${specifier}');\n`);
      writeFixture(root, target, 'module.exports = 1;\n');

      expect(computeSoakClosure({ root }).has(target)).toBe(true);
      expect(soakScopeRun({ root, changed: [target] })).toBe(true);
    });

  // A chain: a bare name in the seed directory would resolve inside the seed and pass trivially.
  it('follows an escaped file-relative new URL literal without a ./ prefix', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/b.mjs';\n");
    writeFixture(root, 'fixture/b.mjs', "export const u = new URL('\\u0064ep.json', import.meta.url);\n");
    writeFixture(root, 'fixture/dep.json', '{}\n');

    expect(computeSoakClosure({ root }).has('fixture/dep.json')).toBe(true);
    expectCliOutput(runCli('fixture/dep.json\n', root), 'run=true');
  }, 30_000);

  it('decodes escapes in one pass and keeps an out-of-range code point raw', () => {
    const root = fixtureRoot();
    soakFixture(root);
    // `\\u0064` is a backslash then `u0064`, never `d`; `\u{110000}` is not a code point.
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs',
      "import '../../../fixture/\\\\u0064ep.mjs'; import '../../../fixture/\\u{110000}.mjs';\n");
    writeFixture(root, 'fixture/dep.mjs', 'export const x = 1;\n');

    const closure = computeSoakClosure({ root });
    expect(closure.has('fixture/dep.mjs')).toBe(false);
    expect(closure.has('fixture/\\u0064ep.mjs')).toBe(true);
    expect(closure.has('fixture/\\u{110000}.mjs')).toBe(true);
  });

  // Escape-aware starts skip escaped quotes, so one long escaped line stays linear. The
  // previous shape took about 23 s on this 20 KB line, against a 5-minute CI job (#6573 review).
  it.each([
    ['escaped single quotes', `const s = '${"\\'".repeat(10_000)}';`],
    ['embedded JSON', `const s = "${'{\\"k\\":1},'.repeat(6_000)}";`],
    ['escaped backticks', `const s = \`${'\\`'.repeat(10_000)}\`;`],
  ])('scans a long line of %s in linear time', (_name, line) => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', `${line}\nimport '../../../fixture/dep.mjs';\n`);
    writeFixture(root, 'fixture/dep.mjs', 'export const x = 1;\n');

    const start = performance.now();
    const closure = computeSoakClosure({ root });
    expect(performance.now() - start).toBeLessThan(5_000);
    expect(closure.has('fixture/dep.mjs')).toBe(true);
  }, 30_000);

  // A template body spanning many lines is a path candidate longer than any file name; the
  // fs call refuses it with ENAMETOOLONG, which must not turn every PR into run=true.
  it('ignores a candidate longer than any file name instead of failing the whole scan', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs',
      `const t = \`scripts/${'x'.repeat(5_000)}\`;\nimport '../../../fixture/dep.mjs';\n`);
    writeFixture(root, 'fixture/dep.mjs', 'export const x = 1;\n');

    expect(computeSoakClosure({ root }).has('fixture/dep.mjs')).toBe(true);
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(false);
  });

  // git C-quotes a changed path holding `"`, `\` or a control character even with
  // core.quotePath=false, so the quoted line can never equal a scope key (#6573 review).
  it.each([
    ['"fixture/dep\\"s.mjs"'],
    ['"fixture/dep\\\\s.mjs"'],
    ['"fixture/de\\tp.mjs"'],
  ])('CLI selects the soak for the git-quoted changed path %s', (path) => {
    const root = fixtureRoot();
    soakFixture(root);
    expect(soakScopeRun({ root, changed: [path] })).toBe(true);
    expectCliOutput(runCli(`${path}\n`, root), 'run=true');
  }, 30_000);

  it('git really quotes such a path under core.quotePath=false', () => {
    const root = fixtureRoot();
    const git = (...args) => spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t',
      '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
    expect(git('init', '-q').status).toBe(0);
    writeFixture(root, 'fixture/dep"s.mjs', 'export const x = 1;\n');
    expect(git('add', '-A').status).toBe(0);
    expect(git('commit', '-qm', 'x').status).toBe(0);
    const listed = git('-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').stdout.trim();
    expect(listed).toBe('"fixture/dep\\"s.mjs"');
  }, 30_000);

  // `\0` and `%00` decode to NUL, which makes the fs calls throw: that must not turn every
  // PR into run=true, and it must not hide a later real import (#6573 review).
  it('ignores a decoded NUL instead of failing the whole scan', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs',
      "read('scripts/x.mjs\\0'); read('scripts/y.mjs%00'); import '../../../fixture/dep.mjs';\n");
    writeFixture(root, 'fixture/dep.mjs', 'export const x = 1;\n');

    expect(computeSoakClosure({ root }).has('fixture/dep.mjs')).toBe(true);
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(false);
  });

  it('follows existing files named by literal under any top-level folder, and top-level files', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', [
      "copy(['schemas/s.v1.json', 'app.json', '.ignorefile', 'docs/agent/list.md', 'docs']);",
      // A fixture name that does not exist outside the code folders is not a dependency.
      "writeCard('backlog/1-fake.md');",
      '',
    ].join('\n'));
    writeFixture(root, 'schemas/s.v1.json', '{}\n');
    writeFixture(root, 'schemas/other.json', '{}\n');
    writeFixture(root, 'app.json', '{}\n');
    writeFixture(root, '.ignorefile', 'node_modules\n');
    writeFixture(root, 'docs/agent/list.md', '- x\n');
    writeFixture(root, 'docs/index.mjs', 'export {};\n');
    writeFixture(root, 'backlog/2-real.md', '---\n---\n');

    const closure = computeSoakClosure({ root });
    for (const path of ['schemas/s.v1.json', 'app.json', '.ignorefile', 'docs/agent/list.md']) {
      expect(closure.has(path), path).toBe(true);
    }
    expect(closure.has('schemas/other.json')).toBe(false);
    expect(closure.has('backlog/1-fake.md')).toBe(false);
    // A bare folder word is not a file: `'docs'` must not pull in docs/index.mjs.
    expect(closure.has('docs/index.mjs')).toBe(false);
    expect(soakScopeRun({ root, changed: ['backlog/2-real.md'] })).toBe(false);
  });

  it('keeps every file of the soak world runtime copy list in scope, even when a PR deletes it', () => {
    const root = fixtureRoot();
    soakFixture(root, ['scripts', 'schemas/rt.v1.json', 'app.json', 'data']);
    writeFixture(root, 'scripts/x.mjs', 'export {};\n');
    writeFixture(root, 'app.json', '{}\n');
    writeFixture(root, 'data/a.json', '{}\n');

    const closure = computeSoakClosure({ root });
    expect(closure.has('app.json')).toBe(true);
    expect(closure.has('schemas/rt.v1.json')).toBe(true); // deleted by the PR
    expect(closure.has('scripts')).toBe(false); // folders are left to the import graph
    expect(closure.has('data/a.json')).toBe(false);
    expect(soakScopeRun({ root, changed: ['schemas/rt.v1.json'] })).toBe(true);
  });

  it('fails open (run=true) when the runtime copy list cannot be read', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/red-green.mjs', 'export const RUNTIME_PATHS = computed();\n');
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(true);
    expectCliOutput(runCli('backlog/1-x.md\n', root), 'run=true');
  }, 30_000);

  // Any list shape that could hide an entry must fail open rather than parse partially.
  it.each([
    ['a spread entry', "export const RUNTIME_PATHS = Object.freeze([...BASE, 'a.json']);"],
    ['a template entry', "export const RUNTIME_PATHS = Object.freeze([`schemas/${v}.json`, 'a.json']);"],
    ['an empty list', 'export const RUNTIME_PATHS = Object.freeze([]);'],
    ['a second definition', "export const RUNTIME_PATHS = Object.freeze(['a.json']);\nRUNTIME_PATHS = ['b.json'];"],
    ['a bracket inside an entry', "export const RUNTIME_PATHS = Object.freeze(['a]b.json', 'c.json']);"],
    ['an entry that is not a string', "export const RUNTIME_PATHS = Object.freeze(['a.json', B]);"],
  ])('fails open (run=true) on a runtime copy list with %s', (_name, source) => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/red-green.mjs', `${source}\n`);
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(true);
  });

  it('reads the exported runtime copy list, not an earlier prefixed identifier', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/red-green.mjs',
      "const OLD_RUNTIME_PATHS = Object.freeze([]);\nexport const RUNTIME_PATHS = Object.freeze(['schemas/a.json']);\n");
    expect(computeSoakClosure({ root }).has('schemas/a.json')).toBe(true);
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(false);
  });

  it('accepts the plain runtime copy list shape', () => {
    const root = fixtureRoot();
    soakFixture(root, ['a.json', 'schemas/b.json']);
    expect(soakScopeRun({ root, changed: ['schemas/b.json'] })).toBe(true);
    expect(soakScopeRun({ root, changed: ['backlog/1-x.md'] })).toBe(false);
  });

  it('follows a file-relative new URL literal without a ./ prefix', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/loader.mjs';\n");
    // Outside the soak seed, so only the new URL literal can bring data.json in.
    writeFixture(root, 'fixture/loader.mjs',
      "readFileSync(new URL('data.json', import.meta.url)); new URL('https://example.test/x');\n");
    writeFixture(root, 'fixture/data.json', '{}\n');
    const closure = computeSoakClosure({ root });
    expect(closure.has('fixture/data.json')).toBe(true);
    expect([...closure].some((path) => path.includes('example.test'))).toBe(false);
  });

  it('follows a percent-encoded import URL to the decoded file', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/dep%20x.mjs?v=1';\n");
    writeFixture(root, 'fixture/dep x.mjs', 'export const x = 1;\n');
    expect(computeSoakClosure({ root }).has('fixture/dep x.mjs')).toBe(true);
  });

  it('does not scan the soak tooling unit tests, which the soak never runs, unless a soak file imports them', () => {
    const root = fixtureRoot();
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import './__tests__/helper.mjs';\n");
    writeFixture(root, 'scripts/conveyor/soak/__tests__/unit.test.mjs', "import '../../../../fixture/unit-only.mjs';\n");
    writeFixture(root, 'scripts/conveyor/soak/__tests__/helper.mjs', "import '../../../../fixture/helper-dep.mjs';\n");
    writeFixture(root, 'fixture/unit-only.mjs', 'export const u = 1;\n');
    writeFixture(root, 'fixture/helper-dep.mjs', 'export const h = 1;\n');

    const closure = computeSoakClosure({ root });
    expect(closure.has('scripts/conveyor/soak/__tests__/unit.test.mjs')).toBe(true);
    expect(closure.has('fixture/unit-only.mjs')).toBe(false);
    expect(closure.has('fixture/helper-dep.mjs')).toBe(true);
  });

  it('never resolves a literal naming the root itself to a sibling outside the repository', () => {
    const parent = fixtureRoot();
    const root = join(parent, 'repo');
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs',
      "new URL('../../../', import.meta.url); read('docs/../../repo.mjs'); read('./scripts/../../repo.mjs');\n");
    writeFixture(root, 'docs/x.md', '- x\n');
    // `<root>.mjs` beside the repository must stay out of the closure.
    writeFixture(parent, 'repo.mjs', "import './repo/outside-dep.mjs';\n");

    const closure = computeSoakClosure({ root });
    expect([...closure].some((path) => path.startsWith('..'))).toBe(false);
    expect(closure.has('repo.mjs')).toBe(false);
  });

  it('discovers dependencies without executing their source', () => {
    const root = fixtureRoot();
    const marker = join(root, 'executed');
    soakFixture(root);
    writeFixture(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/hostile.mjs';\n");
    writeFixture(root, 'fixture/hostile.mjs', [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(marker)}, 'ran');`,
      "throw new Error('dependency source was executed');",
      "import './transitive.mjs';",
      '',
    ].join('\n'));
    writeFixture(root, 'fixture/transitive.mjs', 'export const t = 1;\n');

    const closure = computeSoakClosure({ root });
    expect(closure.has('fixture/hostile.mjs')).toBe(true);
    expect(closure.has('fixture/transitive.mjs')).toBe(true);
    expectCliOutput(runCli('fixture/transitive.mjs\n', root), 'run=true');
    expect(() => readFileSync(marker)).toThrow();
  }, 30_000);
});

// Run the real ci.yml "Does this PR touch daemon code?" step with git stubbed, so the shell glue
// (legacy grep OR derived scope, fail-open to run=true) is defended, not just the script.
describe('ci.yml daemon-soak scope step wiring', () => {
  const scopeStep = yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'].steps
    .find((step) => step.id === 'scope');

  let lastShards = '';
  // Returns the `run=` line; the `shards=` line lands in lastShards.
  function runStep({ files, node = '', event = 'pull_request', git = null }) {
    const dir = fixtureRoot();
    const output = join(dir, 'output');
    const values = {
      'github.event_name': event,
      'github.event.merge_group.base_sha': 'c'.repeat(40),
      'github.event.merge_group.head_sha': 'd'.repeat(40),
      'github.event.pull_request.base.sha': 'a'.repeat(40),
      'github.event.pull_request.head.sha': 'b'.repeat(40),
    };
    const substitute = (value) => String(value).replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, key) => {
      if (!(key in values)) throw new Error(`unmodelled workflow expression: ${key}`);
      return values[key];
    });
    // Fake event SHAs have no base tree. Real Git/base reconstruction is exercised above.
    const script = `${git ?? `git() { printf '%s\\n' "$SCOPE_FILES"; }`}\n${node || 'node() { command node "$1"; }'}\n${substitute(scopeStep.run)}`;
    // GitHub runs `run:` steps as `bash --noprofile --norc -eo pipefail {0}`.
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 25_000,
      env: {
        ...process.env,
        ...Object.fromEntries(Object.entries(scopeStep.env ?? {}).map(([key, value]) => [key, substitute(value)])),
        GITHUB_OUTPUT: output,
        SCOPE_FILES: files,
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const lines = readFileSync(output, 'utf8').trim().split('\n');
    // Exactly one assignment of each: GitHub consumes the last one, so duplicates are a failure.
    expect(lines.filter((l) => l.startsWith('run=')).length).toBe(1);
    expect(lines.filter((l) => l.startsWith('shards=')).length).toBe(1);
    lastShards = lines.find((l) => l.startsWith('shards='));
    return lines.find((l) => l.startsWith('run='));
  }

  // CI-SOAK-SCOPE-MQ: merge-queue runs use the same scope decision but always keep shard 1.
  const ALL = 'shards=[1,2,3,4,5,6,7,8]';
  it('merge_group: a docs-only change runs shard 1 only', () => {
    expect(runStep({ event: 'merge_group', files: 'backlog/1-x.md' })).toBe('run=false');
    expect(lastShards).toBe('shards=[1]');
  }, 30_000);

  it('merge_group: a daemon-code change runs all 8 shards', () => {
    expect(runStep({ event: 'merge_group', files: 'scripts/conveyor/x.mjs' })).toBe('run=true');
    expect(lastShards).toBe(ALL);
  }, 30_000);

  it('merge_group: a failing diff (unknown scope) runs all 8 shards', () => {
    expect(runStep({ event: 'merge_group', files: '', git: 'git() { return 128; }' })).toBe('run=true');
    expect(lastShards).toBe(ALL);
  }, 30_000);

  it.each(['push', 'workflow_dispatch'])('%s always runs all 8 shards, whatever changed', (event) => {
    expect(runStep({ event, files: 'backlog/1-x.md' })).toBe('run=true');
    expect(lastShards).toBe(ALL);
  }, 30_000);

  it('lists changed paths unquoted so non-ASCII names match the scope keys', () => {
    expect(scopeStep.run).toMatch(/git -c core\.quotePath=false diff --name-only/);
  });

  it('runs the soak for a derived-only path outside the legacy grep', () => {
    expect(runStep({ files: RED_TEAM })).toBe('run=true');
  }, 30_000);

  // The OR only widens: each side alone must select the soak. A legacy-grep path outside the
  // import closure still runs it when the derived scope says run=false (#6573 review).
  it.each([
    ['scripts/lane-pool.mjs'],
    ['scripts/operations/dispatch-lane.mjs'],
    ['scripts/review-set-label.mjs'],
  ])('runs the soak for the legacy-only path %s when the derived scope says run=false', (files) => {
    expect(runStep({ files, node: 'node() { cat >/dev/null; echo run=false; }' })).toBe('run=true');
  }, 30_000);

  // Real node: a quoted line from git reaches the script, which must select the soak.
  it('runs the soak when git lists a C-quoted changed path', () => {
    expect(runStep({ files: '"fixture/dep\\"s.mjs"' })).toBe('run=true');
  }, 30_000);

  it('skips the soak when the derived scope says run=false and the legacy grep has no hit', () => {
    expect(runStep({ files: 'backlog/1-x.md', node: 'node() { cat >/dev/null; echo run=false; }' })).toBe('run=false');
  }, 30_000);

  it('runs the scope safeguards self-test in the same job, before the scope step', () => {
    const steps = yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'].steps;
    const selfTest = steps.findIndex((step) => step.run?.trim() === 'node scripts/conveyor/soak/soak-scope.mjs --self-test');
    expect(selfTest).toBeGreaterThanOrEqual(0);
    expect(selfTest).toBeLessThan(steps.findIndex((step) => step.id === 'scope'));
    expect(steps[selfTest].if).toBeUndefined();
    expect(steps[selfTest]['continue-on-error']).toBeUndefined();
    const result = spawnSync(process.execPath, [CLI, '--self-test'], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  }, 70_000);

  it('a failed legacy grep selects all shards even when the derived scope says run=false', () => {
    expect(runStep({ files: 'docs/unrelated.md', node: 'grep() { return 2; }\nnode() { cat >/dev/null; echo run=false; }' })).toBe('run=true');
    expect(lastShards).toBe(ALL);
  });

  it('skips the soak when neither the legacy grep nor the derived scope selects it', () => {
    expect(runStep({ files: 'backlog/1-x.md' })).toBe('run=false');
  }, 30_000);

  it.each([
    ['the scope script crashes', 'node() { cat >/dev/null; return 1; }'],
    ['the scope script prints nothing', 'node() { cat >/dev/null; return 0; }'],
    ['the scope script prints garbage', "node() { cat >/dev/null; echo 'run=maybe'; }"],
    ['node is missing', 'node() { cat >/dev/null; return 127; }'],
  ])('fails open to run=true when %s', (_name, node) => {
    expect(runStep({ files: 'backlog/1-x.md', node })).toBe('run=true');
  }, 30_000);
});
