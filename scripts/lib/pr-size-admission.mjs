/** Shared size evidence and non-blocking PR admission. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVIEW_LABELS } from './review-labels.mjs';

import { OPEN_PR_MAX_NON_TEST_LINES, parseNumstat, measureEntries, isTestPath } from './pr-size-accounting.mjs';
import { loadPrSizeSettingsFile } from './pr-size-settings.mjs';
export { OPEN_PR_MAX_NON_TEST_LINES, measureNonTestLines } from './pr-size-accounting.mjs';
export const SIZE_OVER_CAP_LABEL = 'size:over-cap';
const SUMMARY_BYTES = 4096;
const SUMMARY_COUNT = 100;
// Require the absolute end of input for identities and paths at trust boundaries.
const FULL_SHA = /^[a-f0-9]{40}(?![\s\S])/;
// GitHub's PR-body limit, in characters (UTF-16 length is the conservative count).
const FORGE_BODY_CHARS = 65536;
const CARD_PATH = /^backlog\/([A-Za-z0-9]{1,64})-[a-z0-9-]{1,160}\.md(?![\s\S])/;

function commitSha(value) {
  if (typeof value !== 'string' || !FULL_SHA.test(value.trim())) throw new Error('unresolved commit identity');
  return value.trim();
}

function qualifiedRef(value) {
  // Ref syntax, never revision-expression syntax (including reflogs and peel operators).
  if (!value.startsWith('refs/') || /[\x00-\x20\x7f~^:?*\[\]\\]/.test(value)
    || value.includes('..') || value.includes('@{') || value.includes('//')
    || value.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) {
    throw new Error('invalid qualified ref');
  }
  return value;
}

function boundedText(value, budget = 512) {
  const text = typeof value === 'string' ? value : '';
  let out = '', bytes = 0;
  for (const letter of text) {
    const escaped = summaryText(letter), cost = Buffer.byteLength(escaped);
    if (bytes + cost > budget - 3) return out + '...';
    out += escaped;
    bytes += cost;
  }
  return out;
}

// Keep complete entries: scope is a comma-separated path list, so truncating it
// mid-path changes its meaning. Byte budgets also cover multibyte filenames.
function boundedEntries(entries, separator, budget = SUMMARY_BYTES) {
  const kept = [];
  let bytes = 0, omitted = 0;
  for (const entry of entries) {
    const cost = Buffer.byteLength(entry) + (kept.length ? Buffer.byteLength(separator) : 0);
    if (kept.length >= SUMMARY_COUNT || bytes + cost > budget) { omitted++; continue; }
    kept.push(entry);
    bytes += cost;
  }
  return { text: kept.join(separator), omitted };
}

function summaryText(text) {
  return text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[&<>"'`\\[\](){}*_$#!|~]/g, (character) => `&#${character.codePointAt(0)};`);
}

export function createGitReader(cwd, exec = execFileSync, env = process.env) {
  // A replacement character changes filename identity: an empty lookup for the
  // substituted path could otherwise be mistaken for proof that a blob is absent.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  return (args, options = {}) => {
    const output = exec('git', args, { cwd, env, encoding: null, maxBuffer: 64 * 1024 * 1024, ...options });
    return typeof output === 'string' ? output : decoder.decode(output);
  };
}

/** One deadline-bounded Git reader, shared by every bounded inspection in this file: each read gets
 * only the time left of the whole budget, so a slow sequence of reads cannot outlast it.
 */
function boundedGit(git, { deadline, now = () => performance.now(), timedOut, prefix = [], limits = {} }) {
  return (args, options = {}) => {
    const timeout = Math.ceil(deadline - now());
    if (timeout <= 0) throw new Error(timedOut);
    return git([...prefix, ...args], { ...options, timeout, ...limits });
  };
}

/** Read-only ancestry admission. Lane refs are local evidence, never proof of forge PR status.
 * A declared lane base excludes its published ancestry; squash landings require patch evidence, not a PR title alone.
 * `now` is injectable so the 15s inspection deadline can be tested with a fake clock.
 */
export function checkSiblingBase({ git, ref, sha, base = 'main', continues, now = () => performance.now() }) {
  const read = boundedGit(git, { deadline: now() + 15_000, now, timedOut: 'sibling history inspection timed out',
    limits: { maxBuffer: 8 * 1024 * 1024 } });
  const resolveCommit = value => commitSha(read(['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`]));
  const list = text => text === '' ? [] : text.trimEnd().split('\n');
  const commits = (...revs) => {
    const rows = list(read(['rev-list', '--max-count=2049', ...revs, '--']));
    if (rows.length > 2048) throw new Error('sibling history exceeds 2048 commits');
    return rows.map(commitSha);
  };
  try {
    const declared = typeof continues?.lane === 'string' && typeof continues?.sha === 'string' && /^lane\/[a-z0-9][a-z0-9._-]{0,99}$/.test(continues.lane)
      && !continues.lane.includes('..') && /^[0-9a-f]{40}$/.test(continues.sha) ? continues : null;
    const headRef = qualifiedRef(ref?.startsWith('refs/') ? ref : `refs/heads/${ref}`);
    const head = resolveCommit(sha || headRef);
    const main = resolveCommit('refs/remotes/origin/main');
    // The forge opens against the published parent, never an advanced local shadow.
    const parentRef = base.startsWith('lane/') ? qualifiedRef(`refs/remotes/origin/${base}`)
      : base.startsWith('origin/lane/') ? qualifiedRef(`refs/remotes/${base}`)
        : base.startsWith('refs/heads/lane/') ? qualifiedRef(base.replace('refs/heads/', 'refs/remotes/origin/'))
          : base.startsWith('refs/remotes/origin/lane/') ? qualifiedRef(base) : null;
    if (!parentRef && !['main', 'origin/main', 'refs/remotes/origin/main'].includes(base)) {
      throw new Error('unknown declared base; use main or an explicit lane parent');
    }
    const parent = parentRef ? resolveCommit(parentRef) : main;
    if (parentRef && read(['merge-base', head, parent]).trim() !== parent) throw new Error('declared parent is not contained in this head');
    const ownRows = list(read(['rev-list', '--max-count=2049', '--parents', head, `^${main}`, '--']));
    if (ownRows.length > 2048) throw new Error('sibling history exceeds 2048 commits');
    const history = ownRows.map(row => row.split(' ').map(commitSha));
    const ownCommits = history.map(([commit]) => commit);
    const ownSet = new Set(ownCommits);
    const roots = history.filter(([, ...parents]) => !parents.some(parent => ownSet.has(parent))).map(([commit]) => commit);
    if (ownCommits.length && !roots.length) throw new Error('unreadable own history roots');
    const carried = new Set(parentRef ? commits(head, `^${main}`, `^${parent}`) : ownCommits);
    // Ask Git for ancestry-related refs before inspecting ownership. Unrelated
    // lanes must not consume an evidence-count budget or require reflog reads.
    const laneRefs = filters => list(read(['for-each-ref', '--format=%(refname) %(objectname)',
      ...filters, 'refs/heads/lane/', 'refs/remotes/origin/lane/']));
    const rows = new Set(laneRefs([`--merged=${head}`, `--no-merged=${main}`]));
    for (const commit of roots) {
      for (const row of laneRefs([`--contains=${commit}`])) rows.add(row);
    }
    const tipsByRef = new Map([...rows].map(row => row.split(' ')));
    // Exit status 1 is the answer "no"; any other failure (bad object, timeout) is unreadable evidence.
    const isAncestor = (ancestor, descendant) => {
      try { read(['merge-base', '--is-ancestor', ancestor, descendant]); return true; }
      catch (error) { if (error?.status === 1) return false; throw error; }
    };
    const laneName = name => name.replace(/^refs\/(?:heads|remotes\/origin)\//, '');
    const ownLane = laneName(headRef).replace(/-v\d+$/, '');
    const candidates = [];
    for (const row of rows) {
      const match = /^(refs\/(?:heads|remotes\/origin)\/lane\/\S+) ([a-f0-9]{40})$/.exec(row);
      if (!match) throw new Error('unreadable lane ref');
      const [, name, tip] = match;
      const lane = laneName(name);
      if (lane.replace(/-v\d+$/, '') === ownLane) continue;
      // A sibling can advance through our head after we inherit its work. Include head-equal
      // shared ancestry too; the creation record below establishes ownership direction.
      const inheritedByUs = inherited => carried.has(inherited);
      // A lane may have advanced since this branch forked. Inspect the shared ancestry,
      // and judge only the inherited portion for squash equivalence below.
      const shared = list(read(['merge-base', '--all', head, tip])).map(commitSha);
      if (!shared.length) throw new Error('missing sibling ancestry');
      if (!shared.some(inheritedByUs)) continue;
      // Runner-verified continuation work exempts only this lane at this exact contained tip.
      if (declared && lane === declared.lane && tip === declared.sha && isAncestor(tip, head)) continue;
      // Shared ancestry alone has no ownership direction. A local creation record
      // bounds this lane's own first-parent work, excluding the history it inherited.
      // Missing/expired records cannot safely establish that direction.
      // A fetched remote-tracking ref's reflog holds fetch updates, never 'branch: Created from'.
      // Its creation record is the matching local lane's; with no local lane there is none, so it fails closed below.
      const creationRef = name.startsWith('refs/remotes/origin/') ? `refs/heads/${lane}` : name;
      if (creationRef !== name) {
        try { resolveCommit(creationRef); } catch { throw new Error(`missing lane creation evidence for ${lane}`); }
      }
      const history = list(read(['reflog', 'show', '--max-count=2049', '--format=%H%x00%gs', creationRef, '--']));
      if (history.length > 2048) throw new Error('lane creation evidence exceeds 2048 reflog entries');
      const creation = /^([a-f0-9]{40})\0branch: Created from (.+)$/.exec(history.at(-1) || '');
      if (!creation) throw new Error(`missing lane creation evidence for ${lane}`);
      // A recreated or diverged lane (or a local lane unrelated to this fetched tip) has a record that
      // does not belong to this tip's history; using it would draw the ownership boundary in the wrong place.
      try { read(['merge-base', '--is-ancestor', creation[1], tip]); }
      catch { throw new Error(`lane creation record for ${lane} is not in the history of ${name}`); }
      const ownHistory = new Set(commits('--first-parent', tip, `^${creation[1]}`, `^${main}`, `^${parent}`));
      if (![...ownHistory].some(commit => carried.has(commit))) {
        // Checking out a fetched lane records its already-authored tip as local creation.
        // That snapshot cannot prove its carried ancestry belongs to somebody else.
        // Check the published history too: creation via a SHA has no remote name in its reflog.
        const publishedTip = tipsByRef.get(`refs/remotes/origin/${lane}`);
        const fetchedCreation = /^(?:refs\/remotes\/)?origin\/lane\//.test(creation[2]);
        if ((fetchedCreation || (publishedTip && isAncestor(creation[1], commitSha(publishedTip))))
          && shared.some(inherited => inheritedByUs(inherited) && isAncestor(inherited, creation[1]))) {
          throw new Error(`published lane creation does not establish ownership for ${lane}`);
        }
        continue;
      }
      for (const inherited of shared) {
        if (inheritedByUs(inherited)) candidates.push({ lane, tip: inherited });
      }
    }
    if (!candidates.length) return { ok: true };
    const fork = commitSha(read(['merge-base', head, main]));
    const landed = commits(main, `^${fork}`);
    const patchId = patch => {
      if (!patch) return null;
      // Whitespace can change strings or indentation: landed evidence must preserve it.
      const output = read(['patch-id', '--verbatim'], { input: patch }).trim();
      if (!/^[a-f0-9]{40} [a-f0-9]{40}$/.test(output)) throw new Error('unreadable patch identity');
      return output.split(' ')[0];
    };
    const patch = (from, to) => patchId(read(['diff', '--no-ext-diff', '--no-textconv', '--binary', from, to, '--']));
    const landedPatches = new Set(landed.map(commit => patch(`${commit}^`, commit)).filter(Boolean));
    // A range has landed when its whole patch landed (squash) or every commit's patch landed (rebase-merge).
    const rangeLanded = (range, start, tip) => {
      if (!range.length) return false;
      const combined = patch(start, tip);
      if (combined && landedPatches.has(combined)) return true;
      return range.every(commit => {
        const id = patch(`${commit}^`, commit);
        return id && landedPatches.has(id);
      });
    };
    const siblings = [];
    const unique = [...new Map(candidates.map(candidate => [`${candidate.lane}\0${candidate.tip}`, candidate])).values()];
    for (const { lane, tip } of unique) {
      // The sibling's whole history first: a lane whose PR carried its parent's commits lands them together.
      if (rangeLanded(commits(tip, `^${main}`), commitSha(read(['merge-base', tip, main])), tip)) continue;
      // Otherwise judge only the lane's own commits, with its carried PARENTS' history set aside:
      // a stack of PRs that each landed separately must not be refused for the parent's unmatched commits.
      // The parents are judged in their own turn, so excluding them here never clears them. Only ancestors
      // are set aside: a descendant or an unrelated sibling contains commits this lane owns.
      const parents = unique.filter(other => other.tip !== tip && isAncestor(other.tip, tip));
      // An explicitly declared parent is set aside the same way: its commits never belong to this sibling's own range.
      const own = commits('--topo-order', tip, `^${main}`, ...(parentRef ? [`^${parent}`] : []), ...parents.map(other => `^${other.tip}`));
      if (rangeLanded(own, `${own.at(-1)}^`, tip)) continue;
      siblings.push(lane);
    }
    return siblings.length ? { ok: false, reason: 'sibling-base', detail: `Unmerged sibling lanes carried by this branch: ${[...new Set(siblings)].sort().join(', ')}` } : { ok: true };
  } catch (error) {
    return { ok: false, reason: 'sibling-base-unknown', detail: `Cannot establish sibling history: ${error.message}` };
  }
}

/** Attributes can override --text. Recover binary rows from immutable blobs, counting the
 * whole old and new files conservatively. Only a successful tree read proves a missing side.
 */
function countBinaryDiffRows(text, { git, topLevel, base, sha }) {
  if (!text.includes('-\t-\t')) return text;
  if (!text.endsWith('\0')) throw new Error('unterminated numstat record');
  const rows = text.slice(0, -1).split('\0');
  let mergeBase;
  // Bound the entire fallback, including every tree/blob read, rather than each file alone.
  const read = boundedGit(git, { deadline: performance.now() + 60_000, timedOut: 'binary size read timed out',
    prefix: ['--literal-pathspecs', '-C', topLevel] });
  const lines = (revision, path) => {
    const entry = read(['ls-tree', '-z', '--full-tree', revision, '--', path]);
    if (entry === '') return 0;
    const match = /^\d+ blob ([a-f0-9]{40})\t([\s\S]*)\0$/.exec(entry);
    if (!match || match[2] !== path) throw new Error('unreadable diff blob');
    // Blob contents are arbitrary bytes, not filename metadata. Latin-1 preserves
    // one character per byte so newline counting never needs lossy UTF-8 decoding.
    const blob = read(['cat-file', 'blob', match[1]], { encoding: 'latin1' });
    let count = blob.length && !blob.endsWith('\n') ? 1 : 0;
    for (let i = 0; i < blob.length; i++) if (blob[i] === '\n') count++;
    return count;
  };
  for (let i = 0; i < rows.length; i++) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(rows[i]);
    if (!match) throw new Error('unreadable numstat line');
    const rowIndex = i;
    const source = match[3] || rows[++i];
    const destination = match[3] || rows[++i];
    if (!source || !destination) throw new Error('incomplete numstat path');
    if (match[1] !== '-' || match[2] !== '-') continue;
    mergeBase ??= commitSha(read(['merge-base', base, sha]));
    if (!mergeBase) throw new Error('missing diff merge base');
    rows[rowIndex] = `${lines(sha, destination)}\t${lines(mergeBase, source)}\t${match[3]}`;
  }
  return rows.join('\0') + '\0';
}

/** Local Git size evidence, separately constructible with a temp cwd or injected git/exec.
 * Tests can opt into the production reader without enabling credential resolution or the GitHub advisory.
 */
export function createPrDiffStatReader({ cwd = process.cwd(), env = process.env, exec = execFileSync, git = createGitReader(cwd, exec, env) } = {}) {
  return ({ base, sha }) => {
    if (typeof base !== 'string' || typeof sha !== 'string') throw new Error('invalid diff ref');
    const headRef = FULL_SHA.test(sha) || sha === 'HEAD' ? sha
      : qualifiedRef(sha.startsWith('refs/') ? sha : `refs/heads/${sha}`);
    const resolvedSha = commitSha(git(['rev-parse', '--verify', '--end-of-options', `${headRef}^{commit}`]));
    let baseRef;
    if (base.startsWith('refs/')) {
      if (!base.startsWith('refs/remotes/')) throw new Error('base must be a remote-tracking ref');
      baseRef = qualifiedRef(base);
    }
    else if (base.startsWith('origin/')) baseRef = qualifiedRef(`refs/remotes/${base}`);
    else {
      const remote = base.includes('/') ? git(['remote'], { timeout: 60_000 }).split('\n')
        .find((name) => name && base.startsWith(`${name}/`)) : null;
      baseRef = qualifiedRef(`refs/remotes/${remote ? base : `origin/${base}`}`);
    }
    // Resolve the real remote-tracking base exactly once. Never fall back to a local shadow.
    const baseSha = commitSha(git(['rev-parse', '--verify', '--end-of-options', `${baseRef}^{commit}`]));
    // Remove Git's record terminator only; trailing whitespace can belong to the
    // directory name, and trimming it could select a different repository.
    const topLevel = git(['rev-parse', '--show-toplevel']).replace(/\n$/, '');
    const text = git(['-C', topLevel, '-c', 'core.attributesFile=', 'diff', '--no-relative', '--text', '--numstat', '-z', '--find-renames', '--no-ext-diff', '--no-textconv', `${baseSha}...${resolvedSha}`, '--'], { timeout: 60_000 });
    return {
      text: countBinaryDiffRows(text, { git, topLevel, base: baseSha, sha: resolvedSha }),
      sha: resolvedSha, baseSha,
    };
  };
}

export function planSizeAdmission(result) {
  if (!result || result instanceof Error || !Number.isSafeInteger(result.lines) || result.lines < 0 || typeof result.exempt !== 'boolean') {
    return { status: 'unknown', lines: null };
  }
  return { ...result, status: result.exempt || result.lines <= OPEN_PR_MAX_NON_TEST_LINES ? 'ok' : 'over' };
}

function groupFiles(entries) {
  const groups = new Map(), files = new Set();
  for (const { paths, changed } of entries) {
    if (paths.every(isTestPath)) continue;
    const path = [...paths].reverse().find((path) => !isTestPath(path));
    const group = path.split('/').slice(0, 2).join('/');
    groups.set(group, (groups.get(group) || 0) + changed);
    for (const path of paths.filter((path) => !isTestPath(path))) files.add(path);
  }
  return { groups, files };
}

function summarizeGroups(groups) {
  const groupSummary = boundedEntries([...groups].map(([group, lines]) => `we:${summaryText(group)}: ${lines}`), '; ');
  const groupLine = `File groups: ${groups.size ? groupSummary.text : 'unavailable (size unknown)'}`
    + (groupSummary.omitted ? `; and ${groupSummary.omitted} more (${groupSummary.omitted} group${groupSummary.omitted === 1 ? '' : 's'} omitted; summary budget)` : '');
  return { groupSummary, groupLine };
}

/** Pure post-open accounting: callers supply resolved settings, or measureEntries
 * uses its built-in defaults. No policy reads, labels, events or closing effects run here.
 */
export function planSizeGrowth(input) {
  try {
    const { numstatText, settings } = input;
    const entries = parseNumstat(numstatText);
    const plan = planSizeAdmission(measureEntries(entries, settings));
    if (plan.status === 'unknown') throw new Error('invalid size measurement');
    if (plan.status === 'ok') return { status: 'ok', lines: plan.lines };
    const { groups, files } = groupFiles(entries);
    const sortedGroups = new Map([...groups].sort((a, b) => b[1] - a[1]));
    const { groupSummary, groupLine } = summarizeGroups(sortedGroups);
    return { status: 'over-cap', lines: plan.lines, label: SIZE_OVER_CAP_LABEL, event: 'pr-size-over-cap',
      splitPlan: { groups: [...sortedGroups].map(([group, lines]) => ({ group, lines })), files: [...files],
        text: groupLine + (groupSummary.omitted
          ? ' Human review of the full diff is required; bounded summaries are incomplete.' : '') },
      autoClose: false };
  } catch {
    return { status: 'unknown', lines: null, label: SIZE_OVER_CAP_LABEL, event: 'pr-size-unmeasurable',
      splitPlan: null, autoClose: false,
      reason: 'Size could not be measured; human review of the full diff is required.' };
  }
}

/** Only a crossing from ok needs a new escalation event. */
export function planGrowthTransition({ before, after }) {
  if (after.status === 'ok') return { flag: false };
  if (before.status === 'ok') return { flag: true, crossed: true };
  return { flag: true, crossed: false, reemit: false };
}

// The filing program is this checkout's own; the target lane is only the data it works on.
const FILE_ITEM_CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'operations', 'run.mjs');

// Card numbers are shared, so only a lane of the repository that owns them files one, into its own folder.
async function filingRoot(cwd) {
  const { checkedFilingRoot } = await import('../operations/file-item-io.mjs');
  return checkedFilingRoot(realpathSync.native(cwd));
}

async function fileSplitItem(fields, cwd, env) {
  const lane = await filingRoot(cwd);
  const output = execFileSync(process.execPath, [FILE_ITEM_CLI, 'file-item', ...Object.entries(fields).map(([key, value]) => `--${key}=${value}`), '--json'], {
    cwd: lane, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    // The cards belong to the target lane, so a direct pr-land caller does not file beside itself.
    env: { ...env, WE_FILE_ITEM_ROOT: lane },
  });
  const filed = JSON.parse(output);
  const card = filed?.verdict;
  const path = typeof card?.rel === 'string' ? CARD_PATH.exec(card.rel) : null;
  const key = /^size-split-key:([a-f0-9]{64})\. /.exec(fields.digest)?.[1];
  // CLI output is untrusted. Confirm its safe identity/path against the card store
  // before passing it to the publisher or reporting a filed card in the PR.
  if (!key || !path || path[1] !== splitCardId(card?.num || card?.id)
    || !hasCardKey(readFileSync(join(cwd, card.rel), 'utf8'), key)) {
    throw new Error('file-item did not store this split-card identity');
  }
  return filed;
}

async function publishLocalSplitCard(card, request, cwd, env) {
  if (typeof card?.rel !== 'string' || !CARD_PATH.test(card.rel)) {
    throw new Error('split card has no publishable backlog path');
  }
  const git = createGitReader(cwd, execFileSync, env);
  // A card already in the canonical remote base needs no second publication.
  try {
    const entry = git(['ls-tree', '-z', '--full-tree', commitSha(request.baseSha), '--', card.rel], { timeout: 5000 });
    const blob = /^100644 blob [a-f0-9]{40,64}\t([^\0]+)\0$/.exec(entry);
    if (blob?.[1] === card.rel) return { batched: true };
  } catch { /* the batch coordinator still checks its own publication evidence */ }
  const [{ fileIntoBatch, freshMainBase }, { originSlugOf }] = await Promise.all([
    import('../operations/card-batch-file.mjs'), import('../conveyor/infra-blocked.mjs'),
  ]);
  const repo = request.repo || originSlugOf(cwd, { env });
  if (!repo) throw new Error('split-card publication repository is unknown');
  // The shared coordinator commits and pushes before returning batched:true. It
  // owns concurrency, retry dedupe and the later card-only PR/seal, without
  // changing the verified source SHA published by pr-land.
  return fileIntoBatch({ laneDir: cwd, cardPath: card.rel, actor: 'mechanical',
    idemKey: `size-split:${request.key}`,
    source: { repo, pr: request.pr ?? null, head: request.sha, note: `Split oversized PR ${boundedText(request.ref)}` },
  }, {
    // The coordinator owns a separate repository. Only its source-lane base
    // reader uses the caller's checked environment (including repository pins).
    mainBase: (laneDir) => freshMainBase(laneDir, {
      run: (dir, args) => createGitReader(dir, execFileSync, env)(
        args[0] === 'fetch' ? ['fetch', '--no-recurse-submodules', ...args.slice(1)] : args,
        { timeout: 120_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim(),
    }),
  });
}

function hasCardKey(text, key) {
  return text.split('\n').some((line) => line.startsWith(`size-split-key:${key}. `));
}

// A durable local lookup also covers a failed forge create before its body was published.
function lookupLocalSplitCard({ key }, cwd) {
  if (!key) return null;
  const directory = join(cwd, 'backlog');
  const matches = [];
  for (const name of readdirSync(directory).filter((name) => CARD_PATH.test(`backlog/${name}`))) {
    const text = readFileSync(join(directory, name), 'utf8');
    // The trusted identity is a separate digest prefix, never a branch or a body receipt.
    if (hasCardKey(text, key)) matches.push({ id: name.split('-')[0], rel: `backlog/${name}` });
  }
  if (matches.length > 1) throw new Error('ambiguous split-card identity');
  return matches[0] || null;
}

const SIZE_BEGIN = '<!-- pr-size:begin -->';
const SIZE_END = '<!-- pr-size:end -->';
const SIZE_CATCH_FALLBACK = '## Size\n\nSize unknown: extra reviewers requested (review:pending); human review of the full diff is required. Split-card filing could not be confirmed.';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Replace one unambiguous, line-delimited display section, preserving all other
 * bytes (including CRLF). Editable markers never supply card/publication evidence.
 * Only an exact plain begin/end pair is replaceable, regardless of its inner text.
 * Malformed, partial, nested or duplicate markers retain the entire original body;
 * a fresh section is appended. No machine-local state is needed (R126, R115).
 */
export function replaceOwnedSection(body, sectionText) {
  const section = `${SIZE_BEGIN}\n${sectionText}\n${SIZE_END}`;
  // A malformed body stays malformed after appending. An identical appended
  // section makes retries a no-op without authorizing deletion of any old text.
  if (body === section || body.endsWith(`\n\n${section}`)) return body;
  const markers = [...body.matchAll(/<!-- pr-size:(begin|end)\b[^\r\n]*?-->/g)];
  // Partial comments and other marker-like text also make deletion ambiguous.
  const markerLikeCount = [...body.matchAll(/pr-size:/g)].length;
  const ownLine = (match) => {
    const end = match.index + match[0].length;
    return (match.index === 0 || body[match.index - 1] === '\n')
      && (end === body.length || body[end] === '\n' || body.slice(end, end + 2) === '\r\n');
  };
  if (markerLikeCount === 2 && markers.length === 2 && markers[0][0] === SIZE_BEGIN && markers[1][0] === SIZE_END
    && markers.every(ownLine)) {
    return body.slice(0, markers[0].index) + section
      + body.slice(markers[1].index + markers[1][0].length);
  }
  return body + (body ? '\n\n' : '') + section;
}

function splitCardId(value) {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^[A-Za-z0-9]{1,64}(?![\s\S])/.test(id) ? id : null;
}

export function createSizeAdmissionRunner({ cwd = process.cwd(), env = process.env, loadSizeSettings = loadPrSizeSettingsFile, diffStat = createPrDiffStatReader({ cwd, env }),
  fileItem = (fields) => fileSplitItem(fields, cwd, env), lookupSplitCard = (request) => lookupLocalSplitCard(request, cwd),
  publishSplitCard = (card, request) => publishLocalSplitCard(card, request, cwd, env),
} = {}) {
  const run = async (input) => {
    const request = input && typeof input === 'object' ? input : {};
    const { ref = '', base = 'main', sha = 'HEAD' } = request;
    const body = typeof request.body === 'string' ? request.body : '';
    let entries, pinnedSha, baseSha, plan;
    try {
      const evidence = await diffStat({ base, sha });
      const text = typeof evidence === 'string' ? evidence : evidence.text;
      pinnedSha = typeof evidence === 'string' ? undefined : evidence.sha;
      baseSha = typeof evidence === 'string' ? undefined : evidence.baseSha;
      if (FULL_SHA.test(sha) && pinnedSha !== sha) {
        pinnedSha = sha;
        throw new Error('stale size request');
      }
      entries = parseNumstat(text);
      plan = planSizeAdmission(measureEntries(entries, loadSizeSettings(undefined, { env })));
    } catch (error) { plan = planSizeAdmission(error); }
    const result = { ...plan, body, reviewLabel: null, ...(pinnedSha ? { sha: pinnedSha } : {}) };
    if (plan.status === 'ok') return result;
    result.reviewLabel = REVIEW_LABELS.pending;

    let repo = request.repo;
    if (!repo) {
      try { repo = (await import('../conveyor/infra-blocked.mjs')).originSlugOf(cwd, { env }); } catch { /* no reusable identity */ }
    }
    const head = FULL_SHA.test(sha) ? sha : pinnedSha;
    // A missing identity must not reuse another request's card. Repository/head stays
    // stable when the forge assigns a PR number after the initial admission.
    const key = typeof repo === 'string' && repo && FULL_SHA.test(head)
      && (request.pr == null || (Number.isSafeInteger(request.pr) && request.pr > 0))
      ? createHash('sha256').update(JSON.stringify([repo, head])).digest('hex') : null;
    // Deterministic display identity even without pinned evidence; it does not
    // make an unresolved head eligible for trusted card lookup.
    const markerKey = key || sha256(JSON.stringify([repo, request.pr ?? ref, sha, base]));
    const filingRequest = { ...request, repo, sha: head, baseSha, key: markerKey };
    const { groups, files } = groupFiles(plan.status === 'over' ? entries : []);
    const { groupSummary, groupLine } = summarizeGroups(groups);
    // file-item's legacy comma-list API cannot represent commas. Its YAML writer
    // supplies the surrounding double quotes: JSON-escape their CONTENTS here.
    // Escape before budgeting so controls/quotes cannot expand past the argument cap.
    const scopePaths = [...files].filter((path) => !path.includes(','));
    const scopeSummary = boundedEntries(scopePaths.map((path) => JSON.stringify(`we:${path}`).slice(1, -1)
      .replace(/[\u0085\u2028\u2029]|\s+$/g, (text) => [...text].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''))), ',');
    const scopeOmitted = scopeSummary.omitted + files.size - scopePaths.length;
    const fallback = plan.status === 'unknown' || groupSummary.omitted || scopeOmitted
      ? ' Human review of the full diff is required; bounded summaries are incomplete.' : '';
    let cardId = null, cardPublished = false, cardNote;
    try {
      let card;
      // Only the trusted store can answer whether this repository/head has a card.
      // Editable body text is used below solely to replace a displayed note.
      try { card = await lookupSplitCard({ ...filingRequest, key }); } catch { /* ambiguity files a new card */ }
      if (!splitCardId(card?.num || card?.id) || card?.outcome === 'refused') {
        const subject = Number.isSafeInteger(request.pr) && request.pr > 0 ? `#${request.pr}` : boundedText(ref);
        const filed = await fileItem({ title: `Split PR ${subject} into focused changes`, kind: 'story', size: 3,
          digest: `size-split-key:${markerKey}. Plan follow-up splits for PR ${subject}. ${groupLine}`
            + (scopeOmitted ? `; and ${scopeOmitted} more (${scopeOmitted} scope path${scopeOmitted === 1 ? '' : 's'} omitted; scope budget or unrepresentable delimiter)` : '') + fallback,
          scope: scopeSummary.text });
        card = filed?.verdict;
      }
      cardId = card?.outcome !== 'refused' ? splitCardId(card?.num || card?.id) : null;
      if (!cardId) throw new Error('file-item returned no safe card identity');
      const publication = await publishSplitCard(card, filingRequest);
      if (publication?.batched !== true) throw new Error('split-card publication was not confirmed');
      if (publication.deduped) {
        cardId = splitCardId(publication.member?.cardId);
        if (!cardId) throw new Error('published split-card identity was not confirmed');
      }
      cardPublished = true;
      cardNote = `split card ${cardId} filed`
        + (typeof publication.batchRef === 'string' && /^lane\/[A-Za-z0-9-]{1,100}(?![\s\S])/.test(publication.batchRef)
          ? ` via ${publication.batchRef}` : '');
    } catch {
      cardId = null;
      cardNote = 'split card not filed (file-item failed)';
    }
    const dataNote = plan.dataLines > 0 ? ` ${plan.dataLines} data lines (not counted).` : '';
    const note = plan.status === 'over'
      ? `${plan.lines} non-test lines (> ${OPEN_PR_MAX_NON_TEST_LINES}): ${cardNote}; extra reviewers requested via the size escalation (review:pending)${dataNote}`
      : `size unknown: extra reviewers requested via the size escalation (review:pending); ${cardNote}`;
    const noted = replaceOwnedSection(body, `## Size\n\n${note}\n${groupLine}${fallback}\n`
      + (cardPublished ? `<!-- size-published:${markerKey} -->\n` : '')
      + `<!-- size-admission:${markerKey} -->`);
    // Never truncate or escape author text to fit the forge. The review label
    // still escalates when there is no room for the owned note.
    if (noted.length <= FORGE_BODY_CHARS) result.body = noted;
    return result;
  };
  // No malformed input or IO failure may block opening the PR or silence review escalation.
  return async (request) => {
    let body = '';
    try { if (typeof request?.body === 'string') body = request.body; } catch { /* unreadable body */ }
    try { return await run(request); }
    catch {
      // Use the safely captured body; a throwing getter must not break this fallback.
      const noted = replaceOwnedSection(body, SIZE_CATCH_FALLBACK);
      return { status: 'unknown', lines: null, reviewLabel: REVIEW_LABELS.pending,
        body: noted.length <= FORGE_BODY_CHARS ? noted : body };
    }
  };
}
