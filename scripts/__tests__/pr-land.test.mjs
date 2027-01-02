/**
 * @file scripts/__tests__/pr-land.test.mjs
 * @description Unit proof of the pure helpers in `scripts/pr-land.mjs` — the self-approved-PR landing
 *   substrate for #2138 Fork 5 (#2153): the `gh pr create`/`gh pr merge` arg construction and the
 *   check-classification that decides merge-vs-wait-vs-abort. The live gh/git driver is the I/O boundary.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, renameSync, symlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { drainScoredGit } from './fixtures/drain-scored-git.mjs';
import * as prLand from '../pr-land.mjs';
import { classifyPushFailure, redactPushStderr, parseLsRemoteSha } from '../pr-land.mjs';
import { pushFailedDetail, mergeMethodFlag, buildCreateArgs, prCreateBodyGuard, liveBodyLandGuard, buildMergeArgs, buildRenumberHealArgs, buildRegenArgs, buildAddLabelArgs, classifyChecks, planPrLand, pollVerdict, isPostLandTreeDirty, postLandSkips, postLandReport, scopeHealChangedPaths, resolveProducerReviewLabel, resolveRosterReconcile, resolveParkLabel, withAuthorStamp, composePrBody, PARK_LABELS, decideHoldReadyStrip, isAcceptedAtHead, resolveDraft, isMainFixPr, decideReadyOnOpen, applyLabelWithRetry, unlabelledHandOffLabel, landTimeBodyGate } from '../pr-land.mjs';
import { HOME_REASONS } from '../operations/pr-land-reasons.mjs';
import { REVIEW_LABELS, REVIEW_LABEL_META, READY_TO_MERGE_LABEL, scoreEscalation } from '../lib/review-escalation.mjs';
import { buildAuthorActorMarker, parseAuthorActorId } from '../lib/review-independence.mjs';
import { PANEL_LENSES } from '../lib/review-core.mjs';
import { createHash } from 'node:crypto';
import { readApprovalRecord, approvalExternalId, APPROVAL_CHECK_NAME, PINNED_APP_ID_SHA256 } from '../lib/approval-record.mjs';
import redTeamSettings from '../settings/red-team.json';

afterEach(() => vi.unstubAllEnvs());

describe('ready-on-open acquisition', () => {
  const headSha = 'a'.repeat(40);
  const guard = 'scripts/settings/pr-land-ready.json';
  const request = { active: true, repo: 'o/r', headSha, remote: 'origin', base: 'main' };
  const runGit = vi.fn(args => args[0] === 'show'
    ? JSON.stringify({ prLandReady: { guardConfigPaths: [guard] } }) : `${guard}\n`);
  it('passes the pinned head to the reader and refuses when the reader refuses', () => {
    const reader = vi.fn(() => ({ ok: false, reason: 'missing' }));
    expect(prLand.classifyReadyOnOpen(request, { runGit, reader }).ready).toBe(false);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith({ repo: 'o/r', headSha });
    reader.mockReturnValue({ ok: true, rulingId: 'R474' });
    expect(prLand.classifyReadyOnOpen(request, { runGit, reader }).ready).toBe(true);
    expect(runGit).toHaveBeenCalledWith(['diff', '--name-only', '--no-renames', `origin/main...${headSha}`]);
  });
  it('rename into a guard-config path preserves the outside source path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'approval-rename-'));
    const git = args => String(execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null',
      '-c', 'commit.gpgSign=false', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args],
    { encoding: 'utf8', timeout: 10_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }));
    try {
      git(['init']);
      mkdirSync(join(dir, 'scripts/settings'), { recursive: true });
      writeFileSync(join(dir, guard), JSON.stringify({ prLandReady: { guardConfigPaths: ['scripts/settings/guard.json'] } }));
      writeFileSync(join(dir, 'outside.mjs'), 'unchanged content\n');
      git(['add', '.']); git(['commit', '-m', 'base']);
      git(['update-ref', 'refs/remotes/origin/main', git(['rev-parse', 'HEAD']).trim()]);
      renameSync(join(dir, 'outside.mjs'), join(dir, 'scripts/settings/guard.json'));
      git(['add', '.']); git(['commit', '-m', 'rename']);
      const pinned = git(['rev-parse', 'HEAD']).trim();
      const paths = [];
      const runGit = args => {
        const result = git(args);
        if (args[0] === 'diff') paths.push(...result.trim().split('\n'));
        return result;
      };
      const reader = vi.fn(() => ({ ok: true, rulingId: 'R474' }));
      expect(prLand.classifyReadyOnOpen({ ...request, headSha: pinned }, { runGit, reader }).ready).toBe(false);
      expect(paths).toEqual(['outside.mjs', 'scripts/settings/guard.json']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('requests rename-safe diff acquisition for the pinned range', () => {
    const reader = vi.fn(() => ({ ok: true, rulingId: 'R474' }));
    const renamed = vi.fn(args => args[0] === 'show' ? runGit(args)
      : args.includes('--no-renames') ? `outside.mjs\n${guard}\n` : `${guard}\n`);
    expect(prLand.classifyReadyOnOpen(request, { runGit: renamed, reader }).ready).toBe(false);
    expect(renamed).toHaveBeenCalledWith(['diff', '--name-only', '--no-renames', `origin/main...${headSha}`]);
  });
  it('skips approval lookup when readiness cannot affect draft state', () => {
    const reader = vi.fn(); const git = vi.fn();
    const { active, ...productionRequest } = request;
    expect(prLand.classifyReadyOnOpen(productionRequest, { runGit: git, reader }).ready).toBe(false);
    expect(reader).not.toHaveBeenCalled();
    expect(git).not.toHaveBeenCalled();
  });
  it('refuses unavailable diff evidence and never reads an approval for it', () => {
    const reader = vi.fn();
    const git = vi.fn(() => { throw new Error('unavailable'); });
    expect(prLand.classifyReadyOnOpen(request, { runGit: git, reader }).ready).toBe(false);
    expect(reader).not.toHaveBeenCalled();
  });
});

it('open-only runCli labels a failed net-diff read review:human and emits the review label', () => {
  // A scored leaf control is necessary: omitting netDiffScored also fails closed,
  // so the failed-read assertion alone cannot catch that wiring mutation.
  function run(failDiff, { plantedLane = false } = {}) {
    const base = mkdtempSync(join(tmpdir(), 'pr-land-net-diff-'));
    const dir = plantedLane ? join(base, 'webeverything', 'lane-1') : base;
    // A lane behind a link: the folder it really is has no lane's name.
    const real = plantedLane === 'linked' ? join(base, 'work') : dir;
    if (plantedLane) mkdirSync(join(real, '.git'), { recursive: true });
    if (plantedLane === 'linked') {
      mkdirSync(join(base, 'webeverything'));
      symlinkSync(real, dir);
    }
    if (plantedLane === 'address-file') {
      mkdirSync(join(dir, '.git', 'remotes'));
      writeFileSync(join(dir, '.git', 'remotes', 'origin'), 'URL: elsewhere\n');
    }
    const settings = plantedLane === 'address' ? 'local\0remote.origin.url\nhttps://example.invalid/x.git\0' : 'local\0hook.x.command\nprogram\0';
    const trace = join(dir, 'effects.jsonl');
    const root = pathToFileURL(resolve('scripts') + '/').href;
    const sha = 'a'.repeat(40);
    const record = `import { appendFileSync } from 'node:fs';
      const effect = value => appendFileSync(${JSON.stringify(trace)}, JSON.stringify(value) + '\\n');`;
    // Substitute unrelated admission/forge effects; keep runCli, the shared Git
    // net-diff computation and the producer rubric intact (as in pr-land-preflight).
    const stubs = {
      './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ ok: true });',
      './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ ok: true });',
      './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
      './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async request => ({ body: request.body, status: "small" });',
      './lib/forge-land-provider.mjs': `${record}
        export const createGhLandProvider = () => ({
          listOpenByHead: () => [{ number: 7 }],
          viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: 'Update a leaf card.' }),
          ensureLabel: () => {},
          addLabel: (pr, label) => effect(['add-label', pr, label]),
          removeLabel: (pr, label) => effect(['remove-label', pr, label]),
          editBody: () => {},
        });`,
    };
    const loader = join(dir, 'loader.mjs');
    const preload = join(dir, 'preload.mjs');
    writeFileSync(loader, `const stubs = ${JSON.stringify(stubs)};
      export async function resolve(specifier, context, next) {
        if (context.parentURL === ${JSON.stringify(root + 'pr-land.mjs')} && stubs[specifier]) {
          const original = new URL(specifier, context.parentURL).href;
          return { url: 'data:text/javascript,' + encodeURIComponent('export * from ' + JSON.stringify(original) + ';' + stubs[specifier]), shortCircuit: true };
        }
        return next(specifier, context);
      }`);
    writeFileSync(preload, `import cp from 'node:child_process';
      import { syncBuiltinESMExports, register } from 'node:module';
      ${record}
      const scoredGit = ${drainScoredGit.toString()};
      cp.execFileSync = (cmd, args) => {
        effect([cmd, args]);
        if (cmd === 'node') return ''; // independently tested locus linter
        if (cmd !== 'git') throw new Error('unexpected external effect: ' + cmd);
        while (args[0] === '-c') args = args.slice(2);
        if (args[0] === '--version') return 'git version 2.50.0\\n';
        if (${Boolean(plantedLane)} && args[0] === 'config') return ${JSON.stringify(settings)};
        if (args[0] === 'rev-parse' && args.includes('--git-common-dir') && args.includes('--git-dir')) return ${JSON.stringify(`${join(dir, '.git')}\n${join(dir, '.git')}\n`)};
        if (${Boolean(plantedLane)} && args[0] === 'ls-files') return '';
        if (args[0] === 'diff' && ${failDiff}) {
          effect(['diff-failed']); throw Object.assign(new Error('net-diff read unavailable'), { status: 128 });
        }
        if (args[0] === 'rev-parse' && args.includes('--absolute-git-dir') && !args.includes('--git-common-dir')) return ${JSON.stringify(dir)};
        const result = scoredGit(args, { gitDir: ${JSON.stringify(dir)}, head: ${JSON.stringify(sha)} });
        if (result) {
          if (result.status) throw Object.assign(new Error(result.stderr), result);
          return result.stdout;
        }
        if (args[0] === 'remote') return 'https://github.com/web-everything/web-everything.git';
        if (args[0] === 'show') throw new Error('no manifest');
        if (['push', 'fetch', 'log'].includes(args[0])) return '';
        throw new Error('unexpected git command: ' + args.join(' '));
      };
      syncBuiltinESMExports(); register(${JSON.stringify(pathToFileURL(loader).href)});`);
    try {
      const child = spawnSync(process.execPath, ['--import', preload, resolve('scripts/pr-land.mjs'),
        `--repo=${dir}`, '--ref=lane/net-diff', '--no-wait', '--json', '--body=Update a leaf card.'], {
        cwd: dir, encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, TMPDIR: dir, WE_COORDINATION_ROOT: dir, WE_POLICY_CASCADE_LOG: '0', WE_REVIEW_LEDGER_MODE: 'off' },
      });
      expect(child.status, child.stderr + child.stdout).toBe(plantedLane ? 3 : 0);
      return { result: JSON.parse(child.stdout.trim()),
        effects: readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse) };
    } finally { rmSync(base, { recursive: true, force: true }); }
  }

  // A lane whose own settings name a program gets no push.
  const planted = run(false, { plantedLane: true });
  expect(planted.result).toMatchObject({ reason: 'push-failed', detail: expect.stringMatching(/git settings/) });
  expect(planted.effects.filter(([cmd, args]) => cmd === 'git' && args?.[0] === 'push')).toEqual([]);
  // Nor does one reached through a link.
  const linked = run(false, { plantedLane: 'linked' });
  expect(linked.result).toMatchObject({ reason: 'push-failed', detail: expect.stringMatching(/git settings/) });
  // Neither does a lane whose push address is another one, or comes from a file.
  for (const [kind, why] of [['address', /not the known address/], ['address-file', /remote address file/]]) {
    const refused = run(false, { plantedLane: kind });
    expect(refused.result).toMatchObject({ reason: 'push-failed', detail: expect.stringMatching(why) });
    expect(refused.effects.filter(([cmd, args]) => cmd === 'git' && args?.[0] === 'push')).toEqual([]);
  }

  const failed = run(true);
  expect(failed.effects).toContainEqual(['diff-failed']);
  expect(failed.effects).toContainEqual(['add-label', 7, 'review:human']);
  expect(failed.result).toMatchObject({ reason: 'opened', merged: false, pr: 7, reviewLabel: 'review:human' });

  const scored = run(false);
  expect(scored.effects).not.toContainEqual(['add-label', 7, 'review:human']);
  expect(scored.result).toMatchObject({ reason: 'opened', merged: false, pr: 7 });
  expect(scored.result).not.toHaveProperty('reviewLabel');
}, 90_000);

// ── #2844 · the AUTHOR STAMP pr-land writes at PR-open ─────────────────────────────────────────────────────────
// PR #1100 review: this half had ZERO coverage. `withAuthorStamp` was module-private and read a module-scope
// marker, so mutating it to stop stamping passed all 65 pr-land tests — while silently disarming the whole
// self-clear mechanism, which needs BOTH halves (this stamp, and review-set-label's comparison against it) to
// mean anything. The producer's half is proved here, round-trip through the REAL reader, plus the wiring that
// puts it on the body `gh pr create` actually receives.
describe('#2844 — pr-land stamps the PR author into the body at open', () => {
  const MARKER = buildAuthorActorMarker('sess-author-1');

  it('THE STAMP IS WRITTEN, and the real reader gets the author id back (round-trip, not substring)', () => {
    const stamped = withAuthorStamp('Resolve #1: something real.', MARKER);
    expect(stamped).not.toBe('Resolve #1: something real.');
    expect(parseAuthorActorId(stamped)).toBe('sess-author-1');
    // The human body survives intact — the stamp is appended, never a replacement.
    expect(stamped).toContain('Resolve #1: something real.');
  });

  it('is IDEMPOTENT — a re-run never appends a second stamp, and never re-attributes an existing one', () => {
    const once = withAuthorStamp('body', MARKER);
    expect(withAuthorStamp(once, MARKER)).toBe(once);
    // A DIFFERENT session re-running the producer must not overwrite the original attribution.
    const other = withAuthorStamp(once, buildAuthorActorMarker('sess-later'));
    expect(other).toBe(once);
    expect(parseAuthorActorId(other)).toBe('sess-author-1');
  });

  it('no session id → NO marker, and an empty body is left untouched (never a marker-only #2324 body)', () => {
    expect(withAuthorStamp('body', '')).toBe('body');
    for (const empty of ['', '   ', null, undefined]) expect(withAuthorStamp(empty, MARKER)).toBe(empty);
  });

  it('THE WIRING: composePrBody — the body gh actually receives carries BOTH the manifest and the stamp', () => {
    // The mutation this catches is "the composition stops calling withAuthorStamp" — the create body is what the
    // reviewer's independence check later reads, so a stamp that exists but is never attached buys nothing.
    const manifest = { schema: 1, repos: [] };
    const composed = composePrBody('Resolve #1: real.', manifest, MARKER);
    expect(parseAuthorActorId(composed)).toBe('sess-author-1');
    expect(composed).toContain('Resolve #1: real.');
    // …and with no manifest the stamp is still attached (the ordinary single-repo lane).
    expect(parseAuthorActorId(composePrBody('Resolve #1: real.', null, MARKER))).toBe('sess-author-1');
  });

  it('SOURCE CONTRACT: the create body and the re-run backfill BOTH go through composePrBody', () => {
    // Belt-and-braces on the one thing a pure test cannot see: that the module-scope CREATE_BODY, and the
    // best-effort edit that backfills an already-open PR, are built by the composer rather than around it.
    const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
    expect(src).toMatch(/(?:const|let) CREATE_BODY = composePrBody\(BODY\)/); // R893: let, reassigned only to append the deferred-to-CI disclosure
    expect(src.match(/^\s*CREATE_BODY = /gm)).toHaveLength(1);
    expect(src).toMatch(/const updated = composePrBody\(liveBody\)/);
  });
});

describe('resolveProducerReviewLabel — #2307 deterministic review-escalation label AT PR-OPEN', () => {
  it('omitted net-diff scoring evidence fails closed even with a supplied leaf diff', () => {
    const v = resolveProducerReviewLabel({ changedFiles: ['backlog/leaf.md'], diffLines: 2, diffHunks: '@@ -1 +1 @@\n-old\n+new\n' });
    expect(v.label).toBe(REVIEW_LABELS.human);
    expect(v.humanRequired).toBe(true);
    expect(v.reasons.join(' ')).toContain('net diff unverified (unscored)');
    expect(v.reasons.join(' ')).toContain('human review of the full diff');
  });

  it.each([undefined, null, false, 1, 'true'])('netDiffScored=%s cannot verify a diff without explicit true', netDiffScored => {
    expect(resolveProducerReviewLabel({ changedFiles: ['backlog/leaf.md'], diffLines: 2, netDiffScored }))
      .toMatchObject({ label: REVIEW_LABELS.human, humanRequired: true });
  });

  it('explicitly scored leaf diff needs no review hold', () => {
    expect(resolveProducerReviewLabel({ changedFiles: ['backlog/leaf.md'], diffLines: 2, netDiffScored: true }))
      .toMatchObject({ label: null, humanRequired: false });
  });

  it('a DECLARATIVE-LEASH diff (the roster — the encoded policy itself) → review:human, applied', () => {
    vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', 'broad'); // Restore-path integration through the producer.
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/lib/gate-config.mjs'], diffLines: 10 });
    expect(v.label).toBe(REVIEW_LABELS.human);
    expect(v.apply).toBe(true);
    expect(v.humanRequired).toBe(true);
    expect(v.reasons.join(' ')).toMatch(/gate-self/);
  });
  it('#2771/#2785 — a policy-tier DERIVATION-CODE diff → review:pending (the committee), never review:human', () => {
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/lib/review-escalation.mjs'], diffLines: 10 });
    expect(v.label).toBe(REVIEW_LABELS.pending);
    expect(v.apply).toBe(true);
    expect(v.humanRequired).toBe(false);
    expect(v.reasons.join(' ')).toMatch(/gate-derivation/);
  });
  it('#2771 Fork A — a STATUTE diff is UNCHANGED by the narrowing: still review:human', () => {
    vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', 'broad'); // Restore-path integration through the producer.
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['docs/agent/platform-decisions.md'], diffLines: 10 });
    expect(v.label).toBe(REVIEW_LABELS.human);
    expect(v.humanRequired).toBe(true);
    expect(v.reasons.join(' ')).toMatch(/statute/);
  });
  it('an escalating non-gate-self diff (blast-radius) → review:pending, applied', () => {
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/pr-land.mjs'], diffLines: 10 });
    expect(v.label).toBe(REVIEW_LABELS.pending);
    expect(v.apply).toBe(true);
    expect(v.humanRequired).toBe(false);
  });
  it('a leaf diff with no escalation signal → no review label at all', () => {
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['backlog/2307-x.md'], diffLines: 10 });
    expect(v.label).toBe(null);
    expect(v.apply).toBe(false);
  });
  it('cross-repo + dismissed-findings signals off the manifest also escalate (review:pending)', () => {
    expect(resolveProducerReviewLabel({ netDiffScored: true, crossRepo: true }).label).toBe(REVIEW_LABELS.pending);
    expect(resolveProducerReviewLabel({ netDiffScored: true, dismissedFindings: 2 }).label).toBe(REVIEW_LABELS.pending);
  });
  it('a PR that already carries the verdict label is NOT re-applied (idempotent — never a double-apply)', () => {
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/pr-land.mjs'], diffLines: 10, currentLabels: [REVIEW_LABELS.pending] });
    expect(v.label).toBe(REVIEW_LABELS.pending);
    expect(v.apply).toBe(false);
  });
  it('#2890 — accepts diffHunks and is otherwise unaffected by it (pure plumbing, no detector reads it yet)', () => {
    const hunks = '@@ -1,2 +1,2 @@\n-old\n+new\n';
    const withHunks = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/pr-land.mjs'], diffLines: 10, diffHunks: hunks });
    const withoutHunks = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['scripts/pr-land.mjs'], diffLines: 10 });
    expect(withHunks.label).toBe(withoutHunks.label);
    expect(withHunks.apply).toBe(withoutHunks.apply);
    expect(withHunks.humanRequired).toBe(withoutHunks.humanRequired);
    expect(withHunks.reasons).toEqual(withoutHunks.reasons);
    expect(() => resolveProducerReviewLabel({ netDiffScored: true, diffHunks: undefined })).not.toThrow();
  });
  it('#2890-review-fix finding 1 — the producer-side default is null (NOT COMPUTED), never the fail-open \'\'', () => {
    // `scoreEscalation` is what a follow-on detector reads, so the producer wrapper must not re-introduce the
    // `''` default underneath it: a `resolveProducerReviewLabel` caller with no diff in hand must be
    // distinguishable from one whose diff genuinely has no content.
    expect(scoreEscalation({ changedFiles: ['scripts/pr-land.mjs'] }).diffHunks).toBeNull();
    expect(scoreEscalation({ changedFiles: ['scripts/pr-land.mjs'], diffHunks: '' }).diffHunks).toBe('');
  });
});

describe('decideHoldReadyStrip — #2832/#984 findings 4+5 (held signal + observed-label strip gate)', () => {
  const rtm = READY_TO_MERGE_LABEL;
  it('#5 — a held PR that OBSERVABLY carries ready-to-merge is stripped, regardless of this run\'s applyLabel', () => {
    // currentLabels reflects the PR (add succeeded on a prior run / this run); the strip fires off THAT, not a
    // this-run `labelApplied` flag — so a transient add failure this pass can never leave a stale go-ahead.
    for (const hold of [REVIEW_LABELS.human, REVIEW_LABELS.pending, REVIEW_LABELS.changes]) {
      expect(decideHoldReadyStrip(hold, [rtm])).toEqual({ held: true, strip: true });
    }
  });
  it('#4 — a held PR with NO ready-to-merge to strip is STILL flagged held (distinct from an apply failure)', () => {
    // No go-ahead present ⇒ nothing to strip, but the PR is deliberately held — `held` stays true so the workflow
    // never re-labels it. This is the signal that is NOT `labelApplied:false`.
    expect(decideHoldReadyStrip(REVIEW_LABELS.human, [])).toEqual({ held: true, strip: false });
    expect(decideHoldReadyStrip(REVIEW_LABELS.pending, ['some:other'])).toEqual({ held: true, strip: false });
  });
  it('a non-hold verdict (or null) is neither held nor a strip — a clean/accepted PR keeps its go-ahead', () => {
    expect(decideHoldReadyStrip(null, [rtm])).toEqual({ held: false, strip: false });
    expect(decideHoldReadyStrip(REVIEW_LABELS.accepted, [rtm])).toEqual({ held: false, strip: false });
  });
  it('handles {name}-shaped observed labels, not just strings', () => {
    expect(decideHoldReadyStrip(REVIEW_LABELS.human, [{ name: rtm }])).toEqual({ held: true, strip: true });
  });
  it('#984 R4 — an OBSERVED hold is STICKY: a clean fresh verdict on an already-held PR is STILL held (and strips a stray go-ahead)', () => {
    // The fresh rubric came back clean (verdict null / accepted), but the PR ALREADY carries review:human (a prior
    // park, a #2409 re-park, a human). Without stickiness pr-land emits held:false and its unconditional
    // applyLabel() leaves the PR held AND ready — the forbidden state. `held` must stay true off the observed hold.
    expect(decideHoldReadyStrip(null, [REVIEW_LABELS.human, rtm])).toEqual({ held: true, strip: true });
    expect(decideHoldReadyStrip(REVIEW_LABELS.accepted, [REVIEW_LABELS.pending])).toEqual({ held: true, strip: false });
  });
  it('#984 minor 1 — the strip is belt-and-braced on this-run labelApplied when the live label read FAILS OPEN to []', () => {
    // A transient `gh pr view --json labels` miss caught to currentLabels=[] would (off observed labels alone)
    // return strip:false and leave the go-ahead this run just stamped. `labelApplied` (this run added ready-to-merge)
    // forces the strip so a held PR is never left ready on a read hiccup.
    expect(decideHoldReadyStrip(REVIEW_LABELS.human, [], { labelApplied: true })).toEqual({ held: true, strip: true });
    // …but without the go-ahead actually present or applied this run, there is nothing to strip.
    expect(decideHoldReadyStrip(REVIEW_LABELS.human, [], { labelApplied: false })).toEqual({ held: true, strip: false });
  });
  // #984 F3 — THE MISSING SHAPE, and the exact boundary of what the `labelApplied` belt can cover. The belt
  // engages only once `held` is true, and with a failed label read (`currentLabels` caught to `[]`) AND a clean
  // fresh verdict there is NO hold evidence from either input — so a genuinely held PR this run just stamped is
  // left held-and-ready. That is a real residual and it is pinned here rather than papered over.
  //
  // It is NOT fixable by widening: computing `strip` from `labelApplied` independently of `held` (the review's
  // suggested shape) would strip the go-ahead from EVERY healthy PR the producer just stamped — the second
  // assertion below is what that widening would break. The residual is covered DOWNSTREAM instead, by the
  // drain's `decideParkReadyStrip` seam, which strips on observed holds every pass for all three hold labels
  // with no dependence on this run's reads. The doc on `decideHoldReadyStrip` states exactly this scope.
  it('#984 F3 — a clean fresh verdict + a failed label read is NOT held, so the belt does not engage', () => {
    expect(decideHoldReadyStrip(null, [], { labelApplied: true })).toEqual({ held: false, strip: false });
  });
  it('#984 F3 — and it must stay that way: a healthy PR must never be un-queued by its own go-ahead stamp', () => {
    // The happy path — clean rubric, no hold anywhere, this run added ready-to-merge. `strip` MUST be false.
    expect(decideHoldReadyStrip(null, [READY_TO_MERGE_LABEL], { labelApplied: true })).toEqual({ held: false, strip: false });
    expect(decideHoldReadyStrip(REVIEW_LABELS.accepted, [READY_TO_MERGE_LABEL], { labelApplied: true })).toEqual({ held: false, strip: false });
  });
});

describe('pr-land post-land dirty-probe (#2225 — deps-symlinked clone must still heal/regen)', () => {
  it('a tree whose ONLY dirt is the untracked node_modules symlink is NOT blocking-dirty', () => {
    // `git status --porcelain --untracked-files=no` already hides it; the extra guard covers a tracked symlink.
    expect(isPostLandTreeDirty('?? node_modules\n')).toBe(false);
    expect(isPostLandTreeDirty(' M node_modules\n')).toBe(false);
    expect(isPostLandTreeDirty('')).toBe(false);
  });
  it('a genuinely TRACKED-dirty file blocks (a detached checkout could sweep it into the post-land commit)', () => {
    expect(isPostLandTreeDirty(' M .claude/skills/batch-backlog-items/claims.json\n')).toBe(true);
    expect(isPostLandTreeDirty(' M src/_data/blocks.json\n?? node_modules\n')).toBe(true);
  });
  it('postLandSkips lists only the steps that actually skipped (loud-skip surfacing)', () => {
    expect(postLandSkips({ skipped: true }, { done: [], failed: [] })).toEqual(['heal']);
    expect(postLandSkips({ healed: false }, { skipped: true })).toEqual(['regen']);
    expect(postLandSkips({ skipped: true }, { skipped: true })).toEqual(['heal', 'regen']);
    expect(postLandSkips({ healed: true }, { done: ['x'] })).toEqual([]);
    expect(postLandSkips(null, null)).toEqual([]);
  });
});

describe('postLandReport — the success line never throws when regen/heal is skipped or unset (#2218)', () => {
  it('SKIPPED regen (dirty checkout) reports "skipped", it does NOT read regen.done.length and crash', () => {
    // The reported bug: `regen` is `{ skipped:true, done:[], failed:[] }` (or unset) on the dirty-checkout /
    // --no-regen path; the old `regen.done.length` read threw a TypeError and misreported a successful land.
    const regen = { skipped: true, done: [], failed: [], warning: 'skipped derived-artifact regen — …' };
    expect(() => postLandReport(null, regen)).not.toThrow();
    expect(postLandReport(null, regen)).toBe('; derived-artifact regen: skipped (tracked-dirty tree)');
  });
  it('--no-regen / --no-heal (both null) → empty suffix, no throw', () => {
    expect(postLandReport(null, null)).toBe('');
  });
  it('a regen that ran but changed nothing reports "regenerated: none" (not a crash, not silence)', () => {
    expect(postLandReport(null, { done: [], failed: [] })).toBe('; regenerated: none');
  });
  it('reports the healed collisions and the regenerated artifacts on the happy path', () => {
    const heal = { healed: true, renumbered: [{ oldNum: '2219', newNum: '2220' }] };
    const regen = { done: ['npm run gen:inventory'], failed: [] };
    expect(postLandReport(heal, regen)).toBe('; healed id collision(s): #2219→#2220; regenerated: npm run gen:inventory');
  });
  it('a skipped heal reports skipped; a non-fatal regen failure is surfaced', () => {
    expect(postLandReport({ skipped: true }, { done: [], failed: [{ cmd: 'npm run gen:reference-index' }] }))
      .toBe('; id-collision heal: skipped (tracked-dirty tree); regen failed (non-fatal): npm run gen:reference-index');
  });
  it('tolerates a regen object missing its arrays entirely (optional-chained reads)', () => {
    expect(() => postLandReport({}, {})).not.toThrow();
    expect(postLandReport({}, {})).toBe('; regenerated: none');
  });
});

describe('pr-land pure helpers (#2138 Fork 5 / #2153)', () => {
  const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
  it('maps merge methods to gh flags (default = --merge, the no-ff history the drain wants)', () => {
    expect(mergeMethodFlag('merge')).toBe('--merge');
    expect(mergeMethodFlag('squash')).toBe('--squash');
    expect(mergeMethodFlag('rebase')).toBe('--rebase');
    expect(mergeMethodFlag(undefined)).toBe('--merge');
    expect(mergeMethodFlag('bogus')).toBe('--merge');
  });

  it('builds a self-approved PR create (NO reviewer; body never dropped; --fill only when nothing given)', () => {
    // Bare create (no title, no body): --fill autofills both from commits — the fallback branch.
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x' }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/2153-x', '--fill']);
    // No --reviewer is ever added — self-approved (0 required approvals, #2152).
    expect(buildCreateArgs({ base: 'main', head: 'lane/2153-x' })).not.toContain('--reviewer');
    // With an explicit title+body: --title/--body, NO --fill (an explicit pair is complete on its own).
    const withTitle = buildCreateArgs({ base: 'main', head: 'lane/2153-x', title: 'land #2153', body: 'b' });
    expect(withTitle).toContain('--title');
    expect(withTitle).not.toContain('--fill');
    expect(withTitle[withTitle.indexOf('--body') + 1]).toBe('b');
    // BODY WITHOUT TITLE (the #2170 dismissals path): the body is HONORED, not dropped — and no --fill (which
    // is unusable for a remote-only lane/* head). The pr-land CLI derives a title from the commit subject so
    // a real create is always complete; this pure builder faithfully keeps the body regardless.
    const bodyOnly = buildCreateArgs({ base: 'main', head: 'lane/2170-x', body: '## Dismissed review findings\n- x' });
    expect(bodyOnly).toContain('--body');                     // body is present…
    expect(bodyOnly[bodyOnly.indexOf('--body') + 1]).toBe('## Dismissed review findings\n- x'); // …and unmangled
    expect(bodyOnly).not.toContain('--fill');                 // never --fill when a body is supplied
    // TITLE WITHOUT BODY (#2176): a title-only argv drops gh into an interactive body prompt and fails
    // headless — so the builder must ALWAYS carry a body when a title is present (an empty `--body ""`),
    // and never fall back to --fill (unusable for a remote-only lane/* head).
    const titleOnly = buildCreateArgs({ base: 'main', head: 'lane/2176-x', title: 'land #2176', body: null });
    expect(titleOnly).toContain('--body');                    // a body is always present…
    expect(titleOnly[titleOnly.indexOf('--body') + 1]).toBe(''); // …an explicit empty body (non-interactive)
    expect(titleOnly).not.toContain('--fill');                // never --fill for a lane/* head
  });

  it('#6774 prCreateBodyGuard — refuses a body with a closing keyword + #N (would auto-close a PR on merge)', () => {
    expect(prCreateBodyGuard('Fixes #6774 sitting ready').ok).toBe(false);
    expect(prCreateBodyGuard('resolves: #12').ok).toBe(false);
    expect(prCreateBodyGuard('Fixes card 6774, see PR 6774 and #6774').ok).toBe(true);
  });

  it('#6774 round 2 — qualified and URL closing refs are refused too', () => {
    expect(prCreateBodyGuard('Fixes web-everything/web-everything#6774').ok).toBe(false);
    expect(prCreateBodyGuard('closes https://github.com/web-everything/web-everything/pull/6774').ok).toBe(false);
    expect(prCreateBodyGuard('See web-everything/web-everything#6774 for context').ok).toBe(true);
  });

  describe('#6774 round 2 — liveBodyLandGuard (the land-time check on an EXISTING PR body)', () => {
    const viewing = (body) => vi.fn(() => ({ body }));
    const guard = (viewPr) => liveBodyLandGuard({ viewPr, prNum: '42', base: 'main' });

    it('refuses an existing PR body carrying a closing keyword + reference (every GitHub ref shape)', () => {
      for (const body of [
        'Fixes #6774 sitting ready',
        'closes: #12',
        'Resolves web-everything/web-everything#6774',
        'fixed https://github.com/web-everything/web-everything/issues/6774',
        '## Summary\n- tidy\n\nCLOSES https://github.com/o/r/pull/9',
      ]) {
        const viewPr = viewing(body);
        const g = guard(viewPr);
        expect(g.ok).toBe(false);
        expect(g.reason).toBe('closing-keyword-body');
        expect(g.detail).toMatch(/#42/);
        expect(viewPr).toHaveBeenCalledWith('42', 'body'); // the LIVE body was read, not the invocation's
      }
    });

    it('fails closed when the live body cannot be read (gh throws, no body field, non-string body)', () => {
      const unreadable = [
        vi.fn(() => { throw new Error('gh: HTTP 502'); }),
        vi.fn(() => ({})),
        vi.fn(() => ({ body: null })),
        vi.fn(() => ({ body: 17 })),
        vi.fn(() => null),
        vi.fn(() => undefined),
      ];
      for (const viewPr of unreadable) {
        const g = guard(viewPr);
        expect(g.ok).toBe(false);
        expect(g.reason).toBe('live-body-unconfirmed');
        expect(g.detail).toMatch(/could not be read/);
      }
    });

    it('a closing ref outranks an otherwise real body; an empty live body is still refused as empty-body', () => {
      expect(guard(viewing('## Real summary\n\nlong text… Fixes #1')).reason).toBe('closing-keyword-body');
      for (const empty of ['', '   ', '\n\t ']) expect(guard(viewing(empty)).reason).toBe('empty-body');
    });

    it('allows a real body that names cards/PRs without a closing keyword', () => {
      const g = guard(viewing('## Summary\nReinforces card 6774; see PR 6818 and web-everything/web-everything#6774.'));
      expect(g).toEqual({ ok: true });
    });

    it('runCli routes the label-when-green step through the guard and emits its refusal (exit 3) before labelling', () => {
      const src = readFileSync(resolve('scripts/pr-land.mjs'), 'utf8');
      const cli = src.slice(src.indexOf('async function runCli('));
      // The gate's own result (same variable) drives the refusal, uses the REAL forge port, and sits inside
      // the label-when-green block, before applyLabel(). Both helper names share this decision.
      const wired = cli.match(/if \(PLAN\.labelWhenGreen\) \{\s*const (\w+) = landTimeBodyGate\(\{ forge, prNum, base: BASE \}\);\s*if \(!\1\.ok\) emit\(\{[^}]*reason: \1\.reason[^}]*detail: \1\.detail[^}]*\}, 3\);\s*\}/);
      expect(wired).not.toBeNull();
      expect(cli.indexOf(wired[0])).toBeLessThan(cli.indexOf('applyLabel();'));
    });
  });

  it('#6774 round 3 — prCreateBodyGuard names WHICH refusal it is (code), and the create path emits that code', () => {
    expect(prCreateBodyGuard('Fixes #6774').code).toBe('closing-keyword-body');
    expect(prCreateBodyGuard('   ').code).toBe('empty-body');
    expect(prCreateBodyGuard('## Real body').code).toBeUndefined();
    // every code is a registered pr-land reason (routes to `refused`)
    for (const b of ['Fixes #1', '']) expect(HOME_REASONS[prCreateBodyGuard(b).code]).toBe('refused');
    // The pre-push collector uses the guard code and the checkpoint emits it.
    expect(src).toContain("if (!bodyGuard.ok) collect('body', bodyGuard.code, bodyGuard.reason)");
  });

  describe('#6774 round 3 — landTimeBodyGate (the land-time live-body decision, behavioural)', () => {
    const forgeReturning = (impl) => {
      const calls = [];
      return { calls, viewPr: (n, field) => { calls.push([n, field]); return impl(); } };
    };

    it('refuses a closing ref on an EXISTING PR body, even when the supplied body is safe', () => {
      const forge = forgeReturning(() => ({ body: '## Summary\nFixes #6774' }));
      const g = landTimeBodyGate({ forge, prNum: 42, base: 'main' });
      expect(g.ok).toBe(false);
      expect(g.reason).toBe('closing-keyword-body');
      expect(g.detail).toMatch(/PR #42/);
      expect(forge.calls).toEqual([[42, 'body']]);
    });

    it.each([
      ['a thrown read', () => { throw new Error('gh: HTTP 502'); }],
      ['a non-string body', () => ({ body: null })],
      ['a missing body field', () => ({})],
      ['a numeric body', () => ({ body: 7 })],
    ])('refuses an unreadable live body (%s) — never falls back to the supplied body', (_label, impl) => {
      const g = landTimeBodyGate({ forge: forgeReturning(impl), prNum: 7, base: 'main' });
      expect(g).toMatchObject({ ok: false, reason: 'live-body-unconfirmed' });
    });

    it('refuses an empty live body', () => {
      const g = landTimeBodyGate({ forge: forgeReturning(() => ({ body: '  \n ' })), prNum: 7, base: 'main' });
      expect(g).toMatchObject({ ok: false, reason: 'empty-body' });
    });

    it('allows a safe, non-empty live body', () => {
      expect(landTimeBodyGate({ forge: forgeReturning(() => ({ body: 'Card 6774, PR 6774' })), prNum: 7, base: 'main' })).toEqual({ ok: true });
    });

    it('every refusal reason is registered and routes to refused', () => {
      for (const r of ['closing-keyword-body', 'live-body-unconfirmed', 'empty-body']) expect(HOME_REASONS[r]).toBe('refused');
    });

    it('runCli consults the gate and exits BEFORE applyLabel() in the labelWhenGreen path', () => {
      expect(src).toMatch(/const bodyGate = landTimeBodyGate\(\{ forge, prNum, base: BASE \}\);\s*if \(!bodyGate\.ok\) emit\(\{ repo: REPO, merged: false, reason: bodyGate\.reason, pr: Number\(prNum\), detail: bodyGate\.detail \}, 3\);/);
      expect(src.indexOf('landTimeBodyGate({ forge, prNum')).toBeLessThan(src.lastIndexOf('applyLabel();'));
    });
  });

  it('#2332 prCreateBodyGuard — refuses a bodyless create, allows a non-empty body (producer fail-fast)', () => {
    // A real, non-empty body → ok (the create proceeds).
    expect(prCreateBodyGuard('## Real body\n- x').ok).toBe(true);
    expect(prCreateBodyGuard('## Real body\n- x').reason).toBeUndefined();
    // The bodyless cases the #2324 drain gate would later refuse to LAND — the producer must fail fast now.
    for (const empty of [null, undefined, '', '   ', '\n\t ']) {
      const g = prCreateBodyGuard(empty);
      expect(g.ok).toBe(false);            // refused at open…
      expect(g.reason).toMatch(/bodyless/); // …with a reason naming the omission (#2332)
    }
  });

  it('builds a one-PR merge that deletes the lane ref (not --auto on a native queue)', () => {
    expect(buildMergeArgs({ pr: 4, method: 'merge' }))
      .toEqual(['pr', 'merge', '4', '--merge', '--delete-branch']);
    expect(buildMergeArgs({ pr: 7, method: 'squash' })).not.toContain('--auto'); // drain owns ordering
  });

  it('omits --onto-ref when no pre-merge main sha is known (falls back to the git-ordinal heuristic, #2071)', () => {
    expect(buildRenumberHealArgs()).toEqual(['scripts/backlog-renumber-collisions.mjs', '--json']);
    expect(buildRenumberHealArgs({}).some((a) => a.startsWith('--onto-ref'))).toBe(false);
    expect(buildRenumberHealArgs()).not.toContain('--force');
  });

  it('passes --onto-ref=<pre-merge-main sha> so a published id is never yielded (resume-land fix, #2213)', () => {
    // Files already on the branch being landed ONTO are immutable keepers: only the INCOMING lane's new file
    // may yield — otherwise a lagging lane authored first, landing last, would renumber a live main item.
    const sha = 'a'.repeat(40);
    expect(buildRenumberHealArgs({ ontoRef: sha })).toEqual(['scripts/backlog-renumber-collisions.mjs', '--json', `--onto-ref=${sha}`]);
  });

  it('returns the derived-artifact regen command set in lock-step with the drain (gen:inventory + gen:reference-index, #2182)', () => {
    const cmds = buildRegenArgs();
    // Must be an array of [cmd, ...args] tuples (same shape as lane-drain.mjs DERIVED_REGEN).
    expect(Array.isArray(cmds)).toBe(true);
    expect(cmds.length).toBeGreaterThan(0);
    // Every entry is itself an array (the [cmd, ...args] tuple shape).
    for (const entry of cmds) expect(Array.isArray(entry)).toBe(true);
    // The two drain-equivalent generators must be present.
    const flat = cmds.map((c) => c.join(' '));
    expect(flat).toContain('npm run gen:inventory');
    expect(flat).toContain('npm run gen:reference-index');
    // No generator that writes OUTSIDE the WE repo (no impl-repo commands).
    for (const f of flat) expect(f).not.toMatch(/frontierui|plateau-app/);
  });

  it('builds the ready-to-merge label-apply args, and skips when disabled (#2196)', () => {
    // Default: apply the producer-certified label so the label lander (/drain) collects the PR.
    expect(buildAddLabelArgs({ pr: 60, label: 'ready-to-merge' }))
      .toEqual(['pr', 'edit', '60', '--add-label', 'ready-to-merge']);
    // --label=<name> overrides the label name.
    expect(buildAddLabelArgs({ pr: 5, label: 'draft-ok' }))
      .toEqual(['pr', 'edit', '5', '--add-label', 'draft-ok']);
    // --no-label (label null) → no args (PR opened UNlabelled, not auto-collected).
    expect(buildAddLabelArgs({ pr: 60, label: null })).toBe(null);
    // No PR number known → nothing to label.
    expect(buildAddLabelArgs({ pr: null, label: 'ready-to-merge' })).toBe(null);
  });

  it('classifies checks: pass → merge, any fail → abort, any pending → wait', () => {
    expect(classifyChecks([]).status).toBe('passed');                                  // no required checks
    expect(classifyChecks([{ bucket: 'pass' }, { bucket: 'skipping' }]).status).toBe('passed');
    expect(classifyChecks([{ bucket: 'pass' }, { bucket: 'pending' }]).status).toBe('pending');
    expect(classifyChecks([{ bucket: 'pass' }, { bucket: 'fail' }]).status).toBe('failed');
    // fail dominates pending (never merge a red PR even if something else is still running).
    expect(classifyChecks([{ bucket: 'pending' }, { bucket: 'fail' }]).status).toBe('failed');
    // tolerates the raw `state` field when `bucket` is absent.
    expect(classifyChecks([{ state: 'in_progress' }]).status).toBe('pending');
  });
});

describe('pollVerdict — producer labels a BEHIND-but-green PR, never aborts (#2284 residual 1)', () => {
  const green = { checkStatus: 'passed', requiredCount: 1 };
  it('CLEAN/UNSTABLE + green → label (either mode)', () => {
    expect(pollVerdict({ state: 'CLEAN', ...green, labelWhenGreen: true })).toBe('label');
    expect(pollVerdict({ state: 'UNSTABLE', ...green, labelWhenGreen: false })).toBe('label');
  });
  it('BEHIND + green in PRODUCER mode → label & hand off (the fix — was previously aborting)', () => {
    expect(pollVerdict({ state: 'BEHIND', ...green, labelWhenGreen: true })).toBe('label');
  });
  it('BEHIND in a non-producer (merge) path → abort behind (up-to-date still required to merge)', () => {
    expect(pollVerdict({ state: 'BEHIND', ...green, labelWhenGreen: false })).toBe('behind');
  });
  it('BEHIND + EMPTY required set → wait, never a premature label (empty-set green races a not-yet-registered check)', () => {
    expect(pollVerdict({ state: 'BEHIND', checkStatus: 'passed', requiredCount: 0, labelWhenGreen: true })).toBe('wait');
  });
  it('BEHIND + checks pending → wait', () => {
    expect(pollVerdict({ state: 'BEHIND', checkStatus: 'pending', requiredCount: 1, labelWhenGreen: true })).toBe('wait');
  });
  it('a red required check → red, in every state/mode', () => {
    expect(pollVerdict({ state: 'BEHIND', checkStatus: 'failed', requiredCount: 1, labelWhenGreen: true })).toBe('red');
    expect(pollVerdict({ state: 'CLEAN', checkStatus: 'failed', requiredCount: 1, labelWhenGreen: true })).toBe('red');
  });
  it('CONFLICTING / DIRTY → conflict (dominates)', () => {
    expect(pollVerdict({ state: 'CLEAN', ...green, labelWhenGreen: true, conflicting: true })).toBe('conflict');
    expect(pollVerdict({ state: 'DIRTY', ...green, labelWhenGreen: true })).toBe('conflict');
  });
  it('BLOCKED / pending → wait', () => {
    expect(pollVerdict({ state: 'BLOCKED', checkStatus: 'pending', requiredCount: 1, labelWhenGreen: true })).toBe('wait');
  });
});

describe('planPrLand — label only after CI green (#2199), never merges (#2290)', () => {
  it('default (land): wait → label when green → TRIGGER a single-couple drain; NEVER merges here (#2290)', () => {
    expect(planPrLand({ wait: true, labelOnGreen: false })).toEqual({ waitForChecks: true, labelWhenGreen: true, mergeWhenGreen: false, triggerDrain: true, mode: 'land' });
  });
  it('no mode EVER merges (the drain is the sole writer to main, #2290)', () => {
    for (const w of [true, false]) for (const g of [true, false]) {
      expect(planPrLand({ wait: w, labelOnGreen: g }).mergeWhenGreen).toBe(false);
    }
  });
  it('--label-on-green (producer): wait → label when green → STOP; no merge, no drain trigger (standalone drain lands it)', () => {
    const p = planPrLand({ wait: true, labelOnGreen: true });
    expect(p.mode).toBe('label-on-green');
    expect(p.waitForChecks).toBe(true);
    expect(p.labelWhenGreen).toBe(true);
    expect(p.mergeWhenGreen).toBe(false);
    expect(p.triggerDrain).toBe(false);
  });
  it('bare --no-wait (open-only): NEVER labels (CI unconfirmed) and never waits/merges/triggers', () => {
    const p = planPrLand({ wait: false, labelOnGreen: false });
    expect(p.mode).toBe('open-only');
    expect(p.waitForChecks).toBe(false);
    expect(p.labelWhenGreen).toBe(false); // the #2199 fix: no label before green
    expect(p.mergeWhenGreen).toBe(false);
    expect(p.triggerDrain).toBe(false);
  });
  it('--label-on-green forces the wait even alongside --no-wait (the label REQUIRES a green confirmation)', () => {
    expect(planPrLand({ wait: false, labelOnGreen: true }).mode).toBe('label-on-green');
  });
  it('no mode ever labels without waiting for checks first', () => {
    for (const w of [true, false]) for (const g of [true, false]) {
      const p = planPrLand({ wait: w, labelOnGreen: g });
      if (p.labelWhenGreen) expect(p.waitForChecks).toBe(true); // labelWhenGreen ⇒ waitForChecks
    }
  });
});

describe('resolveParkLabel + planPrLand park mode — #2622 held-for-review open', () => {
  it('PARK_LABELS is exactly the two held-for-review labels (sourced from REVIEW_LABELS, no drift)', () => {
    expect(PARK_LABELS).toEqual([REVIEW_LABELS.human, REVIEW_LABELS.pending]);
  });
  it('flag absent → not a park run', () => {
    expect(resolveParkLabel(undefined)).toEqual({ park: false });
    expect(resolveParkLabel(false)).toEqual({ park: false });
    expect(resolveParkLabel(null)).toEqual({ park: false });
  });
  it('a valid held-for-review label resolves ok', () => {
    expect(resolveParkLabel('review:human')).toEqual({ park: true, ok: true, label: REVIEW_LABELS.human });
    expect(resolveParkLabel('review:pending')).toEqual({ park: true, ok: true, label: REVIEW_LABELS.pending });
  });
  it('a bare --park (no value → true) is a validation failure, not a silent pass', () => {
    const r = resolveParkLabel(true);
    expect(r.park).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/no value/);
  });
  it('an off-list label (even a real non-held review label) is rejected', () => {
    for (const bad of ['review:accepted', 'review:changes', 'ready-to-merge', 'redteam:accepted', 'nonsense']) {
      const r = resolveParkLabel(bad);
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/--park must be one of/);
    }
  });
  it('park mode: open with the review label, do NOT wait/label-ready/merge/trigger a drain', () => {
    const p = planPrLand({ wait: true, labelOnGreen: false, park: REVIEW_LABELS.pending });
    expect(p.mode).toBe('park');
    expect(p.parkLabel).toBe(REVIEW_LABELS.pending);
    expect(p.waitForChecks).toBe(false);   // held for review — never waited/landed by this run
    expect(p.labelWhenGreen).toBe(false);  // NEVER applies ready-to-merge
    expect(p.mergeWhenGreen).toBe(false);
    expect(p.triggerDrain).toBe(false);
  });
  it('park takes precedence over --label-on-green and --no-wait (a held PR must not carry the auto-land signal)', () => {
    expect(planPrLand({ wait: true, labelOnGreen: true, park: REVIEW_LABELS.human }).mode).toBe('park');
    expect(planPrLand({ wait: false, labelOnGreen: true, park: REVIEW_LABELS.human }).mode).toBe('park');
  });
  it('no park label → the ordinary wait/label/open-only modes are unchanged', () => {
    expect(planPrLand({ wait: true, labelOnGreen: false, park: null }).mode).toBe('land');
    expect(planPrLand({ wait: true, labelOnGreen: true, park: null }).mode).toBe('label-on-green');
    expect(planPrLand({ wait: false, labelOnGreen: false, park: null }).mode).toBe('open-only');
  });
});

// Park always opens ready for review; --no-draft remains compatible.
describe('resolveDraft — every mode opens ready for review', () => {
  it('park mode opens ready without an opt-out', () => {
    expect(resolveDraft({ mode: 'park', optOut: false })).toBe(false);
  });
  it('--no-draft remains a harmless no-op', () => {
    expect(resolveDraft({ mode: 'park', optOut: true })).toBe(false);
  });
  it('land / label-on-green / open-only are NEVER drafted, opt-out or not — their poll loop has no DRAFT branch', () => {
    for (const mode of ['land', 'label-on-green', 'open-only']) {
      expect(resolveDraft({ mode, optOut: false })).toBe(false);
      expect(resolveDraft({ mode, optOut: true })).toBe(false);
    }
  });
  it('buildCreateArgs threaded through resolveDraft never carries --draft', () => {
    const draft = resolveDraft({ mode: 'park', optOut: false });
    expect(buildCreateArgs({ base: 'main', head: 'lane/x', title: 't', body: 'b', draft }))
      .toEqual(['pr', 'create', '--base', 'main', '--head', 'lane/x', '--title', 't', '--body', 'b']);
  });
});

describe('pr-land.mjs source wiring — ready-for-review create params', () => {
  const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
  it('the create params carry `draft` computed via resolveDraft, threaded from PLAN.mode and the --no-draft flag', () => {
    expect(src).toMatch(/const DRAFT_OPT_OUT = !!flags\['no-draft'\];/);
    expect(src).toMatch(/const DRAFT = resolveDraft\(\{ mode: PLAN\.mode, optOut: DRAFT_OPT_OUT, ref: REF, title: sourceTitle \?\? '', readyOnOpen \}\);/);
    expect(src).toMatch(/const createParams = \{ base: BASE, head: REF, body: CREATE_BODY, draft: DRAFT,/);
    expect(src).toMatch(/get title\(\) \{ return publicationTitle\(/);
    expect(src).toMatch(/if \(DRY_RUN\) \{\s+const createArgs = buildCreateArgs\(createParams\);/);
  });
  it('the parked emit result surfaces `draft` for observability', () => {
    expect(src).toMatch(/draft: DRAFT,/);
  });
});

describe('pr-land contract guards (source-level, mirrors gated-push-wiring)', () => {
  const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
  it('#2199: the label is applied only after the green-wait — never eagerly at PR open', () => {
    // applyLabel() must be invoked AFTER the check-wait loop (`labelWhenGreen`), not in the open/3b block.
    // R893: the call is now preceded, in the same labelWhenGreen block, by the deferred-to-ci green-CI refusal, so the
    // label is still applied only after the green-wait AND (for a deferred PR) only after that refusal check passes.
    expect(src).toMatch(/if \(PLAN\.labelWhenGreen\) \{\s*const deferredRefusal = deferredLabelRefusal\([^)]*\);[^]*?\n\s*applyLabel\(\);\s*\n\s*\}/);
    expect(src.match(/^\s*applyLabel\(\);/gm)).toHaveLength(1);
    // the open-only (--no-wait) path emits UNLABELLED
    expect(src).toMatch(/opened UNLABELLED|UNLABELLED — CI not confirmed/);
    // the eager pre-CI add-label call is gone from the open path (applyLabel is a deferred closure)
    expect(src).toMatch(/const applyLabel = \(\) =>/);
  });
  // #2890-review-r2 finding 3 — the escalation inputs are derived by ONE shared function, and the review found
  // nothing pinning that: removing `basis:` from all three production call sites failed zero of 551 tests. The
  // durable guard is structural rather than a spelling grep — pr-land does not IMPORT the raw `{text, scored}`
  // producer at all, so the mis-mapping the review caught is not expressible here.
  it('#2890: derives the net-diff signals from the ONE shared function, and cannot hand-roll them', () => {
    expect(src).toMatch(/import \{ computeNetDiffSignals, recordParkVerdict \} from '\.\/merge-ai-prs\.mjs'/);
    expect(src).toMatch(/computeNetDiffSignals\(\{ exec, remote: REMOTE, base: BASE, baseRev, rev: refSha \}\)/);
    // The raw producers are deliberately OUT of scope in this file.
    expect(src).not.toMatch(/\bcomputeNetDiffText\b\s*[,}]/);
    expect(src).not.toMatch(/\bresolveNetDiffBasis\b\s*[,}]/);
    // …and no `.text` can reach the diffHunks signal, whatever the spelling in between.
    expect(src.match(/diffHunks\s*[:=][^;\n]*\.text\b/)).toBeNull();
  });
  it('only ever pushes a lane/* head (guard carve-out) and never force-pushes', () => {
    expect(src).toMatch(/\/\^lane\\\//);        // enforces --ref starts with lane/
    expect(src).not.toMatch(/--force/);          // never force
  });
  it('#2832/#984: a producer that applies a review-HOLD strips ready-to-merge (never leaves held AND ready)', () => {
    // The strip decision comes from the pure `decideHoldReadyStrip` (findings 4+5, R4, minor-1): it is judged on
    // the OBSERVED label set (`currentLabels`) — so a stale go-ahead on an already-ready held PR is stripped even
    // when this run's add hit a transient gh failure (#984 #5) — AND, belt-and-braces, on this run's `labelApplied`
    // so a PR THIS run just stamped is stripped even if the live label read failed OPEN to `[]` (#984 minor 1).
    expect(src).toMatch(/const holdDecision = decideHoldReadyStrip\(verdict\.label, currentLabels, \{ labelApplied, acceptedAtHead: !!verdict\.acceptedAtHead \}\)/);
    expect(src).toMatch(/if \(holdDecision\.strip\)/);
    expect(src).toMatch(/forge\.removeLabel\(prNum, READY_TO_MERGE_LABEL\)/);
    // The pre-#984 round-1 guard (strip gated SOLELY on this-run's applyLabel via a forked predicate) stays gone.
    expect(src).not.toMatch(/isReviewHoldLabel\(verdict\.label\) && labelApplied/);
  });
  it('aborts on a red required check (never merges a red PR)', () => {
    expect(src).toMatch(/check-red/);            // the abort path exists
    // The functional guarantee that no --auto native-queue flag is ever emitted is covered by the
    // buildMergeArgs test above (…).not.toContain('--auto') — the drain owns ordering, not GitHub.
  });
  it('retains a git-merge fallback (#2138 Fork 5 (a))', () => {
    expect(src).toMatch(/fallback-git/);
    expect(src).toMatch(/merge', '--no-ff'/);
  });
  it('#2622: --park opens the review label at open then STOPS — before the wait loop, no ready-to-merge/drain', () => {
    // The park branch exists and emits the `parked` outcome without waiting.
    expect(src).toMatch(/if \(PLAN\.mode === 'park'\)/);
    expect(src).toMatch(/reason: 'parked'/);
    // An invalid --park value is a fail-fast BEFORE any push/create (never a silently-ignored flag).
    expect(src).toMatch(/reason: 'bad-park'/);
    // The park branch is placed BEFORE the check-wait loop (so it never waits/labels ready-to-merge).
    expect(src.indexOf("PLAN.mode === 'park'")).toBeLessThan(src.indexOf('// 4. Wait until GitHub'));
    // An invalid --park fails fast BEFORE the lane-ref push / PR create — never after touching origin.
    expect(src.indexOf("reason: 'bad-park'")).toBeLessThan(src.indexOf('Publish the source commit to the lane ref'));
    // The plan is built with the validated park label threaded in.
    expect(src).toMatch(/park: PARK\.ok \? PARK\.label : null/);
  });
  it('#2833: the verification finish-guard is wired BEFORE the lane-ref push and refuses an unfinished/absent verification', () => {
    // The guard calls the shared pure decision core (never a re-implementation of the gate).
    expect(src).toMatch(/verifyGateDecision/);
    expect(src).toMatch(/from '\.\/lib\/lane-verify\.mjs'/);
    // #2833 finding 2 — the marker read is SINGLE-SOURCED via `readVerifyMarker`, NEVER a hand-inlined JSON.parse
    // of the marker here (pr-land's old inline parser caught only a throw, so a valid-JSON non-object slipped
    // through as untracked and landed unverified). Source-contract: pr-land calls the shared reader, and contains
    // no bare `JSON.parse(...VERIFY_FILENAME...)` / `JSON.parse(readFileSync(markerPath...))` of the marker.
    // #4296 — the read moved inside the extracted `resolveFinishGuardVerdict` (`readMarker(gitDir)`, its own
    // injected param), with the CLI passing `readMarker: readVerifyMarker` — still the one shared reader, never
    // re-inlined; the two assertions below cover both ends of that indirection.
    expect(src).toMatch(/readMarker\(gitDir\)/);
    expect(src).toMatch(/const local = readVerifyMarker\(gitDir\)/);
    expect(src).toMatch(/readMarker: gitDir => readFinishGuardMarker\(/);
    expect(src).not.toMatch(/JSON\.parse\([^)]*VERIFY_FILENAME/);
    expect(src).not.toMatch(/JSON\.parse\(readFileSync\(markerPath/);
    // It reads the HEAD's marker and refuses (non-ok) on the source commit BEFORE publishing to the lane ref.
    expect(src).toMatch(/headSha: refSha/);
    // Anchor the ordering on a token unique to the guard BODY — NOT the bare identifier `verifyGateDecision`,
    // which also appears in the top-of-file ESM import (line ~98) and so ALWAYS sorts before the push, making the
    // assertion tautological (#2833 finding 3). "#2833's stall guard" lives only in the guard's emit() detail, so
    // moving the guard below the push actually flips this comparison and fails the test (house precedent: the
    // #2622 assertion anchors on `reason: 'bad-park'`, a body-unique token).
    const GUARD_BODY = "collect('verify', verdict.reason, verdict.detail)";
    expect(src).toContain(GUARD_BODY);
    expect(src.indexOf(GUARD_BODY)).toBeLessThan(src.indexOf('Publish the source commit to the lane ref'));
    // #2833 finding 5 — the require-verified / break-glass options are resolved through the SHARED
    // `resolveVerifyOptions` resolver (same as `verify-lane check`), never hand-inlined here, so the two entry
    // points can never disagree on the same flag/env pair.
    expect(src).toMatch(/resolveVerifyOptions\(\{ flags, env: process\.env \}\)/);
    expect(src).toMatch(/WE_LAND_UNVERIFIED/);
  });
  it('#4296: the finish-guard keys the marker to what LANE-RELEVANT changed since it was recorded, not the exact sha', () => {
    // The shared pure computation, never a re-derivation of "what does this lane touch" here.
    expect(src).toMatch(/laneRelevantChangeSinceForRecord/);
    expect(src).toMatch(/from '\.\/lib\/verify-lane-gate\.mjs'/);
    // The whole decision is extracted into ONE directly-testable function (converge round 1 — correctness /
    // security / standards-conformance jurors all flagged that source-regex alone can't prove this behaves;
    // `resolveFinishGuardVerdict` closes that with a real-git test, see pr-land-finish-guard.test.mjs) — the CLI
    // block is now a thin call into it, never a re-derivation of the guard/overlap/gate-call sequence inline.
    expect(src).toMatch(/export function resolveFinishGuardVerdict\(/);
    expect(src).toMatch(/const gate = resolveFinishGuardVerdict\(\{/);
    // Pinned to THIS land's base (remote/base params), not a hardcoded 'origin/main' — correct under a POC branch too.
    expect(src).toMatch(/base: `\$\{remote\}\/\$\{base\}`/);
    expect(src).toMatch(/base: BASE, runGit: gitC,\s+readMarker: gitDir => readFinishGuardMarker\(/);
  });
  it('#984 R4: the --park emit carries held:true (a parked PR is held by definition → the workflow never re-labels it)', () => {
    // The park branch emits `held: true` alongside `reason: 'parked'` so Finalize does not mistake a deliberate
    // hold for a `labelApplied:false` un-labelled strand (which it would re-run pr-land --label-on-green on).
    const parkBlock = src.slice(src.indexOf("reason: 'parked'"), src.indexOf("reason: 'parked'") + 700);
    expect(parkBlock).toMatch(/label: null, labelApplied: false, held: true/);
  });
  it('#2622: every PARK_LABELS value has REVIEW_LABEL_META (so the park label provision never crashes on undefined)', () => {
    for (const label of PARK_LABELS) {
      expect(REVIEW_LABEL_META[label]).toBeDefined();
      expect(REVIEW_LABEL_META[label].color).toBeTruthy();
      expect(REVIEW_LABEL_META[label].description).toBeTruthy();
    }
  });
  it('self-heals id collisions AFTER the merge, non-destructively, without ever failing the land (#2071)', () => {
    expect(src).toMatch(/function runHeal/);                      // the heal step exists
    expect(src).toMatch(/const HEAL = !flags\['no-heal'\]/);      // on by default, --no-heal opts out
    // Non-destructive sync: detached checkout of the post-merge base, NEVER `git reset --hard` on a branch
    // (so an accidental --repo=<primary-with-work> can't be reset out from under the user).
    expect(src).toMatch(/checkout', '--detach'/);
    expect(src).not.toMatch(/reset', '--hard'/);
    // Skips a dirty tree, and gates the healed tree before the (non-force) push.
    expect(src).toMatch(/skipped id-collision heal/);
    expect(src).toMatch(/check:standards/);
    // #2290 — the heal now runs only in the (break-glass-gated) --fallback-git path, after its local merge.
    expect(src.indexOf('const heal = HEAL ? runHeal')).toBeGreaterThan(src.indexOf("gitC(['merge', '--no-ff'"));
    // #2312 — `runHeal` must scope its commit to the renumber's OWN files (`scopeHealChangedPaths`), never a
    // bare `git diff --name-only` (that swept foreign checkout state into the healed commit, observed live,
    // PR #168): the bare diff is only ever fed straight into the scoping helper, never straight into `git add`.
    expect(src).toMatch(/scopeHealChangedPaths\(plan, allChanged\)/);
    expect(src).toMatch(/if \(foreign\.length\) return \{ healed: false, renumbered, warning:/);
    expect(src.indexOf("gitC(['add', ...changed])")).toBeGreaterThan(src.indexOf('scopeHealChangedPaths'));
  });
  it('#2312 — reproduces the leaky heal: a foreign dirty tracked file must never ride the renumber commit', () => {
    // The exact incident shape (PR #168, 2026-07-06): a clean single-file backlog renumber ran in a checkout
    // that ALSO carried unrelated uncommitted tracked work (agent-memory + skill + script edits from other
    // in-flight items) — a bare `git diff --name-only` would report ALL of it as "changed".
    const plan = { writePaths: ['2283-file.md'], deletePaths: ['2301-file.md'] };
    const allChanged = [
      'backlog/2283-file.md',
      'backlog/2301-file.md',
      'agent-memory-src/index-meta.md',
      'backlog/2301-force-agent-memory.md',
      'scripts/merge-ai-prs.mjs',
      'scripts/lane-drain.mjs',
      'scripts/__tests__/lane-drain.test.mjs',
      'skills-src/closing-session/SKILL.md',
    ];
    const { changed, foreign } = scopeHealChangedPaths(plan, allChanged);
    // BUG (pre-fix behaviour, if `changed` were just `allChanged`): all 8 paths would ride the heal commit.
    // FIX: only the renumber's own two paths are "changed"; every unrelated path is flagged "foreign" so the
    // caller aborts instead of committing them.
    expect(changed).toEqual(['backlog/2283-file.md', 'backlog/2301-file.md']);
    expect(foreign).toEqual([
      'agent-memory-src/index-meta.md',
      'backlog/2301-force-agent-memory.md',
      'scripts/merge-ai-prs.mjs',
      'scripts/lane-drain.mjs',
      'scripts/__tests__/lane-drain.test.mjs',
      'skills-src/closing-session/SKILL.md',
    ]);
  });
  it('#2312 — a checkout with ONLY the renumber\'s own diff has no foreign paths (the common, safe case)', () => {
    const plan = { writePaths: ['2283-file.md'], deletePaths: ['2301-file.md'] };
    const allChanged = ['backlog/2283-file.md', 'backlog/2301-file.md'];
    expect(scopeHealChangedPaths(plan, allChanged)).toEqual({ changed: allChanged, foreign: [] });
  });
  it('#2312 — tolerates a plan missing writePaths/deletePaths (older CLI output) without throwing', () => {
    expect(scopeHealChangedPaths({}, ['backlog/2283-file.md'])).toEqual({ changed: [], foreign: ['backlog/2283-file.md'] });
    expect(scopeHealChangedPaths(null, [])).toEqual({ changed: [], foreign: [] });
  });
  it('regenerates derived artifacts AFTER the merge (and after heal), without ever failing the land (#2182)', () => {
    expect(src).toMatch(/function runRegen/);                       // the regen step exists
    expect(src).toMatch(/const REGEN = !flags\['no-regen'\]/);     // on by default, --no-regen opts out
    // runRegen must be defined/called AFTER runHeal — heal wins ordering over regen (#2071 before #2182).
    expect(src.indexOf('function runRegen')).toBeGreaterThan(src.indexOf('function runHeal'));
    // Non-destructive: detached checkout (reuses runHeal's pattern), NEVER reset --hard on a branch.
    expect(src.indexOf('function runRegen')).toBeGreaterThan(src.indexOf('checkout', '--detach'.length));
    expect(src).not.toMatch(/reset', '--hard'/);
    // Skips a dirty tree (can't regen against uncommitted inputs).
    expect(src).toMatch(/skipped derived-artifact regen/);
    // A regen failure is surfaced but never fails the land.
    expect(src).toMatch(/regen failed \(non-fatal\)/);
    // Never force-pushes the regen commit.
    expect(src).not.toMatch(/--force/);
  });
  it('#2290: pr-land NEVER merges on the default path — the drain is the sole writer to main', () => {
    // No `gh pr merge` (or buildMergeArgs invocation) anywhere in the runCli land flow.
    expect(src).not.toMatch(/ghC\(buildMergeArgs/);
    // The default path triggers a single-couple fast drain instead of merging.
    expect(src).toMatch(/triggerSingleCoupleDrain/);
    expect(src).toMatch(/merge-ai-prs\.mjs/);
    expect(src).toMatch(/--only=/);
  });
  it('#2659: a post-push PR-open failure on an outside dependency routes to the infra-blocked state, not a hard fail', () => {
    // the create-fail catch routes through onCreateFailed (classify → record → blocked-on-infra), never straight
    // to a hard ghFailed — so built + PUSHED work is never stranded on a transient GitHub/network fault.
    expect(src).toMatch(/catch \(e\) \{ return onCreateFailed\(e\); \}/);
    expect(src).toMatch(/function onCreateFailed/);
    expect(src).toMatch(/classifyPrOpenFailure/);
    // a NON-infra failure (bad body / auth / already-exists) still hard-fails via ghFailed — never a doomed loop.
    expect(src).toMatch(/if \(!infra\) return ghFailed/);
    // it records the RESUMABLE handle (into the primary store, via the clone's alternates) and emits
    // blocked-on-infra (exit 4) with the resume handle so the conveyor can auto-retry/resume.
    expect(src).toMatch(/recordInfraBlockIO/);
    expect(src).toMatch(/primaryRootFromClone/);
    expect(src).toMatch(/reason: 'blocked-on-infra'/);
    expect(src).toMatch(/resumeHandle:/);
  });
  it('#3383: a non-standard lane ref (no numeric/hash id) still gets a resumable infra-block record, never silently dropped', () => {
    // The OLD `itemNum` regex only matched `lane/<NNN>` or `lane/x<hash>` — a ref like
    // `lane/mark-3521-deliveryagent-codex` (a housekeeping/marker commit) matched neither, so `itemNum` came
    // back `null`, and `recordInfraBlock` treats a blank `num` as "nothing to track" and silently no-ops. The
    // fix falls back to the ref's own slug so ANY lane ref is a valid tracking key.
    expect(src).toMatch(/REF\.replace\(\/\^lane\\\/\/, ''\)\.trim\(\) \|\| null/);
  });
  it('#3383: `recorded` reflects GROUND TRUTH (the store actually holds the item) rather than a bare no-throw', () => {
    // recordInfraBlockIO is idempotent-as-a-no-op both on a missing num/ref AND on an already-tracked item —
    // "it did not throw" is not the same claim as "the record now exists". The fix re-reads the store and
    // checks real membership via `infraHas`, rather than setting `recorded = true` unconditionally after a
    // non-throwing call (which is exactly how a falsy itemNum used to silently vanish while still being
    // reported as `recorded: true`).
    expect(src).toMatch(/recorded = infraHas\(readInfraStore\(path\), itemNum\)/);
    expect(src).not.toMatch(/recorded = true;/);
  });
  it('#2290: the --fallback-git local merge is routed through the shared gate (break-glass only)', () => {
    // fallback-git is a write to main → it must assert the caller may merge (blocked unless break-glass).
    expect(src).toMatch(/assertMayMerge\(\{ caller: 'pr-land'/);
    // still ff-syncs the user's primary checkout, best-effort, after a land.
    expect(src).toMatch(/function syncPrimaryMain/);
    expect(src).toMatch(/'pull', '--ff-only', '--autostash'/);
    expect(src).toMatch(/NOT fast-forwarded/);
  });
  // #3585 — every bare `gh` call in runCli now goes through the `forge` port (`createGhLandProvider`,
  // scripts/lib/forge-land-provider.mjs). Pin the real call sites, source-level, the same technique this
  // describe block already uses elsewhere — the port's OWN test only proves its argv literals are correct in
  // isolation, not that pr-land.mjs actually calls them.
  it('#3585: every runCli gh call site is wired to the forge port, not a bare literal', () => {
    expect(src).not.toMatch(/execFileSync\('gh'/); // no bare gh exec left in this file at all
    expect(src).toMatch(/const forge = createGhLandProvider\(\{ cwd: REPO, repo: \(\) => \(inLane\(\) \? slugRead\?\.slug : null\) \}\)/);
    expect(src).toMatch(/forge\.listOpenByHead\(REF\)/);
    expect(src).toMatch(/forge\.create\(createParams\)/);
    expect(src).toMatch(/forge\.viewPr\(prNum, 'body'\)/);
    expect(src).toMatch(/forge\.viewPr\(prNum, 'labels'\)/);
    expect(src).toMatch(/forge\.viewPr\(prNum, 'mergeable,mergeStateStatus'\)/);
    // R893: the live-body backfill edit goes through syncDeferredBody, which itself calls forge.editBody (pinned in
    // lane-verify-deferred.test.mjs) — the call site must still hand it the forge port, never a bare gh literal.
    expect(src).toMatch(/syncDeferredBody\(\{ forge, prNum, liveBody, composed: updated, deferred: DEFERRED_TO_CI \}\)/);
    expect(src).toMatch(/forge\.editBody\(prNum, reconciled\.body\)/);
    expect(src).toMatch(/forge\.addLabel\(prNum, LABEL\)/);
    expect(src).toMatch(/forge\.addLabel\(prNum, verdict\.label\)/);
    expect(src).toMatch(/forge\.addLabel\(prNum, parkLabel\)/);
    expect(src).toMatch(/forge\.removeLabel\(prNum, READY_TO_MERGE_LABEL\)/);
    expect(src).toMatch(/forge\.requiredChecks\(prNum\)/);
    expect(src).toMatch(/forge\.ensureLabel\(LABEL, \{/);
    expect(src).toMatch(/forge\.ensureLabel\(verdict\.label, \{/);
    expect(src).toMatch(/forge\.ensureLabel\(parkLabel, \{/);
    // mechanical-dispatcher — the review:awaiting-advisory companion label also goes through the port.
    expect(src).toMatch(/forge\.addLabel\(prNum, REVIEW_LABELS\.awaitingAdvisory\)/);
    expect(src).toMatch(/forge\.ensureLabel\(REVIEW_LABELS\.awaitingAdvisory, \{/);
  });
});

describe('resolveRosterReconcile — #2635 bind + reconcile the jury roster from the REAL diff at PR-open', () => {
  it('a care=none (non-escalating) PR recomputes an EMPTY roster and reconciles to a pure bind', () => {
    const r = resolveRosterReconcile({ careLevel: 'none', changedFiles: ['src/components/thing.ts'] });
    expect(r.effective).toEqual([]);
    expect(r.expanded).toBe(false);
    expect(r.humanAlignmentRequired).toBe(false);
  });

  it('a falsy care-level short-circuits to an empty recompute (no jury) — pure bind, no throw', () => {
    const r = resolveRosterReconcile({ careLevel: undefined, changedFiles: ['scripts/pr-land.mjs'] });
    expect(r.effective).toEqual([]);
    expect(r.humanAlignmentRequired).toBe(false);
  });

  it('an escalating UI diff with NO pre-registered roster → binds the recomputed roster (incl. perspective lenses), no re-alignment', () => {
    // careLevel high → the static PANEL_LENSES; a UI file in the diff → the a11y + visual perspective lenses.
    const r = resolveRosterReconcile({ careLevel: 'high', changedFiles: ['src/components/widget.css'] });
    expect(r.effective).toEqual(expect.arrayContaining(['correctness', 'security', 'a11y', 'visual-vs-target']));
    expect(r.humanAlignmentRequired).toBe(false); // nothing pre-registered → nothing to have drifted past
  });

  it('a UI diff whose earned lenses EXCEED the pre-registered set → expansion re-triggers human alignment', () => {
    // The charter pre-registered exactly the static lenses; the real diff moved a page file, earning
    // a11y/visual/perf. DERIVED from `PANEL_LENSES` for the same reason the no-expansion case below is: the
    // typed four stopped being "the static lenses" when `claim-accuracy` joined them in #3035, so the literal
    // would have made this an expansion-by-a-fifth-static-lens case wearing an earned-UI-lens test's name.
    const r = resolveRosterReconcile({
      careLevel: 'high',
      changedFiles: ['demos/loan/index.html'],
      preRegistered: [...PANEL_LENSES],
    });
    expect(r.expanded).toBe(true);
    expect(r.added).toEqual(expect.arrayContaining(['a11y', 'visual-vs-target', 'perf']));
    expect(r.humanAlignmentRequired).toBe(true);
  });

  it('a script-only diff that matches its pre-registered roster → no expansion, no re-alignment', () => {
    const r = resolveRosterReconcile({
      careLevel: 'high',
      changedFiles: ['scripts/pr-land.mjs'],
      // The full static set — `claim-accuracy` joined it in #3035. A roster pre-registered against the old
      // four genuinely HAS expanded once a fifth lens resolves, so this fixture must carry all of them for the
      // no-expansion case to be the no-expansion case.
      preRegistered: [...PANEL_LENSES],
    });
    expect(r.expanded).toBe(false);
    expect(r.humanAlignmentRequired).toBe(false);
  });
});

// ── #3343 — the producer is where a `review:human` is FIRST applied, and it is the expensive one to get wrong:
//    `decideSetLabel` refuses `accepted` on such a PR and only the human ceremony removes it. So the basis's
//    trust question has to survive the trip from `computeNetDiffSignals` through this verdict. ─────────────
describe('resolveProducerReviewLabel — the basis trust question (#3343)', () => {
  const statute = ['docs/agent/platform-decisions.md'];

  it('threads `basisNarrowed:false` onto the verdict as `basisUntrusted`, so a human clearing the label can see the scored file set was not provably this PR\'s', () => {
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: ['backlog/a.md'], humanBasisFiles: ['backlog/a.md'], diffLines: 4, basisNarrowed: false });
    expect(v.basisUntrusted).toBe(true);
    expect(v.reasons.some((r) => r.startsWith('basis un-narrowed'))).toBe(true);
  });

  it('NEGATIVE DIRECTION — an un-narrowed basis still labels a genuine statute edit `review:human`; the flag never buys a PR its way past the gate', () => {
    vi.stubEnv('WE_HUMAN_REVIEW_SURFACES', 'broad'); // Restore-path integration through the producer.
    const v = resolveProducerReviewLabel({ netDiffScored: true, changedFiles: statute, humanBasisFiles: statute, diffLines: 12, basisNarrowed: false });
    expect(v.humanRequired).toBe(true);
    expect(v.label).toBe('review:human');
  });

  it('defaults to TRUSTED — a caller supplying no `basisNarrowed` produces the same verdict as before', () => {
    expect(resolveProducerReviewLabel({ netDiffScored: true, changedFiles: statute, humanBasisFiles: statute, diffLines: 12 }))
      .toEqual(resolveProducerReviewLabel({ netDiffScored: true, changedFiles: statute, humanBasisFiles: statute, diffLines: 12, basisNarrowed: true }));
    expect(resolveProducerReviewLabel({ netDiffScored: true, changedFiles: statute, humanBasisFiles: statute, diffLines: 12 }).basisUntrusted).toBe(false);
  });
});

describe('#4386 push rejection guidance', () => {
  const refs = { SRC: 'HEAD', REF: 'lane/proof-4386', REMOTE: 'origin', sha: 'a'.repeat(40) };
  it.each(['! [rejected] HEAD -> lane/proof-4386 (non-fast-forward)',
    '! [rejected] HEAD -> lane/proof-4386 (fetch first)', 'fetch first', 'non-fast-forward', '[rejected]'])
    ('classifies full stderr before truncating: %s', (stderr) => {
      const detail = pushFailedDetail({ message: 'Command failed: git push origin HEAD\n', stderr, status: 1 }, refs);
      expect(detail).toContain('not the tip of lane/proof-4386');
      expect(detail).toContain('acquire --base=<tip>');
      expect(detail).toContain('origin/lane/proof-4386');
    });
  it('preserves unrelated failure stderr and exit status (RED: Permission denied was discarded)', () => {
    const detail = pushFailedDetail({ message: 'Command failed: git push origin HEAD\n',
      stderr: 'remote: Permission denied\n', status: 128 }, refs);
    expect(detail).toContain('exit 128');
    expect(detail).toContain('Permission denied');
    expect(detail).toContain(`${refs.sha}:refs/heads/${refs.REF}`);
  });
  it('keeps plain-string callers working', () => {
    const detail = pushFailedDetail('Command failed: git push origin HEAD\nPermission denied', refs);
    expect(typeof detail).toBe('string');
    expect(detail).toContain('git push origin');
    expect(detail).toContain('Command failed: git push origin HEAD');
    expect(pushFailedDetail('non-fast-forward', refs)).toContain('acquire --base=<tip>');
  });
  it('explains hook refusal and directs the operator to a fresh build lane', () => {
    const detail = pushFailedDetail({ status: 1,
      stderr: '✗ pre-push BLOCKED: this pinned runner cannot push…' }, refs);
    expect(detail).toContain('pre-push BLOCKED');
    expect(detail).toContain('exit 1');
    expect(detail).toMatch(/fresh build lane/i);
  });
  it('reports a signal without inventing an exit code', () => {
    const detail = pushFailedDetail({ status: null, signal: 'SIGTERM', stderr: 'terminated' }, refs);
    expect(detail).toContain('(signal SIGTERM)');
    expect(detail).not.toContain('exit null');
  });
  it('bounds a 5000-character stderr detail and keeps its useful tail on one line', () => {
    const detail = pushFailedDetail({ status: 128, stderr: `${'x'.repeat(5000)}\nPermission denied\n` }, refs);
    expect(detail).toContain('Permission denied');
    expect(detail.length).toBeLessThan(2000);
    expect(detail).not.toMatch(/[\r\n]/);
  });
});

describe('classifyPushFailure — hook, exact head, rejection, failure precedence', () => {
  const refSha = 'a'.repeat(40);
  const otherSha = 'b'.repeat(40);
  const err = { status: 128, stderr: 'remote: Permission denied' };
  it('accepts an exact full remote head after an ordinary nonzero push failure', () => {
    expect(classifyPushFailure({ err, remoteSha: refSha, refSha })).toBe('already-current');
  });
  it('a hook refusal wins over an exact remote head and rejection text', () => {
    expect(classifyPushFailure({ err: { status: 1, stderr: 'pre-push BLOCKED: pinned [rejected]' },
      remoteSha: refSha, refSha })).toBe('hook-refused');
  });
  it('an exact remote head wins over a non-fast-forward diagnostic', () => {
    expect(classifyPushFailure({ err: { status: 1, stderr: '[rejected] (non-fast-forward)' },
      remoteSha: refSha, refSha })).toBe('already-current');
  });
  it('classifies a different head with rejection stderr as rejected-nonff', () => {
    expect(classifyPushFailure({ err: { status: 1, stderr: '[rejected]' },
      remoteSha: otherSha, refSha })).toBe('rejected-nonff');
  });
  it('refuses other failures at a different head', () => {
    expect(classifyPushFailure({ err, remoteSha: otherSha, refSha })).toBe('failed');
  });
  it.each([null, '', refSha.slice(0, 12), refSha.toUpperCase(), 'not-a-sha'])
    ('fails closed on absent, abbreviated, case-folded or malformed remote head: %s', (remoteSha) => {
      expect(classifyPushFailure({ err, remoteSha, refSha })).toBe('failed');
    });
  it.each([null, ''])('missing remote evidence does not become a rejection verdict: %s', (remoteSha) => {
    expect(classifyPushFailure({ err: { status: 1, stderr: '[rejected]' }, remoteSha, refSha })).toBe('failed');
  });
  it('a signal fails even when the full remote head matches', () => {
    expect(classifyPushFailure({ err: { status: null, signal: 'SIGTERM' }, remoteSha: refSha, refSha }))
      .toBe('failed');
  });
});

describe('parseLsRemoteSha — exactly one matching full head is required', () => {
  const sha = 'a'.repeat(40);
  const ref = 'lane/proof-4386';
  it('accepts exactly one matching refs/heads/REF line', () => {
    expect(parseLsRemoteSha(`${sha}\trefs/heads/${ref}\n`, ref)).toBe(sha);
  });
  it.each(['', '\n', `${sha}\trefs/heads/other\n`, `${sha.slice(0, 12)}\trefs/heads/${ref}\n`,
    `${'z'.repeat(40)}\trefs/heads/${ref}\n`, `${sha}\n`, `${sha}\trefs/heads/${ref} extra\n`,
    `${sha}\trefs/heads/${ref}\n${sha}\trefs/heads/other\n`,
    `${sha}\trefs/heads/${ref}\n${sha}\trefs/heads/${ref}\n`])
    ('refuses empty, malformed, mismatched or multiple-line evidence: %j', (output) => {
      expect(parseLsRemoteSha(output, ref)).toBeNull();
    });
});

// Malformed URLs can reach git's error text without URL encoding or escaping.
const whitespacePushUserinfo = [
  ['space', 'user:Secret/Sp ace'],
  ['tab', 'user:Secret\tSp ace'],
  ['newline', 'user:Secret\nSp ace'],
  ['CRLF', 'user:Secret\r\nSp ace'],
  ['Unicode line separator', 'user:Secret\u2028Sp ace'],
  ['Unicode paragraph separator', 'user:Secret\u2029Sp ace'],
  ['non-breaking space', 'user:Secret\u00a0Sp ace'],
  ['invisible separator', 'user:Secret\u200bSp ace'],
  ['quotes and backtick', 'user:Secret\'"`/Sp ace'],
  ['leading option and path', '--Secret:../Sp ace'],
  ['embedded @', 'user:Secret@Sp ace'],
  ['tail boundary', `user:Secret${'x'.repeat(700)}Sp ace`],
];

describe('redactPushStderr — credentials never reach output', () => {
  const refs = { SRC: 'HEAD', REF: 'lane/redaction', REMOTE: 'origin', sha: 'a'.repeat(40) };
  it.each(whitespacePushUserinfo)('redacts malformed userinfo containing %s', (_variant, userinfo) => {
    const stderr = `fatal: unable to access 'https://${userinfo}@127.0.0.1:invalid/o/r/': URL rejected`;
    for (const output of [redactPushStderr(stderr), pushFailedDetail({ status: 128, stderr }, refs)]) {
      expect(output).not.toMatch(/Secret|Sp ace|x{4,}/);
      expect(output).toContain('https://***@127.0.0.1:invalid/o/r/');
      expect(output).toContain('URL rejected');
    }
  });
  it('redacts malformed userinfo with an unescaped slash', () => {
    const stderr = "fatal: unable to access 'https://user:pA55/word@127.0.0.1:invalid/o/r/': URL rejected: Port number was not a decimal number between 0 and 65535";
    for (const output of [redactPushStderr(stderr), pushFailedDetail({ status: 128, stderr }, refs)]) {
      expect(output).not.toContain('pA55');
      expect(output).not.toContain('word@');
      expect(output).toContain('://***@127.0.0.1:invalid/o/r/');
    }
  });
  it('redacts userinfo with an unescaped @', () => {
    const stderr = "fatal: unable to access 'https://user:p@ss@host/o/r/'";
    for (const output of [redactPushStderr(stderr), pushFailedDetail({ status: 128, stderr }, refs)]) {
      expect(output).not.toContain('p@ss');
      expect(output).not.toContain('ss@host');
      expect(output).toContain('://***@host');
    }
  });
  it('redacts credentials spanning the stderr tail boundary', () => {
    for (const stderr of [
      'x'.repeat(590) + 'ghp_' + 'A'.repeat(40),
      // Taking the tail first would discard the token prefix and expose its body.
      'x'.repeat(590) + 'ghp_' + 'A'.repeat(600),
    ]) {
      for (const output of [redactPushStderr(stderr), pushFailedDetail({ status: 128, stderr }, refs)]) {
        expect(output).not.toMatch(/A{4,}/);
      }
    }
  });
  it.each(['ghp_ABC123', 'gho_ABC123', 'ghu_ABC123', 'ghs_ABC123', 'ghr_ABC123', 'github_pat_ABC123',
    'https://x-access-token:ghs_ABC123@github.com/o/r', 'https://user:password@github.com/o/r',
    'https://secretToken@github.com/o/r', 'x-access-token:secretValue'])
    ('masks token or userinfo in the redactor and detail: %s', (secret) => {
      const stderr = `remote: ${secret}\nPermission denied`;
      const redacted = redactPushStderr(stderr);
      const detail = pushFailedDetail({ status: 128, stderr }, refs);
      for (const output of [redacted, detail]) {
        expect(output).not.toContain(secret);
        expect(output).not.toMatch(/ABC123|password|secretToken|secretValue/);
        expect(output).toContain('Permission denied');
      }
      if (secret.startsWith('https://')) expect(redacted).toContain('https://***@github.com/o/r');
    });
});

describe('push catch wiring — only already-current reaches PR discovery', () => {
  // Run the actual push try/catch with hermetic I/O, rather than constructing an
  // emitted object in the test. The section boundaries already exist in runCli.
  const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
  const start = src.indexOf("try { gitC(['push', REMOTE,");
  const end = src.indexOf('// 2b.', start);
  const pushSection = src.slice(start, end);
  const refSha = 'a'.repeat(40);
  const REF = 'lane/proof-4386';
  function runPush(err, remoteOutput) {
    const emitted = [];
    const logs = [];
    const stopped = {};
    const gitC = vi.fn(args => {
      if (args[0] === 'push') throw err;
      if (args[0] === 'ls-remote') {
        if (remoteOutput instanceof Error) throw remoteOutput;
        return remoteOutput;
      }
      throw new Error(`unexpected git command: ${args[0]}`);
    });
    const tryGit = vi.fn(args => { try { return gitC(args); } catch { return null; } });
    const classify = vi.fn(classifyPushFailure);
    const deps = { gitC, tryGit, REMOTE: 'origin', refSha, REF, SRC: 'HEAD', REPO: 'fixture', AS_JSON: false,
      emit: (value, code) => { emitted.push({ value, code }); throw stopped; },
      process: { stderr: { write: text => logs.push(text) } },
      pushFailedDetail, classifyPushFailure: classify, redactPushStderr, parseLsRemoteSha };
    let reachedPrDiscovery = false;
    try {
      reachedPrDiscovery = new Function(...Object.keys(deps), `${pushSection}\nreturn true;`)(...Object.values(deps));
    } catch (error) { if (error !== stopped) throw error; }
    return { emitted, logs: logs.join(''), tryGit, classify, reachedPrDiscovery };
  }
  it('uses the no-throw remote probe and classifier without resolving the pinned SHA again', () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(src).toMatch(/const tryGit\s*=\s*\(args\)\s*=>\s*\{\s*try\s*\{\s*return gitC\(args\);?\s*\}\s*catch\s*\{\s*return null;?/);
    expect(pushSection).toMatch(/tryGit\(\['ls-remote',\s*REMOTE,\s*`refs\/heads\/\$\{REF\}`\]\)/);
    expect(pushSection).toMatch(/classifyPushFailure\(/);
    expect(pushSection).toContain('already-current');
    expect(pushSection).not.toMatch(/rev-parse|refSha\s*=(?!=)/);
    expect(src.indexOf('forge.listOpenByHead(REF)', end)).toBeGreaterThan(end);
  });
  it.each([
    ['already-current', { status: 128, stderr: 'Permission denied' }, refSha, false],
    ['hook-refused', { status: 1, stderr: 'pre-push BLOCKED: pinned' }, refSha, false],
    ['rejected-nonff', { status: 1, stderr: '[rejected]' }, 'b'.repeat(40), false],
    ['failed', { status: 128, stderr: 'Permission denied' }, 'b'.repeat(40), false],
    ['failed', { status: null, signal: 'SIGTERM' }, refSha, false],
  ])('%s: gates PR discovery and emits push-failed for every refusal', (verdict, err, remoteSha, allowed) => {
    const result = runPush(err, `${remoteSha}\trefs/heads/${REF}\n`);
    expect(result.tryGit).toHaveBeenCalledTimes(1);
    expect(result.tryGit).toHaveBeenCalledWith(['ls-remote', 'origin', `refs/heads/${REF}`]);
    expect(result.classify).toHaveReturnedWith(verdict);
    expect(result.reachedPrDiscovery).toBe(allowed);
    expect(result.emitted).toHaveLength(allowed ? 0 : 1);
    if (!allowed) expect(result.emitted[0]).toMatchObject({ value: { reason: 'push-failed' }, code: 3 });
  });
  it.each([new Error('remote unavailable'), '', 'malformed',
    `${refSha}\trefs/heads/${REF}\n${refSha}\trefs/heads/${REF}\n`])
    ('unreadable or incomplete remote evidence blocks PR discovery: %s', (remoteOutput) => {
      const result = runPush({ status: 128, stderr: 'Permission denied' }, remoteOutput);
      expect(result.classify).toHaveBeenCalledWith(expect.objectContaining({ remoteSha: null, refSha }));
      expect(result.reachedPrDiscovery).toBe(false);
      expect(result.emitted[0]).toMatchObject({ value: { reason: 'push-failed' }, code: 3 });
    });
  it('emits bounded, single-line redacted stderr and exitCode from the real catch', () => {
    const err = { status: 128, stderr: `${'x'.repeat(5000)}\nhttps://x-access-token:ghs_ABC123@github.com/o/r\nPermission denied\n` };
    const { emitted } = runPush(err, '');
    const { value } = emitted[0];
    expect(value.exitCode).toBe(128);
    expect(typeof value.stderr).toBe('string');
    expect(value.stderr.length).toBeLessThanOrEqual(600);
    expect(value.stderr).not.toMatch(/[\r\n]|ghs_ABC123/);
    expect(value.stderr).toContain('Permission denied');
    expect(value.detail).not.toContain('ghs_ABC123');
    expect(value.detail.length).toBeLessThan(2000);
  });
  it.each([
    ['slash', 'https://user:pA55/word@127.0.0.1:invalid/o/r/', /pA55|word@/],
    ['@', 'https://user:p@ss@host/o/r/', /p@ss|ss@host/],
    ['tail boundary', 'x'.repeat(590) + 'ghp_' + 'A'.repeat(600), /A{4,}/],
  ])('masks %s credentials across the emitted payload and logs', (_variant, stderr, secret) => {
    const result = runPush({ status: 128, stderr }, '');
    expect(result.reachedPrDiscovery).toBe(false);
    expect(result.emitted).toHaveLength(1);
    expect(result.emitted[0].value.reason).toBe('push-failed');
    expect(JSON.stringify({ emitted: result.emitted, logs: result.logs })).not.toMatch(secret);
  });
  it.each(whitespacePushUserinfo)('masks %s userinfo in push-failed detail, stderr and logs', (_variant, userinfo) => {
    const stderr = `fatal: unable to access 'https://${userinfo}@127.0.0.1:invalid/o/r/': URL rejected`;
    const result = runPush({ status: 128, stderr }, '');
    expect(result.reachedPrDiscovery).toBe(false);
    expect(result.emitted).toHaveLength(1);
    const { value, code } = result.emitted[0];
    expect(code).toBe(3);
    expect(value.reason).toBe('push-failed');
    expect(value.exitCode).toBe(128);
    for (const output of [value.detail, value.stderr, result.logs]) {
      expect(output).not.toMatch(/Secret|Sp ace|x{4,}/);
    }
    expect(value.stderr).toContain('https://***@127.0.0.1:invalid/o/r/');
    expect(value.stderr).toContain('URL rejected');
    expect(value.stderr.length).toBeLessThanOrEqual(600);
    expect(value.stderr).not.toMatch(/[\r\n\u2028\u2029]/);
  });
  it('a matching remote head with no hook marker is information only: push-failed, no PR discovery, note in detail', () => {
    const result = runPush({ status: 128, stderr: 'https://x-access-token:ghs_ABC123@github.com/o/r' },
      `${refSha}\trefs/heads/${REF}\n`);
    expect(result.reachedPrDiscovery).toBe(false);
    expect(result.emitted).toHaveLength(1);
    expect(result.emitted[0]).toMatchObject({ value: { reason: 'push-failed' }, code: 3 });
    expect(result.emitted[0].value.detail).toContain(`remote ref already at ${refSha}`);
    expect(JSON.stringify(result.emitted[0].value)).not.toContain('ghs_ABC123');
    expect(result.logs).not.toContain('ghs_ABC123');
  });
  it('a non-matching or unreadable remote head adds no already-at note', () => {
    const result = runPush({ status: 128, stderr: 'Permission denied' }, `${'b'.repeat(40)}\trefs/heads/${REF}\n`);
    expect(result.emitted[0].value.detail).not.toContain('already at');
  });
  it('the push catch has no fall-through path to PR discovery', () => {
    expect(pushSection).not.toMatch(/if \(verdict === 'already-current'\)\s*\{[^}]*\}\s*else/);
    expect(pushSection).toMatch(/emit\(/);
  });
});

// LIVE INCIDENT 2026-10-03/04, PR #3830: a `--label-on-green` run that ended red left the PR with no label at all.
describe('unlabelledHandOffLabel — label-on-green exits must not strand the PR label-less (PR #3830)', () => {
  it('hands a red / timed-out / behind label-on-green exit off with review:pending', () => {
    for (const reason of ['check-red', 'check-timeout', 'behind']) {
      expect(unlabelledHandOffLabel({ mode: 'label-on-green', reason, labelApplied: false, prNum: 3830 })).toBe('review:pending');
    }
  });
  it('never when a label was applied, no PR exists, another mode, a conflict, or a success reason', () => {
    expect(unlabelledHandOffLabel({ mode: 'label-on-green', reason: 'check-red', labelApplied: true, prNum: 1 })).toBeNull();
    expect(unlabelledHandOffLabel({ mode: 'label-on-green', reason: 'check-red', prNum: null })).toBeNull();
    expect(unlabelledHandOffLabel({ mode: 'land', reason: 'check-red', prNum: 1 })).toBeNull();
    expect(unlabelledHandOffLabel({ mode: 'label-on-green', reason: 'conflict', prNum: 1 })).toBeNull();
    expect(unlabelledHandOffLabel({ mode: 'label-on-green', reason: 'labelled-on-green', prNum: 1 })).toBeNull();
  });
});

// ── E3 (#3929) — producer holds are ledgered alongside the label, never instead of it ────────────────────────────
describe('E3 #3929 — pr-land records its holds in the verdict ledger (additive, fail-soft)', () => {
  const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');

  it('the explicit --park entrance records BEFORE the label call', () => {
    const rec = src.indexOf('ledgerProducerHold(parkLabel,');
    const label = src.indexOf('forge.addLabel(prNum, parkLabel)');
    expect(rec).toBeGreaterThan(-1);
    expect(label).toBeGreaterThan(rec);
  });

  it('the scored escalation entrance records BEFORE the label call, inside the apply guard', () => {
    const guard = src.indexOf('if (verdict.label && verdict.apply) {');
    const rec = src.indexOf('ledgerProducerHold(verdict.label,', guard);
    const label = src.indexOf('forge.addLabel(prNum, verdict.label)', guard);
    expect(rec).toBeGreaterThan(guard);
    expect(label).toBeGreaterThan(rec);
  });

  it('the recorder is fail-soft: wrapped in try/catch, producer provenance, no effect on the hold', () => {
    const at = src.indexOf('const ledgerProducerHold');
    const body = src.slice(at, at + 900);
    expect(body).toContain('try {');
    expect(body).toContain("declaredActor: 'producer', source: 'pr-land'");
    expect(body).toContain('catch');
    expect(body).not.toMatch(/throw |process\.exit|return false/);
  });
});

describe('resolveDraft — a red-main fix PR always opens ready (card xu1nixv, incident 2026-10-08)', () => {
  it('the main-fix owner branch and a fix-main title open ready even in park mode', () => {
    expect(resolveDraft({ mode: 'park', optOut: false, ref: 'lane/main-fix-7c731a95e', title: 'x' })).toBe(false);
    expect(resolveDraft({ mode: 'park', optOut: false, ref: 'lane/main-red-soak', title: 'WE #xh6ij2v: fix — fix red main — orphan-adopt soak' })).toBe(false);
  });
  it('other parked PRs also open ready for review', () => {
    expect(resolveDraft({ mode: 'park', optOut: false, ref: 'lane/main-red-owner-card', title: 'backlog: file xu1nixv — a red main gets an owner' })).toBe(false);
    expect(isMainFixPr({ ref: 'lane/foo', title: 'fix(drain): main tip refresh' })).toBe(false);
  });
});

// ── R502 item 2: pre-approved / guard-config PRs open READY; a park label is retried, never silently dropped ──
describe('decideReadyOnOpen — only flagged PRs skip the draft step (fail closed)', () => {
  const cfg = { guardConfigPaths: ['scripts/settings/prototype-load.json'] };
  const guard = ['scripts/settings/prototype-load.json'];
  const marker = 'x\nOperator-pre-approved: R474\n';
  const approval = { ok: true, rulingId: 'R474' };
  it('a body line Operator-pre-approved no longer makes a PR ready', () => {
    expect(decideReadyOnOpen({ body: marker, changedFiles: guard, ...cfg }).ready).toBe(false);
    expect(decideReadyOnOpen({ body: marker, changedFiles: guard, approval: { ok: false, reason: 'no record' }, ...cfg }).ready).toBe(false);
  });
  it('a head-bound approval record AND a diff confined to guard-config paths opens ready', () => {
    expect(decideReadyOnOpen({ approval, changedFiles: guard, ...cfg })).toMatchObject({ ready: true, why: 'pre-approved-guard-config' });
  });
  it('a record with any other file in the diff, or no record, stays a draft', () => {
    expect(decideReadyOnOpen({ approval, changedFiles: [...guard, 'x.mjs'], ...cfg })).toMatchObject({ ready: false, why: 'approval-outside-guard-config' });
    expect(decideReadyOnOpen({ approval, changedFiles: ['a.mjs'], ...cfg }).ready).toBe(false);
    expect(decideReadyOnOpen({ changedFiles: guard, ...cfg }).ready).toBe(false);
    expect(decideReadyOnOpen({ approval: { ok: true }, changedFiles: guard, ...cfg }).ready).toBe(false);
  });
  it('no changed files, unreadable settings or no paths fail closed', () => {
    expect(decideReadyOnOpen({ approval, changedFiles: [], ...cfg }).ready).toBe(false);
    expect(decideReadyOnOpen({ approval, changedFiles: guard }).ready).toBe(false);
    expect(decideReadyOnOpen({ approval, changedFiles: guard, guardConfigPaths: 'nope' }).ready).toBe(false);
  });
  it('resolveDraft opens ready regardless of readyOnOpen', () => {
    expect(resolveDraft({ mode: 'park', optOut: false, readyOnOpen: true })).toBe(false);
    expect(resolveDraft({ mode: 'park', optOut: false, readyOnOpen: false })).toBe(false);
  });
});
describe('applyLabelWithRetry — a park label is retried before it is reported missing', () => {
  it('succeeds on a later attempt', () => {
    let n = 0; const r = applyLabelWithRetry(() => { if (++n < 3) throw new Error('boom'); }, { attempts: 3 });
    expect(r).toMatchObject({ applied: true, attempts: 3 });
  });
  it('reports the last error when every attempt fails', () => {
    const r = applyLabelWithRetry(() => { throw new Error('rate limited'); }, { attempts: 2 });
    expect(r).toMatchObject({ applied: false, attempts: 2, error: 'rate limited' });
  });
});
describe('R502 ready-on-open allowlist wiring', () => {
  it('reads the guard-config allowlist from the base branch, never the PR checkout', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/pr-land.mjs'), 'utf8');
    expect(src).toMatch(/runGit\(\['show', `\$\{remote\}\/\$\{base\}:scripts\/settings\/pr-land-ready\.json`\]\)/);
    expect(src).toContain('classifyReadyOnOpen({ repo: slug, headSha: refSha, remote: REMOTE, base: BASE }, { runGit: gitC })');
    expect(src).not.toMatch(/readSettings\(\)\.prLandReady/);
  });
});

describe('accepted-head carry — a fresh hold verdict must not re-hold a PR already accepted for THIS head', () => {
  const sha = 'ee88bd213c0123456789abcdef0123456789abcd';
  const mk = (s) => [{ body: `accepted\n<!-- reviewed-sha: ${s} -->`, viewerDidAuthor: true, author: { login: 'github-actions' } }];
  it('accepted + marker == head: verdict review:pending gives held:false', () => {
    const acceptedAtHead = isAcceptedAtHead([REVIEW_LABELS.accepted], mk(sha), sha);
    expect(acceptedAtHead).toBe(true);
    expect(decideHoldReadyStrip(REVIEW_LABELS.pending, [REVIEW_LABELS.accepted], { acceptedAtHead })).toEqual({ held: false, strip: false });
  });
  it('marker sha != head: still held', () => {
    const acceptedAtHead = isAcceptedAtHead([REVIEW_LABELS.accepted], mk('1'.repeat(40)), sha);
    expect(acceptedAtHead).toBe(false);
    expect(decideHoldReadyStrip(REVIEW_LABELS.pending, [REVIEW_LABELS.accepted], { acceptedAtHead }).held).toBe(true);
  });
  it('no marker, or no accepted label: still held', () => {
    expect(isAcceptedAtHead([REVIEW_LABELS.accepted], [], sha)).toBe(false);
    expect(isAcceptedAtHead([], mk(sha), sha)).toBe(false);
  });
  it('an observed review:human stays held even when accepted at head', () => {
    expect(decideHoldReadyStrip(REVIEW_LABELS.pending, [REVIEW_LABELS.accepted, REVIEW_LABELS.human], { acceptedAtHead: true }).held).toBe(true);
  });
});

describe('new push invalidates prior approval until exact-head reapproval', () => {
  const A = 'a'.repeat(40);
  const B = 'b'.repeat(40);
  const RULING_A = 'R474';
  const RULING_B = 'R475';
  const APP = redTeamSettings.redTeamGate.appId;
  const record = (id, headSha, rulingId) => ({
    id, name: APPROVAL_CHECK_NAME, head_sha: headSha,
    external_id: approvalExternalId(rulingId, headSha), app: { id: APP },
    status: 'completed', conclusion: 'success',
  });
  const recA = record(101, A, RULING_A);
  const recB = record(102, B, RULING_B);
  const read = (checkRuns, headSha = B) => {
    const gh = vi.fn(() => JSON.stringify({ total_count: checkRuns.length, check_runs: checkRuns }));
    const result = readApprovalRecord({
      repo: 'fixture-owner/fixture-repo', headSha, appId: APP, gh, env: {},
      resolveApp: () => ({ ok: true, appId: APP }),
    });
    return { result, gh };
  };

  it('T1: the injected reader reaches trusted rec-A and returns its ruling for head A', () => {
    expect(typeof APP).toBe('number');
    expect(createHash('sha256').update(String(APP)).digest('hex')).toBe(PINNED_APP_ID_SHA256);
    const { result, gh } = read([recA], A);
    expect(result).toMatchObject({ ok: true, rulingId: RULING_A });
    expect(gh).toHaveBeenCalledOnce();
  });

  it('T3 (M6): a push voids rec-A until rec-B approves head B while rec-A remains', () => {
    expect(read([recA], A).result).toMatchObject({ ok: true, rulingId: RULING_A });
    expect(read([recA]).result).toEqual({ ok: false, reason: 'no approval record on head' });
    expect(read([recA, recB]).result).toMatchObject({ ok: true, rulingId: RULING_B });
  });

  it('T5 (M2): a short check-run head cannot approve the full head B', () => {
    expect(read([{ ...recB, head_sha: B.slice(0, 7) }]).result)
      .toEqual({ ok: false, reason: 'no approval record on head' });
  });

  it('T5u (M2u, branch a): uppercase record heads normalize to the exact lowercase head', () => {
    const uppercase = {
      ...recB, head_sha: B.toUpperCase(),
      external_id: [RULING_B, B.toUpperCase()].join(String.fromCharCode(64)),
    };
    expect(read([uppercase]).result).toMatchObject({ ok: true, rulingId: RULING_B });
  });
});
