/**
 * @file daemon-soak-scope.test.mjs — proves `daemon-soak-scope.mjs`'s exported pattern (a) behaves the way
 * `.github/workflows/ci.yml`'s "Does this PR touch daemon code?" grep step intends, and (b) is byte-identical
 * to that step's own embedded pattern, so any future hand-edit to either copy without the other reddens here
 * immediately rather than silently drifting (see that module's header comment for why the two can't literally
 * share one string: ci.yml's step runs as plain bash before `npm ci`, so it cannot `import` this file).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { DAEMON_SOAK_SCOPE_SOURCE, DAEMON_SOAK_SCOPE_PATTERN, isDaemonSoakScopePath, touchesDaemonSoakScope } from '../daemon-soak-scope.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CI_YML = join(HERE, '..', '..', '..', '.github', 'workflows', 'ci.yml');

describe('daemon-soak-scope', () => {
  it('review-job-pattern-red-green: includes the IO factory, with an anchored suffix', () => {
    expect(isDaemonSoakScopePath('scripts/operations/review-job.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/review-job.mjs.backup')).toBe(false);
  });
  it('matches paths the daemon-soak job is meant to catch', () => {
    expect(isDaemonSoakScopePath('scripts/conveyor/soak/breaks/index.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('skills-src/conveyor/SKILL.md')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/daemon-rebuild.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/gh-app-shim.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/main-staleness.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lane-pool.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lane-pool-anything.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/review-set-label.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/reconcile-dispatch.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/fix-dispatch-cli.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('vitest.soak.config.ts')).toBe(true);
  });

  it('does not match unrelated paths', () => {
    expect(isDaemonSoakScopePath('src/_data/blocks.json')).toBe(false);
    expect(isDaemonSoakScopePath('docs/agent/backlog-workflow.md')).toBe(false);
    expect(isDaemonSoakScopePath('scripts/backlog.mjs')).toBe(false);
    // scripts/review-set-label.mjs is anchored with a trailing $ — a same-prefix sibling must not match.
    expect(isDaemonSoakScopePath('scripts/review-set-label-extra.mjs')).toBe(false);
    // scripts/operations/*dispatch*$ requires the dispatch token AND no further path segment.
    expect(isDaemonSoakScopePath('scripts/operations/dispatch/nested.mjs')).toBe(false);
  });

  it('touchesDaemonSoakScope is true if ANY path in the list matches', () => {
    expect(touchesDaemonSoakScope(['README.md', 'scripts/lib/daemon-rebuild.mjs'])).toBe(true);
    expect(touchesDaemonSoakScope(['README.md', 'package.json'])).toBe(false);
    expect(touchesDaemonSoakScope([])).toBe(false);
    expect(touchesDaemonSoakScope(undefined)).toBe(false);
  });

  it('is byte-identical to the pattern embedded in ci.yml\'s "Does this PR touch daemon code?" step', () => {
    const ciYml = readFileSync(CI_YML, 'utf8');
    const m = /grep -E '(\^\(skills-src\/conveyor.*?\))'/.exec(ciYml);
    expect(m, 'expected to find the daemon-soak scope grep -E pattern in ci.yml — has that step moved or been reworded?').toBeTruthy();
    expect(m[1]).toBe(DAEMON_SOAK_SCOPE_SOURCE);
  });

  it('DAEMON_SOAK_SCOPE_PATTERN is constructed from DAEMON_SOAK_SCOPE_SOURCE', () => {
    // `.source` escapes `/` to `\/` (the spec's EscapeRegExpPattern, so the source could round-trip inside a
    // `/…/` literal) — compare against a freshly-built RegExp's `.source`, not the raw string, to avoid a false
    // mismatch on that escaping alone.
    expect(DAEMON_SOAK_SCOPE_PATTERN.source).toBe(new RegExp(DAEMON_SOAK_SCOPE_SOURCE).source);
  });
});

// Execute the actual workflow shell with stubbed git output: the PR adds a card while main
// advances daemon code, and checkout's synthetic merge is distinct from the event's PR head.
const scopeJob = yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'];
const scopeStep = scopeJob.steps.find((step) => step.id === 'scope');
const baseSha = 'a'.repeat(40);
const headSha = 'b'.repeat(40);
const mqBaseSha = 'c'.repeat(40);
const mqHeadSha = 'd'.repeat(40);
const ALL_SHARDS = 'run=true\nshards=[1,2,3,4,5,6,7,8]';
const BASELINE_ONLY = 'run=false\nshards=[1]';

it('real commit workflow keeps shard 1 with an unrelated base blob larger than the archive output bound', () => {
  const root = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'scope-large-base-'));
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: root, TMPDIR: root,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  };
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024 }).trim();
  try {
    write('package.json', '{"type":"module"}');
    write('vitest.soak.config.ts', 'export default {};');
    write('scripts/conveyor/soak/red-green.mjs', "export const RUNTIME_PATHS = Object.freeze(['runtime/neutral.json']);");
    write('docs/large-unrelated.md', Buffer.alloc(129 * 1024 * 1024, 120));
    git(['init', '-q']); git(['add', '-A']); git(['commit', '-qm', 'large base']);
    const base = git(['rev-parse', 'HEAD']);
    write('docs/change.md', 'documentation only');
    git(['add', '-A']); git(['commit', '-qm', 'documentation']);
    const head = git(['rev-parse', 'HEAD']);
    // The workflow and CLI are the code under test; all state and Git objects are fixtures.
    write('scripts/conveyor/soak/soak-scope.mjs', readFileSync(join(HERE, '../../conveyor/soak/soak-scope.mjs')));
    const output = join(root, 'output');
    const shell = scopeStep.run.replace(/\$\{\{\s*github.event_name\s*\}\}/g, 'merge_group');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', shell], {
      cwd: root, env: { ...env, BASE_SHA: '', HEAD_SHA: '', MQ_BASE_SHA: base, MQ_HEAD_SHA: head, GITHUB_OUTPUT: output },
      encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(output, 'utf8').trim(), result.stderr).toBe(BASELINE_ONLY);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 40_000);

function diffArgs(event) {
  const range = event === 'merge_group' ? `${mqBaseSha}...${mqHeadSha}` : `${baseSha}...${headSha}`;
  return ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', range, '--'];
}

function runScope({ event = 'pull_request', files = 'backlog/new-card.md', endpointFiles = 'scripts/conveyor/main-only.mjs', renamed = false, gitFails = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'we-daemon-scope-'));
  const output = join(root, 'output');
  const gitCalls = join(root, 'git-calls');
  const values = {
    'github.event_name': event,
    'github.event.pull_request.base.sha': event === 'pull_request' ? baseSha : '',
    'github.event.pull_request.head.sha': event === 'pull_request' ? headSha : '',
    'github.event.merge_group.base_sha': event === 'merge_group' ? mqBaseSha : '',
    'github.event.merge_group.head_sha': event === 'merge_group' ? mqHeadSha : '',
  };
  const substitute = (value) => String(value).replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`unmodelled workflow expression: ${key}`);
    return values[key];
  });
  const script = `
    # This fixture injects the contribution diff; base-tree reconstruction is covered with real
    # commits in soak-scope.test.mjs. The child here exercises the current-tree closure only.
    node() { command node "$1"; }
    git() {
      printf '%s\\n' "$@" >> "$SCOPE_GIT_CALLS"
      if [ "$SCOPE_GIT_FAILS" = true ]; then return 128; fi
      case " $* " in
        *" $SCOPE_RANGE "*)
          case " $* " in
            *" --no-renames "*) printf '%s\\n' "$SCOPE_FILES" ;;
            *) printf '%s\\n' "$SCOPE_RENAME_FILES" ;;
          esac ;;
        *) printf '%s\\n' "$SCOPE_ENDPOINT_FILES" ;;
      esac
    }
    ${substitute(scopeStep.run)}
  `;
  try {
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: join(HERE, '..', '..', '..'),
      encoding: 'utf8',
      timeout: 25_000,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        ...Object.fromEntries(Object.entries(scopeStep.env ?? {}).map(([key, value]) => [key, substitute(value)])),
        GITHUB_OUTPUT: output,
        SCOPE_GIT_CALLS: gitCalls,
        SCOPE_RANGE: diffArgs(event)[5],
        SCOPE_FILES: files,
        SCOPE_RENAME_FILES: renamed ? 'backlog/moved-code.md' : files,
        SCOPE_ENDPOINT_FILES: endpointFiles,
        SCOPE_GIT_FAILS: String(gitFails),
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    // These events must bypass Git entirely, even when resolving a diff would fail.
    if (event === 'push' || event === 'workflow_dispatch') {
      expect(() => readFileSync(gitCalls)).toThrow(/ENOENT/);
    } else {
      expect(readFileSync(gitCalls, 'utf8')).toBe(`${diffArgs(event).join('\n')}\n`);
    }
    return { ...result, output: readFileSync(output, 'utf8').trim() };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe.each(['pull_request', 'merge_group'])('daemon-soak scope workflow uses the %s contribution', (event) => {
  it('skips a card-only PR despite daemon changes on its divergent base', () => {
    const result = runScope({ event });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe(BASELINE_ONLY);
  });

  it('runs for daemon edits at the PR head even if the synthetic merge has no endpoint change', () => {
    const result = runScope({ event, files: 'scripts/conveyor/pr-edit.mjs', endpointFiles: '' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe(ALL_SHARDS);
  });

  it('runs when daemon code is moved outside daemon scope', () => {
    const result = runScope({ event, files: 'scripts/conveyor/moved.mjs\nbacklog/moved-code.md', endpointFiles: '', renamed: true });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe(ALL_SHARDS);
  });

  it('requires all eight shards when the contribution diff cannot be resolved', () => {
    const result = runScope({ event, gitFails: true });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe(ALL_SHARDS);
  });
});

describe('daemon-soak scope workflow outside scoped events', () => {
  it.each(['push', 'workflow_dispatch'])('always runs on %s without resolving a diff', (event) => {
    const result = runScope({ event, gitFails: true });
    expect(result.status, result.stderr).toBe(0);
    expect(result.output).toBe(ALL_SHARDS);
  });
});
