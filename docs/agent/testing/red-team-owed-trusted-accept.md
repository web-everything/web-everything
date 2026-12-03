## Red-team owed after a trusted accept

A red-team pass is owed on head H when the stored review for H has verdict `changes` and the PR thread holds a trusted accept for H, proven from fresh reads by `trustedAcceptOwesRedTeam`. Anything unreadable means not owed by this rule, and the existing hold stands. The rule never clears, settles or removes a label. It only turns "skip, keep holding" into "run a red-team pass".

**Trusted accept, exactly.** `trustedAcceptOwesRedTeam({ loopPayload, comments, reviews, labels, head })` returns `true` only when every check below passes. Any throw returns `false`.
1. `isRealHead(head)` (red-team-skip-outcome.mjs:22: a 40-hex string).
2. `loopPayload.verdict.verdict === VERDICTS.CHANGES`, exactly. Any other verdict, or a missing or non-object verdict, is `false`. Other verdicts keep their current paths: ACCEPT, NEEDS_HUMAN with the R895 operator ceremony, and PREVENTION_OUTSTANDING through `judgeAccepted` at :700.
3. `loopPayload.carriedFrom == null` and `loopPayload.findings.read.netBasis.rev === head`. The stored review ran on exactly this head and is not a carry.
4. `provenAcceptance({ comments, reviews, labels, head }, { ignorePreAcceptComments: true }) !== null`. Only the trusted-accept proof opts into this filter. That function requires all of these:
   - `comments` is an array and every body is a string;
   - `reviews` is an array, so the formal reviews were readable;
   - the accept time is finite. Only COMMENTED reviews with a finite `submitted_at` / `submittedAt` strictly before that time are excluded. `laterReviewHold` checks the remaining reviews with **no accept time**: any CHANGES_REQUESTED (even superseded by APPROVED or DISMISSED), unknown or empty state, or COMMENTED at/after the accept or without a readable time refuses. Clear, settlement and their re-checks retain the unfiltered, unscoped hold check;
   - `labels` is an array. Each entry is a string or an object with a `name`, and every resolved name is a non-empty string (on-skip :298-299). The names include `review:accepted`;
   - `latestAcceptRecord(comments, reviews)` (accept-carry-forward.mjs:525) has `sha === head`, `laterVerdict === false` and `laterBodyDerivedHold === false`. Its author must pass `isTrustedMarkerAuthor`: the automation or operator logins (marker-authorship.mjs:144). Any comment after it that is not a recognised machine shape counts as a later verdict, whoever wrote it;
   - the accept body starts with `✅` and is not itself a later-verdict body;
   - no later-verdict body (`isLaterVerdictBody`: changes requested, re-arm, stand-down, CI-heal escalation, review paused, drain park) comes after the accept, by list position or by `createdAt`.
5. `publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending: true }) === null` (:313), where `acceptance` is the record from check 4. This refuses any `review:*` label other than `review:accepted`, any `review-status:*` label, `red-team:blocked` and other red-team status labels except `red-team:clear`, and stranded re-stamp records. `red-team:pending` is allowed.

The planner may dispatch only with no status writer (except a stale not-owed status under either rule below), recorded seat, completion or in-flight pass. The job independently re-proves the accept using its injected executor for the head, labels, complete comments and complete formal reviews. Every read sets `throttle.noMemo: true`. Missing readers, read failures and head moves preserve the refusal.

Only that job sets the in-memory `loopPayload.trustedAcceptHead`. The shared owed policy accepts it only on an uncarried `changes` review whose pinned head equals the lowercase 40-hex flag. The stored review is never rewritten; the flag travels in the queued and finished red-team status payload and across the runner's JSON boundary.

For the first pass, admission checks `noRedTeamStateRefusal` before recovery and repeats it under the status writer's `.retry-claim` lock through `recordRedTeamStatus`'s `admissionGuard`. The guard re-reads writer bytes, seats, the newest review and both retry/redispatch markers. Any writer (except a stale not-owed status under either rule below), seat, marker, unreadable witness or changed evidence hash refuses before a status, publication hold or retry marker is written; a status carrying `trustedAcceptHead` is never stale. The writer hash check runs first. A failed admission releases the claim and leaves evidence unchanged.

When this job is the sole live owner of one `review-status:reviewing` label, it may prove the accept excluding exactly that one label, including when no status exists. The candidate must still pass `noRedTeamStateRefusal`. The queued write carries transient `ownLabelProof: true`; the writer destructures it so it is never persisted. Inside the admission claim it reads fresh ownership, head, labels, complete comments and formal reviews and re-proves the same accept time. Lost ownership or a new hold refuses before replacing evidence. All other labels retain their existing holds.

A finished flagged pass with one failed seat may take the existing single retry. Recovery binds its saved flag to the identical newest review (excluding only the flag), the same head, no carry, no completed seat, and unspent retry/redispatch markers. Both current `failed` and legacy `ran` failure results qualify. The job re-proves live acceptance before admission; a later hold or unreadable acceptance evidence refuses. Admission repeats the failed-seat and review binding under the status claim before spending the durable retry. The original stored review stays unchanged; a second failed attempt cannot retry again.

The planner, job, policy, status claim and runner regressions live in `review-red-team-on-skip.test.mjs`, `review-job-red-team-only.test.mjs`, `review-recovery-witness.test.mjs` and `drain-red-team-evidence.test.mjs`. They cover machine notices after acceptance, later holds, spoofed accepts, complete unmemoized reads, admission races and unchanged historical dispositions. Fixtures use temporary stores and injected external IO. Dead flagged queued/running passes remain held because their newest stored review is unflagged; recovery of such a run is outside this rule.

### A not-owed status written before the accept (stale pre-accept status)

`staleNotOwedWitness` treats one finished, unspent `not-owed` writer as absent for a fresh trusted-accept dispatch only. This original branch requires `statusAt < acceptedAt <= now`, with all three values finite. Equal/later times require the separate same-run proof below; missing, malformed or unreadable times refuse. The stored review must still be uncarried `changes` on the live head, with a proven trusted accept on that head and no in-flight pass, recorded seat or completion. The exception never clears, settles or removes a label.

The required witness fields are a matching real `head`, an object `rawWriter.parsed`, an empty `seats` array, and explicit `markers.retry === false` and `markers.redispatch === null`. The parsed status must have that same `head`, `status === 'finished'`, and a result normalizing to `not-owed` (either the string or an object with `status: 'not-owed'`). Optional fields can only restrict admission: `ok === false`, a posted result comment, truthy `status.result.deferredByGuard` or `status.result.deferredByCap`, a present nonzero `retryCount`, or `staleAbandoned` refuses. Missing fields needed to prove absence, malformed witnesses and throwing reads refuse. `retryCount` may be absent or zero; `loopPayload.trustedAcceptHead` may be absent or null. Any non-null value of that flag excludes the status, including a malformed value.

The raw writer bytes and hash remain intact for compare-and-swap. Admission re-reads the witness and live acceptance inside the status claim immediately before replacing the writer; changed bytes, evidence hash, time witness, head or acceptance refuse. A guard, cap or disabled-pass deferral, or queued readback failure, restores the prior unflagged writer and its original file time. Restoring the time witness preserves a later legitimate redispatch after that refunded admission.

S1 bounded repetition only by the process-local cooldown: expiry, a daemon restart or a backward clock rewrite could admit another pass while the file still qualified. STALE-NOTOWED-2 gives at most one dispatch per head for completed, non-refunded admissions while their flagged status remains present. The real job writer persists `loopPayload.trustedAcceptHead` in queued and terminal `ran`, `failed` and `not-owed` statuses, so its own finished status can never be stale pre-accept, whatever its file time. This is not a permanent spent marker: deferrals restore the old evidence, and later writers replace `loopPayload`. The existing bounded failed-pass retry and result-resume paths remain separate and unchanged.

Regressions in `review-red-team-on-skip.test.mjs` exercise the production writer and recovery reader in a temporary status store, clock rewind, cooldown expiry and restart. The `red-team-stale-notowed-blocks-accept` soak replay preserves the original #7526 unflagged admission and rejects repetition from a flagged status. Live verification still requires three successful planner evaluations after cooldown expiry on an unchanged real head with the persisted flag present at both ends; fixture evaluations cannot establish that deployed observation.

Rollback: revert the predicate, tests, soak descriptor and this documentation. There is no persisted state migration or marker to remove.

### A same-run not-owed status written at or after the accept

A full round-budget review can apply an accept while its stored verdict remains `changes`, then discard its speculative red team and write `finished / not-owed` after its own accept. With `statusAt >= acceptedAt`, the common witness restrictions above still apply, including `loopPayload.trustedAcceptHead == null`. This branch additionally requires an injected recovery probe and all of the following:

- The writer's string `loopPayload.runId` equals the newest raw review run's `id` on this head, and that run's verdict is `changes`.
- Exactly one effect in the run's effects (array or object values) is `review.label-swap` to `accepted` for this head, with `status: applied` and `result.ok === true`. Its key appears in the writer's `loopPayload.applied` array.
- Writer host and PID namespace equal the probe's values using exact equality. JavaScript/JSON `null` matches `null`; the string `"null"` does not. The PID is a positive integer. `isAlive(pid) === false` proves death; `=== true` proves reuse only with two non-empty birth-time strings that differ. Unknown/throwing probes, an empty birth time, another host or namespace, or no probe refuse. Inspect the held writer/run evidence before retrying.

The planner, job's initial proof, recovery planner and locked admission all use that same probe. Admission re-reads the newest run, writer, liveness and live acceptance inside the claim, before writing. A newer run, returning writer or changed hold refuses with the original bytes and mtime intact. The pass's own flagged status remains excluded at all times, including equality and after cooldown expiry.

The accept comment has no run id. The effect proves that this writer's newest run applied an accept on H, not that it wrote the particular latest trusted accept comment. Several trusted accepts on H deliberately still dispatch using the latest accept time; a status between the accepts uses the unchanged older-status branch. This is a dispatch-only provenance limitation; binding the comment to its run is a held follow-up. The `red-team-same-run-notowed-after-accept` replay pins the #7771 shape and rejects flagged repetition. Deployment proof remains the Orchestrator's audited prototype load and daemon-dispatched live pass; a fixture cannot establish it.

### Why a pending PR is not owed (RT-NOT-OWED-1)

At the planner's `notOwed()` exit only, a kept `red-team:pending` with `acceptedReview === false` gains `reasonCode` and optional `reasonEvidence`. The pure `redTeamNotOwedCause({ loopPayload, comments, reviews, labels, head, noRedTeamState })` returns `{ code, evidence? }` for the first failed condition in this fixed order:

| Code | Condition / evidence |
| --- | --- |
| `no-stored-review` | Null/undefined payload or null/undefined/missing verdict. |
| `stored-verdict-not-changes` | Stored verdict is not `changes`; evidence is its string value. |
| `stored-carried` | `carriedFrom` is present. |
| `stored-basis-missing` | Basis revision is absent, empty or not a string. |
| `stored-basis-other-head` | Basis revision differs from the live head. |
| `accept-label-missing` | `review:accepted` is absent. |
| `accept-not-proven` | Evidence, in priority order: `reviews-unreadable`, `formal-review-hold`, `no-accept-record-on-head`, `later-verdict-or-hold`. |
| `clear-guard` | The existing policy-clear guard refuses; evidence is its text. |
| `red-team-state-present` | `noRedTeamState` is false. |
| `unknown` | Every condition passes despite reaching not-owed. |

`formal-review-hold` uses the trusted-accept proof's pre-accept COMMENTED filter when a finite trusted accept record exists on this head; without one it keeps the unscoped check. This diagnostic changes text only.

The closed list is exported from `red-team-skip-outcome.mjs`. A malformed payload/verdict (including arrays), invalid head, unreadable comments/labels, invalid comment body or label name, or any throwing read returns `null`, preserving the original row. Unreadable formal reviews are the named acceptance failure above. Non-string basis revisions count as missing and are never stringified. Evidence replaces control/format characters with spaces, collapses whitespace, trims and truncates to 120 characters at creation; absent evidence is omitted, never null or empty.

`why`, `settle`, `escalate` and `escalationContext` retain their existing values. Full-review decisions, guarded/in-flight skips, rows with accepted review provenance and rows without pending retain their original shape. This rule changes no owed proof, dispatch, policy clear, settlement or label write. The pending label remains a hold for an existing settlement path or operator action.

Escalation passes the valid code as `redTeam.cause`, keeping `redTeam.reason` unchanged. Notification identity is SHA-256 of `[repo, pr, head, embeddedReason, cause]` when cause is valid; without it the legacy identity and item are unchanged. Pending/published JSON carries optional `cause`, and the title is `cause=<code>`. Persistent `skip-published` receipts dedupe across passes and restarts. A changed code or head creates a new item. Publication failure retains the pending record for the existing bounded flush. Legacy records remain valid; unknown persisted causes and mismatched recomputed keys are quarantined as `.bad` for operator inspection. A daemon process logs the contextual `cause=<code>` note once per repo, PR, head and code, while invoking idempotent escalation every pass.

The queue keeps block code `planner-skip`. Every non-capacity skip increments `attempts` before any cause handling, and the configured `maxAttempts` hold/requeue rotation applies to every row, diagnosed or not, with or without other queued entries. A recognized cause (the closed list, `unknown` included) only annotates: the block evidence is exactly `<why> [cause=<code>; <evidence>]` or `<why> [cause=<code>]`, bounded to 500 characters, and the `requeue` note gains ` [cause=<code>]`. A block and its note are rewritten only when the code or evidence changes. Rows without a recognized cause behave exactly as before. Restart keeps the attempt count through the queue file.

Rollback first stops emitting causes while retaining cause-aware key validation and flushing. Revert the key handling only after no cause-bearing pending records remain; an immediate full revert would quarantine outstanding notifications. The live acceptance proof requires the deployed daemon: observe six admitted probes on an unchanged real PR head, record the actual stored verdict and `findings.read.netBasis`, one cause note/item, no repeated unchanged block notes, continued attempt counting and rotation, and unchanged labels. Fixture tests cannot establish that live diagnosis.
