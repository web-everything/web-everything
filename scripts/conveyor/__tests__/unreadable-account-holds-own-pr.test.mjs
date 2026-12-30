/**
 * @file unreadable-account-holds-own-pr.test.mjs
 * @description In each listing pass, a PR whose comment accounts cannot be read is left out; the other PRs go on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultListPrs as listForAdvisory, sweepAdvisoryLabels } from '../advisory-label-sweep.mjs';
import { defaultListPrs as listForRuling, sweepRulingNeededLabels } from '../ruling-needed-sweep.mjs';
import { defaultListOpenPrs, watchStuckPrs } from '../stuck-pr-watch.mjs';
import { defaultListPrs as listForClear, runDelegatedClearHuman } from '../delegated-clear-human.mjs';

const BOT = { __typename: 'Bot', databaseId: 332649731 };
let said;
beforeEach(() => { said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true); });
afterEach(() => { vi.restoreAllMocks(); });

/** `gh` listing PR 1 (account unreadable) and PR 2 (readable). Ids are per pass: answered accounts are remembered. */
function ghFor(pass, label) {
  const rows = [1, 2].map((number) => ({ number, headRefOid: 'a'.repeat(40), labels: [{ name: label }],
    comments: [{ id: `IC_${pass}_${number}`, body: 'note', author: { login: 'web-everything' } }] }));
  return (_file, args) => {
    if (args[0] !== 'api') return JSON.stringify(rows);
    if (args.includes(`ids[]=IC_${pass}_1`)) throw new Error('gh down');
    return JSON.stringify({ data: { nodes: [{ id: `IC_${pass}_2`, author: BOT }] } });
  };
}
const held = () => said.mock.calls.filter(([line]) => String(line).includes('PR #1 held: comment accounts unreadable'));

describe('one unreadable account holds only its own PR', () => {
  it('advisory-label-sweep', () => {
    const exec = ghFor('advisory', 'red-team:clear');
    const readPr = vi.fn(() => ({ state: 'CLOSED' }));
    sweepAdvisoryLabels({ repo: 'o/r', listPrs: ({ repo }) => listForAdvisory({ exec, repo }), readPr, provider: {},
      listUnpublishedStatuses: () => [], dryRun: true });
    expect(readPr.mock.calls.map(([o]) => o.number)).toEqual([2]);
    expect(held()).toHaveLength(1);
  });
  it('ruling-needed-sweep', () => {
    const exec = ghFor('ruling', 'review:human');
    const readPr = vi.fn(() => ({ state: 'CLOSED' }));
    const out = sweepRulingNeededLabels({ repo: 'o/r', listPrs: ({ repo }) => listForRuling({ exec, repo }), readPr, provider: {} });
    expect(readPr.mock.calls.map(([o]) => o.number)).toEqual([2]);
    expect(out.map((r) => r.num)).toEqual([2]);
    expect(held()).toHaveLength(1);
  });
  it('stuck-pr-watch', () => {
    const exec = ghFor('stuck', 'review:human');
    const out = watchStuckPrs({ listPrs: () => defaultListOpenPrs({ exec, repo: 'o/r' }), readAgents: () => [], enrich: (a) => a,
      listTimelineEvents: () => [], countLiveInspections: () => 0, provider: {}, dryRun: true });
    expect(out.results.map((r) => r.num)).toEqual([2]);
    expect(held()).toHaveLength(1);
  });
  it('delegated-clear-human', async () => {
    const prs = listForClear({ repo: 'o/r', exec: ghFor('clear', 'review:human') });
    const out = await runDelegatedClearHuman({ prs, repo: 'o/r', mode: 'shadow', scoreNet: () => ({ scored: false }),
      redTeamClearAtHead: async () => false, emit: () => {} });
    expect(out.refused.map((r) => r.pr)).toEqual([2]);
    expect(out.wouldApprove).toEqual([]);
    expect(held()).toHaveLength(1);
  });
});
