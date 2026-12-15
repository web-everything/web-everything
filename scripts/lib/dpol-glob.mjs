// DPOL-007 glob algebra. intersects/segIntersects copied unchanged from
// standards/drafts/ship/planning/v0.1.1/tools/globs.mjs
// sha256: f440504ac37cd24887c2b4cb2f41869b8bb9aa1cbf713af144b0825e279618b5
const segs = g => g.split('/');
// one segment: wildcard patterns over characters; does some NON-EMPTY string match both?
function segIntersects(p, q) {
  const seen = new Set(), st = [[0, 0, 0]];
  const close = (i, j, c) => { const out = [[i, j, c]]; if (p[i] === '*') out.push(...close(i + 1, j, c)); if (q[j] === '*') out.push(...close(i, j + 1, c)); return out; };
  while (st.length) {
    for (const [i, j, c] of close(...st.pop())) {
      const k = `${i},${j},${c}`; if (seen.has(k)) continue; seen.add(k);
      if (i === p.length && j === q.length && c) return true;
      const a = p[i], b = q[j]; if (a === undefined || b === undefined) continue;
      const ok = a === '*' || a === '?' || b === '*' || b === '?' || a === b; if (!ok) continue;
      st.push([a === '*' ? i : i + 1, b === '*' ? j : j + 1, 1]);
    }
  }
  return false;
}
// does some path (one or more segments) match both globs?
export function intersects(a, b) {
  const A = segs(a), B = segs(b), seen = new Set(), st = [[0, 0]];
  while (st.length) {
    const [i, j] = st.pop(), k = `${i},${j}`; if (seen.has(k)) continue; seen.add(k);
    if (i === A.length && j === B.length) return true;
    if (A[i] === '**') st.push([i + 1, j]);
    if (B[j] === '**') st.push([i, j + 1]);
    if (i < A.length && j < B.length) {
      const x = A[i], y = B[j];
      if (x === '**' || y === '**' || segIntersects(x, y)) st.push([x === '**' ? i : i + 1, y === '**' ? j : j + 1]);
    }
  }
  return false;
}
// Bounded segment scan: only the last star can consume another character.
function matchSegment(g, p) {
  let i = 0, j = 0, star = -1, retry = 0;
  while (j < p.length) {
    if (g[i] === '*') { star = i++; retry = j; }
    else if (g[i] === '?' || g[i] === p[j]) { i++; j++; }
    else if (star >= 0) { i = star + 1; j = ++retry; }
    else return false;
  }
  while (g[i] === '*') i++;
  return i === g.length;
}
export function matchPath(glob, path) {
  const G = segs(glob), P = segs(path), rows = Array.from({ length: G.length + 1 }, () => new Uint8Array(P.length + 1));
  rows[0][0] = 1;
  for (let i = 0; i < G.length; i++) for (let j = 0; j <= P.length; j++) {
    if (!rows[i][j]) continue;
    if (G[i] === '**') {
      if (i < G.length - 1) rows[i + 1][j] = 1;
      if (j < P.length) { rows[i][j + 1] = 1; rows[i + 1][j + 1] = 1; }
    } else if (j < P.length && matchSegment(G[i], P[j])) rows[i + 1][j + 1] = 1;
  }
  return Boolean(rows[G.length][P.length]);
}
