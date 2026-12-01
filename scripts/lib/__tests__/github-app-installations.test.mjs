import { SYNTHETIC_APP_ID, SYNTHETIC_RETIRED_INSTALLATION_ID } from './fixtures/synthetic-github-ids.mjs';
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  OWNER_INSTALLATIONS, installationForOwner, installationMap, ownerFromGhArgv, ownerFromRemoteUrl, canonicalOwner,
  installationCachePath, remapLegacyInstallationId, LEGACY_PERSONAL_INSTALLATION_ID,
} from '../github-app-installations.mjs';
import { renderGhShimScript } from '../gh-app-shim.mjs';
import { ensureFreshGithubAppEnv, resolveGithubAppEnvConfig, CACHE_VERSION } from '../github-app-auth-env.mjs';

describe('owner -> installation selection', () => {
  const ownerMap = Object.freeze({
    'web-everything': '1000001',
    'frontier-ui': '1000002',
    plateauapp: '1000003',
  });
  const installationConfig = { ownerInstallations: ownerMap, legacyInstallationId: String(SYNTHETIC_RETIRED_INSTALLATION_ID) };

  it('maps each new org to its installation, case-insensitively', () => {
    expect(installationForOwner('web-everything', {}, ownerMap)).toBe('1000001');
    expect(installationForOwner('Frontier-UI', {}, ownerMap)).toBe('1000002');
    expect(installationForOwner('plateauapp', {}, ownerMap)).toBe('1000003');
  });
  it('returns null for an unknown owner (personal-auth fallback), including the retired personal account', () => {
    expect(installationForOwner('chalbert')).toBeNull();
    expect(installationForOwner('')).toBeNull();
    expect(installationForOwner('constructor')).toBeNull();
  });
  it('lets WE_GITHUB_APP_INSTALLATIONS add an owner and ignores a malformed override', () => {
    expect(installationForOwner('new-org', { WE_GITHUB_APP_INSTALLATIONS: '{"new-org":"42"}' })).toBe('42');
    expect(installationMap({ WE_GITHUB_APP_INSTALLATIONS: '{not json' })).toEqual(OWNER_INSTALLATIONS);
  });
  it('remaps the legacy personal installation id to the web-everything org installation', () => {
    expect(remapLegacyInstallationId('930002', {}, installationConfig)).toBe('1000001');
    expect(remapLegacyInstallationId('999', {}, installationConfig)).toBe('999');
    expect(resolveGithubAppEnvConfig({ WE_GITHUB_APP_ID: String(SYNTHETIC_APP_ID), WE_GITHUB_APP_INSTALLATION_ID: String(SYNTHETIC_RETIRED_INSTALLATION_ID), WE_GITHUB_APP_PRIVATE_KEY_PATH: '/k' }, installationConfig).installationId).toBe('1000001');
  });
  it('reads the owner from gh argv forms', () => {
    expect(ownerFromGhArgv(['pr', 'list', '--repo', 'frontier-ui/frontierui'])).toBe('frontier-ui');
    expect(ownerFromGhArgv(['pr', 'view', '3', '--repo=plateauapp/plateau-app'])).toBe('plateauapp');
    expect(ownerFromGhArgv(['pr', 'view', '-R', 'web-everything/web-everything'])).toBe('web-everything');
    expect(ownerFromGhArgv(['api', 'repos/frontier-ui/frontierui/pulls'])).toBe('frontier-ui');
    expect(ownerFromGhArgv(['auth', 'status'])).toBeNull();
  });
  it.each([
    ['-f', 'o=frontier-ui', '-f', 'n=frontier-ui'],
    ['-F', 'r=x'],
    ['--field', 'o=x'],
    ['--raw-field=r=x'],
    ['--raw-field', 'o=x'],
    ['--field=r=x'],
    ['-fo=x'],
    ['-f=o=frontier-ui', '-f=r=frontierui'],
    ['-F=o=frontier-ui', '-F=r=frontierui'],
    ['-if=o=frontier-ui', '-iF=r=frontierui'],
    ['-f=o'],
    ['-F=r='],
    ['-iFo=x'],
    ['-if', 'r=x'],
    ['-f', 'o'],
    ['-f', 'o='],
    ['-F', 'r'],
    ['-F', 'r='],
    ['-f', 'o=x', '-f', 'owner=frontier-ui', '-f', 'name=frontierui'],
    ['-f', 'owner=frontier-ui', '-f', 'name=frontierui', '-f', 'o=x'],
    ['-f', 'o=x', '-f', 'owner=frontier-ui', '-f', 'name=frontierui', '--repo', 'a/b'],
    ['--repo', 'a/b', '-f', 'r=x'],
  ])('abbreviated graphql repo fields refuse: %j', (...fields) => {
    expect(ownerFromGhArgv(['api', 'graphql', ...fields])).toBe(false);
  });
  it('graphql repo resolution is otherwise unchanged', () => {
    const fields = ['-f', 'owner=Frontier-UI', '-f', 'name=frontierui'];
    const expected = canonicalOwner('Frontier-UI', 'frontierui');
    for (const extra of [
      ['-F', 'n=7'],
      ['-f', 'query=query($o:String!,$r:String!){repository(owner:$o,name:$r){id}}'],
      ['-H', 'o: r'],
      ['-f', 'org=x'],
      ['--repo', 'a/b'],
    ]) expect(ownerFromGhArgv(['api', 'graphql', ...fields, ...extra])).toBe(expected);
    expect(ownerFromGhArgv(['api', 'graphql', '-f', 'owner=Frontier-UI', '-f', 'repo=frontierui'])).toBe(expected);
    expect(ownerFromGhArgv(['api', 'graphql', '--repo', 'frontier-ui/frontierui'])).toBe('frontier-ui');
    expect(ownerFromGhArgv(['api', 'graphql'])).toBeNull();
    expect(ownerFromGhArgv(['api', 'graphql', '-f', 'owner=frontier-ui'])).toBe(false);
    expect(ownerFromGhArgv(['pr', 'view', '-R', 'o/r'])).toBe('o');
    expect(ownerFromGhArgv(['api', 'repos/frontier-ui/frontierui', '-f', 'o=x', '-F', 'r=x'])).toBe('frontier-ui');
  });
  it.each([
    [['-iH', 'Accept: x', 'repos/plateauapp/plateau-app'], 'plateauapp'],
    [['-XPOST', '--cache=1h', 'repos/plateauapp/plateau-app'], 'plateauapp'],
    [['--template', 'repos/plateauapp/plateau-app', 'user'], null],
    [['--field', 'repos/plateauapp/plateau-app', 'user'], null],
    [['user', 'repos/plateauapp/plateau-app'], null],
    [['graphql', '-fquery=owner=wrong', '-Fowner=chalbert', '--field=name=plateau-app'], 'plateauapp'],
    [['graphql', '--template', 'owner=wrong', '-fowner=plateauapp', '-fname=plateau-app'], 'plateauapp'],
    [['graphql', '--template', '--field=owner=x'], null],
    [['graphql', '-f=owner', '-fquery=anything'], false],
    [['graphql', '-f=owner=frontier-ui', '-F=name=frontierui'], 'frontier-ui'],
    [['graphql', '-iF=owner=frontier-ui', '-if=repo=frontierui'], 'frontier-ui'],
    [['graphql', '-R=frontier-ui/frontierui'], 'frontier-ui'],
    [['graphql', '-f==o=frontier-ui'], null],
    [['graphql', '-f', '=o=frontier-ui'], null],
    [['graphql', '-fowner=plateauapp', '-fname=plateau-app', '-Frepo=other'], false],
    [['graphql', '-fowner=plateauapp', '-Frepo=other', '-fname=plateau-app'], false],
    [['graphql', '-Fowner=@owner.txt', '-Fname=plateau-app'], false],
    [['graphql', '-fowner=plateauapp', '-fowner=frontier-ui', '-fname=plateau-app'], false],
    [['graphql', '-fowner=plateauapp'], false],
    [['graphql', '-fowner=plateauapp\n', '-fname=plateau-app'], false],
    [['graphql', '-f=owner', '-fname=plateau-app'], false],
    [['graphql', '-fowner', '-fname=plateau-app'], false],
    [['graphql', '-fquery=query { viewer { login } }'], null],
    [['graphql', '-fowner=plateauapp', '-fname=plateau-app', '-Frepo=plateau-app'], 'plateauapp'],
  ])('parses api argv %j without mistaking option content for targets', (args, expected) => {
    expect(ownerFromGhArgv(['api', ...args])).toBe(expected);
  });
  it.each([
    ['-H', 'Accept: x'], ['--header', 'Accept: x'],
    ['-X', 'GET'], ['--method', 'GET'],
    ['-f', 'query=owner=ignored'], ['--raw-field', 'query=owner=ignored'],
    ['-F', 'query=owner=ignored'], ['--field', 'query=owner=ignored'],
    ['--input', 'request.json'], ['-q', '.name'], ['--jq', '.name'],
    ['-t', 'owner=ignored'], ['--template', 'owner=ignored'],
    ['--cache', '1h'], ['--hostname', 'github.com'],
    ['-R', 'plateauapp/plateau-app'], ['--repo', 'plateauapp/plateau-app'],
    ['-p', 'cors'], ['--preview', 'cors'],
  ])('skips value-taking api option %s before a sibling endpoint', (option, value) => {
    expect(ownerFromGhArgv(['api', option, value, 'repos/plateauapp/plateau-app'])).toBe('plateauapp');
  });
  it('reads the owner from https and ssh remotes, masking credentials', () => {
    expect(ownerFromRemoteUrl('https://github.com/plateauapp/plateau-app.git')).toBe('plateauapp');
    expect(ownerFromRemoteUrl('git@github.com:frontier-ui/frontierui.git')).toBe('frontier-ui');
    expect(ownerFromRemoteUrl('https://x-access-token:abc@github.com/web-everything/web-everything')).toBe('web-everything');
    expect(ownerFromRemoteUrl('/local/path')).toBeNull();
  });
  it('derives a per-installation cache path', () => {
    expect(installationCachePath('/h/.claude/github-app-token/web-everything.json', '7')).toBe('/h/.claude/github-app-token/web-everything.7.json');
  });
});

describe('minter keeps one cache per installation', () => {
  it('mints and caches every mapped installation, and applies the primary to GH_TOKEN', async () => {
    const files = {};
    const minted = [];
    const env = { WE_GITHUB_APP_ID: String(SYNTHETIC_APP_ID), WE_GITHUB_APP_INSTALLATION_ID: String(LEGACY_PERSONAL_INSTALLATION_ID), WE_GITHUB_APP_PRIVATE_KEY_PATH: '/k' };
    const exp = new Date(Date.now() + 3600e3).toISOString();
    const result = await ensureFreshGithubAppEnv({
      env, cachePath: '/c/web-everything.json', now: Date.now(),
      readCache: (p) => files[p] ?? null, writeCache: (p, d) => { files[p] = d; },
      mint: async ({ installationId }) => { minted.push(String(installationId)); return { token: `tok-${installationId}`, expiresAt: exp, permissions: { metadata: 'read', pull_requests: 'write', issues: 'write', contents: 'write', workflows: 'write', checks: 'read', statuses: 'read', actions: 'read' } }; },
      getInstallationInfo: async () => ({ repositorySelection: 'all' }),
      writeStatus: () => {}, log: { error() {} },
    });
    expect(result.applied).toBe(true);
    expect(env.GH_TOKEN).toBe(`tok-${OWNER_INSTALLATIONS["web-everything"]}`);
    expect(minted.sort()).toEqual([String(OWNER_INSTALLATIONS["frontier-ui"]), String(OWNER_INSTALLATIONS["plateauapp"]), String(OWNER_INSTALLATIONS["web-everything"])]);
    for (const id of [String(OWNER_INSTALLATIONS["web-everything"]), String(OWNER_INSTALLATIONS["frontier-ui"]), String(OWNER_INSTALLATIONS["plateauapp"])]) {
      expect(files[`/c/web-everything.${id}.json`].token).toBe(`tok-${id}`);
    }
  });
});

describe('generated shim picks the token by repo owner', () => {
  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), 'shim-owner-'));
    const fakeGh = join(dir, 'gh');
    writeFileSync(fakeGh, '#!/bin/sh\necho "token=$GH_TOKEN"\n');
    chmodSync(fakeGh, 0o755);
    const cachePath = join(dir, 'web-everything.json');
    const exp = new Date(Date.now() + 3600e3).toISOString();
    for (const [owner, id] of Object.entries(OWNER_INSTALLATIONS)) {
      writeFileSync(installationCachePath(cachePath, id), JSON.stringify({ v: CACHE_VERSION, appId: String(SYNTHETIC_APP_ID), installationId: id, token: `T-${owner}`, expiresAt: exp }));
    }
    const shim = join(dir, 'shim.js');
    writeFileSync(shim, renderGhShimScript({ realGhPath: fakeGh, cachePath, ghThrottleCliPath: join(dir, 'missing-throttle.mjs') }));
    const run = (args, env = {}) => spawnSync(process.execPath, [shim, ...args], { encoding: 'utf8', cwd: dir, env: { ...process.env, GH_TOKEN: '', GH_REPO: '', HOME: dir,
      // A daemon-run verify inherits these markers, which put the shim in refuse mode.
      WE_GH_DAEMON_CALLER: undefined, XPC_SERVICE_NAME: undefined, WE_GH_AUTH_PERSONAL_FALLBACK: undefined, ...env } });
    return { run, cachePath };
  };
  it.each([
    ['frontier-ui/frontierui', 'T-frontier-ui'],
    ['plateauapp/plateau-app', 'T-plateauapp'],
    ['web-everything/web-everything', 'T-web-everything'],
  ])('uses the %s installation token', (slug, expected) => {
    const { run } = setup();
    expect(run(['pr', 'list', '--repo', slug]).stdout).toContain(`token=${expected}`);
  });
  it.each(['-f=', '-F=', '-if=', '-iF='])('refuses abbreviated fields joined with %s before using ambient credentials', (flag) => {
    const { run } = setup();
    const result = run(['api', 'graphql', '-f', 'query=query($o:String!,$r:String!){repository(owner:$o,name:$r){id}}',
      `${flag}o=frontier-ui`, `${flag}r=frontierui`], { GH_REPO: 'web-everything/web-everything' });
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('token=');
    expect(result.stderr).toContain('REFUSING personal-auth fallback: unresolved GraphQL owner/name/repo fields');
  });
  it.each([
    ['--preview', 'cors'], ['-p', 'cors'], ['--preview=cors'], ['-pcors'], ['-ip', 'cors'],
  ])('selects sibling credentials with preview option %j before the endpoint', (...preview) => {
    const { run } = setup();
    const result = run(['api', ...preview, 'repos/plateauapp/plateau-app']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('token=T-plateauapp');
  });
  it('falls back to personal auth with a warning for an unknown owner', () => {
    const { run } = setup();
    const r = run(['pr', 'list', '--repo', 'someone-else/repo']);
    expect(r.stdout).toContain('token=\n');
    expect(r.stderr).toMatch(/no GitHub App installation is configured for owner "someone-else"/);
  });
});

describe('legacy chalbert slugs resolve to the new owner', () => {
  it('maps chalbert/<moved repo> to the repo\'s new org, from argv, remotes and api paths', async () => {
    const { canonicalOwner } = await import('../github-app-installations.mjs');
    expect(canonicalOwner('chalbert', 'frontierui')).toBe('frontier-ui');
    expect(canonicalOwner('chalbert', 'unrelated')).toBe('chalbert');
    expect(ownerFromGhArgv(['pr', 'list', '--repo', 'chalbert/plateau-app'])).toBe('plateauapp');
    expect(ownerFromGhArgv(['api', 'repos/chalbert/web-everything/pulls'])).toBe('web-everything');
    expect(ownerFromRemoteUrl('https://github.com/chalbert/webeverything.git')).toBe('web-everything');
  });
});

describe('legacy slugs from old origin remotes are canonicalized before reaching gh --repo', () => {
  it('canonicalizeSlug maps chalbert/<known repo> and leaves everything else alone', async () => {
    const { canonicalizeSlug, repoKeyForSlug } = await import('../constellation-repos.mjs');
    expect(canonicalizeSlug('chalbert/web-everything')).toBe('web-everything/web-everything');
    expect(canonicalizeSlug('chalbert/webeverything')).toBe('web-everything/web-everything');
    expect(canonicalizeSlug('chalbert/frontierui')).toBe('frontier-ui/frontierui');
    expect(canonicalizeSlug('chalbert/plateau-app')).toBe('plateauapp/plateau-app');
    expect(canonicalizeSlug('chalbert/other-repo')).toBe('chalbert/other-repo');
    expect(canonicalizeSlug('acme/frontierui')).toBe('acme/frontierui');
    expect(repoKeyForSlug('chalbert/frontierui')).toBe('frontierui');
  });
  it('the drain sweeps the declared per-org slugs even when self comes from a legacy origin', async () => {
    const { resolveRepos } = await import('../../merge-ai-prs.mjs');
    expect(resolveRepos({ self: 'chalbert/web-everything' }))
      .toEqual(['web-everything/web-everything', 'frontier-ui/frontierui', 'plateauapp/plateau-app']);
    expect(resolveRepos({ self: 'frontier-ui/frontierui' })[0]).toBe('frontier-ui/frontierui');
    expect(resolveRepos({ repos: 'frontierui,chalbert/plateau-app', self: 'web-everything/web-everything' }))
      .toEqual(['frontier-ui/frontierui', 'plateauapp/plateau-app']);
  }, 60_000); // imports the ~7.5k-line drain module: over 5s on a loaded host
});
