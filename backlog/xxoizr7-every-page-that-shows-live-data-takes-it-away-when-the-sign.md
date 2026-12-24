---
kind: story
size: 5
status: open
scope: ["plateau:src/wip/glance", "plateau:src/telemetry", "plateau:src/graduation", "plateau:src/plateau/data/stored-keys.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Every page that shows live data takes it away when the sign-in ends

Found while fixing plateauapp PR 320. Only /wip, /wip/epic, /wip/sessions and the data screens react to an ended sign-in. The pages in plateau:src/wip/glance/glance-requests-view.ts (/wip/requests, /wip/thread), plateau:src/telemetry/telemetry-source.ts (/telemetry) and plateau:src/graduation/graduation-view.ts (/graduation) never ask, and keep their last copy. Stored copies plateau:wip-requests and plateau:graduation:last-report:v1 are not removed by plateau:src/plateau/data/stored-keys.ts.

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
