/** @repo-scanning-test scope=files — source snapshots are scanned in a private fixture directory. */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { scanScope } from '../../../lib/repo-scan-tests.mjs';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';
import * as shape from '../breaks-shape.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

// Build-time source inputs only; runtime probes always use a private fixture root.
const sources = import.meta.glob('../breaks/*.mjs', { query: '?raw', import: 'default', eager: true });
const lists = import.meta.glob('../fixpresent-grandfather.json', { eager: true, import: 'default' });
const grandfather = Object.values(lists)[0];
// Original 484-id roster from SOAK-FIXPRESENT-STRONG.S1.1. This historical baseline
// stays fixed: migrate entries by removing them from fixpresent-grandfather.json only.
const ORIGINAL_GRANDFATHER = new Set(`
accepted-pr-stale-accept-row-never-executed
action-store-unrelated-stale-directory
added-seats-concurrent-head-binding
admission-warn-sticky-pressure-holds-idle-host
advisory-rerun-head-move
agy-carbon-void-frees-slot
agy-juror-first-output
agy-juror-shared-checkout-reset
already-done-burst-unattributed
already-done-recheck-burst-no-cooldown
already-landed-pr-gets-fixer
answer-scope-baseline-read-by-reset
answered-stand-down-never-redispatched
approved-human-head-review-churn
argon-feature-dispatch
audited-tip-reads-ops-waiver-store
auto-rebase-operator-withdrawal
automation-operator-ruling-orphan
await-verify-deferred-ci-red-evidence
await-verify-delivered-previous-ci-never-retired
await-verify-lane-config-executes
await-verify-no-op-self-review
await-verify-real-lane-tree-hash
bad-overlay-falls-back
blocked-by-superseding-cancelled-check
blocked-draft-reconcile-promotion
borrowed-review-flag-lost
bounced-pr-real-red-no-ci-heal
broken-smoke-harness-holds-last-good
build-daemon-never-retries-infra-blocked-open
build-daemon-restart-same-file
build-daemon-retry-blocks-tick-on-slow-ci-wait
build-daemon-self-count-inflation
build-daemon-tick-handoff-stamped-at-dispatch
build-dispatch-graphql-exhausted
build-dispatch-hold-never-routed
build-dispatch-orphan-adopt
builder-cap-counts-machine-wide-building
builder-only-mode-prepare
builder-prepare-stale-stamp-livelock
builder-prepare-starved-phantom-scope
builder-round-bound
cached-fallback-smoke-drops-healthy-overlay
capacity-routing-ignores-expiring-quota
capped-compare-scope-never-trusted
carbon-shadow-live-seat-cap
card-batch-prevention-cap-unbounded
card-batch-seal-worker-inherits-observer-role
card-filer-releases-dirty-lane
card-group-default-repo-conflict-watch
card-group-unresolved-repo-conflict-watch
card-only-timeout-never-rerun-and-heal-budget-burned
carried-hold-and-norun-required-check-refresh
catch-up-clean-first-snapshot-first
check-evidence-mapped-pending-rows
ci-heal-acquire-false-escalation
ci-heal-admission-refuses-main-red
ci-heal-child-follows-loop-setting
ci-heal-empty-scope
ci-heal-loop-stale-label-review-gate
ci-heal-owner-inherits-observer-role
ci-heal-spawn-failure-attempt-barrier
ci-heal-stacked-base-moved-never-rearms
ci-heal-stale-rerun-blocks-review
ci-heal-starved-by-slow-prelude
ci-heal-system-fix-never-rearms
ci-heal-yielded-launch-cursor
ci-held-record-effect-never-resumes
ci-log-escape-sequences
ci-rerun-ignores-external-red-team
claude-auth-dispatch-pause
claude-auth-expired
claude-auth-false-positive
claude-auth-needs-you
claude-fix-push-after-ci
claude-launch-route-boundaries
clear-human-automation-poster
clone-object-maintenance-borrowed-or-busy
clone-reader-starved
clone-single-owner-starvation
codex-prepare-pr-redispatched-as-unstamped
codex-unproductive-jumps-to-claude
compare-without-files-never-trusted
conflict-fix-parallel-one-per-pass
conflicting-head-missing-checks-refused
couple-split-by-unrelated-merge
credential-refusal-never-escalates
critical-fix-inherited-route
critical-fix-never-forces-claude
daemon-build-stale-history
daemon-clone-lock-writer-wait-priority
daemon-dispatch-gh-guard-refusal
daemon-entry-boot-crash
daemon-gh-guard-refusal
daemon-git-developer-dir
daemon-load-overlay-stale-tracking-ref
daemon-overlay-lock-wait
daemon-version-rolled-back-sha-rebuilt
daemon-version-switch-mid-tick
deps-job-builtins-only-import-chain
detail-head-must-not-release-human-hold
dispatch-multi-path-scope-refused
dispatch-trust-grant-blocked-by-cli-lock
draft-park-respected
drain-app-token-pinned-to-one-org
drain-authorship-truncated-at-100
drain-blocked-reason-names-failed-check
drain-decline-memo-head-scope
drain-numbering-preflight-before-push
drain-persistent-unknown-mergeability-starved
drain-rebases-clean-behind-pr
drain-restamp-stale-code-clone
duplicate-live-sessions-test-dynamic-import
empty-fix-round-no-rearm
exhausted-retry-recovery
expectation-check-verdicts
expectation-live-event-history
fast-drain-full-open-listing
fast-drain-timeout-backoff
fix-daemon-lock-wait
fix-daemon-pass-slow-phases-delay-fix
fix-dispatch-plan-eats-budget
fix-dispatch-stalls-on-unrelated-clone-lag
fix-end-rearms-review
fix-pass-min-progress
fix-pass-phase-budget
fix-push-hold-pending-eligible-route
fix-push-hold-repair-starvation
fix-refusal-stale-read-no-fresh-reread
fix-run-lease-lost-alignment
fix-runner-live-claim-kept
fix-scope-overlap-prose-serializes
fix-scope-stale-claim-head
fix-slots-skip-dead-awaits
fixer-brief-chains-rearm-review
fixer-holds-turn-on-verify-wait
fixer-ladder-skips-stronger-model
fixer-stuck-never-reclaimed
fixer-wait-loop-undetected
fixing-tag-unverified-launch
forge-disk-prune-note-escalation
forge-disk-prune-telemetry-pipeline
forge-manifest-untracked-shipped
forge-sweep-scan-bound-refusal
forge-timeout-cancel-wait-too-short
fresh-stamp-commit-graph-repair
gh-log-escape-sequences-block-ci-heal
gh-shim-mid-rebuild
gh-slot-holder-stall
git-fetch-runner-output-bounded
graphql-owner-fields-route-to-sibling-app
green-lane-pr-without-review-label-in-limbo
grouped-dispatch-member-ownership
healthy-main-unproven-tip-alert
host-handoff-cache-write-race
hotpatch-build-test-ci-definition
hotpatch-registration-default-tip
human-accept-leaves-awaiting-advisory
human-surface-repark-concurrent-clearance
hung-ci-cancel-run-not-found-loops
hung-ci-completed-run-reselect
idle-row-dangling-call-holds-pr
idle-status-fixer-claim-never-released
ignored-ruling-parks-again
incomplete-check-evidence-drops-pr-from-planning
infra-auto-rearm-budget-not-persisted
infra-cancelled-ci-refused-forever
infra-ci-fallback-push-refused
infra-lock-waiter-busy-spins
item-task-authority-lost-before-write
judge-runs-without-cap-record
label-mirror-delayed-input
landing-holder-aged-past-conflict
lane-acquire-default-wait
lane-acquire-skips-unpushed
lane-acquire-under-load
lane-acquire-waiter-takes-partial
lane-git-inherited-location
lane-lease-mutation-contention
lane-local-guard-loaded-as-hook
lane-pool-recovery-origin-isolation
lane-reset-symbolic-ops-proof
large-queue-slow-already-done
large-reap-backlog-starves-dispatch
last-good-recovery-between-samples
launchd-drift-unverified-recovery
lease-keeps-while-renewed
lease-reaper-borrowed-fixer-pid-invisible
lease-reaper-graphql-unattributed
lease-reaper-hand-briefed-owner-invisible
lease-reaper-merge-commit-blind-spot
lease-reaper-prepare-pr-reaps-fresh-build
lease-reaper-stale-terminal-row
ledger-mode-holds-fail-open
live-changes-stale-accepted-phase
load-flake-push-never-rearmed
load-flake-stand-down-terminal
main-ci-budget-refusal
mandatory-ruling-ledger-mirror
merge-gate-candidacy-hold-read-as-red-ci
merge-gate-stale-after-clear
merge-gate-verdict-log-escape-sequences
merge-watch-budget-starvation
merge-watch-discovery-before-evidence
merged-prepare-guard-measures-from-merge
missing-required-check-on-stalled-partial-rollup
missing-run-ruleset-merge-gate-invisible
missing-run-structural-deferral-loops
mq-freeze-summary-cancelled-needs-retry
mq-summary-text-never-infra
mq-unreadable-log-parks
needs-human-codeql-retirement
needs-you-feed-card-policy
needs-you-feed-disable
nightly-coroner-deadline-stop
nightly-coroner-never-judges
nightly-coroner-oversized-chunks
nightly-coroner-retained-failure
nightly-coroner-symlinked-lane
no-ask-note-not-needs-decision
no-code-owed-exhausted-override
no-code-rearm-active-claim
no-code-rearm-later-changes
no-code-rearm-mixed-cursor
no-code-rearm-recovery
no-code-resume-spent-rearm
nocode-answer-resumed-fixer
non-human-referral-hold-never-resumes
not-a-ci-break-pinned-red
operator-rearm-answer-deadlock
operator-referral-ruling-unrecordable
operator-supersede-answer-sent-to-fixer
operator-supersede-reclosed-or-misread
orphan-guard-bounded-per-pr
orphan-guard-lists-past-200
orphan-guard-settles
orphan-list-child-timeout-override
orphan-list-retry-recovery
overlap-yield-skips-confirmed-mq-held-target
overlay-admission-finalize-wait
overlay-admission-live-pin
overlay-admission-repair-pin
overlay-main-sync-chunked-run-budget
overlay-main-sync-corrupt-alerts
overlay-main-sync-killed-run-cause
overlay-main-sync-tests-stderr-tail
overlay-main-sync-unrunnable-selection
overlay-pin-carried-base-retry
overlay-pin-partial-retry
overlay-pin-refusal-retry
owed-ci-rerun-planned-but-never-executed
owed-ci-rerun-stale-daemon-clone-refused
owed-main-rule-strands-repair
parked-watch-skips-draft-withdrawn
pass-exit-leaves-process-group
pass-reattach-during-launch
pinned-lane-release-recovery
pinned-overlay-conflict-skipped
pinned-rearm-orphan-marker
pinned-stack-clean-base-order
pinnedfrom-audited-exemption
post-accept-advisory-shadow-replay
postmortem-poison-merge
pr-events-app-webhook-merge-group-dropped
pr-scoped-gate-red-never-healed
pr-stall-digest-disable-and-path-collision
pr-sweep-invariant-four-cases
pr-sweep-unhealthy-owner-and-symlink-entry
prepare-batch-publication-boundaries
prepare-batch-window-and-failure-accounting
prepare-ended-open-pr-slot-and-title-write
prepare-guard-recovery-and-capacity
prepare-lane-busy-burns-retry-budget
prepare-launch-budget-starved-by-parked-reads
prepare-launched-while-external-cap-zero
prepare-pr-limit-stale-branch-park
prepare-refusal-window-starvation
prepare-released-needs-you-park
prepare-repeat-refusal-readmitted-after-30min
prepare-stamped-needs-you-park
prevention-card-lands-in-daemon-clone
probation-accessor-snapshot
probe-worker-termination-blocks-timeout
promote-draft-blocked-by-stale-clone-and-silent
promote-draft-cross-repo
promoter-ignores-operator-park
push-gate-hold-refusal
push-gate-valid-neighbor
quarantine-safety-net-twice-per-tick
queue-cleared-hash-never-resolves-after-jit-number
queue-split-across-checkouts
ready-candidate-adopted-across-overlay-churn
ready-candidate-audit-revoked
ready-candidate-auto-retired-overlay-graduated
ready-candidate-diagnostic-event-masks-drop
ready-candidate-long-tick
ready-pin-moved-keeps-adopting
ready-red-team-blocked-pr-enqueued
ready-to-merge-red-pr-never-reviewed
reaper-backstop-clobbers-live-fixer
reaper-restops-finished-sessions
rearm-same-head-pause-never-woken
rearm-wakes-exhaust-real-fix-cap
rebuild-adopt-only-lease
rebuild-adopt-then-add
rebuild-concurrent-candidates
rebuild-coordination-noop-events
rebuild-dry-run-json-timing
rebuild-evidence-compatibility
rebuild-finalize-starved
rebuild-held-recovery
rebuild-job-ready-candidate-starvation
rebuild-job-urgent-stale-bypass
rebuild-launch-before-next-tick
rebuild-lease-reused-pid
rebuild-omits-merged-overlay-discarded
rebuild-operator-retired-live-overlay-adopts
rebuild-reader-never-yields
rebuild-smoke-off-lock
rebuild-spawner-reader-wait
reclaim-skips-liveness-gate-when-preserved
recovered-ci-auto-answer-boundaries
recovery-apply-unbounded-hits-pass-deadline
recycled-pid-bg-spare-fix-claim
red-main-quarantine-log-escape-sequences
red-main-quarantine-soft-timeout
red-team-bare-flag-mode-mismatch
red-team-clear-removed-after-accept
red-team-clear-reverted-by-unfinished-review
red-team-dead-owner-behind-pending-confirm
red-team-dead-owner-never-redispatched
red-team-dead-speculative-run-never-settled
red-team-deadline-merges-without-result
red-team-finished-result-never-published
red-team-gate-send-back-failed-never-retried
red-team-label-deadlock
red-team-missing-status-blocks-sweep
red-team-mixed-gate-capability-off
red-team-never-started-on-reviewed-head
red-team-pending-overdue
red-team-probe-cap-starvation
red-team-queue-stale-eviction
red-team-queue-verdict-evict
red-team-renamed-host-dead-owner-never-reaped
red-team-reservation-route-exhaustion
red-team-reserve-first-tick
red-team-round-cap-never-rulable
red-team-same-run-notowed-after-accept
red-team-skip-never-settles
red-team-skip-reason-drops-comment-error
red-team-speculative-discard-undefined-head
red-team-stale-notowed-blocks-accept
red-team-stale-refusal-burns-start-slot
red-team-stored-break-cleared-by-comment
red-team-writer-no-app-token-orphan-hold
redteam-feed-pending-never-queued
redteam-label-settles-from-check
redteam-not-owed-after-confirm-accept
redteam-pending-label-never-settles
redteam-planner-skip-never-requested
redteam-trailing-ledger-effect-deadlock
referral-comment-edit-unrouted-graphql
refresh-config-before-healing
refused-stage-pending-referrals-never-resume
required-admission-gates-deadlock-review
rerun-pending-lost-held-forever
resource-pool-live-fix-workers
resource-sampler-two-writers-and-stale-config
restamp-comment-does-not-retrigger-merge-gate
review-churn-never-skips-changed-code
review-ci-ignores-incomplete-rows
review-coordinator-eager-and-suppressed
review-daemon-budget-lists-real-processes
review-dispatch-stalls-on-unrelated-clone-lag
review-dispatch-without-expected-head
review-fast-checks-strand-sibling-repos
review-gate-conflict-suppresses-ci-heal
review-held-pr-redispatched-by-advisory-fix-branch
review-hold-only-incomplete-inventory
review-hold-red-draft-deadlock
review-hold-strands-advisory-fixer
review-human-conflict-idle
review-human-escalated-head-no-advisory
review-human-red-ci-never-healed
review-label-body-child-cwd
review-label-stale-guard-retryable
review-live-round-cap-accounting
review-pending-fast-pass
review-pr-list-504-reads-zero-owed
review-recovery-single-lane-starved
review-seat-starved-by-repo-order
review-speed-main-red-reads-not-memoized
review-timing-optional-red-drops-reviewer-liveness
review-timing-refused-review-strands-heal
rewaive-request-never-admits
ruleset-only-empty-classic-disables-recovery
ruling-answers-unrelated-or-stale-stand-down
ruling-needed-pr-waits-silently
ruling-rereview-spends-advisory-round
run-store-stray-entry
runner-shutdown-abandons-passes
runner-snapshot-blocks-deadlines
runtime-admission-infra-retention
same-head-hold-clean-head-never-resolves
scope-bloat-net-diff-deadlock
scope-overlap-waiter-starved-by-live-claims
scorecard-dirt
scratch-tests-forge-command
send-back-fixer-reclaimed-before-verify
session-junk-in-daemon-clone
session-review-floor-lost-at-loop
settings-registry-doc-conflict-regenerated
shadow-decider-long-recheck
shadow-short-thread-unknown
shallow-clone-unrelated-histories
short-job-behind-full-suite
skipped-tick-ontick
small-pr-lands-over-large-in-review
smoke-dispatch-fix-live-claim-no-prompt
smoke-dryrun-optional-trace
smoke-dryrun-resumes-real-session
smoke-expired-gh-token
smoke-failfast-env-checks
smoke-gh-throttle-load-shaped
smoke-github-outage
smoke-queue-behind-priority
smoke-queue-force-priority
snapshot-eviction-blocks-job-spawn
stacked-fork-pr-never-restacked
stacked-pr-landing-holder-deadlock
stacked-pr-missing-checks-refused
stale-fix-claim-released-when-owner-gone
stale-fixing-label-ci-heal-owed
stale-owed-resumes-starve-live
stale-ready-candidate-missing-overlay
stale-referral-hold-never-resumes
stale-referral-hold-wins-round-cap
stale-rerun-credential-refusal-spends-budget
stale-ruling-report-and-rebuild-wait
stall-classify-drain-skip-conflicting-checks-pending
stall-classify-unpublished-findings-ruling-needed
stall-sweep-informational-refusal
stall-sweep-pages-files-past-100
stalled-label-freezes-whole-build-queue
stalled-review-feed-poll
stalled-review-pre-advise-crash
standdown-answer-after-rearm
standdown-pr-holds-scope-slot
sticky-load-shaped-rejection
sticky-smoke-rejection
successive-released-fix-pids
supersede-bot-author-shapes
supersede-count-token-by-owner
supersede-watch-reads-past-200
superseded-omits-retired-merged-overlay
superseded-pr-dispatched
superseded-watcher-conflict-retry
takeover-void-cancels-later-retry
task-descendant-cleanup-refused
task-owner-dies-before-stop
timeout-retry-reservation-wedged-on-failed-observation
timings-advisory-merge
too-large-pr-diff-scope-read
transient-fetch-retries-before-needs-you
unchecked-draft-and-stale-accepted-status
unprepared-card-dispatched-as-build
unrecognized-session-lease-outlives-merged-pr
unsupported-repo-dirt
verdict-ledger-slow-push-race-refused
verify-child-whole-gate-fallback
verify-daemon-kills-same-sha-gate
verify-daemon-runs-stale-code
verify-related-cap-ceiling
verify-request-local-policy
verify-request-stranded-undetected
verify-retries-failed-files
verify-selection-start-marker-collision
watchdog-pr-list-transient-retry
watcher-stand-down-git-clean-github-conflicting
wedge-self-sync-gaps
wip-cap-counts-worker-prs
withdrawn-operator-block-directs-takeover
worker-push-during-fix-claim
zero-success-record-cap
`.trim().split('\n'));
const expectShrinkingGrandfather = (ids) => {
  expect(Array.isArray(ids)).toBe(true);
  expect(ids.length).toBeLessThanOrEqual(484);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter(id => !ORIGINAL_GRANDFATHER.has(id)), 'ids outside the original grandfather roster').toEqual([]);
};
const shapeSources = import.meta.glob('../breaks-shape.mjs', { query: '?raw', import: 'default', eager: true });
const pushAllowlists = import.meta.glob('../../../push-gate-allowlist.json', { eager: true, import: 'default' });
const descriptor = (fixPresent, id = 'new-fixture') => ({ id, title: 'fixture', card: 'fixture',
  fixedBy: { sha: 'abc1234', where: 'fixture' }, fixPresent, run: async () => ({}), judge: () => [] });
const fixture = (fn) => {
  const root = mkdtempSync(join(tmpdir(), 'fixpresent-'));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

describe('declared fix presence', () => {
  it('refuses replacing the ancestry check with a raw push at the same site count', () => fixture((root) => {
    const file = 'scripts/conveyor/soak/breaks-shape.mjs';
    const entry = Object.values(pushAllowlists)[0].entries[file];
    const source = Object.values(shapeSources)[0];
    const ancestry = "'merge-base', '--is-ancestor', fixCommit, 'HEAD'";
    expect(source.split(ancestry)).toHaveLength(2);
    const mutated = source.replace(ancestry, "'push', 'origin', fixCommit");
    const path = join(root, 'breaks-shape.mjs');
    writeFileSync(path, source);
    expect(findRawPushes(readFileSync(path, 'utf8'), file, entry.commands)).toHaveLength(entry.sites);
    writeFileSync(path, mutated);
    const evidence = readFileSync(path, 'utf8');
    expect(findRawPushes(evidence, file)).toHaveLength(entry.sites);
    expect(() => findRawPushes(evidence, file, entry.commands)).toThrow(/not pinned/);
  }));
  it('a new break whose fixPresent is a function is refused', () => {
    expect(() => shape.validateBreakShape(descriptor(() => true), 'fixture.mjs')).toThrow(/grandfather/);
  });
  it('grandfathered breaks with a function fixPresent are accepted', () => {
    for (const id of grandfather) {
      const b = descriptor(() => true, id);
      expect(shape.validateBreakShape(b, 'fixture.mjs')).toBe(b);
    }
  });
  it('case-expanded id of a grandfathered break keeps legacy mode', () => fixture((root) => {
    const base = descriptor(vi.fn(() => true), 'nocode-answer-resumed-fixer');
    const b = { ...base, id: `${base.id}/nocode-resume-rearms` };
    expect(shape.validateBreakShape(b, 'fixture.mjs')).toBe(b);
    expect(shape.resolveFixPresent(b, root)).toBe(true);
    expect(base.fixPresent).toHaveBeenCalledOnce();
    expect(base.fixPresent).toHaveBeenCalledWith(root);
  }));
  it('case-expanded id of a non-grandfathered break still refuses', () => fixture((root) => {
    const presence = vi.fn(() => true);
    const b = descriptor(presence, 'new-fixture/nocode-answer-resumed-fixer');
    expect(() => shape.validateBreakShape(b, 'fixture.mjs')).toThrow(/grandfather/);
    expect(() => shape.resolveFixPresent(b, root)).toThrow(/grandfather/);
    expect(presence).not.toHaveBeenCalled();
  }));
  it.each([{ marker: 'FIX_PRESENT' }, { fixCommit: 'abc1234' }])('accepts declared form %j', (form) => {
    const b = descriptor(form);
    expect(shape.validateBreakShape(b, 'fixture.mjs')).toBe(b);
  });
  it.each([undefined, {}, { marker: '' }, { fixCommit: 'HEAD' }, { marker: 'X', fixCommit: 'abc1234' }])('refuses incomplete or ambiguous form %j', (form) => {
    expect(() => shape.validateBreakShape(descriptor(form), 'fixture.mjs')).toThrow();
  });
  it('the grandfather list never grows', () => {
    expectShrinkingGrandfather(grandfather);
  });
  it('allows the original roster, reordered ids and removals through an empty list', () => {
    expectShrinkingGrandfather([...ORIGINAL_GRANDFATHER]);
    expectShrinkingGrandfather([...ORIGINAL_GRANDFATHER].reverse());
    expectShrinkingGrandfather([...ORIGINAL_GRANDFATHER].slice(1));
    expectShrinkingGrandfather([]);
  });
  it.each([
    ['same-count replacement', () => [...ORIGINAL_GRANDFATHER].slice(1).concat('new-fixture')],
    ['addition below the original count', () => ['new-fixture']],
    ['addition after a removal', () => [...ORIGINAL_GRANDFATHER].slice(2).concat('new-fixture')],
    ['duplicate existing id', () => [...ORIGINAL_GRANDFATHER].slice(0, 1).flatMap(id => [id, id])],
  ])('refuses grandfather membership changes: %s', (_name, ids) => {
    expect(() => expectShrinkingGrandfather(ids())).toThrow();
  });
  it('every grandfathered id is a real break', () => fixture((root) => {
    const ids = [];
    const scope = scanScope();
    mkdirSync(join(root, 'breaks'));
    for (const [file, source] of Object.entries(sources)) {
      if (file.endsWith('.test.mjs') || file.endsWith('/index.mjs')) continue;
      const path = join(root, 'breaks', file.split('/').pop());
      // Global membership is a metadata invariant, like the original roster above.
      // Only changed source files are materialized and scanned in a scoped run.
      const relative = `scripts/conveyor/soak/breaks/${file.split('/').pop()}`;
      if (!scope || scope.has(relative)) writeFileSync(path, source);
      const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      let object = ast.statements.find(ts.isExportAssignment)?.expression;
      if (object && ts.isIdentifier(object)) {
        object = ast.statements.filter(ts.isVariableStatement)
          .flatMap(n => [...n.declarationList.declarations]).find(n => n.name.text === object.text)?.initializer;
      }
      expect(object && ts.isObjectLiteralExpression(object)).toBe(true);
      const id = object.properties.find(p => p.name?.text === 'id')?.initializer?.text;
      expect(typeof id).toBe('string');
      ids.push(id);
    }
    for (const file of readdirSync(join(root, 'breaks'))) {
      const source = readFileSync(join(root, 'breaks', file), 'utf8');
      const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      let object = ast.statements.find(ts.isExportAssignment)?.expression;
      if (object && ts.isIdentifier(object)) {
        object = ast.statements.filter(ts.isVariableStatement)
          .flatMap(n => [...n.declarationList.declarations]).find(n => n.name.text === object.text)?.initializer;
      }
      const id = object.properties.find(p => p.name?.text === 'id')?.initializer?.text;
      const presence = object.properties.find(p => p.name?.text === 'fixPresent');
      expect(presence, `missing fixPresent in ${file}`).toBeDefined();
      // Methods, shorthand references and callable initializers all require grandfathering.
      const behavioural = !presence.initializer || !ts.isObjectLiteralExpression(presence.initializer);
      if (behavioural) expect(grandfather, `unlisted behavioural fixPresent in ${file}`).toContain(id);
    }
    expect(Array.isArray(grandfather)).toBe(true);
    expect(grandfather.filter(id => !ids.includes(id))).toEqual([]);
  }));
  it('removing both halves of a fix makes the soak fail, not pass', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fixpresent-'));
    try {
    const path = join(root, 'fix.mjs');
    const b = descriptor({ marker: 'FIX_PRESENT' });
    const git = vi.fn((_args) => readFileSync(path, 'utf8').includes('export const FIX_PRESENT') ? 'fix.mjs' : '');
    writeFileSync(path, 'export const FIX_PRESENT = true; export const behaviour = true;');
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    writeFileSync(path, 'export const behaviour = false;');
    // Presence is absent, but an unexpected successful broken scenario must fail it.fails.
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
    let body;
    const register = (_title, fn) => { body = fn; };
    register.fails = () => { throw new Error('declared break must never use expected-fail'); };
    defineBreakTest(b, { root, git, testApi: { describe: (_name, fn) => fn(), it: register, expect } });
    await expect(body()).rejects.toThrow();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([
    ['public class field', 'export const FIX_PRESENT = true; class Example { value = 1; }'],
    ['private fields and static block', 'export const FIX_PRESENT = true; class Example { #value = 1; static { this.value = 2; } }'],
    ['top-level await', 'export const FIX_PRESENT = true; await Promise.resolve();'],
    ['logical assignment', 'export const FIX_PRESENT = true; let value; value ??= 1;'],
    ['import attributes', 'import data from "./data.json" with { type: "json" }; export const FIX_PRESENT = true;'],
    ['hashbang', '#!/usr/bin/env node\nexport const FIX_PRESENT = true; class Example { value = 1; }'],
    ['exported class', 'export class FIX_PRESENT { value = 1; }'],
    ['exported function', 'export function FIX_PRESENT() {} await Promise.resolve();'],
  ])('detects exported markers and runs the passing soak with %s', async (_name, source) => {
    const b = descriptor({ marker: 'FIX_PRESENT' });
    b.run = vi.fn(b.run);
    const io = { git: () => 'fix.mjs', readFile: () => source };
    expect(shape.resolveFixPresent(b, '/fixture', io)).toBe(true);
    let body;
    const register = (_title, fn) => { body = fn; };
    register.fails = () => { throw new Error('declared break must never use expected-fail'); };
    defineBreakTest(b, { root: '/fixture', ...io,
      testApi: { describe: (_name, fn) => fn(), it: register, expect } });
    await body();
    expect(b.run).toHaveBeenCalledOnce();
  });
  it.each(['fix.mjs\nother.js', 'other.js\nfix.mjs'])(
    'modern syntax in another matching module preserves marker detection (%s)', (files) => {
      const readFile = (path) => path.endsWith('fix.mjs') ? 'export const FIX_PRESENT = true;'
        : '// FIX_PRESENT\nclass Example { value = 1; } await Promise.resolve();';
      expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), '/fixture',
        { git: () => files, readFile })).toBe(true);
    });
  it.each([
    '// export const FIX_PRESENT = true;\nclass Example { value = 1; }',
    'const text = "export const FIX_PRESENT = true;"; await Promise.resolve();',
    'const text = `export const FIX_PRESENT = true;`; class Example { #value = 1; }',
    'const pattern = /export const FIX_PRESENT/; await Promise.resolve();',
    'const FIX_PRESENT = true; class Example { value = 1; }',
    'export default class FIX_PRESENT { value = 1; }',
    'export const FIX_PRESENT = ; class Example { value = 1; }',
    'export const FIX_PRESENT: boolean = true;',
    'export const FIX_PRESENT = true as boolean;',
    'export const FIX_PRESENT;',
    'export const FIX_PRESENT = 1; export const FIX_PRESENT = 2;',
  ])('modern syntax does not turn non-evidence into a marker: %s', (source) => {
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), '/fixture',
      { git: () => 'fix.mjs', readFile: () => source })).toBe(false);
  });
  it('duplicate exported markers in modern modules still refuse presence', () => {
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), '/fixture', {
      git: () => 'first.mjs\nsecond.js',
      readFile: () => 'export const FIX_PRESENT = true; class Example { value = 1; }',
    })).toBe(false);
  });
  it('fixCommit ancestry falls back to patch-id, and refuses when neither matches', () => fixture((root) => {
    const b = descriptor({ fixCommit: 'abc1234' });
    const git = vi.fn((args, input) => {
      if (args[0] === 'merge-base') throw new Error('not ancestor');
      if (args[0] === 'show') return 'fix patch';
      if (args[0] === 'log') return 'tree patches';
      if (args[0] === 'patch-id') return input === 'fix patch' ? 'patch1 commit1' : 'patch1 commit2';
      throw new Error('unexpected git');
    });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    git.mockImplementation((args, input) => {
      if (args[0] === 'merge-base') throw new Error('not ancestor');
      if (args[0] === 'show') return 'fix patch';
      if (args[0] === 'log') return 'tree patches';
      return input === 'fix patch' ? 'patch1 commit1' : 'patch2 commit2';
    });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
    git.mockImplementation(() => { throw new Error('unreadable'); });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
  }));
  it('finds a cherry-picked fix between unrelated commits using real patch-id history', () => fixture((root) => {
    // No remotes, host configuration, ambient Git variables, clock or checkout participate.
    const env = {
      HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root, TZ: 'UTC', LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    };
    const patchOutputs = [];
    const git = (args, input) => {
      const output = execFileSync('git', [
      '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args,
    ], { cwd: root, env, input, encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024, stdio: 'pipe' });
      if (args[0] === 'patch-id') patchOutputs.push(output);
      return output;
    };
    const commitFile = (name, contents) => {
      writeFileSync(join(root, name), contents);
      git(['add', '--', name]);
      git(['commit', '-m', name]);
      return git(['rev-parse', 'HEAD']).trim();
    };
    git(['init', '--template=', '--initial-branch=base']);
    writeFileSync(join(root, 'before.txt'), 'before\n');
    writeFileSync(join(root, 'after.txt'), 'after\n');
    git(['add', '--', 'before.txt', 'after.txt']);
    const base = commitFile('base.txt', 'base\n');
    const fixCommit = commitFile('base.txt', 'base\nfixed\n');
    git(['checkout', '-b', 'replay', base]);
    commitFile('before.txt', 'unrelated before\n');
    git(['cherry-pick', fixCommit]);
    const cherryPick = git(['rev-parse', 'HEAD']).trim();
    commitFile('after.txt', 'unrelated after\n');
    expect(() => git(['merge-base', '--is-ancestor', fixCommit, 'HEAD'])).toThrow();
    const b = descriptor({ fixCommit });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    const fixPatchId = patchOutputs[0].trim().split(/\s+/)[0];
    expect(patchOutputs[1].trim().split('\n')).toContain(`${fixPatchId} ${cherryPick}`);
    git(['checkout', '-b', 'without-fix', base]);
    commitFile('other.txt', 'no equivalent patch\n');
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
  }));
  it('oversized marker evidence refuses presence for human review', () => fixture((root) => {
    const git = () => Array.from({ length: 1025 }, (_, i) => `fix${i}.mjs`).join('\n');
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX' }), root, { git })).toBe(false);
  }));
  it('marker comments cannot masquerade as exported evidence', () => fixture((root) => {
    writeFileSync(join(root, 'fix.mjs'), '// export const FIX_PRESENT = true;');
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), root,
      { git: () => 'fix.mjs' })).toBe(false);
  }));
  it('unreadable marker evidence refuses presence', () => fixture((root) => {
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), root,
      { git: () => { throw new Error('unreadable'); } })).toBe(false);
  }));
});
