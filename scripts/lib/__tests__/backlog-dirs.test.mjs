import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync, statSync, utimesSync, chmodSync } from 'node:fs';
import { join, delimiter, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolveBacklogDirs, listBacklogFiles, listBacklogEntries, checkExtraWritable } from '../backlog-dirs.cjs';
import { buildQueueCacheFile, buildQueueCacheKey } from '../build-queue-cache.mjs';
import { createClaimReader, createClaimSinks } from '../../operations/claim-io.mjs';
import { createResolveReader, createResolveSinks } from '../../operations/resolve-io.mjs';
import { claimOperation } from '../../operations/claim.mjs';
import { planClaim, shapeClaimRead } from '../../operations/claim.mjs';
import { resolveOperation, shapeResolveRead } from '../../operations/resolve.mjs';
import { advanceWhileRunning, startRun } from '../../operations/engine.mjs';
import { createRegistry } from '../../operations/registry.mjs';

let root, primary, extra;
const seed = (status = 'open', fields = '') => `---\n${fields.includes('kind:') ? '' : 'kind: story\n'}size: 2\nstatus: ${status}\ndateOpened: "2026-07-01"\n${fields}---\n# Demo\n\nBody.\n`;
beforeEach(() => {
  vi.stubEnv('WE_BACKLOG_EXTRA_DIRS', ''); delete process.env.WE_BACKLOG_EXTRA_DIRS;
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
  root = mkdtempSync(join(tmpdir(), 'backlog-dirs-'));
  primary = join(root, 'backlog'); extra = join(root, 'extra');
  mkdirSync(primary); mkdirSync(extra);
});

describe('FIX-A: extras stay locked until activation', () => {
  const locked = source => ({ dirs: [primary], missing: [], unreadable: [], invalid: [{ code: 'extra-dirs-locked', value: source }] });
  it('L1 environment requests return only the primary and a source-only lock diagnostic', () => {
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: extra } })).toEqual(locked('env'));
  });
  it('L2 settings-file and in-process config requests are locked without inspecting their entries', () => {
    const settings = join(root, 'scripts/settings'); mkdirSync(settings, { recursive: true });
    writeFileSync(join(settings, 'backlog-dirs.json'), JSON.stringify({ backlogExtraDirs: ['extra'] }));
    expect(resolveBacklogDirs({ root, primary, env: {} })).toEqual(locked('config'));
    expect(resolveBacklogDirs({ root, primary, env: {}, config: [extra] })).toEqual(locked('config'));
    const uninspectable = new Proxy([extra], { get(target, key) {
      if (key === '0' || key === Symbol.iterator) throw new Error('locked entries must not be inspected');
      return Reflect.get(target, key);
    } });
    expect(resolveBacklogDirs({ root, primary, env: {}, config: uninspectable })).toEqual(locked('config'));
  });
  it.each(['claim', 'resolve'])('L3 %s refuses locked extras before reading or writing a primary card', async verb => {
    const path = join(primary, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
    const before = sha(path), readText = vi.fn(() => { throw new Error('card must not be read'); });
    await expect(operation(verb, { root, env: { WE_BACKLOG_EXTRA_DIRS: extra }, readText, exec: vi.fn(), today: () => '2026-12-12' }))
      .rejects.toThrow(/backlog-dirs-incomplete: extra-dirs-locked/);
    expect(readText).not.toHaveBeenCalled(); expect(sha(path)).toBe(before);
  });
  it('L5 only an explicit in-process allowExtras true unlocks extra directories', () => {
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: extra }, allowExtras: true }).dirs).toEqual([primary, extra]);
  });
  it('L6 empty environment and config requests have no diagnostics', () => {
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: '' }, config: [extra] })).toEqual({ dirs: [primary], missing: [], unreadable: [], invalid: [] });
    expect(resolveBacklogDirs({ root, primary, env: {}, config: [] })).toEqual({ dirs: [primary], missing: [], unreadable: [], invalid: [] });
  });
});

describe('FIX-A: real Git dirty-file guard', () => {
  function dirtyRepo(repo) {
    mkdirSync(join(repo, 'backlog'), { recursive: true });
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'no-global-config'),
      GIT_AUTHOR_DATE: '2026-12-12T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-12T12:00:00Z' };
    const exec = (bin, args, opts) => execFileSync(bin, args, { ...opts, env, timeout: 5000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const git = args => exec('git', args, { cwd: repo, encoding: 'utf8' });
    git(['init', '--quiet']);
    git(['config', 'user.name', 'Fixture']);
    git(['config', 'user.email', ['fixture', 'invalid.test'].join(String.fromCharCode(64))]);
    git(['config', 'commit.gpgsign', 'false']);
    const path = join(repo, 'backlog/9001-demo.md'); writeFileSync(path, seed());
    git(['add', '--', 'backlog/9001-demo.md']); git(['commit', '--quiet', '-m', 'fixture']);
    writeFileSync(path, seed() + '\nModified before claim.\n');
    return { path, exec };
  }
  it('FIX-A: claim dirty check runs on the resolved file under a WE_BACKLOG_DIR override', async () => {
    const repo = join(root, 'separate-checkout'), { path, exec } = dirtyRepo(repo), before = sha(path);
    const opts = { root, env: { WE_BACKLOG_DIR: join(repo, 'backlog') }, config: [], exec, today: () => '2026-12-12' };
    await expect(operation('claim', opts)).rejects.toThrow(/has uncommitted edits/);
    expect(sha(path)).toBe(before);
    const { effect } = await operation('claim', opts, '9001', { force: true });
    await createClaimSinks({ root })[effect.type](effect.payload);
    expect(readFileSync(path, 'utf8')).toContain('status: active\n');
  });
  it('D3 default primary path still refuses a dirty card', async () => {
    const { path, exec } = dirtyRepo(root), before = sha(path);
    await expect(operation('claim', { root, env: {}, config: [], exec, today: () => '2026-12-12' })).rejects.toThrow(/has uncommitted edits/);
    expect(sha(path)).toBe(before);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

describe('FIX-A audit: primary overrides use the card owning checkout', () => {
  function checkout(status = 'open', symlink = false) {
    const repo = join(root, 'owning-checkout'), cards = join(repo, 'cards/nested');
    const state = join(repo, '.claude/skills/batch-backlog-items');
    mkdirSync(cards, { recursive: true }); mkdirSync(state, { recursive: true });
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(root, 'no-global-config'), GIT_AUTHOR_DATE: '2026-12-12T12:00:00Z',
      GIT_COMMITTER_DATE: '2026-12-12T12:00:00Z' };
    const exec = vi.fn((bin, args, opts) => {
      if (bin !== 'git' || !['init', 'config', 'add', 'commit', 'rev-parse', 'status'].includes(args[0])) {
        throw new Error('unexpected fixture command');
      }
      return execFileSync(bin, args, { ...opts, env, timeout: 5000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    });
    const git = args => exec('git', args, { cwd: repo, encoding: 'utf8' });
    git(['init', '--quiet']); git(['config', 'user.name', 'Fixture']);
    git(['config', 'user.email', ['fixture', 'invalid.test'].join(String.fromCharCode(64))]);
    git(['config', 'commit.gpgsign', 'false']);
    const path = join(cards, '9001-demo.md');
    writeFileSync(path, seed(status, 'scope:\n  - "we:allowed.js"\n'));
    git(['add', '--', 'cards/nested/9001-demo.md']); git(['commit', '--quiet', '-m', 'fixture']);
    writeFileSync(join(state, 'queued.json'), JSON.stringify({ queued: [] }));
    writeFileSync(join(state, 'prepare-hold.json'), JSON.stringify({ holds: [] }));
    const selected = symlink ? join(root, 'selected-cards') : cards;
    if (symlink) {
      mkdirSync(selected);
      symlinkSync(path, join(selected, '9001-demo.md'));
    }
    exec.mockClear();
    return { repo, cards, state, path, exec, opts: { root, env: { WE_BACKLOG_DIR: selected }, config: [], exec, today: () => '2026-12-12' } };
  }

  it.each(['queued', 'prepare-held'])('refuses an unforced claim of a primary override with the owner %s guard', async guard => {
    const f = checkout(), before = sha(f.path);
    if (guard === 'queued') writeFileSync(join(f.state, 'queued.json'), JSON.stringify({ queued: [{ num: '9001', at: '2026-12-12T12:00:00Z' }] }));
    else writeFileSync(join(f.state, 'prepare-hold.json'), JSON.stringify({ holds: [{ num: '9001', holder: 'owner-session', leaseUntil: '2026-12-13T12:00:00Z' }] }));
    await expect(operation('claim', f.opts)).rejects.toThrow(new RegExp(guard));
    expect(sha(f.path)).toBe(before);
  });

  it('uses the real card target to find owner holds and to probe dirty edits', async () => {
    const f = checkout('open', true), before = sha(f.path);
    writeFileSync(join(f.state, 'prepare-hold.json'), JSON.stringify({ holds: [{ num: '9001', holder: 'owner-session', leaseUntil: '2026-12-13T12:00:00Z' }] }));
    await expect(operation('claim', f.opts)).rejects.toThrow(/prepare-held/);
    expect(sha(f.path)).toBe(before);
    writeFileSync(join(f.state, 'prepare-hold.json'), JSON.stringify({ holds: [] }));
    writeFileSync(f.path, readFileSync(f.path, 'utf8') + '\nEdited target.\n');
    const dirtyBefore = sha(f.path);
    await expect(operation('claim', f.opts)).rejects.toThrow(/has uncommitted edits/);
    expect(sha(f.path)).toBe(dirtyBefore);
  });

  it.each([false, true])('refuses cross-checkout resolution before reconciliation (symlink=%s)', async symlink => {
    const f = checkout('active', symlink), before = sha(f.path);
    writeFileSync(join(f.repo, 'out-of-scope.js'), 'changed\n');
    const observedFiles = vi.fn(({ root: observedRoot }) => readdirSync(observedRoot).includes('out-of-scope.js') ? ['we:out-of-scope.js'] : []);
    await expect(operation('resolve', { ...f.opts, observedFiles })).rejects.toThrow(/cross-checkout-resolve/);
    expect(observedFiles).not.toHaveBeenCalled();
    expect(sha(f.path)).toBe(before);
  });

  it.each(['claim', 'resolve'])('%s refuses a primary override whose owning checkout cannot be determined', async verb => {
    const path = join(extra, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
    const before = sha(path);
    const exec = vi.fn(() => { throw new Error('fixture: not a git repository'); });
    await expect(operation(verb, { root, env: { WE_BACKLOG_DIR: extra }, config: [], exec, today: () => '2026-12-12', observedFiles: () => [] }))
      .rejects.toThrow(/not a git repository/);
    expect(sha(path)).toBe(before);
  });

  it.each(['', 'relative-root', '/one\n/two'])('refuses ambiguous or malformed owner output %j before running claim guards', async output => {
    const f = checkout(), before = sha(f.path), exec = vi.fn(() => output);
    await expect(operation('claim', { ...f.opts, exec })).rejects.toThrow(/backlog-owner-unknown/);
    expect(sha(f.path)).toBe(before);
  });
});

const resolve = (over = {}) => resolveBacklogDirs({ root, primary, env: {}, config: [], allowExtras: true, ...over });
const io = (over = {}) => ({ root, env: {}, config: [extra], allowExtras: true, exec: vi.fn(() => ''), today: () => '2026-12-12', ...over });
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

async function operation(verb, opts, ref = '9001', input = {}) {
  const reader = verb === 'claim' ? createClaimReader(opts) : createResolveReader(opts);
  const declaration = verb === 'claim' ? claimOperation({ readClaimContext: reader }) : resolveOperation({ readResolveContext: reader });
  const registry = createRegistry(); registry.register(declaration);
  const run = advanceWhileRunning(startRun({ op: declaration.name, id: `fixture-${verb}`, input: { ref, ...input }, registry }), { registry });
  return { run, reader, effect: Object.values(run.effects ?? {})[0] };
}

describe('Backlog dirs resolution (BD-1)', () => {
  it('T2 default is one dir, with no diagnostics', () => {
    expect(resolve()).toEqual({ dirs: [primary], missing: [], unreadable: [], invalid: [] });
  });
  it('T3 env wins over config; relative extras and each diagnostic are separate, without throwing', () => {
    const missing = join(root, 'missing'); const unreadable = join(root, 'file'); writeFileSync(unreadable, 'file');
    expect(resolve({ config: [missing], env: { WE_BACKLOG_EXTRA_DIRS: 'extra' } }).dirs).toEqual([primary, extra]);
    expect(resolve({ config: ['missing', 'file', 42, ''] })).toEqual({ dirs: [primary], missing: [missing], unreadable: [unreadable], invalid: [
      { code: 'entry-not-string', value: 42 }, { code: 'entry-empty', value: '' },
    ] });
  });
  it('T4 listing preserves readdir order and the first copy; mutation entries retain both', () => {
    const readdir = (dir) => dir === primary ? ['z.md', 'a.md', 'ignore.txt'] : ['a.md', 'b.md'];
    expect(listBacklogFiles([primary, extra], { readdir })).toEqual({ files: [
      { name: 'z.md', dir: primary, abs: join(primary, 'z.md') },
      { name: 'a.md', dir: primary, abs: join(primary, 'a.md') },
      { name: 'b.md', dir: extra, abs: join(extra, 'b.md') },
    ], shadowed: [{ name: 'a.md', dir: extra }] });
    expect(listBacklogEntries([primary, extra], { readdir }).map(e => e.name)).toEqual(['z.md', 'a.md', 'a.md', 'b.md']);
  });
  it('T5 uses the platform path delimiter and drops empty env segments', () => {
    expect(resolve({ env: { WE_BACKLOG_EXTRA_DIRS: `${delimiter}extra${delimiter}${delimiter}` } }).dirs).toEqual([primary, extra]);
  });
  it('T19 diagnoses config shape, malformed JSON, unreadable config, and silent absent config', () => {
    const path = join(root, 'scripts/settings/backlog-dirs.json'); mkdirSync(join(root, 'scripts/settings'), { recursive: true });
    const fromFile = () => resolveBacklogDirs({ root, primary, env: {} });
    expect(fromFile()).toEqual(resolve());
    writeFileSync(path, '{');
    expect(fromFile()).toEqual({ ...resolve(), invalid: [{ code: 'config-unparseable', value: path }] });
    rmSync(path); mkdirSync(path);
    expect(fromFile()).toEqual({ ...resolve(), invalid: [{ code: 'config-unreadable', value: path }] });
    expect(resolve({ config: 'bad' }).invalid).toEqual([{ code: 'config-not-array', value: 'bad' }]);
  });
  it('T19 deduplicates lexical and real paths, including primary aliases; an empty defined env suppresses config', () => {
    const alias = join(root, 'alias'); symlinkSync(extra, alias);
    const res = resolve({ config: ['extra', extra, `${extra}/`, alias, primary] });
    expect(res.dirs).toEqual([primary, extra]);
    expect(res.invalid.map(e => e.code)).toEqual(['duplicate', 'duplicate', 'duplicate', 'duplicate-of-primary']);
    expect(resolve({ config: [extra], env: { WE_BACKLOG_EXTRA_DIRS: '' } })).toEqual(resolve());
    expect(resolve({ config: [extra] }).dirs).toEqual([primary, extra]);
    writeFileSync(join(extra, '9001-demo.md'), seed());
    expect(createClaimReader(io({ config: ['extra', extra, alias] }))({ ref: '9001' }).found).toBe(true);
  });
  it('refuses an unreadable live listing rather than returning a partial candidate set', () => {
    expect(() => listBacklogEntries([primary, extra], { readdir: dir => { if (dir === extra) throw new Error('unreadable'); return ['9001-demo.md']; } })).toThrow('unreadable');
  });
});

it.each(['active', 'preparing'])('T1 an item in the extra dir is listed, claimed as %s and resolved in place', async as => {
  const path = join(extra, '9001-demo.md'); writeFileSync(path, seed());
  expect(listBacklogFiles(resolve({ config: [extra] }).dirs).files).toEqual([{ name: '9001-demo.md', dir: extra, abs: path }]);
  const opts = io();
  for (const verb of ['claim', 'resolve']) {
    if (verb === 'resolve' && as === 'preparing') {
      const { planResolve } = await import('../../operations/resolve.mjs');
      expect(() => planResolve(shapeResolveRead(createResolveReader(opts)({ ref: '9001' })))).toThrow(/only an in-flight/);
      writeFileSync(path, seed('active'));
    }
    const { run } = await operation(verb, opts, '9001', verb === 'claim' ? { as } : {});
    const raw = run.findings.read;
    expect(raw.ownerDir).toBe(extra); expect(raw.abs).toBe(path); expect(raw.rel).toBe('extra/9001-demo.md');
    const effect = run.effects[0];
    expect(effect.payload.ownerDir).toBe(extra);
    const sinks = verb === 'claim' ? createClaimSinks({ root }) : createResolveSinks({ root });
    await sinks[effect.type](effect.payload);
    expect(readFileSync(path, 'utf8')).toContain(`status: ${verb === 'claim' ? as : 'resolved'}\n`);
    expect(readFileSync(path, 'utf8')).toContain(`${verb === 'claim' ? 'dateStarted' : 'dateResolved'}: "2026-12-12"`);
    expect(readdirSync(primary)).toEqual([]);
  }
  expect(opts.exec).toHaveBeenCalledWith('git', ['status', '--porcelain', '--', '9001-demo.md'], expect.objectContaining({ cwd: extra }));
});

it.each(['same-dir', 'cross-dir', 'same-name'])('T12 operation claim and resolve refuse %s ambiguity without writing', async mode => {
  const a = join(primary, '9001-a.md'), b = join(mode === 'same-dir' ? primary : extra, mode === 'same-name' ? '9001-a.md' : '9001-b.md');
  writeFileSync(a, seed()); writeFileSync(b, seed()); const before = [sha(a), sha(b)];
  for (const create of [createClaimReader, createResolveReader]) expect(create(io())({ ref: '9001' })).toEqual({ found: false });
  expect([sha(a), sha(b)]).toEqual(before);
});

it.each(['1', '#1', '001', '001-demo'])('T12 preserves unique normalized reference %s', ref => {
  writeFileSync(join(extra, '001-demo.md'), seed());
  for (const create of [createClaimReader, createResolveReader]) expect(create(io())({ ref }).id).toBe('001');
});

it('T17 resolves an extra epic only when children in the primary dir are terminal', async () => {
  writeFileSync(join(extra, '9001-demo.md'), seed('active', 'kind: epic\n'));
  writeFileSync(join(primary, '9002-child.md'), seed('parked', 'parent: "9001"\n'));
  const raw = createResolveReader(io())({ ref: '9001' });
  expect(raw.openChildren).toEqual([{ num: '9002', status: 'parked' }]);
  const { planResolve } = await import('../../operations/resolve.mjs');
  expect(() => planResolve(shapeResolveRead(raw))).toThrow(/open child/);
});

it.each(['claim', 'resolve'])('T18 %s primary payload has no ownerDir', async verb => {
  writeFileSync(join(primary, '9001-demo.md'), seed(verb === 'claim' ? 'open' : 'active'));
  const { run } = await operation(verb, io({ config: [] }));
  expect(run.findings.read).not.toHaveProperty('ownerDir');
  expect(run.effects[0].payload).not.toHaveProperty('ownerDir');
});

it('T18 writable check refuses with a relative identity, and never leaks the host path', () => {
  const abs = join(extra, '9001-demo.md'); const access = vi.fn(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
  expect(() => checkExtraWritable(abs, { access })).toThrow(expect.objectContaining({ cause: 'extra-dir-unwritable' }));
  try { checkExtraWritable(abs, { access }); } catch (err) { expect(err.message).toContain('extra/9001-demo.md'); expect(err.message).not.toContain(root); }
});

it.each(['claim', 'resolve'])('T18 operation %s refuses read-only extras through its real sink', async verb => {
  const path = join(extra, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
  const before = sha(path), { run } = await operation(verb, io());
  const sinks = verb === 'claim' ? createClaimSinks({ root }) : createResolveSinks({ root });
  chmodSync(extra, 0o555);
  try {
    await expect(sinks[run.effects[0].type](run.effects[0].payload)).rejects.toMatchObject({ cause: 'extra-dir-unwritable' });
    expect(sha(path)).toBe(before);
  } finally { chmodSync(extra, 0o755); }
});

it.each(['claim', 'resolve'])('T18 operation %s retains lane-guard for an extra under a primary checkout', async verb => {
  const primaryExtra = join(root, 'frontierui/backlog'); mkdirSync(primaryExtra, { recursive: true });
  const laneRoot = join(root, '.lanes/web-everything/lane-fixture'); mkdirSync(join(laneRoot, 'backlog'), { recursive: true });
  const path = join(primaryExtra, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
  const before = sha(path), { run } = await operation(verb, io({ root: laneRoot, config: [primaryExtra] }));
  const sinks = verb === 'claim' ? createClaimSinks({ root: laneRoot }) : createResolveSinks({ root: laneRoot });
  await expect(sinks[run.effects[0].type](run.effects[0].payload)).rejects.toMatchObject({ cause: 'lane-guard' });
  expect(sha(path)).toBe(before);
});

it('T11 preserves the exact single-dir cache hash/key, and fingerprints every extra file', () => {
  const configPath = join(root, 'config.json'); writeFileSync(configPath, '{}');
  writeFileSync(join(extra, 'a.md'), 'older'); writeFileSync(join(extra, 'b.md'), 'newer');
  utimesSync(join(extra, 'a.md'), 1000000000, 1000000000); utimesSync(join(extra, 'b.md'), 1000009000, 1000009000);
  const opts = { backlogDir: extra, configPath };
  const single = buildQueueCacheKey(opts);
  expect(JSON.parse(single)).toEqual([extra, statSync(extra).mtimeMs, 2, statSync(join(extra, 'b.md')).mtimeMs, 10, statSync(configPath).mtimeMs, false]);
  expect(basename(buildQueueCacheFile(extra))).toBe(`${createHash('sha1').update(extra).digest('hex')}.json`);
  expect(buildQueueCacheFile([extra])).toBe(buildQueueCacheFile(extra));
  const multi = { ...opts, dirs: [primary, extra] }; const key = buildQueueCacheKey(multi);
  writeFileSync(join(extra, 'a.md'), 'OLDER'); utimesSync(join(extra, 'a.md'), 1000001000, 1000001000);
  expect(buildQueueCacheKey(opts)).toBe(single);
  expect(buildQueueCacheKey(multi)).not.toBe(key);
  expect(buildQueueCacheKey({ ...multi, dirs: [extra, primary] })).not.toBe(buildQueueCacheKey(multi));
});

describe('S1 audit: mutation evidence must be complete', () => {
  it.each(['claim', 'resolve'])('%s refuses missing, unreadable and invalid extras without changing the primary card', verb => {
    const path = join(primary, '9001-demo.md');
    writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
    const before = sha(path);
    const unreadable = join(root, 'not-a-directory'); writeFileSync(unreadable, 'file');
    const create = verb === 'claim' ? createClaimReader : createResolveReader;
    for (const config of [[join(root, 'missing')], [unreadable], [42], [''], 'invalid']) {
      expect(() => create(io({ config }))({ ref: '9001' })).toThrow(/backlog-dirs-incomplete/);
      expect(sha(path)).toBe(before);
    }
  });

  it('resolve refuses a full slug when another directory has the same numeric ID', () => {
    const a = join(primary, '9001-demo.md'), b = join(extra, '9001-other.md');
    writeFileSync(a, seed('active')); writeFileSync(b, seed('active'));
    const before = [sha(a), sha(b)];
    expect(createResolveReader(io())({ ref: '9001-demo' })).toEqual({ found: false });
    expect([sha(a), sha(b)]).toEqual(before);
  });

  it.each(['queued', 'prepare-held'])('claim respects the extra checkout\'s %s ownership guard', guard => {
    const ownerRoot = join(root, 'delivery'), ownerDir = join(ownerRoot, 'backlog');
    const stateDir = join(ownerRoot, '.claude/skills/batch-backlog-items');
    mkdirSync(ownerDir, { recursive: true }); mkdirSync(stateDir, { recursive: true });
    const path = join(ownerDir, '9001-demo.md'); writeFileSync(path, seed());
    writeFileSync(join(stateDir, 'queued.json'), JSON.stringify({ queued: guard === 'queued' ? [{ num: '9001', at: '2026-12-12T12:00:00Z' }] : [] }));
    const leaseUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // Relative to the frozen test clock.
    writeFileSync(join(stateDir, 'prepare-hold.json'), JSON.stringify({ holds: guard === 'prepare-held' ? [{ num: '9001', holder: 'owner-session', leaseUntil }] : [] }));
    const before = sha(path);
    const raw = createClaimReader(io({ config: [ownerDir] }))({ ref: '9001' });
    expect(() => planClaim(shapeClaimRead(raw))).toThrow(new RegExp(guard));
    expect(sha(path)).toBe(before);
  });
});
