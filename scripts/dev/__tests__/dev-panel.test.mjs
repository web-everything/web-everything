// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import nunjucks from 'nunjucks';
import { createServer } from 'vite';
import { loadDevPanel } from '../dev-panel-plugins.mjs';

const ROOT = resolve(__dirname, '../../..');
const require = createRequire(import.meta.url);
const SERVE = { command: 'serve', mode: 'development' };

afterEach(() => vi.unstubAllEnvs());

/** The page data as Eleventy reads it, with these two settings. */
function pageData(asked, mode) {
  vi.stubEnv('WE_DEV_PANEL', asked);
  vi.stubEnv('ELEVENTY_RUN_MODE', mode);
  const file = join(ROOT, 'src/_data/devPanel.js');
  delete require.cache[file];
  return require(file);
}

const layout = readFileSync(join(ROOT, 'src/_layouts/base.njk'), 'utf8');
const draw = (devPanel) => new nunjucks.Environment(null, { autoescape: true })
  .renderString(layout, { devPanel, page: { url: '/' }, links: {}, chrome: {}, tokenCss: '', content: '' });
const PARTS = ['Spec Explorer', 'claude-panel', '/__dev-panel/selection'];

describe('the Spec Explorer on a page', () => {
  it('is there, with its button and what it sends, when the panel is asked for', () => {
    for (const mode of ['serve', 'watch']) {
      const page = draw(pageData('1', mode));
      for (const part of PARTS) expect(page, part).toContain(part);
    }
  });

  it.each([['', 'serve'], ['0', 'serve'], ['true', 'serve'], ['1', 'build'], ['', 'build']])('leaves nothing behind with WE_DEV_PANEL="%s" in the mode %s', (asked, mode) => {
    const page = draw(pageData(asked, mode));
    for (const part of PARTS) expect(page, part).not.toContain(part);
    expect(page).toContain("'--header-height', header.offsetHeight");
  });
});

describe('the plugins of the dev panel', () => {
  const panel = () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'we-panel-fixture-')));
    writeFileSync(join(folder, 'answer.ts'), "export const answer: string = 'the panel answers';\n");
    writeFileSync(join(folder, 'vite-plugin.ts'), `import { answer } from './answer';
export const devPanel = () => ({
  name: 'fixture-panel',
  configureServer(server: any) { server.middlewares.use('/__dev-panel/health', (_req: unknown, res: any) => res.end(answer)); },
});
`);
    return folder;
  };
  /** Just what the plugins use of a server. */
  const start = (plugins) => {
    const used = new Map();
    const heard = { change: [], add: [] };
    const watched = [];
    const server = {
      middlewares: { use: (path, answer) => used.set(path, answer) },
      watcher: { add: (files) => watched.push(...files), on: (kind, hear) => heard[kind].push(hear) },
      restart: vi.fn(),
    };
    for (const plugin of plugins) plugin.configureServer?.(server);
    return { server, used, watched, change: (file, kind = 'change') => heard[kind].forEach((hear) => hear(file)) };
  };

  it('answer what a page sends', async () => {
    const { used } = start(await loadDevPanel(panel(), SERVE));
    const end = vi.fn();
    used.get('/__dev-panel/health')({}, { end });
    expect(end).toHaveBeenCalledWith('the panel answers');
  });

  it('start the dev server again when a file of the panel changes, and for no other file', async () => {
    const folder = panel();
    const { server, watched, change } = start(await loadDevPanel(folder, SERVE));
    const files = ['answer.ts', 'vite-plugin.ts'].map((name) => join(folder, name));
    expect(watched.map((one) => realpathSync(one))).toEqual([folder]);
    for (const kind of ['change', 'add']) for (const other of [join(ROOT, 'package.json'), join(folder, 'notes.md')]) change(other, kind);
    expect(server.restart).not.toHaveBeenCalled();
    for (const file of files) change(file);
    expect(server.restart).toHaveBeenCalledTimes(2);
  });

  it('start a real server again when a file was taken away and is there again, not while it is gone', async () => {
    const folder = panel();
    const plugins = await loadDevPanel(folder, SERVE);
    const server = await createServer({
      configFile: false, logLevel: 'silent', root: panel(), plugins, optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true, hmr: false, ws: false },
    });
    try {
      const restart = vi.spyOn(server, 'restart').mockResolvedValue();
      const file = join(folder, 'answer.ts');
      const seen = (kind) => new Promise((done) => { server.watcher.on(kind, (one) => { if (one.endsWith('answer.ts')) done(); }); });
      await new Promise((done) => { setTimeout(done, 500); }); // the watcher reads the files it was given
      const gone = seen('unlink');
      unlinkSync(file);
      await gone;
      expect(restart).not.toHaveBeenCalled();
      writeFileSync(file, "export const answer: string = 'again';\n");
      await vi.waitFor(() => expect(restart).toHaveBeenCalled(), { timeout: 5000 });
    } finally {
      await server.close();
    }
  }, 20_000);

  it('give the new answer after a real restart, again after the next one', async () => {
    const folder = panel();
    const file = join(folder, 'answer.ts');
    // A config file, so that a restart reads the panel again, as with vite.config.mts.
    const root = panel();
    const configFile = join(root, 'vite.config.mjs');
    const plugins = pathToFileURL(join(ROOT, 'scripts/dev/dev-panel-plugins.mjs')).href;
    writeFileSync(configFile, `import { loadDevPanel } from ${JSON.stringify(plugins)};
export default async (env) => ({ plugins: await loadDevPanel(${JSON.stringify(folder)}, env), optimizeDeps: { noDiscovery: true } });
`);
    const server = await createServer({ configFile, logLevel: 'silent', root, server: { middlewareMode: true, hmr: false, ws: false } });
    // A port that the system picks. Each request goes to the middleware that the server has at that moment.
    const front = createHttpServer((req, res) => server.middlewares(req, res));
    try {
      await new Promise((done) => { front.listen(0, '127.0.0.1', done); });
      const answer = async () => (await fetch(`http://127.0.0.1:${front.address().port}/__dev-panel/health`)).text();
      expect(await answer()).toBe('the panel answers');
      for (const words of ['the first new answer', 'the second new answer']) {
        await new Promise((done) => { setTimeout(done, 500); }); // the watcher reads the files it was given
        const gone = new Promise((done) => { server.watcher.on('unlink', (one) => { if (one.endsWith('answer.ts')) done(); }); });
        unlinkSync(file);
        await gone;
        writeFileSync(file, `export const answer: string = '${words}';\n`);
        await vi.waitFor(async () => expect(await answer()).toBe(words), { timeout: 5000, interval: 100 });
      }
    } finally {
      await new Promise((done) => { front.close(done); });
      await server.close();
    }
  }, 20_000);

  it('say so when the folder is missing', async () => {
    await expect(loadDevPanel(join(tmpdir(), 'no-such-panel'), SERVE)).rejects.toThrow('WE_DEV_PANEL=1 asks for the dev panel');
  });
});
