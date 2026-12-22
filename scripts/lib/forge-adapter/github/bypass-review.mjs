/** Bounded, read-only GitHub ruleset observations; runner owns process deadlines. */
import { sha256, validateActors } from '../bypass-review.mjs';
export async function readLive({ owner, repo, branch, committedIds, env = process.env, at, now = () => at ?? new Date().toISOString() }, run) {
  if (![owner, repo, branch].every(v => typeof v === 'string' && /^[A-Za-z0-9_.-]+$/.test(v))
    || !Array.isArray(committedIds) || committedIds.some(id => !/^[0-9]+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1))
    throw new Error('invalid-argv');
  const prefix = `repos/${owner}/${repo}`, sources = {}, ids = new Set(), rulesets = [];
  let discovery = { state: 'read' }, previous;
  const get = async path => {
    let result;
    try { result = await run(['gh', 'api', path, '--hostname', 'github.com'], { env, timeoutMs: 30000 }); }
    catch { return { state: 'unreadable', reason: 'runner-error' }; }
    const observation = (typeof result?.stdout === 'string' || Buffer.isBuffer(result?.stdout)) && result.stdout.length
      ? { uri: `https://api.github.com/${path}`, digest: { sha256: sha256(result.stdout) } } : undefined;
    const failed = reason => ({ state: 'unreadable', reason, ...(observation ? { observation } : {}) });
    if (result?.timedOut) return failed('timeout');
    if (result?.reason) return failed(result.reason);
    if (result?.status !== 0) return failed('exit-nonzero');
    try { return { state: 'read', body: JSON.parse(result.stdout), raw: result.stdout, ...(observation ? { observation } : {}) }; }
    catch { return failed('non-json'); }
  };
  for (let page = 1; page <= 10; page++) {
    const result = await get(`${prefix}/rules/branches/${branch}?per_page=100&page=${page}`);
    let reason = result.state !== 'read' ? result.reason : !Array.isArray(result.body) ? 'discovery-array' : null;
    if (!reason && result.body.length > 100) reason = 'page-size';
    if (!reason && result.body.length === 100 && result.raw === previous) reason = 'pagination-repeat';
    if (!reason) for (const rule of result.body) {
      if (!Number.isSafeInteger(rule?.ruleset_id) || rule.ruleset_id < 1) { reason = 'ruleset-id'; break; }
      const id = rule.ruleset_id, source = rule.ruleset_source_type;
      if (!['Repository', 'Organization'].includes(source) || (sources[id] && sources[id] !== source)) { reason = 'ruleset-source'; break; }
      ids.add(id); sources[id] = source;
      if (ids.size > 50) { reason = 'id-limit'; break; }
    }
    if (!reason && page === 10 && result.body.length === 100) reason = 'page-limit';
    if (reason) { discovery = { state: 'unreadable', reason }; break; }
    if (result.body.length < 100) break;
    previous = result.raw;
  }
  const union = [...new Set([...ids, ...committedIds.map(Number)])].sort((a, b) => a - b);
  if (union.length > 50 || discovery.reason === 'id-limit') discovery = { state: 'unreadable', reason: 'id-limit' };
  else for (const id of union) {
    const result = await get(`${prefix}/rulesets/${id}`);
    let reason = result.state === 'read' ? null : result.reason;
    if (!reason) try {
      validateActors(result.body?.bypass_actors, owner);
      if (!['active', 'evaluate', 'disabled'].includes(result.body.enforcement) || result.body.target !== 'branch') throw new Error('ruleset-shape');
    } catch (error) { reason = error.message; }
    rulesets.push({ id, state: reason ? 'unreadable' : 'read', ...(reason ? { reason } : {
      enforcement: result.body.enforcement, target: result.body.target, bypass_actors: result.body.bypass_actors,
      ...(Object.hasOwn(result.body, 'current_user_can_bypass') ? { current_user_can_bypass: result.body.current_user_can_bypass } : {}) }),
      ...(result.observation ? { observation: result.observation } : {}), observedAt: now() });
  }
  return { discovery: { ...discovery, ids: [...ids].sort((a, b) => a - b), sources }, rulesets };
}
