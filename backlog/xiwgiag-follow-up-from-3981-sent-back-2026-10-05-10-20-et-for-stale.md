---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Follow-up from #3981 (sent back 2026-10-05 ~10:20 ET for stale-edge + provenance; these 4 are deferred)

**Follow-up from #3981 (sent back 2026-10-05 ~10:20 ET for stale-edge + provenance; these 4 are deferred):**
    (a) the overlay-conflict wake is keyed by PR only, so one clone's clean apply clears another clone's wake (key it by
        clone + PR);
    (b) test previewOverlayConflict's clean-via-resolve path, its env=0 opt-out, and smokeAndAdopt's edgeResolve pass-through;
    (c) a wake entry bypasses ALL scope-overlap blockers, even claims picked in the same pass, and is trusted from a
        plain JSON state file;
    (d) the commit replay has no cap on commit count and re-runs in readyBuildVerified/previewOverlayConflict. (Held-card #24 from the operator handoff list.)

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
