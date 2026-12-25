---
bornAs: xeaxqvw
kind: story
size: 3
parent: "3718"
status: open
relatedTo: ["2323", "3625", "3720"]
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-lease.mjs", "we:scripts/lib/__tests__/lane-lease.test.mjs"]
dateOpened: "2026-09-19"
tags: []
---

# Make lane availability count correctly: list --acquirable shares the acquire predicate, and refresh honours --lane per lane

Only 1-2 of about 70 lanes read acquirable on 2026-09-19. Two defects, both confirmed by reading `we:scripts/lane-pool.mjs`, both small. What is NOT measured: how many of the ~70 the fix would recover. The first probe in Done-when records that number before and after, so the claim that Defect 1 explains the low count is tested, not assumed.

## Defect 1 — two answers to "is this lane acquirable?"

`laneDirtyOrAhead` counts `origin/<branch>..HEAD` against the LOCAL `origin/<branch>` ref, with no fetch. Any commit in a lane's HEAD that the local ref lacks makes `ahead > 0`, and `isLaneAcquirable` (`we:scripts/lib/lane-lease.mjs`) treats that as someone's unpushed work and refuses the lane.

- `acquire` auto-pick already knows this is too strict: #2452 (Gap 1) added `aheadIsProvablyPushed`, which checks HEAD against the live remote and treats a provably pushed head as recyclable.
- `list --acquirable` (`cmdList`, the `--acquirable` branch) does NOT: it filters through `laneAcquirableInfo` with the raw `ahead`. That is the read `we:scripts/conveyor/tick-core.mjs` and `we:scripts/readiness/dispatch-plan.mjs` use for `freeLanes`, so the dispatcher plans against a pool that looks nearly empty while `acquire` would succeed.
- Fix: one predicate. `list --acquirable` and `provision --acquirable` use the same provably-pushed relaxation as `acquire`, with the same lazily-taken live-remote snapshot (one `ls-remote`, not one per lane), so the count and the acquire agree. Keep the fail-safe direction: when the remote cannot be reached, a lane with `ahead > 0` stays not-acquirable.

## Defect 2 — `refresh` ignores `--lane` and one bad lane aborts all

`cmdRefresh` iterates `existingLanes(repo)` and never reads `flags.lane`. `refreshLane` calls `fetchOriginPruneWithRetry`, which rethrows any non-transient error, so one lane whose origin is unreachable (an SSH-remote lane, where `git@github.com:` fails) throws out of the loop and the remaining lanes are never refreshed.

- Honour `--lane=N` (refresh exactly that lane).
- Wrap each lane's refresh in its own try/catch: log `lane-N: FAILED (<reason>)`, keep going, and exit non-zero at the end if any lane failed. `provision` shares `provisionLane` → `refreshLane`; apply the same isolation there.

## Why it is in this programme

Lane capacity is step 1 of the landing trigger (#3720): its budget is "free acquirable lanes". A dispatcher that under-counts lanes throttles itself, and a maintenance command that dies on one lane leaves the pool stale, which is what marked the lanes busy in the first place.

## Finding (2026-09-21): a lane count is not capacity

This card makes `list --acquirable` count lanes correctly. That number feeds the dispatch plan as `freeLanes`, but the ceiling it is compared against (#3612) should be a weighted budget by dispatch kind (review 0.25, light task 0.5, prepare 1.0, build 1.5, calibration exclusive; provisional, set from the sampler's per-kind rollup; see the finding on #3612). Keep the two numbers separate: lanes available (this card) and budget remaining (#3612). A planner that reads only `freeLanes` would admit a full house of builds into lanes that happen to be free. Re-evaluation of the weights is tracked on card 3800.

## Done when

1. **Executable** — `npx vitest run we:scripts/lib/__tests__/lane-lease.test.mjs` (plus a `we:scripts/lane-pool.mjs` CLI test if the existing suite has a harness for it) has cases that fail before and pass after: a lane whose HEAD is provably on origin but ahead of a stale local ref counts as acquirable in `list --acquirable`; an unreachable remote keeps such a lane not-acquirable; `refresh --lane=3` touches only lane 3; a fetch failure on one lane still refreshes the others and ends with a non-zero exit.
2. **Probed live** — `node we:scripts/lane-pool.mjs list --acquirable --json` and `acquire`'s auto-pick agree on how many lanes are free on the real pool.

## Resolution withheld 2026-12-24 (backlog review correction)

Keep this card open: the implementation summary did not map every acceptance scenario to a named test or supply the live list/acquire agreement probe. Existing partial evidence:

- `we:scripts/__tests__/lane-pool-acquirable.test.mjs`, `offers salvage-preserved ahead commits, but refuses unpushed commits and real dirt`: asserts a stale local `origin/main` leaves two ahead commits, then listing changes from `[]` to `[1]` once both are advertised remotely, and back to `[]` for dirt or an additional unpushed commit.
- `we:scripts/__tests__/lane-pool-refresh-isolation.test.mjs`, `--lane=N refreshes exactly the selected lane`: asserts only lane 2 advances and lanes 1/3 retain their old HEADs.
- In that same suite, `%s logs a broken origin, continues later lanes, and exits non-zero`, for refresh, plain provision and acquirable provision: asserts a nonzero exit, `lane-2: FAILED (` diagnostic, unchanged failed lane and advanced lanes 1/3.

Still required: a named listing case for an ahead lane whose remote is unreachable, asserting it remains excluded, plus the live list/acquire agreement evidence. Do not substitute acquire-only coverage for the listing refusal scenario.
