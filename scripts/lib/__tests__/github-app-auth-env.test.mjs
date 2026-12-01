/**
 * @file scripts/lib/__tests__/github-app-auth-env.test.mjs
 * @description Unit proof of the #3866-ratified GitHub App auth-env wiring. Every effect (the cache
 *   read/write, the mint call, the repo listing, the clock, the `process.env` mutation) is injected — no real fs,
 *   no real network, no real GitHub App needed.
 */
import {
  SYNTHETIC_APP_ID,
  SYNTHETIC_GATE_APP_ID,
  SYNTHETIC_INSTALLATION_ID,
  SYNTHETIC_PRIMARY_OWNER_INSTALLATION_ID,
  SYNTHETIC_UNCONFIGURED_INSTALLATION_ID,
  SYNTHETIC_WORKER_INSTALLATION_ID,
} from './fixtures/synthetic-github-ids.mjs';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  resolveGithubAppEnvConfig, isCacheFresh, ensureFreshGithubAppEnv, withGithubAppAuth,
  REFRESH_BUFFER_MS, defaultCachePath, findInstallationGaps, CACHE_VERSION, REQUIRED_APP_PERMISSIONS, REQUIRED_APP_REPOS,
  defaultStatusPath, readGithubAppStatus, defaultInstallOwnerShim,
} from '../github-app-auth-env.mjs';

// NEVER THE REAL HOME DIR (#x8mpubm follow-up, live-caught: before this existed, this suite's own pre-existing
// tests — none of which had any reason to know status recording exists — silently wrote real, misleading
// entries into the developer's actual `~/.claude/github-app-token/status.json` on every run, stomping
// whatever a real daemon on the same machine had just recorded there; a `vi.mock('node:os', …)` attempt to
// fix this at the module level was tried and DISCARDED — this suite's `environment: 'happy-dom'` resolves
// the SUT's own `import { homedir } from 'node:os'` through a different path than this file's own import of
// the same specifier, so the mock silently never reached the SUT). The reliable fix is explicit, at every
// call site: this is a no-op `writeStatus` passed to every `ensureFreshGithubAppEnv` call below that is not
// itself testing status recording (that describe block, further down, injects its own per case) — matching
// this file's own established discipline of injecting every effect rather than trusting a real default.
const NOOP_STATUS = { writeStatus: () => {} };

const CONFIGURED_ENV = {
  WE_GITHUB_APP_ID: String(SYNTHETIC_GATE_APP_ID),
  WE_GITHUB_APP_INSTALLATION_ID: String(SYNTHETIC_UNCONFIGURED_INSTALLATION_ID),
  WE_GITHUB_APP_PRIVATE_KEY_PATH: '/Users/user/.secrets/github-apps/web-everything.pem',
};

/** A fully-configured installation: every required permission at its required level, every repo visible. */
const FULL_PERMS = { ...REQUIRED_APP_PERMISSIONS };
const allRepos = vi.fn(async () => [...REQUIRED_APP_REPOS]);

/** The default fake for the new `getInstallationInfo` dependency: a 'selected' installation, so every
 *  pre-existing test below (written before `repository_selection` existed) keeps exercising `listRepos`
 *  exactly as it did before this file added the 'all' short-circuit. */
const selectedInfo = vi.fn(async () => ({ permissions: FULL_PERMS, repositorySelection: 'selected' }));

describe('resolveGithubAppEnvConfig — opt-in, all three or none', () => {
  it('returns the config when all three env vars are set', () => {
    expect(resolveGithubAppEnvConfig(CONFIGURED_ENV)).toEqual({
      appId: String(SYNTHETIC_GATE_APP_ID), installationId: String(SYNTHETIC_UNCONFIGURED_INSTALLATION_ID), privateKeyPath: '/Users/user/.secrets/github-apps/web-everything.pem',
    });
  });

  it('returns null when none are set — the status-quo, personal-auth path, unchanged', () => {
    expect(resolveGithubAppEnvConfig({})).toBeNull();
  });

  it('returns null on a PARTIAL configuration — a two-thirds opt-in is almost certainly a typo, never a real intent', () => {
    expect(resolveGithubAppEnvConfig({ WE_GITHUB_APP_ID: String(SYNTHETIC_APP_ID), WE_GITHUB_APP_INSTALLATION_ID: String(SYNTHETIC_INSTALLATION_ID) })).toBeNull();
    expect(resolveGithubAppEnvConfig({ WE_GITHUB_APP_PRIVATE_KEY_PATH: '/x.pem' })).toBeNull();
  });

  it('the #4183 configured-host regression refuses missing synthetic IDs before invoking the runner', () => {
    const card = readFileSync(join(process.cwd(), 'backlog/4183-make-host-state-leaking-tests-hermetic-home-settings-file-gh.md'), 'utf8');
    const command = card.match(/^2\. \*\*Executable\*\* — `([^`]+)`/m)?.[1];
    expect(command).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'we-configured-host-command-'));
    try {
      // A shell builtin records the invocation; no real npx, Vitest, auth or host state is used.
      writeFileSync(join(dir, 'npx'), '#!/bin/sh\nprintf "%s\\n" "$WE_GITHUB_APP_ID" "$WE_GITHUB_APP_INSTALLATION_ID" "$WE_GITHUB_APP_PRIVATE_KEY_PATH" "$@"\n', { mode: 0o755 });
      const env = { HOME: dir, PATH: dir };
      const configured = {
        SYNTHETIC_APP_ID: CONFIGURED_ENV.WE_GITHUB_APP_ID,
        SYNTHETIC_INSTALLATION_ID: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID,
      };
      const run = (overrides) => spawnSync('/bin/sh', ['-c', command], {
        env: { ...env, ...overrides }, cwd: dir, encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
      });
      for (const key of Object.keys(configured)) {
        for (const value of [undefined, '']) {
          const incomplete = { ...configured, [key]: value };
          if (value === undefined) delete incomplete[key];
          const refused = run(incomplete);
          expect(refused.error).toBeUndefined();
          expect(refused.status).not.toBe(0);
          expect(refused.stdout).toBe('');
          expect(refused.stderr).toContain(key);
        }
      }
      const invoked = run(configured);
      expect(invoked.error).toBeUndefined();
      expect(invoked.status).toBe(0);
      expect(invoked.stderr).toBe('');
      const [appId, installationId, privateKeyPath, ...args] = invoked.stdout.trimEnd().split('\n');
      expect(resolveGithubAppEnvConfig({
        WE_GITHUB_APP_ID: appId, WE_GITHUB_APP_INSTALLATION_ID: installationId,
        WE_GITHUB_APP_PRIVATE_KEY_PATH: privateKeyPath,
      })).toEqual({
        appId: configured.SYNTHETIC_APP_ID, installationId: configured.SYNTHETIC_INSTALLATION_ID,
        privateKeyPath: '/tmp/fake-key.pem',
      });
      expect(args).toEqual([
        'vitest', 'run', 'we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs',
        'we:scripts/operations/__tests__/review-dispatch.test.mjs',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('isCacheFresh — pure freshness classifier', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');

  it('a token expiring well in the future is fresh', () => {
    expect(isCacheFresh({ v: CACHE_VERSION, expiresAt: '2026-09-23T13:00:00Z' }, NOW)).toBe(true);
  });

  it('a token expiring within the refresh buffer is NOT fresh — refresh early, never right at the wire', () => {
    const expiresAt = new Date(NOW + REFRESH_BUFFER_MS - 1000).toISOString();
    expect(isCacheFresh({ v: CACHE_VERSION, expiresAt }, NOW)).toBe(false);
  });

  it('a token already past its own expiry is not fresh', () => {
    expect(isCacheFresh({ v: CACHE_VERSION, expiresAt: '2026-09-23T11:00:00Z' }, NOW)).toBe(false);
  });

  it('no cache at all (null) is never fresh — that is a mint, not a refresh', () => {
    expect(isCacheFresh(null, NOW)).toBe(false);
  });

  it('a corrupt/malformed cache entry (no usable expiresAt) is not fresh', () => {
    expect(isCacheFresh({}, NOW)).toBe(false);
    expect(isCacheFresh({ v: CACHE_VERSION, expiresAt: 'not-a-date' }, NOW)).toBe(false);
  });

  it('an entry from another cache version (or none) is never fresh, however far off its expiry', () => {
    expect(isCacheFresh({ expiresAt: '2026-09-23T13:00:00Z' }, NOW)).toBe(false);
    expect(isCacheFresh({ v: CACHE_VERSION - 1, expiresAt: '2026-09-23T13:00:00Z' }, NOW)).toBe(false);
  });
});

describe('THE DEPLOY INCIDENT (2026-09-23) — an unvalidated token cached by an older version', () => {
  it('is never applied: it is re-minted and re-checked, and a still-under-configured App is refused', async () => {
    const oldEntry = { token: 'ghs_unvalidated', expiresAt: '2026-09-23T13:58:13Z' }; // no `v` — the pre-check shape
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_new', expiresAt: '2026-09-23T14:00:00Z', permissions: {} });
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: Date.parse('2026-09-23T13:20:00Z'), readCache: () => oldEntry, writeCache: vi.fn(),
      mint, listRepos: vi.fn(async () => []), getInstallationInfo: selectedInfo, setEnv, log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    expect(mint).toHaveBeenCalled();
    expect(result.reason).toBe('insufficient-access');
    expect(setEnv).not.toHaveBeenCalled(); // neither the old token nor the fresh one
  });
});

describe('ensureFreshGithubAppEnv — the IO shell, every effect injected', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');

  it('not configured — does nothing, mints nothing, sets no env, and says so', async () => {
    const mint = vi.fn();
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({ env: {}, now: NOW, mint, setEnv });
    expect(result).toEqual({ applied: false, reason: 'not-configured' });
    expect(mint).not.toHaveBeenCalled();
    expect(setEnv).not.toHaveBeenCalled();
  });

  it('cache already fresh — reads it, mints NOTHING, and sets env from the cached token', async () => {
    const cached = { v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_cached', expiresAt: '2026-09-23T13:00:00Z' };
    const readCache = vi.fn(() => cached);
    const writeCache = vi.fn();
    const mint = vi.fn();
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache, writeCache, mint, setEnv, ...NOOP_STATUS,
    });
    expect(result).toEqual({ applied: true, reason: 'ok' });
    expect(mint).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
    expect(setEnv).toHaveBeenCalledWith('ghs_cached');
  });

  it('cache missing — mints a fresh token, writes it back to the cache, and sets env from it', async () => {
    const readCache = vi.fn(() => null);
    const writeCache = vi.fn();
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_fresh', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache, writeCache, mint, listRepos: allRepos, getInstallationInfo: selectedInfo, setEnv, ...NOOP_STATUS,
    });
    expect(result).toEqual({ applied: true, reason: 'ok' });
    expect(mint).toHaveBeenCalledWith({
      appId: String(SYNTHETIC_GATE_APP_ID), installationId: String(SYNTHETIC_UNCONFIGURED_INSTALLATION_ID),
      privateKeyPath: '/Users/user/.secrets/github-apps/web-everything.pem', now: NOW,
    });
    expect(writeCache).toHaveBeenCalledWith(expect.any(String), { v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_fresh', expiresAt: '2026-09-23T13:00:00Z' });
    expect(setEnv).toHaveBeenCalledWith('ghs_fresh');
  });

  it('cache expiring within the buffer — mints a fresh one rather than trusting the stale entry', async () => {
    const expiresAt = new Date(NOW + REFRESH_BUFFER_MS - 1000).toISOString();
    const readCache = vi.fn(() => ({ v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_stale', expiresAt }));
    const writeCache = vi.fn();
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_new', expiresAt: '2026-09-23T14:00:00Z', permissions: FULL_PERMS });
    const setEnv = vi.fn();
    await ensureFreshGithubAppEnv({ env: CONFIGURED_ENV, now: NOW, readCache, writeCache, mint, listRepos: allRepos, getInstallationInfo: selectedInfo, setEnv, ...NOOP_STATUS });
    expect(mint).toHaveBeenCalled();
    expect(setEnv).toHaveBeenCalledWith('ghs_new');
  });

  it('a mint failure NEVER throws — falls back, leaves env untouched, and reports why', async () => {
    const readCache = vi.fn(() => null);
    const mint = vi.fn().mockRejectedValue(new Error('github-app-token: mint failed (HTTP 401): bad credentials'));
    const setEnv = vi.fn();
    const log = { error: vi.fn() };
    const result = await ensureFreshGithubAppEnv({ env: CONFIGURED_ENV, now: NOW, readCache, mint, setEnv, log, ...NOOP_STATUS });
    expect(result).toEqual({ applied: false, reason: 'mint-failed' });
    expect(setEnv).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('mint failed'));
  });

  it('a corrupt cache (unreadable JSON, surfaced as null by the reader) is treated as absent, not thrown on', async () => {
    const readCache = vi.fn(() => null); // the real readCacheFile swallows a parse error into null — this
    // pins the CONTRACT ensureFreshGithubAppEnv relies on, not the real fs-backed reader (that would need a
    // real corrupt file on disk, out of scope for a pure-injection unit test).
    const writeCache = vi.fn();
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_recovered', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({ env: CONFIGURED_ENV, now: NOW, readCache, writeCache, mint, listRepos: allRepos, getInstallationInfo: selectedInfo, setEnv, ...NOOP_STATUS });
    expect(result.applied).toBe(true);
    expect(setEnv).toHaveBeenCalledWith('ghs_recovered');
  });

  // Live-caught 2026-09-23: the real first installation minted fine with `permissions: {}` and only public-repo
  // read access. Applying it would have left the fleet unable to label, comment, merge, or see plateau-app.
  it('THE LIVE CASE: an installation with NO permissions is refused — personal auth stays, nothing cached', async () => {
    const writeCache = vi.fn();
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_bare', expiresAt: '2026-09-23T13:00:00Z', permissions: {} });
    const listRepos = vi.fn(async () => ['web-everything/web-everything']);
    const setEnv = vi.fn();
    const log = { error: vi.fn() };
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache, mint, listRepos, getInstallationInfo: selectedInfo, setEnv, log, ...NOOP_STATUS,
    });
    expect(result.applied).toBe(false);
    expect(result.reason).toBe('insufficient-access');
    expect(result.missingPermissions).toContain('pull_requests:write');
    expect(result.missingRepos).toEqual(REQUIRED_APP_REPOS.filter((r) => r !== 'web-everything/web-everything'));
    expect(setEnv).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled(); // an unusable token is never cached, so the next refresh re-checks
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('NOT applying'));
  });

  it('full permissions but a repo missing from the installation is still refused', async () => {
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_x', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const listRepos = vi.fn(async () => REQUIRED_APP_REPOS.slice(0, 1));
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache: vi.fn(), mint, listRepos, getInstallationInfo: selectedInfo, setEnv, log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    expect(result.reason).toBe('insufficient-access');
    expect(result.missingPermissions).toEqual([]);
    expect(setEnv).not.toHaveBeenCalled();
  });

  // Live-caught 2026-09-26: a `listRepos` failure used to be bucketed as `mint-failed` — misleading, since the
  // mint itself succeeded (the token IS good) and an operator reading that reason would think the App token
  // was broken, not that one read of the (separate) repo listing failed. It is its own reason now, and it
  // must never report every required repo as a confirmed gap on a read failure it never actually confirmed.
  it("a failure LISTING repos — with repository_selection not 'all' — is its own reason, distinct from mint-failed and from a confirmed gap", async () => {
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_x', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const listRepos = vi.fn(async () => { throw new Error('HTTP 502'); });
    const setEnv = vi.fn();
    const writeCache = vi.fn();
    const log = { error: vi.fn() };
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache, mint, listRepos, getInstallationInfo: selectedInfo, setEnv, log, ...NOOP_STATUS,
    });
    expect(result).toEqual({ applied: false, reason: 'access-check-failed' });
    expect(setEnv).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('could not verify'));
  });

  // THE LIVE FIX (2026-09-26): the exact real response shape the fleet hit — a mint with every permission
  // correctly granted, `repository_selection: 'all'` (an installation with access to every repository), and
  // `listRepos` returning an INCOMPLETE list (simulating GitHub's own listing lag right after the operator
  // changed the installation's access) — must still apply, because 'all' is checked BEFORE any enumeration.
  it("THE LIVE FIX: repository_selection 'all' applies even when the repo LISTING is empty/incomplete — never calls listRepos at all", async () => {
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_all', expiresAt: '2026-09-26T15:08:07Z', permissions: FULL_PERMS });
    const getInstallationInfoAll = vi.fn(async () => ({ permissions: FULL_PERMS, repositorySelection: 'all' }));
    const listRepos = vi.fn(async () => []); // what the fleet actually saw mid-lag — must never be reached
    const writeCache = vi.fn();
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache, mint, listRepos,
      getInstallationInfo: getInstallationInfoAll, setEnv, log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    expect(result).toEqual({ applied: true, reason: 'ok' });
    expect(listRepos).not.toHaveBeenCalled();
    expect(setEnv).toHaveBeenCalledWith('ghs_all');
    expect(writeCache).toHaveBeenCalled();
  });

  it("a getInstallationInfo failure alone (repository_selection unknown) falls back to the enumeration check, exactly as before this file added 'all'", async () => {
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_y', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const getInstallationInfoFailing = vi.fn().mockRejectedValue(new Error('HTTP 500'));
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache: vi.fn(), mint, listRepos: allRepos,
      getInstallationInfo: getInstallationInfoFailing, setEnv, log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    expect(allRepos).toHaveBeenCalled();
    expect(result).toEqual({ applied: true, reason: 'ok' });
    expect(setEnv).toHaveBeenCalledWith('ghs_y');
  });

  it('BOTH the repository_selection read and the repo listing failing is access-check-failed, never a confirmed gap', async () => {
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_z', expiresAt: '2026-09-23T13:00:00Z', permissions: FULL_PERMS });
    const getInstallationInfoFailing = vi.fn().mockRejectedValue(new Error('fetch failed'));
    const listRepos = vi.fn(async () => { throw new Error('fetch failed'); });
    const setEnv = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache: vi.fn(), mint, listRepos,
      getInstallationInfo: getInstallationInfoFailing, setEnv, log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    expect(result).toEqual({ applied: false, reason: 'access-check-failed' });
    expect(setEnv).not.toHaveBeenCalled();
  });
});

describe('findInstallationGaps — pure', () => {
  it('a fully-configured installation has no gaps', () => {
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos: [...REQUIRED_APP_REPOS] })).toEqual({ missingPermissions: [], missingRepos: [] });
  });

  it('a higher level satisfies a lower requirement (write covers read, admin covers write)', () => {
    const perms = { ...FULL_PERMS, checks: 'write', contents: 'admin' };
    expect(findInstallationGaps({ permissions: perms, repos: [...REQUIRED_APP_REPOS] }).missingPermissions).toEqual([]);
  });

  it('a lower level than required is a gap (read where write is needed)', () => {
    const perms = { ...FULL_PERMS, pull_requests: 'read' };
    expect(findInstallationGaps({ permissions: perms, repos: [...REQUIRED_APP_REPOS] }).missingPermissions).toEqual(['pull_requests:write']);
  });

  it('repo matching is case-insensitive (GitHub full names are)', () => {
    const repos = REQUIRED_APP_REPOS.map((r) => r.toUpperCase());
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos }).missingRepos).toEqual([]);
  });

  // THE LIVE BUG (2026-09-26): `repos` came back empty/incomplete during GitHub's own listing lag right after
  // a permission/repo-access change, and every required repo was reported missing even though the installation
  // had `repository_selection: 'all'`. This is the fix, at the pure-core level: 'all' is never gated on `repos`.
  it("repository_selection 'all' reports zero missing repos regardless of what `repos` contains — empty, undefined, or incomplete", () => {
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos: [], repositorySelection: 'all' }).missingRepos).toEqual([]);
    expect(findInstallationGaps({ permissions: FULL_PERMS, repositorySelection: 'all' }).missingRepos).toEqual([]);
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos: ['web-everything/web-everything'], repositorySelection: 'all' }).missingRepos).toEqual([]);
  });

  it("repository_selection 'selected' (or absent) still enforces the enumeration check exactly as before", () => {
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos: [], repositorySelection: 'selected' }).missingRepos).toEqual([...REQUIRED_APP_REPOS]);
    expect(findInstallationGaps({ permissions: FULL_PERMS, repos: [] }).missingRepos).toEqual([...REQUIRED_APP_REPOS]);
  });
});

describe('withGithubAppAuth — refresh at the top of every tick, never on a timer', () => {
  // Live-caught 2026-09-23: a timer refresh could not run while a daemon tick's blocking execFileSync calls
  // held the event loop, and a mint caught mid-connection timed out. Per-tick ordering is the fix.
  it('the token is set BEFORE the real tick runs — including the very first tick', async () => {
    const order = [];
    const setEnv = vi.fn(() => order.push('setEnv'));
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_t', expiresAt: '2099-01-01T00:00:00Z', permissions: FULL_PERMS });
    const effects = { tickOnce: vi.fn(() => { order.push('tick'); return { ok: 1 }; }), sleep: vi.fn(), intervalMs: 5 };
    const wrapped = withGithubAppAuth(effects, {
      env: CONFIGURED_ENV, readCache: () => null, writeCache: vi.fn(), mint, listRepos: allRepos, getInstallationInfo: selectedInfo, setEnv, ...NOOP_STATUS,
    });
    const result = await wrapped.tickOnce();
    expect(order).toEqual(['setEnv', 'tick']);
    expect(result).toEqual({ ok: 1 }); // the real tick's own result passes through untouched
  });

  it('keeps every other effect as-is (sleep, heartbeat, interval) — only tickOnce is wrapped', () => {
    const effects = { tickOnce: () => {}, sleep: vi.fn(), heartbeat: vi.fn(), intervalMs: 123 };
    const wrapped = withGithubAppAuth(effects, { env: {} });
    expect(wrapped.sleep).toBe(effects.sleep);
    expect(wrapped.heartbeat).toBe(effects.heartbeat);
    expect(wrapped.intervalMs).toBe(123);
    expect(wrapped.tickOnce).not.toBe(effects.tickOnce);
  });

  it('a failed refresh never blocks the tick — it still runs, on whatever auth was already in effect', async () => {
    const tick = vi.fn(() => 'ran');
    const mint = vi.fn().mockRejectedValue(new Error('fetch failed'));
    const wrapped = withGithubAppAuth({ tickOnce: tick }, {
      env: CONFIGURED_ENV, readCache: () => null, mint, listRepos: allRepos, getInstallationInfo: selectedInfo, setEnv: vi.fn(), log: { error: vi.fn() }, ...NOOP_STATUS,
    });
    await expect(wrapped.tickOnce()).resolves.toBe('ran');
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('not configured — the tick runs with no refresh attempt at all', async () => {
    const mint = vi.fn();
    const tick = vi.fn(() => 'ran');
    const wrapped = withGithubAppAuth({ tickOnce: tick }, { env: {}, mint });
    await expect(wrapped.tickOnce()).resolves.toBe('ran');
    expect(mint).not.toHaveBeenCalled();
  });
});

describe('defaultCachePath — one shared cache, keyed by home dir only, never per-process', () => {
  it('is deterministic for a given home dir, so two independent daemons resolve the SAME file', () => {
    expect(defaultCachePath('/Users/test')).toBe(defaultCachePath('/Users/test'));
    expect(defaultCachePath('/Users/test')).toContain('/Users/test/.claude/github-app-token/');
  });
});

describe('defaultStatusPath — one shared status file, sibling of the cache, keyed by home dir only', () => {
  it('is deterministic for a given home dir, so two independent daemons resolve the SAME file', () => {
    expect(defaultStatusPath('/Users/test')).toBe(defaultStatusPath('/Users/test'));
    expect(defaultStatusPath('/Users/test')).toContain('/Users/test/.claude/github-app-token/');
  });

  it('is a DIFFERENT file from the token cache — a status read must never accidentally return a cache entry', () => {
    expect(defaultStatusPath('/Users/test')).not.toBe(defaultCachePath('/Users/test'));
  });
});

describe('ensureFreshGithubAppEnv — records its outcome to the status file on every REAL path (#x8mpubm)', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');

  // Live-caught the same day #x8mpubm's own status write shipped: a caller with nothing configured (a stray
  // local script, or a test that forgot to inject `statusPath`/`writeStatus`) would otherwise stomp a REAL
  // daemon's `insufficient-access`/`ok` with a misleading `not-configured` — which is exactly what happened
  // to `~/.claude/github-app-token/status.json` on this machine while this file's OWN pre-existing tests
  // (below, none of which pass `statusPath`) ran against the real default. `not-configured` describes the
  // CALLER, not the fleet's installation, so it is never written; a reader with no file at all already gets
  // its own honest, distinct message (see `readGithubAppStatus`'s null case in `github-app-status.mjs`).
  it('not-configured is NEVER recorded — it describes the caller, not the installation, and must not stomp a real status', async () => {
    const writeStatus = vi.fn();
    const result = await ensureFreshGithubAppEnv({ env: {}, now: NOW, statusPath: '/x/status.json', writeStatus });
    expect(result).toEqual({ applied: false, reason: 'not-configured' });
    expect(writeStatus).not.toHaveBeenCalled();
  });

  it('a live apply (cache hit) is recorded as applied:true', async () => {
    const cached = { v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_cached', expiresAt: '2026-09-23T13:00:00Z' };
    const writeStatus = vi.fn();
    await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => cached, writeCache: vi.fn(), setEnv: vi.fn(),
      statusPath: '/x/status.json', writeStatus,
    });
    expect(writeStatus).toHaveBeenCalledWith('/x/status.json', { applied: true, reason: 'ok', checkedAt: new Date(NOW).toISOString() });
  });

  it('a mint failure is recorded as mint-failed, with no permissions/repos fields', async () => {
    const writeStatus = vi.fn();
    const mint = vi.fn().mockRejectedValue(new Error('fetch failed'));
    await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, mint, setEnv: vi.fn(), log: { error: vi.fn() },
      statusPath: '/x/status.json', writeStatus,
    });
    expect(writeStatus).toHaveBeenCalledWith('/x/status.json', { applied: false, reason: 'mint-failed', checkedAt: new Date(NOW).toISOString() });
  });

  it('THE LIVE CASE, recorded: an under-permissioned install is captured with the exact missing permissions and repos', async () => {
    const writeStatus = vi.fn();
    const mint = vi.fn().mockResolvedValue({ token: 'ghs_bare', expiresAt: '2026-09-23T13:00:00Z', permissions: {} });
    const listRepos = vi.fn(async () => []);
    await ensureFreshGithubAppEnv({
      env: CONFIGURED_ENV, now: NOW, readCache: () => null, writeCache: vi.fn(), mint, listRepos, getInstallationInfo: selectedInfo, setEnv: vi.fn(),
      log: { error: vi.fn() }, statusPath: '/x/status.json', writeStatus,
    });
    expect(writeStatus).toHaveBeenCalledWith('/x/status.json', {
      applied: false,
      reason: 'insufficient-access',
      missingPermissions: Object.entries(REQUIRED_APP_PERMISSIONS).map(([name, level]) => `${name}:${level}`),
      missingRepos: [...REQUIRED_APP_REPOS],
      checkedAt: new Date(NOW).toISOString(),
    });
  });

  it('a failing REAL status write never throws and never changes the returned result — diagnostic only', async () => {
    // Exercises the REAL default writeStatusFile (no writeStatus override) against a path that CANNOT be
    // created (`blocker` is a plain file, so `mkdirSync(dirname(badStatusPath))` fails) — proving the real
    // writer swallows its own error rather than the caller having to guard against one.
    const dir = mkdtempSync(join(tmpdir(), 'we-app-status-'));
    const blocker = join(dir, 'blocker-file');
    writeFileSync(blocker, 'x', 'utf8');
    const badStatusPath = join(blocker, 'status.json');
    const cached = { v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_cached', expiresAt: '2026-09-23T13:00:00Z' };
    try {
      const result = await ensureFreshGithubAppEnv({
        env: CONFIGURED_ENV, now: NOW, readCache: () => cached, writeCache: vi.fn(), setEnv: vi.fn(),
        statusPath: badStatusPath,
      });
      expect(result).toEqual({ applied: true, reason: 'ok' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('readGithubAppStatus / the real writeStatusFile default — round trip through real fs', () => {
  it('reads back exactly what a real ensureFreshGithubAppEnv call wrote, in a scratch dir', async () => {
    // `not-configured` is deliberately never written (see the describe block above), so this round trip
    // uses a CONFIGURED env reaching a real recorded reason instead.
    const dir = mkdtempSync(join(tmpdir(), 'we-app-status-'));
    const statusPath = join(dir, 'status.json');
    const cached = { v: CACHE_VERSION, appId: CONFIGURED_ENV.WE_GITHUB_APP_ID, installationId: CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID, token: 'ghs_cached', expiresAt: '2026-09-23T13:00:00Z' };
    try {
      const result = await ensureFreshGithubAppEnv({
        env: CONFIGURED_ENV, now: Date.parse('2026-09-23T12:00:00Z'), readCache: () => cached, writeCache: vi.fn(),
        setEnv: vi.fn(), statusPath,
      });
      expect(result).toEqual({ applied: true, reason: 'ok' });
      expect(readGithubAppStatus(statusPath)).toEqual({ ...result, checkedAt: '2026-09-23T12:00:00.000Z' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a missing status file reads as null, not a thrown error', () => {
    expect(readGithubAppStatus('/definitely/does/not/exist/status.json')).toBeNull();
  });
});

describe('installation-bound cache provenance (#4652)', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');
  it.each([undefined, '999'])('remints a cache with missing or different installation %s', async (installationId) => {
    const env = { ...CONFIGURED_ENV };
    const mint = vi.fn(async () => ({ token: 'ghs_synthetic_rotated', expiresAt: '2026-09-23T13:00:00Z', permissions: REQUIRED_APP_PERMISSIONS }));
    const writeCache = vi.fn();
    await ensureFreshGithubAppEnv({ env, now: NOW,
      readCache: () => ({ v: CACHE_VERSION, appId: env.WE_GITHUB_APP_ID, installationId, token: 'ghs_synthetic_old', expiresAt: '2026-09-23T13:00:00Z' }),
      mint, writeCache, getInstallationInfo: async () => ({ repositorySelection: 'all' }), ...NOOP_STATUS,
    });
    expect(mint).toHaveBeenCalledOnce();
    expect(env.GH_TOKEN).toBe('ghs_synthetic_rotated');
    expect(env.WE_GH_AUTH_INSTALLATION).toBe(CONFIGURED_ENV.WE_GITHUB_APP_INSTALLATION_ID);
    expect(env.WE_GH_AUTH_SOURCE).toBe('mint');
    expect(writeCache.mock.calls[0][1].installationId).toBe(env.WE_GH_AUTH_INSTALLATION);
    expect(env.WE_GH_AUTH_TOKEN_HASH).toMatch(/^[a-f0-9]{64}$/);
  });
});

import { afterEach } from 'vitest';
import {
  diagnoseGithubAppEnvConfig, defaultAuthCaller, readGithubAppCallerStatuses,
  warnGithubAppConfigAtStart, GITHUB_APP_ENV_KEYS,
} from '../github-app-auth-env.mjs';

describe('half-configured App auth (2026-10-09 drain incident)', () => {
  const NOW = Date.parse('2026-10-09T13:21:00Z');
  const policy = { auth: 'app', personalExceptions: {} };
  const halfEnv = { WE_GITHUB_APP_INSTALLATION_ID: String(SYNTHETIC_UNCONFIGURED_INSTALLATION_ID), WE_GITHUB_APP_PRIVATE_KEY_PATH: '/synthetic/key.pem' };
  const fullEnv = { ...halfEnv, WE_GITHUB_APP_ID: String(SYNTHETIC_GATE_APP_ID) };
  const dirs = [];
  const scratch = () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-app-half-config-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const options = (caller, env) => ({
    caller, env, policy, now: NOW, callerStatusDir: scratch(),
    readCache: vi.fn(() => null), writeCache: vi.fn(), setEnv: vi.fn(),
    mint: vi.fn(), writeStatus: vi.fn(), writeCallerStatus: vi.fn(), log: { error: vi.fn() },
    canReadKey: vi.fn(() => true),
  });

  it.each([
    ['absent', {}, true, [...GITHUB_APP_ENV_KEYS], false],
    ['half', halfEnv, true, ['WE_GITHUB_APP_ID'], false],
    ['half', fullEnv, false, [], true],
    ['complete', fullEnv, true, [], false],
  ])('diagnoses %s with env %j and key readability %s', (state, env, readable, missing, keyUnreadable) => {
    expect(diagnoseGithubAppEnvConfig(env, { canReadKey: () => readable }))
      .toEqual({ state, missing, keyUnreadable });
  });

  it('records the half-configured drain only in its caller file and warns once across refreshes', async () => {
    const opts = options('merge-ai-prs.mjs', halfEnv);
    const result = { applied: false, reason: 'half-configured', missing: ['WE_GITHUB_APP_ID'], keyUnreadable: false };
    expect(await ensureFreshGithubAppEnv(opts)).toEqual(result);
    expect(opts.mint).not.toHaveBeenCalled();
    expect(opts.writeStatus).not.toHaveBeenCalled();
    expect(opts.writeCallerStatus).toHaveBeenCalledOnce();
    expect(opts.writeCallerStatus).toHaveBeenCalledWith(
      join(opts.callerStatusDir, 'merge-ai-prs.mjs.json'),
      { caller: opts.caller, daemon: false, ...result, checkedAt: new Date(NOW).toISOString() },
    );
    expect(opts.log.error).toHaveBeenCalledWith(expect.stringContaining('HALF-configured'));
    expect(opts.log.error).toHaveBeenCalledWith(expect.stringContaining('WE_GITHUB_APP_ID'));
    await ensureFreshGithubAppEnv(opts);
    expect(opts.log.error).toHaveBeenCalledOnce();
    expect(opts.mint).not.toHaveBeenCalled();
    expect(opts.writeStatus).not.toHaveBeenCalled();
  });

  it('records explicit personal policy without minting or replacing shared status', async () => {
    const opts = { ...options('personal-policy-test.mjs', fullEnv), policy: { auth: 'personal' } };
    const result = { applied: false, reason: 'policy-personal' };
    expect(await ensureFreshGithubAppEnv(opts)).toEqual(result);
    expect(opts.mint).not.toHaveBeenCalled();
    expect(opts.writeStatus).not.toHaveBeenCalled();
    expect(opts.writeCallerStatus).toHaveBeenCalledOnce();
    expect(opts.writeCallerStatus).toHaveBeenCalledWith(
      join(opts.callerStatusDir, 'personal-policy-test.mjs.json'),
      expect.objectContaining({ caller: opts.caller, ...result, checkedAt: new Date(NOW).toISOString() }),
    );
  });

  it.each([true, false])('reports absent configuration only for a daemon (daemon=%s)', async (daemon) => {
    const opts = { ...options(`absent-config-${daemon}.mjs`, {}), daemon, installShim: async () => ({ ok: true }) };
    expect(await ensureFreshGithubAppEnv(opts)).toEqual({ applied: false, reason: 'not-configured' });
    expect(opts.mint).not.toHaveBeenCalled();
    expect(opts.writeStatus).not.toHaveBeenCalled();
    if (daemon) {
      expect(opts.writeCallerStatus).toHaveBeenCalledOnce();
      expect(opts.writeCallerStatus).toHaveBeenCalledWith(
        join(opts.callerStatusDir, `${opts.caller}.json`),
        expect.objectContaining({ caller: opts.caller, daemon: true, reason: 'not-configured' }),
      );
      expect(opts.log.error).toHaveBeenCalledWith(expect.stringContaining('daemon'));
    } else {
      expect(opts.writeCallerStatus).not.toHaveBeenCalled();
      expect(opts.log.error).not.toHaveBeenCalled();
    }
  });

  it('refuses to mint on a cache miss when the configured key is unreadable', async () => {
    const opts = { ...options('unreadable-key-test.mjs', fullEnv), canReadKey: vi.fn(() => false) };
    expect(await ensureFreshGithubAppEnv(opts)).toEqual({
      applied: false, reason: 'half-configured', missing: [], keyUnreadable: true,
    });
    expect(opts.readCache).toHaveBeenCalledOnce();
    expect(opts.canReadKey).toHaveBeenCalledWith(fullEnv.WE_GITHUB_APP_PRIVATE_KEY_PATH);
    expect(opts.mint).not.toHaveBeenCalled();
    expect(opts.writeStatus).not.toHaveBeenCalled();
  });

  it('identifies a pass daemon, an explicit caller override, and a plain script', () => {
    const argv = ['node', '/x/pass-daemon.mjs', '--pass=lease-reaper'];
    expect(defaultAuthCaller(argv, {})).toBe('pass-daemon.mjs:lease-reaper');
    expect(defaultAuthCaller(argv, { WE_GITHUB_AUTH_CALLER: 'custom-caller' })).toBe('custom-caller');
    expect(defaultAuthCaller(['node', '/x/plain-script.mjs'], {})).toBe('plain-script.mjs');
  });

  it('reads fresh caller files newest-first, excluding expired and corrupt files', () => {
    const dir = scratch();
    const entry = (caller, age) => ({ caller, applied: true, reason: 'ok', checkedAt: new Date(NOW - age).toISOString() });
    const older = entry('older.mjs', 500);
    const newer = entry('newer.mjs', 100);
    const expired = entry('expired.mjs', 1001);
    for (const [name, value] of [['a', older], ['b', expired], ['c', newer]]) {
      writeFileSync(join(dir, `${name}.json`), JSON.stringify(value));
    }
    writeFileSync(join(dir, 'corrupt.json'), '{');
    expect(readGithubAppCallerStatuses({ dir, now: NOW, maxAgeMs: 1000 })).toEqual([newer, older]);
  });

  it('warns once on startup for half config', () => {
    const log = { error: vi.fn() };
    expect(warnGithubAppConfigAtStart({ env: halfEnv, policy, log, caller: 'startup-half-test.mjs', canReadKey: () => true }))
      .toEqual({ state: 'half', missing: ['WE_GITHUB_APP_ID'], keyUnreadable: false });
    expect(log.error).toHaveBeenCalledOnce();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('HALF-configured'));
  });

  it('does not warn on startup for complete config', () => {
    const log = { error: vi.fn() };
    expect(warnGithubAppConfigAtStart({ env: fullEnv, policy, log, caller: 'startup-complete-test.mjs', canReadKey: () => true }).state)
      .toBe('complete');
    expect(log.error).not.toHaveBeenCalled();
  });

  it('does not warn on startup when personal auth is explicitly selected', () => {
    const log = { error: vi.fn() };
    expect(warnGithubAppConfigAtStart({ env: halfEnv, policy: { auth: 'personal' }, log, caller: 'startup-personal-test.mjs' }).state)
      .toBe('policy-personal');
    expect(log.error).not.toHaveBeenCalled();
  });
});

describe('daemon refresh lookahead and legacy fallback liveness', () => {
  // Both loop modules are heavy (8s+ to import on a loaded host): load them once, outside the 5s test budget.
  let runPassDaemonLoop;
  let runLoopCycle;
  beforeAll(async () => {
    ({ runPassDaemonLoop } = await import('../../../skills-src/conveyor/pass-daemon.mjs'));
    ({ runLoopCycle } = await import('../../conveyor/await-verify-loop.mjs'));
  }, 120_000);

  it.each(['pass', 'verify'].flatMap((loop) => ['returned', 'thrown'].map((failure) => [loop, failure])))
  ('stops the real %s loop when guard installation fails (%s)', async (loop, failure) => {
    const env = { PATH: '/usr/bin:/bin', GH_TOKEN: 'fixture-personal' };
    const work = vi.fn(async () => ({ code: 0 }));
    const refresh = () => ensureFreshGithubAppEnv({
      ...NOOP_STATUS, env, daemon: true, caller: 'guard-loop-test',
      identity: {}, policy: { auth: 'app' },
      installShim: async () => {
        if (failure === 'thrown') throw Error('fixture unwritable shim');
        return { ok: false };
      },
    });
    const attempt = loop === 'pass'
      ? runPassDaemonLoop({ refreshAuth: refresh, runPass: work, sleep: async () => {}, intervalMs: 1, maxRuns: 1 })
      : runLoopCycle({ ensureAuth: refresh, cycle: work });
    await expect(attempt).rejects.toThrow('refusing to run daemon without the gh auth guard');
    expect(work).not.toHaveBeenCalled();
  });

  // PR #5729 red team: a config read that throws BEFORE the guard is installed (a malformed
  // delivery.identity, an unreadable auth policy) must still stop the daemon, never fall through to its cycle.
  const PRE_GUARD_FAILURES = {
    'malformed identity env': {
      env: { WE_DELIVERY_IDENTITY: JSON.stringify({ worker: { appId: String(SYNTHETIC_APP_ID), key: { file: '/fixture.pem' }, installations: { 'web-everything': { toString: null } } } }) },
      opts: { policy: { auth: 'app' } },
    },
    'identity that throws on read': {
      opts: { policy: { auth: 'app' }, identity: { get callerRoles() { throw TypeError('fixture malformed identity'); } } },
    },
    'policy that throws on read': {
      opts: { identity: {}, policy: { get auth() { throw TypeError('fixture malformed policy'); } } },
    },
  };
  it.each(['pass', 'verify'].flatMap((loop) => Object.keys(PRE_GUARD_FAILURES).map((failure) => [loop, failure])))
  ('stops the real %s loop when a pre-guard config read throws (%s)', async (loop, failure) => {
    const { env: extraEnv = {}, opts } = PRE_GUARD_FAILURES[failure];
    const env = { PATH: '/usr/bin:/bin', GH_TOKEN: 'fixture-personal', ...extraEnv };
    const work = vi.fn(async () => ({ code: 0 }));
    const writeCallerStatus = vi.fn();
    const writeStatus = vi.fn();
    const refresh = () => ensureFreshGithubAppEnv({
      writeStatus, writeCallerStatus, env, daemon: true, caller: 'guard-config-test', ...opts,
      installShim: async () => ({ ok: true }), log: { error() {} },
    });
    const attempt = loop === 'pass'
      ? runPassDaemonLoop({ refreshAuth: refresh, runPass: work, sleep: async () => {}, intervalMs: 1, maxRuns: 1 })
      : runLoopCycle({ ensureAuth: refresh, cycle: work });
    await expect(attempt).rejects.toThrow('refusing to run daemon without the gh auth guard');
    expect(work).not.toHaveBeenCalled();
    expect(writeCallerStatus).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ applied: false, reason: 'guard-config-invalid' }));
    // One caller's bad config never overwrites the fleet-wide installation status.
    expect(writeStatus).not.toHaveBeenCalled();
  });

  // The whole pre-guard region, default parameters included, is inside the one fail-closed boundary.
  it.each(['explicit daemon option', 'env daemon marker'])
  ('stops the real loops when a default parameter throws before the guard (%s)', async (how) => {
    const brokenEnv = () => ({
      PATH: '/usr/bin:/bin', GH_TOKEN: 'fixture-personal',
      ...(how === 'env daemon marker' ? { XPC_SERVICE_NAME: 'com.we.fixture-daemon' } : {}),
      get WE_GITHUB_AUTH_CALLER() { throw TypeError('fixture unreadable caller'); },
    });
    for (const loop of ['pass', 'verify']) {
      const work = vi.fn(async () => ({ code: 0 }));
      const installShim = vi.fn(async () => ({ ok: true }));
      let thrown;
      const refresh = () => ensureFreshGithubAppEnv({
        ...NOOP_STATUS, env: brokenEnv(), ...(how === 'explicit daemon option' ? { daemon: true } : {}),
        identity: {}, policy: { auth: 'app' }, installShim, log: { error() {} },
      }).catch((e) => { thrown = e; throw e; });
      const attempt = loop === 'pass'
        ? runPassDaemonLoop({ refreshAuth: refresh, runPass: work, sleep: async () => {}, intervalMs: 1, maxRuns: 1 })
        : runLoopCycle({ ensureAuth: refresh, cycle: work });
      await expect(attempt).rejects.toThrow('refusing to run daemon without the gh auth guard');
      expect(work).not.toHaveBeenCalled();
      expect(installShim).not.toHaveBeenCalled();
      expect(thrown.cause?.message).toBe('fixture unreadable caller');
    }
  });

  it('keeps a throw AFTER the guard is installed as a transient refresh error (the guard stays in effect)', async () => {
    const err = TypeError('fixture cache unreadable');
    await expect(ensureFreshGithubAppEnv({
      ...NOOP_STATUS, env: { ...CONFIGURED_ENV }, daemon: true, caller: 'post-guard', identity: {}, policy: { auth: 'app' },
      installShim: async () => ({ ok: true }), readCache: () => { throw err; }, log: { error() {} },
    })).rejects.toBe(err);
  });

  it('a non-daemon caller still sees the original config error (no guard to protect)', async () => {
    await expect(ensureFreshGithubAppEnv({
      ...NOOP_STATUS, env: {}, daemon: false, caller: 'interactive', policy: { auth: 'app' },
      identity: { get callerRoles() { throw TypeError('fixture malformed identity'); } }, log: { error() {} },
    })).rejects.toThrow('fixture malformed identity');
  });

  it('installs the daemon refusal shim before a failed early refresh and before the tick', async () => {
    const { resolveDeliveryIdentity } = await import('../github-app-identity.mjs');
    const now = Date.now();
    const identity = resolveDeliveryIdentity({ tool: { worker: { appId: String(SYNTHETIC_INSTALLATION_ID), installations: { 'web-everything': String(SYNTHETIC_WORKER_INSTALLATION_ID) }, key: { file: '/fixture/worker-key' } } } });
    const events = [];
    const env = { GITHUB_TOKEN: 'fixture-personal' };
    const wrapped = withGithubAppAuth({ tickOnce: () => { events.push('tick'); } }, {
      ...NOOP_STATUS, env, identity, role: 'worker', daemon: true, perOwner: true, now,
      cachePath: '/fixture/cache.json',
      readCache: () => ({ v: CACHE_VERSION, appId: String(SYNTHETIC_INSTALLATION_ID), installationId: String(SYNTHETIC_WORKER_INSTALLATION_ID), token: 'fixture-worker', expiresAt: new Date(now + 20 * 60e3).toISOString() }),
      canReadKey: () => true,
      installShim: async () => { events.push('shim'); return { ok: true }; },
      mint: async () => { events.push('mint'); throw Error('fixture network unavailable'); },
      log: { error() {} },
    });
    await wrapped.tickOnce();
    expect(events).toEqual(['shim', 'mint', 'tick']);
  });

  it.each(['returned failure', 'thrown failure'])('does not mint or tick if the daemon guard cannot be installed (%s)', async (failure) => {
    const tickOnce = vi.fn();
    const mint = vi.fn();
    const wrapped = withGithubAppAuth({ tickOnce }, {
      ...NOOP_STATUS, env: { ...CONFIGURED_ENV }, daemon: true, perOwner: true, mint,
      installShim: async () => {
        if (failure === 'thrown failure') throw Error('fixture unwritable shim');
        return { ok: false };
      },
      log: { error() {} },
    });
    await expect(wrapped.tickOnce()).rejects.toThrow('refusing to run daemon without the gh auth guard');
    expect(mint).not.toHaveBeenCalled();
    expect(tickOnce).not.toHaveBeenCalled();
  });

  it.each([false, true])('uses the correct primary AND per-installation buffer (daemon=%s)', async (daemon) => {
    const { DAEMON_REFRESH_BUFFER_MS } = await import('../github-app-auth-env.mjs');
    expect(DAEMON_REFRESH_BUFFER_MS).toBe(30 * 60 * 1000);
    const now = Date.now();
    const env = { WE_GITHUB_APP_ID: String(SYNTHETIC_APP_ID), WE_GITHUB_APP_INSTALLATION_ID: String(SYNTHETIC_PRIMARY_OWNER_INSTALLATION_ID), WE_GITHUB_APP_PRIVATE_KEY_PATH: '/fixture/key', WE_GITHUB_APP_INSTALLATIONS: JSON.stringify({ 'web-everything': '11', 'frontier-ui': '22', plateauapp: '11' }) };
    const mint = vi.fn(async ({ installationId }) => ({ token: 'fixture-minted', expiresAt: new Date(now + 3600e3).toISOString(), permissions: FULL_PERMS }));
    const result = await ensureFreshGithubAppEnv({
      ...NOOP_STATUS, env, daemon, caller: 'buffer-probe', cachePath: '/fixture/cache.json', now,
      readCache: (path) => ({ v: CACHE_VERSION, appId: String(SYNTHETIC_APP_ID), installationId: path.includes('.22.') ? String(SYNTHETIC_WORKER_INSTALLATION_ID) : String(SYNTHETIC_PRIMARY_OWNER_INSTALLATION_ID), token: 'fixture-cached', expiresAt: new Date(now + 20 * 60e3).toISOString() }),
      writeCache: vi.fn(), mint, getInstallationInfo: async () => ({ repositorySelection: 'all' }),
      perOwner: true, installShim: async () => ({ ok: true }), required: { permissions: {}, repos: [] },
      log: { error() {} },
    });
    expect(result.applied).toBe(true);
    expect(mint.mock.calls.map(([args]) => args.installationId)).toEqual(daemon ? ['11', '22'] : []);
    expect(env.WE_GH_DAEMON_CALLER).toBe(daemon ? 'buffer-probe' : undefined);
  });

  it.each([false, true].flatMap((failLegacy) => ['mint', 'cache'].map((source) => [failLegacy, source])))
  ('refreshes legacy after the role applies, without replacing role outcome (legacy failure=%s, role source=%s)', async (failLegacy, source) => {
    const { resolveDeliveryIdentity } = await import('../github-app-identity.mjs');
    const now = Date.now();
    const identity = resolveDeliveryIdentity({ tool: { worker: { appId: String(SYNTHETIC_INSTALLATION_ID), installations: { 'web-everything': String(SYNTHETIC_WORKER_INSTALLATION_ID) }, key: { file: '/fixture/worker-key' } } } });
    const env = { ...CONFIGURED_ENV };
    const setEnv = vi.fn();
    const mint = vi.fn(async ({ appId }) => {
      if (failLegacy && appId === CONFIGURED_ENV.WE_GITHUB_APP_ID) throw Error('fixture unavailable');
      return { token: appId === '2' ? 'fixture-worker' : 'fixture-legacy', expiresAt: new Date(now + 3600e3).toISOString(), permissions: FULL_PERMS };
    });
    const writeCache = vi.fn();
    const writeStatus = vi.fn();
    const writeCallerStatus = vi.fn();
    const result = await ensureFreshGithubAppEnv({
      writeStatus, writeCallerStatus, caller: 'fixture-daemon', env, identity, role: 'worker', daemon: true, now, cachePath: '/fixture/cache.json',
      readCache: (path) => source === 'cache' && path !== '/fixture/cache.json'
        ? { v: CACHE_VERSION, appId: String(SYNTHETIC_INSTALLATION_ID), installationId: String(SYNTHETIC_WORKER_INSTALLATION_ID), token: 'fixture-worker', expiresAt: new Date(now + 3600e3).toISOString() }
        : null,
      writeCache, mint, canReadKey: () => true,
      getInstallationInfo: async () => ({ repositorySelection: 'all' }), required: { permissions: {}, repos: [] },
      extraInstallations: false, setEnv, installShim: async () => ({ ok: true }), log: { error() {} },
    });
    expect(result).toEqual({ applied: true, reason: 'ok', role: 'worker', requestedRole: 'worker', appId: String(SYNTHETIC_INSTALLATION_ID) });
    expect(mint.mock.calls.map(([a]) => a.appId)).toEqual(source === 'mint' ? ['2', CONFIGURED_ENV.WE_GITHUB_APP_ID] : [CONFIGURED_ENV.WE_GITHUB_APP_ID]);
    expect(setEnv).toHaveBeenCalledTimes(1);
    expect(setEnv).toHaveBeenCalledWith('fixture-worker');
    expect(env.WE_GH_AUTH_INSTALLATION).toBe('22');
    expect(env.WE_GH_AUTH_SOURCE).toBe(source);
    expect(env.WE_GH_AUTH_TOKEN_HASH).toBe(createHash('sha256').update('fixture-worker').digest('hex'));
    expect(writeStatus).not.toHaveBeenCalled();
    expect(writeCallerStatus).toHaveBeenCalledTimes(1);
    expect(writeCallerStatus).toHaveBeenCalledWith(expect.any(String), {
      caller: 'fixture-daemon', daemon: true, ...result, checkedAt: new Date(now).toISOString(),
    });
    if (!failLegacy) expect(writeCache).toHaveBeenCalledWith('/fixture/cache.json', expect.objectContaining({ token: 'fixture-legacy' }));
  });
});

// PR #5729 red team: the shim only guards a daemon while it is the FIRST gh on PATH. A shim dir that
// already appears later (an inherited PATH) must still be moved in front of the real gh.
describe('defaultInstallOwnerShim PATH precedence', () => {
  const dir = '/fixture/checkout/.gh-shim';
  const opts = { cachePath: '/fixture/cache.json', identity: { anyConfigured: false, roles: {} }, dir,
    exists: (path) => path === '/opt/homebrew/bin/gh', writeFile() {}, chmod() {}, mkdir() {} };

  it.each([
    ['later on PATH', `/opt/homebrew/bin:${dir}:/usr/bin`],
    ['absent from PATH', '/opt/homebrew/bin:/usr/bin'],
    ['already first', `${dir}:/opt/homebrew/bin:/usr/bin`],
  ])('puts the shim dir first when it is %s', async (_, path) => {
    const env = { WE_GH_DAEMON_CALLER: 'test-daemon', PATH: path };
    expect(await defaultInstallOwnerShim(env, opts)).toEqual({ ok: true, dir });
    expect(env.PATH.split(':')[0]).toBe(dir);
    const once = env.PATH;
    await defaultInstallOwnerShim(env, opts);
    expect(env.PATH).toBe(once); // idempotent across ticks
  });
});

// PR #5729 send-back — a daemon that forgets `daemon: true` (the drain did) still gets the refusal shim.
describe('daemon mode defaults from the env markers', () => {
  it('an XPC-only drain (com.plateau.drain-daemon, auth=app, no App identity) installs the refusal shim and gh auth token is refused', async () => {
    const work = mkdtempSync(join(tmpdir(), 'drain-gh-guard-'));
    try {
      const bin = join(work, 'bin');
      mkdirSync(bin);
      const invoked = join(work, 'gh-invoked');
      writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho called >> '${invoked}'\necho fixture-personal-token\n`, { mode: 0o755 });
      // node's own dir on PATH: the shim is a node script, and without it the shell's exit 127 would fake a refusal.
      const env = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, XPC_SERVICE_NAME: 'com.plateau.drain-daemon', GH_TOKEN: 'fixture-personal' };
      // The real installer and shim, kept in the fixture dir; the owning checkout is absent, so policy is the daemon default.
      const installShim = vi.fn((e, o) => defaultInstallOwnerShim(e, { ...o, dir: join(work, 'shim'), ghThrottleCliPath: join(work, 'scripts', 'lib', 'gh-throttle.mjs') }));
      await ensureFreshGithubAppEnv({
        ...NOOP_STATUS, env, caller: 'merge-ai-prs.mjs', identity: {}, policy: { auth: 'app' },
        cachePath: join(work, 'cache.json'), installShim, log: { error() {} },
      });
      expect(installShim).toHaveBeenCalledTimes(1);
      expect(env.PATH.split(':')[0]).toBe(join(work, 'shim'));
      const r = spawnSync('gh', ['auth', 'token'], { env, encoding: 'utf8', timeout: 20000 });
      expect(r.status).toBe(1);
      expect(r.stdout).not.toContain('fixture-personal-token');
      expect(existsSync(invoked)).toBe(false);
    } finally { rmSync(work, { recursive: true, force: true }); }
  }, 60_000); // imports the real shim module and spawns the rendered shim: over 5s on a loaded host

  it.each([
    ['explicit WE_GH_DAEMON_CALLER', { WE_GH_DAEMON_CALLER: 'drain' }, true],
    ['XPC com.we.*', { XPC_SERVICE_NAME: 'com.we.pass-daemon' }, true],
    ['XPC com.plateau.*', { XPC_SERVICE_NAME: 'com.plateau.drain-daemon' }, true],
    ['no marker', {}, false],
    ['a non-daemon XPC service', { XPC_SERVICE_NAME: 'application.com.apple.Terminal' }, false],
  ])('with `daemon` omitted: %s', async (_name, marker, daemon) => {
    const installShim = vi.fn(async () => ({ ok: false }));
    const run = ensureFreshGithubAppEnv({
      ...NOOP_STATUS, env: { PATH: '/usr/bin', ...marker }, caller: 'marker-test', identity: {}, policy: { auth: 'app' },
      cachePath: '/fixture/missing-cache.json', installShim, log: { error() {} },
    });
    if (daemon) {
      await expect(run).rejects.toThrow('refusing to run daemon without the gh auth guard');
      expect(installShim).toHaveBeenCalledTimes(1);
    } else {
      await run;
      expect(installShim).not.toHaveBeenCalled();
    }
  });
});
