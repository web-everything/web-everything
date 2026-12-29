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
const APP = { login: 'web-everything[bot]', type: 'Bot' };
const OPERATOR = { login: 'chalbert', type: 'User' };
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

describe('the two briefs read through this script', () => {
  const brief = (name) => readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../skills-src/conveyor', name), 'utf8',
  );
  it.each([['fix-agent-brief.md', 2], ['stuck-pr-inspect-brief.md', 1]])('%s', (name, uses) => {
    const source = brief(name);
    expect(source.match(/node [^\n`]*trusted-pr-text\.mjs"? \{\{/g)).toHaveLength(uses);
    expect(source).not.toMatch(/gh pr view[^\n`]*--json [A-Za-z,]*\b(comments|title|body)\b[^\n`]*comments/);
    expect(source).toMatch(/never fetch(ed)? (it )?another way/i);
  });
});
