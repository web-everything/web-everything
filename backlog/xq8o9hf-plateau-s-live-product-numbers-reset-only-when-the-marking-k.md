---
kind: story
size: 1
status: open
scope: ["plateau:tools/live-adapters/send.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Plateau's live product numbers reset only when the marking key changes

In plateau-app, numbered() in plateau:tools/live-adapters/send.mjs starts the product numbers again when two readings in a row share no repository, although the marking key stays the same. Only figures of the kind changes carry product numbers. The site doesn't accept that kind (LIVE_KINDS in plateau:wrangler.toml) and the job doesn't list it, so nothing is wrong today. The repair with a test goes in with PLATEAU-LIVE-COUNTS, before the kind changes is ever listed.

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

No other card is about the live figures of plateau-app; this comes from the review of plateau-app PR 327.
