// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditCardHead, leaseBudgetMs } from '../card-pr-audit.mjs';
import { checkCanonicalAuditForOpen } from '../canonical-audit-gate.mjs';
import { AUDIT_SETTINGS_PATH } from '../codex-audit-io.mjs';

// The empty-store contract does not depend on historical question policy. Its nested resolver
// otherwise reads policy outside the gate's injected filesystem port.
vi.mock('../codex-audit.mjs', async importOriginal => ({ ...await importOriginal(), resolvePriorQuestionHashes: () => [] }));

const sha = 'a'.repeat(40), other = 'b'.repeat(40), ref = 'lane/card-fixture';
const absent = { ok: false, sha, reason: 'canonical-audit-missing',
  message: `no canonical codex-audit record for ${sha} with coverage of origin/main. Run the auditor.` };
const dirs = [];
afterEach(() => { vi.useRealTimers(); dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })); });
function fixture() {
  const repoDir = mkdtempSync(join(tmpdir(), 'card-audit-')); dirs.push(repoDir);
  return { repoDir, ref, sha, check: vi.fn().mockReturnValueOnce(absent).mockReturnValue({ ok: true, sha }),
    exec: vi.fn(() => JSON.stringify({ verdict: 'NOT WEAKENED', head: sha })) };
}

it('T1 accepts exact gate admission without another audit (including gate waivers and carry)', async () => {
  const f = fixture(); f.check.mockReset().mockReturnValue({ ok: true, sha });
  expect(await auditCardHead(f)).toEqual({ ok: true, audited: false });
  expect(f.exec).not.toHaveBeenCalled();
  expect(f.check).toHaveBeenCalledWith({ repo: f.repoDir, ref, sha, exec: f.exec, refreshMain: true });
});
it.each([undefined, 123456])('T2 audits absent evidence with the exact head, bounded timeout %s, then rechecks', async timeoutMs => {
  const f = fixture();
  expect(await auditCardHead({ ...f, ...(timeoutMs === undefined ? {} : { timeoutMs }) })).toEqual({ ok: true, audited: true });
  expect(f.exec).toHaveBeenCalledOnce();
  expect(f.exec).toHaveBeenCalledWith('node', [join(f.repoDir, 'scripts/operations/codex-audit.mjs'),
    '--base=origin/main', `--head=${sha}`, '--json', '--now'], expect.objectContaining({ cwd: f.repoDir, timeout: timeoutMs ?? 45 * 60_000 }));
  expect(f.check).toHaveBeenCalledTimes(2);
  expect(f.check.mock.invocationCallOrder[0]).toBeLessThan(f.exec.mock.invocationCallOrder[0]);
  expect(f.exec.mock.invocationCallOrder[0]).toBeLessThan(f.check.mock.invocationCallOrder[1]);
});
it.each([
  ['veto', { reason: 'canonical-audit-weakened' }, 'canonical-audit-weakened'],
  ['another head admitted', { ok: true, sha: other }, 'canonical-audit-sha-mismatch'],
  ['missing admitted head', { ok: true, sha: undefined }, 'canonical-audit-sha-mismatch'],
  ...['ambiguous-merge-base', 'empty-net-diff', 'unknown'].map(reason => [reason, { reason }, 'canonical-audit-terminal']),
  ...['main not refreshed: offline', 'the audit record file has a malformed record',
    'the audit record file has an unreadable/truncated line',
    `no canonical codex-audit record for ${sha} (audit evidence or settings unreadable)`,
    'cannot verify newer WEAKENED audits: fingerprint lookup failed'].map(message => [message,
    { reason: 'canonical-audit-missing', message }, 'canonical-audit-terminal']),
  ['absent for another sha', { ...absent, sha: other }, 'canonical-audit-terminal'],
  ['missing result', null, 'canonical-audit-terminal'],
  ['truthy admission', { ok: 'yes' }, 'canonical-audit-terminal'],
])('T3 refuses %s without Codex or another check', async (_name, result, reason) => {
  const f = fixture(); f.check.mockReset().mockReturnValue(result && { ...absent, ...result });
  expect(await auditCardHead(f)).toMatchObject({ ok: false, reason });
  expect(f.exec).not.toHaveBeenCalled();
  expect(f.check).toHaveBeenCalledOnce();
});
it.each([1, 3, 4])('T3 refuses auditor exit %s', async status => {
  const f = fixture(); f.exec.mockImplementation(() => { throw Object.assign(new Error('audit exited'), { status }); });
  expect(await auditCardHead(f)).toMatchObject({ ok: false, reason: 'canonical-audit-failed' });
  expect(f.check).toHaveBeenCalledOnce();
});
it.each(['not json', '{}\n{}', 'null', '[]', JSON.stringify({ verdict: 'WEAKENED', head: sha }),
  JSON.stringify({ head: sha }), JSON.stringify({ verdict: 'NOT WEAKENED' }),
  JSON.stringify({ verdict: 'NOT WEAKENED', head: other }),
])('T3 refuses malformed or nonpassing auditor output %s', async output => {
  const f = fixture(); f.exec.mockReturnValue(output);
  expect(await auditCardHead(f)).toMatchObject({ ok: false, reason: 'canonical-audit-failed' });
  expect(f.check).toHaveBeenCalledOnce();
});
it.each([{ ok: false, reason: 'canonical-audit-missing' }, { ok: true, sha: other }, null])('T3 refuses an unadmitted post-audit check %j', async result => {
  const f = fixture(); f.check.mockReset().mockReturnValueOnce(absent).mockReturnValueOnce(result);
  expect(await auditCardHead(f)).toMatchObject({ ok: false, reason: 'canonical-audit-unadmitted' });
  expect(f.exec).toHaveBeenCalledOnce();
});
it.each([false, true])('T4 classifies a check exception without rethrow (post-audit: %s)', async post => {
  const f = fixture(); f.check.mockReset();
  if (post) f.check.mockReturnValueOnce(absent);
  f.check.mockImplementationOnce(() => { throw new Error('offline'); });
  expect(await auditCardHead(f)).toEqual({ ok: false, reason: 'canonical-audit-check-error', detail: 'offline' });
  expect(f.exec).toHaveBeenCalledTimes(post ? 1 : 0);
});
it.each(['', 'a'.repeat(39), sha + '\n', undefined])('T3 rejects invalid sha %j before IO', async invalid => {
  const f = fixture();
  expect(await auditCardHead({ ...f, sha: invalid })).toEqual({ ok: false, reason: 'bad-sha' });
  expect(f.check).not.toHaveBeenCalled(); expect(f.exec).not.toHaveBeenCalled();
});
it.each([0, -1, NaN, Infinity])('T3 rejects timeout %s before IO', async timeoutMs => {
  const f = fixture();
  expect(await auditCardHead({ ...f, timeoutMs })).toEqual({ ok: false, reason: 'bad-timeout' });
  expect(f.check).not.toHaveBeenCalled(); expect(f.exec).not.toHaveBeenCalled();
});
it.each([
  [100, 0, 10, 45, 5, 45], [40, 10, 10, 45, 5, 20], [25, 10, 10, 45, 5, 5],
  [24, 10, 10, 45, 5, null], [Infinity, 0, 10, 45, 5, null], [100, NaN, 10, 45, 5, null],
  [100, -Infinity, 10, 45, 5, null], [NaN, 0, 10, 45, 5, null],
])('T3b bounds the lease budget (%j, %j)', (expiresAt, now, reserveMs, capMs, minMs, expected) => {
  expect(leaseBudgetMs({ expiresAt, now, reserveMs, capMs, minMs })).toBe(expected);
});
it.each(['empty', 'malformed', 'truncated', 'unreadable', 'fetch-failed'])('T4b pins the real gate absent-evidence branch: %s', async kind => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T00:00:00Z'));
  const f = fixture();
  const prefs = join(f.repoDir, 'prefs.json'), store = join(f.repoDir, 'records.jsonl');
  const readFile = path => {
    if (path === AUDIT_SETTINGS_PATH) return JSON.stringify({ auditRecordPath: store });
    if (path === prefs) return '{}';
    if (path === store) {
      if (kind === 'unreadable') throw new Error('unreadable');
      return kind === 'malformed' ? '{}' : kind === 'truncated' ? '{' : '';
    }
    throw Object.assign(new Error('fixture absent file'), { code: 'ENOENT' });
  };
  const exec = (cmd, args) => {
    expect(cmd).toBe('git'); expect(args.slice(0, 2)).toEqual(['-C', f.repoDir]);
    if (args[2] === 'rev-parse') return sha;
    if (args[2] === 'merge-base') return other;
    if (args[2] === 'diff') throw Object.assign(new Error('changed'), { status: 1 });
    throw new Error('unexpected fixture command');
  };
  const result = checkCanonicalAuditForOpen({ repo: f.repoDir, ref, sha, exec, readFile,
    fetchMain: () => { if (kind === 'fetch-failed') throw new Error('offline'); }, refreshMain: true,
    env: { HOME: f.repoDir, WE_PLATFORM_PREFERENCES_FILE: prefs }, warn: () => {} });
  expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', sha });
  f.check.mockReset().mockReturnValueOnce(result).mockReturnValueOnce({ ok: true, sha });
  if (kind === 'empty') {
    expect(result.message).toBe(`no canonical codex-audit record for ${sha} with coverage of origin/main. Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=${sha}, then retry opening the PR.`);
    expect(await auditCardHead(f)).toEqual({ ok: true, audited: true });
  } else {
    expect(await auditCardHead(f)).toMatchObject({ ok: false, reason: 'canonical-audit-terminal' });
    expect(f.exec).not.toHaveBeenCalled();
  }
});
