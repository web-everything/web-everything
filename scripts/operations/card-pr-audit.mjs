/** Exact-head canonical admission for card PR producers; only absent evidence may trigger an audit. */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { checkCanonicalAuditForOpen } from './canonical-audit-gate.mjs';

export const AUDIT_RESERVE_MS = 10 * 60_000, OPEN_MARGIN_MS = 60_000;
export const CAP_MS = 45 * 60_000, MIN_MS = 5 * 60_000;
const detail = error => String(error?.message ?? error).slice(0, 500);

/** A short/unknown lease defers to a fresh run; never start work that can outlive ownership. */
export function leaseBudgetMs({ expiresAt, now, reserveMs, capMs, minMs }) {
  if (![expiresAt, now, reserveMs, capMs, minMs].every(Number.isFinite)) return null;
  const budget = Math.min(capMs, expiresAt - now - reserveMs);
  return Number.isFinite(budget) && budget >= minMs ? budget : null;
}

export async function auditCardHead({ repoDir, ref, sha, exec = execFileSync,
  check = checkCanonicalAuditForOpen, timeoutMs = CAP_MS }) {
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}(?![\s\S])/i.test(sha)) return { ok: false, reason: 'bad-sha' };
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return { ok: false, reason: 'bad-timeout' };
  const input = { repo: repoDir, ref, sha, exec, refreshMain: true };
  let result;
  try { result = await check(input); }
  catch (error) { return { ok: false, reason: 'canonical-audit-check-error', detail: detail(error) }; }
  if (result?.ok === true) return result.sha === sha ? { ok: true, audited: false }
    : { ok: false, reason: 'canonical-audit-sha-mismatch' };
  if (result?.reason === 'canonical-audit-weakened') return { ok: false, reason: 'canonical-audit-weakened' };
  if (result?.ok !== false || result.reason !== 'canonical-audit-missing' || result.sha !== sha
    || typeof result.message !== 'string'
    || !result.message.startsWith(`no canonical codex-audit record for ${sha} with coverage of origin/main`)) {
    return { ok: false, reason: 'canonical-audit-terminal', gateReason: result?.reason, detail: result?.message };
  }
  try {
    const output = await exec('node', [join(repoDir, 'scripts/operations/codex-audit.mjs'),
      '--base=origin/main', `--head=${sha}`, '--json', '--now'], {
      cwd: repoDir, timeout: timeoutMs, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    const record = JSON.parse(output);
    if (!record || Array.isArray(record) || record.verdict !== 'NOT WEAKENED' || record.head !== sha) {
      throw new Error('audit must return one NOT WEAKENED object for the exact head; inspect audit evidence before retrying');
    }
  } catch (error) { return { ok: false, reason: 'canonical-audit-failed', detail: detail(error) }; }
  try { result = await check(input); }
  catch (error) { return { ok: false, reason: 'canonical-audit-check-error', detail: detail(error) }; }
  return result?.ok === true && result.sha === sha ? { ok: true, audited: true }
    : { ok: false, reason: 'canonical-audit-unadmitted', gateReason: result?.reason };
}
