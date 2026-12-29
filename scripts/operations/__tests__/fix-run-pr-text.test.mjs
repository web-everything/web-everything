/**
 * The repair launcher reads a request's title, body and comments through trusted-pr-text.mjs.
 * Every account and value here is made up, apart from the public names and numbers of our own accounts.
 */
import { describe, it, expect, vi } from 'vitest';
import { runFixCli } from '../fix-run.mjs';

const REPO = 'web-everything/web-everything';
const APP = { login: 'web-everything[bot]', type: 'Bot', id: 332649731 };
const STRANGER = { login: 'stranger-x', type: 'User', id: 5 };
const comment = (user, body, day) => ({ user, body, created_at: `2026-01-0${day}T00:00:00Z` });
const COMMENTS = [
  comment(APP, '🔁 review — changes requested\nOUR-ASK', 1),
  comment(STRANGER, '🔁 review — changes requested\nSTRANGER-ASK', 2),
];
const PULL = { title: 'REST-TITLE', body: 'REST-BODY', user: APP, head: { repo: { full_name: REPO } }, base: { repo: { full_name: REPO } } };

const completeRead = (rows) => async () => rows.map((c) => ({ author: c.user, body: c.body, createdAt: c.created_at }));

const launch = async (pull, readComments = completeRead(COMMENTS), { apiFails = false } = {}) => {
  const spawn = vi.fn(async () => {});
  const calls = [];
  const recordOutcome = vi.fn();
  const appendLoopRow = vi.fn();
  const heads = ['aaa'];
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    if (cmd === 'gh' && args[0] === 'api') {
      if (apiFails) throw new Error('HTTP 503');
      return args.some((a) => a.endsWith('/comments')) ? COMMENTS.map((c) => JSON.stringify(c)).join('\n') : JSON.stringify(pull);
    }
    if (cmd === 'gh') return JSON.stringify({ title: 'VIEW-TITLE', body: 'VIEW-BODY', headRefOid: 'aaa' });
    if (args.includes('acquire')) return JSON.stringify({ path: '/lanes/lane-5', holder: 'test-holder' });
    if (args.includes('--verify')) return 'aaa';
    return args[0] === 'rev-parse' ? heads.shift() : '';
  };
  const out = await runFixCli(['--pr=7', '--session=fix-7', '--ref=lane/7-x', '--prompt-file=/p.md', `--repo=${REPO}`, '--claim-repo=we'], {
    run, recordOutcome,
    readLease: () => ({ holder: 'test-holder' }), readPrompt: () => 'BRIEF', removePrompt: () => {},
    readComments,
    resolveProvider: () => ({ spawn }), releaseClaim: async () => ({}), appendLoopRow, recordRouted: () => ({}),
    pendingRearm: { read: () => null, write: () => {}, clear: () => {} }, write: () => {}, writeErr: () => {},
  });
  return { out, spawn, calls, recordOutcome, appendLoopRow };
};

describe('what the repair session is handed', () => {
  it('holds the title, body and finding of our own accounts only', async () => {
    const { spawn } = await launch(PULL);
    const { prompt } = spawn.mock.calls[0][0];
    expect(prompt).toContain('REST-TITLE');
    expect(prompt).toContain('REST-BODY');
    expect(prompt).toContain('OUR-ASK');
    expect(prompt).not.toContain('STRANGER-ASK');
    expect(prompt).not.toContain('VIEW-');
  });

  it('takes the finding from the complete read, our own accounts only', async () => {
    const { spawn } = await launch(PULL, completeRead([
      ...COMMENTS,
      comment(APP, '🔁 review — changes requested\nNEWER-ASK', 3),
      comment(STRANGER, '🔁 review — changes requested\nNEWEST-STRANGER-ASK', 4),
    ]));
    const { prompt } = spawn.mock.calls[0][0];
    expect(prompt).toContain('NEWER-ASK');
    expect(prompt).not.toContain('STRANGER-ASK');
    expect(prompt).not.toContain('OUR-ASK');
  });

  it('starts nothing when the complete read fails', async () => {
    const { out, spawn } = await launch(PULL, async () => { throw new Error('incomplete read'); });
    expect(out.code).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each([
    ['the request', completeRead(COMMENTS), { apiFails: true }],
    ['the comments', async () => { throw new Error('HTTP 503'); }, {}],
  ])('keeps a failed read of %s out of the repair budget', async (_label, readComments, opts) => {
    const { out, spawn, appendLoopRow } = await launch(PULL, readComments, opts);
    expect(out.code).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
    expect(appendLoopRow).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed', infra: true,
      reason: 'fix-run: could not read the request for PR #7' }));
  });

  it('loads the comment thread once before the session starts', async () => {
    const readComments = vi.fn(completeRead(COMMENTS));
    const { calls, spawn } = await launch(PULL, readComments);
    const startedAt = spawn.mock.invocationCallOrder[0];
    expect(readComments.mock.invocationCallOrder.filter((n) => n < startedAt)).toHaveLength(1);
    expect(calls.filter((c) => c.includes('/issues/7/comments'))).toEqual([]);
  });

  it.each([
    ['another account',{ user: STRANGER }],
    ['an ordinary account with the App name', { user: { login: 'web-everything', type: 'User', id: 5 } }],
    ['a fork', { head: { repo: { full_name: 'stranger-x/web-everything' } } }],
  ])('starts nothing for a request from %s', async (_label, over) => {
    const { out, spawn, calls, recordOutcome } = await launch({ ...PULL, ...over });
    expect(out.code).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
    expect(calls.some((c) => c.includes('acquire'))).toBe(false);
    expect(recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ reason: expect.stringMatching(/^not-ours:/) }));
  });

  it('keeps counting a refusal because the request is not ours', async () => {
    const { appendLoopRow } = await launch({ ...PULL, user: STRANGER });
    expect(appendLoopRow).toHaveBeenCalledWith(expect.objectContaining({ infra: false }));
  });
});
