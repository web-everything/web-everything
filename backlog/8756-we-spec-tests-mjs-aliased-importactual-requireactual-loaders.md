---
bornAs: x3ptdd1
kind: story
size: 2
status: open
scope: ["we:scripts/ci/spec-tests.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# we:spec-tests.mjs Aliased importActual/requireActual loaders can silently exclude tests with unknown depende (+3 more) (web-everything#7915)

1. `we:scripts/ci/spec-tests.mjs` — Aliased importActual/requireActual loaders can silently exclude tests with unknown dependencies.
2. `we:scripts/ci/spec-tests.mjs:83` — The dependency walker skips TypeScript import-equals declarations in transitive helpers.
3. `we:scripts/ci/spec-tests.mjs:93` — Bound require calls can silently exclude tests that transitively read spec data.
4. `we:scripts/ci/spec-tests.mjs:95` — Loader member calls can silently hide computed dependencies from the spec picker.

Operator card follow-up for web-everything/web-everything#7915 (head d646d7da01fe5915b7fd2fb8ed8f7797ff2f8f12).

Not worse than main (R903): Merge groups stay full; S5 may not be built or switched on while the picker can miss a guard test. On d646d7da nothing calls the picker and main has none, so no test is skipped today; the picker leaves out indirect reads of spec data on purpose.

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
