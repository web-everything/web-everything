#!/usr/bin/env node
/**
 * Would this backlog card stop the merge queue? Asked when a card is made (`backlog.mjs scaffold` / `settle`, the
 * `scaffold` and `file-item` operations, the prevention-card job) and on a pull request (ci.yml), so the answer
 * comes before the queue. Two queue tests read every card's text, and this asks them with their own functions:
 *   - scripts/readiness/__tests__/forge-flagged-name-rule.test.mjs: a file with a credential-like NAME whose text
 *     has a credential's form;
 *   - scripts/lib/__tests__/decision-docket-real-cards.test.mjs: a prepared decision card that reaches the
 *     decision page as raw markdown.
 * No answer ever quotes the card's text.
 *
 * Usage (a pull request's merge commit): node scripts/lib/card-queue-check.mjs
 */
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bytePath, classifyManifestPath, credentialContentFinding } from '../readiness/forge-exec-manifest.mjs';
import { buildDecisionRecord } from './decision-docket-data.mjs';
import { renderDocketHtml } from './decision-docket-render.mjs';
import { findRawMarkers } from './docket-raw-markers.mjs';

// Several times the largest card there is.
export const MAX_CARD_BYTES = 1024 * 1024;
const TEMPLATE_PATH =join(dirname(fileURLToPath(import.meta.url)), '../../skills-src/decision-docket/template.html');

const RULE_WORDS = {
  'pem-header': 'the first line of a key block',
  'private-key': 'the words that mark a private key',
  'github-token': 'a GitHub token',
  'aws-access-key': 'an AWS access key',
  'sk-token': 'an API key',
  'slack-token': 'a Slack token',
  'google-api-key': 'a Google API key',
  'npm-token': 'an npm token',
  'unsupported-text-encoding': 'bytes that are not plain UTF-8 text',
};

/**
 * The first line at which the bytes so far are refused by the rule that refuses the whole text. Other rules may be
 * met earlier; their lines are not this one.
 */
function findingLine(path, bytes, rule) {
  const ends = [];
  for (let end = bytes.indexOf(10); end !== -1; end = bytes.indexOf(10, end + 1)) ends.push(end);
  ends.push(bytes.length);
  let before = -1, at = ends.length - 1;
  while (at - before > 1) {
    const middle = Math.floor((before + at) / 2);
    if (credentialContentFinding(path, bytes.subarray(0, ends[middle])) === rule) at = middle;
    else before = middle;
  }
  return at + 1;
}

/**
 * A file name as it may be printed: whole, or not at all. It is not shown when its bytes cannot be read as UTF-8
 * text, or when the checks of a card's text object to it; a fixed text with its number in the list stands there.
 *
 * @param {string|Buffer} path
 * @param {number} [number] - the file's place in the list that is being read, counted from 1
 */
export function shownPath(path, number) {
  const unshown = number === undefined ? '[name not shown]' : `[name of file ${number} not shown]`;
  try {
    const bytes = Buffer.from(path);
    const name = bytes.toString('utf8');
    // A string that already holds the replacement character was not read whole either.
    if (!isUtf8(bytes) || name.includes('\uFFFD')) return unshown;
    // The name is asked as a card's text is. The path given here only tells the check what kind of file that is.
    return credentialContentFinding(Buffer.from('name.md'), bytes) ? unshown : name;
  } catch {
    return unshown;
  }
}

/** The frontmatter of a decision card that the decision page lists, or null. */
export function liveDecisionCard(file, text) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  if (!/^kind:\s*decision\b/m.test(fm) || !/^preparedDate:\s*\S/m.test(fm)) return null;
  if (/^status:\s*(resolved|folded)\b/m.test(fm)) return null;
  const title = /^title:\s*"?(.*?)"?\s*$/m.exec(fm)?.[1] ?? file;
  return { num: file.split('-')[0], title, text };
}

/** One decision card as a decision page of its own. */
export function renderDocketCard({ num, title, text }, now) {
  const template = readFileSync(TEMPLATE_PATH, 'utf8');
  const record = buildDecisionRecord(
    { num, title, prepared: true, preparedDate: '2026-09-01', leverageScore: 1, directUnblocks: 1, unblocksToReady: 1 },
    text,
    now,
  );
  return renderDocketHtml({ generatedFromRef: 'test', items: [record] }, template, { now });
}

/**
 * @param {{path: string, text: string|Buffer}} card - repository-relative path and full text; the bytes of a file
 *   as they are, so that bytes which are no text are refused here too
 * @returns {null|{rule: string, line: (number|null), reason: string}} null when the card would not stop the queue
 */
export function cardQueueFinding({ path, text: content }) {
  if (Buffer.byteLength(content) > MAX_CARD_BYTES) {
    return { rule: 'too-large', line: null, reason: `would stop the merge queue: it is over ${MAX_CARD_BYTES} bytes, so it is not read.` };
  }
  const bytes = Buffer.from(path);
  const text = String(content);
  if (classifyManifestPath(bytes).credentialSource) {
    const rule = credentialContentFinding(bytes, Buffer.from(content));
    if (rule) {
      const line = findingLine(bytes, Buffer.from(content), rule);
      // Only words from the list above: the name of another rule can hold words of the card.
      const what = RULE_WORDS[rule] ?? 'a value a credential rule refuses';
      return { rule, line, reason: `would stop the merge queue: the file name reads as a credential's, and line ${line} `
        + `holds what looks like ${what} (not shown here). Say it in words, or put a sample together from pieces.` };
    }
  }
  const name = basename(path);
  // A hash-named card is numbered when it lands, and the queue test reads numbered cards.
  const card = /^backlog\/(?:\d+|x[a-z0-9]{6})-[^/]*\.md$/.test(path) ? liveDecisionCard(name, text) : null;
  if (card) {
    let markers;
    try { markers = findRawMarkers(renderDocketCard(card, new Date())); } catch { markers = null; }
    if (!markers || markers.length) {
      const what = markers ? `raw markdown (${markers.map((m) => m.split(': …')[0]).join(', ')})` : 'an error';
      return { rule: 'decision-page', line: null, reason: `would stop the merge queue: the decision page shows ${what} for this card.` };
    }
  }
  return null;
}

/** The cards a pull request adds or changes, as the bytes of their names. HEAD is its merge commit, HEAD^1 the base. */
function changedPaths(root) {
  const listed = execFileSync('git',
    ['diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', 'HEAD^1', 'HEAD', '--', 'backlog/'],
    { cwd: root, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 });
  const paths = [];
  for (let start = 0, end = listed.indexOf(0); end !== -1; start = end + 1, end = listed.indexOf(0, start)) {
    paths.push(listed.subarray(start, end));
  }
  return paths;
}

/** What is wrong with one changed card, or null. A card that cannot be read or asked is refused. */
function changedCardFinding(root, path) {
  if (!isUtf8(path)) return { reason: 'has a name that is not plain UTF-8 text, so it is not read.' };
  try {
    // A link is not followed and a very large file is not read: neither is a card.
    const file = bytePath(root, path);
    const stat = lstatSync(file);
    return stat.isFile() && stat.size <= MAX_CARD_BYTES
      ? cardQueueFinding({ path: path.toString('utf8'), text: readFileSync(file) })
      : { reason: `is not a plain file of at most ${MAX_CARD_BYTES} bytes, so it is not read.` };
  } catch {
    // The error is not repeated: its message holds the name.
    return { reason: 'could not be read, so it is not checked.' };
  }
}

/** The check over those cards. */
export function main({ root = process.cwd(), write = (line) => process.stderr.write(`${line}\n`) } = {}) {
  const paths = changedPaths(root).filter((path) => path.toString('latin1').endsWith('.md'));
  let refused = 0;
  for (const [index, path] of paths.entries()) {
    const finding = changedCardFinding(root, path);
    if (!finding) continue;
    refused += 1;
    // `%` starts an escape in an annotation; line breaks are already escaped by the quoting.
    write(`::error::${JSON.stringify(shownPath(path, index + 1)).replaceAll('%', '%25')} ${finding.reason}`);
  }
  write(`card-queue-check: ${paths.length} card(s) asked, ${refused} would stop the merge queue`);
  return refused ? 1 : 0;
}

/** Started as the program itself? Other programs import this file, some with a first argument that is no path. */
function startedHere(entry = process.argv[1]) {
  try { return Boolean(entry) && import.meta.url === pathToFileURL(realpathSync(entry)).href; } catch { return false; }
}
if (startedHere()) process.exitCode = main();
