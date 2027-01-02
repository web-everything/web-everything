/** A launcher's push from a lane runs with the lane's lease held still. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushUnderLease } from '../launcher-push-guard.mjs';
import { withLaneLeaseMutation } from '../lane-lease-io.mjs';

let root, lane, marker;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'push-lease-'));
  lane = join(root, 'lane-1');
  execFileSync('git', ['init', '-q', lane]);
  marker = join(lane, '.git', '.lane-lease');
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('pushUnderLease', () => {
  it('holds off every writer of the lease until the push has ended, then lets go', () => {
    const write = () => withLaneLeaseMutation(marker, () => writeFileSync(marker, '{"at":"x"}'));
    const result = pushUnderLease(lane, () => {
      expect(write).toThrow(/lease mutation lock held/);
      return 'pushed';
    });
    expect(result).toBe('pushed');
    expect(readdirSync(root)).toEqual(['lane-1']);
    expect(write).not.toThrow();
  });

  it.each([['pinned', '{"at":"0123"}'], ['unreadable', 'not json']])('pushes nothing for a lease that is %s', (_name, body) => {
    writeFileSync(marker, body);
    const push = vi.fn();
    expect(() => pushUnderLease(lane, push)).toThrow(/push-refused/);
    expect(push).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual(['lane-1']);
  });
});
