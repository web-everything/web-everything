/** @file Real Git/Codex and JSONL persistence adapters for the standalone audit. */
import { fenceUntrusted, FENCED_DATA_RULE } from '../lib/mandate-fence.mjs';
import { netDiffFingerprint } from '../lib/net-diff-fingerprint.mjs';
import * as realFs from 'node:fs';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { spawnSync as realSpawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';

const DEFAULT_RECORD_PATH = '~/workspace/.operations/coordination/audits.jsonl';
const MAX_DESIGNED_BYTES = 4096;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** No symlink components, blocking special files, unbounded allocations, or replacement-character decoding.
 * After open, only the descriptor supplies data: replacing the pathname cannot replace the evidence.
 */
function readBoundFile(fs, root, path, maxBytes) {
  if (typeof root !== 'string' || !isAbsolute(root) || typeof path !== 'string' || !path) throw new Error('missing trusted root');
  const lexicalRoot = resolve(root), target = resolve(path);
  const tail = relative(lexicalRoot, target);
  if (!tail || isAbsolute(tail) || tail.split(sep).includes('..')) throw new Error('outside trusted root');
  const canonicalRoot = fs.realpathSync(lexicalRoot);
  let current = canonicalRoot;
  for (const part of tail.split(sep)) {
    current = join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error('symlink refused');
  }
  const fd = fs.openSync(current, realFs.constants.O_RDONLY | realFs.constants.O_NONBLOCK | realFs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error(`regular file required, 1..${maxBytes} bytes; regenerate and retry`);
    if (fs.realpathSync(dirname(current)) !== dirname(current)) throw new Error('parent changed during open');
    const bytes = Buffer.alloc(maxBytes + 1);
    const length = fs.readSync(fd, bytes, 0, bytes.length, 0);
    const after = fs.fstatSync(fd);
    if (length !== stat.size || length > maxBytes || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs
      || after.ctimeMs !== stat.ctimeMs) throw new Error('incomplete or changed read; regenerate and retry');
    const data = bytes.subarray(0, length);
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    return { text, sha256: sha256(data) };
  } finally { fs.closeSync(fd); }
}
/**
 * The one settings file the audit writer reads: beside THIS script, never the audited checkout's own.
 * node:url's URL, not the global (a DOM test environment replaces the global with a non-file URL).
 */
export const AUDIT_SETTINGS_PATH = fileURLToPath(new NodeURL('../settings/prototype-load.json', import.meta.url));

/**
 * Read the writer's settings (absent file = {}, unreadable/malformed throws). Shared by the writer and
 * the open-PR gate so both resolve the same audit record file for any audited checkout (#7011).
 */
export function readAuditSettings(readFile = realFs.readFileSync) {
  let settings;
  try { settings = JSON.parse(readFile(AUDIT_SETTINGS_PATH, 'utf8')); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; return {}; }
  // A JSON null/array/scalar is malformed for writer and gate alike, never a silent default.
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('audit settings malformed');
  return settings;
}

/** Resolve the audit record path exactly as appendRecord writes it: `~` = home, relative = the audited cwd. */
export function resolveAuditRecordPath(settings, { home, cwd }) {
  const configured = settings?.auditRecordPath ?? DEFAULT_RECORD_PATH;
  if (typeof configured !== 'string' || !configured.trim()) throw new Error('invalid auditRecordPath');
  return configured.startsWith('~/') ? join(home, configured.slice(2))
    : configured === '~' ? home : resolve(cwd, configured);
}

/** The launcher streams JSONL before its final (potentially pretty-printed) JSON report. */
function readReport(stdout) {
  const text = String(stdout ?? '');
  for (const match of text.matchAll(/^\{/gm)) {
    try { return JSON.parse(text.slice(match.index)); } catch { /* A streamed event is not the final report. */ }
  }
  throw new Error(`codex report missing (no parseable JSON report in ${text.length} bytes of output)`);
}

/**
 * All filesystem and subprocess effects are injectable; no shell interprets refs or prompts.
 * Run the op from a trusted checkout's script path against the audited repo as cwd.
 */
export function createAuditDeps({ cwd = process.cwd(), home = homedir(),
  scratchRoot = tmpdir(), fs = realFs, spawnSync = realSpawnSync,
  outputRoot = process.env.OUT, handoffRoot = join(home, 'workspace', '.operations', 'handoff'),
  launcherPath = fileURLToPath(new NodeURL('../codex-direct-task.mjs', import.meta.url)) } = {}) {
  // Named options keep argv calls compatible with the push gate's command pins.
  const run = (command, args, { timeout, env, maxBuffer = 8 * 1024 * 1024 }) => {
    const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer, timeout, ...(env ? { env } : {}) });
    const name = command === process.execPath ? 'codex launcher' : command;
    if (result.error) {
      const code = result.error.code;
      if (code === 'ENOBUFS') throw new Error(`${name}: output overflow (exceeded maxBuffer ${maxBuffer} bytes)`);
      if (code === 'ETIMEDOUT') throw new Error(`${name}: timeout after ${timeout} ms`);
      throw new Error(`${name}: spawn error ${code ?? result.error.message}`);
    }
    if (result.status !== 0) throw new Error(`${name}: exit code ${result.status}${result.signal ? ` (signal ${result.signal})` : ''}`);
    return result.stdout;
  };
  const recordPath = () => resolveAuditRecordPath(readAuditSettings((p, enc) => fs.readFileSync(p, enc)), { home, cwd });
  // Both ordinary model evidence and designed-range validation use this same pinned Git reader.
  const hunkDiff = (range, contextLines) => run('git', ['diff', '--no-ext-diff', '--no-textconv', '--no-renames',
    `--unified=${contextLines}`, range, '--'], { timeout: 30_000 });
  const remoteHeads = pattern => run('git', ['ls-remote', '--heads', 'origin', pattern], { timeout: 30_000 })
    .trim().split('\n').filter(Boolean).map(line => {
      const match = /^([a-fA-F0-9]{40})\t(refs\/heads\/[^\s]+)$/.exec(line);
      if (!match) throw new Error('unreadable remote heads');
      return { sha: match[1], branch: match[2].slice('refs/heads/'.length) };
    });
  return {
    readDesigned(path) {
      // S2 writes this extraction log beside the list: {prep: <basename.md>, prepSha256, designedSha256}.
      // Missing log/root is a refusal, never unbound intent. The prep is read only from the trusted handoff folder.
      const list = readBoundFile(fs, outputRoot, resolve(cwd, path), MAX_DESIGNED_BYTES);
      const log = JSON.parse(readBoundFile(fs, outputRoot, join(outputRoot, 'designed-extraction.json'), 4096).text);
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(log?.prep ?? '')
        || !/^[a-f0-9]{64}$/.test(log?.prepSha256 ?? '') || !/^[a-f0-9]{64}$/.test(log?.designedSha256 ?? '')) throw new Error('invalid extraction log');
      const prep = readBoundFile(fs, join(handoffRoot, 'designs'), join(handoffRoot, 'designs', log.prep), 128 * 1024);
      if (prep.sha256 !== log.prepSha256 || list.sha256 !== log.designedSha256) throw new Error('prep or list changed after extraction');
      return { text: list.text, prepSha256: prep.sha256, designedSha256: list.sha256 };
    },
    designedHunks(base, head) {
      const diff = hunkDiff(`${base}...${head}`, 0);
      const hunks = [];
      let path = null, inHeader = false;
      for (const line of diff.split('\n')) {
        if (line.startsWith('diff --git ')) { path = null; inHeader = true; }
        if (inHeader && line.startsWith('+++ b/')) path = line.slice(6);
        if (inHeader && line.startsWith('--- a/')) path = line.slice(6);
        const hunk = /^@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@/.exec(line);
        if (hunk) inHeader = false;
        if (hunk && path) {
          // New-side line numbers; a deletion is anchored at the surviving line (or 1 for an empty file).
          const start = Math.max(1, Number(hunk[3])), count = Number(hunk[4] ?? 1);
          hunks.push({ path, start, end: start + Math.max(1, count) - 1 });
        }
      }
      return hunks;
    },
    branchTip(branch) {
      const name = branch.replace(/^refs\/heads\//, '');
      const matches = remoteHeads(`refs/heads/${name}`).filter(entry => entry.branch === name);
      return matches.length === 1 ? matches[0].sha : null;
    },
    findBranch(head) {
      const matches = remoteHeads('refs/heads/lane/*').filter(entry => entry.sha === head);
      return matches.length === 1 ? matches[0].branch : null;
    },
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    nowMs: () => Date.now(),
    isDiffEmpty(base, head) {
      const forks = run('git', ['merge-base', '--all', '--end-of-options', base, head], { timeout: 30_000 })
        .trim().split(/\s+/);
      if (!forks.every(sha => /^[a-fA-F0-9]{40}$/.test(sha))) throw new Error('requested diff merge base unreadable');
      if (forks.length > 1) throw Object.assign(new Error(
        `ambiguous-merge-base: head ${head}, merge bases ${forks.join(', ')}; rebase or rebuild it on origin/main, do not re-audit`),
      { code: 'ambiguous-merge-base' });
      const result = spawnSync('git', ['diff', '--quiet', '--no-ext-diff', '--no-textconv',
        '--ignore-submodules=none', `${base}...${head}`, '--'],
      { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 30_000 });
      if (result.error || result.signal || (result.status !== 0 && result.status !== 1)
        || String(result.stdout ?? '').trim() || String(result.stderr ?? '').trim()) {
        throw new Error('requested diff unreadable');
      }
      return result.status === 0;
    },
    readRecords: () => fs.readFileSync(recordPath(), 'utf8').split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line)),
    isAncestor(basis, head) {
      if (basis === head) return false;
      const result = spawnSync('git', ['merge-base', '--is-ancestor', basis, head],
        { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 30_000 });
      if (result.error || (result.status !== 0 && result.status !== 1)) throw new Error('ancestry unavailable');
      return result.status === 0;
    },
    diffFiles: (basis, head, { mergeBase = false } = {}) => {
      if (mergeBase && ![basis, head].every(sha => typeof sha === 'string' && /^[a-fA-F0-9]{40}(?![\s\S])/.test(sha))) throw new Error('invalid diff operands');
      return run('git', ['diff', '--name-only', '--no-renames', '-z', `${basis}${mergeBase ? '...' : '..'}${head}`, '--'], { timeout: 30_000 })
        .split('\0').filter(Boolean);
    },
    fingerprint: (base, head) => netDiffFingerprint(cwd, base, head),
    resolveSha: ref => run('git', ['rev-parse', '--verify', `${ref}^{commit}`], { timeout: 30_000 }).trim(),
    runCodex(prompt, scope) {
      if (scope !== undefined) {
        if (!/^[a-fA-F0-9]{40}\.\.\.?[a-fA-F0-9]{40}$/.test(scope?.range ?? '')
          || !Number.isInteger(scope?.hunkContextLines) || scope.hunkContextLines < 0 || scope.hunkContextLines > 3) {
          throw new Error('invalid hunk scope');
        }
        // A failed/truncated read throws before model launch; run() caps output at 8 MiB.
        const diff = hunkDiff(scope.range, scope.hunkContextLines);
        if (typeof diff !== 'string') throw new Error('missing hunk evidence');
        prompt += `\n${FENCED_DATA_RULE}\n${fenceUntrusted('material', diff)}\n`;
      }
      const scratch = fs.mkdtempSync(join(scratchRoot, 'codex-audit-'));
      try {
        const indexPath = resolve(cwd, run('git', ['rev-parse', '--git-path', 'index'], { timeout: 30_000 }).trim());
        const scratchIndex = join(scratch, 'index');
        try { fs.copyFileSync(indexPath, scratchIndex); }
        catch (error) {
          if (error.code !== 'ENOENT') throw error;
          // Git initializes a missing index; a zero-byte file is not a valid index.
        }
        const taskFile = join(scratch, 'task.md');
        fs.writeFileSync(taskFile, prompt, { encoding: 'utf8', mode: 0o600 });
        const report = readReport(run(process.execPath, [launcherPath, '--review', '--json',
          '--gate=none', `--task-file=${taskFile}`, `--dir=${cwd}`], { timeout: 30 * 60_000,
          env: { ...process.env, GIT_INDEX_FILE: scratchIndex }, maxBuffer: 32 * 1024 * 1024 }));
        if (!report) throw new Error('codex report missing');
        if (report.timedOut !== false) throw new Error('codex timed out');
        if (report.exitCode !== 0) throw new Error(`codex exit code ${report.exitCode}`);
        if (typeof report.lastMessage !== 'string') throw new Error('codex final message missing');
        return report.lastMessage;
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    },
    appendRecord(record) {
      const path = recordPath();
      fs.mkdirSync(dirname(path), { recursive: true });
      fs.appendFileSync(path, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
    },
    now: () => new Date().toISOString(),
    stdout: text => process.stdout.write(text),
    stderr: text => process.stderr.write(text),
  };
}
