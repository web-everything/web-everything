// @vitest-environment node
// @repo-scanning-test scope=files
// Fixed workflow imported through Vite's dependency graph; shell steps run only in temporary fixtures.
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import workflowText from '../../../.github/workflows/ci.yml?raw';
import { ciGreenOnSha } from '../../lib/lane-verify.mjs';
import { testCheckEvidence } from '../../operations/prototype-load.mjs';
import { DEFERRED_SCAN_TESTS, REPO_SCAN_TESTS, scopedScanFiles, selectScanTests } from '../../lib/repo-scan-tests.mjs';

const { jobs } = yaml.load(workflowText);
const detect = jobs.changes.steps.find(s => s.id === 'detect');
const specCondition = "${{ needs.changes.result == 'success' && (needs.changes.outputs.tier == 'spec' || needs.changes.outputs.tier == 'standards') }}";
const smokeCondition = "${{ needs.changes.outputs.light != 'true' || needs.changes.outputs.tier == 'spec' || needs.changes.outputs.tier == 'standards' }}";
// The standards tier's own guard: one more `git diff` on the two events it can apply to.
const DECIDER_GUARD = 'git diff --quiet --no-ext-diff --no-textconv HEAD^1 HEAD -- scripts .github package.json package-lock.json vitest.config.ts';
// The deciding assignment at PR base 95eb8bb4a2f8851446869059a150e8c7777fa5ce.
// Execute this baseline only in the temporary shell fixture; never rewrite the workflow.
const BASE_DECIDED = String.raw`DECIDED=$(unset GITHUB_OUTPUT; node scripts/ci-card-only.mjs --event="$EVENT_NAME" --base="$BASE_SHA" --base-ref="$BASE_REF" --fresh-main-sha="$FRESH_MAIN_SHA" --head=HEAD --spec-tier="$SPEC_TIER_ARG" --standards-tier="$STANDARDS_TIER_ARG" && printf x)`;
const ZERO_BYTE_REPAIR_PROOF = [
  ['a zero byte inside a word', 'light=tr\\000ue\\n', 'light=true\n'],
  ['a zero byte after the answer', 'light=true\\n\\000', 'light=true\n'],
  ['a zero byte inside a tier', 'light=true\\ntier=sp\\000ec\\n', 'light=true\ntier=spec\n'],
];

function withBaseDecider(script) {
  const assignment = script.split('\n').filter(line => line.trimStart().startsWith('DECIDED=$('));
  expect(assignment).toHaveLength(1);
  return script.replace(assignment[0], `  ${BASE_DECIDED}`);
}

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'ci-spec-tier-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  // Every executable in PATH is fixture-owned; no Git, npm, timeout or host discovery escapes.
  const program = (name, body) => writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  program('tr', 'exec /usr/bin/tr "$@"'); // the real one: it only filters its input
  const env = { PATH: bin, HOME: root, TMPDIR: root, TRACE: join(root, 'trace'), GITHUB_OUTPUT: join(root, 'output'),
    EVENT_NAME: 'pull_request', BASE_REF: '', BASE_SHA: 'a'.repeat(40), MG_BASE_SHA: '', SPEC_TIER: '',
    GIT_STATUS: '0', TIMEOUT_STATUS: '0', PICK_STATUS: '0', PICK_LIST: 'scripts/fixture.test.mjs', NPM_STATUS: '0', QUARANTINE_STATUS: '0' };
  const shell = script => {
    const result = spawnSync('/bin/bash', ['-e', '-c', script], { cwd: root, env, encoding: 'utf8', timeout: 3000, maxBuffer: 1024 * 1024 });
    expect(result.error).toBeUndefined();
    return result;
  };
  const trace = () => existsSync(env.TRACE) ? readFileSync(env.TRACE, 'utf8').trim().split('\n') : [];
  try { return run({ root, env, program, shell, trace }); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

function runDetect({ value, event = 'pull_request', gitStatus = 0, timeoutStatus = 0 } = {}) {
  return fixture(({ env, program, shell, trace }) => {
    if (value === undefined) delete env.SPEC_TIER;
    else env.SPEC_TIER = value;
    Object.assign(env, { EVENT_NAME: event, GIT_STATUS: String(gitStatus), TIMEOUT_STATUS: String(timeoutStatus) });
    program('git', 'printf "git %s\\n" "$*" >> "$TRACE"\nexit "$GIT_STATUS"');
    program('timeout', 'printf "timeout %s\\n" "$*" >> "$TRACE"\n[ "$TIMEOUT_STATUS" -eq 0 ] || exit "$TIMEOUT_STATUS"\nshift\nexec "$@"');
    program('node', 'printf "node %s\\n" "$*" >> "$TRACE"');
    const result = shell(detect.run);
    expect(result.status, result.stderr).toBe(0);
    return trace();
  });
}

describe('spec tier detect interlock', () => {
  it('registers the workflow contract as a scoped repository scan', () => {
    const test = 'scripts/ci/__tests__/ci-spec-light-tier.test.mjs';
    const entry = REPO_SCAN_TESTS.find(candidate => candidate.test === test);
    expect(entry).toMatchObject({ scope: 'files', inputs: [test] });
    expect(DEFERRED_SCAN_TESTS).not.toHaveProperty(test);
    expect(selectScanTests({ changedFiles: ['.github/workflows/ci.yml'] }).scoped).toContain(entry);
    expect(selectScanTests({ changedFiles: ['docs/readme.md'] }).scoped).not.toContain(entry);
    expect(selectScanTests({ changedFiles: [test] }).widened).toContain(entry);
  });

  it('the detect step passes --spec-tier=1 for pr on a pull request, and 0 for every other value', () => {
    for (const value of [undefined, '', '0', '1', 'all', 'PR', ' pr', 'pr']) {
      const calls = runDetect({ value });
      expect(calls.at(-1)).toContain(`--spec-tier=${value === 'pr' ? 1 : 0}`);
      expect(calls.filter(c => c.startsWith('git '))).toHaveLength(value === 'pr' ? 2 : 1);
    }
  });

  it('binds the repository variable via env and pins the guard before any checkout script', () => {
    expect(jobs.changes.outputs.tier).toBe('${{ steps.detect.outputs.tier }}');
    // The tests are picked for the tier this run decided on, not for a fixed one.
    const pick = jobs['spec-tests'].steps.find((s) => s.run?.includes('scripts/ci/spec-tests.mjs'));
    expect(pick.env).toEqual({ TIER: '${{ needs.changes.outputs.tier }}' });
    expect(pick.run).toContain('node scripts/ci/spec-tests.mjs --part=${{ matrix.part }}/5 --tier="$TIER"');
    expect(detect.env.SPEC_TIER).toBe('${{ vars.WE_SPEC_LIGHT_TIER }}');
    expect(detect.run).not.toContain('${{');
    expect(detect.run.trimStart()).toMatch(/^SPEC_TIER_ARG=0\n/);
    const calls = runDetect({ value: 'pr' });
    expect(calls.slice(0, 4)).toEqual([`timeout 20 ${DECIDER_GUARD}`, DECIDER_GUARD, `timeout 20 ${DECIDER_GUARD}`, DECIDER_GUARD]);
    expect(detect.run.indexOf('SPEC_TIER_ARG=0')).toBeLessThan(detect.run.indexOf('sh scripts/ci/fetch-main-history.sh'));
    expect(detect.run).toContain('--base-ref="$BASE_REF" --fresh-main-sha="$FRESH_MAIN_SHA"');
    expect(detect.run).toContain('--head=HEAD --spec-tier="$SPEC_TIER_ARG"');
  });

  it.each([
    ['classifier change', 1, 0], ['workflow change', 1, 0], ['package change', 1, 0],
    ['missing HEAD^1', 128, 0], ['git error', 2, 0], ['timeout', 0, 124], ['timeout error', 0, 127],
  ])('keeps the tier off for %s', (_name, gitStatus, timeoutStatus) => {
    const calls = runDetect({ value: 'pr', gitStatus, timeoutStatus });
    expect(calls.filter(c => c.startsWith('git '))).toHaveLength(timeoutStatus ? 0 : 2);
    expect(calls.filter(c => c.startsWith('node '))).toEqual([]); // no tier: the script is not even asked
  });

  it.each(['merge_group', 'push', 'workflow_dispatch'])('keeps the tier off for event=%s', event => {
    expect(runDetect({ value: 'pr', event }).filter(c => c.startsWith('node ') && !c.includes('--spec-tier=0'))).toEqual([]);
    if (event !== 'merge_group') expect(runDetect({ value: 'pr', event })).toEqual([]);
  });
});

describe('the answer of the deciding script', () => {
  // The script's answer, with the tiers this step allowed: git stub exit 0 = deciding files untouched.
  const answer = (said, { untouched = true, group = true, event = 'pull_request', bytes, exitStatus = 0, script = detect.run } = {}) => fixture(({ env, program, shell }) => {
    Object.assign(env, { SPEC_TIER: 'pr', EVENT_NAME: event, BASE_REF: 'main', MG_BASE_REF: 'refs/heads/main', SAID: said });
    program('git', ['case "$*" in', `  rev-parse*|merge-base*) printf "%s\\n" ${'c'.repeat(40)} ;;`, `  *"diff --quiet"*HEAD^1*) exit ${untouched ? 0 : 1} ;;`, `  *"diff --quiet"*) exit ${group ? 0 : 1} ;;`, 'esac'].join('\n'));
    program('timeout', 'shift\nexec "$@"');
    program('sh', 'exit 0');
    program('node', `[ -z "\${GITHUB_OUTPUT+set}" ] || exit 9\n${bytes ? `printf '${bytes}'` : 'printf "%s\\n" "$SAID"'}\nexit ${exitStatus}`);
    const result = shell(script);
    return { ...result, output: existsSync(env.GITHUB_OUTPUT) ? readFileSync(env.GITHUB_OUTPUT, 'utf8') : '' };
  });
  const written = (said, options) => {
    const result = answer(said, options);
    expect(result.status, result.stderr).toBe(0);
    return result.output;
  };
  const expectFailedDecider = result => {
    expect(result.status, result.stderr).toBe(7);
    expect(result.output).toBe('');
  };

  it.each(['pull_request', 'merge_group'])('fails the detect step when the deciding script exits nonzero after printing light=true on %s', event => {
    expectFailedDecider(answer('light=true', { event, exitStatus: 7 }));
  });

  it('the failure-propagation test rejects removal of the pipeline pipefail protection', () => {
    expect(detect.run).toContain('set -o pipefail;');
    const mutant = detect.run.replace('set -o pipefail;', '');
    const result = answer('light=true', { exitStatus: 7, script: mutant });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe('light=true\n');
    expect(() => expectFailedDecider(result)).toThrow();
  });

  it.each(['light=false', 'light=true', 'light=true\ntier=spec', 'light=true\ntier=standards'])('passes on %j where it is allowed', (said) => {
    expect(written(said)).toBe(`${said}\n`);
  });
  it.each([
    ['a tier this step did not allow', 'light=true\ntier=standards', { untouched: false }],
    ['the spec tier with deciding files changed', 'light=true\ntier=spec', { untouched: false }],
    ['the spec tier in the queue', 'light=true\ntier=spec', { event: 'merge_group' }],
    ['an unknown tier', 'light=true\ntier=other', {}],
    ['a second answer after the first', 'light=false\nlight=true', {}],
    ['another spelling of an output', 'light=true\ntier<<X\nstandards\nX', {}],
    ['no answer', '', {}],
  ])('%s means the full suite', (_name, said, options) => {
    expect(written(said, options)).toBe('light=false\n');
  });

  it('plain light=true in the queue needs the whole group to leave the deciding files alone', () => {
    expect(written('light=true', { event: 'merge_group', group: false })).toBe('light=false\n');
    expect(written('light=true', { group: false })).toBe('light=true\n');
  });

  // The two guards answer on their own: the first parent may be clean while main shows a change.
  it.each(['pull_request', 'merge_group'])('a standards answer needs the guard against main too, on %s', (event) => {
    expect(written('light=true\ntier=standards', { event, group: false })).toBe('light=false\n');
  });

  it.each(['light=true\n', 'light=true\n\n', 'light=true\ntier=spec\n', 'light=true\ntier=standards\n'])('extra blank lines in %j mean the full suite', (said) => {
    expect(written(said)).toBe('light=false\n');
  });

  // Repair proof: the shell drops these zero bytes without the byte filter.
  it.each(ZERO_BYTE_REPAIR_PROOF)('%s means the full suite (repair proof)', (_name, bytes) => {
    expect(written('', { bytes })).toBe('light=false\n');
  });

  it.each(ZERO_BYTE_REPAIR_PROOF)('baseline check: %s would accept a light answer before the repair', (_name, bytes, baselineOutput) => {
    const baseline = written('', { bytes, script: withBaseDecider(detect.run) });
    expect(baseline).toBe(baselineOutput);
    expect(baseline).not.toBe('light=false\n');
  });

  // Regression coverage: command substitution already preserves this control byte.
  it('another control byte means the full suite (regression coverage)', () => {
    const bytes = 'light=true\\001\\n';
    expect(written('', { bytes })).toBe('light=false\n');
    expect(written('', { bytes, script: withBaseDecider(detect.run) })).toBe('light=false\n');
  });

  describe.each(['pull_request', 'merge_group'])('on %s', event => {
    it('plain light=true with changed deciding files means the full suite', () => {
      expect(written('light=true', { untouched: false, event })).toBe('light=false\n');
    });

    it.each([true, false])('delimiter-bearing answers mean the full suite (untouched=%s)', untouched => {
      for (const said of [
        'light=true/extra',
        'light=false/extra',
        'light=false/\nlight=true\ntier=standards',
        'light=true\ntier=spec/1/\ntier=standards',
        'light=true\ntier=standards/0/1',
        'light=true/\nlight=true\ntier=spec',
      ]) {
        expect(written(said, { untouched, event }), JSON.stringify(said)).toBe('light=false\n');
      }
    });

    it.each([
      'light=true\r\ntier=standards', 'light=true\u2028tier=standards',
      'light=true\ntier=standards\nlight=true', 'light=true\ntier=spec\ntier=standards',
      'light=true`extra`', '"light=true"', '--light=true', 'light=true/..',
      'ｌight=true', 'light=true\u200b', 'light=truelight=true',
    ])('altered answer %j means the full suite', said => {
      expect(written(said, { event })).toBe('light=false\n');
    });
  });
});

describe('standards tier detect interlock', () => {
  const sha = 'c'.repeat(40);
  // git stub: the two `diff --quiet` guards are told apart by their left side (HEAD^1 or the merge base with main).
  function detectStandards({ event = 'merge_group', firstParent = 0, fromMain = 0, fetch = 0, bases = sha, mgRef = 'refs/heads/main' } = {}) {
    return fixture(({ env, program, shell, trace }) => {
      Object.assign(env, { EVENT_NAME: event, BASE_REF: event === 'pull_request' ? 'main' : '', MG_BASE_REF: mgRef,
        FIRST: String(firstParent), MAIN: String(fromMain), FETCH: String(fetch), BASES: bases, SHA: sha });
      program('git', ['printf "git %s\\n" "$*" >> "$TRACE"', 'case "$*" in',
        '  *fetch*) exit "$FETCH" ;;', '  rev-parse*) printf "%s\\n" "$SHA" ;;', '  merge-base*) printf "%s\\n" "$BASES" ;;',
        '  *"HEAD^1"*) exit "$FIRST" ;;', '  diff*) exit "$MAIN" ;;', 'esac'].join('\n'));
      program('timeout', 'shift\nexec "$@"');
      program('sh', 'printf "sh %s\\n" "$*" >> "$TRACE"\nexit "$FETCH"');
      program('node', 'printf "node %s\\n" "$*" >> "$TRACE"');
      const result = shell(detect.run);
      expect(result.status, result.stderr).toBe(0);
      return trace();
    });
  }

  it.each(['pull_request', 'merge_group'])('turns the tier on for %s with untouched deciding files', (event) => {
    expect(detectStandards({ event }).at(-1)).toContain('--standards-tier=1');
  });

  // Each script of the checkout tries to answer for the step. Where the deciding files differ, neither may run.
  it.each([
    ['a request that changes a deciding file', { event: 'pull_request', firstParent: 1 }],
    ['a queue entry that changes a deciding file', { firstParent: 1 }],
    ['a queue group with an earlier such entry', { fromMain: 1 }],
    ['a push', { event: 'push' }],
  ])('runs no script of the checkout for %s, and answers full', (_name, options) => {
    fixture(({ root, env, program, shell, trace }) => {
      const { event = 'merge_group', firstParent = 0, fromMain = 0 } = options;
      Object.assign(env, { EVENT_NAME: event, BASE_REF: event === 'pull_request' ? 'main' : '', MG_BASE_REF: 'refs/heads/main',
        FIRST: String(firstParent), MAIN: String(fromMain), SHA: sha });
      program('git', ['case "$*" in', '  *fetch*) exit 0 ;;', '  rev-parse*|merge-base*) printf "%s\\n" "$SHA" ;;',
        '  *"HEAD^1"*) exit "$FIRST" ;;', '  diff*) exit "$MAIN" ;;', 'esac'].join('\n'));
      program('timeout', 'shift\nexec "$@"');
      const forge = 'printf "ran\\n" >> "$TRACE"\nprintf "light=true\\nx<<light=false\\n" >> "${GITHUB_OUTPUT:-/dev/null}"';
      program('sh', forge);
      program('node', forge);
      const result = shell(detect.run);
      expect(result.status, result.stderr).toBe(0);
      expect(trace()).toEqual([]);
      expect(readFileSync(join(root, 'output'), 'utf8')).toBe('light=false\n');
    });
  });

  it('runs no checkout script in a merge group before the group is checked', () => {
    expect(detectStandards().some(c => c.startsWith('sh '))).toBe(false);
  });

  it.each([
    ['deciding files changed by the last entry', { firstParent: 1 }],
    ['deciding files changed anywhere in the group', { fromMain: 1 }],
    ['unfetchable main', { fetch: 1 }],
    ['several merge bases', { bases: `${sha}\n${sha}` }],
    ['no merge base', { bases: '' }],
    ['a queue for another branch', { mgRef: 'refs/heads/lane/x' }],
    ['a push', { event: 'push' }],
  ])('keeps the tier off for %s', (_name, options) => {
    expect(detectStandards(options).filter(c => c.startsWith('node ') && !c.includes('--standards-tier=0'))).toEqual([]);
  });
});

describe('spec-tests job', () => {
  it('uses exactly five hosted parts without a full-run receipt, coverage or timing upload', () => {
    const job = jobs['spec-tests'];
    expect(job).toBeDefined();
    expect(job.needs).toBe('changes');
    expect(job.if).toBe(specCondition);
    expect(job['runs-on']).toBe('ubuntu-latest');
    expect(job['timeout-minutes']).toBe(25);
    expect(job.strategy).toEqual({ 'fail-fast': false, matrix: { part: [1, 2, 3, 4, 5] } });
    expect(job.name).toBeUndefined();
    expect(job.env).toEqual(jobs['test-shard'].env);
    for (const step of job.steps) {
      expect(step.if).toBeUndefined();
      expect(step['continue-on-error']).toBeUndefined();
      expect(JSON.stringify(step.env ?? {})).not.toContain('secrets.');
    }
    expect(JSON.stringify(job.env)).not.toContain('secrets.');
    expect(JSON.stringify(job.steps)).not.toMatch(/test:coverage|upload-artifact|timing-unit|Full test run \(no quarantine exclusions\)/);
    const start = jobs['test-shard'].steps.findIndex(s => s.name === 'Checkout WE');
    const install = jobs['test-shard'].steps.findIndex(s => s.name === 'Install');
    const setup = jobs['test-shard'].steps.slice(start, install + 1).map(({ if: _condition, ...step }) => step);
    expect(job.steps.slice(0, setup.length)).toEqual(setup);
    expect(job.steps[1]).toMatchObject({ name: 'Fetch main history (blobless)', 'timeout-minutes': 9 });
    expect(jobs.test.needs).toContain('spec-tests');
  });

  it.each([
    ['picker failure', 'scripts/fixture.test.mjs', 7, 0, 1],
    ['empty list', '', 0, 0, 1],
    ['test failure', 'scripts/fixture.test.mjs', 0, 9, 9],
    ['successful list', 'scripts/one.test.mjs\nscripts/two.test.mjs', 0, 0, 0],
    ['quarantine failure', 'scripts/fixture.test.mjs', 0, 0, 1, 8],
  ])('executes the actual step with %s', (_name, list, pickStatus, npmStatus, expected, quarantineStatus = 0) => {
    const job = jobs['spec-tests'];
    expect(job).toBeDefined();
    const step = job.steps.find(s => s.run?.includes('node scripts/ci/spec-tests.mjs'));
    expect(step).toBeDefined();
    fixture(({ env, program, shell, trace }) => {
      Object.assign(env, { TIER: 'standards', PICK_LIST: list, PICK_STATUS: String(pickStatus), NPM_STATUS: String(npmStatus), QUARANTINE_STATUS: String(quarantineStatus) });
      program('node', 'printf "node %s\\n" "$*" >> "$TRACE"\ncase "$1" in\nscripts/ci/spec-tests.mjs) printf "%s" "$PICK_LIST"; exit "$PICK_STATUS" ;;\nscripts/ci/quarantine-skip.mjs) printf "%s" "--exclude=scripts/quarantined.test.mjs"; exit "$QUARANTINE_STATUS" ;;\n*) exit 99 ;;\nesac');
      program('npm', 'printf "npm %s\\n" "$*" >> "$TRACE"\nexit "$NPM_STATUS"');
      const result = shell(step.run.replaceAll('${{ matrix.part }}', '3'));
      expect(result.status, result.stderr).toBe(expected);
      expect(trace()[0]).toBe('node scripts/ci/spec-tests.mjs --part=3/5 --tier=standards');
      if (pickStatus || !list) {
        expect(trace()).toHaveLength(1);
        expect(result.stdout + result.stderr).toContain('::error::');
      } else if (quarantineStatus) {
        expect(trace()).toEqual(['node scripts/ci/spec-tests.mjs --part=3/5 --tier=standards','node scripts/ci/quarantine-skip.mjs']);
        expect(result.stdout + result.stderr).toContain('::error::');
      } else {
        expect(trace().at(-1)).toBe(`npm run test:unit -- ${list.replaceAll('\n', ' ')} --exclude=scripts/quarantined.test.mjs`);
      }
    });
  });
});

describe('spec smoke and reader interlocks', () => {
  it('runs every smoke work step for spec and full runs, and omits them for cards', () => {
    const work = jobs.smoke.steps.slice(1);
    // Includes the rendered-content step added after the prep baseline.
    expect(work.length).toBeGreaterThanOrEqual(8);
    for (const step of work) expect(step.if).toBe(smokeCondition);
    const gate = jobs.smoke.steps[0].run;
    const run = (changes, light, tier) => fixture(({ shell }) => shell(gate.replaceAll('${{ needs.changes.result }}', changes)
      .replaceAll('${{ needs.changes.outputs.light }}', light).replaceAll('${{ needs.changes.outputs.tier }}', tier)));
    for (const [light, tier, omitted] of [['true', 'spec', false], ['true', 'standards', false], ['true', '', true], ['false', '', false]]) {
      const result = run('success', light, tier);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.includes('intentionally not run')).toBe(omitted);
    }
    // Fails closed: no decision, an unknown tier, or a tier without light=true.
    for (const changes of ['failure', 'cancelled', 'skipped', '']) expect(run(changes, 'true', 'standards').status).toBe(1);
    expect(run('success', 'true', 'unknown').status).toBe(1);
    for (const light of ['false', '']) expect(run('success', light, 'standards').status).toBe(1);
  });

  it('workflow-generated spec check names cannot certify full CI to either S1 reader', () => {
    fixture(({ root }) => {
      mkdirSync(join(root, '.github/workflows'), { recursive: true });
      writeFileSync(join(root, '.github/workflows/ci.yml'), workflowText);
      const files = scopedScanFiles(readdirSync(join(root, '.github/workflows')).map(name => `.github/workflows/${name}`));
      for (const file of files) {
        const job = yaml.load(readFileSync(join(root, file), 'utf8')).jobs['spec-tests'];
        expect(job).toBeDefined();
        const sha = 'a'.repeat(40);
        const check = (name, id) => ({ id, name, head_sha: sha, status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 500 } });
        const test = check('test', 100);
        const workflowRuns = [{ id: 900, path: '.github/workflows/ci.yml', head_sha: sha, check_suite_id: 500, status: 'completed', conclusion: 'success', run_attempt: 1 }];
        expect(ciGreenOnSha({ headSha: sha, checkRuns: [test], workflowRuns, nowMs: 0 }).ok).toBe(true);
        expect(testCheckEvidence({ total_count: 1, check_runs: [test] }, sha)).toMatchObject({ conclusion: 'success' });
        const names = job.strategy.matrix.part.map(part => `${job.name ?? 'spec-tests'} (${part})`);
        const checkRuns = [test, ...names.map((name, index) => check(name, 101 + index))];
        expect(ciGreenOnSha({ headSha: sha, checkRuns, workflowRuns, nowMs: 0 })).toMatchObject({ ok: false, detail: expect.stringMatching(/light/i) });
        expect(testCheckEvidence({ total_count: checkRuns.length, check_runs: checkRuns }, sha)).toBeNull();
      }
    });
  });
});
