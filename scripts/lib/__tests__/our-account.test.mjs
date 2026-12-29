/**
 * Our own accounts are recognised in one place, by the account GitHub names (number and type).
 * The numbers other than our own accounts' are made up.
 */
import { describe, it, expect, vi } from 'vitest';
import { accountFacts, ourAccount } from '../our-account.mjs';
import { OUR_ACCOUNTS } from '../github-app-identity.mjs';
import { isAutomationAuthored, isJudgeAuthored, isOperatorAuthored, isTrustedMarkerAuthor } from '../marker-authorship.mjs';
import { defaultListPrComments } from '../../conveyor/pr-comments-list.mjs';
import { isSelfAuthored } from '../../conveyor/stand-down.mjs';
import { buildOperatorAnswer, parseOperatorAnswer } from '../../conveyor/stand-down-answer-core.mjs';
import { repeatedFindingPlan } from '../../conveyor/repeated-finding-reset.mjs';
import { buildOperatorRulingComment, parseOperatorRulingComment } from '../jury-core.mjs';

const BOT_NUMBER = 332649731;
const OPERATOR_ID = 760299;
const rest = (login, type, id) => ({ user: { login, type, id } });
const graph = (login, __typename, databaseId) => ({ author: { login, __typename, databaseId } });

describe('our own account', () => {
  it.each([
    ['REST', rest('web-everything[bot]', 'Bot', BOT_NUMBER)],
    ['GraphQL', graph('web-everything', 'Bot', BOT_NUMBER)],
    ['mapped to author', { author: { login: 'web-everything[bot]', type: 'Bot', id: BOT_NUMBER } }],
    ['both keys, facts on user only', { author: { login: 'web-everything[bot]' }, user: { type: 'Bot', id: BOT_NUMBER } }],
  ])('our App counts in the %s shape', (_label, comment) => {
    expect(isAutomationAuthored(comment)).toBe(true);
    expect(isJudgeAuthored(comment)).toBe(true);
    expect(isTrustedMarkerAuthor(comment)).toBe(true);
    expect(isOperatorAuthored(comment)).toBe(false);
  });

  it.each([
    ['REST', rest('chalbert', 'User', OPERATOR_ID)],
    ['GraphQL', graph('chalbert', 'User', OPERATOR_ID)],
  ])('the operator counts in the %s shape', (_label, comment) => {
    expect(isOperatorAuthored(comment)).toBe(true);
    expect(isAutomationAuthored(comment)).toBe(false);
  });

  it.each([
    ['an ordinary account with the App name, REST', rest('web-everything', 'User', 5)],
    ['an ordinary account with the App name, GraphQL', graph('web-everything', 'User', 5)],
    ['another Bot with the App name', graph('web-everything', 'Bot', 5)],
    ['an ordinary account with the operator name', rest('chalbert', 'User', 5)],
    ['our number with the other type', rest('web-everything[bot]', 'User', BOT_NUMBER)],
    ['the operator number as a Bot', rest('chalbert', 'Bot', OPERATOR_ID)],
    ['the App name typed User, no number', rest('web-everything', 'User', undefined)],
    ['the operator name typed Bot, no number', rest('chalbert', 'Bot', undefined)],
    ['a number and no type', rest('web-everything[bot]', undefined, BOT_NUMBER)],
    ['a type that is null', rest('web-everything[bot]', null, null)],
    ['a number given as text', graph('web-everything', 'Bot', String(BOT_NUMBER))],
  ])('refuses %s', (_label, comment) => {
    expect(isTrustedMarkerAuthor(comment)).toBe(false);
    expect(isJudgeAuthored(comment)).toBe(false);
  });

  it('says once in the log that a login added by setting has no number on record', async () => {
    vi.resetModules();
    vi.stubEnv('WE_DELIVERY_BOT_LOGINS', 'web-everything[bot],fixture-helper[bot]');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fresh = await import('../marker-authorship.mjs');
      const counted = [
        rest('web-everything[bot]', 'Bot', 5),
        rest('unlisted-x[bot]', 'Bot', 6),
        graph('fixture-helper', 'Bot', 7),
        rest('fixture-helper[bot]', 'Bot', 7),
        rest('fixture-helper[bot]', 'Bot', 7),
      ].map(fresh.isTrustedMarkerAuthor);
      expect(counted).toEqual([false, false, false, false, false]);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).toContain('"fixture-helper"');
      expect(log.mock.calls[0][0]).toContain('scripts/lib/github-app-identity.mjs');
    } finally {
      log.mockRestore();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('a login taken off the list no longer counts, though the number is ours', async () => {
    vi.resetModules();
    vi.stubEnv('WE_AUTOMATION_LOGINS', 'web-everything[bot]');
    try {
      const fresh = await import('../marker-authorship.mjs');
      expect(fresh.isTrustedMarkerAuthor(rest('web-everything[bot]', 'Bot', BOT_NUMBER))).toBe(true);
      expect(fresh.isTrustedMarkerAuthor(rest('plateau-worker[bot]', 'Bot', 340758171))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('knows each account once', () => {
    expect(new Set(OUR_ACCOUNTS.map((a) => a.id)).size).toBe(OUR_ACCOUNTS.length);
    expect(ourAccount({ type: 'Bot', id: BOT_NUMBER })?.login).toBe('web-everything');
    expect(ourAccount(null)).toBeNull();
  });

  it('a GraphQL node id is not an account number', () => {
    expect(accountFacts({ author: { login: 'x', id: 'MDQ6VXNlcjE=' } })).toBeNull();
  });

  it('the complete comment reader keeps the number and type', () => {
    const line = (id, type) => ['body', 't', 'web-everything', 'IC_1', 'u', type, id].join('\t');
    const exec = () => `${line(String(BOT_NUMBER), 'Bot')}\n${line('5', 'User')}`;
    const rows = defaultListPrComments({ number: 7, repo: 'o/r', exec });
    expect(rows.map(isTrustedMarkerAuthor)).toEqual([true, false]);
  });
});

describe('the readers that act on who wrote a comment ask the same question', () => {
  const app = (number, body) => ({ ...graph('web-everything', 'Bot', number), body });
  const operator = (number, body) => ({ ...graph('chalbert', 'User', number), body });

  it('stand-down: our own App counts, another number under its name does not', () => {
    expect(isSelfAuthored(app(BOT_NUMBER, ''))).toBe(true);
    expect(isSelfAuthored(app(5, ''))).toBe(false);
  });

  it('operator answer', () => {
    const body = buildOperatorAnswer({ standDownId: 'IC_1', reason: 'go on', actor: 'chalbert', channel: 'test' });
    expect(parseOperatorAnswer(operator(OPERATOR_ID, body))).toMatchObject({ standDownId: 'IC_1' });
    expect(parseOperatorAnswer(app(BOT_NUMBER, body))).toMatchObject({ standDownId: 'IC_1' });
    expect(parseOperatorAnswer(operator(5, body))).toBeNull();
    expect(parseOperatorAnswer(app(5, body))).toBeNull();
    expect(parseOperatorAnswer({ author: { login: 'chalbert' }, body })).toMatchObject({ standDownId: 'IC_1' });
  });

  it('operator ruling', () => {
    const body = buildOperatorRulingComment({ version: 1, repo: 'web-everything/web-everything', pr: 7, head: 'a'.repeat(40),
      actor: 'chalbert', channel: 'test', reason: 'checked', at: '2026-11-01T20:00:00Z', clearerId: 'x',
      rulings: [{ runId: 'review-pr-A', key: 'k', result: 'block' }] });
    expect(parseOperatorRulingComment(operator(OPERATOR_ID, body))?.record).toBeDefined();
    expect(parseOperatorRulingComment(operator(5, body))).toMatchObject({ malformed: true });
    expect(parseOperatorRulingComment({ author: { login: 'chalbert' }, body })?.record).toBeDefined();
  });

  it('repeated finding', () => {
    const thread = (number) => {
      const finding = app(number, '🔁 review — changes requested\n### Findings (1)\n**correctness/bug** (1)\n- `a.mjs:10` — same bug');
      return [finding, app(number, '🔓 conveyor fix-end'), finding];
    };
    expect(repeatedFindingPlan(thread(BOT_NUMBER)).action).toBe('stand-down');
    expect(repeatedFindingPlan(thread(5)).action).toBe('patch');
  });
});
