#!/usr/bin/env node
/** Read-only salvage retention planner. Deletion belongs to LANE-SALVAGE-PRUNE-DELETE.
 * Unknown evidence always retains the entry; bounds require operator inspection.
 */
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, readdirSync, realpathSync, writeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join, sep, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

export const ALLOWED_PROTOCOLS = 'file:http:https:ssh';
const SHA = /^[0-9a-f]{40}$/;
const MAX_BYTES = 64 * 1024 * 1024;
const RETENTION = 14 * 86400000;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const within = (p, root) => p === root || p.startsWith(root + sep);
const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
const goodResult = r => r && !r.error && !r.signal && r.status === 0;
const refname = name => /^refs\/.+/.test(name) && !/[\x00-\x20\x7f~^:?*\[\\]/.test(name)
  && !name.includes('..') && !name.includes('@{') && !name.endsWith('.')
  && name.split('/').every(p => p && !p.startsWith('.') && !p.endsWith('.lock'));

/** Read a regular file through a no-follow descriptor, detecting short or changing reads. */
function readRegular(file, limit = MAX_BYTES) {
  const before = lstatSync(file);
  if (!before.isFile() || before.size > limit) throw new Error('not a bounded regular file');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const start = fstatSync(fd);
    if (!same(before, start) || !start.isFile() || start.size > limit) throw new Error('file changed');
    const bytes = Buffer.alloc(start.size);
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!n) throw new Error('short read');
      offset += n;
    }
    // Probe EOF even for empty inputs: size alone is not evidence of a successful read.
    if (readSync(fd, Buffer.alloc(1), 0, 1, start.size) !== 0) throw new Error('file grew while reading');
    const end = fstatSync(fd);
    if (!same(start, end) || start.size !== end.size || start.mtimeMs !== end.mtimeMs) throw new Error('file changed');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally { closeSync(fd); }
}

/** Parse only the bounded bundle header; pack bytes and prerequisites are never ancestry evidence. */
export function parseBundleHeader(file) {
  const fail = reason => ({ ok: false, reason });
  let fd;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile()) return fail('bundle-not-regular');
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const opened = fstatSync(fd);
    if (!opened.isFile() || !same(stat, opened)) return fail('bundle-not-regular');
    const bytes = Buffer.alloc(Math.min(opened.size, 65537));
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!n) return fail('bundle-header-truncated');
      offset += n;
    }
    const stop = bytes.indexOf(Buffer.from('\n\n'));
    if (stop < 0 || stop + 2 > 65536) return fail(bytes.length > 65536 ? 'bundle-header-oversized' : 'bundle-header-truncated');
    const header = bytes.subarray(0, stop);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(header); }
    catch { return fail('bundle-non-utf8'); }
    if (/[\x00-\x09\x0b-\x1f\x7f]/.test(text)) return fail('bundle-bad-byte');
    const lines = text.split('\n'), signature = lines.shift();
    if (!/^# v[23] git bundle$/.test(signature)) return fail('bundle-bad-signature');
    const heads = new Set(), prerequisites = new Set();
    let records = false;
    for (const line of lines) {
      if (line.startsWith('@')) {
        if (signature !== '# v3 git bundle' || records) return fail('bundle-bad-line');
        if (!line.startsWith('@object-format=')) return fail('bundle-unknown-capability');
        if (line !== '@object-format=sha1') return fail('bundle-unknown-object-format');
        continue;
      }
      records = true;
      const m = /^(-?)([0-9a-f]{40}) (.*)$/.exec(line);
      if (!m) return fail('bundle-bad-line');
      if (m[1]) prerequisites.add(m[2]);
      else {
        if (!refname(m[3])) return fail('bundle-bad-refname');
        heads.add(m[2]);
      }
    }
    if (!heads.size) return fail('bundle-no-heads');
    return { ok: true, heads: [...heads], prerequisites: [...prerequisites] };
  } catch { return fail('bundle-not-regular'); }
  finally { if (fd !== undefined) closeSync(fd); }
}

function clocks(stamp) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-[A-Za-z0-9_-]+)?$/.exec(stamp);
  if (!m) return NaN;
  const parts = m.slice(1).map(Number);
  const ms = Date.UTC(parts[0], parts[1] - 1, ...parts.slice(2));
  const date = new Date(ms);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].every((v, i) => v === parts[i]) ? ms : NaN;
}

function walk(path, uid) {
  const out = { blocks: 0, partial: false, times: [], internalLink: false, owned: true };
  let count = 0;
  const visit = (p, depth) => {
    if (++count > 50000 || depth > 32) { out.partial = true; return; }
    const s = lstatSync(p);
    out.blocks += s.blocks; out.times.push(s.mtimeMs);
    if (s.uid !== uid) out.owned = false;
    if (s.isSymbolicLink()) { out.internalLink = true; return; }
    if (s.isDirectory()) for (const name of readdirSync(p).sort()) {
      visit(join(p, name), depth + 1);
      if (out.partial) break;
    }
  };
  visit(path, 0); return out;
}

/** Synchronous IO seam keeps fixtures hermetic without relaxing production validation. */
export function run({ argv = process.argv.slice(2), now = new Date(), uid = process.getuid?.(), hooks = {} } = {}) {
  const rows = [], stdout = hooks.stdout ?? (s => process.stdout.write(s));
  const stderr = hooks.stderr ?? (s => process.stderr.write(s));
  let logFd, emitted = 0;
  const fail = (exit, message) => { stderr(`${message.replace(/[\x00-\x1f\x7f]/g, ' ')}\n`); return { exit, message, rows }; };
  if (argv.some(x => x === '--apply' || x.startsWith('--apply='))) return fail(2, 'plan-only; deletion is LANE-SALVAGE-PRUNE-DELETE');
  try {
    const flags = {}, pendingArgs = [];
    for (const arg of argv) {
      const m = /^--(root|repo|pending|pool|log)=(.+)$/.exec(arg);
      if (!m) return fail(2, 'unknown or incomplete argument; plan-only; deletion is LANE-SALVAGE-PRUNE-DELETE');
      if (m[1] === 'pending') pendingArgs.push(m[2]);
      else if (Object.hasOwn(flags, m[1])) return fail(2, 'duplicate argument');
      else flags[m[1]] = m[2];
    }
    if (!flags.root || !flags.repo || !pendingArgs.length) return fail(2, '--root, --repo and --pending are required');
    let root, repo, pending;
    try {
      for (const p of [flags.root, flags.repo]) if (!lstatSync(p).isDirectory()) throw new Error('directory required');
      root = realpathSync(flags.root); repo = realpathSync(flags.repo);
      pending = pendingArgs.map(p => { if (!lstatSync(p).isFile()) throw new Error('regular pending file required'); return realpathSync(p); });
      if (flags.pool && (!/^[A-Za-z0-9_-]+$/.test(flags.pool) || !lstatSync(join(root, flags.pool)).isDirectory())) throw new Error('invalid pool');
    } catch { return fail(2, 'invalid root, repo, pool or pending path'); }
    const index = join(root, 'index.jsonl');
    let log;
    if (flags.log) {
      try {
        log = join(realpathSync(dirname(resolve(flags.log))), basename(flags.log));
        if (within(log, root) || pending.includes(log)) throw new Error('protected log path');
        let stat;
        try { stat = lstatSync(log); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.uid !== uid)) throw new Error('unsafe log');
        if (stat && pending.some(p => same(stat, lstatSync(p)))) throw new Error('pending alias');
      } catch { return fail(2, 'unsafe audit log path'); }
    }
    let indexed, pendingText;
    try {
      indexed = readRegular(index).split('\n').filter(x => x.trim()).map(line => {
        const canonical = line.trimEnd(), row = JSON.parse(canonical);
        if (!object(row) || JSON.stringify(row) !== canonical) throw new Error('noncanonical index row');
        return row;
      });
      pendingText = pending.map(p => readRegular(p).toLowerCase()).join('\n');
      if (log) {
        let existing = '';
        try { if (lstatSync(log).size) existing = readRegular(log); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        for (const line of existing.split('\n').filter(Boolean)) {
          const r = JSON.parse(line);
          if (!object(r) || r.v !== 1 || !['plan', 'entry', 'summary'].includes(r.kind) || typeof r.runId !== 'string' || typeof r.ts !== 'string') throw new Error('invalid audit row');
        }
      }
    } catch (e) { return fail(1, `unreadable or incomplete input: ${e.message}`); }
    const meta = { v: 1, runId: randomUUID(), ts: now.toISOString() };
    const emit = data => {
      const row = { ...meta, ...data }, line = JSON.stringify(row) + '\n';
      if (log) {
        if (logFd === undefined) logFd = openSync(log, 'a');
        const s = fstatSync(logFd), pathStat = lstatSync(log);
        if (!s.isFile() || s.nlink !== 1 || s.uid !== uid || !same(s, pathStat) || pathStat.isSymbolicLink()) throw new Error('audit descriptor changed');
        const bytes = Buffer.from(line);
        let offset = 0;
        while (offset < bytes.length) {
          const n = writeSync(logFd, bytes, offset, bytes.length - offset);
          if (!n) throw new Error('short audit write');
          offset += n;
        }
        fsyncSync(logFd);
      }
      rows.push(row); emitted++; stdout(line);
    };
    // Leftovers require operator recovery. Never traverse the recovery tree or its links.
    try {
      lstatSync(join(root, '.prune-trash'));
      rows.push({ ...meta, kind: 'recovery', action: 'pending-recovery' });
      stdout(JSON.stringify(rows[0]) + '\n');
      return fail(1, 'pending recovery: inspect .prune-trash before planning');
    } catch (e) { if (e.code !== 'ENOENT') return fail(1, 'cannot inspect recovery state'); }
    const candidates = [];
    for (const pool of readdirSync(root).sort()) {
      if (pool === 'index.jsonl' || pool.startsWith('.') || (flags.pool && pool !== flags.pool)) continue;
      const path = join(root, pool), s = lstatSync(path);
      if (s.isSymbolicLink() || !s.isDirectory() || /^\d{8}-/.test(pool)) candidates.push({ path, pool, stamp: pool, layout: s.isSymbolicLink() ? 'symlink' : 'unsupported-layout' });
      else for (const stamp of readdirSync(path).sort()) candidates.push({ path: join(path, stamp), pool, stamp, poolUid: s.uid });
    }
    const env = Object.fromEntries(Object.entries(hooks.env ?? process.env).filter(([k]) => !k.startsWith('GIT_')));
    Object.assign(env, { GIT_ALLOW_PROTOCOL: ALLOWED_PROTOCOLS, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_GRAFT_FILE: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' });
    const options = { cwd: repo, timeout: 120000, maxBuffer: MAX_BYTES, env, encoding: 'utf8' };
    let gitCalls = 0;
    const remoteName = 'origin';
    const remote = () => {
      gitCalls++;
      return hooks.result ? hooks.result('ls-remote', [], options) : spawnSync('git', ['-c', 'core.commitGraph=false', 'ls-remote', '--upload-pack=git-upload-pack', remoteName], { cwd: repo, timeout: 120000, maxBuffer: MAX_BYTES, env, encoding: 'utf8' });
    };
    const exists = sha => {
      gitCalls++;
      return hooks.result ? hooks.result('cat-file', [`${sha}^{commit}`], options) : spawnSync('git', ['-c', 'core.commitGraph=false', 'cat-file', '-e', `${sha}^{commit}`], { cwd: repo, timeout: 120000, maxBuffer: MAX_BYTES, env, encoding: 'utf8' });
    };
    const ancestor = (sha, tip) => {
      gitCalls++;
      return hooks.result ? hooks.result('merge-base', [sha, tip], options) : spawnSync('git', ['-c', 'core.commitGraph=false', 'merge-base', '--is-ancestor', sha, tip], { cwd: repo, timeout: 120000, maxBuffer: MAX_BYTES, env, encoding: 'utf8' });
    };
    let advertised;
    try {
      const r = remote();
      if (!goodResult(r) || typeof r.stdout !== 'string' || Buffer.byteLength(r.stdout) > MAX_BYTES) throw new Error('advertisement failed');
      advertised = r.stdout.split('\n').filter(Boolean).map(line => {
        const m = /^([0-9a-f]{40})\t(.+)$/.exec(line);
        if (!m || !(m[2] === 'HEAD' || refname(m[2]) || (m[2].endsWith('^{}') && refname(m[2].slice(0, -3))))) throw new Error('malformed advertisement');
        return { ref: m[2], refSha: m[1] };
      });
      if (!advertised.length) throw new Error('empty advertisement');
    } catch (e) { return fail(1, e.message); }
    const proving = advertised.filter(r => r.ref.startsWith('refs/heads/'));
    const objects = new Map(), proofs = new Map(), skipped = new Set();
    const has = sha => { if (!objects.has(sha)) { try { objects.set(sha, goodResult(exists(sha))); } catch { objects.set(sha, false); } } return objects.get(sha); };
    const prove = sha => {
      if (proofs.has(sha)) return proofs.get(sha);
      let answer = { reason: 'not-on-remote' }, unknown = !proving.length;
      // Keep source and remote-tip checks separate, even if their SHA is identical.
      let source;
      try { source = goodResult(exists(sha)); } catch { source = false; }
      if (!source) answer = { reason: 'unknown' };
      else {
        for (const ref of proving) {
          if (!has(ref.refSha)) { skipped.add(ref.refSha); unknown = true; continue; }
          let r;
          try { r = ancestor(sha, ref.refSha); } catch { unknown = true; continue; }
          if (goodResult(r)) { answer = { evidence: { sha, ...ref } }; break; }
          if (!r || r.error || r.signal || r.status !== 1) unknown = true;
        }
        if (!answer.evidence && unknown) answer = { reason: 'unknown' };
      }
      proofs.set(sha, answer); return answer;
    };
    emit({ kind: 'plan', root, repo, pending, advertisedRefs: advertised.length, provingRefs: proving.length, entries: candidates.length, indexRows: indexed.length });
    const summary = { kind: 'summary', prunable: { count: 0, kb: 0 }, byReason: {}, byPool: {} };
    for (const c of candidates) {
      let reason = c.layout, detail, evidence = [], tree = { blocks: 0, partial: false };
      try {
        const stat = lstatSync(c.path);
        if (stat.isSymbolicLink()) reason = 'symlink';
        if (!reason) tree = walk(c.path, uid);
        if (!reason && (!tree.owned || c.poolUid !== uid)) reason = 'not-owned';
        if (!reason && tree.internalLink) reason = 'internal-symlink';
        const matches = indexed.filter(r => typeof r.outDir === 'string' && resolve(r.outDir) === c.path);
        const row = matches[0];
        if (!reason && matches.length !== 1) reason = matches.length ? 'ambiguous-row' : 'no-index-row';
        if (!reason) {
          const times = [clocks(c.stamp), Date.parse(row.ts), ...tree.times];
          if (times.some(t => !Number.isFinite(t) || t > now.getTime())) reason = 'bad-clock';
          else if (tree.partial || times.some(t => now.getTime() - t < RETENTION)) reason = 'young';
        }
        if (!reason) {
          const shas = new Set(); let malformed = false, payload = false;
          const add = sha => { if (!SHA.test(sha)) malformed = true; else shas.add(sha); };
          if (row.head != null) add(row.head);
          if (Object.hasOwn(row, 'snapshots')) {
            if (!Array.isArray(row.snapshots)) malformed = true;
            else for (const s of row.snapshots) {
              if (!object(s)) { malformed = true; continue; }
              add(s.headSha);
              if (s.wipSha !== null) add(s.wipSha);
              for (const key of ['litter', 'nestedRepos']) if (Object.hasOwn(s, key) && (!Array.isArray(s[key]) || s[key].length)) payload = true;
            }
          }
          for (const key of ['litter', 'nestedRepos']) if (Object.hasOwn(row, key) && (!Array.isArray(row[key]) || row[key].length)) payload = true;
          for (const name of readdirSync(c.path)) {
            const path = join(c.path, name), s = lstatSync(path);
            const m = /^lane-\d+(?:\.wt-[A-Za-z0-9._-]+)?\.(bundle|uncommitted\.patch|unpushed\.txt)$/.exec(name);
            if (!s.isFile() || !m) { payload = true; continue; }
            if (m[1] === 'uncommitted.patch' && s.size) payload = true;
            if (m[1] === 'bundle') {
              const b = parseBundleHeader(path);
              if (!b.ok) { malformed = true; detail = b.reason; }
              else b.heads.forEach(add);
            }
          }
          const named = [c.stamp, `${c.pool}/${c.stamp}`].some(n => pendingText.includes(n.toLowerCase()))
            || [...shas].some(sha => pendingText.includes(sha) || (pendingText.match(/[0-9a-f]{7,40}/g) ?? []).some(token => sha.startsWith(token)));
          if (payload) reason = 'uncommitted-payload';
          else if (malformed) reason = 'unknown';
          else if (named) reason = 'named';
          else if (!shas.size) reason = 'no-commit';
          else for (const sha of shas) {
            const proof = prove(sha);
            if (proof.reason) { reason = proof.reason; break; }
            evidence.push(proof.evidence);
          }
        }
      } catch (e) { reason = 'unknown'; detail = e.code === 'ENOENT' ? 'vanished' : 'unreadable'; }
      reason ??= 'eligible';
      const kb = Math.ceil(tree.blocks / 2), decision = reason === 'eligible' ? 'prune' : 'keep';
      emit({ kind: 'entry', pool: c.pool, stamp: c.stamp, outDir: c.path, decision, reason, ...(detail ? { detail } : {}), kb, kbPartial: tree.partial, evidence });
      if (!Object.hasOwn(summary.byReason, reason)) summary.byReason[reason] = { count: 0, kb: 0 };
      summary.byReason[reason].count++; summary.byReason[reason].kb += kb;
      if (!Object.hasOwn(summary.byPool, c.pool)) Object.defineProperty(summary.byPool, c.pool, { value: { prunable: 0, kept: 0 }, enumerable: true });
      summary.byPool[c.pool][decision === 'prune' ? 'prunable' : 'kept']++;
      if (decision === 'prune') { summary.prunable.count++; summary.prunable.kb += kb; }
    }
    emit({ ...summary, skippedRefs: skipped.size, gitCalls });
    return { exit: 0, rows };
  } catch (e) { return fail(emitted ? 1 : 2, `planning failed: ${e.message}`); }
  finally { if (logFd !== undefined) closeSync(logFd); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = run().exit;
