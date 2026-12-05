## Fast-drain identity-index shadow proof

FASTDRAIN-SELF-REFRESH-HARDEN ships `mergeQueue.fastDrain.index.mode`
with default `shadow`. `off` uses the existing drain alone. `shadow` evaluates
the index through a `none` write boundary, appends one record to
`fast-drain-shadow.jsonl`, then runs the existing drain. The record has exactly
`at`, `repo`, `pr`, `head`, `mainSha`, `indexDecision`, and `reason`.
`WE_FAST_DRAIN_SHADOW_PATH` selects an isolated telemetry file. An evaluation
or append error is logged and leaves the existing drain runnable. Diagnostic
reasons are capped at 2048 characters, with an explicit instruction to inspect
full-pass diagnostics if truncated.

`on` refuses with `defer-to-pass:index-mode-on-disabled`; enabling index-based
admission requires FASTDRAIN-INDEX-ON-READINESS and a later ruling. This slice
neither authorizes a prototype load nor supplies a live updatedAt proof.

The index uses complete live inventories and number/head/updatedAt equality.
A row's observation is the earlier of its snapshot and heavy-row timestamps;
it must be at least three seconds after the updatedAt second. Missing or
uncertain provenance triggers bounded live hydration. Defaults are 40 minutes
for index age and 10 non-target full reads. Invalid settings defer. The target
and its one identity retry do not consume the non-target budget. Index
consumption time and snapshot dirty/TTL flags never establish row provenance.
The existing drain retains its legacy listing API for compatibility; the
shadow evaluator requests the listing without selfRefresh and never fetches.

Hermetic regressions inject subprocesses, settings, filesystem locations, repo
identity, cwd and time. Fixtures live under the task TMPDIR. The real shadow
entry is exercised with recording subprocess ports and filesystem access
restricted to fixture directories; authoritative queue, review-baseline and
ledger writes must remain absent. Preserve the existing tests and run both
the scoped files and Vitest related selection through heavy-admission.

Before any later live admission experiment, record a throwaway PR's updatedAt
before and after a label add, label removal and body edit. If any edit does
not change updatedAt, stop and return to design. No live experiment was run
by this build: the task prohibits gh, curl, fetching and daemon loading.

For S6, record a three-hour UTC window. Pair children using repository, boot
identity, PID/start identity and PR, preserving rotated logs. Include errors
and timeouts; never pair by PR alone. At three hours require 30 complete pairs,
otherwise extend the same window to six hours. Fewer than 30 pairs, ambiguous
identity, missing audit data or unresolved attribution is INCONCLUSIVE.
Use logged elapsed seconds (effective timeout for timed-out children), sort
and take nearest-rank p95 at `ceil(0.95 * count) - 1`. PASS requires p95 under
60 seconds, zero incomplete-context/unclassified errors, only O1–O10 outcomes
and named defer reasons, and a between-pass enqueue confirmed at the judged
head by isInMergeQueue. This enqueue requirement belongs to the later enabled
experiment; shadow records cannot satisfy it.

Audit every target and non-target mutation across both repositories against
the child's write records and the design allowlist. An unavailable audit is
incomplete evidence, never an empty mutation set. Rules, workflows and their
evaluator scripts changing after child start, and red-team evidence arriving
after the final validator, remain accepted races shared with the full pass.
Do not claim shadow observations close those races.
