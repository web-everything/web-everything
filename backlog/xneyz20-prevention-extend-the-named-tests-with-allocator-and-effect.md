---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/card-queue-check.test.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/card-queue-check.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Extend the named tests with allocator and effect spies plus an unchanged-directory assertion, and… (from web-everything/web-everything#8367 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/card-queue-check.test.mjs:66` — Extend the named tests with allocator and effect spies plus an unchanged-directory assertion, and run them as deterministic CI checks.
2. `we:scripts/operations/land-prevention-card.mjs:608` — Add a deterministic test that seeds the filing marker, triggers card-text refusal, asserts its removal, and verifies a corrected retry remains eligible.
3. `we:scripts/lib/card-queue-check.mjs:92` — In the existing decision-page test, assert that finding.reason does not contain the card's own words (for example 'half bold title'). More generally, run one shared no-quote assertion over every rule that cardQueueFinding can return.
4. `we:scripts/lib/card-queue-check.mjs:89` — Add a named test that makes the renderer throw, through an injected renderer or a card that breaks it, and expects rule 'decision-page'. A review lens that asks for one test per catch branch in a check would cover the class.
5. `we:scripts/operations/land-prevention-card.mjs:608` — Add a `card-text` kind to FAILURE_KINDS and ask a person on this step. Add a test that runs runLandPreventionCardCli with a refused digest and --retract-* flags, and asserts one retraction that names the step and holds no value.
6. `we:scripts/lib/card-queue-check.mjs:82` — Map the `unbounded-continuation-` prefix to fixed words and make the fallback generic, without the rule name. Add a test with such a field that asserts the field name is absent from the reason.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8367@a3e8ce9ea986d72a2031b78b178dc94b0d994f32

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
