---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/router-example.spec.ts", "we:tests/interaction/fixtures/router-tab.ts", "we:tests/interaction/fixtures/__tests__/router-tab.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add the proposed named test to the automated suite using disjoint explicit and default roots, wit… (from web-everything/web-everything#8285 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/interaction/router-example.spec.ts:271` — Add the proposed named test to the automated suite using disjoint explicit and default roots, with assertions for both allowed and excluded files.
2. `we:tests/interaction/fixtures/router-tab.ts:57` — Add deterministic reader tests with controlled filesystem operations that assert the nonblocking open, identity rejection, and descriptor used for reading; run them as an automated gate.
3. `we:tests/interaction/fixtures/router-tab.ts:54` — Move the read into a small exported function that takes the folders and a hook between check and open. Add named cases: a path swapped for a link in between, a path swapped for another file, and a FIFO named we:pipe.mjs that returns undefined without blocking. As a wider gate, a mutation run over guard functions in tests/interaction/fixtures that fails on a surviving condition.
4. `we:tests/interaction/router-example.spec.ts:270` — Add one assertion: a tab prepared with the adapter's own needed folders but without project/neighbour gets 404 for a file there that the default tab gets with 200. As a review rule for defaults: a test of an explicit value must use one that does not contain the default.
5. `we:tests/interaction/router-example.spec.ts:268` — Add a deterministic regression test with an explicit folder list that excludes the default project, asserting both inclusion and exclusion.
6. `we:tests/interaction/fixtures/router-tab.ts:56` — Add a deterministic filesystem-boundary test asserting the open flags and that validation and reading use the same descriptor.
7. `we:tests/interaction/router-example.spec.ts:271` — Add a deterministic regression test using an explicit folder set that excludes the default project and asserting both allowed and denied responses.
8. `we:tests/interaction/fixtures/router-tab.ts` — Add deterministic filesystem-operation tests that exercise substitution and pipe handling, asserting refusal, bounded completion, and reading only through the checked descriptor.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8285@01c933f51f45844cfc81f3e67ae0b0804fc04f62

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
