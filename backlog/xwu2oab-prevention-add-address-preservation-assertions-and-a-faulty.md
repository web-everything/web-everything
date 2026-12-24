---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:backlog/8758-detail-panel-require-obligation-to-case-and-proof-mappings.md", "we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md", "we:conformance-vectors/detail-panel-harness-contract.md", "we:src/_includes/block-descriptions/master-detail.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add address-preservation assertions and a faulty sample that replaces the fragment without growin… (from web-everything/web-everything#7965 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:conformance-vectors/detail-panel.vectors.ts:106` — Add address-preservation assertions and a faulty sample that replaces the fragment without growing history. Record these observations in the obligation-to-proof gate already planned in backlog/8758.
2. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:39` — Add a planned case such as `links/not-fetched-or-previewed` to group 7, observing no request to the link's address before activation. The clause-level inventory check planned in card 8758 would catch the class, provided RV-6's no-fetch clause gets its own entry.
3. `we:conformance-vectors/detail-panel-harness-contract.md:41` — Add a we:schema.test.ts case for this suite asserting that the `observeVia` names equal the keys of `expect` other than `matchers`. Making it a rule for all suites needs a check first, because older suites use `observeVia` for surfaces and not keys.
4. `we:backlog/8758-detail-panel-require-obligation-to-case-and-proof-mappings.md:20` — Add a planned `inventory/implemented-case-missing` case to A1 that rejects an implemented entry whose vector is absent or has no steps or expectations. For the class, a card check could require each refusal in Deliverables to name an Acceptance case.
5. `we:src/_includes/block-descriptions/master-detail.njk:48` — Add one sentence to the `load` description saying that the id may come from the address and must be encoded or checked before use, plus a planned vector that opens an id containing `../` and markup and checks it reaches `load` unchanged and is never read as markup.
6. `we:backlog/8758-detail-panel-require-obligation-to-case-and-proof-mappings.md:26` — Name the planned success-path case and its acceptance/reporting assertions; require structured acceptance-outcome-to-case mappings through a deterministic standards check.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7965@241f44e014cff586439734554c3cfe8d8a8791d5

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
