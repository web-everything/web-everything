---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs", "we:scripts/lib/drain-red-team-evidence.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Use a distinct file for the held entry in HT4 (for example we:held.mjs at index 0) so an unranked… (from web-everything/web-everything#7846 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs:660` — Use a distinct file for the held entry in HT4 (for example `we:held.mjs` at index 0) so an unranked sort would name it first. More generally, run the prep's mutant list as a gate in verify-lane so a surviving mutant fails the build.
2. `we:scripts/lib/drain-red-team-evidence.mjs:921` — Add an HT23 case that makes readSealedStatus throw, for example through an injected reader seam or a seal path that cannot be read. Also require each planned mutant (M1–M18) to have a recorded kill in the build report, so an equivalent or surviving mutant is caught before review.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7846@ee128ab96df47ea283a6a33beb69eb3fd0682a2f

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
