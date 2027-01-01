// @vitest-environment node
// Card 3810: every action from outside is named by its full commit id, in every workflow and local action.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import { workflowCommands } from '../ci/workflow-commands.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(ROOT, path), 'utf8');
const exists = path => existsSync(join(ROOT, path));

// @repo-scanning-test scope=full: reads every workflow and local action file (see scripts/lib/repo-scan-tests.mjs)
const WORKFLOW = '.github/workflows/deploy.yml';
const source = read(WORKFLOW);
const ACTION_FILE = /(?:^|\/)action\.ya?ml$/;
// Whatever its name or ending, a file under `.github/workflows/` is read as a workflow.
const isActionFile = file => !file.startsWith('.github/workflows/') && ACTION_FILE.test(file);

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

/** The YAML of a file, as plain data only: a tag that builds a function is refused. The parser's own message quotes the file, so it is not passed on. */
function parse(text, file) {
  try {
    return yaml.safeLoad(text);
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
  const isAction = isActionFile(file);
  const root = mapOf(parse(text, file), file, isAction ? 'the action' : 'the workflow');
  // A folder with an `action.yml` can be used as an action wherever it lies, so `runs` may not go unread.
  need(isAction || !root.has('runs'), file, 'a workflow has `runs`');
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
  if (!isAction || !map.has('image')) return found;
  need(typeof map.get('image') === 'string', file, 'the `image` of the action is not text');
  return [...found, map.get('image')];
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
  .filter(file => !isActionFile(file))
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

const filesIn = dir => (exists(dir) ? readdirSync(join(ROOT, dir), { recursive: true }) : [])
  .map(name => `${dir}/${name}`)
  .filter(name => !statSync(join(ROOT, name)).isDirectory());

const FILES = [
  ...filesIn('.github/workflows'),
  ...filesIn('.github/actions').filter(name => ACTION_FILE.test(name)),
];

// A deliberate exception is `'<file> <uses>': '<why>'`. There is none.
const EXCEPTIONS = {};
const nameOf = ({ file, uses }) => `${file} ${uses}`;

/** `uses:` lines whose full-id pin does not say which release it is. */
const uncommented = text => text.split('\n')
  .filter(line => /^\s*(?:- )?uses:/i.test(line))
  .filter(line => !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line));

// Every outside action in use, with the release its id is. A made-up id, a fork's id or another action's id is not
// here. Raising or adding one: ask the action's own repository for the id of the release with this request, and
// compare the answer with the entry here; no test can do that. Put the names in place of <owner>/<repo> and <release>;
// the answer is the id.
// curl -s -H Accept:application/vnd.github.sha https://api.github.com/repos/<owner>/<repo>/commits/refs/tags/<release>
const ACTIONS = [
  ['actions/checkout', '11d5960a326750d5838078e36cf38b85af677262', 'v4.4.0'],
  ['actions/checkout', '11bd71901bbe5b1630ceea73d27597364c9af683', 'v4.2.2'],
  ['actions/create-github-app-token', 'a8d616148505b5069dccd32f177bb87d7f39123b', 'v2.1.1'],
  ['actions/download-artifact', 'd3f86a106a0bac45b974a628896c90dbdf5c8093', 'v4.3.0'],
  ['actions/github-script', 'f28e40c7f34bde8b3046d885e986cb6290c5673b', 'v7.1.0'],
  ['actions/setup-node', '49933ea5288caeca8642d1e84afbd3f7d6820020', 'v4.4.0'],
  ['actions/upload-artifact', 'ea165f8d65b6e75b540449e92b4886f43607fa02', 'v4.6.2'],
  ['cloudflare/wrangler-action', '9acf94ace14e7dc412b076f2c5c20b8ce93c79cd', 'v3.15.0'],
  ['contributor-assistant/github-action', 'ca4a40a7d1004f18d9960b404b97e5f30a505a08', 'v2.6.1'],
  ['googleapis/release-please-action', '5c625bfb5d1ff62eadeeb3772007f7f66fdcf071', 'v4.4.1'],
  ['peter-evans/create-pull-request', '22a9089034f40e5a961c8808d113e2c98fb63676', 'v7.0.11'],
];

// Lines whose comment is not `# <release>` today: a shorter version, or none. Keyed by `<file> <uses>`.
const OTHER_COMMENTS = {
  '.github/workflows/ci-timings-refresh.yml actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683': '# v4',
  '.github/workflows/ci-timings-refresh.yml actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02': '# v4',
  '.github/workflows/ci-timings-refresh.yml actions/create-github-app-token@a8d616148505b5069dccd32f177bb87d7f39123b': '# v2',
  '.github/workflows/ci-timings-refresh.yml actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093': '# v4',
  '.github/workflows/drain-verdict.yml actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683': '',
  '.github/workflows/drain-verdict.yml actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02': '',
  '.github/workflows/update-visual-baselines.yml peter-evans/create-pull-request@22a9089034f40e5a961c8808d113e2c98fb63676': '# v7',
};

/**
 * Reads one file's text once and gives, for a value, the 1-based lines that name `uses`, `image` or `container` and
 * hold it as a whole word, comments left out. A value with blanks, quotes or brackets is no word: then those that hold it
 * at all. If none does, the first line that holds it, or `?`.
 */
function lineIndex(text) {
  const lines = text.split('\n');
  const named = new Map();
  const naming = [];
  lines.forEach((line, n) => {
    // A quoted value stays whole, also with a `#` in it; only a `#` outside quotes starts a comment.
    const code = line.replace(/(?<=^|[\s[{,:])("(?:\\.|[^"\\])*"|'(?:''|[^'])*')|(^|\s)#.*$/g, (_, quoted) => quoted ?? '');
    if (!/(?:uses|image|container)["']?\s*:/i.test(code)) return;
    naming.push([code, n + 1]);
    for (const word of new Set(code.split(/[\s"',{}[\]]+/))) {
      if (!named.has(word)) named.set(word, []);
      named.get(word).push(n + 1);
    }
  });
  return value => {
    if (!value) return ['?'];
    if (named.has(value)) return named.get(value);
    const holding = /[\s"',{}[\]]/.test(value) ? naming.filter(([code]) => code.includes(value)).map(([, n]) => n) : [];
    if (holding.length) return holding;
    const first = lines.findIndex(line => line.includes(value));
    return [first >= 0 ? first + 1 : '?'];
  };
}

// What a failing test prints: file, line and kind. Never the value, which may hold anything a file holds.
// Each file is read once and each of its values looked up once, so N equal steps give N messages, not N times N.
function told(list, kind, load = read, indexOf = lineIndex) {
  const values = new Map();
  for (const { file, uses } of list) values.set(file, (values.get(file) ?? new Set()).add(uses));
  return [...new Set([...values].flatMap(([file, found]) => {
    const linesOf = indexOf(load(file));
    return [...found].flatMap(uses => linesOf(uses)).map(line => `${file}:${line}: ${kind}`);
  }))];
}
const NOT_PINNED = 'not pinned by a full commit id or digest, or a local path with no file to read';

/** The lines of `uncommented`, as `told` puts them. */
const uncommentedAt = (text, file) => text.split('\n').flatMap((line, n) => (uncommented(line).length
  ? [`${file}:${n + 1}: a commit id without its release comment`] : []));

/** A `uses:` line that names an action by id: its comment or an empty text, and its number. */
const linePins = text => text.split('\n').flatMap((line, n) => {
  const match = /^\s*(?:- )?uses:[ \t]+(\S+)(?:[ \t]+(#.*?))?\s*$/i.exec(line);
  return match && BY_ID.test(match[1]) ? [{ uses: match[1], comment: match[2] ?? '', line: n + 1 }] : [];
});

/** What differs between the list and the files that `refused` reads, in both directions. */
function unlistedPins(files, load = read, has = exists, actions = ACTIONS, comments = OTHER_COMMENTS) {
  const texts = new Map();
  refused(files, file => texts.set(file, load(file)).get(file), has);
  const releases = new Map(actions.map(([action, id, release]) => [`${action}@${id}`, release]));
  const used = new Set();
  const bad = [];
  for (const [file, text] of texts) {
    const pins = usesOf(text, file).filter(uses => BY_ID.test(uses));
    const lines = linePins(text);
    // Each id on a plain line is renamed and the file is read again: a use that keeps its id came from no such line,
    // whatever another line that only looks like one says.
    const plain = new Set(lines.map(({ line }) => line));
    const marked = text.split('\n')
      .map((line, n) => (plain.has(n + 1) ? line.replace(/@[0-9a-f]{40}/, `@line-${n}`) : line)).join('\n');
    const elsewhere = new Set(usesOf(marked, file));
    const linesOf = lineIndex(text);
    const markedLinesOf = lineIndex(marked);
    for (const uses of new Set(pins)) {
      const name = nameOf({ file, uses });
      if (!releases.has(uses)) {
        bad.push(...linesOf(uses).map(line => `${file}:${line}: not in the list ACTIONS`));
        continue;
      }
      used.add(uses);
      const own = lines.filter(line => line.uses === uses);
      // Flow style, a quoted key or an alias would leave a use whose comment is never compared.
      if (elsewhere.has(uses) || own.length !== pins.filter(pin => pin === uses).length) {
        // A use elsewhere keeps its id in `marked`. Where only the count differs, the plain lines are the lead.
        const where = elsewhere.has(uses) ? markedLinesOf(uses) : own.map(({ line }) => line);
        bad.push(...where.map(line => `${file}:${line}: not one plain line for each use`));
      }
      const listed = Object.hasOwn(comments, name);
      const expected = listed ? comments[name] : `# ${releases.get(uses)}`;
      for (const { line, comment } of own) {
        if (comment !== expected) bad.push(`${file}:${line}: the comment is not the listed one`);
        else if (listed) used.add(name);
      }
    }
  }
  const unused = [...releases.keys(), ...Object.keys(comments)].filter(key => !used.has(key));
  return [...bad, ...unused.map(key => `${key}: listed, not used`)];
}

// The rights GitHub names in a `permissions` block. Any other key is text of the file.
const RIGHT_NAMES = [
  'actions', 'artifact-metadata', 'attestations', 'checks', 'contents', 'deployments', 'discussions', 'id-token',
  'issues', 'models', 'packages', 'pages', 'pull-requests', 'repository-projects', 'security-events', 'statuses',
  'vulnerability-alerts',
];

/** The rights of a `permissions` value. A word that is no right comes out as `?`, so no other text of a file does. */
function rightsIn(value, file, where) {
  const known = (text, words) => (words.includes(text) ? text : '?');
  if (typeof value === 'string') return known(value, ['read-all', 'write-all']);
  return Object.fromEntries([...mapOf(value, file, `\`permissions\` of ${where}`)]
    .map(([key, right]) => [known(key, RIGHT_NAMES), known(right, ['read', 'write', 'none'])]));
}

/** Every key and value of a part, as the text it is. JSON would turn a line break into the letters `\n`. */
const textsIn = value => (value !== null && typeof value === 'object'
  ? Object.entries(value).flatMap(([key, entry]) => [key, ...textsIn(entry)]) : [String(value)]);

// One expression. Quoted text is taken whole, so that a `}}` inside quotes does not end it.
const EXPRESSION = /\$\{\{(?:'[^']*'|[^'])*?\}\}/g;

// The run's own token: `github.token`, or a mention of `github` that is not of one of its other parts, as
// `github['token']` or `toJSON(github)`. Quoted text is left out first.
const RUN_TOKEN = /(?<![.\w-])github\b(?!\s*\.\s*(?!token\b)[\w-])/i;

/**
 * The names of the secrets the expressions of a part mention; `?` for a mention that names none, as `toJSON`, and
 * `github.token` for the run's own token.
 */
const secretsIn = value => [...new Set(textsIn(value)
  .flatMap(text => text.match(EXPRESSION) ?? [])
  .flatMap(expression => [
    ...[...expression.matchAll(/\bsecrets\b(?:\s*\.\s*([\w-]+))?/gi)].map(match => match[1] ?? '?'),
    ...(RUN_TOKEN.test(expression.replace(/'[^']*'/g, '')) ? ['github.token'] : []),
  ]))].sort();

// The events GitHub can start a workflow on. Any other word is text of the file.
const EVENT_NAMES = [
  'branch_protection_rule', 'check_run', 'check_suite', 'create', 'delete', 'deployment', 'deployment_status',
  'discussion', 'discussion_comment', 'fork', 'gollum', 'image_version', 'issue_comment', 'issues', 'label',
  'merge_group', 'milestone', 'page_build', 'public', 'pull_request', 'pull_request_review',
  'pull_request_review_comment', 'pull_request_target', 'push', 'registry_package', 'release', 'repository_dispatch',
  'schedule', 'status', 'watch', 'workflow_call', 'workflow_dispatch', 'workflow_run',
];

// The keys of a trigger that say when it starts.
const FILTERS = ['branches', 'branches-ignore', 'tags', 'tags-ignore', 'paths', 'paths-ignore', 'types', 'workflows', 'cron'];
// What a trigger declares for its caller. These do not change when it starts.
const DECLARED = ['inputs', 'secrets', 'outputs'];
const filterName = key => (FILTERS.includes(key) ? key : '?');

/** The filters of one trigger, as written. A key that is not known comes out as `?`. */
function filtersIn(value) {
  // A schedule is a list of entries; the values of each key are read together.
  if (Array.isArray(value)) {
    const keys = [...new Set(value.flatMap(entry => Object.keys(entry ?? {})))];
    return Object.fromEntries(keys.map(key => [filterName(key), value.map(entry => entry?.[key])]));
  }
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object') return { '?': value };
  return Object.fromEntries(Object.entries(value).filter(([key]) => !DECLARED.includes(key))
    .map(([key, filter]) => [filterName(key), filter]));
}

/** Each event that starts a workflow, with its filters. A word that is no event comes out as `?`. */
function triggersIn(on) {
  const entries = typeof on === 'string' ? [[on]] : Array.isArray(on) ? on.map(name => [name]) : Object.entries(on ?? {});
  return Object.fromEntries(entries.map(([name, value]) => [EVENT_NAMES.includes(name) ? name : '?', filtersIn(value)])
    .sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * One line for each filter of a trigger that is not as `listed` has it. It prints the values of `listed` only, which are
 * written in this file; of the values of the workflow it says how many are new.
 */
function triggerDiff(found, listed, file) {
  return Object.keys(listed).filter(event => Object.hasOwn(found, event)).flatMap(event => {
    const has = found[event];
    const says = listed[event];
    // One value written as a string counts like a list of that one.
    const listOf = value => [value].flat();
    return [...new Set([...Object.keys(says), ...Object.keys(has)])]
      .filter(key => !Object.hasOwn(has, key) || !Object.hasOwn(says, key)
        || !isDeepStrictEqual(listOf(has[key]), listOf(says[key])))
      .map(key => {
        const at = `${file} ${event} \`${key}\``;
        if (!Object.hasOwn(says, key)) return `${at}: added; RIGHTS has no such filter`;
        if (!Object.hasOwn(has, key)) return `${at}: taken out; RIGHTS says ${JSON.stringify(says[key])}`;
        const values = listOf(has[key]);
        const listedValues = listOf(says[key]);
        const added = values.filter(value => !listedValues.includes(value)).length;
        const gone = listedValues.filter(value => !values.includes(value));
        const how = added || gone.length
          ? `${added} new, gone ${JSON.stringify(gone)}` : 'the same values in another order or form';
        return `${at}: changed (${how}); RIGHTS says ${JSON.stringify(says[key])}`;
      });
  });
}

/** What a step is called here: its `name`, else its action without the pin, else the first line of its script. */
function describedAs(step) {
  if (step.has('name')) return String(step.get('name'));
  if (step.has('uses')) return String(step.get('uses')).split('@')[0];
  return String(step.get('run') ?? 'a step').trim().split('\n')[0];
}

const numbered = (_step, s) => `step ${s + 1}`;

/** The secrets each step of a job names, by the step's description. A second step of the same one gets a number. */
function stepSecrets(job, file, where, label) {
  // A Map, as the descriptions are text of the file: in a plain object `__proto__` would not become a key.
  const found = new Map();
  const steps = job.has('steps') ? stepsOf(job.get('steps'), file, '`steps`', where) : [];
  steps.forEach((step, s) => {
    // The steps under `parallel` are read on their own.
    const names = secretsIn([...step].filter(([key]) => key !== 'parallel'));
    if (names.length === 0) return;
    const described = label(step, s);
    let key = described;
    for (let n = 2; found.has(key); n += 1) key = `${described} (${n})`;
    found.set(key, names);
  });
  return Object.fromEntries(found);
}

/**
 * What starts a workflow, the rights and secrets that stand for all its jobs, and what each job adds: the secrets it
 * names outside its steps, and those each step names. `label` says what a step is called.
 */
function rightsOf(text, file, label = describedAs) {
  const root = mapOf(parse(text, file), file, 'the workflow');
  usesKeys(Object.fromEntries(root), file, 'the workflow'); // refuses a part that holds itself
  const holds = (map, outside, where) => ({
    permissions: map.has('permissions') ? rightsIn(map.get('permissions'), file, where) : 'no block',
    // `secrets: inherit` on a call has no expression and hands on every secret.
    secrets: typeof map.get('secrets') === 'string' ? ['?', ...secretsIn(outside)] : secretsIn(outside),
    // A job that calls another workflow. Which one is held by `ACTIONS`, or that file has its own entry.
    ...(map.has('uses') ? { calls: true } : {}),
  });
  const holdsJob = (value, where) => {
    const map = mapOf(value, file, where);
    const steps = stepSecrets(map, file, where, label);
    return {
      ...holds(map, [...map].filter(([key]) => key !== 'steps'), where),
      ...(Object.keys(steps).length ? { steps } : {}),
    };
  };
  return {
    triggers: triggersIn(root.get('on')),
    // `on` only declares which secrets a caller may pass; every other key outside `jobs` reaches every job.
    workflow: holds(root, [...root].filter(([key]) => key !== 'jobs' && key !== 'on'), 'the workflow'),
    // A job that `RIGHTS` does not name for this file is told by its number: its id may be any text of the file.
    jobs: Object.fromEntries([...mapOf(root.get('jobs'), file, '`jobs`')].map(([id, value], j) => [
      Object.hasOwn(RIGHTS, file) && Object.hasOwn(RIGHTS[file].jobs, id) ? id : `job ${j + 1}`,
      holdsJob(value, `job ${j + 1}`),
    ])),
  };
}

// What every file under `.github/workflows` holds today: what starts it and on which branches, tags, paths and types,
// what its token may do and which secrets it names, for the workflow, for each job and for each step. A job with `no block` gets the workflow's rights; a
// workflow with `no block` gets the repository's default. A new file, job or trigger, a changed filter, a wider right, one more secret,
// or one more step that names a secret needs a change here, where a reviewer sees it.
const job = (permissions, ...secrets) => ({ permissions, secrets });
const OWN = job('no block');
/** A job whose secrets are named in its steps: `used` holds the names of each step, by its description. */
const inSteps = (used, permissions = 'no block') => ({ ...job(permissions), steps: used });
const SIBLING = 'Checkout FUI (sibling)';
const FUI = inSteps({ [SIBLING]: ['FUI_READ_TOKEN'] });
const W = '.github/workflows/';
const RIGHTS = {
  [`${W}apply-review-request.yml`]: {
    triggers: { push: { branches: ['ops/review-requests'], paths: ['ops/review-requests/*.json'] } },
    workflow: job({ contents: 'write', issues: 'write', 'pull-requests': 'write' }),
    jobs: {
      apply: inSteps({
        'Collect the requests THIS push added': ['GITHUB_TOKEN'], 'Apply each request': ['GITHUB_TOKEN'],
      }),
    },
  },
  [`${W}cache-hygiene.yml`]: {
    triggers: { schedule: { cron: ['17 5 * * *'] }, workflow_dispatch: {} },
    workflow: job({ actions: 'write', contents: 'read', 'pull-requests': 'read' }),
    jobs: { prune: inSteps({ 'Prune caches': ['github.token'] }) },
  },
  [`${W}ci-self.yml`]: {
    triggers: { workflow_dispatch: {} },
    workflow: job({ actions: 'read', contents: 'read', 'pull-requests': 'read' }),
    jobs: { self: { ...job('no block', 'FUI_READ_TOKEN'), calls: true }, 'pnpm-rehearsal': OWN },
  },
  [`${W}ci-timings-refresh.yml`]: {
    triggers: { schedule: { cron: ['23 6 * * 1'] }, workflow_dispatch: {} },
    workflow: job({ actions: 'read', contents: 'read' }),
    jobs: {
      measure: inSteps({ 'Refresh from the latest successful main CI push': ['github.token'] }),
      publish: inSteps({
        'Mint publication token (GitHub App)': ['WE_APP_PRIVATE_KEY'],
        'Inspect publication evidence': ['github.token'],
      }, { actions: 'read', contents: 'read' }),
    },
  },
  [`${W}ci.yml`]: {
    triggers: {
      merge_group: {}, pull_request: { branches: ['main', 'lane/**'] }, push: { branches: ['main'] },
      workflow_call: {}, workflow_dispatch: {},
    },
    workflow: job({ contents: 'read' }),
    jobs: {
      changes: inSteps({
        'Reuse the merge-queue result for this exact sha (main push only)': ['github.token'],
        'Enforce bot-owned test timings': ['github.token'],
      }, { contents: 'read', 'pull-requests': 'read', actions: 'read' }),
      standards: FUI,
      'test-shard': FUI,
      'spec-tests': FUI,
      'coverage-merge': OWN,
      'host-paths': OWN,
      test: job({ actions: 'read' }),
      'integration-part': FUI,
      integration: OWN,
      'daemon-soak-scope': OWN,
      'soak-shard': OWN,
      'daemon-soak': OWN,
      smoke: FUI,
      visual: FUI,
    },
  },
  // Not run by GitHub under this name. Listed so that its content is still known.
  [`${W}cla.yml.disabled`]: {
    triggers: {
      issue_comment: { types: ['created'] }, pull_request_target: { types: ['opened', 'closed', 'synchronize'] },
    },
    workflow: job({ actions: 'write', contents: 'write', 'pull-requests': 'write', statuses: 'write' }),
    jobs: { cla: inSteps({ 'CLA Assistant': ['GITHUB_TOKEN'] }) },
  },
  [`${W}codex-sandbox-proof.yml`]: {
    triggers: { workflow_dispatch: {} }, workflow: job({ contents: 'read' }), jobs: { proof: FUI },
  },
  [WORKFLOW]: {
    triggers: {
      workflow_dispatch: {}, workflow_run: { workflows: ['CI'], branches: ['main'], types: ['completed'] },
    },
    workflow: job({ contents: 'read', checks: 'read', statuses: 'read' }),
    jobs: {
      deploy: inSteps({
        'Refuse an unverified SHA': ['github.token'],
        [SIBLING]: ['FUI_READ_TOKEN'],
        'Deploy Worker + assets': ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
      }),
    },
  },
  [`${W}drain-verdict.yml`]: {
    triggers: { workflow_dispatch: {} },
    workflow: job({ checks: 'read', contents: 'read', 'pull-requests': 'read', statuses: 'read' }, 'github.token'),
    jobs: { classify: OWN },
  },
  [`${W}live-tests.yml`]: {
    triggers: { schedule: { cron: ['23 */6 * * *'] }, workflow_dispatch: {} },
    workflow: job({ contents: 'read', issues: 'write' }),
    jobs: {
      live: inSteps({
        'Live suite': ['github.token'],
        'Report a failure as a health smell (never fails the workflow)': ['github.token'],
      }),
    },
  },
  [`${W}merge-gate.yml`]: {
    triggers: {
      merge_group: {}, workflow_dispatch: {},
      pull_request_target: { branches: ['main'], types: ['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled'] },
    },
    workflow: job({ actions: 'read', checks: 'read', contents: 'read', 'pull-requests': 'read', statuses: 'read' }),
    jobs: { 'merge-gate': inSteps({ 'Evaluate the drain\'s merge gates': ['github.token'] }) },
  },
  [`${W}publish-contracts.yml`]: {
    triggers: { workflow_dispatch: {} },
    workflow: job({}),
    jobs: {
      expected: inSteps({ 'Say which version this release is': ['github.token'] },
        { contents: 'read' }),
      check: job({ contents: 'read' }),
      pack: job({ contents: 'read' }),
      publish: inSteps({ Publish: ['NPM_TOKEN'] }, { 'id-token': 'write' }),
    },
  },
  [`${W}release-please.yml`]: {
    triggers: { push: { branches: ['main'] } },
    workflow: job({}),
    jobs: {
      'release-please': job({ contents: 'write', 'pull-requests': 'write' }),
    },
  },
  [`${W}review-gate.yml`]: {
    triggers: { pull_request: { branches: ['main'], types: ['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled'] } }, workflow: job({ contents: 'read' }), jobs: { 'review-gate': OWN },
  },
  [`${W}soak-replay-gate.yml`]: {
    triggers: {
      merge_group: {},
      pull_request: { branches: ['main', 'lane/**'], types: ['opened', 'synchronize', 'reopened', 'edited'] },
    },
    workflow: job({ contents: 'read', 'pull-requests': 'read' }),
    jobs: {
      'soak-replay-gate': inSteps({
        'Does this PR fix a live daemon break without a soak replay or a waiver?': ['github.token'],
        'Merge group — every PR in it, each with its own live body and base/head': ['github.token'],
      }),
    },
  },
  [`${W}stage-pr-view.yml`]: {
    triggers: { push: { branches: ['ops/pr-views'], paths: ['ops/pr-views/requests/*.json'] } },
    workflow: job({ contents: 'write', 'pull-requests': 'read' }),
    jobs: { stage: inSteps({ 'Produce a view for each request': ['GITHUB_TOKEN'] }) },
  },
  [`${W}test-selection-measure.yml`]: {
    triggers: { workflow_dispatch: {} },
    workflow: job({ contents: 'read' }),
    jobs: { 'test-selection-measure': FUI },
  },
  [`${W}update-visual-baselines.yml`]: {
    triggers: { workflow_dispatch: {} },
    workflow: job({ contents: 'write', 'pull-requests': 'write' }),
    jobs: {
      'update-baselines': inSteps({
        'Checkout WE': ['GITHUB_TOKEN'], [SIBLING]: ['FUI_READ_TOKEN'], 'Open baseline-refresh PR': ['GITHUB_TOKEN'],
      }),
    },
  },
};

const RIGHTS_HELP = 'If this is meant, change the file\'s entry in RIGHTS in scripts/__tests__/deploy-security.test.mjs '
  + 'in the same pull request and ask its reviewer to look at that line; a new write right or a new secret needs a '
  + 'security review. `?` is a mention of secrets without a name, or with a name this test does not write yet: name the '
  + 'secret, in the workflow too, as no entry may hold `?` for one. In a '
  + 'trigger, `?` is a filter this test does not know, or a value to copy from the workflow. Elsewhere it is a right or '
  + 'an event this test does not know. Add an unknown filter, right or event to FILTERS, RIGHT_NAMES or EVENT_NAMES first, '
  + 'then write its name in RIGHTS. `job 2` is the second job of the file: '
  + 'RIGHTS does not name it yet. Write its id there, in lower case, not its number. '
  + '`step 3` is the third step of its job, where the steps under `parallel` are counted too: write its `name` there or, '
  + 'where it has none, its action without `@` and what follows, or the first line of its script. A second step of the '
  + 'same description gets ` (2)` behind it, and so on: write that too. A step whose own description reads like `step 3` '
  + 'is taken for a copied number: give it another `name`.';

/**
 * Where an entry of `RIGHTS` holds a `job 2`, `step 3` or `?` copied from a message. It would take any job, step, right,
 * event, filter or secret there. The value of a filter is not looked at: an upstream workflow may be named `?`.
 */
function placeholdersIn({ triggers, workflow, jobs }) {
  const held = ({ permissions, secrets = [] }, where) => [
    ...(textsIn(permissions).includes('?') ? [`${where}: a right`] : []),
    ...(secrets.includes('?') ? [`${where}: a secret`] : []),
  ];
  return [
    ...Object.entries(triggers).flatMap(([event, filters]) => [
      ...(event === '?' ? ['an event'] : []), ...(Object.hasOwn(filters, '?') ? [`${event}: a filter`] : []),
    ]),
    ...held(workflow, 'the workflow'),
    ...Object.entries(jobs).flatMap(([id, one]) => [
      ...(/^[a-z_][a-z0-9_-]*$/.test(id) ? [] : [`${id}: no job id in lower case`]),
      ...held(one, id),
      ...Object.entries(one.steps ?? {}).flatMap(([name, secrets]) => [
        ...(/^step \d+$/.test(name) ? [`${id}: ${name}`] : []), ...(secrets.includes('?') ? [`${id}, ${name}: a secret`] : []),
      ]),
    ]),
  ];
}

// A word in a list is told only where this test already writes it: a secret's "name" may be any text of the file.
const WRITTEN = new Set([...EVENT_NAMES, ...textsIn(RIGHTS)]);
const asTold = value => JSON.stringify(value, function mask(_key, entry) {
  return Array.isArray(this) && !WRITTEN.has(entry) ? '?' : entry;
});

/** An entry with the values of its filters left out, as they are text of the file. */
const unvalued = entry => ({
  ...entry,
  triggers: Object.fromEntries(Object.entries(entry.triggers)
    .map(([event, filters]) => [event, Object.fromEntries(Object.keys(filters).map(key => [key, '?']))])),
});

/** One line for each workflow file of `files` with no entry, with the entry to add, and for each entry with no file. */
function listDiff(files, load = read) {
  const found = files.filter(file => file.startsWith(W));
  return [
    ...found.filter(file => !Object.hasOwn(RIGHTS, file))
      // Jobs and steps are told by number: an id and a description are text of the file.
      .map(file => `${file} is not in RIGHTS; add ${asTold(unvalued(rightsOf(load(file), file, numbered)))}`),
    ...Object.keys(RIGHTS).filter(file => !found.includes(file)).map(file => `${file} is in RIGHTS and is no file`),
  ];
}

/**
 * One line for the triggers, each filter of a trigger, the workflow and each job that differs from `RIGHTS`. A step that is not written there is
 * told by its number, not by its description, which is text of the file.
 */
function rightsDiff(text, file) {
  const found = rightsOf(text, file);
  const numbers = rightsOf(text, file, numbered);
  for (const [id, entry] of Object.entries(found.jobs)) {
    if (!entry.steps) continue;
    const written = RIGHTS[file].jobs[id]?.steps ?? {};
    const told = Object.keys(numbers.jobs[id].steps);
    entry.steps = Object.fromEntries(Object.entries(entry.steps)
      .map(([name, names], n) => [Object.hasOwn(written, name) ? name : told[n], names]));
  }
  const parts = ({ triggers, workflow, jobs }) => new Map([
    ['(triggers)', Object.keys(triggers).sort()], ['(workflow)', workflow], ...Object.entries(jobs),
  ]);
  const has = parts(found);
  const listed = parts(RIGHTS[file]);
  const shown = entry => (entry ? asTold(entry) : 'nothing');
  const jobs = [...new Set([...listed.keys(), ...has.keys()])]
    .filter(id => !isDeepStrictEqual(has.get(id), listed.get(id)))
    .map(id => `${file} ${id}: has ${shown(has.get(id))}, RIGHTS says ${shown(listed.get(id))}`);
  return [...triggerDiff(found.triggers, RIGHTS[file].triggers, file), ...jobs];
}

/** A step of a parsed workflow that a sample changes. A new name there stops the sample, and it says so. */
function stepNamed(doc, id, name) {
  const found = doc.jobs[id]?.steps?.find(step => step.name === name);
  need(found, `job ${id}`, `no step named "${name}"; a sample of this test changes it, so give the sample the new name`);
  return found;
}

/** The rights block of a job of a parsed workflow, for a sample to widen. Where there is none, the sample says so. */
function rightsBlock(doc, id) {
  const found = doc.jobs[id]?.permissions;
  need(found !== null && typeof found === 'object', `job ${id}`,
    'no rights block; a sample of this test adds to it, so give the job its own block');
  return found;
}

/**
 * Makes a sample's change of a parsed file. Where the file has another shape than the sample expects, JavaScript's own
 * message quotes the value it stopped at, so it is not passed on.
 */
function alter(change) {
  try {
    change();
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error('a sample of this test does not fit the shape of the workflow it changes');
  }
}

/** A shell condition for a stand-in: the arguments it got are `args`, as many and each one by itself. */
const asked = args => [`[ "$#" -eq ${args.length} ]`, ...args.map((arg, n) => `[ "$\{${n + 1}}" = "${arg}" ]`)]
  .join(' && ');

/** The shell line with which a stand-in writes down what it was asked, before it answers. */
const noted = program => `printf '%s\\0' ${program} "$#" "$@" >> "$HOME/calls"`;

/**
 * The calls the stand-ins wrote: for each, the program, how many arguments, and each one, every one ended by NUL. Text
 * that is not whole records comes out as one more call, so it is not passed over.
 */
function callsIn(text) {
  const fields = text.split('\0');
  let whole = fields.pop() === '';
  const calls = [];
  for (let at = 0; at < fields.length;) {
    const end = at + 2 + Number(fields[at + 1]);
    if (!(end >= at + 2 && end <= fields.length)) {
      whole = false;
      break;
    }
    calls.push([fields[at], ...fields.slice(at + 2, end)]);
    at = end;
  }
  return whole ? calls : [...calls, ['not a whole call']];
}

/**
 * A line for each call of `made` that is none of `listed`, by numbers only: an argument may hold anything the script
 * had. A script whose call a stand-in refuses may still stop, so a run that is to stop is checked for this too.
 */
function strays(made, listed) {
  return made.flatMap((call, c) => {
    if (listed.some(one => isDeepStrictEqual(call, one))) return [];
    const near = listed.filter(one => one[0] === call[0] && one.length === call.length)
      .map(one => call.flatMap((arg, n) => (arg === one[n] ? []
        : [`call ${c + 1}: argument ${n}${arg === '' ? ' is empty' : ''}`])))
      .sort((x, y) => x.length - y.length)[0];
    return near ?? [`call ${c + 1} is not a listed call${call.includes('') ? ', and has an empty argument' : ''}`];
  });
}

const fixture = uses => `jobs:\n  deploy:\n    steps:\n      - uses: ${uses}\n`;
const inJob = body => `jobs:\n  deploy:\n${body}`;
const PIN = `o/r@${'a'.repeat(40)}`;

// Every key of the deploy workflow and of its job except `name` and `steps`, the jobs it has, and the names it reads,
// compared whole. A key that is not written here is reported, whatever it is.
const DEPLOY_SHAPE = {
  workflow: {
    on: {
      workflow_run: { workflows: ['CI'], branches: ['main'], types: ['completed'] },
      workflow_dispatch: {
        inputs: {
          break_glass: {
            description: "Deploy even if the SHA's required checks are not green (emergency only — say why in the run notes)",
            type: 'boolean',
            default: false,
          },
        },
      },
    },
    concurrency: { group: 'deploy-worker', 'cancel-in-progress': true },
    permissions: { contents: 'read', checks: 'read', statuses: 'read' },
  },
  job: {
    if: "(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main') || "
      + "(github.event.workflow_run.conclusion == 'success' &&\n"
      + " github.event.workflow_run.event == 'push' &&\n"
      + ' github.event.workflow_run.head_repository.full_name == github.repository)',
    environment: 'production',
    'runs-on': 'ubuntu-latest',
    env: { DEPLOY_SHA: '${{ github.event.workflow_run.head_sha || github.sha }}' },
  },
  jobs: ['deploy'],
  reads: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'FUI_READ_TOKEN', 'github.token'],
};

const ON_PURPOSE = 'deploy.yml differs from DEPLOY_SHAPE in the parts listed. If you changed the workflow on purpose, '
  + 'check each listed part, then write its new value into DEPLOY_SHAPE in scripts/__tests__/deploy-security.test.mjs '
  + 'in the same pull request. If you did not mean to change it, undo the change in the workflow.';

/** The parts of `text` that are not as DEPLOY_SHAPE has them. Only names written there come back. */
function changedParts(text) {
  const { name: _name, jobs, ...workflow } = parse(text, WORKFLOW);
  const { name: _jobName, steps: _steps, ...job } = jobs.deploy ?? {};
  // Names are read the same way as for `RIGHTS`, which also refuses a shape it cannot read.
  const held = rightsOf(text, WORKFLOW);
  const reads = [held.workflow, ...Object.values(held.jobs)]
    .flatMap(part => [...part.secrets, ...Object.values(part.steps ?? {}).flat()]);
  const parts = [];
  for (const [found, listed, prefix, other] of [
    [workflow, DEPLOY_SHAPE.workflow, '', 'a key not listed'],
    [job, DEPLOY_SHAPE.job, 'jobs.deploy.', 'a key not listed in jobs.deploy'],
  ]) {
    parts.push(...Object.keys(listed).filter(key => !isDeepStrictEqual(found[key], listed[key])).map(key => prefix + key));
    if (Object.keys(found).some(key => !Object.hasOwn(listed, key))) parts.push(other);
  }
  if (!isDeepStrictEqual(Object.keys(jobs), DEPLOY_SHAPE.jobs)) parts.push('jobs');
  if (!isDeepStrictEqual([...new Set(reads)].sort(), DEPLOY_SHAPE.reads)) parts.push('reads');
  return parts;
}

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
    expect(told(refused(FILES).filter(bad => !Object.hasOwn(EXCEPTIONS, nameOf(bad))), NOT_PINNED)).toEqual([]);
  });

  it('names every container and service image by its digest', () => {
    const bad = refusedImages(FILES).filter(found => !Object.hasOwn(EXCEPTIONS, nameOf(found)));
    expect(told(bad, 'an image without a full digest')).toEqual([]);
  });

  it('has each image tag with the digest listed for it', () => {
    // A workflow may also name an image for its own `docker run` in an env value ending in `_IMAGE`.
    const inEnv = file => Object.values(parse(read(file), file).jobs ?? {}).flatMap(one => (one.steps ?? [])
      .flatMap(step => Object.entries(step.env ?? {}).filter(([key]) => key.endsWith('_IMAGE')).map(([, value]) => value)));
    expect(inEnv('.github/workflows/update-visual-baselines.yml')).toHaveLength(1);
    const images = FILES.filter(file => !isActionFile(file))
      .flatMap(file => [...imagesOf(read(file), file), ...inEnv(file)].map(uses => ({ file, uses })));
    expect(images.length).toBeGreaterThan(0);
    const other = images.filter(({ uses }) => unlisted([uses]).length);
    expect(told(other, 'a tag not listed with this digest')).toEqual([]);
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
    Object.entries(EXCEPTIONS).forEach(([key, why], n) => {
      expect(found.includes(key), `exception ${n + 1} names nothing that is found`).toBe(true);
      expect(why.trim() !== '', `exception ${n + 1} has no reason`).toBe(true);
    });
  });

  it('has every action id and release comment in the list, and nothing else in the list', () => {
    expect(unlistedPins(FILES)).toEqual([]);
  });

  const ID = 'c'.repeat(40);
  const LIST = [['o/r', ID, 'v1.0.0'], ['o/s', 'd'.repeat(40), 'v2.0.0']];
  const pinned = (lines, list = LIST, comments = {}) => unlistedPins(['w.yml'],
    () => `jobs:\n  deploy:\n    steps:\n${lines.map(line => `      - ${line}\n`).join('')}`, () => false, list, comments);
  const BOTH = [`uses: o/r@${ID} # v1.0.0`, `uses: o/s@${'d'.repeat(40)} # v2.0.0`];

  it('passes the listed actions with their releases', () => {
    expect(pinned(BOTH)).toEqual([]);
    expect(pinned([BOTH[0], `uses: o/s@${'d'.repeat(40)}`], LIST, { [`w.yml o/s@${'d'.repeat(40)}`]: '' })).toEqual([]);
  });

  it.each([
    ['a made-up id', `uses: o/r@${'0'.repeat(40)} # v1.0.0`, 'not in the list'],
    ['an id of a fork', `uses: fork/r@${ID} # v1.0.0`, 'not in the list'],
    ['an id listed for another action', `uses: o/r@${'d'.repeat(40)} # v2.0.0`, 'not in the list'],
    ['another release in the comment', `uses: o/r@${ID} # v1.0.1`, 'the comment is not the listed one'],
    ['a shorter comment', `uses: o/r@${ID} # v1`, 'the comment is not the listed one'],
    ['no comment', `uses: o/r@${ID}`, 'the comment is not the listed one'],
    ['a step in flow style', `{ uses: o/r@${ID} } # v1.0.0`, 'not one plain line for each use'],
  ])('refuses %s', (_label, line, what) => {
    expect(pinned([...BOTH, line]).join('\n')).toContain(what);
  });

  const FLOW = `{ uses: o/r@${ID} }`;
  const DECOY = `run: |\n          uses: o/r@${ID} # v1.0.0`;
  it.each([
    ['a quoted key', [`"uses": o/r@${ID} # v1.0.0`]],
    ['a quoted value', [`uses: "o/r@${ID}" # v1.0.0`]],
    ['flow style beside a script line that looks like a use', [FLOW, DECOY]],
    ['a quoted key beside such a line', [`"uses": o/r@${ID}`, DECOY]],
  ])('lets no use pass without its comment being read: %s', (_label, lines) => {
    expect(pinned([...BOTH, ...lines]).join('\n')).toContain('not one plain line for each use');
  });

  // Vitest prints what a failed assertion holds, so this reads the failure itself.
  const failure = check => {
    try {
      check();
    } catch (error) {
      return `${error.message}\n${JSON.stringify(error.actual)}`;
    }
    return '';
  };
  const both = value => `jobs:\n  deploy:\n    container: ${value}\n    steps:\n      - uses: ${value}\n`;
  it.each([
    ['a quoted value with blanks', both('"made up value"')],
    ['a lowercase name', both('made_up_password@hunter-made-up')],
    ['a value over several lines', 'jobs:\n  deploy:\n    container: |\n      made up line one\n      made up line two\n'
      + '    steps:\n      - uses: |\n          made up line one\n          made up line two\n'],
    ['a value cut short', 'jobs:\n  deploy:\n    container: [made-up-tok\n'],
    ['an alias to a value that holds one', `env:\n  T: &t hunter-made-up\n${both('*t')}`],
  ])('prints file, line and kind, and no raw value: %s', (_label, text) => {
    const load = () => text;
    const none = () => false;
    const failures = [
      () => expect(told(refused(['w.yml'], load, none), NOT_PINNED, load)).toEqual([]),
      () => expect(told(deployRefuses(text).map(uses => ({ file: 'w.yml', uses })), 'x', load)).toEqual([]),
      () => expect(told(refusedImages(['w.yml'], load), 'x', load)).toEqual([]),
      () => expect(uncommentedAt(text, 'w.yml')).toEqual([]),
      () => expect(unlistedPins(['w.yml'], load, none, [], {})).toEqual([]),
    ].map(failure);
    expect(failures[0]).not.toBe('');
    expect(failures.join('\n')).not.toMatch(/made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter/i);
  });

  it('says where and what', () => {
    const load = () => fixture('o/r@v1');
    expect(told(refused(['w.yml'], load, () => false), NOT_PINNED, load)).toEqual([`w.yml:4: ${NOT_PINNED}`]);
    expect(pinned([...BOTH, `uses: o/r@${ID} # v1.0.1`])).toEqual(['w.yml:6: the comment is not the listed one']);
  });

  // The value is not printed, so the line has to be the faulty one. These spoil the real `ci.yml`.
  const CI = '.github/workflows/ci.yml';
  const CHECKOUT = `actions/checkout@${ACTIONS[0][1]}`;
  const linesWith = (text, mark) => text.split('\n').flatMap((line, n) => (line.includes(mark) ? [n + 1] : []));
  const spoil = (text, numbers, from, to) => text.split('\n')
    .map((line, n) => (numbers.includes(n + 1) ? line.replace(from, to) : line)).join('\n');
  const toldOfActions = text => told(refused([CI], () => text, () => false), NOT_PINNED, () => text);

  it.each([
    ['one shortened id far down', pins => pins.slice(-1)],
    ['the same shortened id twice', pins => [pins[1], pins.at(-1)]],
  ])('names the faulty lines of ci.yml: %s', (_label, choose) => {
    const numbers = choose(linesWith(read(CI), `uses: ${CHECKOUT}`));
    const text = spoil(read(CI), numbers, CHECKOUT, CHECKOUT.slice(0, -33));
    expect(toldOfActions(text)).toEqual(numbers.map(line => `${CI}:${line}: ${NOT_PINNED}`));
  });

  it('names the line of the second image of ci.yml when its digest is gone', () => {
    const second = linesWith(read(CI), 'image: mcr.')[1];
    const text = spoil(read(CI), [second], /@sha256:[0-9a-f]{64}/, '');
    expect(told(refusedImages([CI], () => text), 'x', () => text)).toEqual([`${CI}:${second}: x`]);
  });

  it('names the plain lines of ci.yml where only their number differs', () => {
    const text = `${read(CI)}  extra:\n    runs-on: x\n    steps:\n      - run: |\n          uses: ${CHECKOUT} # v4.4.0\n`;
    const found = unlistedPins([CI], () => text, () => false).filter(said => said.includes('plain line'));
    expect(found).toEqual(linesWith(text, `uses: ${CHECKOUT}`).map(line => `${CI}:${line}: not one plain line for each use`));
  });

  it.each(['acme/act@v1 or so', "acme/act@'v1'", 'acme/act@[v1]'])('says every place of a value that is no single word: %s', (value) => {
    const text = `# uses: ${value}\nuses: ${value}\nrun: ${value}\nuses: ${value}\n`;
    expect(lineIndex(text)(value)).toEqual([2, 4]);
    expect(lineIndex(`run: ${value}\n`)(value)).toEqual([1]);
  });

  it.each(['"', "'"])('keeps the line of a value quoted with %s that has a blank and a # in it', (quote) => {
    const value = 'acme/act@v1 #2';
    const text = `# uses: ${quote}${value}${quote}\nuses: ${quote}${value}${quote} # v1\n`;
    expect(lineIndex(text)(value)).toEqual([2]);
  });

  it('reads a file once and says each place once, however many steps are alike', () => {
    const count = 200;
    const text = `on: push\njobs:\n  j:\n    runs-on: x\n    steps:\n${'      - uses: acme/act@v1\n'.repeat(count)}`;
    const bad = refused(['w.yml'], () => text, () => false);
    expect(bad).toHaveLength(count);
    let reads = 0;
    let lookups = 0;
    const index = file => { const at = lineIndex(file); return value => { lookups += 1; return at(value); }; };
    const said = told(bad, 'x', () => { reads += 1; return text; }, index);
    expect(lookups).toBe(1);
    expect(said).toEqual(Array.from({ length: count }, (_, n) => `w.yml:${n + 6}: x`));
    expect(reads).toBe(1);
  });

  it('refuses a listed line that nothing uses', () => {
    expect(pinned([BOTH[0]])).toEqual([`o/s@${'d'.repeat(40)}: listed, not used`]);
    expect(pinned(BOTH, LIST, { [`w.yml o/r@${ID}`]: '# v1' })).toHaveLength(2);
  });

  it('lists each id once', () => {
    expect(new Set(ACTIONS.map(([action, id]) => `${action}@${id}`)).size).toBe(ACTIONS.length);
  });

  it('reads a file of the workflows folder as a workflow, whatever its name', () => {
    const file = '.github/workflows/action.yml';
    expect(unpinned(fixture('o/r@v1'), file)).toEqual(['o/r@v1']);
    expect(refusedImages([file], () => inJob('    container: alpine\n'))).toHaveLength(1);
    expect(refusal(`runs: {}\n${fixture(PIN)}`, file)).toBe(`${file}: a workflow has \`runs\``);
    // As an action it would run, so its steps are not left unread.
    expect(refusal('jobs: {}\nruns:\n  steps:\n    - uses: o/r@v1\n', file)).toBe(`${file}: a workflow has \`runs\``);
  });

  it('has an entry in RIGHTS for every workflow file, and no other', () => {
    expect(listDiff(FILES), RIGHTS_HELP).toEqual([]);
  });

  it.each(Object.keys(RIGHTS))('holds the triggers, rights and secrets of %s', file => {
    expect(rightsDiff(read(file), file), RIGHTS_HELP).toEqual([]);
  });

  it.each(Object.keys(RIGHTS))('holds no job number, step number or `?` in the entry of %s', file => {
    expect(placeholdersIn(RIGHTS[file]), RIGHTS_HELP).toEqual([]);
  });

  /** A made-up entry without a placeholder, after `change`. */
  const madeUp = (change = () => {}) => {
    const entry = {
      triggers: { push: { branches: ['main'] } },
      workflow: { permissions: { contents: 'read' }, secrets: [] },
      jobs: { build: { permissions: 'no block', secrets: ['ONE'], steps: { 'Check out': ['TWO'] } } },
    };
    change(entry);
    return placeholdersIn(entry);
  };

  it.each([
    ['the number behind a repeated description', '` (2)`'],
    ['that steps under `parallel` are counted', 'steps under `parallel` are counted too'],
    ['what to do with a step that reads like a number', 'give it another `name`'],
  ])('tells, in its help, %s', (_label, words) => {
    expect(RIGHTS_HELP).toContain(words);
  });

  it('says in the release workflow that the older tag is not used', () => {
    expect(read(`${W}release-please.yml`)).toContain('The tag contracts-v0.1.0 is older than this way of publishing');
  });

  it('cites, for the baseline pull request, no note that the release workflow no longer has', () => {
    expect(read(`${W}update-visual-baselines.yml`)).not.toContain('release-please.yml');
  });

  it('finds no placeholder in an entry that names everything', () => {
    expect(madeUp()).toEqual([]);
  });

  it('refuses the number of a job in place of its id', () => {
    expect(madeUp(({ jobs }) => { jobs['job 2'] = jobs.build; })).toEqual(['job 2: no job id in lower case']);
  });

  it('refuses the number of a step in place of its name', () => {
    expect(madeUp(({ jobs }) => { jobs.build.steps['step 3'] = ['TWO']; })).toEqual(['build: step 3']);
  });

  it('refuses `?` for a right, as its name, as its value and as the whole block', () => {
    expect(madeUp(({ workflow }) => { workflow.permissions = { '?': 'read' }; })).toEqual(['the workflow: a right']);
    expect(madeUp(({ jobs }) => { jobs.build.permissions = { contents: '?' }; })).toEqual(['build: a right']);
    expect(madeUp(({ jobs }) => { jobs.build.permissions = '?'; })).toEqual(['build: a right']);
  });

  it('refuses `?` for an event', () => {
    expect(madeUp(({ triggers }) => { triggers['?'] = {}; })).toEqual(['an event']);
  });

  it('refuses `?` for a filter', () => {
    expect(madeUp(({ triggers }) => { triggers.push['?'] = ['main']; })).toEqual(['push: a filter']);
  });

  it('refuses `?` for a secret of the workflow, of a job and of a step', () => {
    expect(madeUp(({ workflow }) => { workflow.secrets.push('?'); })).toEqual(['the workflow: a secret']);
    expect(madeUp(({ jobs }) => { jobs.build.secrets.push('?'); })).toEqual(['build: a secret']);
    expect(madeUp(({ jobs }) => { jobs.build.steps['Check out'].push('?'); })).toEqual(['build, Check out: a secret']);
  });

  it('takes an upstream workflow that is really named `?`', () => {
    expect(madeUp(({ triggers }) => { triggers.workflow_run = { workflows: ['?'], types: ['completed'] }; })).toEqual([]);
  });

  const SAMPLED = ['.github/workflows/ci.yml', WORKFLOW];

  it.each(['added.yml', 'added.yaml', 'sub/added.yml', 'added.yml.disabled'])('sees a new file, %s', name => {
    const added = `${W}${name}`;
    const said = listDiff([...FILES, added], file => (file === added ? fixture(PIN) : read(file)));
    expect(said).toHaveLength(1);
    expect(said[0].startsWith(`${added} is not in RIGHTS; add {"triggers":{},`)).toBe(true);
  });

  it('sees an entry whose file is gone', () => {
    const gone = `${W}review-gate.yml`;
    expect(listDiff(FILES.filter(file => file !== gone))).toEqual([`${gone} is in RIGHTS and is no file`]);
  });

  const withStep = text => doc => { Object.values(doc.jobs).at(-1).steps.push({ run: './x', env: { T: text } }); };
  it.each([
    ['a new trigger', 'review-gate.yml', doc => { doc.on.issue_comment = {}; }],
    ['another trigger in place of one', 'review-gate.yml', doc => { doc.on = { pull_request_target: {} }; }],
    ['triggers written as a list', 'review-gate.yml', doc => { doc.on = ['pull_request', 'push']; }],
    ['a right to ask for an identity token', 'review-gate.yml', doc => { doc.permissions['id-token'] = 'write'; }],
    ['no rights block at all', 'review-gate.yml', doc => { delete doc.permissions; }],
    ['a wider right on a job', 'cache-hygiene.yml', doc => { doc.jobs.prune.permissions = 'write-all'; }],
    ['a right to ask for an identity token where the release is made', 'release-please.yml',
      doc => { rightsBlock(doc, 'release-please')['id-token'] = 'write'; }],
    ['a right to write the repository where the package is published', 'publish-contracts.yml',
      doc => { rightsBlock(doc, 'publish').contents = 'write'; }],
    ['a right to start workflows where the release request is made', 'release-please.yml',
      doc => { rightsBlock(doc, 'release-please').actions = 'write'; }],
    ['a pushed tag as a trigger again', 'publish-contracts.yml', doc => { doc.on.push = { tags: ['contracts-v*'] }; }],
    ['rights for every job again', 'release-please.yml', doc => { doc.permissions = { contents: 'write' }; }],
    ['the run token', 'review-gate.yml', withStep('${{ github.token }}')],
    ['the run token by index', 'review-gate.yml', withStep('${{ github[\'token\'] }}')],
    ['the whole `github` value', 'review-gate.yml', withStep('${{ toJSON(github) }}')],
    ['a secret by index', 'review-gate.yml', withStep('${{ secrets[\'ADDED\'] }}')],
    ['a secret by a built name', 'review-gate.yml', withStep('${{ secrets[format(\'{0}\', \'ADDED\')] }}')],
    ['a secret in another letter case', 'review-gate.yml', withStep('${{ Secrets.ADDED }}')],
    ['every secret handed to a called workflow', 'ci-self.yml', doc => { doc.jobs.self.secrets = 'inherit'; }],
    ['a job that now calls a workflow', 'review-gate.yml', doc => { doc.jobs['review-gate'].uses = './x.yml'; }],
  ])('sees %s', (_label, name, change) => {
    const file = `${W}${name}`;
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsDiff(yaml.dump(doc), file)).not.toEqual([]);
  });

  it.each([
    '${{ github.event.pull_request.number }}', '${{ github.ref == \'refs/heads/main\' }}',
    '${{ hashFiles(\'.github/token\') }}', '${{ inputs.github }}', '${{ env.github_token }}',
  ])('does not count %s as the run token', text => {
    expect(secretsIn([text])).toEqual([]);
  });

  // A filter that is changed, taken out or added says which workflow, which trigger and which filter.
  it.each([
    ['a branch added', 'ci.yml', doc => { doc.on.push.branches.push('other'); },
      'push `branches`: changed (1 new, gone []); RIGHTS says ["main"]'],
    ['the branches filter taken out', 'release-please.yml', doc => { delete doc.on.push.branches; },
      'push `branches`: taken out; RIGHTS says ["main"]'],
    ['types added', 'ci.yml', doc => { doc.on.merge_group = { types: ['checks_requested'] }; },
      'merge_group `types`: added; RIGHTS has no such filter'],
    ['the path filter taken out', 'apply-review-request.yml', doc => { delete doc.on.push.paths; },
      'push `paths`: taken out; RIGHTS says ["ops/review-requests/*.json"]'],
    ['one more workflow to start after', 'deploy.yml', doc => { doc.on.workflow_run.workflows.push('Other'); },
      'workflow_run `workflows`: changed (1 new, gone []); RIGHTS says ["CI"]'],
    ['another time', 'live-tests.yml', doc => { doc.on.schedule[0].cron = '* * * * *'; },
      'schedule `cron`: changed (1 new, gone ["23 */6 * * *"]); RIGHTS says ["23 */6 * * *"]'],
    ['the same values in another order', 'ci.yml', doc => { doc.on.pull_request.branches.reverse(); },
      'pull_request `branches`: changed (the same values in another order or form); RIGHTS says ["main","lane/**"]'],
  ])('tells %s', (_label, name, change, said) => {
    const file = `${W}${name}`;
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsDiff(yaml.dump(doc), file)).toEqual([`${file} ${said}`]);
  });

  it.each([
    ['a filter this test does not know', 'release-please.yml', doc => { doc.on.push.other = ['x']; },
      ['push `?`: added; RIGHTS has no such filter']],
    ['a second time, with a key this test does not know', 'live-tests.yml',
      doc => { doc.on.schedule.push({ cron: '* * * * *', timezone: 'UTC' }); }, [
        'schedule `cron`: changed (1 new, gone []); RIGHTS says ["23 */6 * * *"]',
        'schedule `?`: added; RIGHTS has no such filter',
      ]],
    ['a plain value in place of the filters', 'release-please.yml', doc => { doc.on.push = 'main'; }, [
      'push `branches`: taken out; RIGHTS says ["main"]',
      'push `?`: added; RIGHTS has no such filter',
    ]],
  ])('tells %s', (_label, name, change, said) => {
    const file = `${W}${name}`;
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsDiff(yaml.dump(doc), file)).toEqual(said.map(line => `${file} ${line}`));
  });

  it('takes one branch written as a string for a list of that one', () => {
    const file = `${W}release-please.yml`;
    const doc = parse(read(file), file);
    alter(() => { doc.on.push.branches = 'main'; });
    expect(rightsDiff(yaml.dump(doc), file)).toEqual([]);
  });

  // The entry suggested for a new file has `?` for each value. Pasted as it is, it names the filter to fill in.
  it('names the filter whose value is still to be filled in', () => {
    expect(triggerDiff({ push: { branches: ['main'] } }, { push: { branches: '?' } }, 'f'))
      .toEqual(['f push `branches`: changed (1 new, gone ["?"]); RIGHTS says "?"']);
  });

  it('tells `branches-ignore` in place of `branches`', () => {
    const file = `${W}release-please.yml`;
    const doc = parse(read(file), file);
    alter(() => { doc.on.push = { 'branches-ignore': doc.on.push.branches }; });
    expect(rightsDiff(yaml.dump(doc), file)).toEqual([
      `${file} push \`branches\`: taken out; RIGHTS says ["main"]`,
      `${file} push \`branches-ignore\`: added; RIGHTS has no such filter`,
    ]);
  });

  // Made-up values. A filter, or a key of one, may hold any text; none of it may come back.
  it.each([
    "made_up_name='made up secret with blanks'", 'made_up_name=made-up-lowercase',
    'made_up_name=made-up-first-line\nmade-up-second-line', 'made-up-value-cut-sho',
  ])('does not print %j from a filter', value => {
    const file = `${W}release-please.yml`;
    const doc = parse(read(file), file);
    alter(() => { doc.on.push = { branches: [value], types: value, [value]: value }; });
    const said = rightsDiff(yaml.dump(doc), file).join('\n');
    expect(said).toContain('push `branches`: changed (1 new, gone ["main"])');
    expect(said).not.toMatch(/made.up/);
    const added = `${W}added.yml`;
    const listed = listDiff([...FILES, added], path => (path === added ? yaml.dump(doc) : read(path)));
    expect(listed.join('\n')).not.toMatch(/made.up/);
  });

  // A name a job already has may not spread to one more of its steps.
  const NPM = { T: '${{ secrets.NPM_TOKEN }}' };
  const push = (doc, id, step) => { doc.jobs[id].steps.push(step); };
  it.each([
    ['a publish secret at the install step', 'publish-contracts.yml',
      doc => { stepNamed(doc, 'pack', 'Install').env = NPM; }],
    ['a secret moved to another step', 'publish-contracts.yml', doc => {
      delete stepNamed(doc, 'publish', 'Publish').env;
      stepNamed(doc, 'publish', 'Check the packed file is the one that was made').env = NPM;
    }],
    ['a second step of the same name', 'publish-contracts.yml',
      doc => { push(doc, 'publish', { name: 'Publish', run: './x', env: NPM }); }],
    ['a secret in a step named `__proto__`', 'publish-contracts.yml',
      doc => { push(doc, 'publish', { name: '__proto__', run: './x', env: NPM }); }],
    ['a secret in a step under `parallel`', 'publish-contracts.yml',
      doc => { push(doc, 'publish', { parallel: [{ run: './x', env: NPM }] }); }],
    ['an app key in a new step', 'ci-timings-refresh.yml',
      doc => { push(doc, 'publish', { run: './x', env: { T: '${{ secrets.WE_APP_PRIVATE_KEY }}' } }); }],
    ['the run token in one more step', 'merge-gate.yml',
      doc => { push(doc, 'merge-gate', { run: './x', env: { T: '${{ github.token }}' } }); }],
    ['the sibling read secret at a build step', 'deploy.yml',
      doc => { stepNamed(doc, 'deploy', 'Build WE site').env = { T: '${{ secrets.FUI_READ_TOKEN }}' }; }],
    ['a Cloudflare secret at a build step', 'deploy.yml',
      doc => { stepNamed(doc, 'deploy', 'Build WE site').env = { T: '${{ secrets.CLOUDFLARE_API_TOKEN }}' }; }],
    ['a Cloudflare secret for the job', 'deploy.yml',
      doc => { doc.jobs.deploy.env.T = '${{ secrets.CLOUDFLARE_API_TOKEN }}'; }],
    ['every secret at once in a step', 'deploy.yml',
      doc => { stepNamed(doc, 'deploy', 'Build WE site').env = { T: '${{ toJSON(secrets) }}' }; }],
  ])('sees %s', (_label, name, change) => {
    const file = `${W}${name}`;
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsDiff(yaml.dump(doc), file)).toHaveLength(1);
  });

  it('says which step a sample needs where the workflow has given it another name', () => {
    const doc = { jobs: { publish: { steps: [{ name: 'made up value' }] } } };
    expect(() => stepNamed(doc, 'publish', 'Install')).toThrow(new Error(
      'job publish: no step named "Install"; a sample of this test changes it, so give the sample the new name'));
  });

  it.each([['no block', {}], ['a word for all rights', { permissions: 'write-all' }]])(
    'says which job a sample needs a rights block from, where it has %s', (_label, job) => {
      expect(() => rightsBlock({ jobs: { publish: job } }, 'publish')).toThrow(new Error(
        'job publish: no rights block; a sample of this test adds to it, so give the job its own block'));
    });

  it('describes a step by its name, else its action, else the first line of its script', () => {
    const steps = `      - name: N\n        env: &e\n          T: \${{ secrets.X }}\n      - uses: o/r@${ID}\n`
      + '        env: *e\n      - run: |\n          first line\n          second\n        env: *e\n'
      + '      - parallel:\n          - name: N\n            env: *e\n      - name: quiet\n        run: x\n';
    expect(rightsOf(`jobs:\n  a:\n    steps:\n${steps}`, 'made-up.yml').jobs['job 1']).toEqual({
      permissions: 'no block', secrets: [], steps: { N: ['X'], 'o/r': ['X'], 'first line': ['X'], 'N (2)': ['X'] },
    });
  });

  it('tells a step that is not listed by its number, with no text of the file', () => {
    const file = `${W}review-gate.yml`;
    const doc = parse(read(file), file);
    alter(() => push(doc, 'review-gate', { name: 'made up value', env: NPM }));
    const said = rightsDiff(yaml.dump(doc), file).join('\n');
    expect(said).toContain(`"step ${doc.jobs['review-gate'].steps.length}":["NPM_TOKEN"]`);
    expect(said).not.toContain('made up value');
    const added = listDiff([...FILES, `${W}added.yml`],
      name => (name === `${W}added.yml` ? yaml.dump(doc) : read(name))).join('\n');
    expect(added).not.toContain('made up value');
  });

  it('passes on no value where a sample does not fit the file', () => {
    const doc = { env: 'made up value' };
    expect(() => alter(() => { doc.env.T = 'x'; }))
      .toThrow(new Error('a sample of this test does not fit the shape of the workflow it changes'));
  });

  it.each([
    '${{ secrets.made_up_value }}', '${{ secrets.123-made-up-value }}', '${{ format(\'secrets.made_up_value\') }}',
    '${{ format("secrets.made_up_value") }}', '${{ github.event. secrets.made_up_value }}',
    '${{ /tmp/secrets.made_up_value }}',
  ])('sees %s, and tells no word this test does not write', text => {
    const file = `${W}review-gate.yml`;
    const doc = parse(read(file), file);
    alter(() => push(doc, 'review-gate', { run: './x', env: { T: text } }));
    const added = `${W}added.yml`;
    const said = [
      ...rightsDiff(yaml.dump(doc), file),
      ...listDiff([...FILES, added], name => (name === added ? yaml.dump(doc) : read(name))),
    ];
    expect(said).toHaveLength(2);
    expect(said.join('\n')).toContain('["?"]');
    expect(said.join('\n')).not.toMatch(/made[_-]up/);
  });

  const tellsByNumber = key => {
    const file = `${W}review-gate.yml`;
    const doc = parse(read(file), file);
    alter(() => { doc.jobs[key] = {}; });
    const added = `${W}added.yml`;
    const said = [
      ...rightsDiff(yaml.dump(doc), file),
      ...listDiff([...FILES, added], name => (name === added ? yaml.dump(doc) : read(name))),
    ].join('\n');
    expect(said).toContain(`${file} job ${Object.keys(doc.jobs).length}: has `);
    expect(said).toContain(`"job ${Object.keys(doc.jobs).length}":{`); // in the entry for the added file
    expect(said.toLowerCase()).not.toContain(key.toLowerCase());
  };

  it('tells a key that is no job id by its number', () => tellsByNumber('made up value'));

  it.each([
    ['written like a job id', 'made_up_value'], ['in upper case', 'MADE_UP_VALUE'], ['every object has', 'constructor'],
  ])('tells a key %s by its number', (_label, key) => tellsByNumber(key));

  it.each(SAMPLED.flatMap(file => [
    ['a wider right', file, doc => { doc.permissions.contents = 'write'; }],
    ['one more right', file, doc => { doc.permissions['id-token'] = 'write'; }],
    ['`write-all`', file, doc => { doc.permissions = 'write-all'; }],
    ['no workflow block', file, doc => { delete doc.permissions; }],
    ['a block on a job', file, doc => { Object.values(doc.jobs).at(-1).permissions = 'write-all'; }],
    ['a new job', file, doc => { doc.jobs.added = { 'runs-on': 'ubuntu-latest' }; }],
    ['one more secret for a job', file, doc => { Object.values(doc.jobs).at(-1).env = { T: '${{ secrets.ADDED }}' }; }],
    ['every secret for a job', file, doc => { Object.values(doc.jobs).at(-1).env = { T: '${{ toJSON(secrets) }}' }; }],
    ['a secret for every job', file, doc => { doc.env = { T: '${{ secrets.ADDED }}' }; }],
    ['a secret after a line break', file, doc => {
      Object.values(doc.jobs).at(-1).steps.push({ run: './x', env: { T: '${{\nsecrets.ADDED\n}}' } });
    }],
    ['a secret after a tab', file, doc => {
      Object.values(doc.jobs).at(-1).steps.push({ run: './x', env: { T: '${{\tsecrets.ADDED }}' } });
    }],
    ['a secret after a quoted `}}`', file, doc => {
      Object.values(doc.jobs).at(-1).env = { T: '${{ format(\'}}\', secrets.ADDED) }}' };
    }],
    ['secrets handed on', file, doc => { Object.values(doc.jobs).at(-1).secrets = 'inherit'; }],
  ]))('sees %s in %s', (_label, file, change) => {
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsDiff(yaml.dump(doc), file)).not.toEqual([]);
  });

  it.each(SAMPLED)('takes the word secrets outside an expression in %s', file => {
    const doc = parse(read(file), file);
    alter(() => Object.values(doc.jobs).at(-1).steps.push({ name: 'Scan for secrets', run: '# no secrets.X here\n./scan' }));
    expect(rightsDiff(yaml.dump(doc), file)).toEqual([]);
  });

  it('says only which job differs', () => {
    const file = '.github/workflows/ci.yml';
    const doc = parse(read(file), file);
    alter(() => { doc.jobs.added = { 'runs-on': 'ubuntu-latest' }; });
    expect(rightsDiff(yaml.dump(doc), file))
      .toEqual([`${file} job ${Object.keys(doc.jobs).length}: has {"permissions":"no block","secrets":[]}, RIGHTS says nothing`]);
  });

  it.each([
    ['a removed job block', doc => { delete doc.jobs.test.permissions; }],
    ['a secret for a job that has none', doc => { doc.jobs['coverage-merge'].env = { T: '${{ secrets.FUI_READ_TOKEN }}' }; }],
  ])('sees %s', (_label, change) => {
    const file = '.github/workflows/ci.yml';
    const doc = parse(read(file), file);
    alter(() => change(doc));
    expect(rightsOf(yaml.dump(doc), file)).not.toEqual(RIGHTS[file]);
  });

  it.each([
    ['a quoted value with blanks', 'permissions: "made up value"\n'],
    ['a lowercase name', 'permissions:\n  made_up_password: hunter-made-up\n'],
    ['a key written like a right', 'permissions:\n  made-up-password: read\n'],
    ['a word written like an event', 'on: made_up_value\n'],
    ['a value over several lines', 'permissions: |\n  made up line one\n  made up line two\n'],
    ['a value cut short', 'permissions: [made-up-tok\n  ]\n'],
  ])('puts nothing from the file in what it says about rights: %s', (_label, block) => {
    let said;
    try {
      said = JSON.stringify(rightsOf(`${block}jobs: {}\n`, 'made-up.yml'));
    } catch (error) {
      said = error.message;
    }
    expect(said).not.toBe('');
    expect(said).not.toMatch(/made[ _-]?up[ _-]?(value|password|line|tok|secret)|hunter/i);
  });

  it('has every key of the workflow and of its job, and the named values, as written here', () => {
    expect(changedParts(source), ON_PURPOSE).toEqual([]);
  });

  // The samples change the parsed file, so they hold after the workflow is changed on purpose.
  const changed = (change, text = source) => {
    const doc = parse(text, WORKFLOW);
    alter(() => change(doc, doc.jobs.deploy));
    return changedParts(yaml.dump(doc));
  };
  const naming = text => (_doc, deploy) => { deploy.env = { ...deploy.env, MADE_UP: text }; };

  it.each([
    ['a quoted value with blanks', 'env:\n  TOKEN: "made up value\n'],
    ['a lowercase name', 'made_up_password: hunter-made-up: x\n'],
    ['a value over several lines', 'env:\n  TOKEN: |\n    made up line one\n  made up line two: [\n'],
    ['a value cut short', 'env: [made-up-tok\n'],
  ])('passes nothing from a malformed file on from the samples: %s', (_label, text) => {
    expect(() => changed(() => {}, text)).toThrow(new Error(`${WORKFLOW}: is not valid YAML`));
  });

  it.each([
    ['another branch may start it', doc => { doc.on.workflow_run.branches.push('made-up'); }, ['on']],
    ['a new trigger', doc => { doc.on.made_up = {}; }, ['on']],
    ['more permission', doc => { doc.permissions['made-up'] = 'write'; }, ['permissions']],
    ['permission on the job', (_doc, deploy) => { deploy.permissions = 'write-all'; }, ['a key not listed in jobs.deploy']],
    ['a second job', doc => { doc.jobs.other = {}; }, ['jobs']],
    ['a weaker condition', (_doc, deploy) => { deploy.if += ' || true'; }, ['jobs.deploy.if']],
    ['another environment', (_doc, deploy) => { deploy.environment = 'made-up'; }, ['jobs.deploy.environment']],
    ['another runner', (_doc, deploy) => { deploy['runs-on'] = 'made-up'; }, ['jobs.deploy.runs-on']],
    ['another run group', doc => { doc.concurrency.group = 'made-up'; }, ['concurrency']],
    ['another commit to deploy', (_doc, deploy) => {
      deploy.env.DEPLOY_SHA = '${{ github.event.workflow_run.head_branch }}';
    }, ['jobs.deploy.env']],
    ['a Node option for the whole workflow', doc => { doc.env = { NODE_OPTIONS: '--require ./made-up.js' }; },
      ['a key not listed']],
    ['a Node option for the job', (_doc, deploy) => { deploy.env.NODE_OPTIONS = '--require ./made-up.js'; },
      ['jobs.deploy.env']],
    ['a workflow key nobody listed', doc => { doc['made-up-key'] = true; }, ['a key not listed']],
    ['a job key nobody listed', (_doc, deploy) => { deploy['made-up-key'] = true; }, ['a key not listed in jobs.deploy']],
    ['one more name', naming('${{ secrets.MADE_UP }}'), ['jobs.deploy.env', 'reads']],
    ['a name after a line break', naming('${{\nsecrets.MADE_UP\n}}'), ['jobs.deploy.env', 'reads']],
    ['a name after a tab', naming('${{\tsecrets.MADE_UP }}'), ['jobs.deploy.env', 'reads']],
    ['every value at once', naming('${{ toJSON(secrets) }}'), ['jobs.deploy.env', 'reads']],
    ['every value at once, over two lines', naming('${{ toJSON(\nsecrets) }}'), ['jobs.deploy.env', 'reads']],
  ])('sees %s', (_label, change, parts) => {
    expect(changed(change)).toEqual(parts);
  });

  it('takes a step that only has the word secrets in it', () => {
    expect(changed((_doc, deploy) => { deploy.steps.push({ name: 'Scan for secrets', run: '# no secrets.X here\n./scan' }); }))
      .toEqual([]);
  });

  it.each([
    ['a quoted value with blanks', '"made up value"'],
    ['a lowercase name', 'made_up_password=hunter-made-up'],
    ['a value over several lines', 'made up line one\nmade up line two'],
    ['a value cut short', '"made-up-tok'],
  ])('reports a part by name only: %s', (_label, value) => {
    expect(changed((_doc, deploy) => { deploy.environment = value; })).toEqual(['jobs.deploy.environment']);
  });

  it('takes only actions named by id in the deploy', () => {
    const bad = deployRefuses(source).map(uses => ({ file: WORKFLOW, uses }));
    expect(told(bad, 'not an outside action named by id')).toEqual([]);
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

  it('refuses an action whose image is not text, and a file that holds a function', () => {
    const image = value => `runs:\n  using: docker\n  image: ${value}\n`;
    expect(refusal(image('{ a: b }'), 'a/action.yml')).toBe('a/action.yml: the `image` of the action is not text');
    expect(refusal(image('!!js/function "function () {}"'), 'a/action.yml')).toBe('a/action.yml: is not valid YAML');
  });

  it('passes an action that runs an image by digest', () => {
    expect(unpinned(`runs:\n  using: docker\n  image: docker://alpine@sha256:${'b'.repeat(64)}\n`, 'a/action.yml')).toEqual([]);
  });

  it('says which release each commit id of the deploy is', () => {
    expect(uncommentedAt(source, WORKFLOW)).toEqual([]);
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

// The step that checks the commit before it is deployed. Its script is run here as the workflow has it, with a
// stand-in for `gh` and an environment of its own. Nothing here reaches GitHub. The script runs with this test's own
// rights: it is not walled off, as any test runs the code of its branch.
describe('deploy: the commit is checked before it is used', () => {
  const job = parse(source, WORKFLOW).jobs.deploy;
  /** The steps as maps with keys in lower case, those under `parallel` too. Read inside a test, so it says what failed. */
  const steps = () => {
    need(Array.isArray(job?.steps) && job.steps.length > 0, WORKFLOW, 'the deploy job has no list of steps');
    return stepsOf(job.steps, WORKFLOW, '`steps`', '`deploy`');
  };
  const CHECKOUTS = [
    { path: 'web-everything', ref: '${{ env.DEPLOY_SHA }}', 'persist-credentials': false },
    {
      repository: 'frontier-ui/frontierui', token: '${{ secrets.FUI_READ_TOKEN }}', 'persist-credentials': false,
      path: 'frontierui',
    },
    { path: 'clean', ref: '${{ env.DEPLOY_SHA }}', 'persist-credentials': false },
  ];
  // Each step with every key it has, in the order they run. `uses` without its id, which `ACTIONS` holds. The first
  // step's script is not here: it is run below.
  const STEPS = [
    {
      name: 'Refuse an unverified SHA',
      env: { GH_TOKEN: '${{ github.token }}', BREAK_GLASS: '${{ inputs.break_glass }}' },
    },
    { name: 'Checkout WE', uses: 'actions/checkout', with: CHECKOUTS[0] },
    { name: 'Checkout FUI (sibling)', uses: 'actions/checkout', with: CHECKOUTS[1] },
    { name: 'Checkout WE (clean)', uses: 'actions/checkout', with: CHECKOUTS[2] },
    { uses: 'actions/setup-node', with: { 'node-version-file': 'clean/.nvmrc' } },
    { name: 'Build WE site', run: 'node clean/scripts/ci/locked-build.mjs site web-everything frontierui locked-out' },
    { name: 'Copy the built site', run: 'node clean/scripts/ci/copy-build-output.mjs site locked-out clean/_site' },
    { name: 'Guard asset sizes', 'working-directory': 'clean', run: 'node scripts/check-site-asset-size.mjs _site --no-names' },
    {
      name: 'Prepare the deploy folder',
      run: 'mkdir publish\ncp clean/worker.js clean/wrangler.toml clean/package.json clean/package-lock.json publish/\nmv clean/_site publish/_site\n',
    },
    { name: 'Install Wrangler', 'working-directory': 'publish', run: 'npm ci --ignore-scripts' },
    {
      name: 'Deploy Worker + assets', uses: 'cloudflare/wrangler-action',
      with: {
        apiToken: '${{ secrets.CLOUDFLARE_API_TOKEN }}', accountId: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
        workingDirectory: 'publish', packageManager: 'npm', wranglerVersion: '4.106.0', command: 'deploy',
      },
    },
    { name: 'Record what shipped', run: 'echo "deployed $DEPLOY_SHA" >> "$GITHUB_STEP_SUMMARY"' },
  ];

  /** Where the steps of `list` differ from STEPS: numbers and keys written there, no text of the file. */
  function stepsDiff(list) {
    return Array.from({ length: Math.max(list.length, STEPS.length) }, (_, n) => {
      const where = `step ${n + 1}`;
      if (!list[n]) return [`${where} is missing`];
      if (!STEPS[n]) return [`${where} is not listed`];
      const { uses, ...found } = list[n];
      if (uses !== undefined) found.uses = String(uses).split('@')[0];
      if (n === 0) delete found.run;
      return [
        ...Object.keys(STEPS[n]).filter(key => !isDeepStrictEqual(found[key], STEPS[n][key]))
          .map(key => `${where}: ${key}`),
        ...(Object.keys(found).some(key => !Object.hasOwn(STEPS[n], key)) ? [`${where}: a key not listed`] : []),
      ];
    }).flat();
  }
  const STEPS_HELP = 'If this is meant, change STEPS in scripts/__tests__/deploy-security.test.mjs in the same pull '
    + 'request. If you did not mean to change the step, undo the change in the workflow.';
  const SHA = 'c'.repeat(40);
  const REPO = 'made-up/made-up';
  // The two questions, each as a list of arguments. The stand-in compares how many it got and then each one by itself.
  const STATUS_ASKED = ['api', `repos/${REPO}/compare/main...${SHA}`, '--jq', '.status'];
  const CHECKS_ASKED = ['api', '--paginate', `repos/${REPO}/commits/${SHA}/check-runs?filter=latest&per_page=100`];
  // It answers the two questions the step asks and no other. An empty answer prints nothing at all, not even a line.
  const GH = `#!/bin/sh
say() { if [ -n "$1" ]; then printf '%s\\n' "$1"; fi; }
${noted('gh')}
if ${asked(STATUS_ASKED)}; then say "$STUB_STATUS"; exit "$STUB_STATUS_EXIT"; fi
if ${asked(CHECKS_ASKED)}; then say "$STUB_CHECKS"; exit "$STUB_CHECKS_EXIT"; fi
exit 64
`;
  const row = (name, conclusion) => ({ name, conclusion, started_at: '2026-01-01T00:00:00Z', check_suite: { id: 1 } });
  const page = (...rows) => JSON.stringify({ check_runs: rows });
  const GREEN = page(row('test', 'success'), row('smoke', 'success'));
  // A run of the light suite is known by the name of its own row; its successes do not count.
  const passedBeside = name => page(row('test', 'success'), row('smoke', 'success'), row(name, 'success'));
  const inSuite = (id, ...rows) => rows.map(each => ({ ...each, check_suite: { id } }));

  /**
   * Where `jq` is on `path`, as a shell finds it. This test does not look into the folders itself: the guard against
   * live access refuses that for some of them.
   */
  function findJq(path) {
    const found = spawnSync('/bin/sh', ['-c', 'command -v jq'], { env: { PATH: path }, encoding: 'utf8' });
    need(found.status === 0 && found.stdout.trim() !== '', WORKFLOW, 'jq is needed to run the first step; install it');
    return resolve(found.stdout.trim());
  }

  // The files a step writes to hand something to a later step.
  const HANDED_ON = ['GITHUB_ENV', 'GITHUB_PATH', 'GITHUB_OUTPUT'];
  const NOTHING_LEFT = Object.fromEntries(HANDED_ON.map(name => [name, 'empty']));

  /**
   * Runs the step's script, or `run` in its place. Gives its exit status, for each file handed to later steps whether
   * it is empty, and the calls of `gh` that are not listed. What a file holds is not given: a failed check would print
   * it.
   */
  function runGate({ status = 'behind', statusExit = 0, checks = GREEN, checksExit = 0, breakGlass = 'false', run }) {
    const script = String(run ?? steps()[0].get('run')).replaceAll('${{ github.repository }}', REPO);
    need(!script.includes('${{'), WORKFLOW, 'the first step has an expression this test does not fill in');
    const jq = findJq(process.env.PATH ?? '');
    const dir = mkdtempSync(join(tmpdir(), 'deploy-check-'));
    try {
      writeFileSync(join(dir, 'gh'), GH);
      chmodSync(join(dir, 'gh'), 0o755);
      symlinkSync(jq, join(dir, 'jq'));
      writeFileSync(join(dir, 'step.sh'), script);
      const handedOn = HANDED_ON.map(name => [name, join(dir, name)]);
      for (const [, path] of handedOn) writeFileSync(path, '');
      // GitHub runs a step with no `shell` as `bash -e`. PATH holds the stand-in and jq only.
      const done = spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', join(dir, 'step.sh')], {
        cwd: dir,
        timeout: 20000,
        env: {
          PATH: dir, HOME: dir, DEPLOY_SHA: SHA, BREAK_GLASS: breakGlass, ...Object.fromEntries(handedOn),
          // A run by hand has the input, as `false` or `true`; one that starts by itself has none.
          GITHUB_EVENT_NAME: breakGlass === '' ? 'workflow_run' : 'workflow_dispatch',
          STUB_STATUS: status, STUB_STATUS_EXIT: String(statusExit), STUB_CHECKS: checks, STUB_CHECKS_EXIT: String(checksExit),
        },
      });
      // By what can be read, not by the size the file system gives: some files that read as text have none there.
      const state = ([name, path]) => [name, readFileSync(path).length === 0 ? 'empty' : 'not empty'];
      const calls = existsSync(join(dir, 'calls')) ? callsIn(readFileSync(join(dir, 'calls'), 'utf8')) : [];
      const stray = strays(calls, [['gh', ...STATUS_ASKED], ['gh', ...CHECKS_ASKED]]);
      return { exit: done.status, left: Object.fromEntries(handedOn.map(state)), stray };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** The runs a case is tried as: one that names no override input, both by hand and by itself. */
  const asEachRun = answers => ('breakGlass' in answers
    ? [runGate(answers)]
    : [runGate(answers), runGate({ ...answers, breakGlass: '' })]);

  it('runs the check first, with nothing that lets its failure pass', () => {
    const [, ...later] = steps();
    const { run: _run, ...rest } = job.steps[0];
    const env = { GH_TOKEN: '${{ github.token }}', BREAK_GLASS: '${{ inputs.break_glass }}' };
    expect(isDeepStrictEqual(rest, { name: 'Refuse an unverified SHA', env }), 'the first step is not the check alone')
      .toBe(true);
    const conditional = later.flatMap((step, n) => (step.has('if') ? [n + 2] : []));
    expect(conditional, 'numbers of later steps with their own condition').toEqual([]);
  });

  it('has each step as written here, in this order', () => {
    steps(); // says what is wrong where a step cannot be read
    expect(stepsDiff(job.steps), STEPS_HELP).toEqual([]);
  });

  it.each([
    ['a deploy secret in the env of another step', 'Build WE site',
      step => { step.env = { MADE_UP: '${{ secrets.CLOUDFLARE_API_TOKEN }}' }; }, 'step 6: a key not listed'],
    ['a build driver taken from the tree the build sees', 'Build WE site',
      step => { step.run = step.run.replace('clean/', 'web-everything/'); }, 'step 6: run'],
    ['an install that may move the lockfile', 'Install Wrangler',
      step => { step.run = 'npm install --no-save wrangler@4.106.0'; }, 'step 10: run'],
    ['a command run before the deploy', 'Deploy Worker + assets',
      step => { step.with.preCommands = './made-up.sh'; }, 'step 11: with'],
    ['a Node option on the deploy step', 'Deploy Worker + assets',
      step => { step.env = { NODE_OPTIONS: '--require ./made-up.js' }; }, 'step 11: a key not listed'],
  ])('sees %s', (_label, name, change, said) => {
    const doc = parse(source, WORKFLOW);
    alter(() => change(stepNamed(doc, 'deploy', name)));
    // Only its own line is looked for: after a change of the deploy, the case above is the one that says what to do.
    expect(stepsDiff(doc.jobs.deploy.steps), STEPS_HELP).toContain(said);
  });

  it('checks out the checked commit and the sibling repository, each as written here', () => {
    const [, ...later] = steps();
    const inputs = later.filter(step => /^actions\/checkout@/i.test(String(step.get('uses'))))
      .map(step => Object.fromEntries(mapOf(step.get('with') ?? {}, WORKFLOW, '`with` of a checkout')));
    expect(inputs.map((found, n) => isDeepStrictEqual(found, CHECKOUTS[n]))).toEqual(CHECKOUTS.map(() => true));
    const renamed = later.filter(step => Object.hasOwn(step.get('env') ?? {}, 'DEPLOY_SHA'));
    expect(renamed.length, 'later steps that give DEPLOY_SHA another value').toBe(0);
  });

  it.each([
    ['a commit on main with both checks green', {}],
    ['the tip of main', { status: 'identical' }],
    // A run that starts by itself has no override input: the step gets an empty text.
    ['an automatic run with no override input', { breakGlass: '' }],
    ['the tip of main with no override input', { status: 'identical', breakGlass: '' }],
    ['the manual override set to true', { status: 'ahead', breakGlass: 'true' }],
    ['a later run of a check that passed', {
      checks: page(row('test', 'success'), row('smoke', 'failure'),
        { ...row('smoke', 'success'), started_at: '2026-01-02T00:00:00Z' }),
    }],
    ['the manual override on a commit with a failed check', {
      checks: page(row('test', 'failure'), row('smoke', 'success')), breakGlass: 'true',
    }],
    ['successes from another suite than the light one', {
      checks: page(...inSuite(2, row('test', 'success'), row('smoke', 'success')), row('spec-tests (1)', 'success')),
    }],
    ['a row with no name beside the green ones', { checks: passedBeside(null) }],
    ['a name that only ends like a light run', { checks: passedBeside('made-up spec-tests (1)') }],
    ['a name that only starts like a light run', { checks: passedBeside('spec-tests (1) made-up') }],
    ['a name like a light run with no number', { checks: passedBeside('spec-tests (made-up)') }],
  ])('goes on for %s', (_label, answers) => {
    const runs = asEachRun(answers);
    expect(runs).toEqual(runs.map(() => ({ exit: 0, left: NOTHING_LEFT, stray: [] })));
  });

  it.each(HANDED_ON)('says that %s is not empty, with no text of it', name => {
    const run = `echo made-up-value >> "$${name}"`;
    expect(runGate({ run })).toEqual({ exit: 0, left: { ...NOTHING_LEFT, [name]: 'not empty' }, stray: [] });
  });

  it('tells a call of gh that is not listed, also where the script stops after it', () => {
    const run = `gh api "repos/${REPO}/compare/main...${SHA}" "--jq .status" || true\ngh '' made-up\nexit 1`;
    // Joined, the first call is as long as the listed question about the checks, so it is told by its arguments.
    expect(runGate({ run }).stray).toEqual([
      'call 1: argument 2', 'call 1: argument 3', 'call 2 is not a listed call, and has an empty argument',
    ]);
  });

  it('has a stand-in for gh that answers only when each argument comes on its own', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-stand-in-'));
    try {
      writeFileSync(join(dir, 'gh'), GH);
      const env = { PATH: dir, HOME: dir, STUB_STATUS: '', STUB_STATUS_EXIT: '0', STUB_CHECKS: '', STUB_CHECKS_EXIT: '0' };
      const exits = list => list.map(args => spawnSync('/bin/sh', [join(dir, 'gh'), ...args], { env }).status);
      expect(exits([STATUS_ASKED, CHECKS_ASKED])).toEqual([0, 0]);
      const [api, path, jq, field] = STATUS_ASKED;
      const other = [
        [api, path, `${jq} ${field}`], [api, path, `${jq} ${field}`, ''], [`${api}><${path}`, jq, field],
        [path, api, jq, field],
        // Joined into one, or one argument more.
        ...[STATUS_ASKED, CHECKS_ASKED].flatMap(list => [[list.join(' ')], [...list, '']]),
        // As many as asked, with one of them wrong.
        ...[STATUS_ASKED, CHECKS_ASKED].flatMap(list => list.map((_, n) => list.with(n, 'made-up'))),
      ];
      expect(exits(other)).toEqual(other.map(() => 64));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['a commit ahead of main', { status: 'ahead' }],
    ['a commit that has parted from main', { status: 'diverged' }],
    ['a failed required check', { checks: page(row('test', 'success'), row('smoke', 'failure')) }],
    ['a missing required check', { checks: page(row('test', 'success')) }],
    ['a failed test check beside a green smoke check', {
      checks: page(row('test', 'failure'), row('smoke', 'success')),
    }],
    ['a missing test check beside a green smoke check', { checks: page(row('smoke', 'success')) }],
    ['a skipped required check', { checks: page(row('test', 'success'), row('smoke', 'skipped')) }],
    ['a cancelled required check', { checks: page(row('test', 'success'), row('smoke', 'cancelled')) }],
    ['an unfinished required check', { checks: page(row('test', 'success'), row('smoke', null)) }],
    ['a later run of a check that failed', {
      checks: page({ ...row('smoke', 'failure'), started_at: '2026-01-02T00:00:00Z' }, row('test', 'success'),
        row('smoke', 'success')),
    }],
    ['a check with no suite id', {
      checks: page(row('test', 'success'), { ...row('smoke', 'success'), check_suite: {} }),
    }],
    ['a success from the light suite only', {
      checks: page(row('test', 'success'), row('smoke', 'success'), row('spec-tests (1)', 'success')),
    }],
    ['an empty answer about main', { status: '' }],
    ['an empty answer about the checks', { checks: '' }],
    ['a failing gh on the question about main', { statusExit: 1 }],
    ['a failing gh on the question about the checks', { checksExit: 1 }],
    ['a run with no override input', { status: 'ahead', breakGlass: '' }],
    ['an override input that is not "true"', { status: 'ahead', breakGlass: 'yes' }],
    ['a light run with no suite id', {
      checks: page(row('test', 'success'), row('smoke', 'success'),
        { ...row('spec-tests (1)', 'success'), check_suite: {} }),
    }],
    ['a later failure in the light suite', {
      checks: page(...inSuite(2, row('test', 'success'), row('smoke', 'success')), row('spec-tests (1)', 'success'),
        { ...row('smoke', 'failure'), started_at: '2026-01-02T00:00:00Z' }),
    }],
    ['a check whose suite id is text', {
      checks: page(row('test', 'success'), { ...row('smoke', 'success'), check_suite: { id: '1' } }),
    }],
    ['a neutral required check',{ checks: page(row('test', 'success'), row('smoke', 'neutral')) }],
    ['a required check that ran out of time', { checks: page(row('test', 'success'), row('smoke', 'timed_out')) }],
    ['an override input of "1"', { status: 'ahead', breakGlass: '1' }],
    ['an override input in capitals', { status: 'ahead', breakGlass: 'TRUE' }],
    ['an override input that only holds the word', { status: 'ahead', breakGlass: 'not true' }],
    ['a failing gh with no answer about main', { status: '', statusExit: 1 }],
    ['successes from a second light suite', {
      checks: page(row('spec-tests (1)', 'success'),
        ...inSuite(2, row('test', 'success'), row('smoke', 'success'), row('spec-tests (2)', 'success'))),
    }],
    ['successes from a light run with a longer number', {
      checks: page(row('test', 'success'), row('smoke', 'success'), row('spec-tests (12)', 'success')),
    }],
  ])('stops for %s', (_label, answers) => {
    const runs = asEachRun(answers);
    expect(runs).toEqual(runs.map(() => ({ exit: 1, left: NOTHING_LEFT, stray: [] })));
  });

  it('says that jq is needed where there is none, and does not pass', () => {
    expect(() => findJq(join(tmpdir(), 'made-up-no-such-folder')))
      .toThrow(new Error(`${WORKFLOW}: jq is needed to run the first step; install it`));
  });
});

// Publishing the package: only a release, and one way at a time. The stored token is used unless the repository
// variable says npm's trusted publishing, and then no stored token is given to the step that publishes.
describe('publishing: only a release, and one way at a time', () => {
  const RELEASE = `${W}release-please.yml`;
  const BY_HAND = `${W}publish-contracts.yml`;
  const VARIABLE = 'vars.NPM_TRUSTED_PUBLISHING';
  const ON = `${VARIABLE} == 'true'`;
  const OFF = `${VARIABLE} != 'true'`;
  const PUBLISH = 'npm publish "$RUNNER_TEMP/pack/package.tgz" --provenance --access public';
  const DRY = " ${{ inputs.dry-run && '--dry-run' || '' }}";
  const UPLOAD = "steps.newest.outputs.upload == 'true'";
  const DRY_LOG = DRY.replace("'--dry-run'", "'--dry-run --loglevel verbose'");
  const SAY = 'Say how this publishes';
  const PACK = 'Pack the package, and refuse one that is not whole';
  const SAME = 'Check the packed file is the one that was made';
  const EXPECTED = 'Check the packed package is the one expected';
  const NEWEST = 'Say whether there is something to upload';
  const SETUP_NODE = 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020';
  const CHECKOUT = {
    uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', 'timeout-minutes': 3, with: { 'fetch-depth': 50 },
  };
  const HISTORY = { name: 'Fetch main history (blobless)', 'timeout-minutes': 9, run: 'sh scripts/ci/fetch-main-history.sh' };
  const OWN_HISTORY = {
    name: "Fetch this commit's own history (blobless)", 'timeout-minutes': 4,
    run: 'git -c http.version=HTTP/1.1 fetch --no-tags --filter=blob:none --depth=1000000 origin "$COMMIT"',
  };
  const installing = flags => [
    { uses: SETUP_NODE, with: { 'node-version': 20 } },
    { name: 'Set up pnpm', run: 'node scripts/ci/setup-pnpm.mjs' },
    { name: 'Install', run: `pnpm install --frozen-lockfile${flags}` },
  ];
  const HEALTH = { name: 'Repo health gate', run: 'npm run check:standards' };
  const WHICH = 'Say which version this release is';
  /** The version of the release, as the job named `from` says it. */
  const versionOf = from => ({ VERSION: `\${{ needs.${from}.outputs.version }}` });
  const packing = from => [
    {
      name: PACK, id: 'pack', env: versionOf(from),
      run: 'out="$RUNNER_TEMP/pack"\nmkdir -p "$out/unpacked"\n(cd contracts && npm pack --pack-destination "$out" --ignore-scripts)\n'
        + 'mv "$out"/*.tgz "$out/package.tgz"\ntar -xzf "$out/package.tgz" -C "$out/unpacked"\n'
        + 'node scripts/ci/check-packed-package.mjs "$out/unpacked/package"\n'
        + 'if ! jq -e --arg version "$VERSION" \'.name == "@webeverything/contracts" and .version == $version'
        + ' and ($version | test("^[0-9]+\\\\.[0-9]+\\\\.[0-9]+$"))\' "$out/unpacked/package/package.json" > /dev/null 2>&1; then\n'
        + '  echo "::error::The packed package does not have the name and version of the release."\n  exit 1\nfi\n'
        + 'sum="$(sha256sum "$out/package.tgz")"\n'
        + 'echo "sha256=${sum%% *}" >> "$GITHUB_OUTPUT"\n',
    },
    {
      name: 'Keep the packed file for the publish job',
      uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02',
      with: {
        name: 'contracts-package', path: '${{ runner.temp }}/pack/package.tgz', 'if-no-files-found': 'error',
        overwrite: true, 'retention-days': 7,
      },
    },
  ];
  const COMMIT = '${{ github.sha }}';
  /** The job that publishes, whole: it checks nothing out and installs nothing. */
  const publishJob = (start, from, dry, dryLogged) => ({
    ...start,
    'runs-on': 'ubuntu-latest',
    if: "github.ref_type == 'tag'",
    environment: 'npm-publish',
    concurrency: { group: 'npm-publish-contracts', 'cancel-in-progress': false, queue: 'max' },
    'timeout-minutes': 15,
    permissions: { 'id-token': 'write' },
    steps: [
      { name: SAY, env: { TRUSTED_PUBLISHING: `\${{ ${VARIABLE} }}` } },
      {
        uses: SETUP_NODE,
        with: { 'node-version': `\${{ ${ON} && 24 || 20 }}`, 'registry-url': 'https://registry.npmjs.org' },
      },
      {
        name: 'Take the packed file',
        uses: 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093',
        with: { name: 'contracts-package', path: '${{ runner.temp }}/pack' },
      },
      {
        name: SAME, env: { EXPECTED: '${{ needs.pack.outputs.sha256 }}' },
        run: 'sum="$(sha256sum "$RUNNER_TEMP/pack/package.tgz")"\n'
          + 'if [ "${sum%% *}" != "$EXPECTED" ]; then echo "::error::The packed file is not the one that was made."; exit 1; fi\n',
      },
      { name: EXPECTED, env: versionOf(from) },
      { name: NEWEST, id: 'newest', env: { ...versionOf(from), DRY_RUN: '${{ inputs.dry-run }}' } },
      { name: 'Publish with trusted publishing', if: `${ON} && ${UPLOAD}`, run: `${PUBLISH}${dryLogged}` },
      {
        name: 'Publish', if: `${OFF} && ${UPLOAD}`, run: `${PUBLISH}${dry}`,
        env: { NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}' },
      },
    ],
  });
  const packJob = (start, steps) => ({
    ...start,
    'runs-on': 'ubuntu-latest',
    permissions: { contents: 'read' },
    outputs: { sha256: '${{ steps.pack.outputs.sha256 }}' },
    steps,
  });
  // Each of the two files, whole but for its name. The scripts left out here are run below.
  const SHAPE = {
    [RELEASE]: {
      on: { push: { branches: ['main'] } },
      permissions: {},
      jobs: {
        'release-please': {
          'runs-on': 'ubuntu-latest',
          permissions: { contents: 'write', 'pull-requests': 'write' },
          steps: [{
            uses: 'googleapis/release-please-action@5c625bfb5d1ff62eadeeb3772007f7f66fdcf071',
            with: {
              'config-file': 'release-please-config.json', 'manifest-file': '.release-please-manifest.json',
              'skip-github-release': true,
            },
          }],
        },
      },
    },
    [BY_HAND]: {
      on: {
        workflow_dispatch: {
          inputs: {
            'dry-run': { description: 'Run npm publish with --dry-run (no upload)', type: 'boolean', default: true },
          },
        },
      },
      permissions: {},
      jobs: {
        expected: {
          'runs-on': 'ubuntu-latest', permissions: { contents: 'read' },
          outputs: { version: '${{ steps.expected.outputs.version }}' },
          steps: [{
            name: WHICH, id: 'expected', 'timeout-minutes': 5,
            env: { GH_TOKEN: '${{ github.token }}', DRY_RUN: '${{ inputs.dry-run }}' },
          }],
        },
        check: {
          needs: 'expected', 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' },
          steps: [
            { ...CHECKOUT, with: { ref: COMMIT, ...CHECKOUT.with } }, HISTORY, { ...OWN_HISTORY, env: { COMMIT } },
            ...installing(''), HEALTH,
          ],
        },
        pack: packJob({ needs: ['expected', 'check'] }, [
          { ...CHECKOUT, with: { ref: COMMIT } }, ...installing(' --ignore-scripts --ignore-pnpmfile'), ...packing('expected'),
        ]),
        publish: publishJob({ needs: ['expected', 'pack'] }, 'expected', DRY, DRY_LOG),
      },
    },
  };
  /** The files whose jobs pack and publish. */
  const PACKERS = [BY_HAND];
  /** The steps whose script is run below and not compared as text. */
  const RUN_BELOW = [SAY, EXPECTED, WHICH, NEWEST];

  /** Where `doc` is not as SHAPE has `file`: keys and numbers written here, no text of the file. */
  function publishingDiff(doc, file) {
    const { name: _name, jobs = {}, ...top } = doc;
    const { jobs: listedJobs, ...listedTop } = SHAPE[file];
    const found = isDeepStrictEqual(top, listedTop) ? [] : ['what starts it, its rights or a key of the whole file'];
    if (!isDeepStrictEqual(Object.keys(jobs), Object.keys(listedJobs))) found.push('the jobs it has');
    for (const [id, { steps: listed, ...listedJob }] of Object.entries(listedJobs)) {
      const { steps = [], ...job } = jobs[id] ?? {};
      if (!isDeepStrictEqual(job, listedJob)) found.push(`job ${id}: a key other than its steps`);
      for (let n = 0; n < Math.max(steps.length, listed.length); n += 1) {
        const { run, ...step } = steps[n] ?? {};
        const whole = run === undefined || RUN_BELOW.includes(step.name) ? step : { ...step, run };
        if (!isDeepStrictEqual(whole, listed[n] ?? {})) found.push(`job ${id}: step ${n + 1}`);
      }
    }
    return found;
  }

  // A command of npm, pnpm or yarn with `publish` in it, also behind npx, an option or a version. Not a line of text.
  const PUBLISHING = /\b(npm|pnpm|yarn)(@[\w.^~-]+)?\b[^;&|\n]*?\s(stage\s+)?publish(?![\w-])/;
  const publishes = run => workflowCommands(run).some(command => PUBLISHING.test(command));
  const PUBLISHERS = ['publish-contracts.yml publish Publish with trusted publishing', 'publish-contracts.yml publish Publish'];
  /**
   * Every step of every workflow that runs a publish, as `file job step`. One that is not listed is told by numbers: a
   * job id and a step name are text of the file.
   */
  const publishers = load => readdirSync(join(ROOT, W)).map(name => `${W}${name}`).flatMap(file => Object
    .entries(load(file).jobs ?? {}).flatMap(([id, job], j) => (job.steps ?? []).flatMap((step, s) => {
      if (!publishes(step.run)) return [];
      const told = `${file.slice(W.length)} ${id} ${step.name}`;
      return [PUBLISHERS.includes(told) ? told : `${file.slice(W.length)} job ${j + 1} step ${s + 1}`];
    })));
  const loaded = file => parse(read(file), file);

  it.each(Object.keys(SHAPE))('publishes %s as written here', file => {
    expect(publishingDiff(loaded(file), file)).toEqual([]);
  });

  it('has no other step that publishes, in any workflow', () => {
    expect(publishers(loaded).sort()).toEqual([...PUBLISHERS].sort());
  });

  it.each([
    'cd contracts && npm publish', 'npm stage publish', 'pnpm publish', 'pnpm -r publish', 'yarn npm publish',
    'npx npm@11 publish', 'npm --prefix contracts publish',
    ...['&&', '||', ';', '|', '&'].map(separator => `echo x ${separator} npm publish`),
    '(echo x && npm publish)', 'echo "$(npm publish)"', 'echo x \\\n && npm publish',
    'echo x && "n"pm publish',
    '# note \\\nnpm publish', 'echo x # note \\\nnpm publish', 'echo x \\\\\nnpm publish',
  ])('sees a step that publishes somewhere else, with %s', command => {
    const doc = loaded(RELEASE);
    alter(() => doc.jobs['release-please'].steps.push({ name: 'made up', run: command }));
    const load = file => (file === RELEASE ? doc : loaded(file));
    const at = `job 1 step ${doc.jobs['release-please'].steps.length}`;
    expect(publishers(load)).toContain(`release-please.yml ${at}`);
    expect(publishers(load).join('\n')).not.toContain('made up');
  });

  const named = (doc, name) => stepNamed(doc, 'publish', name);
  const TRUSTED = 'Publish with trusted publishing';
  const packStep = (doc, name) => stepNamed(doc, 'pack', name);
  const setup = doc => named(doc, TRUSTED) && doc.jobs.publish.steps.find(step => step.uses === SETUP_NODE);
  it.each([
    ['the stored token given to the trusted step', doc => {
      named(doc, TRUSTED).env = { NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}' };
    }],
    ['the token step without its condition, so that both publish', doc => { delete named(doc, 'Publish').if; }],
    ['the trusted step without its condition', doc => { delete named(doc, TRUSTED).if; }],
    ['both steps under one condition', doc => { named(doc, 'Publish').if = ON; }],
    ['another variable deciding', doc => { named(doc, TRUSTED).if = "vars.MADE_UP == 'true'"; }],
    ['the token tried when the trusted way fails', doc => {
      named(doc, TRUSTED)['continue-on-error'] = true;
      named(doc, 'Publish').if = `failure() || ${OFF}`;
    }],
    ['an older Node for trusted publishing', doc => { setup(doc).with['node-version'] = 20; }],
    ['a refused setting that stops nothing', doc => { named(doc, SAY)['continue-on-error'] = true; }],
    ['one more step after the publish', doc => { doc.jobs.publish.steps.push({ name: 'made up', run: 'true' }); }],
    ['an install in the job that publishes', doc => {
      doc.jobs.publish.steps.unshift({ name: 'Install', run: 'pnpm install --frozen-lockfile' });
    }],
    ['a checkout in the job that publishes', doc => { doc.jobs.publish.steps.unshift({ ...CHECKOUT }); }],
    ['the identity token for the job that installs', doc => { rightsBlock(doc, 'pack')['id-token'] = 'write'; }],
    ['no environment on the job that publishes', doc => { delete doc.jobs.publish.environment; }],
    ['another environment', doc => { doc.jobs.publish.environment = 'made-up'; }],
    ['another registry for the whole job', doc => { doc.jobs.publish.env = { npm_config_registry: 'https://made-up' }; }],
    ['the packed file not compared', doc => { named(doc, SAME).run = 'true'; }],
    ['a comparison that stops nothing', doc => { named(doc, SAME)['continue-on-error'] = true; }],
    ['the expected package not checked', doc => {
      doc.jobs.publish.steps = doc.jobs.publish.steps.filter(step => step.name !== EXPECTED);
    }],
    ['that check stopping nothing', doc => { named(doc, EXPECTED)['continue-on-error'] = true; }],
    ['a package that is not checked', doc => { packStep(doc, PACK).run = 'true'; }],
    ['a refused package that stops nothing', doc => { packStep(doc, PACK)['continue-on-error'] = true; }],
  ])('sees %s', (_label, change) => {
    for (const file of PACKERS) {
      const doc = loaded(file);
      alter(() => change(doc));
      expect(publishingDiff(doc, file), file).not.toEqual([]);
    }
  });

  /** The one step of the file that makes the release request. */
  const action = doc => doc.jobs['release-please'].steps[0];
  const added = step => doc => { doc.jobs['release-please'].steps.push(step); };
  it.each([
    ['the release tool let make the release and its tag', doc => { delete action(doc).with['skip-github-release']; }],
    ['the release tool told to make the release', doc => { action(doc).with['skip-github-release'] = false; }],
    ['no release request made', doc => { action(doc).with['skip-github-pull-request'] = true; }],
    ['another token for the release tool', doc => { action(doc).with.token = '${{ secrets.MADE_UP }}'; }],
    ['a start of another workflow', added({ name: 'made up', run: 'gh workflow run publish-contracts.yml' })],
    ['a pack of the package', added({ name: 'made up', run: 'cd contracts && npm pack' })],
    ['a release made by a step', added({ name: 'made up', run: 'gh release create contracts-v1.2.3' })],
    ['code of the repository checked out', added({ ...CHECKOUT })],
    ['a second job', doc => { doc.jobs.start = { 'runs-on': 'ubuntu-latest', steps: [{ run: 'true' }] }; }],
    ['a right to start workflows', doc => { rightsBlock(doc, 'release-please').actions = 'write'; }],
    ['one more branch that starts it', doc => { doc.on.push.branches.push('made-up/**'); }],
  ])('sees %s', (_label, change) => {
    const doc = loaded(RELEASE);
    alter(() => change(doc));
    expect(publishingDiff(doc, RELEASE)).not.toEqual([]);
  });

  it.each([
    ['a pushed tag starting it', doc => { doc.on.push = { tags: ['contracts-v*'] }; }],
    ['a push to main starting it', doc => { doc.on.push = { branches: ['main'] }; }],
    ['a new release starting it', doc => { doc.on.release = { types: ['published'] }; }],
    ['another workflow calling it', doc => { doc.on.workflow_call = {}; }],
    ['a run by hand that publishes unless told not to', doc => {
      doc.on.workflow_dispatch.inputs['dry-run'].default = false;
    }],
    ['a version asked for by hand again', doc => { doc.on.workflow_dispatch.inputs.version = { type: 'string' }; }],
    ['a commit handed on from the first job again', doc => { doc.jobs.expected.outputs.commit = 'made-up'; }],
    ['a pack of what the ref says then, not of the run\'s commit', doc => { delete doc.jobs.pack.steps[0].with.ref; }],
    ['main packed, not the run\'s commit', doc => { doc.jobs.pack.steps[0].with.ref = 'main'; }],
    ['the history of another commit fetched', doc => {
      stepNamed(doc, 'check', OWN_HISTORY.name).env.COMMIT = 'main';
    }],
    ['the ref checked, not the run\'s commit', doc => { delete doc.jobs.check.steps[0].with.ref; }],
    ['a publish job that also runs off a tag', doc => { delete doc.jobs.publish.if; }],
    ['a dry run let to the publish job off a tag', doc => {
      doc.jobs.publish.if = "github.ref_type == 'tag' || inputs.dry-run";
    }],
    ['a pack that does not wait for the check', doc => { doc.jobs.pack.needs = ['expected']; }],
    ['a check that stops nothing', doc => { stepNamed(doc, 'check', HEALTH.name)['continue-on-error'] = true; }],
    ['a check job that may fail', doc => { doc.jobs.check['continue-on-error'] = true; }],
    ['a pack also after a failed check', doc => { doc.jobs.pack.if = 'always()'; }],
    ['the check in the job that packs', doc => { doc.jobs.pack.steps.splice(4, 0, { ...HEALTH }); }],
    ['install scripts in the job that packs', doc => { packStep(doc, 'Install').run = 'pnpm install --frozen-lockfile'; }],
    ['a file handed on by the check', doc => {
      doc.jobs.check.steps.push({ uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02', with: { path: '.' } });
    }],
    ['an upload without being told to', doc => { named(doc, 'Publish').if = OFF; }],
    ['a trusted upload without being told to', doc => { named(doc, TRUSTED).if = ON; }],
    ['a version step that stops nothing', doc => { stepNamed(doc, 'expected', WHICH)['continue-on-error'] = true; }],
    ['a dry run that asks no tag said for every run', doc => {
      stepNamed(doc, 'expected', WHICH).env.DRY_RUN = 'true';
    }],
    ['another version compared', doc => { packStep(doc, PACK).env.VERSION = '1.2.3'; }],
    ['no look at the latest published version', doc => {
      doc.jobs.publish.steps = doc.jobs.publish.steps.filter(step => step.name !== NEWEST);
    }],
    ['that look stopping nothing', doc => { named(doc, NEWEST)['continue-on-error'] = true; }],
    ['two publishes let to run at once', doc => { delete doc.jobs.publish.concurrency; }],
    ['a third publish cancelling the one that waits', doc => { delete doc.jobs.publish.concurrency.queue; }],
    ['a publish that may hang for hours', doc => { delete doc.jobs.publish['timeout-minutes']; }],
    ['another version compared before the publish', doc => { named(doc, EXPECTED).env.VERSION = '1.2.3'; }],
  ])('sees %s', (_label, change) => {
    const doc = loaded(BY_HAND);
    alter(() => change(doc));
    expect(publishingDiff(doc, BY_HAND)).not.toEqual([]);
  });

  /** Where a tool is on `path`, as a shell finds it. */
  function findTool(name, file) {
    const found = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
    need(found.status === 0 && found.stdout.trim() !== '', file, `${name} is needed to run a step here; install it`);
    return resolve(found.stdout.trim());
  }

  // A failed check prints what it compared. So the text a script printed or wrote is turned into words written here.
  const wroteAs = (text, ids) => {
    if (text === '') return 'empty';
    return text.trimEnd().split('\n').map(line => {
      const [key, ...rest] = line.split('=');
      const value = rest.join('=');
      if (!['version', 'commit', 'upload'].includes(key)) return 'other text';
      const name = Object.keys(ids).find(one => ids[one] === value);
      if (name) return `${key}=${name}`;
      return ['1.2.3', 'true', 'false'].includes(value) ? line : 'other text';
    }).join(' ');
  };
  const saidAs = (text, line) => {
    if (text === line) return 'that line only';
    if (text === '') return 'nothing';
    return text.includes(line) ? 'that line and more' : 'other text';
  };

  /**
   * Where the calls a script made, each a program and its arguments, are not the calls of `listed`: numbers only, as an
   * argument may hold anything the script had.
   */
  function callsDiff(made, listed) {
    const found = [];
    for (let c = 0; c < Math.max(made.length, listed.length); c += 1) {
      if (!made[c]) found.push(`call ${c + 1} is not made`);
      else if (!listed[c]) found.push(`call ${c + 1} is one more than listed`);
      else if (made[c][0] !== listed[c][0]) found.push(`call ${c + 1} is of another program`);
      else if (made[c].length !== listed[c].length) {
        const empty = made[c].includes('') ? ', one of them empty' : '';
        found.push(`call ${c + 1} has another number of arguments${empty}`);
      }
      else {
        found.push(...made[c].flatMap((arg, n) => {
          if (arg === listed[c][n]) return [];
          return [`call ${c + 1}: argument ${n}${arg === '' ? ' is empty' : ''}`];
        }));
      }
    }
    return found;
  }

  /**
   * Runs a step's script with `stubs` as the only tools beside `tools`. GitHub runs it as `bash -e`. What it printed
   * and what it asked are given by a function, so that a failed check of the whole result does not print them.
   */
  function runScript(script, { env = {}, stubs = {}, tools = [], folders = [], file = BY_HAND, ids = {} } = {}) {
    need(!script.includes('${{'), file, 'a step run here has an expression this test does not fill in');
    const found = tools.map(name => [name, findTool(name, file)]);
    const dir = mkdtempSync(join(tmpdir(), 'publish-step-'));
    try {
      for (const [name, path] of found) symlinkSync(path, join(dir, name));
      for (const name of folders) mkdirSync(join(dir, name));
      for (const [name, text] of Object.entries(stubs)) {
        writeFileSync(join(dir, name), text);
        chmodSync(join(dir, name), 0o755);
      }
      writeFileSync(join(dir, 'step.sh'), script);
      writeFileSync(join(dir, 'output'), '');
      const done = spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', join(dir, 'step.sh')], {
        cwd: dir, timeout: 20000, encoding: 'utf8',
        env: { PATH: dir, HOME: dir, GITHUB_OUTPUT: join(dir, 'output'), ...env },
      });
      // What a stand-in was asked.
      const calls = readdirSync(dir).includes('calls') ? callsIn(readFileSync(join(dir, 'calls'), 'utf8')) : [];
      const left = wroteAs(readFileSync(join(dir, 'output'), 'utf8'), ids);
      return { exit: done.status, left, printed: () => done.stdout + done.stderr, calls: () => calls };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const say = (file, value) => runScript(String(named(loaded(file), SAY).run),
    { env: value === undefined ? {} : { TRUSTED_PUBLISHING: value }, file });

  describe.each(PACKERS)('how %s says it publishes', file => {
    it.each([[undefined, 'stored token'], ['', 'stored token'], ['false', 'stored token'], ['true', 'trusted publishing']])(
      'goes on when the variable is %j', (value, way) => {
        const run = say(file, value);
        expect(run.exit).toBe(0);
        const text = run.printed();
        const said = text.includes(way) ? way : text === '' ? 'nothing' : 'other text';
        expect(said, 'how the step says it publishes').toBe(way);
      });

    // Made-up values. None of them may come back in what the step prints.
    it.each([
      'TRUE', 'True', 'yes', '1', ' true', 'true ', "made_up_name='made up secret with blanks'",
      'made_up_name=made-up-first-line\nmade-up-second-line', 'made-up-value-cut-sho',
    ])('stops for %j, and does not print it', value => {
      const run = say(file, value);
      expect(run.exit).toBe(1);
      const line = '::error::The variable NPM_TRUSTED_PUBLISHING must be true, false or unset.\n';
      expect(saidAs(run.printed(), line)).toBe('that line only');
    });
  });

  const REPO = 'made-up/made-up';
  const manifestAsked = ref => [
    'api', '-H', 'Accept: application/vnd.github.raw+json',
    `repos/${REPO}/contents/.release-please-manifest.json?ref=${ref}`,
  ];
  const DRAFT_ASKED = ['api', `repos/${REPO}/releases/tags/contracts-v1.2.3`, '--jq', '.draft'];
  const COMMIT_ASKED = ['api', `repos/${REPO}/commits/tags/contracts-v1.2.3`, '--jq', '.sha'];
  // The questions about the rule for release tags. The numbers of the rule sets are made up.
  const RULES_ASKED = ['api', '--paginate', `repos/${REPO}/rulesets?targets=tag&per_page=100`];
  const ruleAsked = id => ['api', `repos/${REPO}/rulesets/${id}`];
  const PLACE_ASKED = ['api', `repos/${REPO}/environments/npm-publish`];
  const place = (reviewers, ...more) => JSON.stringify(
    { name: 'npm-publish', protection_rules: [{ type: 'branch_policy' }, { type: 'required_reviewers', reviewers }, ...more] });
  const PERSON = { type: 'User', reviewer: { login: 'made-up-person' } };
  const RULES = [{ type: 'creation' }, { type: 'update', parameters: { update_allows_fetch_and_merge: false } }, { type: 'deletion' }];
  const ADMIN = { actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'always' };
  const ruleSet = ({ include = ['refs/tags/contracts-v*'], exclude = [], ...change } = {}) => JSON.stringify(
    { target: 'tag', enforcement: 'active', conditions: { ref_name: { include, exclude } }, rules: RULES, ...change });
  const LISTED = '[{"id":11}]';
  // It answers the questions listed and no other. 404, 422 and 500 are answers GitHub gives with a status.
  const gh = answers => `#!/bin/sh
${noted('gh')}
answer() {
  case "$1" in
    404) echo '{"message":"Not Found"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
    422) echo '{"message":"No commit found for SHA"}'; echo 'gh: No commit found for SHA (HTTP 422)' >&2; exit 1 ;;
    500) echo 'gh: made up (HTTP 500)' >&2; exit 1 ;;
    'then 500 '*) printf '%s\\n' "${'$'}{1#then 500 }"; echo 'gh: made up (HTTP 500)' >&2; exit 1 ;;
  esac
  if [ -n "$1" ]; then printf '%s\\n' "$1"; fi
  exit 0
}
${answers.map(([list, name]) => `if ${asked(list)}; then answer "$${name}"; fi`).join('\n')}
exit 64
`;

  // A made-up history, in a repository on disk that the steps fetch from. `side` came in by the merge `merged`.
  let made;
  function history() {
    if (made) return made;
    const dir = mkdtempSync(join(tmpdir(), 'made-up-history-'));
    const origin = join(dir, 'made-up', 'made-up.git');
    mkdirSync(origin, { recursive: true });
    const git = args => {
      const done = spawnSync('git', ['-C', origin, ...args], {
        encoding: 'utf8', input: '', timeout: 20000,
        env: {
          PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'made up', GIT_AUTHOR_EMAIL: 'made-up@example.invalid',
          GIT_COMMITTER_NAME: 'made up', GIT_COMMITTER_EMAIL: 'made-up@example.invalid',
        },
      });
      need(done.status === 0, BY_HAND, 'git could not make the history of this test');
      return done.stdout.trim();
    };
    git(['init', '--quiet', '--bare']);
    git(['config', 'uploadpack.allowFilter', 'true']);
    git(['config', 'uploadpack.allowAnySHA1InWant', 'true']);
    const tree = git(['mktree']);
    const commit = (word, ...parents) => git(['commit-tree', tree, ...parents.flatMap(one => ['-p', one]), '-m', word]);
    const old = commit('old');
    const before = commit('before', old);
    const side = commit('side', before);
    const merged = commit('merged', before, side);
    const run = commit('run', merged);
    const ahead = commit('ahead', run);
    const branch = commit('branch', old);
    git(['update-ref', 'refs/heads/main', ahead]);
    git(['update-ref', 'refs/heads/other', branch]);
    made = { dir, server: `file://${dir}`, ids: { old, before, side, merged, run, ahead, branch } };
    return made;
  }
  afterAll(() => { if (made) rmSync(made.dir, { recursive: true, force: true }); });

  /**
   * Runs the step that settles the version. `at` names the commit of the run in the made-up history, `tag` that of the
   * release tag. `sets` are the answers about the rule sets 11 and 22.
   */
  function which({
    at = 'run', tag = at, manifest = '{"contracts":"1.2.3"}', draft = 'false', commit,
    ref = 'refs/tags/contracts-v1.2.3', dry = 'false', server, list = LISTED, sets = [ruleSet()], environment = place([PERSON]),
  } = {}) {
    const { ids, server: origin } = history();
    const tagged = commit ?? ids[tag];
    const temp = mkdtempSync(join(tmpdir(), 'which-'));
    try {
      writeFileSync(join(temp, 'summary'), '');
      const run = runScript(String(stepNamed(loaded(BY_HAND), 'expected', WHICH).run), {
        env: {
          GITHUB_REPOSITORY: REPO, GITHUB_SHA: ids[at], GITHUB_REF: ref, GITHUB_SERVER_URL: server ?? origin,
          GITHUB_STEP_SUMMARY: join(temp, 'summary'), RUNNER_TEMP: temp, DRY_RUN: dry,
          STUB_MANIFEST: manifest, STUB_DRAFT: draft, STUB_COMMIT: tagged,
          STUB_LIST: list, STUB_SET_11: sets[0] ?? '', STUB_SET_22: sets[1] ?? '', STUB_PLACE: environment,
        },
        stubs: {
          gh: gh([[RULES_ASKED, 'STUB_LIST'], [ruleAsked(11), 'STUB_SET_11'], [ruleAsked(22), 'STUB_SET_22'], [PLACE_ASKED, 'STUB_PLACE'],
            [manifestAsked(ids[at]), 'STUB_MANIFEST'], [DRAFT_ASKED, 'STUB_DRAFT'], [COMMIT_ASKED, 'STUB_COMMIT']]),
        },
        tools: ['jq', 'grep', 'git'], ids,
      });
      const named = readFileSync(join(temp, 'summary'), 'utf8') === `Packed commit: ${ids[at]}\n`;
      return { ...run, named };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const ruleCalls = (...numbers) => [['gh', ...RULES_ASKED], ...numbers.map(id => ['gh', ...ruleAsked(id)])];
  const askedFor = at => {
    const { ids } = history();
    return [...ruleCalls(11), ['gh', ...PLACE_ASKED], ['gh', ...DRAFT_ASKED], ['gh', ...COMMIT_ASKED], ['gh', ...manifestAsked(ids[at])]];
  };

  describe('the version that is published', () => {
    it.each(['run', 'merged', 'before', 'old', 'ahead'])(
      'takes the release of the tag the run is on, at `%s`, a commit main has been at', at => {
        const run = which({ at });
        expect(run).toMatchObject({ exit: 0, left: 'version=1.2.3', named: true });
        expect(callsDiff(run.calls(), askedFor(at))).toEqual([]);
      });

    it.each([['on another branch', 'branch'], ['on a commit from inside a merged pull request', 'side']])(
      'stops when the run and its tag are %s', (_label, at) => {
        const run = which({ at });
        expect(run).toMatchObject({ exit: 1, left: 'empty' });
        expect(saidAs(run.printed(), 'is not on a commit that main has been at')).toBe('that line and more');
      });

    it('stops when the tag is not on the commit of the run', () => {
      const run = which({ tag: 'merged' });
      expect(run).toMatchObject({ exit: 1, left: 'empty' });
      expect(saidAs(run.printed(), 'is not on the commit of this run')).toBe('that line and more');
    });

    it.each([
      'refs/tags/made-up-value', 'refs/tags/contracts-v', 'refs/tags/contracts-v1.2', 'refs/tags/contracts-vv1.2.3',
      'refs/tags/contracts-v1.2.3-rc.0', 'refs/tags/contracts-v1.2.3/made-up-value',
      'refs/tags/made-up-value/contracts-v1.2.3', 'refs/tags/contracts-v1.2.3\nmade-up-value',
      "refs/tags/made_up_name='made-up-value with blanks'",
    ])('stops, asks nothing and names no value, on the tag %j', ref => {
      for (const dry of ['false', 'true']) {
        const run = which({ ref, dry });
        expect(run).toMatchObject({ exit: 1, left: 'empty' });
        expect(run.calls().length).toBe(0);
        expect(saidAs(run.printed(), 'is not a release tag of the form')).toBe('that line and more');
        expect(run.printed().includes('made-up-value'), 'a value from outside is printed').toBe(false);
      }
    });

    const OFF_TAG = '::error::To publish, start this workflow on the release tag contracts-v<version>.\n';
    it.each([
      ['a real run on main', { ref: 'refs/heads/main' }],
      ['a real run on a branch named like a release tag', { ref: 'refs/heads/contracts-v1.2.3' }],
      ['the dry-run setting is empty', { ref: 'refs/heads/main', dry: '' }],
      ['the dry-run setting is not known', { ref: 'refs/heads/main', dry: 'made-up-value' }],
    ])('says to start it on the tag, and asks nothing, for %s', (_label, answers) => {
      const run = which(answers);
      expect(run).toMatchObject({ exit: 1, left: 'empty' });
      expect(run.calls().length).toBe(0);
      expect(saidAs(run.printed(), OFF_TAG)).toBe('that line only');
    });

    it.each([
      ['the release is a draft', { draft: 'true' }],
      ['there is no release', { draft: '404' }],
      ['GitHub fails at the release', { draft: '500' }],
      ['the answer about the release is something else', { draft: 'made-up-value' }],
      ['the tag is not there', { commit: '422' }],
      ['GitHub fails at the tag', { commit: '500' }],
      ['the answer about the tag is no commit', { commit: 'made-up-value' }],
      ['the manifest is not there', { manifest: '404' }],
      ['the manifest names another version', { manifest: '{"contracts":"1.2.4"}' }],
      ['the manifest is cut short', { manifest: '{"contracts":"made-up-value-cut-sho' }],
      ['the manifest has none for the package', { manifest: '{}' }],
      ['the manifest has no version', { manifest: '{"contracts":"1.2.3/../.."}' }],
      ['GitHub fails at the manifest', { manifest: '500' }],
      ['the tag is answered with not found', { commit: '404' }],
      ['the commits of main cannot be fetched', { server: 'file:///made-up-nowhere' }],
    ])('stops, and names no value from outside, when %s', (_label, answers) => {
      const run = which(answers);
      expect({ failed: run.exit !== 0, left: run.left }).toEqual({ failed: true, left: 'empty' });
      expect(run.printed().includes('made-up-value'), 'a value from outside is printed').toBe(false);
    });

    it('packs the run\'s own commit in a dry run off a tag, on any branch, and asks only the manifest', () => {
      const run = which({ at: 'branch', dry: 'true', ref: 'refs/heads/made-up', draft: '404', list: '[]' });
      expect(run).toMatchObject({ exit: 0, left: 'version=1.2.3', named: true });
      expect(callsDiff(run.calls(), [['gh', ...manifestAsked(history().ids.branch)]])).toEqual([]);
    });

    it.each(['404', '{}', '{"contracts":"1.2.3-rc.0"}', '{"contracts":"made_up_name=made-up-value"}'])(
      'stops a dry run off a tag when the manifest is %s', manifest => {
        const run = which({ dry: 'true', ref: 'refs/heads/made-up', manifest });
        expect(run).toMatchObject({ exit: 1, left: 'empty' });
        expect(run.printed().includes('made-up-value'), 'a value from outside is printed').toBe(false);
      });

    it('checks a dry run on a tag as it checks a publish', () => {
      expect(which({ dry: 'true', at: 'merged' })).toMatchObject({ exit: 0, left: 'version=1.2.3' });
      for (const answers of [{ draft: 'true' }, { tag: 'merged' }, { at: 'side' }, { manifest: '{}' }, { list: '[]' }, { environment: '404' }]) {
        expect(which({ dry: 'true', ...answers })).toMatchObject({ exit: 1, left: 'empty' });
      }
    });
  });

  describe('the rule for release tags', () => {
    const NOT_IN_FORCE = '::error::The repository\'s rule for release tags is not in force, or cannot be read.\n';
    const without = type => RULES.filter(rule => rule.type !== type);

    it.each([
      ['its list of exceptions is left out', {}],
      ['its exceptions are the admin role only', { sets: [ruleSet({ bypass_actors: [ADMIN] })] }],
      ['it has no exceptions', { sets: [ruleSet({ bypass_actors: [] })] }],
      ['another rule set comes before it', { list: '[{"id":11},{"id":22}]', sets: [ruleSet({ enforcement: 'disabled' }), ruleSet()] }],
    ])('is in force when %s', (_label, answers) => {
      expect(which(answers)).toMatchObject({ exit: 0, left: 'version=1.2.3' });
    });

    it.each([
      ['there is no rule set', { list: '[]' }],
      ['it is switched off', { sets: [ruleSet({ enforcement: 'disabled' })] }],
      ['it is only tried out', { sets: [ruleSet({ enforcement: 'evaluate' })] }],
      ['it is for branches', { sets: [ruleSet({ target: 'branch' })] }],
      ['it has another pattern', { sets: [ruleSet({ include: ['refs/tags/made-up-value*'] })] }],
      ['it has one pattern more', { sets: [ruleSet({ include: ['refs/tags/contracts-v*', 'refs/tags/made-up-value*'] })] }],
      ['it has one exclusion', { sets: [ruleSet({ exclude: ['refs/tags/contracts-v9*'] })] }],
      ['`creation` is missing', { sets: [ruleSet({ rules: without('creation') })] }],
      ['`update` is missing', { sets: [ruleSet({ rules: without('update') })] }],
      ['`deletion` is missing', { sets: [ruleSet({ rules: without('deletion') })] }],
      ['a rule has an exception in its parameters', { sets: [ruleSet({
        rules: [...without('update'), { type: 'update', parameters: { update_allows_fetch_and_merge: true } }],
      })] }],
      ['there is a further exception', { sets: [ruleSet({
        bypass_actors: [ADMIN, { actor_type: 'Integration', actor_id: 5 }],
      })] }],
      ['another role is excepted', { sets: [ruleSet({ bypass_actors: [{ ...ADMIN, actor_id: 4 }] })] }],
      ['the list of exceptions is no list', { sets: [ruleSet({ bypass_actors: null })] }],
      ['GitHub fails at the list', { list: '500' }],
      ['GitHub fails at the second page of the list', { list: 'then 500 [{"id":11}]' }],
      ['the list is not found', { list: '404' }],
      ['the list is no list', { list: '{"id":11}' }],
      ['the list is cut short', { list: '[{"id":"made-up-value-cut-sho' }],
      ['GitHub fails at the single one', { sets: ['500'] }],
      ['the single one is cut short', { sets: ['{"target":"made-up-value-cut-sho'] }],
      ['the single one is empty', { sets: [''] }],
      ['one of two cannot be read', { list: '[{"id":11},{"id":22}]', sets: [ruleSet(), '500'] }],
    ])('stops the run, with one sentence, when %s', (_label, answers) => {
      const run = which(answers);
      expect(run).toMatchObject({ exit: 1, left: 'empty' });
      expect(saidAs(run.printed(), NOT_IN_FORCE)).toBe('that line only');
    });
  });

  it('asks for every page of the rule sets, and reads them all', () => {
    const sets = [ruleSet({ enforcement: 'disabled' }), ruleSet()];
    const run = which({ list: '[{"id":11}]\n[{"id":22}]', sets });
    expect(run).toMatchObject({ exit: 0, left: 'version=1.2.3' });
    expect(run.calls().slice(0, 3)).toEqual(ruleCalls(11, 22));
    expect(which({ list: '[{"id":11}]\n{"message":"made up"}' })).toMatchObject({ exit: 1, left: 'empty' });
  });

  describe('the environment of the publishing job', () => {
    const NOT_KEPT = '::error::The environment npm-publish is not there, has no person who approves its runs, or cannot be read.\n';

    it('goes on when more than one person may approve', () => {
      expect(which({ environment: place([PERSON, PERSON]) })).toMatchObject({ exit: 0, left: 'version=1.2.3' });
    });

    it.each([
      ['it is not there', '404'],
      ['GitHub fails', '500'],
      ['it has no protection', '{"name":"npm-publish","protection_rules":[]}'],
      ['only its branches and tags are limited', '{"name":"npm-publish","protection_rules":[{"type":"branch_policy"}]}'],
      ['nobody is named to approve', place([])],
      ['a team may approve', place([{ type: 'Team', reviewer: { slug: 'made-up-value' } }])],
      ['a team may approve beside a person', place([PERSON, { type: 'Team', reviewer: { slug: 'made-up-value' } }])],
      ['the answer says nothing of protection', '{"name":"npm-publish"}'],
      ['the answer is cut short', '{"protection_rules":[{"type":"made-up-value-cut-sho'],
      ['the answer is empty', ''],
    ])('stops the run, with one sentence, when %s', (_label, environment) => {
      const run = which({ environment });
      expect(run).toMatchObject({ exit: 1, left: 'empty' });
      expect(saidAs(run.printed(), NOT_KEPT)).toBe('that line only');
    });
  });

  it('has stand-ins that answer only when each argument comes on its own', () => {
    const stubs = [[DRAFT_ASKED, gh([[DRAFT_ASKED, 'STUB_X']])]];
    const env = { STUB_X: 'x' };
    stubs.forEach(([list, stub], c) => {
      const exit = args => runScript(`./stand-in ${args.map(arg => `'${arg}'`).join(' ')}`,
        { env, stubs: { 'stand-in': stub } }).exit;
      expect(exit(list), `call ${c + 1}`).toBe(0);
      const other = [
        [list.join(' ')], [...list, ''], [`${list[0]} ${list[1]}`, ...list.slice(2), ''],
        ...list.map((_, n) => list.with(n, 'made-up')),
      ];
      expect(other.map(exit), `call ${c + 1}`).toEqual(other.map(() => 64));
    });
  });

  it('tells a call that is not as listed by numbers, with no text of it', () => {
    const listed = [['gh', 'a', 'b'], ['curl', 'c']];
    expect(callsDiff([['gh', 'a b'], ['curl', 'made-up'], ['made-up']], listed)).toEqual([
      'call 1 has another number of arguments', 'call 2: argument 1', 'call 3 is one more than listed',
    ]);
    expect(callsDiff([['made-up', 'a', 'b']], listed)).toEqual(['call 1 is of another program', 'call 2 is not made']);
    expect(callsDiff([['gh', 'a', ''], ['curl', 'c']], listed)).toEqual(['call 1: argument 2 is empty']);
  });

  it.each([
    ['text with no end', 'made-up'], ['text with no end after a call', 'gh\x000\x00made-up'],
    ['a call with arguments missing', 'gh\x002\x00a\x00'], ['a count that is no number', 'gh\x00made-up\x00'],
  ])('does not pass over %s where the calls are written', (_label, text) => {
    expect(callsIn(text).at(-1)).toEqual(['not a whole call']);
  });

  it.each(PACKERS)('%s passes on the packed file that was made, and no other', file => {
    const script = String(named(loaded(file), SAME).run);
    const compare = expected => {
      const temp = mkdtempSync(join(tmpdir(), 'packed-file-'));
      try {
        mkdirSync(join(temp, 'pack'));
        writeFileSync(join(temp, 'pack', 'package.tgz'), 'made up\n');
        return runScript(script, { env: { RUNNER_TEMP: temp, EXPECTED: expected }, tools: ['sha256sum'], file }).exit;
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    };
    expect(compare(createHash('sha256').update('made up\n').digest('hex'))).toBe(0);
    expect(compare('0'.repeat(64))).not.toBe(0);
    expect(compare('')).not.toBe(0);
  });

  const SETTINGS = { access: 'public', provenance: true };
  const manifestOf = change => JSON.stringify(
    { name: '@webeverything/contracts', version: '1.2.3', publishConfig: SETTINGS, ...change });
  const MANIFEST = 'package/package.json';
  const KINDS = { extended: 'x', file: '0', hardLink: '1', symbolicLink: '2', pipe: '6' };

  /** A packed file written entry by entry, so that it can hold what `tar` here would not put in one. */
  function packedOf(entries) {
    const blocks = entries.map(([name, text = '', kind = KINDS.file, to = '']) => {
      const body = Buffer.from(text);
      const head = Buffer.alloc(512);
      const octal = (value, at, length) => head.write(value.toString(8).padStart(length - 1, '0'), at);
      head.write(name, 0);
      octal(0o644, 100, 8); octal(0, 108, 8); octal(0, 116, 8); octal(body.length, 124, 12); octal(0, 136, 12);
      head.fill(' ', 148, 156);
      head.write(kind, 156);
      head.write(to, 157);
      head.write('ustar\x0000', 257);
      head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148);
      return Buffer.concat([head, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
    });
    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
  }

  /**
   * Runs the step of `file` on a packed file with these entries. Gives names the test wrote, `?` for another, and for
   * the printed text and the package.json a word of the test.
   */
  function onPacked(file, entries, version = '1.2.3') {
    const temp = mkdtempSync(join(tmpdir(), 'expected-package-'));
    const packed = join(temp, 'pack', 'package.tgz');
    const tar = args => spawnSync('tar', args, { encoding: 'utf8' }).stdout;
    try {
      mkdirSync(join(temp, 'pack'));
      writeFileSync(packed, packedOf(entries));
      // `gzip` is what `tar` starts to read or write the file, where it does not do that itself.
      const run = runScript(String(named(loaded(file), EXPECTED).run),
        { env: { RUNNER_TEMP: temp, VERSION: version }, tools: ['tar', 'gzip', 'grep', 'mkdir', 'jq', 'head', 'wc'], file });
      // What the file holds afterwards, folders left out, and the package.json in it.
      const written = entries.map(([name]) => name);
      const holds = tar(['-tzf', packed]).split('\n').filter(name => name && !name.endsWith('/'))
        .map(name => (written.includes(name) ? name : '?')).sort();
      const made = entries.find(([name]) => name === MANIFEST)?.[1];
      const got = tar(['-xzOf', packed, MANIFEST]);
      const manifest = got === '' ? 'empty' : got === made ? 'as made' : 'other text';
      return { exit: run.exit, said: saidAs(run.printed(), REFUSED), above: saidAs(run.printed(), ABOVE), holds, manifest };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  const REFUSED = '::error::The packed package does not have the name, version and publish settings that are expected.\n';
  const ABOVE = '::error::The packed package is above the limits: 5 MB packed, 20 MB unpacked, 2000 entries.\n';

  describe.each(PACKERS)('the packed package %s expects', file => {
    const good = [MANIFEST, manifestOf({})];

    it.each([
      ['another version', { version: '1.2.4' }, '1.2.3'],
      ['a pre-release of the version', { version: '1.2.3-rc.0' }, '1.2.3'],
      ['no version', { version: undefined }, '1.2.3'],
      ['a pre-release, also when that is the release', { version: '1.2.3-rc.0' }, '1.2.3-rc.0'],
      ['an empty version and no release version', { version: '' }, ''],
    ])('is not one with %s', (_label, change, version) => {
      expect(onPacked(file, [[MANIFEST, manifestOf(change)]], version))
        .toMatchObject({ exit: 1, said: 'that line only' });
    });

    it('is passed on', () => {
      expect(onPacked(file, [good, ['package/a.ts']]))
        .toMatchObject({ exit: 0, holds: ['package/a.ts', MANIFEST], manifest: 'as made' });
    });

    // The folder counts as an entry.
    const files = count => Array.from({ length: count }, (_, n) => [`package/${n}.ts`]);
    it.each([
      ['2000 entries', () => files(1998), 0],
      ['one entry more', () => files(1999), 1],
      ['almost 20 MB unpacked', () => [['package/big.ts', 'a'.repeat(19_900_000)]], 0],
      ['more than 20 MB unpacked, in two files', () => ['a', 'b'].map(name => [`package/${name}.ts`, 'a'.repeat(10_000_000)]), 1],
      ['more than 5 MB packed', () => [['package/big.ts', randomBytes(5_100_000).toString('base64')]], 1],
    ])('is held to the limits that are kept when the published file is read: %s', (_label, more, exit) => {
      expect(onPacked(file, [good, ...more()])).toMatchObject({ exit, above: exit ? 'that line only' : expect.not.stringMatching(/^that line/) });
    });

    it('is made again with each entry once', () => {
      expect(onPacked(file, [good, good])).toMatchObject({ exit: 0, holds: [MANIFEST] });
    });

    // Made-up values. None of them may come back in what the step prints.
    const BLANKS = "made_up_name='made up secret with blanks'";
    it.each([
      ['one more publish setting', { publishConfig: { ...SETTINGS, 'made-up-setting': BLANKS } }],
      ['another publish setting', { publishConfig: { ...SETTINGS, access: 'made_up_name=made-up-lowercase' } }],
      ['no publish settings', { publishConfig: undefined }],
      ['another name', { name: 'made_up_name=made-up-first-line\nmade-up-second-line' }],
    ])('is not one with %s', (_label, change) => {
      expect(onPacked(file, [[MANIFEST, manifestOf(change)]])).toMatchObject({ exit: 1, said: 'that line only' });
    });

    it.each([
      ['two documents in one file', `${manifestOf({})}\n{}`],
      ['a package.json that is not JSON', BLANKS],
      ['a package.json that is cut short', '{"name":"made-up-value-cut-sho'],
    ])('is not one with %s', (_label, manifest) => {
      expect(onPacked(file, [[MANIFEST, manifest]])).toMatchObject({ exit: 1, said: 'that line only' });
    });

    it.each([
      ['a hard link to its package.json', [good, ['package/b.json', '', KINDS.hardLink, MANIFEST]]],
      ['a hard link between other files', [good, ['package/a.ts'], ['package/b.ts', '', KINDS.hardLink, 'package/a.ts']]],
      ['a symbolic link for its package.json', [['package/real.json', manifestOf({})], [MANIFEST, '', KINDS.symbolicLink, 'real.json']]],
      ['a symbolic link elsewhere', [good, ['package/b.ts', '', KINDS.symbolicLink, 'a.ts']]],
      ['an entry that is neither a file nor a folder', [good, ['package/p', '', KINDS.pipe]]],
      ['a path with `..`', [good, ['package/../made-up.ts']]],
      ['a file outside `package/`', [good, ['other/a.ts']]],
      ['a path from the root', [good, ['/made-up.ts']]],
      ['a folder that only begins like `package`', [good, ['package-other/a.ts']]],
      ['no package.json', [['package/a.ts']]],
    ])('is not one with %s', (_label, entries) => {
      const run = onPacked(file, entries);
      expect(run.exit).toBe(1);
      expect(run.said).toMatch(/^that line/);
    });
  });

  /** Runs the pack step of `file`, with `npm` handing over a made-up packed file and the package check standing by. */
  function packWith(file, manifest, version) {
    const temp = mkdtempSync(join(tmpdir(), 'pack-step-'));
    try {
      writeFileSync(join(temp, 'made.tgz'), packedOf([[MANIFEST, manifestOf(manifest)]]));
      return runScript(String(packStep(loaded(file), PACK).run), {
        env: { RUNNER_TEMP: temp, VERSION: version, STUB_PACKED: join(temp, 'made.tgz'), GITHUB_OUTPUT: join(temp, 'out') },
        stubs: { npm: '#!/bin/sh\ncp "$STUB_PACKED" "$3/made-up.tgz"\n', node: '#!/bin/sh\nexit 0\n' },
        tools: ['cp', 'mv', 'mkdir', 'tar', 'gzip', 'jq', 'sha256sum'], folders: ['contracts'], file,
      });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  describe.each(PACKERS)('the pack job of %s', file => {
    it('passes on a package with the name and version of the release', () => {
      expect(packWith(file, {}, '1.2.3')).toMatchObject({ exit: 0 });
    });

    it.each([
      ['another version', { version: '1.2.4' }, '1.2.3'],
      ['another name', { name: '@made-up/contracts' }, '1.2.3'],
      ['no version', { version: undefined }, '1.2.3'],
      ['a pre-release of the version', { version: '1.2.3-rc.0' }, '1.2.3'],
      ['a pre-release, also when that is the release', { version: '1.2.3-rc.0' }, '1.2.3-rc.0'],
      ['no release version', { version: '' }, ''],
    ])('stops at %s', (_label, change, version) => {
      const run = packWith(file, change, version);
      expect(run.exit).toBe(1);
      const line = '::error::The packed package does not have the name and version of the release.\n';
      expect(saidAs(run.printed(), line)).toBe('that line only');
    });
  });

  // The calls of the step that looks at the registry. The shell of the stand-in fills in the folder.
  const NEWEST_ASKED = [
    '-sS', '--retry', '3', '-o', '$RUNNER_TEMP/registry.json', '-w', '%{http_code}',
    'https://registry.npmjs.org/@webeverything%2Fcontracts',
  ];
  const FILE_URL = 'https://registry.npmjs.org/@webeverything/contracts/-/contracts-1.2.3.tgz';
  const FILE_ASKED = ['-sS', '--retry', '3', '--max-filesize', '5000000', '-o', '$RUNNER_TEMP/published.tgz', '-w', '%{http_code}', FILE_URL];
  /** A registry that answers these calls and no other: it writes the answer into the file and prints the status. */
  const REGISTRY = `#!/bin/sh
${noted('curl')}
if ${asked(NEWEST_ASKED)}; then
  printf '%s' "$STUB_ANSWER" > "$RUNNER_TEMP/registry.json"
  printf '%s' "$STUB_CODE"
  exit "$STUB_CURL_EXIT"
fi
if ${asked(FILE_ASKED)}; then
  cp "$STUB_FILE" "$RUNNER_TEMP/published.tgz"
  printf '%s' "$STUB_FILE_CODE"
  exit "$STUB_FILE_EXIT"
fi
exit 64
`;
  const latest = (version, ...has) => JSON.stringify(
    { 'dist-tags': { latest: version }, versions: Object.fromEntries(has.map(one => [one, { dist: { tarball: FILE_URL } }])) });
  const CHECKED = [[MANIFEST, manifestOf({})], ['package/a.ts', 'made up\n']];
  /** `published`: the entries of the registry's file, or its bytes. The checked package holds CHECKED. */
  function newest(file, {
    answer = latest('1.2.2'), code = '200', curlExit = 0, version = '1.2.3', dry = 'false',
    published = CHECKED, fileCode = '200', fileExit = 0,
  } = {}) {
    const temp = mkdtempSync(join(tmpdir(), 'registry-'));
    try {
      for (const [name, text] of CHECKED) {
        mkdirSync(join(temp, 'expected', name, '..'), { recursive: true });
        writeFileSync(join(temp, 'expected', name), text);
      }
      writeFileSync(join(temp, 'there.tgz'), Array.isArray(published) ? packedOf(published) : published);
      const run = runScript(String(named(loaded(file), NEWEST).run), {
        env: {
          RUNNER_TEMP: temp, VERSION: version, DRY_RUN: dry, STUB_ANSWER: answer, STUB_CODE: code,
          STUB_CURL_EXIT: String(curlExit), STUB_FILE: join(temp, 'there.tgz'), STUB_FILE_CODE: fileCode,
          STUB_FILE_EXIT: String(fileExit),
        },
        stubs: { curl: REGISTRY }, tools: ['jq', 'cp', 'tar', 'gzip', 'grep', 'mkdir', 'diff', 'head', 'wc'], file,
      });
      const unpacked = existsSync(join(temp, 'published'));
      const extractedSizes = unpacked ? readdirSync(join(temp, 'published'), { recursive: true })
        .map(name => statSync(join(temp, 'published', name)))
        .filter(stat => stat.isFile()).map(stat => stat.size) : [];
      const filled = list => ['curl', ...list.map(arg => arg.replace('$RUNNER_TEMP', () => temp))];
      const wrong = (...lists) => callsDiff(run.calls(), lists.map(filled));
      return { ...run, unpacked, extractedSizes, wrongCalls: wrong(NEWEST_ASKED), wrongWithFile: wrong(NEWEST_ASKED, FILE_ASKED) };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  describe.each(PACKERS)('%s and the latest published version', file => {
    it.each([
      ['the latest is older', {}],
      ['the latest is this one', { answer: latest('1.2.3') }],
      ['the latest is a test version of this one', { answer: latest('1.2.3-rc.0') }],
      ['the numbers are compared as numbers', { answer: latest('1.9.0'), version: '1.10.0' }],
      ['nothing is published yet', { code: '404', answer: '{"error":"Not found"}' }],
    ])('goes on when %s', (_label, answers) => {
      expect(newest(file, answers)).toMatchObject({ exit: 0, left: 'upload=true', wrongCalls: [] });
    });

    it.each([
      ['the latest is newer', { answer: latest('1.2.4') }],
      ['the latest is a newer major', { answer: latest('2.0.0') }],
      ['the latest is a test version of a newer one', { answer: latest('1.2.4-rc.0') }],
    ])('stops, and says that an older line is not published here, when %s', (_label, answers) => {
      const run = newest(file, answers);
      expect(run).toMatchObject({ exit: 1, wrongCalls: [] });
      expect(saidAs(run.printed(), 'A fix of an older line is not published')).toBe('that line and more');
    });

    it.each([
      ['the answer names no latest', { answer: '{"versions":{}}' }],
      ['the answer names no versions', { answer: '{"dist-tags":{"latest":"1.2.2"}}' }],
      ['the versions are a list', { answer: '{"dist-tags":{"latest":"1.2.2"},"versions":["1.2.3"]}' }],
      ['the answer is empty', { answer: '' }],
      ['the answer is cut short', { answer: '{"dist-tags":{"latest":"made-up-value-cut-sho' }],
      ['the answer is two documents', { answer: latest('1.2.2') + latest('1.2.2') }],
      ['the latest is a dash', { answer: latest('-') }],
      ['the latest is not a number', { answer: latest('nan.0.0') }],
      ['the latest has one number', { answer: latest('0') }],
      ['the latest has a second line', { answer: latest('1.2.2\nmade-up-value') }],
      ['the latest is no text', { answer: '{"dist-tags":{"latest":1},"versions":{}}' }],
      ['not found comes from something else', { code: '404', answer: '<html>made-up-value</html>' }],
      ['not found has another body', { code: '404', answer: '{}' }],
    ])('stops, and says that it cannot be read, when %s', (_label, answers) => {
      const run = newest(file, answers);
      expect(run).toMatchObject({ exit: 1, wrongCalls: [] });
      expect(saidAs(run.printed(), 'cannot be read. Run this job again.')).toBe('that line and more');
      expect(run.printed().includes('made-up-value'), 'text of the answer is printed').toBe(false);
    });

    it.each([
      ['the registry fails', { code: '500' }],
      ['the registry is not reached', { code: '000', curlExit: 7 }],
      ['the request fails after a status', { code: '200', curlExit: 18 }],
    ])('stops, and says that the registry did not answer, when %s', (_label, answers) => {
      const run = newest(file, answers);
      expect(run).toMatchObject({ exit: 1, wrongCalls: [] });
      expect(saidAs(run.printed(), 'did not say what it has')).toBe('that line and more');
    });
  });

  describe.each(PACKERS)('%s and a version the registry has already', file => {
    const HELD = latest('1.2.3', '1.2.3');

    it.each([
      ['it is the latest', HELD],
      ['a newer one is out', latest('1.3.0', '1.2.3', '1.3.0')],
    ])('compares the published file, uploads nothing and ends green when %s', (_label, answer) => {
      const run = newest(file, { answer });
      expect(run).toMatchObject({ exit: 0, left: 'upload=false', unpacked: true, wrongWithFile: [] });
      expect(saidAs(run.printed(), 'with the same files; nothing to upload')).toBe('that line and more');
    });

    const DIFFERS = '::error::The registry has other files under this version than the checked package, so nothing is uploaded.\n';
    it.each([
      ['a file has other contents', [CHECKED[0], ['package/a.ts', 'made-up-value\n']]],
      ['it has one file more', [...CHECKED, ['package/made-up-value.ts']]],
      ['it has one file less', [CHECKED[0]]],
      ['a file has another name', [CHECKED[0], ['package/made-up-value.ts', 'made up\n']]],
    ])('is red, and uploads nothing, when %s', (_label, published) => {
      for (const answer of [HELD, latest('1.3.0', '1.2.3')]) {
        const run = newest(file, { answer, published });
        expect(run).toMatchObject({ exit: 1, left: 'empty', wrongWithFile: [] });
        expect(saidAs(run.printed(), DIFFERS)).toBe('that line only');
      }
    });

    const UNREAD = '::error::The file the registry has of this version cannot be fetched and read, so nothing is uploaded.\n';
    it.each([
      ['it is not found', { fileCode: '404' }],
      ['the registry fails at it', { fileCode: '500' }],
      ['it is answered with a redirect', { fileCode: '302' }],
      ['the request fails after a status', { fileExit: 18 }],
      ['it is no packed file', { published: 'made-up-value' }],
      ['it is cut short', { published: packedOf(CHECKED).subarray(0, 40) }],
      ['it holds nothing', { published: [] }],
      ['it holds a symbolic link', { published: [...CHECKED, ['package/b.ts', '', KINDS.symbolicLink, 'a.ts']] }],
      ['it holds a hard link', { published: [...CHECKED, ['package/b.ts', '', KINDS.hardLink, 'package/a.ts']] }],
      ['it holds a pipe', { published: [...CHECKED, ['package/p', '', KINDS.pipe]] }],
      ['it holds a file outside `package/`', { published: [...CHECKED, ['other/a.ts']] }],
      ['it holds a path with `..`', { published: [...CHECKED, ['package/../made-up.ts']] }],
    ])('is red, and uploads nothing, when %s', (_label, answers) => {
      const run = newest(file, { answer: HELD, ...answers });
      expect(run).toMatchObject({ exit: 1, left: 'empty', wrongWithFile: [] });
      expect(saidAs(run.printed(), UNREAD)).toBe('that line only');
    });

    it.each([
      ['it unpacks to more than the limit', () => [...CHECKED, ['package/big.ts', 'a'.repeat(20_000_000)]]],
      ['it holds more entries than the limit', () => [...CHECKED, ...Array.from({ length: 2000 }, (_, n) => [`package/${n}.ts`])]],
    ])('is red before it is unpacked, and uploads nothing, when %s', (_label, published) => {
      const run = newest(file, { answer: HELD, published: published() });
      expect(run).toMatchObject({ exit: 1, left: 'empty', unpacked: false, wrongWithFile: [] });
      expect(saidAs(run.printed(), UNREAD)).toBe('that line only');
    });

    // The form of GNU tar for a file with holes: a map of what is there, here nothing, and the size it has unpacked.
    const holed = (name, size) => {
      const record = (key, value) => {
        const rest = ` ${key}=${value}\n`;
        const length = [2, 3].map(digits => rest.length + digits).find((all, i) => String(all).length === i + 2);
        return `${length}${rest}`;
      };
      const says = record('GNU.sparse.major', 1) + record('GNU.sparse.minor', 0)
        + record('GNU.sparse.name', name) + record('GNU.sparse.realsize', size);
      return [['package/x', says, KINDS.extended], [name, `1\n${size}\n0\n`.padEnd(512, '\0')]];
    };

    it.each([
      ['one file says 20000001 bytes', [20_000_001]],
      ['one file says 30000000 bytes', [30_000_000]],
      ['two files say more together, each less than the limit', [15_000_000, 15_000_000]],
    ])('is red before it is unpacked, and uploads nothing, when %s and holds less', (_label, sizes) => {
      const run = newest(file, { answer: HELD, published: [...CHECKED, ...sizes.flatMap((size, n) => holed(`package/big-${n}.ts`, size))] });
      expect(run).toMatchObject({ exit: 1, left: 'empty', unpacked: false, wrongWithFile: [] });
      expect(saidAs(run.printed(), UNREAD)).toBe('that line only');
    });

    it('unpacks a file with a hole below the limit, and finds that it differs', () => {
      const run = newest(file, { answer: HELD, published: [...CHECKED, ...holed('package/big.ts', 15_000_000)] });
      expect(run).toMatchObject({ exit: 1, left: 'empty', unpacked: true, wrongWithFile: [] });
      expect(Math.max(...run.extractedSizes)).toBe(15_000_000);
      expect(saidAs(run.printed(), DIFFERS)).toBe('that line only');
    });

    // The address comes from the registry's answer. None of these is asked for.
    it.each([
      ['another host', 'https://made-up-value.invalid/contracts-1.2.3.tgz'],
      ['a host that only begins like the registry', FILE_URL.replace('.org/', '.org.made-up-value.invalid/')],
      ['no TLS', FILE_URL.replace('https:', 'http:')],
      ['another package', FILE_URL.replace('/contracts/-/', '/made-up-value/-/')],
      ['a way out of the folder', FILE_URL.replace('/-/', '/-/../')],
      ['a pattern of curl', FILE_URL.replace('1.2.3.tgz', '{a,b}.tgz')],
      ['a second line', `${FILE_URL}\nmade-up-value`],
      ['no text', 1],
      ['nothing', undefined],
    ])('is red, and fetches no file, when the address is %s', (_label, tarball) => {
      const answer = JSON.stringify({ 'dist-tags': { latest: '1.2.3' }, versions: { '1.2.3': { dist: { tarball } } } });
      const run = newest(file, { answer });
      expect(run).toMatchObject({ exit: 1, left: 'empty', wrongCalls: [] });
      expect(saidAs(run.printed(), UNREAD)).toBe('that line only');
    });

    it('reads the latest version first, and fetches no file when that cannot be read', () => {
      const run = newest(file, { answer: latest('-', '1.2.3') });
      expect(run).toMatchObject({ exit: 1, left: 'empty', wrongCalls: [] });
      expect(saidAs(run.printed(), 'cannot be read. Run this job again.')).toBe('that line and more');
    });

    it('still does the trial of a dry run', () => {
      expect(newest(file, { answer: latest('1.2.3', '1.2.3'), dry: 'true' }))
        .toMatchObject({ exit: 0, left: 'upload=true', wrongCalls: [] });
      expect(newest(file, { answer: latest('1.3.0', '1.2.3'), dry: 'true' })).toMatchObject({ exit: 1, left: 'empty' });
    });

    it('stops a dry run too when the registry does not answer', () => {
      expect(newest(file, { code: '500', dry: 'true' })).toMatchObject({ exit: 1, left: 'empty' });
    });
  });

  const CHECKER = 'scripts/ci/check-packed-package.mjs';
  const WHOLE = {
    'package.json': JSON.stringify({ version: '1.2.3', exports: { './a': './a.ts', './b': { types: './dist/b.d.ts' } } }),
    'a.ts': "export type * from './dist/b.js';\n// from '../in/a/comment'\n",
    'dist/b.d.ts': "/// <reference path=\"./c.d.ts\" />\nexport type B = import('./c').C;\n",
    'dist/c.d.ts': 'export type C = string;\n',
  };

  // What the check says when it refuses, as far as a sample here looks for it.
  const REASONS = [
    'is not in a form Node takes', 'imports by a computed name: "b.js"',
    'cannot be read as source: "b.JS"', 'cannot be read as source: "b.ts"',
  ];

  /** Writes a made-up package and runs the check on it. `why`: those of REASONS that it printed. */
  function checkPacked(files) {
    const dir = mkdtempSync(join(tmpdir(), 'packed-package-'));
    try {
      // The package is one folder down, so that a file beside it is a real file outside the package.
      const root = join(dir, 'package');
      for (const [name, text] of Object.entries(files)) {
        // A name that ends in a slash is an empty folder.
        mkdirSync(join(root, name, name.endsWith('/') ? '.' : '..'), { recursive: true });
        if (!name.endsWith('/')) writeFileSync(join(root, name), text);
      }
      const done = spawnSync(process.execPath, [join(ROOT, CHECKER), root], { encoding: 'utf8', timeout: 20000 });
      const text = done.stdout + done.stderr;
      return { exit: done.status, why: REASONS.filter(line => text.includes(line)), printed: () => text };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const withManifest = change => ({
    ...WHOLE, 'package.json': JSON.stringify({ ...JSON.parse(WHOLE['package.json']), ...change }),
  });

  it('passes a package whose checked entries and imports are all there', () => {
    expect(checkPacked(WHOLE)).toMatchObject({ exit: 0 });
  });

  const plus = (name, text, others = {}) => ({ ...WHOLE, ...others, [name]: text });
  const A = { 'x.js': '', 'x.d.ts': '' };

  // One refused sample for each manifest field that is checked.
  it.each([
    ['exports', { exports: { './a': './gone.js' } }],
    ['exports, under a `types` condition', { exports: { './a': { types: './gone.d.ts', default: './a.ts' } } }],
    ['imports', { imports: { '#a': './gone.js' } }],
    ['main', { main: './gone.js' }],
    ['module', { module: './gone.js' }],
    ['types', { types: './gone.d.ts' }],
    ['typings', { typings: './gone.d.ts' }],
    ['typesVersions', { typesVersions: { '*': { a: ['gone.d.ts'] } } }],
    ['bin as one path', { bin: './gone.js' }],
    ['bin by name', { bin: { a: 'gone.js' } }],
    ['man', { man: ['./gone.1'] }],
    ['browser as one path', { browser: './gone.js' }],
    ['browser as a map', { browser: { './a.ts': './gone.js' } }],
    ['directories.bin', { directories: { bin: './gone' } }],
    ['directories.man', { directories: { man: './gone' } }],
  ])('refuses a manifest whose %s names a missing file', (_label, change) => {
    expect(checkPacked(withManifest(change)).exit).toBe(1);
  });

  it('refuses a `types` entry that names a missing script, with a declaration beside it', () => {
    const manifest = withManifest({ types: './x.js' })['package.json'];
    expect(checkPacked(plus('x.d.ts', '', { 'package.json': manifest })).exit).toBe(1);
  });

  it('passes what the manifest names when it is there, and names of other packages', () => {
    const run = checkPacked(plus('package.json', withManifest({
      imports: { '#a': './x.js', '#b': 'made-up-package' }, main: './x.js', types: './x.js', bin: { a: 'x.js' },
      browser: { './x.js': false, made: 'other', './a.ts': './x.js' }, typesVersions: { '*': { '*': ['dist/*'] } },
      directories: { bin: './dist', lib: './gone' }, files: ['gone'],
    })['package.json'], A));
    expect(run).toMatchObject({ exit: 0 });
  });

  // One refused sample for each form of import, each in a file that holds nothing it names.
  it.each([
    ['import with a name', "import { a } from './gone';"],
    ['import for its effect', "import './gone';"],
    ['import after another statement', "export {}; import './gone';"],
    ['import with no space', "import'./gone';"],
    ['export from', "export * from './gone';"],
    ['export after a string holding a comment start', "const s = 'src/*';\nexport * from './gone';\n/** c */"],
    ['import()', "const a = import('./gone');"],
    ['import() of a template with no part filled in', 'const a = import(`./gone`);'],
    ['import() in a type', "export type A = import('./gone').A;"],
    ['import = require', "import a = require('./gone');"],
    ['require', "const a = require('./gone');"],
    ['module.require', "const a = module.require('./gone');"],
    ['require.resolve', "const a = require.resolve('./gone');"],
    ['import.meta.resolve', "const a = import.meta.resolve('./gone');"],
    ['new URL of a file', "const a = new URL('./gone.json', import.meta.url);"],
    ['new URL without a dot', "const a = new URL('gone.json', import.meta.url);"],
    ['declare module of a path', "export {};\ndeclare module './gone' {}"],
    ['reference path', '/// <reference path="./gone.d.ts" />'],
    ['reference types of a path', '/// <reference types="../gone" />'],
    ['a path from the root', "import '/gone';"],
  ])('refuses a missing %s', (_label, text) => {
    expect(checkPacked(plus('b.ts', text)).exit).toBe(1);
  });

  // One refused sample for each ending that is read.
  it.each(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'd.ts', 'd.mts', 'd.cts'])(
    'reads a file ending in .%s', ending => {
      expect(checkPacked(plus(`b.${ending}`, "import './gone';")).exit).toBe(1);
    });

  // An import that runs needs a file that runs; one for types needs source or a declaration.
  it.each([
    ['a script that imports a file with only a declaration', 'b.js', "import './x.js';", { 'x.d.ts': '' }],
    ['source that imports a value with only a declaration', 'b.ts', "import { a } from './x';", { 'x.d.ts': '' }],
    ['a script that requires a file with only source', 'b.cjs', "require('./x');", { 'x.ts': '' }],
    ['a declaration that takes from a script with no declaration', 'b.d.ts', "export type { A } from './x.js';",
      { 'x.js': '' }],
    ['source that takes a type from a script with no declaration', 'b.ts', "import type { A } from './x';",
      { 'x.js': '' }],
  ])('refuses %s', (_label, name, text, others) => {
    expect(checkPacked(plus(name, text, others)).exit).toBe(1);
  });

  it('refuses a `types` entry that is a script with no declaration', () => {
    expect(checkPacked(plus('x.js', '', { 'package.json': withManifest({ types: './x.js' })['package.json'] })).exit)
      .toBe(1);
  });

  it.each([
    ['a script and the script it imports', 'b.js', "import './x.js'; require('./x'); new URL('./', import.meta.url);"],
    ['types taken from a declaration', 'b.ts', "import type { A } from './x.js'; export type * from './x';"],
    ['text that only looks like an import', 'b.ts', "const s = \"from './gone'\"; // import './gone'\nexport default s;"],
    ['another package and an address', 'b.js', "import 'made-up'; new URL('https://example.com/', import.meta.url);"],
  ])('passes %s', (_label, name, text) => {
    expect(checkPacked(plus(name, text, A))).toMatchObject({ exit: 0 });
  });

  it.each([
    ['import()', "const a = import('./x/' + name);"],
    ['import() of a template', 'const a = import(`./x/${name}`);'],
    ['require', 'const a = require(name);'],
    ['new URL', 'const a = new URL(name, import.meta.url);'],
  ])('refuses a computed name in %s', (_label, text) => {
    const run = checkPacked(plus('b.js', text, A));
    expect(run).toMatchObject({ exit: 1, why: expect.arrayContaining(['imports by a computed name: "b.js"']) });
  });

  const manifested = (change, others = {}) => ({ ...withManifest(change), ...others });

  // `exports` in a form Node does not take.
  it.each([
    ['a target without a leading dot', { './a': 'x.js' }],
    ['a target that steps back', { './a': './d/../x.js' }],
    ['subpaths mixed with conditions', { './a': './x.js', import: './x.js' }],
    ['a key without a leading dot and slash', { a: './x.js' }],
    ['a key that starts with a dot and no slash', { '.a': './x.js' }],
    ['a subpath under a condition', { './a': { import: { './b': './x.js' } } }],
  ])('refuses `exports` with %s', (_label, exports) => {
    const run = checkPacked(manifested({ exports }, A));
    expect(run).toMatchObject({ exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) });
  });

  it('refuses `imports` with a target that steps back', () => {
    expect(checkPacked(manifested({ imports: { '#a': './d/../x.js' } }, A)).exit).toBe(1);
  });

  // An import by the package's own name goes through `exports`.
  const OWN_NAME = { name: 'made-up', exports: { '.': './x.js', './b': './x.js', './c/*': null } };
  it.each([
    ['a part that is not in `exports`', "import 'made-up/gone';"],
    ['a part that `exports` shuts', "import 'made-up/c/d';"],
    ['the whole, in a require', "require('made-up/other');"],
  ])('refuses an import of its own name: %s', (_label, text) => {
    expect(checkPacked(manifested(OWN_NAME, { ...A, 'b.js': text })).exit).toBe(1);
  });

  it('passes an import of its own name that `exports` holds, and of a name that only starts like it', () => {
    const text = "import 'made-up'; import 'made-up/b'; import 'made-up-other/gone';";
    expect(checkPacked(manifested(OWN_NAME, { ...A, 'b.js': text }))).toMatchObject({ exit: 0 });
  });

  it('refuses a runtime import of its own name where `exports` has types only', () => {
    const exports = { '.': './x.js', './t': { types: './x.d.ts' } };
    expect(checkPacked(manifested({ name: 'made-up', exports }, { ...A, 'b.js': "import 'made-up/t';" })).exit).toBe(1);
  });

  it.each(['main', 'module', 'bin'])('refuses a declaration as `%s`', field => {
    expect(checkPacked(manifested({ [field]: './x.d.ts' }, A)).exit).toBe(1);
  });

  it('refuses a source ending written in capitals', () => {
    const run = checkPacked(plus('b.JS', ''));
    expect(run).toMatchObject({ exit: 1, why: expect.arrayContaining(['cannot be read as source: "b.JS"']) });
  });

  it.each([
    ['a command named `types`', manifested({ bin: { types: './x.js' } }, A)],
    ['a declaration that imports a style sheet', plus('b.d.ts', "import './a.css';", { 'a.css': '' })],
    ['a declaration that imports a script for its effect', plus('b.d.ts', "import './x.js';", { 'x.js': '' })],
    ['a declaration made for a style sheet', plus('b.ts', "import type c from './a.css';", { 'a.d.css.ts': '' })],
    ['a long chain', plus('b.js', `const made = ${'1+'.repeat(20000)}1;`)],
    ['a folder named with a slash', plus('b.cjs', "require('./d/');", { 'd/index.js': '' })],
  ])('passes %s', (_label, files) => {
    expect(checkPacked(files)).toMatchObject({ exit: 0 });
  });

  it('refuses a file path named with a slash', () => {
    expect(checkPacked(plus('b.js', "import './x.js/';", A)).exit).toBe(1);
  });

  it.each(['mjs', 'cjs'])('does not take a `.tsx` file for an import of a `.%s` name', ending => {
    expect(checkPacked(plus('b.ts', `import './x.${ending}';`, { 'x.tsx': '' })).exit).toBe(1);
  });

  // One sample for each rule a wrong change could leave unseen.
  it.each([
    ['a declaration named outright, for an import that runs', plus('b.js', "import './x.d.ts';", { 'x.d.ts': '' })],
    ['an empty folder of commands', manifested({ directories: { bin: './empty' } }, { 'empty/': '' })],
    ['a `types` condition that is a script with no declaration',
      manifested({ exports: { './a': { types: './x.js', default: './x.js' } } }, { 'x.js': '' })],
  ])('refuses %s', (_label, files) => {
    expect(checkPacked(files).exit).toBe(1);
  });

  it.each([
    ['a `.d.mts` declaration for a `.mjs` name', plus('b.d.ts', "export type { A } from './x.mjs';", { 'x.d.mts': '' })],
    ['a `.tsx` file for a `.js` name', plus('b.d.ts', "export type { A } from './x.js';", { 'x.tsx': '' })],
    ['a bundled package that lacks a file', plus('node_modules/m/i.js', "import './gone';")],
  ])('passes %s', (_label, files) => {
    expect(checkPacked(files)).toMatchObject({ exit: 0 });
  });

  // Conditions that load for nobody, and a part of the package that a closer pattern shuts.
  it.each([
    ['a number as a condition', { './a': { 1: './x.js', default: './x.js' } }],
    ['a number as a condition further down', { './a': { import: { 0: './x.js' } } }],
    ['a subpath with only an unknown word', { './a': { made: './x.js' } }],
    ['a list with only an unknown word', { './a': [{ made: './x.js' }] }],
    ['only an unknown word one level down', { './a': { import: { made: './x.js' } } }],
    ['no subpaths and only unknown words one level down', { import: { made: './x.js' } }],
    ['a list without subpaths that loads for nobody', [{ made: './x.js' }]],
  ])('refuses `exports` with %s', (_label, exports) => {
    const run = checkPacked(manifested({ exports }, A));
    expect(run).toMatchObject({ exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) });
  });

  it.each([
    ['a list where a later entry loads', [{ made: './x.js' }, './x.js']],
    ['a list under a subpath where a later entry loads', { './a': [{ made: './x.js' }, { default: './x.js' }] }],
    ['types for a version range as the only condition', { './a': { 'types@>=5': './x.d.ts' } }],
  ])('passes `exports` with %s', (_label, exports) => {
    expect(checkPacked(manifested({ exports }, A))).toMatchObject({ exit: 0 });
  });

  it('takes the longer of two patterns that start the same', () => {
    const made = exports => checkPacked(manifested({ name: 'made-up', exports: { '.': './x.js', ...exports } },
      { ...A, 'b.js': "import 'made-up/c/d.js';" })).exit;
    expect(made({ './c/*': './x.js', './c/*.js': null })).toBe(1);
    expect(made({ './c/*': null, './c/*.js': './x.js' })).toBe(0);
  });

  it.each([
    ['without a declaration', './y.js', { 'y.js': '' }, 1],
    ['with its declaration beside it', './y.js', { 'y.js': '', 'y.d.ts': '' }, 0],
    ['that is a declaration', './y.d.ts', { 'y.d.ts': '' }, 0],
    ['with a declaration only under another condition', { types: './y.d.ts', default: './z.js' }, { 'y.d.ts': '', 'z.js': '' }, 0],
    ['that only adds an ending', './y.js', { 'y.js': '', 'y.js.d.ts': '' }, 1],
  ])('looks for types behind a type import by its own name %s', (_label, target, files, exit) => {
    const exports = { '.': './x.js', './y': target };
    for (const [name, text] of [['b.ts', "import type { Y } from 'made-up/y';"], ['b.d.ts', "export * from 'made-up/y';"]]) {
      expect(checkPacked(manifested({ name: 'made-up', exports }, { ...A, ...files, [name]: text })).exit, name).toBe(exit);
    }
  });

  it('takes an import for its effect by the own name in a declaration, types or not', () => {
    const made = manifested({ name: 'made-up', exports: { '.': './x.js', './y': './y.js' } },
      { ...A, 'y.js': '', 'b.d.ts': "import 'made-up/y';" });
    expect(checkPacked(made)).toMatchObject({ exit: 0 });
  });

  it.each([
    ['a declaration for a style sheet', './y.css', { 'y.css': '', 'y.d.css.ts': '' }, 0],
    ['only a `.tsx` beside a `.mjs`', './y.mjs', { 'y.mjs': '', 'y.tsx': '' }, 1],
    ['a `.tsx` beside a `.js`', './y.js', { 'y.js': '', 'y.tsx': '' }, 0],
  ])('looks behind a type import by its own name as behind a path, with %s', (_label, target, files, exit) => {
    const made = manifested({ name: 'made-up', exports: { '.': './x.js', './y': target } },
      { ...A, ...files, 'b.d.ts': "export * from 'made-up/y';" });
    expect(checkPacked(made).exit).toBe(exit);
  });

  it('refuses an `imports` key that starts with `#/`, and `#` alone', () => {
    const made = key => manifested({ exports: './x.js', imports: { [key]: './x.js' } }, A);
    for (const key of ['#', '#/', '#/a', '#/*']) {
      expect(checkPacked(made(key)), key)
        .toMatchObject({ exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) });
    }
    for (const key of ['#a', '#a/b', '#*']) expect(checkPacked(made(key)), key).toMatchObject({ exit: 0 });
  });

  const imported = (key, target, more = {}) => manifested({ exports: './x.js', imports: { [key]: target } }, { ...A, ...more });
  const NOT_A_FORM = { exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) };

  it('refuses an `imports` key that ends in `/`', () => {
    for (const key of ['#a/', '#a//', '#a/*/']) expect(checkPacked(imported(key, './x.js')), key).toMatchObject(NOT_A_FORM);
  });

  it('allows a `*` key of `imports` with a `*` target that fits a packed file', () => {
    const files = { 'sub/y.js': '', 'sub/y.d.ts': '' };
    for (const [key, target] of [['#a/*', './*.js'], ['#a/*', './sub/*.js'], ['#a/*', './*'], ['#a/*.js', './*.js'],
      ['#a/*', './sub*.js'], ['#*', './*.js'], ['#a/*', './sub//*.js'], ['#a/*', ['./*.js']],
      ['#a/*', { types: './sub/*.d.ts', default: './sub/*.js' }]]) {
      expect(checkPacked(imported(key, target, files)), `${key} ${JSON.stringify(target)}`).toMatchObject({ exit: 0 });
    }
  });

  it('refuses a `*` target of `imports` that fits no packed file or leaves the package', () => {
    for (const target of ['./*.mjs', './none/*.js', './*/*.js']) {
      expect(checkPacked(imported('#a/*', target)), target).toMatchObject({ exit: 1 });
    }
    for (const target of ['../*.js', './sub/../*.js', './node_modules/d/*.js', './%2e%2e/*.js']) {
      expect(checkPacked(imported('#a/*', target)), target).toMatchObject(NOT_A_FORM);
    }
    // A key without `*` takes the `*` in its target as it stands.
    expect(checkPacked(imported('#a', './*.js'))).toMatchObject({ exit: 1 });
  });

  it('refuses an `imports` key with two `*`', () => {
    for (const key of ['#a/**', '#*/*']) expect(checkPacked(imported(key, './x.js')), key).toMatchObject(NOT_A_FORM);
  });

  it('refuses an `imports` target that is a URL, a built-in module or empty', () => {
    for (const target of ['node:fs', 'fs', 'file:///x.js', 'https://made-up/x.js', '']) {
      expect(checkPacked(imported('#a', target)), target).toMatchObject(NOT_A_FORM);
    }
    for (const target of ['dep', '@made-up/dep', 'dep/y.js']) {
      expect(checkPacked(imported('#a', target)), target).toMatchObject({ exit: 0 });
    }
  });

  it('refuses an `imports` target with a `/` behind the file name', () => {
    expect(checkPacked(imported('#a', './x.js/'))).toMatchObject({ exit: 1 });
  });

  it('refuses `node_modules` written in any case of letters', () => {
    const files = { 'Node_Modules/i.js': '' };
    for (const [key, target] of [['#a', './Node_Modules/i.js'], ['#a/*', './NODE_MODULES/*.js']]) {
      expect(checkPacked(imported(key, target, files)), target).toMatchObject(NOT_A_FORM);
    }
  });

  it('takes a digit behind a repeated `*` as a digit', () => {
    expect(checkPacked(imported('#a/*', './*/*0.js', { 'p/p0.js': '' }))).toMatchObject({ exit: 0 });
  });

  it('asks a repeated `*` to stand for the same text', () => {
    expect(checkPacked(imported('#a/*', './*/*.js', { 'p/q.js': '' }))).toMatchObject({ exit: 1 });
  });

  it('does not count a file under `node_modules` as fitting a `*`', () => {
    expect(checkPacked(imported('#a/*', './sub/*.js', { 'sub/node_modules/d/i.js': '' }))).toMatchObject({ exit: 1 });
  });

  it('refuses a `%` in a target', () => {
    for (const [key, target] of [['#a/*', './%*/out.js'], ['#a', './a%20b.js']]) {
      expect(checkPacked(imported(key, target, { '%q/out.js': '', 'a%20b.js': '' })), target).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses an `exports` key that ends in `/`', () => {
    for (const key of ['./', './a/', './a//']) {
      expect(checkPacked(manifested({ exports: { '.': './x.js', [key]: './x.js' } }, A)), key).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses an `exports` key with two `*`', () => {
    for (const key of ['./a/**', './*/*']) {
      expect(checkPacked(manifested({ exports: { '.': './x.js', [key]: './x.js' } }, A)), key).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses an `exports` target with a `/` behind it, in every place', () => {
    for (const exports of ['./x.js/', { './a': './x.js/' }, { './a': './x.js//' }, ['./x.js/', './x.js'],
      { node: { import: './x.js/' }, default: './x.js' }]) {
      expect(checkPacked(manifested({ exports }, A)), JSON.stringify(exports)).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses an `imports` target that is an odd package name', () => {
    for (const target of ['@made-up', '@made-up/', 'de%70', '@made-up/de%70', 'dep\\y.js', 'dep/', 'dep/y.js/']) {
      expect(checkPacked(imported('#a', target)), target).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses an empty list under a condition, which Node takes as `null`', () => {
    const value = { node: [], default: './x.js' };
    for (const exports of [value, { './a': value }]) {
      expect(checkPacked(manifested({ exports }, A)), JSON.stringify(exports)).toMatchObject(NOT_A_FORM);
    }
    expect(checkPacked(imported('#a', value))).toMatchObject(NOT_A_FORM);
  });

  it('refuses a target that reads as another file than the one packed', () => {
    for (const name of ['p#q.js', 'p?q.js', 'p\\q.js', 'p\tq.js', 'p\nq.js', 'p.js ']) {
      const files = { ...A, [name]: '' };
      const target = `./${name}`;
      expect(checkPacked(manifested({ exports: { './a': target } }, files)), target).toMatchObject(NOT_A_FORM);
      expect(checkPacked(imported('#a', target, files)), target).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses every `exports` target with `*`, also when a file is called `*.js`', () => {
    for (const exports of [{ './a/*': './*.js' }, { './a': './*.js' }, './*.js', { './a': ['./*.js', './x.js'] }]) {
      expect(checkPacked(manifested({ exports }, { ...A, '*.js': '' })), JSON.stringify(exports)).toMatchObject(NOT_A_FORM);
    }
  });

  it('does not count a file called `*` as fitting a `*` of `imports`', () => {
    expect(checkPacked(imported('#a/*', './*.mjs', { '*.mjs': '' }))).toMatchObject({ exit: 1 });
    expect(checkPacked(imported('#a/*', './*.mjs', { '*.mjs': '', 'y.mjs': '' }))).toMatchObject({ exit: 0 });
  });

  it('refuses a package target of `imports` with a part that steps away', () => {
    for (const target of ['dep/../../out.js', 'dep/./y.js', 'dep/..', 'dep/node_modules/y.js', 'dep/Node_Modules/y.js']) {
      expect(checkPacked(imported('#a', target)), target).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses a package target of `imports` with a character of an address', () => {
    for (const target of ['dep/y.js?q', 'dep/p#q.js', 'dep/p\\q.js', 'dep/p\tq.js', 'dep/y.js ', 'dep ']) {
      expect(checkPacked(imported('#a', target)), JSON.stringify(target)).toMatchObject(NOT_A_FORM);
    }
  });

  it('refuses `imports` with only an unknown word', () => {
    expect(checkPacked(manifested({ imports: { '#a': { made: './x.js' } } }, A)).exit).toBe(1);
  });

  it('refuses an import of its own name that a closer pattern shuts, wherever that pattern stands', () => {
    const exports = { '.': './x.js', './c/*': './x.js', './c/d/*': null };
    const made = manifested({ name: 'made-up', exports }, { ...A, 'b.js': "import 'made-up/c/d/e';" });
    expect(checkPacked(made).exit).toBe(1);
    expect(checkPacked(manifested({ name: 'made-up', exports }, { ...A, 'b.js': "import 'made-up/c/e';" })).exit).toBe(0);
  });

  it('refuses a number as a condition key in `exports`, as Node does', () => {
    for (const key of ['0', '42', '1.5', '4294967294']) {
      const exports = { './a': { [key]: './x.js', default: './x.js' } };
      expect(checkPacked(manifested({ exports }, A)), key)
        .toMatchObject({ exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) });
    }
    for (const key of ['01', '-1', '1.0', '4294967295', 'node20']) {
      const exports = { './a': { [key]: './x.js', default: './x.js' } };
      expect(checkPacked(manifested({ exports }, A)), key).toMatchObject({ exit: 0 });
    }
  });

  it('refuses a number as a condition key in `imports`, as Node does', () => {
    const made = key => manifested({ exports: './x.js', imports: { '#a': { default: { [key]: './x.js', default: './x.js' } } } }, A);
    expect(checkPacked(made('0'))).toMatchObject({ exit: 1, why: expect.arrayContaining(['is not in a form Node takes']) });
    expect(checkPacked(made('01'))).toMatchObject({ exit: 0 });
  });

  it('refuses a file the parser cannot read', () => {
    const run = checkPacked(plus('b.ts', 'const = ;'));
    expect(run).toMatchObject({ exit: 1, why: expect.arrayContaining(['cannot be read as source: "b.ts"']) });
  });

  it.each([
    ['an entry that takes from outside it', { ...WHOLE, 'a.ts': "export type * from '../guard/contract';\n" }],
    ['an import of a file it does not hold', { ...WHOLE, 'dist/b.d.ts': "import type { C } from './gone.js';\n" }],
    ['a reference to a file it does not hold', { ...WHOLE, 'dist/c.d.ts': '/// <reference path="../../x.d.ts" />\n' }],
    ['an export with no file', withManifest({ exports: { './a': './gone.ts' } })],
    ['an export that leaves the package', { ...withManifest({ exports: { './a': '../a.ts' } }), '../a.ts': '' }],
    ['an import of a file beside the package', { ...WHOLE, 'a.ts': "export * from '../beside';\n", '../beside.ts': '' }],
    ['a `types` with no file', withManifest({ types: './gone.d.ts' })],
    ['no exports', withManifest({ exports: undefined })],
    ['the placeholder version', withManifest({ version: '0.0.0' })],
    ['no package.json', { 'a.ts': '' }],
  ])('refuses %s', (_label, files) => {
    expect(checkPacked(files).exit).toBe(1);
  });

  it('refuses an import that runs of its own name where `exports` names a declaration', () => {
    const manifest = { name: 'made-up', exports: { '.': './x.js', './t': './x.d.ts' } };
    expect(checkPacked(manifested(manifest, { ...A, 'b.js': "import 'made-up/t';" })).exit).toBe(1);
    expect(checkPacked(manifested(manifest, { ...A, 'b.ts': "import type { T } from 'made-up/t';" }))).toMatchObject({ exit: 0 });
  });

  it.each([
    ['an array', ['./x.d.ts', './x.js'], "import 'made-up/t';"],
    ['a default before node', { default: './x.d.ts', node: './x.js' }, "import 'made-up/t';"],
    ['node before a default', { node: './x.d.ts', default: './x.js' }, "require('made-up/t');"],
    ['an import condition', { import: './x.d.ts', default: './x.js' }, "import('made-up/t');"],
    ['a require condition', { require: './x.d.ts', default: './x.js' }, "require('made-up/t');"],
    ['nested arrays and conditions', [{ node: [null, './x.d.ts'] }, './x.js'], "export * from 'made-up/t';"],
    ['a conditional array fallback', [{ browser: './x.js' }, './x.d.ts', './x.js'], "import 'made-up/t';"],
  ])('refuses a declaration selected before later JavaScript in %s', (_label, target, source) => {
    const run = checkPacked(manifested({ name: 'made-up', exports: { './t': target } }, { ...A, 'b.js': source }));
    expect(run.exit, run.printed()).toBe(1);
  });

  it.each([
    ['the root', ['./x.d.ts', './x.js'], 'made-up'],
    ['a pattern', { './*': ['./x.d.ts', './x.js'] }, 'made-up/t'],
  ])('refuses a declaration before JavaScript through %s', (_label, exports, name) => {
    const run = checkPacked(manifested({ name: 'made-up', exports }, { ...A, 'b.js': `import '${name}';` }));
    expect(run.exit, run.printed()).toBe(1);
  });

  it.each([
    ['JavaScript first in an array', ['./x.js', './x.d.ts']],
    ['a default before a declaration condition', { default: './x.js', node: './x.d.ts' }],
    ['null and unmatched types in an array', [null, { types: './x.d.ts' }, './x.js', './x.d.ts']],
    ['a blocked condition skipped by an array', [{ default: null, node: './x.d.ts' }, './x.js']],
    ['a nested default without a runtime match', { default: { types: './x.d.ts' }, node: './x.js' }],
    ['an array without a runtime match under a default', { default: [{ types: './x.d.ts' }, { types: './x.d.ts' }], node: './x.js' }],
    ['a types condition before JavaScript', { types: './x.d.ts', 'types@>=5': './x.d.ts', default: './x.js' }],
  ])('allows %s in a runtime self-import', (_label, target) => {
    const run = checkPacked(manifested({ name: 'made-up', exports: { './t': target } }, { ...A, 'b.js': "import 'made-up/t';" }));
    expect(run.exit, run.printed()).toBe(0);
  });

  it.each(["import 'made-up/t';", "require.resolve('made-up/t');", "import.meta.resolve('made-up/t');"])(
    'refuses a default that blocks later conditions: %s', source => {
      // One blocked entry of a list is enough, wherever it stands.
      for (const blocks of [null, [null], [null, { types: './x.d.ts' }], [{ types: './x.d.ts' }, null]]) {
        const exports = { './t': { default: blocks, node: './x.js' } };
        expect(checkPacked(manifested({ name: 'made-up', exports }, { ...A, 'b.js': source })).exit, JSON.stringify(blocks)).toBe(1);
      }
    });

  it('refuses a default whose list has no match where a declaration comes next', () => {
    const exports = { './t': { default: [{ types: './x.js' }], node: './x.d.ts' } };
    expect(checkPacked(manifested({ name: 'made-up', exports }, { ...A, 'b.js': "import 'made-up/t';" })).exit).toBe(1);
  });

  describe.each(['require.resolve', 'import.meta.resolve'])('%s, which only gives an address', call => {
    const passes = (exports, name, more = '') => checkPacked(
      manifested({ name: 'made-up', exports }, { ...A, 'b.js': `const a = ${call}('${name}');${more}` })).exit === 0;
    const NAMED = { '.': './x.js', './t': './x.d.ts', './u': { default: './x.d.ts' }, './v': { types: './x.d.ts' }, './w': null };

    it.each(['made-up/t', 'made-up/u', './x.d.ts'])('may name a declaration: %s', name => {
      expect(passes(NAMED, name)).toBe(true);
    });

    it.each([
      ['a module source', 'b.mjs', './x.d.ts', 'made-up/t', { './t': './x.d.ts' }],
      ['a CommonJS source', 'b.cjs', './x.d.cts', 'made-up/t', { './t': './x.d.cts' }],
      ['an ES module declaration', 'b.mjs', './x.d.mts', 'made-up/t', { './t': './x.d.mts' }],
      ['the root export', 'b.js', './x.d.ts', 'made-up', './x.d.ts'],
      ['an export pattern', 'b.js', './x.d.ts', 'made-up/x', { './*': './x.d.ts' }],
      ['an export array under a condition', 'b.js', './x.d.ts', 'made-up/t', { './t': { default: [null, './x.d.ts'] } }],
      ['a declaration before JavaScript in an array', 'b.js', './x.d.ts', 'made-up/t', { './t': ['./x.d.ts', './x.js'] }],
      ['a declaration before JavaScript in conditions', 'b.js', './x.d.ts', 'made-up/t', { './t': { default: './x.d.ts', node: './x.js' } }],
    ])('may find a declaration through %s', (_label, source, target, name, exports) => {
      const run = checkPacked(manifested({ name: 'made-up', exports }, {
        ...A, [target.slice(2)]: '', [source]: `const declarationPath = ${call}('${name}');`,
      }));
      expect(run.exit, run.printed()).toBe(0);
    });

    it.each(['made-up/v', 'made-up/w', 'made-up/gone', './gone.d.ts'])('is refused where there is nothing to find: %s', name => {
      expect(passes(NAMED, name)).toBe(false);
    });

    it.each(["import 'made-up/t';", "require('made-up/t');", "import('made-up/t');", "import './x.d.ts';"])('leaves refused what runs beside it: %s', text => {
      expect(passes(NAMED, 'made-up/t', ` ${text}`)).toBe(false);
    });
  });

  // Made-up values as keys and targets.
  it.each([
    ['quoted text with blanks', "made_up_name='made up secret with blanks'"],
    ['a lower-case name', 'made_up_token_name=made-up-value'],
    ['more than one line', 'made_up_name=made-up-first-line\nmade-up-second-line'],
    ['a value cut short', 'made-up-value-cut-sho'],
  ])('says which entry is not in a form Node takes, and none of its text: %s', (_label, value) => {
    for (const [change, place] of [
      [{ exports: { './a': './x.js', [value]: './x.js' } }, '`exports`, entry 2'],
      [{ exports: { './a': './x.js', './b': value } }, '`exports`, entry 2'],
      [{ exports: { './a': './*.js', './b': value } }, '`exports`, entry 1'],
      [{ exports: './x.js', imports: { '#a': './x.js', [value]: './x.js' } }, '`imports`, entry 2'],
      [{ exports: value }, '(`exports`)'],
    ]) {
      const run = checkPacked(manifested(change, A));
      expect(run.exit).toBe(1);
      expect(run.printed().includes(place), place).toBe(true);
      expect(/made[ _-]up/.test(run.printed()), 'text from inside a file is printed').toBe(false);
    }
  });

  // Made-up values. What is printed names files and counts, never text from inside a file.
  it.each([
    ['quoted text with blanks', "../gone/made_up_name='made up secret with blanks'"],
    ['a lower-case name', '../gone/made_up_token_name=made-up-value'],
    ['a value cut short', '../gone/made-up-value-cut-sho'],
    ['more than one line', '../gone/made_up_name=made-up-first-line\\nmade-up-second-line'],
  ])('does not print what a file holds: %s', (_label, value) => {
    for (const files of [
      { ...WHOLE, 'a.ts': `export type * from "${value}";\n` },
      { ...WHOLE, 'b.js': `require("${value}");\n` },
      { ...WHOLE, 'package.json': JSON.stringify({ name: 'made-up', version: '1.2.3', exports: { a: value, './b': value } }) },
      {
        ...WHOLE, 'b.js': `import "made-up-own/${value}";\n`,
        'package.json': JSON.stringify({ name: 'made-up-own', version: '1.2.3', exports: { './a': './a.ts' } }),
      },
      { ...WHOLE, 'b.js': `import("${value}" + made_up_name);\n` },
      { ...WHOLE, 'b.ts': `const made_up_name = = "${value}";\n` },
      { ...WHOLE, 'package.json': JSON.stringify({ version: '1.2.3', exports: { './a': './a.ts' }, bin: value }) },
      { ...WHOLE, 'package.json': JSON.stringify({ version: '1.2.3', exports: { './a': value } }) },
      { ...WHOLE, 'package.json': `{ "made_up_name": "${value}"\nmade-up-second-line` },
    ]) {
      const run = checkPacked(files);
      expect(run.exit).toBe(1);
      expect(/made[ _-]up/.test(run.printed()), 'text from inside a file is printed').toBe(false);
    }
  });
});
