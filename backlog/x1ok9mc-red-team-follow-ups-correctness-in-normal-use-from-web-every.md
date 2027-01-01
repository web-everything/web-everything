---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/pagination.json"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8319 (head f793e7bb4)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8319 (reviewed head `f793e7bb45eb4dd953df502b2f80e7007bef3916`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/pagination.json:12` — (failing-input, degraded) Pagination's host-controlled page is incorrectly marked changedByUse
   - Scenario: Render &lt;we-pagination label="Orders" page="2" page-size="20" total="500"&gt; without a page-change handler, then press Next. PG-4 requires only a page-change request; page remains 2 until the host sets it. The newly added changedByUse flags on both the attribute and property incorrectly describe this host-controlled input as changing through reader use. Both flags should be omitted.
   - Class: correctness-in-normal-use (basis: Directly parsed we:custom-elements.json and confirmed both generated page entries contain changedByUse: true. This contradicts the existing normative PG-4 contract in we:src/_includes/block-descriptions/pagination.njk. Browser interaction was not executed.)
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
