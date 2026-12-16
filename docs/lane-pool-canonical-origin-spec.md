# Lane pool canonical origin

## Launch from a lane

An `acquire` without `--reference` or `--repo` whose checkout path or realpath has a whole `lane-N` component never borrows that lane's objects: growth and reclone use neither `--reference` nor alternates.
Growth stays atomic: the init/fetch path builds the lane in a private `.clone-*` staging directory and renames it into `lane-N` only after the fetch and the branch checkout succeed; a failed fetch or checkout removes the staging directory and leaves no `lane-N`. A killed parent process runs no cleanup and can leave a `.clone-*` directory behind. Tests: L1c, L1d, L1e. A primary acquire scanning during that fetch can grow normally; if it publishes the same destination first, the losing rename removes only its own staging directory and preserves the winner's checkout and lease. Test: L1f.
Explicit relative local origins resolve against the invoking cwd before being stored in a new lane, including reclone staging directories. Absolute local paths, URLs and scp-style SSH origins retain their transport meaning.
For init/fetch clones, Git expands `url.*.insteadOf` aliases in the fresh repository before the effective origin is classified as a path or URL. This preserves Git's longest-prefix rewrite rules without reading the launching lane's configuration; effective relative paths still resolve from the invoking cwd. Aliases expanding to URLs or absolute paths remain literal in the remote configuration so fetch applies the rewrite once.
Growth and explicit-branch live probes also expand aliases before classifying paths, in an isolated directory with scrubbed Git environment overrides. Operator aliases must be available through the normal global/system config locations; a caller's `GIT_CONFIG_GLOBAL` override does not authorize a live proof. An unreadable alias or failed transport refuses the proof. Transport restrictions apply to the expanded origin, and lane-local rewrite rules remain excluded.
It skips shared commit-graph healing (which would rewrite the launching lane), dead-lease reaping (whose evidence is lane-controlled), and pool recovery (which would pass that lane as the reference). Tests: L9, L4, L7b.
When recovery is enabled and a completed acquire scan finds a starved pool, skipping recovery still preserves the full-pool diagnosis and needs-you event. Test: L7c.
An explicit `--lane` naming the launching lane refuses before any lane work; auto-pick continues to skip it.
An acquire from a lane without an eligible canonical origin still refuses before lane work. Test: L5 (absent origin, lane-controlled remote, unrelated smoke owner, and pool selection suppressing an inherited origin).
Classification applies only to implicit-reference `acquire` and `release`; release and every other command retain their existing behavior.
The port registry location is unchanged in this slice; see LANE-POOL-LAUNCH-LANE-ISOLATION.REGISTRY.

Launch test IDs refer to `scripts/__tests__/lane-pool-launch-lane-isolation.test.mjs`.
Risk when guarding recovery: its branch also collects verdicts, logs a diagnosis, publishes
operator attention, and retries reclaimed candidates. Only the recovery mutation is skipped
for a lane caller; notification remains bounded by the existing recovery-enabled, scan-complete,
no-contention, no-provision-failure and no-eligibility-probe-failure checks. A skipped recovery
has no reclaimed candidates to retry. Future prep risk lists should enumerate these shared
effects before moving a guard around the branch.

Recovery skip tests must observe execution independently of the skip message: L7b,
L7c and the starved soak replay reject `auto-recover:` output, while L7d requires
that output from a primary caller with all lanes leased. For guards cited by this
spec, review must check that removing the guard makes the named negative test
fail even if the skip message remains. An unchanged snapshot alone is insufficient
when recovery can run without reclaiming anything.

## Salvage canonical origin

CLI `salvage-unpushed` requires canonical origin authority before scanning lanes,
claiming a lease, preserving work, resetting a lane or clearing a stash. It must
never derive that authority from an untrusted lane's Git configuration, including
for `--dry-run` or when `--pool` names the caller's own pool.

Authority follows the existing origin-required command rules:

- `--origin=<url>` is explicit authority.
- A non-lane `--reference=<primary-checkout>` or `--repo=<primary-checkout>` may
  supply its configured origin after Git ownership validation.
- `LANE_POOL_CANONICAL_ORIGIN` remains eligible when no explicit reference, repo
  or pool selection suppresses it. Explicit `--origin` takes precedence.
- A linked `.candidate-*` worktree under the pool root may use
  `WE_SMOKE_LIVE_CLONE` only when its Git directory and common directory prove
  that the named non-lane primary owns it.

Without eligible authority, a lane-shaped path, a symlink into a lane, an external
worktree owned by a lane, or unreadable Git ownership evidence must refuse before
reading a lane remote or taking any preservation or mutation action. The refusal
names `--origin=<url>` and `--reference=<primary-checkout>` as remedies.

`--pool` selects the target pool; it does not authorize a caller's remote or enable
automatic primary discovery for `salvage-unpushed`. An unresolved pool mismatch
refuses with the no-primary diagnostic. An explicit repo that bypasses that
mismatch route but has no origin refuses with the canonical-origin-required
diagnostic.

GC retains its separate origin resolution and recovery path. This rule does not
change `gc`, `gc --watch`, `release`, or `reclaim --salvage`.

Verification uses temporary bare origins, a same-basename decoy, a private pool,
private environment and account homes, and deterministic liveness probes. A
refusal preserves HEAD, every stash entry, remote refs and lease state. Accepted
authority preserves each stash SHA on the canonical origin before resetting and
clearing the stash; the decoy remains unchanged.
