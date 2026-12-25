// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const trimLog = async (...args) => (await import('../trim-log.mjs')).trimLog(...args);
import { recordLocalReason } from '../../readiness/heavy-admission.mjs';
import { recordLocalSlotFallback } from '../remote-fallback-log.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'trim-log-')); roots.push(root); return root; };
const LIMIT = 512 * 1024;
const rows = (count) => Array.from({ length: count }, (_, n) => `${JSON.stringify({ n, pad: 'é'.repeat(100) })}\n`).join('');

describe('trimLog', () => {
  it('cuts an oversized log to at most half its limit, whole lines, newest kept', async () => {
    const file = join(temp(), 'log.jsonl');
    writeFileSync(file, rows(100));
    await trimLog(file, 4096);
    const text = readFileSync(file, 'utf8');
    expect(statSync(file).size).toBeLessThanOrEqual(2048);
    const kept = text.trimEnd().split('\n').map(JSON.parse);
    expect(kept.length).toBeGreaterThan(1);
    expect(kept.at(-1).n).toBe(99);
  });

  it('leaves a log within its limit untouched', async () => {
    const file = join(temp(), 'log.jsonl');
    writeFileSync(file, rows(3));
    const before = statSync(file).ino;
    await trimLog(file, 4096);
    expect(statSync(file).ino).toBe(before);
    expect(readFileSync(file, 'utf8')).toBe(rows(3));
  });

  it('keeps the old file whole, and nothing beside it, when the rename fails', async () => {
    const root = temp();
    const file = join(root, 'log.jsonl');
    writeFileSync(file, rows(100));
    await trimLog(file, 4096, { rename: () => { throw new Error('no rename'); } });
    expect(readFileSync(file, 'utf8')).toBe(rows(100));
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });

  it('does nothing for a missing file', async () => {
    await expect(trimLog(join(temp(), 'none'), 10)).resolves.toBeUndefined();
  });
});

describe('both writers of remote-fallbacks.jsonl', () => {
  const writers = {
    'heavy-admission': (lockRoot) => recordLocalReason({ lockRoot, reason: 'local-flag', cwd: lockRoot, argv: ['npm', 'test'], env: {}, clock: Date.now }),
    'verify-lane': (lockRoot) => recordLocalSlotFallback({ lockRoot, reason: 'local-flag', repo: lockRoot }),
  };

  it.each(Object.keys(writers))('%s: after a trim the next row is only appended', (name) => {
    const lockRoot = temp();
    const file = join(lockRoot, 'remote-fallbacks.jsonl');
    writeFileSync(file, rows(3000));
    expect(statSync(file).size).toBeGreaterThan(LIMIT);
    writers[name](lockRoot);
    const trimmed = readFileSync(file, 'utf8');
    const { ino, size } = statSync(file);
    expect(size).toBeLessThan(LIMIT / 2 + 8192);
    writers[name](lockRoot);
    expect(statSync(file).ino).toBe(ino);
    expect(readFileSync(file, 'utf8').startsWith(trimmed)).toBe(true);
    expect(readFileSync(file, 'utf8').trimEnd().split('\n').map(JSON.parse).at(-1).reason).toBe('local-flag');
  });
});
