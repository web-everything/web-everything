---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8725-check-first-live-main-reuse.md"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add named planned live cases and a deterministic card-resolution gate requiring queue/main run UR… (from web-everything/web-everything#7453 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8725-check-first-live-main-reuse.md:16` — Add named planned live cases and a deterministic card-resolution gate requiring queue/main run URLs, identical SHA evidence, summary receipts, job conclusions, fallback execution evidence, and timing-refresh results.
2. `we:backlog/8725-check-first-live-main-reuse.md:15` — Add named planned verification cases and a deterministic card-resolution gate requiring their queue/main run receipts, matching SHAs, job conclusions, summaries, and timing-refresh evidence.
3. `we:backlog/8725-check-first-live-main-reuse.md:15` — Add named planned cases with explicit observable assertions, and a deterministic card-resolution gate requiring matching queue/main run IDs and SHAs, job conclusions, summary receipts, and timing-refresh evidence.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7453@1c4a3dee4ea08b484ce57141424bc55904071390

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
