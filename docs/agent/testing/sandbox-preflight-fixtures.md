## Sandbox preflight fixtures

The preflight suite builds queue roots and checkout fixtures in a temporary directory.
Inject worker spawning, Git reads, gate execution, policy inputs, the root override and
filesystem failures. Command evidence comes from the worker JSONL transport; agent prose
is never probe evidence. Use a controlled clock for timeout and pipe-draining tests.

Resolve CLI entrypoints relative to the test module so the full file runs from a temporary
cwd. Pin detached worker homes, platform preferences and coordination roots to the fixture;
pin admission's ambient cwd as well as its explicit command cwd.

Relative pool overrides resolve from the target checkout before grants are built. Forward
the expanded absolute pool to probes, builders, resumed repairs and gates without mutating
the caller's environment. The launcher-boundary regression runs the real resolver and
filesystem probe from the worker cwd for dot paths, parent paths, spaces, normalized path
segments, home expansion and an absolute-path control; do not fabricate the reported root
from the launcher's writable grants.

Protocol v1 carries ordered `cleanupErrors`: source before destination. Test both errors
following a primary rename failure, and cleanup-only failure independently. Collision
fixtures retain existing contents and symlinks; the stale-reclaim regression injects
rename EPERM before command execution and asserts no command or green verdict.

Missing target probe scripts fail preflight even with `--gate=none`. Warn records the
failure and continues; enforce starts neither the builder nor its gate. The probe has
its own transcript and final-message file, preserving the builder thread through repairs.

Launcher suites require real `ps` access and must run outside the sandbox. Keep the
default liveness check in detached CLI fixtures; do not mock process probes to make
sandboxed runs pass. The detached metadata fixture may record a null `pidStart`.

Successful preflight transports begin with one `thread.started` carrying a nonempty string
`thread_id`, then one `turn.started`, with all item events enclosed by that start and the sole
terminal `turn.completed`. Only the known thread, turn and item transport events count as
evidence; unknown events and malformed thread envelopes refuse. The two hermetic closed-path
regressions in `codex-direct-task.test.mjs` cover transport envelopes and turn lifecycles.
A failed probe uses command status `failed` and exit 1 inside a successful
worker turn; a worker transport failure is separate evidence and must remain a rejection.

The exact probe command is accepted bare or single-quoted through `/bin/zsh -lc` and
`/bin/bash -lc`. Extra arguments, environment assignments and shell composition refuse.
Command output may begin with one tools-root `running` provenance line naming the
heavy-admission entry, an absolute root and a seven-digit hexadecimal commit prefix,
followed by the single protocol JSON result. Match the guard's emitted banner in a
producer-to-validator enforcement fixture; test LF and CRLF, spaces in the tools path,
failure diagnostics, and rejection of unrelated, malformed or repeated provenance.
