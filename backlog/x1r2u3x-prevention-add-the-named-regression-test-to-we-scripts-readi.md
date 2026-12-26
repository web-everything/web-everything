---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named regression test to we:scripts/readiness/__tests__/heavy-admission-outside-words.tes… (from web-everything/web-everything#8074 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1988` — Add the named regression test to we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs and verify that removing !confirmedByTelemetry makes it fail; this guard remains to be filed.
2. `we:scripts/readiness/heavy-admission.mjs:1988` — Add a named case to we:heavy-admission-outside-words.test.mjs: an unconfirmed answer with reason 'dirty' and detail 'we:scripts/changed.mjs', settled by telemetry, must save detail 'withheld'. For the class, a mutation check over the changed lines of the detailWord and reasonWord callers would find such gaps.
3. `we:scripts/readiness/heavy-admission.mjs:993` — Extend the marker test with answers that carry the marker behind an accepted prefix or reason: 'remote client override: clientPath unreadable: <mark>' and {reason:'command-not-allowed', detail:'<mark> text'}. A rule that each accept branch needs one rejected input would cover the class.
4. `we:scripts/readiness/heavy-admission.mjs:1015` — Export the scanner's finding names as a fixed list, keep the finding when it is on that list, and leave it out otherwise. A test that every finding the scanner can emit is on the list would keep the two in step.
5. `we:scripts/readiness/heavy-admission.mjs:3823` — Use rowRunId for the reported id, accept only finite numbers in recordRemoteUsage, and add a marker test for a finished run that reads the verify report and remote-usage.jsonl.
6. `we:scripts/readiness/heavy-admission.mjs:1988` — Add the named regression test to the automated suite with an otherwise accepted filename, and verify that removing the telemetry restriction makes it fail.
7. `we:scripts/readiness/heavy-admission.mjs:1988` — Add the named regression test and require it to fail when !confirmedByTelemetry is removed from the detailWord call.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8074@594bd751c7bc60040871f362a2151b104f6d38d3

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
