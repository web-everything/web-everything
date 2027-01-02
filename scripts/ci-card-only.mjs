#!/usr/bin/env node
/**
 * CI light-path detection (actions-queue-relief). A pull request whose diff touches ONLY backlog cards
 * or docs (root `*.md` and `.md` files anywhere under `docs/`, but no agent page) does not need the full sharded suite. `ci.yml`'s `changes`
 * job runs this; required `test` / `smoke` still report as running jobs, and the `standards` job still
 * runs `check:standards`.
 *
 * FAIL-CLOSED by construction: a `pull_request` needs a NON-EMPTY cards/docs diff; a `merge_group`
 * needs a NON-EMPTY cards-only diff, both for the whole group from fresh main and for its last entry. A push (main must always run the full suite), a manual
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
  if (path.split('/').includes('..') || isAgentDocsPath(path)) return false;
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
    if (isAgentDocsPath(path)) return false;
    const spec = isSpecDataPath(path);
    if (!spec && !isCardPath(path) && !isDocsPath(path)) return false;
    hasSpec ||= spec;
  }
  return hasSpec;
}

/**
 * STANDARDS TIER (operator delivery.weStandardsOnlyFastQueue20261230): a change to the standards side only lands
 * without the tests of our delivery tools, on the request and in the merge queue; main runs the full suite after.
 * In the merge queue a group of backlog cards alone counts the same way.
 * THE WAY BACK: set this to false. (The older WE_SPEC_LIGHT_TIER repository variable is separate and unchanged.)
 */
export const STANDARDS_TIER_ENABLED = true;

// The list of what is ALLOWED. Everything else means the full suite. Nothing under scripts/, skills-src/,
// .github/, .githooks/, .claude/ or agent-memory-src/ can match, and tests/interaction/serve.mjs (the server that
// decides how the browser tests run) is deliberately not here.
export const STANDARDS_PATHS = Object.freeze([
  { why: 'spec registry data (the same folders as the spec tier)', match: isSpecDataPath },
  { why: 'the element manifest', match: (p) => p === 'custom-elements.json' },
  { why: 'conformance vectors, their harness contracts and their own tests', match: (p) => /^conformance-vectors\/(?:[^/]+\/)*[^/]+\.(?:ts|json|md)$/.test(p) },
  { why: 'tests of blocks (not block code)', match: (p) => /^blocks\/(?:[^/]+\/)*__tests__\/(?:[^/]+\/)*[^/]+\.tsx?$/.test(p) },
  // Not every template: the shared ones (backlog lists, toolbars, project-status) are held by tests in scripts/ that this tier leaves out.
  { why: 'description templates, checked by the docs build', match: (p) => /^src\/_includes\/(?:[a-z-]+-descriptions\/(?:[^/]+\/)*[^/]+|project-web[a-z]+)\.njk$/.test(p) },
  { why: 'the router example, run by its interaction test', match: (p) => /^src\/_includes\/block-descriptions\/router-example\/[^/]+\.mjs$/.test(p) },
  { why: 'interaction tests', match: (p) => /^tests\/interaction\/[^/]+\.spec\.ts$/.test(p) },
  { why: 'interaction test pages and their helpers', match: (p) => /^tests\/interaction\/fixtures\/[^/]+\.(?:html|mjs|ts)$/.test(p) },
]);

// Package files and test or build settings are refused wherever they sit, also inside an allowed folder.
const SETTINGS_NAME = /^(?:package(?:-lock)?\.json|pnpm-.*|[tj]sconfig.*|(?:vite|vitest|playwright|eleventy)[.-].*|.*\.config\..*)$/i;

/** @param {string} path */
export function isStandardsPath(path) {
  if (typeof path !== 'string' || !path) return false;
  const parts = path.split('/');
  // Plain names only: no dot names, no "..", no spaces, quotes, backslashes or line breaks.
  if (parts.some((part) => !/^[A-Za-z0-9_][A-Za-z0-9._-]*(?![\s\S])/.test(part) || part === 'node_modules')) return false;
  if (SETTINGS_NAME.test(parts.at(-1)) || isAgentDocsPath(path)) return false;
  return STANDARDS_PATHS.some((rule) => rule.match(path));
}

/**
 * Pages that our tools and agents work from: never a mere card or document, in any folder. The AGENTS.md at the top is
 * not here: it holds the counts that a new page changes, and every route that can skip tests lets it through only where
 * `onlyInventoryChanged` says that nothing else differs.
 */
export const isAgentDocsPath = (p) => p !== 'AGENTS.md' && /^docs\/agent\/|(?:^|\/)(?:AGENTS|CLAUDE|GEMINI|SKILL)\.md$/i.test(p);

/** Whether two versions of AGENTS.md differ in nothing but the generated counts between the two markers. */
export function onlyInventoryChanged(before, after) {
  const rest = (text) => {
    const parts = String(text).split(/^(<!-- \/?AUTO-GENERATED:inventory\b.*-->)$/m);
    return parts.length === 5 && !parts[1].startsWith('<!-- /') && parts[3].startsWith('<!-- /') ? JSON.stringify(parts.toSpliced(2, 1)) : null;
  };
  return rest(before) !== null && rest(before) === rest(after);
}

/**
 * Parse --raw -z --no-renames --no-abbrev output (a rename is a delete plus an add, so both names are judged).
 * Plain 100644 files only. At least one standards path; cards and docs may ride along, but not the pages our tools and
 * agents work from. Any doubt is false.
 * `queueEntry`: the last entry of a merge group. It may hold standards paths and cards, and needs none of the former.
 * Of the documents only the top AGENTS.md passes, which the caller holds to new counts, as for the whole group.
 * `queueGroup`: a whole merge group. A group of backlog cards alone needs no standards path either; with anything
 * else beside the cards, it does.
 * `cardsOnly`: nothing but backlog cards passes. The last entry of a group that is cards alone is held to this.
 */
export function isStandardsOnlyRawDiff(raw, { queueEntry = false, queueGroup = false, cardsOnly = false } = {}) {
  if (typeof raw !== 'string' || !raw || Buffer.byteLength(raw, 'utf8') > SPEC_DIFF_MAX_BYTES || !raw.endsWith('\0')) return false;
  const fields = raw.slice(0, -1).split('\0');
  if (fields.length % 2 || fields.length > 1000) return false;
  const modes = { A: '000000 100644', M: '100644 100644', D: '100644 000000' };
  let hasStandards = false;
  let cardsAlone = true;
  for (let i = 0; i < fields.length; i += 2) {
    const header = /^:(\d{6} \d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) ([a-f0-9]{40}|[a-f0-9]{64}) ([AMD])(?![\s\S])/.exec(fields[i]);
    if (!header || header[2].length !== header[3].length || header[1] !== modes[header[4]]) return false;
    const path = fields[i + 1];
    if (isAgentDocsPath(path)) return false;
    // A deleted block or vector source can take coverage with it, and the coverage bar does not run in this tier.
    if (header[4] === 'D' && /^(?:blocks|conformance-vectors)\/.*\.tsx?$/.test(path)) return false;
    const standards = isStandardsPath(path);
    if (!standards && !isCardPath(path) && !(queueEntry ? path === 'AGENTS.md' : isDocsPath(path))) return false;
    hasStandards ||= standards;
    cardsAlone &&= isCardPath(path);
  }
  if (cardsOnly) return cardsAlone;
  return queueEntry || hasStandards || (queueGroup && cardsAlone);
}

/**
 * CI light path; local card-only gates retain their narrower classifier below.
 * `inventoryOnly`: the caller read both versions of the top AGENTS.md and only its generated counts differ.
 * @param {{event?: string, files?: string[], inventoryOnly?: boolean}} input
 * @returns {{light: boolean, reason: string}}
 */
export function classifyLight({ event, files, inventoryOnly = false } = {}) {
  if (event === 'merge_group') return classifyCardOnly({ event: 'pull_request', files });
  if (event !== 'pull_request') return { light: false, reason: `event "${event}" always runs the full suite` };
  if (!Array.isArray(files) || files.length === 0) return { light: false, reason: 'no changed-file list; running the full suite' };
  const outside = files.filter((f) => isAgentDocsPath(f) || (f === 'AGENTS.md' && inventoryOnly !== true)
    || (!isCardPath(f) && !isDocsPath(f)));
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
  const outside = files.filter((f) => isAgentDocsPath(f) || !isCardPath(f));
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

/**
 * The standards tier's basis for a merge group. The event's base_sha is the entry ahead in the queue, so a diff
 * from it shows only the last change. The group is judged as a WHOLE: everything between fresh main and its head.
 * Returns null on any doubt.
 * @param {{exec: (cmd: string, args: string[]) => string, base: string, head: string, baseRef?: string, freshMainSha?: string}} o
 */
export function resolveQueueGroupBase({ exec, base, head, baseRef, freshMainSha } = {}) {
  if (baseRef !== 'main' || typeof freshMainSha !== 'string' || !FULL_SHA.test(freshMainSha)) return null;
  try {
    const tip = exec('git', ['rev-parse', '--verify', '--end-of-options', `${FRESH_MAIN_REF}^{commit}`]).trim();
    if (tip.toLowerCase() !== freshMainSha.toLowerCase()) return null;
    const bases = exec('git', ['merge-base', '--all', '--end-of-options', tip, String(head)]).split('\n').map((l) => l.trim()).filter(Boolean);
    if (bases.length !== 1 || !FULL_SHA.test(bases[0])) return null;
    exec('git', ['merge-base', '--is-ancestor', '--end-of-options', bases[0], base]); // the event base sits on it
    return bases[0];
  } catch {
    return null;
  }
}

function main() {
  const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const i = a.indexOf('=');
    return i === -1 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)];
  }));
  let files = [];
  let inventoryOnly = false;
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
        // Every route judges the group as a whole. Without a trusted group base nothing is skipped.
        const group = resolveQueueGroupBase({ exec, base: flags.base, head, baseRef: flags['base-ref'], freshMainSha: flags['fresh-main-sha'] });
        resolved = { diffBase: group, basis: group ? 'merge-group-whole' : 'full-suite', note: group ? undefined : 'no trusted group base' };
      } else {
        resolved = resolveCardOnlyBase({ exec, base: flags.base, head, baseRef: flags['base-ref'],
          freshMainSha: flags['fresh-main-sha'] });
      }
      const { diffBase, basis, note } = resolved;
      process.stderr.write(`ci-card-only: diff basis ${basis} ${diffBase ?? '-'} (event base ${flags.base})${note ? ` — ${note}` : ''}\n`);
      if (diffBase === null) throw new Error(`no trusted diff basis: ${note}`);
      // --no-renames lists BOTH sides of a rename, so a move out of backlog/ is never hidden.
      const passes = [];
      const rawDiff = (from) => ['--raw', '-z', '--no-renames', '--no-abbrev', '--no-ext-diff', '--no-textconv', from, head, '--'];
      const strictPass = (tier, from, accepts, accepted) => ({ tier, from, accepts, accepted,
        rest: rawDiff(from), limits: { timeout: 5000, maxBuffer: SPEC_DIFF_MAX_BYTES } });
      if (flags['spec-tier'] === '1' && flags.event === 'pull_request') {
        passes.push(strictPass('spec', diffBase, isSpecOnlyRawDiff, 'spec-only regular additions/modifications'));
      }
      if (STANDARDS_TIER_ENABLED && flags['standards-tier'] === '1') {
        // Only ever from fresh main: an event base (stacked request, or no base ref) does not qualify.
        const from = flags.event === 'merge_group' || basis === 'fresh-main-merge-base' ? diffBase : null;
        // In the queue the last entry's own list must pass too: what it took back is not in the group's net diff.
        const pass = from && strictPass('standards', from, isStandardsOnlyRawDiff, 'standards side only');
        if (pass && flags.event === 'merge_group') pass.entry = rawDiff(flags.base);
        if (pass) passes.push(pass);
        else process.stderr.write('ci-card-only: no fresh-main basis for the standards tier\n');
      }
      // In the queue the last entry's own list is judged too: what it took back is not in the group's net diff.
      const lists = flags.event === 'merge_group' ? [diffBase, flags.base] : [diffBase];
      for (const from of lists) passes.push({ rest: ['--name-only', '--no-renames', '-z', from, head, '--'] });
      const agents = (rev) => exec('git', ['cat-file', 'blob', `${rev}:AGENTS.md`], { timeout: 20_000, maxBuffer: SPEC_DIFF_MAX_BYTES });
      const diff = (rest, limits) => exec('git', ['diff', ...rest], limits);
      for (const { tier, from, accepts, accepted, rest, limits, entry } of passes) {
        try {
          const output = diff(rest, limits);
          if (tier) {
            const countsOnly = (raw, since) => !raw.includes('\0AGENTS.md\0') || onlyInventoryChanged(agents(since), agents(head));
            const last = entry && diff(entry, limits);
            // A group that passes only as cards alone needs a last entry of cards alone.
            const lastRule = () => (accepts(output) ? { queueEntry: true } : { cardsOnly: true });
            if (accepts(output, { queueGroup: flags.event === 'merge_group' }) && countsOnly(output, from)
              && (!entry || (accepts(last, lastRule()) && countsOnly(last, flags.base)))) {
              process.stderr.write(`ci-card-only: ${accepted}\n`);
              process.stdout.write(`light=true\ntier=${tier}\n`);
              return;
            }
            process.stderr.write(`ci-card-only: strict ${tier} diff declined; using legacy classifier\n`);
          } else {
            const list = output.split('\0').filter(Boolean);
            // Each list on its own: an empty one must not hide behind the other.
            if (!list.length) throw new Error('empty changed-file list');
            files = files.concat(list);
            if (files.includes('AGENTS.md')) inventoryOnly = onlyInventoryChanged(agents(diffBase), agents(head));
          }
        } catch (e) {
          if (!tier) throw e;
          process.stderr.write(`ci-card-only: strict ${tier} diff failed (${String(e.message).split('\n')[0]}); using legacy classifier\n`);
        }
      }
    } catch (e) {
      files = []; // a list read only in part must not be judged
      process.stderr.write(`ci-card-only: ${String(e.message).split('\n')[0]}; full suite\n`);
    }
  }
  const { light, reason } = classifyLight({ event: flags.event, files, inventoryOnly });
  process.stderr.write(`ci-card-only: ${reason}\n`);
  process.stdout.write(`light=${light}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
