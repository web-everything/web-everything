---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/send.mjs", "we:scripts/live-sender-once.test.mjs", "we:scripts/live-titles-clear.test.mjs", "we:tools/live-adapters/titles.mjs", "we:tools/live-adapters/adapters/plan.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/__tests__/titles.test.mjs", "we:tools/live-adapters/adapters/__tests__/plan.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic interleaving test that releases the existing lock between acquisition attempts and as… (from plateauapp/plateau-app#358 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/send.mjs:250` — Add a deterministic interleaving test that releases the existing lock between acquisition attempts and asserts that holdAlone returns an owned lock without waiting or returning null.
2. `we:scripts/live-sender-once.test.mjs:3` — Add a deterministic source gate requiring tests that spawn persistent Node processes to import end-with-the-run directly or through an approved harness.
3. `we:scripts/live-titles-clear.test.mjs` — Instrument filesystem reads in the named tests and enforce byte budgets, including oversized ordinary files and exhaustion of the aggregate design-reading allowance, in the required test gate.
4. `we:tools/live-adapters/titles.mjs:38` — Add a two-way table test to we:scripts/live-titles-clear.test.mjs: every spelling of a name (joined, spaced, hyphen, underscore, letter/digit boundary) as the configured name against every spelling in the title. Then compare both sides with separators removed, at word boundaries.
5. `we:tools/live-adapters/send.mjs:800` — Add a test to we:scripts/live-sender-once.test.mjs that starts startSender with an `own` that turns false and asserts that no further request goes out and the count file is unchanged.
6. `we:tools/live-adapters/send.mjs:826` — In we:scripts/live-owed-first.test.mjs, record `init.timeout` for each request and assert 15,000 for the owed one and 30,000 for the others.
7. `we:tools/live-adapters/adapters/plan.mjs:501` — Add a row to 'an entry that is cut before it is checked clears nothing' with an entry that hiding shortens below 2,000 characters. Assert the refusal in `take`, and no flag in the reading when a list entry with the matching fingerprint exists.
8. `we:scripts/live-titles-clear.test.mjs` — Add a deterministic test that instruments filesystem reads and asserts byte totals and requested ranges against the documented limits; this guard remains to be filed.
9. `we:tools/live-adapters/send.mjs` — Add a deterministic regression test that releases the competing lock between the first and second acquisition attempts and asserts that ownership is returned.
10. `we:scripts/live-titles-clear.test.mjs` — Instrument filesystem reads in deterministic tests and assert cumulative bytes and requested ranges against the documented limits, including any permitted overflow probe.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#358@9ca658ae3c552f4d9bc2c015e2c8231f8d626e00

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
