import { gqlAccount, restAccount } from '../lib/__tests__/helpers/our-account-facts.mjs';
import { normalizeFinding, referralFindingKey, mandatoryReferralReviewer, renderReferralRecord } from '../lib/jury-core.mjs';
import { assertMandatoryReferralsCleared } from '../review-set-label.mjs';
/**
 * @file review-set-label.test.mjs — proof of the PURE `decideSetLabel` (#2470, increment 2). The `gh` calls are
 *   the I/O boundary (the CLI's concern); the verdict → label-swap decision — including INVARIANT 2 (a
 *   review:human PR is never cleared to accepted here) — is decided in the pure decider and unit-tested here
 *   against fixtures, no network.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, readFileSync, readdirSync, existsSync, realpathSync, symlinkSync, copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
const OUTSIDE_EVERY_ROOT = '/etc';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decideSetLabel, presentRemoveLabels, buildVerdictComment, neutralizeCommentMarkers, normalizeChannel,
  observedReviewLabels,
  runReviewLabelCli as runReviewLabelCliRaw, projectVerdictCommentLength, REVIEW_LABEL_TARGETS, GH_COMMENT_MAX,
  checkBodyFileLocation, bodyFileRoots,
  buildRearmVerdictBinding,
  // #x9krtkb — the restamp path's carried-human-clearance decision (bug 1) and its CLI wiring (bug 2's
  // `--new-head`, exercised through `runReviewLabelCli` below with a stub provider).
  decideRestampHumanClearance,
  // #3334 — re-exported by the single home from `we:scripts/lib/reasonless-bounce.mjs`; imported from HERE on
  // purpose, so this suite proves the home actually exposes the rule its `decideSetLabel` enforces.
  REASONLESS_BOUNCE_REFUSAL, isReasonlessBounce, bounceEvidenceFromWriteUp,
} from '../review-set-label.mjs';
// #3334, routes 2 and 3 — asserted through the OTHER two sanctioned paths' own entry points, because a shared
// core one caller forgets to ask is the defect this item closes.
import { appendVerdict } from '../lib/verdict-ledger.mjs';
import { buildDelegationMarker } from '../lib/delegation-marker.mjs';
import { RULING_NEEDED_LABEL } from '../lib/ruling-ledger.mjs';
import { readStore } from '../conveyor/run-scorecard-store.mjs';
import { logDelegationTrial } from '../conveyor/log-delegation-trial.mjs';
import { REVIEW_PR_CHANNEL } from '../operations/review-pr.mjs';
import { isPreWriteRefusal } from '../operations/review-pr-io.mjs';
import { factsFromRun, buildRequest } from '../operations/record-verdict.mjs';
import { validateRequest } from '../apply-review-request.mjs';
import { importGraph } from '../operations/__tests__/import-graph.mjs';
import {
  parseReviewedSha, decideReviewGate, parseReviewedDiff, parseReviewedContribution,
  normalizeDiffFingerprint, normalizeContributionFingerprint, parseOperatorClearance,
  buildClearedHumanMarker, parseLatestHumanClearedSha, shouldReparkForTestTampering,
  buildReviewedShaMarker, buildReviewedDiffMarker, buildReviewedContributionMarker,
  parseClearedHumanProse, parseReviewedShaMarker,
} from '../lib/review-escalation.mjs';
import { parseClearerActorId, parseAuthorActorId, readAuthorActorStamps } from '../lib/review-independence.mjs';
import { REVIEW_LABELS, READY_TO_MERGE_LABEL } from '../lib/review-escalation.mjs';
import { ADVISORY_LABELS, parseAdvisories } from '../lib/advisory-labels.mjs';
import { PR_COMMENTS_PAGE_SIZE, GH_ARGV } from '../lib/review-label-provider.mjs';
import { buildStandDownComment } from '../conveyor/stand-down.mjs';
import { buildOperatorAnswer } from '../conveyor/stand-down-answer-core.mjs';
import { noCodeOwedAuthorization, REARM_COMMENT_MARKER, countRearmComments } from '../conveyor/rearm-review.mjs';
import { planOrphanFixRound, ORPHAN_GUARD_MARKER } from '../conveyor/orphan-fix-round.mjs';
import { FIX_END_MARKER } from '../conveyor/fix-procedure.mjs';

// HERMETIC (card xcu4cqf): on an accept/clear-human/restamp the CLI reads the PR's net diff with `git fetch origin
// +main:refs/remotes/origin/main <head>` + `merge-base`/`diff` against `origin/...` in the PROCESS's git repo, which
// is the real checkout when run from a lane — a live remote read the hermetic git shim refuses. These tests assert
// the verdict wiring, not the diff, so they point git (via GIT_DIR, which the CLI's git children inherit) at a
// throwaway repo whose `origin` is itself and which has no `lane/x` branch: the net-diff read resolves nothing and
// degrades to "unscored", exactly as it does on a clone with no such remote branch.
let netDiffFixtureDir = null;
const netDiffFixtureGitDir = () => {
  if (netDiffFixtureDir) return join(netDiffFixtureDir, '.git');
  const dir = mkdtempSync(join(tmpdir(), 'review-label-netdiff-'));
  const g = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_DIR: undefined } });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'f.txt'), 'base\n');
  g('add', 'f.txt');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--no-gpg-sign', '-m', 'base');
  g('remote', 'add', 'origin', dir);
  netDiffFixtureDir = dir;
  return join(dir, '.git');
};
const netDiffFixtureEnv = () => ({ GIT_DIR: netDiffFixtureGitDir() });
afterAll(() => { if (netDiffFixtureDir) { try { rmSync(netDiffFixtureDir, { recursive: true, force: true }); } catch { /* best-effort */ } netDiffFixtureDir = null; } });
/** `runReviewLabelCli` with git pinned to the throwaway repo for the duration of the call. */
const runReviewLabelCli = (cfg) => {
  const prev = process.env.GIT_DIR;
  process.env.GIT_DIR = netDiffFixtureGitDir();
  try { return runReviewLabelCliRaw(cfg); } finally { if (prev === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = prev; }
};

const human = [{ name: REVIEW_LABELS.human }, { name: 'ready-to-merge' }];
const pending = [{ name: REVIEW_LABELS.pending }, { name: 'ready-to-merge' }];
const accepted = [{ name: REVIEW_LABELS.accepted }, { name: 'ready-to-merge' }];
const neither = [{ name: 'ready-to-merge' }];

describe('decideSetLabel — INVARIANT 2 (review:human is human-ceremony-only)', () => {
  it('REFUSES accepted on a review:human PR (gate-self reason, no swap)', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: human });
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('gate-self: review:human is human-ceremony-only — clear via /review in a session');
    expect(d.addLabel).toBe('');
    expect(d.removeLabels).toEqual([]);
  });
});

// Held item 141 (live #4402, 2026-10-08): `advisory:ruling-needed` stayed on after the operator's clear-human
// (review:accepted 14:34:59Z, merged 14:37:40Z): the derived-label sweep only runs on open PRs each tick, and it never
// ran in between. An accepted PR has nothing left to rule on, so the acceptance itself drops the label.
describe('decideSetLabel — acceptance drops advisory:ruling-needed (held item 141)', () => {
  it.each([
    ['clear-human', [...human, { name: RULING_NEEDED_LABEL }]],
    ['accepted', [...pending, { name: RULING_NEEDED_LABEL }]],
  ])('%s removes advisory:ruling-needed', (to, currentLabels) => {
    const d = decideSetLabel({ to, currentLabels });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toContain(RULING_NEEDED_LABEL);
  });
  it('a send-back keeps it (the ruling is still owed on the next head)', () => {
    expect(decideSetLabel({ to: 'changes', findingCount: 1, currentLabels: [...pending, { name: RULING_NEEDED_LABEL }] }).removeLabels)
      .not.toContain(RULING_NEEDED_LABEL);
  });
});

describe('decideSetLabel — accepted', () => {
  it('on a review:pending PR: adds review:accepted, removes review:pending (and the always-requested changes)', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: pending });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toEqual([REVIEW_LABELS.pending, REVIEW_LABELS.changes, RULING_NEEDED_LABEL]);
  });

  it('with neither human nor pending: still allowed (no human gate), adds review:accepted', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: neither });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toEqual([REVIEW_LABELS.pending, REVIEW_LABELS.changes, RULING_NEEDED_LABEL]);
  });

  // #2974 — the bug: accepting a bounced-but-fixed PR left BOTH review:accepted and review:changes on it, and
  // three consumers (lane-resume.mjs#land, pr-watch.mjs's PARK_LABELS/isReadyToLand, status-board.mjs) read
  // review:changes raw with no accepted-first ordering, so a self-contradictory pair looked like a live bounce
  // to every one of them. Observed live on PR #1064: labels after --to=accepted were
  // [ready-to-merge, review:accepted, review:changes].
  it('accepting a PR carrying review:changes drops BOTH review:changes and review:pending — neither survives', () => {
    const changesAndPending = [{ name: REVIEW_LABELS.changes }, { name: REVIEW_LABELS.pending }, { name: 'ready-to-merge' }];
    const d = decideSetLabel({ to: 'accepted', currentLabels: changesAndPending });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    const finalLabels = presentRemoveLabels(d.removeLabels, changesAndPending);
    expect(finalLabels).toContain(REVIEW_LABELS.changes);
    expect(finalLabels).toContain(REVIEW_LABELS.pending);
    // Simulate the resulting label set the way the CLI would apply it: the PR's current labels, minus the
    // narrowed removals, plus the added label. Neither 'changes' nor 'pending' survives.
    const current = changesAndPending.map((l) => l.name);
    const after = new Set([...current.filter((n) => !finalLabels.includes(n)), d.addLabel]);
    expect(after.has(REVIEW_LABELS.changes)).toBe(false);
    expect(after.has(REVIEW_LABELS.pending)).toBe(false);
    expect(after.has(REVIEW_LABELS.accepted)).toBe(true);
  });

  // #2974 — presentRemoveLabels already narrows removeLabels to what the PR actually carries, so requesting
  // `changes` in the removal set unconditionally must never hand `gh pr edit --remove-label` an absent label.
  it('requesting review:changes removal on a PR that never carried it narrows to nothing extra (no absent-label error)', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: pending });
    const removals = presentRemoveLabels(d.removeLabels, pending);
    expect(removals).toEqual([REVIEW_LABELS.pending]);
    expect(removals).not.toContain(REVIEW_LABELS.changes);
  });

  // The sibling invariant this item explicitly protects: adding review:changes to accepted's removals must not
  // have touched INVARIANT 2 — accepted stays refused on a review:human PR, unconditionally.
  it('still REFUSES on a review:human PR — INVARIANT 2 is unmoved by the #2974 fix', () => {
    const humanChanges = [{ name: REVIEW_LABELS.human }, { name: REVIEW_LABELS.changes }];
    const d = decideSetLabel({ to: 'accepted', currentLabels: humanChanges });
    expect(d.allowed).toBe(false);
    expect(d.removeLabels).toEqual([]);
  });

  // accepted must still never remove review:human even when it drops changes+pending.
  it('never removes review:human on a non-human accept path (there is none to remove, but pin the shape)', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: pending });
    expect(d.removeLabels).not.toContain(REVIEW_LABELS.human);
  });
});

// #2974 — TOTALITY over REVIEW_LABEL_TARGETS × every starting label combination the four labels can form. Two
// invariants must hold for EVERY (target, starting-set) pair, not just the fixtures above: (1) review:human is
// NEVER removed unless the target IS clear-human, and (2) review:accepted and review:changes never coexist in
// the RESULTING label set (simulated the way the CLI actually applies a swap: current labels, minus the
// removals narrowed to what's present, plus the added label). This is what actually pins "accepted never
// returns ok:true while leaving accepted and changes together" — over the whole space, not one fixture.
describe('decideSetLabel — totality over REVIEW_LABEL_TARGETS × starting label sets (#2974)', () => {
  const ALL = [REVIEW_LABELS.human, REVIEW_LABELS.pending, REVIEW_LABELS.accepted, REVIEW_LABELS.changes];
  // Every subset of the four review labels (16 combinations, incl. empty), each plus a non-review label that
  // must never be touched by any swap.
  const powerset = (arr) => arr.reduce((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]]);
  const startingSets = powerset(ALL).map((names) => [...names, 'ready-to-merge']);

  for (const to of REVIEW_LABEL_TARGETS) {
    for (const names of startingSets) {
      const label = `to='${to}' starting=[${names.join(',')}]`;
      it(`${label} — never leaves review:accepted and review:changes together, and never drops human unless clear-human`, () => {
        const currentLabels = names.map((name) => ({ name }));
        const d = decideSetLabel({ to, currentLabels });
        // #2832 supersedes this assertion's original form. #2974 wrote it as "a non-review label is NEVER named
        // in a decision's removals" — true until #2832 made the hold/go-ahead pair self-consistent BY
        // CONSTRUCTION: writing a review-hold label must atomically strip `ready-to-merge`, because a hold and a
        // go-ahead on one PR is the contradiction that merged WE #956 and plateau-app #134. So the rule is now
        // conditional on the target, and asserting it in BOTH directions is strictly stronger than the blanket
        // form it replaces — it pins which targets strip and which must not.
        const HOLD_PRODUCING = new Set(['changes', 'rearm']);   // the targets whose addLabel IS a review hold
        if (!d.allowed) {
          // A refusal changes nothing — the resulting set IS the starting set, and it names NO removals at all
          // (not even the go-ahead: a refused hold must never strip anything).
          expect(d.removeLabels).toEqual([]);
          if (names.includes(REVIEW_LABELS.human)) expect(names).toContain(REVIEW_LABELS.human);
          return;
        }
        if (HOLD_PRODUCING.has(to)) {
          expect(d.removeLabels).toContain(READY_TO_MERGE_LABEL);
        } else {
          // `accepted` and `clear-human` CLEAR a hold — they must leave the go-ahead alone, or accepting a PR
          // would strip the very label the drain collects it by.
          expect(d.removeLabels).not.toContain(READY_TO_MERGE_LABEL);
        }
        const removals = presentRemoveLabels(d.removeLabels, currentLabels);
        const after = new Set([...names.filter((n) => !removals.includes(n)), d.addLabel]);
        // (1) review:human survives every allowed swap except clear-human.
        if (names.includes(REVIEW_LABELS.human) && to !== 'clear-human') {
          expect(after.has(REVIEW_LABELS.human)).toBe(true);
        }
        if (to === 'clear-human') {
          expect(after.has(REVIEW_LABELS.human)).toBe(false);
        }
        // (2) THE #2974 INVARIANT: accepted and changes never coexist in the resulting set.
        expect(after.has(REVIEW_LABELS.accepted) && after.has(REVIEW_LABELS.changes)).toBe(false);
      });
    }
  }
});

describe('decideSetLabel — changes (a bounce lands nothing)', () => {
  it('on a review:human PR: allowed, adds review:changes, does NOT remove review:human', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: human });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.changes);
    expect(d.removeLabels).not.toContain(REVIEW_LABELS.human);
  });

  it('on a review:pending PR: allowed, adds review:changes, removes review:pending', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: pending });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.changes);
    expect(d.removeLabels).toContain(REVIEW_LABELS.pending);
  });

  it('strips a stale review:accepted (a bounce must never leave the PR looking accepted)', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: accepted });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(REVIEW_LABELS.accepted);
    // review:human is never in the removal set, even on the changes path.
    expect(d.removeLabels).not.toContain(REVIEW_LABELS.human);
  });

  // #2412 review-fix — redteam:accepted carries no SHA marker of its own (unlike review:accepted), so a bounce
  // is the one unambiguous "this diff needs fresh eyes" signal that can invalidate a prior independent-validator
  // sign-off. Without this, an engine-tier PR bounced and re-fixed could re-accept on a stale redteam verdict
  // that never saw the fix (#2412's own layer-4 requirement would then be satisfied by a label left over from
  // BEFORE the bounce).
  it('also strips a stale redteam:accepted (an independent validator sign-off predating the bounce)', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: [{ name: REVIEW_LABELS.accepted }, { name: REVIEW_LABELS.redteamAccepted }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(REVIEW_LABELS.redteamAccepted);
  });

  // #4967 — live case PR #3490: after a send-back the PR still carried advisory:accepted from the review BEFORE
  // the bounce next to review:changes + review:human. The advisory is stale by construction; review:human stays.
  for (const advisory of [ADVISORY_LABELS.ACCEPTED, ADVISORY_LABELS.CHANGES]) {
    it(`strips a stale ${advisory} on a bounce while keeping review:human`, () => {
      const carries = [{ name: REVIEW_LABELS.human }, { name: REVIEW_LABELS.pending }, { name: advisory }];
      const d = decideSetLabel({ to: 'changes', currentLabels: carries, reason: 'send-back' });
      expect(d.allowed).toBe(true);
      expect(d.removeLabels).toContain(advisory);
      expect(d.removeLabels).not.toContain(REVIEW_LABELS.human);
      expect(d.keepsHuman).toBe(true);
      expect(presentRemoveLabels(d.removeLabels, carries)).toEqual([REVIEW_LABELS.pending, advisory]);
    });
  }

  it('a bounce strips EVERY ADVISORY_LABELS value (a new advisory label cannot silently survive a send-back)', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: human, reason: 'send-back' });
    for (const advisory of Object.values(ADVISORY_LABELS)) expect(d.removeLabels).toContain(advisory);
  });

  it('a bounce on a PR with no advisory label is unchanged (nothing extra is handed to gh)', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: pending, reason: 'send-back' });
    expect(d.allowed).toBe(true);
    expect(presentRemoveLabels(d.removeLabels, pending)).toEqual([REVIEW_LABELS.pending, READY_TO_MERGE_LABEL]);
  });
});

describe('decideSetLabel — rearm (#2644, folded in from the conveyor decideRearm)', () => {
  const changes = [{ name: REVIEW_LABELS.changes }, { name: 'ready-to-merge' }];
  const humanChanges = [{ name: REVIEW_LABELS.human }, { name: REVIEW_LABELS.changes }];

  it('refuses rearm for a human-cleared head; false or omitted clearance preserves the ordinary rearm', () => {
    const ordinary = decideSetLabel({ to: 'rearm', currentLabels: changes });
    expect(ordinary.allowed).toBe(true);
    expect(ordinary.addLabel).toBe(REVIEW_LABELS.pending);
    expect(decideSetLabel({ to: 'rearm', currentLabels: changes, humanClearedHead: false })).toEqual(ordinary);

    const cleared = decideSetLabel({ to: 'rearm', currentLabels: changes, humanClearedHead: true });
    expect(cleared.allowed).toBe(false);
    expect(cleared.reason).toMatch(/human[- ]clearance/i);
  });

  it('re-arms a review:changes bounce → review:pending, dropping review:changes (and #2832 stripping ready-to-merge)', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: changes });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.pending);
    // #2832 — re-arm applies review:pending (a hold), so ready-to-merge is stripped in the same swap. #2811 —
    // the remove set now unconditionally names `accepted` too (narrowed to what the PR actually carries by
    // `presentRemoveLabels`), so the SAME swap also covers a stale-accepted re-arm with no second code path.
    expect(d.removeLabels).toEqual([REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL, 'red-team:pending', 'red-team:clear', 'red-team:blocked']);
    expect(d.keepsHuman).toBe(false);
  });

  it('NEVER emits review:accepted and NEVER removes review:human (the #2630 invariant)', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: humanChanges });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).not.toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toEqual([REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL, 'red-team:pending', 'red-team:clear', 'red-team:blocked']);
    expect(d.removeLabels).not.toContain(REVIEW_LABELS.human);
    expect(d.keepsHuman).toBe(true);
  });

  // #x01u7az — LIVE BUG, PR #2549 (2026-09-24): a `review:human` PR was re-armed after a mechanical
  // `--round=conflict` fix, and this target added `review:pending` ON TOP of the still-live `review:human` —
  // two review:* hold labels on one PR at once, neither ever telling a reader the other exists. At most ONE
  // review:* hold may be live at a time; `review:human` already IS the hold on a gate-self PR, so a rearm there
  // must add NOTHING.
  it('does NOT add review:pending on a review:human PR — the human hold IS already the pending-review state', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: humanChanges });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe('');
    expect(d.addLabel).not.toBe(REVIEW_LABELS.pending);
    // Simulate the swap the way the CLI applies it: never leaves human+pending coexisting.
    const removals = presentRemoveLabels(d.removeLabels, humanChanges);
    const after = new Set([...humanChanges.map((l) => l.name).filter((n) => !removals.includes(n)), d.addLabel].filter(Boolean));
    expect(after.has(REVIEW_LABELS.human)).toBe(true);
    expect(after.has(REVIEW_LABELS.pending)).toBe(false);
  });

  it('still adds review:pending on an ordinary (non-gate-self) rearm — only the review:human case changes', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: changes });
    expect(d.addLabel).toBe(REVIEW_LABELS.pending);
  });

  it('refuses (idempotent no-op) when there is no review:changes to re-arm', () => {
    expect(decideSetLabel({ to: 'rearm', currentLabels: pending }).allowed).toBe(false);
    expect(decideSetLabel({ to: 'rearm', currentLabels: human }).allowed).toBe(false);
    expect(decideSetLabel({ to: 'rearm', currentLabels: [] }).allowed).toBe(false);
  });

  // #2412 review-fix — same reasoning as the `changes` branch: a re-arm hands a repaired bounce back for a
  // fresh, independent re-review, so a stale redteam:accepted from before the fix must not survive it either.
  it('also strips a stale redteam:accepted', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: [...changes, { name: REVIEW_LABELS.redteamAccepted }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(REVIEW_LABELS.redteamAccepted);
  });

  // #2811 (web-everything/web-everything PR #2811 live incident) — a `review:accepted` PR whose head then moved
  // (a ci-heal push, a non-content-preserving rebase) is re-armable too: the acceptance is a claim about a
  // SPECIFIC head, and it stops being true once that head is gone. Before this widening, `decideSetLabel`
  // refused a rearm on an accepted-only PR, and nothing else in this file ever reverted a stale acceptance.
  const accepted = [{ name: REVIEW_LABELS.accepted }, { name: 'ready-to-merge' }];

  it('re-arms a STALE review:accepted (no review:changes present) → review:pending, dropping review:accepted', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: accepted });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.pending);
    expect(d.removeLabels).toEqual([REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL, 'red-team:pending', 'red-team:clear', 'red-team:blocked']);
    expect(presentRemoveLabels(d.removeLabels, accepted)).toEqual(
      expect.arrayContaining([REVIEW_LABELS.accepted, READY_TO_MERGE_LABEL]),
    );
    expect(d.keepsHuman).toBe(false);
    expect(d.reason).toMatch(/accepted.*pending/i);
  });

  it('never emits review:accepted while re-arming a stale acceptance either (the #2630 invariant still holds)', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: accepted });
    expect(d.addLabel).not.toBe(REVIEW_LABELS.accepted);
  });
});

// #2895 — the gate-self clearance target. The pair of invariants that matter: `clear-human` is the ONLY target
// that removes review:human, and adding it must not have loosened `accepted` (which stays refused on gate-self).
describe('decideSetLabel — clear-human (#2895, the ONE target that drops review:human)', () => {
  it('clears a gate-self PR: adds accepted, drops human + pending, keepsHuman false', () => {
    const d = decideSetLabel({ to: 'clear-human', currentLabels: human });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toContain(REVIEW_LABELS.human);
    expect(d.keepsHuman).toBe(false);
  });

  it('also drops a live review:changes — a cleared PR must not still read as a bounce', () => {
    const d = decideSetLabel({ to: 'clear-human', currentLabels: [...human, { name: REVIEW_LABELS.changes }] });
    expect(presentRemoveLabels(d.removeLabels, [...human, { name: REVIEW_LABELS.changes }]))
      .toEqual([REVIEW_LABELS.human, REVIEW_LABELS.changes]);
  });

  it('REFUSES on a PR with no review:human — it is not a backdoor accept for an ordinary parked PR', () => {
    const d = decideSetLabel({ to: 'clear-human', currentLabels: pending });
    expect(d.allowed).toBe(false);
    expect(d.addLabel).toBe('');
    expect(d.reason).toMatch(/no review:human/);
  });

  // The regression that would matter most: adding this target must not have made `accepted` clearable.
  it('did NOT loosen INVARIANT 2 — accepted is still refused on the very same gate-self PR', () => {
    expect(decideSetLabel({ to: 'accepted', currentLabels: human }).allowed).toBe(false);
  });

  // #1920 round-2 review — like `changes`/`rearm`, a `clear-human` clearance must not let a stale independent
  // validator sign-off (no SHA marker of its own) ride through the ceremony from an earlier, different head.
  it('also strips a stale redteam:accepted (unlike the plain `accepted` target — see its own comment)', () => {
    const d = decideSetLabel({ to: 'clear-human', currentLabels: [...human, { name: REVIEW_LABELS.redteamAccepted }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(REVIEW_LABELS.redteamAccepted);
  });

  // #x01u7az — LIVE BUG, PR #2578 (2026-09-24): advisory:accepted was stamped at 13:29:54Z while the PR was
  // still review:human, then review:human was cleared at 13:38:11Z via clear-human — but the advisory label was
  // left behind and rode through three more review rounds with review:human gone, i.e. with no PR left for it
  // to have meant anything about (`advisory:*` only ever describes a `review:human` PR — see
  // `we:scripts/lib/advisory-labels.mjs`'s own header). `clear-human` must drop it in the SAME write.
  it('also drops advisory:accepted when clearing a gate-self PR — an advisory only means something on review:human', () => {
    const d = decideSetLabel({
      to: 'clear-human',
      currentLabels: [...human, { name: ADVISORY_LABELS.ACCEPTED }],
    });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(ADVISORY_LABELS.ACCEPTED);
  });

  // #6595 LIVE BUG — the drain's review:human park re-added review:awaiting-advisory after the head landed; the human
  // accept swapped review:human -> review:accepted but left awaiting-advisory, which then blocked policy-clear forever.
  // The human ceremony is the final verdict, so it supersedes the pending advisory in the SAME write.
  it('clear-human drops review:awaiting-advisory in the same swap that adds review:accepted', () => {
    const d = decideSetLabel({ to: 'clear-human', currentLabels: [...human, { name: REVIEW_LABELS.awaitingAdvisory }] });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toContain(REVIEW_LABELS.awaitingAdvisory);
  });

  // R907: an OPERATOR restamp is explicit human intent, so it also drops a stale review:awaiting-advisory (same write).
  it('operator restamp on an accepted PR also removes review:awaiting-advisory', () => {
    const d = decideSetLabel({ to: 'restamp', operatorRestamp: true, currentLabels: [{ name: REVIEW_LABELS.accepted }, { name: REVIEW_LABELS.awaitingAdvisory }] });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).toEqual([REVIEW_LABELS.awaitingAdvisory]);
  });

  it('a non-operator restamp keeps review:awaiting-advisory as today', () => {
    const d = decideSetLabel({ to: 'restamp', currentLabels: [{ name: REVIEW_LABELS.accepted }, { name: REVIEW_LABELS.awaitingAdvisory }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toEqual([]);
  });

  it('operator restamp when review:awaiting-advisory is absent removes nothing (no-op)', () => {
    const d = decideSetLabel({ to: 'restamp', operatorRestamp: true, currentLabels: [{ name: REVIEW_LABELS.accepted }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toEqual([]);
  });

  it('the ordinary (non-human) accept keeps review:awaiting-advisory as today', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: [{ name: REVIEW_LABELS.pending }, { name: REVIEW_LABELS.awaitingAdvisory }] });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).not.toContain(REVIEW_LABELS.awaitingAdvisory);
  });

  it('the raced-park restore and re-assert writes drop review:awaiting-advisory too, only when present', async () => {
    const { restoreClearanceOverRacedPark } = await import('../review-set-label.mjs');
    const { buildClearedHumanMarker, buildReviewedShaMarker } = await import('../lib/review-escalation.mjs');
    const sha = 'c'.repeat(40);
    const comments = [{ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: `${buildReviewedShaMarker(sha)}\n${buildClearedHumanMarker('operator')}` }];
    for (const [labels, remove] of [
      [[REVIEW_LABELS.human, REVIEW_LABELS.awaitingAdvisory], [REVIEW_LABELS.human, REVIEW_LABELS.awaitingAdvisory]],
      [[REVIEW_LABELS.human], [REVIEW_LABELS.human]],
    ]) {
      const setLabels = vi.fn();
      restoreClearanceOverRacedPark({ provider: { setLabels }, repo: 'o/n', pr: 7, headSha: sha, comments, labels: labels.map((name) => ({ name })) });
      expect(setLabels).toHaveBeenCalledWith('o/n', 7, { add: REVIEW_LABELS.accepted, remove });
    }
  });

  it('also drops advisory:changes when clearing a gate-self PR (whichever advisory label is present)', () => {
    const d = decideSetLabel({
      to: 'clear-human',
      currentLabels: [...human, { name: ADVISORY_LABELS.CHANGES }],
    });
    expect(d.allowed).toBe(true);
    expect(d.removeLabels).toContain(ADVISORY_LABELS.CHANGES);
  });

});

// #2895 — the `clear-human` PRECONDITIONS, asserted behaviourally. Two separate things are pinned here and it
// matters that they are not confused:
//   • the `allowClearHuman` opt-in — an ACCIDENT guard. A caller that did not ask for the target gets a clean
//     refusal instead of stumbling into it. It is NOT a trust boundary: it is an ordinary parameter, so an
//     importer that wants it passes it, and #2895 accepted that when it deferred the unforgeable actor signal.
//   • the HONESTY TAX — `--actor` and `--reason` are mandatory, so a clearance nobody authorised takes a
//     fabricated name and a fabricated quote rather than a silent label add. This is the mitigation that
//     replaces the missing signal, so its refusals are load-bearing, not cosmetic.
// Both refuse through the `{"error":…}` JSON contract and BEFORE the first `gh` call, so no network, no mocking.
describe('runReviewLabelCli — the clear-human preconditions (#2895)', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => 'unused',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };

  /** Run the harness with stdout + process.exit captured. Returns the parsed JSON payload and the exit code. */
  function runCli(cfg) {
    const chunks = [];
    const realWrite = process.stdout.write.bind(process.stdout);
    const realExit = process.exit.bind(process);
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = null;
    let threw = null;
    // #3061 — collect through the injected emitter; the CLI drains through `fs.writeSync(1, …)`, which a
    // `process.stdout.write` patch cannot observe.
    try { runReviewLabelCli({ ...CFG, emit: (line) => { chunks.push(String(line)); }, ...cfg }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else threw = e; }
    finally { process.stdout.write = realWrite; process.exit = realExit; }
    if (threw) throw threw;
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }

  it('a caller that did not opt in REFUSES through the JSON contract, and reaches no gh call', () => {
    const { exitCode, payload } = runCli({ argv: ['1048', '--repo=o/n', '--to=clear-human', '--expect-head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'] });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/did not opt in/);
  });

  // m1 — a caller PINNING the target skipped the `!fixedTo &&`-guarded validation entirely in the first cut and
  // blew up with a TypeError after `gh pr view`. Every clear-human precondition is checked at the point of use.
  it('a caller PINNING fixedTo:clear-human refuses too — not a TypeError, and not after a gh mutation', () => {
    const { exitCode, payload } = runCli({ argv: ['1048', '--repo=o/n', `--expect-head=${'a'.repeat(40)}`], fixedTo: 'clear-human' });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/did not opt in/);
  });

  // THE HONESTY TAX, refusal 1 of 2. The default actor must NOT satisfy it: the record has to name whoever
  // asked, and 'loop-console operator' names nobody.
  it('REFUSES an opted-in clear-human with no --actor — the default actor is not an answer', () => {
    const { exitCode, payload } = runCli({
      argv: ['1048', '--repo=o/n', '--to=clear-human', '--expect-head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '--reason=operator said accept 1048'],
      allowClearHuman: true,
    });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/requires an explicit --actor/);
  });

  // THE HONESTY TAX, refusal 2 of 2. A blank/whitespace reason is the same as none — otherwise `--reason=` is a
  // one-character way to satisfy the thing whose whole purpose is that it has to be written out.
  it('REFUSES an opted-in clear-human with no stated reason, including a whitespace-only one', () => {
    for (const reasonArg of [[], ['--reason='], ['--reason=   ']]) {
      const { exitCode, payload } = runCli({
        argv: ['1048', '--repo=o/n', '--to=clear-human', '--expect-head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '--actor=Nicolas Gilbert', ...reasonArg],
        allowClearHuman: true,
      });
      expect(exitCode).not.toBe(0);
      expect(payload.error).toMatch(/requires --reason/);
    }
  });

  it('the ordinary targets are unaffected — the opt-in gates clear-human only', () => {
    const { payload } = runCli({ argv: ['1048', '--repo=o/n', '--to=nonsense'] });
    expect(payload.error).toMatch(/invalid --to — expected 'accepted' or 'changes'/);
  });
});

describe('presentRemoveLabels — intersect the decision removals with the labels actually present', () => {
  it('a removeLabel NOT in currentLabels is not passed through (never handed to gh)', () => {
    // changes wants to drop [pending, accepted, ready-to-merge], but this PR carries only pending +
    // ready-to-merge → accepted must not survive; #2832: the go-ahead IS carried, so it is stripped.
    const d = decideSetLabel({ to: 'changes', currentLabels: pending });
    const removals = presentRemoveLabels(d.removeLabels, pending);
    expect(removals).toEqual([REVIEW_LABELS.pending, READY_TO_MERGE_LABEL]);
    expect(removals).not.toContain(REVIEW_LABELS.accepted);
  });

  it('keeps only present labels when both are carried', () => {
    const carries = [{ name: REVIEW_LABELS.pending }, { name: REVIEW_LABELS.accepted }];
    const d = decideSetLabel({ to: 'changes', currentLabels: carries });
    expect(presentRemoveLabels(d.removeLabels, carries)).toEqual([REVIEW_LABELS.pending, REVIEW_LABELS.accepted]);
  });

  it('never intersects review:human into the removals on a bounce', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: human });
    expect(presentRemoveLabels(d.removeLabels, human)).not.toContain(REVIEW_LABELS.human);
  });
});

describe('#2832 — decideSetLabel keeps ready-to-merge self-consistent with the review-hold family', () => {
  const readyPending = [{ name: REVIEW_LABELS.pending }, { name: READY_TO_MERGE_LABEL }];
  const readyAccepted = [{ name: 'review:pending' }, { name: READY_TO_MERGE_LABEL }];
  const readyChanges = [{ name: REVIEW_LABELS.changes }, { name: READY_TO_MERGE_LABEL }];

  it('changes (a hold) atomically strips ready-to-merge alongside the review labels', () => {
    const d = decideSetLabel({ to: 'changes', currentLabels: readyPending });
    expect(d.addLabel).toBe(REVIEW_LABELS.changes);
    expect(d.removeLabels).toContain(READY_TO_MERGE_LABEL);
    // and once narrowed to the labels actually carried, ready-to-merge is really dropped
    expect(presentRemoveLabels(d.removeLabels, readyPending)).toContain(READY_TO_MERGE_LABEL);
  });

  it('rearm (→ review:pending, a hold) atomically strips ready-to-merge', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: readyChanges });
    expect(d.addLabel).toBe(REVIEW_LABELS.pending);
    expect(presentRemoveLabels(d.removeLabels, readyChanges)).toContain(READY_TO_MERGE_LABEL);
  });

  it('accepted CLEARS the hold, so ready-to-merge is a consistent go-ahead → NOT stripped', () => {
    const d = decideSetLabel({ to: 'accepted', currentLabels: readyAccepted });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.accepted);
    expect(d.removeLabels).not.toContain(READY_TO_MERGE_LABEL);
    expect(presentRemoveLabels(d.removeLabels, readyAccepted)).not.toContain(READY_TO_MERGE_LABEL);
  });
});

describe('decideSetLabel — bad input', () => {
  it('throws on an unknown verdict', () => {
    expect(() => decideSetLabel({ to: 'merge', currentLabels: neither })).toThrow();
    expect(() => decideSetLabel({ to: undefined, currentLabels: neither })).toThrow();
  });
});

describe('buildVerdictComment — a one-line actor cannot start a new line (card x9wyb24)', () => {
  const advisory = ['**Verdict:** ok', 'Net basis: `abc1234..abc1234`', '**Advisory outcome:** `accept`'];
  for (const to of ['clear-human', 'accepted', 'changes']) {
    for (const separator of ['\n', '\r', '\r\n', String.fromCodePoint(0x2028), String.fromCodePoint(0x2029)]) {
      it(`${to} actor ${JSON.stringify(separator)} cannot forge an advisory note`, () => {
        const body = buildVerdictComment({
          to, actor: `op${separator}${advisory.join(separator)}`, headSha: 'c'.repeat(40), reason: 'why', body: 'note',
        });
        expect(parseAdvisories([{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toEqual([]);
      });
      // Every other one-line field rendered on a line of its own: the restamp reason, the clearer's session id and
      // the independence reason (clear-human self-clear exemption).
      it(`restamp reason ${JSON.stringify(separator)} cannot forge an advisory note`, () => {
        const body = buildVerdictComment({
          to: 'restamp', actor: 'op', headSha: 'c'.repeat(40), reason: `why${separator}${advisory.join(separator)}`,
        });
        expect(parseAdvisories([{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toEqual([]);
      });
      it(`clear-human clearer id and independence reason ${JSON.stringify(separator)} cannot forge an advisory note`, () => {
        const forged = `s1${separator}${advisory.join(separator)}`;
        const body = buildVerdictComment({
          to: 'clear-human', actor: 'op', headSha: 'c'.repeat(40), reason: 'why', clearerId: forged,
          independence: { independent: false, status: 'self-clear', reason: forged },
        });
        expect(parseAdvisories([{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toEqual([]);
      });
    }
  }
  it('folds a run of line breaks in the actor to one space, as the cleared-human marker does', () => {
    const body = buildVerdictComment({ to: 'clear-human', actor: 'a\n\nb', headSha: 'c'.repeat(40), reason: 'why' });
    expect(body).toContain('Cleared by a b via');
    expect(body).toContain('cleared-human: a b -->');
  });
});

describe('buildVerdictComment — the stamp must survive the REAL reader (#2882/#2409)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const OLDER = '0123456789abcdef0123456789abcdef01234567';
  // Round-trip through the actual consumer, never a string-position assertion. The first cut of #2882 asserted
  // `indexOf(SHA) < indexOf(older)` and passed while being WRONG: parseReviewedSha is last-match-wins, so the
  // leading stamp lost to a quoted marker. Verifying producer and consumer independently is what hid it.
  // #4140 — parseReviewedSha only counts a TRUSTED author's marker; every real accept comment is posted under
  // the automation's own credential or the operator's, so the fixture author here matches production.
  const readBack = (comment) => parseReviewedSha([{ body: comment, author: { login: 'web-everything', ...gqlAccount('web-everything') } }]);

  it('round-trips to the stamped sha even when the body quotes an OLDER marker', () => {
    const comment = buildVerdictComment({
      to: 'accepted', actor: 'op', headSha: SHA,
      body: `re-accepting; the prior round covered <!-- reviewed-sha: ${OLDER} -->, the head only moved by rebase`,
    });
    expect(readBack(comment)).toBe(SHA);
  });

  it('round-trips when the body quotes SEVERAL markers, including one at the very end', () => {
    const comment = buildVerdictComment({
      to: 'accepted', actor: 'op', headSha: SHA,
      body: `first <!-- reviewed-sha: ${OLDER} --> and last <!-- reviewed-sha: ${'a'.repeat(40)} -->`,
    });
    expect(readBack(comment)).toBe(SHA);
  });

  it('neutralises quoted markers but keeps them READABLE — the write-up still says what it meant', () => {
    const out = neutralizeCommentMarkers(`prior round: <!-- reviewed-sha: ${OLDER} -->`);
    expect(out).toContain(OLDER);
    expect(out).toContain('reviewed-sha');
    expect(out).not.toContain('<!--');
  });

  it('reads back nothing on a changes verdict, even with a quoted marker in the body', () => {
    const comment = buildVerdictComment({
      to: 'changes', actor: 'op', headSha: SHA, body: `see <!-- reviewed-sha: ${OLDER} -->`,
    });
    expect(readBack(comment)).toBe(null);
    expect(comment).toContain('🔁 review — changes requested');
  });

  it('stamps nothing (never a garbage marker) when the head SHA is unavailable', () => {
    expect(readBack(buildVerdictComment({ to: 'accepted', actor: 'op', headSha: '' }))).toBe(null);
    expect(readBack(buildVerdictComment({ to: 'accepted', actor: 'op', headSha: 'not-a-sha' }))).toBe(null);
  });

  it('includes the caller body, and stays the one-liner when none is passed', () => {
    const withBody = buildVerdictComment({ to: 'accepted', actor: 'op', headSha: SHA, body: '## Findings\n1 major' });
    expect(withBody).toContain('## Findings');
    expect(readBack(withBody)).toBe(SHA);
    const bare = buildVerdictComment({ to: 'accepted', actor: 'op', headSha: SHA });
    // #2898 — with no `channel` the sentence names the ACTOR and no surface at all. It used to name the
    // Plateau Loop review console unconditionally; see the attribution suite below.
    expect(bare).toContain('Recorded by op.');
    expect(readBack(bare)).toBe(SHA);
  });

  // #x9xqexm — the CONTRIBUTION stamp. Without it the drain has only the base-dependent `reviewed-diff` digest,
  // which changes whenever `main` moves a context line or a hunk offset under the lane — so the drain's own
  // rebase-drop pass revokes the clearance within minutes (observed on PR #1100, 3m07s after `--to=clear-human`).
  describe('the contribution stamp (#x9xqexm)', () => {
    const DIFF = ['diff --git a/f.mjs b/f.mjs', 'index 111..222 100644', '@@ -1,2 +1,2 @@', ' ctx', '-a', '+b'].join('\n');

    it('BOTH acceptance targets stamp sha + diff + contribution, all three round-tripping', () => {
      for (const to of ['accepted', 'clear-human']) {
        const c = buildVerdictComment({ to, actor: 'op', headSha: SHA, reason: 'r', reviewedDiff: DIFF });
        expect(parseReviewedSha([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(SHA);
        expect(parseReviewedDiff([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(normalizeDiffFingerprint(DIFF));
        expect(parseReviewedContribution([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(normalizeContributionFingerprint(DIFF));
      }
    });

    it('the two digests are DISTINCT values — a contribution stamp is not a re-spelling of the diff stamp', () => {
      expect(normalizeContributionFingerprint(DIFF)).not.toBe(normalizeDiffFingerprint(DIFF));
    });

    it('a `changes` verdict stamps neither, and an unreadable diff stamps no contribution marker', () => {
      const bounce = buildVerdictComment({ to: 'changes', actor: 'op', headSha: SHA, reviewedDiff: DIFF });
      expect(parseReviewedContribution([{ body: bounce, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(null);
      // The fail-soft path: `computeNetDiffText` missed, so `reviewedDiff` is '' — the sha still stamps and the
      // gate falls back to SHA identity, which is the STRICTER behaviour.
      const noDiff = buildVerdictComment({ to: 'clear-human', actor: 'op', headSha: SHA, reason: 'r' });
      expect(parseReviewedSha([{ body: noDiff, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(SHA);
      expect(parseReviewedContribution([{ body: noDiff, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(null);
    });

    it('the size pre-flight counts the markers it now posts — never an under-count (#1056 M2 class)', () => {
      const body = 'y'.repeat(1000);
      const actual = buildVerdictComment({
        to: 'clear-human', actor: 'op', headSha: SHA, body, reason: 'r', reviewedDiff: DIFF,
      }).length;
      expect(projectVerdictCommentLength({ body, actor: 'op', reason: 'r' })).toBeGreaterThanOrEqual(actual);
    });
  });
});

// PR #1056 review, M2 — ENUM TOTALITY over the label-swap target set. The `GH_COMMENT_MAX` pre-flight exists to
// guarantee the durable comment can actually POST before the label swap is applied, because the failure mode is
// the worst one this module has: label applied, comment rejected, PR left `review:accepted` with NO
// `reviewed-sha` marker — and `acceptanceCoversHead` fails OPEN on a missing marker, silently disarming the
// staleness gate. The first cut projected `to: 'accepted'` only, so a `clear-human` comment (a longer heading
// plus its attribution) was under-counted and a body just under the cap walked straight into that state. This
// asserts the projection is an UPPER BOUND over EVERY target AND over the other unbounded argv inputs (`actor`,
// `reason`), so neither a new target nor a long free-text field can re-open the hole.
describe('projectVerdictCommentLength — total over REVIEW_LABEL_TARGETS (#1056 M2)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const ACTOR = 'Nicolas Gilbert';
  const REASON = 'operator in-session: "accept 1048"';

  it('has at least one target it must cover, and covers the whole declared set', () => {
    expect(REVIEW_LABEL_TARGETS.length).toBeGreaterThan(0);
    expect(REVIEW_LABEL_TARGETS).toContain('clear-human');
  });

  for (const to of REVIEW_LABEL_TARGETS) {
    it(`projected >= actual for to='${to}' — the pre-flight can never under-count it`, () => {
      for (const body of ['', 'x', '## Findings\n\nsomething\n', 'y'.repeat(60000)]) {
        const actual = buildVerdictComment({ to, actor: ACTOR, headSha: SHA, body, reason: REASON }).length;
        expect(projectVerdictCommentLength({ body, actor: ACTOR, reason: REASON }))
          .toBeGreaterThanOrEqual(actual);
      }
    });
  }

  // The concrete regression: a body sized so `accepted` fits under the cap but `clear-human` does not. Under the
  // first cut this passed the pre-flight; it must now be rejected.
  it('rejects the band where accepted fits but clear-human does not — the exact M2 window', () => {
    const at = (to, n) => buildVerdictComment({
      to, actor: ACTOR, headSha: 'f'.repeat(40), body: 'y'.repeat(n), reason: REASON,
    });
    // Solve for the body that renders to exactly the cap as `accepted` (the chrome is a fixed additive amount,
    // so one correction step lands it exactly — asserted below rather than assumed).
    const guess = GH_COMMENT_MAX - at('accepted', 0).length;
    const n = guess - (at('accepted', guess).length - GH_COMMENT_MAX);
    expect(at('accepted', n).length).toBe(GH_COMMENT_MAX);
    expect(at('clear-human', n).length).toBeGreaterThan(GH_COMMENT_MAX);
    expect(projectVerdictCommentLength({ body: 'y'.repeat(n), actor: ACTOR, reason: REASON }))
      .toBeGreaterThan(GH_COMMENT_MAX);
  });

  // The second dimension the first cut missed: `--actor` and `--reason` are argv, so they are unbounded too. A
  // fixed-width placeholder in the projection would under-count exactly the same way the fixed target did.
  it('covers a long actor and a long reason — both are unbounded argv, not fixed-width chrome', () => {
    const body = 'y'.repeat(1000);
    const actor = 'a'.repeat(4000);
    const reason = 'r'.repeat(8000);
    const actual = buildVerdictComment({ to: 'clear-human', actor, headSha: SHA, body, reason }).length;
    expect(projectVerdictCommentLength({ body, actor, reason })).toBeGreaterThanOrEqual(actual);
    // and the short-input projection would have MISSED it — that is the whole point of passing them through.
    expect(projectVerdictCommentLength({ body })).toBeLessThan(actual);
  });
});

// #2898 — THE CHANNEL. The record used to assert the Plateau Loop review console for every caller. It was
// caught in the wild on PR #1146, whose comment credited the console in one sentence and the declared
// `review-pr` operation in another, three lines apart. The DoD is exactly these three properties.
describe('buildVerdictComment — the attribution states the surface it came through (#2898)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const render = (o) => buildVerdictComment({ to: 'accepted', actor: 'op', headSha: SHA, ...o });

  it('renders the channel it is GIVEN, and a different caller renders a different one', () => {
    const viaOperation = render({ channel: 'the declared `review-pr` operation (#3035)' });
    const viaConsole = render({ channel: 'the Plateau Loop review console' });
    expect(viaOperation).toContain('Recorded by op via the declared `review-pr` operation (#3035).');
    expect(viaConsole).toContain('Recorded by op via the Plateau Loop review console.');
    // THE POINT OF THE ITEM: a fourth caller cannot silently inherit a third's identity.
    expect(viaOperation).not.toContain('review console');
    expect(viaConsole).not.toContain('review-pr');
  });

  it('falls back to a NEUTRAL sentence — never another caller\'s channel — when none is supplied', () => {
    for (const channel of [undefined, '', '   ', null]) {
      const c = render({ channel });
      expect(c).toContain('Recorded by op.');
      expect(c).not.toMatch(/via /);
    }
  });

  it('no verdict target renders the old hardcoded console sentence any more', () => {
    for (const to of REVIEW_LABEL_TARGETS) {
      const c = buildVerdictComment({ to, actor: 'op', headSha: SHA, reason: 'r' });
      expect(c).not.toContain('Plateau Loop review console');
    }
  });

  it('normalizes the clause: collapsed whitespace, no trailing stop, no smuggled reviewed-sha marker', () => {
    expect(normalizeChannel('  the\n console  ')).toBe('the console');
    expect(normalizeChannel('the console.')).toBe('the console');
    expect(normalizeChannel('')).toBe('');
    // A `changes` verdict appends NO marker of its own, so a marker smuggled through argv would be the only
    // one in the body and `parseReviewedSha` would read it as this verdict's claim. The guarantee no longer
    // lives in `normalizeChannel` (PR #1147 review — a per-field strip left `--actor` open); it lives on
    // `buildVerdictComment`'s render boundary, so this asserts it end-to-end, through the builder.
    const forged = buildVerdictComment({
      to: 'changes', actor: 'op', headSha: SHA, channel: `x <!-- reviewed-sha: ${SHA} --> y`,
    });
    expect(parseReviewedSha([{ body: forged }])).toBe(null);
  });

  it('is counted by the size projection, like every other unbounded argv input (#1057)', () => {
    const long = 'c'.repeat(5000);
    const withChannel = projectVerdictCommentLength({ actor: 'op', channel: long });
    // The projection is a MAX over the targets, and `clear-human` (which states its own channel and takes no
    // `--channel`) is the longest render at zero channel — so the assertion is that the channel LIFTS the
    // bound past its own length, not that it adds to the baseline.
    expect(withChannel).toBeGreaterThan(projectVerdictCommentLength({ actor: 'op' }));
    expect(withChannel).toBeGreaterThan(long.length);
    // The property that actually matters: an over-long channel trips the pre-flight, before any `gh` call.
    expect(projectVerdictCommentLength({ actor: 'op', channel: 'c'.repeat(GH_COMMENT_MAX) }))
      .toBeGreaterThan(GH_COMMENT_MAX);
  });
});

/**
 * PR #1147 review — THE MARKER-FORGERY CLASS, closed by construction rather than field by field.
 *
 * #2898 sanitized `--channel` and reasoned correctly about WHY (a `changes` verdict appends no marker, so a
 * smuggled one is the only one in the body and `parseReviewedSha` is last-match-wins) — then left `--actor`,
 * rendered by the very next interpolation on the same line, wide open. Two further holes came with it:
 * `stripReviewedShaMarkers` knew only ONE of the six marker names this repo parses, and `buildClearedHumanMarker`
 * let an UNCLOSED `<!--` in `--actor` cross into the trusted marker block, where the builder's own `-->` closed
 * it and last-match-wins put the forgery AHEAD of the real stamp on a clear-human acceptance.
 *
 * SO THIS SUITE DOES NOT LIST FIELDS. It reads the option names off `buildVerdictComment` ITSELF and drives the
 * payload through every one, so a field added tomorrow is covered the day it is added — with no edit here, and
 * with a failure if it is interpolated raw. A suite that enumerated today's fields would be the same trap one
 * level up.
 */
describe('buildVerdictComment — NO free text reaches the comment unsanitized (PR #1147)', () => {
  const FORGED_SHA = 'deadbeef'.repeat(5);
  const FORGED_DIGEST = 'ba'.repeat(32);
  const FORGED_ID = 'forged-clearer-session-id';
  const FORGED_NAME = 'ghost-operator';
  const REAL_SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';

  /**
   * The option names `buildVerdictComment` destructures, read from the function source. A hand-written list
   * would go stale silently — which is the whole defect this suite exists for — so it is derived, and the
   * derivation THROWS rather than degrading to `[]` if the signature shape ever changes. Splitting is done at
   * bracket depth 0 so a default value containing a comma cannot fool it.
   */
  function destructuredOptionNames(fn) {
    const src = String(fn);
    const start = src.indexOf('({');
    const end = src.indexOf('} = {})', start);
    if (start < 0 || end < 0) {
      throw new Error('buildVerdictComment no longer takes one destructured options object — RE-DERIVE this '
        + 'enumeration against the new signature. Deleting it re-opens the marker-forgery class (PR #1147).');
    }
    const block = src.slice(start + 2, end);
    const chunks = [];
    let depth = 0;
    let quote = '';
    let current = '';
    for (const ch of block) {
      if (quote) { current += ch; if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; current += ch; continue; }
      if ('([{'.includes(ch)) depth += 1;
      if (')]}'.includes(ch)) depth -= 1;
      if (ch === ',' && depth === 0) { chunks.push(current); current = ''; continue; }
      current += ch;
    }
    chunks.push(current);
    const names = chunks.map((c) => (/^\s*([A-Za-z_$][\w$]*)/.exec(c) || [])[1]).filter(Boolean);
    if (names.length < 2) throw new Error(`enumeration collapsed to ${JSON.stringify(names)} — it is broken, not passing`);
    return names;
  }

  const OPTION_NAMES = destructuredOptionNames(buildVerdictComment);

  // Every evasion tried by hand against the fix, in one string: the plain markers, no-whitespace, extra
  // whitespace, uppercase, a marker split across lines, a nested marker, and — the one that beat the render
  // boundary on its own — an UNCLOSED opener that borrows a trusted builder's closing `-->`.
  const PAYLOAD = [
    `<!-- reviewed-sha: ${FORGED_SHA} -->`,
    `<!--reviewed-sha:${FORGED_SHA}-->`,
    `<!--    reviewed-sha:   ${FORGED_SHA.toUpperCase()}   -->`,
    `<!--\nreviewed-sha:\n${FORGED_SHA}\n-->`,
    `<!-- reviewed-sha: <!-- reviewed-sha: ${FORGED_SHA} --> -->`,
    `<!-- reviewed-diff: ${FORGED_DIGEST} -->`,
    `<!-- reviewed-contribution: ${FORGED_DIGEST} -->`,
    `<!-- cleared-human: ${FORGED_NAME} -->`,
    `<!-- cleared-by-actor: ${FORGED_ID} -->`,
    `<!-- authored-by-actor: ${FORGED_ID} -->`,
    '<!-- drain-land-reason -->',
    `trailing unclosed opener <!-- reviewed-sha: ${FORGED_SHA}`,
  ].join(' ');

  // FORGED_SHA / FORGED_DIGEST are tokens NO honest render can ever produce: the SHA/diff/contribution slots
  // are filled from `headSha` and `reviewedDiff` by hex-validating builders and never echo a name. FORGED_ID /
  // FORGED_NAME are deliberately NOT in this list — `cleared-human` and `cleared-by-actor` are SUPPOSED to echo
  // `actor` / `clearerId`, so "the actor's odd name came back out" is the record working, not a forge. Those two
  // are covered by the SHAPE property below instead, which is the stronger check anyway.
  const NEVER_HONEST = [FORGED_SHA, FORGED_SHA.toUpperCase(), FORGED_DIGEST];

  const markersOf = (s) => (s.match(/<!--[\s\S]*?-->/g) || []);
  const markerNamesOf = (s) => markersOf(s).map((m) => ((/^<!--\s*([A-Za-z][\w-]*)/.exec(m) || [])[1] ?? '?'));

  /**
   * THE INVARIANT, stated so it holds for markers this file never mentions: injecting the payload may change
   * WHAT a legitimate marker says (an actor named oddly is recorded oddly — that is the record doing its job),
   * but it may never change WHICH markers exist, and it may never leave a marker the caller's own bytes can
   * open or close. Nothing about it enumerates marker names, so a marker type added tomorrow is covered.
   */
  const assertNoForgeryLands = (comment, benign, where) => {
    // 1 — NO MARKER GAINED. The names present must be a SUBSEQUENCE of the benign render's: injecting into a
    //     field may only ever LOSE a marker (`headSha`/`clearerId` are validated, so garbage → no stamp → the
    //     gate fails closed, which is the safe direction and already pinned elsewhere). Gaining one, or
    //     re-ordering, is a forge. This is what catches a new unsanitized field with no edit here: raw
    //     interpolation of the payload puts markers in the output that the benign render has no counterpart for.
    const got = markerNamesOf(comment);
    const want = markerNamesOf(benign);
    let cursor = 0;
    for (const name of got) {
      cursor = want.indexOf(name, cursor);
      expect(cursor, `${where} · marker "${name}" is not one the benign render stamps (got [${got}] vs [${want}])`)
        .toBeGreaterThanOrEqual(0);
      cursor += 1;
    }
    // 2 — WELL FORMED, NOT NESTED. No `<` or `>` may survive INSIDE a marker: a nested `<!--` re-opens, and a
    //     stray `>` closes early. This is the property `buildClearedHumanMarker` broke.
    for (const raw of markersOf(comment)) expect(raw, `${where} · marker shape`).toMatch(/^<!--[^<>]*-->$/);
    // 3 — NO DANGLING OPENER. An unclosed `<!--` in free text borrows the NEXT marker's `-->`; that is exactly
    //     how `--actor` reached past the render boundary before the fix.
    expect((comment.match(/<!--/g) || []).length, `${where} · openers`).toBe(markersOf(comment).length);
    // 4 — THE ESCALATION ITSELF. The three CONTENT-fingerprint parsers gate the drain, and none of them ever
    //     echoes a caller-supplied name, so a forged token surfacing there is unambiguously a forge. The
    //     IDENTITY parsers (`cleared-human` / `cleared-by-actor` / `authored-by-actor`) are excluded on purpose:
    //     they are SUPPOSED to return the actor the caller named, so "the odd name came back out" is the record
    //     working. Their integrity is what checks 1–3 assert, which is the stronger statement anyway — the
    //     bytes can be odd, but they can never BE or OPEN a marker.
    //     #4140 — read AS the automation's own login (what `buildVerdictComment`'s output is actually posted
    //     under): the content parsers are trusted-author gated, so an author-less read would short-circuit to
    //     `null` and this check would silently stop exercising the real parse at all.
    const asPosted = [{ body: comment, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
    const read = {
      reviewedSha: parseReviewedSha(asPosted),
      reviewedDiff: parseReviewedDiff(asPosted),
      reviewedContribution: parseReviewedContribution(asPosted),
    };
    for (const [parser, value] of Object.entries(read)) {
      for (const forged of NEVER_HONEST) {
        expect(`${where} · ${parser} · ${String(value ?? '')}`).not.toContain(forged);
      }
    }
    // 5 — the identity parsers are still READ, so a crash or a runaway scan would surface here rather than
    //     going unexercised; their VALUES are judged by the clearance test below.
    parseClearerActorId([{ body: comment }]);
    parseAuthorActorId(comment);
    readAuthorActorStamps(comment);
    return read;
  };

  it('enumerates the builder\'s own option names rather than a hand-written list', () => {
    // A sanity floor only: the ASSERTION is that the derivation works, not that these are all there are. A new
    // field lands in `OPTION_NAMES` automatically and is driven by the suite below with no edit here.
    expect(OPTION_NAMES).toEqual(expect.arrayContaining(['to', 'actor', 'headSha', 'body', 'reason', 'channel']));
    expect(destructuredOptionNames(buildVerdictComment).length).toBe(OPTION_NAMES.length);
  });

  // #4140 review round 1 — the helper above is only protection if its check 4 actually READS something. Pin
  // that the benign accept render parses to real values through it, so a future gate change that makes the
  // helper's read short-circuit to `null` (as an author-less read did) reddens here instead of passing vacuously.
  it('#4140 — assertNoForgeryLands reads REAL values through the gated parsers (never a vacuous null)', () => {
    const benign = buildVerdictComment(baseArgs('accepted'));
    const read = assertNoForgeryLands(benign, benign, 'benign accepted');
    expect(read.reviewedSha).toBe(REAL_SHA);
    expect(read.reviewedDiff).toMatch(/^[0-9a-f]{64}$/);
    expect(read.reviewedContribution).toMatch(/^[0-9a-f]{64}$/);
  });

  // A realistic baseline, so every verdict renders its FULL shape (all trusted markers present) and the payload
  // has real markers to try to outrank rather than an empty field to be the only marker in.
  const baseArgs = (to) => ({
    to, actor: 'op', headSha: REAL_SHA, reason: 'a reason', reviewedDiff: 'diff --git a/x b/x\n+one\n',
    clearerId: 'real-clearer', channel: 'the console',
  });

  it.each(REVIEW_LABEL_TARGETS)('no single option forges a marker on a `%s` verdict', (to) => {
    const benign = buildVerdictComment(baseArgs(to));
    for (const name of OPTION_NAMES) {
      if (name === 'to') continue; // the verdict target is a closed vocabulary, iterated by the `each` above
      const args = { ...baseArgs(to), [name]: PAYLOAD };
      assertNoForgeryLands(buildVerdictComment(args), benign, `to=${to} field=${name}`);
    }
  });

  it.each(REVIEW_LABEL_TARGETS)('no COMBINATION of options forges a marker on a `%s` verdict', (to) => {
    const args = { ...baseArgs(to) };
    for (const name of OPTION_NAMES) if (name !== 'to') args[name] = PAYLOAD;
    args.headSha = REAL_SHA; // keep the real stamp present, so the payload has something to try to outrank
    args.reviewedDiff = 'diff --git a/x b/x\n+one\n';
    args.independence = { independent: false, status: 'unknown-author', reason: PAYLOAD };
    const benign = buildVerdictComment({
      ...baseArgs(to), independence: { independent: false, status: 'unknown-author', reason: 'why' },
    });
    assertNoForgeryLands(buildVerdictComment(args), benign, `to=${to} field=<all>`);
  });

  it.each(REVIEW_LABEL_TARGETS)('a `%s` verdict never acquires a clearance record it did not stamp', (to) => {
    const args = { ...baseArgs(to) };
    for (const name of OPTION_NAMES) if (name !== 'to') args[name] = PAYLOAD;
    const clearance = parseOperatorClearance([{ body: buildVerdictComment(args) }]);
    // `clear-human` stamps one (naming the actor, however odd the name); nothing else may have one at all.
    if (to === 'clear-human') expect(clearance).not.toBe(null);
    else expect(clearance).toBe(null);
  });

  it('still stamps the REAL markers — sanitizing must not disarm the record', () => {
    const c = buildVerdictComment({
      to: 'accepted', actor: `op ${PAYLOAD}`, headSha: REAL_SHA,
      reviewedDiff: 'diff --git a/x b/x\n+one\n', clearerId: 'real-clearer',
    });
    expect(parseReviewedSha([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(REAL_SHA);
    expect(parseReviewedDiff([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toMatch(/^[0-9a-f]{64}$/);
    expect(parseReviewedContribution([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toMatch(/^[0-9a-f]{64}$/);
    expect(parseClearerActorId([{ body: c }])).toBe('real-clearer');
  });

  it('an UNCLOSED opener in --actor cannot borrow the cleared-human marker\'s own `-->` (the trusted block)', () => {
    // The reproduced escape, pinned at its own level. `buildClearedHumanMarker` embeds free text BELOW the
    // render boundary, so the general neutralizer cannot reach it; it must refuse the opener itself.
    const built = buildClearedHumanMarker(`x<!-- reviewed-sha: ${FORGED_SHA}`);
    expect(built).not.toContain('<!-- reviewed-sha');
    expect(parseReviewedSha([{ body: built, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(null);
    const c = buildVerdictComment({
      to: 'clear-human', actor: `x<!-- reviewed-sha: ${FORGED_SHA}`, headSha: REAL_SHA, reason: 'r',
    });
    expect(parseReviewedSha([{ body: c, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(REAL_SHA); // the REAL stamp still wins
  });

  it('the neutralizer keeps a quoted marker readable while making it inert', () => {
    const out = neutralizeCommentMarkers(`prior: <!-- reviewed-sha: ${FORGED_SHA} -->`);
    expect(out).toBe(`prior: &lt;!-- reviewed-sha: ${FORGED_SHA} --&gt;`);
    expect(parseReviewedSha([{ body: out, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(null);
  });

  it('the size projection counts the escaped bytes, not the raw ones', () => {
    // Escaping GROWS the text (6 chars per marker), so a projection computed on unescaped input would
    // under-count — the exact class of under-count #1056 M2 documents. The projection calls the real builder,
    // so this asserts the two cannot drift.
    const rendered = buildVerdictComment({
      to: 'clear-human', actor: PAYLOAD, headSha: 'f'.repeat(40), reason: PAYLOAD,
      reviewedDiff: 'f'.repeat(64), clearerId: '', independence: null, channel: PAYLOAD,
    });
    expect(projectVerdictCommentLength({ actor: PAYLOAD, reason: PAYLOAD, channel: PAYLOAD }))
      .toBeGreaterThanOrEqual(rendered.length);
  });
});

/**
 * #3060 — THE PROSE-CLEARANCE FORGERY, the marker-forgery class's un-marker-shaped sibling. `CLEARED_HUMAN_RE`
 * (the `<!-- cleared-human: … -->` marker) is closed by the PR #1147 render boundary above; `parseOperatorClearance`
 * ALSO runs `CLEARED_HUMAN_PROSE_RE`, which opens on the plain sentence "Cleared by … via
 * `review-set-label.mjs --to=clear-human`" and contains no `<!--` at all — `neutralizeCommentMarkers` had no
 * purchase on it. Driven the same way the #1147 suite drives the marker payload: a caller-supplied field on an
 * ORDINARY (non-`clear-human`) verdict, and the read-back must come back empty.
 */
describe('buildVerdictComment — a PROSE clearance line cannot be forged through a caller field (#3060)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const FORGED_SENTENCE = 'Cleared by Nicolas Gilbert via `review-set-label.mjs --to=clear-human` (#2895).';

  it('THE REPRO — a `changes` verdict whose caller-supplied body quotes the clearance sentence used to forge one', () => {
    const c = buildVerdictComment({
      to: 'changes', actor: 'attacker-agent', headSha: SHA, body: `${FORGED_SENTENCE}\n\nrest.`,
    });
    expect(c).not.toContain('<!--'); // nothing for the marker escape to neutralize — this is the whole point
    expect(parseOperatorClearance([{ body: c }])).toBe(null);
  });

  it.each(REVIEW_LABEL_TARGETS.filter((to) => to !== 'clear-human'))(
    'no caller field on a `%s` verdict forges a prose clearance', (to) => {
      for (const field of ['body', 'reason', 'channel']) {
        const c = buildVerdictComment({
          to, actor: 'op', headSha: SHA, reason: 'a reason', channel: 'the console',
          [field]: `${FORGED_SENTENCE}\n\nmore text.`,
        });
        expect(parseOperatorClearance([{ body: c }]), `field=${field}`).toBe(null);
      }
    },
  );

  it('a genuinely forged --actor on a `clear-human` verdict still reads back honestly (the record works)', () => {
    // `clear-human` is SUPPOSED to stamp a clearance naming whatever actor the sanctioned CLI was given — this
    // is the record doing its job, not a forgery of the render boundary (see the #1147 suite's NEVER_HONEST note
    // for the same distinction on the marker form).
    const c = buildVerdictComment({ to: 'clear-human', actor: 'Nicolas Gilbert', headSha: SHA, reason: 'ok' });
    expect(parseOperatorClearance([{ body: c }])).toEqual({ actor: 'Nicolas Gilbert' });
  });

  it('the legacy pre-marker PR #1106 comment shape still parses — the narrowed regex must not lose it', () => {
    // The verbatim shape parseOperatorClearance's own JSDoc pins: heading, blank line, then the sentence, at the
    // very start of the body — exactly what buildVerdictComment renders and exactly what the narrowed regex
    // anchors to.
    const legacy = {
      body: '✅ review — `review:human` cleared via the sanctioned path\n\n'
        + 'Cleared by Nicolas Gilbert via `review-set-label.mjs --to=clear-human` (#2895).\n\n'
        + '> Operator approved in session 2026-08-08: \'approved\'\n\n'
        + '<!-- reviewed-sha: 53b379543095120ecc20e926dafa68df195d677d -->',
    };
    expect(parseOperatorClearance([legacy])).toEqual({ actor: 'Nicolas Gilbert' });
  });
});

// #2895 — the honesty tax in the durable record itself. The comment is the only thing a future reader sees, so
// it must state what it proves and refuse to imply more. These are prose assertions on purpose: this is the
// exact class of over-claim that dogged PR #1046 for four rounds and #1056 for three.
describe('buildVerdictComment — a clear-human record must not over-claim (#2895)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const render = (o) => buildVerdictComment({
    to: 'clear-human', actor: 'Nicolas Gilbert', headSha: SHA,
    reason: 'operator in-session: "accept 1048"', ...o,
  });

  it('quotes the stated reason verbatim and names the actor', () => {
    const c = render({});
    expect(c).toMatch(/Nicolas Gilbert/);
    expect(c).toMatch(/> operator in-session: "accept 1048"/);
  });

  it('says the sanctioned path was followed and explicitly NOT that a human followed it', () => {
    const c = render({});
    expect(c).toMatch(/does NOT prove: that a human performed/i);
    expect(c).toMatch(/free text and nothing verifies/i);
  });

  it('makes no unforgeability claim anywhere — no "cannot", no terminal confirmation, no structural barrier', () => {
    const c = render({ body: '## Findings\n\nall good\n' });
    expect(c).not.toMatch(/confirmed at a terminal/i);
    expect(c).not.toMatch(/no agent can/i);
    expect(c).not.toMatch(/unforgeable(?! actor signal)/i);
    expect(c).not.toMatch(/structural/i);
  });

  it('still stamps the reviewed-sha marker — the clearance IS an acceptance (#2409)', () => {
    expect(parseReviewedSha([{ body: render({}), author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(SHA);
  });
});

// PR #1057 review — WHERE the size guard is called, which is a different claim from whether the projection is
// correct. The projection above was already total (no target could be under-counted); the defect was that its ONE
// call site sat inside the CLI's `if (bodyFileArg)` branch, so `--reason` — a second unbounded free-text input,
// added later — walked around it whenever no `--body-file` was passed. Reproduced against a `gh` that enforces
// GitHub's cap: `gh pr edit` landed (review:human removed), `gh pr comment` was rejected, and the PR was left
// ACCEPTED with no `reviewed-sha` marker — the fail-OPEN state the pre-flight exists to prevent, made worse by
// `clear-human` then refusing to re-run ("nothing to clear"). Hermetic: a fake `gh` on PATH records every call,
// so "refused before any gh call" and "refused before the SWAP" are both observable rather than asserted.
describe('the GH_COMMENT_MAX guard is reachable-around by nothing (PR #1057)', () => {
  const FAKE_GH = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.GH_CALL_LOG, a.slice(0, 2).join(' ') + '\\n');
if (a[0] === 'api' && a[1] === 'user') {
  process.stdout.write(JSON.stringify({ login: 'chalbert', type: 'User', id: 760299 }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'view') {
  process.stdout.write(JSON.stringify({ labels: [{ name: 'review:human' }], comments: [], headRefOid: 'f'.repeat(40), state: 'OPEN' }));
  process.exit(0);
}
process.exit(0);
`;
  let shimDir;
  let logPath;

  beforeAll(() => {
    shimDir = mkdtempSync(join(tmpdir(), 'review-label-shim-'));
    writeFileSync(join(shimDir, 'gh'), FAKE_GH);
    chmodSync(join(shimDir, 'gh'), 0o755);
    logPath = join(shimDir, 'gh-calls.log');
  });
  afterAll(() => { try { rmSync(shimDir, { recursive: true, force: true }); } catch { /* best-effort */ } });

  const ghCalls = () => (existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean) : []);
  beforeEach(() => { try { rmSync(logPath, { force: true }); } catch { /* first run */ } });

  // THE UNCOVERED BOUNDARY CASE: a long `--reason` and NO `--body-file`. Drives the REAL entrypoint, because the
  // hole was in the entrypoint's control flow — an in-process call to the harness would have missed it entirely.
  it('a long --reason with NO --body-file is refused, and reaches no gh call at all', () => {
    const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
    // Under the cap on its own — GitHub only rejects the RENDERED comment, which adds the clear-human chrome.
    const reason = 'r'.repeat(65200);
    expect(reason.length).toBeLessThan(GH_COMMENT_MAX);
    const r = spawnSync('node', [script, '1048', '--repo=o/n', '--to=clear-human', `--expect-head=${'f'.repeat(40)}`, '--actor=Nicolas Gilbert',
      `--reason=${reason}`], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, GH_CALL_LOG: logPath },
    });
    expect(r.status).not.toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload.error).toMatch(/--reason/);
    expect(payload.error).toMatch(new RegExp(`over GitHub's ${GH_COMMENT_MAX} limit`));
    expect(ghCalls()).toEqual([]);
  });

  // And the guard that makes it unskippable: the check on the RENDERED bytes inside the harness. No free-text
  // argv here at all, so an argv projection could not possibly catch this — an importer with its own
  // `buildComment` is exactly the call path the CLI-block-only guard left open.
  it('an importer whose buildComment renders over the cap is refused BEFORE the label swap', () => {
    const chunks = [];
    const realWrite = process.stdout.write.bind(process.stdout);
    const realExit = process.exit.bind(process);
    const realPath = process.env.PATH;
    process.env.PATH = `${shimDir}:${realPath}`;
    process.env.GH_CALL_LOG = logPath;
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = null;
    try {
      runReviewLabelCli({
        argv: ['1048', '--repo=o/n', '--to=clear-human', `--expect-head=${'f'.repeat(40)}`, '--actor=op', '--reason=operator said clear it'],
        allowClearHuman: true,
        defaultActor: 'test',
        usage: 'usage: test',
        buildComment: () => 'z'.repeat(GH_COMMENT_MAX + 1),
        successResult: (o) => ({ ok: true, ...o }),
        refusalResult: ({ decision }) => ({ error: decision.reason }),
        emit: (line) => { chunks.push(String(line)); }, // #3061 — see runHarness
      });
    } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally {
      process.stdout.write = realWrite; process.exit = realExit; process.env.PATH = realPath;
      delete process.env.GH_CALL_LOG;
    }
    expect(exitCode).not.toBe(0);
    expect(JSON.parse(chunks.join('')).error).toMatch(/rendered comment is \d+ chars/);
    // It observed the PR (a read) and then stopped. #2979 moved the fingerprint's diff read off `gh pr diff`
    // onto `computeNetDiffText` (which shells `git`), so no `pr diff` appears in the gh log any more. What
    // matters to this guard is unchanged and still asserted: no MUTATION happened.
    expect(ghCalls()).toEqual(['api user', 'pr view']);
    expect(ghCalls().some((c) => c === 'pr edit' || c === 'pr comment')).toBe(false);
  });
});

// PR #1056 review, round 4 / C3 — THE SUCCESS PATH. Every other CLI-level `clear-human` assertion in this file is
// a REFUSAL, and the recorded `gh` calls top out at `['pr view']` or `[]`. That is structurally the SAME defect as
// round 1's blocking B1 on this PR: *a refusal looks identical whether the gate works or is dead*, so a
// refusal-only suite cannot tell "clear-human is correctly wired" apart from "clear-human is unreachable". These
// tests drive the REAL entrypoint all the way THROUGH the impure half against a recording fake `gh` and assert the
// three things that actually have to land: the label swap, the attributed comment, and the `reviewed-sha` stamp.
// (`xsfp7k0` is the general rule this instantiates.) They double as the size pre-flight's missing NEGATIVE
// CONTROL: a body that FITS must be let through, or the guard above could pass its tests by refusing everything.
describe('clear-human drives the swap END-TO-END (#2895, PR #1056 C3)', () => {
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  const ACTOR = 'Nicolas Gilbert';
  const REASON = 'operator in-session: "read the panel, clear 1048"';
  /** #2844 — the pinned clearing-actor session id for this block (see `env()`). */
  const CLEARER = 'session-operator-1048';

  // Records the FULL argv of every call (not just the verb pair), flips the observed labels once `pr edit` has
  // run so the post-swap re-read is honest, and copies the posted `--body-file` out so the durable comment can be
  // read back through the real `parseReviewedSha`.
  const FAKE_GH = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.GH_CALL_LOG, JSON.stringify(a) + '\\n');
if (a[0] === 'api' && a[1] === 'user') {
  const routedAway = process.env.GH_REPO !== 'o/n' || process.env.WE_GH_THROTTLE_PERSONAL_ROUTE === '1';
  process.stdout.write(JSON.stringify({ login: process.env.GH_TOKEN === 'fixture-automation-token' && !routedAway ? 'web-everything' : 'chalbert', type: 'User', id: process.env.GH_TOKEN === 'fixture-automation-token' && !routedAway ? 332649731 : 760299 }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'view') {
  const labels = fs.existsSync(process.env.GH_EDIT_FLAG)
    ? [{ name: 'review:accepted' }, { name: 'ready-to-merge' }]
    : [{ name: 'review:human' }, { name: 'review:pending' }, { name: 'ready-to-merge' }];
  process.stdout.write(JSON.stringify({ labels, comments: [], headRefOid: process.env.GH_HEAD_SHA, state: 'OPEN' }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'edit') { fs.writeFileSync(process.env.GH_EDIT_FLAG, '1'); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'comment') {
  fs.writeFileSync(process.env.GH_COMMENT_BODY, fs.readFileSync(a[a.indexOf('--body-file') + 1], 'utf8'));
  process.exit(0);
}
process.exit(0);
`;

  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let dir;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'review-label-success-'));
    writeFileSync(join(dir, 'gh'), FAKE_GH);
    chmodSync(join(dir, 'gh'), 0o755);
  });
  afterAll(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ } });
  beforeEach(() => {
    for (const f of ['gh-calls.log', 'edited', 'comment.md']) {
      try { rmSync(join(dir, f), { force: true }); } catch { /* first run */ }
    }
  });

  const env = () => ({
    ...process.env,
    PATH: `${dir}:${process.env.PATH}`,
    GH_CALL_LOG: join(dir, 'gh-calls.log'),
    GH_EDIT_FLAG: join(dir, 'edited'),
    GH_COMMENT_BODY: join(dir, 'comment.md'),
    GH_HEAD_SHA: SHA,
    // #2844 — PIN the clearing actor. Inherited from `process.env` it would differ between a harness run and a
    // bare CI shell, which silently changes both the rendered comment (the `cleared-by-actor` stamp) and the
    // size projection — the exact kind of environment-dependent length the cap test below must not float on.
    CLAUDE_CODE_SESSION_ID: CLEARER,
  });
  /** Every recorded call as its full argv array. */
  const calls = () => (existsSync(join(dir, 'gh-calls.log'))
    ? readFileSync(join(dir, 'gh-calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : []);
  /** The values that FOLLOW each occurrence of `flag` in an argv array (adjacency, not mere presence). */
  const valuesOf = (argv, flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
  const runClear = (extra, overrides = {}) => spawnSync('node', [script, '1048', '--repo=o/n', '--to=clear-human', `--expect-head=${SHA}`,
    `--actor=${ACTOR}`, `--reason=${REASON}`, ...extra], { encoding: 'utf8', env: { ...env(), GH_TOKEN: '', GITHUB_TOKEN: '', ...overrides } });

  it.each([
    ['GH_TOKEN identifies the automation poster', {}],
    ['the shell targets another repository', { GH_REPO: 'other/checkout' }],
    ['personal read routing is enabled', { WE_GH_THROTTLE_PERSONAL_ROUTE: '1' }],
  ])('refuses the real CLI when %s', (_name, overrides) => {
    const r = runClear([], { GH_TOKEN: 'fixture-automation-token', ...overrides });
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout.trim()).error).toMatch(/posting identity.*allowlisted human operator/);
    expect(calls().map(a => a.slice(0, 2).join(' '))).toEqual(['api user']);
    expect(existsSync(join(dir, 'edited'))).toBe(false);
    expect(existsSync(join(dir, 'comment.md'))).toBe(false);
  });

  it('returns ok:true and lands the label swap, the attributed comment and the reviewed-sha stamp', () => {
    const bodyPath = join(dir, 'findings.md');
    writeFileSync(bodyPath, '## Findings\n\nNo blocking issues; the panel reduced to accept.\n', 'utf8');
    const r = runClear([`--body-file=${bodyPath}`]);

    // 1. The payload is a SUCCESS, not a refusal — the assertion the whole suite was missing.
    expect(r.status).toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload).toMatchObject({ ok: true, pr: 1048, to: 'clear-human' });
    expect(payload.labels).toContain(REVIEW_LABELS.accepted);
    expect(payload.labels).not.toContain(REVIEW_LABELS.human);

    // 2. The swap that actually reached `gh`: accepted ADDED and human REMOVED, on one `pr edit`.
    const edit = calls().find((c) => c[0] === 'pr' && c[1] === 'edit');
    expect(edit).toBeDefined();
    expect(valuesOf(edit, '--add-label')).toEqual([REVIEW_LABELS.accepted]);
    expect(valuesOf(edit, '--remove-label')).toContain(REVIEW_LABELS.human);
    // The parked state goes too — a cleared PR must not still read as awaiting review.
    expect(valuesOf(edit, '--remove-label')).toContain(REVIEW_LABELS.pending);
    // `review:changes` was NOT on the PR, so `presentRemoveLabels` must have dropped it (gh errors on an absent
    // label), and the whole arc ran in order: observe → edit → comment → re-read.
    expect(valuesOf(edit, '--remove-label')).not.toContain(REVIEW_LABELS.changes);
    expect(calls().map((c) => c.slice(0, 2).join(' ')))
      // #2979 — the reviewed-diff read moved off `gh pr diff` onto `computeNetDiffText` (which shells `git`),
      // so the GH call sequence carries no `pr diff`. #2964 — the MUTATION order is now comment → edit: this PR
      // carries `review:human`/`review:pending` and NOT `review:accepted`, so the durable record (with its
      // marker) goes first, where an orphan is inert. The dedicated ordering suite below owns that property; the
      // pin is kept here so a silent re-flip cannot pass this end-to-end test. The views pin the head initially and immediately before the verdict, approval and comment writes.
      .toEqual(['api user', 'pr view', 'pr view', 'pr view', 'pr view', 'pr view', 'pr comment', 'pr view', 'pr edit', 'pr view']);

    // 3. The durable comment — the honesty tax as it is actually posted, not as the module describes it.
    const comment = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(comment).toContain(`Cleared by ${ACTOR} via \`review-set-label.mjs --to=clear-human\` (#2895).`);
    expect(comment).toContain(`> ${REASON}`);
    expect(comment).toContain('What it does NOT prove: that a human performed it.');
    expect(comment).toContain('## Findings');
    // A well-formed marker, proven through the REAL reader rather than a substring check. #4140 — the reader
    // now also requires a trusted author; this comment is what `gh` would show as posted by the automation.
    expect(parseReviewedSha([{ body: comment, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(SHA);
  });

  // THE NEGATIVE CONTROL for the size pre-flight (dropped, not replaced, when the ceremony block was deleted —
  // PR #1056 round 4). A guard that refuses everything passes every refusal test ever written; this pins the
  // other side at the exact boundary — the largest body that still renders under the cap must go THROUGH.
  it('lets a body that renders exactly AT the cap through — the size guard is not a blanket refusal', () => {
    // The projection MUST be given the same clearer id the child process will see (`env()` pins it), or this
    // helper under-counts the #2844 stamp + independence note and the "exactly at the cap" body overshoots.
    const at = (body) => projectVerdictCommentLength({ body, actor: ACTOR, reason: REASON, clearerId: CLEARER });
    const guess = GH_COMMENT_MAX - at('');
    const body = 'y'.repeat(guess - (at('y'.repeat(guess)) - GH_COMMENT_MAX));
    expect(at(body)).toBe(GH_COMMENT_MAX); // exactly at the cap, not one char under
    const bodyPath = join(dir, 'max-findings.md');
    writeFileSync(bodyPath, body, 'utf8');

    const r = runClear([`--body-file=${bodyPath}`]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()).ok).toBe(true);
    expect(calls().map((c) => c.slice(0, 2).join(' '))).toContain('pr comment');
    expect(readFileSync(join(dir, 'comment.md'), 'utf8').length).toBeLessThanOrEqual(GH_COMMENT_MAX);
  });

  // PR #1056 review, C2 — the DOCUMENTED invocation, exercised as documented. `npm run <script>` writes its two
  // banner lines to STDOUT ahead of the payload, so the wrapper the skill hands the operator used to break the
  // module's stated contract (`{"ok":…}`/`{"error":…}` as the whole of stdout): an agent parsed stdout, threw on
  // a clearance that had in fact landed, and a naive retry then hit "nothing to clear" — reading like a second
  // failure. The class is "a package.json wrapper around a JSON-contract CLI is never exercised as documented".
  it('the documented `npm run --silent review:clear` wrapper puts ONLY JSON on stdout', () => {
    const r = spawnSync('npm', ['run', '--silent', 'review:clear', '--',
      '1048', '--repo=o/n', `--expect-head=${SHA}`, `--actor=${ACTOR}`], { cwd: repoRoot, encoding: 'utf8', env: env() });
    expect(r.status).not.toBe(0);
    // The WHOLE of stdout must parse — a banner line ahead of the payload is exactly what this catches.
    const payload = JSON.parse(r.stdout);
    expect(payload.error).toMatch(/requires --reason/);
    expect(calls()).toEqual([]); // refused before any gh call
  }, 60000);

  // …and the pin that keeps the DOC honest, which no amount of testing npm itself would give: if the skill ever
  // documents the wrapper without `--silent`, the banner problem is back and the test above stops covering it.
  it('the /review skill never documents the wrapper without --silent', () => {
    const skill = readFileSync(join(repoRoot, 'skills-src', 'review', 'SKILL.md'), 'utf8');
    for (const m of skill.matchAll(/npm run[^\n]*review:clear/g)) {
      expect(m[0]).toContain('--silent');
    }
  });
});

// #2953 — a verdict on an already-merged/closed PR must fail closed, not report `{"ok":true}` for a label swap
// that is inert. Observed live on WE PR #1073: `review:changes` was applied six minutes after `mergedAt` and the
// CLI reported success, which was read as a live bounce the drain had ignored — a false reproduction of #2750.
// Hermetic: a fake `gh` on PATH reports a non-OPEN state, so both "refused" and "refused before any mutation"
// are observable.
describe('runReviewLabelCli fails closed on a non-OPEN PR (#2953)', () => {
  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  const fakeGh = (state) => `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.GH_CALL_LOG, a.slice(0, 2).join(' ') + '\\n');
if (a[0] === 'pr' && a[1] === 'view') {
  process.stdout.write(JSON.stringify({ labels: [{ name: 'review:pending' }], comments: [], headRefOid: 'f'.repeat(40), state: '${state}' }));
  process.exit(0);
}
process.exit(0);
`;
  let shimDir;
  let logPath;
  const setUpShim = (state) => {
    shimDir = mkdtempSync(join(tmpdir(), 'review-label-state-'));
    writeFileSync(join(shimDir, 'gh'), fakeGh(state));
    chmodSync(join(shimDir, 'gh'), 0o755);
    logPath = join(shimDir, 'gh-calls.log');
  };
  afterEach(() => { try { rmSync(shimDir, { recursive: true, force: true }); } catch { /* best-effort */ } });
  const ghCalls = () => (existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean) : []);

  for (const state of ['MERGED', 'CLOSED']) {
    it(`refuses a --to=changes verdict on a ${state} PR, naming the state, and reaches no mutating gh call`, () => {
      setUpShim(state);
      // A bounce carries findings now (#xd6moh1); what is under test here is the non-OPEN refusal, which
      // must still fire and must still reach no mutation.
      const findings = join(shimDir, 'findings.md');
      writeFileSync(findings, 'the one changed line is wrong');
      const r = spawnSync('node', [script, '1073', '--repo=o/n', '--to=changes', '--actor=op', `--body-file=${findings}`], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, GH_CALL_LOG: logPath },
      });
      expect(r.status).not.toBe(0);
      const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
      expect(payload.error).toMatch(new RegExp(state));
      expect(payload.error).toMatch(/not OPEN/);
      expect(payload.ok).not.toBe(true);
      // Observed once (the read) and stopped — no `pr edit` / `pr comment` mutation reached.
      expect(ghCalls()).toEqual(['pr view']);
    });
  }

  it('the decisive #2953 case: --to=accepted also refuses on a MERGED PR (not just the changes bounce)', () => {
    setUpShim('MERGED');
    const r = spawnSync('node', [script, '1073', '--repo=o/n', '--to=accepted', '--actor=op'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, GH_CALL_LOG: logPath },
    });
    expect(r.status).not.toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload.error).toMatch(/MERGED/);
    expect(ghCalls()).toEqual(['pr view']);
  });
});

// #2964 — THE ORDER THE TWO WRITES LAND IN. `runReviewLabelCli` makes two non-atomic `gh` calls (the durable
// verdict comment, which carries the `reviewed-sha` marker, and the label swap). Either can land alone, so the
// ONLY thing that can be engineered is WHICH half is safe to lose — and the answer is not the same in both cases:
//   • not yet accepted → COMMENT FIRST (an orphan marker with no `review:accepted` behind it is never read);
//   • already accepted → SWAP FIRST (an orphan marker there would FRESHEN the #2409 coverage of an acceptance
//     that never landed, handing the drain a tree no successful swap vouched for).
// These tests assert the ORDER and its consequence — not merely that both calls happened, which the defective
// pre-#2964 order satisfies just as well. The drain-side consequence is proven through the REAL
// `parseReviewedSha` + `decideReviewGate`, so a change to how the gate reads a marker cannot leave them passing
// vacuously.
describe('runReviewLabelCli — the write ORDER is the safety property (#2964)', () => {
  const OLD_SHA = '1111111111111111111111111111111111111111';
  const NEW_SHA = '2222222222222222222222222222222222222222';
  const ACTOR = 'Nicolas Gilbert';
  /** The marker the PR ALREADY carries from an earlier accept — the "durable record" the hazard is about. */
  const PRIOR_ACCEPT_COMMENT = { body: `✅ review — accepted\n\n<!-- reviewed-sha: ${OLD_SHA} -->`, author: { login: 'web-everything', ...gqlAccount('web-everything') } };

  // `GH_FAIL_ON` names a verb pair ('pr edit' / 'pr comment') that exits 1 with a transient-looking stderr — the
  // 5xx / rate-limit / network blip the item is about. `pr view` is always honest so the run gets that far, and
  // (like the other fake-`gh` suites in this file) it reports NO `headRefName`, so the #2979 net-diff read is
  // unscored and no `reviewed-diff` marker is stamped. That is deliberate on two counts: it keeps the run
  // hermetic — a branch name here sends `computeNetDiffText` to the network for a ref that does not exist — and
  // it isolates the ordering property on the `reviewed-sha` marker, which is the one `acceptanceCoversHead`
  // fails OPEN on. Both markers ride the same comment, so ordering them is one act.
  //
  // /bin/sh, not node, unlike the other fake-`gh` shims in this file: the ordering tests below invoke `gh` ~20
  // times, and a node shim pays a whole node startup on each. Nothing here needs node.
  const FAKE_GH = `#!/bin/sh
verb="$1 $2"
printf '%s\\n' "$verb" >> "$GH_CALL_LOG"
if [ "$verb" = 'pr view' ]; then
  if [ -f "$GH_EDIT_FLAG" ]; then labels="$GH_LABELS_AFTER"; else labels="$GH_LABELS_BEFORE"; fi
  printf '{"labels":%s,"comments":[],"headRefOid":"%s","state":"OPEN"}' "$labels" "$GH_HEAD_SHA"
  exit 0
fi
if [ "$verb" = "$GH_FAIL_ON" ]; then
  echo 'HTTP 502: Bad gateway - transient' >&2
  exit 1
fi
if [ "$verb" = 'pr edit' ]; then : > "$GH_EDIT_FLAG"; exit 0; fi
if [ "$verb" = 'pr comment' ]; then
  prev=''
  for a in "$@"; do
    if [ "$prev" = '--body-file' ]; then body="$a"; fi
    prev="$a"
  done
  mkdir -p "$GH_COMMENT_DIR"
  n=$(find "$GH_COMMENT_DIR" -name '*.md' | wc -l | tr -d ' ')
  cp "$body" "$GH_COMMENT_DIR/$n.md"
  exit 0
fi
exit 0
`;

  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  let dir;
  // A `changes` bounce must carry findings (#xd6moh1). Irrelevant to the ordering rule under test, but the
  // CLI refuses without it, so every bounce here supplies one.
  const FINDINGS = 'the change is not right yet';
  let findingsPath;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'review-label-order-'));
    writeFileSync(join(dir, 'gh'), FAKE_GH);
    chmodSync(join(dir, 'gh'), 0o755);
    findingsPath = join(dir, 'findings.md');
    writeFileSync(findingsPath, FINDINGS);
  });
  afterAll(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ } });
  const reset = () => {
    for (const f of ['gh-calls.log', 'edited']) {
      try { rmSync(join(dir, f), { force: true }); } catch { /* first run */ }
    }
    try { rmSync(join(dir, 'comments'), { recursive: true, force: true }); } catch { /* first run */ }
  };
  beforeEach(reset);

  /** The fake `gh`'s whole world: which labels `pr view` reports before/after the swap, the live head, and which
   *  call (if any) blips. `before`/`after` are label-name arrays. */
  const envFor = ({ before, after, headSha, failOn = '' }) => ({
    PATH: `${dir}:${process.env.PATH}`,
    GH_CALL_LOG: join(dir, 'gh-calls.log'),
    GH_COMMENT_DIR: join(dir, 'comments'),
    GH_EDIT_FLAG: join(dir, 'edited'),
    GH_LABELS_BEFORE: JSON.stringify(before.map((name) => ({ name }))),
    GH_LABELS_AFTER: JSON.stringify(after.map((name) => ({ name }))),
    GH_HEAD_SHA: headSha,
    GH_FAIL_ON: failOn,
  });
  const argvFor = (opts) => ['1099', '--repo=o/n', `--to=${opts.to || 'accepted'}`, `--actor=${ACTOR}`,
    ...(opts.to === 'changes' ? [`--body-file=${findingsPath}`] : [])];

  /** Drive the REAL CLI entrypoint in a child process. Reserved for the two headline pins — each spawn re-imports
   *  this CLI's whole module graph (seconds), so the rest run in-process below. */
  const runCli = (opts) => spawnSync('node', [script, ...argvFor(opts)],
    { encoding: 'utf8', env: { ...process.env, ...envFor(opts) } });

  /** Drive the SAME harness IN-PROCESS against the same fake `gh`. The ordering rule lives inside
   *  `runReviewLabelCli`, not in the CLI block's argv handling, so this exercises the code under test exactly —
   *  and it supplies the REAL `buildVerdictComment` (as the CLI block does), so the marker is the real one.
   *  Mirrors the stdout/exit stubbing the size-guard suite above already uses. */
  const runHarness = (opts) => {
    const chunks = [];
    const realWrite = process.stdout.write.bind(process.stdout);
    const realExit = process.exit.bind(process);
    const overrides = envFor(opts);
    const saved = Object.fromEntries(Object.keys(overrides).map((k) => [k, process.env[k]]));
    Object.assign(process.env, overrides);
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let status = null;
    try {
      runReviewLabelCli({
        argv: argvFor(opts),
        defaultActor: 'test',
        usage: 'usage: test',
        // The harness does not read `--body-file` (only the CLI shell does), so the findings are handed over
        // directly — same text either way.
        verdictBody: opts.to === 'changes' ? FINDINGS : '',
        buildComment: ({ to, actor, headSha, reason, reviewedDiff }) => buildVerdictComment({
          to, actor, headSha, reason, reviewedDiff,
        }),
        successResult: ({ pr, to, labels }) => ({ ok: true, pr, to, labels }),
        refusalResult: ({ decision }) => ({ error: decision.reason }),
        // #3061 — collect through the INJECTED emitter, not the `process.stdout.write` patch above. The CLI's
        // default emitter drains synchronously (`fs.writeSync(1, …)`) so its payload survives a capturing
        // parent, and a patch on the stream object cannot observe that. The patch stays for anything else in
        // the call that still reaches the stream.
        emit: (line) => { chunks.push(String(line)); },
      });
    } catch (e) {
      if (typeof e.exitCode === 'number') status = e.exitCode; else throw e;
    } finally {
      process.stdout.write = realWrite;
      process.exit = realExit;
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
    const line = chunks.join('').trim().split('\n').filter(Boolean).pop();
    return { status, payload: line ? JSON.parse(line) : null };
  };

  /** The verb pair of every recorded gh call, in order. */
  const verbs = () => (existsSync(join(dir, 'gh-calls.log'))
    ? readFileSync(join(dir, 'gh-calls.log'), 'utf8').split('\n').filter(Boolean)
    : []);
  /** Every comment body that actually reached `gh pr comment`, oldest first — the PR's durable record, in the
   *  `[{ body }]` shape `gh pr view --json comments` returns and `parseReviewedSha` consumes. */
  // #4140 — carries `author` matching the real shape: every comment this harness records was posted by the CLI
  // itself (the automation's own credential), and `parseReviewedSha`/`parseReviewedDiff` now require a trusted
  // author before counting a marker.
  const posted = () => (existsSync(join(dir, 'comments'))
    ? readdirSync(join(dir, 'comments')).sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
      .map((f) => ({ body: readFileSync(join(dir, 'comments', f), 'utf8'), author: { login: 'web-everything', ...gqlAccount('web-everything') } }))
    : []);
  /** What the drain would decide, reading the PR exactly as `merge-ai-prs.mjs` does. */
  const drainVerdict = ({ labels, comments, headSha }) => decideReviewGate({
    escalate: true, labels, headSha, acceptedSha: parseReviewedSha(comments),
  });

  const NOT_YET_ACCEPTED = {
    before: [REVIEW_LABELS.pending, 'ready-to-merge'],
    after: [REVIEW_LABELS.accepted, 'ready-to-merge'],
    headSha: NEW_SHA,
  };
  const ALREADY_ACCEPTED = {
    before: [REVIEW_LABELS.accepted, 'ready-to-merge'],
    after: [REVIEW_LABELS.accepted, 'ready-to-merge'],
    headSha: NEW_SHA,
  };

  // ── Case 1: the PR is NOT already accepted — the first accept, and the hole this item was filed for. ──────────

  // THE REGRESSION PIN, driven through the REAL entrypoint. Under the old swap-first order `gh pr edit` had
  // already landed by the time the comment failed, leaving `review:accepted` + no marker → `acceptanceCoversHead`
  // fails OPEN → the drain merges with the #2409 gate disarmed. Comment-first makes that state unreachable: the
  // failure happens before the swap exists.
  it('a failed comment on a not-yet-accepted PR reaches NO pr edit — the label swap never happens', () => {
    const r = runCli({ ...NOT_YET_ACCEPTED, failOn: 'pr comment' });
    expect(r.status).not.toBe(0);
    expect(JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()).error).toMatch(/502|Bad gateway/);
    // The whole assertion: the unsafe half never ran. Under the pre-#2964 order this list contains 'pr edit'.
    expect(verbs()).not.toContain('pr edit');
    expect(verbs()).toEqual(['pr view', 'pr view', 'pr comment']);
    expect(existsSync(join(dir, 'edited'))).toBe(false);
  }, 120000);

  // The ordering itself, on the happy path — "both calls happened" is exactly what the defective order satisfies,
  // so the assertion has to be positional.
  it('the comment is issued BEFORE the label swap on a not-yet-accepted PR', () => {
    const r = runHarness(NOT_YET_ACCEPTED);
    expect(r.status).toBe(0);
    expect(r.payload).toMatchObject({ ok: true, to: 'accepted' });
    // Acceptance checks before any writes and again after the comment, immediately before the swap.
    expect(verbs()).toEqual(['pr view', 'pr view', 'pr comment', 'pr view', 'pr edit', 'pr view']);
    expect(verbs().indexOf('pr comment')).toBeLessThan(verbs().indexOf('pr edit'));
    // And the acceptance it records is the one the drain will honour: marker at the live head, label live.
    expect(parseReviewedSha(posted())).toBe(NEW_SHA);
    expect(drainVerdict({ labels: [REVIEW_LABELS.accepted], comments: posted(), headSha: NEW_SHA }).action)
      .toBe('merge');
  });

  // THE RE-RUNNABILITY QUALIFIER the item calls load-bearing: "a comment with no swap is inert and the command is
  // re-runnable". Both halves are driven here, because the reorder is only justified if BOTH hold — an orphan
  // record that were readable, or a first run that poisoned the second, would make comment-first the worse trade.
  it('an orphan comment is inert AND the command is re-runnable — the qualifier the reorder rests on', () => {
    // Run 1: the swap blips. The record is already durable — under the pre-#2964 order it would not exist at all.
    const first = runHarness({ ...NOT_YET_ACCEPTED, failOn: 'pr edit' });
    expect(first.status).not.toBe(0);
    const orphan = posted();
    expect(orphan).toHaveLength(1);
    expect(parseReviewedSha(orphan)).toBe(NEW_SHA); // a real marker, naming the live head…
    expect(existsSync(join(dir, 'edited'))).toBe(false); // …with NO review:accepted behind it.

    // INERT: the drain reads the PR as it now stands — pending, plus that orphan marker — and does NOT merge.
    // `parseReviewedSha` is only ever consulted behind a live `review:accepted` check, so the marker is not even
    // read; this pins the outcome that fact produces rather than restating the fact.
    const gate = drainVerdict({ labels: [REVIEW_LABELS.pending], comments: orphan, headSha: NEW_SHA });
    expect(gate.action).not.toBe('merge');
    expect(gate.action).toBe('park');

    // RE-RUNNABLE: the identical command, run again against the same PR, succeeds and lands the swap. No
    // "nothing to clear" dead end, no manual `gh` repair.
    reset();
    const second = runHarness(NOT_YET_ACCEPTED);
    expect(second.status).toBe(0);
    expect(second.payload.ok).toBe(true);
    expect(verbs()).toContain('pr edit');
    expect(existsSync(join(dir, 'edited'))).toBe(true);
  });

  // ── Case 2: the PR ALREADY carries review:accepted — the hazard the reorder INTRODUCES, and its closure. ──────

  // THE HAZARD TEST the item demands, driven through the REAL entrypoint: already accepted + head advanced +
  // `gh pr edit` fails must NOT leave a marker naming the live head. This is the test an UNCONDITIONAL
  // comment-first implementation fails — there the comment is already durable when the swap blips,
  // `parseReviewedSha` takes the latest marker, and the still-live `review:accepted` sends the drain straight to
  // merge, a failed run having freshened the coverage of an acceptance it never applied. Keeping the swap first
  // HERE is what closes it.
  it('already accepted + head advanced + a failed pr edit does NOT advance the reviewed-sha marker', () => {
    const r = runCli({ ...ALREADY_ACCEPTED, failOn: 'pr edit' });
    expect(r.status).not.toBe(0);
    // The swap was attempted FIRST and failed, so the run exited before writing anything durable.
    expect(verbs()).toEqual(['pr view', 'pr view', 'pr view', 'pr edit']);
    expect(verbs()).not.toContain('pr comment');
    expect(posted()).toEqual([]);

    // The consequence, read the way the drain reads it: the newest marker is still the PRIOR one, naming the OLD
    // head, so the #2409 staleness gate re-parks instead of merging. This is the assertion that fails if the
    // marker is ever allowed ahead of the swap on an already-accepted PR.
    const comments = [PRIOR_ACCEPT_COMMENT, ...posted()];
    expect(parseReviewedSha(comments)).toBe(OLD_SHA);
    const gate = drainVerdict({ labels: [REVIEW_LABELS.accepted], comments, headSha: NEW_SHA });
    expect(gate.action).toBe('park');
    expect(gate.staleAcceptance).toBe(true);
  }, 120000);

  // The NEGATIVE CONTROL for the test above — a rule that simply never stamped anything would pass it. A
  // SUCCESSFUL re-accept must still advance the marker, because that is how the #2409 gate un-sticks a re-parked
  // PR after the fix; removing that path is the shape this implementation deliberately did not pick.
  it('a SUCCESSFUL re-accept on an already-accepted PR does advance the marker (swap first, then the record)', () => {
    const r = runHarness(ALREADY_ACCEPTED);
    expect(r.status).toBe(0);
    // Swap first HERE — the inverse of the not-yet-accepted case above, and deliberately so.
    expect(verbs()).toEqual(['pr view', 'pr view', 'pr view', 'pr edit', 'pr comment', 'pr view']);
    expect(verbs().indexOf('pr edit')).toBeLessThan(verbs().indexOf('pr comment'));
    const comments = [PRIOR_ACCEPT_COMMENT, ...posted()];
    expect(parseReviewedSha(comments)).toBe(NEW_SHA);
    expect(drainVerdict({ labels: [REVIEW_LABELS.accepted], comments, headSha: NEW_SHA }).action).toBe('merge');
  });

  // A bounce carries no marker, so the ordering rule keys on the LABEL rather than on `to` — `buildComment` is
  // caller-supplied, so the harness cannot know whether a given body stamps one, and assuming it might is the
  // conservative direction. A `changes` verdict on a not-yet-accepted PR therefore comments first too.
  it('a changes bounce on a pending PR comments first too — the rule keys on the label, not the verdict', () => {
    const r = runHarness({
      before: [REVIEW_LABELS.pending, 'ready-to-merge'],
      after: [REVIEW_LABELS.changes, 'ready-to-merge'],
      headSha: NEW_SHA,
      to: 'changes',
    });
    expect(r.status).toBe(0);
    expect(verbs()).toEqual(['pr view', 'pr comment', 'pr edit', 'pr view']);
    expect(parseReviewedSha(posted())).toBe(null); // a bounce stamps nothing
  });
});

// #xmnl36p — the clearance a `--to=clear-human` ceremony writes must be READABLE BACK, or an automated re-score
// cannot know it is overriding one. The pin is a ROUND TRIP through the real reader (never a substring assert):
// producer and consumer verified independently is exactly how the #2882 marker inversion hid.
describe('#xmnl36p — clear-human stamps a clearance the re-score reader can find', () => {
  it('round-trips the actor through parseOperatorClearance', () => {
    const body = buildVerdictComment({
      to: 'clear-human', actor: 'Nicolas Gilbert', headSha: 'a'.repeat(40),
      reason: 'operator approved in session', reviewedDiff: 'f'.repeat(64),
    });
    expect(parseOperatorClearance([{ body }])).toEqual({ actor: 'Nicolas Gilbert' });
  });

  it('an ORDINARY accept records no clearance — only clear-human does', () => {
    const body = buildVerdictComment({ to: 'accepted', actor: 'Nicolas Gilbert', headSha: 'a'.repeat(40) });
    expect(parseOperatorClearance([{ body }])).toBe(null);
    const bounce = buildVerdictComment({ to: 'changes', actor: 'Nicolas Gilbert', headSha: 'a'.repeat(40) });
    expect(parseOperatorClearance([{ body: bounce }])).toBe(null);
  });

  it('the size pre-flight counts the new marker (the #1056-M2 under-count class)', () => {
    // `projectVerdictCommentLength` maxes over REVIEW_LABEL_TARGETS, so the longest-rendering target must be
    // >= what clear-human actually posts, marker included.
    const actual = buildVerdictComment({
      to: 'clear-human', actor: 'Nicolas Gilbert', headSha: 'f'.repeat(40),
      reason: 'r', reviewedDiff: 'f'.repeat(64),
    }).length;
    expect(projectVerdictCommentLength({ body: '', actor: 'Nicolas Gilbert', reason: 'r' }))
      .toBeGreaterThanOrEqual(actual);
  });
});

describe('CLEAR-HUMAN-ACTOR-TEXT — unchanged comment bytes and marker readers', () => {
  const input = {
    actor: 'operator', channel: 'console', headSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    clearerId: 'session-author', reason: 'Reason for the clearance.', body: 'Review write-up.',
  };
  // Fixed baseline literals: these must not acquire the self-clear note or otherwise change.
  const clearHuman = `✅ review — \`review:human\` cleared via the sanctioned path

Cleared by operator via \`review-set-label.mjs --to=clear-human\` (#2895).

> Reason for the clearance.

What this record proves: the clearance went through the sanctioned tool, so the label swap, the \`reviewed-sha\` stamp and this comment exist and agree. What it does NOT prove: that a human performed it. The actor name and the reason above are free text and nothing verifies who supplied them — #2895 deferred the unforgeable actor signal (no local construct survives an agent with shell access on the same machine), and #2946 is the durable fix.

Review write-up.

<!-- reviewed-sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->
<!-- cleared-human: operator -->
<!-- cleared-by-actor: session-author -->`;
  const unknownClearHuman = `✅ review — \`review:human\` cleared via the sanctioned path

Cleared by operator via \`review-set-label.mjs --to=clear-human\` (#2895).

> Reason for the clearance.

What this record proves: the clearance went through the sanctioned tool, so the label swap, the \`reviewed-sha\` stamp and this comment exist and agree. What it does NOT prove: that a human performed it. The actor name and the reason above are free text and nothing verifies who supplied them — #2895 deferred the unforgeable actor signal (no local construct survives an agent with shell access on the same machine), and #2946 is the durable fix.

⚠️ Independence NOT established for this clearance (#2844): no clearer id. This record does not show that a party other than the author cleared it.

Review write-up.

<!-- reviewed-sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->
<!-- cleared-human: operator -->
<!-- cleared-by-actor: session-author -->`;

  it.each([
    ['clear-human without self-clear', { to: 'clear-human' }, clearHuman],
    ['clear-human with unknown independence', { to: 'clear-human', independence: {
      independent: false, status: 'unknown-clearer', reason: 'no clearer id',
    } }, unknownClearHuman],
    ['accepted', { to: 'accepted' }, `✅ review — accepted

Recorded by operator via console.

Review write-up.

<!-- reviewed-sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->
<!-- cleared-by-actor: session-author -->`],
    ['restamp', { to: 'restamp' }, `📌 review — acceptance re-stamped after a rebase (no new review)

Recorded by operator via console.

Reason for the clearance.

Review write-up.

<!-- reviewed-sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->
<!-- cleared-by-actor: session-author -->`],
    ['bounce', { to: 'changes' }, `🔁 review — changes requested

Recorded by operator via console.

Review write-up.`],
  ])('%s stays byte-identical to the baseline', (_name, options, expected) => {
    expect(buildVerdictComment({ ...input, ...options })).toBe(expected);
  });

  it('preserves prose clearance, operator clearance, clearer actor and reviewed-sha across the note rewrite', () => {
    const historicalNote = '🧑 Cleared by the HUMAN CEREMONY, not by an established-independent agent (#2844). The clearing '
      + "actor is this PR's own author (session-author) — a subagent inherits its parent's session id, so the "
      + 'operator clearing a PR their own session opened reads as a self-clear at the session level. '
      + '`--to=clear-human` is EXEMPT from the self-clear refusal that binds `--to=accepted`, because it '
      + 'carries a stronger signal than a session id: it is refused unless the PR carries `review:human`, and '
      + 'it requires the explicit actor and the quoted reason above. Read this as "a human ceremony cleared '
      + 'it", NOT as "an independent reviewer cleared it".';
    const historical = clearHuman.replace('\n\nReview write-up.', `\n\n${historicalNote}\n\nReview write-up.`);
    const current = buildVerdictComment({ ...input, to: 'clear-human',
      independence: { independent: false, status: 'self-clear' } });
    const before = parseClearedHumanProse(historical);
    expect(before).toMatchObject({ actor: 'operator', reviewedSha: input.headSha });
    expect(parseClearedHumanProse(current)).toEqual(before);
    for (const body of [historical, current]) {
      const comments = [{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
      expect(parseOperatorClearance(comments)).toEqual({ actor: 'operator' });
      expect(parseClearerActorId(comments)).toBe(input.clearerId);
      expect(parseReviewedShaMarker(body)).toBe(input.headSha);
      expect(parseReviewedSha(comments)).toBe(input.headSha);
      expect(body.match(/<!-- cleared-by-actor: .*? -->/g)).toEqual(['<!-- cleared-by-actor: session-author -->']);
      expect(body.match(/<!-- reviewed-sha: .*? -->/g)).toEqual(['<!-- reviewed-sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->']);
    }
  });
});

// ── #2844 · the CLI REFUSES a self-cleared verdict ──────────────────────────────────────────────────────────────
// The autonomous seam (`we:scripts/lib/auto-land-seam.mjs`) has its own adversarial proof; this is the OTHER
// clearance path — the CLI an operator's `/review` or a conveyor agent invokes. It is driven END-TO-END against a
// recording fake `gh`, and the assertion that carries the weight is that NO `pr edit` / `pr comment` reached gh:
// a pure-predicate assertion would pass just as happily against a CLI that decided "self-clear" and then wrote
// the label anyway. It also pins the negative control — a DIFFERENT clearer must go through — because a guard
// that refuses everything passes every refusal test ever written.
describe('#2844 — the review-set-label CLI refuses a self-cleared verdict (end-to-end)', () => {
  const AUTHOR = 'session-author-3f9c';
  const REVIEWER = 'session-reviewer-a71b';
  const SHA = 'abf7d85700a3336a0ec77d94ab455162d4b8e00d';
  // A PR body exactly as `pr-land.mjs` leaves it: the human summary plus the author stamp.
  const BODY = `Resolve #1: something real.\n\n<!-- authored-by-actor: ${AUTHOR} -->\n`;

  const FAKE_GH = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.GH_CALL_LOG, JSON.stringify(a) + '\\n');
if (a[0] === 'api' && a[1] === 'user') {
  process.stdout.write(JSON.stringify({ login: 'chalbert', type: 'User', id: 760299 }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'view') {
  process.stdout.write(JSON.stringify({
    labels: JSON.parse(process.env.GH_PR_LABELS).map((name) => ({ name })),
    comments: [], headRefOid: process.env.GH_HEAD_SHA,
    headRefName: 'lane/x',
    state: 'OPEN',
    body: process.env.GH_PR_BODY,
    // #3067 — the fake must return what the REAL read now returns, or the wiring under test is unexercised.
    createdAt: process.env.GH_PR_CREATED_AT || '',
  }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'comment') {
  fs.writeFileSync(process.env.GH_COMMENT_BODY, fs.readFileSync(a[a.indexOf('--body-file') + 1], 'utf8'));
  process.exit(0);
}
process.exit(0);
`;

  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  let dir;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'review-label-independence-'));
    writeFileSync(join(dir, 'gh'), FAKE_GH);
    chmodSync(join(dir, 'gh'), 0o755);
  });
  afterAll(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ } });
  beforeEach(() => {
    for (const f of ['gh-calls.log', 'comment.md']) {
      try { rmSync(join(dir, f), { force: true }); } catch { /* first run */ }
    }
  });

  // Drive the REAL CLI with the recording fake `gh`. `labels` is what the fake PR carries, so the same harness
  // covers the ordinary parked PR AND the `review:human` gate-self one the clear-human ceremony needs.
  const runCli = (args, { sessionId, prBody = BODY, labels = ['review:pending', 'ready-to-merge'], createdAt = '' }) => spawnSync(
    'node', [script, '1099', '--repo=o/n', ...args],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GH_CALL_LOG: join(dir, 'gh-calls.log'),
        GH_COMMENT_BODY: join(dir, 'comment.md'),
        GH_HEAD_SHA: SHA,
        GH_PR_BODY: prBody,
        GH_PR_LABELS: JSON.stringify(labels),
        GH_PR_CREATED_AT: createdAt,
        CLAUDE_CODE_SESSION_ID: sessionId,
        ...netDiffFixtureEnv(), // hermetic: git reads a throwaway repo, never the real checkout's origin/*
      },
    },
  );
  const run = (sessionId, prBody = BODY) => runCli(['--to=accepted', '--actor=an agent'], { sessionId, prBody });
  const ghCalls = () => (existsSync(join(dir, 'gh-calls.log'))
    ? readFileSync(join(dir, 'gh-calls.log'), 'utf8').split('\n').filter(Boolean)
      .map((l) => JSON.parse(l).slice(0, 2).join(' '))
    : []);

  // ── #3067: the stamp's ABSENCE is now a checkable comparison, not an assumption ──────────────────────────
  // The pure decider grew `prCreatedAt`/`stampLostMarked` as OPT-IN inputs and NO live caller passed them, so
  // every real clearance recorded `unknown-author` whether the PR predated the stamp regime or had one
  // stripped an hour ago. These drive the REAL CLI end to end and assert the recorded status differs.
  const STAMPLESS = 'Resolve #1: something real.\n';

  it('records STAMP-LOST for a post-regime PR whose stamp is missing (#3067)', () => {
    const r = runCli(['--to=accepted', '--actor=an agent'],
      { sessionId: 'clearer-x', prBody: STAMPLESS, createdAt: '2026-08-20T00:00:00Z' });
    expect(r.status).toBe(0); // it still CLEARS — only self-clear refuses here; the RECORD is what changed
    // Asserted on the durable comment, which is where the operator actually reads this.
    const note = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(note).toMatch(/STAMP LOST/);
    expect(note).toMatch(/at\/after the #2844 stamp regime began/);
  });

  it('still records UNKNOWN-AUTHOR for a PR that predates the regime (#3067 — the tolerance is kept)', () => {
    // The other half. Without it, "call everything stamp-lost" passes the case above and strands every PR
    // opened before the stamp existed — the exact failure #2844's tolerance was written to avoid.
    const r = runCli(['--to=accepted', '--actor=an agent'],
      { sessionId: 'clearer-x', prBody: STAMPLESS, createdAt: '2026-07-01T00:00:00Z' });
    expect(r.status).toBe(0);
    const note = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(note).not.toMatch(/STAMP LOST/);
    expect(note).toMatch(/no authored-by-actor stamp/);
  });

  it('a caller that supplies no createdAt sees the OLD behaviour exactly (#3067 opt-in)', () => {
    const r = runCli(['--to=accepted', '--actor=an agent'],
      { sessionId: 'clearer-x', prBody: STAMPLESS, createdAt: '' });
    expect(r.status).toBe(0);
    const note = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(note).not.toMatch(/STAMP LOST/);
    expect(note).toMatch(/no authored-by-actor stamp/);
  });

  it('ADVERSARIAL: the PR\'s own author clearing it to accepted is REFUSED, and nothing is written', () => {
    const r = run(AUTHOR);
    expect(r.status).not.toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload.error).toMatch(/SELF-CLEAR REFUSED/);
    expect(payload.error).toMatch(/#2844/);
    expect(payload.ok).not.toBe(true);
    // THE LOAD-BEARING ASSERTION: it observed the PR and STOPPED. No label swap, no comment.
    expect(ghCalls()).toEqual(['pr view']);
    expect(existsSync(join(dir, 'comment.md'))).toBe(false);
  });

  it('a DIFFERENT session clearing the same PR goes through — the refusal is not a blanket one', () => {
    const r = run(REVIEWER);
    expect(r.status).toBe(0);
    expect(ghCalls()).toContain('pr edit');
    expect(ghCalls()).toContain('pr comment');
    // The durable record NAMES the clearer, and says nothing about unproven independence — it was proven.
    const comment = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(comment).toContain(`<!-- cleared-by-actor: ${REVIEWER} -->`);
    expect(comment).not.toMatch(/Independence NOT established/);
  });

  it('an UNSTAMPED PR (opened before #2844) still clears, but the record SAYS independence is unproven', () => {
    // Refusing here would strand every pre-#2844 PR with no way for a human to clear it. The mitigation is that
    // the record cannot stay silent — a reader must not infer independence from the absence of a note.
    const r = run(REVIEWER, 'Resolve #1: an older PR with no author stamp.\n');
    expect(r.status).toBe(0);
    const comment = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(comment).toMatch(/Independence NOT established/);
    expect(comment).toMatch(/authored-by-actor/);
    expect(comment).toContain(`<!-- cleared-by-actor: ${REVIEWER} -->`);
  });

  it('a `changes` BOUNCE is never blocked by the independence bar — a bounce lands nothing', () => {
    // the author, bouncing its own PR — allowed, it clears nothing
    const findings = join(dir, 'findings.md');
    writeFileSync(findings, 'the isolation claim does not hold');
    const r = runCli(['--to=changes', '--actor=an agent', `--body-file=${findings}`], { sessionId: AUTHOR });
    expect(r.status).toBe(0);
    expect(ghCalls()).toContain('pr edit');
    // And a bounce carries NO clearer stamp — there is no clearance to attribute.
    expect(readFileSync(join(dir, 'comment.md'), 'utf8')).not.toContain('cleared-by-actor');
  });

  // ── PR #1100 review, THE BLOCKER · the HUMAN CEREMONY is exempt ────────────────────────────────────────────
  // A subagent INHERITS its parent's CLAUDE_CODE_SESSION_ID, so the comparison above is SESSION-level and the
  // operator's own `/review` ceremony — which shells this CLI from inside the session that opened the PR — reads
  // as a self-clear. The first cut refused `clear-human` on that basis too (`stampsAcceptance` gated the refusal),
  // which meant NOTHING could be cleared through the sanctioned path, including the PR that introduced the guard.
  // These drive the REAL CLI on a REAL `review:human` PR and pin the exemption, its record, and its limits.
  const HUMAN_LABELS = ['review:human', 'review:pending', 'ready-to-merge'];
  const clearHuman = (sessionId, labels = HUMAN_LABELS) => runCli(
    ['--to=clear-human', `--expect-head=${SHA}`, '--actor=Nicolas', '--reason=clear it, I have reviewed it'],
    { sessionId, labels },
  );

  it('THE BLOCKER: the author\'s OWN session may run --to=clear-human on a review:human PR — ALLOWED', () => {
    const r = clearHuman(AUTHOR);
    expect(r.status).toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload.ok).toBe(true);
    // It actually swapped the label and posted the record — not a silent no-op dressed as success.
    expect(ghCalls()).toContain('pr edit');
    expect(ghCalls()).toContain('pr comment');
  });

  it('self-clear note says self-clear, not a human ceremony', () => {
    clearHuman(AUTHOR);
    const comment = readFileSync(join(dir, 'comment.md'), 'utf8');
    expect(comment).toContain('🧑 SELF-CLEAR, not an independent clearance (#2844). The clearing '
      + `actor is this PR's own author (${AUTHOR}) — a subagent inherits its parent's session id, so any clear `
      + 'run from the session that opened the PR reads as a self-clear. `--to=clear-human` is EXEMPT from '
      + 'the self-clear refusal that binds `--to=accepted`: it is refused unless there is a hold to clear, '
      + 'and it requires the explicit actor and the quoted reason above. This record does not show whether a '
      + 'human or an agent acting for one ran it. Read this as "the PR\'s own session cleared it through the '
      + 'sanctioned path", NOT as "a human ceremony cleared it" and NOT as "an independent reviewer cleared it".');
    expect(comment).not.toContain('HUMAN CEREMONY');
    // It names the actor whose session cleared it, and quotes the operator instruction verbatim (#2895).
    expect(comment).toContain(`<!-- cleared-by-actor: ${AUTHOR} -->`);
    expect(comment).toContain('clear it, I have reviewed it');
    // The WRONG record — the generic "could not be checked" warning — must NOT be what a reader sees here: this
    // clearance's independence was not unknown, it was known-absent and deliberately exempted.
    expect(comment).not.toMatch(/Independence NOT established/);
  });

  it('clear-human is STILL refused when the PR does not carry review:human — the exemption is narrow', () => {
    const r = clearHuman(AUTHOR, ['review:pending', 'ready-to-merge']);
    expect(r.status).not.toBe(0);
    const payload = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
    expect(payload.error).toMatch(/no review:human label/);
    // The posting identity is checked first; the pure decider then refuses without a write.
    expect(ghCalls()).toEqual(['api user', 'pr view']);
    expect(existsSync(join(dir, 'comment.md'))).toBe(false);
  });

  it('--to=accepted on that SAME review:human PR from the SAME session is still refused (#2439 intact)', () => {
    const r = runCli(['--to=accepted', '--actor=Nicolas'], { sessionId: AUTHOR, labels: HUMAN_LABELS });
    expect(r.status).not.toBe(0);
    expect(JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()).error).toMatch(/SELF-CLEAR REFUSED/);
    expect(ghCalls()).toEqual(['pr view']);
  });

  it('the refusal message names ONLY routes that work, and promises no escape that does not exist', () => {
    // The first cut said "hand the verdict to a different session, or let a human clear it" — and the human WAS
    // in that session, so the second half pointed at a shut door. The message must name the two live routes…
    const err = JSON.parse(run(AUTHOR).stdout.trim().split('\n').filter(Boolean).pop()).error;
    expect(err).toMatch(/--to=clear-human/);
    expect(err).toMatch(/review:human/);
    expect(err).toMatch(/DIFFERENT SESSION/);
    // …say plainly that no flag lifts it (there is no --force, and none is being invented)…
    expect(err).toMatch(/no --force/);
    // …and never advertise an env-var escape as sanctioned: unsetting the session id does not buy independence,
    // it only downgrades the record to "not established", so the message must not offer it as a way through.
    expect(err).not.toMatch(/env -u|unset|CLAUDE_CODE_SESSION_ID=/);
  });

  describe('observed review labels on the self-clear refusal', () => {
    const BASELINE_PREFIX = `SELF-CLEAR REFUSED — the clearing actor (${AUTHOR}) is the PR's author; the clearing agent must not `
      + "be the author (#2439, applying #2398's distinct-fresh-validator bar). Note that a subagent INHERITS its "
      + "parent's CLAUDE_CODE_SESSION_ID, so every agent spawned by the session that opened this PR is this same actor"
      + ' — nothing was changed (#2844). TWO ROUTES ACTUALLY CLEAR THIS PR, and neither is a '
      + 'flag on this command. (1) THE HUMAN CEREMONY: if the PR carries review:human or another hold, re-run with '
      + '--to=clear-human --expect-head=<full 40-hex head SHA> --actor=<name> --reason="<the operator instruction authorising it>" — that target is '
      + 'EXEMPT from this refusal and the durable comment records the clearance as a human ceremony; it is itself '
      + 'refused when there is no hold to clear. (2) A DIFFERENT SESSION: run the review, and this '
      + 'command, from a session that did not open the PR — its own session id is then the clearing actor and the '
      + 'independence bar is genuinely met. There is no --force.';
    const suffix = (r, a) => `Observed at read, labels only: review-status:reviewing=${r}, review:accepted=${a}. `
      + 'These labels do not show who is reviewing, that a verdict will follow, or that any hold is cleared.';
    const PINNED_ACCEPT = ['--to=accepted', `--expect-head=${SHA}`, `--expect-fingerprint=${'0'.repeat(64)}`, '--actor=test'];

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
      vi.stubEnv('HOME', dir);
    });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });

    // All PR, actor, referral, ledger, clock and cwd evidence is fixture-owned. No
    // branch ref is supplied: successful controls need no git/net-diff subprocess.
    function observeCli({ labels = ['review:pending'], state = {}, sessionId = AUTHOR,
      args = PINNED_ACCEPT, readFailure = false, runs = [] } = {}) {
      vi.stubEnv('CLAUDE_CODE_SESSION_ID', sessionId);
      const pr = { labels, body: BODY, headRefOid: SHA, headRefName: '', baseRefName: 'main',
        state: 'OPEN', comments: [], ...state };
      const provider = {
        readPrState: vi.fn(() => { if (readFailure) throw new Error('gh pr view failed: fixture PR unavailable'); return pr; }),
        readPostingIdentity: () => ({ login: 'chalbert', type: 'User', id: 760299 }),
        readLabels: () => pr.labels,
        setLabels: vi.fn(), postComment: vi.fn(),
      };
      const appendLedgerVerdict = vi.fn(() => ({ ok: true }));
      const appendApproval = vi.fn(() => ({ ok: true }));
      const chunks = [];
      const exit = vi.spyOn(process, 'exit').mockImplementation(code => {
        throw Object.assign(new Error('fixture exit'), { exitCode: code });
      });
      let exitCode;
      try {
        runReviewLabelCliRaw({ argv: ['1099', '--repo=o/n', ...args], provider,
          defaultActor: 'test', usage: 'test', allowClearHuman: true,
          buildComment: () => '# verdict', successResult: o => ({ ok: true, ...o }),
          refusalResult: ({ decision }) => ({ error: decision.reason }),
          emit: line => chunks.push(line),
          referralOptions: { readRuns: () => runs, readNetDiff: () => { throw new Error('unexpected diff read'); },
            cardReadable: () => false, env: {} },
          readGrantScope: () => null, readHumanOnlyHold: () => false,
          appendLedgerVerdict, appendApproval, closeConfirmRuns: () => ({ closed: [], failed: [] }),
          signalFix: () => {}, readTrialStore: () => ({ trials: [] }),
          fileApprovalPrevention: () => { throw new Error('unexpected prevention filing'); },
          findFiledApprovalPrevention: () => null,
        });
      } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
      finally { exit.mockRestore(); }
      expect(chunks).toHaveLength(1);
      return { exitCode, payload: JSON.parse(chunks[0]), provider, appendLedgerVerdict, appendApproval };
    }

    function expectRefusal(labels, reviewing, accepted) {
      const r = observeCli({ labels });
      expect(r.exitCode).toBe(1);
      expect(r.payload).toEqual({ error: BASELINE_PREFIX + (reviewing || accepted
        ? ' ' + suffix(reviewing ? 'yes' : 'no', accepted ? 'yes' : 'no') : ''),
        observedReview: { reviewing, accepted } });
      expect(r.provider.readPrState).toHaveBeenCalledTimes(1);
      expect(r.provider.setLabels).not.toHaveBeenCalled();
      expect(r.provider.postComment).not.toHaveBeenCalled();
      expect(r.appendLedgerVerdict).not.toHaveBeenCalled();
      expect(r.appendApproval).not.toHaveBeenCalled();
    }

    it('self-clear refusal reports the reviewing label', () => {
      expectRefusal(['review:pending', 'review-status:reviewing'], true, false);
    });
    it.each([REVIEW_LABELS.human, REVIEW_LABELS.heldMechanical, REVIEW_LABELS.changes])(
      'accepted label with hold %s is reported, nothing more', hold => {
        expectRefusal(['review:accepted', hold], false, true);
      });
    it('stale reviewing label reads as a label only', () => {
      expectRefusal(['review-status:reviewing'], true, false);
    });
    it('no review label leaves the text unchanged', () => {
      expectRefusal(['review:pending'], false, false);
    });
    it('both labels present produce exactly one observation sentence', () => {
      expectRefusal(['review-status:reviewing', { name: 'review:accepted' }], true, true);
    });
    it.each([
      [['x', null, { name: '' }, 'review-status:reviewing'], true, false],
      [['review-status:reviewing-x', 'Review:Accepted', { name: 'review:accepted ' }], false, false],
      [['review-status:reviewing', 'review:accepted'], true, true],
      [[{ name: 'review-status:reviewing' }, { name: 'review:accepted' }], true, true],
      [null, false, false], [undefined, false, false], ['review:accepted', false, false], [{}, false, false],
    ])('observedReviewLabels matches exact names in %j', (labels, reviewing, accepted) => {
      expect(observedReviewLabels(labels)).toEqual({ reviewing, accepted });
    });
    it.each(['referral hold', 'head mismatch', 'failed PR read', 'INVARIANT 2', 'non-open PR'])(
      'no field on another refusal: %s', outcome => {
        const options = {
          'referral hold': { runs: [{ repo: 'o/n', pr: 1099, head: SHA, persistenceFailed: true }] },
          'head mismatch': { state: { headRefOid: 'b'.repeat(40) } },
          'failed PR read': { readFailure: true },
          'INVARIANT 2': { sessionId: REVIEWER, labels: ['review:human'] },
          'non-open PR': { state: { state: 'MERGED' } },
        };
        const reasons = { 'referral hold': /mandatory referral hold/, 'head mismatch': /live head differs/,
          'failed PR read': /gh pr view failed/, 'INVARIANT 2': /human-ceremony-only/, 'non-open PR': /MERGED/ };
        const r = observeCli(options[outcome]);
        expect(r.exitCode).toBe(1);
        expect(r.payload.error).toMatch(reasons[outcome]);
        expect(r.payload).not.toHaveProperty('observedReview');
        expect(r.provider.setLabels).not.toHaveBeenCalled();
        expect(r.provider.postComment).not.toHaveBeenCalled();
        expect(r.appendLedgerVerdict).not.toHaveBeenCalled();
      });
    it.each(['independent accept', 'author clear-human'])('no field on a success: %s', outcome => {
      const r = observeCli(outcome === 'independent accept'
        ? { sessionId: REVIEWER, args: ['--to=accepted', '--actor=test'] }
        : { labels: ['review:human'], args: ['--to=clear-human', `--expect-head=${SHA}`,
          '--actor=operator', '--reason=fixture operator instruction'] });
      expect(r.exitCode).toBe(0);
      expect(r.payload.ok).toBe(true);
      expect(r.payload).not.toHaveProperty('observedReview');
      expect(r.provider.setLabels).toHaveBeenCalledTimes(1);
      expect(r.provider.postComment).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * A BOUNCE WITH NO FINDINGS IS UNACTIONABLE (#xd6moh1). `review:changes` tells the author to fix something and
 * the findings are the only place that says what; without them the drain parks the PR behind a hold nobody can
 * clear. Observed live on PR #1178, twice in one afternoon.
 *
 * Every refusal here lands through the `{"error":…}` JSON contract BEFORE the first `gh` call, so no network
 * and no mocking — the same in-process harness the clear-human preconditions use.
 */
describe('runReviewLabelCli — a changes verdict must carry its findings (#xd6moh1)', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => 'unused',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };

  // PATH points at an EMPTY directory, so `gh` cannot be found and no network is touched. That is enough for
  // every assertion here: the findings guard runs BEFORE the first gh call, so "the error is not the findings
  // error" proves the guard did not fire, whatever the run failed on afterwards.
  let noGhDir;
  beforeAll(() => { noGhDir = mkdtempSync(join(tmpdir(), 'review-label-nogh-')); });
  afterAll(() => { try { rmSync(noGhDir, { recursive: true, force: true }); } catch { /* best-effort */ } });

  function run(cfg) {
    const chunks = [];
    const realExit = process.exit.bind(process);
    const savedPath = process.env.PATH;
    process.env.PATH = noGhDir;
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = null;
    let threw = null;
    try { runReviewLabelCli({ ...CFG, emit: (line) => { chunks.push(String(line)); }, ...cfg }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else threw = e; }
    finally { process.exit = realExit; process.env.PATH = savedPath; }
    if (threw) throw threw;
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }

  const bounce = (extra = {}) => run({ argv: ['1178', '--repo=o/n', '--to=changes'], ...extra });

  it('REFUSES a changes verdict with no findings at all', () => {
    const { exitCode, payload } = bounce();
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/--to=changes requires the findings/);
    expect(payload.error).toMatch(/--body-file/);
  });

  // Whitespace-only is the same dead end as absent — the author still learns nothing.
  it('REFUSES a whitespace-only findings body', () => {
    const { exitCode, payload } = bounce({ verdictBody: '   \n\t\n  ' });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/requires the findings/);
  });

  it('lets a changes verdict WITH findings past the guard', () => {
    const { payload } = bounce({ verdictBody: 'the isolation claim is false: nothing sets cwd to a lane' });
    expect(payload.error ?? '').not.toMatch(/requires the findings/);
  });

  // THE ASYMMETRY IS THE POINT. An accept with no body is merely TERSE — the label already carries the whole
  // meaning, "nothing to do". Requiring one there would be a different, unasked-for change.
  it('does NOT touch --to=accepted — a terse accept still gets past this guard', () => {
    const { payload } = run({ argv: ['1178', '--repo=o/n', '--to=accepted'] });
    expect(payload.error ?? '').not.toMatch(/requires the findings/);
  });

  // `rearm` is the conveyor's hand-back to the fix agent, not a reviewer verdict, and carries no findings by
  // design — it re-arms a review rather than asking for a repair.
  it('does NOT touch the rearm target', () => {
    const { payload } = run({ argv: ['1178', '--repo=o/n'], fixedTo: 'rearm' });
    expect(payload.error ?? '').not.toMatch(/requires the findings/);
  });
});

/**
 * THE WRITE ARC, through the real `runReviewLabelCli` with a stub provider (#x8xf5rl).
 *
 * Everything above pins a PURE helper. Nothing before this reached `applySwap` / `postComment` or the branch
 * that chooses between them — there was no seam, so the #2964 ordering, which that file calls "the safety
 * property", had no test at all. It is the most consequential line in the review path: an orphan
 * `review:accepted` with no marker makes `acceptanceCoversHead` fail OPEN and the drain merges with the #2409
 * staleness gate disarmed.
 */
describe('the write arc and its #2964 ordering', () => {
  const CFG = {
    // Memory-store tests must never commit/push the running checkout. Real git tests override this.
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => '# verdict body',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };

  /** Records the ORDER of port calls. Reads answer from `labels`, so a test picks the branch by state. */
  function stubProvider({ labels = [], body = '', title = '', readPrFiles } = {}) {
    const calls = [];
    return {
      calls,
      name: 'stub',
      currentRepo: () => 'o/n',
      readPostingIdentity: () => ({ login: 'chalbert', type: 'User', id: 760299 }),
      readPrState: () => {
        calls.push('readPrState');
        return { labels: labels.map((name) => ({ name })), comments: [], headRefOid: 'a'.repeat(40), headRefName: 'lane/x', state: 'OPEN', body, title };
      },
      readLabels: () => { calls.push('readLabels'); return labels.map((name) => ({ name })); },
      setLabels: (_r, _p, spec) => { calls.push('setLabels'); calls.push(spec); },
      postComment: () => { calls.push('postComment'); },
      // PR #4631 round 11: every restamp reads the PR's formal reviews before it carries (a real provider always has this).
      readPrReviews: () => [],
      ...(readPrFiles ? { readPrFiles: (...args) => { calls.push('readPrFiles'); return readPrFiles(...args); } } : {}),
    };
  }

  const run = (provider, argv, config = {}) => {
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, emit: (l) => chunks.push(String(l)), provider, argv, ...config }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  };

  it('COMMENT FIRST when review:accepted is not already live — an orphan label would disarm #2409', () => {
    const p = stubProvider({ labels: ['review:pending'] });
    run(p, ['1048', '--repo=o/n', '--to=accepted', '--actor=op']);
    const order = p.calls.filter((c) => c === 'postComment' || c === 'setLabels');
    expect(order).toEqual(['postComment', 'setLabels']);
  });

  it('SWAP FIRST when it is already live — comment-first would freshen coverage of an unapplied accept', () => {
    const p = stubProvider({ labels: ['review:accepted'] });
    run(p, ['1048', '--repo=o/n', '--to=accepted', '--actor=op']);
    const order = p.calls.filter((c) => c === 'postComment' || c === 'setLabels');
    expect(order).toEqual(['setLabels', 'postComment']);
  });

  it('never hands the swap a label the PR does not carry', () => {
    const p = stubProvider({ labels: ['review:pending'] });
    run(p, ['1048', '--repo=o/n', '--to=accepted', '--actor=op']);
    const spec = p.calls.find((c) => c && typeof c === 'object' && 'add' in c);
    expect(spec.add).toBe('review:accepted');
    for (const rm of spec.remove) { expect(['review:pending']).toContain(rm); }
  });

  it('a REFUSED run performs no write at all — the refusal precedes the port', () => {
    const p = stubProvider({ labels: ['review:human'] });
    const { exitCode } = run(p, ['1048', '--repo=o/n', '--to=accepted', '--actor=op']);
    expect(exitCode).not.toBe(0);
    expect(p.calls).not.toContain('setLabels');
    expect(p.calls).not.toContain('postComment');
  });

  describe('automatic session-delegation trials (#3690)', () => {
    const triple = { provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix' };
    const author = '<!-- authored-by-actor: delegation-author -->';
    const body = `${author}\n${buildDelegationMarker(triple)}`;
    const argv = ['1048', '--repo=o/n', '--to=accepted', `--channel=${REVIEW_PR_CHANNEL}`];
    const seeded = () => Array.from({ length: 6 }, (_, i) => ({
      ...triple, dispatchKind: 'session-delegation', verifiedBy: 'independent-claude',
      outcome: 'landed', findings: i === 0 ? 'Caught a quoting error' : null,
      scoredAt: `2026-09-0${i + 1}T00:00:00.000Z`,
    }));
    function memIo(records = []) {
      let store = { version: 1, records };
      return {
        read: () => JSON.stringify(store),
        write: (_p, s) => { store = JSON.parse(s); },
        exists: () => true,
      };
    }
    beforeEach(() => {
      vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'independent-reviewer');
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

    it('records a real trial only after both acceptance writes, using the fetched title', () => {
      const p = stubProvider({ labels: ['review:pending'], body, title: 'Fix launch wrapper' });
      const io = memIo();
      const readTrialStore = vi.fn((passedIo) => {
        expect(passedIo).toBe(io);
        expect(p.calls).toContain('postComment');
        expect(p.calls).toContain('setLabels');
        expect(p.calls).not.toContain('readLabels');
        return readStore(passedIo);
      });
      const result = run(p, argv, { trialLogIo: io, readTrialStore });
      expect(result.exitCode).toBe(0);
      expect(result.payload.ok).toBe(true);
      expect(readTrialStore).toHaveBeenCalledTimes(1);
      expect(readStore(io).records).toHaveLength(1);
      expect(readStore(io).records[0]).toMatchObject({
        ...triple, dispatchKind: 'session-delegation', pr: 1048,
        verifiedBy: 'independent-claude', outcome: 'landed', findings: null,
        taskDescription: 'Fix launch wrapper',
      });
    });

    it('#4034 follow-up (card 4034b): stamps changedFiles from the provider\'s PR-files lookup', () => {
      const p = stubProvider({ labels: ['review:pending'], body, title: 'Fix launch wrapper', readPrFiles: () => ['scripts/a.mjs', 'scripts/b.mjs'] });
      const io = memIo();
      expect(run(p, argv, { trialLogIo: io }).exitCode).toBe(0);
      expect(p.calls).toContain('readPrFiles');
      expect(readStore(io).records[0].changedFiles).toEqual(['scripts/a.mjs', 'scripts/b.mjs']);
    });

    it('#4034 follow-up: a failed changed-files lookup still logs the trial, with changedFiles null (non-fatal)', () => {
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      const p = stubProvider({
        labels: ['review:pending'], body, title: 'Fix launch wrapper',
        readPrFiles: () => { throw new Error('gh api rate limited'); },
      });
      const io = memIo();
      expect(run(p, argv, { trialLogIo: io }).exitCode).toBe(0);
      expect(readStore(io).records).toHaveLength(1);
      expect(readStore(io).records[0].changedFiles).toBeNull();
      expect(stderr.mock.calls.flat().join('')).toContain('could not read PR #1048\'s changed files');
    });

    it('#4034 follow-up: a provider with no readPrFiles method (an older stub) still logs the trial, changedFiles null', () => {
      const p = stubProvider({ labels: ['review:pending'], body, title: 'Fix launch wrapper' });
      const io = memIo();
      expect(run(p, argv, { trialLogIo: io }).exitCode).toBe(0);
      expect(readStore(io).records[0].changedFiles).toBeNull();
    });

    it('#3949 fix (a): STILL appends to an already-graduated triple — logging must never stop at graduation, '
      + 'or a later confirmed miss on a graduated triple could never be recorded and rule 6\'s computed '
      + 'demotion would be unreachable', () => {
      const records = seeded();
      const io = memIo(records);
      const logTrialFn = vi.fn(logDelegationTrial);
      expect(run(stubProvider({ body }), argv, { trialLogIo: io, logTrialFn }).exitCode).toBe(0);
      expect(logTrialFn).toHaveBeenCalledTimes(1);
      const stored = readStore(io).records;
      expect(stored).toHaveLength(7);
      expect(stored.slice(0, 6)).toEqual(records);
      expect(stored[6]).toMatchObject({
        ...triple, dispatchKind: 'session-delegation', pr: 1048,
        verifiedBy: 'independent-claude', outcome: 'landed', findings: null,
      });
    });

    it('does not append a second session-delegation trial when the same PR is re-accepted', () => {
      const io = memIo();
      const readTrialStore = vi.fn(readStore);
      const logTrialFn = vi.fn(logDelegationTrial);
      expect(run(stubProvider({ body }), argv, { trialLogIo: io, readTrialStore, logTrialFn }).exitCode).toBe(0);
      const records = readStore(io).records;
      expect(records).toHaveLength(1);
      readTrialStore.mockClear();
      logTrialFn.mockClear();
      const write = vi.spyOn(io, 'write');
      expect(run(stubProvider({ body, labels: ['review:accepted'] }), argv,
        { trialLogIo: io, readTrialStore, logTrialFn }).exitCode).toBe(0);
      expect(readStore(io).records).toEqual(records);
      expect(readTrialStore).toHaveBeenCalledTimes(1);
      expect(logTrialFn).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    });

    it.each([
      { pr: 1049, dispatchKind: 'session-delegation' },
      { pr: 1048, dispatchKind: 'conflict-resolution' },
      // #3949 fix (b)/dedup — a PRIOR `changes` round (outcome `reworked`) on this SAME pr must not block a
      // later `accepted` round (outcome `landed`): the dedup key is `(pr, outcome)`, not bare `pr`, precisely
      // so a confirmed miss and its later clean landing are BOTH recorded.
      { pr: 1048, dispatchKind: 'session-delegation', outcome: 'reworked', findings: 'round 1 finding', informative: true },
    ])('still logs with a prior trial for $pr / $dispatchKind / $outcome', (prior) => {
      const records = [{ ...seeded()[0], ...prior }];
      const io = memIo(records);
      const readTrialStore = vi.fn(readStore);
      const logTrialFn = vi.fn(logDelegationTrial);
      expect(run(stubProvider({ body }), argv, { trialLogIo: io, readTrialStore, logTrialFn }).exitCode).toBe(0);
      expect(readTrialStore).toHaveBeenCalledTimes(1);
      expect(logTrialFn).toHaveBeenCalledTimes(1);
      expect(readStore(io).records).toHaveLength(2);
      expect(readStore(io).records[0]).toEqual(records[0]);
      expect(readStore(io).records[1]).toMatchObject({ ...triple, pr: 1048, dispatchKind: 'session-delegation' });
    });

    it.each([{ records: [] }, { records: seeded() }])('does not read or log trials for Claude-native work', ({ records }) => {
      const io = memIo(records);
      const readTrialStore = vi.fn(readStore);
      const logTrialFn = vi.fn(logDelegationTrial);
      expect(run(stubProvider({ body: author }), argv, { trialLogIo: io, readTrialStore, logTrialFn }).exitCode).toBe(0);
      expect(readStore(io).records).toEqual(records);
      expect(readTrialStore).not.toHaveBeenCalled();
      expect(logTrialFn).not.toHaveBeenCalled();
    });

    it.each([null, 'manual /review', 'rearm-review', 'reconcile-finding', 'fake-review-pr-thing'])('does not log through channel %j', (channel) => {
      const io = memIo();
      const readTrialStore = vi.fn(readStore);
      const logTrialFn = vi.fn(logDelegationTrial);
      const args = argv.slice(0, 3).concat(channel === null ? [] : [`--channel=${channel}`]);
      expect(run(stubProvider({ body }), args, { trialLogIo: io, readTrialStore, logTrialFn }).exitCode).toBe(0);
      expect(readStore(io).records).toEqual([]);
      expect(readTrialStore).not.toHaveBeenCalled();
      expect(logTrialFn).not.toHaveBeenCalled();
    });

    it.each([
      '<!-- delegation: provider=codex model=gpt-6-astra taskType=invalid -->',
      '<!-- delegation: provider=codex taskType=bugfix -->',
      `${buildDelegationMarker(triple)}\n${buildDelegationMarker({ ...triple, model: 'other' })}`,
    ])('completes acceptance without logging malformed/ambiguous metadata: %s', (marker) => {
      const p = stubProvider({ labels: ['review:pending'], body: `${author}\n${marker}` });
      const io = memIo();
      expect(run(p, argv, { trialLogIo: io }).exitCode).toBe(0);
      expect(p.calls).toContain('postComment');
      expect(p.calls).toContainEqual({ add: 'review:accepted', remove: ['review:pending'] });
      expect(readStore(io).records).toEqual([]);
    });

    it.each(['clear-human', 'rearm', 'restamp'])('does not log target %s even on the review-pr channel', (to) => {
      const io = memIo();
      const labels = to === 'clear-human' ? ['review:human'] : to === 'restamp' ? ['review:accepted'] : ['review:changes'];
      const args = ['1048', '--repo=o/n', `--channel=${REVIEW_PR_CHANNEL}`, '--actor=operator', '--reason=Repair needed',
        ...(to === 'clear-human' ? [`--expect-head=${'a'.repeat(40)}`] : [])];
      const config = { fixedTo: to, allowClearHuman: true, verdictBody: 'Repair needed', trialLogIo: io };
      expect(run(stubProvider({ labels, body }), args, config).exitCode).toBe(0);
      expect(readStore(io).records).toEqual([]);
    });

    describe('#3949 fix (b): a `changes` verdict on the review-pr channel IS logged — the confirmed-miss hook', () => {
      it('logs outcome `reworked` with a findings summary carrying the count, and `informative: true`, when '
        + 'the write-up renders a non-zero Findings heading', () => {
        const io = memIo();
        const verdictBody = '### Findings (2)\n- one\n- two\n';
        const args = ['1048', '--repo=o/n', '--to=changes', `--channel=${REVIEW_PR_CHANNEL}`];
        expect(run(stubProvider({ labels: ['review:pending'], body }), args, { trialLogIo: io, verdictBody }).exitCode).toBe(0);
        const records = readStore(io).records;
        expect(records).toHaveLength(1);
        expect(records[0]).toMatchObject({
          ...triple, dispatchKind: 'session-delegation', pr: 1048,
          verifiedBy: 'independent-claude', outcome: 'reworked', informative: true,
        });
        expect(records[0].findings).toContain('2 finding');
      });

      it('logs `informative: true` with a generic findings note when the write-up carries no rendered heading '
        + '(a hand-written body) — unknown finding count is never treated as a known zero', () => {
        const io = memIo();
        const args = ['1048', '--repo=o/n', '--to=changes', `--channel=${REVIEW_PR_CHANNEL}`];
        const verdictBody = 'Please rework the error handling before this can land.';
        expect(run(stubProvider({ labels: ['review:pending'], body }), args, { trialLogIo: io, verdictBody }).exitCode).toBe(0);
        const records = readStore(io).records;
        expect(records).toHaveLength(1);
        expect(records[0]).toMatchObject({ outcome: 'reworked', informative: true });
      });

      it('logs `informative: false` only when the write-up asserts a KNOWN zero finding count and states a '
        + 'reason (never a defect) — a `> ` quoted reason with the rendered `Findings (0)` heading', () => {
        const io = memIo();
        const verdictBody = '### Findings (0)\n_No findings._\n\n> please rebase onto latest main\n';
        const args = ['1048', '--repo=o/n', '--to=changes', `--channel=${REVIEW_PR_CHANNEL}`];
        expect(run(stubProvider({ labels: ['review:pending'], body }), args, { trialLogIo: io, verdictBody }).exitCode).toBe(0);
        const records = readStore(io).records;
        expect(records).toHaveLength(1);
        expect(records[0]).toMatchObject({ outcome: 'reworked', informative: false });
      });

      it('a graduated triple STILL logs its confirmed miss — this is the row that makes demotion computable', () => {
        const records = seeded();
        const io = memIo(records);
        const args = ['1048', '--repo=o/n', '--to=changes', `--channel=${REVIEW_PR_CHANNEL}`];
        expect(run(stubProvider({ labels: ['review:pending'], body }), args, { trialLogIo: io, verdictBody: '### Findings (1)\n- x\n' }).exitCode).toBe(0);
        const stored = readStore(io).records;
        expect(stored).toHaveLength(7);
        expect(stored[6]).toMatchObject({ ...triple, pr: 1048, outcome: 'reworked', informative: true });
      });

      it('never logs a forbidden taskType (self-fix/other, #3801 Fork 2) on a `changes` verdict either', () => {
        const forbiddenBody = `${author}\n${buildDelegationMarker({ ...triple, taskType: 'self-fix' })}`;
        const io = memIo();
        const args = ['1048', '--repo=o/n', '--to=changes', `--channel=${REVIEW_PR_CHANNEL}`];
        expect(run(stubProvider({ labels: ['review:pending'], body: forbiddenBody }), args,
          { trialLogIo: io, verdictBody: '### Findings (1)\n- x\n' }).exitCode).toBe(0);
        expect(readStore(io).records).toEqual([]);
      });
    });

    it('uses the PR number when the title is missing', () => {
      const io = memIo();
      expect(run(stubProvider({ body }), argv, { trialLogIo: io }).exitCode).toBe(0);
      expect(readStore(io).records[0].taskDescription).toBe('PR #1048');
    });

    it.each(['read', 'log', 'write'])('keeps acceptance successful on a trial %s failure', (failure) => {
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      const io = memIo();
      const fail = () => { throw new Error('trial storage unavailable'); };
      const config = { trialLogIo: io };
      if (failure === 'read') config.readTrialStore = fail;
      if (failure === 'log') config.logTrialFn = fail;
      if (failure === 'write') io.write = fail;
      const p = stubProvider({ body });
      expect(run(p, argv, config).exitCode).toBe(0);
      expect(p.calls).toContain('postComment');
      expect(p.calls).toContain('setLabels');
      expect(readStore(io).records).toEqual([]);
      expect(stderr.mock.calls.flat().join('')).toContain('delegation trial append failed (#3690/#3949, non-fatal)');
    });

    it.each(['postComment', 'setLabels'])('does not log when acceptance write %s fails', (method) => {
      const io = memIo();
      const p = stubProvider({ body });
      p[method] = () => { throw new Error('forge unavailable'); };
      const logTrialFn = vi.fn(logDelegationTrial);
      expect(run(p, argv, { trialLogIo: io, logTrialFn }).exitCode).not.toBe(0);
      expect(logTrialFn).not.toHaveBeenCalled();
      expect(readStore(io).records).toEqual([]);
    });

    describe('against real local and bare remote git fixtures', () => {
      let repo, remote;
      const path = 'scripts/conveyor/run-scorecards.json';
      const pushIfGreenPath = join(dirname(fileURLToPath(import.meta.url)), '../push-if-green.mjs');
      const gateTests = [
        'scripts/__tests__/review-set-label.test.mjs',
        'scripts/conveyor/__tests__/run-scorecard-store.test.mjs',
        'scripts/conveyor/__tests__/log-delegation-trial.test.mjs',
      ];
      const git = (...args) => execFileSync('git', args, {
        cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      const append = () => logDelegationTrial({
        ...triple, pr: 1048, taskDescription: 'Fix launch wrapper', outcome: 'landed',
        verifiedBy: 'independent-claude', findings: null,
      }, { path: join(repo, path) });

      beforeEach(() => {
        repo = mkdtempSync(join(tmpdir(), 'delegation-trial-local-'));
        remote = mkdtempSync(join(tmpdir(), 'delegation-trial-remote-'));
        git('init', '-q', '-b', 'main');
        git('config', 'user.email', 'test@test');
        git('config', 'user.name', 'Test');
        git('config', 'commit.gpgsign', 'false');
        const sourceRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
          cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8',
        }).trim();
        // Exercise the real hook and its complete dependency graph from the fixture's own cwd.
        // No POC registry is copied: the real prototype guard reads an empty registry and allows.
        const hookFiles = [
          '.githooks/pre-push',
          'scripts/guard-git-push.mjs',
          'scripts/lib/lane-lease.mjs',
          'scripts/guard-prototype-tracker.mjs',
          'scripts/lib/poc-branches.mjs',
          'scripts/lib/constellation-repos.mjs',
          'scripts/lib/repo-names.mjs',
          'scripts/lib/prototype-tracker-data.mjs',
          'scripts/backlog/task-agreement.mjs',
          'scripts/lib/local-date.mjs',
        ];
        for (const file of hookFiles) {
          mkdirSync(dirname(join(repo, file)), { recursive: true });
          copyFileSync(join(sourceRoot, file), join(repo, file));
        }
        chmodSync(join(repo, '.githooks/pre-push'), 0o755);
        git('config', 'core.hooksPath', join(repo, '.githooks'));
        mkdirSync(join(repo, 'scripts/conveyor'), { recursive: true });
        writeFileSync(join(repo, path), '{"version":1,"records":[]}\n');
        // A real npm subprocess exercises the gate transport without recursively running this suite.
        // Keep evidence under .git so neither the commit pathspec nor clean-tree assertions hide it.
        writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'node fixture-gate.mjs' } }));
        writeFileSync(join(repo, 'fixture-gate.mjs'), `
          import { writeFileSync, existsSync } from 'node:fs';
          import { deepStrictEqual } from 'node:assert';
          deepStrictEqual(process.argv.slice(2), ${JSON.stringify(gateTests)});
          writeFileSync('.git/gate-args.json', JSON.stringify(process.argv.slice(2)));
          console.log('fixture gate stdout: must not contaminate the JSON result');
          process.exit(existsSync('.git/gate-red') ? 1 : 0);
        `);
        git('add', '--', path, ...hookFiles, 'package.json', 'fixture-gate.mjs');
        git('commit', '-qm', 'seed scorecard store');
        git('init', '-q', '--bare', remote);
        git('remote', 'add', 'origin', remote);
        execFileSync('git', ['push', 'origin', 'main'], {
          cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, MAIN_PUSH_OK: '1' },
        });
      });
      afterEach(() => {
        rmSync(repo, { recursive: true, force: true });
        rmSync(remote, { recursive: true, force: true });
      });

      it('the REAL pre-push hook rejects an unauthorized main push and allows MAIN_PUSH_OK=1 (#2313 review bounce #3 regression guard)', () => {
        const remoteHead = git(`--git-dir=${remote}`, 'rev-parse', 'main');
        append();
        git('commit', '-qm', 'add trial for hook regression', '--', path);
        const localHead = git('rev-parse', 'HEAD');
        expect(localHead).not.toBe(remoteHead);
        const env = { ...process.env };
        delete env.MAIN_PUSH_OK;
        delete env.PROTOTYPE_TRACKER_PUSH_OK;
        const options = { cwd: repo, encoding: 'utf8', env };
        const rejected = spawnSync('git', ['push', 'origin', 'main'], options);
        expect(rejected.error).toBeUndefined();
        expect(rejected.status).toBe(1);
        expect(rejected.stderr).toContain('pre-push BLOCKED: a push targets `main`');
        expect(git(`--git-dir=${remote}`, 'rev-parse', 'main')).toBe(remoteHead);

        const allowed = spawnSync('git', ['push', 'origin', 'main'], {
          ...options, env: { ...env, MAIN_PUSH_OK: '1' },
        });
        expect(allowed.error).toBeUndefined();
        expect(allowed.status).toBe(0);
        expect(git(`--git-dir=${remote}`, 'rev-parse', 'main')).toBe(localHead);
      });

      it('pushes exactly --sha even when a later unrelated commit has advanced local main', () => {
        append();
        git('commit', '-qm', 'trial commit (the ONE we intend to publish)', '--', path);
        const intendedSha = git('rev-parse', 'HEAD');
        writeFileSync(join(repo, 'later-unrelated.txt'), 'later\n');
        git('add', '--', 'later-unrelated.txt');
        git('commit', '-qm', 'a LATER unrelated commit that must NOT be published');
        const laterSha = git('rev-parse', 'HEAD');
        const out = execFileSync(process.execPath, [
          pushIfGreenPath, `--repo=${repo}`, `--sha=${intendedSha}`,
          `--gate=npm run test:unit -- ${gateTests.join(' ')}`, '--json',
        ], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MAIN_PUSH_OK: '1' } });
        expect(JSON.parse(out)).toMatchObject({ pushed: true, gate: 'green' });
        expect(git(`--git-dir=${remote}`, 'rev-parse', 'main')).toBe(intendedSha);
        expect(git('rev-parse', 'main')).toBe(laterSha);
        expect(() => git(`--git-dir=${remote}`, 'show', 'main:later-unrelated.txt')).toThrow();
        const store = JSON.parse(git(`--git-dir=${remote}`, 'show', `main:${path}`));
        expect(store.records).toHaveLength(1);
        expect(store.records[0]).toMatchObject({ ...triple, pr: 1048, outcome: 'landed' });
      });

      it.each(['missing', 'unrelated'])('refuses a %s --sha before gating or pushing', (kind) => {
        const remoteHead = git(`--git-dir=${remote}`, 'rev-parse', 'main');
        const sha = kind === 'missing' ? 'not-a-commit' : git('commit-tree', 'HEAD^{tree}', '-m', 'unrelated root');
        const result = spawnSync(process.execPath, [
          pushIfGreenPath, `--repo=${repo}`, `--sha=${sha}`,
          `--gate=npm run test:unit -- ${gateTests.join(' ')}`, '--json',
        ], { cwd: repo, encoding: 'utf8', env: { ...process.env, MAIN_PUSH_OK: '1' } });
        expect(result.status).toBe(3);
        expect(JSON.parse(result.stdout)).toMatchObject({
          pushed: false, gate: 'skipped', reason: kind === 'missing' ? 'no-such-sha' : 'sha-not-on-branch',
        });
        expect(existsSync(join(repo, '.git/gate-args.json'))).toBe(false);
        expect(git(`--git-dir=${remote}`, 'rev-parse', 'main')).toBe(remoteHead);
      });
    });
  });

});

/**
 * `restamp` (#x5e2ldj) — CARRY an acceptance across a head the drain itself moved.
 *
 * THE LOOP IT ENDS, measured on PR #1445 on 2026-08-19: a clearance landed at 13:06:48 and the drain rebased
 * that lane onto the newly-merged main a minute later. The rebase is content-preserving, but a rebase onto a
 * moved base can change the context-RUN LENGTHS the contribution digest keeps, so the markers went stale and
 * `review:human` was re-parked — on the PR the drain was itself about to land. Clear, rebase, re-park, repeat.
 *
 * `we:scripts/lib/review-escalation.mjs` names this fix in its POSITION section: the drain KNOWS it produced
 * the rebase, so it can re-stamp rather than leave a gate to re-derive what it already knew.
 *
 * WHAT MAKES IT SAFE IS EVERY WAY IT REFUSES. It moves no label; it can only ever carry an acceptance that is
 * already live. The tests below are mostly refusals for that reason — a `restamp` that could CREATE an
 * acceptance would be a strictly worse `accepted`: one that skips INVARIANT 2, skips #2844's independence
 * check, and claims a review nobody ran.
 */
describe('decideSetLabel — restamp carries an acceptance, and can do nothing else', () => {
  const decide = (currentLabels) => decideSetLabel({ to: 'restamp', currentLabels });

  it('ALLOWS the one case it exists for: a live review:accepted, nothing contradicting it', () => {
    const d = decide(['review:accepted']);
    expect(d.allowed).toBe(true);
    expect(d.reason).toMatch(/no review was re-run/);
  });

  it('moves NO label — the label set was already right; only the markers went stale', () => {
    const d = decide(['review:accepted', 'ready-to-merge']);
    expect(d.removeLabels).toEqual([]);
    expect(d.addLabel).toBe('review:accepted');   // already present: the swap is a no-op by construction
  });

  it('REFUSES with no acceptance to carry — it may never manufacture one', () => {
    for (const labels of [[], ['review:pending'], ['review:changes'], ['ready-to-merge']]) {
      const d = decide(labels);
      expect(d.allowed).toBe(false);
      expect(d.reason).toMatch(/no acceptance to carry/);
    }
  });

  it('REFUSES on an uncleared review:human — a rebase must not complete a gate-self acceptance', () => {
    const d = decide(['review:accepted', 'review:human']);
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/gate-self/);
  });

  it('REFUSES the contradictory accepted+changes pair rather than resolving it (#2974)', () => {
    // `accepted` strips a stale `changes` because a reviewer just decided. A re-stamp decides nothing, so
    // resolving the contradiction in the acceptance's favour would be this target inventing a verdict.
    const d = decide(['review:accepted', 'review:changes']);
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/re-review the PR/);
  });

  it('is in the closed target set, so every totality sweep covers it', () => {
    expect(REVIEW_LABEL_TARGETS).toContain('restamp');
  });
});

/**
 * The RE-STAMP heading (#x5e2ldj, caught by the review of PR #1482 as a blocker).
 *
 * The heading ternary was not extended for the new target, so a re-stamped ACCEPTANCE fell through to the
 * BOUNCE arm and announced itself as "🔁 review — changes requested". A durable comment that states the
 * opposite of what happened is worse than no comment: the label said accepted, the comment said bounced, and a
 * reader would have believed the prose.
 */
describe('buildVerdictComment — a re-stamp says what it is', () => {
  const build = (to) => buildVerdictComment({ to, actor: 'drain', headSha: 'f5bc7940', reason: 'r', body: '' });

  it('does NOT render a re-stamp as a bounce', () => {
    expect(build('restamp')).not.toContain('changes requested');
  });

  it('does NOT render a re-stamp as a fresh accept either — no review was run', () => {
    const out = build('restamp');
    expect(out).toContain('re-stamped');
    expect(out).toMatch(/no new review/i);
  });

  it('leaves the three headings it already had exactly as they were', () => {
    expect(build('accepted')).toContain('✅ review — accepted');
    expect(build('changes')).toContain('🔁 review — changes requested');
    expect(build('clear-human')).toContain('cleared via the sanctioned path');
  });
});

/**
 * #x9krtkb — THE LOOP: a human clears `review:human`, the drain rebases (content-preserving), the restamp
 * carries `reviewed-sha`/`reviewed-diff`/`reviewed-contribution` forward but not `cleared-human`, and the next
 * drain pass's anti-test-gaming gate sees no human coverage for the new head and re-parks `review:human` — on a
 * PR a human had JUST cleared. Measured live on PR #2572 (web-everything/web-everything), 2026-09-24.
 *
 * `buildVerdictComment`'s half of the fix: given the caller's own proof (`humanClearance`, computed by
 * `decideRestampHumanClearance` below), does the RENDERED restamp comment actually carry the marker forward,
 * bound to the NEW head — and does a PLAIN restamp (no `humanClearance`) stay exactly as it was before this
 * item, i.e. render nothing human-shaped at all.
 */
describe('buildVerdictComment — a restamp carries a human clearance forward (#x9krtkb)', () => {
  const NEW_HEAD = '1f27fd19f6841d9df5c9f8ce7b4b4f3b8319bc54';
  const OLD_SHA = 'f1dbbc3170b7dcbabf6c3ea19c469e3c636231b6';

  it('a PLAIN restamp (no humanClearance) renders no cleared-human marker — unchanged from before this item', () => {
    const out = buildVerdictComment({ to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64) });
    expect(out).not.toContain('cleared-human');
    expect(parseOperatorClearance([{ body: out }])).toBe(null);
  });

  it('a restamp WITH a proven humanClearance stamps cleared-human, bound to the NEW head', () => {
    const out = buildVerdictComment({
      to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64),
      humanClearance: { actor: 'chalbert', sha: OLD_SHA, sourceId: 'IC_original' },
    });
    // The marker names the ORIGINAL clearer, not the restamping actor ("drain").
    expect(out).toContain(buildClearedHumanMarker('chalbert'));
    expect(parseOperatorClearance([{ body: out }])).toEqual({ actor: 'chalbert' });
    // The SHA marker it stamps is the NEW head — this comment vouches for THIS tree, and
    // `parseLatestHumanClearedSha` (which binds reviewed-sha + cleared-human to the SAME comment) must read
    // the marker as covering the new head, never the pre-rebase one it was originally granted against.
    const source = { id: 'IC_original', author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: buildVerdictComment({
      to: 'clear-human', actor: 'chalbert', headSha: OLD_SHA, reviewedDiff: 'd'.repeat(64),
    }) };
    expect(parseLatestHumanClearedSha([source, { body: out, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBe(NEW_HEAD.toLowerCase());
  });

  it('R706 — an unproven restamp omits cleared-from and is refused by the parser', () => {
    const body = buildVerdictComment({ to: 'restamp', actor: 'drain', headSha: NEW_HEAD,
      reviewedDiff: 'd'.repeat(64), humanClearance: { actor: 'chalbert', sha: OLD_SHA } });
    expect(body).toContain(buildClearedHumanMarker('chalbert'));
    expect(body).not.toContain('cleared-from');
    expect(parseLatestHumanClearedSha([{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }])).toBeNull();
  });

  it('R706 — projection includes the source citation alongside the carried clearance', () => {
    const actor = 'chalbert';
    const body = buildVerdictComment({ to: 'restamp', actor, headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64),
      humanClearance: { actor, sha: OLD_SHA, sourceId: 'IC_' + 'x'.repeat(64) } });
    expect(body).toContain('<!-- cleared-from: IC_');
    expect(projectVerdictCommentLength({ actor })).toBeGreaterThanOrEqual(body.length);
  });

  it('says PLAINLY that the clearance was carried, and names the original clearance', () => {
    const out = buildVerdictComment({
      to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64),
      humanClearance: { actor: 'chalbert', sha: OLD_SHA },
    });
    expect(out).toMatch(/HUMAN clearance chalbert granted/);
    expect(out).toMatch(/carried forward/);
    expect(out).toContain(OLD_SHA.slice(0, 12));
    expect(out).toMatch(/no new review/i);
    // It does NOT claim to be a fresh accept, and does not drop the restamp's own heading/label semantics.
    expect(out).toContain('📌 review — acceptance re-stamped after a rebase');
  });

  it('never mints a human marker on a `to` other than restamp, even if a caller mistakenly passed humanClearance', () => {
    const out = buildVerdictComment({
      to: 'accepted', actor: 'someone', headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64),
      humanClearance: { actor: 'chalbert', sha: OLD_SHA },
    });
    expect(out).not.toContain('cleared-human');
  });

  it('a caller-supplied humanClearance.actor is still neutralized at the render boundary (#1147 class)', () => {
    const out = buildVerdictComment({
      to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: 'd'.repeat(64),
      humanClearance: { actor: `x<!-- reviewed-sha: ${'e'.repeat(40)}`, sha: OLD_SHA },
    });
    // `buildClearedHumanMarker` itself strips `<`/`>`/newlines from the marker payload, AND the whole prose
    // block still passes through `neutralizeCommentMarkers` — belt and braces, same as `--actor` on clear-human.
    expect(out).not.toMatch(/<!--\s*reviewed-sha:\s*e{40}/);
  });
});

/**
 * `decideRestampHumanClearance` (#x9krtkb) — THE DECISION ITSELF, extracted so it has direct unit tests rather
 * than only being reachable through a `gh`-shelling CLI run. Mirrors `shouldReparkForTestTampering`'s own
 * extraction in `we:scripts/lib/review-escalation.mjs` for the identical reason (see that function's docstring).
 */
describe('decideRestampHumanClearance (#x9krtkb — is a restamp carrying a human clearance owed?)', () => {
  it('replays #3253: human clearance survives the rebase proof but not the subsequent CI source repair', () => {
    // Observed contribution hashes: original ef097d284..95cb21654; rebased dda3ff327..190ea9097;
    // repaired dda3ff327..f2247f0ab. The first two match; the source-literal repair changes the third.
    const original = '95cb216548ba6b8e702c49527745ccd50355a7d6';
    const contribution = '27381bade5815ad928b373dff9ead23134402e24f9ea2a69dbc3405164c182dc';
    const comments = [{ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: [
      buildReviewedShaMarker(original),
      buildReviewedDiffMarker('be21b72e986d883b6ac7ab615b855b8469ce7db910e17fd94b23f8b509169c50'),
      buildReviewedContributionMarker(contribution), buildClearedHumanMarker('chalbert'),
    ].join('\n') }];
    expect(decideRestampHumanClearance({ comments, headSha: '190ea9097', headDiff: contribution }))
      .toEqual({ actor: 'chalbert', sha: original });
    expect(decideRestampHumanClearance({ comments,
      headSha: 'f2247f0abf422ce9259b71e418098f8b9da8d942',
      headDiff: '95b268fd31b4879c6c278f72e6a69862e717509aeeb0ce50e0da1aa06a3ec9a6',
    })).toBeNull();
    const cleared = decideSetLabel({ to: 'clear-human', currentLabels: ['review:human'], reason: 'I approve' });
    expect(cleared.addLabel).toBe('review:accepted');
    const rearmed = decideSetLabel({ to: 'rearm', currentLabels: [cleared.addLabel], requireLive: 'accepted' });
    expect(rearmed.addLabel).toBe('review:pending');
    expect(rearmed.rearmFrom).toBe('review:accepted');
    expect(rearmed.removeLabels).toContain('review:accepted');
  });

  const NEW_HEAD = '1f27fd19f6841d9df5c9f8ce7b4b4f3b8319bc54';
  const HUMAN_SHA = 'f1dbbc3170b7dcbabf6c3ea19c469e3c636231b6';
  const DIFF = 'd'.repeat(64);
  const CONTRIB = 'c'.repeat(64);

  // #4140 — `author` matches the real shape: this comment is what the drain's own restamp/accept posts under
  // its own automation credential, and `parseReviewedSha`/`parseReviewedDiff` now require a trusted author.
  const humanClearedComment = (sha = HUMAN_SHA, diff = DIFF, contrib = CONTRIB) => ({
    id: 'IC_original',
    body: [
      buildReviewedShaMarker(sha), buildReviewedDiffMarker(diff), buildReviewedContributionMarker(contrib),
      buildClearedHumanMarker('chalbert'),
    ].join('\n'),
    author: { login: 'chalbert', ...gqlAccount('chalbert') },
  });
  const plainAcceptComment = (sha = HUMAN_SHA, diff = DIFF, contrib = CONTRIB) => ({
    body: [buildReviewedShaMarker(sha), buildReviewedDiffMarker(diff), buildReviewedContributionMarker(contrib)].join('\n'),
    author: { login: 'web-everything', ...gqlAccount('web-everything') },
  });

  // THE CASE #2572 SHOULD HAVE HIT: a human clearance whose content survives the drain's own rebase byte-for-
  // byte (the diff fingerprint is unchanged — `acceptanceCoversHead`'s content-equivalence escape proves it).
  it('carries the clearance forward when the latest accept was human-cleared AND the content is unchanged', () => {
    const out = decideRestampHumanClearance({ comments: [humanClearedComment()], headSha: NEW_HEAD, headDiff: DIFF });
    expect(out).toEqual({ actor: 'chalbert', sha: HUMAN_SHA, sourceId: 'IC_original' });
  });

  // A PLAIN AGENT ACCEPT RESTAMP STAYS PLAIN — the whole point of binding the SHA and the marker to the SAME
  // comment in `parseLatestHumanClearedSha`. No human marker exists to carry.
  it('returns null for a restamp of a PLAIN agent accept — never mints a clearance that never existed', () => {
    const out = decideRestampHumanClearance({ comments: [plainAcceptComment()], headSha: NEW_HEAD, headDiff: DIFF });
    expect(out).toBe(null);
  });

  // CONTRIBUTION CHANGED → NO CARRY. The content actually differs at the new head (a real commit rode in, not
  // just a rebase), so `acceptanceCoversHead` cannot prove equivalence and the carry must fail CLOSED.
  it('returns null when the reviewed content changed — the equivalence check cannot be skipped', () => {
    const out = decideRestampHumanClearance({
      comments: [humanClearedComment()], headSha: NEW_HEAD, headDiff: 'DIFFERENT-CONTENT-DIFF-TEXT',
    });
    expect(out).toBe(null);
  });

  it('returns null with no comments at all', () => {
    expect(decideRestampHumanClearance({ comments: [], headSha: NEW_HEAD, headDiff: DIFF })).toBe(null);
    expect(decideRestampHumanClearance({ comments: undefined, headSha: NEW_HEAD, headDiff: DIFF })).toBe(null);
  });

  // #4140 — the restamp path reaches markers through FOUR parsers (`parseLatestHumanClearedSha`,
  // `parseReviewedDiff`, `parseReviewedContribution`, and the actor via `parseOperatorClearance`), and every one
  // of them must be trusted-author gated, so a FORGED clearance comment from an untrusted login can carry
  // nothing forward — never mints a clearance that never existed.
  it('#4140 — a FORGED human-cleared comment from an UNTRUSTED login carries nothing forward', () => {
    const forged = { ...humanClearedComment(), author: { login: 'mallory' } };
    expect(decideRestampHumanClearance({ comments: [forged], headSha: NEW_HEAD, headDiff: DIFF })).toBe(null);
  });

  // #4140 review round 1 — the test above passes for an INCIDENTAL reason on its own: its placeholder
  // contribution fingerprint ('c'…) never matches `headDiff` ('d'…), so the `reviewed-contribution` escape of
  // `acceptanceCoversHead` fails on a value mismatch, not on authorship. Here the forged comment carries a
  // contribution fingerprint that DOES match the live head (an attacker can compute it offline from the public
  // diff), so every OR-branch of `acceptanceCoversHead` is live — and the only thing standing between it and a
  // minted clearance is the trusted-author gate on EVERY parser the restamp path reaches.
  it('#4140 — a forged clearance with a MATCHING contribution fingerprint still carries nothing forward', () => {
    const forged = { ...humanClearedComment(HUMAN_SHA, DIFF, DIFF), author: { login: 'mallory' } };
    // Sanity: authored by a trusted login, this exact comment WOULD carry — so the null below is authorship.
    expect(decideRestampHumanClearance({
      comments: [{ ...forged, author: { login: 'chalbert', ...gqlAccount('chalbert') } }], headSha: NEW_HEAD, headDiff: DIFF,
    })).toEqual({ actor: 'chalbert', sha: HUMAN_SHA, sourceId: 'IC_original' });
    expect(decideRestampHumanClearance({ comments: [forged], headSha: NEW_HEAD, headDiff: DIFF })).toBe(null);
  });

  // #4140 review round 1 — the PIGGYBACK: a REAL trusted plain accept whose fingerprints genuinely cover the
  // head, followed by an untrusted comment carrying `reviewed-sha` + `cleared-human`. Without the gate on
  // `parseLatestHumanClearedSha`, the forged comment becomes "the latest accept-shaped comment" and upgrades the
  // plain accept into a human clearance using the trusted comment's own diff fingerprint.
  it('#4140 — an untrusted cleared-human comment cannot piggyback on a REAL plain accept', () => {
    const piggyback = {
      body: [buildReviewedShaMarker(HUMAN_SHA), buildClearedHumanMarker('mallory')].join('\n'),
      author: { login: 'mallory' },
    };
    expect(decideRestampHumanClearance({
      comments: [plainAcceptComment(HUMAN_SHA, DIFF, DIFF), piggyback], headSha: NEW_HEAD, headDiff: DIFF,
    })).toBe(null);
  });

  // #4140 review round 1 — the ATTRIBUTION half: a genuine carry must name the actor from a trusted clearance,
  // never from a later untrusted comment that only re-states `cleared-human` with a different name.
  it('#4140 — a later untrusted cleared-human marker cannot rename the actor a genuine carry reports', () => {
    const rename = { body: buildClearedHumanMarker('mallory'), author: { login: 'mallory' } };
    expect(decideRestampHumanClearance({
      comments: [humanClearedComment(), rename], headSha: NEW_HEAD, headDiff: DIFF,
    })).toEqual({ actor: 'chalbert', sha: HUMAN_SHA, sourceId: 'IC_original' });
  });

  it('an OLDER human clearance superseded by a later PLAIN accept does not count (the binding #xuboo0q proves)', () => {
    const out = decideRestampHumanClearance({
      comments: [humanClearedComment(), plainAcceptComment('a'.repeat(40), 'e'.repeat(64), 'e'.repeat(64))],
      headSha: NEW_HEAD, headDiff: 'e'.repeat(64),
    });
    expect(out).toBe(null);
  });

  // THE ROUND TRIP TO THE ANTI-TEST-GAMING GATE — the whole point of the fix. Once `decideRestampHumanClearance`
  // says a carry is owed and `buildVerdictComment` renders it, `parseLatestHumanClearedSha` reading that SAME
  // rendered comment back must report the NEW head as human-covered, and `shouldReparkForTestTampering` must
  // therefore NOT re-park — closing the exact loop that repeated on PR #2572.
  it('round-trips through buildVerdictComment + parseLatestHumanClearedSha into shouldReparkForTestTampering:false', () => {
    const carried = decideRestampHumanClearance({ comments: [humanClearedComment()], headSha: NEW_HEAD, headDiff: DIFF });
    expect(carried).not.toBe(null);
    const restampComment = buildVerdictComment({
      to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: DIFF, humanClearance: carried,
    });
    const humanClearedSha = parseLatestHumanClearedSha([
      humanClearedComment(), { body: restampComment, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
    ]);
    expect(humanClearedSha).toBe(NEW_HEAD.toLowerCase());
    expect(shouldReparkForTestTampering({
      tampered: true, netDiffScored: true, humanClearedSha, headSha: NEW_HEAD,
    })).toBe(false);
  });

  // THE NEGATIVE OF THAT SAME ROUND TRIP — a PLAIN restamp (no carry) leaves the gate exactly as re-park-prone
  // as it was before this item, proving the fix is additive rather than accidentally loosening the gate.
  it('a PLAIN restamp (no carried clearance) still re-parks — the fix never weakens the gate', () => {
    const restampComment = buildVerdictComment({ to: 'restamp', actor: 'drain', headSha: NEW_HEAD, reviewedDiff: DIFF });
    const humanClearedSha = parseLatestHumanClearedSha([
      plainAcceptComment(), { body: restampComment, author: { login: 'web-everything', ...gqlAccount('web-everything') } },
    ]);
    expect(humanClearedSha).toBe(null);
    expect(shouldReparkForTestTampering({
      tampered: true, netDiffScored: true, humanClearedSha, headSha: NEW_HEAD,
    })).toBe(true);
  });
});

/**
 * #x9krtkb (bug 2) — `restamp` STAMPS THE NEW HEAD, through `runReviewLabelCli`'s own `--new-head` override,
 * exercised end to end with a stub provider (no real `gh`/git). Before this fix the CLI always trusted its own
 * fresh `readPrState().headRefOid` — which raced GitHub's propagation of the very push that produced the value
 * it was meant to confirm, and stamped the STALE pre-rebase head on PR #2572.
 */
describe('runReviewLabelCli — restamp stamps the CALLER-asserted --new-head, not a racy re-read (#x9krtkb bug 2)', () => {
  const STALE_HEAD = 'f1dbbc3170b7dcbabf6c3ea19c469e3c636231b6';
  const NEW_HEAD = '1f27fd19f6841d9df5c9f8ce7b4b4f3b8319bc54';

  function stubProvider({ labels = ['review:accepted'], comments = [] } = {}) {
    const calls = [];
    return {
      calls,
      name: 'stub',
      currentRepo: () => 'o/n',
      // `gh` still (racily) reports the STALE head — the whole point of the test: the override must win.
      readPrState: () => ({
        labels: labels.map((name) => ({ name })), headRefOid: STALE_HEAD, headRefName: 'lane/x', state: 'OPEN',
        body: '', comments,
      }),
      readLabels: () => labels.map((name) => ({ name })),
      // PR #4631 round 3: a human-cleared carry reads the PR's formal reviews (a real provider always has this).
      readPrReviews: () => [],
      setLabelPayloads: [],
      setLabels(_repo, _pr, payload) { calls.push('setLabels'); this.setLabelPayloads.push(payload); },
      postComment: () => { calls.push('postComment'); },
    };
  }

  function run({ provider, argv, captured, defaultActor = 'drain' }) {
    const CFG = {
      defaultActor,
      usage: 'usage: test',
      buildComment: (o) => { captured.push(o); return '# body'; },
      successResult: (o) => ({ ok: true, ...o }),
      refusalResult: ({ decision }) => ({ error: decision.reason }),
    };
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, emit: (l) => chunks.push(String(l)), provider, argv }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }

  it('stamps --new-head over the re-read headRefOid when both are present', () => {
    const captured = [];
    const { exitCode } = run({
      provider: stubProvider(), captured,
      argv: ['2572', '--repo=o/n', '--to=restamp', '--actor=drain', `--new-head=${NEW_HEAD}`],
    });
    expect(exitCode).toBe(0);
    expect(captured).toHaveLength(1);
    expect(captured[0].headSha).toBe(NEW_HEAD);
    expect(captured[0].headSha).not.toBe(STALE_HEAD);
  });

  it('falls back to the re-read headRefOid when no --new-head is supplied (pre-#x9krtkb behaviour)', () => {
    const captured = [];
    const { exitCode } = run({
      provider: stubProvider(), captured, argv: ['2572', '--repo=o/n', '--to=restamp', '--actor=drain'],
    });
    expect(exitCode).toBe(0);
    expect(captured[0].headSha).toBe(STALE_HEAD);
  });

  it('REFUSES a malformed --new-head before any gh write', () => {
    const captured = [];
    const p = stubProvider();
    const { exitCode, payload } = run({
      provider: p, captured, argv: ['2572', '--repo=o/n', '--to=restamp', '--actor=drain', '--new-head=not-a-sha'],
    });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/invalid --new-head/);
    expect(p.calls).toEqual([]);
  });

  // END TO END: the caller passes BOTH the new head and the PR's own comments (a prior clear-human whose
  // content is unchanged at that head) — the restamp must carry the clearance forward, bound to --new-head,
  // through the REAL `runReviewLabelCli` wiring, not just the pure decider in isolation.
  it('carries a human clearance forward to --new-head end to end through runReviewLabelCli', () => {
    const DIFF = 'd'.repeat(64);
    const humanClearedComment = {
      body: [
        buildReviewedShaMarker(STALE_HEAD), buildReviewedDiffMarker(DIFF), buildReviewedContributionMarker(DIFF),
        buildClearedHumanMarker('chalbert'),
      ].join('\n'),
      author: { login: 'chalbert', ...gqlAccount('chalbert') }, // #4140 — the markers' readers are trusted-author gated
    };
    const captured = [];
    // `reviewedDiff` inside `runReviewLabelCli` comes from `computeNetDiffText`, a REAL git call this stub
    // provider does not intercept; against a ref that cannot resolve it fails soft to `''` (documented at the
    // call site: "miss → no marker → SHA-identity fallback"). So this asserts the WIRING (comments reach
    // `decideRestampHumanClearance`, its result reaches `buildComment`), not the git-backed fingerprint match —
    // that half is covered without any subprocess by the `decideRestampHumanClearance` suite above.
    const { exitCode } = run({
      provider: stubProvider({ comments: [humanClearedComment] }), captured,
      argv: ['2572', '--repo=o/n', '--to=restamp', '--actor=drain', `--new-head=${NEW_HEAD}`],
    });
    expect(exitCode).toBe(0);
    expect(captured[0].headSha).toBe(NEW_HEAD);
    // humanClearance is present in the call iff decideRestampHumanClearance found coverage; assert the shape
    // contract (present or null), never a truthiness guess, so a silent signature drift fails loudly here.
    expect(captured[0]).toHaveProperty('humanClearance');
  });

  // R728: a clearance with no citable source cannot be carried; the restamp posts a plain accept (what readers would read
  // an uncited carrier as), never a `cleared-human` record nobody proved. With a citable id the same restamp carries it.
  it.each([[undefined, null], ['IC_human', 'IC_human']])('restamp of a human clearance with source id %s carries source %s', (id, want) => {
    const DIFF = 'd'.repeat(64);
    const human = { ...(id ? { id } : {}), author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: [
      buildReviewedShaMarker(STALE_HEAD), buildReviewedDiffMarker(DIFF), buildReviewedContributionMarker(DIFF),
      buildClearedHumanMarker('chalbert'),
    ].join('\n') };
    const captured = [];
    const { exitCode } = run({ provider: stubProvider({ comments: [human] }), captured,
      argv: ['2572', '--repo=o/n', '--to=restamp', '--actor=drain'] });
    expect(exitCode).toBe(0);
    expect(captured[0].headSha).toBe(STALE_HEAD);
    expect(captured[0].humanClearance?.sourceId ?? null).toBe(want);
    expect(captured[0].humanClearance === null).toBe(want === null);
  });

  // PR #6771 review: the argv -> `operatorRestamp` derivation (R907) is wired through the REAL CLI, not only the
  // decider. Only an `--actor=operator` restamp (any case, surrounding spaces) drops review:awaiting-advisory, in the
  // SAME setLabels write; the drain's own restamp, and any other actor, leaves it exactly as before.
  const ADVISORY_PR = [REVIEW_LABELS.accepted, REVIEW_LABELS.awaitingAdvisory];
  it.each([
    ['operator', ADVISORY_PR, [REVIEW_LABELS.awaitingAdvisory]],
    ['Operator', ADVISORY_PR, [REVIEW_LABELS.awaitingAdvisory]],
    [' operator ', ADVISORY_PR, [REVIEW_LABELS.awaitingAdvisory]],
    ['operator', [REVIEW_LABELS.accepted], []],
    ['drain', ADVISORY_PR, []],
    ['operator-bot', ADVISORY_PR, []],
    ['human', ADVISORY_PR, []],
  ])('restamp --actor=%j on labels %j removes exactly %j', (actor, labels, wantRemoved) => {
    const p = stubProvider({ labels });
    const { exitCode } = run({ provider: p, captured: [], argv: ['6595', '--repo=o/n', '--to=restamp', `--actor=${actor}`] });
    expect(exitCode).toBe(0);
    expect(p.setLabelPayloads).toHaveLength(1);
    expect(p.setLabelPayloads[0].add).toBe(REVIEW_LABELS.accepted);
    expect(p.setLabelPayloads[0].remove).toEqual(wantRemoved);
  });

  // R907 says an EXPLICIT operator restamp: a restamp with no --actor never counts as one, even when the CLI's default
  // actor is the operator (the real CLI's default is 'loop-console operator'). Pins `actorArg`, not the defaulted `actor`.
  it.each(['operator', 'loop-console operator'])('restamp with no --actor (default actor %j) keeps review:awaiting-advisory', (defaultActor) => {
    const p = stubProvider({ labels: ADVISORY_PR });
    const { exitCode } = run({ provider: p, captured: [], defaultActor, argv: ['6595', '--repo=o/n', '--to=restamp'] });
    expect(exitCode).toBe(0);
    expect(p.setLabelPayloads).toHaveLength(1);
    expect(p.setLabelPayloads[0].remove).toEqual([]);
  });
});

describe('decideSetLabel — rearm requireLive (#4333)', () => {
  it('rearm with requireLive:\'accepted\' refuses when only review:changes is live', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: [{ name: REVIEW_LABELS.changes }], requireLive: 'accepted' });
    expect(d.allowed).toBe(false);
    expect(d.removeLabels).toEqual([]);
    expect(d.addLabel).toBe('');
  });

  it('rearm with requireLive:\'accepted\' still re-arms a live review:accepted', () => {
    const d = decideSetLabel({ to: 'rearm', currentLabels: [{ name: REVIEW_LABELS.accepted }], requireLive: 'accepted' });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.pending);
  });

  it('rearm without requireLive still re-arms review:changes', () => {
    expect(decideSetLabel({ to: 'rearm', currentLabels: [{ name: REVIEW_LABELS.changes }] }).allowed).toBe(true);
  });
});

describe('runReviewLabelCli — --only-if=accepted interleaving (#4333)', () => {
  let ledgerDir, savedLedgerDir;
  beforeEach(() => {
    ledgerDir = mkdtempSync(join(tmpdir(), 'rearm-clearance-'));
    savedLedgerDir = process.env.WE_VERDICT_LEDGER_DIR;
    process.env.WE_VERDICT_LEDGER_DIR = ledgerDir;
  });
  afterEach(() => {
    if (savedLedgerDir === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = savedLedgerDir;
    rmSync(ledgerDir, { recursive: true, force: true });
    rmSync(`${ledgerDir}-locks`, { recursive: true, force: true });
  });
  // The caller read `accepted`; by the child's own read a reviewer has flipped it to `changes`.
  function run(argv, labels, { comments = [], omitComments = false, readComments = () => comments, headRefOid = 'a'.repeat(40), freshState = {}, swapState = freshState, postSwapState = null,
    postCommentFailures = 0, postCommentFailureState = () => null, rollbackFailure = false, buildComment = () => '# body' } = {}) {
    const calls = [];
    const postedBodies = [];
    const labelWrites = [];
    const rearmRetrySleep = vi.fn();
    let liveLabels = [...labels];
    const initial = { labels: labels.map((name) => ({ name })), headRefOid, headRefName: 'lane/x', state: 'OPEN', isDraft: false, body: '',
      ...(omitComments ? {} : { comments }) };
    const liveState = state => ({ ...initial, labels: liveLabels.map(name => ({ name })), ...state });
    const readPrState = vi.fn().mockReturnValueOnce(initial).mockImplementationOnce(() => liveState(freshState))
      .mockImplementation(() => liveState(swapState));
    const provider = {
      name: 'stub',
      currentRepo: () => 'o/n',
      readPrState,
      readComments,
      readLabels: () => liveLabels.map((name) => ({ name })),
      setLabels: (_repo, _pr, spec) => {
        calls.push('setLabels');
        labelWrites.push(spec);
        if (rollbackFailure && labelWrites.length > 1) throw new Error('rollback unavailable');
        liveLabels = [...new Set([...liveLabels.filter(name => !spec.remove.includes(name)), ...(spec.add ? spec.add.split(',') : [])])];
        if (postSwapState) readPrState.mockImplementation(() => liveState({ ...swapState, ...postSwapState }));
      },
      postComment: (_repo, _pr, body) => {
        calls.push('postComment');
        if (postCommentFailures-- > 0) {
          const state = postCommentFailureState();
          if (state) {
            if (Array.isArray(state.labels)) liveLabels = state.labels.map(l => typeof l === 'string' ? l : l?.name);
            readPrState.mockImplementation(() => liveState({ ...swapState, ...state }));
          }
          throw new Error('HTTP 503: comment unavailable');
        }
        postedBodies.push(body);
      },
    };
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try {
      runReviewLabelCli({
        defaultActor: 'test', usage: 'usage: test', fixedTo: 'rearm', buildComment,
        successResult: (o) => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ ok: false, reason: decision.reason }),
        emit: (l) => chunks.push(String(l)), provider, argv, rearmRetrySleep,
      });
    } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    return { exitCode, calls, postedBodies, labelWrites, liveLabels, readPrState, rearmRetrySleep, ledgerWrites: readdirSync(ledgerDir), payload: JSON.parse(chunks.join('') || '{}') };
  }

  it.each([
    ['pinned plain', [`--expect-head=${'a'.repeat(40)}`], [REVIEW_LABELS.changes]],
    ['unpinned plain', [], [REVIEW_LABELS.changes]],
    ['accepted-only', ['--only-if=accepted'], [REVIEW_LABELS.accepted]],
    ['missing-only', ['--only-if=missing', `--expect-head=${'a'.repeat(40)}`], []],
  ])('%s rearm binds even a custom comment to the initial verdict, not the fresh send-back', (_name, args, labels) => {
    const verdict = { id: 'IC_initial', body: '🔁 review — changes requested\nOriginal findings',
      createdAt: '2026-10-25T12:00:00Z', author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    const newer = { ...verdict, id: 'IC_newer', createdAt: '2026-10-25T13:00:00Z' };
    const result = run(['9', '--repo=o/n', ...args], labels, {
      comments: [verdict], freshState: { comments: [verdict, newer] },
      postSwapState: { labels: [{ name: REVIEW_LABELS.pending }] },
    });
    expect(result.exitCode).toBe(0);
    expect(result.postedBodies).toEqual(['# body' + buildRearmVerdictBinding(verdict)]);
    expect(result.postedBodies[0]).not.toContain(buildRearmVerdictBinding(newer));
  });

  it('interleaving: only-if=accepted, child\'s read returns changes → refused, setLabels never called', () => {
    const { exitCode, calls, payload } = run(['9', '--repo=o/n', '--only-if=accepted'], [REVIEW_LABELS.changes]);
    expect(exitCode).toBe(1);
    expect(payload.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it('only-if=accepted with a live acceptance still re-arms', () => {
    const { exitCode, calls } = run(['9', '--repo=o/n', '--only-if=accepted'], [REVIEW_LABELS.accepted]);
    expect(exitCode).toBe(0);
    expect(calls).toContain('setLabels');
  });

  it('without the flag a live review:changes is still re-armed (fix-agent path)', () => {
    const { exitCode, calls } = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes]);
    expect(exitCode).toBe(0);
    expect(calls).toContain('setLabels');
  });

  it.each([
    ['trusted current-head clearance', 'a'.repeat(40), { login: 'chalbert', ...gqlAccount('chalbert') }, false],
    ['trusted stale-head clearance', 'b'.repeat(40), { login: 'chalbert', ...gqlAccount('chalbert') }, true],
    ['untrusted current-head marker', 'a'.repeat(40), { login: 'drive-by' }, true],
    ['current-head marker with no author', 'a'.repeat(40), undefined, true],
  ])('CLI rearm respects %s with a mixed-case live head', (_name, headSha, author, allowed) => {
    const comments = [{ body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha }), author }];
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, headRefOid: 'A'.repeat(40) });
    expect(result.exitCode).toBe(allowed ? 0 : 1);
    if (allowed) expect(result.calls).toEqual(['postComment', 'setLabels']);
    else {
      expect(result.calls).toEqual([]);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
    }
  });

  it('CLI rearm preserves human clearance after a same-head plain accept', () => {
    const comments = ['clear-human', 'accepted'].map((to) => ({
      body: buildVerdictComment({ to, actor: 'operator', headSha: 'a'.repeat(40) }), author: { login: to === 'clear-human' ? 'chalbert' : 'web-everything', ...gqlAccount(to === 'clear-human' ? 'chalbert' : 'web-everything') },
    }));
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments });
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  it('CLI rearm preserves human clearance with a whitespace-padded valid head', () => {
    const comments = [{ body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } }];
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, headRefOid: ` \t${'A'.repeat(40)}\n` });
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  it.each([{ omitComments: true }, { comments: null }, { comments: {} }, { comments: 'unreadable' }])('CLI rearm fails closed without writes when initial comments are not an array (%j)', (options) => {
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], options);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
  });

  it('CLI rearm preserves a trusted current-head clearance beyond the initial comment page', () => {
    const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, () => ({ body: 'discussion' }));
    const clearance = { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    const readComments = vi.fn(() => [...comments, clearance]);
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
    expect(readComments).toHaveBeenCalledTimes(1);
    expect(readComments).toHaveBeenCalledWith('o/n', '9');
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  it('CLI rearm fails closed without writes when the full comment thread is unreadable', () => {
    const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, () => ({ body: 'discussion' }));
    const readComments = vi.fn(() => { throw new Error('thread unavailable'); });
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
    expect(readComments).toHaveBeenCalledTimes(1);
    expect(readComments).toHaveBeenCalledWith('o/n', '9');
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
  });

  it.each([undefined, null, {}, 'unreadable'])('CLI rearm fails closed without writes when paged comments are not an array (%j)', (pagedComments) => {
    const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, () => ({ body: 'discussion' }));
    const readComments = vi.fn(() => pagedComments);
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
    expect(readComments).toHaveBeenCalledOnce();
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
  });

  it.each(['empty', 'shorter', 'same-size non-covering', 'longer non-covering'])(
    'CLI rearm refuses a %s paginated array without proof of the embedded page', shape => {
      const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }));
      const pagedComments = shape === 'empty' ? [] : shape === 'shorter' ? comments.slice(0, -1)
        : [...comments.slice(1), { id: 'IC_other', body: 'other discussion' },
          ...(shape === 'longer non-covering' ? [{ id: 'IC_extra', body: 'extra discussion' }] : [])];
      for (const fresh of [false, true]) {
        const readComments = vi.fn(() => pagedComments);
        const result = fresh
          ? run(['9', '--repo=o/n', '--only-if=missing', `--expect-head=${'a'.repeat(40)}`], [],
            { readComments, freshState: { comments } })
          : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
        expect(readComments).toHaveBeenCalledOnce();
        expect(result.exitCode).toBe(1);
        expect(result.calls).toEqual([]);
        expect(result.ledgerWrites).toEqual([]);
        expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
      }
    });

  describe.each(['initial', 'fresh'])('%s full-thread read', read => {
    const fresh = read === 'fresh';
    const attempt = (comments, readComments, freshHead = 'b'.repeat(40)) => fresh
      ? run(['9', '--repo=o/n', '--only-if=missing', `--expect-head=${'a'.repeat(40)}`], [],
        { readComments, freshState: { comments, headRefOid: freshHead } })
      : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });

    it('refuses rearm when the embedded page proves a clearance and the full read does not', () => {
      const body = buildVerdictComment({ to: 'clear-human', actor: 'chalbert', headSha: 'a'.repeat(40), reviewedDiff: 'd'.repeat(64) });
      const comments = [{ id: 'IC_clear', body, author: { login: 'chalbert', ...gqlAccount('chalbert') } },
        ...Array.from({ length: PR_COMMENTS_PAGE_SIZE - 1 }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }))];
      const full = comments.map((c, i) => (i === 0 ? { ...c, author: { login: 'chalbert', type: 'User', id: 5 } } : c));
      const result = attempt(comments, vi.fn(() => full), 'a'.repeat(40));
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    it('refuses rearm when the full read covers the page and only the embedded row counts as a clearance', () => {
      const body = buildVerdictComment({ to: 'clear-human', actor: 'chalbert', headSha: 'a'.repeat(40), reviewedDiff: 'd'.repeat(64) });
      const comments = [{ id: 'IC_clear', body, author: { login: 'chalbert', ...gqlAccount('chalbert') } },
        ...Array.from({ length: PR_COMMENTS_PAGE_SIZE - 1 }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }))];
      // The same comment under the `[bot]` spelling with no account: it covers the page row, and on its own proves nothing.
      const full = comments.map((c, i) => (i === 0 ? { ...c, author: { login: 'chalbert[bot]' } } : c));
      const result = attempt(comments, vi.fn(() => full), 'a'.repeat(40));
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    it('refuses rearm for a carried clearance when the page and the full read name the same writers differently', () => {
      // Tied to the projection: `projected` mirrors this exact text.
      expect(GH_ARGV.readComments('o/n', '9').at(-1)).toBe(
        '.[] | {id: .node_id, url: .html_url, author: {login: .user.login, type: .user.type, id: .user.id}, body, createdAt: .created_at}');
      const projected = r => ({ id: r.node_id, url: r.html_url, author: { login: r.user.login, type: r.user.type, id: r.user.id },
        body: r.body, createdAt: r.created_at });
      const OPERATOR = { login: 'chalbert', type: 'User', id: 760299 };
      const APP = { login: 'web-everything[bot]', type: 'Bot', id: 332649731 };
      const row = (n, user, body) => ({ node_id: `IC_${n}`, html_url: `https://example.invalid/c/${n}`, user, body,
        created_at: '2026-10-06T00:00:00Z' });
      const diff = 'd'.repeat(64);
      const rest = [
        row('source', OPERATOR, buildVerdictComment({ to: 'clear-human', actor: 'chalbert', headSha: 'c'.repeat(40), reviewedDiff: diff })),
        row('carrier', APP, buildVerdictComment({ to: 'restamp', actor: 'drain', headSha: 'a'.repeat(40), reviewedDiff: diff,
          humanClearance: { actor: 'chalbert', sha: 'c'.repeat(40), sourceId: 'IC_source' } })),
        ...Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => row(i, APP, `discussion ${i}`)),
      ];
      // The `gh pr view --json comments` shape: a login only, without the App suffix.
      const listed = rest.slice(0, PR_COMMENTS_PAGE_SIZE).map(r => ({ id: r.node_id, author: { login: r.user.login.replace(/\[bot\]$/, ''), ...gqlAccount(r.user.login.replace(/\[bot\]$/, '')) },
        authorAssociation: 'NONE', body: r.body, createdAt: r.created_at, includesCreatedEdit: false, isMinimized: false,
        minimizedReason: '', reactionGroups: [], url: r.html_url, viewerDidAuthor: false }));
      const result = attempt(listed, vi.fn(() => rest.map(projected)), 'a'.repeat(40));
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    it.each([
      ['number', { type: 'Bot', id: 5 }],
      ['type', { type: 'User', id: 332649731 }],
    ])('refuses rearm when two copies of one comment state a different account %s', (_name, other) => {
      const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({
        id: `IC_${i}`, body: `discussion ${i}`, author: { login: 'web-everything', type: 'Bot', id: 332649731 },
      }));
      const full = comments.map((c, i) => (i === 0 ? { ...c, author: { login: 'web-everything', ...other } } : c));
      const result = attempt(comments, vi.fn(() => full), 'a'.repeat(40));
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    it.each([
      ['Web-Everything', 'web-everything[bot]'],
      ['Web-Everything[bot]', 'web-everything'],
    ])('rearms a complete 201-comment bot thread with GraphQL %s and REST %s', (listedLogin, fullLogin) => {
      const full = Array.from({ length: 201 }, (_, i) => ({
        node_id: `IC_bot_${i}`, body: `bot discussion ${i}`, user: { login: fullLogin, ...restAccount(fullLogin) },
      }));
      const comments = full.slice(0, PR_COMMENTS_PAGE_SIZE).map(c => ({
        id: c.node_id, body: c.body, author: { login: listedLogin, ...gqlAccount(listedLogin) },
      }));
      const readComments = vi.fn(() => full);
      const result = fresh
        ? run(['9', '--repo=o/n', '--only-if=missing', `--expect-head=${'a'.repeat(40)}`], [], {
          readComments, freshState: { comments }, postSwapState: { labels: [{ name: REVIEW_LABELS.pending }] },
        })
        : attempt(comments, readComments);
      expect(readComments).toHaveBeenCalledTimes(fresh ? 3 : 2);
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual(['postComment', 'setLabels']);
      expect(result.ledgerWrites).toHaveLength(1);
    });

    it('refuses matching ids with a stale body lacking an embedded older-head clearance', () => {
      const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({
        id: `IC_${i}`, body: `discussion ${i}`, author: { login: 'web-everything', ...gqlAccount('web-everything') },
      }));
      comments[0].author = { login: 'chalbert', ...gqlAccount('chalbert') };
      comments[0].body = buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'c'.repeat(40) });
      const readComments = vi.fn(() => [
        ...comments.map((c, i) => i === 0 ? { ...c, body: 'stale discussion' } : c),
        { id: 'IC_extra', body: 'later discussion' },
      ]);
      const result = attempt(comments, readComments);
      expect(readComments).toHaveBeenCalledTimes(1);
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    describe.each(['id', 'timestamp'])('author coverage with matching %s and body', identity => {
      const listed = { ...(identity === 'id' ? { id: 'IC_author' } : { createdAt: '2026-10-06T00:00:00Z' }), body: 'listed discussion' };
      const complete = { ...(identity === 'id' ? { node_id: 'IC_author' } : { created_at: listed.createdAt }), body: listed.body };
      const page = author => [{ ...listed, ...author }, ...Array.from({ length: PR_COMMENTS_PAGE_SIZE - 1 }, (_, i) => ({
        id: `IC_${i}`, body: `discussion ${i}`,
      }))];

      it.each([
        ['author missing', { author: { login: 'web-everything', ...gqlAccount('web-everything') } }, {}],
        ['user missing', { user: { login: 'web-everything', ...restAccount('web-everything') } }, {}],
        ['author changed to another user', { author: { login: 'web-everything', ...gqlAccount('web-everything') } }, { user: { login: 'other' } }],
        ['user changed to another author', { user: { login: 'web-everything', ...restAccount('web-everything') } }, { author: { login: 'other' } }],
      ])('fails closed without writes when the complete comment has its %s', (_name, listedAuthor, fullAuthor) => {
        const comments = page(listedAuthor);
        const readComments = vi.fn(() => [...comments.slice(1), { ...complete, ...fullAuthor }, { body: 'later discussion' }]);
        const result = attempt(comments, readComments, 'a'.repeat(40));
        expect(readComments).toHaveBeenCalledTimes(1);
        expect(result.exitCode).toBe(1);
        expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
        expect(result.calls).toEqual([]);
        expect(result.ledgerWrites).toEqual([]);
      });

      if (!fresh) it.each([
        ['normalized author / user', { author: { login: 'Web-Everything', ...gqlAccount('Web-Everything') } }, { user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') } }],
        ['normalized user / author', { user: { login: 'Web-Everything[bot]', ...restAccount('Web-Everything[bot]') } }, { author: { login: 'web-everything', ...gqlAccount('web-everything') } }],
        ['author / author', { author: { login: 'web-everything', ...gqlAccount('web-everything') } }, { author: { login: 'web-everything', ...gqlAccount('web-everything') } }],
        ['author / user', { author: { login: 'web-everything', ...gqlAccount('web-everything') } }, { user: { login: 'web-everything', ...restAccount('web-everything') } }],
        ['user / author', { user: { login: 'web-everything', ...restAccount('web-everything') } }, { author: { login: 'web-everything', ...gqlAccount('web-everything') } }],
        ['user / user', { user: { login: 'web-everything', ...restAccount('web-everything') } }, { user: { login: 'web-everything', ...restAccount('web-everything') } }],
        ['neither has an author', {}, {}],
        ['only the complete comment has an author', {}, { user: { login: 'web-everything', ...restAccount('web-everything') } }],
      ])('allows complete coverage with %s', (_name, listedAuthor, fullAuthor) => {
        const comments = page(listedAuthor);
        const readComments = vi.fn(() => [...comments.slice(1), { ...complete, ...fullAuthor }, { body: 'later discussion' }]);
        const result = attempt(comments, readComments, 'a'.repeat(40));
        expect(readComments).toHaveBeenCalled();
        expect(result.exitCode).toBe(0);
        expect(result.calls).toEqual(['postComment', 'setLabels']);
      });
    });

    it('allows an exactly page-sized covering read proved complete by the reader', () => {
      const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }));
      const readComments = vi.fn(() => [...comments]);
      const result = fresh
        ? run(['9', '--repo=o/n', '--only-if=missing', `--expect-head=${'a'.repeat(40)}`], [], {
          readComments, freshState: { comments }, postSwapState: { labels: [{ name: REVIEW_LABELS.pending }] },
        })
        : attempt(comments, readComments);
      expect(readComments).toHaveBeenCalledTimes(fresh ? 3 : 2);
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual(['postComment', 'setLabels']);
      expect(result.ledgerWrites).toHaveLength(1);
    });

    it.each([PR_COMMENTS_PAGE_SIZE - 1, PR_COMMENTS_PAGE_SIZE])('allows a complete covering read for an embedded page of %i comments', count => {
      const comments = Array.from({ length: count }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }));
      const readComments = vi.fn(() => [...comments, { id: 'IC_extra', body: 'later discussion' }]);
      const result = attempt(comments, readComments, 'a'.repeat(40));
      // The fresh variant's mocked label never shows the handoff; coverage is not the refusal there.
      if (fresh) { expect(result.payload.reason ?? '').not.toMatch(/cannot prove|truncated/); return; }
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual(['postComment', 'setLabels']);
      if (count < PR_COMMENTS_PAGE_SIZE) expect(readComments).not.toHaveBeenCalled();
      else expect(readComments).toHaveBeenCalled();
    });
  });

  it.each(['', null, {}])('CLI rearm fails closed without writes when the head is empty or unreadable (%j)', (headRefOid) => {
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { headRefOid });
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('head unreadable — cannot prove no human clearance');
  });

  it('ordinary rearm refuses the label swap when the second read carries a current-head clearance', () => {
    const comments = [{ body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } }];
    const result = run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { freshState: { comments } });
    expect(result.readPrState).toHaveBeenCalledTimes(2);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual(['postComment']);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  const missingArgs = ['9', '--repo=o/n', '--only-if=missing', `--expect-head=${'a'.repeat(40)}`];
  it('missing-only rearm refuses the label swap when clearance arrives during the comment write', () => {
    const comments = [{ body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } }];
    const result = run(missingArgs, [], { swapState: { comments } });
    expect(result.readPrState).toHaveBeenCalledTimes(3);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual(['postComment']);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  it('rearm refuses whitespace and non-hex heads on both initial and missing-only fresh reads before any write', () => {
    for (const fresh of [false, true]) {
      for (const headRefOid of ['', null, {}, ' \t\n', 'not-a-sha', 'a'.repeat(6), 'a'.repeat(41)]) {
        const result = fresh
          ? run(missingArgs, [], { freshState: { headRefOid } })
          : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { headRefOid });
        expect(result.readPrState).toHaveBeenCalledTimes(fresh ? 2 : 1);
        expect(result.exitCode).toBe(1);
        expect(result.calls).toEqual([]);
        expect(result.ledgerWrites).toEqual([]);
        expect(result.payload.reason).toBe('head unreadable — cannot prove no human clearance');
      }
    }
  });

  it('rearm preserves embedded-page clearance when pagination is empty or partial on initial and missing-only fresh reads', () => {
    const clearance = { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    const comments = [clearance, ...Array.from({ length: PR_COMMENTS_PAGE_SIZE - 1 }, () => ({ body: 'discussion' }))];
    for (const fresh of [false, true]) {
      for (const pagedComments of [[], [{ body: 'partial discussion' }]]) {
        const readComments = vi.fn(() => pagedComments);
        const result = fresh
          ? run(missingArgs, [], { readComments, freshState: { comments } })
          : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
        expect(result.readPrState).toHaveBeenCalledTimes(fresh ? 2 : 1);
        expect(readComments).toHaveBeenCalledTimes(1);
        expect(readComments).toHaveBeenCalledWith('o/n', '9');
        expect(result.exitCode).toBe(1);
        expect(result.calls).toEqual([]);
        expect(result.ledgerWrites).toEqual([]);
        expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
      }
    }
  });

  describe.each(['initial read', 'fresh changed-head reread'])('embedded-page human clearance on %s', read => {
    it('refuses rearm when matching paginated ids have stale bodies without the embedded clearance', () => {
      const fresh = read === 'fresh changed-head reread';
      const head = (fresh ? 'b' : 'a').repeat(40);
      const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, (_, i) => ({
        id: `IC_${i}`, body: `discussion ${i}`, author: { login: 'web-everything', ...gqlAccount('web-everything') },
      }));
      comments[0].author = { login: 'chalbert', ...gqlAccount('chalbert') };
      comments[0].body = buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: head });
      const readComments = vi.fn(() => comments.map(c => ({ ...c, body: 'stale discussion' })));
      const result = fresh
        ? run(missingArgs, [], { readComments, freshState: { comments, headRefOid: head } })
        : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
      expect(readComments).toHaveBeenCalledTimes(1);
      expect(readComments).toHaveBeenCalledWith('o/n', '9');
      expect(result.exitCode).toBe(1);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
    });

    it.each(['empty', 'shorter', 'same-size non-covering', 'longer non-covering'])(
      'refuses rearm without label, comment or ledger writes when pagination is %s', shape => {
        const fresh = read === 'fresh changed-head reread';
        const head = (fresh ? 'b' : 'a').repeat(40);
        const comments = [{ id: 'IC_clearance', author: { login: 'chalbert', ...gqlAccount('chalbert') },
          body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: head }) },
        ...Array.from({ length: PR_COMMENTS_PAGE_SIZE - 1 }, (_, i) => ({ id: `IC_${i}`, body: `discussion ${i}` }))];
        const pagedComments = shape === 'empty' ? [] : shape === 'shorter' ? comments.slice(1)
          : [...comments.slice(1), { id: 'IC_other', body: 'other discussion' },
            ...(shape === 'longer non-covering' ? [{ id: 'IC_extra', body: 'extra discussion' }] : [])];
        const readComments = vi.fn(() => pagedComments);
        const result = fresh
          ? run(missingArgs, [], { readComments, freshState: { comments, headRefOid: head } })
          : run(['9', '--repo=o/n'], [REVIEW_LABELS.changes], { comments, readComments });
        expect(result.readPrState).toHaveBeenCalledTimes(fresh ? 2 : 1);
        expect(readComments).toHaveBeenCalledTimes(1);
        expect(readComments).toHaveBeenCalledWith('o/n', '9');
        expect(result.exitCode).toBe(1);
        expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
        expect(result.calls).toEqual([]);
        expect(result.ledgerWrites).toEqual([]);
      });
  });

  it.each([undefined, null, {}, 'unreadable'])('missing-only rearm fails closed without writes when fresh comments are not an array (%j)', (comments) => {
    const result = run(missingArgs, [], { freshState: { comments } });
    expect(result.readPrState).toHaveBeenCalledTimes(2);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
  });

  it('missing-only rearm refuses without writes when clearance arrives beyond the fresh embedded comment page', () => {
    const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, () => ({ body: 'discussion' }));
    const clearance = { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
      author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    const readComments = vi.fn().mockReturnValueOnce([...comments, { body: 'later discussion' }]).mockReturnValue([...comments, clearance]);
    const result = run(missingArgs, [], { comments, readComments, freshState: { comments } });
    expect(result.readPrState).toHaveBeenCalledTimes(2);
    expect(readComments.mock.calls).toEqual([['o/n', '9'], ['o/n', '9']]);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
  });

  it.each([
    ['undefined', undefined], ['null', null], ['object', {}], ['string', 'unreadable'], ['throw', new Error('thread unavailable')],
  ])('missing-only rearm fails closed without writes when the fresh paginated thread is unreadable (%s)', (_name, pagedComments) => {
    const comments = Array.from({ length: PR_COMMENTS_PAGE_SIZE }, () => ({ body: 'discussion' }));
    const readComments = vi.fn().mockReturnValueOnce([...comments, { body: 'later discussion' }]).mockImplementation(() => {
      if (pagedComments instanceof Error) throw pagedComments;
      return pagedComments;
    });
    const result = run(missingArgs, [], { comments, readComments, freshState: { comments } });
    expect(result.readPrState).toHaveBeenCalledTimes(2);
    expect(readComments).toHaveBeenCalledTimes(2);
    expect(result.exitCode).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.ledgerWrites).toEqual([]);
    expect(result.payload.reason).toBe('comments unreadable — cannot prove no human clearance');
  });

  it.each([
    ['trusted current-head clearance', 'a'.repeat(40), { login: 'chalbert', ...gqlAccount('chalbert') }, false],
    ['trusted stale-head clearance', 'b'.repeat(40), { login: 'chalbert', ...gqlAccount('chalbert') }, true],
    ['untrusted current-head marker', 'a'.repeat(40), { login: 'drive-by' }, true],
    ['current-head marker with no author', 'a'.repeat(40), undefined, true],
  ])('missing-only rearm rechecks fresh %s before any write, even after a plain accept', (_name, headSha, author, allowed) => {
    const comments = [
      { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha }), author },
      { body: buildVerdictComment({ to: 'accepted', actor: 'reviewer', headSha: 'a'.repeat(40) }), author: { login: 'web-everything', ...gqlAccount('web-everything') } },
    ];
    const result = run(missingArgs, [], { freshState: { comments } });
    if (allowed) expect(result.readPrState.mock.calls.length).toBeGreaterThanOrEqual(2); // the post-write verify read adds one
    else expect(result.readPrState).toHaveBeenCalledTimes(2);
    // the stub never mutates labels, so an allowed write ends at the post-write verify (exit 1) after both writes
    if (!allowed) expect(result.exitCode).toBe(1);
    if (allowed) expect(result.calls).toEqual(['postComment', 'setLabels']);
    else {
      expect(result.calls).toEqual([]);
      expect(result.ledgerWrites).toEqual([]);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
    }
  });

  it('plain rearm with a matching --expect-head succeeds with the marker after the label write', () => {
    const { exitCode, calls } = run(['9', '--repo=o/n', `--expect-head=${'a'.repeat(40)}`], [REVIEW_LABELS.changes]);
    expect(exitCode).toBe(0);
    expect(calls).toEqual(['setLabels', 'postComment']);
  });

  describe('crash-safe pinned plain rearm', () => {
    const argv = ['9', '--repo=o/n', `--expect-head=${'a'.repeat(40)}`];
    const verdict = { id: 'IC_crash', body: '🔁 review — changes requested\nFindings',
      createdAt: '2026-10-25T12:00:00Z', author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    const marker = { body: REARM_COMMENT_MARKER + buildRearmVerdictBinding(verdict),
      createdAt: verdict.createdAt, author: verdict.author };
    const options = { comments: [verdict], buildComment: () => REARM_COMMENT_MARKER };

    it('R10 writer interleaving: two pinned rearm consumers that both validated before either swap', () => {
      const cwd = vi.spyOn(process, 'cwd').mockReturnValue(ledgerDir);
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-26T14:00:00Z'));
      try {
        for (const humanHeld of [false, true]) {
          const head = 'a'.repeat(40);
          let labels = ['review:changes', ...(humanHeld ? ['review:human'] : [])];
          const trusted = (id, body) => ({ id, body, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
          const claim = id => trusted(id, `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${head}\``);
          const comments = [verdict, claim('initial'), trusted('stop', buildStandDownComment({
            reason: 'needs-judgment', detail: 'Is code owed?', head,
          })), { id: 'answer', author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: buildOperatorAnswer({
            standDownId: 'stop', actor: 'chalbert', channel: 'fixture', reason: 'No code owed',
            disposition: 'rearm-review', noCodeOwed: true, head,
          }) }, claim('resume')];
          const timeline = [], posted = [], exits = {};
          let startedA = false;
          const state = () => ({ labels: labels.map(name => ({ name })), comments: [...comments],
            headRefOid: head, headRefName: 'lane/x', state: 'OPEN', isDraft: false, body: '' });
          function consume(consumer) {
            const provider = {
              name: 'interleaving-fixture', currentRepo: () => 'o/n',
              readPrState: () => { timeline.push(`${consumer}:read`); return state(); },
              readComments: () => [...comments], readLabels: () => labels.map(name => ({ name })),
              setLabels: (_repo, _pr, spec) => {
                // B reached the actual mutation port, so its pre-swap validation has completed.
                // Complete A before B applies its already-validated swap: no shared lock or CAS.
                if (consumer === 'B' && !startedA) {
                  startedA = true;
                  timeline.push('B:validated');
                  consume('A');
                }
                timeline.push(`${consumer}:swap`);
                labels = [...new Set([...labels.filter(name => !spec.remove.includes(name)),
                  ...(spec.add ? spec.add.split(',') : [])])];
              },
              postComment: (_repo, _pr, body) => {
                timeline.push(`${consumer}:marker`);
                posted.push(body);
                comments.push(trusted(`marker-${consumer}`, body));
              },
            };
            const realExit = process.exit;
            process.exit = code => { const error = new Error('fixture exit'); error.exitCode = code; throw error; };
            exits[consumer] = 0;
            try {
              runReviewLabelCliRaw({ defaultActor: 'test', usage: 'test', fixedTo: 'rearm',
                buildComment: () => REARM_COMMENT_MARKER,
                successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ reason: decision.reason }),
                emit: () => {}, provider, argv, rearmRetrySleep: () => { throw Error('unexpected retry'); },
                appendLedgerVerdict: () => ({ ok: true }),
              });
            } catch (error) {
              if (typeof error.exitCode !== 'number') throw error;
              exits[consumer] = error.exitCode;
            } finally { process.exit = realExit; }
          }
          consume('B');
          expect(exits).toEqual({ B: 0, A: 0 });
          expect(timeline.filter(event => /validated|swap|marker/.test(event))).toEqual([
            'B:validated', 'A:swap', 'A:marker', 'B:swap', 'B:marker',
          ]);
          expect(posted).toEqual([marker.body, marker.body]); // Exactly TWO markers: accepted residual.
          expect(labels).toEqual(humanHeld ? ['review:human'] : ['review:pending']);
          expect(labels).not.toContain('review:changes');
          expect(labels).not.toContain('review:accepted');
          const third = liveLabels => noCodeOwedAuthorization({ comments, liveHead: head, labels: liveLabels, reviews: [] });
          expect(third(labels)).toMatchObject({ allowed: false,
            reason: expect.stringContaining('live review labels do not permit a no-code resume') });
          // Restoring changes is a separate fixture: it reaches consumption instead of the labels guard.
          expect(third([...labels, 'review:changes'])).toMatchObject({ allowed: false,
            reason: expect.stringContaining('operator no-code resume already consumed') });
        }
      } finally { cwd.mockRestore(); vi.useRealTimers(); }
    });

    it('rolls back the exact pre-swap labels after three HTTP 503 comment failures', () => {
      const labels = [REVIEW_LABELS.changes, READY_TO_MERGE_LABEL, REVIEW_LABELS.redteamAccepted, 'unrelated'];
      const result = run(argv, labels, { ...options, postCommentFailures: 3 });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment', 'setLabels']);
      expect(result.labelWrites).toEqual([
        { add: REVIEW_LABELS.pending, remove: [REVIEW_LABELS.changes, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL] },
        { add: [REVIEW_LABELS.changes, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL].join(','), remove: [REVIEW_LABELS.pending] },
      ]);
      expect(result.liveLabels.sort()).toEqual([...labels].sort());
      expect(result.postedBodies).toEqual([]);
      expect(result.payload.error).toMatch(/503.*labels restored/i);
      expect(result.rearmRetrySleep.mock.calls).toEqual([[1000], [1000]]);
    });

    it('retries a transient comment failure and posts exactly one marker', () => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 1 });
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment']);
      expect(result.liveLabels).toEqual([REVIEW_LABELS.pending]);
      expect(result.postedBodies).toEqual([marker.body]);
      expect(result.rearmRetrySleep.mock.calls).toEqual([[1000]]);
    });

    it.each([null, {}, [null], [{ name: '' }]])('refuses unreadable pre-swap labels before writing: %j', labels => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, freshState: { labels } });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.error).toContain('pre-swap labels unreadable');
    });

    it('checks the head again before a comment retry and refuses to write to the moved head', () => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 1,
        postCommentFailureState: () => ({ headRefOid: 'b'.repeat(40) }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment']);
      expect(result.postedBodies).toEqual([]);
      expect(result.payload.error).toContain('live head differs from --expect-head');
    });

    it('checks the head before rollback and reports unmarked pending when the pin moved', () => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
          .mockReturnValue({ headRefOid: 'b'.repeat(40) }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment']);
      expect(result.liveLabels).toEqual([REVIEW_LABELS.pending]);
      expect(result.postedBodies).toEqual([]);
      expect(result.payload.error).toMatch(/503.*live head differs from --expect-head.*review:pending without a marker/i);
    });

    it('names the unmarked pending state explicitly when rollback also fails', () => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3, rollbackFailure: true });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment', 'setLabels']);
      expect(result.liveLabels).toEqual([REVIEW_LABELS.pending]);
      expect(result.postedBodies).toEqual([]);
      expect(result.payload.error).toMatch(/503.*rollback unavailable.*review:pending without a marker/i);
    });

    it('refuses rollback when a same-head human clearance arrives during the third failed comment attempt', () => {
      const clearance = { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }),
        author: { login: 'chalbert', ...gqlAccount('chalbert') } };
      const labels = [REVIEW_LABELS.accepted, READY_TO_MERGE_LABEL];
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
          .mockReturnValue({ comments: [verdict, clearance], labels: labels.map(name => ({ name })) }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment']);
      expect(result.labelWrites).toHaveLength(1);
      expect(result.liveLabels).toEqual(labels);
      expect(result.postedBodies).toEqual([]);
      expect(result.readPrState.mock.results.at(-1).value.headRefOid).toBe('a'.repeat(40));
      expect(result.payload.error).toMatch(/503.*rollback failed.*human clearance.*inspect the current review state/i);
    });

    it.each([
      ['a newer changes verdict', { ...verdict, id: 'IC_newer' }],
      ['an edited changes verdict', { ...verdict, body: `${verdict.body}\nNew finding` }],
      ['a new acceptance before its label swap', { ...verdict, id: 'IC_accept',
        body: buildVerdictComment({ to: 'accepted', actor: 'reviewer', headSha: 'a'.repeat(40) }) }],
    ])('refuses rollback after %s on the same head while labels remain pending', (_name, newerVerdict) => {
      const comments = newerVerdict.id === verdict.id ? [newerVerdict] : [verdict, newerVerdict];
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
          .mockReturnValue({ comments }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment']);
      expect(result.labelWrites).toHaveLength(1);
      expect(result.liveLabels).toEqual([REVIEW_LABELS.pending]);
      expect(result.postedBodies).toEqual([]);
      expect(result.payload.error).toMatch(/503.*verdict evidence changed before rollback.*newer review state retained/i);
    });

    it.each([
      [], [REVIEW_LABELS.changes], [REVIEW_LABELS.accepted], [REVIEW_LABELS.human],
      [REVIEW_LABELS.pending, REVIEW_LABELS.heldMechanical],
      [REVIEW_LABELS.pending, READY_TO_MERGE_LABEL], [REVIEW_LABELS.pending, 'review:future'],
    ].map(labels => [labels]))('refuses rollback when the expected re-arm labels have changed: %j', labels => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
          .mockReturnValue({ labels: labels.map(name => ({ name })) }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment']);
      expect(result.labelWrites).toHaveLength(1);
      expect(result.liveLabels).toEqual(labels);
      expect(result.payload.error).toMatch(/503.*labels changed before rollback.*newer review state retained/i);
    });

    it.each([
      ['comments', { comments: null }], ['labels', { labels: null }], ['label entry', { labels: [null] }],
    ])('refuses rollback with unreadable %s', (_name, state) => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null).mockReturnValue(state) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment']);
      expect(result.labelWrites).toHaveLength(1);
      expect(result.payload.error).toMatch(/503.*rollback failed.*unreadable.*inspect the current review state/i);
    });

    it('allows rollback after unrelated labels and untrusted comments arrive without removing them', () => {
      const result = run(argv, [REVIEW_LABELS.changes], { ...options, postCommentFailures: 3,
        postCommentFailureState: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(null)
          .mockReturnValue({ labels: [{ name: REVIEW_LABELS.pending }, { name: 'unrelated' }],
            comments: [verdict, { ...verdict, id: 'IC_untrusted', author: { login: 'drive-by' } }] }) });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['setLabels', 'postComment', 'postComment', 'postComment', 'setLabels']);
      expect(result.liveLabels.sort()).toEqual([REVIEW_LABELS.changes, 'unrelated'].sort());
      expect(result.payload.error).toMatch(/503.*labels restored/i);
    });

    it.each([
      ['missing marker', [verdict], true],
      ['covering marker later in the same second', [verdict, marker], false],
      ['legacy covering marker later in the same second', [verdict, { ...marker, body: REARM_COMMENT_MARKER }], false],
      ['marker before verdict in the same second', [marker, verdict], true],
      ['untrusted covering marker', [verdict, { ...marker, author: { login: 'drive-by' } }], true],
      ['marker bound to another verdict', [verdict, { ...marker, body: REARM_COMMENT_MARKER + buildRearmVerdictBinding({ ...verdict, id: 'IC_other' }) }], true],
    ])('resumes pending with %s without swapping labels', (_name, comments, posts) => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, comments });
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual(posts ? ['postComment'] : []);
      expect(result.labelWrites).toEqual([]);
      expect(result.postedBodies).toEqual(posts ? [marker.body] : []);
    });

    it.each([[], [{ ...verdict, id: undefined }]].map(comments => [comments]))('refuses resume without an identifiable changes verdict: %j', comments => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, comments });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.reason).toContain('nothing to re-arm');
    });

    it('avoids a duplicate if a covering marker arrives before the resumed write', () => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, freshState: { comments: [verdict, marker] } });
      expect(result.exitCode).toBe(0);
      expect(result.calls).toEqual([]);
    });

    it('refuses resume if a newer changes verdict arrives before the marker write', () => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options,
        freshState: { comments: [verdict, { ...verdict, id: 'IC_newer' }] } });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.error).toContain('latest changes verdict changed');
    });

    it('refuses resume when a concurrent changes label replaces pending', () => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options,
        freshState: { labels: [{ name: REVIEW_LABELS.changes }] } });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.error).toContain('pending re-arm state changed');
    });

    it('refuses a resumed marker write when the head changes', () => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, freshState: { headRefOid: 'b'.repeat(40) } });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.error).toContain('live head differs from --expect-head');
    });

    it('refuses resume if a human clearance arrives before the marker write', () => {
      const clearance = { body: buildVerdictComment({ to: 'clear-human', actor: 'operator', headSha: 'a'.repeat(40) }), author: { login: 'chalbert', ...gqlAccount('chalbert') } };
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, freshState: { comments: [verdict, clearance] } });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual([]);
      expect(result.payload.reason).toBe('head carries a human clearance — a rearm never undoes it');
    });

    it('leaves a failed resume pending for retry without inventing rollback labels', () => {
      const result = run(argv, [REVIEW_LABELS.pending], { ...options, postCommentFailures: 3 });
      expect(result.exitCode).toBe(1);
      expect(result.calls).toEqual(['postComment', 'postComment', 'postComment']);
      expect(result.liveLabels).toEqual([REVIEW_LABELS.pending]);
      expect(result.payload.error).toMatch(/503.*review:pending without a marker/i);
    });

    it('does not consume a round on rollback; a clean retry counts once and the orphan repair cap still caps', () => {
      const comments = [verdict,
        { ...marker, body: FIX_END_MARKER },
        ...Array.from({ length: 2 }, () => ({ ...marker, body: `${ORPHAN_GUARD_MARKER} — re-dispatched a fixer` }))];
      const failed = run(argv, [REVIEW_LABELS.changes], { ...options, comments, postCommentFailures: 3 });
      expect(failed.exitCode).toBe(1);
      expect(failed.liveLabels).toEqual([REVIEW_LABELS.changes]);
      expect(countRearmComments(comments)).toBe(0);
      expect(failed.postedBodies).toEqual([]);
      const plan = planOrphanFixRound({ pr: { labels: failed.liveLabels, comments, headRefOid: 'a'.repeat(40) },
        nowMs: Date.parse('2026-10-26T12:00:00Z'), cap: 2 });
      expect(plan.decision).toBe('escalate');
      expect(plan.reason).toContain('cap 2');
      const retry = run(argv, failed.liveLabels, { ...options, comments });
      expect(retry.exitCode).toBe(0);
      expect(retry.postedBodies).toEqual([marker.body]);
      const completed = [...comments, ...retry.postedBodies.map(body => ({ ...marker, body }))];
      expect(countRearmComments(completed)).toBe(1);
      const resumed = run(argv, retry.liveLabels, { ...options, comments: completed });
      expect(resumed.exitCode).toBe(0);
      expect(resumed.calls).toEqual([]);
    });
  });

  it('plain rearm refuses a different live head before any write', () => {
    const { exitCode, calls, payload } = run(['9', '--repo=o/n', `--expect-head=${'b'.repeat(40)}`], [REVIEW_LABELS.changes]);
    expect(exitCode).toBe(1);
    expect(payload.error).toContain('live head differs from --expect-head');
    expect(calls).toEqual([]);
  });

  it.each(['b'.repeat(40), null])('plain rearm refuses a changed or missing head before any write, leaving no re-arm marker: %s', headRefOid => {
    const { exitCode, calls, payload } = run(['9', '--repo=o/n', `--expect-head=${'a'.repeat(40)}`],
      [REVIEW_LABELS.changes], { freshState: { headRefOid } });
    expect(exitCode).toBe(1);
    expect(payload.error).toContain('live head differs from --expect-head');
    expect(calls).toEqual([]);
  });

  it('plain rearm refuses a head that moves on the second read after the initial pin check, leaving no label or re-arm marker', () => {
    const expectedHead = 'a'.repeat(40);
    // The first read passes the initial pin check; only the second read sees the push.
    const { exitCode, calls, payload, readPrState } = run(['9', '--repo=o/n', `--expect-head=${expectedHead}`],
      [REVIEW_LABELS.changes], { headRefOid: expectedHead, freshState: { headRefOid: 'b'.repeat(40) } });
    expect(readPrState).toHaveBeenCalledTimes(2);
    expect(readPrState.mock.results.map(({ value }) => value.headRefOid)).toEqual([expectedHead, 'b'.repeat(40)]);
    expect(exitCode).toBe(1);
    expect(payload.error).toContain('live head differs from --expect-head');
    expect(calls).not.toContain('setLabels');
    expect(calls).not.toContain('postComment');
    expect(calls).toEqual([]);
  });

  it('plain rearm of an accepted PR refuses a second-read head change before the label write and leaves no re-arm marker', () => {
    const expectedHead = 'a'.repeat(40);
    const movedHead = 'b'.repeat(40);
    // An accepted PR swaps before commenting, so this reaches the label-write pin check.
    // Only the second read reports the push; later reads return the original head so
    // the marker-write check cannot mask a missing label-write check.
    const { exitCode, calls, payload, readPrState } = run(['9', '--repo=o/n', `--expect-head=${expectedHead}`],
      [REVIEW_LABELS.accepted], { headRefOid: expectedHead, freshState: { headRefOid: movedHead }, swapState: { headRefOid: expectedHead } });
    expect(readPrState).toHaveBeenCalledTimes(2);
    expect(readPrState.mock.results.map(({ value }) => value.headRefOid)).toEqual([expectedHead, movedHead]);
    expect(exitCode).toBe(1);
    expect(payload.error).toContain('live head differs from --expect-head');
    expect(calls).not.toContain('setLabels');
    expect(calls).not.toContain('postComment');
    expect(calls).toEqual([]);
  });

  it('plain rearm handles head movement between marker and label writes without leaving a marker that suppresses recovery', () => {
    const expectedHead = 'a'.repeat(40);
    const movedHead = 'b'.repeat(40);
    // The initial read and first write's pin match. Only the second write's
    // pin sees the push, isolating the window missed by the second-read tests.
    const { exitCode, calls, payload, readPrState } = run(['9', '--repo=o/n', `--expect-head=${expectedHead}`],
      [REVIEW_LABELS.changes], { headRefOid: expectedHead, freshState: { headRefOid: expectedHead }, swapState: { headRefOid: movedHead } });
    expect(readPrState).toHaveBeenCalledTimes(3);
    expect(readPrState.mock.results.map(({ value }) => value.headRefOid)).toEqual([expectedHead, expectedHead, movedHead]);
    expect(exitCode).toBe(1);
    expect(payload.error).toContain('live head differs from --expect-head');
    expect(calls).not.toContain('postComment');
    expect(calls).toEqual(['setLabels']);
  });

  it.each(['', 'abcdef0', 'z'.repeat(40), 'a'.repeat(41)])('plain rearm refuses non-40-hex --expect-head=%s', head => {
    const { exitCode, calls, payload } = run(['9', '--repo=o/n', `--expect-head=${head}`], [REVIEW_LABELS.changes]);
    expect(exitCode).not.toBe(0);
    expect(payload.error).toContain('full 40-hex SHA');
    expect(calls).toEqual([]);
  });

  it('only-if fails closed on any value other than accepted, before any write', () => {
    const { exitCode, calls, payload } = run(['9', '--repo=o/n', '--only-if=changes'], [REVIEW_LABELS.changes]);
    expect(exitCode).not.toBe(0);
    expect(payload.error).toMatch(/--only-if/);
    expect(calls).toEqual([]);
  });
});

/**
 * #2897 — WHERE A `--body-file` MAY LIVE.
 *
 * The guard exists because the file's contents are published to a PUBLIC PR and cannot be unpublished, so an
 * unconstrained path turns a review CLI into an exfiltration primitive. This widens the allowlist and never
 * removes the check.
 *
 * What was wrong: the roots were `process.cwd()` and `tmpdir()` compared AS WRITTEN. On macOS `tmpdir()` is a
 * per-user folder under `/var/folders/…`, so the conventional shared `/tmp` was refused — and `/tmp` is itself
 * a symlink to `/private/tmp` there, so even naming the real temp dir could be refused on spelling. A caller
 * who cannot use the sanctioned flag hand-rolls a comment instead, which is the exact bypass #2882 closed. A
 * usability defect that pushes people off the safe path is a safety defect one step removed.
 */
describe('checkBodyFileLocation (#2897)', () => {
  const TMP = realpathSync(tmpdir());

  it('accepts the OS temp dir', () => {
    expect(checkBodyFileLocation(join(TMP, 'verdict.md'), bodyFileRoots()).ok).toBe(true);
  });

  /**
   * THE macOS CASE, tested by SHAPE because it cannot be reproduced here. On Linux `tmpdir()` IS `/tmp`, so a
   * host-dependent assertion passes either way — dropping `/tmp` from the roots reddened nothing until this
   * was written. On macOS `tmpdir()` is a per-user folder under `/var/folders/…` and `/tmp` is neither it nor
   * a prefix of it, which is the whole reason the shared path is listed explicitly.
   */
  it('lists the conventional shared /tmp explicitly, not merely via tmpdir()', () => {
    expect(bodyFileRoots('/repo', '/var/folders/ab/T')).toContain('/tmp');
  });

  it('accepts /tmp on a host whose OS temp dir is somewhere else entirely', () => {
    // THE PATH UNDER TEST IS THE LITERAL `/tmp`, not `join(TMP, …)` — and that is the whole point of the case.
    // The claim is "`/tmp` is accepted EVEN WHEN the OS temp dir is somewhere else", so the roots are a
    // synthetic macOS-ish pair and the path must be the one the shared root is supposed to rescue.
    //
    // Using `join(TMP, …)` made this pass on Linux for the wrong reason and fail on every Mac for the right
    // one: there `TMP` IS `/tmp`, so it matched the shared root by coincidence; on macOS `TMP` resolves to
    // `/private/var/folders/<hash>/T`, which matches none of the three roots, so the assertion inverted. It
    // reddened for every macOS developer, on `main`, unattributable to any change — and three separate agents
    // each spent time ruling it out of their own work before reporting it (#3327). A test that fails for
    // everyone and belongs to no one teaches readers to discount a red suite, which costs more than the test
    // was ever worth.
    const macOsish = bodyFileRoots('/repo', '/var/folders/ab/T');
    expect(checkBodyFileLocation('/tmp/verdict.md', macOsish).ok).toBe(true);
    // …and without the shared root it would be refused, which is the defect this closes.
    expect(checkBodyFileLocation('/tmp/verdict.md', ['/repo', '/var/folders/ab/T']).ok).toBe(false);
  });

  it('accepts a scratch path nested under a temp root — an agent session scratchpad is not special', () => {
    expect(checkBodyFileLocation(join(TMP, 'claude-0', 'session', 'verdict.md'), bodyFileRoots()).ok).toBe(true);
  });

  it('accepts a file under the repo root', () => {
    expect(checkBodyFileLocation(join(realpathSync(process.cwd()), '.operations', 'v.md'), bodyFileRoots()).ok).toBe(true);
  });

  // THE GUARD IS INTACT. This is the direction that matters: the check exists to stop the CLI publishing
  // whatever a stale shell variable happened to point at.
  // `/etc` stands in for "a real directory outside every root" (the home used to, but hermetic test runs give each
  // file a private HOME under the temp dir, which IS a root — card xcu4cqf).
  it('still refuses a path outside every root', () => {
    for (const p of [join(OUTSIDE_EVERY_ROOT, '.ssh', 'config'), '/etc/passwd', join(OUTSIDE_EVERY_ROOT, 'notes.md')]) {
      expect(checkBodyFileLocation(p, bodyFileRoots()).ok).toBe(false);
    }
  });

  // Resolved on BOTH sides, so a root reached by a different spelling is not refused for it.
  it('compares resolved paths, so a symlinked temp dir is not refused on spelling', () => {
    const dir = mkdtempSync(join(TMP, 'bodyfile-'));
    const link = join(TMP, `bodyfile-link-${process.pid}`);
    try {
      symlinkSync(dir, link);
      expect(checkBodyFileLocation(join(link, 'v.md'), bodyFileRoots()).ok).toBe(true);
      // …and a symlink pointing OUT of the allowlist is still refused, which is the half that matters.
      const escape = join(TMP, `bodyfile-escape-${process.pid}`);
      symlinkSync(OUTSIDE_EVERY_ROOT, escape);
      expect(checkBodyFileLocation(join(escape, 'passwd'), bodyFileRoots()).ok).toBe(false);
      rmSync(escape, { force: true });
    } finally {
      rmSync(link, { force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /**
   * A path whose PARENTS do not exist yet must still be compared in resolved form. Resolving only the
   * immediate parent left the literal path when an intermediate directory was absent, and a literal path
   * compared against resolved roots is the very spelling mismatch this widening exists to end: on macOS
   * `/tmp/scratch/verdict.md` under a not-yet-created `scratch/` was refused against a root resolved to
   * `/private/tmp`. Writing to a fresh scratch directory is the ordinary case.
   */
  it('accepts a path under a temp root whose intermediate directories do not exist yet', () => {
    const fresh = join(TMP, `no-such-dir-${process.pid}`, 'deeper', 'verdict.md');
    expect(existsSync(dirname(fresh))).toBe(false);
    expect(checkBodyFileLocation(fresh, bodyFileRoots()).ok).toBe(true);
  });

  /**
   * THE macOS SHAPE, built here because it cannot be reproduced by host: `/tmp` is not a symlink on Linux, so
   * an assertion that merely uses a missing directory under `/tmp` passes with or without the fix. What
   * matters is a root that IS a symlink AND a target whose parents do not exist — resolving only the
   * immediate parent then leaves a LITERAL path compared against a RESOLVED root, and refuses it.
   */
  it('resolves through a SYMLINKED root even when the path below it does not exist yet', () => {
    const realRoot = mkdtempSync(join(TMP, 'allow-real-'));
    const linkRoot = join(TMP, `allow-link-${process.pid}`);
    try {
      symlinkSync(realRoot, linkRoot);
      const target = join(linkRoot, 'not-created-yet', 'verdict.md');
      expect(existsSync(dirname(target))).toBe(false);
      expect(checkBodyFileLocation(target, [linkRoot]).ok).toBe(true);
    } finally {
      rmSync(linkRoot, { force: true });
      rmSync(realRoot, { recursive: true, force: true });
    }
  });

  it('still refuses a nonexistent path OUTSIDE every root — resolving the ancestor is not a loophole', () => {
    expect(checkBodyFileLocation('/nowhere/at/all/verdict.md', bodyFileRoots()).ok).toBe(false);
    expect(checkBodyFileLocation(join(OUTSIDE_EVERY_ROOT, 'no-such-dir', 'v.md'), bodyFileRoots()).ok).toBe(false);
  });

  // A root that does not resolve is dropped rather than compared as written, so a platform without `/tmp`
  // simply has one fewer root instead of a phantom that matches nothing.
  it('drops a root that does not exist, and reports the ones that do', () => {
    const out = checkBodyFileLocation('/nowhere/v.md', [TMP, '/definitely-not-here']);
    expect(out.ok).toBe(false);
    expect(out.roots).toEqual([TMP]);
  });
});

/**
 * ────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * #3334 — THE REASONLESS-BOUNCE REFUSAL, IN THE SINGLE HOME AND REACHABLE ON EVERY ROUTE.
 *
 * WHAT WENT WRONG. #1572's refusal — a `changes` verdict with zero juror findings and no stated reason is
 * unpublishable — was implemented in ONE caller, `we:scripts/operations/review-pr.mjs`'s `record` step. Two other
 * sanctioned write paths carried no such check, and a real reasonless bounce landed on PR #1593: "✅ pass — no
 * blocking findings … Findings (0) … _No findings._" directly above "Decision: `changes`", no reason anywhere.
 *
 * WHY THE ASSERTIONS ARE PER ROUTE, NOT ONE CORE TEST. A shared helper that one caller forgets to invoke is
 * EXACTLY the defect being fixed, so "the core refuses it" proves nothing about the route that never asks the
 * core. Each of the three sanctioned paths is exercised through its own entry point below.
 *
 * AND WHY HALF OF THEM ASSERT THE NEGATIVE DIRECTION. A guard that also blocks legitimate bounces is worse than
 * the hole it closes: it makes the sanctioned path unusable and pushes reviewers back to a raw `gh` label edit,
 * which is the attribution loss the single home exists to prevent.
 * ────────────────────────────────────────────────────────────────────────────────────────────────────────────
 */

/** A write-up in the exact shape `renderVerdictWriteUp` emits for a PASSING panel with N findings. */
const writeUp = ({ findings = 0, reason = '' } = {}) => [
  '## Human review verdict — o/n#1593',
  '',
  findings ? '**Verdict:** ⚠️ changes requested' : '**Verdict:** ✅ pass — no blocking findings',
  '',
  '### Panel verdicts',
  '',
  '| lens | required | verdict |',
  '| --- | --- | --- |',
  '| correctness | mandatory | accept |',
  '',
  `### Findings (${findings})`,
  '',
  ...(findings
    ? ['**correctness** (1)', '- the isolation claim is false: nothing sets cwd to a lane']
    : ['_No findings._']),
  '',
  '---',
  '',
  '**Decision:** `changes` — recorded by operator.',
  ...(reason ? ['', '**Why this was overridden.** The operator gave this reason:', '', `> ${reason}`, ''] : []),
  '**Lenses:** `correctness` — 1 juror(s).',
  'Net basis: `a..b` — 3 net changed file(s) vs current main (#2450).',
].join('\n');

describe('#3334 — the pure core refuses a reasonless bounce, and NOTHING else', () => {
  const decide = (o) => decideSetLabel({ to: 'changes', currentLabels: pending, ...o });

  it('REFUSES `changes` with zero findings and no reason — the PR #1593 case, in the home beside INVARIANT 2', () => {
    const d = decide({ findingCount: 0, reason: '' });
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe(REASONLESS_BOUNCE_REFUSAL);
    // A refusal that still named a swap would be worse than none — a caller reading `addLabel` would apply it.
    expect(d.addLabel).toBe('');
    expect(d.removeLabels).toEqual([]);
  });

  // ── THE NEGATIVE DIRECTION ────────────────────────────────────────────────────────────────────────────────
  it('ALLOWS a bounce carrying findings — the findings ARE the reason, and they are already rendered', () => {
    const d = decide({ findingCount: 1, reason: '' });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.changes);
    expect(d.removeLabels).toEqual([
      REVIEW_LABELS.pending, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL,
      ADVISORY_LABELS.ACCEPTED, ADVISORY_LABELS.CHANGES,
    ]);
  });

  it('ALLOWS a bounce carrying a stated reason over zero findings — the operator override the guard is FOR', () => {
    const d = decide({ findingCount: 0, reason: 'the lane guard is asserted on the wrong process' });
    expect(d.allowed).toBe(true);
    expect(d.addLabel).toBe(REVIEW_LABELS.changes);
  });

  it('ALLOWS an UNKNOWN finding count — absence of a count is not evidence of an empty one', () => {
    expect(decide({}).allowed).toBe(true);
    expect(decide({ findingCount: null }).allowed).toBe(true);
    expect(decide({ findingCount: undefined, reason: '' }).allowed).toBe(true);
    expect(decide({ findingCount: 'not a number' }).allowed).toBe(true);
  });

  it('treats a whitespace-only reason as no reason — the author still learns nothing', () => {
    expect(decide({ findingCount: 0, reason: '  \n\t ' }).allowed).toBe(false);
  });

  it('leaves review:human standing on a refusal, exactly as an allowed bounce does', () => {
    expect(decideSetLabel({ to: 'changes', currentLabels: human, findingCount: 0 }).keepsHuman).toBe(true);
  });

  // TOTALITY: the guard binds ONE target. Every other member of the closed set is untouched by the new inputs,
  // asserted here rather than assumed, because the inputs now reach every branch of the decider.
  it('touches NO target but `changes`, over the whole closed set and every starting label', () => {
    for (const to of REVIEW_LABEL_TARGETS) {
      if (to === 'changes') continue;
      for (const currentLabels of [human, pending, accepted, neither, []]) {
        const withInputs = decideSetLabel({ to, currentLabels, findingCount: 0, reason: '' });
        const without = decideSetLabel({ to, currentLabels });
        expect(withInputs).toEqual(without);
        expect(withInputs.reason).not.toBe(REASONLESS_BOUNCE_REFUSAL);
      }
    }
  });

  it('the predicate itself is exported and answers only about `changes` (#3334)', () => {
    expect(isReasonlessBounce({ to: 'changes', findingCount: 0, reason: '' })).toBe(true);
    expect(isReasonlessBounce({ to: 'changes', findingCount: 0, reason: 'x' })).toBe(false);
    expect(isReasonlessBounce({ to: 'changes', findingCount: 2, reason: '' })).toBe(false);
    expect(isReasonlessBounce({ to: 'changes' })).toBe(false);
    expect(isReasonlessBounce({ to: 'accepted', findingCount: 0, reason: '' })).toBe(false);
    expect(isReasonlessBounce()).toBe(false);
  });
});

describe('#3334 — bounceEvidenceFromWriteUp reads both inputs off the body that will be published', () => {
  it('reads the rendered finding count', () => {
    expect(bounceEvidenceFromWriteUp(writeUp({ findings: 0 })).findingCount).toBe(0);
    expect(bounceEvidenceFromWriteUp(writeUp({ findings: 1 })).findingCount).toBe(1);
  });

  it('reads the operator reason out of the write-up — the label sink passes NO --reason flag', () => {
    const ev = bounceEvidenceFromWriteUp(writeUp({ findings: 0, reason: 'the lane guard is asserted wrong' }));
    expect(ev.findingCount).toBe(0);
    expect(ev.reason).toMatch(/the lane guard is asserted wrong/);
  });

  // A HAND-WRITTEN BODY IS UNKNOWN, NEVER ZERO. Only a rendered write-up can assert "zero findings"; prose IS
  // the statement of what to fix, and #xd6moh1 already refuses an empty one.
  it('reports an UNKNOWN count for a body with no rendered heading', () => {
    expect(bounceEvidenceFromWriteUp('fix the guard: it asserts on the wrong process').findingCount).toBe(null);
    expect(bounceEvidenceFromWriteUp('').findingCount).toBe(null);
    expect(bounceEvidenceFromWriteUp(undefined).findingCount).toBe(null);
  });

  it('does not mistake the panel table or a finding bullet for a reason', () => {
    expect(bounceEvidenceFromWriteUp(writeUp({ findings: 1 })).reason).toBe('');
    expect(bounceEvidenceFromWriteUp(writeUp({ findings: 0 })).reason).toBe('');
  });
});

/**
 * ROUTE 1 of 3 — THE DIRECT CLI (`we:scripts/review-set-label.mjs`), through the real `runReviewLabelCli` with a
 * stub provider. The refusal has to precede the provider entirely: a bounce that posted its comment and then
 * refused the swap would leave a durable "Decision: `changes`" on a PR carrying no `review:changes`.
 */
describe('#3334 route 1/3 — the direct CLI refuses a reasonless bounce and writes NOTHING', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => '# verdict body',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };

  function stubProvider({ labels = ['review:pending'] } = {}) {
    const calls = [];
    return {
      calls,
      name: 'stub',
      currentRepo: () => 'o/n',
      readPrState: () => {
        calls.push('readPrState');
        return { labels: labels.map((name) => ({ name })), comments: [], headRefOid: 'a'.repeat(40), headRefName: 'lane/x', state: 'OPEN', body: '' };
      },
      readLabels: () => labels.map((name) => ({ name })),
      setLabels: () => { calls.push('setLabels'); },
      postComment: () => { calls.push('postComment'); },
    };
  }

  function run({ provider, argv, verdictBody }) {
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, emit: (l) => chunks.push(String(l)), provider, argv, verdictBody }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }

  const ARGV = ['1593', '--repo=o/n', '--to=changes', '--actor=op'];

  it('REFUSES the PR #1593 body — 0 findings, no reason — before the provider is touched', () => {
    const p = stubProvider();
    const { exitCode, payload } = run({ provider: p, argv: ARGV, verdictBody: writeUp({ findings: 0 }) });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toBe(REASONLESS_BOUNCE_REFUSAL);
    expect(p.calls).not.toContain('setLabels');
    expect(p.calls).not.toContain('postComment');
  });

  it('ALLOWS the same bounce once --reason states one — and the swap actually lands', () => {
    const p = stubProvider();
    const { exitCode, payload } = run({
      provider: p,
      argv: [...ARGV, '--reason=the lane guard is asserted on the wrong process'],
      verdictBody: writeUp({ findings: 0 }),
    });
    expect(exitCode).toBe(0);
    expect(payload.ok).toBe(true);
    expect(p.calls).toContain('setLabels');
  });

  it('ALLOWS a bounce whose write-up carries findings, with no --reason at all', () => {
    const p = stubProvider();
    const { exitCode } = run({ provider: p, argv: ARGV, verdictBody: writeUp({ findings: 1 }) });
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });

  it('ALLOWS a hand-written prose bounce — an unknown count is not an empty one', () => {
    const p = stubProvider();
    const { exitCode } = run({ provider: p, argv: ARGV, verdictBody: 'the guard asserts on the wrong process' });
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });

  it('does not touch --to=accepted, whose write-up also renders `Findings (0)` on a clean pass', () => {
    const p = stubProvider();
    const { exitCode } = run({
      provider: p, argv: ['1593', '--repo=o/n', '--to=accepted', '--actor=op'], verdictBody: writeUp({ findings: 0 }),
    });
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });

  it('does not touch the conveyor rearm target, which carries no findings by design', () => {
    const p = stubProvider({ labels: ['review:changes'] });
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try {
      runReviewLabelCli({
        ...CFG, emit: (l) => chunks.push(String(l)), provider: p, argv: ['1593', '--repo=o/n'], fixedTo: 'rearm',
      });
    } catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });
});

/**
 * F4 (`#verdict-ledger-pr-state-store` rule 4), caller contract for `review-set-label`: a CLEARING verdict whose git
 * ledger write missed must not swap the label; a HOLDING one still swaps. The miss is forced the way production
 * would meet it: the operator NAMES the `dual` store and no git board resolves.
 */
describe('F4 — review-set-label honours a clearing ledger write miss', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => '# verdict body',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };
  const saved = {};
  let ledgerDir;
  beforeEach(() => {
    ledgerDir = mkdtempSync(join(tmpdir(), 'rsl-f4-'));
    for (const k of ['WE_VERDICT_LEDGER_DIR', 'WE_VERDICT_LEDGER_STORE', 'WE_VERDICT_LEDGER_BOARD']) saved[k] = process.env[k];
    process.env.WE_VERDICT_LEDGER_DIR = ledgerDir;
    process.env.WE_VERDICT_LEDGER_STORE = 'dual';
    delete process.env.WE_VERDICT_LEDGER_BOARD;
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(ledgerDir, { recursive: true, force: true });
    rmSync(`${ledgerDir}-locks`, { recursive: true, force: true });
  });

  function stubProvider(labels) {
    const calls = [];
    return {
      calls,
      name: 'stub',
      currentRepo: () => 'o/n',
      readPrState: () => ({ labels: labels.map((name) => ({ name })), comments: [], headRefOid: 'a'.repeat(40), headRefName: 'lane/x', state: 'OPEN', body: '' }),
      readLabels: () => labels.map((name) => ({ name })),
      setLabels: () => { calls.push('setLabels'); },
      postComment: () => { calls.push('postComment'); },
    };
  }
  function run(provider, argv) {
    const chunks = [];
    const realExit = process.exit.bind(process);
    const realErr = process.stderr.write.bind(process.stderr);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    process.stderr.write = () => true;
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, emit: (l) => chunks.push(String(l)), provider, argv, verdictBody: 'prose verdict' }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; process.stderr.write = realErr; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }

  it('a CLEARING target (accepted) whose git write missed makes no label swap, posts no comment, and exits non-zero', () => {
    const p = stubProvider(['review:pending']);
    const { exitCode, payload } = run(p, ['77', '--repo=o/n', '--to=accepted', '--actor=op']);
    expect(exitCode).toBe(1);
    expect(payload.error).toMatch(/write refused for a clearing verdict/);
    expect(payload.error).toContain('no git board configured');
    expect(p.calls).toEqual([]);
  });

  it('a CLEARING target whose git write landed but whose HOME write failed also makes no label swap', () => {
    // Point the home ledger under a regular file so the home write throws, with a board whose git write succeeds is
    // not injectable through the CLI; the unwritable home dir alone refuses the append (ok:false, no ledgerWriteMiss).
    const blocker = join(ledgerDir, 'blocker');
    writeFileSync(blocker, 'x');
    process.env.WE_VERDICT_LEDGER_DIR = join(blocker, 'ledger');
    delete process.env.WE_VERDICT_LEDGER_STORE; // default store under test = home: the home failure is the only failure
    const p = stubProvider(['review:pending']);
    const { exitCode } = run(p, ['77', '--repo=o/n', '--to=accepted', '--actor=op']);
    expect(exitCode).toBe(1);
    expect(p.calls).toEqual([]);
  });

  it('a HOLDING target (changes) whose git write missed STILL swaps: the hold must apply with the transport down', () => {
    const p = stubProvider(['review:pending']);
    const { exitCode } = run(p, ['77', '--repo=o/n', '--to=changes', '--actor=op', '--reason=needs a fix']);
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });

  it('on the default store (no named store, no board): a clearing target is NOT refused (unconfigured default stays home)', () => {
    delete process.env.WE_VERDICT_LEDGER_STORE;
    const p = stubProvider(['review:pending']);
    const { exitCode } = run(p, ['77', '--repo=o/n', '--to=accepted', '--actor=op']);
    expect(exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
  });
});

/**
 * ROUTE 2 of 3 — `we:scripts/operations/review-pr.mjs`'s `record` step. That step SHELLS this CLI
 * (`we:scripts/operations/review-pr-io.mjs`'s label sink builds the argv), so its enforcement point is the CLI
 * above — but with one property that route alone has: the sink passes `--body-file=` and NO `--reason`, because
 * `renderVerdictWriteUp` renders the operator's reason INTO the body. A guard reading only the flag would refuse
 * every reasoned bounce recorded through the declared operation. That is asserted here, on this route's own argv.
 *
 * The sink's other half is `isPreWriteRefusal`: a refusal it recognises marks the effect entry `failed` (retried),
 * and one it does not is INDETERMINATE and costs a person. The refusal is decided by the pure core before the
 * provider exists, so it is provably pre-write and must be on that list.
 */
describe('#3334 route 2/3 — review-pr\'s record step, whose argv carries the reason in the BODY', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => '# verdict body',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
  };

  function runSinkArgv({ verdictBody, labels = ['review:pending'] }) {
    const calls = [];
    const provider = {
      name: 'stub',
      currentRepo: () => 'o/n',
      readPrState: () => ({ labels: labels.map((name) => ({ name })), comments: [], headRefOid: 'a'.repeat(40), headRefName: 'lane/x', state: 'OPEN', body: '' }),
      readLabels: () => labels.map((name) => ({ name })),
      setLabels: () => { calls.push('setLabels'); },
      postComment: () => { calls.push('postComment'); },
    };
    // The EXACT flag set `createReviewPrSinks`'s LABEL sink builds: pr, --repo, --to, --actor, --body-file.
    // There is deliberately no `--reason` — that is the property under test.
    const argv = ['1593', '--repo=o/n', '--to=changes', '--actor=claude-review-pr', '--body-file=/tmp/x.md'];
    const chunks = [];
    const realExit = process.exit.bind(process);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, emit: (l) => chunks.push(String(l)), provider, argv, verdictBody }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}'), calls };
  }

  it('REFUSES the reasonless write-up the record step would post', () => {
    const { exitCode, payload, calls } = runSinkArgv({ verdictBody: writeUp({ findings: 0 }) });
    expect(exitCode).not.toBe(0);
    expect(payload.error).toBe(REASONLESS_BOUNCE_REFUSAL);
    expect(calls).toEqual([]);
  });

  // THE NEGATIVE DIRECTION, AND THE ONE THIS ROUTE COULD HAVE GOT WRONG: a reasoned override arrives with the
  // reason inside the body and no `--reason` flag anywhere in the argv.
  it('ALLOWS an operator override whose reason rides the BODY, with no --reason flag in the argv', () => {
    const body = writeUp({ findings: 0, reason: 'the isolation claim is unproven; assert the juror cwd' });
    const { exitCode, calls } = runSinkArgv({ verdictBody: body });
    expect(exitCode).toBe(0);
    expect(calls).toContain('setLabels');
  });

  it('ALLOWS a juror-findings bounce recorded through the same argv', () => {
    const { exitCode, calls } = runSinkArgv({ verdictBody: writeUp({ findings: 1 }) });
    expect(exitCode).toBe(0);
    expect(calls).toContain('setLabels');
  });

  it('the refusal is classified PRE-WRITE, so the sink marks the effect failed rather than indeterminate', () => {
    expect(isPreWriteRefusal(REASONLESS_BOUNCE_REFUSAL)).toBe(true);
  });
});

/**
 * ROUTE 3 of 3 — `we:scripts/operations/record-verdict.mjs`, the transport for a host that cannot authenticate to
 * GitHub (on a cloud runner, every host). It never calls `decideSetLabel`: it stages a request FILE that a CI job
 * later applies by running the single home. The applier's run would refuse — minutes later, in a workflow log
 * nobody is watching, with the operator's context gone. So the refusal has to be reachable on this route, at the
 * moment of the decision, and it is asserted here through the operation's own pure builder.
 */
describe('#3334 route 3/3 — the credential-less transport refuses before a request file exists', () => {
  const facts = (over = {}) => ({
    pr: 1593, repo: 'web-everything/web-everything', sessionId: 'sess-1', reduced: 'accept', findingCount: 0, ...over,
  });

  it('REFUSES staging a reasonless `changes` request', () => {
    expect(() => buildRequest(
      { facts: facts(), to: 'changes', body: writeUp({ findings: 0 }), actor: 'op' }, validateRequest,
    )).toThrow(/reasonless bounce:/);
  });

  it('reads the finding count out of the RUN RECORD, never retyped — and null when the verdict has none', () => {
    const record = (verdict) => ({
      id: 'r', op: 'review-pr', input: { pr: 1593, repo: 'o/n' }, verdict, telemetry: [],
    });
    expect(factsFromRun(record({ verdict: 'accept', findings: [] })).findingCount).toBe(0);
    expect(factsFromRun(record({ verdict: 'changes', findings: [{ summary: 'x' }] })).findingCount).toBe(1);
    // UNKNOWN, not zero: fabricating a 0 from an absent array turns "we did not look" into "the juror found
    // nothing", which is the one direction this guard must not get wrong.
    expect(factsFromRun(record({ verdict: 'accept' })).findingCount).toBe(null);
  });

  // ── THE NEGATIVE DIRECTION ────────────────────────────────────────────────────────────────────────────────
  it('ALLOWS a bounce whose staged write-up carries the operator reason', () => {
    const out = buildRequest(
      { facts: facts(), to: 'changes', body: writeUp({ findings: 0, reason: 'assert the juror cwd' }), actor: 'op' },
      validateRequest,
    );
    expect(out.request.to).toBe('changes');
    expect(out.path).toBe('ops/review-requests/1593-changes.json');
  });

  it('ALLOWS a bounce carrying juror findings', () => {
    expect(buildRequest(
      { facts: facts({ findingCount: 2 }), to: 'changes', body: writeUp({ findings: 2 }), actor: 'op' }, validateRequest,
    ).request.to).toBe('changes');
  });

  it('ALLOWS a run whose finding count is unknown', () => {
    expect(buildRequest(
      { facts: facts({ findingCount: null }), to: 'changes', body: 'fix the guard', actor: 'op' }, validateRequest,
    ).request.to).toBe('changes');
  });

  it('does not touch an `accepted` request over a zero-finding write-up', () => {
    expect(buildRequest(
      { facts: facts(), to: 'accepted', body: writeUp({ findings: 0 }), actor: 'op' }, validateRequest,
    ).request.to).toBe('accepted');
  });

  // The capability guarantee the split module exists to preserve: this declaration must not be able to act.
  it('still imports nothing that can act — the rule came in through a LEAF, not through the single home', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    expect(importGraph(resolve(here, '..', 'operations', 'record-verdict.mjs')).external).toEqual([]);
    expect(importGraph(resolve(here, '..', 'lib', 'reasonless-bounce.mjs')).external).toEqual([]);
  });
});

describe('#4315 direct acceptance boundary', () => {
  // A PR comment as `gh` returns it: referral records are read only from the automation's/operator's comments.
  const gh = (body, login = 'web-everything') => ({ body, author: { login, ...gqlAccount(login) } });
  function referralState() {
    const original = { summary: 'broken', verdict: 'CONFIRMED', impactIfUnfixed: 'broken' };
    const record = { version: 1, repo: 'o/r', pr: 7, head: 'a'.repeat(40), runId: 'run-label-referral',
      reviewer: mandatoryReferralReviewer('run-label-referral'), authorBody: '<!-- authored-by-actor: author -->', attempted: true,
      referrals: [{ key: referralFindingKey('judgeAdvisory', original), seat: 'judgeAdvisory', original, finding: normalizeFinding(original) }], rulings: [] };
    const state = { labels: ['review:human'], headRefOid: record.head, state: 'OPEN', body: record.authorBody,
      comments: [gh(renderReferralRecord(record))] };
    return { record, state };
  }
  it.each(['accepted', 'restamp', 'clear-human'])('%s refuses a missing ruling before any write', to => {
    const { state } = referralState(), writes = [];
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
    const output = [];
    try {
      expect(() => runReviewLabelCli({ argv: ['7', '--repo=o/r', `--to=${to}`, ...(to === 'clear-human' ? [`--expect-head=${state.headRefOid}`] : []), '--actor=operator', '--reason=generic clearance'],
        allowClearHuman: true, defaultActor: 'operator', emit: x => output.push(x),
        provider: { readPostingIdentity: () => ({ login: 'chalbert', type: 'User', id: 760299 }), readPrState: () => state, postComment: () => writes.push('post'), setLabels: () => writes.push('label') },
        buildComment: () => 'accept', successResult: x => x, refusalResult: x => x,
      })).toThrow();
      expect(output.join('')).toContain('mandatory referral hold');
      expect(writes).toEqual([]);
    } finally { exit.mockRestore(); }
  });
  it('rejects forged, unavailable, partial, conflicting and unreadable-card records', () => {
    const { record, state } = referralState();
    const rule = { id: 'r1', key: record.referrals[0].key, reviewerId: record.reviewer.id, lens: 'correctness',
      result: 'not-real', rationale: 'Verified diff', evidence: ['diff'] };
    record.rulings = [rule]; state.comments.push(gh(renderReferralRecord(record)));
    expect(assertMandatoryReferralsCleared(state, { repo: 'o/r', pr: 7 }).pending).toEqual([]);
    expect(() => assertMandatoryReferralsCleared({ ...state, headRefOid: 'b'.repeat(40) })).not.toThrow();
    expect(() => assertMandatoryReferralsCleared({ ...state, comments: undefined })).toThrow();
    expect(() => assertMandatoryReferralsCleared({ ...state, comments: [...state.comments, gh('<!-- mandatory-referrals-v1: truncated')] })).toThrow();
    const forged = { ...record, rulings: [{ ...rule, reviewerId: 'advisory-seat' }] };
    expect(() => assertMandatoryReferralsCleared({ ...state, comments: [gh(`<!-- mandatory-referrals-v1: ${encodeURIComponent(JSON.stringify(forged))} -->`)] })).toThrow();
    record.rulings.push({ ...rule, id: 'r2', result: 'card', card: 'we:backlog/no-such-card.md' });
    state.comments.push(gh(renderReferralRecord(record)));
    expect(() => assertMandatoryReferralsCleared(state)).toThrow();
    record.rulings[1].supersedes = 'r1';
    expect(() => assertMandatoryReferralsCleared({ ...state, comments: [gh(renderReferralRecord(record))] })).toThrow();
  });

});

// #xan09na — exercise the shared write boundary with real immutable Git objects and a local forge.
describe('guarded CI-heal restamp write boundary', () => {
  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  const context = Array.from({ length: 10 }, (_, i) => `// stable ${i}\n`).join('');
  let dir, git, reviewedBase, reviewedHead, healedBase, healedHead, reviewedDiff, healedDiff;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'guarded-restamp-'));
    git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Replay'); git('config', 'user.email', 'replay@example.test');
    writeFileSync(join(dir, 'source.js'), context + 'export const value = 1;\n');
    git('add', '.'); git('commit', '-m', 'base'); reviewedBase = git('rev-parse', 'HEAD');
    git('checkout', '-b', 'lane');
    writeFileSync(join(dir, 'source.js'), context + 'export const value = 2;\n');
    git('commit', '-am', 'reviewed contribution'); reviewedHead = git('rev-parse', 'HEAD');
    reviewedDiff = git('diff', reviewedBase, reviewedHead);
    git('checkout', 'main');
    // An unrelated upstream file moves the base while preserving the reviewed net diff.
    writeFileSync(join(dir, 'upstream.txt'), 'unrelated base movement\n');
    git('add', 'upstream.txt'); git('commit', '-m', 'base movement'); healedBase = git('rev-parse', 'HEAD');
    git('checkout', 'lane'); git('rebase', 'main'); healedHead = git('rev-parse', 'HEAD');
    healedDiff = git('diff', healedBase, healedHead);
    git('remote', 'add', 'origin', dir);
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin', 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2), s = JSON.parse(fs.readFileSync('state.json', 'utf8'));
fs.appendFileSync('calls.jsonl', JSON.stringify(a) + '\\n');
if (a[0] === 'pr' && a[1] === 'view') {
 s.reads = (s.reads || 0) + 1;
 if (s.reads === 2 && s.race === 'unreadable') process.exit(1);
 if (s.reads === 2 && s.race === 'head') s.headRefOid = 'f'.repeat(40);
 if (s.reads === 2 && s.race === 'closed') s.state = 'CLOSED';
 if (s.reads === 2 && s.race === 'verdict') s.labels = [{name:'review:changes'}];
 if (s.reads === 2 && s.race === 'human') s.labels.push({name:'review:human'});
 if (s.reads === 2 && s.race === 'acceptance') s.comments.push({...s.comments[0], id:'replacement'});
 console.log(JSON.stringify(s));
} else if (a[0] === 'api' && a.includes('GET') && a.some(x => /\\/pulls\\/\\d+\\/reviews$/.test(x))) {
 for (const r of (s.reviews || [])) console.log(JSON.stringify(r));
} else if (a[0] === 'pr' && a[1] === 'comment') {
 s.comments.push({id:'IC_posted_' + s.comments.length, author:{login:'web-everything', type:'Bot', id:332649731}, body: fs.readFileSync(a[a.indexOf('--body-file') + 1], 'utf8')});
} else if ((${isAccountRead})(a)) {
 const account = id => s.comments.find(c => c.id === id)?.author?.login === 'chalbert' ? {__typename:'User', databaseId:760299} : {__typename:'Bot', databaseId:332649731};
 console.log(JSON.stringify({data:{nodes:a.filter(x => x.startsWith('ids[]=')).map(x => ({id:x.slice(6), author:account(x.slice(6))}))}}));
} else { console.error('unexpected forge mutation', a); process.exit(1); }
fs.writeFileSync('state.json', JSON.stringify(s));
`);
    chmodSync(join(dir, 'bin', 'gh'), 0o755);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function shiftSourceContextBase() {
    git('checkout', 'main'); git('reset', '--hard', reviewedBase);
    writeFileSync(join(dir, 'source.js'), '// upstream context\n' + context + 'export const value = 1;\n');
    git('commit', '-am', 'shift source context'); healedBase = git('rev-parse', 'HEAD');
    git('checkout', 'lane'); git('reset', '--hard', reviewedHead); git('rebase', 'main'); healedHead = git('rev-parse', 'HEAD');
    healedDiff = git('diff', healedBase, healedHead);
  }

  function run({ mode = 'plain', expected = healedHead, labels = ['review:accepted'], race, state = 'OPEN', extra = [], reviews = [] } = {}) {
    // R706: a human carry proves the same net reviewed diff, not contribution identity alone.
    let comment = { id: 'IC_original', author: { login: mode === 'human' ? 'chalbert' : 'web-everything', ...gqlAccount(mode === 'human' ? 'chalbert' : 'web-everything') }, body: buildVerdictComment({
      to: mode === 'human' ? 'clear-human' : 'accepted', actor: 'original reviewer', headSha: reviewedHead, reviewedDiff,
    }) };
    if (mode === 'untrusted') comment.author = { login: 'mallory' };
    if (mode === 'no-digests') comment.body = buildReviewedShaMarker(reviewedHead);
    let comments = mode === 'missing' ? [] : [comment];
    if (mode === 'older-digest') comments.push({ author: comment.author, body: buildReviewedShaMarker(reviewedHead) });
    const original = { state, headRefOid: healedHead, headRefName: 'lane', labels: labels.map(name => ({ name })), comments, race, reviews };
    writeFileSync(join(dir, 'state.json'), JSON.stringify(original));
    const r = spawnSync(process.execPath, [script, '42', '--repo=web-everything/web-everything', '--to=restamp', '--actor=CI healer', '--channel=ci-heal',
      ...(expected === null ? [] : [`--expect-head=${expected}`]), ...extra], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, WE_HUMAN_CLEARANCE_MECHANICAL_CARRY: 'refuse', PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        WE_VERDICT_LEDGER_DIR: join(dir, 'ledger'), WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'lock') },
    });
    const final = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    const ledger = existsSync(join(dir, 'ledger')) ? readdirSync(join(dir, 'ledger')).flatMap(f =>
      readFileSync(join(dir, 'ledger', f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)) : [];
    const calls = existsSync(join(dir, 'calls.jsonl')) ? readFileSync(join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : [];
    return { r, original, final, ledger, calls, added: final.comments.slice(comments.length + (race === 'acceptance' && final.reads >= 2 ? 1 : 0)) };
  }
  // The query that reads the account GitHub names with each comment's login, and nothing else: one query, no mutation,
  // and no other argument than the comment ids and the repository. The stand-in `gh` above answers by the same rule.
  function isAccountRead(a) {
    return a[0] === 'api' && a[1] === 'graphql' && a[2] === '-f'
      && /^query=query\(\$ids:\[ID!\]!/.test(a[3]) && a[3].includes('nodes(ids:$ids)') && !/mutation/i.test(a[3])
      && a.slice(4).every((x, i) => (i % 2 ? /^(?:ids\[\]|owner|name)=/.test(x) : x === '-f'));
  }
  it('knows the account read from any other GraphQL call', () => {
    const read = ['api', 'graphql', '-f', 'query=query($ids:[ID!]!){nodes(ids:$ids){id}}', '-f', 'ids[]=IC_1'];
    expect(isAccountRead(read)).toBe(true);
    expect(isAccountRead(['api', 'graphql', '-f', 'query=mutation{x(body:"nodes(ids:$ids)"){id}}'])).toBe(false);
    expect(isAccountRead(['api', 'graphql', '-f', 'query=query($ids:[ID!]!){nodes(ids:$ids){id}} mutation m{x}', '-f', 'ids[]=IC_1'])).toBe(false);
    expect(isAccountRead([...read, '-f', 'body=nodes(ids:$ids)'])).toBe(false);
  });
  function refused(result) {
    expect(result.r.status, result.r.stdout + result.r.stderr).not.toBe(0);
    expect(result.added).toEqual([]);
    expect(result.ledger).toEqual([]);
    // Reads only: PR views, and (a carried operator clearance, PR #4631 round 11) the formal-reviews GET.
    expect(result.calls.every(a => a[1] === 'view' || isAccountRead(a) || (a[0] === 'api' && a.includes('GET')))).toBe(true);
  }

  it.each(['plain', 'human'])('carries %s acceptance through base movement with exact proven-head markers', mode => {
    if (mode === 'plain') {
      shiftSourceContextBase();
      expect(normalizeDiffFingerprint(reviewedDiff)).not.toBe(normalizeDiffFingerprint(healedDiff));
    } else {
      expect(normalizeDiffFingerprint(reviewedDiff)).toBe(normalizeDiffFingerprint(healedDiff));
    }
    expect(normalizeContributionFingerprint(reviewedDiff)).toBe(normalizeContributionFingerprint(healedDiff));
    const result = run({ mode });
    expect(result.r.status, result.r.stdout + result.r.stderr).toBe(0);
    expect(result.added).toHaveLength(1);
    expect(parseReviewedSha(result.added)).toBe(healedHead);
    expect(parseReviewedDiff(result.added)).toBe(normalizeDiffFingerprint(healedDiff));
    expect(parseReviewedContribution(result.added)).toBe(normalizeContributionFingerprint(healedDiff));
    expect(parseLatestHumanClearedSha([...result.original.comments, ...result.added])).toBe(mode === 'human' ? healedHead : null);
    expect(result.added[0].body).toContain(reviewedHead);
    if (mode === 'human') expect(result.added[0].body).toContain('<!-- cleared-from: IC_original -->');
    expect(result.added[0].body).not.toContain("drain's own");
    expect(result.ledger).toHaveLength(1);
    expect(result.ledger[0].coverage.headSha).toBe(healedHead);
    // Every carry reads the formal reviews first (PR #4631 round 11), agent accept or operator clearance alike.
    expect(result.calls.filter(a => !isAccountRead(a)).map(a => a[0] === 'api' ? 'reviews' : a[1])).toEqual(['view', 'reviews', 'view', 'comment', 'reviews', 'view']); // the extra read is the post-restamp merge-gate refresh's check-run read (fake gh: refresh fails closed, loud)
  });

  it('refuses a human clearance when base movement changes the net reviewed diff under the default', () => {
    shiftSourceContextBase();
    expect(normalizeDiffFingerprint(reviewedDiff)).not.toBe(normalizeDiffFingerprint(healedDiff));
    expect(normalizeContributionFingerprint(reviewedDiff)).toBe(normalizeContributionFingerprint(healedDiff));
    const result = run({ mode: 'human' });
    expect(parseReviewedDiff(result.original.comments)).toBe(normalizeDiffFingerprint(reviewedDiff));
    refused(result);
    expect(parseLatestHumanClearedSha(result.final.comments)).toBe(reviewedHead);
  });

  // PR #4631 round 11 (operator ruling 2026-10-10 ~19:25 ET): the CI-heal carry is a carry too — a standing native
  // CHANGES_REQUESTED review (the bot or the operator) refuses it, for an agent accept and an operator clearance alike.
  it.each([['plain', 'plateau-reviewer[bot]'], ['plain', 'chalbert'], ['human', 'plateau-reviewer[bot]'], ['human', 'chalbert']])('refuses to carry a %s acceptance past a standing CHANGES_REQUESTED review by %s', (mode, login) => {
    refused(run({ mode, reviews: [{ state: 'CHANGES_REQUESTED', submitted_at: '2020-01-01T00:00:00Z', user: { login, ...restAccount(login) } }] }));
  });

  it.each(['source.js', 'source.test.js', 'README.md', 'config.json', 'data.json'])('refuses an actual contribution change in %s', file => {
    writeFileSync(join(dir, file), file === 'source.js' ? '// upstream context\n' + context + 'export const value = 1 + 1;\n' : 'changed contribution\n');
    git('add', file); git('commit', '-m', 'CI repair changes contribution'); healedHead = git('rev-parse', 'HEAD');
    refused(run({ mode: 'human' }));
  });
  it.each(['missing', 'untrusted', 'no-digests', 'older-digest'])('refuses %s acceptance evidence', mode => refused(run({ mode })));
  it.each([null, '', 'prefix', 'incorrect', 'bare', 'override'])('refuses %s expected head', kind => {
    refused(run({ expected: kind === 'prefix' ? healedHead.slice(0, 10) : kind === 'incorrect' ? 'a'.repeat(40) : kind === 'override' ? healedHead : kind === 'bare' ? null : kind,
      extra: kind === 'bare' ? ['--expect-head'] : kind === 'override' ? [`--new-head=${healedHead}`] : [] }));
  });
  it.each(['head', 'verdict', 'human', 'acceptance', 'closed', 'unreadable'])('refuses %s replacement at the pre-write read', race => refused(run({ race, mode: 'human' })));
  it.each([['review:human'], ['review:accepted', 'review:human'], ['review:accepted', 'review:changes'], ['review:pending']])('refuses live labels %j', (...labels) => refused(run({ labels })));
  it('refuses a closed PR', () => refused(run({ state: 'CLOSED' })));
  it('refuses an unresolvable commit even with matching live head', () => {
    healedHead = 'b'.repeat(40);
    refused(run());
  });
  it('refuses git diff errors without writing even when the head equals the accepted SHA', () => {
    healedHead = reviewedHead;
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(dir, 'bin', 'git'), `#!${process.execPath}
const cp = require('node:child_process');
if(process.argv.slice(2).includes('diff')) process.exit(1);
const r = cp.spawnSync(${JSON.stringify(realGit)}, process.argv.slice(2), {stdio:'inherit'}); process.exit(r.status ?? 1);
`);
    chmodSync(join(dir, 'bin', 'git'), 0o755);
    refused(run());
  });
  it('scores the expected commit even if the branch now points to different content', () => {
    writeFileSync(join(dir, 'source.js'), 'export const value = 999;\n'); git('commit', '-am', 'local branch moved');
    const result = run();
    expect(result.r.status, result.r.stdout + result.r.stderr).toBe(0);
    expect(parseReviewedDiff(result.added)).toBe(normalizeDiffFingerprint(healedDiff));
    expect(parseReviewedSha(result.added)).toBe(healedHead);
  });
});

// Held item 177 — the stack carry's pinned accept: `--to=accepted --expect-head=<sha> --expect-fingerprint=<sha256>` accepts
// exactly the compared commit and net diff, and refuses (no comment, no label) when either differs. Real git objects and a
// local forge, like the guarded restamp above.
describe('pinned accept write boundary (stack carry, held item 177)', () => {
  const script = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'review-set-label.mjs');
  let dir, git, head, pushedHead, diff;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pinned-accept-'));
    git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Replay'); git('config', 'user.email', 'replay@example.test');
    writeFileSync(join(dir, 'source.js'), 'export const value = 1;\n');
    git('add', '.'); git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    git('checkout', '-b', 'lane');
    writeFileSync(join(dir, 'source.js'), 'export const value = 2;\n');
    git('commit', '-am', 'the compared change'); head = git('rev-parse', 'HEAD');
    diff = git('diff', base, head);
    // A push that lands after the caller compared `head`: the branch now holds a different, never compared diff.
    writeFileSync(join(dir, 'source.js'), 'export const value = 3;\n');
    git('commit', '-am', 'a push in the gap'); pushedHead = git('rev-parse', 'HEAD');
    git('checkout', 'main'); git('remote', 'add', 'origin', dir);
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin', 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2), s = JSON.parse(fs.readFileSync('state.json', 'utf8'));
fs.appendFileSync('calls.jsonl', JSON.stringify(a) + '\\n');
if (a[0] === 'pr' && a[1] === 'view') {
 s.reads = (s.reads || 0) + 1;
 if (s.race === 'head' && s.reads >= 2) s.headRefOid = s.racedHead;
 console.log(JSON.stringify(s));
} else if (a[0] === 'pr' && a[1] === 'comment') {
 s.comments.push({id:'IC_posted_' + s.comments.length, author:{login:'web-everything', type:'Bot', id:332649731}, body: fs.readFileSync(a[a.indexOf('--body-file') + 1], 'utf8')});
} else if (a[0] === 'pr' && a[1] === 'edit') {
 const add = a.flatMap((x, i) => (x === '--add-label' ? [a[i + 1]] : []));
 const rm = a.flatMap((x, i) => (x === '--remove-label' ? [a[i + 1]] : []));
 s.labels = s.labels.filter(l => !rm.includes(l.name)).concat(add.map(name => ({name})));
} else { console.error('unexpected forge call', a); process.exit(1); }
fs.writeFileSync('state.json', JSON.stringify(s));
`);
    chmodSync(join(dir, 'bin', 'gh'), 0o755);
    writeFileSync(join(dir, 'verdict.md'), 'Stacked accept carried forward.\n');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function run({ livehead = head, expectHead = head, expectFingerprint = normalizeDiffFingerprint(diff), race, extra = [] } = {}) {
    writeFileSync(join(dir, 'state.json'), JSON.stringify({
      number: 42, title: 'a stacked top', body: '', state: 'OPEN', isDraft: false, headRefOid: livehead, headRefName: 'lane',
      labels: [{ name: 'review:pending' }], comments: [], race, racedHead: pushedHead,
    }));
    const r = spawnSync(process.execPath, [script, '42', '--repo=web-everything/web-everything', '--to=accepted', '--actor=carry',
      '--body-file=verdict.md', ...(expectHead === null ? [] : [`--expect-head=${expectHead}`]),
      ...(expectFingerprint === null ? [] : [`--expect-fingerprint=${expectFingerprint}`]), ...extra], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, CLAUDE_CODE_SESSION_ID: 'carry-session',
        WE_VERDICT_LEDGER_DIR: join(dir, 'ledger'), WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'lock') },
    });
    const final = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    const calls = existsSync(join(dir, 'calls.jsonl')) ? readFileSync(join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : [];
    return { r, final, calls, wrote: calls.some(a => a[1] === 'comment' || a[1] === 'edit') };
  }
  const refused = (result) => {
    expect(result.r.status, result.r.stdout + result.r.stderr).not.toBe(0);
    expect(result.wrote, JSON.stringify(result.calls)).toBe(false);
    expect(result.final.labels).toEqual([{ name: 'review:pending' }]);
    expect(result.final.comments).toEqual([]);
    // Nothing durable at all: not even the shadow ledger row.
    expect(existsSync(join(dir, 'ledger'))).toBe(false);
  };

  it('accepts exactly the compared head and net diff, stamping that head', () => {
    const result = run();
    expect(result.r.status, result.r.stdout + result.r.stderr).toBe(0);
    expect(result.final.labels.map(l => l.name)).toContain('review:accepted');
    expect(parseReviewedSha(result.final.comments)).toBe(head);
    expect(parseReviewedDiff(result.final.comments)).toBe(normalizeDiffFingerprint(diff));
  });
  it('refuses when a push moved the live head after the comparison (the race the pin closes)', () => {
    refused(run({ livehead: pushedHead }));
  });
  it('refuses when the head moves between the writer\'s first and second read', () => {
    refused(run({ race: 'head' }));
  });
  it('refuses when the pinned commit\'s net diff differs from the compared fingerprint', () => {
    refused(run({ expectFingerprint: normalizeDiffFingerprint(diff.replace('+export const value = 2', '+export const value = 9')) }));
  });
  it('refuses an unresolvable pinned commit (unscored, fail closed — no unpinned fallback)', () => {
    refused(run({ livehead: 'b'.repeat(40), expectHead: 'b'.repeat(40) }));
  });
  it.each([
    ['no fingerprint', () => ({ expectFingerprint: null })],
    ['no head', () => ({ expectHead: null })],
    ['a short head', () => ({ expectHead: head.slice(0, 10) })],
    ['a short fingerprint', () => ({ expectFingerprint: 'abc123' })],
    ['--new-head', () => ({ extra: [`--new-head=${head}`] })],
  ])('refuses a half-pinned or malformed pin: %s', (_name, over) => refused(run(over())));
  it('rejects --expect-fingerprint on any other target', () => {
    const r = spawnSync(process.execPath, [script, '42', '--repo=web-everything/web-everything', '--to=changes', '--actor=x',
      '--body-file=verdict.md', `--expect-fingerprint=${'a'.repeat(64)}`], { cwd: dir, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toMatch(/--expect-fingerprint is only valid with --to=accepted/);
  });
});

describe('xe8y12n missing-only rearm boundary', () => {
  it.each([[], ['bug'], ['redteam:accepted']].map(labels => [labels]))('permits a valid empty family %j', labels => {
    const result = decideSetLabel({ to: 'rearm', requireLive: 'missing', currentLabels: labels });
    expect(result).toMatchObject({ allowed: true, addLabel: 'review:pending', rearmFrom: 'missing' });
    expect(result.removeLabels).toEqual(expect.arrayContaining(['ready-to-merge', 'redteam:accepted']));
  });
  it.each([['ready-to-merge'], [{ name: 'ready-to-merge' }, { name: 'checking' }]].map(labels => [labels]))('preserves the producer merge clearance: refuses %j', labels => {
    const result = decideSetLabel({ to: 'rearm', requireLive: 'missing', currentLabels: labels, acceptanceStillCoversHead: true });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('ready-to-merge');
  });
  it.each([undefined, null, {}, [null], [{}], [''], ...['pending', 'changes', 'human', 'accepted', 'future'].map(x => [`review:${x}`])].map(labels => [labels]))('refuses unknown or occupied family %j', labels => {
    expect(decideSetLabel({ to: 'rearm', requireLive: 'missing', currentLabels: labels }).allowed).toBe(false);
  });
  it('ordinary rearm still refuses absence', () => {
    expect(decideSetLabel({ to: 'rearm', currentLabels: [] }).allowed).toBe(false);
  });
});

/** #5649 part 1 — `clear-human` writes an `approval` ledger row beside its clearing verdict; nothing else does. */
describe('#5649 — approval rows at the label home', () => {
  const CFG = {
    defaultActor: 'test',
    usage: 'usage: test',
    buildComment: () => '# verdict body',
    successResult: (o) => ({ ok: true, ...o }),
    refusalResult: ({ decision }) => ({ error: decision.reason }),
    allowClearHuman: true,
  };
  const saved = {};
  let ledgerDir;
  beforeEach(() => {
    ledgerDir = mkdtempSync(join(tmpdir(), 'rsl-5649-'));
    for (const k of ['WE_VERDICT_LEDGER_DIR', 'WE_VERDICT_LEDGER_STORE', 'WE_VERDICT_LEDGER_BOARD']) saved[k] = process.env[k];
    process.env.WE_VERDICT_LEDGER_DIR = ledgerDir;
    delete process.env.WE_VERDICT_LEDGER_STORE;
    delete process.env.WE_VERDICT_LEDGER_BOARD;
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(ledgerDir, { recursive: true, force: true });
    rmSync(`${ledgerDir}-locks`, { recursive: true, force: true });
  });
  const stubProvider = (labels) => {
    const calls = [];
    return {
      calls, name: 'stub', currentRepo: () => 'o/n',
      readPostingIdentity: () => ({ login: 'chalbert', type: 'User', id: 760299 }),
      readPrState: () => ({ labels: labels.map((name) => ({ name })), comments: [], headRefOid: 'a'.repeat(40), headRefName: 'lane/x', state: 'OPEN', body: '' }),
      readLabels: () => labels.map((name) => ({ name })),
      setLabels: () => { calls.push('setLabels'); },
      postComment: () => { calls.push('postComment'); },
    };
  };
  function run(provider, argv, extra = {}) {
    const chunks = [];
    const realExit = process.exit.bind(process);
    const realErr = process.stderr.write.bind(process.stderr);
    process.exit = (code) => { const e = new Error('process.exit'); e.exitCode = code; throw e; };
    process.stderr.write = () => true;
    let exitCode = 0;
    try { runReviewLabelCli({ ...CFG, ...extra, emit: (l) => chunks.push(String(l)), provider, argv, verdictBody: 'prose verdict' }); }
    catch (e) { if (typeof e.exitCode === 'number') exitCode = e.exitCode; else throw e; }
    finally { process.exit = realExit; process.stderr.write = realErr; }
    return { exitCode, payload: JSON.parse(chunks.join('') || '{}') };
  }
  const CLEAR = ['77', '--repo=o/n', '--to=clear-human', '--expect-head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '--actor=op', '--reason=operator said clear it'];
  const rows = () => readdirSync(ledgerDir).filter((f) => f.endsWith('.jsonl')).flatMap((f) =>
    readFileSync(join(ledgerDir, f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
  const sink = () => { const seen = []; return { seen, fn: (row) => { seen.push(row); return appendVerdict(row); } }; };

  it('clear-human appends an approval row after the verdict row', () => {
    const s = sink();
    const { exitCode } = run(stubProvider(['review:human']), CLEAR, { appendApproval: s.fn });
    expect(exitCode).toBe(0);
    expect(s.seen).toHaveLength(1);
    expect(s.seen[0]).toMatchObject({ type: 'approval', approval: 'clear-human', delegation: null, pr: 77, repo: 'o/n', source: 'review-set-label', headSha: 'a'.repeat(40) });
    const types = rows().map((r) => r.type ?? 'verdict');
    expect(types).toEqual(['verdict', 'approval']);
    expect(rows()[1].actor.declared).toBe('op');
    expect(rows()[1].actor.session).toBe(rows()[0].actor.session);
  });

  it.each(['moved', 'unreadable'])('refuses further writes when head is %s during verdict append', state => {
    const p = stubProvider(['review:human']);
    const appendApproval = vi.fn(appendVerdict);
    const r = run(p, CLEAR, { appendApproval, appendLedgerVerdict: row => {
      const result = appendVerdict(row);
      p.readPrState = () => {
        if (state === 'unreadable') throw new Error('head read failed');
        return { headRefOid: 'b'.repeat(40) };
      };
      return result;
    } });
    expect(r.exitCode).not.toBe(0);
    expect(appendApproval).not.toHaveBeenCalled();
    expect(p.calls).toEqual([]);
    expect(rows().map(r => r.type ?? 'verdict')).toEqual(['verdict']);
  });
  it.each(['moved', 'unreadable'])('refuses the comment when head is %s during approval append', state => {
    const p = stubProvider(['review:human']);
    const r = run(p, CLEAR, { appendApproval: row => {
      const result = appendVerdict(row);
      p.readPrState = () => {
        if (state === 'unreadable') throw new Error('head read failed');
        return { headRefOid: 'b'.repeat(40) };
      };
      return result;
    } });
    expect(r.exitCode).not.toBe(0);
    expect(p.calls).toEqual([]);
    expect(rows().map(r => r.type ?? 'verdict')).toEqual(['verdict', 'approval']);
  });
  it('--approval-kind=judge with a valid delegation is stored; a malformed delegation is refused before any write', () => {
    const delegation = { by: 'operator', scope: 'review:human', expires: '2099-01-01T00:00:00.000Z' };
    const s = sink();
    const ok = run(stubProvider(['review:human']), [...CLEAR, '--approval-kind=judge', `--delegation-json=${JSON.stringify(delegation)}`], { appendApproval: s.fn });
    expect(ok.exitCode).toBe(0);
    expect(s.seen[0]).toMatchObject({ approval: 'judge', delegation });
    for (const bad of ['--delegation-json={not json', '--delegation-json={"by":"x"}', '--delegation-json=null', '--approval-kind=--evil', '--approval-kind=root']) {
      rmSync(ledgerDir, { recursive: true, force: true }); mkdirSync(ledgerDir, { recursive: true });
      const p = stubProvider(['review:human']);
      const r = run(p, [...CLEAR, bad]);
      expect(r.exitCode).not.toBe(0);
      expect(p.calls).toEqual([]);
      expect(readdirSync(ledgerDir)).toEqual([]);
    }
  });

  it('the approval flags are refused on any target but clear-human, before any write', () => {
    for (const flag of ['--approval-kind=judge', '--delegation-json={"by":"a","scope":"b","expires":"2099-01-01T00:00:00Z"}']) {
      const p = stubProvider(['review:pending']);
      const r = run(p, ['77', '--repo=o/n', '--to=accepted', '--actor=op', '--reason=because', flag]);
      expect(r.exitCode).not.toBe(0);
      expect(p.calls).toEqual([]);
      expect(readdirSync(ledgerDir)).toEqual([]);
    }
  });

  it('every approval kind, with and without a delegation, clears and stores exactly that kind and delegation (the schema accepts all six)', () => {
    const delegation = { by: 'operator', scope: 'review:human', expires: '2099-01-01T00:00:00.000Z' };
    for (const kind of ['clear-human', 'clear-operator', 'judge']) {
      for (const withDelegation of [false, true]) {
        rmSync(ledgerDir, { recursive: true, force: true }); mkdirSync(ledgerDir, { recursive: true });
        const p = stubProvider(['review:human']);
        const r = run(p, [...CLEAR, `--approval-kind=${kind}`, ...(withDelegation ? [`--delegation-json=${JSON.stringify(delegation)}`] : [])]);
        expect(r.exitCode, `${kind} ${withDelegation}`).toBe(0);
        const all = rows();
        expect(all.map((x) => x.type ?? 'verdict')).toEqual(['verdict', 'approval']);
        expect(all[1]).toMatchObject({ approval: kind, delegation: withDelegation ? delegation : null });
      }
    }
  });

  it('a refused approval append blocks the swap', () => {
    const p = stubProvider(['review:human']);
    const { exitCode, payload } = run(p, CLEAR, { appendApproval: () => ({ ok: false, errors: ['boom'] }) });
    expect(exitCode).toBe(1);
    expect(payload.error).toMatch(/F4.*boom/);
    expect(p.calls).toEqual([]);
  });

  it('daemon clear-human refuses a throwing verdict append before any write', () => {
    const p = stubProvider(['review:human']);
    const appendLedgerVerdict = vi.fn(() => { throw new Error('ledger unavailable'); });
    const appendApproval = vi.fn();
    const { exitCode, payload } = run(p, [...CLEAR, '--channel=daemon', `--expect-head=${'a'.repeat(40)}`],
      { appendLedgerVerdict, appendApproval });
    expect(appendLedgerVerdict).toHaveBeenCalledOnce();
    expect(exitCode).toBe(1);
    expect(payload.error).toMatch(/F4.*ledger unavailable.*retry/);
    expect(appendApproval).not.toHaveBeenCalled();
    expect(p.calls).toEqual([]);
    expect(rows()).toEqual([]);
  });

  it('clear-human on any channel refuses a throwing verdict append before any write', () => {
    const p = stubProvider(['review:human']);
    const { exitCode } = run(p, CLEAR, { appendLedgerVerdict: () => { throw new Error('ledger unavailable'); } });
    expect(exitCode).toBe(1);
    expect(p.calls).toEqual([]);
  });

  it('a throwing approval append also blocks the swap', () => {
    const p = stubProvider(['review:human']);
    const { exitCode } = run(p, CLEAR, { appendApproval: () => { throw new Error('disk gone'); } });
    expect(exitCode).toBe(1);
    expect(p.calls).toEqual([]);
  });

  it('F4 JSON failure carries the first 200 characters of the git cause without later lines', () => {
    const p = stubProvider(['review:human']);
    const cause = `fatal: permission denied ${'word '.repeat(50)}\nprivate second line`;
    const { exitCode, payload } = run(p, CLEAR, {
      appendApproval: () => ({ ok: false, git: { error: cause }, errors: ['generic refusal'] }),
    });
    expect(exitCode).toBe(1);
    expect(payload.error).toContain(`${cause.slice(0, 200)}; the label is NOT swapped`);
    expect(payload.error).not.toContain('private second line');
    expect(p.calls).toEqual([]);
  });

  it('clear-human: verdict lands, approval append fails -> swap refused; the retry succeeds', () => {
    const p = stubProvider(['review:human']);
    const first = run(p, CLEAR, { appendApproval: () => ({ ok: false, errors: ['boom'] }) });
    expect(first.exitCode).toBe(1);
    expect(rows().map((r) => r.type ?? 'verdict')).toEqual(['verdict']);
    const retry = run(p, CLEAR);
    expect(retry.exitCode).toBe(0);
    expect(p.calls).toContain('setLabels');
    expect(rows().map((r) => r.type ?? 'verdict')).toEqual(['verdict', 'verdict', 'approval']);
  });

  it('accepted and changes append no approval row (guard: passes today)', () => {
    for (const to of ['accepted', 'changes']) {
      const s = sink();
      const r = run(stubProvider(['review:pending']), ['77', '--repo=o/n', `--to=${to}`, '--actor=op', '--reason=because'], { appendApproval: s.fn });
      expect(r.exitCode).toBe(0);
      expect(s.seen).toEqual([]);
    }
  });
});

describe('new-head rearm merge clearance', () => {
  it.each(['missing', 'accepted'])('removes readiness and stale status for %s rearm', requireLive => {
    const currentLabels = ['ready-to-merge', 'red-team:clear', ...(requireLive === 'accepted' ? ['review:accepted'] : [])];
    const plan = decideSetLabel({ to: 'rearm', requireLive, currentLabels, acceptanceStillCoversHead: false });
    expect(plan.allowed).toBe(true);
    expect(plan.addLabel).toBe('review:pending');
    expect(plan.removeLabels).toEqual(expect.arrayContaining(['ready-to-merge', 'red-team:clear']));
  });
});

describe('generic label readback observation', () => {
  it.each([
    ['strings', ['review:pending'], true],
    ['named labels', [{ name: 'review:pending' }], true],
    ['read failure', null, false],
    ['missing name', ['review:pending', {}], false],
    ['null entry', ['review:pending', null], false],
    ['numeric name', ['review:pending', { name: 7 }], false],
    ['empty string', ['review:pending', ''], false],
    ['blank string', ['review:pending', '  \t'], false],
    ['empty label name', ['review:pending', { name: '' }], false],
    ['blank label name', ['review:pending', { name: '  \t' }], false],
  ])('labelsObserved requires a complete string label readback: %s', (_name, readback, observed) => {
    const chunks = [];
    const exit = vi.spyOn(process, 'exit').mockImplementation(code => { throw Object.assign(Error('exit'), { exitCode: code }); });
    try {
      try { runReviewLabelCliRaw({ argv: ['42', '--repo=o/n'], fixedTo: 'rearm', defaultActor: 'test', usage: 'test', buildComment: () => 'rearm', successResult: o => ({ ok: true, ...o }), refusalResult: ({ decision }) => ({ error: decision.reason }), emit: line => chunks.push(line), provider: { readPrState: () => ({ state: 'OPEN', headRefOid: 'a'.repeat(40), labels: ['review:changes'], comments: [] }), setLabels: () => {}, postComment: () => {}, readLabels: () => { if (readback === null) throw Error('readback unavailable'); return readback; } } }); } catch (e) { expect(e.exitCode).toBe(0); }
    } finally { exit.mockRestore(); }
    const result = JSON.parse(chunks.join(''));
    expect(result.ok).toBe(true);
    if (observed || readback === null) expect(result.labels).toEqual(['review:pending']);
    if (observed) expect(result.labelsObserved).toBe(true);
    else expect(result).not.toHaveProperty('labelsObserved');
  });
});
