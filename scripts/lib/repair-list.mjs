/**
 * THE REPAIR LIST — the points a review reported without sending the change back for them. One file per repository,
 * one line of JSON per point, under the folder that holds the run records. A line is written and read back before the
 * review accepts or sends back; a failure throws, so the review stops and is run again.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveRunsDir } from '../operations/run-store.mjs';

export const REPAIR_LIST_FOLDER = 'repair-list';

/** The list of one repository. `dir` is the run-record folder (injectable). */
export function repairListPath(repo, dir = resolveRunsDir()) {
  return join(dir, REPAIR_LIST_FOLDER, `${String(repo).replace(/[^\w.-]+/g, '-')}.jsonl`);
}

/** One row per point. `needsOurMistakeFirst` is `null`: no answer a reviewer gives marks it. PURE. */
export function repairListRows({ repo, pr, head, points = [], runId, at }) {
  return points.map((f) => ({
    repository: repo, request: pr, head: head ?? null, file: f.file ?? null, line: f.line ?? null, title: f.summary,
    whatCanHappen: f.failure_scenario ?? null, case: f.sendBackCase ?? null, rating: f.impactIfUnfixed ?? null,
    needsOurMistakeFirst: null, runId: runId ?? null, at,
  }));
}

/** The same point of the same head: the whole row but the run that wrote it and when. */
const rowKey = ({ runId: _run, at: _at, ...point }) => JSON.stringify(point);

function readRows(path, read) {
  let text;
  try { text = read(path, 'utf8'); } catch (error) {
    if (error?.code === 'ENOENT') return { keys: new Set(), text: '' };
    throw error;
  }
  const keys = new Set();
  for (const line of text.split('\n')) {
    try { keys.add(rowKey(JSON.parse(line))); } catch { /* a torn or empty line is not a point */ }
  }
  return { keys, text };
}

/**
 * Add the points not yet listed, then read the file back. Throws unless every point is there.
 * @returns {{path: string, added: number}}
 */
export function writeRepairList({ repo, pr, head, points, runId, dir, at = new Date().toISOString(),
  io = { append: appendFileSync, read: readFileSync, mkdir: mkdirSync } }) {
  const path = repairListPath(repo, dir);
  const rows = repairListRows({ repo, pr, head, points, runId, at });
  io.mkdir(dirname(path), { recursive: true });
  const before = readRows(path, io.read);
  const seen = new Set(before.keys);
  const fresh = rows.filter((r) => !seen.has(rowKey(r)) && seen.add(rowKey(r)));
  if (fresh.length) {
    const lead = before.text && !before.text.endsWith('\n') ? '\n' : '';
    io.append(path, `${lead}${fresh.map((r) => JSON.stringify(r)).join('\n')}\n`);
  }
  const after = readRows(path, io.read).keys;
  const missing = rows.filter((r) => !after.has(rowKey(r))).length;
  if (missing) throw new Error(`repair list: ${missing} of ${rows.length} point(s) could not be read back`);
  return { path, added: fresh.length };
}
