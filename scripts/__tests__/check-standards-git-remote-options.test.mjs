// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as rules from '../check-standards-rules.mjs';

const file = 'scripts/lib/transport.mjs';
const scan = (content, baseline) => rules.scanGitRemoteOptionSeparators([{ file, content, baseline }]);

describe('computed Git transport addresses require an option separator', () => {
  it.each(['fetch', 'ls-remote', 'clone'])('refuses %s without --, including multiline argv and concatenation', command => {
    for (const address of ['remote', 'at.remote', '`https://${host}/repo`', 'prefix + suffix', '...args']) {
      const [hit] = scan(`readGit([\n '${command}', '--quiet',\n ${address}]);`);
      expect(hit.descriptor).toEqual({ id: 'git-remote-option-separator', file, line: 1 });
    }
  });

  it('checks bounded commands, global options, assigned argv and git process argv', () => {
    expect(scan("boundedGitCommand(['-c', 'protocol.ext.allow=never', 'fetch', '--quiet', remote], 1000)")).toHaveLength(1);
    expect(scan("const args = ['clone', '--branch', branch, remote, dest]")).toHaveLength(1);
    expect(scan("execFileSync('git', ['ls-remote', remote])")).toHaveLength(1);
    expect(scan("execRead('wrapper', ['git', 'fetch', remote])")).toHaveLength(1);
    expect(scan("readGit((['fetch', remote]))")).toHaveLength(1);
    expect(scan("const args = (['clone', remote] as const)")).toHaveLength(1);
  });

  it.each(['-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '-c', '--config', '--config-env', '--attr-source'])(
    'checks bounded commands, global options, assigned argv and git process argv with %s', flag => {
      for (const command of ['fetch', 'clone', 'ls-remote']) {
        const argv = `['${flag}', dir, '${command}', remote]`;
        for (const source of [
          `boundedGitCommand(${argv}, 1000)`,
          `const args = ${argv}`,
          `execFileSync('git', ${argv})`,
          `function args() { return ${argv}; }`,
          `args = ${argv}`,
          `const options = { args: ${argv} }`,
          `const args = ready ? ${argv} : []`,
          `const args = ready ? [] : ${argv}`,
        ]) expect(scan(source), source).toHaveLength(1);
        expect(scan(`readGit(['${flag}', dir, '${command}', '--', remote])`)).toEqual([]);
        expect(scan(`readGit(['${flag}', '--', '${command}', remote])`)).toHaveLength(1);
        expect(scan(`readGit(['-C', dir, '--git-dir', gitDir, '${command}', remote])`)).toHaveLength(1);
      }
    },
  );

  it.each([
    ['template global option', '`--git-dir=${dir}`'],
    ['concatenated global option', "'--git-dir=' + dir"],
    ['split global option prefix', "'--' + 'git-dir=' + dir"],
    ['escaped global option prefix', "'\\x2d\\x2dgit-dir=' + dir"],
    ['wrapped global option', "(('--git-dir=' + dir) as string)"],
    ['conditional global option', "ready ? `--git-dir=${dir}` : '--git-dir=' + other"],
    ['leading spread', '...pins'],
    ['spread after a global option', "'-C', dir, ...pins"],
    ['spread in a global value slot', "'-C', ...pins"],
  ])('checks transport addresses after %s', (_name, prefix) => {
    for (const command of ['fetch', 'clone', 'ls-remote']) {
      expect(scan(`readGit([${prefix}, '${command}', remote])`)).toHaveLength(1);
      expect(scan(`execRead('wrapper', ['git', ${prefix}, '${command}', remote])`)).toHaveLength(1);
      expect(scan(`readGit([${prefix}, '${command}', '--', remote])`)).toEqual([]);
    }
  });

  it('does not treat command option prefixes or earlier option values as a transport command', () => {
    expect(scan("readGit(['fetch', `--${name}`, remote])")).toHaveLength(1);
    expect(scan("readGit(['-C', 'fetch', 'status', remote])")).toEqual([]);
    expect(scan("readGit(['--git-dir', 'clone', 'status', remote])")).toEqual([]);
    expect(scan("readGit(['-C', dir, 'status', 'fetch', remote])")).toEqual([]);
  });

  it.each([
    ['fetch', '--deepen'],
    ['ls-remote', '--sort'],
    ['clone', '-u'],
  ])('checks %s addresses after the value of %s', (command, flag) => {
    expect(scan(`readGit(['${command}', '${flag}', 'value', remote])`)).toHaveLength(1);
    expect(scan(`readGit(['${command}', '${flag}', value, remote])`)).toHaveLength(1);
    expect(scan(`readGit(['${command}', '${flag}', '--', remote])`)).toHaveLength(1);
    expect(scan(`readGit(['${command}', '${flag}', value, '--', remote])`)).toEqual([]);
  });

  it('checks the address right after fetch -u, which takes no value', () => {
    expect(scan("readGit(['fetch', '-u', remote])")).toHaveLength(1);
    expect(scan("readGit(['fetch', '-u', '--', remote])")).toEqual([]);
  });

  it('allows separators, option values, literal remotes and computed refspecs after a literal remote', () => {
    for (const source of [
      "readGit(['fetch', '--upload-pack', pack, '--', remote, ...refs])",
      "readGit(['fetch', '--upload-pack=git-upload-pack', '--', remote])",
      "readGit(['clone', ...options, '--', remote, destination])",
      "readGit((['fetch', ('--'), remote]))",
      "readGit(['ls-remote', tags ? '--tags' : '--heads', '--', remote])",
      "readGit(['fetch', 'origin', branch])",
      "readGit(['clone', 'https://example.invalid/repo', destination])",
      "readGit(['fetch', '--all'])",
      "// readGit(['fetch', remote])\nconst text = \"readGit(['clone', remote])\"",
      "const names = new Set(['fetch', 'clone', 'ls-remote'])",
    ]) expect(scan(source), source).toEqual([]);
  });

  it('does not mistake an option value of -- for the separator', () => {
    expect(scan("readGit(['fetch', '--upload-pack', '--', remote])")).toHaveLength(1);
    expect(scan("readGit(['clone', ...options, '--upload-pack', '--', remote])")).toHaveLength(1);
    expect(scan("readGit(['clone', ...options, remote, '--'])")).toHaveLength(1);
  });

  it('counts existing violations so a second copy cannot borrow their baseline exemption', () => {
    const existing = "readGit(['fetch', remote]);";
    expect(scan(`\n${existing}`, existing)).toEqual([]);
    expect(scan(`${existing}\n${existing}`, existing)).toHaveLength(1);
    expect(scan("readGit(['clone', remote]);", existing)).toHaveLength(1);
  });

  it('ignores test fixtures and pins production callers and standards wiring', () => {
    expect(rules.scanGitRemoteOptionSeparators([{ file: 'scripts/__tests__/fixture.test.mjs', content: "readGit(['fetch', remote])" }])).toEqual([]);
    const originProof = readFileSync(new URL('../lib/origin-proof.mjs', import.meta.url), 'utf8');
    expect(rules.scanGitRemoteOptionSeparators([{ file: 'scripts/lib/origin-proof.mjs', content: originProof }])).toEqual([]);
    const checker = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(checker).toMatch(/for \(const finding of scanGitRemoteOptionSeparators\(/);
    expect(checker).toContain('err(finding.message, finding.descriptor)');
  });
});
