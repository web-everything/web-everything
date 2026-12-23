// IDs identify the fold's surfaces; records and research remain freely editable.
export const foldPlugIds = [
  'customattribute', 'customcomment', 'customcontext', 'customelement',
  'customexpressionparser', 'customscripttype', 'customtemplatedirective',
  'customtextnode', 'htmlinjector', 'injectorroot',
];

export function validResearch(entries) {
  const text = (value) => typeof value === 'string' && value.trim().length > 0;
  const https = (value) => {
    if (!text(value) || /\s/.test(value)) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname.length > 0;
    } catch {
      return false;
    }
  };
  return Array.isArray(entries) && entries.length > 0 && entries.every((entry) =>
    entry !== null && typeof entry === 'object' && !Array.isArray(entry) &&
    text(entry.system) && Array.isArray(entry.components) && entry.components.length > 0 &&
    entry.components.every(text) && text(entry.keyInsight) && https(entry.reference));
}
