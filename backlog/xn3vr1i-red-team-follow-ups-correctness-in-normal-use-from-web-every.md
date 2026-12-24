---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/cli-adapter.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7957 (head 464301378)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7957 (reviewed head `464301378c511ae78211660d0acbf3431b62568a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/cli-adapter.mjs:1165` — (edge-case, degraded) Saved seat answers are discarded on automatic retry after a provider wait
   - Scenario: Run a parallel review where required Codex refuses for usage limits while another seat answers. waitForProvider saves that answer in prefilledSeats. Retry on the unchanged head after quota recovery: reviewRunEvidence only marks saved seats resumable when seatTimeouts contains a matching timeout. A usage refusal creates no timeout, so defaultFindResumableRun returns null and the driver starts a fresh panel, paying for answered seats again. Provider waits should resume the saved run and reuse matching answers.
   - Class: correctness-in-normal-use (basis: The ordinary parallel-refusal path saves answers, but the inspected resume predicates require timeout evidence and contain no providerWait alternative. No concurrency assumption is needed. Full driver reproduction was blocked by missing dependencies; this finding is based on the source path.)
   - Claude's re-check: demonstrated break

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
