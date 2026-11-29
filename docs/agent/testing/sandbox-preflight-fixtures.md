## Sandbox preflight fixtures

The preflight suite builds queue roots and checkout fixtures in a temporary directory.
Inject worker spawning, Git reads, gate execution, policy inputs, the root override and
filesystem failures. Command evidence comes from the worker JSONL transport; agent prose
is never probe evidence. Use a controlled clock for timeout and pipe-draining tests.

Resolve CLI entrypoints relative to the test module so the full file runs from a temporary
cwd. Pin detached worker homes, platform preferences and coordination roots to the fixture;
pin admission's ambient cwd as well as its explicit command cwd.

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

Successful preflight transports include one identified command completion and a terminal
`turn.completed`. A failed probe uses command status `failed` and exit 1 inside a successful
worker turn; a worker transport failure is separate evidence and must remain a rejection.
