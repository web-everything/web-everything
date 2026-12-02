/** Advisory shard diagnostics: bounded retained memory, full-stream signatures. */
import { createReadStream } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const oom = ['ERR_WORKER_OUT_OF_MEMORY', 'Worker terminated due to reaching memory limit'];
const runnerLoss = ['lost communication with the server', 'runner has received a shutdown signal'];
export const OOM_SIGNATURES = new RegExp(oom.join('|'), 'i');
export const RUNNER_LOSS_SIGNATURES = new RegExp(runnerLoss.join('|'), 'i');
const MIN_OVERLAP = Math.max(...oom.concat(runnerLoss).map(s => s.length)) - 1;
const MAX_RETAINED_OPTION = 1024 * 1024;
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const empty = () => ({ cause: null, also: null, failLines: 0, errors: null, origin: null, truncatedLines: 0 });

/**
 * @param {AsyncIterable<string|Buffer>} chunks
 * @param {{maxLinePrefix?: number, overlap?: number, onRetainedBytes?: (bytes: number) => void}} [opts]
 * onRetainedBytes observes internal retained buffers after each input chunk.
 * Read failures discard all classification evidence; diagnostics never authorize a pass.
 */
export async function classifyShardLog(chunks, opts = {}) {
  try {
    const maxLinePrefix = Math.min(MAX_RETAINED_OPTION,
      Number.isInteger(opts.maxLinePrefix) && opts.maxLinePrefix >= 1024 ? opts.maxLinePrefix : 65536);
    const requestedOverlap = Number.isInteger(opts.overlap) && opts.overlap >= 0 ? opts.overlap : 256;
    const overlap = Math.min(MAX_RETAINED_OPTION, Math.max(MIN_OVERLAP, requestedOverlap));
    const result = empty(), prefix = Buffer.alloc(maxLinePrefix);
    let used = 0, truncated = false, tail = '', hasOOM = false, hasRunnerLoss = false, sawOrigin = false;
    const finishLine = () => {
      const line = prefix.subarray(0, used).toString('utf8').replace(CSI, '');
      if (/^\s*(FAIL|❯|×)\s/u.test(line)) result.failLines++;
      const errors = line.match(/^\s*Errors\s+(\d+)\s+errors\b/);
      if (errors) result.errors = Number(errors[1]);
      if (!sawOrigin) {
        const origin = line.match(/This error originated in\s+["'`]([^"'`]+)["'`]\s+test file\./);
        result.origin = origin?.[1] ?? null;
        sawOrigin = result.origin !== null;
      }
      if (truncated) result.truncatedLines++;
      used = 0; truncated = false;
    };
    for await (const chunk of chunks) {
      if (typeof chunk !== 'string' && !Buffer.isBuffer(chunk)) throw new TypeError('invalid log chunk');
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      // Subdivide even caller-supplied giant chunks; the CLI reader is fixed at 64 KiB.
      for (let offset = 0; offset < bytes.length; offset += 4096) {
        const part = bytes.subarray(offset, offset + 4096);
        const window = tail + part.toString('latin1');
        hasOOM ||= OOM_SIGNATURES.test(window);
        hasRunnerLoss ||= RUNNER_LOSS_SIGNATURES.test(window);
        tail = window.slice(-overlap);
        for (const byte of part) {
          if (byte === 10 || byte === 13) finishLine();
          else if (used < maxLinePrefix) prefix[used++] = byte;
          else truncated = true;
        }
      }
      opts.onRetainedBytes?.(prefix.length + Buffer.byteLength(tail, 'latin1'));
    }
    if (used || truncated) finishLine();
    result.cause = hasOOM ? 'worker OOM' : hasRunnerLoss ? 'runner lost' : null;
    result.also = hasOOM && hasRunnerLoss ? 'runner lost' : null;
    return result;
  } catch {
    return empty();
  }
}

const escapeData = value => String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = value => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
const sanitizeOrigin = value => typeof value === 'string'
  ? stripVTControlCharacters(value).replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[^A-Za-z0-9._/@+-]/g, '_').slice(0, 256) || 'unknown'
  : 'unknown';

export async function main(argv, { env = process.env, stdout = process.stdout, read = createReadStream, append = appendFile } = {}) {
  if (argv.length !== 2 || !/^--shard=[1-9]\d*$/.test(argv[0]) || !argv[1]) return;
  const shard = argv[0].slice('--shard='.length);
  let result;
  try {
    result = await classifyShardLog(read(argv[1], { highWaterMark: 65536, signal: AbortSignal.timeout(30000) }));
  } catch { return; } // Missing/unreadable input is never evidence of a cause.
  if (!result.cause) return;
  const errors = result.errors ?? 'unknown', origin = sanitizeOrigin(result.origin);
  const also = result.also ? ` also=${result.also}` : '';
  const title = escapeProperty(`Shard ${shard} ${result.cause}`);
  try {
    stdout.write(`::error title=${title}::${escapeData(`fail-lines=${result.failLines} errors=${errors} origin=${origin}${also}`)}\n`);
  } catch { return; } // Diagnostics cannot replace the shard's pipeline status.
  if (env.GITHUB_STEP_SUMMARY) {
    const secondary = result.also ? `; also=${result.also}` : '';
    try {
      await append(env.GITHUB_STEP_SUMMARY, `Shard ${shard}: ${result.cause}; fail-lines=${result.failLines}; errors=${errors}; origin=${origin}${secondary}\n`);
    } catch { /* Summary destination may be absent or unwritable; the annotation stands. */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
