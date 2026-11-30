import { describe, it, expect } from 'vitest';
import { createWedgeProducer } from '../wedge-producer.mjs';
import * as wedge from '../wedge-producer.mjs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PreStartDispatchRefusalError } from '../main-staleness.mjs';

const diskFixture = fn => {
  const stateRoot = fs.mkdtempSync(join(tmpdir(), 'wedge-snapshot-'));
  const dir = join(stateRoot, 'wedge-input');
  fs.mkdirSync(dir);
  let clock = 100, rebuild = { adopted: { head: 'a'.repeat(40) } };
  const options = { stateRoot, root: stateRoot, bootId: 'boot-1', now: () => clock++,
    log: { error() {} }, readRebuild: () => rebuild };
  const producer = createWedgeProducer(options);
  const snapshot = () => JSON.parse(fs.readFileSync(join(dir, 'review.json'), 'utf8'));
  const tick = (p = producer, result = { reviewsOwed: 0, repos: [] }) => { p.begin(); p.stage(result); p.commit(); };
  const cleanup = () => fs.rmSync(stateRoot, { recursive: true, force: true });
  try {
    const result = fn({ producer, snapshot, tick, options, dir, stateRoot, setRebuild: v => { rebuild = v; } });
    if (result && typeof result.then === 'function') return result.finally(cleanup);
    cleanup(); return result;
  } catch (error) { cleanup(); throw error; }
};

describe('wedge snapshot contract', () => {
  it('writes_v1_snapshot_and_inspects_bounds', () => diskFixture(({ tick, snapshot, dir }) => {
    tick();
    expect(snapshot()).toMatchObject({ v: 1, generation: { bootId: 'boot-1', adoptedHead: 'a'.repeat(40) },
      ticks: [{ seq: 1, startMs: 100, endMs: 101, eligible: 0, started: 0,
        refused: { clone_stale: 0, clone_reexec_required: 0, other: 0 } }] });
    expect(wedge.inspectWedgeSnapshot(join(dir, 'review.json'))).toMatchObject({ ok: true, ticks: 1 });
  }));
  it.each([
    ['started_on_job_pid', { jobPid: 3 }, 1], ['started_on_agent_id', { agentId: 'agent' }, 1],
    ['skipped_is_other', { skipped: 'cap' }, 0], ['refused_is_other', { refused: true }, 0],
    ['skipped_live_job_pid_is_other', { skipped: 'live-job', jobPid: 123 }, 0],
    ['refused_with_agent_id_is_other', { refused: true, agentId: 'existing' }, 0],
    ['empty_is_other', undefined, 0], ['invalid_pid_is_other', { jobPid: -1, agentId: ' ' }, 0],
  ])('%s', (_name, value, started) => diskFixture(({ producer, snapshot }) => {
    producer.begin(); expect(producer.dispatch(() => value, {})).toBe(value);
    producer.stage({ reviewsOwed: 1, repos: [] }); producer.commit();
    expect(snapshot().ticks[0]).toMatchObject({ eligible: 1, started, refused: { other: 1 - started } });
  }));
  it.each([
    ['stale_is_refused', new PreStartDispatchRefusalError('private text', 'clone_stale'), 'clone_stale'],
    ['reexec_is_refused', new PreStartDispatchRefusalError('private text', 'clone_reexec_required'), 'clone_reexec_required'],
    ['wrong_class_with_clone_reason_is_other', Object.assign(new Error('secret'), { cloneReason: 'clone_stale' }), 'other'],
    ['unknown_reason_is_other', new PreStartDispatchRefusalError('secret', 'unknown'), 'other'],
  ])('%s', (_name, error, bucket) => diskFixture(({ producer, snapshot }) => {
    producer.begin(); expect(() => producer.dispatch(() => { throw error; }, {})).toThrow(error);
    producer.stage({ reviewsOwed: 1, repos: [] }); producer.commit();
    expect(snapshot().ticks[0].refused[bucket]).toBe(1);
    expect(JSON.stringify(snapshot())).not.toMatch(/secret|private text/);
  }));
  it.each([
    ['reconcile_failed_drops_tick', { reconcileFailed: [{ error: 'read' }] }],
    ['repo_error_drops_tick', { repos: [{ error: 'read' }] }],
    ['lease_lost_drops_tick', { failed: [{ error: 'dispatch lease lost' }] }],
    ['skipped_result_drops_tick', { skipped: true }],
  ])('%s', (_name, fault) => diskFixture(({ tick, snapshot }) => {
    tick(undefined, { reviewsOwed: 0, repos: [], ...fault });
    expect(snapshot().ticks).toEqual([]); expect(snapshot().seq).toBe(1);
    tick(); expect(snapshot().ticks[0].seq).toBe(2);
  }));
  it('unsettled_tick_consumes_one_gap', () => diskFixture(({ producer, snapshot, tick }) => {
    producer.begin(); tick(); expect(snapshot().ticks.map(t => t.seq)).toEqual([2]);
  }));
  it('pending_dispatch_drops_tick_without_polluting_next', async () => {
    let settle;
    await diskFixture(({ producer, snapshot, tick }) => {
      producer.begin(); const pending = producer.dispatch(() => new Promise(r => { settle = r; }), {});
      producer.stage({ reviewsOwed: 1, repos: [] }); producer.commit(); tick();
      settle({ jobPid: 4 });
      expect(snapshot().ticks).toMatchObject([{ seq: 2, eligible: 0, started: 0 }]);
      return pending;
    });
  });
  it('window_is_64_ticks_and_overlaps', () => diskFixture(({ tick, snapshot }) => {
    Array.from({ length: 64 }, () => tick()); const previous = snapshot(); tick();
    expect(snapshot().ticks).toHaveLength(64);
    expect(snapshot().ticks.slice(0, 63)).toEqual(previous.ticks.slice(1));
  }));
  it('gap_window_expires_old_ticks', () => diskFixture(({ tick, producer, snapshot }) => {
    tick(); Array.from({ length: 64 }, () => producer.gap());
    expect(snapshot().seq).toBe(65); expect(snapshot().ticks).toEqual([]);
  }));
  it('generation_change_during_tick_drops_once', () => diskFixture(({ producer, setRebuild, snapshot }) => {
    producer.begin(); producer.stage({ reviewsOwed: 0, repos: [] });
    setRebuild({ adopted: { head: 'b'.repeat(40) } }); producer.commit();
    expect(snapshot()).toMatchObject({ seq: 1, ticks: [], generation: { adoptedHead: 'b'.repeat(40) } });
  }));
  it('generation_change_clears_window', () => diskFixture(({ tick, snapshot, setRebuild }) => {
    tick(); setRebuild({ adopted: { head: 'b'.repeat(40) } }); tick();
    expect(snapshot().generation.adoptedHead).toBe('b'.repeat(40)); expect(snapshot().ticks).toHaveLength(1);
  }));
  it('restart_has_new_boot_id', () => diskFixture(({ tick, snapshot, options }) => {
    tick(); tick(createWedgeProducer({ ...options, bootId: 'boot-2' }));
    expect(snapshot().generation.bootId).toBe('boot-2'); expect(snapshot().ticks).toHaveLength(1);
  }));
  it('rebuild_projection_is_bounded_and_fail_closed', () => diskFixture(({ tick, snapshot, setRebuild }) => {
    setRebuild({ adopted: { head: 'a'.repeat(40) }, held: { since: '2026-11-29', reason: 'secret'.repeat(10000) }, building: {} });
    tick(); expect(snapshot().ticks[0].rebuild).toMatchObject({ held: true, building: true });
    expect(JSON.stringify(snapshot())).not.toContain('secret');
    setRebuild(null); tick(); expect(snapshot().ticks).toEqual([]);
  }));
  it('off_period_clears_window_and_never_creates_directory', () => diskFixture(({ tick, snapshot, dir }) => {
    tick(); fs.rmSync(dir, { recursive: true }); tick(); expect(fs.existsSync(dir)).toBe(false);
    fs.mkdirSync(dir); tick(); expect(snapshot().ticks.map(t => t.seq)).toEqual([3]);
  }));
  it('off_does_not_read_rebuild', () => diskFixture(({ options, dir, tick }) => {
    fs.rmSync(dir, { recursive: true });
    let reads = 0;
    const producer = createWedgeProducer({ ...options, readRebuild() { reads++; throw Error('must not read while off'); } });
    expect(() => tick(producer)).not.toThrow(); expect(fs.existsSync(dir)).toBe(false);
    expect(reads).toBe(0);
  }));
  it('inspector_opens_nonblocking_and_rejects_nonregular_files', () => {
    let flags, closed = false;
    const result = wedge.inspectWedgeSnapshot('fixture', { fs: {
      openSync(_file, value) { flags = value; return 9; },
      fstatSync: () => ({ isFile: () => false }), closeSync() { closed = true; },
    } });
    expect(flags & fs.constants.O_NONBLOCK).toBeTruthy(); expect(closed).toBe(true);
    expect(result.ok).toBe(false);
  });
  it('dir_recreated_unobserved_clears_window', () => diskFixture(({ tick, snapshot, dir }) => {
    tick(); fs.renameSync(dir, `${dir}-old`); fs.mkdirSync(dir); tick();
    expect(snapshot().ticks.map(t => t.seq)).toEqual([2]);
  }));
  it('write_failure_never_fails_tick', () => diskFixture(({ options, dir, tick }) => {
    const producer = createWedgeProducer({ ...options, fs: { ...fs, writeFileSync() { throw Error('disk full'); } } });
    expect(() => tick(producer)).not.toThrow(); expect(fs.existsSync(join(dir, 'review.json'))).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  }));
  it('rename_failure_cleans_temp_and_recovers_without_old_window', () => diskFixture(({ options, dir, tick, snapshot }) => {
    let fail = true;
    const producer = createWedgeProducer({ ...options, fs: { ...fs, renameSync(...args) {
      if (fail) throw Error('rename failed'); return fs.renameSync(...args);
    } } });
    tick(producer); expect(fs.readdirSync(dir)).toEqual([]);
    fail = false; tick(producer); expect(snapshot().ticks.map(t => t.seq)).toEqual([2]);
  }));
  it('unreadable_rebuild_replaces_old_healthy_snapshot', () => diskFixture(({ tick, snapshot, setRebuild, dir }) => {
    tick(); setRebuild(null); tick(); expect(snapshot().ticks).toEqual([]);
    expect(wedge.inspectWedgeSnapshot(join(dir, 'review.json'))).toMatchObject({ ok: false });
  }));
  it('inspector_rejects_oversize_and_malformed_snapshot', () => diskFixture(({ dir, tick, snapshot }) => {
    const file = join(dir, 'review.json'); tick(); const good = snapshot();
    fs.writeFileSync(file, ' '.repeat(65537)); expect(wedge.inspectWedgeSnapshot(file)).toMatchObject({ ok: false });
    fs.writeFileSync(file, JSON.stringify({ ...good, ticks: [{ ...good.ticks[0], started: 10 }] }));
    expect(wedge.inspectWedgeSnapshot(file)).toMatchObject({ ok: false });
  }));
});

describe('wedge producer', () => {
  it('records settled attempts while preserving return values and structured refusals', () => diskFixture(async ({ producer, snapshot }) => {
    producer.begin();
    const args = { jobPid: 4 };
    expect(producer.dispatch(value => value, args)).toBe(args);
    const refusal = new PreStartDispatchRefusalError('refused', 'clone_stale');
    expect(() => producer.dispatch(() => { throw refusal; }, {})).toThrow(refusal);
    const error = new Error('failed');
    await expect(producer.dispatch(() => Promise.reject(error), {})).rejects.toBe(error);
    producer.stage({ reviewsOwed: 3, repos: [] });
    producer.commit();
    expect(snapshot().ticks).toMatchObject([{ eligible: 3, started: 1,
      refused: { clone_stale: 1, clone_reexec_required: 0, other: 1 } }]);
  }));
  it('refuses complete evidence for an unstaged tick and clears evidence on a gap', () => diskFixture(({ producer, snapshot }) => {
    producer.begin(); producer.commit();
    producer.begin(); producer.stage({ reviewsOwed: 1, repos: [] }); producer.gap('clone_reexec_required'); producer.commit();
    expect(snapshot().ticks).toEqual([]); expect(snapshot().seq).toBe(2);
  }));
  it('does not publish pending asynchronous dispatches as complete', () => diskFixture(async ({ producer, snapshot }) => {
    let settle;
    producer.begin();
    const pending = producer.dispatch(() => new Promise(resolve => { settle = resolve; }), {});
    producer.stage({ reviewsOwed: 1, repos: [] }); producer.commit();
    expect(snapshot().ticks).toEqual([]);
    producer.begin(); settle('done'); await pending;
    producer.stage({ reviewsOwed: 0, repos: [] }); producer.commit();
    expect(snapshot().ticks).toMatchObject([{ seq: 2, eligible: 0, started: 0 }]);
  }));
});
