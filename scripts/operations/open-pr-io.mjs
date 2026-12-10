/**
 * @file scripts/operations/open-pr-io.mjs
 * @description THE IO SHELL of the `open-pr` declaration — one spawn of `we:scripts/pr-land.mjs`.
 *
 * It validates prepare isolation before shelling the home. Reads of its own, never writes, and only on resume
 * of an UNKNOWN submit: the clone's repo name and fetch/push targets, one `git ls-remote`, the raw infra record,
 * `gh repo view` for the ambient and listing targets, and one `gh pr list --head`. Every write stays in pr-land.
 *
 * WHEN THERE IS NO CREDENTIAL, IT FAILS AND SAYS SO. `pr-land.mjs` shells `gh`; on a host where `gh` cannot
 * authenticate the spawn returns a non-verdict and `classifySubmit` reports `unrun` — never `opened`, and
 * never a quiet fall-through to some other channel. The caller still holds the `plan`, which is the argv and
 * the payload the operation decided on, and submits THAT through whatever channel does hold a credential.
 *
 * IMPURE by construction: `child_process`.
 */
import { blocker, mergeBlockers, formatBlockers } from '../lib/open-pr-preflight.mjs';
import { checkCanonicalAuditForOpen } from './canonical-audit-gate.mjs';
import { readMainCard, assertMachineTitle } from './machine-pr-title.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifySubmit, decideResumeProbe } from './open-pr.mjs';
import { originSlugOf, infraStorePath, primaryRootFromClone } from '../conveyor/infra-blocked.mjs';
import { canonicalizeSlug } from '../lib/constellation-repos.mjs';
import { checkDuplicateBornAs } from '../lib/duplicate-bornas-added.mjs';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { buildGhShimSettingsEnv, defaultShimDir, shimGhPath, resolveOrgAwareShimDir, pathWithOrgAwareShim, isDaemonCaller } from '../lib/gh-app-shim.mjs';

/**
 * #81 — a lane's ref, when the caller did not name one. `lane/<slug>` from the lane lease's `purpose`
 * (`git rev-parse --git-path .lane-lease`). Returns '' when there is no lease/purpose. `read` is injected.
 */
export function deriveLaneRef({
  cwd = process.cwd(),
  read = (c) => readFileSync(execFileSync('git', ['rev-parse', '--git-path', '.lane-lease'], { cwd: c, encoding: 'utf8', maxBuffer: 1024 * 1024 }).trim().replace(/^(?!\/)/, c + '/'), 'utf8'),
} = {}) {
  try {
    const slug = String(JSON.parse(read(cwd))?.purpose ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return slug ? `lane/${slug}` : '';
  } catch { return ''; }
}

/**
 * #79 — the credential the rest of the conveyor uses. A background subagent has no app-token shim on PATH, so
 * `gh` ran unauthenticated and pr-land reported a false "no credential". Prefer this checkout's shim (App
 * opted in), else the shared shim dir if it exists and is not already first on PATH; else leave env alone.
 *
 * Card 6931 — a DAEMON caller never falls back: the guarded shim is its auth boundary, and neither fallback below
 * carries the refusal guard. A builder that throws (no real gh, failed shim write) or returns no PATH throws here.
 */
export function resolveGhCredentialEnv({ env = process.env, exists = existsSync, build = buildGhShimSettingsEnv, orgShimDir = () => resolveOrgAwareShimDir({ exists }) } = {}) {
  const daemon = isDaemonCaller(env);
  let built = null;
  try {
    built = build({ env, pathEnv: env.PATH || '' });
  } catch (e) {
    if (daemon) throw e;
  }
  if (built?.PATH) return { ...env, ...built, PATH: pathWithShimFirst(built.PATH.split(':')[0], env.PATH || '') };
  if (daemon) throw new Error('gh-shim: refusing daemon gh call without the gh auth guard (the shim builder returned no PATH)');
  // xpd70wx — the target repo may live in ANY constellation org (plateauapp, frontier-ui, web-everything). The
  // legacy shared shim has no owner map and cannot see plateauapp, so prefer the daemons' org-aware shim.
  try {
    const orgDir = orgShimDir();
    // Already first: keep it there — the legacy branch below must never push it out of first place.
    if (orgDir && (env.PATH || '').split(':')[0] === orgDir) return env;
    const orgPath = pathWithOrgAwareShim({ pathEnv: env.PATH || '', orgDir });
    if (orgPath) return { ...env, PATH: orgPath };
  } catch { /* fall through */ }
  const dir = defaultShimDir();
  if (exists(shimGhPath(dir)) && (env.PATH || '').split(':')[0] !== dir) {
    return { ...env, PATH: pathWithShimFirst(dir, env.PATH || '') };
  }
  return env;
}

/** PURE: `dir` as PATH's first entry, later copies dropped. A shim guards only as the FIRST gh on PATH. */
function pathWithShimFirst(dir, pathEnv) {
  return [dir, ...pathEnv.split(':').filter((d) => d && d !== dir)].join(':');
}
import { checkPrePrReview, loadPrePrSettings, renderBypassNote, codeSpan } from '../lib/pre-pr-review.mjs';
import { isPrepExempt, logPrepEvent, prepVerdict } from '../lib/prep-block.mjs';
import { prepareItemFromRef, preparePrTitle, verifyPreparePr, prepareBatchIds, verifyPrepareBatchPr } from './prepare-pr.mjs';

/** The single home. Resolved from THIS file's location, never cwd — the lane being opened is not this repo. */
export const PR_LAND_CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'pr-land.mjs');

/** Opening a PR waits on required checks in two of the three modes, so the bound is generous; a kill is `unrun`. */
export const OPEN_PR_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * Appends the recorded bypass (reason, actor, quoted operator instruction — each rendered as a single-line code
 * span) to a COPY of the PR body file. FAILS CLOSED: a bypass whose PR-body note cannot be written throws, so the
 * caller refuses it rather than opening a PR whose body does not record the bypass. `cleanup` removes the copy.
 */
function withBypassInBody(argv, b, cwd) {
  const i = argv.findIndex((a) => a.startsWith('--body-file='));
  if (i < 0) throw new Error('the request has no --body-file, so the bypass cannot be recorded in the PR body');
  const dir = mkdtempSync(join(tmpdir(), 'open-pr-bypass-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    const out = join(dir, 'body.md');
    writeFileSync(out, readFileSync(bodyFilePath(argv[i].slice('--body-file='.length), cwd), 'utf8') + renderBypassNote(b));
    return { argv: argv.map((a, j) => (j === i ? `--body-file=${out}` : a)), cleanup };
  } catch (e) { cleanup(); throw e; }
}

/** Match pr-land's expandHome exactly: replace any leading `~`, including in `~name`. */
const expandBodyFileHome = (p) => (p && p.startsWith('~') ? p.replace(/^~/, homedir()) : p);

/** Prefix the publisher's cwd without collapsing symlink/.. traversal (join/resolve would change the target). */
function bodyFilePath(path, cwd) {
  const expanded = expandBodyFileHome(path);
  return isAbsolute(expanded) ? expanded : `${cwd}${sep}${expanded}`;
}

/** The decisions a gate may return; anything else (null, `{}`, a typo'd action) is a check error, never a pass. */
const GATE_ACTIONS = Object.freeze(['pass', 'advise', 'refuse']);

/** Preserve host identity alongside the shared canonical slug; ambiguous transports cannot prove a target. */
function resumeTarget(url) {
  if (typeof url !== 'string') return null;
  const match = /^(?:https:\/\/(?:[^@/\s]+@)?|ssh:\/\/git@)([a-z0-9.-]+)\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/i.exec(url.trim())
    ?? /^git@([a-z0-9.-]+):([\w.-]+\/[\w.-]+?)(?:\.git)?$/i.exec(url.trim());
  return match ? { host: match[1].toLowerCase(), repo: canonicalizeSlug(match[2]) } : null;
}

/** The gate when its own check threw (or returned no usable decision): enforce fails CLOSED (refuse); advise/off
 *  proceed, loudly. If even the mode cannot be read here, that too is a refusal — this path never throws. */
function failedGate(e, loadSettings) {
  // the error text can embed agent-supplied argv (`--sha=…`), so it is rendered as an inert one-line span
  const cause = codeSpan(e && e.message ? e.message : e, 300);
  let mode;
  try { mode = loadSettings()?.settings?.mode; } catch (se) {
    return { action: 'refuse', why: 'check-error', reason: 'pre-pr-review-error', message: `the pre-PR review check itself failed (${cause}) and its mode could not be read (${codeSpan(se && se.message ? se.message : se, 300)}) — refusing (fail closed).` };
  }
  const message = `the pre-PR review check itself failed (${cause}); prePrReview.mode is ${codeSpan(mode, 40)}`;
  // Only an explicit advise/off proceeds; enforce, a missing mode or an unknown one refuses.
  return mode === 'advise' || mode === 'off'
    ? { action: 'advise', why: 'check-error', message }
    : { action: 'refuse', why: 'check-error', reason: 'pre-pr-review-error', message: `${message} — refusing (fail closed). Fix the cause and open the PR again.` };
}

export { createPrDiffStatReader, OPEN_PR_MAX_NON_TEST_LINES, measureNonTestLines } from '../lib/pr-size-admission.mjs';
import { createGitReader } from '../lib/pr-size-admission.mjs';

/**
 * The runner the declaration is injected with. ONE spawn; `spawn` is injected so every branch of
 * `classifySubmit` is reachable with no `gh`, no network and no PR.
 */
export function createPrLandRunner({ canonicalAudit = checkCanonicalAuditForOpen, prePrReview = checkPrePrReview, loadSettings = loadPrePrSettings, spawn = spawnSync, cwd = process.cwd(),
  // Advisory rollout until automated producers have migrated their generated bodies.
  // Enforce remains injectable so admission and path-parity tests cover the eventual strict gate.
  prepMode = 'advise', prepGate = prepVerdict, readPrepBody = readFileSync, prepLogPath,
  // Card 6931 — the credential env is resolved per run, inside the runner, so a daemon's guard refusal is a refused
  // outcome before any gh call (never a crash where run.mjs builds the sinks). An explicit `env` skips resolution;
  // a caller that injected `spawn` is a rehearsal/test and writes no shim.
  env: envOpt, resolveEnv = spawn !== spawnSync ? () => process.env : resolveGhCredentialEnv,
  git: gitOpt,
  ghList, gitRead, repoOf, infraRead, now = Date.now,
  // Real git/gh only when the real spawn is in use: a caller that injected `spawn` is a rehearsal/test and must stay hermetic.
  dupBornAs = spawn !== spawnSync ? () => [] : ({ env: execEnv, ...opts }) => checkDuplicateBornAs({ ...opts, exec: (cmd, args) => execFileSync(cmd, args, { cwd, env: execEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }) }),
} = {}) {
  const git = gitOpt === undefined ? createGitReader(cwd) : gitOpt;
  const runner = ({ argv, skipPrePrReview = '', actor = '', operatorInstruction = '' }) => {
    const checking = argv.includes('--check');
    if (checking) argv = argv.filter(a => a !== '--dry-run');
    const blockers = [];
    const collect = (gate, reason, detail, sha) => blockers.push(blocker(gate, reason, detail, sha));
    let bypass;
    let env;
    try { env = envOpt ?? (checking && resolveEnv === resolveGhCredentialEnv ? process.env : resolveEnv()); }
    catch (e) { return { outcome: 'refused', reason: 'gh-auth-guard-unavailable', detail: String(e?.message || e) }; }
    let r;
    let cleanupBody = () => {}; // removes the temp PR-body copy a bypass writes; called on every path out
    const arg = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    if (!argv.includes('--dry-run')) {
      let body = '';
      let readable = true;
      const bodyFile = arg('body-file');
      if (bodyFile) {
        try { body = readPrepBody(bodyFilePath(bodyFile, cwd), 'utf8'); }
        catch (error) {
          readable = false;
          const detail = String(error?.message || error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
          process.stderr.write(`open-pr: WARNING — prep body unreadable; deferring to existing handling: ${detail}\n`);
        }
      }
      if (readable) {
        const prep = prepGate(body);
        if (prep.waived && !checking) logPrepEvent({ kind: 'waiver', detail: prep.reason }, { logPath: prepLogPath });
        else if (!isPrepExempt(arg('title')) && !prep.ok) {
          if (prepMode !== 'advise') collect('prep', 'prep-block-missing', prep.reason);
          if (!checking) logPrepEvent({ kind: 'prep-advisory', detail: prep.reason }, { logPath: prepLogPath });
          process.stderr.write(`open-pr: prep advisory (rollout pending caller migration) — ${String(prep.reason).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ')}\n`);
        }
      }
    }
    // Pre-PR review gate (card 2): ADDED before the home's own gates, never instead of them (the post-PR review
    // gate and the verify finish-guard still run inside pr-land). A rehearsal opens nothing, so it is not gated.
    // Any failure of the check is mode-aware (`failedGate`): enforce refuses, it never silently admits.
    if (!argv.includes('--dry-run')) {
      let gate;
      try {
        gate = prePrReview({ cwd, base: arg('base') || 'main', sha: arg('sha') || 'HEAD', env, skip: skipPrePrReview, actor, operatorInstruction, readOnly: checking });
        if (!gate || !GATE_ACTIONS.includes(gate.action)) throw new Error(`the check returned no usable decision (action: ${JSON.stringify(gate?.action)})`);
      } catch (e) { gate = failedGate(e, loadSettings); }
      if (gate.settingsError) process.stderr.write(`open-pr: WARNING — ${gate.settingsError}\n`);
      if (gate.action === 'refuse') collect('pre-pr-review', gate.reason || 'pre-pr-review-missing', gate.message);
      // Gate and push are bound to the SAME commit: pr-land publishes exactly the sha the gate judged.
      if (gate.sha) argv = [...argv.filter((a) => !a.startsWith('--sha=')), `--sha=${gate.sha}`];
      bypass = gate.bypass;
      if (gate.action === 'advise') process.stderr.write(`open-pr: advisory — ${gate.message}\n`);
      // Size admission belongs to pr-land for every caller, including audited bypasses.
    }
    // xsjn0uf-incident — advisory: a card this PR adds whose bornAs is already on main / in another open PR.
    if (!checking && !argv.includes('--dry-run')) {
      let dups = [];
      // xbdzt01 — the scan must skip THIS PR. open-pr always hands pr-land `--ref=` (never `--branch=`), so the head
      // ref is `ref`; reading only `branch` excluded nothing and flagged every card as "also in" the PR itself.
      try { dups = dupBornAs({ base: arg('base') || 'main', sha: arg('sha') || 'HEAD', branch: arg('ref') || arg('branch') || '', env }) || []; } catch { dups = []; }
      for (const w of dups) process.stderr.write(`open-pr: WARNING — duplicate card: ${w}\n`);
    }
    let item;
    try { item = prepareItemFromRef(arg('ref')); } catch (e) { cleanupBody(); throw e; }
    const batchIds = prepareBatchIds(arg('title'));
    if (item || batchIds.length) {
      try {
        const sha = batchIds.length ? verifyPrepareBatchPr({ items: batchIds, source: arg('sha') || 'HEAD', base: arg('base') || 'main', git }) : verifyPreparePr({ item, source: arg('sha') || 'HEAD', base: arg('base') || 'main', git });
        argv = argv.filter((a) => !a.startsWith('--title=') && !a.startsWith('--sha='));
        argv.push(`--title=${assertMachineTitle(batchIds.length ? `prepare: ${batchIds.join(', ')}` : preparePrTitle(item, readMainCard(item, git)))}`, `--sha=${sha}`);
      } catch (e) {
        cleanupBody();
        // Legacy shape, kept: a prepare refusal stops before any child runs and its reason IS the message.
        return { outcome: 'refused', reason: String(e.message || e) };
      }
    }
    let audit;
    try { audit = canonicalAudit({ repo: cwd, ref: arg('ref'), sha: arg('sha'), env, refreshMain: checking }); }
    catch { audit = { ok: false, reason: 'canonical-audit-missing', message: 'canonical audit check failed; resolve the full head sha and run node scripts/operations/run.mjs codex-audit --base=origin/main --head=<fullsha>' }; }
    if (audit?.ok !== true) collect('canonical-audit', audit?.reason || 'canonical-audit-missing',
      audit?.message || 'canonical audit check returned no decision', audit?.sha || arg('sha'));
    if (audit?.sha) argv = [...argv.filter(a => !a.startsWith('--sha=')), `--sha=${audit.sha}`];
    const collectOnly = checking || blockers.length > 0;
    if (collectOnly) argv = [...argv.filter(a => a !== '--check' && a !== '--dry-run'), '--check'];
    else if (bypass) {
      try { ({ argv, cleanup: cleanupBody } = withBypassInBody(argv, bypass, cwd)); }
      catch (e) { return { outcome: 'refused', reason: 'pre-pr-review-bypass-unrecorded', detail: `bypass refused — ${e.message}` }; }
    }
    try {
      r = spawn(process.execPath, [PR_LAND_CLI, ...argv, '--json'], {
        encoding: 'utf8', timeout: OPEN_PR_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, cwd, env,
      });
    } catch (e) {
      r = { error: e };
    } finally {
      cleanupBody();
    }
    const child = classifySubmit(r ?? {});
    if (collectOnly) {
      const childBlockers = child.blockers?.length ? child.blockers : (child.outcome === 'refused'
        ? [blocker('pr-land', child.reason, child.detail)]
        : child.reason === 'check-ok' ? [] : [blocker('pr-land', 'preflight-unconfirmed', child.detail || child.reason)]);
      const all = mergeBlockers(blockers, childBlockers);
      if (all.length) return { outcome: 'refused', reason: all[0].reason, blockers: all,
        detail: [formatBlockers(all), ...(child.info || [])].join('\n') };
    }
    return child;
  };
  runner.probeUnknown = (entry) => {
    const unknown = reason => ({ status: 'unknown', reason });
    const argv = entry?.payload?.argv;
    if (!Array.isArray(argv) || argv.some(a => typeof a !== 'string')) return unknown('invalid payload argv');
    if (argv.includes('--dry-run') || argv.includes('--check')) return unknown('request never opens a PR');
    if (typeof entry.error !== 'string' || !entry.error.trim()) return unknown('attempt not proven finished');
    // Only the home's terminal infra report is completion evidence. A timeout/kill (including a nested gh
    // failure) can leave descendants or remote writes alive indefinitely; age never makes it safe to replay.
    const report = entry.error.split('. The PR was NOT opened,')[0];
    const finished = 'open-pr: pr-land did not report a result — blocked-on-infra';
    if ((report !== finished && !report.startsWith(finished + ' — '))
      || /\b(?:time[- ]?out|timed\s+out|ETIMEDOUT|SIG[A-Z0-9]+|kill(?:ed)?|terminat(?:ed|ion)|abort(?:ed)?)\b/i.test(report)) {
      return unknown('attempt not proven finished; resolve by hand');
    }
    const time = typeof entry.lastAttemptAt === 'string' ? Date.parse(entry.lastAttemptAt) : NaN;
    const clock = now();
    if (!Number.isFinite(time) || new Date(time).toISOString() !== entry.lastAttemptAt || !Number.isFinite(clock)
      || clock - time < OPEN_PR_TIMEOUT_MS + 15 * 60_000) return unknown('attempt not settled');
    const ref = entry.payload.ref, shas = argv.filter(a => a.startsWith('--sha=')), sha = shas[0]?.slice(6);
    if (typeof ref !== 'string' || !ref.startsWith('lane/') || shas.length !== 1 || !/^[a-f0-9]{40}$/.test(sha ?? '')
      || argv.filter(a => a.startsWith('--ref=')).length !== 1 || !argv.includes(`--ref=${ref}`)) return unknown('invalid ref or full sha');
    if (spawn !== spawnSync && [ghList, gitRead, repoOf, infraRead].some(r => typeof r !== 'function')) return unknown('no probe in rehearsal');
    try {
      const env = envOpt ?? resolveEnv();
      const io = { cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
      const tip = gitRead ? gitRead('git', ['ls-remote', 'origin', `refs/heads/${ref}`], {
        cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      })
        : execFileSync('git', ['ls-remote', 'origin', `refs/heads/${ref}`], {
          cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
        });
      if (typeof tip !== 'string' || tip.trim() !== `${sha}\trefs/heads/${ref}`) return unknown('remote tip not proven; resolve by hand');
      const repo = repoOf ? repoOf(cwd) : canonicalizeSlug(originSlugOf(cwd));
      if (typeof repo !== 'string' || !repo.trim()) return unknown('origin repo not proven; resolve by hand');
      const remotes = gitRead ? gitRead('git', ['remote', '-v'], {
        cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      }) : execFileSync('git', ['remote', '-v'], {
        cwd, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const origins = typeof remotes === 'string' ? remotes.trim().split(/\r?\n/).filter(line => /^origin\s/.test(line)) : [];
      const fetch = origins.filter(line => line.endsWith(' (fetch)')), push = origins.filter(line => line.endsWith(' (push)'));
      const targetOf = line => resumeTarget(line?.match(/^origin\s+(\S+) \((?:fetch|push)\)$/)?.[1]);
      const target = targetOf(fetch[0]), writeTarget = targetOf(push[0]);
      if (origins.length !== 2 || fetch.length !== 1 || push.length !== 1 || !target || !writeTarget
        || target.repo !== repo || writeTarget.repo !== repo || target.host !== writeTarget.host) {
        return unknown('git target not proven; resolve by hand');
      }
      try {
        const override = process.env.CONVEYOR_INFRA_FILE?.trim();
        const path = override || infraStorePath(primaryRootFromClone(cwd) ?? cwd);
        const raw = infraRead ? infraRead(path) : JSON.parse(readFileSync(path, 'utf8'));
        const rows = Array.isArray(raw) ? raw : raw?.blocked;
        if (!Array.isArray(rows) || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r))) return unknown('attempt repo not proven; resolve by hand');
        const matches = rows.filter(r => r.ref === ref && r.sha === sha);
        if (matches.length !== 1 || typeof matches[0].repo !== 'string' || !matches[0].repo.trim()
          || canonicalizeSlug(matches[0].repo) !== repo) return unknown('attempt repo not proven; resolve by hand');
      } catch (error) { return unknown(`attempt repo not proven; resolve by hand: ${String(error?.message ?? error)}`); }
      const readGh = args => ghList ? ghList(args, io) : execFileSync('gh', args, { ...io, maxBuffer: io.maxBuffer });
      try {
        const target = readGh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']);
        if (typeof target !== 'string' || !target.trim() || canonicalizeSlug(target.trim()) !== repo) return unknown('gh target repo differs from origin; resolve by hand');
      } catch (error) { return unknown(`gh target repo differs from origin; resolve by hand: ${String(error?.message ?? error)}`); }
      try {
        const listingTarget = resumeTarget(readGh(['repo', 'view', '--repo', repo, '--json', 'url', '-q', '.url']));
        if (!listingTarget || listingTarget.host !== target.host || listingTarget.repo !== repo) {
          return unknown('gh listing target not proven to match origin; resolve by hand');
        }
      } catch (error) { return unknown(`gh listing target not proven; resolve by hand: ${String(error?.message ?? error)}`); }
      return decideResumeProbe({ ref, sha, rows: JSON.parse(readGh(['pr', 'list', '--repo', repo, '--head', ref, '--state', 'all', '--limit', '50',
        '--json', 'number,state,headRefName,headRefOid,baseRefName,isCrossRepository,author,url,labels'])) });
    } catch (error) { return unknown(String(error?.message ?? error)); }
  };
  return runner;
}

/**
 * The sink. It returns the classification rather than throwing on a refusal: a home that REFUSED has answered
 * the question, and that answer belongs in the run record where the caller can read which guard fired. Only a
 * genuinely unusable result is an error.
 */
export function createOpenPrSinks({ run = createPrLandRunner() } = {}) {
  const sinks = {
    ['open-pr.submit']: async (payload) => {
      const out = run({ argv: payload.argv, skipPrePrReview: payload.skipPrePrReview, actor: payload.actor, operatorInstruction: payload.operatorInstruction });
      // A REQUESTED `--dry-run` classifies as `unrun` too (it opens nothing, by design), but it is not the
      // "environment could not complete" case this throw exists for — the caller asked for a rehearsal and
      // got one. Throwing here misreports a working preview as a failure (found dogfooding this operation's
      // own step-2 dry-run instructions).
      //
      // Keyed on `out.reason === 'dry-run'` — the HOME'S OWN reported reason — never on whether `--dry-run`
      // was in the request argv. A request can carry `--dry-run` and still genuinely fail to run (spawn
      // error, kill signal, unparseable stdout) before pr-land ever reaches its own dry-run branch; keying
      // on the request would silently swallow that as an unremarkable rehearsal instead of throwing it,
      // masking a real infrastructure failure. Found by independent review of this very fix (PR #1715).
      if (out.outcome === 'unrun' && out.reason !== 'dry-run' && out.pr != null) {
        // #79 — the PR exists; never claim it was not opened.
        throw new Error(`open-pr: PR #${out.pr} is open${out.url ? ` (${out.url})` : ''}, but the home stopped after opening it: ${out.reason}${out.detail ? ` — ${out.detail}` : ''}`);
      }
      if (out.outcome === 'unrun' && out.reason !== 'dry-run') {
        throw new Error(
          `open-pr: pr-land did not report a result — ${out.reason}${out.detail ? ` — ${out.detail}` : ''}. The PR was NOT opened, and this is not a `
          + 'refusal you can fix by editing the request. On a host with no `gh` credential this is expected: '
          + `submit the planned argv through a channel that has one — ${JSON.stringify(payload.argv)}`,
        );
      }
      return out;
    },
  };
  if (typeof run.probeUnknown === 'function') sinks['open-pr.submit'].resolveUnknown = (entry) => run.probeUnknown(entry);
  return sinks;
}
