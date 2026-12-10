/** Existing-lane fetch contract: laneGitHardeningEnv(scrubGitLocationEnv(env))
 * reaches SSH origins only via ssh on PATH, without inherited SSH commands,
 * credential helpers, askpass, or git terminal prompts. Authentication-required
 * HTTP(S) stays anonymous and fails closed. SSH's own prompts and gitQuiet's
 * clone path are outside this contract. All transports below are local fakes.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { canonicalRepoSlug } from '../lane-alternates.mjs';

// Do not probe the host's installed developer tools through pinDeveloperDir.
const originalExists = fs.existsSync;
const developerTools = vi.spyOn(fs, 'existsSync').mockImplementation(p =>
  p === '/Library/Developer/CommandLineTools' ? false : originalExists(p));
syncBuiltinESMExports();
afterAll(() => {
  developerTools.mockRestore();
  syncBuiltinESMExports();
});
// Acceptance always exercises the repository implementation, regardless of ambient env.
const loadHardeningUnderTest = () => import('../lane-git-hardening.mjs');
const { laneGitHardeningEnv, scrubGitLocationEnv, riskyLaneConfig } = await loadHardeningUnderTest();

describe('existing-lane SSH-origin credential boundary', () => {
  const gitBinary = '/usr/bin/git';
  const scp = 'git@github.com:longshoreai/longshore.git';
  const sshUrl = 'ssh://git@github.com/longshoreai/longshore.git';
  let root, lane, base, hardened, server, requests;
  const marker = name => join(root, `${name}.marker`);
  const git = (args, env = hardened) => new Promise((resolve, reject) => {
    execFile(gitBinary, args, {
      cwd: lane, env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error && (error.killed || error.signal || typeof error.code !== 'number')) return reject(error);
      resolve({ code: error?.code ?? 0, stdout, stderr });
    });
  });
  const ok = async args => expect(await git(args, base)).toMatchObject({ code: 0 });
  const origin = url => ok(['remote', 'add', 'origin', url]);
  const fetch = env => git(['fetch', '--prune', 'origin'], env);
  const noPrograms = () => {
    for (const name of ['helper', 'askpass', 'evil']) expect(existsSync(marker(name)), `${name} ran`).toBe(false);
  };
  const challenge = async () => {
    requests = 0;
    server = createServer((_req, res) => {
      requests++;
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="fixture"' });
      res.end();
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${server.address().port}/longshoreai/longshore.git`;
  };
  const assertSsh = async () => {
    const result = await fetch(hardened);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('fake ssh: no network');
    noPrograms();
    const rows = readFileSync(join(root, 'ssh-calls.jsonl'), 'utf8').trim().split('\n').map(row => JSON.parse(row));
    expect(rows).toHaveLength(1);
    expect(rows[0].argv).toContain('git@github.com');
    expect(rows[0].argv.join(' ')).toMatch(/git-upload-pack '?\/?longshoreai\/longshore\.git'?/);
    expect(rows[0].env).not.toHaveProperty('SSH_ASKPASS');
    expect(rows[0].env).not.toHaveProperty('GIT_ASKPASS');
    expect([undefined, 'version=2']).toContain(rows[0].env.GIT_PROTOCOL);
  };
  const assertAnonymous = async () => {
    const result = await fetch(hardened);
    expect(requests).toBeGreaterThan(0);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toMatch(/could not read Username/);
    noPrograms();
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'lane-ssh-origin-'));
    lane = join(root, 'fixture-lane');
    for (const dir of [lane, join(root, 'bin'), join(root, 'home', '.config'), join(root, 'tmp')]) {
      mkdirSync(dir, { recursive: true });
    }
    const program = (name, source) => writeFileSync(join(root, 'bin', name), `#!${process.execPath}\n${source}\n`, { mode: 0o755 });
    for (const name of ['helper', 'askpass', 'evil']) {
      program(name, `require('node:fs').writeFileSync(${JSON.stringify(marker(name))}, 'ran'); process.exit(1);`);
    }
    program('ssh', `require('node:fs').appendFileSync(${JSON.stringify(join(root, 'ssh-calls.jsonl'))},
      JSON.stringify({ argv: process.argv.slice(2), env: {
        GIT_PROTOCOL: process.env.GIT_PROTOCOL, SSH_ASKPASS: process.env.SSH_ASKPASS, GIT_ASKPASS: process.env.GIT_ASKPASS
      } }) + '\\n'); process.stderr.write('fake ssh: no network\\n'); process.exit(128);`);
    base = {
      PATH: `${join(root, 'bin')}:${dirname(gitBinary)}:/usr/bin:/bin`,
      HOME: join(root, 'home'), XDG_CONFIG_HOME: join(root, 'home', '.config'),
      TMPDIR: join(root, 'tmp'), GIT_CONFIG_NOSYSTEM: '1', LANG: 'C',
      GIT_ASKPASS: join(root, 'bin', 'askpass'), SSH_ASKPASS: join(root, 'bin', 'askpass'),
      GIT_SSH_COMMAND: join(root, 'bin', 'evil'), GIT_SSH: join(root, 'bin', 'evil'),
      GIT_CONFIG_PARAMETERS: `'credential.helper'='!${join(root, 'bin', 'helper')}'`,
    };
    writeFileSync(join(base.HOME, '.gitconfig'), `[credential]\n helper = !${join(root, 'bin', 'helper')}\n[core]\n askPass = ${base.GIT_ASKPASS}\n`);
    hardened = laneGitHardeningEnv(scrubGitLocationEnv(base));
    await ok(['init', '-q']);
  });

  afterEach(async () => {
    try {
      if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    } finally {
      server = undefined;
      if (root) rmSync(root, { recursive: true, force: true });
    }
  });

  it('S7 ignores an ambient module override and tests only repository hardening', async () => {
    const replacement = join(root, 'replacement.mjs');
    writeFileSync(replacement, `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(marker('replacement'))}, 'ran');
      export const laneGitHardeningEnv = env => env;
      export const scrubGitLocationEnv = env => env;
      export const riskyLaneConfig = () => [];`);
    vi.stubEnv('LANE_SSH_ORIGIN_MUTANT_MODULE', replacement);
    try {
      const loaded = await loadHardeningUnderTest();
      expect(existsSync(marker('replacement')), 'replacement module executed').toBe(false);
      expect(loaded.laneGitHardeningEnv).toBe(laneGitHardeningEnv);
      expect(loaded.scrubGitLocationEnv).toBe(scrubGitLocationEnv);
      expect(loaded.riskyLaneConfig).toBe(riskyLaneConfig);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('P1 positive control: an unhardened HTTP challenge runs the helper', async () => {
    await origin(await challenge());
    expect((await fetch(base)).code).not.toBe(0);
    expect(requests).toBeGreaterThan(0);
    expect(existsSync(marker('helper'))).toBe(true);
  });

  it('P2 positive control: unhardened SSH runs the inherited evil command', async () => {
    await origin(scp);
    expect((await fetch(base)).code).not.toBe(0);
    expect(existsSync(marker('evil'))).toBe(true);
  });

  it.each([['S1', scp], ['S2', sshUrl]])('%s SSH fetch uses only pinned ssh with scrubbed env (%s)', async (_id, url) => {
    await origin(url);
    await assertSsh();
  });

  it('S3 HTTP authentication fails closed without helper, askpass or terminal prompts', async () => {
    await origin(await challenge());
    await assertAnonymous();
  });

  it('S4 hardened env pins credentials and ssh, disables prompts and preserves fixture HOME', () => {
    const pins = Object.fromEntries(Array.from({ length: Number(hardened.GIT_CONFIG_COUNT) }, (_, i) =>
      [hardened[`GIT_CONFIG_KEY_${i}`], hardened[`GIT_CONFIG_VALUE_${i}`]]));
    expect(pins).toMatchObject({ 'credential.helper': '', 'core.askPass': '', 'core.sshCommand': 'ssh' });
    expect(hardened.GIT_TERMINAL_PROMPT).toBe('0');
    for (const key of ['GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_SSH_COMMAND', 'GIT_SSH', 'GIT_CONFIG_PARAMETERS']) {
      expect(hardened).not.toHaveProperty(key);
    }
    expect(hardened.HOME).toBe(join(root, 'home'));
  });

  it.each(['SSH', 'HTTP'])('S5 lane-local config cannot re-enable programs for %s', async transport => {
    await ok(['config', '--local', 'credential.helper', `!${join(root, 'bin', 'helper')}`]);
    await ok(['config', '--local', 'core.askPass', join(root, 'bin', 'askpass')]);
    await ok(['config', '--local', 'core.sshCommand', join(root, 'bin', 'evil')]);
    await origin(transport === 'SSH' ? scp : await challenge());
    if (transport === 'SSH') await assertSsh(); else await assertAnonymous();
  });

  it('S6 config hygiene permits SSH origin, rejects rewrites and canonicalizes transports', () => {
    const config = `local\0remote.origin.url\n${scp}\0`;
    expect(riskyLaneConfig(config)).toEqual([]);
    expect(riskyLaneConfig(`${config}local\0url.https://evil/.insteadof\nhttps://github.com/\0`))
      .toEqual(['url.https://evil/.insteadof']);
    for (const url of [scp, sshUrl, 'https://github.com/longshoreai/longshore.git']) {
      expect(canonicalRepoSlug(url)).toBe('github.com/longshoreai/longshore');
    }
  });
});
