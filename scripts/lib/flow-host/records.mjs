import { canonicalize } from './canonical.mjs';
import { shapes, validate, PATTERNS, isPin } from './profile.mjs';

export const TICK_REQUIRED = shapes.tick.required;
export const TICK_ALLOWED = Object.keys(shapes.tick.properties);
export const TICK_SHADOW_MODE = shapes.tick.if.properties.mode.const;
export const TICK_SHADOW_REQUIRED = shapes.tick.then.required;
export const CODE_REQUIRED = shapes.tick.properties.code.required;
export const CODE_ALLOWED = Object.keys(shapes.tick.properties.code.properties);
export const REFUSAL_REASONS = shapes.tick.properties.refused.properties.reason.enum;
export const NATIVE_REQUIRED = shapes.parityNative.required;
export const NATIVE_ALLOWED = Object.keys(shapes.parityNative.properties);
export const STATEMENT_T = 'https://in-toto.io/Statement/v1';
export const EVIDENCE_T = 'https://everstandards.dev/core/evidence/v0.1';
export const EVIDENCE_REQUIRED = ['_type', 'subject', 'predicateType', 'predicate'];
export const PREDICATE_REQUIRED = ['kind', 'provenanceTier', 'producedAt', 'producer'];
export const PREDICATE_ALLOWED = ['kind', 'provenanceTier', 'subTier', 'producedAt', 'producer', 'method', 'result', 'native'];
export const PROVENANCE_TIERS = ['probe', 'replayed', 'asserted'];
const fail = (reason, path) => { throw Object.assign(Error(reason), { reason, path }); };

export function stepSetText(steps) {
  if (!Array.isArray(steps)) fail('invalid-step-fields', '');
  for (const step of steps) validate(step, shapes.step, '', 'invalid-step-fields');
  // Stable sort preserves the order of distinct transitions with the same key.
  return canonicalize([...steps].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function tickRecord(input) {
  if (input && Object.hasOwn(input, 'id') && (typeof input.id !== 'string' || !new RegExp(PATTERNS.absUri).test(input.id))) fail('invalid-tick-id', '/id');
  // Actual entries may be step-only observations; the envelope records their steps
  // without inventing execution metadata. Full execution checks belong to the host.
  const shape = {
    ...shapes.tick,
    properties: {
      ...shapes.tick.properties,
      actual: { type: 'array', items: { type: 'object', required: ['step'], properties: { step: { $ref: '#/$defs/step' } } } },
    },
  };
  validate(input, shape, '', 'invalid-tick-field');
  canonicalize(input);
  return structuredClone(input);
}

export function parityRow(input, meta) {
  if (typeof input?.id !== 'string' || !new RegExp(PATTERNS.absUri).test(input.id)) fail('invalid-tick-id', '/id');
  const tick = tickRecord(input);
  if (!meta || typeof meta.producedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(meta.producedAt) || !Number.isFinite(Date.parse(meta.producedAt))
      || typeof meta.producer !== 'string' || !new RegExp(PATTERNS.absUri).test(meta.producer) || !PROVENANCE_TIERS.includes(meta.provenanceTier)) fail('invalid-row-meta', '');
  if (meta.finding !== undefined) {
    try { validate(meta.finding, shapes.ref); } catch { fail('invalid-row-meta', '/finding'); }
    if (!isPin(meta.finding.digest)) fail('invalid-row-meta', '/finding/digest');
  }
  const plan = tick.plan;
  const actual = tick.actual.map((entry) => entry.step);
  const native = {
    daemon: tick.daemon,
    tick: tick.id,
    projection: { digest: tick.projection.digest, seq: tick.projection.seq },
    flowDigest: tick.flow.digest,
    codeDigest: tick.code.running,
    plan,
    actual,
    agree: plan === null ? 'unknown' : stepSetText(plan) === stepSetText(actual) ? 'agree' : 'disagree',
  };
  if (meta.finding !== undefined) native.finding = structuredClone(meta.finding);
  return {
    _type: STATEMENT_T,
    subject: [{ name: `projection@${tick.projection.seq}`, digest: tick.projection.digest }],
    predicateType: EVIDENCE_T,
    predicate: { kind: 'x-flow-daemon-parity', provenanceTier: meta.provenanceTier, producedAt: meta.producedAt, producer: meta.producer, native },
  };
}
