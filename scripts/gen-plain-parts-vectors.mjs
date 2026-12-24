/**
 * gen-plain-parts-vectors.mjs: write the plain-parts vector suites (badge, card, progress, meter, disclosure)
 * as one JSON file that any language can read.
 *
 * The `*.vectors.ts` files stay the source. `__tests__/plain-parts-export.test.ts` fails when the committed
 * JSON is not a fresh copy of them. How to grade: `plain-parts-harness-contract.md`.
 *
 * Run: `pnpm run gen:plain-parts-vectors`
 */
import { build } from 'esbuild';
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'conformance-vectors');
const OUT = join(DIR, 'plain-parts.vectors.json');
const NAMES = ['badge', 'card', 'progress', 'meter', 'disclosure'];

/** Bundle the five suite modules, import them, and return the validated suites in NAMES order. */
export async function projectSuites() {
  const tmp = join(ROOT, 'node_modules/.cache/plain-parts-vectors.mjs');
  await build({
    stdin: {
      contents: [
        "export { assertConformanceSuite } from './schema.ts';",
        ...NAMES.map((n) => `export { ${n}Suite } from './${n}.vectors.ts';`),
      ].join('\n'),
      resolveDir: DIR,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: tmp,
    logLevel: 'silent',
  });
  try {
    const mod = await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
    return NAMES.map((n) => mod.assertConformanceSuite(mod[`${n}Suite`]));
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** One vector per line, so that a change to one vector is a change to one line. */
export const serialize = (suites) => {
  const one = ({ standard, contract, vectors }) =>
    `{"standard":${JSON.stringify(standard)},"contract":${JSON.stringify(contract)},"vectors":[\n` +
    `${vectors.map((v) => JSON.stringify(v)).join(',\n')}\n]}`;
  return `{"suites":[\n${suites.map(one).join(',\n')}\n]}\n`;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, serialize(await projectSuites()));
  console.log(`wrote ${OUT}`);
}
