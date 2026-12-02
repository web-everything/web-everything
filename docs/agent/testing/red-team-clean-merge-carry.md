## Red-team carry across a clean main merge

A completed, uncarried, zero-finding red team on P may be carried to H only by the review
daemon. H must have exactly two parents: P first, and an ancestor of main second. Its
remerge-diff must be empty and its contribution patch-id must equal P's. Acceptance must
be a trusted recorded acceptance on exactly P. Acceptance through an envelope never counts.
Unreadable, missing, ambiguous or holding evidence refuses the carry.

One validator, final step: `validateCleanMergeCarry` governs both first publication and
retries. Existing planner gates run first. Only the unprovable-head-move terminal and the
owed-carried-check terminal invoke it. Every other clean-merge outcome becomes a plain
skip, preserving escalation but dropping settlement and dispatch effects.

Ownership comes exclusively from `<sha256(repo#pr@head)>.clean-merge-post.json` in
`redTeamStatusDir`. A malformed or unreadable record still owns the head. A nomination
can introduce a first carry only when H has no result. Existing patch-id carries without
records retain their ordinary path, even with a stale nomination tag.

Both modes require `state: 'OPEN'` and `isDraft: false`, including each fresh execution
re-plan before posting or publishing. Missing or unknown eligibility refuses the carry.
Both modes require readable labels, comments and formal reviews; no holds, later verdict,
blocked label, fix claim, stored seal, pending writer or incomplete result. P's witness
must have no writer, or a finished writer without abandonment. Its evidence and status
must name a finished, completed `ran`/`resumed` result whose comment is posted/deduped.
Scheduled work on P refuses. H must have no stored work or status. A retry additionally
requires its owed marker, readable ownership, current source result, equal patch-ids and
an exact reconstructed envelope and digest. Normalization is `trimEnd()` only; CRLF is
never converted. The fix claim is the last read.

Execution re-plans under one per-head file lock (3 second acquisition, 180 second stale
bound). It requires the same decision, source and digest. It stamps dispatch cooldown,
marks the carried check owed, exclusively creates a `posting` record, then posts the
envelope (60 second bound). Only the exclusive creator posts. Success atomically records
`posted` and its URL; timeout leaves `posting`. No owned head is ever posted again.
A second acquisition re-plans through the retry validator, stamps check cooldown and
publishes the check. Retries use the same sequence. Publisher absence, failure or throw
escalates under `CARRIED_CHECK_ESCALATION`; the marker and record remain.

A validator refusal on an owned head persists a refusal start under the lock. After twice
the retry cooldown, or on an unreadable refusal stamp, it escalates under the single
`CLEAN_MERGE_STUCK` reason. Details belong in context, so restarts share the needs-you
identity. Pre-validator skips do not start this timer. Confirmed publication removes the
marker; a leftover refusal stamp is inert. The publisher's confirmed GitHub check is the
authority, and no record finalization is needed.

Feed `m(i)` requires `cleanMergeCarry === true` and nominates accepted, unclaimed, unheld
heads without results or records when the proof and source result exist. With the setting
off, never-owned heads retain ordinary full-review recovery. Feed `m(iv)` remains active
regardless of the setting and nominates any unfinished owned open head,
including unreadable records, without label/proof/claim requirements. Finished means an
absent marker and a visible carried envelope whose normalized digest matches the record.
Missing or throwing feed readers disable nomination. Queue provenance is unchanged.

Patch-id reads resolve `git rev-parse --show-toplevel` through the bounded reader and
run the shared contribution reader from that root, including changes outside a supplied
subdirectory. An unreadable, missing or ambiguous root refuses the carry.

All proof and patch-id Git reads use a fresh local reader, with no fetch or lazy fetch,
no replace objects, no ambient Git environment/global/system configuration, no textconv
or external diff, and visible submodule differences. Each read has a non-raisable 10
second, 1 MiB bound. Oversized/unreadable evidence requires operator inspection, never a
partial proof. The setting `reviewRedTeamOnSkip.cleanMergeCarry` defaults to true and uses
the standard → platform → tool → environment cascade; `WE_REVIEW_RED_TEAM_CLEAN_MERGE_CARRY`
accepts 0/1. Effective value and source are logged each tick.

Tests use temporary roots and injected external IO, clocks, claims, Git and witnesses.
The setting-off regression checks ordinary recovery and retained ownership. The fresh
eligibility regression changes PR state after nomination, after the comment post, and
before an owned retry; closed, draft and unknown states post/publish nothing further.
Run the scoped suites, related tests and the temporary-cwd pass through heavy admission.
The Orchestrator owns full soak, adoption and qualifying-PR live proof; unit tests alone
do not establish that the live drain has cleared this shape.
