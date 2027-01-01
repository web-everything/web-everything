---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/explorer/model.ts", "we:tools/live-adapters/open-texts.mjs", "we:src/plateau/types/explorer/__tests__/model.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic regression named 'counts each folded run once across a partial multi-day range' in we… (from plateauapp/plateau-app#428 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/explorer/model.ts:477` — Add a deterministic regression named 'counts each folded run once across a partial multi-day range' in we:src/plateau/types/explorer/sent-map.test.ts, comparing original and folded session counts through fitted, fromMap, pick, sum and treeRows for overlapping runs.
2. `we:tools/live-adapters/open-texts.mjs:95` — Turn the default round for this class: hold any text or record that speaks of a way in (sign-in, token, session, gate, access, role, secret, approve, merge guard) unless a person cleared it, or unless the sender's lists were made after the record was written and say nothing of it. Add a gate test over a separate fixture of weakness sentences, written without looking at the word list, with a stated least share held on the sender and refused by the site. If the operator instead accepts the leak, say in the README and the PR that the word rule catches only some, and that marks and the list are the real guard.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#428@d2f34ac5e165ad7004d7e5303a0b55bc66d5365a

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
