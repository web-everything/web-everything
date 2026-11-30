/** Presence gate for the promises called out in PR #7665. Parse test definitions,
 * not grep hits: a name in a comment or this checklist is not an executed test.
 * The original build prep is not in this checkout. Keep the reviewed requirements
 * as a minimum, and also read the prep's Test plan/Scope if it is restored.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { parse } from 'acorn';

// Keep filesystem URLs out of Vite's browser asset URL transformation.
const read = path => readFileSync(new NodeURL(`../../../${path}`, import.meta.url), 'utf8');
const TEST_FILES = ['scripts/lib/__tests__/wedge-producer.test.mjs',
  'scripts/lib/__tests__/main-staleness.test.mjs', 'skills-src/conveyor/__tests__/review-daemon.test.mjs'];
const REQUIRED_TESTS = [
  'warn_refusal_carries_clone_stale', 'reexec_refusal_carries_clone_reexec_required',
  'writes_v1_snapshot_and_inspects_bounds', 'started_on_job_pid', 'started_on_agent_id',
  'skipped_is_other', 'refused_is_other', 'wrong_class_with_clone_reason_is_other',
  'reexec_is_refused', 'reconcile_failed_drops_tick', 'repo_error_drops_tick', 'lease_lost_drops_tick',
  'skipped_result_drops_tick', 'unsettled_tick_consumes_one_gap', 'pending_dispatch_drops_tick_without_polluting_next',
  'generation_change_clears_window', 'generation_change_during_tick_drops_once', 'restart_has_new_boot_id',
  'window_is_64_ticks_and_overlaps', 'gap_window_expires_old_ticks', 'rebuild_projection_is_bounded_and_fail_closed',
  'off_period_clears_window_and_never_creates_directory', 'dir_recreated_unobserved_clears_window',
  'write_failure_never_fails_tick', 'rename_failure_cleans_temp_and_recovers_without_old_window',
  'inspector_rejects_oversize_and_malformed_snapshot', 'wedge_producer_null_is_unchanged',
  'wedge_keeps_results_and_capacity_refunds', 'wedge_counts_ordinary_and_recovery_dispatches',
  'wedge_excludes_capacity_and_lane_skips',
  'wedge_excludes_capacity_skips', 'wedge_excludes_lane_skips', 'wedge_one_gap_for_skipped_tick',
  'wedge_one_gap_for_rejected_run_review', 'wedge_one_gap_for_outer_tick_error', 'on_tick_throw_drops_once',
];
const REQUIRED_EXPORTS = ['createWedgeProducer', 'inspectWedgeSnapshot'];
const tree = source => parse(source, { ecmaVersion: 2021, sourceType: 'module', allowAwaitOutsideFunction: true });
function visit(node, fn) {
  if (!node || typeof node !== 'object') return;
  fn(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => visit(child, fn));
    else if (value && typeof value === 'object') visit(value, fn);
  }
}
function testNames(source) {
  const names = new Set();
  visit(tree(source), node => {
    if (node.type !== 'CallExpression') return;
    if (['it', 'test'].includes(node.callee?.name) && typeof node.arguments[0]?.value === 'string') names.add(node.arguments[0].value);
    const each = node.callee;
    if (each?.type === 'CallExpression' && each.callee?.property?.name === 'each'
      && ['it', 'test'].includes(each.callee.object?.name) && node.arguments[0]?.value === '%s') {
      for (const row of each.arguments[0]?.elements ?? []) {
        const name = row?.elements?.[0]?.value ?? row?.value;
        if (typeof name === 'string') names.add(name);
      }
    }
  });
  return names;
}
function exportNames(source) {
  return new Set(tree(source).body.filter(n => n.type === 'ExportNamedDeclaration')
    .flatMap(n => [n.declaration?.id?.name, ...(n.declaration?.declarations ?? []).map(d => d.id?.name),
      ...(n.specifiers ?? []).map(s => s.exported?.name)]).filter(Boolean));
}
const missing = (required, actual) => required.filter(name => !actual.has(name));
const sectionNames = (text, heading) => {
  const section = text.split(/^## /m).find(s => s.startsWith(`${heading}\n`) || s.startsWith(`${heading} `)) ?? '';
  return [...section.matchAll(/`([A-Za-z][A-Za-z0-9_]*)(?:\([^`]*\))?`/g)].map(m => m[1]);
};

describe('wedge delivery contract gate', () => {
  it('requires_reviewed_test_names_and_scope_exports_in_the_tree', () => {
    const prep = new NodeURL('../../../wedge-producer-deep-prep-2026-11-29.md', import.meta.url);
    const text = existsSync(prep) ? readFileSync(prep, 'utf8') : '';
    const tests = new Set(TEST_FILES.flatMap(file => [...testNames(read(file))]));
    expect(missing([...REQUIRED_TESTS, ...sectionNames(text, 'Test plan')], tests)).toEqual([]);
    const scope = sectionNames(text, 'Scope exports');
    expect(missing([...REQUIRED_EXPORTS, ...(scope.length ? scope : sectionNames(text, 'Scope'))],
      exportNames(read('scripts/lib/wedge-producer.mjs')))).toEqual([]);
  });
  it('presence_gate_rejects_comment_only_tests_and_missing_exports', () => {
    expect(missing(['skipped_is_other'], testNames('// it("skipped_is_other", () => {});'))).toEqual(['skipped_is_other']);
    expect(missing(['inspectWedgeSnapshot'], exportNames('function inspectWedgeSnapshot() {}'))).toEqual(['inspectWedgeSnapshot']);
    expect([...testNames("it.each([['skipped_is_other', {}]])('%s', () => {});")]).toEqual(['skipped_is_other']);
    expect(sectionNames('## Test plan\n- `first_test`\n- `second_test`\n## Scope\n- `ignored`', 'Test plan'))
      .toEqual(['first_test', 'second_test']);
  });
});
