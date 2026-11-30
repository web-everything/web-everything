// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, symlinkSync, truncateSync } from 'node:fs';
import childProcess from 'node:child_process';
import { join } from 'node:path';
import * as scope from '../soak-scope.mjs';
import { fixture, raw, write, cli, isolatedEnv, selectorSource } from './scope-fixtures.mjs';

afterEach(() => vi.restoreAllMocks());
function select(root, input, extra = {}) {
  return scope.soakScopeRun({ root, input: Buffer.from(input), prefixes: ['docs/'], diagnostic: () => {}, ...extra });
}

// Preserve the former closure's observable full-scope guarantees with raw diff
// input. The conservative selector does not analyze or execute repository source.
const RUNTIME_FILES = [
  'schemas/worker-result.v1.json', 'package.json', 'package-lock.json', '.gitignore',
  'docs/agent/reviewer-expectations.md', 'src/_data/backlog.js',
];
function assertFullScopeCli(root, input, source = selectorSource, timeout = 10000) {
  write(root, 'scripts/conveyor/soak/soak-scope.mjs', source);
  // A nonempty admission set makes these assertions sensitive to unsafe narrowing.
  write(root, 'scripts/conveyor/soak/inert-docs.json', '{"prefixes":["docs/"]}');
  const result = childProcess.spawnSync(process.execPath, ['scripts/conveyor/soak/soak-scope.mjs'], {
    cwd: root, env: isolatedEnv(root), input, encoding: 'utf8', timeout, maxBuffer: 1024 * 1024,
  });
  expect(result.error).toBeUndefined(); expect(result.signal).toBeNull();
  expect(result.status, result.stderr).toBe(0); expect(result.stdout).toBe('run=true\n');
}

describe('restored runtime and dependency scope contracts (raw diff CLI)', () => {
  it.each(RUNTIME_FILES.flatMap(path => ['A', 'M', 'D'].map(status => [path, status])))(
    'CLI selects the full soak for runtime file %s (%s)', (path, status) => {
      const root = fixture(); if (status !== 'D') write(root, path);
      assertFullScopeCli(root, raw(path, { status }));
    });
  it('includes the red-team helper and soak configuration dependencies', () => {
    const root = fixture();
    for (const path of ['scripts/lib/review-red-team-on-skip.mjs',
      'scripts/conveyor/soak/breaks/red-team-skip-never-settles.soak.test.mjs',
      'vitest.soak.config.ts', 'vitest.shared.ts', 'vitest.setup.ts', 'vitest.globalSetup.mjs',
      'scripts/lib/test-tmp-root.mjs']) {
      write(root, path); assertFullScopeCli(root, raw(path));
    }
  });
  it('keeps every member of an a → b → c import chain in scope', () => {
    const root = fixture();
    write(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/b.mjs';");
    write(root, 'fixture/b.mjs', "import './c.mjs';");
    write(root, 'fixture/c.mjs', 'export const c = true;');
    write(root, 'docs/unrelated.md');
    for (const path of ['scripts/conveyor/soak/a.soak.test.mjs', 'fixture/b.mjs', 'fixture/c.mjs']) {
      assertFullScopeCli(root, raw(path));
    }
    // Only audited inert docs may narrow under the current contract.
    expect(select(root, raw('docs/unrelated.md'))).toBe(false);
  });
  it('keeps literal spawn/read targets and their transitive imports in scope', () => {
    const root = fixture();
    write(root, 'scripts/conveyor/soak/a.soak.test.mjs', "spawnSync('node', ['scripts/tools-lit/runner.mjs']);");
    write(root, 'scripts/tools-lit/runner.mjs', "import './helper.mjs';");
    write(root, 'scripts/tools-lit/helper.mjs', 'export const h = 1;');
    for (const path of ['scripts/tools-lit/runner.mjs', 'scripts/tools-lit/helper.mjs']) {
      assertFullScopeCli(root, raw(path));
    }
  });
  it.each([
    ['side-effect import without whitespace (single quote)', "import'../../../fixture/dep.mjs';"],
    ['side-effect import without whitespace (double quote)', 'import"../../../fixture/dep.mjs";'],
    ['side-effect import with a newline', "import\n  '../../../fixture/dep.mjs';"],
    ['named import without whitespace', "import{x}from'../../../fixture/dep.mjs';"],
    ['default import across lines', "import x\nfrom\n'../../../fixture/dep.mjs';"],
    ['re-export star without whitespace', "export*from'../../../fixture/dep.mjs';"],
    ['re-export named', 'export { x } from "../../../fixture/dep.mjs";'],
    ['dynamic import', "await import('../../../fixture/dep.mjs');"],
    ['dynamic import with a template literal', 'await import(`../../../fixture/dep.mjs`);'],
    ['require', "require('../../../fixture/dep.mjs');"],
    ['require with a template literal', 'require(`../../../fixture/dep.mjs`);'],
    ['extensionless import', "import '../../../fixture/dep';"],
    ['dot-slash repo-root literal', "new URL('./scripts/x/dep.mjs', ROOT_URL);", 'scripts/x/dep.mjs'],
    ['import after a quoted keyword', "const K = 'import'; import '../../../fixture/dep.mjs';"],
    ['import after a quoted from', "const K = 'from'; import '../../../fixture/dep.mjs';"],
    ['template import after a quoted require(', 'const K = `require(`; import(`../../../fixture/dep.mjs`);'],
    ['file-relative non-import literal', "new URL('../../../fixture/dep.mjs', import.meta.url);"],
    ['config-style relative literal', "export default { setupFiles: ['../../../fixture/dep.mjs'] };"],
    ['dotted extensionless basename', "import '../../../fixture/dep.v2';", 'fixture/dep.v2.mjs'],
    ['import URL with a query string', "import '../../../fixture/dep.mjs?fresh=1';"],
    ['dynamic import URL with a hash', "await import('../../../fixture/dep.mjs#v');"],
    ['import URL with a query and a hash', "export * from '../../../fixture/dep.mjs?a=1#b';"],
    ['repo-root literal under any top-level folder', "readFileSync(join(ROOT, 'fixture/dep.mjs'));"],
    ['repo-root literal with a query string', "copy('fixture/dep.mjs?raw');"],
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
    ['an escaped tab inside an import specifier', "import '../../../fixture/de\\tp.mjs';"],
    ['an escaped newline inside an import specifier', "import '../../../fixture/de\\np.mjs';"],
    ['a raw tab inside an import specifier', "import '../../../fixture/de\tp.mjs';"],
    ['a trailing space in an import specifier', "import '../../../fixture/dep.mjs ';"],
    ['backslash separators in an import specifier', "import '../..\\\\..\\\\fixture\\\\dep.mjs';"],
    ['a raw newline inside a template dynamic import', 'await import(`../../../fixture/\ndep.mjs`);'],
    ['an escaped tab in a new URL literal', "new URL('../../../fixture/de\\tp.mjs', import.meta.url);"],
    ['a same-scheme file: reference in new URL', "new URL('file:../../../fixture/dep.mjs', import.meta.url);"],
    ['a literal after an escaped backslash inside another string',
      "const code = `cd C:\\\\'./scripts/x/dep\\'s.mjs'`;", "scripts/x/dep's.mjs"],
    ['file-relative new URL without a ./ prefix', "readFileSync(new URL('dep.mjs', import.meta.url));"],
    ['percent-encoded import URL', "import '../../../fixture/dep%20x.mjs?v=1';", 'fixture/dep x.mjs'],
  ])('CLI retains the dependency for loader spelling: %s', (_name, source, target = 'fixture/dep.mjs') => {
    const root = fixture(); write(root, 'scripts/conveyor/soak/a.soak.test.mjs', source);
    write(root, target, 'export const x = 1;'); assertFullScopeCli(root, raw(target));
  });
  it.each(['import(target)', 'require(target)', 'import(`./${target}.mjs`)', 'createRequire(target)', "import '#missing'",
    'createRequire(import.meta.url)(target)', 'const load = createRequire(import.meta.url); load(target)',
    'const text = `value ${import(target)}`', "const before = /'/; import(target); const after = /'/;",
    'eval(source)', 'Function(source)', 'Reflect.apply(require, null, [target])', "globalThis['require'](target)",
    'new Proxy(require, {})(target)', 'const require = createRequire(import.meta.url); const load = require; load(target)',
    "const load = createRequire(import.meta.url); load('#missing')",
    "const load = createRequire(import.meta.url); load('\\x23missing')", "import '\\x23missing'",
    'Function.call(null, source)', 'globalThis[loaders[key]](target)',
    "import { createRequire as alias } from 'node:module'; const load = alias(import.meta.url); load(target)",
    "import * as module from 'module'; module.createRequire(import.meta.url)(target)"])(
    'computed loaders keep every possible repository target in scope: %s', source => {
      const root = fixture(); write(root, 'scripts/worker.mjs', `#!/usr/bin/env node\n${source};`);
      write(root, 'outside/possible.mjs', 'export const possible = true;');
      assertFullScopeCli(root, raw('outside/possible.mjs'));
    });
  it('selects hostile and transitive dependencies without executing source', () => {
    const root = fixture(); const marker = join(root, 'executed');
    write(root, 'scripts/conveyor/soak/a.soak.test.mjs', "import '../../../fixture/hostile.mjs';");
    write(root, 'fixture/hostile.mjs', `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(marker)}, 'ran');
      throw new Error('dependency source was executed');
      import './transitive.mjs';`);
    write(root, 'fixture/transitive.mjs', 'export const t = 1;');
    for (const path of ['fixture/hostile.mjs', 'fixture/transitive.mjs']) {
      assertFullScopeCli(root, raw(path)); expect(select(root, raw(path))).toBe(true);
    }
    expect(existsSync(marker)).toBe(false);
  });
  it('CLI processes the maximum valid diff within the former 20-second bound', () => {
    const root = fixture(); write(root, 'fixture/dep.mjs');
    // The child timeout enforces the bound without consulting an ambient clock.
    assertFullScopeCli(root, raw('fixture/dep.mjs').repeat(1000), selectorSource, 20000);
  }, 25000);
  it.each([RUNTIME_FILES[0], 'fixture/transitive.mjs'])(
    'mutation control: unsafe narrowing fails the restored full-scope CLI assertion for %s', path => {
      const root = fixture(); write(root, path);
      assertFullScopeCli(root, raw(path));
      const weakened = selectorSource.replace('    return true;', '    return false;');
      expect(weakened).not.toBe(selectorSource);
      expect(() => assertFullScopeCli(root, raw(path), weakened)).toThrow(/run=true/);
      console.info(`mutation restored scope ${path}: full-scope CLI assertion FAILS as required`);
    });
});

describe('strict raw diff inert allowlist (every negative uses a nonempty set)', () => {
  it('lowercase docs markdown narrows only when every record is admitted', () => {
    const root = fixture(); write(root, 'docs/a.md'); write(root, 'docs/nested/b.md');
    expect(select(root, raw('docs/a.md') + raw('docs/nested/b.md'))).toBe(false);
  });
  it.each(['A', 'D'])('%s regular markdown is admitted', status => {
    const root = fixture(); if (status === 'A') write(root, 'docs/a.md');
    expect(select(root, raw('docs/a.md', { status }))).toBe(false);
  });
  it.each([
    '', raw('docs/a.md') + raw('scripts/a.mjs'), raw('docs/agent/reviewer-expectations.md'),
    raw('docs/../scripts/a.mjs'), raw('./docs/a.md'), raw('docs//a.md'),
    raw('docs/a.md') + '\0' + raw('docs/b.md'), raw('docs/a.md').slice(0, -1), raw('docs/a.md') + '\0',
    ...['a\r.md', 'a\n.md', 'a".md', "a'.md", 'a\\.md', 'é.md', 'A.md', 'a.MD',
      'a.md.mjs', '.md', '.git/x.md', 'a.png', 'a.mdx', 'a.svg'].map(p => raw(`docs/${p}`)),
    ...['scripts/readme.md', '.github/x.md', 'AGENTS.md', 'package.json'].map(p => raw(p)),
    raw(`docs/${'a'.repeat(293)}.md`),
    raw('docs/a.md', { oldmode: '120000' }), raw('docs/a.md', { newmode: '120000' }),
    raw('docs/a.md', { oldmode: '100755', newmode: '100755' }), raw('docs/a.md', { oldmode: '100755' }),
    raw('docs/a.md', { status: 'T', oldmode: '120000' }), raw('docs/a.md', { status: 'T', newmode: '120000' }),
    raw('docs/a.md', { status: 'D', oldmode: '100755' }), raw('docs/a.md', { status: 'D', oldmode: '120000' }),
    raw('docs/a.md', { oldmode: '160000' }), raw('docs/a.md', { newmode: '100600' }),
    ...['R100', 'C100', 'U', 'X', 'M100', ''].map(status => raw('docs/a.md', { status })),
    raw('docs/a.md', { status: 'A', oldsha: 'a'.repeat(40) }), raw('docs/a.md', { status: 'D', newsha: 'b'.repeat(40) }),
    raw('docs/a.md', { oldsha: 'z'.repeat(40) }), raw('docs/a.md', { newsha: 'B'.repeat(40) }),
    raw('docs/a.md', { oldsha: 'a'.repeat(39) }), raw('docs/a.md').replace(':100644', '100644'),
    raw('docs/a.md').replace('100644 100644', '100644  100644'),
  ])('refuses malformed, non-inert or unsafe raw input #%#', input => {
    const root = fixture(); write(root, 'docs/a.md'); expect(select(root, input)).toBe(true);
  });
  it('denies docs/agent independently of an admitted parent prefix', () => {
    const root = fixture(); write(root, 'docs/agent/reviewer-expectations.md');
    expect(select(root, raw('docs/agent/reviewer-expectations.md'))).toBe(true);
  });
  it.each(['leaf-link', 'dangling-link', 'ancestor-link', 'directory', 'deleted-directory', 'missing', 'deleted-existing'])('lstat refuses %s', kind => {
    const root = fixture(); mkdirSync(join(root, 'docs'));
    if (kind === 'leaf-link') { write(root, 'target'); symlinkSync('../target', join(root, 'docs/a.md')); }
    if (kind === 'dangling-link') symlinkSync('absent', join(root, 'docs/a.md'));
    if (kind === 'ancestor-link') { write(root, 'target/a.md'); symlinkSync('../target', join(root, 'docs/link')); }
    if (kind.includes('directory')) mkdirSync(join(root, 'docs/a.md'));
    if (kind === 'deleted-existing') write(root, 'docs/a.md');
    expect(select(root, raw(kind === 'ancestor-link' ? 'docs/link/a.md' : 'docs/a.md', { status: kind.startsWith('deleted') ? 'D' : 'M' }))).toBe(true);
  });
  it('checks existing ancestors for deletions, including dangling links', () => {
    const root = fixture(); mkdirSync(join(root, 'docs')); symlinkSync('absent', join(root, 'docs/link'));
    expect(select(root, raw('docs/link/a.md', { status: 'D' }))).toBe(true);
  });
  it('lstat EACCES is a refusal with a named fallback', () => {
    const diagnostic = vi.fn(); const root = fixture();
    expect(select(root, raw('docs/a.md'), { lstat: () => { throw Object.assign(Error('fixture'), { code: 'EACCES' }); }, diagnostic })).toBe(true);
    expect(diagnostic).toHaveBeenCalledWith(expect.stringMatching(/filesystem.*all shards/));
  });
  it('accepts 1000 records and refuses 1001 and 2001', () => {
    const root = fixture(); write(root, 'docs/a.md');
    expect(select(root, raw('docs/a.md').repeat(1000))).toBe(false);
    expect(select(root, raw('docs/a.md').repeat(1001))).toBe(true);
    expect(select(root, raw('docs/a.md').repeat(2001))).toBe(true);
  });
  it('exactly 262144 bytes narrows; byte 262145 refuses', () => {
    const root = fixture(); let remaining = 262144 - raw('docs/a.md').length * 1000;
    const records = Array.from({ length: 1000 }, () => {
      const extra = Math.min(remaining, 240); remaining -= extra;
      const path = `docs/${'a'.repeat(1 + extra)}.md`; write(root, path); return raw(path);
    }).join('');
    expect(Buffer.byteLength(records)).toBe(262144);
    expect(select(root, records)).toBe(false); expect(select(root, records + '\0')).toBe(true);
  });
  it('bounded reader stops at byte 262145 and never consumes the rest', () => {
    let consumed = 0;
    const read = (_fd, buffer, offset, length) => {
      const count = Math.min(length, 300000 - consumed); buffer.fill(120, offset, offset + count); consumed += count; return count;
    };
    expect(() => scope.readCappedInput({ fd: 91, read })).toThrow(/input-size/); expect(consumed).toBe(262145);
  });
  it('bounded reader accepts exactly the cap and propagates stdin errors', () => {
    let consumed = 0;
    const read = (_fd, buffer, offset, length) => {
      const count = Math.min(length, 262144 - consumed); buffer.fill(120, offset, offset + count); consumed += count; return count;
    };
    expect(scope.readCappedInput({ fd: 91, read })).toHaveLength(262144);
    expect(() => scope.readCappedInput({ fd: 91, read: () => { throw Error('stdin-read-error'); } })).toThrow('stdin-read-error');
  });
  it('strict UTF-8 refuses invalid input', () => {
    const root = fixture(); write(root, 'docs/a.md');
    expect(select(root, Buffer.concat([Buffer.from(raw('docs/a.md')), Buffer.from([0xc3, 0x28])]))).toBe(true);
  });
  it.each(['#!/usr/bin/env node\nexport const x = true;', 'export const x = true;',
    "const r = /https?:\\/\\//; import(target);", 'import(resolve(root, target));',
    "import { createRequire as alias } from 'node:module'; const load = alias(import.meta.url); load(target);"])(
    'source and loader regressions always select all shards: %s', source => {
      const root = fixture(); write(root, 'scripts/x', source); expect(select(root, raw('scripts/x'))).toBe(true);
    });
  it('a deleted regular docs path against a large base never spawns git or tar', () => {
    const root = fixture(); mkdirSync(join(root, '.git')); write(root, 'large-base'); truncateSync(join(root, 'large-base'), 129 * 1024 * 1024);
    const calls = ['execFileSync', 'spawnSync', 'execSync', 'spawn'].map(name => vi.spyOn(childProcess, name).mockImplementation(() => { throw Error('no subprocess permitted'); }));
    expect(select(root, raw('docs/a.md', { status: 'D' }))).toBe(false);
    for (const call of calls) expect(call).not.toHaveBeenCalled();
  });
  it.each([undefined, null, {}, { prefixes: 'docs/' }, { prefixes: ['docs'] }, { prefixes: ['docs/../'] },
    { prefixes: ['docs/agent/'] }, { prefixes: ['docs/agent/nested/'] }, { prefixes: ['docs/A/'] }, { prefixes: ['docs//'] },
    { prefixes: ['docs/.git/'] }, { prefixes: ['docs/'], extra: true }])('malformed config refuses: %j', config => {
    const root = fixture(); write(root, 'docs/a.md');
    expect(select(root, raw('docs/a.md'), { prefixes: undefined, readConfig: () => JSON.stringify(config) })).toBe(true);
  });
  it('config rejects a final newline even alongside a valid prefix', () => {
    const root = fixture(); write(root, 'docs/a.md');
    expect(select(root, raw('docs/a.md'), { prefixes: ['docs/', 'docs/\n'] })).toBe(true);
  });
  it.each(['\n', '\r', '\r\n', '\u2028', '\u2029'])('config reader rejects a trailing line terminator %j alongside a valid prefix', terminator => {
    const root = fixture(); write(root, 'docs/a.md');
    expect(select(root, raw('docs/a.md'), {
      prefixes: undefined,
      readConfig: () => JSON.stringify({ prefixes: ['docs/', `docs/${terminator}`] }),
    })).toBe(true);
  });
  it('raw path extraction itself rejects invalid UTF-8', () => {
    const input = Buffer.from(raw('docs/a.md')); input[input.length - 3] = 0xff;
    expect(() => scope.parseRawDiff(input)).toThrow();
  });
  it.each(['read', 'parse'])('shipped config %s failure refuses with a named reason', kind => {
    const root = fixture(); write(root, 'docs/a.md'); const diagnostic = vi.fn();
    const readConfig = () => { if (kind === 'read') throw Error('unreadable'); return '{'; };
    expect(select(root, raw('docs/a.md'), { prefixes: undefined, readConfig, diagnostic })).toBe(true);
    expect(diagnostic).toHaveBeenCalledWith(expect.stringMatching(/config.*all shards/));
  });
});
describe('real CLI boundaries in isolated cwd', () => {
  it('the shipped empty set always selects all shards', () => {
    const root = fixture(); write(root, 'docs/a.md'); const result = cli(root, raw('docs/a.md'));
    expect(result.status, result.stderr).toBe(0); expect(result.stdout).toBe('run=true\n');
  });
  it.each([false, true])('stdin read error fails closed (pathsOnly=%s)', pathsOnly => {
    const root = fixture();
    write(root, 'scripts/conveyor/soak/soak-scope.mjs', selectorSource);
    write(root, 'scripts/conveyor/soak/inert-docs.json', '{"prefixes": ["docs/"]}');
    write(root, 'stdin-error.mjs', `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
      const read = fs.readSync;
      // Preserve module-loader and config reads; only stdin is the failing resource.
      fs.readSync = (fd, ...args) => {
        if (fd === 0) throw Object.assign(Error('stdin-fixture'), { code: 'EIO' });
        return read(fd, ...args);
      }; syncBuiltinESMExports();`);
    const result = childProcess.spawnSync(process.execPath, ['--import', join(root, 'stdin-error.mjs'), 'scripts/conveyor/soak/soak-scope.mjs', ...(pathsOnly ? ['--paths'] : [])], {
      cwd: root, env: isolatedEnv(root), input: raw('docs/a.md'), encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(pathsOnly ? 1 : 0);
    expect(result.stdout).toBe(pathsOnly ? '' : 'run=true\n');
    expect(result.stderr).toBe('soak-scope: input-unavailable-stdin-fixture; selecting all shards\n');
  });
});

describe('mutation controls: removing one safeguard makes the contract assertion red', () => {
  function probe(root, source, assertion) {
    write(root, 'scripts/conveyor/soak/soak-scope.mjs', source);
    write(root, 'probe.mjs', `import assert from 'node:assert/strict';
      import { soakScopeRun, readCappedInput } from './scripts/conveyor/soak/soak-scope.mjs';
      const root = ${JSON.stringify(root)};
      ${assertion}`);
    const result = childProcess.spawnSync(process.execPath, ['probe.mjs'], {
      cwd: root, env: isolatedEnv(root), encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined(); return result;
  }
  it.each(['size cap', 'framing', 'lstat ancestors', 'docs/agent exclusion'])('%s control', safeguard => {
    const root = fixture(); let input = raw('docs/a.md'); let weakened;
    write(root, 'docs/a.md');
    let assertion;
    if (safeguard === 'size cap') {
      weakened = selectorSource.replace('const MAX_BYTES = 262144;', 'const MAX_BYTES = 1048576;');
      assertion = `let consumed = 0;
        assert.throws(() => readCappedInput({ read: (_fd, buffer, offset, length) => {
          const count = Math.min(length, 300000 - consumed); buffer.fill(120, offset, offset + count); consumed += count; return count;
        } }), /input-size/); assert.equal(consumed, 262145);`;
    } else {
      if (safeguard === 'framing') {
        input += '\0';
        weakened = selectorSource.replace("const fields = text.split('\\0');", "const fields = text.split('\\0').filter(Boolean);")
          .replace("  if (fields.pop() !== '' || fields.length === 0 || fields.length % 2 !== 0) throw Error('raw-framing');", '');
      } else if (safeguard === 'lstat ancestors') {
        write(root, 'target/a.md'); symlinkSync('../target', join(root, 'docs/link')); input = raw('docs/link/a.md');
        weakened = selectorSource.replace("if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('filesystem-ancestor');", '');
      } else {
        write(root, 'docs/agent/reviewer-expectations.md'); input = raw('docs/agent/reviewer-expectations.md');
        weakened = selectorSource.replace("if (path.startsWith('docs/agent/')) throw Error('docs-agent-excluded');", '');
      }
      assertion = `assert.equal(soakScopeRun({ root, input: Buffer.from(${JSON.stringify(input)}), prefixes: ['docs/'], diagnostic: () => {} }), true);`;
    }
    expect(weakened).not.toBe(selectorSource);
    const baseline = probe(root, selectorSource, assertion); expect(baseline.status, baseline.stderr).toBe(0);
    const mutant = probe(root, weakened, assertion); expect(mutant.status, mutant.stderr).toBe(1);
    expect(mutant.stderr).toMatch(/AssertionError/);
    console.info(`mutation ${safeguard}: contract subprocess exit=1 (required red)`);
  });
});
