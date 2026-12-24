---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add an acceptance-evidence gate requiring each criterion marked proven to reference a repository-… (from web-everything/web-everything#7972 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:55` — Add an acceptance-evidence gate requiring each criterion marked proven to reference a repository-qualified test file, named test, and recorded driver result; keep deferred criteria explicitly pending.
2. `we:conformance-vectors/detail-panel.vectors.ts:235` — A `check:standards` rule that every key of every detail-panel case is named by a parsed faulty-sample line and has recorded proof. Backlog card 8758 (obligation-to-case and proof mappings) is the filed home for it; the rule does not exist yet.
3. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:66` — Have the check compare each case's keys with an explicit required-observation inventory, as planned in card 8758 (`inventory/missing-observation`), so a missing key fails by name.
4. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:55` — The planned/implemented/proven inventory and its `check:standards` rule from card 8758, which reject a proof claim without a recorded passing run and faulty-sample failure. That card is filed but not built.
5. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:55` — Gate marking acceptance complete on a machine-readable mapping from each acceptance criterion to named implementation tests and faulty-sample results.
6. `we:conformance-vectors/detail-panel.vectors.ts` — Observe the additional read count and add retryNothing to this case's faulty-sample mapping so the existing deterministic fault tests require it to fail.
7. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:55` — Require an acceptance evidence manifest mapping each case to a repository-qualified named driver test and faulty-sample result, or its explicitly permitted follow-up card, before marking acceptance complete.
8. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:10` — Add a `check:standards` rule (or a vitest assertion over all of `detailPanelSuite`) that every observeVia key of every vector has at least one faulty-sample line naming that case and key in the contract. That would fail on a `size/` key whose line is missing or orphaned, even where the model can't execute it.
9. `we:conformance-vectors/detail-panel.vectors.ts:304` — A per-vector proof or status marker (or a proof manifest), plus a `check:standards` rule that a vector without recorded proof is reported as not graded. This is the scope of the already-filed card 8758 (obligation-to-case and proof mappings), which is not yet a gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7972@a4d42749e6f6debdd8d201863122855570f437ef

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
