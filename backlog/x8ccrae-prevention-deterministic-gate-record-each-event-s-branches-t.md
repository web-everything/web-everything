---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Deterministic gate: record each event's branches, tags, paths and types filters in the RIGHTS tri… (from web-everything/web-everything#8070 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:358` — Deterministic gate: record each event's `branches`, `tags`, `paths` and `types` filters in the RIGHTS `triggers` entry, with an unreadable value shown as `?`. Add a named sample such as 'sees a wider branch filter' that sets we:release-please.yml's push branches to `['**']` and expects `rightsDiff` to be non-empty.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8070@a123a4eac7229d3a50bccc687b8054fb79c488fc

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
