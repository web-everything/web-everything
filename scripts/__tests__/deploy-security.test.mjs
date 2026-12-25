// @vitest-environment node
// Card 3810: in the deploy workflow every action from outside is named by its full commit id.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const WORKFLOW = '.github/workflows/deploy.yml';
const source = readFileSync(fileURLToPath(new URL(`../../${WORKFLOW}`, import.meta.url)), 'utf8');

/** A shape this test cannot read is an error, never an empty answer. No value or key of the file goes into the message. */
function need(ok, file, what) {
  if (!ok) throw new Error(`${file}: ${what}`);
}

/** A map read from YAML, its keys in lower case. Two keys that differ only in case are refused. */
function mapOf(value, file, where) {
  need(Object.prototype.toString.call(value) === '[object Object]', file, `${where} is not a map`);
  const entries = Object.entries(value).map(([key, entry]) => [key.toLowerCase(), entry]);
  const map = new Map(entries);
  need(map.size === entries.length, file, `${where} has two keys that differ only in letter case`);
  return map;
}

/** The maps of a list of steps, those under a step's `parallel` too. */
function stepsOf(list, file, name, owner) {
  need(Array.isArray(list), file, `${name} of ${owner} is not a list`);
  return list.flatMap((value, s) => {
    const where = `step ${s + 1} of ${owner}`;
    const step = mapOf(value, file, where);
    return step.has('parallel') ? [step, ...stepsOf(step.get('parallel'), file, '`parallel`', where)] : [step];
  });
}

/** How many `uses` keys stand anywhere in `value`, whatever leads to them. */
function usesKeys(value, file, above = new Set()) {
  if (value === null || typeof value !== 'object') return 0;
  need(!above.has(value), file, 'a part of `jobs` holds itself');
  above.add(value);
  const count = Object.entries(value)
    .reduce((sum, [key, entry]) => sum + (key.toLowerCase() === 'uses' ? 1 : 0) + usesKeys(entry, file, above), 0);
  above.delete(value);
  return count;
}

/** Every `uses` of every job: a job-level reusable workflow and each step. One that stands elsewhere is an error. */
function usesOf(text, file = WORKFLOW) {
  const workflow = mapOf(yaml.load(text), file, 'the workflow');
  const jobs = mapOf(workflow.get('jobs'), file, '`jobs`');
  const standing = usesKeys([...jobs.values()], file);
  const found = [...jobs.values()].flatMap((value, j) => {
    const job = mapOf(value, file, `job ${j + 1}`);
    const steps = job.has('steps') ? stepsOf(job.get('steps'), file, '`steps`', `job ${j + 1}`) : [];
    return [job, ...steps].filter(map => map.has('uses')).map(map => {
      need(typeof map.get('uses') === 'string', file, `a \`uses\` in job ${j + 1} is not text`);
      return map.get('uses');
    });
  });
  need(found.length === standing, file, 'a `uses` stands where this test does not read it');
  return found;
}

// Only `owner/repo@<full commit id>` passes. A local `./…` action is refused too: what it uses inside is not
// read here, and the deploy needs none. Who adds one, or a docker action, extends this rule in the same change.
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const unpinned = (text, file) => usesOf(text, file).filter(uses => !PINNED.test(uses));

/** `uses:` lines whose full-id pin does not say which release it is. */
const uncommented = text => text.split('\n')
  .filter(line => /^\s*(?:- )?uses:/i.test(line))
  .filter(line => !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line));

const fixture = uses => `jobs:\n  deploy:\n    steps:\n      - uses: ${uses}\n`;
const inJob = body => `jobs:\n  deploy:\n${body}`;
const PIN = `o/r@${'a'.repeat(40)}`;

/** The message of the error that reading `text` as `made-up.yml` throws, or an empty text. */
function refusal(text) {
  try {
    usesOf(text, 'made-up.yml');
  } catch (error) {
    return error.message;
  }
  return '';
}

describe('deploy workflow: outside actions are pinned', () => {
  it('has outside actions to check', () => {
    expect(usesOf(source).length).toBeGreaterThan(0);
  });

  it('names every outside action by its full commit id', () => {
    expect(unpinned(source)).toEqual([]);
  });

  it('says which release each commit id is', () => {
    expect(uncommented(source)).toEqual([]);
  });

  it.each([
    'actions/checkout@v4',
    'actions/checkout@main',
    'actions/checkout@11d5960',
    'actions/checkout',
    'docker://alpine:3',
    './.github/actions/local',
    'some-org/repo/.github/workflows/x.yml@v1',
  ])('refuses %s', uses => {
    expect(unpinned(fixture(uses))).toEqual([uses]);
  });

  it('reads the keys in any letter case', () => {
    const mixed = 'Jobs:\n  deploy:\n    Steps:\n      - Uses: actions/checkout@v4\n';
    expect(unpinned(mixed)).toEqual(['actions/checkout@v4']);
    expect(uncommented(mixed)).toHaveLength(1);
    expect(unpinned('jobs:\n  call:\n    USES: o/r/.github/workflows/x.yml@v1\n')).toHaveLength(1);
  });

  it('sees a job-level reusable workflow', () => {
    expect(unpinned('jobs:\n  call:\n    uses: o/r/.github/workflows/x.yml@v1\n')).toHaveLength(1);
  });

  it('allows a job with no steps', () => {
    expect(usesOf(inJob('    runs-on: ubuntu-latest\n'))).toEqual([]);
  });

  it('passes a pinned step under `parallel`', () => {
    const text = inJob(`    steps:\n      - parallel:\n          - uses: ${PIN} # v1.0.0\n          - run: echo\n`);
    expect(usesOf(text)).toEqual([PIN]);
    expect(unpinned(text)).toEqual([]);
    expect(uncommented(text)).toEqual([]);
  });

  it.each([
    ['in block style', '    steps:\n      - parallel:\n          - uses: o/r@v1\n          - run: echo\n'],
    ['in flow style with a quoted key', '    steps:\n      - parallel: [{ "uses": o/r@v1 }, { run: echo }]\n'],
    ['with keys in another case', '    steps:\n      - Parallel:\n          - Uses: o/r@v1\n'],
  ])('refuses an unpinned step under `parallel`, %s', (_label, body) => {
    expect(unpinned(inJob(body))).toEqual(['o/r@v1']);
  });

  it.each([
    ['`steps` inside a step', inJob('    steps:\n      - steps:\n          - uses: o/r@v1\n')],
    ['`jobs` inside a job', inJob('    jobs:\n      inner:\n        uses: o/r@v1\n')],
    ['a nesting this test does not know', inJob(`    steps:\n      - later:\n          - uses: ${PIN}\n`)],
    ['an input named `uses`', inJob(`    steps:\n      - uses: ${PIN}\n        with:\n          uses: x\n`)],
  ])('refuses a `uses` it does not read: %s', (_label, text) => {
    expect(refusal(text)).toBe('made-up.yml: a `uses` stands where this test does not read it');
  });

  it.each([
    ['an empty file', '', 'the workflow is not a map'],
    ['a file that is only text', 'text\n', 'the workflow is not a map'],
    ['no jobs', 'name: x\n', '`jobs` is not a map'],
    ['null jobs', 'jobs:\n', '`jobs` is not a map'],
    ['jobs as a list', 'jobs: []\n', '`jobs` is not a map'],
    ['a null job', 'jobs:\n  deploy:\n', 'job 1 is not a map'],
    ['a job that is text', 'jobs:\n  deploy: x\n', 'job 1 is not a map'],
    ['null steps', inJob('    steps:\n'), '`steps` of job 1 is not a list'],
    ['steps as text', inJob('    steps: x\n'), '`steps` of job 1 is not a list'],
    ['steps as a map', inJob('    steps:\n      one:\n        uses: o/r@v1\n'), '`steps` of job 1 is not a list'],
    ['a null step', inJob(`    steps:\n      - uses: ${PIN}\n      -\n`), 'step 2 of job 1 is not a map'],
    ['a step that is text', inJob('    steps: [x]\n'), 'step 1 of job 1 is not a map'],
    ['a step that is a list', inJob('    steps: [[x]]\n'), 'step 1 of job 1 is not a map'],
    ['null `parallel`', inJob('    steps:\n      - parallel:\n'), '`parallel` of step 1 of job 1 is not a list'],
    ['`parallel` as a map', inJob('    steps:\n      - parallel:\n          uses: o/r@v1\n'), '`parallel` of step 1 of job 1 is not a list'],
    ['a null step under `parallel`', inJob('    steps:\n      - parallel: [null]\n'), 'step 1 of step 1 of job 1 is not a map'],
    ['a list that holds itself', inJob('    steps: &all\n      - parallel: *all\n'), 'a part of `jobs` holds itself'],
    ['a null uses', fixture(''), 'a `uses` in job 1 is not text'],
    ['a uses that is a number', fixture('4'), 'a `uses` in job 1 is not text'],
    ['a uses that is a list', fixture(`[${PIN}]`), 'a `uses` in job 1 is not text'],
    ['a job-level uses that is a list', inJob(`    uses: [${PIN}]\n`), 'a `uses` in job 1 is not text'],
    ['uses twice in a step', inJob(`    steps:\n      - Uses: o/r@v1\n        uses: ${PIN}\n`), 'step 1 of job 1 has two keys that differ only in letter case'],
    ['uses twice in a job', inJob(`    Uses: o/r@v1\n    uses: ${PIN}\n`), 'job 1 has two keys that differ only in letter case'],
    ['steps twice in a job', inJob('    Steps: []\n    steps: []\n'), 'job 1 has two keys that differ only in letter case'],
    ['two job names', 'jobs:\n  Deploy: {}\n  deploy: {}\n', '`jobs` has two keys that differ only in letter case'],
    ['jobs twice', 'Jobs: {}\njobs: {}\n', 'the workflow has two keys that differ only in letter case'],
  ])('refuses to read %s, and names the file', (_label, text, what) => {
    expect(refusal(text)).toBe(`made-up.yml: ${what}`);
  });

  it('names the workflow when no file is given', () => {
    expect(() => usesOf('')).toThrow(`${WORKFLOW}: the workflow is not a map`);
  });

  it.each([
    ['a quoted value with blanks', 'env:\n  TOKEN: "made up value"\njobs:\n'],
    ['a lowercase name', 'jobs:\n  made_up_password: hunter-made-up\n'],
    ['a value over several lines', inJob('    steps: |\n      made up line one\n      made up line two\n')],
    ['a value cut short', inJob('    steps:\n      - uses: [made-up-tok\n        ]\n')],
    ['keys that hold a value', 'jobs:\n  MadeUpSecret: {}\n  madeupsecret: {}\n'],
  ])('puts nothing from the file in the message: %s', (_label, text) => {
    expect(refusal(text)).not.toBe('');
    expect(refusal(text)).not.toMatch(/made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter/i);
  });
});
