/**
 * @file scripts/operations/__tests__/free-scope-io.test.mjs
 * @description Filesystem and CLI probes with a private registry and executable fake gh. No real host
 * or home state is read or written; fixtures exercise the same subprocess and YAML boundaries as production.
 */
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { lockIdFor } from '../../readiness/file-locks.mjs';
import { withPathLock } from '../../readiness/with-lock.mjs';
import { defaultRegistryPath, readRegistry, writeRegistry, updateRegistry, ghExec, readNetFileSets, readOpenPrs, findCardFile, readCardScope, collectFreeScope, defaultGitDirFor } from '../free-scope-io.mjs';
import { assessFreeScope } from '../free-scope.mjs';
import { main } from '../free-scope-cli.mjs';
import { writeExecutableSync } from '../../lib/__tests__/helpers/write-executable.mjs';
let root, registry, env, ghWriteCalls;
const now = () => Date.parse('2026-10-05T10:00:00Z');
beforeEach(() => {
  const spies = ['writeFileSync', 'openSync', 'copyFileSync'].map((name) => vi.spyOn(fs, name));
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'free-scope-'));
  registry = path.join(root, 'state', 'agents.json');
  const gh = path.join(root, 'gh');
  writeExecutableSync(gh, `#!/usr/bin/env node
const args = process.argv.slice(2);
const repo = args[args.indexOf('--repo') + 1];
if (repo === 'bad/repo') { process.stderr.write('unavailable\\n'); process.exit(1); }
if (args[0] === 'api') {
  if (!args[2].startsWith('repos/paged/repo/pulls/7/files')) { process.stderr.write('HTTP 502\\n'); process.exit(1); }
  for (let i = 0; i < 150; i++) console.log(JSON.stringify({ s: i === 0 ? 'added' : i === 1 ? 'renamed' : 'modified', f: 'c' + i + '.mjs', p: i === 1 ? 'old1.mjs' : null }));
  process.exit(0);
}
const full = Array.from({length: Number(args[args.indexOf('--limit') + 1])}, (_, i) => ({number: i + 1, title: 'P', url: 'u', files: [{path: 'f' + i + '.mjs'}]}));
const twin = [{number: 12, title: 'Twin ' + repo, url: 'u', files: [{path: 'twin.mjs'}]}];
const fixture = [{number: 12, title: 'Fixture', url: 'https://example.test/12', files: [{path: 'held.mjs'}]}];
const capped = [{number: 7, title: 'Capped', url: 'u', files: Array.from({length: 100}, (_, i) => ({path: 'c' + i + '.mjs'}))}];
console.log(JSON.stringify(repo === 'full/repo' ? full : ['capped/repo', 'paged/repo'].includes(repo) ? capped : require('node:fs').existsSync(__filename + '.twins') ? twin : repo === 'fixture/repo' ? fixture : []));
`);
  ghWriteCalls = spies.flatMap((spy) => spy.mock.calls).filter((args) => args.includes(gh));
  env ={ WE_AGENT_SCOPES_PATH: registry, WE_FREE_SCOPE_GH_BIN: gh };
  fs.mkdirSync(path.join(root, 'backlog'));
  fs.writeFileSync(path.join(root, 'backlog/123-some-card.md'), '---\nscope:\n  - we:card.mjs\n  - plateau:other.mjs\n---\n');
  fs.writeFileSync(path.join(root, 'backlog/1234-other.md'), '---\nscope: scalar.mjs\n---\n');
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
// main cdab4cad8: Linux refused to exec the fake gh (ETXTBSY). Suspected: a sibling thread's fork
// inherited a write descriptor from this worker; descriptor inheritance has not been reproduced.
// Still-happens: runtime fix #7698 merged; recurrence unproven; gap = call-site and failure-propagation coverage.
it('builds the shared fake gh without this process opening it for writing', () => {
  const gh = env.WE_FREE_SCOPE_GH_BIN;
  expect(ghWriteCalls).toEqual([]);
  expect(fs.statSync(gh).mode & 0o111).toBe(0o111);
  const output = execFileSync(gh, ['pr', 'list', '--repo', 'fixture/repo', '--limit', '200'], {
    cwd: root, env: { PATH: path.dirname(process.execPath) }, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
  });
  expect(JSON.parse(output)).toEqual([
    { number: 12, title: 'Fixture', url: 'https://example.test/12', files: [{ path: 'held.mjs' }] },
  ]);
});
it('propagates a failed child write', () => {
  const dest = path.join(root, 'missing', 'stub');
  expect(() => writeExecutableSync(dest, '#!/bin/sh\necho ran\n')).toThrow();
  expect(fs.existsSync(dest)).toBe(false);
});
it('writes an executable fixture without this process ever opening it for writing', () => {
  const dest = path.join(root, 'stub');
  const spies = ['writeFileSync', 'openSync', 'copyFileSync'].map((name) => vi.spyOn(fs, name));
  writeExecutableSync(dest, '#!/bin/sh\necho ran\n');
  expect(spies.flatMap((spy) => spy.mock.calls).filter((args) => args.includes(dest))).toEqual([]);
  expect(execFileSync(dest, { encoding: 'utf8' })).toBe('ran\n');
});
it('collects all three repos and resolves Frontier UI under the injected home', () => {
  const home = path.join(root, 'home');
  const fuiDir = path.join(home, 'workspace/frontierui');
  fs.mkdirSync(path.join(fuiDir, '.git'), { recursive: true });
  const fixtureEnv = { ...env, HOME: home };
  const exec = vi.fn((args) => {
    if (args[0] === 'api') return 'b'.repeat(40);
    expect(args.slice(0, 2)).toEqual(['pr', 'list']);
    return JSON.stringify([{ number: 55, title: 'Fixture', url: 'u', headRefOid: 'a'.repeat(40), files: [{ path: 'blocks/x.ts' }] }]);
  });
  const git = vi.fn((dir, args) => { if (args[0] === 'cat-file') return ''; throw new Error('fixture git unavailable'); });
  const gitDirFor = vi.fn((repo) => defaultGitDirFor(repo, { root, env: fixtureEnv }));
  const result = collectFreeScope({ files: 'fui:blocks/x.ts', root, env: fixtureEnv, now, exec, git, gitDirFor });
  expect(exec.mock.calls.filter(([args]) => args[0] === 'pr').map(([args]) => args[args.indexOf('--repo') + 1]))
    .toEqual(['web-everything/web-everything', 'frontier-ui/frontierui', 'plateauapp/plateau-app']);
  expect(gitDirFor.mock.results.map(({ value }) => value)).toEqual([root, fuiDir, null]);
  expect(git.mock.calls.some(([dir]) => dir === fuiDir)).toBe(true);
  expect(result.unreadable).toEqual([]);
  expect(assessFreeScope(result).status).toBe('occupied');
});
it('an unreadable Frontier UI PR list makes a WE-only scope unknown', () => {
  const exec = vi.fn((args) => {
    expect(args.slice(0, 2)).toEqual(['pr', 'list']);
    if (args[args.indexOf('--repo') + 1] === 'frontier-ui/frontierui') throw new Error('fixture outage');
    return '[]';
  });
  const result = collectFreeScope({ files: 'we:only.ts', root, env, now, exec,
    git: () => { throw new Error('unexpected git'); }, gitDirFor: () => null });
  expect(result.unreadable).toEqual([{ repo: 'frontier-ui/frontierui', error: 'fixture outage' }]);
  expect(assessFreeScope(result)).toMatchObject({ status: 'unknown', freeFiles: [],
    files: [{ file: 'we:only.ts', state: 'unknown', free: false }] });
});
it('reads missing, bare and wrapped registries, refusing corruption', () => {
  expect(defaultRegistryPath(env)).toBe(registry);
  expect(readRegistry(registry)).toEqual([]);
  fs.mkdirSync(path.dirname(registry));
  fs.writeFileSync(registry, '[{"agent":"a"}]');
  expect(readRegistry(registry)).toEqual([{ agent: 'a' }]);
  writeRegistry(registry, [{ agent: 'b' }]);
  expect(readRegistry(registry)).toEqual([{ agent: 'b' }]);
  expect(fs.readdirSync(path.dirname(registry))).toEqual(['agents.json']);
  fs.writeFileSync(registry, '{bad');
  expect(() => readRegistry(registry)).toThrow(registry);
  fs.writeFileSync(registry, '{}');
  expect(() => readRegistry(registry)).toThrow(registry);
});
it('updates under a lock, reclaims an abandoned lock and cleans up on callback failure', () => {
  const lockRoot = path.join(path.dirname(registry), '.file-locks');
  const held = () => fs.existsSync(lockRoot) && fs.readdirSync(lockRoot).length > 0;
  updateRegistry(registry, () => [{ agent: 'a' }]);
  // A crashed holder's lock (lease long expired) is reclaimed by the next update.
  const dir = path.join(lockRoot, lockIdFor(path.resolve(registry)));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'lock.json'), JSON.stringify({ owner: 'crashed:1:ab', path: registry, pid: null, heartbeatAt: new Date(0).toISOString() }));
  updateRegistry(registry, (entries) => [...entries, { agent: 'b' }]);
  expect(readRegistry(registry)).toHaveLength(2);
  expect(() => updateRegistry(registry, () => { throw new Error('failed'); })).toThrow('failed');
  expect(held()).toBe(false);
  expect(readRegistry(registry)).toHaveLength(2);
});
it('reads real fake-gh subprocess output and retains failures per repo', () => {
  const result = readOpenPrs({ repos: ['bad/repo', 'fixture/repo'], exec: ghExec(env) });
  expect(result.prs).toEqual([{ repo: 'fixture/repo', number: 12, title: 'Fixture', url: 'https://example.test/12', files: ['held.mjs'], source: 'github-list' }]);
  expect(result.unreadable).toHaveLength(1);
  expect(result.unreadable[0].repo).toBe('bad/repo');
  expect(result.unreadable[0].error).not.toContain('\n');
});
it('treats a full page of open PRs as unreadable, so a truncated snapshot is never free', () => {
  const result = readOpenPrs({ repos: ['full/repo', 'fixture/repo'], exec: ghExec(env) });
  expect(result.unreadable).toHaveLength(1);
  expect(result.unreadable[0]).toMatchObject({ repo: 'full/repo' });
  expect(result.unreadable[0].error).toMatch(/200/);
  expect(result.prs.filter((p) => p.repo === 'fixture/repo')).toHaveLength(1);
  const collect = (options) => collectFreeScope({ ...options, repos: ['full/repo'] });
  const verdict = cli(['--files=untouched.mjs', '--json'], { collect });
  expect(verdict.code).toBe(2);
  expect(JSON.parse(verdict.out)).toMatchObject({ status: 'unknown', unreadable: [{ repo: 'full/repo' }] });
  const seen = cli(['--files=repo:f3.mjs', '--json'], { collect });
  expect(seen.code).toBe(1);
  expect(JSON.parse(seen.out).status).toBe('occupied');
});
it('treats a PR whose file list is at the gh cap as unreadable, so its unlisted files are never free', () => {
  const result = readOpenPrs({ repos: ['capped/repo', 'fixture/repo'], exec: ghExec(env) });
  expect(result.unreadable).toHaveLength(1);
  expect(result.unreadable[0]).toMatchObject({ repo: 'capped/repo' });
  expect(result.unreadable[0].error).toMatch(/PR #7.*100 files/);
  expect(result.prs.filter((p) => p.repo === 'capped/repo')[0].files).toHaveLength(100);
  const collect = (options) => collectFreeScope({ ...options, repos: ['capped/repo'] });
  const beyond = cli(['--files=c150.mjs', '--json'], { collect });
  expect(beyond.code).toBe(2);
  const verdict = JSON.parse(beyond.out);
  expect(verdict.status).toBe('unknown');
  expect(verdict.files).toMatchObject([{ file: 'we:c150.mjs', state: 'unknown', free: false }]);
  const text = cli(['--files=c150.mjs'], { collect });
  expect(text.out).not.toMatch(/\bFREE\b/);
  expect(JSON.parse(cli(['--files=repo:c3.mjs', '--json'], { collect }).out).status).toBe('occupied');
  expect(readOpenPrs({ repos: ['fixture/repo'], exec: ghExec(env) }).unreadable).toEqual([]);
});
it('completes a capped gh list from the paginated files API when git cannot read the PR (xl5oele)', () => {
  const result = readOpenPrs({ repos: ['paged/repo'], exec: ghExec(env) });
  expect(result.unreadable).toEqual([]);
  expect(result.prs[0]).toMatchObject({ number: 7, source: 'github-api', added: ['c0.mjs'] });
  expect(result.prs[0].files).toHaveLength(151);
  expect(result.prs[0].files).toEqual(expect.arrayContaining(['c149.mjs', 'old1.mjs']));
  const collect = (options) => collectFreeScope({ ...options, repos: ['paged/repo'] });
  expect(JSON.parse(cli(['--files=repo:c120.mjs', '--json'], { collect }).out).status).toBe('occupied');
  expect(cli(['--files=repo:elsewhere.mjs'], { collect }).code).toBe(0);
});
it('qualifies --exclude-pr by repo through the CLI', () => {
  // Both default repos report an open PR #12 touching the same file.
  fs.writeFileSync(path.join(root, 'gh.twins'), '');
  const twin = (extra) => cli(['--files=twin.mjs,plateau-app:twin.mjs', '--json', ...extra]);
  const holders = (result) => JSON.parse(result.out).files.map((row) => row.holders.map((h) => h.repo));
  const defaulted = twin(['--exclude-pr=12']);
  expect(defaulted.code).toBe(1);
  expect(holders(defaulted)).toEqual([[], ['plateauapp/plateau-app']]);
  const plateau = twin(['--exclude-pr=plateau-app#12']);
  expect(plateau.code).toBe(1);
  expect(holders(plateau)).toEqual([['web-everything/web-everything'], []]);
  expect(holders(twin([]))).toEqual([['web-everything/web-everything'], ['plateauapp/plateau-app']]);
  expect(cli(['--files=x.mjs', '--exclude-pr=nope#3']).code).toBe(2);
});
it('refuses an executable front-matter block and runs none of it', () => {
  const marker = path.join(root, 'executed.txt');
  for (const lang of ['js', 'javascript', 'coffee', 'cson']) {
    fs.writeFileSync(path.join(root, 'backlog/77-hostile.md'),
      `---${lang}\n{ scope: [require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')] }\n---\n`);
    expect(() => readCardScope('77', { root })).toThrow();
    expect(fs.existsSync(marker)).toBe(false);
  }
  fs.writeFileSync(path.join(root, 'backlog/77-hostile.md'), '{"scope":["x.mjs"]}\n');
  expect(() => readCardScope('77', { root })).toThrow('plain YAML');
});
it('matches exact card IDs and combines qualified scope with CLI files', () => {
  expect(findCardFile('#123', { root })).toBe(path.join(root, 'backlog/123-some-card.md'));
  expect(findCardFile('12', { root })).toBeNull();
  expect(readCardScope('1234', { root })).toEqual(['scalar.mjs']);
  expect(() => readCardScope('12', { root })).toThrow('not found');
  fs.writeFileSync(path.join(root, 'backlog/4-empty.md'), '---\ntitle: Empty\n---\n');
  expect(() => readCardScope('4', { root })).toThrow('no scope');
  const result = collectFreeScope({ files: './extra.mjs,we:card.mjs', card: '#123', root, env, now });
  expect(result).toMatchObject({ files: ['we:extra.mjs', 'we:card.mjs', 'plateau-app:other.mjs'], nowMs: now(), agents: [], prs: [], unreadable: [] });
});
function cli(args, extra = {}) {
  let out = '', err = '';
  const code = main(args, { env, now, stdout: { write: (s) => { out += s; } }, stderr: { write: (s) => { err += s; } }, ...extra });
  return { code, out, err };
}
it('registers, checks, excludes, lists and releases via the CLI', () => {
  expect(cli(['--register', '--agent=build-x', '--purpose=build', '--files=x.mjs']).code).toBe(0);
  const held = cli(['check', '--files=x.mjs']);
  expect(held.code).toBe(1);
  expect(held.out).toContain('OCCUPIED  we:x.mjs  ← agent build-x');
  expect(cli(['--files=x.mjs', '--exclude-agent=build-x']).code).toBe(0);
  expect(JSON.parse(cli(['list', '--json']).out).live[0].agent).toBe('build-x');
  const conflicting = cli(['register', '--agent=other', '--files=x.mjs', '--json']);
  expect(conflicting.code).toBe(1);
  expect(JSON.parse(conflicting.out).registered.agent).toBe('other');
  expect(cli(['release', '--agent=other']).out).toBe('released 1\n');
  expect(cli(['release', '--agent=build-x']).out).toBe('released 1\n');
  expect(cli(['--release', '--agent=build-x']).code).toBe(0);
  expect(cli(['--files=x.mjs']).code).toBe(0);
});
it('keeps two workers that share a slug apart through owner tokens on register, recheck and release', () => {
  expect(cli(['register', '--agent=fix-widget', '--owner=T1', '--files=x.mjs']).code).toBe(0);
  const second = cli(['register', '--agent=fix-widget', '--owner=T2', '--files=y.mjs']);
  expect(second.code).toBe(2);
  expect(second.err).toMatch(/fix-widget.*owner/);
  expect(JSON.parse(cli(['list', '--json']).out).live).toHaveLength(1);
  // the loser's cleanup must not delete the winner's registration
  expect(cli(['release', '--agent=fix-widget', '--owner=T2']).out).toBe('released 0\n');
  expect(cli(['--files=x.mjs', '--exclude-agent=fix-widget', '--exclude-owner=T2']).code).toBe(1);
  expect(cli(['--files=x.mjs', '--exclude-agent=fix-widget', '--exclude-owner=T1']).code).toBe(0);
  expect(cli(['release', '--agent=fix-widget', '--owner=T1']).out).toBe('released 1\n');
});
it('serializes registry updates through the shared lock primitive: a live holder blocks a second update, and a lock lost mid-update is reported', () => {
  const lockRoot = path.join(path.dirname(registry), '.file-locks');
  updateRegistry(registry, () => [{ agent: 'a' }]);
  let nested;
  // A second update from inside the first finds the lock held and (with the default wait shortened) times out.
  updateRegistry(registry, (entries) => {
    try { withPathLock(registry, () => {}, { timeoutMs: 0 }); } catch (e) { nested = e; }
    return entries;
  });
  expect(nested.code).toBe('ELOCKTIMEOUT');
  // A holder reclaimed meanwhile (here: its entry replaced by another owner's) must not commit over the new owner.
  const foreign = { owner: 'other-host:1:abc', path: registry, pid: null, heartbeatAt: new Date().toISOString() };
  let committed = false;
  expect(() => updateRegistry(registry, (entries) => {
    const dir = path.join(lockRoot, fs.readdirSync(lockRoot).find((n) => !n.includes('.gone-')));
    fs.writeFileSync(path.join(dir, 'lock.json'), JSON.stringify(foreign));
    committed = true;
    return [...entries, { agent: 'late' }];
  })).toThrow('lost');
  expect(committed).toBe(true);
  expect(readRegistry(registry)).toEqual([{ agent: 'a' }]); // the lost holder's write never landed
  // …and the new owner's lock is still standing.
  const dirs = fs.readdirSync(lockRoot);
  expect(dirs).toHaveLength(1);
  expect(JSON.parse(fs.readFileSync(path.join(lockRoot, dirs[0], 'lock.json'), 'utf8')).owner).toBe(foreign.owner);
});
it('reports unknown, refuses bad usage and keeps help side effect free', () => {
  const collect = (options) => collectFreeScope({ ...options, repos: ['bad/repo'] });
  expect(cli(['--files=x.mjs', '--json'], { collect }).code).toBe(2);
  for (const args of [[], ['register', '--files=x.mjs'], ['--bogus'], ['--files=x.mjs', '--exclude-pr=bad'], ['register', '--agent=x', '--files=x.mjs', '--ttl-hours=0']]) expect(cli(args).code).toBe(2);
  expect(cli(['--help'], { collect: () => { throw new Error('must not collect'); } }).code).toBe(0);
  expect(fs.existsSync(registry)).toBe(false);
  const out = execFileSync(process.execPath, [path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../run.mjs'), 'free-scope', '--help'], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env, WE_FREE_SCOPE_GH_BIN: '/nonexistent-gh' } });
  expect(out).toContain('read(compute) → assess(compute)');
});
it('keeps which PR files are newly ADDED, so a new backlog card is never read as holding the folder', () => {
  const exec = () => JSON.stringify([{ number: 5, title: 'Card', url: 'u', files: [
    { path: 'backlog/x1-new.md', changeType: 'ADDED' }, { path: 'backlog/x2-old.md', changeType: 'MODIFIED' }] }]);
  const [p] = readOpenPrs({ repos: ['fixture/repo'], exec }).prs;
  expect(p.files).toEqual(['backlog/x1-new.md', 'backlog/x2-old.md']);
  expect(p.added).toEqual(['backlog/x1-new.md']);
});

const BASE = 'b'.repeat(40), HEAD = 'a'.repeat(40);
const prRow = (number = 1) => ({ number, title: 'Fixture', url: 'u', headRefOid: HEAD, files: [{ path: 'held.mjs' }] });
function hostFixture({ rows = [prRow()], base = BASE, paged = '', git } = {}) {
  const exec = vi.fn((args) => {
    if (args[0] === 'pr') return JSON.stringify(rows);
    if (args[1] === 'repos/fixture/repo/git/ref/heads/main') {
      if (base instanceof Error) throw base;
      return base;
    }
    if (paged instanceof Error) throw paged;
    return paged;
  });
  git ??= vi.fn((dir, args) => {
    expect(dir).toBe(root);
    if (args[0] === 'cat-file' && args[2] === `${BASE}^{commit}`) return '';
    throw new Error('fixture head unavailable');
  });
  const snapshot = collectFreeScope({ files: 'repo:held.mjs,repo:unheld.mjs', root, env, now, registryPath: registry,
    repos: ['fixture/repo'], exec, git, gitDirFor: () => root });
  return { snapshot, exec, git };
}
function expectUnknown(snapshot) {
  expect(snapshot.unreadable).toHaveLength(1);
  expect(snapshot.unreadable[0].repo).toBe('fixture/repo');
  expect(assessFreeScope(snapshot).files.map(({ state }) => state)).toEqual(['occupied', 'unknown']);
  expect(cli(['check', '--files=repo:unheld.mjs'], { collect: () => ({ ...snapshot, files: ['repo:unheld.mjs'] }) }).code).toBe(2);
}
it.each([new Error('HTTP 502'), new Error('deferred'), new Error('ETIMEDOUT'), '', 'bad', `${BASE}\n${HEAD}`, null])(
  'an unreadable, deferred or malformed host base id makes unheld files unknown, never free, and warns once: %s', (base) => {
    const warning = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const { snapshot, exec, git } = hostFixture({ base, rows: [prRow(), prRow(2)] });
    expectUnknown(snapshot);
    expect(git).not.toHaveBeenCalled();
    expect(exec.mock.calls.filter(([args]) => args[0] === 'api')).toEqual([
      [['api', 'repos/fixture/repo/git/ref/heads/main', '--jq', '.object.sha']],
    ]);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toMatch(/free-scope.*fixture\/repo.*base/i);
  });
it('one repo\'s unconfirmed base leaves another repo\'s git sets intact and the verdict not free', () => {
  const git = vi.fn((dir, args) => {
    expect(dir).toBe(path.join(root, 'good'));
    if (args[0] === 'merge-base') return BASE;
    return args[0] === 'diff' ? 'M\0exact.mjs\0' : '';
  });
  const result = readOpenPrs({ repos: ['fixture/bad', 'fixture/good'], git, gitDirFor: (repo) => path.join(root, repo.split('/')[1]),
    exec: (args) => {
      if (args[0] === 'pr') return JSON.stringify([prRow()]);
      if (args[1].includes('/bad/')) throw new Error('host base unavailable');
      return BASE;
    } });
  expect(result.unreadable).toEqual([{ repo: 'fixture/bad', error: expect.stringMatching(/base.*host base unavailable/) }]);
  expect(result.prs.map(({ source, files }) => [source, files])).toEqual([['github-list', ['held.mjs']], ['git', ['exact.mjs']]]);
  expect(assessFreeScope({ ...result, files: ['we:unheld.mjs'], agents: [], nowMs: now() }).status).toBe('unknown');
});
it.each([null, []])('without a git dir or usable head the host-list behaviour is unchanged: %s', (heads) => {
  const rows = heads === null ? [prRow()] : [{ ...prRow(), headRefOid: 'bad' }];
  const exec = vi.fn(() => JSON.stringify(rows));
  const git = vi.fn(() => { throw new Error('unexpected git'); });
  const result = readOpenPrs({ repos: ['fixture/repo'], exec, git, gitDirFor: () => heads === null ? null : root });
  expect(result.unreadable).toEqual([]);
  expect(result.prs[0].source).toBe('github-list');
  expect(exec).toHaveBeenCalledTimes(1);
  expect(git).not.toHaveBeenCalled();
});
const renameRows = [{ ...prRow(), files: [{ path: 'held.mjs', changeType: 'RENAMED' }] }];
const rename = JSON.stringify({ s: 'renamed', f: 'held.mjs', p: 'old.mjs' });
it('a rename keeps both paths held when there is no git set', () => {
  const { snapshot } = hostFixture({ rows: renameRows, paged: rename });
  expect(snapshot.unreadable).toEqual([]);
  expect(snapshot.prs[0]).toMatchObject({ source: 'github-api', files: ['held.mjs', 'old.mjs'] });
  expect(assessFreeScope({ ...snapshot, files: ['repo:old.mjs'] }).status).toBe('occupied');
});
it.each([
  ['a rename whose paged read fails makes unheld files unknown, never free', new Error('HTTP 502'), ['held.mjs']],
  ['a rename whose paged read hits the 3000 cap keeps holders and is unknown', Array.from({ length: 3000 }, (_, i) => JSON.stringify({ s: 'modified', f: `page/${i}` })).join('\n'), ['held.mjs', 'page/2999']],
  ['a renamed API row without its old path keeps holders and is unknown', JSON.stringify({ s: 'renamed', f: 'new.mjs' }), ['held.mjs', 'new.mjs']],
  ['a valid rename followed by a malformed one keeps both earlier paths held', `${rename}\n${JSON.stringify({ s: 'renamed', f: 'later.mjs' })}`, ['held.mjs', 'old.mjs', 'later.mjs']],
  ['a failed parse preserves paths accumulated before it', `${rename}\n{bad`, ['held.mjs', 'old.mjs']],
])('%s', (name, paged, held) => {
  const { snapshot } = hostFixture({ rows: renameRows, paged });
  expectUnknown(snapshot);
  for (const file of held) expect(assessFreeScope({ ...snapshot, files: [`repo:${file}`] }).status).toBe('occupied');
});
it('with baseSha and all objects present there is no fetch', () => {
  const git = vi.fn((dir, args) => args[0] === 'merge-base' ? BASE : '');
  expect(readNetFileSets({ dir: root, rows: [prRow()], git, baseSha: BASE }).get(1)).toMatchObject({ ok: true });
  expect(git.mock.calls.some(([, args]) => args[0] === 'fetch')).toBe(false);
  expect(git.mock.calls.find(([, args]) => args[0] === 'merge-base')[1]).toEqual(['merge-base', '--end-of-options', BASE, HEAD]);
});
it('with baseSha only missing objects are fetched', () => {
  let fetched = false;
  const git = vi.fn((dir, args) => {
    if (args[0] === 'cat-file' && !fetched && args[2] !== `${HEAD}^{commit}`) throw new Error('missing object');
    if (args[0] === 'fetch') fetched = true;
    return args[0] === 'merge-base' ? BASE : '';
  });
  const result = readNetFileSets({ dir: root, rows: [prRow(), { ...prRow(2), headRefOid: 'c'.repeat(40) }], git, baseSha: BASE });
  expect([...result.values()].every(({ ok }) => ok)).toBe(true);
  expect(git.mock.calls.filter(([, args]) => args[0] === 'fetch').map(([, args]) => args)).toEqual([
    ['fetch', '--quiet', '--no-write-fetch-head', '--no-tags', '--refmap=', '--end-of-options', 'origin', BASE, 'refs/pull/2/head'],
  ]);
});
it('without baseSha the reader runs the same git argv', () => {
  const git = vi.fn((dir, args) => args[0] === 'merge-base' ? BASE : '');
  readNetFileSets({ dir: root, rows: [prRow()], git });
  expect(git.mock.calls.map(([, args]) => args)).toEqual([
    ['cat-file', '-e', `${HEAD}^{commit}`],
    ['fetch', '--quiet', '--no-write-fetch-head', '--end-of-options', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
    ['merge-base', '--end-of-options', 'origin/main', HEAD],
    ['diff', '--no-ext-diff', '--no-renames', '--name-status', '-z', '--end-of-options', BASE, HEAD],
  ]);
});
