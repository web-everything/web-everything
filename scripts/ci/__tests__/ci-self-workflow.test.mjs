// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import yaml from 'js-yaml';

// Contract for the manual CI self-test (batch-5 item 4): ci-self.yml calls the dispatched branch's own
// ci.yml so a workflow edit can be proven before it merges. Parses YAML, never greps substrings.
const dir = new URL('../../../.github/workflows/', import.meta.url);
const load = (f) => yaml.load(readFileSync(new URL(f, dir), 'utf8'));
const REQUIRED = ['test', 'smoke', 'daemon-soak'];
const triggers = (doc) => {
  const on = doc.on ?? doc[true];
  return typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on ?? {});
};

describe('ci-self.yml', () => {
  it('exists', () => {
    expect(existsSync(new URL('ci-self.yml', dir))).toBe(true);
  });

  it('triggers only on manual dispatch', () => {
    expect(triggers(load('ci-self.yml'))).toEqual(['workflow_dispatch']);
  });

  it('has exactly two jobs: the local ci.yml and the pnpm rehearsal', () => {
    const { jobs } = load('ci-self.yml');
    expect(Object.keys(jobs)).toEqual(['self', 'pnpm-rehearsal']);
    expect(jobs.self.uses).toBe('./.github/workflows/ci.yml');
    expect(jobs.self.steps).toBeUndefined();
  });

  it('the pnpm rehearsal has no secret, no permission of its own and no way to hide a failure', () => {
    const job = load('ci-self.yml').jobs['pnpm-rehearsal'];
    expect(Object.keys(job).sort()).toEqual(['runs-on', 'steps', 'strategy', 'timeout-minutes']);
    expect(JSON.stringify(job)).not.toMatch(/secrets|github\.token|GITHUB_TOKEN/);
    for (const step of job.steps) {
      expect(step['continue-on-error']).toBeUndefined();
      expect(step.env).toBeUndefined();
    }
    expect(job.steps[0].with['persist-credentials']).toBe(false);
  });

  it('the pnpm rehearsal sets pnpm up directly before a frozen install, with and without install scripts', () => {
    const { steps, strategy } = load('ci-self.yml').jobs['pnpm-rehearsal'];
    expect(strategy.matrix).toEqual({ flags: ['', '--ignore-scripts --ignore-pnpmfile'] });
    expect(steps.map((s) => s.run ?? s.uses)).toEqual([
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'sh scripts/ci/fetch-main-history.sh',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'node scripts/ci/setup-pnpm.mjs',
      'pnpm install --frozen-lockfile ${{ matrix.flags }}',
      'npx --no-install vitest run scripts/ci/__tests__/setup-pnpm.test.mjs scripts/__tests__/apply-review-request.test.mjs scripts/__tests__/drain-verdict.test.mjs scripts/lib/__tests__/merge-gate-ci.test.mjs',
      'npm run check:standards',
    ]);
    // Standards is the only step that needs main's history, so both run in the same half of the matrix.
    expect(steps.filter((s) => s.if).map((s) => [s.run, s.if])).toEqual([
      ['sh scripts/ci/fetch-main-history.sh', "${{ matrix.flags == '' }}"],
      ['npm run check:standards', "${{ matrix.flags == '' }}"],
    ]);
  });

  it('the pnpm rehearsal fetches as little as ci.yml does, and a hanging fetch leaves time for the checks', () => {
    const { steps, 'timeout-minutes': limit } = load('ci-self.yml').jobs['pnpm-rehearsal'];
    const standards = load('ci.yml').jobs.standards.steps.find((s) => s.with?.path === 'web-everything');
    expect(steps[0].with).toEqual({ 'fetch-depth': 50, 'persist-credentials': false });
    expect(steps[0].with['fetch-depth']).toBe(standards.with['fetch-depth']);
    // Checkout, main's history, Node, pnpm, install: every step that uses the network. The two checks have the rest.
    const own = steps.map((s) => s['timeout-minutes']);
    expect(own).toEqual([3, 4, 1, 2, 2, undefined, undefined]);
    expect(limit).toBe(15);
    expect(limit - own.slice(0, 5).reduce((a, b) => a + b)).toBeGreaterThanOrEqual(3);
  });

  it('never shadows a required check name (job id or display name)', () => {
    const { jobs } = load('ci-self.yml');
    for (const [id, job] of Object.entries(jobs)) {
      expect(REQUIRED).not.toContain(id);
      expect(REQUIRED).not.toContain(job.name);
    }
  });

  it('grants read permissions, passes only FUI_READ_TOKEN (never inherit, never the fleet key), and is unconditional', () => {
    const doc = load('ci-self.yml');
    // A called workflow cannot hold more than its caller grants: ci.yml's `changes` and `test` jobs ask for
    // pull-requests: read and actions: read, so a contents-only caller fails at startup (startup_failure).
    expect(doc.permissions).toEqual({ contents: 'read', 'pull-requests': 'read', actions: 'read' });
    expect(doc.jobs.self.secrets).toEqual({
      FUI_READ_TOKEN: '${{ secrets.FUI_READ_TOKEN }}',
    });
    expect(doc.jobs.self.if).toBeUndefined();
    expect(doc.jobs.self['continue-on-error']).toBeUndefined();
    expect(doc.concurrency).toBeUndefined();
  });

  it('ci.yml declares exactly that secret as an optional workflow_call secret', () => {
    const wc = load('ci.yml').on.workflow_call;
    expect(Object.keys(wc.secrets).sort()).toEqual(['FUI_READ_TOKEN']);
  });
});

describe('ci.yml triggers', () => {
  it('keeps push, pull_request, merge_group, workflow_dispatch and adds workflow_call', () => {
    const t = triggers(load('ci.yml'));
    for (const k of ['push', 'pull_request', 'merge_group', 'workflow_dispatch', 'workflow_call']) {
      expect(t).toContain(k);
    }
  });

  it('still defines the required check jobs under their own names', () => {
    const { jobs } = load('ci.yml');
    for (const name of REQUIRED) expect(jobs[name]).toBeDefined();
  });

  it('keeps push/pull_request branch filters (no restrictive paths filters)', () => {
    const on = load('ci.yml').on;
    expect(on.push.branches).toEqual(['main']);
    expect(on.pull_request.branches).toContain('main');
    for (const k of ['push', 'pull_request']) {
      expect(on[k]['paths']).toBeUndefined();
      expect(on[k]['paths-ignore']).toBeUndefined();
    }
  });
});
