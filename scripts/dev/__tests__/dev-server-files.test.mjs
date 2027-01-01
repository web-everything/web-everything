// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Duplex } from 'node:stream';
import { createServer, mergeConfig } from 'vite';
import config from '../../../vite.config.mts';

// The dev server's own request handling with the repository's settings, in this process: it opens no port.
const ROOT = resolve(__dirname, '../../..');
const KEPT = 'kept-outside-the-checkouts';
let server;
let outside;

beforeAll(async () => {
  outside = mkdtempSync(join(tmpdir(), 'we-dev-server-files-'));
  for (const name of ['kept.txt', 'kept.js', 'kept.html', 'kept.json', 'kept.svg']) writeFileSync(join(outside, name), name.endsWith('.json') ? JSON.stringify(KEPT) : `/* ${KEPT} */`);
  const ours = await config({ command: 'serve', mode: 'development' });
  server = await createServer(mergeConfig(ours, {
    configFile: false,
    logLevel: 'silent',
    root: ROOT,
    cacheDir: join(outside, 'cache'),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  }));
});
afterAll(() => server?.close());

/** What the server answers to one address, asked as a page would. */
function ask(url, from = server) {
  return new Promise((done, fail) => {
    const sent = [];
    const socket = new Duplex({ read() {}, write(chunk, _encoding, next) { sent.push(chunk); next(); } });
    const request = Object.assign(new IncomingMessage(socket), { method: 'GET', url, headers: { host: 'localhost:3000', accept: '*/*' } });
    const response = new ServerResponse(request);
    response.assignSocket(socket);
    response.on('finish', () => done({ status: response.statusCode, text: Buffer.concat(sent).toString('utf8') }));
    from.middlewares.handle(request, response, (error) => {
      if (error) return fail(error);
      response.statusCode = 404;
      response.end();
    });
  });
}

describe('the files the dev server serves', () => {
  it('serves a file of this checkout, by its own address and by its path on the computer', async () => {
    for (const url of ['/package.json', `/@fs${ROOT}/package.json`]) {
      const { status, text } = await ask(url);
      expect(status, url).toBe(200);
      expect(text, url).toContain('"devDependencies"');
    }
  });

  it.each(['', '?raw', '?url', '?import&raw', '?raw??', '?inline', '?import&url&inline'])('refuses a file outside the checkouts, asked with "%s"', async (query) => {
    for (const name of ['kept.txt', 'kept.js', 'kept.html', 'kept.json', 'kept.svg']) {
      for (const start of ['/@fs', '/@fs/', `/@fs${ROOT}/..${'/..'.repeat(ROOT.split('/').length)}`]) {
        const url = `${start}${outside}/${name}${query}`;
        const { status, text } = await ask(url);
        expect(status, url).toBeGreaterThanOrEqual(400);
        expect(text, url).not.toContain(KEPT);
      }
    }
  });

  it('refuses the settings, keys and git data of a checkout', async () => {
    // A folder that is served, with a file of each name in it: a refusal counts only for a file that is there.
    const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'we-dev-server-checkout-')));
    const plant = (name) => {
      mkdirSync(dirname(join(checkout, name)), { recursive: true });
      writeFileSync(join(checkout, name), name.endsWith('.json') ? JSON.stringify(KEPT) : KEPT);
    };
    const own = await createServer({ configFile: false, logLevel: 'silent', root: ROOT, cacheDir: join(outside, 'cache-own'),
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { ...server.config.server.fs, allow: [checkout] } } });
    try {
      for (const name of ['plain.txt', 'plain.html']) {
        plant(name);
        const plain = await ask(`/@fs${checkout}/${name}`, own);
        expect(plain.status, name).toBe(200);
        expect(plain.text, name).toContain(KEPT);
      }
      const names = ['.env', '.env.local', '.npmrc', '.git/config', 'some.pem', 'some.key', 'some.crt', '.cloudflare.env', 'deploy.env',
        '.dev.vars', '.netrc', 'some.p12', 'some.pfx', 'id_rsa', 'id_ed25519', '.claude/settings.local.json', '.conveyor/state.json', '.conveyor/state.html',
        '.operations/runs/one.json', '.operations/runs/one.html', '.kept.html'];
      for (const name of names.flatMap((n) => [n, `inner/${n}`])) {
        plant(name);
        for (const query of ['', '?raw', '?url', '?import&raw']) {
          const { status, text } = await ask(`/@fs${checkout}/${name}${query}`, own);
          expect(status, name + query).toBe(403);
          expect(text, name + query).not.toContain(KEPT);
        }
      }
    } finally {
      await own.close();
    }
    const { deny } = server.config.server.fs;
    expect(deny).toEqual(expect.arrayContaining(['.env', '.env.*', '*.{crt,pem,key}', '.npmrc', '**/.git/**']));
  });

  it('serves this checkout and Frontier UI, and no dev panel unless it is asked for', () => {
    const { strict, allow } = server.config.server.fs;
    expect(strict).toBe(true);
    const named = allow.filter((folder) => !folder.includes('node_modules'));
    expect(named).toEqual(expect.arrayContaining([ROOT, resolve(ROOT, '../frontierui')]));
    expect(named.every((folder) => [ROOT, resolve(ROOT, '../frontierui')].some((known) => folder === known || (existsSync(known) && folder === realpathSync(known))))).toBe(true);
    expect(allow.some((folder) => folder.includes('plateau-app'))).toBe(false);
    expect(server.config.plugins.map(({ name }) => name).filter((name) => /panel|explorer/i.test(name))).toEqual([]);
  });

  it('serves the checkout of the dev panel only when the panel is asked for', async () => {
    const allowed = async (asked) => {
      vi.resetModules();
      vi.stubEnv('WE_DEV_PANEL', asked);
      try {
        const { default: fresh } = await import('../../../vite.config.mts');
        return (await fresh({ command: 'build', mode: 'production' })).server.fs.allow;
      } finally {
        vi.unstubAllEnvs();
      }
    };
    const panel = resolve(ROOT, '../plateau-app');
    expect(await allowed('1')).toContain(panel);
    for (const asked of ['', '0', 'true']) expect(await allowed(asked), asked).not.toContain(panel);
  });

  it('does not start without the dev panel when the panel is asked for and its folder is missing', async () => {
    vi.doMock('node:fs', async (original) => {
      const fs = await original();
      return { ...fs, existsSync: (path) => !String(path).includes('plateau-app') && fs.existsSync(path) };
    });
    const start = async (asked) => {
      vi.resetModules();
      vi.stubEnv('WE_DEV_PANEL', asked);
      const { default: fresh } = await import('../../../vite.config.mts');
      return fresh({ command: 'serve', mode: 'development' });
    };
    try {
      await expect(start('1')).rejects.toThrow('WE_DEV_PANEL=1 asks for the dev panel');
      expect((await start('')).plugins.length).toBeGreaterThan(0);
    } finally {
      vi.doUnmock('node:fs');
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
