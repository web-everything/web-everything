#!/usr/bin/env node
// Refuses to publish a packed package that is not whole. Usage: check-packed-package.mjs <unpacked package folder>
// Every `exports` target and every relative import must be a file inside the package, and the version must not be
// the placeholder 0.0.0 (a packed file is published without the package's own `prepublishOnly`).
// It prints file names and counts only, never text from inside a file.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const stop = why => {
  console.error(`::error::The packed package is not published: ${why}`);
  process.exit(1);
};

const root = resolve(process.argv[2] ?? '.');
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
} catch {
  stop('its package.json is missing or cannot be read.');
}
if (manifest.version === '0.0.0') stop('its version is the placeholder 0.0.0.');

const inside = path => path.startsWith(root + sep);
const isFile = path => inside(path) && existsSync(path) && statSync(path).isFile();

const targets = value => {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(targets) : [];
};
const exported = targets(manifest.exports);
if (!exported.length) stop('it names no `exports`.');
const named = [...exported, ...[manifest.main, manifest.types, manifest.typings].filter(Boolean)];
const gone = named.filter(target => !isFile(resolve(root, target))).length;

const SPECIFIERS = [
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(['"])(\.\.?(?:\/(?:(?!\1).)*)?)\1/gm,
  /^\s*\/\/\/\s*<reference\s+path=(['"])((?:(?!\1).)+)\1/gm,
];
const found = from => [from, `${from}.ts`, `${from}.d.ts`, `${from}.js`, join(from, 'index.ts'), join(from, 'index.d.ts'),
  join(from, 'index.js'), from.replace(/\.([mc]?)js$/, '.d.$1ts'), from.replace(/\.([mc]?)js$/, '.$1ts')].some(isFile);

const broken = readdirSync(root, { recursive: true })
  .filter(name => /\.[mc]?[jt]s$/.test(name) && !name.split(sep).includes('node_modules') && isFile(join(root, name)))
  .filter(name => {
    const path = join(root, name);
    const text = readFileSync(path, 'utf8');
    const code = text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/(?!\/).*$/gm, '');
    return SPECIFIERS.some(pattern => [...code.matchAll(pattern)]
      .some(match => !found(resolve(dirname(path), match[2]))));
  })
  .map(name => relative(root, join(root, name)));

if (gone || broken.length) {
  for (const name of broken) console.error(`imports a file that is not in the package: ${JSON.stringify(name)}`);
  stop(`${gone} of ${named.length} entries name a file that is not in it, and ${broken.length} files import one.`);
}
console.log(`The packed package is whole: ${named.length} entries.`);
