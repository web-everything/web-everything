/**
 * Clear-human proof (drain): the existing comment rule AND the ceremony's ledger rows must accept the
 * cleared head. A carry additionally binds the cited comment's reviewed-diff to its clear-human row.
 * Unreadable evidence defers the pass and writes nothing. No comment-history backfill or proof cache.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { clearHumanProofHeads, probeOrigin, resolveLedgerBoardDetail, validateLedgerEvent, verdictLedgerPath } from './verdict-ledger.mjs';
import { readLedgerFromGit } from './verdict-ledger-io.mjs';
import { drainLedgerReadStore } from './drain-ledger-facts.mjs';
import { canonicalizeSlug } from './constellation-repos.mjs';

// Literal command sites let the push gate pin each read independently of the allowed site count.
function git(args, { cwd, env, encoding = 'utf8', stdio = ['ignore', 'pipe', 'pipe'], maxBuffer = 1024 * 1024 } = {}) {
  if (args.length === 3 && args[0] === 'remote' && args[1] === 'get-url' && args[2] === 'origin') {
    return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 2 && args[0] === 'rev-parse' && args[1] === '--git-common-dir') {
    return execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 4 && args[0] === 'fetch' && args[1] === '--quiet' && args[2] === 'origin') {
    return execFileSync('git', ['fetch', '--quiet', 'origin', args[3]], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 5 && args[0] === 'ls-tree' && args[1] === '--name-only' && args[3] === '--') {
    return execFileSync('git', ['ls-tree', '--name-only', args[2], '--', args[4]], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 4 && args[0] === 'rev-parse' && args[1] === '--verify' && args[2] === '--quiet') {
    return execFileSync('git', ['rev-parse', '--verify', '--quiet', args[3]], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 3 && args[0] === 'cat-file' && args[1] === '-s') {
    return execFileSync('git', ['cat-file', '-s', args[2]], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  if (args.length === 3 && args[0] === 'cat-file' && args[1] === 'blob') {
    return execFileSync('git', ['cat-file', 'blob', args[2]], { cwd, env, encoding, stdio, maxBuffer, timeout: 60_000 });
  }
  throw Error('unsupported clearance ledger Git read; inspect the reader and retry');
}
const reasonOf = error => String(error?.message ?? error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 500);

function strictEvents(text) {
  if (typeof text !== 'string') throw Error('ledger text unreadable');
  return text.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
    let raw;
    try { raw = JSON.parse(line); } catch { throw Error(`malformed ledger row ${index + 1}`); }
    const checked = validateLedgerEvent(raw);
    if (!checked.valid) throw Error(`invalid ledger row ${index + 1}: ${checked.errors.join('; ')}`);
    return checked.record;
  });
}

/** Synchronous, strict, fresh reader. The one resolved board chooses both the store and the transport. */
export function readClearanceLedgerEvents(repo, { env = process.env, exec = git,
  resolveBoard = resolveLedgerBoardDetail, readStore = drainLedgerReadStore,
  probeOrigin: probe = probeOrigin, readGit = readLedgerFromGit, homePath = verdictLedgerPath,
  readFile = readFileSync, settings, log,
} = {}) {
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('invalid ledger repo');
  repo = canonicalizeSlug(repo);
  const detail = resolveBoard(repo, {}, env);
  const store = readStore(repo, env, { resolveBoard: () => detail });
  if (store === 'home') {
    let text;
    try { text = readFile(homePath(repo), 'utf8'); }
    catch (error) { if (error?.code === 'ENOENT') return []; throw error; }
    return strictEvents(text);
  }
  if (store !== 'git') throw Error(`unsupported clearance ledger store ${store}`);
  const board = detail?.board;
  if (!board) throw Error(`no ledger board for ${repo}`);
  const origin = probe(board, (_file, args, options) => exec(args, options))?.slug;
  if (typeof origin !== 'string' || origin.toLowerCase() !== repo.toLowerCase()) {
    throw Error(`ledger board origin is ${origin || 'unreadable'}, expected ${repo}`);
  }
  // The underlying reader sizes its buffer, but a truncated successful child output is also unreadable.
  const sizes = new Map();
  const checkedExec = (args, options) => {
    const out = exec(args, options);
    if (args[0] === 'cat-file' && args[1] === '-s') sizes.set(args[2], Number(String(out).trim()));
    if (args[0] === 'cat-file' && args[1] === 'blob'
      && (!Number.isSafeInteger(sizes.get(args[2])) || Buffer.byteLength(out) !== sizes.get(args[2]))) {
      throw Error('ledger blob size mismatch; restore the complete ledger and retry');
    }
    return out;
  };
  const result = readGit({ board, repo, env, fresh: true, exec: checkedExec, settings, log });
  if (result?.status !== 'ok') throw Error(`${result?.reason || 'ledger unreadable'}: ${result?.error || 'restore ledger access and retry'}`);
  if (typeof result.text !== 'string' || !result.text.trim()) throw Error('missing or empty ledger file; restore ledger and retry');
  return strictEvents(result.text);
}

/** Never throws. Only clearHumanProofHeads decides whether the two ceremony rows prove this full head. */
export function proveClearanceHead(options) {
  let verdict = null, approval = null;
  const answer = (status, reason) => ({ status, reason, verdict, approval });
  try {
    const { repo, pr, headSha, readEvents, sourceDiff } = options ?? {};
    if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/i.test(headSha)) return answer('unproven', 'cleared head must be 40 hex characters');
    const head = headSha.toLowerCase();
    if (typeof readEvents !== 'function') return answer('unreadable', 'missing ledger reader');
    const events = readEvents(repo);
    const heads = clearHumanProofHeads(events, { repo, pr: Number(pr) });
    if (!(heads instanceof Set)) return answer('unreadable', 'ledger proof reader returned no Set');
    const matching = events.map(raw => {
      const checked = validateLedgerEvent(raw);
      if (!checked.valid) throw Error('invalid ledger event');
      return checked.record;
    }).filter(row => row.repo === repo && row.pr === Number(pr) && row.source === 'review-set-label');
    const verdicts = matching.filter(row => row.type === 'verdict' && row.verdict === 'clear-human' && row.coverage.headSha === head);
    verdict = verdicts.at(-1) ?? null;
    approval = matching.filter(row => row.type === 'approval' && row.approval === 'clear-human' && row.headSha === head).at(-1) ?? null;
    if (!heads.has(head)) return answer('unproven', `no clear-human ledger rows for ${head.slice(0, 9)}`);
    if (Object.hasOwn(options, 'sourceDiff')) {
      verdict = verdicts.filter(row => row.coverage.reviewedDiff === sourceDiff).at(-1) ?? null;
      if (!verdict) return answer('unproven', `cited clearance diff has no clear-human ledger row for ${head.slice(0, 9)}`);
    }
    return answer('proven', `clear-human ledger rows for ${head.slice(0, 9)}`);
  } catch (error) { return answer('unreadable', reasonOf(error)); }
}
