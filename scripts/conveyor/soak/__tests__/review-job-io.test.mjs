// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { reviewCareFloor } from '../../../lib/fix-review-floor.mjs';
import { createReviewJobIo } from '../../../operations/review-job.mjs';

const fixture = await import('../review-job-io.mjs').catch(() => ({}));
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function options() {
  const root = mkdtempSync(join(tmpdir(), 'soak-review-job-io-'));
  roots.push(root);
  return { root, dir: join(root, 'jobs'), env: {}, recoveryProbe: {},
    exec: vi.fn(() => { throw Error('unexpected command in soak fixture'); }) };
}

it('soak createReviewJobIo defaults read an empty fixture thread with zero gh spawns', () => {
  expect(typeof fixture.createSoakReviewJobIo).toBe('function');
  const input = options();
  const io = fixture.createSoakReviewJobIo(input);
  const key = { repo: 'fixture/repo', pr: 6039 };
  expect(reviewCareFloor(io.readPrThread, key)).toBe(false);
  expect(io.readPrThread(key)).toEqual([]);
  expect(input.exec).not.toHaveBeenCalled();
});

it('soak IO preserves an explicitly unreadable thread and its closed reviewer floor', () => {
  expect(typeof fixture.createSoakReviewJobIo).toBe('function');
  const input = options();
  const readPrThread = vi.fn(() => { throw Error('fixture thread unreadable'); });
  const io = fixture.createSoakReviewJobIo({ ...input, readPrThread });
  expect(io.readPrThread).toBe(readPrThread);
  expect(reviewCareFloor(io.readPrThread, { repo: 'fixture/repo', pr: 6039 })).toBe(true);
  expect(readPrThread).toHaveBeenCalledOnce();
  expect(input.exec).not.toHaveBeenCalled();
});

it('production IO retains the real reader and floors a transport failure', () => {
  const input = options();
  const io = createReviewJobIo(input);
  expect(reviewCareFloor(io.readPrThread, { repo: 'fixture/repo', pr: 6039 })).toBe(true);
  expect(input.exec).toHaveBeenCalledOnce();
  expect(input.exec.mock.calls[0][0]).toBe('gh');
});
