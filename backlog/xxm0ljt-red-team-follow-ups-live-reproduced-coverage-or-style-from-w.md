---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8072 (head 5a38683f5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8072 (reviewed head `5a38683f53644fca5d2b04963bfd454b0e1f3c52`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1458` — (edge-case, degraded) Template counting rejects valid markup inside HTML comments
   - Scenario: A vector with input '&lt;template is="if" condition="show"&gt;&lt;!-- &lt;template&gt; --&gt;&lt;p&gt;{{a}}&lt;/p&gt;&lt;/template&gt;' and data {show:true,a:"ok"} is rejected by assertSsrWireSuite as malformed authoring source. The regex counts the commented '&lt;template&gt;' as another opening element. Removing only that comment makes validation pass. Valid fixture additions containing commented template markup therefore cannot pass validation or export. The validator should ignore comment contents when checking element closure.
   - Class: live-reproduced (basis: Reproduced by importing the checked-out TypeScript module directly in Node and invoking its validator. The commented input failed, the control without the comment passed, and typeForms successfully generated the commented case's type twin with no unlisted cases.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
