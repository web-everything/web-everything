---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic regression test using genuinely invalid YAML and assert that the resulting me… (from web-everything/web-everything#7993 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:49` — Add a deterministic regression test using genuinely invalid YAML and assert that the resulting message names the workflow and excludes fixture source text.
2. `we:scripts/__tests__/deploy-security.test.mjs:48` — Wrap `yaml.load` in a try/catch that rethrows through `need` with a fixed text such as `is not readable YAML`. Add two table rows, an exact duplicate key and an unclosed quote, to both the `names the file` and the `puts nothing from the file` cases.
3. `we:scripts/__tests__/deploy-security.test.mjs:47` — Add one named case for `{}` as a job and as a step that pins the intended result, either accepted or refused, so the description and the test table use the same terms.
4. `we:scripts/__tests__/deploy-security.test.mjs:49` — Add a deterministic regression test using genuinely invalid YAML that asserts the supplied filename appears and source keys and values do not appear in the error.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7993@480945399e2865fe20c42497e31f3ea9fe237e1e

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
