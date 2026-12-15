// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as p from '../../flow-host/profile.mjs';
import * as r from '../../flow-host/records.mjs';
import { canonicalize } from '../../flow-host/canonical.mjs';
import { canonical, digestOf, effectivePolicy, makeRules } from './dmn-rules.snapshot.mjs';
import { R, bases, resolve, vector, vectors, fixtureFiles, readFixture } from './vector-resolve.mjs';

const pins = {
  "dmn-schema.json": "e7de9cff080370e642f6f2a93846e49c02225b5bdb47613f959bd3f98d509ec5",
  "dmn-rules.snapshot.mjs": "64d56941375fdc8c1407d9eb6134997d52573df8edffcc08c8f35281156149df",
  "dmn-vectors.json": "afe06df402eaab750aad28ea75cd36140754890e59af26c02e8fd55d1f9cc4a7",
  "dmn-evidence-schema.json": "552124e8534a041fc81b6f00549aa0df53fe350014609162cabe58490a09c293",
  "dmn-fixtures/lease-reaper.profile.json": "aa04427909e0cbb389355feb910e2cc674d771442c7cf1ea3fdee428d7a3deb4",
  "dmn-fixtures/lease-reaper.flow.json": "07b651e349acab4f6a28c5bdfb165838f112761214585a807ce2ec5750ef26a6",
  "dmn-fixtures/policy.company.json": "07dd5f44ca549c75e06d7834cbb71c216fab94b9204bfda81322d4c1be6027fa",
  "dmn-fixtures/policy.repo.json": "06d591eb4f6b585ca9df153bea91191f1da76fa5a6cca1c029deaf516b014639"
};
const schema = readFixture('./dmn-schema.json').$defs;
const evidence = readFixture('./dmn-evidence-schema.json');
const clone = structuredClone;
const daemon = 'lease-reaper';
const ref = { uri: 'urn:approval:one', digest: { sha256: 'a'.repeat(64) } };
const invalidPins = [`sha256:${'a'.repeat(64)}`, 'main', { sha256: 'A'.repeat(64) }, { gitCommit: 'a'.repeat(40) }, { sha256: 'a'.repeat(64), extra: true }];

function fixture(profile = R(8), options = {}) {
  const flow = options.flow ?? clone(bases.flow);
  const chain = options.chain ?? [clone(bases.company), clone(bases.repo)];
  const policyNames = chain.map((_, index) => `policy-${index}`);
  const texts = new Map([['profile', JSON.stringify(profile)], ['flow', JSON.stringify(flow)], ...chain.map((policy, index) => [policyNames[index], JSON.stringify(policy)])]);
  const io = { readText: vi.fn((name) => { if (!texts.has(name)) throw Error('missing'); return texts.get(name); }) };
  const args = { profileName: 'profile', flowName: 'flow', policyNames, expectProfile: digestOf(profile) };
  return { texts, io, args, load: () => p.loadProfile(true, args, io) };
}
function chained(change) {
  const chain = [clone(bases.company), clone(bases.repo)];
  change(...chain);
  chain[1].parent = { uri: chain[0].id, digest: digestOf(chain[0]) };
  return chain;
}

it('vendored-pins', () => {
  for (const [name, sha] of Object.entries(pins)) expect(createHash('sha256').update(readFileSync(new URL(name, import.meta.url))).digest('hex'), name).toBe(sha);
  expect(evidence.$id).toBe(schema.parityRow.allOf[0].$ref.split('#')[0]);
});
it('resolver-pins', () => {
  expect(Object.keys(fixtureFiles).sort()).toEqual(Object.values(vectors.bases).filter((value) => typeof value === 'string' && value.startsWith('file:')).sort());
  expect(() => resolve('file:../fixtures/unknown.json')).toThrow('unknown-file');
  expect(() => resolve({ $base: 'unknown' })).toThrow('unknown-base');
  expect(R(10).policy).not.toHaveProperty('digest');
  const appended = resolve({ $base: 'profile', set: { '/bindings/-': { state: 'extra' } } });
  expect(appended.bindings).toEqual([...bases.profile.bindings, { state: 'extra' }]);
  expect(resolve({ $base: 'profile', set: { '/bindings/0': null } }).bindings).toEqual(bases.profile.bindings.slice(1));
  expect(resolve({ $base: 'profile', patch: { x: { 'a/b': { '~c': 0 } } }, set: { '/x/a~1b/~0c': 2 } }).x['a/b']['~c']).toBe(2);
});
it('schema-pins', () => {
  for (const [actual, wanted] of [
    [p.PROFILE_REQUIRED, schema.profile.required], [p.PROFILE_ALLOWED, Object.keys(schema.profile.properties)],
    [p.POLICY_REQUIRED, schema.policy.required], [p.POLICY_ALLOWED, Object.keys(schema.policy.properties)],
    [p.POLICY_LEVELS, schema.policy.properties.level.enum],
    [p.LOOSENS_REQUIRED, schema.policy.properties.loosens.items.required], [p.LOOSENS_ALLOWED, Object.keys(schema.policy.properties.loosens.items.properties)],
    [p.DAEMON_ALLOWED, Object.keys(schema.daemonSettings.properties)], [p.LEASE_REQUIRED, schema.daemonSettings.properties.lease.required],
    [p.PARITY_REQUIRED, schema.daemonSettings.properties.parity.required], [p.PARITY_MIN_ROWS, schema.daemonSettings.properties.parity.properties.minRows.minimum],
    [p.PARITY_MAX_DISAGREE, schema.daemonSettings.properties.parity.properties.maxDisagree.minimum], [p.PARITY_TIERS, schema.daemonSettings.properties.parity.properties.minTier.enum],
    [r.TICK_REQUIRED, schema.tick.required], [r.TICK_ALLOWED, Object.keys(schema.tick.properties)],
    [r.TICK_SHADOW_MODE, schema.tick.if.properties.mode.const], [r.TICK_SHADOW_REQUIRED, schema.tick.then.required],
    [r.CODE_REQUIRED, schema.tick.properties.code.required], [r.CODE_ALLOWED, Object.keys(schema.tick.properties.code.properties)],
    [r.REFUSAL_REASONS, schema.tick.properties.refused.properties.reason.enum],
    [r.NATIVE_REQUIRED, schema.parityNative.required], [r.NATIVE_ALLOWED, Object.keys(schema.parityNative.properties)],
    [r.EVIDENCE_REQUIRED, evidence.$defs.evidence.required], [r.STATEMENT_T, evidence.$defs.evidence.properties._type.const],
    [r.EVIDENCE_T, evidence.$defs.evidence.properties.predicateType.const], [r.PREDICATE_REQUIRED, evidence.$defs.evidencePredicate.required],
    [r.PREDICATE_ALLOWED, Object.keys(evidence.$defs.evidencePredicate.properties)], [r.PROVENANCE_TIERS, evidence.$defs.provenanceTier.enum],
  ]) expect(actual).toEqual(wanted);
  for (const name of ['sha256', 'gitCommit']) expect(p.PATTERNS[name]).toBe(schema.digest.properties[name].pattern);
  for (const name of ['absUri', 'slug', 'duration', 'dateTime']) expect(p.PATTERNS[name]).toBe(schema[name].pattern);
  expect(schema.digest.additionalProperties).toBe(false);
  expect(p.isDigest({ sha256: 'a'.repeat(64), extra: 1 })).toBe(false);
});

it('switch-namespace', () => {
  for (const text of ['{"flowHost":{"enabled":"true"}}', '{"flowHost":{"enabled":1}}', '{}', '""', 'not json', '{"flowHost":{"enabled":true,"enabled":false}}', '{"enabled":true}', '{"flowHost":null}', '{"flowHost":[]}']) expect(p.readSwitch(text), text).toBe(false);
  expect(p.readSwitch('{"flowHost":{"enabled":true}}')).toBe(true);
});
it('switch-off', async () => {
  const io = { readText: vi.fn(() => { throw Error('must not read'); }) };
  for (const on of [false, 'true', 1, null, undefined]) expect(await p.loadProfile(on, undefined, io)).toEqual({ enabled: false });
  expect(io.readText).not.toHaveBeenCalled();
});
it('committed-leaf-off', () => {
  const text = readFileSync(new URL('../../../settings/flow-host.json', import.meta.url), 'utf8');
  expect(p.parseStrict(text)).toEqual({ flowHost: { enabled: false } });
  expect(p.readSwitch(text)).toBe(false);
});
it('metadata-key', () => {
  const metadata = p.parseStrict(readFileSync(new URL('../../settings-registry-metadata.d/settings/flowHost.json', import.meta.url), 'utf8'));
  expect(metadata.owner).toBe('scripts/settings/flow-host.json');
  expect(metadata.description).toContain('enabled');
  expect(metadata.changeVia).toBe('pr');
  expect(metadata.instant).toBe(false);
});

describe('profile-vectors', () => {
  it('V08 loads the pinned profile, flow and effective policy', async () => {
    const result = await fixture().load();
    expect(result).toEqual({ enabled: true, profile: R(8), flow: bases.flow, effective: effectivePolicy([bases.company, bases.repo]), closed: { mode: 'enforce', lease: { duration: 'PT10M' }, promotable: true } });
  });
  it.each([[9, '/flow'], [10, '/policy/digest'], [11, '/mode']])('V%s refuses at %s', async (number, path) => {
    expect(await fixture(R(number)).load()).toEqual({ enabled: true, refused: { reason: 'invalid-profile', path } });
  });
});
it('profile-members', async () => {
  for (const member of schema.profile.required) {
    const profile = R(8); delete profile[member];
    expect((await fixture(profile).load()).refused).toEqual({ reason: 'invalid-profile', path: `/${member}` });
  }
  expect((await fixture({ ...R(8), supersedes: ref }).load()).refused).toBeUndefined();
  expect((await fixture({ ...R(8), supersedes: { ...ref, digest: { gitCommit: 'a'.repeat(40) } } }).load()).refused).toEqual({ reason: 'invalid-digest', path: '/supersedes/digest' });
  expect((await fixture({ ...R(8), x: true }).load()).refused).toEqual({ reason: 'invalid-profile', path: '/x' });
});
it('profile-shapes fail closed', async () => {
  for (const [member, value, path] of [
    ['profileType', 'other', '/profileType'], ['engine', 'other', '/engine'], ['id', 'not uri', '/id'], ['daemon', 'Bad_Name', '/daemon'],
    ['host', {}, '/host/id'], ['host', { id: 'not uri', version: '1' }, '/host/id'], ['host', { id: 'urn:host', version: '' }, '/host/version'],
    ['bindings', [], '/bindings'], ['bindings', {}, '/bindings'], ['flow', { ...ref, extra: 1 }, '/flow/extra'], ['policy', { ...ref, uri: 'no' }, '/policy/uri'],
  ]) expect((await fixture({ ...R(8), [member]: value }).load()).refused).toEqual({ reason: 'invalid-profile', path });
});

it.each(['id', 'flow', 'policy', 'supersedes', 'host'])('profile URI refuses non-matching input: %s', async (member) => {
  const profile = R(8);
  if (member === 'id') profile.id = 'not a uri';
  else if (member === 'host') profile.host.id = 'not a uri';
  else profile[member] = { ...(profile[member] ?? ref), uri: 'not a uri' };
  const path = member === 'id' ? '/id' : member === 'host' ? '/host/id' : `/${member}/uri`;
  expect(new RegExp(schema.absUri.pattern).test('not a uri')).toBe(false);
  expect(await fixture(profile).load()).toEqual({ enabled: true, refused: { reason: 'invalid-profile', path } });
});
it.each(['id', 'parent', 'approval'])('policy URI refuses non-matching input: %s', (member) => {
  const chain = chained((company, repo) => {
    if (member === 'id') repo.id = 'not a uri';
    else if (member === 'approval') repo.loosens[0].approval.uri = 'not a uri';
  });
  if (member === 'parent') chain[1].parent.uri = 'not a uri';
  const path = member === 'id' ? '/id' : member === 'parent' ? '/parent/uri' : '/loosens/0/approval/uri';
  expect(p.resolvePolicy(chain)).toEqual({ ok: false, reason: 'invalid-policy', index: 1, path });
});

it('policy-vectors', () => {
  expect(p.resolvePolicy([R(66)]).ok).toBe(true);
  expect(p.resolvePolicy([R(66), R(67)]).ok).toBe(true);
  expect(p.resolvePolicy([R(67)])).toMatchObject({ ok: false, reason: 'policy-chain-broken', index: 0 });
  for (const [chain, index, path] of [[[R(66), R(68)], 1, '/parent'], [[R(69)], 0, '/parent'], [[R(70)], 0, `/daemons/${daemon}/mode`]]) expect(p.resolvePolicy(chain)).toEqual({ ok: false, reason: 'invalid-policy', index, path });
});
it('policy-shapes', () => {
  const missingApproval = chained((company, repo) => { repo.loosens = [{ path: `/daemons/${daemon}/mode` }]; });
  expect(makeRules().policyCascade(missingApproval)).toEqual([]);
  expect(p.resolvePolicy(missingApproval)).toEqual({ ok: false, reason: 'invalid-policy', index: 1, path: '/loosens/0/approval' });
  const edits = [
    [(c, repo) => { repo.loosens[0].approval.uri = 'not a uri'; }, 1, '/loosens/0/approval/uri'],
    [(c, repo) => { repo.loosens[0].approval.digest = `sha256:${'a'.repeat(64)}`; }, 1, '/loosens/0/approval/digest', 'invalid-digest'],
    [(c, repo) => { repo.loosens[0].note = 'extra'; }, 1, '/loosens/0/note'],
    [(c, repo) => { repo.loosens[0].path = 'daemons/x'; }, 1, '/loosens/0/path'],
    [(c) => { c.daemons[daemon].parity = {}; }, 0, `/daemons/${daemon}/parity/minRows`],
    ...[['minRows', 0], ['maxDisagree', -1], ['window', 'P'], ['minTier', 'gut-feel']].map(([key, value]) => [(c) => { c.daemons[daemon].parity[key] = value; }, 0, `/daemons/${daemon}/parity/${key}`]),
    [(c) => { c.daemons[daemon].lease = {}; }, 0, `/daemons/${daemon}/lease/duration`],
    [(c) => { c.daemons[daemon].ttl = 1; }, 0, `/daemons/${daemon}/ttl`],
    [(c) => { c.daemons.Lease_Reaper = {}; }, 0, '/daemons/Lease_Reaper'],
  ];
  for (const [edit, index, path, reason = 'invalid-policy'] of edits) expect(p.resolvePolicy(chained(edit)), path).toEqual({ ok: false, reason, index, path });
});
it('policy shape validation precedes chain and loosenings', () => {
  const chain = chained((company, repo) => { company.level = 'org'; repo.x = true; });
  expect(p.resolvePolicy(chain)).toEqual({ ok: false, reason: 'invalid-policy', index: 0, path: '/parent' });
  const shapeBeforeLoosening = chained((company, repo) => { repo.loosens = []; repo.id = 'not uri'; });
  expect(p.resolvePolicy(shapeBeforeLoosening)).toEqual({ ok: false, reason: 'invalid-policy', index: 1, path: '/id' });
  expect(p.resolvePolicy([])).toEqual({ ok: false, reason: 'policy-chain-broken', index: 0, path: '' });
});
it('policy closed paths and parent pins', () => {
  for (const [edit, path, reason = 'invalid-policy'] of [
    [(c) => { delete c.policyType; }, '/policyType'], [(c) => { c.policyType = 'wrong'; }, '/policyType'], [(c) => { c.level = 'unknown'; }, '/level'],
    [(c) => { c.daemons = []; }, '/daemons'], [(c) => { c.loosens = {}; }, '/loosens'],
    [(c) => { c.daemons[daemon].lease.extra = true; }, `/daemons/${daemon}/lease/extra`],
  ]) expect(p.resolvePolicy(chained(edit))).toMatchObject({ ok: false, reason, index: 0, path });
  for (const [edit, path, reason] of [
    [(c, repo) => { repo.parent.digest = { gitCommit: 'a'.repeat(40) }; }, '/parent/digest', 'invalid-digest'],
    [(c, repo) => { repo.parent.uri = 'urn:wrong'; }, '/parent/uri', 'policy-chain-broken'],
    [(c, repo) => { repo.level = 'company'; delete repo.parent; }, '/level', 'policy-chain-broken'],
  ]) {
    const chain = [clone(bases.company), clone(bases.repo)]; edit(...chain);
    expect(p.resolvePolicy(chain)).toEqual({ ok: false, reason, index: 1, path });
  }
});
it('cascade-vectors', () => {
  for (let number = 71; number <= 74; number++) {
    const input = R(number), valid = vector(number).expect === 'valid';
    expect(p.resolvePolicy(input).ok, vector(number).id).toBe(valid);
    expect(makeRules().policyCascade(input).length === 0).toBe(valid);
  }
  expect(p.resolvePolicy(R(72))).toEqual({ ok: false, reason: 'policy-loosen-unapproved', index: 1, path: `/daemons/${daemon}/mode` });
});
it('effective-agrees', () => {
  for (let number = 71; number <= 78; number++) {
    // V71-V74 supply the chain directly; V75-V78 are closedDefaults envelopes; S2 uses only their chain.
    const input = R(number), chain = number < 75 ? input : input.chain;
    const result = p.resolvePolicy(chain);
    if (result.ok) expect(canonicalize(result.effective)).toBe(canonical(effectivePolicy(chain)));
    else expect(number).toBeGreaterThanOrEqual(72);
  }
});
it('closed-outcome', () => {
  expect(p.closedOutcome({ daemons: {} }, daemon)).toEqual({ mode: 'shadow', lease: null, promotable: false });
  expect(p.closedOutcome({ daemons: { [daemon]: { lease: {} } } }, daemon)).toEqual({ mode: 'shadow', lease: null, promotable: false });
  const effective = effectivePolicy([bases.company, bases.repo]);
  expect(p.closedOutcome(effective, daemon)).toEqual({ mode: 'enforce', lease: clone(effective.daemons[daemon].lease), promotable: true });
});
it('digest-checks', async () => {
  expect((await fixture(R(8), { flow: { ...bases.flow, x: 1 } }).load()).refused).toEqual({ reason: 'stale-flow', path: '/flow/digest' });
  const wrong = fixture(); wrong.args.expectProfile = { sha256: '0'.repeat(64) };
  expect((await wrong.load()).refused).toEqual({ reason: 'stale-profile', path: '/expectProfile' });
  expect((await fixture({ ...R(8), policy: { uri: bases.company.id, digest: digestOf(bases.company) } }).load()).refused).toEqual({ reason: 'policy-chain-broken', path: '/policy' });
  for (const digest of invalidPins) expect((await fixture({ ...R(8), flow: { ...R(8).flow, digest } }).load()).refused).toEqual({ reason: 'invalid-digest', path: '/flow/digest' });
  for (const value of [null, [], {}, { sha256: 'a'.repeat(63) }, { gitCommit: 'HEAD' }, { sha256: 1 }]) expect(p.isDigest(value)).toBe(false);
  expect(p.isDigest({ gitCommit: 'a'.repeat(40) })).toBe(true);
  expect(p.isPin({ gitCommit: 'a'.repeat(40) })).toBe(false);
  expect(p.isPin({ sha256: 'a'.repeat(64), gitCommit: 'b'.repeat(64) })).toBe(true);
  const good = fixture(); good.args.expectProfile.gitCommit = 'c'.repeat(40);
  expect((await good.load()).refused).toBeUndefined();
});
it('strict-parse', async () => {
  for (const text of ['{"x":1,"x":2}', '{"x":[{"a":1,"\\u0061":2}]}', '{', 'undefined']) expect(() => p.parseStrict(text)).toThrow('invalid-json');
  expect(p.parseStrict('{"x":[{"a":1},{"a":2}],"s":"escaped \\\" brace }"}')).toEqual({ x: [{ a: 1 }, { a: 2 }], s: 'escaped " brace }' });
  const f = fixture(); f.texts.set('policy-1', '{"nested":{"x":1,"x":2}}');
  expect(await f.load()).toEqual({ enabled: true, refused: { reason: 'unreadable', path: 'policy-1' } });
});
it('unreadable inputs refuse in read order with no fallthrough', async () => {
  for (const name of ['profile', 'flow', 'policy-0', 'policy-1']) {
    const f = fixture(); f.texts.delete(name);
    expect(await f.load()).toEqual({ enabled: true, refused: { reason: 'unreadable', path: name } });
    expect(f.io.readText.mock.calls.at(-1)).toEqual([name]);
  }
  const f = fixture(); f.io.readText.mockRejectedValue(Error('read-timeout'));
  expect(await f.load()).toEqual({ enabled: true, refused: { reason: 'unreadable', path: 'profile' } });
  expect(f.io.readText).toHaveBeenCalledTimes(1);
});
it('loadProfile returns named policy refusals', async () => {
  for (const number of [68, 72, 73]) {
    const chain = number === 68 ? [R(66), R(68)] : R(number);
    const profile = { ...R(8), policy: { uri: chain.at(-1).id, digest: digestOf(chain.at(-1)) } };
    const expected = p.resolvePolicy(chain);
    expect((await fixture(profile, { chain }).load()).refused).toEqual({ reason: expected.reason, path: expected.path, name: 'policy-1' });
  }
});
