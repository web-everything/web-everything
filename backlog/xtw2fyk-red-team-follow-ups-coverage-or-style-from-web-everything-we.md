---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8335 (head 07180aee2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8335 (reviewed head `07180aee2f911f124784c665b83d276c2f706ce6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:95` — (edge-case, degraded) The line-height check rejects valid changes of scale between drawings.
   - Scenario: Run a-line-is-drawn-from-zero with its supplied values, then its supplied set to zero. On a 100px plot, a chart using zero-based domains [0,220] before and [0,110] afterwards produces heightsBefore [0.95,null,1,0.98], failing the expected [0.91,null,1,0.95] beyond both tolerances. Both drawings use one linear scale starting at zero, as RC-3 requires. The observation should accommodate changes of scale between drawings; unchanged maximum data does not guarantee unchanged pixel scale.
   - Class: coverage-or-style (basis: A read-only Node arithmetic probe reproduced the rejection using the contract's formula and exact vector inputs. This is a conformance-measurement defect; no browser implementation was exercised. It assumes a renderer adjusts its upper domain during the update, which RC-3 does not prohibit.)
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
