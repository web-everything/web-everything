---
bornAs: xmye7gb
kind: story
size: 3
parent: "2804"
status: open
dateOpened: "2026-08-01"
blockedBy: ["2811"]
tags: [plateau-loop, conveyor, ui-fidelity, plateau-app, slice-uifg]
---

# Required-set freeze guard (plateau-app)

The webcase rendered-yes required-set is owned independently of the build lane; a build lane cannot flip yes to pending to escape the floor.

Ruled PARK in the master plan (2026-11-22) and kept open with blockedBy #2811 instead, so it re-enters readiness when #2811 resolves.

## Ready to start (2026-12-25)

- Gets: A build job cannot mark a required screen as pending to get past the check.
- Files: plateau:tests/fidelity/real-route-conformance.ts, plateau:tests/fidelity/real-route-fidelity.test.ts
- Test: A change that turns a required yes into pending fails unless the owner of the list made it.
- Waits for: 2811, which waits for the board screen in the new shell. Who owns the list is not yet written down.
