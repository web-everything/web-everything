import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { loadConfigFromFile, normalizePath } from 'vite';

/**
 * The Vite plugins of the dev panel in `panelFolder`. The panel is TypeScript in another checkout, so Vite's own loader
 * reads it, through a small config file. A change to one of its files starts the dev server again, as a change to
 * vite.config.mts does.
 */
export async function loadDevPanel(panelFolder, env) {
  if (!existsSync(panelFolder)) throw new Error('WE_DEV_PANEL=1 asks for the dev panel, but ../plateau-app/tools/dev-panel is not there.');
  const folder = mkdtempSync(join(tmpdir(), 'we-dev-panel-'));
  try {
    const file = join(folder, 'vite.config.mts');
    writeFileSync(file, `import { devPanel } from ${JSON.stringify(join(panelFolder, 'vite-plugin'))};\nexport default { plugins: [devPanel()] };\n`);
    const loaded = await loadConfigFromFile(env, file);
    if (!loaded?.config.plugins?.length) throw new Error('The dev panel of ../plateau-app could not be loaded.');
    const files = loaded.dependencies.filter((name) => !name.includes(basename(folder))).map((name) => normalizePath(resolve(name)));
    return [...loaded.config.plugins, restartOnChange(files)];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const restartOnChange = (files) => ({
  name: 'we-dev-panel-restart',
  configureServer(server) {
    // Their folders are watched: a watched file that is taken away and written again isn't seen a second time. While it is
    // away there is nothing to load, so only the file that is there again starts the server.
    server.watcher.add([...new Set(files.map((file) => dirname(file)))]);
    for (const kind of ['change', 'add']) {
      server.watcher.on(kind, (file) => { if (files.includes(normalizePath(file))) server.restart(); });
    }
  },
});
