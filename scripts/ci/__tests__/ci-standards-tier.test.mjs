// @vitest-environment node
// The standards tier: which changes qualify, which tests then run, and that main and every reader still see a partial run.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isSpecOnlyRawDiff, isStandardsOnlyRawDiff, isStandardsPath, onlyInventoryChanged, resolveQueueGroupBase,
} from '../../ci-card-only.mjs';
import { START, END } from '../../gen-inventory.mjs';
import { STANDARDS_OWN_SCRIPT_TESTS, pickStandardsTests } from '../spec-tests.mjs';
import { judgeRun, EXPECTED_MATRIX_JOBS, REQUIRED_JOBS, FULL_TEST_RECEIPT } from '../mq-result-reuse.mjs';
import { requiredChecksGreen } from '../deploy-required-checks.mjs';

const ALLOWED = [
  'src/_data/blocks/popover.json', 'src/_data/intents/tooltip.json', 'custom-elements.json',
  'conformance-vectors/tooltip.vectors.ts', 'conformance-vectors/tooltip-harness-contract.md',
  'conformance-vectors/__tests__/tooltip.fixture.ts', 'blocks/__tests__/unit/renderers/crossStrategy.test.ts',
  'src/_includes/block-descriptions/router.njk', 'src/_includes/block-descriptions/router-example/route-view.mjs',
  'src/_includes/project-webblocks.njk',
  'tests/interaction/router-example.spec.ts', 'tests/interaction/fixtures/router-adapter.mjs',
  'tests/interaction/fixtures/router-example.html', 'tests/interaction/fixtures/router-tab.ts',
];

const REFUSED = [
  // The delivery side.
  'scripts/ci-card-only.mjs', 'scripts/ci/test-timings.json', 'skills-src/conveyor/SKILL.md', '.github/workflows/ci.yml',
  '.githooks/pre-push', '.claude/settings.json', 'agent-memory-src/note.md', 'bun-trial/a.test.ts',
  // Package files and settings, also inside an allowed folder.
  'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'tsconfig.json', 'vitest.config.ts', 'vitest.setup.ts',
  'playwright.config.ts', '.eleventy.js', 'vite.config.mts', 'conformance-vectors/vitest.config.ts',
  'conformance-vectors/tsconfig.json', 'conformance-vectors/package.json', 'blocks/__tests__/vitest.config.ts',
  'tests/interaction/fixtures/playwright.config.ts',
  // Server of the browser tests, other test folders, product and build code.
  'tests/interaction/serve.mjs', 'tests/interaction/helpers.ts', 'tests/content/a.spec.ts', 'tests/visual/home.spec.ts',
  'blocks/renderers/jsx/index.ts', 'src/_data/backlog.js', 'src/_data/weSiteTheme.js', 'src/_data/designKnowledgeWatch.json',
  'src/_data/unknownRegistry/a.json', 'src/_layouts/base.njk', 'src/assets/js/a.js', 'src/_includes/a.js',
  'src/_includes/project-status.njk', 'src/_includes/project-range-anchor.njk', 'src/_includes/project-suggested-edit.njk',
  'conformance-vectors/AGENTS.md', 'conformance-vectors/a/CLAUDE.md', 'conformance-vectors/skill.md',
  'src/_includes/backlog-badges.njk', 'src/_includes/display-toolbar.njk', 'src/_includes/other/project-a.njk', 'src/_includes/project-a/b.njk',
  'src/_includes/block-descriptions/other-example/a.mjs', 'conformance-vectors/run.mjs',
  // Odd spellings.
  'conformance-vectors/../scripts/a.ts', 'conformance-vectors/.hidden.ts', 'conformance-vectors/a b.ts',
  'conformance-vectors/a.ts\n', 'conformance-vectors/node_modules/a.ts', 'conformance-vectors//a.ts', './custom-elements.json', '',
];

describe('standards tier path list', () => {
  it.each(ALLOWED)('allows %s', (path) => expect(isStandardsPath(path)).toBe(true));
  it.each(REFUSED)('refuses %j', (path) => expect(isStandardsPath(path)).toBe(false));
});

const OID = (digit) => digit.repeat(40);
const record = (path, status = 'M', oldMode, newMode) => {
  const modes = { A: ['000000', '100644'], M: ['100644', '100644'], D: ['100644', '000000'] }[status] ?? ['100644', '100644'];
  return `:${oldMode ?? modes[0]} ${newMode ?? modes[1]} ${OID('a')} ${OID('b')} ${status}\0${path}\0`;
};
const good = record('custom-elements.json');

describe('standards tier diff: any doubt means full', () => {
  it('accepts additions, changes and deletions of listed files, with cards and docs beside them', () => {
    expect(isStandardsOnlyRawDiff(good + record('conformance-vectors/a.vectors.ts', 'A') + record('conformance-vectors/b.md', 'D')
      + record('backlog/12-a-card.md', 'A') + record('AGENTS.md') + record('docs/a/b.md'))).toBe(true);
  });
  it('needs at least one standards path: cards and docs alone stay on their own light path', () => {
    expect(isStandardsOnlyRawDiff(record('backlog/12-a-card.md') + record('AGENTS.md'))).toBe(false);
  });
  it('a whole merge group of backlog cards alone needs none: added, changed or deleted', () => {
    const cards = record('backlog/12-a-card.md', 'A') + record('backlog/13-b.md') + record('backlog/14-c.md', 'D');
    expect(isStandardsOnlyRawDiff(cards, { queueGroup: true })).toBe(true);
    expect(isStandardsOnlyRawDiff(cards)).toBe(false);
  });
  it.each([
    ['a doc', record('docs/a/b.md')], ['a script', record('scripts/a.mjs')], ['the top AGENTS.md', record('AGENTS.md')],
    ['a skill page', record('skills-src/a/SKILL.md')], ['a workflow', record('.github/workflows/ci.yml')],
    ['a package file', record('package.json')], ['test settings', record('vitest.config.ts')],
    ['an agent page among the cards', record('backlog/AGENTS.md')], ['a card made executable', record('backlog/13-b.md', 'M', '100644', '100755')],
  ])('a merge group of cards and %s stays out', (_name, other) => {
    expect(isStandardsOnlyRawDiff(record('backlog/12-a-card.md') + other, { queueGroup: true })).toBe(false);
  });
  it('an empty merge group stays out', () => expect(isStandardsOnlyRawDiff('', { queueGroup: true })).toBe(false));
  it.each(['docs/agent/reviewer-expectations.md', 'docs/agent/a/b.md','docs/Agent/a.md', 'CLAUDE.md'])('%s beside it means full, changed or gone', (page) => {
    expect(isStandardsOnlyRawDiff(good + record(page))).toBe(false);
    expect(isStandardsOnlyRawDiff(good + record(page, 'D'))).toBe(false);
  });
  it('the older spec route leaves the pages our agents work from out too', () => {
    const spec = record('src/_data/blocks/popover.json');
    expect(isSpecOnlyRawDiff(spec + record('docs/a/b.md'))).toBe(true);
    for (const page of ['docs/agent/reviewer-expectations.md', 'CLAUDE.md', 'docs/a/AGENTS.md']) expect(isSpecOnlyRawDiff(spec + record(page))).toBe(false);
  });
  it('AGENTS.md may change in its generated counts and nowhere else', () => {
    const page = (counts, before = 'Rules.', more = '') => `${before}\n${START}\n${counts}\n${END}\nMore rules.\n${more}`;
    expect(onlyInventoryChanged(page('- 98'), page('- 99'))).toBe(true);
    expect(onlyInventoryChanged(page('- 98'), page('- 99', 'Other rules.'))).toBe(false);
    expect(onlyInventoryChanged(page('- 98'), page('- 99', 'Rules.', 'One rule more.'))).toBe(false);
    expect(onlyInventoryChanged(page('- 98'), page('- 99', 'Rules.', `${START}\nA rule.\n${END}\n`))).toBe(false);
    expect(onlyInventoryChanged('Rules.\n', 'Rules.\n')).toBe(false);
    expect(onlyInventoryChanged(page('- 98'), '')).toBe(false);
  });
  it('a deleted block or vector source means full: it can take coverage with it', () => {
    for (const path of ['blocks/__tests__/unit/a.test.ts', 'conformance-vectors/a.vectors.ts', 'conformance-vectors/__tests__/a.fixture.ts']) {
      expect(isStandardsOnlyRawDiff(good + record(path, 'D'))).toBe(false);
    }
  });
  it('one other change means full', () => {
    expect(isStandardsOnlyRawDiff(good + record('scripts/a.mjs'))).toBe(false);
  });
  it('a rename counts both names', () => {
    expect(isStandardsOnlyRawDiff(record('scripts/a.ts', 'D') + record('conformance-vectors/a.ts', 'A'))).toBe(false);
    expect(isStandardsOnlyRawDiff(record('conformance-vectors/a.ts', 'D') + record('blocks/a.ts', 'A'))).toBe(false);
    expect(isStandardsOnlyRawDiff(record('conformance-vectors/a.ts', 'D') + record('conformance-vectors/b.ts', 'A'))).toBe(false);
    expect(isStandardsOnlyRawDiff(record('conformance-vectors/a.md', 'D') + record('conformance-vectors/b.md', 'A'))).toBe(true);
  });
  it.each([
    ['executable', record('conformance-vectors/a.ts', 'M', '100644', '100755')],
    ['becomes a link', record('conformance-vectors/a.ts', 'M', '100644', '120000')],
    ['deleted link', record('conformance-vectors/a.ts', 'D', '120000', '000000')],
    ['submodule', record('conformance-vectors/a.ts', 'A', '000000', '160000')],
    ['type change', record('conformance-vectors/a.ts', 'T')],
    ['rename status', record('conformance-vectors/a.ts', 'R100')],
    ['status and modes disagree', record('conformance-vectors/a.ts', 'A', '100644', '100644')],
  ])('%s', (_name, bad) => expect(isStandardsOnlyRawDiff(good + bad)).toBe(false));
  it('too many, too large, cut off or unreadable', () => {
    for (const raw of [undefined, '', 'x', good.slice(0, -1), `${good}stray\0`, good.repeat(501)]) {
      expect(isStandardsOnlyRawDiff(raw)).toBe(false);
    }
    const long = record(`conformance-vectors/${'a'.repeat(1000)}.ts`);
    expect(isStandardsOnlyRawDiff(long.repeat(300))).toBe(false);
  });
});

describe('a merge group is judged as a whole, from fresh main', () => {
  const main = OID('1');
  const base = OID('2'); // the entry ahead in the queue
  const exec = (replies = {}) => (_cmd, args) => {
    if (args[0] === 'rev-parse') return `${replies.tip ?? main}\n`;
    if (args.includes('--all')) return replies.bases ?? `${main}\n`;
    if (args.includes('--is-ancestor')) { if (replies.notUnder) throw new Error('not an ancestor'); return ''; }
    throw new Error('unexpected');
  };
  const call = (replies, extra = {}) => resolveQueueGroupBase({ exec: exec(replies), base, head: 'HEAD', baseRef: 'main', freshMainSha: main, ...extra });

  it('diffs from fresh main, not from the entry ahead', () => expect(call()).toBe(main));
  it('gives no basis on doubt', () => {
    expect(call({}, { baseRef: 'lane/x' })).toBeNull();
    expect(call({}, { baseRef: undefined })).toBeNull();
    expect(call({}, { freshMainSha: '' })).toBeNull();
    expect(call({ tip: OID('3') })).toBeNull();
    expect(call({ bases: `${main}\n${base}\n` })).toBeNull();
    expect(call({ bases: '' })).toBeNull();
    expect(call({ notUnder: true })).toBeNull();
  });
});

describe('standards tier tests', () => {
  const files = [
    'blocks/__tests__/a.test.ts', 'conformance-vectors/__tests__/b.test.ts', 'src/_data/__tests__/c.test.ts',
    'tools/x/__tests__/d.test.ts', 'scripts/__tests__/tool.test.mjs', 'skills-src/y/__tests__/e.test.mjs', 'bun-trial/__tests__/f.test.ts',
    ...STANDARDS_OWN_SCRIPT_TESTS,
  ];
  it('takes every listed test outside the tool folders, and only the named ones inside scripts/', () => {
    expect(pickStandardsTests(files)).toEqual([
      'blocks/__tests__/a.test.ts', 'conformance-vectors/__tests__/b.test.ts', ...STANDARDS_OWN_SCRIPT_TESTS,
      'src/_data/__tests__/c.test.ts', 'tools/x/__tests__/d.test.ts',
    ].sort());
  });
  it('the command lists them for --tier=standards, and the smaller set for --tier=spec', () => {
    const command = fileURLToPath(new URL('../spec-tests.mjs', import.meta.url));
    const listed = (tier) => {
      const done = spawnSync(process.execPath, [command, '--list', `--tier=${tier}`], { encoding: 'utf8', timeout: 120_000 });
      expect(done.status, done.stderr).toBe(0);
      return done.stdout.trim().split('\n');
    };
    const standards = listed('standards');
    // Written out here: taking one off the program's list turns this red.
    expect(standards.filter((f) => f.startsWith('scripts/'))).toEqual([
      'scripts/__tests__/backlog-resolved-split.test.mjs',
      'scripts/__tests__/browser-test-folders.test.mjs',
      'scripts/__tests__/element-member-name-conformance.test.mjs',
      'scripts/__tests__/expression-text-contract.test.mjs',
      'scripts/__tests__/intents-plugs-fold-acceptance.test.mjs',
      'scripts/__tests__/intents-plugs-fold-contracts.test.mjs',
      'scripts/__tests__/plug-summary-markup.test.mjs',
      'scripts/__tests__/repo-scan-tests.test.mjs',
      'scripts/__tests__/testing-notes-advisory.test.mjs',
      'scripts/__tests__/undeclared-deps.test.mjs',
      'scripts/ci/__tests__/shard-assign.test.mjs',
      'scripts/gen-wrapper/__tests__/genWrapper.test.mjs',
      'scripts/lib/__tests__/could-let-somebody-in.test.mjs',
      'scripts/lib/__tests__/hermetic-test-scan.test.mjs',
      'scripts/readiness/__tests__/forge-flagged-name-rule.test.mjs',
      'scripts/readiness/__tests__/forge-key-structure-tracked.test.mjs',
    ]);
    expect(standards.filter((f) => /^(skills-src|bun-trial)\//.test(f))).toEqual([]);
    expect(standards).toContain('blocks/__tests__/unit/renderers/crossStrategy.test.ts');
    expect(listed('spec')).not.toContain('blocks/__tests__/unit/renderers/crossStrategy.test.ts');
  }, 250_000);
  it('an empty or odd list is an error', () => {
    expect(() => pickStandardsTests([])).toThrow('run the full suite');
    expect(() => pickStandardsTests(undefined)).toThrow('run the full suite');
    expect(() => pickStandardsTests(files.filter((f) => !f.startsWith('blocks/')))).toThrow('no test found under blocks/');
    expect(() => pickStandardsTests(files.filter((f) => f !== STANDARDS_OWN_SCRIPT_TESTS[0]))).toThrow('missing');
    expect(() => pickStandardsTests([...files, 'blocks/__tests__/a b.test.ts'])).toThrow('run the full suite');
    expect(() => pickStandardsTests([...files, 'blocks/__tests__/a.test.tsx'])).toThrow('ambiguous');
  });
});

describe('after landing, a run of this tier never counts as full', () => {
  const sha = OID('c');
  const run = { event: 'merge_group', head_sha: sha, status: 'completed', conclusion: 'success' };
  // Deliberately the most generous shape: every full-run job green with its receipt, plus the tier's parts.
  const full = [...EXPECTED_MATRIX_JOBS, ...REQUIRED_JOBS].map((name) => ({
    name, conclusion: 'success', steps: [{ name: FULL_TEST_RECEIPT, conclusion: 'success' }],
  }));
  it('main does not reuse its queue result', () => {
    expect(judgeRun(run, full, sha).reuse).toBe(true);
    expect(judgeRun(run, [...full, { name: 'spec-tests (1)', conclusion: 'success' }], sha))
      .toMatchObject({ reuse: false, why: expect.stringContaining('light-tier') });
    expect(judgeRun(run, [...full, { name: 'spec-tests', conclusion: 'skipped' }], sha).reuse).toBe(true);
  });
  it('the deploy check waits for a full run of the same commit', () => {
    const check = (name, suite, at) => ({ name, conclusion: 'success', started_at: at, check_suite: { id: suite } });
    const queue = [check('spec-tests (1)', 1, 'a'), check('test', 1, 'a'), check('smoke', 1, 'a')];
    expect(requiredChecksGreen(queue)).toBe(false);
    expect(requiredChecksGreen([...queue, check('test', 2, 'b'), check('smoke', 2, 'b')])).toBe(true);
  });
});
