---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/mq-requeue-timed-out.test.mjs", "we:scripts/operations/mq-requeue-timed-out.mjs"]
dateOpened: "2026-12-09"
tags: []
---

# Prevention — Add a deterministic purity check for the planning module and named refusal tests using effect spi… (from web-everything/web-everything#7807 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/mq-requeue-timed-out.test.mjs` — Add a deterministic purity check for the planning module and named refusal tests using effect spies that assert no writes before rejection.
2. `(no file cited)` — Add a named canonical-audit regression test asserting NOT WEAKENED and no waiver, and require Acceptance entries to reference named tests.
3. `we:scripts/operations/mq-requeue-timed-out.mjs:110` — Add a table-driven test over all gate ids in the requeue test file: for each field the gate reads, deleting it from `read()` must make that gate refuse. Durable form: a check:standards rule that every operation gate has a 'refuses missing <fact>' case.
4. `we:scripts/operations/__tests__/mq-requeue-timed-out.test.mjs:64` — A check:standards rule that resolves every R-id range in a PR's Acceptance block to an existing `it(` title in the named test file.
5. `we:scripts/operations/mq-requeue-timed-out.mjs:152` — Use a single-line terminal helper (collapse \r\n to a space) for refusal and verdict rows, plus a test that a detail containing '\n  ✓' yields exactly one row per gate. Possibly a lint rule that `✓`/`✗` row templates use the single-line helper.
6. `(no file cited)` — Add a deterministic acceptance-to-test check requiring each guarantee to identify a test file, named case, and observable assertion; identify or add the canonical audit assertion.
7. `(no file cited)` — Require acceptance entries to reference named tests or deterministic audit gates, and validate those references automatically.
8. `we:scripts/operations/mq-requeue-timed-out.mjs:23` — Require each deferred behavioral guarantee to name a planned test file, case, and observable assertion before accepting the preparation contract.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7807@81890b050def4b7e65f44200d4debd38b0defb9c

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
