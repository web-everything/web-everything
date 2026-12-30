---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/pagination.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8207 (head 52a5e1959)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8207 (reviewed head `52a5e19592f8693795ffce8e3197dc9b92dda840`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/pagination.fixture.ts:229` — (failing-input, degraded) Pagination’s reference URL builder corrupts valid query strings.
   - Scenario: Render page 3 with param="page" at /orders?tag=a?b&page=3, then press Next. The model produces /orders?page=4&tag=a, losing part of the tag value; PG-5 requires preserving tag=a?b. At /orders?%70age=3&tag=a, it instead retains the old encoded page parameter and appends page=4, producing decoded page values ["3","4"] rather than replacing the existing parameter.
   - Class: coverage-or-style (basis: Reproduced both outputs by executing the added URL helper directly in Node and comparing decoded parameters with URLSearchParams. This affects the conformance reference model and exposes missing URL cases; no production component failure is claimed.)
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
