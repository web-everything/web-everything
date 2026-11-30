import { describe, it, expect, vi, afterEach } from 'vitest';
import { getCurrentTest } from '@vitest/runner';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import * as wedge from '../wedge-producer.mjs';
import { PreStartDispatchRefusalError } from '../main-staleness.mjs';
import { cloneKey } from '../daemon-overlays.mjs';

const HEAD = 'a'.repeat(40), TARGET = 'b'.repeat(40), KEY = 'c'.repeat(16), BOOT = 'd'.repeat(32);
const AT = '1970-01-01T00:00:00.000Z';
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
function fixture(overrides = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), 'wedge-')); roots.push(root);
  const directory = join(root, 'wedge-input'); fs.mkdirSync(directory);
  const f = { root, directory, path: join(directory, 'review.json'), state: { adopted: { head: HEAD, at: AT }, building: null },
    clock: 100, phase: null, seen: [], heartbeat: null, probe: () => true, start: 2, log: { error: vi.fn() } };
  f.options = { root, directory, cloneKey: KEY, bootId: BOOT, readHead: () => HEAD, readState: () => f.state,
    now: () => f.clock++, host: 'fixture-host', readHeartbeat: () => f.heartbeat,
    probe: pid => f.probe(pid), startTimeOf: () => f.start, log: f.log,
    fault: phase => { f.seen.push(phase); if (phase === f.phase) throw Error('injected recorder fault'); }, ...overrides };
  f.producer = wedge.createWedgeProducer(f.options);
  f.snapshot = () => JSON.parse(fs.readFileSync(f.path, 'utf8'));
  f.exists = () => fs.existsSync(f.path);
  f.dispatch = vi.fn(() => ({ jobPid: 12 }));
  f.tick = (dispatch = f.dispatch, result = { repos: [] }) => {
    f.producer.begin();
    if (dispatch) { try { f.producer.dispatch(dispatch, {}); } catch { /* daemon catches dispatch failures */ } }
    f.producer.stage(result); f.producer.commit();
  };
  f.lease = () => {
    const lease = { token: '123-abcdef12', pid: 23, host: 'fixture-host', startedAt: AT, target: TARGET };
    f.state.building = lease; f.heartbeat = { token: lease.token, pid: lease.pid, host: lease.host, startedAt: AT, at: '1970-01-01T00:00:00.010Z' };
    return lease;
  };
  return f;
}
const typed = reason => new PreStartDispatchRefusalError('refused', reason);
const fail = code => { throw Object.assign(new Error('probe failed'), { code }); };

describe('wedge producer frozen contract', () => {
  it.each([
    ['started_on_job_pid', { jobPid: 12 }, 'started'],
    ['started_on_agent_id', { agentId: 'agent' }, 'started'],
    ['invalid_job_pid_is_other', { jobPid: -1, agentId: ' ' }, 'other'],
    ['skipped_is_other', { skipped: 'live-job', jobPid: 12 }, 'other'],
    ['refused_is_other', { refused: true, agentId: 'agent' }, 'other'],
  ])('%s', (_name, result, field) => {
    const f = fixture(); f.tick(() => result);
    const t = f.snapshot().ticks[0];
    expect(t.eligible).toBe(1); expect(t.started).toBe(field === 'started' ? 1 : 0);
    expect(t.refused.other).toBe(field === 'other' ? 1 : 0);
  });
  it.each([0, -1, 1.5, NaN, Infinity, '3', null])('invalid_job_pid_variants_are_other (%s)', jobPid => {
    const f = fixture(); f.tick(() => ({ jobPid })); expect(f.snapshot().ticks[0]).toMatchObject({ started: 0, refused: { other: 1 } });
  });
  it.each([null, undefined, true, 'started', [], {}])('unidentified_returns_are_other (%j)', result => {
    const f = fixture(); f.tick(() => result); expect(f.snapshot().ticks[0]).toMatchObject({ started: 0, refused: { other: 1 } });
  });
  it.each([
    ['clone_stale_structured', typed('clone_stale'), 'clone_stale'],
    ['clone_reexec_structured', typed('clone_reexec_required'), 'clone_reexec_required'],
    ['marker_text_without_reason_is_other', Error('STALE code from this checkout'), 'other'],
    ['wrong_class_with_clone_reason_is_other', Object.assign(Error('wrong class'), { cloneReason: 'clone_stale' }), 'other'],
    ['unclassified_throw_is_other', Error('dispatch failed'), 'other'],
    ['unknown_structured_reason_is_other', typed('unknown'), 'other'],
  ])('%s', (_name, error, field) => {
    const f = fixture(); f.tick(() => { throw error; });
    expect(f.snapshot().ticks[0].refused[field]).toBe(1);
  });
  it('rethrows_identical_error', () => {
    const f = fixture(), error = typed('clone_stale'); f.producer.begin(); let caught;
    try { f.producer.dispatch(() => { throw error; }, {}); } catch (e) { caught = e; }
    expect(caught).toBe(error); f.producer.stage({ repos: [] }); f.producer.commit();
    expect(f.snapshot().ticks[0].refused.clone_stale).toBe(1);
  });
  it('returns_identical_result', () => {
    const f = fixture(), result = { jobPid: 1 }, args = {};
    const dispatch = vi.fn(() => result); f.producer.begin();
    expect(f.producer.dispatch(dispatch, args)).toBe(result);
    expect(dispatch).toHaveBeenCalledTimes(1); expect(dispatch).toHaveBeenCalledWith(args);
  });
  it.each([
    ['fault_before_dispatch_drops_tick', 'before_dispatch', false],
    ['fault_after_success_drops_tick', 'after_success', false],
    ['fault_after_refusal_drops_tick', 'after_refusal', true],
  ])('%s', (_name, phase, refused) => {
    const f = fixture(); f.phase = phase;
    const result = { jobPid: 1 }, error = typed('clone_stale');
    const dispatch = vi.fn(() => { if (refused) throw error; return result; });
    f.producer.begin();
    if (refused) { let caught; try { f.producer.dispatch(dispatch, {}); } catch (e) { caught = e; } expect(caught).toBe(error); }
    else expect(f.producer.dispatch(dispatch, {})).toBe(result);
    f.producer.stage({ repos: [] }); expect(() => f.producer.commit()).not.toThrow();
    expect(dispatch).toHaveBeenCalledTimes(1); expect(f.exists()).toBe(false);
  });
  it('fault_during_publish_keeps_tick', () => {
    const f = fixture(); f.phase = 'publish'; f.tick(); expect(f.dispatch).toHaveBeenCalledTimes(1); expect(f.exists()).toBe(false);
    f.phase = null; f.tick(); expect(f.snapshot().ticks.map(t => t.seq)).toEqual([1, 2]);
  });
  it('fault_during_log_keeps_tick', () => {
    let failWrite = true;
    const f = fixture({ io: { writeFileSync: (...args) => { if (failWrite) throw Error('disk'); return fs.writeFileSync(...args); } } });
    f.phase = 'log'; f.tick(); expect(f.seen).toContain('log'); expect(f.dispatch).toHaveBeenCalledTimes(1);
    failWrite = false; f.phase = null; f.tick(); expect(f.snapshot().ticks.map(t => t.seq)).toEqual([1, 2]);
  });
  it('nothing_published_before_commit', () => {
    const f = fixture(); f.producer.begin(); f.producer.dispatch(f.dispatch, {}); f.producer.stage({ repos: [] });
    expect(f.exists()).toBe(false); f.producer.commit(); expect(f.exists()).toBe(true);
  });
  it.each(['rejection_after_run_review_drops_once', 'on_tick_throw_drops_once', 'skipped_iteration_one_gap', 'double_settle_no_double_seq'])('%s', () => {
    const f = fixture(); f.producer.begin(); f.producer.stage({ repos: [] }); f.producer.gap(); f.producer.gap(); f.producer.commit();
    expect(f.exists()).toBe(false); f.tick(); expect(f.snapshot().ticks.map(t => t.seq)).toEqual([2]);
  });
  it.each([
    ['reconcile_failed_drops_tick', { repos: [], reconcileFailed: [{ error: 'discovery' }] }],
    ['repo_error_drops_tick', { repos: [{ error: 'discovery' }] }],
    ['lease_lost_drops_tick', { repos: [], failed: [{ error: 'dispatch lease lost' }] }],
    ['skipped_tick_is_not_staged', { skipped: true, repos: [] }],
  ])('%s', (_name, result) => { const f = fixture(); f.tick(undefined, result); expect(f.exists()).toBe(false); f.tick(); expect(f.snapshot().ticks[0].seq).toBe(2); });
  it('sum_invariant_holds', () => {
    const f = fixture(); f.producer.begin();
    f.producer.dispatch(() => ({ jobPid: 1 }), {}); f.producer.dispatch(() => ({ skipped: true }), {});
    try { f.producer.dispatch(() => { throw typed('clone_reexec_required'); }, {}); } catch { /* expected */ }
    f.producer.stage({ repos: [] }); f.producer.commit();
    expect(f.snapshot().ticks[0]).toMatchObject({ eligible: 3, started: 1, refused: { clone_stale: 0, clone_reexec_required: 1, other: 1 } });
  });
  it('zero_work_tick_recorded', () => { const f = fixture(); f.tick(null); expect(f.snapshot().ticks[0]).toMatchObject({ eligible: 0, started: 0 }); });
  it('window_caps_at_64', () => { const f = fixture(); Array.from({ length: 70 }, () => f.tick()); expect(f.snapshot().ticks.map(t => t.seq)).toEqual(Array.from({ length: 64 }, (_, i) => i + 7)); });
  it('counter_cap_10000_drops', () => {
    const f = fixture(); f.producer.begin(); Array.from({ length: 10001 }, () => f.producer.dispatch(f.dispatch, {}));
    f.producer.stage({ repos: [] }); f.producer.commit(); expect(f.exists()).toBe(false); expect(f.dispatch).toHaveBeenCalledTimes(10001);
  });
  it('unsettled_tick_drops_once', () => {
    const f = fixture(); f.producer.begin(); f.producer.begin(); f.producer.stage({ repos: [] }); f.producer.commit();
    expect(f.snapshot().ticks.map(t => t.seq)).toEqual([2]);
  });
  it('late_async_settlement_never_updates_next_tick', async () => {
    const f = fixture(); let resolve; f.producer.begin();
    const pending = f.producer.dispatch(() => new Promise(r => { resolve = r; }), {});
    f.producer.stage({ repos: [] }); f.producer.commit(); expect(f.exists()).toBe(false);
    f.producer.begin(); resolve({ jobPid: 9 }); await pending; f.producer.stage({ repos: [] }); f.producer.commit();
    expect(f.snapshot().ticks).toMatchObject([{ seq: 2, eligible: 0, started: 0 }]);
  });
  it('async_refusal_rethrows_identical_error', async () => {
    const f = fixture(), error = typed('clone_stale'); f.producer.begin();
    await expect(f.producer.dispatch(() => Promise.reject(error), {})).rejects.toBe(error);
    f.producer.stage({ repos: [] }); f.producer.commit(); expect(f.snapshot().ticks[0].refused.clone_stale).toBe(1);
  });

  it('generation_from_adopted_head_and_boot', () => { const f = fixture(); f.tick(); expect(f.snapshot().generation).toEqual({ adoptedHead: HEAD, adoptedAtMs: 0, bootId: BOOT }); });
  it('adopted_at_parsed_to_ms', () => {
    const f = fixture(); f.state.adopted.at = '1970-01-01T00:00:00.050Z'; f.producer = wedge.createWedgeProducer(f.options); f.tick();
    expect(f.snapshot().generation.adoptedAtMs).toBe(50);
  });
  it('boot_head_mismatch_inactive', () => { const f = fixture({ readHead: () => TARGET }); f.tick(); expect(f.producer.active).toBe(false); expect(f.exists()).toBe(false); });
  it.each([null, {}, { adopted: { head: HEAD, at: 'bad' } }])('boot_evidence_missing_or_corrupt_inactive (%j)', state => {
    const f = fixture({ readState: () => state }); f.tick(); expect(f.producer.active).toBe(false); expect(f.exists()).toBe(false);
  });
  it('adoption_change_stops_producing', () => {
    const f = fixture(); f.tick(); const before = fs.readFileSync(f.path, 'utf8');
    f.state.adopted = { head: TARGET, at: AT }; f.tick(); f.state.adopted = { head: HEAD, at: AT }; f.tick();
    expect(f.producer.active).toBe(false); expect(fs.readFileSync(f.path, 'utf8')).toBe(before);
  });
  it('boot_id_32_hex', () => { const f = fixture({ bootId: undefined }); f.tick(); expect(f.snapshot().generation.bootId).toMatch(/^[0-9a-f]{32}$/); });
  it('restart_changes_boot_id', () => {
    const f = fixture({ bootId: undefined }); f.tick(); const first = f.snapshot();
    f.producer = wedge.createWedgeProducer(f.options); f.tick(); expect(f.snapshot().generation.bootId).not.toBe(first.generation.bootId);
    expect(f.snapshot().ticks).toHaveLength(1);
  });
  it('clone_key_from_daemon_overlays', () => {
    const f = fixture({ cloneKey: undefined }); f.tick(); expect(f.snapshot().cloneKey).toBe(cloneKey(f.root));
  });

  it('no_lease_is_null', () => { const f = fixture(); f.tick(); expect(f.snapshot().ticks[0].rebuild).toBeNull(); });
  it('lease_maps_all_fields', () => {
    const f = fixture(); f.lease(); f.tick();
    expect(f.snapshot().ticks[0].rebuild).toEqual({ token: '123-abcdef12', pid: 23,
      hostId: createHash('sha256').update('fixture-host').digest('hex'), startedAtMs: 0, heartbeatAtMs: 10,
      processStartMs: 2, processAlive: true, adoptOnly: false, targetHead: TARGET });
  });
  it('target_maps_to_target_head', () => { const f = fixture(); f.lease(); f.tick(); expect(f.snapshot().ticks[0].rebuild.targetHead).toBe(TARGET); });
  it('adopt_only_absent_is_false', () => { const f = fixture(); f.lease(); f.tick(); expect(f.snapshot().ticks[0].rebuild.adoptOnly).toBe(false); });
  it('adopt_only_true_is_preserved', () => { const f = fixture(); f.lease().adoptOnly = true; f.tick(); expect(f.snapshot().ticks[0].rebuild.adoptOnly).toBe(true); });
  it('probe_esrch_dead', () => { const f = fixture(); f.lease(); f.probe = () => fail('ESRCH'); f.tick(); expect(f.snapshot().ticks[0].rebuild).toMatchObject({ processAlive: false, processStartMs: null }); });
  it('probe_eperm_alive', () => { const f = fixture(); f.lease(); f.probe = () => fail('EPERM'); f.tick(); expect(f.snapshot().ticks[0].rebuild).toMatchObject({ processAlive: true, processStartMs: 2 }); });
  it('probe_unexpected_error_drops', () => { const f = fixture(); f.lease(); f.probe = () => fail('EIO'); f.tick(); expect(f.exists()).toBe(false); });
  it('start_time_unreadable_drops', () => { const f = fixture(); f.lease(); f.start = null; f.tick(); expect(f.exists()).toBe(false); });
  it('pid_reuse_reported_raw', () => { const f = fixture(); f.lease(); f.start = 90000; f.tick(); expect(f.snapshot().ticks[0].rebuild.processStartMs).toBe(90000); });
  it('remote_host_drops', () => { const f = fixture(); f.lease().host = 'remote'; f.heartbeat.host = 'remote'; f.tick(); expect(f.exists()).toBe(false); });
  it('missing_heartbeat_drops', () => { const f = fixture(); f.lease(); f.heartbeat = null; f.tick(); expect(f.exists()).toBe(false); });
  it('malformed_heartbeat_drops', () => { const f = fixture({ readHeartbeat: () => { throw Error('malformed'); } }); f.lease(); f.tick(); expect(f.exists()).toBe(false); });
  it.each(['token', 'pid', 'host', 'startedAt'])('heartbeat_identity_field_mismatch_drops (%s)', field => {
    const f = fixture(); f.lease(); f.heartbeat[field] = field === 'pid' ? 24 : 'mismatch'; f.tick(); expect(f.exists()).toBe(false);
  });
  it('unparseable_timestamp_drops', () => { const f = fixture(); f.lease(); f.heartbeat.at = 'invalid'; f.tick(); expect(f.exists()).toBe(false); });
  it('unreadable_state_drops', () => {
    const f = fixture(); f.producer = wedge.createWedgeProducer({ ...f.options, readState: () => { if (f.clock > 100) throw Error('read'); return f.state; } });
    f.tick(); expect(f.exists()).toBe(false);
  });

  it('inactive_without_input_dir_writes_nothing', () => { const f = fixture(); fs.rmSync(f.directory, { recursive: true }); f.tick(); expect(fs.existsSync(f.directory)).toBe(false); });
  it('dir_recreated_unobserved_clears_window', () => {
    let inode = 1; const f = fixture({ io: { lstatSync: () => ({ dev: 1, ino: inode, isDirectory: () => true, isSymbolicLink: () => false }) } });
    f.tick(); inode = 2; f.tick(); f.tick(); expect(f.snapshot().ticks.map(t => t.seq)).toEqual([3]);
  });
  it('dir_replaced_mid_tick_drops', () => {
    const f = fixture(); f.producer.begin(); f.producer.stage({ repos: [] }); fs.renameSync(f.directory, join(f.root, 'old')); fs.mkdirSync(f.directory);
    f.producer.commit(); expect(f.exists()).toBe(false); f.tick(); expect(f.snapshot().ticks.map(t => t.seq)).toEqual([2]);
  });
  it('dir_replaced_during_publish_unlinks_and_clears', () => {
    let inode = 1;
    const f = fixture({ io: { lstatSync: () => ({ dev: 1, ino: inode, isDirectory: () => true, isSymbolicLink: () => false }),
      renameSync: (...args) => { fs.renameSync(...args); inode = 2; } } });
    f.tick(); expect(f.exists()).toBe(false);
  });
  it('atomic_replace_fsync_order', () => {
    const calls = [];
    const f = fixture({ io: { writeFileSync: (...args) => { calls.push('write'); return fs.writeFileSync(...args); },
      fsyncSync: fd => { calls.push('fsync'); return fs.fsyncSync(fd); }, renameSync: (...args) => { calls.push('rename'); return fs.renameSync(...args); } } });
    f.tick(); expect(calls).toEqual(['write', 'fsync', 'rename', 'fsync']);
  });
  it('snapshot_under_1mib', () => { const f = fixture(); Array.from({ length: 70 }, () => f.tick()); expect(fs.statSync(f.path).size).toBeLessThanOrEqual(1048576); });
  it('write_failure_never_fails_tick', () => {
    const f = fixture({ io: { writeFileSync: () => { throw Error('disk'); } } }); expect(() => f.tick()).not.toThrow();
    f.tick(); expect(f.log.error).toHaveBeenCalledTimes(1); expect(f.dispatch).toHaveBeenCalledTimes(2);
  });
  it('schema_exact_keys', () => {
    const f = fixture(); f.tick(); const s = f.snapshot();
    expect(Object.keys(s)).toEqual(['version', 'daemon', 'cloneKey', 'generation', 'ticks']);
    expect(Object.keys(s.generation)).toEqual(['adoptedHead', 'adoptedAtMs', 'bootId']);
    expect(Object.keys(s.ticks[0])).toEqual(['seq', 'startMs', 'endMs', 'complete', 'eligible', 'started', 'refused', 'rebuild']);
    expect(Object.keys(s.ticks[0].refused)).toEqual(['clone_stale', 'clone_reexec_required', 'other']);
  });
  it('inspect_snapshot_ok_and_errors', () => {
    const f = fixture(); expect(wedge.inspectWedgeSnapshot(f.path)).toMatchObject({ ok: false, errors: ['unreadable'] });
    f.tick(); expect(wedge.inspectWedgeSnapshot(f.path)).toMatchObject({ ok: true, errors: [], seqMin: 1, seqMax: 1, bootId: BOOT, adoptedHead: HEAD });
    const s = f.snapshot(); s.ticks[0].eligible++; fs.writeFileSync(f.path, JSON.stringify(s));
    expect(wedge.inspectWedgeSnapshot(f.path).ok).toBe(false);
    fs.writeFileSync(f.path, 'x'.repeat(1048577)); expect(wedge.inspectWedgeSnapshot(f.path).ok).toBe(false);
  });
  it('activation_symlink_is_off', () => { const f = fixture(); fs.renameSync(f.directory, join(f.root, 'target')); fs.symlinkSync(join(f.root, 'target'), f.directory, 'dir'); f.tick(); expect(f.producer.active).toBe(false); expect(f.exists()).toBe(false); });
  it('consecutive_snapshots_overlap_byte_identically', () => {
    const f = fixture(); f.tick(); const first = f.snapshot(); f.tick(); expect(JSON.stringify(f.snapshot().ticks[0])).toBe(JSON.stringify(first.ticks[0]));
  });
  it('outer_skipped_iterations_each_consume_one_sequence', () => {
    const f = fixture(); f.producer.iteration(); f.producer.gap(); f.producer.gap(); f.producer.iteration(); f.producer.gap(); f.tick();
    expect(f.snapshot().ticks.map(t => t.seq)).toEqual([3]);
  });
  it('multiple_inner_passes_consume_one_outer_sequence', () => {
    const f = fixture(); f.producer.iteration(); f.producer.begin(); f.producer.stage({ repos: [] });
    f.producer.begin(); f.producer.stage({ repos: [] }); f.producer.commit();
    expect(f.exists()).toBe(false); f.producer.iteration(); f.tick();
    expect(f.snapshot().ticks.map(t => t.seq)).toEqual([2]);
  });
  it('prep_named_tests_and_exports_land_gate', () => {
    const prep = fs.readFileSync(new URL('./fixtures/wedge-producer-prep.md', import.meta.url), 'utf8');
    const section = prep.split('## Test plan')[1].split('- main-staleness.test.mjs:')[0];
    const promised = [...section.matchAll(/`([a-z][a-z0-9_]+)`/g)].map(m => m[1]);
    const flatten = tasks => tasks.flatMap(t => t.type === 'suite' ? flatten(t.tasks) : t.mode === 'run' ? [t.name.replace(/ \(.*$/, '')] : []);
    const registered = flatten(getCurrentTest().file.tasks);
    expect(promised.length).toBeGreaterThan(50);
    for (const name of promised) expect(registered, name).toContain(name);
    for (const match of prep.matchAll(/exports `([A-Za-z]+)\(/g)) expect(typeof wedge[match[1]]).toBe('function');
    expect(typeof wedge.createWedgeProducer).toBe('function');
    const acceptance = prep.split('## Acceptance')[1].split('## Test plan')[0];
    const stalenessNames = [...acceptance.matchAll(/`([a-z][a-z0-9_]+)`/g)].map(m => m[1]).filter(name => name.endsWith('_stale') || name.endsWith('_required'));
    expect(stalenessNames).toHaveLength(2);
    for (const name of stalenessNames) {
      const source = fs.readFileSync(new URL('./main-staleness.test.mjs', import.meta.url), 'utf8');
      expect(source).toContain(`it('${name}'`);
    }
  });
});
