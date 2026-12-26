---
kind: story
size: 2
status: open
scope: ["plateau-app:src/wip/glance/glance-requests-view.ts", "plateau-app:src/wip/glance/glance-requests.ts"]
dateOpened: "2026-12-25"
tags: []
---

# A reply on the request page is kept until it is confirmed or discarded

Follow-ups of plateau-app pull request 346: a discarded reply leaves no mark in plateau-app:src/wip/glance/glance-requests-view.ts, a second reply does not replace an earlier unconfirmed one in plateau-app:src/wip/glance/glance-requests.ts, and two guards get their missing tests.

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

## Duplicate admission

Follow-ups of one plateau-app pull request; no card names the stored replies of the request page
