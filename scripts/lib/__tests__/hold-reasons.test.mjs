import { describe, it, expect } from 'vitest';
import { ORIGIN_REASON_CODES, ORIGIN_HOLD_LABEL, originCodesValid, originFieldErrors } from '../hold-reasons.mjs';

const bad = [null, 'unknown-origin', {}, 1, true, [], ['unknown-origin', 'unknown-origin'], [1], ['made-up'], ['z-unknown', 'a-unknown'], undefined];
describe('S0 origin vocabulary', () => {
  it('has one immutable unknown code and accepts it', () => {
    expect(ORIGIN_REASON_CODES).toEqual(['unknown-origin']);
    expect(Object.isFrozen(ORIGIN_REASON_CODES)).toBe(true);
    expect(ORIGIN_HOLD_LABEL).toBe('review:human');
    expect(originCodesValid(['unknown-origin'])).toBe(true);
  });
  it.each(bad.map(v => [v]))('rejects malformed origin %j without normalization', v => {
    expect(originCodesValid(v)).toBe(false);
    expect(originFieldErrors({ type: 'label-input', label: 'review:human', change: 'added', originReasonCodes: v }).join()).toMatch(/bad/);
  });
  it.each([
    { type: 'label-input', label: 'review:human', change: 'removed' },
    { type: 'label-input', label: 'review:changes', change: 'added' },
    { type: 'label-input', label: 'review:pending', change: 'added' },
    { type: 'hold' }, { type: 'verdict' },
  ])('forbids origin on %j', row => {
    expect(originFieldErrors(row)).toEqual([]);
    expect(originFieldErrors({ ...row, originReasonCodes: ['unknown-origin'] }).join()).toMatch(/forbidden/);
  });
  it('rejects sparse arrays rather than skipping missing strings', () => {
    expect(originCodesValid(new Array(1))).toBe(false);
    expect(originCodesValid(['unknown-origin', ,])).toBe(false);
  });
  it('only checks own keys', () => {
    expect(originFieldErrors(Object.create({ originReasonCodes: null }))).toEqual([]);
  });
});
