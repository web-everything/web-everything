// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { staleClaimPath, withFileLock } from '../atomic-json-file.mjs';

const clock = vi.hoisted(() => ({ now: 2_000_000_000_000 }));
vi.mock('../../readiness/drain-lock.mjs', () => ({ sleepSyncMs: (ms) => { clock.now += ms; } }));

const original = Object.fromEntries(['renameSync', 'unlinkSync', 'linkSync', 'statSync', 'readFileSync']
  .map((name) => [name, fs[name]]));
const hash = (text) => createHash('sha256').update(text).digest('hex');
const identity = (path) => {
  const s = original.statSync(path);
  return `${s.dev}:${s.ino}:${s.mtimeMs}:${s.size}:${hash(original.readFileSync(path))}`;
};
const claimFor = (path) => `${path}.claim-${hash(identity(path)).slice(0, 16)}`;
const options = { timeoutMs: 300, pollMs: 10 };
let root, dir, lockPath, records, deadPids, mutationFault, readFault;

beforeAll(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'atomic-stale-claim-'));
  deadPids = [0, 1].map(() => {
    const child = spawnSync(process.execPath, ['-e', ''], { cwd: root, timeout: 5_000, maxBuffer: 4096 });
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    return child.pid;
  });
  expect(deadPids[0]).not.toBe(deadPids[1]);
});
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

beforeEach(() => {
  dir = fs.mkdtempSync(join(root, 'case-'));
  lockPath = join(dir, 'writer.lock');
  records = [];
  mutationFault = null;
  readFault = null;
  clock.now = 2_000_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
  for (const op of ['renameSync', 'unlinkSync', 'linkSync']) {
    fs[op] = (...args) => {
      try {
        mutationFault?.(op, args);
        return original[op](...args);
      } finally {
        const lockPresent = fs.existsSync(lockPath);
        records.push({ op, args, lockPresent, lockIno: lockPresent ? original.statSync(lockPath).ino : null });
      }
    };
  }
  for (const op of ['statSync', 'readFileSync']) {
    fs[op] = (...args) => { readFault?.(op, args); return original[op](...args); };
  }
  syncBuiltinESMExports();
  // Every case proves that the wrappers are active, even T6 where the lock must never be mutated.
  const probe = join(dir, 'spy-probe');
  fs.writeFileSync(probe, 'probe');
  fs.linkSync(probe, `${probe}.link`);
  expect(records.some((r) => r.op === 'linkSync')).toBe(true);
  const probeLock = `${probe}.lock`;
  withFileLock(probeLock, () => undefined, options);
  expect(records.some((r) => r.op === 'unlinkSync' && r.args[0] === probeLock)).toBe(true);
  original.unlinkSync(probe);
  original.unlinkSync(`${probe}.link`);
  records.length = 0;
});

afterEach(() => {
  Object.assign(fs, original);
  syncBuiltinESMExports();
  vi.restoreAllMocks();
  // Leftover fixture claims are removed explicitly by T5/T7, never accepted as implementation cleanup.
  expect(fs.readdirSync(dir).filter((name) => /\.claim-|\.stolen\./.test(name))).toEqual([]);
  fs.rmSync(dir, { recursive: true, force: true });
});

function seed(text = `${deadPids[0]}\n`, stale = true) {
  fs.writeFileSync(lockPath, text, { flag: 'wx' });
  const time = new Date(clock.now - (stale ? 40_000 : 0));
  fs.utimesSync(lockPath, time, time);
}
function timeout(fn, extra = {}) {
  expect(() => withFileLock(lockPath, fn, { ...options, ...extra })).toThrow(
    `withFileLock: timed out waiting for ${lockPath} (held by another process)`);
  expect(fn).not.toHaveBeenCalled();
}
function untouched(ino, text) {
  expect(records.length, 'mutation spy must observe the takeover attempt').toBeGreaterThan(0);
  expect(records, 'every mutation must leave the replacement lock present on its original inode')
    .toEqual(records.map((r) => ({ ...r, lockPresent: true, lockIno: ino })));
  expect(original.statSync(lockPath).ino).toBe(ino);
  expect(original.readFileSync(lockPath, 'utf8')).toBe(text);
}

describe('generation claim stale takeover', () => {
  it.each([
    ['T1 a live lock swapped in during the decide-then-act gap is never absent from lockPath', false, false],
    ['T2 an old replacement whose injected probe says alive is never absent', true, false],
    ['T10 a fresh replacement with a dead holder is protected by its generation identity', false, true],
  ])('%s', (_name, old, dead) => {
    seed();
    const fn = vi.fn();
    const text = `${dead ? deadPids[1] : process.pid}\n`;
    let ino;
    timeout(fn, {
      ...(old ? { probeHolderLiveness: (path) => original.readFileSync(path, 'utf8') === text ? 'alive' : 'dead' } : {}),
      onBeforeStaleTakeover: () => {
        original.unlinkSync(lockPath);
        seed(text, old);
        ino = original.statSync(lockPath).ino;
      },
    });
    untouched(ino, text);
  });

  it('T3 reclaims a real dead stale lock, runs once, returns its value and releases', () => {
    seed();
    const fn = vi.fn(() => 'result');
    expect(withFileLock(lockPath, fn, options)).toBe('result');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(lockPath)).toBe(false);
  });

  it.each([true, false])('T4 preserves age-only handling for an unknown holder (stale=%s)', (stale) => {
    seed('not-a-pid', stale);
    const fn = vi.fn(() => 'unknown');
    if (stale) expect(withFileLock(lockPath, fn, options)).toBe('unknown');
    else timeout(fn);
    expect(fn).toHaveBeenCalledTimes(stale ? 1 : 0);
  });

  it.each([false, true])('T5/T7 refuses a leftover or competing claim (created in seam=%s)', (inSeam) => {
    seed();
    const text = original.readFileSync(lockPath, 'utf8');
    const ino = original.statSync(lockPath).ino;
    const claim = claimFor(lockPath);
    expect(staleClaimPath(lockPath, identity(lockPath))).toBe(claim);
    if (!inSeam) original.linkSync(lockPath, claim);
    try {
      timeout(vi.fn(), { onBeforeStaleTakeover: () => {
        if (!fs.existsSync(claim)) original.linkSync(lockPath, claim);
      } });
      expect(fs.existsSync(claim)).toBe(true);
      expect(original.statSync(claim).ino).toBe(ino);
      expect(records.filter((r) => r.args[0] === lockPath && r.op !== 'linkSync')).toEqual([]);
      untouched(ino, text);
    } finally {
      if (fs.existsSync(claim)) original.unlinkSync(claim);
    }
  });

  it('T6 a live-by-probe stale holder is never claimed, renamed or unlinked', () => {
    seed();
    timeout(vi.fn(), { probeHolderLiveness: () => 'alive' });
    expect(records).toEqual([]);
  });

  it('retains the claimed lock when a backward wall-clock adjustment makes its age less than staleMs', () => {
    const text = 'not-a-pid';
    seed(text);
    const generation = original.statSync(lockPath);
    const claim = claimFor(lockPath);
    const deadline = clock.now + options.timeoutMs;
    const probe = vi.fn((path) => {
      if (path === claim) clock.now = generation.mtimeMs + 1_000;
      return 'unknown';
    });
    let ageAtCleanup;
    mutationFault = (op, [path]) => {
      if (op === 'unlinkSync' && path === claim) {
        ageAtCleanup = clock.now - generation.mtimeMs;
        // End the wait after this attempt so the fixture never ages into another stale takeover.
        clock.now = deadline;
      }
    };

    timeout(vi.fn(), { staleMs: 30_000, probeHolderLiveness: probe });

    expect(probe.mock.calls.map(([path]) => path)).toEqual([lockPath, claim]);
    expect(ageAtCleanup).toBe(1_000);
    expect(records.some((r) => r.op === 'unlinkSync' && r.args[0] === claim)).toBe(true);
    expect(records.some((r) => r.op === 'unlinkSync' && r.args[0] === lockPath)).toBe(false);
    expect(original.statSync(lockPath).mtimeMs).toBe(generation.mtimeMs);
    untouched(generation.ino, text);
  });

  it.each([false, true])('T8 refuses an in-place rewrite on the same inode (dead holder=%s)', (dead) => {
    seed();
    const ino = original.statSync(lockPath).ino;
    const text = `${dead ? deadPids[1] : process.pid}\n`;
    let rewrittenIno;
    timeout(vi.fn(), { onBeforeStaleTakeover: () => {
      fs.writeFileSync(lockPath, text);
      const now = new Date(clock.now);
      fs.utimesSync(lockPath, now, now);
      rewrittenIno = original.statSync(lockPath).ino;
    } });
    expect(rewrittenIno).toBe(ino);
    expect(records.filter((r) => r.args[0] === lockPath && r.op !== 'linkSync')).toEqual([]);
    untouched(ino, text);
  });

  it('T9 propagates EPERM from linkSync without acquiring or changing the lock', () => {
    seed();
    const ino = original.statSync(lockPath).ino;
    const text = original.readFileSync(lockPath, 'utf8');
    const error = Object.assign(new Error('claim link EPERM'), { code: 'EPERM' });
    mutationFault = (op) => { if (op === 'linkSync') throw error; };
    const fn = vi.fn();
    expect(() => withFileLock(lockPath, fn, options)).toThrow(error);
    expect(fn).not.toHaveBeenCalled();
    untouched(ino, text);
  });

  it.each(['statSync', 'readFileSync'])('refuses an unreadable initial generation (%s)', (op) => {
    seed();
    readFault = (name) => { if (name === op) throw Object.assign(new Error('unreadable generation'), { code: 'EACCES' }); };
    timeout(vi.fn());
    expect(records).toEqual([]);
  });

  it('waits on a fresh generation before reading its content or probing its holder', () => {
    seed('not-a-pid', false);
    const read = vi.fn();
    const probe = vi.fn();
    readFault = (op) => { if (op === 'readFileSync') read(); };
    timeout(vi.fn(), { probeHolderLiveness: probe });
    expect(read).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });

  it('refuses a generation that changes between the two initial stats', () => {
    seed();
    let reads = 0;
    readFault = (op, [path]) => {
      if (op === 'readFileSync' && path === lockPath) {
        reads += 1;
        fs.writeFileSync(lockPath, `${deadPids[0]} ${'x'.repeat(reads)}`);
      }
    };
    timeout(vi.fn());
    expect(reads).toBeGreaterThan(1);
    expect(records).toEqual([]);
  });

  it.each(['statSync', 'readFileSync'])('retains the lock and cleans its claim on an unreadable verification (%s)', (op) => {
    seed();
    readFault = (name, [path]) => {
      if (name === op && path.includes('.claim-')) throw Object.assign(new Error('unreadable claim'), { code: 'EACCES' });
    };
    timeout(vi.fn());
    expect(records.some((r) => r.op === 'linkSync')).toBe(true);
    expect(records.some((r) => r.op === 'unlinkSync' && r.args[0] === lockPath)).toBe(false);
  });

  it('refuses a claimed inode when lockPath has changed after the hard link', () => {
    seed();
    const text = `${deadPids[1]}\n`;
    let swapped = false;
    readFault = (op, [path]) => {
      if (!swapped && op === 'statSync' && path.includes('.claim-')) {
        swapped = true;
        original.unlinkSync(lockPath);
        seed(text, false);
      }
    };
    timeout(vi.fn());
    expect(swapped).toBe(true);
    expect(records.some((r) => r.op === 'unlinkSync' && r.args[0] === lockPath)).toBe(false);
    expect(original.readFileSync(lockPath, 'utf8')).toBe(text);
  });

  it('retries acquisition immediately when linkSync finds the stale path gone', () => {
    seed();
    let removed = false;
    mutationFault = (op) => {
      if (op === 'linkSync' && !removed) { removed = true; original.unlinkSync(lockPath); }
    };
    const fn = vi.fn(() => 'acquired');
    expect(withFileLock(lockPath, fn, options)).toBe('acquired');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(clock.now).toBe(2_000_000_000_000);
  });

  it('bounds persistent ENOENT claim failures with the unchanged timeout', () => {
    seed();
    mutationFault = (op) => {
      if (op === 'linkSync') {
        clock.now += 10;
        throw Object.assign(new Error('vanished'), { code: 'ENOENT' });
      }
    };
    timeout(vi.fn());
    expect(records.length).toBeLessThanOrEqual(31);
  });

  it.each(['EPERM', 'ENOENT'])('handles lock unlink failure %s and cleans its own claim', (code) => {
    seed();
    const error = Object.assign(new Error(`lock unlink ${code}`), { code });
    mutationFault = (op, [path]) => {
      if (op === 'unlinkSync' && path === lockPath) {
        if (code === 'ENOENT') { original.unlinkSync(lockPath); mutationFault = null; }
        throw error;
      }
    };
    const fn = vi.fn(() => 'acquired');
    if (code === 'EPERM') {
      expect(() => withFileLock(lockPath, fn, options)).toThrow(error);
      expect(fn).not.toHaveBeenCalled();
      expect(fs.existsSync(lockPath)).toBe(true);
    } else {
      expect(withFileLock(lockPath, fn, options)).toBe('acquired');
      expect(fn).toHaveBeenCalledTimes(1);
    }
    expect(records.some((r) => r.op === 'unlinkSync' && r.args[0].includes('.claim-'))).toBe(true);
  });
});

it.each([
  ['T3 two real processes exclude each other for 50 stale-lock rounds', 2, 50],
  ['live stress: eight processes, 500 stale-lock rounds, zero overlap and leftovers', 8, 500],
])('%s', async (_name, processes, rounds) => {
  // Child cwd, lock, marker and module location are explicit; children never inspect the checkout or host state.
  // Anchor the injected child clock to this fixture's filesystem time so fresh child locks stay fresh.
  clock.now = original.statSync(dir).mtimeMs;
  const moduleUrl = new URL('../atomic-json-file.mjs', import.meta.url).href;
  const marker = join(dir, 'critical-section');
  const childCode = `
    import { withFileLock } from ${JSON.stringify(moduleUrl)};
    import { writeFileSync, unlinkSync } from 'node:fs';
    const [lock, marker, now] = process.argv.slice(1);
    const start = Number(now), realNow = Date.now;
    const elapsedStart = realNow();
    Date.now = () => start + realNow() - elapsedStart;
    withFileLock(lock, () => {
      writeFileSync(marker, 'held', { flag: 'wx' });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
      unlinkSync(marker);
    }, { timeoutMs: 3000, pollMs: 1 });
  `;
  const runChild = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', childCode, lockPath, marker, String(clock.now)],
      { cwd: dir, timeout: 5_000, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => {
      output += chunk;
      if (output.length > 8192) {
        output = output.slice(0, 8192);
        if (!child.kill('SIGKILL')) reject(new Error('child-output-limit: termination failed'));
      }
    });
    child.on('error', reject);
    child.on('close', (code, signal) => code === 0 ? resolve() : reject(new Error(`child ${code}/${signal}: ${output}`)));
  });
  let overlaps = 0, leftovers = 0, failures = 0;
  const examples = [];
  for (let round = 0; round < rounds; round += 1) {
    seed();
    const results = await Promise.allSettled(Array.from({ length: processes }, runChild));
    for (const result of results) {
      if (result.status === 'rejected') {
        failures += 1;
        if (result.reason.message.includes('EEXIST')) overlaps += 1;
        if (examples.length < 3) examples.push(result.reason.message);
      }
    }
    const names = fs.readdirSync(dir);
    leftovers += names.length;
    // All children have exited: reset only this round's fixture so a red baseline still measures every round.
    for (const name of names) original.unlinkSync(join(dir, name));
  }
  console.info(JSON.stringify({ processes, rounds, overlaps, leftovers, failures }));
  expect({ overlaps, leftovers, failures, examples }).toEqual({ overlaps: 0, leftovers: 0, failures: 0, examples: [] });
}, 180_000);
