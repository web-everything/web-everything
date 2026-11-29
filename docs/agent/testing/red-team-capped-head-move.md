## Fresh run after a capped head move

When a PR's newest trusted red-team result was parked at the round cap on another head, and the live head has no result, the already-reviewed-head recovery may dispatch exactly one full review on the live head despite `red-team:blocked`. The dispatch is claimed atomically per (PR, head) before it starts. The review job binds every carry and the model run to that pinned head, and refuses before any of them if the head has moved. That run's own result alone decides the live head; no verdict, result or ruling is carried.

The ancestor's effective send-back outcome must still be `round-cap`, with no
unconsumed authenticated round grant and no `operator-block` outcome for that
result. A historical cap superseded by a grant and send-back cannot authorize
the dispatch. Either a superseding send-back or an operator block preserves the
hold for operator inspection, without claiming the ledger or publishing a clear
result. Each refusal has a hermetic regression in the on-skip planner tests.

The canonical ledger lives under the red-team-status directory in `capped-move/`.
Unknown fields, invalid dates, duplicate heads, read errors other than ENOENT,
busy claims and failed writes hold the PR and escalate for operator inspection.
Inspection and writes are bounded to one MiB; an oversized history also requires
operator inspection. Only explicit pre-start refusals refund their own entry.
An uncertain start or failed refund keeps the head spent. Dead-owner recovery
may resume effects of the completed run, but may not start another fresh run.

Tests that touch this ledger use a unique temporary `WE_SHARED_RUNS_DIR`, inject
process and GitHub evidence, and assert that their ledger stays under that root.
The planner, gate, review-job expected-head and human-clearance CLI tests cover
the blocked-label exemption, canonical claims, refunds and head-move windows.
Existing carry tests retain the direct-run behavior without `expectedHead`.

Live graduation remains required by [prototype-based development](../prototype-based-dev.md).
A qualifying PR and the orchestrator's ruling on its ancestor's unresolved breaks
are prerequisites. Preserve evidence for exactly one pinned dispatch, its ledger
entry and its own result, followed by three ticks without another dispatch.
Tests alone do not satisfy that live proof.
