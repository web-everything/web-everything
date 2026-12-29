/**
 * Repair and inspection sessions read a request through trusted-pr-text.mjs: comments by our own accounts only.
 * Every account and value here is made up, apart from the public names of our own accounts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTrustedAccount, main, readTrustedPrText, selectTrustedPrText, WITHHELD_EXIT } from '../trusted-pr-text.mjs';

const REPO = 'web-everything/web-everything';
const HEADING = '🔁 review — changes requested';
const APP = { login: 'web-everything[bot]', type: 'Bot', id: 332649731 };
const OPERATOR = { login: 'chalbert', type: 'User', id: 760299 };
const STRANGER = { login: 'stranger-x', type: 'User' };
const LISTED_USER = { login: 'web-everything', type: 'User' };

const comment = (user, body) => ({ user, body, created_at: '2026-01-01T00:00:00Z' });
const pull = (over = {}) => ({
  title: 'T', body: 'B', user: APP, head: { repo: { full_name: REPO } }, base: { repo: { full_name: REPO } }, ...over,
});
const fakeGh = (p, comments) => (cmd, args) => (args.some((a) => a.endsWith('/comments'))
  ? comments.map((c) => JSON.stringify(c)).join('\n') : JSON.stringify(p));
const run = (p, comments, exec = fakeGh(p, comments)) => {
  let stdout = '';
  let stderr = '';
  const code = main(['7', `--repo=${REPO}`], { exec, out: (s) => { stdout += s; }, err: (s) => { stderr += s; } });
  return { code, stdout, stderr };
};

describe('comments', () => {
  it.each([
    ['another account', STRANGER],
    ['no author', null],
    ['an author with no login', { type: 'User' }],
    ['a User account on the login list only', LISTED_USER],
    ['an App login with type User', { login: 'web-everything[bot]', type: 'User' }],
    ['the operator login with type Bot', { login: 'chalbert', type: 'Bot' }],
    ['a Bot login without its suffix', { login: 'web-everything', type: 'Bot' }],
    ['an App login with no type', { login: 'web-everything[bot]' }],
    ['an App login with another number', { login: 'web-everything[bot]', type: 'Bot', id: 5 }],
    ['an App login with no number', { login: 'web-everything[bot]', type: 'Bot' }],
  ])('leaves out %s', (_label, user) => {
    const { code, stdout } = run(pull(), [comment(user, `${HEADING}\nLEFT-OUT-TEXT`), comment(APP, 'ours')]);
    const result = JSON.parse(stdout);
    expect(code).toBe(0);
    expect(stdout).not.toContain('LEFT-OUT-TEXT');
    expect(stdout).not.toContain('stranger-x');
    expect(result.leftOut).toBe(1);
    expect(result.comments.map((c) => c.body)).toEqual(['ours']);
  });

  it('keeps our App and the operator', () => {
    const result = selectTrustedPrText(pull(), [comment(APP, HEADING), comment(OPERATOR, 'by hand')]);
    expect(result.comments.map((c) => c.body)).toEqual([HEADING, 'by hand']);
    expect(result.leftOut).toBe(0);
    expect(isTrustedAccount(APP)).toBe(true);
  });

  it('reads every page of comments', () => {
    const calls = [];
    const exec = (cmd, args) => { calls.push(args); return fakeGh(pull(), [])(cmd, args); };
    readTrustedPrText({ pr: 7, repo: REPO, exec });
    expect(calls.find((a) => a.some((x) => x.endsWith('/comments')))).toContain('--paginate');
    for (const args of calls) expect(args.slice(0, 3)).toEqual(['api', '-X', 'GET']);
    // The account type must come through the projection: without it every comment of ours would be dropped.
    expect(calls.flat().join(' ')).toContain('type: .user.type');
    // The account number too: without it none of our comments would be recognised.
    expect(calls.flat().join(' ')).toContain('id: .user.id');
  });
});

describe('title and body', () => {
  it('shows them for our own request from our own repository', () => {
    const { code, stdout } = run(pull(), []);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ title: 'T', body: 'B', titleAndBodyWithheld: false });
  });

  it.each([
    ['another account', { user: STRANGER }],
    ['no author', { user: null }],
    ['a User account on the login list only', { user: LISTED_USER }],
    ['a fork', { head: { repo: { full_name: 'stranger-x/web-everything' } } }],
    ['a deleted head repository', { head: { repo: null } }],
    ['a missing base repository', { base: {} }],
  ])('withholds them and exits non-zero for %s', (_label, over) => {
    const { code, stdout } = run(pull({ title: 'SECRET-TITLE', body: 'SECRET-BODY', ...over }), [comment(APP, 'ours')]);
    expect(code).toBe(WITHHELD_EXIT);
    expect(stdout).not.toContain('SECRET-');
    expect(JSON.parse(stdout)).toMatchObject({ title: null, body: null, titleAndBodyWithheld: true });
  });
});

describe('failed reads', () => {
  it.each([
    ['the request read', /\/pulls\//],
    ['the comment read', /\/comments$/],
  ])('refuses when %s fails, and repeats nothing from the error', (_label, failing) => {
    const exec = (cmd, args) => {
      if (args.some((a) => failing.test(a))) {
        throw new Error('token="made up value" my_key=abc123madeup\nsecond-madeup-line ghs_madeupcutsho');
      }
      return fakeGh(pull(), [])(cmd, args);
    };
    const { code, stdout, stderr } = run(null, null, exec);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('trusted-pr-text: could not read the request');
  });

  it('refuses an unreadable answer, a bad number and a foreign repository', () => {
    expect(run(null, null, () => '{not json').code).toBe(1);
    expect(() => readTrustedPrText({ pr: '7/../x', repo: REPO, exec: () => '' })).toThrow(/--pr/);
    expect(() => readTrustedPrText({ pr: 7, repo: 'stranger-x/web-everything', exec: () => '' })).toThrow(/--repo/);
  });
});

/** The commands in a brief that would read a request's title, body or comments without the script. */
function directReads(source) {
  // A command runs to its closing backtick or the end of its line; `\` continuations are joined first.
  const commands = source.replace(/\\\n\s*/g, ' ').match(/\bgh\s+(?:pr|issue|api)\b[^`\n]*/g) ?? [];
  return commands.filter((command) => {
    if (/^gh\s+api\b/.test(command)) return /\/(?:pulls|issues)\//.test(command);
    const read = /^gh\s+(?:pr|issue)\s+(view|list)\b(.*)$/.exec(command);
    if (!read) return false;
    const rest = read[2].trim();
    if (rest === '') return false; // prose naming the command
    if (/(?:^|\s)(?:--comments|-c)(?=\s|=|$)/.test(rest) && read[1] === 'view') return true;
    const fields = [...rest.matchAll(/(?:--json)(?:\s+|=)["']?([A-Za-z,]+)/g)].flatMap((m) => m[1].split(','));
    // With no --json list, `view` prints the title and body.
    if (fields.length === 0) return read[1] === 'view';
    return fields.some((f) => ['title', 'body', 'comments', 'reviews', 'latestReviews'].includes(f));
  });
}

describe('the guard against direct reads', () => {
  it.each([
    'gh pr view 7 --json comments',
    'gh pr view {{PR_NUM}} --comments',
    'gh pr view {{PR_NUM}} --repo {{REPO}} -c',
    'gh pr view 7 --json=comments',
    'gh pr view 7 --json title,body',
    'gh pr view 7 --json comments,title',
    'gh pr view 7 --repo o/r --json number,labels,body',
    'gh pr view 7 --json "reviews"',
    'gh pr view 7 --json labels \\\n  --json comments',
    'gh pr view 7',
    'gh issue view 7 --json body',
    'gh pr list --json number,title',
    'gh api repos/o/r/issues/7/comments',
    'BODY=$(gh pr view 7 --json body --jq .body)',
  ])('refuses %s', (line) => {
    expect(directReads(`\`${line}\``)).not.toEqual([]);
  });
  it.each([
    'gh pr view {{PR_NUM}} --json labels --repo {{REPO}}',
    'gh pr view 7 --json baseRefName --jq .baseRefName',
    'gh pr view 7 --repo o/r --json number,labels,mergeable,headRefOid,statusCheckRollup,isDraft',
    'gh pr view',
    'gh pr checks 7 --repo o/r',
    'gh pr comment 7 --repo o/r --body-file <file>',
    'gh pr edit --add-label x',
  ])('allows %s', (line) => {
    expect(directReads(`\`${line}\``)).toEqual([]);
  });
});

describe('the two briefs read through this script', () => {
  const brief = (name) => readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../skills-src/conveyor', name), 'utf8',
  );
  it('sends each exit code of the fixer\'s read to its own route', () => {
    expect(brief('fix-agent-brief.md')).toMatch(/Exit 3 [^.]*withheld: stand down[\s\S]{0,200}failed read[^.]*\n`--outcome=blocked-on-infra`/);
  });
  it.each([['fix-agent-brief.md', 2], ['stuck-pr-inspect-brief.md', 1]])('%s', (name, uses) => {
    const source = brief(name);
    expect(source.match(/node [^\n`]*trusted-pr-text\.mjs"? \{\{/g)).toHaveLength(uses);
    expect(directReads(source)).toEqual([]);
    expect(source).toMatch(/never fetch(ed)? (it )?another way/i);
  });
});
