// @vitest-environment node
// @repo-scanning-test scope=full
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// CI-FLEET-KEY-OUT-OF-PR-JOBS: the fleet GitHub App key (WE_APP_PRIVATE_KEY) must never be loaded into a
// job reachable from pull_request, merge_group, workflow_call or a branch dispatch, because those jobs run
// PR-controlled installs, builds and tests. Frontierui checkouts use FUI_READ_TOKEN only and never persist
// credentials into .git/config. Limit: this stops install/dependency code reaching the key; it does not stop
// a same-repo PR that edits the YAML itself (WE-CI-SIBLING-TOKEN-EXPOSURE closes that).
const KEY = 'WE_APP_PRIVATE_KEY';
const FUI = 'frontier-ui/frontierui';
const FUI_TOKEN = '${{ secrets.FUI_READ_TOKEN }}';
// R5: pin the ENTIRE reviewed publish job, including its inline shell, action inputs and credentials.
// A change to this hash requires human review of the complete secret-bearing job.
const PUBLISH_SHA256 = 'c8050b7440359b002070dcd7656bfc825885dabca5757880d9d06c90022cd6fe';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const files = readdirSync(join(root, '.github/workflows')).filter(file => /\.ya?ml$/.test(file));
const REACHABLE = ['pull_request', 'pull_request_target', 'merge_group', 'workflow_call', 'workflow_dispatch'];

const source = file => readFileSync(join(root, '.github/workflows', file), 'utf8');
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
  if (Array.isArray(doc) || !doc.jobs || typeof doc.jobs !== 'object') return [`${file}: unreadable jobs`];
  const out = [];
  const timing = file === 'ci-timings-refresh.yml';
  const publisher = doc.jobs.publish;
  const approved = timing && publisher?.environment === 'we-app' &&
    createHash('sha256').update(JSON.stringify(publisher)).digest('hex') === PUBLISH_SHA256;
  if (timing) {
    if (!approved) out.push(`${file}: publish job is not the reviewed we-app allowlist`);
    if (JSON.stringify(triggers(doc).sort()) !== JSON.stringify(['schedule', 'workflow_dispatch'])) out.push(`${file}: unapproved trigger`);
    if (JSON.stringify(Object.keys(doc.jobs).sort()) !== JSON.stringify(['measure', 'publish'])) out.push(`${file}: unapproved jobs`);
    if (Object.keys(doc).some(key => !['name', 'on', 'permissions', 'concurrency', 'jobs'].includes(key))) out.push(`${file}: unapproved workflow setting`);
    if (JSON.stringify(doc.permissions) !== JSON.stringify({ actions: 'read', contents: 'read' })) out.push(`${file}: unapproved permissions`);
    if (Object.hasOwn(doc.jobs.measure ?? {}, 'permissions')) out.push(`${file}: measure must inherit workflow permissions`);
    if (JSON.stringify(doc.concurrency) !== JSON.stringify({ group: 'ci-refresh-test-timings', 'cancel-in-progress': false })) out.push(`${file}: publication lock missing`);
  }
  if (!isPrReachable(doc) && !timing) return out;
  const wcSecrets = doc.on?.workflow_call?.secrets ?? doc[true]?.workflow_call?.secrets;
  if (wcSecrets && Object.keys(wcSecrets).includes(KEY)) out.push(`${file}: workflow_call declares ${KEY}`);
  for (const [id, job] of Object.entries(doc.jobs ?? {})) {
    if (id === 'publish' && approved) continue;
    if (JSON.stringify(job).includes(KEY)) out.push(`${file}: job ${id} references ${KEY}`);
    for (const [i, step] of (job.steps ?? []).entries()) {
      if (String(step.uses ?? '').startsWith('actions/create-github-app-token')) {
        out.push(`${file}: job ${id} step ${i} mints an App token`);
      }
      const fui = String(step.uses ?? '').startsWith('actions/checkout') && step.with?.repository === FUI;
      if (fui && step.with.token !== FUI_TOKEN) out.push(`${file}: job ${id} FUI checkout token is not FUI_READ_TOKEN only`);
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
    expect(fleetKeyViolations(base({ steps: [mixed] })).join('\n')).toMatch(/not FUI_READ_TOKEN only/);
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

  it('finds the workflows', () => {
    expect(files).toContain('ci.yml');
    expect(files).toContain('ci-self.yml');
  });

  it.each(files)('%s: no fleet key, no App mint, FUI_READ_TOKEN only and not persisted', (f) => {
    expect(fleetKeyViolations(parse(source(f)), f)).toEqual([]);
  });

  it('permits exactly the reviewed publish job in we-app and no workflow-wide exemption', () => {
    const timing = parse(source('ci-timings-refresh.yml'));
    expect(fleetKeyViolations(timing, 'ci-timings-refresh.yml')).toEqual([]);
    expect(fleetKeyViolations(timing, 'another.yml').join('\n')).toMatch(/references WE_APP_PRIVATE_KEY/);
    expect(fleetKeyViolations(parse(source('deploy.yml')), 'deploy.yml')).toEqual([]);
  });

  it('ci.yml jobs standards, test-shard, integration-part, smoke and visual have no key in them', () => {
    const doc = parse(source('ci.yml'));
    for (const id of ['standards', 'test-shard', 'integration-part', 'smoke', 'visual']) {
      expect(doc.jobs[id], id).toBeDefined();
      expect(JSON.stringify(doc.jobs[id]), id).not.toContain(KEY);
    }
  });

  it('ci-self.yml passes only FUI_READ_TOKEN to ci.yml', () => {
    const doc = parse(source('ci-self.yml'));
    expect(doc.jobs.self.secrets).toEqual({ FUI_READ_TOKEN: FUI_TOKEN });
  });
});

// Parse a fresh workflow document for every mutation so cases cannot alter each other.
describe('S3A publish allowlist rejects every widening', () => {
  it('refuses measurement permission overrides and preserves inherited read-only permissions', () => {
    const doc = parse(source('ci-timings-refresh.yml'));
    expect(fleetKeyViolations(doc, 'ci-timings-refresh.yml')).toEqual([]);
    [{ contents: 'write', actions: 'read' }, { actions: 'write' }, 'write-all', {}, null].forEach(permissions => {
      const mutated = structuredClone(doc);
      mutated.jobs.measure.permissions = permissions;
      expect(fleetKeyViolations(mutated, 'ci-timings-refresh.yml').join('\n'))
        .toMatch(/measure must inherit workflow permissions/);
    });
  });
  const cases = [
    ['no environment', job => { delete job.environment; }],
    ['another environment', job => { job.environment = 'production'; }],
    ...['npm ci', 'npx x', 'node x.mjs'].map(run => [run, job => { job.steps.push({ run }); }]),
    ['cache', job => { job.steps.push({ uses: 'actions/cache@v4' }); }],
    ['setup-node', job => { job.steps.push({ uses: 'actions/setup-node@v4' }); }],
    ['unpinned action', job => { job.steps[0].uses = 'actions/checkout@v4'; }],
    ['local action', job => { job.steps.push({ uses: './action' }); }],
    ['runner expression', job => { job['runs-on'] = '${{ inputs.runner }}'; }],
    ['event in run', job => { job.steps.push({ run: 'echo ${{ github.event.issue.title }}' }); }],
    ['inputs in run', job => { job.steps.push({ run: 'echo ${{ inputs.text }}' }); }],
    ['checkout persists credentials', job => { delete job.steps[0].with['persist-credentials']; }],
    ['extra job field', job => { job.env = { BASH_ENV: 'untrusted' }; }],
    ['modified publication shell', job => { job.steps.at(-1).run += '\necho extra'; }],
  ];
  it.each(cases)('refuses %s', (_, mutate) => {
    const doc = parse(source('ci-timings-refresh.yml'));
    // The old refresh job is used only to make the red run report the missing publish boundary.
    mutate(doc.jobs.publish ?? doc.jobs.refresh);
    expect(fleetKeyViolations(doc, 'ci-timings-refresh.yml').join('\n')).toMatch(/publish job.*allowlist/);
  });
  it.each(['pull_request_target', 'workflow_run', 'workflow_call'])('refuses an extra %s trigger', trigger => {
    const doc = parse(source('ci-timings-refresh.yml'));
    doc.on[trigger] = {};
    expect(fleetKeyViolations(doc, 'ci-timings-refresh.yml').join('\n')).toMatch(/unapproved trigger/);
  });
  it('refuses the key in measure even when publish is approved', () => {
    const doc = parse(source('ci-timings-refresh.yml'));
    doc.jobs.measure = { steps: [{ run: 'echo ${{ secrets.WE_APP_PRIVATE_KEY }}' }] };
    expect(fleetKeyViolations(doc, 'ci-timings-refresh.yml').join('\n')).toMatch(/measure references WE_APP_PRIVATE_KEY/);
  });
});
