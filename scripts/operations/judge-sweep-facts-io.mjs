/** GitHub/file observations for judge-sweep-facts. No GitHub mutations or agent dispatches. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGhSync } from '../lib/gh-throttle.mjs';
import { labelNames, listArgv, LIST_LIMIT } from './pr-status-io.mjs';
import { reduceCheckState } from './pr-status.mjs';
import { defaultListPrComments } from '../conveyor/pr-comments-list.mjs';
import { FIX_HOLD_LABEL, readFixLoopRows } from '../conveyor/fix-loop-ledger.mjs';
import { parseLiveJobs } from './pr-sweep-io.mjs';
import { redTeamRulingRow } from './operator-queue.mjs';
import { readReviewRound, readReviewRoundAsOf } from './review-pr-io.mjs';
import { parseLedgerEvents, verdictLedgerPath, verdictClears } from '../lib/verdict-ledger.mjs';
import { parseAdvisories, advisoryCoversHead, trustedAdvisoryComments } from '../lib/advisory-labels.mjs';
import { liveResultGateState, gateRoundCap, gateRoundGrants, readRedTeamDisposition, CONFIRMED_BREAKS_DEFAULTS } from '../lib/red-team-gate.mjs';
import { referralFindingKey } from '../lib/jury-core.mjs';
import { findingDefectClass } from '../lib/review-round-rules.mjs';
import { resolveRoundCap } from '../conveyor/reconcile-core.mjs';
import { citedGrantHeads } from '../conveyor/standing-ruling-mark.mjs';
import { liveReferralState } from '../lib/referral-live-context.mjs';
import { openReferralFindings } from './record-referral-ruling.mjs';
import { referralCardReadable } from '../lib/referral-card-readable.mjs';
import { ignoredRulings } from '../lib/ruling-ledger.mjs';
import { openOperatorSendBacks } from '../lib/operator-send-backs.mjs';
import { parseFindings } from '../review-corpus/mine-review-corpus.mjs';
import { CONSTELLATION_REPOS, DEFAULT_REPO_KEY, repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { resolveHumanReviewSurfaces } from '../lib/human-review-surfaces.mjs';
import { findSuspendedReferralRuns, resolveReferralJudgeWindow } from '../lib/suspended-referral-run.mjs';
import { resolveRunsDir } from './run-store.mjs';
import { publishAttention } from './needs-you-feed.mjs';
import { createActionStore } from './action-store.mjs';
import { actionResource } from './action-record.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { readExitRulingPrs } from './judge-sweep-exit-rulings.mjs';
import { STALL_DEFAULTS } from './judge-sweep-facts.mjs';
import { cascadePolicy, platformPreference, readPlatformPreferences } from '../lib/policy-cascade.mjs';
export const JUDGE_SWEEP_REPO = CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug;

const rootDir = () => join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_CALLS = 128;
const CACHE_ENTRIES = 256;
const CACHE_BYTES = 128 * 1024;
// Bump whenever review-core-cli's shape/human-required rules change. Old envelopes are disposable misses.
const SHAPE_RULES_VERSION = 1;
const RED_TEAM_JUDGMENT_LABELS = new Set(['red-team:blocked', 'red-team:clear']);
/** Missing or invalid layers fall through to the next valid, finite positive threshold. */
export function resolveStallThresholds({ env = process.env, readFile = readFileSync, platform, log } = {}) {
  let tool, envValues;
  try { tool = JSON.parse(String(readFile(new URL('../settings/judge-sweep-stall.json', import.meta.url), 'utf8')))?.judgeSweepStall; } catch { /* absent layer */ }
  try { envValues = JSON.parse(env.WE_JUDGE_SWEEP_STALL); } catch { /* absent layer */ }
  const pick = value => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(STALL_DEFAULTS).filter(k => Object.hasOwn(value, k)).map(k => [k, value[k]])) : {};
  const plat = platform === undefined ? platformPreference('judgeSweepStall', { env, readFile }) : platform;
  return cascadePolicy('judgeSweepStall', pick(tool), {
    standard: STALL_DEFAULTS, platform: pick(plat), operatorOverride: {}, envValues: pick(envValues), env, log,
    valid: v => typeof v === 'number' && Number.isFinite(v) && v > 0,
  }).value;
}

const validFixHoldLabel = v => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 50
  && !/[\u0000-\u001f\u007f-\u009f]/.test(v);

/** Resolve the existing hold override once per observation, retaining provenance and refusing incomplete settings. */
export function resolveFixHoldLabel({ env = process.env, readFile = readFileSync, log } = {}) {
  const valid = validFixHoldLabel;
  const { prefs, errors } = readPlatformPreferences({ env, readFile });
  let tool;
  try { tool = JSON.parse(String(readFile(new URL('../settings/fix.json', import.meta.url), 'utf8')))?.fix?.holdLabel; }
  catch (error) { if (error.code !== 'ENOENT') errors.push('hold settings unreadable'); }
  // Validate the complete scalar before the cascade can flatten an object into valid string leaves.
  const scalar = value => {
    if (value === undefined) return undefined;
    if (valid(value)) return value;
    errors.push('hold label must be a scalar string');
    return undefined;
  };
  const platform = scalar(prefs.fixHoldLabel);
  const resolved = cascadePolicy('fixHoldLabel', scalar(tool), { standard: FIX_HOLD_LABEL,
    // Preferences were already read through the injected port. Neither missing preferences nor this
    // non-capacity policy should trigger an implicit host settings/override-store read in the cascade.
    platform: platform ?? null, operatorOverride: {}, envValues: { '': env.WE_FIX_HOLD_LABEL }, valid, env, log });
  log?.(`judge-sweep fix hold label=${resolved.value} source=${resolved.sources['']}`);
  return { ...resolved, workerFixHoldLabel: env.WE_FIX_HOLD_LABEL || FIX_HOLD_LABEL, error: errors.length || resolved.invalid.length
    ? 'Inspect the effective fix hold label settings and rerun.' : null };
}

/** Apply the same ownership validation to in-place and fresh/resumed observations. */
function validateConflictOwnership(pr, hold = { value: pr.fixHoldLabel,
  error: validFixHoldLabel(pr.fixHoldLabel) ? null : 'Inspect the effective fix hold label settings and rerun.' }) {
  const conflictOwnershipError = hold.error || (!['MERGEABLE', 'CONFLICTING'].includes(pr.mergeable)
    ? 'Inspect PR mergeability and rerun; merge state is unknown or unreadable.' : null);
  const evidenceErrors = [...pr.evidenceErrors];
  if (pr.mergeable != null && !['MERGEABLE', 'CONFLICTING', 'UNKNOWN'].includes(pr.mergeable)
    && !evidenceErrors.includes('merge state unavailable; inspect PR mergeability')) {
    evidenceErrors.push('merge state unavailable; inspect PR mergeability');
  }
  return { ...pr, evidenceErrors, fixHoldLabel: hold.value,
    ...(hold.workerFixHoldLabel ? { workerFixHoldLabel: hold.workerFixHoldLabel } : {}),
    ...(conflictOwnershipError ? { conflictOwnershipError } : {}),
  };
}

const failure = what => new Error(`judge-sweep-facts: ${what}; inspect PR evidence and rerun a narrower/operator query`);

/** Operator credential only, through the shared throttle. One attempt keeps the sweep budget inclusive of retries. */
export function operatorGh(args, options = {}) {
  const env = { ...process.env };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  return runGhSync(args, { ...options, env,
    throttle: { bin: '/opt/homebrew/bin/gh', personalRoute: false, maxAttempts: 1 } });
}

/** A bounded head/base/policy cache, scoped to a shape-rules version. Legacy entries are misses. */
export function createShapeCache({ cacheDir = join(homedir(), '.claude', 'conveyor'),
  rulesVersion = SHAPE_RULES_VERSION,
  readFile = readFileSync,
  read = path => {
    if (statSync(path).size > CACHE_BYTES) throw failure('shape cache oversized');
    return readFile(path, 'utf8');
  }, write = (path, data) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
    writeFileSync(temp, data, { mode: 0o600 });
    renameSync(temp, path);
  } } = {}) {
  const path = join(cacheDir, 'judge-sweep-shape-cache.json');
  let entries;
  return {
    get(key) {
      if (!entries) {
        try {
          const parsed = JSON.parse(read(path));
          if (parsed?.rulesVersion !== rulesVersion || !parsed.entries || typeof parsed.entries !== 'object'
            || Array.isArray(parsed.entries)) throw failure('shape cache version or entries unreadable');
          entries = new Map(Object.entries(parsed.entries).filter(([k, v]) =>
            /^[\w.-]+\/[\w.-]+:[a-f0-9]{40}:[a-f0-9]{40}:[a-f0-9]{64}$/.test(k) && typeof v === 'boolean').slice(-CACHE_ENTRIES));
        } catch { entries = new Map(); }
      }
      return entries.get(key);
    },
    set(key, value) {
      this.get(key);
      entries.delete(key);
      entries.set(key, value);
      while (entries.size > CACHE_ENTRIES) entries.delete(entries.keys().next().value);
      write(path, JSON.stringify({ rulesVersion, entries: Object.fromEntries(entries) }));
    },
  };
}

/** Reuse the published-finding parser and the canonical defect class; impact is the platform's severity. */
function commentVerdict(comment, advisory) {
  const body = comment.body;
  const findings = parseFindings(body).map(f => ({
    key: referralFindingKey(f.category, { file: f.path, line: f.line, summary: f.summary.replace(/ _\[.*$/, '') }),
    severity: f.impact, class: findingDefectClass(f),
  }));
  const expected = /### Findings \((\d+)\)/.exec(body);
  if (expected && Number(expected[1]) !== findings.length) throw failure('verdict findings incomplete');
  const table = body.split('### Panel verdicts')[1]?.split('### Findings')[0] ?? '';
  const lensVerdicts = Object.fromEntries([...table.matchAll(/^\| ([^|]+) \| (?:mandatory|advisory) \| ([^|]+) \|$/gm)]
    .map(m => [m[1].trim(), m[2].trim()]));
  return { headSha: advisory.head, at: new Date(advisory.time).toISOString(), accepted: advisory.outcome === 'accept', findings, lensVerdicts };
}

function readRows(repo) {
  const text = readFileSync(verdictLedgerPath(repo), 'utf8');
  const rows = parseLedgerEvents(text);
  if (rows.length !== text.split('\n').filter(l => l.trim()).length) throw failure('verdict ledger incomplete');
  return rows;
}

const staleFailure = (behind, what) => failure(`checkout-stale (${behind} behind): ${what}`);

/** Fetch origin/main and count how far this checkout is behind it. Any doubt throws (fail closed). */
export function readCheckoutState({ exec = execFileSync, root = rootDir() } = {}) {
  const git = args => String(exec('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 120_000,
    maxBuffer: 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })).trim();
  git(['fetch', '--quiet', 'origin', 'main']);
  const count = git(['rev-list', '--count', 'HEAD..origin/main']);
  // An empty or odd count must read as unknown, never as 0 behind.
  if (!/^\d+$/.test(count)) throw new Error('unreadable behind count');
  return { behind: Number(count) };
}

/** Run the reader from a throwaway worktree of origin/main so code and cards never come from a stale checkout. */
export function readFromFreshOrigin({ repo, checkCoverage, root = rootDir(), exec = execFileSync } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'judge-facts-fresh-'));
  const tree = join(tmp, 'tree');
  const git = args => exec('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 300_000, maxBuffer: 1024 * 1024 });
  try {
    git(['worktree', 'add', '--detach', '--quiet', tree, 'origin/main']);
    // Dependencies are installed per checkout; reuse this one's (the fresh tree has the same lockfile family).
    if (!existsSync(join(root, 'node_modules'))) throw new Error('node_modules missing in this checkout');
    symlinkSync(join(root, 'node_modules'), join(tree, 'node_modules'));
    // Static child import keeps this generated program from making daemon import closures incomplete.
    const script = `import { createJudgeSweepFactsReader } from ${JSON.stringify(join(tree, 'scripts/operations/judge-sweep-facts-io.mjs'))};`
      + `process.stdout.write(JSON.stringify(createJudgeSweepFactsReader({ checkoutState: () => ({ behind: 0 }) })(${JSON.stringify({ repo, checkCoverage })})));`;
    try {
      return JSON.parse(String(exec(process.execPath, ['--input-type=module', '-e', script], { cwd: tree, encoding: 'utf8',
        timeout: 600_000, maxBuffer: 64 * 1024 * 1024 })));
    } catch (error) {
      const lines = String(error?.stderr ?? '').split('\n').map(l => l.trim()).filter(l => l && !/^Node\.js v/.test(l));
      const detail = (lines.find(l => /Error/.test(l)) ?? lines.at(-1) ?? error?.message ?? '').slice(0, 300);
      throw new Error(`fresh reader failed: ${detail}`);
    }
  } finally {
    try { git(['worktree', 'remove', '--force', tree]); } catch { /* directory deleted, then registration pruned, below */ }
    rmSync(tmp, { recursive: true, force: true });
    // A registration that cannot be pruned is a refusal, not a silent leak.
    try { git(['worktree', 'prune']); } catch (error) { throw new Error(`worktree cleanup failed: ${String(error?.message ?? error).slice(0, 200)}`); }
  }
}

const validFreshPr = p => p && typeof p === 'object' && Number.isSafeInteger(p.number) && p.number > 0
  && /^[a-f0-9]{40}$/i.test(p.headSha ?? '') && Array.isArray(p.labels) && p.labels.every(l => typeof l === 'string') && Array.isArray(p.evidenceErrors)
  && Number.isFinite(p.minutesSinceUpdate);
const validFreshFacts = facts => facts && typeof facts === 'object' && Array.isArray(facts.prs) && facts.prs.every(validFreshPr);

/** Injectable at every boundary; tests never need the host's credentials, process table, or ledgers. */
export function createJudgeSweepFactsReader({ gh = operatorGh, now = () => Date.now(),
  readFile = readFileSync,
  findSuspendedRuns = findSuspendedReferralRuns, publishAlert, alertClaimsDir,
  env = process.env, log = line => console.error(line),
  exec = execFileSync,
  readLedgerRows = readRows, readFixRows = readFixLoopRows,
  readJobs = () => parseLiveJobs(exec('ps', ['-axo', 'pid,etime,command'], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024 })),
  readComments = defaultListPrComments, cache = createShapeCache(),
  shape = (files, humanSurfaces) => JSON.parse(exec(process.execPath, [join(rootDir(), 'scripts/review-core-cli.mjs'), 'shape', '--json'], {
    // JSON stdin preserves commas, whitespace and shell syntax in filenames.
    input: JSON.stringify(files), cwd: rootDir(), encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
    // Pin the child to the same resolved policy used for this cache lookup.
    env: { ...process.env, WE_HUMAN_REVIEW_SURFACES: humanSurfaces.categories.join(',') },
  })),
  baseCap = resolveRoundCap(process.env),
  readStallThresholds = resolveStallThresholds,
  // Tests that do not inject a reader must not depend on the operator's real rulings file.
  readExitRulings = isUnderTest() ? () => ({ prs: new Set(), errors: [] }) : readExitRulingPrs,
  checkoutState = readCheckoutState, readFresh = readFromFreshOrigin,
  cardReadable = ref => referralCardReadable(ref, rootDir(), { readOnPr: () => {
    // Remote card verification would break this operation's bounded evidence call budget.
    throw failure('remote referral card requires operator verification');
  }, readMainByBornAs: () => {
    // The shared verifier's published-card fallback must not spawn unbudgeted git reads either.
    throw failure('published referral card requires operator verification');
  } }),
} = {}) {
  return ({ repo = JUDGE_SWEEP_REPO, checkCoverage } = {}) => {
    if (repo.length > 200 || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw failure('repo must be owner/name (at most 200 characters)');
    // Evidence never depends on this checkout's age: behind origin/main means read from origin/main, else refuse.
    {
      let behind;
      try { behind = checkoutState()?.behind; } catch { behind = undefined; }
      if (!Number.isSafeInteger(behind) || behind < 0) throw staleFailure('unknown', 'cannot prove this checkout is current with origin/main');
      if (behind > 0) {
        let facts;
        try { facts = readFresh({ repo, checkCoverage, behind }); } catch (error) {
          throw staleFailure(behind, `fresh origin/main read failed (${String(error?.message ?? error).slice(0, 200)})`);
        }
        if (!validFreshFacts(facts)) throw staleFailure(behind, 'fresh origin/main read malformed');
        return { ...facts, prs: facts.prs.map(pr => validateConflictOwnership(pr)) };
      }
    }
    const hold = resolveFixHoldLabel({ env, readFile, log });
    const start = now();
    const thresholds = readStallThresholds({ env, readFile, log });
    let calls = 0;
    const boundedGh = args => {
      if (++calls > MAX_CALLS) throw failure('128-call budget exhausted');
      return String(gh(args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 32 * 1024 * 1024 }));
    };
    const argv = listArgv({ repo });
    // Assignees supply ownership; detail selection uses rounds and exit-ruling presence below.
    argv[argv.length - 1] += ',assignees,isDraft,mergeable';
    const listing = JSON.parse(boundedGh(argv));
    if (!Array.isArray(listing) || listing.length >= LIST_LIMIT) throw failure('open PR listing incomplete (limit 200); use an exhaustive operator listing');
    let ledger = [], fixRows = [], jobs = [];
    const errors = [];
    let exitPrs = new Set();
    try {
      const rulings = readExitRulings();
      errors.push(...rulings.errors);
      exitPrs = rulings.prs;
    } catch { errors.push('exit rulings unreadable'); }
    try { ledger = readLedgerRows(repo); if (!Array.isArray(ledger)) throw failure('ledger shape'); } catch { errors.push('verdict ledger unreadable'); }
    try { fixRows = readFixRows(); if (!Array.isArray(fixRows)) throw failure('fix ledger shape'); } catch { errors.push('fix-loop ledger unreadable'); }
    try { jobs = readJobs(); if (!Array.isArray(jobs)) throw failure('jobs shape'); } catch { errors.push('live jobs unreadable'); }

    // The shared TSV reader asks for --paginate. Drive its pages here so *each* request consumes this sweep's budget.
    const commentsExec = (_file, args) => {
      const chunks = [];
      for (let page = 1; ; page++) {
        const chunk = boundedGh([...args.filter(a => a !== '--paginate'), '-F', `page=${page}`]);
        chunks.push(chunk);
        if (chunk.split('\n').filter(Boolean).length < 100) return chunks.join('\n');
      }
    };
    const pending = listing.map(p => {
      if (!Number.isSafeInteger(p?.number) || p.number <= 0 || !/^[a-f0-9]{40}$/i.test(p.headRefOid ?? '')
        || !Array.isArray(p.labels) || p.labels.some(l => typeof l?.name !== 'string')
        || !Number.isFinite(Date.parse(p.updatedAt)) || !Array.isArray(p.assignees)
        || p.assignees.some(a => typeof a?.login !== 'string' || !a.login)) throw failure('PR listing fields unreadable');
      const headSha = p.headRefOid.toLowerCase();
      const labels = labelNames(p.labels);
      const mine = ledger.filter(r => r.repo === repo && r.pr === p.number);
      const liveJobs = jobs.filter(j => j.repo === repo && j.pr === p.number);
      const fixerRunning = liveJobs.some(j => ['fix-run', 'ci-heal'].includes(j.kind));
      const owner = p.assignees[0]?.login ?? (liveJobs.length ? liveJobs[0].kind : null);
      const evidenceErrors = [...errors];
      if (p.mergeable != null && !['MERGEABLE', 'CONFLICTING', 'UNKNOWN'].includes(p.mergeable)) {
        evidenceErrors.push('merge state unavailable; inspect PR mergeability');
      }
      const unscopedWorker = jobs.some(j => j.pr === p.number && !j.repo);
      if (unscopedWorker) evidenceErrors.push('worker repository unknown');
      const round = errors.includes('verdict ledger unreadable') ? null
        : readReviewRound({ repo, pr: p.number, head: headSha, readLedgerRows: () => mine });
      const fixes = fixRows.filter(r => [repo, repoKeyForSlug(repo)].includes(r.repo) && r.pr === p.number)
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      const lastFixLoop = fixes.length ? { kind: fixes[0].kind, outcome: fixes[0].outcome ?? null, at: fixes[0].at } : null;
      const outcomes = fixes.filter(r => r.kind === 'outcome' && r.head?.toLowerCase() === headSha);
      let infraFailStreak = 0;
      for (const row of outcomes) {
        if (row.outcome !== 'failed' || !(row.infra === true || /lease/i.test(row.reason ?? ''))) break;
        infraFailStreak++;
      }
      const lastDispatch = fixes.find(r => ['ci-heal', 'fix', 'rearm'].includes(r.kind));
      const minutesSince = at => Number.isFinite(Date.parse(at)) ? Math.max(0, (start - Date.parse(at)) / 60_000) : null;
      const result = { number: p.number, title: p.title, labels, headSha, round, cap: baseCap,
        infraFailStreak: errors.includes('fix-loop ledger unreadable') ? null : infraFailStreak,
        isDraft: typeof p.isDraft === 'boolean' ? p.isDraft : null,
        mergeable: ['MERGEABLE', 'CONFLICTING'].includes(p.mergeable) ? p.mergeable : null,
        minutesSinceHeadChange: null,
        minutesSinceFixDispatch: minutesSince(lastDispatch?.at),
        redTeam: { state: 'unknown', latestResultId: null, latestOutcome: null }, latestVerdict: null,
        suspendedReferralRun: null, openReferrals: null, openSendBacks: null, lastFixLoop, humanRequired: null,
        minutesSinceFixLoop: lastFixLoop && Number.isFinite(Date.parse(lastFixLoop.at))
          ? Math.max(0, (start - Date.parse(lastFixLoop.at)) / 60_000) : null,
        minutesSinceUpdate: Math.max(0, (start - Date.parse(p.updatedAt)) / 60_000),
        fixerRunning: errors.includes('live jobs unreadable') || unscopedWorker ? null : fixerRunning,
        owner: (errors.includes('live jobs unreadable') || unscopedWorker) && !owner ? 'unknown' : owner,
        inCi: null, detail: 'skipped', evidenceErrors, verdictHistory: [] };
      // Labels never affect selection. Reserve detail calls before any comment pagination.
      const mustDetail = exitPrs.has(p.number) || round === null || round >= baseCap - 1;
      const readDetail = () => {
        if (!mustDetail && round < baseCap - 2) {
          evidenceErrors.push('detail skipped below cap-near threshold; inspect PR evidence and rerun a narrower/operator query');
        } else {
          try {
            const detail = JSON.parse(boundedGh(['pr', 'view', String(p.number), '--repo', repo, '--json',
              'headRefOid,baseRefOid,files,changedFiles,body,createdAt,statusCheckRollup,commits']));
            if (!/^[a-f0-9]{40}$/i.test(detail?.headRefOid ?? '') || detail.headRefOid.toLowerCase() !== headSha) {
              throw failure('detail head identity differs from listing');
            }
            if (typeof detail.body !== 'string' || !Number.isFinite(Date.parse(detail.createdAt))
              || !Array.isArray(detail.statusCheckRollup) || !Array.isArray(detail.commits)) {
              throw failure('detail fields incomplete');
            }
            // Retain selection and ownership from the list, accepting only the detail fields requested.
            p = { ...p, baseRefOid: detail.baseRefOid, files: detail.files, changedFiles: detail.changedFiles,
              body: detail.body, createdAt: detail.createdAt, statusCheckRollup: detail.statusCheckRollup, commits: detail.commits };
            result.detail = 'read';
            const lastCommit = Array.isArray(p.commits) ? p.commits.at(-1) : null;
            if (lastCommit) {
              if (typeof lastCommit.oid === 'string' && lastCommit.oid.toLowerCase() === headSha) {
                result.minutesSinceHeadChange = minutesSince(lastCommit.committedDate);
              } else evidenceErrors.push('last commit does not identify the listed head');
            }
            const checks = reduceCheckState(p.statusCheckRollup.map(c => c?.status ? c : {
              ...c, name: c?.context, status: c?.state === 'PENDING' ? 'IN_PROGRESS' : 'COMPLETED',
              conclusion: c?.state === 'ERROR' ? 'failure' : String(c?.state ?? '').toLowerCase(),
            }));
            if (checks.counts.unreadable) evidenceErrors.push('status check evidence unreadable');
            else result.inCi = checks.state === 'pending';
          } catch {
            result.detail = 'error';
            evidenceErrors.push('PR detail unreadable, head changed, or budget exhausted; inspect PR evidence and rerun a narrower/operator query');
          }
        }
      };
      const finish = () => {
        // Comment verification and local suspended-run inspection are independent of detail availability.
        // Mandatory referrals can appear only in comments, even while a fixer or CI runs.
        const redTeamJudgmentLabel = labels.some(l => RED_TEAM_JUDGMENT_LABELS.has(l));
        try {
          const readCommentEvidence = () => {
            if (calls >= MAX_CALLS) throw failure('128-call budget exhausted');
            const comments = readComments({ number: p.number, repo, exec: commentsExec });
            if (!Array.isArray(comments) || comments.some(c => typeof c?.body !== 'string' || !c.author?.login || !Number.isFinite(Date.parse(c.createdAt)))) throw failure('comments incomplete');
            return comments;
          };
          let comments;
          try { comments = readCommentEvidence(); }
          catch (error) {
            if (calls >= MAX_CALLS) throw error;
            comments = readCommentEvidence();
          }
          // List + comments cannot verify the ruling issue, comment edits, and card-only heads.
          // Explicitly withhold automatic grant credit and surface the missing evidence.
          const standingRuling = null;
          if (citedGrantHeads(comments).length) evidenceErrors.push('standing ruling unverified; inspect ruling and grant scope before judging');
          const view = { ...p, repo, comments, standingRuling };
          const state = liveResultGateState(comments, p.number, headSha, repo, standingRuling);
          const ruling = redTeamRulingRow(repo, view);
          const disposition = readRedTeamDisposition({ comments, pr: p.number, head: headSha, repo, setting: CONFIRMED_BREAKS_DEFAULTS, standingRuling });
          const blocked = ruling || disposition.held.length || disposition.sendBack.length;
          result.redTeam = { state: blocked ? 'blocked' : labels.includes('red-team:pending') ? 'pending' : state.result ? 'clear' : 'unknown',
            latestResultId: state.resultId, latestOutcome: state.sendBackOutcome ?? [...state.outcomes].at(-1) ?? null };
          if (!state.result && redTeamJudgmentLabel) evidenceErrors.push('red-team label lacks live result evidence');
          const grants = gateRoundGrants(comments, p.number, repo, standingRuling);
          result.cap = gateRoundCap({ cap: baseCap, grants, roundAt: (at, g) => readReviewRoundAsOf({ repo, pr: p.number, at,
            head: Number.isInteger(state.headReviewIndex) && state.headReviewIndex < (g.anchorIndex ?? g.index) ? headSha : null, readLedgerRows: () => mine }) });
          if (labels.includes('status:at-round-limit') && (round === null || round < result.cap - 1)) evidenceErrors.push('round-limit label disagrees with round evidence');
          const trusted = trustedAdvisoryComments(comments);
          result.verdictHistory = parseAdvisories(trusted).map(a => commentVerdict(trusted[a.index], a));
          const latest = result.verdictHistory[0];
          const current = mine.filter(r => r.type === 'verdict').at(-1);
          result.latestVerdict = latest && advisoryCoversHead({ head: latest.headSha }, headSha) ? latest : null;
          // No published advisory for this head: the ledger row at this head is the verdict. Any doubt fails closed.
          if (!result.latestVerdict && current?.coverage?.headSha === headSha) {
            if (typeof current.verdict === 'string' && current.verdict && Number.isFinite(Date.parse(current.at))) {
              result.latestVerdict = { accepted: verdictClears(current.verdict), findings: null, lensVerdicts: null,
                ledgerVerdict: current.verdict,
                at: new Date(current.at).toISOString(), headSha, evidence: 'ledger' };
            } else evidenceErrors.push('verdict ledger row malformed');
          }
          if (!result.latestVerdict && labels.some(l => ['advisory:accepted', 'review:accepted'].includes(l))) evidenceErrors.push('accepted label lacks live verdict evidence');
          if (result.latestVerdict && current?.coverage?.headSha === headSha && Date.parse(current.at) >= Date.parse(result.latestVerdict.at)
            && !verdictClears(current.verdict)) result.latestVerdict = { ...result.latestVerdict, accepted: false };
          const referrals = liveReferralState(view, { repo, pr: p.number, cardReadable });
          if (referrals.malformed) evidenceErrors.push('referral evidence malformed');
          const referralTargets = openReferralFindings({ comments, repo, pr: p.number, head: headSha,
            body: p.body, createdAt: p.createdAt, cardReadable });
          // These are active open targets. Superseded/dropped findings are excluded by the shared reader.
          result.openReferrals = [...referralTargets.open, ...referralTargets.disputed]
            .map(f => ({ key: f.key, ruled: f.state === 'blocked' || (f.rulingIds?.length ?? 0) > 0
              || referrals.records.some(r => r.rulings.some(rule => rule.key === f.key))
              || referrals.operatorRulings.some(rule => rule.key === f.key), superseded: false }));
          result.openSendBacks = openOperatorSendBacks(view);
          const ignored = ignoredRulings(view, { restackOf: () => false });
          result.ignoredFindingReturned = (ignored?.effectiveMisses ?? 0) >= 2;
        } catch { evidenceErrors.push('comment evidence unreadable or budget exhausted'); }
        try {
          const suspended = findSuspendedRuns({ repo, pr: p.number, head: headSha, now: start });
          for (const held of suspended) {
            const evidence = { runId: held.id, ageMinutes: held.ageMs / 60_000, findings: held.findings };
            result.suspendedReferralRun ??= evidence;
            // Require an explicit ruling for every saved finding; an empty thread proves none.
            const ruled = held.findings.length > 0 && held.findings.every(f =>
              result.openReferrals?.some(r => r.key === f.key && r.ruled === true));
            const window = resolveReferralJudgeWindow({ env, log, readFile });
            if (!ruled && evidence.ageMinutes >= window.value.referralWindowMinutes && (publishAlert || !isUnderTest(process.env))) {
              const publish = publishAlert ?? publishAttention;
              // Reserve the run before publication, including across processes. No expiry or liveness probe:
              // an uncertain publication stays claimed for operator inspection rather than being sent twice.
              const dir = alertClaimsDir ?? join(resolveRunsDir(), 'referral-judge-alert-claims');
              mkdirSync(dir, { recursive: true });
              const store = createActionStore({ root: join(dir, createHash('sha256').update(held.id).digest('hex')), now: () => start });
              const resource = actionResource(repo, { type: 'pr', id: String(p.number) });
              const kind = 'suspended-referral-no-ruling';
              if (store.attempts(resource).some(r => r.kind === kind && r.state === 'terminal' && r.outcome === 'settled')) continue;
              const claim = store.claim({ resource, kind, owner: `judge-sweep:${process.pid}`, evidence: { runId: held.id, head: headSha } });
              if (!claim.ok) continue;
              let rec = claim.record;
              const sending = store.transition(resource, rec.attempt, { token: rec.ownerToken, rev: rec.rev,
                from: 'intent', to: 'dispatching', patch: { dispatchingSince: start } });
              if (!sending.ok) throw Error('referral alert claim lost; inspect run store');
              rec = sending.record;
              log(`${repo}#${p.number} NEEDS-YOU run ${held.id}: referral judge referralWindowMinutes=${window.value.referralWindowMinutes} source=${window.sources.referralWindowMinutes}`);
              publish({ repo, pr: p.number, head: headSha, kind: 'suspended-referral-no-ruling',
                reason: `PR #${p.number} run ${held.id} awaits referral ruling: ${held.findings.map(f => `${f.key}: ${f.summary}`).join('; ') || 'inspect saved referral findings'}`,
                pick: `https://github.com/${repo}/pull/${p.number}` });
              const observed = store.transition(resource, rec.attempt, { token: rec.ownerToken, rev: rec.rev,
                from: 'dispatching', to: 'observed', patch: { handle: 'needs-you-feed' } });
              if (!observed.ok) throw Error('referral alert observation lost; inspect run store');
              rec = observed.record;
              const settled = store.transition(resource, rec.attempt, { token: rec.ownerToken, rev: rec.rev,
                from: 'observed', to: 'terminal', patch: { outcome: 'settled' } });
              if (!settled.ok) throw Error('referral alert settlement lost; inspect run store');
            }
          }
        } catch { evidenceErrors.push('suspended referral run evidence unreadable; inspect run store'); }
        if (result.detail === 'read' && labels.includes('review:human')) {
          try {
            // A retarget or base advance can change the net files without changing the head.
            // Unknown base identity cannot reuse a prior non-human result.
            if (typeof p.baseRefOid !== 'string' || !/^[a-f0-9]{40}$/i.test(p.baseRefOid)) throw failure('base identity unreadable');
            // Resolve on each observation: both environment and lower cascade layers can change.
            const humanSurfaces = resolveHumanReviewSurfaces();
            const policyHash = createHash('sha256').update(JSON.stringify(humanSurfaces.categories)).digest('hex');
            const key = `${repo}:${headSha}:${p.baseRefOid.toLowerCase()}:${policyHash}`;
            let human = cache.get(key);
            if (typeof human !== 'boolean') {
              if (!Array.isArray(p.files) || p.files.length !== p.changedFiles || !p.files.length
                || p.files.some(f => typeof f?.path !== 'string' || !f.path)
                || new Set(p.files.map(f => f.path)).size !== p.files.length) throw failure('net file list incomplete; inspect full diff');
              const shaped = shape(p.files.map(f => f.path), humanSurfaces);
              if (typeof shaped?.humanRequired !== 'boolean') throw failure('shape unreadable');
              human = shaped.humanRequired;
              cache.set(key, human);
            }
            result.humanRequired = human;
          } catch { result.humanRequired = null; evidenceErrors.push('shape unavailable; inspect full diff before delegating'); }
        }
        return validateConflictOwnership(result, hold);
      };
      return { mustDetail, readDetail, finish };
    });
    // All mandatory details precede best-effort details and every PR's comments.
    for (const pr of pending) if (pr.mustDetail) pr.readDetail();
    const prs = pending.map(pr => {
      if (!pr.mustDetail) pr.readDetail();
      return pr.finish();
    });
    // An unreadable report leaves coverageReport unset; finish then fails closed as "unreadable".
    let report = {};
    if (checkCoverage !== undefined) { try { report = { coverageReport: readFile(checkCoverage, 'utf8') }; } catch { /* fail closed in finish */ } }
    return { generatedAt: new Date(start).toISOString(), elapsedMs: Math.max(0, now() - start), prs, thresholds, ...report };
  };
}
