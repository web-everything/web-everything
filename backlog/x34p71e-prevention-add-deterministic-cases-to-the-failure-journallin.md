---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lib/__tests__/lane-salvage-failure.test.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic cases to the failure-journalling test that change only litter or nested-reposit… (from web-everything/web-everything#7995 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/lane-salvage.mjs:777` — Add deterministic cases to the failure-journalling test that change only litter or nested-repository bytes and assert a second event, followed by no additional event for unchanged content.
2. `we:scripts/lib/lane-salvage.mjs:558` — Add a deterministic test using artifacts larger than one read block, asserting bounded read lengths, complete byte coverage, and correct hashes; reject whole-file reads of those artifacts.
3. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs:248` — Extend the failure test to assert that earlier salvage refs and refs successfully written before the injected failure remain present with their original target commits.
4. `we:scripts/lib/lane-salvage.mjs:794` — In 'a failing second run removes only its own folder', assert that refs() still contains every one of first.refs. For the whole class, file a gate that runs a small planted-error set on destructive cleanup helpers and requires a named failing test for each.
5. `we:scripts/lib/lane-salvage.mjs:593` — Name the fixture file lane-5.bundle in that test, a change I ran and confirmed. For the whole class, the same planted-error gate on destructive cleanup helpers would catch a guard whose removal leaves its named test green.
6. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs` — Add a deterministic test that injects failure after ref creation and asserts that every pre-cleanup ref retains its original object ID.
7. `we:scripts/lib/lane-salvage.mjs` — Extend the named journalling test with litter and nested-repository edits between identical injected copy failures, asserting that each changed payload produces another event.
8. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs` — Add a named test 'failed saves preserve existing and newly written salvage refs' that captures ref names and targets before an injected post-ref failure and asserts their preservation afterward.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7995@7e4a7b2d261589c88f6250bd397a17b0e34cb3bf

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
