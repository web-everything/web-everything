---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/forge-exec-bases.mjs", "we:scripts/readiness/__tests__/forge-offload.test.mjs", "we:scripts/readiness/__tests__/forge-exec-bases.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic CI test that supplies a controlled proc boot-ID response, omits the bootId op… (from web-everything/web-everything#8179 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/forge-exec-bases.mjs:264` — Add a deterministic CI test that supplies a controlled proc boot-ID response, omits the bootId option, and asserts the resulting owner.boot value; this guard requires a future backlog item.
2. `we:scripts/readiness/forge-exec-bases.mjs:263` — Add named tests that call baseGuard without injecting uptime or bootId: a recent empty lock stays held, a lock dated before `Date.now()-os.uptime()*1000` minus the margin is taken over, and on Linux the written owner's boot equals /proc/sys/kernel/random/boot_id. For the class, add a check that flags an injectable default in a guard function that no test exercises un-injected.
3. `we:scripts/readiness/forge-exec-bases.mjs:264` — Add a Linux test named 'records the current Linux boot id when bootId is omitted' that compares the written owner.boot with /proc/sys/kernel/random/boot_id and runs in the test gate.
4. `we:scripts/readiness/__tests__/forge-offload.test.mjs` — Add a deterministic default-provider test and require it to fail when the default provider returns undefined.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8179@51739fa04d2930203175aceaf79a27f249e3ece3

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
