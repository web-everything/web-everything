/* Live module smoke (independent of Vitest), 2026-11-28:
 * Implementation revision: working-tree addition based on 76b78b98859e1c7288ac68c20f6d84c9b482c07d.
 * Command: node --input-type=module, stdin = the prep's “Live module smoke” script
 * (imports scripts/lib/delivery-milestone-projection.mjs and projects the captured fixture below).
 * Exit status: 0. Actual stdout (one line):
 * {"snapshotId":"capture","rows":[{"id":"m-ff3f2af58ab0194fde11ae3ee69563f86533d15862b2fc1fd5fb82afa899e783","label":"Delivery work item","topology":"known","dependencies":[{"id":"m-d0fc9383669d5875afc7768bda5c1aff79a30833943509a1937ceceecaea8c7b","label":"Delivery gate"}]}],"diagnostics":[]}
 * Red run: queued Vitest connected test failed to resolve the then-unimplemented module.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { findTestOnlyExports } from '../../check-standards-rules.mjs';
import { projectDeliveryMilestones as project } from '../delivery-milestone-projection.mjs';

const ERROR = 'Invalid delivery milestone evidence';
const ok = data => ({ outcome: 'success', observedAt: null, hash: null, data });
const fail = () => ({ outcome: 'failure', observedAt: null, hash: null, data: null });
const task = (id, after = []) => ({ id, kind: 'task', ref: id, after });
const gate = id => ({ id, kind: 'gate', ref: id, after: [] });
const plan = steps => ok({ flow: { steps }, work: steps.filter(s => s.kind === 'task').map(s => ({ id: s.ref })), rulings: steps.filter(s => s.kind === 'gate').map(s => ({ id: s.ref })) });
const endpoint = (namespace, stepId) => ({ namespace, stepId });
const edge = (from, to) => ({ from: endpoint(...from), to: endpoint(...to) });
const missing = [{ code: 'evidence_missing' }];
const invalid = [{ code: 'evidence_invalid' }];
const conflict = [{ code: 'evidence_conflict' }];
// Independent public-ID oracle, also pinned below to the prep's literal vectors.
function id(namespace, stepId) {
  const hash = createHash('sha256').update('delivery-milestone-id:v1\0');
  for (const value of [namespace, stepId]) {
    const bytes = Buffer.from(value);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    hash.update(length).update(bytes);
  }
  return `m-${hash.digest('hex')}`;
}
const dep = (ns, step, kind = 'task') => ({ id: id(ns, step), label: kind === 'gate' ? 'Delivery gate' : 'Delivery work item' });
const row = (step = 'work-1', topology = 'known', dependencies = [], kind = 'task') => ({ ...dep('dlv', step, kind), topology, dependencies });
const output = (rows = [row()], diagnostics = [], snapshotId = 'capture') => ({ snapshotId, rows, diagnostics });
function fixture() {
  return {
    snapshotId: 'capture',
    registry: ok({ entries: ['dlv', 'ext', 'other'].map(id => ({ id, references: {} })), sidecars: [{ id: 'edges', applicableNamespaces: ['dlv', 'ext'] }] }),
    plans: { dlv: plan([task('work-1')]), ext: plan([gate('gate-1')]), other: fail() },
    sidecars: { edges: ok({ edges: [edge(['dlv', 'work-1'], ['ext', 'gate-1'])] }) },
  };
}
function bare() { const f = fixture(); f.registry.data.sidecars = []; f.sidecars = {}; return f; }
function refs(f, ns) { return f.registry.data.entries.find(e => e.id === ns).references; }
function freeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }
function rejects(input) { expect(() => project(input)).toThrow(new TypeError(ERROR)); }
function sorted(values) { return values.toSorted((a, b) => a.id.localeCompare(b.id)); }

describe('delivery milestone dependency projection', () => {
  it('retains the unwired-export finding while consumer integration is deferred', () => {
    const file = 'scripts/lib/delivery-milestone-projection.mjs';
    const content = readFileSync(file, 'utf8');
    const result = findTestOnlyExports([{ file, content }]);
    expect([...result.errors, ...result.warnings].map(finding => finding.descriptor)).toEqual([
      { kind: 'test-only-export', file, export: 'projectDeliveryMilestones' },
    ]);
  });
  it('captured connected work gate projection', () => {
    const input = freeze(fixture());
    const before = JSON.stringify(input);
    expect(project(input)).toEqual({ snapshotId: 'capture', rows: [{ id: 'm-ff3f2af58ab0194fde11ae3ee69563f86533d15862b2fc1fd5fb82afa899e783', label: 'Delivery work item', topology: 'known', dependencies: [{ id: 'm-d0fc9383669d5875afc7768bda5c1aff79a30833943509a1937ceceecaea8c7b', label: 'Delivery gate' }] }], diagnostics: [] });
    expect(JSON.stringify(input)).toBe(before);
  });
  it('missing captured external plan exact object', () => { const f = fixture(); delete f.plans.ext; expect(project(f)).toEqual(output([row('work-1', 'unknown')])); });
  it('removing captured edge exact object', () => { const f = fixture(); f.sidecars.edges.data.edges = []; expect(project(f)).toEqual(output()); });
  it('captured task kind produces work milestone', () => { expect(project(bare())).toEqual(output()); });
  it('direct dependencies two hop', () => {
    const f = bare(); f.plans.dlv = plan([task('A', ['B']), task('B', ['C']), task('C')]);
    expect(project(f)).toEqual(output(sorted([row('A', 'known', [dep('dlv', 'B')]), row('B', 'known', [dep('dlv', 'C')]), row('C')])));
    f.plans.dlv.data.flow.steps.pop();
    expect(project(f)).toEqual(output(sorted([row('A', 'unknown', [dep('dlv', 'B')]), row('B', 'unknown')]), missing));
  });
  it('registry absence and failure exact objects', () => {
    const f = fixture(); f.registry = fail(); expect(project(f)).toEqual(output([], missing));
    f.registry = ok({ entries: [{ id: 'ext', references: {} }], sidecars: [] }); expect(project(f)).toEqual(output([]));
    f.plans.ext = {}; rejects(f);
  });
  it('malformed after structural cases', () => {
    for (const after of [undefined, {}, '', '\uD800']) {
      const f = bare(); f.plans.dlv.data.flow.steps[0].after = after;
      expect(project(f)).toEqual(output([row('work-1', 'unknown')], invalid));
      const g = fixture(); g.plans.ext.data.flow.steps[0].after = after;
      expect(project(g)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], invalid));
    }
    const f = bare(); delete f.plans.dlv.data.flow.steps[0].after; expect(project(f)).toEqual(output());
  });
  it('step kind and ref classification', () => {
    const f = bare(); f.plans.dlv.data.flow.steps[0].kind = null; expect(project(f)).toEqual(output([], invalid));
    f.plans.dlv = plan([task('work-1'), { id: 'note', kind: 'note' }]); expect(project(f)).toEqual(output());
    delete f.plans.dlv.data.flow.steps[0].ref; expect(project(f)).toEqual(output([], invalid));
    f.plans.dlv = plan([gate('g')]); delete f.plans.dlv.data.flow.steps[0].ref; expect(project(f)).toEqual(output([], invalid));
  });
  it('success non-object data classification', () => {
    for (const data of [undefined, null, [], true, 3, 'text']) {
      const r = fixture(); r.registry = ok(data); rejects(r);
      const p = fixture(); p.plans.dlv = ok(data); expect(project(p)).toEqual(output([], invalid));
      const s = fixture(); s.sidecars.edges = ok(data); expect(project(s)).toEqual(output([row('work-1', 'unknown')], invalid));
    }
  });
  it('namespace inventory and endpoint membership', () => {
    const f = fixture(); f.registry.data.sidecars[0].applicableNamespaces = []; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])]));
    for (const namespaces of [['dlv', 'dlv'], ['absent']]) { const g = fixture(); g.registry.data.sidecars[0].applicableNamespaces = namespaces; rejects(g); }
    const g = bare(); refs(g, 'dlv').x = endpoint('absent', 'x'); rejects(g);
    f.sidecars.edges.data.edges[0].to.namespace = 'absent'; expect(project(f)).toEqual(output([row('work-1', 'unknown')]));
  });
  it('plain objects strict targets and early maps', () => {
    const f = bare(); f.plans = Object.assign(Object.create(null), f.plans); f.sidecars = Object.create(null); f.registry.data.entries[0].references = Object.create(null); expect(project(f)).toEqual(output());
    refs(f, 'dlv').x = { ...endpoint('ext', 'gate-1'), extra: true }; rejects(f);
    for (const key of ['plans', 'sidecars']) for (const value of [null, [], 3, new Date(0)]) { const g = bare(); g.registry = fail(); g[key] = value; rejects(g); }
  });
  it('alias shadow and unavailable alias hop', () => {
    const f = bare(); refs(f, 'dlv')['work-1'] = endpoint('ext', 'gate-1'); expect(project(f)).toEqual(output([]));
    const g = bare(); refs(g, 'dlv').via = endpoint('other', 'hop'); refs(g, 'other').hop = endpoint('ext', 'gate-1'); g.plans.dlv.data.flow.steps[0].after = ['via'];
    expect(project(g)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])]));
    g.plans.other = plan([]); g.registry.data.sidecars = [{ id: 'hop-data', applicableNamespaces: ['other'] }];
    expect(project(g)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], missing));
  });
  it('surrogate scan exclusions', () => {
    const f = bare(); f.registry.hash = '\uD800'; f.plans.dlv.hash = '\uD800'; f.plans.dlv.data.unused = '\uD800'; f.plans.dlv.data.flow.steps.push({ id: 'note', kind: '\uD800', unused: '\uD800' });
    expect(project(f)).toEqual(output());
    f.plans.dlv.data.flow.steps[0].id = '\uD800'; rejects(f);
  });
  it('sidecar diagnostic edge cases', () => {
    for (const [wrapper, diagnostics] of [[fail(), missing], [ok({}), invalid]]) { const f = fixture(); f.plans.dlv = plan([]); f.sidecars.edges = wrapper; expect(project(f)).toEqual(output([], diagnostics)); }
    const f = fixture(); f.sidecars.edges.data.edges[0].from = endpoint('other', 'absent'); expect(project(f)).toEqual(output([row('work-1', 'unknown')]));
    f.registry.data.sidecars = [{ id: 'edges', applicableNamespaces: ['other'] }]; f.sidecars.edges = fail(); expect(project(f)).toEqual(output());
  });
  it('wrapper shape and outcomes reject with fixed error', () => {
    for (const key of ['registry', 'plan', 'sidecar']) for (const change of [w => { w.extra = 'canary'; }, w => { delete w.hash; }, w => { w.outcome = 'invalid'; }]) {
      const f = fixture(); change(key === 'registry' ? f.registry : key === 'plan' ? f.plans.dlv : f.sidecars.edges); rejects(f);
    }
    const f = fixture(); f.registry.data = {}; rejects(f);
    const p = fixture(); p.plans.dlv.data = {}; expect(project(p)).toEqual(output([], invalid));
    const s = fixture(); s.sidecars.edges.data = {}; expect(project(s)).toEqual(output([row('work-1', 'unknown')], invalid));
    s.sidecars.edges = fail(); expect(project(s)).toEqual(output([row('work-1', 'unknown')], missing));
  });
  it('missing wrapper is unavailable', () => { const f = bare(); delete f.plans.dlv; expect(project(f)).toEqual(output([], missing)); f.plans.dlv = undefined; rejects(f); });
  it('eligible dlv work and gate only', () => { const f = bare(); f.plans.dlv = plan([task('work-1'), gate('g')]); expect(project(f)).toEqual(output(sorted([row(), row('g', 'known', [], 'gate')]))); });
  it('external gate is dependency only', () => { expect(project(fixture())).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('reference and other kind exclusion', () => { const f = bare(); f.plans.dlv.data.flow.steps.push({ id: 'note', kind: 'note' }, { id: 'reference', kind: 'reference' }); expect(project(f)).toEqual(output()); });
  it('missing and ambiguous joins produce diagnostics', () => {
    const f = bare(); f.plans.dlv.data.work = []; expect(project(f)).toEqual(output([], missing));
    f.plans.dlv.data.work = [{ id: 'work-1' }, { id: 'work-1' }]; expect(project(f)).toEqual(output([], conflict));
  });
  it('duplicate step makes namespace unavailable', () => { const f = bare(); f.plans.dlv.data.flow.steps.push(task('work-1')); expect(project(f)).toEqual(output([], invalid)); });
  it('failed registry yields empty projection', () => { const f = fixture(); f.registry = fail(); f.plans.ext = {}; expect(project(f)).toEqual(output([], missing)); });
  it('unrelated failed plan preserves delivery row', () => { expect(project(bare())).toEqual(output()); });
  it('failed sidecar invalidates applicable external namespace', () => { const f = fixture(); f.sidecars.edges = fail(); f.plans.dlv.data.flow.steps[0].after = ['external']; refs(f, 'dlv').external = endpoint('ext', 'gate-1'); expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], missing)); });
  it('missing and malformed sidecars invalidate applicable namespaces', () => { for (const malformed of [false, true]) { const f = fixture(); if (malformed) f.sidecars.edges = ok({ edges: [{}] }); else delete f.sidecars.edges; expect(project(f)).toEqual(output([row('work-1', 'unknown')], malformed ? invalid : missing)); } });
  it('externally keyed edge traverses from origin', () => { const f = fixture(); f.registry.data.sidecars[0].applicableNamespaces = ['other']; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('alias resolves exact target', () => { const f = bare(); refs(f, 'dlv').alias = endpoint('ext', 'gate-1'); f.plans.dlv.data.flow.steps[0].after = ['alias']; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('omitted after is known empty', () => { const f = bare(); delete f.plans.dlv.data.flow.steps[0].after; expect(project(f)).toEqual(output()); });
  it('unresolved endpoint is unknown', () => { const f = bare(); f.plans.dlv.data.flow.steps[0].after = ['absent']; expect(project(f)).toEqual(output([row('work-1', 'unknown')], missing)); });
  it('transitive failure is unknown', () => { const f = fixture(); f.plans.ext.data.flow.steps[0].after = ['absent']; expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], missing)); });
  it.each(['complete', 'cycle', 'missing', 'invalid', 'shared'])('deep dependency chain: %s', ending => {
    const f = bare();
    // Exceed the call stack even when the test runner has warmed up traversal.
    const depth = 12000;
    const steps = Array.from({ length: depth }, (_, i) => task(`s${i}`, i < depth - 1 ? [`s${i + 1}`] : []));
    refs(f, 'dlv').external = endpoint('ext', 's0');
    f.plans.dlv.data.flow.steps[0].after = ['external'];
    if (ending === 'cycle') steps.at(-1).after = ['s0'];
    if (ending === 'missing') steps.at(-1).after = ['absent'];
    if (ending === 'invalid') steps.at(-1).after = {};
    // The root's second edge revisits a completed subtree, which is not a cycle.
    if (ending === 'shared') steps[0].after.push(`s${depth - 1}`);
    f.plans.ext = plan(steps);
    const diagnostics = { complete: [], cycle: conflict, missing, invalid, shared: [] }[ending];
    expect(project(f)).toEqual(output([row('work-1', diagnostics.length ? 'unknown' : 'known', [dep('ext', 's0')])], diagnostics));
  });
  it('cycle is unknown', () => { const f = bare(); f.plans.dlv.data.flow.steps[0].after = ['work-1']; expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('dlv', 'work-1')])], conflict)); });
  it('unrelated sidecar failure does not affect row', () => { const f = bare(); f.registry.data.sidecars = [{ id: 'no', applicableNamespaces: ['other'] }]; f.sidecars.no = fail(); expect(project(f)).toEqual(output()); });
  it('opaque ID vectors', () => {
    expect(id('dlv', 'work-1')).toBe('m-ff3f2af58ab0194fde11ae3ee69563f86533d15862b2fc1fd5fb82afa899e783'); expect(id('ext', 'gate-1')).toBe('m-d0fc9383669d5875afc7768bda5c1aff79a30833943509a1937ceceecaea8c7b');
    const f = bare(); f.plans.dlv = plan([task('é😀'), task('é😀')]); expect(project(f)).toEqual(output(sorted([row('é😀'), row('é😀')])));
    f.plans.dlv.data.flow.steps[0].id = '\uDFFF'; rejects(f);
  });
  it('returned arrays are sorted without test sorting', () => {
    const f = bare(); f.plans.dlv = plan([task('work-1', ['z', 'a']), task('z'), task('a')]);
    // Compare fixed ordering directly; 91… (z) precedes f3… (a), then ff… (work-1).
    expect(id('dlv', 'z')).toBe('m-9159dec1b2466da8779be864ab9fb53732045ad6d1aacf268c02b86589ec0021');
    expect(id('dlv', 'a')).toBe('m-f3bd08bfff97c851752ec844b6928d611f9f00534de4811ba9151f52aa961471');
    expect(project(f)).toEqual(output([row('z'), row('a'), row('work-1', 'known', [dep('dlv', 'z'), dep('dlv', 'a')])]));
  });
  it('public canaries and fixed errors', () => { const f = fixture(); f.registry.data.title = 'SECRET'; f.plans.dlv.data.work[0].title = 'SECRET'; f.sidecars.edges.data.edges[0].title = 'SECRET'; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); f.snapshotId = 'SECRET bad'; rejects(f); });
  it('output shape', () => { expect(project(fixture())).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('diagnostics deduplicate', () => { const f = bare(); f.plans.dlv.data.flow.steps[0].after = ['x', 'y', 'work-1']; f.registry.data.sidecars.push({ id: 'bad', applicableNamespaces: ['dlv'] }); f.sidecars.bad = ok(null); expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('dlv', 'work-1')])], [...missing, ...invalid, ...conflict])); });
  it('frozen input remains unchanged', () => { const f = freeze(fixture()); const before = JSON.stringify(f); project(f); expect(JSON.stringify(f)).toBe(before); });
  it('validation precedence for ignored and retained evidence', () => {
    const f = bare(); f.plans.ignored = { data: { id: '\uD800' } }; f.sidecars.ignored = { data: { id: '\uD800' } }; expect(project(f)).toEqual(output());
    f.plans.other = ok(null); f.plans.ext = {}; rejects(f);
    f.plans.ext = ok(null); f.plans.dlv.data.flow.steps[0].id = '\uD800'; f.sidecars = {}; rejects(f);
    const g = fixture(); g.plans.dlv = ok(null); g.sidecars.edges = {}; rejects(g);
  });
  it('invalid nested identifiers precedence', () => {
    for (const mutate of [f => { f.plans.ext.data.work = [{ id: '\uD800' }]; f.plans.ext.data.flow = null; }, f => { f.sidecars.edges.data.edges = [{ from: { namespace: '\uD800', stepId: 'x' } }]; }, f => { refs(f, 'dlv').bad = { namespace: 'ext', stepId: '\uD800', extra: true }; }]) { const f = fixture(); mutate(f); rejects(f); }
    const f = bare(); f.plans.dlv.data.work[0].id = ''; expect(project(f)).toEqual(output([], invalid));
    const g = fixture(); g.sidecars.edges.data.edges[0].to.stepId = ''; expect(project(g)).toEqual(output([row('work-1', 'unknown')], invalid));
  });
  it('endpoint joins and unsupported kinds', () => {
    const f = fixture(); f.plans.ext.data.rulings = []; expect(project(f)).toEqual(output([row('work-1', 'unknown')], missing));
    f.plans.ext.data.rulings = [{ id: 'gate-1' }, { id: 'gate-1' }]; expect(project(f)).toEqual(output([row('work-1', 'unknown')], conflict));
    f.plans.ext.data.flow.steps[0].kind = 'note'; expect(project(f)).toEqual(output([row('work-1', 'unknown')], missing));
  });
  it('alias collision and sidecar canonicalization', () => { const f = fixture(); refs(f, 'dlv').source = endpoint('dlv', 'work-1'); refs(f, 'ext').target = endpoint('ext', 'gate-1'); f.sidecars.edges.data.edges = [edge(['dlv', 'source'], ['ext', 'target'])]; f.plans.dlv.data.flow.steps.push(task('source')); expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('resolved direct dependency survives transitive failure', () => { const f = fixture(); f.plans.ext.data.flow.steps[0].after = ['gone']; expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], missing)); });
  it('duplicate canonical dependency sources', () => { const f = fixture(); refs(f, 'dlv').a = endpoint('ext', 'gate-1'); refs(f, 'dlv').b = endpoint('ext', 'gate-1'); f.plans.dlv.data.flow.steps[0].after = ['a', 'b', 'a']; f.sidecars.edges.data.edges.push(f.sidecars.edges.data.edges[0]); expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('alias cycle exact object', () => { const f = bare(); refs(f, 'dlv').a = endpoint('ext', 'b'); refs(f, 'ext').b = endpoint('dlv', 'a'); f.plans.dlv.data.flow.steps[0].after = ['a']; expect(project(f)).toEqual(output([row('work-1', 'unknown')], conflict)); });
  it('input order permutations exact object', () => { const f = fixture(); f.registry.data.entries.reverse(); f.plans = { other: f.plans.other, ext: f.plans.ext, dlv: f.plans.dlv }; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('invalid calendar dates', () => { for (const value of ['2026-02-29T00:00:00Z', '2026-04-31T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00.1234Z']) { const f = fixture(); f.registry.observedAt = value; rejects(f); } const f = fixture(); f.registry.observedAt = '2024-02-29T23:59:59.12Z'; expect(project(f)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])])); });
  it('outcome data incompatibility', () => { for (const key of ['registry', 'plan', 'sidecar']) { const f = fixture(); const wrapper = key === 'registry' ? f.registry : key === 'plan' ? f.plans.dlv : f.sidecars.edges; wrapper.outcome = 'failure'; rejects(f); } });
  it('metadata types', () => { for (const key of ['registry', 'plan', 'sidecar']) for (const [field, value] of [['hash', ''], ['hash', 3], ['observedAt', 3], ['observedAt', undefined]]) { const f = fixture(); (key === 'registry' ? f.registry : key === 'plan' ? f.plans.dlv : f.sidecars.edges)[field] = value; rejects(f); } });
  it('invocation keys', () => { for (const f of [null, [], {}, { ...fixture(), extra: true }, { ...fixture(), snapshotId: '' }, { ...fixture(), snapshotId: 'a'.repeat(65) }]) rejects(f); const f = fixture(); delete f.sidecars; rejects(f); });
  it('duplicate inventory IDs', () => { const f = fixture(); f.registry.data.sidecars.push({ id: 'edges', applicableNamespaces: [] }); rejects(f); const g = fixture(); g.registry.data.entries.push({ id: 'dlv', references: {} }); rejects(g); });
  it('malformed after', () => { const f = bare(); f.plans.dlv.data.flow.steps[0].after = {}; expect(project(f)).toEqual(output([row('work-1', 'unknown')], invalid)); });
  for (const cycle of [false, true]) it(`unresolved sidecar origin ${cycle ? 'alias cycle' : 'missing step'}`, () => {
    const f = fixture(); f.plans.dlv = plan([task('work-1'), task('B', ['work-1']), task('C', ['external'])]); refs(f, 'dlv').external = endpoint('ext', 'gate-1');
    f.sidecars.edges.data.edges = [edge(['ext', 'gone'], ['ext', 'gate-1'])]; if (cycle) refs(f, 'ext').gone = endpoint('ext', 'gone');
    f.plans.other = plan([task('unrelated')]);
    expect(project(f)).toEqual(output(sorted([row('work-1', 'unknown'), row('B', 'unknown', [dep('dlv', 'work-1')]), row('C', 'unknown', [dep('ext', 'gate-1', 'gate')])]), cycle ? conflict : missing));
  });
  it('after identifier validation precedence', () => {
    for (const after of [[''], [null]]) { const f = bare(); f.plans.dlv.data.flow.steps[0].after = after; expect(project(f)).toEqual(output([], invalid)); }
    const f = bare(); f.plans.dlv.data.flow.steps[0].after = ['\uD800']; rejects(f); f.plans.dlv.data.flow.steps[0].after = {}; expect(project(f)).toEqual(output([row('work-1', 'unknown')], invalid));
  });
  it('unavailable delivery plan diagnostics', () => { for (const value of [fail(), ok(null)]) { const f = bare(); f.plans.dlv = value; expect(project(f)).toEqual(output([], value.outcome === 'failure' ? missing : invalid)); } });
  it('sidecar diagnostics', () => { for (const wrapper of [fail(), ok(null)]) { const f = fixture(); f.sidecars.edges = wrapper; expect(project(f)).toEqual(output([row('work-1', 'unknown')], wrapper.outcome === 'failure' ? missing : invalid)); } });
  it('unresolved endpoint diagnostics', () => { const f = fixture(); f.plans.ext = fail(); expect(project(f)).toEqual(output([row('work-1', 'unknown')])); f.plans.ext = plan([]); expect(project(f)).toEqual(output([row('work-1', 'unknown')], missing)); });
  it('cycle diagnostics', () => { const f = fixture(); refs(f, 'ext').back = endpoint('dlv', 'work-1'); f.plans.ext.data.flow.steps[0].after = ['back']; expect(project(f)).toEqual(output([row('work-1', 'unknown', [dep('ext', 'gate-1', 'gate')])], conflict)); });
  it('sparse identifier arrays fail closed', () => {
    const f = bare(); f.plans.dlv.data.flow.steps[0].after = Array(1); expect(project(f)).toEqual(output([], invalid));
    const g = fixture(); g.registry.data.sidecars[0].applicableNamespaces = Array(1); rejects(g);
  });
  it('sparse sidecar edges are malformed evidence', () => { const f = fixture(); f.sidecars.edges.data.edges = Array(1); expect(project(f)).toEqual(output([row('work-1', 'unknown')], invalid)); });
  it('null prototype evidence records', () => {
    const f = fixture(); const nullObject = value => Object.assign(Object.create(null), value);
    f.registry = nullObject(f.registry); f.registry.data = nullObject(f.registry.data);
    for (const entry of f.registry.data.entries) entry.references = nullObject(entry.references);
    refs(f, 'dlv').link = nullObject(endpoint('ext', 'gate-1'));
    f.plans.dlv = nullObject(f.plans.dlv); f.plans.dlv.data = nullObject(f.plans.dlv.data); f.plans.dlv.data.flow = nullObject(f.plans.dlv.data.flow);
    f.plans.dlv.data.flow.steps[0] = nullObject(f.plans.dlv.data.flow.steps[0]);
    expect(project(nullObject(f))).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])]));
  });
  it('own property identifiers', () => {
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const f = bare(); f.registry.data.entries.push({ id: name, references: {} }); f.plans = Object.assign(Object.create(null), f.plans); f.plans[name] = plan([gate(name)]);
      f.plans.dlv = plan([task(name)]); f.registry.data.entries[0].references = Object.create(null); refs(f, 'dlv').alias = endpoint(name, name); f.plans.dlv.data.flow.steps[0].after = ['alias'];
      f.registry.data.sidecars = [{ id: name, applicableNamespaces: ['dlv'] }]; f.sidecars = Object.create(null); f.sidecars[name] = ok({ edges: [] });
      expect(project(f)).toEqual(output([row(name, 'known', [dep(name, name, 'gate')])]));
      f.sidecars = {}; expect(project(f)).toEqual(output([row(name, 'unknown', [dep(name, name, 'gate')])], missing));
      f.registry.data.sidecars = []; f.plans = { dlv: f.plans.dlv }; expect(project(f)).toEqual(output([row(name, 'unknown')]));
      const g = bare(); g.plans.dlv.data.flow.steps[0].after = [name]; expect(project(g)).toEqual(output([row('work-1', 'unknown')], missing));
      Object.defineProperty(refs(g, 'dlv'), name, { enumerable: true, value: endpoint('ext', 'gate-1') }); expect(project(g)).toEqual(output([row('work-1', 'known', [dep('ext', 'gate-1', 'gate')])]));
    }
  });
});
