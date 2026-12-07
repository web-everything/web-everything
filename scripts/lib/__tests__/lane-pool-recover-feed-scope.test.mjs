import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emitFullPoolNeedsYou } from '../lane-pool-recover.mjs';
// Load the real feed dependency during collection, before the per-case timeout starts.
import '../../operations/needs-you-feed.mjs';

let root, home, canonicalRoot, canonicalPool, scratchPool, defaultFeed, publish, log;
const at = '2026-11-30T10:00:00.000Z';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at));
  root = mkdtempSync(join(tmpdir(), 'lane-feed-scope-'));
  home = join(root, 'home');
  canonicalRoot = join(home, 'workspace', '.lanes');
  canonicalPool = join(canonicalRoot, 'web-everything');
  scratchPool = join(root, 'scratch', 'web-everything');
  defaultFeed = join(home, 'workspace', '.operations', 'handoff', 'needs-you-events.jsonl');
  mkdirSync(canonicalPool, { recursive: true });
  mkdirSync(scratchPool, { recursive: true });
  mkdirSync(join(home, 'workspace', '.operations', 'handoff'), { recursive: true });
  publish = vi.fn();
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function emit(options = {}) {
  return emitFullPoolNeedsYou({
    repoName: 'web-everything', poolDir: scratchPool, diagnosis: { summary: 'Full pool: dirty: 2' },
    publish, home, env: {}, file: {}, log, ...options,
  });
}

function suppressed(poolDir = scratchPool) {
  expect(publish).not.toHaveBeenCalled();
  expect(log.mock.calls).toEqual([[`lane-pool recovery: attention suppressed: non-canonical pool ${poolDir}`]]);
}

function published(path) {
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({
    key: 'lane-pool-full:web-everything', repo: 'web-everything', at,
  }), { path });
  expect(log).not.toHaveBeenCalled();
}

function unreadable(path) {
  return candidate => {
    if (candidate === path) throw Object.assign(new Error('fixture access denied'), { code: 'EACCES' });
    return realpathSync(candidate);
  };
}

describe('FLOW-MSG-028 full-pool feed scope', () => {
  it('an empty caller env cannot hide ambient VITEST or WE_UNDER_TEST from the publishing refusal', async () => {
    const realpath = vi.fn(realpathSync);
    const assertRefused = async () => {
      await emit({ poolDir: canonicalPool, publish: undefined, env: {}, realpath });
      expect(log.mock.calls).toEqual([['lane-pool recovery: attention publish failed: test attention publishing requires a private WE_NEEDS_YOU_FEED']]);
      expect(realpath).not.toHaveBeenCalled();
      expect(existsSync(defaultFeed)).toBe(false);
    };
    try {
      vi.stubEnv('WE_NEEDS_YOU_FEED', undefined);
      vi.stubEnv('VITEST', 'true');
      vi.stubEnv('WE_UNDER_TEST', undefined);
      await assertRefused();
      log.mockClear();
      vi.stubEnv('VITEST', undefined);
      vi.stubEnv('WE_UNDER_TEST', '1');
      await assertRefused();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a throwaway pool named web-everything does not publish to the default feed', async () => {
    await emit();
    suppressed();
  });

  it('a settings-selected feed is guarded like the default', async () => {
    await emit({ file: { path: join(root, 'settings-feed.jsonl') } });
    suppressed();
  });

  it('an env feed path that symlinks to the default feed is guarded', async () => {
    writeFileSync(defaultFeed, '');
    const alias = join(root, 'feed-alias.jsonl');
    symlinkSync(defaultFeed, alias);
    await emit({ env: { WE_NEEDS_YOU_FEED: alias } });
    suppressed();
  });

  it('an env feed beneath a symlinked parent of an absent default feed is guarded', async () => {
    const alias = join(root, 'handoff-alias');
    symlinkSync(join(home, 'workspace', '.operations', 'handoff'), alias);
    await emit({ env: { WE_NEEDS_YOU_FEED: join(alias, 'needs-you-events.jsonl') } });
    suppressed();
  });

  it('an env feed with a dangling symlink to the absent default feed is guarded', async () => {
    const alias = join(root, 'dangling-feed.jsonl');
    symlinkSync(defaultFeed, alias);
    await emit({ env: { WE_NEEDS_YOU_FEED: alias } });
    suppressed();
  });

  it('an env feed equal to the default feed is guarded', async () => {
    await emit({ env: { WE_NEEDS_YOU_FEED: defaultFeed } });
    suppressed();
  });

  it('a missing poolDir is suppressed', async () => {
    await emit({ poolDir: undefined });
    suppressed('undefined');
  });

  it('an unreadable pool root is suppressed', async () => {
    await emit({ poolDir: canonicalPool, realpath: unreadable(canonicalRoot) });
    suppressed(canonicalPool);
  });

  it('an unresolvable canonical root is suppressed', async () => {
    rmSync(canonicalRoot, { recursive: true });
    await emit();
    suppressed();
  });

  it('an env feed with EACCES on its parent is guarded', async () => {
    const privateDir = join(root, 'private'), path = join(privateDir, 'feed.jsonl');
    await emit({ env: { WE_NEEDS_YOU_FEED: path }, realpath: unreadable(privateDir) });
    suppressed();
  });

  it('an unreadable default feed identity cannot authorize a private feed', async () => {
    await emit({ env: { WE_NEEDS_YOU_FEED: join(root, 'private', 'feed.jsonl') }, realpath: unreadable(defaultFeed) });
    suppressed();
  });

  it("the workspace's own pool publishes one row to the resolved path", async () => {
    const path = join(root, 'settings-feed.jsonl');
    await emit({ poolDir: canonicalPool, file: { path } });
    published(path);
  });

  it('the canonical pool publishes to the default feed', async () => {
    await emit({ poolDir: canonicalPool });
    published(defaultFeed);
  });

  it('a symlinked canonical pool root publishes', async () => {
    const alias = join(root, 'pool-alias');
    symlinkSync(canonicalRoot, alias);
    await emit({ poolDir: join(alias, 'web-everything') });
    published(defaultFeed);
  });

  it("a private env feed receives a non-canonical pool's row", async () => {
    const path = join(root, 'feed.jsonl');
    await emit({ env: { WE_NEEDS_YOU_FEED: path }, file: { path: defaultFeed } });
    published(path);
  });

  it('a private env feed publishes when the default handoff dir is absent', async () => {
    rmSync(join(home, 'workspace', '.operations'), { recursive: true });
    const path = join(root, 'feed.jsonl');
    await emit({ env: { WE_NEEDS_YOU_FEED: path } });
    published(path);
  });

  it('a private env feed publishes when its own dir does not exist yet', async () => {
    const path = join(root, 'private', 'nested', 'feed.jsonl');
    await emit({ env: { WE_NEEDS_YOU_FEED: path } });
    published(path);
  });

  it('under test with no WE_NEEDS_YOU_FEED the existing refusal still fires', async () => {
    await emit({ publish: undefined, env: { WE_UNDER_TEST: '1' } });
    expect(publish).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([['lane-pool recovery: attention publish failed: test attention publishing requires a private WE_NEEDS_YOU_FEED']]);
  });

  it('a publisher failure is best effort and logs one sanitized line', async () => {
    publish.mockRejectedValueOnce(new Error('fixture\npublish failure'));
    await expect(emit({ poolDir: canonicalPool })).resolves.toBeUndefined();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([['lane-pool recovery: attention publish failed: fixture publish failure']]);
  });
});
