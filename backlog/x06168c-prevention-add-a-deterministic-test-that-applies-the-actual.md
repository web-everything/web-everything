---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/stuck-pr-watch.test.mjs", "we:scripts/conveyor/stand-down.mjs", "we:scripts/lib/marker-authorship.mjs", "we:scripts/conveyor/stuck-pr-inspect-dispatch.mjs", "we:scripts/operations/fix-run.mjs", "we:scripts/conveyor/stuck-pr-watch.mjs", "we:scripts/conveyor/__tests__/stand-down.test.mjs", "we:scripts/lib/__tests__/marker-authorship.test.mjs", "we:scripts/conveyor/__tests__/stuck-pr-inspect-dispatch.test.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic test that applies the actual timeline projection to a REST fixture and assert… (from web-everything/web-everything#8162 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/stuck-pr-watch.test.mjs:86` — Add a deterministic test that applies the actual timeline projection to a REST fixture and asserts that the account ID survives and its comment body remains available.
2. `we:scripts/conveyor/stand-down.mjs:653` — Add a `check:standards` rule that refuses `AUTOMATION_LOGINS.includes(` or `OPERATOR_LOGINS.includes(` on a comment's author login, and refuses calling the authorship predicates with a rebuilt login-only object, outside we:scripts/lib/marker-authorship.mjs and with a short allowlist. File it as a backlog item together with moving these four readers.
3. `we:scripts/lib/marker-authorship.mjs:145` — Add a case to we:our-account.test.mjs that sets `WE_AUTOMATION_LOGINS=web-everything[bot]`, imports the module fresh, and expects `plateau-worker[bot]` with its real number to be refused. Longer term, a mutation check on the changed lines of trust modules would catch this class. File both.
4. `we:scripts/conveyor/stuck-pr-inspect-dispatch.mjs:177` — Build the script deny entries from one list of script names in both forms, relative and `node "<root>/…"` or `node <root>/…`. Add a test that takes each denied script, writes it in the form the brief uses, and asserts that a rule matches it. File as a backlog item.
5. `we:scripts/operations/fix-run.mjs:830` — Separate title/body retrieval from comment retrieval while retaining shared account checks; add a deterministic test named 'reads the complete comment thread once per repair' in we:scripts/operations/__tests__/fix-run-pr-text.test.mjs that counts comment-fetch sequences through the default readers.
6. `we:scripts/conveyor/stuck-pr-watch.mjs:128` — Extend the named test to assert the actorId projection, or execute the projection against a REST fixture and assert that the resulting trusted event retains its body; run this deterministic test in CI.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8162@96e155629b418c1c6f4effabd30fc5ea822aae83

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
