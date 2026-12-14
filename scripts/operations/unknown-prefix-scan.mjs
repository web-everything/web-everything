#!/usr/bin/env node
/** Read-only backlog clearance using the production frontmatter parser and scope normalizer. */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import backlog from '../../src/_data/backlog.js';
import { isTerminalStatus } from '../lib/backlog-status.cjs';
import { deliveryLocusForScope } from '../lib/repo-profile.mjs';

/** Pure core: all corpus input is supplied, and every parse failure blocks clearance. */
export function scanUnknownPrefixes(records) {
  const parsedFiles = [], failures = [], flagged = [], terminal = [], ignored = [];
  for (const { file, text } of records) {
    const id = basename(file, '.md').split('-')[0];
    try {
      const { data } = matter(text, {});
      const scope = backlog.normalizeScope(data.scope, '');
      parsedFiles.push(file);
      if (!Array.isArray(data.scope)) { ignored.push({ file, id, reason: 'non-array-scope' }); continue; }
      const { unknown } = deliveryLocusForScope(scope);
      if (unknown?.length) (isTerminalStatus(data.status) ? terminal : flagged).push({ file, id, status: data.status, unknown });
    } catch (error) { failures.push({ file, id, reason: String(error.reason || error.message || error) }); }
  }
  parsedFiles.sort();
  return { cleared: !failures.length && !flagged.length && parsedFiles.length === records.length,
    files: records.length, parsed: parsedFiles.length, parsedFiles, failures, flagged, terminal, ignored };
}

/** IO boundary: unreadable inputs and invalid invocation refuse with an operator-visible reason. */
export function runUnknownPrefixScan(argv, {
  list = readdirSync, read = file => readFileSync(file, 'utf8'),
  write = line => process.stdout.write(line), writeErr = line => process.stderr.write(line),
} = {}) {
  if (argv.length !== 1 || !argv[0]) { writeErr('unknown-prefix-scan: invalid-input: expected <backlogDir>\n'); return 1; }
  try {
    const records = list(argv[0]).filter(file => /^[^/\\]+\.md$/.test(file)).sort()
      .map(file => { const path = join(argv[0], file); return { file: path, text: read(path) }; });
    const result = scanUnknownPrefixes(records);
    write(`${JSON.stringify(result, null, 2)}\n`);
    return result.cleared ? 0 : 1;
  } catch (error) { writeErr(`unknown-prefix-scan: input-unreadable: ${String(error.message || error)}\n`); return 1; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runUnknownPrefixScan(process.argv.slice(2));
}
