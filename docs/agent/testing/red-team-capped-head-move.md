## Fresh run after a capped head move

When a PR's newest trusted red-team result was parked at the round cap on another head, and the live head has no result, the already-reviewed-head recovery may dispatch exactly one full review on the live head despite `red-team:blocked`. The dispatch is claimed atomically per (PR, head) before it starts. The review job binds the run to that pinned head and refuses if the head has moved. The new run must recheck the ancestor's confirmed breaks; no verdict, result or ruling is carried.

Before any model starts, the job records a trusted `we:red-team-capped-move`
obligation on the pinned head, naming the ancestor head and result digest. It
re-reads head, labels and complete comments under the status claim before posting,
then verifies the posted obligation. Unreadable evidence, a conflicting hold or an
unconfirmed post refuses the run. A capped-move job skips carries and speculative
seats so none can publish a result before that obligation is recorded.
The job also reads the canonical claim ledger: a claimed head whose ancestor
evidence vanished or lost eligibility refuses instead of falling through to an
ordinary review. An unreadable ledger likewise refuses.

The sequential red team's actual task receives the complete ancestor break list
inside the shared untrusted-data fence. Each old claim must appear in the new
findings, with `Capped break <ancestor>/<result>/#<index>: resolved — <evidence>`
in its scenario, or `still-present — <failing input>`. A resolution counts only
when the independent recheck refutes the original claim after reading relevant
files. A clean empty result, an omitted or duplicate item, missing evidence,
unverifiable rechecks, an edited ancestor, a malformed obligation or any new
confirmed break keeps `red-team:blocked`. Only every old break resolved with
evidence plus no new confirmed break permits clearance. The shared disposition
reader enforces this before labels or check publication can clear the head.
More than 32 ancestor breaks or a task evidence list over 48 KiB refuses with an
operator-inspection reason. Recovery retains this obligation and its existing
fresh/resume admission; it does not receive another fresh run.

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
A qualifying PR is a prerequisite. Preserve evidence for exactly one pinned dispatch, its ledger
entry and its own result, followed by three ticks without another dispatch.
Tests alone do not satisfy that live proof.
