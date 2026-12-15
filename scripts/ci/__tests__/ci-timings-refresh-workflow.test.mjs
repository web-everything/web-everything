// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import { readAuthorActorStamps } from '../../lib/review-independence.mjs';

const workflow = yaml.load(readFileSync(new URL('../../../.github/workflows/ci-timings-refresh.yml', import.meta.url), 'utf8'));
const measureSteps = workflow.jobs.measure?.steps ?? [];
const steps = workflow.jobs.publish?.steps ?? [];
const mintAction = 'actions/create-github-app-token@a8d616148505b5069dccd32f177bb87d7f39123b';
const download = measureSteps.find(step => step.run?.includes('refresh-timings.mjs --runs=5 --min-stale=1.15'));
const publish = steps.find(step => step.run?.includes('gh pr create'));
const mint = steps.find(step => step.id === 'publication-token');
const branch = measureSteps.find(step => step.id === 'branch');
const LS_REMOTE = 'git ls-remote --heads origin refs/heads/ci/refresh-test-timings';
// Create-only: an empty lease expectation means the remote ref must not exist (checked server-side too).
const PUSH = 'git push --force-with-lease=refs/heads/ci/refresh-test-timings: origin HEAD:refs/heads/ci/refresh-test-timings';
const PUBLICATION_GATE = "steps.branch.outputs.exists == 'true' || steps.timings.outputs.changed == 'true'";

// Execute the workflow's actual shell with stateful Git/GitHub doubles; never touch a checkout or network.
function publicationProbe({ exists = false, open = false, failCreate = false, failLookup = false, appears = false, held = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'timings-publication-'));
  const output = join(root, 'output');
  const prelude = `
    timeout() { shift; "$@"; }
    exists=${Number(exists)}
    open=${Number(open)}
    git() {
      case "$1" in
        rev-parse) [ "$*" = 'rev-parse --verify HEAD' ] || return 99; echo 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ;;
        ls-remote) if [ "$exists" = 1 ]; then echo 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa refs/heads/ci/refresh-test-timings'; fi ;;
        diff) return 1 ;;
        status) echo ' M scripts/ci/test-timings.json' ;;
        push) echo PUSH; exists=1 ;;
        switch|config|add|commit) echo "WRITE $*" ;;
        *) echo "Unexpected git call: $*" >&2; return 99 ;;
      esac
    }
    gh() {
      case "$1 $2" in
        'auth setup-git') : ;;
        'pr list')
          echo 'LOOKUP' >&2
          if [ "\${FAIL_LOOKUP:-0}" = 1 ]; then return 1; fi
          case "$*" in *labels*) echo "\${HELD:-0}" ;; *) echo "$open" ;; esac ;;
        'pr edit') echo "EDIT $*" ;;
        'pr create')
          echo "CREATE $*"
          if [ "\${FAIL_CREATE:-0}" = 1 ]; then return 1; fi
          open=1 ;;
        *) echo "Unexpected gh call: $*" >&2; return 99 ;;
      esac
    }
  `;
  const evaluate = (condition, outputs) => condition.split(' || ').some(term => {
    const match = /^steps\.(branch|timings)\.outputs\.(exists|changed) == '(true|false)'$/.exec(term);
    if (!match) throw new Error(`Unsupported workflow condition: ${condition}`);
    return outputs[match[1]]?.[match[2]] === match[3];
  });
  try {
    // A first attempt fails after pushing; a second attempt starts with that retained remote state.
    const first = failCreate ? spawnSync('bash', ['-e', '-c', `${prelude}\n${publish.run}`], {
      cwd: root, encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, FAIL_CREATE: String(Number(failCreate)), FAIL_LOOKUP: String(Number(failLookup)) },
    }) : null;
    const retained = exists || Boolean(first?.stdout.includes('PUSH'));
    const check = spawnSync('bash', ['-e', '-c', `${prelude}\nexists=${Number(retained)}\n${branch.run}`], {
      cwd: root, encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, GITHUB_OUTPUT: output, WORKFLOW_SHA: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    });
    expect(check.status, check.stderr).toBe(0);
    const outputs = { branch: Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map(line => line.split('='))), timings: {} };
    const timings = measureSteps.find(step => step.id === 'timings');
    const refreshed = evaluate(timings.if, outputs);
    if (refreshed) outputs.timings.changed = 'true';
    const token = mint.if === undefined;
    const second = evaluate(publish.if, outputs)
      ? spawnSync('bash', ['-e', '-c', `${prelude}\nexists=${Number(retained || appears)}\n${publish.run}`], {
        cwd: root, encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024,
        env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, FAIL_CREATE: '0', FAIL_LOOKUP: String(Number(failLookup)), HELD: String(held) },
      })
      : { status: 0, stdout: '', stderr: '' };
    return { first, second, refreshed, token };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('CI timing refresh publication recovery', () => {
  it('labels newly created timing PRs for review discovery', () => {
    const { second } = publicationProbe();
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toMatch(/^CREATE pr create .* --label review:human(?: |$)/m);
  });

  it('appends exactly one author actor stamp after a blank line in the PR body', () => {
    const { second } = publicationProbe();
    expect(second.status, second.stderr).toBe(0);
    const body = second.stdout.match(/^CREATE pr create .* --body ([\s\S]*)/m)?.[1]?.trimEnd();
    expect(body).toBe('Refresh unit shard timings from the latest successful main CI push. Requires one report per CI unit shard and 90% current test-file coverage; only current test files are kept, and soak timings are preserved.\n\n<!-- authored-by-actor: github-actions:ci-refresh-test-timings -->');
    expect(readAuthorActorStamps(body)).toEqual(['github-actions:ci-refresh-test-timings']);
  });

  it('holds for a human and never stamps the automation as author for a branch this run did not create', () => {
    const { second } = publicationProbe({ appears: true });
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain('CREATE pr create');
    expect(second.stdout).toMatch(/--label review:human/);
    expect(second.stdout).not.toContain('review:pending');
    expect(second.stdout).not.toContain('authored-by-actor');
    expect(second.stdout).not.toContain('PUSH');
  });

  it('holds an already-open unlabelled refresh PR for a human, and leaves a held one alone', () => {
    const bare = publicationProbe({ exists: true, open: true, held: 0 }).second;
    expect(bare.status, bare.stderr).toBe(0);
    expect(bare.stdout).toMatch(/EDIT pr edit ci\/refresh-test-timings --add-label review:human/);
    // Only the blocking review labels count as a hold; a non-blocking review:* label (e.g. awaiting-advisory) does not.
    expect(publish.run).not.toContain('startswith("review:")');
    for (const l of ['review:pending', 'review:human', 'review:changes', 'review:accepted']) expect(publish.run).toContain(`. == "${l}"`);
    expect(publish.run).toMatch(/held=\$\(timeout 30s gh pr list --head ci\/refresh-test-timings --base main --state open --json labels/);
    const held = publicationProbe({ exists: true, open: true, held: 1 }).second;
    expect(held.status, held.stderr).toBe(0);
    expect(held.stdout).not.toContain('EDIT');
  });

  it('does not create or emit a review label or author stamp when the PR is already open', () => {
    const { second } = publicationProbe({ exists: true, open: true });
    expect(second.status, second.stderr).toBe(0);
    expect(second.stderr).toContain('LOOKUP');
    expect(second.stdout).not.toContain('CREATE');
    expect(second.stdout + second.stderr).not.toContain('review:pending');
    expect(second.stdout + second.stderr).not.toContain('authored-by-actor:');
    expect(readAuthorActorStamps(second.stdout + second.stderr)).toEqual([]);
  });

  it('recovers after a successful push followed by failed PR creation without rewriting the branch', () => {
    const { first, second, refreshed, token } = publicationProbe({ failCreate: true });
    expect(first.status).not.toBe(0);
    expect(first.stdout).toContain('PUSH');
    expect(first.stdout).toContain('CREATE');
    expect(refreshed).toBe(false);
    expect(token).toBe(true);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain('CREATE');
    expect(second.stdout).not.toMatch(/PUSH|WRITE/);
  });

  it('preserves an existing branch and avoids duplicate creation when its PR is open', () => {
    const { second, refreshed } = publicationProbe({ exists: true, open: true });
    expect(refreshed).toBe(false);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stderr).toContain('LOOKUP');
    expect(second.stdout).not.toMatch(/CREATE|PUSH|WRITE/);
  });

  it('fails closed when the open PR lookup fails', () => {
    const { second } = publicationProbe({ exists: true, failLookup: true });
    expect(second.status).not.toBe(0);
    expect(second.stdout).not.toMatch(/CREATE|PUSH|WRITE/);
  });

  it('resumes PR creation when the branch appears during refresh without rewriting it', () => {
    const { second, refreshed } = publicationProbe({ appears: true });
    expect(refreshed).toBe(true);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain('CREATE');
    expect(second.stdout).not.toMatch(/PUSH|WRITE/);
  });

  it('still pushes fresh timings and creates a PR when the branch is absent', () => {
    const { second } = publicationProbe();
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain('PUSH');
    expect(second.stdout).toContain('CREATE');
  });
});

describe('CI timing refresh workflow permissions and publication', () => {
  it('refuses timings when main moves between measurement and publication, or checkout evidence is unreadable', () => {
    const root = mkdtempSync(join(tmpdir(), 'timings-checkout-'));
    const output = join(root, 'output');
    const reads = join(root, 'branch-reads');
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args) => {
      const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
        cwd: root, env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
      });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    const publicationBranch = steps.find(step => step.id === 'branch');
    const check = (step, sha, unreadable = false) => {
      writeFileSync(output, '');
      writeFileSync(reads, '');
      const result = spawnSync('bash', ['-e', '-c', `
        timeout() { shift; "$@"; }
        git() {
          case "$1" in
            rev-parse) [ "$UNREADABLE" = false ] || return 1; command git "$@" ;;
            ls-remote) echo READ >> "$BRANCH_READS" ;;
            *) echo "Unexpected git call: $*" >&2; return 99 ;;
          esac
        }
        ${step.run}
      `], {
        cwd: root, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
        env: { ...env, GITHUB_OUTPUT: output, WORKFLOW_SHA: sha, UNREADABLE: String(unreadable), BRANCH_READS: reads },
      });
      return { ...result, outputs: readFileSync(output, 'utf8'), reads: readFileSync(reads, 'utf8') };
    };
    try {
      git('-c', 'init.templateDir=', 'init', '-q');
      git('symbolic-ref', 'HEAD', 'refs/heads/main');
      writeFileSync(join(root, 'a.test.mjs'), '// measured test');
      git('add', 'a.test.mjs');
      const measuredSha = git('commit-tree', git('write-tree'), '-m', 'measured main');
      git('update-ref', 'refs/heads/main', measuredSha);
      const measured = check(branch, measuredSha);
      expect(measured.status, measured.stdout + measured.stderr).toBe(0);
      expect(measured.outputs).toBe('exists=false\n');
      const same = check(publicationBranch, measuredSha);
      expect(same.status, same.stdout + same.stderr).toBe(0);
      expect(same.outputs).toBe('exists=false\n');
      expect(same.reads).toBe('READ\n');

      // Moving main adds an unmeasured test, dropping the old map's current-file coverage to 50%.
      writeFileSync(join(root, 'b.test.mjs'), '// added after measurement');
      git('add', 'b.test.mjs');
      const advancedSha = git('commit-tree', git('write-tree'), '-p', measuredSha, '-m', 'advanced main');
      git('update-ref', 'refs/heads/main', advancedSha);
      const refused = (step, sha, unreadable = false) => {
        const result = check(step, sha, unreadable);
        expect(result.status, result.stdout + result.stderr).not.toBe(0);
        expect(result.stdout).toContain('::error::unbound-timings-checkout; rerun this workflow on main');
        expect(result.outputs).toBe('');
        expect(result.reads).toBe('');
      };
      refused(publicationBranch, measuredSha);
      refused(branch, measuredSha);
      refused(publicationBranch, '');
      refused(publicationBranch, 'main');
      refused(publicationBranch, advancedSha, true);
      refused(branch, advancedSha, true);

      // Both literal main checkouts must use the same trusted run context, never a measurement output.
      expect(branch.env).toEqual({ WORKFLOW_SHA: '${{ github.sha }}' });
      expect(publicationBranch.env).toEqual({ WORKFLOW_SHA: '${{ github.sha }}' });
      expect(measureSteps[0].with.ref).toBe('main');
      expect(steps[0].with.ref).toBe('main');
      expect(measureSteps.indexOf(branch)).toBeLessThan(measureSteps.indexOf(download));
      expect(steps.indexOf(publicationBranch)).toBeLessThan(steps.findIndex(step => step.id === 'artifact'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('grants github.token only read scopes: actions to download artifacts, contents to check out', () => {
    expect(download.env.GH_TOKEN).toBe('${{ github.token }}');
    expect(workflow.jobs.measure.permissions).toBeUndefined();
    expect(workflow.permissions).toEqual({ actions: 'read', contents: 'read' });
  });

  it('measure holds no secret or environment and publish runs no dependency code', () => {
    expect(JSON.stringify(workflow.jobs.measure)).not.toMatch(/secrets\./);
    expect(workflow.jobs.measure.environment).toBeUndefined();
    expect(JSON.stringify(workflow.jobs.publish)).not.toMatch(/\bnpm\b|\bnpx\b|\bnode\b|setup-node|actions\/cache/);
  });

  it('schedules a weekly refresh and allows a manual run', () => {
    expect(workflow.on.schedule).toHaveLength(1);
    expect(workflow.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* [0-6]$/);
    expect(workflow.on).toHaveProperty('workflow_dispatch');
  });

  it('refreshes only on the weekly schedule or a manual run, never per main CI completion', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(workflow.on).not.toHaveProperty('workflow_run');
    expect(workflow.jobs.measure.if).toBe("github.event_name == 'workflow_dispatch' || github.event_name == 'schedule'");
    expect(download.run).toBe('node scripts/ci/refresh-timings.mjs --runs=5 --min-stale=1.15');
  });

  it('mints a publication App token scoped to the current repository with contents and PR write access', () => {
    expect(mint.uses).toBe(mintAction);
    expect(workflow.jobs.publish.environment).toBe('we-app');
    expect(mint.with).toEqual({
      'app-id': '${{ vars.WE_APP_ID }}',
      'private-key': '${{ secrets.WE_APP_PRIVATE_KEY }}',
      owner: 'web-everything',
      repositories: 'web-everything',
      'permission-contents': 'write',
      'permission-pull-requests': 'write',
    });
    expect(steps.indexOf(mint)).toBeLessThan(steps.indexOf(publish));
  });

  it('uses the App token for both git push and PR creation so their events trigger required CI', () => {
    const checkout = steps.find(step => step.uses?.startsWith('actions/checkout@'));
    expect(checkout.with['persist-credentials']).toBe(false);
    expect(publish.env.GH_TOKEN).toBe('${{ steps.publication-token.outputs.token }}');
    expect(publish.run).toContain('gh auth setup-git --hostname github.com');
    expect(publish.run.indexOf('gh auth setup-git')).toBeLessThan(publish.run.indexOf('git push'));
    expect(publish.run).toContain(PUSH);
    expect(publish.run).toContain('gh pr create --base main --head ci/refresh-test-timings');
  });

  it('fails closed without an App token rather than falling back to workflow-trigger-suppressing github.token', () => {
    expect(mint.if).toBeUndefined();
    expect(publish.if).toBe(PUBLICATION_GATE);
    expect(publish['continue-on-error']).toBeUndefined();
    expect(mint['continue-on-error']).toBeUndefined();
    expect(publish.env.GH_TOKEN).not.toMatch(/github\.token|GITHUB_TOKEN|\|\|/);
    expect(measureSteps.find(step => step.id === 'timings').run).toContain('git diff --quiet -- scripts/ci/test-timings.json');
  });
});

describe('CI timing refresh workflow never overwrites an existing refresh branch', () => {
  it('checks for the branch after checkout, skips refresh when it exists, and still permits publication recovery', () => {
    expect(measureSteps.indexOf(branch)).toBe(1);
    expect(branch.run).toContain(LS_REMOTE);
    expect(branch.run).toMatch(/if \[ -n "\$refs" \]; then[\s\S]*echo "exists=true" >> "\$GITHUB_OUTPUT"[\s\S]*else\s+echo "exists=false" >> "\$GITHUB_OUTPUT"/);
    const timings = measureSteps.find(step => step.id === 'timings');
    for (const step of measureSteps.slice(2)) {
      const gate = step.uses?.startsWith('actions/upload-artifact@') ? "steps.timings.outputs.changed == 'true'" : "steps.branch.outputs.exists == 'false'";
      expect(step.if, step.name ?? step.uses).toBe(gate);
    }
    expect(measureSteps.indexOf(timings)).toBeGreaterThan(measureSteps.indexOf(branch));
    expect(workflow.jobs.publish.needs).toBe('measure');
  });

  it('rechecks the branch and keeps all branch writes inside the absent-branch guard', () => {
    const recheck = publish.run.indexOf(LS_REMOTE);
    expect(recheck).toBeGreaterThan(-1);
    expect(recheck).toBeLessThan(publish.run.indexOf('git switch -c'));
    const beforeLookup = publish.run.split('open_prs=$(timeout 30s gh pr list')[0];
    expect(beforeLookup).toMatch(/if \[ -z "\$refs" \]; then[\s\S]*git switch -c[\s\S]*git push[^\n]*\n(?:\s*created=1\n)?fi/);
    expect(publish.run).toContain("gh pr list --head ci/refresh-test-timings --state open --json number --jq 'length'");
  });

  it('pushes create-only, never with --force, -f or a + refspec', () => {
    const pushes = publish.run.split('\n').map(line => line.trim()).filter(line => line.startsWith('git push'));
    expect(pushes).toEqual([PUSH]);
    expect(publish.run).not.toMatch(/\s(?:--force|-f)(?:\s|$)|\s\+\S*:/);
  });

  it('the push refuses a branch created after the final check, even as a fast-forward, and leaves it unchanged', () => {
    const root = mkdtempSync(join(tmpdir(), 'timings-push-'));
    // Hermetic: no host git config or hooks.
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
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
