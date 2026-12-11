---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pr-land.mjs", "we:scripts/__tests__/pr-land.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Build one shared redactor module, also used by gitPushMain and git-transport-branch, with a corpu… (from web-everything/web-everything#7813 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pr-land.mjs:833` — Build one shared redactor module, also used by gitPushMain and git-transport-branch, with a corpus test of secret shapes (Bearer/Basic auth headers, query-string tokens like access_token/token=, scp-style user:pw@, glpat-/other vendor prefixes). Add a check:standards rule that fails when a new emit/stderr sink in scripts/ forwards err.stderr without going through that redactor.
2. `we:scripts/__tests__/pr-land.test.mjs` — Extend the named no-note test with throwing, empty, and malformed probe results, asserting that emitted detail does not contain 'remote ref already at'. Run it as a deterministic regression gate.
3. `we:scripts/__tests__/pr-land.test.mjs` — Extend the named no-note test with throwing, empty, malformed, and duplicate-record probe results, asserting that detail excludes 'remote ref already at'; run it in the normal test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7813@c1d5fa0b0e703531e7105d8361858c847784a3fc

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
