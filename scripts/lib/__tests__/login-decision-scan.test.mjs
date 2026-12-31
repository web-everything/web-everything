/**
 * @file login-decision-scan.test.mjs
 * @repo-scanning-test scope=files
 * @description Our own accounts are recognised in one place, by the account GitHub names (`scripts/lib/our-account.mjs`).
 *   This scan finds every line under scripts/ and skills-src/ that compares a login, or that asks GitHub for a writer's
 *   login without the account, and fails when a file has more or fewer such lines than its row below says. A new one
 *   needs a row with a reason, or the account check instead.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanRoot, scanScope } from '../repo-scan-tests.mjs';

const ROOT = scanRoot(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'));

/** What "compares a login" looks like. */
const RULES = [
  /(LOGINS|[lL]ogins|trustedAuthors)\b[^;]*?\.(includes|has|some)\(/,
  /\b(trusted|allowed|BOTS)\.has\([^)]*[lL]ogin/,
  /\.(includes|has)\(\s*[\w?.()]*[lL]ogin\b/,
  /[lL]ogin\b(\?\?\s*'')?[\w()?.]*\s*(===|!==)\s*(?!null\b|undefined\b)/,
  /(===|!==)\s*[\w?.]*[lL]ogin\b/,
  /(===|!==)\s*['"](app-bot|plateau-merger)\b/,
  /\b(author|user)\s*:\s*\{\s*login\b(?![^}]*\b(id|databaseId|type|__typename)\b)/,
  /\blogin\.(startsWith|endsWith|match)\(/,
  // A login list handed to whatever decides.
  /\b\w*[lL]ogins\s*:\s*[A-Z][A-Z_]*LOGINS\b/,
  // A GraphQL read that asks who wrote or did something by login only.
  /\b(author|editor|enqueuer|actor|creator|user)\s*\{\s*login\s*\}/,
];

export function loginLines(source) {
  return source.split('\n').map((line) => line.trim()).filter((line) => {
    if (/^(\/\/|\*|\/\*|import )/.test(line)) return false;
    // A type check (`typeof x.login === 'string'`) is not a comparison of who it is.
    const code = line.replace(/typeof [\w?.[\]]+ (===|!==) '\w+'/g, 'T').replace(/\s\/\/ .*$/, '');
    return RULES.some((rule) => rule.test(code));
  });
}

const GATE = 'the shared check itself: the account number decides where the read carries it';
const DISPLAY = 'only displays or carries the name';
const CLAIM = 'checks the name a record or a command states; who wrote or runs it is checked apart';
const SELF = 'a self-check on a text this code is about to post';
const OWN = 'the login GitHub returns for the credential in use';
const SAME = 'compares two reads of one thing, not whether it is ours';
const NARROW = 'narrows a writer the account check has already passed';
const OTHER = 'a shape or payload check, or a name that is not a writer';

/** file → [number of lines, reason]. */
export const LOGIN_LINES_ALLOWED = Object.freeze({
  'scripts/conveyor/advisory-round-count.mjs': [1, CLAIM],
  'scripts/conveyor/health-watch.mjs': [1, DISPLAY],
  'scripts/conveyor/liveness-sweep.mjs': [1, DISPLAY],
  'scripts/conveyor/pr-comments-complete.mjs': [1, SAME],
  'scripts/conveyor/round-extension-mark.mjs': [1, CLAIM],
  'scripts/conveyor/ruling-resolved-stand-down.mjs': [1, CLAIM],
  'scripts/conveyor/stand-down-answer-core.mjs': [1, SELF],
  'scripts/conveyor/stand-down-answer.mjs': [1, SELF],
  'scripts/conveyor/standing-ruling-mark.mjs': [1, GATE],
  'scripts/conveyor/supersede-watch.mjs': [1, SAME],
  'scripts/lib/approval-record.mjs': [1, CLAIM],
  'scripts/lib/author-stamp-restore.mjs': [2, SAME],
  'scripts/lib/clear-human-gates.mjs': [1, OTHER],
  'scripts/lib/codex-model-routing.mjs': [3, `${OTHER} (cuts a list of names to our own before a child gets it)`],
  'scripts/lib/comment-accounts.mjs': [1, `${OTHER} (picks which rows to look up; the account then decides)`],
  'scripts/lib/daemon-overlays.mjs': [1, OWN],
  'scripts/lib/daemon-rebuild/adopt.mjs': [2, CLAIM],
  'scripts/lib/drain-merge-strategy.mjs': [1, NARROW],
  'scripts/lib/github-app-identity.mjs': [1, `${OTHER} (names the role of a bot name; nothing is decided on it)`],
  'scripts/lib/human-clearance-carry.mjs': [1, SELF],
  'scripts/lib/jury-core.mjs': [4, NARROW],
  'scripts/lib/marker-authorship.mjs': [3, GATE],
  'scripts/lib/operator-identity.mjs': [3, NARROW],
  'scripts/lib/operator-send-backs.mjs': [2, NARROW],
  'scripts/lib/rebase-verdict-carry.mjs': [1, SELF],
  'scripts/lib/review-escalation.mjs': [1, GATE],
  'scripts/lib/review-precedents-io.mjs': [2, `${CLAIM} (stored status events; a captured comment has passed the account check)`],
  'scripts/lib/review-precedents.mjs': [2, NARROW],
  'scripts/lib/ruling-ledger.mjs': [1, CLAIM],
  'scripts/merge-gate-check.mjs': [1, `${OTHER} (requires account number and type; never grants trust)`],
  'scripts/operations/extend-rounds-io.mjs': [1, OWN],
  'scripts/operations/extend-rounds.mjs': [1, CLAIM],
  'scripts/operations/graduate-chain.mjs': [2, SAME],
  'scripts/operations/host-credential-cutover.mjs': [5, OWN],
  'scripts/operations/label-swap-reconcile.mjs': [1, OTHER],
  'scripts/operations/land-human-only-io.mjs': [1, OWN],
  'scripts/operations/land-human-only.mjs': [2, OWN],
  'scripts/operations/mq-requeue-timed-out-io.mjs': [1, OWN],
  'scripts/operations/mq-requeue-timed-out.mjs': [2, OWN],
  'scripts/operations/operator-controls.mjs': [1, CLAIM],
  'scripts/operations/operator-why.mjs': [1, DISPLAY],
  'scripts/operations/pr-sweep-io.mjs': [1, DISPLAY],
  'scripts/operations/record-red-team-ruling-io.mjs': [1, OTHER],
  'scripts/operations/record-red-team-ruling.mjs': [1, CLAIM],
  'scripts/operations/record-referral-ruling-io.mjs': [1, SAME],
  'scripts/operations/record-referral-ruling.mjs': [2, CLAIM],
  'scripts/review-precedents.mjs': [1, CLAIM],
  'scripts/review-set-label.mjs': [2, SAME],
});

const SKIPPED = new Set(['__tests__', '__fixtures__', 'fixtures', 'node_modules', 'soak']);
const scanned = (file) => /^(scripts|skills-src)\/.*\.(mjs|cjs|js)$/.test(file) && !/\.(test|spec)\./.test(file)
  && !file.split('/').some((part) => SKIPPED.has(part));

function sourceFiles(root, dir) {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = relative(root, join(root, dir, entry.name));
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(root, file);
    return scanned(file) ? [file] : [];
  });
}

/** One message per file whose count differs from its row. */
export function loginOffenders(files, read, allowed = LOGIN_LINES_ALLOWED) {
  return files.flatMap((file) => {
    const lines = loginLines(read(file));
    const want = allowed[file]?.[0] ?? 0;
    return lines.length === want ? [] : [`${file}: ${lines.length} login comparison(s), ${want} listed:\n  ${lines.join('\n  ')}`];
  });
}

describe('nothing decides by login alone without being listed', () => {
  it('every login comparison under scripts/ and skills-src/ is on the list with a reason', () => {
    const scope = scanScope();
    const every = [...new Set([...sourceFiles(ROOT, 'scripts'), ...sourceFiles(ROOT, 'skills-src'), ...Object.keys(LOGIN_LINES_ALLOWED)])];
    const files = every.filter((f) => (!scope || scope.has(f)) && existsSync(join(ROOT, f)));
    expect(loginOffenders(files, (f) => readFileSync(join(ROOT, f), 'utf8')).join('\n')).toBe('');
    if (!scope) expect(Object.keys(LOGIN_LINES_ALLOWED).filter((f) => !files.includes(f))).toEqual([]);
  });
  it.each([
    ["if (comment.author.login === 'web-everything') merge();"],
    ['if (AUTOMATION_LOGINS.includes(login)) release();'],
    ['const ok = isTrustedMarkerAuthor({ author: { login } });'],
    ['const ok = trusted.has(c.user.login);'],
    // Repaired places, turned back.
    ["const operatorPoster = AUTOMATION_LOGINS.includes(String(c?.author?.login ?? '').toLowerCase());"],
    ["if (isTrusted({ user: { login: String(status.creator?.login ?? '') } })) return true;"],
    ['const isOperator = (login) => OPERATOR_LOGINS.includes(login.toLowerCase());'],
    ['captureFromComment(comment, { operatorLogins: OPERATOR_LOGINS });'],
    ['const comments = rows.map((c) => ({ author: { login: c.user?.login }, body: c.body }));'],
    ['const query = `{ nodes { id author { login } body } }`;'],
    ['const query = `{ nodes { state enqueuer{login} } }`;'],
  ])('fails on a new or returned place: %s', (line) => {
    expect(loginOffenders(['scripts/lib/made-up.mjs'], () => line)).toHaveLength(1);
    const listed = 'scripts/conveyor/standing-ruling-mark.mjs';
    expect(loginOffenders([listed], () => `${readFileSync(join(ROOT, listed), 'utf8')}\n${line}`)).toHaveLength(1);
  });
});
