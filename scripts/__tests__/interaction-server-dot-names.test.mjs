/** The file server of the browser tests (tests/interaction/serve.mjs) gives out nothing whose name starts with a dot. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

let server; let port;
// The path goes out as written: fetch() would tidy it up first.
const status = path => new Promise((done, failed) => {
  request({ host: 'localhost', port, path }, res => { res.resume(); done(res.statusCode); }).on('error', failed).end();
});

beforeAll(async () => {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  port = probe.address().port;
  probe.close();
  await once(probe, 'close');
  server = spawn(process.execPath, [resolve(process.cwd(), 'tests/interaction/serve.mjs')], {
    env: { ...process.env, WE_INTERACTION_PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await once(server.stdout, 'data');
});
afterAll(async () => {
  if (!server || server.exitCode !== null) return;
  const gone = once(server, 'exit');
  server.kill();
  await gone;
});

describe('the file server of the browser tests', () => {
  it('serves a page of the tests', async () => {
    expect(await status('/tests/interaction/fixtures/router-example.html')).toBe(200);
  });

  // A link has a harmless name and another target; the target answers to the same rule.
  it('refuses a link to a hidden file or to a file outside the repository', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'interaction-outside-'));
    const inside = mkdtempSync(join(process.cwd(), 'tests/interaction/linked-'));
    try {
      writeFileSync(join(outside, 'secret.txt'), 'made up\n');
      symlinkSync(join(outside, 'secret.txt'), join(inside, 'out.txt'));
      symlinkSync(resolve(process.cwd(), '.gitignore'), join(inside, 'hidden.txt'));
      symlinkSync(resolve(process.cwd(), 'tests/interaction/fixtures/router-example.html'), join(inside, 'page.html'));
      const at = `/tests/interaction/${basename(inside)}`;
      expect(await status(`${at}/out.txt`)).toBe(403);
      expect(await status(`${at}/hidden.txt`)).toBe(403);
      expect(await status(`${at}/page.html`)).toBe(200);
    } finally {
      rmSync(inside, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it.each(['/.gitignore','/%2egitignore', '/%2Egitignore', '/.github/workflows/ci.yml', '/%2egithub%2fworkflows%2fci.yml', '/tests/../.gitignore',
    '/tests/%2e%2e/.gitignore', '/tests/%2e%2e%2f.gitignore', '/tests%5c.hidden', '//localhost/.gitignore'])('refuses %s', async path => {
    expect(await status(path)).toBe(403);
  });
});
