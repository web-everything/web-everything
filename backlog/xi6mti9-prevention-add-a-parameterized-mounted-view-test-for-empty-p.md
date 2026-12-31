---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/sessions/views.ts", "we:src/plateau/types/alerts/sheets/details.ts", "we:src/plateau/types/services/moves.ts", "we:src/plateau/types/changes/changes.css", "we:src/plateau/types/services/more-views.ts", "we:src/plateau/types/sessions/__tests__/views.test.mjs", "we:src/plateau/types/alerts/sheets/__tests__/details.test.mjs", "we:src/plateau/types/services/__tests__/moves.test.mjs", "we:src/plateau/types/services/__tests__/more-views.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a parameterized mounted-view test for empty, partial, and late readings across all four pages. (from plateauapp/plateau-app#403 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/sessions/views.ts:80` — Add a parameterized mounted-view test for empty, partial, and late readings across all four pages.
2. `we:src/plateau/types/alerts/sheets/details.ts:38` — Gate the new detail lists with deterministic membership and windowed-count assertions.
3. `we:src/plateau/types/services/moves.ts:34` — Parameterize request assertions over exact and lower-bound evidence, checking visible and copied wording.
4. `we:src/plateau/types/changes/changes.css:65` — Add a deterministic mobile browser gate asserting visibility, clipping, and actual target dimensions.
5. `we:src/plateau/types/services/more-views.ts:172` — Add services to the types walked by 'a figure that opens a list' in we:detail-walk.test.ts, so every key and tile that opens a list is compared with it.
6. `we:src/plateau/types/services/more-views.ts:47` — Keep the explanation only at repeatRef in we:src/plateau/types/alerts/sheets/details.ts, where the correct one already stands, and drop the copy at the call site. Whether prose matches the code is not decidable by a script, so a review lens is the guard.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#403@ea31d1374a4f8f28c11e2801fbb582dbf6f9b74b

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
