// Postman Collection v2.0/v2.1 + Environment import/export
import { L } from '../../core/i18n.js';
import { newRequest, newCollection, newEnvironment, newAuth, kv, ensureTrailing, uid } from './model.js';
import { splitUrl, parseQuery, extractPathVars } from './http.js';

const SCHEMA_21 = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

// Postman stores auth params either as [{key, value}] (v2.1) or {key: value} (v2.0)
function authParam(params, key) {
  if (!params) return '';
  if (Array.isArray(params)) return params.find(p => p.key === key)?.value ?? '';
  return params[key] ?? '';
}

function importAuth(a) {
  if (!a) return null; // => inherit
  const t = a.type;
  if (t === 'noauth') return newAuth('none');
  if (t === 'bearer') return { ...newAuth('bearer'), bearer: { token: String(authParam(a.bearer, 'token')) } };
  if (t === 'basic') return { ...newAuth('basic'), basic: { username: String(authParam(a.basic, 'username')), password: String(authParam(a.basic, 'password')) } };
  if (t === 'apikey') {
    return { ...newAuth('apikey'), apikey: { key: String(authParam(a.apikey, 'key') || 'X-API-Key'), value: String(authParam(a.apikey, 'value')), in: authParam(a.apikey, 'in') === 'query' ? 'query' : 'header' } };
  }
  return newAuth('none');
}

function exportAuth(auth) {
  if (!auth || auth.type === 'inherit') return undefined;
  if (auth.type === 'none') return { type: 'noauth' };
  if (auth.type === 'bearer') return { type: 'bearer', bearer: [{ key: 'token', value: auth.bearer.token, type: 'string' }] };
  if (auth.type === 'basic') return { type: 'basic', basic: [{ key: 'username', value: auth.basic.username, type: 'string' }, { key: 'password', value: auth.basic.password, type: 'string' }] };
  if (auth.type === 'apikey') return { type: 'apikey', apikey: [{ key: 'key', value: auth.apikey.key, type: 'string' }, { key: 'value', value: auth.apikey.value, type: 'string' }, { key: 'in', value: auth.apikey.in, type: 'string' }] };
  return undefined;
}

const scriptText = (events, listen) => {
  const ev = (events || []).find(e => e.listen === listen);
  const exec = ev?.script?.exec;
  return Array.isArray(exec) ? exec.join('\n') : (exec || '');
};

function urlToString(u) {
  if (!u) return '';
  if (typeof u === 'string') return u;
  if (u.raw) return u.raw;
  const host = Array.isArray(u.host) ? u.host.join('.') : (u.host || '');
  const path = Array.isArray(u.path) ? u.path.join('/') : (u.path || '');
  const q = (u.query || []).filter(p => !p.disabled).map(p => (p.value == null ? p.key : `${p.key}=${p.value}`)).join('&');
  return `${u.protocol ? u.protocol + '://' : ''}${host}${path ? '/' + path : ''}${q ? '?' + q : ''}`;
}

function importRequest(item, namePrefix) {
  const r = item.request || {};
  const req = typeof r === 'string' ? { url: r } : r;
  const url = urlToString(req.url);
  const out = newRequest({
    name: (namePrefix ? `${namePrefix} / ` : '') + (item.name || url || 'Request'),
    method: (req.method || 'GET').toUpperCase(),
    url,
  });
  out.headers = ensureTrailing((req.header || []).map(h => kv(h.key, h.value ?? '', !h.disabled)));
  // Use disabled query params from the structured URL too
  const disabledQ = (typeof req.url === 'object' && req.url?.query || []).filter(q => q.disabled).map(q => kv(q.key, q.value ?? '', false));
  out.params = ensureTrailing([...parseQuery(splitUrl(url).query || '').map(p => kv(p.key, p.value)), ...disabledQ]);
  const pv = typeof req.url === 'object' ? req.url?.variable || [] : [];
  out.pathVars = extractPathVars(url).map(n => kv(n, pv.find(v => v.key === n)?.value ?? ''));

  const auth = importAuth(req.auth);
  out.auth = auth || newAuth('inherit');

  const b = req.body;
  if (b && !b.disabled) {
    if (b.mode === 'raw') {
      out.body.mode = 'raw';
      out.body.raw = b.raw || '';
      const lang = b.options?.raw?.language;
      out.body.rawLang = ['json', 'text', 'javascript', 'html', 'xml'].includes(lang) ? lang : (/^\s*[{[]/.test(out.body.raw) ? 'json' : 'text');
    } else if (b.mode === 'urlencoded') {
      out.body.mode = 'urlencoded';
      out.body.urlencoded = ensureTrailing((b.urlencoded || []).map(p => kv(p.key, p.value ?? '', !p.disabled)));
    } else if (b.mode === 'formdata') {
      out.body.mode = 'formdata';
      out.body.formdata = ensureTrailing((b.formdata || []).map(p => kv(p.key, p.type === 'file' ? '' : (p.value ?? ''), !p.disabled, { type: p.type === 'file' ? 'file' : 'text' })), { type: 'text' });
    } else if (b.mode === 'graphql') {
      out.body.mode = 'raw';
      out.body.rawLang = 'json';
      let vars = {};
      try { vars = JSON.parse(b.graphql?.variables || '{}'); } catch { /* keep empty */ }
      out.body.raw = JSON.stringify({ query: b.graphql?.query || '', variables: vars }, null, 2);
    } else if (b.mode === 'file') {
      out.body.mode = 'binary';
    }
  }
  out.preScript = scriptText(item.event, 'prerequest');
  out.tests = scriptText(item.event, 'test');
  return out;
}

function flattenItems(items, prefix, out) {
  for (const it of items || []) {
    if (Array.isArray(it.item)) flattenItems(it.item, prefix ? `${prefix} / ${it.name}` : it.name, out);
    else if (it.request) out.push(importRequest(it, prefix));
  }
  return out;
}

/** Detect + import a Postman collection or environment JSON. */
export function importPostmanJson(data) {
  if (data && data.info && Array.isArray(data.item)) {
    const col = newCollection(data.info.name || 'Imported Collection');
    col.requests = flattenItems(data.item, '', []);
    col.auth = importAuth(data.auth) || newAuth('none');
    col.vars = ensureTrailing((data.variable || []).map(v => kv(v.key, v.value == null ? '' : String(v.value), !v.disabled)));
    return { kind: 'collection', collection: col };
  }
  if (data && Array.isArray(data.values) && (data.name || data._postman_variable_scope)) {
    const env = newEnvironment(data.name || 'Imported Environment', data.values.map(v => kv(v.key, v.value == null ? '' : String(v.value), v.enabled !== false)));
    return { kind: 'environment', environment: env };
  }
  throw new Error(L('Không nhận diện được định dạng (cần Postman Collection v2.x hoặc Postman Environment).', 'Unrecognized format (expected a Postman Collection v2.x or Postman Environment).'));
}

function exportKv(list, extra = () => ({})) {
  return list.filter(r => r.key || r.value).map(r => ({ key: r.key, value: r.value, ...(r.enabled ? {} : { disabled: true }), ...extra(r) }));
}

function exportRequest(req) {
  const { base, query } = splitUrl(req.url);
  const url = {
    raw: req.url,
    query: [
      ...parseQuery(query || '').map(p => ({ key: p.key, value: p.value })),
      ...req.params.filter(p => !p.enabled && p.key).map(p => ({ key: p.key, value: p.value, disabled: true })),
    ],
    variable: req.pathVars.map(p => ({ key: p.key, value: p.value })),
  };
  const m = base.match(/^([a-z]+):\/\/([^/]+)(\/.*)?$/i);
  if (m) {
    url.protocol = m[1];
    url.host = m[2].split('.');
    url.path = (m[3] || '').split('/').filter(Boolean);
  }
  const request = { method: req.method, header: exportKv(req.headers, () => ({ type: 'text' })), url };
  const auth = exportAuth(req.auth);
  if (auth) request.auth = auth;
  const b = req.body;
  if (b.mode === 'raw') request.body = { mode: 'raw', raw: b.raw, options: { raw: { language: b.rawLang } } };
  else if (b.mode === 'urlencoded') request.body = { mode: 'urlencoded', urlencoded: exportKv(b.urlencoded) };
  else if (b.mode === 'formdata') request.body = { mode: 'formdata', formdata: exportKv(b.formdata, r => ({ type: r.type === 'file' ? 'file' : 'text' })) };
  const event = [];
  if (req.preScript?.trim()) event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: req.preScript.split('\n') } });
  if (req.tests?.trim()) event.push({ listen: 'test', script: { type: 'text/javascript', exec: req.tests.split('\n') } });
  return { name: req.name, ...(event.length ? { event } : {}), request, response: [] };
}

export function exportCollection(col) {
  const out = {
    info: { _postman_id: uid(), name: col.name, schema: SCHEMA_21 },
    item: col.requests.map(exportRequest),
  };
  const auth = exportAuth(col.auth);
  if (auth && auth.type !== 'noauth') out.auth = auth;
  const vars = exportKv(col.vars);
  if (vars.length) out.variable = vars;
  return out;
}

export function exportEnvironment(env) {
  return {
    id: uid(),
    name: env.name,
    values: env.vars.filter(v => v.key).map(v => ({ key: v.key, value: v.value, type: 'default', enabled: v.enabled !== false })),
    _postman_variable_scope: 'environment',
  };
}
