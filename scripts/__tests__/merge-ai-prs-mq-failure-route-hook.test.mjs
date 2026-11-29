// @repo-scanning-test scope=files
import { describe, it, expect, vi } from 'vitest';
import { createMqFailureRouteQueue } from '../lib/drain-mq-failure-recovery-io.mjs';
import source from '../merge-ai-prs.mjs?raw';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scopedScanFiles } from '../lib/repo-scan-tests.mjs';

const head = 'a'.repeat(40), other = 'd'.repeat(40);
const item = (extra = {}) => ({ repo: 'fixture/web', pr: 42, head, authorize: vi.fn(() => true),
  guard: { hold: true, cause: 'head-failed', routeShape: true, line: `mq-same-head-failed: #42 head ${head} — failed_checks` }, ...extra });
function fixture(extra = {}) {
  const io = { readTimeline: vi.fn(() => ({ error: 'fixture ends at first read' })) };
  const log = vi.fn();
  const queue = createMqFailureRouteQueue({ io, dryRun: false, now: () => 1000, log, ...extra });
  return { io, log, queue };
}
function assertNormalPassCompletion(source) {
  const prestageBranch = source.indexOf('if (!fast.fallback)');
  const prestageReturn = source.indexOf('return { result, merged: []', prestageBranch);
  const completion = source.lastIndexOf('await mqFailureRoutes.complete();');
  const reporting = source.indexOf('const passTotalMs =');
  expect(prestageBranch).toBeGreaterThanOrEqual(0);
  expect(prestageReturn).toBeGreaterThan(prestageBranch);
  expect(completion).toBeGreaterThan(prestageReturn);
  expect(completion).toBeLessThan(reporting);
}
describe('per-pass MQ failure route queue', () => {
  it('routes execute serially', async () => {
    const f = fixture(), order = []; let release, entered;
    const firstRead = new Promise(resolve => { entered = resolve; });
    f.io.readTimeline.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ error: 'fixture' }); order.push('first'); entered(); }))
      .mockImplementationOnce(() => { order.push('second'); return { error: 'fixture' }; });
    f.queue.add(item()); f.queue.add(item({ pr: 43 }));
    const completion = f.queue.complete();
    await firstRead;
    expect(order).toEqual(['first']); release(); await completion; expect(order).toEqual(['first', 'second']);
  });
  it('deduplicates by repo PR and head', async () => {
    const f = fixture(); expect(f.queue.add(item())).toBeUndefined(); f.queue.add(item()); f.queue.add(item({ repo: 'fixture/other' })); f.queue.add(item({ pr: 43 }));
    expect(f.io.readTimeline).not.toHaveBeenCalled(); await f.queue.complete(); expect(f.io.readTimeline).toHaveBeenCalledTimes(3);
  });
  it('completion clears the queue', async () => {
    const f = fixture(); f.queue.add(item()); await f.queue.complete(); await f.queue.complete(); expect(f.io.readTimeline).toHaveBeenCalledTimes(1);
  });
  it('different heads remain isolated', async () => {
    const f = fixture(); f.queue.add(item()); f.queue.add(item({ head: other })); await f.queue.complete(); expect(f.io.readTimeline).toHaveBeenCalledTimes(2);
  });
  it('reset drops stale work without reads', async () => {
    const f = fixture(), work = item(); f.queue.add(work); f.queue.reset(); await f.queue.complete();
    expect(work.authorize).not.toHaveBeenCalled(); expect(f.io.readTimeline).not.toHaveBeenCalled();
    f.queue.add(work); await f.queue.complete(); expect(f.io.readTimeline).toHaveBeenCalledTimes(1);
  });
  it('sweepOnce resets before any enqueue', () => {
    const root = mkdtempSync(join(tmpdir(), 'mq-route-source-'));
    try {
      mkdirSync(join(root, 'scripts'));
      writeFileSync(join(root, 'scripts/merge-ai-prs.mjs'), source);
      const files = scopedScanFiles(readdirSync(join(root, 'scripts')).map(name => `scripts/${name}`));
      for (const file of files) {
        const source = readFileSync(join(root, file), 'utf8');
    expect(source).toMatch(/const sweepOnce = async \(\) => \{\s*mqFailureRoutes\.reset\(\);/);
    expect(source.indexOf('await mqFailureRoutes.complete();', source.indexOf('if (!fast.fallback)')))
      .toBeLessThan(source.indexOf('return { result, merged: []', source.indexOf('if (!fast.fallback)')));
    assertNormalPassCompletion(source);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('completion placement rejects missing normal-pass completion even when prestage completion remains', () => {
    const completion = 'await mqFailureRoutes.complete();';
    const normalCompletion = source.lastIndexOf(completion);
    expect(normalCompletion).toBeGreaterThan(source.indexOf(completion));
    const missingNormal = source.slice(0, normalCompletion) + source.slice(normalCompletion + completion.length);
    const missingBoth = source.replaceAll(completion, '');
    expect(() => assertNormalPassCompletion(missingNormal)).toThrow();
    expect(() => assertNormalPassCompletion(missingBoth)).toThrow();
  });
  it.each([
    ['dry-run never enters the route queue', { dryRun: true }, {}],
    ['unknown cause never enters the route queue', {}, { cause: 'unknown' }],
    ['non-route-shape holds never enter the route queue: spent retries', {}, { routeShape: false }],
    ['non-route-shape holds never enter the route queue: two removals', {}, { routeShape: false }],
    ['non-holds never enter the route queue', {}, { hold: false }],
  ])('%s', async (_name, options, patch) => {
    const f = fixture(options), work = item(); Object.assign(work.guard, patch);
    f.queue.add(work); await f.queue.complete(); expect(work.authorize).not.toHaveBeenCalled(); expect(f.io.readTimeline).not.toHaveBeenCalled();
  });
  it('missing authorization never enters the route queue', async () => {
    const f = fixture(); f.queue.add(item({ authorize: undefined })); await f.queue.complete(); expect(f.io.readTimeline).not.toHaveBeenCalled();
  });
  it('pass budget exhausted declines queued routes without authorization or reads', async () => {
    let time = 1000;
    const f = fixture({ now: () => time }), second = item({ pr: 43 });
    f.io.readTimeline.mockImplementationOnce(() => { time += 60000; return { error: 'fixture' }; });
    f.queue.add(item()); f.queue.add(second); await f.queue.complete();
    expect(f.io.readTimeline).toHaveBeenCalledTimes(1); expect(second.authorize).not.toHaveBeenCalled();
    expect(f.log).toHaveBeenCalledWith('mq-failure-recovery: #43 timeout');
  });
});
