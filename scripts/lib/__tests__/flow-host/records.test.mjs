// @vitest-environment node
import { it, expect } from 'vitest';
import { canonicalize } from '../../flow-host/canonical.mjs';
import { tickRecord, parityRow, stepSetText, STATEMENT_T, EVIDENCE_T } from '../../flow-host/records.mjs';
import { canonical, makeRules } from './dmn-rules.snapshot.mjs';
import { R, bases, vectors, resolve, readFixture } from './vector-resolve.mjs';

const meta = Object.fromEntries(['producedAt', 'producer', 'provenanceTier'].map((key) => [key, bases.row.predicate[key]]));
const schema = readFixture('./dmn-schema.json').$defs;
const evidence = readFixture('./dmn-evidence-schema.json').$defs;
const clone = structuredClone;
const ref = { uri: 'urn:finding:one', digest: { sha256: 'a'.repeat(64) } };
function throwsAt(action, reason, path) {
  let error;
  try { action(); } catch (caught) { error = caught; }
  expect(error, `${reason} ${path}`).toBeInstanceOf(Error);
  expect(error).toMatchObject({ reason, path });
}
function withSteps(plan, actual) {
  return { ...R(58), plan, actual: actual.map((step) => ({ step })) };
}

it('canonical-agrees', () => {
  for (const entry of vectors.vectors) {
    const input = resolve(entry.input);
    expect(canonicalize(input), entry.id).toBe(canonical(input));
  }
});
it('canonical-key-order', () => {
  const input = Object.fromEntries(['b', 'a', 'B', 'é', '😀', 'ﬁ'].map((key) => [key, 1]));
  const wanted = '{"B":1,"a":1,"b":1,"é":1,"😀":1,"ﬁ":1}';
  expect(canonicalize(input)).toBe(wanted);
  expect(canonicalize(input)).toBe(canonical(input));
});
it('canonical-throws', () => {
  for (const input of [1.5, NaN, Infinity, undefined, () => {}, '\ud800', { '\udfff': true }, { value: undefined }, new Map()]) expect(() => canonicalize(input)).toThrow('non-canonical');
  const cycle = {}; cycle.self = cycle;
  expect(() => canonicalize(cycle)).toThrow('non-canonical');
  expect(canonicalize({ emoji: '😀', values: [null, true, false, -0, 1e21] })).toBe(canonical({ emoji: '😀', values: [null, true, false, -0, 1e21] }));
});
it('tick-members', () => {
  for (const number of [58, 59]) {
    const input = R(number), output = tickRecord(input);
    expect(output).toEqual(input);
    expect(output).not.toBe(input);
  }
  expect(tickRecord({ ...R(58), refused: { reason: 'stale-code' } }).refused).toEqual({ reason: 'stale-code' });
  for (const member of schema.tick.required) {
    const input = R(58); delete input[member];
    throwsAt(() => tickRecord(input), 'invalid-tick-field', `/${member}`);
  }
  for (const [number, path] of [[60, '/code'], [61, '/mode'], [62, '/parity']]) throwsAt(() => tickRecord(R(number)), 'invalid-tick-field', path);
  throwsAt(() => tickRecord({ ...R(58), extra: 1 }), 'invalid-tick-field', '/extra');
  throwsAt(() => tickRecord({ ...R(58), refused: { reason: 'other' } }), 'invalid-tick-field', '/refused/reason');
  throwsAt(() => tickRecord({ ...R(58), refused: { reason: 'stale-code', extra: true } }), 'invalid-tick-field', '/refused/extra');
  for (const member of ['policy', 'parity']) throwsAt(() => tickRecord({ ...R(58), [member]: { uri: 'not uri', digest: ref.digest } }), 'invalid-tick-field', `/${member}/uri`);
});
it('digest-object-shape', () => {
  const input = R(58), output = tickRecord(input);
  expect(output.code.declared).toEqual(input.code.declared);
  expect(output.code.running).toEqual(input.code.running);
  expect(tickRecord(R(79))).toEqual(R(79));
  throwsAt(() => tickRecord(R(80)), 'invalid-tick-field', '/code/declared');
  throwsAt(() => tickRecord(R(81)), 'invalid-digest', '/code/running');
  for (const digest of [`sha256:${'a'.repeat(64)}`, 'main', { sha256: 'A'.repeat(64) }, { sha256: 'a'.repeat(64), extra: 1 }]) {
    const tick = R(58); tick.code.running = digest;
    throwsAt(() => tickRecord(tick), 'invalid-digest', '/code/running');
  }
  for (const member of ['profile', 'flow', 'policy', 'parity', 'projection']) {
    const tick = R(58); tick[member] = { ...(tick[member] ?? ref), digest: 'main' };
    throwsAt(() => tickRecord(tick), 'invalid-digest', `/${member}/digest`);
  }
  const scope = R(58); scope.code.scope = 'unknown';
  throwsAt(() => tickRecord(scope), 'invalid-tick-field', '/code/scope');
  const extra = R(58); extra.code.extra = true;
  throwsAt(() => tickRecord(extra), 'invalid-tick-field', '/code/extra');
});
it('tick-is-uri', () => {
  const tick = R(58), row = parityRow(tick, meta), native = row.predicate.native;
  expect(native.tick).toBe(tick.id);
  expect(native.codeDigest).toEqual(tick.code.running);
  expect(native.flowDigest).toEqual(tick.flow.digest);
  expect(makeRules().parityAgree({ row, tick })).toEqual([]);
  throwsAt(() => parityRow({ ...tick, id: ref.digest }, meta), 'invalid-tick-id', '/id');
  native.tick = tick.code.running;
  expect(makeRules().parityAgree({ row, tick })).not.toEqual([]);
});
it('tick and row URIs refuse non-matching input', () => {
  const tick = R(58);
  expect(new RegExp(schema.absUri.pattern).test('not a uri')).toBe(false);
  throwsAt(() => tickRecord({ ...tick, id: 'not a uri' }), 'invalid-tick-id', '/id');
  throwsAt(() => parityRow({ ...tick, id: 'not a uri' }, meta), 'invalid-tick-id', '/id');
  throwsAt(() => parityRow(tick, { ...meta, producer: 'not a uri' }), 'invalid-row-meta', '');
});
it('parity-envelope', () => {
  const row = parityRow(bases.tick, meta);
  expect(Object.keys(row).sort()).toEqual([...evidence.evidence.required].sort());
  expect(row._type).toBe(STATEMENT_T);
  expect(STATEMENT_T).toBe(bases.row._type);
  expect(STATEMENT_T).toBe(evidence.evidence.properties._type.const);
  expect(row.predicateType).toBe(EVIDENCE_T);
  expect(EVIDENCE_T).toBe(bases.row.predicateType);
  expect(EVIDENCE_T).toBe(evidence.evidence.properties.predicateType.const);
  expect(row.predicate).toEqual(bases.row.predicate);
  expect(row.subject).toEqual([{ name: ['projection', 900].join(String.fromCharCode(64)), digest: bases.row.subject[0].digest }]);
  for (const member of evidence.evidencePredicate.required) expect(row.predicate).toHaveProperty(member);
  for (const member of Object.keys(row.predicate)) expect(Object.keys(evidence.evidencePredicate.properties)).toContain(member);
  expect(Object.keys(row.predicate.native)).toEqual(schema.parityNative.required);
  expect(parityRow(bases.tick, { ...meta, finding: ref }).predicate.native.finding).toEqual(ref);
  for (const bad of [{ ...meta, producedAt: undefined }, { ...meta, producedAt: '2026-11-17 21:02' }, { ...meta, producedAt: 'invalidZ' }, { ...meta, producer: 'not a uri' }, { ...meta, provenanceTier: 'gut-feel' }, { ...meta, finding: { uri: 'not uri', digest: ref.digest } }, { ...meta, finding: { ...ref, digest: 'main' } }]) expect(() => parityRow(bases.tick, bad)).toThrow('invalid-row-meta');
});
it('parity-vectors', () => {
  const inputs = vectors.vectors.filter((entry) => entry.target === 'rule:parityAgree');
  expect(inputs.length).toBeGreaterThan(0);
  for (const entry of inputs) {
    const input = resolve(entry.input), native = input.row.predicate.native;
    // With a tick, the envelope also checks identity/projection. Without a tick, the vector checks agree alone.
    const actualWant = input.tick ? parityRow(input.tick, meta).predicate.native.agree : native.plan === null || native.actual === null ? 'unknown' : stepSetText(native.plan) === stepSetText(native.actual) ? 'agree' : 'disagree';
    const computed = native.plan === null || native.actual === null ? 'unknown' : stepSetText(native.plan) === stepSetText(native.actual) ? 'agree' : 'disagree';
    expect(native.agree === computed, entry.id).toBe(actualWant === native.agree);
    expect(makeRules().parityAgree({ row: input.row }).length === 0, entry.id).toBe(native.agree === computed);
    expect(makeRules().parityAgree(input).length === 0, entry.id).toBe(entry.expect === 'valid');
  }
});
it('parity-key-only', () => {
  const A = clone(bases.tick.plan[0]);
  for (const field of ['key', 'event']) {
    const B = { ...A, [field]: `${A[field]}-changed` };
    expect(parityRow(withSteps([A], [B]), meta).predicate.native.agree).toBe('disagree');
  }
});
it('order-free', () => {
  const A = clone(bases.tick.plan[0]), B = { ...A, key: 'another' };
  const reversedMembers = Object.fromEntries(Object.entries(A).reverse());
  expect(parityRow(withSteps([A, B], [B, reversedMembers]), meta).predicate.native.agree).toBe('agree');
});
it('duplicate-key-order', () => {
  const A = clone(bases.tick.plan[0]), B = { ...A, to: 'other' };
  const before = clone([A, B]);
  expect(stepSetText([A, B])).not.toBe(stepSetText([B, A]));
  expect([A, B]).toEqual(before);
  const row = parityRow(withSteps([A, B], [B, A]), meta);
  expect(row.predicate.native.agree).toBe('disagree');
  expect(makeRules().parityAgree({ row })).toEqual([]);
  row.predicate.native.agree = 'agree';
  expect(makeRules().parityAgree({ row })).not.toEqual([]);
});
it('null-plan', () => {
  const tick = { ...R(58), plan: null }, row = parityRow(tick, meta);
  expect(row.predicate.native.agree).toBe('unknown');
  expect(row.predicate.native.plan).toBeNull();
  expect(makeRules().parityAgree({ row, tick })).toEqual([]);
});
it('null-actual', () => throwsAt(() => parityRow({ ...R(58), actual: null }, meta), 'invalid-tick-field', '/actual'));
it('invalid-plan', () => throwsAt(() => tickRecord({ ...R(58), plan: {} }), 'invalid-tick-field', '/plan'));
it('empty-actual', () => expect(parityRow({ ...R(58), actual: [] }, meta).predicate.native.agree).toBe('disagree'));
it('step-fields', () => {
  const step = clone(bases.tick.plan[0]);
  expect(() => stepSetText([{ ...step, attempt: 1 }])).toThrow('invalid-step-fields');
  for (const key of Object.keys(step)) {
    const bad = { ...step }; delete bad[key];
    expect(() => stepSetText([bad])).toThrow('invalid-step-fields');
  }
});
