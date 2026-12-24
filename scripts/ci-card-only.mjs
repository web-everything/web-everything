#!/usr/bin/env node
/**
 * CI light-path detection (actions-queue-relief). A pull request whose diff touches ONLY backlog cards
 * or docs (root `*.md` and `.md` files anywhere under `docs/`) does not need the full sharded suite. `ci.yml`'s `changes`
 * job runs this; required `test` / `smoke` still report as running jobs, and the `standards` job still
 * runs `check:standards`.
 *
 * FAIL-CLOSED by construction: a `pull_request` needs a NON-EMPTY cards/docs diff; a `merge_group`
 * needs a NON-EMPTY cards-only diff against its validated ancestor base. A push (main must always run the full suite), a manual
 * dispatch, an empty or unreadable diff, and everything else (including `..` tricks and look-alike
 * prefixes such as `backlog-tools/` or `docs-tools/`) all run the full suite.
 *
 * Usage: node scripts/ci-card-only.mjs --event=<name> [--base=<sha>] [--head=<ref>]
 * Prints `light=true|false` (the GITHUB_OUTPUT line) and the reason on stderr.
 */
import { execFileSync } from 'node:child_process';

export const CARD_ONLY_PREFIXES = Object.freeze(['backlog/']);

/** @param {string} path */
export function isCardPath(path) {
  if (typeof path !== 'string' || !path || path.includes('\0')) return false;
  if (path.split('/').includes('..')) return false;
  if (/^backlog\/raised-by\/(?:\d{1,5}|x[a-z0-9]{6})\/\d+-[a-f0-9]{24}\.md$/.test(path)) return true;
  return /^backlog\/[^/\\\s]+\.md$/.test(path);
}

/** @param {string} path */
export function isDocsPath(path) {
  if (typeof path !== 'string' || !path || /[\0\\\s]/.test(path)) return false;
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) return false;
  return /^(?:docs\/)?[^/]+\.md$/.test(path) || /^docs\/(?:[^/]+\/)+[^/]+\.md$/.test(path);
}

/** Only regular JSON entries in the ratified spec registry allowlist qualify. */
export function isSpecDataPath(path) {
  return typeof path === 'string' && !/[\r\n]/.test(path)
    && /^src\/_data\/(adapters|analytics|assemblerPresets|blocks|designSystems|expressiveAssets|intents|isolationStrategies|normativeSpecs|plugs|protocols|references|renderStrategies|researchTopics|resources|semantics|states)\/[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(path);
}

const SPEC_DIFF_MAX_BYTES = 256 * 1024;

/** Parse --raw -z --no-renames --no-abbrev output. Any uncertainty retains the legacy/full-suite route. */
export function isSpecOnlyRawDiff(raw) {
  if (typeof raw !== 'string' || !raw || Buffer.byteLength(raw, 'utf8') > SPEC_DIFF_MAX_BYTES || !raw.endsWith('\0')) return false;
  const fields = raw.slice(0, -1).split('\0');
  if (fields.length % 2 || fields.length > 2000) return false;
  let hasSpec = false;
  for (let i = 0; i < fields.length; i += 2) {
    const header = /^:(100644|000000) (100644) ([a-f0-9]{40}|[a-f0-9]{64}) ([a-f0-9]{40}|[a-f0-9]{64}) ([MA])$/.exec(fields[i]);
    if (!header || header[0] !== fields[i] || header[3].length !== header[4].length
      || header[1] !== (header[5] === 'A' ? '000000' : '100644')) return false;
    const path = fields[i + 1];
    const spec = isSpecDataPath(path);
    if (!spec && !isCardPath(path) && !isDocsPath(path)) return false;
    hasSpec ||= spec;
  }
  return hasSpec;
}

/**
 * CI light path; local card-only gates retain their narrower classifier below.
 * @param {{event?: string, files?: string[]}} input
 * @returns {{light: boolean, reason: string}}
 */
export function classifyLight({ event, files } = {}) {
  if (event === 'merge_group') return classifyCardOnly({ event: 'pull_request', files });
  if (event !== 'pull_request') return { light: false, reason: `event "${event}" always runs the full suite` };
  if (!Array.isArray(files) || files.length === 0) return { light: false, reason: 'no changed-file list; running the full suite' };
  const outside = files.filter((f) => !isCardPath(f) && !isDocsPath(f));
  if (outside.length) return { light: false, reason: `touches non-card/docs path(s): ${outside.join(', ')}` };
  return { light: true, reason: `cards/docs-only: ${files.length} file(s), all cards or docs` };
}

/**
 * @param {{event?: string, files?: string[]}} input
 * @returns {{light: boolean, reason: string}}
 */
export function classifyCardOnly({ event, files } = {}) {
  if (event !== 'pull_request') return { light: false, reason: `event "${event}" always runs the full suite` };
  if (!Array.isArray(files) || files.length === 0) return { light: false, reason: 'no changed-file list; running the full suite' };
  const outside = files.filter((f) => !isCardPath(f));
  if (outside.length) return { light: false, reason: `touches non-card path(s): ${outside.slice(0, 5).join(', ')}` };
  return { light: true, reason: `card-only: ${files.length} file(s), all under ${CARD_ONLY_PREFIXES.join(', ')}` };
}

/**
 * THE one definition of "card-only", shared by card-only callers and the local verify gate
 * (`resolveDefaultGate`, skipLocalForCardOnly). Takes the `--no-renames` changed-file list of a PR.
 * @param {string[]|null|undefined} files
 */
export function isCardOnlyDiff(files) {
  return classifyCardOnly({ event: 'pull_request', files: files ?? undefined }).light;
}

/** The fetched main ref the workflow refreshes before this runs (fixed refspec; nothing PR-supplied reaches it). */
export const FRESH_MAIN_REF = 'refs/remotes/origin/main';

/** A base branch name this detector will act on. Anything else (quotes, spaces, `..`, a leading `-`) → full suite. */
export const SAFE_BASE_REF = /^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9][A-Za-z0-9._\/-]{0,199}$/;
const FULL_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/i;

/**
 * Pick the diff basis for the card-only check. FRESH MAIN BASIS (PR #5619, same idea as the soak gate's #5939):
 * the event's `base.sha` can be FROZEN hours behind main. Once the drain merges a newer main into the lane, a
 * diff from that stale sha counts main's own commits as the PR's, so a one-card PR read as 47 files of code and
 * ran the full suite. For a main-targeted PR the basis is the ONE merge base of the main tip fetched in THIS run
 * and the head: only what the PR itself changes against main.
 *
 * ANY DOUBT → FULL SUITE (`diffBase: null`), never a guess:
 *   - a base ref that fails SAFE_BASE_REF;
 *   - no fresh main sha from this run's fetch, or the ref no longer resolves to exactly that sha;
 *   - a fresh main that does not descend from the event base (not the main this PR targets);
 *   - zero or MORE THAN ONE merge base (criss-cross history: git's pick among several is unspecified).
 * A valid non-main base (a stacked PR) and a caller that passes no base ref keep the prior event-base diff.
 * @param {{exec: (cmd: string, args: string[]) => string, base?: string, head?: string, baseRef?: string, freshMainSha?: string}} o
 * @returns {{diffBase: string|null, basis: 'fresh-main-merge-base'|'event-base'|'full-suite', note?: string}}
 */
export function resolveCardOnlyBase({ exec, base, head = 'HEAD', baseRef, freshMainSha } = {}) {
  const full = (note) => ({ diffBase: null, basis: 'full-suite', note });
  if (baseRef === undefined) return { diffBase: String(base), basis: 'event-base' };
  if (typeof baseRef !== 'string' || !SAFE_BASE_REF.test(baseRef)) return full('base ref is not a plain branch name');
  if (baseRef !== 'main') return { diffBase: String(base), basis: 'event-base' };
  if (typeof freshMainSha !== 'string' || !FULL_SHA.test(freshMainSha)) return full('no fresh main sha from this run');
  if (typeof base !== 'string' || !FULL_SHA.test(base)) return full('event base is not a full sha');
  try {
    const tip = exec('git', ['rev-parse', '--verify', '--end-of-options', `${FRESH_MAIN_REF}^{commit}`]).trim();
    if (tip.toLowerCase() !== freshMainSha.toLowerCase()) return full(`fetched main ${tip} is not the confirmed ${freshMainSha}`);
    exec('git', ['merge-base', '--is-ancestor', '--end-of-options', base, tip]); // throws when base is not on main
    const bases = exec('git', ['merge-base', '--all', '--end-of-options', tip, String(head)]).split('\n').map((l) => l.trim()).filter(Boolean);
    if (bases.length !== 1) return full(`${bases.length} merge bases with fresh main`);
    if (!FULL_SHA.test(bases[0])) return full('merge base is not a sha');
    return { diffBase: bases[0], basis: 'fresh-main-merge-base' };
  } catch (e) {
    return full(`fresh main check failed (${String(e?.message || e).split('\n')[0]})`);
  }
}

function main() {
  const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const i = a.indexOf('=');
    return i === -1 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)];
  }));
  let files = [];
  if (flags.event === 'pull_request' || flags.event === 'merge_group') {
    try {
      const head = String(flags.head || 'HEAD');
      const exec = (cmd, args, limits) => execFileSync(cmd, args, { ...limits, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      let resolved;
      if (flags.event === 'merge_group') {
        // Trust-boundary regression tests: scripts/__tests__/ci-card-only.test.mjs,
        // "merge_group card-only light path": valid ancestor, invalid/missing/non-ancestor
        // bases, empty diffs, docs/code paths, unreadable heads and renames into backlog.
        if (typeof flags.base !== 'string' || !FULL_SHA.test(flags.base)) throw new Error('merge group base is not a full sha');
        exec('git', ['merge-base', '--is-ancestor', '--end-of-options', flags.base, head]);
        resolved = { diffBase: flags.base, basis: 'merge-group-base' };
      } else {
        resolved = resolveCardOnlyBase({ exec, base: flags.base, head, baseRef: flags['base-ref'],
          freshMainSha: flags['fresh-main-sha'] });
      }
      const { diffBase, basis, note } = resolved;
      process.stderr.write(`ci-card-only: diff basis ${basis} ${diffBase ?? '-'} (event base ${flags.base})${note ? ` — ${note}` : ''}\n`);
      if (diffBase === null) throw new Error(`no trusted diff basis: ${note}`);
      // --no-renames lists BOTH sides of a rename, so a move out of backlog/ is never hidden.
      const passes = [];
      if (flags['spec-tier'] === '1' && flags.event === 'pull_request') {
        passes.push({ strict: true,
          rest: ['--raw', '-z', '--no-renames', '--no-abbrev', '--no-ext-diff', '--no-textconv', diffBase, head, '--'],
          limits: { timeout: 5000, maxBuffer: SPEC_DIFF_MAX_BYTES } });
      }
      passes.push({ rest: ['--name-only', '--no-renames', '-z', diffBase, head, '--'] });
      for (const { strict, rest, limits } of passes) {
        try {
          const output = exec('git', ['diff', ...rest], limits);
          if (strict) {
            if (isSpecOnlyRawDiff(output)) {
              process.stderr.write('ci-card-only: spec-only regular additions/modifications\n');
              process.stdout.write('light=true\ntier=spec\n');
              return;
            }
            process.stderr.write('ci-card-only: strict spec diff declined; using legacy classifier\n');
          } else files = output.split('\0').filter(Boolean);
        } catch (e) {
          if (!strict) throw e;
          process.stderr.write(`ci-card-only: strict spec diff failed (${String(e.message).split('\n')[0]}); using legacy classifier\n`);
        }
      }
    } catch (e) {
      process.stderr.write(`ci-card-only: ${String(e.message).split('\n')[0]}; full suite\n`);
    }
  }
  const { light, reason } = classifyLight({ event: flags.event, files });
  process.stderr.write(`ci-card-only: ${reason}\n`);
  process.stdout.write(`light=${light}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
