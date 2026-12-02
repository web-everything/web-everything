/** Local-only, bounded Git evidence for carrying a completed red team across a clean main merge. */
import { execFileSync } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { contributionPatchId } from './rebase-verdict-carry.mjs';

const SHA = /^[0-9a-f]{40}$/;
const LIMIT = 1024 * 1024;
const allowed = new Set(['cat-file', 'rev-parse', 'rev-list', 'merge-base', 'show', 'diff', 'patch-id']);
const validLocation = (cwd, mainRef) => typeof cwd === 'string' && cwd.trim().length > 0
  && typeof mainRef === 'string' && mainRef.length > 0 && !mainRef.startsWith('-') && !/\s/.test(mainRef);

/** A new reader for EACH proof/patch-id. A failed read poisons this reader, including attempted lazy fetches. */
export function gitReader({ exec = execFileSync, cwd, env = process.env } = {}) {
  if (typeof cwd !== 'string' || !cwd.trim() || typeof exec !== 'function') throw Error('clean-merge Git checkout unreadable');
  let failed = false;
  const localEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(localEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'core.attributesFile', GIT_CONFIG_VALUE_0: '/dev/null',
    GIT_CONFIG_KEY_1: 'diff.ignoreSubmodules', GIT_CONFIG_VALUE_1: 'none' });
  return (file, args, options = {}) => {
    try {
      if (failed || file !== 'git' || !Array.isArray(args) || !allowed.has(args[0])) throw Error('clean-merge Git command refused');
      const hardened = ['show', 'diff'].includes(args[0])
        ? [args[0], '--no-textconv', '--no-ext-diff', '--ignore-submodules=none', ...args.slice(1)] : args;
      const output = exec('git', hardened, { ...options, cwd, encoding: 'utf8', timeout: 10_000, maxBuffer: LIMIT, env: localEnv });
      if (typeof output !== 'string' || Buffer.byteLength(output) > LIMIT) throw Error('clean-merge Git output exceeds 1 MiB; operator must inspect the full diff');
      return output;
    } catch (error) { failed = true; throw error; }
  };
}

/** Exactly two readable parents, second on main, and no manual merge resolution. Never fetch. */
export function cleanMergeSource({ head, exec = execFileSync, cwd, env = process.env, mainRef = 'origin/main' } = {}) {
  const refuse = reason => ({ ok: false, reason });
  if (!validLocation(cwd, mainRef) || !SHA.test(head ?? '')) return refuse('clean-merge head, checkout or main ref unreadable');
  try {
    const execGit = gitReader({ exec, cwd, env });
    const git = args => execGit('git', args);
    git(['cat-file', '-e', `${head}^{commit}`]);
    const [actual, fromSha, mainParent, ...extra] = git(['rev-list', '--parents', '-n', '1', head]).trim().split(/\s+/);
    if (actual !== head || !SHA.test(fromSha ?? '') || !SHA.test(mainParent ?? '') || extra.length) return refuse('clean-merge needs exactly two parents');
    for (const sha of [fromSha, mainParent]) git(['cat-file', '-e', `${sha}^{commit}`]);
    // This also verifies mainRef; keep the proof budget for root resolution on both patch-id reads.
    git(['merge-base', '--is-ancestor', mainParent, mainRef]);
    if (git(['show', '--remerge-diff', '--format=', '--no-color', head]) !== '') return refuse('clean-merge remerge-diff is not empty');
    return { ok: true, fromSha, mainParent };
  } catch (error) { return refuse(`clean-merge proof refused: ${String(error.message).split('\n')[0]}`); }
}

/** Resolve the checkout root so the shared reader's relative pathspec covers the whole contribution. */
export function cleanMergePatchId({ sha, exec = execFileSync, cwd, env = process.env, mainRef = 'origin/main' } = {}) {
  if (!validLocation(cwd, mainRef) || !SHA.test(sha ?? '')) return null;
  try {
    const root = gitReader({ exec, cwd, env })('git', ['rev-parse', '--show-toplevel']).replace(/\n$/, '');
    if (!isAbsolute(root) || /[\0\r\n]/.test(root)) return null;
    return contributionPatchId({ sha, base: mainRef, exec: gitReader({ exec, cwd: root, env }) });
  }
  catch { return null; } // An unreadable proof never authorizes a carry.
}
