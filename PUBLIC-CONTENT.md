# Public content (R972)

This repository is public. Choose the appropriate home before writing content.

| Tier | Content and home |
| --- | --- |
| Public | Product code, standards, generic tooling and tests, product design notes, and neutral backlog cards belong here. |
| Private ops | Handoffs, rulings, build queues, capacity data, operator preferences, and personal workflow belong in a private repository or `.operations`. |
| Never in git | Secrets, personal identity, machine names and hardware specs, home paths, private service URLs, network names and IPs, account IDs, and personal or business documents. |

Use placeholder templates such as `$HOME`, `/Users/<name>/`, `/home/example/`,
`<private-service-url>`, `<network-name>`, and `<account-id>`. Inject operational
values locally rather than committing them.

The standards privacy check scans the git-derived changed set against the merge base
with `origin/main`, including working-tree changes, in CI and no-flag runs. Explicit
`--files` paths are added to that set; flags never exclude a git-derived change.
Unchanged files are not scanned unless explicitly named. R971 blocks machine names
and paired host specs; R972 blocks newly introduced identity, path, service,
network, and account-ID patterns against the branch base. Existing R972 hits
remain visible to whole-tree audits and are not exempted. The explicit
`scripts/settings/privacy-terms-allowlist.json` records an approved test/fixture or policy path, pattern, literal matched text,
exact match and source-line hashes, and reason
for necessary synthetic test fixtures and detector definitions. Entries for ordinary
docs or backlog cards are invalid; exemptions must never hide
real operational data. Operator usernames are stored only as lowercase SHA-256 digests;
identifier and home-path tokens are checked against them on every host, including CI.
Every file is scanned in UTF-8, latin1 with NULs as separators, and UTF-16LE/BE
at both byte alignments. No encoding heuristic, density or format signature suppresses
any view; findings retain occurrence counts while duplicate decoding views are deduplicated.
Only exact tokens from a fixed placeholder list are exempt; placeholder prefixes receive no exemption.
Each line is scanned raw and with HTML entities decoded, tags replaced by spaces,
zero-width characters removed and Unicode NFKC normalisation applied.
Exemptions for normalised findings use the raw committed source line. Gzip/zlib
payloads (including raw deflate) are inspected recursively through eight layers with a cumulative
32 MiB inflated-size cap; malformed nested wrappers or depth/size limits block with
`uninspectable-compressed`. Repair the payload or request an exact-context policy exemption.
Every file is scanned regardless of magic
headers, format or extension; only matching patterns produce findings. Synthetic false
positives require an approved exact-context allowlist entry. Host specs include nearby CPU and RAM figures in either order.
Identity hashes are checked against whole tokens, dot/dash/underscore joins and individual sub-tokens.
Policy, baseline, and identity validation always run, including with an empty file selection.
Privacy failures remain blocking under every combination of `--scope`, `--local`, and `--files`, including failures to read policy or baseline evidence.
Pattern checks support human review; they cannot classify
every secret, identity, or personal document.

Do not rewrite history unless a secret leaks. If one does, rotate or revoke it
and arrange the necessary history cleanup.

## Runtime host defaults (R972)

Runtime code that needs a host path derives it from the home folder (`os.homedir()`, `os.path.expanduser("~")`) or reads it from host configuration, after any environment override; a host-specific value that cannot be derived (such as CI runner roots) lives only in host configuration, and when such a value is missing, a measurement or state-reading operation reports the result as unmeasured or as a probe error, never a committed literal or a silent default. Configuration inspection may still report a degraded budget with exit 0 (`forge-disk-budget.mjs --json`).

## Threat model (R984)

The check guards against accidental leaks: plain text and common encodings (URL, base64, JSON-escaped). Deliberate obfuscation is out of scope, such as compressed or concatenated streams, split or concatenated strings, and other encoder tricks. It runs on changed files only; existing hits are cleaned up in follow-up batches.

## Full-tree scan (R972)

`node scripts/privacy-fulltree.mjs --commit C --trusted T` provides complete-tree
evidence independently of the changed-file standards check. Enforcement activation
requires a green main inventory and server rules requiring the GitHub Actions check
and pinning the `privacy-fulltree` workflow to main; rollout and existing-hit cleanup are separate work.

1. **Revisions.** `C` is `github.sha`: the PR test merge commit, merge-group head,
   or main head for push/schedule. `T = git merge-base C origin/main`. Both must be
   full 40-hex SHAs. Code, patterns and base policy normally come from `T`. HEAD must
   equal `T`, tracked files must be clean, and `T` must be an ancestor of `C`;
   otherwise refuse with `untrusted-revision`.
   PR and merge-group callers must supply `--base-ref origin/main`; the scanner
   resolves that local ref and recomputes the merge base, refusing
   `untrusted-revision` if it differs from `T` or cannot be resolved. Main
   push/schedule callers may omit the flag and use `T == C`. The caller must
   obtain the base ref and scanner from trusted infrastructure; candidate code
   cannot establish its own trust by supplying this flag.
   **Identity rule.** The scanner trusts only the ids `C` and `T` and Git's
   answers on ancestry and checkout state. Every byte it judges (tree listings,
   code, policy and content) is bound to `C` or `T` by its Git object hash
   before it is judged, and every name it compares is the exact byte string,
   never a lossy text form.
2. **Enumeration.** Every NUL-delimited `git ls-tree -r -z --full-tree C` record
   counts in `entries`. Modes `100644`/`100755` with type `blob` are scanned as
   bytes; `120000 blob` is scanned as link-target text, never followed. These count
   in `blobEntries`. A `160000 commit` gitlink counts in `gitlinks`, is never
   requested or resolved, and produces `unscannable-gitlink` (exit 1).
   Any other mode/type pair refuses with `unknown-entry`. One `git cat-file --batch`
   process reads blobs by their enumerated oid and reads policy/code evidence.
   Missing objects, wrong oids/types, truncated replies and replies whose
   bytes do not hash to the requested oid refuse with `missing-object`.
   The same process reads the commit objects of `C` and `T`; each listing
   must rebuild to the tree oid its commit names, otherwise refuse with
   `incomplete-enumeration`. `blobsRead` must equal `blobEntries`, and
   `blobEntries + gitlinks` must equal `entries`; otherwise refuse with
   `incomplete-enumeration`. Zero entries refuses with `empty-tree` (SHIP-CKL-027).
3. **Limits.** The maximums are 200,000 entries, 64 MiB per blob, 2 GiB of candidate
   content and 45 minutes (`--budget-ms`, default 2,700,000). CLI limits
   `--max-entries`, `--max-blob-bytes` and `--max-total-bytes` may lower these
   ceilings. Exceeding a limit gives `incomplete:<limit>` and exit 2, with
   `unreadEntries` counting unread blob entries. No entry is silently skipped
   (SHIP-CKL-031). Operators must inspect the full inventory and arrange a
   separately reviewed capacity/policy change or repair; incomplete evidence
   never authorizes publication.
4. **Scan.** Every blob passes to
   `scanText(bytes, { path, allowlist, operatorUsername: '' })`; every path is
   also scanned as text, with categories prefixed `path:`. Every hit counts: `count` is the number of hits `scanText` reports for that path and category.
   No baseline subtraction or `introducedFindings` is permitted.
5. **Exemptions.** Only the existing exact-context `loadAllowlist`/`scanText`
   rules apply: approved path class, pattern, literal match and match/line
   SHA-256 (including `uninspectable-compressed`). Trusted entries apply to
   every path. Entries present only in the candidate policy exempt nothing,
   including hits in the policy file itself. They take effect once merged,
   when they are part of `T`. A change that adds an exemption therefore
   reports its own new hits and needs review. Operator identity digests are
   the union of both policies. Missing, unreadable or invalid policy at either
   revision refuses with `policy-unavailable`; policy bytes must be valid
   UTF-8. A path whose bytes are not valid UTF-8 has no name, so no exemption
   applies to it. Labels, commit text and candidate
   pattern/scanner edits never exempt content.
6. **Output.** Exactly one `schema: privacy-fulltree.v1` inventory JSON line goes
   to stdout before every exit, including early refusals with zero counts. It
   records `commit`, `trusted`, `trustedCode` (oids at `T` for this script and
   `scripts/lib/privacy-terms.mjs`), `policy` (`trusted` and `candidate` policy
   oids, null when unavailable), `entries`, `blobEntries`, `gitlinks`,
   `blobsRead`, `bytes`, `unreadEntries`, `inventorySha256`, `findings`
   (`{ path, category, count }`), `incomplete` reason codes and `result`.
   The digest hashes each `<mode> <oid>\t<path>\0` record in ls-tree order.
   `trustedCode` names the code that runs: before reading any policy or content
   blob, the scanner computes the Git blob oid of the bytes of its own file and
   of the `scripts/lib/privacy-terms.mjs` file it imports, as read from disk,
   and refuses with `untrusted-code` unless each equals its `trustedCode` oid.
   Paths are literal only if printable ASCII and their own path scan, run
   without exemptions, has no hit; otherwise use `sha256:<hex of path bytes>`. Match/line text, line numbers,
   decoded views and error messages never reach stdout, stderr or inventory.
   Stderr contains fixed reason codes only. All child processes are bounded,
   killed on refusal/deadline and awaited before returning.
7. **Status.** Any incomplete reason gives exit 2 and `result: incomplete`,
   even alongside findings. Otherwise findings give exit 1 and `result: fail`.
   Only a nonempty, fully scanned tree with no findings gives exit 0 and
   `result: pass`. Skipped, cancelled and absent runs never count as success
   (SHIP-CKL-028).
