// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// Runner guard (WE-CI-RUNNER-GUARD.S1, S2): a job that holds a credential (a repo secret, or the GitHub token) runs
// only on a literal, GitHub-hosted label. An expression or self-hosted runner could hand it, and PR code, to a
// persistent host.
const ALLOWED = ['ubuntu-latest', 'ubuntu-24.04', 'macos-latest'];
const FILES = [
  'ci.yml', 'ci-self.yml', 'ci-timings-refresh.yml', 'codex-sandbox-proof.yml', 'deploy.yml',
  'test-selection-measure.yml', 'update-visual-baselines.yml', 'apply-review-request.yml',
  'publish-contracts.yml', 'release-please.yml', 'stage-pr-view.yml',
  'cache-hygiene.yml', 'drain-verdict.yml', 'live-tests.yml', 'merge-gate.yml', 'soak-replay-gate.yml',
];

const LOCAL_CI = './.github/workflows/ci.yml';

// Deliberately broad: any mention of the `secrets` context or key (`secrets.X`, `secrets['X']`, `toJSON(secrets)`,
// `secrets: inherit`, bare `if:`). A false positive only forces a hosted runner.
const SECRET = /\bsecrets\b/i;
// The GitHub token by name: `github.token`, `github.*`, any index of `github` that is not a plain quoted field
// other than token, or the whole context passed on (`toJSON(github)`, `${{ github }}`).
const TOKEN = /\bgithub\s*(\.\s*(token\b|\*)|\[(?!\s*'(?!token')[\w-]*'\s*\]))|[({,]\s*github\s*[,)}]/i;
const names = (s) => SECRET.test(s) || TOKEN.test(s);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mentions = (v, hit = names) => {
  if (typeof v === 'string') return hit(v);
  if (v === null || typeof v !== 'object') return false;
  return Object.entries(v).some(([k, x]) => (!Array.isArray(v) && hit(k)) || mentions(x, hit));
};
// Only these cannot write. Anything else, including a missing or null key, counts as able to write.
const readOnly = (p) => p === 'read-all'
  || (Object.prototype.toString.call(p) === '[object Object]' && Object.values(p).every((v) => v === 'read' || v === 'none'));

/** Returns { violations, holders }; throws on any workflow it cannot read as jobs, so nothing passes unseen. */
function checkSecretRunners(text) {
  const doc = yaml.load(text);
  if (!isMap(doc) || !isMap(doc.jobs)) throw new Error('unreadable workflow: no jobs mapping');
  const jobs = Object.entries(doc.jobs);
  if (!jobs.length || !jobs.every(([, job]) => isMap(job))) throw new Error('unreadable workflow: unexpected job shape');
  // `on` only declares workflow_call secrets; every other top-level key (env, defaults) reaches every job. A secret
  // there is a violation; the token there makes every job a holder, so each must be on a hosted label.
  const wide = Object.entries(doc).filter(([key]) => !['jobs', 'on', 'true'].includes(key));
  const violations = wide.filter(([, value]) => mentions(value, (s) => SECRET.test(s)))
    .map(([key]) => `workflow ${key}: holds a credential`);
  const tokenWide = wide.some(([, value]) => mentions(value, (s) => TOKEN.test(s)));
  const on = doc.on ?? doc[true];
  for (const [trigger, spec] of Object.entries(isMap(on) ? on : {})) {
    for (const [name, input] of Object.entries(spec?.inputs ?? {})) {
      if (mentions(input?.default)) violations.push(`${trigger} input ${name}: default holds a credential`);
    }
  }
  // Any output of a holder (explicit, or a reusable workflow's) may carry the secret: follow `needs` to a fixpoint.
  // A job-level `permissions` key replaces the workflow-level one, never merges with it.
  const canWrite = (job) => !readOnly('permissions' in job ? job.permissions : doc.permissions);
  const held = new Set(jobs.filter(([, job]) => tokenWide || mentions(job) || canWrite(job)).map(([id]) => id));
  for (let size = -1; size < held.size; ) {
    size = held.size;
    const sources = new Set(jobs.filter(([id, job]) => held.has(id) && (job.outputs ?? job.uses)).map(([id]) => id));
    jobs.filter(([, job]) => [job.needs].flat().some((n) => sources.has(n))).forEach(([id]) => held.add(id));
  }
  const holders = [];
  for (const [id, job] of jobs.filter(([id]) => held.has(id))) {
    holders.push(id);
    // A call to the local ci.yml has no runner of its own: ci.yml is in FILES, so its jobs are judged there.
    // Any `with` key, even empty, refuses the exemption: inputs could carry a secret or a secret-derived output.
    if (job.uses === LOCAL_CI && !['runs-on', 'strategy', 'with'].some((key) => key in job)) continue;
    const runsOn = job['runs-on'];
    if (typeof runsOn !== 'string' || !ALLOWED.includes(runsOn)) {
      violations.push(`job ${id}: holds a credential but runs-on is ${JSON.stringify(runsOn) ?? 'missing'}`);
    }
  }
  return { violations, holders };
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
const list = (dir) => readdirSync(dir, { withFileTypes: true })
  .filter((e) => !e.isDirectory() && /\.ya?ml$/i.test(e.name)).map((e) => e.name);
// Only top-level workflow files run; subdirectories and composite actions are not scanned. A file that names no
// credential is read as jobs, so one that cannot be read throws.
const holds = (text) => mentions(yaml.load(text)) || checkSecretRunners(text).holders.length > 0;
const uncovered = (dir) => list(dir).filter((f) => !FILES.includes(f) && holds(reader(dir)(f))).sort();
const RUNNERS = ['self-hosted', '[self-hosted, linux]', '${{ vars.RUNNER }}', '{ group: g }', '${{ matrix.os }}'];
const mutations = (files) => files.flatMap((f) => RUNNERS.map((r) => [f, r]));
const HELD = '    steps:\n      - run: x\n        env:\n          T: ${{ secrets.X }}\n';
// Fixtures that test secret references declare `permissions: {}`, so the token rule cannot hide what they test.
const fixture = (runsOn, body = HELD) =>
  `on: push\npermissions: {}\njobs:\n  bad:\n${runsOn ? `    runs-on: ${runsOn}\n` : ''}${body}`;
const flagged = (text) => checkSecretRunners(text).violations;

/** The live check: a missing or unreadable file, or one with no secret-holding job, throws. */
function checkWorkflow(file, read = live) {
  const result = checkSecretRunners(read(file));
  if (!result.holders.length) throw new Error(`${file}: no secret-holding job`); // never a vacuous pass
  return result;
}

describe('secret-holding jobs run on literal hosted runners (live)', () => {
  it.each(FILES)('%s', (file) => {
    const text = live(file);
    expect(checkWorkflow(file).violations).toEqual([]);
    // No job is silently dropped by the parser.
    const keys = text.split(/^jobs:.*$/m)[1].split(/^[^\s#]/m)[0].match(/^ {2}[\w-]+:/gm);
    expect(Object.keys(yaml.load(text).jobs)).toHaveLength(keys.length);
  });

  it.each(mutations(FILES))('%s is flagged with runs-on: %s', (file, runner) => {
    const mutated = live(file).replace(/runs-on: .*|uses: \.\/.*ci\.yml/g, `runs-on: ${runner}`);
    expect(flagged(mutated).length).toBeGreaterThan(0);
  });

  it('derives the mutation list from FILES', () => {
    expect(mutations([...FILES, 'dummy.yml']).map(([f]) => f)).toContain('dummy.yml');
  });

  it('ci.yml keeps at least 10 jobs and has no privileged trigger', () => {
    expect(Object.keys(yaml.load(live('ci.yml')).jobs).length).toBeGreaterThanOrEqual(10);
    expect(privileged(live('ci.yml'))).toEqual([]);
  });

  it('pins the workflow files: listed ones exist, and no new one mentions secrets unnoticed', () => {
    const all = list(WORKFLOWS);
    expect(all).toEqual(expect.arrayContaining(FILES));
    expect(uncovered(WORKFLOWS)).toEqual([]);
    expect(all.filter((f) => live(f).includes('RUNNER_ENVIRONMENT'))).toEqual([]); // no self-reported vouch
    expect(() => checkWorkflow('absent.yml')).toThrow();
    const none = 'on: push\npermissions: {}\njobs:\n  a:\n    runs-on: ubuntu-latest\n';
    expect(() => checkWorkflow('x.yml', () => none)).toThrow(/no secret/);
  });

  it('on a scratch copy: new secret mentions are listed and a removed listed file fails', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'ci-secrets-'));
    try {
      cpSync(WORKFLOWS, tmp, { recursive: true });
      const added = { 'a.yaml': '${{ secrets.X }}', 'b.yml': '${{secrets.X}}', 'c.yml': "${{ secrets['X'] }}" };
      for (const [f, v] of Object.entries(added)) writeFileSync(join(tmp, f), `on: push\nenv: { T: "${v}" }\n`);
      writeFileSync(join(tmp, 'd.yml'), 'on: push\njobs:\n  a:\n    uses: ./x.yml\n    secrets: inherit\n');
      rmSync(join(tmp, 'publish-contracts.yml'));
      expect(uncovered(tmp)).toEqual([...Object.keys(added), 'd.yml']);
      expect(list(tmp)).not.toEqual(expect.arrayContaining(FILES));
      expect(() => checkWorkflow('publish-contracts.yml', reader(tmp))).toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('the local reusable-workflow exemption', () => {
  const call = (uses, extra = '') => fixture('', `    uses: ${uses}\n    secrets: inherit\n${extra}`);
  const CI = './.github/workflows/ci.yml';

  it('accepts only the exact local ci.yml, which is itself covered', () => {
    expect(FILES).toContain('ci.yml');
    expect(checkSecretRunners(call(CI))).toEqual({ violations: [], holders: ['bad'] });
    expect(yaml.load(live('ci-self.yml')).jobs.self).toMatchObject({ uses: CI });
    expect(yaml.load(live('ci-self.yml')).jobs.self).not.toHaveProperty('runs-on');
  });

  it.each([
    './.github/workflows/deploy.yml', 'owner/repo/.github/workflows/ci.yml@main', `${CI}@main`, `${CI}@0a1b2c3`,
    './.github/workflows/../workflows/ci.yml', './.github/workflows/ci.yml.evil', '../ci.yml',
    './.github/workflows/other/ci.yml', './.github/workflows/CI.yml', `'${CI} '`, '${{ vars.W }}', `[${CI}]`, '1',
    '.github/workflows/ci.yml', `${CI}.bak`,
  ])('flags a call to %s', (uses) => {
    for (const extra of ['', '    with: {}\n', '    strategy: {}\n']) {
      expect(flagged(call(uses, extra))).toEqual([expect.stringContaining('bad')]);
    }
  });

  it.each([
    ['a runner expression', '    runs-on: ${{ vars.X }}\n'],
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

  // `secrets:` to ci.yml is out of scope by design: ci.yml's own jobs are held to the hosted-runner rule.
  const viaNeeds = (extra) => `on: push
permissions: {}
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
  it('allows exactly the ruled labels', () => {
    expect(ALLOWED).toEqual(['ubuntu-latest', 'ubuntu-24.04', 'macos-latest']);
  });

  it.each([
    ['expression with fallback', "${{ vars.X || 'ubuntu-latest' }}"],
    ['quoted-literal expression', "${{ 'ubuntu-latest' }}"],
    ['matrix', '${{ matrix.os }}'],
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
  ])('flags a secret-holding job with runner: %s', (_name, runsOn) => {
    expect(flagged(fixture(runsOn))).toEqual([expect.stringContaining('bad')]);
  });

  it.each([
    ['bracket form', "    steps:\n      - run: echo ${{ secrets['X'] }}\n"],
    ['toJSON', '    env:\n      A: ${{ toJSON(secrets) }}\n'],
    ['no spaces', '    env:\n      A: ${{secrets.X}}\n'],
    ['odd case and spacing', '    env:\n      A: ${{   SECRETS . X }}\n'],
    ['multiline run', '    steps:\n      - run: |\n          echo ${{\n          secrets\n          .X }}\n'],
    ['bare if', "    if: secrets.X != ''\n"],
    ['composite with', '    steps:\n      - uses: ./a\n        with:\n          t: ${{ secrets.X }}\n'],
    ['container credentials', '    container:\n      image: i\n      credentials:\n        password: ${{ secrets.X }}\n'],
    ['outputs', '    outputs:\n      o: ${{ secrets.X }}\n'],
    ['inherit on a reusable job', '    uses: ./.github/workflows/w.yml\n    secrets: inherit\n'],
    ['mapped reusable secrets', '    uses: ./.github/workflows/w.yml\n    secrets:\n      T: v\n'],
    ['format index', "    env:\n      A: ${{ secrets[format('{0}', 'X')] }}\n"],
    ['folded scalar', '    env:\n      A: >-\n        ${{ secrets.X }}\n'],
  ])('sees the secret reference: %s', (_name, body) => {
    expect(flagged(fixture('self-hosted', body))).toEqual([expect.stringContaining('bad')]);
    expect(flagged(fixture('ubuntu-latest', body))).toEqual([]);
  });

  it.each([
    ['a merge key', `x-a: &a\n  runs-on: self-hosted\njobs:\n  bad:\n    <<: *a\n${HELD}`],
    ['an aliased job', 'jobs:\n  ok: &j\n    runs-on: self-hosted\n    env: { T: "${{ secrets.X }}" }\n  bad: *j\n'],
    ['workflow env over hosted and expression jobs', 'env: { T: "${{ secrets.X }}" }\njobs:\n  bad:\n    runs-on: ubuntu-latest\n  b:\n    runs-on: ${{ vars.X }}\n'],
    ['workflow env and no runs-on', 'env: { T: "${{ secrets.X }}" }\njobs:\n  bad:\n    steps: []\n'],
  ])('flags %s', (_name, text) => {
    expect(flagged(`on: push\npermissions: {}\n${text}`).length).toBeGreaterThan(0);
  });

  it.each(['workflow_call', 'workflow_dispatch'])('flags a secret in a %s input default', (trigger) => {
    const on = `on:\n  ${trigger}:\n    inputs:\n      t:\n        default: \${{ secrets.X }}\n`;
    expect(flagged(fixture('ubuntu-latest').replace('on: push\n', on))).toEqual([expect.stringContaining('input')]);
  });

  it('flags a job fed by a secret-bearing output through needs', () => {
    const text = `on: push
permissions: {}
jobs:
  src:
    runs-on: ubuntu-latest
    outputs:
      o: \${{ secrets.X }}
  sink:
    needs: [src]
    runs-on: self-hosted
    steps:
      - run: echo \${{ needs.src.outputs.o }}
`;
    expect(flagged(text)).toEqual([expect.stringContaining('sink')]);
  });

  it.each([
    ['a step output', '    runs-on: ubuntu-latest\n    outputs:\n      o: ${{ steps.e.outputs.o }}\n' + HELD],
    ['a reusable workflow', '    uses: ./.github/workflows/w.yml\n    secrets: inherit\n'],
  ])('follows a holder exporting through %s, across a forwarding job', (_name, src) => {
    const text = `on: push
permissions: {}
jobs:
  sink:
    needs: mid
    runs-on: self-hosted
    steps:
      - run: echo \${{ needs.mid.outputs.o }}
  mid:
    needs: [src]
    runs-on: ubuntu-latest
    outputs:
      o: \${{ needs.src.outputs.o }}
  src:
${src}`;
    expect(flagged(text)).toContainEqual(expect.stringContaining('job sink'));
  });

  it('flags an alias that resolves to an expression', () => {
    const text = `on: push\npermissions: {}\njobs:\n  a:\n    runs-on: &r \${{ vars.X }}\n  bad:\n    runs-on: *r\n${HELD}`;
    expect(flagged(text)).toEqual([expect.stringContaining('bad')]);
  });

  it.each(['env', 'defaults'])('flags a secret in workflow-level %s, even after jobs:', (key) => {
    const text = `${fixture('ubuntu-latest')}${key}:\n  T: \${{ secrets.X }}\n`;
    expect(flagged(text)).toEqual([expect.stringContaining(`workflow ${key}`)]);
  });

  it('allows a secret-holding job on a hosted literal and a no-secret job on an expression', () => {
    const text = `${fixture('ubuntu-latest')}  free:\n    runs-on: \${{ vars.X }}\n# secrets.X in a comment\n`;
    expect(checkSecretRunners(text)).toEqual({ violations: [], holders: ['bad'] });
  });

  it.each([
    ['unreadable YAML', 'jobs: [unclosed'],
    ['empty file', ''],
    ['no jobs', 'on: push\n'],
    ['empty jobs', 'on: push\njobs: {}\n'],
    ['jobs as a list', 'on: push\njobs: [a]\n'],
    ['scalar job', 'on: push\njobs:\n  a: nope\n'],
    ['two documents', 'on: push\n---\njobs: {}\n'],
  ])('throws rather than passes: %s', (_name, text) => {
    expect(() => checkSecretRunners(text)).toThrow();
  });
});

// WE-CI-RUNNER-GUARD.S2.FIX2: a job that holds the GitHub token (it can write, or it names the token) is a holder.
describe('jobs holding the GitHub token', () => {
  const job = (body, top = '') => `on: push\n${top}jobs:\n  bad:\n    runs-on: self-hosted\n${body}`;
  const BARE = '    steps: []\n';
  const perms = (p) => `    permissions: ${p}\n`;

  it.each([
    ['job-level write', perms('{ contents: write }')],
    ['workflow-level write', BARE, 'permissions: { contents: write }\n'],
    ['write-all', perms('write-all')],
    ['id-token write only', perms('{ id-token: write }')],
    ['an unknown value', perms('{ contents: admin }')],
    ['an upper-case READ', perms('{ contents: READ }')],
    ['a mixed-case Write', perms('{ contents: Write }')],
    ['a mixed-case read-all', perms('Read-All')],
    ['a scalar read', perms('read')],
    ['a list', perms('[contents]')],
    ['a date scalar', perms('2020-01-01')],
    ['an expression', perms('${{ vars.P }}')],
    ['a null job key over workflow read-all', perms(''), 'permissions: read-all\n'],
    ['a null workflow key', BARE, 'permissions:\n'],
    ['no permissions at all', BARE],
    ['job write over workflow {}', perms('{ contents: write }'), 'permissions: {}\n'],
    ['an alias to write', perms('*p'), 'x: &p { contents: write }\n'],
    ['an empty string', perms("''")],
    ['a boolean', perms('true')],
    ['a null scope value', perms('{ contents: }')],
    ['a quoted write', perms("{ contents: 'write' }")],
  ])('flags permissions: %s', (_name, body, top) => {
    expect(flagged(job(body, top))).toEqual([expect.stringContaining('bad')]);
  });

  it.each([
    ['read-all', perms('read-all')],
    ['read-all with a comment', perms('read-all # all')],
    ['an empty mapping', perms('{}')],
    ['all read or none', perms("{ contents: 'read', issues: none }")],
    ['job read over workflow write', perms('{ contents: read }'), 'permissions: write-all\n'],
    ['job {} over workflow write', perms('{}'), 'permissions: { contents: write }\n'],
    ['workflow read-all, job key absent', BARE, 'permissions: read-all\n'],
    ['an alias to read', perms('*p'), 'x: &p { contents: read }\n'],
  ])('accepts permissions: %s', (_name, body, top) => {
    expect(flagged(job(body, top))).toEqual([]);
  });

  const named = (value) => job(`    env:\n      A: ${value}\n`, 'permissions: {}\n');

  it.each([
    '${{ github.token }}', '${{ github . token }}', "${{ github['token'] }}", '${{ github[ "token" ] }}',
    "${{ github['to'+'ken'] }}", '${{ GITHUB.TOKEN }}', '>-\n        ${{\n        github.token }}',
    '${{ toJSON(github) }}', '${{ toJson( github ) }}', "${{ format('{0}', github) }}", '${{ github }}', '${{ github.* }}',
    '${{ github["token"] }}', "${{ github['TOKEN'] }}", '${{ github .token }}', "${{ contains(toJSON( github ), 'x') }}",
  ])('flags a job naming the token as %s', (value) => {
    expect(flagged(named(value))).toEqual([expect.stringContaining('bad')]);
  });

  it.each([
    '${{ github.ref }}', '${{ github.tokenx }}', '${{ github.token_type }}', "${{ github['ref'] }}",
    '${{ toJSON(github.event) }}', 'https://github.com/x', '.github/workflows', 'x # github.token',
    '${{ github.tokenizer }}', '${{ mygithub.token }}',
  ])('does not treat %s as the token', (value) => {
    expect(flagged(named(value))).toEqual([]);
  });

  it.each([
    ['run', '    steps:\n      - run: echo ${{ github.token }}\n'],
    ['with', '    steps:\n      - uses: ./a\n        with:\n          t: ${{ github.token }}\n'],
    ['if', "    if: github.token != ''\n"],
    ['a shell comment in a block scalar', '    steps:\n      - run: |\n          # ${{ github.token }}\n'],
  ])('sees the token in %s', (_name, body) => {
    expect(flagged(job(body, 'permissions: {}\n'))).toEqual([expect.stringContaining('bad')]);
  });

  it.each([
    ['env', 'env: { T: "${{ github.token }}" }\n'],
    ['run-name', 'run-name: ${{ toJSON(github) }}\n'],
    ['defaults', 'defaults:\n  run:\n    shell: ${{ github.token }}\n'],
    ['concurrency', 'concurrency: ${{ github.token }}\n'],
    ['run-name block scalar holding jobs:', 'run-name: |\n  jobs:\n  ${{ github.token }}\n'],
  ])('makes every job a holder when workflow-level %s names the token', (_name, top) => {
    const text = job(BARE, `${top}permissions: {}\n`);
    expect(checkSecretRunners(text)).toEqual({ violations: [expect.stringContaining('job bad:')], holders: ['bad'] });
    const hosted = text.replace('self-hosted', 'ubuntu-latest');
    expect(checkSecretRunners(hosted)).toEqual({ violations: [], holders: ['bad'] });
  });

  it('flags the token in an input default, and judges a job whatever its id', () => {
    const on = 'on:\n  workflow_dispatch:\n    inputs:\n      t:\n        default: ${{ github.token }}\n';
    expect(flagged(job(BARE, 'permissions: {}\n').replace('on: push\n', on))).toContainEqual(expect.stringContaining('input'));
    expect(flagged(job(perms('write-all')).replace('  bad:', '  on:'))).toEqual([expect.stringContaining('job on:')]);
  });

  it('needs a stated permission for a job with no credential to pass', () => {
    expect(flagged(job(BARE, 'permissions: {}\n'))).toEqual([]);
    expect(flagged(job(BARE))).toEqual([expect.stringContaining('bad')]);
  });

  it.each(FILES)('%s: exactly the holders are flagged when moved alone to self-hosted', (file) => {
    const { holders } = checkSecretRunners(live(file));
    for (const id of Object.keys(yaml.load(live(file)).jobs)) {
      const doc = yaml.load(live(file));
      doc.jobs[id]['runs-on'] = 'self-hosted';
      expect(flagged(yaml.dump(doc))).toHaveLength(holders.includes(id) ? 1 : 0);
    }
  });

  it('pins the live holders that never say secrets', () => {
    expect(checkSecretRunners(live('release-please.yml')).holders).toContain('release-please');
    expect(checkSecretRunners(live('drain-verdict.yml')).holders).toEqual(['classify']);
  });

  it.each(['self-hosted', '[self-hosted, linux]', '${{ inputs.runner }}', '{ group: g }', "'ubuntu-latest '", ''])(
    'flags only the one holder job with runner: %s', (runsOn) => {
      const one = (id, r) => `  ${id}:\n${r ? `    runs-on: ${r}\n` : ''}    permissions: { contents: write }\n`;
      const text = `on: push\njobs:\n${one('a', 'ubuntu-latest')}${one('mid', runsOn)}${one('z', 'macos-latest')}`;
      expect(flagged(text)).toEqual([expect.stringContaining('job mid:')]);
      expect(flagged(text.replaceAll('{ contents: write }', '{}'))).toEqual([]);
    });

  it('flags the live release-please job alone moved to self-hosted', () => {
    const text = live('release-please.yml');
    const mutated = text.replace(/^( {2}release-please:\n {4}runs-on: )\S+/m, '$1self-hosted');
    expect(mutated).not.toBe(text);
    expect(flagged(mutated)).toEqual([expect.stringContaining('job release-please:')]);
  });

  it('follows needs from a hosted token holder to a self-hosted consumer', () => {
    const src = '  src:\n    runs-on: ubuntu-latest\n    permissions: write-all\n    outputs: { o: v }\n';
    const sink = '  sink:\n    needs: src\n    runs-on: self-hosted\n    permissions: {}\n';
    expect(flagged(`on: push\njobs:\n${src}${sink}`)).toEqual([expect.stringContaining('job sink')]);
  });

  it('keeps the exact ci.yml call exempt, and judges any other call', () => {
    const call = (uses, extra = '') => `on: push\njobs:\n  bad:\n    uses: ${uses}\n${extra}`;
    expect(checkSecretRunners(call(LOCAL_CI))).toEqual({ violations: [], holders: ['bad'] });
    expect(flagged(call('./.github/workflows/other.yml'))).toEqual([expect.stringContaining('bad')]);
    expect(flagged(call('./.github/workflows/other.yml', '    permissions: {}\n'))).toEqual([]);
  });

  const scratch = (run) => {
    const tmp = mkdtempSync(join(tmpdir(), 'ci-token-'));
    try {
      cpSync(WORKFLOWS, tmp, { recursive: true });
      run(tmp);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  };

  it('on a scratch copy: lists every unlisted workflow that holds a credential', () => {
    scratch((tmp) => {
      const writes = 'on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    permissions: write-all\n';
      const secret = 'on: push\nenv: { T: "${{ secrets.X }}" }\n';
      const added = {
        'UP.YML': writes, 'cache-hygiene.yml#.yml': secret, 'foo.yaml': writes, 'new.yml': writes,
        'q?%.yml': secret, 'token.yml': 'on: push\nenv: { T: "${{ github.token }}" }\n',
      };
      symlinkSync(join(tmp, 'new.yml'), join(tmp, 'zz-link.yml'));
      for (const [f, text] of Object.entries(added)) writeFileSync(join(tmp, f), text);
      for (const sub of ['dir.yml', 'nested']) mkdirSync(join(tmp, sub));
      writeFileSync(join(tmp, 'nested', 'x.yml'), writes);
      expect(uncovered(tmp)).toEqual([...Object.keys(added), 'zz-link.yml'].sort());
      expect(() => reader(tmp)('../x.yml')).toThrow(/not a workflow file name/);
      expect(() => reader(tmp)(join(tmp, 'new.yml'))).toThrow(/not a workflow file name/);
    });
  });

  it.each([
    ['a workflow with no jobs', (path) => writeFileSync(path, 'on: push\n')],
    ['a dangling symlink', (path) => symlinkSync(`${path}.gone`, path)],
    ['invalid YAML', (path) => writeFileSync(path, 'jobs: [unclosed')],
  ])('on a scratch copy: the uncovered scan throws on %s', (_name, make) => {
    scratch((tmp) => {
      make(join(tmp, 'broken.yml'));
      expect(() => uncovered(tmp)).toThrow();
    });
  });
});
