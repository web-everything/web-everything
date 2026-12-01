/** Bounded, checkout-bound, read-only proof for red-team carries across a main merge. */
import { contributionPatchId } from './rebase-verdict-carry.mjs';

const SHA = /^[0-9a-f]{40}$/;
const LIMIT = 1024 * 1024;
const TIMEOUT = 10_000;
const refusal = reason => ({ ok: false, reason: `clean-main-merge proof refused: ${reason}; retain hold and inspect local Git evidence` });

function gitReader({ exec, cwd, env = process.env }) {
  if (typeof exec !== 'function' || typeof cwd !== 'string' || !cwd) throw Error('checkout or git reader missing');
  let failed = false;
  return (file, args, options = {}) => {
    if (failed) throw Error('prior Git read failed; no fallback permitted');
    try {
      // contributionPatchId's generic object reader offers a fetch fallback. This proof is local-only.
      if (file !== 'git' || !['cat-file', 'rev-parse', 'rev-list', 'merge-base', 'show', 'diff', 'patch-id'].includes(args?.[0]))
        throw Error('non-local Git operation refused');
      const out = exec(file, args, { ...options, cwd, encoding: 'utf8', timeout: TIMEOUT,
        maxBuffer: options.maxBuffer ?? LIMIT, env: { ...env, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' } });
      if (typeof out !== 'string' && !Buffer.isBuffer(out)) throw Error('Git output unreadable');
      if (Buffer.byteLength(out) > (options.maxBuffer ?? LIMIT)) throw Error('Git output exceeded bound');
      return String(out);
    } catch (error) { failed = true; throw error; }
  };
}

/** H has exactly two readable parents, first P, second on main, and an empty remerge-diff. Never fetches. */
export function proveCleanMainMerge({ exec, cwd, head, fromSha, mainRef = 'origin/main', env } = {}) {
  try {
    if (!SHA.test(head ?? '') || fromSha !== undefined && !SHA.test(fromSha ?? '')
      || typeof mainRef !== 'string' || !mainRef || mainRef.startsWith('-') || /\s/.test(mainRef)) return refusal('invalid head, source or main ref');
    const run = gitReader({ exec, cwd, env });
    const git = args => run('git', args);
    git(['cat-file', '-e', `${head}^{commit}`]);
    const main = git(['rev-parse', '--verify', `${mainRef}^{commit}`]).trim();
    if (!SHA.test(main)) return refusal('main object unreadable');
    const parents = git(['rev-list', '--parents', '-n', '1', head]).trim().split(/\s+/);
    if (parents.length !== 3 || parents[0] !== head || !parents.every(sha => SHA.test(sha))) return refusal('head is not an exact two-parent merge');
    const [, parent, mainParent] = parents;
    if (fromSha !== undefined && parent !== fromSha) return refusal('first parent differs from source');
    for (const sha of [parent, mainParent, main]) git(['cat-file', '-e', `${sha}^{commit}`]);
    git(['merge-base', '--is-ancestor', mainParent, main]);
    if (git(['show', '--remerge-diff', '--format=', '--no-color', '--no-ext-diff', head]) !== '') return refusal('remerge-diff is not empty');
    return { ok: true, fromSha: parent, mainParent };
  } catch (error) { return refusal(String(error?.message ?? 'Git read failed').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 200)); }
}

/** The existing contribution algorithm, with explicit mainRef, checkout and a timeout on EVERY Git call. */
export function cleanMergePatchId({ exec, cwd, sha, mainRef = 'origin/main', env } = {}) {
  try {
    if (!SHA.test(sha ?? '') || typeof mainRef !== 'string' || !mainRef || mainRef.startsWith('-') || /\s/.test(mainRef)) return null;
    return contributionPatchId({ exec: gitReader({ exec, cwd, env }), sha, base: mainRef });
  } catch { return null; }
}
