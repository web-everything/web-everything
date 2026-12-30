---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/fui-snapshot.mjs", "we:scripts/fetch-fui-snapshot.mjs", "we:scripts/lib/__tests__/fui-snapshot.test.mjs", "we:scripts/__tests__/fetch-fui-snapshot.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic CI test calling treeRejection without its second argument, using sparse files and con… (from plateauapp/plateau-app#390 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/fui-snapshot.mjs:38` — Add a deterministic CI test calling treeRejection without its second argument, using sparse files and controlled directory fixtures to assert rejection above both production limits.
2. `we:scripts/fetch-fui-snapshot.mjs:105` — Add a CLI test to we:scripts/lib/fui-snapshot.test.mjs with a highly compressible or many-entry ZIP (over LIMITS.entries). Assert the refusal text, and assert through a stub `unzip` that logs its calls that `unzip -q` never ran. A test with a short, injectable time limit would cover the timeout.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#390@1a86a2a58269dd40aee93fe5664d6c1a3b9abdf9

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
