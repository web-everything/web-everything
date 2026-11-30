## Remote routing: git-needing tests and retired hosts

- **Transitive git rule (bundle path).** On the bundle transport, a selected test needs git when it, or any local module it reaches through relative imports, is a git module. A git module has a git executable literal and reaches `child_process`, either itself or through its own relative imports. When the scan cannot prove this either way, the selection is unproven, so it ships the bundle.
- **Retired-host release rule.** A slot marker is released only when its remote run is proven finished. For a host on the declared retired list, the proof requires that the operator declared that distinct machine decommissioned, the marker's run started before the decommission time, and the marker's local owner is provably gone. Telemetry is never read and SSH is never attempted for a retired alias.
- **Local-only exception.** Briefs do not pass `--local` to heavy-admission or verify. The only exception is a brief that names a local-only proof.
