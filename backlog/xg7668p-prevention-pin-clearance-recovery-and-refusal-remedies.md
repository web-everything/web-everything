---
kind: story
size: 3
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/__tests__/", "we:scripts/lib/__tests__/clear-human-gates.test.mjs", "we:scripts/conveyor/soak/breaks/clear-human-post-write-gate.mjs"]
dateOpened: "2026-11-29"
tags: [prevention]
---

# Require executable recovery evidence for refusal remedies

Capture the six prevention obligations from PR #7668's 2026-11-29 changes-requested review. The repair adds the concrete regression contracts below; a standards rule must keep refusal instructions recoverable as gates evolve.

## Acceptance

- Add a check:standards rule requiring every refusal remedy in the clear-human gate to identify an executable recovery test. A newly added or changed remedy without a passing recovery contract must fail the rule. Begin with this gate and make the rule reusable by other gates.
- A recovery test must start with refused evidence, apply the stated remedy, and demonstrate admission with the remaining gates green. Merely matching the remedy text is insufficient. Dispatching an exact-head advisory must recover from old malformed, unpinned and degraded notes.
- Keep the clear-human write-barrier sweep required: fail every successive evidence-read index in both write orders; once labels were written, report success and complete signaling, reassertion where applicable, confirm-run closure, prevention filing and its marker.
- Keep producer-consumer contracts for renderNetBasisLine and renderAdvisoryNote, including null base, null rev and degraded basis. Unpinned output cannot accept or become permanently malformed.
- Keep the shared-provider construction contract: reads and writes for accepted, changes, rearm and restamp retain their base execution options. Gate-only read timeouts must not spread to shared write transport.
- Keep the CLI forged-provider case: accepting injected comments cannot replace an empty fresh gh thread.
- Keep the dry-run integration contract over actual audit and required-check readers: snapshot audit/cache bytes and entries, require memo-free gh options, and permit only the exact two bounded Git fetches plus declared read commands.
- Keep IN_PROGRESS and QUEUED checks refusing despite SUCCESS, for required, security and optional rows. Require the status contract to fail against an in-memory mutant removing the status condition.
- Add a write-gate review rule requiring a near-miss negative test whenever a change narrows the required-check set. Pin `requires live-only near-miss hold check %s` in `we:scripts/lib/__tests__/clear-human-gates.test.mjs`: `merge-gate-v2`, `pre-review-gate` and `deploy-gate` must refuse with missing or failed evidence and admit with SUCCESS. Keep these names outside the declared fallback set so its union cannot conceal an overbroad live-check filter.

## Test plan

Use deterministic filesystem and transport fixtures. Run the new standards rule's own negative tests with an unregistered remedy, a renamed remedy, a stale test reference and a test that never reaches admission. Verify a correctly registered recovery case passes. Run the clear-human gate suites and the clear-human-post-write-gate soak through the affected-test verification gate.

## Edge cases

Untrusted comment text remains data; trusted chronology determines supersession. Empty or truncated evidence continues to refuse. A remedy never authorizes a write or bypasses an unrelated gate. Both label-write orders and read failures after commitment are required. Guard mutation occurs only in memory, without editing production files or Git state.

## Non-goals

Changing any admission policy, accepting unpinned evidence, publishing a clearance, or broadening shared-provider timeouts.
