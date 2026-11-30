# Frozen WEDGE-PRODUCER prep contract excerpts

Source: wedge-producer-deep-prep-2026-11-29.md, Tier DEEP, design-closed review.loop.exit.WEDGE-PRODUCER.
These are the original binding conditions, scope and Test plan, retained for the deterministic land gate.
The implementation follows the original Design ruling; this file does not change its contract.

## Binding conditions
- `buildCliDaemonEffects` and `runReviewDispatchPass` take `wedgeProducer = null`. Only `main()` builds the real one, so a null producer is byte-identical to today.
- The two staleness throws reach the daemon unwrapped (review-job.mjs:1660, review-dispatch.mjs:652). `isStaleMainRefusalMessage`, `hasStaleMainRefusal`, the log text and the `executeOwedReruns` source lines matched by the soak break stay unchanged.
- wedge-producer.mjs also exports `inspectWedgeSnapshot(path)`, which returns `{ok, errors, seqMin, seqMax, bootId, adoptedHead, ticks}`. It is built on the same schema check the writer asserts.
- Mirrors are run and must stay green, never edited. If one needs an edit, the builder stops and reports, and Scope is amended before re-dispatch.

## Scope
- we:scripts/lib/wedge-producer.mjs
- we:scripts/lib/main-staleness.mjs
- we:skills-src/conveyor/review-daemon.mjs
- we:scripts/lib/__tests__/wedge-producer.test.mjs
- we:scripts/lib/__tests__/main-staleness.test.mjs
- we:skills-src/conveyor/__tests__/review-daemon.test.mjs

## Acceptance
- Red on baseline ec640bd47f, green after, each failing on an assertion, never on an import: `warn_refusal_carries_clone_stale` and `reexec_refusal_carries_clone_reexec_required` fail on `cloneReason`. `wedge_counts_ordinary_and_recovery_dispatches` and `wedge_excludes_capacity_and_lane_skips` inject a fake recorder through `buildCliDaemonEffects`, so on baseline it sees zero calls.

## Test plan
- wedge-producer.test.mjs:
  - Classification: `started_on_job_pid`, `started_on_agent_id`, `invalid_job_pid_is_other`, `skipped_is_other`, `refused_is_other`, `clone_stale_structured`, `clone_reexec_structured`, `marker_text_without_reason_is_other`, `wrong_class_with_clone_reason_is_other`, `unclassified_throw_is_other`, `rethrows_identical_error`, `returns_identical_result`.
  - Faults, each asserting one dispatch call: `fault_before_dispatch_drops_tick`, `fault_after_success_drops_tick`, `fault_after_refusal_drops_tick`, `fault_during_publish_keeps_tick`, `fault_during_log_keeps_tick`.
  - Settle (F2): `nothing_published_before_commit`, `rejection_after_run_review_drops_once`, `on_tick_throw_drops_once`, `skipped_iteration_one_gap`, `double_settle_no_double_seq`, `sum_invariant_holds`, `zero_work_tick_recorded`, `window_caps_at_64`, `counter_cap_10000_drops`.
  - Generation: `generation_from_adopted_head_and_boot`, `adopted_at_parsed_to_ms`, `boot_head_mismatch_inactive`, `boot_evidence_missing_or_corrupt_inactive`, `adoption_change_stops_producing`, `boot_id_32_hex`, `clone_key_from_daemon_overlays`.
  - Rebuild (F6): `no_lease_is_null`, `lease_maps_all_fields`, `target_maps_to_target_head`, `adopt_only_absent_is_false`, `probe_esrch_dead`, `probe_eperm_alive`, `probe_unexpected_error_drops`, `start_time_unreadable_drops`, `pid_reuse_reported_raw`, `remote_host_drops`, `missing_heartbeat_drops`, `malformed_heartbeat_drops`, `heartbeat_identity_field_mismatch_drops` (one case per field), `unparseable_timestamp_drops`, `unreadable_state_drops`.
  - IO (F3): `inactive_without_input_dir_writes_nothing`, `dir_recreated_unobserved_clears_window`, `dir_replaced_mid_tick_drops`, `dir_replaced_during_publish_unlinks_and_clears`, `atomic_replace_fsync_order`, `snapshot_under_1mib`, `write_failure_never_fails_tick`, `schema_exact_keys`, `inspect_snapshot_ok_and_errors`.
  - In `dir_recreated_unobserved_clears_window`, no check ever sees the directory absent; only the injected inode changes.
- main-staleness.test.mjs: the two red-green tests; existing message assertions stay unchanged.
- review-daemon.test.mjs (F7): `wedge_producer_null_is_unchanged`, `wedge_counts_ordinary_and_recovery_dispatches`, `wedge_excludes_capacity_and_lane_skips`, `wedge_keeps_results_and_capacity_refunds`, `wedge_one_gap_for_skipped_tick`, `wedge_one_gap_for_rejected_run_review`, `wedge_one_gap_for_outer_tick_error`.
- Command, from a read-only we tree, waiting once: `node scripts/readiness/heavy-admission.mjs run --wait-ms=60000 -- npx vitest run scripts/lib/__tests__/wedge-producer.test.mjs scripts/lib/__tests__/main-staleness.test.mjs scripts/lib/__tests__/main-staleness-self-reexec.test.mjs scripts/lib/__tests__/review-daemon-first-pass.test.mjs skills-src/conveyor/__tests__/review-daemon.test.mjs skills-src/conveyor/__tests__/review-daemon-red-team-on-skip.test.mjs scripts/conveyor/__tests__/health-watch-core.test.mjs scripts/__tests__/proc-read-migration-74d.test.mjs scripts/__tests__/capability-dispatch-only.test.mjs scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs`.
- Then `node scripts/conveyor/soak/run.mjs break owed-ci-rerun-planned-but-never-executed`, which must exit 0 (GREEN).
