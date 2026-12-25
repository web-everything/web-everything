---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/3659-review-detail-s-advisorycomment-marker-is-stale-the-advise-s.md", "we:backlog/4215-classifypr-an-accepted-pr-must-not-read-as-queued-when-its-r.md", "we:backlog/4259-merge-ai-prs-persistent-pr-commits-cache-is-not-invalidated.md", "we:backlog/4320-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md", "we:backlog/5109-prevention-add-a-wiring-test-that-asserts-gate-6f-ii-c-passe.md"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Require behavioral resolutions to include a named test and the producer-to-consumer assertion it… (from web-everything/web-everything#7980 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/3659-review-detail-s-advisorycomment-marker-is-stale-the-advise-s.md:34` — Require behavioral resolutions to include a named test and the producer-to-consumer assertion it checks.
2. `we:backlog/4215-classifypr-an-accepted-pr-must-not-read-as-queued-when-its-r.md:24` — Reject resolved transitions with executable acceptance TODOs and require a named regression test with its expected result.
3. `we:backlog/4259-merge-ai-prs-persistent-pr-commits-cache-is-not-invalidated.md:31` — Require resolved guarantees involving multiple inputs to map each input independently to a named test and observable assertion.
4. `we:backlog/4320-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md:28` — Reject resolved transitions retaining executable acceptance TODOs and require named tests for claimed error-handling guarantees.
5. `we:backlog/5109-prevention-add-a-wiring-test-that-asserts-gate-6f-ii-c-passe.md:31` — Require wiring-test cards to supply a named caller-level test and observable integration assertion before resolution; enforce those evidence fields with a deterministic gate.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 2 → #6955.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7980@e6800e0ef2c574a874320802af099595cb0a162f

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
