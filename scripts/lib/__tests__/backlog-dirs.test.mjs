import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, statSync, utimesSync, chmodSync } from 'node:fs';
import { join, delimiter, basename, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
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
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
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
  });
  it('refuses an unreadable live listing rather than returning a partial candidate set', () => {
    expect(() => listBacklogEntries([primary, extra], { readdir: dir => { if (dir === extra) throw new Error('unreadable'); return ['9001-demo.md']; } })).toThrow('unreadable');
  });
});

it.each(['same-dir', 'cross-dir', 'same-name'])('T12 operation claim and resolve refuse %s ambiguity without writing', async mode => {
  const a = join(primary, '9001-a.md'), b = join(mode === 'same-dir' ? primary : extra, mode === 'same-name' ? '9001-a.md' : '9001-b.md');
  writeFileSync(a, seed()); writeFileSync(b, seed()); const before = [sha(a), sha(b)];
  for (const create of [createClaimReader, createResolveReader]) expect(create(io())({ ref: '9001' })).toEqual({ found: false });
  expect([sha(a), sha(b)]).toEqual(before);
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
  it('retains POSIX backslash filenames in duplicate-ID and open-child refusals without admitting path traversal', async () => {
    const card = join(primary, '9001-demo.md');
    const duplicateName = '9001-other\\copy.md', childName = '9002-child\\slice.md';
    const duplicate = join(primary, duplicateName), child = join(primary, childName);
    writeFileSync(card, seed('active')); writeFileSync(duplicate, seed('active'));
    const before = [sha(card), sha(duplicate)];
    const opts = io({ config: [] });
    const names = ['9001-demo.md', duplicateName];
    const readdir = () => [...names, '../9003-outside.md', 'nested/9004-hidden.md', 'ignore.txt', '.md'];
    expect.soft(listBacklogEntries([primary], { readdir }).map(entry => entry.name)).toEqual(names);
    expect.soft(listBacklogFiles([primary], { readdir }).files.map(entry => entry.name)).toEqual(names);
    for (const create of [createClaimReader, createResolveReader]) {
      expect.soft(create(opts)({ ref: '9001' })).toEqual({ found: false });
    }
    expect.soft(createResolveReader(opts)({ ref: '9001-demo' })).toEqual({ found: false });
    expect.soft([sha(card), sha(duplicate)]).toEqual(before);

    rmSync(duplicate);
    writeFileSync(card, seed('active', 'kind: epic\n'));
    writeFileSync(child, seed('open', 'parent: "9001"\n'));
    const epicBefore = [sha(card), sha(child)];
    expect.soft(createResolveReader(opts)({ ref: '9001' }).openChildren).toEqual([{ num: '9002', status: 'open' }]);
    await expect.soft(operation('resolve', opts)).rejects.toThrow(/epic with 1 open child/);
    expect.soft([sha(card), sha(child)]).toEqual(epicBefore);
  });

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
});


const refusal = verb => `backlog-cross-checkout-locked: refusing ${verb}; the card is not in this checkout's backlog/ and cross-checkout mutation is off until BACKLOG-CLAIM-IO-HARDEN. Run it from the checkout that owns the card.`;
// All git state, identity, configuration and timestamps belong to the temporary fixture.
function fixtureGit(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    env: { PATH: process.env.PATH, TMPDIR: tmpdir(), HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_AUTHOR_DATE: '2026-12-12T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-12T12:00:00Z', TZ: 'UTC' } });
}
function committedCard(repo, status = 'open') {
  mkdirSync(join(repo, 'backlog'), { recursive: true });
  const card = join(repo, 'backlog/9001-demo.md'); writeFileSync(card, seed(status));
  for (const args of [['init', '-q'], ['config', 'user.name', 'Fixture'],
    ['config', 'user.email', ['fixture', 'example.invalid'].join(String.fromCharCode(64))],
    ['config', 'commit.gpgsign', 'false'], ['add', '--', 'backlog/9001-demo.md'], ['commit', '-qm', 'fixture']]) fixtureGit(repo, args);
  return card;
}
function caught(fn) {
  try { fn(); } catch (error) { return error; }
  throw new Error('expected a refusal');
}

describe('FIX-A R2: cross-checkout mutation is refused', () => {
  let outside, foreignCard;
  beforeEach(() => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    outside = mkdtempSync(join(tmpdir(), 'backlog-foreign-'));
    foreignCard = committedCard(outside);
    const state = join(outside, '.claude/skills/batch-backlog-items'); mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'queued.json'), JSON.stringify({ queued: [{ num: '9001', at: '2026-12-12T12:00:00Z' }] }));
  });
  afterEach(() => { vi.restoreAllMocks(); rmSync(outside, { recursive: true, force: true }); });

  for (const verb of ['claim', 'resolve']) it(`X${verb === 'claim' ? 1 : 2} ${verb} refuses a WE_BACKLOG_DIR outside this checkout`, () => {
    if (verb === 'resolve') writeFileSync(foreignCard, seed('active', 'scope: ["we:scripts/example.mjs"]\n'));
    const alias = join(root, 'alias'); symlinkSync(join(outside, 'backlog'), alias);
    const before = sha(foreignCard);
    for (const form of ['absolute', 'relative', 'alias', 'missing', 'env-after']) {
      const env = {}, exec = vi.fn(() => ''), observedFiles = vi.fn(() => []), listFiles = vi.fn(readdirSync);
      const readText = vi.fn(path => readFileSync(path, 'utf8'));
      const create = verb === 'claim' ? createClaimReader : createResolveReader;
      const override = { absolute: join(outside, 'backlog'), relative: relative(process.cwd(), join(outside, 'backlog')),
        alias, missing: join(root, 'missing'), 'env-after': join(outside, 'backlog') }[form];
      if (form !== 'env-after') env.WE_BACKLOG_DIR = override;
      const reader = create(io({ env, config: [], exec, observedFiles, readText, listFiles }));
      env.WE_BACKLOG_DIR = override;
      const error = caught(() => reader({ ref: '9001' }));
      expect(error.message, form).toBe(refusal(verb));
      expect(error.cause).toBe('backlog-cross-checkout-locked');
      expect(exec).not.toHaveBeenCalled(); expect(observedFiles).not.toHaveBeenCalled();
      expect(readText).not.toHaveBeenCalled(); expect(listFiles).not.toHaveBeenCalled();
      expect(sha(foreignCard)).toBe(before);
    }
  });

  it('X3a same-checkout claim and resolve still work', async () => {
    const card = committedCard(root);
    for (const env of [{}, { WE_BACKLOG_DIR: primary }]) {
      writeFileSync(card, seed());
      const opts = io({ config: [], env });
      for (const verb of ['claim', 'resolve']) {
        const { run, effect } = await operation(verb, opts);
        expect(run.findings.read.id).toBe('9001'); expect(effect).toBeDefined();
        const sinks = verb === 'claim' ? createClaimSinks({ root }) : createResolveSinks({ root });
        await sinks[effect.type](effect.payload);
      }
      expect(readFileSync(card, 'utf8')).toContain('status: resolved\n');
    }
  });

  it('X3b same-checkout aliases are normalized to this checkout\'s backlog', async () => {
    committedCard(root);
    const alias = join(root, 'alias'); symlinkSync(primary, alias);
    for (const override of [relative(process.cwd(), primary), alias]) {
      const exec = vi.fn((command, args, opts) => fixtureGit(opts.cwd, args));
      const { run } = await operation('claim', io({ config: [], env: { WE_BACKLOG_DIR: override }, exec }));
      expect(run.findings.read.abs).toBe(join(primary, '9001-demo.md'));
      expect(exec).toHaveBeenCalledWith('git', ['status', '--porcelain', '--', 'backlog/9001-demo.md'], { cwd: root, encoding: 'utf8' });
    }
  });

  it('FIX-B R3: the claim dirty probe holds when GIT_CEILING_DIRECTORIES names the checkout root', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'claim-ceiling-')));
    try {
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      const cleanEnv = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
        GIT_AUTHOR_DATE: '2026-12-12T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-12T12:00:00Z', TZ: 'UTC' };
      for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CEILING_DIRECTORIES']) delete cleanEnv[key];
      const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: cleanEnv, timeout: 10000, maxBuffer: 1024 * 1024 });
      const card = join(root, 'backlog/9001-demo.md');
      mkdirSync(join(root, 'backlog')); writeFileSync(card, seed());
      for (const args of [['init', '-q'], ['config', 'user.name', ['Fix', 'ture'].join('')],
        ['config', 'user.email', ['fixture', 'example.invalid'].join(String.fromCharCode(64))],
        ['config', 'commit.gpgsign', 'false'], ['add', '--', 'backlog/9001-demo.md'], ['commit', '-qm', 'fixture']]) git(args);
      writeFileSync(card, `${seed()}\nUncommitted body edit.\n`);
      const before = sha(card);
      const exec = (cmd, args, opts) => execFileSync(cmd, args, { ...opts,
        env: { ...cleanEnv, GIT_CEILING_DIRECTORIES: root }, timeout: 10000, maxBuffer: 1024 * 1024 });
      const opts = { root, env: {}, config: [], exec, today: () => '2026-12-12' };
      expect(createClaimReader(opts)({ ref: '9001' }).dirty).toBe(true);
      await expect(operation('claim', opts)).rejects.toThrow(/has uncommitted edits/);
      expect(sha(card)).toBe(before);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('X4 extras are refused for claim and resolve even with allowExtras', () => {
    const alias = join(root, 'alias'); symlinkSync(extra, alias);
    const nested = join(root, 'delivery/backlog'); mkdirSync(nested, { recursive: true });
    const state = join(root, 'delivery/.claude/skills/batch-backlog-items'); mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'queued.json'), '{"queued":[{"num":"9001"}]}');
    for (const mode of ['plain', 'nested', 'symlink']) {
      const dir = mode === 'nested' ? nested : extra, card = join(dir, '9001-demo.md');
      if (mode === 'symlink') { rmSync(card); symlinkSync(foreignCard, card); }
      else writeFileSync(card, seed('active'));
      const before = sha(card);
      for (const verb of ['claim', 'resolve']) {
        const exec = vi.fn(() => ''), observedFiles = vi.fn(() => []), readText = vi.fn(path => readFileSync(path, 'utf8'));
        const create = verb === 'claim' ? createClaimReader : createResolveReader;
        const reader = create(io({ config: mode === 'plain' ? ['extra', extra, alias] : [dir], exec, observedFiles, readText }));
        expect(caught(() => reader({ ref: '9001' })).message).toBe(refusal(verb));
        expect(exec).not.toHaveBeenCalled(); expect(observedFiles).not.toHaveBeenCalled(); expect(readText).not.toHaveBeenCalled();
        expect(sha(card)).toBe(before);
      }
      if (mode === 'nested') rmSync(card);
    }
  });

  it('X5 a symlinked card in this checkout\'s backlog is refused', () => {
    symlinkSync(foreignCard, join(primary, '9001-demo.md'));
    const before = sha(foreignCard);
    for (const verb of ['claim', 'resolve']) {
      const exec = vi.fn(() => ''), observedFiles = vi.fn(() => []), readText = vi.fn(path => readFileSync(path, 'utf8'));
      const create = verb === 'claim' ? createClaimReader : createResolveReader;
      expect(caught(() => create(io({ config: [], exec, observedFiles, readText }))({ ref: '9001' })).message).toBe(refusal(verb));
      expect(exec).not.toHaveBeenCalled(); expect(observedFiles).not.toHaveBeenCalled(); expect(readText).not.toHaveBeenCalled();
      expect(sha(foreignCard)).toBe(before);
    }
  });

  it('X6 the refusal message is stable and carries no path', () => {
    writeFileSync(join(extra, '9001-demo.md'), seed()); symlinkSync(foreignCard, join(primary, '9001-demo.md'));
    for (const verb of ['claim', 'resolve']) {
      const create = verb === 'claim' ? createClaimReader : createResolveReader;
      const cases = [{ env: { WE_BACKLOG_DIR: join(outside, 'backlog') } }, { env: { WE_BACKLOG_DIR: join(root, 'missing') } },
        { config: [extra], listFiles: dir => dir === primary ? [] : ['9001-demo.md'] }, { config: [] }];
      for (const opts of cases) {
        const error = caught(() => create(io(opts))({ ref: '9001' }));
        expect(error.message).toBe(refusal(verb)); expect(error.cause).toBe('backlog-cross-checkout-locked');
        for (const path of [root, tmpdir(), outside, extra]) expect(error.message).not.toContain(path);
      }
    }
  });

  it('D3 dirty default card refuses a claim and leaves its bytes unchanged', async () => {
    const card = committedCard(root); writeFileSync(card, seed('open', 'priority: high\n'));
    const before = sha(card), exec = vi.fn((command, args, opts) => fixtureGit(opts.cwd, args));
    await expect(operation('claim', io({ config: [], exec }))).rejects.toThrow(/uncommitted edits/);
    expect(sha(card)).toBe(before);
  });

  it('refuses non-ENOENT lstat failures before reading or probing a card', () => {
    writeFileSync(join(primary, '9001-demo.md'), seed());
    for (const create of [createClaimReader, createResolveReader]) {
      const readText = vi.fn(), exec = vi.fn(), observedFiles = vi.fn();
      const lstat = vi.fn(() => { throw Object.assign(new Error('unreadable metadata'), { code: 'EACCES' }); });
      expect(() => create(io({ config: [], readText, exec, observedFiles, lstat }))({ ref: '9001' })).toThrow(/backlog-cross-checkout-locked/);
      expect(readText).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled(); expect(observedFiles).not.toHaveBeenCalled();
    }
  });
});

describe('FIX-A: extras stay locked until activation', () => {
  const locked = source => ({ dirs: [primary], missing: [], unreadable: [], invalid: [{ code: 'extra-dirs-locked', value: source }] });
  it('L1 a non-empty env request yields only primary and a source-only lock diagnostic', () => {
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: extra } })).toEqual(locked('env'));
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: join(root, 'missing') } })).toEqual(locked('env'));
  });
  it('L2 config and settings-file requests stay locked with unchanged shape diagnostics', () => {
    const path = join(root, 'scripts/settings/backlog-dirs.json'); mkdirSync(join(root, 'scripts/settings'), { recursive: true });
    writeFileSync(path, '{"backlogExtraDirs":["extra"]}');
    expect(resolveBacklogDirs({ root, primary, env: {} })).toEqual(locked('config'));
    expect(resolveBacklogDirs({ root, primary, env: {}, config: [extra] })).toEqual(locked('config'));
  });
  it.each(['claim', 'resolve'])('L3 %s refuses a locked extras request before any card read or write', verb => {
    const card = join(primary, '9001-demo.md'); writeFileSync(card, seed(verb === 'claim' ? 'open' : 'active'));
    const before = sha(card), readText = vi.fn(), exec = vi.fn(), observedFiles = vi.fn();
    const create = verb === 'claim' ? createClaimReader : createResolveReader;
    expect(() => create(io({ env: { WE_BACKLOG_EXTRA_DIRS: extra }, allowExtras: false, readText, exec, observedFiles }))({ ref: '9001' })).toThrow(/backlog-dirs-incomplete: extra-dirs-locked/);
    expect(sha(card)).toBe(before); expect(readText).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled(); expect(observedFiles).not.toHaveBeenCalled();
  });
  it('L5 an in-process true unlocks extras', () => {
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: extra }, allowExtras: true }).dirs).toEqual([primary, extra]);
  });
  it('L1b truthy non-boolean arguments cannot unlock extras', () => {
    for (const allowExtras of [false, 'true', 1, null]) expect(resolveBacklogDirs({ root, primary, env: {}, config: [extra], allowExtras })).toEqual(locked('config'));
  });
  it('L6 empty env segments and empty config produce no diagnostics', () => {
    const expected = { dirs: [primary], missing: [], unreadable: [], invalid: [] };
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: '' }, config: [extra] })).toEqual(expected);
    expect(resolveBacklogDirs({ root, primary, env: { WE_BACKLOG_EXTRA_DIRS: delimiter } })).toEqual(expected);
    expect(resolveBacklogDirs({ root, primary, env: {}, config: [] })).toEqual(expected);
  });
});
