/** Exact head evidence with explicit repository ownership and two bounded injected reads.
 * Unknown evidence retains holds; callers record the failure and refuse date-based action. */
import { ok, fail, own, asText, isoDate, parseJsonStrict, errText } from '../lib/strict-read.mjs';

export function readHeadCommitDate({ repo, number, headRefOid, exec, now, toleranceMs = 300_000 } = {}) {
  if (typeof repo !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/.test(repo)
    || ['.', '..'].includes(repo.split('/')[1])) return null;
  if (typeof exec !== 'function' || !Number.isSafeInteger(number) || number <= 0
    || typeof headRefOid !== 'string' || !/^[0-9a-f]{40}$/i.test(headRefOid)
    || !Number.isFinite(toleranceMs) || toleranceMs < 0 || toleranceMs > 300_000) return fail('invalid arguments');
  let at;
  try { at = typeof now === 'function' ? now() : NaN; } catch { return fail('clock unreadable'); }
  if (!Number.isFinite(at) || !Number.isFinite(at + toleranceMs)) return fail('clock unreadable');
  const sha = headRefOid.toLowerCase();
  const opts = { encoding: 'utf8', timeout: 120_000, maxBuffer: 1_048_576 };
  const read = args => {
    let output;
    try { output = exec('gh', args, opts); } catch (e) { return fail(`gh: ${errText(e)}`); }
    return parseJsonStrict(output);
  };
  const commit = read(['api', `repos/${repo}/git/commits/${sha}`]);
  if (!commit.ok) return fail(commit.reason.startsWith('gh:') ? commit.reason : `head commit ${commit.reason}`);
  const returned = own(commit.value, 'sha');
  if (!returned.ok) return fail(`head commit ${returned.reason}`);
  if (!asText(returned.value).ok || !/^[0-9a-f]{40}$/i.test(returned.value)) return fail('head commit sha invalid');
  if (returned.value.toLowerCase() !== sha) return fail('head commit sha mismatch');
  const committer = own(commit.value, 'committer');
  const date = committer.ok ? own(committer.value, 'date') : committer;
  const parsed = date.ok ? isoDate(date.value) : date;
  if (!parsed.ok) return fail(`head commit date ${parsed.reason}`);
  const timestamp = Date.parse(parsed.value);
  if (timestamp > at + toleranceMs) return fail('head commit date in the future');
  const live = read(['pr', 'view', String(number), '--json', 'headRefOid', `--repo=${repo}`]);
  if (!live.ok) return fail(live.reason.startsWith('gh:') ? live.reason : `live head ${live.reason}`);
  const fresh = own(live.value, 'headRefOid');
  if (!fresh.ok) return fail(`live head ${fresh.reason}`);
  if (!asText(fresh.value).ok || !/^[0-9a-f]{40}$/i.test(fresh.value)) return fail('live head sha invalid');
  if (fresh.value.toLowerCase() !== sha) return fail('head moved during read');
  return ok(new Date(timestamp).toISOString());
}
