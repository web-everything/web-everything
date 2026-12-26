---
kind: story
size: 2
status: open
scope: ["we:tests/interaction/fixtures/change-in-place.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8105 (head fe94461cf)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8105 (reviewed head `fe94461cf83bef5de949d3fd5f53c83074952c8d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tests/interaction/fixtures/change-in-place.mjs:53` — (edge-case, degraded) Nested routers blur focus that has already moved outside the hidden content
   - Scenario: Focus an input inside nested routers, with both routers registered. Have the input's blur handler focus a persistent call-control button outside the account parts, then change accounts. The eager filter includes both routers. The outer router blurs the input; the inner router then reads the newly focused call-control button from document.activeElement and blurs it too. The call-control button should retain focus because it is outside the content being hidden. Recheck focus containment before each blur.
   - Class: correctness-in-normal-use (basis: A read-only Node probe executed the actual fixture with in-memory DOM/navigation stubs and observed old-field blur followed by call-control blur. The failure follows synchronous focus transfer between iterations, without a concurrency assumption. Browser verification was unavailable because Playwright is absent.)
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
