---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8265 (head 9a6f3c63e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8265 (reviewed head `9a6f3c63e7d04c5d643e5a8f3b84f0a85a2e0e2a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:27` — (failing-input, degraded) Chart link cases reject correct URLs on origins permitted by the harness contract.
   - Scenario: Run record-chart/link/the-name-is-the-link-bars at https://review.example/list, which satisfies the prescribed HTTPS setup. Its links ['/days/mon', '/days/tue', '/days/wed'] correctly resolve on review.example, but linkTargets expects https://app.example/days/mon and corresponding app.example URLs. A conforming implementation therefore fails. Require the fixed app.example origin in the setup or make the expectations depend on the prescribed page origin.
   - Class: correctness-in-normal-use (basis: A read-only Node probe evaluated the actual vector and resolved its input links against https://review.example/list; all three targets differed from expect.linkTargets. The contract requires HTTPS but does not require app.example.)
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
