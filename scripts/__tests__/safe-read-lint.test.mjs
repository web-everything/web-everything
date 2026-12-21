// @vitest-environment node
// @repo-scanning-test scope=files — build-time sources are scanned only in a temporary mirror.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import ts from 'typescript';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { scopedScanFiles } from '../lib/repo-scan-tests.mjs';

const snapshots = import.meta.glob(['../**/*.mjs', '!../**/__tests__/**', '!../**/node_modules/**', '!../**/*.test.mjs', '!../**/*.spec.mjs'],
  { eager: true, query: '?raw', import: 'default' });
const helperRelative = 'scripts/lib/safe-read.mjs';
const helperPath = fileURLToPath(new URL('../lib/safe-read.mjs', import.meta.url));
const SWAPPABLE_FILES = ['scripts/lib/lane-lease-io.mjs'];
const IDENTITY_EVIDENCE_RE = /owner\.json|identity|evidence|smoke/i;

function callKind(node, aliases) {
  if (ts.isIdentifier(node)) return aliases.get(node.text);
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
    && !node.questionDotToken && ['readFileSync', 'openSync'].includes(node.name.text)) return node.name.text;
}
function unparenthesize(node) {
  while (node && ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}
function flagOperands(node) {
  node = unparenthesize(node);
  if (!node) return null;
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node) && !node.questionDotToken && flagOperands(node.expression)) return [node.name.text];
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.BarToken) return null;
  const left = flagOperands(node.left), right = flagOperands(node.right);
  return left && right ? [...left, ...right] : null;
}
function countedCalls(source, filename) {
  // The AST excludes comments/literal text, retains template expressions and preserves source offsets.
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (tree.parseDiagnostics.length) throw new Error(`${filename}: malformed source; inspect manually`);
  let checker;
  function constantInitializer(identifier) {
    // Resolve the actual lexical binding. The host exposes only this source, never disk or imports.
    checker ??= ts.createProgram([filename], { allowJs: true, noLib: true, noResolve: true }, {
      getSourceFile: name => name === filename ? tree : undefined,
      getDefaultLibFileName: () => '',
      writeFile: () => {},
      getCurrentDirectory: () => '/',
      getDirectories: () => [],
      fileExists: name => name === filename,
      readFile: name => name === filename ? source : undefined,
      getCanonicalFileName: name => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
    }).getTypeChecker();
    const bindings = checker.getSymbolAtLocation(identifier)?.declarations;
    if (bindings?.length !== 1) return;
    const binding = bindings[0];
    if (ts.isVariableDeclaration(binding) && ts.isIdentifier(binding.name)
      && ts.isVariableDeclarationList(binding.parent) && (binding.parent.flags & ts.NodeFlags.Const)) return binding.initializer;
  }
  const aliases = new Map([['readFileSync', 'readFileSync'], ['openSync', 'openSync']]);
  const declarations = [], imports = [];
  const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => walk(child, visit)); };
  walk(tree, node => {
    if (ts.isImportSpecifier(node)) imports.push(node);
    if (ts.isVariableDeclaration(node)) {
      declarations.push(node);
    }
  });
  for (const node of imports) {
    const kind = aliases.get(node.propertyName?.text ?? node.name.text);
    if (kind) aliases.set(node.name.text, kind);
  }
  // At most one new binding per declaration on each pass; no unbounded alias resolution.
  for (let pass = 0; pass < declarations.length; pass++) {
    let changed = false;
    for (const node of declarations) {
      if (!(node.parent.flags & ts.NodeFlags.Const)) continue;
      if (ts.isIdentifier(node.name)) {
        const kind = node.initializer && callKind(node.initializer, aliases);
        if (kind && aliases.get(node.name.text) !== kind) { aliases.set(node.name.text, kind); changed = true; }
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const binding of node.name.elements) {
          const kind = aliases.get(binding.propertyName?.text ?? binding.name.text);
          if (kind && ts.isIdentifier(binding.name) && aliases.get(binding.name.text) !== kind) {
            aliases.set(binding.name.text, kind); changed = true;
          }
        }
      }
    }
    if (!changed) break;
  }
  const calls = [];
  walk(tree, node => {
    if (!ts.isCallExpression(node)) return;
    const kind = callKind(node.expression, aliases);
    if (!kind) return;
    const start = node.expression.getStart(tree);
    const line = tree.getLineAndCharacterOfPosition(start).line + 1;
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;
    const nextNewline = source.indexOf('\n', start);
    const calleeLine = source.slice(lineStart, nextNewline < 0 ? source.length : nextNewline);
    const rawArguments = source.slice(node.expression.end, node.end);
    if (!SWAPPABLE_FILES.includes(filename) && !IDENTITY_EVIDENCE_RE.test(calleeLine + rawArguments)) return;
    let flags = node.arguments[1];
    if (kind === 'openSync' && flags && ts.isIdentifier(flags)) flags = constantInitializer(flags);
    const operands = flagOperands(flags);
    const protectedOpen = kind === 'openSync' && operands?.includes('O_NONBLOCK') && operands.includes('O_NOFOLLOW');
    if (!protectedOpen) calls.push({ file: filename, line });
  });
  return calls.sort((a, b) => a.line - b.line);
}
function scannedFile(file) {
  return file.startsWith('scripts/') && file.endsWith('.mjs') && file !== helperRelative
    && !/\.(?:test|spec)\.mjs$/.test(file) && !/(?:^|\/)(?:__tests__|node_modules)(?:\/|$)/.test(file);
}
function scanTree(root, files) {
  const found = new Map();
  function visit(directory) {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relative = path.posix.join(directory, entry.name);
      if (['__tests__', 'node_modules'].includes(entry.name)) continue;
      if (entry.isDirectory()) visit(relative);
      else if (scannedFile(relative) && (!files || files.includes(relative))) {
        if (!entry.isFile()) throw new Error(`${relative}: non-regular source; inspect manually`);
        found.set(relative, countedCalls(fs.readFileSync(path.join(root, relative), 'utf8'), relative));
      }
    }
  }
  visit('scripts');
  return found;
}
function ratchet(found, baseline, files) {
  const messages = [];
  for (const file of [...new Set([...found.keys(), ...Object.keys(baseline)])].sort()) {
    if (!scannedFile(file) || (files && !files.includes(file))) continue;
    const calls = found.get(file), count = calls?.length ?? 0, expected = baseline[file] ?? 0;
    if (!calls && Object.hasOwn(baseline, file)) messages.push(`stale baseline: remove ${file}`);
    else if (count < expected) messages.push(`${file}: ${count} < ${expected}; stale baseline: lower it`);
    else if (count > expected) messages.push(`${file}: ${count} > ${expected}\n${calls.map(c => `${file}:${c.line}`).join('\n')}`);
  }
  if (messages.length) throw new Error(messages.join('\n'));
}

const BASELINE = Object.freeze({
  // Frozen from the build checkout before the helper exists.
  "scripts/conveyor/pr-live-owner-lock.mjs": 1,
  "scripts/conveyor/soak/breaks/await-verify-deferred-ci-red-evidence.mjs": 1,
  "scripts/conveyor/soak/breaks/cached-fallback-smoke-drops-healthy-overlay.mjs": 1,
  "scripts/conveyor/soak/breaks/clear-human-automation-poster.mjs": 1,
  "scripts/conveyor/soak/breaks/credential-refusal-never-escalates.mjs": 1,
  "scripts/conveyor/soak/breaks/daemon-entry-boot-crash.mjs": 2,
  "scripts/conveyor/soak/breaks/daemon-version-rolled-back-sha-rebuilt.mjs": 1,
  "scripts/conveyor/soak/breaks/overlay-main-sync-corrupt-alerts.mjs": 1,
  "scripts/conveyor/soak/breaks/recycled-pid-bg-spare-fix-claim.mjs": 1,
  "scripts/conveyor/soak/breaks/red-team-skip-never-settles.mjs": 2,
  "scripts/conveyor/soak/breaks/refused-stage-pending-referrals-never-resume.mjs": 1,
  "scripts/conveyor/soak/breaks/smoke-dryrun-optional-trace.mjs": 1,
  "scripts/conveyor/soak/breaks/smoke-dryrun-resumes-real-session.mjs": 1,
  "scripts/conveyor/soak/breaks/smoke-expired-gh-token.mjs": 1,
  "scripts/conveyor/soak/breaks/smoke-github-outage.mjs": 1,
  "scripts/conveyor/soak/breaks/smoke-queue-behind-priority.mjs": 3,
  "scripts/conveyor/soak/breaks/smoke-queue-force-priority.mjs": 2,
  "scripts/conveyor/soak/breaks/stale-rerun-credential-refusal-spends-budget.mjs": 1,
  "scripts/lane-pool.mjs": 2,
  "scripts/lib/daemon-live-smoke.mjs": 1,
  "scripts/lib/daemon-rebuild/smoke.mjs": 2,
  "scripts/lib/daemon-smoke-slots.mjs": 1,
  "scripts/lib/drain-red-team-evidence.mjs": 1,
  "scripts/lib/gh-throttle.mjs": 2,
  "scripts/lib/lane-lease-io.mjs": 5,
  "scripts/lib/review-seat-pool.mjs": 4,
  "scripts/operations/coordination-lock.mjs": 1,
  "scripts/operations/prototype-load-io.mjs": 1,
  "scripts/operations/review-extra-seats.mjs": 1,
  "scripts/operations/tick-throttle.mjs": 1,
});

let root, mirror, serial = 0;
const restores = [];
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-read-'));
  mirror = path.join(root, 'repo');
  fs.mkdirSync(path.join(mirror, 'scripts'), { recursive: true });
  for (const [name, source] of Object.entries(snapshots)) {
    const file = path.join(mirror, 'scripts', name.slice(3));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source);
  }
});
beforeEach(() => { vi.spyOn(process, 'cwd').mockReturnValue(root); });
afterEach(() => {
  vi.restoreAllMocks();
  for (const restore of restores.splice(0)) restore();
});
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });
function fixture(content = 'sixteen bytes...') {
  const file = path.join(root, `file-${serial++}`);
  fs.writeFileSync(file, content);
  return file;
}
function fifo() {
  const file = path.join(root, `fifo-${serial++}`);
  const made = spawnSync('mkfifo', [file], { cwd: root, timeout: 5000, maxBuffer: 65536, encoding: 'utf8' });
  expect(made.error).toBeUndefined();
  expect(made.status, made.stderr).toBe(0);
  return file;
}
function child(program, args = [], timeout = 5000) {
  const started = performance.now();
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', program, ...args], {
    cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root },
    timeout, maxBuffer: 65536, encoding: 'utf8',
  });
  return { ...result, elapsed: performance.now() - started };
}
function helperProgram(program) {
  // Import the isolated mirror, never make child probes open the live checkout.
  const isolated = path.join(mirror, 'scripts/lib', path.basename(helperPath));
  return `import fs from 'node:fs'; import { safeReadFileSync } from ${JSON.stringify(pathToFileURL(isolated).href)};` + program;
}
function refused(fn, code, type = Error) {
  let error;
  try { fn(); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(type);
  expect(error.code).toBe(code);
  return error;
}

it('B0 plain FIFO read is killed at the five-second timeout', () => {
  const result = child("import fs from 'node:fs'; fs.readFileSync(process.argv[1]);", [fifo()]);
  expect(result.error?.code).toBe('ETIMEDOUT');
  expect(result.signal).toBe('SIGTERM');
  expect(result.status).toBeNull();
  console.info(`B0: ${Math.round(result.elapsed)}ms, ${result.signal}`);
}, 10000);

it('T1 regular UTF-8, Buffer and empty content are returned exactly', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const text = 'hello é 🌱\n', file = fixture(text), empty = fixture('');
  expect(safeReadFileSync(file)).toBe(text);
  expect(safeReadFileSync(file, { encoding: null })).toEqual(Buffer.from(text));
  expect(safeReadFileSync(empty)).toBe('');
  const bytes = safeReadFileSync(empty, { encoding: null });
  expect(Buffer.isBuffer(bytes)).toBe(true);
  expect(bytes.length).toBe(0);
});
it('T2 FIFO refused without blocking', async () => {
  await import('../lib/safe-read.mjs');
  const result = child(helperProgram("try { safeReadFileSync(process.argv[1]); process.exitCode = 1; } catch (e) { console.log(e.code); }"), [fifo()]);
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.trim()).toBe('ENOTREG');
  expect(result.elapsed).toBeLessThan(2000);
  console.info(`T2: ${Math.round(result.elapsed)}ms, ${result.stdout.trim()}, exit ${result.status}`);
}, 10000);
it('T3 final-component symlinks are refused with ELOOP', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const target = fixture('target'), link = `${target}-link`;
  fs.symlinkSync(target, link);
  expect(fs.existsSync(target)).toBe(true);
  expect(fs.readFileSync(target, 'utf8')).toBe('target');
  refused(() => safeReadFileSync(link), 'ELOOP');
});
it('T4 directories are refused with ENOTREG', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  refused(() => safeReadFileSync(root), 'ENOTREG');
});
it('T5 exact cap passes, one extra byte fails and constants are pinned', async () => {
  const { safeReadFileSync, SAFE_READ_DEFAULT_MAX, SAFE_READ_MAX_CAP } = await import('../lib/safe-read.mjs');
  expect(SAFE_READ_DEFAULT_MAX).toBe(1048576);
  expect(SAFE_READ_MAX_CAP).toBe(1073741824);
  expect(safeReadFileSync(fixture('x'.repeat(16)), { maxBytes: 16 })).toBe('x'.repeat(16));
  refused(() => safeReadFileSync(fixture('x'.repeat(17)), { maxBytes: 16 }), 'EFBIG');
});
it('T6 missing paths keep ENOENT and native open errors keep their identity', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  refused(() => safeReadFileSync(path.join(root, 'missing')), 'ENOENT');
  const error = Object.assign(new Error('denied'), { code: 'EACCES' });
  vi.spyOn(fs, 'openSync').mockImplementationOnce(() => { throw error; });
  expect(refused(() => safeReadFileSync(fixture()), 'EACCES')).toBe(error);
});
it('T6 mode-zero files keep EACCES (skipped only when root)', async context => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  if (process.getuid() === 0) { console.info('T6 EACCES skipped: root can read mode-zero files'); context.skip(); return; }
  const file = fixture();
  fs.chmodSync(file, 0o000);
  restores.push(() => fs.chmodSync(file, 0o600));
  refused(() => safeReadFileSync(file), 'EACCES');
});
it('T7 invalid arguments refuse before open, null-prototype options work', async () => {
  const { safeReadFileSync, SAFE_READ_MAX_CAP } = await import('../lib/safe-read.mjs');
  const file = fixture('small'), open = vi.spyOn(fs, 'openSync');
  const bad = [
    ...[0, -1, 1.5, Infinity, NaN, '16', 2 ** 53, SAFE_READ_MAX_CAP + 1].map(maxBytes => [file, { maxBytes }]),
    ...['', 'a\0b', Buffer.from('p'), new URL('file:///fixture'), 42, undefined].map(p => [p]),
    ...[null, [], 'x', new Map(), new (class Options {})(), { [Symbol('k')]: 1 }, { maxBytes: 16, extra: 1 }].map(opts => [file, opts]),
    ...['nope', 42].map(encoding => [file, { encoding }]),
  ];
  for (const args of bad) refused(() => safeReadFileSync(...args), 'ERR_INVALID_ARG_VALUE', TypeError);
  expect(open).not.toHaveBeenCalled();
  expect(safeReadFileSync(file, Object.assign(Object.create(null), { maxBytes: 16 }))).toBe('small');
});
it('T8 200 refusals close every successful open without leaking descriptors', async () => {
  await import('../lib/safe-read.mjs');
  const result = child(helperProgram(`
    const [pipe, directory, large] = process.argv.slice(1);
    const before = fs.readdirSync('/dev/fd').length;
    const opened = [], closed = [], originalOpen = fs.openSync, originalClose = fs.closeSync;
    fs.openSync = (...args) => { const fd = originalOpen(...args); opened.push(fd); return fd; };
    fs.closeSync = fd => { closed.push(fd); return originalClose(fd); };
    for (let i = 0; i < 200; i++) {
      try { safeReadFileSync([pipe, directory, large][i % 3], { maxBytes: 16 }); throw new Error('accepted'); }
      catch (error) { if (!['ENOTREG', 'EFBIG'].includes(error.code)) throw error; }
    }
    console.log(JSON.stringify({ before, after: fs.readdirSync('/dev/fd').length, opened, closed }));
  `), [fifo(), root, fixture('x'.repeat(17))]);
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.after).toBe(report.before);
  expect(report.opened).toHaveLength(200);
  expect(report.closed).toEqual(report.opened);
}, 10000);
it('T9 character devices are refused before read (injected device descriptor)', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const file = fixture(), stats = fs.statSync(file);
  vi.spyOn(fs, 'fstatSync').mockReturnValue({ ...stats, isFile: () => false, isCharacterDevice: () => true });
  const read = vi.spyOn(fs, 'readSync');
  refused(() => safeReadFileSync(file), 'ENOTREG');
  expect(read).not.toHaveBeenCalled();
});
it('T10 parent-directory symlinks are followed, as documented', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const directory = path.join(root, 'directory'), link = `${directory}-link`;
  fs.mkdirSync(directory); fs.writeFileSync(path.join(directory, 'file'), 'parent'); fs.symlinkSync(directory, link);
  expect(safeReadFileSync(path.join(link, 'file'))).toBe('parent');
});
it('T11 source keeps one flagged open, descriptor checks and finally cleanup', async () => {
  await import('../lib/safe-read.mjs');
  const source = fs.readFileSync(path.join(mirror, helperRelative), 'utf8');
  expect(source).toMatch(/import fs from ['"]node:fs['"]/);
  expect(source).not.toMatch(/import\s*\{[^}]*\}\s*from ['"]node:fs['"]/);
  for (const flag of ['O_RDONLY', 'O_NONBLOCK', 'O_NOFOLLOW']) expect(source).toContain(flag);
  expect(source.match(/fs\.openSync\s*\(/g)).toHaveLength(1);
  expect(source).toMatch(/const flags = resolveSafeReadFlags\(fs.constants\)/);
  expect(source).toMatch(/fs\.openSync\(path, flags\)/);
  expect(source.indexOf('fs.fstatSync(')).toBeLessThan(source.indexOf('fs.readSync('));
  expect(source).toMatch(/finally\s*\{[\s\S]*fs\.closeSync\(fd\)/);
  expect(source).not.toContain('readFileSync');
});
function underreportSize() {
  const original = fs.fstatSync;
  vi.spyOn(fs, 'fstatSync').mockImplementation((...args) => Object.assign(original(...args), { size: 10 }));
}
it('T12 growth after fstat is refused after at most one sentinel byte', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const file = fixture('x'.repeat(17)); underreportSize();
  const read = vi.spyOn(fs, 'readSync'), close = vi.spyOn(fs, 'closeSync');
  refused(() => safeReadFileSync(file, { maxBytes: 16 }), 'EFBIG');
  expect(read.mock.results.reduce((sum, result) => sum + result.value, 0)).toBeLessThanOrEqual(17);
  expect(close).toHaveBeenCalledTimes(1);
});
it('T13 short reads preserve full content and still refuse growth overflow', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const exact = fixture('0123456789abcdef'), large = fixture('0123456789abcdefg'), original = fs.readSync;
  const read = vi.spyOn(fs, 'readSync').mockImplementation((fd, buffer, offset, length, position) => original(fd, buffer, offset, Math.min(3, length), position));
  const close = vi.spyOn(fs, 'closeSync');
  expect(safeReadFileSync(exact, { maxBytes: 16 })).toBe('0123456789abcdef');
  expect(read.mock.calls.length).toBeGreaterThan(1);
  read.mockClear(); underreportSize();
  refused(() => safeReadFileSync(large, { maxBytes: 16 }), 'EFBIG');
  expect(read.mock.calls.length).toBeGreaterThan(1);
  expect(read.mock.results.reduce((sum, result) => sum + result.value, 0)).toBe(17);
  expect(close).toHaveBeenCalledTimes(2);
});
it('T14 missing or non-number flags refuse with ENOTSUP', async () => {
  const { resolveSafeReadFlags } = await import('../lib/safe-read.mjs');
  for (const constants of [{ O_RDONLY: 0, O_NOFOLLOW: 256 }, { O_RDONLY: 0, O_NONBLOCK: 4 },
    { O_NONBLOCK: 4, O_NOFOLLOW: 256 }, { O_RDONLY: '0', O_NONBLOCK: 4, O_NOFOLLOW: 256 }]) {
    refused(() => resolveSafeReadFlags(constants), 'ENOTSUP');
  }
  expect(resolveSafeReadFlags(fs.constants)).toBe(fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
});
it('T15 fstat errors keep their identity and close the opened descriptor', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const file = fixture(), error = Object.assign(new Error('fstat failed'), { code: 'EIO' });
  const open = vi.spyOn(fs, 'openSync'), close = vi.spyOn(fs, 'closeSync');
  vi.spyOn(fs, 'fstatSync').mockImplementation(() => { throw error; });
  expect(refused(() => safeReadFileSync(file), 'EIO')).toBe(error);
  expect(close).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledWith(open.mock.results[0].value);
});
it('T16 read errors keep their identity even if close also fails', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const file = fixture(), error = Object.assign(new Error('read failed'), { code: 'EIO' });
  vi.spyOn(fs, 'readSync').mockImplementation(() => { throw error; });
  const originalClose = fs.closeSync, close = vi.spyOn(fs, 'closeSync');
  expect(refused(() => safeReadFileSync(file), 'EIO')).toBe(error);
  close.mockImplementation(fd => { originalClose(fd); throw Object.assign(new Error('close failed'), { code: 'EIO' }); });
  expect(refused(() => safeReadFileSync(file), 'EIO')).toBe(error);
  expect(close).toHaveBeenCalledTimes(2);
});
it('T17 omitted and undefined options retain both defaults', async () => {
  const { safeReadFileSync, SAFE_READ_DEFAULT_MAX } = await import('../lib/safe-read.mjs');
  const small = fixture('default'), large = fixture(Buffer.alloc(SAFE_READ_DEFAULT_MAX + 1));
  for (const opts of [undefined, {}, { maxBytes: undefined, encoding: undefined }]) {
    expect(safeReadFileSync(small, opts)).toBe('default');
    refused(() => safeReadFileSync(large, opts), 'EFBIG');
  }
});
it('T18 a lone close failure propagates and returns no content', async () => {
  const { safeReadFileSync } = await import('../lib/safe-read.mjs');
  const file = fixture(), error = Object.assign(new Error('close failed'), { code: 'EIO' }), original = fs.closeSync;
  vi.spyOn(fs, 'closeSync').mockImplementationOnce(fd => { original(fd); throw error; });
  expect(refused(() => safeReadFileSync(file), 'EIO')).toBe(error);
});

it('L1 identity and evidence call counts equal the frozen baseline', () => {
  const files = scopedScanFiles([...new Set([...Object.keys(snapshots).map(name => `scripts/${name.slice(3)}`), ...Object.keys(BASELINE)])]);
  // Mandatory targets remain present and the already-protected smoke reader stays excluded.
  expect(fs.existsSync(path.join(mirror, SWAPPABLE_FILES[0]))).toBe(true);
  const smoke = 'scripts/lib/shared-smoke-identity.mjs';
  expect(countedCalls(fs.readFileSync(path.join(mirror, smoke), 'utf8'), smoke)).toEqual([]);
  ratchet(scanTree(mirror, files), BASELINE, files);
});
it('L2 scanner syntax, protected calls and deterministic ratchet diagnostics', () => {
  const tree = fs.mkdtempSync(path.join(root, 'lint-'));
  const put = (file, source) => { fs.mkdirSync(path.dirname(path.join(tree, file)), { recursive: true }); fs.writeFileSync(path.join(tree, file), source); };
  const cases = [
    ['owner', 'readFileSync(ownerPath) // owner.json', [1]],
    ['open', 'fs.openSync(evidencePath)', [1]],
    ['multiline', 'fs.readFileSync(\n  identityPath,\n  "utf8"\n)', [1]],
    ['aliases', 'import { readFileSync as rf } from "node:fs";\nconst { openSync: o } = fs;\nconst r2 = fs.readFileSync;\nconst r3 = readFileSync;\nrf(identityPath); o(evidencePath); r2(ownerPath); r3(smokePath); // owner.json', [5, 5, 5, 5]],
    ['text', '// readFileSync(identity)\nconst s = "readFileSync(evidence)";\nconst t = `readFileSync(smoke) ${readFileSync(identityPath)}`;', [3]],
    ['two', 'readFileSync(identityPath); fs.readFileSync(evidencePath);', [1, 1]],
    ['protected', 'openSync(identityPath, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);\nconst FLAGS = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;\nfs.openSync(evidencePath, FLAGS);', []],
    ['negative', 'openSync(identity, O_NONBLOCK & O_NOFOLLOW);\nopenSync(identity, cond ? O_RDONLY|O_NONBLOCK|O_NOFOLLOW : O_RDONLY);\nopenSync(identity, O_NONBLOCK && O_NOFOLLOW);\nlet FLAGS = O_NONBLOCK | O_NOFOLLOW;\nopenSync(identity, FLAGS);\nopenSync(identity, O_NONBLOCK || O_NOFOLLOW);\nopenSync(identity, O_NONBLOCK ^ O_NOFOLLOW);\nopenSync(identity, ~O_NONBLOCK | O_NOFOLLOW);\nopenSync(identity, flags(O_NONBLOCK, O_NOFOLLOW));\nopenSync(identity, O_NONBLOCK - O_NOFOLLOW);', [1, 2, 3, 5, 6, 7, 8, 9, 10]],
  ];
  for (const [name, source, lines] of cases) {
    const file = `scripts/${name}.mjs`; put(file, source);
    expect(countedCalls(source, file).map(c => c.line), name).toEqual(lines);
  }
  put(SWAPPABLE_FILES[0], 'readFileSync(path);\nfs.openSync(path);');
  expect(scanTree(tree).get(SWAPPABLE_FILES[0]).map(c => c.line)).toEqual([1, 2]);
  for (const file of ['scripts/__tests__/ignored.mjs', 'scripts/lib/__tests__/ignored.mjs', 'scripts/node_modules/ignored.mjs', helperRelative]) put(file, 'readFileSync(identity);');
  const found = scanTree(tree);
  for (const file of found.keys()) expect(scannedFile(file)).toBe(true);
  expect(() => ratchet(new Map([['scripts/owner.mjs', found.get('scripts/owner.mjs')]]), {})).toThrow('scripts/owner.mjs:1');
  expect(() => ratchet(new Map([['scripts/owner.mjs', []]]), { 'scripts/owner.mjs': 1 })).toThrow('stale baseline: lower it');
  expect(() => ratchet(new Map(), { 'scripts/deleted.mjs': 1 })).toThrow('stale baseline: remove scripts/deleted.mjs');
  const diagnostic = refused(() => ratchet(new Map([
    ['scripts/z.mjs', [{ file: 'scripts/z.mjs', line: 1 }]],
    ['scripts/a.mjs', [{ file: 'scripts/a.mjs', line: 2 }, { file: 'scripts/a.mjs', line: 9 }]],
  ]), {}), undefined).message;
  expect(diagnostic.indexOf('scripts/a.mjs:2')).toBeLessThan(diagnostic.indexOf('scripts/a.mjs:9'));
  expect(diagnostic.indexOf('scripts/a.mjs:9')).toBeLessThan(diagnostic.indexOf('scripts/z.mjs:1'));
  expect([...scanTree(tree, ['scripts/owner.mjs']).keys()]).toEqual(['scripts/owner.mjs']);
  expect(() => countedCalls('readFileSync(', 'scripts/bad.mjs')).toThrow('malformed source');
});

it('L3 flag protection refuses shadowed or out-of-scope const evidence', () => {
  const safe = 'O_RDONLY | O_NONBLOCK | O_NOFOLLOW';
  const cases = [
    ['parameter', `const FLAGS = ${safe};\nfunction read(FLAGS) {\n  fs.openSync(identityPath, FLAGS);\n}`, 3],
    ['mutable', `const FLAGS = ${safe};\n{ let FLAGS = 0;\n  fs.openSync(identityPath, FLAGS);\n}`, 3],
    ['hoisted-var', `const FLAGS = ${safe};\nfunction read() {\n  fs.openSync(identityPath, FLAGS);\n  if (enabled) { var FLAGS = 0; }\n}`, 3],
    ['sibling', `let FLAGS = 0;\n{ const FLAGS = ${safe}; }\nfs.openSync(identityPath, FLAGS);`, 3],
    ['unbound', `{ const FLAGS = ${safe}; }\nfs.openSync(identityPath, FLAGS);`, 2],
    ['unrelated-const', `const FLAGS = 0;\n{ const FLAGS = ${safe}; }\nfs.openSync(identityPath, FLAGS);`, 3],
    ['loop', `const FLAGS = ${safe};\nfor (let FLAGS of [0]) {\n  fs.openSync(identityPath, FLAGS);\n}`, 3],
    ['catch', `const FLAGS = ${safe};\ntry {} catch (FLAGS) {\n  fs.openSync(identityPath, FLAGS);\n}`, 3],
  ];
  for (const [name, source, line] of cases) {
    const file = `scripts/${name}.mjs`, calls = countedCalls(source, file);
    expect(calls, name).toEqual([{ file, line }]);
    expect(() => ratchet(new Map([[file, calls]]), {}), name).toThrow(`${file}:${line}`);
  }
  // The exemption still follows the visible const, including through an enclosing scope.
  expect(countedCalls(`let FLAGS = 0;\n{ const FLAGS = ${safe};\n  fs.openSync(identityPath, FLAGS);\n}`, 'scripts/local.mjs')).toEqual([]);
  expect(countedCalls(`const FLAGS = ${safe};\nfunction read() {\n  fs.openSync(identityPath, FLAGS);\n}`, 'scripts/closure.mjs')).toEqual([]);
});
