---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/test-start-setup.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from plateauapp/plateau-app#415 (head 62c9e3974)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#415 (reviewed head `62c9e3974ae79d837ba771e257d5b9d8745f71b0`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/test-start-setup.mjs:14` — (edge-case, degraded) Reader worker threads never install the moved clock.
   - Scenario: Set PLATEAU_TEST_OFFSET=3600000, NODE_OPTIONS=childImport, and call moveClock(3600000), as setup does. Read the same reviews source directly through readSource and through createLane, matching we:package.json as a report. The direct result's evaluatedAt was 18:19:31.306Z; the worker result's was 17:19:31.306Z. NODE_OPTIONS assigned at runtime does not preload new Worker threads, so threaded readers retain real filesystem timestamps while receiving the parent's shifted now. Both paths should use the requested clock; otherwise shifted runs can misclassify recent files and miss boundary failures.
   - Class: live-reproduced (basis: A read-only Node probe reproduced the one-hour discrepancy using the repository's real readSource and createLane implementations. A separate Worker probe confirmed that both Date.now() and statSync().mtimeMs remain unshifted inside the worker.)
   - Also class: coverage-or-style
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
