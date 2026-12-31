/**
 * @file scripts/lib/request-owner-io.mjs
 * @description What a program asks at its own start, before any AI seat: whose request is this? One REST read
 *   (`we:scripts/lib/our-account.mjs#requestOwner` decides). A failed read is `unknown`, never thrown.
 */
import { execFileSync } from 'node:child_process';
import { requestOwner } from './our-account.mjs';
import { resolveChildTimeoutMs } from './bounded-child.mjs';
import { repoKeyForSlug, CONSTELLATION_REPOS } from './constellation-repos.mjs';

/**
 * @param {{pr:number|string, repo?:string|null, cwd?:string, exec?:Function}} o `repo` is the `owner/name` slug or the
 *   constellation key; without one, the `origin` of `cwd` names it.
 * @returns {'ours'|'not-ours'|'unknown'}
 */
export function readRequestOwner({ pr, repo = null, cwd, exec = execFileSync } = {}) {
  const num = Number(pr);
  if (!Number.isInteger(num) || num <= 0) return 'unknown';
  try {
    // The call always names owner and repository: the key a `gh api` read uses is picked from them.
    const named = repo == null || repo === '' ? originSlug(cwd, exec) : String(repo);
    const key = named == null ? null : repoKeyForSlug(named);
    const slug = key ? CONSTELLATION_REPOS[key].slug : named;
    if (slug == null || !/^[\w.-]+\/[\w.-]+$/.test(slug)) return 'unknown';
    return requestOwner(JSON.parse(String(exec('gh', ['api', '-X', 'GET', `repos/${slug}/pulls/${num}`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), maxBuffer: 16 * 1024 * 1024,
      ...(cwd ? { cwd } : {}),
    }))));
  } catch {
    return 'unknown';
  }
}

/** `owner/name` of the checkout's `origin`, or `null`. A local read. */
function originSlug(cwd, exec) {
  const url = String(exec('git', ['-C', cwd ?? process.cwd(), 'remote', 'get-url', 'origin'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs() })).trim();
  return /[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1] ?? null;
}

/** The default for a launcher's injectable `readOwner`: always the real read. A test hands in its own. */
export function defaultReadOwner() {
  return readRequestOwner;
}
