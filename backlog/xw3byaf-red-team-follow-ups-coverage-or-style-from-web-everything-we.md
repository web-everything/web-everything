---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8335 (head ffd6cd38c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8335 (reviewed head `ffd6cd38c905ac2e86e7a3bf775e887c4f413285`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:95` — (edge-case, degraded) The line-height oracle rejects a correct redraw when the plot height changes
   - Scenario: Run a-line-is-drawn-from-zero with values [100,null,110,105], then set [0,null,110,105]. A renderer using a zero-based linear scale with a 100px plot initially and a 200px plot afterwards satisfies RC-3 in both renders. However, the documented formula divides distances from different-sized plots and returns [0.95,null,1,0.98], failing the expected [0.91,null,1,0.95]. The harness leaves plot height implementation-defined and does not require it to remain unchanged. Normalize the measurements for each render so this correct rendering passes.
   - Class: coverage-or-style (basis: Reproduced the documented arithmetic in Node using the actual published vector. This demonstrates a conformance-oracle defect; no browser implementation was exercised. The model assumes identical normalized geometry across renders and therefore does not test this permitted variation.)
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
