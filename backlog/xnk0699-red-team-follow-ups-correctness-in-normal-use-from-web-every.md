---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/enqueue-on-event.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7871 (head d7e64a316)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7871 (reviewed head `d7e64a31629fbea4dda9f142f3b95ed7c7ed93ca`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/enqueue-on-event.mjs:772` — (edge-case, degraded) Node errors with bracketed error codes still lose their class behind preamble
   - Scenario: Call firstStderrErrorLine with a Node warning, a policy preamble, and 'merge-ai-prs ✗ TypeError [ERR_INVALID_ARG_TYPE]: invalid argument'. The new matcher requires a colon immediately after TypeError, so selection falls back to '[unclassified stderr; see local log]'. It should return '[TypeError; text withheld]'. This is Node's native stack format for errors such as readFileSync(null).
   - Class: correctness-in-normal-use (basis: A Node v22.1.0 probe generated the native ERR_INVALID_ARG_TYPE stack and confirmed the exact added regex rejects it while accepting an ordinary TypeError. The helper's fallback logic then discards the class behind preamble. Full-module execution was unavailable because markdown-it is absent.)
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
