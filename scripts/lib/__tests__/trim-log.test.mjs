// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, fstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, lstatSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Each hook is off unless a test sets it; every call otherwise goes to the real `node:fs`.
const hooks = vi.hoisted(() => ({ read: null, fstat: null, fchmod: null, written: null, folder: null }));
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    readSync: (...args) => (hooks.read ? hooks.read(real.readSync, ...args) : real.readSync(...args)),
    fstatSync: (...args) => (hooks.fstat ? hooks.fstat(real.fstatSync, ...args) : real.fstatSync(...args)),
    fchmodSync: (...args) => (hooks.fchmod ? hooks.fchmod(real.fchmodSync, ...args) : real.fchmodSync(...args)),
    writeFileSync: (...args) => { real.writeFileSync(...args); if (typeof args[0] === 'number') hooks.written?.(); },
    mkdtempSync: (...args) => { const made = real.mkdtempSync(...args); hooks.folder?.(made); return made; },
  };
});

const trimLog = async (...args) => (await import('../trim-log.mjs')).trimLog(...args);
import { recordLocalReason } from '../../readiness/heavy-admission.mjs';
import { recordLocalSlotFallback } from '../remote-fallback-log.mjs';

const roots = [];
afterEach(() => {
  for (const name of Object.keys(hooks)) hooks[name] = null;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'trim-log-')); roots.push(root); return root; };
const LIMIT = 512 * 1024;
const rows = (count) => Array.from({ length: count }, (_, n) => `${JSON.stringify({ n, pad: 'é'.repeat(100) })}\n`).join('');
const rights = (file) => statSync(file).mode & 0o777;
const parsed = (file) => readFileSync(file, 'utf8').trimEnd().split('\n').map(JSON.parse);
const log = (content = rows(100)) => {
  const root = temp();
  const file = join(root, 'log.jsonl');
  writeFileSync(file, content);
  return { root, file };
};

describe('trimLog', () => {
  it('cuts an oversized log to at most half its limit, whole lines, newest kept', async () => {
    const { root, file } = log();
    await trimLog(file, 4096);
    expect(statSync(file).size).toBeLessThanOrEqual(2048);
    const kept = parsed(file);
    expect(kept.length).toBeGreaterThan(1);
    expect(kept.at(-1).n).toBe(99);
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });

  it('leaves a log within its limit untouched', async () => {
    const { file } = log(rows(3));
    const before = statSync(file).ino;
    await trimLog(file, 4096);
    expect(statSync(file).ino).toBe(before);
    expect(readFileSync(file, 'utf8')).toBe(rows(3));
  });

  it('keeps the old file whole, and nothing beside it, when the rename fails', async () => {
    const { root, file } = log();
    await trimLog(file, 4096, { rename: () => { throw new Error('no rename'); } });
    expect(readFileSync(file, 'utf8')).toBe(rows(100));
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });

  it('does nothing for a missing file', async () => {
    await expect(trimLog(join(temp(), 'none'), 10)).resolves.toBeUndefined();
  });
});

describe('trimLog keeps the rights of the old log', () => {
  const module = fileURLToPath(new URL('../trim-log.mjs', import.meta.url));
  // The umask is a process-wide value, so each case runs in its own child. The child reads the temporary file's
  // rights right after every `openSync`, the first moment at which the file exists, and again before the rename.
  const child = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const [module, file, mask] = process.argv.slice(1);
    process.umask(Number(mask));
    const seen = [];
    const open = fs.openSync;
    fs.openSync = (...args) => {
      const fd = open(...args);
      if (String(args[0]).endsWith('.tmp')) seen.push(fs.fstatSync(fd).mode & 0o777);
      return fd;
    };
    syncBuiltinESMExports();
    const { trimLog } = await import(module);
    trimLog(file, 4096, { rename: (from, to) => { seen.push(fs.statSync(from).mode & 0o777); fs.renameSync(from, to); } });
    process.stdout.write(JSON.stringify(seen));
  `;

  for (const mode of [0o600, 0o640, 0o400]) {
    for (const mask of [0o000, 0o077, 0o700]) {
      it(`a ${mode.toString(8)} log under umask ${mask.toString(8)}`, () => {
        const { file } = log();
        chmodSync(file, mode);
        const seen = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', child, module, file, String(mask)], { encoding: 'utf8' }));
        expect(seen).toHaveLength(2);
        for (const bits of seen) expect((bits & ~mode).toString(8)).toBe('0');
        expect(seen.at(-1)).toBe(mode);
        expect(rights(file)).toBe(mode);
        expect(statSync(file).size).toBeLessThanOrEqual(2048);
      });
    }
  }

  it('makes the new file in a folder that only the owner can open, also as left by a process that ends meanwhile', () => {
    const { root, file } = log();
    chmodSync(file, 0o640);
    // The child takes the group right off the log and ends right after the new file has its last rights.
    const ending = `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const [module, file] = process.argv.slice(1);
      const change = fs.fchmodSync;
      fs.fchmodSync = (fd, mode) => {
        if (mode & 0o077) fs.chmodSync(file, 0o600);
        change(fd, mode);
        if (mode & 0o077) process.exit(0);
      };
      syncBuiltinESMExports();
      const { trimLog } = await import(module);
      trimLog(file, 4096);
      process.exit(1);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', ending, module, file]);
    // Files another user could read, going only into folders another user could enter.
    const open = (folder) => readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      const found = lstatSync(path);
      if (found.isDirectory()) return found.mode & 0o011 ? open(path) : [];
      return found.mode & 0o044 ? [name] : [];
    });
    expect(open(root)).toEqual([]);
    const left = readdirSync(root).filter((name) => name !== 'log.jsonl');
    expect(left).toHaveLength(1);
    expect(rights(join(root, left[0]))).toBe(0o700);
  });

  // A folder made under a parent with the set-group bit carries it on Linux; the hook sets it, so every system sees it.
  it('keeps the set-group bit of the folder it makes for the new file', async () => {
    const { file } = log();
    let seen;
    hooks.folder = (made) => chmodSync(made, 0o2700);
    await trimLog(file, 4096, { rename: (from, to) => { seen = statSync(dirname(from)).mode & 0o7777; renameSync(from, to); } });
    expect(seen.toString(8)).toBe('2700');
  });

  // The first look is at the old log, the second at the new file.
  it.each([['group', { gid: 1 }], ['owner', { uid: 1 }]])('a new file of another %s keeps only the owner bits', async (_name, other) => {
    for (const [mode, want] of [[0o640, 0o600], [0o666, 0o600], [0o440, 0o400]]) {
      const { file } = log();
      chmodSync(file, mode);
      let looks = 0;
      hooks.fstat = (real, ...args) => {
        const found = real(...args);
        if (++looks === 2) for (const key of Object.keys(other)) found[key] += other[key];
        return found;
      };
      await trimLog(file, 4096);
      hooks.fstat = null;
      expect(looks).toBe(2);
      expect(rights(file).toString(8)).toBe(want.toString(8));
      expect(statSync(file).size).toBeLessThanOrEqual(2048);
    }
  });

  it('does not trim when the rights of the old log change meanwhile', async () => {
    const { root, file } = log();
    chmodSync(file, 0o640);
    const before = readFileSync(file);
    const seen = [];
    hooks.written = () => chmodSync(file, 0o600);
    hooks.fchmod = (real, fd, mode) => { real(fd, mode); seen.push(fstatSync(fd).mode & 0o777); };
    await trimLog(file, 4096);
    expect(seen.length).toBeGreaterThan(0);
    for (const bits of seen) expect((bits & ~0o600).toString(8)).toBe('0'); // the new file never gets a bit back
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(rights(file)).toBe(0o600);
    expect(readdirSync(root)).toHaveLength(1);
  });

  it('does not trim when the rights of the old log change with the last change of the new file', async () => {
    const { root, file } = log();
    chmodSync(file, 0o640);
    const before = readFileSync(file);
    hooks.fchmod = (real, fd, mode) => { if (mode & 0o077) chmodSync(file, 0o600); real(fd, mode); };
    await trimLog(file, 4096);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(rights(file)).toBe(0o600);
    expect(readdirSync(root)).toHaveLength(1);
  });

  // The first look is taken as one at another group or owner, so the last look at the name differs from it.
  it.each(['gid', 'uid'])('does not trim when the %s of the old log changes meanwhile', async (key) => {
    const { root, file } = log();
    const before = readFileSync(file);
    let looks = 0;
    hooks.fstat = (real, ...args) => {
      const found = real(...args);
      if (++looks === 1) found[key] += 1;
      return found;
    };
    await trimLog(file, 4096);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(readdirSync(root)).toHaveLength(1);
  });

  it.each(['fstat', 'fchmod'])('does not trim when %s fails', async (name) => {
    const { root, file } = log();
    hooks[name] = () => { throw new Error(`no ${name}`); };
    await trimLog(file, 4096);
    hooks[name] = null;
    expect(readFileSync(file, 'utf8')).toBe(rows(100));
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });
});

describe('trimLog reads only the end of the log', () => {
  it('asks for no more than half the limit', async () => {
    const { file } = log();
    let bytes = 0;
    let lowest = Infinity;
    hooks.read = (real, fd, buffer, offset, length, position) => {
      const count = real(fd, buffer, offset, length, position);
      bytes += count;
      lowest = Math.min(lowest, position);
      return count;
    };
    const size = statSync(file).size;
    await trimLog(file, 4096);
    expect(bytes).toBe(2048);
    expect(lowest).toBe(size - 2048);
  });

  it('keeps reading after a short read', async () => {
    const { file } = log();
    hooks.read = (real, fd, buffer, offset, length, position) => real(fd, buffer, offset, Math.min(length, 7), position);
    await trimLog(file, 4096);
    expect(statSync(file).size).toBeGreaterThan(1500);
    expect(parsed(file).at(-1).n).toBe(99);
  });

  it('does not trim when the file ends before the wanted bytes arrive', async () => {
    const { root, file } = log();
    hooks.read = () => 0;
    await trimLog(file, 4096);
    expect(readFileSync(file, 'utf8')).toBe(rows(100));
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });
});

describe('trimLog keeps only whole lines', () => {
  it('drops a last line that has no line break, so the next row stands alone', async () => {
    const { file } = log(`${rows(100)}{"n":100,"pad":"ha`);
    await trimLog(file, 4096);
    expect(readFileSync(file, 'utf8').endsWith('\n')).toBe(true);
    appendFileSync(file, '{"n":101}\n');
    expect(parsed(file).slice(-2).map((row) => row.n)).toEqual([99, 101]);
  });

  it('leaves an empty log when the end holds no whole line', async () => {
    const { file } = log('x'.repeat(5000));
    await trimLog(file, 4096);
    expect(statSync(file).size).toBe(0);
  });
});

describe('trimLog gives up when the log changes during the trim', () => {
  const changes = {
    'a line is added': (file) => appendFileSync(file, '{"n":100}\n'),
    'the file is cut': (file) => truncateSync(file, 10),
    'another file takes its name': (file) => { writeFileSync(`${file}.other`, readFileSync(file)); renameSync(`${file}.other`, file); },
  };

  it.each(Object.keys(changes))('%s', async (name) => {
    const { root, file } = log();
    let after;
    hooks.written = () => { hooks.written = null; changes[name](file); after = readFileSync(file, 'utf8'); };
    const rename = vi.fn();
    await trimLog(file, 4096, { rename });
    expect(after).toBeDefined();
    expect(rename).not.toHaveBeenCalled();
    expect(readFileSync(file, 'utf8')).toBe(after);
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });
});

describe('trimLog leaves what is not a regular file', () => {
  it('a link, and the file it points to', async () => {
    const { root, file } = log();
    const link = join(root, 'link.jsonl');
    symlinkSync(file, link);
    await trimLog(link, 10);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(rows(100));
    expect(readdirSync(root).sort()).toEqual(['link.jsonl', 'log.jsonl']);
  });

  it('a folder', async () => {
    const root = temp();
    const folder = join(root, 'log.jsonl');
    mkdirSync(folder);
    writeFileSync(join(folder, 'inside'), 'x');
    const rename = vi.fn();
    await trimLog(folder, 0, { rename });
    expect(rename).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual(['log.jsonl']);
  });

  it('a pipe, without waiting for a writer', () => {
    const root = temp();
    const pipe = join(root, 'log.jsonl');
    execFileSync('mkfifo', [pipe]);
    // In a child with a time limit: opening a pipe that nobody writes to would block the whole test process.
    const module = new URL('../trim-log.mjs', import.meta.url).href;
    const code = `const { trimLog } = await import(process.argv[1]); trimLog(process.argv[2], -1);`;
    execFileSync(process.execPath, ['--input-type=module', '-e', code, module, pipe], { timeout: 20_000 });
    expect(lstatSync(pipe).isFIFO()).toBe(true);
    expect(readdirSync(root)).toEqual(['log.jsonl']);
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
