/**
 * Pure, fail-closed assembly of launcher-authored operator send-back evidence.
 * Spec: The fix-evidence builder and the required-citation list read the same complete send-back text
 * (the reader's `fullBody` when it is a string, else the bounded `body`); a send-back is judged cut only
 * when its text reaches the reader's ceiling (65536 with `fullBody`, 4000 for a legacy item), a cut one
 * is refused as `#truncated` for operator escalation and is never closed on a digest, and every item
 * of a complete send-back needs a verified citation before the closing marker is posted.
 */
function sendBackText(sendBack) {
  return typeof sendBack?.fullBody === 'string' ? sendBack.fullBody : String(sendBack?.body ?? '');
}

function sendBackItemLines(sendBack) {
  const lines = sendBackText(sendBack).split(/\r\n?|\n/)
    .map(line => line.replace(/^(?:[ \t]*>)+[ \t]?/, '').replace(/\t/g, '    '));
  // Deliberately over-count: headings and every nested bullet need evidence too.
  const items = lines.filter(line => /^[^\w\r\n]*(?:\d+[.)]|[-*+])(?:\s|$)/.test(line));
  return items.length ? items : [lines.find(line => line.trim()) ?? ''];
}

export const sendBackItems = sendBack => sendBackItemLines(sendBack).map((_, i) => ({ n: i + 1 }));

export function renderRequiredCitations(openSendBacks) {
  return openSendBacks.flatMap(sendBack => sendBackItemLines(sendBack).map((line, i) =>
    `- send-back ${sendBack.id} item ${i + 1}: <file:line>   (for: ${line.slice(0, 80)})`)).join('\n');
}

export function parseEvidenceCitations(text) {
  const citations = new Map();
  for (const line of String(text ?? '').split(/\r\n?|\n/)) {
    const match = /^- send-back ([^\s<>]+) item (\d+): (\S.*)$/i.exec(line);
    if (match) citations.set(`${match[1]}#${Number(match[2])}`, match[3].trim());
  }
  return citations;
}

function citationPieces(citation) {
  return [...String(citation ?? '').matchAll(/(\S+\.[A-Za-z0-9]+):(\d+)/g)]
    .map(match => ({ path: match[1], line: Number(match[2]) }))
    .filter(piece => !/send|IC_|\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2}|http| ET/i.test(piece.path)
      && /^[\w./-]+$/.test(piece.path));
}

export const isConcreteCitation = citation => citationPieces(citation).length > 0;

const renderPiece = piece => `${piece.path}:${piece.line}`;

export function buildFixEvidenceComment({ openSendBacks, evidenceText, head, verifyCitation }) {
  if (!openSendBacks?.length) return { ok: false, missing: [], reason: 'no-open-send-back' };
  // Strip before parsing too: a citation hidden in an HTML comment is not evidence.
  const evidence = String(evidenceText ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').slice(0, 20000);
  const citations = parseEvidenceCitations(evidence);
  const missing = [], lines = [];
  for (const sendBack of openSendBacks) {
    // Match the reader's short/full SHA semantics: same-head evidence cannot resolve a named-head request.
    const requestHead = String(sendBack.head ?? '').toLowerCase(), evidenceHead = String(head ?? '').toLowerCase();
    if (requestHead && (requestHead.startsWith(evidenceHead) || evidenceHead.startsWith(requestHead))) {
      missing.push(...sendBackItems(sendBack).map(({ n }) => `${sendBack.id}#${n}`));
      continue;
    }
    if (/<(?:li|ol|ul)/i.test(sendBackText(sendBack))) {
      missing.push(`${sendBack.id}#unparsed`);
      continue;
    }
    if (sendBackText(sendBack).length >= (typeof sendBack.fullBody === 'string' ? 65536 : 4000)) {
      missing.push(`${sendBack.id}#truncated`);
      continue;
    }
    for (const { n } of sendBackItems(sendBack)) {
      const key = `${sendBack.id}#${n}`, citation = citations.get(key);
      const verified = citationPieces(citation).filter(piece => {
        try { return verifyCitation(piece) === true; } catch { return false; /* unreadable evidence stays missing */ }
      });
      if (!verified.length) missing.push(key);
      else lines.push(`- send-back ${sendBack.id} item ${n}: ${verified.map(renderPiece).join(', ')}`);
    }
  }
  if (missing.length) return { ok: false, missing };
  const markers = openSendBacks.map(item => `<!-- addresses-operator-send-back: ${item.id} -->`);
  const body = `## Fix evidence\n\nHead: \`${head}\`\n${markers.join('\n')}\nCitations\n${lines.join('\n')}`;
  if (body.split('\n').filter(line => !markers.includes(line)).join('\n').includes('<!--')
    || (body.match(/addresses-operator-send-back/g) ?? []).length !== openSendBacks.length) {
    return { ok: false, missing: openSendBacks.flatMap(item => sendBackItems(item).map(({ n }) => `${item.id}#${n}`)) };
  }
  return { ok: true, body };
}
