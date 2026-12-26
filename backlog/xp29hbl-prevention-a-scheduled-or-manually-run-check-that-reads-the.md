---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8772-the-check-of-a-packed-package-refuses-odd-entry-maps-and-typ.md", "we:.github/workflows/publish-contracts.yml"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — A scheduled or manually run check that reads the repository's environments through the API and fa… (from web-everything/web-everything#8077 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:.github/workflows/publish-contracts.yml:19` — A scheduled or manually run check that reads the repository's environments through the API and fails when an environment named in a workflow is missing or has no branch policy. File it together with the setup step for `npm-publish`.
2. `we:backlog/8772-the-check-of-a-packed-package-refuses-odd-entry-maps-and-typ.md:22` — Add the parameterized rejection test to the existing deploy-security suite; backlog item 8772 already captures the validation work, but its named test and assertions still need recording.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 4 → #5473, finding 2 → #6216.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8077@708af0d8559188f294822ddfcdaf3fb02b20a07d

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
