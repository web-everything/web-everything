---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/query.json"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add the named behavioral cases and a deterministic gate requiring each new normative QR identifie… (from web-everything/web-everything#7966 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/query.json:25` — Add the named behavioral cases and a deterministic gate requiring each new normative QR identifier to map to registered conformance tests.
2. `we:src/_data/intents/query.json:25` — Add the named state-transition tests and require QR-2's conformance mapping through a deterministic normative-rule coverage gate.
3. `we:src/_data/intents/query.json:25` — Add the named interaction test with explicit assertions for every listed state, and gate QR-3 on a registered conformance-test mapping.
4. `we:src/_data/intents/query.json:25` — Add the named transition tests and extend the normative-rule coverage gate to include guarantees outside the numbered rule list.
5. `we:src/_data/intents/query.json:25` — Add a check:standards rule that every numbered rule id in an intent description (such as li id="qr-1") is named by a conformance vector or by an explicit untested entry that points to a backlog card. File query vectors first for QR-1's no-access case: a refresh answered with 403 or 404 removes the old data and says so.
6. `we:src/_data/intents/query.json:25` — Add named conformance cases for QR-1, explicitly exercising omitted staleness, connection loss, ordinary failure, revoked/deleted data, and block-mode failure; gate normative rule additions on registered test mappings.
7. `we:src/_data/intents/query.json:25` — Add named QR-2 cases asserting control visibility, actual refresh scheduling, paused display, manual refresh, choice lifetime, block-mode behavior, and background return; require their mappings when the contract changes.
8. `we:src/_data/intents/query.json:25` — Add named QR-3 cases asserting scroll anchoring, focus, open/selected state, filter and input preservation, and continued interaction across refresh and block-mode transitions; gate the rule on those mappings.
9. `we:src/_data/intents/query.json:25` — Add named QR-4 cases asserting announcement counts and status delivery across automatic success, initial/repeated failure, recovery, and manual success/repeated failure; require registered coverage for normative rule additions.
10. `we:src/_data/intents/query.json:25` — Add a deterministic gate requiring each normative QR clause to map to a repository-qualified named conformance test, including default-value and failure branches.
11. `we:src/_data/intents/query.json:25` — Require a machine-checked clause-to-test mapping for control visibility, choice lifetime, actual refresh scheduling, paused manual refresh, and block-mode behavior.
12. `we:src/_data/intents/query.json:25` — Gate normative preservation clauses on named interaction tests with explicit assertions for every protected reader state.
13. `we:src/_data/intents/query.json:25` — Require named announcement-transition tests in the normative clause coverage gate, with explicit event-count assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7966@9edeee0633db5c69cc32bd602d7412a601527e36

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
