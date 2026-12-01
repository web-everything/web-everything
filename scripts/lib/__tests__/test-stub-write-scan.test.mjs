/** @repo-scanning-test scope=files — exec-stub-writer per-file ratchet. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASELINE_PATH, MAX_SOURCE_BYTES, checkStubWriteBaseline, findStubWrites, isStubWriteSource, scanStubWrites } from '../test-stub-write-scan.mjs';
import { readGit } from '../proc-read.mjs';
import { REPO_SCAN_TESTS, scanRoot, scanScope, scopedScanFiles, selectScanTests } from '../repo-scan-tests.mjs';
import { writeExecutableSync } from './helpers/write-executable.mjs';

const TEST = 'scripts/lib/__tests__/test-stub-write-scan.test.mjs';
const MODULE = 'scripts/lib/test-stub-write-scan.mjs';
const FILE = 'scripts/__tests__/new.test.mjs';
const UNSAFE = 'writeFileSync(gh, content, { mode: 0o755 });';
const roots = [];
function fixture(files = {}, baseline = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stub-write-scan-'));
  roots.push(root);
  for (const [file, content] of Object.entries({ [BASELINE_PATH]: JSON.stringify(baseline), ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function expectSites(source, lines) {
  const result = checkStubWriteBaseline('unused', { files: [FILE], read: file => {
    if (file === BASELINE_PATH) return '{}';
    if (file === FILE) return source;
    throw new Error(`Unexpected fixture read: ${file}`);
  } });
  expect(result.findings[FILE]?.map(hit => hit.line) ?? [], source).toEqual(lines);
  expect(result.regressions, source).toEqual(lines.length ? [{ file: FILE, count: lines.length, allowed: 0 }] : []);
}

describe('exec-stub-writer detector', () => {
  it('flags a new inline stub write in a file with no baseline entry', () => {
    const result = checkStubWriteBaseline(fixture({ [FILE]: UNSAFE }), { files: [FILE] });
    expect(result.regressions).toEqual([{ file: FILE, count: 1, allowed: 0 }]);
    expect(result.findings[FILE]).toMatchObject([{ line: 1, kind: 'exec-stub-writer' }]);
    expect(result.message).toContain(`${FILE}:1`);
    expect(result.message).toContain('writeExecutableSync');
    expect(result.message).toContain('scripts/lib/__tests__/helpers/write-executable.mjs');
  });
  it('ratchets computed literal filesystem calls while preserving exclusions and opt-outs', () => {
    for (const source of [
      'fs["writeFileSync"](gh, content, { mode: 0o755 });',
      "fs['writeFile'](gh, content, { mode: 0o700 }, done);",
      'fs["writeFileSync"](gh, content); fs["chmodSync"](gh, 0o755);',
      'await fs.promises["writeFile"](gh, content); await fs.promises["chmod"](gh, 0o755);',
      'fs["copyFileSync"](source, gh); fs["chmodSync"](gh, 0o755);',
      'writeFileSync(gh, content); fs["chmodSync"](gh, 0o755);',
      'fs["writeFileSync"](gh, content); chmodSync(gh, 0o755);',
      '(fs[("writeFileSync")])(gh, content, { mode: 0o755 });',
      'fs[`writeFileSync`](gh, content, { mode: 0o755 });',
      'fs["writeFileSync"](gh, content, { mode: 0o755 }); // stub-write-ok: short',
    ]) expectSites(source, [1]);
    for (const source of [
      'fs["writeFileSync"](gh, content, { mode: 0o644 });',
      'mkdirSync(dir); fs["chmodSync"](dir, 0o755);',
      'fs["copyFileSync"](gh, dest); fs["chmodSync"](gh, 0o755);',
      '// fs["writeFileSync"](gh, content, { mode: 0o755 });',
      'const s = \'fs["writeFileSync"](gh, content, { mode: 0o755 });\';',
      'fs["writeFileSync"](gh, content, { mode: 0o755 }); // stub-write-ok: Child process owns this fixture',
    ]) expectSites(source, []);
  });
  it('ratchets parenthesized octal write and chmod modes while preserving literal-mode rules', () => {
    for (const source of [
      'writeFileSync(gh, content, { mode: (0o755) });',
      'writeFile(gh, content, { mode: (((0O7_00))) }, done);',
      'writeFileSync(gh, content); chmodSync(gh, ((0o010)));',
      'writeFile(gh, content, done); chmod(gh, (0o001), done);',
      'copyFileSync(source, gh); chmodSync(gh, (0o755));',
      'writeFileSync(gh, content, { mode: (0o755) }); // stub-write-ok:',
    ]) expectSites(source, [1]);
    for (const source of [
      'writeFileSync(gh, content, { mode: ((0o644)) });',
      'writeFileSync(gh, content); chmodSync(gh, (0o600));',
      'mkdirSync(dir); chmodSync(dir, (0o755));',
      'writeFileSync(gh, content, { mode: (493) });',
      'writeFileSync(gh, content, { mode: ("0o755") });',
      'writeFileSync(gh, content, { mode: (0o755) }); // stub-write-ok: Child process owns this fixture',
    ]) expectSites(source, []);
  });
  it('ratchets parenthesized options and computed literal mode keys without treating nested data as options', () => {
    for (const source of [
      'writeFileSync(gh, content, ({ mode: 0o755 }));',
      'writeFile(gh, content, ((({ mode: 0o700 }))), done);',
      'writeFileSync(gh, content, { ["mode"]: 0o755 });',
      "writeFile(gh, content, { ['mode']: 0o010 }, done);",
      'writeFileSync(gh, content, (({ [("mode")]: ((0o001)) })));',
      'writeFileSync(gh, content, { [`mode`]: 0o755 });',
      'writeFileSync(gh, content, ({ ["mode"]: 0o755 })); // stub-write-ok: short',
    ]) expectSites(source, [1]);
    expectSites('writeFileSync(\n  gh, content, (({ ["mode"]: (0o755) }))\n);', [1]);
    for (const source of [
      'writeFileSync(gh, content, ({ ["mode"]: 0o644 }));',
      'writeFileSync(gh, content, ({ extra: { ["mode"]: 0o755 } }));',
      'writeFileSync(gh, content, { ["other"]: 0o755 });',
      'writeFileSync(gh, content, ({ ["mode"]: 0o755 })); // stub-write-ok: Child process owns this fixture',
    ]) expectSites(source, []);
  });
  it.each([
    ['inline 755', UNSAFE],
    ['inline 700', 'writeFile(gh, content, { mode: 0o700 }, done);'],
    ['owner execute', 'writeFileSync(gh, content, { mode: 0o100 });'],
    ['group execute', 'writeFileSync(gh, content, { mode: 0o010 });'],
    ['other execute', 'writeFileSync(gh, content, { mode: 0o001 });'],
    ['uppercase octal and quoted key', 'fs.writeFileSync(gh, content, { "mode": 0O755 });'],
    ['multiline', 'fs.writeFileSync(\n  gh,\n  `#!/bin/sh\necho ok`,\n  { mode: 0o755 }\n);'],
    ['write then chmodSync', 'writeFileSync(gh, content); chmodSync(gh, 0o755);'],
    ['async write and chmod', 'await fs.promises.writeFile(gh, content); await fs.promises.chmod(gh, 0o700);'],
    ['copy destination then chmod', 'copyFileSync(source, gh); chmodSync(gh, 0o755);'],
    ['trimmed target', 'writeFileSync(  join(bin, "gh")  , content); chmodSync( join(bin, "gh"), 0o755);'],
    ['code in template interpolation', 'const s = `text ${writeFileSync(gh, content, { mode: 0o755 })}`;'],
    ['nested template interpolation', 'const s = `outer ${`inner ${writeFileSync(gh, content, { mode: 0o755 })}`}`;'],
  ])('detects %s', (_name, source) => { expect(findStubWrites(source)).toHaveLength(1); });
  it.each([
    ['mode 600', 'writeFileSync(gh, content, { mode: 0o600 });'],
    ['mode 644', 'writeFileSync(gh, content, { mode: 0o644 });'],
    ['directory chmod', 'mkdirSync(dir); chmodSync(dir, 0o755);'],
    ['different target', 'writeFileSync(other, content); chmodSync(gh, 0o755);'],
    ['copy source', 'copyFileSync(gh, dest); chmodSync(gh, 0o755);'],
    ['target text differs', 'writeFileSync(join(bin,"gh"), content); chmodSync(join(bin, "gh"), 0o755);'],
    ['non-executable chmod', 'writeFileSync(gh, content); chmodSync(gh, 0o644);'],
    ['line comment', `// ${UNSAFE}`], ['block comment', `/*\n${UNSAFE}\n*/`],
    ['quoted string', `const s = ${JSON.stringify(UNSAFE)};`],
    ['escaped quote', String.raw`const s = 'escaped \' writeFileSync(gh, content, { mode: 0o755 });';`],
    ['multiline template text', `const s = \`first\n${UNSAFE}\nlast\`;`],
    ['template text after interpolation', `const s = \`first \${value}\n${UNSAFE}\nlast\`;`],
    ['regular expression text', 'const re = /writeFileSync(gh, content, { mode: 0o755 })/;'],
    ['safe writer', 'writeExecutableSync(gh, content);'],
    ['nested mode', 'writeFileSync(gh, content, { extra: { mode: 0o755 } });'],
    ['string content', 'writeFileSync(gh, "mode: 0o755");'],
    ['reason on call line', `${UNSAFE} // stub-write-ok: Child process owns this fixture`],
    ['reason on preceding line', `// stub-write-ok: Child process owns this fixture\n${UNSAFE}`],
    ['reason on chmod', 'writeFileSync(gh, content);\n// stub-write-ok: Deliberate negative fixture\nchmodSync(gh, 0o755);'],
  ])('ignores %s', (_name, source) => { expect(findStubWrites(source)).toEqual([]); });
  it.each([
    `// stub-write-ok:\n${UNSAFE}`, `// stub-write-ok: short\n${UNSAFE}`, `${UNSAFE} // stub-write-ok: short`,
    `const s = '// stub-write-ok: This is only string text';\n${UNSAFE}`,
    `/* stub-write-ok: This is not a line marker */\n${UNSAFE}`,
    `// stub-write-ok: Reason is too far away\n\n${UNSAFE}`,
  ])('rejects an invalid opt-out: %s', source => { expect(findStubWrites(source)).toHaveLength(1); });
  it('accepts exactly ten reason characters and preserves calls after escaped quotes', () => {
    expect(findStubWrites(`// stub-write-ok: 1234567890\n${UNSAFE}`)).toEqual([]);
    expect(findStubWrites(String.raw`const s = 'escaped \' quote';` + '\n' + UNSAFE)).toMatchObject([{ line: 2 }]);
  });
  it('counts each call once when an inline-mode write is followed by chmod', () => {
    expect(findStubWrites(`${UNSAFE}\nchmodSync(gh, 0o755);`)).toMatchObject([{ line: 1 }, { line: 2 }]);
  });
  it('pins the historical multiline gh site and the safe replacement without reading a checkout', () => {
    expect(findStubWrites('fs.writeFileSync(gh, `#!/bin/sh\necho ok`, { mode: 0o755 });')).toMatchObject([{ line: 1 }]);
    expect(findStubWrites('writeExecutableSync(gh, `#!/bin/sh\necho ok`);')).toEqual([]);
  });
  it('refuses malformed source instead of scanning a recovered partial tree', () => {
    expect(() => findStubWrites('writeFileSync(gh, "unterminated')).toThrow(/source-malformed/);
  });
  it('refuses oversized source with an operator fallback', () => {
    expect(() => findStubWrites(' '.repeat(MAX_SOURCE_BYTES + 1))).toThrow(/source-too-large.*human review/);
  });
});

describe('source boundary and manifest', () => {
  const entry = () => REPO_SCAN_TESTS.find(e => e.test === TEST);
  it.each(['mjs', 'js', 'ts', 'tsx'])('includes .%s tests, helpers and nested soak sources', ext => {
    for (const file of [`any/new.test.${ext}`, `any/__tests__/helper.${ext}`, `scripts/conveyor/soak/breaks/nested/new.${ext}`]) {
      expect(isStubWriteSource(file), file).toBe(true);
      expect(entry().matches(file), file).toBe(true);
      expect(selectScanTests({ changedFiles: [file] }).scoped).toContain(entry());
    }
  });
  it.each([
    'node_modules/a/a.test.mjs', 'x/node_modules/a/__tests__/helper.ts',
    'bun-trial/scripts/new.test.mjs', 'x/bun-trial/__tests__/helper.ts', TEST,
    'scripts/lib/new.mjs', 'scripts/a.spec.ts', 'scripts/__tests__/a.json', 'scripts/new.test.cjs',
    'scripts/conveyor/soak/outside.mjs',
  ])('excludes %s', file => {
    expect(isStubWriteSource(file)).toBe(false);
    expect(entry().matches(file)).toBe(false);
  });
  it.each([MODULE, BASELINE_PATH, TEST])('scans in full when rule input %s changes', file => {
    expect(selectScanTests({ changedFiles: [file] }).widened).toContain(entry());
  });
  it('does not treat the manifest as a rule input', () => {
    expect(entry().scope).toBe('files');
    expect(entry().inputs).toEqual([MODULE, BASELINE_PATH, TEST]);
    expect(selectScanTests({ changedFiles: ['scripts/lib/repo-scan-tests.mjs'] }).widened).not.toContain(entry());
  });
});

describe('baseline and scan IO', () => {
  it('allows counts equal to the baseline', () => {
    expect(checkStubWriteBaseline(fixture({ [FILE]: UNSAFE }, { [FILE]: 1 }), { files: [FILE] }).regressions).toEqual([]);
  });
  it('flags a count above the baseline', () => {
    expect(checkStubWriteBaseline(fixture({ [FILE]: `${UNSAFE}\n${UNSAFE}` }, { [FILE]: 1 }), { files: [FILE] }).regressions)
      .toEqual([{ file: FILE, count: 2, allowed: 1 }]);
  });
  it('allows a lower count and removed files without rewriting the baseline', () => {
    const baseline = { [FILE]: 2, 'gone.test.ts': 1 };
    const root = fixture({ [FILE]: UNSAFE }, baseline);
    expect(checkStubWriteBaseline(root, { files: [FILE] }).regressions).toEqual([]);
    expect(JSON.parse(readFileSync(join(root, BASELINE_PATH), 'utf8'))).toEqual(baseline);
  });
  it.each([
    ['array', []], ['string', 'bad'], ['null', null], ['zero', { [FILE]: 0 }],
    ['negative', { [FILE]: -1 }], ['fractional', { [FILE]: 1.5 }], ['non-numeric', { [FILE]: '1' }],
    ['unsafe integer', { [FILE]: Number.MAX_SAFE_INTEGER + 1 }],
    ['absolute path', { '/a.test.mjs': 1 }], ['parent traversal', { '../a.test.mjs': 1 }],
  ])('refuses a %s baseline', (_name, baseline) => {
    expect(() => checkStubWriteBaseline(fixture({}, baseline), { files: [] })).toThrow(/baseline-malformed/);
  });
  it('refuses malformed baseline JSON', () => {
    expect(() => checkStubWriteBaseline(fixture({ [BASELINE_PATH]: '{broken' }), { files: [] })).toThrow(/baseline-malformed/);
  });
  it('refuses a missing baseline', () => {
    const root = fixture();
    rmSync(join(root, BASELINE_PATH));
    expect(() => checkStubWriteBaseline(root, { files: [] })).toThrow(/baseline-unreadable/);
  });
  it('refuses an unreadable baseline without consulting sources', () => {
    const read = vi.fn(() => { throw new Error('EACCES'); });
    const listFiles = vi.fn();
    expect(() => checkStubWriteBaseline(fixture(), { read, listFiles })).toThrow(/baseline-unreadable/);
    expect(listFiles).not.toHaveBeenCalled();
  });
  it('refuses missing source evidence', () => {
    expect(() => checkStubWriteBaseline(fixture(), { files: [FILE] })).toThrow(/source-unreadable/);
  });
  it('propagates a timed-out tracked-file read instead of substituting an empty scan', () => {
    const listFiles = () => { throw new Error('tracked-files-timeout'); };
    expect(() => scanStubWrites(fixture(), { listFiles })).toThrow('tracked-files-timeout');
  });
  it('uses only injected readers, and never reads excluded or duplicate files', () => {
    const read = vi.fn(() => UNSAFE);
    const listFiles = vi.fn(() => [FILE, FILE, 'production.mjs', 'node_modules/a.test.mjs']);
    expect(scanStubWrites(fixture(), { read, listFiles }).counts).toEqual({ [FILE]: 1 });
    expect(read.mock.calls).toEqual([[FILE]]);
  });
  it('reads an untracked VERIFY_SCAN_FILES source under VERIFY_SCAN_ROOT and narrows to it', () => {
    const root = fixture({ [FILE]: UNSAFE, 'unselected.test.mjs': UNSAFE });
    const env = { VERIFY_SCAN_ROOT: root, VERIFY_SCAN_FILES: JSON.stringify([FILE]) };
    const files = scopedScanFiles([...scanScope(env)], env);
    expect(checkStubWriteBaseline(scanRoot('unused', env), { files }).regressions)
      .toEqual([{ file: FILE, count: 1, allowed: 0 }]);
  });
  it('refuses ambiguous paths and malformed file inventories', () => {
    for (const files of [['../escape.test.mjs'], ['/absolute.test.mjs'], [null], null, 'not-an-array']) {
      expect(() => scanStubWrites(fixture(), { listFiles: () => files })).toThrow(/inventory-malformed/);
    }
  });
  it('refuses an explicitly null inventory without falling through to another reader', () => {
    const listFiles = vi.fn(() => []);
    const read = vi.fn();
    expect(() => scanStubWrites(fixture(), { files: null, listFiles, read })).toThrow(/inventory-malformed/);
    expect(listFiles).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});

describe('tracked test-source stub-write ratchet', () => {
  it('no file exceeds its baseline', () => {
    const root = scanRoot(join(dirname(fileURLToPath(import.meta.url)), '../../..'));
    const scope = scanScope();
    // Supplied paths may be untracked in a throwaway root with no git index.
    const files = scopedScanFiles(scope ? [...scope] : readGit(['ls-files', '-z'], { cwd: root, timeout: 30_000 }).split('\0').filter(Boolean));
    const { regressions, message } = checkStubWriteBaseline(root, { files });
    expect(regressions, message).toEqual([]);
  });
});

it.skipIf(process.platform !== 'linux')('rename retains ETXTBSY on the unsafe inode; the child writer executes safely', () => {
  const root = fixture();
  const unsafe = join(root, 'unsafe-stub');
  const renamed = join(root, 'renamed-stub');
  const safe = join(root, 'safe-stub');
  const content = '#!/bin/sh\nprintf "stub-ok\\n"\n';
  writeExecutableSync(unsafe, content);
  const fd = openSync(unsafe, 'r+');
  try {
    renameSync(unsafe, renamed);
    const blocked = spawnSync(renamed, [], { cwd: root, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
    expect(blocked.error?.code).toBe('ETXTBSY');
    writeExecutableSync(safe, content);
    const ran = spawnSync(safe, [], { cwd: root, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
    expect(ran.error).toBeUndefined();
    expect(ran.status, ran.stderr).toBe(0);
    expect(ran.stdout).toBe('stub-ok\n');
  } finally { closeSync(fd); }
});
