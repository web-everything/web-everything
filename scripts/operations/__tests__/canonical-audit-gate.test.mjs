import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { classifySubmit, describeSubmit } from '../open-pr.mjs';
import { blocker, formatBlockers } from '../../lib/open-pr-preflight.mjs';
import { checkCanonicalAuditForOpen } from '../canonical-audit-gate.mjs';
import { QUESTION_HASH } from '../codex-audit.mjs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const isolatedPolicy = vi.hoisted(() => ({ active: false }));
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readFileSync: (path, ...args) => isolatedPolicy.active && String(path).endsWith('settings/codex-audit.json')
    ? '{"audit":{}}' : actual.readFileSync(path, ...args) };
});

// The audit writer (codex-audit-io.mjs) reads the settings beside its own script; the gate must read the
// same file, never <target repo>/scripts/settings (a sibling repo has none).
const WRITER_SETTINGS = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'settings', 'prototype-load.json');

const sha = 'a'.repeat(40), base = 'b'.repeat(40), other = 'c'.repeat(40);
const ref = 'lane/audit-gate';
const green = { head: sha, base, questionHash: QUESTION_HASH, at: '2026-11-17T00:00:00Z', verdict: 'NOT WEAKENED', findings: [] };
const weak = { ...green, verdict: 'WEAKENED', findings: ['missing guard'] };
const waiver = { ref, sha, ruling: 'R123', findings: weak.findings };

describe('empty net diff admission', () => {
  let root, prefs;
  const fp = 'd'.repeat(64);
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'empty-net-diff-'));
    prefs = join(root, 'preferences.json');
    writeFileSync(prefs, '{}');
    writeFileSync(join(root, 'writer.json'), JSON.stringify({ auditRecordPath: join(root, 'audit.jsonl') }));
    writeFileSync(join(root, 'audit.jsonl'), [green, { ...green, head: other, fingerprint: fp }].map(JSON.stringify).join('\n'));
    vi.stubEnv('HOME', root);
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', prefs);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-18T00:00:00Z'));
    isolatedPolicy.active = true;
  });
  afterEach(() => {
    isolatedPolicy.active = false;
    vi.useRealTimers();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  function probe({ empty = false, quietError, fork = base, fingerprintDiff = '+change', fetchError, fingerprint } = {}) {
    const events = [];
    const exec = vi.fn((command, args, options) => {
      expect(command).toBe('git');
      expect(args.slice(0, 2)).toEqual(['-C', root]);
      events.push(args[2]);
      if (args[2] === 'rev-parse') return sha;
      if (args[2] === 'merge-base') return fork;
      if (args[2] === 'diff' && args.includes('--quiet')) {
        expect(options).toMatchObject({ timeout: 30_000, maxBuffer: expect.any(Number) });
        if (quietError) throw quietError;
        if (!empty) throw Object.assign(new Error('different'), { status: 1 });
        return '';
      }
      if (args[2] === 'diff') return fingerprintDiff;
      throw new Error(`unexpected git call: ${args.join(' ')}`);
    });
    const fetchMain = vi.fn(() => { events.push('fetch'); if (fetchError) throw fetchError; });
    const readFile = vi.fn(path => readFileSync(path === WRITER_SETTINGS ? join(root, 'writer.json') : path, 'utf8'));
    const result = checkCanonicalAuditForOpen({ repo: root, ref: 'lane/fixture-empty', sha, exec, fetchMain,
      ancestor: () => true, env: { HOME: root, WE_PLATFORM_PREFERENCES_FILE: prefs }, readFile, warn: () => {},
      ...(fingerprint ? { liveFingerprint: fingerprint } : {}) });
    return { result, exec, fetchMain, readFile, events };
  }
  it('refuses an empty net diff before fingerprint lookup even with exact-head passing evidence', () => {
    const fingerprint = vi.fn(() => fp);
    const { result, exec, events } = probe({ empty: true, fingerprint });
    expect(result).toMatchObject({ ok: false, reason: 'empty-net-diff', record: null, sha });
    expect(result.message).toContain(sha);
    expect(result.message).toContain(base);
    expect(result.message).toContain('no net change against origin/main; nothing to open');
    expect(result.message).not.toContain('codex-audit');
    expect(fingerprint).not.toHaveBeenCalled();
    expect(events.indexOf('fetch')).toBeLessThan(events.indexOf('diff'));
    expect(exec).toHaveBeenCalledWith('git', ['-C', root, 'diff', '--quiet', '--no-ext-diff', '--no-textconv',
      '--ignore-submodules=none', '--end-of-options', base, sha], expect.any(Object));
  });
  it('keeps a non-empty exact-head audit on the normal admission path', () => {
    const fingerprint = vi.fn(() => fp);
    const { result, fetchMain } = probe({ fingerprint });
    expect(result).toMatchObject({ ok: true, sha, record: green });
    expect(fingerprint).toHaveBeenCalledOnce();
    expect(fetchMain).toHaveBeenCalledOnce();
  });
  it.each([
    ['git failed', Object.assign(new Error('bad diff'), { status: 128 })],
    ['timeout', Object.assign(new Error('timeout'), { code: 'ETIMEDOUT', status: 1 })],
    ['signal', Object.assign(new Error('killed'), { signal: 'SIGTERM', status: 1 })],
    ['unknown status', new Error('unknown')],
  ])('holds unreadable net diff evidence (%s) without fingerprint fallback', (_name, quietError) => {
    const fingerprint = vi.fn(() => fp);
    const { result } = probe({ quietError, fingerprint });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
    expect(result.message).toContain('net diff');
    expect(fingerprint).not.toHaveBeenCalled();
  });
  it.each(['', 'short', `${base}\n${other}`])('refuses an unresolved or ambiguous merge base %j', fork => {
    const fingerprint = vi.fn(() => fp);
    const { result, exec } = probe({ fork, fingerprint });
    expect(result).toMatchObject({ ok: false, reason: fork.includes('\n') ? 'ambiguous-merge-base' : 'canonical-audit-missing' });
    expect(exec.mock.calls.some(([, args]) => args.includes('diff'))).toBe(false);
    expect(fingerprint).not.toHaveBeenCalled();
  });
  it('does not inspect or admit a net diff after main refresh fails', () => {
    const fingerprint = vi.fn(() => fp);
    const { result, exec } = probe({ fetchError: new Error('offline'), fingerprint });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing' });
    expect(exec.mock.calls.some(([, args]) => args.includes('diff'))).toBe(false);
    expect(fingerprint).not.toHaveBeenCalled();
  });
  it('keeps a non-empty diff with a null fingerprint refused as a Git computation failure', () => {
    const { result } = probe({ fingerprintDiff: '' });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing' });
    expect(result.message).toContain('fingerprint could not be computed (git failed)');
    expect(result.message).not.toContain('empty fingerprint');
  });
  it('classifies the terminal refusal and gives rebuild advice without an audit loop', () => {
    const { result } = probe({ empty: true });
    const detail = formatBlockers([blocker('canonical-audit', result.reason, result.message, sha)]);
    const submitted = classifySubmit({ status: 3, stdout: JSON.stringify({ reason: result.reason, detail }) });
    expect(submitted).toMatchObject({ outcome: 'refused', reason: 'empty-net-diff' });
    expect(describeSubmit(submitted)).toMatchObject({ failed: true });
    expect(detail).toContain('the branch has no change against main (for example, a fix pass reverted the whole change); re-prep or rebuild, do not re-audit');
    expect(detail).not.toContain('codex-audit');
  });
  it('refuses a real criss-cross head by name and lists every merge base without an audit loop', () => {
    const at = '2026-11-18T00:00:00Z';
    const env = { PATH: process.env.PATH, HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root,
      WE_PLATFORM_PREFERENCES_FILE: prefs, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'no-global-config'),
      GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test',
      GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
      GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };
    const git = (args, input = '') => execFileSync('git', args, { cwd: root, env, input, encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024 }).trim();
    git(['init', '-q', '--initial-branch=main']);
    const tree = git(['mktree']);
    const commit = (message, parents = [], t = tree) => git(['commit-tree', t, ...parents.flatMap(p => ['-p', p])], message);
    const start = commit('start'), left = commit('left', [start]), right = commit('right', [start]);
    const mainHead = commit('main merge', [left, right]);
    const blob = git(['hash-object', '-w', '--stdin'], 'changed\n');
    const changedTree = git(['mktree'], `100644 blob ${blob}\tsample.txt\n`);
    const head = commit('branch merge', [right, left], changedTree);
    git(['update-ref', 'refs/remotes/origin/main', mainHead]);
    expect(git(['merge-base', '--all', 'origin/main', head]).split('\n').sort()).toEqual([left, right].sort());
    writeFileSync(join(root, 'audit.jsonl'), JSON.stringify({ ...green, head }));
    const fingerprint = vi.fn(() => fp), ancestor = vi.fn(() => true), fetchMain = vi.fn();
    const exec = vi.fn((command, args, options) => {
      expect(command).toBe('git');
      expect(args.slice(0, 2)).toEqual(['-C', root]);
      expect(options).toMatchObject({ timeout: 30_000, maxBuffer: expect.any(Number) });
      return execFileSync(command, args, { ...options, env });
    });
    const result = checkCanonicalAuditForOpen({ repo: root, ref: 'lane/fixture-criss-cross', sha: head, env,
      exec, fetchMain, ancestor, liveFingerprint: fingerprint, warn: () => {},
      readFile: path => readFileSync(path === WRITER_SETTINGS ? join(root, 'writer.json') : path, 'utf8') });
    expect(result).toMatchObject({ ok: false, reason: 'ambiguous-merge-base', record: null, sha: head });
    for (const sha of [head, left, right]) expect(result.message).toContain(sha);
    expect(result.message).not.toContain('codex-audit');
    expect(fetchMain).toHaveBeenCalledOnce();
    expect(fingerprint).not.toHaveBeenCalled();
    expect(ancestor).not.toHaveBeenCalled();
    expect(exec.mock.calls.some(([, args]) => args.includes('diff'))).toBe(false);
    const detail = formatBlockers([blocker('canonical-audit', result.reason, result.message, head)]);
    expect(detail).toContain('the branch has several merge bases with main; rebase or rebuild it on origin/main, do not re-audit');
    expect(detail).not.toContain('codex-audit');
    const submitted = classifySubmit({ status: 3, stdout: JSON.stringify({ reason: result.reason, detail }) });
    expect(submitted).toMatchObject({ outcome: 'refused', reason: 'ambiguous-merge-base' });
    expect(describeSubmit(submitted)).toMatchObject({ failed: true });
  });
});

function fixture({ records = [green], auditText, tool = {}, writerSettings, targetSettings, platform = {}, resolved = sha, fetchMain = () => {}, ancestor = () => true, readOverride, liveFingerprint = () => null, execOverride, auditAt = '/fixture-home/audit.jsonl', opsStore } = {}) {
  const reads = [], calls = [];
  const env = { HOME: '/fixture-home', WE_PLATFORM_PREFERENCES_FILE: '/fixture-prefs' };
  const enoent = () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error; };
  const readFile = (path) => {
    reads.push(path);
    if (readOverride) return readOverride(path);
    if (path === WRITER_SETTINGS) return writerSettings === null ? enoent() : writerSettings ?? JSON.stringify({ auditRecordPath: '~/audit.jsonl', ...tool });
    if (path === '/repo/scripts/settings/prototype-load.json' && targetSettings) return JSON.stringify(targetSettings);
    if (path === '/fixture-prefs') return JSON.stringify({ prototypeLoad: platform });
    if (path === '/fixture-home/workspace/.operations/coordination/ruled-weakened.jsonl' && opsStore !== undefined) return opsStore;
    if (path === auditAt) return auditText ?? records.map(r => JSON.stringify(r)).join('\n');
    const error = new Error('missing'); error.code = 'ENOENT'; throw error;
  };
  const result = checkCanonicalAuditForOpen({ repo: '/repo', ref, sha: 'aaaaaaa', env, readFile, fetchMain, ancestor, liveFingerprint,
    exec: (cmd, args) => { calls.push([cmd, args]);
      if (args.includes('--quiet')) throw Object.assign(new Error('fixture has changes'), { status: 1 });
      return execOverride ? execOverride(args, resolved) : resolved; } });
  return { result, reads, calls };
}
describe('canonical audit before opening a PR', () => {
  it('allows NOT WEAKENED on the exact resolved head and expands the configured path', () => {
    const { result, reads, calls } = fixture();
    expect(result).toMatchObject({ ok: true, sha, record: green });
    expect(reads).toContain('/fixture-home/audit.jsonl');
    expect(calls[0][1]).toEqual(['-C', '/repo', 'rev-parse', '--verify', '--end-of-options', 'aaaaaaa^{commit}']);
  });
  it('refuses missing evidence and names the exact command', () => {
    const { result } = fixture({ records: [] });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing' });
    expect(result.message).toContain(`no canonical codex-audit record for ${sha}`);
    expect(result.message).toContain(`node scripts/operations/run.mjs codex-audit --base=origin/main --head=${sha}`);
  });
  it('refuses unwaived WEAKENED with precise remediation', () => {
    const { result } = fixture({ records: [weak] });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
    expect(result.message).toContain('no ruledWeakened waiver matches ref+sha+findings');
  });
  it.each(['tool', 'platform'])('allows an exact ref+full sha+findings waiver from %s', layer => {
    expect(fixture({ records: [weak], [layer]: { ruledWeakened: [waiver] } }).result).toMatchObject({ ok: true, record: weak });
  });
  it.each([
    ['wrong ref', { ref: 'lane/elsewhere' }], ['wrong sha', { sha: other }],
    ['short sha', { sha: sha.slice(0, 7) }], ['different findings', { findings: ['different guard'] }],
  ])('refuses a waiver with %s', (_name, over) => {
    expect(fixture({ records: [weak], tool: { ruledWeakened: [{ ...waiver, ...over }] } }).result)
      .toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
  });
  it('refuses a green record for another head even with an identical fingerprint', () => {
    const fp = 'd'.repeat(64);
    expect(fixture({ records: [{ ...green, head: other, fingerprint: fp }], liveFingerprint: () => fp }).result)
      .toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
  });
  describe('merge-from-main carries the audit', () => {
    const fp = 'd'.repeat(64);
    const carried = { ...green, head: other, fingerprint: fp };
    const git = ({ parents = `${sha} ${other} ${'e'.repeat(40)}` } = {}) => (args, resolved) => {
      if (args.includes('rev-list')) { if (parents instanceof Error) throw parents; return parents; }
      return resolved;
    };
    it('accepts the audited head carried across a merge with an equal fingerprint', () => {
      expect(fixture({ records: [carried], liveFingerprint: () => fp, execOverride: git() }).result)
        .toMatchObject({ ok: true, sha, record: carried });
    });
    it('does not carry a waiver recorded for the audited head', () => {
      const weakCarried = { ...weak, head: other, fingerprint: fp };
      expect(fixture({ records: [weakCarried], tool: { ruledWeakened: [{ ...waiver, sha: other }] }, liveFingerprint: () => fp, execOverride: git() }).result)
        .toMatchObject({ ok: false });
    });
    it('refuses when the second parent is not in origin/main', () => {
      expect(fixture({ records: [carried], liveFingerprint: () => fp, execOverride: git(), ancestor: () => { throw new Error('no'); } }).result)
        .toMatchObject({ ok: false, reason: 'canonical-audit-missing' });
    });
    it.each([
      ['a non-merge head', { execOverride: git({ parents: `${sha} ${other}` }) }],
      ['an audited head that is the second parent', { execOverride: git({ parents: `${sha} ${'e'.repeat(40)} ${other}` }) }],
      ['an octopus merge', { execOverride: git({ parents: `${sha} ${other} ${'e'.repeat(40)} ${'f'.repeat(40)}` }) }],
      ['unreadable parents', { execOverride: git({ parents: new Error('boom') }) }],
      ['a different fingerprint', { execOverride: git(), liveFingerprint: () => 'f'.repeat(64) }],
      ['an unreadable fingerprint', { execOverride: git(), liveFingerprint: false }],
    ])('refuses %s', (_n, over) => {
      expect(fixture({ records: [carried], liveFingerprint: () => fp, ...over }).result)
        .toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
    });
    it('refuses a carried waiver when the head is not a merge', () => {
      const weakCarried = { ...weak, head: other, fingerprint: fp };
      expect(fixture({ records: [weakCarried], tool: { ruledWeakened: [{ ...waiver, sha: other }] }, liveFingerprint: () => fp,
        execOverride: git({ parents: sha }) }).result).toMatchObject({ ok: false });
    });
  });
  it('R995: a failed live-fingerprint lookup refuses and never falls back to an older exact-head pass', () => {
    const fp = 'd'.repeat(64);
    const records = [{ ...green, fingerprint: fp }, { ...weak, head: other, fingerprint: fp, at: '2026-11-17T01:00:00Z' }];
    const result = fixture({ records, liveFingerprint: false,
      execOverride: (args, resolved) => { if (args.includes('diff')) throw new Error('diff failed'); return resolved; } }).result;
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
    expect(result.message).toMatch(/cannot verify newer WEAKENED audits/);
    expect(result.message).toMatch(/codex-audit --base=origin\/main --head=/);
  });
  it('allows an audited local head before first branch publication', () => {
    const { result, calls } = fixture({
      records: [green, { ...green, head: other, fingerprint: 'd'.repeat(64) }], liveFingerprint: false,
      execOverride: (args, resolved) => {
        if (args.includes('fetch') && args.some(a => String(a).includes(ref))) throw new Error("couldn't find remote ref");
        if (args.includes('diff')) return 'diff --git a/docs/test.md b/docs/test.md\n+local documentation\n';
        return resolved;
      },
    });
    expect(result).toMatchObject({ ok: true, sha, record: green });
    expect(calls.some(([, args]) => args.includes('fetch') && args.some(a => String(a).includes(ref)))).toBe(false);
    expect(calls.some(([, args]) => args.includes('diff') && args.at(-1) === sha)).toBe(true);
  });
  it('a newer WEAKENED on another head with the same fingerprint hides an older pass', () => {
    const fp = 'd'.repeat(64);
    const records = [{ ...green, fingerprint: fp }, { ...weak, head: other, fingerprint: fp, at: '2026-11-17T01:00:00Z' }];
    expect(fixture({ records, liveFingerprint: evidence => { expect(evidence).toEqual(records); return fp; } }).result)
      .toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
  });
  it('an exact-head waiver cannot hide a newer carried WEAKENED record', () => {
    const fp = 'd'.repeat(64);
    const records = [{ ...weak, fingerprint: fp }, { ...weak, head: other, fingerprint: fp, at: '2026-11-17T01:00:00Z' }];
    expect(fixture({ records, tool: { ruledWeakened: [waiver] }, liveFingerprint: () => fp }).result)
      .toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
  });
  it.each(['before', 'after'])('refuses a truncated JSON line %s a valid pass and names recovery', position => {
    const lines = [JSON.stringify(green), '{"head":'];
    if (position === 'before') lines.reverse();
    const { result } = fixture({ auditText: lines.join('\n') });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
    expect(result.message).toContain('audit record file has an unreadable/truncated line');
    expect(result.message).toContain(`Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=${sha}`);
  });
  it('allows blank lines around valid JSON audit evidence', () => {
    expect(fixture({ auditText: `\r\n  \r\n${JSON.stringify(green)}\r\n\t\n` }).result)
      .toMatchObject({ ok: true, record: green });
  });
  it.each([
    ['invalid timestamp', { at: 'not-a-date' }],
    ['missing timestamp', { at: undefined }],
    ['contradictory findings', { findings: ['NOT WEAKENED'] }],
    ['hidden contradictory findings', { findings: ['\u001b[31mＮＯＴ ＷＥＡＫＥＮＥＤ\u001b[0m'] }],
    ['malformed findings', { findings: 'missing guard' }],
  ])('refuses %s negative evidence alongside an older pass', (_name, malformed) => {
    const { result } = fixture({ records: [green, { ...weak, at: '2026-11-17T01:00:00Z', ...malformed }] });
    expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
    expect(result.message).toContain('malformed');
    expect(result.message).toContain(`codex-audit --base=origin/main --head=${sha}`);
  });
  it.each(['before', 'after', 'carried', 'waived'])('malformed evidence refuses in the %s path', path => {
    const malformed = { ...weak, at: 'invalid', ...(path === 'carried' ? { head: other, fingerprint: 'd'.repeat(64) } : {}) };
    const records = path === 'before' ? [malformed, green] : [green, malformed];
    expect(fixture({ records, tool: path === 'waived' ? { ruledWeakened: [waiver] } : {}, liveFingerprint: () => 'd'.repeat(64) }).result)
      .toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
  });
  it.each([
    null, [], { ...weak, head: 'short' }, { ...weak, base: null },
    { ...weak, questionHash: QUESTION_HASH + '\n' }, { ...weak, fingerprint: 'not-a-fingerprint' },
    { ...weak, findings: [null] }, { ...weak, verdict: 'unknown' },
  ])('refuses malformed JSON record %j rather than falling back to a pass', record => {
    expect(fixture({ records: [green, record] }).result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
  });
  it('the latest canonical WEAKENED supersedes an older green audit', () => {
    expect(fixture({ records: [green, { ...weak, at: '2026-11-17T01:00:00Z' }] }).result.reason).toBe('canonical-audit-weakened');
  });
  it('a newer green canonical audit supersedes WEAKENED', () => {
    expect(fixture({ records: [weak, { ...green, at: '2026-11-17T01:00:00Z' }] }).result.ok).toBe(true);
  });
  it('failed main fetch refuses green evidence', () => {
    expect(fixture({ fetchMain: () => { throw new Error('offline'); } }).result.ok).toBe(false);
  });
  it('an audit base outside origin/main refuses', () => {
    expect(fixture({ ancestor: () => false }).result.ok).toBe(false);
  });
  it('unreadable audit evidence or settings fails closed', () => {
    expect(fixture({ readOverride: () => { throw new Error('unreadable'); } }).result.reason).toBe('canonical-audit-missing');
  });
  describe('operator ops-store waivers (ruled-weakened-add), the same layer prototype-load reads', () => {
    const opsEntry = { ...waiver, actor: 'operator', at: '2026-11-17T02:00:00Z', quote: 'waive it' };
    it('admits WEAKENED with an exact ops-store waiver', () => {
      expect(fixture({ records: [weak], opsStore: `${JSON.stringify(opsEntry)}\n` }).result).toMatchObject({ ok: true, record: weak });
    });
    it.each([['wrong sha', { sha: other }], ['missing quote', { quote: undefined }], ['different findings', { findings: ['other'] }]])(
      'an ops-store entry with %s grants nothing', (_name, over) => {
        expect(fixture({ records: [weak], opsStore: `${JSON.stringify({ ...opsEntry, ...over })}\n` }).result)
          .toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
      });
    it.each([['unset', undefined], ['blank', '  ']])('an %s HOME resolves ~ via the OS home, never a relative path', (_name, value) => {
      const reads = [];
      const record = JSON.stringify(green);
      const result = checkCanonicalAuditForOpen({ repo: '/repo', ref, sha, env: { HOME: value, WE_PLATFORM_PREFERENCES_FILE: '/fixture-prefs' },
        fetchMain: () => {}, ancestor: () => true, liveFingerprint: () => null,
        exec: (_command, args) => { if (args.includes('--quiet')) throw Object.assign(new Error('fixture has changes'), { status: 1 }); return sha; }, warn: () => {},
        readFile: path => { reads.push(path); if (path === WRITER_SETTINGS) return JSON.stringify({ auditRecordPath: '~/audit.jsonl' });
          if (path === '/fixture-prefs') return '{}'; if (path === join(homedir(), 'audit.jsonl')) return record;
          throw Object.assign(new Error('missing'), { code: 'ENOENT' }); } });
      expect(result).toMatchObject({ ok: true, record: green });
      expect(reads.every(p => p.startsWith('/'))).toBe(true);
    });
    it('a malformed ops-store line grants nothing', () => {
      expect(fixture({ records: [weak], opsStore: '{"ref":\n' }).result).toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
    });
  });
  describe('settings come from the audit writer, not the target checkout (sibling repos)', () => {
    it('admits audited evidence for a target checkout that has no scripts/settings file', () => {
      const { result, reads } = fixture();
      expect(result).toMatchObject({ ok: true, record: green });
      expect(reads).toContain(WRITER_SETTINGS);
      expect(reads).not.toContain('/repo/scripts/settings/prototype-load.json');
    });
    it("ignores the target checkout's own settings file (its path and waivers)", () => {
      const { result } = fixture({ records: [weak],
        targetSettings: { auditRecordPath: '/elsewhere.jsonl', ruledWeakened: [waiver] } });
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-weakened' });
    });
    it('uses the writer default record path when the writer settings file is absent', () => {
      expect(fixture({ writerSettings: null, auditAt: '/fixture-home/workspace/.operations/coordination/audits.jsonl' }).result)
        .toMatchObject({ ok: true, record: green });
    });
    it('resolves a relative auditRecordPath against the audited checkout, like the writer', () => {
      expect(fixture({ tool: { auditRecordPath: 'records/audit.jsonl' }, auditAt: '/repo/records/audit.jsonl' }).result)
        .toMatchObject({ ok: true, record: green });
    });
    it('ignores a platform auditRecordPath the writer never consults', () => {
      expect(fixture({ platform: { auditRecordPath: '/platform.jsonl' } }).result).toMatchObject({ ok: true, record: green });
    });
    it.each([['malformed JSON', '{not json'], ['blank path', JSON.stringify({ auditRecordPath: ' ' })],
      ['non-string path', JSON.stringify({ auditRecordPath: 7 })], ['JSON null', 'null'], ['JSON array', '[]']])('refuses unreadable writer settings: %s', (_name, text) => {
      expect(fixture({ writerSettings: text }).result).toMatchObject({ ok: false, reason: 'canonical-audit-missing' });
    });
  });
  it('a short unresolved source fails closed before any evidence read', () => {
    const { result, reads } = fixture({ resolved: 'aaaaaaa' });
    expect(result.ok).toBe(false); expect(reads).toEqual([]);
  });
});

describe('stacked base', () => {
  const CAUSES = {
    moved: 'stacked: base ref moved', pr: 'stacked: unreadable pr',
  };
  const at = '2020-01-01T00:00:00Z', parentRef = 'lane/p', childRef = 'lane/c';
  let root, repo, origin, env, git, main, parent, child;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stacked-audit-'));
    repo = join(root, 'work'); origin = join(root, 'origin.git');
    env = { PATH: process.env.PATH, HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_AUTHOR_NAME: 'stack-fixture', GIT_COMMITTER_NAME: 'stack-fixture',
      GIT_AUTHOR_EMAIL: ['t', 'example.test'].join(String.fromCharCode(64)),
      GIT_COMMITTER_EMAIL: ['t', 'example.test'].join(String.fromCharCode(64)),
      GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at,
      WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') };
    git = (args, cwd = repo) => execFileSync('git', args, { cwd, env, encoding: 'utf8',
      timeout: 5_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git(['init', '--bare', '--template=', '--initial-branch=main', origin], root);
    git(['init', '--template=', '--initial-branch=main', repo], root);
    writeFileSync(join(origin, 'objects', 'info', 'alternates'), `${join(repo, '.git', 'objects')}\n`);
    git(['remote', 'add', 'origin', origin]);
    commit('main', 'main.txt', 'main\n', 0); main = git(['rev-parse', 'HEAD']);
    publish('main', main);
    git(['checkout', '-b', parentRef]);
    commit('parent one', 'parent.txt', 'one\n', 1);
    commit('parent two', 'parent.txt', 'two\n', 2); parent = git(['rev-parse', 'HEAD']);
    publish(parentRef, parent);
    git(['checkout', '-b', childRef]);
    commit('child', 'child.txt', 'child\n', 3); child = git(['rev-parse', 'HEAD']);
    publish(childRef, child);
    vi.stubEnv('HOME', root);
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', env.WE_PLATFORM_PREFERENCES_FILE);
    vi.useFakeTimers(); vi.setSystemTime(new Date('2020-01-02T00:00:00Z'));
    isolatedPolicy.active = true;
  });
  afterEach(() => {
    isolatedPolicy.active = false; vi.useRealTimers(); vi.unstubAllEnvs();
    if (root) rmSync(root, { recursive: true, force: true });
  });
  function commit(message, file, contents, minute) {
    const date = `2020-01-01T00:${String(minute).padStart(2, '0')}:00Z`;
    env.GIT_AUTHOR_DATE = date; env.GIT_COMMITTER_DATE = date;
    writeFileSync(join(repo, file), contents);
    git(['add', '--', file]); git(['-c', 'commit.gpgSign=false', 'commit', '-m', message]);
  }
  function publish(branch, tip) {
    // Model local transport by updating the bare origin and its tracking ref; no network commands.
    git(['update-ref', `refs/heads/${branch}`, tip], origin);
    git(['update-ref', `refs/remotes/origin/${branch}`, tip]);
  }
  function record(head, base, over = {}) {
    return { ref: head === parent ? parentRef : childRef, head, base, verdict: 'NOT WEAKENED',
      findings: [], questionHash: QUESTION_HASH, at, ...over };
  }
  function parentPr() {
    return { number: 41, state: 'OPEN', headRefName: parentRef, headRefOid: parent,
      isCrossRepository: false, baseRefName: 'main' };
  }
  function probe({ baseRef, records = [record(parent, main), record(child, parent)], waivers = [],
    unreadable = false, readPrsByHead = vi.fn(() => [parentPr()]) } = {}) {
    const readFile = path => {
      if (path === WRITER_SETTINGS) return JSON.stringify({ auditRecordPath: join(root, 'audit.jsonl'), ruledWeakened: waivers });
      if (path === env.WE_PLATFORM_PREFERENCES_FILE) return '{}';
      if (path === join(root, 'audit.jsonl')) {
        if (unreadable) throw new Error('fixture ledger unreadable');
        return records.map(r => JSON.stringify(r)).join('\n');
      }
      throw Object.assign(new Error('fixture file absent'), { code: 'ENOENT' });
    };
    const exec = (command, args, options) => {
      expect(command).toBe('git'); expect(args.slice(0, 2)).toEqual(['-C', repo]);
      expect(['fetch', 'push', 'ls-remote']).not.toContain(args[2]);
      expect(options).toMatchObject({ timeout: 30_000, maxBuffer: expect.any(Number) });
      return execFileSync(command, args, { ...options, cwd: repo, env });
    };
    const ancestor = (a, b) => {
      try { git(['merge-base', '--is-ancestor', a, b]); return true; }
      catch (error) { if (error.status === 1 && !error.signal && !error.code) return false; throw error; }
    };
    const fetchMain = () => {
      for (const branch of ['main', parentRef, childRef]) {
        const tip = git(['rev-parse', '--verify', `refs/heads/${branch}`], origin);
        git(['update-ref', `refs/remotes/origin/${branch}`, tip]);
      }
    };
    return { result: checkCanonicalAuditForOpen({ repo, ref: childRef, sha: child, baseRef, env,
      exec, readFile, ancestor, fetchMain, readPrsByHead, liveFingerprint: () => null, warn: () => {} }), readPrsByHead };
  }
  it("a stacked PR passes on a NOT WEAKENED audit against its parent's audited head [red]", () => {
    const records = [record(parent, main), record(child, parent)];
    const { result } = probe({ baseRef: parentRef, records });
    expect(result).toEqual({ ok: true, reason: null, message: '', record: records[1], sha: child });
  });
  it('T2 a stacked PR passes when its weakened parent has an exact ruled waiver [red]', () => {
    const records = [record(parent, main, { verdict: 'WEAKENED', findings: ['missing guard'] }), record(child, parent)];
    const waivers = [{ ref: parentRef, sha: parent, findings: ['missing guard'], ruling: 'R123' }];
    const { result } = probe({ baseRef: parentRef, records, waivers });
    expect(result).toEqual({ ok: true, reason: null, message: '', record: records[1], sha: child });
  });
  it('T7g refuses the live moved parent tip despite the PR reader holding its old head [red]', () => {
    const records = [record(parent, main), record(child, parent)], stalePr = parentPr();
    git(['checkout', parentRef]); commit('parent moved', 'parent.txt', 'three\n', 4);
    const moved = git(['rev-parse', 'HEAD']); publish(parentRef, moved);
    expect(git(['rev-parse', `origin/${parentRef}`])).not.toBe(stalePr.headRefOid);
    const { result } = probe({ baseRef: parentRef, records, readPrsByHead: vi.fn(() => [stalePr]) });
    expect(result.reason).toBe(CAUSES.moved);
    expect(result.ok).toBe(false); expect(result.record).toBeNull(); expect(result.sha).toBe(child);
    expect(result.message).toEqual(expect.stringMatching(/\S/));
  });
  it('T12g refuses a throwing PR reader with its exact unreadable cause [red]', () => {
    const { result } = probe({ baseRef: parentRef, readPrsByHead: vi.fn(() => { throw new Error('PR read timed out'); }) });
    expect(result.reason).toBe(CAUSES.pr);
    expect(result.ok).toBe(false); expect(result.record).toBeNull(); expect(result.sha).toBe(child);
    expect(result.message).toEqual(expect.stringMatching(/\S/));
  });
  // Frozen against production base 7637549ed77c21c765d597d23d6cf2e87e1374a5.
  // Tips come from real rev-parse in the fixed-identity, fixed-date fixture above.
  it.each([undefined, 'main'])('T13 uncovered parent audit with baseRef %j preserves the absent refusal [baseline]', baseRef => {
    const { result, readPrsByHead } = probe({ baseRef, records: [record(child, parent)] });
    expect(result).toEqual({ ok: false, reason: 'canonical-audit-missing', record: null,
      sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
      message: 'no canonical codex-audit record for f972d81e9331de990ca6a5a1706359ee743a76be with coverage of origin/main. Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=f972d81e9331de990ca6a5a1706359ee743a76be, then retry opening the PR.' });
    expect(readPrsByHead).not.toHaveBeenCalled();
  });
  const baselineCases = [
    { name: 'covered NOT WEAKENED', input: () => ({ records: [record(child, main)] }),
      expected: { ok: true, reason: null, message: '', sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        record: { ref: 'lane/c', head: 'f972d81e9331de990ca6a5a1706359ee743a76be',
          base: 'fc10817be8bb13c8de67d2d0609a996c94b52bc4', verdict: 'NOT WEAKENED', findings: [],
          questionHash: QUESTION_HASH, at: '2020-01-01T00:00:00Z' } } },
    { name: 'uncovered NOT WEAKENED', input: () => ({ records: [record(child, parent)] }),
      expected: { ok: false, reason: 'canonical-audit-missing', record: null,
        sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        message: 'no canonical codex-audit record for f972d81e9331de990ca6a5a1706359ee743a76be with coverage of origin/main. Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=f972d81e9331de990ca6a5a1706359ee743a76be, then retry opening the PR.' } },
    { name: 'covered WEAKENED unwaived',
      input: () => ({ records: [record(child, main, { verdict: 'WEAKENED', findings: ['missing guard'] })] }),
      expected: { ok: false, reason: 'canonical-audit-weakened', record: null,
        sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        message: 'latest canonical audit for f972d81e9331de990ca6a5a1706359ee743a76be is WEAKENED and no ruledWeakened waiver matches ref+sha+findings. Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=f972d81e9331de990ca6a5a1706359ee743a76be, then retry opening the PR.' } },
    { name: 'covered WEAKENED exact waiver', input: () => ({
      records: [record(child, main, { verdict: 'WEAKENED', findings: ['missing guard'] })],
      waivers: [{ ref: childRef, sha: child, findings: ['missing guard'], ruling: 'R123' }] }),
      expected: { ok: true, reason: null, message: '', sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        record: { ref: 'lane/c', head: 'f972d81e9331de990ca6a5a1706359ee743a76be',
          base: 'fc10817be8bb13c8de67d2d0609a996c94b52bc4', verdict: 'WEAKENED', findings: ['missing guard'],
          questionHash: QUESTION_HASH, at: '2020-01-01T00:00:00Z' } } },
    { name: 'no record for sha', input: () => ({ records: [record(parent, main)] }),
      expected: { ok: false, reason: 'canonical-audit-missing', record: null,
        sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        message: 'no canonical codex-audit record for f972d81e9331de990ca6a5a1706359ee743a76be with coverage of origin/main. Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=f972d81e9331de990ca6a5a1706359ee743a76be, then retry opening the PR.' } },
    { name: 'unreadable ledger', input: () => ({ unreadable: true }),
      expected: { ok: false, reason: 'canonical-audit-missing', record: null,
        sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        message: 'no canonical codex-audit record for f972d81e9331de990ca6a5a1706359ee743a76be (audit evidence or settings unreadable). Run node scripts/operations/run.mjs codex-audit --base=origin/main --head=f972d81e9331de990ca6a5a1706359ee743a76be, then retry opening the PR.' } },
  ];
  // Twelve rows; each complete frozen result applies once to each non-stacked base spelling.
  it.each(baselineCases.flatMap(row => [undefined, 'main'].map(baseRef => ({ ...row, baseRef }))))(
    'T16 $name with baseRef $baseRef [baseline]', ({ input, baseRef, expected }) => {
      const { result, readPrsByHead } = probe({ ...input(), baseRef });
      expect(result).toEqual(expected); expect(readPrsByHead).not.toHaveBeenCalled();
    });
  it('T22 merging the parent into main preserves the full pass object without a PR read [baseline]', () => {
    git(['checkout', 'main']); env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = '2020-01-01T00:04:00Z';
    git(['-c', 'commit.gpgSign=false', 'merge', '--no-ff', '-m', 'merge parent', parentRef]);
    publish('main', git(['rev-parse', 'HEAD']));
    const { result, readPrsByHead } = probe({ baseRef: 'main', records: [record(child, parent)] });
    expect(result).toEqual({ ok: true, reason: null, message: '', sha: 'f972d81e9331de990ca6a5a1706359ee743a76be',
      record: { ref: 'lane/c', head: 'f972d81e9331de990ca6a5a1706359ee743a76be',
        base: 'daee5d06285f98f864dd95acdef80923c52512cd', verdict: 'NOT WEAKENED', findings: [],
        questionHash: QUESTION_HASH, at: '2020-01-01T00:00:00Z' } });
    expect(readPrsByHead).not.toHaveBeenCalled();
  });
});
