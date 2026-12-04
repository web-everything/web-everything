---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs", "we:scripts/conveyor/soak/breaks/index.mjs", "we:scripts/conveyor/soak/__tests__/breaks-shape.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/index.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Bound the history read instead of reading it all, for example git log -p --since=fix author date… (from web-everything/web-everything#7783 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:101` — Bound the history read instead of reading it all, for example `git log -p --since=<fix author date>` or `git rev-list --cherry-pick` against the fix's parent range. Then add a test that runs on the repo's own history: cherry-pick a recent commit onto a scratch branch of a local clone and assert presence is true. Test fixtures that mock bounded IO should also include a size or scale case.
2. `we:scripts/conveyor/soak/breaks-shape.mjs:63` — Add a test that calls resolveFixPresent with an injected execFileSync spy (or exposes the options) and asserts the options.env passed to every git call carries the hardening variables. Long term, a lint flagging `env: { ...process.env` on read-only git call sites that claim isolation in the push-gate allowlist reason.
3. `we:scripts/conveyor/soak/breaks-shape.mjs:72` — Add named tests: injected git returning 'we:../x.mjs' and 'we:/etc/x.mjs' must give false without readFile being called, and a readFile spy returning 1 MiB + 1 bytes must give false. For a real bound, stat the file (or read through a capped stream) before reading. A review-lens rule could also require any comment saying 'bounded' or 'oversized' to name a test that asserts on bytes read.
4. `we:scripts/conveyor/soak/breaks/index.mjs:10` — Add a `check:standards` rule that fails when the `we:breaks/index.mjs` header's `fixPresent` description disagrees with the declared forms `we:scripts/conveyor/soak/breaks-shape.mjs` accepts, or generate that header from the shape module.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7783@85d2544ace7c821df973a0bc56daff2eced8a22e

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
