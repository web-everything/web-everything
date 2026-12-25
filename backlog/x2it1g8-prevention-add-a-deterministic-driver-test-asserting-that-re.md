---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/picture-pair-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic driver test asserting that removing a pre-existing held address passes, while… (from web-everything/web-everything#8036 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/picture-pair-harness-contract.md:93` — Add a deterministic driver test asserting that removing a pre-existing held address passes, while writing and immediately restoring that address after the mark fails, and require it in the conformance checks.
2. `we:conformance-vectors/picture-pair-harness-contract.md:89` — Add a faulty sample such as 'writes a held address in a closed shadow tree and takes it back at once' for held/marked-while-open on unseenAfterHold. For the class, add a check:standards rule that each probe bullet under 'A held picture' names at least one sample from the Faulty samples table.
3. `we:conformance-vectors/picture-pair-harness-contract.md` — Add a deterministic test in a proposed we:conformance-vectors/__tests__/picture-pair-held-probes.test.ts named 'ignores pre-mark values and source-figure content but detects transient post-mark writes'; assert absence for each excluded value and detection of an address written and immediately restored.
4. `we:conformance-vectors/picture-pair-harness-contract.md:90` — Add a named positive conformance case for each exemption and require the harness to pass it alongside the transient-write rejection cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8036@caa5823bec4b140f1a3ea5f84c8c04fa28273928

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
