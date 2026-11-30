---
kind: story
size: 2
status: open
scope: ["we:scripts/privacy-fulltree.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7690 (head f7f23a4e4)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7690 (reviewed head `f7f23a4e4f4f64a391a44249b3776057a3451dab`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/privacy-fulltree.mjs:209` — (edge-case, degraded) Synchronous blob scanning can exhaust the heap before emitting the required inventory
   - Scenario: Supply a blob containing 2,097,152 LF bytes, within the default byte limits. Running the scanner with a 256 MiB Node heap aborted with exit 134 and no inventory JSON; stderr contained an unsanitized native stack with local filesystem paths. The synchronous scan also prevents deadline enforcement: a separate 65,536-LF input with --budget-ms 20 returned after 173 ms. Bound or isolate scanning so resource exhaustion produces a sanitized incomplete inventory instead of terminating the inventory-producing process.
   - Class: live-reproduced (basis: Reproduced on Node v22.1.0 using the exported scanner with in-memory Git process ports serving valid tree records and blob responses. The fatal-abort probe explicitly used --max-old-space-size=256; the GitHub runner's default heap was not tested.)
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
