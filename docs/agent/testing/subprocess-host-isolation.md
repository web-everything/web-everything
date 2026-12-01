## Isolating subprocess host evidence

A fake `HOME` does not redirect `os.userInfo().homedir`. Native Node children
also do not inherit Vitest's patched builtins. CLI fixtures that exercise
account-home policy readers must preload a fixture-owned `userInfo` replacement
and call `syncBuiltinESMExports()`. Use
`scripts/__tests__/fixtures/node-home-env.mjs`; preserve the fixture's other
preload instrumentation when composing it. Never redirect production account-home
resolution to an environment variable to accommodate a test.

Resolve repository entrypoints relative to the test module, not `process.cwd()`:
selected files must run when the admitted runner starts in a temporary directory.
For queue tests with `env: {}`, inject `hostAdmission`; for remote-slot tests,
inject `hostOverloaded` and `loadPerCore`. An empty environment does not mean an
idle host. Keep explicit overload fixtures able to override these defaults.

Directory-event unit cases can inject `watchDir` to deliver a change callback
without depending on the host filesystem's event latency. Keep the real filesystem
smoke separately, and retain the long stat-poll interval so polling cannot satisfy
the event-path assertion.
