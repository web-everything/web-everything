/**
 * Import a mutated, in-memory copy of a module for a mutation proof without loading its dependencies a second time.
 *
 * Rewriting a copy's relative imports to `file://` URLs makes Node load the real files again, outside Vite. v8
 * coverage then lists every function of those files twice, and the merged function coverage drops below the CI bar
 * (#2082). Each relative import is pointed at a `data:` shim over the instance the test already has instead.
 */
import { fileURLToPath } from 'node:url';

const DEPS = '__weMutantDeps';
const dataUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');

export async function importMutant(changed, sourceUrl) {
  const loaded = (globalThis[DEPS] ??= new Map());
  const shims = new Map();
  const relative = /(\bfrom\s*)(['"])(\.\.?\/[^'"\n]+)\2/g;
  for (const [, , , path] of changed.matchAll(relative)) {
    const href = new URL(path, sourceUrl).href;
    const namespace = await import(/* @vite-ignore */ fileURLToPath(href));
    loaded.set(href, namespace);
    const names = Object.keys(namespace).filter(name => name !== 'default');
    shims.set(path, dataUrl([`const m = globalThis.${DEPS}.get(${JSON.stringify(href)});`, 'export default m.default;',
      ...names.map(name => `export const ${name} = m.${name};`)].join('\n')));
  }
  return import(/* @vite-ignore */ dataUrl(changed
    .replace(relative, (_match, prefix, quote, path) => prefix + quote + shims.get(path) + quote)
    .replaceAll('import.meta.url', JSON.stringify(sourceUrl.href))));
}
