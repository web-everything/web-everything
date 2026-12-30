/** @file pr-stall-sweep.test.mjs
 * @description Slice 2 of the automatic PR stall sweep: settings + kill switch, the shadow pass and its audit log, the
 *   rate limits, and the hard rule that shadow mode makes ZERO GitHub writes.
 */
import { restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import * as sweepModule from '../pr-stall-sweep.mjs';
import * as redTeamPolicy from '../../lib/red-team-gate.mjs';
import * as roundJudgePolicy from '../round-judge-shadow.mjs';
import { AUTOMATION_LOGINS } from '../../lib/marker-authorship.mjs';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import { mkdtempSync, rmSync, readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readAuditHistory, resolveStallSweepSettings, runStallSweep, planStallActions, stallSweepDir, strictGh, strictDrainText, STALL_SWEEP_DEFAULTS } from '../pr-stall-sweep.mjs';
import { resetCascadeLogForTest } from '../../lib/policy-cascade.mjs';
import { judgeRound } from '../../lib/round-judge.mjs';
import { createPrSweepReader } from '../../operations/pr-sweep-io.mjs';
import { assessPrSweep } from '../../operations/pr-sweep-core.mjs';
import { runPrSweep } from '../pr-sweep.mjs';
import { runPrSweepJob } from '../pr-sweep-job.mjs';
import { publishStalledDigest } from '../pr-stall-digest.mjs';
import { sidecarsOf, replay, runOnce, unacknowledged } from '../../operations/needs-you-feed.mjs';
import { dispatchManualPass } from '../../operations/manual-daemon-pass-io.mjs';
import { abandonStaleRedTeamRun, planRedTeamRecovery } from '../../lib/review-red-team-on-skip.mjs';
import { readRecoveryWitness } from '../../lib/drain-red-team-evidence.mjs';

// Keep the future default live-dispatch path hermetic as well as the injected seam.
vi.mock('../../operations/manual-daemon-pass-io.mjs', () => ({ dispatchManualPass: vi.fn(async () => ({ status: 'dispatched', jobPid: 24680 })) }));
// The default abandonment seam is the shared stale-run abandonment; keep it hermetic but observable.
vi.mock('../../lib/review-red-team-on-skip.mjs', async importOriginal => ({ ...await importOriginal(),
  abandonStaleRedTeamRun: vi.fn(() => ({ ok: true })),
  // The default post-abandonment re-plan seam and its witness reader stay hermetic but observable.
  planRedTeamRecovery: vi.fn(() => ({ mode: 'fresh', abandon: false })) }));
vi.mock('../../lib/drain-red-team-evidence.mjs', async importOriginal => ({ ...await importOriginal(),
  readRecoveryWitness: vi.fn(() => ({})) }));

const REPO = 'web-everything/web-everything';
const HEAD = 'a'.repeat(40);
const NOW = Date.parse('2026-10-21T18:00:00Z');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });
const auditDir = () => { const root = mkdtempSync(join(tmpdir(), 'stall-')); roots.push(root); return join(root, 'pr-stall-sweep'); };
const lines = (dir) => { const f = join(dir, '2026-10.jsonl'); return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []; };
const shadow = (o = {}) => ({ value: { ...STALL_SWEEP_DEFAULTS, mode: 'shadow', ...o }, sources: { mode: 'test' }, errors: [] });

const old = new Date(NOW - 3 * 3600_000).toISOString();
const PRS = [
  { number: 11, state: 'OPEN', title: 'fixer gone', url: 'u', isDraft: false, headRefOid: HEAD, updatedAt: old, createdAt: old, body: '', labels: [{ name: 'review:changes' }], statusCheckRollup: [] },
  { number: 12, state: 'OPEN', title: 'at the cap', url: 'u', isDraft: false, headRefOid: 'b'.repeat(40), updatedAt: old, createdAt: old, body: '', labels: [{ name: 'status:at-round-limit' }], statusCheckRollup: [] },
];
/** A fake `gh` that answers the read verbs and records every call. */
function fakeGh({ prs = PRS, truncated = false, fileCount = 1, changedFiles = truncated ? 150 : fileCount } = {}) {
  const calls = [];
  const gh = (_bin, args) => {
    calls.push(args);
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(prs);
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('headRefOid')) {
      return JSON.stringify({ headRefOid: prs.find(p => String(p.number) === String(args[2]))?.headRefOid });
    }
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('commits')) {
      const pr = prs.find((p) => String(p.number) === String(args[2]));
      return JSON.stringify({ commits: [{ oid: pr?.commitOid ?? pr?.headRefOid, committedDate: old }] });
    }
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('changedFiles')) return JSON.stringify({ changedFiles });
    if (args[0] === 'api' && /\/files\?/.test(String(args.at(-1)))) {
      const page = Number(new URLSearchParams(args.at(-1).split('?')[1]).get('page'));
      const start = (page - 1) * 100;
      return JSON.stringify(Array.from({ length: Math.max(0, Math.min(100, fileCount - start)) }, (_, i) => ({ filename: `scripts/file-${start + i}.mjs` })));
    }
    if (args[0] === 'api' && /\/git\/commits\//.test(args[1])) {
      const pr = prs.find(p => p.commitOid && args[1].endsWith(p.headRefOid)) ?? prs.find(p => args[1].endsWith(p.headRefOid));
      return JSON.stringify({ sha: pr?.commitOid ?? pr?.headRefOid, committer: { date: old } });
    }
    if (args[0] === 'api') return JSON.stringify([[]]);
    throw new Error(`unexpected gh ${args.join(' ')}`);
  };
  return { gh, calls };
}
const WRITE_FLAGS = ['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input'];
function expectReadOnly(calls) {
  expect(calls.length).toBeGreaterThan(0);
  for (const a of calls) {
    expect(['pr', 'api'], a.join(' ')).toContain(a[0]);
    if (a[0] === 'pr') expect(['list', 'view'], a.join(' ')).toContain(a[1]);
    for (const f of WRITE_FLAGS) expect(a, a.join(' ')).not.toContain(f);
  }
}
const reader = (gh, unreadable = false) => {
  const r = createPrSweepReader({ run: gh, ps: () => '', readText: () => '', now: () => NOW, settings: () => ({ prSweep: { repos: [REPO] } }) });
  return unreadable ? (i) => ({ ...r(i), unreadable: ['drain log: torn'] }) : r;
};

describe('settings', () => {
  const file = (block) => (path) => { if (String(path).endsWith('pr-stall-sweep.json')) return JSON.stringify({ prStallSweep: block }); const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; };
  const log = () => {};
  it('repository shared ceiling resolves to one with tool provenance', () => {
    const log = vi.fn();
    const result = resolveStallSweepSettings({ env: { WE_POLICY_CASCADE_LOG: '1' }, log });
    expect(result).toMatchObject({ value: { maxActionsPerPrHead: 1 }, sources: { maxActionsPerPrHead: 'tool' }, errors: [] });
    expect(log.mock.calls.map(([line]) => line).join('\n')).toContain('maxActionsPerPrHead=1 (tool)');
  });
  it.each([3, Number.MAX_SAFE_INTEGER])('shared ceiling validator accepts %s without changing its safe-integer bound', cap => {
    expect(resolveStallSweepSettings({ env: {}, read: file({ maxActionsPerPrHead: cap }), log }))
      .toMatchObject({ value: { maxActionsPerPrHead: cap }, sources: { maxActionsPerPrHead: 'tool' }, errors: [] });
  });
  it('shared ceiling validator rejects values above the safe-integer bound', () => {
    const result = resolveStallSweepSettings({ env: {}, read: file({ maxActionsPerPrHead: Number.MAX_SAFE_INTEGER + 1 }), log });
    expect(result.value.maxActionsPerPrHead).toBe(1);
    expect(result.errors.join(' ')).toContain('maxActionsPerPrHead');
  });
  it('digest defaults to true in both the standard and the repository settings', () => {
    expect(STALL_SWEEP_DEFAULTS.digest).toBe(true);
    expect(resolveStallSweepSettings({ env: {}, read: file({}), log })).toMatchObject({ value: { digest: true }, sources: { digest: 'standard' } });
    const repo = JSON.parse(readFileSync(join(process.cwd(), 'scripts/settings/pr-stall-sweep.json'), 'utf8'));
    expect(repo.prStallSweep.digest).toBe(true);
  });
  it('R452: repository settings keep the shared ceiling at one and allow two red-team restarts per head, then needs-you', () => {
    const repo = JSON.parse(readFileSync(join(process.cwd(), 'scripts/settings/pr-stall-sweep.json'), 'utf8'));
    expect(repo.prStallSweep.maxActionsPerPrHead).toBe(1);
    expect(repo.prStallSweep.maxRedTeamRestartsPerHead).toBe(2);
  });
  it.each([['false', false], ['0', false], ['true', true], ['1', true]])('parses WE_PR_STALL_SWEEP_DIGEST=%s as %s', (raw, value) => {
    expect(resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_DIGEST: raw }, read: file({ digest: !value }), log }))
      .toMatchObject({ value: { digest: value }, sources: { digest: 'env' }, errors: [] });
  });
  it.each(['yes', '', 'FALSE', '2'])('rejects invalid digest environment value %j', raw => {
    const result = resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_DIGEST: raw }, read: file({ digest: false }), log });
    expect(result.value.digest).toBe(false);
    expect(result.errors.join(' ')).toMatch(/digest/);
  });
  it.each([null, 'false', 0, {}, []])('rejects invalid digest file value %j', digest => {
    const result = resolveStallSweepSettings({ env: {}, read: file({ digest }), log });
    expect(result.value.digest).toBe(true);
    expect(result.errors.join(' ')).toMatch(/digest/);
  });
  it.each(Object.keys(STALL_SWEEP_DEFAULTS))('validates the %s setting and uses its closed fallback', key => {
    const standard = STALL_SWEEP_DEFAULTS[key];
    // The cascade flattens map leaves: the empty stateLanes standard is represented by an absent map.
    const effective = value => key === 'stateLanes' && value === undefined ? {} : value;
    const defaults = resolveStallSweepSettings({ env: {}, read: file({}), log });
    expect(effective(defaults.value[key])).toEqual(standard);
    // Exercise the real cascade validator, including leaves of map settings.
    const invalid = typeof standard === 'object'
      ? Object.fromEntries((key === 'stateLanes' ? ['fixing'] : Object.keys(standard)).map(leaf => [leaf, 'invalid-setting-value']))
      : 'invalid-setting-value';
    const result = resolveStallSweepSettings({ env: {}, read: file({ [key]: invalid }), log });
    expect(effective(result.value[key])).toEqual(key === 'maxRedTeamRestartsPerHead' ? 0 : standard);
    expect(result.errors.join(' ')).toContain(key);
  });
  it('is off by standard, and every leaf carries its source', () => {
    const s = resolveStallSweepSettings({ env: {}, read: file({}), log });
    expect(s.value).toMatchObject({ mode: 'off', intervalMinutes: 15, maxActionsPerSweep: 3, maxActionsPerHour: 6, maxActionsPerPrHead: 1, grantCeiling: 10 });
    expect(s.sources.mode).toBe('standard');
  });
  it('the repo file, then env, win in order', () => {
    expect(resolveStallSweepSettings({ env: {}, read: file({ mode: 'shadow' }), log })).toMatchObject({ value: { mode: 'shadow' }, sources: { mode: 'tool' } });
    expect(resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_MODE: 'off' }, read: file({ mode: 'shadow' }), log })).toMatchObject({ value: { mode: 'off' }, sources: { mode: 'env' } });
    expect(resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_MAX_ACTIONS_PER_HOUR: '2' }, read: file({}), log }).value.maxActionsPerHour).toBe(2);
  });
  it('an unusable kill-switch value turns the sweep OFF', () => {
    const s = resolveStallSweepSettings({ env: { WE_PR_STALL_SWEEP_MODE: 'yes please' }, read: file({ mode: 'shadow' }), log });
    expect(s.value.mode).toBe('off');
    expect(s.sources.mode).toMatch(/unusable/);
  });
  it('an unusable mode in the repo file is OFF, never a lower layer\'s shadow', () => {
    const read = (path) => { if (String(path).endsWith('pr-stall-sweep.json')) return JSON.stringify({ prStallSweep: { mode: 'sure' } });
      if (/platform-preferences/.test(String(path))) return JSON.stringify({ prStallSweep: { mode: 'shadow' } }); const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; };
    expect(resolveStallSweepSettings({ env: {}, read, log }).value.mode).toBe('off');
    expect(resolveStallSweepSettings({ env: {}, read: file({ mode: { nested: 'shadow' } }), log }).value.mode).toBe('off');
    const emptyMode = (path) => (String(path).endsWith('pr-stall-sweep.json') ? JSON.stringify({ prStallSweep: { mode: {} } }) : read(path));
    expect(resolveStallSweepSettings({ env: {}, read: emptyMode, log }).value.mode).toBe('off');
  });
  it.each([['null'], ['[]'], ['"off"']])('a settings file whose root is %s means OFF', (root) => {
    const read = (path) => (String(path).endsWith('pr-stall-sweep.json') ? root : JSON.stringify({ prStallSweep: { mode: 'shadow' } }));
    expect(resolveStallSweepSettings({ env: {}, read, log }).value.mode).toBe('off');
  });
  it('an unreadable settings layer means OFF', () => {
    const torn = (path) => { if (String(path).endsWith('pr-stall-sweep.json')) return '{"prStallSweep": {"mode": "off"'; return JSON.stringify({ prStallSweep: { mode: 'shadow' } }); };
    expect(resolveStallSweepSettings({ env: {}, read: torn, log }).value.mode).toBe('off');
  });
  it.each([[false], ['off'], [[]], [null]])('a settings block that is %j means OFF', (block) => {
    const read = (path) => (String(path).endsWith('pr-stall-sweep.json') ? JSON.stringify({ prStallSweep: block }) : JSON.stringify({ prStallSweep: { mode: 'shadow' } }));
    expect(resolveStallSweepSettings({ env: {}, read, log }).value.mode).toBe('off');
  });
  it('a wrong-shape override never loosens a valid stricter platform value', () => {
    const read = (path) => (String(path).endsWith('pr-stall-sweep.json') ? JSON.stringify({ prStallSweep: { maxActionsPerHour: { a: 50 }, grantCeiling: { b: 10 } } })
      : JSON.stringify({ prStallSweep: { maxActionsPerHour: 1, grantCeiling: 1 } }));
    const s = resolveStallSweepSettings({ env: {}, read, log });
    expect([s.value.maxActionsPerHour, s.value.grantCeiling]).toEqual([1, 1]);
  });
  it('the final values are logged with their sources', () => {
    const out = []; resolveStallSweepSettings({ env: { WE_POLICY_CASCADE_LOG: '1', WE_PR_STALL_SWEEP_MODE: 'bogus' }, read: file({ mode: 'shadow' }), log: (l) => out.push(l) });
    expect(out.join('\n')).toMatch(/prStallSweep.*mode="off" \(unusable mode value: off\)/);
  });
  it('a nested object where a number belongs falls back to the standard', () => {
    const s = resolveStallSweepSettings({ env: {}, read: file({ maxActionsPerHour: { a: 50 }, maxActionsPerSweep: { b: 9 } }), log });
    expect([s.value.maxActionsPerHour, s.value.maxActionsPerSweep]).toEqual([6, 3]);
    expect(s.errors.join(' ')).toMatch(/tool\.maxActionsPerHour=.*wrong shape/);
  });
  it('the classifier policies are cascade leaves; an invalid one is refused, not applied', () => {
    const s = resolveStallSweepSettings({ env: {}, read: file({ stateLanes: { fixing: 'operator' }, policyActions: { grant: false }, grantCeiling: 99 }), log });
    expect(s.value.stateLanes).toEqual({ fixing: 'operator' });
    expect(s.value.policyActions.grant).toBe(false);
    expect(s.value.grantCeiling).toBe(10);
    expect(s.errors.join(' ')).toMatch(/grantCeiling/);
  });
  it('the audit dir override only counts for a pr-stall-sweep directory', () => {
    expect(stallSweepDir({ WE_PR_STALL_SWEEP_DIR: '/tmp/elsewhere' })).toMatch(/\.operations\/pr-stall-sweep$/);
    expect(stallSweepDir({ WE_PR_STALL_SWEEP_DIR: '/tmp/x/pr-stall-sweep' })).toBe('/tmp/x/pr-stall-sweep');
  });
});

describe('the shadow pass', () => {
  it('makes ZERO GitHub writes, and logs what it would do', async () => {
    const { gh, calls } = fakeGh(); const dir = auditDir();
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expectReadOnly(calls);
    expect(calls.some((a) => a[0] === 'api' && /\/pulls\/12\/files\?per_page=100&page=1$/.test(a.at(-1)))).toBe(true); // the judged row read its file list
    const recs = lines(dir);
    expect(recs.map((r) => r.phase).sort()).toEqual(['operator', 'pass', 'would-do']);
    expect(recs.find((r) => r.phase === 'would-do')).toMatchObject({ lane: 'system', action: 'tooling-card', pr: 11, mode: 'shadow' });
    expect(recs.find((r) => r.phase === 'operator')).toMatchObject({ pr: 12, lane: 'operator' });
    expect(out.state.lastRunAt).toBe(NOW);
  });
  it('`on` is not implemented: it behaves exactly as shadow, still with zero writes', async () => {
    const { gh, calls } = fakeGh(); const dir = auditDir();
    await runStallSweep({ now: NOW, env: {}, settings: shadow({ mode: 'on' }), gh, read: reader(gh), dir, log: () => {} });
    expectReadOnly(calls);
    expect(lines(dir).find((r) => r.phase === 'would-do').modeNote).toMatch(/not implemented/);
  });
  it('off reads nothing and writes nothing', async () => {
    const { gh, calls } = fakeGh(); const dir = auditDir();
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow({ mode: 'off' }), gh, read: reader(gh), dir })).skipped).toBe('off');
    expect(calls).toEqual([]); expect(lines(dir)).toEqual([]);
  });
  it('waits its interval, and never repeats a line for the same head', async () => {
    const { gh } = fakeGh(); const dir = auditDir();
    const first = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expect((await runStallSweep({ now: NOW + 60_000, env: {}, state: first.state, settings: shadow(), gh, read: reader(gh), dir })).skipped).toBe('not-due');
    await runStallSweep({ now: NOW + 20 * 60_000, env: {}, state: first.state, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expect(lines(dir).filter((r) => r.phase !== 'pass').length).toBe(2);
  });
  it('an incomplete read plans no action', async () => {
    const { gh } = fakeGh(); const dir = auditDir();
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh, true), dir, log: () => {} });
    expect(out.act).toEqual([]);
    expect(lines(dir).map((r) => r.phase)).toEqual(['pass']);
  });
  it('an unreadable file list or a corrupt audit history plans no action', async () => {
    const { gh } = fakeGh(); const dir = auditDir();
    const failing = async () => { throw new Error('gh 502'); };
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), readFiles: failing, dir, log: () => {} })).act).toEqual([]);
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), readFiles: async () => [undefined], dir: auditDir(), log: () => {} })).act).toEqual([]);
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), readFiles: async () => [], dir: auditDir(), log: () => {} })).act).toEqual([]);
    const failClosed = () => ({ verdict: 'escalate', reasons: ['fail-closed: x'], evidence: { failClosed: true } });
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), judge: failClosed, dir: auditDir(), log: () => {} })).act).toEqual([]);
    const dir2 = auditDir(); mkdirSync(dir2, { recursive: true }); writeFileSync(join(dir2, '2026-09.jsonl'), '{"phase":"would-do"\n');
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: dir2, log: () => {} });
    expect(out.act).toEqual([]); expect(out.incomplete).toBe(true);
  });
  it('a referral hold with no findings block still runs the judge for its own trigger (never a null verdict)', async () => {
    const pr = { ...PRS[0], number: 14, labels: [] };
    const { gh } = fakeGh({ prs: [pr] });
    const hold = [[{ user: { login: AUTOMATION_LOGINS[0], ...restAccount(AUTOMATION_LOGINS[0]) }, created_at: new Date(NOW - 2 * 3600_000).toISOString(), body: 'review paused: 2 referrals need a ruling; it resumes on a new push, a ruling, or a send-back\n\n<!-- review-referral-hold: a1b5166bcd74 -->' }]];
    const wrapped = (bin, args, o) => (/\/comments\?/.test(String(args.at(-1))) ? JSON.stringify(hold) : gh(bin, args, o));
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh: wrapped, read: reader(strictGh(wrapped)), dir: auditDir(), log: () => {} });
    // the REAL judge ran (a verdict, not null) on empty evidence, so it fails closed to the operator with its own reason
    expect(out.items[0]).toMatchObject({ lane: 'operator', verdict: 'send-back' });
    expect(out.act).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/not an object/);
  });
  it('an at-round-limit PR runs the real judge for review-cap and fails closed to the operator (never a grant, never an action)', async () => {
    // red-team-cap is not parameterised here: its waiting state needs a held round-cap gate record, which detectRoundCap
    // always reads as that same trigger, so the empty-thread branch cannot be reached for it.
    const { gh } = fakeGh({ prs: [PRS[1]] });
    const calls = [];
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: auditDir(), log: () => {},
      judge: (a) => { calls.push(a); return judgeRound(a); } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ trigger: 'review-cap', comments: [] });
    expect(out.items[0]).toMatchObject({ state: 'at-round-limit', lane: 'operator', verdict: 'send-back' });
    expect(out.act).toEqual([]);
  });
  it.each([false, true])('a canonical later verdict settles a same-head hold through the sweep (%s)', async (settled) => {
    const pr = PRS[1]; const { gh } = fakeGh({ prs: [pr] }); const dir = auditDir();
    // The sweep reader observes a later commit time and selects at-round-limit; the judge requires a later
    // verdict to settle the hold because its named head still equals the live head.
    const comments = [{ user: { login: AUTOMATION_LOGINS[0], ...restAccount(AUTOMATION_LOGINS[0]) }, created_at: new Date(NOW - 4 * 3600_000).toISOString(),
      body: `review paused: head ${pr.headRefOid} was already reviewed\n\nWaiting on your ruling (block, card or not-real):\n- \`src/a.mjs:5\` — x\n\n<!-- review-referral-hold: a1b5166bcd74 -->` }];
    if (settled) comments.push({ user: { login: AUTOMATION_LOGINS[0], ...restAccount(AUTOMATION_LOGINS[0]) }, created_at: new Date(NOW - 2 * 3600_000).toISOString(),
      body: `🔁 review — changes requested\n\nRecorded by babysit-2019.\n\nhead ${pr.headRefOid}\n- \`src/a.mjs:5\` — not real here` });
    const wrapped = (bin, args, o) => /\/comments\?/.test(String(args.at(-1))) ? JSON.stringify([comments]) : gh(bin, args, o);
    const judge = vi.fn(judgeRound);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh: wrapped, read: reader(strictGh(wrapped)),
      judge, dir, log: () => {} });
    if (settled) {
      expect(judge).toHaveBeenCalledOnce();
      expect(judge.mock.calls[0][0]).toMatchObject({ trigger: 'review-cap' });
      expect(out.items[0]).toMatchObject({ state: 'at-round-limit', verdict: 'send-back' });
      expect(out.items[0].reason).not.toContain('trigger-mismatch');
    } else {
      expect(judge).not.toHaveBeenCalled();
      expect(out.items[0]).toMatchObject({ state: 'at-round-limit', lane: 'operator',
        reason: 'fail-closed: trigger-mismatch: referral-hold vs review-cap' });
      expect(lines(dir).find(r => r.phase === 'operator')).toMatchObject({ reason: 'fail-closed: trigger-mismatch: referral-hold vs review-cap' });
    }
    expect(JSON.stringify(out)).not.toContain('not an object');
    expect(out.act).toEqual([]);
  });
  it('one unreadable PR row makes the whole pass plan nothing', async () => {
    const fresh = { ...PRS[0], number: 13, headRefOid: 'not-a-sha', updatedAt: new Date(NOW).toISOString(), labels: [] };
    const { gh } = fakeGh({ prs: [...PRS, fresh] }); const dir = auditDir();
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expect(out.act).toEqual([]); expect(out.incomplete).toBe(true);
  });
  it.each([['an event with no label', { events: [[{ event: 'labeled', created_at: old }]] }], ['commits that are not a list', { commits: {} }],
    ['a comment with no body', { comments: [[{ user: { login: 'x' }, created_at: old }]] }]])('the strict gh seam turns %s into an unreadable PR, and the pass plans nothing', async (_n, bad) => {
    const { gh } = fakeGh();
    const wrapped = (bin, args, o) => {
      const p = String(args.at(-1));
      if (bad.events && /\/events\?/.test(p)) return JSON.stringify(bad.events);
      if (bad.comments && /\/comments\?/.test(p)) return JSON.stringify(bad.comments);
      if (bad.commits && (args.includes('commits') || args[0] === 'api' && /\/git\/commits\//.test(args[1]))) return JSON.stringify({ commits: bad.commits });
      return gh(bin, args, o);
    };
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh: wrapped, read: reader(strictGh(wrapped)), dir: auditDir(), log: () => {} });
    expect(out.act).toEqual([]); expect(out.incomplete).toBe(true);
  });
  it('a truncated file list (gh caps it at 100) plans nothing', async () => {
    const { gh } = fakeGh({ truncated: true });
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: auditDir(), log: () => {} });
    expect(out.act).toEqual([]); expect(out.errors.join(' ')).toMatch(/truncated/);
  });
  it('pages the file list past 100 files', async () => {
    const { gh, calls } = fakeGh({ prs: [PRS[1]], fileCount: 129 });
    const judge = vi.fn(judgeRound);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), judge, dir: auditDir(), log: () => {} });
    const expected = Array.from({ length: 129 }, (_, i) => `scripts/file-${i}.mjs`);
    expect(judge).toHaveBeenCalledOnce();
    expect(judge.mock.calls[0][0].files).toEqual(expected);
    expect(calls.filter(a => /\/files\?/.test(String(a.at(-1)))).map(a => a.at(-1))).toEqual([
      `repos/${REPO}/pulls/12/files?per_page=100&page=1`, `repos/${REPO}/pulls/12/files?per_page=100&page=2`,
    ]);
    expect(out.errors).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/not an object/);
    expectReadOnly(calls);
  });
  it('ends file pagination on an empty page after a full page', async () => {
    const { gh, calls } = fakeGh({ prs: [PRS[1]], fileCount: 100 });
    const judge = vi.fn(judgeRound);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), judge, dir: auditDir(), log: () => {} });
    expect(judge.mock.calls[0][0].files).toHaveLength(100);
    expect(calls.filter(a => /\/files\?/.test(String(a.at(-1))))).toHaveLength(2);
    expect(out.errors).toEqual([]);
  });
  it.each([3000, 3001, 2999])('surfaces a file list over the 3000-file cap as file-list-over-cap, not a null verdict', async changedFiles => {
    // Counts at/above the ceiling park immediately; a list reaching it also parks even if the count was lower.
    const { gh, calls } = fakeGh({ fileCount: 3000, changedFiles });
    const dir = auditDir(); const judge = vi.fn(judgeRound);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), judge, dir, log: () => {} });
    expect(judge).not.toHaveBeenCalled();
    expect(out.incomplete).toBe(true);
    expect(out.act).toEqual([]);
    const item = out.items.find(i => i.pr === 12);
    expect(item).toMatchObject({ repo: REPO, head: PRS[1].headRefOid, state: 'at-round-limit', title: 'at the cap',
      lane: 'operator', action: 'ruling-needed', reason: expect.stringContaining('file-list-over-cap'),
      fileList: { state: 'file-list-over-cap', cap: 3000, changedFiles, listedFiles: changedFiles >= 3000 ? 0 : 3000 } });
    expect(item.key).toBe(`${item.prHead}:file-list-over-cap`);
    expect(lines(dir).find(r => r.phase === 'pass')).toMatchObject({ incomplete: true, readFailed: true });
    expect(lines(dir).find(r => r.phase === 'operator')).toMatchObject(item);
    expect(out.records.find(r => r.phase === 'operator')).toMatchObject(item);
    expect(JSON.stringify(out)).not.toMatch(/not an object/);
    expect(calls.filter(a => /\/files\?/.test(String(a.at(-1))))).toHaveLength(changedFiles >= 3000 ? 0 : 30);
    expectReadOnly(calls);
  });
  it.each([{}, [{ filename: 42 }], [{ path: 'scripts/foo.mjs' }], [{ filename: '' }], Array(101).fill({ filename: 'x' })].map(page => [page]))(
    'a malformed file page fails closed through the strict gh seam (%j)', async page => {
      const { gh } = fakeGh(); const judge = vi.fn(judgeRound);
      const wrapped = (bin, args, opts) => /\/files\?/.test(String(args.at(-1))) ? JSON.stringify(page) : gh(bin, args, opts);
      expect(() => strictGh(wrapped)('gh', ['api', `repos/${REPO}/pulls/12/files?per_page=100&page=1`])).toThrow(/malformed gh response/);
      const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh: wrapped, read: reader(gh), judge, dir: auditDir(), log: () => {} });
      expect(judge).not.toHaveBeenCalled();
      expect(out.incomplete).toBe(true);
      expect(out.act).toEqual([]);
      expect(out.errors.join(' ')).toMatch(/malformed gh response/);
    });
  it('a malformed drain skip row makes the drain log unreadable', () => {
    const line = (rows) => `x\n2026 merge-ai-prs · skip-reasons: ${JSON.stringify(rows)}\n`;
    expect(strictDrainText(() => line([{ num: 11, kind: 'not-certified' }]))('p')).toMatch(/skip-reasons/);
    expect(() => strictDrainText(() => line([{ num: '11', kind: 'not-certified' }]))('p')).toThrow(/malformed/);
    expect(strictDrainText(() => 'no marker')('p')).toBe('no marker');
  });
  it('a held audit lock plans nothing', async () => {
    const { gh } = fakeGh(); const dir = auditDir(); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, '.lock'), `${process.pid}\n`);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expect(out.act).toEqual([]); expect(out.errors.join(' ')).toMatch(/audit log/);
  }, 30_000);
  it.each([[{ updatedAt: 'unreadable' }], [{ statusCheckRollup: undefined }], [{ statusCheckRollup: [{}] }], [{ body: undefined }], [{ createdAt: undefined }], [{ statusCheckRollup: [{ name: 'test', status: 'COMPLETED' }] }], [{ commitOid: 'c'.repeat(40) }], [{ isDraft: undefined }], [{ labels: [{}] }]])('one PR with unreadable evidence %j makes the pass plan nothing', async (patch) => {
    const { gh } = fakeGh({ prs: [...PRS, { ...PRS[0], number: 14, labels: [], ...patch }] });
    expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: auditDir(), log: () => {} })).act).toEqual([]);
  });
  it('the judge gets the configured rounds.judge.maxGrants', async () => {
    const { gh } = fakeGh(); const judge = vi.fn(() => ({ verdict: 'escalate', reasons: ['x'], evidence: {} }));
    await runStallSweep({ now: NOW, env: { WE_ROUND_JUDGE_SHADOW_DIR: '/nowhere' }, settings: shadow(), gh, read: reader(gh), judge, dir: auditDir(), log: () => {} });
    expect(judge).toHaveBeenCalledOnce();
    expect(Number.isInteger(judge.mock.calls[0][0].maxGrants)).toBe(true);
  });
  it('the per-head cap is lifetime: an action logged months ago still counts', async () => {
    const { gh } = fakeGh(); const dir = auditDir(); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-01.jsonl'), `${JSON.stringify({ phase: 'would-do', ts: '2026-01-02T00:00:00Z', prHead: `${REPO}#11@${HEAD}`, key: `${REPO}#11@${HEAD}:awaiting-review`, action: 'ask-review-daemon' })}\n`);
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir, log: () => {} });
    expect(out.act).toEqual([]); expect(out.held[0]).toMatchObject({ pr: 11, held: 'per-PR-head cap' });
  });
  it('a classifier setting reaches the classifier', async () => {
    const { gh } = fakeGh(); const dir = auditDir();
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow({ stateLanes: { fixing: 'operator' } }), gh, read: reader(gh), dir, log: () => {} });
    expect(out.items.find((i) => i.pr === 11)).toMatchObject({ lane: 'operator', action: 'tooling-card' });
  });
  it('under test with no explicit dir it writes nothing, whatever the env override says', async () => {
    const { gh, calls } = fakeGh();
    for (const env of [{ VITEST: 'true' }, { VITEST: 'true', WE_PR_STALL_SWEEP_DIR: '/tmp/not-it' }]) {
      expect((await runStallSweep({ now: NOW, env, settings: shadow(), gh, read: reader(gh) })).skipped).toBe('under-test');
    }
    expect(calls).toEqual([]);
  });
  it('an audit log that cannot be written plans nothing', async () => {
    const { gh } = fakeGh(); const root = auditDir(); mkdirSync(root.replace(/pr-stall-sweep$/, ''), { recursive: true });
    writeFileSync(root, 'a file, not a dir');
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: root, log: () => {} });
    expect(out.act).toEqual([]); expect(out.errors.join(' ')).toMatch(/audit log/);
  });
  it('an action record missing what the limits count by makes the history incomplete', async () => {
    const { gh } = fakeGh(); const dir = auditDir(); mkdirSync(dir, { recursive: true });
    for (const bad of [{ ts: 'not a time', prHead: `${REPO}#1@${HEAD}`, key: `${REPO}#1@${HEAD}:fixing` }, { ts: '2026-10-01T00:00:00Z', prHead: '', key: ':fixing' }]) {
      const d = auditDir(); mkdirSync(d, { recursive: true }); writeFileSync(join(d, '2026-10.jsonl'), `${JSON.stringify({ phase: 'would-do', action: 'a', ...bad })}\n`);
      expect((await runStallSweep({ now: NOW, env: {}, settings: shadow(), gh, read: reader(gh), dir: d, log: () => {} })).act).toEqual([]);
    }
    void dir;
  });
});

describe('rate limits', () => {
  const item = (n, o = {}) => ({ lane: 'system', action: 'tooling-card', key: `${REPO}#${n}@h:fixing`, prHead: `${REPO}#${n}@h`, ...o });
  const limits = { maxActionsPerSweep: 2, maxActionsPerHour: 3, maxActionsPerPrHead: 1 };
  it('per sweep', () => {
    const p = planStallActions([item(1), item(2), item(3)], { now: NOW, limits });
    expect(p.act.map((i) => i.key)).toEqual([item(1).key, item(2).key]);
    expect(p.held[0].held).toBe('per-sweep cap');
  });
  it('per hour, from the audit history', () => {
    const history = [1, 2].map((n) => ({ ...item(90 + n), phase: 'would-do', ts: new Date(NOW - 10 * 60_000).toISOString() }));
    expect(planStallActions([item(1), item(2)], { now: NOW, limits, history }).held[0].held).toBe('per-hour cap');
    const stale = history.map((h) => ({ ...h, ts: new Date(NOW - 2 * 3600_000).toISOString() }));
    expect(planStallActions([item(1), item(2)], { now: NOW, limits, history: stale }).act).toHaveLength(2);
  });
  it('per PR head, and once-per-head asks are never repeated', () => {
    expect(planStallActions([item(1), item(1, { action: 'ask-review-daemon', key: 'k2' })], { now: NOW, limits }).held[0].held).toBe('per-PR-head cap');
    const history = [{ ...item(1, { onceKey: 'o' }), action: 'ask-review-daemon', phase: 'would-do', ts: new Date(NOW - 5 * 3600_000).toISOString() }];
    expect(planStallActions([item(5, { action: 'ask-review-daemon', onceKey: 'o' })], { now: NOW, limits, history })).toEqual({ act: [], held: [] });
  });
  it('operator items are never planned', () => expect(planStallActions([item(1, { lane: 'operator' })], { now: NOW, limits }).act).toEqual([]));
});

describe('wiring', () => {
  const base = { now: NOW, config: {}, settings: { value: { idleMinutes: 45, stuckAfterMinutes: 90, stuckAlertMinutes: 90, dispatchDiagnosis: false, repos: [REPO] }, sources: {} },
    readPrevious: () => ({ stallSweep: { lastRunAt: 1 } }), readPrs: () => [], readQueue: () => ({ ready: [], rulingNeeded: [] }), readSignals: async () => ({}),
    notify: () => ({ ok: true }), flush: () => ({}), persist: () => {}, append: () => {} };
  it.each(['repo read', 'platform read', 'env mode', 'repo mode', 'platform mode', 'repo block', 'platform block'])
    ('an unreadable-settings pass leaves stalled items and suppression open: %s', async failure => {
      const dir = auditDir(), path = join(dir, '..', 'needs-you-events.jsonl');
      const item = { lane: 'operator', repo: REPO, pr: 1, head: HEAD, state: 'needs-decision:note' };
      const notify = vi.fn(() => ({ ok: true }));
      const options = { feedPath: path, stateDir: dir, env: {}, now: NOW, notify };
      publishStalledDigest({ items: [item] }, options);
      const files = [path, sidecarsOf(path).state, join(dir, 'digest-state.json')];
      const before = files.map(file => readFileSync(file, 'utf8'));
      const settings = resolveStallSweepSettings({
        env: { WE_PLATFORM_PREFERENCES_FILE: join(dir, 'prefs.json'), ...(failure === 'env mode' ? { WE_PR_STALL_SWEEP_MODE: 'typo' } : {}) },
        read: file => {
          const layer = String(file).endsWith('pr-stall-sweep.json') ? 'repo' : 'platform';
          if (failure === `${layer} read`) throw new Error('settings temporarily unreadable');
          return JSON.stringify({ prStallSweep: failure === `${layer} block` ? false
            : { mode: failure === `${layer} mode` ? {} : 'shadow', digest: false } });
        }, log: () => {},
      });
      expect(settings.value.mode).toBe('off');
      const report = await runPrSweep({ ...base, notify,
        stallSweep: args => runStallSweep({ ...args, dir, settings,
          read: () => { throw new Error('unreadable settings must prevent a PR read'); } }),
        stallDigest: (pass, opts) => publishStalledDigest(pass, { ...opts, feedPath: path }) });
      expect(report.errors.length).toBeGreaterThan(0);
      expect(unacknowledged({ path })).toMatchObject([{ kind: 'stalled', pr: 1 }]);
      expect(files.map(file => readFileSync(file, 'utf8'))).toEqual(before);
      expect(settings.settingsUnreadable).toBe(true);
      // Recovery on the same head neither republishes nor repeats the delivered alert.
      const recovered = publishStalledDigest({ items: [item] }, options);
      expect(recovered.lines).toEqual([]);
      expect(notify).toHaveBeenCalledOnce();
    });
  it('a queue poll keeps stalled suppression when the producer settings fail closed', async () => {
    const dir = auditDir(), path = join(dir, '..', 'needs-you-events.jsonl');
    publishStalledDigest({ items: [{ lane: 'operator', repo: REPO, pr: 1, head: HEAD, state: 'needs-decision:note' }] },
      { feedPath: path, stateDir: dir, env: {}, now: NOW, notify: () => ({ ok: true }) });
    const result = await runOnce({ now: NOW, env: { WE_PR_STALL_SWEEP_MODE: 'typo' }, liveGate: false, log: () => {},
      settings: { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } },
      exec: () => JSON.stringify({ ready: [{ repo: REPO, number: 1, head: HEAD }] }) });
    expect(result.lines).toEqual([]);
    expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual([`${REPO}#1@${HEAD}:stalled`]);
    expect(unacknowledged({ path })).toMatchObject([{ kind: 'stalled', pr: 1 }]);
  });
  it.each([
    { mode: 'off', digest: true },
    { mode: 'shadow', digest: false },
  ])('a disabled producer clears published stalls and releases keys before its next due pass: %j', async config => {
    const dir = auditDir(), path = join(dir, '..', 'needs-you-events.jsonl');
    const key = `${REPO}#1@${HEAD}:stalled`;
    publishStalledDigest({ items: [{ lane: 'operator', repo: REPO, pr: 1, head: HEAD, state: 'needs-decision:note' }] },
      { feedPath: path, stateDir: dir, env: {}, notify: () => ({ ok: true }) });
    expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual([key]);
    expect(unacknowledged({ path })).toHaveLength(1);
    const report = await runPrSweep({ ...base,
      stallSweep: args => runStallSweep({ ...args, dir, settings: shadow(config), state: { lastRunAt: NOW },
        read: () => { throw new Error('disabled/not-due sweep must not read'); } }),
      stallDigest: (pass, options) => publishStalledDigest(pass, { ...options, feedPath: path }) });
    expect(report.errors).toEqual([]);
    expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual([]);
    expect(unacknowledged({ path })).toEqual([]);
    expect(replay({ path }).at(-1)).toMatchObject({ kind: 'cleared', was: 'stalled', pr: 1 });
  });
  it('the health PR job runs the stall sweep and keeps its state', async () => {
    const stallSweep = vi.fn(async ({ state }) => ({ mode: 'shadow', state: { lastRunAt: NOW, was: state.lastRunAt }, items: [], act: [] }));
    const report = await runPrSweep({ ...base, stallSweep });
    expect(stallSweep).toHaveBeenCalledOnce();
    expect(report.nextState.stallSweep).toEqual({ lastRunAt: NOW, was: 1 });
    expect(report.stallSweep).toMatchObject({ mode: 'shadow', wouldDo: 0 });
  });
  it('the card-335 report is saved BEFORE the stall sweep runs', async () => {
    const order = [];
    await runPrSweep({ ...base, persist: () => order.push('persist'), stallSweep: async () => { order.push('stall'); return { state: {} }; } });
    expect(order).toEqual(['persist', 'stall', 'persist']);
  });
  it('a pass with items publishes the operator digest; a skipped pass does not', async () => {
    const stallDigest = vi.fn(() => ({ lines: ['x'], fresh: [1], notified: true, errors: [] }));
    const report = await runPrSweep({ ...base, stallDigest, stallSweep: async () => ({ mode: 'shadow', state: {}, items: [], act: [], dir: '/tmp/pr-stall-sweep', digest: true }) });
    expect(stallDigest).toHaveBeenCalledOnce(); expect(report.stallSweep.digest).toEqual({ published: 1, alerted: 1, notified: true });
    expect(stallDigest.mock.calls[0][1]).toMatchObject({ stateDir: '/tmp/pr-stall-sweep', enabled: true });
    const skipped = vi.fn();
    await runPrSweep({ ...base, stallDigest: skipped, stallSweep: async () => ({ mode: 'shadow', skipped: 'not-due', state: {} }) });
    expect(skipped).not.toHaveBeenCalled();
  });
  it('a dry run does not run it', async () => {
    const stallSweep = vi.fn();
    await runPrSweep({ ...base, dryRun: true, stallSweep });
    expect(stallSweep).not.toHaveBeenCalled();
  });
  it('a failing stall sweep keeps the previous state and reports the error', async () => {
    const report = await runPrSweep({ ...base, stallSweep: async () => { throw new Error('boom'); } });
    expect(report.nextState.stallSweep).toEqual({ lastRunAt: 1 });
    expect(report.errors.join(' ')).toMatch(/stall sweep: boom/);
  });
  it('the job runs at least as often as the stall interval when the sweep is on', async () => {
    const root = mkdtempSync(join(tmpdir(), 'stall-job-')); roots.push(root);
    const seams = () => ({ store: { dir: root, list: () => ({ records: [] }) }, enqueue: vi.fn(() => ({ id: 'n' })), reattach: vi.fn(async () => ({})), evict: vi.fn(), prune: vi.fn(), codeSha: 'abc', sourceRoot: tmpdir(), snapshot: {} });
    const state = { lastEnqueuedAt: NOW - 20 * 60_000 };
    const on = seams(); await runPrSweepJob({ now: NOW, state, config: { intervalMinutes: 30 }, ...on, stallSettings: () => shadow(), log: () => {} });
    expect(on.enqueue).toHaveBeenCalledOnce();
    const off = seams(); await runPrSweepJob({ now: NOW, state, config: { intervalMinutes: 30 }, ...off, stallSettings: () => shadow({ mode: 'off' }), log: () => {} });
    expect(off.enqueue).not.toHaveBeenCalled();
  });
});

describe('stand-down routing default', () => {
  it('the repo file sends a stood-down fixer to the operator digest (auto would route it to the tooling check)', () => {
    const s = resolveStallSweepSettings({ env: {}, log: () => {} });
    expect(s.value.stateLanes).toMatchObject({ 'system:fix-stood-down': 'operator' });
  });
});


describe('pending red-team watchdog in the shadow sweep', () => {
  const prHead = `${REPO}#11@${HEAD}`;
  const pendingPr = (patch = {}) => ({ ...PRS[0], labels: [{ name: 'red-team:pending' }], ...patch });
  const owner = { host: 'watchdog-host', pidNamespace: 'watchdog-ns', pid: 12345, pidStart: 'owner-start' };
  const statusFor = (patch = {}) => ({ repo: REPO, pr: 11, head: HEAD, ...owner, startedAt: new Date(NOW - 120 * 60_000).toISOString(), status: 'running', ...patch });
  const restartRecord = (minutesAgo, patch = {}) => ({ ts: new Date(NOW - minutesAgo * 60_000).toISOString(),
    phase: 'would-do', lane: 'system', action: 'restart-red-team', prHead,
    key: `${prHead}:red-team-pending:restart-1`, ...patch });
  const seed = (dir, records) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-10.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  };
  const sweep = async ({ prs = [pendingPr()], status = null, alive = false, dir = auditDir(), ...options } = {}) => {
    const { gh, calls } = fakeGh({ prs });
    const log = vi.fn();
    const readRedTeamStatus = vi.fn(() => status);
    const probe = { host: owner.host, namespace: owner.pidNamespace, isAlive: vi.fn(() => alive),
      readPidStart: vi.fn(() => owner.pidStart) };
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow({ maxActionsPerPrHead: 3 }), gh, read: reader(gh),
      dir, log, readRedTeamStatus, probe, readStatusAt: () => NOW, ...options,
      // Advance the assessment clock together with the sweep clock on repeated passes.
      read: options.read ?? (input => ({ ...reader(gh)(input), now: options.now ?? NOW })) });
    return { out, dir, calls, log, readRedTeamStatus, probe };
  };

  it.each([0, 1, 2])('sweep uses configured restart cap %s and escalates at the ceiling', async cap => {
    const dir = auditDir();
    if (cap) seed(dir, Array.from({ length: cap }, (_, n) => restartRecord(120 + n * 60,
      { key: `${prHead}:red-team-pending:restart-${n + 1}` })));
    const { out } = await sweep({ dir, settings: shadow({ maxRedTeamRestartsPerHead: cap }) });
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ lane: 'operator', action: 'red-team-restart-exhausted', command: expect.any(String) }]);
    expect(out.items[0].reason).toMatch(cap === 0 ? /disabled.*maxRedTeamRestartsPerHead=0.*operator/ : /exhausted.*operator/);
  });
  it.each(['would-do', 'intent'])('R452: a prior ordinary action at the shared ceiling does not hold the restart (prior %s)', async phase => {
    const dir = auditDir();
    seed(dir, [restartRecord(120, { phase, action: 'ask-review-daemon', key: `${prHead}:daemon` })]);
    const { out, calls } = await sweep({ dir, settings: shadow({ maxActionsPerPrHead: 1 }) });
    expect(out.incomplete).toBe(false);
    expect(out.held).toEqual([]);
    expect(out.act).toMatchObject([{ action: 'restart-red-team' }]);
    expect(lines(dir).filter(r => r.phase === 'would-do' && r.action === 'restart-red-team')).toHaveLength(1);
    expectReadOnly(calls);
  });
  it('pending over 60 minutes with no live run or result logs would restart-red-team in shadow', async () => {
    const { out, dir, calls, log, readRedTeamStatus } = await sweep();
    expect(out.act).toMatchObject([{ lane: 'system', action: 'restart-red-team', prHead,
      key: `${prHead}:red-team-pending:restart-1` }]);
    expect(readRedTeamStatus).toHaveBeenCalledWith(expect.objectContaining({ repo: REPO, pr: 11, head: HEAD }));
    expect(log.mock.calls.map(([line]) => line).join('\n'))
      .toContain(`pr-stall-sweep (shadow) would restart-red-team ${prHead} [system]:`);
    expect(lines(dir).filter(r => r.phase === 'would-do')).toMatchObject([{ action: 'restart-red-team', mode: 'shadow' }]);
    expectReadOnly(calls);
  });
  it('a red-team-pending row with a liveJob yields no watchdog action even at 300 minutes', async () => {
    const pendingAt = new Date(NOW - 300 * 60_000).toISOString();
    const prs = [pendingPr({ updatedAt: pendingAt, createdAt: pendingAt })];
    const { gh } = fakeGh({ prs });
    const read = vi.fn(input => ({ ...reader(gh)(input),
      liveJobs: [{ repo: REPO, pr: 11, kind: 'red-team', source: 'fixture' }] }));
    const { out, readRedTeamStatus, probe } = await sweep({ prs, read });
    expect(read).toHaveBeenCalledOnce();
    expect(assessPrSweep(read.mock.results[0].value).prs).toMatchObject([
      { waitingOn: 'red-team-pending', ageMinutes: 300, liveJob: 'red-team', stalled: false },
    ]);
    expect(out.incomplete).toBe(false);
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
    expect(readRedTeamStatus).not.toHaveBeenCalled();
    expect(probe.isAlive).not.toHaveBeenCalled();
  });
  it.each(['queued', 'running'])('a live %s owner is probed and never restarted even after 120 minutes', async status => {
    const { out, probe } = await sweep({ status: statusFor({ status }), alive: true });
    expect(probe.isAlive).toHaveBeenCalledWith(owner.pid);
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
  });
  const foreignStatus = (patch = {}) => statusFor({ host: 'renamed-mac', startedAt: 'unreadable', ...patch });
  const staleStatusAt = () => NOW - 121 * 60_000;
  it.each(['queued', 'running'])('a stale foreign-named %s owner with a dead pid restarts despite unreadable run age', async status => {
    const { out, probe } = await sweep({ status: foreignStatus({ status }), readStatusAt: staleStatusAt });
    expect(probe.isAlive).toHaveBeenCalledWith(owner.pid);
    expect(out.incomplete).toBe(false);
    expect(out.act).toMatchObject([{ action: 'restart-red-team' }]);
  });
  it('a stale foreign-named owner with a live matching pidStart holds without restarting', async () => {
    const { out, probe } = await sweep({ status: foreignStatus(), alive: true, readStatusAt: staleStatusAt });
    expect(probe.readPidStart).toHaveBeenCalledWith(owner.pid);
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ action: 'red-team-owner-unknown' }]);
  });
  it('a stale foreign-named owner with a reused live pid restarts', async () => {
    const { out, probe } = await sweep({ status: foreignStatus({ pidStart: 'previous-owner-start' }),
      alive: true, readStatusAt: staleStatusAt });
    expect(probe.readPidStart).toHaveBeenCalledWith(owner.pid);
    expect(out.act).toMatchObject([{ action: 'restart-red-team' }]);
  });
  it('a foreign-named owner with fresh statusAt holds without restarting', async () => {
    const { out, probe } = await sweep({ status: foreignStatus(), readStatusAt: () => NOW - 29 * 60_000 });
    expect(probe.isAlive).not.toHaveBeenCalled();
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ action: 'red-team-owner-unknown' }]);
  });
  it('a foreign-named dead owner silent past 30 but under 120 minutes still holds', async () => {
    const { out, probe } = await sweep({ status: foreignStatus(), readStatusAt: () => NOW - 45 * 60_000 });
    expect(probe.isAlive).not.toHaveBeenCalled();
    expect(out.act).toEqual([]);
  });
  it('a foreign-named owner whose pid probe is unknown (null) holds without restarting', async () => {
    const { out } = await sweep({ status: foreignStatus(), alive: null, readStatusAt: staleStatusAt });
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ action: 'red-team-owner-unknown' }]);
  });
  it('an unreadable foreign-owner statusAt records an error and holds without restarting', async () => {
    const { out } = await sweep({ status: foreignStatus(),
      readStatusAt: () => { throw new Error('status mtime unreadable'); } });
    expect(out.errors).toContain(`red-team owner ${REPO}#11: status mtime unreadable`);
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ action: 'red-team-owner-unknown' }]);
  });
  it('a stale foreign-named owner in a different pid namespace holds without restarting', async () => {
    const { out, probe } = await sweep({ status: foreignStatus({ pidNamespace: 'other-ns' }), readStatusAt: staleStatusAt });
    expect(probe.isAlive).not.toHaveBeenCalled();
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ action: 'red-team-owner-unknown' }]);
  });
  it('a stale dead foreign-named owner at the restart cap is exhausted rather than restarted', async () => {
    const dir = auditDir();
    seed(dir, [restartRecord(150), restartRecord(70, { key: `${prHead}:red-team-pending:restart-2` })]);
    const { out } = await sweep({ dir, status: foreignStatus(), readStatusAt: staleStatusAt,
      settings: shadow({ maxRedTeamRestartsPerHead: 2 }) });
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ lane: 'operator', action: 'red-team-restart-exhausted' }]);
  });
  it('an owner on another host waits before the stale deadline and escalates after it', async () => {
    const ninetyMinutesAgo = new Date(NOW - 90 * 60_000).toISOString();
    const status = statusFor({ host: 'another-host', startedAt: ninetyMinutesAgo });
    const young = await sweep({ status, prs: [pendingPr({ updatedAt: ninetyMinutesAgo, createdAt: ninetyMinutesAgo })] });
    expect(young.out.items).toEqual([]);
    expect(young.out.act).toEqual([]);
    expect(young.probe.isAlive).not.toHaveBeenCalled();
    const stale = await sweep({ status, now: NOW + 30 * 60_000 });
    expect(stale.out.act).toEqual([]);
    expect(stale.out.items).toMatchObject([{ lane: 'operator', action: 'red-team-owner-unknown',
      reason: expect.stringMatching(/run age.*120.*ownership could not be proven.*needs-you/) }]);
    expect(stale.probe.isAlive).not.toHaveBeenCalled();
  });
  it.each([undefined, 'unreadable', new Date(NOW + 1).toISOString()])('sweep escalates unknown-owner run timestamp %j at pending deadline without restarting', startedAt => {
    const at = new Date(NOW - 120 * 60_000).toISOString();
    return sweep({ status: statusFor({ host: 'remote', startedAt }),
      prs: [pendingPr({ updatedAt: at, createdAt: at })] }).then(({ out }) => {
      expect(out.incomplete).toBe(false);
      expect(out.act).toEqual([]);
      expect(out.records.filter(r => r.phase === 'operator')).toMatchObject([
        { lane: 'operator', action: 'red-team-owner-unknown', reason: expect.stringMatching(/pending age.*120.*needs-you/) },
      ]);
    });
  });
  it('a finished real result with its label still pending is published instead of restarted', async () => {
    const { out, calls, log } = await sweep({ status: statusFor({ status: 'finished', result: { status: 'ran', findings: [] } }) });
    expect(out.act).toMatchObject([{ lane: 'system', action: 'publish-red-team-result', prHead }]);
    expect(log.mock.calls.map(([line]) => line).join('\n')).toContain(`would publish-red-team-result ${prHead}`);
    expectReadOnly(calls);
  });
  it('finished without a ran result restarts rather than publishing', async () => {
    const { out } = await sweep({ status: statusFor({ status: 'finished', result: { status: 'failed' } }) });
    expect(out.act).toMatchObject([{ action: 'restart-red-team' }]);
  });
  it('a status read error fails closed with no action or daemon fallback', async () => {
    const readRedTeamStatus = vi.fn(() => { throw new Error('status unreadable'); });
    const { out, dir } = await sweep({ readRedTeamStatus });
    expect(readRedTeamStatus).toHaveBeenCalledOnce();
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
    expect(lines(dir).filter(r => r.phase === 'would-do')).toEqual([]);
  });
  it('an explicitly unreadable status also waits', async () => {
    const { out } = await sweep({ status: { unreadable: true } });
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
  });
  it('a young pending head does nothing', async () => {
    const young = new Date(NOW - 59 * 60_000).toISOString();
    const { out } = await sweep({ prs: [pendingPr({ updatedAt: young, createdAt: young })] });
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
  });
  it('spaces restart attempts using the latest same-head would-do or intent audit record', async () => {
    for (const phase of ['would-do', 'intent']) {
      const dir = auditDir();
      seed(dir, [restartRecord(90, { action: 'ask-review-daemon', key: `${prHead}:daemon` }), restartRecord(30, { phase })]);
      const { out } = await sweep({ dir });
      expect(out.items).toEqual([]);
      expect(out.act).toEqual([]);
    }
  });
  it('allows exactly two spaced restarts then emits an exhausted operator item on the same head', async () => {
    const dir = auditDir();
    const first = await sweep({ dir });
    expect(first.out.act).toMatchObject([{ action: 'restart-red-team', key: `${prHead}:red-team-pending:restart-1` }]);
    const tooSoon = await sweep({ dir, now: NOW + 59 * 60_000 });
    expect(tooSoon.out.items).toEqual([]);
    const second = await sweep({ dir, now: NOW + 60 * 60_000 });
    expect(second.out.act).toMatchObject([{ action: 'restart-red-team', key: `${prHead}:red-team-pending:restart-2` }]);
    const exhausted = await sweep({ dir, now: NOW + 120 * 60_000 });
    expect(exhausted.out.act).toEqual([]);
    expect(exhausted.out.items).toMatchObject([{ lane: 'operator', action: 'red-team-restart-exhausted' }]);
    expect(exhausted.out.items[0].reason).toMatch(/2/);
    expect(exhausted.out.items[0].reason).toMatch(/300/);
    expect(lines(dir).filter(r => r.phase === 'would-do' && r.action === 'restart-red-team')).toHaveLength(2);
    expect(lines(dir).filter(r => r.phase === 'operator')).toMatchObject([{ action: 'red-team-restart-exhausted' }]);
  });
  it.each(['would-do', 'intent'])('counts two prior %s restarts as exhausted and gives the operator age evidence', async phase => {
    const dir = auditDir();
    seed(dir, [restartRecord(150, { phase }), restartRecord(70, { phase, key: `${prHead}:red-team-pending:restart-2` })]);
    const { out } = await sweep({ dir });
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ lane: 'operator', action: 'red-team-restart-exhausted' }]);
    expect(out.items[0].reason).toMatch(/2/);
    expect(out.items[0].reason).toMatch(/180/);
  });
  it('ignores other heads, actions and non-spending audit phases when deriving restart count and spacing', async () => {
    const dir = auditDir();
    const otherHead = `${REPO}#11@${'b'.repeat(40)}`;
    seed(dir, [restartRecord(90), restartRecord(5, { prHead: otherHead, key: `${otherHead}:restart-1` }),
      restartRecord(5, { action: 'ask-review-daemon', key: `${prHead}:daemon` }),
      restartRecord(5, { phase: 'would-skip', key: 'held' }), restartRecord(5, { phase: 'operator', key: 'operator' })]);
    const { out } = await sweep({ dir });
    expect(out.items).toMatchObject([{ action: 'restart-red-team', key: `${prHead}:red-team-pending:restart-2` }]);
    expect(out.act).toEqual(out.items);
    expect(out.held).toEqual([]);
  });
  it.each(['restart-red-team', 'publish-red-team-result'])('disabling %s yields an operator item in the sweep', async action => {
    const { out } = await sweep({ settings: shadow({ systemActions: { ...STALL_SWEEP_DEFAULTS.systemActions, [action]: false } }),
      status: action === 'publish-red-team-result' ? statusFor({ status: 'finished', result: { status: 'ran' } }) : null });
    expect(out.act).toEqual([]);
    expect(out.items).toMatchObject([{ lane: 'operator', action }]);
  });
  it('mode off reads no red-team evidence, probes no owners, and writes no audit', async () => {
    const { out, dir, calls, readRedTeamStatus, probe } = await sweep({ settings: shadow({ mode: 'off' }) });
    expect(out.skipped).toBe('off');
    expect(readRedTeamStatus).not.toHaveBeenCalled();
    expect(probe.isAlive).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(lines(dir)).toEqual([]);
  });
  it('a restart storm holds extra PRs under both sweep and hour caps', async () => {
    const prs = Array.from({ length: 8 }, (_, i) => pendingPr({ number: 11 + i }));
    const dir = auditDir();
    const first = await sweep({ prs, dir });
    expect(first.out.act).toHaveLength(3);
    expect(first.out.act.every(i => i.action === 'restart-red-team')).toBe(true);
    expect(first.out.held).toHaveLength(5);
    expect(first.out.held.every(i => i.held === 'per-sweep cap')).toBe(true);
    const second = await sweep({ prs, dir, now: NOW + 15 * 60_000 });
    expect(second.out.act).toHaveLength(3);
    const third = await sweep({ prs, dir, now: NOW + 30 * 60_000 });
    expect(third.out.act).toEqual([]);
    expect(third.out.held).toHaveLength(2);
    expect(third.out.held.every(i => i.held === 'per-hour cap')).toBe(true);
    expect(lines(dir).filter(r => r.phase === 'would-do')).toHaveLength(6);
  });
  it('a proven-dead local owner restarts before the unknown-owner stale deadline', async () => {
    const at = new Date(NOW - 90 * 60_000).toISOString();
    const { out, probe } = await sweep({ status: statusFor(), alive: false,
      prs: [pendingPr({ updatedAt: at, createdAt: at })] });
    expect(probe.isAlive).toHaveBeenCalledWith(owner.pid);
    expect(out.incomplete).toBe(false);
    expect(out.act).toMatchObject([{ action: 'restart-red-team' }]);
  });
  it('a PID in another namespace is unknown and waits before the stale deadline', async () => {
    const at = new Date(NOW - 90 * 60_000).toISOString();
    const { out, probe } = await sweep({ status: statusFor({ pidNamespace: 'other-ns', startedAt: at }),
      prs: [pendingPr({ updatedAt: at, createdAt: at })] });
    expect(probe.isAlive).not.toHaveBeenCalled();
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
  });
  it('uses the newest restart timestamp even when audit lines are out of chronological order', async () => {
    const dir = auditDir();
    seed(dir, [restartRecord(30), restartRecord(90, { action: 'ask-review-daemon', key: `${prHead}:daemon` })]);
    const { out } = await sweep({ dir });
    expect(out.incomplete).toBe(false);
    expect(out.items).toEqual([]);
    expect(out.act).toEqual([]);
  });
});

describe('watchdog restart budgets', () => {
  const limits = { maxActionsPerSweep: 10, maxActionsPerHour: 20, maxActionsPerPrHead: 3, maxRedTeamRestartsPerHead: 2 };
  const prHead = `${REPO}#11@${HEAD}`;
  const restart = n => ({ lane: 'system', action: 'restart-red-team', prHead, key: `${prHead}:restart-${n}` });
  const record = (item, phase = 'would-do') => ({ ...item, phase, ts: new Date(NOW - 90 * 60_000).toISOString() });
  it.each([0, 1, 2])('configured cap %s admits exactly that many restarts per head', cap => {
    const result = planStallActions([restart(1), restart(2), restart(3)], {
      now: NOW, limits: { ...limits, maxRedTeamRestartsPerHead: cap },
    });
    expect(result.act).toEqual([restart(1), restart(2)].slice(0, cap));
    expect(result.held).toEqual([restart(1), restart(2), restart(3)].slice(cap)
      .map(it => ({ ...it, held: expect.stringMatching(/restart per-head cap.*operator/) })));
  });
  it('a prior daemon nudge still permits the bounded restart allowance', () => {
    const history = [record({ prHead, action: 'ask-review-daemon', key: 'daemon' })];
    expect(planStallActions([restart(1)], { now: NOW, limits, history })).toEqual({ act: [restart(1)], held: [] });
  });
  it.each(['would-do', 'intent'])('R452: a second restart is not held by the shared one-action head cap after a prior %s', phase => {
    expect(planStallActions([restart(2)], { now: NOW, limits: { ...limits, maxActionsPerPrHead: 1 },
      history: [record(restart(1), phase)] })).toEqual({ act: [restart(2)], held: [] });
  });
  it('caps its own action bucket at two including actions planned in this pass', () => {
    const result = planStallActions([restart(1), restart(2), restart(3)], { now: NOW, limits });
    expect(result.act).toEqual([restart(1), restart(2)]);
    expect(result.held).toHaveLength(1);
    expect(result.held[0].key).toBe(restart(3).key);
  });
  it('the two-restart head cap is lifetime, including old months', () => {
    const history = [1, 2].map(n => ({ ...record(restart(n)), ts: '2026-01-01T00:00:00Z' }));
    const result = planStallActions([restart(3)], { now: NOW, limits, history });
    expect(result.act).toEqual([]);
    expect(result.held).toHaveLength(1);
  });
  it('restart items still spend the common per-sweep and per-hour budgets', () => {
    const items = [restart(1), { ...restart(1), prHead: 'other-head', key: 'other-restart' }];
    const perSweep = planStallActions(items, { now: NOW, limits: { ...limits, maxActionsPerSweep: 1 } });
    expect(perSweep.act).toHaveLength(1);
    expect(perSweep.held).toMatchObject([{ held: 'per-sweep cap' }]);
    const history = [{ ...record({ prHead: 'third-head', key: 'prior', action: 'tooling-card' }), ts: new Date(NOW - 60_000).toISOString() }];
    const perHour = planStallActions(items, { now: NOW, limits: { ...limits, maxActionsPerHour: 2 }, history });
    expect(perHour.act).toHaveLength(1);
    expect(perHour.held).toMatchObject([{ held: 'per-hour cap' }]);
  });
  it('different PR heads receive separate restart buckets', () => {
    const other = { ...restart(1), prHead: `${REPO}#12@${HEAD}`, key: 'other' };
    expect(planStallActions([other], { now: NOW, limits, history: [record(restart(1)), record(restart(2))] }).act).toEqual([other]);
  });
  it('publication uses only the ordinary ceiling and remains idempotent', () => {
    const publish = { ...restart(1), action: 'publish-red-team-result', key: `${prHead}:publish` };
    expect(planStallActions([publish], { now: NOW, limits,
      history: [record(restart(1)), record(restart(2))] })).toEqual({ act: [publish], held: [] });
    expect(planStallActions([publish], { now: NOW, limits, history: [record(publish)] })).toEqual({ act: [], held: [] });
    expect(planStallActions([publish], { now: NOW, limits: { ...limits, maxActionsPerPrHead: 1 },
      history: [record({ prHead, action: 'ask-review-daemon', key: 'nudge' }), record(restart(1)), record(restart(2))] }))
      .toEqual({ act: [], held: [{ ...publish, held: 'per-PR-head cap' }] });
  });
});

describe('watchdog action settings defaults and provenance', () => {
  it.each(['publish-red-team-result', 'restart-red-team'])('%s is enabled in both standard and persisted repo settings', action => {
    expect(STALL_SWEEP_DEFAULTS.systemActions[action]).toBe(true);
    const repo = JSON.parse(readFileSync(join(process.cwd(), 'scripts/settings/pr-stall-sweep.json'), 'utf8'));
    expect(repo.prStallSweep.systemActions[action]).toBe(true);
  });
  it.each(['publish-red-team-result', 'restart-red-team'])('a tool-layer %s switch resolves with provenance', action => {
    const log = vi.fn();
    const read = path => String(path).endsWith('pr-stall-sweep.json')
      ? JSON.stringify({ prStallSweep: { systemActions: { [action]: false } } }) : '{}';
    const result = resolveStallSweepSettings({ env: { WE_POLICY_CASCADE_LOG: '1' }, read, log });
    expect(result.value.systemActions[action]).toBe(false);
    expect(result.sources[`systemActions.${action}`]).toBe('tool');
    expect(log.mock.calls.map(([line]) => line).join('\n')).toContain(`systemActions.${action}=false (tool)`);
  });
});


describe('restart budget settings cascade', () => {
  const resolve = (tool = {}, platform = {}, env = {}) => {
    resetCascadeLogForTest();
    const log = vi.fn();
    const result = resolveStallSweepSettings({ env: { WE_POLICY_CASCADE_LOG: '1', ...env }, log,
      read: path => JSON.stringify({ prStallSweep: String(path).endsWith('pr-stall-sweep.json') ? tool : platform }) });
    return { ...result, logged: log.mock.calls.map(([line]) => line).join('\n') };
  };
  it('defaults to two in the standard, resolved settings and persisted repository settings', () => {
    expect(STALL_SWEEP_DEFAULTS.maxRedTeamRestartsPerHead).toBe(2);
    expect(JSON.parse(readFileSync(join(process.cwd(), 'scripts/settings/pr-stall-sweep.json'), 'utf8'))
      .prStallSweep.maxRedTeamRestartsPerHead).toBe(2);
    expect(resolve()).toMatchObject({ value: { maxRedTeamRestartsPerHead: 2 }, sources: { maxRedTeamRestartsPerHead: 'standard' },
      logged: expect.stringContaining('maxRedTeamRestartsPerHead=2 (standard)') });
  });
  it.each([0, 1, 2])('valid cap %s resolves and logs provenance at every override layer', cap => {
    const setting = { maxRedTeamRestartsPerHead: cap };
    for (const [result, source] of [[resolve({}, setting), 'platform'], [resolve(setting), 'tool'],
      [resolve({ maxRedTeamRestartsPerHead: 2 }, { maxRedTeamRestartsPerHead: 1 },
        { WE_PR_STALL_SWEEP_MAX_RED_TEAM_RESTARTS_PER_HEAD: String(cap) }), 'env']]) {
      expect(result.value.maxRedTeamRestartsPerHead).toBe(cap);
      expect(result.sources.maxRedTeamRestartsPerHead).toBe(source);
      expect(result.logged).toContain(`maxRedTeamRestartsPerHead=${cap} (${source})`);
    }
  });
  it.each(['off', -1, 3, 0.5, 9007199254740992, null, false, '1', {}, []])('invalid layer cap %j disables restarts with layer provenance', invalid => {
    const tool = resolve({ maxRedTeamRestartsPerHead: invalid }, { maxRedTeamRestartsPerHead: 2 });
    expect(tool.value.maxRedTeamRestartsPerHead).toBe(0);
    expect(tool.sources.maxRedTeamRestartsPerHead).toBe('tool');
    expect(tool.logged).toContain('maxRedTeamRestartsPerHead=0 (tool)');
    expect(tool.errors.join(' ')).toContain('maxRedTeamRestartsPerHead');
    const platform = resolve({}, { maxRedTeamRestartsPerHead: invalid });
    expect(platform.value.maxRedTeamRestartsPerHead).toBe(0);
    expect(platform.sources.maxRedTeamRestartsPerHead).toBe('platform');
    expect(platform.logged).toContain('maxRedTeamRestartsPerHead=0 (platform)');
    expect(platform.errors.join(' ')).toContain('maxRedTeamRestartsPerHead');
  });
  it.each(['off', '-1', '3', '0.5', 'NaN', 'Infinity', '', ' ', 'false', '9007199254740992'])('invalid env cap %j disables restarts with env provenance', raw => {
    const result = resolve({ maxRedTeamRestartsPerHead: 2 }, {}, { WE_PR_STALL_SWEEP_MAX_RED_TEAM_RESTARTS_PER_HEAD: raw });
    expect(result.value.maxRedTeamRestartsPerHead).toBe(0);
    expect(result.sources.maxRedTeamRestartsPerHead).toBe('env');
    expect(result.logged).toContain('maxRedTeamRestartsPerHead=0 (env)');
    expect(result.errors.join(' ')).toContain('maxRedTeamRestartsPerHead');
  });
});

describe('R804 restart-only live acceptance', () => {
  const prHead = `${REPO}#11@${HEAD}`;
  const key = `${prHead}:red-team-pending:restart-1`;
  const owner = { host: 'r804-host', pidNamespace: 'r804-ns', pid: 12345, pidStart: 'r804-start' };
  const pendingPr = { ...PRS[0], labels: [{ name: 'red-team:pending' }] };
  const live = (patch = {}) => shadow({ actionModes: { 'restart-red-team': 'on' }, ...patch });
  const record = (patch = {}) => ({ ts: new Date(NOW - 90 * 60_000).toISOString(), phase: 'intent',
    action: 'restart-red-team', repo: REPO, pr: 11, head: HEAD, prHead, key, ...patch });
  const append = (dir, records) => {
    mkdirSync(dir, { recursive: true });
    fs.appendFileSync(join(dir, '2026-10.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  };
  const run = async ({ dir = auditDir(), prs = [pendingPr], alive = false, status, ...options } = {}) => {
    const { gh, calls } = fakeGh({ prs });
    const dispatchRestart = options.dispatchRestart ?? vi.fn(async () => ({ status: 'dispatched', jobPid: 24680 }));
    const out = await runStallSweep({ now: NOW, env: {}, settings: live(), dir, gh, read: reader(gh), log: () => {},
      readRedTeamStatus: () => status === undefined
        ? { ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old } : status,
      probe: { host: owner.host, namespace: owner.pidNamespace, isAlive: () => alive, readPidStart: () => owner.pidStart },
      dispatchRestart, ...options });
    return { out, dir, dispatchRestart, calls };
  };
  afterEach(() => {
    vi.restoreAllMocks(); vi.mocked(dispatchManualPass).mockClear();
    vi.mocked(abandonStaleRedTeamRun).mockClear().mockImplementation(() => ({ ok: true }));
    vi.mocked(planRedTeamRecovery).mockClear().mockImplementation(() => ({ mode: 'fresh', abandon: false }));
    vi.mocked(readRecoveryWitness).mockClear().mockImplementation(() => ({}));
  });

  it.each([
    ['replacement owner', { pid: 54321 }],
    ['replacement birth time', { pidStart: 'new-owner' }],
    ['finished result', { status: 'finished', result: { status: 'ran' } }],
    ['missing status', null],
    ['unreadable status', { unreadable: true }],
  ])('execution refuses %s appearing after assessment inside the lock', async (_name, patch) => {
    const dir = auditDir();
    const status = { ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old };
    const readRedTeamStatus = vi.fn(() => {
      if (!existsSync(join(dir, '.lock'))) return status;
      return patch === null ? null : { ...status, ...patch };
    });
    const { dispatchRestart } = await run({ dir, readRedTeamStatus });
    expect(readRedTeamStatus).toHaveBeenCalledTimes(2);
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.stringMatching(/status changed.*operator/) }));
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it.each([true, null])('execution re-probes the same owner and refuses newly live or unknown liveness %s', async alive => {
    const dir = auditDir();
    const isAlive = vi.fn(() => existsSync(join(dir, '.lock')) ? alive : false);
    const { dispatchRestart } = await run({ dir,
      probe: { host: owner.host, namespace: owner.pidNamespace, isAlive, readPidStart: () => owner.pidStart } });
    expect(isAlive).toHaveBeenCalledTimes(2);
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.stringMatching(/owner death not proven.*operator/) }));
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it('execution detects a replacement owner even when the status reader reuses an object', async () => {
    const dir = auditDir();
    const status = { ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old };
    const { dispatchRestart } = await run({ dir, readRedTeamStatus: () => {
      if (existsSync(join(dir, '.lock'))) status.pid = 54321;
      return status;
    } });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.stringMatching(/status changed/) }));
  });
  it('execution fails closed when the locked status reread throws', async () => {
    const dir = auditDir();
    const readRedTeamStatus = () => {
      if (existsSync(join(dir, '.lock'))) throw new Error('status unreadable');
      return { ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old };
    };
    const { dispatchRestart } = await run({ dir, readRedTeamStatus });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.stringMatching(/operator/) }));
  });
  it.each(['b'.repeat(40), null, 'bad', 'a'.repeat(41)])('execution refuses changed or unreadable live head %j', async head => {
    const dir = auditDir();
    const readPrHead = vi.fn(() => {
      expect(existsSync(join(dir, '.lock'))).toBe(true);
      return head;
    });
    const { out, dispatchRestart } = await run({ dir, readPrHead });
    expect(readPrHead).toHaveBeenCalledWith({ repo: REPO, pr: 11 });
    expect(dispatchRestart).not.toHaveBeenCalled();
    // A readable but moved head only skips that candidate; an unreadable head stops the pass as incomplete.
    expect(out.incomplete).toBe(head !== 'b'.repeat(40));
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', head: HEAD,
      held: expect.stringMatching(/head (changed or )?unreadable.*operator/) }));
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it('execution refuses a failed live-head read without dispatch', async () => {
    const { out, dir, dispatchRestart } = await run({ readPrHead: () => { throw new Error('head unavailable'); } });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(out.incomplete).toBe(true);
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: expect.stringMatching(/head unreadable.*operator/) }));
  });
  it('launch receipts and durable spend carry the assessed expected head', async () => {
    const { dir, dispatchRestart } = await run();
    expect(dispatchRestart).toHaveBeenCalledWith(expect.objectContaining({ expectedHead: HEAD }));
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase)))
      .toEqual(['intent', 'did'].map(phase => expect.objectContaining({ phase, head: HEAD, expectedHead: HEAD, prHead })));
  });
  it.each(['would-do', 'intent', 'did'])('live shared ceiling counts prior %s restarts in planner and execution after spacing expires', async phase => {
    const dir = auditDir();
    const history = [record({ phase })];
    append(dir, history);
    const item = { ...record({ key: `${prHead}:red-team-pending:restart-2` }), lane: 'system' };
    const limits = live().value;
    expect(planStallActions([item], { history, now: NOW, limits }))
      .toEqual({ act: [], held: [{ ...item, held: 'per-PR-head cap' }] });
    const { dispatchRestart } = await run({ dir });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', held: 'per-PR-head cap' }));
  });
  it('latest exact-head reset clears older spend but retains a spaced post-reset restart', () => {
    const reset = minutes => ({ phase: 'operator-reset', repo: REPO, pr: 11, head: HEAD, prHead,
      actor: 'operator', reason: 'inspected', ruling: 'R804', ts: new Date(NOW - minutes * 60_000).toISOString() });
    const older = record({ ts: new Date(NOW - 180 * 60_000).toISOString() });
    const first = record();
    const second = { ...first, key: `${prHead}:red-team-pending:restart-2`, lane: 'system' };
    expect(planStallActions([second], { now: NOW, limits: live().value,
      history: [older, reset(150), reset(120), first, { ...first, phase: 'did' }] }))
      .toEqual({ act: [], held: [{ ...second, held: 'per-PR-head cap' }] });
    expect(planStallActions([second], { now: NOW, limits: live().value,
      history: [older, reset(150), first, reset(60)] }).act).toEqual([second]);
  });
  it('planner charges planned live restarts to both ceilings and counts intent/did only once', () => {
    const first = { ...record(), lane: 'system' };
    const second = { ...first, key: `${prHead}:red-team-pending:restart-2` };
    expect(planStallActions([first, second], { history: [], now: NOW, limits: live().value }))
      .toEqual({ act: [first], held: [{ ...second, held: 'per-PR-head cap' }] });
    expect(planStallActions([second], { history: [record(), record({ phase: 'did' })], now: NOW,
      limits: live({ maxActionsPerPrHead: 2 }).value }).act).toEqual([second]);
  });
  it.each([null, undefined, {}, { status: 'dispatched' }, { jobPid: null }, { jobPid: 0 },
    { jobPid: -1 }, { jobPid: '123' }, { launched: true, jobPid: null }, { launched: false, jobPid: 123 }])(
    'unproven launch %j records intent and error without did or retry', async result => {
      const dir = auditDir();
      const dispatchRestart = vi.fn(async () => result);
      const options = { dir, dispatchRestart, prs: [pendingPr, { ...pendingPr, number: 12 }],
        readRedTeamStatus: ({ pr }) => ({ ...owner, repo: REPO, pr, head: HEAD, status: 'running', startedAt: old }) };
      const { out } = await run(options);
      expect(out.incomplete).toBe(true);
      expect(dispatchRestart).toHaveBeenCalledTimes(1);
      expect(lines(dir).filter(r => r.action === 'restart-red-team').map(r => r.phase)).toEqual(['intent', 'error']);
      expect(lines(dir).find(r => r.phase === 'error').error).toMatch(/launch unproven.*operator/);
      await run({ dir, dispatchRestart });
      expect(dispatchRestart).toHaveBeenCalledTimes(1);
      expect(lines(dir).filter(r => r.phase === 'did')).toEqual([]);
    });
  it('an explicit launched flag proves dispatch without a PID receipt', async () => {
    const { dir, out } = await run({ dispatchRestart: vi.fn(async () => ({ launched: true })) });
    expect(out.incomplete).toBe(false);
    expect(lines(dir).filter(r => r.action === 'restart-red-team').map(r => r.phase)).toEqual(['intent', 'did']);
  });

  it('R804 shipped settings opt in only restart-red-team while global mode stays shadow', () => {
    const { prStallSweep } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/settings/pr-stall-sweep.json'), 'utf8'));
    expect(prStallSweep.mode).toBe('shadow');
    expect(prStallSweep.actionModes).toEqual({ 'restart-red-team': 'on' });
  });
  it.each(['off', 'shadow', 'on'])('R804 resolves actionModes restart-red-team=%s with provenance', mode => {
    const log = vi.fn();
    resetCascadeLogForTest();
    const result = resolveStallSweepSettings({ env: { WE_POLICY_CASCADE_LOG: '1' }, log,
      read: path => JSON.stringify({ prStallSweep: String(path).endsWith('pr-stall-sweep.json')
        ? { mode: 'shadow', actionModes: { 'restart-red-team': mode } } : {} }) });
    expect(result.value).toMatchObject({ mode: 'shadow', actionModes: { 'restart-red-team': mode } });
    expect(result.errors).toEqual([]);
    expect(result.sources['actionModes.restart-red-team']).toBe('tool');
    expect(log.mock.calls.flat().join('\n')).toContain(`actionModes.restart-red-team="${mode}" (tool)`);
  });
  it.each([
    { 'unknown-action': 'on' }, { 'restart-red-team': 'yes' }, { 'restart-red-team': null },
    { 'restart-red-team': {} }, { 'restart-red-team': 'on', 'unknown-action': 'on' },
  ])('R804 rejects invalid actionModes %j and fails closed to shadow', actionModes => {
    const result = resolveStallSweepSettings({ env: {}, log: () => {},
      read: path => JSON.stringify({ prStallSweep: String(path).endsWith('pr-stall-sweep.json')
        ? { mode: 'shadow', actionModes } : {} }) });
    expect(result.errors.join(' ')).toMatch(/actionModes/);
    expect(result.value.actionModes?.['restart-red-team'] ?? 'shadow').toBe('shadow');
    expect(result.value.actionModes?.['unknown-action']).toBeUndefined();
  });

  it('R804 proven dead owner dispatches once under lock after durable intent then appends did; other actions stay shadow', async () => {
    const dir = auditDir();
    const dispatchRestart = vi.fn(async input => {
      expect(input).toEqual({ daemon: 'red-team', repo: REPO, pr: 11, reason: expect.any(String), expectedHead: HEAD, redTeamMode: 'fresh' });
      expect(input.reason.trim()).not.toBe('');
      expect(existsSync(join(dir, '.lock'))).toBe(true);
      expect(lines(dir).filter(r => r.action === 'restart-red-team')).toMatchObject([{ phase: 'intent', prHead, key }]);
      return { status: 'dispatched', jobPid: 24680 };
    });
    // The first PR produces tooling-card; the pending PR produces the sole live action.
    const { out, calls } = await run({ dir, prs: [{ ...PRS[0], number: 13 }, pendingPr], dispatchRestart });
    expect(out.incomplete).toBe(false);
    expect(dispatchRestart).toHaveBeenCalledTimes(1);
    expect(lines(dir).filter(r => r.action === 'restart-red-team').map(r => ({ phase: r.phase, prHead: r.prHead, key: r.key })))
      .toEqual([{ phase: 'intent', prHead, key }, { phase: 'did', prHead, key }]);
    expect(lines(dir).filter(r => r.action === 'tooling-card')).toMatchObject([{ phase: 'would-do', pr: 13 }]);
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase)).every(r => r.action === 'restart-red-team')).toBe(true);
    expect(dispatchManualPass).not.toHaveBeenCalled();
    expectReadOnly(calls);
  });
  it('R804 default restart seam delegates to dispatchManualPass with daemon repo pr and reason', async () => {
    const { gh } = fakeGh({ prs: [pendingPr] });
    await runStallSweep({ now: NOW, env: {}, settings: live(), dir: auditDir(), gh, read: reader(gh), log: () => {},
      readRedTeamStatus: () => ({ ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old }),
      probe: { host: owner.host, namespace: owner.pidNamespace, isAlive: () => false, readPidStart: () => owner.pidStart } });
    expect(dispatchManualPass).toHaveBeenCalledTimes(1);
    expect(dispatchManualPass).toHaveBeenCalledWith({ daemon: 'red-team', repo: REPO, pr: 11, reason: expect.any(String), expectedHead: HEAD, redTeamMode: 'fresh' });
    // It re-plans the abandoned run the way queued admission will, and dispatches that plan's mode.
    expect(readRecoveryWitness).toHaveBeenCalledWith({ repo: REPO, pr: 11, head: HEAD, env: {} });
    expect(planRedTeamRecovery).toHaveBeenCalledTimes(1);
    expect(vi.mocked(planRedTeamRecovery).mock.calls[0][1]).toMatchObject({ env: {}, deadlineMs: expect.any(Number) });
    expect(vi.mocked(abandonStaleRedTeamRun).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(planRedTeamRecovery).mock.invocationCallOrder[0]);
    // The default seam abandons the dead owner's run through the shared recovery helper first, as recovery does.
    expect(abandonStaleRedTeamRun).toHaveBeenCalledWith({ repo: REPO, pr: 11, head: HEAD, env: {} });
    expect(vi.mocked(abandonStaleRedTeamRun).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(dispatchManualPass).mock.invocationCallOrder[0]);
  });
  it.each([true, null])('R804 ownerAlive=%s cannot dispatch a restart', async alive => {
    const { out, dir, dispatchRestart } = await run({ alive });
    expect(out.incomplete).toBe(false);
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it('R804 absent status is unknown ownership and cannot dispatch', async () => {
    const { dispatchRestart, dir } = await run({ status: null });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it.each(['off', 'shadow'])('R804 restart action mode %s never dispatches', async mode => {
    const { dispatchRestart, dir } = await run({ settings: live({ actionModes: { 'restart-red-team': mode } }) });
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir).filter(r => ['intent', 'did'].includes(r.phase))).toEqual([]);
  });
  it('R804 global off overrides the live restart action', async () => {
    const { dispatchRestart, out, dir } = await run({ settings: live({ mode: 'off' }) });
    expect(out.skipped).toBe('off');
    expect(dispatchRestart).not.toHaveBeenCalled();
    expect(lines(dir)).toEqual([]);
  });

  it.each(['maxActionsPerPrHead', 'maxRedTeamRestartsPerHead', 'maxActionsPerHour'])(
    'R804 execute-time %s cap re-reads competing history inside the lock and records would-skip', async cap => {
      const dir = auditDir();
      let injected = false;
      const open = fs.openSync;
      vi.spyOn(fs, 'openSync').mockImplementation((path, ...args) => {
        const fd = open(path, ...args);
        if (String(path) === join(dir, '.lock') && args[0] === 'wx' && !injected) {
          injected = true;
          const competingHead = cap === 'maxActionsPerHour' ? `${REPO}#99@${HEAD}` : prHead;
          append(dir, cap === 'maxRedTeamRestartsPerHead'
            ? [record(), record({ key: `${prHead}:red-team-pending:restart-2` })]
            : [record({ action: 'ask-review-daemon', prHead: competingHead, key: `${competingHead}:ask-review-daemon`,
              ts: new Date(NOW - 10 * 60_000).toISOString() })]);
        }
        return fd;
      });
      const { dispatchRestart, out } = await run({ dir, settings: live({ [cap]: cap === 'maxRedTeamRestartsPerHead' ? 2 : 1 }) });
      expect(injected).toBe(true);
      expect(out.incomplete).toBe(false);
      expect(dispatchRestart).not.toHaveBeenCalled();
      expect(lines(dir)).toContainEqual(expect.objectContaining({ phase: 'would-skip', action: 'restart-red-team', prHead,
        held: expect.stringMatching(/cap|ceiling|exhaust/i) }));
      expect(lines(dir).filter(r => r.phase === 'did')).toEqual([]);
    });
  it('R804 same tick and key with durable intent and did never dispatches twice', async () => {
    const dir = auditDir();
    const dispatchRestart = vi.fn(async () => ({ status: 'dispatched', jobPid: 24680 }));
    await run({ dir, dispatchRestart });
    expect(dispatchRestart).toHaveBeenCalledTimes(1);
    await run({ dir, dispatchRestart, force: true });
    expect(dispatchRestart).toHaveBeenCalledTimes(1);
    expect(lines(dir).filter(r => r.phase === 'intent' && r.key === key)).toHaveLength(1);
    expect(lines(dir).filter(r => r.phase === 'did' && r.key === key)).toHaveLength(1);
  });
  it('R804 dispatch rejection leaves intent and error without did or same-pass retry', async () => {
    const dispatchRestart = vi.fn(async () => { throw new Error('restart refused'); });
    const { dir } = await run({ dispatchRestart });
    expect(dispatchRestart).toHaveBeenCalledTimes(1);
    const records = lines(dir).filter(r => r.action === 'restart-red-team');
    expect(records.map(r => r.phase)).toEqual(['intent', 'error']);
    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'intent', key, prHead }), expect.objectContaining({ phase: 'error', key, prHead }),
    ]));
    expect(JSON.stringify(records.find(r => r.phase === 'error'))).toContain('restart refused');
  });
  it.each(['PR read', 'audit history', 'red-team status'])('R804 incomplete %s fails closed without dispatch', async kind => {
    const dir = auditDir();
    const options = {};
    if (kind === 'PR read') {
      const { gh } = fakeGh({ prs: [pendingPr] });
      options.read = reader(gh, true);
    }
    if (kind === 'audit history') { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, '2026-10.jsonl'), '{torn\n'); }
    if (kind === 'red-team status') options.readRedTeamStatus = () => { throw new Error('unreadable status'); };
    const { out, dispatchRestart } = await run({ dir, ...options });
    expect(out.incomplete).toBe(true);
    expect(dispatchRestart).not.toHaveBeenCalled();
    // A torn history deliberately cannot be parsed with the fixture's JSONL reader.
    expect(readFileSync(join(dir, '2026-10.jsonl'), 'utf8')).not.toMatch(/"phase":"(?:intent|did)"/);
  });

  it.each(['same head', 'another head', 'another PR', 'another repo'])(
    'R804 latest operator reset clears only its exact repo PR head counter: %s', async scope => {
      const dir = auditDir();
      append(dir, [record(), record({ key: `${prHead}:red-team-pending:restart-2` })]);
      const before = readFileSync(join(dir, '2026-10.jsonl'), 'utf8');
      const modulePath = '../pr-stall-reset.mjs';
      const { resetRestartCounter } = await import(/* @vite-ignore */ modulePath);
      await resetRestartCounter({ dir, repo: scope === 'another repo' ? 'other/repo' : REPO,
        pr: scope === 'another PR' ? 12 : 11, head: scope === 'another head' ? 'b'.repeat(40) : HEAD,
        actor: 'operator', reason: 'owner repaired', ruling: 'R804', now: NOW - 30 * 60_000 });
      expect(readFileSync(join(dir, '2026-10.jsonl'), 'utf8').startsWith(before)).toBe(true);
      const { dispatchRestart } = await run({ dir });
      expect(dispatchRestart).toHaveBeenCalledTimes(scope === 'same head' ? 1 : 0);
      if (scope === 'same head') expect(lines(dir).filter(r => r.phase === 'did')).toMatchObject([{ key, prHead }]);
    });
  it('R804 a restart after the latest reset still counts and retains its spacing hold', async () => {
    const dir = auditDir();
    append(dir, [record(), record({ key: `${prHead}:red-team-pending:restart-2` })]);
    const modulePath = '../pr-stall-reset.mjs';
    const { resetRestartCounter } = await import(/* @vite-ignore */ modulePath);
    await resetRestartCounter({ dir, repo: REPO, pr: 11, head: HEAD, actor: 'operator', reason: 'inspected', ruling: 'R804', now: NOW - 30 * 60_000 });
    append(dir, [record({ ts: new Date(NOW - 10 * 60_000).toISOString() }),
      record({ phase: 'did', ts: new Date(NOW - 10 * 60_000).toISOString() })]);
    const { dispatchRestart } = await run({ dir });
    expect(dispatchRestart).not.toHaveBeenCalled();
  });
  it('R804 the latest of multiple resets clears older shadow and intent/did restart records', async () => {
    const dir = auditDir();
    append(dir, [record({ phase: 'would-do', ts: new Date(NOW - 150 * 60_000).toISOString() })]);
    const modulePath = '../pr-stall-reset.mjs';
    const { resetRestartCounter } = await import(/* @vite-ignore */ modulePath);
    const input = { dir, repo: REPO, pr: 11, head: HEAD, actor: 'operator', reason: 'inspected', ruling: 'R804' };
    await resetRestartCounter({ ...input, now: NOW - 120 * 60_000 });
    append(dir, [record(), record({ phase: 'did' })]);
    await resetRestartCounter({ ...input, now: NOW - 30 * 60_000 });
    const { dispatchRestart } = await run({ dir });
    expect(dispatchRestart).toHaveBeenCalledTimes(1);
    expect(lines(dir).filter(r => r.phase === 'did' && r.ts === new Date(NOW).toISOString())).toMatchObject([{ key, prHead }]);
  });
});


describe('audit history repair digest (BLD-8039)', () => {
  beforeEach(() => {
    vi.spyOn(redTeamPolicy, 'readConfirmedBreaks').mockReturnValue({ value: {}, source: 'fixture' });
    vi.spyOn(roundJudgePolicy, 'resolveRoundJudgeMode').mockReturnValue({ maxGrants: 20, line: 'fixture' });
  });
  afterEach(() => vi.restoreAllMocks());
  const prHead = `${REPO}#11@${HEAD}`;
  const valid = { phase: 'pass', ts: old };
  const seed = (dir, rows) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-09.jsonl'), rows.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n');
  };
  const fixtureRead = gh => () => ({ ...reader(gh)({ stalledAfter: 45 }), stalledAfterSource: 'fixture' });
  const fixture = (rows = [valid, '{"phase":', valid], suffix = '') => {
    const dir = auditDir() + suffix;
    seed(dir, rows);
    const root = join(dir, '..');
    const opts = { now: NOW, env: {}, feedPath: join(root, 'feed.jsonl'), stateDir: join(root, 'digest'),
      traceStateDir: join(root, 'trace'), notify: () => ({ ok: true }), enqueue: () => {}, drain: () => {} };
    const dispatchRestart = vi.fn();
    const run = async ({ prs = [PRS[0]], ...patch } = {}) => {
      const { gh } = fakeGh({ prs });
      const out = await runStallSweep({ now: NOW, env: {}, force: true, settings: shadow(), dir, gh,
        read: fixtureRead(gh), log: () => {}, judge: () => null, readRedTeamStatus: () => null,
        readStatusAt: () => NOW, probe: { host: 'fixture', namespace: 'fixture', isAlive: () => false, readPidStart: () => 'fixture' },
        dispatchRestart, ...patch });
      return { out, digest: publishStalledDigest(out, opts) };
    };
    return { dir, opts, run, dispatchRestart };
  };
  const repair = out => out.items.filter(i => i.lane === 'operator');
  const actionable = digest => expect(digest.lines.join('\n')).toMatch(/audit history incomplete.*operator must.*repair.*rerun/i);

  it('torn audit line preserves valid history and emits actionable incomplete digest', async () => {
    const f = fixture();
    expect(readAuditHistory(f.dir)).toEqual({ records: [valid, valid], complete: false, issues: ['2026-09.jsonl:2: invalid JSON'] });
    const { out, digest } = await f.run({ prs: [{ ...PRS[0], labels: [{ name: 'red-team:pending' }] }],
      settings: shadow({ maxRedTeamRestartsPerHead: 0, actionModes: { 'restart-red-team': 'on' } }) });
    expect(out.incomplete).toBe(true);
    actionable(digest);
    expect(repair(out).map(i => i.action)).toEqual(['repair-audit-history']);
    expect(f.dispatchRestart).not.toHaveBeenCalled();
    expect(out.records.some(r => ['intent', 'did', 'would-do'].includes(r.phase))).toBe(false);
  });
  it('malformed interior row keeps history incomplete', () => {
    const f = fixture([valid, {}, valid]);
    expect(readAuditHistory(f.dir)).toEqual({ records: [valid, valid], complete: false, issues: ['2026-09.jsonl:2: invalid audit record'] });
  });
  it('throwing audit validation preserves subsequent records and fails closed with repair guidance', async () => {
    const f = fixture([valid, { phase: 'pass', ts: { toString: null } }, valid]);
    expect(readAuditHistory(f.dir)).toEqual({ records: [valid, valid], complete: false,
      issues: ['2026-09.jsonl:2: invalid audit record'] });
    const { out, digest } = await f.run({ prs: [{ ...PRS[0], labels: [{ name: 'red-team:pending' }] }],
      settings: shadow({ actionModes: { 'restart-red-team': 'on' } }) });
    expect(out.incomplete).toBe(true);
    expect(out.act).toEqual([]);
    actionable(digest);
    expect(repair(out).map(i => i.action)).toEqual(['repair-audit-history']);
    expect(f.dispatchRestart).not.toHaveBeenCalled();
    expect(out.records.some(r => ['intent', 'did', 'would-do'].includes(r.phase))).toBe(false);
  });
  it('repair item replaces an independently made operator item on the same head', async () => {
    const f = fixture();
    const overCap = fakeGh({ prs: [{ ...PRS[0], labels: [{ name: 'status:at-round-limit' }] }], changedFiles: 3001 });
    const run = () => f.run({ gh: overCap.gh, read: fixtureRead(overCap.gh) });
    const first = await run();
    const replacedKey = `${prHead}:file-list-over-cap`;
    const suppressed = expect.objectContaining({ phase: 'operator', lane: 'operator', action: 'ruling-needed',
      key: replacedKey, prHead, fileList: expect.objectContaining({ state: 'file-list-over-cap' }) });
    expect(first.out.records).toContainEqual(suppressed);
    expect(lines(f.dir)).toContainEqual(suppressed);
    expect(repair(first.out)).toHaveLength(1);
    expect(repair(first.out)[0]).toMatchObject({ repo: REPO, pr: 11, head: HEAD, prHead,
      action: 'repair-audit-history', key: `${prHead}:audit-history-incomplete`, replaced: [replacedKey],
      evidence: ['2026-09.jsonl:2: invalid JSON', expect.stringContaining(replacedKey)] });
    expect(first.out.records.some(r => ['intent', 'did', 'would-do'].includes(r.phase))).toBe(false);
    actionable(first.digest);
    seed(f.dir, [valid, valid, valid]);
    const recovered = await run();
    expect(repair(recovered.out)).toHaveLength(1);
    expect(repair(recovered.out)[0].fileList.state).toBe('file-list-over-cap');
    expect(recovered.out.items.some(i => i.action === 'repair-audit-history')).toBe(false);
  });
  it('more than 20 corrupt rows report an omitted count and persist the operator repair record', async () => {
    const f = fixture(Array(25).fill('{"phase":'));
    const history = readAuditHistory(f.dir);
    expect(history.issues).toEqual([...Array.from({ length: 20 }, (_, n) => `2026-09.jsonl:${n + 1}: invalid JSON`),
      '5 additional corrupt rows; inspect full audit']);
    const { out, digest } = await f.run();
    actionable(digest);
    expect(out.errors.join('; ')).toContain('5 additional corrupt rows; inspect full audit');
    expect(lines(f.dir)).toContainEqual(expect.objectContaining({ phase: 'operator', action: 'repair-audit-history' }));
  });
  it('blank audit rows preserve physical diagnostic line numbers', () => {
    const f = fixture(['', '', valid, '', ' \t', '{torn', valid]);
    expect(readAuditHistory(f.dir)).toEqual({ records: [valid, valid], complete: false, issues: ['2026-09.jsonl:6: invalid JSON'] });
  });
  it('location strips control characters from repair guidance', async () => {
    const f = fixture(['{torn'], 'control\n\r\t\x1b\x7f\x85path');
    const { out } = await f.run();
    const error = out.errors.find(e => e.startsWith('audit history incomplete:'));
    expect(error).toContain(f.dir.replace(/[\x00-\x1f\x7f-\x9f]/g, ''));
    expect(error).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
  });
  it('repaired history retains lifetime cap', async () => {
    const spent = { ts: '2026-01-01T00:00:00Z', phase: 'would-do', prHead, key: `${prHead}:old`, action: 'ask-review-daemon' };
    const f = fixture([spent, '{torn', valid]);
    expect((await f.run()).out.incomplete).toBe(true);
    seed(f.dir, [spent, valid, valid]);
    const { out, digest } = await f.run();
    expect(out.incomplete).toBe(false);
    expect(out.act).toEqual([]);
    expect(out.held).toContainEqual(expect.objectContaining({ held: 'per-PR-head cap' }));
    expect(repair(out)).toEqual([]);
    expect(digest.errors).toEqual([]);
    expect(unacknowledged({ path: f.opts.feedPath })).toEqual([]);
  });
  it('two heads get two correctly addressed repair entries', async () => {
    const f = fixture();
    const { digest } = await f.run({ prs: PRS });
    actionable(digest);
    expect(unacknowledged({ path: f.opts.feedPath })).toHaveLength(2);
    expect(JSON.parse(readFileSync(sidecarsOf(f.opts.feedPath).state, 'utf8')).openKeys).toEqual([
      `${prHead}:stalled`, `${REPO}#12@${PRS[1].headRefOid}:stalled`]);
  });
  it('missing directory is complete empty history; failed listing and unreadable month are incomplete', () => {
    const dir = auditDir();
    expect(readAuditHistory(dir)).toEqual({ records: [], complete: true, issues: [] });
    writeFileSync(dir, 'not a directory');
    expect(readAuditHistory(dir)).toEqual({ records: [], complete: false, issues: ['audit directory: unreadable listing'] });
    rmSync(dir); mkdirSync(join(dir, '2026-09.jsonl'), { recursive: true });
    expect(readAuditHistory(dir)).toEqual({ records: [], complete: false, issues: ['2026-09.jsonl: unreadable audit file'] });
  });
  it('existing operator-queue report entry suppresses the stalled repair entry', async () => {
    const f = fixture();
    const sidecar = sidecarsOf(f.opts.feedPath).state;
    mkdirSync(join(sidecar, '..'), { recursive: true });
    writeFileSync(sidecar, JSON.stringify({ openKeys: [`${prHead}:needs-you`] }));
    const { out, digest } = await f.run();
    expect(out.errors.join('; ')).toMatch(/audit history incomplete/);
    expect(digest.lines).toEqual([]);
    expect(out.records).toContainEqual(expect.objectContaining({ phase: 'operator', action: 'repair-audit-history' }));
  });
});


describe('stall-sweep PR-readability diagnostics (classifier failures excluded)', () => {
  const valid = () => ({ ...PRS[0], repo: REPO, headCommittedAt: old, comments: [], labelEvents: [] });
  const snapshot = prs => ({ now: NOW, prs, repos: [REPO], liveJobs: [], drainSkips: [], unreadable: [], stalledAfterMinutes: 45, stalledAfterSource: 'fixture' });
  const run = async (raw, patch = {}) => {
    const dispatchRestart = vi.fn(); const gh = vi.fn(() => { throw Error('unexpected external call'); });
    const out = await runStallSweep({ now: NOW, env: {}, settings: shadow(), dir: auditDir(), log: () => {}, gh,
      read: () => raw, readFiles: () => ['scripts/a.mjs'], judge: () => null, readRedTeamStatus: () => null,
      dispatchRestart, ...patch });
    expect(gh).not.toHaveBeenCalled(); expect(dispatchRestart).not.toHaveBeenCalled(); return out;
  };
  const pass = out => out.records.filter(r => r.phase === 'pass').at(-1);
  const closed = out => { expect(out.incomplete).toBe(true); expect(out.act).toEqual([]); expect(out.held).toEqual([]); expect(out.records.filter(r => r.phase === 'operator')).toEqual([]); };
  beforeEach(() => {
    vi.spyOn(redTeamPolicy, 'readConfirmedBreaks').mockReturnValue({ value: {}, source: 'fixture' });
    vi.spyOn(roundJudgePolicy, 'resolveRoundJudgeMode').mockReturnValue({ maxGrants: 20, line: 'fixture' });
  });
  afterEach(() => vi.restoreAllMocks());
  const readLong = (failure = false) => {
    const gh = vi.fn((_bin, args) => {
      if (args[1] === 'list') return JSON.stringify([{ ...valid(), labels: [{ name: 'status:at-round-limit' }] }]);
      if (args[0] === 'api' && args[1].includes('/git/commits/')) {
        if (failure) throw Error('head date failed'); return JSON.stringify({ sha: HEAD, committer: { date: old } });
      }
      if (args.includes('headRefOid')) return JSON.stringify({ headRefOid: HEAD });
      if (args.includes('commits')) return JSON.stringify({ commits: Array.from({ length: 100 }, (_, i) => ({ oid: String(i).padStart(40, '0'), committedDate: old })) });
      if (args[0] === 'api') return '[[]]';
      throw Error('unexpected gh read');
    });
    const raw = createPrSweepReader({ run: gh, ps: () => '', readText: () => '', now: () => NOW, settings: () => ({}) })({ repo: REPO, stalledAfter: 45 });
    return { raw: { ...raw, stalledAfterSource: 'fixture' }, gh };
  };
  it('stall-sweep-101-commit-pr-with-head-last-is-readable', async () => {
    const { raw, gh } = readLong(); const out = await run(raw, { judge: () => ({ verdict: 'escalate', reasons: ['fixture'], evidence: {} }) });
    expect(raw.prs[0].headCommittedAt).toBe(old); expect(out.incomplete).toBe(false); expect(pass(out).readFailed).toBe(false);
    expect(out.records.some(r => r.phase === 'operator')).toBe(true);
    expect(gh.mock.calls.some(c => c[1][1]?.includes('/git/commits/'))).toBe(true);
  });
  it('stall-sweep-read-failure-adds-named-error', async () => {
    const { raw } = readLong(true); expect(raw.prs[0].headCommittedAt).toBeNull();
    const out = await run(raw); closed(out);
    expect(out.errors).toEqual([`sweep ${REPO}#11: unreadable PR evidence (headCommittedAt: missing)`]);
    expect(pass(out)).toMatchObject({ readFailed: true, errors: out.errors, errorsTotal: 1 });
  });
  const diagnostics = [
    ['diag-missing-body', { body: undefined }, 'body: missing'],
    ['diag-invalid-headRefOid', { headRefOid: 'abc' }, 'headRefOid: invalid'],
    ...['updatedAt', 'createdAt', 'headCommittedAt'].map(f => [`diag-invalid-${f}`, { [f]: 'bad-date' }, `${f}: invalid`]),
    ['diag-isDraft-not-boolean', { isDraft: 0 }, 'isDraft: invalid'],
    ['diag-statusCheckRollup-not-array', { statusCheckRollup: {} }, 'statusCheckRollup: invalid'],
    ['diag-statusCheckRollup-entry-no-name', { statusCheckRollup: [{ name: 'ok', state: 'PENDING' }, { status: 'PENDING' }] }, 'statusCheckRollup[1]: missing'],
    ['diag-statusCheckRollup-completed-without-conclusion', { statusCheckRollup: [{ name: 'test', status: 'COMPLETED' }] }, 'statusCheckRollup[0].conclusion: missing'],
    ['diag-labels-entry-not-string', { labels: [1] }, 'labels[0]: invalid'],
    ['diag-labelEvents-bad-at', { labelEvents: [{ label: 'x', at: 'bad-date' }] }, 'labelEvents[0].at: invalid'],
    ['diag-comments-bad-author-or-createdAt', { comments: [{ author: { login: 'x' }, body: '', createdAt: old }, { author: { login: 'x' }, body: '', createdAt: old }, {}] }, 'comments[2]'],
    ['diag-multiple-fields-one-entry', { body: null, isDraft: 'no' }, 'body: missing; isDraft: invalid'],
  ];
  it.each(diagnostics)('%s', async (_n, patch, diagnostic) => {
    const p = { ...valid(), ...patch }; const out = await run(snapshot([p])); closed(out);
    expect(out.errors).toHaveLength(1); expect(out.errors[0]).toContain(`sweep ${REPO}#11: unreadable PR evidence (`);
    expect(out.errors[0]).toContain(diagnostic); expect(pass(out).readFailed).toBe(true);
  });
  it('diag-two-prs-two-entries', async () => {
    const out = await run(snapshot([{ ...valid(), body: null }, { ...valid(), number: 12, headCommittedAt: null }]));
    expect(out.errors).toEqual([`sweep ${REPO}#11: unreadable PR evidence (body: missing)`, `sweep ${REPO}#12: unreadable PR evidence (headCommittedAt: missing)`]); closed(out);
  });
  it.each([
    ['diag-non-object-row', [null], 'sweep row 0: not an object'],
    ['structural-null-row-among-valid-rows', [valid(), null], 'sweep row 1: not an object'],
    ['structural-string-row', ['bad'], 'sweep row 0: not an object'],
    ['structural-array-row', [[]], 'sweep row 0: not an object'],
    ['diag-pr-list-not-array', {}, 'sweep: pr list unreadable (not an array (object))'], ['structural-prs-null', null, 'sweep: pr list unreadable (missing)'],
    ['structural-prs-object', {}, 'sweep: pr list unreadable (not an array (object))'],
  ])('%s', async (_n, prs, error) => {
    const out = await run(snapshot(prs)); expect(out.errors).toContain(error); expect(pass(out).readFailed).toBe(true); closed(out);
  });
  it.each([
    ['structural-raw-null', null, 'now: missing'], ['structural-raw-string', 'bad', 'now: not an object (string)'], ['structural-raw-array', [], 'not an object'],
    ['structural-raw-unreadable-not-array', { ...snapshot([]), unreadable: {} }, 'unreadable: not an array (object)'],
  ])('%s', async (_n, raw, reason) => {
    const out = await run(raw); expect(out.errors).toEqual([`sweep: snapshot unreadable (${reason})`]); expect(out.errorsTotal).toBe(1);
    expect(out.records).toEqual([]); closed(out);
  });
  it('failed-early-return-result-has-errors-total', async () => {
    const out = await run(null); expect(out.errorsTotal).toBe(out.errors.length); expect(out.records).toEqual([]);
  });
  it.each(['unreadable-row-filtered-still-readfailed', 'readfailed-not-vacuous-after-filter', 'structural-labelEvents-string-no-throw'])('%s', async () => {
    const out = await run(snapshot([{ ...valid(), labelEvents: 'bad' }])); closed(out);
    expect(pass(out).readFailed).toBe(true); expect(out.errors[0]).toContain('labelEvents: invalid');
  });
  it('diag-null-prototype-identity-no-throw', async () => {
    const out = await run(snapshot([{ ...valid(), repo: Object.create(null), number: Object.create(null) }]));
    expect(out.errors[0]).toBe('sweep <not text (object)>#<not text (object)>: unreadable PR evidence (repo: invalid; number: invalid)'); closed(out);
  });
  it('readability-errors-capped-with-total', async () => {
    const out = await run(snapshot(Array.from({ length: 7 }, (_, i) => ({ ...valid(), number: i + 1, headCommittedAt: null }))));
    expect(out.errors).toHaveLength(7); expect(pass(out)).toMatchObject({ errorsTotal: 7, errors: out.errors.slice(0, 5) }); closed(out);
  });
  it('errors-total-present-when-empty', async () => { const out = await run(snapshot([])); expect(pass(out)).toMatchObject({ errors: [], errorsTotal: 0 }); });
  it('stall-sweep-readfailed-never-empty-errors (PR-readability only)', async () => {
    // Classifier failures are deliberately excluded: those existing paths keep their current error behaviour.
    for (const [, patch] of diagnostics) {
      const out = await run(snapshot([{ ...valid(), ...patch }])); expect(pass(out).readFailed).toBe(true); expect(pass(out).errors.length).toBeGreaterThan(0);
    }
  });
  const hostileRows = [
    ['stall-status-toString-42-with-state-success', () => ({ statusCheckRollup: [{ name: 'x', status: { toString() { throw 42; } }, state: 'SUCCESS' }] }), 'statusCheckRollup'],
    ...[Object.create(null), 1n, Symbol()].map((status, i) => [`stall-status-hostile-${i}`, () => ({ statusCheckRollup: [{ name: 'x', status, state: 'SUCCESS' }] }), 'statusCheckRollup']),
    ...['statusCheckRollup', 'labels', 'comments', 'labelEvents'].flatMap(field => [
      [`stall-${field}-sparse`, () => ({ [field]: Array(1) }), field],
      [`stall-${field}-undefined-entry`, () => ({ [field]: [undefined] }), field],
      [`stall-${field}-null-entry`, () => ({ [field]: [null] }), field],
    ]),
    ...['createdAt', 'updatedAt', 'headCommittedAt'].flatMap(field => [
      [`stall-date-${field}-toString-object`, () => ({ [field]: { toString: () => old } }), field],
      [`stall-date-${field}-number`, () => ({ [field]: 2026 }), field],
      [`stall-date-${field}-Date`, () => ({ [field]: new Date(old) }), field],
    ]),
    ['stall-body-over-limit', () => ({ body: 'x'.repeat(262_145) }), 'body'],
    ...['title', 'state', 'url', 'headSha'].map(field => [`sweep-optional-consumed-field-invalid-${field}`, () => ({ [field]: Object.create(null) }), field]),
    ...['completedAt', 'createdAt', 'startedAt'].map(field => [`sweep-check-timestamp-object-rejected-${field}`, () => ({ statusCheckRollup: [{ name: 'x', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: old, [field]: {} }] }), field]),
  ];
  it.each(hostileRows)('%s', async (_n, patch, reason) => {
    const out = await run(snapshot([{ ...valid(), ...patch() }])); closed(out);
    expect(out.errorsTotal).toBe(1); expect(out.errors[0]).toContain(reason);
  });
  it.each(['stall-prs-sparse', 'stall-prs-undefined-entry'])('%s', async name => {
    const out = await run(snapshot(name.endsWith('sparse') ? Array(1) : [undefined])); closed(out);
    expect(out.errorsTotal).toBe(1); expect(out.errors[0]).toContain('pr list unreadable');
  });
  it.each(['stall-row-getter-throws', 'stall-raw-prs-getter'])('%s', async name => {
    const getter = vi.fn(() => { throw 42; }); const p = valid(), raw = snapshot([p]);
    Object.defineProperty(name.includes('row') ? p : raw, name.includes('row') ? 'body' : 'prs', { get: getter });
    const out = await run(raw); closed(out); expect(out.errorsTotal).toBe(1); expect(getter).not.toHaveBeenCalled();
  });
  it('stall-row-inherited-object-create', async () => {
    const out = await run(snapshot([Object.create(valid())])); closed(out); expect(out.errors[0]).toContain('not a plain object');
  });
  it('stall-global-proto-pollution', async () => {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'body');
    try {
      Object.defineProperty(Object.prototype, 'body', { value: '', configurable: true, writable: true });
      const p = valid(); delete p.body; const out = await run(snapshot([p])); closed(out); expect(out.errors[0]).toContain('body: missing');
    } finally { if (previous) Object.defineProperty(Object.prototype, 'body', previous); else delete Object.prototype.body; }
  });
  it.each(['stall-read-throws-toString-42', 'stall-red-team-reader-throws-hostile'])('%s', async name => {
    const spy = vi.fn(() => { throw 42; }); const error = Object.defineProperty({ toString: spy }, 'message', { get: spy });
    const out = await run(snapshot([{ ...valid(), labels: [{ name: 'red-team:pending' }] }]),
      name.includes('red-team') ? { readRedTeamStatus: () => { throw error; } } : { read: () => { throw error; } });
    closed(out); expect(out.errorsTotal).toBe(1); expect(spy).not.toHaveBeenCalled();
  });
  it.each([
    ['envelope-livejobs-object', { liveJobs: {} }], ['envelope-drainskips-object', { drainSkips: {} }],
    ['envelope-invalid-clock', { now: NaN }], ['stall-envelope-unreadable-entry-not-string', { unreadable: [{}] }],
    ['envelope-malformed-job', { liveJobs: [{}] }], ['envelope-malformed-drain-skip', { drainSkips: [{}] }],
  ])('%s', async (_name, patch) => { const out = await run({ ...snapshot([]), ...patch }); closed(out); expect(out.errorsTotal).toBe(1); });
  it.each([
    ['sweep-check-checkrun-only-readable', { name: 'x', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    ['sweep-check-checkrun-in-progress-null-conclusion-readable', { name: 'x', status: 'IN_PROGRESS', conclusion: null }],
    ['sweep-check-statuscontext-only-readable', { context: 'x', state: 'SUCCESS' }],
  ])('%s', async (_n, check) => {
    const out = await run(snapshot([{ ...valid(), statusCheckRollup: [check] }])); expect(out.incomplete).toBe(false); expect(out.errorsTotal).toBe(0);
  });
  it.each([
    ['sweep-check-all-status-fields-absent-missing', { name: 'x' }, 'missing'],
    ['sweep-check-status-object-invalid', { name: 'x', status: {}, state: 'SUCCESS' }, 'invalid'],
    ['sweep-check-state-object-invalid', { name: 'x', status: 'COMPLETED', conclusion: 'SUCCESS', state: {} }, 'invalid'],
    ['sweep-check-conclusion-object-invalid', { name: 'x', state: 'SUCCESS', conclusion: {} }, 'invalid'],
    ['sweep-check-all-empty-strings-invalid', { name: 'x', status: '', state: '', conclusion: '' }, 'invalid'],
  ])('%s', async (_name, check, reason) => {
    const out = await run(snapshot([{ ...valid(), statusCheckRollup: [check] }])); closed(out);
    expect(out.errorsTotal).toBe(1); expect(out.errors[0]).toContain(`statusCheckRollup[0]: ${reason}`);
  });
  it.each(['title', 'url'])('sweep-%s-null-rejected', async field => {
    const out = await run(snapshot([{ ...valid(), [field]: null }])); closed(out); expect(out.errorsTotal).toBe(1);
  });
  it('sweep-absent-title-url-defaults and valid optional fields preserved', () => {
    const p = valid(); delete p.title; delete p.url;
    p.comments = [{ body: '', author: { login: '' }, createdAt: old, id: 0, databaseId: 'id', user: null, url: '' }];
    const r = sweepModule.readSweepSnapshot(snapshot([p]));
    expect(r.errors).toEqual([]); expect(r.rows[0]).toEqual(p); expect(Object.getPrototypeOf(r.rows[0])).toBeNull();
    const assessed = assessPrSweep({ ...r.env, prs: r.rows });
    expect(assessed.prs[0]).toMatchObject({ title: '', url: `https://github.com/${REPO}/pull/11` });
  });
  it('envelope-valid-job-preserved and envelope-valid-drain-skip-preserved', () => {
    const raw = { ...snapshot([]), liveJobs: [{ kind: 'red-team', source: 'fixture', pr: 11, repo: null, startedAt: NOW }],
      drainSkips: [{ kind: 'pending', num: 11, repo: REPO, reason: '' }] };
    const r = sweepModule.readSweepSnapshot(raw); expect(r.fatal).toBeNull();
    expect(r.env.liveJobs).toEqual(raw.liveJobs); expect(r.env.drainSkips).toEqual(raw.drainSkips);
    expect(Object.getPrototypeOf(r.env.liveJobs[0])).toBeNull();
  });
  it('sweep-schema-boundaries', () => {
    const raw = snapshot([{ ...valid(), repo: 'x'.repeat(256), body: 'x'.repeat(262_144) }]);
    expect(sweepModule.readSweepSnapshot(raw).errors).toEqual([]);
    raw.prs[0].repo += 'x'; expect(sweepModule.readSweepSnapshot(raw).errors[0]).toContain('repo: invalid');
    const r = sweepModule.readSweepSnapshot({ now: NOW, prs: [], unreadable: [], liveJobs: [], drainSkips: [] });
    expect(r.fatal).toBeNull(); expect(r.env).toMatchObject({ repos: [], unreadable: [], liveJobs: [], drainSkips: [] });
  });
  it('classifier-failclosed-readfailed-unchanged', async () => {
    const out = await run(snapshot([{ ...valid(), labels: [{ name: 'status:at-round-limit' }] }]), { judge: () => ({ verdict: 'escalate', evidence: { failClosed: true }, reasons: ['fixture'] }) });
    expect(pass(out).readFailed).toBe(true); expect(out.errors).toEqual([]); closed(out);
  });
  it('redteam-and-judge-read-failure-unchanged', async () => {
    for (const [label, seam, prefix] of [
      ['red-team:pending', { readRedTeamStatus: () => { throw Error('fixture'); } }, 'red-team'],
      ['status:at-round-limit', { readFiles: () => { throw Error('fixture'); } }, 'judge'],
    ]) {
      const out = await run(snapshot([{ ...valid(), labels: [{ name: label }] }]), seam);
      expect(pass(out).readFailed).toBe(true); expect(out.errors).toEqual([`${prefix} ${REPO}#11: fixture`]); closed(out);
    }
  });
  it('errors-total-recomputed-after-execute-time-error', async () => {
    const raw = snapshot([{ ...valid(), labels: [{ name: 'red-team:pending' }] }]);
    const status = { repo: REPO, pr: 11, head: HEAD, status: 'running', host: 'fixture', pidNamespace: 'fixture', pid: 123, startedAt: old };
    const readRedTeamStatus = vi.fn().mockReturnValueOnce(status).mockImplementation(() => { throw Error('execute-time unreadable'); });
    const out = await run(raw, { settings: shadow({ actionModes: { 'restart-red-team': 'on' } }), readRedTeamStatus,
      probe: { host: 'fixture', namespace: 'fixture', isAlive: () => false, readPidStart: () => 'fixture' }, readPrHead: () => HEAD });
    expect(readRedTeamStatus).toHaveBeenCalledTimes(2);
    expect(pass(out)).toMatchObject({ incomplete: true, readFailed: true, errorsTotal: 1, errors: [`red-team ${REPO}#11: execute-time unreadable`] });
  });
});

describe('stall-sweep fail-closed envelope', () => {
  const required = ['prs', 'now', 'unreadable', 'liveJobs', 'drainSkips'];
  const optional = ['repos', 'stalledAfterMinutes', 'stalledAfterSource', 'holdOptions', 'standDownLapse'];
  const owner = { host: 'envelope-host', pidNamespace: 'envelope-ns', pid: 123, pidStart: 'fixture-start' };
  const snapshot = () => ({ now: NOW, prs: [{ ...PRS[0], repo: REPO, headCommittedAt: old,
    comments: [], labelEvents: [], labels: [{ name: 'red-team:pending' }] }],
    unreadable: [], liveJobs: [], drainSkips: [], repos: [REPO], stalledAfterSource: 'fixture' });
  beforeEach(() => {
    vi.spyOn(redTeamPolicy, 'readConfirmedBreaks').mockReturnValue({ value: {}, source: 'fixture' });
    vi.spyOn(roundJudgePolicy, 'resolveRoundJudgeMode').mockReturnValue({ maxGrants: 20, line: 'fixture' });
  });
  afterEach(() => vi.restoreAllMocks());
  const run = async raw => {
    const gh = vi.fn(() => { throw Error('unexpected gh call'); });
    const dispatchRestart = vi.fn(async () => ({ status: 'dispatched', jobPid: 456 }));
    const abandonStaleRun = vi.fn(() => ({ ok: true }));
    const out = await runStallSweep({ now: NOW, env: {}, state: {}, force: true,
      settings: shadow({ actionModes: { 'restart-red-team': 'on' } }), dir: auditDir(), log: () => {}, gh,
      read: () => raw, readFiles: () => [], judge: () => null,
      readRedTeamStatus: () => ({ ...owner, repo: REPO, pr: 11, head: HEAD, status: 'running', startedAt: old }),
      readStatusAt: () => NOW, readPrHead: () => HEAD,
      probe: { host: owner.host, namespace: owner.pidNamespace, isAlive: () => false, readPidStart: () => owner.pidStart },
      abandonStaleRun, planRestartRecovery: () => ({ mode: 'fresh', abandon: false }), dispatchRestart });
    return { out, gh, dispatchRestart, abandonStaleRun };
  };
  const refused = ({ out, gh, dispatchRestart, abandonStaleRun }, field) => {
    expect(out.incomplete).toBe(true); expect(out.act).toEqual([]);
    expect(out.errors.join('; ')).toContain(field);
    expect(gh).not.toHaveBeenCalled(); expect(dispatchRestart).not.toHaveBeenCalled(); expect(abandonStaleRun).not.toHaveBeenCalled();
  };
  it('sweep-envelope-actionable-control actually dispatches with complete evidence', async () => {
    const { out, gh, dispatchRestart, abandonStaleRun } = await run(snapshot());
    expect(out.errors).toEqual([]); expect(out.incomplete).toBe(false);
    expect(out.act).toMatchObject([{ action: 'restart-red-team', expectedHead: HEAD }]);
    expect(dispatchRestart).toHaveBeenCalledOnce(); expect(abandonStaleRun).toHaveBeenCalledOnce(); expect(gh).not.toHaveBeenCalled();
  });
  it.each(required)('sweep-envelope-required-invalid-refuses missing-%s', async field => {
    const raw = snapshot(); delete raw[field];
    const result = await run(raw); refused(result, field);
    expect(result.out.errors).toEqual([`sweep: snapshot unreadable (${field}: missing)`]);
  });
  it.each(required.flatMap(field => [undefined, null].map(value => [field, value])))
    ('sweep-envelope-required-invalid-refuses supplied %s=%s', async (field, value) => {
      const result = await run({ ...snapshot(), [field]: value });
      refused(result, field === 'prs' ? 'pr list unreadable' : field);
    });
  it.each([
    ['prs', {}], ['prs', Array(1)], ['prs', [{ ...snapshot().prs[0], body: null }]],
    ['now', 'today'], ['now', NaN], ['now', Infinity], ['now', 8.64e15 + 1],
    ['unreadable', {}], ['unreadable', Array(1)], ['unreadable', [1]],
    ['liveJobs', {}], ['liveJobs', Array(1)], ['liveJobs', [{ repo: REPO, pr: 11, source: 'fixture' }]],
    ['drainSkips', {}], ['drainSkips', Array(1)], ['drainSkips', [{ repo: REPO, num: 11, reason: '' }]],
  ])('sweep-envelope-required-invalid-refuses invalid %s=%j', async (field, value) => {
    const result = await run({ ...snapshot(), [field]: value });
    refused(result, field === 'prs' ? 'unreadable' : field);
  });
  it.each(optional.flatMap(field => [undefined, null].map(value => [field, value])))
    ('sweep-envelope-optional-preservation rejects supplied %s=%s', async (field, value) => {
      refused(await run({ ...snapshot(), [field]: value }), field);
    });
  it.each([
    ['repos', {}], ['repos', Array(1)], ...['', 1, 'o/n/extra', 'o/.', 'o/..', 'o/n?x=1', 'a_b/n', '.owner/n', '-o/n', 'a-/n', `o/${'n'.repeat(199)}`].map(v => ['repos', [v]]),
    ...[0, -1, NaN, '30'].map(v => ['stalledAfterMinutes', v]),
    ...['', 'x'.repeat(257), 1].map(v => ['stalledAfterSource', v]),
    ...[1, [], { unknown: true }, Object.create({ cardReadable: () => true }), { cardReadable: undefined }, { cardReadable: false }].map(v => ['holdOptions', v]),
    ...[{}, [], 'yes', 1, true].map(v => ['standDownLapse', v]),
  ])('sweep-envelope-optional-preservation rejects invalid %s=%j', async (field, value) => {
    refused(await run({ ...snapshot(), [field]: value }), field);
  });
  it('sweep-envelope-optional-preservation keeps absent defaults and copies supplied options', () => {
    const raw = snapshot(); for (const field of optional) delete raw[field];
    const absent = sweepModule.readSweepSnapshot(raw);
    expect(absent.fatal).toBeNull(); expect(absent.env.repos).toEqual([]);
    expect(assessPrSweep({ ...absent.env, prs: absent.rows }).stalledAfterMinutes).toBe(45);
    for (const field of optional.filter(f => f !== 'repos')) expect(Object.hasOwn(absent.env, field)).toBe(false);
    const explicit = sweepModule.readSweepSnapshot({ ...raw, repos: [] }); expect(explicit).toEqual(absent);
    const cardReadable = vi.fn(() => true);
    for (const holdOptions of [{}, { cardReadable }, Object.assign(Object.create(null), { cardReadable })]) {
      const input = { ...raw, repos: ['o/n', 'o/.github', 'a-b/repo_name', `o/${'n'.repeat(198)}`],
        stalledAfterMinutes: 30, stalledAfterSource: 'fixture', holdOptions, standDownLapse: 'on' };
      const accepted = sweepModule.readSweepSnapshot(input);
      expect(accepted.fatal).toBeNull(); expect(accepted.errors).toEqual([]);
      expect(accepted.env).toMatchObject({ repos: input.repos, stalledAfterMinutes: 30, stalledAfterSource: 'fixture', standDownLapse: 'on' });
      expect(accepted.env.repos).not.toBe(input.repos); expect(accepted.env.holdOptions).not.toBe(holdOptions);
      expect(accepted.env.holdOptions.cardReadable).toBe(holdOptions.cardReadable);
    }
    expect(sweepModule.readSweepSnapshot({ ...raw, standDownLapse: 'off' }).env.standDownLapse).toBe('off');
    expect(cardReadable).not.toHaveBeenCalled();
  });
  it('sweep-options-hostile-keys refuses without invoking getters', async () => {
    const getter = vi.fn(() => () => true);
    const revoked = Proxy.revocable({}, {}); revoked.revoke();
    const hostile = [
      revoked.proxy, new Proxy({}, { getPrototypeOf: getter }),
      { [Symbol('data')]: true },
      Object.defineProperty({}, Symbol('accessor'), { get: getter }),
      Object.defineProperty({}, 'cardReadable', { get: getter }),
      Object.defineProperty({}, 'unknown', { get: getter }),
    ];
    for (const holdOptions of hostile) refused(await run({ ...snapshot(), holdOptions }), 'holdOptions');
    expect(getter).not.toHaveBeenCalled();
  });
  it('sweep-envelope-field-table-pinned refuses nonplain envelopes and known accessors', async () => {
    const fields = sweepModule.SWEEP_ENVELOPE_FIELDS;
    expect(fields).toBeDefined(); expect(Object.isFrozen(fields)).toBe(true);
    expect(Object.keys(fields).filter(k => fields[k].required).sort()).toEqual([...required].sort());
    expect(Object.keys(fields).filter(k => !fields[k].required).sort()).toEqual([...optional].sort());
    for (const entry of Object.values(fields)) expect(Object.isFrozen(entry)).toBe(true);
    const getter = vi.fn(() => []);
    for (const field of [...required, ...optional]) {
      refused(await run(Object.defineProperty(snapshot(), field, { get: getter })), field);
    }
    for (const raw of [null, 'bad', [], Object.assign(Object.create({ inherited: true }), snapshot())]) {
      refused(await run(raw), 'snapshot unreadable');
    }
    expect(getter).not.toHaveBeenCalled();
    const accepted = sweepModule.readSweepSnapshot(Object.defineProperty({ ...snapshot(), extra: 'discard me' }, 'unknownGetter', { get: getter }));
    expect(accepted.fatal).toBeNull(); expect(Object.hasOwn(accepted.env, 'extra')).toBe(false);
    expect(Object.hasOwn(accepted.env, 'unknownGetter')).toBe(false); expect(getter).not.toHaveBeenCalled();
    expect(sweepModule.readSweepSnapshot(Object.assign(Object.create(null), snapshot())).fatal).toBeNull();
  });
});
