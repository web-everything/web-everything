// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { scanUnrealpathedCliGuards } from '../check-standards-rules.mjs';

const scan = content => scanUnrealpathedCliGuards([{ file: 'scripts/example.mjs', content }]);
describe('CLI realpath standards rule', () => {
  it.each(['===', '==', '!==', '!='])('rejects unresolved comparisons in either order: %s', operator => {
    const url = 'pathToFileURL(resolve(process.argv[1])).href';
    expect(scan(`if (import.meta.url ${operator} ${url}) main();`)).toHaveLength(1);
    expect(scan(`const main = (${url}) ${operator} (import.meta.url);`)).toHaveLength(1);
    expect(scan(`if (import.meta.url\n ${operator} pathToFileURL( resolve( process.argv[1] ) ).href) main();`)).toHaveLength(1);
  });
  it('rejects fallback paths too', () => {
    expect(scan("if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '.')).href) main();")).toHaveLength(1);
  });
  it('accepts realpath guards and ignores comments and quoted examples', () => {
    expect(scan('if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();')).toEqual([]);
    const example = 'import.meta.url === pathToFileURL(resolve(process.argv[1])).href';
    expect(scan('// ' + example + '\nconst example = ' + JSON.stringify(example))).toEqual([]);
  });
  it('is wired to the standards changed-file scan', () => {
    const source = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(source).toContain('scanUnrealpathedCliGuards([{ file, content: content.toString(\'utf8\') }])');
    expect(source).toContain("{ kind: 'cli-realpath', file }");
  });
});
