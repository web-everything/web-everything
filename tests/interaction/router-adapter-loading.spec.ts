import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADAPTER, loadAdapter } from './fixtures/router-tab';

// These Node-side checks deliberately need no page: loading an adapter must work before a browser is opened.
for (const waitingIn of ['neither', 'adapter', 'dependency'] as const) {
  test(`adapter loading uses one ES module graph (top-level await in ${waitingIn})`, async ({}, testInfo) => {
    const sample = resolve(ADAPTER.slice(1));
    // Both router-tab.ts and router-example.spec.ts must avoid seeding a CommonJS copy of the sample during collection.
    const nativeSample = await import(pathToFileURL(sample).href);
    if (!process.env.ROUTER_ADAPTER) expect(await loadAdapter()).toBe(nativeSample);
    const file = testInfo.outputPath('marked adapter #%.mjs');
    writeFileSync(testInfo.outputPath('mark.mjs'), `${waitingIn === 'dependency' ? 'await Promise.resolve();' : ''}\nexport const mark = 'marked';\n`);
    writeFileSync(file, `import { mark } from './mark.mjs';
export * from ${JSON.stringify(`./${relative(dirname(file), sample).split(sep).map(encodeURIComponent).join('/')}`)};
export { mark };
${waitingIn === 'adapter' ? 'await Promise.resolve();' : ''}
`);
    const tabFile = require.resolve('./fixtures/router-tab');
    const previous = process.env.ROUTER_ADAPTER;
    const cached = require.cache[tabFile];
    let tab: typeof import('./fixtures/router-tab');
    try {
      process.env.ROUTER_ADAPTER = file;
      delete require.cache[tabFile];
      tab = require(tabFile);
    } finally {
      if (previous === undefined) delete process.env.ROUTER_ADAPTER;
      else process.env.ROUTER_ADAPTER = previous;
      require.cache[tabFile] = cached;
    }
    const loading = tab.loadAdapter();
    expect(tab.loadAdapter()).toBe(loading);
    const marked = await loading;
    expect((marked as any).mark).toBe('marked');
    expect(marked.modules).toBe(nativeSample.modules);
  });
}
