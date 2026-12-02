---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Daemon clones' `origin` still points at the pre-org-move remote

**Daemon clones' `origin` still points at the pre-org-move remote** (e.g. `github.com:chalbert/web-everything.git`; a
    push at ~12:15 ET went there via GitHub's redirect). Repoint every daemon and lane clone to
    `web-everything/web-everything` (and the FUI/plateau equivalents) through the sanctioned clone tooling, and add a
    health-watch check that flags a clone whose origin is a redirected slug. Redirects can break if the old name is
    ever re-used. (Held-card #28 from the operator handoff list.)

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
