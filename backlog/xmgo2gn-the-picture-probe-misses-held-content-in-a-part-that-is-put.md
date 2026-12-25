---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/picture-pair.write-probe.ts", "we:tests/interaction/picture-pair-held-write.spec.ts"]
dateOpened: "2026-12-25"
tags: []
---

# The picture probe misses held content in a part that is put back and changed at once

we:conformance-vectors/__tests__/picture-pair.write-probe.ts, browser test we:tests/interaction/picture-pair-held-write.spec.ts. The probe watches for late writes of the held picture. Two orders of steps escape it, because the browser reports the changes only afterwards: (a) a standing image that holds the address is taken out, put back and its address cleared at once (line 99, the first old value is discarded); (b) a view with a nested paragraph that holds the image is taken out, put back and the paragraph emptied at once (line 49, only the root counts as put back). In both the probe reports nothing although held content was on the page for a moment. Limit of a new check; main has no probe. Source: review of web-everything#8061.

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
