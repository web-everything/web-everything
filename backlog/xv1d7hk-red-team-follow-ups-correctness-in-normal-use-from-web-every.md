---
kind: story
size: 2
status: open
scope: ["we:src/_includes/plug-descriptions/customattribute.njk"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8326 (head de6a9a257)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8326 (reviewed head `de6a9a2578679d4c00f059a2112aa06981c193e3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/plug-descriptions/customattribute.njk:141` — (failing-input, degraded) The counter example leaks its click handler when its attribute is removed.
   - Scenario: Connect the example button, then remove my-counter. With ownerElement following the detached attribute and becoming null, as BH-3 permits, disconnectedCallback throws while accessing removeEventListener. The handler remains installed; clicking the button then throws while setting textContent. Cache the element while connected so removal can detach the handler successfully.
   - Class: correctness-in-normal-use (basis: Executed the added script unchanged in a Node VM with a minimal base exposing attribute.ownerElement. Simulating attribute detachment produced both TypeErrors and left one registered listener. This demonstrates failure under the documented contract; the production runtime was not exercised.)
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
