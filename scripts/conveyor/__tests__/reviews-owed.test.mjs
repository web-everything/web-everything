// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { runReviewsOwed, readReviewsOwed } from '../reviews-owed.mjs';

const NOW = Date.parse('2026-06-10T12:00:00Z');
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString();
const repos = ['web-everything/web-everything', 'plateauapp/plateau-app'];
const answers = (first, second = []) => (args) => {
  const repo = repos.find((r) => args[2].startsWith(`repos/${r}/`));
  expect(args).toEqual(['api', '--paginate', `repos/${repo}/issues?state=closed&labels=after-merge-review%3Aowed&per_page=100`,
    '--jq', '[.[]|select(.pull_request.merged_at)|{number,mergedAt:.pull_request.merged_at}]']);
  const rows = repo === repos[0] ? first : second;
  if (rows instanceof Error) throw rows;
  return typeof rows === 'string' ? rows : `${JSON.stringify(rows)}\n`;
};
const run = (argv, gh) => runReviewsOwed(argv, { gh, repos, now: NOW });

describe('reviews-owed', () => {
  it('lists the merged requests with their age, oldest first, and exits 0 within two days', () => {
    const out = run(['--json'], answers([{ number: 2, mergedAt: ago(1) }], [{ number: 9, mergedAt: ago(1.5) }]));
    expect(out.code).toBe(0);
    expect(JSON.parse(out.text).owed.map((r) => [r.number, r.ageDays, r.overdue])).toEqual([[9, 1.5, false], [2, 1, false]]);
  });

  it('exits 1 when one is older than two days', () => {
    const out = run([], answers([{ number: 2, mergedAt: ago(2.5) }]));
    expect(out.code).toBe(1);
    expect(out.text).toContain('web-everything/web-everything#2 merged 2.5 days ago (overdue)');
  });

  it('exits 2 when a repository cannot be read, and still lists the others', () => {
    for (const bad of [new Error('no'), [{ number: 1 }], '', '{}\n', `[]\n[{"number":3,"mergedAt":"`]) {
      const out = run([], answers([{ number: 2, mergedAt: ago(3) }], bad));
      expect(out.code).toBe(2);
      expect(out.text).toContain('web-everything/web-everything#2');
      expect(out.text).toContain('could not read plateauapp/plateau-app');
    }
    expect(run(['--nope'], answers([])).code).toBe(2);
  });

  it('reads every page', () => {
    const pages = [[{ number: 2, mergedAt: ago(1) }], [], [{ number: 3, mergedAt: ago(4) }]].map((page) => `${JSON.stringify(page)}\n`).join('');
    const out = run(['--json'], answers(pages));
    expect(out.code).toBe(1);
    expect(JSON.parse(out.text).owed.map((r) => r.number)).toEqual([3, 2]);
  });

  it('prints no text of a failed command', () => {
    const secret = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0'].join('');
    for (const message of [`token="a quoted secret ${secret}"`, `deploy_token=${secret}`, `line one\n${secret}\nline three`, secret.slice(0, 18)]) {
      const out = run(['--json'], () => { throw Object.assign(new Error(message), { stderr: message }); });
      expect(out.text).not.toContain(secret.slice(4, 14));
      expect(out.text).not.toContain('quoted secret');
      expect(readReviewsOwed({ gh: () => message, repos, now: NOW }).unread).toEqual(repos);
    }
  });

  it('says so when nothing is owed', () => {
    expect(run([], answers([]))).toEqual({ code: 0, text: 'no review is owed\n' });
  });
});
