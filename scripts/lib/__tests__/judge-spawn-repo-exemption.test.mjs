// @vitest-environment node
// Static fixture inputs: no filesystem scans, host commands, clock or cwd reads.
import { describe, expect, it } from 'vitest';
import source from '../judge-spawn.mjs?raw';
import allowlist from '../we-only-checks.json';
import { scanMultiRepo, validateAllowlist } from '../multi-repo-scan.mjs';

const file = 'scripts/lib/judge-spawn.mjs';
const repoLiteral = 'web-everything/web-everything';
const entry = allowlist.find(candidate => candidate.file === file);
const scan = text => scanMultiRepo(text, { file, allowlist });

describe('judge-spawn repository exemption (DISK-HYGIENE.S2)', () => {
  it('exempts only the exact probe repository literal, never the whole file', () => {
    expect(entry).toMatchObject({ file, repoLiteral });
    expect(validateAllowlist([entry], new Map([[file, source]]))).toEqual([]);
    expect(scan(source)).toEqual([]);
  });

  it.each([
    "execFileSync('gh', ['pr', 'merge', '7702'])",
    "spawn('gh', ['pr', 'view', '7702'])",
    "execSync('gh pr merge 7702')",
    "runGhSync(['api', 'repos/{owner}/{repo}/pulls'])",
  ])('reports repo-less %s before, inside and after judge-spawn', command => {
    const guard = `probeRepo !== '${repoLiteral}'`;
    expect(source).toContain(guard);
    for (const mutated of [
      `${command};\n${source}`,
      source.replace(guard, `(${command}, ${guard})`),
      `${source}\n${command};`,
    ]) {
      expect(scan(mutated).map(({ rule }) => rule)).toEqual(['implicit-repo']);
    }
  });

  it('still reports any other repository literal', () => {
    expect(scan(`${source}\nconst other = 'frontier-ui/frontierui';`).map(({ rule }) => rule))
      .toEqual(['repo-literal']);
    expect(scan(`${source}\nconst message = '${repoLiteral} is pinned';`).map(({ rule }) => rule))
      .toEqual(['repo-literal']);
  });

  it.each([null, '', 835, false, ['web-everything/web-everything'], 'missing/repository'])
    ('rejects malformed or stale literal exemptions: %j', value => {
      expect(validateAllowlist([{ ...entry, repoLiteral: value }], new Map([[file, source]])).join())
        .toContain('repoLiteral');
    });
});
