## Daemon soak IO-default coverage contract

**Daemon soak IO-default coverage contract:** Every daemon-reachable exported IO default that reads gh, git or filesystem state must select all merge-group soak shards when changed alone, and every soak break child must execute with hermetic test defaults.

The merge-group scope is the union of the anchored legacy pattern and the derived
closure. Pull requests defer soak execution to the merge queue; main pushes and
manual dispatches run all eight shards. The replay gate also consumes the legacy
pattern, so widening it requires break evidence or a truthful waiver for a fix.

Discover execution roots from tracked executables, package commands, service and
installer definitions and wrappers. Do not infer that an executable is a one-shot
from its name. Follow local imports, re-exports and launch targets across repository
directories. The independent inventory uses the TypeScript syntax tree rather than
the production literal scanner. It conservatively retains an effectful module's
exports, including lazy returned readers and transitive helper defaults. Injected-only
effects and unreachable modules are negative controls in a fully static fixture.

Computed imports, dynamic requires, reflection and unresolved aliases widen the
production closure to every possible repository source target. The inventory makes
the same conservative choice independently when a reachable computed loader can
name arbitrary repository code. Its output prints the discovered roots, candidate
paths and legacy/derived selection mechanism; this output is the current inventory,
not a maintained roster. Unresolved local dependencies or aliases in the independent
audit fail with path, location, construct and reason. File/byte bounds and unreadable
evidence request all shards, with an operator diagnostic requiring evidence inspection.

Compare against both the current and contribution-base trees. A deletion or move
that removes the final import is invisible to a head-only closure. Keep
`--no-renames` on the contribution diff. Base reconstruction uses bounded local Git
and archive extraction in a temporary directory; no base-tree code executes.

Breaks set both `WE_UNDER_TEST=1` and `WE_TEST_HERMETIC=1` at the scenario boundary.
The red-green launcher also sets them on both children. Remove the shared hermetic
GitHub credential/binary keys and personal-auth routing overrides, and place home,
configuration and state directories in a private temporary root. Restore the caller's
environment and remove that root after the scenario. Normal daemon execution does
not enter this harness boundary. Explicitly injected readers retain their identity.
Preserve `WE_HERMETIC_VIOLATIONS_DIR` and test attribution across that boundary so
caught child shim refusals remain visible to the parent's `afterEach` enforcement.
The contribution-base Git exemption pins both the two-site count and the reviewed
`merge-base --all` / `archive --format=tar` commands; replacing them with pushes must fail.

The child regression copies tracked runtime bytes into a local Git fixture and
instruments the real `red-team-skip-never-settles` scenario to observe its environment
and call the production visibility default. A marker-free parent carries a hostile
binary override but no credentials. Removing only the default's test predicate must
reach the temporary PATH sentinel and fail. The guarded child must make zero calls.
Repeat through the real red-green launcher. Missing imports are fixture failures,
never red evidence. All tests run through heavy admission, including the final
related selection and a second run of new files from an unrelated temporary cwd.

Proposed delivery title: `fix(soak): cover daemon IO defaults and isolate break children`.

soak-waiver: the existing real red-team-skip break and its direct/launcher child tests exercise this IO-default isolation; no new daemon scenario is introduced.
