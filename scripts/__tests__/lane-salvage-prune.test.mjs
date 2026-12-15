import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import * as index from '../lib/salvage-index.mjs';
import { salvageLane } from '../lib/lane-salvage.mjs';
import { withFileLock } from '../lib/atomic-json-file.mjs';

const DAY = 86400000, NOW = Date.parse('2026-11-21T00:00:00Z'), OLD = new Date(NOW - 20 * DAY);
const uid = process.getuid();
const scratch = [], children = [];
afterEach(async () => {
  vi.restoreAllMocks(); syncBuiltinESMExports();
  for (const c of children.splice(0)) { if (c.exitCode === null) { c.kill(); await new Promise(r => c.once('exit', r)); } }
  for (const p of scratch.splice(0)) { const writable = q => { const s = fs.lstatSync(q); if (s.isDirectory() && !s.isSymbolicLink()) { fs.chmodSync(q, s.mode | 0o700); for (const n of fs.readdirSync(q)) writable(join(q, n)); } }; writable(p); fs.rmSync(p, { recursive: true, force: true }); }
});
function fixture() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'lsp-')); scratch.push(dir);
  const root = join(dir, 'salvage'), repo = join(dir, 'repo'), remote = join(dir, 'remote.git'), pending = join(dir, 'pending.md'), log = join(dir, 'audit.jsonl');
  fs.mkdirSync(root); fs.mkdirSync(repo); fs.mkdirSync(join(dir, 'home'));
  const env = { PATH: process.env.PATH, TMPDIR: dir, HOME: join(dir, 'home'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: ['fixture', 'example.test'].join('@'), GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: ['fixture', 'example.test'].join('@'), GIT_AUTHOR_DATE: OLD.toISOString(), GIT_COMMITTER_DATE: OLD.toISOString() };
  const git = (args, cwd = repo) => execFileSync('git', args, { cwd, env, encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(['init', '-q', '-b', 'main']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'core.hooksPath', '/dev/null']);
  fs.writeFileSync(join(repo, 'a'), 'base'); git(['add', '.']); git(['commit', '-qm', 'base']);
  const head = git(['rev-parse', 'HEAD']);
  // A scratch bare remote shares only this fixture's objects; no fetch/push or host remote is used.
  git(['init', '-q', '--bare', '-b', 'main', remote]); fs.writeFileSync(join(remote, 'objects', 'info', 'alternates'), `${join(repo, '.git', 'objects')}\n`);
  git(['update-ref', 'refs/heads/main', head], remote); git(['symbolic-ref', 'HEAD', 'refs/heads/unborn'], remote); git(['remote', 'add', 'origin', remote]); git(['update-ref', 'refs/remotes/origin/main', head]);
  fs.writeFileSync(pending, ''); index.updateSalvageIndex(root, () => []);
  const f = { dir, root, repo, remote, pending, log, env, git, head };
  f.local = () => { fs.appendFileSync(join(repo, 'a'), 'local'); git(['commit', '-qam', 'local']); return git(['rev-parse', 'HEAD']); };
  f.add = (suffix = 'a', options = {}) => {
    const stamp = options.stamp ?? `20261101-000000-${suffix}`, entry = `pool/${stamp}`, outDir = join(root, entry);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(join(outDir, 'lane-3.uncommitted.patch'), options.patch ?? ''); fs.writeFileSync(join(outDir, 'lane-3.unpushed.txt'), 'saved log');
    const row = { outDir, ts: OLD.toISOString(), head, snapshots: [{ headSha: head, wipSha: null, worktree: null, aheadCount: 1 }], patches: [join(outDir, 'lane-3.uncommitted.patch')], bundle: null, ...options.row };
    index.updateSalvageIndex(root, rows => [...rows, row]); age(outDir);
    return { entry, outDir, row };
  };
  f.run = async (options = {}) => {
    const { run } = await import('../lane-salvage-prune.mjs');
    const rows = [], argv = options.argv ?? [`--root=${root}`, `--repo=${repo}`, `--pending=${pending}`, `--log=${log}`, ...(options.apply ? ['--apply'] : [])];
    const result = await run({ argv, now: () => NOW, uid, cwd: dir, env, stdout: text => rows.push(JSON.parse(text)), hooks: options.hooks,
      spawnSync: (program, args, opts) => {
        // Adapt existing command fault cases to the explicit subprocess port;
        // retain all production hardening options when executing fixture Git.
        expect(program).toBe('git'); expect(opts.cwd).toBe(repo);
        let offset = 0; while (args[offset] === '-c') offset += 2;
        const command = args.slice(offset);
        return options.hooks?.git ? options.hooks.git(command, opts) : realGit(f, args, opts);
      }, ...options.ports });
    return { ...result, rows: options.readLog !== false && fs.existsSync(log) && fs.statSync(log).isFile() ? parse(log) : rows };
  };
  return f;
}
function realGit(f, args, options) {
  try { return { status: 0, stdout: execFileSync('git', args, { ...options, env: { ...f.env, ...options.env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { status: e.status, signal: e.signal, error: e.status == null ? e : undefined, stdout: String(e.stdout ?? '') }; }
}
function age(p, time = OLD) { const s = fs.lstatSync(p); if (s.isDirectory()) for (const n of fs.readdirSync(p)) age(join(p, n), time); if (s.isSymbolicLink()) fs.lutimesSync(p, time, time); else fs.utimesSync(p, time, time); }
function parse(p) { return fs.readFileSync(p, 'utf8').split('\n').filter(l => l.trim()).map(JSON.parse); }
function tree(p) { return fs.readdirSync(p).sort().flatMap(n => { const q = join(p, n), s = fs.lstatSync(q); return [[q, s.size, s.isFile() ? createHash('sha256').update(fs.readFileSync(q)).digest('hex') : null], ...(s.isDirectory() ? tree(q) : [])]; }); }
function decision(r, e) { return r.rows.find(row => row.kind === 'entry' && row.entry === e.entry); }
async function keep(f, e, reason, options = {}) { const r = await f.run(options); expect(decision(r, e)?.reason).toBe(reason); expect(fs.existsSync(e.outDir)).toBe(true); return r; }
function bundle(f, e, sha) { const p = join(e.outDir, 'lane-3.bundle'); f.git(['update-ref', 'refs/salvage/test', sha]); f.git(['bundle', 'create', p, 'refs/salvage/test']); age(e.outDir); return p; }
function childAppend(f, row) {
  const attempting = join(f.dir, 'attempting'), appended = join(f.dir, 'appended');
  const c = spawn(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import {appendSalvageIndex} from ${JSON.stringify(new URL('../lib/lane-salvage.mjs', String(import.meta.url)).href)}; fs.writeFileSync(process.argv[2], ''); appendSalvageIndex(process.argv[1], JSON.parse(process.argv[4])); fs.writeFileSync(process.argv[3], '');`, f.root, attempting, appended, JSON.stringify(row)], { cwd: f.dir, env: f.env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c); let stderr = ''; c.stderr.on('data', b => { stderr += b; });
  const done = new Promise((resolve, reject) => { c.on('error', reject); c.on('exit', code => code === 0 ? resolve() : reject(new Error(`child ${code}: ${stderr}`))); });
  const until = Date.now() + 5000; let seen = null;
  while (Date.now() < until) { if (fs.existsSync(appended)) break; if (fs.existsSync(attempting)) { seen ??= Date.now(); if (Date.now() - seen >= 300) break; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
  expect(fs.existsSync(attempting)).toBe(true);
  return done;
}
function crash(f, e, { published = false, indexed = true, intent = true } = {}) {
  const runId = 'previous', dest = join(f.root, '.prune-trash', runId, e.entry); fs.mkdirSync(dirname(dest), { recursive: true }); fs.renameSync(e.outDir, dest);
  if (!indexed) index.updateSalvageIndex(f.root, rows => rows.filter(row => row.outDir !== e.outDir));
  const rows = [...(intent ? ['intent'] : []), 'trashed', ...(published ? ['published'] : [])].map(kind => ({ v: 1, runId, ts: OLD.toISOString(), kind, entry: e.entry, kb: 1, evidence: [{ sha: f.head, ref: 'refs/heads/main', refSha: f.head }] }));
  fs.writeFileSync(f.log, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); return dest;
}

describe('lane-salvage prune contract', () => {
  it('T1 dry run prints a reason per entry and preserves the complete tree', async () => {
    const f = fixture(), e = f.add(), before = tree(f.root); const r = await f.run({ argv: [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`] });
    expect(r.exit).toBe(0); expect(decision(r, e)).toMatchObject({ decision: 'prune', reason: 'eligible' }); expect(tree(f.root)).toEqual(before);
  });
  it('T2 apply removes exactly the eligible entry and preserves canonical retained rows', async () => {
    const f = fixture(), a = f.add('eligible'), b = f.add('young', { stamp: '20261109-000000-young' }), local = f.local(), c = f.add('local', { row: { head: local, snapshots: [] } }), d = f.add('named'), e = f.add('patch', { patch: 'dirty' });
    bundle(f, a, f.head); fs.writeFileSync(f.pending, d.entry); const before = parse(join(f.root, 'index.jsonl')); const lines = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8').trim().split('\n');
    const kb = p => { const s = fs.lstatSync(p); return s.blocks + (s.isDirectory() ? fs.readdirSync(p).reduce((n, x) => n + kb(join(p, x)), 0) : 0); }; const size = Math.ceil(kb(a.outDir) / 2);
    const r = await f.run({ apply: true }); expect(r.exit).toBe(0); expect(fs.existsSync(a.outDir)).toBe(false);
    expect(parse(join(f.root, 'index.jsonl'))).toEqual(before.slice(1)); expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8').trim().split('\n')).toEqual(lines.slice(1));
    for (const [entry, reason] of [[b, 'young'], [c, 'not-on-remote'], [d, 'named'], [e, 'uncommitted-payload']]) expect(decision(r, entry)?.reason).toBe(reason);
    expect(r.rows.map(x => x.kind)).toEqual(['plan', ...Array(5).fill('entry'), 'intent', 'trashed', 'published', 'removed', 'summary']);
    expect(r.rows[0]).toMatchObject({ root: f.root, repo: f.repo, pending: [f.pending], apply: true, advertisedRefs: 1, indexRows: 5, entries: 5 });
    for (const row of r.rows) expect(row).toMatchObject({ v: 1, runId: expect.any(String), ts: expect.any(String) });
    expect(decision(r, a)).toMatchObject({ kb: size, kbPartial: false, evidence: [{ sha: f.head, ref: 'refs/heads/main', refSha: f.head }] });
    const summary = r.rows.at(-1); expect(summary).toMatchObject({ prunable: { count: 1, kb: size }, deleted: { count: 1, kb: size }, exit: 0 });
    for (const reason of ['eligible', 'young', 'not-on-remote', 'named', 'uncommitted-payload']) expect(summary.byReason[reason]).toEqual({ count: 1, kb: r.rows.find(x => x.kind === 'entry' && x.reason === reason).kb });
  });
  it.each(['stamp', 'mtime', 'ts', 'depth', 'paths'])('T3 young clock or bounded walk: %s', async kind => {
    const f = fixture(), e = f.add('a', kind === 'stamp' ? { stamp: '20261108-000000' } : kind === 'ts' ? { row: { ts: new Date(NOW - 5 * DAY).toISOString() } } : {});
    if (kind === 'mtime') fs.utimesSync(join(e.outDir, 'lane-3.unpushed.txt'), new Date(NOW - 2 * DAY), new Date(NOW - 2 * DAY));
    if (kind === 'depth') { fs.mkdirSync(join(e.outDir, ...Array(33).fill('d')), { recursive: true }); age(e.outDir); }
    if (kind === 'paths') { const original = fs.readdirSync.bind(fs); vi.spyOn(fs, 'readdirSync').mockImplementation((p, ...rest) => p === e.outDir ? Array(50001).fill('lane-3.unpushed.txt') : original(p, ...rest)); }
    const r = await keep(f, e, 'young'); if (['depth', 'paths'].includes(kind)) expect(decision(r, e).kbPartial).toBe(true);
  });
  it.each(['stamp', 'future', 'invalid-date'])('T3 bad clock: %s', async kind => {
    const f = fixture(), e = f.add('a', kind === 'stamp' ? { stamp: 'not-a-stamp' } : kind === 'invalid-date' ? { stamp: '20260230-000000' } : { row: { ts: new Date(NOW + DAY).toISOString() } }); await keep(f, e, 'bad-clock');
  });
  it.each(['head', 'stale', 'bundle', 'snapshot', 'wip'])('T4 unadvertised commit stays: %s', async kind => {
    const f = fixture(), local = f.local(), e = f.add('a', { row: kind === 'bundle' ? {} : kind === 'snapshot' ? { snapshots: [{ headSha: local, wipSha: null }] } : kind === 'wip' ? { snapshots: [{ headSha: f.head, wipSha: local }] } : { head: local, snapshots: [] } });
    if (kind === 'bundle') bundle(f, e, local); if (kind === 'stale') { f.git(['update-ref', 'refs/heads/gone', local], f.remote); f.git(['update-ref', 'refs/remotes/origin/gone', local]); f.git(['update-ref', '-d', 'refs/heads/gone'], f.remote); }
    await keep(f, e, 'not-on-remote');
  });
  it('T4 main exit 1 continues to a feature ref', async () => { const f = fixture(), local = f.local(), e = f.add('a', { row: { head: local, snapshots: [] } }); f.git(['update-ref', 'refs/heads/feature-x', local], f.remote); const r = await f.run({ apply: true }); expect(r.exit).toBe(0); expect(decision(r, e).evidence[0].ref).toBe('refs/heads/feature-x'); });
  it.each(['missing', 'bundle', 'merge-error', 'signal', 'skipped', 'snapshot', 'snapshots', 'wip', 'head'])('T4 unknown evidence stays: %s', async kind => {
    const f = fixture(), e = f.add(); const hooks = {};
    if (kind === 'bundle') { fs.writeFileSync(join(e.outDir, 'bad.bundle'), 'truncated'); age(e.outDir); }
    if (['missing', 'snapshot', 'snapshots', 'wip', 'head'].includes(kind)) index.updateSalvageIndex(f.root, rows => rows.map(row => ({ ...row, ...(kind === 'missing' ? { head: 'f'.repeat(40) } : kind === 'snapshot' ? { snapshots: [{ headSha: 'bad', wipSha: null }] } : kind === 'snapshots' ? { snapshots: {} } : kind === 'wip' ? { snapshots: [{ headSha: f.head, wipSha: 0 }] } : { head: 'bad' }) })));
    if (kind === 'skipped') { const local = f.local(); index.updateSalvageIndex(f.root, rows => rows.map(row => ({ ...row, head: local, snapshots: [] }))); hooks.git = (args, opts) => args[0] === 'ls-remote' ? { status: 0, stdout: `${f.head}\trefs/heads/main\n${'f'.repeat(40)}\trefs/heads/absent\n` } : realGit(f, args, opts); }
    if (['merge-error', 'signal'].includes(kind)) hooks.git = (args, opts) => args[0] === 'merge-base' ? { status: kind === 'signal' ? null : 128, signal: kind === 'signal' ? 'SIGTERM' : null } : realGit(f, args, opts);
    await keep(f, e, 'unknown', { hooks });
  });
  it.each(['stamp', 'prefix', 'bundle', 'wip', 'entry'])('T5 pending matches all SHA sources in every file: %s', async kind => {
    const f = fixture(), extra = join(f.dir, 'pending-b'), e = f.add(), local = f.local(); let name = kind === 'stamp' ? basename(e.outDir) : kind === 'entry' ? e.entry : f.head.slice(0, 10);
    if (kind === 'bundle') { bundle(f, e, local); name = local; } if (kind === 'wip') { index.updateSalvageIndex(f.root, rows => rows.map(row => ({ ...row, snapshots: [{ headSha: f.head, wipSha: local }] }))); name = local.slice(0, 10); }
    fs.writeFileSync(extra, name.toUpperCase()); await keep(f, e, 'named', { argv: [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`, `--pending=${extra}`, `--log=${f.log}`, '--apply'] });
  });
  it.each([
    { phase: 'after planning', reference: 'stamp' },
    { phase: 'after planning', reference: 'sha' },
    { phase: 'between batches', reference: 'stamp' },
    { phase: 'between batches', reference: 'sha' },
    { phase: 'within a batch', reference: 'stamp' },
    { phase: 'within a batch', reference: 'sha' },
  ])('T5 pending reference added $phase preserves entry ($reference)', async ({ phase, reference }) => {
    const f = fixture(), first = phase === 'after planning' ? null : f.add('a');
    const sha = f.local(); f.git(['update-ref', 'refs/heads/main', sha], f.remote);
    const e = f.add('b', { row: { head: sha, snapshots: [{ headSha: sha, wipSha: null }] } });
    const extra = join(f.dir, 'pending-b'); fs.writeFileSync(extra, ''); let batches = 0;
    const name = reference === 'stamp' ? basename(e.outDir) : sha;
    const protect = () => fs.writeFileSync(extra, name.toUpperCase());
    const r = await f.run({
      argv: [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`, `--pending=${extra}`, `--log=${f.log}`, '--apply'],
      ports: { monotonic: () => 0 },
      hooks: {
        ...(phase === 'between batches' ? { batchLimit: 1 } : {}),
        afterPlan: () => { if (phase === 'after planning') protect(); },
        beforeRecheck: ({ entry }) => { if (phase === 'within a batch' && entry === e.entry) protect(); },
        afterBatch: () => { batches++; if (phase === 'between batches' && batches === 1) protect(); },
      },
    });
    expect(r.exit).toBe(0); expect(fs.existsSync(e.outDir)).toBe(true);
    expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]);
    expect(decision(r, e)).toMatchObject({ decision: 'prune', reason: 'eligible' });
    expect(r.rows.some(row => row.kind === 'deferred' && row.entry === e.entry && row.reason === 'changed')).toBe(true);
    expect(r.rows.some(row => row.entry === e.entry && ['intent', 'trashed', 'published', 'removed'].includes(row.kind))).toBe(false);
    if (first) expect(fs.existsSync(first.outDir)).toBe(false);
    expect(batches).toBe(phase === 'between batches' ? 2 : 1);
  });
  it.each(['missing', 'unreadable', 'non-regular', 'oversized'])('T5 pending input becomes %s after planning and refuses apply', async failure => {
    const f = fixture(), e = f.add(), extra = join(f.dir, 'pending-b'); fs.writeFileSync(extra, '');
    const before = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8'), open = fs.openSync.bind(fs);
    const r = await f.run({
      argv: [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`, `--pending=${extra}`, `--log=${f.log}`, '--apply'],
      hooks: { afterPlan: () => {
        if (failure === 'missing') fs.unlinkSync(extra);
        if (failure === 'unreadable') vi.spyOn(fs, 'openSync').mockImplementation((p, ...rest) => { if (p === extra) throw Object.assign(new Error('pending unreadable'), { code: 'EACCES' }); return open(p, ...rest); });
        if (failure === 'non-regular') { fs.unlinkSync(extra); fs.mkdirSync(extra); }
        if (failure === 'oversized') fs.truncateSync(extra, 64 * 1024 * 1024 + 1);
      } },
    });
    expect(r.exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true);
    expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(before);
    expect(r.rows.some(row => ['intent', 'trashed', 'published', 'removed'].includes(row.kind))).toBe(false);
    expect(r.rows.some(row => row.kind === 'error' && row.message.includes('pending-read-failed'))).toBe(true);
  });
  it('T5 pending read failure within a batch restores earlier trash and preserves every row', async () => {
    const f = fixture(), a = f.add('a'), b = f.add('b'), before = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8');
    const open = fs.openSync.bind(fs);
    const r = await f.run({ apply: true, ports: { monotonic: () => 0 }, hooks: { beforeRecheck: ({ entry }) => {
      if (entry !== b.entry) return;
      expect(fs.existsSync(a.outDir)).toBe(false);
      vi.spyOn(fs, 'openSync').mockImplementation((p, ...rest) => { if (p === f.pending) throw Object.assign(new Error('pending unreadable'), { code: 'EACCES' }); return open(p, ...rest); });
    } } });
    expect(r.exit).toBe(1); expect(fs.existsSync(a.outDir)).toBe(true); expect(fs.existsSync(b.outDir)).toBe(true);
    expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(before);
    expect(r.rows.some(row => row.kind === 'restored' && row.entry === a.entry)).toBe(true);
    expect(r.rows.some(row => ['published', 'removed'].includes(row.kind))).toBe(false);
    expect(r.rows.some(row => row.kind === 'error' && row.message.includes('pending-read-failed'))).toBe(true);
  });
  it('T5 pending read failure between batches preserves remaining entries and published audit rows', async () => {
    const f = fixture(), a = f.add('a'), b = f.add('b'); let batches = 0;
    const r = await f.run({ apply: true, hooks: { batchLimit: 1, afterBatch: () => { if (++batches === 1) fs.unlinkSync(f.pending); } } });
    expect(r.exit).toBe(1); expect(fs.existsSync(a.outDir)).toBe(false); expect(fs.existsSync(b.outDir)).toBe(true);
    expect(parse(join(f.root, 'index.jsonl'))).toEqual([b.row]);
    for (const kind of ['intent', 'trashed', 'published', 'removed']) expect(r.rows.some(row => row.entry === a.entry && row.kind === kind)).toBe(true);
    expect(r.rows.some(row => row.entry === b.entry && ['intent', 'trashed', 'published', 'removed'].includes(row.kind))).toBe(false);
    expect(r.rows.some(row => row.kind === 'error' && row.message.includes('pending-read-failed'))).toBe(true);
  });
  it.each(['pending', 'root', 'repo', 'missing-pending', 'missing-root', 'apply-log', 'unknown'])('T6 usage refuses %s', async kind => {
    const f = fixture(), e = f.add(); let argv = [`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`];
    if (['pending', 'root', 'repo'].includes(kind)) argv = argv.filter(x => !x.startsWith(`--${kind}=`)); if (kind === 'missing-pending') argv[2] += '-missing'; if (kind === 'missing-root') argv[0] += '-missing'; if (kind === 'apply-log') argv.push('--apply'); if (kind === 'unknown') argv.push('--wat');
    expect((await f.run({ argv })).exit).toBe(2); expect(fs.existsSync(e.outDir)).toBe(true); expect(fs.existsSync(`${f.root}-missing`)).toBe(false);
  });
  it.skipIf(uid === 0)('T6 unreadable pending file refuses before mutation (uid 0 cannot enforce mode 000)', async () => { const f = fixture(), e = f.add(); fs.chmodSync(f.pending, 0); try { expect((await f.run({ apply: true })).exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true); } finally { fs.chmodSync(f.pending, 0o600); } });
  it.each(['patch', 'untracked', 'card', 'symlink'])('T7 preserves payload: %s', async kind => {
    const f = fixture(), e = f.add('a', { patch: kind === 'patch' ? 'dirty' : '' });
    if (kind === 'untracked') fs.writeFileSync(join(e.outDir, 'copy'), 'untracked'); if (kind === 'card') { fs.mkdirSync(join(e.outDir, 'backlog')); fs.writeFileSync(join(e.outDir, 'backlog', 'x.md'), 'card'); } if (kind === 'symlink') fs.symlinkSync('lane-3.unpushed.txt', join(e.outDir, 'link')); age(e.outDir);
    await keep(f, e, kind === 'symlink' ? 'internal-symlink' : 'uncommitted-payload');
  });
  it.each([
    { field: 'patches', phase: 'plan' },
    { field: 'bundle', phase: 'plan' },
    { field: 'patches', phase: 'recheck' },
    { field: 'bundle', phase: 'recheck' },
  ])('T7 preserves index-referenced nonproducer payload in $field at $phase', async ({ field, phase }) => {
    const f = fixture(), e = f.add(), notes = join(e.outDir, 'notes.txt');
    const contents = 'uncommitted notes that must survive apply\n'; let indexed;
    const referencePayload = () => {
      fs.writeFileSync(notes, contents);
      index.updateSalvageIndex(f.root, rows => rows.map(row => ({
        ...row, [field]: field === 'patches' ? [...row.patches, notes] : notes,
      })));
      age(e.outDir); indexed = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8');
    };
    if (phase === 'plan') referencePayload();
    const r = await f.run({ apply: true, hooks: phase === 'recheck' ? { afterPlan: referencePayload } : {} });
    expect(r.exit).toBe(0); expect(fs.existsSync(notes)).toBe(true);
    expect(fs.readFileSync(notes, 'utf8')).toBe(contents);
    expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(indexed);
    expect(r.rows.some(row => ['intent', 'trashed', 'published', 'removed'].includes(row.kind))).toBe(false);
    if (phase === 'plan') expect(decision(r, e)).toMatchObject({ decision: 'keep', reason: 'uncommitted-payload' });
    else expect(r.rows.some(row => row.kind === 'deferred' && row.entry === e.entry && row.reason === 'changed')).toBe(true);
  });
  it.each(['absent-row', 'other-root', 'no-commit', 'duplicate'])('T8 index keeps %s', async kind => {
    const f = fixture(), e = f.add(); index.updateSalvageIndex(f.root, rows => kind === 'absent-row' ? [] : kind === 'other-root' ? [{ ...rows[0], outDir: join(f.dir, 'other', e.entry) }] : kind === 'no-commit' ? [{ outDir: e.outDir, ts: OLD.toISOString(), snapshots: [] }] : [...rows, rows[0]]);
    await keep(f, e, ['duplicate', 'other-root'].includes(kind) ? 'ambiguous-row' : kind === 'no-commit' ? 'no-commit' : 'no-index-row');
  });
  it.each(['json', 'canonical', 'missing'])('T8 strict index failure: %s', async kind => { const f = fixture(), e = f.add(), p = join(f.root, 'index.jsonl'); if (kind === 'missing') fs.unlinkSync(p); else fs.appendFileSync(p, kind === 'json' ? '{bad\n' : '{"n":1.0}\n'); expect((await f.run({ apply: true })).exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true); expect(fs.existsSync(join(f.root, '.prune-trash'))).toBe(false); });
  it('T8 accepts whitespace and retains rows semantically in order', async () => { const f = fixture(), a = f.add(), b = f.add('b', { patch: 'keep' }); fs.writeFileSync(join(f.root, 'index.jsonl'), fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8').replace(/\n$/, '  \n\n  \n')); const r = await f.run({ apply: true }); expect(r.exit).toBe(0); expect(fs.existsSync(a.outDir)).toBe(false); expect(parse(join(f.root, 'index.jsonl'))).toEqual([b.row]); });
  it.each(['entry', 'pool', 'legacy', 'owner'])('T9 containment refuses %s', async kind => { const f = fixture(), e = f.add(); const outside = join(f.dir, 'outside'); if (kind === 'entry' || kind === 'pool') { const source = kind === 'entry' ? e.outDir : dirname(e.outDir); fs.renameSync(source, outside); fs.symlinkSync(outside, source); } if (kind === 'legacy') { fs.renameSync(e.outDir, join(f.root, basename(e.outDir))); e.entry = basename(e.outDir); e.outDir = join(f.root, e.entry); } const r = await f.run({ ports: kind === 'owner' ? { uid: uid + 1 } : {} }); expect(decision(r, e)?.reason).toBe(kind === 'legacy' ? 'unsupported-layout' : kind === 'owner' ? 'not-owned' : 'symlink'); if (fs.existsSync(outside)) expect(fs.readdirSync(outside).length).toBeGreaterThan(0); });
  it('T10 failed or malformed live remote prevents all mutation', async () => { const f = fixture(); f.add(); const before = tree(f.root); for (const answer of [{ status: 128 }, { status: 0, stdout: 'malformed' }]) { const r = await f.run({ apply: true, hooks: { git: (args, opts) => args[0] === 'ls-remote' ? answer : realGit(f, args, opts) } }); expect(r.exit).toBe(1); expect(tree(f.root)).toEqual(before); } });
  it('T11 contended index lock times out and never creates trash', async () => { const f = fixture(), e = f.add(), before = fs.readFileSync(join(f.root, 'index.jsonl')); const marker = join(f.dir, 'held'); const c = spawn(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import {withFileLock} from ${JSON.stringify(new URL('../lib/atomic-json-file.mjs', String(import.meta.url)).href)}; withFileLock(process.argv[1], () => { fs.writeFileSync(process.argv[2], ''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 7000); });`, join(f.root, 'index.jsonl.lock'), marker], { cwd: f.dir, env: f.env, stdio: 'pipe' }); children.push(c); const deadline = Date.now() + 5000; while (!fs.existsSync(marker) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); expect(fs.existsSync(marker)).toBe(true); const r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(r.rows.some(x => x.kind === 'error' && x.stage === 'lock')).toBe(true); expect(fs.existsSync(e.outDir)).toBe(true); expect(fs.existsSync(join(f.root, '.prune-trash'))).toBe(false); expect(fs.readFileSync(join(f.root, 'index.jsonl'))).toEqual(before); }, 20000);
  it('T12a detects an uncoordinated append between the writer read and callback read', async () => { const f = fixture(), e = f.add(), row = { note: 'concurrent' }; const r = await f.run({ apply: true, hooks: { beforeRawRead: () => fs.appendFileSync(join(f.root, 'index.jsonl'), `${JSON.stringify(row)}\n`) } }); expect(r.exit).toBe(1); expect(r.rows.some(x => x.message?.includes('index-changed'))).toBe(true); expect(fs.existsSync(e.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toContainEqual(row); });
  it('T12b producer append during a rewrite survives publication', async () => { const f = fixture(), e = f.add(), row = { note: 'child' }; let done; const r = await f.run({ apply: true, hooks: { beforeBatchReturn: () => { done = childAppend(f, row); } } }); await done; expect(r.exit).toBe(0); expect(fs.existsSync(e.outDir)).toBe(false); expect(parse(join(f.root, 'index.jsonl'))).toEqual([row]); });
  it('T12c append just before lock is retained byte-identically', async () => { const f = fixture(); f.add(); const row = { note: 'before' }; const r = await f.run({ apply: true, hooks: { afterPlan: () => index.updateSalvageIndex(f.root, rows => [...rows, row]) } }); expect(r.exit).toBe(0); expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(`${JSON.stringify(row)}\n`); });
  it.each(['changed', 'vanished', 'recheck-timeout'])('T13 rechecks under lock: %s', async reason => { const f = fixture(), e = f.add(); let elapsed = 0; const r = await f.run({ apply: true, ports: { monotonic: () => elapsed }, hooks: { afterPlan: () => { if (reason === 'changed') fs.writeFileSync(join(e.outDir, 'new'), 'new'); if (reason === 'vanished') fs.rmSync(e.outDir, { recursive: true }); }, beforeRecheck: () => { if (reason === 'recheck-timeout') elapsed += 2001; } } }); expect(r.rows.some(x => x.kind === 'deferred' && x.reason === reason)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]); });
  it('T14 E10 chmod retry removes an eligible read-only directory and bundle', async () => { const f = fixture(), e = f.add(); const p = bundle(f, e, f.head); fs.chmodSync(p, 0o444); fs.chmodSync(e.outDir, 0o555); const r = await f.run({ apply: true }); expect(r.exit, JSON.stringify(r.rows)).toBe(0); expect(fs.existsSync(e.outDir)).toBe(false); });
  it.each([false, true])('T15 real producer fixture, dirty=%s', async dirty => { const f = fixture(); f.local(); if (dirty) fs.appendFileSync(join(f.repo, 'a'), 'dirty'); const row = salvageLane({ dir: f.repo, lane: 3, pool: 'pool', branchRef: 'origin/main', salvageRoot: f.root, now: OLD }); f.git(['update-ref', 'refs/heads/main', row.head], f.remote); age(row.outDir); const e = { outDir: row.outDir, entry: `pool/${row.stamp}` }; expect(fs.readdirSync(e.outDir).sort()).toEqual(['lane-3.bundle', 'lane-3.uncommitted.patch', 'lane-3.unpushed.txt']); expect(row.snapshots[0]).toMatchObject({ worktree: null, aheadCount: 1, wipSha: dirty ? expect.any(String) : null }); const r = await f.run({ apply: true }); expect(decision(r, e).reason).toBe(dirty ? 'uncommitted-payload' : 'eligible'); expect(fs.existsSync(e.outDir)).toBe(dirty); });
  it('T16 never invokes age-only refresh and keeps old unadvertised commits', async () => { const f = fixture(), local = f.local(), e = f.add('a', { row: { head: local, snapshots: [] } }), spy = vi.spyOn(index, 'refreshSalvageIndex').mockImplementation(() => ({})); await keep(f, e, 'not-on-remote'); await keep(f, e, 'not-on-remote', { apply: true }); expect(spy).not.toHaveBeenCalled(); expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]); });
  it.each([false, true])('T17 strict parsing after planning / after a published batch=%s', async second => { const f = fixture(), a = f.add(), b = f.add('b'); const corrupt = () => fs.appendFileSync(join(f.root, 'index.jsonl'), '{bad\n'); const r = await f.run({ apply: true, hooks: { batchLimit: 1, ...(second ? { afterBatch: corrupt } : { afterPlan: corrupt }) } }); expect(r.exit).toBe(1); expect(fs.existsSync(a.outDir)).toBe(!second); expect(fs.existsSync(b.outDir)).toBe(true); if (second) for (const kind of ['intent', 'trashed', 'published', 'removed']) expect(r.rows.some(x => x.kind === kind && x.entry === a.entry)).toBe(true); });
  it('T18a failed second trash rename keeps it while first publishes', async () => { const f = fixture(), a = f.add(), b = f.add('b'), original = fs.renameSync.bind(fs); vi.spyOn(fs, 'renameSync').mockImplementation((src, dst) => { if (src === b.outDir) throw new Error('rename fault'); return original(src, dst); }); const r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(fs.existsSync(a.outDir)).toBe(false); expect(fs.existsSync(b.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([b.row]); expect(r.rows.some(x => x.reason === 'rename-failed')).toBe(true); });
  it('T18b failed index publication restores every renamed entry', async () => {
    const f = fixture(), e = f.add(), before = fs.readFileSync(join(f.root, 'index.jsonl'));
    // Patch the native binding before importing the writer in a fresh process.
    const source = `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; import {spawnSync} from 'node:child_process';
      const original=fs.renameSync; fs.renameSync=(src,dst)=>{if(dst===process.argv[1]+'/index.jsonl') throw new Error('publication fault'); return original(src,dst);}; syncBuiltinESMExports();
      const {run}=await import(${JSON.stringify(new URL('../lane-salvage-prune.mjs', String(import.meta.url)).href)});
      const result=await run({argv:JSON.parse(process.argv[2]),now:()=>${NOW},uid:${uid},cwd:process.argv[3]}); process.stdout.write(String(result.exit));`;
    const exit = execFileSync(process.execPath, ['--input-type=module', '-e', source, f.root, JSON.stringify([`--root=${f.root}`, `--repo=${f.repo}`, `--pending=${f.pending}`, `--log=${f.log}`, '--apply']), f.dir], { cwd: f.dir, env: f.env, encoding: 'utf8', timeout: 9000, maxBuffer: 1024 * 1024 });
    const rows = parse(f.log); expect(exit).toBe('1'); expect(fs.existsSync(e.outDir)).toBe(true); expect(fs.readFileSync(join(f.root, 'index.jsonl'))).toEqual(before);
    expect(rows.some(x => x.kind === 'restored')).toBe(true); expect(rows.some(x => x.message?.includes('publish-failed'))).toBe(true);
  });
  it('T18c removal failure is recovered on the next apply', async () => { const f = fixture(), e = f.add(), original = fs.unlinkSync.bind(fs); const spy = vi.spyOn(fs, 'unlinkSync').mockImplementation(p => { if (String(p).includes('.prune-trash') && String(p).endsWith('.patch')) throw new Error('remove fault'); return original(p); }); const r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(r.rows.some(x => x.message?.includes('trash-remove-failed'))).toBe(true); spy.mockRestore(); const next = await f.run({ apply: true }); expect(next.exit).toBe(0); expect(next.rows.some(x => x.kind === 'reconcile' && x.entry === e.entry && x.action === 'removed')).toBe(true); });
  it('T18d intent write failure never renames', async () => { const f = fixture(), e = f.add(), original = fs.writeSync.bind(fs); vi.spyOn(fs, 'writeSync').mockImplementation((fd, text, ...rest) => { if (typeof text === 'string' && text.includes('"kind":"intent"')) throw new Error('intent fault'); return original(fd, text, ...rest); }); const r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]); });
  it.each(['restore', 'remove', 'unpublished', 'no-intent', 'both', 'dry'])('T18e/k/l/m crash reconcile: %s', async kind => { const f = fixture(), e = f.add(), dest = crash(f, e, { indexed: !['remove', 'unpublished'].includes(kind), published: kind === 'remove', intent: kind !== 'no-intent' }); if (kind === 'both') fs.mkdirSync(e.outDir); const r = await f.run({ apply: kind !== 'dry' }); const action = kind === 'restore' ? 'restored' : kind === 'remove' ? 'removed' : kind === 'dry' ? 'pending-recovery' : 'recovery-ambiguous'; expect(r.rows.some(x => x.kind === 'reconcile' && x.action === action)).toBe(true); expect(r.exit).toBe(['restore', 'remove'].includes(kind) ? 0 : 1); expect(fs.existsSync(dest)).toBe(!['restore', 'remove'].includes(kind)); });
  it.each(['corrupt-index', 'missing-index', 'bad-log'])('T18f/g/h validation precedes recovery: %s', async kind => { const f = fixture(), e = f.add(), dest = crash(f, e); if (kind === 'corrupt-index') fs.appendFileSync(join(f.root, 'index.jsonl'), '{bad\n'); if (kind === 'missing-index') fs.unlinkSync(join(f.root, 'index.jsonl')); if (kind === 'bad-log') { fs.unlinkSync(f.log); fs.mkdirSync(f.log); } const opened = vi.spyOn(fs, 'openSync'); expect((await f.run({ apply: true })).exit).toBe(1); if (kind === 'bad-log') expect(opened.mock.calls.some(([p]) => p === join(f.root, 'index.jsonl'))).toBe(false); expect(fs.existsSync(dest)).toBe(true); expect(fs.existsSync(e.outDir)).toBe(false); });
  it.each(['.prune-trash', 'previous', 'pool'])('T18i rejects symlinked recovery ancestor: %s', async level => { const f = fixture(), e = f.add(); crash(f, e); const parts = ['.prune-trash', 'previous', 'pool'], p = join(f.root, ...parts.slice(0, parts.indexOf(level) + 1)), outside = join(f.dir, 'outside'); fs.renameSync(p, outside); fs.symlinkSync(outside, p); const before = tree(outside), n = parse(f.log).length, r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(tree(outside)).toEqual(before); expect(r.rows.slice(n).map(x => x.kind)).toEqual(['plan', 'reconcile', 'error']); });
  it('T18j restore failure preserves trash and a later run restores', async () => { const f = fixture(), e = f.add(), dest = crash(f, e), original = fs.renameSync.bind(fs); const spy = vi.spyOn(fs, 'renameSync').mockImplementation((src, dst) => { if (dst === e.outDir) throw new Error('restore fault'); return original(src, dst); }); expect((await f.run({ apply: true })).exit).toBe(1); expect(fs.existsSync(dest)).toBe(true); spy.mockRestore(); expect((await f.run({ apply: true })).exit).toBe(0); });
  it.each(['empty', 'before-rename', 'after-publish'])('T18n/o rejects unsafe trash at point of action: %s', async stage => { const f = fixture(), e = f.add(), outside = join(f.dir, 'outside'); fs.mkdirSync(outside); let moved; const swap = ({ runId }) => { const p = join(f.root, '.prune-trash', runId); if (fs.existsSync(p)) { moved = join(f.dir, 'moved'); fs.renameSync(p, moved); } fs.mkdirSync(dirname(p), { recursive: true }); fs.symlinkSync(outside, p); }; if (stage === 'empty') fs.symlinkSync(outside, join(f.root, '.prune-trash')); const r = await f.run({ apply: true, hooks: stage === 'before-rename' ? { beforeTrash: swap } : stage === 'after-publish' ? { afterPublish: swap } : {} }); expect(r.exit).toBe(1); expect(fs.readdirSync(outside)).toEqual([]); expect(r.rows.some(x => x.reason === 'trash-unsafe' || x.message?.includes('trash-unsafe'))).toBe(true); if (stage !== 'after-publish') { expect(fs.existsSync(e.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]); } else expect(fs.existsSync(join(moved, e.entry))).toBe(true); });
  it('T20 between-batch gap admits the waiting producer and bounds git timeouts', async () => { const f = fixture(); f.add(); f.add('b'); let done, batches = 0; const row = { note: 'gap' }; const r = await f.run({ apply: true, hooks: { batchLimit: 1, beforeBatchReturn: () => { if (!done) done = childAppend(f, row); }, afterBatch: async () => { batches++; if (batches === 1) { expect(fs.existsSync(join(f.dir, 'appended'))).toBe(true); await done; } }, git: (args, opts) => { expect(opts.timeout).toBeGreaterThan(0); expect(opts.timeout).toBeLessThanOrEqual(5000); return realGit(f, args, opts); } } }); expect(r.exit).toBe(0); expect(batches).toBe(2); expect(parse(join(f.root, 'index.jsonl'))).toEqual([row]); });
  it('T20 producer lock timeout throws while its bundle survives as no-index-row', async () => {
    const f = fixture(); f.local(); const marker = join(f.dir, 'result.json');
    withFileLock(join(f.root, 'index.jsonl.lock'), () => {
      execFileSync(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import {salvageLane} from ${JSON.stringify(new URL('../lib/lane-salvage.mjs', String(import.meta.url)).href)}; let result; try { salvageLane({dir:process.argv[1],salvageRoot:process.argv[2],lane:3,pool:'pool',branchRef:'origin/main',now:new Date(process.argv[4]),indexAppendTimeoutMs:300}); result={returned:true}; } catch(e) { result={error:e.message}; } fs.writeFileSync(process.argv[3], JSON.stringify(result));`, f.repo, f.root, marker, OLD.toISOString()], { cwd: f.dir, env: f.env, timeout: 9000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    });
    expect(JSON.parse(fs.readFileSync(marker, 'utf8')).error).toMatch(/timed out waiting/);
    const e = { entry: 'pool/20261101-000000', outDir: join(f.root, 'pool', '20261101-000000') };
    expect(fs.existsSync(join(e.outDir, 'lane-3.bundle'))).toBe(true); age(e.outDir);
    // Rule 3(b) can now prove this rowless bundle, but its head is still local-only.
    expect(JSON.parse(fs.readFileSync(marker, 'utf8')).error).toContain(e.outDir);
    await keep(f, e, 'not-on-remote', { apply: true });
  }, 15000);
  it('T15 producer worktree artifact variants qualify without changing the producer row', async () => {
    const f = fixture(); f.local();
    f.git(['worktree', 'add', '-q', '-b', 'worktree-side', join(f.repo, '.claude', 'worktrees', 'side'), 'HEAD']);
    const row = salvageLane({ dir: f.repo, lane: 3, pool: 'pool', branchRef: 'origin/main', salvageRoot: f.root, now: OLD });
    f.git(['update-ref', 'refs/heads/main', row.head], f.remote); age(row.outDir);
    expect(fs.readdirSync(row.outDir).sort()).toEqual(['lane-3.bundle', 'lane-3.uncommitted.patch', 'lane-3.unpushed.txt', 'lane-3.wt-side.uncommitted.patch', 'lane-3.wt-side.unpushed.txt']);
    expect(row.snapshots[1]).toMatchObject({ worktree: 'side', headSha: row.head, wipSha: null, aheadCount: 1 });
    const r = await f.run({ apply: true }); expect(r.exit).toBe(0); expect(fs.existsSync(row.outDir)).toBe(false);
  });
  it('T14 an outside symlink target is never chmodded', async () => {
    const f = fixture(), e = f.add(), target = join(f.dir, 'outside'); fs.writeFileSync(target, 'precious'); fs.chmodSync(target, 0o400); fs.symlinkSync(target, join(e.outDir, 'link')); age(e.outDir);
    await keep(f, e, 'internal-symlink', { apply: true }); expect(fs.lstatSync(target).mode & 0o777).toBe(0o400); expect(fs.readFileSync(target, 'utf8')).toBe('precious');
  });
  it('T11 the mutation writer also refuses a lock acquired after reconcile', async () => {
    const f = fixture(), e = f.add(), marker = join(f.dir, 'held-after-plan');
    const r = await f.run({ apply: true, hooks: { afterPlan: async () => {
      const c = spawn(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; import {withFileLock} from ${JSON.stringify(new URL('../lib/atomic-json-file.mjs', String(import.meta.url)).href)}; withFileLock(process.argv[1],()=>{fs.writeFileSync(process.argv[2],''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,7000);});`, join(f.root, 'index.jsonl.lock'), marker], { cwd: f.dir, env: f.env, stdio: 'pipe' }); children.push(c);
      const deadline = Date.now() + 5000; while (!fs.existsSync(marker) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); expect(fs.existsSync(marker)).toBe(true);
    } } });
    expect(r.exit).toBe(1); expect(r.rows.some(x => x.kind === 'error' && x.stage === 'lock')).toBe(true); expect(fs.existsSync(e.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([e.row]);
  }, 20000);
  it('T6 an unreadable root is a run failure, not a usage error', async () => {
    const f = fixture(), e = f.add(), original = fs.lstatSync.bind(fs);
    vi.spyOn(fs, 'lstatSync').mockImplementation((p, ...rest) => { if (p === f.root) throw Object.assign(new Error('unreadable root'), { code: 'EACCES' }); return original(p, ...rest); });
    expect((await f.run({ apply: true })).exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true);
  });
  it('T6 non-regular pending input refuses before reading or deleting', async () => {
    const f = fixture(), e = f.add(), original = fs.statSync.bind(fs);
    vi.spyOn(fs, 'statSync').mockImplementation((p, ...rest) => p === f.pending ? { size: 0, isFile: () => false } : original(p, ...rest));
    expect((await f.run({ apply: true })).exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true);
  });
  it('T8 a missing index row still reports the retained tree allocation', async () => {
    const f = fixture(), e = f.add(); index.updateSalvageIndex(f.root, () => []);
    const blocks = p => { const s = fs.lstatSync(p); return s.blocks + (s.isDirectory() ? fs.readdirSync(p).reduce((total, n) => total + blocks(join(p, n)), 0) : 0); };
    const expected = Math.ceil(blocks(e.outDir) / 2), r = await keep(f, e, 'no-index-row');
    expect(expected).toBeGreaterThan(0); expect(decision(r, e)).toMatchObject({ kb: expected, kbPartial: false });
  });
  it.each(['index', 'pending', 'log'])('T8 oversized %s refuses and asks for input inspection', async kind => {
    const f = fixture(), e = f.add(), p = kind === 'index' ? join(f.root, 'index.jsonl') : f[kind];
    if (!fs.existsSync(p)) fs.writeFileSync(p, ''); fs.truncateSync(p, 64 * 1024 * 1024 + 1);
    const r = await f.run({ apply: true, readLog: kind !== 'log' }); expect(r.exit).toBe(1); expect(fs.existsSync(e.outDir)).toBe(true);
    // An oversized log cannot accept another row; the error is printed to stdout.
    expect(r.rows.some(row => row.message?.includes('inspect input before retry'))).toBe(true);
  });
});

function rowlessFixture(options = {}) {
  const f = fixture(), e = f.add('rowless', options);
  index.updateSalvageIndex(f.root, () => []);
  return { f, e };
}
function headerBundle(f, e, heads = [{ sha: f.head, ref: `refs/salvage/lane-3-${basename(e.outDir)}-head` }]) {
  const p = join(e.outDir, 'lane-3.bundle');
  fs.writeFileSync(p, `# v2 git bundle\n${heads.map(h => `${h.sha} ${h.ref}`).join('\n')}\n\nPACK`);
  age(e.outDir); return p;
}
describe('T24 judge r2 rowless salvage', () => {
  it('T24a prunes a real producer entry after its row is dropped and preserves every canonical row', async () => {
    const f = fixture(); f.local();
    const source = `import {salvageLane} from ${JSON.stringify(new URL('../lib/lane-salvage.mjs', String(import.meta.url)).href)}; const opts=JSON.parse(process.argv[1]); opts.now=new Date(opts.now); process.stdout.write(JSON.stringify(salvageLane(opts)));`;
    const row = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source, JSON.stringify({ dir: f.repo, lane: 3, pool: 'pool', branchRef: 'origin/main', salvageRoot: f.root, now: OLD })], { cwd: f.dir, env: f.env, encoding: 'utf8', timeout: 9000, maxBuffer: 1024 * 1024 }));
    f.git(['update-ref', 'refs/heads/main', row.head], f.remote);
    const e = { outDir: row.outDir, entry: `pool/${row.stamp}` };
    index.updateSalvageIndex(f.root, rows => rows.filter(r => r.outDir !== e.outDir));
    const retained = [f.add('retained-a', { patch: 'keep' }).row, f.add('retained-b', { patch: 'keep' }).row];
    const before = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8'); age(e.outDir);
    expect(fs.readdirSync(e.outDir).sort()).toEqual(['lane-3.bundle', 'lane-3.uncommitted.patch', 'lane-3.unpushed.txt']);
    const r = await f.run({ apply: true }); expect(r.exit).toBe(0); expect(fs.existsSync(e.outDir)).toBe(false);
    expect(parse(join(f.root, 'index.jsonl'))).toEqual(retained); expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(before);
    for (const kind of ['entry', 'intent', 'trashed', 'published', 'removed']) expect(r.rows.find(x => x.kind === kind && x.entry === e.entry)).toMatchObject({ rowless: true, evidence: [{ sha: row.head, ref: 'refs/heads/main', refSha: row.head }] });
    expect(decision(r, e)).toMatchObject({ detail: null });
  });
  it.each(['real-root', 'symlink-root'])('T24b matches a row through the alternate root alias (%s) and preserves its local WIP', async kind => {
    const f = fixture(), alias = join(f.dir, 'alias'); fs.symlinkSync(f.root, alias);
    const e = f.add(), local = f.local(); headerBundle(f, e);
    index.updateSalvageIndex(f.root, rows => rows.map(r => ({ ...r, outDir: kind === 'real-root' ? join(alias, e.entry) : e.outDir, snapshots: [{ headSha: f.head, wipSha: local }] })));
    const before = fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8');
    const r = await keep(f, e, 'not-on-remote', { argv: [`--root=${kind === 'real-root' ? f.root : alias}`, `--repo=${f.repo}`, `--pending=${f.pending}`, `--log=${f.log}`, '--apply'] });
    expect(decision(r, e)).toMatchObject({ rowless: false }); expect(fs.readFileSync(join(f.root, 'index.jsonl'), 'utf8')).toBe(before);
  });
  it.each(['no-bundle', 'empty', 'worktree-head', 'wrong-stamp', 'wrong-lane', 'unparseable', 'second-bundle'])('T24c refuses incomplete bundle evidence: %s', async kind => {
    const { f, e } = rowlessFixture();
    if (kind === 'empty') for (const n of fs.readdirSync(e.outDir)) fs.unlinkSync(join(e.outDir, n));
    if (!['no-bundle', 'empty'].includes(kind)) headerBundle(f, e);
    if (kind === 'worktree-head') fs.writeFileSync(join(e.outDir, 'lane-3.wt-side.unpushed.txt'), 'worktree');
    if (kind === 'wrong-stamp' || kind === 'wrong-lane') headerBundle(f, e, [{ sha: f.head, ref: kind === 'wrong-stamp' ? 'refs/salvage/lane-3-20261001-000000-head' : `refs/salvage/lane-4-${basename(e.outDir)}-head` }]);
    if (kind === 'unparseable') fs.writeFileSync(join(e.outDir, 'lane-3.bundle'), 'broken');
    if (kind === 'second-bundle') fs.writeFileSync(join(e.outDir, 'lane-4.bundle'), 'broken');
    age(e.outDir); const r = await keep(f, e, 'no-index-row', { apply: true });
    expect(decision(r, e)).toMatchObject({ rowless: true, detail: ['unparseable', 'second-bundle'].includes(kind) ? 'bundle-header-truncated' : null });
    expect(r.rows.some(x => x.kind === 'intent')).toBe(false);
  });
  it.each(['other-root', 'duplicate-alias', 'unreadable-alias'])('T24 E12 T8 tail ambiguity never becomes rowless: %s', async kind => {
    const f = fixture(), e = f.add(); headerBundle(f, e);
    const alias = join(f.dir, 'alias'); fs.symlinkSync(f.root, alias);
    index.updateSalvageIndex(f.root, rows => kind === 'duplicate-alias' ? [...rows, { ...rows[0], outDir: join(alias, e.entry) }] : [{ ...rows[0], outDir: join(f.dir, 'other-root', e.entry) }]);
    if (kind === 'unreadable-alias') { const realpath = fs.realpathSync.bind(fs); vi.spyOn(fs, 'realpathSync').mockImplementation((p, ...rest) => { if (p === join(f.dir, 'other-root')) throw Object.assign(new Error('unreadable alias'), { code: 'EACCES' }); return realpath(p, ...rest); }); }
    const r = await keep(f, e, 'ambiguous-row', { apply: true }); expect(decision(r, e).rowless).toBe(false);
  });
  it('T24d proves every head including local-only WIP heads', async () => {
    const { f, e } = rowlessFixture(), local = f.local(), prefix = `refs/salvage/lane-3-${basename(e.outDir)}`;
    headerBundle(f, e, [{ sha: f.head, ref: `${prefix}-head` }, { sha: local, ref: `${prefix}-wip` }]);
    await keep(f, e, 'not-on-remote', { apply: true });
  });
  it.each(['backlog', 'retired', 'lane-3.wt-litter', 'lane-3.nested-repos', 'patch'])('T24e retains rowless payload: %s', async kind => {
    const { f, e } = rowlessFixture(); headerBundle(f, e);
    if (kind === 'patch') fs.writeFileSync(join(e.outDir, 'lane-3.uncommitted.patch'), 'dirty');
    else if (kind === 'lane-3.nested-repos') fs.writeFileSync(join(e.outDir, kind), 'nested');
    else fs.mkdirSync(join(e.outDir, kind));
    age(e.outDir); await keep(f, e, 'uncommitted-payload', { apply: true });
  });
  it('T24f pending SHA prefixes protect rowless entries', async () => {
    const { f, e } = rowlessFixture(); headerBundle(f, e); fs.writeFileSync(f.pending, f.head.slice(0, 10));
    await keep(f, e, 'named', { apply: true });
  });
  it.each(['stamp', 'mtime'])('T24g rowless age uses both remaining clocks without requiring ts: %s', async kind => {
    const { f, e } = rowlessFixture(kind === 'stamp' ? { stamp: '20261108-000000' } : {}); headerBundle(f, e);
    if (kind === 'mtime') fs.utimesSync(join(e.outDir, 'lane-3.unpushed.txt'), new Date(NOW - 2 * DAY), new Date(NOW - 2 * DAY));
    await keep(f, e, 'young', { apply: true });
  });
  it.each(['matching', 'other-root'])('T24h a new tail row inside the index lock defers rowless deletion: %s', async kind => {
    const { f, e } = rowlessFixture(); headerBundle(f, e);
    const row = { ...e.row, outDir: kind === 'matching' ? e.outDir : join(f.dir, 'other', e.entry) };
    const r = await f.run({ apply: true, hooks: { afterPlan: () => index.updateSalvageIndex(f.root, rows => [...rows, row]) } });
    expect(decision(r, e)).toMatchObject({ decision: 'prune', rowless: true });
    expect(r.rows.some(x => x.kind === 'deferred' && x.entry === e.entry && x.reason === 'changed')).toBe(true);
    expect(fs.existsSync(e.outDir)).toBe(true); expect(parse(join(f.root, 'index.jsonl'))).toEqual([row]); expect(r.rows.some(x => x.kind === 'intent')).toBe(false);
  });
  it.each([false, true])('T24i reconcile restores rowless trash unless publication is logged: published=%s', async published => {
    const { f, e } = rowlessFixture(); headerBundle(f, e); const dest = crash(f, e, { indexed: false, published });
    const audit = parse(f.log).map(r => ({ ...r, rowless: true })); fs.writeFileSync(f.log, audit.map(r => JSON.stringify(r)).join('\n') + '\n');
    fs.writeFileSync(f.pending, e.entry); const r = await f.run({ apply: true });
    expect(r.exit).toBe(0); expect(r.rows.some(x => x.kind === 'reconcile' && x.action === (published ? 'removed' : 'restored'))).toBe(true);
    expect(fs.existsSync(dest)).toBe(false); expect(fs.existsSync(e.outDir)).toBe(!published);
  });
  it('T24i reconcile refuses a rowless restore when a foreign root has the same tail', async () => {
    const { f, e } = rowlessFixture(); headerBundle(f, e); const dest = crash(f, e, { indexed: false });
    fs.writeFileSync(f.log, parse(f.log).map(r => JSON.stringify({ ...r, rowless: true })).join('\n') + '\n');
    index.updateSalvageIndex(f.root, () => [{ ...e.row, outDir: join(f.dir, 'other', e.entry) }]);
    const r = await f.run({ apply: true }); expect(r.exit).toBe(1); expect(fs.existsSync(dest)).toBe(true); expect(fs.existsSync(e.outDir)).toBe(false);
  });
  it('T14 E10 a read-only subdirectory keeps the entry as uncommitted payload', async () => {
    const f = fixture(), e = f.add(); fs.mkdirSync(join(e.outDir, 'readonly')); age(e.outDir); fs.chmodSync(join(e.outDir, 'readonly'), 0o555);
    await keep(f, e, 'uncommitted-payload', { apply: true });
  });
  it('T14 E10 exported removal helper removes read-only trash and preserves an outside symlink target', async () => {
    const f = fixture(), trash = join(f.root, '.prune-trash', 'helper'), outside = join(f.dir, 'outside');
    fs.mkdirSync(join(trash, 'readonly'), { recursive: true }); fs.writeFileSync(join(trash, 'readonly', 'bundle'), 'saved'); fs.chmodSync(join(trash, 'readonly'), 0o555);
    fs.mkdirSync(outside); fs.writeFileSync(join(outside, 'precious'), 'keep'); fs.chmodSync(outside, 0o555); fs.symlinkSync(outside, join(trash, 'link'));
    const before = tree(outside), mode = fs.statSync(outside).mode;
    const { removeTree } = await import('../lane-salvage-prune.mjs'); expect(removeTree).toBeTypeOf('function'); removeTree(trash);
    expect(fs.existsSync(trash)).toBe(false); expect(tree(outside)).toEqual(before); expect(fs.statSync(outside).mode).toBe(mode);
  });
});

describe('T21 strict bundle parser and T22 transport prerequisites', () => {
  async function parseBytes(bytes) {
    const dir = fs.mkdtempSync(join(tmpdir(), 'lsp-header-')); scratch.push(dir); const p = join(dir, 'lane-3.bundle'); fs.writeFileSync(p, bytes);
    const { parseBundleHeader } = await import('../lane-salvage-prune.mjs'); expect(parseBundleHeader).toBeTypeOf('function'); return parseBundleHeader(p);
  }
  it('T21 accepts v2 prerequisites and ref names while de-duplicating SHA evidence', async () => {
    const sha = 'a'.repeat(40), prerequisite = 'b'.repeat(40);
    expect(await parseBytes(`# v2 git bundle\n-${prerequisite} prerequisite\n${sha} refs/salvage/a-head\n${sha} refs/salvage/a-wip\n\nPACK`)).toEqual({ ok: true, heads: [{ sha, ref: 'refs/salvage/a-head' }, { sha, ref: 'refs/salvage/a-wip' }], prerequisites: [prerequisite] });
    expect(await parseBytes(`# v3 git bundle\n@object-format=sha1\n${sha} refs/heads/main\n\n`)).toMatchObject({ ok: true, heads: [{ sha, ref: 'refs/heads/main' }] });
  });
  it.each([
    ['bundle-bad-signature', '# v4 git bundle\n'], ['bundle-bad-signature', '# v2 git bundle extra\n'],
    ['bundle-bad-line', `# v2 git bundle\n${'a'.repeat(39)} refs/heads/main\n`],
    ['bundle-bad-line', `# v2 git bundle\n-${'A'.repeat(40)} prerequisite\n`],
    ['bundle-bad-line', `# v2 git bundle\n@object-format=sha1\n`],
    ['bundle-bad-line', `# v3 git bundle\n${'a'.repeat(40)} refs/heads/main\n@filter=blob:none\n`],
    ['bundle-unknown-capability', '# v3 git bundle\n@unknown=value\n'],
    ['bundle-unknown-object-format', '# v3 git bundle\n@object-format=sha256\n'],
    ['bundle-bad-refname', `# v2 git bundle\n${'a'.repeat(40)} main\n`],
    ['bundle-bad-refname', `# v2 git bundle\n${'a'.repeat(40)} refs/heads/../main\n`],
    ['bundle-no-heads', '# v2 git bundle\n'],
    ['bundle-bad-byte', '# v2 git bundle\r\n'], ['bundle-bad-byte', '# v2 git bundle\n\0\n'],
    ['bundle-non-utf8', Buffer.from([35, 32, 118, 50, 32, 103, 105, 116, 32, 98, 117, 110, 100, 108, 101, 10, 255, 10])],
  ])('T21 rejects %s without falling through to Git', async (reason, header) => {
    const bytes = Buffer.isBuffer(header) ? Buffer.concat([header, Buffer.from('\n')]) : `${header}\n`;
    expect(await parseBytes(bytes)).toEqual({ ok: false, reason });
  });
  it.each([['bundle-header-truncated', ''], ['bundle-header-truncated', '# v2 git bundle\n'], ['bundle-header-oversized', 'x'.repeat(65536)]])('T21 bounds incomplete headers: %s', async (reason, bytes) => {
    expect(await parseBytes(bytes)).toEqual({ ok: false, reason });
  });
  it('T22 every Git command uses the single explicit protocol constant and never shells out for bundle heads', async () => {
    const f = fixture(), e = f.add(); headerBundle(f, e); const calls = [];
    const { GIT_ALLOW_PROTOCOL } = await import('../lane-salvage-prune.mjs'); expect(GIT_ALLOW_PROTOCOL).toBe('file:http:https:ssh');
    const r = await f.run({ apply: true, ports: { env: { ...f.env, GIT_ALLOW_PROTOCOL: 'file:git', GIT_PROXY_COMMAND: join(f.dir, 'proxy') } }, hooks: { git: (args, opts) => { calls.push(args[0]); expect(opts.env.GIT_ALLOW_PROTOCOL).toBe(GIT_ALLOW_PROTOCOL); expect(opts.env.GIT_PROXY_COMMAND).toBeUndefined(); return realGit(f, args, opts); } } });
    expect(r.exit).toBe(0); expect(new Set(calls)).toEqual(new Set(['ls-remote', 'cat-file', 'merge-base']));
  });
});

describe('run-1 audit regressions', () => {
  it('AUDIT pins all three Git commands and disables grafts and commit graphs', async () => {
    const f = fixture(), e = f.add(); bundle(f, e, f.head);
    const calls = [];
    const r = await f.run({ apply: true, hooks: { git: (args, opts) => {
      calls.push({ args, opts }); return realGit(f, args, opts);
    } } });
    expect(r.exit).toBe(0);
    expect(new Set(calls.map(c => c.args[0]))).toEqual(new Set(['ls-remote', 'cat-file', 'merge-base']));
    for (const { opts } of calls) {
      expect(opts.env.GIT_GRAFT_FILE).toBe('/dev/null');
      const pins = Object.fromEntries(Array.from({ length: Number(opts.env.GIT_CONFIG_COUNT) }, (_, i) => [opts.env[`GIT_CONFIG_KEY_${i}`], opts.env[`GIT_CONFIG_VALUE_${i}`]]));
      expect(pins['core.commitGraph']).toBe('false');
      expect(pins['protocol.allow']).toBe('never');
      expect(pins['core.sshCommand']).toBe('ssh');
      expect(opts.env.GIT_ALLOW_PROTOCOL.split(':')).not.toContain('ext');
    }
  });

  it('AUDIT inherited Git repository/config/transport redirects never reach the runner', async () => {
    const f = fixture(), e = f.add();
    const inherited = { ...f.env, GIT_DIR: join(f.remote), GIT_COMMON_DIR: join(f.remote), GIT_WORK_TREE: f.dir,
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'remote.origin.uploadpack', GIT_CONFIG_VALUE_0: join(f.dir, 'override'),
      GIT_CONFIG_PARAMETERS: "'core.commitGraph=true'", GIT_SSH_COMMAND: join(f.dir, 'ssh'), GIT_EXEC_PATH: join(f.dir, 'helpers'), GIT_UNKNOWN_REDIRECT: 'unsafe' };
    const calls = [];
    const r = await f.run({ apply: true, ports: { env: inherited }, hooks: { git: (args, opts) => {
      calls.push(opts.env); return realGit(f, args, opts);
    } } });
    expect(r.exit).toBe(0); expect(fs.existsSync(e.outDir)).toBe(false);
    for (const env of calls) {
      for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_CONFIG_PARAMETERS', 'GIT_SSH_COMMAND', 'GIT_EXEC_PATH', 'GIT_UNKNOWN_REDIRECT']) expect(env[key], key).toBeUndefined();
      expect(env.HOME).toBe(f.env.HOME);
      expect(Object.values(env)).not.toContain(join(f.dir, 'override'));
    }
  });

  it('AUDIT a forged graft cannot prove a local-only commit is on the remote', async () => {
    const f = fixture(), local = f.local(), e = f.add('local', { row: { head: local, snapshots: [] } });
    fs.writeFileSync(join(f.repo, '.git', 'info', 'grafts'), `${f.head} ${local}\n`);
    await keep(f, e, 'not-on-remote', { apply: true });
  });

  it('AUDIT pending EOF before its fstat size refuses before trash or index mutation', async () => {
    const f = fixture(), e = f.add(), before = fs.readFileSync(join(f.root, 'index.jsonl'));
    fs.writeFileSync(f.pending, e.entry);
    const original = fs.readSync.bind(fs), ino = fs.statSync(f.pending).ino;
    const reads = vi.spyOn(fs, 'readSync').mockImplementation((fd, ...rest) => fs.fstatSync(fd).ino === ino ? 0 : original(fd, ...rest));
    const r = await f.run({ apply: true }); reads.mockRestore();
    expect(r.exit).toBe(1);
    expect(r.rows.some(row => row.kind === 'error' && row.message.includes('short-input-read'))).toBe(true);
    expect(fs.existsSync(e.outDir)).toBe(true);
    expect(fs.existsSync(join(f.root, '.prune-trash'))).toBe(false);
    expect(fs.readFileSync(join(f.root, 'index.jsonl'))).toEqual(before);
  });

  it('AUDIT a symlink swap between removal lstat and chmod preserves the outside target', async () => {
    const f = fixture(), e = f.add(), outside = join(f.dir, 'outside'), moved = join(f.dir, 'moved');
    age(e.outDir);
    fs.mkdirSync(outside); fs.writeFileSync(join(outside, 'precious'), 'keep'); fs.chmodSync(outside, 0o500);
    const before = tree(outside), mode = fs.lstatSync(outside).mode;
    const original = fs.lstatSync.bind(fs); let published = false, swapped = false;
    vi.spyOn(fs, 'lstatSync').mockImplementation((p, ...rest) => {
      const s = original(p, ...rest);
      if (published && !swapped && String(p).includes('.prune-trash') && basename(p) === 'readonly') {
        swapped = true; fs.renameSync(p, moved); fs.symlinkSync(outside, p);
      }
      return s;
    });
    const r = await f.run({ apply: true, hooks: { afterPublish: ({ runId }) => { fs.mkdirSync(join(f.root, '.prune-trash', runId, e.entry, 'readonly')); published = true; } } });
    expect(swapped).toBe(true); expect(r.exit).toBe(1);
    expect(fs.lstatSync(outside).mode).toBe(mode); expect(tree(outside)).toEqual(before);
    expect(r.rows.some(row => row.message?.includes('trash-remove-failed'))).toBe(true);
  });
});
