// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import nunjucks from 'nunjucks';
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
    const heard = [];
    const watched = [];
    const server = {
      middlewares: { use: (path, answer) => used.set(path, answer) },
      watcher: { add: (files) => watched.push(...files), on: (kind, hear) => kind === 'change' && heard.push(hear) },
      restart: vi.fn(),
    };
    for (const plugin of plugins) plugin.configureServer?.(server);
    return { server, used, watched, change: (file) => heard.forEach((hear) => hear(file)) };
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
    expect(watched.map((file) => realpathSync(file)).sort()).toEqual(files);
    change(join(ROOT, 'package.json'));
    expect(server.restart).not.toHaveBeenCalled();
    for (const file of watched) change(file);
    expect(server.restart).toHaveBeenCalledTimes(2);
  });

  it('say so when the folder is missing', async () => {
    await expect(loadDevPanel(join(tmpdir(), 'no-such-panel'), SERVE)).rejects.toThrow('WE_DEV_PANEL=1 asks for the dev panel');
  });
});
