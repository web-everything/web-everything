# R123: automatic answers to recovered CI stand-downs

Operator ruling R123 authorizes we:scripts/conveyor/stand-down-auto-proceed.mjs to classify only `gate-red` and `fix-loop-exhausted` terminal records bound to the exact PR head. It produces an ordinary strict operator answer through we:scripts/conveyor/stand-down-answer-core.mjs with actor `auto-R123` and channel `auto (R123)`. Posting still requires an existing trusted automation/operator principal. The parser and all review gates remain unchanged.

For each required check name, load its `integration_id` from we:scripts/rulesets/main-required-checks.merge-queue.json through `readRequiredCheckBindings` in we:scripts/lib/merge-queue-enqueue.mjs. Only runs whose numeric `app.id` exactly matches that binding count, including successful runs. Other-app runs and slug-only identities are ignored in classification, rerun lineage, final revalidation and posted evidence. An absent bound run retains the hold. Unreadable rulesets, missing or invalid integration IDs, duplicate contexts and required names absent from policy retain the hold without guessing an app ID.

Every bound run in a required check's complete history must identify the same check suite using a positive safe-integer `check_suite.id`. Differing or missing suite identities hold with `operator answer required: ambiguous check identity`. The REST reader preserves both app and suite objects. Different suites with the same name/app may represent independent workflows; without workflow lineage they remain ambiguous even if a later suite succeeded, was cancelled/skipped or could be attributed to main.

Multiple checks with the same app, suite and name also require verified rerun lineage before selecting the latest check for any case. The reader binds each GitHub Actions check to its repository-local job using `details_url`, then verifies the job ID, workflow run ID, head SHA, name and `check_run_url`. The complete check history must contain exactly one same-name job per attempt, all from one workflow run, with positive safe-integer attempt numbers. Missing lineage, independent workflow runs or duplicate names within any attempt retain the operator hold. The latest attempt supersedes earlier attempts; a larger check ID alone proves nothing. Case (a) requires a failed earlier attempt completed by the stand-down and a successful later attempt completed after it. The answer includes the verified workflow run IDs and attempt numbers.

Case (b) accepts completed CANCELLED/SKIPPED checks without any required FAILURE only when at least one such check completed strictly after the targeted stand-down's creation. Earlier or simultaneous completion cannot prove recovery; missing or invalid completion times retain the hold. Case (c) uses the existing `fixLoopRedMainLapse` from we:scripts/conveyor/fix-loop-ledger.mjs; its main-history reader explicitly selects the reconciled repository and default branch, using the supplied environment for the ledger and configuration. Each remaining required FAILURE must also be attributed by `classifyMainDefect` from we:scripts/conveyor/main-red-recovery.mjs. A PR-scoped or independently failed required check holds. The comment records case, check names, run and suite IDs/conclusions/times and short head SHA; case (c) also records main's red windows and the relevant ledger rows. Green checks alone do not answer a judgment.

The exact-head reader also fetches the paginated commit `statuses` feed. Every status result matching a required name must be `success`; failure, error, pending or unknown evidence retains the hold even beside a cancelled/skipped check from another app. Earlier status failures remain conservative vetoes because status history supplies no verified rerun lineage. A successful status cannot substitute for the check-run recovery evidence above. Malformed, unreadable, overlapping or incomplete pages retain the hold. Status reads stop at ten pages of 100 entries; a full tenth page cannot prove completeness and requires an operator answer.

Lineage collection adds at most 20 job reads per snapshot, only for repeated required check names. Missing, malformed, unreadable or oversized lineage evidence retains the hold with an operator-visible fallback; an operator answer remains available. Single-check histories need no job lookup.

After refreshing the thread, the writer rereads both check-runs and commit statuses and reclassifies the latest attempts before reserving or posting. Both thread reads preserve snapshot `standDownLapsed` annotations by comment ID when the body is unchanged, including held and error returns; new or edited comments retain their freshly read state. A failed/pending rerun, missing evidence or read error retains the hold. A newly observed failure vetoes posting even when main-red attribution would otherwise excuse it. The head is verified after the final check read, and a posted answer contains the final snapshot's evidence. Each candidate uses at most two snapshots (each bounded to ten check pages, ten status pages and 20 lineage reads). These sequential remote reads cannot make GitHub's check updates and comment post atomic.

Because answers are newest-wins, any unresolved non-CI question blocks automatic posting, including an older reviewer question. The pending set includes trusted legacy load-flake saved-fix holds that an operator can still answer, even though they are excluded from terminal stand-down listings. Superseded or answered holds are excluded. Every pending record must have a valid identity and timestamp, because the answer releases older records too. Unknown reasons, missing identity, missing checks, pending checks, unbound/different heads and incomplete feeds require an operator answer. Existing same-head red-main lapse annotations are examined before recording the durable answer.

we:scripts/conveyor/stand-down-auto-proceed-io.mjs runs as an injected enrichment in we:scripts/conveyor/reconcile-pass.mjs before planning. It rereads complete comments, fetches exact-head `filter=all` check history, and verifies the head immediately before writing. It processes at most three candidate PRs per tick and ten check pages (1000 runs) per snapshot; oversized threads (2000 comments) or answer bodies (60000 characters) hold with an operator-visible message. Deferred candidates remain eligible next tick. A per-repository cursor beside the fix-loop ledger rotates candidates in PR-number order, wrapping after the highest number. The cursor advances atomically before any candidate IO, including when all selected candidates retain holds or reads fail, and survives process restarts. An absent cursor starts at the lowest number; invalid, unreadable or unwritable cursor state retains all holds and logs the manual operator-answer fallback. Manual operator answers remain the fallback. GitHub calls use the shared throttle and paged comment reader. There is no settings bypass.

A durable exclusive reservation lives beside the existing fix-loop ledger, keyed by repository, PR and stand-down comment ID. It is allocated before the sole write and never automatically removed or retried. Concurrent ticks and ambiguous writes therefore cannot post twice. A crash between reservation and post can leave an unanswered hold: inspect the PR thread and reservation, then use the explicit operator-answer ceremony. No synthetic posting identity is added to the snapshot: only GitHub's returned comment that passes the unchanged strict parser is appended. A later complete thread read provides normal deduplication.

Focused fixtures: we:scripts/conveyor/__tests__/stand-down-auto-proceed.test.mjs.

## No-code-owed stops

The R1021 route permits the fix daemon to answer a single pending, trusted `needs-judgment`
stand-down with `rearm-review --no-code-owed` on its exact live 40-hex head. Its generated third
line must have the full standard reason clause and `. NO-CODE-OWED: ` at its first
`stopped rather than guessing: `, followed by a nonblank reason.
The marker is case-sensitive, belongs at the start of the detail, and cannot carry `findings=`
subjects. The fixer may mark only a finding it tried to reproduce on that head without success,
or a stop where the only remaining red is `merge-gate` waiting for review. The evidence comment
must already be posted and no finding may need a ruling. Doubt means leaving the marker out.

Admission requires `review:changes`, no `review:human`, `red-team:blocked` or `red-team:pending`,
no open operator send-back, and an eligible `rearmWindow` with `capBlocked` false. The operator
alone retains the cap override. Every required check except `merge-gate` must be completed as
SUCCESS or SKIPPED with at least one SUCCESS and at least one remaining required check. The
existing complete, exact-head, app-bound reader and lineage/status checks apply to those checks;
ambiguous `merge-gate` runs are excluded before lineage reads. Red main never excuses a failure.

The answer uses actor `auto-R1021`, channel `auto (R1021)`, disposition `rearm-review`,
`noCodeOwed: true` and the full live head. Its reason and check evidence are fenced as untrusted
data. A prior trusted `auto-R1021` answer naming this head blocks another automatic attempt,
even after a fresh changes verdict. A new head may qualify again.

Under a per-PR file lock, refresh the thread twice and checks twice, then read head, labels and
state together immediately before the reservation and post. The PR must still be OPEN at the
same head with the eligible labels. Missing, malformed, unreadable, timed-out or oversized
evidence retains the hold and logs the operator-answer fallback. The durable reservation,
three-PR tick bound and cursor are shared with R123. The shared `fix.standDownAutoProceed` switch
disables both routes. This route also requires `fix.standDownNoCodeAnswer`, a boolean with
standard default **false**, resolved through the `fix` policy cascade: standard → platform →
`scripts/settings/fix.json` → `WE_FIX_STAND_DOWN_NO_CODE_ANSWER`. Only the exact env value `true`
enables it. Invalid or unreadable switch values keep it off; the cascade logs value and source.
While off, a marked stop consumes no cursor slot, check read, reservation or post. An
ambiguous post consumes its reservation; inspect the thread before any manual retry. Unmarked
questions and all other stop reasons continue to need an explicit operator answer. This route
only returns the PR to independent review; it grants no merge approval.

`fix.standDownNoCodeAnswer` stays false until the authority ruling naming this daemon class is
recorded. Ruling 13 accepts two limits: the daemon does not verify the fixer's evidence comment
(posting it first remains a brief rule), and it does not read the state of `merge-gate`.
The latter must still pass before merge. These limits are accepted because the route only
returns the PR to independent review.

Every completed comment refresh is retained for downstream planning, including when reclassification rejects a new question or changed target, a reservation is refused, or later IO fails. An unreadable refresh retains the last complete thread; an unverified posted answer is never appended.

Reconciliation and the exported `runReconcileFixDispatch` function are read-only for R123 by default. Only a caller passing the literal boolean `allowStandDownAutoProceed: true` may invoke this writer, including its cursor and reservation writes. The mutating fix-dispatch CLI enables it explicitly. The daemon live smoke and targeted orphan redispatch explicitly pass false; dry-run claim planning, standalone reconcile CLI and other planning readers leave it disabled. Stubbing dispatch alone does not authorize R123 writes. The writer remains before main-red enrichment when enabled.

The production daemon resolves `fix.standDownAutoProceed` once per tick and forwards it through
`runTickAllRepos` → `runReconcileFixDispatchAllRepos` → `runReconcileFixDispatch` → `runReconcilePass`.
Its policy cascade is standard **true** (R123) → platform preferences → `scripts/settings/fix.json`
(`fix.standDownAutoProceed`, boolean) → `WE_FIX_STAND_DOWN_AUTO_PROCEED` (`true`/`1`/`on` to enable,
`false`/`0`/`off` to disable). Present malformed switches disable automatic answers; absent switches inherit.
The shared cascade logs the effective value and source. An explicit `allowStandDownAutoProceed` argument
overrides the daemon setting; `false` prevents all R123 cursor, reservation and answer writes.
