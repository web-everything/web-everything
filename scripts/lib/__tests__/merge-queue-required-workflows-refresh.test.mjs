// @vitest-environment node
// required-workflows refusal (ruleset 24930207).
import { gqlAccount } from './helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as q from '../merge-queue-enqueue.mjs';
import { createDrainMergeStrategy } from '../drain-merge-strategy.mjs';
import { resolveMergeDeliveryPolicy } from '../merge-delivery-policy.mjs';
import { loadMergeQueueSettings } from '../merge-queue-hook.mjs';
import { validateQueueSettings } from '../merge-queue.mjs';
import * as settingsFiles from '../settings-files.mjs';
import { redTeamMarker } from '../red-team-gate.mjs';
const HEAD = 'a'.repeat(40), NEXT = 'b'.repeat(40), KEY = 'owner/repo#42';
const LIVE = `gh: Pull request Required workflows 'CI, CI, Merge gate, Merge gate, Soak replay gate, Soak replay gate' are not satisfied Required status check "merge-gate" is expected.`;
function execFor(graphql = false) {
  return (cmd, args) => {
    if (cmd === 'git') return args[0] === 'diff' ? 'src/a.js\0' : '';
    // RL A0: enqueue needs head-bound red-team proof; serve a trusted policy-clear for PR 42 on HEAD.
    if (args[0] === 'api' && args.includes('--slurp')) return JSON.stringify([[{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `${redTeamMarker(42, HEAD)}\nRed team not required on this head: card-only diff.` }]]);
    if (args[1] === 'comment') return '';
    // Pass live admission so the strategy reaches the required-workflows refusal under test.
    if (args[1] === 'view') return JSON.stringify({ id: 'PR_ID', headRefOid: HEAD, baseRefName: 'main', labels: ['ready-to-merge'] });
    if (args[1] === 'graphql') {
      if (graphql) return JSON.stringify({ errors: [{ message: LIVE, type: 'UNPROCESSABLE', code: 'RULESET' }] });
      throw Object.assign(new Error('gh failed'), { stderr: LIVE });
    }
    throw new Error(`unexpected ${cmd} ${args}`);
  };
}
function temporary(fn) { const dir = mkdtempSync(join(tmpdir(), 'required-workflows-')); try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } }
describe('required-workflows refusal (ruleset 24930207)', () => {
  it('classifies only the GitHub message shape', () => {
    for (const s of [LIVE, "Required workflow 'CI' is not satisfied"]) expect(q.isRequiredWorkflowsUnsatisfiedError(s)).toBe(true);
    for (const s of ['already in the merge queue', 'Required status check "test" is expected', 'random required workflows', '']) expect(q.isRequiredWorkflowsUnsatisfiedError(s)).toBe(false);
  });
  it.each([false, true])('classifies enqueue failures (GraphQL=%s)', (graphql) => {
    const out = q.enqueuePr({ repo: 'owner/repo', num: 42, headSha: HEAD, cwd: '/clone', exec: execFor(graphql) });
    expect(out).toMatchObject({ ok: false, reason: 'required-workflows-unsatisfied', error: LIVE });
    if (graphql) expect(out).toMatchObject({ type: 'UNPROCESSABLE', code: 'RULESET' });
  });
  it('strategy preserves its diagnostic, code and pinned head', () => {
    const s = createDrainMergeStrategy({
      localSlug: 'owner/repo', isLocalRepo: () => true, exec: execFor(),
      readRedTeamEvidence: () => ({ loopPayload: null, inFlight: false, recorded: false }),
      batching: { gate: () => ({ admit: true }) },
      readFile: () => '{"pending":[],"followedUp":[]}', statePath: '/unused', writeState: () => {}, log: { write() {} },
      resolved: { policy: resolveMergeDeliveryPolicy({ tool: { strategy: 'github-merge-queue' } }), note: null },
    });
    try { s.enqueue({ num: 42 }, HEAD, { comments: [] }); expect.fail('must throw'); }
    catch (e) { expect(e.code).toBe('required-workflows-unsatisfied'); expect(e.headSha).toBe(HEAD); expect(e.message).toBe(`github-merge-queue enqueue FAILED (${LIVE}) — NOT merged directly; retried next pass`); }
  });
  it('marks the candidate when the refusal is the "merge-gate is expected" shape, so recovery can route it to the verified path', () => {
    const GATE = `gh: Pull request Required workflows 'Merge gate' failed Required status check "merge-gate" is expected.`;
    const exec = (cmd, args) => {
      if (args[1] === 'graphql') throw Object.assign(new Error('gh failed'), { stderr: GATE });
      return execFor()(cmd, args);
    };
    const s = createDrainMergeStrategy({
      localSlug: 'owner/repo', isLocalRepo: () => true, exec,
      readRedTeamEvidence: () => ({ loopPayload: null, inFlight: false, recorded: false }),
      batching: { gate: () => ({ admit: true }) },
      readFile: () => '{"pending":[],"followedUp":[]}', statePath: '/unused', writeState: () => {}, log: { write() {} },
      resolved: { policy: resolveMergeDeliveryPolicy({ tool: { strategy: 'github-merge-queue' } }), note: null },
    });
    const c = { num: 42 };
    try { s.enqueue(c, HEAD, { comments: [] }); expect.fail('must throw'); }
    catch (e) { expect(e.code).toBe('required-workflows-unsatisfied'); expect(c.mergeGateExpected).toBe(true); }
  });
  it('decides off, fresh, already refreshed and repeated refusal', () => {
    const base = { key: KEY, headSha: HEAD, state: {}, setting: 'on' };
    expect(q.decideRequiredWorkflowsRefresh({ ...base, setting: 'off' }).action).toBe('off');
    expect(q.decideRequiredWorkflowsRefresh(base).action).toBe('refresh');
    const state = { [KEY]: { fromHead: HEAD, newHead: NEXT } };
    expect(q.decideRequiredWorkflowsRefresh({ ...base, state })).toMatchObject({ action: 'skip', reason: expect.stringContaining(HEAD.slice(0, 9)) });
    expect(q.decideRequiredWorkflowsRefresh({ ...base, state, headSha: NEXT })).toMatchObject({ action: 'skip', reason: expect.stringMatching(/person/) });
  });
  const setting = (value) => ({ mergeQueue: { refreshOnUnsatisfiedWorkflows: value } });
  const envSetting = (value) => ({ WE_MERGE_QUEUE_REFRESH_ON_UNSATISFIED_WORKFLOWS: value });
  it.each([
    [envSetting('off'), setting('on'), setting('on'), 'off', 'env'],
    [{}, setting('off'), setting('on'), 'off', 'settings'],
    [{}, {}, setting('off'), 'off', 'platform'],
    [{}, {}, {}, 'on', 'standard'],
  ])('resolves env > settings > platform > standard (%s, %s, %s)', (env, settings, platform, value, source) => {
    expect(q.resolveRefreshOnUnsatisfiedWorkflows({ env, settings, platform })).toEqual({ value, source, invalid: [] });
    expect(q.REFRESH_ON_UNSATISFIED_WORKFLOWS_DEFAULT).toBe('on');
  });
  it.each([
    [envSetting('invalid'), setting('off'), setting('on'), 'off', 'settings', ['env']],
    [{}, setting('invalid'), setting('off'), 'off', 'platform', ['settings']],
    [{}, {}, setting('invalid'), 'on', 'standard', ['platform']],
    [envSetting('invalid'), setting('invalid'), setting('invalid'), 'on', 'standard', ['env', 'settings', 'platform']],
  ])('reports invalid layers and falls through (%s, %s, %s)', (env, settings, platform, value, source, layers) => {
    const out = q.resolveRefreshOnUnsatisfiedWorkflows({ env, settings, platform });
    expect(out).toMatchObject({ value, source });
    expect(out.invalid).toEqual(layers.map((layer) => `${layer}: mergeQueue.refreshOnUnsatisfiedWorkflows="invalid" (expected on|off)`));
  });
  it.each([null, false, 0, '', 'ON', ' off ', [], {}])('rejects non-on/off values: %j', (value) => {
    const out = q.resolveRefreshOnUnsatisfiedWorkflows({ env: {}, settings: setting(value), platform: setting('off') });
    expect(out).toMatchObject({ value: 'off', source: 'platform' });
    expect(out.invalid).toHaveLength(1);
    expect(out.invalid[0]).toContain('settings: mergeQueue.refreshOnUnsatisfiedWorkflows=');
  });
  it('resolves independently of unrelated invalid queue settings and ignores the retired knob', () => {
    expect(q.resolveRefreshOnUnsatisfiedWorkflows({
      env: { WE_DRAIN_REQUIRED_WORKFLOWS_REFRESH: 'off' },
      settings: { requiredWorkflowsRefresh: 'off', mergeQueue: { batchSize: 999, refreshOnUnsatisfiedWorkflows: 'on' } },
      platform: setting('off'),
    })).toEqual({ value: 'on', source: 'settings', invalid: [] });
  });
  it('reads declared settings outside tests', () => {
    const reader = vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: setting('off'), errors: [] });
    try {
      expect(q.resolveRefreshOnUnsatisfiedWorkflows({ env: {}, platform: {} })).toEqual({ value: 'off', source: 'settings', invalid: [] });
      expect(reader).toHaveBeenCalledOnce();
    } finally { reader.mockRestore(); }
  });
  it.each(['VITEST', 'WE_UNDER_TEST'])('isolates repo settings under %s unless an explicit file is given', (flag) => temporary((dir) => {
    const reader = vi.spyOn(settingsFiles, 'readDeclaredSettings').mockImplementation(() => { throw new Error('must not read live settings'); });
    try {
      const env = { [flag]: '1' };
      expect(q.resolveRefreshOnUnsatisfiedWorkflows({ env, platform: setting('off') })).toEqual({ value: 'off', source: 'platform', invalid: [] });
      const file = join(dir, 'settings.json');
      writeFileSync(file, JSON.stringify(setting('on')));
      expect(q.resolveRefreshOnUnsatisfiedWorkflows({ env: { ...env, WE_MERGE_QUEUE_SETTINGS_FILE: ` ${file} ` }, platform: setting('off') }))
        .toEqual({ value: 'on', source: 'settings', invalid: [] });
      expect(reader).not.toHaveBeenCalled();
    } finally { reader.mockRestore(); }
  }));
  it('falls through a malformed explicit settings file to platform', () => temporary((dir) => {
    const file = join(dir, 'settings.json');
    writeFileSync(file, 'invalid JSON');
    const out = q.resolveRefreshOnUnsatisfiedWorkflows({ env: { WE_UNDER_TEST: '1', WE_MERGE_QUEUE_SETTINGS_FILE: file }, platform: setting('off') });
    expect(out).toMatchObject({ value: 'off', source: 'platform', invalid: [expect.stringContaining('settings:')] });
  }));
  it('declares and documents the real repo setting without comment collisions or queue validation errors', () => {
    const file = JSON.parse(readFileSync(new URL('../../settings/merge-queue.json', import.meta.url), 'utf8'));
    expect(file.mergeQueue.refreshOnUnsatisfiedWorkflows).toBe('on');
    expect(file.$comment).toContain('mergeQueue.refreshOnUnsatisfiedWorkflows');
    expect(file.$comment).toContain('WE_MERGE_QUEUE_REFRESH_ON_UNSATISFIED_WORKFLOWS');
    expect(loadMergeQueueSettings({ file, env: {} }).errors).toEqual([]);
    expect(validateQueueSettings(file.mergeQueue)).toEqual({ ok: true, errors: [] });
    const merged = settingsFiles.mergeSettingsLayers([
      { source: 'other.json', data: { $comment: 'Another setting description' } },
      { source: 'merge-queue.json', data: file },
    ]);
    expect(merged.duplicates).toEqual([]);
    expect(loadMergeQueueSettings({ file: merged.settings, env: {} }).errors).toEqual([]);
  });
  it('reads tolerantly and atomically bounds state to the newest 500 entries', () => temporary((dir) => {
    const path = q.requiredWorkflowsRefreshStatePath({ WE_COORDINATION_ROOT: dir });
    expect(path).toBe(join(dir, 'drain-required-workflows-refresh.json'));
    expect(q.readRequiredWorkflowsRefreshState(path)).toEqual({});
    writeFileSync(path, 'bad'); expect(q.readRequiredWorkflowsRefreshState(path)).toEqual({});
    const state = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, { at: new Date(i * 1000).toISOString() }]));
    writeFileSync(path, JSON.stringify(state));
    q.recordRequiredWorkflowsRefresh(path, KEY, { fromHead: HEAD, newHead: NEXT, action: 'rebased', at: new Date(600000).toISOString() });
    const out = q.readRequiredWorkflowsRefreshState(path);
    expect(Object.keys(out)).toHaveLength(500); expect(out.k0).toBeUndefined(); expect(out[KEY].newHead).toBe(NEXT);
    expect(readdirSync(dir)).toEqual(['drain-required-workflows-refresh.json']);
  }));
  it('refreshes once, restamps the new head, and stops both old-head and new-head loops', async () => {
    let state = {}; const record = vi.fn((_path, key, entry) => { state[key] = entry; });
    const refreshStalePr = vi.fn(async () => ({ ok: true, action: 'rebased', newCommit: NEXT }));
    const restampAcceptance = vi.fn(() => ({ ok: true }));
    const opts = { c: { num: 42, repo: 'owner/repo', headRef: 'lane/test' }, key: KEY, headSha: HEAD, setting: 'on', statePath: '/unused', cloneDir: '/clone', cwd: undefined, tag: '#', readState: () => state, record, refreshStalePr, needsAcceptanceRestamp: () => true, restampAcceptance };
    const first = await q.handleRequiredWorkflowsRefusal(opts);
    expect(first).toMatchObject({ handled: true, reason: expect.stringContaining(`refresh rebased ${NEXT.slice(0, 9)}`) });
    expect(refreshStalePr).toHaveBeenCalledWith({ laneRef: 'lane/test', root: '/clone', repo: 'owner/repo', runId: null, expectedHead: HEAD });
    expect(restampAcceptance).toHaveBeenCalledWith({ pr: 42, repo: 'owner/repo', newHead: NEXT, cwd: undefined });
    expect(record).toHaveBeenCalledTimes(1);
    expect((await q.handleRequiredWorkflowsRefusal(opts)).line).toContain('⏸');
    expect((await q.handleRequiredWorkflowsRefusal({ ...opts, headSha: NEXT })).reason).toContain('person');
    expect(refreshStalePr).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('does not record a failed refresh (throws=%s)', async (throws) => {
    const record = vi.fn();
    const out = await q.handleRequiredWorkflowsRefusal({ c: { num: 42 }, key: KEY, headSha: HEAD, setting: 'on', statePath: '/unused', cloneDir: '/clone', readState: () => ({}), record, refreshStalePr: async () => { if (throws) throw new Error('no run'); return { ok: false, action: 'current-no-run', error: 'no run' }; } });
    expect(out.reason).toContain('refresh FAILED: no run'); expect(record).not.toHaveBeenCalled();
  });
  it('reports restamp failures in both JSON reason and the existing warning without losing the refresh record', async () => {
    const record = vi.fn(), warn = vi.fn();
    const out = await q.handleRequiredWorkflowsRefusal({ c: { num: 42 }, key: KEY, headSha: HEAD, setting: 'on', statePath: '/unused', cloneDir: '/clone', readState: () => ({}), record, warn,
      refreshStalePr: async () => ({ ok: true, action: 'rebased', newCommit: NEXT }), needsAcceptanceRestamp: () => true, restampAcceptance: () => ({ ok: false, reason: 'hold' }) });
    expect(record).toHaveBeenCalledWith('/unused', KEY, expect.objectContaining({ fromHead: HEAD, newHead: NEXT, action: 'rebased' }));
    expect(out.reason).toContain('acceptance re-stamp failed: hold');
    expect(warn).toHaveBeenCalledWith('  ⚠ #42 acceptance re-stamp failed (hold) — it may re-park');
  });
  it('collects refusals synchronously after already-merged recovery and recovers after the cascade', () => {
    const cli = readFileSync(new URL('../../merge-ai-prs.mjs', import.meta.url), 'utf8');
    const start = cli.indexOf('if (e?.code && e.code === REQUIRED_WORKFLOWS_UNSATISFIED)');
    const block = cli.slice(start, cli.indexOf('// #xngv3vn — a REAL merge failure', start));
    expect(cli.lastIndexOf('if (isPrAlreadyMerged(c.repo, c.num))', start)).toBeGreaterThan(cli.lastIndexOf('} catch (e)', start));
    expect(start).toBeGreaterThan(-1);
    expect(cli).toContain('const requiredWorkflowsRefusals = [];');
    expect(block).toContain('requiredWorkflowsRefusals.push({ c, headSha: e.headSha || c.headSha, detail })');
    expect(block).not.toMatch(/\bawait\b/);
    expect(block).not.toContain('handleRequiredWorkflowsRefusal');
    expect(block).toContain("c.decision = 'skip'"); expect(block).toContain('continue;');
    expect(block).not.toContain('failedMerges.push');
    expect(block).toContain("if (cc) cc.decision = 'skip'");
    const postStart = cli.indexOf('if (requiredWorkflowsRefusals.length)', start);
    expect(postStart).toBeGreaterThan(cli.indexOf('if (!progressed) break;', start));
    const postLoop = cli.slice(postStart, cli.indexOf('if (deferred.length && !AS_JSON)', postStart));
    expect(postLoop).toContain('const requiredWorkflowsRefresh = resolveRefreshOnUnsatisfiedWorkflows()');
    expect(postLoop).toContain('for (const { c, headSha, detail } of requiredWorkflowsRefusals)');
    expect(postLoop).toContain('await handleRequiredWorkflowsRefusal');
    expect(postLoop).toContain('setting: requiredWorkflowsRefresh');
    expect(postLoop).toContain('  merge-queue: refreshOnUnsatisfiedWorkflows=${requiredWorkflowsRefresh.value} (${requiredWorkflowsRefresh.source})');
    expect(postLoop).toContain(' · ignored invalid: ${requiredWorkflowsRefresh.invalid.join');
    expect(cli).not.toContain('mergeStrategy.requiredWorkflowsRefresh');
    const handled = postLoop.slice(postLoop.indexOf('if (recovery.handled)'), postLoop.indexOf('} else {'));
    expect(handled).toContain('revalidationAborted.push({ num: c.num, repo: c.repo, reason: recovery.reason })');
    expect(handled).toContain('recovery.line');
    expect(handled).not.toContain('failedMerges.push');
    const unhandled = postLoop.slice(postLoop.indexOf('} else {'));
    expect(unhandled).toContain('failedMerges.push({ num: c.num, repo: c.repo, detail, headSha: c.headSha ?? null })');
    expect(unhandled).toContain('merge failed: ${detail}');
    expect(unhandled).not.toContain('revalidationAborted.push');
  });
  it('off never refreshes', async () => {
    const refreshStalePr = vi.fn();
    expect(await q.handleRequiredWorkflowsRefusal({ setting: 'off', refreshStalePr, readState: () => ({}) })).toMatchObject({ handled: false });
    expect(refreshStalePr).not.toHaveBeenCalled();
  });
});
