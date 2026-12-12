# Lane pool canonical origin

## Launch from a lane

For `acquire` and `release` without `--reference` or `--repo`, a checkout is a
launch lane when its path or realpath contains a complete `lane-N` path part.
For `release --pool=<other>`, this also checks the caller's registry checkout.
A linked worktree outside the pool is classified only by its path and realpath;
without a `lane-N` part, it receives none of these protections. Git ownership
classification for external worktrees is deferred to slice B.

An acquire from a launch lane with an explicit or inherited origin clones new
and replacement lanes without `--reference` or alternates. It does not open that lane's `.claude/lane-ports.json`; it reads and writes its registry at `<pool>/.launch-registry/lane-<N>.json`, and skips the dead-lease reaper,
pool recovery and shared commit-graph heal. Within the selected pool, auto-pick
excludes the caller's lane and an explicit `--lane=N` naming it refuses before
candidate work. An external worktree's owning lane is not excluded by this rule.
A release from a launch lane does not open that lane's `.claude/lane-ports.json`; it reads and writes its registry at `<pool>/.launch-registry/lane-<N>.json`.

Here `<pool>` is the selected pool. N is the launching lane's number when the cwd is inside the selected pool, and `none` otherwise, which includes every launch classified from outside the selected pool, such as `/w/lane-9/ext-wt`.
The command refuses and exits non-zero, before it takes or releases any lease and before any registry read or write, if, when the command starts, `<pool>/.launch-registry` or that file is a symbolic link (dangling or not), or cannot be inspected for any reason other than not existing.
A link that appears after that start check is still refused before any registry read or write, but the exit status then follows the existing error handling of the call site (advisory for acquire's item map). A link swapped in between the last check and the read or write itself is outside this promise.

All other commands retain their behavior, including `list --acquirable` reaping
and `gc` recovery and registry writes. Without an origin, acquire from a lane
still refuses. Explicit `--reference` and `--repo` retain their existing rules.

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
