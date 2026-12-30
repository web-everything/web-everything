/** Size admission files the split card with this checkout's own program; the target lane is data. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createSizeAdmissionRunner } from '../pr-size-admission.mjs';
import { resolveOperation } from '../../operations/operation-bindings.mjs';
import { checkedFilingRoot } from '../../operations/file-item-io.mjs';

let base;
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'size-own-code-')));
  vi.stubEnv('CONVEYOR_QUEUE_FILE', join(base, 'queue.json'));
  vi.stubEnv('OPERATION_RUNS_DIR', join(base, 'runs'));
  vi.stubEnv('OPERATION_CALLS_DIR', '');
  // This checkout counts as current: the freshness check of a filing program would otherwise fetch from origin.
  vi.stubEnv('WE_DAEMON_MANAGED_CLONE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const cards = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.md')) : []);

// The origin is a path that does not exist: it names the repository, and nothing can be fetched from it.
function makeLane(slug = 'web-everything/web-everything', { backlog = true } = {}) {
  const lane = join(base, 'lane-1');
  mkdirSync(join(lane, 'scripts', 'operations'), { recursive: true });
  if (backlog) mkdirSync(join(lane, 'backlog'));
  writeFileSync(join(lane, 'scripts', 'operations', 'run.mjs'),
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(base, 'mark'))}, 'ran');\nconsole.log('{}');\n`);
  execFileSync('git', ['init', '-q'], { cwd: lane });
  execFileSync('git', ['remote', 'add', 'origin', join(base, 'remotes', `${slug}.git`)], { cwd: lane });
  return lane;
}

const admit = (lane) => createSizeAdmissionRunner({
  cwd: lane,
  diffStat: () => ({ text: '301\t0\tpackages/made-up/index.mjs\0', sha: 'a'.repeat(40), baseSha: 'b'.repeat(40) }),
  lookupSplitCard: () => null,
  publishSplitCard: async () => ({ batched: true, batchRef: 'lane/card-batch-filing-1' }),
})({ ref: 'lane/made-up', base: 'main', sha: 'a'.repeat(40), body: 'Made up.', repo: 'made-up/repo' });

describe('size admission split-card filing', () => {
  it('runs this checkout\'s file-item and files into the target lane', async () => {
    const lane = makeLane();
    const result = await admit(lane);

    expect(existsSync(join(base, 'mark'))).toBe(false);
    const filed = cards(join(lane, 'backlog'));
    expect(filed).toHaveLength(1);
    expect(readFileSync(join(lane, 'backlog', filed[0]), 'utf8')).toContain('size-split-key:');
    expect(result.body).toMatch(/split card \w+ filed/);
    expect(existsSync(join(base, 'queue.json'))).toBe(true);
    // The call log is the filing program's own.
    expect(existsSync(join(lane, '.operations'))).toBe(false);
  }, 90_000);

  it('files nothing for a lane of another repository, whatever its folders are', async () => {
    const lane = makeLane('plateauapp/plateau-app');
    const result = await admit(lane);

    expect(cards(join(lane, 'backlog'))).toHaveLength(0);
    expect(existsSync(join(base, 'queue.json'))).toBe(false);
    expect(result.body).toContain('split card not filed (file-item failed)');
  }, 90_000);

  it('files nothing when the backlog folder is not inside the lane', async () => {
    const lane = makeLane(undefined, { backlog: false });
    const outside = join(base, 'outside');
    mkdirSync(outside);
    symlinkSync(outside, join(lane, 'backlog'));
    const result = await admit(lane);

    expect(cards(outside)).toHaveLength(0);
    expect(existsSync(join(base, 'queue.json'))).toBe(false);
    expect(result.body).toContain('split card not filed (file-item failed)');
  }, 90_000);
});

describe('file-item root named by a caller', () => {
  it('accepts an absolute path that is its own real path', () => {
    vi.stubEnv('WE_FILE_ITEM_ROOT', makeLane());
    expect(() => resolveOperation('file-item')).not.toThrow();
  });

  it.each(['relative', 'link', 'missing', 'blank'])('refuses a %s root', (kind) => {
    const lane = makeLane();
    const link = join(base, 'link');
    symlinkSync(lane, link);
    vi.stubEnv('WE_FILE_ITEM_ROOT', { relative: relative(process.cwd(), lane), link, missing: join(base, 'none'), blank: '  ' }[kind]);
    expect(() => resolveOperation('file-item')).toThrow(/WE_FILE_ITEM_ROOT must be an absolute path that is its own real path/);
  });

  it.each(['linked', 'absent'])('refuses a checkout whose backlog folder is %s', (kind) => {
    const lane = makeLane(undefined, { backlog: false });
    if (kind === 'linked') {
      mkdirSync(join(base, 'outside'));
      symlinkSync(join(base, 'outside'), join(lane, 'backlog'));
    }
    vi.stubEnv('WE_FILE_ITEM_ROOT', lane);
    expect(() => resolveOperation('file-item')).toThrow(/not inside the named checkout/);
  });

  it('refuses a checkout of another repository', () => {
    vi.stubEnv('WE_FILE_ITEM_ROOT', makeLane('plateauapp/plateau-app'));
    expect(() => resolveOperation('file-item')).toThrow(/not filed for this repository/);
  });

  it('refuses a folder further down in a checkout, though it has a backlog of its own', () => {
    const inner = join(makeLane(), 'inner');
    mkdirSync(join(inner, 'backlog'), { recursive: true });
    expect(() => checkedFilingRoot(inner)).toThrow(/not the top of a checkout/);
  });

  it('asks the named folder for its origin, whatever git variables are set', () => {
    const ours = makeLane();
    const other = join(base, 'other');
    mkdirSync(join(other, 'backlog'), { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: other });
    execFileSync('git', ['remote', 'add', 'origin', join(base, 'remotes', 'made-up', 'repo.git')], { cwd: other });
    vi.stubEnv('GIT_DIR', join(ours, '.git'));
    expect(() => checkedFilingRoot(other)).toThrow(/not filed for this repository/);
  });

  // The protected checkouts are the ones beside the running program, whatever root a caller names.
  const checkout = (...parts) => {
    const dir = join(base, 'ws', ...parts);
    mkdirSync(join(dir, 'backlog'), { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', join(base, 'remotes', 'web-everything', 'web-everything.git')], { cwd: dir });
    return dir;
  };
  const programRoot = () => join(base, 'ws', '.lanes', 'web-everything', 'lane-1');

  it.each(['webeverything', 'webeverything/sub'])('refuses a shared primary checkout: %s', (path) => {
    const root = checkout(...path.split('/'));
    expect(() => checkedFilingRoot(root, { programRoot: programRoot() })).toThrow(/shared primary checkout/);
  });

  it('accepts another lane of the same workspace', () => {
    const root = checkout('.lanes', 'web-everything', 'lane-2');
    expect(checkedFilingRoot(root, { programRoot: programRoot() })).toBe(root);
  });

  it('refuses a lane path spelled in another letter case', (context) => {
    const lane = makeLane();
    const other = join(base, 'LANE-1');
    if (!existsSync(other)) context.skip(); // this disk tells letter case apart
    expect(() => checkedFilingRoot(other)).toThrow(/its own real path/);
    expect(checkedFilingRoot(lane)).toBe(lane);
  });
});
