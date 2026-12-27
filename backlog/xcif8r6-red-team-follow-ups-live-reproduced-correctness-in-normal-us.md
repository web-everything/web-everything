---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/deletions.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#374 (head be6a94bc5)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#374 (reviewed head `be6a94bc51d7277e340614cdd06a0d5cec6161e1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/deletions.mjs:72` — (edge-case, degraded) Rule IDs changed by log redaction silently lose their matching names
   - Scenario: [withheld: failed the secret scrub]
   - Class: live-reproduced (basis: A read-only Node probe executed the adapter, model and run/item detail functions using in-memory file reads and production redaction functions. The affected ID emitted zero rule records and no rule sections; a control ID emitted one rule record and both sections.)
   - Also class: correctness-in-normal-use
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
