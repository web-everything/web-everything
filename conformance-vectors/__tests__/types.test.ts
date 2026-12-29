/**
 * The cases and their models are checked for their types here: the test runner only takes the types away, so a doubled
 * name or a wrong cast would go unseen.
 */
import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const options = '--noEmit --pretty false --skipLibCheck --strict --esModuleInterop --module esnext --moduleResolution bundler --target esnext --lib esnext,dom,dom.iterable'.split(' ');

/** What the compiler says about these files, or an empty text. */
const check = (files: string[]) => new Promise<string>((done) => {
  execFile(process.execPath, [tsc, ...options, ...files], { cwd: resolve(here, '../..'), maxBuffer: 1e8 }, (error, out, err) => {
    done(error ? out + err || String(error) : '');
  });
});
const sources = (folder: string) => readdirSync(folder).filter((name) => name.endsWith('.ts')).map((name) => join(folder, name));

describe('the types of the conformance cases', () => {
  it('have no error', async () => {
    const files = [...sources(join(here, '..')), ...sources(here)];
    expect(files.length).toBeGreaterThan(50);
    expect(await check(files)).toBe('');
  }, 180_000);
});
