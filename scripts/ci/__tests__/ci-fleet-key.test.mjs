// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import yaml from 'js-yaml';
import { isDeepStrictEqual } from 'node:util';

// CI-FLEET-KEY-OUT-OF-PR-JOBS: the fleet GitHub App key (WE_APP_PRIVATE_KEY) must never be loaded into a
// job reachable from pull_request, merge_group, workflow_call or a branch dispatch, because those jobs run
// PR-controlled installs, builds and tests. Frontierui checkouts use the scoped reader App only and never persist
// credentials into .git/config. Limit: this stops install/dependency code reaching the key; it does not stop
// a same-repo PR that edits the YAML itself. Environment/key restrictions are tracked separately by
// WE-APP-ENVIRONMENT-FLEET-KEY; these tests do not verify that external configuration.
const KEY = 'WE_APP_PRIVATE_KEY';
const FUI = 'frontier-ui/frontierui';
const FUI_TOKEN = '${{ steps.fui-app-token.outputs.token }}';
const READER = {
  'app-id': '${{ vars.FUI_CI_APP_ID }}', 'private-key': '${{ secrets.FUI_CI_READ_KEY }}',
  owner: 'frontier-ui', repositories: 'frontierui', 'permission-contents': 'read',
};
// Run only from main code on a schedule or by the parent step's own controls; out of scope here.
const EXEMPT = new Set(['ci-timings-refresh.yml']);
const REACHABLE = ['pull_request', 'pull_request_target', 'merge_group', 'workflow_call', 'workflow_dispatch'];

const dir = new URL('../../../.github/workflows/', import.meta.url);
const triggers = (doc) => {
  const on = doc?.on ?? doc?.[true];
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on;
  return Object.keys(on ?? {});
};
const isPrReachable = (doc) => triggers(doc).some((t) => REACHABLE.includes(t));

/** Fail closed: an unparsable or non-object workflow is itself a violation. */
export function fleetKeyViolations(doc, file = 'fixture.yml') {
  if (!doc || typeof doc !== 'object') return [`${file}: unreadable workflow`];
  if (!isPrReachable(doc)) return [];
  const out = [];
  const wcSecrets = doc.on?.workflow_call?.secrets ?? doc[true]?.workflow_call?.secrets;
  if (wcSecrets && Object.keys(wcSecrets).includes(KEY)) out.push(`${file}: workflow_call declares ${KEY}`);
  for (const [id, job] of Object.entries(doc.jobs ?? {})) {
    if (JSON.stringify(job).includes(KEY)) out.push(`${file}: job ${id} references ${KEY}`);
    for (const [i, step] of (job.steps ?? []).entries()) {
      if (String(step.uses ?? '').startsWith('actions/create-github-app-token')
        && !(step.uses === 'actions/create-github-app-token@v2' && isDeepStrictEqual(step.with, READER) && step['continue-on-error'] === undefined)) {
        out.push(`${file}: job ${id} step ${i} mints an App token`);
      }
      const fui = String(step.uses ?? '').startsWith('actions/checkout') && step.with?.repository === FUI;
      if (fui && step.with.token !== FUI_TOKEN) out.push(`${file}: job ${id} FUI checkout token is not the reader App token only`);
      if (fui && step.with['persist-credentials'] !== false) out.push(`${file}: job ${id} FUI checkout persists credentials`);
    }
  }
  return out;
}

const parse = (text) => yaml.load(text);

describe('fleet key fixtures (negative)', () => {
  const base = (job, on = { pull_request: null }) => ({ on, jobs: { j: job } });
  const checkout = (extra = {}) => ({ uses: 'actions/checkout@v4', with: {
    repository: FUI, token: FUI_TOKEN, 'persist-credentials': false, path: 'frontierui', ...extra } });

  it('flags a WE_APP_PRIVATE_KEY mint in a pull_request job', () => {
    const doc = parse(`on: { pull_request: {} }
jobs:
  standards:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@v2
        with:
          private-key: \${{ secrets.WE_APP_PRIVATE_KEY }}
`);
    expect(fleetKeyViolations(doc).join('\n')).toMatch(/standards.*mints an App token/);
    expect(fleetKeyViolations(doc).join('\n')).toMatch(/standards.*references WE_APP_PRIVATE_KEY/);
  });

  it('flags a frontierui checkout without persist-credentials false', () => {
    const step = checkout();
    delete step.with['persist-credentials'];
    expect(fleetKeyViolations(base({ steps: [step] })).join('\n')).toMatch(/persists credentials/);
    expect(fleetKeyViolations(base({ steps: [checkout({ 'persist-credentials': true })] })).join('\n'))
      .toMatch(/persists credentials/);
  });

  it('flags a frontierui checkout that falls back from or mixes in an App token', () => {
    const mixed = checkout({ token: '${{ steps.fui-app-token.outputs.token || secrets.FUI_READ_TOKEN }}' });
    expect(fleetKeyViolations(base({ steps: [mixed] })).join('\n')).toMatch(/not the reader App token only/);
  });

  it('flags ci-self style secret passing and a workflow_call declaration', () => {
    const self = { on: { workflow_dispatch: null }, jobs: { self: { uses: './.github/workflows/ci.yml',
      secrets: { WE_APP_PRIVATE_KEY: '${{ secrets.WE_APP_PRIVATE_KEY }}', FUI_READ_TOKEN: FUI_TOKEN } } } };
    expect(fleetKeyViolations(self).join('\n')).toMatch(/self references WE_APP_PRIVATE_KEY/);
    const call = { on: { workflow_call: { secrets: { WE_APP_PRIVATE_KEY: { required: false } } } }, jobs: {} };
    expect(fleetKeyViolations(call).join('\n')).toMatch(/workflow_call declares/);
  });

  it('fails closed on an unreadable workflow and accepts a compliant one', () => {
    expect(fleetKeyViolations(null, 'x.yml')).toEqual(['x.yml: unreadable workflow']);
    expect(fleetKeyViolations(base({ steps: [checkout()] }))).toEqual([]);
  });

  it('does not trust a non-reachable label: a schedule-only workflow is not scanned, a dispatch one is', () => {
    const job = { steps: [{ uses: 'actions/create-github-app-token@v2', with: { 'private-key': '${{ secrets.WE_APP_PRIVATE_KEY }}' } }] };
    expect(fleetKeyViolations(base(job, { schedule: [{ cron: '0 0 * * *' }] }))).toEqual([]);
    expect(fleetKeyViolations(base(job, { workflow_dispatch: null })).length).toBeGreaterThan(0);
  });
});

describe('real workflows', () => {
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));

  it('finds the workflows', () => {
    expect(files).toContain('ci.yml');
    expect(files).toContain('ci-self.yml');
  });

  it.each(files.filter((f) => !EXEMPT.has(f)))('%s: no fleet key, only the read-only App mint and no persisted FUI token', (f) => {
    expect(fleetKeyViolations(parse(readFileSync(new URL(f, dir), 'utf8')), f)).toEqual([]);
  });

  it('exempts only the isolated timings publisher', () => {
    expect([...EXEMPT].sort()).toEqual(['ci-timings-refresh.yml']);
  });

  it('ci.yml jobs standards, test-shard, integration-part, smoke and visual have no key in them', () => {
    const doc = parse(readFileSync(new URL('ci.yml', dir), 'utf8'));
    for (const id of ['standards', 'test-shard', 'integration-part', 'smoke', 'visual']) {
      expect(doc.jobs[id], id).toBeDefined();
      expect(JSON.stringify(doc.jobs[id]), id).not.toContain(KEY);
    }
  });

  it('ci-self.yml passes only FUI_CI_READ_KEY to ci.yml', () => {
    const doc = parse(readFileSync(new URL('ci-self.yml', dir), 'utf8'));
    expect(doc.jobs.self.secrets).toEqual({ FUI_CI_READ_KEY: '${{ secrets.FUI_CI_READ_KEY }}' });
  });
});
