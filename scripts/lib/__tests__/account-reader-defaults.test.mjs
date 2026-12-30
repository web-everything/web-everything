// @vitest-environment node
/** Default IO readers must pass resolved account identities to their marker consumers. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSyncThrottled } from '../gh-throttle.mjs';
import { readExtensionThread } from '../../operations/extend-rounds-io.mjs';
import { createRedTeamIo } from '../../operations/review-extra-seats.mjs';
import { publishHealAttempt } from '../../operations/probation-heal-run.mjs';
import { recordOwedWrite, flushOwedWrites } from '../../conveyor/ci-heal-owed.mjs';
import { buildCiHealComment } from '../../conveyor/ci-heal-mark.mjs';
import { isTrustedMarkerAuthor } from '../marker-authorship.mjs';

vi.mock('../gh-throttle.mjs', async original => ({ ...await original(), execFileSyncThrottled: vi.fn() }));
afterEach(() => vi.clearAllMocks());

const head = 'a'.repeat(40);
function reader(id, body, databaseId = 1) {
  return (_file, args) => JSON.stringify(args[0] === 'api'
    ? { data: { nodes: [{ id, author: { __typename: 'Bot', databaseId } }] } }
    : { state: 'OPEN', comments: [{ id, author: { login: 'web-everything' }, body }] });
}

describe('default account readers', () => {
  it('extend-rounds does not return a trusted marker for a foreign account under our login', () => {
    execFileSyncThrottled.mockImplementation(reader('IC_extension_foreign', 'recorded marker'));
    const comments = readExtensionThread('o/r', 1).comments;
    expect(comments).toHaveLength(1);
    expect(comments.filter(isTrustedMarkerAuthor)).toEqual([]);
  });

  it('review-extra-seats does not return a trusted marker for a foreign account under our login', () => {
    const dir = mkdtempSync(join(tmpdir(), 'extra-seat-account-'));
    try {
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const id = 'IC_extra_seats_foreign';
process.stdout.write(JSON.stringify(process.argv[2] === 'api'
  ? { data: { nodes: [{ id, author: { __typename: 'Bot', databaseId: 1 } }] } }
  : { comments: [{ id, author: { login: 'web-everything' }, body: 'recorded marker' }] }));
`, { mode: 0o755 });
      const comments = createRedTeamIo({ env: { PATH: dir }, root: '.' }).listComments({ repo: 'o/r', pr: 1 });
      expect(comments).toHaveLength(1);
      expect(comments.filter(isTrustedMarkerAuthor)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('probation-heal-run does not confirm publication from a foreign account under our login', () => {
    const row = { repo: 'we', pr: 1, headSha: head, attemptId: 'account-reader-test', terminal: { pushed: true } };
    const body = buildCiHealComment({ attemptId: row.attemptId, headSha: head });
    execFileSyncThrottled.mockImplementation(reader('IC_heal_foreign', body));
    const post = vi.fn(), clear = vi.fn();
    expect(() => publishHealAttempt(row, { post, clear, owe: vi.fn() })).toThrow('durable publication not confirmed');
    expect(post).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
  });

  it.each([332649731, 1])('ci-heal-owed counts an existing marker only for our resolved account (%s)', databaseId => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-account-'));
    try {
      const body = buildCiHealComment({ headSha: head });
      recordOwedWrite({ repo: 'we', slug: 'web-everything/web-everything', pr: 1, kind: 'ci-heal', headSha: head, body }, { dir });
      const read = reader(`IC_owed_${databaseId}`, body, databaseId);
      const posted = [];
      const result = flushOwedWrites({ repo: 'we', dir, exec: (file, args) => {
        if (args[1] === 'comment') { posted.push(args); return ''; }
        return read(file, args);
      } });
      expect(result.cleared).toHaveLength(databaseId === 332649731 ? 1 : 0);
      expect(posted).toHaveLength(databaseId === 332649731 ? 0 : 1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
