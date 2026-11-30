## Red-team pending settles on stored not-owed evidence

The label planner has an additional settlement path beside the card-only bypass:
the advisory-label sweep alone opts in with `settleNotOwed: true`. Other callers,
including the review job and drain, retain their existing behavior. The drain never
drops pending without a clear or blocked replacement.

Pending can be removed when the live head is verified, its stored status is
`finished` with the exact string result `not-owed`, and the record's repo, PR and
head match. Live labels must contain `review:changes` or `review:human`, with no
`review:accepted`, `advisory:accepted`, `review:pending`,
`review:awaiting-advisory` or `red-team:blocked`. No recorded break, publication
hold, disposition result or finished verdict may require a different label.
Both caller and fresh review payloads must also owe nothing under `redTeamOwedFor`,
the review job's shared rule: plain, confirmed-prevention and advisory acceptance
keep pending even when scheduling flags are false and labels lag the review.

Both caller evidence and fresh run evidence must show nothing scheduled, in
flight, queued, recorded or conflicting. Fresh evidence must explicitly report
`scheduled`, `inFlight`, `recorded` and `seatRecorded` as boolean `false`.
Missing, unreadable, malformed or carried evidence never grants settlement: a
`carry` key, `loopPayload.carriedFrom`, or a different embedded status refuses it.
The status is read before and after each fresh evidence read; those reads must be
JSON-identical. The fresh embedded status, when present, must deep-equal it.

Before writing, the sync reads the memo-free live head, labels and full thread,
repeats the status/evidence/status reads, and recomputes the plan. A trusted
recorded break wins and writes blocked. Changed or unreadable evidence holds
pending with a named diagnostic; the operator should inspect that evidence and
let a later sweep retry. A final head and label read follows the last evidence
read. Successful settlement only removes pending and any stale clear label.

GitHub labels have no compare-and-set. A review starting after the final read can
race the removal; `review:pending` holds merge and fix planning during that review.
An accepting result queues red team and re-adds pending through the existing
sync, and the next sweep can also restore it. The authoritative drain guard is
`redTeamEnqueueHold`: an owed head without a head-bound result remains held with
“post-accept red team has no recorded result on the live head”. This settlement
does not change that guard or its enforcement settings.
An accepted head with no red-team label still holds in the drain without a
head-bound result, and the merge gate holds without a head-bound red-team check.

Hermetic regressions live in `red-team-status-labels.test.mjs` and
`advisory-label-sweep.test.mjs`. They use `usePolicyFixture`, temporary stores,
an injected clock and cwd, and injected providers and evidence readers. They
cover the qualifying human/changes verdicts, missing and malformed evidence,
status replacement, same-head re-review, carried evidence, pre-write races,
break precedence, dry runs, opt-in isolation and later pending restoration.
Run them through heavy admission, including once from a temporary cwd. Keep
the existing check-derived settle, legacy hold, policy-fixture, drain pending
and four red-team soak regression suites green without editing them.
