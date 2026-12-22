// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// Runner guard (WE-CI-RUNNER-GUARD.S1, S2): every job of every top-level workflow runs on a literal, GitHub-hosted
// label. Every job receives a GITHUB_TOKEN or can, so what a job holds does not matter. An expression or
// self-hosted runner could hand it, and PR code, to a persistent host.
const ALLOWED = ['ubuntu-latest', 'ubuntu-24.04', 'macos-latest'];
// A presence list only; the directory scan decides what is checked.
const REQUIRED = [
  'ci.yml', 'ci-self.yml', 'ci-timings-refresh.yml', 'codex-sandbox-proof.yml', 'deploy.yml',
  'test-selection-measure.yml', 'update-visual-baselines.yml', 'apply-review-request.yml',
  'publish-contracts.yml', 'release-please.yml', 'stage-pr-view.yml',
];
const LOCAL_CI = './.github/workflows/ci.yml';

// Deliberately broad: any mention of the `secrets` context or key (`secrets.X`, `secrets['X']`, `toJSON(secrets)`).
const SECRET = /\bsecrets\b/i;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mentions = (v) => {
  if (typeof v === 'string') return SECRET.test(v);
  if (v === null || typeof v !== 'object') return false;
  return Object.entries(v).some(([k, x]) => (!Array.isArray(v) && SECRET.test(k)) || mentions(x));
};

/** Returns the violations; throws on any workflow it cannot read as jobs, so nothing passes unseen. */
function checkRunners(text, file = 'workflow') {
  const doc = yaml.load(text);
  if (!isMap(doc) || !isMap(doc.jobs)) throw new Error('unreadable workflow: no jobs mapping');
  const jobs = Object.entries(doc.jobs);
  if (!jobs.length || !jobs.every(([, job]) => isMap(job))) throw new Error('unreadable workflow: unexpected job shape');
  const violations = text.includes('RUNNER_ENVIRONMENT') ? [`${file}: names RUNNER_ENVIRONMENT`] : []; // no self-reported vouch
  // `on` only declares workflow_call secrets; every other top-level key (env, defaults) reaches every job.
  for (const [key, value] of Object.entries(doc)) {
    if (!['jobs', 'on', 'true'].includes(key) && mentions(value)) violations.push(`${file} workflow ${key}: holds a secret`);
  }
  const on = doc.on ?? doc[true];
  for (const [trigger, spec] of Object.entries(isMap(on) ? on : {})) {
    for (const [name, input] of Object.entries(spec?.inputs ?? {})) {
      if (mentions(input?.default)) violations.push(`${file} ${trigger} input ${name}: default holds a secret`);
    }
  }
  for (const [id, job] of jobs) {
    // A call has no runner of its own. Only the local ci.yml is allowed (its jobs are judged by this same scan), and
    // any `with` key, even empty, refuses it: inputs could carry a secret or a secret-derived output.
    const allowed = 'uses' in job
      ? job.uses === LOCAL_CI && !['runs-on', 'strategy', 'with'].some((key) => key in job)
      : ALLOWED.includes(job['runs-on']);
    if (allowed) continue;
    const found = 'uses' in job ? `calls ${JSON.stringify(job.uses)}` : `runs-on is ${JSON.stringify(job['runs-on']) ?? 'missing'}`;
    violations.push(`${file} job ${id}: ${found}`);
  }
  return violations;
}

/** The privileged triggers a workflow declares, in any of the three `on:` forms; throws if none can be read. */
const privileged = (text) => {
  const doc = yaml.load(text);
  const on = doc?.on ?? doc?.[true];
  const names = typeof on === 'string' ? [on] : Array.isArray(on) ? on : isMap(on) ? Object.keys(on) : [];
  if (!names.length) throw new Error('unreadable workflow: no triggers');
  return names.filter((t) => ['pull_request_target', 'workflow_run'].includes(t));
};

const WORKFLOWS = fileURLToPath(new URL('../../../.github/workflows/', import.meta.url));
// Read by path, not URL: a `#` or `?` in a file name must not point the read at another file.
const reader = (dir) => (f) => {
  if (basename(f) !== f) throw new Error(`not a workflow file name: ${f}`);
  return readFileSync(join(dir, f), 'utf8');
};
const live = reader(WORKFLOWS);
// Only top-level workflow files run; subdirectories and composite actions are not scanned.
const list = (dir) => readdirSync(dir, { withFileTypes: true })
  .filter((e) => !e.isDirectory() && /\.ya?ml$/i.test(e.name)).map((e) => e.name);
/** Every violation in a workflow directory; a missing required file or an unreadable one throws. */
const checkDir = (dir) => {
  const files = list(dir);
  const missing = REQUIRED.filter((f) => !files.includes(f));
  if (missing.length) throw new Error(`missing workflow: ${missing}`);
  return files.flatMap((f) => checkRunners(reader(dir)(f), f));
};

const RUNNERS = ['self-hosted', '[self-hosted, linux]', '${{ vars.RUNNER }}', '{ group: g }', '${{ matrix.os }}'];
const HELD = '    steps:\n      - run: x\n        env:\n          T: ${{ secrets.X }}\n';
const fixture = (runsOn, body = HELD) => `on: push\njobs:\n  bad:\n${runsOn ? `    runs-on: ${runsOn}\n` : ''}${body}`;
const flagged = (text, file) => checkRunners(text, file);

describe('every job runs on a fixed hosted runner (live)', () => {
  it('the whole directory passes', () => {
    expect(checkDir(WORKFLOWS)).toEqual([]);
  });

  it.each(list(WORKFLOWS))('%s: passes as is, and each job moved alone is the one violation', (file) => {
    const text = live(file);
    expect(flagged(text, file)).toEqual([]);
    const ids = Object.keys(yaml.load(text).jobs);
    // No job is silently dropped by the parser.
    expect(ids).toHaveLength(text.split(/^jobs:.*$/m)[1].split(/^[^\s#]/m)[0].match(/^ {2}[\w-]+:/gm).length);
    for (const id of ids) {
      for (const runner of RUNNERS) {
        const doc = yaml.load(text);
        doc.jobs[id]['runs-on'] = yaml.load(runner);
        expect(doc).not.toEqual(yaml.load(text));
        expect(flagged(yaml.dump(doc), file)).toEqual([expect.stringContaining(`${file} job ${id}:`)]);
      }
    }
  });

  it('flags the live release-please job alone moved to self-hosted', () => {
    const text = live('release-please.yml');
    const mutated = text.replace(/^( {2}release-please:\n {4}runs-on: )\S+/m, '$1self-hosted');
    expect(mutated).not.toBe(text);
    expect(flagged(mutated)).toEqual([expect.stringContaining('job release-please:')]);
  });

  it('ci.yml keeps at least 10 jobs and has no privileged trigger', () => {
    expect(Object.keys(yaml.load(live('ci.yml')).jobs).length).toBeGreaterThanOrEqual(10);
    expect(privileged(live('ci.yml'))).toEqual([]);
  });

  it.each(['pull_request_target', 'workflow_run'])('sees %s added to the live ci.yml', (trigger) => {
    const doc = yaml.load(live('ci.yml'));
    doc.on = { ...doc.on, [trigger]: {} };
    expect(privileged(yaml.dump(doc))).toEqual([trigger]);
  });

  it('ci.yml calls no reusable workflow, so the exempt call cannot recurse', () => {
    expect(Object.values(yaml.load(live('ci.yml')).jobs).filter((j) => 'uses' in j)).toEqual([]);
  });

  it('this file has no handler that could turn a failure into a pass', () => {
    expect(readFileSync(fileURLToPath(import.meta.url), 'utf8')).not.toMatch(/\bcatch\s*[({]/);
  });
});

describe('the directory scan, on a scratch copy', () => {
  const BAD = 'on: push\njobs:\n  bad:\n    runs-on: self-hosted\n';
  const scratch = (run) => {
    const tmp = mkdtempSync(join(tmpdir(), 'ci-runners-'));
    try {
      cpSync(WORKFLOWS, tmp, { recursive: true });
      run(tmp);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  };

  it('scans every top-level workflow file, whatever its name', () => {
    scratch((tmp) => {
      scratch((outside) => {
        const added = ['new.yml', 'cache-hygiene.yml#.yml', 'a#.yml', 'b?x.yml', 'q%.yml', 'UP.YML', 'c.yaml'];
        for (const f of added) writeFileSync(join(tmp, f), BAD);
        writeFileSync(join(outside, 'target'), BAD);
        symlinkSync(join(outside, 'target'), join(tmp, 'zz-link.yml'));
        for (const sub of ['d.yml', 'nested']) mkdirSync(join(tmp, sub));
        for (const f of ['d.yml/x.yml', 'nested/x.yml', 'off.yml.disabled']) writeFileSync(join(tmp, f), BAD);
        expect(checkDir(tmp).sort()).toEqual([...added, 'zz-link.yml'].sort()
          .map((f) => expect.stringContaining(`${f} job bad:`)));
      });
      expect(() => reader(tmp)('../x.yml')).toThrow(/not a workflow file name/);
      expect(() => reader(tmp)(join(tmp, 'new.yml'))).toThrow(/not a workflow file name/);
    });
  });

  it.each([
    'toJSON(github)', 'toJSON(true && github)', 'toJSON(false || github)', 'toJSON(github || null)',
  ])('checks an unlisted read-only workflow serializing %s', (expression) => {
    scratch((tmp) => {
      const file = 'unlisted-context.yml';
      expect(REQUIRED).not.toContain(file);
      const doc = {
        on: 'push',
        permissions: 'read-all',
        jobs: {
          probe: {
            'runs-on': 'self-hosted',
            env: { CONTEXT: `\${{ ${expression} }}` },
            steps: [{ run: 'true' }],
          },
        },
      };
      for (const runner of RUNNERS) {
        doc.jobs.probe['runs-on'] = yaml.load(runner);
        writeFileSync(join(tmp, file), yaml.dump(doc));
        expect(checkDir(tmp)).toEqual([expect.stringContaining(`${file} job probe: runs-on is `)]);
      }
      for (const runner of ALLOWED) {
        doc.jobs.probe['runs-on'] = runner;
        writeFileSync(join(tmp, file), yaml.dump(doc));
        expect(checkDir(tmp)).toEqual([]);
      }
    });
  });

  it.each(REQUIRED)('fails when %s is missing or renamed', (file) => {
    scratch((tmp) => {
      renameSync(join(tmp, file), join(tmp, `${file}.bak`));
      expect(() => checkDir(tmp)).toThrow(/missing workflow/);
      writeFileSync(join(tmp, `x-${file}`), BAD);
      expect(() => checkDir(tmp)).toThrow(/missing workflow/);
    });
  });

  it.each([
    ['an empty file', (path) => writeFileSync(path, '')],
    ['a workflow with no jobs', (path) => writeFileSync(path, 'on: push\n')],
    ['empty jobs', (path) => writeFileSync(path, 'on: push\njobs: {}\n')],
    ['a dangling symlink', (path) => symlinkSync(`${path}.gone`, path)],
    ['a symlink to a directory', (path) => symlinkSync(tmpdir(), path)],
    ['invalid YAML', (path) => writeFileSync(path, 'jobs: [unclosed')],
  ])('throws on %s', (_name, make) => {
    scratch((tmp) => {
      expect(checkDir(tmp)).toEqual([]); // the untouched copy passes, so the throw is the broken file's
      make(join(tmp, 'broken.yml'));
      expect(() => checkDir(tmp)).toThrow();
    });
  });
});

describe('the local reusable-workflow exemption', () => {
  const call = (uses, extra = '') => fixture('', `    uses: ${uses}\n    secrets: inherit\n${extra}`);
  const CI = './.github/workflows/ci.yml';

  it('accepts only the exact local ci.yml, which is itself covered', () => {
    expect(list(WORKFLOWS)).toContain('ci.yml');
    expect(flagged(call(CI))).toEqual([]);
    expect(yaml.load(live('ci-self.yml')).jobs.self).toMatchObject({ uses: CI });
    expect(yaml.load(live('ci-self.yml')).jobs.self).not.toHaveProperty('runs-on');
  });

  it.each([
    './.github/workflows/deploy.yml', 'owner/repo/.github/workflows/ci.yml@main', `${CI}@main`, `${CI}@0a1b2c3`,
    './.github/workflows/../workflows/ci.yml', './.github/workflows/ci.yml.evil', '../ci.yml',
    './.github/workflows/other/ci.yml', './.github/workflows/CI.yml', `'${CI} '`, '${{ vars.W }}', `[${CI}]`, '1',
    '.github/workflows/ci.yml', `${CI}.bak`, `${CI}/`, './/.github/workflows/ci.yml',
  ])('flags a call to %s', (uses) => {
    for (const extra of ['', '    with: {}\n', '    strategy: {}\n']) {
      expect(flagged(call(uses, extra))).toEqual([expect.stringContaining('bad')]);
    }
  });

  it.each([
    ['a runner expression', '    runs-on: ${{ vars.X }}\n'],
    ['a hosted runner', '    runs-on: ubuntu-latest\n'],
    ['a null runner', '    runs-on:\n'],
    ['a strategy', '    strategy: { matrix: { a: [1] } }\n'],
    ['a secret in with', '    with: { t: "${{ secrets.X }}" }\n'],
    ['an empty with', '    with:\n'],
    ['an empty-mapping with', '    with: {}\n'],
    ['a null with', '    with: null\n'],
    ['a quoted with key', '    "with": {}\n'],
    ['a merge-key with', '    <<: { with: { t: v } }\n'],
    ['an expression-string with', '    with: ${{ fromJSON(vars.W) }}\n'],
  ])('flags the exact call with %s', (_name, extra) => {
    expect(flagged(call(CI, extra))).toEqual([expect.stringContaining('bad')]);
  });

  // The exemption reads `uses`, `runs-on`, `strategy` and `with` only; GitHub judges the other keys.
  it.each(['permissions: {}', 'needs: x', 'if: always()', 'env: { A: b }', 'steps: []'])(
    'keeps the exact call accepted with %s', (key) => {
      expect(flagged(call(CI, `    ${key}\n`))).toEqual([]);
    });

  // `secrets:` to ci.yml is out of scope by design: ci.yml's own jobs are held to the hosted-runner rule.
  const viaNeeds = (extra) => `on: push
jobs:
  src:
    runs-on: ubuntu-latest
    env: { S: "\${{ secrets.X }}" }
    outputs: { o: "\${{ env.S }}" }
  bad:
    needs: src
    uses: ${CI}
${extra}`;

  it('flags the exact call whose with takes a secret-derived needs output', () => {
    expect(flagged(viaNeeds('    with: { t: "${{ needs.src.outputs.o }}" }\n'))).toEqual([expect.stringContaining('bad')]);
  });

  it.each([
    ['inherit', call(CI)],
    ['a mapped toJSON(secrets)', fixture('', `    uses: ${CI}\n    secrets: { a: "\${{ toJSON(secrets) }}" }\n`)],
    ['a mapped needs output', viaNeeds('    secrets: { a: "${{ needs.src.outputs.o }}" }\n')],
  ])('out of scope, accepted: the exact call passing %s', (_name, text) => {
    expect(flagged(text)).toEqual([]);
  });
});

describe('privileged triggers', () => {
  it.each([
    ['string', 'on: pull_request_target\n', 'pull_request_target'],
    ['array', 'on: [push, workflow_run]\n', 'workflow_run'],
    ['mapping', 'on:\n  pull_request_target:\n    types: [opened]\n', 'pull_request_target'],
  ])('sees the %s form', (_name, text, trigger) => {
    expect(privileged(text)).toEqual([trigger]);
  });

  it('throws when there is no trigger to read', () => {
    expect(() => privileged('jobs: {}\n')).toThrow();
  });
});

describe('the rule', () => {
  const bad = [expect.stringContaining('job bad:')];
  const self = '    runs-on: self-hosted\n';

  it('allows exactly the ruled labels', () => {
    expect(ALLOWED).toEqual(['ubuntu-latest', 'ubuntu-24.04', 'macos-latest']);
    for (const label of ALLOWED) expect(flagged(fixture(label))).toEqual([]);
  });

  it.each([
    ['expression with fallback', "${{ vars.X || 'ubuntu-latest' }}"],
    ['quoted-literal expression', "${{ 'ubuntu-latest' }}"],
    ['matrix', '${{ matrix.os }}'],
    ['input default', '${{ inputs.x }}'],
    ['self-hosted array', '[self-hosted, linux]'],
    ['array of an allowed label', '[ubuntu-latest]'],
    ['group mapping', '{ group: g, labels: ubuntu-latest }'],
    ['self-hosted', 'self-hosted'],
    ['unlisted label', 'ubuntu-22.04'],
    ['superstring label', 'ubuntu-latest-self'],
    ['case variant', 'Ubuntu-Latest'],
    ['hash inside quotes', "'ubuntu-latest # x'"],
    ['missing runs-on', ''],
    ['null runs-on', 'null'],
    ['empty string', "''"],
    ['trailing space', "'ubuntu-latest '"],
    ['mixed array', '[self-hosted, ubuntu-latest]'],
    ['block scalar with a newline', '|\n      ubuntu-latest'],
    ['folded scalar with a newline', '>\n      ubuntu-latest'],
    ['zero-width space', 'ubuntu-latest\u200b'],
    ['Cyrillic homoglyph', 'ubuntu-l\u0430test'],
    ['!!str tag', '!!str self-hosted'],
    ['number', '1'],
    ['boolean', 'true'],
  ])('flags a job with runner: %s', (_name, runsOn) => {
    expect(flagged(fixture(runsOn))).toEqual(bad);
  });

  it.each([
    ['toJSON(true && github)', `${self}    env:\n      A: \${{ toJSON(true && github) }}\n`],
    ['only actions/checkout', `${self}    steps:\n      - uses: actions/checkout@v4\n`],
    ['permissions: {} and no credential', `${self}    permissions: {}\n`],
    ['a container and services', `${self}    container: i\n    services: { d: { image: i } }\n`],
    ['a step that uses a workflow path', `${self}    steps:\n      - uses: ./.github/workflows/w.yml\n`],
    ['a call to another local workflow', '    uses: ./.github/workflows/other.yml\n'],
    ['a call to another repo', '    uses: o/r/.github/workflows/ci.yml@main\n'],
    ['another call plus a hosted runs-on', '    uses: ./.github/workflows/other.yml\n    runs-on: ubuntu-latest\n'],
    ['matrix.include naming self-hosted', '    strategy: { matrix: { include: [{ os: self-hosted }] } }\n    runs-on: ${{ matrix.os }}\n'],
  ])('flags a job with %s', (_name, body) => {
    expect(flagged(fixture('', body))).toEqual(bad);
  });

  it('flags a file that starts with a BOM', () => {
    expect(flagged(`\ufeff${fixture('self-hosted')}`)).toEqual(bad);
  });

  it.each([
    ['an alias', 'x: &r self-hosted\n', '    runs-on: *r\n'],
    ['a merge key', 'x: &r { runs-on: self-hosted }\n', '    <<: *r\n'],
  ])('resolves and flags %s', (_name, top, body) => {
    expect(flagged(`${top}${fixture('', body)}`)).toEqual([expect.stringContaining('runs-on is "self-hosted"')]);
  });

  it.each([
    ['a merge key', `x-a: &a\n  runs-on: self-hosted\njobs:\n  bad:\n    <<: *a\n${HELD}`],
    ['an aliased job', 'jobs:\n  ok: &j\n    runs-on: self-hosted\n    env: { T: "${{ secrets.X }}" }\n  bad: *j\n'],
    ['workflow env over hosted and expression jobs', 'env: { T: "${{ secrets.X }}" }\njobs:\n  bad:\n    runs-on: ubuntu-latest\n  b:\n    runs-on: ${{ vars.X }}\n'],
    ['workflow env and no runs-on', 'env: { T: "${{ secrets.X }}" }\njobs:\n  bad:\n    steps: []\n'],
  ])('flags %s', (_name, text) => {
    expect(flagged(`on: push\n${text}`).length).toBeGreaterThan(0);
  });

  it('flags only the one job moved off the hosted runners', () => {
    const job = (id, r) => `  ${id}:\n    runs-on: ${r}\n`;
    const text = `on: push\njobs:\n${job('a', 'ubuntu-latest')}${job('mid', 'self-hosted')}${job('z', 'macos-latest')}`;
    expect(flagged(text)).toEqual([expect.stringContaining('job mid:')]);
  });

  it.each(['workflow_call', 'workflow_dispatch'])('flags a secret in a %s input default', (trigger) => {
    const on = `on:\n  ${trigger}:\n    inputs:\n      t:\n        default: \${{ secrets.X }}\n`;
    expect(flagged(fixture('ubuntu-latest').replace('on: push\n', on))).toEqual([expect.stringContaining('input')]);
  });

  it('flags an alias that resolves to an expression, in both jobs', () => {
    const text = `on: push\njobs:\n  a:\n    runs-on: &r \${{ vars.X }}\n  bad:\n    runs-on: *r\n${HELD}`;
    expect(flagged(text)).toEqual([expect.stringContaining('job a:'), ...bad]);
  });

  it.each(['env', 'defaults'])('flags a secret in workflow-level %s, even after jobs:', (key) => {
    const text = `${fixture('ubuntu-latest')}${key}:\n  T: \${{ secrets.X }}\n`;
    expect(flagged(text)).toEqual([expect.stringContaining(`workflow ${key}`)]);
  });

  it.each([
    "${{ secrets['X'] }}", '${{ toJSON(secrets) }}', '${{secrets.X}}', '${{   SECRETS . X }}',
    "${{ secrets[format('{0}', 'X')] }}",
  ])('sees the secret reference %s at workflow level', (value) => {
    const text = `${fixture('ubuntu-latest')}env:\n  T: ${value}\n`;
    expect(flagged(text)).toEqual([expect.stringContaining('workflow env')]);
  });

  it('flags a job with no credential on an expression runner', () => {
    const text = `${fixture('ubuntu-latest')}  free:\n    runs-on: \${{ vars.X }}\n# secrets.X in a comment\n`;
    expect(flagged(text)).toEqual([expect.stringContaining('job free:')]);
  });

  it.each(['# RUNNER_ENVIRONMENT\n', '    steps:\n      - run: echo $RUNNER_ENVIRONMENT\n'])(
    'flags RUNNER_ENVIRONMENT in %j', (extra) => {
      expect(flagged(`${fixture('ubuntu-latest', '')}${extra}`)).toEqual([expect.stringContaining('RUNNER_ENVIRONMENT')]);
    });

  it('flags the last job of a very large file', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `  j${i}:\n    runs-on: ubuntu-latest\n`).join('');
    expect(flagged(`on: push\njobs:\n${many}  bad:\n${self}`)).toEqual(bad);
  });

  it.each([
    ['unreadable YAML', 'jobs: [unclosed'],
    ['empty file', ''],
    ['no jobs', 'on: push\n'],
    ['null jobs', 'on: push\njobs:\n'],
    ['empty jobs', 'on: push\njobs: {}\n'],
    ['jobs as a list', 'on: push\njobs: [a]\n'],
    ['null job', 'on: push\njobs:\n  a:\n'],
    ['scalar job', 'on: push\njobs:\n  a: nope\n'],
    ['list document', '[a]\n'],
    ['scalar document', 'a\n'],
    ['binary content', '\u0000\u0001'],
    ['two documents', 'on: push\n---\njobs: {}\n'],
    ['a second document holding self-hosted', `${fixture('ubuntu-latest')}---\n${fixture('self-hosted')}`],
    ['duplicate runs-on, self-hosted last', fixture('ubuntu-latest', self)],
    ['duplicate runs-on, hosted last', fixture('self-hosted', '    runs-on: ubuntu-latest\n')],
    ['an unknown tag', fixture('!x ubuntu-latest')],
  ])('throws rather than passes: %s', (_name, text) => {
    expect(() => checkRunners(text)).toThrow();
  });
});
