// Minimal Postman-compatible scripting sandbox (pm.*) for pre-request & test scripts.
import { L } from '../../core/i18n.js';
// Scripts are written by the user and run in their own browser (same as Postman's console).

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const fmt = (v) => {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try { return JSON.stringify(v, null, 2); } catch { return String(v); }
};

const short = (v) => {
  const s = typeof v === 'string' ? JSON.stringify(v) : fmt(v);
  return s && s.length > 120 ? s.slice(0, 117) + '...' : s;
};

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => deepEqual(a[k], b[k]));
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Chai-like expect() covering the assertions commonly used in Postman tests. */
export function expect(actual) {
  let negate = false;
  let lengthMode = false;
  const api = {};
  const assert = (cond, msg) => {
    if (negate ? cond : !cond) throw new Error(`expected ${short(actual)} ${negate ? 'not ' : ''}${msg}`);
    return api;
  };
  const sizeOf = () => (actual == null ? 0 : typeof actual.length === 'number' ? actual.length : typeof actual.size === 'number' ? actual.size : Object.keys(actual).length);
  const cmpVal = () => (lengthMode ? sizeOf() : actual);

  for (const w of ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'deep', 'does', 'still']) {
    Object.defineProperty(api, w, { get: () => api });
  }
  Object.defineProperty(api, 'not', { get: () => { negate = !negate; return api; } });
  const getters = {
    ok: () => assert(!!actual, 'to be truthy'),
    true: () => assert(actual === true, 'to be true'),
    false: () => assert(actual === false, 'to be false'),
    null: () => assert(actual === null, 'to be null'),
    undefined: () => assert(actual === undefined, 'to be undefined'),
    NaN: () => assert(Number.isNaN(actual), 'to be NaN'),
    exist: () => assert(actual != null, 'to exist'),
    empty: () => assert(sizeOf() === 0, 'to be empty'),
  };
  for (const [k, fn] of Object.entries(getters)) Object.defineProperty(api, k, { get: fn });

  const lengthFn = (n) => assert(sizeOf() === n, `to have length ${n} (actual ${sizeOf()})`);
  const lengthProp = () => {
    const f = (n) => lengthFn(n);
    Object.setPrototypeOf(f, api);
    lengthMode = true;
    return new Proxy(f, { get: (t, p) => (p in api ? api[p] : t[p]) });
  };
  Object.defineProperty(api, 'lengthOf', { get: lengthProp });
  Object.defineProperty(api, 'length', { get: lengthProp });

  Object.assign(api, {
    equal: (v) => assert(cmpVal() === v, `to equal ${short(v)}`),
    eql: (v) => assert(deepEqual(actual, v), `to deeply equal ${short(v)}`),
    a: (t) => assert(typeOf(actual) === String(t).toLowerCase(), `to be a ${t}`),
    include: (v) => {
      let ok = false;
      if (typeof actual === 'string') ok = actual.includes(v);
      else if (Array.isArray(actual)) ok = actual.some(x => deepEqual(x, v));
      else if (actual && typeof actual === 'object' && v && typeof v === 'object') ok = Object.keys(v).every(k => deepEqual(actual[k], v[k]));
      return assert(ok, `to include ${short(v)}`);
    },
    property: (name, ...rest) => {
      const has = actual != null && Object.prototype.hasOwnProperty.call(Object(actual), name);
      if (!rest.length) return assert(has, `to have property "${name}"`);
      return assert(has && deepEqual(actual[name], rest[0]), `to have property "${name}" = ${short(rest[0])}`);
    },
    keys: (...ks) => {
      const list = ks.flat();
      return assert(actual && list.every(k => Object.prototype.hasOwnProperty.call(actual, k)), `to have keys ${list.join(', ')}`);
    },
    above: (n) => assert(cmpVal() > n, `to be above ${n}`),
    below: (n) => assert(cmpVal() < n, `to be below ${n}`),
    least: (n) => assert(cmpVal() >= n, `to be at least ${n}`),
    most: (n) => assert(cmpVal() <= n, `to be at most ${n}`),
    within: (lo, hi) => assert(cmpVal() >= lo && cmpVal() <= hi, `to be within ${lo}..${hi}`),
    oneOf: (arr) => assert(arr.some(x => deepEqual(x, actual)), `to be one of ${short(arr)}`),
    match: (re) => assert(re.test(String(actual)), `to match ${re}`),
    string: (s) => assert(String(actual).includes(s), `to contain string ${short(s)}`),
  });
  // aliases
  Object.assign(api, {
    equals: api.equal, eq: api.equal, eqls: api.eql, an: api.a, contain: api.include, includes: api.include,
    contains: api.include, gt: api.above, greaterThan: api.above, lt: api.below, lessThan: api.below,
    gte: api.least, lte: api.most, ownProperty: api.property, key: api.keys,
  });
  return api;
}

/** Variable scope API over a key/value list ([{key, value, enabled}]). */
function scopeApi(getList, onChange, label) {
  const find = (k) => getList()?.find(r => r.key === k && r.enabled !== false);
  return {
    get: (k) => find(k)?.value,
    has: (k) => !!find(k),
    set: (k, v) => {
      const list = getList();
      if (!list) return;
      const value = typeof v === 'string' ? v : JSON.stringify(v);
      const row = list.find(r => r.key === k);
      if (row) { row.value = value; row.enabled = true; } else {
        const emptyIdx = list.findIndex(r => !r.key && !r.value);
        const newRow = { key: k, value, enabled: true };
        if (emptyIdx >= 0) list.splice(emptyIdx, 0, newRow); else list.push(newRow);
      }
      onChange?.(label, k, value);
    },
    unset: (k) => {
      const list = getList();
      const i = list ? list.findIndex(r => r.key === k) : -1;
      if (i >= 0) { list.splice(i, 1); onChange?.(label, k, undefined); }
    },
    clear: () => {
      const list = getList();
      if (list) { list.splice(0, list.length, { key: '', value: '', enabled: true }); onChange?.(label); }
    },
    toObject: () => Object.fromEntries((getList() || []).filter(r => r.key && r.enabled !== false).map(r => [r.key, r.value])),
  };
}

/**
 * Run a script.
 * ctx: { event, code, logs, requestName, workReq, response?, scopes: { local, env, globals, colVars },
 *        resolver, onVarsChanged, sendRequest }
 */
export async function runScript(ctx) {
  const tests = [];
  if (!ctx.code || !ctx.code.trim()) return { tests };
  const logs = ctx.logs;
  const pending = [];
  const tag = ctx.event === 'prerequest' ? 'pre-request' : 'tests';

  const con = {};
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    con[level] = (...args) => logs.push({ level: level === 'debug' ? 'log' : level, msg: args.map(fmt).join(' '), src: tag });
  }

  const sc = ctx.scopes;
  const changed = (scope, key, value) => {
    logs.push({ level: 'info', msg: value === undefined ? `${scope}: unset "${key ?? '*'}"` : `${scope}.set("${key}", ${short(value)})`, src: tag });
    ctx.onVarsChanged?.();
  };
  const globals = scopeApi(() => sc.globals, changed, 'globals');
  const environment = sc.env
    ? scopeApi(() => sc.env.vars, changed, `environment[${sc.env.name}]`)
    : {
      ...globals,
      set: (k, v) => {
        logs.push({ level: 'warn', msg: L('Chưa chọn environment → biến được lưu vào Globals.', 'No environment selected → the variable was stored in Globals.'), src: tag });
        globals.set(k, v);
      },
    };
  const collectionVariables = sc.colVars
    ? scopeApi(() => sc.colVars, changed, 'collectionVariables')
    : scopeApi(() => null, changed, 'collectionVariables');

  const wr = ctx.workReq;
  const findHeader = (k) => wr.headers.find(h => h.enabled && h.key.toLowerCase() === String(k).toLowerCase());
  const request = {
    get url() { return wr.url; },
    set url(v) { wr.url = String(v); },
    get method() { return wr.method; },
    set method(v) { wr.method = String(v).toUpperCase(); },
    get name() { return wr.name; },
    headers: {
      get: (k) => findHeader(k)?.value,
      has: (k) => !!findHeader(k),
      add: ({ key, value }) => { wr.headers.unshift({ key, value: String(value), enabled: true }); },
      upsert: ({ key, value }) => {
        const h = findHeader(key);
        if (h) h.value = String(value); else wr.headers.unshift({ key, value: String(value), enabled: true });
      },
      remove: (k) => { wr.headers = wr.headers.filter(h => h.key.toLowerCase() !== String(k).toLowerCase()); },
      toObject: () => Object.fromEntries(wr.headers.filter(h => h.enabled && h.key).map(h => [h.key, h.value])),
    },
    body: {
      get raw() { return wr.body.raw; },
      set raw(v) { wr.body.raw = typeof v === 'string' ? v : JSON.stringify(v, null, 2); },
      get mode() { return wr.body.mode; },
    },
  };

  let response;
  const r = ctx.response;
  if (r) {
    const headerMap = new Map(r.headers.map(([k, v]) => [k.toLowerCase(), v]));
    const json = () => {
      try { return JSON.parse(r.text ?? ''); } catch (e) { throw new Error(`${L('Response không phải JSON hợp lệ', 'The response is not valid JSON')}: ${e.message}`); }
    };
    const statusAssert = (code) => {
      const ok = typeof code === 'number' ? r.status === code : String(r.statusText).toLowerCase() === String(code).toLowerCase();
      if (!ok) throw new Error(`expected response to have status ${code} but got ${r.status}`);
    };
    const to = {
      have: {
        status: statusAssert,
        header: (name, value) => {
          const v = headerMap.get(String(name).toLowerCase());
          if (v === undefined) throw new Error(`expected response to have header "${name}"`);
          if (value !== undefined && v !== value) throw new Error(`expected header "${name}" = "${value}" but got "${v}"`);
        },
        body: (s) => {
          if (s !== undefined && !(r.text ?? '').includes(s)) throw new Error(`expected body to include ${short(s)}`);
        },
        jsonBody: (path, value) => {
          let cur = json();
          if (path === undefined) return;
          for (const p of String(path).split('.')) { if (cur == null || !(p in Object(cur))) throw new Error(`expected JSON body to have path "${path}"`); cur = cur[p]; }
          if (value !== undefined && !deepEqual(cur, value)) throw new Error(`expected "${path}" = ${short(value)} but got ${short(cur)}`);
        },
      },
      be: {},
    };
    const beCheck = (name, cond) => Object.defineProperty(to.be, name, { get: () => { if (!cond()) throw new Error(`expected response to be ${name} but status is ${r.status}`); return true; } });
    beCheck('ok', () => r.status >= 200 && r.status < 300);
    beCheck('success', () => r.status >= 200 && r.status < 300);
    beCheck('redirection', () => r.status >= 300 && r.status < 400);
    beCheck('clientError', () => r.status >= 400 && r.status < 500);
    beCheck('serverError', () => r.status >= 500);
    beCheck('error', () => r.status >= 400);
    beCheck('notFound', () => r.status === 404);
    beCheck('unauthorized', () => r.status === 401);
    beCheck('forbidden', () => r.status === 403);
    beCheck('badRequest', () => r.status === 400);
    Object.defineProperty(to.be, 'json', { get: () => { json(); return true; } });

    response = {
      code: r.status,
      status: r.statusText,
      responseTime: r.time,
      responseSize: r.size,
      headers: {
        get: (k) => headerMap.get(String(k).toLowerCase()),
        has: (k) => headerMap.has(String(k).toLowerCase()),
        toObject: () => Object.fromEntries(headerMap),
      },
      text: () => r.text ?? '',
      json,
      to,
    };
  }

  const pm = {
    info: { eventName: ctx.event, requestName: wr.name, requestId: wr.id },
    environment,
    globals,
    collectionVariables,
    variables: {
      get: (k) => ctx.resolver.lookup(k),
      has: (k) => ctx.resolver.lookup(k) !== undefined,
      set: (k, v) => { sc.local[k] = typeof v === 'string' ? v : JSON.stringify(v); },
      unset: (k) => { delete sc.local[k]; },
      replaceIn: (s) => ctx.resolver.resolve(s),
      toObject: () => ({ ...sc.local }),
    },
    request,
    response,
    expect,
    test: (name, fn) => {
      const entry = { name: String(name), pass: true, error: null, src: tag };
      tests.push(entry);
      const fail = (e) => { entry.pass = false; entry.error = e?.message || String(e); };
      try {
        const out = fn?.();
        if (out && typeof out.then === 'function') pending.push(out.then(() => {}, fail));
      } catch (e) { fail(e); }
    },
    sendRequest: (opts, cb) => {
      const p = ctx.sendRequest(opts).then(
        (res) => { try { cb?.(null, res); } catch (e) { con.error(e); } return res; },
        (err) => { try { cb?.(err, null); } catch (e) { con.error(e); } if (!cb) throw err; },
      );
      pending.push(p.catch(() => {}));
      return p;
    },
  };
  pm.test.skip = (name) => tests.push({ name: String(name), pass: true, skipped: true, error: null, src: tag });

  try {
    await new AsyncFunction('pm', 'console', 'postman', ctx.code)(pm, con, pm);
    await Promise.all(pending);
  } catch (e) {
    logs.push({ level: 'error', msg: L(`Lỗi ${tag} script: ${e?.message || e}`, `${tag} script error: ${e?.message || e}`), src: tag });
    return { tests, error: e };
  }
  return { tests };
}

export const SNIPPETS = {
  get prerequest() { return [
    { label: L('Đặt biến environment', 'Set an environment variable'), code: 'pm.environment.set("variable_key", "variable_value");' },
    { label: L('Lấy biến', 'Get a variable'), code: 'const value = pm.variables.get("variable_key");' },
    { label: L('Thêm header động', 'Add a dynamic header'), code: 'pm.request.headers.upsert({ key: "X-Request-Id", value: crypto.randomUUID() });' },
    { label: L('Timestamp vào biến', 'Store a timestamp'), code: 'pm.variables.set("now", new Date().toISOString());' },
    {
      label: L('Tự login lấy token', 'Log in and fetch a token'),
      code: `// ${L('Gọi API login trước, lưu token vào environment', 'Call the login API first and store the token in the environment')}
const res = await pm.sendRequest({
  url: pm.variables.replaceIn("{{baseUrl}}/api/auth/login"),
  method: "POST",
  header: { "Content-Type": "application/json" },
  body: { mode: "raw", raw: JSON.stringify({ loginId: "user", password: "pass" }) }
});
pm.environment.set("token", res.json().data.token);`,
    },
  ]; },
  get test() { return [
    { label: L('Status code là 200', 'Status code is 200'), code: 'pm.test("Status code is 200", () => {\n  pm.response.to.have.status(200);\n});' },
    { label: 'Response time < 500ms', code: 'pm.test("Response time < 500ms", () => {\n  pm.expect(pm.response.responseTime).to.be.below(500);\n});' },
    { label: L('Body chứa chuỗi', 'Body contains a string'), code: 'pm.test("Body contains string", () => {\n  pm.expect(pm.response.text()).to.include("string_you_want");\n});' },
    { label: L('Kiểm tra giá trị JSON', 'Check a JSON value'), code: 'pm.test("isSuccess = true", () => {\n  const json = pm.response.json();\n  pm.expect(json.isSuccess).to.eql(true);\n});' },
    { label: L('Có header Content-Type', 'Has a Content-Type header'), code: 'pm.test("Has Content-Type", () => {\n  pm.response.to.have.header("Content-Type");\n});' },
    { label: L('Lưu token vào environment', 'Save the token to the environment'), code: 'const json = pm.response.json();\npm.environment.set("token", json.data.token);' },
    { label: 'Log response', code: 'console.log(pm.response.json());' },
  ]; },
};
