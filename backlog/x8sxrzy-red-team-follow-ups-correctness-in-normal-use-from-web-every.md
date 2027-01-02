---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/enqueue-on-event.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8408 (head ebdb8959d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8408 (reviewed head `ebdb8959dcb94b9659594bff63e4c47b8e986ba5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/enqueue-on-event.mjs:375` — (failing-input, degraded) The event runner discards the unanswered status before summarizing it
   - Scenario: A single-PR drain returns valid JSON with merged: [], failed: [], and unanswered: [{num: 42}], then exits 2 as this PR requires. In finish(), exitFailed makes json null before summarizeFastDrain runs, so the new unanswered branch is bypassed. The operator receives 'no JSON result' with outcome=error despite a valid unanswered result. Preserve and report the unanswered status without treating the nonzero exit as success.
   - Class: correctness-in-normal-use (basis: The producer's passExitCode explicitly returns 2 when unanswered is nonempty and nothing landed. The consumer unconditionally discards JSON for that exit at lines 1286–1288. This is a source-traced integration failure; runtime probing was blocked by the checkout's missing markdown-it dependency.)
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
