---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/standing-ruling-io.mjs", "we:scripts/conveyor/__tests__/standing-ruling-head-at-post.test.mjs", "we:scripts/conveyor/__tests__/standing-ruling-io.test.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Prevention — Add a recorded-fixture test that feeds a real issue-timeline payload (with committed/reviewed eve… (from web-everything/web-everything#7816 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/standing-ruling-io.mjs:165` — Add a recorded-fixture test that feeds a real issue-timeline payload (with committed/reviewed events) to readForcePushes. Better, validate created_at only on head_ref_force_pushed events.
2. `we:scripts/conveyor/standing-ruling-io.mjs:184` — Add a doc-conformance test or checklist item that each paginated gh api call names the endpoint's documented pagination parameters. Alternatively, use `gh api --paginate`/Link headers and test against a recorded multi-page fixture.
3. `we:scripts/conveyor/__tests__/standing-ruling-head-at-post.test.mjs:112` — A mutation-testing pass on new io files would show dead or redundant guards. Otherwise assert on the specific `why` message in the test.
4. `we:scripts/conveyor/__tests__/standing-ruling-head-at-post.test.mjs:143` — Make the fail-closed table tests assert which guard fired (e.g. `expect(why).toMatch(/unsupported activity_type/)`), and add a mutation-testing gate (Stryker or a scripted line-deletion probe) over guard lines in conveyor IO seams. Either would catch shadowed negative tests as a class.
5. `we:scripts/conveyor/standing-ruling-io.mjs:144` — Add deterministic transport-contract tests for unsuccessful responses, timeout, and captured-output limits to the automated test gate, and reference their names alongside the guarantee.
6. `we:scripts/conveyor/standing-ruling-io.mjs:144` — Add deterministic transport contract tests for timeout and captured-output limits to the required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7816@28e5804e25d759215ac99ee1b6c6dc1a32a40d73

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
