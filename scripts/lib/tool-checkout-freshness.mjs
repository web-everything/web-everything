/**
 * Advisory age of the code being run, using only its own local origin/main tracking ref.
 * No processes or network IO: the caller supplies a bounded git(args) runner and realpath.
 * Unknown distance deliberately preserves the command's existing behavior (S1a); this is
 * not a lease or security gate. Callers validate maxBehind before checking exemptions.
 */
import { relative, sep } from 'node:path';
import { defaultPoolRoot } from './lane-pool-paths.mjs';

export const DEFAULT_MAX_BEHIND = 100;

/** Flag wins even over an invalid environment value; absence alone selects the default. */
export function resolveMaxBehind(flagValue, envValue) {
  const raw = flagValue !== undefined ? flagValue : envValue;
  if (raw === undefined) return DEFAULT_MAX_BEHIND;
  if (typeof raw !== 'string' || !/^[0-9]+(?![\s\S])/.test(raw)
    || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    throw new Error('--max-behind must be an integer ≥ 1');
  }
  return Number(raw);
}

/** Returns {exempt}, {unknown}, or measured {behind, head, root, stale, line}. */
export function checkToolCheckout({ checkoutRoot, git, env, realpath, maxBehind = DEFAULT_MAX_BEHIND }) {
  if (env.WE_DAEMON_MANAGED_CLONE === '1' || env.VITEST !== undefined) return { exempt: true };
  const read = probe => {
    try { return probe(); }
    catch { return null; } // Advisory unknown, including a bounded runner's timeout.
  };
  const root = read(() => git(['rev-parse', '--show-toplevel']));
  if (typeof root !== 'string' || !root.length) return { unknown: true };
  try {
    const pool = realpath(defaultPoolRoot(root, env));
    const actualRoot = realpath(root);
    const parts = relative(pool, actualRoot).split(sep);
    if (parts.length === 2 && parts[0] && parts[0] !== '..' && /^lane-[0-9]+(?![\s\S])/.test(parts[1])) {
      return { exempt: true };
    }
  } catch { /* Unreadable identity is no exemption; still try the local distance. */ }
  const headRead = read(() => git(['rev-parse', '--short=10', 'HEAD']));
  const head = typeof headRead === 'string' && /^[a-fA-F0-9]+(?![\s\S])/.test(headRead) ? headRead : 'unknown';
  const count = read(() => git(['rev-list', '--count', 'HEAD..refs/remotes/origin/main']));
  if (typeof count !== 'string' || !/^[0-9]+(?![\s\S])/.test(count) || !Number.isSafeInteger(Number(count))) {
    return { unknown: true };
  }
  const behind = Number(count);
  const stale = behind > maxBehind;
  const displayRoot = root.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ');
  const line = stale ? `STALE CHECKOUT: ${displayRoot} is at ${head}, ${behind} commits behind origin/main (limit ${maxBehind}). Run this from a lane at origin/main instead: node <any lane>/scripts/lane-pool.mjs <same command>. Store warnings from this run can just mean this old code does not know a newer key.` : null;
  return { behind, head, root, stale, line };
}
