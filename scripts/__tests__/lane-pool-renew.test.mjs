// @vitest-environment node
// @repo-scanning-test scope=full
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isBuiltin } from 'node:module';
import ts from 'typescript';
import { renewLeaseMarker, lockLaneLeaseMutation, releaseLaneLeaseMutation, withLaneLeaseMutation } from '../lib/lane-lease-io.mjs';
import { leasePool } from '../conveyor/soak/breaks/lease-keeps-while-renewed.mjs';

// leasePool's bootstrap Git calls that omit cwd must also stay inside the fixture.
const ports = vi.hoisted(() => ({ cwd: undefined, env: undefined }));
vi.mock('../lib/proc-read.mjs', async (original) => {
  const actual = await original();
  return { ...actual, readGit: (args, opts = {}) => actual.readGit(args,
    { ...opts, cwd: opts.cwd ?? ports.cwd, env: ports.env }) };
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'scripts/lane-pool.mjs');
const nowMs = Date.parse('2026-11-30T12:00:00Z');
const initial = {
  session: 'dispatch-slug', holder: 'holder-one', ownerSession: 'dispatcher', workerSession: 'worker',
  acquiredAt: '2026-11-30T11:00:00Z', ttlMinutes: 240, purpose: 'renew-proof',
  base: 'origin/feature', predictedScope: ['we:scripts/example.mjs'], custom: { retained: true },
};
let pool, scratch, env, preload, gitLog;
const bytes = () => fs.existsSync(pool.marker) ? fs.readFileSync(pool.marker, 'utf8') : null;
const marker = () => JSON.parse(bytes());
const seed = (lease = initial) => fs.writeFileSync(pool.marker, JSON.stringify(lease, null, 2) + '\n');
const argv = (command, extra) => [preload, script, command, ...pool.args, `--repo=${pool.reference}`, ...extra];
function run(command, extra = [], { cwd = pool.reference, environment = {} } = {}) {
  const result = spawnSync(process.execPath, argv(command, extra), {
    cwd, env: { ...env, ...environment }, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  });
  expect(result.error, result.stderr).toBeUndefined();
  expect(result.signal, result.stderr).toBeNull();
  return result;
}
const renew = (extra = [], opts) => run('renew', ['--lane=1', '--session=holder-one', ...extra], opts);
function refused(result, before, reason) {
  expect(result.status, result.stdout + result.stderr).toBe(1);
  if (reason) expect(result.stderr).toMatch(reason);
  expect(bytes()).toBe(before);
}
const git = (args) => execFileSync('git', args, {
  cwd: pool.dir, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
}).trim();

it('auto-pick acquire skips a lane whose mutation lock is held', () => {
  const other = join(dirname(pool.dir), 'lane-2');
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.rmSync(pool.marker);
  execFileSync('git', ['clone', '-q', pool.origin, other], { cwd: scratch, env, timeout: 10_000 });
  fs.mkdirSync(lock);
  try {
    const result = run('acquire', ['--session=taker', '--no-reset', '--no-reap', '--no-free-list', '--wait-ms=0']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(other);
    expect(result.stderr).not.toMatch(/ELEASEMUTATIONLOCKED|at writeLeaseAtomic/);
    expect(bytes()).toBeNull();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
    fs.rmSync(other, { recursive: true, force: true });
  }
});

it.each(['release', 'trim'])('%s refuses a held mutation lock without a stack trace', command => {
  if (command === 'trim') seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' });
  const before = bytes();
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.mkdirSync(lock);
  try {
    const result = run(command, command === 'release' ? ['--lane=1', '--session=holder-one'] : ['--max=0', '--json']);
    expect(result.status, result.stderr).toBe(command === 'release' ? 1 : 0);
    expect(result.stderr).toMatch(/lease mutation lock.*held/);
    expect(result.stderr).not.toMatch(/ELEASEMUTATIONLOCKED|at lockLaneLeaseMutation/);
    expect(bytes()).toBe(before);
    expect(fs.existsSync(pool.dir)).toBe(true);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

function probeLeaseImport(library) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', `
    import cp from 'node:child_process';
    import fs from 'node:fs';
    import { register, syncBuiltinESMExports } from 'node:module';
    // Newer Node loaders can read module source through fs.readFileSync. Keep source loading
    // in the loader worker's separate realm, while evaluating the entire graph under our guards.
    register('data:text/javascript,' + encodeURIComponent(
      'export async function load(url, context, nextLoad) { return nextLoad(url, context); }'
    ), import.meta.url);
    const calls = [];
    const blocked = name => () => { calls.push(name); throw new Error('unexpected import probe: ' + name); };
    for (const name of ['execFileSync', 'execSync', 'spawnSync', 'spawn', 'exec', 'execFile', 'fork']) cp[name] = blocked(name);
    for (const name of ['statSync', 'lstatSync', 'readFileSync', 'readdirSync', 'writeFileSync', 'mkdirSync']) fs[name] = blocked(name);
    process.exit = blocked('exit');
    process.argv = ['node', 'forwarder.mjs', 'acquire', '--lane=invalid'];
    syncBuiltinESMExports();
    const imported = await import(${JSON.stringify(library)});
    if (typeof imported.renewLeaseMarker !== 'function' || calls.length) throw new Error(JSON.stringify(calls));
    process.stdout.write('import-only');
  `], { cwd: scratch, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 4096 });
}

it('importing renewLeaseMarker performs no repository probes or command dispatch', () => {
  const library = new URL('../lib/lane-lease-io.mjs', import.meta.url).href;
  const result = probeLeaseImport(library);
  expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe('import-only'); expect(result.stderr).toBe('');
});

it.each(['entry', 'dependency'].flatMap(site => [
  ['readFileSync', "readFileSync(new URL(import.meta.url), 'utf8')"],
  ['statSync', 'fs.statSync(new URL(import.meta.url))'],
  ['spawnSync', "cp.spawnSync(process.execPath, ['--version'])"],
  ['exit', 'process.exit(0)'],
].map(([name, effect]) => [site, name, effect])))('import guard detects a swallowed %s %s probe', (site, name, effect) => {
  const dependency = join(scratch, `import-probe-${site}-${name}.mjs`);
  // Swallowing the guard's exception must still fail the probe through its recorded calls.
  const source = `import fs, { readFileSync } from 'node:fs'; import cp from 'node:child_process';
    try { ${effect}; } catch {}
    export function renewLeaseMarker() {}`;
  fs.writeFileSync(dependency, source);
  const entry = join(scratch, `import-entry-${site}-${name}.mjs`);
  fs.writeFileSync(entry, site === 'entry' ? source : `export { renewLeaseMarker } from './${basename(dependency)}';`);
  const result = probeLeaseImport(pathToFileURL(entry).href);
  expect(result.error).toBeUndefined(); expect(result.signal).toBeNull();
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).toContain(JSON.stringify([name]));
  expect(result.stdout).toBe('');
});

const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => walk(child, visit)); };
// Scan the whole module, including unlisted functions, arrows and top-level statements.
// Resolve aliases by symbol so an unrelated local named `file` does not inherit marker identity.
function inspectMarkerMutations(code) {
  const source = ts.createSourceFile(script, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const program = ts.createProgram([script], { allowJs: true, noLib: true, noResolve: true }, {
    getSourceFile: name => name === script ? source : undefined,
    getDefaultLibFileName: () => '', writeFile: () => {}, getCurrentDirectory: () => root,
    getDirectories: () => [], fileExists: name => name === script, readFile: () => undefined,
    getCanonicalFileName: name => name, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n',
  });
  const checker = program.getTypeChecker(), symbols = new Set(), declarations = [];
  const markerPath = node => {
    if (ts.isIdentifier(node)) return symbols.has(checker.getSymbolAtLocation(node));
    if (ts.isStringLiteral(node)) return node.text === '.lane-lease';
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'LEASE_MARKER') return true;
    return !!ts.forEachChild(node, markerPath);
  };
  walk(source, node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.push(node);
    if (ts.isParameter(node) && ts.isIdentifier(node.name) && node.name.text === 'file'
      && node.parent.name?.text === 'writeLeaseAtomic') symbols.add(checker.getSymbolAtLocation(node.name));
  });
  let changed;
  do {
    changed = false;
    for (const node of declarations) {
      const symbol = checker.getSymbolAtLocation(node.name);
      if (!symbols.has(symbol) && markerPath(node.initializer)) { symbols.add(symbol); changed = true; }
    }
  } while (changed);
  const locked = node => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isFunctionLike(p)) return ts.isCallExpression(p.parent)
        && p.parent.expression.getText(source) === 'withLaneLeaseMutation' && p.parent.arguments[1] === p;
    }
    return false;
  };
  const mutations = [], unsafe = [];
  walk(source, node => {
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression.getText(source);
    if (locked(node) && ['fail', 'process.exit', 'cloneLane'].includes(callee)) unsafe.push(node.getText(source));
    const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : callee;
    const paths = ['renameSync', 'linkSync'].includes(method) ? [...node.arguments].slice(0, 2) : [...node.arguments].slice(0, 1);
    if (!['writeFileSync', 'appendFileSync', 'rmSync', 'unlinkSync', 'renameSync', 'linkSync'].includes(method)
      || !paths.some(markerPath)) return;
    mutations.push(node);
    if (!locked(node)) unsafe.push(node.getText(source));
  });
  return { source, mutations, unsafe };
}
it('every raw lease marker mutation in lane-pool uses the shared mutex and never exits under it', () => {
  const { mutations, unsafe } = inspectMarkerMutations(fs.readFileSync(script, 'utf8'));
  expect(unsafe).toEqual([]);
  for (const name of ['recloneLane', 'claimLaneForRemoval', 'cmdReclaim', 'cmdReclaimSalvage',
    'restoreLeaseAfterRefusedClaim', 'cmdAdopt', 'takeMarkerIf', 'writeLeaseAtomic']) {
    expect(mutations.some(node => {
      for (let p = node.parent; p; p = p.parent) if (ts.isFunctionDeclaration(p) && p.name?.text === name) return true;
      return false;
    }), `${name}: rule must cover a mutation`).toBe(true);
  }
});
it.each([
  'function futureHelper(dir) { writeFileSync(LEASE_MARKER(dir), "x"); }',
  'const futureHelper = dir => fs.unlinkSync(LEASE_MARKER(dir));',
  'fs.rmSync(LEASE_MARKER(dir));',
  'function futureHelper(dir) { const file = LEASE_MARKER(dir); const alias = file; fs.renameSync(temp, alias); }',
  'function futureHelper(dir) { withLaneLeaseMutation(LEASE_MARKER(dir), () => { return () => rmSync(LEASE_MARKER(dir)); }); }',
])('marker mutation rule rejects an unlisted writer: %s', code => {
  expect(inspectMarkerMutations(code).unsafe).toHaveLength(1);
});
it('marker mutation rule accepts a protected unlisted writer', () => {
  expect(inspectMarkerMutations('const futureHelper = dir => withLaneLeaseMutation(LEASE_MARKER(dir), () => fs.unlinkSync(LEASE_MARKER(dir)));').unsafe).toEqual([]);
});

it('lane-lease decisions contain no Node built-in imports', () => {
  const visited = new Set();
  const check = file => {
    if (visited.has(file)) return;
    visited.add(file);
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const dependencies = [];
    walk(source, node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) dependencies.push(node.moduleSpecifier);
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || node.expression.getText(source) === 'require')) dependencies.push(node.arguments[0]);
    });
    for (const dependency of dependencies) {
      expect(dependency && ts.isStringLiteral(dependency), `${file}: dependency must be statically inspectable`).toBe(true);
      const specifier = dependency.text;
      expect(isBuiltin(specifier), `${file}: Node dependency ${specifier}`).toBe(false);
      expect(specifier.startsWith('.'), `${file}: only inspectable relative dependencies are allowed`).toBe(true);
      check(resolve(dirname(file), specifier));
    }
  };
  check(join(root, 'scripts/lib/lane-lease.mjs'));
});

it('records mutation lock ownership and reports live PID/host contention', () => {
  const lock = lockLaneLeaseMutation(pool.marker);
  try {
    const owner = JSON.parse(fs.readFileSync(join(lock, 'owner.json'), 'utf8'));
    expect(owner.pid).toBe(process.pid); expect(owner.host).toBeTruthy();
    expect(() => lockLaneLeaseMutation(pool.marker)).toThrow(`pid=${owner.pid} host=${owner.host}`);
  } finally { releaseLaneLeaseMutation(lock); }
  expect(fs.existsSync(lock)).toBe(false);
});

it('renew recovers the recorded mutex of an exited local mutator through the real CLI', () => {
  const library = new URL('../lib/lane-lease-io.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, [preload, '--input-type=module', '-e',
    `import { lockLaneLeaseMutation } from ${JSON.stringify(library)};
     lockLaneLeaseMutation(${JSON.stringify(pool.marker)});`], {
    cwd: scratch, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 4096,
  });
  expect(r.error).toBeUndefined(); expect(r.status, r.stderr).toBe(0);
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  try {
    expect(fs.existsSync(lock)).toBe(true);
    const result = renew();
    expect(result.status, result.stderr).toBe(0);
    expect(marker().renewedAt).toBeDefined();
    expect(fs.existsSync(lock)).toBe(false);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

it.each(['local-dead', 'local-live', 'foreign-dead', 'unknown', 'extra-files'])('mutation lock recovery is conservative for %s owners', kind => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.mkdirSync(lock);
  if (kind !== 'unknown') fs.writeFileSync(join(lock, 'owner.json'), JSON.stringify({
    host: kind === 'foreign-dead' ? 'other-host' : 'test-host', pid: 123, token: 'old-owner',
  }));
  if (kind === 'extra-files') fs.writeFileSync(join(lock, 'unexpected'), 'preserve unknown evidence');
  const before = bytes();
  try {
    if (kind === 'local-dead') {
      const acquired = lockLaneLeaseMutation(pool.marker, fs, { host: 'test-host', isDead: () => true });
      const owner = JSON.parse(fs.readFileSync(join(acquired, 'owner.json'), 'utf8'));
      expect(owner.pid).toBe(process.pid); expect(owner.token).not.toBe('old-owner');
      releaseLaneLeaseMutation(acquired);
    } else {
      expect(() => lockLaneLeaseMutation(pool.marker, fs, {
        host: 'test-host', isDead: () => kind !== 'local-live',
      })).toThrow(/lease mutation lock held/);
      expect(fs.existsSync(lock)).toBe(true);
    }
    expect(bytes()).toBe(before);
    expect(fs.readdirSync(dirname(pool.dir)).some(name => name.includes('.dead-'))).toBe(false);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

it('a delayed dead-lock reaper preserves a new owner after obtaining its claim', () => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.mkdirSync(lock);
  const old = { host: 'test-host', pid: 123, token: 'old' };
  const replacement = { host: 'test-host', pid: process.pid, token: 'new' };
  fs.writeFileSync(join(lock, 'owner.json'), JSON.stringify(old));
  const io = { ...fs, mkdirSync: (path, ...args) => {
    if (path === join(lock, '.reaping')) fs.writeFileSync(join(lock, 'owner.json'), JSON.stringify(replacement));
    return fs.mkdirSync(path, ...args);
  } };
  try {
    expect(() => lockLaneLeaseMutation(pool.marker, io, { host: 'test-host', isDead: pid => pid === old.pid })).toThrow(/lock held/);
    expect(JSON.parse(fs.readFileSync(join(lock, 'owner.json'), 'utf8'))).toEqual(replacement);
    expect(fs.existsSync(join(lock, '.reaping'))).toBe(false);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

it('failed dead-lock rename preserves owner evidence and permits a later recovery', () => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.mkdirSync(lock);
  const owner = JSON.stringify({ host: 'test-host', pid: 123, token: 'old' });
  fs.writeFileSync(join(lock, 'owner.json'), owner);
  try {
    expect(() => lockLaneLeaseMutation(pool.marker, { ...fs, renameSync: () => { throw new Error('fixture rename failure'); } }, {
      host: 'test-host', isDead: () => true,
    })).toThrow(/lock held/);
    expect(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).toBe(owner);
    expect(fs.existsSync(join(lock, '.reaping'))).toBe(false);
    const acquired = lockLaneLeaseMutation(pool.marker, fs, { host: 'test-host', isDead: () => true });
    releaseLaneLeaseMutation(acquired);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

it('release refuses a concurrent owner check and keeps its ownership evidence for retry', () => {
  const lock = lockLaneLeaseMutation(pool.marker);
  const owner = fs.readFileSync(join(lock, 'owner.json'), 'utf8');
  fs.mkdirSync(join(lock, '.reaping'));
  try {
    expect(() => releaseLaneLeaseMutation(lock)).toThrow(/retry release|release failed/);
    expect(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).toBe(owner);
  } finally { fs.rmdirSync(join(lock, '.reaping')); releaseLaneLeaseMutation(lock); }
});

it.each(['success', 'throw'])('a temporary reaper between action and release preserves action %s and frees the mutex', outcome => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  const actionError = new Error('fixture action failed');
  const action = vi.fn(() => {
    fs.writeFileSync(pool.marker, 'applied');
    fs.mkdirSync(join(lock, '.reaping'));
    if (outcome === 'throw') throw actionError;
    return 'claimed';
  });
  const wait = vi.fn(() => fs.rmdirSync(join(lock, '.reaping')));
  try {
    const mutate = () => withLaneLeaseMutation(pool.marker, action, { wait });
    if (outcome === 'throw') expect(mutate).toThrow(actionError);
    else expect(mutate()).toBe('claimed');
    expect(action).toHaveBeenCalledTimes(1); expect(wait).toHaveBeenCalledTimes(1);
    expect(bytes()).toBe('applied'); expect(fs.existsSync(lock)).toBe(false);
    const next = lockLaneLeaseMutation(pool.marker); releaseLaneLeaseMutation(next);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});
it('persistent post-action reaper contention has a bounded distinct release error and preserves ownership evidence', () => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  const wait = vi.fn(), action = vi.fn(() => {
    fs.writeFileSync(pool.marker, 'applied'); fs.mkdirSync(join(lock, '.reaping'));
  });
  try {
    let error;
    try { withLaneLeaseMutation(pool.marker, action, { wait }); } catch (caught) { error = caught; }
    expect(error?.code).toBe('ELEASEMUTATIONRELEASE');
    expect(error?.message).toMatch(/action may already be applied; inspect.*stopped/);
    expect(wait).toHaveBeenCalledTimes(20); expect(action).toHaveBeenCalledTimes(1);
    expect(bytes()).toBe('applied'); expect(fs.existsSync(join(lock, 'owner.json'))).toBe(true);
  } finally { fs.rmdirSync(join(lock, '.reaping')); releaseLaneLeaseMutation(lock); }
});
it('renew retries a reaper arriving after its successful marker swap', () => {
  let claim, attempts = 0;
  const io = { ...fs, mkdirSync: (path, ...args) => {
    if (path.endsWith('/.reaping')) {
      if (++attempts === 1) { claim = path; fs.mkdirSync(path); }
      else fs.rmdirSync(claim);
    }
    return fs.mkdirSync(path, ...args);
  } };
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  try {
    const result = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: io, now: () => nowMs });
    expect(result.ok, result.reason).toBe(true); expect(attempts).toBe(2);
    expect(marker().renewedAt).toBe(new Date(nowMs).toISOString());
    expect(fs.existsSync(lock)).toBe(false);
  } finally {
    if (claim && fs.existsSync(claim)) fs.rmdirSync(claim);
    if (fs.existsSync(lock)) releaseLaneLeaseMutation(lock);
  }
});
it.each(['ENOENT', 'EEXIST', 'EIO'])('post-action release IO failure %s never looks like acquisition contention', code => {
  const lock = lockLaneLeaseMutation(pool.marker);
  try {
    expect(() => releaseLaneLeaseMutation(lock, { ...fs, renameSync: () => {
      throw Object.assign(new Error('fixture release rename'), { code });
    } })).toThrow(expect.objectContaining({ code: 'ELEASEMUTATIONRELEASE', cause: expect.objectContaining({ code }) }));
    expect(fs.existsSync(join(lock, 'owner.json'))).toBe(true);
  } finally { releaseLaneLeaseMutation(lock); }
});

it('a new mutator can acquire after release renames its private lock generation', () => {
  const lock = lockLaneLeaseMutation(pool.marker);
  let replacement;
  const io = { ...fs, renameSync: (from, to) => {
    fs.renameSync(from, to);
    replacement = lockLaneLeaseMutation(pool.marker);
  } };
  try {
    releaseLaneLeaseMutation(lock, io);
    expect(replacement).toBe(lock);
    expect(JSON.parse(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).pid).toBe(process.pid);
  } finally { if (replacement) releaseLaneLeaseMutation(replacement); }
});

it.each(['oversized', 'malformed', 'directory'])('refuses %s owner evidence without reaping the lock', kind => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  fs.mkdirSync(lock);
  const owner = join(lock, 'owner.json');
  if (kind === 'directory') fs.mkdirSync(owner);
  else fs.writeFileSync(owner, kind === 'oversized' ? 'x'.repeat(4097) : '{bad json');
  try {
    expect(() => lockLaneLeaseMutation(pool.marker, fs, { isDead: () => true })).toThrow(/lock held.*inspect/);
    expect(fs.existsSync(owner)).toBe(true);
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});

it.each(['exit', 'signal'])('reclone interrupted by %s at the clone boundary holds no mutex and preserves the old lane', kind => {
  const dir = join(dirname(pool.dir), 'lane-2');
  const lock = join(dirname(pool.dir), '.lane-2.lease-mutation-lock');
  const lease = join(dir, '.git/.lane-lease');
  const observed = join(scratch, `clone-boundary-${kind}`);
  execFileSync('git', ['clone', '-q', pool.origin, dir], { cwd: scratch, env, timeout: 10_000 });
  fs.writeFileSync(lease, JSON.stringify(initial));
  fs.writeFileSync(join(dir, '.git/index'), 'broken index');
  fs.writeFileSync(join(dir, '.git/refs/heads/main'), '1'.repeat(40) + '\n');
  const hook = `import cp from 'node:child_process'; import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const exec = cp.execFileSync;
    cp.execFileSync = (command, args, options) => {
      if ((command === 'git' || args.some(arg => String(arg).endsWith('/git-bounded.mjs'))) && args.includes('clone')) {
        fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ locked: fs.existsSync(${JSON.stringify(lock)}), lease: fs.readFileSync(${JSON.stringify(lease)}, 'utf8') }));
        ${kind === 'exit' ? 'process.exit(17);' : "process.kill(process.pid, 'SIGTERM');"}
      }
      return exec(command, args, options);
    }; syncBuiltinESMExports();`;
  try {
    const r = spawnSync(process.execPath, [preload, `--import=data:text/javascript,${encodeURIComponent(hook)}`,
      script, 'acquire', ...pool.args, `--repo=${pool.reference}`, '--lane=2', `--session=${initial.session}`, '--no-reap'], {
      cwd: scratch, env, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
    });
    expect(r.error, r.stderr).toBeUndefined();
    expect(fs.existsSync(observed), r.stderr).toBe(true);
    const boundary = JSON.parse(fs.readFileSync(observed, 'utf8'));
    expect(boundary.locked).toBe(false);
    expect(JSON.parse(boundary.lease)).toMatchObject({ session: initial.session, holder: initial.holder, workerSession: initial.workerSession });
    if (kind === 'exit') expect(r.status).toBe(17); else expect(r.signal).toBe('SIGTERM');
    expect(fs.existsSync(lock)).toBe(false);
    expect(fs.readFileSync(lease, 'utf8')).toBe(boundary.lease);
    expect(fs.readFileSync(join(dir, '.git/index'), 'utf8')).toBe('broken index');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(lock, { recursive: true, force: true });
    for (const name of fs.readdirSync(dirname(pool.dir)).filter(name => name.startsWith('.reclone-'))) {
      fs.rmSync(join(dirname(pool.dir), name), { recursive: true, force: true });
    }
  }
});

beforeAll(() => {
  scratch = fs.mkdtempSync(join(process.env.TMPDIR, 'renew-test-'));
  const home = join(scratch, 'home'), bin = join(scratch, 'bin');
  fs.mkdirSync(home); fs.mkdirSync(bin);
  const empty = join(scratch, 'empty'); fs.writeFileSync(empty, '');
  const preferences = join(scratch, 'preferences.json'); fs.writeFileSync(preferences, '{}');
  // Every host process/daemon probe is injected, never inherited from PATH.
  for (const name of ['gh', 'pgrep', 'ps', 'launchctl', 'claude', 'lsof', 'sysctl', 'uptime']) {
    fs.writeFileSync(join(bin, name), '#!/bin/sh\necho "fixture: no host probe" >&2\nexit 1\n', { mode: 0o755 });
  }
  const realGit = execFileSync('sh', ['-c', 'command -v git'], {
    cwd: scratch, encoding: 'utf8', timeout: 5000, maxBuffer: 4096,
  }).trim();
  gitLog = join(scratch, 'git-calls');
  fs.writeFileSync(join(bin, 'git'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$RENEW_GIT_LOG"\nexec "$RENEW_REAL_GIT" "$@"\n', { mode: 0o755 });
  const isolated = {
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
    TMPDIR: scratch, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0',
    WE_PLATFORM_PREFERENCES: preferences, WE_PLATFORM_PREFERENCES_FILE: preferences, WE_TOOL_PREFERENCES: preferences, WE_TELEMETRY: '0',
    CLAUDE_CODE_SESSION_ID: 'fixture-session', RENEW_GIT_LOG: gitLog, RENEW_REAL_GIT: realGit,
    WE_COORDINATION_ROOT: join(scratch, 'coordination'),
  };
  for (const [key, value] of Object.entries(isolated)) vi.stubEnv(key, value);
  ports.cwd = scratch; ports.env = { ...process.env };
  pool = leasePool();
  env = { ...pool.env, ...isolated };
  const clock = join(scratch, 'clock.cjs');
  fs.writeFileSync(clock, `const RealDate = Date; const start = performance.now();
    class Clock extends RealDate {
      constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
      static now() { return ${nowMs} + Math.floor(performance.now() - start); }
    } global.Date = Clock;
    const os = require('node:os');
    os.hostname = () => 'fixture-host'; os.homedir = () => process.env.HOME;
    os.userInfo = () => ({ username: 'fixture', uid: 1000, gid: 1000, shell: 'fixture', homedir: process.env.HOME });
    os.loadavg = () => [0, 0, 0]; os.freemem = () => 8 * 1024 ** 3; os.totalmem = () => 16 * 1024 ** 3;
    require('node:module').syncBuiltinESMExports();`);
  preload = `--require=${clock}`;
}, 30_000);
beforeEach(() => {
  seed();
  for (const file of [join(pool.dir, '.git/lane-history.jsonl'), join(pool.dir, '../.lane-journal.jsonl')]) {
    fs.rmSync(file, { recursive: true, force: true });
  }
  fs.writeFileSync(gitLog, '');
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { pool?.close(); vi.unstubAllEnvs(); fs.rmSync(scratch, { recursive: true, force: true }); });

it('holder renews its own live lease, preserves every other field, reports JSON and adds no lane history', () => {
  const history = join(pool.dir, '.git/lane-history.jsonl');
  fs.writeFileSync(history, '{"event":"acquire"}\n');
  const r = renew(['--json']);
  expect(r.status, r.stderr).toBe(0);
  const written = marker(), json = JSON.parse(r.stdout);
  expect(written).toEqual({ ...initial, renewedAt: written.renewedAt });
  expect(Date.parse(written.renewedAt)).toBeGreaterThanOrEqual(nowMs);
  expect(json).toEqual({ lane: 1, holder: initial.holder, session: initial.session,
    renewedAt: written.renewedAt, ttlMinutes: 240, wasExpired: false,
    expiresAt: new Date(Date.parse(written.renewedAt) + 240 * 60_000).toISOString() });
  expect(fs.readFileSync(history, 'utf8')).toBe('{"event":"acquire"}\n');
  const events = fs.readFileSync(join(pool.dir, '../.lane-journal.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  expect(events.map(e => e.action)).toEqual(['renew']);
  expect(events[0].leaseSession).toBe(initial.session);
});
it('holder renews its own expired lease', () => {
  const expired = { ...initial, acquiredAt: '2020-01-01T00:00:00Z' }; seed(expired);
  const r = renew(['--json']);
  expect(r.status, r.stderr).toBe(0);
  expect(JSON.parse(r.stdout).wasExpired).toBe(true);
  expect(r.stderr).toMatch(/expired/i);
  expect(marker()).toEqual({ ...expired, renewedAt: marker().renewedAt });
  const renewed = bytes();
  refused(run('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap']), renewed, /leased|held/i);
});
it('renew refuses a lane taken by someone else', () => {
  seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' });
  const taken = run('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap', '--json']);
  expect(taken.status, taken.stderr).toBe(0);
  expect(marker().holder).not.toBe(initial.holder);
  const holder = marker().holder;
  refused(renew(), bytes(), new RegExp(holder));
});
it('release then acquire with the old session slug mints a new holder and refuses the old holder', () => {
  const released = run('release', ['--lane=1', '--session=holder-one']);
  expect(released.status, released.stderr).toBe(0);
  expect(bytes()).toBeNull();
  expect(run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reset', '--no-reap']).status).toBe(0);
  expect(marker().holder).not.toBe(initial.holder);
  refused(renew(), bytes(), new RegExp(marker().holder));
});
it.each([initial.acquiredAt, '2020-01-01T00:00:00Z'])('same-session reacquire without release keeps the holder and stays renewable (acquired %s)', acquiredAt => {
  seed({ ...initial, acquiredAt });
  const r = run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reset', '--no-reap']);
  expect(r.status, r.stderr).toBe(0);
  expect(marker().holder).toBe(initial.holder);
  expect(renew().status).toBe(0);
});
it.each(['dispatch-slug', 'dispatcher', 'worker', 'different-holder'])('refuses non-holder identity %s', session => {
  refused(renew([`--session=${session}`]), bytes(), /holder-one/);
});
it('accepts lease.session only for a legacy marker with no holder', () => {
  const legacy = { ...initial }; delete legacy.holder; seed(legacy);
  const r = renew([`--session=${legacy.session}`, '--json']);
  expect(r.status, r.stderr).toBe(0);
  expect(marker()).toEqual({ ...legacy, renewedAt: marker().renewedAt });
  expect(JSON.parse(r.stdout).holder).toBeNull();
});
it.each([[], ['--session'], ['--session=']].map(flags => ({ flags })))('requires explicit nonempty --session: $flags, ignoring LANE_SESSION', ({ flags }) => {
  refused(run('renew', ['--lane=1', ...flags], { environment: { LANE_SESSION: initial.holder } }), bytes(), /--session/);
});
it.each([[], ['--lane'], ['--lane=0'], ['--lane=abc']].map(flags => ({ flags })))('refuses missing or invalid lane $flags', ({ flags }) => {
  refused(run('renew', [...flags, '--session=holder-one']), bytes(), /--lane/);
});
it.each(['--lane', '--lane=true', '--lane=0', '--lane=-1', '--lane=abc', '--lane=1.0', '--lane=1e0', '--lane=0x1', '--lane=1\n'])(
  'requires a positive integer string and prints renew usage for %j', flag => {
    refused(run('renew', [flag, '--session=holder-one']), bytes(), /usage:.*renew.*--lane=<positive integer>/);
  });
it.each(['', '0', '-1', 'abc', 'Infinity', '1441'])('refuses invalid requested TTL %j even with exact-ttl', ttl => {
  refused(renew([`--ttl-minutes=${ttl}`, '--exact-ttl']), bytes(), /ttl-minutes/);
});
it('refuses bare --ttl-minutes', () => { refused(renew(['--ttl-minutes']), bytes(), /ttl-minutes/); });
it.each(['--force', '--force=false'])('refuses any explicit force flag %s', flag => {
  refused(renew([flag]), bytes(), /--force/);
});
it.each([[[], 17], [['--ttl-minutes=30'], 240], [['--ttl-minutes=30', '--exact-ttl'], 30], [['--ttl-minutes=1440'], 1440]])(
  'TTL flags %j produce %s minutes', (flags, ttl) => {
    seed({ ...initial, ttlMinutes: 17 });
    const r = renew(flags); expect(r.status, r.stderr).toBe(0); expect(marker().ttlMinutes).toBe(ttl);
  });
it('keeps an absent legacy TTL absent while reporting the default expiry', () => {
  const legacy = { ...initial }; delete legacy.ttlMinutes; seed(legacy);
  const r = renew(['--json']); expect(r.status, r.stderr).toBe(0);
  expect(marker()).not.toHaveProperty('ttlMinutes'); expect(JSON.parse(r.stdout).ttlMinutes).toBe(240);
});
it.each([
  ['reserved', { reserved: true }], ['unparseable acquiredAt', { acquiredAt: 'bad-date' }],
  ['zero stored TTL', { ttlMinutes: 0 }], ['negative stored TTL', { ttlMinutes: -5 }],
  ['string stored TTL', { ttlMinutes: '240' }], ['null stored TTL', { ttlMinutes: null }],
  ['malformed holder', { holder: 42 }],
])('refuses %s without repairing it via a requested TTL', (_label, values) => {
  seed({ ...initial, ...values }); refused(renew(['--ttl-minutes=240']), bytes());
});
it.each(['[]', 'null', 'true', '42', '"text"', '{bad json'])('refuses malformed or non-object marker %s', body => {
  fs.writeFileSync(pool.marker, body); refused(renew(), body);
});
it('refuses a released lane without creating a marker', () => {
  fs.unlinkSync(pool.marker); refused(renew(), null, /lease|marker/i);
});
it('refuses an unreadable marker without changing it', () => {
  fs.chmodSync(pool.marker, 0);
  try {
    const r = renew(); expect(r.status, r.stderr).toBe(1); expect(r.stderr).toMatch(/lease|marker|EACCES/i);
  } finally { fs.chmodSync(pool.marker, 0o600); }
  expect(bytes()).toBe(JSON.stringify(initial, null, 2) + '\n');
});
it('refuses an oversized marker with an operator inspection fallback', () => {
  fs.appendFileSync(pool.marker, ' '.repeat(64 * 1024));
  refused(renew(), bytes(), /64 KiB.*inspect.*manually/);
});
it('warns but succeeds when the journal cannot be written', () => {
  fs.mkdirSync(join(pool.dir, '../.lane-journal.jsonl'));
  const r = renew(); expect(r.status, r.stderr).toBe(0);
  expect(marker().renewedAt).toBeDefined(); expect(r.stderr).toMatch(/warn.*journal/i);
});
it('pads a shorter rewrite without trailing JSON and writes only once at offset zero', () => {
  fs.appendFileSync(pool.marker, ' '.repeat(4096)); const oldLength = fs.statSync(pool.marker).size;
  const write = vi.fn(fs.writeSync);
  const result = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: { ...fs, writeSync: write }, now: () => nowMs });
  expect(result.ok, result.reason).toBe(true);
  expect(fs.statSync(pool.marker).size).toBe(oldLength);
  expect(write).toHaveBeenCalledTimes(1); expect(write.mock.calls[0].slice(2)).toEqual([0, oldLength, 0]);
  expect(marker().renewedAt).toBe(new Date(nowMs).toISOString());
});
it.each(['open failure', 'read failure', 'write failure', 'failed re-read', 'stat failure', 'close failure', 'unconfirmed fields', 'stale confirmation', 'invalid confirmation clock'])(
  'IO helper fails closed on %s', fault => {
    let reads = 0, clocks = 0;
    const io = { ...fs, openSync: vi.fn(fs.openSync), writeSync: vi.fn(fs.writeSync), closeSync: vi.fn(fs.closeSync) };
    const denied = () => { throw new Error(`fixture ${fault}`); };
    if (fault === 'open failure') io.openSync = vi.fn(denied);
    if (fault === 'read failure') io.readFileSync = denied;
    if (fault === 'write failure') io.writeSync = vi.fn(denied);
    if (fault === 'stat failure') io.statSync = denied;
    if (fault === 'close failure') io.closeSync = vi.fn(fd => { fs.closeSync(fd); denied(); });
    if (['failed re-read', 'unconfirmed fields', 'stale confirmation'].includes(fault)) {
      io.readFileSync = (file, ...args) => {
        if (++reads === 1) return fs.readFileSync(file, ...args);
        if (fault === 'failed re-read') return denied();
        const value = JSON.parse(fs.readFileSync(file, ...args));
        return JSON.stringify(fault === 'unconfirmed fields' ? { ...value, holder: 'replacement' } : { ...value, acquiredAt: 'bad-date' });
      };
    }
    const before = bytes();
    const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
      fs: io, now: () => fault === 'invalid confirmation clock' && ++clocks > 1 ? NaN : nowMs,
    });
    expect(r.ok).toBe(false); expect(r.reason).toMatch(/renew not confirmed/);
    if (['open failure', 'read failure'].includes(fault)) expect(bytes()).toBe(before);
    if (fault !== 'open failure') expect(io.closeSync).toHaveBeenCalledTimes(1);
  });

it.each(['short write', 'interrupted write'])('a real %s leaves the original marker unchanged and readable as a lease', fault => {
  const before = bytes();
  const write = vi.fn((fd, data, offset, length, position) => {
    fs.ftruncateSync(fd, 0);
    const written = fs.writeSync(fd, data, offset, Math.floor(length / 2), position);
    if (fault === 'interrupted write') throw new Error('fixture interrupted write');
    return written;
  });
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: { ...fs, writeSync: write }, now: () => nowMs });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/renew not confirmed.*(short marker write|interrupted write)/);
  expect(write).toHaveBeenCalledTimes(1);
  expect(bytes()).toBe(before);
  expect(marker()).toEqual(initial);
});
it('fsyncs a same-directory temporary lease before atomically renaming it over the marker', () => {
  const before = bytes(), events = [];
  const io = {
    ...fs,
    writeSync: (...args) => { events.push('write'); return fs.writeSync(...args); },
    fsyncSync: fd => { events.push('fsync'); fs.fsyncSync(fd); },
    renameSync: (from, to) => {
      if (to !== pool.marker) return fs.renameSync(from, to);
      events.push('rename');
      expect(from).not.toBe(pool.marker); expect(dirname(from)).toBe(dirname(pool.marker)); expect(to).toBe(pool.marker);
      expect(bytes()).toBe(before);
      expect(JSON.parse(fs.readFileSync(from, 'utf8'))).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
      fs.renameSync(from, to);
    },
  };
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: io, now: () => nowMs });
  expect(r.ok, r.reason).toBe(true);
  expect(events).toEqual(['write', 'fsync', 'rename']);
  expect(marker()).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
});
it.each(['fsyncSync', 'renameSync'])('refuses %s failure without modifying the original marker or leaving a temporary file', operation => {
  const before = bytes(), files = fs.readdirSync(dirname(pool.marker));
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    fs: { ...fs, [operation]: (...args) => {
      if (operation === 'renameSync' && args[1] !== pool.marker) return fs.renameSync(...args);
      throw new Error(`fixture ${operation} failed`);
    } }, now: () => nowMs,
  });
  expect(r.ok).toBe(false); expect(r.reason).toContain(`fixture ${operation} failed`);
  expect(bytes()).toBe(before); expect(marker()).toEqual(initial);
  expect(fs.readdirSync(dirname(pool.marker))).toEqual(files);
});
it('preserves a replacement lease immediately before rename', () => {
  let release, acquisition, replacement;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      if (to !== pool.marker) return fs.renameSync(from, to);
      release = run('release', ['--lane=1', '--session=holder-one']);
      if (release.status === 0) {
        acquisition = run('acquire', ['--lane=1', '--session=replacement', '--no-reset', '--no-reap']);
        replacement = bytes();
      }
      fs.renameSync(from, to);
    } },
  });
  expect(release).toBeDefined();
  if (release.status === 0) {
    expect(acquisition.status, acquisition.stderr).toBe(0);
    expect(bytes()).toBe(replacement);
    expect(r.ok).toBe(false);
  } else {
    expect(release.status).toBe(1); expect(release.stderr).toMatch(/lease mutation lock.*held/);
    expect(r.ok, r.reason).toBe(true);
    expect(run('release', ['--lane=1', '--session=holder-one']).status).toBe(0);
    const acquired = run('acquire', ['--lane=1', '--session=replacement', '--no-reset', '--no-reap']);
    expect(acquired.status, acquired.stderr).toBe(0);
    expect(marker().session).toBe('replacement');
  }
});
it('does not recreate a marker released immediately before rename', () => {
  let release;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      if (to !== pool.marker) return fs.renameSync(from, to);
      release = run('release', ['--lane=1', '--session=holder-one']);
      fs.renameSync(from, to);
    } },
  });
  expect(release).toBeDefined();
  if (release.status === 0) {
    expect(bytes()).toBeNull();
    expect(r.ok).toBe(false);
  } else {
    expect(release.status).toBe(1); expect(release.stderr).toMatch(/lease mutation lock.*held/);
    expect(r.ok, r.reason).toBe(true);
    const released = run('release', ['--lane=1', '--session=holder-one']);
    expect(released.status, released.stderr).toBe(0);
    expect(bytes()).toBeNull();
  }
});
it.each(['acquire', 'adopt'])('blocks %s at the renewal rename boundary', command => {
  let mutation;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      if (to !== pool.marker) return fs.renameSync(from, to);
      mutation = run(command, ['--lane=1', ...(command === 'acquire'
        ? [`--session=${initial.session}`, '--no-reset', '--no-reap'] : ['--force'])]);
      fs.renameSync(from, to);
    } },
  });
  expect(mutation).toBeDefined(); expect(mutation.status, mutation.stderr).toBe(1);
  expect(mutation.stderr).toMatch(/lease mutation lock.*held/);
  expect(r.ok, r.reason).toBe(true);
  expect(marker()).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
});
it.each(['directory', 'file'])('refuses an existing mutation lock %s with an operator fallback and leaves it intact', kind => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  const before = bytes();
  if (kind === 'directory') fs.mkdirSync(lock); else fs.writeFileSync(lock, 'unknown lock');
  try {
    const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { now: () => nowMs });
    expect(r.ok).toBe(false); expect(r.reason).toMatch(/lease mutation lock.*held.*inspect.*stopped/);
    expect(bytes()).toBe(before); expect(fs.existsSync(lock)).toBe(true);
    if (kind === 'file') expect(fs.readFileSync(lock, 'utf8')).toBe('unknown lock');
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});
it('refuses a lock creation error without changing the lease', () => {
  const before = bytes();
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs, fs: { ...fs, mkdirSync: () => { throw new Error('fixture lock creation refused'); } },
  });
  expect(r.ok).toBe(false); expect(r.reason).toContain('fixture lock creation refused'); expect(bytes()).toBe(before);
});
it('releases the mutation lock when adopt refuses another occupant', () => {
  const before = bytes();
  const adoption = run('adopt', ['--lane=1']);
  refused(adoption, before, /already declared as occupied/);
  const r = renew();
  expect(r.status, r.stderr).toBe(0);
  expect(marker().workerSession).toBe(initial.workerSession);
});

// A separate FIFO reader announces arrival without polling or leaving a blocked Vitest IO thread.
async function paused(command, args, seam, at, action) {
  const barrier = join(scratch, `barrier-${command}-${at}-${Math.random()}`);
  execFileSync('mkfifo', [`${barrier}.ready`], { cwd: scratch, env, timeout: 5000, maxBuffer: 4096 });
  const observer = spawn(process.execPath, ['-e',
    'require("node:fs").readFileSync(process.argv[1]); process.stdout.write("ready");', `${barrier}.ready`], {
    cwd: scratch, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
  });
  let timer, child;
  const ready = new Promise((done, reject) => {
    observer.stdout.once('data', data => data.toString() === 'ready' ? done() : reject(new Error('invalid barrier signal')));
    observer.once('error', reject);
    observer.once('close', (code, signal) => {
      if (code !== 0) reject(new Error(`barrier observer failed: code=${code}, signal=${signal}`));
    });
    timer = setTimeout(() => reject(new Error('fixture barrier not reached')), 8000);
  });
  try {
    child = spawn(process.execPath, argv(command, args), {
      cwd: pool.reference, env: { ...env, [seam]: barrier, LANE_POOL_RENEW_TEST_BARRIER_AT: at },
      timeout: 12_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    for (const [stream, collect] of [[child.stdout, s => { stdout += s; }], [child.stderr, s => { stderr += s; }]]) {
      stream.on('data', data => {
        collect(data.toString());
        if (stdout.length + stderr.length > 1024 * 1024) child.kill('SIGKILL');
      });
    }
    const done = new Promise((finish, reject) => {
      child.once('error', reject); child.once('close', (status, signal) => finish({ status, signal }));
    });
    await Promise.race([ready, done.then(() => { throw new Error(`child exited before barrier: ${stderr}`); })]);
    clearTimeout(timer); await action(); fs.writeFileSync(`${barrier}.go`, '');
    return { ...await done, stdout, stderr };
  } finally {
    clearTimeout(timer);
    if (observer.exitCode === null) observer.kill('SIGKILL');
    if (child?.exitCode === null) child.kill('SIGKILL');
  }
}
it.each(['judged', 'written'])('refuses replacement after %s without overwriting the new marker', async at => {
  const replacement = JSON.stringify({ ...initial, holder: 'new-holder' });
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', at, () => {
    fs.renameSync(pool.marker, `${pool.marker}.moved-${at}`); fs.writeFileSync(pool.marker, replacement);
  });
  expect(r.signal).toBeNull(); refused(r, replacement, /renew not confirmed/);
}, 20_000);
it.each(['judged', 'written'])('refuses removal after %s without recreating the marker', async at => {
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', at, () => fs.unlinkSync(pool.marker));
  expect(r.signal).toBeNull(); refused(r, null, /renew not confirmed/);
}, 20_000);
it('refuses renew when an adopt changes the lease after the initial read and preserves workerSession', async () => {
  const unadopted = { ...initial }; delete unadopted.workerSession; seed(unadopted);
  let adopted;
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', 'judged', () => {
    const adoption = run('adopt', ['--lane=1'], { environment: { CLAUDE_CODE_SESSION_ID: 'new-worker' } });
    expect(adoption.status, adoption.stderr).toBe(0);
    expect(marker().workerSession).toBe('new-worker'); adopted = bytes();
  });
  expect(r.signal).toBeNull(); refused(r, adopted, /lease changed during renew; retry/);
  expect(marker().workerSession).toBe('new-worker');
}, 20_000);
it('refuses renew when forced adopt changes workerSession with identical inode and size at the judged barrier', async () => {
  const oldWorker = '11111111-1111-4111-8111-111111111111';
  const newWorker = '22222222-2222-4222-8222-222222222222';
  seed({ ...initial, workerSession: oldWorker });
  const before = fs.statSync(pool.marker);
  let adopted;
  const result = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', 'judged', () => {
    const adoption = run('adopt', ['--lane=1', '--force'], { environment: { CLAUDE_CODE_SESSION_ID: newWorker } });
    expect(adoption.status, adoption.stderr).toBe(0);
    const after = fs.statSync(pool.marker);
    expect([after.dev, after.ino, after.size]).toEqual([before.dev, before.ino, before.size]);
    expect(marker().workerSession).toBe(newWorker); adopted = bytes();
  });
  expect(result.signal).toBeNull(); refused(result, adopted, /lease changed during renew; retry/);
  expect(marker().workerSession).toBe(newWorker);
}, 20_000);
it('a stale reclaim paused before takeover refuses a concurrent successful renewal', async () => {
  seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' }); let renewed;
  const r = await paused('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap'],
    'LANE_POOL_ACQUIRE_RECLAIM_TEST_BARRIER', 'judged', () => {
      const result = renew(); expect(result.status, result.stderr).toBe(0); renewed = bytes();
    });
  expect(r.signal).toBeNull(); refused(r, renewed);
}, 20_000);
it('renew from a dirty lane leaves HEAD, index and working tree unchanged and runs no lane git', () => {
  const tracked = join(pool.dir, 'backlog/9999-item.md');
  const original = fs.readFileSync(tracked);
  try {
    fs.writeFileSync(tracked, 'staged work\n'); git(['add', 'backlog/9999-item.md']);
    fs.writeFileSync(tracked, 'working work\n'); fs.writeFileSync(join(pool.dir, 'dirty.txt'), 'untracked work\n');
    const snapshot = () => [fs.readFileSync(join(pool.dir, '.git/HEAD'), 'utf8'),
      fs.readFileSync(join(pool.dir, '.git/index')).toString('hex'), fs.readFileSync(tracked, 'utf8'),
      fs.readFileSync(join(pool.dir, 'dirty.txt'), 'utf8')];
    const before = snapshot(); fs.writeFileSync(gitLog, '');
    const r = renew([], { cwd: pool.dir }); expect(r.status, r.stderr).toBe(0);
    expect(snapshot()).toEqual(before);
    const calls = fs.readFileSync(gitLog, 'utf8').trim().split('\n');
    expect(calls).toHaveLength(2);
    expect(calls.every(c => c.includes('rev-parse --show-toplevel'))).toBe(true);
  } finally {
    fs.writeFileSync(tracked, original); git(['add', 'backlog/9999-item.md']); fs.unlinkSync(join(pool.dir, 'dirty.txt'));
  }
});

it('writeLeaseAtomic callers that switch on error codes handle mutation lock contention', () => {
  const source = ts.createSourceFile(script, fs.readFileSync(script, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => walk(child, visit)); };
  let callers = 0;
  walk(source, node => {
    if (!ts.isCallExpression(node) || node.expression.getText(source) !== 'writeLeaseAtomic') return;
    callers++;
    let caught;
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (ts.isTryStatement(parent) && parent.catchClause
        && parent.tryBlock.pos <= node.pos && parent.tryBlock.end >= node.end) {
        caught = parent.catchClause; break;
      }
    }
    expect(caught, `uncaught marker writer: ${node.getText(source)}`).toBeDefined();
    let switchesOnCode = false, handlesContention = false, handlesRelease = false;
    const errorName = caught.variableDeclaration?.name.getText(source);
    walk(caught.block, part => {
      if (ts.isPropertyAccessExpression(part) && part.name.text === 'code'
        && part.expression.getText(source) === errorName) switchesOnCode = true;
      if (ts.isStringLiteral(part) && part.text === 'ELEASEMUTATIONLOCKED') handlesContention = true;
      if (ts.isStringLiteral(part) && part.text === 'ELEASEMUTATIONRELEASE') handlesRelease = true;
    });
    if (switchesOnCode) expect(handlesContention || handlesRelease, caught.getText(source)).toBe(true);
  });
  expect(callers).toBeGreaterThanOrEqual(5);
});
