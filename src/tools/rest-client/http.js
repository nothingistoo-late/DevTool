// Variable resolution, request building and execution (browser fetch)
import { L } from '../../core/i18n.js';

export const VAR_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

const RAW_CONTENT_TYPES = {
  json: 'application/json',
  text: 'text/plain',
  javascript: 'application/javascript',
  html: 'text/html',
  xml: 'application/xml',
};

export const STATUS_TEXT = {
  100: 'Continue', 101: 'Switching Protocols', 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content',
  206: 'Partial Content', 301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified',
  307: 'Temporary Redirect', 308: 'Permanent Redirect', 400: 'Bad Request', 401: 'Unauthorized',
  402: 'Payment Required', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 406: 'Not Acceptable',
  408: 'Request Timeout', 409: 'Conflict', 410: 'Gone', 413: 'Payload Too Large', 415: 'Unsupported Media Type',
  422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 501: 'Not Implemented',
  502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout',
};

// Headers that browsers silently refuse to set from fetch()
const FORBIDDEN_HEADERS = new Set([
  'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method',
  'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive',
  'origin', 'referer', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
]);

export function isForbiddenHeader(name) {
  const n = name.toLowerCase();
  return FORBIDDEN_HEADERS.has(n) || n.startsWith('proxy-') || n.startsWith('sec-');
}

// ----------------------------------------------------------------------------
// Variables
// ----------------------------------------------------------------------------
export function dynamicVar(name) {
  const rnd = (n) => Math.floor(Math.random() * n);
  switch (name) {
    case '$guid':
    case '$randomUUID': return crypto.randomUUID();
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$randomInt': return String(rnd(1001));
    case '$randomBoolean': return String(Math.random() < 0.5);
    case '$randomEmail': return `user${rnd(100000)}@example.com`;
    case '$randomFirstName': return ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Linh', 'Minh', 'Nam', 'Trang'][rnd(10)];
    case '$randomPhoneNumber': return `09${String(rnd(1e8)).padStart(8, '0')}`;
    default: return undefined;
  }
}

export const DYNAMIC_VARS = ['$guid', '$timestamp', '$isoTimestamp', '$randomInt', '$randomBoolean', '$randomEmail', '$randomFirstName', '$randomPhoneNumber'];

export function kvToObject(list) {
  const obj = {};
  for (const r of list || []) if (r.enabled !== false && r.key) obj[r.key] = r.value;
  return obj;
}

/**
 * @param {() => object[]} getScopes  objects from highest to lowest priority
 */
export function makeResolver(getScopes) {
  const lookup = (name) => {
    for (const scope of getScopes()) {
      if (scope && Object.prototype.hasOwnProperty.call(scope, name)) return scope[name];
    }
    return dynamicVar(name);
  };
  const resolve = (str) => {
    if (str == null) return '';
    let out = String(str);
    for (let pass = 0; pass < 3 && out.includes('{{'); pass++) {
      const next = out.replace(VAR_RE, (m, n) => {
        const v = lookup(n);
        return v === undefined ? m : (typeof v === 'string' ? v : JSON.stringify(v));
      });
      if (next === out) break;
      out = next;
    }
    return out;
  };
  const unresolved = (str) => {
    const names = new Set();
    String(str || '').replace(VAR_RE, (m, n) => { names.add(n); return m; });
    return [...names];
  };
  return { lookup, resolve, unresolved };
}

// ----------------------------------------------------------------------------
// URL helpers (raw, not encoded – so {{vars}} survive editing)
// ----------------------------------------------------------------------------
export function splitUrl(url) {
  let rest = url || '';
  let hash = '';
  const h = rest.indexOf('#');
  if (h >= 0) { hash = rest.slice(h); rest = rest.slice(0, h); }
  const q = rest.indexOf('?');
  if (q < 0) return { base: rest, query: null, hash };
  return { base: rest.slice(0, q), query: rest.slice(q + 1), hash };
}

export function parseQuery(query) {
  if (!query) return [];
  return query.split('&').filter(Boolean).map(p => {
    const i = p.indexOf('=');
    return i < 0
      ? { key: p, value: '', enabled: true }
      : { key: p.slice(0, i), value: p.slice(i + 1), enabled: true };
  });
}

export function buildQuery(params) {
  return params
    .filter(p => p.enabled && (p.key || p.value))
    .map(p => (p.value === '' ? p.key : `${p.key}=${p.value}`))
    .join('&');
}

/** Path variables in the form /:name (after the host). */
export function extractPathVars(url) {
  const { base } = splitUrl(url);
  const schemeIdx = base.indexOf('://');
  const afterScheme = schemeIdx >= 0 ? base.slice(schemeIdx + 3) : base;
  const slash = afterScheme.indexOf('/');
  if (slash < 0) return [];
  const path = afterScheme.slice(slash);
  const names = [];
  path.replace(/\/:([A-Za-z_][A-Za-z0-9_-]*)/g, (m, n) => { if (!names.includes(n)) names.push(n); return m; });
  return names;
}

// Encode characters that are not URL-safe but keep existing %XX escapes and reserved chars
const encLoose = (s) => String(s)
  .replace(/%(?![0-9A-Fa-f]{2})/g, '%25')
  .replace(/[^A-Za-z0-9\-._~!$'()*,;:@/?%+=]/g, c => encodeURIComponent(c));

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

/** Auth that actually applies to a request (handles "inherit" from collection). */
export function effectiveAuth(req, collection) {
  if (req.auth?.type === 'inherit') return collection?.auth?.type && collection.auth.type !== 'inherit' ? collection.auth : { type: 'none' };
  return req.auth || { type: 'none' };
}

/**
 * Build the final HTTP request (variables resolved, auth + body applied).
 * Returns a plain description used both for fetch() and for code generation.
 */
export function buildHttpRequest(req, { resolve, collection }) {
  const warnings = [];
  const method = req.method;
  const headers = []; // { key, value, auto?: 'auth'|'body' }
  const hasHeader = (name) => headers.some(h => h.key.toLowerCase() === name.toLowerCase());

  // --- URL ------------------------------------------------------------------
  let rawUrl = req.url || '';
  for (const pv of req.pathVars || []) {
    if (!pv.key || pv.value === '') continue;
    const k = pv.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    rawUrl = rawUrl.replace(new RegExp(`/:${k}(?=[/?#]|$)`, 'g'), () => '/' + pv.value);
  }
  let url = resolve(rawUrl).trim();
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  const { base, query, hash } = splitUrl(url);
  const qp = parseQuery(query || '');

  // --- Headers --------------------------------------------------------------
  for (const h of req.headers || []) {
    if (h.enabled && h.key) headers.push({ key: resolve(h.key).trim(), value: resolve(h.value) });
  }

  // --- Auth -----------------------------------------------------------------
  const auth = effectiveAuth(req, collection);
  if (auth.type === 'bearer') {
    const token = resolve(auth.bearer?.token || '');
    if (!hasHeader('Authorization')) headers.push({ key: 'Authorization', value: `Bearer ${token}`, auto: 'auth' });
    if (!token) warnings.push(L('Bearer token đang trống.', 'The bearer token is empty.'));
  } else if (auth.type === 'basic') {
    const u = resolve(auth.basic?.username || '');
    const p = resolve(auth.basic?.password || '');
    if (!hasHeader('Authorization')) headers.push({ key: 'Authorization', value: `Basic ${utf8ToBase64(`${u}:${p}`)}`, auto: 'auth' });
  } else if (auth.type === 'apikey') {
    const k = resolve(auth.apikey?.key || '');
    const v = resolve(auth.apikey?.value || '');
    if (k) {
      if (auth.apikey?.in === 'query') qp.push({ key: k, value: v, enabled: true });
      else if (!hasHeader(k)) headers.push({ key: k, value: v, auto: 'auth' });
    }
  }

  const qs = qp.map(p => (p.value === '' && !p.key.includes('=') ? encLoose(p.key) : `${encLoose(p.key)}=${encLoose(p.value)}`)).join('&');
  const finalUrl = encLoose(base) + (qs ? `?${qs}` : '') + hash;

  // --- Body -----------------------------------------------------------------
  let body = null;
  const b = req.body || {};
  if (b.mode === 'raw') {
    body = { type: 'text', text: resolve(b.raw || '') };
    if (!hasHeader('Content-Type')) headers.push({ key: 'Content-Type', value: RAW_CONTENT_TYPES[b.rawLang] || 'text/plain', auto: 'body' });
  } else if (b.mode === 'urlencoded') {
    const rows = (b.urlencoded || []).filter(r => r.enabled && r.key);
    body = { type: 'urlencoded', text: rows.map(r => `${encodeURIComponent(resolve(r.key))}=${encodeURIComponent(resolve(r.value))}`).join('&'), fields: rows.map(r => [resolve(r.key), resolve(r.value)]) };
    if (!hasHeader('Content-Type')) headers.push({ key: 'Content-Type', value: 'application/x-www-form-urlencoded', auto: 'body' });
  } else if (b.mode === 'formdata') {
    const parts = (b.formdata || []).filter(r => r.enabled && r.key).map(r => (
      r.type === 'file'
        ? { key: resolve(r.key), type: 'file', file: r.file || null, fileName: r.file?.name || r.value || 'file' }
        : { key: resolve(r.key), type: 'text', value: resolve(r.value) }
    ));
    body = { type: 'formdata', parts };
    const ct = headers.findIndex(h => h.key.toLowerCase() === 'content-type');
    if (ct >= 0 && !/boundary=/i.test(headers[ct].value)) {
      headers.splice(ct, 1);
      warnings.push(L('Đã bỏ header Content-Type thủ công: trình duyệt tự đặt multipart/form-data kèm boundary.', 'Removed the manual Content-Type header: the browser sets multipart/form-data with a boundary itself.'));
    }
    parts.filter(p => p.type === 'file' && !p.file).forEach(p => warnings.push(L(`Field "${p.key}" chưa chọn file.`, `No file selected for field "${p.key}".`)));
  } else if (b.mode === 'binary') {
    body = { type: 'binary', file: b.binary || null, fileName: b.binary?.name || '' };
    if (!b.binary) warnings.push(L('Body binary chưa chọn file.', 'No file selected for the binary body.'));
    else if (!hasHeader('Content-Type')) headers.push({ key: 'Content-Type', value: b.binary.type || 'application/octet-stream', auto: 'body' });
  }

  if (body && (method === 'GET' || method === 'HEAD')) {
    warnings.push(L(`Trình duyệt không cho phép gửi body với ${method} – body đã bị bỏ qua.`, `Browsers cannot send a body with ${method} – the body was dropped.`));
    body = null;
    for (let i = headers.length - 1; i >= 0; i--) if (headers[i].auto === 'body') headers.splice(i, 1);
  }

  for (const h of headers) {
    if (isForbiddenHeader(h.key)) warnings.push(L(`Header "${h.key}" bị trình duyệt chặn, sẽ không được gửi.`, `The browser blocks header "${h.key}"; it will not be sent.`));
  }

  return { method, url: finalUrl, headers, body, warnings };
}

export function applyProxy(url, proxyUrl) {
  const p = (proxyUrl || '').trim();
  if (!p) return url;
  return p.includes('{url}') ? p.replace('{url}', encodeURIComponent(url)) : p + url;
}

function toFetchBody(body) {
  if (!body) return undefined;
  if (body.type === 'text' || body.type === 'urlencoded') return body.text;
  if (body.type === 'binary') return body.file || undefined;
  if (body.type === 'formdata') {
    const fd = new FormData();
    for (const p of body.parts) {
      if (p.type === 'file') { if (p.file) fd.append(p.key, p.file, p.file.name); }
      else fd.append(p.key, p.value);
    }
    return fd;
  }
  return undefined;
}

const TEXT_CT = /json|text|xml|javascript|html|x-www-form-urlencoded|graphql|yaml|csv|svg/i;

/**
 * Execute a built request. Throws on network error / abort.
 * @returns response object used by the UI and test scripts
 */
export async function executeHttp(built, settings, { proxyUrl, signal, warn }) {
  const headers = new Headers();
  for (const h of built.headers) {
    if (isForbiddenHeader(h.key)) continue;
    try {
      headers.append(h.key, h.value);
    } catch (e) {
      warn?.(L(`Không thể đặt header "${h.key}": ${e.message} (header chỉ chấp nhận ký tự ASCII/ISO-8859-1).`, `Cannot set header "${h.key}": ${e.message} (headers only accept ASCII/ISO-8859-1 characters).`));
    }
  }

  const init = {
    method: built.method,
    headers,
    body: toFetchBody(built.body),
    redirect: settings?.redirect || 'follow',
    credentials: settings?.credentials || 'same-origin',
    signal,
  };

  const target = applyProxy(built.url, proxyUrl);
  const t0 = performance.now();
  const res = await fetch(target, init);
  const buf = await res.arrayBuffer();
  const time = Math.round(performance.now() - t0);
  const contentType = res.headers.get('content-type') || '';
  const isText = !contentType || TEXT_CT.test(contentType);

  return {
    status: res.status,
    statusText: res.statusText || STATUS_TEXT[res.status] || '',
    ok: res.ok,
    type: res.type,
    redirected: res.redirected,
    finalUrl: res.url,
    time,
    size: buf.byteLength,
    headers: [...res.headers.entries()],
    contentType,
    text: isText ? new TextDecoder().decode(buf) : null,
    blob: isText ? null : new Blob([buf], { type: contentType }),
  };
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
