# Operator controls

The operator decision of 2026-10-13 provides manual intervention without a worker.
Start with `node scripts/operations/run.mjs why --pr=N` or `--item=X`, then
preview the suggested control before applying it. Every control is mutating;
`--preview` reads and prints its complete plan with zero mutation effects.

| Op | What it does | Wraps | Undo |
| --- | --- | --- | --- |
| `hold --pr=N` | Places the sticky person-only `hold:operator`, strips `ready-to-merge`, confirms dequeue if queued, and records attribution | Operator label edit, `dequeueSentBack`, operator-action sink | A person removes the label in GitHub (PR-HOLD-RELEASE follow-up) |
| `unpark --item=X` | Clears a builder hold and failure/backoff record; refuses prepare holds | `releaseBuildDispatchHold`, `clearBuildFailure` | Daemon re-parks on next failure; re-hold now with `placeBuildDispatchHold` |
| `unpark --pr=N` | Clears `review:human` subject to the existing ceremony refusals | `review-set-label.mjs --to=clear-human` | Restore human hold through review ceremony |
| `retry-prepare --item=X` | Sets held uncompleted prepare failures to `held:false,retry:true`, releases only prepare holds | Prepare ledger atomic save path; `releaseOwnPrepareHolds` / `releaseBuildDispatchHold` | Daemon re-holds on next failure; restore prepare hold with `placeBuildDispatchHold` |
| `rearm --pr=N` | Requests independent review, preserving human hold | `decideRearm`, `rearm-review.mjs` | Request changes again through review ceremony |
| `refresh --pr=N` | Refreshes onto main once with content-preserving plumbing; records new head for drain | `refreshOntoMain`, `recordRefreshed` | Reviewed git repair to restore previous head |
| `grant-rounds --pr=N --kind=fix\|review --n=1` | Adds audited rounds; **today every grant raises every cap**, because reconcile-core adds the count to all caps | `planRoundExtension`, `github.round-extension` sink | Append-only; no supported revocation |
| `clear-claim --pr=N --kind=fix\|ci-heal` or `--file=path` | Releases stale fix claims; refuses live/unknown sessions; file scope is derived from claims | `readFixDispatchClaim` / `listFixDispatchClaims`, `isClaimSessionLive`, `releaseFixDispatchClaim` | Next eligible tick reacquires; never resurrect the stale owner |

Shared flags: `--repo=owner/repo` defaults to `web-everything/web-everything`;
`--actor`, `--channel`, `--reason` are required. Actor must be a registered
operator login; channel must be nonblank and one line; reason is kept verbatim.
`--preview` defaults to false. Exactly one target is accepted for each control.
Item controls currently support only `web-everything/web-everything`; other repositories
are rejected before reading coordination state or applying a mutation.
`refresh --checkout=path` defaults to the script's repo root. `kind` defaults
to `fix` and `n` to 1. Granting rounds requires the operator's own GitHub credential.
Unpark does not bypass the clearance ceremony's evidence/independence refusals.

Each applied control verifies the mutation before recording an `operator-action`.
PR actions post a comment containing actor, channel, quoted reason, undo and the
JSON marker `<!-- operator-action: {...} -->`. Item actions append a JSON line to
`<coordination root>/operator-actions.jsonl`. Keys include the pre-state and the
plan time, so replaying one plan is not repeated, while a fresh action on a state
that came back (the same labels on the same head) applies. Sinks re-read and refuse stale
plans. A mutation whose verification or record fails requires inspection before
retrying; the record is evidence of verified completion, not a transaction journal.

Refresh compares the PR head with main's live GitHub SHA. Preview reads local git
objects without fetching; a missing main object conservatively plans a refresh.
Apply fetches main when that object is missing. If the PR head is not available in
`--checkout`, the ancestry probe refuses rather than guessing.
A prepare retry changes dispatch eligibility once; it does not promise success.

From the moment GitHub records `hold:operator`, automated removal through `labelRemovalArgs`
preserves it, and automated merge paths refuse it: drain enqueue and direct merge, and required
`merge-gate` runs that read labels after placement, including the PR leg with candidacy deferral
enabled. The orchestrator runs `hold --pr=N --actor=<registered operator>
--channel=<where it was said> --reason="<operator’s words, verbatim>"`, previewing first;
the operator does not run a command. A queued PR is held only after confirmed dequeue:
`hold` dequeues immediately and the drain's next queued pass also dequeues (when
`dequeueOnSendBack` is enabled, its default). A group that already passed may merge first;
`hold` reports `merged-before-hold` in that case. Review verdicts may still be written and
never clear this label; an accept survives release, so request `rearm` with release if
another review is wanted (PR-HOLD-QUIET follows up quieting). Unreadable labels fail the
required check closed; the drain defers. Release currently requires a person to remove
the label in GitHub; the orchestrator does not use a raw `gh` removal. PR-HOLD-RELEASE
will provide a release operation. Dispatched sessions with raw `gh` can remove the label;
code cannot prevent that, though review and health sessions already deny `gh` wholesale.
A person's edits in GitHub are outside this rule. Placement reports `held`,
`held-dequeued`, `merged-before-hold`, or not-ok with the observed label state; a fully
held, unqueued PR without `ready-to-merge` is a zero-write noop once a trusted hold
record matches the PR, head, actor, channel and reason. If that record is missing,
retrying verifies the standing label and queue absence and writes only attribution.
If queue confirmation, recording, or the per-PR lock fails, inspect the PR and lock before retrying; never assume
that a failed command means the hold label was not applied.

Automated removal goes through `labelRemovalArgs`. The shared `gh` transport refuses `pr edit`
and `issue edit` removals of `hold:operator`, distinguishing flag values from removal flags.
`check:standards` rejects raw removal builders. Raw `gh api` and `gh label` writes are not
inspected; a follow-up card covers those transports with an allowlist design.
The tests `refuses computed and prefix-selected operator hold removals before provider IO`
and `blocks prefix cleanup and daemon park before any partial label write` defend this boundary.

When reviewing control changes, require a named negative test for each clause of a
compound verification check. Exercise partial label edits independently of total edit
failure, and retry after a record failure following a successful mutation, including
when the record landed but its confirmation failed.
