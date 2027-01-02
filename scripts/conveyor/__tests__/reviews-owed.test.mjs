// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReviewsOwed, readReviewsOwed } from '../reviews-owed.mjs';
import { REVIEW_HOLD_LABELS } from '../../lib/review-escalation.mjs';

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

  it('runs when started through a link', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reviews-owed-link-'));
    try {
      const link = join(dir, 'linked.mjs');
      symlinkSync(fileURLToPath(new URL('../reviews-owed.mjs', import.meta.url)), link);
      // A wrong argument ends the run before anything is read, so no `gh` is called.
      const out = spawnSync(process.execPath, [link, '--nope'], { encoding: 'utf8' });
      expect([out.status, out.stdout]).toEqual([2, 'usage: reviews-owed.mjs [--json] [--settle]\n']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // One merged request per case; `view` is what the repository answers for it.
  const head = 'a'.repeat(40);
  const comment = (body, i = 0, login = 'chalbert') => ({ node_id: `IC_${i}`, user: { login, type: 'User' }, body });
  const view = ({ sha = head, labels = ['review:accepted'], association = 'OWNER', comments, total } = {}) => ({ headRefOid: head,
    labels: ['after-merge-review:owed', ...labels].map((name) => ({ name })), total,
    comments: comments ?? [comment(`<!-- reviewed-sha: ${sha} -->`, 0, association === 'OWNER' ? 'chalbert' : 'somebody-else')] });
  // 100 comments that end in an acceptance of the merged head, and one more on the next page.
  const long = (last) => [...Array.from({ length: 99 }, (_, i) => comment('a note', i)), comment(`<!-- reviewed-sha: ${head} -->`, 99), comment(last, 100)];
  const forge = (answer) => {
    const removed = new Set(), calls = [];
    const gh = (args) => {
      calls.push(args);
      if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: answer.total ?? answer.comments.length } } } } });
      const page = /\/issues\/2\/comments\?per_page=100&page=(\d+)$/.exec(args[1]);
      if (page) return JSON.stringify(answer.comments.slice((page[1] - 1) * 100, page[1] * 100));
      if (args[0] === 'api') return `${JSON.stringify(args[2].startsWith(`repos/${repos[0]}/`) && !removed.has('2') ? [{ number: 2, mergedAt: ago(3) }] : [])}\n`;
      if (args[1] === 'view') return JSON.stringify(answer && { headRefOid: answer.headRefOid, labels: answer.labels });
      removed.add(args[2]);
      return '';
    };
    return { gh, calls, writes: () => calls.filter((a) => a[1] === 'edit') };
  };

  it('with --settle takes the label off a request whose merged head a review accepted, and can run again', () => {
    const repo = forge(view());
    const out = run(['--settle'], repo.gh);
    expect(out).toEqual({ code: 0, text: `${repos[0]}#2 review accepted, label taken off\n` });
    expect(repo.writes()).toEqual([['pr', 'edit', '2', '--repo', repos[0], '--remove-label', 'after-merge-review:owed']]);
    expect(run(['--settle'], repo.gh)).toEqual({ code: 0, text: 'no review is owed\n' });
    expect(repo.writes()).toHaveLength(1);
  });

  it('with --settle takes the label off when a later page holds only a note', () => {
    const repo = forge(view({ comments: long('a note') }));
    expect(run(['--settle'], repo.gh).code).toBe(0);
    expect(repo.writes()).toHaveLength(1);
  });

  it('writes nothing without --settle', () => {
    const repo = forge(view());
    expect(run([], repo.gh).code).toBe(1);
    expect(repo.calls.map((a) => a[0])).toEqual(['api', 'api']);
  });

  it.each([
    ['no review accepted it', view({ labels: [] })],
    ['the accepted head is another one', view({ sha: 'b'.repeat(40) })],
    ...REVIEW_HOLD_LABELS.map((hold) => [`it carries ${hold}`, view({ labels: ['review:accepted', hold] })]),
    ['the marker is from a stranger', view({ association: 'NONE' })],
    ['it cannot be read', null],
    ['a later page names another head', view({ comments: long(`<!-- reviewed-sha: ${'b'.repeat(40)} -->`) })],
    ['not every comment was read', view({ total: 2 })],
  ])('with --settle keeps the label when %s', (_, answer) => {
    const repo = forge(answer);
    const out = run(['--settle'], repo.gh);
    expect(out.code).toBe(1);
    expect(out.text).toContain(`${repos[0]}#2 merged 3 days ago (overdue)`);
    expect(repo.writes()).toEqual([]);
  });

  it.each([
    ['a hold label arrived', { labels: ['after-merge-review:owed', 'review:accepted', 'review:human'] }],
    ['the acceptance was taken off', { labels: ['after-merge-review:owed'] }],
    ['the head is another one', { headRefOid: 'b'.repeat(40) }],
    ['the request cannot be read again', null],
  ])('with --settle keeps the label when, after the comments were read, %s', (_, change) => {
    const repo = forge(view());
    let views = 0;
    const out = run(['--settle'], (args) => {
      const answer = repo.gh(args);
      if (args[1] !== 'view' || ++views === 1) return answer;
      if (change === null) throw new Error('no');
      const labels = change.labels?.map((name) => ({ name }));
      return JSON.stringify({ ...JSON.parse(answer), ...change, ...(labels ? { labels } : {}) });
    });
    expect(views).toBe(2);
    expect(out.text).toContain(`${repos[0]}#2 merged`);
    expect(repo.writes()).toEqual([]);
  });

  it('knows every hold there is, the mechanical one too', () => {
    expect(REVIEW_HOLD_LABELS).toEqual(expect.arrayContaining(['review:pending', 'review:changes', 'review:human', 'review:held-mechanical']));
  });

  it('with --settle prints no text of a failed command', () => {
    const secret = ['ghp', '_', 'A1b2C3d4E5f6G7h8I9j0'].join('');
    const repo = forge(view());
    const out = run(['--settle'], (args) => {
      if (args[1] === 'edit') throw Object.assign(new Error(`token="a quoted ${secret}"`), { stderr: `line one\n${secret}\n` });
      return repo.gh(args);
    });
    expect(out.text).toContain(`${repos[0]}#2 merged`);
    expect(out.text).not.toContain(secret.slice(4, 14));
  });

  it('says so when nothing is owed', () => {
    expect(run([], answers([]))).toEqual({ code: 0, text: 'no review is owed\n' });
  });
});
