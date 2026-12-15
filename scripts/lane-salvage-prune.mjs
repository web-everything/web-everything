#!/usr/bin/env node
/**
 * Lane-salvage prune contract: dry-run first, fail closed. Only owned, contained
 * <root>/<pool>/<UTC stamp> entries older than 14 days by index, stamp AND tree
 * mtime qualify. Every index/snapshot/bundle SHA must be on a live advertised
 * origin ref; pending names, patches and untracked payload keep the entry.
 * Apply rechecks inside index.jsonl.lock, renames into verified owned trash,
 * publishes through updateSalvageIndex, then removes. Recovery requires strict
 * index parsing and this append-only fsynced audit log; ambiguity preserves data.
 * Bounds retain entries for operator inspection/retry, never authorize deletion.
 * refreshSalvageIndex's separate age-only expiry is deliberately not called.
 */
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { withFileLock } from './lib/atomic-json-file.mjs';
import { updateSalvageIndex } from './lib/salvage-index.mjs';
import { laneHistoryProofEnv } from './lib/lane-git-hardening.mjs';

// Literal producer names/fields: lane-salvage.mjs:630,640-641,658-660,700-703
// (salvageLane/buildSalvageRecord): lane-N[.wt-name].uncommitted.patch,
// lane-N[.wt-name].unpushed.txt, lane-N.bundle; bundle and patches are files.
export const PRODUCER_ARTIFACTS = Object.freeze({
  bundle: /\.bundle$/, unpushed: /^lane-[^.]+(?:\.wt-[A-Za-z0-9._-]+)?\.unpushed\.txt$/,
  patch: /^lane-[^.]+(?:\.wt-[A-Za-z0-9._-]+)?\.uncommitted\.patch$/,
});
const SHA = /^[0-9a-f]{40}$/, DAY = 86400000, BUDGET = 2000, LIMIT = 50000;
const HELP = `Lane-salvage prune contract (dry-run by default)
Usage: node scripts/lane-salvage-prune.mjs --root=<dir> --repo=<dir> --pending=<file> [--pending=<file> ...] [--log=<JSONL>] [--apply]
Apply requires --log. Use the same log for every run so crash recovery has evidence.
Only owned, real <root>/<pool>/<UTC stamp> directories qualify: all three clocks
(index ts, UTC stamp, newest lstat mtime) must be older than 14 days; exactly one
index row and a nonempty SHA set; all head/snapshot/bundle commits proven against
live origin refs; no pending stamp/path/SHA/prefix; only producer artifacts and
empty patches. Unknowns are kept. Walk bounds: 50,000 paths, depth 32.
Apply rechecks under the index lock, moves to contained trash, publishes the
index, then removes. Audit rows are fsynced. Ambiguous recovery refuses; inspect
the log/trash and retry after resolving evidence. Never fetches or deletes refs.
`;
const fail = message => { throw new Error(message); };
function stat(p) { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
function readText(p) {
  const s = fs.statSync(p);
  if (!s.isFile()) fail('non-regular-input: inspect input before retry');
  if (s.size > 64 * 1024 * 1024) fail('input-too-large: inspect input before retry');
  const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const current = fs.fstatSync(fd);
    if (!current.isFile() || current.size !== s.size) fail('input-changed: retry with stable input');
    const buffer = Buffer.alloc(s.size + 1); let used = 0;
    for (let reads = 0; reads < 128; reads++) {
      const n = fs.readSync(fd, buffer, used, buffer.length - used, null); used += n;
      if (used > s.size) fail('input-changed: retry with stable input');
      if (n === 0) {
        if (used !== current.size) fail('short-input-read: inspect input before retry');
        return buffer.subarray(0, used).toString('utf8');
      }
    }
    fail('read-budget: inspect input before retry');
  } finally { fs.closeSync(fd); }
}
function strict(p) {
  return readText(p).split('\n').filter(l => l.trim()).map(line => {
    const row = JSON.parse(line);
    if (line.trimEnd() !== JSON.stringify(row)) fail('noncanonical-row');
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail('malformed-row');
    return row;
  });
}
function args(argv, cwd) {
  const out = { pending: [], apply: false };
  for (const flag of argv) {
    if (flag === '--help') { out.help = true; continue; }
    if (flag === '--apply' && !out.apply) { out.apply = true; continue; }
    const m = /^--(root|repo|pending|log)=(.+)$/.exec(flag);
    if (!m || (m[1] !== 'pending' && out[m[1]])) fail('usage: unknown or duplicate flag');
    const p = path.resolve(cwd, m[2]);
    if (m[1] === 'pending') out.pending.push(p); else out[m[1]] = p;
  }
  if (out.help) return out;
  if (!out.root || !out.repo || !out.pending.length || (out.apply && !out.log)) fail('usage: require --root, --repo, --pending; --apply requires --log');
  for (const p of [out.root, ...out.pending]) if (!stat(p)) fail('usage: missing root or pending path');
  return out;
}
function rowsFor(rows, root, realRoot, entry) {
  const paths = [path.join(root, entry), path.join(realRoot, entry)];
  return rows.filter(r => typeof r.outDir === 'string' && paths.includes(path.resolve(r.outDir)));
}
function listEntries(root, rows) {
  const entries = [];
  for (const pool of fs.readdirSync(root).sort()) {
    if (pool.startsWith('.')) continue;
    const p = path.join(root, pool), s = fs.lstatSync(p);
    if (s.isSymbolicLink()) {
      const names = new Set(rows.flatMap(r => typeof r.outDir === 'string' && path.dirname(path.resolve(r.outDir)) === p ? [path.basename(r.outDir)] : []));
      for (const stamp of names) entries.push({ entry: `${pool}/${stamp}` });
      if (!names.size) entries.push({ entry: pool, layout: 'symlink' });
    } else if (s.isDirectory()) {
      if (/^\d{8}-\d{6}(?:-|$)/.test(pool)) { entries.push({ entry: pool, layout: 'unsupported-layout' }); continue; }
      for (const stamp of fs.readdirSync(p).sort()) {
        if (stamp.startsWith('.')) continue;
        const t = fs.lstatSync(path.join(p, stamp));
        if (t.isDirectory() || t.isSymbolicLink()) entries.push({ entry: `${pool}/${stamp}` });
      }
    }
    if (entries.length > LIMIT) fail('entry-limit: inspect root before retry');
  }
  return entries;
}
function ownedDir(p, expected, uid) {
  const s = stat(p);
  if (!s || !s.isDirectory() || s.isSymbolicLink()) fail('symlink');
  if (s.uid !== uid) fail('not-owned');
  if (fs.realpathSync(p) !== expected) fail('symlink');
}
function tree(p, expired) {
  const out = { paths: [], kb: 0, kbPartial: false, newest: -Infinity, symlink: false }; let blocks = 0;
  function walk(q, depth) {
    if (expired()) fail('recheck-timeout');
    if (out.paths.length >= LIMIT || depth > 32) { out.kbPartial = true; return; }
    const s = fs.lstatSync(q); blocks += s.blocks; out.newest = Math.max(out.newest, s.mtimeMs);
    out.paths.push({ p: q, s }); out.symlink ||= s.isSymbolicLink();
    if (s.isDirectory()) for (const n of fs.readdirSync(q)) { walk(path.join(q, n), depth + 1); if (out.kbPartial) break; }
  }
  walk(p, 0); out.kb = Math.ceil(blocks / 2); return out;
}
function stampTime(entry) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-|$)/.exec(path.basename(entry));
  if (!m) return NaN;
  const text = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`, t = Date.parse(text);
  return Number.isFinite(t) && new Date(t).toISOString() === text ? t : NaN;
}
function refsFrom(text) {
  const refs = new Map();
  for (const line of text.trim().split('\n')) {
    const m = /^([0-9a-f]{40})\s+(HEAD|refs\/[^\s]+)$/.exec(line);
    if (!m || (refs.has(m[2]) && refs.get(m[2]) !== m[1])) fail('ls-remote: malformed or ambiguous advertisement');
    refs.set(m[2], m[1]);
  }
  return [...refs].map(([ref, refSha]) => ({ ref, refSha })).sort((a, b) => a.ref === 'refs/heads/main' ? -1 : b.ref === 'refs/heads/main' ? 1 : a.ref.localeCompare(b.ref));
}
function evaluate(c, candidate, rows, deadline = Infinity) {
  const { root, realRoot, uid, now, pending, refs, commands, monotonic } = c, { entry } = candidate;
  const result = { entry, decision: 'keep', reason: 'unknown', kb: 0, kbPartial: true };
  let p, reportable = false, measured = false;
  const expired = () => monotonic() >= deadline;
  const measure = () => {
    measured = true;
    const t = tree(p, expired); result.kb = t.kb; result.kbPartial = t.kbPartial; return t;
  };
  const keep = reason => {
    // Early index refusals still account for retained bytes, only after containment.
    if (reportable && !measured) { try { measure(); } catch { result.kbPartial = true; } }
    return { ...result, reason };
  };
  try {
    if (candidate.layout) return keep(candidate.layout);
    const [pool, stamp, ...rest] = entry.split('/');
    if (!pool || !stamp || rest.length) return keep('unsupported-layout');
    p = path.join(root, entry); const ps = stat(path.join(root, pool)), es = stat(p);
    if (!es) return keep('vanished');
    if (!ps || ps.isSymbolicLink() || es.isSymbolicLink() || !ps.isDirectory() || !es.isDirectory()) return keep('symlink');
    if (ps.uid !== uid || es.uid !== uid) return keep('not-owned');
    ownedDir(path.join(root, pool), path.join(realRoot, pool), uid); ownedDir(p, path.join(realRoot, entry), uid);
    reportable = true;
    const matches = rowsFor(rows, root, realRoot, entry);
    if (!matches.length) return keep('no-index-row');
    if (matches.length !== 1) return keep('ambiguous-row');
    const row = matches[0], shas = new Set(); let invalid = false;
    if ('head' in row) { if (SHA.test(row.head)) shas.add(row.head); else invalid = true; }
    if ('snapshots' in row && !Array.isArray(row.snapshots)) invalid = true;
    for (const s of Array.isArray(row.snapshots) ? row.snapshots : []) {
      if (!s || typeof s !== 'object' || Array.isArray(s) || !SHA.test(s.headSha) || !(s.wipSha === null || SHA.test(s.wipSha))) { invalid = true; continue; }
      shas.add(s.headSha); if (s.wipSha !== null) shas.add(s.wipSha);
    }
    const t = measure();
    // Bundle evidence participates in no-commit and pending checks, before remote proof.
    for (const f of t.paths.filter(x => x.s.isFile() && PRODUCER_ARTIFACTS.bundle.test(x.p))) {
      const r = commands.bundleHeads(f.p, deadline);
      if (r.status !== 0 || r.error || r.signal || !r.stdout?.trim()) { invalid = true; continue; }
      for (const line of r.stdout.trim().split('\n')) { const m = /^([0-9a-f]{40}) [^\s]+$/.exec(line); if (!m) invalid = true; else shas.add(m[1]); }
    }
    if (!shas.size && !invalid) return keep('no-commit');
    const clocks = [typeof row.ts === 'string' ? Date.parse(row.ts) : NaN, stampTime(entry), t.newest];
    if (clocks.some(v => !Number.isFinite(v) || v > now + 300000)) return keep('bad-clock');
    if (t.kbPartial || clocks.some(v => v >= now - 14 * DAY)) return keep('young');
    if (t.symlink) return keep('internal-symlink');
    // Index references are metadata, never proof that arbitrary payload is disposable.
    for (const f of t.paths) {
      if (f.s.isDirectory()) continue;
      const name = path.basename(f.p), top = path.dirname(f.p) === p;
      if (!f.s.isFile() || !top || !(
        PRODUCER_ARTIFACTS.bundle.test(name) || PRODUCER_ARTIFACTS.unpushed.test(name) ||
        (PRODUCER_ARTIFACTS.patch.test(name) && f.s.size === 0)
      )) return keep('uncommitted-payload');
    }
    const names = [stamp, entry, ...[...shas].flatMap(s => [s, s.slice(0, 10)])].map(s => s.toLowerCase());
    if (pending.some(text => names.some(n => text.includes(n)))) return keep('named');
    if (invalid) return keep('unknown');
    const evidence = []; let unproven = false, unknown = false;
    for (const sha of shas) {
      const own = commands.hasCommit(sha, deadline);
      if (own.status !== 0 || own.error || own.signal) { unknown = true; continue; }
      let proven = false, skipped = false;
      for (const ref of refs) {
        const tip = commands.hasCommit(ref.refSha, deadline);
        if (tip.status !== 0 || tip.error || tip.signal) { skipped = true; continue; }
        const r = commands.isAncestor(sha, ref.refSha, deadline);
        if (r.error || r.signal || ![0, 1].includes(r.status)) return keep('unknown');
        if (r.status === 0) { evidence.push({ sha, ...ref }); proven = true; break; }
      }
      if (!proven) { unknown ||= skipped; unproven = true; }
    }
    if (expired()) return keep('recheck-timeout');
    if (unknown) return keep('unknown');
    if (unproven) return keep('not-on-remote');
    return { ...result, decision: 'prune', reason: 'eligible', evidence };
  } catch (e) { return keep(e.message === 'recheck-timeout' || expired() ? 'recheck-timeout' : 'unknown'); }
}
function trashPath(c, runId, entry, mode) {
  const parts = ['.prune-trash', runId, ...entry.split('/')];
  if (parts.some(p => !p || p === '.' || p === '..' || p.includes(path.sep)) || entry.split('/').length !== 2) fail('trash-unsafe');
  for (let i = 1; i <= parts.length; i++) {
    const p = path.join(c.root, ...parts.slice(0, i)), expected = path.join(c.realRoot, ...parts.slice(0, i));
    if (i === parts.length && mode === 'absent') { if (stat(p)) fail('trash-unsafe'); return p; }
    if (mode === 'absent') { try { fs.mkdirSync(p); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
    try { ownedDir(p, expected, c.uid); } catch { fail('trash-unsafe'); }
  }
  return path.join(c.root, ...parts);
}
function removeTree(p, expired = () => false, depth = 0, count = { n: 0 }, guard = () => {}) {
  if (expired() || ++count.n > LIMIT || depth > 32) fail('removal-budget: retry recovery');
  guard();
  const s = fs.lstatSync(p);
  if (s.isDirectory() && !s.isSymbolicLink()) {
    const { O_RDONLY, O_DIRECTORY, O_NOFOLLOW } = fs.constants;
    if (!O_DIRECTORY || !O_NOFOLLOW) fail('no-follow-unavailable: inspect trash before retry');
    const fd = fs.openSync(p, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    const same = t => t.isDirectory() && !t.isSymbolicLink() && t.dev === s.dev && t.ino === s.ino;
    const unchanged = () => { guard(); if (!same(fs.lstatSync(p))) fail('removal-path-changed: inspect trash before retry'); };
    try {
      if (!same(fs.fstatSync(fd))) fail('removal-path-changed: inspect trash before retry');
      // A swap after open can never redirect chmod to the symlink's target.
      fs.fchmodSync(fd, s.mode | 0o700); unchanged();
      const dir = fs.opendirSync(p);
      try {
        // Keep the directory handle for enumeration, and validate its pathname
        // before using any name. Never descend through a replaced ancestor.
        unchanged();
        for (let n; (n = dir.readSync()) !== null;) {
          unchanged(); removeTree(path.join(p, n.name), expired, depth + 1, count, unchanged);
        }
      } finally { dir.closeSync(); }
      unchanged(); fs.rmdirSync(p);
    } finally { fs.closeSync(fd); }
  } else fs.unlinkSync(p);
}
function leftovers(c) {
  const base = path.join(c.root, '.prune-trash'), s = stat(base), out = [];
  if (!s) return out;
  const descend = (p, parts) => {
    const t = fs.lstatSync(p);
    if (!t.isDirectory() || t.isSymbolicLink()) { out.push({ runId: parts[0] ?? '', entry: parts.slice(1).join('/'), unsafe: true }); return; }
    if (parts.length === 3) { out.push({ runId: parts[0], entry: parts.slice(1).join('/') }); return; }
    for (const n of fs.readdirSync(p)) { if (out.length >= LIMIT) fail('recovery-limit: operator inspection required'); descend(path.join(p, n), [...parts, n]); }
  };
  // An empty symlink base is detected again immediately before any mutation.
  if (s.isSymbolicLink()) {
    if (c.audit.some(r => r.kind === 'trashed')) out.push({ runId: '', entry: '', unsafe: true });
  } else descend(base, []);
  return out;
}
function cleanEmpty(c) {
  const base = path.join(c.root, '.prune-trash');
  if (!stat(base)) return;
  ownedDir(base, path.join(c.realRoot, '.prune-trash'), c.uid);
  for (const runId of fs.readdirSync(base)) {
    const r = path.join(base, runId); ownedDir(r, path.join(c.realRoot, '.prune-trash', runId), c.uid);
    for (const pool of fs.readdirSync(r)) { const p = path.join(r, pool); ownedDir(p, path.join(c.realRoot, '.prune-trash', runId, pool), c.uid); if (!fs.readdirSync(p).length) fs.rmdirSync(p); }
    if (!fs.readdirSync(r).length) fs.rmdirSync(r);
  }
}
function reconcile(c, emit) {
  const rows = strict(c.index), deadline = c.monotonic() + BUDGET;
  for (const item of leftovers(c)) {
    let action = 'recovery-ambiguous', reason = 'insufficient-evidence';
    if (!c.apply) { emit('reconcile', { entry: item.entry, trashRunId: item.runId, action: 'pending-recovery', reason: 'pending-recovery' }); c.exit = 1; continue; }
    try {
      if (item.unsafe || c.monotonic() >= deadline) fail('recovery-ambiguous: inspect trash and retry');
      const p = trashPath(c, item.runId, item.entry, 'present'), original = path.join(c.root, item.entry);
      const has = kind => c.audit.some(r => r.kind === kind && r.runId === item.runId && r.entry === item.entry);
      if (!has('intent') || !has('trashed') || stat(original)) fail('recovery-ambiguous');
      const matches = rowsFor(rows, c.root, c.realRoot, item.entry);
      if (matches.length === 1) {
        const pool = item.entry.split('/')[0]; ownedDir(path.join(c.root, pool), path.join(c.realRoot, pool), c.uid);
        action = 'restore-failed'; fs.renameSync(p, original); action = 'restored'; reason = 'index-row-present';
      } else if (!matches.length && has('published')) {
        action = 'trash-remove-failed'; removeTree(p, () => c.monotonic() >= deadline); action = 'removed'; reason = 'index-row-absent-and-published';
      } else fail('recovery-ambiguous');
    } catch (e) { reason = e.message; }
    emit('reconcile', { entry: item.entry, trashRunId: item.runId, action, reason });
    if (!['restored', 'removed'].includes(action)) fail(`${action}: ${reason}`);
  }
}

export async function run({ argv = process.argv.slice(2), now = Date.now, uid = process.getuid(), hooks = {}, cwd = process.cwd(), stdout = s => process.stdout.write(s), monotonic = () => performance.now(), env = process.env, spawnSync = childProcess.spawnSync } = {}) {
  let c, fd, stage = 'usage'; const runId = randomUUID(), totals = { byReason: {}, prunable: { count: 0, kb: 0 }, deleted: { count: 0, kb: 0 } };
  const emit = (kind, fields) => {
    const row = { v: 1, runId, ts: new Date(typeof now === 'function' ? now() : now).toISOString(), kind, ...fields }, line = `${JSON.stringify(row)}\n`;
    if (fd !== undefined) { const n = fs.writeSync(fd, line); if (n !== Buffer.byteLength(line)) fail('short-log-write'); fs.fsyncSync(fd); } else stdout(line);
    c?.audit.push(row); return row;
  };
  try {
    const a = args(argv, cwd); if (a.help) { stdout(HELP); return { exit: 0 }; }
    stage = 'validate'; const realRoot = fs.realpathSync(a.root);
    if (!fs.statSync(a.root).isDirectory()) fail('root-unreadable');
    c = { ...a, realRoot, index: path.join(a.root, 'index.jsonl'), now: Number(typeof now === 'function' ? now() : now), uid, monotonic, audit: [], exit: 0 };
    if (!Number.isFinite(c.now)) fail('bad-clock');
    if (a.log) {
      const old = stat(a.log); if (old) c.audit = strict(a.log);
      for (const r of c.audit) if (r.v !== 1 || typeof r.runId !== 'string' || typeof r.kind !== 'string' || !Number.isFinite(Date.parse(r.ts))) fail('malformed-log');
      fd = fs.openSync(a.log, fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY | fs.constants.O_NONBLOCK);
      if (!fs.fstatSync(fd).isFile()) fail('non-regular-log');
    }
    c.pending = a.pending.map(p => readText(p).toLowerCase());
    const initial = strict(c.index), seen = listEntries(c.root, initial);
    // Inherited Git variables are untrusted routing/configuration inputs. Add
    // only our own history and transport policy after removing the entire family.
    const proofEnv = laneHistoryProofEnv(Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_'))), { remoteProbe: true });
    proofEnv.GIT_ALLOW_PROTOCOL = 'file:git:http:https:ssh';
    proofEnv.GIT_CONFIG_NOSYSTEM = '1'; proofEnv.GIT_CONFIG_GLOBAL = '/dev/null';
    const timeout = (deadline = Infinity) => {
      const remaining = deadline - monotonic(); if (remaining < 100) fail('recheck-timeout');
      return Math.min(5000, Math.floor(remaining));
    };
    const answer = r => { if (!r || typeof r !== 'object') fail('unknown-git-result'); return r; };
    // Literal call sites keep every permitted command independently pinned by
    // the push gate. Only operands and bounded process options are variable.
    c.commands = {
      advertise: () => answer(spawnSync('git', ['-c', 'core.commitGraph=false', '-c', 'protocol.ext.allow=never', 'ls-remote', '--upload-pack=git-upload-pack', 'origin'], { cwd: a.repo, env: proofEnv, timeout: timeout(), maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', shell: false })),
      hasCommit: (sha, deadline) => answer(spawnSync('git', ['-c', 'core.commitGraph=false', 'cat-file', '-e', `${sha}^{commit}`], { cwd: a.repo, env: proofEnv, timeout: timeout(deadline), maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', shell: false })),
      isAncestor: (sha, tip, deadline) => answer(spawnSync('git', ['-c', 'core.commitGraph=false', 'merge-base', '--is-ancestor', sha, tip], { cwd: a.repo, env: proofEnv, timeout: timeout(deadline), maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', shell: false })),
      bundleHeads: (bundle, deadline) => answer(spawnSync('git', ['-c', 'core.commitGraph=false', 'bundle', 'list-heads', bundle], { cwd: a.repo, env: proofEnv, timeout: timeout(deadline), maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', shell: false })),
    };
    const remote = c.commands.advertise();
    if (remote.status !== 0 || remote.error || remote.signal || typeof remote.stdout !== 'string') fail('ls-remote-failed');
    c.refs = refsFrom(remote.stdout);
    emit('plan', { root: a.root, repo: a.repo, pending: a.pending, apply: a.apply, advertisedRefs: c.refs.length, indexRows: initial.length, entries: seen.filter(e => e.entry.split('/').length === 2).length });
    stage = 'lock';
    if (a.apply) withFileLock(`${c.index}.lock`, () => { stage = 'reconcile'; reconcile(c, emit); });
    else reconcile(c, emit);
    stage = 'plan'; const rows = strict(c.index), planned = [];
    for (const entry of listEntries(c.root, rows)) {
      const r = evaluate(c, entry, rows); emit('entry', r);
      const t = totals.byReason[r.reason] ??= { count: 0, kb: 0 }; t.count++; t.kb += r.kb;
      if (r.decision === 'prune') { planned.push(entry); totals.prunable.count++; totals.prunable.kb += r.kb; }
    }
    await hooks.afterPlan?.({ runId });
    for (let pos = 0; a.apply && pos < planned.length;) {
      const trashed = []; let fatal = false; stage = 'lock';
      try {
        updateSalvageIndex(c.root, current => {
          stage = 'publish'; const deadline = monotonic() + BUDGET; let processed = 0;
          hooks.beforeRawRead?.({ runId });
          if (!isDeepStrictEqual(strict(c.index), current)) fail('index-changed');
          while (pos < planned.length && processed < (hooks.batchLimit ?? LIMIT)) {
            const candidate = planned[pos++]; processed++;
            hooks.beforeRecheck?.({ runId, entry: candidate.entry });
            // Pending claims can change after planning or the previous entry/batch.
            c.pending = a.pending.map(p => {
              try { return readText(p).toLowerCase(); }
              catch (e) { fail(`pending-read-failed (${p}): ${e.message}`); }
            });
            let r = evaluate(c, candidate, current, deadline);
            if (monotonic() >= deadline) r = { ...r, decision: 'keep', reason: 'recheck-timeout' };
            if (r.decision !== 'prune') {
              const vanished = r.reason === 'vanished' || r.reason === 'no-index-row';
              emit('deferred', { ...r, reason: r.reason === 'recheck-timeout' ? r.reason : vanished ? 'vanished' : 'changed' });
              if (r.reason === 'recheck-timeout') break; else continue;
            }
            const info = { entry: r.entry, kb: r.kb, evidence: r.evidence };
            emit('intent', info); hooks.beforeTrash?.({ runId, entry: r.entry });
            let dest;
            try { dest = trashPath(c, runId, r.entry, 'absent'); }
            catch (e) { emit('deferred', { ...info, reason: 'trash-unsafe', message: e.message }); c.exit = 1; fatal = true; break; }
            try { fs.renameSync(path.join(c.root, r.entry), dest); }
            catch (e) { emit('deferred', { ...info, reason: 'rename-failed', message: e.message }); c.exit = 1; continue; }
            trashed.push(info); emit('trashed', info);
            if (monotonic() >= deadline) break;
          }
          hooks.beforeBatchReturn?.({ runId });
          return current.filter(row => !trashed.some(t => rowsFor([row], c.root, c.realRoot, t.entry).length));
        });
      } catch (e) {
        for (const info of trashed) {
          try {
            const p = trashPath(c, runId, info.entry, 'present'), original = path.join(c.root, info.entry), pool = info.entry.split('/')[0];
            ownedDir(path.join(c.root, pool), path.join(c.realRoot, pool), uid); if (stat(original)) fail('original-exists');
            fs.renameSync(p, original); emit('restored', info);
          } catch (restore) { emit('error', { stage: 'restore-failed', message: restore.message }); }
        }
        fail(trashed.length ? `publish-failed: ${e.message}` : e.message);
      }
      stage = 'remove';
      for (const info of trashed) emit('published', info);
      hooks.afterPublish?.({ runId });
      for (const info of trashed) {
        let p; try { p = trashPath(c, runId, info.entry, 'present'); } catch { fail('trash-unsafe'); }
        try { removeTree(p); } catch (e) { fail(`trash-remove-failed: ${e.message}`); }
        emit('removed', info); totals.deleted.count++; totals.deleted.kb += info.kb;
      }
      if (fatal) fail('trash-unsafe');
      if (pos < planned.length) await new Promise(resolve => setTimeout(resolve, 250));
      await hooks.afterBatch?.({ runId });
    }
    if (a.apply && stat(path.join(c.root, '.prune-trash'))) cleanEmpty(c);
    emit('summary', { ...totals, exit: c.exit }); return { exit: c.exit };
  } catch (e) {
    const exit = stage === 'usage' && e.message.startsWith('usage:') ? 2 : 1;
    try { emit('error', { stage, message: e.message }); } catch (logError) { process.stderr.write(`lane-salvage-prune: audit-write-failed: ${logError.message}\n`); }
    return { exit };
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await run(); process.exitCode = result.exit;
}
