---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/sectioned-nav.vectors.ts", "we:conformance-vectors/__tests__/sectioned-nav.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a test in we:sectioned-nav.vectors.test.ts that every case that asks expanded and ends with a… (from web-everything/web-everything#8240 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/sectioned-nav.vectors.ts:187` — Add a test in we:sectioned-nav.vectors.test.ts that every case that asks `expanded` and ends with a closed headed section on the model also asks `toldClosed`, or lists the case as an explicit exception.
2. `we:conformance-vectors/sectioned-nav.vectors.ts:176` — Add a meta-test to `we:conformance-vectors/__tests__/sectioned-nav.vectors.test.ts`: for every case whose right-part model run ends with at least one headed section closed and that asks for `expanded`, require that it also asks for `toldClosed`. A failing case then points the author at the missing assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8240@e3f5baf0f913429e44e3b59e6f9b448d31216198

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
