---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/contexts.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8307 (head fba7dd196)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8307 (reviewed head `fba7dd1965bb590a5b6eca5b8a90a797df438c9e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/contexts.fixture.ts:415` — (failing-input, degraded) The reference model breaks batching across consecutive no-wait steps.
   - Scenario: Render marked text reading note.text with value Old. Assign One with until: nothing, then assign Two with until: wait. CX-3 requires one text write because nothing yielded between assignments. The fixture redraws after each step, producing two writes. Executing its assignment and text-writing bodies in memory reproduced this result. Existing vectors batch assignments inside one step and miss this sequence.
   - Class: coverage-or-style (basis: The defect affects the new test model and its batching coverage; no production runtime failure was demonstrated.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/contexts.fixture.ts:341` — (edge-case, degraded) Script subscriptions truncate nested paths after the first member.
   - Scenario: Subscribe from a box to note.who.name, then assign context note the value {"who":{"name":"New"}}. The callback should receive New. The fixture reads only path segment who and delivers {"name":"New"}. Executing the fixture's callback body in memory reproduced that object result. The corpus tests deeper paths for text but does not exercise a nested subscription.
   - Class: coverage-or-style (basis: This is a concrete error in the test-only reference model and an uncovered input shape, rather than evidence of a deployed runtime defect.)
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
