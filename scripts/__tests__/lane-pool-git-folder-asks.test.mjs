// Where the pool asks whether a lane's git folder is its own: before each repair, which runs a git of its own, and again
// on every pass of a watch. Each function is cut out of the script, so that only its own order is asked.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, basename, dirname, resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'scripts/lane-pool.mjs'), 'utf8');
/** The text from `head` to the first closing brace at `indent`. */
const cut = (head, indent = '') => {
  const from = source.indexOf(head);
  expect(from, head).toBeGreaterThan(-1);
  const end = `\n${indent}}`;
  return source.slice(from, source.indexOf(`${end}${indent ? ';' : ''}\n`, from) + end.length);
};
const build = (body, names) => new Function(...Object.keys(names), `return (${body});`)(...Object.values(names));
const refused = () => { throw new Error('not its own'); };

describe('the question before a repair', () => {
  it('comes first after a failed fetch', () => {
    const healLaneRefs = vi.fn();
    const fetchOriginHealing = build(cut('function fetchOriginHealing'), {
      laneDir: () => 'lane', ensureAlternatesFor: () => {}, healSharedStoreFor: () => false,
      fetchOriginPruneWithRetry: () => { throw new Error('made-up failure'); },
      refuseForeignGitDir: refused, diagnoseLane: () => ({ ok: false, problems: [] }),
      looksLikeCorruption: () => true, msgOf: (e) => e.message, log: () => {}, healLaneRefs, recloneLane: () => {},
    });
    expect(() => fetchOriginHealing({}, 1)).toThrow('not its own');
    expect(healLaneRefs).not.toHaveBeenCalled();
  });

  it('comes first where an unhealthy clone is repaired', () => {
    const healLaneRefs = vi.fn();
    const repair = build(cut('const repairUnhealthyClone = () => {', '    ').replace('const repairUnhealthyClone = ', ''), {
      dir: 'lane', chosen: 1, repo: {}, refuseForeignGitDir: refused, diagnoseLane: () => ({ ok: false, problems: [] }),
      log: () => {}, healLaneRefs, recloneLane: () => {}, fetchForReset: () => {}, fetchedSpecs: null,
    });
    expect(repair).toThrow('not its own');
    expect(healLaneRefs).not.toHaveBeenCalled();
  });
});

describe('the whole git folder', () => {
  const asker = (watch) => {
    const leadsOut = vi.fn(() => null);
    const foreignGitDir = build(cut('function foreignGitDir'), {
      POOL_ROOT: '/made-up', WALKED_GIT_DIRS: new Set(), flags: { watch },
      lstatSync: (path) => {
        if (path.endsWith('commondir')) throw Object.assign(new Error('none'), { code: 'ENOENT' });
        return { isDirectory: () => true };
      },
      join, basename, dirname, leadsOut,
    });
    return { leadsOut, ask: () => foreignGitDir('/made-up/pool/lane-1') };
  };

  it.each([['one command', false, 2], ['a watch', true, Infinity]])('is gone through as deep as %s needs', (_name, watch, later) => {
    const { leadsOut, ask } = asker(watch);
    expect([ask(), ask()]).toEqual([false, false]);
    // From end to end the first time; on a later call of one command, two levels and the refs and their logs.
    expect(leadsOut.mock.calls.map((call) => call[1])).toEqual([Infinity, later]);
  });
});
