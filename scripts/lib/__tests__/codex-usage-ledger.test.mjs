import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, utimesSync, symlinkSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendCodexUsage, readCodexBurnRate, codexUsageLedgerPath, codexRunTokens, readCodexQuota, withCodexUsage, appendAgyUsage, agyUsageLedgerPath } from '../codex-usage-ledger.mjs';
import { aggregateCodexUsage, readCodexUsageReport, parseSince, formatCodexUsageReport } from '../../codex-usage-report.mjs';
import * as procRead from '../proc-read.mjs';
import * as fs from 'node:fs';
import { recentCapacityRates } from '../provider-capacity-io.mjs';

// Install wrappers before the ledger captures named imports. Replacing namespace
// properties with spyOn later does not replace those captured function references.
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, openSync: vi.fn(actual.openSync), readSync: vi.fn(actual.readSync),
    readFileSync: vi.fn(actual.readFileSync) };
});

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

// Exercise the real snapshot and filesystem without writing a Git directory.
function snapshotGit(state = {}) {
  return vi.spyOn(procRead, 'readGit').mockImplementation(args => {
    if (args.includes('rev-parse')) return state.head ?? 'head';
    if (args.includes('diff')) return state.diff ?? '';
    if (args.includes('ls-files')) return args.includes('--stage') ? state.tracked ?? '' : state.untracked ?? '';
    if (args.includes('--get')) return state.remote ?? '';
    if (args.includes('config')) return state.config ?? '';
    throw Error('unexpected Git command');
  });
}

const fixture = (fn) => { const root = mkdtempSync(join(tmpdir(), 'codex-ledger-')); return Promise.resolve().then(() => fn(root)).finally(() => rmSync(root, { recursive: true, force: true })); };
const stdout = `${JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20, reasoning_output_tokens: 10 } })}\n`;

// Behavioural bound: evidence outside the final 256 KiB of a large rollout is never read; evidence inside is.
it.each([128, 9 * 1024 * 1024])('Codex rollout reader sees only the final 256 KiB of a rollout (size=%s)', size => fixture(root => {
  mkdirSync(join(root, 'sessions'));
  const path = join(root, 'sessions', 'rollout.jsonl');
  const event = JSON.stringify(quotaEvent('2026-11-19T12:00:00Z'));
  writeFileSync(path, `${event}\n`);
  truncateSync(path, size);
  const head = readCodexQuota({ CODEX_HOME: root });
  expect(head).toBeNull(); // zero padding (or truncation) hides the head event
  fs.appendFileSync(path, `\n${event}\n`);
  expect(readCodexQuota({ CODEX_HOME: root })?.used_percent).toBe(100);
}));

const quotaEvent = (timestamp, primary = {}, secondary) => ({ timestamp, type: 'event_msg', payload: {
  type: 'token_count', rate_limits: { limit_id: 'codex', primary: {
    used_percent: 100, resets_at: 2000000000, window_minutes: 300, ...primary,
  }, ...(secondary ? { secondary } : {}) },
} });

it('Codex quota returns only validated window fields, so camel-case extras cannot hide exhaustion', () => fixture(root => {
  mkdirSync(join(root, 'sessions'));
  const at = '2026-11-19T12:00:00Z';
  const secondary = { used_percent: 40, resets_at: 2000000000, window_minutes: 10080 };
  writeFileSync(join(root, 'sessions', 'rollout.jsonl'), JSON.stringify(quotaEvent(at,
    { usedPercent: 0, resetsAt: 1, extra: true }, { ...secondary, usedPercent: 0 })));
  const quota = readCodexQuota({ CODEX_HOME: root });
  expect(quota).toEqual({ used_percent: 100, resets_at: 2000000000, window_minutes: 300,
    secondary, at, mtime: fs.statSync(join(root, 'sessions', 'rollout.jsonl')).mtimeMs });
}));

it.each([undefined, 'invalid'])('Codex skips undated history (%s), but rejects malformed newest dated evidence', timestamp => fixture(root => {
  mkdirSync(join(root, 'sessions'));
  const path = join(root, 'sessions', 'rollout.jsonl');
  const valid = quotaEvent('2026-11-19T12:00:00Z');
  writeFileSync(path, [quotaEvent(timestamp), valid, quotaEvent(timestamp)].map(JSON.stringify).join('\n'));
  expect(readCodexQuota({ CODEX_HOME: root })?.used_percent).toBe(100);
  writeFileSync(path, [valid, quotaEvent('2026-11-19T12:01:00Z', { used_percent: 'bad' })].map(JSON.stringify).join('\n'));
  expect(readCodexQuota({ CODEX_HOME: root })).toBeNull();
}));

it('Codex reads only the eight newest rollout files by mtime, then orders their events by timestamp', () => fixture(async root => {
  mkdirSync(join(root, 'sessions'));
  const paths = Array.from({ length: 10 }, (_, i) => {
    const path = join(root, 'sessions', `${i}.jsonl`);
    // Excluded old files have newer events; among eligible files the oldest mtime wins.
    const timestamp = new Date(Date.parse('2026-11-19T12:00:00Z') - i * 1000).toISOString();
    writeFileSync(path, JSON.stringify(quotaEvent(timestamp, { used_percent: i })));
    utimesSync(path, 1000 + i, 1000 + i);
    return path;
  });
  // Files 0 and 1 are the two oldest by mtime and carry the newest events; they must be ignored.
  expect(paths).toHaveLength(10);
  expect(readCodexQuota({ CODEX_HOME: root })?.used_percent).toBe(2);
}));

it('ledger readers enforce their 8 MiB and 256 KiB tail byte limits and offsets', () => fixture(root => {
  const path = join(root, 'large-ledger.jsonl');
  writeFileSync(path, '');
  const size = 9 * 1024 * 1024;
  truncateSync(path, size);
  const read = vi.fn((...args) => fs.readSync(...args));
  const now = Date.parse('2026-11-20T15:00:00Z');
  readCodexBurnRate({ env: { WE_CODEX_USAGE_LEDGER: path }, now, read,
    window: { usedPercent: 20, resetsAt: now + 24 * 3600000, lengthHours: 168 } });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0].slice(2)).toEqual([0, 8 * 1024 * 1024, size - 8 * 1024 * 1024]);
  read.mockClear();
  recentCapacityRates(path, now, { read });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0].slice(2)).toEqual([0, 256 * 1024, size - 256 * 1024]);
}));

describe('Codex usage ledger', () => {
  it('reuses the central conveyor root and honors the explicit override', () => {
    expect(codexUsageLedgerPath({ WE_DAEMON_STATE_DIR: 'state' })).toBe(join('state', 'conveyor-state', 'codex-usage.jsonl'));
    expect(codexUsageLedgerPath({ CONVEYOR_STATE_ROOT: 'central' })).toContain(join('central', 'codex-usage.jsonl'));
    expect(codexUsageLedgerPath({ WE_CODEX_USAGE_LEDGER: 'custom.jsonl' })).toBe('custom.jsonl');
  });
  it('appends separate complete rows with quota delta and token fields', () => fixture(root => {
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'nested', 'ledger.jsonl') };
    const record = { model: 'gpt-6-astra', effort: 'high', taskKind: 'fix', caller: 'fix-run.mjs', repo: 'owner/repo', pr: 12, card: 'abc', stdout, quotaBefore: { used_percent: 20 }, quotaAfter: { used_percent: 22 }, durationMs: 350, changedFiles: true, exit: 0 };
    appendCodexUsage(record, { env }); appendCodexUsage(record, { env });
    const rows = readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ model: record.model, effort: 'high', taskKind: 'fix', caller: 'fix-run.mjs', repo: 'owner/repo', pr: 12, card: 'abc', tokens: { input: 100, cached: 60, output: 20, reasoning: 10 }, quota: { before_used_percent: 20, after_used_percent: 22, delta: 2 }, durationMs: 350, outcome: { changedFiles: true, exit: 0 } });
    expect(new Date(rows[0].at).toISOString()).toBe(rows[0].at);
  }));
  it('never throws on real filesystem, serialization, or injected append failures', () => fixture(root => {
    const env = { WE_CODEX_USAGE_LEDGER: root };
    expect(appendCodexUsage({}, { env })).toBeNull();
    expect(appendCodexUsage({ model: 1n }, { env })).toBeNull();
    expect(appendCodexUsage({}, { env, mkdir: () => {}, append: () => { throw Error('full'); } })).toBeNull();
  }));
  describe('names the starter of a run', () => {
    const session = '01234567-89ab-cdef-0123-456789abcdef', thread = '89abcdef-0123-4567-89ab-cdef01234567';
    const row = (env, record = {}) => appendCodexUsage(record, { env: { WE_CODEX_USAGE_LEDGER: 'unused', ...env }, mkdir: () => {}, append: () => {} });
    it('records the thread, the step and the session that started it', () => {
      const out = `${JSON.stringify({ type: 'thread.started', thread_id: thread })}\n${stdout}`;
      expect(row({ CLAUDE_CODE_SESSION_ID: session, XPC_SERVICE_NAME: 'com.we.sample', BAGGAGE: 'other=1, step=SOME-STEP.S1.2;note=x' }, { stdout: out }))
        .toMatchObject({ helperSessionId: thread, step: 'SOME-STEP.S1.2', startedBy: { parentSessionId: session } });
    });
    it('records the job of a daemon start, and says none and null when nothing is known', () => {
      expect(row({ XPC_SERVICE_NAME: 'com.we.sample-job' })).toMatchObject({ step: 'none', startedBy: { job: 'com.we.sample-job' } });
      for (const XPC_SERVICE_NAME of [undefined, '0', 'application.com.sample.Terminal.1']) {
        expect(row({ XPC_SERVICE_NAME })).toMatchObject({ helperSessionId: null, step: 'none', startedBy: null });
      }
    });
    it.each(['my_password="made up value"', 'line one\nline two', 'made up value', '"made up'])('never copies a value that is not an id: %s', bad => {
      const written = row({ CLAUDE_CODE_SESSION_ID: bad, XPC_SERVICE_NAME: bad, BAGGAGE: `step=${bad}` },
        { stdout: JSON.stringify({ type: 'thread.started', thread_id: bad }) });
      expect(written).toMatchObject({ helperSessionId: null, step: 'none', startedBy: null });
      expect(JSON.stringify(written)).not.toMatch(/made up|line one|password/);
    });
    it.each([['a list with one id', [thread]], ['an object that cannot become text', { toString: 1, valueOf: 1 }], ['a number', 12345678], ['null', null]])('a thread id that is %s is dropped, and the row is still written', (_name, bad) => {
      const out = `${JSON.stringify({ type: 'thread.started', thread_id: bad })}\n${stdout}`;
      const written = row({ XPC_SERVICE_NAME: 'com.we.sample' }, { stdout: out });
      expect(written).toMatchObject({ helperSessionId: null, startedBy: { job: 'com.we.sample' } });
      expect(written.tokens).toEqual(row({}, { stdout }).tokens);
    });
    it('takes the launch environment, not the one of the process', async () => {
      let text;
      await withCodexUsage({}, async () => ({ stdout, code: 0 }), { env: { WE_CODEX_USAGE_LEDGER: 'unused', XPC_SERVICE_NAME: 'com.we.launch' }, quota: () => null,
        append: (record, { env }) => appendCodexUsage(record, { env, mkdir: () => {}, append: (_p, t) => { text = t; } }) });
      expect(JSON.parse(text).startedBy).toEqual({ job: 'com.we.launch' });
    });
  });
  describe('writes the pull request, repository and charge code a parent handed on', () => {
    const row = (BAGGAGE, record = {}) => appendCodexUsage(record, { env: { WE_CODEX_USAGE_LEDGER: 'unused', BAGGAGE }, mkdir: () => {}, append: () => {} });
    const handed = 'change=12,repo=owner/repo,chargeCode=CODE-1.2';
    it('records them when the caller gave none', () => {
      expect(row(`step=S, ${handed};note=x`)).toMatchObject({ pr: 12, repo: 'owner/repo', chargeCode: 'CODE-1.2', step: 'S' });
    });
    it('keeps what the caller gave', () => {
      expect(row(handed, { pr: 99, repo: 'other/repo', chargeCode: 'MINE' })).toMatchObject({ pr: 99, repo: 'other/repo', chargeCode: 'MINE' });
    });
    it('writes none of the fields when the start names none', () => {
      const written = row('step=S');
      expect(written.repo).toBeNull();
      expect(written).not.toHaveProperty('pr');
      expect(written).not.toHaveProperty('chargeCode');
    });
    it.each([
      ['another repository than the caller', 'change=12,repo=owner/repo', { repo: 'other/repo' }],
      ['no repository', 'change=12', { repo: 'other/repo' }],
      ['no repository at all', 'change=12', {}],
    ])('never pairs a handed pull request with %s', (_name, baggage, record) => {
      expect(row(baggage, record)).not.toHaveProperty('pr');
    });
    it('does not lend the handed repository to another pull request of the caller', () => {
      expect(row('change=12,repo=owner/repo', { pr: 13 }).repo).toBeNull();
      expect(row('change=12,repo=owner/repo', { pr: '12' }).repo).toBe('owner/repo');
    });
    it('prefers the handed repository to the one of the working folder, and falls back to that', () => {
      expect(row('change=12,repo=owner/repo', { cwdRepo: 'folder/repo' }).repo).toBe('owner/repo');
      expect(row('step=S', { cwdRepo: 'folder/repo' }).repo).toBe('folder/repo');
    });
    const made = randomBytes(9).toString('hex');
    it.each([
      ['a quoted secret with blanks', `my password="${made} ${made}"`],
      ['a lowercase variable name', `token=$gh_${made}`],
      ['a value over several lines', `${made}\n${made}`],
      ['a value cut short', `"${made}`],
    ])('never copies %s', (_name, bad) => {
      const written = row(`change=${bad},repo=${bad},chargeCode=${bad}`);
      expect(JSON.stringify(written)).not.toContain(made);
    });
    it('keeps the repository identity without credentials of an address', () => {
      const written = row(`change=1,repo=https://x:${randomBytes(9).toString('hex')}@github.com/owner/repo.git`);
      expect(written.repo).toBe('owner/repo');
    });
  });
  describe('agy runs', () => {
    const conversation = '89abcdef-0123-4567-89ab-cdef01234567';
    const out = usage => [{ event: 'init', conversation_id: conversation }, { event: 'result', result: { usage } }].map(e => JSON.stringify(e)).join('\n');
    const row = (record, env = {}) => appendAgyUsage(record, { env: { WE_CODEX_USAGE_LEDGER: 'unused', ...env }, mkdir: () => {}, append: () => {} });
    const unknown = { input: null, cached: null, output: null, reasoning: null };
    it('writes a row in the ledger\'s shape with the tokens agy reports', () => {
      const written = row({ model: 'gemini-x', taskKind: 'review', caller: 'gemini-direct-task.mjs', exit: 0, durationMs: 5,
        stdout: out({ input_tokens: 100, cache_read_tokens: 40, output_tokens: 7, thinking_tokens: 3 }) },
      { BAGGAGE: 'change=12,repo=owner/repo,step=S' });
      expect(written).toMatchObject({ provider: 'agy', model: 'gemini-x', pr: 12, repo: 'owner/repo', step: 'S', helperSessionId: conversation,
        tokens: { input: 140, cached: 40, output: 7, reasoning: 3 }, quota: { after_used_percent: null }, outcome: { exit: 0 } });
    });
    it.each([['no usage', undefined], ['only zeros', { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0 }], ['text', { input_tokens: '5' }]])(
      'says the tokens are unknown, never 0, for %s', (_name, usage) => {
        expect(row({ stdout: out(usage) }).tokens).toEqual(unknown);
      });
    it('leaves a count unknown that agy does not report', () => {
      expect(row({ stdout: out({ input_tokens: 9, output_tokens: 2 }) }).tokens).toEqual({ input: null, cached: null, output: 2, reasoning: null });
    });
    it('never throws', () => {
      expect(appendAgyUsage({ model: 1n }, { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => {}, append: () => {} })).toBeNull();
      expect(appendAgyUsage({}, { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => { throw Error('full'); } })).toBeNull();
    });
    it.each([
      ['the Codex ledger carries the agy name', root => ({ WE_CODEX_USAGE_LEDGER: join(root, 'agy-usage.jsonl') })],
      ['the agy override names the Codex ledger', root => ({ WE_CODEX_USAGE_LEDGER: join(root, 'codex-usage.jsonl'), WE_AGY_USAGE_LEDGER: join(root, '.', 'codex-usage.jsonl') })],
    ])('never shares a file with the Codex ledger when %s', (_name, settings) => fixture(root => {
      const env = settings(root);
      appendCodexUsage({}, { env });
      expect(appendAgyUsage({ stdout: out() }, { env })).not.toBeNull();
      expect(resolve(agyUsageLedgerPath(env))).not.toBe(resolve(codexUsageLedgerPath(env)));
      expect(readCodexUsageReport({ env }).runs).toBe(1);
    }));
    it.each(['symlink', 'hard link', 'case variant', 'fallback alias', 'symlink and dot segments'])(
      'keeps ledgers separate when configured paths alias the same file (%s)', kind => fixture(root => {
        const dotSegments = kind === 'symlink and dot segments';
        if (dotSegments) {
          mkdirSync(join(root, 'actual', 'deep'), { recursive: true });
          mkdirSync(join(root, 'dir'));
          symlinkSync(join(root, 'actual', 'deep'), join(root, 'dir', 'link'));
        }
        const codex = join(root, dotSegments ? 'actual' : '', 'codex-usage.jsonl');
        const alias = dotSegments ? `${root}/dir/link/../codex-usage.jsonl`
          : join(root, kind === 'case variant' ? 'CODEX-usage.jsonl' : 'alias.jsonl');
        const env = { WE_CODEX_USAGE_LEDGER: codex, WE_AGY_USAGE_LEDGER: alias };
        appendCodexUsage({}, { env });
        if (kind === 'hard link') fs.linkSync(codex, alias);
        // Case-sensitive hosts use a symlink so this row exercises the alias on every filesystem.
        else if (!fs.existsSync(alias)) symlinkSync(codex, alias);
        if (kind === 'fallback alias') fs.linkSync(codex, `${alias}.agy`);
        const before = readFileSync(codex, 'utf8');
        const report = readCodexUsageReport({ env });
        expect(appendAgyUsage({ stdout: out() }, { env })).not.toBeNull();
        const agy = fs.statSync(agyUsageLedgerPath(env)), original = fs.statSync(codex);
        expect([agy.dev, agy.ino]).not.toEqual([original.dev, original.ino]);
        expect(readFileSync(codex, 'utf8')).toBe(before);
        expect(readCodexUsageReport({ env })).toEqual(report);
      }));
    it.each(['symlinked parent', 'case variant', 'Unicode variant'])(
      'separates ledgers before either file exists (%s)', kind => fixture(root => {
        mkdirSync(join(root, 'real'));
        symlinkSync(join(root, 'real'), join(root, 'alias'));
        const codexName = kind === 'Unicode variant' ? 'caf\u00e9.jsonl' : 'codex.jsonl';
        const agyName = kind === 'Unicode variant' ? 'cafe\u0301.jsonl' : kind === 'case variant' ? 'CODEX.jsonl' : codexName;
        const env = { WE_CODEX_USAGE_LEDGER: join(root, 'real', 'nested', codexName),
          WE_AGY_USAGE_LEDGER: join(root, kind === 'symlinked parent' ? 'alias' : 'real', 'nested', agyName) };
        expect(appendAgyUsage({ stdout: out() }, { env })).not.toBeNull();
        expect(appendCodexUsage({}, { env })).not.toBeNull();
        const agy = fs.statSync(agyUsageLedgerPath(env)), codex = fs.statSync(env.WE_CODEX_USAGE_LEDGER);
        expect([agy.dev, agy.ino]).not.toEqual([codex.dev, codex.ino]);
        expect(readCodexUsageReport({ env }).runs).toBe(1);
      }));
    it('skips an agy row when all eight fallback names alias Codex', () => fixture(root => {
      const codex = join(root, 'codex.jsonl'), alias = join(root, 'alias.jsonl');
      const env = { WE_CODEX_USAGE_LEDGER: codex, WE_AGY_USAGE_LEDGER: alias };
      appendCodexUsage({}, { env });
      for (let i = 0; i < 8; i++) fs.linkSync(codex, alias + '.agy'.repeat(i));
      const before = readFileSync(codex, 'utf8');
      expect(appendAgyUsage({ stdout: out() }, { env })).toBeNull();
      expect(readFileSync(codex, 'utf8')).toBe(before);
    }));
    it('skips an agy row when a dangling alias prevents identity verification', () => fixture(root => {
      const codex = join(root, 'codex.jsonl'), alias = join(root, 'alias.jsonl');
      symlinkSync(codex, alias);
      const env = { WE_CODEX_USAGE_LEDGER: codex, WE_AGY_USAGE_LEDGER: alias };
      expect(appendAgyUsage({ stdout: out() }, { env })).toBeNull();
      expect(fs.existsSync(codex)).toBe(false);
    }));
    it('skips an agy row when missing directories exceed the identity depth bound', () => fixture(root => {
      const env = { WE_CODEX_USAGE_LEDGER: join(root, 'codex.jsonl'), WE_AGY_USAGE_LEDGER: join(root, 'deep/'.repeat(66), 'agy.jsonl') };
      expect(appendAgyUsage({ stdout: out() }, { env })).toBeNull();
      expect(fs.existsSync(join(root, 'deep'))).toBe(false);
    }));
    it('goes to a file of its own: the Codex ledger, its report and its burn rate never see an agy row', () => fixture(root => {
      const env = { WE_CODEX_USAGE_LEDGER: join(root, 'codex-usage.jsonl') };
      const now = Date.now(), window = { resetsAt: now + 3600000, lengthHours: 168, usedPercent: 50 };
      const codex = (hoursAgo, used) => appendCodexUsage({ at: new Date(now - hoursAgo * 3600000).toISOString(), quotaAfter: { used_percent: used, resets_at: window.resetsAt } }, { env });
      codex(2, 10); codex(1, 20);
      const before = readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8'), rate = readCodexBurnRate({ env, now, window });
      expect(rate).toBe(10);
      expect(appendAgyUsage({ stdout: out({ input_tokens: 1, output_tokens: 1, cache_read_tokens: 0 }) }, { env })).not.toBeNull();
      expect(agyUsageLedgerPath(env)).toBe(join(root, 'agy-usage.jsonl'));
      expect(readFileSync(agyUsageLedgerPath(env), 'utf8').trim().split('\n')).toHaveLength(1);
      expect(readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8')).toBe(before);
      expect(readCodexBurnRate({ env, now, window })).toBe(rate);
      expect(readCodexUsageReport({ env }).runs).toBe(2);
    }));
  });
  it('preserves unknown values and excludes resets from deltas', () => {
    let text;
    const io = { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => {}, append: (_p, t) => { text = t; } };
    appendCodexUsage({}, io);
    expect(JSON.parse(text)).toMatchObject({ tokens: { reasoning: null }, quota: { delta: null }, outcome: { changedFiles: null, exit: null } });
    expect(appendCodexUsage({ quotaBefore: { used_percent: 10, resets_at: 1 }, quotaAfter: { used_percent: 20, resets_at: 2 } }, io).quota.delta).toBeNull();
    expect(appendCodexUsage({ quotaBefore: { used_percent: 90 }, quotaAfter: { used_percent: 2 } }, io).quota.delta).toBeNull();
  });
  it('sums multiple terminal turns, tolerates malformed lines and distinguishes missing reasoning', () => {
    expect(codexRunTokens(`bad\n${stdout}${stdout}`)).toEqual({ input: 200, cached: 120, output: 40, reasoning: 20 });
    expect(codexRunTokens('{"type":"turn.completed","usage":{"output_tokens":3}}')).toMatchObject({ output: 3, reasoning: null });
  });
  it('reads only the Codex bucket from persisted rollout observations', () => fixture(root => {
    const sessions = join(root, 'sessions', '2026'); mkdirSync(sessions, { recursive: true });
    const event = (id, used, reset) => JSON.stringify({ timestamp: new Date(used * 1000).toISOString(), type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: id, primary: { used_percent: used, resets_at: reset, window_minutes: 300 } } } });
    writeFileSync(join(sessions, 'run.jsonl'), `${event('codex', 10, 5)}\n${event('codex', 12, 5)}\n${event('other', 99, 6)}\n`);
    expect(readCodexQuota({ CODEX_HOME: root })).toEqual({ used_percent: 12, resets_at: 5, window_minutes: 300, at: new Date(12000).toISOString(),
      mtime: fs.statSync(join(sessions, 'run.jsonl')).mtimeMs });
    expect(readCodexQuota({ CODEX_HOME: join(root, 'missing') })).toBeNull();
  }));
  it('selects the newest rollout containing a Codex bucket', () => fixture(root => {
    const sessions = join(root, 'sessions'); mkdirSync(sessions);
    for (const [name, id, used, time] of [['old', 'codex', 10, 100], ['eligible', 'codex', 22, 200], ['newest', 'other', 99, 300]]) {
      const path = join(sessions, `${name}.jsonl`);
      writeFileSync(path, JSON.stringify({ timestamp: new Date(time * 1000).toISOString(), type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: id, primary: { used_percent: used, resets_at: 5, window_minutes: 300 } } } }) + '\n');
      utimesSync(path, time, time);
    }
    expect(readCodexQuota({ CODEX_HOME: root })).toEqual({ used_percent: 22, resets_at: 5, window_minutes: 300, at: new Date(200000).toISOString(), mtime: 200000 });
  }));
  it('records successes and failed launches exactly once without altering their result', async () => {
    const rows = []; let time = 100;
    const io = { snapshot: () => ({ hash: 'same', repo: 'repo' }), quota: () => ({ used_percent: 2 }), now: () => time += 10, append: r => rows.push(r) };
    const result = { stdout, code: 0 };
    expect(await withCodexUsage({ cwd: 'fixture' }, async () => result, io)).toBe(result);
    const error = Object.assign(Error('failed'), { status: 7, stdout });
    await expect(withCodexUsage({}, async () => { throw error; }, io)).rejects.toBe(error);
    expect(rows).toHaveLength(2); expect(rows[0]).toMatchObject({ changedFiles: false, durationMs: 10 }); expect(rows[1].exit).toBe(7);
    expect(await withCodexUsage({}, async () => result, { quota: () => { throw Error(); }, append: () => { throw Error(); } })).toBe(result);
  });
  it.each([null, undefined])('keeps an unknown resolved exit (%s) unknown', async code => {
    const rows = [];
    const result = { stdout, code };
    expect(await withCodexUsage({}, async () => result, { quota: () => null, append: r => rows.push(r) })).toBe(result);
    expect(rows).toHaveLength(1);
    expect(rows[0].exit).toBeNull();
  });
  it.each(['tracked edit', 'commit only'])('detects a %s without untracked files', kind => fixture(async root => {
    const state = { tracked: '100644 abc 0\ttracked\0' };
    writeFileSync(join(root, 'tracked'), 'before');
    snapshotGit(state);
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'ledger'), CODEX_HOME: join(root, 'missing') };
    await withCodexUsage({ cwd: root }, async () => {
      if (kind === 'tracked edit') {
        writeFileSync(join(root, 'tracked'), 'after');
        state.diff = 'tracked contents changed';
      }
      else state.head = 'new commit with the same tree';
      return { code: 0 };
    }, { env });
    expect(JSON.parse(readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8')).outcome.changedFiles).toBe(true);
  }));
  it.each([
    'https://x-access-token:fixture-secret@github.com/owner/repo.git',
    'https://fixture-secret@github.com/owner/repo.git?token=fixture-secret#fixture-secret',
    'ssh://user:fixture-secret@github.com/owner/repo.git',
    'git@github.com:owner/repo.git',
    'owner/repo',
  ])('persists only the repository slug from %s', remote => fixture(async root => {
    snapshotGit({ remote });
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'ledger'), CODEX_HOME: join(root, 'missing') };
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { env });
    appendCodexUsage({ repo: remote }, { env });
    const text = readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8');
    expect(text).not.toContain('fixture-secret');
    expect(text.trim().split('\n').map(line => JSON.parse(line).repo)).toEqual(['owner/repo', 'owner/repo']);
  }));
  it('hardens every snapshot Git call and avoids worktree-converting commands', () => fixture(async root => {
    const git = snapshotGit();
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { quota: () => null, append: () => {} });
    for (const [args, opts] of git.mock.calls) {
      expect(opts.env.GIT_CONFIG_NOSYSTEM).toBe('1');
      expect(opts.env.GIT_CONFIG_GLOBAL).toBe('/dev/null');
      expect(opts.env.GIT_OPTIONAL_LOCKS).toBe('0');
      expect(opts.env.GIT_NO_LAZY_FETCH).toBe('1');
      const pins = Object.fromEntries(Array.from({ length: Number(opts.env.GIT_CONFIG_COUNT) }, (_, i) => [opts.env[`GIT_CONFIG_KEY_${i}`], opts.env[`GIT_CONFIG_VALUE_${i}`]]));
      expect(pins['core.fsmonitor']).toBe('false');
      expect(opts.env.GIT_EXTERNAL_DIFF).toBeUndefined();
      expect(opts.timeout).toBeLessThanOrEqual(5000);
      expect(opts.maxBuffer).toBeLessThanOrEqual(8 * 1024 * 1024);
      expect(args).not.toContain('diff');
      expect(args).not.toContain('hash-object');
      if (args.includes('--stage')) expect(args).toContain('--sparse');
    }
  }));
  it.each(['clean', 'smudge', 'process'])('refuses a lane-defined %s filter before diffing', driver => fixture(async root => {
    const git = snapshotGit({ config: `local\0filter.hostile.${driver}\ncommand\0` });
    const rows = [];
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { quota: () => null, append: r => rows.push(r) });
    expect(rows[0].changedFiles).toBeNull();
    expect(git.mock.calls.some(([args]) => args.includes('diff'))).toBe(false);
  }));
  it('does not follow untracked symlinks', () => fixture(async root => {
    snapshotGit({ untracked: 'link\0' });
    symlinkSync(join(root, 'missing-target'), join(root, 'link'));
    const rows = [];
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { quota: () => null, append: r => rows.push(r) });
    expect(rows[0].changedFiles).toBe(false);
  }));
  it('accounts for an oversized untracked file without reading its contents', () => fixture(async root => {
    snapshotGit({ untracked: 'large\0' });
    writeFileSync(join(root, 'large'), ''); truncateSync(join(root, 'large'), 2 * 1024 * 1024);
    const read = fs.readFileSync.mockClear();
    const open = fs.openSync.mockClear();
    const rows = [];
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { quota: () => null, append: r => rows.push(r) });
    expect(rows[0].changedFiles).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  }));
  it('does not read aggregate untracked contents and caps file count', () => fixture(async root => {
    const state = { untracked: '' };
    snapshotGit(state);
    const names = Array.from({ length: 9 }, (_, i) => `file-${i}`);
    for (const name of names) writeFileSync(join(root, name), Buffer.alloc(1024 * 1024));
    state.untracked = names.join('\0') + '\0';
    const rows = [];
    const io = { quota: () => null, append: r => rows.push(r) };
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), io);
    expect(rows[0].changedFiles).toBe(false);
    state.untracked = Array.from({ length: 4097 }, (_, i) => `name-${i}`).join('\0') + '\0';
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), io);
    expect(rows[1].changedFiles).toBeNull();
  }));
  it('does not traverse an untracked symlink parent or a path outside the worktree', () => fixture(async root => {
    const state = { untracked: 'parent/file\0' };
    snapshotGit(state);
    mkdirSync(join(root, 'target')); writeFileSync(join(root, 'target', 'file'), 'secret');
    symlinkSync(join(root, 'target'), join(root, 'parent'));
    const rows = [];
    const io = { quota: () => null, append: r => rows.push(r) };
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), io);
    state.untracked = '../file\0';
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), io);
    expect(rows.map(r => r.changedFiles)).toEqual([null, null]);
  }));
  it('detects untracked edits through filesystem metadata', () => fixture(async root => {
    snapshotGit({ untracked: 'file\0' });
    writeFileSync(join(root, 'file'), 'before');
    const rows = [];
    await withCodexUsage({ cwd: root }, async () => { writeFileSync(join(root, 'file'), 'after!'); return { code: 0 }; }, {
      quota: () => null, append: r => rows.push(r),
    });
    expect(rows[0].changedFiles).toBe(true);
  }));
  it('detects tracked deletions, including deleted parent directories, and index-only changes', () => fixture(async root => {
    const state = { tracked: '100644 abc 0\tdir/tracked\0' };
    snapshotGit(state);
    mkdirSync(join(root, 'dir')); writeFileSync(join(root, 'dir', 'tracked'), 'before');
    const rows = [];
    const io = { quota: () => null, append: r => rows.push(r) };
    await withCodexUsage({ cwd: root }, async () => { rmSync(join(root, 'dir'), { recursive: true }); return { code: 0 }; }, io);
    await withCodexUsage({ cwd: root }, async () => { state.tracked = '100644 def 0\tdir/tracked\0'; return { code: 0 }; }, io);
    expect(rows.map(r => r.changedFiles)).toEqual([true, true]);
  }));
  it('keeps unknown thrown exits null and preserves the original error', async () => {
    const error = Object.assign(Error('killed'), { code: 'ETIMEDOUT', timedOut: true });
    const rows = [];
    await expect(withCodexUsage({}, async () => { throw error; }, { quota: () => null, append: r => rows.push(r) })).rejects.toBe(error);
    expect(rows[0]).toMatchObject({ exit: null, timedOut: true });
  });
  it.each(['https://fixture-secret@host/invalid/path/repo', 'file:///private/fixture-secret', 'malformed:fixture-secret'])('drops an unrecognized repository identity %s', repo => {
    const row = appendCodexUsage({ repo }, { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => {}, append: () => {} });
    expect(row.repo).toBeNull();
  });
  it.each(['we', 'chalbert/webeverything'])('normalizes the known repository identity %s', repo => {
    const row = appendCodexUsage({ repo }, { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => {}, append: () => {} });
    expect(row.repo).toBe('web-everything/web-everything');
  });
  it('observes actual untracked repository changes and unchanged runs', () => fixture(async root => {
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
    git('init'); writeFileSync(join(root, 'tracked'), 'before'); git('add', '.'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'initial');
    const env = { WE_CODEX_USAGE_LEDGER: join(root, '.git', 'ledger.jsonl'), CODEX_HOME: join(root, 'missing') };
    await withCodexUsage({ cwd: root, taskKind: 'build' }, async () => { writeFileSync(join(root, 'new'), 'content'); return { stdout, code: 0 }; }, { env });
    await withCodexUsage({ cwd: root }, async () => ({ code: 0 }), { env });
    expect(readCodexUsageReport({ env }).changedNothing).toHaveLength(1);
    expect(readFileSync(env.WE_CODEX_USAGE_LEDGER, 'utf8').trim().split('\n').map(JSON.parse)[0].outcome.changedFiles).toBe(true);
  }));
});

describe('Codex usage report', () => {
  it('runs the read-only CLI against a real fixture ledger with since and JSON output', () => fixture(root => {
    const path = join(root, 'ledger');
    writeFileSync(path, JSON.stringify({ at: new Date().toISOString(), taskKind: 'prepare', model: 'sol', outcome: { changedFiles: false, exit: 0 } }) + '\n');
    const cli = resolve('scripts/codex-usage-report.mjs');
    const env = { ...process.env, WE_CODEX_USAGE_LEDGER: path };
    const before = readFileSync(path, 'utf8');
    const output = execFileSync(process.execPath, [cli, '--since=24h', '--json'], { env, encoding: 'utf8' });
    expect(JSON.parse(output).byTaskKind.prepare.runs).toBe(1);
    expect(execFileSync(process.execPath, [cli, '--since=24h'], { env, encoding: 'utf8' })).toContain('Changed nothing: 1 runs');
    expect(readFileSync(path, 'utf8')).toBe(before);
  }));

  it('aggregates kinds, models and callers, filters time and lists explicit unchanged runs', () => {
    const base = { at: '2026-10-13T12:00:00Z', model: 'astra', taskKind: 'fix', caller: 'fix-run', tokens: { input: 100, cached: 50, output: 20 }, quota: { delta: 2 }, outcome: { changedFiles: false, exit: 0 } };
    const report = aggregateCodexUsage([base, { ...base, model: 'sol', taskKind: 'review-security', caller: 'judge', quota: { delta: null }, outcome: { changedFiles: null } }, { ...base, at: '2026-10-10T00:00:00Z' }, null], { since: parseSince('24h', Date.parse('2026-10-13T13:00:00Z')) });
    expect(report).toMatchObject({ runs: 2, quotaPercent: 2, quotaMeasuredRuns: 1, tokens: { input: 200, cached: 100, output: 40, reasoning: 0 } });
    expect(report.byTaskKind.fix.runs).toBe(1); expect(report.byModel.sol.quotaMeasuredRuns).toBe(0);
    expect(report.topCallers[0].caller).toBe('fix-run'); expect(report.changedNothing).toEqual([base]);
    expect(formatCodexUsageReport(report)).toContain('Changed nothing: 1 runs');
    expect(() => parseSince('invalid')).toThrow();
  });
  it('reads JSONL with malformed/torn lines and handles an absent ledger', () => fixture(root => {
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'ledger') };
    expect(readCodexUsageReport({ env }).runs).toBe(0);
    writeFileSync(env.WE_CODEX_USAGE_LEDGER, 'bad\n'+JSON.stringify({ at: '2026-10-13T12:00:00Z', taskKind: '__proto__' })+'\n{"at":');
    const report = readCodexUsageReport({ env }); expect(report.runs).toBe(1); expect(report.byTaskKind.__proto__.runs).toBe(1);
  }));
});

describe('Codex burn-rate ledger slope', () => {
  it('uses two recent rows, retains zero burn and rejects missing or single-row evidence', () => fixture(root => {
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'rate.jsonl') }, now = Date.parse('2026-11-19T15:00:00Z');
    const window = { usedPercent: 28, resetsAt: now + 140 * 3600000, lengthHours: 168 };
    const rate = () => readCodexBurnRate({ env, now, window });
    expect(rate()).toBeNull();
    const row = (h, used, extra = {}) => JSON.stringify({ at: new Date(now - h * 3600000).toISOString(), quota: { after_used_percent: used, ...extra } });
    writeFileSync(env.WE_CODEX_USAGE_LEDGER, row(20, 20)); expect(rate()).toBeNull();
    writeFileSync(env.WE_CODEX_USAGE_LEDGER, [row(30, 0), row(20, 20), 'torn', row(10, 25), row(-1, 99)].join('\n'));
    expect(rate()).toBe(0.5);
    expect(readCodexBurnRate({ env, now, window, lookbackHours: 12 })).toBeNull();
    writeFileSync(env.WE_CODEX_USAGE_LEDGER, [row(20, 25), row(10, 25)].join('\n')); expect(rate()).toBe(0);
  }));
  it('cuts historical rows at usage drops and explicit window changes, including reset rows', () => fixture(root => {
    const env = { WE_CODEX_USAGE_LEDGER: join(root, 'rate.jsonl') }, now = Date.parse('2026-11-19T15:00:00Z');
    const window = { usedPercent: 28, resetsAt: now + 140 * 3600000, lengthHours: 168 };
    const row = (h, used, extra = {}) => JSON.stringify({ at: new Date(now - h * 3600000).toISOString(), quota: { after_used_percent: used, ...extra } });
    const rate = lines => { writeFileSync(env.WE_CODEX_USAGE_LEDGER, lines.join('\n')); return readCodexBurnRate({ env, now, window }); };
    expect(rate([row(20, 90), row(10, 20)])).toBeNull();
    expect(rate([row(20, 90), row(10, 20), row(5, 25)])).toBe(1);
    expect(rate([row(20, 10, { after_resets_at: window.resetsAt - 3600000 }), row(10, 20, { after_resets_at: window.resetsAt })])).toBeNull();
    expect(rate([row(20, 10), row(10, 20, { before_used_percent: 99 }), row(5, 25)])).toBe(1);
    expect(rate([row(20, 10), row(20, 20)])).toBeNull();
    expect(rate([row(20, 50), row(10, 60)])).toBeNull();
  }));
  it('persists before and after reset identifiers for future unambiguous window matching', () => {
    const row = appendCodexUsage({ quotaBefore: { used_percent: 20, resets_at: 123 }, quotaAfter: { used_percent: 22, resets_at: 123 } },
      { env: { WE_CODEX_USAGE_LEDGER: 'unused' }, mkdir: () => {}, append: () => {} });
    expect(row.quota).toMatchObject({ before_resets_at: 123, after_resets_at: 123 });
  });
});

it('bounded Codex rate tail ignores an oversized partial line and stays unknown without two usable rows', () => fixture(root => {
  const env = { WE_CODEX_USAGE_LEDGER: join(root, 'rate') }, now = Date.parse('2026-11-19T15:00:00Z');
  const window = { usedPercent: 28, resetsAt: now + 140 * 3600000, lengthHours: 168 };
  const prefix = 'x'.repeat(8 * 1024 * 1024 + 1);
  const row = (h, used) => JSON.stringify({ at: new Date(now - h * 3600000).toISOString(), quota: { after_used_percent: used } });
  writeFileSync(env.WE_CODEX_USAGE_LEDGER, prefix + '\n' + row(2, 26));
  expect(readCodexBurnRate({ env, now, window })).toBeNull();
  writeFileSync(env.WE_CODEX_USAGE_LEDGER, [prefix, row(2, 26), row(1, 27)].join('\n'));
  expect(readCodexBurnRate({ env, now, window })).toBe(1);
}));
