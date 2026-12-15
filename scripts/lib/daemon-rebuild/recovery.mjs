/** Timed recovery of environment holds and unadopted registrations. */
import { readFileSync } from 'node:fs';
import { cascadePolicy } from '../policy-cascade.mjs';
import { OVERLAY_ADOPTION_OVERDUE_MS, OVERLAY_ADOPTION_TTL_MS } from '../overlay-adoption.mjs';

export const MAX_OVERLAY_OVERDUE_MS = OVERLAY_ADOPTION_OVERDUE_MS;

/**
 * daemons.overlayConflict.recovery: in this release mechanism only, a conflict hold may pass the
 * skip-unrelated held term when lastGood is the current HEAD and every non-empty {ref, 40-hex live tip}
 * has an authenticated operator retirement for that exact tip strictly after held.since. The caller
 * excludes adoptOnly ticks and injects overlayRetiredByOperator with the same events and registry view.
 * This pure check never writes held: only skip-unrelated finalize adoption clears it and emits the release.
 * Unknown evidence keeps the hold; the next build's adoption or operator repair remains the fallback.
 */
export function heldRefsReleasable({ held, prevHead, events, retiredByOperator } = {}) {
  if (held?.reason !== 'established-overlay-conflict') return { ok: false, missing: ['wrong-reason'] };
  if (typeof prevHead !== 'string' || !prevHead || held.lastGood !== prevHead) {
    return { ok: false, missing: ['lastgood-not-prevhead'] };
  }
  const since = Date.parse(held.since);
  if (!Number.isFinite(since)) return { ok: false, missing: ['since-invalid'] };
  if (!Array.isArray(held.refs) || held.refs.length === 0 || ![...held.refs].every(r => r
    && typeof r.ref === 'string' && r.ref.trim() && typeof r.tip === 'string' && /^[a-f0-9]{40}$/.test(r.tip))) {
    return { ok: false, missing: ['refs-missing'] };
  }
  const missing = [];
  const evidence = [];
  for (const { ref, tip } of held.refs) {
    const event = Array.isArray(events)
      ? events.findLast(e => e?.ref === ref || (e?.kind === 'auto-rebase-registered' && e.new === ref)) : null;
    if (!Array.isArray(events) || typeof retiredByOperator !== 'function' || retiredByOperator({ ref, sha: tip }) !== true) {
      missing.push(`${ref}: ${event?.kind === 'auto-retired' && event.tip !== tip ? 'evidence-wrong-tip' : 'no-operator-retirement'}`);
      continue;
    }
    const at = Date.parse(event?.at);
    if (!Number.isFinite(at) || at <= since) {
      missing.push(`${ref}: retirement-not-after-hold`);
      continue;
    }
    evidence.push({ ref, tip, at: event.at, actor: event.actor });
  }
  return missing.length ? { ok: false, missing } : { ok: true, refs: held.refs.map(r => ({ ...r })), evidence };
}

export function resolveRecovery({ env = process.env, log = console.error, tool } = {}) {
  if (tool === undefined) {
    try { tool = JSON.parse(readFileSync(new URL('../daemon-rebuild-settings.json', import.meta.url), 'utf8')).recovery; } catch { tool = {}; }
  }
  const standard = { envTimeoutBaseMs: 600_000, envTimeoutMaxMs: 2_400_000, overlayOverdueMs: OVERLAY_ADOPTION_OVERDUE_MS };
  const envValues = Object.fromEntries(Object.keys(standard).map(k => [k, env[`WE_DAEMON_RECOVERY_${k.replace(/[A-Z]/g, c => `_${c}`).toUpperCase()}`]])
    .filter(([, v]) => v !== undefined).map(([k, v]) => [k, Number(v)]));
  const resolved = cascadePolicy('recovery', tool, { env, log, standard, envValues,
    valid: Object.fromEntries(Object.keys(standard).map(k => [k, v => Number.isSafeInteger(v) && v > 0
      && (k === 'overlayOverdueMs' || v <= OVERLAY_ADOPTION_TTL_MS)])) });
  if (resolved.value.overlayOverdueMs > MAX_OVERLAY_OVERDUE_MS) {
    log(`daemon-rebuild: recovery.overlayOverdueMs=${MAX_OVERLAY_OVERDUE_MS} (source ${resolved.sources.overlayOverdueMs}; clamped to maximum ${MAX_OVERLAY_OVERDUE_MS}; tick-start recovery remains the fallback)`);
    resolved.value.overlayOverdueMs = MAX_OVERLAY_OVERDUE_MS;
  }
  return resolved.value;
}

// Legacy holds lack inputsKey (and some lack target). Keep their deadline unless
// the identity they DO record proves this is a different plan.
export function envTimeoutAppliesToPlan(held, plan) {
  return held?.reason === 'smoke-env-timeout'
    && (held.inputsKey === undefined || held.inputsKey === plan.inputsKey)
    && (held.target == null || held.target === plan.finalSha);
}

export function envTimeoutRetry(held, nowMs, settings) {
  const attempts = (held?.reason === 'smoke-env-timeout' && Number.isSafeInteger(held.attempts) && held.attempts > 0 ? held.attempts : 0) + 1;
  const delay = Math.min(settings.envTimeoutBaseMs * 2 ** Math.min(attempts - 1, 32), settings.envTimeoutMaxMs);
  return { attempts, retryAt: new Date(nowMs + delay).toISOString() };
}

// Old holds had no deadline: recover them from their last observed timeout, across restarts.
export function timeoutRetryAt(held, settings) {
  if (held?.reason !== 'smoke-env-timeout') return NaN;
  return held.retryAt != null ? Date.parse(held.retryAt) : Date.parse(held.updatedAt || held.since || '') + Math.min(settings.envTimeoutBaseMs, settings.envTimeoutMaxMs);
}

export function recoveryDue({ state, pending, nowMs, settings }) {
  const retry = timeoutRetryAt(state?.held, settings);
  if (state?.held?.reason === 'smoke-env-timeout') return Number.isFinite(retry) && nowMs >= retry;
  return pending.some(rec => {
    const age = nowMs - Date.parse(rec.at || '');
    return age >= settings.overlayOverdueMs && age < OVERLAY_ADOPTION_TTL_MS;
  });
}
