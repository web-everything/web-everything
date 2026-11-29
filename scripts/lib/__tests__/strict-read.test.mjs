import { describe, expect, it, vi } from 'vitest';
import * as strict from '../strict-read.mjs';

const rejected = r => { expect(r.ok).toBe(false); expect(r.reason).toEqual(expect.any(String)); };
describe('strict evidence boundaries', () => {
  it.each([
    ['parse-malformed', '{'], ['parse-truncated', '[{"sha":"ab'], ['parse-empty', ''],
    ['parse-non-text', {}], ['parse-string-over-limit', JSON.stringify('x'.repeat(262_145))],
  ])('%s', (_name, value) => rejected(strict.parseJsonStrict(value)));
  it('parse-proto-key-is-own', () => {
    const r = strict.parseJsonStrict('{"__proto__":{"x":1}}');
    expect(r.ok).toBe(true); expect(Object.getPrototypeOf(r.value)).toBeNull();
    expect(r.value.x).toBeUndefined(); expect(r.value.__proto__.x).toBe(1);
  });
  it.each([['text-symbol', Symbol()], ['text-bigint', 1n], ['text-boxed-string', new String('x')],
    ['text-nan', NaN], ['text-infinity', Infinity]])('%s', (_name, v) => rejected(strict.asText(v)));
  it.each(['text-toString-42', 'text-valueOf-spy-never-called'])('%s', () => {
    const spy = vi.fn(() => { throw 42; });
    rejected(strict.asText({ toString: spy, valueOf: spy })); expect(spy).not.toHaveBeenCalled();
  });
  it('own-getter-throws-not-invoked', () => {
    const get = vi.fn(() => { throw 42; });
    rejected(strict.own(Object.defineProperty({}, 'x', { get }), 'x')); expect(get).not.toHaveBeenCalled();
  });
  it('own-inherited-is-absent', () => expect(strict.own(Object.create({ x: 1 }), 'x')).toEqual(strict.ok(undefined)));
  it('strict-proxy-traps-never-run', () => {
    const trap = vi.fn(() => { throw 42; });
    const p = new Proxy({}, { get: trap, getPrototypeOf: trap, ownKeys: trap, getOwnPropertyDescriptor: trap });
    for (const f of [v => strict.own(v, 'x'), strict.denseArray, strict.plainCopy, strict.parseJsonStrict]) rejected(f(p));
    rejected(strict.plainCopy({ nested: p })); expect(trap).not.toHaveBeenCalled();
  });
  it('strict-revoked-proxy-never-throws', () => {
    const p = Proxy.revocable([], {}); p.revoke();
    for (const f of [v => strict.own(v, 'x'), strict.denseArray, strict.plainCopy, strict.parseJsonStrict]) rejected(f(p.proxy));
    expect(() => strict.errText(p.proxy)).not.toThrow();
  });
  it.each([['dense-hole', Array(1)], ['dense-undefined-entry', [undefined]],
    ['dense-length-bomb-2^32-1', Array(2 ** 32 - 1)], ['dense-array-like-object', { length: 1, 0: 1 }]])(
    '%s', (_name, v) => rejected(strict.denseArray(v)));
  it('dense-null-entry-passes-to-validator', () => expect(strict.denseArray([null])).toEqual(strict.ok([null])));
  it.each([['copy-date', new Date(0)], ['copy-map', new Map()], ['copy-class-instance', new (class X {})()],
    ['copy-object-create-proto', Object.create({ x: 1 })], ['copy-symbol-key', { [Symbol()]: 1 }],
    ['copy-function', () => {}]])('%s', (_name, v) => rejected(strict.plainCopy(v)));
  it('copy-global-prototype-pollution', () => {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'conclusion');
    try {
      Object.defineProperty(Object.prototype, 'conclusion', { value: 'SUCCESS', configurable: true });
      const r = strict.plainCopy({}); expect(r.ok).toBe(true); expect(r.value.conclusion).toBeUndefined();
    } finally { if (previous) Object.defineProperty(Object.prototype, 'conclusion', previous); else delete Object.prototype.conclusion; }
  });
  it('strict-buffer-hostile-tostring-getter', () => {
    const b = Buffer.from('{"x":1}'); const get = vi.fn(() => { throw 42; });
    for (const key of ['toString', 'utf8Slice']) Object.defineProperty(b, key, { get });
    expect(strict.parseJsonStrict(b)).toMatchObject({ ok: true, value: { x: 1 } }); expect(get).not.toHaveBeenCalled();
  });
  it('strict-buffer-decode-failure', () => rejected(strict.parseJsonStrict(Object.create(Buffer.prototype))));
  it('strict-limits-at-and-over-boundary', () => {
    expect(strict.parseJsonStrict(JSON.stringify({ a: 'x'.repeat(262_144), b: 'y'.repeat(262_144) })).ok).toBe(true);
    expect(strict.denseArray(Array(10_000).fill(0)).ok).toBe(true); rejected(strict.denseArray(Array(10_001).fill(0)));
    expect(strict.plainCopy(Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [i, 0]))).ok).toBe(true);
    rejected(strict.plainCopy(Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [i, 0]))));
    const nest = n => { let v = {}; for (let i = 1; i < n; i++) v = { v }; return v; };
    expect(strict.plainCopy(nest(12)).ok).toBe(true); rejected(strict.plainCopy(nest(13)));
    expect(strict.isoDate('2026-01-01' + ' '.repeat(54)).ok).toBe(true);
    rejected(strict.isoDate('2026-01-01' + ' '.repeat(55)));
    const r = strict.plainCopy({ a: [{ x: 1 }], absent: undefined });
    expect(Object.getPrototypeOf(r.value.a[0])).toBeNull(); expect(Object.hasOwn(r.value, 'absent')).toBe(false);
  });
  it('label-never-throws and errText-thrown-toString-42', () => {
    const get = vi.fn(() => { throw 42; }); const e = Object.defineProperty({ toString: get }, 'message', { get });
    expect(strict.errText(e)).toBe('<not text (object)>'); expect(get).not.toHaveBeenCalled();
    expect(strict.label('a\nsecret')).toBe('a'); expect(strict.label('a\u001bb')).toBe('a b');
  });
});
