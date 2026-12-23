// @vitest-environment node
// @repo-scanning-test scope=full
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import { fileURLToPath } from 'node:url';
import { readAuthorActorStamps } from '../../lib/review-independence.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const workflowSources = Object.fromEntries(readdirSync(join(root, '.github/workflows'))
  .filter(file => file === 'ci-timings-refresh.yml')
  .map(file => [file, readFileSync(join(root, '.github/workflows', file), 'utf8')]));
const workflowSource = workflowSources['ci-timings-refresh.yml'];

// Read the production workflow; shell probes and mutations use private temporary fixtures.
const workflow = yaml.load(workflowSource);
const measure = workflow.jobs.measure;
const publisher = workflow.jobs.publish;
const steps = publisher?.steps ?? [];
const propose = steps.find(step => step.run?.includes('gh pr create'));
const validate = steps.find(step => step.name === 'Validate timings data');
const measurementCommit = measure?.steps.find(step => step.name === 'Require the workflow commit for measurement');
const evidence = steps.find(step => step.id === 'evidence');
const mint = steps.find(step => step.id === 'publication-token');
const PUSH = 'git push --force-with-lease=refs/heads/ci/refresh-test-timings: origin HEAD:refs/heads/ci/refresh-test-timings';
const target = 'scripts/ci/test-timings.json';
const sha = 'a'.repeat(40);
const baseline = () => ({ _doc: 'fixture timings', unit: { 'tests/unit.test.mjs': 1 }, soak: { 'scripts/soak/probe.mjs': 2 }, integration: {} });
const environment = root => ({ PATH: process.env.PATH, HOME: root, TMPDIR: root,
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 's3a-timings-'));
  try { return run(root); } finally { rmSync(root, { recursive: true, force: true }); }
}
function shell(root, step, prelude = '', env = {}) {
  expect(step, 'required workflow shell step').toBeDefined();
  const result = spawnSync('bash', ['-e', '-c', `${prelude}\n${step.run}`], {
    cwd: root, env: { ...environment(root), ...env }, encoding: 'utf8', timeout: 5000, maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}
function publicationProbe({ exists = false, open = false, failCreate = false, failLookup = false,
  failRemote = false, held = 0, artifact = true, dirty = false, ambiguous = false } = {}) {
  return fixture(root => shell(root, propose, `
    exists=${Number(exists)}
    git() {
      case "$1" in
        ls-remote)
          if [ "$FAIL_REMOTE" = 1 ]; then return 1; fi
          if [ "$exists" = 1 ]; then printf '%s\\t%s\\n' '${sha}' refs/heads/ci/refresh-test-timings; fi ;;
        status) if [ "$DIRTY" = 1 ]; then echo ' M other'; else echo ' M ${target}'; fi ;;
        push) echo PUSH; exists=1 ;;
        switch|config|add|commit) echo "WRITE $*" ;;
        *) echo "Unexpected git: $*" >&2; return 99 ;;
      esac
    }
    gh() {
      case "$1 $2" in
        'auth setup-git') echo AUTH ;;
        'pr list') echo LOOKUP >&2; [ "$FAIL_LOOKUP" = 0 ] || return 1; printf '%s\\n' "$OPEN_PRS" ;;
        'pr create') echo "CREATE $*"; [ "$FAIL_CREATE" = 0 ] ;;
        'pr edit') echo "EDIT $*" ;;
        *) echo "Unexpected gh: $*" >&2; return 99 ;;
      esac
    }
  `, { FAIL_CREATE: String(Number(failCreate)), FAIL_LOOKUP: String(Number(failLookup)),
    FAIL_REMOTE: String(Number(failRemote)), DIRTY: String(Number(dirty)), HAS_ARTIFACT: String(artifact),
    OPEN_PRS: JSON.stringify(ambiguous ? [{}, {}] : open ? [{ number: 1, labels: held ? [{ name: 'review:human' }] : [] }] : []) }));
}
function validationProbe(mutate = () => {}, { dirty = false, failGit = false, head = sha, runSha = sha, failHead = false } = {}) {
  return fixture(root => {
    mkdirSync(join(root, 'scripts/ci'), { recursive: true });
    const dir = join(root, 'artifact');
    mkdirSync(dir);
    const candidate = join(dir, 'test-timings.json');
    writeFileSync(join(root, target), JSON.stringify(baseline()));
    const value = baseline(); value.unit['tests/unit.test.mjs'] = 3;
    writeFileSync(candidate, JSON.stringify(value));
    mutate({ root, dir, candidate, value });
    const result = shell(root, validate, `
      git() {
        case "$1" in
          rev-parse) [ "$*" = 'rev-parse --verify HEAD' ] && [ "$FAIL_HEAD" = 0 ] || return 1; printf '%s\\n' "$CHECKOUT_SHA" ;;
          ls-files) echo TRACKED_FILE_LOOKUP >&2; [ "$FAIL_GIT" = 0 ] ;;
          status) if [ "$DIRTY" = 1 ]; then echo ' M other'; else echo ' M ${target}'; fi ;;
          *) return 99 ;;
        esac
      }
    `, { ARTIFACT_DIR: dir, DIRTY: String(Number(dirty)), FAIL_GIT: String(Number(failGit)),
      CHECKOUT_SHA: head, GITHUB_SHA: runSha, FAIL_HEAD: String(Number(failHead)) });
    return { ...result, content: readFileSync(join(root, target), 'utf8') };
  });
}
function evidenceProbe({ artifact = false, uploaded = 'skipped', exists = false, failRead = false,
  malformed = false, expired = false, count = 1, missingMeasure = false } = {}) {
  return fixture(root => {
    const output = join(root, 'output'); writeFileSync(output, '');
    const result = shell(root, evidence, `
      git() { [ "$1" = ls-remote ] || return 99; if [ "$EXISTS" = 1 ]; then printf '%s\\t%s\\n' '${sha}' refs/heads/ci/refresh-test-timings; fi; }
      gh() {
        [ "$FAIL_READ" = 0 ] || return 1
        case "$*" in
          *artifacts*) printf '%s\\n' "$ARTIFACTS" ;;
          *jobs*) printf '%s\\n' "$JOBS" ;;
          *) return 99 ;;
        esac
      }
    `, { GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'fixture/repo', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1', RUNNER_TEMP: root,
      EXISTS: String(Number(exists)), FAIL_READ: String(Number(failRead)),
      ARTIFACTS: malformed ? '{}' : JSON.stringify({ total_count: artifact ? count : 0,
        artifacts: artifact ? Array.from({ length: count }, (_, id) => ({ id, name: 'test-timings', expired, size_in_bytes: 100 })) : [] }),
      JOBS: JSON.stringify({ total_count: missingMeasure ? 0 : 1, jobs: missingMeasure ? [] : [{ name: 'measure', status: 'completed', conclusion: 'success',
        steps: [{ name: 'Upload changed timings', conclusion: uploaded }] }] }) });
    return { ...result, output: readFileSync(output, 'utf8') };
  });
}

function assertMeasurementDownload(job) {
  const refresh = job?.steps.find(step => step.run?.includes('refresh-timings.mjs'));
  expect(refresh?.run).toBe('node scripts/ci/refresh-timings.mjs --runs=5 --min-stale=1.15');
  expect(refresh.env?.GH_TOKEN).toBe('${{ github.token }}');
  expect(job.env?.GH_TOKEN).toBeUndefined();
  expect(job.steps.filter(step => step.env?.GH_TOKEN !== undefined)).toEqual([refresh]);
}

function assertMeasurementCheckout(job) {
  const checkout = job?.steps.find(step => step.uses?.startsWith('actions/checkout@'));
  expect(checkout?.with).toEqual({ ref: 'main', path: 'web-everything', 'persist-credentials': false });
}

function assertCreatedPrBody(body) {
  expect(body).toBe('Refresh unit shard timings from the latest successful main CI push.'
    + ' Requires one report per CI unit shard and 90% current test-file coverage.'
    + ' R1: unit, soak and integration are relative file-to-seconds maps (0–3600, at most 5000 total entries);'
    + ' _doc, every soak entry and integration are preserved from main.'
    + ' Artifact: one regular test-timings.json, no symlinks, under 1 MB. Requires human review.'
    + '\n\n<!-- authored-by-actor: github-actions:ci-refresh-test-timings -->');
  expect(readAuthorActorStamps(body)).toEqual(['github-actions:ci-refresh-test-timings']);
}

function assertChangedTimings(job) {
  const upload = job?.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
  expect(upload?.if).toBe("steps.timings.outputs.changed == 'true'");
  const detect = job?.steps.find(step => step.id === 'timings');
  for (const [diffStatus, changed] of [[0, 'false'], [1, 'true'], [2, null]]) {
    const result = fixture(root => {
      const output = join(root, 'output');
      writeFileSync(output, '');
      const result = shell(root, detect, `
        git() {
          [ "$*" = 'diff --quiet -- scripts/ci/test-timings.json' ] || return 99
          echo TIMINGS_DIFF >&2
          return "$DIFF_STATUS"
        }
      `, { GITHUB_OUTPUT: output, DIFF_STATUS: String(diffStatus) });
      return { ...result, output: readFileSync(output, 'utf8') };
    });
    expect(result.stderr).toContain('TIMINGS_DIFF');
    if (changed === null) {
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('timings-diff-unreadable');
      expect(result.output).toBe('');
    } else {
      expect(result.status, result.stderr).toBe(0);
      expect(result.output).toBe(`changed=${changed}\n`);
    }
  }
}

describe('S3A workflow permissions and isolation', () => {
  it('has only a secret-free measure and the main-only we-app publisher', () => {
    expect(Object.keys(workflow.jobs).sort()).toEqual(['measure', 'publish']);
    expect(measure.environment).toBeUndefined();
    expect(measure.permissions).toBeUndefined();
    expect(JSON.stringify(measure)).not.toMatch(/secrets\.|create-github-app-token/);
    assertMeasurementCheckout(measure);
    expect(publisher.needs).toBe('measure');
    expect(publisher.environment).toBe('we-app');
    expect(publisher.if).toBe("github.ref == 'refs/heads/main'");
    expect(publisher['runs-on']).toBe('ubuntu-latest');
    expect(publisher['timeout-minutes']).toBeLessThanOrEqual(5);
    expect(publisher.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(workflow.permissions).toEqual({ actions: 'read', contents: 'read' });
    expect(workflow.concurrency).toEqual({ group: 'ci-refresh-test-timings', 'cancel-in-progress': false });
  });
  it('schedules a weekly refresh or main dispatch, with no additional trigger', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(workflow.on.schedule).toHaveLength(1);
    expect(workflow.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* [0-6]$/);
    expect(measure?.if).toBe("github.event_name == 'workflow_dispatch' || github.event_name == 'schedule'");
    assertMeasurementDownload(measure);
  });
  it('mints on every admitted run with literal repository and least write scopes, without a token fallback', () => {
    expect(mint).toBeDefined();
    expect(mint.if).toBeUndefined();
    expect(mint.with).toEqual({ 'app-id': '${{ vars.WE_APP_ID }}', 'private-key': '${{ secrets.WE_APP_PRIVATE_KEY }}',
      owner: '${{ github.repository_owner }}', repositories: 'web-everything', 'permission-contents': 'write', 'permission-pull-requests': 'write' });
    expect(propose.if).toBeUndefined();
    expect(propose.env.GH_TOKEN).toBe('${{ steps.publication-token.outputs.token }}');
    expect(propose.env.GH_TOKEN).not.toMatch(/github\.token|\|\|/);
    expect(mint['continue-on-error']).toBeUndefined(); expect(propose['continue-on-error']).toBeUndefined();
    expect(steps.indexOf(mint)).toBeLessThan(steps.indexOf(evidence));
  });
  it('pins every publish action and runs only inline shell with no event/input interpolation or runtime/cache', () => {
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      if (step.uses) expect(step.uses).toMatch(/^actions\/(checkout|create-github-app-token|download-artifact)@[a-f0-9]{40}$/);
      if (step.run) expect(step.run).not.toMatch(/github\.event\.|inputs\.|\b(npm|npx|node)\b|\.\/.*\.(sh|mjs)/);
    }
    const checkout = steps.find(s => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toEqual({ ref: 'main', path: 'web-everything', 'persist-credentials': false });
  });
  it('uploads only the changed timing file, fails on a missing file, and downloads to a new runner temp folder', () => {
    const upload = measure?.steps.find(s => s.uses?.startsWith('actions/upload-artifact@'));
    assertChangedTimings(measure);
    expect(upload?.with).toEqual({ name: 'test-timings', path: `web-everything/${target}`, 'if-no-files-found': 'error', 'retention-days': 1 });
    expect(evidence?.run).toContain('mktemp -d "$RUNNER_TEMP/test-timings.XXXXXXXX"');
    expect(JSON.stringify(publisher)).not.toMatch(/needs\.measure\.outputs/);
    expect(steps.find(s => s.uses?.startsWith('actions/download-artifact@'))?.with)
      .toEqual({ name: 'test-timings', path: '${{ steps.evidence.outputs.folder }}' });
  });
});

describe('measurement regression controls (workflow text copies)', () => {
  it('rejects measurement checkout without persist-credentials', () => {
    expect(() => assertMeasurementCheckout(measure)).not.toThrow();
    const mutant = yaml.load(workflowSource).jobs.measure;
    const checkout = mutant.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    expect(checkout.with['persist-credentials']).toBe(false);
    delete checkout.with['persist-credentials'];
    expect(() => assertMeasurementCheckout(mutant)).toThrow();
  });

  it.each([
    ['removed', source => source.replace(/^          GH_TOKEN: \$\{\{ github\.token \}\}\n/m, '')],
    ['wrong expression', source => source.replace('GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}')],
    ['exposed to another step', source => source.replace('      - name: Install\n',
      '      - name: Install\n        env:\n          GH_TOKEN: ${{ github.token }}\n')],
  ])('rejects a measurement token %s', (_, mutate) => {
    expect(() => assertMeasurementDownload(yaml.load(workflowSource).jobs.measure)).not.toThrow();
    const mutant = mutate(workflowSource);
    expect(mutant).not.toBe(workflowSource);
    expect(() => assertMeasurementDownload(yaml.load(mutant).jobs.measure)).toThrow();
  });

  it('rejects a changed-output step that always reports false despite the upload condition', () => {
    expect(() => assertChangedTimings(yaml.load(workflowSource).jobs.measure)).not.toThrow();
    const mutantWorkflow = yaml.load(workflowSource);
    mutantWorkflow.jobs.measure.steps.find(step => step.id === 'timings').run =
      'echo "changed=false" >> "$GITHUB_OUTPUT"\n';
    const mutant = yaml.dump(mutantWorkflow);
    expect(mutant).not.toBe(workflowSource);
    expect(() => assertChangedTimings(yaml.load(mutant).jobs.measure)).toThrow();
  });
});

describe('S3A publication evidence (actual inline shell)', () => {
  it.each([
    ['changed', { artifact: true, uploaded: 'success' }, 'artifact=true'],
    ['unchanged', {}, 'artifact=false'],
    ['existing branch recovery', { exists: true }, 'artifact=false'],
  ])('accepts %s independently of measure outputs', (_, input, output) => {
    const result = evidenceProbe(input); expect(result.status, result.stderr).toBe(0); expect(result.output).toContain(output);
  });
  it.each([
    ['missing changed artifact', { uploaded: 'success' }], ['failed API', { failRead: true }],
    ['unreadable listing', { malformed: true }], ['expired artifact', { artifact: true, uploaded: 'success', expired: true }],
    ['ambiguous artifacts', { artifact: true, uploaded: 'success', count: 2 }],
    ['missing measure', { missingMeasure: true }], ['unknown upload', { uploaded: null }],
    ['artifact despite skipped upload', { artifact: true }],
  ])('refuses %s and emits no download admission', (_, input) => {
    const result = evidenceProbe(input); expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('publication-evidence-refused'); expect(result.output).not.toContain('artifact=true');
  });
});

describe('S3A artifact validation (actual inline shell, jq only)', () => {
  it('binds measurement and publication to the workflow commit and refuses main drift before copying', () => {
    expect(measurementCommit, 'measurement must prove its checkout commit').toBeDefined();
    expect(measurementCommit.if).toBe("steps.branch.outputs.exists == 'false'");
    expect(measure.steps.indexOf(measurementCommit)).toBeGreaterThan(measure.steps.findIndex(step => step.id === 'branch'));
    expect(measure.steps.indexOf(measurementCommit)).toBeLessThan(measure.steps.findIndex(step => step.uses?.startsWith('actions/setup-node@')));
    const probe = (head, runSha, failHead = false) => fixture(root => shell(root, measurementCommit, `
      git() {
        [ "$*" = 'rev-parse --verify HEAD' ] || return 99
        [ "$FAIL_HEAD" = 0 ] || return 1
        printf '%s\\n' "$CHECKOUT_SHA"
      }
    `, { CHECKOUT_SHA: head, GITHUB_SHA: runSha, FAIL_HEAD: String(Number(failHead)) }));
    expect(probe(sha, sha).status).toBe(0);
    [
      ['b'.repeat(40), sha, false], // main advanced after this workflow was triggered
      [sha, '', false], [sha, 'unknown', false], [sha, sha, true],
    ].forEach(([head, runSha, failHead]) => {
      const measured = probe(head, runSha, failHead);
      expect(measured.status).not.toBe(0);
      expect(measured.stdout).toMatch(/measurement-commit-refused.*rerun/);
      const published = validationProbe(() => {}, { head, runSha, failHead });
      expect(published.status).not.toBe(0);
      expect(published.stdout).toMatch(/timings-artifact-refused.*rerun measurement/);
      expect(JSON.parse(published.content)).toEqual(baseline());
    });
    const published = validationProbe();
    expect(published.status, published.stderr).toBe(0);
    expect(JSON.parse(published.content).unit['tests/unit.test.mjs']).toBe(3);
  });
  it('accepts one regular valid file and copies only its data', () => {
    const result = validationProbe(); expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.content).unit['tests/unit.test.mjs']).toBe(3);
  });
  const json = change => ({ candidate, value }) => { change(value); writeFileSync(candidate, JSON.stringify(value)); };
  it.each([
    ['extra file', ({ dir }) => writeFileSync(join(dir, 'extra'), '')],
    ['extra directory', ({ dir }) => mkdirSync(join(dir, 'nested'))],
    ['symlink', ({ root, candidate }) => { rmSync(candidate); symlinkSync(join(root, target), candidate); }],
    ['missing file', ({ candidate }) => rmSync(candidate)],
    ['oversized file', ({ candidate }) => writeFileSync(candidate, ' '.repeat(1000000))],
    ['malformed JSON', ({ candidate }) => writeFileSync(candidate, '{')],
    ['multiple documents', ({ candidate, value }) => writeFileSync(candidate, JSON.stringify(value) + JSON.stringify(value))],
    ['parent path', json(v => { v.unit['tests/../escape.test.mjs'] = 1; })],
    ['absolute path', json(v => { v.unit['/tests/escape.test.mjs'] = 1; })],
    ['value over 3600', json(v => { v.unit['tests/unit.test.mjs'] = 3601; })],
    ['negative value', json(v => { v.unit['tests/unit.test.mjs'] = -1; })],
    ['string value', json(v => { v.unit['tests/unit.test.mjs'] = '1'; })],
    ['dropped soak entry', json(v => { v.soak = {}; })],
    ['changed soak value', json(v => { v.soak['scripts/soak/probe.mjs'] = 1; })],
    ['changed documentation', json(v => { v._doc = 'changed'; })],
    ['unknown field', json(v => { v.extra = {}; })],
    ['over 5000 entries', json(v => { v.unit = Object.fromEntries(Array.from({ length: 5001 }, (_, n) => [`tests/${n}.test.mjs`, 1])); })],
  ])('refuses %s with a named human-review fallback', (_, mutate) => {
    const result = validationProbe(mutate); expect(result.status).not.toBe(0);
    expect(result.stdout).toMatch(/timings-artifact-refused.*human review/);
    expect(JSON.parse(result.content)).toEqual(baseline());
  });
  it('refuses an unexpected checkout modification', () => {
    const result = validationProbe(() => {}, { dirty: true }); expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('unexpected-timings-diff');
  });
  it('refuses failed tracked-file evidence before copying', () => {
    const result = validationProbe(() => {}, { failGit: true }); expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('TRACKED_FILE_LOOKUP');
    expect(JSON.parse(result.content)).toEqual(baseline());
  });
});

describe('CI timing refresh publication recovery', () => {
  it('labels every newly created timing PR for human review', () => {
    const result = publicationProbe(); expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/^CREATE pr create .* --label review:human(?: |$)/m);
    expect(result.stdout).not.toContain('review:pending');
    expect(result.stdout.indexOf('AUTH')).toBeLessThan(result.stdout.indexOf('PUSH'));
  });
  it('appends exactly one author actor stamp after a blank line in the PR body and explains the field mapping', () => {
    const result = publicationProbe(); expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('\n\n<!-- authored-by-actor: github-actions:ci-refresh-test-timings -->');
    expect(result.stdout.match(/authored-by-actor:/g)).toHaveLength(1);
    expect(result.stdout).toMatch(/unit, soak and integration.*0–3600.*5000/);
    const body = result.stdout.match(/^CREATE pr create .* --body ([\s\S]*)/m)?.[1]?.trimEnd();
    assertCreatedPrBody(body);
  });
  it('rejects a renamed author marker in a copy of the created PR body', () => {
    const result = publicationProbe(); expect(result.status, result.stderr).toBe(0);
    const body = result.stdout.match(/^CREATE pr create .* --body ([\s\S]*)/m)?.[1]?.trimEnd();
    expect(() => assertCreatedPrBody(body)).not.toThrow();
    const mutant = body.replace('authored-by-actor:', 'renamed-author-marker:');
    expect(mutant).not.toBe(body);
    expect(readAuthorActorStamps(mutant)).toEqual([]);
    expect(() => assertCreatedPrBody(mutant)).toThrow();
  });
  it('holds for a human and never stamps or rewrites a branch this run did not create', () => {
    const result = publicationProbe({ exists: true }); expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/CREATE.*review:human/); expect(result.stdout).not.toMatch(/authored-by-actor|PUSH|WRITE/);
    expect(readAuthorActorStamps(result.stdout + result.stderr)).toEqual([]);
  });
  it('holds an already-open unlabelled refresh PR for a human, and leaves a held one alone', () => {
    const bare = publicationProbe({ exists: true, open: true }); expect(bare.status, bare.stderr).toBe(0);
    expect(bare.stdout).toContain('EDIT pr edit ci/refresh-test-timings --add-label review:human');
    expect(propose.run).not.toContain('startswith("review:")');
    for (const label of ['review:pending', 'review:human', 'review:changes', 'review:accepted']) expect(propose.run).toContain(`. == "${label}"`);
    const held = publicationProbe({ exists: true, open: true, held: 1 }); expect(held.status, held.stderr).toBe(0); expect(held.stdout).not.toContain('EDIT');
  });
  it('does not create or emit a review label or author stamp when the PR is already held', () => {
    const result = publicationProbe({ exists: true, open: true, held: 1 }); expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain('LOOKUP'); expect(result.stdout).not.toMatch(/CREATE|EDIT|authored-by-actor/);
    expect(readAuthorActorStamps(result.stdout + result.stderr)).toEqual([]);
  });
  it('recovers after a successful push followed by failed PR creation without rewriting the branch', () => {
    const first = publicationProbe({ failCreate: true }); expect(first.status).not.toBe(0); expect(first.stdout).toContain('PUSH');
    const second = publicationProbe({ exists: true, artifact: false }); expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain('CREATE'); expect(second.stdout).not.toMatch(/PUSH|WRITE/);
  });
  it('preserves an existing branch and avoids duplicate creation when its PR is open', () => {
    const result = publicationProbe({ exists: true, open: true }); expect(result.status, result.stderr).toBe(0); expect(result.stdout).not.toMatch(/CREATE|PUSH|WRITE/);
  });
  it.each([
    ['open PR lookup fails', { exists: true, failLookup: true }], ['remote lookup fails', { failRemote: true }],
    ['ambiguous PRs', { exists: true, ambiguous: true }], ['unknown artifact state', { artifact: 'unknown' }], ['unexpected diff', { dirty: true }],
  ])('fails closed when %s', (_, input) => {
    const result = publicationProbe(input); expect(result.status).not.toBe(0); expect(result.stdout).not.toMatch(/CREATE|PUSH|WRITE|EDIT/);
  });
  it('resumes PR creation when the branch appears during refresh without rewriting it', () => {
    const result = publicationProbe({ exists: true, artifact: true }); expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('CREATE'); expect(result.stdout).not.toMatch(/PUSH|WRITE/);
  });
  it('still pushes fresh timings and creates a PR when the branch is absent', () => {
    const result = publicationProbe(); expect(result.status, result.stderr).toBe(0); expect(result.stdout).toContain('PUSH'); expect(result.stdout).toContain('CREATE');
  });
  it('does no publication on unchanged timings while the unconditional mint remains required', () => {
    const result = publicationProbe({ artifact: false }); expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('timings-unchanged'); expect(result.stdout).not.toMatch(/CREATE|PUSH|WRITE|EDIT/);
    expect(mint.if).toBeUndefined();
  });
});

describe('CI timing refresh workflow never overwrites an existing refresh branch', () => {
  it('executes branch detection for both states and refuses unreadable evidence before measurement or recovery', () => {
    const detector = measure.steps.find(step => step.id === 'branch');
    const probe = (refs, failRemote = false, step = detector) => fixture(root => {
      const output = join(root, 'output'); writeFileSync(output, '');
      const result = shell(root, step, `
        git() {
          [ "$*" = 'ls-remote --heads origin refs/heads/ci/refresh-test-timings' ] || return 99
          echo REMOTE_LOOKUP >&2
          [ "$FAIL_REMOTE" = 0 ] || return 1
          printf '%s' "$REMOTE_REFS"
        }
      `, { GITHUB_OUTPUT: output, REMOTE_REFS: refs, FAIL_REMOTE: String(Number(failRemote)) });
      return { ...result, output: readFileSync(output, 'utf8') };
    });
    const absent = probe('');
    expect(absent.status, absent.stderr).toBe(0);
    expect(absent.stderr).toContain('REMOTE_LOOKUP');
    expect(absent.output).toBe('exists=false\n');
    const present = probe(`${sha}\trefs/heads/ci/refresh-test-timings\n`);
    expect(present.status, present.stderr).toBe(0);
    expect(present.stderr).toContain('REMOTE_LOOKUP');
    expect(present.output).toBe('exists=true\n');
    expect(present.stdout).toContain('defer measurement and resume publication');
    const recovery = publicationProbe({ exists: true, artifact: false });
    expect(recovery.status, recovery.stderr).toBe(0);
    expect(recovery.stdout).toContain('CREATE');
    expect(recovery.stdout).not.toMatch(/PUSH|WRITE/);
    const fresh = publicationProbe({ exists: false });
    expect(fresh.status, fresh.stderr).toBe(0);
    expect(fresh.stdout).toMatch(/PUSH/);
    [
      ['', true], ['unknown', false], [`${sha}\trefs/heads/other\n`, false],
      [`${sha}\trefs/heads/ci/refresh-test-timings\n${sha}\trefs/heads/ci/refresh-test-timings\n`, false],
    ].forEach(([refs, failRemote]) => {
      const result = probe(refs, failRemote);
      expect(result.status).not.toBe(0);
      expect(result.output).toBe('');
    });
    // Both constant-output regressions must be caught by the same executable observations.
    ['true', 'false'].forEach(state => {
      const mutant = { run: `echo 'exists=${state}' >> "$GITHUB_OUTPUT"` };
      expect([probe('', false, mutant).output, probe(`${sha}\trefs/heads/ci/refresh-test-timings\n`, false, mutant).output])
        .not.toEqual(['exists=false\n', 'exists=true\n']);
    });
  });
  it('checks the branch after checkout and skips measurement when it exists', () => {
    expect(measure).toBeDefined();
    expect(measure.steps[1].id).toBe('branch');
    for (const step of measure.steps.slice(2, -1)) expect(step.if).toBe("steps.branch.outputs.exists == 'false'");
  });
  it('rechecks before branch writes and PR writes and pushes only with an empty create-only lease', () => {
    expect(propose).toBeDefined();
    const remote = 'git ls-remote --heads origin refs/heads/ci/refresh-test-timings';
    expect(propose.run.indexOf(remote)).toBeLessThan(propose.run.indexOf('git switch -c'));
    expect(propose.run.lastIndexOf(remote)).toBeGreaterThan(propose.run.indexOf('git push'));
    expect(propose.run).toContain('gh pr list --head ci/refresh-test-timings --base main --state open --json number,labels');
    expect(propose.run.split('\n').map(line => line.trim()).filter(line => line.startsWith('git push'))).toEqual([PUSH]);
    expect(propose.run).not.toMatch(/\s(?:--force|-f)(?:\s|$)|\s\+\S*:/);
  });
  it('the push refuses a branch created after the final check, even as a fast-forward, and leaves it unchanged', () => {
    const root = mkdtempSync(join(tmpdir(), 'timings-push-'));
    // Hermetic: no host git config or hooks.
    const env = environment(root);
    const git = (cwd, ...args) => {
      const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, env, encoding: 'utf8', timeout: 15_000 });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    const push = cwd => spawnSync('bash', ['-c', PUSH], { cwd, env, encoding: 'utf8', timeout: 15_000 });
    try {
      const remote = join(root, 'remote.git');
      const work = join(root, 'work');
      git(root, 'init', '--bare', '-q', remote);
      git(root, 'init', '-q', work);
      git(work, 'remote', 'add', 'origin', remote);
      writeFileSync(join(work, 'f'), '1');
      git(work, 'add', 'f');
      git(work, 'commit', '-qm', 'base');
      const ancestor = git(work, 'rev-parse', 'HEAD');
      // Another actor creates the branch at an ancestor between the recheck and the push.
      git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/ci/refresh-test-timings');
      writeFileSync(join(work, 'f'), '2');
      git(work, 'commit', '-qam', 'refresh');
      const raced = push(work);
      expect(raced.status).not.toBe(0);
      expect(git(remote, 'rev-parse', 'refs/heads/ci/refresh-test-timings')).toBe(ancestor);
      // With the branch absent, the same command creates it.
      git(work, 'push', '-q', 'origin', ':refs/heads/ci/refresh-test-timings');
      expect(push(work).status).toBe(0);
      expect(git(remote, 'rev-parse', 'refs/heads/ci/refresh-test-timings')).toBe(git(work, 'rev-parse', 'HEAD'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
