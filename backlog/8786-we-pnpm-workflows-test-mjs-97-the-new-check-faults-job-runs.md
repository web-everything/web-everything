---
bornAs: x1e5a62
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/pnpm-workflows.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# we:pnpm-workflows.test.mjs:97 The new check faults / <job> runs no code of a page , which is there to hold that every jo (web-everything#8288)

1. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:97` — The new check `faults` / `<job> runs no code of a page`, which is there to hold that every job that packs, publishes or deploys runs only the listed scripts, no install scripts and no cache, passes many ordinary lines that break that rule.

Operator card follow-up for web-everything/web-everything#8288 (head 2132ad208c5348167d242f8a3601284d8bd89c46).

Not worse than main (R903): The test is new with this request: the main branch has no check of the commands in these jobs, and the workflows on both sides hold none of the named lines.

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
