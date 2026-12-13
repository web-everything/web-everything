---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pr-land.mjs", "we:scripts/__tests__/pr-land.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add an OPDW9c case to we:pr-land-draft-hold.test.mjs that seeds 30 rows and asserts a draft-exist… (from web-everything/web-everything#7843 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pr-land.mjs:1129` — Add an OPDW9c case to we:pr-land-draft-hold.test.mjs that seeds 30 rows and asserts a `draft-existing-unreadable` refusal with no writes. More generally, a review lens or standards rule could require a boundary test for every numeric cap on external evidence.
2. `we:scripts/pr-land.mjs:1110` — Add a reused-PR fixture with 100 comments whose `pr view` read returns the full thread, and assert a `draft-hold-not-confirmed` or `draft-park-unconfirmed` refusal. Every comment-evidence read path should have its own cap test.
3. `we:scripts/pr-land.mjs:1162` — Add a fixture setting such as `claimAt: 'write'|'push'|'create'` that makes `pushRefusal` return a claim at that point. Assert the matching refusal reason and that no writes follow, mirroring the sourceMoves/sourceGuards mutation gate already in the file.
4. `we:scripts/pr-land.mjs:948` — Add a fixture option `lockReleaseFails` to the we:pr-land-draft-hold.test.mjs `we:./conveyor/pr-live-owner-lock.mjs` stub. Assert exit 3, reason `draft-create-uncertain`, draftHold:false and the detail `draft lock release failed`. More broadly: add a review-lens rule that every catch block in emitResult which rewrites exitCode needs a fixture that triggers it.
5. `we:scripts/pr-land.mjs:1385` — Extend the existing `sourceGuards` mutation table in we:pr-land-draft-hold.test.mjs with `claim-push` and `claim-create` entries, driven by a fixture `claimAppears` boundary that makes pushRefusal return a claim after the first call. Assert `fix-claimed` and no later push or create. Longer term: a check:standards rule requiring every draftRefuse call site in we:scripts/pr-land.mjs to appear in a mutation-table entry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7843@caf8b385f8077dc87a670eddaa7cd267fe2743f7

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
