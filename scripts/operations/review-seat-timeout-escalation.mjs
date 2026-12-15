/** One provisional opus retry per Claude timeout. No IO; raw ids are keys, cleaned text is display only. */
import { redactSpawnText } from '../lib/describe-spawn-failure.mjs';

export const ESCALATION_ENV = 'WE_REVIEW_SEAT_TIMEOUT_ESCALATION';
export const ESCALATED_MODEL = 'opus';
// Absolute end: `$` alone also accepts a trailing newline.
const RUN_KEY = /^[A-Za-z0-9._-]{1,200}(?![\s\S])/;
export const MAX_CONSUMED_RUN_KEYS = 128;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validRunKey = value => typeof value === 'string' && RUN_KEY.test(value);

/** Legacy records carry one key. Never evict a consumed key; a full history disables further retries. */
export function consumedRunKeys(record) {
  try {
    if (!object(record) || !validRunKey(record.runKey)) return null;
    if (!Object.hasOwn(record, 'runKeys')) return [record.runKey];
    const keys = record.runKeys;
    if (!Array.isArray(keys) || !keys.length || keys.length > MAX_CONSUMED_RUN_KEYS
      || !keys.every(validRunKey) || !keys.includes(record.runKey) || new Set(keys).size !== keys.length) return null;
    return keys;
  } catch { return null; }
}

export function escalationEnabled(env = {}) {
  try {
    const value = env[ESCALATION_ENV];
    return value === undefined || typeof value === 'string' && !['0', 'off', 'false'].includes(value.trim().toLowerCase());
  } catch { return false; }
}

export function isOpusFamily(model) { return typeof model === 'string' && /opus/i.test(model); }

export function seatTimeoutEscalation(input = {}) {
  try {
    const { ended, consumed, tier, env = process.env } = input;
    if (!object(ended) || ended.reason !== 'juror-timeout' || ended.provider !== 'claude'
      || !validRunKey(ended.runId)) return null;
    if (ended.reviewModel != null && typeof ended.reviewModel !== 'string') return null;
    const effectiveModel = typeof ended.reviewModel === 'string' ? ended.reviewModel : ended.model;
    if (typeof effectiveModel !== 'string' || !effectiveModel.trim()
      || typeof ended.head !== 'string' || !ended.head.trim() || typeof ended.lens !== 'string' || !ended.lens.trim()
      || !Number.isFinite(ended.timeoutMs) || ended.timeoutMs <= 0) return null;
    const keys = consumed == null ? [] : consumedRunKeys(consumed);
    if (!keys || keys.includes(ended.runId) || keys.length >= MAX_CONSUMED_RUN_KEYS) return null;
    const result = !escalationEnabled(env) ? 'disabled' : tier === 'opus' ? 'alreadyOpus'
      : isOpusFamily(effectiveModel) ? 'exhausted' : 'escalated';
    const clean = (value, max = 80) => redactSpawnText(String(value ?? '?'), { env })
      .replace(/[\x00-\x1f\x7f-\x9f\p{Zl}\p{Zp}]/gu, ' ').slice(0, max);
    return { result, runKey: ended.runId, fromRunId: clean(ended.runId), fromHead: clean(ended.head, 40),
      lens: clean(ended.lens), fromModel: clean(effectiveModel), timeoutMs: ended.timeoutMs,
      ...(result === 'escalated' ? { model: ESCALATED_MODEL } : {}) };
  } catch { return null; }
}
