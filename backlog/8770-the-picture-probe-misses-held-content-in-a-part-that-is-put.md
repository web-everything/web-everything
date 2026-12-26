---
bornAs: xmgo2gn
kind: story
size: 2
status: resolved
scope: ["we:conformance-vectors/__tests__/picture-pair.write-probe.ts", "we:tests/interaction/picture-pair-held-write.spec.ts"]
dateOpened: "2026-12-25"
dateResolved: "2026-12-25"
graduatedTo: tests/interaction/picture-pair-held-write.spec.ts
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

## Delivered (2026-12-25)

The probe reports both orders of steps (web-everything#8061). It now undoes the change records from the last to the first and reads every addition as it was at that moment. The tests carry other names than the two in [A1].

- [A1] Done, order (a), a standing image put back and its address cleared at once. Browser test in we:tests/interaction/picture-pair-held-write.spec.ts: "a held address on a picture that stood there, its view put back and its address cleared, all at once, is found, though none is left". Unit tests in we:conformance-vectors/__tests__/picture-pair.write-probe.test.ts: "finds a standing image reinserted before its address becomes %j" and "finds a standing image reinserted and cleared after its removal was delivered".
- [A1] Done, order (b), a view put back and its nested paragraph emptied at once. Browser test in the same file: "a held address on a picture in a paragraph of a view that is put back and the paragraph emptied, all at once, is found, though none is left".
- Both browser tests fail with the probe as it was at 25bab6fd96, where it reports nothing.
- [A2] Not needed: neither order is a limit.
- Edge case 4: records that cannot be read make the probe throw `not settled`, never answer. Test: "answers `not settled`, and repeats nothing of the failure, when records could not be read". What the browser does not record at all is named in we:conformance-vectors/picture-pair-harness-contract.md.
