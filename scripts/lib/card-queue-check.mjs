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
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifyManifestPath, credentialContentFinding } from '../readiness/forge-exec-manifest.mjs';
import { buildDecisionRecord } from './decision-docket-data.mjs';
import { renderDocketHtml } from './decision-docket-render.mjs';
import { findRawMarkers } from './docket-raw-markers.mjs';

const TEMPLATE_PATH = join(dirname(fileURLToPath(import.meta.url)), '../../skills-src/decision-docket/template.html');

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

/** The first line at which the text so far is refused. Only asked once the whole text is. */
function findingLine(path, text) {
  const lines = text.split('\n');
  let clean = 0, refused = lines.length;
  while (refused - clean > 1) {
    const middle = Math.floor((clean + refused) / 2);
    if (credentialContentFinding(path, Buffer.from(lines.slice(0, middle).join('\n')))) refused = middle;
    else clean = middle;
  }
  return refused;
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
  const bytes = Buffer.from(path);
  const text = String(content);
  if (classifyManifestPath(bytes).credentialSource) {
    const rule = credentialContentFinding(bytes, Buffer.from(content));
    if (rule) {
      const line = findingLine(bytes, text);
      const what = RULE_WORDS[rule] ?? `a value the rule "${rule}" refuses`;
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

/** The cards a pull request adds or changes. HEAD is its merge commit, HEAD^1 the base. */
const changedPaths = (root) => execFileSync('git',
  ['diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', 'HEAD^1', 'HEAD', '--', 'backlog/'],
  { cwd: root, encoding: 'utf8', timeout: 20_000, maxBuffer: 16 * 1024 * 1024 });

/** The check over those cards. */
export function main({ root = process.cwd(), write = (line) => process.stderr.write(`${line}\n`) } = {}) {
  const paths = changedPaths(root).split('\0').filter((path) => path.endsWith('.md'));
  let refused = 0;
  for (const path of paths) {
    const finding = cardQueueFinding({ path, text: readFileSync(join(root, path)) });
    if (!finding) continue;
    refused += 1;
    write(`::error::${JSON.stringify(path)} ${finding.reason}`);
  }
  write(`card-queue-check: ${paths.length} card(s) asked, ${refused} would stop the merge queue`);
  return refused ? 1 : 0;
}

/** Started as the program itself? Other programs import this file, some with a first argument that is no path. */
function startedHere(entry = process.argv[1]) {
  try { return Boolean(entry) && import.meta.url === pathToFileURL(realpathSync(entry)).href; } catch { return false; }
}
if (startedHere()) process.exitCode = main();
