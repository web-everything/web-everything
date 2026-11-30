## Dead red-team run settle

A queued/running red-team status on a head where no review owes a red team is
settled to finished/not-owed only when its writer is proven dead, no review or fix
process for the PR is live, and the status is at least 15 minutes old. Every other
case waits or raises an operator item. This never dispatches or clears a label.

The status snapshot binds exact bytes, SHA-256, identity, payload head and mtime
from one descriptor.
Reads are bounded to the admitted size plus one byte, never above 4 MiB plus one,
even if the file grows after its initial descriptor stat. Short reads continue
within that bound; changed size or metadata still refuses the snapshot.
The sweep probes those bytes and repeats the snapshot,
process, PR head, label and witness reads under its audit lock immediately before
intent. The status writer compares the digest under its own claim. A failed
publication retains the existing unpublished hold and is reported without retry.

A decided unfinished changes review needs a complete bounded scan of the PR's
review records: no later read start on any head, no missing ordering evidence and
no other unfinished review. The scan uses shared review-run discovery, validation
and reading, as the never-reviewed proof does; it does not parse a second format.
Unreadable or capped scans require operator inspection. Raw ps evidence also
holds on orphaned review-loop-cli jobs, missing or ambiguous PR flags, unreadable
output or output above 4 MiB. Process identity never relies on the fixer row's
filtered liveJob field. Foreign owners retain the existing 120-minute stale rule.
An empty, whitespace-only or header-only ps listing proves nothing: at least one
well-formed process row is required. A not-owed witness must use the known jury
verdict vocabulary; an unknown verdict or unfinished confirmation is no proof.
The recovery reader's unfinished-review exception and a pending human confirmation
remain unknown, even when the witness otherwise has the success shape.

The existing restart-red-team system switch and action mode control settlement.
Shadow keys end in :shadow. A live key binds the stranded snapshot digest; an
interrupted intent or error raises red-team-dead-run-interrupted and is never
retried automatically. Sweep, hour and shared per-head budgets all apply,
including a zero per-head allowance; settlement consumes the shared allowance.
For settlement, the per-head allowance counts durable intent/did actions, with a
matching intent/did pair counting once. Shadow would-do records still count toward
sweep/hour limits but cannot consume settlement's per-head allowance, including
when the shipped cap is one and the action changes from shadow to on.
The classifier's evidence checks and operator-only state lanes also apply before
settlement; a null classification retains its wait. A terminal status or an unmet
dead-run condition leaves the normal stall classification visible. An unreadable
status snapshot at assessment marks the whole pass incomplete and plans no action
for any PR. A proven missing status file at assessment is no status: a leftover
pending label falls through to normal classification without blocking other PRs.
Disappearance after assessment still fails closed at execution.
Unreadable evidence at execution marks the whole pass incomplete and
stops later candidates under the same audit lock.
Owed or unknown heads require
red-team-dead-run-owed or red-team-dead-run-unknown operator inspection.

Speculative discards preserve a real loop head unchanged; otherwise they use the
pass rev, then the reservation rev. With no real head they log the refusal and
leave recovery to the sweep. The sibling pending-label settlement is responsible
for subsequent label cleanup. Live prototype receipts remain a separate operator
proof; temporary hermetic replays prove behavior without touching live stores.

Review check: a new read that can set a whole-pass `readFailed`/`incomplete` flag
must have separate named tests for an absent record and an unreadable record.
The missing-status sweep test and soak replay must keep an unrelated PR's operator
record visible; the malformed-status test must still block the whole pass.
Head precedence tests must use different valid pass and reservation revisions.
Resource-bound tests must measure descriptor read ranges or consumed bytes during
growth, and publication-failure tests must exercise the real writer and check the
unpublished hold again after a subsequent sweep.

Mutation pins: the `pr-stall-live-safety.test.mjs` guarantees table removes both
settlement evidence-failure stops together and supplies healthy evidence for the
second candidate. The snapshot growth test measures the initial-size-plus-one
bound, and its mutation proof allocates MAX_BYTES plus one instead. The dead
speculative soak replay uses the shipped per-head cap through shadow, on and a
repeat pass; the discard replay resolves its repo from CONSTELLATION_REPOS.
