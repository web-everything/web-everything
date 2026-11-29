// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, symlinkSync, truncateSync } from 'node:fs';
import childProcess from 'node:child_process';
import { join } from 'node:path';
import * as scope from '../soak-scope.mjs';
import { fixture, raw, write, cli, isolatedEnv, selectorSource } from './scope-fixtures.mjs';

afterEach(() => vi.restoreAllMocks());
function select(root, input, extra = {}) {
  return scope.soakScopeRun({ root, input: Buffer.from(input), prefixes: ['docs/'], diagnostic: () => {}, ...extra });
}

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
