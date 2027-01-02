/**
 * The security seat's own answer to "could a fault here let somebody in?". It is collected to be compared with what
 * the red team found. One thing follows from it: a yes or a named way puts the label `could-let-somebody-in` on the
 * request, which only makes the change stricter (`change-kind.mjs`). The verdict, the red team, holds and carried
 * accepts do not depend on it. `way` may describe an open weakness, so it stays in the run record's private field and
 * never goes into a verdict, an output, a log or a public text. PURE.
 */
import { createHash } from 'node:crypto';

/** Everything the seat is asked about it. A change here changes the fingerprint, and the comparison starts again. */
export const LET_IN_QUESTION = 'Could a fault in this change let somebody in: no, or yes, and this is the way? '
  + 'Ways in: sign-in or access checks, what can be reached from outside, keys and secrets or what keeps them inside, '
  + 'who may approve or merge, a guard that protects one of these. Answer for the whole change, not only for your '
  + 'findings. In doubt: yes. Put the answer in the `letIn` field: `answer` is "no" or "yes". With yes, `way` names '
  + 'the way in one or two sentences; with no, `way` is empty.';

export const LET_IN_FINGERPRINT = createHash('sha256').update(LET_IN_QUESTION).digest('hex').slice(0, 12);

/** The stored length of `way`, like other stored text. */
export const LET_IN_WAY_MAX = 600;

/** The typed field, for providers that constrain the output to the schema (a strict one needs every type). */
export const LET_IN_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'way'],
  description: 'The answer to the question about letting somebody in.',
  properties: { answer: { type: 'string', enum: ['no', 'yes'] }, way: { type: 'string' } },
});

/** The security seat's request with the question and its field added. The field is not required. */
export function withLetInQuestion(request) {
  return {
    ...request,
    mandate: `${request.mandate}\n\n## One more question\n\n${LET_IN_QUESTION}`,
    shape: { ...request.shape, properties: { ...request.shape.properties, letIn: LET_IN_SCHEMA } },
  };
}

/** A read answer as the verdict carries it: only whether a way was named, never the words. */
export function withoutWay({ way, ...read }) {
  return { ...read, ...(String(way ?? '').trim() ? { wayNamed: true } : {}) };
}

/** Migrate a saved reducer/verdict without changing its decision or answer metadata. */
export function withoutLetInWay(value) {
  return value?.letIn && Object.hasOwn(value.letIn, 'way')
    ? { ...value, letIn: withoutWay(value.letIn) } : value;
}

/** Public projection for legacy records, including adapters that return a run without advancing it. PURE. */
export function withoutRunLetInWay(run) {
  if (run.op !== 'review-pr') return run;
  return { ...run, verdict: withoutLetInWay(run.verdict),
    ...(run.findings ? { findings: Object.fromEntries(Object.entries(run.findings)
      .map(([name, value]) => [name, withoutLetInWay(value)])) } : {}) };
}

/** What a seat's answer says. Never throws; what cannot be read is `none` with the reason. */
export function readLetIn(seatAnswer) {
  const raw = seatAnswer?.letIn;
  if (raw === undefined || raw === null) return { answer: 'none', reason: 'missing' };
  const { answer, way = null } = typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  if ((answer !== 'no' && answer !== 'yes') || (way !== null && typeof way !== 'string')) {
    return { answer: 'none', reason: 'malformed' };
  }
  const text = (way ?? '').slice(0, LET_IN_WAY_MAX);
  return { answer, way: text, ...(answer === 'yes' && !text.trim() ? { remark: 'way missing' } : {}) };
}
