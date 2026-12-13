import { describe, expect, it } from 'vitest';
import { QUESTION_HASH } from '../codex-audit.mjs';

const CAUSES = {
  notStacked: 'not stacked', moved: 'stacked: base ref moved', ancestor: 'stacked: not ancestor',
  unique: 'stacked: parent not unique', fork: 'stacked: parent from fork', open: 'stacked: parent not open',
  absent: 'stacked: parent audit absent', weakened: 'stacked: parent weakened unwaived',
  deep: 'stacked: chain too deep', cycle: 'stacked: cycle',
  pr: 'stacked: unreadable pr', ledger: 'stacked: unreadable ledger',
  ancestry: 'stacked: unreadable ancestry', ref: 'stacked: unreadable ref',
  policy: 'stacked: unreadable stack-policy',
};
// A variable specifier defers missing-module resolution until each individual test runs.
const RESOLVER_MODULE = '../audit-stacked-base.mjs';
const NOW = Date.parse('2020-01-01T00:00:00Z'), MAIN = '0'.repeat(40), CHILD = 'c'.repeat(40);
const parents = ['1', '2', '3', '4', '5'].map(digit => digit.repeat(40));
const parentRef = i => `lane/p${i + 1}`;
const audit = (head, base, over = {}) => ({ ref: parentRef(parents.indexOf(head)), head, base,
  verdict: 'NOT WEAKENED', findings: [], questionHash: QUESTION_HASH, at: new Date(NOW).toISOString(), ...over });
function snapshot(levels = 1, depth = levels) {
  const refs = { main: MAIN }, prs = {}, ancestry = { [`${MAIN}..origin/main`]: true }, records = [];
  for (let i = 0; i < levels; i++) {
    const head = parents[i], ref = parentRef(i), base = parents[i + 1];
    refs[ref] = head;
    prs[ref] = [{ number: 41 + i, state: 'OPEN', headRefName: ref, headRefOid: head,
      isCrossRepository: false, baseRefName: i + 1 < levels ? parentRef(i + 1) : 'main' }];
    ancestry[`${head}..${i ? parents[i - 1] : CHILD}`] = true;
    ancestry[`${head}..origin/main`] = false;
    records.push(audit(head, i + 1 < levels ? base : MAIN));
  }
  return { repo: 'fixture/project', head: CHILD, baseRef: parentRef(0), depth, now: NOW,
    priorQuestionHashes: [], refs, prs, ancestry, records, waivers: [] };
}
const stacked = depth => ({ kind: 'stacked', base: parents[0], reason: `stacked:parent #41 ${parents[0]}`,
  parent: { number: 41, ref: parentRef(0), head: parents[0] }, depth });
const fallback = cause => ({ kind: 'fallback', base: 'origin/main', reason: `fallback:${cause}` });
const refuse = cause => ({ kind: 'refuse', cause });
const exactWaiver = () => ({ ref: parentRef(0), sha: parents[0], findings: ['missing guard'], ruling: 'R123' });

describe('resolveStackedBase snapshot contract', () => {
  it('T3 returns the exact one-parent stacked shape [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase(snapshot())).toEqual(stacked(1));
  });
  it.each([undefined, 'main'])('T3 baseRef %j is not stacked [red]', async baseRef => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase({ ...snapshot(), baseRef })).toEqual(fallback(CAUSES.notStacked));
  });
  it('T3 unreadable PRs return the exact refusal shape [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase({ ...snapshot(), prs: { error: 'reader failed' } })).toEqual(refuse(CAUSES.pr));
  });
  it('T4 walks two audited parent levels under depth 2 [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase(snapshot(2))).toEqual(stacked(2));
  });
  it('T5 refuses to count an unaudited parent [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase({ ...snapshot(), records: [] })).toEqual(fallback(CAUSES.absent));
  });
  it.each([
    ['unwaived', []],
    ['different findings bytes', [{ ...exactWaiver(), findings: ['missing guard '] }]],
    ['another sha', [{ ...exactWaiver(), sha: parents[1] }]],
    ['another ref', [{ ...exactWaiver(), ref: parentRef(1) }]],
    ['exact ref+sha+findings and valid ruling', [exactWaiver()]],
  ])('T6 weakened parent: %s [red]', async (_name, waivers) => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot();
    input.records[0] = { ...input.records[0], verdict: 'WEAKENED', findings: ['missing guard'] };
    input.waivers = waivers;
    expect(resolveStackedBase(input)).toEqual(_name.startsWith('exact') ? stacked(1) : fallback(CAUSES.weakened));
  });
  it('T7 rejects a moved base tip [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); input.refs[parentRef(0)] = parents[1];
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.moved));
  });
  it('T8 rejects a parent that is not an ancestor of the child [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); input.ancestry[`${parents[0]}..${CHILD}`] = false;
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.ancestor));
  });
  it.each(['fork', 'duplicate'])('T9 rejects a %s parent PR [red]', async kind => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(), pr = input.prs[parentRef(0)][0];
    if (kind === 'fork') pr.isCrossRepository = true;
    else input.prs[parentRef(0)].push({ ...pr, number: 99 });
    expect(resolveStackedBase(input)).toEqual(fallback(kind === 'fork' ? CAUSES.fork : CAUSES.unique));
  });
  it.each(['CLOSED', 'MERGED'])('T10 rejects an uncovered %s parent [red]', async state => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); input.prs[parentRef(0)][0].state = state;
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.open));
  });
  it('T11 a five-level chain exceeds depth 4 [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase(snapshot(5, 4))).toEqual(fallback(CAUSES.deep));
  });
  it('T11 depth 9 refuses as unreadable policy [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase(snapshot(5, 9))).toEqual(refuse(CAUSES.policy));
  });
  it('T11 A to B to A refuses as a cycle [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(2, 4);
    input.prs[parentRef(1)][0].baseRefName = parentRef(0);
    input.records[1].base = parents[0]; input.ancestry[`${parents[0]}..${parents[1]}`] = true;
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.cycle));
  });
  it.each([
    ['pr', input => { input.prs[parentRef(0)] = { error: 'reader failed' }; }],
    ['ledger', input => { input.records = { error: 'ledger unreadable' }; }],
    ['ref', input => { input.refs[parentRef(0)] = { error: 'ref unreadable' }; }],
    ['ancestry', input => { input.ancestry[`${parents[0]}..${CHILD}`] = { error: 'git timed out' }; }],
    ['policy', input => { input.depth = undefined; }],
    ['ledger', input => { input.now = undefined; }],
    ['ledger', input => { input.now = NaN; }],
    ['ledger', input => { input.now = Infinity; }],
    ['ledger', input => { input.priorQuestionHashes = null; }],
    ['ledger', input => { input.priorQuestionHashes = {}; }],
    ['pr', input => { input.prs = { error: 'all PRs unreadable' }; }],
  ])('T12 unreadable %s input %# fails closed [red]', async (cause, change) => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); change(input);
    expect(resolveStackedBase(input)).toEqual(refuse(CAUSES[cause]));
  });
  it('T14 equal fingerprint on another head never audits the parent [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(), fingerprint = 'd'.repeat(64);
    input.records = [audit(parents[1], MAIN, { fingerprint }),
      audit(CHILD, parents[0], { ref: 'lane/child', fingerprint })];
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.absent));
  });
  it.each([
    ['tip', '1111111'], ['tip', parentRef(0)],
    ['headRefOid', '1111111'], ['headRefOid', parentRef(0)],
  ])('T15 non-40-hex %s %j never stacks [red]', async (field, value) => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot();
    if (field === 'tip') input.refs[parentRef(0)] = value;
    else input.prs[parentRef(0)][0].headRefOid = value;
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.moved));
  });
  it('T18 exactly four audited parent levels fit depth 4 [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    expect(resolveStackedBase(snapshot(4))).toEqual(stacked(4));
  });
  it('T19 an unwaived weakened grandparent blocks the audited parent and child [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(2);
    input.records[1] = { ...input.records[1], verdict: 'WEAKENED', findings: ['missing guard'] };
    input.records.push(audit(CHILD, parents[0], { ref: 'lane/child' }));
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.weakened));
  });
  it.each([
    ['missing questionHash', input => { delete input.records[0].questionHash; }],
    ['missing at', input => { delete input.records[0].at; }],
    ['unparsable at', input => { input.records[0].at = 'not-a-date'; }],
    ['malformed after older pass', input => { input.records.push({ ...input.records[0], at: 'invalid' }); }],
  ])('T26 malformed ledger: %s refuses the whole ledger [red]', async (_name, change) => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); change(input);
    expect(resolveStackedBase(input)).toEqual(refuse(CAUSES.ledger));
  });
  it('T26 a newer malformed ledger row cannot expose an older valid pass', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot();
    expect(resolveStackedBase(input)).toEqual(stacked(1));
    input.records.push({ ...input.records[0],
      at: new Date(NOW + 1_000).toISOString(), questionHash: 'invalid' });
    expect(resolveStackedBase(input)).toEqual(refuse(CAUSES.ledger));
  });
  it('T26 an exact waiver without a ruling is skipped [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot();
    input.records[0] = { ...input.records[0], verdict: 'WEAKENED', findings: ['missing guard'] };
    const waiver = exactWaiver(); delete waiver.ruling; input.waivers = [waiver];
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.weakened));
  });
  it('T27 a pass one day beyond snapshot now refuses even though the real clock is later [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); input.records[0].at = new Date(NOW + 86_400_000).toISOString();
    expect(resolveStackedBase(input)).toEqual(refuse(CAUSES.ledger));
  });
  it('T27 an unaccepted historical question never audits the parent [red]', async () => {
    const { resolveStackedBase } = await import(RESOLVER_MODULE);
    const input = snapshot(); input.records[0].questionHash = 'e'.repeat(64);
    expect(input.records[0].questionHash).not.toBe(QUESTION_HASH);
    expect(resolveStackedBase(input)).toEqual(fallback(CAUSES.absent));
  });
});
