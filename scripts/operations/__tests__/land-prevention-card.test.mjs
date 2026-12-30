/**
 * @file land-prevention-card.test.mjs — #4317. `landPreventionCard` is the detached job
 * `we:scripts/review-set-label.mjs#fileApprovalPreventionCard` spawns instead of shelling `file-item` inline:
 * it acquires a REAL lane, files the card there, commits it, runs the gate, opens the PR, and releases the
 * lane. This is the half of the #4317 regression proof that shows the card genuinely REACHES `main` — the
 * OTHER half (`review-set-label.approval-prevention-filing.test.mjs`) shows the calling checkout itself is
 * never written to.
 *
 * Every subprocess call is a scripted stub (`exec`) — no real `node`, `git`, `lane-pool.mjs` or `gh` runs
 * here, matching the no-fs/no-subprocess convention every sibling operation test already uses.
 */
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs, { mkdtempSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRaisedBy, raisedByFile } from '../../lib/raised-by.mjs';
import * as raisedBy from '../../lib/raised-by.mjs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import {
  landPreventionCard as realLandPreventionCard, parseLandPreventionCardArgv, parseRunJsonTail, runLandPreventionCardCli,
  boundCardText, boundLandPreventionCardInput, CARD_TEXT_CAPS, buildLandingRetractionComment, postLandingRetraction,
  runCardDedupe, foldOpenSingles, drainPendingPrevention,
} from '../land-prevention-card.mjs';
import {
  hasApprovalPreventionMarkerForHead, buildApprovalPreventionMarker, buildApprovalPreventionJobMarker,
  buildApprovalPreventionKey, APPROVAL_PREVENTION_DIGEST_KEY_SEP,
} from '../../lib/approval-prevention-notice.mjs';
import { findBadBodyLinks } from '../../check-standards-rules.mjs';
import { renderItem } from '../../backlog/scaffold.mjs';
import yaml from 'js-yaml';
import { fileIntoBatch } from '../card-batch-file.mjs';
import { resolvePreventionBatchSettings } from '../../lib/card-batch-settings.mjs';
import { loadCardBatchPolicy } from '../../lib/card-batch-policy.mjs';
import { removeFiledCards, salvageLaneCards } from '../../lib/lane-card-salvage.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { QUESTION_HASH } from '../codex-audit.mjs';

const landPreventionCard = (input, deps) => realLandPreventionCard(input, {
  // Existing filing fixtures isolate the new audit subprocesses; dedicated cases below exercise them.
  auditExec: (_cmd, args) => args.includes('rev-parse') ? 'a'.repeat(40)
    : JSON.stringify({ verdict: { ok: true, code: 0, stdout: 'NOT WEAKENED\n', stderr: '' } }),
  pendingDir: '/tmp/no-prevention-spool-for-unit-tests',
  batch: async () => ({ batched: false, disabled: true, reason: 'per-card test' }),
  removeCards: () => [], salvageCards: () => ({ status: 'none', removed: [] }), ...deps,
});

const INPUT = {
  title: 'File the prevention guard(s) owed by o/r#42\'s independent review',
  kind: 'story', size: '3', digest: '1. Reject malformed flags', scope: 'we:a.mjs', parent: '4075', queue: 'true',
  session: 'prevention-card-test',
};

/** A scripted `exec` keyed by which real call it stands in for, in call order. Each entry is either a JSON
 *  string to return, or a function `(cmd, args, opts) => string` for a call needing to inspect its own args. */
function scriptedExec(steps) {
  let i = 0;
  const calls = [];
  const exec = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const step = steps[i];
    i += 1;
    if (!step) throw new Error(`scriptedExec: no step scripted for call #${i} (${cmd} ${args.join(' ')})`);
    if (typeof step === 'function') return step(cmd, args, opts);
    if (step instanceof Error) throw step;
    return step;
  };
  return { exec, calls };
}

const ACQUIRE_OK = JSON.stringify({ lane: 7, path: '/workspace/.lanes/web-everything/lane-7', session: 'prevention-card-test', holder: 'h' });
const FILE_ITEM_OK = JSON.stringify({ verdict: { num: 9001, rel: 'backlog/9001-file-the-prevention.md' } });
const VERIFY_GREEN = JSON.stringify({ verdict: { ok: true, passed: 2, failed: 0, unrun: 0, blocking: [] } });
const OPEN_PR_OPENED = JSON.stringify({
  runId: 'r1', op: 'open-pr', stopped: 'complete', applied: [], inFlight: [], pending: null,
  findings: { submit: { effects: [{ result: { outcome: 'opened', pr: 5555, url: 'https://github.com/web-everything/web-everything/pull/5555' } }] } },
});


describe('landPreventionCard — canonical audit before publication', () => {
  const head = 'a'.repeat(40);
  const audit = (stdout, code = 0, stderr = '') => JSON.stringify({
    verdict: { ok: code === 0, code, stdout, stderr },
  });
  // Keyed on the verdict (ok, code 0, first line NOT WEAKENED, no bare WEAKENED line), never on stderr.
  const passesVerdict = (answer) => {
    try {
      const v = JSON.parse(answer).verdict;
      const lines = typeof v?.stdout === 'string' ? v.stdout.trim().split(/\r?\n/) : [];
      return v.ok === true && v.code === 0 && lines[0] === 'NOT WEAKENED'
        && !lines.slice(1).some(line => line.trim() === 'WEAKENED');
    } catch { return false; }
  };
  const run = async (answer, sha = head) => {
    const { exec, calls } = scriptedExec([
      ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, sha, ...(sha === head ? [answer] : []),
      ...(sha === head && typeof answer === 'string' && passesVerdict(answer)
        ? [OPEN_PR_OPENED, 'labelled'] : []), 'released',
    ]);
    const written = [];
    const result = await landPreventionCard(INPUT, {
      exec, auditExec: undefined, write: () => {},
      mkTmp: () => join(tmpdir(), 'card-audit-fixture'), rmTmp: () => {},
      writeFile: (path, text) => written.push({ path, text }),
    });
    return { result, calls, written };
  };

  it('runs the canonical audit on the card commit before open-pr and stops on WEAKENED', async () => {
    const { result, calls, written } = await run(audit('WEAKENED\nbacklog/card.md:1: unsafe prose\n', 1));
    expect(result).toMatchObject({ ok: false, step: 'codex-audit' });
    expect(result.reason).toContain('unsafe prose');
    expect(calls[5]).toMatchObject({ cmd: 'git', args: ['-C', '/workspace/.lanes/web-everything/lane-7', 'rev-parse', 'HEAD'] });
    expect(calls[6]).toMatchObject({ cmd: 'node', args: [
      '/workspace/.lanes/web-everything/lane-7/scripts/operations/run.mjs',
      'codex-audit', '--base=origin/main', `--head=${head}`, '--json',
    ], opts: { cwd: '/workspace/.lanes/web-everything/lane-7' } });
    expect(calls.some(c => c.args.includes('open-pr') || c.args.some(a => /waiver|ruled-weakened/.test(a)))).toBe(false);
    expect(written.some(w => w.path.endsWith('pr-body.md'))).toBe(false);
    expect(calls.at(-1).args).toContain('release');
  });

  it('opens the PR normally only after a successful NOT WEAKENED audit', async () => {
    const { result, calls } = await run(audit('NOT WEAKENED\n'));
    expect(result.ok).toBe(true);
    expect(calls[3].args).toContain('commit');
    expect(calls[6].args).toContain(`--head=${head}`);
    expect(calls[7].args).toContain('open-pr');
    expect(calls[7].args).toContain('--mode=label-on-green');
    expect(calls[8].args).toContain('review:pending');
  });

  it('opens the PR after NOT WEAKENED with benign audit stderr', async () => {
    const { result, calls } = await run(audit('NOT WEAKENED\n', 0, 'audit scope: hunkContextLines=3 (tool)\n'));
    expect(result.ok).toBe(true);
    expect(calls[7].args).toContain('open-pr');
  });

  it.each([
    ['arbitrary stderr text', 'NOT WEAKENED\n', 'anything at all: not an allowlist\n'],
    ['CRLF and surrounding whitespace', '  NOT WEAKENED\r\n\r\n', ''],
    ['CRLF with non-bare trailing text', 'NOT WEAKENED\r\nnote: WEAKENED sections ok\r\n', 'x'],
  ])('admits %s (stderr never decides admission)', async (_name, stdout, stderr) => {
    const { result, calls } = await run(audit(stdout, 0, stderr));
    expect(result.ok).toBe(true);
    expect(calls[7].args).toContain('open-pr');
  });

  it.each([
    ['ok:false with code 0', JSON.stringify({ verdict: { ok: false, code: 0, stdout: 'NOT WEAKENED\n', stderr: '' } })],
    ['code 3 (record write failed) with ok:true', JSON.stringify({ verdict: { ok: true, code: 3, stdout: 'NOT WEAKENED\n', stderr: '' } })],
    ['WEAKENED first line', audit('WEAKENED\n', 0)],
    ['bare WEAKENED line after NOT WEAKENED', audit('NOT WEAKENED\n  WEAKENED \n')],
    ['bare WEAKENED line with CRLF', audit('NOT WEAKENED\r\nWEAKENED\r\n', 0, 'audit scope: hunkContextLines=3 (tool)\n')],
    ['stdout missing', JSON.stringify({ verdict: { ok: true, code: 0, stderr: '' } })],
    ['thrown exec error', Object.assign(new Error('boom'), { stderr: 'audit scope: hunkContextLines=3 (tool)' })],
  ])('still refuses %s and never opens a PR', async (_name, answer) => {
    const { result, calls } = await run(answer);
    expect(result).toMatchObject({ ok: false, step: 'codex-audit' });
    expect(calls.some(c => c.args.includes('open-pr'))).toBe(false);
  });

  it('keeps stderr in the failure message when the audit is refused', async () => {
    const { result } = await run(audit('WEAKENED\nx\n', 1, 'audit scope: hunkContextLines=3 (tool)\n'));
    expect(result.reason).toContain('audit scope: hunkContextLines=3 (tool)');
  });

  it.each([
    ['crash', Object.assign(new Error('audit crashed'), { stderr: 'auditor unavailable' })],
    ['WEAKENED nonzero exit', Object.assign(new Error('exit 1'), { stdout: audit('WEAKENED\ncard.md:1: unsafe\n', 1) })],
    ['nonzero exit with passing stdout', Object.assign(new Error('record write failed'), { stdout: audit('NOT WEAKENED\n') })],
    ['unreadable output', 'not JSON'],
    ['missing verdict', '{}'],
    ['unknown verdict', audit('UNKNOWN\n')],
    ['failed result', audit('NOT WEAKENED\n', 3, 'record write failed')],
    ['contradictory verdict', audit('NOT WEAKENED\nWEAKENED\n')],
  ])('fails closed on %s, with diagnostics and no PR or waiver', async (_name, answer) => {
    const { result, calls } = await run(answer);
    expect(result).toMatchObject({ ok: false, step: 'codex-audit' });
    expect(result.reason).toBeTruthy();
    expect(result.reason).toMatch(/retry|human review/i);
    expect(calls.some(c => c.args.includes('open-pr') || c.args.some(a => /waiver|ruled-weakened/.test(a)))).toBe(false);
    expect(calls.at(-1).args).toContain('release');
  });

  it('refuses an unresolved card head before running the audit or opening a PR', async () => {
    const { result, calls } = await run(audit('NOT WEAKENED\n'), 'unresolved');
    expect(result).toMatchObject({ ok: false, step: 'codex-audit' });
    expect(calls.some(c => c.args.includes('codex-audit') || c.args.includes('open-pr'))).toBe(false);
    expect(calls.at(-1).args).toContain('release');
  });

  describe('canonical gate contract', () => {
    const FIXED_POLICY = [], policy = vi.fn(() => FIXED_POLICY);
    let defaulted = 0;
    const forwarded = [];
    const explicitPolicies = [];
    const intercepted = [];
    let armed = false;
    const base = 'b'.repeat(40), fingerprint = 'd'.repeat(64);
    const home = posix.join('/', 'nonexistent', 'card-audit-fixture', 'home');
    const prefs = posix.join('/', 'nonexistent', 'card-audit-fixture', 'prefs.json');
    const ledger = join(home, 'audit.jsonl');
    const writer = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'settings', 'prototype-load.json');
    const paths = [writer, prefs, ledger, join(home, 'workspace/.operations/coordination/ruled-weakened.jsonl'),
      join(home, 'workspace/.operations/handoff/waiver-requests.jsonl')];
    const green = { head, base, questionHash: QUESTION_HASH, at: '2026-12-19T00:00:00Z', verdict: 'NOT WEAKENED', findings: [] };
    let repo, checkCanonicalAuditForOpen, spies, clock;
    beforeAll(async () => {
      repo = mkdtempSync(join(tmpdir(), 'card-canonical-gate-'));
      vi.doMock('../codex-audit.mjs', async importOriginal => {
        const real = await importOriginal();
        return { ...real, resolvePriorQuestionHashes: policy, findAudit: (records, options) => {
          let priorQuestionHashes = options.priorQuestionHashes;
          if (priorQuestionHashes === undefined) {
            defaulted += 1; priorQuestionHashes = policy();
            forwarded.push(priorQuestionHashes);
          } else {
            explicitPolicies.push(priorQuestionHashes);
          }
          return real.findAudit(records, { ...options, priorQuestionHashes });
        } };
      });
      vi.doMock('node:fs', async importOriginal => {
        const real = await importOriginal();
        const guard = (owner, name, label = name) => (...args) => {
          if (!armed) return owner[name](...args);
          intercepted.push([label, String(args[0])]);
          throw new Error('unexpected real filesystem read');
        };
        const stubs = Object.fromEntries(['readFileSync', 'existsSync', 'statSync']
          .map(name => [name, guard(real.default, name)]));
        const promises = { ...real.default.promises,
          readFile: guard(real.default.promises, 'readFile', 'promises.readFile') };
        return { ...real, ...stubs, promises, default: { ...real.default, ...stubs, promises } };
      });
      vi.resetModules();
      ({ checkCanonicalAuditForOpen } = await import('../canonical-audit-gate.mjs'));
    });
    afterAll(() => {
      vi.doUnmock('../codex-audit.mjs'); vi.doUnmock('node:fs'); vi.resetModules();
      rmSync(repo, { recursive: true, force: true });
    });
    beforeEach(() => {
      intercepted.length = 0;
      policy.mockClear(); defaulted = 0; forwarded.length = 0; explicitPolicies.length = 0;
      clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-20T00:00:00Z'));
      const forbidden = () => { throw new Error('unexpected real filesystem read'); };
      spies = ['readFileSync', 'existsSync', 'statSync'].map(name => vi.spyOn(fs, name).mockImplementation(forbidden));
      spies.push(vi.spyOn(fs.promises, 'readFile').mockImplementation(forbidden));
      syncBuiltinESMExports();
      armed = true;
    });
    afterEach(() => { armed = false; spies.forEach(spy => spy.mockRestore()); clock.mockRestore(); syncBuiltinESMExports(); });
    const gitForms = () => [
      ['-C', repo, 'rev-parse', '--verify', '--end-of-options', `${head}^{commit}`],
      ['-C', repo, 'rev-list', '--parents', '-n', '1', head],
      ['-C', repo, 'merge-base', '--all', '--end-of-options', 'origin/main', head],
      ['-C', repo, 'diff', '--quiet', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--end-of-options', base, head],
    ];
    function fixture({ records = [], unreadable = false, injectRead = true } = {}) {
      const reads = [], calls = [];
      const files = new Map([[writer, JSON.stringify({ auditRecordPath: posix.join('~', 'audit.jsonl') })],
        [prefs, '{}'], [ledger, records.map(record => JSON.stringify(record)).join('\n')], ...paths.slice(3).map(path => [path, ''])]);
      const readFile = path => {
        reads.push(path);
        if (path === ledger && unreadable) throw Object.assign(new Error('unreadable ledger'), { code: 'EACCES' });
        if (!files.has(path)) throw Object.assign(new Error('unknown fixture path'), { code: 'ENOENT' });
        return files.get(path);
      };
      const exec = (command, args) => {
        calls.push([command, args]);
        const form = gitForms().findIndex(allowed => JSON.stringify(allowed) === JSON.stringify(args));
        if (command !== 'git' || form === -1) throw new Error(`unexpected exec: ${command} ${args.join(' ')}`);
        if (form === 3) throw Object.assign(new Error('fixture has changes'), { status: 1 });
        return [head, `${head} ${base}`, base][form];
      };
      const result = checkCanonicalAuditForOpen({ repo, ref: 'lane/card', sha: head,
        env: { HOME: home, WE_PLATFORM_PREFERENCES_FILE: prefs }, ...(injectRead ? { readFile } : {}), exec,
        fetchMain: () => {}, ancestor: () => true, liveFingerprint: () => fingerprint, warn: () => {} });
      return { result, reads, calls };
    }
    function assertInjectedOnly(calls, reads) {
      expect(intercepted).toEqual([]);
      spies.forEach(spy => expect(spy).not.toHaveBeenCalled());
      reads.forEach(path => expect(paths).toContain(path));
      calls.forEach(([command, args]) => { expect(command).toBe('git'); expect(gitForms()).toContainEqual(args); });
    }
    it('an unaudited card head is refused by the canonical gate', () => {
      const { result, calls, reads } = fixture();
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', sha: head });
      expect(result.message).toContain(`codex-audit --base=origin/main --head=${head}`);
      assertInjectedOnly(calls, reads);
    });
    it('a WEAKENED card head with no matching ruling is refused by the canonical gate', () => {
      const { result, calls, reads } = fixture({ records: [{ ...green, verdict: 'WEAKENED', findings: ['missing guard'] }] });
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-weakened', sha: head });
      assertInjectedOnly(calls, reads);
    });
    it('a NOT WEAKENED record for the exact card head is admitted', () => {
      const { result, calls, reads } = fixture({ records: [green] });
      expect(result).toMatchObject({ ok: true, sha: head });
      expect(reads).toContain(ledger);
      expect(calls).toEqual(expect.arrayContaining([['git', gitForms()[2]], ['git', gitForms()[3]]]));
      assertInjectedOnly(calls, reads);
    });
    it('a NOT WEAKENED record for another head is refused', () => {
      const { result, calls, reads } = fixture({ records: [{ ...green, head: 'c'.repeat(40), fingerprint }] });
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', record: null });
      assertInjectedOnly(calls, reads);
    });
    it('the canonical gate check spawns no git', () => {
      const { result, calls, reads } = fixture({ records: [green] });
      expect(result.ok).toBe(true);
      assertInjectedOnly(calls, reads);
      expect(calls.some(([, args]) => args.includes('fetch') || (args[2] === 'diff' && (!args.includes('--quiet') || args.includes('HEAD'))))).toBe(false);
    });
    it('an unreadable audit ledger is refused by the canonical gate', () => {
      const { result, calls, reads } = fixture({ unreadable: true });
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', sha: head });
      assertInjectedOnly(calls, reads);
    });
    it("the filesystem guard intercepts the gate's own named node:fs import", () => {
      const { result, reads } = fixture({ records: [green], injectRead: false });
      expect(intercepted[0]).toEqual(['readFileSync', writer]);
      expect(result).toMatchObject({ ok: false, reason: 'canonical-audit-missing', sha: head });
      expect(reads).toEqual([]);
    });
    it('the filesystem guard covers named and default access to every guarded function', async () => {
      const mocked = await import('node:fs');
      const path = join(home, 'guard-probe'), expected = [];
      for (const name of ['readFileSync', 'existsSync', 'statSync']) {
        for (const owner of [mocked, mocked.default]) {
          expect(() => owner[name](path)).toThrow('unexpected real filesystem read');
          expected.push([name, path]);
        }
      }
      for (const owner of [mocked, mocked.default]) {
        expect(() => owner.promises.readFile(path)).toThrow('unexpected real filesystem read');
        expected.push(['promises.readFile', path]);
      }
      expect(intercepted).toEqual(expected);
    });
    it('the canonical gate check reads no file outside the fixture', () => {
      for (const records of [[], [{ ...green, verdict: 'WEAKENED', findings: ['missing guard'] }], [green]]) {
        policy.mockClear(); defaulted = 0; forwarded.length = 0; explicitPolicies.length = 0;
        const { calls, reads } = fixture({ records });
        assertInjectedOnly(calls, reads);
        if (records.length) {
          expect(defaulted).toBeGreaterThanOrEqual(1);
          expect(policy).toHaveBeenCalled();
          expect(forwarded.length).toBeGreaterThan(0);
          forwarded.forEach(value => expect(value).toBe(FIXED_POLICY));
          // Syntax validation bypasses policy resolution; evidence lookup above
          // must still forward the exact injected policy, without host reads.
          expect(explicitPolicies.length).toBeGreaterThan(0);
          explicitPolicies.forEach(value => expect(value).toEqual([]));
        }
      }
      expect(policy).toHaveBeenCalled();
      // This probe covers the default-object spy; the dedicated gate probe covers named imports.
      expect(() => fs.readFileSync(join(home, 'guard-probe'))).toThrow('unexpected real filesystem read');
      expect(spies[0]).toHaveBeenCalledOnce();
    });
  });
});

describe('landPreventionCard — the real acquire → file-item → commit → verify → open-pr → release sequence', () => {
  // #4317 advisory review (2026-09-29 04:47, logic): a hash-id card has no `num`, and the first cut fell back to
  // ONE shared `lane/x-prevention-card` ref — two in-flight hash-id cards then collided on the same branch.
  it('two unnumbered (hash-id) cards open on DISTINCT branch refs', async () => {
    const refFor = async (rel, session) => {
      const fileOk = JSON.stringify({ verdict: { num: null, rel } });
      const { exec, calls } = scriptedExec([ACQUIRE_OK, fileOk, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      const result = await landPreventionCard({ ...INPUT, session }, {
        exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {},
      });
      expect(result.ok).toBe(true);
      return calls[5].args.find((a) => a.startsWith('--ref=')).slice('--ref='.length);
    };
    const a = await refFor('backlog/xab12cd-file-the-prevention.md', 'prevention-card-a');
    const b = await refFor('backlog/xef34gh-file-the-prevention.md', 'prevention-card-b');
    expect(a).toBe('lane/xab12cd-prevention-card');
    expect(b).toBe('lane/xef34gh-prevention-card');
    // No id derivable from the path at all → the job's own (unique) session slug, never a shared constant.
    const c = await refFor('backlog/weird.md', 'prevention-card-c');
    expect(c).toBe('lane/prevention-card-c');
    // A plain slug word is never mistaken for a hash id (it would collide across cards again).
    const d = await refFor('backlog/file-the-prevention.md', 'prevention-card-d');
    expect(d).toBe('lane/prevention-card-d');
  });

  it('splices the canonical-origin anchor into the lane-pool acquire argv (a lane has no trusted origin of its own)', async () => {
    vi.stubEnv('LANE_POOL_CANONICAL_ORIGIN', 'git@github.com:o/r.git');
    try {
      const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp: () => '/tmp/land-prevention-card-x', rmTmp: () => {}, writeFile: () => {} });
      expect(calls[0].args.slice(1)).toEqual(['acquire', '--purpose=prevention-card', '--session=prevention-card-test', '--origin=git@github.com:o/r.git', '--wait-ms=120000', '--json']);
    } finally { vi.unstubAllEnvs(); }
  });

  it('lands the card: reaches an opened, labelled PR, and releases the lane', async () => {
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
    const written = [];
    const result = await landPreventionCard(INPUT, {
      exec, write: () => {}, mkTmp: () => '/tmp/land-prevention-card-x', rmTmp: () => {}, writeFile: (p, c) => written.push({ p, c }),
    });
    expect(written.find(({ p }) => p.endsWith('commit-msg.txt')).c.split('\n')[0]).toBe('WE #9001: prevention — Reject malformed flags (from #42 review)');
    expect(result).toEqual({ ok: true, step: 'done', num: 9001, rel: 'backlog/9001-file-the-prevention.md', pr: 5555, url: 'https://github.com/web-everything/web-everything/pull/5555', reason: null });

    // acquire — a real lane, never the daemon clone that spawned this job.
    expect(calls[0].cmd).toBe('node');
    expect(calls[0].args[0]).toMatch(/scripts[/\\]lane-pool\.mjs$/);
    // (canonical-origin anchor flags depend on whether the test runs from a lane or a primary; asserted in lane-acquire-origin.test.mjs)
    expect(calls[0].args.slice(1).filter(a => !/^--(origin|reference)=/.test(a))).toEqual(['acquire', '--purpose=prevention-card', '--session=prevention-card-test', '--wait-ms=120000', '--json']);
    // file-item — IN the acquired lane (cwd), running the LANE's OWN run.mjs (never a run.mjs resolved from
    // wherever this script itself lives — codex plan review, 2026-09-28: `scaffold-io.mjs`/`file-item-io.mjs`
    // resolve their repo root by SCRIPT LOCATION, not cwd, so running the wrong run.mjs would silently re-file
    // the card into the WRONG checkout even with `cwd: lane` set).
    expect(calls[1].opts.cwd).toBe('/workspace/.lanes/web-everything/lane-7');
    expect(calls[1].args[0]).toBe('/workspace/.lanes/web-everything/lane-7/scripts/operations/run.mjs');
    expect(calls[1].args).toContain('file-item');
    expect(calls[1].args).toContain('--title=Prevention — Reject malformed flags (from o/r#42 review)');
    // git add + commit, in the lane, of exactly the filed card.
    expect(calls[2].cmd).toBe('git');
    expect(calls[2].args).toEqual(['-C', '/workspace/.lanes/web-everything/lane-7', 'add', '--', 'backlog/9001-file-the-prevention.md']);
    expect(calls[3].cmd).toBe('git');
    expect(calls[3].args[0]).toBe('-C');
    expect(calls[3].args).toContain('commit');
    // verify — for real, `mode=run`, over the lane, via the LANE's OWN run.mjs.
    expect(calls[4].args[0]).toBe('/workspace/.lanes/web-everything/lane-7/scripts/operations/run.mjs');
    expect(calls[4].args).toContain('verify');
    expect(calls[4].args).toContain('--checkout=/workspace/.lanes/web-everything/lane-7');
    expect(calls[4].args).toContain('--mode=run');
    // open-pr — label-on-green, requiring the fresh verify marker, via the LANE's OWN run.mjs.
    expect(calls[5].args[0]).toBe('/workspace/.lanes/web-everything/lane-7/scripts/operations/run.mjs');
    expect(calls[5].args).toContain('open-pr');
    expect(calls[5].args).toContain('--mode=label-on-green');
    expect(calls[5].args).toContain('--requireVerified=true');
    expect(calls[5].args.some((a) => a.startsWith('--ref=lane/9001-'))).toBe(true);
    // release — the pool slot is freed once the content is pushed, by lane NUMBER.
    expect(calls[7].args).toEqual(expect.arrayContaining(['release', '--lane=7', '--session=h']));
    expect(calls[7].opts.env.CLAUDE_CODE_SESSION_ID).toBe('');
    expect(written.some((w) => w.p.endsWith('commit-msg.txt') && w.c.includes('Co-Authored-By'))).toBe(true);
    expect(written.some((w) => w.p.endsWith('pr-body.md') && w.c.includes(INPUT.digest))).toBe(true);
  });

  // web-everything/web-everything#2766's own approval (2026-09-27) FAILED live because the OLD synchronous seam
  // (this file's own predecessor, inline in `review-set-label.mjs` before #4317) fell back to `execFileSync`'s
  // thrown `e.message` — Node's "Command failed: <cmd> <args…>" reconstruction — whenever `e.stderr` was empty,
  // which leaked a fragment of THIS CALL'S OWN argv (the multi-line digest running straight into the next
  // `--scope=` flag) instead of the real reason. The fix moved here with the rest of the seam: `e.stdout`
  // carries a real, structured `file-item` payload on an ordinary refusal, and it wins whenever it parses.
  it('#2766 regression, preserved at its new home: a real file-item refusal reports its own `.error`, never a leaked argv fragment', async () => {
    const digest = 'multi\nline\ndigest\ntext\n1. Reject malformed flags';
    const realError = 'locus-prefix: 1 bare code-path ref(s) lack a <repo>: prefix (#883)';
    const refusalStdout = JSON.stringify({ stopped: 'effect-halted', error: realError });
    const { exec, calls } = scriptedExec([
      ACQUIRE_OK,
      (cmd, args) => {
        const e = new Error(`Command failed: node scripts/operations/run.mjs file-item --digest=${digest} --scope=we:x --json`);
        e.status = 1; e.stdout = refusalStdout; e.stderr = '';
        throw e;
      },
      'released',
    ]);
    const result = await landPreventionCard({ ...INPUT, digest }, { exec, write: () => {} });
    expect(result).toMatchObject({ ok: false, step: 'file-item', reason: realError });
    expect(result.reason).not.toContain('--scope=');
    expect(calls).toHaveLength(3); // acquire, file-item (thrown), release — never a 4th, unretried call
  });

  it('acquire refusal: fails cleanly with no lane to release', async () => {
    const err = new Error('no free lane');
    const { exec, calls } = scriptedExec([err]);
    const result = await landPreventionCard(INPUT, { exec, write: () => {} });
    expect(result).toMatchObject({ ok: false, step: 'acquire' });
    expect(calls).toHaveLength(1); // no release call — nothing was ever acquired
  });

  it('a file-item refusal releases the lane and reports the real reason', async () => {
    const refused = JSON.stringify({ stopped: 'effect-halted', error: 'locus-prefix: bare ref' });
    const { exec, calls } = scriptedExec([ACQUIRE_OK, refused, 'released']);
    const result = await landPreventionCard(INPUT, { exec, write: () => {} });
    expect(result).toMatchObject({ ok: false, step: 'file-item', reason: 'locus-prefix: bare ref' });
    expect(calls.at(-1).args).toEqual(expect.arrayContaining(['release', '--lane=7']));
  });

  it('a red gate releases the lane and never opens a PR', async () => {
    const red = JSON.stringify({ verdict: { ok: false, blocking: [{ check: 'check:standards', why: 'failed', detail: '1 error' }] } });
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', red, 'released']);
    const result = await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {} });
    expect(result).toMatchObject({ ok: false, step: 'verify', num: 9001, rel: 'backlog/9001-file-the-prevention.md' });
    expect(result.reason).toContain('check:standards');
    expect(calls.at(-1).args).toEqual(expect.arrayContaining(['release']));
  });

  it('a refused PR (e.g. red required check) still releases the lane and reports the PR number if one exists', async () => {
    const refused = JSON.stringify({
      findings: { submit: { effects: [{ result: { outcome: 'refused', reason: 'check-red', pr: 5556, url: 'https://x/5556' } }] } },
    });
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, refused, 'released']);
    const result = await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {} });
    expect(result).toMatchObject({ ok: false, step: 'open-pr', pr: 5556, reason: 'check-red' });
    // release happens even on an open-pr refusal (the lane's local worktree is done either way).
    expect(calls.some((c) => c.args?.includes?.('release'))).toBe(true);
  });

  // codex plan review (2026-09-28), finding 3: `mkTmp()`/`writeFile()` for the PR body used to sit OUTSIDE
  // any try/catch — a throw there (a full disk, a permission error) propagated out of this async function
  // uncaught, leaking the lane forever (never released) instead of failing cleanly.
  it('a PR-body write failure still releases the lane and fails cleanly, never leaking or throwing', async () => {
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, 'released']);
    const result = await landPreventionCard(INPUT, {
      exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {},
      // Succeeds for the commit-msg write, throws only on the LATER pr-body write.
      writeFile: (p) => { if (String(p).endsWith('pr-body.md')) throw new Error('ENOSPC: no space left'); },
    });
    expect(result).toMatchObject({ ok: false, step: 'unexpected' });
    expect(result.reason).toContain('ENOSPC');
    expect(calls.at(-1).args).toEqual(expect.arrayContaining(['release', '--lane=7']));
  });

  // #4317 advisory review (2026-09-29): every run used to `mkdtempSync` TWO scratch dirs (commit message, PR
  // body) and never remove either — a permanent `land-prevention-card-*` leak in the OS temp dir per filing.
  // Real dirs here (the default `rmTmp`), so the assertion is on the filesystem, not on a stub's call count.
  describe('scratch dir cleanup — the one scratch dir is created once and removed on every exit path', () => {
    const realScratch = () => {
      const made = [];
      const mkTmp = () => { const d = mkdtempSync(join(tmpdir(), 'land-prevention-card-test-')); made.push(d); return d; };
      return { made, mkTmp };
    };

    it('success: exactly one scratch dir, gone after the job returns', async () => {
      const { exec } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      const { made, mkTmp } = realScratch();
      const result = await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp });
      expect(result.ok).toBe(true);
      expect(made).toHaveLength(1);
      expect(existsSync(made[0])).toBe(false);
    });

    it('failure after the commit (gate red): the scratch dir is still removed', async () => {
      const VERIFY_RED = JSON.stringify({ verdict: { ok: false, blocking: ['x'] } });
      const { exec } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_RED, 'released']);
      const { made, mkTmp } = realScratch();
      const result = await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp });
      expect(result).toMatchObject({ ok: false, step: 'verify' });
      expect(made).toHaveLength(1);
      expect(existsSync(made[0])).toBe(false);
    });
  });
});

// Dedupe before filing (operator go 2026-10-10): a REAL lane dir holding a real open card, the real planner, only the
// policy and the PR lookup injected (no gh, no settings file read).
describe('landPreventionCard — dedupe before filing', () => {
  const CLAIM = 'Treat any non-empty probeErrors as unreadable, or have readPrFacts expose a degraded flag. Add a table-driven test over each probe error string.';
  const AGAIN = 'Make deriveRow treat any non-empty facts.probeErrors as unreadable. Add a table-driven test over every probe error readPrFacts can emit.';
  const cardText = (status) => `---\nkind: story\nstatus: ${status}\ndateOpened: "2026-10-03"\n---\n\n`
    + `# Prevention — Treat probeErrors as unreadable (from o/r#10 review)\n\nFiled mechanically ON APPROVAL — owed:\n\n`
    + `1. \`we:scripts/review-ledger-check.mjs:40\` — ${CLAIM}\n\n## Done when\n\n1. tests pass\n`;
  const REL = 'backlog/4706-prevention-treat-probeerrors.md';
  let lane;
  const setup = (status = 'open') => {
    lane = mkdtempSync(join(tmpdir(), 'land-prevention-dedupe-'));
    mkdirSync(join(lane, 'backlog'));
    writeFileSync(join(lane, REL), cardText(status));
    return JSON.stringify({ lane: 7, path: lane, session: 's', holder: 'h' });
  };
  const dedupe = (input, o) => runCardDedupe(input, { ...o, loadPolicy: () => ({ dedupe: true, similarity: 0.3, source: { dedupe: 'test', similarity: 'test' } }), readPrCards: () => [] });
  const input = (file = 'scripts/review-ledger-check.mjs') => ({
    ...INPUT, title: 'Prevention — Make deriveRow treat probeErrors as unreadable (from o/r#77 review)',
    digest: `Filed mechanically ON APPROVAL — owed:\n\n1. \`we:${file}:44\` — ${AGAIN}\n\nIdempotency key (do not edit): approval-prevention-key:o/r#77@abc`,
    scope: `we:${file}`,
  });
  const cleanup = () => rmSync(lane, { recursive: true, force: true });

  it.each([false, true])('batches each file in a mention filing (mixed=%s) and dedupes a retry', async mixed => {
    const acquire = setup();
    const pendingDir = join(lane, 'pending');
    try {
      const filing = input();
      if (mixed) {
        filing.digest = filing.digest.replace('\n\nIdempotency key', '\n\n2. `we:scripts/other.mjs:1` — Reject malformed flags before dispatch.\n\nIdempotency key');
        filing.scope += ',we:scripts/other.mjs';
      }
      const { exec, calls } = scriptedExec([acquire, 'staged', ...(mixed ? [FILE_ITEM_OK] : []), 'released']);
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const result = await realLandPreventionCard(filing, { exec, dedupe, batch, pendingDir, write: () => {} });
      expect(result).toMatchObject({ ok: true, step: 'batched', pr: null });
      expect(batch).toHaveBeenCalledTimes(mixed ? 2 : 1);
      const paths = batch.mock.calls.map(([entry]) => entry.cardPath);
      const sidecar = paths.find(path => path.startsWith('backlog/raised-by/'));
      expect(sidecar).toMatch(/^backlog\/raised-by\/4706\/77-[a-f0-9]{24}\.md$/);
      expect(batch.mock.calls.find(([entry]) => entry.cardPath === sidecar)[0].idemKey)
        .toBe(`prevention:raised-by:4706:${sidecar.split('/').at(-1).slice(0, -3)}`);
      if (mixed) expect(batch.mock.calls.find(([entry]) => entry.cardPath === 'backlog/9001-file-the-prevention.md')[0].idemKey).toBe('prevention:9001');
      expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some(op => args.includes(op)))).toBe(false);
      if (!mixed) {
        const retry = scriptedExec([acquire, 'released']);
        expect(await realLandPreventionCard(filing, { exec: retry.exec, dedupe, batch, pendingDir, write: () => {} }))
          .toMatchObject({ step: 'mentioned' });
        expect(batch).toHaveBeenCalledTimes(1);
      }
    } finally { cleanup(); }
  });

  it('lands a mention-only filing through the ordinary PR path when every member has batching disabled', async () => {
    const acquire = setup();
    try {
      const { exec, calls } = scriptedExec([acquire, 'staged', 'committed', VERIFY_GREEN, 'a'.repeat(40),
        JSON.stringify({ verdict: { ok: true, code: 0, stdout: 'NOT WEAKENED\n', stderr: '' } }),
        OPEN_PR_OPENED, 'labelled', 'released']);
      const batch = vi.fn(async () => ({ batched: false, disabled: true }));
      const result = await realLandPreventionCard(input(), {
        exec, dedupe, batch, pendingDir: join(lane, 'pending'), write: () => {},
      });

      expect(result).toMatchObject({ ok: true, step: 'done', num: null, rel: null, pr: 5555, mentions: 1 });
      expect(batch).toHaveBeenCalledTimes(1);
      expect(batch.mock.calls[0][0].cardPath).toMatch(/^backlog\/raised-by\/4706\//);
      expect(calls.filter(({ args }) => ['commit', 'verify', 'codex-audit', 'open-pr'].some(op => args.includes(op)))
        .map(({ args }) => args.find(arg => ['commit', 'verify', 'codex-audit', 'open-pr'].includes(arg))))
        .toEqual(['commit', 'verify', 'codex-audit', 'open-pr']);
      expect(calls.some(({ args }) => args.includes('file-item'))).toBe(false);
      expect(calls.at(-1).args).toContain('release');
    } finally { cleanup(); }
  });

  it('rejects an unidentifiable mentioned path before admitting any member of a mixed filing', async () => {
    const acquire = setup();
    const originalRaisedByFile = raisedByFile;
    const mention = vi.spyOn(raisedBy, 'raisedByFile').mockImplementation((id, line) => ({
      ...originalRaisedByFile(id, line), path: 'backlog/unidentified.md',
    }));
    try {
      const filing = input();
      filing.digest = filing.digest.replace('\n\nIdempotency key',
        '\n\n2. `we:scripts/other.mjs:1` — Reject malformed flags before dispatch.\n\nIdempotency key');
      filing.scope += ',we:scripts/other.mjs';
      const { exec, calls } = scriptedExec([acquire, 'staged', FILE_ITEM_OK, 'released']);
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const result = await realLandPreventionCard(filing, {
        exec, dedupe, batch, pendingDir: join(lane, 'pending'), write: () => {},
      });

      expect(result).toMatchObject({ ok: false, step: 'batch', rel: 'backlog/9001-file-the-prevention.md',
        reason: 'invalid collector member: backlog/unidentified.md' });
      expect(mention).toHaveBeenCalledTimes(1);
      expect(batch).not.toHaveBeenCalled();
      expect(calls.some(({ args }) => args.includes('file-item'))).toBe(true);
      expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some(op => args.includes(op)))).toBe(false);
      expect(calls.at(-1).args).toContain('release');
    } finally {
      mention.mockRestore();
      cleanup();
    }
  });

  it.each(['all', 'sidecar'])('spools every unbatched file on refusal (%s) and drains sidecars', async refused => {
    const acquire = setup();
    const pendingDir = join(lane, 'pending');
    try {
      const filing = input();
      filing.digest = filing.digest.replace('\n\nIdempotency key', '\n\n2. `we:scripts/other.mjs:1` — Reject malformed flags before dispatch.\n\nIdempotency key');
      const { exec, calls } = scriptedExec([acquire, 'staged', FILE_ITEM_OK, 'released']);
      const batch = vi.fn(async entry => refused === 'sidecar' && !entry.cardPath.includes('/raised-by/')
        ? { batched: true, batchRef: 'lane/card-batch-prevention-1' }
        : { batched: false, reason: 'lease-held' });
      expect(await realLandPreventionCard(filing, { exec, dedupe, batch, pendingDir, readFile: path => existsSync(path) ? readFileSync(path, 'utf8') : 'new card bytes', write: () => {} }))
        .toMatchObject({ ok: true, step: 'held', pr: null });
      expect(batch).toHaveBeenCalledTimes(2);
      const entries = readdirSync(pendingDir).map(name => JSON.parse(readFileSync(join(pendingDir, name), 'utf8')));
      expect(entries).toHaveLength(refused === 'all' ? 2 : 1);
      for (const entry of entries) expect(entry.idemKey).toBe(`prevention:${entry.cardId}`);
      expect(entries.some(entry => entry.rel.includes('/raised-by/'))).toBe(true);
      expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some(op => args.includes(op)))).toBe(false);
      const recoveredLane = join(lane, 'recovery');
      const drain = vi.fn(async entry => {
        expect(readFileSync(join(recoveredLane, entry.cardPath), 'utf8')).toBe(entries.find(saved => saved.rel === entry.cardPath).content);
        return { batched: true, batchRef: 'lane/card-batch-prevention-1' };
      });
      await drainPendingPrevention({ lane: recoveredLane }, { pendingDir, exec: () => '', batch: drain, write: () => {} });
      expect(drain).toHaveBeenCalledTimes(entries.length);
      expect(readdirSync(pendingDir)).toEqual([]);
      for (const entry of entries) expect(existsSync(join(recoveredLane, entry.rel))).toBe(false);
    } finally { cleanup(); }
  });

  it.each(['disabled', 'refused', 'throws'])(
    'never publishes a partially admitted filing and preserves outstanding bytes when later admission %s',
    async outcome => {
      const acquire = setup();
      const pendingDir = join(lane, 'pending');
      try {
        const filing = input();
        filing.digest = filing.digest.replace('\n\nIdempotency key',
          '\n\n2. `we:scripts/other.mjs:1` — Reject malformed flags before dispatch.\n\nIdempotency key');
        filing.scope += ',we:scripts/other.mjs';
        const newCard = 'backlog/9001-file-the-prevention.md';
        writeFileSync(join(lane, newCard), '# New prevention card\nCafé\r\n');
        const { exec, calls } = scriptedExec([acquire, 'staged', FILE_ITEM_OK, 'released']);
        const outstanding = new Map();
        const batch = vi.fn(async entry => {
          if (entry.cardPath === newCard) {
            return { batched: true, batchRef: 'lane/card-batch-prevention-1' };
          }
          outstanding.set(entry.cardPath, { entry, bytes: readFileSync(join(lane, entry.cardPath)) });
          if (outcome === 'throws') throw new Error('admission unavailable');
          return { batched: false, ...(outcome === 'disabled' ? { disabled: true } : { retryable: true }),
            reason: outcome === 'disabled' ? 'policy off' : 'lease-held' };
        });

        const result = await realLandPreventionCard(filing, { exec, dedupe, batch, pendingDir, write: () => {} });

        expect(result).toMatchObject({ ok: true, step: 'held', pr: null, url: null });
        expect(batch).toHaveBeenCalledTimes(2);
        expect(batch.mock.calls[0][0].cardPath).toBe(newCard);
        expect(outstanding.size).toBe(1);
        expect([...outstanding.keys()][0]).toMatch(/^backlog\/raised-by\/4706\//);
        const saved = readdirSync(pendingDir).map(name => JSON.parse(readFileSync(join(pendingDir, name), 'utf8')));
        expect(saved.map(entry => entry.rel).sort()).toEqual([...outstanding.keys()].sort());
        for (const entry of saved) {
          const original = outstanding.get(entry.rel);
          expect(entry.idemKey).toBe(original.entry.idemKey);
          expect(entry.idemKey).toBe(`prevention:${entry.cardId}`);
          expect(entry.source).toEqual(original.entry.source);
          expect(Buffer.from(entry.content, 'utf8')).toEqual(original.bytes);
        }
        expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some(op => args.includes(op)))).toBe(false);
        expect(calls.at(-1).args).toContain('release');
      } finally { cleanup(); }
    },
  );

  it('A1 duplicate creates one raise file, admitted to the collector, and leaves the parent byte-identical', async () => {
    const acquire = setup();
    try {
      const { exec, calls } = scriptedExec([acquire, 'added-card', 'released']);
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const result = await landPreventionCard(input(), {
        exec, batch, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, dedupe,
        writeFile: (p, c, e) => { if (p.startsWith(lane)) writeFileSync(p, c, e); },
      });
      expect(result).toMatchObject({ ok: true, step: 'batched', num: null, rel: null, pr: null, mentions: 1 });
      expect(batch).toHaveBeenCalledTimes(1);
      expect(batch.mock.calls[0][0].cardPath).toMatch(/^backlog\/raised-by\/4706\//);
      expect(batch.mock.calls[0][0].idemKey).toMatch(/^prevention:raised-by:4706:/);
      expect(calls.some((c) => c.args.includes('file-item') || c.args.includes('open-pr') || c.args.includes('commit'))).toBe(false);
      expect(calls[1].args.slice(0, 4)).toEqual(['-C', lane, 'add', '--']);
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('open'));
      expect(readRaisedBy('4706', lane)).toHaveLength(1);
      expect(readRaisedBy('4706', lane)[0].line).toContain('approval-prevention-key:o/r#77@abc');
      const retry = scriptedExec([acquire, 'released']);
      const writeAgain = vi.fn();
      const again = await landPreventionCard(input(), { exec: retry.exec, dedupe, write: () => {}, writeFile: writeAgain });
      expect(again).toMatchObject({ ok: true, step: 'mentioned' });
      expect(writeAgain).not.toHaveBeenCalled();
      expect(readRaisedBy('4706', lane)).toHaveLength(1);
    } finally { cleanup(); }
  });

  it('dry-run lists the exact new file without acquiring a lane or modifying the parent', async () => {
    setup();
    try {
      const exec = vi.fn();
      const write = vi.fn();
      const result = await landPreventionCard({ ...input(), dryRun: true, root: lane }, { exec, write, dedupe });
      expect(result).toMatchObject({ ok: true, step: 'dry-run', modifies: [] });
      expect(result.creates).toHaveLength(1);
      expect(result.creates[0]).toMatch(/^backlog\/raised-by\/4706\//);
      expect(exec).not.toHaveBeenCalled();
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('open'));
      expect(readRaisedBy('4706', lane)).toEqual([]);
    } finally { cleanup(); }
  });

  it('a partial dedupe admits the new card and the lane-local mention to the collector together', async () => {
    const acquire = setup();
    try {
      const mixed = input();
      mixed.digest = mixed.digest.replace('\n\nIdempotency key',
        '\n\n2. `we:scripts/other-check.mjs:10` — Reject malformed flags before dispatch.\n\nIdempotency key');
      mixed.scope += ',we:scripts/other-check.mjs';
      const { exec, calls } = scriptedExec([acquire, 'mention-added', FILE_ITEM_OK, 'released']);
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const result = await landPreventionCard(mixed, {
        exec, batch, dedupe, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {},
        writeFile: (p, c, e) => { if (p.startsWith(lane)) writeFileSync(p, c, e); },
      });
      expect(result).toMatchObject({ ok: true, step: 'batched', rel: 'backlog/9001-file-the-prevention.md', pr: null, mentions: 1 });
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('open'));
      expect(readRaisedBy('4706', lane)).toHaveLength(1);
      expect(batch).toHaveBeenCalledTimes(2);
      expect(calls.some(({ args }) => args.includes('file-item'))).toBe(true);
      expect(calls.some(({ args }) => args.includes('open-pr'))).toBe(false);
    } finally { cleanup(); }
  });

  it('a different target file is filed as today, and the open card is untouched', async () => {
    const acquire = setup();
    try {
      const { exec, calls } = scriptedExec([acquire, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      const result = await landPreventionCard(input('scripts/other-check.mjs'), { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {}, dedupe });
      expect(result).toMatchObject({ ok: true, num: 9001 });
      expect(calls[1].args).toContain('file-item');
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('open'));
    } finally { cleanup(); }
  });

  it('a claimed (status active) card is never touched: the finding is filed instead', async () => {
    const acquire = setup('active');
    try {
      const { exec, calls } = scriptedExec([acquire, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      const result = await landPreventionCard(input(), { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {}, dedupe });
      expect(result).toMatchObject({ ok: true, num: 9001 });
      expect(calls[1].args).toContain('file-item');
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('active'));
    } finally { cleanup(); }
  });

  it('a card claimed between the plan and the write is re-checked on the lane copy: filed, not mentioned', async () => {
    const acquire = setup();
    try {
      const { exec, calls } = scriptedExec([acquire, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
      const racing = (i, o) => { const plan = dedupe(i, o); writeFileSync(join(lane, REL), cardText('active')); return plan; };
      const result = await landPreventionCard(input(), { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {}, dedupe: racing });
      expect(result).toMatchObject({ ok: true, num: 9001 });
      const fileArgs = calls[1].args;
      expect(fileArgs).toContain('file-item');
      expect(fileArgs.find((a) => a.startsWith('--digest='))).toContain('probeErrors');
      expect(readFileSync(join(lane, REL), 'utf8')).toBe(cardText('active'));
    } finally { cleanup(); }
  });

  it('a dedupe that throws files exactly as before', async () => {
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, OPEN_PR_OPENED, 'labelled', 'released']);
    const result = await landPreventionCard(INPUT, { exec, write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {}, dedupe: () => { throw new Error('boom'); } });
    expect(result).toMatchObject({ ok: true, num: 9001 });
    expect(calls[1].args).toContain('file-item');
  });
});

// R310 — 2026-11-01 03:25 ET, 75 of 90 pool lanes were released DIRTY with this filer's card files. The lane must be
// clean when `release` runs, on every exit path: removed once the card is durable, saved-then-removed otherwise.
describe('landPreventionCard — the lane is clean before release, on every exit path (R310)', () => {
  const gitIn = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  function realLane() {
    const root = mkdtempSync(join(tmpdir(), 'lpc-r310-'));
    const lane = join(root, 'lane-7');
    mkdirSync(join(lane, 'backlog'), { recursive: true });
    gitIn(lane, ['init', '--quiet', '--initial-branch=main']);
    gitIn(lane, ['config', 'user.email', 't@t.com']);
    gitIn(lane, ['config', 'user.name', 't']);
    writeFileSync(join(lane, 'backlog', '100-old.md'), 'old\n');
    gitIn(lane, ['add', '.']);
    gitIn(lane, ['commit', '--quiet', '-m', 'seed']);
    writeFileSync(join(lane, '.git', '.lane-lease'), JSON.stringify({ session: INPUT.session, holder: 'h', acquiredAt: '2026-11-01T07:25:00Z' }));
    return { root, lane, salvageRoot: join(root, 'salvage') };
  }
  const acquire = (lane) => JSON.stringify({ lane: 7, path: lane, session: 'prevention-card-test', holder: 'h' });
  const REL = 'backlog/xabc123-prevention-guard.md';
  /** A file-item stub that really writes the card into the lane, then answers `answer` (or throws it). */
  const fileItem = (lane, answer) => () => {
    writeFileSync(join(lane, REL), 'card\n');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const releaseSeesStatus = (lane, seen) => () => { seen.push(gitIn(lane, ['status', '--porcelain', '--untracked-files=all'])); return 'released'; };
  const deps = (salvageRoot) => ({
    write: () => {}, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {},
    dedupe: () => null, removeCards: (o) => removeFiledCards({ ...o, salvageRoot }),
    salvageCards: (o) => salvageLaneCards({ ...o, salvageRoot }),
  });

  it.each(['batched', 'failed'])('filer finally preserves replacement holder cards and index (%s)', async outcome => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const other = 'backlog/xnew123-replacement.md';
      let beforeIndex;
      let beforeStatus;
      const replace = () => {
        // A new holder may reacquire under the same session name.
        writeFileSync(join(lane, '.git', '.lane-lease'), JSON.stringify({ session: INPUT.session, holder: 'new-holder', acquiredAt: '2026-11-01T12:25:00Z' }));
        writeFileSync(join(lane, other), 'replacement card\n');
        gitIn(lane, ['add', '--', REL]);
        beforeStatus = gitIn(lane, ['status', '--porcelain', '--untracked-files=all']);
        beforeIndex = readFileSync(join(lane, '.git', 'index'));
      };
      const { exec, calls } = scriptedExec([acquire(lane), () => {
        writeFileSync(join(lane, REL), 'card\n');
        if (outcome === 'failed') { replace(); throw new Error('file-item timed out after lease replacement'); }
        return JSON.stringify({ verdict: { num: null, rel: REL } });
      }, 'released']);
      await landPreventionCard(INPUT, {
        exec, ...deps(salvageRoot), batch: async () => {
          replace();
          return { batched: true, batchRef: 'lane/card-batch-prevention-1' };
        },
      });
      expect(existsSync(join(lane, REL))).toBe(true);
      expect(readFileSync(join(lane, REL), 'utf8')).toBe('card\n');
      expect(readFileSync(join(lane, other), 'utf8')).toBe('replacement card\n');
      expect(readFileSync(join(lane, '.git', 'index'))).toEqual(beforeIndex);
      expect(gitIn(lane, ['status', '--porcelain', '--untracked-files=all'])).toBe(beforeStatus);
      expect(existsSync(salvageRoot)).toBe(false);
      expect(calls.at(-1).args).toContain('--session=h');
      expect(calls.at(-1).opts.env.CLAUDE_CODE_SESSION_ID).toBe('');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each(['missing', 'malformed', 'unreadable', 'missing-holder'])('filer cleanup preserves cards and index when lease evidence is %s', async state => {
    const { root, lane, salvageRoot } = realLane();
    try {
      let beforeIndex;
      const { exec, calls } = scriptedExec([
        state === 'missing-holder' ? JSON.stringify({ lane: 7, path: lane, session: INPUT.session }) : acquire(lane),
        () => {
          writeFileSync(join(lane, REL), 'card\n');
          gitIn(lane, ['add', '--', REL]);
          beforeIndex = readFileSync(join(lane, '.git', 'index'));
          const marker = join(lane, '.git', '.lane-lease');
          if (state === 'missing' || state === 'unreadable') rmSync(marker);
          if (state === 'malformed') writeFileSync(marker, '{bad json');
          if (state === 'unreadable') mkdirSync(marker);
          throw new Error('file-item failed');
        }, 'released',
      ]);
      await landPreventionCard(INPUT, { exec, ...deps(salvageRoot) });
      expect(readFileSync(join(lane, REL), 'utf8')).toBe('card\n');
      expect(readFileSync(join(lane, '.git', 'index'))).toEqual(beforeIndex);
      expect(existsSync(salvageRoot)).toBe(false);
      if (state === 'missing-holder') expect(calls.some(call => call.args.includes('release'))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('forced error: file-item writes the card then times out — the card is saved and the lane is clean at release', async () => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const seen = [];
      const timeout = Object.assign(new Error('spawnSync node ETIMEDOUT'), { code: 'ETIMEDOUT' });
      const { exec } = scriptedExec([acquire(lane), fileItem(lane, timeout), releaseSeesStatus(lane, seen)]);
      const result = await landPreventionCard(INPUT, { exec, ...deps(salvageRoot) });
      expect(result).toMatchObject({ ok: false, step: 'file-item' });
      expect(seen).toEqual(['']);
      const [pool] = readdirSync(salvageRoot).filter((n) => n !== 'index.jsonl');
      const [stamp] = readdirSync(join(salvageRoot, pool));
      expect(readFileSync(join(salvageRoot, pool, stamp, REL), 'utf8')).toBe('card\n');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a staged card with a red commit step is saved and the lane is clean at release', async () => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const seen = [];
      const { exec } = scriptedExec([acquire(lane), fileItem(lane, JSON.stringify({ verdict: { num: null, rel: REL } })),
        () => { gitIn(lane, ['add', '--', REL]); return ''; }, new Error('commit hook refused'), releaseSeesStatus(lane, seen)]);
      const result = await landPreventionCard(INPUT, { exec, ...deps(salvageRoot) });
      expect(result).toMatchObject({ ok: false, step: 'commit' });
      expect(seen).toEqual(['']);
      expect(readFileSync(join(salvageRoot, 'index.jsonl'), 'utf8')).toContain(REL);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each(['batched', 'held'])('%s filing preserves exact handoff bytes and releases a clean lane', async step => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const seen = [];
      const pendingDir = join(root, 'pending');
      const handedOff = [];
      const { exec } = scriptedExec([acquire(lane), fileItem(lane, JSON.stringify({ verdict: { num: null, rel: REL } })), releaseSeesStatus(lane, seen)]);
      const result = await landPreventionCard(INPUT, {
        exec, ...deps(salvageRoot), pendingDir, batch: async entry => {
          handedOff.push(readFileSync(join(entry.laneDir, entry.cardPath), 'utf8'));
          return step === 'batched' ? { batched: true, batchRef: 'lane/card-batch-prevention-1' }
            : { batched: false, retryable: true, reason: 'lease-held' };
        },
      });
      expect(result).toMatchObject({ ok: true, step });
      expect(seen).toEqual(['']);
      expect(handedOff).toEqual(['card\n']);
      if (step === 'held') {
        const [spool] = readdirSync(pendingDir);
        expect(JSON.parse(readFileSync(join(pendingDir, spool), 'utf8'))).toMatchObject({ rel: REL, content: 'card\n' });
      }
      expect(existsSync(join(salvageRoot, 'index.jsonl'))).toBe(false); // durable elsewhere: nothing to salvage
      const retired = join(salvageRoot, 'web-everything', 'retired-cards');
      const [name] = readdirSync(retired);
      expect(readFileSync(join(retired, name), 'utf8')).toBe('card\n');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([
    ['verify', 'refused'], ['verify', 'throw'], ['open-pr', 'refused'], ['open-pr', 'throw'],
  ])('%s failure (%s) preserves committed card bytes and releases a clean lane', async (step, failure) => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const seen = [];
      let committedHead;
      const refused = step === 'verify'
        ? JSON.stringify({ verdict: { ok: false, blocking: ['forced verify failure'] } })
        : JSON.stringify({ findings: { submit: { effects: [{ result: { outcome: 'refused', reason: 'forced open-pr failure' } }] } } });
      const { exec } = scriptedExec([
        acquire(lane), fileItem(lane, JSON.stringify({ verdict: { num: null, rel: REL } })),
        () => { gitIn(lane, ['add', '--', REL]); return ''; },
        () => { gitIn(lane, ['commit', '--quiet', '-m', 'card']); committedHead = gitIn(lane, ['rev-parse', 'HEAD']); return ''; },
        ...(step === 'open-pr' ? [VERIFY_GREEN] : []),
        failure === 'throw' ? new Error(`forced ${step} failure`) : refused,
        releaseSeesStatus(lane, seen),
      ]);
      const result = await landPreventionCard(INPUT, { exec, ...deps(salvageRoot), pendingDir: join(root, 'pending') });
      expect(result).toMatchObject({ ok: false, step });
      expect(seen).toEqual(['']);
      expect(gitIn(lane, ['rev-parse', 'HEAD'])).toBe(committedHead);
      expect(execFileSync('git', ['show', `HEAD:${REL}`], { cwd: lane, encoding: 'utf8' })).toBe('card\n');
      expect(readFileSync(join(lane, REL), 'utf8')).toBe('card\n');
      expect(existsSync(salvageRoot)).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a deduped batch admission (identity match only) saves the lane copy instead of just deleting it', async () => {
    const { root, lane, salvageRoot } = realLane();
    try {
      const seen = [];
      const { exec } = scriptedExec([acquire(lane), fileItem(lane, JSON.stringify({ verdict: { num: null, rel: REL } })), releaseSeesStatus(lane, seen)]);
      const result = await landPreventionCard(INPUT, {
        exec, ...deps(salvageRoot), batch: async () => ({ batched: true, deduped: true, batchRef: 'lane/card-batch-prevention-1' }),
      });
      expect(result).toMatchObject({ ok: true, step: 'batched' });
      expect(seen).toEqual(['']);
      expect(readFileSync(join(salvageRoot, 'index.jsonl'), 'utf8')).toContain(REL);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a lane-cleanup throw never blocks the release', async () => {
    const { exec, calls } = scriptedExec([ACQUIRE_OK, new Error('boom'), 'released']);
    const result = await landPreventionCard(INPUT, { exec, write: () => {}, salvageCards: () => { throw new Error('disk gone'); } });
    expect(result).toMatchObject({ ok: false });
    expect(calls.at(-1).args).toEqual(expect.arrayContaining(['release', '--lane=7']));
  });
});

describe('parseLandPreventionCardArgv — PURE', () => {
  it('parses every required flag', () => {
    expect(parseLandPreventionCardArgv([
      '--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--parent=4075', '--queue=true', '--session=s',
    ])).toEqual({
      title: 't', kind: 'story', size: '3', digest: 'd', scope: 'we:a.mjs', parent: '4075', queue: 'true', session: 's', retract: null,
    });
  });

  it('parses the retraction target only when all three --retract-* flags are present', () => {
    const base = ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s'];
    expect(parseLandPreventionCardArgv([...base, '--retract-repo=o/r', '--retract-pr=7', '--retract-head=abc1234']).retract)
      .toEqual({ repo: 'o/r', pr: '7', headSha: 'abc1234' });
    expect(parseLandPreventionCardArgv([...base, '--retract-repo=o/r', '--retract-pr=7']).retract).toBeNull();
  });

  it('throws, by name, on a missing required flag', () => {
    expect(() => parseLandPreventionCardArgv(['--title=t'])).toThrow(/--kind=/);
  });

  it('defaults an omitted --parent to the empty string', () => {
    expect(parseLandPreventionCardArgv([
      '--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s',
    ]).parent).toBe('');
  });
});

describe('parseRunJsonTail — tolerant of a leading warning line', () => {
  it('parses the JSON payload after a deprecation warning', () => {
    expect(parseRunJsonTail('(node:1) DeprecationWarning: x\n' + JSON.stringify({ ok: true }))).toEqual({ ok: true });
  });
  it('returns null on no parseable JSON', () => {
    expect(parseRunJsonTail('nothing here')).toBeNull();
  });
});

describe('runLandPreventionCardCli — exit-code mapping', () => {
  it('exits 0 and reports the PR on a successful land', async () => {
    const { code, result } = await runLandPreventionCardCli(
      ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s'],
      { land: async () => ({ ok: true, step: 'done', num: 1, rel: 'r', pr: 9, url: 'u', reason: null }), write: () => {} },
    );
    expect(code).toBe(0);
    expect(result.pr).toBe(9);
  });

  it('exits 1 with the step and kind on stderr when the land did not reach a PR', async () => {
    const stderrLines = [];
    const { code } = await runLandPreventionCardCli(
      ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s'],
      {
        land: async () => ({ ok: false, step: 'verify', num: 1, rel: 'r', pr: null, url: null, reason: 'gate red' }),
        write: () => {}, writeErr: (l) => stderrLines.push(l),
      },
    );
    expect(code).toBe(1);
    expect(stderrLines.join('')).toContain('verify: check');
  });

  it('exits 1 on a bad argv, before any land is attempted', async () => {
    let landCalled = false;
    const { code } = await runLandPreventionCardCli(['--title=t'], {
      land: async () => { landCalled = true; return { ok: true }; }, write: () => {}, writeErr: () => {},
    });
    expect(code).toBe(1);
    expect(landCalled).toBe(false);
  });

  it('a failing land with --retract-* flags calls retract once; a retract that throws never changes the exit', async () => {
    const calls = [];
    const argv = ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true',
      '--session=s1', '--retract-repo=o/r', '--retract-pr=7', `--retract-head=${'a'.repeat(40)}`];
    const failing = async () => ({ ok: false, step: 'acquire', num: null, rel: null, pr: null, url: null, reason: 'no lane' });
    const { code } = await runLandPreventionCardCli(argv, {
      land: failing, write: () => {}, writeErr: () => {},
      retract: (r) => { calls.push(r); throw new Error('gh down'); },
    });
    expect(code).toBe(1);
    expect(calls).toEqual([{ repo: 'o/r', pr: '7', headSha: 'a'.repeat(40), session: 's1', result: expect.objectContaining({ step: 'acquire' }) }]);
  });

  it('does NOT retract when a PR may already exist (open-pr named a PR but did not report `opened`)', async () => {
    const calls = [];
    const argv = ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true',
      '--session=s1', '--retract-repo=o/r', '--retract-pr=7', `--retract-head=${'a'.repeat(40)}`];
    const { code } = await runLandPreventionCardCli(argv, {
      land: async () => ({ ok: false, step: 'open-pr', num: 1, rel: 'r', pr: 55, url: 'u', reason: 'check red' }),
      write: () => {}, writeErr: () => {}, retract: (r) => calls.push(r),
    });
    expect(code).toBe(1);
    expect(calls).toHaveLength(0);
  });
});

describe('a child of the landing job writes nothing into the job log', () => {
  // A real parent process, so that its own stderr is what is read. Made-up values only.
  it.each(['{}', "{ stdio: 'inherit' }"])('a failing child leaves only the kind, also with %s', opts => {
    const module = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'land-prevention-card.mjs')).href;
    const child = "process.stderr.write('db_password=madeupvalue'); process.exit(1)";
    const parent = `import { defaultExec, failureKind } from ${JSON.stringify(module)};
      try { defaultExec(process.execPath, ['-e', ${JSON.stringify(child)}], ${opts}); }
      catch (e) { process.stderr.write('kind=' + failureKind(e)); }`;
    const log = spawnSync(process.execPath, ['--input-type=module', '-e', parent], { encoding: 'utf8' }).stderr;
    expect(log).toContain('kind=');
    expect(log).not.toContain('madeupvalue');
  });

  it('the default reader of PR cards leaves a failing gh child out of the job log', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-cards-'));
    try {
      const marker = join(dir, 'called');
      mkdirSync(join(dir, 'backlog'));
      writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho called >> '${marker}'\necho madeupword >&2\nexit 1\n`, { mode: 0o755 });
      const module = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'land-prevention-card.mjs')).href;
      const parent = `import { runCardDedupe } from ${JSON.stringify(module)};
        runCardDedupe({ title: 't', digest: 'd' }, { lane: ${JSON.stringify(dir)}, readCards: () => [],
          loadPolicy: () => ({ dedupe: true, similarity: 0.3, source: { dedupe: 'test', similarity: 'test' } }) });
        process.stderr.write('done');`;
      // Its own HOME and no inherited variables, so the stand-in is the only gh and no shared state is touched.
      const log = spawnSync(process.execPath, ['--input-type=module', '-e', parent],
        { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir } }).stderr;
      expect(existsSync(marker)).toBe(true);
      expect(log).toContain('done');
      expect(log).not.toContain('madeupword');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the retraction comment is posted with the child piped', () => {
    const seen = [];
    postLandingRetraction({ repo: 'o/r', pr: '7', headSha: 'a'.repeat(40), session: 's', result: { step: 'verify', reason: 'check' } },
      { exec: (_c, _a, o) => seen.push(o), write: () => {} });
    expect(seen).toEqual([{ encoding: 'utf8', stdio: 'pipe' }]);
  });
});

describe('the job log never carries the text of a failure', () => {
  const ARGV = ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s1',
    '--retract-repo=o/r', '--retract-pr=7', `--retract-head=${'a'.repeat(40)}`];
  // Made-up values only: quoted with blanks, a lowercase variable name, several lines, and a value cut short.
  const REASONS = ['password = "made up value"', 'db_password=madeupvalue', 'first line\ntoken_x=madeupvalue\nlast', 'key: sk-madeu'];

  it.each(REASONS)('logs the step and the kind, and hands the retraction no raw reason: %j', async reason => {
    const errors = [], calls = [];
    await runLandPreventionCardCli(ARGV, { land: async () => ({ ok: false, step: 'verify', pr: null, url: null, reason }),
      write: () => {}, writeErr: l => errors.push(l), retract: r => calls.push(r) });
    expect(errors.join('')).toContain('did not land — verify: unclassified');
    expect(`${errors.join('')}${JSON.stringify(calls)}`).not.toMatch(/made up value|madeupvalue|sk-madeu/);
  });

  it.each(REASONS)('a retraction that throws is logged by kind only: %j', async reason => {
    const errors = [];
    await runLandPreventionCardCli(ARGV, { land: async () => ({ ok: false, step: 'verify', pr: null, url: null, reason: 'x' }),
      write: () => {}, writeErr: l => errors.push(l), retract: () => { throw new Error(reason); } });
    expect(errors.join('')).toContain('retraction threw (non-fatal) — unclassified');
    expect(errors.join('')).not.toMatch(/made up value|madeupvalue|sk-madeu/);
  });
});

describe('card text bounding (#4317 advisory review, 2026-09-29)', () => {
  it('boundCardText strips control chars, neutralizes HTML comments, and caps with a visible note', () => {
    expect(boundCardText('a\u0007b\u001b[1m<!-- x -->\nc', 100)).toBe('a b [1m&lt;!-- x --&gt;\nc');
    // Never joins text around a stripped char into a new bare path the #883 gate would refuse.
    expect(boundCardText('use foo\u0007.mjs', 100)).toBe('use foo .mjs');
    expect(boundCardText('a\nb\tc', 100, { singleLine: true })).toBe('a b c');
    const long = boundCardText('y'.repeat(500), 120);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long).toMatch(/truncated: 380 chars over the 120-char cap/);
  });

  // #4317 advisory review (2026-09-29 04:47, security): the C0-only strip let Unicode format / bidi / line-separator
  // characters through, so a card that auto-lands on main could read differently to a human than to an agent.
  // Code points, never literal characters: the #2866 standards check forbids these invisibles in source.
  it.each([
    ['C1 NEL', 0x85], ['C1 CSI', 0x9b], ['line separator', 0x2028], ['paragraph separator', 0x2029],
    ['RLO bidi override', 0x202e], ['LRE bidi embedding', 0x202a], ['RLI bidi isolate', 0x2067],
    ['PDI bidi isolate', 0x2069], ['zero-width space', 0x200b], ['zero-width joiner', 0x200d],
    ['byte-order mark', 0xfeff], ['soft hyphen', 0xad], ['word joiner', 0x2060],
  ])('boundCardText neutralizes %s', (_name, cp) => {
    const ch = String.fromCodePoint(cp);
    expect(boundCardText(`a${ch}b`, 100)).toBe('a b');
    expect(boundCardText(`a${ch}b`, 100, { singleLine: true })).toBe('a b');
  });

  describe('wiki-link syntax in quoted reviewer text (#4457)', () => {
    it.each([
      ['a described link', 'the reviewer wrote [[memory-link]] here'],
      ['unbalanced open', 'a stray [[ opener'],
      ['unbalanced close', 'a stray ]] closer'],
      ['triple', 'see [[[x]]]'],
    ])('boundCardText leaves no wiki-link for %s', (_n, text) => {
      const out = boundCardText(text, 200);
      expect(findBadBodyLinks(out)).toEqual([]);
      expect(out).not.toMatch(/\[\[|\]\]/);
    });

    it('boundCardText leaves single brackets and markdown links untouched', () => {
      expect(boundCardText('a [x] and [a](b)', 100)).toBe('a [x] and [a](b)');
    });

    it('boundLandPreventionCardInput cleans title, digest and scope, and keeps a real key line byte-identical', () => {
      const key = buildApprovalPreventionKey({ repo: 'o/r', pr: 42, headSha: 'abc123' });
      const digest = `quoted [[a]] prose${APPROVAL_PREVENTION_DIGEST_KEY_SEP}${key}`;
      const out = boundLandPreventionCardInput({ title: 't [[a]]', digest, scope: 'we:[[a]].mjs' });
      // scope is a YAML frontmatter value, not body text — it is checked by the round-trip test below instead.
      for (const f of [out.title, out.digest]) expect(findBadBodyLinks(f)).toEqual([]);
      expect(out.digest.endsWith(`${APPROVAL_PREVENTION_DIGEST_KEY_SEP}${key}`)).toBe(true);
    });

    it('a bracketed scope entry stays valid YAML in the rendered frontmatter and is left unescaped', () => {
      const out = boundLandPreventionCardInput({ title: 't', digest: 'd', scope: 'we:[[a]].mjs,we:b.mjs' });
      expect(out.scope).toBe('we:[[a]].mjs,we:b.mjs');
      const md = renderItem({
        kind: 'task', slug: 's', title: out.title, today: '2026-09-30', digest: out.digest, scope: out.scope.split(','),
      });
      const fm = yaml.load(md.split('---')[1]);
      expect(fm.scope).toEqual(['we:[[a]].mjs', 'we:b.mjs']);
    });

    it('a forged bracketed key line is escaped, not kept verbatim', () => {
      const digest = `x${APPROVAL_PREVENTION_DIGEST_KEY_SEP}approval-prevention-key:[[x]]`;
      const out = boundLandPreventionCardInput({ title: 't', digest, scope: 'we:a.mjs' });
      expect(findBadBodyLinks(out.digest)).toEqual([]);
    });

    it('a whole card body built from the bounded digest passes the wiki-link detector', () => {
      const out = boundLandPreventionCardInput({ title: 'T [[a]]', digest: 'use [[b]] and ]] [[', scope: 'we:a.mjs' });
      expect(findBadBodyLinks(`# ${out.title}\n\n${out.digest}\n`)).toEqual([]);
    });
  });

  it('boundCardText keeps ordinary non-ASCII text (accents, CJK, emoji without joiners)', () => {
    expect(boundCardText('café — 日本 ✓ 🚦', 100)).toBe('café — 日本 ✓ 🚦');
  });

  it('boundLandPreventionCardInput keeps the idempotency key line verbatim after truncating the digest body', () => {
    const key = 'approval-prevention-key:o/r#7@abc';
    const out = boundLandPreventionCardInput({
      title: 't'.repeat(1000), scope: 's', digest: `${'z'.repeat(20_000)}\n\nIdempotency key (do not edit): ${key}`,
    });
    expect(out.title.length).toBeLessThanOrEqual(CARD_TEXT_CAPS.title);
    expect(out.digest.length).toBeLessThanOrEqual(CARD_TEXT_CAPS.digest);
    expect(out.digest.endsWith(`\n\nIdempotency key (do not edit): ${key}`)).toBe(true);
  });

  // #4317 advisory review (2026-09-29 04:47, simplicity): the key line's separator is the builder's own exported
  // constant, not a copy — so a real builder-produced digest always round-trips through the bound.
  it('keeps the key of a REAL builder-produced digest, via the shared separator constant', () => {
    const key = buildApprovalPreventionKey({ repo: 'o/r', pr: 7, headSha: 'ABC123' });
    const digest = `${'z'.repeat(20_000)}${APPROVAL_PREVENTION_DIGEST_KEY_SEP}${key}`;
    const out = boundLandPreventionCardInput({ title: 't', scope: 's', digest });
    expect(out.digest.endsWith(`${APPROVAL_PREVENTION_DIGEST_KEY_SEP}${key}`)).toBe(true);
    expect(out.digest.length).toBeLessThanOrEqual(CARD_TEXT_CAPS.digest);
  });

  it('a key-shaped line carrying an invisible char is NOT kept verbatim — it is bounded like ordinary text', () => {
    const rlo = String.fromCodePoint(0x202e);
    const digest = `body${APPROVAL_PREVENTION_DIGEST_KEY_SEP}approval-prevention-key:o/r#7@ab${rlo}cd`;
    const out = boundLandPreventionCardInput({ title: 't', scope: 's', digest });
    expect(out.digest.includes(rlo)).toBe(false);
  });

  it('a fake key line is bounded like ordinary text, and scope is capped by whole entries', () => {
    const fake = boundLandPreventionCardInput({
      title: 't', scope: 's', digest: `body\n\nIdempotency key (do not edit): ${'q '.repeat(9000)}`,
    });
    expect(fake.digest.length).toBeLessThanOrEqual(CARD_TEXT_CAPS.digest);
    const entries = Array.from({ length: 200 }, (_, i) => `we:scripts/dir/file-${i}.mjs`);
    const { scope } = boundLandPreventionCardInput({ title: 't', digest: 'd', scope: entries.join(',') });
    expect(scope.length).toBeLessThanOrEqual(CARD_TEXT_CAPS.scope);
    expect(scope.split(',').every((e) => entries.includes(e))).toBe(true);
  });

  it('short, ordinary card text passes through unchanged', () => {
    const input = { title: 'File the guard', scope: 'we:a.mjs,we:b.mjs', digest: 'line 1\n\n1. `we:a.mjs:3` — add a test' };
    expect(boundLandPreventionCardInput(input)).toEqual(input);
  });
});

describe('postLandingRetraction — a failed job retracts its own marker on the PR', () => {
  const headSha = 'c0ffee'.repeat(6) + 'abcd';

  it('posts the retraction via gh, and the posted body un-files exactly that job\'s marker', () => {
    const gh = [];
    const ok = postLandingRetraction(
      { repo: 'o/r', pr: '7', headSha, session: 'prevention-card-j1', result: { step: 'verify', reason: 'gate red' } },
      { exec: (cmd, args) => { gh.push([cmd, ...args]); return ''; }, write: () => {} },
    );
    expect(ok).toBe(true);
    expect(gh[0].slice(0, 6)).toEqual(['gh', 'pr', 'comment', '7', '--repo', 'o/r']);
    const retraction = gh[0][7];
    const author = { login: 'web-everything', ...gqlAccount('web-everything') };
    const marker = `${buildApprovalPreventionMarker({ headSha })} ${buildApprovalPreventionJobMarker('prevention-card-j1')}`;
    const other = `${buildApprovalPreventionMarker({ headSha })} ${buildApprovalPreventionJobMarker('prevention-card-j2')}`;
    expect(hasApprovalPreventionMarkerForHead([{ body: marker, author }], headSha)).toBe(true);
    // Order-independent: the retraction may land before the marker comment itself.
    expect(hasApprovalPreventionMarkerForHead([{ body: retraction, author }, { body: marker, author }], headSha)).toBe(false);
    // Another job's marker for the same head still counts.
    expect(hasApprovalPreventionMarkerForHead([{ body: marker, author }, { body: other, author }, { body: retraction, author }], headSha)).toBe(true);
    // An untrusted retraction is ignored.
    expect(hasApprovalPreventionMarkerForHead([{ body: marker, author }, { body: retraction, author: { login: 'rando' } }], headSha)).toBe(true);
  });

  it('never throws: a gh failure or an invalid head is narrated and reported as not posted', () => {
    const lines = [];
    expect(postLandingRetraction({ repo: 'o/r', pr: '7', headSha, session: 's', result: {} },
      { exec: () => { throw new Error('gh down'); }, write: (l) => lines.push(l) })).toBe(false);
    expect(postLandingRetraction({ repo: 'o/r', pr: '7', headSha: 'not-a-sha', session: 's', result: {} },
      { exec: () => { throw new Error('unreachable'); }, write: (l) => lines.push(l) })).toBe(false);
    expect(lines.join('')).toContain('retraction comment failed to post on o/r#7 — unclassified');
    expect(lines.join('')).not.toContain('gh down');
    expect(lines.join('')).toMatch(/invalid head/);
    expect(buildLandingRetractionComment({ headSha: 'zz', session: 's' })).toBe('');
  });
});


describe('prevention batch landing', () => {
  const laneDirs = [];
  const tempLaneDir = () => { const dir = mkdtempSync(join(tmpdir(), 'prevention-batch-lane-')); laneDirs.push(dir); return dir; };
  afterEach(() => laneDirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));
  const deps = { pendingDir: '/tmp/no-prevention-spool-for-unit-tests', dedupe: () => null, mkTmp: () => '/tmp/x', rmTmp: () => {}, writeFile: () => {},
    loadPreventionBatchSettings: () => resolvePreventionBatchSettings({ standard: loadCardBatchPolicy().prevention }) };
  it.each([null, { repo: 'o/r', pr: '42', headSha: 'abc' }])('hands a new hash card to the batch and releases without publishing (%j)', async (retract) => {
    const rel = 'backlog/x123456-prevention.md';
    const { exec, calls } = scriptedExec([ACQUIRE_OK, JSON.stringify({ verdict: { rel } }), 'released']);
    const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
    const write = vi.fn();
    const result = await realLandPreventionCard({ ...INPUT, title: 'Prevention guard', retract }, { ...deps, exec, batch, write });
    expect(result).toEqual({ ok: true, step: 'batched', num: null, rel, pr: null, url: null, reason: null, batchRef: 'lane/card-batch-prevention-1' });
    expect(batch).toHaveBeenCalledWith({ laneDir: JSON.parse(ACQUIRE_OK).path, cardPath: rel, kind: 'prevention',
      actor: 'mechanical', idemKey: 'prevention:x123456',
      source: { repo: 'web-everything/web-everything', pr: retract?.pr ?? null, head: retract?.headSha ?? null, note: retract ? 'Prevention guard (from o/r#42)' : 'Prevention guard' } }, expect.objectContaining({ retries: 30, pause: expect.any(Function) }));
    expect(calls).toHaveLength(3);
    expect(calls[2].args).toContain('release');
    expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some((op) => args.includes(op)))).toBe(false);
    expect(write).toHaveBeenCalledWith('land-prevention-card: batched ' + rel + ' into lane/card-batch-prevention-1\n');
  });
  it.each([1, 7])('waits through two held leases and batches with a %s minute budget', async (minutes) => {
    const preventionSettings = resolvePreventionBatchSettings({ standard: loadCardBatchPolicy().prevention,
      repo: { batchLeaseWaitMinutes: minutes } });
    const loadPreventionBatchSettings = vi.fn(() => preventionSettings);
    const sleep = vi.fn(async () => {});
    const admit = vi.fn()
      .mockResolvedValueOnce({ action: 'refuse', reason: 'lease-held' })
      .mockResolvedValueOnce({ action: 'refuse', reason: 'lease-held' })
      .mockResolvedValue({ action: 'admit', batchRef: 'lane/card-batch-prevention-1' });
    const batch = vi.fn((input, options) => {
      expect(options).toMatchObject({ pause: expect.any(Function), retries: expect.any(Number) });
      return fileIntoBatch({ ...input, laneDir: tempLaneDir() }, { ...options, admit,
        baseSha: 'a'.repeat(40), stateDir: '/tmp/unused-batch-state', launch: () => {}, log: () => {} });
    });
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'released']);
    expect(await realLandPreventionCard(INPUT, { ...deps, exec, batch, sleep, loadPreventionBatchSettings, write: () => {} }))
      .toMatchObject({ ok: true, step: 'batched' });
    expect(loadPreventionBatchSettings).toHaveBeenCalledTimes(1);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0][1]).toMatchObject({ retries: minutes * 2, preventionSettings, pause: expect.any(Function) });
    expect(admit).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[30_000], [30_000]]);
    expect(calls).toHaveLength(3);
  });
  it('prevention results distinguish policy opt-out and include git stderr on admission errors', async () => {
    const options = { preventionSettings: deps.loadPreventionBatchSettings(), baseSha: 'a'.repeat(40),
      stateDir: '/tmp/unused-batch-state', log: () => {}, launch: () => {}, retries: 0 };
    const card = { laneDir: tempLaneDir(), cardPath: 'backlog/x123456-prevention.md', kind: 'prevention' };
    expect(await fileIntoBatch({ ...card, batch: false }, options)).toMatchObject({ disabled: true, batched: false });
    const error = Object.assign(new Error('git step failed'), { stderr: Buffer.from('fatal: missing base\nmore details') });
    expect(await fileIntoBatch(card, { ...options, admit: async () => { throw error; } }))
      .toMatchObject({ retryable: true, reason: 'admission failed: git step failed — fatal: missing base' });
  });
  it('exhausted lease wait holds the card after the configured retries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pending-prevention-test-'));
    const settings = resolvePreventionBatchSettings({ standard: loadCardBatchPolicy().prevention,
      repo: { batchLeaseWaitMinutes: 1 } });
    const admit = vi.fn(async () => ({ action: 'refuse', reason: 'lease-held' }));
    const sleep = vi.fn(async () => {});
    const batch = (input, options) => fileIntoBatch({ ...input, laneDir: tempLaneDir() }, { ...options, admit,
      baseSha: 'a'.repeat(40), stateDir: '/tmp/unused-batch-state', log: () => {} });
    try {
      const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'released']);
      expect(await realLandPreventionCard(INPUT, { ...deps, exec, batch, sleep, pendingDir: dir,
        readFile: () => 'card bytes', loadPreventionBatchSettings: () => settings, write: () => {} }))
        .toMatchObject({ step: 'held', reason: 'coordinator refused: lease-held' });
      expect(admit).toHaveBeenCalledTimes(3);
      expect(sleep.mock.calls).toEqual([[30_000], [30_000]]);
      expect(calls).toHaveLength(3);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('CLI recovery modes need no filing flags and print the fold JSON summary', async () => {
    const land = vi.fn(async () => ({ ok: true, step: 'folded', folded: [1], notFolded: [{ pr: 2, reason: 'multiple files' }] }));
    const lines = [];
    expect(parseLandPreventionCardArgv(['--drain-pending'])).toMatchObject({ drainPending: true });
    expect((await runLandPreventionCardCli(['--fold-open-singles', '--json'], { land, write: line => lines.push(line) })).code).toBe(0);
    expect(land.mock.calls[0][0]).toMatchObject({ foldOpenSingles: true });
    expect(JSON.parse(lines.at(-1))).toEqual({ folded: [1], notFolded: [{ pr: 2, reason: 'multiple files' }] });
  });
  it.each([
    ['--drain-pending', '--dry-run'],
    ['--dry-run', '--fold-open-singles'],
    ['--drain-pending', '--fold-open-singles', '--dry-run=true'],
  ])('CLI refuses recovery dry-run before dispatch: %j', async (...argv) => {
    const exec = vi.fn(() => { throw new Error('unexpected subprocess'); });
    const writeErr = vi.fn();
    const result = await runLandPreventionCardCli(argv, { exec, write: () => {}, writeErr });
    expect(exec).not.toHaveBeenCalled();
    expect(result.code).not.toBe(0);
    expect(writeErr.mock.calls.flat().join('')).toMatch(/dry-run.*recovery|recovery.*dry-run/i);
  });
  it.each([{ drainPending: true }, { foldOpenSingles: true }])('API refuses recovery dry-run before acquiring a lane: %j', async mode => {
    const exec = vi.fn(() => { throw new Error('unexpected subprocess'); });
    const dedupe = vi.fn(() => { throw new Error('unexpected dedupe'); });
    const result = await realLandPreventionCard({ ...mode, dryRun: true }, { exec, dedupe, write: () => {} });
    expect(exec).not.toHaveBeenCalled();
    expect(dedupe).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false });
    expect(result.reason).toMatch(/dry-run.*recovery|recovery.*dry-run/i);
  });
  it.each(['coordinator refused: lease-held', 'admission failed: git unavailable', 'throw'])('holds and spools on %s without publishing', async (reason) => {
    const dir = mkdtempSync(join(tmpdir(), 'pending-prevention-test-'));
    try {
      const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'released']);
      const batch = vi.fn(async () => {
        if (reason === 'throw') throw new Error('git unavailable');
        return { batched: false, retryable: true, reason };
      });
      const result = await realLandPreventionCard(INPUT, { ...deps, exec, batch, pendingDir: dir,
        readFile: () => 'card bytes', write: () => {} });
      expect(result).toMatchObject({ ok: true, step: 'held', pr: null });
      expect(JSON.parse(readFileSync(join(dir, '9001.json'), 'utf8'))).toMatchObject({
        cardId: '9001', rel: 'backlog/9001-file-the-prevention.md', content: 'card bytes', idemKey: 'prevention:9001',
      });
      expect(calls.some(({ args }) => ['commit', 'verify', 'open-pr'].some(op => args.includes(op)))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  // Live 2026-12-23 (#7939, session red-team-ruling-card-d01885e26e3e): the card was not there when it was read
  // again after a refused admission, the ENOENT threw, and both the card and the reason were lost.
  describe('a card that is gone after a failed admission', () => {
    const REL = 'backlog/x123456-prevention.md';
    const TEXT = '# Prevention card\nfull text, café\n';
    let root, lane, pendingDir, lines;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'lpc-gone-'));
      lane = join(root, 'lane');
      pendingDir = join(root, 'pending');
      lines = [];
      mkdirSync(join(lane, 'backlog'), { recursive: true });
      vi.stubEnv('WE_CARD_BATCH_STATE_DIR', join(root, 'state'));
    });
    afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
    const acquire = () => JSON.stringify({ lane: 7, path: lane, holder: 'h' });
    const filed = () => { writeFileSync(join(lane, REL), TEXT); return JSON.stringify({ verdict: { rel: REL } }); };
    const run = (fileItem, batch) => {
      const { exec, calls } = scriptedExec([acquire(), fileItem, 'released']);
      return realLandPreventionCard(INPUT, { ...deps, pendingDir, exec, batch, write: (line) => lines.push(line) })
        .then((result) => ({ result, calls }));
    };
    const spooled = () => (existsSync(pendingDir) ? readdirSync(pendingDir) : [])
      .map((name) => JSON.parse(readFileSync(join(pendingDir, name), 'utf8')));

    it.each(['refuses', 'throws'])('spools the full text and prints the kind of failure when the admission removes the file and %s', async (mode) => {
      const batch = vi.fn(async (entry) => {
        rmSync(join(entry.laneDir, entry.cardPath));
        if (mode === 'throws') throw new Error('admission unavailable');
        return { batched: false, retryable: true, reason: 'coordinator refused: batch-sealed' };
      });
      const { result, calls } = await run(filed, batch);
      const reason = mode === 'throws' ? 'admission failed: admission unavailable' : 'coordinator refused: batch-sealed';
      expect(result).toMatchObject({ ok: true, step: 'held', reason });
      expect(spooled()).toMatchObject([{ cardId: 'x123456', rel: REL, content: TEXT, reason }]);
      expect(lines.join('')).toContain(`admission of ${REL} refused — ${mode === 'throws' ? 'unclassified' : 'batch-sealed'}`);
      expect(lines.join('')).not.toContain(reason);
      expect(calls.at(-1).args).toContain('release');
    });

    it('reads the file again only when the first read was empty', async () => {
      const batch = vi.fn(async (entry) => {
        writeFileSync(join(entry.laneDir, entry.cardPath), TEXT);
        return { batched: false, reason: 'coordinator refused: batch-sealed' };
      });
      const { result } = await run(JSON.stringify({ verdict: { rel: REL } }), batch);
      expect(result).toMatchObject({ ok: true, step: 'held' });
      expect(spooled()).toMatchObject([{ rel: REL, content: TEXT }]);
    });

    it('stops loudly, naming the card and the reason, and never spools an empty card', async () => {
      const batch = vi.fn(async () => ({ batched: false, reason: 'coordinator refused: batch-sealed' }));
      const { result, calls } = await run(JSON.stringify({ verdict: { rel: REL } }), batch);
      expect(result).toMatchObject({ ok: false, step: 'batch', rel: REL });
      expect(result.reason).toContain(REL);
      expect(result.reason).toContain('coordinator refused: batch-sealed');
      expect(lines.join('')).toContain('FAILED at batch — missing-text');
      expect(spooled()).toEqual([]);
      expect(calls.at(-1).args).toContain('release');
    });

    // The incident itself: file-item's write was refused, yet its output still names the planned card path.
    it.each(['exit 0', 'non-zero exit'])('fails at file-item with its own reason when the card was never written (%s)', async (mode) => {
      const error = `locus-prefix: 1 bare code-path ref(s) in ${REL} lack a <repo>: prefix (#883)`;
      const out = JSON.stringify({ stopped: 'effect-halted', error, verdict: { rel: REL } });
      const step = mode === 'exit 0' ? out : () => { throw Object.assign(new Error('Command failed'), { stdout: out }); };
      const batch = vi.fn(async () => ({ batched: false, reason: 'coordinator refused: batch-sealed' }));
      const { result } = await run(step, batch);
      expect(result).toMatchObject({ ok: false, step: 'file-item', reason: error });
      expect(batch).not.toHaveBeenCalled();
      expect(spooled()).toEqual([]);
    });

    it('still files a written card when a later file-item step halted', async () => {
      const step = () => { writeFileSync(join(lane, REL), TEXT); return JSON.stringify({ stopped: 'effect-halted', error: 'queue write failed', verdict: { rel: REL } }); };
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const { result } = await run(step, batch);
      expect(result).toMatchObject({ ok: true, step: 'batched' });
    });
  });
  it('policy disable opens a labelled single PR', async () => {
    const { exec, calls } = scriptedExec([ACQUIRE_OK, FILE_ITEM_OK, 'added', 'committed', VERIFY_GREEN, 'a'.repeat(40),
      JSON.stringify({ verdict: { ok: true, code: 0, stdout: 'NOT WEAKENED\n', stderr: '' } }),
      OPEN_PR_OPENED, 'labelled', 'released']);
    const result = await realLandPreventionCard(INPUT, { ...deps, exec,
      batch: async () => ({ batched: false, disabled: true, reason: 'policy off' }), write: () => {} });
    expect(result.step).toBe('done');
    expect(calls[6].args).toContain('codex-audit');
    expect(calls[8]).toMatchObject({ cmd: 'gh', args: ['pr', 'edit', '5555', '--repo', 'web-everything/web-everything', '--add-label', 'review:pending'] });
  });
  it('drains a pending entry before its own filing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pending-prevention-test-'));
    const lane = join(dir, 'lane');
    mkdirSync(join(lane, 'backlog'), { recursive: true });
    const rel = 'backlog/x123456-pending.md';
    writeFileSync(join(dir, 'x123456.json'), JSON.stringify({ cardId: 'x123456', rel, content: 'pending bytes', idemKey: 'prevention:x123456', source: { repo: 'web-everything/web-everything' } }));
    try {
      const { exec } = scriptedExec([JSON.stringify({ lane: 7, path: lane, holder: 'h' }), () => '', FILE_ITEM_OK, 'released']);
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
      const write = vi.fn();
      const result = await realLandPreventionCard(INPUT, { ...deps, exec, batch, write, pendingDir: dir, writeFile: writeFileSync });
      expect(result.step).toBe('batched');
      expect(batch.mock.calls[0][0]).toMatchObject({ cardPath: rel, idemKey: 'prevention:x123456' });
      expect(existsSync(join(dir, 'x123456.json'))).toBe(false);
      expect(write.mock.calls.flat().join('')).toContain('from the pending spool');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['refused', 'landed', 'lookup-error'])('drain-only mode releases its lane and handles a %s entry safely', async (state) => {
    const dir = mkdtempSync(join(tmpdir(), 'pending-prevention-test-'));
    const lane = join(dir, 'lane');
    mkdirSync(join(lane, 'backlog'), { recursive: true });
    const rel = 'backlog/x123456-pending.md';
    const spool = join(dir, 'x123456.json');
    writeFileSync(spool, JSON.stringify({ cardId: 'x123456', rel, content: 'pending bytes', idemKey: 'prevention:x123456', source: {} }));
    const batch = vi.fn(async () => ({ batched: false, retryable: true, reason: 'lease-held' }));
    const probe = state === 'lookup-error' ? new Error('missing origin/main') : () => state === 'landed' ? '100644 blob abc card' : '';
    const { exec, calls } = scriptedExec([JSON.stringify({ lane: 7, path: lane, holder: 'h' }), probe, 'released']);
    try {
      const result = await runLandPreventionCardCli(['--drain-pending'], {
        exec, pendingDir: dir, batch, write: () => {}, writeErr: () => {},
      });
      expect(result).toMatchObject({ code: 0, result: { step: 'drained' } });
      expect(existsSync(spool)).toBe(state !== 'landed');
      expect(existsSync(join(lane, rel))).toBe(false);
      expect(batch).toHaveBeenCalledTimes(state === 'refused' ? 1 : 0);
      expect(calls.at(-1).args).toContain('release');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('fold mode reports the kind of a failure, never its text, in the --json output', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fold-reason-test-'));
    mkdirSync(join(dir, 'backlog'));
    const rel = 'backlog/x123456-prevention.md';
    const exec = (cmd, args) => {
      if (args.includes('list')) return JSON.stringify(['made up value one', 'made up\nover two lines', 'token_x=madeupva'].map((_, i) => (
        { number: i + 1, headRefName: `lane/x12345${i}-prevention-card`, headRefOid: 'a'.repeat(40), files: [{ path: rel }] })));
      if (args.includes('diff')) return `A\t${rel}\n`;
      if (args.includes('show')) return 'card bytes';
      return '';
    };
    const reasons = ['password = "made up value one"', 'token_x=made up\nover two lines', 'key token_x=madeupva'];
    const batch = vi.fn(async () => ({ batched: false, reason: reasons.shift() }));
    try {
      const result = await foldOpenSingles({ lane: dir }, { exec, batch, write: () => {} });
      expect(result.notFolded).toHaveLength(3);
      expect(JSON.stringify(result)).not.toMatch(/made up|madeupva|two lines/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('a recognised failure keeps its own kind in the --json output and the log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fold-kind-test-'));
    mkdirSync(join(dir, 'backlog'));
    const rel = 'backlog/x123456-prevention.md';
    const exec = (cmd, args) => {
      if (args.includes('list')) return JSON.stringify([0, 1].map(i => ({ number: i + 1, headRefName: `lane/x12345${i}-prevention-card`,
        headRefOid: 'a'.repeat(40), files: [{ path: rel }] })));
      if (args.includes('diff')) return `A\t${rel}\n`;
      if (args.includes('show')) return 'card bytes';
      return '';
    };
    const reasons = ['lease-held by another token_x=madeupva', 'permission denied for made up value'];
    const batch = vi.fn(async () => ({ batched: false, reason: reasons.shift() }));
    const write = vi.fn();
    try {
      const result = await foldOpenSingles({ lane: dir }, { exec, batch, write });
      expect(result.notFolded.map(n => n.reason)).toEqual(['lease-held', 'permission']);
      expect(write.mock.calls.flat().join('')).toMatch(/#1 — lease-held[\s\S]*#2 — permission/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('fold mode admits only a single added card and never mutates the old PR', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fold-prevention-test-'));
    mkdirSync(join(dir, 'backlog'));
    const rel = 'backlog/x123456-prevention.md';
    const calls = [];
    const exec = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args.includes('list')) return JSON.stringify([
        { number: 1, headRefName: 'lane/x123456-prevention-card', headRefOid: 'a'.repeat(40), files: [{ path: rel }] },
        { number: 2, headRefName: 'lane/x654321-prevention-card', headRefOid: 'b'.repeat(40), files: [{ path: rel }, { path: 'other.md' }] },
      ]);
      if (args.includes('diff')) return `A\t${rel}\n`;
      if (args.includes('show')) return 'card bytes';
      return '';
    };
    const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-1' }));
    try {
      const result = await foldOpenSingles({ lane: dir }, { exec, batch, write: () => {} });
      expect(result.folded).toEqual([1]);
      expect(result.notFolded).toEqual([{ pr: 2, reason: 'unclassified' }]);
      expect(batch.mock.calls[0][0]).toMatchObject({ idemKey: 'prevention:x123456',
        source: { pr: 1, head: 'a'.repeat(40), note: 'folded from #1' } });
      expect(existsSync(join(dir, rel))).toBe(false);
      expect(batch).toHaveBeenCalledTimes(1);
      expect(calls.some(call => call.includes('close') || call.includes('edit'))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('fold mode also takes a card the drain already renumbered (lane/x… head, backlog/<NNN>-… file)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fold-prevention-test-'));
    mkdirSync(join(dir, 'backlog'));
    const rel = 'backlog/6055-prevention-renumbered.md';
    const exec = (cmd, args) => {
      if (args.includes('list')) return JSON.stringify([
        { number: 5208, headRefName: 'lane/x2kaa36-prevention-card', headRefOid: 'c'.repeat(40), files: [{ path: rel }] }]);
      if (args.includes('diff')) return `A\t${rel}\n`;
      if (args.includes('show')) return 'card bytes';
      return '';
    };
    const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/card-batch-prevention-4' }));
    try {
      const result = await foldOpenSingles({ lane: dir }, { exec, batch, write: () => {} });
      expect(result.folded).toEqual([5208]);
      expect(batch.mock.calls[0][0]).toMatchObject({ cardPath: rel, idemKey: 'prevention:6055' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['batched', 'held'])('CLI treats %s as success without retracting the filing marker', async (step) => {
    const retract = vi.fn();
    const { code } = await runLandPreventionCardCli(
      ['--title=t', '--kind=story', '--size=3', '--digest=d', '--scope=we:a.mjs', '--queue=true', '--session=s',
        '--retract-repo=o/r', '--retract-pr=7', '--retract-head=abc'],
      { land: async () => ({ ok: true, step, pr: null, batchRef: 'lane/card-batch-prevention-1' }),
        retract, write: () => {}, writeErr: () => {} });
    expect(code).toBe(0);
    expect(retract).not.toHaveBeenCalled();
  });
});


describe('pending prevention cap drain', () => {
  it.each(['batch-cap-open', 'batch-cap-day', 'batch-cap-unknown', 'batch-sealed', 'lease-held', 'head-mismatch'])(
    'drain stops admitting at a slot-wide refusal and keeps pruning: %s', async reason => {
      const root = mkdtempSync(join(tmpdir(), 'cap-drain-')), pendingDir = join(root, 'spool'), lane = join(root, 'lane');
      mkdirSync(pendingDir); mkdirSync(lane);
      const rels = ['backlog/1-cap.md', 'backlog/2-cap.md', 'backlog/3-cap.md'];
      for (const [i, rel] of rels.entries()) writeFileSync(join(pendingDir, `${i + 1}.json`), JSON.stringify({ rel, content: 'card', idemKey: rel, source: {} }));
      const logs = [], probes = []; let now = 1000;
      const batch = vi.fn(async () => ({ batched: false, reason: 'coordinator refused: ' + reason, stopDrain: reason !== 'head-mismatch' }));
      const batchOptions = { batchCap: { maxPerDay: 6, maxOpenPrs: 2 } };
      try {
        await drainPendingPrevention({ lane }, { pendingDir, batch, batchOptions, clock: () => now++, write: line => logs.push(line),
          exec: (_cmd, args) => { probes.push(args); return args.at(-1) === rels[2] ? 'on main' : ''; } });
        expect(batch).toHaveBeenCalledTimes(reason === 'head-mismatch' ? 2 : 1);
        expect(batch.mock.calls[0][1]).toBe(batchOptions); expect(probes).toHaveLength(3);
        expect(readdirSync(pendingDir)).toEqual(['1.json', '2.json']);
        expect(logs.join('')).toContain('pending 3.json (backlog/3-cap.md) already on main — removed');
        expect(logs.join('')).toMatch(new RegExp('pending spool drain: admitted=0 pruned=1 retained=2 stopped=' + (reason === 'head-mismatch' ? 'none' : reason) + ' ms=\\d+'));
      } finally { rmSync(root, { recursive: true, force: true }); }
    });
});
