// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import * as childProcess from 'node:child_process';
import ts from 'typescript';
import allowlist from '../push-gate-allowlist.json';
import { findRawPushes } from '../lib/push-gate-lint.mjs';
import { salvageLane } from '../lib/lane-salvage.mjs';

// Mutable facades preserve real IO while allowing the failure-injection spies below.
vi.mock('node:fs', async original => ({ ...await original() }));
vi.mock('node:child_process', async original => ({ ...await original() }));

const CLI = 'scripts/lane-salvage-prune.mjs';
const moduleUrl = new URL('../lane-salvage-prune.mjs', import.meta.url);
const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);
const OLD = new Date('2026-11-20T00:00:00Z'), NOW = new Date('2026-12-10T00:00:00Z');
let scratch, api;
beforeEach(async () => {
  scratch = fs.mkdtempSync(join(tmpdir(), 'lsp-'));
  api = await import(moduleUrl.href);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(scratch, { recursive: true, force: true }); });
function snapshot(root) {
  const out = {};
  function visit(p, rel) {
    const s = fs.lstatSync(p);
    out[rel] = [s.size, s.isSymbolicLink() ? fs.readlinkSync(p) : s.isFile()
      ? createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'directory'];
    if (s.isDirectory()) for (const n of fs.readdirSync(p).sort()) visit(join(p, n), `${rel}/${n}`);
  }
  visit(root, ''); return out;
}
function age(p, date = OLD) {
  const s = fs.lstatSync(p);
  if (s.isDirectory()) for (const n of fs.readdirSync(p)) age(join(p, n), date);
  if (!s.isSymbolicLink()) fs.utimesSync(p, date, date);
}
function fixture() {
  const root = join(scratch, 'salvage'), repo = join(scratch, 'repo'), pending = join(scratch, 'pending');
  fs.mkdirSync(root); fs.mkdirSync(repo); fs.writeFileSync(pending, '');
  const rows = [], calls = [], advertised = [`${A}\trefs/heads/main`];
  const f = { root, repo, pending, rows, calls, advertised, absent: new Set(), unproven: new Set(),
    add(stamp = '20261120-000000', row = {}, files = { 'lane-7.uncommitted.patch': '', 'lane-7.unpushed.txt': '' }, pool = 'fixture-pool') {
      const dir = join(root, pool, stamp); fs.mkdirSync(dir, { recursive: true });
      for (const [name, content] of Object.entries(files)) fs.writeFileSync(join(dir, name), content);
      rows.push({ ts: OLD.toISOString(), outDir: dir, head: A, snapshots: [{ headSha: A, wipSha: null, worktree: null, aheadCount: 1 }], ...row });
      age(dir); return dir;
    },
    result(command, operands, options) {
      calls.push({ command, operands, options });
      if (command === 'ls-remote') return { status: 0, stdout: advertised.join('\n') + '\n' };
      if (command === 'cat-file') return { status: f.absent.has(operands[0].slice(0, 40)) ? 1 : 0, stdout: '' };
      return { status: f.unproven.has(operands[0]) ? 1 : 0, stdout: '' };
    },
    run(extra = [], overrides = {}) {
      fs.writeFileSync(join(root, 'index.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
      const before = snapshot(root);
      const result = api.run({ argv: [`--root=${root}`, `--repo=${repo}`, `--pending=${pending}`, ...extra], now: NOW, uid: fs.statSync(root).uid,
        hooks: { result: f.result, env: {}, stdout: () => {}, stderr: () => {}, ...overrides } });
      expect(snapshot(root)).toEqual(before); return result;
    },
  }; return f;
}
const bundle = (sha = A) => `# v2 git bundle\n${sha} refs/heads/salvage\n\nPACK`;
const entry = result => result.rows.find(r => r.kind === 'entry');
function kept(f, reason, extra = []) { const r = f.run(extra); expect(r.exit).toBe(0); expect(entry(r)).toMatchObject({ decision: 'keep', reason }); return r; }

it('T1/T2 plans five entries with evidence, block totals, complete rows and no changes', () => {
  const f = fixture(); const eligible = f.add('20261120-000000-e1', {}, { 'lane-7.bundle': bundle(), 'lane-7.uncommitted.patch': '', 'lane-7.unpushed.txt': 'commits' });
  f.add('20261128-000000-e2'); f.add('20261120-000000-e3', { head: B, snapshots: [] }); f.unproven.add(B);
  f.add('20261120-000000-e4'); fs.writeFileSync(f.pending, '20261120-000000-e4');
  f.add('20261120-000000-e5', {}, { 'lane-7.uncommitted.patch': 'dirty' });
  const log = join(scratch, 'audit.jsonl'), r = f.run([`--log=${log}`]);
  expect(r.exit).toBe(0); expect(r.rows.map(x => x.kind)).toEqual(['plan', ...Array(5).fill('entry'), 'summary']);
  expect(r.rows[0]).toMatchObject({ root: f.root, repo: f.repo, pending: [f.pending], advertisedRefs: 1, provingRefs: 1, entries: 5, indexRows: 5 });
  const entries = r.rows.filter(x => x.kind === 'entry');
  expect(entries.map(x => x.reason)).toEqual(['eligible', 'not-on-remote', 'named', 'uncommitted-payload', 'young']);
  const blocks = [eligible, ...fs.readdirSync(eligible).map(n => join(eligible, n))].reduce((sum, p) => sum + fs.lstatSync(p).blocks, 0);
  expect(entries[0]).toMatchObject({ decision: 'prune', kb: Math.ceil(blocks / 2), kbPartial: false, evidence: [{ sha: A, ref: 'refs/heads/main', refSha: A }] });
  const summary = r.rows.at(-1); expect(summary.prunable).toEqual({ count: 1, kb: entries[0].kb });
  for (const e of entries) expect(summary.byReason[e.reason]).toEqual({ count: 1, kb: e.kb });
  expect(summary.byPool).toEqual({ 'fixture-pool': { prunable: 1, kept: 4 } });
  expect(fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)).toEqual(r.rows);
  for (const row of r.rows) expect(row).toMatchObject({ v: 1, runId: expect.any(String), ts: NOW.toISOString() });
});

it.each([
  ['stamp', 'young'], ['mtime', 'young'], ['index-time', 'young'], ['invalid-stamp', 'bad-clock'], ['future', 'bad-clock'], ['invalid-date', 'bad-clock'],
])('T3 checks every age clock: %s', (clock, reason) => {
  const f = fixture(); const dir = f.add(clock === 'stamp' ? '20261127-000000' : clock === 'invalid-stamp' ? 'bad' : clock === 'invalid-date' ? '20260230-000000' : undefined);
  if (clock === 'mtime') fs.utimesSync(join(dir, 'lane-7.unpushed.txt'), new Date('2026-12-08Z'), new Date('2026-12-08Z'));
  if (clock === 'index-time') f.rows[0].ts = '2026-12-05T00:00:00Z';
  if (clock === 'future') f.rows[0].ts = '2026-12-11T00:00:00Z';
  kept(f, reason);
});
it('T3 caps the real tree walk and reports partial KB and an operator-visible young reason', () => {
  const f = fixture(), dir = f.add();
  for (let i = 0; i < 50001; i++) fs.writeFileSync(join(dir, `p${i}`), '');
  age(dir); expect(entry(kept(f, 'young')).kbPartial).toBe(true);
}, 120000);
it('T3 caps depth at 32', () => {
  const f = fixture(); let dir = f.add();
  for (let i = 0; i < 34; i++) { dir = join(dir, 'd'); fs.mkdirSync(dir); }
  age(join(f.root, 'fixture-pool')); expect(entry(kept(f, 'young')).kbPartial).toBe(true);
});
it.each(['head', 'bundle', 'snapshot', 'wip', 'stale-tracking'])('T4 keeps locally-only %s commits', source => {
  const f = fixture(), dir = f.add(); f.unproven.add(B);
  if (source === 'head' || source === 'stale-tracking') f.rows[0].head = B;
  if (source === 'bundle') { fs.writeFileSync(join(dir, 'lane-7.bundle'), bundle(B)); age(dir); }
  if (source === 'snapshot') f.rows[0].snapshots[0].headSha = B;
  if (source === 'wip') f.rows[0].snapshots[0].wipSha = B;
  kept(f, 'not-on-remote'); expect(f.calls[0].command).toBe('ls-remote');
});
it('T4 searches feature branches after main returns exit 1', () => {
  const f = fixture(); f.add(); f.advertised.push(`${B}\trefs/heads/feature-x`);
  const base = f.result;
  f.result = (cmd, args, opts) => cmd === 'merge-base' && args[1] === A ? { status: 1 } : base(cmd, args, opts);
  expect(entry(f.run()).evidence[0]).toEqual({ sha: A, ref: 'refs/heads/feature-x', refSha: B });
});
it.each(['missing-object', 'merge-error', 'signal', 'spawn-error', 'missing-tip', 'bad-snapshot', 'bad-wip', 'snapshots-object', 'snapshot-null'])('T4 fails closed on %s', fault => {
  const f = fixture(); f.add();
  if (fault === 'missing-object') f.absent.add(A);
  if (fault === 'missing-tip') { f.unproven.add(A); f.advertised.push(`${B}\trefs/heads/other`); f.absent.add(B); }
  if (fault === 'bad-snapshot') f.rows[0].snapshots[0].headSha = 'bad';
  if (fault === 'bad-wip') delete f.rows[0].snapshots[0].wipSha;
  if (fault === 'snapshots-object') f.rows[0].snapshots = {};
  if (fault === 'snapshot-null') f.rows[0].snapshots = [null];
  const base = f.result;
  if (['merge-error', 'signal', 'spawn-error'].includes(fault)) f.result = (cmd, args, opts) => cmd === 'merge-base'
    ? fault === 'merge-error' ? { status: 128 } : fault === 'signal' ? { status: null, signal: 'SIGTERM' } : { error: new Error('spawn') } : base(cmd, args, opts);
  kept(f, 'unknown');
});
it.each(['stamp', 'pool/stamp', 'head-prefix', 'bundle-full', 'wip-prefix'])('T5 checks both pending files and every SHA source: %s', name => {
  const f = fixture(), dir = f.add(); const second = join(scratch, 'pending-b');
  fs.writeFileSync(join(dir, 'lane-7.bundle'), bundle(B)); f.rows[0].snapshots[0].wipSha = C; age(dir);
  const names = { stamp: '20261120-000000', 'pool/stamp': 'fixture-pool/20261120-000000', 'head-prefix': A.slice(0, 10), 'bundle-full': B, 'wip-prefix': C.slice(0, 10) };
  fs.writeFileSync(second, names[name].toUpperCase()); kept(f, 'named', [`--pending=${second}`]);
});
it.each(['--unknown=x', '--pool=absent', '--pool=../repo', '--pending=absent'])('T6 refuses bad usage %s before git or log creation', flag => {
  const f = fixture(); f.add(); const log = join(scratch, 'log'); expect(f.run([flag, `--log=${log}`]).exit).toBe(2); expect(f.calls).toHaveLength(0); expect(fs.existsSync(log)).toBe(false);
});
it.each(['root', 'repo', 'pending'])('T6 requires --%s', missing => {
  const f = fixture(); const args = { root: f.root, repo: f.repo, pending: f.pending }; delete args[missing];
  expect(api.run({ argv: Object.entries(args).map(([k, v]) => `--${k}=${v}`), now: NOW, uid: 0, hooks: { stdout() {}, stderr() {} } }).exit).toBe(2);
});
it('T6 never creates a missing root', () => { const f = fixture(), root = join(scratch, 'absent'); expect(f.run([`--root=${root}`]).exit).toBe(2); expect(fs.existsSync(root)).toBe(false); });
it('T6 fails closed on an unreadable pending file', () => {
  const f = fixture(); f.add(); const read = fs.readSync;
  vi.spyOn(fs, 'readSync').mockImplementation((fd, ...args) => { if (fs.fstatSync(fd).ino === fs.statSync(f.pending).ino) throw new Error('unreadable'); return read(fd, ...args); });
  expect(f.run().exit).toBe(1);
});
it('T6 refuses a pending-file short read', () => {
  const f = fixture(); f.add(); fs.writeFileSync(f.pending, 'blocked'); const read = fs.readSync;
  vi.spyOn(fs, 'readSync').mockImplementation((fd, ...args) => fs.fstatSync(fd).ino === fs.statSync(f.pending).ino ? 0 : read(fd, ...args));
  expect(f.run().exit).toBe(1);
});
it.each(['patch', 'copy', 'card', 'litter-dir', 'empty-dir', 'bundle-dir', 'text-dir', 'row-listed', 'symlink', ...['litter', 'nestedRepos'].flatMap(k => [`row-${k}`, `snapshot-${k}`, `bad-${k}`])])('T7 top-level payload allowlist refuses %s', kind => {
  const f = fixture(), dir = f.add(); f.rows[0].artifacts = ['listed'];
  if (kind === 'patch') fs.writeFileSync(join(dir, 'lane-7.uncommitted.patch'), 'edits');
  if (kind === 'copy' || kind === 'row-listed') fs.writeFileSync(join(dir, kind === 'copy' ? 'untracked' : 'listed'), 'card');
  if (['card', 'litter-dir', 'empty-dir', 'bundle-dir', 'text-dir'].includes(kind)) {
    const name = { card: 'backlog', 'litter-dir': 'lane-7.wt-litter', 'empty-dir': 'empty', 'bundle-dir': 'lane-7.bundle', 'text-dir': 'lane-8.unpushed.txt' }[kind];
    fs.mkdirSync(join(dir, name)); if (kind === 'card' || kind === 'litter-dir') fs.writeFileSync(join(dir, name, 'x.md'), 'card');
  }
  if (kind === 'symlink') fs.symlinkSync('lane-7.unpushed.txt', join(dir, 'lane-7.bundle'));
  for (const key of ['litter', 'nestedRepos']) {
    if (kind === `row-${key}`) f.rows[0][key] = [{ rel: 'listed', dest: dir }];
    if (kind === `snapshot-${key}`) f.rows[0].snapshots[0][key] = ['listed'];
    if (kind === `bad-${key}`) f.rows[0][key] = null;
  }
  age(dir); kept(f, kind === 'symlink' ? 'internal-symlink' : 'uncommitted-payload');
});
it.each(['no-row', 'other-root', 'no-commit', 'ambiguous'])('T8 handles index matching: %s', kind => {
  const f = fixture(); f.add();
  if (kind === 'no-row') f.rows.length = 0;
  if (kind === 'other-root') f.rows[0].outDir = join(scratch, 'other-root', 'fixture-pool', '20261120-000000');
  if (kind === 'no-commit') { delete f.rows[0].head; delete f.rows[0].snapshots; }
  if (kind === 'ambiguous') f.rows.push({ ...f.rows[0] });
  kept(f, { 'no-row': 'no-index-row', 'other-root': 'no-index-row', 'no-commit': 'no-commit', ambiguous: 'ambiguous-row' }[kind]);
});
it.each(['malformed', 'noncanonical', 'missing', 'scalar'])('T8 rejects %s index before log creation', fault => {
  const f = fixture(); f.add(); const read = fs.readSync, index = join(f.root, 'index.jsonl'), log = join(scratch, 'log');
  const texts = { malformed: '{', noncanonical: '{"x":1.0}\n', scalar: 'null\n' };
  const original = f.result;
  // Change input before validation, rather than asking the production code to bypass a check.
  const write = fs.writeFileSync;
  vi.spyOn(fs, 'writeFileSync').mockImplementation((p, ...args) => { if (p === index) { if (fault !== 'missing') return write(p, texts[fault]); return; } return write(p, ...args); });
  const r = f.run([`--log=${log}`]); expect(r.exit).toBe(1); expect(fs.existsSync(log)).toBe(false); expect(f.calls).toHaveLength(0);
});
it('T8 accepts blank lines and right whitespace', () => {
  const f = fixture(); f.add(); const write = fs.writeFileSync;
  vi.spyOn(fs, 'writeFileSync').mockImplementation((p, data, ...args) => write(p, p === join(f.root, 'index.jsonl') ? `\n${data.trimEnd()}  \n\n` : data, ...args));
  expect(entry(f.run()).decision).toBe('prune');
});
it.each(['entry-link', 'pool-link', 'legacy', 'owner'])('T9 refuses unsafe containment: %s', kind => {
  const f = fixture(), outside = join(scratch, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(join(outside, 'card'), 'save'); const before = snapshot(outside);
  if (kind === 'entry-link') { fs.mkdirSync(join(f.root, 'fixture-pool')); fs.symlinkSync(outside, join(f.root, 'fixture-pool', '20261120-000000')); }
  if (kind === 'pool-link') fs.symlinkSync(outside, join(f.root, 'fixture-pool'));
  if (kind === 'legacy') fs.mkdirSync(join(f.root, '20261120-000000'));
  if (kind === 'owner') { f.add(); const stat = fs.lstatSync; vi.spyOn(fs, 'lstatSync').mockImplementation((p, ...args) => { const s = stat(p, ...args); if (String(p).includes('fixture-pool')) Object.defineProperty(s, 'uid', { value: s.uid + 1 }); return s; }); }
  kept(f, kind.includes('link') ? 'symlink' : kind === 'owner' ? 'not-owned' : 'unsupported-layout'); expect(snapshot(outside)).toEqual(before);
});
it('T10 refuses failed or malformed live advertisement with no entry rows or log', () => {
  const f = fixture(); f.add(); const log = join(scratch, 'log');
  const r = f.run([`--log=${log}`], { result: () => ({ status: 128, stderr: 'remote unavailable' }) });
  expect(r.exit).toBe(1); expect(r.rows.filter(r => r.kind === 'entry')).toHaveLength(0); expect(fs.existsSync(log)).toBe(false);
  expect(f.run([], { result: () => ({ status: 0, stdout: 'broken' }) }).exit).toBe(1);
});

const invalidBundles = [
  ['bundle-bad-signature', '# v4 git bundle\n'], ['bundle-bad-signature', '# v2 git bundle extra\n'],
  ...['a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), 'z'.repeat(40)].flatMap(sha => [['bundle-bad-line', `# v2 git bundle\n${sha} refs/heads/x\n`], ['bundle-bad-line', `# v2 git bundle\n-${sha} prerequisite\n`]]),
  ['bundle-bad-byte', `# v2 git bundle\n${A} refs/heads/x\0\n`], ['bundle-bad-byte', '# v2 git bundle\r\n'],
  ['bundle-bad-line', `# v2 git bundle\n${String.fromCharCode(64)}object-format=sha1\n`],
  ['bundle-bad-line', `# v3 git bundle\n${A} refs/heads/x\n${String.fromCharCode(64)}filter=blob:none\n`],
  ['bundle-unknown-capability', `# v3 git bundle\n${String.fromCharCode(64)}unknown=x\n`],
  ['bundle-unknown-object-format', `# v3 git bundle\n${String.fromCharCode(64)}object-format=sha256\n`],
  ...['HEAD', 'refs/heads/a..b', 'refs/heads/x/', 'refs/heads/x.lock', ''].map(ref => ['bundle-bad-refname', `# v2 git bundle\n${A} ${ref}\n`]),
  ['bundle-bad-line', `# v2 git bundle\n${A}refs/heads/x\n`], ['bundle-no-heads', '# v2 git bundle\n'],
];
it.each(invalidBundles)('T21 rejects %s and keeps the entry unknown (%#)', (reason, text) => {
  const f = fixture(), dir = f.add(undefined, {}, { 'lane-7.bundle': text + '\n' });
  expect(api.parseBundleHeader(join(dir, 'lane-7.bundle'))).toEqual({ ok: false, reason });
  expect(entry(kept(f, 'unknown')).detail).toBe(reason);
});
it.each([['bundle-header-oversized', Buffer.alloc(65537, 120)], ['bundle-header-truncated', Buffer.from('')], ['bundle-header-truncated', Buffer.from('# v2 git bundle\n')], ['bundle-non-utf8', Buffer.concat([Buffer.from(`# v2 git bundle\n${A} refs/heads/`), Buffer.from([255, 10, 10])])]])('T21 rejects bounded byte input: %s (%#)', (reason, bytes) => {
  const file = join(scratch, 'header'); fs.writeFileSync(file, bytes); expect(api.parseBundleHeader(file)).toEqual({ ok: false, reason });
});
it.each(['symlink', 'directory'])('T21 parser refuses %s without following it', kind => {
  const file = join(scratch, 'bundle'), target = join(scratch, 'target'); fs.writeFileSync(target, bundle());
  if (kind === 'symlink') fs.symlinkSync(target, file); else fs.mkdirSync(file);
  expect(api.parseBundleHeader(file)).toEqual({ ok: false, reason: 'bundle-not-regular' });
});
it.each([2, 3])('T21 accepts v%i headers with prerequisites and de-duplicated heads, ignoring pack bytes', version => {
  const file = join(scratch, 'bundle'); fs.writeFileSync(file, Buffer.concat([Buffer.from(`# v${version} git bundle\n${version === 3 ? String.fromCharCode(64) + 'object-format=sha1\n' : ''}-${C} prerequisite\n${A} refs/heads/a\n${B} refs/heads/b\n${A} refs/heads/c\n\n`), Buffer.from([255])]));
  expect(api.parseBundleHeader(file)).toEqual({ ok: true, heads: [A, B], prerequisites: [C] });
});
it('T22/T27/T28 captures hardened options at all three literal call sites and caches proofs', () => {
  const f = fixture(); f.add(); f.add('20261120-000001'); f.advertised.push(`${A}\trefs/heads/duplicate`, `${B}\trefs/pull/1/head`, `${C}\trefs/tags/tag`);
  const r = f.run([], { env: { GIT_ALLOW_PROTOCOL: 'file:git', GIT_PROXY_COMMAND: 'unsafe', GIT_DIR: 'unsafe' } });
  expect(api.ALLOWED_PROTOCOLS).toBe('file:http:https:ssh'); expect(api.ALLOWED_PROTOCOLS.split(':')).not.toContain('git');
  expect(f.calls.map(c => c.command)).toEqual(['ls-remote', 'cat-file', 'cat-file', 'merge-base']);
  for (const { options } of f.calls) {
    expect(options).toMatchObject({ cwd: f.repo, timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    expect(options.env).toMatchObject({ GIT_ALLOW_PROTOCOL: api.ALLOWED_PROTOCOLS, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_GRAFT_FILE: '/dev/null' });
    expect(options.env.GIT_PROXY_COMMAND).toBeUndefined(); expect(options.env.GIT_DIR).toBeUndefined();
  }
  expect(r.rows[0]).toMatchObject({ advertisedRefs: 4, provingRefs: 2 }); expect(r.rows.at(-1)).toMatchObject({ skippedRefs: 0, gitCalls: 4 });
  expect(f.calls.some(c => c.command === 'bundle')).toBe(false);
});
it('T27 ignores pull/tag proof, counts skipped heads once and accepts a >1MiB advertisement', () => {
  const f = fixture(); f.add(); f.unproven.add(A);
  f.advertised.push(...Array.from({ length: 24000 }, (_, i) => `${B}\trefs/pull/${i}/head`));
  kept(f, 'not-on-remote'); expect(f.calls[0].options.maxBuffer).toBe(67108864);
  f.advertised.push(`${B}\trefs/heads/absent`, `${B}\trefs/heads/duplicate`); f.absent.add(B);
  expect(kept(f, 'unknown').rows.at(-1).skippedRefs).toBe(1);
});
it.each([['--apply'], ['--apply', '--log=unused'], ['--unknown=x', '--apply']])('T24 refuses apply before any filesystem or git operation: %j', args => {
  const f = fixture(); f.add(); const result = vi.fn(); const r = f.run(args, { result });
  expect(r.exit).toBe(2); expect(r.message).toContain('plan-only; deletion is LANE-SALVAGE-PRUNE-DELETE'); expect(result).not.toHaveBeenCalled();
});
it('T24 refuses apply alone before argument requirements', () => { expect(api.run({ argv: ['--apply'], now: NOW, uid: 0, hooks: { stderr() {} } })).toMatchObject({ exit: 2, message: expect.stringContaining('plan-only') }); });
it.each(['index', 'entry', 'inside-new', 'symlink', 'pending', 'hardlink'])('T26 guards log paths before creation: %s', kind => {
  const f = fixture(), dir = f.add(); let log = join(scratch, 'log');
  if (kind === 'index') log = join(f.root, 'index.jsonl');
  if (kind === 'entry') log = join(dir, 'lane-7.uncommitted.patch');
  if (kind === 'inside-new') log = join(dir, 'new');
  if (kind === 'pending') log = f.pending;
  if (kind === 'symlink') fs.symlinkSync(dir, log);
  if (kind === 'hardlink') fs.linkSync(join(dir, 'lane-7.uncommitted.patch'), log);
  expect(f.run([`--log=${log}`]).exit).toBe(2); expect(f.calls).toHaveLength(0);
});
it('T26 rejects existing non-audit rows without appending', () => {
  const f = fixture(); f.add(); const log = join(scratch, 'log'); const text = JSON.stringify(f.rows[0]) + '\n'; fs.writeFileSync(log, text);
  expect(f.run([`--log=${log}`]).exit).toBe(1); expect(fs.readFileSync(log, 'utf8')).toBe(text);
});
it.each([0, 1])('T26 rechecks the open log descriptor before every write (failure after %i rows)', after => {
  const f = fixture(); f.add(); const log = join(scratch, 'log'); fs.writeFileSync(log, ''); const stat = fs.fstatSync; let checks = 0;
  vi.spyOn(fs, 'fstatSync').mockImplementation((fd, ...args) => { const s = stat(fd, ...args); if (s.ino === fs.statSync(log).ino && ++checks > after) Object.defineProperty(s, 'nlink', { value: 2 }); return s; });
  expect(f.run([`--log=${log}`]).exit).toBe(after ? 1 : 2);
  expect(fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)).toHaveLength(after);
});
it.each(['tree', 'trash-link', 'run-link'])('T18 reports pending recovery and never follows leftover links: %s', kind => {
  const f = fixture(); f.add(); const outside = join(scratch, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(join(outside, 'card'), 'save');
  const trash = join(f.root, '.prune-trash');
  if (kind === 'trash-link') fs.symlinkSync(outside, trash);
  else { fs.mkdirSync(trash); if (kind === 'run-link') fs.symlinkSync(outside, join(trash, 'run')); else fs.mkdirSync(join(trash, 'run', 'fixture-pool', '20261120-000000'), { recursive: true }); }
  const before = snapshot(outside); const r = f.run(); expect(r.exit).toBe(1); expect(r.rows.some(x => x.action === 'pending-recovery')).toBe(true); expect(snapshot(outside)).toEqual(before);
});
it.each(['absent', 'null', 'null-bundle', 'bad-bundle', 'bad-head'])('T29 distinguishes no-commit from unknown: %s', kind => {
  const f = fixture(), dir = f.add(undefined, { snapshots: [] });
  if (kind === 'absent') delete f.rows[0].head; else f.rows[0].head = kind === 'bad-head' ? 'bad' : null;
  if (['null-bundle', 'bad-bundle', 'bad-head'].includes(kind)) { fs.writeFileSync(join(dir, 'lane-7.bundle'), kind === 'bad-bundle' ? 'bad' : bundle()); age(dir); }
  const e = entry(f.run()); expect(e.reason).toBe(['absent', 'null'].includes(kind) ? 'no-commit' : kind === 'null-bundle' ? 'eligible' : 'unknown');
});
it('T29 uses UTC stamps at the retention boundary under a non-UTC timezone', () => {
  const f = fixture(); f.add('20261125-230000'); const oldTZ = process.env.TZ; process.env.TZ = 'America/New_York';
  try { expect(entry(f.run()).decision).toBe('prune'); } finally { if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ; }
});
it('T29 keeps vanished entries unknown without crashing', () => {
  const f = fixture(), dir = f.add(); const base = f.result;
  fs.writeFileSync(join(f.root, 'index.jsonl'), JSON.stringify(f.rows[0]) + '\n');
  // External expiry happens after V enumerates entries, at the remote-read seam.
  const r = api.run({ argv: [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`], now: NOW, uid: fs.statSync(f.root).uid,
    hooks: { env: {}, stdout() {}, stderr() {}, result: (cmd, args, opts) => { if (cmd === 'ls-remote') fs.rmSync(dir, { recursive: true }); return base(cmd, args, opts); } } });
  expect(r.exit).toBe(0); expect(entry(r)).toMatchObject({ decision: 'keep', reason: 'unknown', detail: 'vanished' });
});

function gitFixture(f) {
  const env = { PATH: process.env.PATH, HOME: scratch, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: OLD.toISOString(), GIT_COMMITTER_DATE: OLD.toISOString() };
  const git = (...args) => execFileSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], { cwd: f.repo, env, encoding: 'utf8', timeout: 10000, maxBuffer: 67108864 });
  git('init', '-b', 'main'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', ['fixture', 'invalid'].join(String.fromCharCode(64)));
  git('commit', '--allow-empty', '-m', 'base'); const base = git('rev-parse', 'HEAD').trim(); git('update-ref', 'refs/remotes/origin/main', base);
  fs.writeFileSync(join(f.repo, 'content'), 'unpushed'); git('add', 'content'); git('commit', '-m', 'local');
  const head = git('rev-parse', 'HEAD').trim();
  return { git, env, base, head };
}
it.each(['plain', 'worktree', 'dirty', 'litter', 'nested', 'directory'])('T15 classifies the unmodified real producer output: %s', kind => {
  const f = fixture(), g = gitFixture(f);
  if (kind === 'worktree') { fs.mkdirSync(join(f.repo, '.claude', 'worktrees'), { recursive: true }); g.git('worktree', 'add', '-b', 'fixture-child', join(f.repo, '.claude', 'worktrees', 'child')); }
  if (kind === 'dirty') fs.writeFileSync(join(f.repo, 'content'), 'dirty');
  if (kind === 'litter') { const p = join(f.repo, '.claude', 'worktrees', 'loose'); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(join(p, 'card'), 'untracked'); }
  if (kind === 'nested') { fs.mkdirSync(join(f.repo, 'nested')); g.git('-C', join(f.repo, 'nested'), 'init'); }
  const execute = childProcess.execFileSync;
  vi.spyOn(childProcess, 'execFileSync').mockImplementation((command, args, options) => execute(command, args, { ...options, env: { ...options?.env, ...g.env } }));
  const row = salvageLane({ dir: f.repo, lane: 7, pool: 'fixture-pool', branchRef: 'origin/main', salvageRoot: f.root, now: OLD });
  f.rows.push(row); if (kind === 'directory') fs.mkdirSync(join(row.outDir, 'extra')); age(row.outDir);
  expect(row.stamp).toBe('20261120-000000'); expect(row.snapshots[0]).toMatchObject({ headSha: g.head, wipSha: kind === 'dirty' || kind === 'nested' ? expect.any(String) : null, aheadCount: 1 });
  expect(fs.readdirSync(row.outDir)).toEqual(expect.arrayContaining(['lane-7.bundle', 'lane-7.uncommitted.patch', 'lane-7.unpushed.txt']));
  if (kind === 'worktree') expect(fs.readdirSync(row.outDir)).toContain('lane-7.wt-child.uncommitted.patch');
  f.advertised.splice(0, Infinity, `${g.head}\trefs/heads/main`);
  const e = entry(f.run()); expect(e.reason).toBe(['plain', 'worktree'].includes(kind) ? 'eligible' : 'uncommitted-payload');
});
it.each([2, 3])('T21 parses a real v%i bundle without spawning a parser subprocess', version => {
  const f = fixture(), g = gitFixture(f), file = join(scratch, 'actual.bundle'); g.git('bundle', 'create', `--version=${version}`, file, 'refs/heads/main');
  expect(fs.readFileSync(file).subarray(0, 65536).toString('utf8')).toContain(`\n${g.head} refs/heads/main\n`);
  const spy = vi.spyOn(childProcess, 'spawnSync'); expect(api.parseBundleHeader(file)).toEqual({ ok: true, heads: [g.head], prerequisites: [] }); expect(spy).not.toHaveBeenCalled();
});
it('T22 refuses git transport before core.gitProxy can execute', () => {
  const f = fixture(), g = gitFixture(f), marker = join(scratch, 'proxy-ran'); f.add();
  g.git('remote', 'add', 'origin', 'git://127.0.0.1:1/x.git'); g.git('config', 'core.gitProxy', `touch '${marker}'`);
  expect(f.run([], { result: undefined, env: g.env }).exit).toBe(1); expect(fs.existsSync(marker)).toBe(false);
});
it('T28 ignores replacement refs that would fake ancestry', () => {
  const f = fixture(), g = gitFixture(f); f.add(undefined, { head: g.head, snapshots: [] });
  const replacement = g.git('commit-tree', g.git('rev-parse', 'HEAD^{tree}').trim(), '-p', g.head, '-m', 'fake remote parent').trim();
  g.git('replace', g.base, replacement);
  expect(spawnSync('git', ['merge-base', '--is-ancestor', g.head, g.base], { cwd: f.repo, env: g.env, timeout: 10000 }).status).toBe(0);
  const execute = childProcess.spawnSync;
  const r = f.run([], { env: g.env, result: (cmd, args, opts) => cmd === 'ls-remote' ? { status: 0, stdout: `${g.base}\trefs/heads/main\n` }
    : execute('git', ['-c', 'core.commitGraph=false', cmd, cmd === 'cat-file' ? '-e' : '--is-ancestor', ...args], opts) });
  expect(entry(r).reason).toBe('not-on-remote');
});

it('T25/T16/T22 pins the read-only module imports, append-only opener and exactly three git commands', async () => {
  const source = (await import(moduleUrl.href + '?raw')).default;
  const fixtureRoot = join(scratch, 'scan'); fs.mkdirSync(join(fixtureRoot, 'scripts'), { recursive: true }); fs.writeFileSync(join(fixtureRoot, CLI), source);
  // This checks the imported module's source in a private fixture, not a repository scan.
  {
    const file = CLI;
    const text = fs.readFileSync(join(fixtureRoot, file), 'utf8');
    for (const [a, b] of [['rename', 'Sync'], ['rm', 'Sync'], ['rmdir', 'Sync'], ['unlink', 'Sync'], ['mkdir', 'Sync'], ['mkdtemp', 'Sync'], ['chmod', 'Sync'], ['fchmod', 'Sync'], ['lchmod', 'Sync'], ['chown', 'Sync'], ['copyFile', 'Sync'], ['cp', 'Sync'], ['truncate', 'Sync'], ['ftruncate', 'Sync'], ['symlink', 'Sync'], ['link', 'Sync'], ['utimes', 'Sync'], ['writeFile', 'Sync'], ['appendFile', 'Sync'], ['createWrite', 'Stream'], ['updateSalvage', 'Index'], ['withFile', 'Lock'], ['refreshSalvage', 'Index'], ['trash', 'Path'], ['remove', 'Tree'], ['clean', 'Empty'], ['prepare', 'Rename']]) expect(text).not.toContain(a + b);
    expect(text).not.toMatch(/fs\.promises/);
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS); const imports = {};
    function visit(n) {
      if (ts.isImportDeclaration(n) && ['node:fs', 'node:child_process'].includes(n.moduleSpecifier.text)) imports[n.moduleSpecifier.text] = n.importClause.namedBindings.elements.map(x => x.name.text).sort();
      if (ts.isCallExpression(n) && n.expression.getText(tree) === 'openSync') expect(['constants.O_RDONLY | constants.O_NOFOLLOW', "'a'"]).toContain(n.arguments[1].getText(tree));
      ts.forEachChild(n, visit);
    } visit(tree);
    expect(imports).toEqual({ 'node:fs': ['closeSync', 'constants', 'fstatSync', 'fsyncSync', 'lstatSync', 'openSync', 'readSync', 'readdirSync', 'realpathSync', 'writeSync'].sort(), 'node:child_process': ['spawnSync'] });
    const pins = allowlist.entries[CLI]; expect(pins.status).not.toBe('pending-migration'); expect(pins.sites).toBe(3);
    expect(pins.commands).toEqual([['ls-remote', '--upload-pack=git-upload-pack'], ['cat-file', '-e'], ['merge-base', '--is-ancestor']]);
    expect(findRawPushes(text, file, pins.commands)).toHaveLength(3);
    expect(text).toContain('core.commitGraph=false');
  }
});
