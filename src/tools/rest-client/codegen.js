// cURL import + code snippet generation
import { L } from '../../core/i18n.js';
import { newRequest, newAuth, kv, METHODS } from './model.js';
import { splitUrl, parseQuery, extractPathVars } from './http.js';

// ----------------------------------------------------------------------------
// cURL parsing
// ----------------------------------------------------------------------------
function tokenize(input) {
  let s = input.trim();
  // Windows cmd format from Chrome "Copy as cURL (cmd)": ^" escapes and ^ line continuations
  if (/\^"/.test(s)) s = s.replace(/\^\r?\n/g, ' ').replace(/\^(.)/g, '$1');
  // bash "\" and PowerShell "`" line continuations
  s = s.replace(/\\\r?\n/g, ' ').replace(/`\r?\n/g, ' ');

  const tokens = [];
  let cur = null;
  let i = 0;
  const push = () => { if (cur !== null) tokens.push(cur); cur = null; };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { push(); i++; continue; }
    if (cur === null) cur = '';
    if (c === '$' && s[i + 1] === "'") {
      // ANSI-C quoting: $'...'
      i += 2;
      const map = { n: '\n', t: '\t', r: '\r', "'": "'", '"': '"', '\\': '\\', '0': '\0' };
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\' && i + 1 < s.length) {
          const n = s[i + 1];
          if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) { cur += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 6; continue; }
          if (n === 'x' && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 2, i + 4))) { cur += String.fromCharCode(parseInt(s.slice(i + 2, i + 4), 16)); i += 4; continue; }
          cur += map[n] ?? n; i += 2; continue;
        }
        cur += s[i++];
      }
      i++;
      continue;
    }
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      cur += s.slice(i + 1, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
      continue;
    }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && '"\\$`'.includes(s[i + 1])) { cur += s[i + 1]; i += 2; continue; }
        cur += s[i++];
      }
      i++;
      continue;
    }
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 2; continue; }
    cur += c;
    i++;
  }
  push();
  return tokens;
}

const ARG_OPTS = {
  '-X': 'method', '--request': 'method',
  '-H': 'header', '--header': 'header',
  '-d': 'data', '--data': 'data', '--data-raw': 'data', '--data-binary': 'data', '--data-ascii': 'data',
  '--data-urlencode': 'data-urlencode', '--json': 'json',
  '-F': 'form', '--form': 'form', '--form-string': 'form',
  '-u': 'user', '--user': 'user',
  '--url': 'url',
  '-b': 'cookie', '--cookie': 'cookie',
  '-A': 'agent', '--user-agent': 'agent',
  '-e': 'referer', '--referer': 'referer',
  '-m': 'timeout', '--max-time': 'timeout',
  '-o': 'skip', '--output': 'skip', '--connect-timeout': 'skip', '-w': 'skip', '--write-out': 'skip',
  '--proxy': 'skip', '-x': 'skip', '--cacert': 'skip', '--cert': 'skip', '--key': 'skip', '-r': 'skip',
  '--retry': 'skip', '-T': 'skip', '--upload-file': 'skip', '--resolve': 'skip',
};

export function looksLikeCurl(text) {
  return /^\s*curl(\.exe)?\s/i.test(text || '');
}

export function parseCurl(input) {
  const tokens = tokenize(input);
  if (!tokens.length || !/^curl(\.exe)?$/i.test(tokens[0])) throw new Error(L('Lệnh phải bắt đầu bằng "curl"', 'The command must start with "curl"'));

  let method = null;
  let url = '';
  let getMode = false;
  let head = false;
  const headers = [];
  const data = [];
  const forms = [];
  let user = null;
  let isJsonFlag = false;
  let timeout = 0;

  for (let i = 1; i < tokens.length; i++) {
    let t = tokens[i];
    let val;
    if (t.startsWith('--') && t.includes('=')) { const eq = t.indexOf('='); val = t.slice(eq + 1); t = t.slice(0, eq); }
    let kind = ARG_OPTS[t];
    if (!kind && /^-[XHdFuAbem]./.test(t)) { kind = ARG_OPTS[t.slice(0, 2)]; val = t.slice(2); }
    if (kind) {
      if (val === undefined) val = tokens[++i] ?? '';
      switch (kind) {
        case 'method': method = val.toUpperCase(); break;
        case 'header': headers.push(val); break;
        case 'data': data.push(val); break;
        case 'json': data.push(val); isJsonFlag = true; break;
        case 'data-urlencode': {
          const eq = val.indexOf('=');
          data.push(eq > 0 ? `${val.slice(0, eq)}=${encodeURIComponent(val.slice(eq + 1))}` : encodeURIComponent(val.replace(/^=/, '')));
          break;
        }
        case 'form': forms.push(val); break;
        case 'user': user = val; break;
        case 'url': url = val; break;
        case 'cookie': headers.push(`Cookie: ${val}`); break;
        case 'agent': headers.push(`User-Agent: ${val}`); break;
        case 'referer': headers.push(`Referer: ${val}`); break;
        case 'timeout': timeout = Math.round(parseFloat(val) * 1000) || 0; break;
        default: break;
      }
      continue;
    }
    if (t === '-G' || t === '--get') { getMode = true; continue; }
    if (t === '-I' || t === '--head') { head = true; continue; }
    if (t.startsWith('-')) continue; // flags without values (-s, -L, -k, --compressed ...)
    if (!url) url = t;
  }

  if (!url) throw new Error(L('Không tìm thấy URL trong lệnh cURL', 'No URL found in the cURL command'));

  const req = newRequest();
  req.settings.timeout = timeout;

  // Headers + bearer detection
  const hdrRows = [];
  let contentType = '';
  for (const h of headers) {
    const idx = h.indexOf(':');
    if (idx < 0) continue;
    const key = h.slice(0, idx).trim();
    const value = h.slice(idx + 1).trim();
    if (key.toLowerCase() === 'authorization' && /^bearer\s+/i.test(value)) {
      req.auth = { ...newAuth('bearer'), bearer: { token: value.replace(/^bearer\s+/i, '') } };
      continue;
    }
    if (key.toLowerCase() === 'content-type') contentType = value;
    hdrRows.push(kv(key, value));
  }
  if (isJsonFlag) {
    if (!contentType) { contentType = 'application/json'; hdrRows.push(kv('Content-Type', 'application/json')); }
    if (!hdrRows.some(h => h.key.toLowerCase() === 'accept')) hdrRows.push(kv('Accept', 'application/json'));
  }
  req.headers = [...hdrRows, kv()];

  if (user !== null) {
    const idx = user.indexOf(':');
    req.auth = { ...newAuth('basic'), basic: { username: idx < 0 ? user : user.slice(0, idx), password: idx < 0 ? '' : user.slice(idx + 1) } };
  }

  // Body
  const dataStr = data.join('&');
  if (getMode && dataStr) {
    url += (url.includes('?') ? '&' : '?') + dataStr;
  } else if (forms.length) {
    req.body.mode = 'formdata';
    req.body.formdata = forms.map(f => {
      const eq = f.indexOf('=');
      const key = eq < 0 ? f : f.slice(0, eq);
      let value = eq < 0 ? '' : f.slice(eq + 1);
      if (value.startsWith('@')) return kv(key, '', true, { type: 'file' });
      value = value.replace(/^"(.*)"$/, '$1').replace(/;type=[^;]+$/, '');
      return kv(key, value, true, { type: 'text' });
    });
    req.body.formdata.push(kv('', '', true, { type: 'text' }));
    // the browser sets multipart Content-Type with boundary itself
    req.headers = req.headers.filter(h => h.key.toLowerCase() !== 'content-type');
  } else if (dataStr) {
    let parsedJson = null;
    try { parsedJson = JSON.parse(dataStr); } catch { /* not JSON */ }
    if (/json/i.test(contentType) || (parsedJson !== null && typeof parsedJson === 'object')) {
      req.body.mode = 'raw';
      req.body.rawLang = 'json';
      req.body.raw = parsedJson !== null ? JSON.stringify(parsedJson, null, 2) : dataStr;
    } else if (/x-www-form-urlencoded/i.test(contentType) || (!contentType && /^[^=&\s{}[\]<>]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(dataStr))) {
      req.body.mode = 'urlencoded';
      const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } };
      req.body.urlencoded = [...parseQuery(dataStr).map(p => kv(dec(p.key), dec(p.value))), kv()];
    } else {
      req.body.mode = 'raw';
      req.body.rawLang = /xml/i.test(contentType) ? 'xml' : /html/i.test(contentType) ? 'html' : 'text';
      req.body.raw = dataStr;
    }
  }

  req.method = method && METHODS.includes(method) ? method : head ? 'HEAD' : (req.body.mode !== 'none' ? 'POST' : 'GET');
  if (method && !METHODS.includes(method)) req.method = 'GET';

  req.url = url;
  const { base, query } = splitUrl(url);
  req.params = [...parseQuery(query || '').map(p => kv(p.key, p.value)), kv()];
  req.pathVars = extractPathVars(url).map(n => kv(n, ''));
  const pathName = base.replace(/^[a-z]+:\/\/[^/]+/i, '') || '/';
  req.name = `${req.method} ${pathName}`.slice(0, 80);
  return req;
}

// ----------------------------------------------------------------------------
// Code generation (from a built request: see http.buildHttpRequest)
// ----------------------------------------------------------------------------
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const jsq = (s) => JSON.stringify(String(s));
const indent = (text, n) => text.split('\n').map((l, i) => (i === 0 ? l : ' '.repeat(n) + l)).join('\n');

function parsedJsonBody(built) {
  if (built.body?.type !== 'text') return undefined;
  const ct = built.headers.find(h => h.key.toLowerCase() === 'content-type')?.value || '';
  if (!/json/i.test(ct)) return undefined;
  try { return JSON.parse(built.body.text); } catch { return undefined; }
}

function genCurl(b) {
  const parts = [`curl${b.method === 'GET' && !b.body ? '' : ` -X ${b.method}`} ${shq(b.url)}`];
  for (const h of b.headers) parts.push(`-H ${shq(`${h.key}: ${h.value}`)}`);
  if (b.body?.type === 'text' || b.body?.type === 'urlencoded') parts.push(`--data-raw ${shq(b.body.text)}`);
  if (b.body?.type === 'formdata') {
    for (const p of b.body.parts) parts.push(p.type === 'file' ? `-F ${shq(`${p.key}=@"${p.fileName}"`)}` : `-F ${shq(`${p.key}=${p.value}`)}`);
  }
  if (b.body?.type === 'binary') parts.push(`--data-binary ${shq('@' + (b.body.fileName || 'file'))}`);
  return parts.join(' \\\n  ');
}

function genFetch(b) {
  const lines = [];
  const opts = [`  method: ${jsq(b.method)}`];
  const hdrs = b.headers.filter(h => !(b.body?.type === 'formdata' && h.key.toLowerCase() === 'content-type'));
  if (hdrs.length) opts.push(`  headers: {\n${hdrs.map(h => `    ${jsq(h.key)}: ${jsq(h.value)}`).join(',\n')}\n  }`);
  const json = parsedJsonBody(b);
  if (b.body?.type === 'formdata') {
    lines.push('const formData = new FormData();');
    for (const p of b.body.parts) lines.push(p.type === 'file' ? `formData.append(${jsq(p.key)}, fileInput.files[0], ${jsq(p.fileName)});` : `formData.append(${jsq(p.key)}, ${jsq(p.value)});`);
    lines.push('');
    opts.push('  body: formData');
  } else if (json !== undefined) {
    opts.push(`  body: JSON.stringify(${indent(JSON.stringify(json, null, 2), 2)})`);
  } else if (b.body?.type === 'text' || b.body?.type === 'urlencoded') {
    opts.push(`  body: ${jsq(b.body.text)}`);
  } else if (b.body?.type === 'binary') {
    opts.push('  body: fileInput.files[0]');
  }
  lines.push(`const response = await fetch(${jsq(b.url)}, {\n${opts.join(',\n')}\n});`);
  lines.push('');
  lines.push(json !== undefined || /json/i.test(b.headers.find(h => h.key.toLowerCase() === 'accept')?.value || '')
    ? 'const data = await response.json();'
    : 'const data = await response.text();');
  lines.push('console.log(response.status, data);');
  return lines.join('\n');
}

function genAxios(b) {
  const lines = ["import axios from 'axios';", ''];
  const cfg = [`  method: ${jsq(b.method.toLowerCase())}`, `  url: ${jsq(b.url)}`];
  const hdrs = b.headers.filter(h => !(b.body?.type === 'formdata' && h.key.toLowerCase() === 'content-type'));
  if (hdrs.length) cfg.push(`  headers: {\n${hdrs.map(h => `    ${jsq(h.key)}: ${jsq(h.value)}`).join(',\n')}\n  }`);
  const json = parsedJsonBody(b);
  if (b.body?.type === 'formdata') {
    lines.push('const formData = new FormData();');
    for (const p of b.body.parts) lines.push(p.type === 'file' ? `formData.append(${jsq(p.key)}, fileInput.files[0]);` : `formData.append(${jsq(p.key)}, ${jsq(p.value)});`);
    lines.push('');
    cfg.push('  data: formData');
  } else if (json !== undefined) {
    cfg.push(`  data: ${indent(JSON.stringify(json, null, 2), 2)}`);
  } else if (b.body?.type === 'text' || b.body?.type === 'urlencoded') {
    cfg.push(`  data: ${jsq(b.body.text)}`);
  }
  lines.push(`const response = await axios.request({\n${cfg.join(',\n')}\n});`);
  lines.push('console.log(response.status, response.data);');
  return lines.join('\n');
}

function pyLiteral(v, lvl = 0) {
  const pad = '    '.repeat(lvl + 1);
  const end = '    '.repeat(lvl);
  if (v === null) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return v.length ? `[\n${v.map(x => pad + pyLiteral(x, lvl + 1)).join(',\n')}\n${end}]` : '[]';
  const keys = Object.keys(v);
  return keys.length ? `{\n${keys.map(k => `${pad}${JSON.stringify(k)}: ${pyLiteral(v[k], lvl + 1)}`).join(',\n')}\n${end}}` : '{}';
}

function genPython(b) {
  const lines = ['import requests', '', `url = ${JSON.stringify(b.url)}`];
  const json = parsedJsonBody(b);
  const hdrs = b.headers.filter(h => !(b.body?.type === 'formdata' && h.key.toLowerCase() === 'content-type') && !(json !== undefined && h.key.toLowerCase() === 'content-type'));
  lines.push(`headers = ${pyLiteral(Object.fromEntries(hdrs.map(h => [h.key, h.value])))}`);
  const args = ['url', 'headers=headers'];
  if (json !== undefined) { lines.push(`payload = ${pyLiteral(json)}`); args.push('json=payload'); }
  else if (b.body?.type === 'urlencoded') { lines.push(`payload = ${pyLiteral(Object.fromEntries(b.body.fields))}`); args.push('data=payload'); }
  else if (b.body?.type === 'text') { lines.push(`payload = ${JSON.stringify(b.body.text)}`); args.push('data=payload.encode("utf-8")'); }
  else if (b.body?.type === 'formdata') {
    const texts = b.body.parts.filter(p => p.type === 'text');
    const files = b.body.parts.filter(p => p.type === 'file');
    lines.push(`payload = ${pyLiteral(Object.fromEntries(texts.map(p => [p.key, p.value])))}`);
    lines.push(`files = [\n${files.map(p => `    (${JSON.stringify(p.key)}, open(${JSON.stringify(p.fileName)}, "rb"))`).join(',\n')}\n]`);
    args.push('data=payload', 'files=files');
  } else if (b.body?.type === 'binary') {
    args.push(`data=open(${JSON.stringify(b.body.fileName || 'file')}, "rb")`);
  }
  lines.push('', `response = requests.request(${JSON.stringify(b.method)}, ${args.join(', ')})`, '', 'print(response.status_code)', 'print(response.text)');
  return lines.join('\n');
}

const csq = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
const CONTENT_HEADERS = new Set(['content-type', 'content-length', 'content-encoding', 'content-language', 'content-disposition', 'content-md5', 'content-range', 'expires', 'last-modified', 'allow']);

function genCSharp(b) {
  const lines = [
    'using System.Net.Http;',
    'using System.Text;',
    '',
    'using var client = new HttpClient();',
    `var request = new HttpRequestMessage(new HttpMethod(${csq(b.method)}), ${csq(b.url)});`,
  ];
  for (const h of b.headers) {
    if (CONTENT_HEADERS.has(h.key.toLowerCase())) continue;
    lines.push(`request.Headers.TryAddWithoutValidation(${csq(h.key)}, ${csq(h.value)});`);
  }
  const ct = b.headers.find(h => h.key.toLowerCase() === 'content-type')?.value || 'text/plain';
  const mediaType = ct.split(';')[0].trim();
  if (b.body?.type === 'text') {
    const verbatim = `@"${b.body.text.replace(/"/g, '""')}"`;
    lines.push(`request.Content = new StringContent(${verbatim}, Encoding.UTF8, ${csq(mediaType)});`);
  } else if (b.body?.type === 'urlencoded') {
    lines.push('request.Content = new FormUrlEncodedContent(new[]', '{');
    for (const [k, v] of b.body.fields) lines.push(`    new KeyValuePair<string, string>(${csq(k)}, ${csq(v)}),`);
    lines.push('});');
  } else if (b.body?.type === 'formdata') {
    lines.push('var content = new MultipartFormDataContent();');
    for (const p of b.body.parts) {
      lines.push(p.type === 'file'
        ? `content.Add(new StreamContent(File.OpenRead(${csq(p.fileName)})), ${csq(p.key)}, ${csq(p.fileName)});`
        : `content.Add(new StringContent(${csq(p.value)}), ${csq(p.key)});`);
    }
    lines.push('request.Content = content;');
  } else if (b.body?.type === 'binary') {
    lines.push(`request.Content = new StreamContent(File.OpenRead(${csq(b.body.fileName || 'file')}));`);
  }
  lines.push('', 'var response = await client.SendAsync(request);', 'Console.WriteLine((int)response.StatusCode);', 'Console.WriteLine(await response.Content.ReadAsStringAsync());');
  return lines.join('\n');
}

function genPowerShell(b) {
  const lines = ['$headers = @{'];
  for (const h of b.headers) {
    if (h.key.toLowerCase() === 'content-type') continue;
    lines.push(`    '${h.key.replace(/'/g, "''")}' = '${h.value.replace(/'/g, "''")}'`);
  }
  lines.push('}');
  const ct = b.headers.find(h => h.key.toLowerCase() === 'content-type')?.value;
  const args = [`-Uri '${b.url.replace(/'/g, "''")}'`, `-Method ${b.method}`, '-Headers $headers'];
  if (b.body?.type === 'text' || b.body?.type === 'urlencoded') {
    lines.push(`$body = @'\n${b.body.text}\n'@`);
    args.push('-Body ([System.Text.Encoding]::UTF8.GetBytes($body))');
  }
  if (ct) args.push(`-ContentType '${ct}'`);
  lines.push('', `$response = Invoke-RestMethod ${args.join(' ')}`, '$response | ConvertTo-Json -Depth 10');
  return lines.join('\n');
}

export const GENERATORS = [
  { id: 'curl', label: 'cURL', gen: genCurl },
  { id: 'fetch', label: 'JavaScript – fetch', gen: genFetch },
  { id: 'axios', label: 'JavaScript – axios', gen: genAxios },
  { id: 'python', label: 'Python – requests', gen: genPython },
  { id: 'csharp', label: 'C# – HttpClient', gen: genCSharp },
  { id: 'powershell', label: 'PowerShell', gen: genPowerShell },
];
