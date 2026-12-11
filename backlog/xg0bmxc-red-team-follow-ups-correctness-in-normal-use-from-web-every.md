---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/standing-ruling-io.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7816 (head 28e5804e2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7816 (reviewed head `28e5804e25d759215ac99ee1b6c6dc1a32a40d73`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/standing-ruling-io.mjs:150` — (edge-case, degraded) Activity pagination uses page numbers on a cursor-paginated endpoint.
   - Scenario: Use a valid 101-entry branch history: the newest 100 pushes occur after the comment, and entry 101 establishes its head before posting. GitHub documents before/after cursors for [repository activity pagination] (https://docs.github.com/en/rest/repos/repos#list-repository-activities), whereas the default reader requests page=2 without a cursor. Against a transport that follows this contract and returns the first page until given a cursor, reconstruction throws 'activity is not newest first'. Supplying the distinct second page succeeds and returns the historical head. Follow the endpoint's pagina
   - Class: correctness-in-normal-use (basis: The official endpoint parameter list provides before/after cursors and no page parameter. An injected cursor-conforming transport reproduced rejection in the production default reader; a control providing distinct pages succeeded. Live GitHub handling of the unsupported page parameter was not observed.)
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
