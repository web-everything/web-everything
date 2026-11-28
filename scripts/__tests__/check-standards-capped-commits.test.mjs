// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { scanCappedCommitViews } from '../check-standards-rules.mjs';

const file = 'scripts/merge-ai-prs.mjs';
const scan = content => scanCappedCommitViews([{ file, content }]);
describe('capped commit views cannot enter drain authorship', () => {
  it.each([
    "['pr', 'view', num, '--json', 'number,commits']",
    "['pr', 'view', num, '--json=number,commits']",
    "[...prefix, ...(fields ? ['--json', fields.join(',')] : ['--json', `number,commits`])]",
    "['pr', 'view', num, '--json', 'number, commits ']",
  ])(
    'rejects a capped view argv: %s', argv => {
      expect(scan(`async function fresh() { return gh(${argv}); }`)).toHaveLength(1);
    });
  it('allows metadata-only views and ignores comments and other files', () => {
    expect(scan(`// gh(['pr','view',num,'--json','commits'])\ngh(['pr','view',num,'--json','number,headRefOid']);`)).toEqual([]);
    expect(scanCappedCommitViews([{ file: 'scripts/other.mjs', content: "gh(['pr','view',num,'--json','commits'])" }])).toEqual([]);
  });
  it('the production drain requests metadata only; authorship comes from the paged reader', () => {
    expect(scan(readFileSync(new URL('../merge-ai-prs.mjs', import.meta.url), 'utf8'))).toEqual([]);
  });
  it('the standards entrypoint reports capped-commit findings through its error channel', () => {
    const checker = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(checker).toMatch(/for \(const finding of scanCappedCommitViews\(docs\)\) err\(finding\.message, finding\.descriptor\)/);
  });
});
