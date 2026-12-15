import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createPrLandRunner } from '../open-pr-io.mjs';
import { checkSiblingBase } from '../../lib/pr-size-admission.mjs';

const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture({ ownCommit = true } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'sibling-base-'));
  dirs.push(cwd);
  const git = (args, options = {}) => execFileSync('git', args, { cwd, encoding: 'utf8',
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
      HOME: cwd, XDG_CONFIG_HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: '0',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' }, maxBuffer: 8 * 1024 * 1024, ...options });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 'fixture@example.test']);
  git(['config', 'user.name', 'Fixture']);
  const commit = (file, message, content = message) => {
    writeFileSync(join(cwd, file), `${content}\n`);
    git(['add', '--', file]);
    git(['commit', '-qm', message]);
  };
  commit('root', 'root');
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-qb', 'lane/7357']);
  commit('one', 'first sibling change');
  commit('two', 'second sibling change');
  git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
  git(['checkout', '-qb', 'lane/own']);
  if (ownCommit) commit('own', 'own change');
  const calls = [];
  const run = (base = 'main', overrides = {}, invocation = {}) => createPrLandRunner({
    cwd, git, canonicalAudit: () => ({ ok: true }), prePrReview: () => ({ action: 'pass' }),
    prepGate: () => ({ ok: true }), readPrepBody: () => '', env: {},
    spawn: (_cmd, argv) => {
      calls.push(argv);
      return { status: 0, stdout: JSON.stringify(argv.includes('--check') ? { reason: 'check-ok' } : { pr: 7379 }) };
    }, ...overrides,
  })({ argv: ['--ref=lane/own', `--base=${base}`], ...invocation });
  return { git, commit, run, calls };
}

describe('open-pr sibling base', () => {
  it('admits a clean branch with 300 unrelated remote lane refs', () => {
    const f = fixture();
    f.git(['checkout', '-qb', 'lane/unrelated', 'main']);
    f.commit('unrelated', 'unrelated work');
    const tip = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['update-ref', '--stdin'], { input: Array.from({ length: 300 }, (_, n) =>
      `update refs/remotes/origin/lane/unrelated-${n} ${tip}\n`).join('') });
    f.git(['checkout', 'lane/own']);
    f.git(['reset', '--hard', 'main']);
    f.commit('clean', 'clean own change');
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('excludes this PR own branch and its -vN renames from sibling candidates', () => {
    const f = fixture();
    f.git(['reset', '--hard', 'main']);
    f.commit('first', 'first own change');
    f.git(['branch', 'lane/own-v2']);
    f.commit('second', 'second own change');
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('fails closed when candidate ref reads fail', () => {
    const f = fixture();
    const result = f.run('main', { git: (args, opts) => {
      if (args[0] === 'for-each-ref') throw new Error('cannot read lane refs');
      return f.git(args, opts);
    } });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('cannot read lane refs');
    expect(f.calls[0]).toContain('--check');
  });

  it('refuses a branch whose history holds commits that belong to another open lane', () => {
    const f = fixture();
    expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('--check');
  });

  it('allows a branch cut on main, and a branch whose sibling commits already landed via their PRs', () => {
    const f = fixture();
    // lane/own itself is cut on main; a second lane at the same tip would be a duplicate sibling (refused above).
    f.git(['reset', '--hard', 'main']);
    f.commit('clean', 'clean change');
    expect(f.run()).toMatchObject({ outcome: 'opened' });
    f.git(['checkout', 'main']);
    f.git(['merge', '--squash', 'lane/7357']);
    f.git(['commit', '-qm', 'land sibling (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    f.git(['reset', '--hard', 'lane/7357']);
    f.commit('own', 'own after squash');
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('the refusal names the sibling lanes and the fix command', () => {
    const f = fixture();
    for (const number of [7366, 7374]) {
      f.git(['checkout', '-qb', `lane/${number}`]);
      f.commit(`file-${number}`, `sibling ${number}`);
    }
    f.git(['branch', '-f', 'lane/own', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    f.commit('final', 'final own change');
    const result = f.run();
    expect(result.blockers).toContainEqual(expect.objectContaining({ gate: 'sibling-base', reason: 'sibling-base' }));
    expect(result.detail).toMatch(/7357.*7366.*7374/s);
    expect(result.detail).toContain('git rebase --onto');
  });

  it('allows a legitimate stack with a declared parent', () => {
    expect(fixture().run('lane/7357')).toMatchObject({ outcome: 'opened' });
  });

  it.each(['origin/lane/7357', 'refs/remotes/origin/lane/7357', 'sha'])(
    'refuses fetched sibling creation ancestry as ownership evidence (%s)', source => {
      const f = fixture();
      const start = source === 'sha' ? f.git(['rev-parse', 'origin/lane/7357']).trim() : source;
      f.git(['branch', '-D', 'lane/7357']);
      f.git(['branch', 'lane/7357', start]);
      const result = f.run();
      expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
      expect(result.detail).toContain('published lane creation');
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0]).toContain('--check');
    });

  it('refuses a fetched sibling even after its local and published tips advance', () => {
    const f = fixture();
    f.git(['branch', '-D', 'lane/7357']);
    f.git(['checkout', '-b', 'lane/7357', 'origin/lane/7357']);
    f.commit('later', 'later sibling change');
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(f.calls).toHaveLength(1);
  });

  it('refuses an earlier carried tip when the sibling is first checked out after advancing', () => {
    const f = fixture();
    f.git(['checkout', 'lane/7357']);
    f.commit('later', 'published after own forked');
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    f.git(['branch', '-D', 'lane/7357']);
    f.git(['branch', 'lane/7357', 'origin/lane/7357']);
    expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(f.calls).toHaveLength(1);
  });

  it.each(['lane/7357', 'refs/heads/lane/7357', 'origin/lane/7357', 'refs/remotes/origin/lane/7357'])(
    'uses the published declared parent instead of unpublished local commits (%s)', base => {
      const f = fixture();
      f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'main']);
      const result = f.run(base);
      expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
      expect(result.detail).toContain('lane/7357');
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0]).toContain('--check');
    });

  it('fails closed when a declared local parent has never been published', () => {
    const f = fixture();
    f.git(['update-ref', '-d', 'refs/remotes/origin/lane/7357']);
    expect(f.run('lane/7357')).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(f.calls).toHaveLength(1);
  });

  it('admits a published declared parent without a local branch', () => {
    const f = fixture();
    f.git(['branch', '-D', 'lane/7357']);
    expect(f.run('lane/7357')).toMatchObject({ outcome: 'opened' });
  });

  it('refuses an advanced published parent even when its local shadow is contained', () => {
    const f = fixture();
    f.git(['checkout', '-b', 'lane/advanced', 'lane/7357']);
    f.commit('advanced', 'published parent advanced');
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const result = f.run('lane/7357');
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('declared parent is not contained in this head');
    expect(f.calls).toHaveLength(1);
  });

  it('allows an advanced parent with an unmerged child sharing its earlier history', () => {
    const f = fixture();
    f.git(['reset', '--hard', 'main']);
    f.commit('parent-first', 'first parent change');
    f.git(['checkout', '-qb', 'lane/child']);
    f.commit('child', 'unmerged child change');
    f.git(['checkout', 'lane/own']);
    f.commit('parent-next', 'later parent change');
    expect(f.run()).toMatchObject({ outcome: 'opened' });
    expect(f.calls[0]).not.toContain('--check');
  });

  it('refuses inherited sibling commits when lane/7357 advances after lane/own forks', () => {
    const f = fixture();
    f.git(['checkout', 'lane/7357']);
    f.commit('later', 'later sibling work');
    f.git(['checkout', 'lane/own']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
    expect(f.calls[0]).toContain('--check');
  });

  it('refuses inherited sibling work after the sibling advances beyond the submitted head', () => {
    const f = fixture();
    const head = f.git(['rev-parse', 'lane/own']).trim();
    const creation = f.git(['reflog', 'show', '--format=%H%x00%gs', 'lane/7357']).trim().split('\n').at(-1);
    f.git(['checkout', 'lane/7357']);
    f.git(['merge', '--ff-only', 'lane/own']);
    f.commit('later', 'sibling work beyond submitted head');
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    expect(f.git(['merge-base', 'lane/own', 'lane/7357']).trim()).toBe(head);
    expect(f.git(['rev-parse', 'lane/7357']).trim()).not.toBe(head);
    expect(f.git(['rev-parse', 'origin/lane/7357'])).toBe(f.git(['rev-parse', 'lane/7357']));
    expect(f.git(['reflog', 'show', '--format=%H%x00%gs', 'lane/7357']).trim().split('\n').at(-1)).toBe(creation);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('--check');
  });

  it('refuses an unchanged fork after its sibling advances', () => {
    const f = fixture({ ownCommit: false });
    const head = f.git(['rev-parse', 'lane/own']).trim();
    expect(f.git(['rev-parse', 'lane/7357']).trim()).toBe(head);
    const creation = f.git(['reflog', 'show', '--format=%H%x00%gs', 'lane/7357']).trim().split('\n').at(-1);
    f.git(['checkout', 'lane/7357']);
    f.commit('later', 'sibling work after unchanged fork');
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    expect(f.git(['merge-base', 'lane/own', 'lane/7357']).trim()).toBe(head);
    expect(f.git(['rev-parse', 'lane/7357']).trim()).not.toBe(head);
    expect(f.git(['rev-parse', 'origin/lane/7357'])).toBe(f.git(['rev-parse', 'lane/7357']));
    expect(f.git(['reflog', 'show', '--format=%H%x00%gs', 'lane/7357']).trim().split('\n').at(-1)).toBe(creation);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('--check');
  });

  it('allows a legitimate descendant lane created at the submitted head', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.git(['branch', '-f', 'lane/own', 'main']);
    f.git(['checkout', 'lane/own']);
    f.commit('clean', 'clean own change');
    const head = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['checkout', '-qb', 'lane/child']);
    f.commit('child', 'descendant work');
    f.git(['checkout', 'lane/own']);
    expect(f.git(['merge-base', 'lane/own', 'lane/child']).trim()).toBe(head);
    expect(f.run()).toMatchObject({ outcome: 'opened' });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).not.toContain('--check');
  });

  it('refuses a different sibling lane sharing the submitted head', () => {
    const f = fixture();
    // lane/own is created from the unmerged sibling and submitted before adding a commit: same tip, different lane.
    f.git(['checkout', 'lane/7357']);
    f.git(['branch', '-f', 'lane/own', 'lane/7357']);
    f.git(['checkout', 'lane/own']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('--check');
  });

  it('admits a same-tip lane once the sibling work landed, and a same-tip lane with no own commits', () => {
    const f = fixture();
    f.git(['checkout', 'lane/7357']);
    f.git(['branch', '-f', 'lane/own', 'lane/7357']);
    f.git(['checkout', 'lane/own']);
    f.git(['branch', 'lane/empty-copy']);
    f.git(['checkout', 'main']);
    f.git(['merge', '--squash', 'lane/7357']);
    f.git(['commit', '-qm', 'land sibling (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('fails closed when shared history has no surviving lane creation evidence', () => {
    const f = fixture();
    f.git(['reflog', 'expire', '--expire=all', 'refs/heads/lane/7357']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('missing lane creation evidence');
    expect(result.detail).toContain('clean lane');
    expect(f.calls[0]).toContain('--check');
  });

  it('allows landed inherited sibling work even when the sibling advances with unmerged work', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.git(['merge', '--squash', 'lane/7357']);
    f.git(['commit', '-qm', 'land sibling (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/7357']);
    f.commit('later', 'later unmerged sibling work');
    f.git(['checkout', 'lane/own']);
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('fails closed on unreadable git state and names the operator fallback', () => {
    const f = fixture();
    const result = f.run('main', { git: () => { throw new Error('unreadable objects'); } });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toMatch(/repair.*Git|clean lane/i);
    expect(f.calls[0]).toContain('--check');
  });

  it('fails closed when lane refs name objects that cannot be resolved (not a size limit)', () => {
    const f = fixture();
    const result = f.run('main', { git: (args, opts) => args[0] === 'for-each-ref'
      ? Array.from({ length: 257 }, (_, n) => `refs/heads/lane/${n} ${'a'.repeat(40)}\n`).join('')
      : f.git(args, opts) });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('Cannot establish sibling history');
    expect(result.detail).toMatch(/clean lane/i);
  });
});

describe('open-pr sibling base: evidence bounds', () => {
  it('refuses more than 2048 commits of own history, asking Git for at most 2049 rows', () => {
    const f = fixture();
    const requests = [];
    const result = f.run('main', { git: (args, opts) => {
      if (args[0] !== 'rev-list') return f.git(args, opts);
      requests.push(args);
      return Array.from({ length: 2049 }, (_, n) => `${n.toString(16).padStart(40, '0')}\n`).join('');
    } });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('sibling history exceeds 2048 commits');
    expect(result.detail).toMatch(/clean lane/i);
    expect(requests[0]).toContain('--max-count=2049');
  });

  it('refuses more than 2048 reflog entries of lane creation evidence', () => {
    const f = fixture();
    const requests = [];
    const result = f.run('main', { git: (args, opts) => {
      if (args[0] !== 'reflog') return f.git(args, opts);
      requests.push(args);
      return Array.from({ length: 2049 }, (_, n) => `${n.toString(16).padStart(40, '0')}\0x\n`).join('');
    } });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('lane creation evidence exceeds 2048 reflog entries');
    expect(result.detail).toMatch(/clean lane/i);
    expect(requests[0]).toContain('--max-count=2049');
  });

  it('times out after 15s of inspection and bounds every Git read by the remaining budget', () => {
    const f = fixture();
    let now = 1000;
    const reads = [];
    const git = (args, opts) => { reads.push(opts); now += 4000; return f.git(args, { ...opts, timeout: undefined }); };
    const result = checkSiblingBase({ git, ref: 'lane/own', base: 'main', now: () => now });
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('sibling history inspection timed out');
    expect(reads.length).toBeGreaterThan(1);
    for (const opts of reads) {
      expect(opts.timeout).toBeGreaterThan(0);
      expect(opts.timeout).toBeLessThanOrEqual(15_000);
      expect(opts.maxBuffer).toBe(8 * 1024 * 1024);
    }
    expect(reads[1].timeout).toBeLessThan(reads[0].timeout);
  });

  it('refuses an unrecognised declared base instead of falling back to main', () => {
    const result = fixture().run('release/x');
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('unknown declared base');
    expect(result.detail).toMatch(/clean lane/i);
  });

  it('refuses a declared lane parent that is not an ancestor of the head', () => {
    const f = fixture();
    f.git(['checkout', '-qb', 'lane/elsewhere', 'main']);
    f.commit('elsewhere', 'unrelated parent work');
    f.git(['update-ref', 'refs/remotes/origin/lane/elsewhere', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const result = f.run('lane/elsewhere');
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('declared parent is not contained in this head');
  });
});

describe('open-pr sibling base: landed-sibling evidence', () => {
  describe.each(['squash', 'per-commit'])('whitespace-sensitive %s evidence', mode => {
    it.each([
      ['string space', 'export default "a b";', 'export default "ab";'],
      ['string tab', 'export default "a\tb";', 'export default "ab";'],
      ['template newline', 'export default `a\nb`;', 'export default `ab`;'],
      ['carriage return', 'export default `a\rb`;', 'export default `ab`;'],
      ['indentation', 'if ready:\n    run()', 'if ready:\nrun()'],
      ['exact content', 'export default "a b";', 'export default "a b";'],
    ])('%s must match without discarding whitespace', (_name, sibling, landed) => {
      const f = fixture();
      f.git(['checkout', '-qb', 'lane/message-sibling', 'main']);
      f.commit('message.js', 'sibling message', sibling);
      if (mode === 'per-commit') f.commit('extra', 'another sibling change');
      f.git(['branch', '-f', 'lane/own', 'HEAD']);
      f.git(['checkout', 'lane/own']);
      f.commit('own', 'own change');
      f.git(['checkout', 'main']);
      f.commit('message.js', 'independent main message', landed);
      if (mode === 'per-commit') f.commit('extra', 'another sibling change');
      f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      f.git(['checkout', 'lane/own']);
      const result = f.run();
      if (sibling === landed) {
        expect(result).toMatchObject({ outcome: 'opened' });
      } else {
        expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
        expect(result.detail).toContain('lane/message-sibling');
        expect(f.calls).toHaveLength(1);
        expect(f.calls[0]).toContain('--check');
      }
    });
  });

  const landSquashed = f => {
    f.git(['checkout', 'main']);
    f.git(['merge', '--squash', 'lane/7357']);
    f.git(['commit', '-qm', 'land sibling (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
  };

  it('admits a sibling whose commits landed one by one (rebase-merge), judged per commit', () => {
    const f = fixture();
    const patchIds = [];
    const git = (args, opts) => { if (args[0] === 'patch-id') patchIds.push(args); return f.git(args, opts); };
    // Control: before landing, the sibling is a live candidate and is refused.
    expect(f.run('main', { git })).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    f.git(['checkout', 'main']);
    // Copies with their own messages: a plain cherry-pick in the same second reproduces the SAME commit
    // object, which would make the sibling an ancestor of main rather than a landed copy.
    for (const [rev, message] of [['lane/7357~1', 'rebased first (#7357)'], ['lane/7357', 'rebased second (#7357)']]) {
      f.git(['cherry-pick', '-n', rev]);
      f.git(['commit', '-qm', message]);
    }
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    // Main holds two single-file commits, never the whole two-file sibling patch: only per-commit equivalence clears it.
    patchIds.length = 0;
    expect(f.run('main', { git })).toMatchObject({ outcome: 'opened' });
    expect(patchIds.length).toBeGreaterThanOrEqual(5);
  });

  it('refuses one-by-one copies on main whose content differs from the sibling commits', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.commit('one', 'different first');
    f.commit('two', 'different second');
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
  });

  describe('a stack of PRs that each landed separately', () => {
    const stack = () => {
      const f = fixture();
      f.git(['checkout', '-qb', 'lane/7358', 'lane/7357']);
      f.commit('child', 'child sibling change');
      f.git(['branch', '-f', 'lane/own', 'lane/7358']);
      f.git(['checkout', 'lane/own']);
      f.commit('own2', 'own change on the stack');
      const squash = lane => {
        f.git(['checkout', 'main']);
        f.git(['merge', '--squash', lane]);
        f.git(['commit', '-qm', `land ${lane}`]);
        f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      };
      return { f, squash };
    };

    it('admits the stack once the parent and the child each landed as their own squash', () => {
      const { f, squash } = stack();
      expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
      squash('lane/7357');
      squash('lane/7358');
      f.git(['checkout', 'lane/own']);
      expect(f.run()).toMatchObject({ outcome: 'opened' });
    });

    it('admits a three-deep stack where every level landed as its own squash', () => {
      const { f, squash } = stack();
      f.git(['checkout', '-qb', 'lane/7359', 'lane/7358']);
      f.commit('grandchild', 'grandchild sibling change');
      f.git(['branch', '-f', 'lane/own', 'lane/7359']);
      f.git(['checkout', 'lane/own']);
      f.commit('own3', 'own change on the deeper stack');
      expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
      for (const lane of ['lane/7357', 'lane/7358', 'lane/7359']) squash(lane);
      f.git(['checkout', 'lane/own']);
      expect(f.run()).toMatchObject({ outcome: 'opened' });
    });

    it('admits a separately squash-landed stack with a declared parent', () => {
      const { f, squash } = stack();
      // Control: while the child is unmerged, the declared parent never clears it.
      expect(f.run('lane/7357')).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
      squash('lane/7357');
      squash('lane/7358');
      f.git(['checkout', 'lane/own']);
      expect(f.run('lane/7357')).toMatchObject({ outcome: 'opened' });
    });

    it('fails closed when parent ancestry comparison exits with status 128', () => {
      const { f } = stack();
      const parentTip = f.git(['rev-parse', 'lane/7357']).trim();
      const childTip = f.git(['rev-parse', 'lane/7358']).trim();
      let compared = 0;
      const git = (args, opts) => {
        // Only the parent-classification call (sibling tip vs sibling tip); creation-evidence checks still succeed.
        if (args[0] === 'merge-base' && args[1] === '--is-ancestor' && args[2] === parentTip && args[3] === childTip) {
          compared++;
          throw Object.assign(new Error('fatal: bad object'), { status: 128 });
        }
        return f.git(args, opts);
      };
      const result = f.run('main', { git });
      expect(compared).toBe(1);
      expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
      expect(result.detail).toContain('Cannot establish sibling history');
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0]).toContain('--check');
    });

    it('still names the child when only the parent landed', () => {
      const { f, squash } = stack();
      squash('lane/7357');
      f.git(['checkout', 'lane/own']);
      const result = f.run();
      expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
      expect(result.detail).toContain('lane/7358');
      expect(result.detail).not.toContain('lane/7357');
    });
  });

  it('only reads: repository state is unchanged and only read-only Git verbs run', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.git(['merge', '--squash', 'lane/7357']);
    f.git(['commit', '-qm', 'land sibling (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const snapshot = () => [
      ['for-each-ref', '--format=%(refname) %(objectname)'], ['reflog', 'show', '--all'],
      ['status', '--porcelain=v2', '--branch'], ['rev-parse', 'HEAD'], ['count-objects', '-v'],
    ].map(args => f.git(args)).join('\n--\n');
    const before = snapshot();
    const verbs = new Set();
    const git = (args, opts) => { verbs.add(args[0] === 'reflog' ? `reflog ${args[1]}` : args[0]); return f.git(args, opts); };
    expect(f.run('main', { git })).toMatchObject({ outcome: 'opened' });
    expect(f.run('release/x', { git })).toMatchObject({ outcome: 'refused' });
    expect(f.run('lane/7357', { git })).toMatchObject({ outcome: 'opened' });
    expect(snapshot()).toBe(before);
    expect(verbs).toContain('patch-id');
    for (const verb of verbs) {
      expect(['rev-parse', 'rev-list', 'for-each-ref', 'merge-base', 'reflog show', 'diff', 'patch-id']).toContain(verb);
    }
  });

  it('refuses a sibling when only some of its commits landed one by one', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.git(['cherry-pick', '-n', 'lane/7357~1']);
    f.git(['commit', '-qm', 'rebased first (#7357)']);
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
  });

  it('refuses an unlanded sibling despite a matching PR title on main (patch evidence, not the title)', () => {
    const f = fixture();
    f.git(['checkout', 'main']);
    f.commit('unrelated', 'land sibling (#7357)');
    f.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('--check');
  });

  it('admits squash-landed siblings with fetched remote-tracking refs (creation evidence from the local lane)', () => {
    const f = fixture();
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'refs/heads/lane/7357']);
    landSquashed(f);
    expect(f.run()).toMatchObject({ outcome: 'opened' });
  });

  it('still refuses an unlanded sibling seen through both local and remote-tracking refs', () => {
    const f = fixture();
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'refs/heads/lane/7357']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.detail).toContain('lane/7357');
  });

  it('fails closed when the local lane was recreated elsewhere and its record is not in the fetched tip history', () => {
    const f = fixture();
    f.git(['checkout', '-qb', 'lane/side', 'main']);
    f.commit('side', 'unrelated side work');
    f.git(['checkout', 'lane/own']);
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'refs/heads/lane/7357']);
    f.git(['branch', '-D', 'lane/7357']);
    f.git(['branch', 'lane/7357', 'lane/side']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('lane creation record for lane/7357 is not in the history of refs/remotes/origin/lane/7357');
  });

  it('fails closed for a remote-only sibling: a fetched ref has no local creation record', () => {
    const f = fixture();
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', 'refs/heads/lane/7357']);
    f.git(['branch', '-D', 'lane/7357']);
    const result = f.run();
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('missing lane creation evidence for lane/7357');
  });
});


describe('open-pr sibling base: own-range roots', () => {
  beforeEach(() => {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_AUTHOR_DATE', '2026-01-01T00:00:00Z');
    vi.stubEnv('GIT_COMMITTER_DATE', '2026-01-01T00:00:00Z');
  });
  afterEach(() => vi.unstubAllEnvs());

  function ownFixture(count = 0) {
    const f = fixture();
    f.git(['reset', '--hard', 'main']);
    for (let n = 0; n < count; n++) f.commit(`own-${n}`, `own ${n}`);
    return f;
  }
  const containment = reads => reads.filter(args => args.some(arg => arg.startsWith('--contains=')));
  function inspect(f, replace = () => undefined, now = () => 0, ref = 'lane/own') {
    const reads = [];
    const git = (args, options) => {
      reads.push(args);
      return replace(args, options) ?? f.git(args, options);
    };
    return { result: checkSiblingBase({ git, ref, base: 'main', now }), reads };
  }

  it('reads lane containment once per own-range root, not once per own commit', () => {
    const f = ownFixture(14);
    const first = f.git(['rev-list', '--reverse', 'lane/own', '^main']).trim().split('\n')[0];
    const { result, reads } = inspect(f);
    expect(result).toEqual({ ok: true });
    expect(containment(reads)).toHaveLength(1);
    expect(containment(reads)[0]).toContain(`--contains=${first}`);
  });

  it('finishes inside the 15 s budget with 3000 lane refs and a 14-commit branch when each containment walk costs 2.5 s', () => {
    const f = ownFixture(14);
    f.git(['checkout', '-qb', 'unrelated', 'main']);
    f.commit('unrelated', 'unrelated');
    const tip = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['update-ref', '--stdin'], { input: Array.from({ length: 3000 }, (_, n) =>
      `update refs/remotes/origin/lane/bulk-${n} ${tip}\n`).join('') });
    f.git(['checkout', 'lane/own']);
    let clock = 0;
    const start = performance.now();
    const { result } = inspect(f, (args, options) => {
      clock += containment([args]).length ? 2500 : 50;
      return f.git(args, { ...options, timeout: undefined });
    }, () => clock);
    expect(result).toEqual({ ok: true });
    expect(clock).toBeLessThan(15_000);
    expect(performance.now() - start).toBeLessThan(15_000);
  });

  it.each([false, true])('a remote-only sibling with no local creation record still refuses as sibling-base-unknown (keep local=%s)', keepLocal => {
    const f = ownFixture(5);
    const first = f.git(['rev-list', '--reverse', 'lane/own', '^main']).trim().split('\n')[0];
    f.git(['branch', 'lane/7400', first]);
    f.git(['checkout', 'lane/7400']);
    f.commit('sibling', 'sibling advanced');
    f.git(['update-ref', 'refs/remotes/origin/lane/7400', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    if (!keepLocal) f.git(['branch', '-D', 'lane/7400']);
    const { result } = inspect(f);
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
    expect(result.detail).toContain(keepLocal
      ? 'published lane creation does not establish ownership for lane/7400'
      : 'missing lane creation evidence for lane/7400');
  });

  it('a sibling that branched from our first commit and advanced is still refused', () => {
    const f = ownFixture(1);
    const a = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['checkout', '-qb', 'other-line', 'main']);
    f.commit('b', 'second root');
    const b = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['branch', 'lane/7401', b]);
    f.git(['checkout', 'lane/7401']);
    f.commit('sibling', 'advanced sibling');
    f.git(['update-ref', 'refs/remotes/origin/lane/7401', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    f.git(['merge', '--no-ff', '-m', 'merge second root', 'other-line']);
    const { result, reads } = inspect(f);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('lane/7401');
    expect(containment(reads)).toHaveLength(2);
    expect(containment(reads).flat()).toEqual(expect.arrayContaining([`--contains=${a}`, `--contains=${b}`]));
  });

  it('a failing or timed-out containment read refuses as sibling-base-unknown', () => {
    const { result } = inspect(ownFixture(1), args => {
      if (containment([args]).length) throw Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' });
    });
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('ETIMEDOUT');
  });

  it('a malformed rev-list parents row refuses as sibling-base-unknown', () => {
    const { result } = inspect(ownFixture(1), args =>
      args[0] === 'rev-list' && args.includes('--parents') ? 'not-a-sha deadbeef\n' : undefined);
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
  });

  it('a non-empty own range with no root refuses as sibling-base-unknown', () => {
    const a = 'a'.repeat(40), b = 'b'.repeat(40);
    const { result } = inspect(ownFixture(1), args =>
      args[0] === 'rev-list' && args.includes('--parents') ? `${a} ${b}\n${b} ${a}\n` : undefined);
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('unreadable own history roots');
  });

  it('a valid commit with an invalid parent refuses as sibling-base-unknown', () => {
    const f = ownFixture(1);
    const head = f.git(['rev-parse', 'HEAD']).trim();
    const { result, reads } = inspect(f, args =>
      args[0] === 'rev-list' && args.includes('--parents') ? `${head} not-a-sha\n` : undefined);
    expect(result).toMatchObject({ ok: false, reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('unresolved commit identity');
    expect(containment(reads)).toHaveLength(0);
  });

  it('a parentless own commit is a legitimate root', () => {
    const f = ownFixture();
    f.git(['checkout', '--orphan', 'lane/orphan']);
    f.commit('orphan', 'orphan root');
    f.commit('next', 'orphan next');
    const oldest = f.git(['rev-list', '--parents', 'lane/orphan', '^main']).trim().split('\n').at(-1);
    expect(oldest.split(' ')).toHaveLength(1);
    const { result, reads } = inspect(f, undefined, undefined, 'lane/orphan');
    expect(result).toEqual({ ok: true });
    expect(containment(reads)).toHaveLength(1);
    expect(containment(reads)[0]).toContain(`--contains=${oldest}`);
  });

  it('an empty own range is admitted with no containment read', () => {
    const { result, reads } = inspect(ownFixture());
    expect(result).toEqual({ ok: true });
    expect(containment(reads)).toHaveLength(0);
    expect(reads.filter(args => args.some(arg => arg.startsWith('--merged=')))).toHaveLength(1);
  });

  it('exactly 2048 own commits are accepted', () => {
    const f = ownFixture();
    const main = f.git(['rev-parse', 'main']).trim();
    const ids = Array.from({ length: 2048 }, (_, n) => (n + 1).toString(16).padStart(40, '0'));
    const rows = ids.map((id, n) => `${id} ${ids[n + 1] ?? main}\n`).join('');
    const { result, reads } = inspect(f, args => {
      if (args[0] === 'rev-list' && args.includes('--parents')) return rows;
      if (args[0] === 'for-each-ref') return '';
    });
    expect(result).toEqual({ ok: true });
    expect(containment(reads)).toHaveLength(1);
    expect(containment(reads)[0]).toContain(`--contains=${ids.at(-1)}`);
  });
});


describe('declared continuation parents', () => {
  const record = (ref, sha, tests = 'green') => JSON.stringify({ ref, sha, tests, audit: 'NOT WEAKENED' });
  const green = (ref, sha) => () => record(ref, sha);
  const declare = sha => 'lane/7357@' + sha;
  function parent(local = false) {
    const f = fixture();
    const tip = f.git(['rev-parse', 'lane/7357']).trim();
    if (!local) f.git(['branch', '-D', 'lane/7357']);
    return { ...f, tip, run: (base, overrides = {}, invocation) => f.run(base, {
      siblingBase: args => checkSiblingBase({ ...args, now: () => 0 }), ...overrides,
    }, invocation) };
  }
  function sameRefusal(f, value, readRecords, warning) {
    const before = f.run();
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const after = f.run('main', { readRecords }, { continues: value });
      expect(after.outcome).toBe('refused');
      expect({ reason: after.reason, detail: after.detail }).toEqual({ reason: before.reason, detail: before.detail });
      if (warning) expect(stderr.mock.calls.flat().join('')).toContain('open-pr: WARNING — continues ignored: ' + warning);
      else expect(stderr.mock.calls.flat().join('')).not.toContain('continues ignored:');
    } finally { stderr.mockRestore(); }
  }
  it('admits a remote-only continuation parent declared at its exact tip with a green build record', () => {
    const f = parent();
    expect(f.run()).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown', detail: expect.stringContaining('missing lane creation evidence for lane/7357') });
    expect(f.run('main', { readRecords: green('lane/7357', f.tip) }, { continues: declare(f.tip) }).outcome).toBe('opened');
  });
  it('admits a declared parent that has a local creation record', () => {
    const f = parent(true);
    expect(f.run()).toMatchObject({ reason: 'sibling-base', detail: expect.stringContaining('lane/7357') });
    expect(f.run('main', { readRecords: green('lane/7357', f.tip) }, { continues: declare(f.tip) }).outcome).toBe('opened');
  });
  it('a declaration naming another lane keeps the refusal', () => {
    const f = parent();
    sameRefusal(f, 'lane/other@' + f.tip, green('lane/other', f.tip));
  });
  it.each([false, true])('a moved parent keeps the refusal, declaring new tip=%s', latest => {
    const f = parent();
    f.git(['checkout', '-qb', 'temporary', f.tip]);
    f.commit('later', 'later');
    const moved = f.git(['rev-parse', 'HEAD']).trim();
    f.git(['update-ref', 'refs/remotes/origin/lane/7357', moved]);
    f.git(['checkout', 'lane/own']);
    const declared = latest ? moved : f.tip;
    sameRefusal(f, declare(declared), green('lane/7357', declared));
  });
  it('an older declared sha does not exempt a contained newer tip', () => {
    const f = parent();
    const older = f.git(['rev-parse', f.tip + '~1']).trim();
    sameRefusal(f, declare(older), green('lane/7357', older));
  });
  it('a second carried lane is still judged', () => {
    const f = parent();
    f.git(['checkout', '-qb', 'temporary', 'main']);
    f.commit('other', 'other');
    f.git(['update-ref', 'refs/remotes/origin/lane/other', 'HEAD']);
    f.git(['checkout', 'lane/own']);
    f.git(['merge', '--no-edit', 'temporary']);
    const out = f.run('main', { readRecords: green('lane/7357', f.tip) }, { continues: declare(f.tip) });
    expect(out).toMatchObject({ reason: 'sibling-base-unknown', detail: expect.stringContaining('lane/other') });
    expect(out.detail).not.toContain('lane/7357');
  });
  it.each(['upper', 'short', 'dots', 'main', 'missing'])('a malformed declaration is ignored (%s)', kind => {
    const f = parent();
    const value = { upper: declare(f.tip.toUpperCase()), short: declare(f.tip.slice(1)), dots: 'lane/../7357@' + f.tip, main: 'main@' + f.tip, missing: 'lane/7357' }[kind];
    sameRefusal(f, value, green('lane/7357', f.tip), 'malformed');
  });
  it('a failed ancestry probe for the declared parent refuses', () => {
    const f = parent();
    const head = f.git(['rev-parse', 'HEAD']).trim();
    const git = (args, opts) => {
      if (args.join(' ') === ['merge-base', '--is-ancestor', f.tip, head].join(' ')) throw Object.assign(new Error('injected ancestry failure'), { status: 128 });
      return f.git(args, opts);
    };
    expect(checkSiblingBase({ git, ref: 'lane/own', sha: head, continues: { lane: 'lane/7357', sha: f.tip }, now: () => 0 }))
      .toMatchObject({ reason: 'sibling-base-unknown', detail: 'Cannot establish sibling history: injected ancestry failure' });
  });
  it('a forged declaration with no build record keeps the refusal', () => {
    const f = parent();
    sameRefusal(f, declare(f.tip), () => '', 'no green build record');
  });
  it.each(['ref', 'sha'])('a build record for another ref or sha does not count (%s)', kind => {
    const f = parent();
    sameRefusal(f, declare(f.tip), green(kind === 'ref' ? 'lane/7357-c2' : 'lane/7357', kind === 'sha' ? f.git(['rev-parse', 'HEAD']).trim() : f.tip), 'no green build record');
  });
  it('an upper-case sha in the record still matches', () => {
    const f = parent();
    expect(f.run('main', { readRecords: green('lane/7357', f.tip.toUpperCase()) }, { continues: declare(f.tip) }).outcome).toBe('opened');
  });
  it('a non-green latest record does not count', () => {
    const f = parent();
    sameRefusal(f, declare(f.tip), () => record('lane/7357', f.tip) + '\n' + record('lane/7357', f.tip, 'red'), 'no green build record');
  });
  it('a green record without an audit keeps the refusal', () => {
    const f = parent();
    sameRefusal(f, declare(f.tip), () => JSON.stringify({ ref: 'lane/7357', sha: f.tip, tests: 'green' }), 'no green build record');
  });
  it('an invalid audit record never forwards a continuation exemption to the checker', () => {
    const f = parent();
    const sha = f.git(['rev-parse', 'HEAD']).trim();
    const siblingBase = vi.fn(args => checkSiblingBase({ ...args, now: () => 0 }));
    const readRecords = vi.fn(() => JSON.stringify({ ref: 'lane/7357', sha: f.tip, tests: 'green', audit: 'unknown' }));
    sameRefusal({ ...f, run: (base, overrides, invocation) => f.run(base, { siblingBase, ...overrides }, {
      argv: ['--ref=lane/own', '--base=main', '--sha=' + sha], ...invocation,
    }) },
      declare(f.tip), readRecords, 'no green build record');
    expect(siblingBase).toHaveBeenCalledTimes(2);
    for (const [args] of siblingBase.mock.calls) {
      expect(args).toEqual({ git: f.git, ref: 'lane/own', sha, base: 'main' });
    }
    expect(readRecords).toHaveBeenCalledOnce();
  });
  it.each([undefined, '', 'approved'])('a weakened record without a valid ruling keeps the refusal (%s)', auditRuling => {
    const f = parent();
    sameRefusal(f, declare(f.tip), () => JSON.stringify({ ref: 'lane/7357', sha: f.tip, tests: 'green',
      audit: 'WEAKENED', auditRuling, auditDisclosed: ['disclosed finding'] }), 'no green build record');
  });
  it.each([undefined, [], [' '], [42]])('a latest weakened record without valid disclosures supersedes green (%j)', auditDisclosed => {
    const f = parent();
    const latest = JSON.stringify({ ref: 'lane/7357', sha: f.tip, tests: 'green', audit: 'WEAKENED', auditRuling: 'R1085', auditDisclosed });
    sameRefusal(f, declare(f.tip), () => record('lane/7357', f.tip) + '\n' + latest, 'no green build record');
  });
  it('admits a weakened parent with a ruling and non-empty disclosures', () => {
    const f = parent();
    const readRecords = () => JSON.stringify({ ref: 'lane/7357', sha: f.tip, tests: 'green', audit: 'WEAKENED',
      auditRuling: 'R1085', auditDisclosed: ['disclosed finding'] });
    const readWaiverFile = path => path.endsWith('prototype-load.json')
      ? JSON.stringify({ ruledWeakened: [{ ref: 'lane/7357', sha: f.tip, ruling: 'R1085', findings: ['disclosed finding'] }] })
      : path.endsWith('.jsonl') ? '' : '{}';
    expect(f.run('main', { readRecords, readWaiverFile }, { continues: declare(f.tip) }).outcome).toBe('opened');
  });
  it('a truncated newer negative ledger record cannot resurrect an older green continuation record', () => {
    const f = parent();
    const olderGreen = record('lane/7357', f.tip);
    const truncatedRed = record('lane/7357', f.tip, 'red').slice(0, -1);
    const readRecords = vi.fn(() => olderGreen + '\n' + truncatedRed);
    sameRefusal(f, declare(f.tip), readRecords, 'build record unreadable:');
    expect(readRecords).toHaveBeenCalledTimes(1);
    expect(f.calls.at(-1)).toContain('--check');
  });
  it('an unreadable ledger keeps the refusal, and --dry-run reads nothing', () => {
    const f = parent();
    const readRecords = vi.fn(() => { throw new Error('unreadable\nledger'); });
    sameRefusal(f, declare(f.tip), readRecords, 'build record unreadable: unreadable ledger');
    readRecords.mockClear();
    const siblingBase = vi.fn();
    f.run('main', { readRecords, siblingBase }, { argv: ['--ref=lane/own', '--dry-run'], continues: declare(f.tip) });
    expect(readRecords).not.toHaveBeenCalled();
    expect(siblingBase).not.toHaveBeenCalled();
  });
  it('no declaration reads no ledger or extra Git', () => {
    const f = parent();
    const reads = [];
    const git = (args, opts) => { reads.push(args); return f.git(args, opts); };
    const readRecords = vi.fn(() => { throw new Error('must not read'); });
    f.run('main', { git, readRecords });
    const baseline = reads.splice(0);
    f.run('main', { git, readRecords }, { continues: '' });
    expect(reads).toEqual(baseline);
    expect(readRecords).not.toHaveBeenCalled();
  });
});


it('passes a parent with a green build record to the checker', () => {
  const f = fixture();
  const sha = f.git(['rev-parse', 'HEAD']).trim();
  const tip = f.git(['rev-parse', 'lane/7357']).trim();
  const siblingBase = vi.fn(() => ({ ok: true }));
  f.run('main', { siblingBase, readRecords: () => JSON.stringify({ ref: 'lane/7357', sha: tip, tests: 'green', audit: 'NOT WEAKENED' }) },
    { continues: 'lane/7357@' + tip, argv: ['--ref=lane/own', '--base=main', '--sha=' + sha] });
  expect(siblingBase).toHaveBeenCalledWith({ git: f.git, ref: 'lane/own', sha, base: 'main', continues: { lane: 'lane/7357', sha: tip } });
});
