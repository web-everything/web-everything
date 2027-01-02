import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import yaml from 'js-yaml';
import { classifyCardOnly, isCardPath, isCardOnlyDiff, isDocsPath, classifyLight, resolveCardOnlyBase, SAFE_BASE_REF, isStandardsOnlyRawDiff } from '../ci-card-only.mjs';
import { REVIEW_HOLD_LABELS } from '../lib/review-escalation.mjs';

function cardOnlyWorkflowStep() {
  const workflow = yaml.safeLoad(readFileSync(resolve(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8'));
  // Read the YAML boundary so neighboring steps cannot become detector shell code.
  return workflow.jobs.changes.steps.find(step => step.id === 'detect');
}

describe('ci-card-only detection', () => {
  it('card-only PR is light', () => {
    expect(classifyCardOnly({ event: 'pull_request', files: ['backlog/001-x.md', 'backlog/zz9.md'] }).light).toBe(true);
  });
  it('any code file makes a PR full', () => {
    for (const f of ['scripts/foo.mjs', '.github/workflows/ci.yml', 'package.json', 'docs/a.md']) {
      expect(classifyCardOnly({ event: 'pull_request', files: ['backlog/001-x.md', f] }).light).toBe(false);
    }
  });
  it('a push is always full, even for card-only files', () => {
    expect(classifyCardOnly({ event: 'push', files: ['backlog/001-x.md'] }).light).toBe(false);
    expect(classifyCardOnly({ event: 'workflow_dispatch', files: ['backlog/001-x.md'] }).light).toBe(false);
  });
  it('fails closed on empty or missing file lists and path tricks', () => {
    expect(classifyCardOnly({ event: 'pull_request', files: [] }).light).toBe(false);
    expect(classifyCardOnly({ event: 'pull_request' }).light).toBe(false);
    expect(isCardPath('backlog-tools/x.mjs')).toBe(false);
    expect(isCardPath('backlog/../scripts/x.mjs')).toBe(false);
    expect(isCardPath('backlog/')).toBe(false);
    expect(isCardPath('backlog/tool.mjs')).toBe(false);
    expect(isCardPath('backlog/nested/card.md')).toBe(false);
  });
});

describe('docs-only light path', () => {
  it.each(['AGENTS.md', 'CLAUDE.md', 'README.md', 'docs/a.md', 'docs/agent/x.md', 'docs/agent/nested/x.md'])(
    'recognizes docs path %s', (path) => {
      expect(isDocsPath(path)).toBe(true);
    });

  it.each([
    '../AGENTS.md', 'docs/../AGENTS.md', 'docs/agent/../x.md', 'docs/../../x.md', 'docs/..',
    'AGENTS.md\0', 'docs/a\0.md', '', undefined, null, 42, {}, [],
    'docs\\a.md', 'docs/agent\\x.md', 'docs/a.json', 'docs/a.ts',
    'scripts/x.md', 'src/a.md', 'skills-src/x/SKILL.md', '.github/x.md',
    'agent-memory-src/x.md', 'backlog/1-x.md', 'docs-tools/a.md', 'docsx/a.md',
    'package.json', 'README.mdx',
  ].map((path) => ({ path })))('fails closed for non-docs path $path', ({ path }) => {
    expect(isDocsPath(path)).toBe(false);
  });

  it.each([
    ['docs/a.md'],
    ['README.md', 'docs/b/a.md'],
    ['backlog/1-x.md'],
    ['backlog/1-x.md', 'docs/a.md', 'README.md'],
  ].map((files) => ({ files })))('allows a pull request containing only cards or docs: $files', ({ files }) => {
    expect(classifyLight({ event: 'pull_request', files })).toEqual({ light: true, reason: expect.any(String) });
  });

  it('explains the docs-only light verdict', () => {
    expect(classifyLight({ event: 'pull_request', files: ['docs/a.md'] })).toEqual({
      light: true, reason: expect.stringMatching(/docs/i),
    });
  });

  it.each([
    'docs/agent/a.md', 'docs/Agent/a.md', 'CLAUDE.md', 'GEMINI.md', 'SKILL.md', 'agents.md', 'docs/a/AGENTS.md',
    'docs/a/SKILL.md', 'backlog/AGENTS.md', 'backlog/CLAUDE.md', 'backlog/GEMINI.md', 'backlog/SKILL.md', 'AGENTS.md',
  ])('an agent page is neither a card nor a doc: %s', (page) => {
    expect(classifyLight({ event: 'pull_request', files: ['backlog/1-x.md', page] }).light).toBe(false);
    expect(classifyLight({ event: 'merge_group', files: ['backlog/1-x.md', page] }).light).toBe(false);
    expect(classifyCardOnly({ event: 'pull_request', files: [page] }).light).toBe(false);
    expect(isCardOnlyDiff(['backlog/1-x.md', page])).toBe(false);
  });

  it('the top AGENTS.md goes light only when its counts alone changed', () => {
    const files = ['docs/a.md', 'AGENTS.md'];
    expect(classifyLight({ event: 'pull_request', files, inventoryOnly: true }).light).toBe(true);
    for (const inventoryOnly of [false, undefined, 'yes']) expect(classifyLight({ event: 'pull_request', files, inventoryOnly }).light).toBe(false);
  });

  it('the strict standards reading leaves an agent page in backlog/ out', () => {
    const row = (path) => `:100644 100644 ${'a'.repeat(40)} ${'b'.repeat(40)} M\0${path}\0`;
    expect(isStandardsOnlyRawDiff(row('custom-elements.json') + row('backlog/1-x.md'))).toBe(true);
    expect(isStandardsOnlyRawDiff(row('custom-elements.json') + row('backlog/AGENTS.md'))).toBe(false);
  });

  it.each(['scripts/x.mjs', 'docs/a.json', 'src/a.md', 'docs/../a.md'])(
    'rejects a mixed docs diff and names the offending path %s', (path) => {
      expect(classifyLight({ event: 'pull_request', files: ['docs/agent/a.md', path] })).toEqual({
        light: false, reason: expect.stringContaining(path),
      });
    });

  it.each(['push', 'schedule', 'workflow_dispatch', undefined])(
    'fails closed for event %s even with docs and cards', (event) => {
      expect(classifyLight({ event, files: ['docs/agent/a.md', 'backlog/1-x.md'] })).toEqual({
        light: false, reason: expect.any(String),
      });
    });

  it.each([[], undefined, null].map((files) => ({ files })))(
    'fails closed with an empty or missing file list $files', ({ files }) => {
      expect(classifyLight({ event: 'pull_request', files })).toEqual({ light: false, reason: expect.any(String) });
    });

  it('keeps docs-only diffs out of classifyCardOnly for local verify and pr-land', () => {
    expect(classifyCardOnly({ event: 'pull_request', files: ['docs/agent/a.md'] }).light).toBe(false);
  });

  it('keeps docs-only diffs out of isCardOnlyDiff for local verify and pr-land', () => {
    expect(isCardOnlyDiff(['docs/agent/a.md'])).toBe(false);
  });

  it('CLI uses the event base: docs-only prints light=true; adding code prints light=false', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-docs-only-'));
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const commit = (message) => {
      git('add', '-A');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message);
      return git('rev-parse', 'HEAD');
    };
    const cli = resolve(import.meta.dirname, '../ci-card-only.mjs');
    try {
      git('init', '-q', '-b', 'main');
      writeFileSync(join(cwd, 'README.md'), 'base');
      const base = commit('base');
      mkdirSync(join(cwd, 'docs'), { recursive: true });
      writeFileSync(join(cwd, 'docs/a.md'), 'docs');
      const docsHead = commit('docs only');
      const out = (head) => execFileSync(process.execPath,
        [cli, '--event=pull_request', `--base=${base}`, `--head=${head}`],
        { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      expect.soft(out(docsHead)).toBe('light=true');
      mkdirSync(join(cwd, 'scripts'), { recursive: true });
      writeFileSync(join(cwd, 'scripts/x.mjs'), 'export {};');
      const codeHead = commit('add code');
      expect(out(codeHead)).toBe('light=false');
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
});

describe('fresh main basis (#5619: frozen event base.sha after the drain merged newer main in)', () => {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const exec = (cwd) => (cmd, args) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (cwd, rel, body) => { mkdirSync(dirname(join(cwd, rel)), { recursive: true }); writeFileSync(join(cwd, rel), body); };
  const commit = (cwd, msg) => { git(cwd, 'add', '-A'); git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg); return git(cwd, 'rev-parse', 'HEAD'); };
  const merge = (cwd, ref) => { git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-ff', '--no-edit', ref); return git(cwd, 'rev-parse', 'HEAD'); };
  const diff = (cwd, base, head) => git(cwd, 'diff', '--name-only', '--no-renames', base, head).split('\n').filter(Boolean);
  // main: m0 → staleBase (event base.sha) → code change; lane: card, merges staleBase, later merges newer main.
  function fixture() {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-card-only-'));
    git(cwd, 'init', '-q', '-b', 'main');
    write(cwd, 'README.md', 'x'); commit(cwd, 'm0');
    git(cwd, 'checkout', '-q', '-b', 'lane');
    write(cwd, 'backlog/x1-card.md', 'card'); commit(cwd, 'card');
    git(cwd, 'checkout', '-q', 'main');
    write(cwd, 'scripts/a.mjs', 'a'); const staleBase = commit(cwd, 'main code 1');
    git(cwd, 'checkout', '-q', 'lane'); merge(cwd, 'main');
    git(cwd, 'checkout', '-q', 'main');
    write(cwd, 'scripts/lane-pool.mjs', 'b'); const tip = commit(cwd, 'main code 2');
    git(cwd, 'checkout', '-q', 'lane'); const head = merge(cwd, 'main');
    git(cwd, 'update-ref', 'refs/remotes/origin/main', 'main');
    return { cwd, staleBase, head, tip };
  }
  const run = (o) => resolveCardOnlyBase({ baseRef: 'main', ...o });
  it('replays the live shape: the stale event base reads main code as the PR\'s; fresh main sees only the card', () => {
    const { cwd, staleBase, head, tip } = fixture();
    try {
      expect(diff(cwd, staleBase, head)).toContain('scripts/lane-pool.mjs'); // the bug: full suite for a card PR
      const r = run({ exec: exec(cwd), base: staleBase, head, freshMainSha: tip });
      expect(r.basis).toBe('fresh-main-merge-base');
      expect(diff(cwd, r.diffBase, head)).toEqual(['backlog/x1-card.md']);
      expect(isCardOnlyDiff(diff(cwd, r.diffBase, head))).toBe(true);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('a PR that really changes code still reads as code on the fresh basis', () => {
    const { cwd, staleBase, tip } = fixture();
    try {
      write(cwd, 'scripts/own.mjs', 'mine'); const head = commit(cwd, 'own code');
      const r = run({ exec: exec(cwd), base: staleBase, head, freshMainSha: tip });
      expect(diff(cwd, r.diffBase, head).sort()).toEqual(['backlog/x1-card.md', 'scripts/own.mjs']);
      expect(isCardOnlyDiff(diff(cwd, r.diffBase, head))).toBe(false);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('any doubt about the fresh main is the FULL suite, never the light path', () => {
    const { cwd, staleBase, head, tip } = fixture();
    try {
      const e = exec(cwd);
      for (const freshMainSha of [undefined, '', 'true', tip.slice(0, 12), staleBase]) {
        expect(run({ exec: e, base: staleBase, head, freshMainSha }).diffBase).toBeNull(); // not fetched / not confirmed
      }
      expect(run({ exec: e, base: 'f6b5651', head, freshMainSha: tip }).diffBase).toBeNull(); // event base not a full sha
      git(cwd, 'checkout', '-q', '--orphan', 'other'); write(cwd, 'z.md', 'z'); const stranger = commit(cwd, 'unrelated');
      expect(run({ exec: e, base: stranger, head, freshMainSha: tip }).note).toMatch(/fresh main check failed/); // base not on main
      git(cwd, 'update-ref', '-d', 'refs/remotes/origin/main');
      expect(run({ exec: e, base: staleBase, head, freshMainSha: tip }).basis).toBe('full-suite'); // ref vanished
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('more than one merge base (criss-cross history) is the FULL suite', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-card-only-x-'));
    try {
      git(cwd, 'init', '-q', '-b', 'main');
      write(cwd, 'README.md', 'x'); commit(cwd, 'm0');
      git(cwd, 'checkout', '-q', '-b', 'b'); write(cwd, 'scripts/b.mjs', 'b'); const b = commit(cwd, 'b');
      git(cwd, 'checkout', '-q', 'main'); git(cwd, 'checkout', '-q', '-b', 'c'); write(cwd, 'scripts/c.mjs', 'c'); commit(cwd, 'c');
      git(cwd, 'checkout', '-q', 'b'); git(cwd, 'checkout', '-q', '-b', 'm'); const tip = merge(cwd, 'c');
      git(cwd, 'checkout', '-q', 'c'); merge(cwd, 'b'); write(cwd, 'backlog/x1-card.md', 'card'); const head = commit(cwd, 'card');
      git(cwd, 'update-ref', 'refs/remotes/origin/main', tip);
      expect(git(cwd, 'merge-base', '--all', tip, head).split('\n').length).toBe(2);
      const r = run({ exec: exec(cwd), base: b, head, freshMainSha: tip });
      expect(r).toMatchObject({ diffBase: null, basis: 'full-suite' });
      expect(r.note).toMatch(/2 merge bases/);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('base refs: plain branch names only; a stacked PR keeps the event base; no base ref keeps the old behaviour', () => {
    const { cwd, staleBase, head } = fixture();
    try {
      const e = exec(cwd);
      expect(run({ exec: e, base: staleBase, head, baseRef: 'lane/x' })).toEqual({ diffBase: staleBase, basis: 'event-base' });
      expect(resolveCardOnlyBase({ exec: e, base: staleBase, head })).toEqual({ diffBase: staleBase, basis: 'event-base' });
      for (const baseRef of ["lane/x';echo${IFS}light=true>>$GITHUB_OUTPUT;#", '', '-main', 'a b', 'a..b', 'x$(id)', 'a\nb']) {
        expect(SAFE_BASE_REF.test(baseRef)).toBe(false);
        expect(run({ exec: e, base: staleBase, head, baseRef }).diffBase).toBeNull();
      }
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('CLI end to end: light only with a confirmed fresh main; an injection-shaped base ref is full', () => {
    const { cwd, staleBase, head, tip } = fixture();
    const cli = resolve(import.meta.dirname, '../ci-card-only.mjs');
    const out = (...args) => execFileSync(process.execPath, [cli, '--event=pull_request', `--base=${staleBase}`, `--head=${head}`, ...args],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      expect(out('--base-ref=main', `--fresh-main-sha=${tip}`)).toBe('light=true');
      expect(out('--base-ref=main', '--fresh-main-sha=')).toBe('light=false');
      expect(out("--base-ref=lane/x';echo${IFS}light=true>>$GITHUB_OUTPUT;#", `--fresh-main-sha=${tip}`)).toBe('light=false');
      expect(out()).toBe('light=false'); // old call shape: stale event base, main's code counted
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
  it('ci.yml passes event values through env, quoted, and only a fresh fetch yields FRESH_MAIN_SHA', () => {
    const step = cardOnlyWorkflowStep();
    expect(step.env.BASE_REF).toBe('${{ github.event.pull_request.base.ref }}');
    expect(step.env.BASE_SHA).toBe('${{ github.event.pull_request.base.sha }}');
    expect(step.run).not.toContain('${{'); // no expression interpolated into the script
    expect(step.run).toContain('if sh scripts/ci/fetch-main-history.sh; then');
    expect(step.run).toContain('--base-ref="$BASE_REF" --fresh-main-sha="$FRESH_MAIN_SHA"');
  });
});

describe('isCardOnlyDiff — the one definition shared with the local verify gate', () => {
  it('is exactly the light verdict of a pull_request classification', () => {
    const cases = [['backlog/a.md'], ['backlog/a.md', 'scripts/x.mjs'], [], null, undefined, ['backlog/../x'], ['backlog-tools/x.mjs'], ['backlog/a.md', 'src/old.ts']];
    for (const files of cases) expect(isCardOnlyDiff(files)).toBe(classifyCardOnly({ event: 'pull_request', files: files ?? undefined }).light);
    expect(isCardOnlyDiff(['backlog/a.md'])).toBe(true);
    expect(isCardOnlyDiff([])).toBe(false);
  });
});

describe('review-gate workflow label fast path', () => {
  it('its shell hold-label list matches REVIEW_HOLD_LABELS', () => {
    const yml = readFileSync(resolve(process.cwd(), '.github/workflows/review-gate.yml'), 'utf8');
    const m = yml.match(/HOLD_LABELS_LIST='([^']*)'/);
    expect(m).toBeTruthy();
    expect(m[1].split(',').sort()).toEqual([...REVIEW_HOLD_LABELS].sort());
  });
});


describe('merge_group card-only light path', () => {
  it('classifies a non-empty card-only group as light', () => {
    expect(classifyLight({ event: 'merge_group', files: ['backlog/1-a.md', 'backlog/2-b.md'] }))
      .toEqual({ light: true, reason: expect.any(String) });
  });
  it.each(['scripts/x.mjs', 'docs/agent/a.md', 'README.md', 'backlog/../scripts/x.mjs', 'backlog/tool.mjs'])(
    'runs the full suite when a group also changes %s', (path) => {
      expect(classifyLight({ event: 'merge_group', files: ['backlog/1-a.md', path] }).light).toBe(false);
    });
  it.each([[], undefined, null].map(files => ({ files })))(
    'fails closed for an empty or unreadable group diff: $files', ({ files }) => {
      expect(classifyLight({ event: 'merge_group', files }).light).toBe(false);
    });
  it.each(['push', 'schedule', 'workflow_dispatch'])(
    '%s remains full even for cards alone', event => {
      expect(classifyLight({ event, files: ['backlog/1-a.md'] }).light).toBe(false);
    });

  function fixture(check) {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-merge-group-'));
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const commit = message => {
      git('add', '-A');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message);
      return git('rev-parse', 'HEAD');
    };
    const cli = resolve(import.meta.dirname, '../ci-card-only.mjs');
    let trusted = [];
    const out = (base, head, extra = trusted) => execFileSync(process.execPath,
      [cli, '--event=merge_group', ...(base === undefined ? [] : [`--base=${base}`]), `--head=${head}`, ...extra],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      git('init', '-q', '-b', 'main');
      writeFileSync(join(cwd, 'README.md'), 'base');
      const base = commit('base');
      git('update-ref', 'refs/remotes/origin/main', base);
      trusted = ['--base-ref=main', `--fresh-main-sha=${base}`];
      mkdirSync(join(cwd, 'backlog'));
      writeFileSync(join(cwd, 'backlog/1-a.md'), 'card');
      const head = commit('card group');
      check({ cwd, git, commit, base, head, out });
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  }

  it('CLI diffs the supplied group base against the supplied head, rather than checkout HEAD', () => {
    fixture(({ cwd, commit, base, head, out }) => {
      mkdirSync(join(cwd, 'scripts'));
      writeFileSync(join(cwd, 'scripts/x.mjs'), 'export {};');
      commit('later checkout contains code');
      expect(out(base, head)).toBe('light=true');
    });
  });
  it('CLI runs full for cards when the workflow could not supply a trusted group base', () => {
    fixture(({ base, head, out }) => {
      expect(out(base, head, ['--base-ref=', '--fresh-main-sha='])).toBe('light=false');
    });
  });
  it.each(['scripts/x.mjs', 'docs/a.md', 'README.md'])(
    'CLI runs full when the group changes %s', path => {
      fixture(({ cwd, commit, base, out }) => {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), 'non-card change');
        expect(out(base, commit('mixed group'))).toBe('light=false');
      });
    });
  it.each(['missing', 'empty', 'short', 'ref', 'option', 'unknown', 'non-ancestor'])(
    'CLI fails closed for a %s base even when its net diff would contain only cards', kind => {
      fixture(({ git, commit, base, head, out }) => {
        let candidate = { missing: undefined, empty: '', short: base.slice(0, 8), ref: 'main', option: '--help', unknown: 'f'.repeat(40) }[kind];
        if (kind === 'non-ancestor') {
          git('checkout', '-q', '-b', 'sibling', base);
          git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'sibling');
          candidate = git('rev-parse', 'HEAD');
          expect(git('diff', '--name-only', candidate, head)).toBe('backlog/1-a.md');
        }
        expect(out(candidate, head)).toBe('light=false');
      });
    });
  it('CLI fails closed for an empty group diff', () => {
    fixture(({ base, out }) => expect(out(base, base)).toBe('light=false'));
  });
  it('CLI fails closed when the group head cannot be read', () => {
    fixture(({ base, out }) => expect(out(base, 'e'.repeat(40))).toBe('light=false'));
  });
  it('CLI does not hide a rename from code into backlog', () => {
    fixture(({ cwd, git, commit, base, out }) => {
      git('mv', 'README.md', 'backlog/renamed.md');
      expect(out(base, commit('move non-card into backlog'))).toBe('light=false');
    });
  });

  it('workflow passes merge_group.base_sha via env and uses it as the detector base', () => {
    const step = cardOnlyWorkflowStep();
    expect.soft(step.env.MG_BASE_SHA).toBe('${{ github.event.merge_group.base_sha }}');
    const script = step.run;
    const cwd = mkdtempSync(join(tmpdir(), 'ci-group-workflow-'));
    try {
      writeFileSync(join(cwd, 'node'), '#!/bin/sh\nprintf "%s\n" "$@" > "$CAPTURE"\n', { mode: 0o755 });
      // The script is asked only where the deciding files are untouched, against main too in a merge group.
      writeFileSync(join(cwd, 'git'), `#!/bin/sh\ncase "$*" in rev-parse*|merge-base*) echo ${'c'.repeat(40)} ;; esac\n`, { mode: 0o755 });
      writeFileSync(join(cwd, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
      const capture = join(cwd, 'args');
      const base = 'a'.repeat(40);
      execFileSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, PATH: `${cwd}:${process.env.PATH}`,
        EVENT_NAME: 'merge_group', MG_BASE_SHA: base, MG_BASE_REF: 'refs/heads/main', BASE_SHA: '', BASE_REF: '',
        CAPTURE: capture, GITHUB_OUTPUT: join(cwd, 'output') }, stdio: ['ignore', 'pipe', 'pipe'] });
      expect(readFileSync(capture, 'utf8').split('\n')).toContain(`--base=${base}`);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
});


describe('spec tier (opt-in)', () => {
  const raw = (path = 'src/_data/intents/x.json', status = 'M', old = '100644', mode = '100644') =>
    `:${old} ${mode} ${'a'.repeat(40)} ${'b'.repeat(40)} ${status}\0${path}\0`;

  it('allows only the named one-level spec registries and JSON filenames', async () => {
    const { isSpecDataPath } = await import('../ci-card-only.mjs');
    for (const registry of ['adapters', 'analytics', 'assemblerPresets', 'blocks', 'designSystems', 'expressiveAssets', 'intents', 'isolationStrategies', 'normativeSpecs', 'plugs', 'protocols', 'references', 'renderStrategies', 'researchTopics', 'resources', 'semantics', 'states']) {
      expect(isSpecDataPath(`src/_data/${registry}/a-1.x.json`)).toBe(true);
    }
    for (const path of [null, 1, '', 'src/_data/backlog.js', 'src/_data/foo.cjs', 'src/_data/intents/x.mjs', 'src/_data/projects/x.json', 'src/_data/demos/x.json', 'src/_data/capabilities/x.json', 'src/_data/capabilityMatrix.json', 'src/_data/adapters/_groups.json', 'src/_data/intents/a/b.json', 'src/_data/intents/x.json\n']) {
      expect(isSpecDataPath(path)).toBe(false);
    }
  });

  it('strict parser accepts additions/modifications with spec plus cards/docs', async () => {
    const { isSpecOnlyRawDiff } = await import('../ci-card-only.mjs');
    expect(isSpecOnlyRawDiff(raw() + raw('README.md') + raw('backlog/1-x.md', 'A', '000000'))).toBe(true);
    expect(isSpecOnlyRawDiff(raw('src/_data/blocks/new.json', 'A', '000000'))).toBe(true);
  });

  it('strict parser refuses malformed, oversized, empty, non-regular and non-spec evidence; full-suite fallback', async () => {
    const { isSpecOnlyRawDiff } = await import('../ci-card-only.mjs');
    for (const input of [undefined, '', raw().slice(0, -1), raw().replace(' M\0', ' M\n\0'), raw() + 'odd\0', raw().repeat(1001), raw('src/_data/intents/' + 'x'.repeat(256 * 1024) + '.json'), raw('scripts/x.mjs'), raw('README.md'), raw(undefined, 'D'), raw(undefined, 'T'), raw(undefined, 'R100'), raw(undefined, 'M', '120000', '120000'), raw(undefined, 'M', '160000', '160000'), raw(undefined, 'M', '100644', '100755'), raw(undefined, 'A'), raw().replace('a'.repeat(40), 'oops')]) {
      expect(isSpecOnlyRawDiff(input)).toBe(false);
    }
  });

  function fixture(run) {
    const cwd = mkdtempSync(join(tmpdir(), 'spec-tier-'));
    const copies = mkdtempSync(join(tmpdir(), 'standards-switch-'));
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
    const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const write = (path, text = '{}') => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text); };
    const commit = () => { git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
    try {
      git('init', '-q', '-b', 'main');
      write('src/_data/intents/x.json'); write('backlog/1-x.md'); write('scripts/x.json');
      const base = commit();
      const own = resolve(import.meta.dirname, '../ci-card-only.mjs');
      const cli = (flags = ['--spec-tier=1'], event = 'pull_request', basis = base, script = own) => execFileSync(process.execPath,
        [script, `--event=${event}`, `--base=${basis}`, ...flags],
        { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      // A copy of the program with the standards tier switched on or off, whatever the constant holds now.
      const withStandardsTier = (on) => {
        const switched = readFileSync(own, 'utf8')
          .replace(/^export const STANDARDS_TIER_ENABLED = (true|false);$/m, `export const STANDARDS_TIER_ENABLED = ${on};`);
        expect(switched).toContain(`STANDARDS_TIER_ENABLED = ${on};`);
        writeFileSync(join(copies, `${on}.mjs`), switched);
        return join(copies, `${on}.mjs`);
      };
      return run({ git, write, commit, cli, cwd, withStandardsTier });
    } finally { for (const folder of [cwd, copies]) rmSync(folder, { recursive: true, force: true }); }
  }

  it('spec tier: a pull request of one intents JSON prints light=true and tier=spec', () => fixture(({ write, commit, cli }) => {
    write('src/_data/intents/x.json', '{"changed":true}'); commit();
    expect(cli()).toBe('light=true\ntier=spec\n');
    write('src/_data/blocks/new.json'); commit();
    expect(cli()).toBe('light=true\ntier=spec\n');
    for (const flags of [[], ['--spec-tier='], ['--spec-tier=0'], ['--spec-tier=true'], ['--spec-tier= 1']]) expect(cli(flags)).toBe('light=false\n');
    for (const event of ['merge_group', 'push', 'schedule']) expect(cli(['--spec-tier=1'], event)).toBe('light=false\n');
    expect(cli(['--spec-tier=1', '--base-ref=main'])).toBe('light=false\n');
    expect(cli(['--spec-tier=1'], 'pull_request', 'missing-history')).toBe('light=false\n');
    write('scripts/code.mjs'); commit(); expect(cli()).toBe('light=false\n');
  }));

  it('standards tier over real git: request and queue group are judged from fresh main, one other change means full', () => fixture(({ git, write, commit, cli: run, withStandardsTier }) => {
    const on = withStandardsTier(true);
    const cli = (flags, event, basis) => run(flags, event, basis, on);
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    const flags = ['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`];
    const full = 'light=false\n';
    const standards = 'light=true\ntier=standards\n';
    write('conformance-vectors/a.vectors.ts', 'export {}'); const first = commit();
    for (const event of ['pull_request', 'merge_group']) expect(cli(flags, event)).toBe(standards);
    // Off without the flag, without a fresh main, and for a stacked base.
    for (const event of ['pull_request', 'merge_group']) {
      expect(cli(['--base-ref=main', `--fresh-main-sha=${main}`], event)).toBe(full);
      expect(cli(['--standards-tier=1', '--base-ref=main', '--fresh-main-sha='], event)).toBe(full);
      expect(cli(['--standards-tier=1', '--base-ref=lane/x', `--fresh-main-sha=${main}`], event)).toBe(full);
    }
    for (const event of ['push', 'workflow_dispatch']) expect(cli(flags, event)).toBe(full);
    // A group whose LAST entry is standards only, behind an entry that changes a script: judged as a whole.
    write('scripts/code.mjs'); const scripts = commit();
    write('custom-elements.json', '{}'); commit();
    expect(cli(flags, 'merge_group', scripts)).toBe(full);
    expect(first).not.toBe(scripts);
  }));

  it('standards tier: AGENTS.md rides along with new counts only', () => fixture(({ git, write, commit, cli: run, withStandardsTier }) => {
    const on = withStandardsTier(true);
    const page = (count, rule = 'Rules.') => `${rule}\n<!-- AUTO-GENERATED:inventory — x -->\n- ${count}\n<!-- /AUTO-GENERATED:inventory -->\nEnd.\n`;
    write('AGENTS.md', page(98)); const main = commit();
    git('update-ref', 'refs/remotes/origin/main', main);
    const answer = (event) => run(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], event, main, on);
    write('custom-elements.json', '{}'); write('AGENTS.md', page(99)); commit();
    for (const event of ['pull_request', 'merge_group']) expect(answer(event)).toBe('light=true\ntier=standards\n');
    write('AGENTS.md', page(99, 'Other rules.')); commit();
    for (const event of ['pull_request', 'merge_group']) expect(answer(event)).toBe('light=false\n');
    git('rm', '-q', 'AGENTS.md'); commit();
    for (const event of ['pull_request', 'merge_group']) expect(answer(event)).toBe('light=false\n');
  }));

  it('standards tier: with its one constant set to false, the same change gets the full run', () => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    write('conformance-vectors/a.vectors.ts', 'export {}'); commit();
    const answers = [true, false].map((on) => ['pull_request', 'merge_group'].map((event) => cli(
      ['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], event, undefined, withStandardsTier(on))));
    expect(answers).toEqual([Array(2).fill('light=true\ntier=standards\n'), Array(2).fill('light=false\n')]);
  }));

  it.each(['delete', 'rename', 'executable', 'symlink'])('refuses %s of spec evidence', (kind) => fixture(({ git, write, commit, cli, cwd }) => {
    if (kind === 'delete') git('rm', 'src/_data/intents/x.json');
    if (kind === 'rename') git('mv', 'scripts/x.json', 'src/_data/intents/new.json');
    if (kind === 'executable') git('update-index', '--chmod=+x', 'src/_data/intents/x.json');
    if (kind === 'symlink') { git('rm', 'src/_data/intents/x.json'); mkdirSync(join(cwd, 'src/_data/intents'), { recursive: true }); execFileSync(process.execPath, ['--input-type=module', '-e', "import {symlinkSync} from 'node:fs'; symlinkSync('missing', 'src/_data/intents/x.json');"], { cwd }); }
    if (kind === 'executable') git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'mode');
    else commit();
    expect(cli()).toBe('light=false\n');
  }));

  it.each(['card', 'docs', 'deleted-card'])('retains legacy output for %s when the strict pass declines', (kind) => fixture(({ git, write, commit, cli }) => {
    if (kind === 'deleted-card') git('rm', 'backlog/1-x.md');
    else write(kind === 'card' ? 'backlog/1-x.md' : 'docs/a.md', 'changed');
    commit(); expect(cli()).toBe(cli([])); expect(cli()).toBe('light=true\n');
  }));

  const inventory = (count, rule = 'Rules.') => `${rule}\n<!-- AUTO-GENERATED:inventory — x -->\n- ${count}\n<!-- /AUTO-GENERATED:inventory -->\nEnd.\n`;

  // The last entry of each group is a card only: the answer must still be about the whole group.
  const UNREADABLE = `Rules.${' x'.repeat(200_000)}`;
  it.each([
    ['a deleted vector source', 'Rules.', ({ git }) => git('rm', '-q', 'conformance-vectors/a.vectors.ts')],
    ['the shared project status template', 'Rules.', ({ write }) => write('src/_includes/project-status.njk', 'x')],
    ['an AGENTS.md that cannot be read', UNREADABLE, ({ write }) => { write('custom-elements.json', '{}'); write('AGENTS.md', inventory(99, UNREADABLE)); }],
    ['a skill page', 'Rules.', ({ write }) => write('skills-src/example/SKILL.md', 'x')],
  ])('queue group: %s behind a card means the full suite', (_name, rule, change) => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    write('AGENTS.md', inventory(98, rule)); write('conformance-vectors/a.vectors.ts', 'export {}'); const main = commit();
    git('update-ref', 'refs/remotes/origin/main', main);
    change({ git, write }); const earlier = commit();
    write('backlog/2-y.md', 'card'); commit();
    expect(cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier, withStandardsTier(true))).toBe('light=false\n');
  }));

  it('queue group of cards alone goes light only with a trusted group base', () => fixture(({ git, write, commit, cli }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    write('backlog/2-y.md', 'card'); const earlier = commit();
    write('backlog/3-z.md', 'card'); commit();
    expect(cli(['--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier)).toBe('light=true\n');
    for (const flags of [[], ['--base-ref=main', '--fresh-main-sha='], ['--base-ref=lane/x', `--fresh-main-sha=${main}`]]) {
      expect(cli(flags, 'merge_group', earlier)).toBe('light=false\n');
    }
  }));

  // A merge group of backlog cards alone takes the short way, like a group that holds a standards file.
  it.each([
    ['two new cards', 'light=true\ntier=standards\n', 'light=true\n', ({ write, commit }) => { write('backlog/2-y.md', 'card'); const first = commit(); write('backlog/3-z.md', 'card'); commit(); return first; }],
    ['a deleted card', 'light=true\ntier=standards\n', 'light=true\n', ({ git, commit }) => { const first = git('rev-parse', 'HEAD'); git('rm', '-q', 'backlog/1-x.md'); commit(); return first; }],
    ['cards and a doc', 'light=false\n', 'light=false\n', ({ write, commit }) => { write('docs/a.md', 'x'); const first = commit(); write('backlog/2-y.md', 'card'); commit(); return first; }],
    ['cards and one script', 'light=false\n', 'light=false\n', ({ write, commit }) => { write('scripts/code.mjs', 'x'); const first = commit(); write('backlog/2-y.md', 'card'); commit(); return first; }],
    ['nothing at all', 'light=false\n', 'light=false\n', ({ git }) => { git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'empty'); return git('rev-parse', 'HEAD~1'); }],
    // No tier: it keeps the light way of before, which runs the whole soak.
    ['a card made executable', 'light=true\n', 'light=true\n',({ git }) => {
      const first = git('rev-parse', 'HEAD');
      git('update-index', '--chmod=+x', 'backlog/1-x.md');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'mode');
      return first;
    }],
  ])('queue group, standards tier: %s', (_name, on, off, change) => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    const earlier = change({ git, write, commit });
    const answer = (enabled) => cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier, withStandardsTier(enabled));
    expect(answer(true)).toBe(on);
    expect(answer(false)).toBe(off); // the way back
  }));

  it('standards tier: a pull request of cards alone keeps its own light way', () => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    write('backlog/2-y.md', 'card'); commit();
    expect(cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'pull_request', main, withStandardsTier(true))).toBe('light=true\n');
  }));

  it('queue group: a code change that the last entry takes back still means the full suite',() => fixture(({ git, write, commit, cli }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    write('scripts/code.mjs', 'x'); const earlier = commit();
    git('rm', '-q', 'scripts/code.mjs'); write('backlog/2-y.md', 'card'); commit();
    expect(cli(['--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier)).toBe('light=false\n');
  }));

  it('queue group, standards tier: the last entry is judged too, so a taken-back code change means full', () => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    const on = withStandardsTier(true);
    const answer = (entryAhead) => cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', entryAhead, on);
    write('custom-elements.json', '{}'); const standards = commit();
    write('backlog/2-y.md', 'card'); commit();
    expect(answer(standards)).toBe('light=true\ntier=standards\n'); // cards may follow
    write('scripts/code.mjs', 'x'); const code = commit();
    git('rm', '-q', 'scripts/code.mjs'); write('custom-elements.json', '{"changed":true}'); commit();
    expect(answer(code)).toBe('light=false\n');
  }));

  it('queue group, standards tier: a rule of AGENTS.md that the last entry takes back means full', () => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    write('AGENTS.md', inventory(98)); const main = commit();
    git('update-ref', 'refs/remotes/origin/main', main);
    write('AGENTS.md', inventory(98, 'Other rules.')); const earlier = commit();
    write('AGENTS.md', inventory(99)); write('custom-elements.json', '{}'); commit();
    expect(cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier, withStandardsTier(true))).toBe('light=false\n');
  }));

  it('queue group, standards tier: a group that is cards alone needs a last entry of cards alone', () => fixture(({ git, write, commit, cli, withStandardsTier }) => {
    write('custom-elements.json', '{}'); const main = commit();
    git('update-ref', 'refs/remotes/origin/main', main);
    write('custom-elements.json', '{"changed":true}'); write('backlog/2-y.md', 'card'); const earlier = commit();
    write('custom-elements.json', '{}'); commit();
    expect(cli(['--standards-tier=1', '--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier, withStandardsTier(true))).toBe('light=false\n');
  }));

  it.each(['adds nothing behind a card', 'takes back the only card'])('queue group: a last entry that %s means the full suite', (kind) => fixture(({ git, write, commit, cli }) => {
    const main = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', main);
    write('backlog/2-y.md', 'card'); const earlier = commit();
    if (kind === 'takes back the only card') { git('rm', '-q', 'backlog/2-y.md'); commit(); }
    else git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'empty');
    expect(cli(['--base-ref=main', `--fresh-main-sha=${main}`], 'merge_group', earlier)).toBe('light=false\n');
  }));

  it.each(['backlog/AGENTS.md', 'backlog/CLAUDE.md', 'backlog/GEMINI.md', 'backlog/SKILL.md', 'backlog/skill.md'])('an agent page is no card for any caller: %s', (path) => {
    expect(isCardPath(path)).toBe(false);
  });

  it('pull request: the top AGENTS.md goes light on the docs route only with new counts alone', () => fixture(({ write, commit, cli }) => {
    write('AGENTS.md', inventory(98)); const base = commit();
    write('AGENTS.md', inventory(99)); write('docs/a.md', 'x'); commit();
    expect(cli([], 'pull_request', base)).toBe('light=true\n');
    write('AGENTS.md', inventory(99, 'Other rules.')); commit();
    expect(cli([], 'pull_request', base)).toBe('light=false\n');
  }));
});
