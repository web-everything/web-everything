---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/soak/breaks/fix-push-hold-repair-starvation.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/fix-push-hold-repair-starvation.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Parameterize the late-hold test over every launch port (spawnAgent, spawnBorrowed, launchWrapped,… (from web-everything/web-everything#7554 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1824` — Parameterize the late-hold test over every launch port (spawnAgent, spawnBorrowed, launchWrapped, resume), adding the hold during that branch's preparation and asserting zero launches. A check:standards rule requiring the guard call directly before each launch port would make it deterministic.
2. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:162` — Add cases that omit killFile (with env.WE_FIX_DISPATCH_KILL_FILE pointing at a temp file, and a stubbed stat asserting the home default path) and that set env.WE_FIX_HOLD_LABEL to a custom label.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1206` — Run the release-evidence it.each against resumeBgSession too, or share one helper for refusal text and release.
4. `we:scripts/conveyor/soak/breaks/fix-push-hold-repair-starvation.mjs:30` — Inject env, killFile and stat in this break, and have the test or soak harness refuse reads of the real ~/.claude/conveyor sentinel (or default WE_FIX_DISPATCH_KILL_FILE to a temp path).
5. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:210` — Add a case that calls readLivePushHold once, with a run stub that creates the sentinel and returns clean labels, and asserts code 'fix-dispatch-killed'. As a class guard, require a mutation-red check for each fail-closed return in launch guards.
6. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1824` — Parameterize the late-hold test over executor routes (bg, borrowed, wrapped), adding the hold during each route's preparation step and asserting zero launches and a released claim.
7. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1203` — Add a throwing-reader case to the conflict-resume and round-resume tests asserting refused 'push-hold' with code 'unreadable', no spawn and a released claim. Alternatively, share one fail-closed read helper across the three catch sites.
8. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:189` — Add one table test with env {WE_FIX_HOLD_LABEL:'custom'} asserting that both 'custom' and 'hold:fix' return code 'hold-label'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7554@9b68286b814fdad9f533c0bfecc1efb9baabc28f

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
