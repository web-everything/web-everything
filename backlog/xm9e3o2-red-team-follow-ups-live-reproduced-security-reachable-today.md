---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-git-hardening.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, security-reachable-today] from web-everything/web-everything#8273 (head 703362c38)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8273 (reviewed head `703362c3824d1c1efef2cf748d86f868744f1056`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/lane-git-hardening.mjs:518` — (edge-case, broken) Switching HOME retargets accepted security-file paths
   - Scenario: Pass a caller environment with HOME=/caller and a counted setting http.sslCRLFile=~/.config/git/revoked.pem to launcherPushEnv with home=/account. The setting is accepted and copied unchanged, but Git resolves it to /account/.config/git/revoked.pem instead of /caller/.config/git/revoked.pem. A push therefore uses another revocation list or fails when that file is absent. The launcher should preserve the original resolved path or refuse the setting. gpg.ssh.revocationFile has the same problem.
   - Class: live-reproduced (basis: Read-only probes using launcherPushEnv and real git config --path --get observed both settings resolving to different files before and after environment construction. This requires differing caller and account homes and a tilde-prefixed path; transport and signature verification were not exercised.)
   - Also class: security-reachable-today
   - Security class: security-reachable-today
   - Claude's re-check: demonstrated break

Operator ruling (chalbert via chat): carded. Reason: R898: 'To clarify, you may accept any human pr for now'. Judged on this head: it takes our own account's settings and a start under another home; nobody outside and no lane can bring it about. The repair stands in the next launcher request, which is live before the launcher starts anything again.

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
