/**
 * Shared normalized-text representation for the never-public policy.
 * Hash CLI: node scripts/lib/never-public.mjs --hash <file>
 * Corpus preservation and the mandatory two-view standards guard are separate steps.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Decode strictly, remove one leading BOM, normalize line endings and line-end whitespace. */
export function normalizeNeverPublic(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  return text.replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+(?=\n|$)/g, '')
    .replace(/\n*$/, '\n');
}

function hashCli(args) {
  if (args.length !== 2 || args[0] !== '--hash' || !args[1]) {
    process.stderr.write('never-public: usage: node scripts/lib/never-public.mjs --hash <file>\n');
    return 1;
  }
  let bytes;
  try { bytes = readFileSync(args[1]); }
  catch (error) {
    process.stderr.write(`never-public: hash-read-failed (${error.code ?? 'unknown'}); verify the input file is readable\n`);
    return 1;
  }
  let normalized;
  try { normalized = normalizeNeverPublic(bytes); }
  catch {
    process.stderr.write('never-public: invalid-utf8; normalized-text hashes require valid UTF-8 input\n');
    return 1;
  }
  process.stdout.write(`${createHash('sha256').update(normalized, 'utf8').digest('hex')}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = hashCli(process.argv.slice(2));
}
