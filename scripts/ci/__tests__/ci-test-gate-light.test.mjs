// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import raw from '../../../.github/workflows/ci.yml?raw';

const { jobs } = yaml.load(raw);
const required = ['changes', 'test-shard', 'integration', 'standards', 'coverage-merge', 'host-paths'];

function runGate({ light = 'false', tier = '', event = 'pull_request', spec = 'skipped', results = {} } = {}) {
  const values = Object.fromEntries(required.map((name) => [`needs.${name}.result`, results[name] ?? 'success']));
  values['needs.changes.outputs.light'] = light;
  values['needs.changes.outputs.tier'] = tier;
  values['needs.spec-tests.result'] = spec;
  values['github.event_name'] = event;
  const step = jobs.test.steps.find((s) => s.run);
  expect(step).toBeDefined();
  const script = step.run.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expr) => {
    if (!(expr in values)) throw new Error(`Unmodelled gate expression: ${expr}`);
    return values[expr];
  });
  const cwd = mkdtempSync(join(tmpdir(), 'spec-gate-'));
  try {
    const r = spawnSync('/bin/bash', ['-e', '-c', script], { cwd, env: { PATH: '', HOME: cwd }, encoding: 'utf8', timeout: 3000, maxBuffer: 1024 * 1024 });
    expect(r.error).toBeUndefined();
    return r.status;
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

describe('ci.yml lightweight required test gate', () => {
  it('keeps the test status name, all dependencies, and !cancelled guard', () => {
    expect(jobs.test.name ?? 'test').toBe('test');
    expect([...jobs.test.needs].sort()).toEqual([...required, 'spec-tests'].sort());
    expect(jobs.test.if).toBe('${{ !cancelled() }}');
  });

  it('has one blocking shell gate and one advisory timing action, with no checkout, setup-node, install, or FUI work', () => {
    expect(jobs.test.steps).toHaveLength(2);
    const [step, diagnostic] = jobs.test.steps;
    expect(step.name).toBe('Gate on shard results');
    expect(step.uses).toBeUndefined();
    expect(step.run).toBeTypeOf('string');
    expect(step.if).toBeUndefined();
    expect(step['continue-on-error']).toBeUndefined();
    expect(jobs.test['continue-on-error']).toBeUndefined();
    expect(diagnostic.name).toBe('PR shards finish below 1050 seconds with no new failures');
    expect(diagnostic.uses).toBe('actions/github-script@f28e40c7f34bde8b3046d885e986cb6290c5673b');
    expect(diagnostic.run).toBeUndefined();
    expect(diagnostic.if).toBe("${{ always() && github.event_name == 'pull_request' && needs.changes.outputs.light != 'true' }}");
    expect(diagnostic['continue-on-error']).toBe(true);
    expect(JSON.stringify(jobs.test)).not.toMatch(/actions\/(?:checkout|setup-node)|npm ci|frontierui|coverage:merge|check:standards|lint-host-paths/);
    for (const name of [...required, 'spec-tests']) expect(step.run).toContain(`needs.${name}.result`);
  });

  it('accepts a full run only when every required job succeeded', () => {
    expect(runGate()).toBe(0);
  });

  describe.each(required)('%s result fails closed', (name) => {
    it.each(['failure', 'skipped', 'cancelled', '', 'unknown'])('rejects %j on a full run', (result) => {
      expect(runGate({ results: { [name]: result } })).not.toBe(0);
    });
  });

  it('accepts light runs with skipped shards and coverage merge', () => {
    expect(runGate({ light: 'true', results: { 'test-shard': 'skipped', 'coverage-merge': 'skipped' } })).toBe(0);
  });

  describe.each(['changes', 'integration', 'standards', 'host-paths'])('%s remains required on light runs', (name) => {
    it.each(['failure', 'skipped', 'cancelled', '', 'unknown'])('rejects %j before any light-path early return', (result) => {
      expect(runGate({ light: 'true', results: { [name]: result, 'test-shard': 'skipped', 'coverage-merge': 'skipped' } })).not.toBe(0);
    });
  });

  it.each(['', 'false', 'unknown'])('light=%j does not excuse skipped shards or missing coverage', (light) => {
    for (const name of ['test-shard', 'coverage-merge']) expect(runGate({ light, results: { [name]: 'skipped' } })).not.toBe(0);
  });

  describe.each(['pull_request', 'merge_group', 'push', 'workflow_dispatch'])('spec tier event=%s', event => {
    it.each(['', 'spec', 'standards', 'unknown'])('fails closed for every tier=%j, light and spec result combination', tier => {
      const events = { spec: ['pull_request'], standards: ['pull_request', 'merge_group'] };
      for (const light of ['true', 'false', '', 'unknown']) {
        for (const spec of ['success', 'failure', 'cancelled', 'skipped', '', 'unknown']) {
          const valid = tier === '' ? spec === 'skipped'
            : Boolean(events[tier]?.includes(event)) && light === 'true' && spec === 'success';
          expect(runGate({ tier, light, spec, event }), `${tier}/${light}/${spec}/${event}`).toBe(valid ? 0 : 1);
        }
      }
    });
  });

  it('accepts successful spec tests with skipped unit shards and coverage merge', () => {
    expect(runGate({ tier: 'spec', light: 'true', spec: 'success', results: { 'test-shard': 'skipped', 'coverage-merge': 'skipped' } })).toBe(0);
    expect(jobs.test.steps[0].run).toContain('::error::Spec tests did not succeed.');
  });

  it.each(['changes', 'integration', 'standards', 'host-paths'])('%s remains blocking before the spec and standards returns', name => {
    for (const result of ['failure', 'skipped', 'cancelled', '', 'unknown']) {
      for (const tier of ['spec', 'standards']) {
        expect(runGate({ tier, light: 'true', spec: 'success', results: { [name]: result } })).toBe(1);
      }
    }
  });
});

describe('ci.yml parallel coverage merge and host-path jobs', () => {
  it('uses seventeen unit groups and sixteen coverage shards', () => {
    expect(jobs['test-shard'].strategy.matrix.shard).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
    const steps = jobs['test-shard'].steps;
    const covered = steps.find((s) => s.name?.startsWith('Unit suite shard'));
    const nocov = steps.find((s) => s.name?.startsWith('Unit suite no-coverage group'));
    const count = jobs['test-shard'].strategy.matrix.shard.length - 1;
    expect(covered.name).toContain(`\${{ matrix.shard }}/${count}`);
    expect(covered.run).toContain(`--shard=\${{ matrix.shard }}/${count}`);
    expect(covered.if).toMatch(/matrix\.shard != 17\b/);
    expect(nocov.if).toMatch(/matrix\.shard == 17\b/);
    expect(nocov.run).toContain('--group=nocov --shard=1/1');
    expect(JSON.stringify(steps)).not.toMatch(/matrix\.shard\s*(?:==|!=)\s*5\b/);
    const merge = jobs['coverage-merge'];
    expect(merge).toBeDefined();
    const command = merge.steps.find((s) => s.run?.includes('coverage:merge')).run;
    expect(command).toContain(`--expect=${count}`);
    expect(command).toContain('coverage-shards --threshold=80');
  });

  it('uses scope-selected soak shards with a fixed twelve-shard total', () => {
    const soak = jobs['soak-shard'];
    // Scope selects the matrix; changes supplies the exact-SHA merge-queue reuse decision.
    expect([...soak.needs].sort()).toEqual(['changes', 'daemon-soak-scope']);
    expect(soak.strategy.matrix.shard).toBe('${{ fromJSON(needs.daemon-soak-scope.outputs.shards) }}');
    expect(jobs['daemon-soak-scope'].outputs.shards).toBe('${{ steps.scope.outputs.shards }}');
    const scope = jobs['daemon-soak-scope'].steps.find(step => step.id === 'scope').run;
    expect(scope).toContain("echo 'shards=[1,2,3,4,5,6,7,8,9,10,11,12]' >> \"$GITHUB_OUTPUT\"");
    expect(scope).toContain("echo 'shards=[1]' >> \"$GITHUB_OUTPUT\"");
    const command = soak.steps.find(step => step.run?.includes('npm run test:soak:shard')).run;
    expect(command).toContain('npm run test:soak:shard -- --shard=${{ matrix.shard }}/12');
  });

  it('merges only after successful full-run shards, using npm without FUI', () => {
    const merge = jobs['coverage-merge'];
    expect(merge).toBeDefined();
    expect([...merge.needs].sort()).toEqual(['changes', 'test-shard']);
    expect(merge.if).toBe("${{ !cancelled() && needs.changes.outputs.light != 'true' }}");
    expect(merge.steps.some((s) => s.run?.includes('needs.test-shard.result') && s.run.includes('success') && /exit [12]/.test(s.run))).toBe(true);
    const checkout = merge.steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout).toBeDefined();
    expect(checkout.with?.['fetch-depth'] ?? 1).toBe(1);
    const setup = merge.steps.find((s) => s.uses?.startsWith('actions/setup-node@'));
    expect(setup.with['node-version']).toBe(22);
    expect(setup.with.cache).toBe('npm');
    expect(merge.steps.some((s) => s.run === 'npm ci' && s['working-directory'] === 'web-everything')).toBe(true);
    expect(JSON.stringify(merge)).not.toMatch(/frontierui|build:tools/);
    const download = merge.steps.find((s) => s.uses?.startsWith('actions/download-artifact@'));
    expect(download.with).toMatchObject({ pattern: 'coverage-shard-*', path: 'web-everything/coverage-shards' });
  });

  it('runs host-path checks independently with a shallow checkout', () => {
    const host = jobs['host-paths'];
    expect(host).toBeDefined();
    expect(host.needs).toBeUndefined();
    const checkout = host.steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout).toBeDefined();
    expect(checkout.with?.['fetch-depth'] ?? 1).toBe(1);
    expect(host.steps.some((s) => s.run?.includes('node scripts/lint-host-paths.mjs'))).toBe(true);
    expect(jobs.standards.steps.some((s) => s.run?.includes('npm run check:standards'))).toBe(true);
  });
});
