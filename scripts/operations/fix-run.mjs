#!/usr/bin/env node
import { deriveAgyFixAdmission } from '../lib/agy-fix-admission.mjs';
import { ghRepoSlug, repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { renderNoPromptCommandRules, assertBriefTaskContent } from '../lib/no-prompt-command-rules.mjs';
import { readCiJobLog } from '../lib/gh-ci-log.mjs';
import { stripVTControlCharacters } from 'node:util';
import { boundedCiLogTail } from '../lib/ci-log-evidence.mjs';
import { buildStandDownComment } from '../conveyor/stand-down.mjs';
import { buildFixEndComment, buildNoCodeOwedStandDown, FIX_END_MARKER } from '../conveyor/fix-procedure.mjs';
import { isTrustedMarkerAuthor, isOperatorAuthored } from '../lib/marker-authorship.mjs';
import { buildAdvisoryFixComment, buildOvertakenRepairComment, advisoryNoteKey, legacyAdvisoryNoteKey, countCompletedAdvisoryEpisodes,isLatestAdvisoryFindingAddressed, ADVISORY_FIX_COMMENT_MARKER } from '../conveyor/advisory-fix-mark.mjs';
import { latestAdvisory, trustedAdvisoryComments, ADVISORY_OUTCOMES } from '../lib/advisory-labels.mjs';
import { noCodeOwedAuthorization, rearmWindow } from '../conveyor/rearm-review.mjs';
import { createGhProvider } from '../lib/review-label-provider.mjs';
import { readGh } from '../lib/proc-read.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { repeatedFindingPlan, applyScopeReset, resolveFixSafety } from '../conveyor/repeated-finding-reset.mjs';
/**
 * @file scripts/operations/fix-run.mjs
 * @description Card 87 follow-up — ONE BORROWED FIX, IN ITS OWN PROCESS, ON A NON-CLAUDE EXECUTOR. The per-dispatch
 * entry point `dispatch-providers/fix.mjs#fixDetachedProvider` spawns detached when a fix borrows a builder slot
 * (`scripts/lib/fix-slot-borrow.mjs`) and the borrowed executor is not Claude.
 *
 *   node scripts/operations/fix-run.mjs --pr=7 --session=fix-7 --ref=lane/7-x --prompt-file=/tmp/.../fix-7.md \
 *     --provider=codex [--repo=owner/repo] [--lane-repo=<checkout>] [--scope=we:a.mjs] [--num=7]
 *
 * SAME CLAIM, BRIEF AND REVIEW as a Claude fix; ONLY THE LAUNCHER AND EXECUTOR DIFFER:
 *   - claim:  already taken by `reconcile-fix-dispatch.mjs#dispatchFix` (carries `borrowed`); this process never takes one.
 *   - brief:  the exact filled `fix-agent-brief.md` prompt `dispatchFix` built, handed over as `--prompt-file`.
 *   - review: after the agent exits, a push of new commits is followed by `rearm-review.mjs` — the same hand-back
 *             the brief's step 7 makes — so an independent re-review is owed; nothing here ever clears a gate.
 *
 * WHY THE LAUNCHER (not the agent) PUSHES. Codex runs in the same no-network `:workspace` sandbox as a build
 * (`codex-delivery-provider.mjs`, UNKNOWN 3): it cannot `gh`, `lane-pool` or `git push`. So this launcher owns every
 * step that needs the network or the lane pool — acquire the lane at the PR's head ref, push, re-arm, release — and
 * the agent only edits files in the lane. A preamble on the brief says so. Antigravity runs Gemini in the existing lane; the launcher owns commits and pushes.
 */
import { fixPushGate } from '../lib/review-timing.mjs';
import { resolveTimingPolicy } from '../lib/review-timing-settings.mjs';
import { readReviewChecks } from '../lib/review-ci-gate-io.mjs';
import { getRequiredStatusChecks } from '../lib/required-status-checks.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { markFixPushAwaitingCi } from '../conveyor/fix-push-ci.mjs';
import { execFileSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import { mkdirSync, mkdtempSync, rmSync, existsSync, readFileSync, realpathSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, hostname } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { REPO_ROOT } from './detached-dispatch.mjs';
// Imported FROM the leaf, never the other way round (see `fix.mjs#FIX_RUN_EXECUTORS`): this file's top-level `await`
// below deadlocks if `dispatch-providers/fix.mjs` imports it back.
import { FIX_RUN_EXECUTORS } from './dispatch-providers/fix.mjs';
import { PR_BASE_MERGE_TARGET, recordBorrowOutcome, recordRoutedOutcome, consecutiveUnproductiveOnHead, ROUTED_CODEX_MAX_UNPRODUCTIVE } from '../lib/fix-slot-borrow.mjs';
import { appendFixLoopRow, isInfraFixRunOutcome, FIX_RUN_OUTCOME } from '../conveyor/fix-loop-ledger.mjs';
import { learningCauseFor } from '../conveyor/fix-learning-cause.mjs';
import { collapseRollupToLatestPerName, isFailedCheckRow } from '../lib/rollup-collapse.mjs';
import { riskyLaneConfig, LANE_CONFIG_LIST_ARGS, laneGitConfigArgs, laneGitHardeningEnv, nestedRepositoryState } from '../lib/lane-git-hardening.mjs';
import { LEASE_FILENAME, renewedLease } from '../lib/lane-lease.mjs';
import { cascadePolicy } from '../lib/policy-cascade.mjs';
import { openOperatorSendBacks, isFixEvidence } from '../lib/operator-send-backs.mjs';
import { isKnownMachineBody } from '../lib/accept-carry-forward.mjs';
import { REARM_COMMENT_MARKER } from '../conveyor/rearm-round-count.mjs';
import { buildFixEvidenceComment, sendBackItems, renderRequiredCitations } from '../lib/fix-evidence-post.mjs';
import { fenceUntrusted, FENCED_DATA_RULE } from '../lib/mandate-fence.mjs';
import { resolveCoordinationRoot } from './coordination-root.mjs';

// LAZY on purpose: `deliver-item-wrapper.mjs` reaches `dispatch-providers/fix.mjs` (which imports this file) through
// `dispatch-lane-io.mjs` -> `dispatch-provider-registry.mjs`, so a static import here is a cycle that makes the
// wrapper load before its own mocked/initialised dependencies are bound.
const resolveDeliveryAgentProvider = async (name) => (await import('./deliver-item-wrapper.mjs')).resolveDeliveryAgentProvider(name);

// LAZY for the same cycle reason: `fix-dispatch-claim.mjs` reaches `dispatch-lane-io.mjs`.
// LAZY too: the complete (paginated) comment reader — a plain `--json comments` read truncates a long thread.
const readAllComments = async (pr, o) => (await import('../conveyor/pr-comments-complete.mjs')).readCompletePrComments(pr, o);
const releaseBorrowedClaim = async (o) => (await import('../conveyor/fix-dispatch-claim.mjs')).releaseSessionFixDispatchClaims({ ...o, runnerPid: process.pid, host: hostname() });

export { FIX_RUN_EXECUTORS };

/** Defense in depth: even though Codex protects `.git`, the push runs OUTSIDE its sandbox with our
 *  credentials. The code-running keys are pinned inert through the shared `lane-git-hardening` helper (env form, so
 *  the pins also hold for anything git itself spawns). */
export const HARDENED_GIT_ARGS = Object.freeze(laneGitConfigArgs());

export { riskyLaneConfig } from '../lib/lane-git-hardening.mjs';

const PENDING_REARM_MAX_AGE_MS = 7 * 24 * 3_600_000;
const DROPPED_DEBT_HEADING = '⚠️ repair hand-back dropped';
const ESCALATION_HEADING = '**fix-run: codex repair unproductive on ';
const pendingRearmDir = () => join(homedir(), '.claude', 'conveyor', 'fix-run-pending');
const pendingKey = (repo, pr) => `${String(repo ?? 'we').replace(/[^\w.-]/g, '_')}-${String(pr).replace(/[^\w.-]/g, '_')}.json`;

/**
 * A pushed repair or published no-change evidence can still owe a re-arm. Record the debt before the external
 * effect so retries can finish the hand-back. Evidence markers require a fresh closed-send-back check on recovery;
 * legacy markers without a kind retain push recovery. Default = a file under `~/.claude/conveyor`.
 */
export const defaultPendingRearm = (dir = pendingRearmDir()) => ({
  read(repo, pr, now = Date.now()) {
    try {
      const v = JSON.parse(readFileSync(join(dir, pendingKey(repo, pr)), 'utf8'));
      return v && typeof v.sha === 'string' && now - Number(v.at) < PENDING_REARM_MAX_AGE_MS ? v : null;
    } catch { return null; }
  },
  // A record past its lifetime: no longer a debt, kept until the request has been told it was dropped.
  expired(repo, pr, now = Date.now()) {
    try {
      const v = JSON.parse(readFileSync(join(dir, pendingKey(repo, pr)), 'utf8'));
      return v && typeof v.sha === 'string' && !(now - Number(v.at) < PENDING_REARM_MAX_AGE_MS) ? v : null;
    } catch { return null; }
  },
  write(repo, pr, sha, now = Date.now(), kind = 'push', facts = {}) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, pendingKey(repo, pr)), JSON.stringify({ sha, at: now, kind, ...facts }), { mode: 0o600 });
  },
  clear(repo, pr) { try { unlinkSync(join(dir, pendingKey(repo, pr))); } catch { /* already gone */ } },
});

/** Best-effort removal of the one-shot brief file (and its private directory) once the launcher has read it. */
export function removePromptFile(file) {
  try { unlinkSync(file); } catch { return; }
  const dir = dirname(file);
  if (basename(dir).startsWith('we-fix-borrow-')) { try { rmdirSync(dir); } catch { /* not empty / gone */ } }
}

const REQUIRED_FLAGS = Object.freeze(['session', 'pr', 'ref', 'prompt-file']);

/** PURE. Parse launch flags, including repair kind for card 5947 (live #5045, 2026-10-13); refuse invalid flags by name. */
export function parseFixRunArgv(argv = []) {
  const flags = {};
  for (const a of Array.isArray(argv) ? argv : []) {
    if (typeof a !== 'string' || !a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = 'true';
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  }
  const missing = REQUIRED_FLAGS.filter((n) => !String(flags[n] ?? '').trim());
  if (missing.length) {
    throw new TypeError(`fix-run: missing required flag(s) ${missing.map((m) => `--${m}=`).join(', ')}`);
  }
  const opt = (k) => (String(flags[k] ?? '').trim() || null);
  const repairKind = flags['repair-kind'] === undefined ? 'fix' : String(flags['repair-kind']).trim();
  if (!['fix', 'ci-heal'].includes(repairKind)) throw new TypeError(`fix-run: invalid --repair-kind=${repairKind} (supported: fix|ci-heal)`);
  return {
    repairKind, pr: String(flags.pr).trim(), sessionSlug: String(flags.session).trim(), ref: String(flags.ref).trim(),
    promptFile: String(flags['prompt-file']).trim(),
    item: opt('num'), repo: opt('repo'), claimRepo: opt('claim-repo'), laneRepo: opt('lane-repo'), scope: opt('scope'),
    size: opt('size') === null ? undefined : Number(opt('size')),
    mergeOnto: opt('merge-onto'), provider: opt('provider') ?? 'codex', taskKind: opt('task-kind') ?? 'fix', effort: opt('effort'), model: opt('model'),
  };
}

/** Prepended to the brief: the agent's sandbox has no network, so the launcher owns the networked steps. */
export const SANDBOX_PREAMBLE = [
  '## LAUNCHER OVERRIDE (read first — it wins over the brief below)',
  'You run in a sandbox with NO network, inside a lane clone that is ALREADY acquired and already at the PR head.',
  'Do NOT run `gh`, `lane-pool.mjs`, `fix-procedure.mjs`, `rearm-review.mjs` or `git push`; skip every brief step that does.',
  'The reviewer\'s finding is in the "PR CONTEXT (fetched by the launcher)" section right below. Brief step 2 / 2a\'s `gh pr view` is',
  'already done for you: take the latest changes-requested (or advisory) comment in that section as the authoritative ask.',
  'The sandbox forbids ALL `.git` writes. Edit files only; do NOT run git add, commit, merge, checkout, reset, stash or rebase.',
  'NO verify gate runs after you: the launcher commits and pushes what you leave, and CI is the next check. So run the test files your',
  'change touches again AFTER the fix (`npm run test:unit -- <files>`), repair what is red, and cite the result. This wins over "Do NOT',
  're-run it after the fix" below. A line `local (sandbox-network-off)` is normal: the tests run on this machine. If a test cannot run in',
  'the sandbox (port, browser, `ps`, `.git` write), name the file and the message in the evidence. Never report an unrun test as passed.',
  'You may write a commit message to .fix-commit-msg.txt. The launcher stages, commits, pushes and re-arms review after you exit.',
  'Write your fix evidence to .fix-evidence.md at the lane root (gitignored), including for each open operator send-back item a line: - send-back <id> item <n>: <file:line>. Cite tests by file:line too (e.g. scripts/x/__tests__/y.test.mjs:24).',
  '',
  '---',
  '',
].join('\n');

const sh = (cmd, args, opts) => {
  const output = execFileSync(cmd, args, { encoding: 'utf8', ...opts });
  return opts?.encoding === null ? output : String(output ?? '');
};


const singleLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
export function agentFinalMessage(result) {
  let message = result?.finalMessage ?? '';
  for (const line of String(result?.stdout ?? '').split('\n')) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') message = event.item.text;
      else if (event.type === 'agent_message') message = event.text ?? event.message;
    } catch { /* non-JSON diagnostic */ }
  }
  return String(message ?? '');
}

/** Unmerged codes an agent can resolve by editing one text file in place (both modified / both added). */
const EDITABLE_CONFLICT_CODES = new Set(['UU', 'AA']);
const UNMERGED_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** PURE. The unmerged rows of NUL porcelain v1 output: `[{ path, code }]`. */
export function unmergedPaths(porcelain) {
  const records = String(porcelain ?? '').split('\0');
  const out = [];
  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    if (!row) continue;
    const code = row.slice(0, 2);
    if (UNMERGED_CODES.has(code)) out.push({ path: row.slice(3), code });
    else if (/[RC]/.test(code)) i++; // skip a rename's source path
  }
  return out;
}

/** A refusal the launcher itself wrote: the only kind of error whose message may be posted to the public PR. */
export class LauncherError extends Error {}
export class SupersededError extends LauncherError {}

export class LeaseLostError extends LauncherError {}

const SCRATCH_RE = /^(?:\.fix-.*(?:commit-msg|commit-message).*\.txt|\.delivery-commit-msg-.*|\.converge-.*)$/;

// The fixer's lane-root evidence stays on disk for the later read. Only its removal may enter the index;
// sibling repos do not all gitignore it, so additions and modifications must be refused in every repo.
const isStageable = (p, removal = false) => !!p && (p !== '.fix-evidence.md' || removal) && !SCRATCH_RE.test(basename(p));

/**
 * PURE. Paths a conflicted merge still needs `git add` for: unmerged rows plus anything whose WORKTREE column differs
 * from the index (agent edits, deletions, untracked files). Changes the merge already staged (clean deletions, renames,
 * additions) have a blank worktree column and are skipped: their old paths are gone from the index, so `git add` fails.
 */
export function unstagedPaths(porcelain) {
  const records = String(porcelain ?? '').split('\0');
  const paths = [];
  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    if (!row) continue;
    const code = row.slice(0, 2);
    if (/[RC]/.test(code[0])) i++; // the rename/copy source is never staged on its own
    const path = row.slice(3);
    if ((code[1] !== ' ' || UNMERGED_CODES.has(code)) && isStageable(path, code[1] === 'D')) paths.push(path);
  }
  return [...new Set(paths)];
}

// NUL porcelain preserves spaces/newlines and includes both sides of a rename.
export function changedPaths(porcelain) {
  const records = String(porcelain ?? '').split('\0');
  const paths = [];
  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    if (!row) continue;
    const code = row.slice(0, 2);
    const path = row.slice(3);
    if (isStageable(path, code[1] === 'D' || code === 'D ')) paths.push(path);
    if (/[RC]/.test(code)) {
      const source = records[++i];
      if (isStageable(source, code.includes('R'))) paths.push(source);
    }
  }
  return [...new Set(paths)];
}

/** `merge` attribute values that still produce in-file conflict markers (unspecified, set, or the built-in text/union drivers). */
const TEXT_MERGE_ATTRS = new Set(['unspecified', 'set', 'text', 'union']);
const OID_RE = /^[0-9a-f]{40,64}$/;

export const MAX_CONFLICTED_PATHS = 100;
/** A conflicted text blob (or agent-written lane file) larger than this fails the run (execFileSync's 1 MiB default would fail far sooner). */
export const BLOB_MAX_BYTES = 64 * 1024 * 1024;
/** All agent-written files one run may stage together (each is also capped at BLOB_MAX_BYTES). */
export const STAGE_MAX_BYTES = 4 * BLOB_MAX_BYTES;
const REGULAR_MODES = new Set(['100644', '100755']);

/**
 * Which unmerged paths an agent cannot resolve by editing one text file, though git leaves them with NO conflict markers
 * (so a marker scan would call them resolved): `Map<path, 'binary' | 'non-regular'>`. `git diff --numstat` cannot tell
 * (it prints `0\t0` for an unmerged path). Instead:
 *   - non-regular: any stage is a symlink or gitlink (mode 120000/160000), or the stages disagree on mode;
 *   - binary: a `merge` attribute that is unset or names another driver — read from BOTH the merged tree and HEAD, since
 *     the merge may itself rewrite `.gitattributes` while git picked the driver from ours — or any pair of the three
 *     index blobs that git diffs as binary (NUL in the first 8000 bytes of either side, as its own merge decides).
 */
export function binaryConflictPaths(git, paths) {
  const kinds = new Map();
  if (!paths.length) return kinds;
  if (paths.length > MAX_CONFLICTED_PATHS) throw new LauncherError(`too many conflicted files to classify (${paths.length} > ${MAX_CONFLICTED_PATHS})`);
  for (const source of [[], ['--source=HEAD']]) {
    const attrs = git('check-attr', ...source, '-z', 'merge', '--', ...paths).split('\0');
    for (let i = 0; i + 2 < attrs.length; i += 3) if (!TEXT_MERGE_ATTRS.has(attrs[i + 2])) kinds.set(attrs[i], 'binary');
  }
  const stages = new Map();
  for (const entry of git('ls-files', '-u', '-z', '--', ...paths).split('\0')) {
    const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]*)$/.exec(entry);
    if (!m || !OID_RE.test(m[2])) continue;
    stages.set(m[4], { ...stages.get(m[4]), [m[3]]: { mode: m[1], oid: m[2] } });
  }
  for (const [path, s] of stages) {
    const present = Object.values(s);
    if (present.some(x => !REGULAR_MODES.has(x.mode)) || new Set(present.map(x => x.mode)).size > 1) { kinds.set(path, 'non-regular'); continue; }
    const pairs = [[s[2], s[3]], [s[1], s[2]], [s[1], s[3]]].filter(([a, b]) => a && b && a.oid !== b.oid);
    if (pairs.some(([a, b]) => git('diff', '--numstat', '--no-ext-diff', '--no-textconv', a.oid, b.oid).startsWith('-\t-\t'))) kinds.set(path, 'binary');
  }
  return kinds;
}

/**
 * PURE. Conflict-marker lines in `text` at one of `sizes`, counted by line: `<`, `|` (diff3 base), `=` or `>` repeated
 * EXACTLY `size` times, then whitespace or end of line — git's own `is_conflict_marker` rule, so a Markdown blockquote or
 * a longer rule line is not a marker.
 */
export function conflictMarkerLines(text, sizes) {
  const counts = new Map();
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    const marker = /^([<|=>])\1*/.exec(line)?.[0];
    if (!marker || !sizes.has(marker.length) || (line.length > marker.length && !/\s/.test(line[marker.length]))) continue;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return counts;
}

/**
 * PURE. How many copies of each marker-shaped line a correct merge of the index stages may hold: max(ours, theirs,
 * ours + theirs - base), so each side's own additions survive (a setext heading, a test fixture) while a line only the
 * base carried excuses nothing. A missing stage (an add/add conflict has no base) counts as empty.
 */
export function markerAllowance(sizes, { base = '', ours = '', theirs = '' } = {}) {
  const [b, o, t] = [base, ours, theirs].map(text => conflictMarkerLines(text, sizes));
  const allowance = new Map();
  for (const line of new Set([...o.keys(), ...t.keys()])) {
    const [nb, no, nt] = [b, o, t].map(counts => counts.get(line) ?? 0);
    allowance.set(line, Math.max(no, nt, no + nt - nb));
  }
  return allowance;
}

/** PURE. Whether a resolved file still holds a conflict marker: a marker line occurring more often than `allowance` permits. */
export function hasLeftoverMarkers(text, sizes, allowance = new Map()) {
  for (const [line, n] of conflictMarkerLines(text, sizes)) if (n > (allowance.get(line) ?? 0)) return true;
  return false;
}

/**
 * Read an agent-written file in the lane from OUTSIDE the agent's sandbox: null (never followed) for a symlink, a
 * non-regular or hardlinked file, or a path whose realpath leaves the lane — the agent must not get the launcher to read for it.
 * Also null for a file over BLOB_MAX_BYTES, so an agent-written giant file fails the run instead of exhausting its memory.
 * Every check is made on the ONE open descriptor that is then read (opened without following a final symlink, and
 * non-blocking so a FIFO cannot hang it), so a process the agent left running cannot swap the path between check and read.
 * `fs` is a test seam.
 */
export function readLaneFileSafe(path, lanePath, fs = nodeFs) {
  return readLaneBytesSafe(path, lanePath, fs)?.data.toString('utf8') ?? null;
}

/** {@link readLaneFileSafe}, returning the raw bytes and the opened file's mode: `{ data: Buffer, mode }` or null. */
export function readLaneBytesSafe(path, lanePath, fs = nodeFs) {
  let fd;
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    fd = fs.openSync(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink > 1) return null; // nlink > 1: a hardlink can alias a file outside the lane
    if (st.size > BLOB_MAX_BYTES) return null;
    // The opened file must be the one at a real path inside the lane (a swapped parent directory would move it out).
    const root = fs.realpathSync(lanePath);
    const real = fs.realpathSync(path);
    const at = fs.statSync(real);
    // nlink again on the in-lane path: a file opened through a symlinked parent, then hardlinked into the lane after the
    // fstat above, has the right dev/ino but two links.
    if (!real.startsWith(root + sep) || at.dev !== st.dev || at.ino !== st.ino || at.nlink > 1) return null;
    // Read one byte past the size: a file that grew after fstat is refused, never truncated.
    const buf = Buffer.alloc(st.size + 1);
    let n = 0;
    for (let r; n < buf.length && (r = fs.readSync(fd, buf, n, buf.length - n, null)) > 0;) n += r;
    return n > st.size ? null : { data: buf.subarray(0, n), mode: st.mode };
  } catch { return null; } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* already closed */ }
  }
}

/**
 * What the launcher stages for one changed lane path, read by the LAUNCHER (never by git: `git add` and `commit -- paths`
 * run outside the agent's sandbox with full read access, and re-open the path after any check): `{ missing: true }` for a
 * deletion (nothing read), `{ mode, data }` with the bytes to stage, or null when the path must not be staged. A regular file
 * is read through {@link readLaneBytesSafe}'s one checked descriptor, so a hardlink (it can alias a credential the sandbox
 * could link but not read), a path whose parent resolves outside the lane, a file over BLOB_MAX_BYTES, or one swapped in
 * mid-read (the file or a parent directory) is refused. A directory (`git add dir` reads every file under it) or other
 * non-regular file is refused too. A symlink is staged as its own link text, as git does — never its target's content.
 * `fs` is a test seam.
 */
export function laneStageEntry(lanePath, path, fs = nodeFs) {
  const full = join(lanePath, path);
  let st;
  try { st = fs.lstatSync(full); } catch (e) { return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? { missing: true } : null; }
  if (st.isSymbolicLink()) {
    try {
      const root = fs.realpathSync(lanePath);
      const parent = fs.realpathSync(dirname(full));
      if (parent !== root && !parent.startsWith(root + sep)) return null;
      return { mode: '120000', data: fs.readlinkSync(full, { encoding: 'buffer' }) };
    } catch { return null; }
  }
  const read = readLaneBytesSafe(full, lanePath, fs);
  return read && { mode: read.mode & 0o100 ? '100755' : '100644', data: read.data }; // git's own exec test: owner x
}

/**
 * PURE. The PR comment posted when routed codex repairs stall on one head. Notes may be agent-authored (untrusted), so
 * they go inside a fenced block with backticks stripped, `@` mentions neutralised, and the finding phrases removed —
 * the comment must never read back as a reviewer's changes-requested / advisory finding.
 */
export function escalationComment(head, entries) {
  const clean = (t) => singleLine(t).replace(/`/g, "'").replace(/@/g, '@\u200b').replace(new RegExp(CHANGES_COMMENT_RE.source, 'gi'), '[…]');
  // Notes contain the agent's final message or the launcher's own error, never raw child-process errors.
  // Both use the same sanitising and 200-character cap.
  const lines = entries.map(o => `- ${clean(o.outcome)}: ${clean(o.note || o.outcome).slice(0, 200)}`).join('\n');
  return `${ESCALATION_HEADING}${String(head).slice(0, 9)}**\n\n\`\`\`text\n${lines}\n\`\`\`\n\nThe next repair falls back to Claude.`;
}

function withMessageFile(message, action) {
  const dir = mkdtempSync(join(tmpdir(), 'we-fix-message-'));
  const file = join(dir, 'message.txt');
  try { writeFileSync(file, message, { mode: 0o600 }); return action(file); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

/** PURE. The fix-end of a borrowed repair: the fix procedure's own comment, then the full head GitHub showed. */
export function borrowedFixEndBody({ who, head }) {
  return `${buildFixEndComment({ who, headSha: head })}\n\nFull head after the push: \`${head}\`.`;
}

/** PURE. The newest trusted advisory note, its place in the thread, and a key that tells it from any other. */
function newestAdvisory(comments) {
  const trusted = trustedAdvisoryComments(comments);
  const note = latestAdvisory(trusted);
  if (!note) return { note: null, at: -1, key: null, names: () => false };
  const comment = trusted[note.index];
  const key = advisoryNoteKey(comment);
  // A pending record may hold the key from before comment ids. It names this note only when no other note fits it:
  // otherwise this note is left unanswered and gets its own repair, rather than being marked on a guess.
  const oldKey = legacyAdvisoryNoteKey(comment);
  const alone = trusted.filter(c => legacyAdvisoryNoteKey(c) === oldKey).length === 1;
  return { note, at: comments.indexOf(comment), key, names: review => review === key || (alone && review === oldKey) };
}

/** PURE. One key per trusted comment that asks for changes: an advisory note, a review, or an operator send-back. */
function askKeys(comments, withIds = false) {
  return comments.filter(c => {
    if (!isTrustedMarkerAuthor(c)) return false;
    const note = latestAdvisory([c]);
    return note ? note.outcome === ADVISORY_OUTCOMES.CHANGES : /changes requested/i.test(String(c?.body ?? '').trimStart().split('\n')[0]);
  }).map(c => createHash('sha256').update(`${withIds ? `${c.id ?? ''}\n` : ''}${c.createdAt}\n${c.body}`).digest('hex'));
}

/**
 * PURE. The requests for changes the pushing run did not see. A record that lists what it saw is compared with that
 * list; an older record has no list, so every request newer than the record is one it did not see.
 */
function unseenAsks(comments, { asks, asksVersion, at }) {
  return comments.filter(c => {
    const [key] = askKeys([c], asksVersion === 2);
    return key !== undefined && (Array.isArray(asks) ? !asks.includes(key) : Date.parse(c.createdAt) > Number(at));
  });
}

/**
 * PURE. A comment the operator wrote themselves. Our tools post under that login too when they run with it, so a
 * comment opening with a mark they write is not the operator's word. One that cannot be told apart counts as theirs.
 */
function personWrote(comment) {
  if (!isOperatorAuthored(comment)) return false;
  const text = String(comment?.body ?? '').trimStart();
  return !(isKnownMachineBody(text, comment) || isFixEvidence(text) || /^pr-size-(?:over-cap|unmeasurable): /.test(text)
    || [REARM_COMMENT_MARKER, DROPPED_DEBT_HEADING, ESCALATION_HEADING].some(mark => text.startsWith(mark)));
}

/** PURE. The carried charges of a pending record; one alone is stored bare, as older records are. */
const chargesOf = debt => [debt?.earlier].flat().filter(Boolean);

/** PURE. How many trusted advisory repair marks the thread holds. */
const markCount = comments => comments.filter(c => isTrustedMarkerAuthor(c)
  && String(c?.body ?? '').trimStart().startsWith(ADVISORY_FIX_COMMENT_MARKER)).length;

/** The title, body and comments a repair session may see, read through `we:scripts/conveyor/trusted-pr-text.mjs`. */
const readOwnPrText = async ({ pr, repo, exec, withComments }) => (await import('../conveyor/trusted-pr-text.mjs')).readTrustedPrText({ pr, repo, exec, withComments });
/** The complete comment read, narrowed by the same choice to our own accounts, in the shape `renderPrContext` takes. */
const ownComments = async (comments) => (await import('../conveyor/trusted-pr-text.mjs')).selectTrustedPrText(null,
  comments.map((c) => ({ user: c?.author, created_at: c?.createdAt, body: c?.body }))).comments;

const CHANGES_COMMENT_RE = /changes requested|THIS IS AN ADVISORY REVIEW/i;
const cap = (t, n) => (String(t ?? '').length > n ? `${String(t).slice(0, n)}\n[... truncated ...]` : String(t ?? ''));

/**
 * PURE. `{title, body, comments}` (from `trusted-pr-text.mjs`) -> the section the launcher prepends to the brief. The agent's
 * sandbox has no network, so it cannot read the reviewer's finding itself (live 2026-10-07: codex answered "the finding
 * was omitted" and committed nothing, 4 launches in a row). Throws when there is no changes-requested / advisory
 * comment: launching an agent with nothing to fix is a failure, not a no-change.
 */
export function renderPrContext(json) {
  const pr = typeof json === 'string' ? JSON.parse(json) : json;
  const comments = Array.isArray(pr?.comments) ? pr.comments : [];
  const found = comments.filter((c) => CHANGES_COMMENT_RE.test(String(c?.body ?? '')));
  const latest = found.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).at(-1);
  if (!latest) throw new LauncherError('no-finding: the PR has no changes-requested or advisory comment to apply');
  return [
    '## PR CONTEXT (fetched by the launcher)',
    `Title: ${String(pr?.title ?? '')}`,
    '', 'PR body:', cap(pr?.body, 8000),
    '', `LATEST finding comment (authoritative ask)${latest.createdAt ? `, posted ${latest.createdAt}` : ''}:`, cap(latest.body, 12000),
    '', '---', '', '',
  ].join('\n');
}

// Job log lines have GitHub timestamps and terminal colours; keep only their readable text.
const cleanCiLog = text => stripVTControlCharacters(String(text ?? ''))
  .split('\n').map(line => line.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/, '').replace(/\r$/, '')).join('\n');
const CI_FAIL_FILE_RE = /\bFAIL\s+(\S+\.(?:test|spec|soak\.test)\.[cm]?[jt]sx?)\b/;

/** Read current failing checks and up to four job logs for card 5947 (live #5045, 2026-10-13).
 * A job API failure leaves an empty log with a fixed incomplete-evidence reason. */
export async function readCiHealInputs({ repo, pr, run = sh, readLog = readCiJobLog }) {
  const data = JSON.parse(await run('gh', ['pr', 'view', String(pr), '--json', 'title,body,statusCheckRollup',
    ...(repo ? ['--repo', repo] : [])]) || '{}');
  const checks = collapseRollupToLatestPerName(data.statusCheckRollup)
    .filter(check => ['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE'].includes(String(check?.conclusion ?? '').toUpperCase()));
  const jobs = [];
  let slug = repo;
  for (const check of checks.filter(check => /\/job\/(\d+)/.test(check.detailsUrl ?? '')).slice(0, 4)) {
    const id = /\/job\/(\d+)/.exec(check.detailsUrl)[1];
    let log = '';
    let filtered = false;
    let readError;
    try {
      if (!slug) slug = String(await run('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).trim();
      const result = await readLog({ repo: slug, jobId: id, exec: run, opts: { maxBuffer: BLOB_MAX_BYTES } });
      if (result?.ok === true) {
        // Extract diagnostics from the whole log before staging drops older cleanup context.
        // The renderer reapplies the same helper at its smaller prompt budget.
        log = boundedCiLogTail(cleanCiLog(result.text));
        filtered = result.filtered === true;
      } else {
        readError = typeof result?.reason === 'string' && /^[a-z-]{1,40}$/.test(result.reason)
          ? result.reason : 'log-read-failed';
      }
    } catch { readError = 'log-read-threw'; }
    jobs.push({ name: check.name, detailsUrl: check.detailsUrl, log, filtered, ...(readError ? { readError } : {}) });
  }
  return { title: data.title, body: data.body, checks, jobs };
}

/** PURE. Render bounded CI evidence, without a review finding, for card 5947 (live #5045, 2026-10-13).
 * The CI-heal brief keeps gate HOLD rows as diagnostics only in the budget left after failure lines
 * (a HOLD row never takes the failure-line tail reservation), labels each unread job log as incomplete
 * evidence with a fixed reason code and never infers a cause from it, shows the PR head at launch,
 * and stays within its bound by dropping whole job sections, never part of a fence, and never drops an omission notice. */
export function renderCiHealContext(inputs, { head } = {}) {
  const files = new Set(), errors = new Set();
  const jobs = (inputs.jobs ?? []).map(job => {
    const lines = cleanCiLog(job.log).split('\n');
    let sawTest = false;
    for (const line of job.filtered === true ? lines : []) {
      const match = CI_FAIL_FILE_RE.exec(line);
      if (match) { files.add(match[1]); sawTest = true; }
      if (sawTest && /AssertionError|Error:/.test(line)) errors.add(line);
    }
    return { ...job, lines, hasTests: sawTest };
  }).sort((a, b) => Number(b.hasTests) - Number(a.hasTests));
  const preLog = [
    '## CI FAILURE CONTEXT (fetched by the launcher)',
    `PR head at launch: ${typeof head === 'string' && /^[a-f0-9]{40}$/i.test(head) ? head : 'unknown'}`,
    'Diagnose the failing checks using attributable evidence. Unfiltered logs may contain passing-step fixtures; their rows are context only. The sandbox has no network: do not run gh; the launcher pushes after you exit.',
    `Title: ${String(inputs.title ?? '')}`, '', 'PR body:', cap(inputs.body, 4000),
    '', '### Failing checks', ...(inputs.checks ?? []).map(check => `- ${check.name}: ${check.detailsUrl ?? ''}`),
    '', '### Failing tests', ...(jobs.some(job => job.filtered !== true) ? ['unknown (unfiltered log)'] : []), ...[...files].map(file => `- ${file}`), ...errors,
  ].join('\n');
  const sections = jobs.map(job => job.readError
    ? `${job.name}: incomplete evidence (${job.readError}); this log was not read and no failure cause is inferred from it`
    : `${job.name} (${job.filtered === true ? 'failed-step evidence' : 'unfiltered context only'})\n${fenceUntrusted('material', boundedCiLogTail(job.lines.join('\n'), { maxLines: 120, maxBytes: 2000 }))}`);
  const failedLog = () => ['### Failed log', FENCED_DATA_RULE, ...sections, '', '---', ''].join('\n');
  let context = preLog + '\n\n' + failedLog();
  for (let i = jobs.length - 1; context.length > 16000 && i >= 0; i--) {
    const name = String(jobs[i].name);
    const label = name.length <= 120 ? name : name.slice(0, 120).replace(/[\uD800-\uDBFF]$/, '') + `… (job ${i + 1})`;
    sections[i] = `${label}: omitted (context budget)`;
    context = preLog + '\n\n' + failedLog();
  }
  if (context.length <= 16000) return context;
  const logSection = failedLog();
  return cap(preLog, 16000 - logSection.length - 1) + '\n' + logSection;
}

/** Lane path = last non-empty stdout line of `lane-pool acquire` (it prints the path last). */
export function parseAcquiredLanePath(stdout) {
  try {
    const parsed = JSON.parse(String(stdout));
    if (typeof parsed.path === 'string' && parsed.path.startsWith('/')) return parsed.path;
  } catch { /* legacy path-only output */ }
  const lines = String(stdout ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const path = lines.filter((l) => l.startsWith('/')).pop();
  if (!path) throw new Error(`fix-run: lane-pool acquire printed no lane path (got ${JSON.stringify(lines.slice(-2))})`);
  return path;
}

/** Read the allocator's marker, never infer ownership from the ambient session. */
export function readLaneLease(lanePath) {
  try { return JSON.parse(readFileSync(join(lanePath, '.git', LEASE_FILENAME), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/**
 * Best-effort in-place renewal; a replaced lease stays on a different inode.
 * One positioned write retains the old byte length with whitespace padding, avoiding
 * an empty marker or a stale JSON suffix for allocator readers between IO calls.
 */
export function defaultRenewLease({ lanePath, holder } = {}) {
  try {
    const file = join(lanePath, '.git', LEASE_FILENAME);
    const fd = nodeFs.openSync(file, 'r+');
    try {
      const previous = readFileSync(fd);
      const lease = JSON.parse(previous.toString('utf8'));
      if (!holder || lease?.holder !== holder) return false;
      const next = renewedLease(lease, new Date().toISOString());
      if (!next) return false;
      const json = Buffer.from(`${JSON.stringify(next, null, 2)}\n`);
      const contents = Buffer.alloc(Math.max(previous.length, json.length), 0x20);
      json.copy(contents);
      return nodeFs.writeSync(fd, contents, 0, contents.length, 0) === contents.length;
    } finally {
      nodeFs.closeSync(fd);
    }
  } catch { return false; }
}

/** Pure decision; clean must be positively observed before a reset can be proposed. */
export function laneHeadCheck({ laneHead, prHead, lease, holder, clean = false }) {
  const mismatch = `${laneHead?.slice(0, 9) || 'unknown'}, not PR head ${prHead?.slice(0, 9) || 'unknown'}`;
  const location = laneHead && laneHead === prHead ? `at PR head ${prHead.slice(0, 9)}` : `at ${mismatch}`;
  const why = !holder || !lease?.holder || lease.holder !== holder
    ? `${location}; lease now held by ${lease?.holder || 'unknown (missing lease/holder)'} (expected ${holder || 'unknown'})`
    : !laneHead || !prHead ? 'cannot resolve lane HEAD or PR head'
    : laneHead === prHead ? 'lease is ours and HEAD matches'
    : `at ${mismatch}${clean ? '; clean lane with our lease' : '; lane is dirty or cleanliness is unproven'}`;
  const action = !holder || !lease?.holder || lease.holder !== holder || !laneHead || !prHead ? 'refuse'
    : laneHead === prHead ? 'ok' : clean ? 'reset' : 'refuse';
  return { ok: action === 'ok', action, why };
}

/** Thin read-only IO shared by recovery and the live probe. */
export function inspectLaneHead({ lanePath, prHead, holder, run = sh, readLease = readLaneLease }) {
  const opts = { cwd: lanePath, env: { ...laneGitHardeningEnv(process.env), LANE_SESSION: holder || '', GIT_OPTIONAL_LOCKS: '0' } };
  const config = run('git', [...LANE_CONFIG_LIST_ARGS], opts);
  if (riskyLaneConfig(config).length) throw new LauncherError('unsafe lane git config; refusing lane head inspection');
  const laneHead = run('git', [...HARDENED_GIT_ARGS, 'rev-parse', '--verify', 'HEAD'], opts).trim();
  // A status does not go into a nested repository, so the lane is not called clean with one there, nor when its index
  // cannot be read for one. A clone git itself cannot read is left to the status below, which then fails.
  const nested = existsSync(lanePath) ? nestedRepositoryState(lanePath, process.env) : null;
  const clean = nested !== 'nested' && nested !== 'unreadable'
    && !run('git', [...HARDENED_GIT_ARGS, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], opts).trim();
  const lease = readLease(lanePath);
  return { laneHead, prHead, holder: holder || null, lease, clean,
    ...laneHeadCheck({ laneHead, prHead, lease, holder, clean }) };
}

export function assertLaneLease({ lanePath, holder, readLease = readLaneLease, phase = 'start the agent' }) {
  let lease;
  try {
    lease = readLease(lanePath);
  } catch (e) {
    throw new LauncherError(`fix-run: ${basename(lanePath)} ${e.message}; refusing to ${phase}`);
  }
  if (!holder || lease?.holder !== holder) {
    throw new LeaseLostError(`fix-run: ${basename(lanePath)} lease now held by ${lease?.holder || 'unknown'} (expected ${holder || 'unknown'}); refusing to ${phase}`);
  }
}

/** Recover only a clean, still-owned lane. A launcher merge must never be discarded. */
export function ensureLaneHead({ lanePath, prHead, holder, sessionSlug, ref, laneRepo, weRoot, run = sh, readLease = readLaneLease, allowReset = true }) {
  try {
    const options = { lanePath, prHead, holder, run, readLease };
    let check = inspectLaneHead(options);
    if (check.action === 'reset' && allowReset) {
      if (!sessionSlug || !ref || !weRoot) throw new Error('missing lane-pool recovery context');
      // The allocator re-verifies pushed containment and the hold rule immediately before reset.
      // Re-acquiring our own lease preserves its holder; foreign leases are refused above and by the pool.
      run('node', [
        resolve(weRoot, 'scripts', 'lane-pool.mjs'), 'acquire',
        `--lane=${basename(lanePath).replace(/^lane-/, '')}`, `--session=${sessionSlug}`,
        ...(typeof holder === 'string' && holder.length > 0 ? [`--expect-holder=${holder}`] : []),
        '--purpose=conveyor-fix', `--base=${ref}`, ...(laneRepo ? [`--repo=${laneRepo}`] : []),
      ], { cwd: weRoot, env: { ...laneGitHardeningEnv(process.env), LANE_SESSION: holder } });
      check = inspectLaneHead(options);
    }
    if (!check.ok) throw new Error(`${check.why}${!allowReset ? '; launcher merge preparation must be preserved' : ''}`);
    return check;
  } catch (e) {
    throw new LauncherError(`fix-run: ${basename(lanePath)} ${e.message}; refusing to start the agent`);
  }
}

/** No fetch, acquire, reset, release or other writes. Supply the ORIGINAL acquire holder to prove ownership. */
export function probeLaneHead({ lanePath, pr, repo, holder, run = sh, readLease = readLaneLease }) {
  const { headRefOid: prHead } = JSON.parse(run('gh', ['pr', 'view', String(pr), '--json', 'headRefOid',
    ...(repo ? [`--repo=${repo}`] : [])], { cwd: lanePath }));
  return inspectLaneHead({ lanePath, prHead, holder, run, readLease });
}

export function isNothingToRearmRefusal(err) {
  return [err?.message, err?.stderr, err?.stdout].some((text) => String(text ?? '').includes('nothing to re-arm'));
}

/** @returns {{mode:'noop'|'fail', source:string}} */
export function resolveRearmRefusalPolicy(env = process.env) {
  try {
    const r = cascadePolicy('fixRearmNothingToRearm', undefined, {
      env, standard: { mode: 'noop' },
      envValues: { mode: env?.WE_FIX_REARM_NOTHING_TO_REARM },
      valid: { mode: (x) => x === 'noop' || x === 'fail' },
    });
    return { mode: r.value?.mode === 'fail' ? 'fail' : 'noop', source: r.sources?.mode ?? 'standard' };
  } catch { return { mode: 'noop', source: 'standard' }; }
}

export function resolveAcquireWaitPolicy(env = process.env) {
  try {
    const raw = env?.WE_FIX_RUN_ACQUIRE_WAIT_MS;
    const r = cascadePolicy('fixRunAcquireWait', undefined, {
      env, standard: { ms: 120000 },
      envValues: { ms: raw === undefined || String(raw).trim() === '' ? undefined : Number(raw) },
      valid: { ms: x => Number.isInteger(x) && x >= 0 },
    });
    return { ms: r.value.ms, source: r.sources?.ms ?? 'standard' };
  } catch { return { ms: 120000, source: 'standard' }; }
}

/** Keep the actionable child diagnostic ahead of the ledger's length cap. */
export function childFailureReason(err) {
  const message = String(err?.message ?? err);
  const lines = String(err?.stderr ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  if (!lines.length) return message;
  const diagnostic = lines.filter(line => line.startsWith('✗')).at(-1) ?? lines.at(-1);
  const command = message.split('\n')[0].replace(/^Command failed:\s*/, '');
  const tokens = command.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  const script = tokens.findIndex(token => /\.(?:mjs|cjs|js)["']?$/.test(token));
  const short = script >= 0
    ? [basename(tokens[script].replace(/^["']|["']$/g, '')), tokens[script + 1]?.startsWith('-') ? '' : tokens[script + 1]].filter(Boolean).join(' ')
    : basename(tokens[0] ?? 'child');
  return `${diagnostic} (${short})`;
}

/** Resolve the repair-only Gemini worker without changing delivery provider routing. */
export async function resolveFixProvider(name) {
  if (name === 'antigravity') return (await import('./agy-fix-provider.mjs')).AGY_FIX_PROVIDER;
  return resolveDeliveryAgentProvider(name);
}

/**
 * THE CLI AS A FUNCTION. Exit 1 only when the launch itself threw; "agent made no change" is exit 0.
 * Card 5947 (live #5045, 2026-10-13): CI evidence and pre-lane outcomes are launcher-owned.
 * @returns {Promise<{code:number, result:string|null}>}
 */
export function emitNoCodeOwedStandDown(binding, { readState, write }) {
  try {
    const body = buildNoCodeOwedStandDown(binding);
    const state = readState();
    if (!state || state.clean !== true || state.head !== binding.head || state.prHead !== binding.head
      || state.claimId !== binding.claimId) throw new Error('fresh head, clean worktree or claim proof is missing or changed');
    write(`${body}\n`);
    return { emitted: true };
  } catch (e) {
    return { emitted: false, reason: `no-code evidence withheld; operator inspection required: ${singleLine(e?.message ?? e)}` };
  }
}

export async function runFixCli(argv = [], {
  run = sh,
  recordPush = undefined,
  readPrompt = (p) => readFileSync(p, 'utf8'),
  removePrompt = removePromptFile,
  pendingRearm = defaultPendingRearm(),
  resolveProvider = resolveFixProvider,
  loadFixItem = async num => {
    const { defaultLoadItems } = await import('./dispatch-lane-io.mjs');
    return defaultLoadItems(REPO_ROOT).find(i => String(i.num) === num || String(i.bornAs) === num);
  },
  spawnCodex = async (...args) => (await import('./codex-delivery-provider.mjs')).defaultSpawnCodexAgent(...args),
  readComments = readAllComments,
  readPrText = readOwnPrText,
  readNoCodeSnapshot = ({ repo, pr, cwd }) => {
    const provider = createGhProvider({ exec: (args, opts) => readGh(args, {
      ...opts, cwd, timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
    }) });
    const state = provider.readPrState(repo, pr);
    return { ...state, reviews: provider.readPrReviews(repo, pr) };
  },
  readCiHeal = readCiHealInputs,
  timingPolicy = resolveTimingPolicy().fix,
  readChecks = readReviewChecks,
  readRequired = getRequiredStatusChecks,
  sleep = delay,
  clock = Date.now,
  createRunId = randomUUID,
  appendLoopRow = appendFixLoopRow,
  releaseClaim = releaseBorrowedClaim,
  recordOutcome = recordBorrowOutcome,
  recordRouted = recordRoutedOutcome,
  readLease = readLaneLease,
  renewLease = defaultRenewLease,
  heartbeatMs = 60_000,
  readFile = readLaneFileSafe,
  persistEvidence = ({ repoKey, pr, text }) => {
    const dir = join(resolveCoordinationRoot(), 'fix-evidence');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${repoKey}-${pr}.md`);
    writeFileSync(file, text, { mode: 0o600 });
    nodeFs.chmodSync(file, 0o600);
  },
  stageEntry = laneStageEntry,
  fileExists = existsSync,
  weRoot = REPO_ROOT,
  write = (l) => process.stdout.write(l),
  writeErr = (l) => process.stderr.write(l),
  payOnly = null, // { pr, repo, who }: post what an earlier push owes and stop (no claim, no lane, no agent)
} = {}) {
  let launch;
  const runId = createRunId();
  let laneRelease = null;
  // How this launch (borrowed or routed) ended. Recorded in the borrow ledger (repeated failures stop the PR borrowing)
  // and, for routed non-Claude repairs, the per-head ledger (repeated failures advance the chain). The claim is released on EVERY
  // exit: a fix that ends must not keep holding its claim and a cap slot until the TTL.
  let before = null;
  let prHeadSha = null;
  let finalMessage = '';
  let abortMerge = null;
  let outcome = FIX_RUN_OUTCOME.FAILED;
  let superseded = false;
  let reason = 'launch did not complete';
  const settle = async () => {
    if (!launch?.pr || payOnly) return;
    const repo = launch.claimRepo ?? 'we';
    reason = singleLine(reason);
    if (!superseded) {
      try { recordOutcome({ repo, pr: Number(launch.pr), outcome, reason }); } catch (e) { writeErr(`fix-run: could not record the outcome: ${String(e?.message ?? e)}\n`); }
    }
    const head = before ?? prHeadSha;
    if (!superseded && launch.provider !== 'claude' && head) {
      try {
        const id = { repo, pr: Number(launch.pr), head };
        // `reason` (may carry raw command errors) stays in the local ledger; only `note` (the agent's final message
        // or the launcher's own error) is ever posted to the PR.
        const table = recordRouted({ ...id, outcome, reason, note: finalMessage });
        if (consecutiveUnproductiveOnHead(table, id) === ROUTED_CODEX_MAX_UNPRODUCTIVE) {
          withMessageFile(escalationComment(head, table[`${repo}#${launch.pr}`].slice(-ROUTED_CODEX_MAX_UNPRODUCTIVE)), file =>
            run('gh', ['pr', 'comment', launch.pr, ...(launch.repo ? ['--repo', launch.repo] : []), '--body-file', file], { cwd: weRoot }));
        }
      } catch (e) { writeErr(`fix-run: could not record routed outcome / post escalation: ${String(e?.message ?? e)}\n`); }
    }
    if (head) {
      try {
        const row = { kind: 'outcome', repo, pr: Number(launch.pr), head, session: launch.sessionSlug,
          // The fix-loop ledger only accepts pushed|no-change|failed rows; a lease loss is a failed, non-infra row.
          outcome: outcome === FIX_RUN_OUTCOME.LEASE_LOST ? FIX_RUN_OUTCOME.FAILED : outcome,
          infra: isInfraFixRunOutcome(outcome, reason), reason };
        if (row.outcome !== FIX_RUN_OUTCOME.PUSHED) row.learningCause = learningCauseFor(row);
        await appendLoopRow(row);
      } catch (e) { writeErr(`fix-run: could not record fix-loop outcome: ${String(e?.message ?? e)}\n`); }
    }
    if (superseded) {
      write(`fix-run: PR #${launch.pr} ${outcome} (${reason}); claim kept (PR head moved; the dispatcher re-plans the new head)\n`);
      return;
    }
    try {
      const r = await releaseClaim({ repo, pr: Number(launch.pr), who: launch.sessionSlug });
      write(`fix-run: PR #${launch.pr} ${outcome} (${reason}); claim ${r?.released?.length ? 'released' : 'not held / already released'}\n`);
    } catch (e) {
      writeErr(`fix-run: claim release failed: ${String(e?.message ?? e)}\n`);
      write(`fix-run: PR #${launch.pr} ${outcome} (${reason}); claim release failed\n`);
    }
  };
  try {
    launch = payOnly ? { pr: String(payOnly.pr), sessionSlug: payOnly.who, repo: ghRepoSlug(payOnly.repo), repairKind: 'fix', provider: 'claude' }
      : parseFixRunArgv(argv);
    if (!payOnly && !FIX_RUN_EXECUTORS.includes(launch.provider)) {
      throw new TypeError(`fix-run: executor ${JSON.stringify(launch.provider)} has no fix launcher (supported: ${FIX_RUN_EXECUTORS.join('|')})`);
    }
  } catch (e) {
    writeErr(`error: ${String(e?.message ?? e)}\n`);
    const raw = (Array.isArray(argv) ? argv : []).find((a) => typeof a === 'string' && a.startsWith('--prompt-file='));
    if (raw) removePrompt(raw.slice('--prompt-file='.length)); // never leave the brief behind on a refused launch
    reason = String(e?.message ?? e);
    await settle();
    return { code: 1, result: null };
  }
  const { pr, sessionSlug, ref } = launch;
  if (payOnly) {
    // The launcher keys a record by the repository as it was told it: the slug, the short key, or nothing.
    const store = pendingRearm;
    const key = [payOnly.repo, launch.repo, repoKeyForSlug(payOnly.repo)].filter(Boolean).find(k => store.read(k, pr) || store.expired?.(k, pr)) ?? launch.repo;
    pendingRearm = {
      read: () => store.read(key, pr), expired: () => store.expired?.(key, pr), clear: () => store.clear(key, pr),
      write: (_repo, _pr, ...rest) => store.write(key, pr, ...rest),
    };
  } else write(`fix-run: starting borrowed repair of PR #${pr} (session ${sessionSlug}, provider ${launch.provider}) - pid ${process.pid}\n`);
  try {
    if (payOnly) return await payOnlyDebt();
    const brief = assertBriefTaskContent(readPrompt(launch.promptFile));
    // The launcher has the network, the agent does not: fetch the reviewer's finding here and hand it over in the brief.
    const prHead = JSON.parse(run('gh', ['pr', 'view', pr, '--json', 'title,body,baseRefName,mergeable,headRefOid', ...(launch.repo ? [`--repo=${launch.repo}`] : [])], { cwd: weRoot }) || '{}');
    prHeadSha = prHead.headRefOid ?? null;
    const mergeConflictingBase = !launch.mergeOnto && prHead.mergeable === 'CONFLICTING';
    const mergeOnto = mergeConflictingBase ? PR_BASE_MERGE_TARGET : launch.mergeOnto;
    // `@pr-base`: the dispatcher or launcher needs the live PR base; never guess `main`.
    const target = mergeOnto === PR_BASE_MERGE_TARGET ? String(prHead.baseRefName ?? '').trim() : mergeOnto;
    if (mergeOnto && !target) throw new LauncherError('cannot resolve PR base for conflict merge');
    if (mergeConflictingBase) write(`fix-run: PR #${pr} conflicts with ${target}; launcher merges origin/${target} first\n`);
    let prContext;
    let openSendBacks = [];
    // What this repair was started for. It travels with the pending record, so a later run answers the same thing.
    let sessionReview = null; // the advisory note
    let sessionSendBack = false; // an operator send-back newer than that note
    let sessionThread = {}; // the requests for changes and the marks already there
    // Keep old persisted snapshots readable while new snapshots distinguish equal text in the same second.
    const threadFacts = comments => ({ asksVersion: 2, asks: askKeys(comments, true), marks: markCount(comments) });
    let repeatPlan = { action: 'patch' };
    // Everything the session reads of the request's own words comes from here; `prHead` only gives head and base.
    // A failed read happens before any agent runs: the `fix-run:` prefix keeps it out of the repair budget. The
    // cause is left out, as the reader does. Comments are read once, below.
    const readFailed = () => { throw new LauncherError(`fix-run: could not read the request for PR #${pr}`); };
    const text = await readPrText({ pr, repo: launch.repo ?? ghRepoSlug('we'), withComments: false, exec: (cmd, args, opts) => run(cmd, args, { cwd: weRoot, ...opts }) }).catch(readFailed);
    if (text.titleAndBodyWithheld) throw new LauncherError(`not-ours: PR #${pr} is not from one of our accounts and our own branch`);
    if (launch.repairKind === 'ci-heal') {
      const inputs = await readCiHeal({ repo: launch.repo, pr, run: (cmd, args, opts) => run(cmd, args, { cwd: weRoot, ...opts }) });
      if (!inputs.checks?.length) throw new LauncherError(`no-ci-failure: PR #${pr} has no failing check to heal`);
      prContext = renderCiHealContext({ ...inputs, title: text.title, body: text.body }, { head: prHeadSha });
      // Snapshot identities before the worker starts: GitHub timestamps have only second precision.
      // This is recovery bookkeeping, not review authorization or part of the CI repair prompt.
      try { sessionThread = threadFacts(await readComments(pr, { repo: launch.repo })); }
      catch {
        // Unknown launch evidence cannot make a later trusted request count as already handled.
        sessionThread = { asksVersion: 2, asks: [] };
        writeErr(`fix-run: PR #${pr} could not snapshot requests before the CI repair; recovery treats requests as new\n`);
      }
    } else {
      // `async` so a reader that throws at once is caught too.
      const comments = await (async () => readComments(pr, { repo: launch.repo }))().catch(readFailed);
      sessionThread = threadFacts(comments);
      openSendBacks = openOperatorSendBacks({ comments, headRefOid: prHeadSha });
      const started = newestAdvisory(comments);
      sessionReview = started.key;
      sessionSendBack = openSendBacks.some(item => item.index > started.at);
      const safety = resolveFixSafety();
      for (const k of ['alertAtRoundCap', 'resetOnRepeatedFinding']) write(`policy · fix.${k}=${safety.value[k]} (${safety.sources[k]})\n`);
      repeatPlan = repeatedFindingPlan(comments, { enabled: safety.value.resetOnRepeatedFinding });
      if (repeatPlan.action === 'stand-down') {
        const body = buildStandDownComment({ reason: 'repeated-finding', head: prHeadSha, detail: 'Record scope-baseline: <full sha> in an operator decision comment before another repair.' });
        withMessageFile(body, file => run('gh', ['pr', 'comment', pr, ...(launch.repo ? ['--repo', launch.repo] : []), '--body-file', file], { cwd: weRoot }));
        throw new LauncherError('repeated finding: operator scope-baseline required');
      }
      // The finding comes from this same read, so the plan above and the text below see one set of comments.
      const own = await ownComments(comments);
      prContext = target && !own.some(c => CHANGES_COMMENT_RE.test(c.body ?? ''))
        ? `## PR CONTEXT (fetched by the launcher)\nTitle: ${text.title}\n${text.body}\n\n`
        : renderPrContext({ ...text, comments: own });
    }
    // Wait before the repair so failures from the previous head can join the same agent run and push.
    // The push boundary below reuses this deadline rather than starting a second wait budget.
    let firstHeldAt;
    let previousChecks;
    let previousRequired;
    let lastChecksAt;
    let completedPushReadiness;
    const awaitPreviousCi = async () => {
      if (!timingPolicy.pushAfterCi) return { action: 'push', reason: 'off' };
      if (completedPushReadiness) return completedPushReadiness;
      firstHeldAt ??= clock();
      if (previousRequired === undefined) {
        try { previousRequired = readRequired({ repo: launch.repo })?.checks ?? null; }
        catch { previousRequired = null; }
      }
      for (;;) {
        const now = clock();
        // The bound releases even when evidence is unreadable; never reset it after a poll or agent run.
        const bound = fixPushGate({ previousHeadChecks: null, requiredChecks: previousRequired, firstHeldAt, now, policy: timingPolicy });
        if (bound.action === 'push') {
          write('fix-run: previous-head CI wait bound elapsed; pushing available repair after safety checks\n');
          return bound;
        }
        if (lastChecksAt !== undefined && now - lastChecksAt < 30_000) await sleep(30_000 - (now - lastChecksAt));
        if (clock() >= bound.deadline) continue;
        lastChecksAt = clock();
        try { previousChecks = await readChecks({ repo: launch.repo, headSha: prHeadSha }); }
        catch { previousChecks = null; }
        const decision = fixPushGate({ previousHeadChecks: previousChecks, requiredChecks: previousRequired,
          firstHeldAt, now: clock(), policy: timingPolicy });
        if (decision.action === 'push') {
          if (decision.reason === 'ci-complete') completedPushReadiness = decision;
          return decision;
        }
        write(`fix-run: waiting for previous-head CI until ${decision.deadline}ms epoch; bound fallback is push\n`);
      }
    };
    const pushReadiness = timingPolicy.pushAfterCi ? await awaitPreviousCi() : null;
    const checkSuperseded = () => {
      let fresh;
      try {
        fresh = JSON.parse(run('gh', ['pr', 'view', pr, '--json', 'title,body,baseRefName,mergeable,headRefOid', ...(launch.repo ? [`--repo=${launch.repo}`] : [])],
          { cwd: weRoot, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }) || '{}');
      } catch (e) {
        // Unreadable evidence does not prove a move. The existing lane-head check still refuses a mismatch.
        writeErr(`fix-run: head re-read unavailable; retaining launch head for lane validation: ${singleLine(e?.message ?? e)}\n`);
        return;
      }
      const head = fresh?.headRefOid;
      if (typeof prHeadSha === 'string' && prHeadSha && typeof head === 'string' && head && head !== prHeadSha) {
        superseded = true;
        throw new SupersededError(`fix-run: superseded: PR head moved ${prHeadSha.slice(0, 9)} -> ${head.slice(0, 9)} during the previous-head CI wait; no agent started`);
      }
    };
    checkSuperseded();
    if (pushReadiness?.ciFailures?.length) {
      prContext += `\n## Previous-head CI failures (same repair)\n${FENCED_DATA_RULE}\n${fenceUntrusted('material', JSON.stringify(pushReadiness.ciFailures))}\n`;
    }
    const acquireWait = resolveAcquireWaitPolicy();
    write(`fix-run: lane acquire wait ${acquireWait.ms}ms (${acquireWait.source})\n`);
    const poolArgs = [
      resolve(weRoot, 'scripts', 'lane-pool.mjs'), 'acquire', ...(launch.laneRepo ? [`--repo=${launch.laneRepo}`] : []),
      `--wait-ms=${acquireWait.ms}`, '--purpose=conveyor-fix', '--json', `--session=${sessionSlug}`, ...(launch.scope ? [`--scope=${launch.scope}`] : []), `--base=${ref}`,
    ];
    const acquired = run('node', poolArgs, { cwd: weRoot });
    const lanePath = parseAcquiredLanePath(acquired);
    const laneNum = basename(lanePath).replace(/^lane-/, '');
    let releaseHolder = null;
    laneRelease = () => {
      if (releaseHolder) assertLaneLease({ lanePath, holder: releaseHolder, readLease, phase: 'release the lane' });
      return run('node', [
        resolve(weRoot, 'scripts', 'lane-pool.mjs'), 'release', ...(launch.laneRepo ? [`--repo=${launch.laneRepo}`] : []),
        `--lane=${laneNum}`, `--session=${releaseHolder || sessionSlug}`,
      ], { cwd: weRoot });
    };
    const holder = JSON.parse(acquired).holder;
    if (typeof holder !== 'string' || !holder) throw new LauncherError('fix-run: acquire returned no holder slug; refusing to start the agent');
    releaseHolder = holder;
    const gitEnv = { ...laneGitHardeningEnv(process.env), GIT_LITERAL_PATHSPECS: '1', LANE_SESSION: holder };
    const checkLane = (head, allowReset = true) => ensureLaneHead({ lanePath, prHead: head, holder, sessionSlug, ref, laneRepo: launch.laneRepo, weRoot, run, readLease, allowReset });
    const laneConfig = () => run('git', [...LANE_CONFIG_LIST_ARGS], { cwd: lanePath, env: gitEnv });
    const configBefore = laneConfig();
    const risky = riskyLaneConfig(configBefore);
    if (risky.length) throw new LauncherError(`lane git config defines command/credential/remote-rewrite keys (${risky.join(', ')}); refusing to run in it`);
    try { before = checkLane(prHeadSha).laneHead; }
    catch (e) {
      if (e instanceof LauncherError) checkSuperseded();
      throw e;
    }
    // What posts an owed hand-back. A function declaration, so the pay-only start above reaches it without a lane.
    function payments() {
    // A caller re-arming for a known head passes it: the command reads the live one itself and writes nothing when they differ.
    const rearmReview = expected => {
      try {
        return run('node', [resolve(weRoot, 'scripts', 'conveyor', 'rearm-review.mjs'), pr, ...(launch.repo ? [`--repo=${launch.repo}`] : []), ...(expected ? [`--expect-head=${expected}`] : [])], { cwd: weRoot });
      } catch (e) {
        const policy = resolveRearmRefusalPolicy();
        if (policy.mode === 'noop' && isNothingToRearmRefusal(e)) {
          write(`fix-run: PR #${pr} re-arm skipped — nothing to re-arm (review label not changes/accepted); policy fixRearmNothingToRearm=noop (source ${policy.source})\n`);
          return;
        }
        throw e;
      }
    };
    const rearm = (head, expected) => {
      // Best effort: the push already landed, and a label hiccup must never stop the re-arm (the CI-lifecycle label pass relabels it).
      try { markFixPushAwaitingCi({ repo: launch.repo, pr, head }, { run: (cmd, args) => run(cmd, args, { cwd: weRoot }), recordPush }); }
      catch (e) { writeErr(`fix-run: PR #${pr} CI hand-off failed, re-arming anyway: ${String(e?.message ?? e).split('\n')[0]}\n`); }
      return rearmReview(expected);
    };
    const postComment = body => withMessageFile(body, file => run('gh', ['pr', 'comment', pr, ...(launch.repo ? ['--repo', launch.repo] : []), '--body-file', file], { cwd: weRoot }));
    // The planner's advisory repair limit counts only the advisory mark, so a pushed repair of an open advisory
    // finding posts it before anything unlocks the next review. `debt` is what the PUSHING run recorded: the mark
    // answers only the review that repair was started for, and a CI repair, a merge of the base or an operator
    // send-back is not an advisory repair. 'newer' = a later review asks for changes; 'failed' = still owed.
    const markAdvisoryRepair = (comments, labels, debt) => {
      // The unpaid charges of pushes whose records this one replaced.
      const earlier = chargesOf(debt).filter(c => Date.now() - c.at < PENDING_REARM_MAX_AGE_MS);
      if (debt.repairKind === 'ci-heal' && !earlier.length) return 'done';
      const { note, key, names } = newestAdvisory(comments);
      // With no note at all, a record naming none still matches.
      const current = review => review === key || names(review);
      // A charge for a note that a newer one has overtaken cannot take the mark: that would answer the newer note.
      // It is recorded against its own note, which the counter reads.
      const overtaken = [
        !(debt.repairKind === 'ci-heal' || debt.merge || debt.sendBack || debt.marked) && debt.review,
        ...earlier.map(c => c.review),
      ].filter((review, i, all) => review && !current(review) && all.indexOf(review) === i);
      for (const review of overtaken) {
        const body = buildOvertakenRepairComment({ actor: launch.sessionSlug, noteKey: review });
        if (comments.some(c => isTrustedMarkerAuthor(c) && String(c?.body ?? '').trim() === body.trim())) continue;
        try { postComment(body); }
        catch {
          writeErr(`fix-run: PR #${pr} no fix-end: could not record the repair of an overtaken note; a later run posts it\n`);
          return 'failed';
        }
      }
      if (debt.repairKind !== 'ci-heal' && !current(debt.review) &&note?.outcome === ADVISORY_OUTCOMES.CHANGES) {
        writeErr(`fix-run: PR #${pr} no fix-end: a newer review asks for changes than the one this repair was started for\n`);
        return 'newer';
      }
      // The fixer may have posted the mark itself; with no note to answer, only the count tells.
      const owed = charge => current(charge.review)
        && (labels.includes('advisory:changes') || note?.outcome === ADVISORY_OUTCOMES.CHANGES)
        && !isLatestAdvisoryFindingAddressed(comments) && !(markCount(comments) > (charge.marks ?? Infinity));
      const own = !(debt.repairKind === 'ci-heal' || debt.merge || debt.sendBack || debt.marked) && owed(debt);
      if (!own && !earlier.some(owed)) return 'done';
      try {
        postComment(buildAdvisoryFixComment({ actor: launch.sessionSlug }));
      } catch {
        writeErr(`fix-run: PR #${pr} no fix-end: could not post the advisory repair mark; a later run posts it\n`);
        return 'failed';
      }
      debt.marked = true;
      delete debt.earlier; // one mark answers the review, and the other notes are recorded above
      return 'done';
    };
    // The planner orders the review of a pushed repair only from a trusted fix-end naming the current head. Only a
    // review:human pull request needs it from here: elsewhere rearm-review already hands the head back. Never throws.
    // True = nothing is owed any more (posted, or it never can be); false = a later run posts what is missing.
    let requestClosed = false;
    const postFixEnd = async (pushed, previous, debt) => {
      const repoArg = launch.repo ? [`--repo=${launch.repo}`] : [];
      let head, labels;
      for (let attempt = 0; ; attempt += 1) {
        try {
          const view = JSON.parse(run('gh', ['pr', 'view', pr, '--json', 'headRefOid,labels,state', ...repoArg], { cwd: weRoot }));
          if (view.state && view.state !== 'OPEN') { requestClosed = true; return true; }
          labels = (view.labels ?? []).map(label => label?.name ?? label);
          if (!labels.includes('review:human')) return true;
          head = view.headRefOid;
        } catch {
          writeErr(`fix-run: PR #${pr} no fix-end: the pull request could not be read after the push\n`);
          return false;
        }
        // GitHub can show the old head for a moment after a push; any other head is somebody else's.
        if (head === pushed || head !== previous || attempt >= 3) break;
        await sleep(2000);
      }
      // The head is judged first: the mark alone already lets the planner order a review.
      if (head !== pushed) {
        writeErr(`fix-run: PR #${pr} no fix-end: the head on GitHub is not the pushed head\n`);
        // Older records lack the previous head: a mismatch cannot prove somebody else pushed. Keep the debt.
        return previous != null && head !== previous;
      }
      let comments;
      try { comments = await readComments(pr, { repo: launch.repo }); }
      catch {
        writeErr(`fix-run: PR #${pr} no fix-end: the comments could not be read; a later run posts what is owed\n`);
        return false;
      }
      // The mark first: an ending that is already there does not count the repair.
      const marked = markAdvisoryRepair(comments, labels, debt);
      if (marked !== 'done') return marked === 'newer';
      // Ours may have landed though reported as failed, or the fixer posted its own, naming the short head. Read as
      // the planner reads it: an ending it would not take must not stand in for ours.
      const { fixClaimReleaseHead } = await import('../conveyor/reconcile-core.mjs');
      if (comments.some(c => isTrustedMarkerAuthor(c) && head.startsWith(fixClaimReleaseHead(String(c?.body ?? '')) ?? 'none'))) return true;
      try { postComment(borrowedFixEndBody({ who: launch.sessionSlug, head })); }
      catch {
        writeErr(`fix-run: PR #${pr} could not post the fix-end comment; a later run posts it\n`);
        return false;
      }
      return true;
    };
    // The record keeps the time of the push, so a debt nobody can pay expires with the record.
    const settlePending = (settled, sha, at, debt) => {
      if (settled) { pendingRearm.clear(launch.repo, pr); return; }
      try { pendingRearm.write(launch.repo, pr, sha, at, 'push', debt); }
      catch (e) { writeErr(`fix-run: could not record the pending re-arm: ${String(e?.message ?? e)}\n`); }
    };
    // An evidence record carries what an earlier push still owes; a repair that changed nothing must not lose it.
    const payCarried = async (record, head) => {
      if (!record?.push) { pendingRearm.clear(launch.repo, pr); return true; }
      const { at, ...debt } = record.push;
      // The record around it is younger than the push it carries: the push keeps its own seven days.
      if (Date.now() - at >= PENDING_REARM_MAX_AGE_MS) return dropDebt(head);
      debt.rearmed = true;
      const settled = await postFixEnd(head, debt.previous, debt);
      settlePending(settled, head, at, { ...debt, asks: record.asks, asksVersion: record.asksVersion });
      return settled;
    };
    const dropDebt = sha => {
      writeErr(`fix-run: PR #${pr} dropped an unfinished hand-back for ${sha}, older than 7 days\n`);
      // Said once: the record goes only when the request has been told.
      try {
        postComment(`${DROPPED_DEBT_HEADING}\n\nThe hand-back of the repair at \`${sha}\` was not finished within 7 days. Check that the current head has its review.`);
        pendingRearm.clear(launch.repo, pr);
        return true;
      } catch {
        writeErr(`fix-run: PR #${pr} could not say that the hand-back was dropped; a later run tries again\n`);
        return false;
      }
    };
    const sayDropped = () => {
      const dropped = pendingRearm.expired?.(launch.repo, pr);
      if (dropped) dropDebt(dropped.sha);
    };
    // A record without the pushing run's facts (an older launcher wrote it) is only re-armed: nothing is guessed.
    const payPush = async (record, head) => {
      const { sha, at, kind, ...facts } = record;
      const debt = typeof facts.merge === 'boolean' ? facts : null;
      if (!debt?.rearmed) rearm(head, sha);
      if (!debt) {
        writeErr(`fix-run: PR #${pr} no fix-end: the pending record does not say what repair was pushed\n`);
        pendingRearm.clear(launch.repo, pr);
        return true;
      }
      debt.rearmed = true;
      const settled = await postFixEnd(head, debt.previous, debt);
      settlePending(settled, head, at, debt);
      return settled;
    };
    // True = a newer advisory note is all that came in and the rounds are used up, the payment included.
    // `known` stands in for a thread that cannot be read again: its published rounds are a sure lower bound.
    // `heedPerson`: a person's word since the push is new work too.
    const advisoryRoundsUsed = async (pending, { known, heedPerson = false } = {}) => {
      const thread = known ?? await readComments(pr, { repo: launch.repo });
      if (heedPerson && thread.some(c => personWrote(c) && Date.parse(c.createdAt) > Number(pending.at))) return false;
      const others = thread.filter(c => !latestAdvisory([c]));
      const { ADVISORY_FIX_ROUND_CAP } = await import('../conveyor/reconcile-core.mjs');
      const used = !unseenAsks(others, pending).length
        && countCompletedAdvisoryEpisodes(thread) >= ADVISORY_FIX_ROUND_CAP;
      if (used) write(`fix-run: PR #${pr} has used its advisory repair rounds; the planner decides on the newer note\n`);
      return used;
    };
    return { rearmReview, rearm, postComment, postFixEnd, settlePending, payCarried, payPush, sayDropped, closed: () => requestClosed, advisoryRoundsUsed };
    }
    // The pay-only start: an ordinary fixer's fix-begin asks for the owed hand-back before any repair.
    async function payOnlyDebt() {
      const { rearmReview, payCarried, payPush, sayDropped, closed, advisoryRoundsUsed } = payments();
      sayDropped();
      const pending = pendingRearm.read(launch.repo, pr);
      if (!pending) return { code: 0, paid: null };
      const view = JSON.parse(run('gh', ['pr', 'view', pr, '--json', 'headRefOid,mergeable,statusCheckRollup,reviewDecision', `--repo=${launch.repo}`], { cwd: weRoot }));
      const head = view.headRefOid;
      if (pending.sha !== head) return { code: 0, paid: null };
      const comments = await readComments(pr, { repo: launch.repo });
      const sentBack = openOperatorSendBacks({ comments, headRefOid: head }).length > 0;
      // Evidence that did not close its request goes through a repair again.
      if (pending.kind === 'evidence' && sentBack) return { code: 0, paid: null };
      // Anything that makes this start more than the repair already pushed.
      // A check list at its cap of 100 rows may not be whole, so it counts as new work.
      const checks = view.statusCheckRollup ?? [];
      const askedSince = unseenAsks(comments, pending).length > 0;
      // New work besides a request for changes: the advisory limit says nothing about it.
      const otherJob = sentBack || view.mergeable === 'CONFLICTING' || view.reviewDecision === 'CHANGES_REQUESTED'
        || checks.length >= 100 || collapseRollupToLatestPerName(checks).some(isFailedCheckRow)
        || comments.some(c => personWrote(c) && Date.parse(c.createdAt) > Number(pending.at));
      // A carried push past its seven days is dropped, not paid: the asking fixer is told of no payment.
      const lapsed = pending.kind === 'evidence' && Date.now() - pending.push?.at >= PENDING_REARM_MAX_AGE_MS;
      let settled;
      if (pending.kind === 'evidence') { rearmReview(pending.sha); settled = await payCarried(pending, head); }
      else settled = await payPush(pending, head);
      let atLimit = false;
      if (settled && !lapsed && askedSince && !otherJob && !closed()) {
        try { atLimit = await advisoryRoundsUsed(pending, { heedPerson: true }); }
        catch {
          writeErr(`fix-run: PR #${pr} the comments could not be read again; counting from the earlier read\n`);
          atLimit = await advisoryRoundsUsed(pending, { known: comments, heedPerson: true });
        }
      }
      return { code: 0, paid: lapsed ? null : settled, newJob: !atLimit && (otherJob || askedSince || closed()), ...(atLimit && { atLimit }) };
    }
    const { rearmReview, rearm, postComment, postFixEnd, settlePending, payCarried, payPush, sayDropped, closed, advisoryRoundsUsed } = payments();
    // Recover only at the recorded tip. An evidence marker precedes publication, so it alone cannot prove that
    // publication succeeded: unresolved requests must go through the agent/evidence path again.
    sayDropped();
    const pending = pendingRearm.read(launch.repo, pr);
    const pendingEvidence = pending?.kind === 'evidence';
    const recoverPending = pending?.sha === before && (!pendingEvidence || !openOperatorSendBacks({
      comments: await readComments(pr, { repo: launch.repo }), headRefOid: prHeadSha,
    }).length);
    if (recoverPending) {
      // What came in while the debt was open is this start's own job: a request for changes the pushing run did not
      // see, a CI repair or a merge of the base. Finishing the earlier push must not stand in for it.
      const askedSince = unseenAsks(await readComments(pr, { repo: launch.repo }), pending).length > 0;
      const newJob = askedSince || launch.repairKind === 'ci-heal' || Boolean(mergeOnto);
      let settled = true;
      if (pendingEvidence) { rearmReview(pending.sha); settled = await payCarried(pending, before); }
      else settled = await payPush(pending, before);
      // A newer request for changes wins even when posting still fails. A CI repair or a merge waits for the payment,
      // because its push would replace the record.
      // The planner checked the advisory limit before the payment above added to the count. A newer advisory note
      // alone does not start a second repair past it: the planner, which knows of extra rounds, orders that one.
      let atLimit = false;
      if (askedSince && !closed() && launch.repairKind !== 'ci-heal' && !mergeOnto) atLimit = await advisoryRoundsUsed(pending);
      if (!newJob || atLimit || closed() || (!settled && !askedSince)) {
        const result = `PR #${pr} (${pendingEvidence ? 'evidence already posted for' : 'already pushed'} ${before.slice(0, 9)}; re-armed review:pending after a failed earlier re-arm)`;
        outcome = pendingEvidence || !settled ? FIX_RUN_OUTCOME.NO_CHANGE : FIX_RUN_OUTCOME.PUSHED;
        reason = !settled ? 'the comments of an earlier push are still owed'
          : pendingEvidence ? 'finished an earlier evidence re-arm' : 'finished an earlier push';
        write(`fix-run: PR #${pr} finished - ${result}\n`);
        return { code: 0, result };
      }
      write(`fix-run: PR #${pr} finished an earlier push; repairing what came in since\n`);
    }
    const provider = await resolveProvider(launch.provider);
    const git = (...args) => run('git', [...HARDENED_GIT_ARGS, ...args], { cwd: lanePath, env: gitEnv });
    // Never let git open a lane path to stage it: `git add` and `commit -- paths` run with OUR read access, not the
    // sandbox's, and re-open each path after any check. Each path's bytes are read through laneStageEntry's one checked
    // descriptor into a private copy under the lane's .git (the sandbox cannot write there, so nothing can be swapped in),
    // and `git add` runs with that copy as its work tree, so git's own conversions (eol, keeping CRLF a file already has in
    // the index, working-tree-encoding, core.fileMode) apply as they would to the lane file; .gitattributes comes from the
    // copy or, where unchanged, the index. Every path is read and checked before git runs, so a refusal leaves nothing in
    // the object store. The total read is capped as each file is read. The commit takes the index only.
    // (A file the sandbox cannot read could also be RENAMED into the lane with one link, but a rename needs write access to
    // its source directory, and the sandbox's deny-read paths — codex-delivery-provider.mjs#defaultDeliveryDenyPaths —
    // lie outside its writable roots, so that is a hardlink-only problem here.)
    const stageLaneFiles = (paths) => {
      const gitDir = git('rev-parse', '--absolute-git-dir').trim();
      if (!gitDir) throw new LauncherError('cannot resolve the lane git directory to stage from');
      const copy = realpathSync(mkdtempSync(join(gitDir, 'fix-run-stage-')));
      try {
        const files = [], links = [], removed = [], refused = [];
        let total = 0;
        for (const path of paths) {
          // Evidence paths reach here only for removal (including unmerged index stages). Do not read a copy recreated after status (or its rename):
          // the index must lose the old blob even while the new evidence remains on disk for the later read.
          if (path === '.fix-evidence.md') { removed.push(path); continue; }
          const dest = resolve(copy, path);
          const e = dest.startsWith(copy + sep) ? stageEntry(lanePath, path) : null;
          if (!e) refused.push(path);
          else if (e.missing) removed.push(path);
          // Capped as each file is read, never after: sparse files (`truncate -s 64M f{1..1000}`) cost the agent no disk but
          // would each cost us a zero-filled buffer, so at most STAGE_MAX_BYTES plus the one file just read is ever held.
          else if ((total += e.data.length) > STAGE_MAX_BYTES) throw new LauncherError(`refusing to stage over ${STAGE_MAX_BYTES} bytes of agent-written files`);
          else (e.mode === '120000' ? links : files).push([path, dest, e]);
        }
        if (refused.length) throw new LauncherError(`refusing to stage ${refused.slice(0, 5).join(', ')}: a hardlinked, non-regular, out-of-lane or over-${BLOB_MAX_BYTES}-byte file`);
        // Regular files first, symlinks last, and every parent checked by realpath: a copy written through a symlink it
        // created itself (`X -> /elsewhere` then `x/y`, one entry on a case-insensitive filesystem) would write outside it.
        for (const [path, dest, e] of [...files, ...links]) {
          mkdirSync(dirname(dest), { recursive: true });
          const parent = realpathSync(dirname(dest));
          if (parent !== copy && !parent.startsWith(copy + sep)) throw new LauncherError(`refusing to stage ${path}: its staging copy leaves the copy directory`);
          if (e.mode === '120000') symlinkSync(e.data, dest);
          else writeFileSync(dest, e.data, { mode: e.mode === '100755' ? 0o755 : 0o644, flag: 'wx' });
        }
        // Mode 0 drops every index stage of a deleted path or conflicted evidence artifact, preserving its worktree.
        if (removed.length) run('git', [...HARDENED_GIT_ARGS, 'update-index', '-z', '--index-info'], { cwd: lanePath, env: gitEnv, input: removed.map(path => `0 ${'0'.repeat(before.length)}\t${path}\0`).join('') });
        // `-f`: these paths come from the lane's own status, which already applied every ignore rule; the copy lacks the
        // lane's unchanged .gitignore files, so a negation there (`!keep.tmp`) would otherwise be lost.
        const added = [...files, ...links].map(([path]) => path);
        if (added.length) run('git', [...HARDENED_GIT_ARGS, `--git-dir=${gitDir}`, `--work-tree=${copy}`, 'add', '-f', '--', ...added], { cwd: copy, env: gitEnv });
      } finally { rmSync(copy, { recursive: true, force: true }); }
      // The index now holds the copy's stat data; refresh it against the lane so `merge --abort` does not refuse. A refresh
      // only compares (it stores no object): a file swapped into the lane now is hashed in memory at most, never committed.
      // `-q`, `--unmerged` and `--ignore-missing` apply only to the options after them, so they come first.
      git('update-index', '-q', '--unmerged', '--ignore-missing', '--refresh');
    };
    const trailer = launch.provider === 'antigravity' ? 'Co-Authored-By: Antigravity (gemini-4-argon) <noreply@google.com>'
      : (await import('./deliver-item-wrapper.mjs')).coAuthorTrailerFor(launch.provider);
    const mergeHeadPath = () => git('rev-parse', '--git-path', 'MERGE_HEAD').trim();
    const inMerge = () => { const path = mergeHeadPath(); return !!path && fileExists(resolve(lanePath, path)); };
    const commitMerge = () => {
      // A merge leaves HEAD at the acquired PR tip until commit, including after conflict resolution.
      checkLane(before, false);
      git('commit', '--no-edit', '--trailer', trailer);
      const mergedHead = git('rev-parse', '--verify', 'HEAD').trim();
      if (!mergedHead || git('rev-parse', '--verify', `${mergedHead}^1`).trim() !== before) {
        throw new LauncherError('launcher merge first parent does not match the pinned PR head; refusing to continue');
      }
      return mergedHead;
    };
    const blob = (oid) => run('git', [...HARDENED_GIT_ARGS, 'cat-file', 'blob', oid], { cwd: lanePath, env: gitEnv, maxBuffer: BLOB_MAX_BYTES });
    // Index entries for exactly `path` (a pathspec could also match other names, e.g. one holding `*`).
    const indexEntries = (path) => git('ls-files', '-s', '-z', '--', path).split('\0')
      .map(entry => /^(\d+) ([0-9a-f]+) ([0-3])\t([\s\S]*)$/.exec(entry))
      .filter(m => m && OID_RE.test(m[2]) && m[4] === path)
      .map(m => ({ mode: m[1], oid: m[2], stage: m[3] }));
    const removeMergeEvidence = () => {
      // Drop every index stage, even for clean tracked evidence absent from porcelain. Never touch its worktree bytes.
      run('git', [...HARDENED_GIT_ARGS, 'update-index', '-z', '--index-info'], {
        cwd: lanePath, env: gitEnv, input: `0 ${'0'.repeat(before.length)}\t.fix-evidence.md\0`,
      });
      if (indexEntries('.fix-evidence.md').length) throw new LauncherError('conflict unresolved in .fix-evidence.md: index removal failed');
    };
    let preparedHead = before;
    // Keep Git's marker allocation bounded (2.43 overflows its int parser on e.g. 99999999999).
    // Oversized attributes use the normal width 7; preserve the tracked attributes and restore local overrides.
    const MAX_MARKER_SIZE = 1024;
    const boundedMarkerPaths = new Set();
    const mergeWithBoundedMarkers = (target) => {
      const inspect = (args, input) => {
        // Decode only after checking round-trip fidelity. Replacement decoding could target a different path,
        // and downstream conflict handling also needs UTF-8 paths. Refuse unsupported names before merging.
        const bytes = Buffer.from(run('git', [...HARDENED_GIT_ARGS, ...args], { cwd: lanePath, env: gitEnv, input, encoding: null, maxBuffer: BLOB_MAX_BYTES }));
        const text = bytes.toString('utf8');
        if (!Buffer.from(text).equals(bytes)) throw new LauncherError('cannot bound conflict markers: non-UTF-8 path bytes; rename these paths to UTF-8 before retrying');
        return text;
      };
      const paths = [...new Set((inspect(['ls-tree', '-r', '--name-only', '-z', 'HEAD']) + inspect(['ls-tree', '-r', '--name-only', '-z', `origin/${target}`])).split('\0').filter(Boolean))];
      // Repository-sized path lists exceed ARG_MAX; keep argv fixed and preserve every path byte through NUL stdin.
      const input = paths.join('\0') + '\0';
      if (paths.length) for (const source of [[], [`--source=origin/${target}`]]) {
        const attrs = inspect(['check-attr', ...source, '-z', '--stdin', 'conflict-marker-size'], input).split('\0');
        for (let i = 0; i + 2 < attrs.length; i += 3) if (Math.abs(Number.parseInt(attrs[i + 2], 10)) > MAX_MARKER_SIZE) boundedMarkerPaths.add(attrs[i]);
      }
      if (!boundedMarkerPaths.size) return git('merge', '--no-commit', '--no-ff', `origin/${target}`);
      const path = resolve(lanePath, git('rev-parse', '--git-path', 'info/attributes').trim());
      let original = null;
      try {
        const stat = nodeFs.lstatSync(path);
        if (!stat.isFile() || stat.nlink !== 1) throw new LauncherError('cannot bound conflict markers: info/attributes must be a single-link regular file; restore it before retrying');
        original = readFileSync(path);
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
      // C-quote bytes and escape glob metacharacters: even whitespace/newline/glob-bearing paths match literally.
      const rules = [...boundedMarkerPaths].map(p => {
        const literal = '/' + p.replace(/[\\*?\[\]]/g, '\\$&');
        const rule = '"' + [...Buffer.from(literal)].map(b => '\\' + b.toString(8).padStart(3, '0')).join('') + '" conflict-marker-size=7\n';
        // Git 2.43 ignores attribute lines at its 2048-byte buffer limit. Never let a safety rule be ignored.
        if (Buffer.byteLength(rule) >= 2048) throw new LauncherError('cannot bound conflict markers: literal override exceeds Git attribute line limit; shorten paths or reduce conflict-marker-size before retrying');
        return rule;
      }).join('');
      write(`fix-run: conflict-marker-size exceeds ${MAX_MARKER_SIZE} in ${boundedMarkerPaths.size} path(s); using width 7 for this merge\n`);
      try {
        writeFileSync(path, Buffer.concat([original ?? Buffer.alloc(0), Buffer.from('\n' + rules)]));
        return git('merge', '--no-commit', '--no-ff', `origin/${target}`);
      } finally {
        if (original === null) rmSync(path); else writeFileSync(path, original);
      }
    };
    let unmerged = [];
    let mergePrompt = '';
    if (target) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(target)) throw new LauncherError(`invalid merge ref: ${target}`);
      checkLane(before, false);
      git('check-ref-format', '--branch', target);
      git('fetch', 'origin', target);
      // Runs from the catch after the agent may have rewritten the lane config: `merge --abort` checks files out through
      // any smudge filter, so re-verify the config first and, on a mismatch, leave the lane to be discarded instead.
      abortMerge = () => {
        assertLaneLease({ lanePath, holder, readLease, phase: 'abort merge' });
        if (!inMerge()) return;
        checkLane(before, false);
        const now = laneConfig();
        if (now !== configBefore || riskyLaneConfig(now).length) throw new LauncherError('lane git config changed; not running merge --abort in it');
        git('merge', '--abort');
      };
      checkLane(before, false);
      try { mergeWithBoundedMarkers(target); }
      catch (e) {
        let conflicts = unmergedPaths(git('status', '--porcelain=v1', '-z'));
        if (!inMerge() || !conflicts.length) throw e;
        // Root evidence is removed from the merge index, never resolved as content. All conflict consumers inherit this.
        conflicts = conflicts.filter(c => c.path !== '.fix-evidence.md');
        // Only a text both-modified/both-added conflict can be resolved by editing one file. Anything else (binary,
        // modify/delete, rename) is aborted BEFORE the agent runs and recorded as failed; after ROUTED_CODEX_MAX_UNPRODUCTIVE such
        // consecutive unproductive runs on the same head, the next repair falls back to Claude.
        const kinds = binaryConflictPaths(git, conflicts.map(c => c.path));
        const bad = conflicts.filter(c => !EDITABLE_CONFLICT_CODES.has(c.code) || kinds.has(c.path));
        if (bad.length) {
          abortMerge();
          throw new LauncherError(`conflict not resolvable by editing files: ${bad.map(c => `${c.path}(${kinds.has(c.path) ? `${c.code} ${kinds.get(c.path)}` : c.code})`).join(', ')}`);
        }
        unmerged = conflicts.map(c => c.path);
      }
      if (!unmerged.length && inMerge()) {
        removeMergeEvidence();
        preparedHead = commitMerge();
      }
      if (unmerged.length) mergePrompt = `The launcher has ALREADY started git merge origin/${target}; the conflicted files are: ${unmerged.join(', ')}. Resolve them by editing the files only. Do NOT run any git command that writes (merge, add, commit, checkout, reset, stash, rebase) — the sandbox forbids .git writes; the launcher stages and commits after you exit.\n\n`;
    }
    // Capture emitted widths before the agent runs: the merge itself may already have changed .gitattributes. Widths come
    // from the `conflict-marker-size` attribute (merged tree and HEAD, as for `merge` above; unspecified is git's 7) and
    // from every opening marker line in the file at least 7 wide: these UU/AA conflicts open with
    // HEAD, and a criss-cross merge's virtual base nests wider ones. The attribute covers a file the UTF-8 read cannot decode.
    const attrSizes = new Map(unmerged.map(path => [path, new Set()]));
    if (unmerged.length) for (const source of [[], ['--source=HEAD']]) {
      const attrs = git('check-attr', ...source, '-z', 'conflict-marker-size', '--', ...unmerged).split('\0');
      for (let i = 0; i + 2 < attrs.length; i += 3) {
        const sizes = attrSizes.get(attrs[i]);
        if (!sizes) continue;
        if (boundedMarkerPaths.has(attrs[i])) sizes.add(7);
        if (/^[1-9]\d{0,8}$/.test(attrs[i + 2]) && Number(attrs[i + 2]) <= MAX_MARKER_SIZE) { sizes.add(Number(attrs[i + 2])); continue; }
        // Anything else (unspecified, `+10`, `10x`, an out-of-range number): git's own parse may give 7 or the leading
        // number, so scan for both rather than guess.
        sizes.add(7);
        const lead = Number.parseInt(attrs[i + 2], 10);
        if (lead > 0 && lead <= MAX_MARKER_SIZE) sizes.add(lead);
      }
    }
    const markerSizes = new Map(unmerged.map(path => {
      const text = readFile(join(lanePath, path), lanePath);
      // Fail closed: scanning '' for widths would silently miss a nested (wider) marker the file really holds.
      if (text == null) throw new LauncherError(`cannot read conflicted file ${path} (not a regular lane file, or over ${BLOB_MAX_BYTES} bytes)`);
      const sizes = new Set(attrSizes.get(path));
      for (const match of text.matchAll(/^(<{7,}) [^\r\n]*$/gm)) sizes.add(match[1].length);
      if (!sizes.size) sizes.add(7);
      // The index stages (1 base, 2 ours, 3 theirs) are the baseline: marker-shaped lines they carry may be content.
      const stages = Object.fromEntries(indexEntries(path).filter(e => e.stage !== '0').map(e => [e.stage, blob(e.oid)]));
      return [path, { sizes, allowance: markerAllowance(sizes, { base: stages[1], ours: stages[2], theirs: stages[3] }) }];
    }));
    let spawned;
    if (repeatPlan.action === 'reset') {
      if (target) throw new LauncherError('repeated finding: resolve base conflict before scope reset');
      const scope = String(launch.scope ?? '').split(',').map(p => p.trim().replace(/^[a-z][\w-]*:/i, '')).filter(Boolean);
      let reset;
      // Provider resolution awaited above: a reset must still own the pinned lane before any tree writes.
      checkLane(before, false);
      try { reset = applyScopeReset({ ...repeatPlan, scope, git }); }
      catch {
        const body = buildStandDownComment({ reason: 'repeated-finding', head: prHeadSha,
          detail: 'Scope reset could not be proven or replayed safely; operator intervention required.' });
        withMessageFile(body, file => run('gh', ['pr', 'comment', pr, ...(launch.repo ? ['--repo', launch.repo] : []), '--body-file', file], { cwd: weRoot }));
        throw new LauncherError('repeated finding: scope reset refused');
      }
      finalMessage = `repeated finding: restored scope-baseline ${reset.baseline} plus ${reset.replay.length} in-scope commits`;
      write(`fix-run: ${finalMessage}\n`);
    } else try {
      checkLane(unmerged.length ? before : preparedHead, !target);
      const heartbeat = setInterval(() => {
        try {
          if (readLease(lanePath)?.holder === holder) renewLease({ lanePath, holder });
        } catch { /* Renewal is best-effort; the ownership guards still refuse mutations. */ }
      }, heartbeatMs);
      heartbeat.unref();
      try {
        let admission;
        if (launch.provider === 'antigravity') {
          let item;
          try { item = launch.item ? await loadFixItem(launch.item) : {}; } catch { item = null; }
          admission = item && deriveAgyFixAdmission(item, { ...launch, repo: launch.claimRepo ?? 'we' });
        }
        spawned = await provider.spawn({
          ...admission,
          taskKind: launch.taskKind, usageTaskKind: launch.repairKind === 'ci-heal' ? 'ci-heal' : launch.taskKind, repo: launch.repo, pr, caller: 'fix-run.mjs',
          sessionId: undefined, prompt: renderNoPromptCommandRules(mergePrompt + (launch.repairKind === 'ci-heal'
            ? SANDBOX_PREAMBLE.replace(/The reviewer's finding[\s\S]*?authoritative ask\.\n/, 'The failing checks and tests are in the CI FAILURE CONTEXT section below.\n')
            : SANDBOX_PREAMBLE) + (openSendBacks.length
            ? `## Required fix-evidence citations\nCopy these keys into .fix-evidence.md and replace each <file:line> with a changed, tracked file and its line at HEAD.\n${FENCED_DATA_RULE}\n${fenceUntrusted('material', renderRequiredCitations(openSendBacks))}\n\n`
            : '') + prContext + brief, launch.repairKind === 'ci-heal' ? 'ci-heal' : 'fix'), lane: laneNum, sessionSlug, item: launch.item ?? '', attemptTag: '',
          ...(launch.model ? { model: launch.model } : {}), ...(launch.effort ? { effort: launch.effort } : {}),
        }, { resolveLane: () => lanePath, ...(launch.provider === 'codex' ? {
          spawnAgent: async (...args) => {
            try {
              const result = await spawnCodex(...args);
              finalMessage = agentFinalMessage(result);
              return result;
            } catch (e) { finalMessage = agentFinalMessage(e); throw e; }
          },
        } : {}) });
      } finally {
        clearInterval(heartbeat);
      }
    } catch (e) {
      finalMessage = agentFinalMessage(e) || finalMessage;
      throw e;
    }
    finalMessage = agentFinalMessage(spawned) || finalMessage;
    assertLaneLease({ lanePath, holder, readLease, phase: 'push or stage files' });
    const configAfterAgent = laneConfig();
    if (configAfterAgent !== configBefore || riskyLaneConfig(configAfterAgent).length) throw new LauncherError('lane git config changed while the agent ran; refusing to push');
    const statusAfterAgent = git('status', '--porcelain=v1', '-z', '--untracked-files=all');
    const paths = changedPaths(statusAfterAgent);
    if (inMerge()) {
      // Every conflicted path is a text UU/AA conflict (checked above), so it must still exist as a regular file in the
      // lane with no conflict markers; a missing, symlinked, hardlinked or escaping path counts as unresolved.
      const unresolved = unmerged.filter(path => {
        if (!fileExists(join(lanePath, path))) return true;
        const text = readFile(join(lanePath, path), lanePath);
        // Every marker kind (incl. a lone separator or diff3 base line) at this file's captured width; see hasLeftoverMarkers.
        if (text == null) return true;
        const { sizes, allowance } = markerSizes.get(path);
        return hasLeftoverMarkers(text, sizes, allowance);
      });
      const refuse = (paths) => {
        abortMerge();
        throw new LauncherError(`conflict unresolved in ${paths.join(', ')}: ${finalMessage || 'agent committed nothing'}`);
      };
      if (unresolved.length) refuse(unresolved);
      const stage = [...new Set([...unmerged.filter(path => isStageable(path)), ...unstagedPaths(statusAfterAgent)])]
        .filter(path => path !== '.fix-evidence.md');
      stageLaneFiles(stage);
      removeMergeEvidence();
      // Scan what will be COMMITTED too: staging applies .gitattributes (which the agent can write), so a file saved
      // under e.g. working-tree-encoding=UTF-16LE hides its markers from the UTF-8 read above but not from its staged blob.
      const unresolvedStaged = unmerged.filter(path => {
        const entries = indexEntries(path);
        if (entries.length !== 1 || entries[0].stage !== '0' || !REGULAR_MODES.has(entries[0].mode)) return true;
        const { sizes, allowance } = markerSizes.get(path);
        return hasLeftoverMarkers(blob(entries[0].oid), sizes, allowance);
      });
      if (unresolvedStaged.length) refuse(unresolvedStaged);
      commitMerge();
    } else if (paths.length) {
      const supplied = join(lanePath, '.fix-commit-msg.txt');
      const own = fileExists(supplied) ? readFile(supplied, lanePath) : null; // null for a symlink: ignore it
      const message = own?.trim() ? own.slice(0, 4000) : `fix(PR #${pr}): ${finalMessage.split('\n')[0] || 'apply review finding'}`;
      stageLaneFiles(paths);
      // No pathspec: `commit -- <paths>` would re-read those paths from the worktree, undoing what was staged above.
      withMessageFile(`${message.trim()}\n\n${trailer}\n`, file => git('commit', '-F', file));
    }
    const after = run('git', ['rev-parse', 'HEAD'], { cwd: lanePath }).trim();
    let evidenceText = null, evidencePersisted = false;
    try { evidenceText = readFile(join(lanePath, '.fix-evidence.md'), lanePath); }
    catch (e) { writeErr(`fix-run: could not read fix evidence: ${singleLine(e?.message ?? e)}\n`); }
    if (evidenceText != null) {
      const repoKey = String(launch.claimRepo ?? launch.repo ?? 'we').replace(/[^\w.-]/g, '_');
      try { await persistEvidence({ repoKey, pr, text: evidenceText }); evidencePersisted = true; }
      catch (e) { writeErr(`fix-run: could not persist fix evidence: ${singleLine(e?.message ?? e)}\n`); }
    }
    const allItems = () => openSendBacks.flatMap(item => sendBackItems(item).map(({ n }) => `${item.id}#${n}`));
    const baseRef = String(prHead.baseRefName ?? '').trim();
    let changedAtHead = null;
    const verifyCitation = ({ path, line }) => {
      try {
        if (!baseRef) return false;
        if (changedAtHead === null) {
          const mergeBase = git('merge-base', `origin/${baseRef}`, 'HEAD').trim();
          if (!OID_RE.test(mergeBase)) return false;
          changedAtHead = new Set(git('diff', '--name-only', '-z', `${mergeBase}..HEAD`).split('\0').filter(Boolean));
        }
        if (!changedAtHead.has(path)) return false;
        const entry = /^(\d{6}) blob ([0-9a-f]+)\t([^\0]+)\0$/.exec(git('ls-tree', '-z', 'HEAD', '--', path));
        if (!entry || !REGULAR_MODES.has(entry[1]) || !OID_RE.test(entry[2]) || entry[3] !== path) return false;
        const text = blob(`HEAD:${path}`);
        const lineCount = text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
        return line >= 1 && line <= lineCount;
      } catch { return false; }
    };
    const postEvidence = async head => {
      if (launch.repairKind === 'ci-heal') return { posted: false, missing: [] };
      try {
        const comments = await readComments(pr, { repo: launch.repo });
        openSendBacks = openOperatorSendBacks({ comments, headRefOid: prHeadSha });
        if (evidenceText != null && !evidencePersisted) return { posted: false, missing: allItems(), reason: 'fix evidence persistence failed' };
        if (!openSendBacks.length) return { posted: false, missing: [] };
        if (!evidenceText) return { posted: false, missing: allItems() };
        const evidence = buildFixEvidenceComment({ openSendBacks, evidenceText, head, verifyCitation });
        if (!evidence.ok) return { posted: false, missing: evidence.missing };
        // Fail closed if the debt cannot be saved. Posting can close the last request, removing the retry trigger.
        if (after === before) {
          // This record takes the place of an unpaid push's: the push travels with it.
          const held = pendingRearm.read(launch.repo, pr);
          const { sha, kind, push: carried, ...facts } = held?.sha === head ? held : {};
          const push = kind === 'evidence' ? carried : typeof facts.merge === 'boolean' ? facts : null;
          pendingRearm.write(launch.repo, pr, head, Date.now(), 'evidence', { ...sessionThread, ...(push && { push }) });
        }
        withMessageFile(evidence.body, file => run('gh', ['pr', 'comment', pr, ...(launch.repo ? ['--repo', launch.repo] : []), '--body-file', file], { cwd: weRoot }));
        return { posted: true, missing: [] };
      } catch (e) {
        writeErr(`fix-run: could not post fix evidence: ${singleLine(e?.message ?? e)}\n`);
        return { posted: false, missing: allItems(), reason: 'fix evidence comment read or post failed' };
      }
    };
    let result;
    if (after === before) {
      outcome = FIX_RUN_OUTCOME.NO_CHANGE; reason = finalMessage || 'agent committed nothing';
      const evidence = await postEvidence(after);
      if (openSendBacks.length || evidence.reason) {
        if (evidence.posted) {
          rearmReview(after);
          await payCarried(pendingRearm.read(launch.repo, pr), before);
          reason = `evidence posted for send-back(s) ${openSendBacks.map(item => item.id).join(', ')}; review re-armed: ${finalMessage}`;
        } else {
          outcome = FIX_RUN_OUTCOME.NO_CHANGE_UNPROVEN;
          reason = evidence.reason ?? `missing or unverified fix evidence: ${evidence.missing.join(', ')}`;
        }
      }
      if (launch.repairKind !== 'ci-heal' && !openSendBacks.length && !evidence.reason) {
        try {
          // Absence of send-backs proves nothing about the outstanding review finding. Re-read the operator
          // window and live forge holds while the lane is still owned, immediately before terminal emission.
          const comments = await readComments(pr, { repo: launch.repo });
          if (!Array.isArray(comments) || rearmWindow(comments).resumeHead !== before) {
            throw new Error('no current operator-authorized first resume at this head');
          }
          const repo = launch.repo ?? ghRepoSlug('we');
          const snapshot = await readNoCodeSnapshot({ repo, pr, cwd: weRoot });
          const authorization = noCodeOwedAuthorization({ comments, liveHead: snapshot?.headRefOid,
            labels: snapshot?.labels?.map(l => l?.name), reviews: snapshot?.reviews });
          if (!authorization.allowed) throw new Error(authorization.reason);
          reason = String(reason ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
          const emission = emitNoCodeOwedStandDown({ repo, pr: Number(pr), head: before, runId, claimId: holder, reason: singleLine(reason) }, {
            readState: () => {
              const state = probeLaneHead({ lanePath, pr, repo: launch.repo, holder, run, readLease });
              return { head: state.laneHead, prHead: state.prHead, clean: state.clean, claimId: state.lease?.holder };
            }, write,
          });
          if (!emission.emitted) write(`fix-run: ${emission.reason}\n`);
        } catch (e) {
          // Withholding terminal evidence cannot fall through to a same-head rearm.
          write(`fix-run: no-code evidence withheld; operator inspection required: ${singleLine(e?.message ?? e)}\n`);
        }
      }
      result = `${outcome} (${singleLine(reason)}; claim released, PR is re-planned)`;
    } else {
      if (timingPolicy.pushAfterCi) await awaitPreviousCi();
      // Defense in depth (config was already re-checked right after the agent): this push runs outside the sandbox with
      // our credentials, so refuse again if the repo-local config (remote URL, sshCommand, insteadOf, credential helper, includes...) changed or is now
      // risky, and run the push with the code-running keys pinned inert (env, so no gap after the check) and no hooks.
      const configAfter = laneConfig();
      if (configAfter !== configBefore || riskyLaneConfig(configAfter).length) {
        throw new LauncherError('lane git config changed while the agent ran; refusing to push');
      }
      // Record the owed re-arm BEFORE the push (best effort): a crash anywhere after the push must not lose it.
      const pushedAt = Date.now();
      const debt = { previous: before, review: sessionReview, repairKind: launch.repairKind ?? null, merge: Boolean(launch.mergeOnto), sendBack: sessionSendBack, ...sessionThread };
      // Every unpaid note is carried over, once each; its seven-day lifetime starts at its own push.
      // `rearmed` is written only after a push landed.
      const held = pendingRearm.read(launch.repo, pr);
      const prior = held?.kind === 'evidence' ? held.push : held;
      const unpaid = chargesOf(prior);
      if (prior?.rearmed && prior.merge === false && !prior.sendBack && !prior.marked && prior.repairKind !== 'ci-heal') {
        unpaid.push({ review: prior.review, marks: prior.marks, at: prior.at });
      }
      const carried = [...new Map(unpaid.filter(c => pushedAt - c.at < PENDING_REARM_MAX_AGE_MS).map(c => [c.review, c])).values()];
      if (carried.length) debt.earlier = carried.length === 1 ? carried[0] : carried;
      try { pendingRearm.write(launch.repo, pr, after, pushedAt, 'push', debt); } catch (e) { writeErr(`fix-run: could not record the pending re-arm: ${String(e?.message ?? e)}\n`); }
      assertLaneLease({ lanePath, holder, readLease, phase: 'push' });
      run('git', [...HARDENED_GIT_ARGS, 'push', '--no-verify', 'origin', `HEAD:refs/heads/${ref}`], { cwd: lanePath, env: gitEnv }); // never --force
      await postEvidence(after);
      rearm(after);
      debt.rearmed = true;
      settlePending(await postFixEnd(after, before, debt), after, pushedAt, debt);
      result = `PR #${pr} (pushed ${after.slice(0, 9)}, re-armed review:pending)`;
      outcome = FIX_RUN_OUTCOME.PUSHED; reason = finalMessage || `pushed ${after.slice(0, 9)}`;
    }
    write(`fix-run: PR #${pr} finished - ${result}\n`);
    return { code: 0, result };
  } catch (e) {
    writeErr(`fix-run: PR #${pr} FAILED: ${String(e?.message ?? e)}\n`);
    outcome = e instanceof LeaseLostError ? FIX_RUN_OUTCOME.LEASE_LOST : FIX_RUN_OUTCOME.FAILED;
    reason = `${childFailureReason(e)}${finalMessage && !String(e?.message).includes(finalMessage) ? `: ${finalMessage}` : ''}`;
    if (e instanceof LeaseLostError) reason = `lease-lost: ${reason.replace(/^fix-run:\s*/, '')}`;
    if (!finalMessage && e instanceof LauncherError) {
      finalMessage = e.message;
    }
    if (!(e instanceof LeaseLostError)) {
      try { abortMerge?.(); } catch (abortError) { writeErr(`fix-run: merge abort failed: ${abortError.message}\n`); }
    }
    return { code: 1, result: null };
  } finally {
    if (!payOnly) removePrompt(launch.promptFile); // one-shot, untrusted text: gone on every exit, success or not
    try { laneRelease?.(); } catch (e) { writeErr(`fix-run: lane release failed: ${String(e?.message ?? e)}\n`); }
    await settle();
  }
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  if (process.argv.includes('--probe-lane-head')) {
    try {
      const flags = Object.fromEntries(process.argv.slice(2).filter(a => a.includes('=')).map(a => {
        const i = a.indexOf('='); return [a.slice(2, i), a.slice(i + 1)];
      }));
      if (!flags['lane-path'] || !flags.pr) throw new Error('--lane-path and --pr are required');
      console.log(JSON.stringify(probeLaneHead({ lanePath: resolve(flags['lane-path']), pr: flags.pr,
        repo: flags.repo, holder: flags.holder }), null, 2));
    } catch (e) { console.error(`fix-run: probe failed: ${e.message}`); process.exitCode = 1; }
  } else if (process.argv.includes('--pay-debt')) {
    const flag = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    // Only the last line of stdout is the answer; everything said along the way goes to stderr.
    const toErr = line => process.stderr.write(line);
    const { code, paid, newJob, atLimit } = await runFixCli([], { payOnly: { pr: flag('pr'), repo: flag('repo'), who: flag('who') }, write: toErr });
    console.log(JSON.stringify({ paid: paid ?? null, newJob: newJob ?? false, ...(atLimit && { atLimit }) }));
    process.exitCode = code;
  } else {
    const { code } = await runFixCli(process.argv.slice(2));
    process.exitCode = code;
  }
}
