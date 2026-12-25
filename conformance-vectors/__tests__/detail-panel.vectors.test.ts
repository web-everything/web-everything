import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailPanelSuite } from '../detail-panel.vectors.js';
import { LINKS, runVector, samples, type Addresses, type Kind } from './detail-panel.fixture.js';

const short = (id: string) => id.replace('detail-panel/', '');
/** The cases with a third part in their name; the model reaches no others. */
const cases = detailPanelSuite.vectors.filter((v) => /^detail-panel\/[a-z]+\/[a-z-]+\/[a-z-]+$/.test(v.id));
const keysOf = (v: (typeof cases)[number]) => v.observeVia;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return keysOf(v).filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../detail-panel-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('### The cases of DP-7 and DP-9'), contract.indexOf('## Not graded'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words, where: quoted(where), keys: quoted(keys) };
  });

describe('detail panel cases on the model', () => {
  it('counts', () => {
    expect(cases).toHaveLength(209);
    expect(new Set(detailPanelSuite.vectors.map((v) => v.id)).size).toBe(detailPanelSuite.vectors.length);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    const got = runVector(v);
    expect(got).not.toBe('not-run');
    expect(broken(v, got as Record<string, unknown>)).toEqual([]);
  });

  const kinds: Array<[string, Kind, RegExp | null]> = [
    ['reads ahead', { readsAhead: true }, /^loading\/(failure-and-retry|late-answer-cannot-replace-current)\/|^loading\/title-and-status\/(while-loading|read|failed)$|^api\/load-lifecycle\/(answer-|a-|none|abort-)|^api\/styling-contract\/pieces-(while-loading|after-a-failure)$|^shared\/plain-parts-and-record-rules\/(targets|contrast)-after-a-failure$/],
    ['asks with the browser box', { browserBox: true }, /^unsaved\/restore-before-confirmation\/back(-after-a-link)?$/],
    ['builds no drag', { noDrag: true }, /^closing\/drag\//],
    ['was on no device', { noDevice: true }, /\/to-the-(record-before|list|list-leaves-no-step)$/],
    ['keeps what is shown on a Forward', { forwardStays: true }, null],
    ['puts the list under a shared record', { listUnderShared: true }, null],
    ['gets no focus from a click', { clickGivesNoFocus: true }, null],
  ];
  it.each(kinds)('a right part that %s fails nothing', (_, kind, notRun) => {
    const skipped: string[] = [];
    const missed: Array<[string, string[]]> = [];
    for (const v of cases) {
      const got = runVector(v, undefined, kind);
      if (got === 'not-run') skipped.push(short(v.id));
      else if (broken(v, got).length) missed.push([short(v.id), broken(v, got)]);
    }
    expect(missed).toEqual([]);
    expect(skipped).toEqual(cases.map((v) => short(v.id)).filter((id) => notRun?.test(id)));
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual(Object.keys(samples).sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s breaks its keys in each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      const due = line.keys.filter((key) => keysOf(v!).includes(key));
      const got = runVector(v!, samples[words]);
      expect(got, name).not.toBe('not-run');
      const wrong = broken(v!, got as Record<string, unknown>);
      expect(due.length, name).toBeGreaterThan(0);
      expect([name, due.filter((key) => !wrong.includes(key))]).toEqual([name, []]);
    }
  });

  it('the model reads the addresses of the link cases as the contract gives them', () => {
    const table = contract.slice(contract.indexOf('| Id | Trail `Jobs`'), contract.indexOf('**For the cases of the element'));
    const value = (cell: string) => (cell === 'empty' ? '' : cell.replace(/`/g, '').replace('{tab}', '\t'));
    const given = Object.fromEntries(table.split('\n').filter((line) => line.startsWith('| `')).map((line) => {
      const [, id, jobs, orders, page] = line.split('|').map((cell) => cell.trim());
      const entries: Addresses['trail'] = [['Jobs', value(jobs)]];
      if (orders !== '-') entries.push(orders === 'none' ? ['Orders'] : ['Orders', value(orders)]);
      return [value(id), page === '-' ? { trail: entries } : { trail: entries, page: value(page) }];
    }));
    expect(given).toEqual(LINKS);
  });

  it.each(cases.filter((v) =>
    /^detail-panel\/links\/other-schemes-and-disguised-spellings\/(data|vbscript|mail|mixed-case|tab-split)$/.test(v.id)
    || /^detail-panel\/links\/address-with-password\/(password|name-only)$/.test(v.id),
  ))('a drawn unsafe address remains ineligible to open: $id', (v) => {
    for (const fault of ['trailDrawn', 'pageDrawn'] as const) {
      const got = runVector(v, fault);
      expect(got).toMatchObject({ unsafeLinks: 1, saysNotAllowed: 1, opened: false });
    }
  });

  it('no case of history asks for a count of steps after going back', () => {
    const asksAfterBack = cases.filter((v) => keysOf(v).includes('stepsAdded')
      && (v.steps as Array<{ do: string }>).some((step) => /^(back|panel-back|dismiss)$/.test(step.do)))
      .map((v) => short(v.id))
      .filter((id) => !id.startsWith('unsaved/'));
    expect(asksAfterBack).toEqual([]);
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => keysOf(v)
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
