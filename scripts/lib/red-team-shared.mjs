/**
 * What the red-team gate, the review policy and the run result all read. It imports none of the three, so they stay
 * free of import loops.
 */
import { FINDING_CLASSES, allClasses, validAlsoClasses } from './finding-class-policy.mjs';
import { scrubPublish } from './secret-scrub.mjs';
import { types as utilTypes } from 'node:util';

/** A repository-relative path: the one shape of a file named as read, for the writer, a stored row and a comment. */
export const isRepoPath = p => typeof p === 'string' && /^[\w./@+-]+$/.test(p)
  && !p.split('/').some(part => !part || part === '.' || part === '..' || part === '.git' || part.startsWith('--'));

/** A successful seat execution can have a failing verdict. Reuse it without another model call. */
export function completedRedTeamSeat(row) {
  return row?.status === 'ok' && (row.seatStatus === undefined || row.seatStatus === 'ok');
}

const named = v => typeof v === 'string' && v.trim() !== '';

/** Is this `ruledResult` as its writer stores it: the ruled result's id and the time of that result. PURE. */
export const rulingIdentity = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  && (named(v.id) || Number.isSafeInteger(v.id))
  && (Number.isFinite(v.at) || (named(v.at) && Number.isFinite(Date.parse(v.at))));

export const flatText = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const WITHHELD_TEXT = '[withheld: failed the secret scrub]';
/** The text the comment renderer would publish for a model field: scrubbed, clipped to 600, one line. */
const publishedText = v => v == null ? null : flatText(scrubPublish(String(v)).length ? WITHHELD_TEXT : String(v).slice(0, 600));
export const breakKey = b => JSON.stringify([b.category, b.impact, b.file, b.line, b.summary, b.scenario || null,
  b.findingClass ?? null, b.classBasis ?? null, [...(b.alsoClasses ?? [])].sort(), b.security === true]);

/**
 * SHARED NORMALIZER, stored side: the confirmed breaks of stored findings (seat row or result), each reduced to the
 * fields a posted comment shows (category, impact, file, line, summary, scenario, class, classBasis, extra classes,
 * security flag) exactly as the renderer would write them. Order-free. PURE.
 */
export function sealedBreakKeys(findings) {
  const cls = v => flatText(publishedText(v)).replace(/[(),]/g, ' ').trim();
  return (Array.isArray(findings) ? findings : []).filter(f => f && (f.confirmedByRecheck === true || f.confirmed === true))
    .map(f => {
      // Exactly the fields the full renderer reads (`impactIfUnfixed`, `failure_scenario`), never an alias it ignores:
      // an alias would make the publisher's own faithful comment disagree with its seal forever.
      const impact = cls(f.impactIfUnfixed) || 'impact?';
      return breakKey({ category: flatText(cls(f.category) || 'uncategorised'), impact: impact === 'impact?' ? null : flatText(impact),
        file: f.file ? flatText(publishedText(f.file)).replaceAll('`', "'") : null,
        line: f.file && Number.isInteger(f.line) ? f.line : null, summary: flatText(publishedText(f.summary)),
        scenario: f.failure_scenario ? flatText(publishedText(f.failure_scenario)) : null,
        findingClass: FINDING_CLASSES.includes(f.findingClass) ? f.findingClass : null,
        classBasis: FINDING_CLASSES.includes(f.findingClass) && typeof f.classBasis === 'string' ? flatText(publishedText(f.classBasis)) : null,
        alsoClasses: f.findingClass ? validAlsoClasses(f.alsoClasses, f.findingClass) : [],
        security: f.securityReachableToday === true });
    }).sort();
}

/** Deep plain JSON-like data only: plain objects and dense arrays of enumerable string-keyed data properties, with
 * primitive leaves. No accessor, Proxy, class instance, own method, symbol key, hole or oversized value. Bounds are
 * checked BEFORE any walk, so a sparse or huge array never allocates. Fails closed on any exception. PURE. */
const PLAIN_MAX = Object.freeze({ depth: 16, nodes: 200000, array: 100000, string: 1000000 });
export function plainData(value) {
  let nodes = 0;
  const walk = (v, depth) => {
    if (++nodes > PLAIN_MAX.nodes) return false;
    if (v === null || v === undefined || typeof v === 'boolean') return true;
    if (typeof v === 'string') return v.length <= PLAIN_MAX.string;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v !== 'object' || depth >= PLAIN_MAX.depth || utilTypes.isProxy(v)) return false;
    const isArray = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (isArray ? proto !== Array.prototype : (proto !== Object.prototype && proto !== null)) return false;
    const length = isArray ? Object.getOwnPropertyDescriptor(v, 'length').value : 0;
    if (isArray && !(Number.isInteger(length) && length <= PLAIN_MAX.array)) return false;
    let indices = 0;
    for (const key of Reflect.ownKeys(v)) {
      if (typeof key !== 'string') return false;
      if (isArray && key === 'length') continue;
      if (isArray && !/^(0|[1-9]\d*)$/.test(key)) return false;
      if (isArray) indices++;
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d || !d.enumerable || !('value' in d) || !walk(d.value, depth + 1)) return false;
    }
    return !isArray || indices === length;
  };
  try { return walk(value, 0); } catch { return false; }
}

export const SECURITY_FINDING_CLASSES = Object.freeze(['security-reachable-today', 'attacker-same-user']);

/** Refusal-only security evidence for a ruled rerun, including unreadable or scrubbed evidence. */
export function isSecurityFinding(f) {
  // CLOSED gate first (plainData): anything that is not deep plain JSON-like data is refused before ANY reader touches
  // it. Then ONE decision on the raw fields and on the exact key the seal path builds (sealedBreakKeys), repeated until
  // that normalisation stops changing them. The seal path calls this same function on its key fields.
  const malformedField = v => v !== undefined && v !== null && typeof v !== 'string';
  const securityClass = v => typeof v === 'string' && SECURITY_FINDING_CLASSES.includes(v.trim().toLowerCase());
  const decide = (x, budget) => {
    if (budget <= 0 || x === null || typeof x !== 'object' || Array.isArray(x)) return true;
    const { category, findingClass, alsoClasses, securityReachableToday: flag } = x;
    if ('reportedSecurityClass' in x) return true;
    const extras = Array.isArray(alsoClasses) ? [...alsoClasses] : [alsoClasses];
    if ([category, findingClass, ...extras].some(malformedField)) return true;
    // F5: stored text is clipped at 600 chars (MAX_TEXT), so a class/category that long may have lost a security word.
    if ([category, findingClass, ...extras].some(v => typeof v === 'string' && v.length >= 600)) return true;
    if (flag !== undefined && flag !== null && flag !== false) return true;
    if (typeof category === 'string' && /security|withheld/i.test(category)) return true;
    if ([findingClass, ...extras, ...allClasses(x)].some(securityClass)) return true;
    const parsed = JSON.parse(sealedBreakKeys([{ ...x, confirmedByRecheck: true }])[0]);
    if (!Array.isArray(parsed) || parsed.length !== 10) return true;
    const next = { category: parsed[0], findingClass: parsed[6], alsoClasses: parsed[8], securityReachableToday: parsed[9] };
    const same = JSON.stringify(next) === JSON.stringify({ category, findingClass, alsoClasses, securityReachableToday: flag });
    return same ? false : decide(next, budget - 1);
  };
  try { return !plainData(f) || decide(f, 4); } catch { return true; }
}
