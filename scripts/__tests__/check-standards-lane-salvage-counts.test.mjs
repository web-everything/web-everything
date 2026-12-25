// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as rules from '../check-standards-rules.mjs';

const file = 'scripts/lib/lane-salvage.mjs';
const scan = content => rules.scanUnsafeSalvageCounts([{ file, content }]);

describe('salvage commit counts require wholeCount', () => {
  it.each([
    "Number(git(dir, ['rev-list', '--count', range]).trim())",
    'Number(\n git(dir, ["rev-list", "--count", range])\n)',
    "Number(/* count */ (git(dir, ['rev-list', '--count', range])).trim())",
    "Number(execFileSync('git', ['rev-list', '--count', range]))",
    "Number(wholeCount(other) + git(dir, ['rev-list', '--count', range]))",
  ])('rejects a bare numeric conversion: %s', expression => {
    const [finding] = scan(`const count = ${expression};`);
    expect(finding.descriptor).toMatchObject({ id: 'salvage-unsafe-count', file, line: 1 });
    expect(finding.message).toContain('wholeCount');
  });

  it('allows validated counts, unrelated numbers, comments and strings', () => {
    expect(scan(`
      const count = wholeCount(git(dir, ['rev-list', '--count', range]));
      const wrapped = Number(wholeCount(git(dir, ['rev-list', '--count', range])));
      const unrelated = Number(git(dir, ['rev-parse', 'HEAD']));
      // Number(git(dir, ['rev-list', '--count', range]))
      const example = "Number(git(dir, ['rev-list', '--count', range]))";
    `)).toEqual([]);
  });

  it('restricts the rule to lane-salvage', () => {
    expect(rules.scanUnsafeSalvageCounts([{ file: 'scripts/other.mjs',
      content: "Number(git(dir, ['rev-list', '--count', range]))" }])).toEqual([]);
  });

  it('checks the production counts and is wired into the standards error feed', () => {
    expect(scan(readFileSync(new URL('../lib/lane-salvage.mjs', import.meta.url), 'utf8'))).toEqual([]);
    const checker = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(checker).toMatch(/for \(const finding of scanUnsafeSalvageCounts\(docs\)\) err\(finding\.message, finding\.descriptor\)/);
  });
});
