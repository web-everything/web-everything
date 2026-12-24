/** Shared pre-launch quota hold; pure and independent of launcher imports. */
export const QUOTA_COOLOFF_MS = 60 * 60 * 1000;
export const CODEX_QUOTA_FULL_PERCENT = 98;

export function isQuotaError(text) {
  if (typeof text !== 'string') return false;
  // Only this exact provider prefix proves exhaustion. Keep its case, spacing and
  // reset separator intact; wrappers, generic rate limits and JSON are not evidence.
  // Boundary coverage in __tests__/provider-quota-hold.test.mjs:
  // "recognizes quota exhaustion: %s" and
  // "rejects anything outside the exact anchored quota pattern: %s".
  return /^You've hit your (?:weekly|daily|5-hour|session) limit · resets /.test(text);
}

export function quotaHoldRow({ provider, error, now = Date.now() }) {
  if (!isQuotaError(error)) return null;
  return { provider, status: 'quota-exhausted', scoredAt: new Date(now).toISOString(), quotaResetsAt: null };
}

// ── Codex's own usage limit ─────────────────────────────────────────────────────────────────────────────────────
// Claude's wording above proves nothing about Codex, so Codex has its own anchored sentence. The caller must hand in
// Codex's own terminal event message, never a juror's answer, a diff or a prompt.
export const CODEX_LIMIT_HOLD = 'codex-usage-limit';
export const CODEX_ATTEMPT_INTERVAL_MS = QUOTA_COOLOFF_MS;
/** Longest reset time believed. The longest Codex window is weekly, so seven days plus a day for zone and rounding. */
export const CODEX_MAX_HOLD_MS = 8 * 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isCodexUsageLimit(message) {
  // "usage limit for <model>" limits one model only: it is no account hold and behaves as before.
  return typeof message === 'string' && /^You[’']ve hit your usage limit\b(?! for )/.test(message);
}

/**
 * When the hold from one refusal ends (epoch ms). The text carries no zone: it is the local time of the host, which is
 * what `new Date(y, m, d, h, min)` reads. Unreadable, past or absurdly far: a fixed 60 minutes, never endless.
 */
export function codexHoldUntil(message, now) {
  const fallback = now + QUOTA_COOLOFF_MS;
  const m = /[Tt]ry again at ([A-Z][a-z]{2})[a-z]* (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) (\d{1,2}):(\d{2}) ([AP])M/.exec(String(message ?? ''));
  if (!m) {
    // A time with no date is today's.
    const t = /[Tt]ry again at (\d{1,2}):(\d{2}) ([AP])M/.exec(String(message ?? ''));
    if (!t || t[1] < 1 || t[1] > 12 || t[2] > 59) return fallback;
    const today = new Date(now).setHours((Number(t[1]) % 12) + (t[3] === 'P' ? 12 : 0), Number(t[2]), 0, 0);
    return today > now ? today : fallback;
  }
  const month = MONTHS.indexOf(m[1]);
  const [day, year, hour, minute] = [m[2], m[3], m[4], m[5]].map(Number);
  if (month < 0 || hour < 1 || hour > 12 || minute > 59) return fallback;
  const at = new Date(year, month, day, (hour % 12) + (m[6] === 'P' ? 12 : 0), minute);
  if (at.getMonth() !== month || at.getDate() !== day) return fallback;
  const until = at.getTime();
  return until > now && until - now <= CODEX_MAX_HOLD_MS ? until : fallback;
}

/** The store row of one refusal (`attempt` absent) or of one claimed hourly attempt. Same store, no second record. */
function codexHoldRow({ until, now, model, attempt }) {
  return {
    provider: 'codex', model: model || 'codex', holdKind: CODEX_LIMIT_HOLD, status: 'quota-exhausted',
    scoredAt: new Date(now).toISOString(), quotaResetsAt: new Date(until).toISOString(), ...(attempt ? { attempt: true } : {}),
    dispatchKind: 'provider-hold', subjectClass: 'driver', rubricVersion: 'provider-hold/1',
    criteriaEvaluated: 0, score: null, deductions: [],
  };
}

export function codexUsageLimitRow({ message, model, now = Date.now() }) {
  return isCodexUsageLimit(message) ? codexHoldRow({ until: codexHoldUntil(message, now), now, model }) : null;
}

export function codexAttemptRow(hold, now = Date.now()) {
  return codexHoldRow({ until: hold.until, now, attempt: true });
}

/** The standing usage-limit hold, or null. Ends at its reset time, or as soon as Codex answered after the refusal. */
export function codexUsageLimitHold(records, now) {
  const rows = (Array.isArray(records) ? records : []).filter((r) => r && r.provider === 'codex');
  const at = (r) => Date.parse(r.scoredAt ?? '');
  const holds = rows.filter((r) => r.holdKind === CODEX_LIMIT_HOLD && Number.isFinite(at(r))).sort((a, b) => at(b) - at(a));
  const refusal = holds.find((r) => !r.attempt);
  if (!refusal) return null;
  const until = Date.parse(refusal.quotaResetsAt ?? '');
  if (!(now < until)) return null;
  // `answered` is stamped by the Codex judge/delivery recorder; an `ok` review seat row is the other proof.
  if (rows.some((r) => (r.answered === true || r.status === 'ok') && at(r) > at(refusal))) return null;
  const due = at(holds[0]) + CODEX_ATTEMPT_INTERVAL_MS;
  return {
    since: refusal.scoredAt, until, attemptDue: now >= due, nextAttemptAt: Math.min(due, until),
    reason: `codex usage limit (refused ${refusal.scoredAt}); held until ${new Date(until).toISOString()}`,
  };
}

export function providerQuotaHold(records, provider, now) {
  if (provider === 'codex') {
    const limit = codexUsageLimitHold(records, now);
    if (limit) return limit.reason;
  }
  const rows = (Array.isArray(records) ? records : []).filter((r) => r.provider === provider && r.holdKind !== CODEX_LIMIT_HOLD)
    .sort((a, b) => String(b.scoredAt ?? '').localeCompare(String(a.scoredAt ?? '')));
  const last = rows[0];
  if (!last) return null;
  const resetAt = Date.parse(last.quotaResetsAt ?? '');
  if (last.status === 'quota-exhausted') {
    const until = Number.isFinite(resetAt) ? resetAt : Date.parse(last.scoredAt ?? '') + QUOTA_COOLOFF_MS;
    if (Number.isFinite(until) && now < until) return `quota exhausted on its last seat call (${last.scoredAt}); sitting out until ${new Date(until).toISOString()}`;
    return null;
  }
  if (typeof last.quotaUsedPercent === 'number' && last.quotaUsedPercent >= CODEX_QUOTA_FULL_PERCENT
    && Number.isFinite(resetAt) && now < resetAt) {
    return `quota gauge at ${last.quotaUsedPercent}% on its last seat call; sitting out until ${new Date(resetAt).toISOString()}`;
  }
  return null;
}
