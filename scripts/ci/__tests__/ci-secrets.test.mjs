// @vitest-environment node
// @repo-scanning-test scope=files
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import { scanRoot, scopedScanFiles } from '../../lib/repo-scan-tests.mjs';

const CHECKOUT = 'actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683';
const DOWNLOAD = 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093';
const MINT = 'actions/create-github-app-token@a8d616148505b5069dccd32f177bb87d7f39123b';
const READER = {
  'app-id': '${{ vars.FUI_CI_APP_ID }}', 'private-key': '${{ secrets.FUI_CI_READ_KEY }}',
  owner: 'frontier-ui', repositories: 'frontierui', 'permission-contents': 'read',
};

const shell = (parts) => String.raw(parts).replaceAll('\\${', '${');

// Independent, closed list of the only shell programs allowed beside the fleet key.
const BRANCH = shell`set -euo pipefail
[[ "\${WORKFLOW_SHA:-}" =~ ^[0-9a-f]{40}$ ]] &&
  checkout_sha=$(git rev-parse --verify HEAD) &&
  [ "$checkout_sha" = "$WORKFLOW_SHA" ] || {
  echo '::error::unbound-timings-checkout; rerun this workflow on main'
  exit 1
}
refs=$(timeout 30s git ls-remote --heads origin refs/heads/ci/refresh-test-timings)
if [ -n "$refs" ]; then
  [[ "$refs" =~ ^[0-9a-f]{40}[[:space:]]refs/heads/ci/refresh-test-timings$ ]] || { echo '::error::ambiguous-refresh-branch; inspect the remote branch'; exit 1; }
  echo "Refresh branch already exists; preserving it and checking for an open PR."
  echo "exists=true" >> "$GITHUB_OUTPUT"
else
  echo "exists=false" >> "$GITHUB_OUTPUT"
fi
`;
const ARTIFACT = shell`set -euo pipefail
trap 'echo "::error::timings-evidence-command-failed; inspect this run before retrying"' ERR
refuse() { echo "::error::$1; inspect this run before retrying"; exit 1; }
[[ "$MEASURE_EXISTS" =~ ^(true|false)$ && "$MEASURE_CHANGED" =~ ^(true|false)$ ]] || refuse unreadable-measure-outputs
[ "$MEASURE_EXISTS" != true ] || [ "$MEASURE_CHANGED" = false ] || refuse ambiguous-measure-outputs
[ "$MEASURE_EXISTS" != true ] || [ "$BRANCH_EXISTS" = true ] || refuse refresh-branch-disappeared
artifacts=$(timeout 30s gh api --paginate "repos/web-everything/web-everything/actions/runs/$RUN_ID/artifacts?per_page=100")
count=$(printf '%s' "$artifacts" | jq -se 'if length > 0 and all(.[]; .artifacts | type == "array" and all(.[]; type == "object" and (.name | type == "string"))) then [.[].artifacts[] | select(.name == "test-timings")] | length else error("unreadable-artifacts") end')
case "$count" in
  0) [ "$MEASURE_CHANGED" = false ] || refuse missing-test-timings-artifact
     echo 'available=false' >> "$GITHUB_OUTPUT" ;;
  1) printf '%s' "$artifacts" | jq -se '[.[].artifacts[] | select(.name == "test-timings")] | .[0] | .expired == false and (.size_in_bytes | type == "number" and . > 0 and . < 1048576)' >/dev/null || refuse invalid-test-timings-artifact
     [ "$MEASURE_CHANGED" = true ] || refuse contradictory-test-timings-artifact
     temp_root=$(cd "$RUNNER_TEMP" && pwd -P)
     checkout_root=$(pwd -P)
     case "$temp_root/" in "$checkout_root/"*) refuse artifact-path-inside-checkout ;; esac
     path=$(mktemp -d "$temp_root/test-timings.XXXXXX")
     echo "path=$path" >> "$GITHUB_OUTPUT"
     echo 'available=true' >> "$GITHUB_OUTPUT" ;;
  *) refuse ambiguous-test-timings-artifacts ;;
esac
`;
const VALIDATE = shell`set -euo pipefail
refuse() { echo "::error::$1; inspect the artifact and rerun measurement"; exit 1; }
shopt -s nullglob dotglob
files=("$ARTIFACT_DIR"/*)
[ "\${#files[@]}" -eq 1 ] && [ "\${files[0]}" = "$ARTIFACT_DIR/test-timings.json" ] || refuse unexpected-artifact-files
source_file="\${files[0]}"
[ -f "$source_file" ] && [ ! -L "$source_file" ] || refuse nonregular-artifact-file
[ "$(wc -c < "$source_file")" -lt 1048576 ] || refuse oversized-timings
target=scripts/ci/test-timings.json
[ ! -L scripts ] && [ ! -L scripts/ci ] && [ -f "$target" ] && [ ! -L "$target" ] || refuse nonregular-timings-target
jq -se --slurpfile baseline "$target" '
  def timing_map($pattern):
    type == "object" and all(to_entries[];
      (.key | test($pattern) and (contains("..") | not)) and
      (.value | type == "number" and isfinite and . >= 0 and . <= 3600));
  def timing_document:
    type == "object" and keys == ["_doc", "integration", "soak", "unit"] and
    (._doc | type == "string") and
    (.unit | timing_map("^[A-Za-z0-9_./-]+\\.test\\.(m?[jt]s|[jt]sx)$")) and
    (.soak | timing_map("^[A-Za-z0-9_./-]+\\.(m?[jt]s|[jt]sx)$")) and
    (.integration | timing_map("^[A-Za-z0-9_./-]+\\.test\\.(m?[jt]s|[jt]sx)$")) and
    ([.unit, .soak, .integration] | map(length) | add <= 5000);
  length == 1 and ($baseline | length == 1) and
  (.[0] | timing_document) and ($baseline[0] | timing_document) and
  (.[0] as $new | $baseline[0] as $old |
    $new._doc == $old._doc and $new.soak == $old.soak and $new.integration == $old.integration)
' "$source_file" >/dev/null || refuse invalid-timings-content
before=$(git status --porcelain --untracked-files=all)
[ -z "$before" ] || refuse dirty-publish-checkout
cp -- "$source_file" "$target"
status=$(git status --porcelain --untracked-files=all)
case "$status" in
  '') echo 'changed=false' >> "$GITHUB_OUTPUT" ;;
  ' M scripts/ci/test-timings.json') echo 'changed=true' >> "$GITHUB_OUTPUT" ;;
  *) refuse unexpected-publish-diff ;;
esac
`;

const expectedPublish = (propose) => ({
  needs: 'measure', environment: 'we-app', if: "github.ref == 'refs/heads/main'",
  'runs-on': 'ubuntu-latest', 'timeout-minutes': 10, permissions: { contents: 'read', actions: 'read' },
  defaults: { run: { shell: 'bash', 'working-directory': 'web-everything' } },
  steps: [
    { uses: CHECKOUT, with: { ref: 'main', path: 'web-everything', 'persist-credentials': false } },
    { name: 'Mint publication token (GitHub App)', id: 'publication-token', uses: MINT, with: {
      'app-id': '${{ vars.WE_APP_ID }}', 'private-key': '${{ secrets.WE_APP_PRIVATE_KEY }}',
      owner: 'web-everything', repositories: 'web-everything', 'permission-contents': 'write', 'permission-pull-requests': 'write',
    } },
    { name: 'Check for an existing refresh branch', id: 'branch', env: { WORKFLOW_SHA: '${{ github.sha }}' }, run: BRANCH },
    { name: 'Locate same-run timings artifact', id: 'artifact', env: {
      GH_TOKEN: '${{ github.token }}', RUN_ID: '${{ github.run_id }}',
      MEASURE_EXISTS: '${{ needs.measure.outputs.exists }}', MEASURE_CHANGED: '${{ needs.measure.outputs.changed }}',
      BRANCH_EXISTS: '${{ steps.branch.outputs.exists }}',
    }, run: ARTIFACT },
    { name: 'Download timings', if: "steps.artifact.outputs.available == 'true'", uses: DOWNLOAD,
      with: { name: 'test-timings', path: '${{ steps.artifact.outputs.path }}' } },
    { name: 'Validate timings independently', id: 'timings', if: "steps.artifact.outputs.available == 'true'",
      env: { ARTIFACT_DIR: '${{ steps.artifact.outputs.path }}' }, run: VALIDATE },
    propose,
  ],
});

// The publication shell is pinned separately below, including all existing create-only/recovery guarantees.
const PROPOSE = shell`set -euo pipefail
refs=$(timeout 30s git ls-remote --heads origin refs/heads/ci/refresh-test-timings)
if [ -n "$refs" ]; then
  [[ "$refs" =~ ^[0-9a-f]{40}[[:space:]]refs/heads/ci/refresh-test-timings$ ]] || { echo '::error::ambiguous-refresh-branch; inspect the remote branch'; exit 1; }
fi
created=0
if [ -z "$refs" ]; then
  rc=0
  git diff --quiet -- scripts/ci/test-timings.json || rc=$?
  if [ "$rc" = 0 ]; then
    echo "Timings unchanged."
    exit 0
  fi
  [ "$rc" = 1 ] || { echo '::error::unreadable-timings-diff; inspect the checkout'; exit 1; }
  status=$(git status --porcelain --untracked-files=all)
  [ "$status" = ' M scripts/ci/test-timings.json' ] || { echo '::error::unexpected-publish-diff; inspect the checkout'; exit 1; }
  git switch -c ci/refresh-test-timings
  git config user.name 'github-actions[bot]'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  git add scripts/ci/test-timings.json
  git commit -m 'ci: refresh measured unit test timings'
  gh auth setup-git --hostname github.com
  git push --force-with-lease=refs/heads/ci/refresh-test-timings: origin HEAD:refs/heads/ci/refresh-test-timings
  created=1
fi
open_prs=$(timeout 30s gh pr list --head ci/refresh-test-timings --state open --json number --jq 'length')
[[ "$open_prs" =~ ^[0-9]+$ ]] && [ "$open_prs" -le 1 ] || { echo '::error::ambiguous-refresh-prs; inspect open PRs'; exit 1; }
if [ "$open_prs" = 0 ]; then
  body='Refresh unit shard timings from the latest successful main CI push. Requires one report per CI unit shard and 90% current test-file coverage; only current test files are kept, and soak timings are preserved.'
  if [ "$created" = 1 ]; then
    body="$body"$'\n\n<!-- authored-by-actor: github-actions:ci-refresh-test-timings -->'
  fi
  gh pr create --base main --head ci/refresh-test-timings --label review:human --title 'ci: refresh measured unit test timings' --body "$body"
else
  held=$(timeout 30s gh pr list --head ci/refresh-test-timings --base main --state open --json labels --jq '[.[].labels[].name | select(. == "review:pending" or . == "review:human" or . == "review:changes" or . == "review:accepted")] | length')
  [[ "$held" =~ ^[0-9]+$ ]] || { echo '::error::unreadable-refresh-labels; inspect open PRs'; exit 1; }
  if [ "$held" = 0 ]; then gh pr edit ci/refresh-test-timings --add-label review:human; fi
fi
`;
const propose = { name: 'Propose updated timings', if: "steps.branch.outputs.exists == 'true' || steps.timings.outputs.changed == 'true'",
  env: { GH_TOKEN: '${{ steps.publication-token.outputs.token }}' }, run: PROPOSE };

function issues(doc, file) {
  if (!doc || typeof doc !== 'object' || !doc.on || !doc.jobs || typeof doc.jobs !== 'object') return ['unreadable-workflow'];
  const out = [], text = JSON.stringify(doc);
  const { jobs, ...context } = doc;
  if (JSON.stringify(context).includes('WE_APP_PRIVATE_KEY')) out.push('unprotected-fleet-key');
  if (text.includes('FUI_READ_TOKEN')) out.push('retired-FUI_READ_TOKEN');
  const triggers = typeof doc.on === 'string' ? [doc.on] : Array.isArray(doc.on) ? doc.on : Object.keys(doc.on);
  if (JSON.stringify(doc.on).includes('WE_APP_PRIVATE_KEY')) out.push('fleet-key-workflow-call');
  for (const [name, job] of Object.entries(doc.jobs)) {
    const raw = JSON.stringify(job);
    if (job.secrets === 'inherit') out.push('inherited-secrets');
    const environment = typeof job.environment === 'string' ? job.environment : job.environment?.name;
    if (raw.includes('WE_APP_PRIVATE_KEY') && !(file === 'ci-timings-refresh.yml' && name === 'publish' && environment === 'we-app')) out.push('unprotected-fleet-key');
    // Preserve #5027's existing runner switch; no other job, workflow or expression is admitted.
    const shardRunner = file === 'ci.yml' && name === 'test-shard' &&
      job['runs-on'] === "${{ vars.WE_SHARD_RUNNER || 'ubuntu-latest' }}";
    if (raw.includes('secrets.') && !job.uses && !shardRunner && !['ubuntu-latest', 'ubuntu-24.04', 'macos-latest'].includes(job['runs-on'])) out.push('untrusted-secret-runner');
    if (String(JSON.stringify(job['runs-on'])).includes('self-hosted')) out.push('self-hosted-runner');
    if (environment === 'we-app' && (file !== 'ci-timings-refresh.yml' || name !== 'publish' ||
      !isDeepStrictEqual(triggers.sort(), ['schedule', 'workflow_dispatch']) || !isDeepStrictEqual(job, expectedPublish(propose)))) out.push('unreviewed-we-app-job');
    const steps = job.steps ?? [];
    for (const step of steps) {
      if (String(step.uses).startsWith('actions/checkout@') && step.with?.repository === 'frontier-ui/frontierui') {
        if (step.with['persist-credentials'] !== false) out.push('persisted-FUI-credentials');
        if (step.with.token !== '${{ steps.fui-app-token.outputs.token }}') out.push('unreviewed-FUI-token');
        const mint = steps.find(s => s.id === 'fui-app-token');
        if (!mint || steps.indexOf(mint) >= steps.indexOf(step) || mint.uses !== 'actions/create-github-app-token@v2' ||
          !isDeepStrictEqual(mint.with, READER) || mint.if !== step.if || 'continue-on-error' in mint) out.push('unreviewed-reader-mint');
      }
      if (step.with?.['private-key']?.includes('FUI_CI_READ_KEY') && !isDeepStrictEqual(step.with, READER)) out.push('reader-authority');
      if (/actions\/(upload-artifact|cache)(?:\/|@)/.test(step.uses ?? '') && /frontierui/.test(step.with?.path ?? '')) out.push('public-FUI-tree');
    }
  }
  if (file === 'ci-timings-refresh.yml' && (
    Object.keys(doc).some(key => !['name', 'on', 'permissions', 'concurrency', 'jobs'].includes(key)) ||
    !isDeepStrictEqual(doc.permissions, { actions: 'read', contents: 'read' }) ||
    !isDeepStrictEqual(doc.concurrency, { group: 'ci-refresh-test-timings', 'cancel-in-progress': false }) ||
    !isDeepStrictEqual(Object.keys(doc.jobs).sort(), ['measure', 'publish']) || !isDeepStrictEqual(doc.jobs.publish, expectedPublish(propose)))) out.push('unreviewed-publisher');
  return out;
}

const root = scanRoot(fileURLToPath(new URL('../../../', import.meta.url)));
const load = file => yaml.load(readFileSync(join(root, file), 'utf8'));
describe('CI sibling credential boundary', () => {
  it('all workflows keep the fleet key only in the closed we-app publisher', () => {
    const files = scopedScanFiles(readdirSync(join(root, '.github/workflows')).filter(f => /\.ya?ml$/.test(f)).map(f => `.github/workflows/${f}`));
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, `${file}: retire the PAT from comments as well as YAML`).not.toContain('FUI_READ_TOKEN');
      expect(issues(yaml.load(source), file.split('/').at(-1)), file).toEqual([]);
    }
  });
  const base = () => ({ on: { pull_request: null }, jobs: { standards: { 'runs-on': 'ubuntu-latest', steps: [
    { id: 'fui-app-token', uses: 'actions/create-github-app-token@v2', with: { ...READER } },
    { uses: 'actions/checkout@v4', with: { repository: 'frontier-ui/frontierui', token: '${{ steps.fui-app-token.outputs.token }}', 'persist-credentials': false, path: 'frontierui' } },
  ] } } });
  it('accepts a narrowly scoped reader and refuses unreadable input', () => {
    expect(issues(base(), 'ci.yml')).toEqual([]);
    for (const doc of [null, '', {}, { on: {}, jobs: null }]) expect(issues(doc, 'ci.yml')).toContain('unreadable-workflow');
  });
  it('accepts the existing shard runner switch only in ci.yml test-shard', () => {
    const doc = base();
    doc.jobs['test-shard'] = doc.jobs.standards;
    delete doc.jobs.standards;
    doc.jobs['test-shard']['runs-on'] = "${{ vars.WE_SHARD_RUNNER || 'ubuntu-latest' }}";
    expect(issues(doc, 'ci.yml')).toEqual([]);
    const fleet = structuredClone(doc);
    fleet.jobs['test-shard'].env = { KEY: '${{ secrets.WE_APP_PRIVATE_KEY }}' };
    expect(issues(fleet, 'ci.yml')).toContain('unprotected-fleet-key');
    expect(issues(doc, 'other.yml')).toContain('untrusted-secret-runner');
    doc.jobs.standards = doc.jobs['test-shard'];
    delete doc.jobs['test-shard'];
    expect(issues(doc, 'ci.yml')).toContain('untrusted-secret-runner');
  });
  it.each([
    "${{ vars.RUNNER || 'ubuntu-latest' }}",
    "${{ vars.WE_SHARD_RUNNER }}",
    "${{ vars.WE_SHARD_RUNNER || 'self-hosted' }}",
    "${{ vars.WE_SHARD_RUNNER || 'ubuntu-latest' || vars.RUNNER }}",
  ])('refuses an altered shard runner expression: %s', (runner) => {
    const doc = base();
    doc.jobs['test-shard'] = doc.jobs.standards;
    delete doc.jobs.standards;
    doc.jobs['test-shard']['runs-on'] = runner;
    expect(issues(doc, 'ci.yml')).toContain('untrusted-secret-runner');
  });
  it('rejects workflow-level fleet credentials outside the protected publisher', () => {
    const doc = base();
    doc.env = { KEY: '${{ secrets.WE_APP_PRIVATE_KEY }}' };
    expect(issues(doc, 'ci.yml')).toContain('unprotected-fleet-key');
  });
  it.each([
    ['fleet key', d => { d.jobs.standards.steps[0].with['private-key'] = '${{ secrets.WE_APP_PRIVATE_KEY }}'; }],
    ['retired PAT', d => { d.jobs.standards.env = { TOKEN: '${{ secrets.FUI_READ_TOKEN }}' }; }],
    ['inherit', d => { d.jobs.standards.secrets = 'inherit'; }],
    ['persist true', d => { d.jobs.standards.steps[1].with['persist-credentials'] = true; }],
    ['persist absent', d => { delete d.jobs.standards.steps[1].with['persist-credentials']; }],
    ['contents write', d => { d.jobs.standards.steps[0].with['permission-contents'] = 'write'; }],
    ['extra repository', d => { d.jobs.standards.steps[0].with.repositories = 'frontierui,web-everything'; }],
    ['PAT fallback', d => { d.jobs.standards.steps[1].with.token += ' || secrets.FUI_READ_TOKEN'; }],
    ['mint ungated', d => { d.jobs.standards.steps[1].if = "steps.gate.outputs.run == 'true'"; }],
    ['artifact leak', d => { d.jobs.standards.steps.push({ uses: 'actions/upload-artifact@v4', with: { path: 'frontierui/' } }); }],
    ['cache leak', d => { d.jobs.standards.steps.push({ uses: 'actions/cache@v4', with: { path: 'frontierui/dist' } }); }],
    ['self-hosted', d => { d.jobs.standards['runs-on'] = 'self-hosted'; }],
    ['runner expression', d => { d.jobs.standards['runs-on'] = "${{ vars.RUNNER || 'ubuntu-latest' }}"; }],
  ])('refuses %s', (_, mutate) => {
    const doc = base(); mutate(doc); expect(issues(doc, 'ci.yml').length).toBeGreaterThan(0);
  });
  it.each([
    ['npm', d => { d.jobs.publish.steps.push({ run: 'npm ci' }); }],
    ['cache', d => { d.jobs.publish.steps[0].with.cache = 'npm'; }],
    ['branch input', d => { d.jobs.publish.steps[0].with.ref = '${{ inputs.branch }}'; }],
    ['event repository', d => { d.jobs.publish.steps[1].with.repositories = '${{ github.event.repository.name }}'; }],
    ['pull_request', d => { d.on.pull_request = null; }],
    ['merge_group', d => { d.on.merge_group = null; }],
    ['pull_request_target', d => { d.on.pull_request_target = null; }],
    ['workflow_run', d => { d.on.workflow_run = null; }],
    ['workflow_call', d => { d.on.workflow_call = null; }],
    ['runner expression', d => { d.jobs.publish['runs-on'] = '${{ vars.RUNNER }}'; }],
    ['local action', d => { d.jobs.publish.steps[0].uses = './action'; }],
    ['unpinned action', d => { d.jobs.publish.steps[0].uses = 'actions/checkout@v4'; }],
    ['sourcing', d => { d.jobs.publish.steps.push({ run: 'source downloaded.sh' }); }],
    ['shell file', d => { d.jobs.publish.steps.push({ run: 'sh downloaded.sh' }); }],
    ['artifact escape', d => { d.jobs.publish.steps[4].with.path = '../frontierui'; }],
  ])('publisher allowlist refuses %s', (_, mutate) => {
    const doc = { name: 'Refresh CI test timings', on: { schedule: [{ cron: '23 6 * * 1' }], workflow_dispatch: null },
      permissions: { actions: 'read', contents: 'read' }, concurrency: { group: 'ci-refresh-test-timings', 'cancel-in-progress': false },
      jobs: { measure: {}, publish: expectedPublish(propose) } };
    expect(issues(doc, 'ci-timings-refresh.yml')).toEqual([]);
    mutate(doc); expect(issues(doc, 'ci-timings-refresh.yml').length).toBeGreaterThan(0);
  });
  it('rejects workflow-level execution context and a missing publication lock', () => {
    for (const extra of [{ env: { BASH_ENV: 'downloaded.sh' } }, { defaults: { run: { shell: 'sh' } } },
      { concurrency: { group: '${{ github.run_id }}' } }]) {
      const doc = { name: 'Refresh CI test timings', on: { schedule: [{ cron: '23 6 * * 1' }], workflow_dispatch: null },
        permissions: { actions: 'read', contents: 'read' }, concurrency: { group: 'ci-refresh-test-timings', 'cancel-in-progress': false },
        jobs: { measure: {}, publish: expectedPublish(propose) }, ...extra };
      expect(issues(doc, 'ci-timings-refresh.yml').length).toBeGreaterThan(0);
    }
  });
});

const nestedTimings = (unit = { 'a.test.mjs': 1 }) => ({
  _doc: 'fixture', unit, soak: { 'scripts/conveyor/soak/breaks/example.mjs': 3 }, integration: {},
});

// Run the shipped shell, with all mutable state and external responses supplied by the fixture.
function probe(id, { payload = nestedTimings({ 'a.test.mjs': 2 }), extra = false, symlink = false,
  baseline = nestedTimings(),
  targetLink = false, artifacts = [], artifactResponse, changed = 'false', exists = 'false', branchExists = 'false', apiFails = false, dirty = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'ci-secrets-'));
  const cwd = join(temp, 'checkout'), artifactDir = join(temp, 'artifact'), runnerTemp = join(temp, 'runner');
  mkdirSync(join(cwd, 'scripts/ci'), { recursive: true }); mkdirSync(artifactDir); mkdirSync(runnerTemp);
  const target = join(cwd, 'scripts/ci/test-timings.json');
  writeFileSync(target, JSON.stringify(baseline));
  writeFileSync(join(temp, 'baseline.json'), JSON.stringify(baseline));
  if (targetLink) { rmSync(target); symlinkSync(join(temp, 'outside'), target); }
  const source = join(artifactDir, 'test-timings.json');
  writeFileSync(source, typeof payload === 'string' ? payload : JSON.stringify(payload));
  if (extra) writeFileSync(join(artifactDir, 'extra'), 'untrusted');
  if (symlink) { rmSync(source); symlinkSync(target, source); }
  const output = join(temp, 'output'); writeFileSync(output, '');
  try {
    const step = load('.github/workflows/ci-timings-refresh.yml').jobs.publish?.steps.find(s => s.id === id);
    expect(step, `publish step ${id} must exist`).toBeDefined();
    const result = spawnSync('bash', ['-e', '-c', shell`
timeout() { shift; "$@"; }
gh() { [ "$API_FAILS" = false ] || return 1; printf '%s' "$ARTIFACTS"; }
calls=0
git() { [ "$1" = status ] || return 99; calls=$((calls+1)); if [ "$DIRTY" = true ]; then echo ' M unrelated'; elif ! cmp -s scripts/ci/test-timings.json "$BASELINE_FILE"; then echo ' M scripts/ci/test-timings.json'; fi; }
` + step.run], { cwd, encoding: 'utf8', timeout: 5000, maxBuffer: 2 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: temp, TMPDIR: temp, GITHUB_OUTPUT: output, ARTIFACT_DIR: artifactDir, BASELINE_FILE: join(temp, 'baseline.json'),
        RUNNER_TEMP: runnerTemp, RUN_ID: '123', MEASURE_EXISTS: exists, MEASURE_CHANGED: changed, BRANCH_EXISTS: branchExists,
        ARTIFACTS: artifactResponse ?? JSON.stringify({ artifacts }), API_FAILS: String(apiFails), DIRTY: String(dirty) } });
    return { ...result, outputs: readFileSync(output, 'utf8'), target: targetLink ? '' : readFileSync(target, 'utf8') };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
describe('timings publisher distrusts measurement', () => {
  it('accepts the nested format emitted by the timings producer', () => {
    const baseline = { _doc: 'fixture', unit: { 'a.test.mjs': 1 }, soak: { 'scripts/conveyor/soak/breaks/example.mjs': 3 }, integration: {} };
    const payload = { ...baseline, unit: { 'a.test.mjs': 2 } };
    const r = probe('timings', { baseline, payload });
    expect(r.status, r.stdout + r.stderr).toBe(0); expect(r.outputs).toBe('changed=true\n');
  });
  it('validates and copies exactly the public timings file', () => {
    const r = probe('timings'); expect(r.status, r.stderr).toBe(0); expect(r.outputs).toBe('changed=true\n');
  });
  it('accepts producer unit .test.tsx filenames and finite boundary values', () => {
    const payload = nestedTimings({ 'a.test.mjs': 0, 'components/widget.test.tsx': 3600 });
    const r = probe('timings', { payload });
    expect(r.status, r.stdout + r.stderr).toBe(0); expect(r.outputs).toBe('changed=true\n');
    expect(JSON.parse(r.target)).toEqual(payload);
  });
  it('accepts the entry limit across all three timing maps and preserves other suites exactly', () => {
    const payload = nestedTimings(Object.fromEntries(Array.from({ length: 4998 }, (_, i) => [`${i}.test.mjs`, 1])));
    const baseline = nestedTimings();
    baseline.integration = { 'tests/integration/existing.test.mjs': 4 };
    payload.integration = baseline.integration;
    const r = probe('timings', { baseline, payload });
    expect(r.status, r.stdout + r.stderr).toBe(0); expect(JSON.parse(r.target)).toEqual(payload);
  });
  it.each([
    ['valid-looking malicious object', { payload: nestedTimings({ 'a.test.mjs': { command: 'sh evil' } }) }],
    ['extra file', { extra: true }], ['symlink', { symlink: true }], ['symlink target', { targetLink: true }],
    ['path traversal', { payload: nestedTimings({ '../evil.test.mjs': 1 }) }], ['unbounded number', { payload: nestedTimings({ 'a.test.mjs': 3601 }) }],
    ['negative number', { payload: nestedTimings({ 'a.test.mjs': -1 }) }], ['infinite number', { payload: JSON.stringify(nestedTimings({ 'a.test.mjs': 2 })).replace(':2', ':1e999') }],
    ['lost soak', { payload: { ...nestedTimings(), soak: {} } }],
    ['changed soak', { payload: { ...nestedTimings(), soak: { 'scripts/conveyor/soak/breaks/example.mjs': 4 } } }],
    ['added soak', { payload: { ...nestedTimings(), soak: { ...nestedTimings().soak, 'scripts/conveyor/soak/breaks/new.mjs': 1 } } }],
    ['changed integration', { payload: { ...nestedTimings(), integration: { 'tests/integration/new.test.mjs': 1 } } }],
    ['changed metadata', { payload: { ...nestedTimings(), _doc: 'untrusted text' } }],
    ['unexpected top-level field', { payload: { ...nestedTimings(), command: 'sh evil' } }],
    ['missing suite', { payload: { _doc: 'fixture', unit: {}, soak: {} } }],
    ['missing metadata', { payload: { unit: {}, soak: {}, integration: {} } }],
    ['non-string metadata', { payload: { ...nestedTimings(), _doc: {} } }],
    ['array suite', { payload: { ...nestedTimings(), unit: [] } }],
    ['null suite', { payload: { ...nestedTimings(), soak: null } }],
    ['non-test unit key', { payload: nestedTimings({ 'scripts/arbitrary.mjs': 1 }) }],
    ['flat timings', { payload: { 'a.test.mjs': 2 } }],
    ['malformed baseline', { baseline: {} }],
    ['multiple objects', { payload: '{}\n{}' }], ['malformed JSON', { payload: '{' }],
    ['oversized file', { payload: ' '.repeat(1048576) }],
    ['too many entries', { payload: nestedTimings(Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`${i}.test.mjs`, 1]))) }],
    ['too many entries across suites', { payload: nestedTimings(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`${i}.test.mjs`, 1]))) }],
    ['dirty checkout', { dirty: true }],
  ])('refuses %s before publishing', (_, options) => {
    const r = probe('timings', options); expect(r.status).not.toBe(0); expect(r.outputs).not.toContain('changed=true');
  });
  it('unchanged measurement has no artifact or publication', () => {
    const r = probe('artifact'); expect(r.status, r.stderr).toBe(0); expect(r.outputs).toBe('available=false\n');
  });
  it.each(['', 'null', '{}', '{'])('refuses an unreadable artifact response: %j', artifactResponse => {
    const r = probe('artifact', { artifactResponse }); expect(r.status).not.toBe(0); expect(r.outputs).toBe('');
  });
  it('existing branch resumes without an artifact', () => {
    const r = probe('artifact', { exists: 'true', branchExists: 'true' }); expect(r.status, r.stderr).toBe(0); expect(r.outputs).toBe('available=false\n');
  });
  const artifact = { name: 'test-timings', expired: false, size_in_bytes: 100 };
  it('changed measurement requires one same-run artifact in a fresh directory outside the checkout', () => {
    const r = probe('artifact', { changed: 'true', artifacts: [artifact] });
    expect(r.status, r.stderr).toBe(0); expect(r.outputs).toMatch(/path=.*\/runner\/test-timings\.[^\n]+\navailable=true/);
  });
  it.each([
    ['forged changed', { changed: 'true' }], ['forged exists', { exists: 'true' }],
    ['missing outputs', { changed: '' }], ['contradictory outputs', { exists: 'true', changed: 'true', branchExists: 'true' }],
    ['unclaimed artifact', { artifacts: [artifact] }], ['duplicate artifacts', { changed: 'true', artifacts: [artifact, artifact] }],
    ['expired artifact', { changed: 'true', artifacts: [{ ...artifact, expired: true }] }],
    ['oversized artifact', { changed: 'true', artifacts: [{ ...artifact, size_in_bytes: 1048576 }] }], ['failed lookup', { apiFails: true }],
  ])('refuses %s without trusting measure outputs', (_, options) => {
    const r = probe('artifact', options); expect(r.status).not.toBe(0); expect(r.outputs).not.toContain('available=true');
  });
});
