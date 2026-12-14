---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/run.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add an assertion that passes a mkdtemp(tmpdir-prefix-) directory as comparisonBase and expects a… (from web-everything/web-everything#7852 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/run.test.mjs:194` — Add an assertion that passes a `mkdtemp(<tmpdir>-prefix-)` directory as `comparisonBase` and expects a throw. For the class, file a backlog item for a scoped mutation-testing gate over containment guards.
2. `we:scripts/operations/__tests__/run.test.mjs:197` — Add a case with `tmpRoot` A and a fixture in an `A-prefix-` sibling that expects a throw. The same scoped mutation-testing backlog item covers the class.
3. `we:scripts/operations/__tests__/run.test.mjs:357` — Add back a default-options refusal, e.g. `expect(() => fixtureSnapshot({ tmp: <dir outside os.tmpdir()> })).toThrow()` with no options argument, using a directory that is guaranteed to be outside tmpdir rather than REPO. Longer term, add a check:standards rule or review lens that flags a PR deleting an `expect(...).toThrow()` assertion unless a replacement test exercises the same call shape, including default arguments.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7852@48fa15ed0acfcf2440cfaaef0c06ae67b8c5eea7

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
