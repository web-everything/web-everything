---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/mirror-sync.mjs", "we:scripts/lib/__tests__/mirror-sync.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic test with both operations due that asserts loose-object maintenance runs and… (from web-everything/web-everything#8406 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/mirror-sync.mjs:220` — Add a deterministic test with both operations due that asserts loose-object maintenance runs and no multi-pack-index command runs.
2. `we:scripts/lib/mirror-sync.mjs:123` — Add a synchronized test named 'adopts a pack completed after its join parent times out' that observes the writer starting, the parent timing out, the resulting pack completing, and a later index naming that pack while borrower objects remain readable.
3. `we:scripts/lib/mirror-sync.mjs:162` — Add a deterministic test that forces a join failure, rejects emit for mirror-join-failed, and asserts synced status plus persisted lastSyncAt.
4. `we:scripts/lib/mirror-sync.mjs:140` — Add a real-Git test that restores the pre-expire multi-pack-index after expire and requires the next joins to recover. Repair: when `write` fails and the index names a pack that is absent, remove multi-pack-index (it is derived data) and write again. Class gate: a test matrix that interrupts every step of a multi-step maintenance sequence.
5. `we:scripts/lib/mirror-sync.mjs:220` — Add a real-Git test with packing and joining both due that expects no multi-pack-index call in that run and a join in the next due run.
6. `we:scripts/lib/mirror-sync.mjs:146` — Add a case where the faked `write` leaves an older index that lacks the newest pack, and expect 'pack join failed'.
7. `we:scripts/lib/mirror-sync.mjs:161` — Extend the existing throwing-emit test to cover both maintenance paths.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8406@ff24a713065cb7069aaa4f221a5a2e208f9ca46d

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
