---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xrslgat-require-acceptance-test-mappings-before-behavioral-resolution.md", "we:backlog/5255-prevention-validate-the-health-result-up-front-typeof-health.md", "we:backlog/5215-prevention-remember-changed-files-from-the-pulls-read-like-b.md"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Extend the proposed structured-evidence validator to check preparation cards for concrete planned… (from web-everything/web-everything#7979 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/xrslgat-require-acceptance-test-mappings-before-behavioral-resolution.md:29` — Extend the proposed structured-evidence validator to check preparation cards for concrete planned case names and assertions per acceptance obligation.
2. `we:backlog/5255-prevention-validate-the-health-result-up-front-typeof-health.md:32` — Add a check:standards lint that rejects `!== false` success tests on guard, health or verdict results in scripts/lib. Add a table-driven malformed-health case in we:scripts/lib/__tests__/daemon-version-switch.test.mjs. Reopen #5255, or move the line to the card that wires probation in.
3. `we:backlog/5215-prevention-remember-changed-files-from-the-pulls-read-like-b.md:33` — Add a deterministic case with a fake `pulls/5` whose base sha changes between ticks, asserting that the files path is read twice. It must fail when the base comparison is removed. A mutation check on cache-validity comparisons would catch the wider class.
4. `we:backlog/xrslgat-require-acceptance-test-mappings-before-behavioral-resolution.md:28` — When the card is prepared, add a Test plan that maps each refusal to a planned case name and assertion. For the class, a check:standards rule on prepared cards could require a named case beside each acceptance clause that promises a refusal. The rule planned in this card covers only resolved cards.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 6 → #5473, finding 7 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7979@c913d9cf4f23f3f45f21a268a7df9a2f556e8c4f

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
