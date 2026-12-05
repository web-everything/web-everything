import { describe, it, expect, vi } from 'vitest';
import { checkToolCheckout, resolveMaxBehind, DEFAULT_MAX_BEHIND } from '../tool-checkout-freshness.mjs';
import { findRawPushes } from '../push-gate-lint.mjs';
import pushGateAllowlist from '../../push-gate-allowlist.json';

const line = (root = '/w/main', n = 1578, limit = 100, head = 'a180ca2fab') =>
  `STALE CHECKOUT: ${root} is at ${head}, ${n} commits behind origin/main (limit ${limit}). Run this from a lane at origin/main instead: node <any lane>/scripts/lane-pool.mjs <same command>. Store warnings from this run can just mean this old code does not know a newer key.`;

function probe({ root = '/w/main', head = 'a180ca2fab', count = '1578', env = {}, realpath = p => p, ...extra } = {}) {
  const git = vi.fn(args => {
    if (args.join(' ') === 'rev-parse --show-toplevel') return root;
    if (args.join(' ') === 'rev-parse --short=10 HEAD') return head;
    if (args.join(' ') === 'rev-list --count HEAD..refs/remotes/origin/main') return count;
    throw new Error(`unexpected git: ${args}`);
  });
  return { git, result: checkToolCheckout({ checkoutRoot: '/code', git, env: { HOME: '/w', ...env }, realpath, maxBehind: 100, ...extra }) };
}

it('raw-push admission rejects a push substituted for any injected checkout read', () => {
  // Parse the shipped helper without executing any mutated code or touching Git/host state.
  const file = 'scripts/lib/tool-checkout-freshness.mjs';
  const source = checkToolCheckout.toString();
  const entry = pushGateAllowlist.entries[file];
  const calls = [...source.matchAll(/\bgit\([^)]*\)/g)];
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    const changed = source.slice(0, call.index) + "git(['push', 'origin', 'HEAD'])"
      + source.slice(call.index + call[0].length);
    expect(findRawPushes(changed, file, entry?.commands).length,
      `push replacing ${call[0]} must exceed the allowed site count`).toBeGreaterThan(entry?.sites ?? 0);
  }
  expect(findRawPushes(source, file)).toEqual([]);
  expect(entry).toBeUndefined();
});

describe('tool checkout freshness (injected local reads only)', () => {
  it('T1 stale non-lane checkout gets the exact line', () => {
    expect(probe().result).toEqual({ root: '/w/main', head: 'a180ca2fab', behind: 1578, stale: true, line: line() });
  });
  it('T2 limit is strict', () => {
    expect(probe({ count: '100' }).result).toMatchObject({ stale: false, behind: 100 });
    expect(probe({ count: '101' }).result).toMatchObject({ stale: true, behind: 101 });
  });
  it('T2 the omitted bound defaults to 100', () => {
    const git = args => args[1] === '--show-toplevel' ? '/w/main' : args[0] === 'rev-list' ? '101' : 'a180ca2fab';
    expect(checkToolCheckout({ checkoutRoot: '/w/main', git, env: { HOME: '/w' }, realpath: p => p }).stale).toBe(true);
  });
  it.each(['/w/.lanes/web-everything/lane-7', '/w/.lanes/we-drain-daemon/lane-1'])(
    'T3 exact lane %s is exempt without reading the count', root => {
      const { result, git } = probe({ root });
      expect(result).toEqual({ exempt: true });
      expect(git.mock.calls).toEqual([[['rev-parse', '--show-toplevel']]]);
    });
  it.each(['/pool/x/lane-7x', '/pool/x/lane-7/sub', '/outside/x/lane-7'])(
    'T3 non-lane %s still reads the count', root => {
      expect(probe({ root, env: { LANE_POOL_ROOT: '/pool' } }).result.stale).toBe(true);
    });
  it.each([{ WE_DAEMON_MANAGED_CLONE: '1' }, { VITEST: 'true' }, { VITEST: '' }])(
    'T3 env exemption %j reads nothing', env => {
      const { result, git } = probe({ env });
      expect(result).toEqual({ exempt: true });
      expect(git).not.toHaveBeenCalled();
    });
  it('T3 resolves both symlinked lane and pool identities', () => {
    const realpath = vi.fn(p => ({ '/alias-pool': '/real/pool', '/alias-lane': '/real/pool/x/lane-3' })[p]);
    expect(probe({ root: '/alias-lane', env: { LANE_POOL_ROOT: '/alias-pool' }, realpath }).result).toEqual({ exempt: true });
    expect(realpath).toHaveBeenCalledWith('/alias-pool');
    expect(realpath).toHaveBeenCalledWith('/alias-lane');
  });
  it.each(['/pool', '/pool/x/lane-3'])('T3 unreadable realpath %s never grants an exemption', missing => {
    const realpath = p => { if (p === missing) throw new Error('missing'); return p; };
    const { result, git } = probe({ root: '/pool/x/lane-3', env: { LANE_POOL_ROOT: '/pool' }, realpath });
    expect(result.stale).toBe(true);
    expect(git).toHaveBeenCalledWith(['rev-list', '--count', 'HEAD..refs/remotes/origin/main']);
  });
  it.each([null, {}, '', '-1', '1.5', '12abc', '9007199254740992'])(
    'T4 malformed or missing count %j is unknown', count => {
      expect(probe({ count }).result).toEqual({ unknown: true });
    });
  it('T4 a throwing runner and unreadable top level are unknown', () => {
    expect(checkToolCheckout({ checkoutRoot: '/code', env: {}, realpath: p => p,
      maxBehind: 100, git: () => { throw new Error('timeout'); } })).toEqual({ unknown: true });
    expect(probe({ root: null }).result).toEqual({ unknown: true });
  });
  it('T4 only a failed head read uses unknown in the warning', () => {
    expect(probe({ head: null }).result).toMatchObject({ head: 'unknown', stale: true, line: line('/w/main', 1578, 100, 'unknown') });
    const git = args => {
      if (args[1] === '--show-toplevel') return '/w/main';
      if (args[0] === 'rev-parse') throw new Error('HEAD unreadable');
      return '1578';
    };
    expect(checkToolCheckout({ checkoutRoot: '/code', git, env: {}, realpath: p => p, maxBehind: 100 }).head).toBe('unknown');
  });
  it('T5 max-behind precedence and default', () => {
    expect(DEFAULT_MAX_BEHIND).toBe(100);
    expect(resolveMaxBehind(undefined, undefined)).toBe(100);
    expect(resolveMaxBehind('12', '20')).toBe(12);
    expect(resolveMaxBehind('12', 'invalid')).toBe(12);
    expect(resolveMaxBehind(undefined, '2000')).toBe(2000);
  });
  it.each(['0', '-1', '1.5', 'x', true, '', '9007199254740992', '1\n'])(
    'T5 invalid bound %j is refused', value => {
      expect(() => resolveMaxBehind(value, '100')).toThrow('--max-behind must be an integer ≥ 1');
      expect(() => resolveMaxBehind(undefined, value)).toThrow('--max-behind must be an integer ≥ 1');
    });
  it('T6 never fetches and uses only the three per-clone local reads', () => {
    expect(probe().git.mock.calls).toEqual([
      [['rev-parse', '--show-toplevel']], [['rev-parse', '--short=10', 'HEAD']],
      [['rev-list', '--count', 'HEAD..refs/remotes/origin/main']],
    ]);
  });
});
