---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/live-machine-names.test.mjs", "we:scripts/live-figures-same.test.mjs", "we:src/plateau/about-screen.ts", "we:tools/live-adapters/send.mjs", "we:src/plateau/__tests__/about-screen.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic fake-clock test asserting that newer readings send no names immediately before one ho… (from plateauapp/plateau-app#327 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/live-machine-names.test.mjs:240` — Add a deterministic fake-clock test asserting that newer readings send no names immediately before one hour expires, then verify names can resume after expiry; run it in the existing test gate.
2. `we:scripts/live-figures-same.test.mjs:21` — Add assertions that an unlisted `x-openedBy` matches the mark pattern and that two different openers get different marks. For the whole class, add a table-driven test over every `named(...)` field in we:figures.mjs that asserts two unlisted values give two distinct marks.
3. `we:src/plateau/about-screen.ts:21` — Add a test that, when LIVE_MACHINE_NAMES in wrangler.toml is not empty, requires both the About page and the top line to mention chosen machine names.
4. `we:tools/live-adapters/send.mjs:16` — State what may leave in one place and have the other headers point to it. A check:standards rule could refuse 'never leave' wording in tools/live-adapters headers unless it names the test that defends it.
5. `we:tools/live-adapters/send.mjs:277` — Keep the refusal time in the count file beside the other waits and add a restart case to we:scripts/live-machine-names.test.mjs, or say in the text that a restart ends the wait.
6. `we:scripts/live-machine-names.test.mjs:231` — Add a deterministic fake-clock test asserting that names remain suppressed immediately before one hour and become eligible afterward, including when a newer reading arrives.
7. `we:scripts/live-machine-names.test.mjs:231` — Add a deterministic fake-clock test that supplies newer readings throughout the cooldown, asserts names remain absent immediately before one hour, and verifies eligibility resumes after expiry; include it in the regular test gate.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#327@7e340b79f3b690a94e183d1af083ba14fbbede6b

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
