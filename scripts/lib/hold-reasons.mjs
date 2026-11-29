/** S0 hold-origin vocabulary. unknown-origin has class unknown: its cause cannot be reliably established. */
export const ORIGIN_REASON_CODES = Object.freeze(['unknown-origin']);
export const ORIGIN_HOLD_LABEL = 'review:human';

/** A closed, non-empty, strictly ascending set of codes; never normalize caller input. */
export function originCodesValid(value) {
  return Array.isArray(value) && value.length > 0 && Array.from(value).every((code, index) =>
    typeof code === 'string' && ORIGIN_REASON_CODES.includes(code)
    && (index === 0 || value[index - 1] < code));
}

/** Write-only validation. Readers use this solely to decide whether to retain metadata. */
export function originFieldErrors(raw) {
  if (raw == null || !Object.hasOwn(raw, 'originReasonCodes')) return [];
  if (raw.type !== 'label-input' || raw.label !== ORIGIN_HOLD_LABEL || raw.change !== 'added') {
    return ['forbidden `originReasonCodes`: only review:human added label-input rows may carry origin'];
  }
  return originCodesValid(raw.originReasonCodes) ? [] : ['bad `originReasonCodes`: expected non-empty, strictly ascending origin codes'];
}
