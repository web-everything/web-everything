---
bornAs: xmgo2gn
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/picture-pair.write-probe.ts", "we:tests/interaction/picture-pair-held-write.spec.ts"]
dateOpened: "2026-12-25"
tags: ["testing"]
---

# The picture probe misses held content in a part that is put back and changed at once

we:conformance-vectors/__tests__/picture-pair.write-probe.ts, browser test we:tests/interaction/picture-pair-held-write.spec.ts. The probe watches for late writes of the held picture. Two orders of steps escape it, because the browser reports the changes only afterwards: (a) a standing image that holds the address is taken out, put back and its address cleared at once (line 99, the first old value is discarded); (b) a view with a nested paragraph that holds the image is taken out, put back and the paragraph emptied at once (line 49, only the root counts as put back). In both the probe reports nothing although held content was on the page for a moment. Limit of a new check; main has no probe. Source: review of web-everything#8061.

## Acceptance

- [A1] **Executable**: the probe reports both orders of steps, with the browser tests "finds a standing image reinserted and immediately cleared" and "finds held content in a reinserted view whose nested paragraph is emptied synchronously", each red before the repair.
- [A2] Or the contract names both as limits of the probe and says why.

## Non-goals

- [N1] Changing the picture parts themselves.

## Edge cases this change must handle

1. **Untrusted text**: n/a: fixed test pages.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: a change the probe cannot order counts as held content shown.
5. **Identity scoping**: n/a: none.
6. **State over time**: the subject of this card.
7. **Who wrote it**: n/a: none.
