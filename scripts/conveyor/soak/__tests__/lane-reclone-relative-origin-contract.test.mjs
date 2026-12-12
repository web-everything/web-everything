import { describe, expect, it, vi } from 'vitest';
import scenario from '../breaks/lane-reclone-relative-origin.mjs';
import source from '../breaks/lane-reclone-relative-origin.mjs?raw';
import { resolveFixPresent, validateBreakShape } from '../breaks-shape.mjs';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';
import allowlist from '../../../push-gate-allowlist.json';

const file = 'scripts/conveyor/soak/breaks/lane-reclone-relative-origin.mjs';
const entry = allowlist.entries[file];

describe('relative-origin replay registration', () => {
  it('declares the actual fix commit and resolves its ancestry without running the replay', () => {
    expect(validateBreakShape(scenario, file)).toBe(scenario);
    expect(scenario.fixPresent).toEqual({ fixCommit: scenario.fixedBy.sha });
    const git = vi.fn(() => '');
    expect(resolveFixPresent(scenario, '/fixture', { git })).toBe(true);
    expect(git).toHaveBeenCalledOnce();
    expect(git).toHaveBeenCalledWith(
      ['merge-base', '--is-ancestor', scenario.fixedBy.sha, 'HEAD'], undefined);
  });

  it('refuses missing commit and patch evidence', () => {
    const git = vi.fn(() => { throw new Error('missing local evidence'); });
    expect(resolveFixPresent(scenario, '/fixture', { git })).toBe(false);
  });

  it('pins every local Git command and rejects same-count push substitutions', () => {
    const sites = findRawPushes(source, file, entry.commands);
    expect(sites).toHaveLength(entry.sites);
    const calls = [...source.matchAll(/execFileSync\('git', (\[[^\n]+?\]), \{/g)];
    expect(calls).toHaveLength(entry.sites);
    for (const [call, args] of calls) {
      const mutated = source.replace(call, call.replace(args, "['push', origin, 'HEAD']"));
      expect(findRawPushes(mutated, file)).toHaveLength(entry.sites);
      expect(() => findRawPushes(mutated, file, entry.commands)).toThrow(/command.*not pinned/);
    }
  });
});
