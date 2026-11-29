/** Strict reads: no coercion, getters, proxy traps or inherited evidence. Every failure
 * must become a named diagnostic and an incomplete pass: no plan, gate or dispatch.
 * Limits are per value; transport/file bounds belong to the reader. */
import { types } from 'node:util';
export const ok = value => ({ ok: true, value });
export const fail = reason => ({ ok: false, reason });
export const LIMITS = Object.freeze({ text: 262_144, items: 10_000, depth: 12 });
const isProxy = types.isProxy;
const decodeUtf8 = Buffer.prototype.utf8Slice;
const at = (path, reason) => fail(reason.startsWith('[') ? `${path}${reason}` : `${path}: ${reason}`);
export function own(obj, key) {
  if (obj === null || typeof obj !== 'object') return fail(obj == null ? 'missing' : `not an object (${typeof obj})`);
  if (isProxy(obj)) return fail('proxy not allowed');
  if (typeof key !== 'string') return fail('invalid property key');
  try {
    const d = Object.getOwnPropertyDescriptor(obj, key);
    return d === undefined ? ok(undefined) : Object.hasOwn(d, 'value') ? ok(d.value) : fail('accessor property');
  } catch { return fail('unreadable property'); }
}
export function asText(v, { max = LIMITS.text, numbers = false, empty = true } = {}) {
  if (numbers && typeof v === 'number') return Number.isFinite(v) ? ok(String(v)) : fail('non-finite number');
  if (typeof v !== 'string') return fail(v == null ? 'missing' : `not text (${typeof v})`);
  if (v.length > max) return fail(`too long (${v.length} > ${max})`);
  return empty || v !== '' ? ok(v) : fail('empty');
}
export const optText = (v, options) => v == null ? ok(null) : asText(v, options);
export function isoDate(v) {
  const t = asText(v, { max: 64, empty: false });
  return !t.ok ? t : Number.isFinite(Date.parse(t.value)) ? t : fail('not a date');
}
export function denseArray(arr, { max = LIMITS.items } = {}) {
  if (isProxy(arr)) return fail('proxy not allowed');
  try {
    if (!Array.isArray(arr)) return fail(arr == null ? 'missing' : `not an array (${typeof arr})`);
    const len = own(arr, 'length');
    if (!len.ok || !Number.isSafeInteger(len.value)) return fail('unreadable length');
    if (len.value > max) return fail(`too many items (${len.value} > ${max})`);
    const out = [];
    for (let i = 0; i < len.value; i++) {
      const r = own(arr, String(i));
      if (!r.ok) return fail(`[${i}]: ${r.reason}`);
      if (r.value === undefined) return fail(`[${i}]: hole or undefined entry`);
      out.push(r.value);
    }
    return ok(out);
  } catch { return fail('unreadable array'); }
}
export function plainCopy(v, path = '$', depth = 0) {
  if (v === null || typeof v === 'boolean') return ok(v);
  if (typeof v === 'string') return v.length > LIMITS.text ? fail(`${path}: too long`) : ok(v);
  if (typeof v === 'number') return Number.isFinite(v) ? ok(v) : fail(`${path}: non-finite number`);
  if (typeof v !== 'object') return fail(`${path}: ${typeof v} not allowed`);
  if (isProxy(v)) return fail(`${path}: proxy not allowed`);
  if (depth >= LIMITS.depth) return fail(`${path}: too deep`);
  try {
    if (Array.isArray(v)) {
      const a = denseArray(v);
      if (!a.ok) return at(path, a.reason);
      const out = [];
      for (let i = 0; i < a.value.length; i++) {
        const r = plainCopy(a.value[i], `${path}[${i}]`, depth + 1);
        if (!r.ok) return r;
        out.push(r.value);
      }
      return ok(out);
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return fail(`${path}: not a plain object`);
    const keys = Reflect.ownKeys(v);
    if (keys.length > LIMITS.items) return fail(`${path}: too many keys`);
    const out = Object.create(null);
    for (const k of keys) {
      if (typeof k !== 'string') return fail(`${path}: symbol key`);
      const d = own(v, k);
      if (!d.ok) return fail(`${path}.${label(k)}: ${d.reason}`);
      if (d.value === undefined) continue;
      const r = plainCopy(d.value, `${path}.${label(k)}`, depth + 1);
      if (!r.ok) return r;
      out[k] = r.value;
    }
    return ok(out);
  } catch { return fail(`${path}: unreadable`); }
}
export function parseJsonStrict(input) {
  if (isProxy(input)) return fail('malformed-json: proxy not allowed');
  let text = input;
  try { if (Buffer.isBuffer(input)) text = Reflect.apply(decodeUtf8, input, []); }
  catch { return fail('malformed-json: buffer decode failed'); }
  if (typeof text !== 'string') return fail(`malformed-json: not text (${typeof text})`);
  if (text.trim() === '') return fail('malformed-json: empty');
  let value;
  try { value = JSON.parse(text); } catch { return fail('malformed-json: invalid JSON'); }
  return plainCopy(value);
}
/** Diagnostic text only, never evidence. */
export function label(value, max = 40) {
  const t = asText(value, { numbers: true, max: Infinity });
  return (t.ok ? t.value : `<${t.reason}>`).split(/[\r\n]/)[0].replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, max);
}
export function errText(e, max = 200) {
  const m = own(e, 'message');
  return label(m.ok && m.value !== undefined ? m.value : e, max);
}
