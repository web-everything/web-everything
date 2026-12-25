// @vitest-environment node
// Card 3810: every action from outside is named by its full commit id, in every workflow and local action.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(ROOT, path), 'utf8');
const exists = path => existsSync(join(ROOT, path));

// @repo-scanning-test scope=full: reads every workflow and local action file (see scripts/lib/repo-scan-tests.mjs)
const WORKFLOW = '.github/workflows/deploy.yml';
const source = read(WORKFLOW);
const ACTION_FILE = /(?:^|\/)action\.ya?ml$/;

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

/** The YAML of a file. The parser's own message quotes the file, so it is not passed on. */
function parse(text, file) {
  try {
    return yaml.load(text);
  } catch {
    throw new Error(`${file}: is not valid YAML`);
  }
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
function usesKeys(value, file, part, above = new Set()) {
  if (value === null || typeof value !== 'object') return 0;
  need(!above.has(value), file, `a part of ${part} holds itself`);
  above.add(value);
  const count = Object.entries(value)
    .reduce((sum, [key, entry]) => sum + (key.toLowerCase() === 'uses' ? 1 : 0) + usesKeys(entry, file, part, above), 0);
  above.delete(value);
  return count;
}

/** The text of `uses` in a job or a step, as a list of none or one. */
function usesIn(map, file, where) {
  if (!map.has('uses')) return [];
  need(typeof map.get('uses') === 'string', file, `a \`uses\` in ${where} is not text`);
  return [map.get('uses')];
}

/** Every `uses` under `jobs` (each job and step) or under an action's `runs`. One that stands elsewhere is an error. */
function usesOf(text, file = WORKFLOW) {
  const isAction = ACTION_FILE.test(file);
  const root = mapOf(parse(text, file), file, isAction ? 'the action' : 'the workflow');
  const part = isAction ? '`runs`' : '`jobs`';
  const map = mapOf(root.get(isAction ? 'runs' : 'jobs'), file, part);
  const standing = usesKeys(isAction ? Object.fromEntries(map) : [...map.values()], file, part);
  const found = [];
  if (isAction) {
    const steps = map.has('steps') ? stepsOf(map.get('steps'), file, '`steps`', part) : [];
    found.push(...steps.flatMap(step => usesIn(step, file, part)));
  } else {
    [...map.values()].forEach((value, j) => {
      const job = mapOf(value, file, `job ${j + 1}`);
      const steps = job.has('steps') ? stepsOf(job.get('steps'), file, '`steps`', `job ${j + 1}`) : [];
      found.push(...[job, ...steps].flatMap(entry => usesIn(entry, file, `job ${j + 1}`)));
    });
  }
  need(found.length === standing, file, 'a `uses` stands where this test does not read it');
  // An action's `image` is always judged, so that a Dockerfile is refused like a tag.
  return isAction && map.has('image') ? [...found, String(map.get('image'))] : found;
}

// Only `owner/repo@<full commit id>` or a docker image by digest passes. A local `./…` path passes only when the
// file it names is in this repository, and that file is then read by the same rule.
const PINNED = /^(?:[\w.-]+\/[\w./-]+@[0-9a-f]{40}|docker:\/\/[^\s@]+@sha256:[0-9a-f]{64})$/;

// The deploy holds the deploy tokens, so it has a stricter rule of its own: an outside action by full id and
// nothing else, so no local path and no docker image.
const BY_ID = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const deployRefuses = text => usesOf(text).filter(uses => !BY_ID.test(uses));

/** The file a local `uses` names (a reusable workflow or an action folder), or undefined. */
function localFile(uses, has) {
  const path = posix.normalize(uses.slice(2) || '.');
  if (path === '..' || path.startsWith('../')) return undefined;
  const candidates = /\.ya?ml$/.test(path)
    ? [path]
    : [posix.join(path, 'action.yml'), posix.join(path, 'action.yaml')];
  return candidates.find(has);
}

/** Reads `files` and every local file they use; returns what is refused. */
function refused(files, load = read, has = exists) {
  const queue = [...files];
  const seen = new Set();
  const bad = [];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const uses of usesOf(load(file), file)) {
      const local = uses.startsWith('./');
      const target = local ? localFile(uses, has) : undefined;
      if (target) queue.push(target);
      else if (local || !PINNED.test(uses)) bad.push({ file, uses });
    }
  }
  return bad;
}

/** Every image a workflow runs: the `container` of each job (text, or `image`) and each service's `image`. */
function imagesOf(text, file = WORKFLOW) {
  const workflow = mapOf(parse(text, file), file, 'the workflow');
  const jobs = mapOf(workflow.get('jobs'), file, '`jobs`');
  const imageIn = (value, where) => {
    const image = mapOf(value, file, where).get('image');
    need(typeof image === 'string', file, `${where} has no image as text`);
    return image;
  };
  return [...jobs.values()].flatMap((value, j) => {
    const job = mapOf(value, file, `job ${j + 1}`);
    const services = job.has('services')
      ? [...mapOf(job.get('services'), file, `\`services\` of job ${j + 1}`).values()]
      : [];
    const container = job.get('container');
    return [
      ...(!job.has('container') ? []
        : [typeof container === 'string' ? container : imageIn(container, `\`container\` of job ${j + 1}`)]),
      ...services.map((service, s) => imageIn(service, `service ${s + 1} of job ${j + 1}`)),
    ];
  });
}

// An image passes only with a full digest. An expression cannot: none of its characters are allowed.
const IMAGE_BY_DIGEST = /^[\w.-]+(?::\d+)?(?:\/[\w.-]+)*(?::[\w.-]+)?@sha256:[0-9a-f]{64}$/;

// Once a digest is there it alone decides what runs, and the tag is only a label. So each tag in use stands here
// with the digest it named in the registry: a tag that moves up without its digest is refused.
// Raising a tag: ask the registry for its digest with this request, and compare the answer with the entry here; no
// test can do that. Put the new tag in place of <tag>; the answer is the `docker-content-digest` header.
// curl -s -I -H Accept:application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json https://mcr.microsoft.com/v2/playwright/manifests/<tag>
const IMAGE_DIGESTS = {
  'mcr.microsoft.com/playwright:v1.58.1-jammy': 'sha256:1b52a0833ae13c3bb16f728eec5f9216db29f3cd5eec21a9cbd33e7623723c0e',
};

/** The images of the workflows in `files` that are not pinned by digest. */
const refusedImages = (files, load = read) => files
  .filter(file => !ACTION_FILE.test(file))
  .flatMap(file => imagesOf(load(file), file)
    .filter(image => !IMAGE_BY_DIGEST.test(image))
    .map(image => ({ file, uses: image })));

/** The images whose digest is not the listed one for their tag. */
const unlisted = images => images.filter(image => {
  const [name, digest] = image.split('@');
  return IMAGE_DIGESTS[name] !== digest;
});

/** A made-up tree for the samples below; its first file is the one that is read first. */
const inTree = tree => refused([Object.keys(tree)[0]], path => tree[path], path => Object.hasOwn(tree, path));
const unpinned = (text, file = 'sample.yml') => inTree({ [file]: text }).map(({ uses }) => uses);

const yamlFiles = dir => (exists(dir) ? readdirSync(join(ROOT, dir), { recursive: true }) : [])
  .map(name => `${dir}/${name}`)
  .filter(name => /\.ya?ml(?:\.disabled)?$/.test(name));

const FILES = [
  ...yamlFiles('.github/workflows'),
  ...yamlFiles('.github/actions').filter(name => ACTION_FILE.test(name)),
];

// A deliberate exception is `'<file> <uses>': '<why>'`. There is none.
const EXCEPTIONS = {};
const nameOf = ({ file, uses }) => `${file} ${uses}`;

/** `uses:` lines whose full-id pin does not say which release it is. */
const uncommented = text => text.split('\n')
  .filter(line => /^\s*(?:- )?uses:/i.test(line))
  .filter(line => !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line));

const fixture = uses => `jobs:\n  deploy:\n    steps:\n      - uses: ${uses}\n`;
const inJob = body => `jobs:\n  deploy:\n${body}`;
const PIN = `o/r@${'a'.repeat(40)}`;

/** The message of the error that reading `text` as `file` throws, or an empty text. */
function refusal(text, file = 'made-up.yml') {
  try {
    usesOf(text, file);
  } catch (error) {
    return error.message;
  }
  return '';
}

describe('workflows and local actions: outside actions are pinned', () => {
  it('has workflows and outside actions to check', () => {
    expect(FILES).toContain(WORKFLOW);
    expect(FILES).toContain('.github/workflows/ci.yml');
    expect(usesOf(source).length).toBeGreaterThan(0);
  });

  it('names every outside action by its full commit id', () => {
    expect(refused(FILES).filter(bad => !Object.hasOwn(EXCEPTIONS, nameOf(bad)))).toEqual([]);
  });

  it('names every container and service image by its digest', () => {
    expect(refusedImages(FILES).filter(bad => !Object.hasOwn(EXCEPTIONS, nameOf(bad)))).toEqual([]);
  });

  it('has each image tag with the digest listed for it', () => {
    const images = FILES.filter(file => !ACTION_FILE.test(file)).flatMap(file => imagesOf(read(file), file));
    expect(images.length).toBeGreaterThan(0);
    expect(unlisted(images)).toEqual([]);
  });

  const DIGEST = `sha256:${'b'.repeat(64)}`;
  const jobImages = body => imagesOf(inJob(body), 'made-up.yml');
  const badImages = body => refusedImages(['made-up.yml'], () => inJob(body)).map(({ uses }) => uses);

  it.each([
    ['a container as text', image => `    container: ${image}\n`],
    ['a container with `image`', image => `    container:\n      image: ${image}\n`],
    ['a service', image => `    services:\n      db:\n        image: ${image}\n`],
    ['keys in another case', image => `    Services:\n      db:\n        Image: ${image}\n`],
  ])('reads %s', (_label, body) => {
    expect(badImages(body('postgres:16'))).toEqual(['postgres:16']);
    expect(badImages(body(`postgres:16@${DIGEST}`))).toEqual([]);
    expect(badImages(body(`ghcr.io/o/r@${DIGEST}`))).toEqual([]);
  });

  it.each([
    'alpine',
    'alpine:latest',
    `alpine:3@sha256:${'b'.repeat(63)}`,
    'alpine:3@sha256:bbbbbbb',
    '${{ matrix.image }}',
    `\${{ vars.IMAGE }}@${DIGEST}`,
    `alpine:\${{ vars.TAG }}@${DIGEST}`,
  ])('refuses the image %s', image => {
    expect(badImages(`    container:\n      image: ${image}\n`)).toEqual([image]);
  });

  it('refuses a tag that is not listed with its digest', () => {
    const [name, digest] = Object.entries(IMAGE_DIGESTS)[0];
    expect(unlisted([`${name}@${digest}`])).toEqual([]);
    expect(unlisted([`${name}-next@${digest}`])).toHaveLength(1);
    expect(unlisted([`${name}@${DIGEST}`])).toHaveLength(1);
  });

  it('has no image where a job names none', () => {
    expect(jobImages('    runs-on: ubuntu-latest\n')).toEqual([]);
  });

  it.each([
    ['a container that is a list', '    container: [a]\n', '`container` of job 1 is not a map'],
    ['a null container', '    container:\n', '`container` of job 1 is not a map'],
    ['a container with no image', '    container:\n      options: x\n', '`container` of job 1 has no image as text'],
    ['services from an expression', '    services: ${{ fromJSON(vars.S) }}\n', '`services` of job 1 is not a map'],
    ['a service that is text', '    services:\n      db: postgres:16\n', 'service 1 of job 1 is not a map'],
    ['a service with no image', '    services:\n      db:\n        ports: [1]\n', 'service 1 of job 1 has no image as text'],
  ])('refuses to read %s', (_label, body, what) => {
    expect(() => jobImages(body)).toThrow(`made-up.yml: ${what}`);
  });

  it.each([
    ['a quoted value with blanks', '    services:\n      db: "made up value"\n'],
    ['a lowercase name', '    services:\n      made_up_password: hunter-made-up\n'],
    ['a value over several lines', '    services: |\n      made up line one\n      made up line two\n'],
    ['a value cut short', '    container: [made-up-tok\n      ]\n'],
  ])('puts nothing from the file in an image message: %s', (_label, body) => {
    let message = '';
    try {
      jobImages(body);
    } catch (error) {
      message = error.message;
    }
    expect(message).not.toBe('');
    expect(message).not.toMatch(/made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter/i);
  });

  it('keeps no exception without a reason or without a use', () => {
    const found = [...refused(FILES), ...refusedImages(FILES)].map(nameOf);
    for (const [key, why] of Object.entries(EXCEPTIONS)) {
      expect(found).toContain(key);
      expect(why.trim()).not.toBe('');
    }
  });

  it('takes only actions named by id in the deploy', () => {
    expect(deployRefuses(source)).toEqual([]);
  });

  it.each([
    ['a local action, step in flow style', '- { uses: ./.github/actions/x }', './.github/actions/x'],
    ['a local action, quoted key', '- "uses": ./.github/actions/x', './.github/actions/x'],
    ['a docker image by digest', `- { uses: "docker://alpine@sha256:${'b'.repeat(64)}" }`, `docker://alpine@sha256:${'b'.repeat(64)}`],
    ['a local action, plain style', '- uses: ./.github/actions/x', './.github/actions/x'],
  ])('refuses in the deploy %s', (_label, step, uses) => {
    expect(deployRefuses(inJob(`    steps:\n      ${step}\n`))).toEqual([uses]);
  });

  it.each(['Dockerfile', './Dockerfile', 'docker://alpine:3'])('refuses an action that runs the image %s', image => {
    expect(inTree({
      'w.yml': fixture('./.github/actions/x'),
      '.github/actions/x/action.yml': `runs:\n  using: docker\n  image: ${image}\n`,
    })).toEqual([{ file: '.github/actions/x/action.yml', uses: image }]);
  });

  it('passes an action that runs an image by digest', () => {
    expect(unpinned(`runs:\n  using: docker\n  image: docker://alpine@sha256:${'b'.repeat(64)}\n`, 'a/action.yml')).toEqual([]);
  });

  it('says which release each commit id of the deploy is', () => {
    expect(uncommented(source)).toEqual([]);
  });

  it.each([
    'actions/checkout@v4',
    'actions/checkout@main',
    'actions/checkout@11d5960',
    'actions/checkout',
    'docker://alpine:3',
    './.github/actions/local',
    './../outside',
    'some-org/repo/.github/workflows/x.yml@v1',
  ])('refuses %s', uses => {
    expect(unpinned(fixture(uses))).toEqual([uses]);
  });

  it.each([PIN, `docker://alpine@sha256:${'b'.repeat(64)}`])('passes %s', uses => {
    expect(unpinned(fixture(uses))).toEqual([]);
  });

  it('reads what a local action or workflow uses', () => {
    expect(inTree({
      'w.yml': fixture('./.github/actions/local'),
      '.github/actions/local/action.yml': 'runs:\n  using: composite\n  steps:\n    - uses: actions/checkout@v4\n',
    })).toEqual([{ file: '.github/actions/local/action.yml', uses: 'actions/checkout@v4' }]);
    expect(inTree({
      'w.yml': 'jobs:\n  call:\n    uses: ./x.yml\n',
      'x.yml': fixture('actions/checkout@v4'),
    })).toEqual([{ file: 'x.yml', uses: 'actions/checkout@v4' }]);
    expect(unpinned('runs:\n  using: docker\n  image: docker://alpine:3\n', 'a/action.yml'))
      .toEqual(['docker://alpine:3']);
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
    ['broken YAML', 'jobs: [\n', 'is not valid YAML'],
  ])('refuses to read %s, and names the file', (_label, text, what) => {
    expect(refusal(text)).toBe(`made-up.yml: ${what}`);
  });

  it.each([
    ['no runs', 'name: x\n', '`runs` is not a map'],
    ['steps as text', 'runs:\n  steps: x\n', '`steps` of `runs` is not a list'],
    ['a uses that is a number', 'runs:\n  steps:\n    - uses: 4\n', 'a `uses` in `runs` is not text'],
  ])('refuses to read an action with %s', (_label, text, what) => {
    expect(refusal(text, 'a/action.yml')).toBe(`a/action.yml: ${what}`);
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
    ['broken YAML with a quoted value', 'env:\n  TOKEN: "made up value\n'],
    ['broken YAML with a lowercase name', 'made_up_password: hunter-made-up: x\n'],
  ])('puts nothing from the file in the message: %s', (_label, text) => {
    expect(refusal(text)).not.toBe('');
    expect(refusal(text)).not.toMatch(/made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter/i);
  });
});
