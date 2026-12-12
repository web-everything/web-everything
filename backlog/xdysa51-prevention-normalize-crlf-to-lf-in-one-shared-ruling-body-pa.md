---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/operations/__tests__/record-red-team-ruling.test.mjs", "we:scripts/lib/marker-authorship.mjs", "we:scripts/conveyor/__tests__/standing-ruling-mark.test.mjs", "we:scripts/lib/__tests__/marker-authorship.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Normalize CRLF to LF in one shared ruling-body parser used by all standing-ruling verifiers, with… (from web-everything/web-everything#7826 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/standing-ruling-mark.mjs:48` — Normalize CRLF to LF in one shared ruling-body parser used by all standing-ruling verifiers, with a CRLF fixture per verifier; also surface the per-issue refusal reason in the reader log. File as a backlog item.
2. `we:scripts/conveyor/standing-ruling-mark.mjs:40` — Add cases for verify and read with a non-WE repo and a matching record, and for repos [WE, other]; a mutation-testing gate on authority verifiers would catch this class. File as a backlog item.
3. `we:scripts/operations/__tests__/record-red-team-ruling.test.mjs:67` — Add a deterministic regression test that deletes preview from the request and asserts the preview-only refusal; include it in the existing test gate.
4. `we:scripts/operations/__tests__/record-red-team-ruling.test.mjs:88` — Add a lint or check:standards rule that flags `vi.spyOn(ns, name)` + `not.toHaveBeenCalled()` when `name` has no importer outside its defining module among the code under test (a vacuous spy). Alternatively, inject the judge planner as a dependency so the test can observe it. Separately, add a D11 case with `ruling: 'not-real'` and `asJudge: true`.
5. `we:scripts/lib/marker-authorship.mjs:89` — Turn on a jsdoc lint rule (e.g. eslint-plugin-jsdoc `no-multiple-blocks` or an equivalent check:standards rule) that flags two consecutive `/** */` blocks attached to one declaration.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7826@401ed9dc8f8ab017a846c29f0cb030755d8ba588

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
