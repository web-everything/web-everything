import { createHash } from 'node:crypto';

// Canonical JSON for records: integer numbers, Unicode scalar strings, and plain containers.
export function canonicalize(value) {
  const ancestors = new Set();
  const bad = () => { throw Error('non-canonical'); };
  function encode(x) {
    if (x === null || typeof x === 'boolean') return JSON.stringify(x);
    if (typeof x === 'number') return Number.isFinite(x) && Number.isInteger(x) ? JSON.stringify(x) : bad();
    if (typeof x === 'string') {
      if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(x)) bad();
      return JSON.stringify(x);
    }
    if (!x || typeof x !== 'object' || ancestors.has(x)) return bad();
    if (!Array.isArray(x) && Object.getPrototypeOf(x) !== Object.prototype && Object.getPrototypeOf(x) !== null) return bad();
    ancestors.add(x);
    const result = Array.isArray(x)
      ? `[${Array.from(x, encode).join(',')}]`
      : `{${Object.keys(x).sort().map((key) => `${encode(key)}:${encode(x[key])}`).join(',')}}`;
    ancestors.delete(x);
    return result;
  }
  return encode(value);
}

export const digestOf = (value) => ({ sha256: createHash('sha256').update(canonicalize(value)).digest('hex') });
