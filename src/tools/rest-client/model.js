// Data model + persistence for the REST client
import { L } from '../../core/i18n.js';
import { splitUrl, parseQuery, extractPathVars } from './http.js';
export const STORAGE_KEY = 'devpulse_rest_client_v2';
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const MAX_HISTORY = 100;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const kv = (key = '', value = '', enabled = true, extra = {}) => ({ key, value, enabled, ...extra });

export function newAuth(type = 'none') {
  return {
    type, // 'inherit' | 'none' | 'bearer' | 'basic' | 'apikey'
    bearer: { token: '' },
    basic: { username: '', password: '' },
    apikey: { key: 'X-API-Key', value: '', in: 'header' },
  };
}

export function newRequest(overrides = {}) {
  const base = {
    id: uid(),
    name: 'Untitled Request',
    method: 'GET',
    url: '',
    params: [kv()],
    pathVars: [],
    headers: [kv()],
    auth: newAuth('none'),
    body: {
      mode: 'none', // 'none' | 'raw' | 'urlencoded' | 'formdata' | 'binary'
      raw: '',
      rawLang: 'json', // 'json' | 'text' | 'javascript' | 'html' | 'xml'
      urlencoded: [kv()],
      formdata: [kv('', '', true, { type: 'text' })],
      binary: null, // File (memory only)
    },
    preScript: '',
    tests: '',
    settings: { timeout: 0, redirect: 'follow', credentials: 'same-origin' },
  };
  return normalizeRequest({ ...base, ...overrides });
}

export function newCollection(name = 'New Collection', requests = []) {
  return { id: uid(), name, open: true, auth: newAuth('none'), vars: [kv()], requests };
}

export function newEnvironment(name = 'New Environment', vars = []) {
  const env = { id: uid(), name, vars: [...vars] };
  ensureTrailing(env.vars);
  return env;
}

export function newTab(req = newRequest(), savedRef = null) {
  return { id: uid(), req, savedRef, dirty: false, reqTab: 'params', resTab: 'body', resView: 'pretty', response: null, loading: false };
}

/** Keep one empty row at the end of a key/value list (Postman-style). */
export function ensureTrailing(list, extra = {}) {
  const last = list[list.length - 1];
  if (!last || last.key || last.value) list.push(kv('', '', true, extra));
  return list;
}

function normKvList(list, extra) {
  const out = (Array.isArray(list) ? list : []).map(r => ({
    ...extra,
    ...r,
    key: String(r?.key ?? ''),
    value: r?.value == null ? '' : String(r.value),
    enabled: r?.enabled !== false,
  }));
  return ensureTrailing(out, extra);
}

/** Fill in any missing fields (imports, older saved data). Mutates + returns. */
export function normalizeRequest(r) {
  const def = {
    method: 'GET', url: '', name: 'Untitled Request', preScript: '', tests: '',
  };
  for (const k in def) if (r[k] == null) r[k] = def[k];
  r.id = r.id || uid();
  r.method = String(r.method).toUpperCase();
  // The URL is the source of truth for enabled query params & path variables
  const disabledParams = (r.params || []).filter(p => p && p.enabled === false && (p.key || p.value));
  const fromUrl = parseQuery(splitUrl(r.url).query || '');
  r.params = normKvList([...fromUrl, ...disabledParams]);
  r.headers = normKvList(r.headers);
  const oldPathVars = r.pathVars || [];
  r.pathVars = extractPathVars(r.url).map(n => kv(n, oldPathVars.find(p => p.key === n)?.value ?? '', true));
  const a = r.auth || {};
  r.auth = { ...newAuth(a.type || 'none'), ...a };
  r.auth.bearer = { token: '', ...(a.bearer || {}) };
  r.auth.basic = { username: '', password: '', ...(a.basic || {}) };
  r.auth.apikey = { key: 'X-API-Key', value: '', in: 'header', ...(a.apikey || {}) };
  const b = r.body || {};
  r.body = {
    mode: b.mode || 'none',
    raw: b.raw ?? '',
    rawLang: b.rawLang || 'json',
    urlencoded: normKvList(b.urlencoded),
    formdata: normKvList(b.formdata, { type: 'text' }),
    binary: b.binary || null,
  };
  r.settings = { timeout: 0, redirect: 'follow', credentials: 'same-origin', ...(r.settings || {}) };
  return r;
}

/** JSON-safe deep copy of a request (drops File objects). */
export function serializeRequest(req) {
  return JSON.parse(JSON.stringify(req, (k, v) => (k === 'file' || k === 'binary' ? undefined : v)));
}

export function cloneRequest(req) {
  return normalizeRequest(serializeRequest(req));
}

// ----------------------------------------------------------------------------
// Default / sample workspace
// ----------------------------------------------------------------------------
function sampleCollection() {
  const col = newCollection(L('Ví dụ: JSONPlaceholder', 'Example: JSONPlaceholder'));
  col.vars = [kv('postId', '1'), kv()];
  col.requests = [
    newRequest({
      name: L('Lấy danh sách posts', 'List posts'),
      url: '{{baseUrl}}/posts?userId=1&_limit=5',
      tests: `pm.test("${L('Status code là 200', 'Status code is 200')}", () => {\n  pm.response.to.have.status(200);\n});\n\npm.test("${L('Trả về tối đa 5 phần tử', 'Returns at most 5 items')}", () => {\n  pm.expect(pm.response.json()).to.have.lengthOf.at.most(5);\n});`,
    }),
    newRequest({ name: L('Chi tiết post (path variable)', 'Post detail (path variable)'), url: '{{baseUrl}}/posts/:id', pathVars: [kv('id', '{{postId}}')] }),
    newRequest({
      name: L('Tạo post mới', 'Create a post'),
      method: 'POST',
      url: '{{baseUrl}}/posts',
      body: { mode: 'raw', rawLang: 'json', raw: `{\n  "title": "Hello {{$randomInt}}",\n  "body": "${L('Tạo lúc', 'Created at')} {{$isoTimestamp}}",\n  "userId": 1\n}` },
      tests: `pm.test("${L('Tạo thành công (201)', 'Created (201)')}", () => {\n  pm.response.to.have.status(201);\n});\n\n// ${L('Lưu id vừa tạo vào environment để dùng ở request khác', 'Store the new id in the environment for other requests')}\nconst data = pm.response.json();\npm.environment.set("createdId", data.id);\nconsole.log("createdId =", data.id);`,
    }),
    newRequest({
      name: 'httpbin: Bearer token',
      url: 'https://httpbin.org/bearer',
      auth: { ...newAuth('bearer'), bearer: { token: '{{token}}' } },
    }),
  ];
  return col;
}

export function defaultState() {
  const env = newEnvironment('JSONPlaceholder', [
    kv('baseUrl', 'https://jsonplaceholder.typicode.com'),
    kv('token', 'my-secret-token'),
  ]);
  const col = sampleCollection();
  const first = cloneRequest(col.requests[0]);
  const tab = newTab(first, { colId: col.id, reqId: col.requests[0].id });
  return {
    version: 2,
    tabs: [tab],
    activeTabId: tab.id,
    collections: [col],
    history: [],
    environments: [env],
    activeEnvId: env.id,
    globals: [kv()],
    settings: {
      proxyUrl: '',
      layout: 'h', // 'h' side-by-side | 'v' stacked
      split: 45,
      sidebarOpen: true,
      sidebarTab: 'collections',
      codeLang: 'curl',
      wrap: false,
    },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    if (!s || s.version !== 2) return defaultState();
    const d = defaultState();
    s.settings = { ...d.settings, ...(s.settings || {}) };
    s.collections = (s.collections || []).map(c => ({
      ...newCollection(c.name), ...c,
      auth: { ...newAuth('none'), ...(c.auth || {}) },
      vars: normKvList(c.vars),
      requests: (c.requests || []).map(normalizeRequest),
    }));
    s.environments = (s.environments || []).map(e => ({ ...e, vars: normKvList(e.vars) }));
    s.globals = normKvList(s.globals);
    s.history = Array.isArray(s.history) ? s.history : [];
    s.tabs = (s.tabs || []).map(t => ({ ...newTab(), ...t, req: normalizeRequest(t.req || {}), response: null, loading: false }));
    if (!s.tabs.length) s.tabs = [newTab()];
    if (!s.tabs.some(t => t.id === s.activeTabId)) s.activeTabId = s.tabs[0].id;
    return s;
  } catch (e) {
    console.warn('REST client: cannot load saved state', e);
    return defaultState();
  }
}

/** Persist state; returns false when storage is unavailable/full. */
export function saveState(state) {
  const replacer = (k, v) => {
    if (k === 'response' || k === 'loading' || k === 'abort' || k === 'file' || k === 'binary') return undefined;
    return v;
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state, replacer));
    return true;
  } catch {
    // Most likely quota exceeded: trim history and retry once
    try {
      state.history = state.history.slice(0, 20);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state, replacer));
      return true;
    } catch {
      return false;
    }
  }
}
