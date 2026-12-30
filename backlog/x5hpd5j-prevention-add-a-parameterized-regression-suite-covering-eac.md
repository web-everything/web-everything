---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/cut-lists.test.ts", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/private.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/__tests__/private.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a parameterized regression suite covering each changed list at its limit and above it, asserting the… (from plateauapp/plateau-app#398 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/cut-lists.test.ts:24` — Add a parameterized regression suite covering each changed list at its limit and above it, asserting the exact omitted count after filtering; capture this guard as a backlog item.
2. `we:tools/live-adapters/send.mjs:1090` — Add a named case to we:scripts/live-lines-send.test.mjs: withdraw a standing name, let the site refuse, restart with the reader closed, and expect the name to be gone. As a gate, a mutation run over the changed lines of we:tools/live-adapters/send.mjs that fails when an added guard line can be removed with all tests green.
3. `we:tools/live-adapters/private.mjs:26` — Keep the labels in an exported list, build the pattern from it, and let the test go over that list, so that every label is tested as soon as it is added.
4. `we:tools/live-adapters/send.mjs:997` — A test whose mocked toFigures lets a standing record without the mark through, as we:live-session-names-owed.test.mjs already does for slipped texts, expecting that no name is sent. The same mutation run over changed guard lines would catch this class.
5. `we:tools/live-adapters/private.mjs:18` — Put the whsec pattern before the general key pattern. Add a test that takes each key shape with each other shape inside it and expects nothing of either to remain; a head-against-base comparison over a generated set of keys would guard the 'only stricter' claim.
6. `we:tools/live-adapters/private.mjs:26` — Use the same start rule for the code pattern, and add a test that puts each secret shape behind each of a written-out `\n`, `\r` and `\t`.
7. `we:src/plateau/types/cut-lists.test.ts:26` — Add CI-run, table-driven tests named by view and panel for every changed integration, asserting the omitted count above the limit and no notice at the limit.
8. `we:src/plateau/types/cut-lists.test.ts:30` — Add a parameterized integration-test registry covering every changed cut-list caller, asserting the exact omitted count above its cutoff and no notice at the cutoff; require that suite in CI.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#398@fa41f64f0e01c75820aac00292db1ebc0a3e573c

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
