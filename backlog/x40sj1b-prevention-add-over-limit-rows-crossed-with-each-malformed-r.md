---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/rust-scan/src/private_match.rs", "we:scripts/lib/__tests__/private-publish-policy.test.mjs", "we:scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs", "we:scripts/lib/private-publish-policy.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add over-limit rows crossed with each malformed-row shape to the shared parity table in private_p… (from web-everything/web-everything#7917 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/rust-scan/src/private_match.rs:38` — Add over-limit rows crossed with each malformed-row shape to the shared parity table in private_policy_cross_language_table, so any difference in check order fails CI.
2. `we:scripts/rust-scan/src/private_match.rs:163` — Add a `cargo test --release --locked` step for scripts/rust-scan to the CI integration job, plus a standards check that fails when a crate has `#[cfg(test)]` modules but no workflow runs `cargo test`.
3. `we:scripts/lib/__tests__/private-publish-policy.test.mjs:268` — Add a multibyte row just over the limit to both test tables and one injected case for each other guard. For the class, run a mutation check over trust-chain modules that fails when removing a refuse() guard leaves the named suite green.
4. `we:scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs:250` — Require cargo only when CI is set and skip locally with a clear message, or move the block to its own file with its own contract. A lint could flag a test file that both skips on and asserts the same tool probe.
5. `we:scripts/lib/private-publish-policy.mjs:61` — Add two-email and two-service rows to byteCases() and to the Rust invalid table. For the class, run a per-guard mutation check on security policy modules that fails when deleting a refuse() line leaves the suite green.
6. `we:scripts/rust-scan/src/private_match.rs:164` — Run `cargo test --locked` for scripts/rust-scan in the scan-chain CI job, plus a check:standards rule that fails when a crate contains #[cfg(test)] and no workflow or test runs cargo test on it.
7. `we:scripts/lib/private-publish-policy.mjs:139` — Add a multibyte case just over the limit to private_input_limit and to the parity table. For the class, use a shared boundary-case helper for byte limits that always emits an ASCII and a multibyte variant.
8. `we:scripts/lib/private-publish-policy.mjs:106` — Use a table test that alters one stat field at a time (size, mtimeMs, ctimeMs) after the read and expects `changed`. The per-guard mutation check proposed for the category rule would also catch this.
9. `we:scripts/lib/private-publish-policy.mjs:104` — Add deterministic, field-isolated tests for size and mtime changes and a targeted mutation gate requiring each comparison's removal to fail its named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7917@5b8566a3ad8a1fdac29987d0b7d21594ddc142c9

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
