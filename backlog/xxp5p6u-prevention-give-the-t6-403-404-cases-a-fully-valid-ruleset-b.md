---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/forge-adapter/github/bypass-review.mjs", "we:scripts/lib/forge-adapter/bypass-review.mjs", "we:scripts/operations/forge-bypass-review.mjs", "we:scripts/lib/forge-adapter/github/__tests__/bypass-review.test.mjs", "we:scripts/lib/forge-adapter/__tests__/bypass-review.test.mjs", "we:scripts/operations/__tests__/forge-bypass-review.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Give the T6 403/404 cases a fully valid ruleset body and assert reason exit-nonzero. As a gate, a… (from web-everything/web-everything#7905 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/forge-adapter/github/bypass-review.mjs:18` — Give the T6 403/404 cases a fully valid ruleset body and assert reason `exit-nonzero`. As a gate, add a check that every reason literal in the forge-adapter modules is asserted by exact name in a test.
2. `we:scripts/lib/forge-adapter/bypass-review.mjs:71` — Add one scenario for a discovered source type that differs from the manifest and one for an uncommitted ruleset whose read fails, each asserting `unknown` and the exact reason. The same reason-literal coverage gate would catch the `source-mismatch` case; a changed-line mutation check would catch both.
3. `we:scripts/operations/forge-bypass-review.mjs:28` — Add a runner test whose child echoes its argv and a sentinel variable, a hang case with a pipe-holding grandchild, and a subprocess test of the real entry point with a stub `gh` on PATH and a non-default `--manifest`. As a gate, require every scripts/operations file with a main block to have a test that spawns it.
4. `we:scripts/lib/forge-adapter/github/bypass-review.mjs:18` — Have T6 return a fully valid ruleset body with status 403/404 and assert the reason is exactly `exit-nonzero`. For the class: a mutation gate over forge-adapter modules requiring every fail-closed `return failed(...)` or reason assignment to have a test that reddens when it is removed.
5. `we:scripts/lib/forge-adapter/bypass-review.mjs:53` — Add T5/T13 cases for an unreadable id 99, a discovery source differing from the manifest, and a page of more than 100 items, each asserting the exact reason. For the class: a check that every refusal-reason string literal in a forge-adapter module appears in an assertion in its test file.
6. `we:scripts/operations/forge-bypass-review.mjs:25` — Extend A6 so the fixture child spawns its own bounded keep-alive grandchild, then assert that the grandchild pid is gone after the timeout. For the class: a shared test helper for detached runners that always uses a two-level process tree.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7905@108e40a1c528f5f39b8b9b92ab8dc7a3121213b7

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
