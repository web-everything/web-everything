## Daemon soak IO-default coverage contract

Prep scope amendment (MQ-SOAK-SCOPE-ON-IO-DEFAULTS fix round): include
`scripts/lib/repo-scan-tests.mjs` to retire the removed repository inventory scanner
and `scripts/push-gate-allowlist.json` to remove the selector’s obsolete Git exemptions.

**Daemon soak IO-default coverage contract:** Every daemon-reachable exported IO default that reads gh, git or filesystem state must select all merge-group soak shards when changed alone, and every soak break child must execute with hermetic test defaults.

This release always selects all shards for non-error input: the inert set ships empty. Admitting a docs prefix is a later reviewed change with an audited, written account of runtime consumers.

Narrowing is limited to lowercase ASCII docs markdown outside `docs/agent/`,
under a literally matched prefix in `scripts/conveyor/soak/inert-docs.json`.
Admission requires an explicit written audit of indirect consumers, aliases, binary
consumers and repository enumeration. Text searches alone cannot establish inertness.
“Unrelated source changes select [1]” is a separate later step with its own design.

The legacy daemon grep remains an independent OR, including the anchored review-job
path. Pull requests defer soak execution to the merge queue; main pushes and manual
dispatches run all eight shards. The replay gate continues to consume the legacy pattern.
The workflow extracts legacy paths directly from its bounded NUL-framed raw diff
using shell builtins, independently of the head selector's `--paths` output.
Changes under `scripts/conveyor/soak/` or `.github/`, or to
`scripts/lib/daemon-soak-scope.mjs`, force all shards before running the selector
or its self-test.
Only `actions/checkout` runs before `id: scope`; the blobless main history fetch
comes after the guard. Missing shallow
history, malformed framing, excess records and tool errors also force all shards.
Narrowing requires the inline self-test before the selector; the unconditional
self-test after scope also covers full runs.

CI validates the active event's two 40-hex SHAs, then bounds `merge-base --all` to
10 seconds and 1,024 bytes, requiring exactly one 40-hex line. Its single raw NUL
diff compares that merge base with the event head using `--no-renames --no-abbrev`.
A failed or oversized diff selects all shards before any path extraction. The
selector caps reading at byte 262,145 and accepts at most 1,000 strictly framed
records. Invalid UTF-8, delimiters, paths, statuses, modes or filesystem evidence
select all shards with a named reason. Both trees must contain non-executable regular
files, except regular additions/deletions. Every existing ancestor must lstat as a
real directory; leaves must be regular files, or absent for deletions. No repository
source analysis or historical tree reconstruction is performed.

Breaks set both `WE_UNDER_TEST=1` and `WE_TEST_HERMETIC=1` at the scenario boundary.
The red-green launcher also sets them on both children. Remove the shared hermetic
GitHub credential/binary keys and personal-auth routing overrides, and place home,
configuration and state directories in a private temporary root. Restore the caller's
environment and remove that root after the scenario. Normal daemon execution does
not enter this harness boundary. Explicitly injected readers retain their identity.
Preserve `WE_HERMETIC_VIOLATIONS_DIR` and test attribution across that boundary so
caught child shim refusals remain visible to the parent's `afterEach` enforcement.
The selector has no subprocess calls or Git command exemptions.

The child regression copies tracked runtime bytes into a local Git fixture and
instruments the real `red-team-skip-never-settles` scenario to observe its environment
and call the production visibility default. A marker-free parent carries a hostile
binary override but no credentials. Removing only the default's test predicate must
reach the temporary PATH sentinel and fail. The guarded child must make zero calls.
Repeat through the real red-green launcher. Missing imports are fixture failures,
never red evidence. All tests run through heavy admission, including the final
related selection and a second run of new files from an unrelated temporary cwd.
Admission sets the child cwd to the selected repo. For a temporary-cwd proof,
change directory inside the admitted shell command; changing only the admission
process's cwd still runs the child in the repo.

Proposed delivery title: `fix(soak): cover daemon IO defaults and isolate break children`.

soak-waiver: the existing real red-team-skip break and its direct/launcher child tests exercise this IO-default isolation; no new daemon scenario is introduced.
