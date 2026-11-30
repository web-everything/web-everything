---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/forge-slot-markers.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/__tests__/forge-slot-markers.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a reaper test that runs a retired reaper over live markers of a different host and asserts no… (from web-everything/web-everything#7691 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/forge-slot-markers.mjs:405` — Add a reaper test that runs a retired reaper over live markers of a different host and asserts no stuck-slots event. Restrict the retired held.push to marker.host === host (or gone).
2. `we:scripts/readiness/forge-slot-markers.mjs:419` — Add a reaper test whose fs.statSync stub returns the original ino/mtime while the tomb holds a different owner or a post-decommission `at`, and assert the marker is restored.
3. `we:scripts/readiness/heavy-admission.mjs:1444` — Add tests to we:forge-slot-markers.test.mjs and we:heavy-admission-remote.test.mjs: a reaper whose clock is before `decommissionedAtMs` keeps the marker, and a stubbed roster entry with `distinctMachine:false` gets no `retired` option and keeps the live-telemetry path. In general, any boolean guard in a release or recovery predicate should have a fixture where that guard alone flips the outcome. A review lens can enforce this; it does not suit a script-based gate.
4. `we:scripts/readiness/needs-git-route.mjs:148` — Add a deterministic regression case for string-named imports and re-exports to the dependency-scanner suite, asserting that a reachable git helper requires the bundle.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7691@00a08787e5ee9766648657f0506087110687c936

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
