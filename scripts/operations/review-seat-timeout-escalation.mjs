/** One provisional opus retry per Claude timeout. No IO; raw ids are keys, cleaned text is display only. */
import { redactSpawnText } from '../lib/describe-spawn-failure.mjs';

export const ESCALATION_ENV = 'WE_REVIEW_SEAT_TIMEOUT_ESCALATION';
export const ESCALATED_MODEL = 'opus';
const RUN_KEY = /^[A-Za-z0-9._-]{1,200}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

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
      || typeof ended.runId !== 'string' || !RUN_KEY.test(ended.runId)) return null;
    if (ended.reviewModel != null && typeof ended.reviewModel !== 'string') return null;
    const effectiveModel = typeof ended.reviewModel === 'string' ? ended.reviewModel : ended.model;
    if (typeof effectiveModel !== 'string' || !effectiveModel.trim()
      || typeof ended.head !== 'string' || !ended.head.trim() || typeof ended.lens !== 'string' || !ended.lens.trim()
      || !Number.isFinite(ended.timeoutMs) || ended.timeoutMs <= 0) return null;
    if (consumed != null && (!object(consumed) || typeof consumed.runKey !== 'string')) return null;
    if (consumed?.runKey === ended.runId) return null;
    const result = !escalationEnabled(env) ? 'disabled' : tier === 'opus' ? 'alreadyOpus'
      : isOpusFamily(effectiveModel) ? 'exhausted' : 'escalated';
    const clean = (value, max = 80) => redactSpawnText(String(value ?? '?'), { env })
      .replace(/[\x00-\x1f\x7f-\x9f\p{Zl}\p{Zp}]/gu, ' ').slice(0, max);
    return { result, runKey: ended.runId, fromRunId: clean(ended.runId), fromHead: clean(ended.head, 40),
      lens: clean(ended.lens), fromModel: clean(effectiveModel), timeoutMs: ended.timeoutMs,
      ...(result === 'escalated' ? { model: ESCALATED_MODEL } : {}) };
  } catch { return null; }
}
