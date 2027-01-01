---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/lib/secret-scrub.mjs", "we:scripts/lib/change-kind.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/secret-scrub.test.mjs", "we:scripts/lib/__tests__/change-kind.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Extend the harness to capture review-state writes and gate both owed-only modes on a named zero-w… (from web-everything/web-everything#8341 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:6845` — Extend the harness to capture review-state writes and gate both owed-only modes on a named zero-write assertion.
2. `we:scripts/merge-ai-prs.mjs:8184` — Use one complete group for labeling and revalidation, with a required regression asserting zero merges when any member becomes held.
3. `we:scripts/lib/secret-scrub.mjs:482` — Compare contiguous base64 body lines regardless of individual length and require a short-line unterminated-block regression in the credential test gate.
4. `we:scripts/lib/secret-scrub.mjs:482` — Without an END line, compare the unbroken run of base64-only lines right after the header, whatever their length, and add a short-line case to the test table 'another body under a header the base already holds is new'.
5. `we:scripts/lib/change-kind.mjs:86` — Let the finder accept spaces and line breaks between the words as well, so that anything but the exact key with a clear no is kind B. Add both spellings to the 'is kind B for' table.
6. `we:scripts/merge-ai-prs.mjs:8184` — Use the same otherHalves list for the look before the merge as for the label. Add couple cases where the carrier, and then the second impl half, changes after its label is written, and expect no merge.
7. `we:scripts/merge-ai-prs.mjs:6846` — Record every gh write in the harness and assert the exact list for the bare-sweep and relief passes, with one manifest-weakening case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8341@5d9db8eef8885e24d770805547aa08bce67ef155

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
