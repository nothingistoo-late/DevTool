import { escapeHtml } from '../../core/toast.js';

const TOKEN_RE = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

/** Safe JSON syntax highlighter: escapes everything, wraps tokens in spans. */
export function highlightJson(text) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    if (m.index > last) out += `<span class="json-punct">${escapeHtml(text.slice(last, m.index))}</span>`;
    const tok = m[0];
    if (tok[0] === '"') {
      if (m[2]) {
        const keyEnd = tok.lastIndexOf('"') + 1;
        out += `<span class="json-key">${escapeHtml(tok.slice(0, keyEnd))}</span><span class="json-punct">${escapeHtml(tok.slice(keyEnd))}</span>`;
      } else {
        out += `<span class="json-string">${escapeHtml(tok)}</span>`;
      }
    } else if (tok === 'true' || tok === 'false') {
      out += `<span class="json-boolean">${tok}</span>`;
    } else if (tok === 'null') {
      out += `<span class="json-null">${tok}</span>`;
    } else {
      out += `<span class="json-number">${escapeHtml(tok)}</span>`;
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out += `<span class="json-punct">${escapeHtml(text.slice(last))}</span>`;
  return out;
}
