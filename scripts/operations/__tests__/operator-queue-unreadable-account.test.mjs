// @vitest-environment node
/** operator-queue main: a PR whose comment accounts cannot be read is named in the errors; the other PRs go on. */
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { AUTOMATION_LOGINS } from '../../lib/marker-authorship.mjs';
import { NOTE_COMMENT_MARKER } from '../../conveyor/reconcile-note-comment.mjs';

vi.mock('node:child_process', async (original) => {
  const actual = await original();
  const execFileSync = vi.fn(() => '[]');
  return { ...actual, execFileSync, default: { ...actual.default, execFileSync } };
});
vi.mock('../../lib/gh-throttle.mjs', async (original) => ({ ...await original(), execFileSyncThrottled: (...args) => execFileSync(...args) }));
const { main } = await import('../operator-queue.mjs');

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); process.exitCode = 0; });

const login = AUTOMATION_LOGINS[0];
const pr = (number) => ({ number, title: `pr ${number}`, headRefOid: 'a'.repeat(40), mergeable: 'MERGEABLE', isDraft: false,
  statusCheckRollup: [], labels: [], comments: [{ id: `IC_queue_${number}`, createdAt: '2026-10-15T01:00:00Z', author: { login },
    body: `${NOTE_COMMENT_MARKER}\n\nneeds your decision: round-cap-exhausted\n\nPR #${number}: note\n\n<!-- conveyor-note-key: round-cap-exhausted:${number} -->` }] });

it('does not count a note from a foreign account under our listed login', () => {
  execFileSync.mockImplementation((_file, args) => {
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify([pr(31)]);
    if (args.includes('ids[]=IC_queue_31')) return JSON.stringify({ data: { nodes: [
      { id: 'IC_queue_31', author: { __typename: 'Bot', databaseId: 1 } },
    ] } });
    throw new Error('unexpected read');
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  main(['--repo=o/n', '--json'], { sleep: () => {} });
  const report = JSON.parse(log.mock.calls[0][0]);
  expect(report.errors).toEqual([]);
  expect(report.needsPerson).toEqual([]);
});

it('handles the readable PR and leaves the unreadable one out, with an error line', () => {
  execFileSync.mockImplementation((_file, args) => {
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify([pr(1), pr(2)]);
    if (args.includes('ids[]=IC_queue_2') && !args.includes('ids[]=IC_queue_1')) {
      return JSON.stringify({ data: { repository: { nameWithOwner: 'o/n' }, nodes: [{ id: 'IC_queue_2', author: gqlAccount(login) }] } });
    }
    throw new Error('HTTP 502');
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  main(['--repo=o/n', '--json'], { sleep: () => {} });
  const report = JSON.parse(log.mock.calls[0][0]);
  expect(report.needsPerson.map((row) => row.number)).toEqual([2]);
  expect(report.errors.some((line) => line.startsWith('o/n#1:'))).toBe(true);
  expect(report.errors.some((line) => line.startsWith('o/n#2:'))).toBe(false);
});
