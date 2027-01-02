import { describe, expect, it } from 'vitest';
import source from '../breaks/stray-origin-borrows-clone.mjs?raw';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';
import allowlist from '../../../push-gate-allowlist.json';

const file = 'scripts/conveyor/soak/breaks/stray-origin-borrows-clone.mjs';
const entry = allowlist.entries[file];

describe('the Git commands of the stray-origin replay', () => {
  it('pins every local Git command and rejects same-count push substitutions', () => {
    const sites = findRawPushes(source, file, entry.commands);
    expect(sites).toHaveLength(entry.sites);
    const calls = [...source.matchAll(/execFileSync\('git', (\[[^\n]+?\]), \{/g)];
    expect(calls).toHaveLength(entry.sites);
    for (const [call, args] of calls) {
      const mutated = source.replace(call, call.replace(args, "['push', address, 'HEAD']"));
      expect(findRawPushes(mutated, file)).toHaveLength(entry.sites);
      expect(() => findRawPushes(mutated, file, entry.commands)).toThrow(/command.*not pinned/);
    }
  });
});
